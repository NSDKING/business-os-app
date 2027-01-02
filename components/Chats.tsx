"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { peek, stash } from "@/lib/offline";
import { useBack } from "@/lib/back";
import Avatar from "./Avatar";
import Icon from "./Icon";
import Convo from "./Convo";
import { Collection, TaskList, MessageSearch, type Tag } from "./MessageTools";

export type Ctx = { business_id: string; business: string; person_id: string; name: string };
export type Item = {
  channel_id: string; kind: "group" | "direct"; name: string; other_person: string | null; other_name: string | null;
  other_avatar: string | null; last_kind: string | null; last_text: string | null; last_at: string | null;
  last_sender: string | null; unread: number; mentioned?: boolean; unit_name?: string | null; last_tags?: string[] | null;
};
export type Person = { name: string; avatar: string | null };
type Screen = { s: "list" } | { s: "new" } | { s: "convo"; id: string; focus?: string; unread?: number } | { s: "info"; id: string };

const chipStyle = (on: boolean) => ({ flex: "none" as const, padding: "10px 18px", borderRadius: 22, border: 0, background: on ? "var(--soft)" : "var(--surface2)", color: on ? "var(--primary)" : "var(--text)", fontSize: 16, fontWeight: on ? 600 : 400, cursor: "pointer", minHeight: 0 });
const iconFor = (i: Item): Parameters<typeof Icon>[0]["name"] => i.kind === "direct" ? "user" : /charg|livr|supplier|fournis/i.test(i.name) ? "truck" : i.unit_name === "Administration" ? "briefcase" : i.unit_name === "Ponte" ? "egg" : i.unit_name === "Site Mankoulang" ? "home" : "group";
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div style={{ padding: "6px 16px 12px", position: "relative" }}>
      <span aria-hidden style={{ position: "absolute", left: 32, top: 21, color: "var(--muted)", display: "flex" }}><Icon name="search" size={20} /></span>
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        style={{ paddingLeft: 46, borderRadius: 26, background: "var(--surface2)", border: 0, minHeight: 50, fontSize: 17 }} />
    </div>);
}
export const title = (i: Item) => (i.kind === "direct" ? i.other_name ?? "?" : i.name);
function when(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso), n = new Date();
  if (d.toDateString() === n.toDateString()) return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const y = new Date(n.getTime() - 86400000);
  if (d.toDateString() === y.toDateString()) return "Hier";
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
}
function preview(i: Item) {
  if (!i.last_at) return "Aucun message";
  let draft = ""; try { draft = localStorage.getItem("bos.draft." + i.channel_id) ?? ""; } catch {}
  if (draft && !i.unread) return <><b style={{ color: "var(--error)", fontWeight: 600 }}>Brouillon :</b> {draft}</>;
  if (i.last_kind === "deleted") return <i>Message supprimé</i>;
  const body = i.last_kind === "document" ? <><Icon name="doc" size={15} /> {i.last_text || "Document"}</> : i.last_kind === "image" ? <><Icon name="camera" size={15} /> {i.last_text || "Photo"}</> : i.last_kind === "audio" ? <><Icon name="mic" size={15} /> Message vocal</> : i.last_text ?? "";
  return i.kind === "group" && i.last_sender ? <>{i.last_sender.split(" ")[0]} : {body}</> : <>{body}</>;
}

export default function Chats({ ctx, online, isAdmin, onQueue, onFull, jump, simple }: {
  simple?: boolean; ctx: Ctx; online: boolean; isAdmin: boolean; onQueue: () => void; onFull: (full: boolean) => void; jump?: { channel: string; message: string };
}) {
  const [screen, setScreen] = useState<Screen>({ s: "list" });
  const [items, setItems] = useState<Item[]>([]);
  const [people, setPeople] = useState<Record<string, Person>>({});
  const [members, setMembers] = useState<{ member_id: string; person_id: string }[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [q, setQ] = useState("");
  const [unit, setUnit] = useState<string>("");
  const [tab, setTab] = useState<"all" | "unread" | "groups" | "tagged" | "saved" | "tasks" | "search">("all");
  const [searchErr, setSearchErr] = useState("");

  const loadList = useCallback(async () => {
    const { data } = await supabase.rpc("chat_list", { p_business: ctx.business_id });
    setLoaded(true); if (!data) return; // a failed request must not empty the screen
    setItems(data as Item[]); stash("chats/" + ctx.business_id, data);
    // This phone now has the latest messages: tell the senders ("distribué"). The request only runs when we wait for it.
    supabase.rpc("mark_delivered", { p_business: ctx.business_id }).then(() => {});
  }, [ctx.business_id]);
  // Ten messages arriving together ask for the list once, and not at all behind an open conversation on a phone.
  const hidden = useRef(false); const soon = useRef<number | undefined>(undefined);
  const refresh = useCallback(() => { window.clearTimeout(soon.current); soon.current = window.setTimeout(() => {
    if (document.visibilityState !== "visible") return;
    if (hidden.current) supabase.rpc("mark_delivered", { p_business: ctx.business_id }).then(() => {}); else loadList();
  }, 600); }, [loadList, ctx.business_id]);

  useEffect(() => { supabase.from("tag").select("id,name,color").eq("business_id", ctx.business_id).order("name").then(({ data }) => setAllTags((data as Tag[]) ?? [])); }, [ctx.business_id]);
  useEffect(() => {
    peek<Item[]>("chats/" + ctx.business_id).then((l) => { if (l) setItems((x) => (x.length ? x : l)); });
    loadList();
    supabase.from("person").select("id, display_name, avatar").then(({ data }) => {
      const m: Record<string, Person> = {};
      for (const p of data ?? []) m[p.id] = { name: p.display_name, avatar: p.avatar };
      setPeople(m);
    });
    supabase.from("member").select("id, person_id, active").eq("business_id", ctx.business_id).then(({ data }) =>
      setMembers((data ?? []).filter((m) => m.active).map((m) => ({ member_id: m.id, person_id: m.person_id }))));
    const sub = supabase.channel("list")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "message" }, () => refresh())
      .subscribe();
    const wake = () => refresh();
    document.addEventListener("visibilitychange", wake); window.addEventListener("online", wake); window.addEventListener("bos-queue-flushed", wake);
    return () => { supabase.removeChannel(sub); window.clearTimeout(soon.current); document.removeEventListener("visibilitychange", wake); window.removeEventListener("online", wake); window.removeEventListener("bos-queue-flushed", wake); };
  }, [loadList, refresh, ctx.business_id]);

  useEffect(() => { // opened from a notification: ?c=<conversation>&m=<message>
    if (!loaded) return;
    const u = new URLSearchParams(location.search); const c = u.get("c");
    if (c && items.some((i) => i.channel_id === c)) { history.replaceState(null, "", "/"); go({ s: "convo", id: c, focus: u.get("m") || undefined }); }
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const [wide, setWide] = useState(false);
  useEffect(() => { const m = window.matchMedia("(min-width: 900px)"); const f = () => setWide(m.matches); f(); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  useEffect(() => { if (wide) onFull(false); }, [wide]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (s: Screen) => {
    setScreen(s.s === "convo" ? { ...s, unread: items.find((i) => i.channel_id === s.id)?.unread ?? 0 } : s); onFull(s.s !== "list" && !window.matchMedia("(min-width: 900px)").matches); if (s.s === "list") loadList();
    if (s.s === "convo") setItems((it) => it.map((i) => (i.channel_id === s.id ? { ...i, unread: 0 } : i)));
  };
  useEffect(() => { if (jump && loaded) go({ s: "convo", id: jump.channel, focus: jump.message }); }, [jump, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { hidden.current = screen.s !== "list" && !wide; }, [screen, wide]);
  useBack(screen.s !== "list" && !wide, () => go({ s: "list" }));
  useBack(screen.s === "info" && !wide, () => { if (screen.s === "info") go({ s: "convo", id: screen.id }); });
  const cur = screen.s === "convo" || screen.s === "info" ? items.find((i) => i.channel_id === screen.id) : undefined;

  if (screen.s === "new") return <NewChat ctx={ctx} isAdmin={isAdmin} people={people} members={members}
    onBack={() => go({ s: "list" })} onOpen={(id) => { loadList(); go({ s: "convo", id }); }} />;
  const detail = (screen.s === "convo" || screen.s === "info") && cur ? (screen.s === "info"
      ? <GroupInfo item={cur} people={people} onBack={() => go({ s: "convo", id: cur.channel_id })} onRenamed={loadList} />
      : <Convo key={cur.channel_id + (screen.focus ?? "")} ctx={ctx} item={cur} unread={screen.unread ?? 0} tags={allTags} setTags={setAllTags} people={people} online={online} onQueue={onQueue} onRead={refresh} members={members} isAdmin={isAdmin} chats={items} focus={screen.focus}
          onBack={() => go({ s: "list" })} onInfo={() => cur.kind === "group" && go({ s: "info", id: cur.channel_id })} />) : null;
  if (detail && !wide) return detail;

  const listView = (<>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "20px 16px 4px" }}>
      <span style={{ fontSize: 34, fontWeight: 700, letterSpacing: -0.5 }}>Messages</span>
      <button onClick={() => go({ s: "new" })} aria-label="Nouvelle discussion" style={{ border: 0, background: "none", minWidth: 44, color: "var(--text)", display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="edit" size={27} /></button></div>
    <SearchBox value={q} onChange={setQ} placeholder="Rechercher une personne ou un groupe" />
    {!simple && <div style={{ display: "flex", gap: 8, overflowX: "auto", padding: "2px 16px 12px" }}>
      {([["all", "Tout"], ["unread", "Non lus"], ["groups", "Groupes"]] as const).map(([k, l]) =>
        <button key={k} style={chipStyle(tab === k)} onClick={() => setTab(k)}>{l}</button>)}
    </div>}
    {!simple && !["tagged", "saved", "tasks", "search"].includes(tab) && (() => {
      const units = [...new Set(items.map((i) => i.unit_name).filter(Boolean))] as string[];
      if (units.length < 2) return null;
      const chip = chipStyle;
      return <div style={{ display: "flex", gap: 8, overflowX: "auto", padding: "0 16px 12px" }}>
        <button style={chip(!unit)} onClick={() => setUnit("")}>Tout</button>
        {units.map((u) => <button key={u} style={chip(unit === u)} onClick={() => setUnit(unit === u ? "" : u)}>{u}</button>)}
      </div>;
    })()}
    <div className="body" style={{ padding: 0 }}>
      {tab === "search" && <MessageSearch businessId={ctx.business_id} tags={allTags}
        people={members.map((x) => ({ id: x.person_id, name: people[x.person_id]?.name ?? "?" }))}
        chatName={(c) => { const it = items.find((x) => x.channel_id === c); return it ? title(it) : "Discussion"; }} onOpen={(c, m) => go({ s: "convo", id: c, focus: m })} />}
      {tab === "tasks" && <TaskList businessId={ctx.business_id} meId={members.find((m) => m.person_id === ctx.person_id)?.member_id ?? ""}
        nameOf={(mid) => people[members.find((m) => m.member_id === mid)?.person_id ?? ""]?.name ?? "?"} onOpen={(c, m) => go({ s: "convo", id: c, focus: m })} />}
      {(tab === "tagged" || tab === "saved") && <Collection mode={tab} businessId={ctx.business_id}
        chatName={(c) => { const it = items.find((x) => x.channel_id === c); return it ? title(it) : "Discussion"; }}
        onOpen={(c, m) => go({ s: "convo", id: c, focus: m })} />}
      {!["tagged", "saved", "tasks", "search"].includes(tab) && loaded && items.length === 0 && !q && <p className="muted" style={{ padding: 16 }}>Aucune discussion. Touchez le bouton + ou cherchez une personne.</p>}
      {!["tagged", "saved", "tasks", "search"].includes(tab) && (() => {
        const nq = norm(q.trim());
        const base = tab === "unread" ? items.filter((i) => i.unread > 0) : tab === "groups" ? items.filter((i) => i.kind === "group") : items;
        const byUnit = unit ? base.filter((i) => i.unit_name === unit) : base;
        const shown = nq ? byUnit.filter((i) => norm(title(i)).includes(nq) || norm(i.last_text ?? "").includes(nq)) : byUnit;
        const haveDm = new Set(items.filter((i) => i.kind === "direct").map((i) => i.other_person));
        const found = nq ? members.filter((m) => m.person_id !== ctx.person_id && !haveDm.has(m.person_id) && norm(people[m.person_id]?.name ?? "").includes(nq)) : [];
        return (<>
          {nq && shown.length > 0 && <div className="muted" style={{ padding: "10px 16px 4px", fontWeight: 600 }}>Discussions</div>}
          {shown.map((i) => (
            <div key={i.channel_id} onClick={() => go({ s: "convo", id: i.channel_id })} style={{ padding: "0 16px", cursor: "pointer" }}>
              <div style={{ display: "flex", gap: 14, padding: "16px 0", borderBottom: "1px solid var(--line)", alignItems: "flex-start" }}>
                <Avatar name={title(i)} src={i.kind === "direct" ? i.other_avatar : null} icon={iconFor(i)} size={58} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                    <b style={{ fontSize: 20, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title(i)}</b>
                    <span className="muted" style={{ fontSize: 15, color: i.unread ? "var(--primary)" : undefined, flex: "none" }}>{when(i.last_at)}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 4, alignItems: "center" }}>
                    <span style={{ color: "var(--muted)", fontSize: 16, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{preview(i)}</span>
                    {i.unread > 0 && i.mentioned && <span title="On vous a mentionné" style={{ background: "var(--primary)", color: "#fff", borderRadius: 16, minWidth: 30, height: 30, fontSize: 15, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flex: "none", marginLeft: "auto", marginRight: 6 }}>@</span>}
                    {i.unread > 0 && <span style={{ background: "var(--soft)", color: "var(--primary)", borderRadius: 16, minWidth: 30, height: 30, padding: "0 9px", fontSize: 15, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{i.unread}</span>}
                  </div>
                  {(i.last_tags?.length || (i.kind === "group" && i.unit_name)) ? <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                    {(i.last_tags ?? []).map((t) => <span key={t} style={{ background: "var(--surface2)", borderRadius: 14, padding: "4px 14px", fontSize: 15 }}>{t}</span>)}
                    {i.kind === "group" && i.unit_name && !(i.last_tags?.length) && <span style={{ color: "var(--muted)", fontSize: 13, padding: "5px 0" }}>{i.unit_name}</span>}
                  </div> : null}
                </div>
              </div>
            </div>))}
          {found.length > 0 && <div className="muted" style={{ padding: "10px 16px 4px", fontWeight: 600 }}>Personnes</div>}
          {found.map((m) => (
            <div key={m.member_id} onClick={async () => {
                setSearchErr("");
                const { data, error } = await supabase.rpc("start_direct", { p_business: ctx.business_id, p_other: m.member_id });
                if (error) return setSearchErr("Impossible d'ouvrir la discussion.");
                setQ(""); await loadList(); go({ s: "convo", id: data as string });
              }}
              style={{ display: "flex", gap: 12, padding: "12px 16px", borderBottom: "1px solid var(--line)", background: "var(--surface)", cursor: "pointer", alignItems: "center" }}>
              <Avatar name={people[m.person_id]?.name ?? "?"} src={people[m.person_id]?.avatar} size={44} />
              <span style={{ flex: 1 }}>{people[m.person_id]?.name}</span><span className="muted" style={{ fontSize: 13 }}>Écrire</span>
            </div>))}
          {nq && shown.length === 0 && found.length === 0 && <p className="muted" style={{ padding: 16 }}>Aucun résultat pour « {q} ».</p>}
          {searchErr && <p style={{ color: "var(--error)", padding: 16 }}>{searchErr}</p>}
        </>);
      })()}
    </div>
  </>);
  if (!wide) return listView;
  // Computer: list in the middle, open conversation on the right (P-033).
  return (<div style={{ display: "flex", flex: 1, minHeight: 0 }}>
    <div style={{ width: 380, flex: "none", display: "flex", flexDirection: "column", minHeight: 0, borderRight: "1px solid var(--line)" }}>{listView}</div>
    <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>{detail ?? <div className="body muted" style={{ display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17 }}>Choisissez une discussion à gauche.</div>}</div>
  </div>);
}

function GroupInfo({ item, people, onBack, onRenamed }: { item: Item; people: Record<string, Person>; onBack: () => void; onRenamed: () => void }) {
  const [name, setName] = useState(item.name); const [msg, setMsg] = useState("");
  const [who, setWho] = useState<string[]>([]);
  useEffect(() => {
    (async () => {
      const { data: cm } = await supabase.from("channel_member").select("member_id").eq("channel_id", item.channel_id);
      const ids = (cm ?? []).map((c) => c.member_id);
      if (!ids.length) return setWho([]);
      const { data: ms } = await supabase.from("member").select("person_id").in("id", ids);
      setWho((ms ?? []).map((m) => m.person_id));
    })();
  }, [item.channel_id]);
  async function save() {
    setMsg("");
    const { error } = await supabase.rpc("rename_channel", { p_channel: item.channel_id, p_name: name });
    if (error) return setMsg("Ce nom est déjà pris ou invalide.");
    setMsg("Nom enregistré"); onRenamed();
  }
  return (<>
    <div className="top" style={{ justifyContent: "flex-start", gap: 10 }}>
      <button onClick={onBack} aria-label="Retour" style={{ border: 0, background: "none", minWidth: 40, padding: 0, display: "flex", alignItems: "center" }}><Icon name="back" size={26} /></button><span>Infos du groupe</span>
    </div>
    <div className="body">
      <div className="card" style={{ textAlign: "center" }}>
        <div style={{ display: "flex", justifyContent: "center" }}><Avatar name={name} size={84} /></div>
        <p><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} style={{ textAlign: "center", fontWeight: 700 }} /></p>
        <button className="primary big" disabled={!name.trim() || name.trim() === item.name} onClick={save}>Enregistrer le nom</button>
        {msg && <p className="muted">{msg}</p>}
      </div>
      <div className="card"><b>{who.length} participant{who.length > 1 ? "s" : ""}</b>
        {who.map((pid) => (
          <div key={pid} style={{ display: "flex", gap: 10, alignItems: "center", padding: "10px 0", borderTop: "1px solid var(--line)" }}>
            <Avatar name={people[pid]?.name ?? "?"} src={people[pid]?.avatar} size={40} /><span>{people[pid]?.name ?? "?"}</span>
          </div>))}
        <p className="muted">Les administrateurs voient tous les groupes. Ils choisissent qui est dans chaque groupe dans Réglages.</p>
      </div>
    </div>
  </>);
}

function NewChat({ ctx, isAdmin, people, members, onBack, onOpen }: {
  ctx: Ctx; isAdmin: boolean; people: Record<string, Person>; members: { member_id: string; person_id: string }[];
  onBack: () => void; onOpen: (id: string) => void;
}) {
  const [group, setGroup] = useState(false); const [name, setName] = useState(""); const [pick, setPick] = useState<Set<string>>(new Set());
  const [err, setErr] = useState(""); const [q, setQ] = useState("");
  const others = members.filter((m) => m.person_id !== ctx.person_id && norm(people[m.person_id]?.name ?? "").includes(norm(q.trim())));
  async function direct(member_id: string) {
    const { data, error } = await supabase.rpc("start_direct", { p_business: ctx.business_id, p_other: member_id });
    if (error) return setErr("Impossible d'ouvrir la discussion."); onOpen(data as string);
  }
  async function createGroup() {
    setErr("");
    const { data, error } = await supabase.rpc("create_group", { p_business: ctx.business_id, p_name: name, p_members: [...pick] });
    if (error) return setErr("Nom déjà pris ou invalide."); onOpen(data as string);
  }
  return (<>
    <div className="top" style={{ justifyContent: "flex-start", gap: 10 }}>
      <button onClick={onBack} aria-label="Retour" style={{ border: 0, background: "none", minWidth: 40, padding: 0, display: "flex", alignItems: "center" }}><Icon name="back" size={26} /></button>
      <span>{group ? "Nouveau groupe" : "Nouvelle discussion"}</span>
    </div>
    <SearchBox value={q} onChange={setQ} placeholder="Rechercher une personne" />
    <div className="body" style={{ padding: 0 }}>
      {!group && isAdmin && !q && (
        <div onClick={() => setGroup(true)} style={{ display: "flex", gap: 12, padding: "12px 16px", background: "var(--surface)", borderBottom: "1px solid var(--line)", alignItems: "center", cursor: "pointer" }}>
          <div style={{ width: 48, height: 48, borderRadius: "50%", background: "var(--primary)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="group" size={26} /></div><b>Nouveau groupe</b>
        </div>)}
      {group && <div style={{ padding: 16, background: "var(--surface)" }}>
        <input placeholder="Nom du groupe" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        <p className="muted">Choisissez les participants :</p></div>}
      {others.length === 0 && <p className="muted" style={{ padding: 16 }}>Personne d'autre dans l'équipe pour l'instant. Invitez quelqu'un dans Réglages.</p>}
      {others.map((m) => (
        <div key={m.member_id} onClick={() => (group ? setPick((s) => { const n = new Set(s); if (n.has(m.member_id)) n.delete(m.member_id); else n.add(m.member_id); return n; }) : direct(m.member_id))}
          style={{ display: "flex", gap: 12, padding: "12px 16px", background: "var(--surface)", borderBottom: "1px solid var(--line)", alignItems: "center", cursor: "pointer" }}>
          <Avatar name={people[m.person_id]?.name ?? "?"} src={people[m.person_id]?.avatar} size={44} />
          <span style={{ flex: 1 }}>{people[m.person_id]?.name ?? "?"}</span>
          {group && <input type="checkbox" readOnly checked={pick.has(m.member_id)} style={{ width: 22, minHeight: 22 }} />}
        </div>))}
      {group && <div style={{ padding: 16 }}>
        {err && <p style={{ color: "var(--error)" }}>{err}</p>}
        <button className="primary big" disabled={!name.trim() || pick.size === 0} onClick={createGroup}>Créer le groupe</button></div>}
      {!group && err && <p style={{ color: "var(--error)", padding: 16 }}>{err}</p>}
    </div>
  </>);
}
