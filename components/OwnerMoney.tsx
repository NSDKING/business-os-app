"use client";
// Owner home, money block (P-037): money available now, its change, the last 30 days,
// the balance of each site by type of account, and the latest spending. One call: owner_money.
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { Ctx } from "./Chats";

type Kind = "cash" | "mobile" | "bank" | "other";
type Site = { unit_id: string | null; name: string; accounts: string[]; total: number; delta7: number } & Record<Kind, number>;
export type Spend = { id: string; date: string; kind: string; category: string | null; party: string | null; note: string | null; amount: number; account: string; site: string | null };
export type MoneyData = Data;
type Data = { as_of: string; accounts: number; unsited: number; total: number; delta7: number; kinds: Record<Kind, number>; sites: Site[]; series: { d: string; v: number }[]; spend_7d: number; spending: Spend[] };

// Account types on the dark green block (checked for colour-blind separation and contrast on #0B3D2E).
const KINDS: { k: Kind; label: string; color: string }[] = [
  { k: "cash", label: "Caisse", color: "#45AD7D" }, { k: "mobile", label: "Mobile money", color: "#C98F30" },
  { k: "bank", label: "Banque", color: "#5A90D4" }, { k: "other", label: "Autre", color: "#C766A8" }];
const LEAF = "#45AD7D", MINT = "#BFD9CB", DOWN = "#F2A594";

// French number style: narrow no-break space between thousands, real minus sign.
const NN = " ";
export const grp = (n: number) => Math.round(Math.abs(n)).toLocaleString("fr-FR").replace(/\s/g, NN);
export const signed = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + grp(n);
export const mill = (n: number) => (n < 0 ? "\u2212" : "") + (Math.abs(n) < 1e6 ? grp(n) : (Math.abs(n) / 1e6).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace(/\s/g, NN) + NN + "M");
export const asDate = (iso: string) => new Date(iso.slice(0, 10) + "T12:00:00");
export const dayShort = (iso: string) => { const d = asDate(iso); return (d.getDate() === 1 ? "1er" : String(d.getDate())) + " " + d.toLocaleDateString("fr-FR", { month: "short" }); };

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null); const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    setW(Math.round(el.getBoundingClientRect().width));
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function Trend({ v, size = 12 }: { v: number; size?: number }) {
  if (!v) return null;
  return <svg aria-hidden width={size} height={size} viewBox="0 0 10 10" style={{ flex: "none" }}>
    <path d={v > 0 ? "M5 1 9.5 9h-9z" : "M5 9 .5 1h9z"} fill={v > 0 ? LEAF : DOWN} /></svg>;
}

// The 30-day curve. Touch or hover shows the day and the amount.
function Curve({ series, height }: { series: Data["series"]; height?: number }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [hi, setHi] = useState<number | null>(null);
  const n = series.length;
  const H = height ?? Math.round(Math.min(200, Math.max(120, W * 0.38)));
  // gap: room under the lowest point for its label, so the label never sits on the line.
  const pl = 6, pr = 8, pt = 24, pb = 24, gap = 18;
  const vs = series.map((p) => p.v);
  const lo = Math.min(...vs), hiV = Math.max(...vs), pad = (hiV - lo) * 0.08 || Math.abs(hiV) * 0.05 || 1;
  const y0 = lo, y1 = hiV + pad;
  const X = (i: number) => pl + (n === 1 ? (W - pl - pr) / 2 : (i * (W - pl - pr)) / (n - 1));
  const Y = (v: number) => pt + ((y1 - v) / (y1 - y0)) * (H - pt - pb - gap);
  const iMin = vs.indexOf(lo);
  const labels: { i: number; t: string }[] = [{ i: 0, t: dayShort(series[0].d) }];
  series.forEach((p, i) => { if (i > 0 && i < n - 1 && asDate(p.d).getDate() === 1) labels.push({ i, t: dayShort(p.d) }); });
  labels.push({ i: n - 1, t: dayShort(series[n - 1].d) });
  const shown = labels.filter((l, k) => k === 0 || k === labels.length - 1 || (X(l.i) - X(labels[0].i) > 70 && X(labels[labels.length - 1].i) - X(l.i) > 70));
  const line = series.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(" ");
  const area = `M${X(0).toFixed(1)} ${H - pb} L${line.slice(1)} L${X(n - 1).toFixed(1)} ${H - pb} Z`;
  const pick = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHi(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))));
  };
  const aria = `Argent disponible sur ${n} jours : ${grp(vs[0])} FCFA le ${dayShort(series[0].d)}, ${grp(vs[n - 1])} FCFA le ${dayShort(series[n - 1].d)}, plus bas ${grp(lo)} FCFA le ${dayShort(series[iMin].d)}`;
  const showMin = n > 2 && iMin > 0 && iMin < n - 1 && hiV > lo && hi == null;
  const minRight = X(iMin) < W * 0.62;
  return (
    <div ref={ref} style={{ position: "relative", minHeight: H }}>
      {W > 0 && <svg role="img" aria-label={aria} width={W} height={H} style={{ display: "block", touchAction: "pan-y" }}>
        <path d={area} fill="rgba(69,173,125,0.18)" />
        <path d={line} fill="none" stroke={LEAF} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {showMin && <text x={X(iMin) + (minRight ? 8 : -8)} y={Y(lo) + 16} fontSize={12} fill={MINT} textAnchor={minRight ? "start" : "end"}>{`${mill(lo)} le ${dayShort(series[iMin].d)}`}</text>}
        {shown.map((l) => <text key={l.i} x={X(l.i)} y={H - 6} fontSize={12} fill={MINT} textAnchor={l.i === 0 ? "start" : l.i === n - 1 ? "end" : "middle"}>{l.t}</text>)}
        {hi != null && <line x1={X(hi)} x2={X(hi)} y1={pt - 6} y2={H - pb} stroke="rgba(255,255,255,0.45)" strokeWidth={1} />}
        <circle cx={X(hi ?? n - 1)} cy={Y(vs[hi ?? n - 1])} r={4.5} fill={LEAF} stroke="#0B3D2E" strokeWidth={2} />
        <rect x={0} y={0} width={W} height={H} fill="transparent" onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setHi(null)} />
      </svg>}
      {hi != null && <div aria-hidden style={{ position: "absolute", top: 0, left: Math.max(70, Math.min(W - 70, X(hi))), transform: "translateX(-50%)", whiteSpace: "nowrap",
        fontSize: 13, padding: "1px 8px", borderRadius: 6, background: "#0B3D2E", border: "1px solid rgba(255,255,255,0.28)", color: "#fff", pointerEvents: "none" }}>
        {dayShort(series[hi].d)} : <b className="nb">{grp(vs[hi])}</b></div>}
    </div>);
}

// Share of each account type in a site's money: one bar, a 2px gap between parts.
function Split({ s, h = 8 }: { s: Site; h?: number }) {
  const parts = KINDS.filter((k) => s[k.k] > 0);
  const sum = parts.reduce((t, k) => t + s[k.k], 0);
  if (!sum) return <div aria-hidden style={{ height: h, borderRadius: h / 2, background: "rgba(255,255,255,0.16)" }} />;
  return <>
    <div aria-hidden style={{ display: "flex", gap: 2, height: h }}>{parts.map((k) => <span key={k.k} style={{ flex: `${(s[k.k] / sum) * 100} 1 0`, borderRadius: h / 2, background: k.color }} />)}</div>
    <span className="sr">{parts.map((k) => `${k.label} ${grp(s[k.k])}`).join(", ")}</span>
  </>;
}

export function Slab({ d, onOpenMoney }: { d: Data; onOpenMoney: () => void }) {
  const [ref, W] = useWidth<HTMLElement>();
  const wide = W >= 640;
  const kinds = KINDS.filter((k) => d.kinds[k.k] !== 0);
  const name = (s: Site) => s.unit_id ? s.name : "Sans site";
  return (
    <section ref={ref} className="slab" aria-labelledby="treso">
      <div style={wide ? { display: "grid", gridTemplateColumns: "auto minmax(0,1fr)", gap: "8px 40px", alignItems: "end" } : undefined}>
        <div>
          <h2 id="treso" className="slab-h">Trésorerie disponible</h2>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 10px" }}>
            <span className="nb" style={{ fontSize: wide ? 52 : 38, fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1.08 }}>{d.total < 0 ? "−" : ""}{grp(d.total)}</span>
            <span style={{ fontSize: wide ? 20 : 15, fontWeight: 600, color: MINT }}>FCFA</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, fontSize: wide ? 15 : 14 }}>
            <Trend v={d.delta7} /><span><span className="nb">{signed(d.delta7)}</span> sur 7 jours</span>
          </div>
        </div>
        <div style={{ marginTop: wide ? 0 : 10 }}><Curve series={d.series} height={wide ? 140 : undefined} /></div>
      </div>

      <table className="slab-t" style={{ marginTop: wide ? 22 : 12 }}>
        <thead><tr>
          <th scope="col" style={{ width: wide ? "34%" : "60%" }}>Site</th>
          {wide && <th scope="col" style={{ width: "28%" }}>Répartition</th>}
          <th scope="col" style={{ width: wide ? "20%" : "40%", textAlign: "right" }}>Solde</th>
          {wide && <th scope="col" style={{ width: "18%", textAlign: "right" }}>Sur 7 jours</th>}
        </tr></thead>
        <tbody>{d.sites.map((s) => <tr key={s.unit_id ?? "none"}>
          <th scope="row">
            <div style={{ fontSize: wide ? 17 : 16, fontWeight: 600 }}>{name(s)}</div>
            {wide ? <div className="slab-sub">{s.accounts.join(", ")}</div> : <div style={{ marginTop: 7 }}><Split s={s} h={6} /></div>}
          </th>
          {wide && <td style={{ verticalAlign: "middle" }}><Split s={s} /></td>}
          <td className="nb" style={{ textAlign: "right", fontSize: wide ? 18 : 16, fontWeight: 700 }}>
            {s.total < 0 ? "−" : ""}{grp(s.total)}
            {!wide && <div className="slab-sub" style={{ fontWeight: 400, fontSize: 12 }}>{signed(s.delta7)} sur 7 j</div>}
          </td>
          {wide && <td className="nb" style={{ textAlign: "right" }}>{signed(s.delta7)}</td>}
        </tr>)}</tbody>
      </table>
      {d.unsited > 0 && <p className="slab-sub" style={{ margin: "8px 0 0" }}>{d.unsited === 1 ? "Un compte n'a pas encore de site." : `${d.unsited} comptes n'ont pas encore de site.`} Choisissez-le dans Argent.</p>}

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "6px 20px", marginTop: 10 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 18px", fontSize: 13, color: "#DDEBE3" }}>
          {kinds.map((k) => <span key={k.k} style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <span aria-hidden style={{ width: 11, height: 11, borderRadius: 3, background: k.color }} />{k.label}{wide && <b className="nb">{grp(d.kinds[k.k])}</b>}</span>)}
        </div>
        <button className="slab-btn" onClick={onOpenMoney}>Voir les comptes</button>
      </div>
    </section>);
}

export function spendLabel(s: Spend) {
  return rawLabel(s).replace(/ (\S{1,2})$/, "\u00A0$1");
}
function rawLabel(s: Spend) {
  if (s.kind === "supplier_payment") return s.note && !/^[A-Z]{1,4}[-\s]?\d/.test(s.note) ? s.note : `Paiement à ${s.party ?? "un fournisseur"}`;
  return s.note || s.category || "Dépense";
}

function Spending({ d, onOpenMoney }: { d: Data; onOpenMoney: () => void }) {
  return (
    <section className="card" aria-labelledby="spend">
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", gap: "2px 12px" }}>
        <h3 id="spend" style={{ margin: 0 }}>Dernières dépenses</h3>
        {d.spend_7d > 0 && <span className="muted"><span className="nb">{grp(d.spend_7d)}</span> FCFA sur 7 jours</span>}
      </div>
      {d.spending.length === 0 && <p className="muted">{"Aucune dépense enregistrée pour l’instant."}</p>}
      <div style={{ marginTop: 6 }}>{d.spending.slice(0, 6).map((s, i) => {
        const day = asDate(s.date);
        return <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: i ? "1px solid var(--line)" : undefined }}>
          <div style={{ flex: "0 0 40px", textAlign: "center", lineHeight: 1.1 }}>
            <div style={{ fontSize: 19, fontWeight: 700 }}>{day.getDate()}</div>
            <div className="muted" style={{ fontSize: 12 }}>{day.toLocaleDateString("fr-FR", { month: "short" })}</div>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>{spendLabel(s)}</div>
            <div className="muted">{s.site ? `${s.site}, payé par ${s.account}` : `Payé par ${s.account}`}</div>
          </div>
          <b className="nb" style={{ fontSize: 16 }}>{"−"}{grp(s.amount)}</b>
        </div>; })}</div>
      {d.spending.length > 0 && <button style={{ marginTop: 8, minHeight: 44 }} onClick={onOpenMoney}>Toutes les écritures</button>}
    </section>);
}

export default function OwnerMoney({ ctx, onOpenMoney }: { ctx: Ctx; onOpenMoney: () => void }) {
  const [d, setD] = useState<Data | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    supabase.rpc("owner_money", { p_business: ctx.business_id, p_days: 30 }).then(({ data }) => { if (on) setD((data as Data) ?? null); });
    return () => { on = false; };
  }, [ctx.business_id]);
  if (d === undefined) return <section className="slab" aria-busy="true"><h2 className="slab-h">Trésorerie disponible</h2><p style={{ color: MINT, margin: "8px 0 0" }}>Chargement…</p></section>;
  if (d === null) return null;
  if (!d.accounts) return (
    <section className="slab" aria-labelledby="treso">
      <h2 id="treso" className="slab-h">Trésorerie disponible</h2>
      <p style={{ fontSize: 20, fontWeight: 600, margin: "6px 0 4px" }}>{"Aucun compte d’argent pour l’instant"}</p>
      <p style={{ color: "#DDEBE3", margin: "0 0 12px", maxWidth: 560 }}>Créez un compte pour chaque caisse, chaque numéro de mobile money et chaque banque, avec son site et son solde de départ. Le total, la courbe et le solde de chaque site apparaîtront ici.</p>
      <button className="slab-btn" onClick={onOpenMoney}>Créer les comptes</button>
    </section>);
  return <>
    <Slab d={d} onOpenMoney={onOpenMoney} />
    <Spending d={d} onOpenMoney={onOpenMoney} />
  </>;
}
