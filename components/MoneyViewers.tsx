"use client";
// Settings for the owner (P-039): who sees the money. Approving reports does not open it.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export default function MoneyViewers({ businessId }: { businessId: string }) {
  const [team, setTeam] = useState<{ id: string; name: string; owner: boolean; money: boolean; sites: string[] }[]>([]); const [msg, setMsg] = useState(""); const [units, setUnits] = useState<{ id: string; name: string }[]>([]);
  const load = useCallback(async () => {
    const [{ data: ms }, { data: ps }, { data: gs }, { data: us }] = await Promise.all([
      supabase.from("member").select("id,person_id,active").eq("business_id", businessId),
      supabase.from("person").select("id,display_name"),
      supabase.from("role_grant").select("member_id,permission,scope_unit_id").eq("business_id", businessId).in("permission", ["appoint", "money"]).is("revoked_at", null),
      supabase.from("unit").select("id,name").eq("business_id", businessId).order("name"),
    ]);
    const has = (m: string, p: string) => (gs ?? []).some((g) => g.member_id === m && g.permission === p && !g.scope_unit_id);
    setUnits(us ?? []);
    setTeam((ms ?? []).filter((m) => m.active).map((m) => ({ id: m.id, name: (ps ?? []).find((p) => p.id === m.person_id)?.display_name ?? "?", owner: has(m.id, "appoint"), money: has(m.id, "money"), sites: (gs ?? []).filter((g) => g.member_id === m.id && g.permission === "money" && g.scope_unit_id).map((g) => g.scope_unit_id as string) }))
      .sort((a, b) => Number(b.owner) - Number(a.owner) || a.name.localeCompare(b.name)));
  }, [businessId]);
  useEffect(() => { load(); }, [load]);
  async function toggle(id: string, on: boolean) {
    setMsg(""); setTeam((t) => t.map((x) => (x.id === id ? { ...x, money: on } : x)));
    const { error } = await supabase.rpc("set_money_viewers", { p_business: businessId, p_members: team.filter((x) => (x.id === id ? on : x.money)).map((x) => x.id) });
    setMsg(error ? "Échec de l'enregistrement" : "Enregistré"); if (error) load();
  }
  async function toggleSite(id: string, unit: string, on: boolean) {
    const now = team.find((x) => x.id === id)!.sites; const sites = on ? [...now, unit] : now.filter((u) => u !== unit);
    setMsg(""); setTeam((t) => t.map((x) => (x.id === id ? { ...x, sites } : x)));
    const { error } = await supabase.rpc("set_site_money", { p_member: id, p_units: sites });
    setMsg(error ? "Échec de l'enregistrement" : "Enregistré"); if (error) load();
  }
  const others = team.filter((m) => !m.owner && !m.money);
  return (<div className="card"><h3>Qui voit l&apos;argent</h3>
    <p className="muted">Caisse, comptes, factures, commandes, achats et salaires. Une personne cochée peut aussi enregistrer des dépenses et des paiements. {msg && <b role="status">{msg}</b>}</p>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{team.map((m) => (
      <label key={m.id} style={{ display: "inline-flex", gap: 8, alignItems: "center", minHeight: 44, paddingRight: 8, opacity: m.owner ? 0.65 : 1 }}>
        <input type="checkbox" style={{ width: 24, minHeight: 24 }} disabled={m.owner} checked={m.owner || m.money} onChange={(e) => toggle(m.id, e.target.checked)} />
        {m.name}{m.owner ? " (toujours)" : ""}</label>))}</div>
    {others.length > 0 && units.length > 0 && <><h4 style={{ margin: "14px 0 2px" }}>Un seul site</h4>
      <p className="muted">La personne voit seulement la caisse et les salaires de ce site, et peut écrire dans sa caisse.</p>
      {others.map((m) => <div key={m.id} style={{ padding: "8px 0", borderTop: "1px solid var(--line)" }}><b>{m.name}</b>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{units.map((u) => <label key={u.id} style={{ display: "inline-flex", gap: 8, alignItems: "center", minHeight: 44, paddingRight: 8 }}>
          <input type="checkbox" style={{ width: 24, minHeight: 24 }} checked={m.sites.includes(u.id)} onChange={(e) => toggleSite(m.id, u.id, e.target.checked)} />{u.name}</label>)}</div></div>)}</>}
  </div>);
}
