// OWNER FINDING 2027-01-01: a course whose holes are all drawn in Course Data Admin had no hole map in Everyday Golf. RUNNING app, the reported
// course's own catalog record (two pairs of yardages exchanged by the provider, no word on where its coordinate came from) and OpenStreetMap geometry.
//   A. a golfer opens the round: holes 1, 4 and 18 have their map and distances; hole 2 alone says it is being checked
//   B. the administrator's workspace says what golfers see; an open draft changes nothing for the golfer
// Run: npx vite build && (worker bundle) && node ux/hole_apart_app_test.mjs   (SHOTS=0: no pictures; WIDTHS=390,320)
import { readFileSync, mkdirSync } from "node:fs"; import { join } from "node:path";
import { startApp, chromium } from "./gap4_harness.mjs"; import { freePort } from "./free_port.mjs"; import { evidenceDir } from "./evidence_dir.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; if (process.env.V) console.log("  ok:", m); } else { FAIL++; console.log("  FAIL:", m); } };
const J = (p) => JSON.parse(readFileSync(join(process.cwd(), p), "utf8")), REC = J("worker/fixtures/par9/catalog/c_2c27eec4.json"), OSM = J("worker/fixtures/osm/wanaki.json");
const SHOTS = evidenceDir(process.cwd(), "p18", "holes"); const shot = async (pg, n) => { if (process.env.SHOTS === "0") return; mkdirSync(SHOTS, { recursive: true }); await pg.screenshot({ path: join(SHOTS, n + ".png") }); };
const app = await startApp(await freePort(), { bindings: { ADMIN_KEY: "K" }, outbound: async (req) => (/overpass/.test(new URL(req.url).hostname) ? new Response(JSON.stringify({ elements: OSM.elements }), { headers: { "content-type": "application/json" } }) : new Response("x", { status: 599 })) });
const gold = REC.tees.find((t) => t.name === "Gold").holes, rec = await app.catalog("upsert", { name: REC.name, where: "Menomonee Falls, WI", holes: gold, tees: REC.tees, defaultTee: "Gold", source: "provider", coordSrc: "geocode", lat: REC.lat, lng: REC.lng });
const browser = await chromium.launch(), widths = (process.env.WIDTHS || "390,320").split(",").map(Number);
const wide = (pg) => pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const play = async (w) => {
  const r = await app.api("/api/round", null, { courseName: REC.name, courseId: rec.id, lat: REC.lat, lng: REC.lng, teeName: "Gold", course: gold, name: "Saturday", players: [{ id: "p1", name: "Sam", hcp: 10 }], formats: { net: true } });
  const ctx = await app.newCtx(browser, w, 844, { storage: { [`gs:me:${r.code}`]: "p1", [`gs:claimed:${r.code}`]: "1" } }), pg = await ctx.newPage(); pg.on("pageerror", (e) => ok(false, "page error " + String(e).slice(0, 160)));
  await pg.goto(`${app.base}/#/r/${r.code}`, { waitUntil: "load" }); const b = pg.locator("nav.tabs button, .oc-nav button").filter({ hasText: /^(Play|Hole)$/ }); await b.first().waitFor(); await b.first().click(); return { pg, ctx };
};
const num = async (pg) => Number((await pg.locator(".gm-hn b, .hnum").first().innerText()).replace(/\D+/g, ""));
const to = async (pg, n) => { for (let i = 0; i < 20 && (await num(pg)) !== n; i++) { await pg.getByRole("button", { name: (await num(pg)) < n ? /next hole/i : /previous hole/i }).first().click(); await pg.waitForTimeout(120); } };
const text = async (pg) => (await pg.locator("body").innerText()).replace(/\s+/g, " ");
try {
  for (const w of widths) { const { pg, ctx } = await play(w);
    await pg.locator(".glmap-top").waitFor({ timeout: 15000 }).catch(() => ok(false, `${w}: the golfer has no hole map`));
    for (const n of [1, 4, 18]) { await to(pg, n); ok(await pg.locator(".glmap-canvas").isVisible() && !/No hole map|being checked/i.test(await text(pg)), `${w}: hole ${n} has its map`); if (n === 1) { await pg.waitForFunction(() => !document.querySelector(".glmap-framing"), null, { timeout: 20000 }).catch(() => {}); await shot(pg, `hole1_${w}`); } }
    await to(pg, 2); await pg.waitForTimeout(200); const t = await text(pg); ok(/being checked/i.test(t) && !/No hole map for this course/i.test(t), `${w}: hole 2 alone says that it is being checked`); ok((await wide(pg)) <= 0, `${w}: nothing runs off the side`); await shot(pg, `hole2_${w}`); await ctx.close(); }
  // B
  const before = await app.api(`/api/holemap?cid=${rec.id}&lat=${REC.lat}&lng=${REC.lng}&holes=18&course=${encodeURIComponent(REC.name)}&hv=1`);
  const g = await app.catalog(`getmap?key=${encodeURIComponent("cid:" + rec.id)}`), sv = await app.catalog("mapdraft", { coordkey: "cid:" + rec.id, op: "save", baseVersion: g.version, by: "admin", holes: g.map.holes.map((h) => ({ ...h, ...(h.ref === 4 ? { tee: [h.tee[0] + 0.0009, h.tee[1]] } : {}) })) }); ok(sv.ok === true, "an administrator has a draft open");
  for (const w of [...widths, 1280]) { const ctx = await app.newCtx(browser, w, 844), pg = await ctx.newPage(); pg.on("pageerror", (e) => ok(false, "page error " + String(e).slice(0, 160)));
    await pg.goto(`${app.base}/#/admin/course/${rec.id}/map`, { waitUntil: "load" }); await pg.locator(".admin-pw").fill("K"); await pg.getByRole("button", { name: "Log in" }).click();
    if (!(await pg.locator('[data-testid="map-workspace"]').waitFor({ timeout: 6000 }).then(() => 1, () => 0))) { await pg.getByRole("tab", { name: "Map" }).click(); }
    const chip = pg.locator('[data-testid="mw-golfers"]'); await chip.waitFor({ timeout: 9000 }); ok((await chip.innerText()) === "Golfers see it, except hole 2", `${w}: the workspace says what golfers see (${await chip.innerText()})`); ok((await wide(pg)) <= 0, `${w}: the workspace fits`); await shot(pg, `workspace_${w}`); await ctx.close(); }
  const after = await app.api(`/api/holemap?cid=${rec.id}&lat=${REC.lat}&lng=${REC.lng}&holes=18&course=${encodeURIComponent(REC.name)}&hv=1`); ok(after.available && after.guidance !== "withheld" && JSON.stringify(after.holes) === JSON.stringify(before.holes), "the golfer's map is the same with the draft open");
  const { pg, ctx } = await play(390); await pg.locator(".glmap-top").waitFor({ timeout: 15000 }); ok(true, "and the round still opens with its map"); await ctx.close();
} catch (e) { ok(false, "stopped: " + (e.stack || e).toString().slice(0, 400)); }
await browser.close(); await app.stop(); console.log(`\nholes judged one by one, running app: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
