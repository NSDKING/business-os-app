"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { Ctx } from "./Chats";

// True when this person manages the business: an approve, appoint or money right (the same rule the database applies).
export const useCanMaintain = (ctx: Ctx) => useRight(ctx, MAINTAIN);
// True for the owner and the people the owner chose to see all the money (P-039). The money of one site only (P-045) does not count here.
export const useCanMoney = (ctx: Ctx) => useRight(ctx, MONEY);
export const MAINTAIN = ["approve", "appoint", "money"], MONEY = ["appoint", "money"];

function useRight(ctx: Ctx, rights: string[]) {
  const [can, setCan] = useState(false);
  useEffect(() => {
    (async () => {
      const { data: me } = await supabase.from("member").select("id").eq("business_id", ctx.business_id).eq("person_id", ctx.person_id).limit(1);
      if (!me?.[0]) return;
      const { data: g } = await supabase.from("role_grant").select("permission,scope_unit_id").eq("member_id", me[0].id).in("permission", rights).is("revoked_at", null);
      setCan(!!g?.some((x) => rights !== MONEY || !x.scope_unit_id));
    })();
  }, [ctx.business_id, ctx.person_id, rights]);
  return can;
}
