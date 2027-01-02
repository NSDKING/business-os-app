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

// Offline shell (P-022): the app opens without a connection. Pages: network first, last copy when offline. Built files: cache first.
const SHELL = "bos-shell-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const r = e.request; const u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== self.location.origin) return;
  if (r.mode === "navigate") {
    e.respondWith(fetch(r).then((res) => { const c = res.clone(); caches.open(SHELL).then((x) => x.put(r, c)); return res; })
      .catch(() => caches.match(r).then((m) => m || caches.match("/") || Response.error())));
  } else if (u.pathname.startsWith("/_next/static/") || /\.(png|svg|ico|webmanifest)$/.test(u.pathname)) {
    e.respondWith(caches.match(r).then((m) => m || fetch(r).then((res) => { const c = res.clone(); caches.open(SHELL).then((x) => x.put(r, c)); return res; })));
  }
});
