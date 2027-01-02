// Messages written while offline wait here and are sent when the connection returns.
// The id is made on the phone, so sending twice can never create two messages.
import { supabase } from "./supabase";
import { dataUrlToBlob, extOf, keepMedia } from "./media";
import { clearMedia, dropMedia, getMedia, putMedia } from "./outbox";

export type Pending = {
  id: string; business_id: string; channel_id: string; person_id: string;
  sender_label: string; text: string; sent_at: string;
  reply_to?: string | null;
  kind?: "text" | "image" | "audio" | "document"; seconds?: number;
  media?: string; // the file as a data URL; kept in the phone's database (stored = true), here only when that is not possible
  stored?: boolean; ext?: string;
  failed?: string; // the server refused it: it no longer holds back the others, and the person decides
};
const KEY = "bos.queue.v1";
export const QUEUE_FLUSHED_EVENT = "bos-queue-flushed";
export const READ_EVENT = "bos-message-read"; // the AI has answered about one message: { id, drafts?, skipped?, error? } (P-055)

export function readQueue(): Pending[] {
  try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; }
}
function writeQueue(q: Pending[]) {
  try { localStorage.setItem(KEY, JSON.stringify(q)); } catch {}
}
const changed = () => { try { window.dispatchEvent(new Event("bos-offline-change")); } catch {} };
export const waitingCount = () => readQueue().filter((p) => !p.failed).length;
export const pendingMedia = async (p: Pending) => p.media ?? (p.stored ? (await getMedia(p.id)) ?? null : null);
export const pathOf = (p: Pending) => `${p.business_id}/${p.channel_id}/${p.id}.${p.ext ?? extOf(p.media ?? "")}`;

// False when the phone could not keep it (its storage is full): the screen must say so.
export async function enqueue(p: Pending): Promise<boolean> {
  let q = p;
  if (p.media) {
    const ext = p.ext ?? extOf(p.media);
    q = { ...p, ext };
    try { await putMedia(p.id, p.media); q = { ...q, media: undefined, stored: true }; } catch {}
  }
  writeQueue([...readQueue(), q]);
  const kept = readQueue().some((x) => x.id === p.id);
  if (!kept && q.stored) dropMedia(p.id);
  return kept;
}
export function dropQueued(id: string) { writeQueue(readQueue().filter((p) => p.id !== id)); dropMedia(id); changed(); }
export function retryQueued(id: string) { writeQueue(readQueue().map((p) => (p.id === id ? { ...p, failed: undefined } : p))); changed(); return flushQueue(); }
export async function wipeQueue() { try { localStorage.removeItem(KEY); } catch {} await clearMedia(); }

// The server said no to this very message (right removed, file too big). Anything else is the network: try again later.
export function refused(e: { code?: string; message?: string; status?: number | string; statusCode?: number | string }): boolean {
  if (/jwt|token|expired/i.test(e.message ?? "")) return false;
  if (e.code && /^(42501|22|23)/.test(e.code)) return true;
  return ["400", "403", "413", "415"].includes(String(e.statusCode ?? e.status ?? ""));
}

async function pass(): Promise<string[]> {
  const sent: string[] = [];
  for (const p of readQueue()) {
    if (p.failed) continue;
    const mark = (why: string) => { writeQueue(readQueue().map((x) => (x.id === p.id ? { ...x, failed: why } : x))); changed(); };
    const kind = p.kind ?? "text";
    let attachment: string | null = null;
    if (kind !== "text") {
      const media = await pendingMedia(p);
      if (!media) { mark("Fichier introuvable sur ce téléphone."); continue; }
      const path = pathOf({ ...p, media }), blob = await dataUrlToBlob(media);
      const { error: up } = await supabase.storage.from("chat-media").upload(path, blob, { upsert: false });
      if (up && !/exists|duplicate/i.test(up.message)) { if (refused(up as never)) { mark("Refusé par le serveur."); continue; } break; }
      attachment = path; keepMedia(path, blob); // no need to download our own photo
    }
    const { error } = await supabase.from("message").insert({
      id: p.id, business_id: p.business_id, channel_id: p.channel_id, source_id: p.id,
      sent_at: p.sent_at, sender_label: p.sender_label, saved_contact: true, person_id: p.person_id,
      kind, text: p.text, raw: kind === "audio" ? `audio:${p.seconds ?? 0}` : p.text || kind, attachment, reply_to: p.reply_to ?? null,
    });
    if (error && error.code !== "23505") { // 23505 = already there
      if (refused(error)) { mark("Vous ne pouvez plus écrire dans cette discussion."); continue; }
      break; // stop at the first network failure and keep order
    }
    writeQueue(readQueue().filter((x) => x.id !== p.id)); if (p.stored) dropMedia(p.id);
    sent.push(p.id);
    try { window.dispatchEvent(new CustomEvent(QUEUE_FLUSHED_EVENT, { detail: [p.id] })); } catch {}
    changed();
    if (error) continue;
    // Ask the AI to read it and propose reports. Fire and forget: a failure never blocks sending.
    if (kind === "image" || (kind === "text" && p.text.trim().length >= 8)) supabase.functions.invoke("extract", { body: { message_id: p.id } })
      .then(({ data, error }) => { if (data && !error && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(READ_EVENT, { detail: { id: p.id, ...(data as object) } })); }).catch(() => {});
    // Tell the other people of the conversation (push notification, P-050). Also fire and forget.
    supabase.functions.invoke("notify", { body: { message_id: p.id } }).catch(() => {});
  }
  return sent;
}

// One sending at a time: a second request while one runs makes it go round once more.
let running: Promise<string[]> | null = null, again = false;
export function flushQueue(): Promise<string[]> {
  if (running) { again = true; return running; }
  running = (async () => { const all: string[] = []; do { again = false; all.push(...await pass()); } while (again); return all; })().finally(() => { running = null; });
  return running;
}
