// Photos and voice notes: made small on the phone so they send on weak networks (P-004).
import { supabase } from "./supabase";
import { LOOK, isSideways } from "./sideways";

export function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = rej; r.readAsDataURL(b); });
}
export async function dataUrlToBlob(u: string): Promise<Blob> { return (await fetch(u)).blob(); }

async function picture(file: Blob): Promise<{ src: CanvasImageSource; w: number; h: number; free: () => void }> {
  if (typeof createImageBitmap === "function") { try { const b = await createImageBitmap(file); return { src: b, w: b.width, h: b.height, free: () => b.close() }; } catch {} }
  const url = URL.createObjectURL(file), im = new Image(); im.src = url; // older browsers
  try { await im.decode(); } catch (e) { URL.revokeObjectURL(url); throw e; }
  return { src: im, w: im.naturalWidth, h: im.naturalHeight, free: () => URL.revokeObjectURL(url) };
}
// Draws a picture smaller and turned by quarters. The big one is let go at once: cheap phones have little memory.
function draw(src: CanvasImageSource, w: number, h: number, max: number, turns = 0) {
  const k = Math.min(1, max / Math.max(w, h)), a = Math.round(w * k), b = Math.round(h * k), side = turns % 2 === 1;
  const c = document.createElement("canvas"); c.width = side ? b : a; c.height = side ? a : b;
  const x = c.getContext("2d", { willReadFrequently: true })!; x.translate(c.width / 2, c.height / 2); x.rotate((turns * Math.PI) / 2); x.imageSmoothingQuality = "high"; x.drawImage(src, -a / 2, -b / 2, a, b); return c;
}
const jpeg = (c: HTMLCanvasElement, q = 0.72) => { const out = c.toDataURL("image/jpeg", q); c.width = c.height = 0; return out; };

// Longest side 1280 px, JPEG: usually 100 to 250 KB instead of several MB.
export async function toPhoto(file: File, max = 1280): Promise<string> {
  const p = await picture(file); try { return jpeg(draw(p.src, p.w, p.h, max)); } finally { p.free(); }
}
const PAPER = 2400; // as much as Claude can see in one picture (P-054)
// A sheet of paper (P-053): larger than a photo, and turned upright when its lines run the wrong way.
export async function toPaper(file: File): Promise<{ url: string; turned: boolean }> {
  const p = await picture(file);
  try {
    const s = draw(p.src, p.w, p.h, LOOK), d = s.getContext("2d")!.getImageData(0, 0, s.width, s.height), side = isSideways(d.data, d.width, d.height); s.width = s.height = 0;
    return { url: jpeg(draw(p.src, p.w, p.h, PAPER, side ? 3 : 0)), turned: side };
  } finally { p.free(); }
}
export async function turnPaper(url: string): Promise<string> { const p = await picture(await dataUrlToBlob(url)); try { return jpeg(draw(p.src, p.w, p.h, PAPER, 1), 0.8); } finally { p.free(); } }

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
