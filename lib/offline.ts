// Offline layer (P-022 stage 1). Sits under every Supabase call, so screens need no change.
// - Reads: network first; when the network is down, the last answer seen is served from a local copy.
// - Writes (RPC and table changes): when the network is down they wait in a local queue with a "waiting to send" count,
//   and are replayed in order when the network returns. If the server refuses one (someone else changed it first),
//   it goes to a list of conflicts that the person is told about.
// - Not queued: sign-in, the AI functions, file uploads, demo/business creation, and chat messages (they have their own queue).
const ACTIONS = "bos.actions.v1", CONFLICTS = "bos.conflicts.v1", CACHE = "bos-read-v1";
const READ_RPC = new Set(["record_history", "chat_list", "site_cash", "stock_levels", "money_summary", "customer_balances", "inventory_summary", "message_receipts", "private_chat_messages", "private_access_history", "customer_file", "unpaid_customers", "due_followups", "farm_status", "owner_money", "owner_dashboard"]);
const NEVER_QUEUE_RPC = new Set(["enter_demo", "create_business", "request_private_access", "customer_thread", "customer_message", "save_push_subscription", "remove_push_subscription"]);

export type Action = { id: string; at: string; name: string; method: string; url: string; headers: [string, string][]; body: string | null; sent?: boolean };
export type Conflict = { id: string; at: string; name: string; reason: string; method?: string; url?: string; headers?: [string, string][]; body?: string | null };

// Answers to a paper (P-056): written on the phone first, then sent. Nothing is lost if the network hangs or the app is closed in between.
// They can be sent twice without harm: the server takes only the first, and `mineAlready` recognises our own answer.
const SURE = new Set(["approve_draft", "reject_draft", "edit_draft", "correct_record", "delete_record", "restore_record"]), PATIENCE = 10000;
const flying = new Set<string>(); // being sent right now by this screen
const draftOf = (body: string | null | undefined) => { try { return String(JSON.parse(body ?? "{}").p_draft ?? ""); } catch { return ""; } };
// Papers already answered here whose answer has not reached the server yet.
export const answered = () => new Map(readActions().filter((a) => a.name === "approve_draft" || a.name === "reject_draft").map((a) => [draftOf(a.body), a.name === "approve_draft" ? "approved" as const : "refused" as const]));
export const refusedAnswer = (draft: string) => readConflicts().find((c) => (c.name === "approve_draft" || c.name === "reject_draft") && draftOf(c.body) === draft);

let getToken: () => Promise<string | null> = async () => null;
export const setTokenGetter = (f: () => Promise<string | null>) => { getToken = f; };

const load = <T,>(k: string): T[] => { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch { return []; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
export const readActions = () => load<Action>(ACTIONS);
export const readConflicts = () => load<Conflict>(CONFLICTS);
export const clearConflicts = () => save(CONFLICTS, []);
export const dropConflict = (id: string) => { save(CONFLICTS, readConflicts().filter((c) => c.id !== id)); notify(); };
// Redo a refused action against the situation as it is now. The server decides again; if it refuses, the reason is updated.
export async function redoConflict(id: string): Promise<string | null> {
  const c = readConflicts().find((x) => x.id === id);
  if (!c || !c.url || !c.method) return "Action introuvable.";
  const token = await getToken(); if (!token) return "Connectez-vous d'abord.";
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "Pas de réseau.";
  let res: Response;
  try { res = await fetch(c.url, { method: c.method, headers: [...(c.headers ?? []), ["Authorization", `Bearer ${token}`]], body: c.body ?? null }); }
  catch { return "Pas de réseau."; }
  if (res.ok) { dropConflict(id); return null; }
  let reason = ""; try { reason = (await res.json()).message ?? ""; } catch {}
  reason = reason || `erreur ${res.status}`;
  save(CONFLICTS, readConflicts().map((x) => x.id === id ? { ...x, reason } : x)); notify();
  return reason;
}
const notify = () => { try { window.dispatchEvent(new Event("bos-offline-change")); } catch {} };

// An answer refused while the person was already on another screen: told like the others.
export const noteRefusal = (name: string, draft: string, reason: string) => { save(CONFLICTS, [...readConflicts(), { id: crypto.randomUUID(), at: new Date().toISOString(), name, reason, body: JSON.stringify({ p_draft: draft }) }]); notify(); };

const rpcName = (url: string) => /\/rest\/v1\/rpc\/([a-z_0-9]+)/.exec(url)?.[1] ?? "";
const label = (url: string, method: string) => rpcName(url) || `${method} ${/\/rest\/v1\/([a-z_0-9]+)/.exec(url)?.[1] ?? "?"}`;

export async function offlineFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init);
  const url = req.url; const method = req.method.toUpperCase();
  const rest = url.includes("/rest/v1/");
  const name = rpcName(url);
  const isRead = rest && (method === "GET" || method === "HEAD" || (method === "POST" && READ_RPC.has(name)));
  const isWrite = rest && !isRead && !/\/rest\/v1\/message(\?|$)/.test(url) && !(name && NEVER_QUEUE_RPC.has(name));
  const body = !rest || method === "GET" || method === "HEAD" ? null : await req.clone().text();
  const sure = isWrite && SURE.has(name), follows = isWrite && !sure && !!draftOf(body) && readActions().some((a) => draftOf(a.body) === draftOf(body));
  const plain = () => { const headers: [string, string][] = []; req.headers.forEach((v, k) => { if (k.toLowerCase() !== "authorization") headers.push([k, v]); }); return headers; };
  const action: Action = { id: crypto.randomUUID(), at: new Date().toISOString(), name: label(url, method), method, url, headers: isWrite ? plain() : [], body };
  const forget = () => { flying.delete(action.id); save(ACTIONS, readActions().filter((a) => a.id !== action.id)); };
  const cacheKey = `https://bos.local/${encodeURIComponent(url + "|" + (body ?? ""))}`;
  try {
    // On a weak network a request can hang instead of failing. Reads give up after 8 s and use the local copy;
    // when the phone itself says it is offline, nothing waits at all.
    if (rest && typeof navigator !== "undefined" && navigator.onLine === false) throw new TypeError("offline");
    if (follows) throw new TypeError("waits for the answer before it");
    let res: Response;
    if (isRead) {
      const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 8000);
      const onAbort = () => ac.abort(req.signal.reason);
      if (req.signal) {
        if (req.signal.aborted) ac.abort(req.signal.reason);
        else req.signal.addEventListener("abort", onAbort, { once: true });
      }
      try {
        res = await fetch(url, { method, headers: req.headers, body: method === "GET" || method === "HEAD" ? undefined : body, signal: ac.signal });
      } finally {
        clearTimeout(timer);
        req.signal?.removeEventListener("abort", onAbort);
      }
    } else if (sure) {
      flying.add(action.id); save(ACTIONS, [...readActions(), { ...action, sent: true }]);
      res = await fetch(url, { method, headers: req.headers, body, signal: AbortSignal.timeout(PATIENCE) });
      if (res.status >= 502) throw new TypeError("server away");
      forget();
    } else res = await fetch(req.clone());
    if (isRead && res.ok && typeof caches !== "undefined") { try { await (await caches.open(CACHE)).put(cacheKey, res.clone()); } catch {} }
    return res;
  } catch (e) {
    // fetch only throws when the network is unreachable
    if (isRead && typeof caches !== "undefined") {
      try {
        const hit = await (await caches.open(CACHE)).match(cacheKey);
        if (hit) return hit.clone();
      } catch {}
    }
    if (isWrite) {
      flying.delete(action.id);
      if (!readActions().some((a) => a.id === action.id)) save(ACTIONS, [...readActions(), action]);
      notify();
      return new Response(null, { status: 204 });
    }
    throw e;
  }
}

// Sent twice because the first answer got lost: if the paper is in the state we asked for, it was us.
async function mineAlready(a: Action, token: string): Promise<boolean> {
  if (!a.sent || !SURE.has(a.name) || !/^(approve|reject)_draft$/.test(a.name)) return false;
  try {
    const key = a.headers.find(([k]) => k.toLowerCase() === "apikey")?.[1] ?? "", want = a.name === "reject_draft" ? "rejected" : JSON.parse(a.body ?? "{}").p_fields ? "corrected" : "approved";
    const r = await fetch(`${a.url.split("/rpc/")[0]}/draft?select=status&id=eq.${draftOf(a.body)}`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
    return r.ok && (await r.json())[0]?.status === want;
  } catch { return false; }
}

let flushing = false;
export async function flushActions(): Promise<void> {
  if (flushing) return; flushing = true;
  try {
    for (const a of readActions()) {
      if (flying.has(a.id)) break; // the screen is sending this one: keep the order
      const token = await getToken(); if (!token) break;
      let res: Response; const sure = SURE.has(a.name);
      if (sure) save(ACTIONS, readActions().map((x) => (x.id === a.id ? { ...x, sent: true } : x)));
      try { res = await fetch(a.url, { method: a.method, headers: [...a.headers, ["Authorization", `Bearer ${token}`]], body: a.body, ...(sure ? { signal: AbortSignal.timeout(2 * PATIENCE) } : {}) }); if (sure && res.status >= 502) break; }
      catch { break; } // still offline: keep it and the rest
      save(ACTIONS, readActions().filter((x) => x.id !== a.id));
      if (!res.ok && !(await mineAlready(a, token))) {
        let reason = ""; try { reason = (await res.json()).message ?? ""; } catch {}
        save(CONFLICTS, [...readConflicts(), { id: a.id, at: a.at, name: a.name, reason: reason || `erreur ${res.status}`, method: a.method, url: a.url, headers: a.headers, body: a.body }]);
      }
      notify();
    }
  } finally { flushing = false; }
}

export async function wipeLocalCopy() { try { await caches.delete(CACHE); await caches.delete("bos-media-v1"); } catch {} try { localStorage.removeItem(ACTIONS); localStorage.removeItem(CONFLICTS); Object.keys(localStorage).filter((k) => k.startsWith("bos.draft.")).forEach((k) => localStorage.removeItem(k)); } catch {} }

// Last known content of a screen, shown at once while the network answers (P-048). Same cache as above, so signing out erases it.
export async function peek<T>(key: string): Promise<T | null> {
  try { const r = await (await caches.open(CACHE)).match(`https://bos.local/peek/${key}`); return r ? await r.json() as T : null; } catch { return null; }
}
export async function stash(key: string, value: unknown) { try { await (await caches.open(CACHE)).put(`https://bos.local/peek/${key}`, new Response(JSON.stringify(value))); } catch {} }
