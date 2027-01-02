// Photos and voice notes: made small on the phone so they send on weak networks (P-004).
import { supabase } from "./supabase";

export function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = rej; r.readAsDataURL(b); });
}
export async function dataUrlToBlob(u: string): Promise<Blob> { return (await fetch(u)).blob(); }

// Longest side 1280 px, JPEG: usually 100 to 250 KB instead of several MB.
// The big picture is let go at once: cheap phones have little memory.
export async function toPhoto(file: File, max = 1280): Promise<string> {
  const draw = (src: CanvasImageSource, w: number, h: number) => {
    const k = Math.min(1, max / Math.max(w, h)), c = document.createElement("canvas");
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
    const out = c.toDataURL("image/jpeg", 0.72); c.width = c.height = 0; return out;
  };
  if (typeof createImageBitmap === "function") {
    try { const b = await createImageBitmap(file); const out = draw(b, b.width, b.height); b.close(); return out; } catch {}
  }
  const url = URL.createObjectURL(file); // older browsers
  try { const im = new Image(); im.src = url; await im.decode(); return draw(im, im.naturalWidth, im.naturalHeight); } finally { URL.revokeObjectURL(url); }
}

export const MAX_VOICE_SECONDS = 120;
export function recorderSupported() {
  return typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
}
export type Recording = { stop: () => Promise<{ dataUrl: string; seconds: number } | null>; cancel: () => void };

export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((m) => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 });
  const chunks: Blob[] = []; const t0 = Date.now(); let cancelled = false;
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start();
  const release = () => stream.getTracks().forEach((t) => t.stop());
  return {
    stop: () => new Promise((resolve) => {
      rec.onstop = async () => {
        release();
        if (cancelled || !chunks.length) return resolve(null);
        resolve({ dataUrl: await blobToDataUrl(new Blob(chunks, { type: rec.mimeType || "audio/webm" })), seconds: Math.max(1, Math.round((Date.now() - t0) / 1000)) });
      };
      if (rec.state !== "inactive") rec.stop(); else resolve(null);
    }),
    cancel: () => { cancelled = true; if (rec.state !== "inactive") rec.stop(); release(); },
  };
}

export function extOf(dataUrl: string) {
  const m = /^data:([^;,]+)/.exec(dataUrl)?.[1] ?? "";
  return m.includes("jpeg") ? "jpg" : m.includes("mp4") ? "m4a" : m.includes("webm") ? "webm" : m.includes("ogg") ? "ogg" : m.includes("pdf") ? "pdf" : "bin";
}

// A photo or voice note is downloaded once, then read from the phone, also without a network (P-048).
export const MEDIA_CACHE = "bos-media-v1"; const KEEP = 200;
const key = (path: string) => `https://bos.local/media/${path}`;
const urls = new Map<string, string>(); // object URLs of this session
export async function keepMedia(path: string, blob: Blob) {
  try {
    const c = await caches.open(MEDIA_CACHE); await c.put(key(path), new Response(blob));
    const all = await c.keys(); for (const r of all.slice(0, Math.max(0, all.length - KEEP))) await c.delete(r); // the oldest go first
  } catch {}
}
function asUrl(path: string, blob: Blob) { const u = URL.createObjectURL(blob); urls.set(path, u); return u; }
export async function mediaUrl(path: string, localOnly = false): Promise<string | null> {
  if (path.startsWith("data:")) return path;
  const hit = urls.get(path); if (hit) return hit;
  try { const r = await (await caches.open(MEDIA_CACHE)).match(key(path)); if (r) return asUrl(path, await r.blob()); } catch {}
  if (localOnly) return null;
  const { data } = await supabase.storage.from("chat-media").createSignedUrl(path, 3600);
  if (!data?.signedUrl) return null;
  try { const r = await fetch(data.signedUrl); if (!r.ok) return null; const b = await r.blob(); keepMedia(path, b); return asUrl(path, b); } catch { return null; }
}
// On a very slow or metered connection, photos wait for a tap.
export function slowNetwork() {
  const c = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !!c?.saveData || /2g/.test(c?.effectiveType ?? "");
}
