// Finding a course nobody has saved, in the RUNNING app (built SPA + real worker in miniflare; every outside service is faked, production is blocked).
// The golfer types a name; no card service has it; one tap looks on OpenStreetMap; the course opens with the par and stroke index mapped there, and a
// round starts on it. Then: the services are down (said, not "no match"), a course whose card is only partly mapped (the scan is asked for), the
// picker used by leagues and tournaments, and a planned round. The course is real captured OpenStreetMap data ((c) OpenStreetMap contributors, ODbL).
import { startApp, chromium, until, T, noHScroll } from "./gap4_harness.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
import { readFileSync } from "node:fs"; import { join } from "node:path";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; if (process.env.V) console.log("  ok:", m); } else { FAIL++; console.log("  FAIL:", m); } };
const F = JSON.parse(readFileSync("worker/fixtures/osm_glen_erin.json", "utf8")), clone = (x) => JSON.parse(JSON.stringify(x));
const SHOT = process.env.SHOTS !== "0", SHOTS = evidenceDir(process.cwd(), "p16", "search");
let cards = 200, names = "real", partial = false; const asked = [];
const outbound = (req) => {
  const u = new URL(req.url), say = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } }); asked.push(u);
  if (u.hostname === "api.golfcourseapi.com") return cards === 200 ? say({ courses: [] }) : say({}, cards);
  if (u.hostname === "nominatim.openstreetmap.org") { if (names === "down") return say({}, 503); if (u.pathname === "/lookup") return say(F.lookup); return say(/glen erin.*golf/i.test(u.searchParams.get("q")) ? F.search : []); }
  if (u.hostname === "api.openstreetmap.org") { const m = clone(F.map); if (partial) delete m.elements.find((e) => e.tags?.golf === "hole" && e.tags.ref === "7").tags.handicap; return say(m); }
  return new Response("no network in test", { status: 599 });
};
const app = await startApp(await freePort(), { outbound, bindings: { GOLF_API_KEY: "a" } }), { base, api } = app;
const ANA = await app.signup("ana_golf", "Ana Ruiz"), browser = await chromium.launch(), mapAsks = () => asked.filter((u) => /nominatim/.test(u.hostname)).length;
const settle = (pg) => pg.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
const shot = async (pg, n) => { if (SHOT) { await settle(pg); await pg.screenshot({ path: join(SHOTS, `search_${n}.png`) }); } };
const open = async (w, h, mode, hash = "#/") => { const ctx = await app.newCtx(browser, w, h, { acc: ANA, mode }), pg = await ctx.newPage(); await pg.goto(`${base}/${hash}`, { waitUntil: "load" }); return { ctx, pg }; };
/** What the golfer sees of the picker: whole buttons, big enough, readable, inside the screen. */
const fits = async (pg, tag) => { await settle(pg); const bad = await pg.evaluate(() => { const vw = document.documentElement.clientWidth, out = [], root = document.querySelector(".cpi, .cp-sheet"); if (!root) return ["no picker"];
  for (const e of root.querySelectorAll("button, input")) { const r = e.getBoundingClientRect(); if (!r.width || e.closest(".sr-only") || (e.type === "file")) continue; const n = (e.textContent || e.placeholder || e.getAttribute("aria-label") || "").trim().slice(0, 30); if (r.left < -0.5 || r.right > vw + 0.5) out.push(n + " off screen"); if (e.tagName === "BUTTON" && r.height < 43.5) out.push(`${n} ${Math.round(r.height)}px`); if (e.scrollWidth > e.clientWidth + 1 && e.tagName === "BUTTON") out.push(n + " cut off"); }
  return out; }); ok(!bad.length && await noHScroll(pg), `${tag}: every control is whole, 44 px and inside the screen (${bad.slice(0, 4).join("; ")})`); };
const box = (pg) => pg.locator('.cpi input[aria-label="Search for a course"]'), msg = (pg) => pg.locator(".cpi .cpi-msg"), look = (pg) => pg.locator(T("cp-map"));
const SIZES = [[320, 568, "coastal"], [390, 844, "coastal"], [390, 844, "apex"], [768, 1024, "coastal"], [844, 390, "apex"], [1280, 800, "coastal"]];

// ---- 1. services down: said in every size, and never kept
cards = 503;
for (const [w, h, mode] of SIZES) { const { ctx, pg } = await open(w, h, mode); await box(pg).fill("glen erin"); await msg(pg).waitFor();
  const t = await msg(pg).innerText(); ok(/isn't available right now/.test(t) && !/No match/.test(t) && await look(pg).isVisible() && await pg.locator(".cpi .cpi-scannow").isVisible(), `1: ${w} ${mode}: search is unavailable, with the map and the scan to go on with (${t.replace(/\s+/g, " ")})`);
  await fits(pg, `1: ${w} ${mode}`); await msg(pg).scrollIntoViewIfNeeded(); await shot(pg, `down_${w}_${mode}`); await ctx.close(); }
cards = 200;

// ---- 2. nobody has it: one tap on the map, and it is playable
{ const { ctx, pg } = await open(390, 844, "coastal"); await box(pg).fill("glen erin"); await msg(pg).waitFor(); ok(/No match yet/.test(await msg(pg).innerText()), "2: the services answered and do not have it: no match yet"); ok(mapAsks() === 0, "2: typing has not asked the map for anything");
  names = "down"; await look(pg).click(); ok(await until(async () => /map isn't answering/.test(await msg(pg).innerText())) && await look(pg).isEnabled(), "2: the map does not answer: said, and it can be tried again"); names = "real";
  await look(pg).click(); const hit = pg.locator(".cpi .srow", { hasText: "Glen Erin Golf Club" }); await hit.waitFor(); ok(/Janesville, WI/.test(await hit.innerText()) && await pg.locator(".cpi .cpi-osm", { hasText: "OpenStreetMap" }).isVisible() && !(await msg(pg).count()), "2: found with its town, and the map is credited"); await fits(pg, "2: found"); await shot(pg, "found_390");
  partial = true; await hit.click(); ok(await until(async () => /No scorecard on file for "Glen Erin Golf Club"/.test(await msg(pg).innerText().catch(() => ""))), "2: a stroke index is missing on the map: the scan is asked for, nothing is guessed"); await shot(pg, "incomplete_390"); partial = false;
  await box(pg).fill("glen erin"); await look(pg).click(); await hit.click(); await pg.locator(".cc-nameinput").waitFor(); ok(await pg.locator(".cc-nameinput").inputValue() === "Glen Erin Golf Club", "2: chosen: the course is loaded into Start"); await pg.locator(".coursecard").scrollIntoViewIfNeeded(); await shot(pg, "loaded_390");
  const card = await pg.locator(".gs2home .panel").first().innerText(); ok(/71/.test(card) && !/\b0 yds|\bNaN|undefined|null/.test(card) && (await pg.locator(".coursecard .cc-meta").innerText()) === "18 holes · Par 71", `2: par 71, and nothing said about tees or yardages that are not known (${card.replace(/\s+/g, " ").slice(0, 260)})`);
  // the round itself: the mapped par and stroke index, and the hole drawn from the same map
  await pg.locator("button.primary", { hasText: /Create round/ }).click(); await pg.waitForFunction(() => /#\/r\//.test(location.hash)); const code = pg.url().match(/#\/r\/([A-Za-z0-9]+)/)[1], st = await api(`/api/round/${code}`, ANA);
  ok(st.course?.length === 18 && st.course.reduce((a, h) => a + h.par, 0) === 71 && st.course[0].si === 14 && Math.abs(st.lat - 42.6085) < 0.01, `2: the round plays par 71 with the mapped stroke index, at the course (${st.course?.length} ${st.lat})`);
  const seen = await until(async () => { const t = await pg.evaluate(() => document.body.innerText); if (/From mapped tee|From the tee/.test(t)) return t; const b = pg.getByRole("button", { name: /^Hole$/ }).last(); if (await b.isVisible().catch(() => false)) await b.click().catch(() => {}); return null; }, 20000);
  ok(!!seen && !/couldn't find/i.test(seen), `2: hole 1 opens on its mapped tee and green (${(seen || await pg.evaluate(() => document.body.innerText)).replace(/\s+/g, " ").slice(0, 200)})`); await shot(pg, "hole_390");
  await ctx.close(); }
{ const s = (await api("/api/courses/search?q=glen%20erin", ANA)).courses; ok(s.length === 1 && s[0].saved && !s[0].verified, "2: it is there for every golfer, unverified"); }

// ---- 3. the picker sheet: a past round, then a match
for (const [w, h, mode] of [[320, 568, "apex"], [1280, 800, "coastal"]]) { const { ctx, pg } = await open(w, h, mode, "#/import"); cards = 503;
  await pg.getByText("Enter it by hand").first().click(); await pg.locator(".imp-course").first().click(); const input = pg.locator(".cp-sheet .ag-search input"), sheet = pg.locator(".cp-sheet"); await input.fill("glen erin golf links");
  ok(await until(async () => /isn't available right now/.test(await sheet.innerText())) && !/No courses found/.test(await sheet.innerText()), `3: ${w}: the sheet says search is unavailable, once, and not that there is no such course`); await fits(pg, `3: ${w} down`); await shot(pg, `sheet_down_${w}`);
  cards = 200; await look(pg).click(); const row = sheet.locator(".ag-row", { hasText: "Glen Erin Golf Club" }); await row.waitFor(); await fits(pg, `3: ${w} found`); await shot(pg, `sheet_found_${w}`); await row.click(); await sheet.locator(".cp-picked-nm", { hasText: "Glen Erin" }).waitFor();
  ok(await sheet.locator(".ag-done").isEnabled(), `3: ${w}: a past round can be entered on it`); await ctx.close(); }
{ const { ctx, pg } = await open(390, 844, "coastal", "#/cup"); await pg.locator("button", { hasText: "Create a new Cup" }).click(); await pg.locator(".wsb-row", { hasText: /Choose course/ }).click(); const sheet = pg.locator(".cp-sheet"); await sheet.locator("input").fill("glen erin"); await sheet.locator(".ag-row", { hasText: "Glen Erin" }).click();
  await sheet.locator(".cp-qa.err").waitFor(); ok(/without tees or yardages/.test(await sheet.locator(".cp-qa.err").innerText()) && await sheet.locator(".ag-done").isDisabled(), "3: a match is not played on a card read off the map: it asks for the scorecard"); await fits(pg, "3: match"); await shot(pg, "match_390"); await ctx.close();
 }

// ---- 4. a planned round, where the course is optional
{ const { ctx, pg } = await open(390, 844, "coastal", "#/friends"); await pg.locator(T("fr-plan")).click(); const form = pg.locator(T("pl-form")); await form.waitFor(); await box(pg).fill("glen erin golf"); await look(pg).waitFor(); await fits(pg, "4: plan"); await look(pg).click(); await until(async () => !(await look(pg).count()));
  ok(/Glen Erin/.test(await form.innerText()) || /No other course/.test(await form.innerText()), "4: a course already saved is not listed twice"); await form.locator(".srow", { hasText: "Glen Erin" }).first().click(); ok(await until(async () => /Janesville, WI/.test(await pg.locator(T("pl-course")).innerText().catch(() => ""))), "4: the plan is at the course"); await ctx.close(); }

console.log(`Course search in the running app: ${PASS} passed, ${FAIL} failed`); if (SHOT) console.log(SHOTS);
await browser.close(); await app.stop?.(); process.exit(FAIL ? 1 : 0);
