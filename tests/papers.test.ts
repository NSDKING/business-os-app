// Supplier papers (P-042). Same shapes as real ones; names, numbers and amounts are invented. Run: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { arrived, findPrevious, sheetChecks, type Fields } from "../lib/sheetChecks";
import { findDoubts } from "../lib/doubts";

const S = "FOURNISSEUR SA";
const line = (item: string, quantity: number, unit_price: number, total = quantity * unit_price) => ({ item, quantity, unit_price, total });
const june1: Fields = { supplier: S, number: "FA-1001", date: "01/06/2026", lines: [line("CONCENTRE PONTE 50 Kg", 20, 30000)], total_fcfa: 600000, paid_fcfa: 600000, due_fcfa: 0,
  payments: [{ amount_fcfa: 88000 }, { amount_fcfa: 500000 }, { amount_fcfa: 12000 }], deliveries: [{ quantity: 17, date: "01/06/2026" }, { quantity: 3, date: "08/06/2026" }], delivered_on: "08/06/2026" };
const july: Fields = { supplier: S, number: "FA-1002", date: "13/07/2026", lines: [line("TOURTEAUX DE SOJA 50 KG", 100, 15000)], total_fcfa: 1500000, paid_fcfa: 1500000, due_fcfa: 0,
  payments: [{ amount_fcfa: 100000 }, { amount_fcfa: 400000 }, { amount_fcfa: 1000000 }], delivered_on: "14/06/2026" };
const june3: Fields = { supplier: S, number: "FA-1003", date: "03/06/2026", lines: [line("ALIMENT POUSSIN 25 Kg", 100, 20000), line("ALIMENT POUSSIN 25 Kg", 50, 20000), line("CONCENTRE CHAIR 50Kg", 61, 25000),
  line("CONCENTRE PONTE 50 Kg", 50, 30000), line("CONCENTRE PONTE 50 Kg", 60, 30000), line("CONCENTRE PONTE 50 Kg", 30, 30000)], total_fcfa: 8725000, paid_fcfa: 8725000, due_fcfa: 0,
  payments: [{ amount_fcfa: 8723500 }, { amount_fcfa: 1500 }], delivered_on: "08/06/2026" };
const dec: Fields = { supplier: S, number: null, date: "11/12/2026", lines: [line("TOURTEAUX DE SOJA 50 KG", 50, 16000)], total_fcfa: 800000, paid_fcfa: 800000, payments: [{ amount_fcfa: 800000 }], deliveries: [{ quantity: 14 }], delivered_on: "12/12/2026" };
const said = (t: string, f: Fields, p: Fields | null = null) => sheetChecks(t, f, p).map((x) => x.text.replace(/\u202f/g, " "));

test("invoices that add up raise nothing", () => { assert.deepEqual(said("supplier_invoice", june1), []); assert.deepEqual(said("supplier_invoice", june3), []); });
test("a delivery before the invoice is asked about", () => assert.deepEqual(said("supplier_invoice", july), ["Livraison notée le 14/06/2026, avant la facture du 13/07/2026."]));
test("bags still owed are counted", () => assert.deepEqual(said("supplier_invoice", dec), ["TOURTEAUX DE SOJA 50 KG : 50 achetés, 14 livrés d'après les notes. Il en manque 36."]));
test("what arrived, line by line", () => {
  assert.deepEqual(arrived(june1), [20]); assert.deepEqual(arrived(dec), [14]); assert.deepEqual(arrived(july), [100]);
  assert.deepEqual(arrived({ ...july, delivered_on: null }), [0]);
  assert.deepEqual(arrived({ ...june3, deliveries: [{ item: "CONCENTRE PONTE 50 Kg", quantity: 70 }] }), [0, 0, 0, 50, 20, 0]);
});
test("one misread digit is found again", () => {
  const f = { ...june1, lines: [line("CONCENTRE PONTE 50 Kg", 20, 30100, 600000)] };
  assert.deepEqual(findDoubts("supplier_invoice", f, null, []).questions, [{ cell: "lines:0.unit_price", read: 30100, other: 30000 }]);
});
test("the same invoice twice is refused, another supplier's number is not", () => {
  assert.equal(findPrevious({ ...june1, number: "fa 1001" }, [july, june1], "supplier_invoice"), june1);
  assert.equal(findPrevious({ ...june1, supplier: "SPC" }, [june1], "supplier_invoice"), null);
  assert.equal(findPrevious(dec, [dec], "supplier_invoice"), null); // no number to compare
  assert.match(said("supplier_invoice", june1, june1)[0], /déjà enregistrée/);
});
test("a delivery note", () => {
  const f: Fields = { number: "7", date: "23/11/2026", from: "Usine", to: "Site A", lines: [{ item: "Ponte", batches: 15, per_batch: 20, quantity: 300 }, { item: "Poulette", batches: 5, per_batch: 20, quantity: 100 }], received_by: "x" };
  assert.deepEqual(said("delivery_note", f), []);
  assert.deepEqual(said("delivery_note", { ...f, received_by: null }), ["Personne n'a signé pour la réception."]);
});
test("weighing slips", () => {
  assert.deepEqual(said("weighing_slip", { number: "T-1", weight_1_kg: 15000, weight_2_kg: 29000, net_kg: 14000 }), []);
  assert.match(said("weighing_slip", { number: "T-2", weight_1_kg: 48000, weight_2_kg: 0, net_kg: 0 })[0], /pesé qu'une fois/);
});
