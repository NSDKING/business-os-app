"use client";
// Approved reports (P-056): look, correct, delete, put back. Nothing is ever lost: every version stays, with who and when.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { noteRefusal, readActions } from "@/lib/offline";
import { changes, keptDone, loadDone, LOCKED, type Done, type Event } from "@/lib/reports";
import { sheetChecks, SHEET_TYPES } from "@/lib/sheetChecks";
import { shortName, setCell } from "@/lib/doubts";
import { dayName, label, mainFacts, Photo, show, Table, TABLE_TITLES, tidy } from "./ReviewScreen";
import Icon from "./Icon";
import type { Ctx } from "./Chats";

type Row = Record<string, unknown>; type Fields = Record<string, unknown>;
const when = (t: string) => new Date(t).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const WHAT: Record<Event["what"], string> = { read: "Lu sur la photo", typed: "Saisi à la main", edited: "Corrigé avant validation", approved: "Validé", corrected: "Corrigé", deleted: "Supprimé", restored: "Remis" };

export default function DoneReports({ ctx, onFull, start, onHome }: { ctx: Ctx; onFull: (v: boolean) => void; start?: string; onHome?: () => void }) {
  const [list, setList] = useState<Done[] | null>(null); const [missed, setMissed] = useState(false);
  const [cur, setCur] = useState(""); const [wanted, setWanted] = useState(start ?? ""); // a draft to open at once
  const load = useCallback(async () => { const l = await loadDone(ctx); if (l) setList(l); setMissed(!l); }, [ctx]);
  useEffect(() => {
    keptDone(ctx).then((k) => { if (k) setList((x) => x ?? k); load(); });
    const f = () => keptDone(ctx).then((k) => { if (k) setList(k); });
    window.addEventListener("bos-offline-change", f); return () => window.removeEventListener("bos-offline-change", f);
  }, [ctx, load]);
  const d = list?.find((x) => (wanted ? x.draft_id === wanted : x.id === cur));
  useEffect(() => { onFull(!!d); return () => onFull(false); }, [d, onFull]);
  const back = () => { if (wanted && onHome) return onHome(); setWanted(""); setCur(""); };
  if (d) return <One key={d.draft_id ?? d.id} d={d} onBack={back} onChanged={(id) => { if (!wanted) setCur(id); load(); }} />;
  return (<div className="body">
    <h2 style={{ margin: "4px 0 12px" }}>Rapports validés</h2>
    {!list && !missed && <p className="muted">Chargement…</p>}
    {!list && missed && <div className="card"><h3>Pas de réseau</h3><p>La liste n’a pas pu être chargée.</p><button className="big" onClick={load}>Réessayer</button></div>}
    {list?.length === 0 && <div className="card"><p className="muted">Aucun rapport validé pour l’instant.</p></div>}
    {!!list?.length && <div className="rv-list">{list.map((x) => <button key={x.id} onClick={() => { setWanted(""); setCur(x.id); }} style={x.gone ? { opacity: .7 } : undefined}>
      <span className="rv-ico"><Icon name={x.photo ? "camera" : "doc"} size={24} /></span>
      <span className="rv-li"><b style={x.gone ? { textDecoration: "line-through" } : undefined}>{x.rt}{dayName(x.fields.date) ? ` · ${dayName(x.fields.date)}` : ""}</b><span className="muted">{[x.sender && shortName(x.sender), when(x.at)].filter(Boolean).join(", ")}</span>
        {x.waiting ? <span className="pill pending">Partira avec le réseau</span> : x.gone ? <span className="pill">Supprimé</span> : x.changed ? <span className="pill">Corrigé</span> : null}</span>
      <span className="rv-go"><Icon name="back" size={20} /></span></button>)}</div>}
  </div>);
}

function One({ d, onBack, onChanged }: { d: Done; onBack: () => void; onChanged: (id: string) => void }) {
  const [f, setF] = useState<Fields>(d.fields); const [editing, setEditing] = useState(false); const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const [past, setPast] = useState<Event[] | null>(null); const [noPast, setNoPast] = useState(false); const [n, setN] = useState(0);
  const cur = editing ? f : d.fields, isSheet = SHEET_TYPES.includes(d.kind), locked = LOCKED.includes(d.kind), changed = JSON.stringify(f) !== JSON.stringify(d.fields);
  useEffect(() => { let on = true; supabase.rpc("record_history", { p_record: d.id }).then(({ data }) => { if (!on) return; if (data) setPast(data as Event[]); else setNoPast(true); }); return () => { on = false; }; }, [d.id, n]);
  const sums = editing && isSheet ? sheetChecks(d.kind, f, null).map((x) => x.text) : [];

  async function act(name: "correct_record" | "delete_record" | "restore_record", said: string) {
    const id = crypto.randomUUID(); try { navigator.vibrate?.(35); } catch {}
    setBusy(true); setErr(""); setAsking(false); setMsg("Envoi en cours…"); document.querySelector(".body.rv")?.scrollTo({ top: 0 });
    const { error } = await supabase.rpc(name, { p_id: id, p_record: d.id, ...(name === "correct_record" ? { p_fields: tidy(f) } : {}) });
    setBusy(false);
    if (error) { setMsg(""); const m = /^(Ce rapport|Rapport)/.test(error.message) ? `${error.message}.` : "Impossible pour le moment. Vérifiez vos droits ou le réseau, puis réessayez."; setErr(m); return void (document.querySelector(".rv") || noteRefusal(name, "", m)); }
    setEditing(false); setN((x) => x + 1);
    setMsg(readActions().some((a) => a.body?.includes(id)) ? `${said} ✓  Gardé sur ce téléphone, partira avec le réseau.` : `${said} ✓`); onChanged(id);
  }
  const scalars = Object.entries(cur).filter(([, v]) => !Array.isArray(v) && typeof v !== "object" && (editing || (v != null && v !== "")));
  const tables = Object.entries(cur).filter(([, v]) => Array.isArray(v) && v.length && (v as unknown[]).every((x) => x && typeof x === "object")) as [string, Row[]][];
  return (<>
    <div className="rv-head"><button className="rv-back" aria-label="Retour" onClick={onBack}><Icon name="back" size={26} /></button>
      <div className="rv-t"><h1>{d.rt}</h1><div>{[dayName(d.fields.date), d.sender && `envoyé par ${shortName(d.sender)}`].filter(Boolean).join(", ")}</div></div>
      <span className="rv-pos">{d.gone ? "Supprimé" : "Validé"}</span></div>
    <div className="body rv">
      <div className="rv-src">{d.photo ? <Photo path={d.photo} /> : null}</div>
      <div className="rv-work">
        {msg && <p className="rv-yes" role="status">{msg}</p>}
        {d.gone && !msg && <section className="rv-q"><h2>Ce rapport est supprimé</h2><p>Il ne compte plus dans les chiffres. Il reste ici et vous pouvez le remettre.</p></section>}
        {sums.length > 0 && <section className="rv-q"><h2>{sums.length > 1 ? `${sums.length} calculs ne tombent pas juste` : "Un calcul ne tombe pas juste"}</h2><ul>{sums.slice(0, 6).map((t) => <li key={t}>{t}</li>)}</ul></section>}
        <section className="rv-card">
          {isSheet && !editing && mainFacts(d.kind, cur).map(([l, v]) => <div key={l} className="fact rv-fact"><span className="muted">{l}</span><b className="nb">{v}</b></div>)}
          {scalars.map(([k, v]) => <div className="fact rv-fact" key={k}><span className="muted">{label(k)}</span>
            {editing ? <input aria-label={label(k)} inputMode={typeof d.fields[k] === "number" ? "numeric" : "text"} value={String(v ?? "")} style={{ width: 170, textAlign: "right" }}
              onChange={(e) => { const t = e.target.value; setF((x) => ({ ...x, [k]: typeof d.fields[k] === "number" ? (t.replace(/\D/g, "") === "" ? null : Number(t.replace(/\D/g, ""))) : t })); }} /> : <b>{show(v)}</b>}</div>)}
          {tables.map(([k, rows]) => <div key={k} style={{ marginTop: 14 }}><b>{TABLE_TITLES[k] ?? label(k)}</b>
            <Table rows={rows} editing={editing} bad={new Set()} field={k} onCell={(i, c, v, text) => setF((x) => setCell(x, `${k}:${i}.${c}`, v === "" ? null : text ? v : Number(v.replace(/[^\d-]/g, ""))))} />
            {editing && k === "rooms" && <button className="rv-link left" onClick={() => setF((x) => ({ ...x, rooms: [...(x.rooms as Row[]), Object.fromEntries(Object.keys((x.rooms as Row[])[0]).map((c) => [c, null]))] }))}>+ Ajouter une salle</button>}</div>)}
        </section>
        {!editing && <section className="rv-card"><h2 className="rv-h">Historique</h2>
          {!past && <p className="muted">{noPast ? "L’historique se charge avec le réseau." : "Chargement…"}</p>}
          <ol className="rv-past">{past?.map((e, i) => { const diff = i && e.what !== "deleted" && e.what !== "restored" ? changes(past[i - 1].fields, e.fields, label) : [];
            return <li key={i}><b>{WHAT[e.what]}</b><span className="muted">{[e.by && shortName(e.by), when(e.at)].filter(Boolean).join(", ")}</span>
              {diff.length > 0 && <ul>{diff.slice(0, 12).map((t) => <li key={t}>{t}</li>)}{diff.length > 12 && <li>et {diff.length - 12} autres changements</li>}</ul>}</li>; }).reverse()}</ol></section>}
      </div>
    </div>
    <div className="rv-foot">
      {err && <p className="rv-no" role="alert">{err}</p>}
      {locked ? <p className="muted">Ce rapport a déjà servi pour l’argent ou la paie. Il se corrige à cet endroit.</p>
        : d.gone ? <button className="primary rv-main" style={{ width: "100%" }} disabled={busy} onClick={() => act("restore_record", "Remis")}>Remettre ce rapport</button>
        : editing ? <div className="rv-btns"><button disabled={busy} onClick={() => { setEditing(false); setF(d.fields); setErr(""); }}>Annuler</button>
            <button className="primary rv-main" disabled={busy || !changed} onClick={() => act("correct_record", "Corrigé")}><Icon name="check" size={26} />Enregistrer</button></div>
        : <div className="rv-btns"><button disabled={busy} onClick={() => setAsking(true)}>Supprimer</button>
            <button className="primary rv-main" disabled={busy} onClick={() => { setF(structuredClone(d.fields)); setMsg(""); setEditing(true); }}>Modifier</button></div>}</div>
    {asking && <div className="rv-shade" onClick={(e) => { if (e.target === e.currentTarget) setAsking(false); }}>
      <section className="rv-sheet" role="dialog" aria-label="Supprimer"><h2>Supprimer ce rapport ?</h2><p>Il ne comptera plus dans les chiffres. Il restera dans l’historique et vous pourrez le remettre.</p>
        <button className="rv-main rv-del" onClick={() => act("delete_record", "Supprimé")}>Oui, supprimer</button><button className="rv-second" onClick={() => setAsking(false)}>Annuler</button></section></div>}
  </>);
}
