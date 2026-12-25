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
const VERSION = "gss-gs2-v3";  // DESIGN9 — Coastal/Apex favicon + manifest colours. PERF8 — manifest + icons in the shell; update now waits for the golfer (gss- scope preserved)
const CACHE = "gss-shell-" + VERSION;
const SHELL = ["/favicon.svg", "/manifest.webmanifest"];   // icons are only read at install time
const isPage = (res) => /text\/html/i.test((res && res.headers && res.headers.get("content-type")) || "");

// The page itself, stored only when no usable copy is held. An update installs while the PREVIOUS version may still be
// running in a round, and shares its cache: replacing the stored page then paired the new page with script files this
// phone does not have, so the app would not reopen without signal until it had been online again. The stored page is
// refreshed by the next page load that has signal (below), together with that page's own files. It is fetched as "/":
// the host answers "/index.html" with a redirect, and a browser refuses a redirected copy as a page.
function page(c) {
  return c.match("/index.html").then((hit) => (hit && !hit.redirected) ? null
    : fetch("/").then((res) => (res && res.ok && !res.redirected) ? Promise.all([c.put("/index.html", res.clone()), c.put("/", res)]) : null)).catch(() => {});
}
// Earlier versions did store that page under the name of a script the host no longer had (see the last rule below):
// such copies are removed, so the script loads again if a rollback brings it back.
function dropPagesStoredAsFiles(c) {
  return c.keys().then((keys) => Promise.all(keys.filter((k) => /\.(js|css)$/i.test(new URL(k.url).pathname))
    .map((k) => c.match(k).then((hit) => (isPage(hit) ? c.delete(k) : null))))).catch(() => {});
}

// PERF8 (#32) — a new version installs and then WAITS. It never takes over a running app by itself: the app
// shows a calm "Update available" prompt only when updating is safe (no active scoring, online, no queued
// operations) and sends SKIP_WAITING when the golfer taps Update (src/lib/swUpdate.ts). A first install (no
// previous worker) activates immediately, as before.
self.addEventListener("install", (e) => {
  // each entry on its own: one missing icon must never leave the app without an offline shell
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all([page(c), dropPagesStoredAsFiles(c), ...SHELL.map((u) => c.add(u).catch(() => {}))])));
});

// First visit: the page's own script and stylesheet were fetched BEFORE this worker took control, so they never went
// through the runtime cache below, and a golfer who lost signal during their very first round and reopened the app
// got a blank page. The page now tells the worker which same-origin static files it has loaded (WARM); any that are
// not cached yet are fetched (normally straight from the browser's HTTP cache) and stored. /api is never cached.
function warm(urls) {
  return caches.open(CACHE).then((c) => Promise.all(urls.slice(0, 120).map((u) => {
    let url; try { url = new URL(u, self.location.origin); } catch { return null; }
    if (url.origin !== self.location.origin || url.pathname.startsWith("/api") || url.pathname === "/sw.js" || url.pathname === "/version.json") return null;
    return c.match(url.href).then((hit) => hit || fetch(url.href).then((res) => { if (res && res.ok && res.type === "basic" && !isPage(res)) return c.put(url.href, res); }))
      .catch(() => {});
  })));
}

self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
  if (e.data && e.data.type === "WARM" && Array.isArray(e.data.urls)) e.waitUntil(warm(e.data.urls));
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
  // The build stamp says which revision is live, so it always comes from the network: never from this cache, and
  // opening it in the browser never replaces the cached app shell (the navigation rule below would store it as one).
  if (url.pathname === "/version.json") return;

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
  // After a deploy the host answers a script file that no longer exists with the app's page (200, text/html). That is
  // never stored as the script: the file would stay broken on this phone even when a rollback brings it back.
  e.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === "basic" && !isPage(res)) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
    })
  );
});
