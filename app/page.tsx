"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase, type Channel, type Message } from "@/lib/supabase";
import { flushQueue, waitingCount, wipeQueue } from "@/lib/queue";
import { useBack } from "@/lib/back";
import { disablePush, keepPush } from "@/lib/push";
import { flushActions, readActions, readConflicts, wipeLocalCopy, type Conflict } from "@/lib/offline";
import ConflictDrafts from "@/components/ConflictDrafts";
import WorkerHome, { sendPhoto } from "@/components/WorkerHome";
import SiteCash from "@/components/SiteCash";
import GlobalSearch, { type Jump } from "@/components/GlobalSearch";
import Reports from "@/components/Reports";
import Approvers from "@/components/Approvers";
import MoneyViewers from "@/components/MoneyViewers";
import { MAINTAIN, MONEY } from "@/components/useCan";
import Compliance from "@/components/Compliance";
import Notifications from "@/components/Notifications";
import Business from "@/components/Business";
import OwnerMoney, { useWidth } from "@/components/OwnerMoney";
import OwnerDashboard, { type OpenTo } from "@/components/OwnerDashboard";
import Catalogue from "@/components/Catalogue";
import Stock from "@/components/Stock";
import Purchases from "@/components/Purchases";
import Money from "@/components/Money";
import Sales from "@/components/Sales";
import Staff from "@/components/Staff";
import Customers from "@/components/Customers";
import Discussions from "@/components/Discussions";
import Invoices from "@/components/Invoices";
import Chats from "@/components/Chats";
import Icon from "@/components/Icon";
import Avatar from "@/components/Avatar";
import { toAvatar } from "@/lib/image";

type Tab = "home" | "messages" | "drafts" | "documents" | "business" | "settings";
type Ctx = { business_id: string; business: string; person_id: string; name: string; others?: { business_id: string; business: string }[] };

export default function Home() {
  // iPhone: the keyboard moves the page and it can stay shifted afterwards. Size the app to the visible area and keep the page at the top.
  useEffect(() => {
    const vv = window.visualViewport;
    const fit = () => { document.documentElement.style.setProperty("--app-h", (vv?.height ?? window.innerHeight) + "px"); if (window.scrollY !== 0) window.scrollTo(0, 0); };
    fit(); vv?.addEventListener("resize", fit); vv?.addEventListener("scroll", fit); window.addEventListener("orientationchange", fit); window.addEventListener("focusout", () => setTimeout(fit, 100));
    return () => { vv?.removeEventListener("resize", fit); vv?.removeEventListener("scroll", fit); window.removeEventListener("orientationchange", fit); };
  }, []);
  useEffect(() => { if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {}); }, []);
  const [ctx, setCtx] = useState<Ctx | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>("home"); const [bizStart, setBizStart] = useState<View | null>(null);
  const [online, setOnline] = useState(true);
  const [pendingN, setPendingN] = useState(0); const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [full, setFull] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [searching, setSearching] = useState(false); const [jump, setJump] = useState<Jump | null>(null); const [jumpN, setJumpN] = useState(0);
  const [worker, setWorker] = useState<boolean | null>(null); const [keeper, setKeeper] = useState(false); const [job, setJob] = useState<"" | "check" | "cash" | "stock">(""); const [home, setHome] = useState(true); const [money, setMoney] = useState(false); const [sample, setSample] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: s } = await supabase.auth.getSession();
      if (!s.session) return setCtx(null);
      const { data: ms } = await supabase.from("member").select("business_id, person_id").eq("auth_user_id", s.session.user.id);
      if (!ms?.length) return setCtx(null);
      const { data: bs } = await supabase.from("business").select("id, name").in("id", ms.map((x) => x.business_id));
      const names = new Map((bs ?? []).map((x) => [x.id, x.name]));
      let saved = ""; try { saved = localStorage.getItem("bos.business") ?? ""; } catch {}
      const m = ms.find((x) => x.business_id === saved) ?? ms[0];
      const { data: p } = await supabase.from("person").select("display_name").eq("id", m.person_id).single();
      setCtx({ business_id: m.business_id, person_id: m.person_id, business: names.get(m.business_id) ?? "", name: p?.display_name ?? "",
        others: ms.map((x) => ({ business_id: x.business_id, business: names.get(x.business_id) ?? "" })) });
      const { data: me } = await supabase.from("member").select("id").eq("business_id", m.business_id).eq("person_id", m.person_id).limit(1);
      if (me?.length) {
        const { data: g } = await supabase.from("role_grant").select("id").eq("member_id", me[0].id).eq("permission", "appoint").is("revoked_at", null).limit(1);
        setIsAdmin(!!g?.length);
        const { data: mg } = await supabase.from("role_grant").select("permission,scope_unit_id,scope_record_type_id").eq("member_id", me[0].id).in("permission", MAINTAIN).is("revoked_at", null);
        setMoney(!!mg?.some((x) => MONEY.includes(x.permission) && !x.scope_unit_id));
        // Papers of some kinds, one site's money: a job, not the whole business. They get the simple page (P-045).
        setKeeper(!!mg?.length && mg.every((x) => x.scope_unit_id || x.scope_record_type_id));
        let preview = false; try { preview = new URLSearchParams(location.search).get("vue") === "employe"; } catch {}
        setWorker(preview || !mg?.length);
        setSample(preview && /d[ée]mo/i.test(names.get(m.business_id) ?? ""));
      } else setWorker(true);
    })();
  }, []);

  useEffect(() => {
    const count = () => { setPendingN(waitingCount() + readActions().length); setConflicts(readConflicts()); };
    const sync = async () => { await flushQueue(); await flushActions(); count(); };
    const up = async () => { setOnline(true); await sync(); };
    const down = () => setOnline(false);
    setOnline(navigator.onLine); count(); if (navigator.onLine) sync();
    window.addEventListener("online", up); window.addEventListener("offline", down); window.addEventListener("bos-offline-change", count);
    // Phones do not always say that the network is back: look often while something waits, and when the screen wakes up.
    const look = () => { if (navigator.onLine && document.visibilityState === "visible" && (waitingCount() || readActions().length)) sync(); };
    const t = setInterval(look, 8000); document.addEventListener("visibilitychange", look);
    return () => { document.removeEventListener("visibilitychange", look); window.removeEventListener("online", up); window.removeEventListener("offline", down); window.removeEventListener("bos-offline-change", count); clearInterval(t); };
  }, []);

  useEffect(() => { if (ctx) keepPush(ctx.business_id); }, [ctx]);
  // A notification was touched: straight to the conversation, for the owner and for an employee.
  const [told, setTold] = useState<{ channel: string; message: string } | undefined>(undefined);
  useEffect(() => {
    if (!ctx || worker === null) return;
    const show = (c: string | null) => { if (!c) return; setHome(false); setJob(""); setSearching(false); setJump(null); setTab("messages"); setTold({ channel: c, message: "" }); };
    const c = new URLSearchParams(location.search).get("c"); if (c) { history.replaceState(null, "", "/"); show(c); }
    const got = (e: MessageEvent) => { if (e.data && "open" in e.data) show(e.data.open); };
    navigator.serviceWorker?.addEventListener("message", got); return () => navigator.serviceWorker?.removeEventListener("message", got);
  }, [ctx, worker]);

  useEffect(() => { if (told && (home && (worker || keeper) || tab !== "messages")) setTold(undefined); }, [told, home, tab, worker, keeper]);

  // An employee's Back button goes to the home page first.
  useBack(!!(worker || keeper) && !home, () => { setHome(true); setFull(false); setJob(""); });

  if (ctx === undefined) return <div className="shell"><div className="body muted">Chargement…</div></div>;
  if (ctx === null) return (
    <div className="shell"><div className="top">Business OS</div>
      <div className="body"><div className="card"><h3>Accès sur invitation</h3>
        <p className="muted">Ouvrez le lien d'invitation que le propriétaire vous a envoyé sur WhatsApp.</p></div></div></div>);

  // Owners and directors land on Accueil, the dashboard (P-037). Employees keep their own home (WorkerHome).
  const TABS: { t: Tab; label: string; icon: "home" | "chat" | "clipboard" | "doc" | "briefcase" }[] = [
    { t: "home", label: "Accueil", icon: "home" }, { t: "messages", label: "Messages", icon: "chat" }, { t: "drafts", label: "À vérifier", icon: "clipboard" },
    ...(money ? [{ t: "documents" as const, label: "Factures", icon: "doc" as const }] : []), { t: "business", label: "Entreprise", icon: "briefcase" }];
  if (worker === null) return <div className="shell"><div className="body muted">Chargement…</div></div>;
  if (worker || keeper) {
    const goHome = () => { setHome(true); setFull(false); setJob(""); };
    const open = (j: "check" | "cash" | "stock") => { setJob(j); setHome(false); };
    const back = <button className="big" style={{ margin: "8px 12px 0", width: "calc(100% - 24px)", boxSizing: "border-box", minHeight: 52, fontSize: 18, display: "flex", alignItems: "center", gap: 8 }} onClick={goHome}><Icon name="back" size={24} />Accueil</button>;
    return (<div className="shell"><div className="main">
      {!online && <div className="offline">Pas de réseau · vos envois partiront tout seuls dès que le réseau revient{pendingN ? ` (${pendingN} en attente)` : ""}</div>}
      {online && pendingN > 0 && <div className="offline">Envoi en cours… ({pendingN})</div>}
      {home && <div style={{ padding: "8px 12px 0" }}><ConflictDrafts /></div>}
      {home ? <WorkerHome sample={sample} ctx={ctx} keeper={keeper && !worker ? { onCheck: () => open("check"), onCash: () => open("cash"), onStock: () => open("stock") } : undefined} online={online} onMessages={() => { setHome(false); setTab("messages"); }} onSettings={() => { setHome(false); setTab("settings"); }} /> : <>
        {!(job === "check" && full) && back}
        {job === "check" ? <Reports ctx={ctx} onFull={setFull} simple onHome={goHome} />
          : job === "cash" ? <SiteCash ctx={ctx} onPhoto={(f) => sendPhoto(ctx, f)} />
          : job === "stock" ? <Stock ctx={ctx} /> : null}
        {!job && tab === "messages" && <MessagesArea ctx={ctx} online={online} isAdmin={isAdmin} onQueue={() => setPendingN(waitingCount())} onFull={setFull} full={full} gear={null} jump={told} simple />}
        {!job && tab === "settings" && <Settings ctx={ctx} />}
</>}
    </div></div>);
  }
  const hideBar = (tab === "messages" || tab === "drafts") && full;
  const gear = <><button aria-label="Rechercher" onClick={() => setSearching(true)} style={{ border: 0, background: "none", minWidth: 44, minHeight: 44, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text)" }}><Icon name="search" size={24} /></button>
    <button className="iconbtn" aria-label="Réglages" onClick={() => setTab("settings")}><Icon name="sliders" size={22} /></button></>;
  // From the dashboard to the screen that holds the detail (P-038).
  const openTo = (to: OpenTo) => { setJump(null); setFull(false);
    if (to === "drafts" || to === "documents") { setTab(to); return; }
    setBizStart(to); setJumpN((n) => n + 1); setTab("business"); };
  const today = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const doJump = (j: Jump) => { setSearching(false); setJump(j); setJumpN((n) => n + 1); setFull(false);
    setTab(j.to === "invoice" ? "documents" : j.to === "message" ? "messages" : "business"); };
  return (
    <div className="shell">
      <div className="main">
      {tab !== "messages" && !(tab === "drafts" && full) && <div className="top"><span>{tab === "settings" ? "Réglages" : ctx.business}</span><span style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="muted" style={{ fontSize: 14, fontWeight: 400 }}>{ctx.name}</span>{tab !== "settings" && gear}</span></div>}
      {!online && <div className="offline">Hors ligne · tout ce que vous faites partira dès le retour du réseau{pendingN ? ` (${pendingN} en attente)` : ""}</div>}
      {online && pendingN > 0 && <div className="offline">Envoi en cours… ({pendingN} en attente)</div>}
      {conflicts.length > 0 && <div className="card" style={{ margin: "8px 12px", borderLeft: "4px solid var(--pending)" }}>
        <b>Une action faite hors ligne n'a pas pu être appliquée</b>
        {conflicts.map((c) => <div key={c.id} className="muted" style={{ fontSize: 13 }}>{c.name} · {new Date(c.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} : {c.reason}. </div>)}
        <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>Détails et choix (refaire ou abandonner) dans l'onglet À vérifier.</div></div>}
      {tab === "messages" && <MessagesArea ctx={ctx} online={online} isAdmin={isAdmin} onQueue={() => setPendingN(waitingCount())} onFull={setFull} full={full} gear={gear} jump={jump?.to === "message" ? jump : told} />}
      {tab === "drafts" && <Reports ctx={ctx} onFull={setFull} />}
      {tab === "documents" && <Invoices key={"i" + jumpN} ctx={ctx} openId={jump?.to === "invoice" ? jump.id : undefined} />}
      {tab === "business" && <BusinessArea key={"b" + jumpN} money={money} ctx={ctx} jump={jump} start={bizStart} />}
      {searching && <GlobalSearch businessId={ctx.business_id} onClose={() => setSearching(false)} onJump={doJump} />}
      {tab === "home" && <OwnerHome money={money} ctx={ctx} title={today.charAt(0).toUpperCase() + today.slice(1)} onOpen={openTo} />}
      {tab === "settings" && <Settings ctx={ctx} />}
      </div>
      <div className={"tabs" + (hideBar ? " narrow-hide" : "")}>
        <div className="brand">{ctx.business}</div>
        {TABS.map(({ t, label, icon }) => (
          <button key={t} className={tab === t ? "on" : ""} onClick={() => { setTab(t); setJump(null); setBizStart(null); }}><Icon name={icon} size={22} />{label}</button>))}
        <div className="grow" />
        <button className={tab === "settings" ? "on" : ""} onClick={() => setTab("settings")}><Icon name="sliders" size={22} />Réglages</button>
      </div>
    </div>
  );
}

type View = "customers" | "directory" | "sales" | "stock" | "purchases" | "money" | "staff";

// Accueil: on a computer wide enough, the full dashboard (P-038); otherwise the short version (P-037).
function OwnerHome({ ctx, money, title, onOpen }: { ctx: Ctx; money: boolean; title: string; onOpen: (to: OpenTo) => void }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const wide = W >= 1000 && money; // without the money right: the farm's figures only
  return (<div ref={ref} className={"body" + (wide ? " dash" : "")}>
    <h1 className="dash-day">{title}</h1>
    {W === 0 ? null : wide ? <>
      <OwnerDashboard ctx={ctx} onOpen={onOpen} />
      <h2 className="dash-sec">Fiches de production, livraisons et paiements</h2>
      <div className="legacy"><Business ctx={ctx} embedded wide /></div>
    </> : <>
      {money && <OwnerMoney ctx={ctx} onOpenMoney={() => onOpen("money")} />}
      <Business ctx={ctx} embedded />
    </>}
  </div>);
}

function BusinessArea({ ctx, money, jump, start }: { ctx: Ctx; money: boolean; jump?: Jump | null; start?: View | null }) {
  const [v, setV] = useState<View>(start ?? (jump?.to === "order" ? "sales" : jump?.to === "supplier" ? "directory" : "customers"));
  // Coming from the dashboard lands on Argent, far right in the row: bring that button into view.
  const on = useRef<HTMLButtonElement>(null);
  useEffect(() => { on.current?.scrollIntoView({ inline: "center", block: "nearest" }); }, []);
  return (<>
    <div className="subnav" style={{ display: "flex", gap: 6, padding: "8px 12px 0", overflowX: "auto" }}>
      {([["customers", "Clients"], ["directory", "Fournisseurs et produits"], ["sales", "Ventes"], ["stock", "Stock"], ["purchases", "Achats"], ["money", "Argent"], ["staff", "Personnel"]] as const).filter(([k]) => money || ["customers", "directory", "stock"].includes(k)).map(([k, t]) => <button key={k} ref={v === k ? on : undefined} className={v === k ? "primary" : ""} style={{ flex: "1 0 auto", minHeight: 38, padding: "0 12px" }} onClick={() => setV(k)}>{t}</button>)}
    </div>
    {v === "customers" ? <Customers ctx={ctx} openId={jump?.to === "customer" ? jump.id : undefined} /> : v === "directory" ? <Catalogue ctx={ctx} /> : v === "sales" ? <Sales ctx={ctx} openId={jump?.to === "order" ? jump.id : undefined} /> : v === "stock" ? <Stock ctx={ctx} /> : v === "purchases" ? <Purchases ctx={ctx} /> : v === "money" ? <Money ctx={ctx} /> : <Staff ctx={ctx} />}
  </>);
}

function MessagesArea({ ctx, online, isAdmin, onQueue, onFull, full, gear, jump, simple }: { ctx: Ctx; online: boolean; isAdmin: boolean; onQueue: () => void; onFull: (v: boolean) => void; full: boolean; gear: React.ReactNode; jump?: { channel: string; message: string }; simple?: boolean }) {
  const [v, setV] = useState<"team" | "customers">("team");
  return (<>
    {!full && !simple && <div style={{ display: "flex", gap: 6, padding: "8px 12px 0", alignItems: "center" }}>
      <button className={v === "team" ? "primary" : ""} style={{ flex: 1, minHeight: 38 }} onClick={() => setV("team")}>Équipe</button>
      <button className={v === "customers" ? "primary" : ""} style={{ flex: 1, minHeight: 38 }} onClick={() => setV("customers")}>Clients</button>
      {gear}
    </div>}
    {v === "team" || full || simple ? <Chats simple={simple} ctx={ctx} online={online} isAdmin={isAdmin} onQueue={onQueue} onFull={onFull} jump={jump} /> : <Discussions ctx={ctx} />}
  </>);
}

function Settings({ ctx }: { ctx: Ctx }) {
  const [name, setName] = useState(""); const [link, setLink] = useState(""); const [err, setErr] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [me, setMe] = useState<{ avatar: string | null }>({ avatar: null });
  const [channels, setChannels] = useState<Channel[]>([]);
  const [team, setTeam] = useState<{ member_id: string; name: string; avatar: string | null; chans: Set<string> }[]>([]);
  const [saved, setSaved] = useState("");
  const [theme, setTheme] = useState("light");
  useEffect(() => { try { setTheme(localStorage.getItem("bos.theme") ?? "light"); } catch {} }, []);

  const loadTeam = useCallback(async () => {
    const [{ data: ms }, { data: ps }, { data: cm }, { data: cs }, { data: me2 }] = await Promise.all([
      supabase.from("member").select("id, person_id, active").eq("business_id", ctx.business_id),
      supabase.from("person").select("id, display_name, avatar"),
      supabase.from("channel_member").select("channel_id, member_id").eq("business_id", ctx.business_id),
      supabase.from("channel").select("*").eq("business_id", ctx.business_id).order("name"),
      supabase.from("member").select("id").eq("business_id", ctx.business_id).eq("person_id", ctx.person_id).limit(1),
    ]);
    setChannels(cs ?? []);
    const pm = new Map((ps ?? []).map((p) => [p.id, p]));
    setMe({ avatar: pm.get(ctx.person_id)?.avatar ?? null });
    const myMember = me2?.[0]?.id;
    if (myMember) {
      const { data: g } = await supabase.from("role_grant").select("id").eq("member_id", myMember).eq("permission", "appoint").is("revoked_at", null).limit(1);
      setIsAdmin(!!g?.length);
    }
    setTeam((ms ?? []).filter((m) => m.active).map((m) => ({
      member_id: m.id, name: pm.get(m.person_id)?.display_name ?? "?", avatar: pm.get(m.person_id)?.avatar ?? null,
      chans: new Set((cm ?? []).filter((c) => c.member_id === m.id).map((c) => c.channel_id)),
    })));
  }, [ctx.person_id, ctx.business_id]);
  useEffect(() => { loadTeam(); }, [loadTeam]);

  async function invite() {
    setErr(""); setLink("");
    const { data, error } = await supabase.rpc("create_invite", { p_business: ctx.business_id, p_name: name });
    if (error) return setErr("Vous n'avez pas le droit d'inviter.");
    setLink(`${location.origin}/join/${data}`); setName(""); loadTeam();
  }
  async function toggle(member_id: string, chan: string, on: boolean) {
    const row = team.find((t) => t.member_id === member_id)!;
    const next = new Set(row.chans); if (on) next.add(chan); else next.delete(chan);
    setTeam((tm) => tm.map((t) => (t.member_id === member_id ? { ...t, chans: next } : t)));
    const { error } = await supabase.rpc("set_channel_access", { p_member: member_id, p_channels: [...next] });
    setSaved(error ? "Échec de l'enregistrement" : "Enregistré"); if (error) loadTeam();
  }
  async function pickPhoto(f: File | undefined) {
    if (!f) return;
    const data = await toAvatar(f);
    const { error } = await supabase.rpc("set_my_avatar", { p_business: ctx.business_id, p_avatar: data });
    if (!error) setMe({ avatar: data });
  }

  return (<div className="body">
    <div className="card" style={{ display: "flex", gap: 14, alignItems: "center" }}>
      <Avatar name={ctx.name} src={me.avatar} size={64} />
      <div style={{ flex: 1 }}>
        <b>{ctx.name}</b>
        <div><label className="muted" style={{ textDecoration: "underline", cursor: "pointer" }}>
          Changer ma photo<input type="file" accept="image/*" hidden onChange={(e) => pickPhoto(e.target.files?.[0])} />
        </label></div>
      </div>
    </div>
    <Notifications businessId={ctx.business_id} />
    <div className="card"><h3>Apparence</h3>
      <p className="muted">Clair par défaut. Le mode sombre repose les yeux le soir.</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {([["light", "Clair"], ["dark", "Sombre"], ["system", "Comme le téléphone"]] as const).map(([k, l]) => <button key={k} className={theme === k ? "primary" : ""}
          onClick={() => { try { localStorage.setItem("bos.theme", k); } catch {} setTheme(k); document.documentElement.dataset.theme = k === "system" ? (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light") : k; }}>{l}</button>)}
      </div></div>
    {(ctx.others?.length ?? 0) > 1 && <div className="card"><h3>Entreprise</h3>
      <p className="muted">Passez de votre entreprise réelle à la démonstration.</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {ctx.others!.map((o) => <button key={o.business_id} className={o.business_id === ctx.business_id ? "primary" : ""} disabled={o.business_id === ctx.business_id}
          onClick={() => { try { localStorage.setItem("bos.business", o.business_id); } catch {} location.reload(); }}>{o.business}</button>)}
      </div></div>}
    {isAdmin && (<>
      <div className="card"><h3>Équipe et accès</h3>
        <p className="muted">Cochez les groupes que chaque personne peut voir et où elle peut écrire. {saved && <b>{saved}</b>}</p>
        {team.map((t) => (
          <div key={t.member_id} style={{ padding: "10px 0", borderTop: "1px solid var(--line)" }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}><Avatar name={t.name} src={t.avatar} size={36} /><b>{t.name}</b></div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
              {channels.filter((c) => !c.name.startsWith("direct:")).map((c) => (
                <label key={c.id} className={"chips"} style={{ display: "inline-flex", gap: 6, alignItems: "center", minHeight: 40 }}>
                  <input type="checkbox" style={{ width: 22, minHeight: 22 }} checked={t.chans.has(c.id)} onChange={(e) => toggle(t.member_id, c.id, e.target.checked)} />{c.name}
                </label>))}
            </div>
          </div>))}
      </div>
      <Approvers businessId={ctx.business_id} />
      <MoneyViewers businessId={ctx.business_id} />
      <Compliance businessId={ctx.business_id} />
      <div className="card"><h3>Inviter quelqu'un</h3>
        <p><input placeholder="Nom de la personne" value={name} onChange={(e) => setName(e.target.value)} /></p>
        <button className="primary big" disabled={!name.trim()} onClick={invite}>Créer le lien</button>
        {err && <p style={{ color: "var(--error)" }}>{err}</p>}
        {link && <p className="muted" style={{ wordBreak: "break-all" }}>Envoyez ce lien par WhatsApp (valable 7 jours, une seule fois). La personne ne verra aucun groupe tant que vous ne les avez pas cochés ci-dessus :<br /><b>{link}</b></p>}
      </div>
    </>)}
    <button className="big" onClick={async () => { const n = waitingCount(); if (n && !window.confirm(`${n} envoi${n > 1 ? "s ne sont" : " n'est"} pas encore parti${n > 1 ? "s" : ""} et ser${n > 1 ? "ont perdus" : "a perdu"}. Se déconnecter quand même ?`)) return; await disablePush().catch(() => {}); await supabase.auth.signOut(); await wipeLocalCopy(); await wipeQueue(); location.reload(); }}>Se déconnecter</button>
  </div>);
}
