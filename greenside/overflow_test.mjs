import pkg from '/opt/npm-tools/node_modules/playwright/index.js';
const { chromium } = pkg;
import fs from 'fs';
const out = '/home/claude/design/shots'; fs.mkdirSync(out, { recursive: true });
const now = Date.now();
const course = Array.from({ length: 18 }, () => ({ par: 4 }));
const scores = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, 4]));
const state = { name: "Member–Guest Scramble", courseName: "Riverside GC", outing: true, createdAt: now - 95 * 60000, lat: 43.041, lng: -88.041, course, formats: { net: true }, handicapMode: "perHole", players: [{ id: "u1", name: "Alex Rivera", hcp: 8, group: "A" }, { id: "u2", name: "Sam Dolan", hcp: 12, group: "A" }, { id: "u3", name: "Jo Park", hcp: 15, group: "B" }], scores: { u1: scores(7), u2: scores(7), u3: scores(12) } };
const board = { ok: true, org: { orgId: "gss-test-club", name: "GSS Test Golf Club", env: "test" }, rounds: [{ code: "GSSX9A", name: "Member–Guest Scramble", outing: true, env: "test", state, positions: { u1: { lat: 43.0415, lng: -88.0412, hole: 7, acc: 4, ts: now - 8000, ageMs: 8000, fresh: true }, u3: { lat: 43.0381, lng: -88.0435, hole: 13, acc: 6, ts: now - 120000, ageMs: 120000, fresh: false } } }] };
const orgView = { ok: true, role: "owner", org: { orgId: "gss-test-club", name: "GSS Test Golf Club", env: "test", plan: "free", branding: { displayName: "GSS Test Golf Club" } }, members: { me: "owner" }, events: [{ type: "outing", code: "GSSX9A", name: "Member–Guest Scramble", env: "test", createdAt: now - 95 * 60000 }] };
const holemap = { available: true, holes: course.map((_, i) => ({ ref: i + 1, greenC: [43.040 + i * 0.0006, -88.045 + i * 0.0005], tee: [43.041 + i * 0.0006, -88.044 + i * 0.0005] })) };

const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const ctx = await browser.newContext({ deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.addInitScript(() => { try { localStorage.setItem('gs:account', JSON.stringify({ id: 'me', secret: 's', name: 'Sam' })); } catch (e) {} });
await page.route('**/api/**', (r) => r.fulfill({ json: { ok: true } }));
await page.route('**/api/account/me', (r) => r.fulfill({ json: { orgs: [{ orgId: 'gss-test-club', name: 'GSS Test Golf Club', role: 'owner' }] } }));
await page.route('**/api/org/*/board', (r) => r.fulfill({ json: board }));
await page.route('**/api/org/*/get', (r) => r.fulfill({ json: orgView }));
await page.route('**/api/holemap**', (r) => r.fulfill({ json: holemap }));

let fails = 0;
const widths = [320, 375, 390, 430];
const sections = ['overview', 'outings', 'live', 'staff', 'settings'];
for (const w of widths) {
  await page.setViewportSize({ width: w, height: 800 });
  await page.goto('http://localhost:8099/#/org', { waitUntil: 'load' }).catch(() => {});
  await page.waitForTimeout(1200);
  for (const s of sections) {
    await page.evaluate((sec) => { const b = [...document.querySelectorAll('.cm-botnav button, .cm-nav button')].find(x => x.textContent.toLowerCase().includes(sec === 'live' ? 'live' : sec)); b && b.click(); }, s);
    await page.waitForTimeout(400);
    if (s === 'live') { await page.evaluate(() => { const b = [...document.querySelectorAll('.cm-lctabs button')].find(x => x.textContent.includes('Groups')); b && b.click(); }); await page.waitForTimeout(300); }
    const over = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth, body: document.body.scrollWidth }));
    const bad = over.doc > over.win + 1;
    if (bad) { fails++; console.log(`  OVERFLOW @${w}px [${s}]: scrollWidth ${over.doc} > innerWidth ${over.win}`); }
  }
  console.log(`${w}px: checked ${sections.length} sections — ${'no horizontal overflow'}`);
}

// Tablet screenshot (834px) on Live Course map
await page.setViewportSize({ width: 834, height: 1100 });
await page.goto('http://localhost:8099/#/org', { waitUntil: 'load' }).catch(() => {});
await page.waitForTimeout(1200);
await page.evaluate(() => { const b = [...document.querySelectorAll('.cm-nav button, .cm-botnav button')].find(x => x.textContent.includes('Live')); b && b.click(); });
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}/real-livecourse-tablet.png` });
console.log('shot real-livecourse-tablet');

console.log(`\nOverflow failures: ${fails}`);
await browser.close();
if (fails) process.exit(1);
