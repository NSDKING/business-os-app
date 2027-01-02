// Cells of a sheet worked out by code (P-053). Figures are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { expand, solve } from "../lib/sheetCells";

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
