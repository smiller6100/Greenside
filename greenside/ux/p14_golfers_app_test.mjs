// Package 14, I and J: choosing golfers and the group cards, in the built app against the real worker (miniflare).
//   I  the Add golfers window only selects: a tap selects the golfer's own card (green check), another tap takes it back;
//      there is no second list and no handicap or contact field in it. Each card says what the golfer is (accepted friend,
//      GS2 golfer, saved partner, guest) and an account is never merged with a saved partner of the same name.
//      A handicap nobody gave is stored and shown as not set, never as 0: everyday rounds, quick rounds, the Ryder Cup.
//      The organizer sets it afterwards; a golfer sets only their own; an outsider sets nobody's.
//      Contact details an outing collects are the step after picking, and a required one still has to be filled in.
//   J  every event dashboard starts with its groups collapsed; the header says name, starting hole, golfers and check-in.
//      What the person opened, and where they scrolled to, survive live updates and a missed refresh.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { evidenceDir, shotsOff } from "./evidence_dir.mjs";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f().catch(() => null); if (v) return v; if (Date.now() - t > ms) return null; await sleep(80); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "p14", "golfers");
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2" };
let ipn = 0; const ip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const down = new Set(); // API paths (by part) that answer 503: a missed refresh
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith("/api")) {
      const c = []; for await (const x of req) c.push(x);
      if ([...down].some((d) => u.pathname.endsWith(d))) { res.statusCode = 503; res.end("{}"); return; }
      const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": ip() }, body: req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(c) });
      res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
    res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => wss.handleUpgrade(req, socket, head, async (client) => {
  const early = []; let m = null; client.on("message", (d) => { const s = d.toString(); if (m) { try { m.send(s); } catch { /* */ } } else early.push(s); });
  try {
    const pr = req.headers["sec-websocket-protocol"];
    m = (await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": ip(), ...(pr ? { "sec-websocket-protocol": pr } : {}) } })).webSocket; if (!m) { client.close(); return; }
    m.accept(); m.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } }); m.addEventListener("close", () => { try { client.close(); } catch { /* */ } });
    for (const s of early.splice(0)) m.send(s); client.on("close", () => { try { m.close(); } catch { /* */ } });
  } catch { try { client.close(); } catch { /* */ } }
}));
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const api = async (p, a, b) => { const r = await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": ip(), ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}) }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status }; } };
const signup = async (username, name) => { const d = await api("/api/account/signup", null, { username, password: "secret-pw-1", name }); await api("/api/account/name", { id: d.accountId, secret: d.secret }, { name }); return { id: d.accountId, secret: d.secret, name, username }; };

// ---- people: Dana organizes. Jane accepted her request; Mo is an account she once saved; Rae is on GS2 but unknown to her.
const DANA = await signup("dana_plays", "Dana Host"), JANE = await signup("birdiejane", "Jane Whit"), MO = await signup("mo_golfs", "Mo Tran"), RAE = await signup("rae_golf", "Rae Quinn");
await api("/api/friends/request", DANA, { username: "birdiejane" }); await api("/api/friends/respond", JANE, { id: DANA.id, accept: true });
await api("/api/account/friends", DANA, { add: { id: MO.id, name: MO.name } });
ok((await api("/api/friends", DANA)).friends?.length === 1, "setup: one accepted friend");
const RECENT = [{ name: "Jane Whit", hcp: 14 }, { name: "Casey Lane", hcp: 0 }, { name: "Scratch Sam", hcp: "0" }, { name: "Drew Ford", hcp: 9 }];

const browser = await blockProductionAll(await chromium.launch()); // the production site is never contacted from a test
const errs = [];
async function page(acc, { w = 390, h = 844, set = [] } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\.|arcgisonline|services\.arcgis|nominatim|\/api\/weather/, (r) => r.abort());
  await ctx.addInitScript(([a, s, rec]) => { try { if (sessionStorage.getItem("__i")) return; sessionStorage.setItem("__i", "1"); if (a) { localStorage.setItem("gs:account", JSON.stringify(a)); localStorage.setItem("gs:profile:" + a.id, JSON.stringify({ recent: rec })); } for (const [k, v] of s) localStorage.setItem(k, v); } catch { /* */ } }, [acc, set, RECENT]);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(9000); pg.on("pageerror", (e) => errs.push(String(e)));
  return { ctx, pg };
}
// Rendered evidence: every size in light and dark (only when screenshots are asked for).
async function shots(pg, name) {
  if (shotsOff()) return;
  const vp = pg.viewportSize();
  for (const [w, h] of [[320, 568], [375, 667], [390, 844], [430, 932], [844, 390]]) for (const mode of ["coastal", "apex"]) {
    await pg.setViewportSize({ width: w, height: h });
    await pg.evaluate((m) => document.documentElement.setAttribute("data-appearance", m), mode); await sleep(220);
    await pg.screenshot({ path: join(SHOTS, `${name}_${w}_${mode}.png`) });
  }
  await pg.evaluate(() => document.documentElement.setAttribute("data-appearance", "coastal")); await pg.setViewportSize(vp);
}
const wide = (pg) => pg.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
const row = (pg, name, kind) => pg.locator(`.ag-row${kind ? `[data-kind="${kind}"]` : ""}`, { hasText: name });
const type = async (pg, t) => pg.locator(".ag-search input").fill(t);

// =============================== I. everyday round ===============================
let CODE = "", TOKEN = "";
{
  const { ctx, pg } = await page(DANA);
  await pg.goto(`${base}/#/play`); await pg.goto(`${base}/#/`); await pg.locator(".addgolfers").first().click(); await pg.locator(".ag-sheet").waitFor();
  await row(pg, "Jane Whit", "friend").waitFor();
  const names = () => pg.locator(".ag-row .ag-nmt").allTextContents();
  const before = await names();
  ok(before.length === 6 && before.filter((n) => n === "Jane Whit").length === 2, `an account and a saved partner with the same name stay two cards (${before.join(", ")})`);
  ok(/^Friend/.test(await row(pg, "Jane Whit", "friend").locator("em").innerText()) && (await row(pg, "Jane Whit", "partner").locator("em").innerText()) === "Saved partner · Hcp 14", "the accepted friend is a Friend (without the namesake's handicap), the other a Saved partner with theirs");
  ok(/^GS2 golfer/.test(await row(pg, "Mo Tran").locator("em").innerText()), "an account saved to the list without an accepted request is a GS2 golfer, not a Friend");
  ok(!before.includes("Dana Host"), "the golfer is never offered to themselves");
  ok((await pg.locator(".ag-sheet input").count()) === 1 && (await pg.locator(".ag-sheet input").getAttribute("aria-label")) !== "handicap", "the only field in the window is the search");
  ok(!/Hcp/.test(await row(pg, "Casey Lane").innerText()) && /Hcp 0/.test(await row(pg, "Scratch Sam").innerText()), "an old saved 0 is not known; a real 0 is shown");
  // select on the original card
  await row(pg, "Mo Tran").tap(); await row(pg, "Casey Lane").tap(); await row(pg, "Scratch Sam").tap();
  ok((await names()).join() === before.join(), "selecting changes no card's place and adds no second list");
  ok((await pg.locator('.ag-row.on[aria-pressed="true"]').count()) === 3 && (await pg.locator(".ag-row.on .ag-tick svg").count()) === 3 && (await pg.locator(".ag-row:not(.on) .ag-tick svg").count()) === 0, "three cards carry the check");
  const tick = await row(pg, "Mo Tran").locator(".ag-tick").evaluate((e) => getComputedStyle(e).backgroundColor.match(/[\d.]+/g).map(Number));
  ok(tick[1] > tick[0] && tick[1] > tick[2], `the check is green (${tick})`);
  ok((await pg.locator(".ag-done").innerText()) === "Add 3", "the count is on the button");
  await row(pg, "Mo Tran").tap();
  ok((await pg.locator(".ag-row.on").count()) === 2 && (await pg.locator(".ag-done").innerText()) === "Add 2", "another tap takes it back");
  // a guest, and a golfer found by username: each once, in the same list
  await type(pg, "Gil Guest"); await pg.locator(".ag-guest").tap();
  ok((await row(pg, "Gil Guest").count()) === 1 && (await row(pg, "Gil Guest").getAttribute("aria-pressed")) === "true" && (await row(pg, "Gil Guest").locator("em").innerText()) === "Guest", "a guest typed in is one selected card in the list");
  await type(pg, "@rae_golf"); await row(pg, "Rae Quinn").waitFor(); await row(pg, "Rae Quinn").tap(); await type(pg, "");
  ok((await row(pg, "Rae Quinn").count()) === 1 && (await pg.locator(".ag-row.on").count()) === 4, "a golfer found by username joins the same list once");
  { let missed = 0; // the answer to the last search must never count as an answer to the next name, whenever it lands
    for (let k = 0; k < 8; k++) { const nm = `Quick Guest${k}`; await type(pg, "@rae_golf"); await pg.waitForTimeout(290 + k * 25); await type(pg, ""); await type(pg, nm); await pg.keyboard.press("Enter"); if (await row(pg, nm).waitFor({ timeout: 1500 }).then(() => true, () => false)) await row(pg, nm).tap(); else { missed++; await type(pg, ""); } }
    ok(missed === 0, `a name typed straight after a search is always added by Enter (${missed} of 8 missed)`); }
  await type(pg, "Walter Two-Names"); await pg.keyboard.press("Enter");
  ok((await row(pg, "Walter Two-Names").getAttribute("aria-pressed")) === "true", "a name and Enter adds a guest at once, without waiting for a search"); await row(pg, "Walter Two-Names").tap();
  await type(pg, "gil guest"); ok((await pg.locator(".ag-guest").count()) === 0, "the same guest cannot be added twice"); await type(pg, "");
  ok((await pg.locator(".ag-row").evaluateAll((e) => e.every((x) => x.getBoundingClientRect().height >= 44))) && !(await wide(pg)), "cards are 44px targets and nothing is wider than the phone");
  await shots(pg, "1_add_golfers");
  await row(pg, "Rae Quinn").tap(); await row(pg, "Mo Tran").tap(); // Mo has no handicap
  await pg.locator(".ag-done").tap(); await pg.locator(".ag-sheet").waitFor({ state: "detached" });
  const setup = await pg.locator(".selp", { has: pg.locator(".phcp") }).evaluateAll((e) => e.map((x) => [x.querySelector(".selp-nm").innerText.replace(/\s+/g, " "), x.querySelector(".phcp").value]));
  ok(setup.length === 4 && setup.find((x) => /Mo Tran/.test(x[0]))[1] === "" && /No handicap/.test(setup.find((x) => /Mo Tran/.test(x[0]))[0]) && setup.find((x) => /Scratch Sam/.test(x[0]))[1] === "0", `round setup says who has no handicap (${JSON.stringify(setup)})`);
  await shots(pg, "2_round_setup");
  let sent = null; pg.on("request", (q) => { if (q.method() === "POST" && /\/api\/round$/.test(q.url())) sent = q.postDataJSON(); });
  await pg.locator('input[aria-label="Gil Guest handicap"]').fill("18"); await pg.locator('[data-games9="format"] .chip', { hasText: /^Net$/ }).click();
  await pg.locator("button.primary", { hasText: /start|create/i }).last().click();
  await until(async () => /#\/r\//.test(pg.url()));
  CODE = pg.url().match(/#\/r\/([A-Z0-9]+)/)?.[1] || ""; TOKEN = (await pg.evaluate((c) => localStorage.getItem("gs:admin:" + c), CODE)) || "";
  const P = (await api(`/api/round/${CODE}`)).players || [], by = (n) => P.find((p) => p.name === n);
  ok(P.length === 5 && by("Mo Tran")?.hcpSet === false && by("Casey Lane")?.hcpSet === false && by("Dana Host")?.hcpSet === false, `the round keeps "not set" for golfers without a handicap (${JSON.stringify(P.map((p) => [p.name, p.hcp, p.hcpSet]))})`);
  ok(by("Scratch Sam")?.hcp === 0 && by("Scratch Sam")?.hcpSet !== false && by("Gil Guest")?.hcp === 18 && by("Gil Guest")?.hcpSet !== false, "a real 0 and a typed handicap are set");
  ok(sent && !JSON.stringify(sent.players).includes(MO.id), "the round never carries a partner's account id");
  const rec = await pg.evaluate((id) => JSON.parse(localStorage.getItem("gs:profile:" + id)).recent, DANA.id);
  ok(rec.find((r) => r.name === "Mo Tran")?.acctId === MO.id && rec.find((r) => r.name === "Mo Tran").hcp === null && rec.find((r) => r.name === "Scratch Sam").hcp === "0" && rec.find((r) => r.name === "Drew Ford")?.hcp === 9, `partners are remembered by account, and "not set" is not remembered as 0 (${JSON.stringify(rec)})`);
  // set it in one tap from the leaderboard (a net view)
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.locator(".oc-seg [data-sec=net]").click();
  await pg.locator('[data-testid="set-hcps"]').click(); await pg.locator('[data-testid="round-hcp-sheet"]').waitFor();
  ok((await pg.locator(".rhcp-row").first().innerText()).includes("No handicap") && (await pg.locator(".rhcp-row .hcp-none").count()) === 3, "the handicap sheet lists who has none first");
  await shots(pg, "3_round_handicaps");
  await pg.locator('input[aria-label="Mo Tran handicap"]').fill("12"); await pg.locator('[data-testid="round-hcp-sheet"] .primary').click();
  ok(!!(await until(async () => { const m = (await api(`/api/round/${CODE}`)).players.find((p) => p.name === "Mo Tran"); return m.hcp === 12 && m.hcpSet === true; })), "a handicap set during the round is stored");
  await ctx.close();
}
// who may set a handicap: an outsider nobody's, a golfer their own
{
  const open = async (id) => { const ws = (await mf.dispatchFetch(`${base}/api/round/${CODE}/connect`, { headers: { Upgrade: "websocket", "cf-connecting-ip": ip() } })).webSocket; const box = []; ws.accept(); ws.addEventListener("message", (e) => { try { box.push(JSON.parse(e.data)); } catch { /* */ } }); await sleep(60); if (id) ws.send(JSON.stringify({ type: "identify", ...id })); await sleep(120); return { ws, box }; };
  const players = async () => (await api(`/api/round/${CODE}`)).players, find = async (n) => (await players()).find((p) => p.name === n);
  const mo = await find("Mo Tran"), out = await open();
  out.ws.send(JSON.stringify({ type: "setHcp", id: mo.id, hcp: 30 })); out.ws.send(JSON.stringify({ type: "setHcp", token: "wrong", id: mo.id, hcp: 30 })); await sleep(250);
  ok((await find("Mo Tran")).hcp === 12, "an outsider cannot change a handicap");
  out.ws.send(JSON.stringify({ type: "addPlayer", id: "late1", name: "Lee Late", hcp: 0, hcpSet: false })); await sleep(250);
  ok((await find("Lee Late"))?.hcpSet === false, "joining without a handicap is stored as not set");
  const sk = out.box.find((m) => m.type === "session")?.sk, late = await open({ pid: "late1", sk });
  late.ws.send(JSON.stringify({ type: "setHcp", id: "late1", hcp: 21 })); late.ws.send(JSON.stringify({ type: "setHcp", id: mo.id, hcp: 1 })); await sleep(300);
  ok((await find("Lee Late")).hcp === 21 && (await find("Lee Late")).hcpSet === true && (await find("Mo Tran")).hcp === 12, "a golfer sets their own handicap and nobody else's");
  late.ws.send(JSON.stringify({ type: "setHcp", token: TOKEN, id: mo.id, hcp: 99 })); late.ws.send(JSON.stringify({ type: "setHcp", token: TOKEN, id: "late1", hcp: null })); await sleep(300);
  ok((await find("Mo Tran")).hcp === 12 && (await find("Lee Late")).hcpSet === false, "99 is refused; the organizer can take a handicap back to not set");
  out.ws.close(); late.ws.close();
}
// a quick round is the golfer's own, never the last partner's
{
  const { ctx, pg } = await page(DANA, { set: [["gs:hcpSeed", JSON.stringify({ index: 7 })]] });
  let sent = null; await pg.route(/\/api\/round$/, (r) => { sent = r.request().postDataJSON(); return r.abort(); });
  await pg.goto(`${base}/#/`); await pg.locator(".seg.big .seg-btn", { hasText: "Quick" }).click();
  await pg.locator(".teebtn", { hasText: "Blank round" }).click(); await until(async () => sent);
  ok(sent?.players?.length === 1 && sent.players[0].name === "Dana Host" && sent.players[0].hcp === 7, `a quick round starts with the golfer's own name and handicap (${JSON.stringify(sent?.players)})`);
  await ctx.close();
}

// =============================== I. Ryder Cup ===============================
{
  const cup = await api("/api/cup/create", DANA, { name: "Fall Classic", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } } });
  const { ctx, pg } = await page(DANA, { set: [["gs:cup:" + cup.code + ":token", cup.adminToken]] });
  await pg.goto(`${base}/#/cup/${cup.code}`); await pg.locator('button[aria-label="Setup"]').first().click();
  const head = pg.locator(".cuc-head", { hasText: "Players & teams" }).first(); await head.waitFor();
  if (!(await pg.locator(".cup-invite").count())) await head.click();
  await pg.locator(".cup-invite").click(); await pg.locator(".cup-addgolfers").click(); await row(pg, "Mo Tran").waitFor();
  ok((await pg.locator(".ag-sheet input").count()) === 1 && (await pg.locator(".ag-sides button").count()) === 3, "Cup: the same window, with the side choice and no handicap field");
  await row(pg, "Mo Tran").tap(); await row(pg, "Scratch Sam").tap(); await row(pg, "Jane Whit", "partner").tap(); await pg.locator(".ag-sides button", { hasText: "Eagles" }).tap(); await pg.locator(".ag-done").tap();
  const ros = async () => (await api(`/api/cup/${cup.code}`)).roster || []; await until(async () => (await ros()).length === 3);
  const R = await ros(), g = (n) => R.find((p) => p.name === n);
  ok(g("Mo Tran")?.hcpSet === false && g("Mo Tran").id === "acct_" + MO.id && g("Scratch Sam")?.hcp === 0 && g("Scratch Sam").hcpSet !== false && g("Jane Whit")?.hcp === 14 && !g("Jane Whit").id.startsWith("acct_") && R.every((p) => p.team === "A"), `Cup roster: not set is said, a real 0 kept, identities and the side kept (${JSON.stringify(R)})`);
  await pg.locator(".crt-p", { hasText: "Mo Tran" }).waitFor();
  ok(/No handicap/.test(await pg.locator(".crt-p", { hasText: "Mo Tran" }).innerText()), "Cup: the team list says No handicap");
  ok(/1 not set/.test(await pg.locator('[data-testid="cup-hcps"]').innerText()), "Cup: the commissioner sees how many are not set, beside the control that sets them");
  await shots(pg, "4_cup_teams");
  await pg.locator('[data-testid="cup-hcps"]').click(); await pg.locator('input[aria-label="Mo Tran handicap"]').fill("11.4"); await pg.locator('[data-testid="round-hcp-sheet"] .primary').click();
  ok(!!(await until(async () => { const m = (await ros()).find((p) => p.name === "Mo Tran"); return m.hcp === 11 && m.hx === 11.4 && m.hcpSet !== false; })), "Cup: the handicap is set from the roster");
  await ctx.close();
}
// a match with a golfer nobody gave a handicap: scored as usual, and without a result until the commissioner decides
{
  const cup = await api("/api/cup/create", DANA, { name: "Winter Cup", method: "low", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } }, course: { customCard: { reason: "test scorecard" }, name: "Oak Hollow", holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 350 })) } });
  const w = (await mf.dispatchFetch(`${base}/api/cup/${cup.code}`, { headers: { Upgrade: "websocket", "cf-connecting-ip": ip() } })).webSocket; w.accept(); const say = (m) => w.send(JSON.stringify({ ...m, token: cup.adminToken })), S = async () => { const d = await api(`/api/cup/${cup.code}`); return d.state || d; };
  say({ type: "rosterAdd", reqId: "a", players: [{ name: "Dana Host", acctId: DANA.id, hcp: 7, team: "A" }, { name: "Mo Tran", acctId: MO.id, team: "B" }] }); await until(async () => (await S()).roster.length === 2);
  say({ type: "sessionAdd", name: "Singles", format: "singles" }); await until(async () => (await S()).sessions.length === 1); const sid = (await S()).sessions[0].id;
  say({ type: "matchAdd", sessionId: sid, sideA: ["acct_" + DANA.id], sideB: ["acct_" + MO.id] }); await until(async () => (await S()).matches.length === 1); const mid = (await S()).matches[0].id;
  for (let h = 0; h < 3; h++) for (const [p, v] of [[DANA, 5], [MO, 4]]) say({ type: "score", reqId: `${h}${v}`, matchId: mid, slot: "acct_" + p.id, hole: h, value: v });
  await until(async () => (await S()).matches[0].scores["acct_" + MO.id]?.[2] === 4);
  const link = `${base}/#/cup/${cup.code}?match=${mid}`;
  { const { ctx, pg } = await page(MO); await pg.goto(link); const wait = pg.locator('[data-testid="hcp-wait"]'); await wait.waitFor(); ok(/Mo Tran has no handicap/.test(await wait.innerText()) && /Scores are saved/.test(await wait.innerText()) && (await wait.locator("button").count()) === 0, `Cup match: a golfer is told what it waits for, and cannot decide it (${await wait.innerText()})`);
    await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); ok(/Handicap needed · thru 3/.test(await pg.locator("body").innerText()) && !/\b3 UP\b/.test(await pg.locator("body").innerText()), "Cup match: no score is claimed"); { await pg.locator(".oc-nav button", { hasText: "Hole" }).click(); const l = pg.locator('[data-testid="hole-standing"]'); await l.waitFor(); ok(/^Singles · Handicap needed · thru 3$/.test((await l.locator(".hstd-l").innerText()).replace(/\s+/g, " ").trim()) && /t-even/.test(await l.getAttribute("class")), `Cup match: the hole selector says so too, in no colour (${await l.innerText()})`); } await ctx.close(); }
  const { ctx, pg } = await page(DANA, { set: [["gs:cup:" + cup.code + ":token", cup.adminToken]] });
  await pg.goto(`${base}/#/cup/${cup.code}`); await pg.locator(`[data-testid="cupmatch-${mid}"]`).first().waitFor(); ok(/Handicap needed/.test(await pg.locator(`[data-testid="cupmatch-${mid}"]`).first().innerText()) && !/UP/.test(await pg.locator(`[data-testid="cupmatch-${mid}"]`).first().innerText()), `Cup board: the match card says a handicap is needed (${(await pg.locator(`[data-testid="cupmatch-${mid}"]`).first().innerText()).replace(/\s+/g, " ")})`); await shots(pg, "4_cup_board_wait");
  await pg.locator(`[data-testid="cupmatch-${mid}"]`).first().click(); const wait = pg.locator('[data-testid="hcp-wait"]'); await wait.waitFor(); await shots(pg, "4_cup_match_wait");
  const b = await wait.locator("button").boundingBox(); ok(b.height >= 44 && (await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), "Cup match: a full-size button, nothing off the side"); await wait.locator("button").click();
  const sheet = pg.locator('[data-testid="round-hcp-sheet"]'), zero = pg.locator('button[aria-label="Mo Tran: play at 0"]'); await sheet.waitFor();
  ok((await zero.getAttribute("aria-pressed")) === "false" && await sheet.locator(".primary").isDisabled() && (await pg.locator('button[aria-label="Dana Host: play at 0"]').count()) === 0, "Cup: nothing is decided by opening it; only a golfer without a handicap can be told to play at 0");
  const look = () => zero.evaluate((e) => getComputedStyle(e).backgroundColor), off = await look(); await zero.click(); ok(!!(await until(async () => (await look()) !== off)) && (await zero.getAttribute("aria-pressed")) === "true", "Cup: once chosen it looks chosen"); await shots(pg, "4_cup_play_at_0"); ok((await zero.boundingBox()).height >= 44, "Cup: Play at 0 is a full-size control"); await sheet.locator(".primary").click();
  ok(!!(await until(async () => { const s = await S(), p = s.roster.find((x) => x.name === "Mo Tran"); return p.hcp0 === true && p.hcpSet === false && s.matches[0].lockedHcps; })), "Cup: the decision is stored as one, and the match has its strokes"); await wait.waitFor({ state: "detached" });
  ok(!/Handicap needed/.test(await pg.locator("body").innerText()), "Cup match: the score is there at once"); await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); const headline = (await pg.locator(".hx-ms-hl").innerText()).trim(); await pg.locator(".oc-nav button", { hasText: "Hole" }).click(); await pg.locator('[data-testid="hole-standing"]').waitFor(); ok(headline === "1 DOWN" && /^Singles · You 1 down · thru 3$/.test((await pg.locator('[data-testid="hole-standing"] .hstd-l').innerText()).replace(/\s+/g, " ").trim()), `Cup match: and in the hole selector (${await pg.locator('[data-testid="hole-standing"]').innerText()})`); await shots(pg, "4_cup_match_decided"); await ctx.close(); w.close();
}

// =============================== J. outing: registration and groups ===============================
const ORG = (await api("/api/org/create", DANA, { name: "Riverside Golf Club" })).orgId;
const OC = (await api(`/api/org/${ORG}/outing`, DANA, { name: "Member Guest", lat: 43, lng: -88, courseName: "Riverside", players: [], course: [] })).code;
const R = `/api/org/${ORG}/outing/${OC}`;
await api(`${R}/registration`, DANA, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 80, collectEmail: "required", collectPhone: "optional" } });
const regs = async () => (await api(`${R}/registrations?limit=100`, DANA)).registrations || [];
let k = 0; const mk = (kind, teamName, names) => api(`${R}/registrations`, DANA, { action: "create", kind, teamName, opId: "op" + ++k, golfers: names.map((name) => ({ name, email: name.split(" ")[0].toLowerCase() + "@example.com" })) });
const TEAMS = ["Sandbaggers", "Fairway Four", "Long Drivers", "Green Team", "Night Owls", "Bunker Club"];
const FIRST = ["Ada", "Bea", "Cy", "Di", "Eli", "Flo", "Gus", "Hal", "Ivy", "Jon", "Kit", "Lou", "May", "Ned", "Oz", "Pia", "Quin", "Ray", "Sue", "Ty", "Uma", "Vic", "Wes", "Zoe"];
for (let t = 0; t < 6; t++) await mk("team", TEAMS[t], FIRST.slice(t * 4, t * 4 + 4).map((n) => `${n} Test`));
{
  const { ctx, pg } = await page(DANA);
  await pg.goto(`${base}/#/org/outing/${ORG}/${OC}`); await pg.locator("#od-registration .rm-toolbar button", { hasText: "Walk-in" }).click();
  await type(pg, "Pat Solo"); await pg.keyboard.press("Enter");
  ok((await pg.locator('.ag-sheet input[type="email"], .ag-sheet input[type="tel"]').count()) === 0 && (await row(pg, "Pat Solo").getAttribute("aria-pressed")) === "true", "registration: the window only picks; contact is not asked in it");
  await pg.locator(".ag-done").tap(); const step = pg.locator('[data-testid="contact-step"]'); await step.waitFor();
  ok(await step.locator(".primary").isDisabled() && !(await regs()).some((r) => r.golfers[0].name === "Pat Solo"), "registration: nobody is added while a required email is missing");
  await step.locator('input[type="email"]').fill("not-an-email"); ok(await step.locator(".primary").isDisabled(), "registration: an address that cannot be one is not accepted");
  await shots(pg, "5_contact_step");
  await step.locator('input[type="email"]').fill("pat@example.com"); await step.locator(".primary").click(); await step.waitFor({ state: "detached" });
  ok((await regs()).some((r) => r.kind === "individual" && r.golfers[0].name === "Pat Solo" && r.golfers[0].email === "pat@example.com"), "registration: added with the email");
  // registrations: group entries collapsed
  await pg.locator(".rm-disclose").click(); const cards = pg.locator("#od-registration .eg"); await cards.first().waitFor();
  ok((await cards.count()) === 6 && (await cards.locator(".eg-body").count()) === 0 && (await pg.locator('#od-registration .eg-tog[aria-expanded="false"]').count()) === 6, "registration: group entries start collapsed");
  ok(/Sandbaggers/.test(await cards.filter({ hasText: "Sandbaggers" }).innerText()) && /4 golfers/.test(await cards.filter({ hasText: "Sandbaggers" }).textContent()) && /0\/4/.test(await cards.filter({ hasText: "Sandbaggers" }).textContent()), "registration: the header says the name, 4 golfers, 0/4 checked in");
  await cards.filter({ hasText: "Sandbaggers" }).locator(".eg-tog").tap(); await pg.locator('button[aria-label="Check in Ada Test"]').tap();
  ok(!!(await until(async () => /1\/4/.test(await cards.filter({ hasText: "Sandbaggers" }).textContent()))) && (await cards.locator(".eg-body").count()) === 1, "registration: checking a golfer in counts up in the header and leaves the group open");
  await cards.first().scrollIntoViewIfNeeded(); await shots(pg, "6_registrations");
  await ctx.close();
}
await api(`${R}/scoring/autofill-groups`, DANA, { size: 4, confirm: true, code: OC }); await api(`${R}/scoring/shotgun-assign`, DANA, {}); await api(`${R}/scoring/set-group-name`, DANA, { group: "2", name: "Fairway Four" });
{
  const { ctx, pg } = await page(DANA);
  await pg.goto(`${base}/#/org/outing/${ORG}/${OC}`); const G = pg.locator("#od-groups .eg"); await G.first().waitFor();
  const sc = await api(`${R}/scoring`, DANA), n = new Set(sc.members.map((m) => m.group)).size;
  ok(n >= 6 && (await G.count()) === n && (await pg.locator("#od-groups .eg-body, #od-groups .sa-tab").count()) === 0, `outing: all ${n} groups start collapsed`);
  const g1 = pg.locator('#od-groups .eg[data-group="1"]'), h1 = (await g1.locator(".eg-tog").textContent()), want1 = sc.members.filter((m) => m.group === "1");
  ok(h1.includes("Group 1") && h1.includes(`Hole ${sc.groupStarts["1"]}`) && h1.includes(`${want1.length} golfers`) && /1\/4 checked in/.test(h1), `outing: header says name, hole, golfers, check-in (${h1})`);
  ok(/Fairway Four.*Group 2/.test(await pg.locator('#od-groups .eg[data-group="2"] .eg-tog').textContent()), "outing: a named group keeps its number");
  ok((await pg.locator("#od-groups .eg-tog").evaluateAll((e) => e.every((x) => x.tagName === "BUTTON" && x.getBoundingClientRect().height >= 44))) && !(await wide(pg)), "outing: headers are 44px buttons, nothing wider than the phone");
  await g1.scrollIntoViewIfNeeded(); await shots(pg, "7_groups_collapsed");
  const g4 = pg.locator('#od-groups .eg[data-group="4"]'); await g4.locator(".eg-tog").focus(); await pg.keyboard.press("Enter");
  ok((await g4.locator(".eg-tog").getAttribute("aria-expanded")) === "true" && (await pg.locator("#od-groups .eg.open").count()) === 1, "outing: Enter opens one group");
  ok((await g4.locator(".sa-tab").allTextContents()).map((t) => t.trim()).join() === "Check-in,Contact,Details", "outing: Check-in, Contact and Details are all there");
  await g4.locator(".sa-tab", { hasText: "Contact" }).click(); ok(/example\.com/.test(await g4.innerText()), "outing: Contact still works");
  await g4.locator(".sa-tab", { hasText: "Details" }).click(); ok((await g4.locator(".sa-startin").count()) === 1 && (await g4.locator(".sa-grp").count()) === 4, "outing: Details still works");
  await g4.locator(".sa-tab", { hasText: "Check-in" }).click(); await g4.scrollIntoViewIfNeeded(); await shots(pg, "8_group_open");
  // a live update while one group is open and the page is scrolled
  await pg.evaluate(() => { document.querySelector('#od-groups .eg[data-group="4"]').scrollIntoView({ block: "start" }); window.scrollBy(0, -90); }); await sleep(200);
  const scroller = () => pg.evaluate(() => { const e = document.querySelector('#od-groups .eg[data-group="4"]'); const c = []; for (let n = e.parentElement; n; n = n.parentElement) if (n.scrollTop) c.push(n.scrollTop); return { c: c.join(), y: Math.round(e.getBoundingClientRect().top), open: [...document.querySelectorAll("#od-groups .eg.open")].map((x) => x.dataset.group).join() }; });
  const was = await scroller(); ok(was.c !== "" && was.open === "4", `outing: scrolled, group 4 open (${JSON.stringify(was)})`);
  for (const m of sc.members.filter((x) => x.group === "1" || x.group === "4")) await api(`${R}/registrations`, DANA, { action: "checkin", golferId: m.golferId, checkedIn: true });
  await api(`${R}/scoring/set-group-start`, DANA, { group: "1", start: "9B" });
  ok(!!(await until(async () => /4\/4/.test(await g1.locator(".eg-tog").textContent()) && /Hole 9B/.test(await g1.locator(".eg-tog").textContent()) && /4\/4/.test(await g4.locator(".eg-tog").textContent()), 27000)), "outing: the live update reaches the headers");
  const now = await scroller(); ok(JSON.stringify(now) === JSON.stringify(was), `outing: nothing opened or closed and the page did not move (${JSON.stringify(was)} -> ${JSON.stringify(now)})`);
  down.add("/scoring"); let hit = 0; pg.on("response", (r) => { if (r.status() === 503) hit++; }); await until(async () => hit > 0, 27000); await sleep(300); down.clear();
  const miss = await scroller(); ok(hit > 0 && JSON.stringify(miss) === JSON.stringify(was), `outing: a missed refresh keeps the groups on screen as they were (${JSON.stringify(miss)})`);
  await g4.locator(".eg-tog").tap(); ok((await pg.locator("#od-groups .eg-body").count()) === 0, "outing: tapping the header closes it again");
  await ctx.close();
}

// =============================== J. tournament ===============================
{
  const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4], SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
  const COURSE = { customCard: { reason: "test scorecard" }, id: "riv1", name: "Riverside", where: "WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
  const T = (await api(`/api/org/${ORG}/tournament`, DANA, { cfg: { name: "Club Medal", startsAt: Date.now() + 3600000, course: COURSE, format: "net", groupSize: 2, checkin: "warn", start: { type: "shotgun" } } })).code;
  const adm = (b) => api(`/api/org/${ORG}/tournament/${T}/admin`, DANA, b);
  await adm({ action: "publish" });
  for (const [a, h] of [[JANE, 9], [MO, null], [RAE, 14], [DANA, 7]]) await api(`/api/tournament/${T}/register`, a, { name: a.name, hcpIndex: h });
  await adm({ action: "drawGroups", order: "registration" });
  const tv = await api(`/api/tournament/${T}`, DANA);
  const { ctx, pg } = await page(DANA); await pg.goto(`${base}/#/t/${T}?cm=${ORG}`);
  const F = pg.locator(".tn-rgroups .eg"); await F.first().waitFor();
  ok((await F.count()) === 2 && (await pg.locator(".tn-manage .eg-body").count()) === 0, "tournament manage: the field's groups and the pairings start collapsed");
  const hd = await F.first().locator(".eg-tog").textContent();
  ok(/Group 1/.test(hd) && hd.includes(`Hole ${tv.groups[0].start.match(/\d+/)[0]}`) && /2 golfers/.test(hd) && /0\/2 checked in/.test(hd), `tournament manage: header (${hd})`);
  await F.first().locator(".eg-tog").tap(); await F.first().locator(".tn-ci").first().tap();
  ok(!!(await until(async () => /1\/2/.test(await F.first().locator(".eg-tog").textContent()))) && (await F.first().getAttribute("class")).includes("open"), "tournament manage: check-in works inside the group and the group stays open");
  await F.first().scrollIntoViewIfNeeded(); await shots(pg, "9_tournament_manage");
  // move a golfer to a group that is closed
  const B = pg.locator(".t5-pair-grid .eg"); await B.nth(0).locator(".eg-tog").tap(); const who = (await B.nth(0).locator(".t5-gname").first().innerText()); await B.nth(0).locator(".t5-golfer").first().tap();
  await B.nth(1).locator(".t5-movehere").tap();
  ok(!!(await until(async () => { const g = (await api(`/api/tournament/${T}`, DANA)).groups; return g.find((x) => x.group === "2").players.some((p) => p.name === who); })), "tournament pairings: a golfer moves to a group without opening it");
  await pg.getByRole("tab", { name: "Tee times" }).click(); const V = pg.locator(".tn-groups .eg"); await V.first().waitFor();
  ok((await V.locator(".eg-body").count()) === 0 && (await pg.locator(".tn-grp.mine").count()) === 0, "tournament groups in Course Management: collapsed, no group is the staff member's own (P15)");
  await pg.goto(`${base}/#/t/${T}`); await pg.getByRole("tab", { name: "Tee times" }).click(); await pg.locator(".tn-grp.mine .eg-tog").waitFor(); ok((await V.locator(".eg-body").count()) === 0 && /You/.test(await pg.locator(".tn-grp.mine .eg-tog").textContent()), "tournament groups from the golfer's own Tournaments: collapsed, their own group is marked");
  await V.first().locator(".eg-tog").tap(); ok((await V.first().locator(".eg-body li").count()) >= 1, "tournament groups: a tap shows the golfers");
  await shots(pg, "10_tournament_groups");
  await ctx.close();
}
ok(errs.length === 0, `no page errors (${errs.slice(0, 3).join(" | ")})`);
await browser.close(); server.close(); await mf.dispose();
console.log(`\nP14 golfers and groups (running app): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
