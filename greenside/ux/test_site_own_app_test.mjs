// THE TEST SITE BEFORE ITS PASSWORD IS SET (.github/workflows/test-site.yml with no TEST_SITE_PASSWORD): practice data made
// by one-time sign-ins, no administrator password, and an owner who signs up with an account of their own on the phone.
//   1  Nothing printed; Course Data Admin refuses everybody; `pattest` is still free for the password to come.
//   2  Every step that is not marked Waits can be opened and done with the owner's own account; the others say Waits.
//   3  Setting the password later: the practice sign-ins and the locked steps arrive, and the owner's account is kept.
// Built SPA + real worker in miniflare, real OpenStreetMap data (c) OpenStreetMap contributors, ODbL. Chromium, not an iPhone.
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs"; import { join } from "node:path"; import { tmpdir } from "node:os"; import { execFile } from "node:child_process"; import { promisify } from "node:util";
import { chromium, startApp, until, text } from "./gap4_harness.mjs"; import { freePort } from "./free_port.mjs";
import { seedRounds } from "../tools/test_site.mjs"; import { STEPS, WAITS, LOGIN } from "../tools/test_site_steps.mjs"; import { setupNames } from "../tools/test_site_data.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), run = promisify(execFile), J = (p) => JSON.parse(readFileSync(p, "utf8")), ONCE = "0f".repeat(24), PW = "a-long-test-password", MINE = "my-own-password-1";
const APP = mkdtempSync(join(tmpdir(), "testown-")), F = (n) => join(APP, n); cpSync("dist", F("dist"), { recursive: true });
const said = []; const tool = async (env, ...a) => { try { const r = await run("node", ["tools/test_site.mjs", ...a], { env: { ...process.env, TEST_APP: APP, ...env } }); said.push(r.stdout + r.stderr); return true; } catch (e) { said.push(String(e.stdout) + String(e.stderr)); console.log("   ", said.at(-1).slice(0, 400)); return false; } };
const [V, W] = seedRounds(), OSM = [[V, J("worker/fixtures/osm/legend_merrill_hills.json")], [W, J("worker/fixtures/osm/same_name_timber_ridge_minocqua_wi.json")]];
const outbound = async (req) => { const u = new URL(req.url); if (!/overpass/.test(u.hostname)) return new Response("no network in test", { status: 599 }); const q = decodeURIComponent((await req.text()).replace(/\+/g, " ") + u.search), h = OSM.find(([r]) => q.includes(r.lat.toFixed(2))); return Response.json({ elements: h ? h[1].elements : [] }); };
console.log("The test site before its password is set (running app)");
const A = await startApp(await freePort(process.env.TS_PORT), { bindings: { COURSE_MGMT: "pilot", ADMIN_KEY: "" }, dist: F("dist"), fixedIp: "198.51.100.7", outbound }); const b = await chromium.launch(); let done = false;
const guard = setTimeout(() => { if (!done) { console.log("  FAIL: out of time"); process.exit(1); } }, 170000); guard.unref();
try {
  const OWN = { TEST_SITE_PASSWORD: ONCE, TEST_SITE_OWN_ACCOUNT: "1" };
  ok(await tool({}, "stamp", "0123456789") && await tool(OWN, "accounts", A.base, F("owner")), "1: published, the setup sign-ins made");
  for (const r of [V, W]) await A.seed({ name: r.courseName, where: r.courseWhere, lat: r.lat, lng: r.lng, holes: r.course, tees: r.tees, defaultTee: r.teeName }); // added by hand, as the seeding tool asks
  ok(await tool(OWN, "seed", A.base, F("links")) && await tool({}, "stamp", "0123456789", F("links")), "1: practice data made without a password from the owner"); ok(!J(F("links")).tv, "1: the test club is left for the practice sign-in to come: its first account owns it for good");
  const L = J(F("links")); ok(L.own === true && ![ONCE, ...setupNames(ONCE), readFileSync(F("owner"), "utf8")].some((x) => said.join().includes(x)), "1: neither the one-time password nor its sign-ins are printed");
  for (const k of ["", ONCE, PW]) ok((await A.api("/api/admin/check", null, k ? { password: k } : {}).catch(() => ({ ok: false }))).ok !== true, "1: Course Data Admin refuses everybody");

  const ctx = await A.newCtx(b, 390, 844), pg = await ctx.newPage(), errs = []; pg.on("pageerror", (e) => errs.push(String(e))); await ctx.route(/\/api\/weather/, (r) => r.abort()); await pg.goto(A.base + "/");
  const T = pg.locator("#tab"), P = pg.locator("#p"), has = (re, ms = 12000) => until(async () => re.test(await text(pg)), ms), btn = (n) => pg.getByRole("button", { name: n }).first(), now = async () => (await text(pg)).slice(0, 300);
  const go = async (n) => { await T.click(); await P.waitFor(); await pg.locator("#s" + n).getByRole("button", { name: "Open it", exact: true }).click(); await P.waitFor({ state: "hidden" }); };
  await btn("Account").click(); await btn("Create account").click(); await sleep(300); const fields = await pg.locator("input:visible").evaluateAll((l) => l.map((x) => x.placeholder + "/" + x.type));
  for (const f of await pg.locator("input:visible").all()) { const t = await f.getAttribute("type"), h = (await f.getAttribute("placeholder")) || ""; await f.fill(t === "password" ? MINE : /user/i.test(h) ? "sam_phone" : /name/i.test(h) ? "Pat Tester" : ""); }
  await pg.getByRole("button", { name: /create account/i }).last().click(); ok(await until(async () => pg.evaluate(() => !!JSON.parse(localStorage.getItem("gs:account") || "null")?.id), 10000), `2: the owner makes an account on the phone (${fields}; ${await now()})`);
  await T.click(); for (const s of STEPS) { const c = await pg.locator("#s" + s.n).innerText(), w = WAITS.includes(s.n), can = await pg.locator("#s" + s.n).getByRole("button", { name: "Open it", exact: true }).count() === 1; ok(/Waits for the test site password/.test(c) === w && can === (!w && !!s.open), `2: step ${s.n} ${w ? "says it waits" : "can be done"}`); } await pg.locator("#x").click();
  const sit = async (n) => { await go(n); await until(async () => /Leaderboard/.test(await text(pg)), 8000); const m = pg.locator('.modal button, [role="dialog"] button').filter({ hasText: /Pat Tester/ }).first(); const play = pg.locator("nav.tabs button", { hasText: "Hole" });
    // "Which player are you?" opens when the round has answered, which may be after a fixed pause: answer it whenever it comes.
    if (!(await until(async () => { if (await m.isVisible().catch(() => false)) await m.click({ timeout: 1000 }).catch(() => {}); return play.click({ timeout: 1000 }).then(() => true, () => false); }, 12000))) throw new Error(`step ${n}: Play cannot be opened (${await now()})`); };
  const srv = (k) => A.api(`/api/round/${L[k].slice(4)}`), cells = (st, h) => Object.values(st.scores || {}).filter((s) => s[h] != null).length;
  await sit(3); ok(await until(async () => Math.abs(+(/ C (\d+) /.exec(await text(pg)) || [])[1] - 413) <= 15, 12000), `2: step 3: hole 1 shows about 413 (${await now()})`);
  await sit(4); ok(await has(/No hole map for this course yet/), "2: step 4: the message is there"); await pg.getByLabel("set score 5").first().click(); ok(await until(async () => cells(await srv("roundWithheld"), 1) === 1, 8000), "2: step 4: the owner's score is saved");
  await sit(5); await btn(/^Scorecard$/).click(); for (const who of ["Pat", "Robin"]) { await btn(new RegExp(`^Edit Hole 3, ${who}`)).click(); await sleep(400); await pg.locator('.editwrap button:visible').and(pg.getByRole("button", { name: "set score 4" })).first().click(); await sleep(400); await pg.locator(".editwrap").getByRole("button", { name: "Done", exact: true }).click(); await sleep(400); } ok(await until(async () => cells(await srv("roundLive"), 3) === 2, 8000), `2: step 5: scores for Pat and Robin are saved (${JSON.stringify((await srv("roundLive")).scores)}; ${await now()})`);
  await sit(15); await until(async () => /HOLE \d/.test(await text(pg))); for (let i = 0; i < 6 && !/HOLE 3 /.test(await text(pg)); i++) { await btn(/HOLE [12] /.test(await text(pg)) ? "next hole" : "previous hole").click(); await sleep(400); }
  await ctx.setOffline(true); await btn(/record par/).click(); await pg.getByRole("button", { name: /^(Jo Sample|Robin Tester)$/ }).first().click(); await btn(/Nassau · Front 9/).click(); await btn(/^Press from hole 3$/).click(); await btn("Close").click(); await sleep(600); await ctx.setOffline(false); let e; ok(await until(async () => { e = await srv("roundOffline"); return cells(e, 3) === 1 && e.wolf?.[3] && (e.presses?.nassau || []).join() === "3"; }, 60000), `2: steps 16 and 18: score, partner and press made without signal arrive (${JSON.stringify([e?.scores, e?.wolf, e?.presses]).slice(0, 200)})`);
  ok(errs.length === 0, `no page errors (${errs.slice(0, 3).join(" | ")})`);
  const late = { TEST_SITE_PASSWORD: PW, TEST_SITE_OWN_ACCOUNT: "" }; ok(await tool(late, "accounts", A.base, F("owner2")), "3: the password is set later: the practice sign-ins are made"); await A.makeOwner({ id: readFileSync(F("owner2"), "utf8") });
  ok(await tool(late, "seed", A.base, F("links2")) && await tool({}, "stamp", "0123456789", F("links2")) && !J(F("links2")).own, "3: fresh practice data, and no step waits any more"); const page = readFileSync(F("dist/index.html"), "utf8"); ok(/"waits":\[\]/.test(page) && page.includes(LOGIN), "3: the page says how to sign in");
  ok((await A.api("/api/account/login", null, { username: "sam_phone", password: MINE })).ok, "3: the owner's own account still works");
} catch (e) { FAIL++; console.log("  FAIL: aborted:", String(e.stack || e).slice(0, 900)); }
done = true; await b.close(); await A.stop(); rmSync(APP, { recursive: true, force: true });
console.log(`Test site before its password (running app): ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
