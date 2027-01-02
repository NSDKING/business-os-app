// Receives push notifications (each new message, P-050) and opens the conversation when tapped.
// One notification per conversation, with its last five messages. Quiet when the app is on screen.
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch {}
  e.waitUntil((async () => {
    const tag = d.tag || "bos";
    const before = (await self.registration.getNotifications({ tag }))[0];
    const old = (before && before.data) || {};
    const lines = [...(d.channel ? old.lines || [] : []), d.body || ""].slice(-5), n = (d.channel ? old.n || 0 : 0) + 1;
    const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).some((c) => c.visibilityState === "visible");
    await self.registration.showNotification((d.title || "Business OS") + (n > 1 ? ` (${n})` : ""), {
      body: lines.join("\n"), tag, renotify: !open, silent: open, ...(open ? {} : { vibrate: [200, 100, 200] }),
      icon: "/icon-192.png", badge: "/icon-192.png", timestamp: Date.now(), data: { channel: d.channel, message: d.message, lines, n },
    });
  })());
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const { channel } = e.notification.data || {};
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    // Already open: show the conversation without loading everything again.
    for (const c of cs) if ("focus" in c) { c.postMessage({ open: channel || null }); return c.focus(); }
    return self.clients.openWindow(channel ? `/?c=${channel}` : "/");
  }));
});

// The app opens from the phone's own copy, at once, then the newest version is fetched for the next opening (P-022, P-051).
// A new version is only put in place once all its files are here, so a weak network never leaves half of it. All the screens are kept too, to work without a network.
const SHELL = "bos-shell-v2";
const files = (html) => [...new Set(html.match(/\/_next\/static\/[^"'\\ ]+\.(?:js|css|woff2)/g) || [])];
async function renew() {
  const res = await fetch("/", { cache: "no-store" }); if (!res.ok || res.redirected) return;
  const c = await caches.open(SHELL), html = await res.clone().text(), old = await c.match("/");
  if (old && (await old.text()) === html) return;
  const keep = async (f) => { const m = await c.match(f); if (m) return m; const r = await fetch(f); if (!r.ok) throw new Error(f); await c.put(f, r.clone()); return r; };
  const later = new Set(); // the screens that the first files load when needed
  for (const f of files(html)) { const r = await keep(f); if (f.endsWith(".js")) for (const x of (await r.text()).match(/static\/chunks\/[\w~.-]+\.(?:js|css)/g) || []) later.add("/_next/" + x); }
  for (const f of later) await keep(f);
  await c.put("/", res);
  const keys = (await c.keys()).filter((k) => k.url.includes("/_next/static/")); // files of old versions go, the oldest first
  for (const k of keys.slice(0, Math.max(0, keys.length - 150))) await c.delete(k);
}
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(renew().catch(() => {})); });
self.addEventListener("activate", (e) => e.waitUntil(caches.delete("bos-shell-v1").then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const r = e.request; const u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== self.location.origin) return;
  if (r.mode === "navigate" && u.pathname === "/") {
    const fresh = renew().catch(() => {}); e.waitUntil(fresh);
    e.respondWith(caches.open(SHELL).then((c) => c.match("/")).then((m) => m || fetch(r)));
  } else if (r.mode === "navigate") {
    e.respondWith(fetch(r).then((res) => { if (res.ok) { const c = res.clone(); caches.open(SHELL).then((x) => x.put(r, c)); } return res; })
      .catch(() => caches.match(r).then((m) => m || caches.match("/") || Response.error())));
  } else if (u.pathname.startsWith("/_next/static/") || /\.(png|svg|ico|webmanifest)$/.test(u.pathname)) {
    e.respondWith(caches.match(r).then((m) => m || fetch(r).then((res) => { if (res.ok) { const c = res.clone(); caches.open(SHELL).then((x) => x.put(r, c)); } return res; })));
  }
});
