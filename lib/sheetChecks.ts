// Checks for the farm's two daily sheets (P-036): the layer production sheet and the broiler report.
// Pure functions with no imports. The same file is copied into the Supabase function `extract`,
// so the doubts saved with a draft and the orange cells on the review screen come from one set of rules.
export type Row = Record<string, unknown>;
export type Fields = Record<string, unknown>;
// cells: "rooms:3.eggs_total" for a table cell, "total_eggs_written" for a single value
export type Problem = { text: string; cells: string[] };

export const SHEET_TYPES = ["daily_production_sheet", "broiler_report", "feed_mill_report", "supplier_invoice", "delivery_note", "weighing_slip", "utility_bill", "attendance_sheet", "cash_sheet"];
// Papers that carry their own number (P-042). "Previous" is then the same paper, already saved: it must not count twice.
export const NUMBERED = ["supplier_invoice", "delivery_note", "weighing_slip", "utility_bill"];
// Feed bags on the farm's sheets weigh 50 kg (2 100 kg of layer feed = 42 bags on 18/11/2026).
export const BAG_KG = 50;
// Doubts found by these checks are saved on the draft with this prefix, so the review screen can
// replace them with its live checks while someone corrects the figures.
export const CALC = "Calcul · ";

export function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    const s = v.replace(/[\s  ]/g, "");
    if (/^[+-]?\d+$/.test(s)) return Number(s);
  }
  return null;
}

// On the farm's sheets "378,22" means 378 trays and 22 eggs (trays of 30), not 378.22 trays.
export function eggsFromTrays(v: unknown): number | null {
  if (typeof v === "number") return Number.isInteger(v) ? v * 30 : eggsFromTrays(String(v));
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  const eggs = /^(\d+)\s*(?:œufs?|oeufs?)\.?$/.exec(s);
  if (eggs) return Number(eggs[1]);
  const m = /^(\d+)(?:\s*[,.]\s*(\d{1,2}))?\s*(?:pl\w*|alv\w*)?\.?$/.exec(s);
  if (!m) return null;
  const rest = m[2] ? Number(m[2]) : 0;
  return rest < 30 ? Number(m[1]) * 30 + rest : null;
}

export function roomNo(v: unknown): number | null {
  const m = /(\d+)/.exec(String(v ?? ""));
  return m ? Number(m[1]) : null;
}

// "4 à 6" → 4, 5, 6 ; "17 et 18" → 17, 18
export function bandeRooms(label: unknown): number[] {
  const s = String(label ?? "");
  const ns = (s.match(/\d+/g) ?? []).map(Number);
  if (ns.length === 2 && /\d\s*(?:à|a|au|-|–)\s*\d/i.test(s) && Math.abs(ns[1] - ns[0]) <= 40) {
    const out: number[] = [];
    for (let i = Math.min(ns[0], ns[1]); i <= Math.max(ns[0], ns[1]); i++) out.push(i);
    return out;
  }
  return ns;
}

// "20/11/2026" → day number, to compare dates whatever the zero padding
export function dayOf(d: unknown): number | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(d ?? "").trim());
  return m ? Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])) / 86400000 : null;
}
const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();
const code = (v: unknown) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
// Two suppliers, or two sites, may both have a paper number 51.
const who = (f: Fields) => code(f.supplier ?? f.from ?? f.weighed_by);

// Yesterday's sheet of the same site among approved ones (any order).
// The feed mill writes a report when it produces, not every day (P-041): there, the latest one of the 8 days before.
export function findPrevious(f: Fields, candidates: Fields[], type?: string): Fields | null {
  if (type && NUMBERED.includes(type)) {
    const no = code(f.number);
    return no ? candidates.find((c) => code(c.number) === no && who(c) === who(f)) ?? null : null;
  }
  // Attendance (P-044): a sheet already saved that holds one of the same people on one of the same days.
  if (type === "attendance_sheet") {
    const mine = new Set(attendance(f).filter((a) => a.on != null).map((a) => `${a.on} ${a.who}`));
    return candidates.find((c) => attendance(c).some((a) => mine.has(`${a.on} ${a.who}`))) ?? null;
  }
  const day = dayOf(f.date);
  if (day == null) return null;
  if (type === "feed_mill_report") {
    const near = candidates.filter((c) => { const d = dayOf(c.date); return d != null && d < day && d >= day - 8 && norm(c.site) === norm(f.site); });
    return near.sort((a, b) => (dayOf(b.date) ?? 0) - (dayOf(a.date) ?? 0))[0] ?? null;
  }
  return candidates.find((c) => dayOf(c.date) === day - 1 && norm(c.site) === norm(f.site)) ?? null;
}

const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter((x): x is Row => !!x && typeof x === "object" && !Array.isArray(x)) : []);
const fmt = (v: number) => Math.round(v).toLocaleString("fr-FR");
const total = (xs: (number | null)[]) => xs.reduce<number>((a, x) => a + (x ?? 0), 0);
const complete = (xs: (number | null)[]): xs is number[] => xs.every((x) => x != null);
const signed = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "") + fmt(Math.abs(v));

type Add = (text: string, ...cells: string[]) => void;

function feedStock(f: Fields, add: Add) {
  rows(f.feed_stock).forEach((r, i) => {
    const o = num(r.opening), rc = num(r.received) ?? 0, u = num(r.used) ?? 0, mv = num(r.moved) ?? 0;
    const book = num(r.closing_book) ?? num(r.closing), ph = num(r.closing_physical), g = num(r.gap);
    const end = book ?? ph;
    const endKey = num(r.closing_book) != null ? "closing_book" : num(r.closing) != null ? "closing" : "closing_physical";
    const calc = (o ?? 0) + rc - u - mv;
    if (o != null && end != null && calc !== end)
      add(`Aliment ${r.feed} : ${fmt(o)}${rc ? ` + ${fmt(rc)} reçus` : ""} − ${fmt(u)} utilisés${mv ? ` − ${fmt(mv)} transférés` : ""} = ${fmt(calc)} sacs, la fiche dit ${fmt(end)}.`,
        `feed_stock:${i}.${endKey}`, `feed_stock:${i}.used`);
    if (book != null && ph != null && g != null && ph - book !== g)
      add(`Aliment ${r.feed} : écart ${fmt(ph)} − ${fmt(book)} = ${fmt(ph - book)}, la fiche dit ${fmt(g)}.`, `feed_stock:${i}.gap`);
  });
}

function feedSinceYesterday(f: Fields, prev: Fields, add: Add) {
  const before = rows(prev.feed_stock);
  rows(f.feed_stock).forEach((r, i) => {
    const y = before.find((p) => norm(p.feed) === norm(r.feed));
    const left = y ? num(y.closing_physical) ?? num(y.closing_book) ?? num(y.closing) : null;
    const o = num(r.opening);
    if (left != null && o != null && left !== o)
      add(`Aliment ${r.feed} : ${fmt(o)} sacs au début, mais il en restait ${fmt(left)} le ${prev.date}.`, `feed_stock:${i}.opening`);
  });
}

function layer(f: Fields, prev: Fields | null): Problem[] {
  const out: Problem[] = [];
  const add: Add = (text, ...cells) => out.push({ text, cells });
  const rs = rows(f.rooms);
  const HOURS = ["eggs_8h", "eggs_10h", "eggs_12h", "eggs_15h"];
  const written = num(f.total_eggs_written);

  rs.forEach((r, i) => {
    const hs = HOURS.map((k) => num(r[k])); const t = num(r.eggs_total);
    if (t != null && complete(hs) && total(hs) !== t)
      add(`Salle ${r.room} : ${hs.map(fmt).join(" + ")} = ${fmt(total(hs))} œufs, la fiche dit ${fmt(t)}.`, ...HOURS.map((k) => `rooms:${i}.${k}`), `rooms:${i}.eggs_total`);
  });
  const roomEggs = rs.map((r) => num(r.eggs_total)).filter((x): x is number => x != null);
  if (written != null && roomEggs.length && total(roomEggs) !== written)
    add(`Les salles font ${fmt(total(roomEggs))} œufs, la fiche dit ${fmt(written)} au total.`, "total_eggs_written");

  const bs = rows(f.bandes);
  bs.forEach((b, i) => {
    const eggs = num(b.eggs); const nums = bandeRooms(b.bande);
    const inside = rs.filter((r) => nums.includes(roomNo(r.room) ?? -1) && num(r.eggs_total) != null);
    const s = total(inside.map((r) => num(r.eggs_total)));
    if (eggs != null && inside.length && s !== eggs)
      add(`Bande ${b.bande} : les salles ${inside.map((r) => r.room).join(", ")} font ${fmt(s)} œufs, la fiche dit ${fmt(eggs)}.`, `bandes:${i}.eggs`);
    const t = eggsFromTrays(b.trays);
    if (eggs != null && t != null && t !== eggs)
      add(`Bande ${b.bande} : « ${b.trays} » fait ${fmt(t)} œufs (alvéoles de 30), la fiche dit ${fmt(eggs)}.`, `bandes:${i}.trays`);
  });
  const bandeEggs = bs.map((b) => num(b.eggs));
  if (written != null && bs.length && complete(bandeEggs) && total(bandeEggs) !== written)
    add(`Les bandes font ${fmt(total(bandeEggs))} œufs, la fiche dit ${fmt(written)} au total.`, "total_eggs_written");
  const noted = eggsFromTrays(f.production_trays);
  if (noted != null && written != null && noted !== written)
    add(`Production notée « ${f.production_trays} » = ${fmt(noted)} œufs, mais le total est ${fmt(written)}.`, "production_trays");

  const st = rows(f.stock);
  st.forEach((r, i) => {
    const [o, p, s, b, ph, g] = ["opening", "production", "sorties", "closing_book", "closing_physical", "gap"].map((k) => num(r[k]));
    if (o != null && p != null && s != null && b != null && o + p - s !== b)
      add(`Œufs ${r.size} : ${fmt(o)} + ${fmt(p)} − ${fmt(s)} = ${fmt(o + p - s)}, la fiche dit ${fmt(b)}.`, `stock:${i}.opening`, `stock:${i}.production`, `stock:${i}.sorties`, `stock:${i}.closing_book`);
    if (b != null && ph != null && g != null && ph - b !== g)
      add(`Œufs ${r.size} : écart ${fmt(ph)} − ${fmt(b)} = ${fmt(ph - b)}, la fiche dit ${fmt(g)}.`, `stock:${i}.gap`, `stock:${i}.closing_physical`);
  });
  // C (cracked eggs) is kept apart on the sheet: it is not in the production total.
  const sell = st.map((r, i) => ({ r, i })).filter(({ r }) => norm(r.size) !== "c");
  const prod = sell.map(({ r }) => num(r.production));
  if (written != null && sell.length && complete(prod) && total(prod) !== written)
    add(`Production par taille : ${fmt(total(prod))} œufs, les salles disent ${fmt(written)}.`, ...sell.map(({ i }) => `stock:${i}.production`));
  const outs = sell.map(({ r }) => num(r.sorties)); const tr = num(f.sorties_trays);
  if (tr != null && sell.length && complete(outs) && tr * 30 !== total(outs))
    add(`Sorties : ${fmt(tr)} alvéoles = ${fmt(tr * 30)} œufs, le tableau dit ${fmt(total(outs))}.`, "sorties_trays");
  const phys = sell.map(({ r }) => num(r.closing_physical)); const kept = eggsFromTrays(f.stock_trays);
  if (kept != null && sell.length && complete(phys) && kept !== total(phys))
    add(`Stock physique noté « ${f.stock_trays} » = ${fmt(kept)} œufs, le tableau dit ${fmt(total(phys))}.`, "stock_trays");

  feedStock(f, add);
  // Feed: staff sometimes write pullet feed in the morning column, so only totals are compared.
  const kg = total(rs.map((r) => (num(r.feed_am_kg) ?? 0) + (num(r.feed_pm_kg) ?? 0)));
  const kgWritten = [num(f.feed_am_total_kg), num(f.feed_pm_total_kg)];
  if (kgWritten.some((x) => x != null) && kg > 0 && total(kgWritten) !== kg)
    add(`Aliment : ${fmt(kg)} kg dans les salles, la fiche dit ${fmt(total(kgWritten))} kg au total.`, "feed_am_total_kg", "feed_pm_total_kg");
  const bags = total(rows(f.feed_stock).map((r) => num(r.used)));
  if (bags > 0 && kg > 0 && bags * BAG_KG !== kg)
    add(`Aliment : ${fmt(kg)} kg donnés dans les salles, mais ${fmt(bags)} sacs sortis font ${fmt(bags * BAG_KG)} kg (sacs de ${BAG_KG} kg).`, ...rows(f.feed_stock).map((_, i) => `feed_stock:${i}.used`));

  const dead = total(rs.map((r) => (num(r.dead_am) ?? 0) + (num(r.dead_pm) ?? 0))); const deadWritten = num(f.dead_total);
  if (deadWritten != null && dead !== deadWritten) add(`Morts : ${fmt(dead)} dans les salles, la fiche dit ${fmt(deadWritten)}.`, "dead_total");

  if (prev) {
    const before = rows(prev.stock);
    st.forEach((r, i) => {
      const y = before.find((p) => norm(p.size) === norm(r.size));
      const left = y ? num(y.closing_physical) ?? num(y.closing_book) : null; const o = num(r.opening);
      if (left != null && o != null && left !== o)
        add(`Œufs ${r.size} : ${fmt(o)} au début, mais le stock réel du ${prev.date} était ${fmt(left)}.`, `stock:${i}.opening`);
    });
    feedSinceYesterday(f, prev, add);
  }
  return out;
}

const FEED_COLUMN: [RegExp, string, string][] = [
  [/^(d\s*1|01|démarrage\s*1)$/i, "feed_d1_kg", "feed_d1_total_kg"],
  [/^(d\s*2|02|démarrage\s*2|croissance)$/i, "feed_d2_kg", "feed_d2_total_kg"],
  [/^(f|fin|finition)$/i, "feed_fin_kg", "feed_fin_total_kg"],
];

function broiler(f: Fields, prev: Fields | null): Problem[] {
  const out: Problem[] = [];
  const add: Add = (text, ...cells) => out.push({ text, cells });
  const rs = rows(f.rooms);
  const deadOf = (r: Row) => num(r.dead) ?? ((num(r.dead_am) ?? 0) + (num(r.dead_pm) ?? 0));

  rs.forEach((r, i) => {
    const am = num(r.dead_am), pm = num(r.dead_pm), d = num(r.dead);
    if (am != null && pm != null && d != null && am + pm !== d)
      add(`Salle ${r.room} : ${am} + ${pm} morts = ${am + pm}, la fiche dit ${d}.`, `rooms:${i}.dead`);
    const o = num(r.opening), c = num(r.closing);
    const dd = deadOf(r), s = num(r.sold) ?? 0, tin = num(r.transfer_in) ?? 0, tout = num(r.transfer_out) ?? 0;
    const calc = (o ?? 0) - dd - s + tin - tout;
    if (o != null && c != null && calc !== c)
      add(`Salle ${r.room} : ${fmt(o)} − ${fmt(dd)} morts${s ? ` − ${fmt(s)} vendus` : ""}${tin ? ` + ${fmt(tin)} arrivés` : ""}${tout ? ` − ${fmt(tout)} partis` : ""} = ${fmt(calc)} oiseaux, la fiche dit ${fmt(c)}.`,
        `rooms:${i}.opening`, `rooms:${i}.closing`);
  });

  const sums: [string, string, (r: Row) => number | null][] = [
    ["opening_total", "oiseaux au début", (r) => num(r.opening)],
    ["dead_am_total", "morts le matin", (r) => num(r.dead_am)],
    ["dead_pm_total", "morts le soir", (r) => num(r.dead_pm)],
    ["dead_total", "morts", deadOf],
    ["sold_total", "vendus", (r) => num(r.sold)],
    ["feed_d1_total_kg", "kg d'aliment D1", (r) => num(r.feed_d1_kg)],
    ["feed_d2_total_kg", "kg d'aliment D2", (r) => num(r.feed_d2_kg)],
    ["feed_fin_total_kg", "kg d'aliment finition", (r) => num(r.feed_fin_kg)],
    ["closing_total", "oiseaux à la fin", (r) => num(r.closing)],
  ];
  // Several totals far above the rooms: the rooms themselves are missing. One clear sentence instead of five sums (P-053).
  const birds = num(f.closing_total) ?? num(f.opening_total), here = total(rs.map((r) => num(f.closing_total) != null ? num(r.closing) : num(r.opening)));
  const short = sums.filter(([k, , get]) => (num(f[k]) ?? 0) > total(rs.map(get))).length;
  const missing = birds != null && here < birds * 0.9 && short >= 3;
  if (missing) add(`Il manque des salles : seulement ${rs.length} salle${rs.length > 1 ? "s" : ""} lue${rs.length > 1 ? "s" : ""}, ${fmt(here)} oiseaux sur ${fmt(birds)}. Reprenez la photo, la feuille droite et entière.`, "closing_total");
  for (const [key, what, get] of missing ? [] : sums) {
    const t = num(f[key]); if (t == null) continue;
    const s = total(rs.map(get));
    if (s !== t) add(`Total ${what} : les salles font ${fmt(s)}, la fiche dit ${fmt(t)}.`, key);
  }

  feedStock(f, add);
  rows(f.feed_stock).forEach((r, i) => {
    const col = FEED_COLUMN.find(([re]) => re.test(String(r.feed ?? "").trim()));
    const used = num(r.used);
    if (!col || used == null || missing) return;
    const kg = total(rs.map((x) => num(x[col[1]])));
    if (kg > 0 && kg !== used * BAG_KG)
      add(`Aliment ${r.feed} : ${fmt(kg)} kg donnés dans les salles, mais ${fmt(used)} sacs utilisés font ${fmt(used * BAG_KG)} kg (sacs de ${BAG_KG} kg).`, `feed_stock:${i}.used`);
  });

  if (prev) {
    const before = rows(prev.rooms);
    rs.forEach((r, i) => {
      const y = before.find((p) => roomNo(p.room) === roomNo(r.room));
      const left = y ? num(y.closing) : null; const o = num(r.opening);
      const moved = (num(r.transfer_in) ?? 0) + (num(r.transfer_out) ?? 0);
      if (left != null && o != null && left !== o)
        add(`Salle ${r.room} : ${fmt(o)} oiseaux au début, mais ${fmt(left)} à la fin du ${prev.date} (${signed(o - left)})${moved ? "" : ", sans transfert écrit"}.`, `rooms:${i}.opening`);
    });
    feedSinceYesterday(f, prev, add);
  }
  return out;
}

// Feed mill (P-041). A recipe is written for one tonne: 20 bags of 50 kg.
export const BAGS_PER_BATCH = 20;
const plain = (v: unknown) => norm(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
const RECIPE: [string, string, RegExp][] = [
  ["maize_kg", "maïs", /^mais/], ["soy_kg", "soja", /^soja/], ["mix_kg", "mélange", /^(melange|son\b)/],
  ["shell_kg", "coquille", /^coq/], ["bone_kg", "os", /^os$/], ["palm_kg", "palmiste", /^palmiste/],
];
function mill(f: Fields, prev: Fields | null): Problem[] {
  const out: Problem[] = [];
  const add: Add = (text, ...cells) => out.push({ text, cells });
  const ms = rows(f.materials), fs = rows(f.feeds), rec = rows(f.recipes);
  const book = (r: Row, name: string, id: string, plus: string, minus: string, unit: string) => {
    const o = num(r.opening), a = num(r[plus]) ?? 0, u = num(r[minus]) ?? 0, c = num(r.closing);
    if (o == null && num(r[plus]) == null) return;
    if (c == null) { if ((o ?? 0) + a - u !== 0) add(`${name} : le stock de fin n'est pas écrit (il devrait rester ${fmt((o ?? 0) + a - u)}${unit}).`, `${id}.closing`); return; }
    if ((o ?? 0) + a - u !== c) add(`${name} : ${fmt(o ?? 0)}${a ? ` + ${fmt(a)}` : ""} − ${fmt(u)} = ${fmt((o ?? 0) + a - u)}${unit}, la fiche dit ${fmt(c)}.`, `${id}.closing`);
  };
  ms.forEach((r, i) => book(r, String(r.material ?? "Matière"), `materials:${i}`, "received", "used", /sac/i.test(String(r.unit ?? "")) ? " sacs" : " kg"));
  fs.forEach((r, i) => book(r, `Aliment ${r.feed}`, `feeds:${i}`, "production", "sorties", " sacs"));

  // What the recipes ask for, against what was taken from the stock.
  const made = fs.map((r) => ({ bags: num(r.production) ?? 0, recipe: rec.find((x) => plain(x.feed) === plain(r.feed)) })).filter((x) => x.bags > 0);
  if (made.length && made.every((x) => x.recipe)) for (const [key, name, re] of RECIPE) {
    const i = ms.findIndex((r) => re.test(plain(r.material)));
    // Every feed holds maize, so a recipe written without it is incomplete and cannot be checked.
    if (i < 0 || (key === "maize_kg" && made.some((x) => num(x.recipe![key]) == null))) continue;
    const need = total(made.map((x) => (num(x.recipe![key]) ?? 0) * x.bags / BAGS_PER_BATCH)), used = num(ms[i].used) ?? 0;
    if (Math.abs(need - used) >= 1) add(`${String(ms[i].material)} : les recettes demandent ${fmt(need)} kg, la fiche dit ${fmt(used)} kg utilisés (${signed(used - need)}).`, `materials:${i}.used`);
  }

  if (prev) {
    const before = rows(prev.materials);
    ms.forEach((r, i) => {
      const y = before.find((p) => plain(p.material) === plain(r.material));
      const left = y ? num(y.closing) : null, o = num(r.opening);
      if (left != null && o != null && left !== o) add(`${r.material} : ${fmt(o)} au début, mais ${fmt(left)} à la fin du ${prev.date} (${signed(o - left)}).`, `materials:${i}.opening`);
    });
  }
  return out;
}

const total0 = (r: Row, k: string) => num(r[k]) ?? 0;
// Suppliers print the same article on several lines: deliveries are compared per article.
const same = (a: unknown, b: unknown) => { const x = plain(a), y = plain(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

// How much of each invoice line has arrived. A date "Livrée" with no quantities means everything did.
export function arrived(f: Fields): number[] {
  const ls = rows(f.lines), ds = rows(f.deliveries).filter((d) => num(d.quantity) != null);
  if (!ds.length) return ls.map((l) => (f.delivered_on ? total0(l, "quantity") : 0));
  const left = ds.map((d) => total0(d, "quantity"));
  // A delivery that names no article belongs to the only one there is.
  const fits = (d: Row, l: Row) => (d.item ? same(d.item, l.item) : ls.length === 1);
  return ls.map((l) => { let got = 0; ds.forEach((d, i) => { if (!fits(d, l)) return; const q = Math.min(left[i], total0(l, "quantity") - got); if (q > 0) { got += q; left[i] -= q; } }); return got; });
}

function invoice(f: Fields, prev: Fields | null): Problem[] {
  const out: Problem[] = [];
  const add: Add = (text, ...cells) => out.push({ text, cells });
  const ls = rows(f.lines), t = num(f.total_fcfa), paid = num(f.paid_fcfa), due = num(f.due_fcfa);
  if (prev) add(`La facture ${f.number} est déjà enregistrée : ne la validez pas deux fois.`, "number");
  ls.forEach((l, i) => { const q = num(l.quantity), p = num(l.unit_price), s = num(l.total);
    if (q != null && p != null && s != null && Math.round(q * p) !== s) add(`${l.item} : ${fmt(q)} × ${fmt(p)} = ${fmt(q * p)} F, la facture dit ${fmt(s)}.`, `lines:${i}.quantity`, `lines:${i}.unit_price`, `lines:${i}.total`); });
  const sums = ls.map((l) => num(l.total));
  if (t != null && ls.length && complete(sums) && total(sums) + total0(f, "vat_fcfa") !== t) add(`Les lignes font ${fmt(total(sums) + total0(f, "vat_fcfa"))} F, la facture dit ${fmt(t)}.`, "total_fcfa");
  const ps = rows(f.payments).map((r) => num(r.amount_fcfa));
  if (paid != null && ps.length && complete(ps) && total(ps) !== paid) add(`Les versements font ${fmt(total(ps))} F, la facture dit ${fmt(paid)} payés.`, "paid_fcfa");
  if (t != null && paid != null && due != null && t - paid !== due) add(`${fmt(t)} − ${fmt(paid)} payés = ${fmt(t - paid)} F, la facture dit ${fmt(due)} à payer.`, "due_fcfa");

  const day = dayOf(f.date);
  const early = (v: unknown, cell: string) => { const d = dayOf(v); if (d != null && day != null && d < day) add(`Livraison notée le ${v}, avant la facture du ${f.date}.`, cell); };
  early(f.delivered_on, "delivered_on");
  rows(f.deliveries).forEach((d, i) => early(d.date, `deliveries:${i}.date`));
  // Written quantities only: an invoice with no word about delivery is simply still expected.
  const ds = rows(f.deliveries).filter((d) => num(d.quantity) != null);
  if (ds.length) {
    const asked = total(ls.map((l) => num(l.quantity))), got = total(ds.map((d) => num(d.quantity)));
    const cells = rows(f.deliveries).map((_, i) => `deliveries:${i}.quantity`);
    if (ds.every((d) => d.item) || ls.length === 1) ls.forEach((l, i) => {
      if (ls.findIndex((x) => same(x.item, l.item)) !== i) return;
      const a = total(ls.filter((x) => same(x.item, l.item)).map((x) => num(x.quantity)));
      const mine = ds.filter((d) => (d.item ? same(d.item, l.item) : true)); if (!mine.length) return;
      const g = total(mine.map((d) => num(d.quantity)));
      if (g !== a) add(`${l.item} : ${fmt(a)} achetés, ${fmt(g)} livrés d'après les notes. ${g < a ? `Il en manque ${fmt(a - g)}.` : `${fmt(g - a)} de trop.`}`, ...cells);
    });
    else if (got > asked) add(`${fmt(got)} livrés pour ${fmt(asked)} achetés.`, ...cells);
  }
  return out;
}

function delivery(f: Fields, prev: Fields | null): Problem[] {
  const out: Problem[] = [];
  const add: Add = (text, ...cells) => out.push({ text, cells });
  const ls = rows(f.lines), t = num(f.total_quantity);
  if (prev) add(`Le bon ${f.number} est déjà enregistré : ne le validez pas deux fois.`, "number");
  ls.forEach((l, i) => { const n = num(l.batches), per = num(l.per_batch), q = num(l.quantity);
    if (n != null && per != null && q != null && n * per !== q) add(`${l.item} : ${fmt(n)} × ${fmt(per)} = ${fmt(n * per)} sacs, le bon dit ${fmt(q)}.`, `lines:${i}.batches`, `lines:${i}.per_batch`, `lines:${i}.quantity`); });
  if (t != null && ls.length && total(ls.map((l) => num(l.quantity))) !== t) add(`Les lignes font ${fmt(total(ls.map((l) => num(l.quantity))))} sacs, le bon dit ${fmt(t)}.`, "total_quantity");
  if (ls.length && !f.received_by) add("Personne n'a signé pour la réception.", "received_by");
  return out;
}

function weighing(f: Fields, prev: Fields | null): Problem[] {
  const out: Problem[] = [];
  const add: Add = (text, ...cells) => out.push({ text, cells });
  const a = num(f.weight_1_kg), b = num(f.weight_2_kg), n = num(f.net_kg), said = num(f.declared_kg);
  if (prev) add(`Le ticket ${f.number} est déjà enregistré : ne le validez pas deux fois.`, "number");
  // A ticket prints "0" when the truck was never weighed a second time: that is no weight at all.
  if (!a || !b) add("Le camion n'a été pesé qu'une fois : ce ticket ne dit pas combien a été livré.", "net_kg");
  else if (n != null && Math.abs(a - b) !== n) add(`${fmt(Math.max(a, b))} − ${fmt(Math.min(a, b))} = ${fmt(Math.abs(a - b))} kg, le ticket dit ${fmt(n)}.`, "net_kg");
  if (n && said && n !== said) add(`${fmt(said)} kg déclarés, ${fmt(n)} kg pesés (${signed(n - said)}).`, "declared_kg");
  return out;
}

const dec = (v: number) => v.toLocaleString("fr-FR", { maximumFractionDigits: 2 });

// Attendance (P-044). One sheet can hold several days, separated by a line drawn by hand: `days` lists them, each row says which one it belongs to.
// Older sheets have one date for everybody.
function attendance(f: Fields): { who: string; on: number | null }[] {
  const ds = rows(f.days);
  return rows(f.rows).map((r) => ({ who: plain(r.name), on: dayOf(ds.length ? ds.find((d) => num(d.day) === num(r.day))?.date : f.date) }));
}
// People who signed another day of the sheet, but not this one.
export function missingOn(f: Fields, day: number): string[] {
  const rs = rows(f.rows), here = new Set(rs.filter((r) => num(r.day) === day).map((r) => plain(r.name)));
  return [...new Map(rs.filter((r) => plain(r.name)).map((r) => [plain(r.name), String(r.name).trim()] as const))].filter((x) => !here.has(x[0])).map((x) => x[1]);
}
function presence(f: Fields, prev: Fields | null): Problem[] {
  const out: Problem[] = [];
  const add: Add = (text, ...cells) => out.push({ text, cells });
  const ds = rows(f.days), rs = rows(f.rows);
  if (prev) add("Une feuille avec les mêmes personnes et les mêmes jours est déjà enregistrée.", "date");
  if (!ds.length) return out;
  ds.forEach((d, i) => {
    const day = dayOf(d.date), before = i ? dayOf(ds[i - 1].date) : null;
    if (day != null && before != null && day <= before) add(`Jour ${d.day} : le ${d.date} ne vient pas après le ${ds[i - 1].date}.`, `days:${i}.date`);
    const seen = new Set<string>();
    rs.forEach((r, k) => { if (num(r.day) !== num(d.day)) return; const n = plain(r.name); if (n && seen.has(n)) add(`Jour ${d.day} : ${r.name} est écrit deux fois.`, `rows:${k}.name`); seen.add(n); });
  });
  return out;
}

// Electricity bill (P-044).
function bill(f: Fields, prev: Fields | null): Problem[] {
  const out: Problem[] = [];
  const add: Add = (text, ...cells) => out.push({ text, cells });
  const a = num(f.previous_index), b = num(f.current_index), k = num(f.kwh), rate = num(f.rate_fcfa), ht = num(f.ht_fcfa), vat = num(f.vat_fcfa), t = num(f.total_fcfa), old = num(f.arrears_fcfa), due = num(f.due_fcfa);
  if (prev) add(`La facture ${f.number} est déjà enregistrée : ne la validez pas deux fois.`, "number");
  if (a != null && b != null && k != null) { const used = (b - a) * (num(f.coef) || 1); if (Math.abs(used - k) > 0.05) add(`Compteur : ${dec(b)} − ${dec(a)} = ${dec(used)} kWh, la facture dit ${dec(k)}.`, "previous_index", "current_index", "kwh"); }
  if (k != null && rate != null && ht != null && Math.abs(k * rate - ht) > 2) add(`${dec(k)} kWh × ${dec(rate)} = ${fmt(k * rate)} F, la facture dit ${fmt(ht)} hors taxes.`, "ht_fcfa");
  if (ht != null && vat != null && t != null && Math.abs(ht + vat - t) > 1) add(`${fmt(ht)} + ${fmt(vat)} de TVA = ${fmt(ht + vat)} F, la facture dit ${fmt(t)}.`, "total_fcfa");
  if (t != null && due != null && Math.abs(t + (old ?? 0) - due) > 1) add(`${fmt(t)}${old ? ` + ${fmt(old)} d'impayés` : ""} = ${fmt(t + (old ?? 0))} F, la facture dit ${fmt(due)} à payer.`, "due_fcfa");
  const past = rows(f.history).map((r) => num(r.kwh)).filter((x): x is number => !!x);
  if (k != null && past.length >= 3) { const usual = total(past) / past.length; if (k > usual * 1.3) add(`${dec(k)} kWh, contre ${fmt(usual)} d'habitude : ${fmt((k / usual - 1) * 100)} % de plus.`, "kwh"); }
  return out;
}

// The cash book (P-045): what was there, plus what came in, minus what went out, is what is left; line by line when the page says so.
function cash(f: Fields): Problem[] {
  const out: Problem[] = [];
  const add: Add = (text, ...cells) => out.push({ text, cells });
  const rs = rows(f.rows); let left = num(f.opening_fcfa), wrong = false;
  rs.forEach((r, i) => {
    const a = num(r.in_fcfa) ?? 0, b = num(r.out_fcfa) ?? 0, w = num(r.balance_fcfa);
    if (left != null) { const calc = left + a - b;
      if (w != null && w !== calc) { wrong = true; add(`${r.label ?? `Ligne ${i + 1}`} : ${fmt(left)}${a ? ` + ${fmt(a)}` : ""}${b ? ` − ${fmt(b)}` : ""} = ${fmt(calc)} F, le cahier dit ${fmt(w)}.`, `rows:${i}.${a ? "in_fcfa" : "out_fcfa"}`, `rows:${i}.balance_fcfa`); left = w; } else left = calc; }
    else left = w;
  });
  const end = num(f.closing_fcfa);
  if (end != null && left != null && end !== left && !(wrong && rs.some((r) => num(r.balance_fcfa) != null))) add(`En tout, il devrait rester ${fmt(left)} F, le cahier dit ${fmt(end)}.`, "closing_fcfa");
  return out;
}

// The weighbridge ticket of a truck against the delivery notes of the same truck (P-044): same plate, a day apart at most.
// One truck can carry several notes, or be weighed twice in a day, so both sides are added up.
export const bagKg = (item: unknown) => { const m = /(\d{1,3})\s*kg\b/i.exec(String(item ?? "")); return m && Number(m[1]) > 0 ? Number(m[1]) : BAG_KG; };
export type Truck = { notes: string[]; slips: string[]; bags: number; kg: number; net: number | null; gap: number | null; ok: boolean };
export function truckLoad(type: string, f: Fields, slips: Fields[], notes: Fields[]): Truck | null {
  const plate = code(f.vehicle), day = dayOf(f.date);
  if (!plate || day == null) return null;
  const pick = (list: Fields[], mine: Fields | null) => {
    const near = list.filter((x) => { const d = dayOf(x.date); return code(x.vehicle) === plate && d != null && Math.abs(d - day) <= 1; });
    return [...(mine ? [mine] : []), ...near].filter((x, i, all) => i === all.findIndex((y) => code(y.number) === code(x.number) && who(y) === who(x)));
  };
  const ss = pick(slips, type === "weighing_slip" ? f : null), ns = pick(notes, type === "delivery_note" ? f : null);
  const ls = ns.flatMap((n) => rows(n.lines));
  const kg = total(ls.map((l) => (num(l.quantity) ?? 0) * bagKg(l.item)));
  const nets = ss.map((s) => num(s.net_kg) || null), net = ss.length && complete(nets) ? total(nets) : null;
  const gap = net != null && ns.length ? net - kg : null;
  // Bags are never exactly 50 kg: 2 % either way is normal.
  return { notes: ns.map((n) => String(n.number ?? "?")), slips: ss.map((s) => String(s.number ?? "?")), bags: total(ls.map((l) => num(l.quantity))), kg, net, gap, ok: gap != null && Math.abs(gap) <= kg * 0.02 };
}

export function sheetChecks(type: string, f: Fields, prev?: Fields | null): Problem[] {
  if (type === "daily_production_sheet") return layer(f, prev ?? null);
  if (type === "broiler_report") return broiler(f, prev ?? null);
  if (type === "feed_mill_report") return mill(f, prev ?? null);
  if (type === "supplier_invoice") return invoice(f, prev ?? null);
  if (type === "delivery_note") return delivery(f, prev ?? null);
  if (type === "weighing_slip") return weighing(f, prev ?? null);
  if (type === "utility_bill") return bill(f, prev ?? null);
  if (type === "attendance_sheet") return presence(f, prev ?? null);
  if (type === "cash_sheet") return cash(f);
  return [];
}
