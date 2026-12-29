// Package B B-2 — group (multi-player) + team ScorePad evidence on the deterministic diagram entry layer
// (forced with the `nomap` flag — the SAME scoring controls as the satellite view, without replacing it).
// Captures the multi-golfer personal entry and a scramble team-ball entry at 390 and tablet widths.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
const SHOTS = evidenceDir(ROOT, "ux", "shots");
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); if (u.pathname.startsWith("/api")) { const c = []; for await (const x of req) c.push(x); const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : Buffer.concat(c) }); res.statusCode = r.status; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") res.setHeader(k, v); }); res.end(Buffer.from(await r.arrayBuffer())); return; } let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => { wss.handleUpgrade(req, socket, head, async (client) => { const early = []; let mws = null; const onC = (d) => { const s = typeof d === "string" ? d : d.toString(); if (mws) { try { mws.send(s); } catch {} } else early.push(s); }; client.on("message", onC); try { const r = await mf.dispatchFetch(`http://127.0.0.1:${PORT}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade", "cf-connecting-ip": "203.0.113.9" } }); mws = r.webSocket; if (!mws) { client.close(); return; } mws.accept(); mws.addEventListener("message", (e) => { try { client.send(e.data); } catch {} }); for (const s of early.splice(0)) { try { mws.send(s); } catch {} } client.on("close", () => { try { mws.close(); } catch {} }); } catch { try { client.close(); } catch {} } }); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return {}; } };
const course = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));

// the live card is the shared Scorecard since e2c0177: a golfer's own cells are its buttons
const CELL = ".scard-nine tbody .scard-tap";
const browser = await blockProductionAll(await chromium.launch());
async function openRound(code, adminToken, width, outing) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript(([c, tok]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); }, [code, adminToken]);
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/r/${code}?nomap=1`, { waitUntil: "load", timeout: 20000 });
  await pg.waitForTimeout(1600);
  await pg.locator("nav.tabs button", { hasText: "Hole" }).click().catch(() => {});   // scoring lives on the Scorecard tab
  await pg.waitForTimeout(800);
  await pg.locator(".scorepad").first().waitFor({ timeout: 6000 }).catch(() => {});
  return { ctx, pg };
}

// --- Group entry: 3 golfers, each with a ScorePad on the diagram entry layer.
{
  const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Group", players: [{ id: "p1", name: "You", hcp: 8 }, { id: "p2", name: "Pat", hcp: 12 }, { id: "p3", name: "Sam", hcp: 4 }], course, formats: { net: true } }) }));
  const { ctx, pg } = await openRound(made.code, made.adminToken, 390);
  const n = await pg.locator(".scorepad").count();
  ok(n >= 3, `B2-group: a ScorePad renders for every golfer in the group (${n} pads)`);
  // Score the first golfer (keep own score primary / top) and leave others empty to show mixed states.
  await pg.locator(".scorepad").first().locator(".sp-num").click().catch(() => {});
  await pg.waitForTimeout(500);
  await pg.screenshot({ path: join(SHOTS, "b2_group_390.png") });
  await ctx.close();
  // Tablet width.
  const t = await openRound(made.code, made.adminToken, 834);
  await t.pg.waitForTimeout(400);
  await t.pg.screenshot({ path: join(SHOTS, "b2_group_tablet.png") });
  await t.ctx.close();
}

// --- Team-ball (scramble) entry: one ScorePad for the team ball.
{
  const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Scramble", outing: true, customCard: { reason: "test scorecard" }, teamMode: "scramble", players: [{ id: "p1", name: "You", hcp: 8, group: "1" }, { id: "p2", name: "Pat", hcp: 12, group: "1" }], course, formats: { net: true } }) }));
  const { ctx, pg } = await openRound(made.code, made.adminToken, 390, true);
  const txt = await pg.evaluate(() => document.body.innerText).catch(() => "");
  const hasTeam = /team score|scramble|one ball/i.test(txt);
  const pads = await pg.locator(".scorepad").count();
  ok(hasTeam && pads >= 1, `B2-team: the scramble team-ball ScorePad renders (${pads} pad, teamUI=${hasTeam})`);
  await pg.screenshot({ path: join(SHOTS, "b2_team_390.png") });
  await ctx.close();
}

// --- Editable Full-Card: tap a cell -> ScorePad popover -> set a score; verify it lands in the card.
{
  const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Card", players: [{ id: "p1", name: "You", hcp: 8 }, { id: "p2", name: "Pat", hcp: 12 }], course, formats: { net: true } }) }));
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript(([c, tok]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); }, [made.code, made.adminToken]);
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/r/${made.code}?nomap=1`, { waitUntil: "load", timeout: 20000 });
  await pg.waitForTimeout(1600);
  await pg.locator("nav.tabs button", { hasText: "Hole" }).click().catch(() => {});
  await pg.waitForTimeout(600);
  await pg.getByText("Scorecard", { exact: true }).last().click().catch(() => {});
  await pg.waitForTimeout(600);
  const cell = pg.locator(CELL).first();
  const hasCells = await cell.count();
  ok(hasCells > 0, `B2-fullcard: the full scorecard cells are editable (${hasCells} cells)`);
  await cell.click().catch(() => {});
  await pg.waitForTimeout(500);
  const popup = await pg.locator(".cellcard .scorepad").count();
  ok(popup > 0, "B2-fullcard: tapping a cell opens a ScorePad popover (shared controls, not a divergent editor)");
  await pg.screenshot({ path: join(SHOTS, "b2_fullcard_edit_390.png") });
  await pg.locator(".cellcard .sp-q", { hasText: "5" }).first().click().catch(() => {});
  await pg.waitForTimeout(500);
  await pg.getByText("Done", { exact: true }).click().catch(() => {});
  await pg.waitForTimeout(500);
  const cellText = await pg.locator(CELL).first().innerText().catch(() => "");
  ok(/5/.test(cellText), `B2-fullcard: the score set in the popover lands in the card cell (got "${cellText.trim()}")`);
  await ctx.close();
}

// --- B (revision-bound undo): a remote correction that returns the cell to the SAME value still invalidates
// undo (value + conflict guards would miss it; only the authoritative revision catches it).
async function serverCell(code, ck) { const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = res.webSocket; ws.accept(); const got = await new Promise((r) => { const to = setTimeout(() => r(null), 1200); ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "state") { clearTimeout(to); r(d.state); } } catch {} }); }); try { ws.close(); } catch {} return got?.cellMeta?.[ck]?.rev ?? 0; }
async function remoteOp(code, op) { const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = res.webSocket; ws.accept(); const done = new Promise((r) => { const to = setTimeout(() => r(null), 1200); ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.opId === op.opId && (d.type === "opAck" || d.type === "opConflict")) { clearTimeout(to); r(d); } } catch {} }); }); await new Promise((r) => setTimeout(r, 50)); ws.send(JSON.stringify({ type: "op", op })); const a = await done; try { ws.close(); } catch {} return a; }
{
  const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "UndoRev", players: [{ id: "p1", name: "You", hcp: 8 }], course, formats: { net: true } }) }));
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript(([c, tok]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); }, [made.code, made.adminToken]);
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/r/${made.code}?nomap=1`, { waitUntil: "load", timeout: 20000 });
  await pg.waitForTimeout(1600);
  await pg.locator("nav.tabs button", { hasText: "Hole" }).click().catch(() => {});
  await pg.waitForTimeout(600);
  await pg.getByText("Scorecard", { exact: true }).last().click().catch(() => {});
  await pg.waitForTimeout(500);
  await pg.locator(CELL).first().click().catch(() => {});
  await pg.waitForTimeout(400);
  await pg.locator(".cellcard .sp-q", { hasText: "5" }).first().click().catch(() => {});   // golfer sets 5 -> Undo appears, rev -> 1
  const t0 = Date.now(); // Undo also goes away by itself after 4 s: everything below has to happen before that
  await pg.waitForTimeout(700);
  const undoBefore = await pg.locator(".cellcard .sp-undo").count();
  ok(undoBefore > 0, "B: after the golfer's edit, Undo is offered");
  // A REMOTE correction returns the same cell to the SAME value (5) — bumps the authoritative revision.
  const rev = await serverCell(made.code, "score:p1:1");
  const a = await remoteOp(made.code, { opId: "rmt-" + Math.random().toString(36).slice(2), kind: "score", player: "p1", hole: 1, value: 5, scorer: "REMOTE", seq: 1, basis: rev });
  ok(a && a.applied, "B: a remote correction to the same value is applied (revision advances)");
  let undoAfter = 1, at = 0;
  do { undoAfter = await pg.locator(".cellcard .sp-undo").count(); at = Date.now() - t0; } while (undoAfter && at < 3500 && !(await pg.waitForTimeout(50)));
  ok(at < 3700, `B: and that was measured before Undo's own 4 s are up (${at} ms)`);
  ok(await pg.locator(".cellcard .scorepad").count() > 0, "B: the editor is still open");
  ok(undoAfter === 0, "B: undo is INVALIDATED by the intervening revision even though the value is unchanged (revision-bound undo)");
  await ctx.close();
}

console.log(`B2 group and team entry: ${PASS} passed, ${FAIL} failed`);
await browser.close();
await new Promise((r) => server.close(r));
await mf.dispose();
process.exit(FAIL ? 1 : 0);
