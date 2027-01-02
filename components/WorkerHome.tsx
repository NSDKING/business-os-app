"use client";
// Home for people whose job is to send information, not to manage (P-029).
// Big buttons with pictures and plain words: take a photo of a sheet, send a voice note, read messages, see what happened to what I sent.
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { enqueue, flushQueue, QUEUE_FLUSHED_EVENT, READ_EVENT, readQueue } from "@/lib/queue";
import { answered } from "@/lib/offline";
import { preparePapers } from "@/lib/reports";
import { toPaper, turnPaper, startRecording, recorderSupported, MAX_VOICE_SECONDS, type Recording } from "@/lib/media";
import Icon from "./Icon";
import { PushPrompt } from "./Notifications";
import { shortName } from "@/lib/doubts";
import { useBack } from "@/lib/back";
import type { Cash } from "./SiteCash";
import type { Ctx } from "./Chats";

type Group = { channel_id: string; name: string };
type ChatItem = { channel_id: string; kind: string; name: string; unread: number };
export type Keeper = { onCheck: () => void; onCash: () => void; onStock: () => void; onDone: (draft?: string) => void };
type Sent = { id: string; kind: string; sent_at: string; label: string; state: "waiting" | "reading" | "mine" | "check" | "ok" | "no" | "kept"; note?: string | null; reviewed?: string | null; draft?: string };
const STATE: Record<Sent["state"], { t: string; c: string }> = {
  waiting: { t: "Pas encore parti : il partira avec le réseau", c: "var(--pending)" },
  reading: { t: "Bien reçu", c: "var(--muted)" },
  mine: { t: "À vérifier par vous", c: "var(--pending)" },
  check: { t: "Le responsable doit vérifier", c: "var(--pending)" },
  ok: { t: "Vérifié ✓", c: "var(--primary)" },
  kept: { t: "Votre réponse est gardée, elle partira avec le réseau", c: "var(--pending)" },
  no: { t: "Refusé", c: "var(--error)" },
};
const tile: React.CSSProperties = { display: "flex", alignItems: "center", gap: 16, width: "100%", minHeight: 88, padding: "14px 18px", margin: "0 0 12px", borderRadius: 18, fontSize: 20, fontWeight: 600, textAlign: "left", cursor: "pointer", border: "1px solid var(--line)", background: "var(--surface)", color: "var(--text)" };

// The employee view of the demo is shown as Paul, with what he sent, so it is not empty (P-040).
const SAMPLE = "Paul";

// A photo on its way (P-055): sent over the network, then read by the AI. Nobody should wonder whether something is happening.
type Track = { id: string; step: "send" | "read"; since: number };
const USUAL = 30, LONG = 100; // seconds: what a reading usually takes, and when we stop waiting on the screen
function PhotoProgress({ track, checks }: { track: Track; checks: boolean }) {
  const [now, setNow] = useState(track.since);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, (now - track.since) / 1000), reading = track.step === "read";
  const say = reading ? (s < USUAL ? "Environ 30 secondes." : "Encore un peu de patience.") : s < 20 ? "Gardez l’application ouverte." : "Le réseau est lent. Gardez l’application ouverte.";
  return (<div className="card trk" role="status">
    <ol><li className={reading ? "ok" : "on"}>{reading ? "Photo envoyée" : "Envoi de la photo…"}</li><li className={reading ? "on" : ""}>{reading ? "Lecture en cours…" : "Lecture"}</li><li>{checks ? "Prêt à vérifier" : "Le responsable vérifie"}</li></ol>
    <div className="trk-bar"><i className={reading ? "" : "go"} style={reading ? { transform: `scaleX(${Math.min(0.95, 0.06 + (s / USUAL) * 0.8)})` } : undefined} /></div>
    <p className="muted">{say}</p></div>);
}

function savedGroup() {
  try { return localStorage.getItem("bos.sendTo") ?? ""; } catch { return ""; }
}

// Sends a photo to the person's usual group, from any simple screen.
export async function sendPhoto(ctx: Ctx, f: File): Promise<"sent" | "queued"> {
  const { data } = await supabase.rpc("chat_list", { p_business: ctx.business_id });
  const gs = ((data as ChatItem[] | null) ?? []).filter((i) => i.kind === "group").map((g) => g.channel_id);
  const saved = savedGroup();
  const to = gs.includes(saved) ? saved : gs[0]; if (!to) throw new Error("no group");
  const id = crypto.randomUUID();
  const kept = await enqueue({ id, business_id: ctx.business_id, channel_id: to, person_id: ctx.person_id, sender_label: ctx.name, text: "", sent_at: new Date().toISOString(), kind: "image", media: (await toPaper(f)).url });
  if (!kept) throw new Error("not kept");
  if (navigator.onLine) await flushQueue();
  window.dispatchEvent(new Event("bos-offline-change"));
  return readQueue().some((p) => p.id === id) ? "queued" : "sent";
}

export default function WorkerHome({ ctx, online, onMessages, onSettings, sample = false, keeper }: { ctx: Ctx; sample?: boolean; keeper?: Keeper; online: boolean; onMessages: () => void; onSettings: () => void }) {
  const [groups, setGroups] = useState<Group[]>([]); const [to, setTo] = useState("");
  const [done, setDone] = useState(""); const [err, setErr] = useState("");
  const [rec, setRec] = useState<number | null>(null); const r = useRef<Recording | null>(null); const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [sent, setSent] = useState<Sent[]>([]); const [unread, setUnread] = useState(0);
  // Somebody who also checks papers and keeps a cash box or the stock (P-045): the same page, with these jobs on top.
  const [check, setCheck] = useState(0); const [cash, setCash] = useState<Cash["accounts"]>([]); const isKeeper = !!keeper;
  const [kinds, setKinds] = useState<{ names: string[]; labels: string[] } | null>(null); // the papers this person checks (null: not known yet)

  const [track, setTrack] = useState<Track | null>(null); const waiting = useRef(""); const over = useRef(new Set<string>());

  const loadSent = useCallback(async () => {
    const { data: ms } = await supabase.from("message").select("id,kind,sent_at").eq("business_id", ctx.business_id).or(sample ? `person_id.eq.${ctx.person_id},sender_label.eq.${SAMPLE}` : `person_id.eq.${ctx.person_id}`).in("kind", ["image", "audio"]).order("sent_at", { ascending: false }).limit(8);
    const ids = (ms ?? []).map((m) => m.id);
    const { data: src } = ids.length ? await supabase.from("draft_source").select("draft_id,message_id").in("message_id", ids) : { data: [] };
    const dids = (src ?? []).map((s) => s.draft_id);
    const { data: ds } = dids.length ? await supabase.from("draft").select("id,status,review_note,reviewed_at,record_type_id").in("id", dids) : { data: [] };
    const { data: rts } = await supabase.from("record_type").select("id,name,label").eq("business_id", ctx.business_id);
    const mine = new Set<string>(); let all = false;
    if (isKeeper) {
      const { data: me } = await supabase.from("member").select("id").eq("business_id", ctx.business_id).eq("person_id", ctx.person_id).limit(1);
      const { data: g } = me?.[0] ? await supabase.from("role_grant").select("scope_record_type_id,scope_unit_id").eq("member_id", me[0].id).eq("permission", "approve").is("revoked_at", null) : { data: [] };
      for (const x of g ?? []) { if (x.scope_record_type_id) mine.add(x.scope_record_type_id); else if (!x.scope_unit_id) all = true; }
      if (g && rts) { const k = rts.filter((x) => all || mine.has(x.id)); setKinds({ names: k.map((x) => x.name), labels: k.map((x) => x.label) }); }
      const { data: ps } = await supabase.from("draft").select("id,record_type_id").eq("business_id", ctx.business_id).eq("status", "proposed");
      const said = answered(), n = (ps ?? []).filter((p) => (all || mine.has(p.record_type_id)) && !said.has(p.id)).length;
      if (ps) setCheck(n); if (n && navigator.onLine) preparePapers(ctx).catch(() => {}); // ready on the phone before the touch
      const { data: c } = await supabase.rpc("site_cash", { p_business: ctx.business_id });
      if (c) setCash((c as Cash).accounts ?? []);
    }
    const lab = new Map((rts ?? []).map((x) => [x.id, x.label]));
    const local: Sent[] = readQueue().filter((p) => p.business_id === ctx.business_id && (p.kind === "image" || p.kind === "audio")).map((p) => ({ id: p.id, kind: p.kind!, sent_at: p.sent_at, label: p.kind === "image" ? "Photo" : "Message vocal", state: p.failed ? "no" : "waiting", note: p.failed }));
    const out: Sent[] = (ms ?? []).map((m) => {
      const s = (src ?? []).find((x) => x.message_id === m.id); const d = s && (ds ?? []).find((x) => x.id === s.draft_id);
      const base = m.kind === "image" ? "Photo" : "Message vocal";
      if (!d) return { id: m.id, kind: m.kind, sent_at: m.sent_at, label: base, state: "reading" };
      const state: Sent["state"] = d.status === "proposed" ? answered().has(d.id) ? "kept" : (all || mine.has(d.record_type_id) ? "mine" : "check") : d.status === "rejected" ? "no" : "ok";
      return { id: m.id, kind: m.kind, sent_at: m.sent_at, label: lab.get(d.record_type_id) ?? base, state, note: d.review_note, reviewed: d.reviewed_at, draft: state === "ok" && (all || mine.has(d.record_type_id)) ? d.id : undefined };
    });
    setSent([...local, ...out.filter((o) => !local.some((l) => l.id === o.id))]);
    // Opened again while a photo is being read: the steps come back.
    const last = out[0]; if (last?.kind === "image" && last.state === "reading" && !over.current.has(last.id) && Date.now() - Date.parse(last.sent_at) < LONG * 1000)
      setTrack((t) => t ?? { id: last.id, step: "read", since: Date.parse(last.sent_at) });
  }, [ctx, sample, isKeeper]);
  // The end of a reading, told by whichever comes first: the AI's answer, a new paper, or a look every 4 seconds (a weak network loses the first two).
  const finish = useCallback((id: string, how: "read" | "none" | "failed" | "long") => {
    if (over.current.has(id)) return; over.current.add(id); setTrack(null); loadSent();
    if (how === "read") setDone(isKeeper ? "Photo lue ✓  Vérifiez-la maintenant." : "Photo lue ✓  Le responsable va vérifier.");
    else if (how === "none") setErr("Aucun papier reconnu sur cette photo. Reprenez-la, la feuille à plat et à la lumière.");
    else setErr("La photo est bien gardée, mais sa lecture n’a pas abouti. Touchez « Faire lire la photo » plus bas.");
    document.querySelector(".whome")?.scrollTo({ top: 0 });
  }, [isKeeper, loadSent]);
  const readId = track?.step === "read" ? track.id : "", readSince = track?.since ?? 0;
  useEffect(() => {
    if (!readId) return;
    const look = async () => { const { data } = await supabase.from("draft_source").select("draft_id").eq("message_id", readId).limit(1); if (data?.length) finish(readId, "read"); else if (Date.now() - readSince > LONG * 1000) finish(readId, "long"); };
    const heard = (e: Event) => { const d = (e as CustomEvent).detail as { id: string; drafts?: number; skipped?: string; error?: string }; if (d.id !== readId) return; if (d.error) finish(readId, "failed"); else if (d.drafts || d.skipped === "done") finish(readId, "read"); else finish(readId, "none"); };
    const t = setInterval(look, 4000); window.addEventListener(READ_EVENT, heard);
    return () => { clearInterval(t); window.removeEventListener(READ_EVENT, heard); };
  }, [readId, readSince, finish]);
  useEffect(() => {
    if (!isKeeper) return;
    const sub = supabase.channel("home-" + ctx.business_id).on("postgres_changes", { event: "INSERT", schema: "public", table: "draft", filter: `business_id=eq.${ctx.business_id}` }, () => loadSent()).subscribe();
    return () => { supabase.removeChannel(sub); };
  }, [isKeeper, ctx.business_id, loadSent]);

  useEffect(() => { // an answer that was waiting has left: the count and the list follow
    let n = answered().size; const f = () => { const k = answered().size; if (k !== n) { n = k; loadSent(); } };
    window.addEventListener("bos-offline-change", f); return () => window.removeEventListener("bos-offline-change", f);
  }, [loadSent]);

  const loadGroups = useCallback(async () => {
    const { data } = await supabase.rpc("chat_list", { p_business: ctx.business_id });
    if (!data) return;
    const items = data as ChatItem[];
    const gs = items.filter((i) => i.kind === "group").map((i) => ({ channel_id: i.channel_id, name: i.name }));
    setGroups(gs); setUnread(items.reduce((t, i) => t + (i.unread || 0), 0));
    const saved = savedGroup();
    setTo((prev) => gs.find((g) => g.channel_id === saved)?.channel_id ?? gs.find((g) => g.channel_id === prev)?.channel_id ?? gs[0]?.channel_id ?? "");
  }, [ctx.business_id]);

  useEffect(() => {
    loadGroups();
    loadSent();
  }, [loadGroups, loadSent]);

  const prevOnline = useRef(online);
  useEffect(() => {
    if (online && !prevOnline.current) { loadGroups(); loadSent(); }
    prevOnline.current = online;
  }, [online, loadGroups, loadSent]);

  useEffect(() => {
    const onFlushed = () => {
      const id = waiting.current, gone = !!id && !readQueue().some((p) => p.id === id);
      if (gone) { waiting.current = ""; setTrack({ id, step: "read", since: Date.now() }); }
      setDone((d) => d.startsWith("Gardé") ? (gone ? "" : isKeeper ? "Envoyé ✓" : "Envoyé ✓  Le responsable va vérifier.") : d);
      loadSent();
      loadGroups();
    };
    window.addEventListener(QUEUE_FLUSHED_EVENT, onFlushed);
    return () => window.removeEventListener(QUEUE_FLUSHED_EVENT, onFlushed);
  }, [isKeeper, loadSent, loadGroups]);

  async function send(kind: "image" | "audio", media: string, seconds?: number) {
    let dest = to;
    if (!dest) {
      const { data } = await supabase.rpc("chat_list", { p_business: ctx.business_id });
      const gs = ((data as ChatItem[] | null) ?? []).filter((i) => i.kind === "group").map((g) => g.channel_id);
      const saved = savedGroup();
      dest = gs.includes(saved) ? saved : (gs[0] ?? "");
      if (dest) setTo(dest);
    }
    if (!dest) return setErr("Aucun groupe pour envoyer. Demandez au responsable de vous ajouter.");
    const id = crypto.randomUUID();
    const kept = await enqueue({ id, business_id: ctx.business_id, channel_id: dest, person_id: ctx.person_id, sender_label: ctx.name, text: "", sent_at: new Date().toISOString(), kind, media, seconds });
    if (!kept) return setErr("Le téléphone est plein : l'envoi n'a pas pu être gardé. Réessayez avec du réseau.");
    const tryNow = online && (typeof navigator === "undefined" || navigator.onLine);
    const offlineMsg = "Gardé sur le téléphone ✓  Il partira dès qu'il y aura du réseau.";
    const image = kind === "image"; if (image) waiting.current = id;
    if (!tryNow) setDone(offlineMsg);
    else {
      if (image) setTrack({ id, step: "send", since: Date.now() }); else setDone(keeper ? "Envoyé ✓  Votre message est dans le groupe." : "Envoyé ✓  Le responsable va vérifier.");
      await flushQueue();
      if (readQueue().some((p) => p.id === id)) { setTrack((t) => (t?.id === id ? null : t)); setDone(offlineMsg); }
      else if (image && waiting.current === id) { waiting.current = ""; setTrack({ id, step: "read", since: Date.now() }); }
    }
    window.dispatchEvent(new Event("bos-offline-change")); await loadSent();
  }
  async function photo(f?: File) { if (!f) return; setErr(""); setDone(""); try { setShot((await toPaper(f)).url); } catch { setErr("La photo n'a pas pu être lue. Réessayez."); } }
  // The photo is shown before it goes: upright, whole and readable, or it is taken again.
  const [shot, setShot] = useState(""); useBack(!!shot, () => setShot(""));
  async function sendShot() { const u = shot; setShot(""); await send("image", u); }
  async function startVoice() {
    setErr(""); setDone("");
    try { r.current = await startRecording(); } catch { return setErr("Le téléphone a refusé le micro. Autorisez le micro puis réessayez."); }
    setRec(0); timer.current = setInterval(() => setRec((s) => { const n = (s ?? 0) + 1; if (n >= MAX_VOICE_SECONDS) stopVoice(true); return n; }), 1000);
  }
  async function stopVoice(keep: boolean) {
    if (timer.current) clearInterval(timer.current); timer.current = null; setRec(null);
    const x = r.current; r.current = null; if (!x) return;
    if (!keep) return x.cancel();
    const out = await x.stop(); if (out) await send("audio", out.dataUrl, out.seconds);
  }

  // A photo the AI has not read: one touch asks it again. A paper to check opens the check.
  const [reading, setReading] = useState("");
  const notRead = (s: Sent) => s.state === "reading" && s.kind === "image" && s.id !== track?.id && (over.current.has(s.id) || Date.now() - Date.parse(s.sent_at) > LONG * 1000);
  async function readAgain(id: string) {
    setReading(id); setErr(""); setDone("");
    const { data, error } = await supabase.functions.invoke("extract", { body: { message_id: id } });
    const r = (data ?? {}) as { drafts?: number; skipped?: string; error?: string };
    await loadSent(); setReading("");
    if (error || r.error) setErr(navigator.onLine ? "La photo n'a pas pu être lue pour le moment. Elle est bien gardée : réessayez plus tard." : "Pas de réseau. Réessayez quand il revient.");
    else if (r.drafts || r.skipped === "done") setDone(keeper ? "Photo lue ✓  Vérifiez-la maintenant." : "Photo lue ✓  Le responsable va vérifier.");
    else setErr("Aucun papier reconnu sur cette photo. Reprenez-la, la feuille à plat et à la lumière.");
    document.querySelector(".whome")?.scrollTo({ top: 0 });
  }

  // A refused photo or voice note asks to be sent again (P-039), until something of the same kind has gone since.
  const redo = track ? undefined : sent.find((s) => s.state === "no" && s.reviewed && !sent.some((x) => x.kind === s.kind && x.sent_at > s.reviewed!));

  if (shot) return (<div className="paper">
    <p>Les chiffres sont-ils <b>droits et lisibles</b> ?</p>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <div><img src={shot} alt="Votre photo" /></div>
    <button className="primary big" onClick={sendShot}><Icon name="send" size={28} />Oui, envoyer</button>
    <section><button className="big" onClick={async () => { try { setShot(await turnPaper(shot)); } catch {} }}>Tourner</button>
      <label className="big">Reprendre<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { photo(e.target.files?.[0]); e.target.value = ""; }} /></label></section>
  </div>);
  return (<div className="body whome" style={{ paddingTop: 16 }}>
    <h2 style={{ margin: "0 0 4px" }}>Bonjour {sample ? SAMPLE : shortName(ctx.name)}</h2>
    <p className="muted" style={{ margin: "0 0 16px", fontSize: 17 }}>Que voulez-vous faire ?</p>
    {done && <div className="card" style={{ fontSize: 18, fontWeight: 600, color: "var(--primary)", borderLeft: "6px solid var(--primary)" }}>{done}</div>}
    {track && <PhotoProgress key={track.step + track.id} track={track} checks={isKeeper} />}
    {err && <div className="card" style={{ fontSize: 17, color: "var(--error)" }}>{err}</div>}

    {!sample && rec === null && <PushPrompt businessId={ctx.business_id} />}

    {redo && rec === null && <section style={{ padding: 16, margin: "0 0 14px", borderRadius: 16, background: "var(--bad-bg)", border: "2px solid var(--error)" }}>
      <h3 style={{ margin: 0, fontSize: 21 }}>{redo.kind === "image" ? "Photo à refaire" : "Message à refaire"}</h3>
      <p style={{ margin: "6px 0 14px", fontSize: 17 }}>{redo.label}{redo.note ? <> : <b>{redo.note.charAt(0).toLowerCase() + redo.note.slice(1)}</b></> : null}.{/floue/i.test(redo.note ?? "") ? " Posez la feuille à plat, à la lumière." : ""}</p>
      {redo.kind === "image" ? <label style={{ ...tile, justifyContent: "center", minHeight: 64, margin: 0, background: "var(--primary)", color: "#fff", border: 0 }}><Icon name="camera" size={30} />Reprendre la photo
          <input type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={(e) => { photo(e.target.files?.[0]); e.target.value = ""; }} /></label>
        : recorderSupported() && <button style={{ ...tile, justifyContent: "center", minHeight: 64, margin: 0, background: "var(--primary)", color: "#fff", border: 0 }} onClick={startVoice}><Icon name="mic" size={30} />Refaire le message</button>}
    </section>}

    {rec !== null ? <div className="card" style={{ textAlign: "center", padding: 24 }}>
      <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 6 }}><span style={{ display: "inline-block", width: 14, height: 14, borderRadius: "50%", background: "var(--error)", marginRight: 8 }} />Parlez maintenant</div>
      <div style={{ fontSize: 32, fontWeight: 700, marginBottom: 16 }}>{Math.floor(rec / 60)}:{String(rec % 60).padStart(2, "0")}</div>
      <button className="primary" style={{ ...tile, justifyContent: "center", background: "var(--primary)", color: "#fff", border: 0 }} onClick={() => stopVoice(true)}><Icon name="send" size={32} />Terminé : envoyer</button>
      <button style={{ ...tile, justifyContent: "center", minHeight: 64, fontSize: 18 }} onClick={() => stopVoice(false)}><Icon name="close" size={28} />Annuler</button></div> : <>
      {keeper && check > 0 && <button style={{ ...tile, background: "var(--primary)", color: "#fff", border: 0, minHeight: 104, fontSize: 24 }} onClick={keeper.onCheck}><Icon name="check" size={44} />
        <span>À vérifier : {check}<div style={{ fontSize: 17, fontWeight: 400 }}>{check > 1 ? "Des papiers vous attendent" : "Un papier vous attend"}</div></span></button>}
      <label style={tile}><span style={{ width: 56, height: 56, borderRadius: 16, background: "var(--primary)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Icon name="camera" size={34} /></span>
        <span>{keeper ? "Photo d’un papier" : "Photo d’une fiche"}<div className="muted" style={{ fontSize: 15, fontWeight: 400 }}>{kinds && kinds.labels.length > 0 && kinds.labels.length <= 2 ? kinds.labels.join(", ") : keeper ? "Bon, présence, pesée, cahier de caisse…" : "Fiche de production, de présence, bon…"}</div></span>
        <input type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={(e) => { photo(e.target.files?.[0]); e.target.value = ""; }} /></label>
      {keeper && cash.length > 0 && <button style={tile} onClick={keeper.onCash}><span style={{ width: 56, height: 56, borderRadius: 16, background: "var(--surface-2, #e8f0eb)", color: "var(--primary)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Icon name="money" size={34} /></span>
        <span>Caisse<div className="muted" style={{ fontSize: 17, fontWeight: 600 }}>{cash.some((a) => a.started) ? `${Math.round(cash.reduce((t, a) => t + a.balance, 0)).toLocaleString("fr-FR")} F` : "À commencer"}</div></span></button>}
      {keeper && (cash.length > 0 || kinds?.names.some((n) => ["delivery_note", "weighing_slip", "loading_order"].includes(n))) && <button style={tile} onClick={keeper.onStock}><span style={{ width: 56, height: 56, borderRadius: 16, background: "var(--surface-2, #e8f0eb)", color: "var(--primary)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Icon name="briefcase" size={34} /></span>
        <span>Magasin<div className="muted" style={{ fontSize: 15, fontWeight: 400 }}>Ce qu’il y a en stock</div></span></button>}
      {recorderSupported() && <button style={tile} onClick={startVoice}><span style={{ width: 56, height: 56, borderRadius: 16, background: "var(--primary)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Icon name="mic" size={34} /></span>
        <span>Message vocal<div className="muted" style={{ fontSize: 15, fontWeight: 400 }}>Dites ce qui s&apos;est passé</div></span></button>}
      <button style={tile} onClick={onMessages}><span style={{ width: 56, height: 56, borderRadius: 16, background: "var(--surface-2, #e8f0eb)", color: "var(--primary)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none", position: "relative" }}><Icon name="chat" size={34} />
        {unread > 0 && <span style={{ position: "absolute", top: -6, right: -6, minWidth: 24, height: 24, borderRadius: 12, background: "var(--error)", color: "#fff", fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 6px" }}>{unread}</span>}</span>
        <span>Messages<div className="muted" style={{ fontSize: 15, fontWeight: 400 }}>{unread > 0 ? `${unread} nouveau${unread > 1 ? "x" : ""}` : "Écrire et lire"}</div></span></button>
      {groups.length > 1 && <div className="muted" style={{ fontSize: 15, margin: "0 0 16px" }}>Les photos et vocaux vont dans :{" "}
        <select value={to} style={{ fontSize: 16, minHeight: 40, borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--text)" }} onChange={(e) => { setTo(e.target.value); try { localStorage.setItem("bos.sendTo", e.target.value); } catch {} }}>
          {groups.map((g) => <option key={g.channel_id} value={g.channel_id}>{g.name}</option>)}</select></div>}
    </>}

    <div className="card"><h3 style={{ marginBottom: 6 }}>Ce que j&apos;ai envoyé</h3>
      {sent.length === 0 && <p className="muted">Rien pour l&apos;instant.</p>}
      {sent.map((s) => <div key={s.id} onClick={() => { if (reading) return; if (s.draft) keeper?.onDone(s.draft); else if (s.state === "mine") keeper?.onCheck(); else if (notRead(s)) readAgain(s.id); }} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: "1px solid var(--line)" }}>
        <Icon name={s.kind === "image" ? "camera" : "mic"} size={24} />
        <div style={{ flex: 1 }}><div style={{ fontSize: 16 }}>{s.label} · {new Date(s.sent_at).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</div>
          <div style={{ fontSize: 15, fontWeight: 600, color: STATE[s.state].c }}>{notRead(s) ? "Bien reçu, pas encore lu" : s.state === "reading" && s.kind === "image" ? "Lecture en cours…" : STATE[s.state].t}{s.note ? ` : ${s.note}` : ""}</div>
          {notRead(s) && <button className="primary" style={{ minHeight: 48, marginTop: 8, fontSize: 17 }} disabled={!!reading}>{reading === s.id ? "Lecture en cours…" : "Faire lire la photo"}</button>}</div>{s.draft && <span className="rv-go"><Icon name="back" size={20} /></span>}</div>)}
      {keeper && <button style={{ minHeight: 48, width: "100%", marginTop: 8, fontSize: 17 }} onClick={() => keeper.onDone()}>Voir les rapports validés</button>}</div>

    <button style={{ minHeight: 48, width: "100%", marginTop: 4 }} onClick={onSettings}><Icon name="sliders" size={20} /> Réglages</button>
  </div>);
}
