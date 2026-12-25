// PERF8 (#32) — the service-worker update experience.
//
// The new public/sw.js no longer takes over by itself: a new version installs and then WAITS. This module
// notices the waiting version and lets the golfer apply it from a calm in-app prompt (components/UpdatePrompt).
//
// The rule (owner directive): an update NEVER reloads the app by itself, and the prompt is not even offered
// while reloading could cost anything:
//   - an everyday round, Ryder Cup or tournament screen is open (active scoring),
//   - the device is offline,
//   - an operation this sign-in queued is still on its way: round score/stat ops and Ryder Cup ops in the durable outbox,
//   - the outbox is the in-memory fallback (no IndexedDB) and holds anything at all (it would not survive),
//   - a write to the server (a league submission, account sync, any POST/PUT/PATCH/DELETE) is in flight.
// When the state becomes safe again (round left, back online, queue drained) the prompt appears. Applying the
// update only swaps the service worker and reloads once; the outbox lives in IndexedDB, so queued work
// survives the reload either way (verified by ux/perf8_pwa_test.mjs).
import { currentAccountPart, isAccountOp } from "./heldScores";
import { pendingRoundCodes, cupEntries, durable, unsettledRoundCodes } from "./outbox";

export type UpdateState = { waiting: boolean; safe: boolean; reason: string | null };
type Listener = (s: UpdateState) => void;

let reg: ServiceWorkerRegistration | null = null;
let waiting = false;
let reloading = false;
let inflightWrites = 0;
const listeners = new Set<Listener>();
let last: UpdateState = { waiting: false, safe: false, reason: null };
let routeCode: string | null = null;

/** True when the hash is a live scoring surface (a reload there could interrupt score entry). */
export function scoringRoute(hash: string, code: string | null): boolean {
  if (code) return true;
  return /^#\/(r|cup|t)\/[A-Za-z0-9]/.test(hash || "");
}

export async function updateSafety(hash: string, code: string | null, online: boolean): Promise<{ safe: boolean; reason: string | null }> {
  if (scoringRoute(hash, code)) return { safe: false, reason: "scoring" };
  if (!online) return { safe: false, reason: "offline" };
  if (inflightWrites > 0) return { safe: false, reason: "writing" };
  try {
    // Only what THIS sign-in still has on its way holds the update back. A change kept for another sign-in, or for a round
    // that is gone, may wait for ever: it is stored on the phone, survives the reload, and must not pin the phone to an
    // old version. (On a phone that cannot store, the check below still defers for anything held at all.)
    const me = currentAccountPart();
    if ((await pendingRoundCodes()).some((r) => isAccountOp(r, me) && !r.unavailableAt)) return { safe: false, reason: "queued" };
    if ((await cupEntries()).some((e) => isAccountOp(e, me) && !e.acked && !e.conflict && e.rejected == null)) return { safe: false, reason: "queued" };
    if (!durable() && (await unsettledRoundCodes(true)).length) return { safe: false, reason: "not-durable" };
  } catch { return { safe: false, reason: "unknown" }; }   // can't read the queue: fail safe (no prompt)
  return { safe: true, reason: null };
}

async function evaluate() {
  const s = waiting ? await updateSafety(location.hash, routeCode, navigator.onLine) : { safe: false, reason: null };
  const next = { waiting, safe: s.safe, reason: s.reason };
  if (next.waiting !== last.waiting || next.safe !== last.safe || next.reason !== last.reason) { last = next; listeners.forEach((l) => l(next)); }
  (window as any).__gsUpdate = next;   // read-only handle for the running-app gate
}

export function onUpdateState(fn: Listener): () => void { listeners.add(fn); fn(last); return () => { listeners.delete(fn); }; }
export function setRouteCode(code: string | null) { routeCode = code; void evaluate(); }
export function recheckUpdate() { void evaluate(); }

/** The golfer chose to update: activate the waiting worker, then reload once when it takes control. */
export async function applyUpdate(): Promise<boolean> {
  const s = await updateSafety(location.hash, routeCode, navigator.onLine);
  if (!s.safe || !reg?.waiting) { void evaluate(); return false; }
  reloading = true;
  reg.waiting.postMessage({ type: "SKIP_WAITING" });
  // controllerchange reloads; if it never fires (an old worker that ignores the message), reload anyway — the
  // golfer asked for it and the state was just verified safe.
  setTimeout(() => { if (reloading) location.reload(); }, 4000);
  return true;
}

// Count writes in flight so an update never reloads under a league submission or any other POST.
function trackWrites() {
  const orig = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const m = String(init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (m === "GET" || m === "HEAD") return orig(input as any, init);
    inflightWrites++;
    return orig(input as any, init).finally(() => { inflightWrites = Math.max(0, inflightWrites - 1); if (waiting) void evaluate(); });
  };
}

function watch(r: ServiceWorkerRegistration) {
  reg = r;
  const mark = () => { const w = !!(r.waiting && navigator.serviceWorker.controller); if (w !== waiting) { waiting = w; void evaluate(); } };
  mark();
  r.addEventListener("updatefound", () => {
    const sw = r.installing; if (!sw) return;
    sw.addEventListener("statechange", () => { if (sw.state === "installed") mark(); });
  });
}

// First visit: this page's script and stylesheet loaded before the worker controlled the page, so the worker never
// cached them and the app could not reopen without signal until a second online visit. Tell the active worker which
// same-origin static files this page has loaded; it stores the ones it does not have (public/sw.js WARM). Sent once
// the worker is active and once more a few seconds later (chunks loaded in between).
function warmShell() {
  const send = (r: ServiceWorkerRegistration) => {
    try {
      const urls = new Set<string>();
      const add = (u: string | null | undefined) => { if (!u) return; try { const x = new URL(u, location.href); if (x.origin === location.origin && !x.pathname.startsWith("/api") && /\.(js|css|woff2?|svg|png|ico|webmanifest)$/i.test(x.pathname)) urls.add(x.pathname + x.search); } catch { /* */ } };
      document.querySelectorAll("script[src], link[rel=stylesheet][href], link[rel=modulepreload][href]").forEach((el) => add(el.getAttribute("src") || el.getAttribute("href")));
      for (const e of performance.getEntriesByType("resource")) add(e.name);
      if (urls.size) r.active?.postMessage({ type: "WARM", urls: [...urls] });
    } catch { /* non-fatal */ }
  };
  navigator.serviceWorker.ready.then((r) => { send(r); setTimeout(() => send(r), 6000); }).catch(() => { /* */ });
}

const CHECK_EVERY = 30 * 60 * 1000;
export function initSwUpdates() {
  if (!("serviceWorker" in navigator)) return;
  try { trackWrites(); } catch { /* */ }
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (reloading) { reloading = false; location.reload(); } });
  // Register right away (sw.js is ~3 kB and its install precache is a few small shell files), and only while online:
  // registering offline, or going offline while the script is still being fetched, only logs a fetch error; the
  // already-installed worker keeps serving the app meanwhile.
  const register = () => {
    if (!navigator.onLine) { window.addEventListener("online", register, { once: true }); return; }
    const early: Promise<ServiceWorkerRegistration> | undefined = (window as any).__gsSwReg;   // index.html started it
    (window as any).__gsSwReg = undefined;
    (early || navigator.serviceWorker.register("/sw.js")).then((r) => {
      watch(r);
      warmShell();
      // An installed PWA can stay open for days without a navigation, so look for a new version when the app
      // comes back to the foreground (at most every 30 min: one small sw.js request, no recurring cost).
      let lastCheck = Date.now();
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && Date.now() - lastCheck > CHECK_EVERY) { lastCheck = Date.now(); r.update().catch(() => { /* offline */ }); }
      });
    }).catch(() => { /* non-fatal */ });
  };
  register();
  for (const ev of ["hashchange", "online", "offline", "gs-cupops", "focus"]) window.addEventListener(ev, () => void evaluate());
  setInterval(() => { if (waiting) void evaluate(); }, 4000);
}
