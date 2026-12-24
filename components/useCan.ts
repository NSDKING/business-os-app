"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { Ctx } from "./Chats";

// True when this person manages the business: an approve, appoint or money right (the same rule the database applies).
export const useCanMaintain = (ctx: Ctx) => useRight(ctx, MAINTAIN);
// True for the owner and the people the owner chose to see the money (P-039).
export const useCanMoney = (ctx: Ctx) => useRight(ctx, MONEY);
export const MAINTAIN = ["approve", "appoint", "money"], MONEY = ["appoint", "money"];

function useRight(ctx: Ctx, rights: string[]) {
  const [can, setCan] = useState(false);
  useEffect(() => {
    (async () => {
      const { data: me } = await supabase.from("member").select("id").eq("business_id", ctx.business_id).eq("person_id", ctx.person_id).limit(1);
      if (!me?.[0]) return;
      const { data: g } = await supabase.from("role_grant").select("id").eq("member_id", me[0].id).in("permission", rights).is("revoked_at", null).limit(1);
      setCan(!!g?.length);
    })();
  }, [ctx.business_id, ctx.person_id, rights]);
  return can;
}
