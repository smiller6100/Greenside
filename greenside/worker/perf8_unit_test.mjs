// PERF8 — unit checks for the update-safety rule (src/lib/swUpdate.ts), the chunk-error classifier
// (src/lib/lazyScreen.ts) and the static PWA / code-splitting contract (App.tsx, sw.js, manifest, index.html).
// The running-app side (real service worker, real IndexedDB outbox, real reload) is ux/perf8_pwa_test.mjs.
import { buildSync } from "esbuild";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const dir = mkdtempSync(join(tmpdir(), "perf8-")); const out = join(dir, "perf8.mjs");
buildSync({ stdin: { contents: 'export * from "./src/lib/swUpdate"; export * as ob from "./src/lib/outbox"; export { isChunkError } from "./src/lib/lazyScreen";', resolveDir: process.cwd(), loader: "ts" },
  bundle: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], outfile: out, logLevel: "silent", define: { "process.env.NODE_ENV": '"production"' } });
const M = await import(pathToFileURL(out).href);
rmSync(dir, { recursive: true, force: true });

// ---- scoring routes defer the prompt ----
ok(M.scoringRoute("#/r/ABCD", null), "#/r/<code> is scoring");
ok(M.scoringRoute("#/r/ABCD-2", null), "#/r/<code>-<group> is scoring");
ok(M.scoringRoute("#/cup/G9MY", null), "#/cup/<code> (Ryder Cup event) is scoring");
ok(M.scoringRoute("#/t/PYDT", null), "#/t/<code> (tournament) is scoring");
ok(M.scoringRoute("", "ABCD"), "an open round (route code) is scoring whatever the hash");
for (const h of ["", "#/", "#/history", "#/stats", "#/cup", "#/leagues", "#/org/o_1", "#/profile", "#/bag"]) ok(!M.scoringRoute(h, null), `${h || "(empty)"} is not scoring`);

// ---- safety decisions (in-memory outbox in node = the non-durable fallback) ----
const s0 = await M.updateSafety("#/", null, true);
ok(s0.safe && s0.reason === null, "Home, online, empty outbox -> safe");
ok((await M.updateSafety("#/", null, false)).reason === "offline", "offline -> deferred (offline)");
ok((await M.updateSafety("#/r/AB12", null, true)).reason === "scoring", "round open -> deferred (scoring)");
ok((await M.updateSafety("#/r/AB12", null, false)).reason === "scoring", "scoring wins over offline (the stronger reason is shown)");
const base = { env: "prod", scorer: "p1", authId: "guest", player: "p1", basis: 0 };
const e1 = await M.ob.enqueueOp({ ...base, code: "AB12", kind: "score", hole: 3, value: 5 });
ok((await M.updateSafety("#/history", null, true)).reason === "queued", "an unsent round op -> deferred (queued)");
await M.ob.markUnavailable("AB12", "guest", "round-gone");
ok((await M.updateSafety("#/history", null, true)).reason === "not-durable", "held for a round that is gone: no longer 'queued', and this non-durable phone still defers (the reload would lose it)");
await M.ob.markUnavailable("AB12", "guest", null);
{ const other = await M.ob.enqueueOp({ ...base, authId: "acctB:p1", code: "CD34", kind: "score", hole: 3, value: 5 }); await M.ob.markAcked(e1.opId);
  ok((await M.updateSafety("#/history", null, true)).reason === "not-durable", "held for another sign-in: not 'queued' for this one; a non-durable phone still defers");
  await M.ob.markAcked(other.opId); }
await M.ob.markAcked(e1.opId);
ok((await M.updateSafety("#/history", null, true)).safe, "op acknowledged -> safe again");
const e2 = await M.ob.enqueueOp({ ...base, code: M.ob.CUP_PREFIX + "G9MY", kind: "score", hole: 1, value: 4 });
ok((await M.updateSafety("#/", null, true)).reason === "queued", "an unsent Ryder Cup op -> deferred (queued)");
await M.ob.markRejected(e2.opId, "forbidden");
// a terminal rejection is not replayed; in a durable outbox it survives a reload, but this in-memory fallback is NOT
// durable, so anything it still holds would be lost by a reload -> still deferred
ok(!M.ob.durable() && (await M.updateSafety("#/", null, true)).reason === "not-durable", "non-durable outbox still holding an entry -> deferred (not-durable)");
await M.ob.discardRejected(e2.opId);
ok((await M.updateSafety("#/", null, true)).safe, "outbox empty -> safe");

// ---- chunk errors (a stale page after a deploy / offline first visit) ----
ok(M.isChunkError(new TypeError("Failed to fetch dynamically imported module: https://x/assets/Cup-abc.js")), "Chromium chunk failure recognised");
ok(M.isChunkError(new TypeError("Importing a module script failed.")), "Safari chunk failure recognised");
ok(M.isChunkError(new TypeError("error loading dynamically imported module")), "Firefox chunk failure recognised");
ok(!M.isChunkError(new Error("Cannot read properties of undefined")), "an ordinary render error is not treated as a chunk error");

// ---- static contract ----
const app = readFileSync("src/App.tsx", "utf8");
for (const s of ["Stats", "Profile", "Leagues", "Tournament", "Cup", "CourseMgmt", "PublicSignup", "GroupCheckin", "JoinOuting", "ImportRound", "MyBag", "Friends", "ClubTv", "TourWatch", "PaceShare", "Round"]) {
  ok(new RegExp(`const ${s} = lazyScreen\\(`).test(app) && !new RegExp(`^import ${s} from`, "m").test(app), `${s} is a route chunk (lazy), not in the entry`);
}
ok(/^import Home from "\.\/screens\/Home"/m.test(app), "Home (the launch screen) stays in the entry chunk");
ok(/^import History from "\.\/screens\/History"/m.test(app), "History (the golfer's offline record) stays in the entry chunk");
ok(/<RouteBoundary /.test(app), "routed screen wrapped in the Suspense + chunk-error boundary");
ok(/if \(onHome\) return prefetchRound\(\)/.test(app) && !/\.preload\(\)/.test(app), "only the round chunk is warmed, and only from Home");
const main = readFileSync("src/main.tsx", "utf8");
ok(/loadRound\(\)/.test(main) && /initSwUpdates\(\)/.test(main) && !/navigator\.serviceWorker\.register/.test(main), "main.tsx: round deep link starts its chunk; SW registration goes through swUpdate");
const sw = readFileSync("public/sw.js", "utf8");
ok(/const CACHE = "gss-shell-" \+ VERSION/.test(sw) && /k\.startsWith\("gss-"\)/.test(sw), "sw.js keeps the gss- cache scope and only cleans gss- caches");
ok(!/skipWaiting\(\)\)\s*\)/.test(sw) && /e\.data\.type === "SKIP_WAITING"\) self\.skipWaiting\(\)/.test(sw), "sw.js never skips waiting on install; only on the app's SKIP_WAITING message");
ok(/url\.pathname\.startsWith\("\/api"\)\) return/.test(sw), "sw.js still never caches /api (privacy)");
// The worker's own source, run against a stand-in for the browser's cache and for the host. The host behaves as the
// configured static hosting does: "/index.html" is redirected to "/", and a file it does not have is answered with the
// app's page (200, text/html).
{ const site = "https://app.test", HTML = "text/html; charset=utf-8", JS = "text/javascript";
  const res = (body, type, redirected = false) => ({ ok: true, type: "basic", redirected, body, headers: { get: (h) => (h === "content-type" ? type : null) }, clone() { return this; } });
  const run = (stored, host) => {
    const at = (r) => { const u = new URL(typeof r === "string" ? r : r.url, site); return u.origin + u.pathname; };
    const store = new Map(Object.entries(stored).map(([k, v]) => [at(k), v])), on = {}, deny = () => { throw new Error("skipWaiting on install"); };
    const get = async (r) => { const p = new URL(at(r)).pathname; return p === "/index.html" ? res(host["/"], HTML, true) : p === "/" ? res(host["/"], HTML) : host[p] ? res(host[p], JS) : res(host["/"], HTML); };
    const c = { match: async (r) => store.get(at(r)), put: async (r, v) => { store.set(at(r), v); }, add: async (r) => { store.set(at(r), await get(r)); }, keys: async () => [...store.keys()].map((url) => ({ url })), delete: async (r) => store.delete(at(r)) };
    new Function("self", "caches", "fetch", sw)({ location: { origin: site }, addEventListener: (t, f) => { on[t] = f; }, skipWaiting: deny, clients: { claim() {} } }, { open: async () => c, match: c.match, keys: async () => [], delete: async () => true }, get);
    const fire = async (type, ev = {}) => { const w = []; on[type]({ ...ev, waitUntil: (p) => w.push(p), respondWith: (p) => w.push(p) }); const out = await Promise.all(w); await new Promise((r) => setTimeout(r, 5)); return out[0]; };
    return { fire, body: (k) => store.get(at(k))?.body, redirected: (k) => store.get(at(k))?.redirected, has: (k) => store.has(at(k)) };
  };
  const first = run({}, { "/": "page 1", "/assets/a1.js": "a1" }); await first.fire("install");
  ok(first.body("/index.html") === "page 1" && first.redirected("/index.html") === false && first.body("/") === "page 1", "sw.js: a first install stores the page itself, not the host's redirect (a browser refuses a redirected copy offline)");
  const up = run({ "/index.html": res("page 1", HTML), "/": res("page 1", HTML), "/assets/a1.js": res("a1", JS) }, { "/": "page 2", "/assets/a2.js": "a2" }); await up.fire("install");
  ok(up.body("/index.html") === "page 1" && up.body("/") === "page 1" && up.body("/assets/a1.js") === "a1", "sw.js: installing an update leaves the stored page and its files in place (the previous version may still be in a round and be reopened with no signal)");
  await up.fire("fetch", { request: { url: site + "/", method: "GET", mode: "navigate" } });
  ok(up.body("/index.html") === "page 2", "sw.js: the next page load with signal stores the new page");
  const bad = run({ "/index.html": res("page 1", HTML, true) }, { "/": "page 2" }); await bad.fire("install");
  ok(bad.body("/index.html") === "page 2" && bad.redirected("/index.html") === false, "sw.js: a stored redirected copy, which can never be opened, is replaced");
  const gone = run({ "/index.html": res("page 2", HTML) }, { "/": "page 2", "/assets/a2.js": "a2" });
  await gone.fire("fetch", { request: { url: site + "/assets/a1.js", method: "GET", mode: "cors" } }); await gone.fire("message", { data: { type: "WARM", urls: ["/assets/a0.js", "/assets/a2.js"] } });
  ok(!gone.has("/assets/a1.js") && !gone.has("/assets/a0.js") && gone.body("/assets/a2.js") === "a2", "sw.js: a script the host no longer has is answered with a page, and that is never stored as the script");
  const heal = run({ "/index.html": res("page 2", HTML), "/assets/a1.js": res("page 2", HTML), "/assets/a2.js": res("a2", JS) }, { "/": "page 2" }); await heal.fire("install");
  ok(!heal.has("/assets/a1.js") && heal.body("/assets/a2.js") === "a2" && heal.body("/index.html") === "page 2", "sw.js: a page an earlier version stored under a script's name is removed on install, nothing else is"); }
const man = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
ok(man.short_name === "GS2" && man.display === "standalone" && man.start_url === "/" && man.scope === "/", "manifest: GS2, standalone, start_url/scope '/'");
ok(man.icons.some((i) => i.purpose === "maskable" && i.sizes === "512x512") && man.icons.some((i) => i.purpose === "any" && i.sizes === "192x192"), "manifest: any + maskable icons");
for (const i of man.icons) ok(existsSync(join("public", i.src)), `icon file exists: ${i.src}`);
const html = readFileSync("index.html", "utf8");
ok(/navigator\.serviceWorker\.register\("\/sw\.js"\)/.test(html) && /navigator\.onLine/.test(html), "index.html registers the worker early, and only online");
ok(/rel="manifest"/.test(html) && /rel="apple-touch-icon"/.test(html) && /apple-mobile-web-app-capable/.test(html) && /apple-mobile-web-app-title" content="GS2"/.test(html), "index.html: manifest, apple-touch-icon, apple-mobile-web-app meta");
const round = readFileSync("src/screens/Round.tsx", "utf8").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");   // JSX comments mention the old form
ok(!/<(FullCard|ScrambleCard|GamesPanel|TeamsPanel|FieldSkinsPanel|ContestsPanel|FlightsPanel|ResultsPanel|ContestCard) \/>/.test(round), "Round: no inner panel is mounted as <Panel /> (each render would remount it)");
ok(/parked=\{at !== "hole"/.test(round) && /\(at === "hole" \|\| holeKept\) && \(/.test(round), "Round: the hole view is parked, not unmounted, while the Scorecard and its sections show");

console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
