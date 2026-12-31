"use client";
// The caisse for somebody who keeps one site's cash box (P-045): how much is in it, what came in, where it went, the staff's salaries.
// The paper comes first: a photo of the cash book fills it in. The two buttons are for the day the book is not at hand.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import Icon from "./Icon";
import type { Ctx } from "./Chats";

type Entry = { id: string; day: string; amount: number; label: string; mine: boolean };
export type Cash = { accounts: { id: string; name: string; balance: number; started: boolean }[]; came: number; went: number; entries: Entry[]; staff: { name: string; salary: number; absent: number; advance: number }[] };
const n0 = (v: number) => Math.round(v).toLocaleString("fr-FR").replace("-", "\u2212");
const day = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }); };
const OUT = ["Salaire", "Transport", "Réparation", "Achat"], IN = ["Vente", "Argent du patron"];

export default function SiteCash({ ctx, onPhoto }: { ctx: Ctx; onPhoto: (f?: File) => void }) {
  const [c, setC] = useState<Cash | null>(null); const [form, setForm] = useState<"" | "in" | "out">(""); const [amount, setAmount] = useState(""); const [what, setWhat] = useState("");
  const [box, setBox] = useState(""); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [bad, setBad] = useState(false); const [loadErr, setLoadErr] = useState(false);
  const load = useCallback(async () => {
    try {
      const { data } = await supabase.rpc("site_cash", { p_business: ctx.business_id });
      if (data) { setC(data as Cash); setLoadErr(false); }
      else setLoadErr(true);
    } catch { setLoadErr(true); }
  }, [ctx.business_id]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const reload = () => { load(); };
    const onChange = () => { if (navigator.onLine) load(); };
    window.addEventListener("online", reload);
    window.addEventListener("bos-offline-change", onChange);
    return () => { window.removeEventListener("online", reload); window.removeEventListener("bos-offline-change", onChange); };
  }, [load]);
  if (!c) return loadErr
    ? <div className="body easy"><div className="card"><h3>Caisse</h3><p>Pas de réseau : ouvrez la caisse une fois avec du réseau pour la voir hors ligne.</p></div></div>
    : <div className="body easy muted">Chargement…</div>;
  if (!c.accounts.length) return <div className="body easy"><div className="card"><h3>Caisse</h3><p>La caisse n’est pas encore ouverte. Demandez au patron.</p></div></div>;
  const acc = c.accounts.find((a) => a.id === box) ?? c.accounts[0]; const v = Number(amount.replace(/\D/g, ""));
  async function save() {
    setBusy(true); setMsg(""); setBad(false);
    const { error } = form === "in"
      ? await supabase.rpc("record_receipt", { p_business: ctx.business_id, p_account: acc.id, p_amount: v, p_invoice: null, p_party: null, p_note: what.trim() || "Entrée", p_date: null, p_source: null, p_id: crypto.randomUUID() })
      : await supabase.rpc("record_expense", { p_business: ctx.business_id, p_account: acc.id, p_amount: v, p_category: what === "Salaire" ? "Salaires" : OUT.includes(what) ? what : null, p_party: null, p_note: what.trim() || "Sortie", p_date: null, p_id: crypto.randomUUID() });
    setBusy(false);
    if (error) { setBad(true); return setMsg("Pas enregistré. Réessayez."); }
    setMsg(navigator.onLine ? "Enregistré ✓" : "Gardé sur le téléphone ✓  Il partira avec le réseau."); setForm(""); setAmount(""); setWhat(""); load();
  }
  async function undo(e: Entry) {
    if (!window.confirm(`Enlever « ${e.label} », ${n0(Math.abs(e.amount))} F ?`)) return;
    const { error } = await supabase.rpc("void_money_entry", { p_id: e.id }); setBad(!!error); setMsg(error ? "Impossible d’enlever cette ligne." : "Ligne enlevée ✓"); load();
  }
  return (<div className="body easy">
    {msg && <div className="card" role="status" style={{ fontWeight: 600, color: bad ? "var(--error)" : "var(--primary)" }}>{msg}</div>}
    {c.accounts.length > 1 && <div className="chips" style={{ padding: "0 0 10px" }}>{c.accounts.map((a) => <button key={a.id} className={a.id === acc.id ? "on" : ""} onClick={() => setBox(a.id)}>{a.name}</button>)}</div>}
    <div className="card ez-cash"><span className="muted">Dans la caisse</span>
      {acc.started ? <b>{n0(acc.balance)} F</b> : <p>Prenez en photo le cahier de caisse : le montant s’écrira ici.</p>}</div>
    {!form && <>
      <label className="ez-btn go"><Icon name="camera" size={32} /><span>Photo du cahier de caisse</span>
        <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = ""; }} /></label>
      <div className="ez-two"><button className="ez-btn" onClick={() => { setForm("in"); setMsg(""); }}><span>Argent entré</span></button>
        <button className="ez-btn" onClick={() => { setForm("out"); setMsg(""); }}><span>Argent sorti</span></button></div></>}
    {form && <div className="card">
      <h3>{form === "in" ? "Argent entré" : "Argent sorti"}</h3>
      <label>Combien ?<input autoFocus inputMode="numeric" className="ez-amount" value={v ? n0(v) : ""} placeholder="0" onChange={(e) => setAmount(e.target.value)} /></label>
      <p style={{ margin: "14px 0 6px" }}>{form === "in" ? "D’où vient-il ?" : "Pour quoi ?"}</p>
      <div className="ez-two">{(form === "in" ? IN : OUT).map((w) => <button key={w} aria-pressed={what === w} className={"ez-pick" + (what === w ? " on" : "")} onClick={() => setWhat(what === w ? "" : w)}>{w}</button>)}</div>
      <input aria-label="Autre chose" placeholder="Autre chose : écrivez ici" value={(form === "in" ? IN : OUT).includes(what) ? "" : what} onChange={(e) => setWhat(e.target.value)} style={{ marginTop: 8 }} />
      <button className="ez-btn go" style={{ marginTop: 14 }} disabled={busy || !v || !what.trim()} onClick={save}><Icon name="check" size={28} /><span>Enregistrer{v ? ` ${n0(v)} F` : ""}</span></button>
      <button className="ez-btn" onClick={() => setForm("")}><span>Annuler</span></button></div>}
    {!form && <>
      <div className="card"><h3>Ce mois-ci</h3>
        <div className="fact rv-fact"><span className="muted">Entré</span><b className="nb">{n0(c.came)} F</b></div>
        <div className="fact rv-fact"><span className="muted">Sorti</span><b className="nb">{n0(c.went)} F</b></div></div>
      <div className="card"><h3>Dernières lignes</h3>
        {c.entries.length === 0 && <p className="muted">Rien pour l’instant.</p>}
        {c.entries.slice(0, 15).map((e) => <div key={e.id} className="ez-line"><span>{e.label}<small className="muted">{day(e.day)}{e.mine && <> · <button className="rv-link" onClick={() => undo(e)}>Enlever</button></>}</small></span>
          <b className="nb" style={{ color: e.amount > 0 ? "var(--primary)" : undefined }}>{e.amount > 0 ? "+" : ""}{n0(e.amount)}</b></div>)}</div>
      {c.staff.length > 0 && <div className="card"><h3>Salaires du mois</h3>
        {c.staff.map((s) => <div key={s.name} className="ez-line"><span>{s.name}<small className="muted">{[s.absent ? `${s.absent} jour${s.absent > 1 ? "s" : ""} d’absence` : "", s.advance ? `avance ${n0(s.advance)} F` : ""].filter(Boolean).join(", ")}</small></span><b className="nb">{n0(s.salary)}</b></div>)}</div>}</>}
  </div>);
}
