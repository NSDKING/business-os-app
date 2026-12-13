"use client";
import { useEffect, useMemo, useState } from "react";
import { mediaUrl } from "@/lib/media";
import { supabase, type Draft } from "@/lib/supabase";
import { CALC, SHEET_TYPES, findPrevious, sheetChecks } from "@/lib/sheetChecks";
import PaymentLink from "./PaymentLink";
import CustomerPick, { CUSTOMER_KEYS, loadCustomers, knows } from "./CustomerPick";

type Row = Record<string, unknown>;
type Fields = Record<string, unknown>;

const LABELS: Record<string, string> = {
  date: "Date", sorties_trays: "Sorties (alvéoles)", total_eggs_written: "Total œufs écrit",
  customer: "Client", vehicle: "Véhicule",
  size: "Taille", opening: "Début", production: "Prod.", sorties: "Sorties",
  closing_book: "Fin livre", closing_physical: "Fin réel", gap: "Écart",
  room: "Salle", eggs_8h: "8h", eggs_10h: "10h", eggs_12h: "12h", eggs_15h: "15h", eggs_total: "Total",
  quantity: "Qté", item: "Article", requested_by: "Demandé par", kind: "Type", payment: "Paiement", due: "Échéance",
  site: "Site", summary: "Résumé", mortality: "Poules mortes", present: "Présents", absent: "Absents", name: "Nom", status: "Statut", destination: "Destination", amount_fcfa: "Montant (FCFA)", method: "Moyen",
  // Full farm sheets (P-036)
  bande: "Bande", eggs: "Œufs", trays: "Alvéoles (écrit)", feed: "Aliment",
  dead_am: "Morts matin", dead_pm: "Morts soir", dead: "Morts", sold: "Vendus", closing: "Fin",
  feed_am_kg: "Aliment matin (kg)", feed_pm_kg: "Aliment soir (kg)", feed_d1_kg: "D1 (kg)", feed_d2_kg: "D2 (kg)", feed_fin_kg: "Finition (kg)",
  transfer_in: "Arrivés", transfer_out: "Partis", transfer_note: "Transfert", treatment: "Traitement",
  received: "Reçus", used: "Utilisés", moved: "Transférés",
  dead_total: "Morts (total)", dead_am_total: "Morts matin (total)", dead_pm_total: "Morts soir (total)", sold_total: "Vendus (total)",
  opening_total: "Oiseaux au début (total)", closing_total: "Oiseaux à la fin (total)",
  feed_am_total_kg: "Aliment matin (kg, total)", feed_pm_total_kg: "Aliment soir (kg, total)",
  feed_d1_total_kg: "D1 (kg, total)", feed_d2_total_kg: "D2 (kg, total)", feed_fin_total_kg: "Finition (kg, total)",
  production_trays: "Production notée (alvéoles)", stock_trays: "Stock physique noté (alvéoles)",
};
const TABLE_TITLES: Record<string, string> = { stock: "Œufs par taille", rooms: "Salles", bandes: "Bandes", feed_stock: "Aliment en stock (sacs de 50 kg)" };
const TEXT_COLS = new Set(["size", "room", "bande", "feed", "trays", "treatment", "transfer_note", "customer", "vehicle", "item", "name", "status"]);
const ORDER = ["size", "room", "bande", "feed", "customer", "vehicle", "item", "opening", "dead_am", "dead_pm", "dead", "sold", "transfer_in", "transfer_out", "transfer_note",
  "feed_am_kg", "feed_pm_kg", "feed_d1_kg", "feed_d2_kg", "feed_fin_kg", "eggs_8h", "eggs_10h", "eggs_12h", "eggs_15h", "eggs_total", "eggs", "trays",
  "production", "received", "used", "moved", "sorties", "closing", "closing_book", "closing_physical", "gap", "treatment"];
const label = (k: string) => LABELS[k] ?? k;
const num = (v: unknown) => (typeof v === "number" ? v : v === "" || v == null ? null : Number(v));
const filled = (v: unknown) => v != null && v !== "";

function Evidence({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [big, setBig] = useState(false);
  useEffect(() => { let on = true; mediaUrl(path).then((u) => on && setUrl(u)).catch(() => {}); return () => { on = false; }; }, [path]);
  if (!url) return null;
  return (<>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={url} alt="Document envoyé" onClick={() => setBig(true)} style={{ width: "100%", maxHeight: 260, objectFit: "cover", objectPosition: "top", borderRadius: 10, border: "1px solid var(--line)", cursor: "zoom-in" }} />
    {big && <div onClick={() => setBig(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.88)", zIndex: 50, overflow: "auto", cursor: "zoom-out" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="Document" style={{ width: "100%", display: "block" }} /></div>}
  </>);
}

function Table({ rows, editing, bad, field, onCell }: {
  rows: Row[]; editing: boolean; bad: Set<string>; field: string; onCell: (i: number, k: string, v: string, text: boolean) => void;
}) {
  // Columns that are empty on every line are hidden, except while correcting.
  const cols = useMemo(() => [...new Set(rows.flatMap((r) => Object.keys(r)))]
    .filter((c) => editing || rows.some((r) => filled(r[c])))
    .sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99)), [rows, editing]);
  return (
    <div style={{ overflowX: "auto", margin: "6px -8px 0" }}>
      <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
        <thead><tr>{cols.map((c) => (
          <th key={c} style={{ textAlign: TEXT_COLS.has(c) ? "left" : "right", padding: "6px 4px", color: "var(--muted)", fontWeight: 600, fontSize: 12, lineHeight: 1.2, verticalAlign: "bottom" }}>{label(c)}</th>))}</tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i} style={{ borderTop: "1px solid var(--line)" }}>{cols.map((c) => {
            const isBad = bad.has(`${field}:${i}.${c}`);
            const textual = TEXT_COLS.has(c) || typeof r[c] === "string";
            return (
              <td key={c} style={{ padding: "6px 4px", textAlign: textual ? "left" : "right", background: isBad ? "var(--warn-bg)" : undefined, fontWeight: c === "size" || c === "room" || c === "bande" || c === "feed" ? 700 : 500, whiteSpace: "nowrap" }}>
                {editing
                  ? <input inputMode={textual ? "text" : "numeric"} value={String(r[c] ?? "")} onChange={(e) => onCell(i, c, e.target.value, textual)}
                      style={{ width: textual ? 84 : 54, minHeight: 40, padding: "4px 4px", fontSize: 14, textAlign: textual ? "left" : "right", borderColor: isBad ? "var(--pending)" : undefined }} />
                  : String(r[c] ?? "—")}
              </td>);
          })}</tr>))}
        </tbody>
      </table>
    </div>
  );
}

export default function ReviewCard({ d, title, kind, source, evidence, photo, onDone, canApprove = true, approvers = [] }: {
  d: Draft; title: string; kind?: string; source: string; evidence: string; photo?: string; onDone: () => void; canApprove?: boolean; approvers?: string[];
}) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [editing, setEditing] = useState(false);
  const [paid, setPaid] = useState<string | null>(null); // id of the approved payment record, to link it next
  const [f, setF] = useState<Fields>(() => structuredClone(d.fields));
  const changed = JSON.stringify(f) !== JSON.stringify(d.fields);
  const pct = d.confidence == null ? null : Math.round(d.confidence * 100);
  const level = pct == null ? "" : pct >= 90 ? "élevée" : pct >= 70 ? "moyenne" : "faible";

  // Daily sheets (P-036): the sums are checked here, live, and against yesterday's approved sheet of the same site.
  const isSheet = !!kind && SHEET_TYPES.includes(kind);
  const day = String(f.date ?? ""), site = String(f.site ?? "");
  const [prev, setPrev] = useState<Fields | null>(null);
  useEffect(() => {
    if (!isSheet) return;
    let on = true;
    supabase.from("current_record").select("fields").eq("business_id", d.business_id).eq("record_type_id", d.record_type_id)
      .order("occurred_at", { ascending: false }).limit(40)
      .then(({ data }) => { if (on) setPrev(findPrevious({ date: day, site }, (data ?? []).map((x) => x.fields as Fields))); });
    return () => { on = false; };
  }, [isSheet, d.business_id, d.record_type_id, day, site]);
  const checks = useMemo(() => (isSheet && kind ? sheetChecks(kind, f, prev) : []), [isSheet, kind, f, prev]);
  const bad = useMemo(() => new Set(checks.flatMap((p) => p.cells)), [checks]);
  const aiQuestions = isSheet ? d.questions.filter((q) => !q.startsWith(CALC)) : d.questions;

  function setScalar(k: string, v: string) { setF((x) => ({ ...x, [k]: typeof d.fields[k] === "number" ? num(v) : v })); }
  function setCell(key: string, i: number, k: string, v: string, text: boolean) {
    setF((x) => {
      const rows = (x[key] as Row[]).map((r, j) => (j === i ? { ...r, [k]: text ? (v === "" ? null : v) : v === "" ? null : Number(v.replace(/[^\d-]/g, "")) } : r));
      return { ...x, [key]: rows };
    });
  }
  const [ask, setAsk] = useState<{ key: string; name: string } | null>(null);
  async function approve() {
    // A customer name the list does not know: ask before approving (P-031).
    for (const k of CUSTOMER_KEYS) {
      const v = typeof f[k] === "string" ? (f[k] as string).trim() : "";
      if (v && !knows(await loadCustomers(d.business_id), v)) return setAsk({ key: k, name: v });
    }
    return send(f);
  }
  async function send(ff: Fields) {
    const ch = JSON.stringify(ff) !== JSON.stringify(d.fields);
    setBusy(true); setErr("");
    const { data, error } = await supabase.rpc("approve_draft", { p_draft: d.id, p_fields: ch ? ff : null });
    setBusy(false);
    if (error) setErr(/^Déjà/.test(error.message) ? error.message : "Impossible d'approuver (droits ?).");
    else if ("amount_fcfa" in ff && data) setPaid(String(data)); // a payment: offer to link it to an order
    else onDone();
  }
  async function saveEdit() {
    setBusy(true); setErr("");
    const { error } = await supabase.rpc("edit_draft", { p_draft: d.id, p_fields: f });
    setBusy(false); if (error) setErr("Impossible d'enregistrer la correction."); else { setEditing(false); onDone(); }
  }
  async function reject() {
    setBusy(true); setErr("");
    const { error } = await supabase.rpc("reject_draft", { p_draft: d.id });
    setBusy(false); if (error) setErr("Impossible de rejeter."); else onDone();
  }

  const scalars = Object.entries(f).filter(([, v]) => !Array.isArray(v) && (editing || filled(v)));
  const tables = Object.entries(f).filter(([, v]) => Array.isArray(v) && (v as unknown[]).every((x) => typeof x === "object")) as [string, Row[]][];

  if (paid) return <PaymentLink businessId={d.business_id} paymentId={paid} customer={String(f.customer ?? "")} onDone={onDone} />;

  return (
    <div className="card">
      <span className="pill pending">{editing ? "Modification" : "À valider"}</span>
      <h3>{title}</h3>
      <div className="muted">Extrait de {source}</div>

      <div style={{ marginTop: 8 }}>
        {scalars.map(([k, v]) => (
          <div className="fact" key={k} style={bad.has(k) ? { background: "var(--warn-bg)" } : undefined}>
            <span className="muted">{label(k)}</span>
            {editing
              ? <input inputMode={typeof v === "number" ? "numeric" : "text"} value={String(v ?? "")} onChange={(e) => setScalar(k, e.target.value)} style={{ width: 150, textAlign: "right" }} />
              : <b>{String(v ?? "—")}</b>}
          </div>))}
      </div>

      {tables.filter(([, rows]) => rows.length > 0).map(([k, rows]) => (
        <div key={k} style={{ marginTop: 12 }}>
          <div className="muted" style={{ fontWeight: 600 }}>{TABLE_TITLES[k] ?? label(k)}</div>
          <Table rows={rows} editing={editing} bad={bad} field={k} onCell={(i, c, v, text) => setCell(k, i, c, v, text)} />
        </div>))}

      {checks.length > 0 && <div className="quote">
        <b>À vérifier sur la fiche ({checks.length})</b>
        <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{checks.map((p, i) => <li key={i} style={{ marginBottom: 4 }}>{p.text}</li>)}</ul>
        <div className="muted" style={{ marginTop: 6, fontSize: 13 }}>{editing ? "Corrigez les cases en orange si la photo dit autre chose." : "Comparez avec la photo : si la fiche elle-même est fausse, vous pouvez quand même approuver. Touchez Modifier pour corriger une erreur de lecture."}</div>
      </div>}
      {d.edited_at && <div className="muted" style={{ marginTop: 6 }}>Corrigé avant approbation le {new Date(d.edited_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</div>}
      {aiQuestions.length > 0 && <div className="quote">À vérifier : {aiQuestions.join(" · ")}</div>}

      <div className="muted" style={{ marginTop: 10 }}>Message d'origine</div>
      {photo ? <Evidence path={photo} /> : null}
      <div className="quote">“{evidence}”</div>
      {pct != null && <div className="muted">Confiance de l'IA : {level} ({pct}%) · Vérifiez avant d'approuver</div>}
      {err && <p style={{ color: "var(--error)" }}>{err}</p>}

      {!canApprove && <div className="quote">Vous ne pouvez pas approuver ce type de rapport.{approvers.length > 0 && <> Peuvent l'approuver : <b>{approvers.join(", ")}</b>.</>}</div>}
      {!canApprove && (editing
        ? <div className="row"><button className="primary" disabled={busy || !changed} onClick={saveEdit}>Enregistrer ma correction</button><button disabled={busy} onClick={() => { setF(structuredClone(d.fields)); setEditing(false); }}>Annuler</button></div>
        : <p><button disabled={busy} onClick={() => setEditing(true)}>Corriger mon rapport</button></p>)}
      {canApprove && editing && changed && <p><button disabled={busy} onClick={saveEdit}>Enregistrer sans approuver</button></p>}
      {ask && <CustomerPick business={d.business_id} name={ask.name} onCancel={() => setAsk(null)} onPick={(nm) => { const ff = { ...f, [ask.key]: nm }; setF(ff); setAsk(null); send(ff); }} />}
      {canApprove && !ask && <p><button className="primary big" disabled={busy} onClick={approve}>{editing && changed ? "Approuver avec mes corrections" : "Approuver le rapport"}</button></p>}
      {canApprove && <div className="row">
        {editing
          ? <button disabled={busy} onClick={() => { setF(structuredClone(d.fields)); setEditing(false); }}>Annuler</button>
          : <button disabled={busy} onClick={() => setEditing(true)}>Modifier</button>}
        <button disabled={busy} onClick={reject}>Rejeter</button>
      </div>}
    </div>
  );
}
