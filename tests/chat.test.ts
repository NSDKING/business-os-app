// Conversation helpers (P-048). Names and numbers are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { mergeLatest, merge, receiptState, splitText, seconds, dayLabel } from "../lib/chatText";
import type { Message } from "../lib/supabase";

const m = (id: string, at: number, x: Partial<Message> = {}): Message => ({ id, business_id: "b", channel_id: "c", sent_at: new Date(at * 60000).toISOString(), imported_at: new Date(at * 60000).toISOString(), sender_label: "Paul", person_id: "p", kind: "text", text: id, attachment: null, ...x });
const iso = (n: number) => new Date(n * 60000).toISOString();

test("links, phones and names are found, amounts are left alone", () => {
  const kinds = (t: string) => splitText(t, ["Paul Test", "Paul"]).filter((p) => p.k !== "text").map((p) => [p.k, p.t]);
  assert.deepEqual(kinds("Voir https://exemple.cm/a?b=1."), [["link", "https://exemple.cm/a?b=1"]]);
  assert.deepEqual(kinds("Appelle 699 12 34 56 ou +237 677 12 34 56"), [["phone", "699 12 34 56"], ["phone", "+237 677 12 34 56"]]);
  assert.deepEqual(kinds("Reste 690 000 000 F, 1 200 000 F, 2 699 12 34 56"), []);
  assert.deepEqual(kinds("@Paul Test regarde"), [["mention", "@Paul Test"]]);
  assert.equal(splitText("a https://x.cm, b 677123456 c", []).map((p) => p.t).join(""), "a https://x.cm, b 677123456 c");
});
test("a page joins what is shown; a hole replaces it, but what waits to be sent stays", () => {
  const wait = m("w", 3, { imported_at: undefined }); const keep = (x: Message) => !x.imported_at;
  assert.deepEqual(mergeLatest([m("a", 1), m("b", 2), wait], [m("b", 2), m("d", 4)], false, keep).msgs.map((x) => x.id), ["a", "b", "w", "d"]);
  const r = mergeLatest([m("a", 1), wait], [m("x", 50), m("y", 51)], true, keep);
  assert.deepEqual([r.hole, r.msgs.map((x) => x.id)], [true, ["w", "x", "y"]]);
  assert.equal(merge([m("a", 1, { attachment: "data:x" })], [m("a", 1, { attachment: "b/c/a.jpg" })])[0].attachment, "data:x");
});
test("read marks use the server's clock", () => {
  const late = m("a", 10, { imported_at: iso(60) }); // written offline at 10, arrived at 60
  assert.equal(receiptState(late, [{ last_read_at: iso(30), last_delivered_at: iso(30) }]), "sent");
  assert.equal(receiptState(late, [{ last_read_at: iso(30), last_delivered_at: iso(61) }]), "delivered");
  assert.equal(receiptState(late, [{ last_read_at: iso(61), last_delivered_at: iso(61) }, { last_read_at: null, last_delivered_at: null }]), "sent");
  assert.equal(receiptState(late, [{ last_read_at: iso(61), last_delivered_at: iso(61) }]), "read");
});
test("voice length and day names", () => {
  assert.equal(seconds("audio:75"), 75); assert.equal(seconds("image"), 0);
  const now = new Date(2027, 0, 2, 12);
  assert.equal(dayLabel(new Date(2027, 0, 1, 23).toISOString(), now), "Hier");
  assert.equal(dayLabel(new Date(2026, 11, 28, 9).toISOString(), now), "lundi 28 décembre 2026");
});
