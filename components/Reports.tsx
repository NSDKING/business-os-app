"use client";
// À vérifier (P-039): the list of what is waiting, then one report at a time on its own screen.
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { keptPapers, loadPapers, type Report, type Rights } from "@/lib/reports";
import AddSheet from "./AddSheet";
import ConflictDrafts from "./ConflictDrafts";
import Icon from "./Icon";
import ReviewScreen from "./ReviewScreen";
import type { Ctx } from "./Chats";
import { useCanMoney } from "./useCan";

// `simple` (P-045): no list and nothing to choose; the first paper this person can approve opens by itself, then the next one.
export default function Reports({ ctx, onFull, simple = false, onHome, onDone }: { ctx: Ctx; onFull: (v: boolean) => void; simple?: boolean; onHome?: () => void; onDone?: () => void }) {
  const canMoney = useCanMoney(ctx);
  const [adding, setAdding] = useState(false); const [drafts, setDrafts] = useState<Report[]>([]); const [loaded, setLoaded] = useState(false); const [missed, setMissed] = useState(false); // the server could not be asked
  const [rights, setRights] = useState<Rights>({ all: false, types: [], byType: {}, everyone: [] });
  const [cur, setCur] = useState<{ d: Report; i: number; pos: number; total: number } | null>(null);
  const started = useRef(false); const reviewed = useRef(new Set<string>()); // answered here, even if the answer is still waiting for the network

  const load = useCallback(async () => {
    const p = await loadPapers(ctx, simple);
    if (p) { setRights(p.rights); setDrafts(p.drafts.filter((d) => !reviewed.current.has(d.id))); }
    setMissed(!p); setLoaded(true);
  }, [ctx, simple]);
  useEffect(() => {
    // What is kept on the phone first, then the server.
    keptPapers(ctx, simple).then((k) => { if (k?.drafts.length) { setRights((r) => (r.everyone.length || r.types.length || r.all ? r : k.rights)); setDrafts((x) => (x.length ? x : k.drafts.filter((d) => !reviewed.current.has(d.id)))); setLoaded(true); } load(); });
    // New proposals appear as soon as the AI has read a message.
    const sub = supabase.channel("drafts-" + ctx.business_id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "draft", filter: `business_id=eq.${ctx.business_id}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(sub); };
  }, [load, ctx, simple]);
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
    canApprove={rights.all || rights.types.includes(cur.d.record_type_id)} canMoney={canMoney} approvers={[...new Set([...rights.everyone, ...(rights.byType[cur.d.record_type_id] ?? [])])]} />;

  if (simple) return <div className="body easy">{loaded && missed ? <div className="card"><h3>Pas de réseau</h3><p>La liste n’a pas pu être chargée.</p><button className="big" onClick={load}>Réessayer</button></div> : loaded ? <div className="card"><h3>Tout est vérifié ✓</h3><p>Il n’y a rien à vérifier pour l’instant.</p></div> : <p className="muted">Chargement…</p>}</div>;
  return (<div className="body">
    <button className="primary big" onClick={() => setAdding(true)}>+ Ajouter une information</button>
    {adding && <AddSheet ctx={ctx} onClose={() => setAdding(false)} onDone={load} />}
    <div style={{ height: 12 }} />
    {onDone && <button className="big" style={{ marginBottom: 12 }} onClick={onDone}>Rapports validés</button>}
    <ConflictDrafts />
    {!loaded && <p className="muted">Chargement…</p>}
    {loaded && missed && drafts.length === 0 && <div className="card"><h3>Pas de réseau</h3><p>La liste n’a pas pu être chargée.</p><button className="big" onClick={load}>Réessayer</button></div>}
    {loaded && !missed && drafts.length === 0 && <div className="card"><span className="pill ok">Tout est à jour</span><p className="muted">Aucun rapport à vérifier.</p></div>}
    {drafts.length > 0 && <div className="rv-list">{drafts.map((d, i) => <button key={d.id} onClick={() => setCur({ d, i, pos: i + 1, total: drafts.length })}>
      <span className="rv-ico"><Icon name={d.photo ? "camera" : d.kind === "payment" ? "money" : "doc"} size={24} /></span>
      <span className="rv-li"><b>{d.rt ?? "Rapport"}</b><span className="muted">{[d.sender, d.when].filter(Boolean).join(", ")}</span>
        {d.questions?.length > 0 && <span className="pill pending">À confirmer</span>}</span>
      <span className="rv-go"><Icon name="back" size={20} /></span></button>)}</div>}
  </div>);
}
