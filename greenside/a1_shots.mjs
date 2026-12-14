import pkg from '/opt/npm-tools/node_modules/playwright/index.js';
const { chromium } = pkg;
import fs from 'fs';
const out = '/home/claude/design/shots'; fs.mkdirSync(out, { recursive: true });
const now = Date.now();
const course = Array.from({ length: 18 }, () => ({ par: 4 }));
const scores = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, 4]));
const players = [
  { id: 'u1', name: 'Alex Rivera', hcp: 8, group: 'A' }, { id: 'u2', name: 'Sam Dolan', hcp: 12, group: 'A' },
  { id: 'u3', name: 'Jo Park', hcp: 15, group: 'B' }, { id: 'u4', name: 'Tim Nguyen', hcp: 20, group: 'B' },
];
const orgView = {
  ok: true, role: 'owner', org: { orgId: 'gss-test-club', name: 'GSS Test Golf Club', env: 'test', plan: 'free', branding: { displayName: 'GSS Test Golf Club' } },
  members: { me: 'owner' },
  events: [
    { type: 'outing', code: 'GSSX9A', name: 'Member–Guest Scramble', env: 'test', createdAt: now - 95 * 60000, startsAt: now + 2 * 86400000, tz: 'America/Chicago' },
    { type: 'outing', code: 'SAT4PM', name: 'Saturday Skins', env: 'test', createdAt: now - 3 * 86400000 },
  ],
};
const detail = {
  ok: true, role: 'owner', canManageEvents: true, gps: { available: true, golfers: 1, groups: 1 },
  outing: {
    code: 'GSSX9A', name: 'Member–Guest Scramble', orgId: 'gss-test-club', env: 'test', outing: true,
    courseName: 'Riverside GC', courseWhere: null, lat: 43.041, lng: -88.041, courseKey: '43.0410,-88.0410',
    teeName: 'White', formats: { net: true }, handicapMode: 'perHole',
    teamMode: null, teamScores: {}, teams: [], sixesMode: null, wolf: {},
    players, scores: { u1: scores(7), u2: scores(7), u3: scores(5) },
    holes: course.map((_, i) => ({ num: i + 1, par: 4, si: i + 1 })), holeCount: 18,
    createdAt: now - 95 * 60000, schedule: { startsAt: now + 2 * 86400000, tz: 'America/Chicago' },
  },
};

const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const page = await browser.newPage({ viewport: { width: 1380, height: 1040 }, deviceScaleFactor: 2 });
await page.addInitScript(() => { try { localStorage.setItem('gs:account', JSON.stringify({ id: 'me', secret: 's', name: 'Sam' })); } catch (e) {} });
await page.route('**/api/**', (r) => r.fulfill({ json: { ok: true } }));
await page.route('**/api/account/me', (r) => r.fulfill({ json: { orgs: [{ orgId: 'gss-test-club', name: 'GSS Test Golf Club', role: 'owner' }] } }));
await page.route('**/api/org/*/board', (r) => r.fulfill({ json: { ok: true, org: orgView.org, rounds: [] } }));
await page.route('**/api/org/*/get', (r) => r.fulfill({ json: orgView }));
await page.route('**/api/org/*/outing/*/detail', (r) => r.fulfill({ json: detail }));
await page.route('**/api/org/*/outing/*/schedule', (r) => r.fulfill({ json: { ok: true, startsAt: detail.outing.schedule.startsAt, tz: 'America/Chicago' } }));
await page.route('**/api/holemap**', (r) => r.fulfill({ json: { available: false, holes: [] } }));

async function shot(name) { await page.screenshot({ path: `${out}/${name}.png` }); console.log('shot', name); }

// Outings list (tappable cards) — desktop
await page.goto('http://localhost:8099/#/org', { waitUntil: 'load' }).catch(() => {});
await page.waitForTimeout(1400);
await page.evaluate(() => { const b = [...document.querySelectorAll('.cm-nav button')].find(x => x.textContent.includes('Outings')); b && b.click(); });
await page.waitForTimeout(500);
await shot('a1-outings-list-desktop');

// Outing detail — deep link, desktop
await page.goto('http://localhost:8099/#/org/outing/gss-test-club/GSSX9A', { waitUntil: 'load' }).catch(() => {});
await page.waitForTimeout(1500);
await shot('a1-detail-desktop');

// Schedule edit open — desktop
await page.evaluate(() => { const b = [...document.querySelectorAll('.od-grid .cm-btn')].find(x => /Edit|Set/.test(x.textContent)); b && b.click(); });
await page.waitForTimeout(500);
await shot('a1-detail-schedule-edit');

// Tablet
await page.setViewportSize({ width: 834, height: 1112 });
await page.goto('http://localhost:8099/#/org/outing/gss-test-club/GSSX9A', { waitUntil: 'load' }).catch(() => {});
await page.reload({ waitUntil: 'load' }).catch(() => {});
await page.waitForTimeout(1200);
await shot('a1-detail-tablet');

// Mobile widths required by the review
for (const w of [430, 390, 375, 320]) {
  await page.setViewportSize({ width: w, height: 860 });
  await page.goto('http://localhost:8099/#/org/outing/gss-test-club/GSSX9A', { waitUntil: 'load' }).catch(() => {});
  await page.reload({ waitUntil: 'load' }).catch(() => {});
  await page.waitForTimeout(1100);
  await shot(`a1-detail-mobile-${w}`);
  // horizontal-overflow check
  const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  console.log(`  width ${w}: horizontalOverflow=${over}`);
}

await browser.close();
console.log('done');
