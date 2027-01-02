// Pure helpers of the conversation screen, tested in tests/chat.test.ts (P-048).
import type { Message } from "./supabase";

export const seconds = (raw?: string) => Number(/^audio:(\d+)/.exec(raw ?? "")?.[1] ?? 0);

export type Part = { k: "text" | "mention" | "link" | "phone"; t: string; href?: string };
// Links, phone numbers (never amounts like 690 000 000) and @names become touchable or bold.
export function splitText(text: string, names: string[]): Part[] {
  const people = text.includes("@") ? [...new Set(names)].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : [];
  const re = new RegExp("(https?:\\/\\/[^\\s<>]+|www\\.[^\\s<>]+)|(\\+\\d{1,3}[ .]?\\d(?:[ .]?\\d){7,10}(?!\\d)|6\\d{2}[ .]\\d{2}[ .]\\d{2}[ .]\\d{2}(?![\\d ]?\\d)|6[5-9]\\d{7}(?!\\d))" + (people.length ? "|(@(?:" + people.join("|") + "))" : ""), "gi");
  const out: Part[] = []; let at = 0;
  for (const m of text.matchAll(re)) {
    let t = m[0]; const i = m.index!;
    if (m[2] && t[0] !== "+" && /\d ?$/.test(text.slice(0, i))) continue; // the end of a bigger number (no lookbehind: old iPhones do not know it)
    if (m[1]) t = t.replace(/[.,;:!?)\]]+$/, "");
    if (i > at) out.push({ k: "text", t: text.slice(at, i) });
    out.push(m[1] ? { k: "link", t, href: /^www/i.test(t) ? "https://" + t : t } : m[2] ? { k: "phone", t, href: "tel:" + t.replace(/[ .]/g, "") } : { k: "mention", t });
    at = i + t.length;
  }
  if (at < text.length) out.push({ k: "text", t: text.slice(at) });
  return out;
}

export function dayLabel(iso: string, now = new Date()) {
  const d = new Date(iso), y = new Date(now); y.setDate(y.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return "Aujourd'hui";
  if (d.toDateString() === y.toDateString()) return "Hier";
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}

// Joins what the phone shows with what the server just sent. A photo already on screen keeps its picture.
export function merge(prev: Message[], fresh: Message[]): Message[] {
  const by = new Map(prev.map((m) => [m.id, m]));
  for (const f of fresh) {
    const o = by.get(f.id);
    by.set(f.id, o ? { ...o, ...f, attachment: f.attachment && o.attachment?.startsWith("data:") ? o.attachment : f.attachment } : f);
  }
  return [...by.values()].sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at) || (a.id < b.id ? -1 : 1));
}
// After a long sleep the newest page may not touch what was on screen: then it replaces it, rather than hiding a hole.
export function mergeLatest(prev: Message[], page: Message[], full: boolean, keep: (m: Message) => boolean): { msgs: Message[]; hole: boolean } {
  const known = new Set(prev.map((m) => m.id));
  const hole = full && prev.some((m) => !keep(m)) && !page.some((m) => known.has(m.id));
  return { msgs: merge(hole ? prev.filter(keep) : prev, page), hole };
}
// Received and read are compared with the server's clock: a phone with a wrong clock, or a message written offline, cannot look read.
export function receiptState(m: Message, rs: { last_read_at: string | null; last_delivered_at: string | null }[]): "sent" | "delivered" | "read" {
  if (!rs.length || !m.imported_at) return "sent";
  const t = Date.parse(m.imported_at), ok = (v: string | null) => !!v && Date.parse(v) >= t;
  return rs.every((r) => ok(r.last_read_at)) ? "read" : rs.every((r) => ok(r.last_delivered_at) || ok(r.last_read_at)) ? "delivered" : "sent";
}
