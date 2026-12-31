// A smoke check of the built app in a real WebKit engine: WebKitGTK on Linux, driven by its own WebKitWebDriver with
// plain W3C WebDriver calls. Every registered running-app gate drives Chromium; this is the only check in another engine.
//
// It is NOT a gate: it is not named *_test.mjs and is not in ux/run_app_gates.sh, because the CI machines have no WebKit.
// It is NOT Safari and NOT an iPhone: same engine family, but no touch, no iOS keyboard, no home-screen app, no notch or
// moving toolbars, other fonts, other date pickers. Say "WebKitGTK on Linux" when quoting it.
//
// Install once (Ubuntu):  apt-get update && apt-get install -y --no-install-recommends webkit2gtk-driver xvfb
// Run (from greenside/):  npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error && node ux/webkit_smoke.mjs
//   V=1 prints every check; OUT=<dir> keeps a picture of each screen; ONLY=<letters> runs only those parts of
//   B friends and privacy, C round and scorecard, F plan and guest, H simulator, I appearance, J course admin, K no signal (needs C).
// Exit: 0 all passed, 1 a check failed, 2 WebKitWebDriver is not installed or the app is not built.
//
// The network: the page is served by this file's local server, and MiniBrowser is started behind a local proxy that
// refuses and lists everything (satellite tiles come from a local stand-in), so nothing outside this machine is reached.
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, cpSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { deflateSync } from "node:zlib";
import wspkg from "/opt/npm-tools/node_modules/ws/index.js";
import { freePort } from "./free_port.mjs";

const ROOT = process.cwd(), W = 390, H = 844;
const quit = (m) => { console.log("webkit_smoke: NOT RUN - " + m); process.exit(2); };
const which = (n) => { const r = spawnSync("sh", ["-c", `command -v ${n}`]); return r.status === 0 ? String(r.stdout).trim() : ""; };
const INSTALL = "On Ubuntu: apt-get update && apt-get install -y --no-install-recommends webkit2gtk-driver xvfb";
const DRIVER = which("WebKitWebDriver"); if (!DRIVER) quit("WebKitWebDriver is not installed. " + INSTALL);
const browserBin = () => { for (const lib of ["/usr/lib/x86_64-linux-gnu", "/usr/lib/aarch64-linux-gnu", "/usr/lib"]) { if (!existsSync(lib)) continue; for (const d of readdirSync(lib).filter((x) => /^webkit(2)?gtk-\d/.test(x))) { const p = join(lib, d, "MiniBrowser"); if (existsSync(p)) return p; } } return ""; };
const BROWSER = process.env.WEBKIT_BROWSER || browserBin(); if (!BROWSER) quit("MiniBrowser was not found next to WebKitGTK. " + INSTALL);
if (!existsSync(join(ROOT, "dist/index.html")) || !existsSync(join(ROOT, "worker_bundle.mjs"))) quit("build first: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs");
if (!process.env.DISPLAY || !process.env.WEBKIT_SMOKE_X) { // always on its own virtual screen
  if (!which("xvfb-run")) quit("xvfb-run is not installed. " + INSTALL);
  const r = spawnSync("xvfb-run", ["-a", "-s", "-screen 0 1280x1024x24", process.execPath, ...process.argv.slice(1)], { stdio: "inherit", env: { ...process.env, WEBKIT_SMOKE_X: "1" } });
  process.exit(r.status ?? 1);
}
const { startApp, until } = await import("./gap4_harness.mjs");

let PASS = 0, FAIL = 0; const notes = [];
const ok = (c, m) => { if (c) { PASS++; if (process.env.V) console.log("  ok:", m); } else { FAIL++; console.log("  FAIL:", m); } return !!c; };
const note = (m) => { if (!notes.includes(m)) notes.push(m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = process.env.OUT || ""; if (OUT) mkdirSync(OUT, { recursive: true });
const T = (id) => `[data-testid="${id}"]`;
const T0 = Date.now();

// ---------------------------------------------------------------- the page's own server
// A copy of dist/ with one addition: a recorder at the top of the page for uncaught errors, refused promises and
// console errors. It is kept in sessionStorage so it survives a reload. The app's own files are not changed.
const TMP = mkdtempSync(join(tmpdir(), "wksmoke-")), DIST = join(TMP, "dist"); cpSync(join(ROOT, "dist"), DIST, { recursive: true });
const RECORDER = `<script>(function(){var k="__wk",add=function(t){try{var a=JSON.parse(sessionStorage.getItem(k)||"[]");a.push(t+" @"+location.hash);sessionStorage.setItem(k,JSON.stringify(a))}catch(e){}};
addEventListener("error",function(e){if(e.message)add("error: "+e.message+" "+String(e.filename||"").split("/").pop()+":"+e.lineno)});
addEventListener("unhandledrejection",function(e){var r=e.reason;add("rejection: "+(r&&(r.name+": "+r.message)||r))});
var c=console.error;console.error=function(){add("console: "+[].map.call(arguments,String).join(" ").slice(0,300));return c.apply(console,arguments)};
var f=window.fetch;window.fetch=function(u,o){return f.call(window,/\\/api\\/holemap/.test(String(u&&u.url||u))?"/wk_holemap.json":u,o)};})()</script>`;
// ... and in this copy the satellite pictures come from a local tile server, as a plain green square.
const crc = (b) => { let r = 0xffffffff; for (const x of b) { r ^= x; for (let k = 0; k < 8; k++) r = r & 1 ? 0xedb88320 ^ (r >>> 1) : r >>> 1; } return (r ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const u = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; }, td = Buffer.concat([Buffer.from(t), d]); return Buffer.concat([u(d.length), td, u(crc(td))]); };
const TILE = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", Buffer.from([0, 0, 1, 0, 0, 0, 1, 0, 8, 2, 0, 0, 0])), chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: 256 }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(768, Buffer.from([60, 92, 56]))]))))), chunk("IEND", Buffer.alloc(0))]);
let tilesSent = 0; const tiles = createServer((q, r) => { tilesSent++; r.setHeader("access-control-allow-origin", "*"); r.setHeader("content-type", "image/png"); r.end(TILE); });
const TP = await freePort(); await new Promise((r) => tiles.listen(TP, "127.0.0.1", r));
for (const f of readdirSync(join(DIST, "assets")).filter((x) => x.endsWith(".js"))) { const q = join(DIST, "assets", f), t = readFileSync(q, "utf8"); if (t.includes("https://server.arcgisonline.com")) writeFileSync(q, t.replaceAll("https://server.arcgisonline.com", `http://127.0.0.1:${TP}`)); }
{ const f = join(DIST, "index.html"), h = readFileSync(f, "utf8"), i = h.indexOf("<head>") + 6; writeFileSync(f, h.slice(0, i) + RECORDER + h.slice(i)); }

const LAT = 43.178, LNG = -88.145, Y = 111320 * 1.0936133, up = (n) => LAT + n / Y, side = (e) => LNG + e / (Y * Math.cos((LAT * Math.PI) / 180));
const app = await startApp(await freePort(process.env.WEBKIT_PORT), { dist: DIST, outbound: (req) => (new URL(req.url).hostname === "api.open-meteo.com" ? Response.json({ hourly: { temperature_2m: Array(24).fill(71.6), precipitation_probability: Array(24).fill(20), wind_speed_10m: Array(24).fill(9) } }) : new Response("no network in test", { status: 599 })) });
const { base, api } = app;

// ---------------------------------------------------------------- the proxy: refuses everything, and keeps the list
const reached = []; const proxy = createServer((q, r) => { reached.push(q.url.slice(0, 120)); r.statusCode = 403; r.end(); });
proxy.on("connect", (q, s) => { reached.push(q.url); s.on("error", () => {}); s.end("HTTP/1.1 403 Forbidden\r\n\r\n"); });
const PROXY = await freePort(); await new Promise((r) => proxy.listen(PROXY, "127.0.0.1", r));

// ---------------------------------------------------------------- WebDriver, by hand
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/proxy|token|secret|key/i.test(k)));
const drivers = [];
const call = async (DP, m, p, b) => { const r = await fetch(`http://127.0.0.1:${DP}${p}`, { method: m, body: b === undefined ? undefined : JSON.stringify(b) }); const v = (await r.json()).value; if (v && v.error) { const e = new Error(`${v.error}: ${String(v.message || "").slice(0, 200)}`); e.code = v.error; throw e; } return v; };
const EL = "element-6066-11e4-a52e-4f735466cecf";
let engine = "";
// Elements by CSS selector and (part of) their text; only what a person could see.
const FIND = `const [sel, text, exact] = arguments; const norm = (s) => String(s || "").replace(/\\s+/g, " ").trim();
  const re = text && text.re ? new RegExp(text.re, text.fl) : null;
  return [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0) || getComputedStyle(e).visibility === "hidden") return false;
    if (!text) return true; const t = norm(e.innerText || e.getAttribute("aria-label")); return re ? re.test(t) : exact ? t === text : t.includes(text); });`;
async function device() { // one WebKitWebDriver holds one browser, so every device has its own, with its own storage
  const DP = await freePort(), wd = (m, p, b) => call(DP, m, p, b); drivers.push(spawn(DRIVER, [`--port=${DP}`], { stdio: "ignore", env }));
  for (let i = 0; ; i++) { try { await wd("GET", "/status"); break; } catch (e) { if (i > 50) throw e; await sleep(100); } }
  // --full-screen removes MiniBrowser's toolbar, whose buttons would otherwise hold the window at 447 px
  const s = await wd("POST", "/session", { capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary: BROWSER, args: ["--automation", "--full-screen", `--proxy=http://127.0.0.1:${PROXY}`, "--ignore-host=127.0.0.1"] } } } });
  engine = `WebKitGTK ${s.capabilities.browserVersion} (${s.capabilities.browserName}, ${s.capabilities.platformName})`;
  const S = `/session/${s.sessionId}`; await wd("POST", S + "/window/rect", { width: W, height: H });
  const d = {
    js: (f, ...a) => wd("POST", S + "/execute/sync", { script: typeof f === "string" ? f : `return (${f}).apply(null, arguments)`, args: a }),
    jsa: (f, ...a) => wd("POST", S + "/execute/async", { script: `const done = arguments[arguments.length - 1]; Promise.resolve().then(() => (${f}).apply(null, [...arguments].slice(0, -1))).then(done, (e) => done({ failed: String(e) }))`, args: a }),
    all: (sel, text = null, exact = false) => d.js(FIND, sel, text instanceof RegExp ? { re: text.source, fl: text.flags } : text, exact),
    count: async (sel, text, exact) => (await d.all(sel, text, exact)).length,
    get: async (sel, text, exact, ms = 10000) => { const e = await until(async () => (await d.all(sel, text, exact).catch(() => []))[0], ms); if (!e) throw new Error(`not on the screen: ${sel}${text ? ` "${text}"` : ""}`); return e; },
    has: (sel, text, exact, ms = 8000) => d.get(sel, text, exact, ms).then(() => true, () => false),
    gone: (sel, text, ms = 8000) => until(async () => (await d.count(sel, text).catch(() => 1)) === 0, ms),
    // a real press at the middle of the control: WebDriver scrolls to it, and refuses when something else is on top
    // (not while it is still moving: a sheet sliding in, or a list above it that has just loaded)
    still: (e) => until(async () => { const box = () => d.js((x) => { const r = x.getBoundingClientRect(); return [r.left, r.top + scrollY, r.width].join(); }, e), a = await box(); await sleep(90); return a === await box(); }, 4000),
    tap: async (sel, text, exact) => { let last; const t = Date.now(); do { try { const e = await d.get(sel, text, exact); await d.still(e); await wd("POST", `${S}/element/${e[EL]}/click`, {}); return; } catch (e) { last = e; if (/not on the screen/.test(e.message)) throw e; await sleep(150); } } while (Date.now() - t < 8000); throw new Error(`could not press ${sel}${text ? ` "${text}"` : ""}: ${last.message}`); },
    type: async (sel, v, { clear = true } = {}) => { const e = await d.get(sel); if (clear) await wd("POST", `${S}/element/${e[EL]}/clear`, {}); await wd("POST", `${S}/element/${e[EL]}/value`, { text: v }); },
    keys: async (v) => { const e = await wd("GET", S + "/element/active"); await wd("POST", `${S}/element/${e[EL]}/value`, { text: v }); },
    // a date, a time or a list: the native picker is the system's own window, so the value is set the way the picker does
    pick: (sel, v) => d.js((q, x) => { const e = document.querySelector(q); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), "value").set.call(e, x); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); return e.value; }, sel, v),
    text: (sel = "body") => d.js((q) => { const e = document.querySelector(q); return e ? String(e.innerText).replace(/\s+/g, " ").trim() : ""; }, sel),
    says: (sel, re, ms = 8000) => until(async () => re.test(await d.text(sel).catch(() => "")), ms),
    val: (sel) => d.js((q) => document.querySelector(q)?.value ?? null, sel),
    go: async (hash) => { await wd("POST", S + "/url", { url: `${base}/${hash}` }); await until(() => d.js(() => document.readyState === "complete" && !document.getElementById("boot"))); },
    reload: async () => { await wd("POST", S + "/refresh", {}); await until(() => d.js(() => document.readyState === "complete" && !document.getElementById("boot")).catch(() => false)); },
    hash: () => d.js(() => location.hash),
    signIn: async (a) => { await d.go("#/"); await d.js((x) => localStorage.setItem("gs:account", x), JSON.stringify({ id: a.id, secret: a.secret, name: a.name, username: a.username })); await d.reload(); },
    shotData: () => wd("GET", S + "/screenshot"),
    shot: async (n) => { if (OUT) writeFileSync(join(OUT, n + ".png"), Buffer.from(await wd("GET", S + "/screenshot"), "base64")); },
    /** what must be true of every screen: nothing wider than the phone, and no page error */
    screen: async (name) => { await sleep(350); await d.shot(name.replace(/\W+/g, "_"));
      const g = await d.js(() => { const vw = document.documentElement.clientWidth, off = []; scrollTo(200, scrollY); const slid = scrollX; scrollTo(0, scrollY);
        for (const e of document.querySelectorAll("button, a[href], input, select, h1, h2, h3")) { const r = e.getBoundingClientRect(); if (!r.width || !r.height || e.closest(".sr-only, .qrs-src, .maplibregl-map")) continue; let p = e.parentElement, inside = false; while (p) { const o = getComputedStyle(p).overflowX; if (o === "auto" || o === "scroll" || o === "hidden") { inside = true; break; } p = p.parentElement; } if (!inside && (r.right > vw + 1 || r.left < -1)) off.push((e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 30)); }
        return { slid, sw: document.documentElement.scrollWidth, vw: innerWidth, off }; });
      ok(g.slid === 0 && g.sw <= g.vw + 1 && !g.off.length, `${name}: nothing wider than the phone, no sideways scrolling (${g.sw} in ${g.vw}, moved ${g.slid}${g.off.length ? "; " + g.off.slice(0, 4).join(", ") : ""})`);
      await d.errors(name); },
    errors: async (name) => { const a = await d.js(() => { const x = JSON.parse(sessionStorage.getItem("__wk") || "[]"); sessionStorage.removeItem("__wk"); return x; }); const real = a.filter((x) => !/^console:/.test(x)); ok(!real.length, `${name}: no uncaught page error (${real.slice(0, 3).join(" | ")})`); a.filter((x) => /^console:/.test(x)).forEach((x) => note("console.error on " + name + ": " + x.slice(9, 200))); },
    close: () => wd("DELETE", S).catch(() => {}),
  };
  return d;
}
const ONLY = (process.env.ONLY || "").toUpperCase();
let cur = null;
const part = async (k, title, f) => { if (k !== "A" && ONLY && !ONLY.includes(k)) return; console.log(`${k}. ${title}`); try { await f(); } catch (e) { ok(false, `${k}: stopped: ${e.message}`); if (cur && OUT) await cur.shot(`stopped_${k}`).catch(() => {}); if (cur && process.env.V) console.log("    screen:", (await cur.text().catch(() => "")).slice(0, 600)); } };

// ---------------------------------------------------------------- seeds
const PAR = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const card = PAR.map((par, i) => ({ num: i + 1, par, si: i + 1, yards: par === 3 ? 170 : par === 5 ? 520 : 400 }));
const FRIEND = await app.signup("ben_golf", "Ben Ross");
const box = (n, e, h, w) => [[up(n - h), side(e - w)], [up(n + h), side(e - w)], [up(n + h), side(e + w)], [up(n - h), side(e + w)]];
const MAP = { available: true, trusted: true, counts: { holes: 18 }, holes: card.map((h, i) => { const e = i * 90, L = h.yards; return { ref: h.num, par: h.par, tee: [up(0), side(e)], greenC: [up(L), side(e)], green: box(L, e, 14, 12), line: [[up(0), side(e)], [up(L), side(e)]], fairways: [box(L / 2, e, L / 2 - 40, 18)], rough: [], tees: [box(0, e, 6, 6)], hazards: [{ kind: "bunker", poly: box(L - 20, e + 25, 8, 8) }], teeToGreenYds: L }; }) };
await app.seed({ name: "Pine Hollow Golf Course", where: "Testville, WI", lat: LAT, lng: LNG, holes: card, tees: [{ name: "White", total: 7000, holes: card }], defaultTee: "White" });
await api("/api/round", FRIEND, { name: "Seed", courseName: "Pine Hollow Golf Course", courseWhere: "Testville, WI", lat: LAT, lng: LNG, course: card, tees: [{ name: "White", total: 7000, holes: card }], defaultTee: "White", teeName: "White", players: [{ id: "p1", name: "Ben", hcp: 8 }] });
// hole 2: a lake far larger than the hole along its left side, with an island in it
MAP.holes[1].hazards.push({ kind: "water", cut: true, poly: box(200, 90 - 330, 700, 300), holes: [box(200, 90 - 60, 25, 25)] });
writeFileSync(join(DIST, "wk_holemap.json"), JSON.stringify(MAP));
const COURSE_ID = (await until(async () => ((await api("/api/courses/search?q=pine", FRIEND)).courses || []).find((c) => /Pine Hollow/.test(c.name))))?.id;
const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

let down = false, ANA = null, link = "", planId = "", facts = {};
try {
  const A = cur = await device();
  await part("A", "the engine, and a new account", async () => {
    await A.go("#/profile");
    facts = await A.jsa(async () => { const i = (t) => { const e = document.createElement("input"); e.type = t; return e.type === t; }; const c = document.createElement("canvas");
      return { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, secure: isSecureContext, webgl: !!(c.getContext("webgl2") || c.getContext("webgl")), has: CSS.supports("selector(:has(a))"), dvh: CSS.supports("height", "1dvh"), blur: CSS.supports("backdrop-filter", "blur(1px)") || CSS.supports("-webkit-backdrop-filter", "blur(1px)"), sticky: CSS.supports("position", "sticky"), date: i("date"), time: i("time"),
        idb: await new Promise((r) => { const q = indexedDB.open("wk", 1); q.onsuccess = () => { q.result.close(); indexedDB.deleteDatabase("wk"); r(true); }; q.onerror = () => r(false); }), sw: "serviceWorker" in navigator, origin: location.origin, touch: "ontouchstart" in window, ua: navigator.userAgent }; });
    console.log(`   ${engine}; viewport ${facts.w} x ${facts.h} at ${facts.dpr}x; ${JSON.stringify({ ...facts, ua: undefined, w: undefined, h: undefined, dpr: undefined })}`);
    ok(facts.origin === base && facts.w === W && facts.h === H, `A: the app is served from this machine only, on a ${W} x ${H} screen (${facts.origin}, ${facts.w} x ${facts.h})`);
    ok(facts.has && facts.dvh && facts.blur && facts.sticky && facts.idb && facts.date && facts.time, "A: :has(), dvh, backdrop blur, sticky, IndexedDB, date and time fields are in this engine, so the screens below really use them");
    // the two safeguards are tried once, so that "nothing was reported" below means something
    await A.jsa(() => fetch("https://outside.invalid/").catch(() => 0)); ok(reached.some((x) => /outside\.invalid/.test(x)), "A: a request to the outside stops at the local proxy"); reached.length = 0;
    await A.js(() => { setTimeout(() => { throw new Error("control"); }, 0); }); await sleep(200); ok(await A.js(() => { const x = sessionStorage.getItem("__wk") || ""; sessionStorage.removeItem("__wk"); return /control/.test(x); }), "A: an uncaught page error is recorded");
    await A.tap(".pf-seg button", "Create account"); await A.type('input[placeholder="username"]', "ana_golf"); await A.type('input[type="password"]', "secret123"); await A.type('input[placeholder="e.g. Sam"]', "Ana Ruiz");
    ok(await A.has(".pf-uhint", "Available"), "A: a free username reads Available"); await A.screen("A create account");
    await A.tap("button.primary", "Create account");
    ANA = await until(() => A.js(() => { const a = JSON.parse(localStorage.getItem("gs:account") || "null"); return a && a.id ? a : null; })); ok(ANA?.username === "ana_golf", "A: the account is made and kept on the device");
    const N = cur = await device(); try { // another phone
      await N.go("#/profile"); await N.tap(".pf-seg button", "Sign in"); await N.type('input[placeholder="username"]', "ana_golf"); await N.type('input[type="password"]', "secret123"); await N.tap("button.primary", "Sign in");
      ok(await until(() => N.js((id) => JSON.parse(localStorage.getItem("gs:account") || "null")?.id === id, ANA.id)), "A: signing in on another phone reaches the same account"); await N.errors("A sign in");
    } finally { await N.close(); cur = A; }
  });
  if (!ANA) throw new Error("no account, nothing else can be checked");

  await part("B", "a friend request, and the privacy switches", async () => {
    await api("/api/friends/request", FRIEND, { username: "ana_golf" }); await A.go("#/friends");
    ok(await A.says(T("fr-incoming"), /Ben Ross ?@ben_golf.*Accept.*Decline/), "B: the request is shown by name, with Accept and Decline");
    await A.reload(); await A.has(T("fr-incoming")); await sleep(500);
    const f = await api("/api/friends", ANA); ok((f.friends || []).length === 0 && await A.count(`${T("fr-friends")} .fc`) === 0 && await A.count(`${T("fr-incoming")} .fc`) === 1, "B: nothing is accepted by itself, also after a reload");
    await A.screen("B friends");
    await A.tap(`${T("fr-incoming")} button`, "Accept"); ok(await A.has(`${T("fr-friends")} .fc`, "Ben Ross"), "B: Accept makes them a friend"); await A.tap(T("fr-gear")); await A.has(T("fr-privacy"));
    const on = () => A.js(() => [...document.querySelectorAll('[data-testid^="fr-share-"]')].map((e) => `${e.dataset.testid.slice(9)}:${e.checked}`).join()); const was = await on();
    ok(/rounds:false/.test(was) && /stats:false/.test(was) && /find:true/.test(was), `B: sharing starts off (${was})`);
    await A.js(() => document.querySelector('[data-testid="fr-share-rounds"]').scrollIntoView({ block: "center" })); await A.tap(`label:has(${T("fr-share-rounds")})`);
    ok(await until(async () => (await api("/api/friends", ANA)).privacy?.rounds === true) && /rounds:true/.test(await on()), "B: a switch turns on and is stored on the account");
    await A.reload(); await A.has(`${T("fr-friends")} .fc`); await A.tap(T("fr-gear")); await A.has(T("fr-privacy")); ok(await until(async () => /rounds:true/.test(await on())), "B: and is still on after a reload"); await A.screen("B privacy");
  });

  let code = "";
  await part("C", "start a round, map, scores, putts, reload", async () => {
    await A.go("#/"); await A.has(".gs-topbar"); await sleep(600); const top = await A.js(() => { scrollTo(0, 300); const b = document.querySelector(".gs-topbar").getBoundingClientRect(), y = Math.round(b.top), h = Math.round(b.height), sc = Math.round(scrollY); scrollTo(0, 0); return { y, h, sc }; });
    // P15: Home is shorter now (it scrolls 89 px here), so "far enough" is past the heading's own height, where one that does not stick is out of sight
    ok(top.h > 40 && top.sc > top.h && top.y === 0, `C: the heading stays at the top while the page scrolls (${JSON.stringify(top)})`);
    await A.type('input[placeholder^="Search for a course"]', "pine hollow", { clear: false }); await A.tap("button", "Pine Hollow Golf Course"); ok(await A.has(".coursecard"), "C: the course is found and chosen");
    await A.tap(".addgolfers"); await A.type("[role=dialog] input", "Cal"); await A.screen("C add golfers"); await A.tap("[role=dialog] button", /guest/i); await A.tap("[role=dialog] .ag-done"); ok(await A.has(".selp", "Cal"), "C: a playing partner is added");
    await A.screen("C start a round"); await A.tap("button.primary", "Create round"); await until(async () => /#\/r\/[A-Z0-9]+$/.test(await A.hash())); code = (await A.hash()).split("/").pop(); ok(/^[A-Z0-9]{4,}$/.test(code), `C: the round opens (${code})`);
    await A.has("nav.tabs"); await A.screen("C scorecard"); await A.tap("nav.tabs button", "Hole");
    const map = () => A.js(() => { const g = [...document.querySelectorAll(".glmap")].find((e) => e.getBoundingClientRect().height > 0); if (!g) return null; const c = g.querySelector("canvas"), r = g.getBoundingClientRect(); return { gl: g.getAttribute("data-gl"), img: g.getAttribute("data-img"), canvas: c ? [c.clientWidth, c.clientHeight] : null, h: Math.round(r.height), hole: g.querySelector(".gm-hn")?.innerText, dist: [...g.querySelectorAll(".gp-dist .dist-row")].map((e) => e.innerText.replace(/\s+/g, " ")), plain: !!g.querySelector(".glmap-plain") }; });
    if (facts.webgl) { const m = await until(async () => { const x = await map(); return x && x.img === "ok" && x.dist.length === 3 ? x : null; }, 20000) || await map(); ok(m && m.img === "ok" && !m.plain && m.canvas?.[0] === W && m.dist.length === 3 && tilesSent > 0, `C: the hole view draws the map with its pictures and the three distances (${JSON.stringify(m)}, ${tilesSent} tiles)`); }
    else { note("this build has no WebGL: only the plain outline could be checked"); ok(await until(async () => (await map())?.plain), "C: without WebGL the hole is drawn as a plain outline"); }
    await sleep(1200); await A.screen("C hole view");
    await A.tap('.gdk-num[aria-label^="record par"]'); ok(await A.has('.gdk-num[aria-label^="score 4"]'), "C: one press records par"); await A.tap('.glmap-dock [aria-label="score up"]'); ok(await A.has('.gdk-num[aria-label^="score 5"]'), "C: and one more makes it 5");
    if (!await A.count('[aria-label="putts plus"]')) { await A.tap(".glmap-gearbtn"); await A.has(".glmap-menu"); await A.screen("C tools menu"); await A.tap(".glmap-menu button", "Track putts"); if (await A.count(".glmap-menu")) await A.tap(".glmap-gearbtn"); }
    await A.tap('.glmap-dock [aria-label="putts plus"]'); await A.tap('.glmap-dock [aria-label="putts plus"]'); await A.tap('.glmap-dock [aria-label="fairway hit"]'); ok(await A.says(".gdk-pn", /^2$/), "C: two putts and the fairway are entered");
    const state = () => api(`/api/round/${code}`); const mine = (s) => s.players?.find((p) => /Ana/.test(p.name))?.id, cal = (s) => s.players?.find((p) => /Cal/.test(p.name))?.id;
    const s1 = await until(async () => { const s = await state(); return s.scores?.[mine(s)]?.[1] === 5 && s.stats?.[mine(s)]?.[1]?.putts === 2 ? s : null; }); ok(s1, "C: the score and the putts reached the server over the live connection");
    await A.tap('.glmap-top button[aria-label*="ext"]'); ok(await A.says(".gm-hn", /2/), "C: next hole"); await A.tap('.gdk-num[aria-label^="record par"]'); ok(await until(async () => { const s = await state(); return s.scores?.[mine(s)]?.[2] === 5; }), "C: hole 2 is scored too");
    // somebody else's phone
    const st = await state(), sock = new wspkg.WebSocket(`${base.replace("http", "ws")}/api/round/${code}/connect`); const said = []; sock.on("message", (m) => said.push(JSON.parse(String(m)))); await new Promise((r, j) => { sock.on("open", r); sock.on("error", j); });
    sock.send(JSON.stringify({ type: "op", op: { opId: "wk" + Date.now(), kind: "score", player: cal(st), hole: 1, value: 3, scorer: "dev", seq: 1, basis: 0 } })); await until(() => said.some((m) => m.type === "opAck" || m.type === "opConflict"));
    await A.tap(".oc-nav button", "Scorecard"); await A.tap(".oc-seg button", "Gross"); ok(await A.says(".app, body", /Cal.{0,40}(−|-)1/), "C: a score entered on another phone appears without a reload"); sock.close();
    await A.reload(); await A.has("nav.tabs"); await A.tap("nav.tabs button", "Hole"); await until(async () => (await A.count(".glmap-dock")) > 0); await A.tap(".oc-nav button", "Scorecard");
    ok(await A.has(".scard-tap"), "D: the scorecard opens"); const cells = () => A.js(() => [...document.querySelectorAll(".scard-tap")].map((x) => x.getAttribute("aria-label")).filter((x) => /Hole [123],/.test(x)).join(" | ")); const want = "Edit Hole 1, Ana Ruiz, 5 | Edit Hole 2, Ana Ruiz, 5 | Edit Hole 3, Ana Ruiz, no score";
    ok(await until(async () => (await cells()).startsWith(want)), `D: after a reload the scores are still there (${await cells()})`); await A.screen("D scorecard");
    await A.tap(".scard-tap"); ok(await A.has(".score-editor") && /5/.test(await A.text(".score-editor")) && /2/.test(await A.text(".score-editor")), "D: a cell opens the editor with the 5 and the 2 putts"); await sleep(500); const done = await A.js(() => { const e = [...document.querySelectorAll(".score-editor button")].filter((x) => /Done/.test(x.textContent)).pop(), r = e?.getBoundingClientRect(); return r ? [Math.round(r.top), Math.round(r.bottom), innerHeight] : null; }); ok(done && done[0] > 0 && done[1] <= done[2], `D: the sheet fits the screen, Done included (${done})`); await A.screen("D score editor");
    await A.keys("\uE00C"); ok(await A.gone(".score-editor"), "D: Escape closes it");
  });

  await part("F", "plan a round; a guest answers the link", async () => {
    await A.go("#/friends"); await A.tap(T("fr-plan")); await A.has(T("pl-form")); await A.type(`${T("pl-form")} input[placeholder*="ourse"]`, "pine hollow", { clear: false }); await A.tap("button", "Pine Hollow Golf Course"); await A.has(T("pl-course"));
    const dv = await A.pick(T("pl-date"), day(5)), tv = await A.pick(T("pl-time"), "08:30"); ok(dv === day(5) && tv === "08:30", `F: the date and time fields take a date and a time (${dv} ${tv})`); await A.screen("F plan form");
    await A.tap(T("pl-create")); await A.has(`${T("invite-any")} ${T("iv-code")}`); planId = (await A.hash()).slice(-10); const sms = decodeURIComponent(await A.js(() => document.querySelector('[data-testid="invite-any"] .ci-sms').getAttribute("href")));
    link = sms.match(/https?:\/\/\S+$/)?.[0] || ""; ok(link.startsWith(base) && /at 8:30 AM/.test(sms), `F: the invitation text has the day, the time and the link (${JSON.stringify(sms)})`); await A.screen("F invite sheet");
    await A.tap(`${T("invite-any")} button[aria-label="Close"]`); await A.has(T("pl-plan")); ok(await A.says(T("pl-when"), /8:30 AM/), `F: the plan shows its time (${await A.text(T("pl-when"))})`); await A.screen("F plan");
    const G = cur = await device(); try {
      await G.go(link.slice(base.length + 1)); ok(await G.has(T("pl-plan")) && /Pine Hollow/.test(await G.text(T("pl-plan"))), "G: the link opens the plan for a guest, with no account"); await G.screen("G guest");
      await G.type(T("pl-name"), "Cal Moss"); await G.tap(T("pl-r-in")); ok(await until(async () => G.js(() => [...document.querySelectorAll('[data-group="in"] li')].some((x) => /Cal/.test(x.dataset.person)))), "G: the guest gives a name and answers I'm in"); await G.screen("G guest answered");
      await G.reload(); await G.has(T("pl-plan")); ok(await until(async () => G.js(() => [...document.querySelectorAll('[data-group="in"] li')].some((x) => /Cal/.test(x.dataset.person)))), "G: the answer is kept"); await G.go("#/"); ok(await G.says(T("home-upcoming"), /Pine Hollow/), "G: and the round waits on the guest's first page");
    } finally { await G.close(); cur = A; }
    await A.reload(); ok(await until(async () => A.js(() => [...document.querySelectorAll('[data-group="in"] li')].some((x) => /Cal/.test(x.dataset.person)))), "F: the organizer sees the guest's answer");
  });

  await part("H", "a simulator round by hand", async () => {
    await A.go("#/import"); await A.tap(".sim-switch"); await A.has(T("sim-manual")); await A.screen("H ways to enter"); await A.tap(T("sim-manual")); await A.tap(T("sim-side-front"));
    await A.tap('input[aria-label^="Hole 1"]'); for (const c of "565454474") await A.keys(c); ok(await A.js(() => [...document.querySelectorAll('input[aria-label^="Hole "]')].map((e) => e.value).join("")) === "565454474", "H: typing moves from hole to hole");
    await A.tap(T("sim-course")); await A.type(".cp-sheet .ag-search input", "Cedar Mesa"); await A.tap(".cp-sheet .ag-guest"); await A.pick(T("sim-date"), day(-3)); await A.screen("H scores"); await A.tap(T("sim-save")); ok(await A.has(T("sim-detail")) && /Simulator/.test(await A.text(T("sim-detail"))) && /44/.test(await A.text(T("sim-detail"))), "H: the round is saved with its total, 44, and says Simulator"); await A.screen("H saved");
    await A.go("#/history"); ok(await A.says("body", /Cedar Mesa/), "H: it is in History"); await A.screen("H history"); await A.go("#/stats"); await sleep(600); await A.screen("H my stats");
  });

  await part("I", "dark and light", async () => {
    await A.go("#/profile"); await A.tap(".pf-link", "Appearance"); const look = () => A.js(() => { let c = [0, 0, 0, 0]; for (const e of document.elementsFromPoint(8, innerHeight - 60)) { const m = getComputedStyle(e).backgroundColor.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/); if (m && (m[4] === undefined || +m[4] === 1)) { c = m.slice(1, 4).map(Number); break; } c = [-1, -1, -1]; } return { sum: c[0] + c[1] + c[2], saved: localStorage.getItem("gs:appearance"), theme: document.querySelector('meta[name="theme-color"]').content }; });
    const dark = (x) => x.sum >= 0 && x.sum < 200; ok((await look()).sum > 650, "I: it starts light"); await A.tap(".pf-appr button", "Dark"); ok(await until(async () => dark(await look())), `I: Dark is dark (${JSON.stringify(await look())})`); await A.screen("I dark"); await A.reload(); ok(dark(await look()) && (await look()).saved === "apex", "I: and stays dark after a reload");
    for (const [h, n] of [["#/", "first page"], [`#/r/${code}`, "round"], ["#/friends", "friends"], [`#/play/${planId}`, "plan"]]) { if (/\/$/.test(h) && h !== "#/") continue; await A.go(h); await sleep(700); await A.screen("I dark " + n); }
    await A.go("#/profile"); await A.tap(".pf-link", "Appearance"); await A.tap(".pf-appr button", "Normal"); ok(await until(async () => (await look()).sum > 650), `I: and light again (${JSON.stringify(await look())})`);
  });

  await part("J", "Course Data Admin: correct a scorecard", async () => {
    await A.go(`#/admin/course/${COURSE_ID}/scorecard`); await A.type(".admin-pw", "K"); await A.tap("button", "Log in"); ok(await A.has(T("scorecard-editor"), null, false, 15000), "J: the scorecard editor opens"); await A.screen("J editor");
    await A.pick('select[aria-label="Hole 9 par"]', "5"); ok(await A.has(T("card-save"), "Save 1 hole"), "J: one changed hole, one Save"); await A.tap(T("card-save")); ok(await A.says(T("card-msg"), /^Saved/), `J: it says Saved (${await A.text(T("card-msg"))})`);
    const r = await app.catalog(`getraw?id=${COURSE_ID}`); ok(r.holes?.find((h) => h.num === 9)?.par === 5 && r.holes?.find((h) => h.num === 8)?.par === 4, "J: the server has par 5 on hole 9 and nothing else changed"); await A.screen("J saved");
  });

  await part("M", "the satellite picture stays a picture", async () => {
    if (!facts.webgl) return note("M: no WebGL here: the tint on the picture could not be checked");
    const at = async (l) => { const png = await A.shotData(); await A.js((b) => { window.__im = new Image(); window.__im.src = "data:image/png;base64," + b; }, png); await until(() => A.js(() => window.__im.complete && window.__im.naturalWidth > 0));
      return A.js((ll) => { const c = document.createElement("canvas"); c.width = innerWidth; c.height = innerHeight; const x = c.getContext("2d"); x.drawImage(window.__im, 0, 0, innerWidth, window.__im.naturalHeight * innerWidth / window.__im.naturalWidth); const cv = document.querySelector(".glmap-canvas"), R = cv.getBoundingClientRect(), m = cv.__gsMap; return ll.map((p) => { const q = m.project([p[1], p[0]]); return [...x.getImageData(Math.round(q.x + R.left), Math.round(q.y + R.top), 1, 1).data].slice(0, 3); }); }, l); };
    const hole = async (n) => { await until(async () => { const c = Number((await A.text(".gm-hn b")).trim()); if (c === n) return true; await A.tap(`.gm-navbtn[aria-label="${c < n ? "next" : "previous"} hole"]`); return false; }, 12000); await until(() => A.js(() => { const m = document.querySelector(".glmap-canvas")?.__gsMap; return m && m.loaded() && !m.isMoving(); }), 12000); await sleep(400); }, isBlue = (c) => c[2] - c[0] > 25;
    await A.go(`#/r/${code}`); await A.has("nav.tabs"); await A.tap("nav.tabs button", "Hole"); await A.has(".glmap-canvas"); await hole(1); const clear = [[up(200), side(-45)], [up(200), side(45)], [up(300), side(-40)]], [g] = await at(clear); ok(!isBlue(g), `M: hole 1 without water is the picture's own colour (${g})`);
    await hole(2); const [w, isl, right] = await at([[up(300), side(90 - 60)], [up(200), side(90 - 60)], [up(300), side(90 + 45)]]); ok(isBlue(w) && String(isl) === String(g) && String(right) === String(g), `M: hole 2: the lake is drawn, its island and the other side are clear (${w} / ${isl} / ${right})`); await A.screen("M lake");
    await hole(1); ok((await at(clear)).every((c) => String(c) === String(g)), "M: back on hole 1 nothing of the lake is left");
    // the phone's own copy, from a version that stored a piece of river bank as a lake; the course answer does not come
    const bank = Array.from({ length: 60 }, (_, i) => [up(-3000 + i * 100), side(-250 + 200 * Math.sin(i / 4))]); const n = await A.js((b) => { let k = 0; for (const key of Object.keys(localStorage).filter((x) => x.startsWith("gs:holemap:"))) { const m = JSON.parse(localStorage.getItem(key)); if (!m?.holes) continue; m.holes[0].hazards.push({ kind: "water", poly: b }, { kind: "water", poly: [[b[0][0], b[0][1] - 0.02], [b[59][0], b[59][1] - 0.02], [b[59][0], b[59][1] + 0.02], [b[0][0], b[0][1] + 0.02]] }); localStorage.setItem(key, JSON.stringify(m)); k++; } return k; }, bank); ok(n > 0, "M: the phone keeps a copy of the map");
    writeFileSync(join(DIST, "wk_holemap.json"), "no signal"); try { await A.reload(); await A.has("nav.tabs"); await A.tap(".oc-nav button, nav.tabs button", "Hole"); await A.has(".glmap-canvas"); await hole(1); ok((await at(clear)).every((c) => String(c) === String(g)), `M: a false lake in the phone's copy is not drawn (${await at(clear)})`); await A.screen("M phone copy"); } finally { writeFileSync(join(DIST, "wk_holemap.json"), JSON.stringify(MAP)); }
  });
  await part("K", "no signal: the installed page and the round", async () => {
    if (!facts.sw) { note("this build has no service worker: reopening without signal could not be checked"); return; }
    ok(await until(() => A.js(() => !!navigator.serviceWorker.controller)), "K: the service worker controls the page"); const kept = await until(() => A.jsa(async () => { const n = (await caches.keys()).filter((k) => k.startsWith("gss-")); const u = n.length ? (await (await caches.open(n[0])).keys()).map((r) => new URL(r.url).pathname) : []; return u.includes("/index.html") && u.some((x) => x.endsWith(".js")) && !u.some((x) => x.startsWith("/api")) ? u.length : 0; }), 12000); ok(kept > 0, `K: the page and its files are kept, and nothing from the server's data (${kept} files)`);
    if (!code) return; await A.go(`#/r/${code}`); await A.has("nav.tabs"); await sleep(6500); await A.go("#/bag"); await sleep(300); await A.errors("K before");
    down = true; await Promise.race([app.stop(), sleep(1500)]);
    await A.go(`#/r/${code}`); await A.reload(); ok(await A.has("nav.tabs", null, false, 12000), "K: with the server gone, the round reopens from the phone");
    await A.tap("nav.tabs button", "Hole"); await A.has(".glmap-dock"); const tot = async () => (await A.text(".glmap-tot")).replace(/−/g, "-"); ok(await until(async () => /You \+1 Cal -1/.test(await tot())), `K: with every score in it (${await tot()})`);
    ok(await A.has('.gdk-num[aria-label="record par 3"]') && await until(async () => !(await A.count(".glmap-framing"))), "K: on hole 3, the next one to play"); ok(await A.js(() => [...document.querySelectorAll(".glmap-dock .gdk-lbl")].every((e) => e.scrollWidth <= e.clientWidth)), "K: and no label in the score row is cut short");
    await A.tap('.gdk-num[aria-label^="record par"]'); ok(await A.has('.gdk-num[aria-label^="score 3"]'), "K: a score is entered without signal"); await sleep(600);
    await A.reload(); await A.has("nav.tabs", null, false, 12000); await A.tap(".oc-nav button", "Scorecard");
    ok(await until(() => A.js(() => !!document.querySelector('.scard-tap[aria-label^="Edit Hole 3, Ana Ruiz, 3"]'))), "K: and is still there after another reload, waiting to be sent"); await A.screen("K without signal");
  });
} catch (e) { ok(false, "stopped: " + e.message); }

await cur?.close(); drivers.forEach((d) => d.kill()); proxy.close(); tiles.close(); if (!down) await app.stop(); rmSync(TMP, { recursive: true, force: true });
note("MiniBrowser shows its location question as a bar that stays open and takes 96 px of the height, so the round screens are checked at 390 x 748; the phone's own position is never given");
if (reached.length) note(`refused by the local proxy: ${[...new Set(reached)].slice(0, 8).join(", ")}`);
notes.forEach((n) => console.log("  note:", n));
console.log(`WebKitGTK smoke (${engine}): ${PASS} passed, ${FAIL} failed, ${Math.round((Date.now() - T0) / 1000)}s`);
process.exit(FAIL ? 1 : 0);
