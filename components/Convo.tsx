"use client";
// A conversation (P-048): 40 messages at a time, shown at once from the phone, then refreshed.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toPhoto, startRecording, recorderSupported, mediaUrl, blobToDataUrl, extOf, MAX_VOICE_SECONDS, type Recording } from "@/lib/media";
import { supabase, type Message } from "@/lib/supabase";
import { dropQueued, enqueue, flushQueue, pendingMedia, readQueue, retryQueued, QUEUE_FLUSHED_EVENT, type Pending } from "@/lib/queue";
import { peek, stash } from "@/lib/offline";
import { dayLabel, merge, mergeLatest, receiptState, seconds as voiceSeconds } from "@/lib/chatText";
import { useBack } from "@/lib/back";
import { clearPush } from "@/lib/push";
import Avatar from "./Avatar";
import Icon from "./Icon";
import Bubble, { type Act, type Status } from "./Bubble";
import { MessageSheet, snippet, type Tag } from "./MessageTools";
import { title, type Ctx, type Item, type Person } from "./Chats";

const PAGE = 40, MAX_PHOTOS = 10, MAX_FILE = 3 * 1024 * 1024;
const SEL = "*, message_tag(tag_id), message_reaction(member_id,kind), message_pin(message_id)";
type Receipt = { person_name: string; last_read_at: string | null; last_delivered_at: string | null };
const draftKey = (id: string) => "bos.draft." + id;
const readDraft = (id: string) => { try { return localStorage.getItem(draftKey(id)) ?? ""; } catch { return ""; } };
const isPinned = (m: Message) => (Array.isArray(m.message_pin) ? m.message_pin.length > 0 : !!m.message_pin);
const fromQueue = (p: Pending, media: string | null): Message => ({ id: p.id, business_id: p.business_id, channel_id: p.channel_id, sent_at: p.sent_at, sender_label: p.sender_label, person_id: p.person_id,
  kind: p.kind ?? "text", text: p.text, attachment: media, reply_to: p.reply_to ?? null, raw: p.kind === "audio" ? `audio:${p.seconds ?? 0}` : undefined });

export default function Convo({ ctx, item, unread, people, online, tags, setTags, onQueue, onBack, onInfo, onRead, members, isAdmin, chats, focus }: {
  ctx: Ctx; item: Item; unread: number; people: Record<string, Person>; online: boolean; tags: Tag[]; setTags: (f: (t: Tag[]) => Tag[]) => void; onQueue: () => void; onBack: () => void; onInfo: () => void; onRead: () => void;
  members: { member_id: string; person_id: string }[]; isAdmin: boolean; chats: Item[]; focus?: string;
}) {
  const id = item.channel_id, name = title(item), group = item.kind === "group";
  const me = members.find((x) => x.person_id === ctx.person_id)?.member_id ?? null;
  const [msgs, setMsgs] = useState<Message[]>([]);
  const [ready, setReady] = useState(false); // something to show, from the phone or the network
  const [more, setMore] = useState(false); const [older, setOlder] = useState(false);
  const [queue, setQueue] = useState<Pending[]>(() => readQueue().filter((p) => p.channel_id === id));
  const [pins, setPins] = useState<Message[]>([]);
  const [quotes, setQuotes] = useState<Record<string, Message | null>>({});
  const [firstNew, setFirstNew] = useState<string | null>(null);
  const [below, setBelow] = useState(0); const [away, setAway] = useState(false); // not at the bottom
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [typing, setTyping] = useState<Record<string, number>>({});
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [text, setText] = useState(() => readDraft(id));
  const [note, setNote] = useState(""); const [good, setGood] = useState(false);
  const [menu, setMenu] = useState<string | null>(null); const [sheetNote, setSheetNote] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null); const [editing, setEditing] = useState<Message | null>(null);
  const [picks, setPicks] = useState<string[] | null>(null); const [caption, setCaption] = useState("");
  const [recording, setRecording] = useState<number | null>(null);
  const rec = useRef<Recording | null>(null);
  const box = useRef<HTMLDivElement>(null); const inputRef = useRef<HTMLTextAreaElement>(null);
  const live = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const atEnd = useRef(true); const keepFrom = useRef<number | null>(null); const placed = useRef(false); const goEnd = useRef(false);
  const list = useRef<Message[]>([]); useEffect(() => { list.current = msgs; }, [msgs]);
  const onReadRef = useRef(onRead); useEffect(() => { onReadRef.current = onRead; });
  const say = (t: string, ok = false) => { setNote(t); setGood(ok); };

  const ids = useRef(new Set<string>()); useEffect(() => { ids.current = new Set(queue.map((q) => q.id)); }, [queue]);
  const local = useCallback((m: Message) => ids.current.has(m.id) || !m.imported_at, []);
  const getReceipts = useCallback(() => { if (document.visibilityState === "visible") supabase.rpc("message_receipts", { p_channel: id }).then(({ data }) => { if (data) setReceipts(data as Receipt[]); }); }, [id]);
  const read = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    clearPush(id);
    supabase.rpc("mark_read", { p_channel: id }).then(() => { onReadRef.current(); live.current?.send({ type: "broadcast", event: "read", payload: {} }); });
  }, [id]);

  const latest = useCallback(async () => {
    const { data } = await supabase.from("message").select(SEL).eq("channel_id", id).order("sent_at", { ascending: false }).limit(PAGE);
    setReady(true); if (!data) return;
    const page = (data as Message[]).reverse(), full = page.length === PAGE;
    setMsgs((prev) => mergeLatest(prev, page, full, local).msgs);
    const was = list.current.filter((m) => !local(m));
    if (!was.length || mergeLatest(was, page, full, () => false).hole) setMore(full);
    stash("convo/" + id, page);
    return page;
  }, [id, local]);

  // Opening: what the phone already knows, then the network.
  useEffect(() => {
    let on = true;
    (async () => {
      const waiting = await Promise.all(readQueue().filter((p) => p.channel_id === id).map(async (p) => fromQueue(p, await pendingMedia(p))));
      const known = await peek<Message[]>("convo/" + id); if (!on) return;
      if (waiting.length || known?.length) { setMsgs((m) => merge(merge(known ?? [], waiting), m)); if (known?.length) { setReady(true); setMore(known.length === PAGE); } }
      const page = await latest(); if (!on || !page) return;
      if (unread > 0) { const others = page.filter((m) => m.person_id !== ctx.person_id); setFirstNew(others[Math.max(0, others.length - unread)]?.id ?? null); }
      read(); getReceipts();
      if (focus) goTo(focus);
      supabase.from("saved_message").select("message_id").then(({ data }) => { if (on && data) setSaved(new Set(data.map((r) => r.message_id as string))); });
      supabase.from("message_pin").select("pinned_at, message:message_id(id,business_id,channel_id,sent_at,sender_label,person_id,kind,text,attachment)").eq("channel_id", id).order("pinned_at").limit(20)
        .then(({ data }) => { if (on && data) setPins(data.map((r) => r.message as unknown as Message).filter((m) => m && m.kind !== "deleted")); });
    })();
    return () => { on = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live: new messages, changes, "écrit…", read marks. A sleeping phone misses them, so everything is asked again on waking up.
  useEffect(() => {
    const ch = supabase.channel("msg-" + id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "message", filter: `channel_id=eq.${id}` }, (p) => {
        const n = p.new as Message; setMsgs((m) => merge(m, [n])); setTyping({}); if (n.person_id !== ctx.person_id) read();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "message", filter: `channel_id=eq.${id}` }, (p) => {
        const n = p.new as Message; setMsgs((m) => m.map((x) => (x.id === n.id ? { ...x, text: n.text, kind: n.kind, edited: n.edited, attachment: n.attachment && x.attachment?.startsWith("data:") ? x.attachment : n.attachment } : x)));
      })
      .on("broadcast", { event: "typing" }, ({ payload }) => { const who = String(payload?.p ?? ""); if (who && who !== ctx.person_id) setTyping((t) => ({ ...t, [who]: Date.now() + 5000 })); })
      .on("broadcast", { event: "read" }, () => getReceipts())
      .subscribe();
    live.current = ch;
    const wake = () => { if (document.visibilityState === "visible" && navigator.onLine) { latest().then(read); getReceipts(); } };
    document.addEventListener("visibilitychange", wake); window.addEventListener("online", wake);
    const t = setInterval(getReceipts, 30000);
    return () => { live.current = null; supabase.removeChannel(ch); document.removeEventListener("visibilitychange", wake); window.removeEventListener("online", wake); clearInterval(t); };
  }, [id, ctx.person_id, latest, read, getReceipts]);
  useEffect(() => {
    const ends = Object.values(typing); if (!ends.length) return;
    const t = setTimeout(() => setTyping((x) => Object.fromEntries(Object.entries(x).filter(([, e]) => e > Date.now()))), Math.max(200, Math.min(...ends) - Date.now() + 50));
    return () => clearTimeout(t);
  }, [typing]);
  useEffect(() => { // what waits on this phone
    const q = () => setQueue(readQueue().filter((p) => p.channel_id === id));
    const sent = () => { q(); setTimeout(() => { if (list.current.some((m) => !m.imported_at && !readQueue().some((p) => p.id === m.id))) latest(); getReceipts(); }, 2500); };
    window.addEventListener("bos-offline-change", q); window.addEventListener(QUEUE_FLUSHED_EVENT, sent);
    return () => { window.removeEventListener("bos-offline-change", q); window.removeEventListener(QUEUE_FLUSHED_EVENT, sent); };
  }, [id, latest, getReceipts]);
  const asked = useRef(new Set<string>());
  useEffect(() => { // quoted messages that are not on the page
    const need = [...new Set(msgs.map((m) => m.reply_to).filter((r): r is string => !!r && !msgs.some((x) => x.id === r) && !asked.current.has(r)))];
    if (!need.length) return; need.forEach((n) => asked.current.add(n));
    supabase.from("message").select("id,business_id,channel_id,sent_at,sender_label,person_id,kind,text,attachment").in("id", need).then(({ data }) => { if (data) setQuotes((q) => ({ ...q, ...Object.fromEntries(data.map((d) => [d.id, d as Message])) })); });
  }, [msgs]);

  // Position: stay where the person is reading; follow new messages only from the bottom.
  const toEnd = () => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; atEnd.current = true; setAway(false); setBelow(0); };
  const lastId = useRef<string | null>(null);
  useLayoutEffect(() => {
    const b = box.current; if (!b || !msgs.length) return;
    const last = msgs[msgs.length - 1], isNew = lastId.current !== null && last.id !== lastId.current; lastId.current = last.id;
    if (keepFrom.current !== null) { b.scrollTop += b.scrollHeight - keepFrom.current; keepFrom.current = null; return; }
    if (focus && !placed.current) return;
    if (firstNew && !placed.current) { const el = document.getElementById("new-line"); if (el) { placed.current = true; b.scrollTop = Math.max(0, el.offsetTop - 60); return; } }
    if (goEnd.current || atEnd.current) { goEnd.current = false; toEnd(); }
    else if (isNew && last.person_id !== ctx.person_id) setBelow((n) => n + 1);
  }, [msgs, firstNew, focus, ctx.person_id]);
  useEffect(() => { // the keyboard opens: the last message stays visible
    const b = box.current; if (!b || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { if (atEnd.current) b.scrollTop = b.scrollHeight; }); ro.observe(b); return () => ro.disconnect();
  }, []);
  function onScroll() {
    const b = box.current; if (!b) return;
    const end = b.scrollHeight - b.scrollTop - b.clientHeight < 80; atEnd.current = end;
    if (end === away) { setAway(!end); if (end) setBelow(0); }
    if (b.scrollTop < 200 && more && !older) loadOlder();
  }
  const busy = useRef(false);
  async function loadOlder() {
    const first = list.current.find((m) => m.imported_at); if (!first || busy.current) return;
    busy.current = true; setOlder(true);
    const { data } = await supabase.from("message").select(SEL).eq("channel_id", id).lte("sent_at", first.sent_at).neq("id", first.id).order("sent_at", { ascending: false }).limit(PAGE);
    if (data) {
      const fresh = (data as Message[]).filter((d) => !list.current.some((m) => m.id === d.id));
      if (fresh.length) { keepFrom.current = box.current?.scrollHeight ?? null; setMsgs((m) => merge(m, fresh)); }
      setMore(data.length === PAGE && fresh.length > 0);
    }
    busy.current = false; setOlder(false);
  }
  const flash = (mid: string) => { const el = document.getElementById("m-" + mid); if (!el) return false; atEnd.current = false; el.scrollIntoView({ block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1500); return true; };
  // Goes to a message, loading the ones in between when it is older than the page.
  async function goTo(mid: string) {
    placed.current = true; if (flash(mid)) return;
    const { data: t } = await supabase.from("message").select("sent_at").eq("id", mid).eq("channel_id", id).maybeSingle();
    if (!t) return say("Message introuvable.");
    for (let i = 0; i < 6; i++) {
      const first = list.current.find((m) => m.imported_at);
      let q = supabase.from("message").select(SEL).eq("channel_id", id).gte("sent_at", t.sent_at); if (first) q = q.lte("sent_at", first.sent_at);
      const { data } = await q.order("sent_at", { ascending: false }).limit(200); if (!data) break;
      const got = data as Message[]; atEnd.current = false; list.current = merge(list.current, got); setMsgs((m) => merge(m, got)); setMore(true);
      if (got.some((m) => m.id === mid)) { setTimeout(() => flash(mid), 60); return; }
      if (got.length < 200) break;
    }
    say("Ce message est trop ancien : utilisez la recherche.");
  }

  const patch = (mid: string, f: (m: Message) => Message) => setMsgs((ms) => ms.map((x) => (x.id === mid ? f(x) : x)));
  const fail = () => { setSheetNote("Action impossible pour le moment. Réessayez."); latest(); };
  async function toggleTag(m: Message, tid: string) {
    setSheetNote(""); const on = (m.message_tag ?? []).some((t) => t.tag_id === tid);
    patch(m.id, (x) => ({ ...x, message_tag: on ? (x.message_tag ?? []).filter((t) => t.tag_id !== tid) : [...(x.message_tag ?? []), { tag_id: tid }] }));
    const { error } = await supabase.rpc("toggle_tag", { p_message: m.id, p_tag: tid }); if (error) fail();
  }
  async function newTag(m: Message, nm: string) {
    setSheetNote(""); const { data, error } = await supabase.rpc("create_tag", { p_business: ctx.business_id, p_name: nm });
    if (error || !data) return fail();
    const tid = data as string;
    setTags((t) => (t.some((x) => x.id === tid) ? t : [...t, { id: tid, name: nm, color: "#6b7280" }].sort((a, b) => a.name.localeCompare(b.name))));
    if (!(m.message_tag ?? []).some((t) => t.tag_id === tid)) await toggleTag(m, tid);
  }
  async function react(m: Message, kind: string) {
    if (!me) return; setSheetNote(""); const on = (m.message_reaction ?? []).some((r) => r.member_id === me && r.kind === kind);
    patch(m.id, (x) => ({ ...x, message_reaction: on ? (x.message_reaction ?? []).filter((r) => !(r.member_id === me && r.kind === kind)) : [...(x.message_reaction ?? []), { member_id: me, kind }] }));
    const { error } = await supabase.rpc("toggle_reaction", { p_message: m.id, p_kind: kind }); if (error) fail();
  }
  async function toggleSave(m: Message) {
    setSheetNote(""); const on = saved.has(m.id);
    setSaved((s) => { const n = new Set(s); if (on) n.delete(m.id); else n.add(m.id); return n; });
    const { error } = await supabase.rpc("toggle_saved", { p_message: m.id }); if (error) fail();
  }
  const pinned = useMemo(() => { const loaded = new Map(msgs.map((m) => [m.id, m])); return merge(pins.filter((p) => !loaded.has(p.id) || isPinned(loaded.get(p.id)!)), msgs.filter((m) => isPinned(m) && m.kind !== "deleted")); }, [pins, msgs]);
  async function togglePin(m: Message) {
    setSheetNote(""); const on = isPinned(m); patch(m.id, (x) => ({ ...x, message_pin: on ? null : { message_id: m.id } }));
    const { error } = await supabase.rpc("toggle_pin", { p_message: m.id }); if (error) fail();
  }
  async function forward(m: Message, channel: string) {
    setSheetNote("");
    if (m.kind === "text") {
      const { data, error } = await supabase.rpc("forward_message", { p_message: m.id, p_channel: channel });
      if (error) return setSheetNote("Impossible de transférer dans cette discussion.");
      if (data) supabase.functions.invoke("notify", { body: { message_id: data } }).catch(() => {});
    } else { // a photo, voice note or document is sent again: each conversation keeps its own file
      const u = m.attachment && await mediaUrl(m.attachment); if (!u) return setSheetNote("Le fichier n'est pas sur ce téléphone et il n'y a pas de réseau.");
      const media = u.startsWith("data:") ? u : await blobToDataUrl(await (await fetch(u)).blob());
      const ok = await enqueue({ id: crypto.randomUUID(), business_id: ctx.business_id, channel_id: channel, person_id: ctx.person_id, sender_label: ctx.name, text: m.text, sent_at: new Date().toISOString(), kind: m.kind as Pending["kind"], media, seconds: voiceSeconds(m.raw) || undefined, ext: m.attachment?.startsWith("data:") ? extOf(media) : m.attachment?.split(".").pop() });
      if (!ok) return setSheetNote("Le téléphone est plein.");
      onQueue(); flushQueue().then(onQueue);
    }
    setMenu(null); say("Message transféré.", true);
  }
  async function createTask(m: Message, t: string, assignee: string, due: string) {
    setSheetNote(""); const { error } = await supabase.rpc("create_task", { p_message: m.id, p_title: t, p_assignee: assignee, p_due: due || null });
    if (error) return setSheetNote("Impossible de créer la tâche."); setMenu(null); say("Tâche créée.", true);
  }
  async function createReport(m: Message) {
    setSheetNote("Lecture du message par l'IA…");
    const { data, error } = await supabase.functions.invoke("extract", { body: { message_id: m.id } });
    const r = (data ?? {}) as { drafts?: number; skipped?: string; error?: string };
    if (error || r.error) return setSheetNote("L'IA n'est pas disponible pour le moment.");
    setMenu(null);
    say(r.drafts ? `${r.drafts} rapport${r.drafts > 1 ? "s" : ""} proposé${r.drafts > 1 ? "s" : ""} : à valider dans À vérifier.`
      : r.skipped === "done" ? "Ce message a déjà été lu par l'IA : voir À vérifier."
      : r.skipped === "direct" ? "Les discussions privées ne sont pas lues par l'IA."
      : "L'IA n'a rien trouvé à enregistrer dans ce message.", !!r.drafts);
  }
  async function removeMessage(m: Message) {
    setSheetNote(""); const { error } = await supabase.rpc("delete_message", { p_message: m.id });
    if (error) return setSheetNote("Impossible de supprimer (hors ligne ?).");
    patch(m.id, (x) => ({ ...x, kind: "deleted", text: "", attachment: null, edited: false })); setMenu(null);
  }

  // Writing
  const focusInput = () => setTimeout(() => inputRef.current?.focus(), 0);
  useLayoutEffect(() => { const t = inputRef.current; if (t) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight + 2, 132) + "px"; } }, [text, recording]);
  const typedAt = useRef(0);
  function write(v: string) {
    setText(v); if (editing) return;
    try { if (v) localStorage.setItem(draftKey(id), v); else localStorage.removeItem(draftKey(id)); } catch {}
    if (v && Date.now() - typedAt.current > 3000) { typedAt.current = Date.now(); live.current?.send({ type: "broadcast", event: "typing", payload: { p: ctx.person_id } }); }
  }
  async function post(p: Pick<Pending, "text"> & Partial<Pending>) {
    const q: Pending = { id: crypto.randomUUID(), business_id: ctx.business_id, channel_id: id, person_id: ctx.person_id, sender_label: ctx.name, sent_at: new Date().toISOString(), reply_to: replyTo?.id ?? null, ...p };
    setReplyTo(null); say(""); goEnd.current = true; setFirstNew(null);
    ids.current.add(q.id); setQueue((x) => [...x, q]); setMsgs((m) => merge(m, [fromQueue(q, q.media ?? null)])); // shown at once
    if (!(await enqueue(q))) { setMsgs((m) => m.filter((x) => x.id !== q.id)); setQueue((x) => x.filter((y) => y.id !== q.id)); if (q.text && !q.kind) setText(q.text); return say("Le téléphone est plein : le message n'a pas pu être gardé."); }
    onQueue(); if (online) flushQueue().then(onQueue);
  }
  async function send() {
    const t = text.trim(); if (!t) return;
    if (editing) {
      const m = editing; say(""); const { error } = await supabase.rpc("edit_message", { p_message: m.id, p_text: t });
      if (error) return say("Impossible de modifier (hors ligne ?).");
      patch(m.id, (x) => ({ ...x, text: t, edited: t !== m.text ? true : x.edited })); setEditing(null); setText(readDraft(id)); return;
    }
    write(""); typedAt.current = 0; await post({ text: t });
  }
  const [reading, setReading] = useState(false);
  async function pick(files: FileList | null) {
    const all = [...(files ?? [])]; if (!all.length) return; say("");
    for (const f of all.filter((x) => x.type === "application/pdf")) {
      if (f.size > MAX_FILE) { say("Ce document est trop lourd (3 Mo au plus)."); continue; }
      await post({ text: f.name, kind: "document", media: await blobToDataUrl(f), ext: "pdf" });
    }
    const photos = all.filter((x) => x.type !== "application/pdf").slice(0, MAX_PHOTOS - (picks?.length ?? 0)); if (!photos.length) return;
    setReading(true); let bad = 0; const out: string[] = [];
    for (const f of photos) { try { out.push(await toPhoto(f)); } catch { bad++; } } // one by one: several at once can close the browser of a small phone
    setReading(false); if (out.length) setPicks((p) => [...(p ?? []), ...out]);
    if (bad) say(bad > 1 ? `${bad} photos n'ont pas pu être lues.` : "Une photo n'a pas pu être lue.");
  }
  async function sendPicks() {
    const ps = picks ?? [], c = caption.trim(); setPicks(null); setCaption("");
    for (let i = 0; i < ps.length; i++) await post({ text: i === 0 ? c : "", kind: "image", media: ps[i] });
  }
  useBack(!!picks, () => { setPicks(null); setCaption(""); });
  useBack(!!menu, () => setMenu(null));

  async function startVoice() {
    say(""); try { rec.current = await startRecording(); } catch { return say("Autorisez le micro dans votre navigateur pour envoyer un message vocal."); }
    setRecording(0);
  }
  async function finishVoice(ok: boolean) {
    const r = rec.current; rec.current = null; setRecording(null); if (!r) return;
    if (!ok) return r.cancel();
    const out = await r.stop(); if (out) await post({ text: "", kind: "audio", media: out.dataUrl, seconds: out.seconds });
  }
  useEffect(() => {
    if (recording === null) return;
    if (recording >= MAX_VOICE_SECONDS) { finishVoice(true); return; }
    const t = setTimeout(() => setRecording((x) => (x === null ? x : x + 1)), 1000); return () => clearTimeout(t);
  }, [recording]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { rec.current?.cancel(); }, []);

  // @mentions
  const names = useMemo(() => members.map((x) => people[x.person_id]?.name).filter(Boolean) as string[], [members, people]);
  const frag = group ? /(?:^|\s)@([^\s@]*)$/.exec(text)?.[1] : undefined;
  const suggestions = frag === undefined ? [] : members.filter((x) => x.person_id !== ctx.person_id && (people[x.person_id]?.name ?? "").toLowerCase().includes(frag.toLowerCase())).slice(0, 5);

  // The same functions for every message, so that an unchanged one is not drawn again.
  const now = useRef({ goTo, react, patch }); useEffect(() => { now.current = { goTo, react, patch }; });
  const act = useMemo<Act>(() => ({
    open: (mid) => { setSheetNote(""); setMenu(mid); },
    reply: (mid) => { const m = list.current.find((x) => x.id === mid); if (m) { setEditing(null); setReplyTo(m); focusInput(); } },
    react: (mid, k) => { const m = list.current.find((x) => x.id === mid); if (m) now.current.react(m, k); },
    jump: (mid) => { now.current.goTo(mid); },
    retry: (mid) => { retryQueued(mid); },
    drop: (mid) => { dropQueued(mid); setMsgs((ms) => ms.filter((x) => x.id !== mid)); },
  }), []);
  const byId = useMemo(() => new Map(msgs.map((m) => [m.id, m])), [msgs]);
  const waiting = useMemo(() => new Map(queue.map((q) => [q.id, q])), [queue]);

  const writers = Object.keys(typing).map((p) => (people[p]?.name ?? "").split(" ")[0]).filter(Boolean);
  const seen = !group && receipts[0] ? [receipts[0].last_read_at, receipts[0].last_delivered_at].filter((x): x is string => !!x && !x.startsWith("1970")).sort((a, b) => Date.parse(b) - Date.parse(a))[0] : undefined;
  const sub = writers.length ? (group ? `${writers.join(", ")} ${writers.length > 1 ? "écrivent" : "écrit"}…` : "écrit…")
    : group ? "Infos du groupe" : seen ? `Vu ${dayLabel(seen).toLowerCase()} à ${new Date(seen).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}` : "";
  const lastPin = pinned[pinned.length - 1]; const touch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
  const keep = (e: React.PointerEvent) => e.preventDefault(); // the keyboard stays open

  return (<div className="convo">
    <div className="top ctop">
      <button onClick={onBack} aria-label="Retour" className="ic"><Icon name="back" size={26} /></button>
      <div onClick={onInfo} style={{ display: "flex", gap: 10, alignItems: "center", flex: 1, minWidth: 0, cursor: group ? "pointer" : "default" }}>
        <Avatar name={name} src={group ? null : item.other_avatar} size={38} />
        <div style={{ minWidth: 0 }}><div className="cut">{name}</div>{sub && <div className={"csub cut" + (writers.length ? " on" : "")}>{sub}</div>}</div>
      </div>
    </div>
    {lastPin && <div onClick={() => goTo(lastPin.id)} className="pinbar"><Icon name="pin" size={16} /><span className="cut"><b>{lastPin.sender_label}</b> : {snippet(lastPin)}</span>{pinned.length > 1 && <span className="muted">{pinned.length}</span>}</div>}
    <div className="body msgs" ref={box} onScroll={onScroll}>
      {!ready && msgs.length === 0 && <p className="muted ctr">Chargement…</p>}
      {ready && msgs.length === 0 && <p className="muted ctr">{online ? "Aucun message. Écrivez le premier." : "Pas de réseau : les messages apparaîtront à la connexion."}</p>}
      {more && <p className="ctr"><button onClick={loadOlder} disabled={older}>{older ? "Chargement…" : "Messages plus anciens"}</button></p>}
      {msgs.map((m, i) => {
        const prev = msgs[i - 1], day = !prev || new Date(prev.sent_at).toDateString() !== new Date(m.sent_at).toDateString();
        const head = (<>{day && <div className="day"><span>{dayLabel(m.sent_at)}</span></div>}{firstNew === m.id && <div className="newline" id="new-line"><span>Nouveaux messages</span></div>}</>);
        if (m.kind === "system") return <div key={m.id}>{head}<div id={"m-" + m.id} className="sys">{m.text}</div></div>;
        const mine = m.person_id === ctx.person_id, who = m.person_id ? people[m.person_id] : undefined, q = waiting.get(m.id);
        const first = day || firstNew === m.id || !prev || prev.kind === "system" || prev.person_id !== m.person_id || prev.sender_label !== m.sender_label || Date.parse(m.sent_at) - Date.parse(prev.sent_at) > 600000;
        const status: Status | undefined = !mine ? undefined : q ? (q.failed ? "failed" : "sending") : receiptState(m, receipts);
        return <div key={m.id}>{head}<Bubble m={m} mine={mine} group={group} first={first} name={who?.name ?? m.sender_label} avatar={who?.avatar} quoted={m.reply_to ? byId.get(m.reply_to) ?? quotes[m.reply_to] : null}
          status={status} why={q?.failed} tags={tags} names={names} saved={saved.has(m.id)} pinned={isPinned(m)} me={me} act={act} /></div>;
      })}
    </div>
    {away && <button className="toend" onClick={toEnd} aria-label="Aller au dernier message"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>{below > 0 && <b>{below}</b>}</button>}
    {(editing || replyTo) && <div className="ctxbar"><Icon name={editing ? "edit" : "reply"} size={18} /><div><b>{editing ? "Modifier le message" : replyTo!.sender_label}</b><div className="muted cut">{snippet((editing ?? replyTo)!)}</div></div>
      <button className="ic" onClick={() => { if (editing) { setEditing(null); setText(readDraft(id)); } setReplyTo(null); }} aria-label="Annuler"><Icon name="close" size={18} /></button></div>}
    {(note || reading) && <div role="status" className="cnote" style={{ color: reading ? undefined : good ? "var(--primary)" : "var(--error)" }}>{reading ? "Préparation des photos…" : note}</div>}
    {(() => { const m = msgs.find((x) => x.id === menu); if (!m) return null;
      return <MessageSheet key={m.id} m={m} tags={tags} activeTags={new Set((m.message_tag ?? []).map((t) => t.tag_id))}
        myReactions={new Set((m.message_reaction ?? []).filter((r) => r.member_id === me).map((r) => r.kind))}
        saved={saved.has(m.id)} pinned={isPinned(m)} canForward={["text", "image", "audio", "document"].includes(m.kind)} note={sheetNote}
        canEdit={m.kind === "text" && m.person_id === ctx.person_id} canDelete={m.person_id === ctx.person_id || (isAdmin && group)}
        onEdit={() => { setMenu(null); setReplyTo(null); setEditing(m); setText(m.text); focusInput(); }} onDelete={() => removeMessage(m)}
        assignees={members.map((x) => ({ id: x.member_id, name: people[x.person_id]?.name ?? "?" }))} meId={me ?? undefined}
        onTask={(t, a, d) => createTask(m, t, a, d)} onReport={m.kind === "text" || m.kind === "image" ? () => createReport(m) : undefined}
        receipts={m.person_id === ctx.person_id ? receipts.map((r) => { const s = receiptState(m, [r]); return { name: r.person_name, state: s === "sent" ? "none" as const : s }; }) : undefined}
        targets={chats.filter((c) => c.channel_id !== id).map((c) => ({ id: c.channel_id, name: title(c) }))}
        onClose={() => setMenu(null)} onReply={() => { setMenu(null); act.reply(m.id); }}
        onTag={(t) => { setMenu(null); toggleTag(m, t); }} onNewTag={(nm) => { setMenu(null); newTag(m, nm); }} onReact={(k) => { setMenu(null); react(m, k); }}
        onSave={() => toggleSave(m)} onPin={() => { setMenu(null); togglePin(m); }} onForward={(c) => forward(m, c)}
        onCopy={() => { navigator.clipboard?.writeText(m.text).catch(() => {}); setMenu(null); say("Texte copié.", true); }} />; })()}
    {picks && <div className="picker">
      <div className="viewer-bar"><button onClick={() => { setPicks(null); setCaption(""); }} aria-label="Annuler"><Icon name="close" size={26} /></button><span>{picks.length} photo{picks.length > 1 ? "s" : ""}</span></div>
      <div className={"picks" + (picks.length === 1 ? " one" : "")}>{picks.map((p, i) => <div key={i}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p} alt={`Photo ${i + 1}`} />{picks.length > 1 && <button aria-label={`Retirer la photo ${i + 1}`} onClick={() => setPicks(picks.filter((_, j) => j !== i))}><Icon name="close" size={18} /></button>}</div>)}</div>
      <div className="composer"><textarea rows={1} placeholder="Ajouter une légende" value={caption} maxLength={1000} onChange={(e) => setCaption(e.target.value)} /><button className="round" onClick={sendPicks} aria-label="Envoyer"><Icon name="send" /></button></div>
    </div>}
    {recording !== null ? (
      <div className="composer">
        <button className="ic" onClick={() => finishVoice(false)} aria-label="Supprimer l'enregistrement"><Icon name="trash" /></button>
        <div className="rec"><i /> {Math.floor(recording / 60)}:{String(recording % 60).padStart(2, "0")}</div>
        <button className="round" onClick={() => finishVoice(true)} aria-label="Envoyer le message vocal"><Icon name="send" /></button>
      </div>
    ) : (
      <div className="composer">
        {suggestions.length > 0 && <div className="sugg">{suggestions.map((x) => <button key={x.member_id} onPointerDown={keep} onClick={() => { write(text.replace(/@([^\s@]*)$/, "@" + (people[x.person_id]?.name ?? "") + " ")); inputRef.current?.focus(); }}>
          <Avatar name={people[x.person_id]?.name ?? "?"} src={people[x.person_id]?.avatar} size={32} />{people[x.person_id]?.name}</button>)}</div>}
        {!editing && <label className="ic" aria-label="Envoyer une photo ou un PDF"><Icon name="camera" size={26} />
          <input type="file" accept="image/*,application/pdf" multiple onChange={(e) => { const f = e.target.files; pick(f).finally(() => { e.target.value = ""; }); }} /></label>}
        <textarea ref={inputRef} rows={1} placeholder="Message" aria-label="Message" value={text} onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !touch && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
        {text.trim() || !recorderSupported()
          ? <button className="round" onPointerDown={keep} onClick={send} aria-label={editing ? "Enregistrer la modification" : "Envoyer"}><Icon name={editing ? "check" : "send"} /></button>
          : <button className="round" onClick={startVoice} aria-label="Message vocal"><Icon name="mic" /></button>}
      </div>
    )}
  </div>);
}
