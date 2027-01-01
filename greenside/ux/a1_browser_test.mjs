// Stage A.1 — real browser interaction test (Playwright). Covers the OutingDetail lifecycle across two
// 20s polling cycles: (1) an open schedule edit is NOT clobbered by a background refresh, (2) a staff
// member revoked while the page is open is shown "denied" on the next poll. The built app (dist/) is served from a
// free port; every API answer is canned here.
import { blockProductionAll } from "./p12_netguard.mjs";
import pkg from '/opt/npm-tools/node_modules/playwright/index.js';
import { createServer } from 'node:http'; import { readFileSync, existsSync } from 'node:fs'; import { extname, join } from 'node:path';
const { chromium } = pkg;
const DIST = join(process.cwd(), 'dist'), types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
const server = createServer((req, res) => { const u = req.url.split('?')[0]; let f = join(DIST, u === '/' ? 'index.html' : u); if (!existsSync(f)) f = join(DIST, 'index.html'); res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f)); });
await new Promise((r) => server.listen(0, '127.0.0.1', r)); const ORIGIN = `http://127.0.0.1:${server.address().port}`;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  FAIL:', m); } };

const now = Date.now();
const course = Array.from({ length: 18 }, () => ({ par: 4 }));
const sc = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, 4]));
const players = [{ id: 'u1', name: 'Alex Rivera', hcp: 8, group: 'A' }, { id: 'u2', name: 'Sam Dolan', hcp: 12, group: 'A' }, { id: 'u3', name: 'Jo Park', hcp: 15, group: 'B' }];
const mkDetail = (name) => ({
  ok: true, role: 'owner', canManageEvents: true, gps: { available: true, golfers: 0, groups: 0 },
  outing: { code: 'GSSX9A', name, orgId: 'gss-test-club', env: 'test', outing: true, courseName: 'Riverside GC', lat: 43.041, lng: -88.041, courseKey: '43.0410,-88.0410', teeName: 'White', formats: { net: true }, handicapMode: 'perHole', teamMode: null, teamScores: {}, teams: [], sixesMode: null, wolf: {}, players, scores: { u1: sc(7), u2: sc(7), u3: sc(5) }, holes: course.map((_, i) => ({ num: i + 1, par: 4, si: i + 1 })), holeCount: 18, createdAt: now, schedule: { startsAt: null, tz: null } },
});
const orgView = { ok: true, role: 'owner', org: { orgId: 'gss-test-club', name: 'GSS Test Golf Club', env: 'test', plan: 'free', branding: {} }, members: { me: 'owner' }, events: [{ type: 'outing', code: 'GSSX9A', name: 'Member–Guest Scramble', env: 'test', createdAt: now }] };

// mutable mock state we flip mid-test
const S = { mode: 'ok', name: 'Member–Guest Scramble' };

const browser = await blockProductionAll(await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch()));
const page = await browser.newPage({ viewport: { width: 1200, height: 1000 } });
await page.addInitScript(() => { try { localStorage.setItem('gs:account', JSON.stringify({ id: 'me', secret: 's', name: 'Sam' })); } catch (e) {} });
await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
await page.route('**/api/**', (r) => r.fulfill({ json: { ok: true } }));
await page.route('**/api/account/me', (r) => r.fulfill({ json: { orgs: [{ orgId: 'gss-test-club', name: 'GSS Test Golf Club', role: 'owner' }] } }));
await page.route('**/api/org/*/board', (r) => r.fulfill({ json: { ok: true, org: orgView.org, rounds: [] } }));
await page.route('**/api/org/*/get', (r) => r.fulfill({ json: orgView }));
await page.route('**/api/org/*/outing/*/detail', (r) => {
  if (S.mode === 'denied') return r.fulfill({ status: 403, json: { ok: false, error: 'forbidden' } });
  return r.fulfill({ json: mkDetail(S.name) });
});
await page.route('**/api/holemap**', (r) => r.fulfill({ json: { available: false, holes: [] } }));

async function run() {
  console.log('Stage A.1 — browser interaction (2 polling cycles)');
  await page.goto(ORIGIN + '/#/org/outing/gss-test-club/GSSX9A', { waitUntil: 'load' });
  await page.waitForTimeout(1600);
  const title1 = await page.textContent('.od-top h2').catch(() => '');
  ok((title1 || '').includes('Member'), 'detail page loads the outing');
  ok(await page.$('.od-lb') != null || (await page.textContent('.cm-panel')).length > 0, 'leaderboard/roster content present');

  // Open schedule edit, type values
  await page.evaluate(() => { const b = [...document.querySelectorAll('.od-grid .cm-btn')].find(x => /Edit|Set/.test(x.textContent)); b && b.click(); });
  await page.waitForTimeout(400);
  await page.fill('input[type="datetime-local"]', '2027-07-01T09:00').catch(() => {});
  await page.fill('.cm-field input.cm-input:not([type="datetime-local"])', 'America/Chicago').catch(() => {});

  // Flip the background data, then wait past ONE 20s poll cycle. The edit must survive (refresh paused).
  S.name = 'CHANGED IN BACKGROUND';
  console.log('  waiting ~22s (poll cycle 1, editing open)…');
  await page.waitForTimeout(22000);
  const stillEditing = await page.$('input[type="datetime-local"]') != null;
  const val = stillEditing ? await page.inputValue('input[type="datetime-local"]') : '';
  ok(stillEditing && val === '2027-07-01T09:00', 'an open schedule edit is NOT clobbered by a background refresh');
  const titleMid = await page.textContent('.od-top h2').catch(() => '');
  ok(!(titleMid || '').includes('CHANGED'), 'background change did not overwrite the page while editing');

  // Revoke access WHILE THE EDITOR IS STILL OPEN; the next poll must revalidate authorization (even
  // during editing), drop the data, and close the editor → denied.
  S.mode = 'denied';
  console.log('  waiting ~22s (poll cycle 2, access revoked WITH editor open)…');
  await page.waitForTimeout(22000);
  const stillEditing2 = await page.$('input[type="datetime-local"]') != null;
  const bodyText = await page.textContent('.cm-content').catch(() => '');
  ok(/don't have access|access changed/i.test(bodyText || ''), 'revoked staff with the editor OPEN is shown denied on the next poll');
  ok(!stillEditing2, 'the schedule editor is closed when access is revoked');

  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); server.close();
  process.exit(fail ? 1 : 0);
}
run().catch((e) => { console.error(e); process.exit(1); });
