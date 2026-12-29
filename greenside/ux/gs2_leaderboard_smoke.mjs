// GS2 — REAL populated competition smoke test (not injected HTML). Creates an actual 4-golfer round via the
// worker, seeds real scores over the websocket op protocol, opens the live round, switches to the Leaderboard
// tab, and verifies the rendered leaderboard is populated and visible in all three appearance modes.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), SHOTS = evidenceDir(ROOT, "ux-evidence", "gs2"), DO = (c) => ({ className: c, useSQLite: true });
mkdirSync(SHOTS, { recursive: true });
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

// Create a real 4-golfer round.
const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "GS2 Smoke", players: [{ id: "p1", name: "You", hcp: 8 }, { id: "p2", name: "Pat", hcp: 12 }, { id: "p3", name: "Dana", hcp: 4 }, { id: "p4", name: "Lee", hcp: 16 }], course, formats: { net: true, skins: true } }) }));

// Seed real scores over the websocket op protocol (9 holes, varied so standings actually differ), and VERIFY
// each op is ACCEPTED (opAck) — a silently-dropped op would mean the smoke test proved nothing.
const scoreOf = { p1: [4,4,5,4,3,4,4,5,4], p2: [5,5,4,6,5,5,4,5,6], p3: [4,3,4,3,4,3,4,4,3], p4: [6,5,6,5,7,5,6,6,5] };
let sent = 0, acked = 0;
{
  const res = await mf.dispatchFetch(`${base}/api/round/${made.code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; ws.accept();
  const ackedIds = new Set();
  ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "opAck" && d.opId) ackedIds.add(d.opId); } catch {} });
  await new Promise((r) => setTimeout(r, 60));
  let seq = 1; const ids = [];
  for (const [player, arr] of Object.entries(scoreOf)) {
    for (let h = 0; h < arr.length; h++) {
      const opId = `${made.code}:prod:seed:score:${player}:${h + 1}:seed:${seq}:${Math.random().toString(36).slice(2, 7)}`;
      ids.push(opId); sent++;
      ws.send(JSON.stringify({ type: "op", op: { opId, code: made.code, env: "prod", scorer: "seed", authId: "seed", kind: "score", player, hole: h + 1, value: arr[h], basis: 0, seq: seq++ } }));
      await new Promise((r) => setTimeout(r, 8));
    }
  }
  await new Promise((r) => setTimeout(r, 900));
  acked = ids.filter((id) => ackedIds.has(id)).length;
  try { ws.close(); } catch {}
}
ok(sent === 36 && acked === sent, `all ${sent} seeded score ops were accepted by the server (acked ${acked})`);

const browser = await blockProductionAll(await chromium.launch());
for (const mode of ["coastal", "apex", "lowpower"]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 2 });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript(([c, tok, m]) => {
    localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1");
    if (m === "coastal") localStorage.removeItem("gs:appearance"); else localStorage.setItem("gs:appearance", m);
  }, [made.code, made.adminToken, mode]);
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/r/${made.code}?nomap=1`, { waitUntil: "load", timeout: 20000 });
  await pg.waitForTimeout(1600);
  await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await pg.locator(".oc-seg [data-sec=net]").click(); // P16 B-2: the net standing is the Scorecard's Net section
  await pg.waitForTimeout(900);
  const rows = await pg.locator(".row").evaluateAll((els) => els.map((e) => ({ text: e.innerText.replace(/\s+/g, " ").trim(), op: getComputedStyle(e).opacity, vis: getComputedStyle(e).visibility, h: e.getBoundingClientRect().height })));
  const populated = rows.length >= 2 && rows.every((r) => parseFloat(r.op) >= 0.99 && r.vis !== "hidden" && r.h > 0);
  ok(populated, `live leaderboard populated + visible in ${mode} (${rows.length} rows, opacities ${rows.map((r) => r.op).join(",")})`);
  // Assert the ACTUAL computed standings, not merely that rows exist: Dana leads, order Dana>You>Pat>Lee,
  // and the net to-par the app computed for this exact seeded data (-8 / -7 / E / +6).
  const names = rows.map((r) => (r.text.match(/\b(Dana|You|Pat|Lee)\b/) || [])[1]);
  ok(JSON.stringify(names) === JSON.stringify(["Dana", "You", "Pat", "Lee"]), `standings order is Dana>You>Pat>Lee in ${mode} (got ${names.join(">")})`);
  ok(/(^|\D)-8(\D|$)/.test(rows[0].text), `leader Dana shows -8 in ${mode} (row: "${rows[0].text}")`);
  ok(/(^|\D)-7(\D|$)/.test(rows[1].text) && /\bYou\b/.test(rows[1].text), `You shows -7 in ${mode}`);
  ok(/\bE\b/.test(rows[2].text), `Pat shows E (level) in ${mode}`);
  ok(/\+6\b/.test(rows[3].text), `Lee shows +6 in ${mode}`);
  await pg.screenshot({ path: join(SHOTS, `live_leaderboard_${mode}.png`) }).catch(() => {});
  await ctx.close();
}
console.log(`GS2 live leaderboard smoke: ${PASS} passed, ${FAIL} failed`);
await browser.close(); server.close(); await mf.dispose();
if (FAIL) process.exit(1);
