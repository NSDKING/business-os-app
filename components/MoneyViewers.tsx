"use client";
// Settings for the owner (P-039): who sees the money. Approving reports does not open it.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export default function MoneyViewers({ businessId }: { businessId: string }) {
  const [team, setTeam] = useState<{ id: string; name: string; owner: boolean; money: boolean }[]>([]); const [msg, setMsg] = useState("");
  const load = useCallback(async () => {
    const [{ data: ms }, { data: ps }, { data: gs }] = await Promise.all([
      supabase.from("member").select("id,person_id,active").eq("business_id", businessId),
      supabase.from("person").select("id,display_name"),
      supabase.from("role_grant").select("member_id,permission").eq("business_id", businessId).in("permission", ["appoint", "money"]).is("revoked_at", null),
    ]);
    const has = (m: string, p: string) => (gs ?? []).some((g) => g.member_id === m && g.permission === p);
    setTeam((ms ?? []).filter((m) => m.active).map((m) => ({ id: m.id, name: (ps ?? []).find((p) => p.id === m.person_id)?.display_name ?? "?", owner: has(m.id, "appoint"), money: has(m.id, "money") }))
      .sort((a, b) => Number(b.owner) - Number(a.owner) || a.name.localeCompare(b.name)));
  }, [businessId]);
  useEffect(() => { load(); }, [load]);
  async function toggle(id: string, on: boolean) {
    setMsg(""); setTeam((t) => t.map((x) => (x.id === id ? { ...x, money: on } : x)));
    const { error } = await supabase.rpc("set_money_viewers", { p_business: businessId, p_members: team.filter((x) => (x.id === id ? on : x.money)).map((x) => x.id) });
    setMsg(error ? "Échec de l'enregistrement" : "Enregistré"); if (error) load();
  }
  return (<div className="card"><h3>Qui voit l&apos;argent</h3>
    <p className="muted">Caisse, comptes, factures, commandes, achats et salaires. Une personne cochée peut aussi enregistrer des dépenses et des paiements. {msg && <b role="status">{msg}</b>}</p>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{team.map((m) => (
      <label key={m.id} style={{ display: "inline-flex", gap: 8, alignItems: "center", minHeight: 44, paddingRight: 8, opacity: m.owner ? 0.65 : 1 }}>
        <input type="checkbox" style={{ width: 24, minHeight: 24 }} disabled={m.owner} checked={m.owner || m.money} onChange={(e) => toggle(m.id, e.target.checked)} />
        {m.name}{m.owner ? " (toujours)" : ""}</label>))}</div>
  </div>);
}
