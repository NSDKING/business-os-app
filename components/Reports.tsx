"use client";
// À vérifier (P-039): the list of what is waiting, then one report at a time on its own screen.
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase, type Draft } from "@/lib/supabase";
import AddSheet from "./AddSheet";
import ConflictDrafts from "./ConflictDrafts";
import Icon from "./Icon";
import ReviewScreen, { type Report } from "./ReviewScreen";
import type { Ctx } from "./Chats";
import { useCanMoney } from "./useCan";

type Rights = { all: boolean; types: Set<string>; byType: Map<string, string[]>; everyone: string[] };

// `simple` (P-045): no list and nothing to choose; the first paper this person can approve opens by itself, then the next one.
export default function Reports({ ctx, onFull, simple = false, onHome }: { ctx: Ctx; onFull: (v: boolean) => void; simple?: boolean; onHome?: () => void }) {
  const canMoney = useCanMoney(ctx);
  const [adding, setAdding] = useState(false); const [drafts, setDrafts] = useState<Report[]>([]); const [loaded, setLoaded] = useState(false);
  const [rights, setRights] = useState<Rights>({ all: false, types: new Set(), byType: new Map(), everyone: [] });
  const [cur, setCur] = useState<{ d: Report; i: number; pos: number; total: number } | null>(null);
  const started = useRef(false); const reviewed = useRef(new Set<string>()); // answered here, even if the answer is still waiting for the network

  const load = useCallback(async () => {
    // who may approve what (set by the owner in Réglages)
    const [{ data: me }, { data: gs }, { data: ms }, { data: ps }, { data: ds }, { data: rts }] = await Promise.all([
      supabase.from("member").select("id").eq("business_id", ctx.business_id).eq("person_id", ctx.person_id).limit(1),
      supabase.from("role_grant").select("member_id,scope_record_type_id,scope_unit_id").eq("business_id", ctx.business_id).eq("permission", "approve").is("revoked_at", null),
      supabase.from("member").select("id,person_id").eq("business_id", ctx.business_id),
      supabase.from("person").select("id,display_name"),
      supabase.from("draft").select("*").eq("business_id", ctx.business_id).eq("status", "proposed").order("created_at", { ascending: false }),
      supabase.from("record_type").select("id,label,name").eq("business_id", ctx.business_id),
    ]);
    const nm = new Map((ms ?? []).map((m) => [m.id, (ps ?? []).find((p) => p.id === m.person_id)?.display_name ?? "?"]));
    const mine = me?.[0]?.id; const byType = new Map<string, string[]>(); const everyone: string[] = [];
    for (const g of gs ?? []) {
      if (!g.scope_record_type_id && !g.scope_unit_id) everyone.push(nm.get(g.member_id) ?? "?");
      else if (g.scope_record_type_id) byType.set(g.scope_record_type_id, [...(byType.get(g.scope_record_type_id) ?? []), nm.get(g.member_id) ?? "?"]);
    }
    setRights({ all: (gs ?? []).some((g) => g.member_id === mine && !g.scope_record_type_id && !g.scope_unit_id),
      types: new Set((gs ?? []).filter((g) => g.member_id === mine && g.scope_record_type_id).map((g) => g.scope_record_type_id as string)), byType, everyone });
    // The messages behind the reports, in two calls whatever their number: a weak network should not wait for each one.
    const ids = (ds ?? []).map((d) => d.id);
    const { data: src } = ids.length ? await supabase.from("draft_source").select("draft_id,message_id").in("draft_id", ids) : { data: [] };
    const mids = [...new Set((src ?? []).map((s) => s.message_id))];
    const { data: msgs } = mids.length ? await supabase.from("message").select("id,text,kind,attachment,sender_label,sent_at").in("id", mids) : { data: [] };
    setDrafts(((ds ?? []) as (Draft & { model?: string; entered_by?: string | null })[]).map((d) => {
      const t = (rts ?? []).find((r) => r.id === d.record_type_id);
      const s = (src ?? []).find((x) => x.draft_id === d.id); const m = s && (msgs ?? []).find((x) => x.id === s.message_id);
      const at = new Date(m?.sent_at ?? d.created_at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      const base = { ...d, rt: t?.label, kind: t?.name, when: at };
      if (m) return { ...base, sender: m.sender_label, photo: m.kind === "image" ? m.attachment ?? undefined : undefined,
        ev: m.kind === "deleted" ? "Message supprimé depuis : vérifiez avant de valider." : m.text || (m.kind === "audio" ? "Message vocal" : "") };
      return { ...base, sender: d.entered_by ? nm.get(d.entered_by) : undefined, ev: d.model === "manual" ? "Saisi à la main : aucune photo ni message à comparer." : "" };
    }).filter((d) => !reviewed.current.has(d.id) && (!simple || (gs ?? []).some((g) => g.member_id === mine && (g.scope_record_type_id ? g.scope_record_type_id === d.record_type_id : !g.scope_unit_id)))));
    setLoaded(true);
  }, [ctx.business_id, ctx.person_id, simple]);
  useEffect(() => {
    load();
    // New proposals appear as soon as the AI has read a message.
    const sub = supabase.channel("drafts-" + ctx.business_id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "draft", filter: `business_id=eq.${ctx.business_id}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(sub); };
  }, [load, ctx.business_id]);
  useEffect(() => { onFull(!!cur); return () => onFull(false); }, [cur, onFull]);

  useEffect(() => {
    if (!simple || !loaded || cur || started.current) return;
    started.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (drafts.length) setCur({ d: drafts[0], i: 0, pos: 1, total: drafts.length });
  }, [simple, loaded, cur, drafts]);
  const others = cur ? drafts.filter((x) => x.id !== cur.d.id) : [];
  function next() {
    if (!cur || !others.length) return setCur(null);
    const d = others[cur.i] ?? others[0]; // the reviewed one has left the list, so its place holds the one after it
    setCur({ d, i: others.indexOf(d), pos: Math.min(cur.pos + 1, cur.total), total: cur.total });
  }
  if (cur) return <ReviewScreen key={cur.d.id} d={cur.d} pos={cur.pos} total={cur.total} left={others.length} simple={simple} onBack={() => (simple && onHome ? onHome() : setCur(null))} onNext={next} onSaved={load}
    onReviewed={() => { reviewed.current.add(cur.d.id); setDrafts((x) => x.filter((y) => y.id !== cur.d.id)); }}
    canApprove={rights.all || rights.types.has(cur.d.record_type_id)} canMoney={canMoney} approvers={[...new Set([...rights.everyone, ...(rights.byType.get(cur.d.record_type_id) ?? [])])]} />;

  if (simple) return <div className="body easy">{loaded ? <div className="card"><h3>Tout est vérifié ✓</h3><p>Il n’y a rien à vérifier pour l’instant.</p></div> : <p className="muted">Chargement…</p>}</div>;
  return (<div className="body">
    <button className="primary big" onClick={() => setAdding(true)}>+ Ajouter une information</button>
    {adding && <AddSheet ctx={ctx} onClose={() => setAdding(false)} onDone={load} />}
    <div style={{ height: 12 }} />
    <ConflictDrafts />
    {!loaded && <p className="muted">Chargement…</p>}
    {loaded && drafts.length === 0 && <div className="card"><span className="pill ok">Tout est à jour</span><p className="muted">Aucun rapport à vérifier.</p></div>}
    {drafts.length > 0 && <div className="rv-list">{drafts.map((d, i) => <button key={d.id} onClick={() => setCur({ d, i, pos: i + 1, total: drafts.length })}>
      <span className="rv-ico"><Icon name={d.photo ? "camera" : d.kind === "payment" ? "money" : "doc"} size={24} /></span>
      <span className="rv-li"><b>{d.rt ?? "Rapport"}</b><span className="muted">{[d.sender, d.when].filter(Boolean).join(", ")}</span>
        {d.questions?.length > 0 && <span className="pill pending">À confirmer</span>}</span>
      <span className="rv-go"><Icon name="back" size={20} /></span></button>)}</div>}
  </div>);
}
