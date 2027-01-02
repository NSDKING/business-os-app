type Fields = Record<string, unknown>;
// What changed between two versions, in words: "Salle 15, début : 1 205 → 1 175".
export function changes(a: Fields, b: Fields, label: (k: string) => string): string[] {
  const say = (v: unknown) => (v == null || v === "" ? "vide" : typeof v === "number" ? v.toLocaleString("fr-FR") : String(v)), out: string[] = [];
  const rowName = (r: Record<string, unknown>, i: number) => r.room != null ? `Salle ${r.room}` : String(r.feed ?? r.name ?? r.size ?? r.material ?? r.item ?? `Ligne ${i + 1}`), same = (x: unknown, y: unknown) => (x ?? "") === (y ?? "") || JSON.stringify(x) === JSON.stringify(y);
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k], y = b[k];
    if (Array.isArray(x) || Array.isArray(y)) {
      const A = (Array.isArray(x) ? x : []) as Record<string, unknown>[], B = (Array.isArray(y) ? y : []) as Record<string, unknown>[];
      if ([...A, ...B].some((r) => !r || typeof r !== "object")) { if (!same(x, y)) out.push(`${label(k)} : changé`); continue; }
      const nameA = A.map(rowName), nameB = B.map(rowName), byName = new Set(nameA).size === A.length && new Set(nameB).size === B.length;
      const pair = (i: number) => (byName ? A[nameA.indexOf(nameB[i])] : A[i]);
      B.forEach((r, i) => { const o = pair(i); if (!o) return void out.push(`${nameB[i]} : ajoutée`); for (const c of new Set([...Object.keys(o), ...Object.keys(r)])) if (!same(o[c], r[c])) out.push(`${nameB[i]}, ${label(c).toLowerCase()} : ${say(o[c])} → ${say(r[c])}`); });
      (byName ? nameA.filter((n) => !nameB.includes(n)) : nameA.slice(B.length)).forEach((n) => out.push(`${n} : enlevée`));
    } else if (!same(x, y)) out.push(`${label(k)} : ${say(x)} → ${say(y)}`);
  }
  return out;
}
