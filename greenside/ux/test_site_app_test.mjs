// THE TEST SITE, end to end: what .github/workflows/test-site.yml publishes, in the same order, and what the owner then does
// with it on a phone (built SPA + real worker in miniflare; one network address for the seeding, as on GitHub).
//   1  Sign-ins, courses, rounds, events are made through the public API; the password and the ids are never printed.
//   2  The TEST SITE label opens the checklist; every "Open it" opens the screen the step describes, with its data.
//   3  Steps 15-18 (no signal, app closed, signal back) with the label present: nothing is lost, and what reopens without
//      signal is the app, not the checklist.
//   4  Problem -> Send report: step number and technical details; no password, name, score, account id or link secret.
//   5  The live build carries none of it.
// Real OpenStreetMap data (c) OpenStreetMap contributors, ODbL. Chromium: this is not an iPhone.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"; import { join } from "node:path"; import { tmpdir } from "node:os"; import { execFile } from "node:child_process"; import { promisify } from "node:util";
import { chromium, startApp, until, text } from "./gap4_harness.mjs"; import { freePort } from "./free_port.mjs";
import { seedRounds } from "../tools/test_site.mjs"; import { STEPS, LOGIN } from "../tools/test_site_steps.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), run = promisify(execFile), J = (p) => JSON.parse(readFileSync(p, "utf8")), PW = "a-long-test-password", SHA = "0123456789abcdef";
const APP = mkdtempSync(join(tmpdir(), "testsite-")), F = (n) => join(APP, n); cpSync("dist", F("dist"), { recursive: true });
const said = []; const tool = async (...a) => { try { const r = await run("node", ["tools/test_site.mjs", ...a], { env: { ...process.env, TEST_APP: APP, TEST_SITE_PASSWORD: PW } }); said.push(r.stdout + r.stderr); return true; } catch (e) { said.push(String(e.stdout) + String(e.stderr)); console.log("   ", said.at(-1).slice(0, 400)); return false; } };
const [V, W] = seedRounds(), OSM = [[V, J("worker/fixtures/osm/legend_merrill_hills.json")], [W, J("worker/fixtures/osm/same_name_timber_ridge_minocqua_wi.json")]];
const outbound = async (req) => { const u = new URL(req.url); if (!/overpass/.test(u.hostname)) return new Response("no network in test", { status: 599 }); const q = decodeURIComponent((await req.text()).replace(/\+/g, " ") + u.search), h = OSM.find(([r]) => q.includes(r.lat.toFixed(2))); return Response.json({ elements: h ? h[1].elements : [] }); };
console.log("The test site (running app)");
const A = await startApp(await freePort(process.env.TS_PORT), { bindings: { COURSE_MGMT: "pilot", ADMIN_KEY: PW }, dist: F("dist"), fixedIp: "198.51.100.7", outbound }); const b = await chromium.launch(); let done = false;
const guard = setTimeout(() => { if (!done) { console.log("  FAIL: out of time"); process.exit(1); } }, 170000); guard.unref();
try {
  ok(await tool("stamp", SHA) && await tool("accounts", A.base, F("owner")), "1: marked, published, the two sign-ins made");
  await A.makeOwner({ id: readFileSync(F("owner"), "utf8") });
  for (const r of [V, W]) await A.seed({ name: r.courseName, where: r.courseWhere, lat: r.lat, lng: r.lng, holes: r.course, tees: r.tees, defaultTee: r.teeName }); // added by hand, as the seeding tool asks
  ok(await tool("seed", A.base, F("links")) && await tool("stamp", SHA, F("links")), "1: courses, rounds and events made; the page is marked again with its links");
  const L = J(F("links")), all = said.join("\n");
  ok(!all.includes(PW) && !all.includes(readFileSync(F("owner"), "utf8")) && !Object.values(L).some((x) => typeof x === "string" && x.length > 12 && all.includes(x)), "1: neither the password, the account id nor any link is printed (the build log is public)");
  ok(STEPS.every((s) => (!s.open || L[s.open]) && (s.links || []).every(([, k]) => L[k])), "1: every button has a screen to open");

  const ctx = await A.newCtx(b, 390, 844), pg = await ctx.newPage(), errs = []; pg.on("pageerror", (e) => errs.push(String(e))); await ctx.route(/\/api\/weather/, (r) => r.abort());
  await ctx.addInitScript(() => { navigator.share = async (d) => { window.__shared = d.text; }; });
  await pg.goto(A.base + "/"); const T = pg.locator("#tab"), P = pg.locator("#p"), card = (n) => pg.locator("#s" + n);
  const list = async () => { await T.click(); await P.waitFor(); }, go = async (n, label = "Open it") => { await list(); await card(n).getByRole("button", { name: label, exact: true }).click(); await P.waitFor({ state: "hidden" }); };
  const has = (re, ms = 12000) => until(async () => re.test(await text(pg)), ms), said1 = async () => (await text(pg)).slice(0, 260);
  await pg.getByRole("button", { name: "Account" }).click(); const f = pg.locator("input:visible"); await until(async () => (await f.count()) >= 2);
  await pg.locator('input[autocomplete="username"]:visible, input[placeholder*="sername" i]:visible').first().fill(LOGIN); await pg.locator('input[type="password"]:visible').first().fill(PW); await pg.keyboard.press("Enter");
  ok(await until(async () => pg.evaluate(() => !!JSON.parse(localStorage.getItem("gs:account") || "null")?.id), 10000), `2: the owner signs in with ${LOGIN} and the chosen password (${await said1()})`);

  // 2 the steps as they are written (tools/test_site_steps.mjs)
  const see = async (n, re, m) => { const r = await has(re); ok(r, `2: step ${n}: ${m} (${r ? "" : await said1()})`); };
  const sit = async (n, who = /Pat Tester/) => { await go(n); const m = pg.locator('.modal button, [role="dialog"] button').filter({ hasText: who }).first(); await until(async () => /Leaderboard/.test(await text(pg)), 8000); await sleep(500); if (await m.isVisible().catch(() => false)) await m.click(); await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); };
  const btn = (n) => pg.getByRole("button", { name: n }).first(), hole = async (to) => { await until(async () => { const m = /HOLE (\d+)/.exec(await text(pg)); if (!m) return false; if (+m[1] === to) return true; await btn(+m[1] < to ? "next hole" : "previous hole").click(); await sleep(250); return false; }, 12000); };
  const centre = async () => +(/ C (\d+) /.exec(await text(pg)) || [])[1], want = [...STEPS[2].expect.matchAll(/(\d+) on hole (\d+)/g)].map((m) => [+m[2], +m[1]]);
  await sit(3); ok(want.length === 3, "2: step 3 names three distances"); for (const [h, y] of want) { await hole(h); const r = await until(async () => Math.abs(await centre() - y) <= 15, 6000); ok(r, `2: step 3: hole ${h} shows about ${y} (${await centre()})`); }
  { const t = await T.boundingBox(), over = await T.evaluate((e) => { const r = e.getBoundingClientRect(); return [...document.querySelectorAll("button, a, input, select")].filter((x) => { const q = x.getBoundingClientRect(); return q.width && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; }).map((x) => x.getAttribute("aria-label") || x.textContent.slice(0, 30)); }); ok(t.x === 0 && t.width <= 22 && !over.length, `2: the label is a narrow tab on the edge and covers no button of the hole screen (${Math.round(t.width)} px; ${over.join(", ")})`); }
  await sit(4); await see(4, /No hole map for this course yet\. Scoring works as normal\./, "the message is the one the step quotes"); ok(!/ C \d+ /.test(await text(pg)), "2: step 4: no distance to the green"); await pg.getByLabel("set score 5").first().click(); ok(await until(async () => pg.locator('.oc-head .topbar[data-sync="live"]').count(), 8000), "2: step 4: the score saves");
  await sit(5); await btn(/^Scorecard$/).click(); await see(5, /Totals/, "the scorecard opens"); ok(await btn(/^Edit Hole 3, Pat Tester/).isVisible(), "2: step 5: hole 3 is still empty and can be tapped");
  await go(8); await see(8, /78 \+6/, "the round with score 78 is there"); const pen = async (t) => { const all = pg.getByRole("button", { name: /^Edit Test Map/ }); const i = ["78", "79", "80", "82"].indexOf(t); await all.nth(i).click(); };
  await pen("78"); await btn(/Edit scores, putts and fairways/).click(); await see(8, /TOTALS|Scorecard|HOLE 1/i, "Edit scores opens the round's own scorecard");
  await go(9); await see(9, /79 \+7/, "the round with score 79 is there"); await pen("79"); { const sel = pg.locator('[data-testid="hist-fix-tee"]'); const there = await sel.waitFor({ timeout: 8000 }).then(() => true, () => false); ok(there && await sel.locator("option").count() >= 2, `2: step 9: another tee can be chosen (${await said1()})`); }
  await go(10); await see(10, /80 \+8/, "the round with score 80 is there"); await pg.getByRole("button", { name: /^Delete round: Test Map/ }).nth(2).click(); await pg.getByRole("button", { name: "Delete round", exact: true }).click(); ok(await until(async () => !/80 \+8/.test(await text(pg)), 5000), "2: step 10: it disappears"); await btn(/^Undo$/).click(); await see(10, /80 \+8/, "and comes back");
  await go(13); await see(13, /Recent rounds/i, "the stats open"); await go(20); await see(20, /0 groups out/, "nobody is playing yet"); await btn("Display layout").click(); await see(21, /Leaderboard only/, "the layouts are there");
  await go(22); await btn("Join Group 1").click(); await see(22, /HOLE 1 2 3[\s\S]*Pat Tester[\s\S]*Robin Tester/i, "the group is joined and its card is open");
  await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); for (const h of [1, 2]) { await until(async () => await btn(/record par|tap to log/).isVisible().catch(() => false), 8000); await btn(/record par|tap to log/).click(); await sleep(500); await pg.getByRole("button", { name: /^next hole$/i }).first().click(); await sleep(400); }
  await go(20); await see(22, /[1-9] groups? out/, "the TV counts the group");
  await go(11); const pick = async () => { await pg.getByPlaceholder(/Search for a course/).first().click(); await sleep(500); }; await pick(); await pg.locator("input:visible:not([type=checkbox])").last().fill("Test Map"); await until(async () => /Test Map Verified/.test(await text(pg)), 8000); await pg.getByRole("button", { name: /Test Map Verified/ }).last().click(); await sleep(1200); await see(12, /18 holes · Par 72 · Black/, "a searched course is ready to play, with its tee");
  await go(11); await pick(); await see(11, /Recently searched[\s\S]*Test Map Verified/i, "the course is under Recently searched");
  await go(7); await btn(/^Add a past round/).click(); await btn(/Enter it by hand/).click(); await btn("Search for the course").click(); await see(7, /Test Map Verified/, "the course can be chosen for an old round");
  for (const [l, re] of [["League", /Practice League[\s\S]*Week 1/], ["Tournament", /Practice Tournament[\s\S]*You.re in/], ["Ryder Cup", /Practice Ryder Cup[\s\S]*Pat 2 UP|Practice Ryder Cup[\s\S]*1 live/]]) { await go(25, l); await see(25, re, `${l} opens with what the step says`); }
  await go(1); await pg.locator(".admin-pw").fill(PW); await btn("Log in").click(); ok(await until(async () => pg.locator('[data-testid="map-workspace"]').isVisible(), 12000), "2: step 1 opens the map in Course Data Admin with the same password");
  await list(); const small = await P.evaluate((p) => [...p.querySelectorAll("button")].filter((x) => x.offsetParent && x.getBoundingClientRect().height < 44).length); ok(small === 0 && await P.evaluate((p) => p.scrollWidth <= p.clientWidth + 1), "2: the list's buttons are at least 44 px high and nothing runs off the side"); await pg.locator("#x").click();

  // 3 no signal, steps 15 to 18 word for word
  const code = L.roundOffline.slice(4), srv = () => A.api(`/api/round/${code}`), at = (st, h) => Object.values(st.scores || {}).filter((s) => s[h] != null).length;
  await sit(15); await hole(2); await btn(/record par/).click(); ok(await until(async () => at(await srv(), 2) === 1, 8000) && await until(async () => pg.locator('.oc-head .topbar[data-sync="live"]').count(), 8000) && await pg.locator(".oc-head .live").count() === 0, "3: step 15: with signal the score is saved and the header says nothing about saving");
  await pg.evaluate(async () => { await navigator.serviceWorker.ready; }); await pg.reload(); await sleep(1500); await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await ctx.setOffline(true);
  await hole(3); await btn(/record par/).click(); const wolf = pg.locator(".wolfbar button, .wolf-opts button, button").filter({ hasText: /^(Jo|Robin)( Sample| Tester)?$/ }).first(); await wolf.click(); await btn(/Nassau · Front 9/).click(); await btn(/^Press from hole 3$/).click(); await btn("Close").click(); await hole(4); await btn(/record par/).click(); await sleep(800);
  ok(await has(/Saved · \d+ offline/, 45000), `3: step 16: the corner says Saved ... offline (${await said1()})`);
  await pg.close(); const p2 = await ctx.newPage(); p2.on("pageerror", (e) => errs.push(String(e))); await p2.goto(A.base + "/", { waitUntil: "domcontentloaded" }).catch(() => {});
  ok(await p2.getByRole("button", { name: /Resume round/ }).first().waitFor({ timeout: 10000 }).then(() => true, () => false) && await p2.locator("#p").isHidden(), `3: step 17: opened again without signal, the app offers Resume round (${(await text(p2)).slice(0, 160)})`);
  await p2.getByRole("button", { name: /Resume round/ }).first().click(); ok(await until(async () => /Robin/.test(await text(p2)) && /Saved · 4 offline/.test(await text(p2)), 10000), `3: step 17: the round opens with its waiting changes (${(await text(p2)).slice(0, 300)})`);
  await p2.evaluate(() => dispatchEvent(new ErrorEvent("error", { message: "test error", filename: location.href, lineno: 0 }))); // an error with no script file names the page: its address ends in the round code
  await p2.locator("#tab").click(); await p2.locator("#s17").getByRole("button", { name: "Problem" }).click(); await sleep(500); await p2.locator("#s17").getByRole("button", { name: "Send report" }).click(); const rep = await until(() => p2.evaluate(() => window.__shared), 6000) || "";
  ok(/^GS2 test, step 17 \(/.test(rep) && /Build: 0123456/.test(rep) && /Signal: no/.test(rep) && /Changes on the phone: 4 waiting, 0 to review/.test(rep) && /Offline copy: ready/.test(rep) && /Text size: \d/.test(rep), `4: the report names the step and the phone's state (${rep.replace(/\n/g, " | ").slice(0, 900)})`);
  const acc = await p2.evaluate(() => JSON.parse(localStorage.getItem("gs:account"))); const leak = [["password", PW], ["account", acc.id], ["key", acc.secret], ["round code", code], ["name", "Pat"], ["name", "Robin"], ["username", LOGIN], ["address", "@"]].filter(([, x]) => rep.includes(x)).map(([n]) => n); ok(!leak.length, `4: no password, account, round code, name or address in it (${leak.join(", ")}: ${leak.length ? rep.slice(-500) : ""})`);
  await ctx.setOffline(false); let end; ok(await until(async () => { end = await srv(); return at(end, 3) === 1 && at(end, 4) === 1 && end.wolf?.[3] && (end.presses?.nassau || []).join() === "3"; }, 60000), `3: step 18: signal back: both scores, the partner and one press reach the round (${JSON.stringify([end?.scores, end?.wolf, end?.presses]).slice(0, 300)})`);
  await p2.locator("#s3").getByRole("button", { name: "Passed" }).click(); ok(/Must pass: 1 of \d+\. Extra: 0 of \d+\. Problems: 1\./.test(await p2.locator("#t").innerText()), `4: the count is kept (${await p2.locator("#t").innerText()})`);
  await p2.evaluate(() => { navigator.share = undefined; Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true }); }); await p2.getByRole("button", { name: "Send all results" }).click(); ok(/Passed: 3\nProblems: 17\nNot done: 1, 2, 4/.test(await p2.locator("#out").inputValue()), "4: where the phone offers neither sharing nor copying, the text is shown to copy by hand");
  if (process.env.SHOT_DIR) { await p2.locator("#p").evaluate((p) => p.scrollTo(0, 0)); await p2.screenshot({ path: join(process.env.SHOT_DIR, "checklist.png") }); }
  ok(errs.length === 0, `no page errors (${errs.slice(0, 3).join(" | ")})`);
  ok(!/TEST SITE|gs2test/.test(readFileSync("dist/index.html", "utf8")), "5: the app's own build carries none of it");
} catch (e) { FAIL++; console.log("  FAIL: aborted:", String(e.stack || e).slice(0, 900)); }
done = true; await b.close(); await A.stop(); rmSync(APP, { recursive: true, force: true });
console.log(`Test site (running app): ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
