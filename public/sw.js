// Keeps the home itself available offline. Data and apps always come from the network.
const CACHE = "home-2";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url), page = e.request.mode === "navigate";
  if (e.request.method !== "GET" || u.origin !== location.origin || /^\/(api|run|icon|mcp|authorize|oauth|\.well-known)(\/|$)/.test(u.pathname)) return;
  const pinned = u.pathname.startsWith("/a/");
  if (pinned && !page) return;
  const key = page ? "/" : e.request;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    if (u.pathname.startsWith("/assets/")) { const hit = await c.match(key); if (hit) return hit; }
    // Pinned pages carry that person's own icon link, so they are never stored.
    try { const r = await fetch(e.request); if (r.ok && !pinned) c.put(key, r.clone()); return r; }
    catch { return (await c.match(key)) ?? Response.error(); }
  })());
});
