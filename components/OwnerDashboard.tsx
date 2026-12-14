"use client";
// Full computer dashboard for owners and directors (P-038): money, customers, stock, production, staff and to-do on one wide screen.
// The phone keeps the short Accueil (P-037). Figures come from the database: owner_money, owner_dashboard and farm_status.
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { Ctx } from "./Chats";
import { Slab, grp, signed, mill, dayShort, asDate, useWidth, spendLabel, type MoneyData } from "./OwnerMoney";

export type OpenTo = "money" | "customers" | "sales" | "stock" | "purchases" | "staff" | "drafts" | "documents";
type Dash = {
  as_of: string;
  sales: { d30: number; p30: number; orders30: number };
  received: { d30: number; p30: number }; spent: { d30: number; p30: number };
  weeks: { ws: string; sales: number; received: number; spent: number }[];
  spend_cats?: { category: string; amount: number; n: number }[];
  owed: { total: number; late: number; customers: number; list: { name: string; amount: number; invoices: number; days: number; late: number }[] };
  payable: { total: number; list: { name: string; number: string | null; amount: number; days: number }[] };
  customers: { name: string; amount: number; orders: number; last: string }[];
  products: { label: string; unit: string | null; qty: number; amount: number }[];
  pipeline: { quotes: number; quotes_total: number; to_deliver: number; to_deliver_total: number;
    list: { customer: string; status: string; number: string | null; total: number; valid_until: string | null; day: string }[] };
  stock: { name: string; unit: string; kind: string; qty: number; level: number | null; per_day: number; days_left: number | null; low: boolean }[];
  staff: { count: number; payroll: number; last_day: string | null; present: number; absent: string[]; days: string[];
    rows: { name: string; role: string | null; days: (string | null)[]; present: number }[];
    advances_month: number; advances_open: number; slips_month: number; slips_paid: number; last_paid: { month: string; net: number; count: number } | null };
  todo: { drafts: { label: string; n: number }[]; tasks: { title: string; due: string | null; who: string | null }[]; tasks_open: number;
    followups: { party: string; title: string; due: string }[]; chats_waiting: number };
  eggs: { d: string; total: number | null; sizes: Record<string, number> | null; dead: number | null }[];
};
type Inv = { item: string; on_hand: number | null; pending: number; available: number | null }[];
type Farm = { alerts: { level: "red" | "amber" | "ok"; kind: string; text: string; date: string }[]; as_of?: string | null; age_days?: number | null } | null;
// farm_status dates are written DD/MM/YYYY
const fromFr = (s: string) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s); return m ? `${m[3]}-${m[2]}-${m[1]}` : s; };

const MONTH = (iso: string) => asDate(iso).toLocaleDateString("fr-FR", { month: "long" });
const pct = (a: number, b: number) => (b ? Math.round(((a - b) / Math.abs(b)) * 100) : null);

// Status icons: shape and colour together, never colour alone.
function Crit() { return <svg aria-hidden width={16} height={16} viewBox="0 0 20 20" style={{ flex: "none", marginTop: 2 }}><circle cx="10" cy="10" r="9" fill="var(--error)" /><path d="M10 5.5v5.5M10 14.3v.2" stroke="#fff" strokeWidth="2" strokeLinecap="round" /></svg>; }
function Warn() { return <svg aria-hidden width={16} height={16} viewBox="0 0 20 20" style={{ flex: "none", marginTop: 2 }}><path d="M10 1.5 19 18H1z" fill="var(--pending)" /><path d="M10 7.5v4.5M10 14.6v.2" stroke="#fff" strokeWidth="2" strokeLinecap="round" /></svg>; }
function Arrow({ up, good }: { up: boolean; good: boolean }) {
  return <svg aria-hidden width={10} height={10} viewBox="0 0 10 10" style={{ flex: "none" }}><path d={up ? "M5 1 9.5 9h-9z" : "M5 9 .5 1h9z"} fill={good ? "var(--ok)" : "var(--error)"} /></svg>;
}

function niceStep(raw: number) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1)))); const r = raw / p;
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * p;
}
const axisM = (v: number) => v === 0 ? "0" : v >= 1e6 ? (v / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + " M" : grp(v);

function Spark({ vals, h = 28 }: { vals: number[]; h?: number }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  if (vals.length < 2) return <div ref={ref} className="spark" style={{ height: h }} />;
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const X = (i: number) => 2 + (i * (W - 6)) / (vals.length - 1), Y = (v: number) => 3 + (h - 6) * (1 - (v - lo) / span);
  const d = vals.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(" ");
  return <div ref={ref} aria-hidden className="spark" style={{ height: h }}>{W > 0 && <svg width={W} height={h} style={{ display: "block" }}>
    <path d={d} fill="none" stroke="var(--muted)" strokeOpacity={0.55} strokeWidth={1.5} strokeLinejoin="round" />
    <circle cx={X(vals.length - 1)} cy={Y(vals[vals.length - 1])} r={2.5} fill="var(--primary)" /></svg>}</div>;
}

function Kpi({ label, value, sub, spark, icon }: { label: string; value: string; sub: React.ReactNode; spark?: number[]; icon?: React.ReactNode }) {
  return <div className="kpi">
    <div className="kpi-l">{label}</div>
    <div className="kpi-v nb">{value}</div>
    <div className="kpi-s">{icon}{sub}</div>
    {spark && <Spark vals={spark} />}
  </div>;
}

function Delta({ now, before, goodWhenUp = true }: { now: number; before: number; goodWhenUp?: boolean }) {
  const p = pct(now, before);
  if (p == null) return <span>30 jours d&apos;avant : —</span>;
  return <><Arrow up={p >= 0} good={(p >= 0) === goodWhenUp} /><span>{p > 0 ? "+" : p < 0 ? "−" : ""}{Math.abs(p)}&#8239;% sur les 30 jours d&apos;avant</span></>;
}

function Panel({ span, title, unit, open, openLabel, children, id }: { span: number; title: string; unit?: string; open?: () => void; openLabel?: string; children: React.ReactNode; id: string }) {
  return <section className={span ? `panel span${span}` : "panel"} aria-labelledby={id}>
    <div className="panel-h"><h2 id={id}>{title}{unit && <span className="u"> {unit}</span>}</h2>
      {open && <button className="lnk" onClick={open}>{openLabel ?? "Ouvrir"}</button>}</div>
    {children}
  </section>;
}

function Empty({ children }: { children: React.ReactNode }) { return <p className="muted" style={{ margin: "4px 0 0" }}>{children}</p>; }

// Money in and out per week, 12 weeks: two bars per week, the current week lighter.
function WeekChart({ weeks }: { weeks: Dash["weeks"] }) {
  const [ref, W] = useWidth<HTMLDivElement>(); const [hi, setHi] = useState<number | null>(null);
  const H = 210, pl = 44, pr = 6, pt = 10, pb = 26, n = weeks.length;
  const max = Math.max(1, ...weeks.flatMap((w) => [w.received, w.spent]));
  const step = niceStep(max / 4), top = Math.ceil(max / step) * step;
  const slot = (W - pl - pr) / n, bw = Math.max(4, Math.min(16, (slot - 10) / 2));
  const Y = (v: number) => pt + (H - pt - pb) * (1 - v / top);
  const bar = (x: number, v: number) => { const y = Y(v), h = H - pb - y, r = Math.min(4, h, bw / 2); return h <= 0 ? "" : `M${x},${H - pb} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${H - pb} Z`; };
  const cur = hi != null ? weeks[hi] : null;
  return <div ref={ref} style={{ position: "relative" }}>
    <div className="legend"><span><i style={{ background: "var(--c1)" }} />Encaissé</span><span><i style={{ background: "var(--c2)" }} />Dépensé</span></div>
    {W > 0 && <svg role="img" width={W} height={H} style={{ display: "block" }}
      aria-label={`Argent encaissé et dépensé par semaine sur ${n} semaines. Dernière semaine complète : encaissé ${grp(weeks[n - 2]?.received ?? 0)}, dépensé ${grp(weeks[n - 2]?.spent ?? 0)} FCFA.`}>
      {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((v) => <g key={v}>
        <line x1={pl} x2={W - pr} y1={Y(v)} y2={Y(v)} stroke="var(--line)" strokeWidth={1} />
        <text x={pl - 6} y={Y(v) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">{axisM(v)}</text></g>)}
      {weeks.map((w, i) => { const x0 = pl + i * slot + (slot - (2 * bw + 2)) / 2; const last = i === n - 1; const dim = hi != null && hi !== i;
        return <g key={w.ws} opacity={dim ? 0.45 : last ? 0.55 : 1}>
          <path d={bar(x0, w.received)} fill="var(--c1)" /><path d={bar(x0 + bw + 2, w.spent)} fill="var(--c2)" />
          {((i % 3 === 0 && i < n - 3) || last) && <text x={x0 + bw + 1} y={H - 8} textAnchor={last ? "end" : "middle"} fontSize={11} fill="var(--muted)">{last ? "Cette semaine" : dayShort(w.ws)}</text>}
        </g>; })}
      {weeks.map((w, i) => <rect key={"h" + i} x={pl + i * slot} y={pt} width={slot} height={H - pt - pb} fill="transparent"
        onPointerMove={() => setHi(i)} onPointerDown={() => setHi(i)} onPointerLeave={() => setHi(null)} />)}
    </svg>}
    <div className="muted" style={{ minHeight: 20, fontSize: 13 }}>{cur
      ? <>Semaine du {dayShort(cur.ws)} : encaissé <b className="nb" style={{ color: "var(--text)" }}>{grp(cur.received)}</b>, dépensé <b className="nb" style={{ color: "var(--text)" }}>{grp(cur.spent)}</b>, écart <b className="nb" style={{ color: "var(--text)" }}>{signed(cur.received - cur.spent)}</b></>
      : "Survolez une semaine pour voir le détail."}</div>
  </div>;
}

// Eggs collected per day over 30 days, from the approved layer sheets.
function EggsChart({ eggs, asOf }: { eggs: Dash["eggs"]; asOf: string }) {
  const [ref, W] = useWidth<HTMLDivElement>(); const [hi, setHi] = useState<number | null>(null);
  const pts = eggs.filter((e) => e.total != null) as (Dash["eggs"][number] & { total: number })[];
  if (!pts.length) return <Empty>Aucune fiche de production approuvée sur les 30 derniers jours.</Empty>;
  const H = 190, pl = 46, pr = 52, pt = 10, pb = 24;
  const end = asDate(asOf).getTime(), DAY = 864e5, span = 29;
  const X = (iso: string) => pl + ((span - Math.round((end - asDate(iso).getTime()) / DAY)) * (W - pl - pr)) / span;
  const vs = pts.map((p) => p.total); let lo = Math.min(...vs), hiV = Math.max(...vs);
  const st = niceStep((hiV - lo) / 3 || 100); lo = Math.floor(lo / st) * st; hiV = Math.ceil(hiV / st) * st; if (lo === hiV) hiV += st;
  const Y = (v: number) => pt + (H - pt - pb) * (1 - (v - lo) / (hiV - lo));
  let path = ""; pts.forEach((p, i) => { const gap = i > 0 && Math.round((asDate(p.d).getTime() - asDate(pts[i - 1].d).getTime()) / DAY) > 1; path += `${i === 0 || gap ? "M" : "L"}${X(p.d).toFixed(1)} ${Y(p.total).toFixed(1)} `; });
  const last = pts[pts.length - 1]; const cur = hi != null ? pts[hi] : null;
  const pick = (e: React.PointerEvent<SVGRectElement>) => { const r = e.currentTarget.getBoundingClientRect(); const x = e.clientX - r.left + pl;
    let best = 0; pts.forEach((p, i) => { if (Math.abs(X(p.d) - x) < Math.abs(X(pts[best].d) - x)) best = i; }); setHi(best); };
  return <div ref={ref}>
    {W > 0 && <svg role="img" width={W} height={H} style={{ display: "block", touchAction: "pan-y" }}
      aria-label={`Œufs ramassés par jour sur 30 jours : ${grp(pts[0].total)} le ${dayShort(pts[0].d)}, ${grp(last.total)} le ${dayShort(last.d)}.`}>
      {Array.from({ length: Math.round((hiV - lo) / st) + 1 }, (_, i) => lo + i * st).map((v) => <g key={v}>
        <line x1={pl} x2={W - pr} y1={Y(v)} y2={Y(v)} stroke="var(--line)" strokeWidth={1} />
        <text x={pl - 6} y={Y(v) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">{grp(v)}</text></g>)}
      <path d={path} fill="none" stroke="var(--primary)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={X((cur ?? last).d)} cy={Y((cur ?? last).total)} r={4} fill="var(--primary)" stroke="var(--surface)" strokeWidth={2} />
      {hi == null && <text x={X(last.d) + 8} y={Y(last.total) + 4} fontSize={12} fontWeight={700} fill="var(--text)">{grp(last.total)}</text>}
      {hi != null && <line x1={X(pts[hi].d)} x2={X(pts[hi].d)} y1={pt} y2={H - pb} stroke="var(--muted)" strokeOpacity={0.5} />}
      <text x={pl} y={H - 6} fontSize={11} fill="var(--muted)">{dayShort(new Date(end - span * DAY).toISOString())}</text>
      <text x={W - pr} y={H - 6} fontSize={11} fill="var(--muted)" textAnchor="end">{dayShort(asOf)}</text>
      <rect x={pl} y={pt} width={Math.max(0, W - pl - pr)} height={H - pt - pb} fill="transparent" onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setHi(null)} />
    </svg>}
    <div className="muted" style={{ minHeight: 20, fontSize: 13 }}>{(() => { const p = cur ?? last; const s = p.sizes ?? {};
      return <>{cur ? dayShort(p.d) : `Dernière fiche, ${dayShort(p.d)}`} : <b className="nb" style={{ color: "var(--text)" }}>{grp(p.total)}</b> œufs
        {s.G != null && <> (G {grp(s.G)}, M {grp(s.M ?? 0)}, P {grp(s.P ?? 0)})</>}{p.dead != null && <>, {p.dead} mort{p.dead > 1 ? "s" : ""}</>}</>; })()}</div>
  </div>;
}

function HBars({ rows, color = "var(--c1)" }: { rows: { label: string; value: number; sub?: string }[]; color?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return <div>{rows.map((r) => <div key={r.label} className="hbar">
    <div className="hbar-t"><span>{r.label}{r.sub && <span className="muted"> {r.sub}</span>}</span><b className="nb">{mill(r.value)}</b></div>
    <div className="hbar-track" aria-hidden><span style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: color }} /></div>
  </div>)}</div>;
}

// Deaths per day on the layer sheets, on the same day scale as the eggs chart above it.
function DeathsChart({ eggs, asOf }: { eggs: Dash["eggs"]; asOf: string }) {
  const [ref, W] = useWidth<HTMLDivElement>(); const [hi, setHi] = useState<number | null>(null);
  const pts = eggs.filter((e) => e.dead != null) as (Dash["eggs"][number] & { dead: number })[];
  if (!pts.length) return <Empty>Le nombre de morts des fiches approuvées apparaîtra ici.</Empty>;
  const H = 100, pl = 46, pr = 52, pt = 8, pb = 6;
  const end = asDate(asOf).getTime(), DAY = 864e5, span = 29;
  const ago = (iso: string) => Math.round((end - asDate(iso).getTime()) / DAY);
  const slot = (W - pl - pr) / span, bw = Math.max(3, Math.min(12, slot - 3));
  const X = (iso: string) => pl + ((span - ago(iso)) * (W - pl - pr)) / span;
  const st = niceStep(Math.max(...pts.map((p) => p.dead), 1) / 2), top = Math.max(st, Math.ceil(Math.max(...pts.map((p) => p.dead)) / st) * st);
  const Y = (v: number) => pt + (H - pt - pb) * (1 - v / top);
  const bar = (x: number, v: number) => { const y = Y(v), h = H - pb - y, r = Math.min(3, h, bw / 2); return h <= 0 ? "" : `M${x},${H - pb} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${H - pb} Z`; };
  const week = pts.filter((p) => ago(p.d) < 7).reduce((t, p) => t + p.dead, 0), all = pts.reduce((t, p) => t + p.dead, 0);
  const cur = hi != null ? pts[hi] : null;
  return <div ref={ref}>
    {W > 0 && <svg role="img" width={W} height={H} style={{ display: "block", touchAction: "pan-y" }}
      aria-label={`Morts par jour sur 30 jours : ${week} sur les 7 derniers jours, ${all} sur 30 jours.`}>
      {(top % 2 === 0 ? [0, top / 2, top] : [0, top]).map((v) => <g key={v}>
        <line x1={pl} x2={W - pr} y1={Y(v)} y2={Y(v)} stroke="var(--line)" strokeWidth={1} />
        <text x={pl - 6} y={Y(v) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">{grp(v)}</text></g>)}
      {pts.map((p, i) => <path key={p.d} d={bar(X(p.d) - bw / 2, p.dead)} fill="var(--muted)" opacity={hi == null || hi === i ? 0.8 : 0.35} />)}
      {pts.map((p, i) => <rect key={"h" + p.d} x={X(p.d) - slot / 2} y={pt} width={slot} height={H - pt - pb} fill="transparent"
        onPointerMove={() => setHi(i)} onPointerDown={() => setHi(i)} onPointerLeave={() => setHi(null)} />)}
    </svg>}
    <div className="muted" style={{ minHeight: 20, fontSize: 13 }}>{cur
      ? <>{dayShort(cur.d)} : <b className="nb" style={{ color: "var(--text)" }}>{cur.dead}</b> mort{cur.dead > 1 ? "s" : ""}</>
      : <>7 derniers jours : <b className="nb" style={{ color: "var(--text)" }}>{week}</b> mort{week > 1 ? "s" : ""}, 30 jours : {all}</>}</div>
  </div>;
}

const ST: Record<string, { label: string; cls: string }> = { present: { label: "Présent", cls: "att-p" }, absent: { label: "Absent", cls: "att-a" }, leave: { label: "Congé", cls: "att-l" } };

export default function OwnerDashboard({ ctx, onOpen }: { ctx: Ctx; onOpen: (to: OpenTo) => void }) {
  const [m, setM] = useState<MoneyData | null | undefined>(undefined);
  const [d, setD] = useState<Dash | null | undefined>(undefined);
  const [farm, setFarm] = useState<Farm>(null); const [inv, setInv] = useState<Inv>([]);
  useEffect(() => {
    let on = true;
    supabase.rpc("owner_money", { p_business: ctx.business_id, p_days: 30 }).then(({ data }) => { if (on) setM((data as MoneyData) ?? null); });
    supabase.rpc("owner_dashboard", { p_business: ctx.business_id }).then(({ data }) => { if (on) setD((data as Dash) ?? null); });
    supabase.rpc("farm_status", { p_business: ctx.business_id }).then(({ data }) => { if (on) setFarm((data as Farm) ?? null); });
    supabase.rpc("inventory_summary", { p_business: ctx.business_id }).then(({ data }) => { if (on) setInv((data as Inv) ?? []); });
    return () => { on = false; };
  }, [ctx.business_id]);
  if (d === undefined || m === undefined) return <p className="muted">Chargement du tableau de bord…</p>;
  if (d === null) return null;

  const res = d.received.d30 - d.spent.d30, resPrev = d.received.p30 - d.spent.p30;
  const st = d.staff; const today = st.last_day === d.as_of;
  const month = MONTH(d.as_of);
  const watch: { level: "red" | "amber"; text: string; from?: string }[] = [
    ...(farm?.as_of && (farm.age_days ?? 0) >= 2 ? [{ level: "amber" as const, text: `Aucune fiche de production approuvée depuis le ${dayShort(fromFr(farm.as_of))} (${farm.age_days} jours) : les chiffres de production datent de ce jour-là.` }] : []),
    ...(farm?.alerts ?? []).filter((a) => a.level !== "ok").map((a) => ({ level: a.level as "red" | "amber", text: a.text, from: `Fiche du ${dayShort(fromFr(a.date))}` })),
    ...d.stock.filter((s) => s.low).map((s) => ({ level: (s.qty <= 0 || (s.days_left ?? 99) < 2 ? "red" : "amber") as "red" | "amber",
      text: `${s.name} : ${grp(s.qty)} ${s.unit}${s.days_left != null ? (s.days_left < 1 ? ", moins d’un jour" : `, environ ${s.days_left.toLocaleString("fr-FR")} jours`) : ""} (seuil ${grp(s.level ?? 0)})` })),
    ...d.owed.list.filter((o) => o.late > 0).map((o) => ({ level: "amber" as const, text: `${o.name} : ${grp(o.late)} FCFA impayés depuis plus de 30 jours` })),
  ].sort((a, b) => (a.level === b.level ? 0 : a.level === "red" ? -1 : 1));
  const draftsN = d.todo.drafts.reduce((t, x) => t + x.n, 0);

  return (<>
    <div className="kpis">
      <Kpi label="Trésorerie (FCFA)" value={m && m.accounts ? mill(m.total) : "—"} spark={m?.series.map((p) => p.v)}
        icon={m && m.delta7 ? <Arrow up={m.delta7 > 0} good={m.delta7 > 0} /> : undefined} sub={m && m.accounts ? <span>{(m.delta7 > 0 ? "+" : "") + mill(m.delta7)} sur 7 jours</span> : <span>Aucun compte</span>} />
      <Kpi label="Encaissé, 30 jours" value={mill(d.received.d30)} sub={<Delta now={d.received.d30} before={d.received.p30} />} spark={d.weeks.slice(0, -1).map((w) => w.received)} />
      <Kpi label="Dépensé, 30 jours" value={mill(d.spent.d30)} sub={<Delta now={d.spent.d30} before={d.spent.p30} goodWhenUp={false} />} spark={d.weeks.slice(0, -1).map((w) => w.spent)} />
      <Kpi label="Différence, 30 jours" value={(res > 0 ? "+" : "") + mill(res)} sub={<span>{signed(resPrev)} les 30 jours d&apos;avant</span>} spark={d.weeks.slice(0, -1).map((w) => w.received - w.spent)} />
      <Kpi label="Commandes, 30 jours" value={d.sales.d30 ? mill(d.sales.d30) : "—"} sub={d.sales.d30 ? <span>{d.sales.orders30} confirmée{d.sales.orders30 > 1 ? "s" : ""}</span> : <span>Aucune commande</span>} spark={d.sales.d30 ? d.weeks.slice(0, -1).map((w) => w.sales) : undefined} />
      <Kpi label="Clients qui doivent" value={mill(d.owed.total)} icon={d.owed.late > 0 ? <Warn /> : undefined}
        sub={d.owed.late > 0 ? <span>dont {mill(d.owed.late)} en retard</span> : <span>{d.owed.customers} client{d.owed.customers > 1 ? "s" : ""}</span>} />
      <Kpi label="Dû aux fournisseurs" value={mill(d.payable.total)} sub={<span>{d.payable.list.length} facture{d.payable.list.length > 1 ? "s" : ""}</span>} />
      <Kpi label={today ? "Présents aujourd'hui" : "Présents"} value={st.count ? `${st.present} / ${st.count}` : "—"} icon={st.absent.length ? <Warn /> : undefined}
        sub={!st.count ? <span>Aucun employé</span> : st.absent.length ? <span>Absent : {st.absent.slice(0, 3).join(", ")}{st.absent.length > 3 ? "…" : ""}</span> : <span>{today ? "Tout le monde est là" : `Relevé du ${st.last_day ? dayShort(st.last_day) : "—"}`}</span>} />
    </div>

    <div className="dgrid">
      {/* Row 1: money now (treasury by site) beside money over time and what needs attention */}
      <div className="span7 slabcell">{m && m.accounts ? <Slab d={m} onOpenMoney={() => onOpen("money")} />
        : <section className="slab"><h2 className="slab-h">Trésorerie disponible</h2><p style={{ fontSize: 20, fontWeight: 600, margin: "6px 0 10px" }}>{"Aucun compte d’argent pour l’instant"}</p>
          <button className="slab-btn" onClick={() => onOpen("money")}>Créer les comptes</button></section>}</div>
      <div className="stack span5">
        <Panel span={0} id="p-weeks" title="Encaissé et dépensé par semaine" unit="FCFA" open={() => onOpen("money")} openLabel="Argent">
          <WeekChart weeks={d.weeks} />
        </Panel>
        <Panel span={0} id="p-watch" title="À surveiller">
          {watch.length === 0 ? <Empty>Rien à signaler.</Empty> :
            <ul className="watch">{watch.slice(0, 7).map((w, i) => <li key={i}>{w.level === "red" ? <Crit /> : <Warn />}<span>{w.text}{w.from && <span className="muted"> {w.from}</span>}</span></li>)}</ul>}
        </Panel>
      </div>

      {/* Row 2: customers */}
      <Panel span={4} id="p-owed" title="Qui vous doit" unit={d.owed.total ? `${grp(d.owed.total)} FCFA` : undefined} open={() => onOpen("customers")} openLabel="Clients">
        {d.owed.list.length === 0 ? <Empty>Personne ne vous doit d’argent.</Empty> :
          <table className="dt"><thead><tr><th scope="col" style={{ width: "52%" }}>Client</th><th scope="col" style={{ width: "26%", textAlign: "right" }}>Reste</th><th scope="col" style={{ width: "22%", textAlign: "right" }}>Depuis</th></tr></thead>
            <tbody>{d.owed.list.slice(0, 8).map((o) => <tr key={o.name}><th scope="row">{o.name}<div className="muted">{o.invoices} facture{o.invoices > 1 ? "s" : ""}</div></th>
              <td className="nb" style={{ textAlign: "right", fontWeight: 700 }}>{grp(o.amount)}</td>
              <td className="nb" style={{ textAlign: "right" }}><span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>{o.late > 0 && <Warn />}{o.days} j</span></td></tr>)}</tbody></table>}
        {d.owed.list.length > 8 && <p className="muted more">Et {d.owed.list.length - 8} autre{d.owed.list.length - 8 > 1 ? "s" : ""} client{d.owed.list.length - 8 > 1 ? "s" : ""}.</p>}
      </Panel>
      <Panel span={4} id="p-cust" title="Meilleurs clients" unit="90 jours, FCFA" open={() => onOpen("sales")} openLabel="Ventes">
        {d.customers.length === 0 ? <Empty>Les commandes confirmées dans Ventes apparaîtront ici.</Empty> :
          <HBars rows={d.customers.slice(0, 8).map((c) => ({ label: c.name, value: c.amount, sub: `${c.orders} cde${c.orders > 1 ? "s" : ""}, dernière le ${dayShort(c.last)}` }))} />}
      </Panel>
      <div className="stack span4">
        <Panel span={0} id="p-prod" title="Ce qui se vend" unit="90 jours, FCFA" open={() => onOpen("sales")} openLabel="Ventes">
          {d.products.length === 0 ? <Empty>Les produits vendus apparaîtront ici.</Empty> :
            <HBars rows={d.products.slice(0, 6).map((p) => ({ label: p.label, value: p.amount, sub: `${grp(p.qty)} ${p.unit === "alvéole" ? "alv." : p.unit ?? ""}` }))} />}
        </Panel>
        <Panel span={0} id="p-pipe" title="Commandes et devis" open={() => onOpen("sales")} openLabel="Ventes">
          {d.pipeline.list.length === 0 ? <Empty>Aucun devis ni commande en cours.</Empty> : <>
            <div className="duo"><div><b className="nb">{d.pipeline.to_deliver}</b> à livrer<div className="muted nb">{grp(d.pipeline.to_deliver_total)} FCFA</div></div>
              <div><b className="nb">{d.pipeline.quotes}</b> devis en attente<div className="muted nb">{grp(d.pipeline.quotes_total)} FCFA</div></div></div>
            <div className="rows">{d.pipeline.list.slice(0, 3).map((p, i) => <div key={i} className="rowl"><span>{p.customer}<div className="muted">{p.status === "quote" ? `Devis ${p.number ?? ""}${p.valid_until ? `, valable jusqu’au ${dayShort(p.valid_until)}` : ""}` : `Commande ${p.number ?? ""}, à livrer`}</div></span><b className="nb">{grp(p.total)}</b></div>)}</div></>}
        </Panel>
      </div>

      {/* Row 3: production, stock, what the business owes */}
      <Panel span={5} id="p-eggs" title="Production des pondeuses" unit="30 jours">
        <h3 className="subh">Œufs ramassés par jour</h3>
        <EggsChart eggs={d.eggs} asOf={d.as_of} />
        <h3 className="subh">Morts par jour</h3>
        <DeathsChart eggs={d.eggs} asOf={d.as_of} />
        {(() => { const t = d.eggs.filter((e) => e.total != null) as { d: string; total: number }[]; if (!t.length) return null;
          const best = t.reduce((a, b) => (b.total > a.total ? b : a)); const avg = Math.round(t.reduce((s, e) => s + e.total, 0) / t.length);
          return <div className="eggstock prodfacts">
            <div><span className="muted">Moyenne par jour</span><b className="nb">{grp(avg)}</b><span className="muted">œufs</span></div>
            <div><span className="muted">Meilleur jour</span><b className="nb">{grp(best.total)}</b><span className="muted">le {dayShort(best.d)}</span></div>
            <div><span className="muted">Fiches reçues</span><b className="nb">{d.eggs.length} sur 30</b><span className="muted">derniers jours</span></div>
          </div>; })()}
      </Panel>
      <Panel span={4} id="p-stock" title="Stock" unit="œufs et magasin" open={() => onOpen("stock")} openLabel="Stock">
        {inv.some((x) => ["G", "M", "P"].includes(x.item) && x.on_hand != null) && <>
          <h3 className="subh">Œufs</h3>
          <table className="dt dt-tight"><thead><tr><th scope="col" style={{ width: "28%" }}>Taille</th><th scope="col" style={{ width: "24%", textAlign: "right" }}>En stock</th>
            <th scope="col" style={{ width: "24%", textAlign: "right" }} title="Payés et pas encore livrés">Réservés</th><th scope="col" style={{ width: "24%", textAlign: "right" }}>À vendre</th></tr></thead>
            <tbody>{(["G", "M", "P"] as const).map((z) => { const x = inv.find((y) => y.item === z); if (!x || x.on_hand == null) return null;
              return <tr key={z}><th scope="row">{z === "G" ? "Gros (G)" : z === "M" ? "Moyen (M)" : "Petit (P)"}</th>
                <td className="nb" style={{ textAlign: "right" }}>{grp(x.on_hand)}</td><td className="nb" style={{ textAlign: "right" }}>{grp(x.pending)}</td>
                <td className="nb" style={{ textAlign: "right", fontWeight: 700 }}>{grp(x.available ?? x.on_hand)}</td></tr>; })}</tbody></table>
          <h3 className="subh">Magasin</h3>
        </>}
        {d.stock.length === 0 ? <Empty>Ajoutez vos articles (matières premières, fournitures) dans Stock.</Empty> :
          <table className="dt dt-tight"><thead><tr><th scope="col" style={{ width: "36%" }}>Article</th><th scope="col" style={{ width: "22%" }}>Niveau</th>
            <th scope="col" style={{ width: "25%", textAlign: "right" }}>En stock</th><th scope="col" style={{ width: "17%", textAlign: "right" }}>Assez pour</th></tr></thead>
            <tbody>{d.stock.slice(0, 10).map((s) => { const full = Math.max(1, (s.level ?? 0) * 2.5); const w = Math.min(100, (s.qty / full) * 100);
              return <tr key={s.name}><th scope="row" className="ell">{s.name}</th>
                <td style={{ verticalAlign: "middle" }}><div className="meter" aria-hidden><span className={s.low ? "low" : ""} style={{ width: `${Math.max(2, w)}%` }} />{s.level != null && <i style={{ left: `${Math.min(100, ((s.level ?? 0) / full) * 100)}%` }} />}</div></td>
                <td className="nb" style={{ textAlign: "right" }}><span style={{ display: "inline-flex", gap: 4, alignItems: "center", fontWeight: 700 }}>{s.low && (s.qty <= 0 ? <Crit /> : <Warn />)}{grp(s.qty)}</span> <span className="muted">{s.unit}</span></td>
                <td className="nb" style={{ textAlign: "right" }}>{s.days_left == null ? <span className="muted">—</span> : s.days_left < 1 ? "< 1 j" : `${Math.floor(s.days_left)} j`}</td></tr>; })}</tbody></table>}
        {d.stock.length > 0 && <p className="muted more">Le trait marque le seuil de commande. « Assez pour » suit l’usage des 14 derniers jours.</p>}
      </Panel>
      <div className="stack span3">
        <Panel span={0} id="p-sup" title="À payer aux fournisseurs" open={() => onOpen("purchases")} openLabel="Achats">
          {d.payable.list.length === 0 ? <Empty>Aucune facture fournisseur en attente.</Empty> :
            <div className="rows">{d.payable.list.slice(0, 5).map((p, i) => <div key={i} className="rowl"><span>{p.name}<div className="muted">{p.number}, reçue il y a {p.days} j</div></span><b className="nb">{grp(p.amount)}</b></div>)}</div>}
        </Panel>
        <Panel span={0} id="p-pay" title={`Paie de ${month}`} open={() => onOpen("staff")} openLabel="Personnel">
          {!st.count ? <Empty>Aucun employé enregistré.</Empty> : <div className="facts">
            <div><span>Salaires du mois</span><b className="nb">{grp(st.payroll)}</b></div>
            <div><span>Avances déjà données</span><b className="nb">{grp(st.advances_month)}</b></div>
            <div><span>Fiches de paie payées</span><b className="nb">{st.slips_paid} sur {st.count}</b></div>
            {st.last_paid && <div><span>Dernière paie ({MONTH(st.last_paid.month)})</span><b className="nb">{grp(st.last_paid.net)}</b></div>}
            {st.advances_open > 0 && <p className="muted" style={{ margin: "6px 0 0" }}>Les avances non retenues ({grp(st.advances_open)} FCFA) seront déduites de la prochaine paie.</p>}
          </div>}
        </Panel>
      </div>

      {/* Row 4: staff, where the money goes, to-do */}
      <Panel span={6} id="p-att" title="Présences" unit="14 derniers jours" open={() => onOpen("staff")} openLabel="Personnel">
        {st.rows.length === 0 ? <Empty>Ajoutez vos employés dans Personnel : les feuilles de présence approuvées rempliront ce tableau.</Empty> : <>
          <div className="legend"><span><i className="att-p" />Présent</span><span><i className="att-a" />Absent</span><span><i className="att-l" />Congé</span><span><i className="att-n" />Pas de relevé</span></div>
          <table className="att"><thead><tr><th scope="col" className="att-name">Employé</th>{st.days.map((x) => { const dd = asDate(x);
              return <th scope="col" key={x} className={dd.getDay() === 0 ? "sun" : ""}><span className="sr">{dayShort(x)}</span><span aria-hidden>{dd.toLocaleDateString("fr-FR", { weekday: "narrow" })}<br />{dd.getDate()}</span></th>; })}
              <th scope="col" style={{ textAlign: "right" }}>Jours</th></tr></thead>
            <tbody>{st.rows.map((r) => <tr key={r.name}><th scope="row" className="att-name">{r.name}<span className="muted"> {r.role}</span></th>
              {r.days.map((s, i) => <td key={i}><span className={`cell ${s ? ST[s].cls : "att-n"}`} title={`${r.name}, ${dayShort(st.days[i])} : ${s ? ST[s].label : "pas de relevé"}`}><span className="sr">{s ? ST[s].label : "pas de relevé"}</span></span></td>)}
              <td className="nb" style={{ textAlign: "right" }}>{r.present}/{r.days.filter(Boolean).length}</td></tr>)}</tbody></table></>}
      </Panel>
      <Panel span={3} id="p-spend" title="Où part l’argent" unit="30 jours, FCFA" open={() => onOpen("money")} openLabel="Argent">
        {(() => { const cats = d.spend_cats ?? []; if (!cats.length) return <Empty>Aucune dépense sur les 30 derniers jours.</Empty>;
          const rows = cats.length > 6 ? [...cats.slice(0, 5), { category: `${cats.length - 5} autres catégories`, amount: cats.slice(5).reduce((t, c) => t + c.amount, 0), n: cats.slice(5).reduce((t, c) => t + c.n, 0) }] : cats;
          return <HBars color="var(--c2)" rows={rows.map((c) => ({ label: c.category, value: c.amount, sub: `${c.n} fois` }))} />; })()}
        {m && m.spending.length > 0 && <>
          <h3 className="subh">Dernières dépenses</h3>
          <div className="rows">{m.spending.slice(0, 4).map((s) => <div key={s.id} className="rowl"><span>{spendLabel(s)}<div className="muted">{dayShort(s.date)}{s.site ? `, ${s.site}` : ""}</div></span><b className="nb">{"−"}{grp(s.amount)}</b></div>)}</div></>}
      </Panel>
      <Panel span={3} id="p-todo" title="À faire">
        <div className="rows">
          <div className="rowl"><span>Rapports à vérifier{d.todo.drafts.length > 0 && <div className="muted">{d.todo.drafts.slice(0, 3).map((x) => `${x.label} (${x.n})`).join(", ")}</div>}</span>
            <button className="lnk" onClick={() => onOpen("drafts")}>{draftsN ? `${draftsN} à voir` : "Rien"}</button></div>
          {d.todo.tasks.slice(0, 4).map((t, i) => { const late = t.due != null && t.due < d.as_of;
            return <div key={"t" + i} className="rowl"><span style={{ display: "flex", gap: 6 }}>{late && <Warn />}<span>{t.title}<div className="muted">{t.who ? `${t.who}, ` : ""}{t.due ? (t.due === d.as_of ? "aujourd’hui" : `${late ? "prévu le" : "pour le"} ${dayShort(t.due)}`) : "sans date"}</div></span></span></div>; })}
          {d.todo.followups.slice(0, 3).map((f, i) => <div key={"f" + i} className="rowl"><span>Relance : {f.party}<div className="muted">{f.title}, {f.due === d.as_of ? "aujourd’hui" : dayShort(f.due)}</div></span></div>)}
          {d.todo.chats_waiting > 0 && <div className="rowl"><span>{d.todo.chats_waiting} client{d.todo.chats_waiting > 1 ? "s attendent" : " attend"} une réponse dans le chat</span></div>}
        </div>
      </Panel>
    </div>
  </>);
}
