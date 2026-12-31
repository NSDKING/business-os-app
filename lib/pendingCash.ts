// Queued caisse entries waiting to be sent when the network returns.
// Pure functions with no DOM imports so `npm test` runs them directly under Node.

export type QueuedAction = {
  id: string;
  at: string;
  name: string;
  body: string | null;
};

export type PendingCashEntry = {
  id: string;
  at: string;
  amount: number; // positive for record_receipt, negative for record_expense
  label: string;
};

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

// Picks queued record_receipt and record_expense actions for one business and cash box, newest first.
export function pendingCashEntries(
  actions: readonly QueuedAction[],
  businessId: string,
  accountId: string,
): PendingCashEntry[] {
  const out: PendingCashEntry[] = [];
  for (const a of actions) {
    if (a.name !== "record_receipt" && a.name !== "record_expense") continue;
    if (!a.body) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(a.body); } catch { continue; }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
    const p = parsed as Record<string, unknown>;
    if (p.p_business !== businessId || p.p_account !== accountId) continue;
    const raw = typeof p.p_amount === "number"
      ? p.p_amount
      : typeof p.p_amount === "string" && p.p_amount.trim() ? Number(p.p_amount) : NaN;
    if (!Number.isFinite(raw) || raw <= 0) continue;
    const isIn = a.name === "record_receipt";
    const label = isIn
      ? text(p.p_note) || text(p.p_party) || "Entrée"
      : text(p.p_note) || text(p.p_category) || text(p.p_party) || "Sortie";
    out.push({ id: a.id, at: a.at, amount: isIn ? raw : -raw, label });
  }
  return out.reverse();
}
