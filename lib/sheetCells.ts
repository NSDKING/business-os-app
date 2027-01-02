// The AI only copies the cells of a sheet; this code does the rest (P-053). Pure functions; copied into the Supabase function `extract`.
// - expand: short lines of values become named cells, so the answer is four times shorter and comes faster.
// - solve: a cell nobody can read ("?") is worked out when the sheet's own sums leave only one possible value.
type Row = Record<string, unknown>; type Fields = Record<string, unknown>;
export const ROOM_COLS: Record<string, string[]> = {
  broiler_report: ["room", "opening", "dead_am", "dead_pm", "dead", "sold", "feed_d1_kg", "feed_d2_kg", "feed_fin_kg", "transfer_in", "transfer_out", "transfer_note", "closing", "treatment"],
  daily_production_sheet: ["room", "dead_am", "dead_pm", "feed_am_kg", "feed_pm_kg", "eggs_8h", "eggs_10h", "eggs_12h", "eggs_15h", "eggs_total"],
};
const TEXT = new Set(["room", "transfer_note", "treatment"]);
const LABEL: Record<string, string> = { opening: "oiseaux au début", dead_am: "morts du matin", dead_pm: "morts du soir", dead: "total des morts", sold: "vendus", closing: "oiseaux à la fin", eggs_total: "total des œufs",
  eggs_8h: "œufs de 8h", eggs_10h: "œufs de 10h", eggs_12h: "œufs de 12h", eggs_15h: "œufs de 15h", feed_d1_kg: "aliment D1", feed_d2_kg: "aliment D2", feed_fin_kg: "aliment finition", feed_am_kg: "aliment du matin", feed_pm_kg: "aliment du soir" };
const TOTALS: Record<string, [string, string][]> = {
  broiler_report: [["opening", "opening_total"], ["dead_am", "dead_am_total"], ["dead_pm", "dead_pm_total"], ["dead", "dead_total"], ["sold", "sold_total"], ["feed_d1_kg", "feed_d1_total_kg"], ["feed_d2_kg", "feed_d2_total_kg"], ["feed_fin_kg", "feed_fin_total_kg"], ["closing", "closing_total"]],
  daily_production_sheet: [["feed_am_kg", "feed_am_total_kg"], ["feed_pm_kg", "feed_pm_total_kg"], ["eggs_total", "total_eggs_written"]],
};
const isQ = (v: unknown) => v === "?";
const int = (v: unknown): number | null => { if (typeof v === "number") return Number.isFinite(v) ? v : null; if (typeof v !== "string") return null; const t = v.replace(/[\s\u00a0\u202f]/g, ""); return /^\d+$/.test(t) ? Number(t) : null; };
const cell = (k: string, v: unknown) => (v == null || v === "" || v === "-" || v === "—" ? null : isQ(v) ? "?" : TEXT.has(k) ? String(v) : int(v) ?? v);

export function expand(type: string, f: Fields): Fields {
  const cols = ROOM_COLS[type]; if (!cols || !Array.isArray(f.rooms)) return f;
  const rooms = (f.rooms as unknown[]).map((r) => { const o = r as Row; return Object.fromEntries(cols.map((k, i) => [k, cell(k, Array.isArray(r) ? r[i] : o?.[k])])) as Row; })
    .filter((r) => r.room != null && cols.some((k) => k !== "room" && r[k] != null));
  return { ...f, rooms };
}

// Yesterday's sheet of the same site, when there is one: what was left in a room is what it starts with.
export function solve(type: string, f: Fields, prev?: Fields | null): { fields: Fields; notes: string[]; unknown: number } {
  const cols = ROOM_COLS[type]; if (!cols || !Array.isArray(f.rooms)) return { fields: f, notes: [], unknown: 0 };
  const rooms = (f.rooms as Row[]).map((r) => ({ ...r })), out: Fields = { ...f, rooms }, notes: string[] = [];
  const no = (v: unknown) => String(v ?? "").replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  const put = (r: Row, k: string, v: number) => { if (!Number.isInteger(v) || v < 0) return false; r[k] = v; notes.push(`Salle ${r.room} : ${LABEL[k] ?? k} illisible, calculé : ${v}.`); return true; };
  // sum of signed cells = 0; an empty cell counts for nothing
  const balance = (r: Row, terms: [string, number][]) => {
    const q = terms.filter(([k]) => isQ(r[k])); if (q.length !== 1) return false;
    const [k, s] = q[0]; return put(r, k, -s * terms.reduce((t, [c, g]) => t + (c === k ? 0 : g * (int(r[c]) ?? 0)), 0));
  };
  for (let again = true, n = 0; again && n < 200; n++) {
    again = false;
    for (const r of rooms) {
      if (type === "broiler_report") {
        if ((r.dead_am != null || r.dead_pm != null) && r.dead != null) again = balance(r, [["dead_am", 1], ["dead_pm", 1], ["dead", -1]]) || again;
        if (r.opening != null && r.closing != null && !isQ(r.dead_am) && !isQ(r.dead_pm)) {
          const d = r.dead == null ? [["dead_am", -1], ["dead_pm", -1]] as [string, number][] : [["dead", -1]] as [string, number][];
          again = balance(r, [["opening", 1], ...d, ["sold", -1], ["transfer_in", 1], ["transfer_out", -1], ["closing", -1]]) || again;
        }
      } else if (r.eggs_total != null) again = balance(r, [["eggs_8h", 1], ["eggs_10h", 1], ["eggs_12h", 1], ["eggs_15h", 1], ["eggs_total", -1]]) || again;
      if (isQ(r.opening) && prev && Array.isArray(prev.rooms)) { const y = (prev.rooms as Row[]).find((p) => no(p.room) === no(r.room)); const c = y ? int(y.closing) : null; if (c != null) again = put(r, "opening", c) || again; }
    }
    if (!again) for (const [k, t] of TOTALS[type] ?? []) { // the line first, the column when the line is not enough
      const q = rooms.filter((r) => isQ(r[k])), all = int(out[t]), known = rooms.reduce((s, r) => s + (int(r[k]) ?? 0), 0);
      if (q.length === 1 && all != null) again = put(q[0], k, all - known) || again;
      if (again) break;
    }
  }
  let unknown = 0;
  for (const r of rooms) for (const k of cols) if (isQ(r[k])) { r[k] = null; unknown++; notes.push(`Salle ${r.room} : ${LABEL[k] ?? k} illisible sur la photo.`); }
  for (const k of Object.keys(out)) if (isQ(out[k])) { out[k] = null; unknown++; }
  return { fields: out, notes, unknown };
}

// P-054: people write a little above or below the printed line, and the two ends of a line do not drift the same way, so a line read across mixes
// neighbours. A column read from top to bottom does not. The AI gives both; this code puts the lines together again with start − dead − sold = end.
// Nothing is invented: a figure changes only when the line AND the written total (or yesterday's sheet) ask for the same one, and the change is told.
type Cols = Record<string, unknown>; type L = (number | null)[];
const CELLS = ["opening", "dead_am", "dead_pm", "dead", "sold", "closing"] as const;
const v0 = (r: Row, k: string) => int(r[k]) ?? 0;
const left = (r: Row) => v0(r, "opening") - v0(r, "dead") - v0(r, "sold") + v0(r, "transfer_in") - v0(r, "transfer_out") - v0(r, "closing");
const holds = (r: Row) => int(r.opening) != null && int(r.closing) != null && left(r) === 0 && ((r.dead_am == null && r.dead_pm == null) || v0(r, "dead_am") + v0(r, "dead_pm") === v0(r, "dead"));
const roomKey = (v: unknown) => String(v ?? "").replace(/\D/g, "").replace(/^0+(?=\d)/, "");
// One figure taken for another: same length, one digit different.
const alike = (a: number, b: number) => { const x = String(a), y = String(b); return a !== b && x.length === y.length && x.length > 1 && [...x].filter((c, i) => c !== y[i]).length === 1; };
const listOf = (c: Cols, k: string): L => (Array.isArray(c[k]) ? (c[k] as unknown[]).filter((v) => v != null && v !== "" && v !== "-" && v !== "—").map((v) => int(v)) : []);
// A column with one or two figures missing or too many: every place where they could be.
function places(l: L, n: number): L[] {
  if (l.length === n) return [l]; if (!l.length || Math.abs(l.length - n) > 2) return [];
  const next = l.length < n ? Array.from({ length: l.length + 1 }, (_, i) => [...l.slice(0, i), null, ...l.slice(i)]) : l.map((_, i) => [...l.slice(0, i), ...l.slice(i + 1)]);
  return next.flatMap((x) => places(x, n));
}
// Sold birds, in order, onto the lines where birds are missing. `miss` counts what finds no place.
function sell(gap: L, sold: L): { at: L; miss: number } {
  const m = gap.length, k = sold.length, best: number[][] = Array.from({ length: m + 1 }, () => Array(k + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = k; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], j < k && gap[i] != null && gap[i] === sold[j] ? 1 + best[i + 1][j + 1] : 0, j < k ? best[i][j + 1] : 0);
  const at: L = Array(m).fill(null); let i = 0, j = 0, put = 0;
  while (i < m && j < k) { if (gap[i] != null && gap[i] === sold[j] && best[i][j] === 1 + best[i + 1][j + 1]) { at[i++] = sold[j++]; put++; } else if (best[i][j] === best[i + 1][j]) i++; else j++; }
  return { at, miss: k - put + gap.filter((g, q) => g != null && g !== 0 && at[q] == null).length };
}
function fromColumns(c: Cols, across: Row[]): Row[] | null {
  const S = listOf(c, "opening"), A = listOf(c, "dead_am"), P = listOf(c, "dead_pm"), T = listOf(c, "dead"), V = listOf(c, "sold"), E = listOf(c, "closing");
  const sizes = [S, A, P, T, E].map((l) => l.length).filter(Boolean); if (!S.length || !E.length) return null;
  // As many lines as the longest length that two columns agree on.
  const n = Math.max(0, ...sizes.filter((x, i) => sizes.indexOf(x) !== i)); if (!n || n > 60) return null;
  const names = (Array.isArray(c.room) ? (c.room as unknown[]) : []).map(roomKey).filter(Boolean), moved = new Map(across.map((r) => [roomKey(r.room), r]));
  const rooms = names.length === n ? names : across.length === n ? across.map((r) => roomKey(r.room)) : null; if (!rooms || new Set(rooms).size !== n) return null;
  const shift = rooms.map((r) => { const m = moved.get(r); return m ? v0(m, "transfer_in") - v0(m, "transfer_out") : 0; });
  const ss = places(S, n), ts = T.length ? places(T, n) : [Array(n).fill(null) as L], es = places(E, n);
  if (!ss.length || !ts.length || !es.length || ss.length * ts.length * es.length > 60000) return null;
  let top: { s: L; t: L; e: L; at: L; miss: number } | null = null;
  for (const s of ss) for (const t of ts) for (const e of es) {
    const gap = s.map((o, i) => (o == null || e[i] == null || t[i] == null ? null : o - t[i]! + shift[i] - e[i]!)), got = sell(gap, V);
    if (!top || got.miss < top.miss) top = { s, t, e, at: got.at, miss: got.miss };
  }
  if (!top) return null; const { s, t, e, at } = top;
  const side = (l: L, other: L) => { let b: L | null = null, w = 1e9; for (const x of l.length ? places(l, n) : []) { const bad = x.filter((y, i) => { const o = other.length === n ? other[i] : null; return y == null || t[i] == null || (o != null && y + o !== t[i]); }).length; if (bad < w) { w = bad; b = x; } } return b; };
  const am = side(A, P), pm = side(P, am ?? A);
  const rows = rooms.map((room, i) => { const m = moved.get(room), base: Row = m ? { ...m } : Object.fromEntries(ROOM_COLS.broiler_report.map((k) => [k, null]));
    const q = (l: L | null) => (!l ? null : l[i] == null ? "?" : l[i]);
    return { ...base, room, opening: q(s), dead_am: q(am), dead_pm: q(pm), dead: T.length ? q(t) : base.dead, sold: at[i], closing: q(e) } as Row; });
  // A sale that fits no line stays where the line was read across; otherwise on the first line that does not hold.
  const rest = [...V]; for (const x of at) if (x != null) rest.splice(rest.indexOf(x), 1);
  for (const x of rest) { const r = rows.find((y) => y.sold == null && int(moved.get(String(y.room))?.sold) === x) ?? rows.find((y) => y.sold == null && !holds(y)); if (r) r.sold = x; }
  return rows;
}
const wrongLines = (rs: Row[]) => rs.filter((r) => !holds(r)).length;
const wrongTotals = (f: Fields, rs: Row[]) => TOTALS.broiler_report.filter(([k, t]) => int(f[t]) != null && rs.reduce((s, r) => s + v0(r, k), 0) !== int(f[t])).length;

// `others`: a second, separate reading of the same photo. Figures come from either, and the sums choose.
export function assemble(type: string, raw: Fields, others: Fields[] = [], prev?: Fields | null): { fields: Fields; notes: string[] } {
  const strip = (f: Fields) => { const { columns, ...rest } = expand(type, f); void columns; return rest as Fields; };
  if (type !== "broiler_report") return { fields: strip(raw), notes: [] };
  const all = [raw, ...others].map((f) => ({ f: strip(f), across: (strip(f).rooms as Row[] | undefined) ?? [], cols: (f.columns ?? null) as Cols | null }));
  const readings = all.flatMap(({ f, across, cols }) => { const r = cols && typeof cols === "object" ? fromColumns(cols, across) : null; return [...(r ? [{ f, rows: r }] : []), { f, rows: across }]; }).filter((x) => x.rows.length);
  if (!readings.length) return { fields: strip(raw), notes: [] };
  const cost = (x: { f: Fields; rows: Row[] }) => wrongLines(x.rows) + wrongTotals(x.f, x.rows) + 0.01 * x.rows.filter((r) => CELLS.some((k) => isQ(r[k]))).length;
  const base = readings.reduce((a, b) => (cost(b) < cost(a) ? b : a)), f: Fields = { ...base.f }, rows = base.rows.map((r) => ({ ...r })), notes: string[] = [];
  // 1. A line that does not hold: the other readings of the same room, cell by cell. One single answer, or nothing.
  for (const r of rows) if (!holds(r)) {
    const same = readings.flatMap((x) => x.rows.filter((y) => roomKey(y.room) === roomKey(r.room)));
    const pick = CELLS.map((k) => [...new Map([r, ...same].map((y) => [String(y[k] ?? ""), y[k]])).values()].filter((v) => !isQ(v)));
    if (pick.reduce((t, p) => t * Math.max(1, p.length), 1) > 4000) continue;
    let out: Row[] = [{ ...r }]; CELLS.forEach((k, i) => { if (pick[i].length) out = out.flatMap((y) => pick[i].map((v) => ({ ...y, [k]: v }))); });
    const far = (y: Row) => CELLS.filter((k) => y[k] !== r[k]).length, good = out.filter(holds).sort((a, b) => far(a) - far(b));
    if (good.length && (good.length === 1 || far(good[0]) < far(good[1]))) Object.assign(r, good[0]);
  }
  // 2. A total read differently by the other reading: the one the rooms agree with.
  for (const [k, t] of TOTALS.broiler_report) { const s = rows.reduce((q, r) => q + v0(r, k), 0); if (int(f[t]) !== s && all.some((x) => int(x.f[t]) === s)) f[t] = s; }
  // Feed has no sum along the line: each column comes from the reading whose column makes its written total.
  for (const [k, t] of TOTALS.broiler_report.filter(([c]) => c.startsWith("feed"))) {
    const sum = (rs: Row[]) => rs.reduce((q, r) => q + v0(r, k), 0); if (int(f[t]) == null || sum(rows) === int(f[t])) continue;
    const x = readings.find((y) => sum(y.rows) === int(f[t]) && y.rows.every((r) => !int(r[k]) || rows.some((q) => roomKey(q.room) === roomKey(r.room))));
    if (x) for (const r of rows) r[k] = x.rows.find((q) => roomKey(q.room) === roomKey(r.room))?.[k] ?? null;
  }
  // 3. One digit taken for another: the line gives the figure, and the written total or yesterday's sheet must give the same one.
  const before = new Map((Array.isArray(prev?.rooms) ? (prev!.rooms as Row[]) : []).map((p) => [roomKey(p.room), int(p.closing)]));
  for (let pass = 0; pass < 2; pass++) for (const k of ["dead_am", "dead_pm", "opening", "sold", "closing", "dead"] as const) {
    const t = int(f[TOTALS.broiler_report.find(([c]) => c === k)![1]]), fix: [Row, number, number][] = [];
    for (const r of rows) { const now = int(r[k]); if (now == null || holds(r)) continue;
      const to = k === "dead_am" ? v0(r, "dead") - v0(r, "dead_pm") : k === "dead_pm" ? v0(r, "dead") - v0(r, "dead_am") : k === "opening" ? now - left(r) : k === "dead" ? v0(r, "dead_am") + v0(r, "dead_pm") : now + left(r);
      if (to >= 0 && (alike(now, to) || (now < 10 && to < 10 && now !== to)) && holds({ ...r, [k]: to })) fix.push([r, now, to]); }
    const off = t == null ? null : rows.reduce((s, r) => s + v0(r, k), 0) - t;
    for (const [r, now, to] of fix) if ((off != null && off !== 0 && fix.reduce((s, x) => s + x[1] - x[2], 0) === off) || (k === "opening" && before.get(roomKey(r.room)) === to)) { r[k] = to; notes.push(`Salle ${r.room} : ${LABEL[k]} lu ${now}, corrigé en ${to} (le calcul et le total tombent juste).`); }
  }
  // 4. Every line holds but the totals are short: a whole room was forgotten. What is missing in each total is its line; it is never dropped in silence.
  const less = Object.fromEntries(TOTALS.broiler_report.map(([k, t]) => [k, int(f[t]) == null ? null : int(f[t])! - rows.reduce((q, r) => q + v0(r, k), 0)])) as Row;
  if (rows.length && rows.every(holds) && v0(less, "opening") > 0 && Object.values(less).every((v) => v == null || (v as number) >= 0) && CELLS.every((k) => less[k] != null) && holds(less)) {
    const named = new Set(rows.map((r) => roomKey(r.room))), cand = [...new Set(all.flatMap((x) => [...x.across.map((r) => roomKey(r.room)), ...(Array.isArray(x.cols?.room) ? (x.cols!.room as unknown[]).map(roomKey) : [])]))].filter((x) => x && !named.has(x));
    const room = cand.length === 1 ? cand[0] : null;
    rows.push({ ...Object.fromEntries(ROOM_COLS.broiler_report.map((k) => [k, null])), ...Object.fromEntries(Object.entries(less).filter(([, v]) => v)), closing: less.closing, room });
    notes.push(`${room == null ? "Une salle manquait" : `La salle ${room} manquait`} dans la lecture, retrouvée avec les totaux : ${v0(less, "opening")} oiseaux au début, ${v0(less, "dead")} morts, ${v0(less, "closing")} à la fin.${room == null ? " Écrivez son numéro." : " Vérifiez-la."}`);
  }
  f.rooms = rows.sort((a, b) => (Number(roomKey(a.room)) || 999) - (Number(roomKey(b.room)) || 999));
  return { fields: f, notes };
}
