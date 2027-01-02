// Supplier papers (P-042). Same shapes as real ones; names, numbers and amounts are invented. Run: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { arrived, findPrevious, missingOn, sheetChecks, truckLoad, type Fields } from "../lib/sheetChecks";
import { findDoubts } from "../lib/doubts";
import "./offline.test";
import "./pendingCash.test";
import "./chat.test";
import "./cells.test";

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

// P-044
const sheet: Fields = { date: "12/09/2026", site: "Usine", days: [{ day: 1, date: "12/09/2026" }, { day: 2, date: null }], rows: [
  { day: 1, name: "ALPHA", arrived: "7h46" }, { day: 1, name: "BETA", arrived: "8h30" }, { day: 2, name: "Alpha", arrived: "7h30" }] };
test("attendance over several days", () => {
  assert.deepEqual(said("attendance_sheet", sheet), []);
  assert.deepEqual(missingOn(sheet, 1), []); assert.deepEqual(missingOn(sheet, 2), ["BETA"]);
  const dated = (d: string) => ({ ...sheet, days: [{ day: 1, date: "12/09/2026" }, { day: 2, date: d }] });
  assert.deepEqual(said("attendance_sheet", dated("14/09/2026")), []);
  assert.match(said("attendance_sheet", dated("12/09/2026"))[0], /ne vient pas après/);
  assert.match(said("attendance_sheet", { ...sheet, rows: [{ day: 1, name: "ALPHA" }, { day: 1, name: "alpha" }] })[0], /deux fois/);
});
test("the same attendance twice, but not another team on the same day", () => {
  assert.equal(findPrevious(sheet, [sheet], "attendance_sheet"), sheet);
  assert.equal(findPrevious({ ...sheet, rows: [{ day: 1, name: "GAMMA" }] }, [sheet], "attendance_sheet"), null);
  const old: Fields = { date: "12/09/2026", present: 1, absent: 0, rows: [{ name: "Beta", status: "présent" }] };
  assert.equal(findPrevious(sheet, [old], "attendance_sheet"), old); assert.deepEqual(said("attendance_sheet", old), []);
});
const power: Fields = { supplier: "Eneo", number: "9001", date: "02/11/2025", previous_index: 1000.71, current_index: 1500.5, coef: 1, kwh: 499.79, rate_fcfa: 100, ht_fcfa: 49979, vat_fcfa: 9621, total_fcfa: 59600, arrears_fcfa: 0, due_fcfa: 59600,
  history: [{ month: "09/2025", kwh: 600 }, { month: "08/2025", kwh: 650 }, { month: "07/2025", kwh: 700 }] };
test("an electricity bill", () => {
  assert.deepEqual(said("utility_bill", power), []);
  assert.match(said("utility_bill", { ...power, current_index: 1600.5 })[0], /599,79 kWh/);
  assert.match(said("utility_bill", { ...power, due_fcfa: 69600 })[0], /à payer/);
  assert.match(said("utility_bill", { ...power, history: [{ kwh: 300 }, { kwh: 300 }, { kwh: 300 }] })[0], /67 % de plus/);
});
test("a truck's ticket against its notes", () => {
  const slip: Fields = { number: "T-9", date: "04/08/2026", vehicle: "LT 000 XX", net_kg: 14000 };
  const note = (number: string, quantity: number, item = "SOJA 50 KG", vehicle = "LT-000-XX"): Fields => ({ number, date: "04/08/2026", from: "Usine", vehicle, lines: [{ item, quantity }] });
  const one = truckLoad("weighing_slip", slip, [], [note("1", 200)])!;
  assert.equal(one.gap, 4000); assert.equal(one.ok, false);
  const two = truckLoad("weighing_slip", slip, [], [note("1", 200), note("1", 200), note("2", 160, "POUSSIN 25 Kg"), note("3", 90, "SOJA", "CE 1")])!;
  assert.equal(two.kg, 14000); assert.equal(two.ok, true); assert.deepEqual(two.notes, ["1", "2"]);
  assert.equal(truckLoad("delivery_note", note("1", 280), [slip], [])!.ok, true);
  assert.equal(truckLoad("weighing_slip", { ...slip, net_kg: 0 }, [], [note("1", 200)])!.gap, null);
  assert.equal(truckLoad("weighing_slip", { ...slip, vehicle: null }, [], []), null);
});

test("the cash book", () => {
  const f: Fields = { date: "28/12/2026", opening_fcfa: 1000, rows: [{ label: "Vente", in_fcfa: 300, balance_fcfa: 1300 }, { label: "Transport", out_fcfa: 50, balance_fcfa: 1250 }], closing_fcfa: 1250 };
  assert.deepEqual(said("cash_sheet", f), []);
  assert.deepEqual(said("cash_sheet", { ...f, closing_fcfa: 1200 }), ["En tout, il devrait rester 1 250 F, le cahier dit 1 200."]);
  const wrong = { ...f, rows: [{ label: "Vente", in_fcfa: 800, balance_fcfa: 1300 }, { label: "Transport", out_fcfa: 50, balance_fcfa: 1250 }] };
  assert.deepEqual(findDoubts("cash_sheet", wrong, null, []).questions.map((q) => [q.cell, q.other]), [["rows:0.in_fcfa", 300]]);
  assert.deepEqual(said("cash_sheet", { rows: [{ label: "x", out_fcfa: 5 }] }), []);
});
