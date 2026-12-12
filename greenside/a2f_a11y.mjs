// Stage A.2f — F6: automated accessibility (a11y) audit of the NEW registration + scoring-pass interfaces,
// using axe-core (WCAG 2.0/2.1 A + AA) against the real built SPA + worker. Reports violations by impact;
// "material" = serious or critical. Build dist + worker_bundle first.
//   npx vite build  &&  npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node a2f_a11y.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("/opt/npm-tools/node_modules/playwright/index.js");
const axeSource = require("fs").readFileSync("/tmp/qrtools/node_modules/axe-core/axe.min.js", "utf8");
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http"; import { readFileSync, existsSync } from "node:fs"; import { extname, join } from "node:path";

let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _t: t }; } };
const rnd = (n) => Buffer.from(crypto.getRandomValues(new Uint8Array(n))).toString("hex");
const api = (p, h, b) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9", ...(h || {}) }, body: JSON.stringify(b || {}) });
const apiGet = (p, h) => mf.dispatchFetch("http://localhost" + p, { headers: { "cf-connecting-ip": "203.0.113.9", ...(h || {}) } });
const DIST = process.cwd() + "/dist";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  const u = req.url || "/";
  if (u.startsWith("/api/")) { const ch = []; for await (const c of req) ch.push(c); const r = await mf.dispatchFetch("http://localhost" + u, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.5" }, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(ch) }); res.writeHead(r.status, { "content-type": r.headers.get("content-type") || "application/json" }); res.end(Buffer.from(await r.arrayBuffer())); return; }
  let p = u.split("?")[0]; if (p === "/" || !existsSync(join(DIST, p))) p = "/index.html";
  res.writeHead(200, { "content-type": types[extname(join(DIST, p))] || "application/octet-stream" }); res.end(readFileSync(join(DIST, p)));
});
await new Promise((r) => server.listen(0, r)); const ORIGIN = `http://localhost:${server.address().port}`;

// ---- seed a small outing with registration + a scoring pass ----
const owner = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name: "Dale Morgan" }) }));
const A = { "x-account-id": owner.accountId, "x-account-secret": owner.secret };
const org = (await J(await api("/api/org/create", A, { name: "Pinecrest National" }))).orgId;
const code = (await J(await api(`/api/org/${org}/outing`, A, { name: "Member-Guest Invitational", courseName: "Pinecrest National GC", lat: 43.06, lng: -88.1 }))).code;
await api(`/api/org/${org}/outing/${code}/schedule`, A, { startsAt: Date.now() + 86400000 * 12, tz: "America/Chicago" });
const link = (await J(await api(`/api/org/${org}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 100, waitlist: true, collectEmail: "optional" } }))).regLinkId;
const pub = (await J(await api("/api/reg/resolve", {}, { regLinkId: link }))).event.pub;
const selfMgmt = rnd(24);
await api("/api/reg/signup", {}, { regLinkId: link, idemKey: rnd(16), mgmtSecret: selfMgmt, kind: "individual", golfers: [{ name: "Robin Vale", email: "robin@example.com" }] });
for (let i = 0; i < 6; i++) await api("/api/reg/signup", {}, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: "Guest " + i }] });
const roster = await J(await apiGet(`/api/org/${org}/outing/${code}/registrations?status=registered&limit=50`, A));
const g0 = roster.registrations[0].golfers[0].id;
const asg = await J(await api(`/api/org/${org}/outing/${code}/scoring/assign`, A, { golferId: g0, group: "1" }));
const cards = (await J(await api(`/api/org/${org}/outing/${code}/scoring/claim-cards`, A, {}))).cards;
const claimCard = cards.find((c) => c.golferId === g0);
const claimHash = `#/claim/${org}/${pub}/${claimCard.golferId}~${claimCard.secret}`;

// ---- a11y run ----
const browser = await chromium.launch();
const MATERIAL = new Set(["serious", "critical"]);
const allMaterial = [];
async function audit(name, hash, { w = 390, h = 844, wait = 1200, before } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  await page.addInitScript(([id, secret, nm]) => { try { localStorage.setItem("gs:account", JSON.stringify({ id, secret, name: nm })); } catch (e) { /* */ } }, [owner.accountId, owner.secret, "Dale Morgan"]);
  try {
    await page.goto(ORIGIN + hash, { waitUntil: "load" }); await page.waitForTimeout(wait);
    if (before) await before(page);
    await page.addScriptTag({ content: axeSource });
    const results = await page.evaluate(async () => await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }));
    const material = results.violations.filter((v) => MATERIAL.has(v.impact));
    const minor = results.violations.filter((v) => !MATERIAL.has(v.impact)); if(minor.length) console.log("    minor:", minor.map(v=>`${v.id}(${v.impact})`).join(", "));
    for (const v of material) allMaterial.push({ screen: name, id: v.id, impact: v.impact, help: v.help, n: v.nodes.length, sample: v.nodes[0]?.target?.join(" ") });
    console.log(`  [a11y] ${name.padEnd(26)} material(serious/critical)=${material.length}  minor=${minor.length}` + (material.length ? "  -> " + material.map((v) => `${v.id}(${v.impact},${v.nodes.length})`).join(", ") : ""));
    ok(material.length === 0, `a11y: no material (serious/critical) violations on ${name}`);
  } catch (e) { console.log("  a11y error", name, e.message.slice(0, 100)); ok(false, `a11y ran on ${name}`); }
  finally { await ctx.close(); }
}

const detail = `#/org/outing/${org}/${code}`;
await audit("public signup", `#/signup/${encodeURIComponent(link)}`);
await audit("self-management", `#/manage/${org}/${pub}~${selfMgmt}`, { wait: 1400 });
await audit("public scoring-pass redeem", claimHash, { wait: 1600 });
await audit("public group check-in", `#/gci/${org}/${pub}/1`, { wait: 1500 });
await audit("staff registration roster", detail, { w: 1280, h: 1000, wait: 1500 });
await audit("scoring assignment panel", detail, { w: 1280, h: 1000, wait: 1500 });
await audit("printable scoring passes", detail, { w: 1280, h: 1000, wait: 1500, before: async (page) => {
  try { await page.locator("#od-groups").scrollIntoViewIfNeeded({ timeout: 3000 }); const btn = page.getByRole("button", { name: "Print scoring passes" }); await btn.waitFor({ state: "visible", timeout: 5000 }); await btn.click(); await page.locator(".sa-print-overlay").waitFor({ state: "visible", timeout: 5000 }); await page.waitForTimeout(800); } catch (e) { /* */ }
} });

console.log(`\nA.2f F6 a11y audit: ${pass} passed, ${fail} failed. Material violations total: ${allMaterial.length}`);
if (allMaterial.length) console.log(JSON.stringify(allMaterial, null, 2));
await browser.close(); server.close(); await mf.dispose();
process.exit(fail ? 1 : 0);
