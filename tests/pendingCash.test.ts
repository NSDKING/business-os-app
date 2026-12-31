// Waiting caisse entries queued offline. Run via: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { pendingCashEntries, type QueuedAction } from "../lib/pendingCash";

const act = (id: string, name: string, body: unknown, at = "2026-12-31T08:00:00.000Z"): QueuedAction => ({
  id,
  at,
  name,
  body: typeof body === "string" || body === null ? body : JSON.stringify(body),
});

test("waiting caisse entries pick the right business and box with right signs", () => {
  const actions: QueuedAction[] = [
    act("1", "record_expense", { p_business: "b1", p_account: "box1", p_amount: 5000, p_category: "Transport", p_note: "Transport" }, "2026-12-31T08:00:00.000Z"),
    act("2", "record_receipt", { p_business: "b1", p_account: "box1", p_amount: 12000, p_note: "Vente" }, "2026-12-31T08:05:00.000Z"),
    act("3", "record_expense", { p_business: "b2", p_account: "box1", p_amount: 3000, p_note: "Autre entreprise" }),
    act("4", "record_expense", { p_business: "b1", p_account: "box2", p_amount: 4000, p_note: "Autre caisse" }),
    act("5", "void_money_entry", { p_business: "b1", p_account: "box1", p_amount: 2000, p_id: "e1" }),
    act("6", "transfer_money", { p_business: "b1", p_from: "box1", p_to: "box2", p_amount: 7000 }),
    act("7", "add_stock_move", { p_business: "b1", p_account: "box1", p_amount: 100 }),
  ];

  assert.deepEqual(pendingCashEntries(actions, "b1", "box1"), [
    { id: "2", at: "2026-12-31T08:05:00.000Z", amount: 12000, label: "Vente" },
    { id: "1", at: "2026-12-31T08:00:00.000Z", amount: -5000, label: "Transport" },
  ]);
  assert.deepEqual(pendingCashEntries(actions, "b1", "box2"), [
    { id: "4", at: "2026-12-31T08:00:00.000Z", amount: -4000, label: "Autre caisse" },
  ]);
});

test("waiting caisse entries fall back on labels and skip malformed actions", () => {
  const actions: QueuedAction[] = [
    act("a", "record_expense", { p_business: "b1", p_account: "box1", p_amount: 2500, p_category: "Carburant", p_note: null }),
    act("b", "record_expense", { p_business: "b1", p_account: "box1", p_amount: 1000, p_note: "  " }),
    act("c", "record_receipt", { p_business: "b1", p_account: "box1", p_amount: 8000, p_party: "M. Paul", p_note: null }),
    act("d", "record_receipt", { p_business: "b1", p_account: "box1", p_amount: 1500 }),
    act("bad-json", "record_expense", "{not json"),
    act("no-body", "record_expense", null),
    act("zero", "record_expense", { p_business: "b1", p_account: "box1", p_amount: 0, p_note: "Zero" }),
    act("neg", "record_receipt", { p_business: "b1", p_account: "box1", p_amount: -50, p_note: "Neg" }),
    act("bool", "record_receipt", { p_business: "b1", p_account: "box1", p_amount: true, p_note: "Bool" }),
  ];

  assert.deepEqual(
    pendingCashEntries(actions, "b1", "box1").map(({ id, amount, label }) => ({ id, amount, label })),
    [
      { id: "d", amount: 1500, label: "Entrée" },
      { id: "c", amount: 8000, label: "M. Paul" },
      { id: "b", amount: -1000, label: "Sortie" },
      { id: "a", amount: -2500, label: "Carburant" },
    ],
  );
});
