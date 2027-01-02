"use client";
// One report to approve (P-039): what was sent first, then only the doubtful figures as questions, then the main totals.
// The whole sheet is one tap away. "Tout est bon" waits until every doubt is settled; a refusal says why.
import { useEffect, useMemo, useRef, useState } from "react";
import { mediaUrl } from "@/lib/media";
import { supabase } from "@/lib/supabase";
import { answered, noteRefusal, refusedAnswer } from "@/lib/offline";
import { keptBefore, loadBefore, rememberAnswer, type Report } from "@/lib/reports";
import { NUMBERED, SHEET_TYPES, arrived, dayOf, findPrevious, missingOn, sheetChecks, truckLoad, num as int } from "@/lib/sheetChecks";
import { findDoubts, getCell, setCell as put, shortName, where, type Doubts } from "@/lib/doubts";
import PaymentLink from "./PaymentLink";
import Icon from "./Icon";
import CustomerPick, { CUSTOMER_KEYS, loadCustomers, knows } from "./CustomerPick";

type Row = Record<string, unknown>;
type Fields = Record<string, unknown>;

// What somebody has already corrected and confirmed on a paper stays on the phone until they answer (P-056).
type Kept = { of: string; f: Fields; settled: string[] };
const keptKey = (id: string) => "bos.draft.review." + id;
function readKept(d: Report): Kept | null { try { const k = JSON.parse(localStorage.getItem(keptKey(d.id)) || "null") as Kept | null; return k && k.of === JSON.stringify(d.fields) ? k : null; } catch { return null; } }
const dropKept = (id: string) => { try { localStorage.removeItem(keptKey(id)); } catch {} };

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
  // Feed mill report (P-041)
  material: "Matière", unit: "Unité", maize_kg: "Maïs", soy_kg: "Soja", mix_kg: "Mélange", shell_kg: "Coquille", bone_kg: "Os", palm_kg: "Palmiste", kg: "Kg",
  // Supplier papers (P-042)
  supplier: "Fournisseur", number: "Numéro", unit_price: "Prix", total: "Total", total_fcfa: "Total (FCFA)", vat_fcfa: "TVA (FCFA)", paid_fcfa: "Payé (FCFA)", due_fcfa: "Reste à payer (FCFA)", delivered_on: "Livrée le", ref: "Référence",
  from: "De", to: "Vers", driver: "Chauffeur", received_by: "Reçu par", batches: "Mélanges", per_batch: "Sacs par mélange", total_quantity: "Total (sacs)",
  weighed_by: "Pont-bascule", weight_1_kg: "Pesée 1 (kg)", weight_2_kg: "Pesée 2 (kg)", net_kg: "Poids net (kg)", declared_kg: "Poids déclaré (kg)",
  // Attendance over several days and electricity bills (P-044)
  label: "Pour quoi", in_fcfa: "Entré", out_fcfa: "Sorti", balance_fcfa: "Reste", opening_fcfa: "Au début (FCFA)", closing_fcfa: "À la fin (FCFA)",
  day: "Jour", arrived: "Arrivée", left: "Départ", work: "Travail",
  contract: "Contrat", meter: "Compteur", reading_date: "Relevé le", due_on: "À payer avant le", previous_index: "Ancien index", current_index: "Nouvel index", coef: "Coefficient", kwh: "kWh", rate_fcfa: "Prix du kWh (FCFA)", ht_fcfa: "Hors taxes (FCFA)", arrears_fcfa: "Impayés (FCFA)", month: "Mois",
  production_trays: "Production notée (alvéoles)", stock_trays: "Stock physique noté (alvéoles)",
};
export const TABLE_TITLES: Record<string, string> = { lines: "Articles", rows: "Personnes", stock: "Œufs par taille", rooms: "Salles", bandes: "Bandes", feed_stock: "Aliment en stock (sacs de 50 kg)",
  materials: "Matières premières", feeds: "Aliment fabriqué (sacs de 50 kg)", recipes: "Recettes (kg pour 1 tonne)", stored: "Matières stockées à part", receipts: "Réception du jour", payments: "Versements", deliveries: "Livraisons notées", days: "Jours", history: "Mois d’avant" };
const TEXT_COLS = new Set(["material", "unit", "size", "room", "bande", "feed", "trays", "treatment", "transfer_note", "customer", "vehicle", "item", "name", "status", "date", "method", "ref", "arrived", "left", "work", "month", "label"]);
const ORDER = ["label", "in_fcfa", "out_fcfa", "balance_fcfa", "day", "month", "kwh", "name", "arrived", "status", "material", "size", "room", "bande", "feed", "maize_kg", "soy_kg", "mix_kg", "shell_kg", "bone_kg", "palm_kg", "customer", "vehicle", "date", "item", "batches", "per_batch", "quantity", "unit_price", "total", "amount_fcfa", "method", "ref", "opening", "dead_am", "dead_pm", "dead", "sold", "transfer_in", "transfer_out", "transfer_note",
  "feed_am_kg", "feed_pm_kg", "feed_d1_kg", "feed_d2_kg", "feed_fin_kg", "eggs_8h", "eggs_10h", "eggs_12h", "eggs_15h", "eggs_total", "eggs", "trays",
  "production", "received", "used", "moved", "sorties", "closing", "closing_book", "closing_physical", "gap", "treatment", "unit"];
export const label = (k: string) => LABELS[k] ?? k;
const num = (v: unknown) => (typeof v === "number" ? v : v === "" || v == null ? null : Number(v));
const filled = (v: unknown) => v != null && v !== "";

const n0 = (v: number) => Math.round(v).toLocaleString("fr-FR");
export const show = (v: unknown) => (typeof v === "number" ? v.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) : String(v ?? "—"));
// The date boxes of the phone speak "2026-09-12", the sheets "12/09/2026".
const toBox = (v: unknown) => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(v ?? "").trim()); return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : ""; };
const fromBox = (v: string) => (v ? v.split("-").reverse().join("/") : null);
const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} et ${xs[xs.length - 1]}` : xs[0] ?? "");
const first = (s?: string) => shortName(s ?? "");
// "17/11/2026" → "17 novembre"
export const dayName = (v: unknown) => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(v ?? "").trim());
  return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).toLocaleDateString("fr-FR", { day: "numeric", month: "long" }) : ""; };

export function Photo({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null); const [failed, setFailed] = useState(false);
  const [big, setBig] = useState(false); const [close, setClose] = useState(false);
  useEffect(() => { let on = true; mediaUrl(path).then((u) => { if (on) { if (u) setUrl(u); else setFailed(true); } }).catch(() => on && setFailed(true)); return () => { on = false; }; }, [path]);
  if (failed) return <div className="rv-say muted">La photo ne se charge pas. Vérifiez le réseau puis rouvrez cette fiche.</div>;
  return (<div className="rv-photo">
    {url ? <button className="rv-crop" onClick={() => setBig(true)} aria-label="Agrandir la photo">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="Document envoyé" onError={() => setFailed(true)} /></button> : <div className="rv-crop" />}
    <button className="rv-zoom" disabled={!url} onClick={() => setBig(true)}><Icon name="search" size={20} />Voir toute la photo</button>
    {big && url && <div className="rv-full" role="dialog" aria-label="Photo du document">
      <div className="rv-full-b"><button onClick={() => setClose(!close)}>{close ? "Toute la page" : "Voir de plus près"}</button><button onClick={() => { setBig(false); setClose(false); }}>Fermer</button></div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <div className="rv-full-i"><img src={url} alt="Document" style={{ width: close ? "230%" : "100%" }} /></div></div>}
  </div>);
}

export function Table({ rows, editing, bad, field, onCell }: {
  rows: Row[]; editing: boolean; bad: Set<string>; field: string; onCell: (i: number, k: string, v: string, text: boolean) => void;
}) {
  // Columns that are empty on every line are hidden, except while correcting.
  const cols = useMemo(() => [...new Set(rows.flatMap((r) => Object.keys(r)))]
    .filter((c) => editing || rows.some((r) => filled(r[c])))
    .sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99)), [rows, editing]);
  return (
    <div style={{ overflowX: "auto", margin: "6px -8px 0" }}>
      <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 15 }}>
        <thead><tr>{cols.map((c) => (
          <th key={c} style={{ textAlign: TEXT_COLS.has(c) ? "left" : "right", padding: "6px 4px", color: "var(--muted)", fontWeight: 600, fontSize: 13, lineHeight: 1.2, verticalAlign: "bottom" }}>{label(c)}</th>))}</tr></thead>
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

// A room added by hand goes to its place; a room whose figures were all cleared goes away (P-054).
export const tidy = (f: Fields): Fields => !Array.isArray(f.rooms) ? f : { ...f, rooms: (f.rooms as Row[]).filter((r) => Object.entries(r).some(([k, v]) => k !== "room" && filled(v)))
  .map((r, i) => ({ r, i, n: Number(String(r.room ?? "").replace(/\D/g, "")) || 999 })).sort((a, b) => a.n - b.n || a.i - b.i).map((x) => x.r) };

// The figures worth a look before saying yes, by kind of sheet.
export function mainFacts(kind: string, f: Fields): [string, string][] {
  const rows = (k: string) => (Array.isArray(f[k]) ? (f[k] as Row[]) : []);
  const sum = (k: string, get: (r: Row) => number | null) => { const v = rows(k).map(get).filter((x): x is number => x != null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
  const dead = int(f.dead_total) ?? sum("rooms", (r) => int(r.dead) ?? (int(r.dead_am) == null && int(r.dead_pm) == null ? null : (int(r.dead_am) ?? 0) + (int(r.dead_pm) ?? 0)));
  const out: [string, number | null, string?][] = kind === "broiler_report"
    ? [["Oiseaux à la fin", int(f.closing_total) ?? sum("rooms", (r) => int(r.closing))], ["Morts", dead], ["Vendus", int(f.sold_total) ?? sum("rooms", (r) => int(r.sold))]]
    : kind === "feed_mill_report"
    ? [["Aliment fabriqué", sum("feeds", (r) => int(r.production)), "sacs"], ...(["maïs", "soja"] as const).map((m): [string, number | null, string] =>
        [`Reste de ${m}`, int(rows("materials").find((r) => String(r.material ?? "").toLowerCase().startsWith(m))?.closing), "kg"])]
    : kind === "supplier_invoice"
    ? [["Total", int(f.total_fcfa), "F"], ["Reste à payer", int(f.due_fcfa) ?? (int(f.total_fcfa) != null && int(f.paid_fcfa) != null ? int(f.total_fcfa)! - int(f.paid_fcfa)! : null), "F"],
       ["Sacs achetés", sum("lines", (r) => int(r.quantity))], ["Sacs arrivés", arrived(f).reduce((a, b) => a + b, 0)]]
    : kind === "delivery_note" ? [["Sacs livrés", int(f.total_quantity) ?? sum("lines", (r) => int(r.quantity))]]
    : kind === "weighing_slip" ? [["Poids net", int(f.net_kg) || null, "kg"]]
    : kind === "utility_bill" ? [["À payer", int(f.due_fcfa) ?? int(f.total_fcfa), "F"], ["Consommation", int(f.kwh), "kWh"]]
    : kind === "cash_sheet" ? [["Au début", int(f.opening_fcfa), "F"], ["Entré", sum("rows", (r) => int(r.in_fcfa)), "F"], ["Sorti", sum("rows", (r) => int(r.out_fcfa)), "F"], ["Reste", int(f.closing_fcfa), "F"]]
    : kind === "attendance_sheet" ? (rows("days").length ? [["Jours", rows("days").length], ["Personnes", new Set(rows("rows").map((r) => String(r.name ?? "").trim().toLowerCase())).size], ["Absences", rows("rows").filter((r) => /^abs/i.test(String(r.status ?? ""))).length]]
      : [["Présents", int(f.present)], ["Absents", int(f.absent)]])
    : [["Œufs ramassés", int(f.total_eggs_written) ?? sum("rooms", (r) => int(r.eggs_total))], ["Alvéoles sorties", int(f.sorties_trays)], ["Morts", dead],
       ["Écart de stock", sum("stock", (r) => int(r.gap)), "œufs"]];
  return out.filter((x) => x[1] != null).map(([l, v, u]) => [l, `${l.startsWith("Écart") && v! > 0 ? "+" : ""}${n0(v!).replace("-", "\u2212")}${u ? " " + u : ""}`]);
}

const WITH_PHOTO = ["Photo floue", "Il manque un chiffre", "Ce n’est pas la bonne fiche"];
const NO_PHOTO = ["Il manque un chiffre", "Un chiffre est faux", "Déjà envoyé"];
const TWICE = "Déjà enregistré";
const OTHER = "Autre raison";

export default function ReviewScreen({ d, pos, total, left, onBack, onNext, onReviewed, onSaved, canApprove = true, canMoney = false, approvers = [], simple = false }: {
  d: Report; pos: number; total: number; left: number; onBack: () => void; onNext: () => void; onReviewed: () => void; onSaved: () => void; canApprove?: boolean; canMoney?: boolean; approvers?: string[]; simple?: boolean;
}) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [kept] = useState(() => readKept(d)); const [f, setF] = useState<Fields>(() => structuredClone(kept?.f ?? d.fields));
  const [editing, setEditing] = useState(false); const [all, setAll] = useState(false);
  const [settled, setSettled] = useState<Set<string>>(() => new Set(kept?.settled)); const [typing, setTyping] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const [refusing, setRefusing] = useState(false); const [reason, setReason] = useState(""); const [why, setWhy] = useState("");
  const [paid, setPaid] = useState<string | null>(null); // id of the approved payment record, to link it next
  const [done, setDone] = useState<"approved" | "refused" | null>(null); const [later, setLater] = useState(false);
  const [sending, setSending] = useState(false); const here = useRef(true); const [told, setTold] = useState(0);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const [notPosted, setNotPosted] = useState("");
  const [ask, setAsk] = useState<{ key: string; name: string } | null>(null);
  const changed = JSON.stringify(f) !== JSON.stringify(d.fields);
  useEffect(() => {
    if (done || sending) return;
    if (!changed && !settled.size) return dropKept(d.id);
    try { localStorage.setItem(keptKey(d.id), JSON.stringify({ of: JSON.stringify(d.fields), f, settled: [...settled] } satisfies Kept)); } catch {}
  }, [d.id, d.fields, f, settled, changed, done, sending]);
  // An answer kept on the phone leaves by itself later: say so here, or say that it was not accepted.
  useEffect(() => {
    if (!later) return;
    const look = () => { if (answered().has(d.id)) return; const no = refusedAnswer(d.id); setLater(false); if (no) { setDone(null); setErr(no.reason); } };
    window.addEventListener("bos-offline-change", look); return () => window.removeEventListener("bos-offline-change", look);
  }, [later, d.id]);
  const kind = d.kind ?? ""; const isSheet = SHEET_TYPES.includes(kind);
  const who = first(d.sender);

  // Yesterday's approved sheet of the same site, for the sums that run from one day to the next (P-036).
  const [prev, setPrev] = useState<Fields | null | undefined>(isSheet ? undefined : null);
  const day = String(f.date ?? ""), site = String(f.site ?? "");
  const numbered = NUMBERED.includes(kind); const no = String(f.number ?? ""), by = String(f.supplier ?? f.from ?? f.weighed_by ?? "");
  useEffect(() => {
    if (!isSheet) return;
    let on = true;
    const use = (l: Fields[]) => { const p = findPrevious({ date: day, site, number: no, supplier: by }, l, kind); if (on) setPrev((x) => (x !== undefined && JSON.stringify(x) === JSON.stringify(p) ? x : p)); };
    // The copy on the phone first: on a slow network nobody waits for it.
    (async () => { const k = await keptBefore(d.business_id, d.record_type_id); if (k) use(k); const l = await loadBefore(d.business_id, d.record_type_id, kind); if (l) use(l); else if (!k) use([]); })();
    return () => { on = false; };
  }, [isSheet, d.business_id, d.record_type_id, day, site, numbered, no, by, kind]);

  // The questions come from the sheet as it was read, so they stay in place while someone answers.
  // Worked out after the first paint: on a cheap phone a long sheet can take a second.
  const [doubts, setDoubts] = useState<Doubts | null>(null);
  useEffect(() => {
    if (prev === undefined) return;
    const t = setTimeout(() => setDoubts(findDoubts(isSheet ? kind : undefined, d.fields, prev, d.questions ?? [])), 30);
    return () => clearTimeout(t);
  }, [d, isSheet, kind, prev]);
  const questions = useMemo(() => doubts?.questions ?? [], [doubts]);
  const asks = doubts?.asks ?? [];
  const checks = useMemo(() => (isSheet ? sheetChecks(kind, f, prev ?? null) : []), [isSheet, kind, f, prev]);
  const bad = useMemo(() => new Set(checks.flatMap((p) => p.cells)), [checks]);
  // Sums that fail for another reason than a question on the screen.
  const sums = useMemo(() => {
    if (!isSheet || !doubts) return [];
    const asked = new Set(questions.map((q) => q.cell));
    const g = questions.reduce((x, q) => (settled.has(q.cell) || q.other == null ? x : put(x, q.cell, q.other)), f);
    return sheetChecks(kind, g, prev ?? null).filter((p) => !p.cells.some((c) => asked.has(c))).map((p) => p.text);
  }, [isSheet, kind, f, prev, doubts, questions, settled]);
  // Still in doubt: said once more in a window after "Tout est bon", with one touch to confirm (P-056).
  const unsure = [...questions.filter((q) => !settled.has(q.cell)).map((q) => `${where(f, q.cell, label).name} : ${n0(q.read)}${q.other != null ? `, ou peut-être ${n0(q.other)}` : ""}`), ...sums, ...asks];
  const twice = (numbered || kind === "attendance_sheet") && !!prev; // the same paper, photographed twice
  // Attendance over several days (P-044): the sheet often dates only the first one, so somebody gives the others.
  const isDays = kind === "attendance_sheet" && Array.isArray(f.days) && f.days.length > 0;
  const days = isDays ? (f.days as Row[]) : []; const undated = days.filter((x) => dayOf(x.date) == null).length;
  const people = isDays && Array.isArray(f.rows) ? (f.rows as Row[]) : [];
  const [notAbsent, setNotAbsent] = useState<Set<number>>(new Set());
  function setDay(i: number, v: string | null) { setF((x) => ({ ...x, ...(i === 0 ? { date: v } : {}), days: (x.days as Row[]).map((r, k) => (k === i ? { ...r, date: v } : r)) })); }
  // Working days one after the other, Sundays left out. A help to fill in, never done by itself.
  function followOn() {
    const t = dayOf(days[0]?.date); if (t == null) return;
    let k = t; const out = days.map((r, i) => { if (i) do k++; while (new Date(k * 86400000).getUTCDay() === 0); const u = new Date(k * 86400000);
      return { ...r, date: `${String(u.getUTCDate()).padStart(2, "0")}/${String(u.getUTCMonth() + 1).padStart(2, "0")}/${u.getUTCFullYear()}` }; });
    setF((x) => ({ ...x, days: out }));
  }
  const markAbsent = (day: number, names: string[]) => setF((x) => ({ ...x, rows: [...(x.rows as Row[]), ...names.map((name) => ({ day, name, status: "absent" }))] }));
  const missing = days.map((x) => ({ day: int(x.day) ?? 0, date: x.date, names: missingOn(f, int(x.day) ?? 0) })).filter((x) => x.names.length && !notAbsent.has(x.day));

  // An electricity bill does not say whether it was paid: whoever approves it does (P-044).
  const isBill = kind === "utility_bill"; const [billPaid, setBillPaid] = useState<boolean | null>(null);

  // The truck: its weighbridge ticket and its delivery notes, approved or still waiting (P-044).
  const isTruck = kind === "weighing_slip" || kind === "delivery_note";
  const [truck, setTruck] = useState<{ slips: Fields[]; notes: Fields[] } | null>(null);
  useEffect(() => {
    if (!isTruck) return; let on = true;
    (async () => {
      const { data: ts } = await supabase.from("record_type").select("id,name").eq("business_id", d.business_id).in("name", ["weighing_slip", "delivery_note"]);
      const ids = (ts ?? []).map((t) => t.id); if (!ids.length) return;
      const [{ data: rs }, { data: ds }] = await Promise.all([
        supabase.from("current_record").select("record_type_id,fields").eq("business_id", d.business_id).in("record_type_id", ids).order("occurred_at", { ascending: false }).limit(400),
        supabase.from("draft").select("id,record_type_id,fields").eq("business_id", d.business_id).eq("status", "proposed").in("record_type_id", ids)]);
      const all = [...(rs ?? []), ...(ds ?? []).filter((x) => x.id !== d.id)];
      const of = (name: string) => all.filter((x) => x.record_type_id === ts?.find((t) => t.name === name)?.id).map((x) => x.fields as Fields);
      if (on) setTruck({ slips: of("weighing_slip"), notes: of("delivery_note") });
    })();
    return () => { on = false; };
  }, [isTruck, d.business_id, d.id]);
  const load = useMemo(() => (isTruck && truck ? truckLoad(kind, f, truck.slips, truck.notes) : null), [isTruck, truck, kind, f]);

  // The cash book goes into a cash box (P-045): the only one this person sees, or the one they pick.
  const isCash = kind === "cash_sheet"; const [boxes, setBoxes] = useState<{ id: string; name: string }[] | null>(null); const [box, setBox] = useState(""); const [cashSaid, setCashSaid] = useState("");
  useEffect(() => { if (isCash) supabase.rpc("site_cash", { p_business: d.business_id }).then(({ data }) => setBoxes((data as { accounts: { id: string; name: string }[] } | null)?.accounts ?? null)); }, [isCash, d.business_id]);
  const pickBox = isCash && !!boxes && boxes.length > 1;

  const todo = (pickBox && !box ? 1 : 0) + (undated && !twice ? 1 : 0) + (isBill && canMoney && billPaid === null && !twice ? 1 : 0);
  const ready = !!doubts && todo === 0 && !twice;
  // An invoice goes to Achats when it is approved (P-042). Bags of an old invoice are used by now: they should not come back into the stock.
  const isInvoice = kind === "supplier_invoice";
  const inBags = useMemo(() => (isInvoice ? arrived(f) : []), [isInvoice, f]); const came = inBags.reduce((a, b) => a + b, 0);
  const [stockPick, setStockPick] = useState<boolean | null>(null);
  const toStock = stockPick ?? (dayOf(f.date) ?? 0) >= Math.floor(new Date(d.created_at).getTime() / 86400000) - 14;

  function answer(cell: string, v: number) { setF((x) => put(x, cell, v)); setSettled((s) => new Set(s).add(cell)); }
  function setScalar(k: string, v: string) { setF((x) => ({ ...x, [k]: typeof d.fields[k] === "number" ? (/[.,]$/.test(v) ? v : num(v.replace(/[\s\u202f\u00a0]/g, "").replace(",", "."))) : v })); setSettled((s) => new Set(s).add(k)); }
  function editCell(key: string, i: number, k: string, v: string, text: boolean) {
    const id = `${key}:${i}.${k}`;
    setF((x) => put(x, id, text ? (v === "" ? null : v) : v === "" ? null : Number(v.replace(/[^\d-]/g, "")))); setSettled((s) => new Set(s).add(id));
  }

  function correct() { setConfirm(false); setEditing(true); setAll(true); setTimeout(() => document.getElementById("rv-all")?.scrollIntoView({ block: "start" }), 50); }
  async function approve(sure = false) {
    if (unsure.length && !sure) { try { navigator.vibrate?.(20); } catch {} return setConfirm(true); }
    setConfirm(false);
    // A customer name the list does not know: ask before approving (P-031).
    for (const k of CUSTOMER_KEYS) {
      const v = typeof f[k] === "string" ? (f[k] as string).trim() : "";
      if (v && !knows(await loadCustomers(d.business_id), v)) return setAsk({ key: k, name: v });
    }
    return send(tidy(f));
  }
  const finish = (r: "approved" | "refused") => { setSending(false); setLater(answered().has(d.id)); dropKept(d.id); rememberAnswer(d.id); setDone(r); onReviewed(); };
  // The answer shows at once; the network comes after. If the server says no, the paper comes back with the reason.
  const start = (r: "approved" | "refused") => { try { navigator.vibrate?.(35); } catch {} setBusy(true); setErr(""); setSending(true); setDone(r); };
  const undo = (r: "approve_draft" | "reject_draft", m: string) => { if (!here.current) return noteRefusal(r, d.id, m); setSending(false); setDone(null); setErr(m); };
  async function send(ff: Fields) {
    const ch = JSON.stringify(ff) !== JSON.stringify(d.fields);
    start("approved");
    const { data, error } = await supabase.rpc("approve_draft", { p_draft: d.id, p_fields: ch ? ff : null });
    // The invoice is approved; now it becomes a purchase. Offline, both wait in the same queue, in this order.
    if (!error && isInvoice && canMoney) {
      const { error: e2 } = await supabase.rpc("post_supplier_invoice", { p_draft: d.id, p_arrived: arrived(ff), p_stock: toStock });
      if (e2) setNotPosted(e2.message);
    }
    if (!error && isBill && canMoney) {
      const { error: e2 } = await supabase.rpc("post_utility_bill", { p_draft: d.id, p_paid: !!billPaid });
      if (e2) setNotPosted(e2.message);
    }
    if (!error && isCash) {
      const { data: r, error: e2 } = await supabase.rpc("post_cash_sheet", { p_draft: d.id, p_account: box || null });
      if (e2) setNotPosted(e2.message);
      else if (r) { const { made, known } = r as { made: number; known: number };
        setCashSaid(`${made} ligne${made > 1 ? "s ajoutées" : " ajoutée"} à la caisse.${known ? ` ${known} y ${known > 1 ? "étaient" : "était"} déjà.` : ""}`); }
    }
    // The days go to Personnel at once; opening Personnel does it too, so a failure here loses nothing.
    if (!error && kind === "attendance_sheet") await supabase.rpc("sync_attendance", { p_business: d.business_id });
    setBusy(false);
    if (error) undo("approve_draft", /^Déjà/.test(error.message) ? error.message : "Impossible de valider. Vérifiez vos droits ou le réseau, puis réessayez.");
    else if ("amount_fcfa" in ff && data) { setSending(false); setDone(null); dropKept(d.id); rememberAnswer(d.id); setPaid(String(data)); onReviewed(); } // a payment: offer to link it to an order
    else finish("approved");
  }
  async function saveEdit() {
    setBusy(true); setErr("");
    const { error } = await supabase.rpc("edit_draft", { p_draft: d.id, p_fields: tidy(f) });
    setBusy(false); if (error) setErr("Impossible d'enregistrer la correction."); else { onSaved(); onBack(); }
  }
  async function refuse() {
    const note = reason === OTHER ? why.trim() : reason; if (!note) return;
    setRefusing(false); start("refused");
    const { error } = await supabase.rpc("reject_draft", { p_draft: d.id, p_note: note });
    setBusy(false);
    if (error) undo("reject_draft", /^Déjà/.test(error.message) ? error.message : "Impossible de refuser. Réessayez."); else finish("refused");
  }

  // "Tout est bon" always answers: when something is still open, it goes there and says what to do.
  const open1 = () => document.querySelector<HTMLElement>('.rv [data-open="true"]');
  function nudge() {
    try { navigator.vibrate?.([20, 60, 20]); } catch {}
    setTold((n) => n + 1); const el = twice ? null : open1(); if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.remove("rv-nudge"); void el.offsetWidth; el.classList.add("rv-nudge");
  }

  const title = d.rt ?? "Rapport"; const date = dayName(f.date);
  if (paid) return <div className="body"><PaymentLink businessId={d.business_id} paymentId={paid} customer={String(f.customer ?? "")} onDone={() => { setPaid(null); finish("approved"); }} /></div>;
  if (done) return (<>
    <div className={"body rv-done" + (simple ? " easy" : "")}><span key={sending ? "go" : "end"} className={"rv-mark" + (done === "refused" ? " no" : "") + (sending ? " go" : " pop")}><Icon name={done === "refused" ? "reply" : "check"} size={48} /></span>
      <h1>{sending || later ? "C’est noté" : done === "approved" ? "C’est validé" : who ? `Renvoyé à ${who}` : "C’est refusé"}</h1>
      <p role="status">{sending ? "Envoi en cours… Vous pouvez continuer." : later ? "Gardé sur ce téléphone. La réponse partira toute seule dès que le réseau revient." : done === "approved" ? (notPosted ? (isCash ? `Mais les lignes ne sont pas dans la caisse : ${notPosted}.` : `Mais elle n’est pas entrée dans les achats : ${notPosted}.`) : isCash ? cashSaid || "Les lignes iront dans la caisse." : isInvoice ? (canMoney ? `Elle est dans les achats${came && toStock ? `, et ${n0(came)} sacs sont entrés dans le stock` : ""}. La caisse n’a pas changé.` : isBill ? "" : "Une personne qui voit l’argent doit encore l’ajouter aux achats.") : isBill ? (billPaid ? "Elle est dans les achats, notée payée. La caisse n’a pas changé." : "Elle est dans les achats, à payer.") : "Les chiffres sont à jour.") : `Raison : ${(reason === OTHER ? why : reason).toLowerCase()}.${who ? ` ${who} la voit dans son application.` : ""}`}</p></div>
    <div className="rv-foot rv-col">
      {left > 0 && <button className="primary rv-main" onClick={onNext}>{left > 1 ? `Suivant (${left} restent)` : "Suivant (1 reste)"}</button>}
      <button className={left > 0 ? "rv-link" : "primary rv-main"} onClick={onBack}>{simple ? "Accueil" : "Retour à la liste"}</button></div></>);

  const scalars = Object.entries(f).filter(([, v]) => !Array.isArray(v) && (editing || filled(v)));
  const tables = Object.entries(f).filter(([, v]) => Array.isArray(v) && (v as unknown[]).every((x) => typeof x === "object")) as [string, Row[]][];
  const amount = !isSheet && !editing ? int(f.amount_fcfa) : null;
  const detail = <>
    {scalars.filter(([k]) => !(amount != null && k === "amount_fcfa")).map(([k, v]) => (
      <div className="fact rv-fact" key={k} style={bad.has(k) ? { background: "var(--warn-bg)" } : undefined}>
        <span className="muted">{label(k)}</span>
        {editing ? <input aria-label={label(k)} inputMode={typeof d.fields[k] === "number" ? "numeric" : "text"} value={String(v ?? "")} onChange={(e) => setScalar(k, e.target.value)} style={{ width: 170, textAlign: "right" }} />
          : <b>{show(v)}</b>}
      </div>))}
    {tables.filter(([, rows]) => rows.length > 0).map(([k, rows]) => (
      <div key={k} style={{ marginTop: 14 }}><b>{isCash && k === "rows" ? "Lignes du cahier" : TABLE_TITLES[k] ?? label(k)}</b>
        <Table rows={rows} editing={editing} bad={bad} field={k} onCell={(i, c, v, text) => editCell(k, i, c, v, text)} />
        {editing && k === "rooms" && <button className="rv-link left" onClick={() => setF((x) => ({ ...x, rooms: [...(x.rooms as Row[]), Object.fromEntries(Object.keys((x.rooms as Row[])[0]).map((c) => [c, null]))] }))}>+ Ajouter une salle</button>}</div>))}
  </>;
  const reasons = [...(twice || numbered ? [TWICE] : []), ...(d.photo ? WITH_PHOTO : NO_PHOTO), OTHER];

  return (<>
    <div className="rv-head"><button className="rv-back" aria-label="Retour à la liste" onClick={onBack}><Icon name="back" size={26} /></button>
      <div className="rv-t"><h1>{title}</h1><div>{[date, who && `${date ? "envoyé" : "Envoyé"} par ${who}`, !date && d.when].filter(Boolean).join(", ")}</div></div>
      <span className="rv-pos">{pos} sur {total}</span></div>

    <div className={"body rv" + (simple ? " easy" : "")}>
      <div className="rv-src">
        {d.photo ? <Photo path={d.photo} /> : null}
        {d.ev ? <div className="rv-say">{d.ev}</div> : null}
      </div>
      <div className="rv-work">
        {!doubts && <p className="muted" role="status">Vérification des calculs…</p>}
        {questions.map((q) => {
          const w = where(d.fields, q.cell, label); const v = int(getCell(f, q.cell)); const ok = settled.has(q.cell);
          const choices = [q.read, q.other].filter((x): x is number => x != null).sort((a, b) => a - b);
          const mine = checks.filter((p) => p.cells.includes(q.cell)); const other = q.cell in typing;
          return <section key={q.cell} className="rv-q" aria-label={w.name}>
            <h2>{w.name} : quel est le bon chiffre ?</h2>
            {w.look && <p>{w.look}</p>}
            <div className="rv-two">{choices.map((c) => <button key={c} aria-pressed={ok && v === c && !other} className={ok && v === c && !other ? "on" : ""}
              onClick={() => { setTyping((t) => { const x = { ...t }; delete x[q.cell]; return x; }); answer(q.cell, c); }}>{n0(c)}</button>)}</div>
            {other ? <label className="rv-type">Chiffre lu {d.photo ? "sur la photo" : "dans le message"}
                <input autoFocus inputMode="numeric" value={typing[q.cell]} onChange={(e) => { const s = e.target.value.replace(/[^\d]/g, ""); setTyping({ ...typing, [q.cell]: s });
                  if (s) answer(q.cell, Number(s)); else setSettled((x) => { const y = new Set(x); y.delete(q.cell); return y; }); }} /></label>
              : <button className="rv-link" onClick={() => { setTyping({ ...typing, [q.cell]: "" }); setSettled((x) => { const y = new Set(x); y.delete(q.cell); return y; }); }}>Écrire un autre chiffre</button>}
            {ok && isSheet && <p role="status" className={mine.length ? "rv-no" : "rv-yes"}>{mine.length ? `${mine[0].text} Regardez encore la photo.` : "Le calcul de la fiche tombe juste."}</p>}
          </section>; })}

        {sums.length > 0 && <section className="rv-q">
          <h2>{!sums.some((t) => t.includes("=")) ? "Vérifiez ce point" : sums.length > 1 ? `${sums.length} calculs ne tombent pas juste` : "Un calcul ne tombe pas juste"}</h2>
          <ul>{sums.map((t) => <li key={t}>{t}</li>)}</ul>
          <p>{d.photo ? "Comparez avec la photo." : "Vérifiez cette fiche."}</p>
          <div className="rv-two one"><button onClick={correct}>Corriger</button></div></section>}

        {asks.length > 0 && <section className="rv-q"><h2>À vérifier</h2><ul>{asks.map((t) => <li key={t}>{t}</li>)}</ul></section>}

        {isInvoice && canMoney && canApprove && doubts && !twice && came > 0 && <section className="rv-q" aria-label="Stock">
          <h2>Ajouter {n0(came)} sacs au stock ?</h2>
          <p>{toStock ? "Ils viennent d’arriver." : "La facture est ancienne : ces sacs sont sans doute déjà utilisés."}</p>
          <div className="rv-two"><button className={toStock ? "on" : ""} aria-pressed={toStock} onClick={() => setStockPick(true)}>Oui</button>
            <button className={toStock ? "" : "on"} aria-pressed={!toStock} onClick={() => setStockPick(false)}>Non</button></div></section>}

        {pickBox && doubts && <section className="rv-q rv-days" data-open={!box}><h2>C’est le cahier de quelle caisse ?</h2>
          <div className="rv-two one" style={{ marginTop: 10 }}>{boxes!.map((b) => <button key={b.id} className={box === b.id ? "on" : ""} aria-pressed={box === b.id} onClick={() => setBox(b.id)}>{b.name}</button>)}</div></section>}

        {isDays && doubts && !twice && <section className="rv-q rv-days" data-open={undated > 0}>
          <h2>{undated ? "Quelle est la date de chaque jour ?" : "Dates de la feuille"}</h2>
          {undated > 0 && <p>La feuille compte {days.length} jours{undated < days.length ? `, mais ${undated > 1 ? `${undated} dates ne sont pas écrites` : "une date n’est pas écrite"}` : ""}.</p>}
          {days.map((x, i) => <label key={i} className="rv-day"><span><b>Jour {String(x.day)}</b>{list([...new Set(people.filter((r) => int(r.day) === int(x.day) && !/^abs/i.test(String(r.status ?? ""))).map((r) => String(r.name ?? "?")))])}</span>
            <input type="date" aria-label={`Date du jour ${x.day}`} value={toBox(x.date)} onChange={(e) => setDay(i, fromBox(e.target.value))} /></label>)}
          {undated > 0 && days.length > 1 && dayOf(days[0].date) != null && <div className="rv-two one"><button onClick={followOn}>Jours qui se suivent, sans dimanche</button></div>}
        </section>}

        {doubts && !twice && missing.map((m) => <section key={m.day} className="rv-q">
          <h2>{list(m.names)} : absent{m.names.length > 1 ? "s" : ""} le jour {m.day} ?</h2>
          <p>{m.names.length > 1 ? "Ils n’ont" : "Cette personne n’a"} pas signé{m.date ? ` le ${dayName(m.date)}` : ""}. Une absence compte dans la paie.</p>
          <div className="rv-two"><button onClick={() => markAbsent(m.day, m.names)}>Oui, absent{m.names.length > 1 ? "s" : ""}</button>
            <button onClick={() => setNotAbsent((s) => new Set(s).add(m.day))}>Non</button></div></section>)}

        {isBill && canMoney && canApprove && doubts && !twice && <section className="rv-q" data-open={billPaid === null}>
          <h2>Cette facture est-elle déjà payée ?</h2>
          <p>{f.due_on ? `À payer avant le ${String(f.due_on)}${(dayOf(f.due_on) ?? 1e9) < Math.floor(new Date().getTime() / 86400000) ? " : la date est passée." : "."}` : "Le papier ne le dit pas."}</p>
          <div className="rv-two"><button className={billPaid === true ? "on" : ""} aria-pressed={billPaid === true} onClick={() => setBillPaid(true)}>Oui</button>
            <button className={billPaid === false ? "on" : ""} aria-pressed={billPaid === false} onClick={() => setBillPaid(false)}>Non, à payer</button></div></section>}

        {load && !twice && (load.net != null || load.slips.length > 0) && <section className={load.gap != null && !load.ok ? "rv-q" : "rv-card"}>
          <h2 className="rv-h">{load.gap == null ? "Bon et pesée" : load.ok ? "Le poids correspond aux bons" : load.gap > 0 ? `${n0(load.gap)} kg de plus que sur les bons` : `Il manque ${n0(-load.gap)} kg`}</h2>
          {load.notes.length > 0 && <div className="fact rv-fact"><span className="muted">{load.notes.length > 1 ? "Bons" : "Bon"} {list(load.notes)}</span><b className="nb">{n0(load.bags)} sacs, {n0(load.kg)} kg</b></div>}
          {load.net != null && <div className="fact rv-fact"><span className="muted">Pesé au pont-bascule</span><b className="nb">{n0(load.net)} kg</b></div>}
          {load.gap == null ? <p className="muted">{load.notes.length ? "Le ticket ne donne pas de poids net." : "Aucun bon trouvé pour ce camion ce jour-là. Envoyez sa photo pour comparer."}</p>
            : !load.ok && load.gap > 0 ? <p>Il manque peut-être un autre bon pour ce camion ({String(f.vehicle)}).</p> : null}</section>}

        <section className="rv-card" id="rv-all">
          {amount != null && <div className="rv-amount">{n0(amount)} <span>FCFA</span></div>}
          {isSheet && !editing && mainFacts(kind, f).map(([l, v]) => <div key={l} className="fact rv-fact"><span className="muted">{l}</span><b className="nb">{v}</b></div>)}
          {isSheet && !editing && <button className="rv-link left" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Cacher le détail" : "Voir toute la fiche"}</button>}
          {(!isSheet || all || editing) && detail}
          {editing ? <button className="rv-link left" onClick={() => { setEditing(false); if (!isSheet) return; setAll(false); }}>Terminer la correction</button>
            : <button className="rv-link left" onClick={() => { setEditing(true); setAll(true); }}>Corriger un chiffre</button>}
          {changed && canApprove && !simple && <button className="rv-link left" disabled={busy} onClick={saveEdit}>Enregistrer sans valider</button>}
        </section>
        {d.edited_at && <p className="muted">Déjà corrigé le {new Date(d.edited_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</p>}
        {d.confidence != null && d.confidence < 0.7 && <p className="muted">La lecture était difficile : comparez bien tous les chiffres.</p>}
      </div>
    </div>

    <div className="rv-foot">
      {err && <p className="rv-no" role="alert">{err}</p>}
      {ask ? <CustomerPick business={d.business_id} name={ask.name} onCancel={() => setAsk(null)} onPick={(nm) => { const ff = { ...f, [ask.key]: nm }; setF(ff); setAsk(null); send(ff); }} />
        : canApprove ? <>
          {!ready && doubts && <p key={told} className={told ? "rv-told" : "muted"} role="status">{twice ? "Déjà enregistré : refusez ce double" : todo > 1 ? `${todo} points à confirmer avant de valider` : "1 point à confirmer avant de valider"}</p>}
          <div className="rv-btns"><button disabled={busy} onClick={() => setRefusing(true)}>Refuser</button>
            {ready || !doubts ? <button className="primary rv-main" disabled={busy || !ready} onClick={() => approve()}><Icon name="check" size={26} />{doubts ? "Tout est bon" : "Un instant…"}</button>
              : <button className="rv-main rv-wait" onClick={nudge}>{twice ? "Tout est bon" : todo > 1 ? "Voir les points" : "Voir le point"}</button>}</div></>
        : <><p className="muted">Vous ne pouvez pas valider ce rapport.{approvers.length > 0 ? ` Peuvent le faire : ${approvers.join(", ")}.` : ""}</p>
          {changed && <button className="primary rv-main" disabled={busy} onClick={saveEdit}>Enregistrer ma correction</button>}</>}
    </div>

    {confirm && <div className="rv-shade" onClick={(e) => { if (e.target === e.currentTarget) setConfirm(false); }}>
      <section className="rv-sheet" role="dialog" aria-label="Confirmer"><h2>{unsure.length > 1 ? "Êtes-vous sûr de ces points ?" : "Êtes-vous sûr de ce point ?"}</h2>
        <ul className="rv-sure">{unsure.slice(0, 6).map((t) => <li key={t}>{t}</li>)}{unsure.length > 6 && <li>et {unsure.length - 6} autres</li>}</ul>
        <button className="primary rv-main" onClick={() => approve(true)}><Icon name="check" size={26} />Oui, c’est bon</button>
        <button className="rv-second" onClick={correct}>Corriger</button></section></div>}
    {refusing && <div className="rv-shade" onClick={(e) => { if (e.target === e.currentTarget) setRefusing(false); }}>
      <section className="rv-sheet" role="dialog" aria-label="Refuser"><h2>Pourquoi refuser ?</h2>
        <p>{who ? `${who} verra la raison${d.photo ? " et pourra refaire la photo" : ""}.` : "La raison reste avec le rapport."}</p>
        {reasons.map((r) => <button key={r} aria-pressed={reason === r} className={"rv-reason" + (reason === r ? " on" : "")} onClick={() => setReason(r)}>{r}</button>)}
        {reason === OTHER && <input autoFocus aria-label="Votre raison" placeholder="Écrivez la raison en quelques mots" value={why} onChange={(e) => setWhy(e.target.value)} />}
        <div className="rv-btns"><button onClick={() => setRefusing(false)}>Annuler</button>
          <button className="primary rv-main" disabled={busy || !reason || (reason === OTHER && !why.trim())} onClick={refuse}>{who ? `Envoyer à ${who}` : "Refuser"}</button></div></section></div>}
  </>);
}
