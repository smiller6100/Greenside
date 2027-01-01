// RV2 — a tournament's round is that tournament's card: it cannot also be filed as a league week. (The round screen
// offered "Submit to league" inside a tournament round, and the league accepted the card.) An ordinary round is
// still judged by the league's own rules, and the /api/account/me answer tells a platform owner, and nobody else,
// that they are one (so Course Management can offer the test club to an owner who already has a club).
// Run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/rv2_league_guard_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true }); const base = "http://localhost";
const mk = (extra = {}) => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", durableObjectsPersist: PERSIST,
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1", ...extra },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
import { mkdtempSync, rmSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const PERSIST = mkdtempSync(join(tmpdir(), "rv2lg-"));
let mf = mk(); await mf.ready;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = async (p, a, b, h = {}) => J(await mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) }));
const get = async (p, a) => J(await mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip() } }));
const acct = async (n) => { const d = await post("/api/account/create", null, { name: n }); return { id: d.accountId, secret: d.secret, name: n }; };
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4], SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };

console.log("RV2: a tournament round is not a league card; platform-owner flag");
const OWN = await acct("Sam Owner"), AVA = await acct("Ava Reed"), BEN = await acct("Ben Cole");
const org = (await post("/api/org/create", OWN, { name: "Riverside CC" })).orgId;
const cr = await post(`/api/org/${org}/tournament`, OWN, { cfg: { name: "Club Medal", startsAt: Date.now() + 3600000, course: COURSE, format: "gross", groupSize: 2 } });
const T = cr.code; const adm = (b) => post(`/api/org/${org}/tournament/${T}/admin`, OWN, b);
ok(cr.s === 200 && !!T, `setup: a club tournament (${cr.s} ${T})`);
await adm({ action: "publish" });
for (const g of [AVA, BEN]) await post(`/api/tournament/${T}/register`, g, { name: g.name, hcpIndex: 8 });
await adm({ action: "drawGroups" });
const started = await adm({ action: "start" });
ok(started.ok === true, `setup: the tournament is started (${JSON.stringify(started).slice(0, 120)})`);
const tr = await get(`/api/round/${T}`, AVA); const tst = tr.state || tr;
ok(tr.s === 200 && !!tst.tournament && !tst.lgStart, `its round is a tournament round (${tr.s}, tournament ${JSON.stringify(!!tst.tournament)})`);

const lg = await post("/api/league/create", AVA, { name: "Thursday League", tz: "UTC" });
ok(lg.s === 200 && !!lg.code, `setup: a league (${lg.s})`);
const today = new Date().toISOString().slice(0, 10);
const sub = await post(`/api/league/${lg.code}/submit`, AVA, { roundCode: T, localDate: today });
ok(sub.s === 409 && sub.ok === false && sub.error === "competition_round", `filing the tournament's round with the league is refused: 409 competition_round (${sub.s} ${sub.error})`);
ok(sub.message === "This round belongs to a tournament, so its card can't be filed as a league week.", `and says why (${sub.message})`);
{ const st = await get(`/api/league/${lg.code}/state`, AVA); const filed = (st.events || []).filter((e) => (e.results && Object.keys(e.results).length) || (e.pending && Object.keys(e.pending).length));
  ok(st.s === 200 && filed.length === 0, `nothing was filed in the league (${st.s}, ${filed.length})`); }
// an ordinary round is not caught by the new rule (the league's own rules answer it)
const plain = await post("/api/round", AVA, { name: "Casual", courseName: "Wanaki Golf Course", customCard: { reason: "test scorecard" }, course: PARS.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: 380 })), formats: { gross: true }, players: [{ id: "p1", name: "Ava Reed", hcp: 8 }] });
const sub2 = await post(`/api/league/${lg.code}/submit`, AVA, { roundCode: plain.code, localDate: today });
ok(plain.s === 200 && sub2.error !== "competition_round", `an everyday round is not refused as a competition round (${sub2.s} ${sub2.error || "ok"})`);

// ---- the platform-owner flag on the account's own profile
const me0 = await get("/api/account/me", OWN);
ok(me0.s === 200 && me0.platformOwner === undefined, `an ordinary account is not told it is a platform owner (${JSON.stringify(me0.platformOwner)})`);
await mf.dispose(); mf = mk({ PLATFORM_OWNERS: ` ${OWN.id} , someone-else` }); await mf.ready;
const me1 = await get("/api/account/me", OWN), me2 = await get("/api/account/me", AVA), me3 = await get("/api/account/me", null);
ok(me1.s === 200 && me1.platformOwner === true && Array.isArray(me1.orgs) && me1.orgs.some((o) => o.orgId === org), `the listed owner is told so, with the rest of the profile intact (${me1.s} ${me1.platformOwner}, ${(me1.orgs || []).length} club)`);
ok(me2.s === 200 && me2.platformOwner === undefined, `another account is not (${JSON.stringify(me2.platformOwner)})`);
ok(me3.s === 401, `and nobody signed out learns anything (${me3.s})`);
const tc = await post("/api/org/test-club", AVA, {});
ok(tc.s === 403, `the flag grants nothing: the test-club route still checks the list itself (${tc.s})`);
await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`\nRV2 league guard + owner flag: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
