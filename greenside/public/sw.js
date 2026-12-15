// Package B B1-C09 — minimal, privacy-safe offline application shell. Lets an established round be reopened
// after the app is terminated with NO connectivity, using existing hosting (a static file) — no paid service.
//
// Rules:
//  - Only same-origin GET is handled.
//  - /api responses are NEVER cached (authenticated/private data — privacy).
//  - Navigations are network-FIRST, falling back to the cached shell offline, so app UPDATES are picked up
//    when online (and Vite's content-hashed asset URLs invalidate old assets automatically).
//  - Static assets are cache-first with runtime caching, so the shell works offline after one online visit.
//  - Cache is VERSIONED; activate clears old versions.
const VERSION = "gss-gs2-v1";  // GS2-B — deliberate cache bump for the GS2 theme refresh; gss- scope preserved
const CACHE = "gss-shell-" + VERSION;
const SHELL = ["/", "/index.html", "/favicon.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  // D05 — only clean up GSS-owned caches (never another app's caches on this origin).
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("gss-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (req.method !== "GET" || url.origin !== self.location.origin) return;   // only same-origin GET
  if (url.pathname.startsWith("/api")) return;                              // never cache authenticated API (privacy)

  if (req.mode === "navigate") {
    // D05 — network-first; on a successful online fetch REFRESH the cached shell so an offline reopen after
    // an app update uses the latest HTML (paired with Vite's content-hashed assets). Cached shell when offline.
    e.respondWith(
      fetch(req).then((res) => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => { c.put("/index.html", copy.clone()); c.put("/", copy); }); }
        return res;
      }).catch(() => caches.match("/index.html").then((r) => r || caches.match("/")))
    );
    return;
  }
  // Static assets: cache-first, then network (runtime cache). Content-hashed names keep this safe on updates.
  e.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === "basic") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
    })
  );
});
