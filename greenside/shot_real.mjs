import pkg from '/opt/npm-tools/node_modules/playwright/index.js';
const { chromium } = pkg;
import fs from 'fs';
const out = '/home/claude/design/shots'; fs.mkdirSync(out, { recursive: true });
const now = Date.now();
const course = Array.from({ length: 18 }, () => ({ par: 4 }));
const scores = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, 4]));
const state = {
  name: "Member–Guest Scramble", courseName: "Riverside GC", outing: true, createdAt: now - 95 * 60000,
  lat: 43.041, lng: -88.041, course, formats: { net: true }, handicapMode: "perHole",
  players: [
    { id: "u1", name: "Alex Rivera", hcp: 8, group: "A" }, { id: "u2", name: "Sam Dolan", hcp: 12, group: "A" },
    { id: "u3", name: "Jo Park", hcp: 15, group: "B" }, { id: "u4", name: "Tim Nguyen", hcp: 20, group: "B" },
  ],
  scores: { u1: scores(7), u2: scores(7), u3: scores(12), u4: scores(12) },
};
const board = {
  ok: true, org: { orgId: "gss-test-club", name: "GSS Test Golf Club", env: "test" },
  rounds: [{
    code: "GSSX9A", name: "Member–Guest Scramble", outing: true, env: "test", state,
    positions: {
      u1: { lat: 43.0415, lng: -88.0412, hole: 7, acc: 4, ts: now - 8000, ageMs: 8000, fresh: true },
      u3: { lat: 43.0381, lng: -88.0435, hole: 13, acc: 6, ts: now - 120000, ageMs: 120000, fresh: false },
    },
  }],
};
const orgView = {
  ok: true, role: "owner", org: { orgId: "gss-test-club", name: "GSS Test Golf Club", env: "test", plan: "free", branding: { displayName: "GSS Test Golf Club" } },
  members: { me: "owner" },
  events: [{ type: "outing", code: "GSSX9A", name: "Member–Guest Scramble", env: "test", createdAt: now - 95 * 60000 }],
};
const holemap = { available: true, holes: course.map((_, i) => ({ ref: i + 1, greenC: [43.040 + i * 0.0006, -88.045 + i * 0.0005], tee: [43.041 + i * 0.0006, -88.044 + i * 0.0005] })) };

const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const page = await browser.newPage({ viewport: { width: 1380, height: 1040 }, deviceScaleFactor: 2 });
await page.addInitScript(() => { try { localStorage.setItem('gs:account', JSON.stringify({ id: 'me', secret: 's', name: 'Sam' })); } catch (e) {} });
await page.route('**/api/**', (r) => r.fulfill({ json: { ok: true } })); // catch-all first (last match wins)
await page.route('**/api/account/me', (r) => r.fulfill({ json: { orgs: [{ orgId: 'gss-test-club', name: 'GSS Test Golf Club', role: 'owner' }] } }));
await page.route('**/api/org/*/board', (r) => r.fulfill({ json: board }));
await page.route('**/api/org/*/get', (r) => r.fulfill({ json: orgView }));
await page.route('**/api/holemap**', (r) => r.fulfill({ json: holemap }));

await page.goto('http://localhost:8099/#/org', { waitUntil: 'load' }).catch(() => {});
await page.waitForTimeout(1500);

async function shot(name) { await page.screenshot({ path: `${out}/${name}.png` }); console.log('shot', name); }

// Overview (desktop)
await shot('real-overview-desktop');
// Live Course map (desktop)
await page.evaluate(() => { const b = [...document.querySelectorAll('.cm-nav button')].find(x => x.textContent.includes('Live Course')); b && b.click(); });
await page.waitForTimeout(1200);
await shot('real-livecourse-desktop');
// Groups & pace + select a group → detail
await page.evaluate(() => { const b = [...document.querySelectorAll('.cm-lctabs button')].find(x => x.textContent.includes('Groups')); b && b.click(); });
await page.waitForTimeout(400);
await page.evaluate(() => { const row = document.querySelector('.cm-gtable tbody tr'); row && row.click(); });
await page.waitForTimeout(300);
await page.evaluate(() => { const b = [...document.querySelectorAll('.cm-lctabs button')].find(x => x.textContent.includes('Course map')); b && b.click(); });
await page.waitForTimeout(500);
await shot('real-livecourse-detail-desktop');

// Mobile
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(500);
await page.evaluate(() => { const b = [...document.querySelectorAll('.cm-botnav button')].find(x => x.textContent.includes('Live')); b && b.click(); });
await page.waitForTimeout(800);
await shot('real-livecourse-mobile');
await page.evaluate(() => { const b = [...document.querySelectorAll('.cm-botnav button')].find(x => x.textContent.includes('Overview')); b && b.click(); });
await page.waitForTimeout(500);
await shot('real-overview-mobile');

await browser.close();
console.log('done');
