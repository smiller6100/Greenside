// Package B B-2 / item C — DESKTOP two-column layout + keyboard map. Proves (1) at desktop width the hole
// map and the scoring cards sit SIDE BY SIDE (two columns), not stacked; (2) the keyboard hint is shown; and
// (3) the keyboard map drives the SAME durable score path as the on-screen ScorePad: digits enter a score
// (incl. two-digit), + / - adjust, Backspace clears, [ / ] change holes — and keys are ignored while a field
// is focused. Runs on the deterministic diagram entry layer (`nomap`), the same controls as the satellite view.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), DO = (c) => ({ className: c, useSQLite: true });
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
const made = await J(await mf.dispatchFetch(base + "/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Keyboard", players: [{ id: "p1", name: "You", hcp: 10 }], course, formats: { net: true } }) }));
const code = made.code, adminToken = made.adminToken;
const browser = await blockProductionAll(await chromium.launch());
const curHole = async (pg) => { const t = await pg.locator(".hnum").first().innerText().catch(() => ""); const m = /Hole\s+(\d+)/.exec(t || ""); return m ? Number(m[1]) : NaN; };
const selfVal = async (pg) => { const t = await pg.locator(".pcard.self .scorepad .sp-val").first().innerText().catch(() => ""); return t.trim(); };
const selfHas = async (pg) => await pg.locator(".pcard.self .scorepad").first().evaluate((el) => !el.querySelector(".sp-num")?.classList.contains("sp-ghost")).catch(() => false);

async function open(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|openstreetmap|overpass|tile\./, (r) => r.abort());
  await ctx.addInitScript(([c, tok]) => { localStorage.setItem(`gs:me:${c}`, "p1"); localStorage.setItem(`gs:creator:${c}`, "1"); localStorage.setItem(`gs:admin:${c}`, tok); localStorage.setItem(`gs:claimed:${c}`, "1"); }, [code, adminToken]);
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/r/${code}?nomap=1`, { waitUntil: "load", timeout: 20000 });
  await pg.waitForTimeout(1500);
  await pg.locator("nav.tabs button", { hasText: "Hole" }).click().catch(() => {});
  await pg.waitForTimeout(800);
  await pg.locator(".pcard.self .scorepad").first().waitFor({ timeout: 6000 }).catch(() => {});
  return { ctx, pg };
}

// ---------- DESKTOP: two-column + keyboard ----------
const { ctx: dctx, pg } = await open(1280);

// (1) Two-column layout: map column and the scoring card are side by side (same row, map to the left).
const mapBox = await pg.locator(".hole-map-col").first().boundingBox().catch(() => null);
const cardBox = await pg.locator(".pcard.self").first().boundingBox().catch(() => null);
ok(!!mapBox && !!cardBox, "C: both the map column and the scoring card are present on desktop");
if (mapBox && cardBox) {
  // PREM-GOLFER — this round has NO hole map (?nomap=1). The assertion used to require two columns here, which left
  // the left half of a desktop screen holding one line of text beside the cards: the defect. With nothing to draw,
  // scoring is one centred column and the notice sits above it. (Two columns with a map present are covered by
  // ux/prem_golfer_app_test.mjs and ux/hole_parity_test.mjs.)
  const mid = 1280 / 2, cardMid = cardBox.x + cardBox.width / 2;
  ok(Math.abs(cardMid - mid) <= 140 && cardBox.width >= 360 && cardBox.width <= 560, `C: with no map, desktop scoring is one centred column (card centre ${Math.round(cardMid)}, width ${Math.round(cardBox.width)})`);
  ok(mapBox.y + mapBox.height <= cardBox.y + 1 && Math.abs(mapBox.x - cardBox.x) <= 2, `C: the no-map notice sits above the scoring card, same column (notice bottom ${Math.round(mapBox.y + mapBox.height)}, card top ${Math.round(cardBox.y)})`);
}

// (2) Keyboard hint visible on desktop.
const hintVisible = await pg.locator(".kbd-hint").first().isVisible().catch(() => false);
ok(hintVisible, "C: the keyboard map hint is shown on desktop");

// (3) Keyboard map drives scoring. Click a neutral spot so no button is focused; keys bubble to window.
await pg.locator(".hnum").first().click().catch(() => {});
await pg.keyboard.press("Digit5"); await pg.waitForTimeout(500);
ok((await selfVal(pg)) === "5", `C: pressing 5 enters a score of 5 (got ${await selfVal(pg)})`);
await pg.keyboard.press("Equal"); await pg.waitForTimeout(400);    // '+' adjust up
ok((await selfVal(pg)) === "6", `C: '+' adjusts the score up to 6 (got ${await selfVal(pg)})`);
await pg.keyboard.press("Minus"); await pg.waitForTimeout(400);    // '-' adjust down
ok((await selfVal(pg)) === "5", `C: '-' adjusts the score down to 5 (got ${await selfVal(pg)})`);
// two-digit entry: 1 then 0 within the window → 10
await pg.keyboard.press("Digit1"); await pg.keyboard.press("Digit0"); await pg.waitForTimeout(500);
ok((await selfVal(pg)) === "10", `C: '1' then '0' enters a two-digit score of 10 (got ${await selfVal(pg)})`);
// clear
await pg.keyboard.press("Backspace"); await pg.waitForTimeout(400);
ok((await selfHas(pg)) === false, "C: Backspace clears the score (cell returns to empty)");
// hole navigation
const h0 = await curHole(pg);
await pg.keyboard.press("BracketRight"); await pg.waitForTimeout(300);
const h1 = await curHole(pg);
await pg.keyboard.press("BracketLeft"); await pg.waitForTimeout(300);
const h2 = await curHole(pg);
ok(h1 === h0 + 1 && h2 === h0, `C: '[' and ']' change holes (${h0} → ${h1} → ${h2})`);

// (4) Keys are ignored while a form field is focused (no accidental scoring while typing).
await pg.keyboard.press("Digit7"); await pg.waitForTimeout(400);   // set a known score first
const before = await selfVal(pg);
await pg.evaluate(() => { const i = document.createElement("input"); i.id = "__kbtest"; document.body.appendChild(i); i.focus(); });
await pg.keyboard.press("Digit3"); await pg.waitForTimeout(300);
const after = await selfVal(pg);
const typed = await pg.evaluate(() => { const v = document.getElementById("__kbtest")?.value || ""; document.getElementById("__kbtest")?.remove(); return v; });
ok(after === before && typed === "3", `C: scoring keys are ignored while a text field is focused (score stayed ${before}; field received '${typed}')`);

// (5) Correction 2 — rapid score entry followed IMMEDIATELY by hole navigation must land the score on the
// hole it was typed for, never bleed onto the hole navigated to.
const scoreAt = async (hole) => { // navigate to a hole then read my score
  for (let i = 0; i < 24; i++) { const c = await curHole(pg); if (c === hole) break; await pg.keyboard.press(c < hole ? "BracketRight" : "BracketLeft"); await pg.waitForTimeout(120); }
  await pg.waitForTimeout(150); return { val: await selfVal(pg), has: await selfHas(pg) };
};
// go to hole 3, make sure it's empty, type 6 then immediately jump to hole 4 before the commit window elapses
await scoreAt(3);
await pg.keyboard.press("Backspace"); await pg.waitForTimeout(300);
await pg.keyboard.press("Digit6"); await pg.keyboard.press("BracketRight"); // nav immediately after the digit
await pg.waitForTimeout(800);
const h4 = await scoreAt(4); const h3 = await scoreAt(3);
ok(h3.val === "6" && !h4.has, `C: a score typed then immediately followed by hole-nav lands on its OWN hole (hole3=${h3.val}, hole4 empty=${!h4.has})`);

// (6) Correction 2 — activation keys (Enter) reach a focused control instead of being hijacked.
await pg.locator(".oc-nav button", { hasText: "Scorecard" }).focus().catch(() => {});
await pg.keyboard.press("Enter"); await pg.waitForTimeout(500);
const onFullCard = await pg.evaluate(() => /^Scorecard$/i.test(document.querySelector(".oc-nav [aria-current=page]")?.textContent || ""));
ok(onFullCard, "C: Enter activates a focused control (Full Card tab) rather than being captured by the keyboard map");
await pg.locator(".oc-nav button", { hasText: "Hole" }).click().catch(() => {}); await pg.waitForTimeout(500);

// (7) Correction 2 — keys do nothing on the Scorecard (not the scoring Hole view).
const h1score = await scoreAt(1);
if (!h1score.has) { await pg.locator(".hnum").first().click().catch(() => {}); await pg.keyboard.press("Digit5"); await pg.waitForTimeout(400); }
const known = (await scoreAt(1)).val;
await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click().catch(() => {}); await pg.waitForTimeout(500);
await pg.keyboard.press("Digit9"); await pg.waitForTimeout(400);   // should be ignored on the board tab
await pg.locator("nav.tabs button", { hasText: "Hole" }).click().catch(() => {}); await pg.waitForTimeout(600);
const afterBoard = (await scoreAt(1)).val;
ok(afterBoard === known, `C: scoring keys are ignored on the Scorecard (hole1 stayed ${known}, got ${afterBoard})`);

await dctx.close();

// ---------- MOBILE: single column + no desktop key hint ----------
const { ctx: mctx, pg: mpg } = await open(390);
const mMap = await mpg.locator(".hole-map-col").first().boundingBox().catch(() => null);
const mCard = await mpg.locator(".pcard.self").first().boundingBox().catch(() => null);
ok(!!mMap && !!mCard && mCard.y > mMap.y + 40, "C: mobile keeps a single column (map leads, scoring below)");
const mHint = await mpg.locator(".kbd-hint").first().isVisible().catch(() => false);
ok(!mHint, "C: the keyboard hint is hidden on mobile (touch)");
await mctx.close();

await browser.close();
console.log(`Package B B-2 / C desktop two-column + keyboard map: ${PASS} passed, ${FAIL} failed`);
await new Promise((r) => server.close(r)); await mf.dispose();
process.exit(FAIL ? 1 : 0);
