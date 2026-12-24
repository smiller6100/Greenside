// Privacy closure — the username check in the RUNNING app (built SPA + real worker in miniflare, Chromium; production
// blocked). The anonymous username check is now limited per address (300 in ten minutes) so the username space cannot
// be swept. A golfer choosing a name must never be shown a wrong verdict because of it:
//   1. normally: a free name reads "Available", a taken one "Taken" and Create account is disabled
//   2. from an address that has used up its checks: NO verdict is shown (not "Taken", not the format hint), Create
//      account stays usable, and the account is created (sign-up itself decides)
//   3. at the limit a taken name is still refused by sign-up, in the form, with the reason
// The browser's checks are passed to the real worker from ONE fixed address so the real limiter decides.
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error && node ux/privx_signup_app_test.mjs
import { startApp, chromium, shotDir, until } from "./wsg_harness.mjs";
import { join } from "node:path";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("Privacy closure: username check at the limit (running app)");
const SHOT = process.env.SHOTS !== "0", SHOTS = shotDir();
const app = await startApp(await freePort(process.env.PRIVX_PORT)); const { base, mf } = app;
await app.signup("taken_name", "Taken Golfer");
const ADDR = "203.0.113.50";
const check = (u) => mf.dispatchFetch(`${base}/api/account/username-available?u=${u}`, { headers: { "cf-connecting-ip": ADDR } });
const browser = await chromium.launch();
for (const [label, w, h] of [["phone", 390, 844], ["desktop", 1280, 800]]) {
  const ctx = await app.newCtx(browser, w, h); const seen = [];
  await ctx.route("**/api/account/username-available**", async (route) => { const u = new URL(route.request().url()); const r = await check(u.searchParams.get("u")); seen.push(r.status); await route.fulfill({ status: r.status, contentType: "application/json", body: await r.text() }); });
  const pg = await ctx.newPage(); await pg.goto(base + "/#/profile");
  await pg.locator(".pf-seg button", { hasText: "Create account" }).click();
  const U = pg.locator('input[placeholder="username"]'), hint = pg.locator(".pf-uhint"), go = pg.locator("button.primary", { hasText: "Create account" });
  await pg.locator('input[type="password"]').fill("secret123");
  if (label === "phone") {
    await U.fill("fresh_name_" + label);
    ok(await until(async () => (await hint.textContent().catch(() => "")) === "Available"), `${label}: a free name reads Available`);
    await U.fill("taken_name");
    ok(await until(async () => (await hint.textContent().catch(() => "")) === "Taken") && (await go.isDisabled()), `${label}: a taken name reads Taken and Create account is disabled`);
    let n = 0; for (let i = 0; i < 400; i++) { const r = await check("fill_" + i); await r.text(); if (r.status === 429) break; n++; }
    ok(n > 0 && n <= 300, `${label}: (setup) this address has now used up its checks (${n} more answered)`);
  }
  const before = seen.length;
  await U.fill("limited_" + label);
  ok(await until(() => seen.length > before && seen[seen.length - 1] === 429), `${label}: the app's check was refused by the real limiter (429)`);
  ok(await until(async () => (await hint.count()) === 0 && (await go.isEnabled())), `${label}: at the limit no verdict is shown and Create account stays usable (hint "${await hint.textContent().catch(() => "")}")`);
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${label}: nothing overflows the screen`);
  if (SHOT) await pg.screenshot({ path: join(SHOTS, `privx_signup_limited_${label}.png`) });
  if (label === "phone") {
    { const n0 = seen.length; await U.fill("taken_name"); await until(() => seen.length > n0 && seen[seen.length - 1] === 429); } await until(async () => await go.isEnabled()); await go.click();
    ok(await until(async () => /taken/i.test(await pg.locator('p.err[role="alert"]').first().textContent().catch(() => ""))) && !(await pg.evaluate(() => !!localStorage.getItem("gs:account"))), `${label}: at the limit a taken name is still refused by sign-up, with the reason shown`);
    await U.fill("limited_" + label); await until(async () => await go.isEnabled());
  }
  await go.click();
  ok(await until(async () => await pg.evaluate(() => { try { return JSON.parse(localStorage.getItem("gs:account") || "null")?.username; } catch { return null; } }) === "limited_" + label, 8000), `${label}: the account is created with the chosen name`);
  await ctx.close();
}
await browser.close(); await app.stop();
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
