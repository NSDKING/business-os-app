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
