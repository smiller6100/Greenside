// LOAD9 (Package 9 §4) — unit + contract checks for the loading work. The running-app side is ux/load9_app_test.mjs
// and the measurements are ux/load9_bench.mjs.
//  - GolfRound: a socket to a MISSING round is accepted and closed with 4404 (so the client needs no existence GET); an
//    existing round still gets its state; nothing is stored for a missing round.
//  - pushDurable.roundSig: ignores savedAt only; any content change, a different account tag, a stat, an end changes it.
//  - Static contracts: useRound connects at once with a one-time fallback probe; HoleMapGL readies on the STYLE (not
//    "load"), its watchdog no longer depends on tiles, the imagery is never stored by the service worker; route preload
//    plugin wired; one shared GsLoading used by the route fallback, round, Course Management, Cup, league, tournament
//    and the hole map; Course Management's speculative club is account-scoped and re-verified.
import { buildSync } from "esbuild";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const src = (p) => readFileSync(join(process.cwd(), p), "utf8");

// ---------- GolfRound 4404 ----------
{
  const DO = (c) => ({ className: c, useSQLite: true });
  const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(process.cwd(), "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
  await mf.ready;
  const base = "http://127.0.0.1";
  const open = async (code) => {
    const r = await mf.dispatchFetch(`${base}/api/round/${code}/connect?caps=delta`, { headers: { Upgrade: "websocket" } });
    const ws = r.webSocket; const got = { status: r.status, msgs: [], close: null };
    if (ws) { ws.addEventListener("message", (e) => got.msgs.push(String(e.data))); ws.addEventListener("close", (e) => { got.close = { code: e.code, reason: e.reason }; }); ws.accept(); }
    await sleep(250); return { got, ws };
  };
  const miss = await open("NOPE77");
  ok(miss.got.status === 101, `missing round: the upgrade is accepted (${miss.got.status})`);
  ok(miss.got.close && miss.got.close.code === 4404, `missing round: closed with 4404 (${JSON.stringify(miss.got.close)})`);
  ok(miss.got.msgs.length === 0, "missing round: no state frame is sent");
  const get = await mf.dispatchFetch(`${base}/api/round/NOPE77`);
  ok(get.status === 404, `missing round: still 404 on the plain GET afterwards (nothing was created) (${get.status})`);
  await get.text();
  const created = await (await mf.dispatchFetch(`${base}/api/round`, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.7" }, body: JSON.stringify({ name: "T", courseName: "C", players: [{ id: "p1", name: "A" }], course: [{ num: 1, par: 4, si: 1, yards: 380 }], formats: { gross: true } }) })).json();
  const hit = await open(created.code);
  ok(hit.got.status === 101 && !hit.got.close, "existing round: the socket stays open");
  ok(hit.got.msgs.some((m) => /"type":"(state|snapshot)"|"players"/.test(m)), "existing round: the initial state arrives");
  try { hit.ws.close(); } catch { /* */ }
  await mf.dispose();
}

// ---------- pushDurable.roundSig ----------
{
  const dir = mkdtempSync(join(tmpdir(), "load9-")); const out = join(dir, "l9.mjs");
  buildSync({ stdin: { contents: 'export { roundSig } from "./src/lib/pushDurable";', resolveDir: process.cwd(), loader: "ts" }, bundle: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], outfile: out, logLevel: "silent" });
  const { roundSig } = await import(pathToFileURL(out).href);
  rmSync(dir, { recursive: true, force: true });
  const s0 = { code: "AB12", savedAt: 1, me: "p1", scores: { p1: { 1: 4 } }, stats: {}, endedAt: 0, acct: "a1" };
  ok(roundSig(s0) === roundSig({ ...s0, savedAt: 999 }), "the signature ignores savedAt (a re-open of an unchanged round)");
  ok(roundSig(s0) !== roundSig({ ...s0, scores: { p1: { 1: 5 } } }), "a changed score changes the signature");
  ok(roundSig(s0) !== roundSig({ ...s0, stats: { p1: { 1: { putts: 2 } } } }), "a recorded stat changes it");
  ok(roundSig(s0) !== roundSig({ ...s0, endedAt: 5 }), "ending the round changes it");
  ok(roundSig(s0) !== roundSig({ ...s0, acct: "a2" }), "a different account tag changes it");
  const pd = src("src/lib/pushDurable.ts");
  ok(/gs:pushsig:\$\{acct\}:\$\{code\}/.test(pd), "the confirmed signature is stored per ACCOUNT and round");
  ok(/pushRoundConfirmed\(snap\)\.then\(\(ok\) => \{ if \(ok\)/.test(pd), "it is recorded only after the server CONFIRMED the push");
  ok(/pushRoundIfChanged\(snap\)\) lastCloudPush\.current = now/.test(src("src/screens/Round.tsx")), "Round pushes through the durable skip; the 20 s window starts only on a real push");
}

// ---------- static contracts ----------
{
  const ur = src("src/lib/useRound.ts");
  ok(!/verify the round exists before opening a socket/.test(ur) && /\n    connect\(\);\n/.test(ur), "useRound connects at once (no serial existence GET)");
  ok(/e\.code === 4404\) \{ setMissing\(true\)/.test(ur), "the socket's 4404 shows Round not found");
  ok(/if \(!opened && !probed\) \{ probed = true; fetch\(`\/api\/round\/\$\{code\}`[,)]/.test(ur), "a server without 4404: one fallback existence check after the first failed open");
  const gr = src("worker/GolfRound.ts");
  ok(/close\(4404, "round not found"\)/.test(gr) && /status: 101, webSocket: gone\[0\]/.test(gr), "GolfRound closes a missing round's socket with 4404");
  const hm = src("src/components/HoleMapGL.tsx");
  ok(/map\.once\("style\.load", onStyle\)/.test(hm) && !/map\.on\("load"/.test(hm), "HoleMapGL sets the hole up on style.load, not on load (which waits for every tile)");
  ok(/if \(!styleUp\) setMapFail\(true\)/.test(hm) && !/isStyleLoaded\(\)\) setMapFail/.test(hm), "the 12 s watchdog asks whether the style parsed, not whether tiles arrived");
  ok(/gsl-imgchip/.test(hm) && /setImagery\("failed"\)/.test(hm), "tile failure is a chip, not a cover");
  ok(/type: "background"/.test(hm) && /--gsl-map-bg/.test(hm), "a token-coloured background under the imagery");
  ok(/framePlayingView\(a0, cw, ch/.test(hm) && /new maplibregl\.Map\(\{[\s\S]{0,900}\.\.\.\(initCam \?/.test(hm), "the map is constructed at the playing camera");
  const sw = src("public/sw.js");
  ok(/url\.origin !== self\.location\.origin\) return;/.test(sw), "the service worker ignores cross-origin requests (satellite tiles are never stored: licensing)");
  ok(!/arcgis/i.test(sw), "…and has no imagery cache");
  const geo = src("src/components/hole/useHoleGeometry.ts");
  // P12 §2: the offline copy is still read identity-checked, and is additionally re-judged against the round's card
  // (a cached map of the wrong course is never shown first).
  ok(/const readOk = \(\) => \{ const m: any = readCachedHoleMap\(lat, lng, n, scope, ident\);[^\n]*fitsCard\(m\)/.test(geo) && /const early: any = nonce === 0 \? readOk\(\)/.test(geo), "course geometry: stale-while-revalidate from the identity-checked, card-checked offline cache");
  const vc = src("vite.config.ts"), rp = src("scripts/routePreload.ts");
  ok(/routePreload\(\)/.test(vc) && /modulepreload/.test(rp) && /fetchpriority","low"/.test(rp), "route preload plugin wired (hole map chunks at low priority)");
  const gsl = src("src/components/GsLoading.tsx");
  ok(/setTimeout\(\(\) => \{ setVisible\(true\)/.test(gsl) && /, 150\)/.test(gsl), "GsLoading is invisible for the first 150 ms (no flash, no artificial minimum)");
  ok(/timeoutMs = 12000/.test(gsl) && /You're offline/.test(gsl) && /Retry/.test(gsl), "GsLoading: 12 s timeout -> Retry; offline state");
  ok(/LogoMark/.test(gsl), "GsLoading uses the GS2 G-mark");
  const css = src("src/styles.css"); const blk = css.slice(css.indexOf("/* LOAD9 —"), css.indexOf("/* LOAD9 end */"));
  ok(blk.length > 0 && /prefers-reduced-motion: reduce/.test(blk), "reduced motion handled in the LOAD9 CSS block");
  ok(!/#[0-9a-fA-F]{3,6}\b/.test(blk), "the LOAD9 CSS block uses tokens only (no hard-coded colours)");
  for (const [f, re] of [["src/components/RouteFallback.tsx", /<GsLoading/], ["src/screens/Round.tsx", /<GsLoading label="Opening round"/], ["src/screens/CourseMgmt.tsx", /<GsLoading label="Opening Course Management"/], ["src/screens/Cup.tsx", /<GsLoading label="Opening Ryder Cup"/], ["src/screens/Leagues.tsx", /<GsLoading label="Opening league"/], ["src/screens/Tournament.tsx", /<GsLoading label="Opening tournament"/], ["src/components/hole/HoleExperience.tsx", /<GsLoading inline label="Loading hole"/]])
    ok(re.test(src(f)), `${f.split("/").pop()} uses the shared GsLoading`);
  const cm = src("src/screens/CourseMgmt.tsx");
  ok(/gs:cm:lastOrg:\$\{acct\.id\}/.test(cm), "Course Management's last club is account-scoped");
  ok(/!\(d\.orgs \|\| \[\]\)\.some\(\(o: any\) => o\.orgId === orgRef\.current\)\) \{[^\n]*?orgRef\.current = ""; setOrgId\(""\); setView\(null\)/.test(cm), "…and dropped when the membership read does not confirm it");
  ok(/poll\(\);   \/\/ LOAD9 — the board in parallel/.test(cm), "the org and its board are read in parallel");
  const rd = src("src/screens/Round.tsx");
  ok(/parked=\{at !== "hole"/.test(rd) && /\(at === "hole" \|\| holeKept\) && \(/.test(rd), "Scorecard <-> Hole parks the hole view instead of unmounting it");
  ok(/const pageHole = !satView \|\| holeFallback;/.test(rd), "round open reserves the map frame (no header/cards that vanish)");
  // ...and the fallback itself is decided by the 2.5 s timer ALONE while the map is on its way: nothing else (a held or
  // unmapped hole, added in P12R3) may show the header / cards before the map has arrived.
  ok(/const holeFallbackFor = \(num: number \| undefined\) => \(holeMap == null \? hmLong : /.test(rd) && /const holeFallback = holeFallbackFor\(hole\?\.num\);/.test(rd) && !/satView \|\| holeFallback[^)]*\|\|/.test(rd), "while the hole map is on its way only the 2.5 s timer can show the fallback header / cards");
}

// ---------- useRound, behaviour (the REAL hook, bundled with the React shim: uc_bundle.mjs) ----------
// The static checks above read the source; these run it. An ordinary round's socket is created in the SAME task as the
// mount with no request in front of it; one existence check follows the first socket that never opened, and only one;
// only a round this device already knows (for the signed-in account) as a test-course round asks for a ticket first.
{
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
  globalThis.location = { host: "app.test", protocol: "https:" };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  const fetches = []; let answer = () => ({ status: 200, ok: true, json: async () => ({}) });
  globalThis.fetch = async (url, init) => { fetches.push({ url: String(url), init }); return answer(String(url), init); };
  const socks = [];
  class MockWS { constructor(url) { this.url = url; this.readyState = 0; socks.push(this); } send() {} close() { if (this.readyState === 3) return; this.readyState = 3; this.onclose && this.onclose({ code: this.code || 1006 }); } }
  globalThis.WebSocket = MockWS;
  const { useRound } = await import(pathToFileURL(join(process.cwd(), "uc_bundle.mjs")).href);

  // 1. ordinary round: the socket exists when useRound() returns - nothing awaited, nothing fetched
  useRound("ORDIN", null, "");
  ok(socks.length === 1 && /\/api\/round\/ORDIN\/connect\?caps=delta$/.test(socks[0].url), "behaviour: an ordinary round's socket is created synchronously on mount");
  ok(fetches.length === 0, "behaviour: no request of any kind precedes an ordinary round's socket");
  await sleep(20);
  ok(fetches.length === 0 && socks.length === 1, "behaviour: ...and none follows while the socket is opening");

  // 2. a server without 4404: the first socket that never opened triggers ONE existence check; a 404 ends the retries
  answer = () => ({ status: 404, ok: false, json: async () => ({ error: "not-found" }) });
  socks[0].close();
  ok(fetches.length === 1 && fetches[0].url === "/api/round/ORDIN" && !(fetches[0].init && fetches[0].init.method), "behaviour: one fallback existence GET after the first failed open");
  await sleep(1500);   // past the 1.2 s reconnect delay
  ok(socks.length === 1 && fetches.length === 1, "behaviour: a 404 from the fallback check stops the reconnects (Round not found)");

  // 2b. the check runs once: a round that exists but whose socket keeps failing is retried without further GETs
  fetches.length = 0; socks.length = 0; answer = () => ({ status: 200, ok: true, json: async () => ({}) });
  useRound("FLAKY", null, "");
  socks[0].close(); await sleep(1400);
  ok(socks.length === 2, "behaviour: a round that exists is retried after a failed open");
  socks[1].close(); await sleep(20);
  ok(fetches.length === 1, "behaviour: the existence check is not repeated on later failures");

  // 3. a 4404 close needs no GET at all and ends the retries
  await sleep(1400); fetches.length = 0;
  ok(socks.length === 3, "behaviour: ...while the reconnects go on");
  socks[2].code = 4404; socks[2].close(); await sleep(1400);
  ok(fetches.length === 0 && socks.length === 3, "behaviour: a 4404 close ends on Round not found with no GET and no retry");

  // 4. a round known on this device as a test-course round: the ticket first, then the socket carrying it
  fetches.length = 0; socks.length = 0;
  store.set("gs:account", JSON.stringify({ id: "acctA", secret: "s3cret" }));
  store.set("gs:sbx:acctA:SBXRD", JSON.stringify({ p: "pass-1", e: Date.now() + 60_000 }));
  answer = (url) => (/\/sandbox-pass$/.test(url) ? { status: 200, ok: true, json: async () => ({ ok: true, pass: "pass-2", exp: Date.now() + 60_000, ticket: "tick-1" }) } : { status: 200, ok: true, json: async () => ({}) });
  useRound("SBXRD", null, "");
  ok(socks.length === 0 && fetches.length === 1 && fetches[0].url === "/api/round/SBXRD/sandbox-pass", "behaviour: a known test-course round asks for its ticket before any socket");
  await sleep(20);
  ok(socks.length === 1 && /[?&]sbt=tick-1$/.test(socks[0].url), "behaviour: ...and then opens the socket with that ticket");
  // the same device, an ordinary round, with that account signed in: still synchronous, still no request
  fetches.length = 0; socks.length = 0;
  useRound("ORDI2", null, "");
  ok(socks.length === 1 && fetches.length === 0 && !/sbt=/.test(socks[0].url), "behaviour: a signed-in account's ordinary round still connects at once with no ticket request");
}

console.log(`load9_unit_test: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
