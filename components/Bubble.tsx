"use client";
// One message. Memoised: on a cheap phone only the message that changed is drawn again (P-048).
import { memo, useEffect, useRef, useState } from "react";
import type { Message } from "@/lib/supabase";
import { mediaUrl, slowNetwork } from "@/lib/media";
import { useBack } from "@/lib/back";
import { seconds as voiceSeconds, splitText } from "@/lib/chatText";
import Avatar from "./Avatar";
import Icon from "./Icon";
import { REACTIONS, TagPills, snippet, type Tag } from "./MessageTools";

export type Status = "sending" | "failed" | "sent" | "delivered" | "read";
export type Act = {
  open: (id: string) => void; reply: (id: string) => void; react: (id: string, kind: string) => void;
  jump: (id: string) => void; retry: (id: string) => void; drop: (id: string) => void;
};
const LABEL: Record<Status, string> = { sending: "Envoi en cours", failed: "Non envoyé", sent: "Envoyé", delivered: "Distribué", read: "Lu" };
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// Downloads only when the message is near the screen, and on a very slow network only when touched.
function useMedia(path: string | null, auto = true) {
  const [url, setUrl] = useState<string | null>(path?.startsWith("data:") ? path : null);
  const [st, setSt] = useState<"idle" | "loading" | "ask" | "fail">("idle");
  const ref = useRef<HTMLDivElement>(null); const on = useRef(true);
  useEffect(() => { on.current = true; return () => { on.current = false; }; }, []);
  const get = async () => {
    if (!path) return null; setSt("loading");
    const u = await mediaUrl(path); if (on.current) { if (u) setUrl(u); setSt(u ? "idle" : "fail"); } return u;
  };
  useEffect(() => {
    if (!path || url || !auto || !ref.current) return;
    const io = new IntersectionObserver(async (es) => {
      if (!es.some((e) => e.isIntersecting)) return; io.disconnect();
      const have = await mediaUrl(path, true); if (!on.current) return;
      if (have) return setUrl(have);
      if (slowNetwork()) setSt("ask"); else get();
    }, { root: ref.current.closest(".msgs"), rootMargin: "400px" });
    io.observe(ref.current); return () => io.disconnect();
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  return { url, st, get, ref };
}

function Photo({ m }: { m: Message }) {
  const { url, st, get, ref } = useMedia(m.attachment); const [big, setBig] = useState(false);
  return (<>
    <div ref={ref} className="ph" onClick={() => (url ? setBig(true) : st !== "loading" && get())}>
      {url ? (/* eslint-disable-next-line @next/next/no-img-element */ <img src={url} alt="Photo" decoding="async" />)
        : <span>{st === "ask" ? "Toucher pour charger" : st === "fail" ? "Pas chargée. Toucher pour réessayer" : "Chargement…"}</span>}
    </div>
    {big && url && <Viewer url={url} onClose={() => setBig(false)} />}
  </>);
}
function Viewer({ url, onClose }: { url: string; onClose: () => void }) {
  const [zoom, setZoom] = useState(false); useBack(true, onClose);
  return (<div className="viewer">
    <div className="viewer-bar"><button onClick={onClose} aria-label="Fermer"><Icon name="close" size={26} /></button>
      <a href={url} download="photo.jpg">Enregistrer</a></div>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <div className={"viewer-in" + (zoom ? " zoom" : "")} onClick={() => setZoom(!zoom)}><img src={url} alt="Photo agrandie" /></div>
  </div>);
}

let playing: HTMLAudioElement | null = null;
function Voice({ m }: { m: Message }) {
  const { url, st, get, ref } = useMedia(m.attachment, false);
  const a = useRef<HTMLAudioElement | null>(null); const [on, setOn] = useState(false); const [at, setAt] = useState(0); const [rate, setRate] = useState(1);
  const total = voiceSeconds(m.raw);
  useEffect(() => () => { a.current?.pause(); }, []);
  async function toggle() {
    if (on) return a.current?.pause();
    const src = url ?? await get(); if (!src) return;
    if (!a.current) {
      const el = a.current = new Audio(src);
      el.ontimeupdate = () => setAt(el.currentTime); el.onplay = () => setOn(true); el.onpause = () => setOn(false);
      el.onended = () => { setOn(false); setAt(0); el.currentTime = 0; };
    }
    if (playing && playing !== a.current) playing.pause();
    playing = a.current; a.current.playbackRate = rate; a.current.play().catch(() => setOn(false));
  }
  const dur = total || (a.current && Number.isFinite(a.current.duration) ? a.current.duration : 0);
  return (<div ref={ref} className="voice">
    <button onClick={toggle} aria-label={on ? "Pause" : "Écouter"}>{st === "loading" ? "…" : <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d={on ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M7 4l13 8-13 8z"} /></svg>}</button>
    <div className="voice-bar" onClick={(e) => { if (!a.current || !dur) return; const r = e.currentTarget.getBoundingClientRect(); a.current.currentTime = ((e.clientX - r.left) / r.width) * dur; }}>
      <i style={{ width: `${dur ? Math.min(100, (at / dur) * 100) : 0}%` }} /></div>
    <span>{st === "fail" ? "Pas de réseau" : mmss(on || at ? at : total)}</span>
    {(on || at > 0) && <button className="rate" onClick={() => { const r = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1; setRate(r); if (a.current) a.current.playbackRate = r; }} aria-label="Vitesse">{String(rate).replace(".", ",")}×</button>}
  </div>);
}
function FileRow({ m }: { m: Message }) {
  const { url, st, get, ref } = useMedia(m.attachment, false);
  async function open() { const u = url ?? await get(); if (!u) return; const l = document.createElement("a"); l.href = u; l.download = m.text || "document.pdf"; l.click(); }
  return <div ref={ref}><button onClick={open} className="filerow"><Icon name="doc" size={26} /><span>{m.text || "Document"}<small>{st === "loading" ? "Chargement…" : st === "fail" ? "Pas de réseau" : "PDF"}</small></span></button></div>;
}

function Text({ text, names }: { text: string; names: string[] }) {
  return <div className="tx">{splitText(text, names).map((p, i) => p.k === "mention" ? <b key={i}>{p.t}</b>
    : p.k === "link" ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer">{p.t}</a>
    : p.k === "phone" ? <a key={i} href={p.href}>{p.t}</a> : p.t)}</div>;
}

function Bubble(p: {
  m: Message; mine: boolean; group: boolean; first: boolean; name: string; avatar?: string | null; quoted?: Message | null;
  status?: Status; why?: string; tags: Tag[]; names: string[]; saved: boolean; pinned: boolean; me: string | null; act: Act;
}) {
  const { m, mine, act } = p; const ai = m.sender_label === "Assistant";
  const waiting = p.status === "sending" || p.status === "failed";
  // Swipe right to reply, long press for every action. The movement is drawn directly, without going through React.
  const row = useRef<HTMLDivElement>(null); const g = useRef<{ x: number; y: number; dx: number; t: number } | null>(null);
  const reset = () => { if (g.current) window.clearTimeout(g.current.t); g.current = null; if (row.current) { row.current.style.transform = ""; row.current.parentElement?.classList.remove("swiping"); } };
  const menu = () => { reset(); if (m.kind !== "deleted" && !waiting) act.open(m.id); };
  const hand = {
    onPointerDown: (e: React.PointerEvent) => {
      if ((e.target as HTMLElement).closest("button,a") || (e.pointerType === "mouse" && e.button !== 0)) return;
      g.current = { x: e.clientX, y: e.clientY, dx: 0, t: e.pointerType === "mouse" ? 0 : window.setTimeout(() => { navigator.vibrate?.(15); menu(); }, 450) };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = g.current; if (!s) return; const dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (!s.dx && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) return reset();
      if (dx > 10 && !waiting && m.kind !== "deleted") {
        window.clearTimeout(s.t); if (!s.dx) { try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} row.current?.parentElement?.classList.add("swiping"); }
        s.dx = Math.min(dx, 90); if (row.current) row.current.style.transform = `translateX(${s.dx}px)`;
      }
    },
    onPointerUp: () => { const ok = (g.current?.dx ?? 0) >= 60; reset(); if (ok) act.reply(m.id); },
    onPointerCancel: reset, onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); menu(); },
  };
  const counts = REACTIONS.map((r) => ({ ...r, n: (m.message_reaction ?? []).filter((x) => x.kind === r.kind).length, mine: (m.message_reaction ?? []).some((x) => x.kind === r.kind && x.member_id === p.me) })).filter((r) => r.n > 0);
  const media = m.kind === "image" || m.kind === "audio" || m.kind === "document";
  return (<div id={"m-" + m.id} className="mrow">
    <span className="swipe" aria-hidden><Icon name="reply" size={24} /></span>
    <div ref={row} className={"mline" + (mine ? " mine" : "")}>
      {p.group && !mine && <div className="mav">{p.first && <Avatar name={ai ? "IA" : p.name} src={p.avatar} size={30} />}</div>}
      <div className={"msg" + (mine ? " me" : "") + (ai ? " ai" : "") + (p.first ? " first" : "") + (m.kind === "image" ? " pic" : "")} {...hand}>
        <button className="dots" onClick={menu} aria-label="Actions du message"><Icon name="more" size={18} /></button>
        {p.first && !mine && (p.group || ai) && <div className="who">{ai ? "Assistant" : p.name}</div>}
        {m.forwarded_from && <div className="fw"><Icon name="forward" size={13} /> Transféré</div>}
        {m.reply_to && <div className="quote" onClick={() => act.jump(m.reply_to!)}><b>{p.quoted?.sender_label ?? "Message"}</b><span>{p.quoted ? (p.quoted.kind === "deleted" ? "Message supprimé" : snippet(p.quoted)) : "Message plus ancien"}</span></div>}
        {m.kind === "deleted" ? <div className="muted" style={{ fontStyle: "italic" }}>Message supprimé</div>
          : m.kind === "image" ? <Photo m={m} /> : m.kind === "audio" ? <Voice m={m} /> : m.kind === "document" ? <FileRow m={m} /> : null}
        {(m.kind === "image" ? !!m.text : !media && m.kind !== "deleted") && <Text text={m.text} names={p.names} />}
        <TagPills ids={(m.message_tag ?? []).map((t) => t.tag_id)} tags={p.tags} />
        {counts.length > 0 && <div className="reacts">{counts.map((r) => <button key={r.kind} className={r.mine ? "on" : ""} onClick={() => act.react(m.id, r.kind)} aria-label={r.label}><Icon name={r.icon} size={14} />{r.n}</button>)}</div>}
        <div className="t">{p.pinned && <Icon name="pin" size={12} />} {p.saved && <Icon name="bookmark" size={12} />} {m.edited && m.kind !== "deleted" && "modifié "}
          {new Date(m.sent_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
          {mine && p.status && <span role="img" aria-label={LABEL[p.status]} title={LABEL[p.status]} className={"st " + p.status}>
            <Icon name={p.status === "sending" ? "clock" : p.status === "failed" ? "alert" : p.status === "sent" ? "check" : "checks"} size={15} /></span>}</div>
        {p.status === "failed" && <div className="nosend"><span>{p.why}</span><button onClick={() => act.retry(m.id)}>Réessayer</button><button onClick={() => act.drop(m.id)}>Supprimer</button></div>}
      </div>
    </div>
  </div>);
}
export default memo(Bubble);
