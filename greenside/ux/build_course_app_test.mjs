// Build Course in the RUNNING app (built SPA + real worker in miniflare, recorded OpenStreetMap ground, no outside network), at a desktop, a tablet and a phone.
// The course is one OpenStreetMap has greens, tees, fairways and sand for but not one hole: nobody has said which green is the 5th. It has a scorecard.
//   0. from Overview, "Build Course" first starts its scorecard from the one already read for it (to be compared, not published), then the map
//   1. one tap places all 18 holes by the scorecard's distances; each is where that hole really is, and nothing golfers see has changed
//   2. a hole there is doubt about is marked, says why it was put there, and cannot be published until a person has looked (asked of the server as well)
//   3. "Looks right" goes to the next one by itself; a hole moved by hand is that person's, and building again never moves it
//   4. one hole can be built again alone, and one Undo takes a whole build back
//   5. published after one question that names what GS2 placed; the map says which holes were built
// Run: npx vite build && (worker bundle) && node ux/build_course_app_test.mjs   (W=1280|768|390 runs one size)
import { boot, until, tileServer, ROOT } from "./p12f_boot.mjs";
import { GROUND, CARD, truth, yards, nominatim, overpass } from "./course_builder_ground.mjs";
import { evidenceDir } from "./evidence_dir.mjs"; import { blockProduction } from "./p12_netguard.mjs"; import { freePort } from "./free_port.mjs";
import { mkdirSync, readFileSync, readdirSync } from "node:fs"; import { join } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; if (process.env.V) console.log("  ok:", m); } else { FAIL++; console.log("  FAIL:", m); } };
const SHOTS = evidenceDir(ROOT, "p17", "build"), SHOT = process.env.SHOTS !== "0"; if (SHOT) mkdirSync(SHOTS, { recursive: true });
const A = "/api/admin/courses/", flat = (s) => String(s || "").replace(/\s+/g, " ").trim(), m = (a, b) => yards([a, b]) / 1.0936133;
const SIZES = { 320: [320, 640], 1280: [1280, 800], 768: [768, 1024], 390: [390, 844] };

// the file of scorecards read by software for this state, as the app was built with it: this course's is put in its place
const dir = join(ROOT, "dist/assets"), OWN = `w${GROUND.outline.elements.find((e) => e.tags?.leisure === "golf_course").id}`, READ = readdirSync(dir).filter((f) => /^wi-.*\.js$/.test(f)).filter((f) => /read by software/.test(readFileSync(join(dir, f), "utf8")));
const list = (f) => CARD.map(f).join(" "), CARDFILE = [{ id: OWN, name: "Quarry Ridge Golf Course", by: "reader", url: "https://example.com/card.pdf", layouts: [{ name: "", lines: [{ label: "Par", kind: "par", values: list((h) => h.par) }, { label: "Blue", kind: "yards" }, { label: "Handicap", kind: "handicap", values: list((h) => h.si) }], tees: [{ name: "Blue", yards: list((h) => yards(truth("outline", h.num))) }] }], ask: [{ hole: 4, tee: "Blue", what: "yards", read: "369" }] }];
/** The elevation service: ground that falls a metre every 0.001 of latitude to the north. */
const heights = async (u, req) => { if (u.hostname !== "elevation.nationalmap.gov") return null; const g = JSON.parse(new URLSearchParams(await req.clone().text()).get("geometry")); return { samples: g.points.map((p, i) => ({ locationId: i, value: String(300 - (p[1] - GROUND.outline.lat) * 1000), resolution: 1 })) }; };

async function run(tag) {
  const [W, H] = SIZES[tag], B = await boot(await freePort(), { nominatim, overpass, other: heights }), TS = await tileServer(await freePort()), browser = await chromium.launch(); const { base, adm } = B;
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: W < 1000, isMobile: W < 1000, colorScheme: tag === "768" || tag === "320" ? "dark" : "light" });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com|overpass|nominatim|basemaps/, (r) => r.abort());
  await ctx.route(/server\.arcgisonline\.com.*tile\/(\d+)\/(\d+)\/(\d+)/, async (r) => { const q = /tile\/(\d+)\/(\d+)\/(\d+)/.exec(r.request().url()), t = await fetch(`${TS.url}/sat/${q[1]}/${q[2]}/${q[3]}`).catch(() => null); return t ? r.fulfill({ status: 200, contentType: "image/png", body: Buffer.from(await t.arrayBuffer()) }).catch(() => {}) : r.abort(); });
  for (const f of READ) await ctx.route(`**/assets/${f}`, (r) => r.fulfill({ contentType: "text/javascript", body: `export default ${JSON.stringify(CARDFILE)};` }));
  await blockProduction(ctx); const pg = await ctx.newPage(); pg.setDefaultTimeout(12000); pg.on("pageerror", (e) => { FAIL++; console.log(`  PAGEERR ${tag}`, String(e).slice(0, 200)); });
  const id = (t) => pg.locator(`[data-testid="${t}"]`), btn = (n) => pg.getByRole("button", { name: n }), shot = async (n) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, `${n}_${tag}.jpg`), type: "jpeg", quality: 82 }); };
  const answer = async () => { const d = pg.locator('[data-testid="m9-ask-confirm"]').last(); if (await d.waitFor({ timeout: 2500 }).then(() => true, () => false)) { const t = flat(await d.innerText()); await shot("question"); await d.locator("button.primary, button.dangerbtn").click(); return t; } return ""; };
  const inside = async (where) => { const o = await pg.evaluate(() => { const c = document.querySelector(".mw-canvas").getBoundingClientRect(); return [...document.querySelectorAll(".mw-fill, .mw-fill button, .mw-fill span")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < c.left - 1 || r.right > c.right + 1 || r.right > innerWidth + 1 || (e.tagName === "BUTTON" && (r.height < 43.5 || e.scrollWidth > e.clientWidth + 1))); }).map((e) => `${e.tagName}.${e.className} ${flat2(e)}`); function flat2(e) { const r = e.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; } }); ok(!o.length, `${tag}: ${where}: the panel and its buttons are whole and big enough (${o})`); };
  let course = "";
  await pg.goto(`${base}/#/admin`, { waitUntil: "load" }); await pg.locator(".admin-pw").fill("K"); await btn("Log in").click(); await id("cda-find").waitFor({ timeout: 10000 });
  { await pg.getByLabel("Find a course in GS2 or on OpenStreetMap").fill("quarry ridge"); await btn("Search").last().click(); const q = pg.locator(".cda-row[data-osm]", { hasText: "Quarry Ridge" }); await q.waitFor({ timeout: 9000 }); await q.getByText("Only the outline on the map").waitFor({ timeout: 9000 }); await q.click(); await id("cws-overview").waitFor({ timeout: 9000 }); course = /course\/(c_[^/]+)/.exec(await pg.evaluate(() => location.hash))[1]; }
  // ---- 0. the scorecard first
  const todo = id("cws-todo"); ok(READ.length === 1 && (await todo.filter({ hasText: "Build Course" }).waitFor({ timeout: 9000 }).then(() => true, () => false)), `${tag}: Overview offers Build Course (${flat(await todo.innerText())})`); await shot("overview"); await todo.click(); await id("scorecard-editor").waitFor({ timeout: 9000 });
  const q0 = await until(async () => { const q = await adm(`${A}qa?id=${course}`); return q.cardDraft ? q : null; }, 6000); ok(q0?.cardDraft?.holes?.length === 18 && q0.cardDraft.from === "https://example.com/card.pdf" && !(q0.cardFull?.holes || []).length, `${tag}: the scorecard read for it is started, not stored as its scorecard`); await shot("card_started");
  const card = CARD.map((h) => ({ ...h, yards: yards(truth("outline", h.num)) })), sv = await adm(`${A}correct`, { id: course, baseVersion: (await adm(`${A}qa?id=${course}`)).version, holes: [], replace: { holes: card, tees: [{ name: "Blue", holes: card }], defaultTee: "Blue" }, opId: `bc${tag}` }); ok(sv.ok, `${tag}: (compared and saved: ${sv.error || "saved"})`);
  await pg.evaluate((c) => { location.hash = `#/admin/course/${c}/map`; }, course); await pg.locator('.mw-canvas[data-img="ok"]').waitFor({ timeout: 15000 }); const same = await id("mw-auto").getAttribute("aria-label"); ok(same === "Build Course" && (W < 375 || flat(await id("mw-auto").innerText()).startsWith("Build")), `${tag}: the Map tab has the same button (${same})`); await shot("before"); await pg.getByRole("tab", { name: "Overview" }).click();
  const draft = (f) => until(async () => { const v = await adm(`${A}mapview?id=${course}`); return v.draft && f(v.draft.holes) ? v.draft.holes : null; }, 12000);

  // ---- 1. one tap
  await pg.locator('.cws-steps li[data-step="card"][data-state="done"]').waitFor({ timeout: 9000 }); await todo.filter({ hasText: "Build Course" }).click();  await id("mw-fill").waitFor({ timeout: 30000 }); const said = flat(await id("mw-fill").innerText()); await inside("what was done"); await shot("built");
  let d = (await draft((h) => h.length === 18)) || []; const off = (h) => { const t = truth("outline", h.ref); return { g: m(h.greenC, t.at(-1)), t: m(h.tee, t[0]) }; }, right = d.filter((h) => off(h).g < 30), sure = d.filter((h) => h.prop?.sure), ask = d.filter((h) => h.prop && !h.prop.sure).map((h) => h.ref);
  ok(d.length === 18 && d.every((h) => h.prop && h.built), `${tag}: all 18 holes are proposed (${said})`); ok(right.length >= 16, `${tag}: ${right.length} of 18 are on their own green`); ok(sure.every((h) => off(h).g < 30), `${tag}: every one of the ${sure.length} it is sure of is right`);
  ok(d.filter((h) => h.green).length === 18 && d.reduce((s, h) => s + h.hazards.length, 0) >= 30 && d.filter((h) => h.fairways.length).length >= 12, `${tag}: with their greens, sand and fairways (${d.reduce((s, h) => s + h.hazards.length, 0)} hazards)`);
  ok(d.every((h) => h.prop.why.some((w) => /yards/.test(w))), `${tag}: each says why (${d[0]?.prop.why.join(". ")})`); ok(!(await adm(`${A}mapview?id=${course}`)).saved, `${tag}: nothing is published`);

  // ---- 2. a hole there is doubt about waits for a person
  const v0 = await adm(`${A}mapview?id=${course}`), r0 = await adm(`${A}mappublish`, { id: course, layout: "", baseVersion: v0.saved?.version ?? 0, create: !v0.saved, confirm: true });
  ok(!r0.ok && (ask.length ? r0.error === "proposals-open" && String(r0.holes) === String(ask) : r0.error), `${tag}: the server does not publish holes nobody has looked at (${r0.error} ${r0.holes || ""})`);
  if (ask.length) {
    ok((await pg.locator(".mw-hbtn.ask").count()) === ask.length, `${tag}: ${ask.length} holes are marked to check (${ask})`); await btn(/^Check \d+ holes?$/).click(); await id("mw-prop").waitFor(); await pg.waitForTimeout(400); await inside("one hole to check"); const cut = await pg.evaluate(() => { const c = document.querySelector(".mw-canvas").getBoundingClientRect(); return [...document.querySelectorAll(".mw-canvas .mw-handle")].filter((e) => { const r = e.getBoundingClientRect(); return r.left < c.left || r.right > c.right || r.top < c.top || r.bottom > c.bottom; }).length; }); ok(cut === 0, `${tag}: the whole hole is on the map, tee to green, when it is opened (${cut} of its points are cut off)`); await shot("check");
    ok(flat(await id("mw-prop").innerText()).startsWith(`Is this hole ${ask[0]}?`), `${tag}: the first one opens (${flat(await id("mw-prop").innerText())})`);
    // ---- 3. one after another
    for (let i = 0; i < 18 && (await btn("Looks right").count()); i++) { const now = flat(await id("mw-prop").locator("b").innerText()); await btn("Looks right").click(); await until(async () => !(await id("mw-prop").count()) || flat(await id("mw-prop").locator("b").innerText().catch(() => "")) !== now, 4000); }
    d = await draft((h) => h.every((x) => !x.prop || x.prop.sure)); ok(!!d && !(await pg.locator(".mw-hbtn.ask").count()), `${tag}: every doubtful hole was looked at, one after the other`);
  }
  // a hole moved by hand is that person's
  await pg.locator(".mw-hbtn", { hasText: /^3$/ }).click(); await pg.waitForTimeout(500); await btn("North up").isEnabled().then((e) => e && btn("North up").click()); await pg.locator(".mw-tool.mw-t-tee").click(); const box = await pg.locator(".mw-canvas").boundingBox(), t0 = JSON.stringify((await draft(() => true)).find((h) => h.ref === 3).tee); await pg.mouse.click(box.x + box.width / 2 - 30, box.y + box.height * 0.62); d = await draft((h) => { const x = h.find((q) => q.ref === 3); return !x.prop && JSON.stringify(x.tee) !== t0; }); const three = d?.find((h) => h.ref === 3); ok(!!three, `${tag}: a hole a person moved is no longer a proposal`);
  await btn("All").click(); await id("mw-auto").click(); await id("mw-fill").waitFor({ timeout: 30000 }); await pg.waitForTimeout(1500); d = await draft((h) => h.length === 18); ok(JSON.stringify(d.find((h) => h.ref === 3).tee) === JSON.stringify(three?.tee) && d.length === 18, `${tag}: building again leaves it where it was put (${flat(await id("mw-fill").innerText())})`); await id("mw-fill").getByLabel("Close").click();

  // ---- 4. one hole alone, and undo
  await pg.locator(".mw-hbtn", { hasText: /^3$/ }).click(); await id("mw-rebuild").click(); d = await draft((h) => h.find((x) => x.ref === 3)?.prop); const again = d?.find((h) => h.ref === 3); ok(!!again && off(again).g < 30 && off(again).t < 45, `${tag}: hole 3 built again alone is back on its own tee and green (${again ? Object.values(off(again)).map(Math.round) : "nothing"} m)`); await pg.waitForTimeout(500); await shot("one_hole");
  if (await id("mw-heights").count()) { await id("mw-heights").click(); const t = flat(await id("mw-heights-out").innerText({ timeout: 6000 }).catch(() => "nothing")), l = again.line, ft = Math.round((l[0][0] - l.at(-1)[0]) * 1000 * 3.28084); ok(t.includes(`${Math.abs(ft)} ft ${ft > 0 ? "up" : "down"}`), `${tag}: the heights of the hole, on request (${t}; expected ${ft})`); await id("mw-heights-out").scrollIntoViewIfNeeded(); await shot("heights"); await pg.locator(".mw-canvas").scrollIntoViewIfNeeded(); } else ok(false, `${tag}: heights can be asked for`);
  await btn("Undo").first().click(); d = await draft((h) => !h.find((x) => x.ref === 3)?.prop); ok(!!d && JSON.stringify(d.find((h) => h.ref === 3).tee) === JSON.stringify(three.tee), `${tag}: Undo brings the hand-placed one back`);
  await id("mw-rebuild").click(); await draft((h) => h.find((x) => x.ref === 3)?.prop); if (await btn("Looks right").count()) await btn("Looks right").click();

  // ---- 5. published
  await btn("All").click().catch(() => {}); await btn(/^Publish$/).click(); const q = await answer(); ok(/GS2 placed holes? /.test(q) || d.every((h) => !h.prop), `${tag}: one question names what GS2 placed (${q.slice(0, 160)})`); await until(async () => (await adm(`${A}mapview?id=${course}`)).saved, 9000); const end = await adm(`${A}mapview?id=${course}`), hs = end.saved?.map?.holes || [];
  ok(hs.length === 18 && hs.every((h) => !h.prop) && hs.filter((h) => h.built).length === 18, `${tag}: published with 18 holes, and the map remembers which ones GS2 built`); await shot("published");
  await browser.close();
}
for (const t of process.env.W ? [process.env.W] : ["1280", "768", "390", "320"]) await run(t).catch((e) => { FAIL++; console.log(`  FAIL: ${t}: stopped: ${String(e.stack || e).slice(0, 700)}`); });
console.log(`\nBuild Course: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
