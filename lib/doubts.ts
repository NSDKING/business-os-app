// The approval screen (P-039) asks about the doubtful figures instead of showing the whole sheet.
// Pure functions: they turn the sheet's failed sums and the AI's own questions into "which figure is right?" questions.
import { CALC, num, roomNo, sheetChecks, type Fields, type Problem, type Row } from "./sheetChecks";

export type Question = { cell: string; read: number; other: number | null; ai?: string };
export type Doubts = { questions: Question[]; asks: string[] }; // asks: questions of the AI that name no figure we can find

const part = (id: string) => { const m = /^(\w+):(\d+)\.(\w+)$/.exec(id); return m ? { table: m[1], i: Number(m[2]), col: m[3] } : null; };
export function getCell(f: Fields, id: string): unknown {
  const p = part(id); if (!p) return f[id];
  return Array.isArray(f[p.table]) ? ((f[p.table] as Row[])[p.i] ?? {})[p.col] : undefined;
}
export function setCell(f: Fields, id: string, v: unknown): Fields {
  const p = part(id); if (!p) return { ...f, [id]: v };
  if (!Array.isArray(f[p.table])) return f;
  return { ...f, [p.table]: (f[p.table] as Row[]).map((r, i) => (i === p.i ? { ...r, [p.col]: v } : r)) };
}

// Handwriting is misread one digit at a time: every figure one changed digit away.
function oneDigitAway(v: number): number[] {
  if (!Number.isInteger(v) || v < 0) return [];
  const s = String(v); const out = new Set<number>();
  for (let i = 0; i < s.length; i++) for (let d = 0; d <= 9; d++) { if (i === 0 && d === 0 && s.length > 1) continue; out.add(Number(s.slice(0, i) + d + s.slice(i + 1))); }
  out.delete(v); return [...out];
}

// Failed sums that share a figure belong together.
function groups(problems: Problem[]): Problem[][] {
  const out: Problem[][] = [];
  for (const p of problems) {
    const hit = out.filter((g) => g.some((q) => q.cells.some((c) => p.cells.includes(c))));
    const merged = [p, ...hit.flat()];
    for (const g of hit) out.splice(out.indexOf(g), 1);
    out.push(merged);
  }
  return out;
}

// Every figure of the sheet that plays a part in these failed sums: changing it by one changes what they say.
// (A check lists only the cells it colours, e.g. the total and not the 20 rooms added up.)
function involved(type: string, f: Fields, prev: Fields | null, group: Problem[]): string[] {
  const said = new Set(group.map((p) => p.text)); const out: string[] = [];
  const all = Object.entries(f).flatMap(([k, x]) => (Array.isArray(x) ? x.flatMap((r, i) => (r && typeof r === "object" ? Object.keys(r).map((c) => `${k}:${i}.${c}`) : [])) : [k]));
  for (const cell of all) {
    const v = num(getCell(f, cell)); if (v == null) continue;
    const now = new Set(sheetChecks(type, setCell(f, cell, v + 1), prev).map((p) => p.text));
    if ([...said].some((t) => !now.has(t))) out.push(cell);
  }
  return out;
}

// The one figure whose one-digit change settles the most failed sums, or null when another figure would explain them as well:
// better to show the sum than to suggest a wrong figure.
function onlyFix(type: string, f: Fields, prev: Fields | null, group: Problem[], total: number, skip: Set<string>): { cell: string; value: number } | null {
  let best = total, found: { cell: string; value: number }[] = [];
  for (const cell of involved(type, f, prev, group)) {
    const v = num(getCell(f, cell)) as number;
    for (const value of oneDigitAway(v)) {
      const left = sheetChecks(type, setCell(f, cell, value), prev).length;
      if (left < best) { best = left; found = [{ cell, value }]; } else if (left === best && left < total) found.push({ cell, value });
    }
  }
  return found.length === 1 && !skip.has(found[0].cell) ? found[0] : null;
}

// "M. François" stays "M. François"; "Marc Ndi" becomes "Marc".
export const shortName = (s: string) => { const w = s.trim().split(/\s+/); return /^(m|mr|mme|mlle|dr)\.?$/i.test(w[0]) && w[1] ? `${w[0]} ${w[1]}` : w[0]; };
const numbers = (s: string) => (s.match(/\d[\d\u202f\u00a0 ]*\d|\d/g) ?? []).map((x) => Number(x.replace(/\D/g, "")));
function cellsWith(f: Fields, v: number): string[] {
  const out: string[] = [];
  for (const [k, x] of Object.entries(f)) {
    if (Array.isArray(x)) x.forEach((r, i) => { if (r && typeof r === "object") for (const [c, y] of Object.entries(r)) if (num(y) === v) out.push(`${k}:${i}.${c}`); });
    else if (num(x) === v) out.push(k);
  }
  return out;
}

export function findDoubts(type: string | undefined, fields: Fields, prev: Fields | null, aiQuestions: string[]): Doubts {
  const questions: Question[] = []; const asks: string[] = [];
  let f = fields;
  if (type) for (let round = 0; round < 6; round++) {
    const problems = sheetChecks(type, f, prev); if (!problems.length) break;
    let moved = false;
    for (const g of groups(problems)) {
      const fix = onlyFix(type, f, prev, g, sheetChecks(type, f, prev).length, new Set(questions.map((q) => q.cell)));
      if (!fix) continue;
      questions.push({ cell: fix.cell, read: num(getCell(fields, fix.cell)) as number, other: fix.value });
      f = setCell(f, fix.cell, fix.value); moved = true;
    }
    if (!moved) break;
  }
  for (const q of aiQuestions.filter((x) => !x.startsWith(CALC))) {
    const ns = numbers(q);
    if (questions.some((x) => ns.includes(x.read))) continue; // the same doubt, already asked from the sums
    const alt = /(\d[\d\u202f\u00a0 ]*)\s+ou\s+(\d[\d\u202f\u00a0 ]*)/i.exec(q);
    const pair = alt ? [alt[1], alt[2]].map((x) => Number(x.replace(/\D/g, ""))) : null;
    const hits = pair ? pair.flatMap((v) => cellsWith(fields, v).map((cell) => ({ cell, v }))) : [];
    if (pair && hits.length === 1 && !questions.some((x) => x.cell === hits[0].cell)) questions.push({ cell: hits[0].cell, read: hits[0].v, other: pair.find((v) => v !== hits[0].v) ?? null, ai: q });
    else asks.push(q);
  }
  return { questions, asks };
}

const SIZE: Record<string, string> = { G: "Gros œufs", M: "Œufs moyens", P: "Petits œufs", C: "Œufs cassés", PO: "Œufs PO" };
const SAID: Record<string, string> = { production: "production", closing_book: "fin dans le livre", closing_physical: "fin réelle", eggs_total: "total des œufs", opening: "au début", closing: "à la fin",
  eggs_8h: "œufs de 8 h", eggs_10h: "œufs de 10 h", eggs_12h: "œufs de 12 h", eggs_15h: "œufs de 15 h" };
// Where a figure is on the sheet: a name to say, and where to look on the photo.
export function where(f: Fields, id: string, label: (k: string) => string): { name: string; look: string } {
  const p = part(id); if (!p) return { name: label(id), look: "" };
  const r = ((f[p.table] as Row[]) ?? [])[p.i] ?? {};
  const row = p.table === "stock" ? { n: SIZE[String(r.size)] ?? `Œufs ${r.size}`, l: `ligne ${r.size}` }
    : p.table === "rooms" ? { n: `Salle ${roomNo(r.room) ?? r.room}`, l: `salle ${roomNo(r.room) ?? r.room}` }
    : p.table === "bandes" ? { n: `Bande ${r.bande}`, l: `bande ${r.bande}` }
    : p.table === "materials" ? { n: String(r.material), l: `ligne ${r.material}` }
    : p.table === "feeds" ? { n: `Aliment ${r.feed}`, l: `tableau Aliment, ligne ${r.feed}` }
    : p.table === "recipes" ? { n: `Recette ${r.feed}`, l: `recette ${r.feed}` }
    : p.table === "rows" && r.label ? { n: String(r.label), l: `ligne « ${r.label} »` }
    : p.table === "feed_stock" ? { n: `Aliment ${r.feed}`, l: `ligne ${r.feed}` } : { n: `Ligne ${p.i + 1}`, l: `ligne ${p.i + 1}` };
  return { name: `${row.n}, ${(SAID[p.col] ?? label(p.col)).toLowerCase()}`, look: `Sur la photo : ${row.l}, colonne « ${label(p.col)} »` };
}
