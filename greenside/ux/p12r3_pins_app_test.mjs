// P12 round 3 — golfer pins in the RUNNING app (built SPA + real worker in miniflare; REAL OpenStreetMap geometry for
// Legend at Bristlecone with hole 5 left out, and its official scorecard).
//   1. Overlay on top of an existing shared map: the course has a saved shared map of 17 holes. Ann pins hole 5 in the
//      hole view. On her device hole 5 is now mapped, on top of the shared holes; the shared map itself is unchanged
//      and the pin waits in the administrators' queue, bound to the course and the revisions it was made against.
//   2. Account switching on one device: signed out, and then signed in as Bob, the same phone shows hole 5 as NOT
//      mapped (the shared holes are still there); Ann signing back in gets her pin back.
//   3. Review (390 and 1280): the administrator sees the pin on its hole beside the scorecard with the distance
//      deltas, opens that hole in the mapping workspace by the deep link, dismisses one pin with a reason, is stopped
//      on an out-of-date pin until they confirm, and accepts Ann's pin with a reason. Only then does every golfer
//      see hole 5.
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error && node ux/p12r3_pins_app_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir } from "./evidence_dir.mjs";
import { blockProduction } from "./p12_netguard.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(process.env.P12R3_PORT), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p12"); mkdirSync(SHOTS, { recursive: true }); const SHOT = process.env.SHOTS !== "0";
const MISSING = 5;
const OSM = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/legend_bristlecone.json"), "utf8"));
const ELS = OSM.elements.filter((e) => !(e.tags && e.tags.golf === "hole" && Number(e.tags.ref) === MISSING));
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) return new Response(JSON.stringify({ elements: ELS }), { headers: { "content-type": "application/json" } });
    if (u.hostname === "api.openstreetmap.org") return new Response("down", { status: 503 });
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = `http://127.0.0.1:${PORT}`;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const saves = [];
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, base);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c);
      const r = await mf.dispatchFetch(`${base}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
      const buf = Buffer.from(await r.arrayBuffer());
      if (u.pathname === "/api/savehole") { try { saves.push({ req: JSON.parse(body.toString()), res: JSON.parse(buf.toString()) }); } catch { /* */ } }
      res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(buf); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => {
  const early = []; let mws = null;
  client.on("message", (data) => { const t = typeof data === "string" ? data : data.toString(); if (mws) { try { mws.send(t); } catch {} } else early.push(t); });
  try { const r = await mf.dispatchFetch(`${base}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade" } });
    mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept();
    mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); mws.addEventListener("close", () => { try { client.close(); } catch {} });
    for (const t of early.splice(0)) { try { mws.send(t); } catch {} } client.on("close", () => { try { mws.close(); } catch {} });
  } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const J = async (r) => r.json().catch(() => ({}));
const hdr = (a) => ({ "content-type": "application/json", ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}) });
const signup = async (u, n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/signup`, { method: "POST", headers: hdr(), body: JSON.stringify({ username: u, password: "secret123", name: n }) })); return { id: d.accountId, secret: d.secret, name: d.name, username: d.username }; };
const adm = async (p, b) => J(await mf.dispatchFetch(`${base}${p}`, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "x-admin-key": "K" }, body: b ? JSON.stringify(b) : undefined }));
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, b) => (await CAT.fetch(`https://do/${path}`, b ? { method: "POST", body: JSON.stringify(b) } : {})).json();
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 60)); } };

// ---- the course, its official card, and a saved SHARED map of 17 holes (hole 5 is not mapped)
const CARDJ = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json"), "utf8"));
const tees = CARDJ.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: CARDJ.rows[t.parRow][i], si: CARDJ.rows[t.siRow][i], yards: y })) }));
const BLUE = tees.find((t) => t.name === "Blue").holes, AT = { lat: 43.1141, lng: -88.3225 }, NAME = "Pin Overlay Golf Club";
const C = await cat("upsert", { name: NAME, where: "Hartland, WI", holes: BLUE, tees, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT });
const KEY = `cid:${C.id}`;
const live = await J(await mf.dispatchFetch(`${base}/api/holemap?lat=${AT.lat}&lng=${AT.lng}&holes=18&hv=1&cid=${C.id}&course=x`));
await cat("savemap", { coordkey: KEY, name: "admin", provenance: "admin", force: true, map: { available: true, holes: live.holes, counts: live.counts, osmName: live.osmName } });
const shared = () => cat(`getmap?key=${encodeURIComponent(KEY)}`);
const s0 = await shared();
ok(live.available && live.holes.length === 17 && !live.holes.some((h) => h.ref === MISSING) && s0.found && s0.map.holes.length === 17, `setup: the shared map has 17 holes; hole ${MISSING} is not mapped (${live.holes?.length})`);
const A = await signup("pinsann", "Ann"), B = await signup("pinsbob", "Bob");
const mkRound = async (a) => (await J(await mf.dispatchFetch(`${base}/api/round`, { method: "POST", headers: hdr(a), body: JSON.stringify({ name: "Pin round", courseName: NAME, courseId: C.id, ...AT, players: [{ id: "p1", name: a.name, hcp: 0 }], course: BLUE }) }))).code;
const RA = await mkRound(A), RB = await mkRound(B);
const PKEY = KEY, keyA = `gs:mypins:a:${A.id}:${PKEY}`, keyB = `gs:mypins:a:${B.id}:${PKEY}`;

const browser = await chromium.launch();
const BLOCK = /fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|basemaps|workers\.dev/; // never the production site
async function newPage(account, W = 390, Hh = 844, plant = {}) {
  const ctx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1 });
  await ctx.route(BLOCK, (r) => r.abort());
  await blockProduction(ctx); // the production site: HTTP and WebSocket (ux/p12_netguard.mjs)
  await ctx.addInitScript((a) => { try { if (sessionStorage.getItem("__s")) return; sessionStorage.setItem("__s", "1"); localStorage.clear(); if (a.acc) localStorage.setItem("gs:account", JSON.stringify(a.acc)); for (const [k, v] of Object.entries(a.plant || {})) localStorage.setItem(k, v); } catch {} }, { acc: account, plant });
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR", String(e).slice(0, 200)); });
  await pg.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 });
  return { ctx, pg };
}
const pinKeys = (pg) => pg.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("gs:mypins:")).sort());
const modeNow = (pg) => pg.waitForFunction(() => { if (document.querySelector(".cap-ui")) return "capture"; if (document.querySelector(".glmap-panel") && !document.querySelector(".cap-ui")) return "mapped"; if (document.querySelector(".hm-pinlink")) return "unmapped"; if (document.querySelector(".holemap-empty .spin")) return null; if (document.querySelector(".holemap-empty")) return "empty"; return null; }, null, { timeout: 20000 }).then((h) => h.jsonValue()).catch(() => "none");
const HOLE_JS = `(() => { const t = (document.querySelector(".glmap-top .gm-hn b")?.textContent || document.querySelector(".holehead .hnum")?.textContent || ""); return Number((t.match(/\\d+/) || [])[0]) || 0; })()`;
const holeNo = (pg) => pg.evaluate(HOLE_JS);
// open the round, take the seat (or watch), open the hole view, and walk to hole n; returns the mode of that hole
const openHole = async (pg, code, who, n) => {
  await pg.goto(`${base}/#/`, { waitUntil: "load" }); await pg.goto(`${base}/#/r/${code}`, { waitUntil: "load" }); await pg.reload({ waitUntil: "load" }); const play = pg.getByRole("button", { name: /^Play$/ }).last(); await play.waitFor({ timeout: 15000 }); await pg.waitForTimeout(500);
  const sheet = pg.locator(".m9-sheet");
  if (await sheet.isVisible().catch(() => false)) { const seat = sheet.locator("button", { hasText: who || "\u0000" }).first(); if (who && await seat.isVisible().catch(() => false)) await seat.click(); else await sheet.getByRole("button", { name: /Just watching/ }).click(); await sheet.waitFor({ state: "hidden", timeout: 8000 }).catch(() => {}); }
  await play.click(); await modeNow(pg);
  for (let i = 0; i < 40; i++) { const cur = await holeNo(pg); if (cur === n || !cur) break;
    await pg.getByRole("button", { name: cur < n ? /next hole/i : /previous hole/i }).first().click({ timeout: 5000 });
    await pg.waitForFunction(([js, k]) => (0, eval)(js) !== k, [HOLE_JS, cur], { timeout: 4000 }).catch(() => {}); }
  await pg.waitForTimeout(400);
  // An unmapped hole shows "no distances" and an OPTIONAL "Add my own pin" link (pinning is never the default screen):
  // `offered` says the golfer had to choose it; the mode returned is what they see after choosing.
  let mode = await modeNow(pg), offered = false;
  if (mode === "unmapped") { offered = true; await pg.locator(".hm-pinlink").first().click(); await pg.locator(".cap-ui").waitFor({ timeout: 10000 }).catch(() => {}); mode = (await pg.locator(".cap-ui").count()) ? "capture" : "unmapped"; }
  return { at: await holeNo(pg), mode, offered };
};
const signOutUi = async (pg) => { await pg.goto(`${base}/#/profile`, { waitUntil: "load" }); await pg.getByRole("button", { name: /Sign out of this device/ }).first().click(); await pg.getByPlaceholder("username").waitFor({ timeout: 8000 }); };
const signInUi = async (pg, user) => { if (!/#\/profile/.test(pg.url())) await pg.goto(`${base}/#/profile`, { waitUntil: "load" }); await pg.getByPlaceholder("username").fill(user); await pg.getByPlaceholder("password").fill("secret123"); await pg.locator("button.primary", { hasText: /^Sign in$/ }).click(); await pg.getByRole("button", { name: /Sign out of this device/ }).first().waitFor({ timeout: 10000 }); };
const overflowX = (pg) => pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

// ---------------------------------------------------------------- 0. a round link that arrives while the app starts
// The address changes to the round in the instant between the app's first paint of Home and the housekeeping that
// follows it (here: on the first change React makes to the page, which is before its deferred effects run). The round
// must open. (It used to be erased: the housekeeping judged the new address by the route of the render before it, so
// the golfer was left on Home - the intermittent "no Play button" of this test's own round opens.)
{ const c0 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await c0.route(BLOCK, (r) => r.abort()); await blockProduction(c0);
  await c0.addInitScript((code) => { let done = false; const arm = () => { const root = document.getElementById("root"); if (!root) return; new MutationObserver((_m, ob) => { if (done) return; done = true; ob.disconnect(); window.__linkAt = performance.now(); location.hash = `#/r/${code}`; }).observe(root, { childList: true }); };
    if (document.getElementById("root")) arm(); else document.addEventListener("DOMContentLoaded", arm); }, RB);
  const p0 = await c0.newPage(); p0.on("pageerror", (e) => { FAIL++; console.log("  PAGEERR", String(e).slice(0, 200)); });
  await p0.goto(`${base}/#/`, { waitUntil: "load", timeout: 20000 });
  const fired = await p0.waitForFunction(() => typeof window.__linkAt === "number", null, { timeout: 10000 }).then(() => true).catch(() => false);
  const opened = await p0.getByRole("button", { name: /^Play$/ }).last().waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
  ok(fired && opened && new RegExp(`#/r/${RB}$`).test(p0.url()), `a round link arriving during start-up opens the round (link fired ${fired}, round open ${opened}, at ${p0.url().replace(base, "")})`);
  await c0.close();
}
// ---------------------------------------------------------------- 1. overlay on top of the shared map (Ann, 390)
let annPins = "";
const { ctx, pg } = await newPage(A);
{ const h4 = await openHole(pg, RA, "Ann", 4), h5 = await openHole(pg, RA, "Ann", MISSING);
  ok(h4.at === 4 && h4.mode === "mapped" && h5.at === MISSING && h5.offered === true && h5.mode === "capture", `Ann: hole 4 comes from the shared map; hole ${MISSING} is not pinned by default and opens for pinning from its optional link (${h4.mode} / ${h5.mode})`);
  const box = await pg.locator(".glmap-wrap, .glmap, .maplibregl-map").first().boundingBox().catch(() => null);
  if (box) await pg.mouse.click(box.x + box.width / 2, box.y + box.height * 0.3);
  const canSave = await pg.waitForFunction(() => { const b = document.querySelector(".cap-save"); return b && !b.disabled; }, null, { timeout: 8000 }).then(() => true).catch(() => false);
  // the connection drops while the pin is being saved: the golfer is told, nothing is recorded, and Save works again
  await ctx.route("**/api/savehole", (r) => r.abort("internetdisconnected"));
  if (canSave) await pg.locator(".cap-save").click();
  const told = await pg.locator(".loc-err", { hasText: "That pin was not saved" }).first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
  ok(told && saves.length === 0 && (await pinKeys(pg)).length === 0, `a pin saved with no connection is not lost in silence: the screen says it was not saved (${told})`);
  await ctx.unroute("**/api/savehole");
  const again = await pg.waitForFunction(() => { const b = document.querySelector(".cap-save"); return b && !b.disabled; }, null, { timeout: 8000 }).then(() => true).catch(() => false);
  if (again) await pg.locator(".cap-save").click();
  await until(() => saves.length > 0);
  // `saves` is filled by the test's own server as it answers; the phone stores the pin once it has READ that answer.
  await pg.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith("gs:mypins:")), null, { timeout: 8000 }).catch(() => {});
  const sv = saves[0]; const keys = await pinKeys(pg);
  ok(canSave && sv && sv.res.ok === true && sv.res.filed === true && sv.req.courseId === C.id && sv.req.holeNum === MISSING && keys.join() === keyA, `Ann pins the green of hole ${MISSING}; it is kept on the device under HER account (${keys.join() || "nothing"}) and filed for review`);
  annPins = await pg.evaluate((k) => localStorage.getItem(k), keyA);
  const again5 = await openHole(pg, RA, "Ann", MISSING);
  ok(again5.mode === "mapped", `Ann now sees hole ${MISSING} as mapped by her own pin (${again5.mode})`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "pins_overlay_account_a_390.png") });
  const again4 = await openHole(pg, RA, "Ann", 4), again6 = await openHole(pg, RA, "Ann", 6);
  ok(again4.mode === "mapped" && again6.mode === "mapped", "Ann: the shared holes around it are still shown (her pin is laid over the shared map, it does not replace it)");
  const s1 = await shared(); const q = await adm(`/api/admin/courses/suggestions?cid=${C.id}`);
  const sg = (q.suggestions || [])[0];
  ok(s1.version === s0.version && s1.map.holes.length === 17 && !s1.map.holes.some((h) => h.ref === MISSING), "the shared map is unchanged: still 17 holes, same version");
  ok(q.suggestions.length === 1 && sg.hole === MISSING && sg.cid === C.id && sg.by === `acct:${A.id}` && sg.stale === false && /^c18-/.test(sg.bound.cardRev) && /^g17-/.test(sg.bound.geoSig), `the pin waits in the queue, bound to the course, scorecard revision ${sg?.bound?.cardRev} and geometry ${sg?.bound?.geoSig}`);
}
// ---------------------------------------------------------------- 2. account switching on the same device
{ await signOutUi(pg);
  const g5 = await openHole(pg, RA, null, MISSING), g4 = await openHole(pg, RA, null, 4);
  ok(g5.mode === "capture" && g4.mode === "mapped" && (await pinKeys(pg)).join() === keyA, `signed out on the same phone: hole ${MISSING} is NOT mapped (Ann's pin is not shown), hole 4 is (${g5.mode} / ${g4.mode})`);
  await signInUi(pg, "pinsbob");
  const b5 = await openHole(pg, RB, "Bob", MISSING);
  ok(b5.at === MISSING && b5.mode === "capture", `Bob signs in on the same phone: hole ${MISSING} is not mapped for him either (${b5.mode})`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, "pins_overlay_account_b_390.png") });
  const n0 = saves.length; const box = await pg.locator(".glmap-wrap, .glmap, .maplibregl-map").first().boundingBox().catch(() => null);
  if (box) await pg.mouse.click(box.x + box.width * 0.32, box.y + box.height * 0.22);
  await pg.waitForFunction(() => { const b = document.querySelector(".cap-save"); return b && !b.disabled; }, null, { timeout: 8000 }).catch(() => {});
  await pg.locator(".cap-save").click().catch(() => {}); await until(() => saves.length > n0);
  await pg.waitForFunction((k) => localStorage.getItem(k) != null, keyB, { timeout: 8000 }).catch(() => {}); // stored once the phone has read the answer
  const all = await pg.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith("gs:mypins:")).map((k) => [k, localStorage.getItem(k)])));
  ok(saves.length === n0 + 1 && saves[n0].res.ok && all[keyA] === annPins && !!all[keyB] && JSON.parse(all[keyB])[String(MISSING)].hole.greenC.join() !== JSON.parse(annPins)[String(MISSING)].hole.greenC.join(), "Bob's own pin is stored under his account; Ann's record is byte-for-byte untouched");
  const b5b = await openHole(pg, RB, "Bob", MISSING);
  ok(b5b.mode === "mapped", "Bob sees his own pin for the hole");
  await signOutUi(pg); await signInUi(pg, "pinsann");
  const a5 = await openHole(pg, RA, "Ann", MISSING);
  const drawn = await pg.evaluate((k) => JSON.parse(localStorage.getItem(k) || "{}"), keyA);
  ok(a5.mode === "mapped" && JSON.stringify(drawn) === annPins, "Ann signs back in: her own pin is back, unchanged");
  const q = await adm(`/api/admin/courses/suggestions?cid=${C.id}`);
  ok(q.suggestions.length === 2 && q.suggestions.every((x) => x.hole === MISSING) && new Set(q.suggestions.map((x) => x.by)).size === 2 && (await shared()).version === s0.version, "two golfers' different pins are two suggestions; the shared map still has not changed");
  await ctx.close();
}
// ---------------------------------------------------------------- 3. review at 390 and 1280
const login = async (pg) => { await pg.locator(".cda-authcard").waitFor({ timeout: 8000 }); await pg.locator(".admin-pw").fill("K"); await pg.getByRole("button", { name: "Log in" }).click(); };
const answer = async (pg, text) => { const d = pg.locator('[data-testid="m9-ask-text"]').last(); await d.locator("textarea").waitFor({ timeout: 6000 }); await d.locator("textarea").fill(text); await d.locator('button[type="submit"]').click(); };
const sugg = async () => (await adm(`/api/admin/courses/suggestions?cid=${C.id}`)).suggestions;
const annSg = (await sugg()).find((x) => x.by === `acct:${A.id}`), bobSg = (await sugg()).find((x) => x.by === `acct:${B.id}`);
// a third pin, for a hole that IS mapped, which an administrator's own edit then makes out of date
const h9 = s0.map.holes.find((h) => h.ref === 9);
await mf.dispatchFetch(`${base}/api/savehole`, { method: "POST", headers: { ...hdr(), "cf-connecting-ip": "203.0.113.50" }, body: JSON.stringify({ ...AT, holeNum: 9, par: BLUE[8].par, courseId: C.id, mapCourse: NAME, holes: 18, green: { lat: h9.greenC[0] + 0.00018, lng: h9.greenC[1], src: "tap" } }) });
for (const [W, Hh] of [[390, 844], [1280, 800]]) {
  const tag = String(W); const { ctx: c2, pg: p2 } = await newPage(null, W, Hh);
  await p2.goto(`${base}/#/admin/review`, { waitUntil: "load" }); await login(p2);
  const panel = p2.locator('[data-testid="cda-suggestions"]'); await panel.waitFor({ timeout: 10000 });
  const card = p2.locator(`[data-testid="pinrev-${annSg.id}"]`); await card.waitFor({ timeout: 8000 }); await card.scrollIntoViewIfNeeded();
  const facts = await card.evaluate((el) => ({ text: el.innerText.replace(/\s+/g, " "), map: !!el.querySelector('svg[data-testid="pinrev-map"]'), green: !!el.querySelector('[data-testid="pinrev-green"]'), tee: !!el.querySelector('[data-testid="pinrev-tee"]'), w: el.querySelector("svg")?.getBoundingClientRect().width || 0 }));
  const row5 = BLUE[MISSING - 1];
  ok(facts.map && facts.green && !facts.tee && facts.w > 150 && new RegExp(`${NAME} · hole ${MISSING}`).test(facts.text) && new RegExp(`par ${row5.par} · \\d+(-\\d+)? yds`).test(facts.text) && /hole not mapped/.test(facts.text) && /signed-in golfer/.test(facts.text), `${tag}: the pin is drawn on its hole beside the scorecard row and what is mapped now ("${facts.text.slice(0, 150)}")`);
  const card9 = p2.locator('.pinrev[data-hole="9"]'); await card9.scrollIntoViewIfNeeded();
  const t9 = (await card9.innerText()).replace(/\s+/g, " ");
  ok(/Moves green (19|20|21) m/.test(t9) && /Mapped now \d+ yds tee to green/.test(t9) && /With this pin \d+ yds tee to green \([+-]\d+\)/.test(t9) && /guest/.test(t9), `${tag}: a pin for a mapped hole shows how far the green moves and the tee-to-green change ("${t9.slice(0, 170)}")`);
  ok(!(await overflowX(p2)), `${tag}: the review list fits the screen width`);
  if (SHOT) { await card.scrollIntoViewIfNeeded(); await p2.screenshot({ path: join(SHOTS, `pins_review_${tag}.png`) }); }
  // the deep link opens that hole in the mapping workspace
  await card.locator('[data-testid="pinrev-open"]').click();
  await p2.locator('[data-testid="mw-issue"]').waitFor({ timeout: 12000 });
  const link = await p2.evaluate(() => ({ hash: decodeURIComponent(location.hash), issue: document.querySelector('[data-testid="mw-issue"]')?.textContent || "" }));
  ok(link.hash.includes(`#/admin/course/${C.id}/map?`) && /hole=5/.test(link.hash) && /issue=pin-suggestion/.test(link.hash) && new RegExp(`Golfer pin for hole ${MISSING}: green`).test(link.issue), `${tag}: "Open hole ${MISSING} in the map" lands on the workspace with the pin described (${link.issue.slice(0, 90)})`);
  const inCourse = p2.locator('[data-testid="cda-suggestions"]'); await inCourse.waitFor({ timeout: 8000 });
  ok((await inCourse.locator(".pinrev").count()) === (await sugg()).length, `${tag}: the course's own pins are listed above its map as well`);
  if (SHOT) await p2.screenshot({ path: join(SHOTS, `pins_workspace_link_${tag}.png`) });
  await p2.evaluate(() => { location.hash = "#/admin/review"; }); await p2.locator(`[data-testid="pinrev-${annSg.id}"]`).waitFor({ timeout: 8000 });
  if (W === 390) {
    // dismiss Bob's pin: a reason is required (an empty one does nothing)
    const cb = p2.locator(`[data-testid="pinrev-${bobSg.id}"]`); await cb.scrollIntoViewIfNeeded();
    await cb.getByRole("button", { name: "Dismiss" }).click();
    const d = p2.locator('[data-testid="m9-ask-text"]').last(); await d.locator("textarea").waitFor({ timeout: 6000 });
    ok((await d.locator('button[type="submit"]').isDisabled()) && (await sugg()).some((x) => x.id === bobSg.id), "390: a pin cannot be dismissed without a reason (the button stays disabled)");
    await answer(p2, "duplicate of the other hole 5 pin, further from the green on imagery");
    await p2.locator('[data-testid="pinrev-note"]', { hasText: /dismissed/ }).waitFor({ timeout: 8000 });
    const act = (await cat(`adminactivity?key=${encodeURIComponent(KEY)}`)).activity.find((a) => a.op === "suggestion-dismiss");
    ok(!(await sugg()).some((x) => x.id === bobSg.id) && act && /duplicate of the other hole 5 pin/.test(act.reason) && (await shared()).version === s0.version, "390: Bob's pin is dismissed with the reason in the course history; the shared map is unchanged");
  } else {
    // an administrator's own edit to hole 9 makes the guest's hole-9 pin out of date
    const e9 = await adm("/api/savehole", { ...AT, holeNum: 9, par: BLUE[8].par, courseId: C.id, mapCourse: NAME, holes: 18, green: { lat: h9.greenC[0] + 0.00004, lng: h9.greenC[1], src: "tap" }, reason: "test: hole 9 green corrected" });
    await p2.reload({ waitUntil: "load" }); await login(p2);
    const c9 = p2.locator('.pinrev[data-hole="9"]'); await c9.waitFor({ timeout: 10000 }); await c9.scrollIntoViewIfNeeded();
    ok(e9.ok && (await c9.locator('[data-testid="pinrev-stale"]').count()) === 1 && /Made before this hole's mapped geometry changed/.test(await c9.innerText()), "1280: after the hole's geometry changed the pin is marked out of date, with why");
    if (SHOT) await p2.screenshot({ path: join(SHOTS, "pins_review_stale_1280.png") });
    const vS = (await shared()).version;
    await c9.getByRole("button", { name: "Accept" }).click();
    const conf = p2.locator('[data-testid="m9-ask-confirm"]').last(); await conf.waitFor({ timeout: 6000 });
    ok(/out of date/i.test(await conf.innerText()), "1280: accepting an out-of-date pin first asks the administrator to compare it with the hole as mapped now");
    await conf.getByRole("button", { name: "Cancel" }).click(); await conf.waitFor({ state: "hidden", timeout: 4000 }).catch(() => {});
    ok((await shared()).version === vS && (await sugg()).some((x) => x.hole === 9), "1280: backing out leaves the pin waiting and the map alone");
    // accept Ann's pin with a reason
    const ca = p2.locator(`[data-testid="pinrev-${annSg.id}"]`); await ca.scrollIntoViewIfNeeded();
    await ca.getByRole("button", { name: "Accept" }).click(); await answer(p2, "green centre matches the 2026 aerial image");
    await p2.locator('[data-testid="pinrev-note"]', { hasText: /accepted/ }).waitFor({ timeout: 8000 });
    const s2 = await shared(); const h5 = s2.map.holes.find((h) => h.ref === MISSING);
    ok(s2.version === vS + 1 && s2.map.holes.length === 18 && h5 && h5.greenC.join() === JSON.parse(annPins)[String(MISSING)].hole.greenC.join(), `1280: accepting Ann's pin adds hole ${MISSING} to the shared map (version ${vS} -> ${s2.version})`);
  }
  await c2.close();
}
// ---------------------------------------------------------------- after the accept: every golfer sees hole 5; Ann at 1280
{ const g = await newPage(null); const g5 = await openHole(g.pg, RA, null, MISSING);
  ok(g5.at === MISSING && g5.mode === "mapped" && !(await pinKeys(g.pg)).length, `after the administrator's accept a signed-out golfer sees hole ${MISSING} from the shared map (${g5.mode})`);
  await g.ctx.close();
  const w = await newPage(A, 1280, 800, { [keyA]: annPins }); const a5 = await openHole(w.pg, RA, "Ann", MISSING);
  ok(a5.at === MISSING && a5.mode === "mapped" && !(await overflowX(w.pg)), "1280: Ann's hole view with her pin fits the desktop width");
  if (SHOT) await w.pg.screenshot({ path: join(SHOTS, "pins_overlay_account_a_1280.png") });
  await w.ctx.close(); }

// ---------------------------------------------------------------- (review) a pin for a VERIFIED map needs the administrator's evidence
{ const VN = "Pin Verified Golf Club", VAT = { lat: AT.lat, lng: AT.lng + 0.0001 };
  const V = await cat("upsert", { name: VN, where: "Hartland, WI", holes: BLUE, tees, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...VAT });
  const VKEY = `cid:${V.id}`; const vShared = () => cat(`getmap?key=${encodeURIComponent(VKEY)}`);
  await cat("savemap", { coordkey: VKEY, name: "admin", provenance: "admin", verified: true, force: true, map: { available: true, holes: live.holes, counts: live.counts, osmName: live.osmName } });
  const v0 = await vShared(); const h7 = v0.map.holes.find((h) => h.ref === 7); const pin = [h7.greenC[0] + 0.0002, h7.greenC[1]];
  const filed = await J(await mf.dispatchFetch(`${base}/api/savehole`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...VAT, holeNum: 7, par: BLUE[6].par, courseId: V.id, mapCourse: VN, courseName: VN, holes: 18, green: { lat: pin[0], lng: pin[1], src: "tap" } }) }));
  const vs = async () => (await adm(`/api/admin/courses/suggestions?cid=${V.id}`)).suggestions || []; const sg = (await vs())[0];
  ok(v0.verified === true && filed.ok && filed.pending === true && sg && sg.hole === 7 && sg.mapVerified === true && sg.stale === false /* (review 3) asserted: a pin filed now is bound to the current map, so no re-review step is part of this journey */, `(setup) a golfer's pin is waiting for a course whose map is verified (${JSON.stringify({ ok: filed.ok, pending: filed.pending, v: sg && sg.mapVerified })})`);
  const { ctx: c3, pg: p3 } = await newPage(null, 390, 844);
  await p3.goto(`${base}/#/admin/review`, { waitUntil: "load" }); await login(p3);
  const cv = p3.locator(`[data-testid="pinrev-${sg.id}"]`); await cv.waitFor({ timeout: 10000 }); await cv.scrollIntoViewIfNeeded();
  const accept = async () => { await cv.getByRole("button", { name: "Accept" }).click();
    await answer(p3, "green was rebuilt further back"); };
  await accept();
  const ev = p3.locator('[data-testid="m9-ask-text"]', { hasText: /Evidence for a verified map/ }).last(); await ev.locator("textarea").waitFor({ timeout: 6000 });
  ok(/This course's map is verified\. What evidence supports changing it/.test(await ev.innerText()) && (await ev.locator('button[type="submit"]').isDisabled()) && (await vShared()).version === v0.version, "390: after the reason, accepting a pin for a verified map asks for evidence, and nothing is sent without it");
  if (SHOT) await p3.screenshot({ path: join(SHOTS, "pins_review_verified_evidence_390.png") });
  await ev.locator("textarea").fill("ok"); await ev.locator('button[type="submit"]').click();
  await p3.locator('[data-testid="pinrev-note"]', { hasText: /needs evidence of at least 8 characters/ }).waitFor({ timeout: 8000 });
  ok((await vShared()).version === v0.version && (await vs()).some((x) => x.id === sg.id), "390: evidence too short to mean anything is not accepted: the map is unchanged and the pin still waits");
  await accept();
  const ev2 = p3.locator('[data-testid="m9-ask-text"]', { hasText: /Evidence for a verified map/ }).last(); await ev2.locator("textarea").waitFor({ timeout: 6000 });
  await ev2.locator("textarea").fill("club's 2026 renovation plan, sheet 4"); await ev2.locator('button[type="submit"]').click();
  await p3.locator('[data-testid="pinrev-note"]', { hasText: /accepted/ }).waitFor({ timeout: 8000 });
  const v1 = await vShared(); const rev = ((await adm(`/api/admin/courses/maprevs?id=${V.id}`)).revisions || []).find((r) => r.op === "suggestion-accept");
  ok(v1.version === v0.version + 1 && v1.verified === true && Math.abs(v1.map.holes.find((h) => h.ref === 7).greenC[0] - pin[0]) < 1e-6 && rev && /renovation plan, sheet 4/.test(rev.evidence) && rev.reason === "green was rebuilt further back" && !(await vs()).length, `390: with evidence the pin is applied to the verified map as a revision that records it (${rev && rev.evidence})`);
  await c3.close(); }

await browser.close(); server.close(); await mf.dispose();
console.log(`P12R3 pins (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
