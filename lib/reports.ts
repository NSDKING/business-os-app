// The papers to check, asked from the server and kept on the phone (P-056): the home screen prepares them, so they open at once, also without a network.
import { supabase, type Draft } from "./supabase";
import { answered, peek, readActions, stash } from "./offline";
import { NUMBERED, SHEET_TYPES, type Fields } from "./sheetChecks";
import { mediaUrl } from "./media";

export type Report = Draft & { rt?: string; kind?: string; when?: string; sender?: string; photo?: string; ev?: string };
export type Rights = { all: boolean; types: string[]; byType: Record<string, string[]>; everyone: string[] };
export type Papers = { drafts: Report[]; rights: Rights };
type Who = { business_id: string; person_id: string };
const key = (w: Who, simple: boolean) => `papers-${w.business_id}-${w.person_id}-${simple ? 1 : 0}`;
const fresh = (p: Papers): Papers => { const a = answered(); return { ...p, drafts: p.drafts.filter((d) => !a.has(d.id)) }; };
// Papers answered on this phone lately: the kept list may still hold them. The list from the server is always believed.
const DONE = "bos.draft.answered"; // erased with the other unfinished texts when somebody signs out
const lately = (): string[] => { try { return JSON.parse(localStorage.getItem(DONE) || "[]"); } catch { return []; } };
export const rememberAnswer = (id: string) => { try { localStorage.setItem(DONE, JSON.stringify([...lately().filter((x) => x !== id), id].slice(-60))); } catch {} };

export async function keptPapers(w: Who, simple: boolean): Promise<Papers | null> { const p = await peek<Papers>(key(w, simple)); if (!p || !Array.isArray(p.drafts)) return null; const l = new Set(lately()); return fresh({ ...p, drafts: p.drafts.filter((d) => !l.has(d.id)) }); }

export async function loadPapers(ctx: Who, simple: boolean): Promise<Papers | null> {
  // who may approve what (set by the owner in Réglages)
  const [{ data: me }, { data: gs }, { data: ms }, { data: ps }, { data: ds }, { data: rts }] = await Promise.all([
    supabase.from("member").select("id").eq("business_id", ctx.business_id).eq("person_id", ctx.person_id).limit(1),
    supabase.from("role_grant").select("member_id,scope_record_type_id,scope_unit_id").eq("business_id", ctx.business_id).eq("permission", "approve").is("revoked_at", null),
    supabase.from("member").select("id,person_id").eq("business_id", ctx.business_id),
    supabase.from("person").select("id,display_name"),
    supabase.from("draft").select("*").eq("business_id", ctx.business_id).eq("status", "proposed").order("created_at", { ascending: false }),
    supabase.from("record_type").select("id,label,name").eq("business_id", ctx.business_id),
  ]);
  const nm = new Map((ms ?? []).map((m) => [m.id, (ps ?? []).find((p) => p.id === m.person_id)?.display_name ?? "?"]));
  const mine = me?.[0]?.id; const byType = new Map<string, string[]>(); const everyone: string[] = [];
  for (const g of gs ?? []) {
    if (!g.scope_record_type_id && !g.scope_unit_id) everyone.push(nm.get(g.member_id) ?? "?");
    else if (g.scope_record_type_id) byType.set(g.scope_record_type_id, [...(byType.get(g.scope_record_type_id) ?? []), nm.get(g.member_id) ?? "?"]);
  }
  if (!ds || !rts || !gs || !me) return null; // no network and nothing kept: say nothing rather than "nothing to check"
  const rights: Rights = { all: gs.some((g) => g.member_id === mine && !g.scope_record_type_id && !g.scope_unit_id),
    types: gs.filter((g) => g.member_id === mine && g.scope_record_type_id).map((g) => g.scope_record_type_id as string), byType: Object.fromEntries(byType), everyone };
  // The messages behind the reports, in two calls whatever their number: a weak network should not wait for each one.
  const ids = (ds ?? []).map((d) => d.id);
  const { data: src } = ids.length ? await supabase.from("draft_source").select("draft_id,message_id").in("draft_id", ids) : { data: [] };
  if (!src) return null;
  const mids = [...new Set((src ?? []).map((s) => s.message_id))];
  const { data: msgs } = mids.length ? await supabase.from("message").select("id,text,kind,attachment,sender_label,sent_at").in("id", mids) : { data: [] };
  if (!msgs) return null;
  const drafts: Report[] = ((ds ?? []) as (Draft & { model?: string; entered_by?: string | null })[]).map((d) => {
    const t = (rts ?? []).find((r) => r.id === d.record_type_id);
    const s = (src ?? []).find((x) => x.draft_id === d.id); const m = s && (msgs ?? []).find((x) => x.id === s.message_id);
    const at = new Date(m?.sent_at ?? d.created_at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const base = { ...d, rt: t?.label, kind: t?.name, when: at };
    if (m) return { ...base, sender: m.sender_label, photo: m.kind === "image" ? m.attachment ?? undefined : undefined,
      ev: m.kind === "deleted" ? "Message supprimé depuis : vérifiez avant de valider." : m.text || (m.kind === "audio" ? "Message vocal" : "") };
    return { ...base, sender: d.entered_by ? nm.get(d.entered_by) : undefined, ev: d.model === "manual" ? "Saisi à la main : aucune photo ni message à comparer." : "" };
  }).filter((d) => (!simple || (gs ?? []).some((g) => g.member_id === mine && (g.scope_record_type_id ? g.scope_record_type_id === d.record_type_id : !g.scope_unit_id))));
  const out = { drafts, rights }; stash(key(ctx, simple), out);
  return fresh(out);
}

// Earlier sheets of the same kind, for the sums that run from one day to the next.
const prevKey = (b: string, type: string) => `before-${b}-${type}`;
export const keptBefore = (b: string, type: string) => peek<Fields[]>(prevKey(b, type));
export async function loadBefore(b: string, type: string, kind: string): Promise<Fields[] | null> {
  const { data } = await supabase.from("current_record").select("fields").eq("business_id", b).eq("record_type_id", type).order("occurred_at", { ascending: false }).limit(NUMBERED.includes(kind) ? 400 : 40);
  if (!data) return null; const out = data.map((x) => x.fields as Fields); stash(prevKey(b, type), out); return out;
}

// Everything the next checks need, while the network is there: the papers, the earlier sheets, and three photos at most.
export async function preparePapers(ctx: Who) {
  const p = await loadPapers(ctx, true); if (!p) return;
  for (const [type, kind] of new Map(p.drafts.filter((d) => SHEET_TYPES.includes(d.kind ?? "")).map((d) => [d.record_type_id, d.kind!]))) await loadBefore(ctx.business_id, type, kind);
  for (const d of p.drafts.filter((x) => x.photo).slice(0, 3)) await mediaUrl(d.photo!).catch(() => null);
}

// Approved reports (P-056): the last ones, corrected or deleted ones included. What waits on this phone for the network is already applied.
export type Done = { id: string; draft_id: string | null; kind: string; rt: string; fields: Fields; at: string; sender?: string; photo?: string; changed: boolean; gone: boolean; waiting?: boolean };
export const LOCKED = ["payment", "supplier_invoice", "utility_bill", "cash_sheet", "attendance_sheet"]; // already used for money or pay: corrected there
const doneKey = (w: Who) => `done-${w.business_id}-${w.person_id}`;
function withWaiting(list: Done[]): Done[] {
  const out = list.map((d) => ({ ...d }));
  for (const a of readActions()) {
    if (!/^(correct|delete|restore)_record$/.test(a.name)) continue;
    try { const b = JSON.parse(a.body ?? "{}"), d = out.find((x) => x.id === b.p_record); if (!d) continue;
      d.id = b.p_id; d.waiting = true; d.gone = a.name === "delete_record"; if (a.name === "correct_record") { d.fields = b.p_fields; d.changed = true; } } catch {}
  }
  return out;
}
export async function keptDone(w: Who): Promise<Done[] | null> { const l = await peek<Done[]>(doneKey(w)); return Array.isArray(l) ? withWaiting(l) : null; }
export async function loadDone(ctx: Who): Promise<Done[] | null> {
  const [{ data: me }, { data: gs }, { data: rts }] = await Promise.all([
    supabase.from("member").select("id").eq("business_id", ctx.business_id).eq("person_id", ctx.person_id).limit(1),
    supabase.from("role_grant").select("member_id,scope_record_type_id,scope_unit_id").eq("business_id", ctx.business_id).eq("permission", "approve").is("revoked_at", null),
    supabase.from("record_type").select("id,label,name").eq("business_id", ctx.business_id)]);
  if (!me || !gs || !rts) return null;
  const mine = gs.filter((g) => g.member_id === me[0]?.id), all = mine.some((g) => !g.scope_record_type_id && !g.scope_unit_id);
  const types = rts.filter((t) => all || mine.some((g) => g.scope_record_type_id === t.id)); if (!types.length) return [];
  const { data: rs } = await supabase.from("record").select("id,record_type_id,draft_id,fields,approved_at,replaces_id,is_void").eq("business_id", ctx.business_id).in("record_type_id", types.map((t) => t.id)).order("approved_at", { ascending: false }).limit(60);
  if (!rs) return null;
  const old = new Set(rs.map((r) => r.replaces_id).filter(Boolean)), last = rs.filter((r) => !old.has(r.id)).slice(0, 30); // what replaces a version is always newer than it
  const dids = last.map((r) => r.draft_id).filter((x): x is string => !!x);
  const { data: src } = dids.length ? await supabase.from("draft_source").select("draft_id,message_id").in("draft_id", dids) : { data: [] }; if (!src) return null;
  const { data: ms } = src.length ? await supabase.from("message").select("id,kind,attachment,sender_label").in("id", [...new Set(src.map((s) => s.message_id))]) : { data: [] }; if (!ms) return null;
  const out: Done[] = last.map((r) => { const t = types.find((x) => x.id === r.record_type_id)!, m = ms.find((x) => x.id === src.find((s) => s.draft_id === r.draft_id)?.message_id);
    return { id: r.id, draft_id: r.draft_id, kind: t.name, rt: t.label, fields: r.fields as Fields, at: r.approved_at, sender: m?.sender_label, photo: m?.kind === "image" ? m.attachment ?? undefined : undefined, changed: !!r.replaces_id && !r.is_void, gone: r.is_void }; });
  stash(doneKey(ctx), out); return withWaiting(out);
}

export type Event = { at: string; by: string | null; what: "read" | "typed" | "edited" | "approved" | "corrected" | "deleted" | "restored"; fields: Fields };
export { changes } from "./changes";
