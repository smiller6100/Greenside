// P5 — full-worker tests for the ranger "contacted" action and org pace settings (real worker/index.ts +
// Organization + GolfRound in workerd). Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/p5_ranger_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mk = (mode) => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: mode, ADMIN_KEY: "k" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = mk("ga");
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b, m = mf) => m.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a, m = mf) => m.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }

console.log("P5 — ranger + pace settings (full worker)");
const A = await acct("Owner");
const org = (await J(await post("/api/org/create", A, { name: "Riverside" }))).orgId;
const M = await member(org, A, "manager"), P = await member(org, A, "proshop"), V = await member(org, A, "viewer");
const X = await acct("Outsider");
const code = (await J(await post(`/api/org/${org}/outing`, A, { name: "Member-Guest", lat: 43, lng: -88, customCard: { reason: "test scorecard" }, players: ["1", "2", "3"].map((g) => ({ id: "g" + g, name: "Golfer " + g, group: g })), course: [{ num: 1, par: 4, si: 1 }] }))).code;
const startsAt = Date.now() - 60 * 60000;
ok((await J(await post(`/api/org/${org}/outing/${code}/schedule`, A, { startsAt, tz: "America/Chicago" }))).ok, "schedule set");

// ---- defaults + board payload ----
let b = await J(await get(`/api/org/${org}/board`, V));
ok(b.ok && b.pace && b.pace.targetMin18 === 255 && b.pace.behindMin === 10, "board carries default pace settings (4h15)");
ok(b.rounds?.[0]?.startsAt === startsAt, "board round carries the scheduled start");
ok(b.ranger && Object.keys(b.ranger).length === 0, "no ranger marks yet");

// ---- ranger permissions ----
ok((await J(await post(`/api/org/${org}/ranger`, V, { code, group: "2", action: "contacted" }))).s === 403, "viewer cannot mark a group contacted");
ok((await J(await post(`/api/org/${org}/ranger`, X, { code, group: "2", action: "contacted" }))).s === 403, "non-member cannot mark a group contacted");
ok((await J(await post(`/api/org/${org}/ranger`, null, { code, group: "2", action: "contacted" }))).s === 401, "unauthenticated is refused");
const t0 = Date.now();
const r1 = await J(await post(`/api/org/${org}/ranger`, P, { code, group: "2", action: "contacted" }));
ok(r1.ok && r1.key === `${code}:2` && r1.mark?.by === P.id && r1.mark.at >= t0, "pro-shop marks group 2 contacted (server timestamp + actor recorded)");
ok((await J(await post(`/api/org/${org}/ranger`, M, { code: code.toLowerCase(), group: "3", action: "contacted" }))).ok, "manager may mark too (code case-insensitive)");
b = await J(await get(`/api/org/${org}/board`, V));
ok(b.ranger?.[`${code}:2`]?.by === P.id && b.ranger?.[`${code}:3`], "marks visible on the board (viewer can read)");
ok((await J(await post(`/api/org/${org}/ranger`, P, { code, group: "2", action: "clear" }))).ok, "pro-shop clears the mark");
b = await J(await get(`/api/org/${org}/board`, A));
ok(!b.ranger?.[`${code}:2`] && b.ranger?.[`${code}:3`], "cleared mark gone; other mark kept");

// ---- validation + isolation ----
ok((await J(await post(`/api/org/${org}/ranger`, P, { code, group: "2", action: "nuke" }))).ok === false, "unknown action refused");
ok((await J(await post(`/api/org/${org}/ranger`, P, { code, group: "<script>", action: "contacted" }))).ok === false, "malformed group refused");
const org2 = (await J(await post("/api/org/create", X, { name: "Other club" }))).orgId;
const code2 = (await J(await post(`/api/org/${org2}/outing`, X, { name: "Theirs", lat: 44, lng: -89 }))).code;
ok((await J(await post(`/api/org/${org}/ranger`, P, { code: code2, group: "1", action: "contacted" }))).s === 404, "cannot mark another org's outing through this org");
ok((await J(await post(`/api/org/${org2}/ranger`, P, { code: code2, group: "1", action: "contacted" }))).s === 403, "cannot act in an org you are not a member of");
const b2 = await J(await get(`/api/org/${org2}/board`, X));
ok(b2.ok && Object.keys(b2.ranger || {}).length === 0, "other org's board carries no marks from this org");

// ---- pace settings ----
ok((await J(await post(`/api/org/${org}/pace-settings`, P, { targetMin18: 240 }))).s === 403, "pro-shop cannot change pace targets");
ok((await J(await post(`/api/org/${org}/pace-settings`, V, { targetMin18: 240 }))).s === 403, "viewer cannot change pace targets");
const ps = await J(await post(`/api/org/${org}/pace-settings`, M, { targetMin18: 240, behindMin: 999, stackGroups: 3, tightGapMin: 8, teeIntervalMin: 9 }));
ok(ps.ok && ps.pace.targetMin18 === 240 && ps.pace.behindMin === 45 && ps.pace.stackGroups === 3, "manager sets pace targets (clamped server-side)");
b = await J(await get(`/api/org/${org}/board`, P));
ok(b.pace.targetMin18 === 240 && b.pace.teeIntervalMin === 9, "board reflects saved pace targets");

// ---- env gating: course management disabled -> 503 ----
const off = mk("off"); await off.ready;
ok((await off.dispatchFetch(`${base}/api/org/${org}/ranger`, { method: "POST", headers: { ...auth(P), "content-type": "application/json" }, body: "{}" })).status === 503, "ranger route gated by COURSE_MGMT");
await off.dispose();

await mf.dispose();
console.log(`P5 ranger + pace settings: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
