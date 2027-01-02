// Notifications on this phone (P-050). The public key comes from the server, so it can change without a new version of the app.
import { supabase } from "./supabase";

export type PushState = "unsupported" | "install" | "denied" | "off" | "on";
const SAVED = "bos.push";
const bytes = (k: string) => { const b = atob((k + "=".repeat((4 - (k.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => { if (!a) return true; const x = new Uint8Array(a); return x.length === b.length && x.every((v, i) => v === b[i]); };

export async function pushState(): Promise<PushState> {
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  if (/iphone|ipad|ipod/i.test(navigator.userAgent) && !standalone) return "install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const reg = await navigator.serviceWorker.getRegistration("/"); return (await reg?.pushManager.getSubscription()) ? "on" : "off";
}
async function register(businessId: string) {
  const { data, error } = await supabase.functions.invoke("notify", { body: { public_key: true } });
  const pub = (data as { public_key?: string } | null)?.public_key; if (error || !pub) throw new Error("no key");
  const reg = await navigator.serviceWorker.register("/sw.js"); await navigator.serviceWorker.ready;
  const k = bytes(pub); let sub = await reg.pushManager.getSubscription();
  if (sub && !same(sub.options?.applicationServerKey, k)) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k });
  const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  const { error: e } = await supabase.rpc("save_push_subscription", { p_business: businessId, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  if (e) throw e;
  try { localStorage.setItem(SAVED, `${businessId}|${j.endpoint}|${Date.now()}`); } catch {}
  window.dispatchEvent(new Event("bos-push"));
}
// Must run from a touch: the phone only asks the question then.
export async function enablePush(businessId: string): Promise<PushState> {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "denied" : "off";
  await register(businessId); return "on";
}
// Phones drop or change the address now and then. Checked at each opening, sent again when it changed, and once a day.
export async function keepPush(businessId: string) {
  try {
    if (!navigator.onLine || !("Notification" in window) || Notification.permission !== "granted" || !("PushManager" in window)) return;
    if (localStorage.getItem("bos.push.off")) return;
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    const [b, e, t] = (localStorage.getItem(SAVED) ?? "").split("|");
    if (!sub || b !== businessId || e !== sub.endpoint || Date.now() - Number(t) > 86400000) await register(businessId);
  } catch {}
}
export async function disablePush() {
  const sub = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
  if (sub) { await supabase.rpc("remove_push_subscription", { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
  try { localStorage.removeItem(SAVED); } catch {}
}
export const testPush = () => supabase.functions.invoke("notify", { body: { test: true } }).then(({ data, error }) => !error && !!(data as { sent?: number })?.sent);
// Reading a conversation removes its notification.
export async function clearPush(channel: string) {
  try { const reg = await navigator.serviceWorker?.getRegistration("/"); for (const n of (await reg?.getNotifications({ tag: "chat-" + channel })) ?? []) n.close(); } catch {}
}
