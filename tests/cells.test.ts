// Cells of a sheet worked out by code (P-053). Figures are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { assemble, expand, solve } from "../lib/sheetCells";
import { changes } from "../lib/changes";

const B = "broiler_report"; type R = Record<string, unknown>;
const line = (room: number, o: unknown, am: unknown, pm: unknown, d: unknown, s: unknown, fin: unknown, c: unknown) => [room, o, am, pm, d, s, null, null, fin, null, null, null, c, null];
const sheet = (...rooms: unknown[]) => expand(B, { rooms, closing_total: 1498, opening_total: 1500 });

test("short lines become named cells; old answers still work", () => {
  const f = sheet(line(1, "1 000", "02", "", 2, null, 100, 998), line(2, null, null, null, null, null, null, null)); const r = (f.rooms as R[]);
  assert.equal(r.length, 1); assert.deepEqual([r[0].room, r[0].opening, r[0].dead_am, r[0].dead_pm, r[0].closing, r[0].treatment], ["1", 1000, 2, null, 998, null]);
  assert.equal((expand(B, { rooms: [{ room: "4", opening: 10, closing: 9 }] }).rooms as R[])[0].opening, 10);
  assert.deepEqual(expand("payment", { amount_fcfa: 5 }), { amount_fcfa: 5 });
});
test("one unreadable cell is worked out from the line", () => {
  for (const [i, k, v] of [[1, "opening", 1000], [2, "dead_am", 3], [4, "dead", 5], [5, "sold", 20], [12, "closing", 975]] as const) {
    const l = line(1, 1000, 3, 2, 5, 20, 100, 975); l[i] = "?"; const s = solve(B, expand(B, { rooms: [l] }));
    assert.equal((s.fields.rooms as R[])[0][k], v, k); assert.equal(s.unknown, 0); assert.equal(s.notes.length, 1);
  }
});
test("yesterday and the totals help; otherwise it stays empty, never guessed", () => {
  const f = sheet(line(1, "?", 1, 1, 2, null, 50, "?"), line(2, 500, 0, 0, 0, null, 50, 500));
  const s = solve(B, f); assert.deepEqual([(s.fields.rooms as R[])[0].opening, (s.fields.rooms as R[])[0].closing], [1000, 998]); // 1500 − 500
  const g = expand(B, { rooms: [line(1, "?", 1, 1, 2, null, 50, "?")] });
  assert.equal(solve(B, g).unknown, 2); assert.equal((solve(B, g).fields.rooms as R[])[0].closing, null);
  assert.equal((solve(B, g, { rooms: [{ room: "01", closing: 800 }] }).fields.rooms as R[])[0].closing, 798);
});
test("a wrong sum on the paper is left as written", () => {
  const s = solve(B, expand(B, { rooms: [line(1, 100, 1, 1, 9, null, null, 50)] }));
  assert.deepEqual([(s.fields.rooms as R[])[0].dead, (s.fields.rooms as R[])[0].closing, s.notes.length], [9, 50, 0]);
  const neg = solve(B, expand(B, { rooms: [line(1, 100, 1, 1, 2, "?", null, 150)] })); assert.equal(neg.unknown, 1); // would be negative
});

// P-054: invented figures, in the shape of a sheet where the writing drifts off the lines.
const T = [[3, 15, 2, 1, 3, 2, 10], [4, 1840, 5, 6, 11, 29, 1800], [5, 962, 1, 2, 3, null, 959], [8, 2310, 0, 7, 7, 103, 2200], [9, 745, 4, 4, 8, null, 737], [12, 5100, 9, 8, 17, null, 5083]];
const tot = (i: number) => T.reduce((s, r) => s + (r[i] ?? 0), 0);
const TOT = { opening_total: tot(1), dead_am_total: tot(2), dead_pm_total: tot(3), dead_total: tot(4), sold_total: tot(5), closing_total: tot(6) };
const C = () => ({ room: T.map((r) => String(r[0])), opening: T.map((r) => r[1]), dead_am: T.map((r) => r[2]), dead_pm: T.map((r) => r[3]), dead: T.map((r) => r[4]), sold: T.map((r) => r[5]).filter((x) => x != null), closing: T.map((r) => r[6]) }) as Record<string, unknown[]>;
// Read across: room 3 forgotten, so every end and every sale is one line too low.
const shifted = () => T.slice(1).map((r, i) => line(r[0]!, r[1], r[2], r[3], r[4], T[i][5], 50, T[i][6]));
const got = (f: R) => (f.rooms as R[]).map((r) => [Number(r.room), r.opening, r.dead_am, r.dead_pm, r.dead, r.sold, r.closing]);
test("columns put a shifted sheet back, with the forgotten room", () => {
  const a = assemble(B, { ...TOT, columns: C(), rooms: shifted() }); assert.deepEqual(got(a.fields), T); assert.equal("columns" in a.fields, false); assert.equal(a.notes.length, 0);
});
test("a column with a figure missing leaves a hole that the line fills", () => {
  for (const k of ["opening", "dead", "closing"]) for (const i of [0, 2, 5]) { const c = C(); c[k].splice(i, 1); const s = solve(B, assemble(B, { ...TOT, columns: c, rooms: shifted() }).fields); assert.deepEqual(got(s.fields), T, k + i); assert.equal(s.unknown, 0); }
});
test("one digit misread: corrected and told when line and total agree", () => {
  const c = C(); c.opening[4] = 795; const a = assemble(B, { ...TOT, columns: c, rooms: [] }); assert.deepEqual(got(a.fields), T); assert.match(a.notes[0], /795, corrigé en 745/);
});
test("a mistake on the paper stays as written", () => {
  const c = C(); c.opening[4] = 795; const a = assemble(B, { ...TOT, opening_total: TOT.opening_total + 50, columns: c, rooms: [] }); assert.equal(got(a.fields)[4][1], 795); assert.equal(a.notes.length, 0);
});
test("a second reading settles what the first got wrong; without columns nothing breaks", () => {
  const c = C(); c.opening[1] = 1310; c.closing[3] = 2700; const a = assemble(B, { ...TOT, columns: c, rooms: shifted() }, [{ ...TOT, columns: C(), rooms: shifted() }]); assert.deepEqual(got(a.fields), T);
  assert.equal(got(assemble(B, { ...TOT, rooms: shifted() }).fields).length, 5); assert.deepEqual(assemble("payment", { amount_fcfa: 5 }).fields, { amount_fcfa: 5 });
});
test("a room forgotten everywhere comes back from the totals, and is said", () => {
  const rows = T.filter((r) => r[0] !== 8).map((r) => line(r[0]!, r[1], r[2], r[3], r[4], r[5], null, r[6])); const a = assemble(B, { ...TOT, rooms: rows });
  const r = (a.fields.rooms as R[]).at(-1)!; assert.deepEqual([r.room, r.opening, r.dead, r.sold, r.closing], [null, 2310, 7, 103, 2200]); assert.match(a.notes[0], /Une salle manquait/);
  assert.equal((assemble(B, { ...TOT, columns: { room: C().room }, rooms: rows }).fields.rooms as R[])[3].room, "8");
});
test("history says what changed, in words", () => {
  const a = { date: "01/02/2027", rooms: [{ room: "4", opening: 1205, sold: null }, { room: "5", opening: 10 }] }, b = { date: "02/02/2027", rooms: [{ room: "3", opening: 7 }, { room: "4", opening: 1175, sold: 2 }] };
  assert.deepEqual(changes(a, b, (k) => ({ date: "Date", opening: "Début", sold: "Vendus" }[k] ?? k)).map((x) => x.replace(/[\u202f\u00a0]/g, " ")), ["Date : 01/02/2027 → 02/02/2027", "Salle 3 : ajoutée", "Salle 4, début : 1 205 → 1 175", "Salle 4, vendus : vide → 2", "Salle 5 : enlevée"]);
});
