// COURSE-COMP — golfer-organized vs course-organized competitions, full worker (real worker/index.ts + Organization +
// League + CupEvent + GolfRound + UserProfile in workerd):
//   A. pure decision (facilityAuth): private refused whatever the course; other facility; role; env; migration default
//   B. PRIVATE league / Ryder Cup / tournament played at Lakeside: Lakeside staff see none of them, get no console, no
//      admin route; spoofed facility owner markers on the public create routes are ignored
//   C. CLUB league: created by Lakeside staff through Course Management, runs on the SAME League engine (season,
//      weekly event, roster) with the console credential; pro-shop / viewer / another club / a golfer refused
//   D. CLUB Ryder Cup: same CupEvent engine; console credential drives the commissioner socket; refusals as above
//   E. revocation: a revoked manager's earlier credential stops working (rotated); remaining staff re-open
//   F. direct API bypass attempts (body orgId/actorId/owner injection, organize on a club tournament, index spoof)
//   G. pilot: private tournaments stay test-environment gated; GSS Test Golf Club competitions are TEST-env and never
//      reachable from a production club
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   npx esbuild worker/facilityAuth.ts --bundle --format=esm --outfile=facauth_bundle.mjs && node worker/coursecomp_test.mjs
import mfpkg from "miniflare";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const PERSIST = mkdtempSync(join(tmpdir(), "coursecomp-"));
const mk = (mode, extra = {}) => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: mode, ADMIN_KEY: "k", TEST_MODE: "1", ...extra }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk("ga");
await mf.ready;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
// Lakeside's own course — the private events below are PLAYED here, which must give Lakeside nothing.
const LAKESIDE = { customCard: { reason: "club card" }, id: "lake1", name: "Lakeside Golf Club", where: "Lakeside, WI", lat: 43.1, lng: -88.1, teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
const CUPCOURSE = { name: "Lakeside Golf Club", where: "Lakeside, WI", lat: 43.1, lng: -88.1, holes: PARS.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: 380 })) };
const orgEvents = async (org, a) => (await J(await get(`/api/org/${org}/get`, a))).events || [];
const comps = async (org, a) => J(await get(`/api/org/${org}/competitions`, a));
const cupState = async (code) => J(await get(`/api/cup/${code}`, null));
async function cupSock(code) {
  const res = await mf.dispatchFetch(`${base}/api/cup/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; ws.accept(); const msgs = []; ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch { /* */ } }); await sleep(20);
  return { msgs, send: (o) => ws.send(JSON.stringify(o)), close: () => { try { ws.close(); } catch { /* */ } } };
}
// P10-G: a staff grant is honoured only on a socket that proved the grant's own account ("staffHello", as the SPA does
// on connect). `a` = the staff member presenting the grant; the hello's reply (staff state or a denial) is awaited.
async function cupRename(code, token, name, a = null) {
  const c = await cupSock(code);
  if (a) { const n0 = c.msgs.length; c.send({ type: "staffHello", token, acctId: a.id, acctSecret: a.secret }); const t0 = Date.now(); while (!c.msgs.slice(n0).some((m) => m.type === "state" || m.type === "denied") && Date.now() - t0 < 3000) await sleep(15); }
  c.send({ type: "meta", token, name }); await sleep(120); c.close(); return (await cupState(code)).name === name;
}
// [COMMISH] test wiring: a league its creator made SIGNED IN is governed by commissioner accounts (the device secret alone
// is no longer admin), so calls for the golfer's private league also carry the golfer's account (optional `a`).
const leagueAdmin = (code, secret, body, a = null) => post(`/api/league/${code}/admin`, a, body, { "x-league-admin": secret || "" }).then(J);
const leagueState = (code, secret, a = null) => get(`/api/league/${code}/state`, a, { "x-league-admin": secret || "" }).then(J);

console.log("COURSE-COMP: golfer-organized vs course-organized competitions (full worker)");

// ================================================================ A. pure decision
const FA = await import(process.cwd() + "/facauth_bundle.mjs");
{
  const fac = FA.facilityOwner("o_lake"), priv = FA.golferOwner("k:abc");
  const mgr = { role: "manager", env: "prod" }, pro = { role: "proshop", env: "prod" }, view = { role: "viewer", env: "prod" };
  ok(FA.facilityStaffDecision(fac, "o_lake", "prod", mgr, "manageEvents").ok, "A: club event + manager of that club = authorized");
  ok(FA.facilityStaffDecision(priv, "o_lake", "prod", mgr, "manageEvents").error === "private-event", "A: a private event is refused to the club's manager");
  ok(FA.facilityStaffDecision(fac, "o_hill", "prod", mgr, "manageEvents").error === "other-facility", "A: another club's event is refused");
  ok(FA.facilityStaffDecision(fac, "o_lake", "prod", pro, "manageEvents").error === "forbidden", "A: pro-shop cannot manage");
  ok(FA.facilityStaffDecision(fac, "o_lake", "prod", view, "manageEvents").error === "forbidden", "A: viewer cannot manage");
  ok(FA.facilityStaffDecision(fac, "o_lake", "prod", null, "manageEvents").error === "not-a-member", "A: a non-member is refused");
  ok(FA.facilityStaffDecision(fac, "o_lake", "test", mgr, "manageEvents").error === "env", "A: a test-env event is refused to a production club's staff (isolation)");
  ok(FA.organizerAuthorized(true, null) && FA.organizerAuthorized(false, { ok: true }) && !FA.organizerAuthorized(false, { ok: false }), "A: commissioner OR facility composition");
  // migration defaults: existing records keep their CURRENT ownership
  ok(FA.ownerOf("league", { name: "Old league" }).kind === "golfer", "A: an existing league (no marker) stays golfer-organized");
  ok(FA.ownerOf("cup", {}).kind === "golfer", "A: an existing Cup (no marker) stays golfer-organized");
  ok(FA.ownerOf("tournament", { orgId: "o_lake" }).kind === "facility" && FA.ownerOf("tournament", { orgId: "o_lake" }).facilityId === "o_lake", "A: an existing club tournament stays the club's");
  ok(FA.normOwner({ kind: "facility", facilityId: "bad id!" }).kind === "golfer", "A: a malformed facility marker never yields facility rights");
  const k = await FA.organizerKey("acct_1");
  ok(k.startsWith("k:") && !k.includes("acct_1") && FA.golferOrganizer(FA.golferOwner(k), k) && !FA.golferOrganizer(FA.golferOwner(k), await FA.organizerKey("acct_2")), "A: organizer key is one-way and account-specific");
  ok(JSON.stringify(FA.publicOwner(FA.golferOwner(k))) === '{"kind":"golfer"}', "A: the public owner view never carries the organizer key");
}

// ================================================================ setup: two clubs + golfers
const OWN = await acct("Olive Owner");
const LAKE = (await J(await post("/api/org/create", OWN, { name: "Lakeside GC" }))).orgId;
const MGR = await member(LAKE, OWN, "manager");
const ADM = await member(LAKE, OWN, "admin");
const PRO = await member(LAKE, OWN, "proshop");
const VIEW = await member(LAKE, OWN, "viewer");
const OWN2 = await acct("Hank Hilltop");
const HILL = (await J(await post("/api/org/create", OWN2, { name: "Hilltop CC" }))).orgId;
const MGR2 = await member(HILL, OWN2, "manager");
const GOLF = await acct("Gail Golfer");
const GOLF2 = await acct("Gus Golfer");
ok(LAKE && HILL && LAKE !== HILL, "two clubs created");

// ================================================================ B. private events played at Lakeside
// B1 private league (public route) — a spoofed facility owner is ignored
const pl = await J(await post("/api/league/create", GOLF, { name: "Friday Skins", owner: { kind: "facility", facilityId: LAKE }, env: "test" }));
ok(pl.ok && pl.code && pl.adminSecret, "B: golfer creates a private league");
const plInfo = await J(await get(`/api/league/${pl.code}/info`, null));
ok(plInfo.owner?.kind === "golfer", "B: private league is golfer-organized (spoofed facility marker ignored)");
let r = await J(await post(`/api/org/${LAKE}/league/${pl.code}/console`, MGR, {}));
ok(r.s === 403 && r.error === "private-event" && !r.adminSecret, "B: Lakeside manager gets no console for a private league");
r = await J(await post(`/api/org/${LAKE}/league/${pl.code}/console`, OWN, {}));
ok(r.s === 403 && !r.adminSecret, "B: even Lakeside's owner gets no console for a private league");
ok((await leagueAdmin(pl.code, pl.adminSecret, { op: "season.save", season: { name: "2026", start: "2026-04-01", end: "2026-09-30", format: "net" } }, GOLF)).ok, "B: the golfer still runs their own league (engine unchanged)");

// B2 private Ryder Cup at Lakeside's course — spoofed owner/env ignored
const pc = await J(await post("/api/cup/create", GOLF, { name: "Lads Cup", course: CUPCOURSE, owner: { kind: "facility", facilityId: LAKE }, env: "test" }));
ok(pc.code && pc.adminToken, "B: golfer creates a private Ryder Cup at Lakeside's course");
r = await J(await post(`/api/org/${LAKE}/cup/${pc.code}/console`, MGR, {}));
ok(r.s === 403 && r.error === "private-event" && !r.adminToken, "B: Lakeside manager gets no console for the private Cup");
ok(await cupRename(pc.code, pc.adminToken, "Lads Cup 2026"), "B: the golfer remains the Cup's commissioner");
const pcOwner = await J(await mf.getDurableObjectNamespace("CUP_EVENT").then((ns) => ns.get(ns.idFromName(pc.code)).fetch("https://do/__owner", { method: "POST", body: "{}" })));
ok(pcOwner.owner?.kind === "golfer" && pcOwner.adminToken === "" && pcOwner.env === "prod", "B: private Cup record: golfer owner, prod env, credential never released by the owner read");

// B3 private tournament at Lakeside's course
ok((await J(await get("/api/tournaments/private", GOLF))).enabled === true, "B: private tournaments available where tournaments are open (ga)");
ok((await J(await post("/api/tournaments/private", null, { cfg: { name: "x" } }))).s === 401, "B: private tournament needs a signed-in golfer");
const pt = await J(await post("/api/tournaments/private", GOLF, { cfg: { name: "Buddies Open", startsAt: Date.now() + 86400000, course: LAKESIDE, checkin: "off" }, lat: 43.1, lng: -88.1, orgId: LAKE, owner: { kind: "facility", facilityId: LAKE } }));
ok(pt.ok && pt.code && pt.owner?.kind === "golfer", "B: golfer creates a private tournament at Lakeside's course");
let tv = await J(await get(`/api/tournament/${pt.code}`, GOLF));
ok(tv.ok && tv.canManage === true && tv.organizer === true && tv.owner?.kind === "golfer" && tv.orgId === null, "B: organizer sees Manage; owner golfer; no club");
ok(!JSON.stringify(await J(await get(`/api/tournament/${pt.code}`, null))).includes(GOLF.id), "B: the organizer's account id is not in the public event view");
const rs = await J(await get(`/api/round/${pt.code}`, null));
ok(!JSON.stringify(rs).includes(GOLF.id), "B: the organizer's account id is not in the public round state");
tv = await J(await get(`/api/tournament/${pt.code}`, MGR));
ok(tv.ok && !tv.canManage && !tv.role && !tv.organizer, "B: Lakeside manager has no role / Manage on the private tournament");
r = await J(await post(`/api/org/${LAKE}/tournament/${pt.code}/admin`, MGR, { action: "publish" }));
ok(r.s === 403, "B: Lakeside manager refused on the club admin route");
r = await J(await post(`/api/tournament/${pt.code}/organize`, MGR, { action: "publish" }));
ok(r.s === 403 && r.error === "not-organizer", "B: Lakeside manager refused on the organizer route");
r = await J(await post(`/api/tournament/${pt.code}/organize`, GOLF2, { action: "publish" }));
ok(r.s === 403 && r.error === "not-organizer", "B: another golfer refused on the organizer route");
r = await J(await post(`/api/tournament/${pt.code}/organize`, GOLF, { action: "publish" }));
ok(r.ok, "B: organizer publishes (same tournament engine)");
for (const [i, g] of [GOLF2, MGR].entries()) { const rr = await J(await post(`/api/tournament/${pt.code}/register`, g, { name: g.name, hcpIndex: 8 + i })); ok(rr.ok, "B: golfer registers into the private tournament " + i); }
r = await J(await post(`/api/tournament/${pt.code}/organize`, GOLF, { action: "drawGroups", order: "registration" }));
ok(r.ok, "B: organizer draws groups");
r = await J(await post(`/api/tournament/${pt.code}/organize`, GOLF, { action: "start" }));
ok(r.ok, "B: organizer starts the event");
tv = await J(await get(`/api/tournament/${pt.code}`, GOLF));
ok(["in_progress", "resumed"].includes(tv.status) && (tv.boards || tv.board || tv.field), "B: private tournament live with a board");
// course-managed lists never include any of the three private events
const lakeEv = await orgEvents(LAKE, OWN);
ok(![pl.code, pc.code, pt.code].some((c) => lakeEv.some((e) => e.code === c)), "B: none of the private events is in Lakeside's event index");
let cl = await comps(LAKE, OWN);
ok(cl.ok && !cl.competitions.some((c) => [pl.code, pc.code].includes(c.code)), "B: Lakeside's competitions list holds no private event");

// ================================================================ C. club league
r = await J(await post(`/api/org/${LAKE}/league`, PRO, { name: "Nope" }));
ok(r.s === 403 && r.error === "forbidden", "C: pro-shop cannot create a club league");
r = await J(await post(`/api/org/${LAKE}/league`, GOLF, { name: "Nope" }));
ok(r.s === 403 && r.error === "not-a-member", "C: a golfer cannot create a club league");
r = await J(await post(`/api/org/${LAKE}/league`, null, { name: "Nope" }));
ok(r.s === 401, "C: signed-out create refused");
const cLg = await J(await post(`/api/org/${LAKE}/league`, MGR, { name: "Tuesday Men's League", tz: "America/Chicago", owner: { kind: "golfer" }, env: "test" }));
ok(cLg.ok && cLg.code && cLg.adminSecret && cLg.env === "prod", "C: manager creates a club league (env from the club, body owner/env ignored)");
ok((await J(await get(`/api/league/${cLg.code}/info`, null))).owner?.kind === "facility", "C: club league carries the facility owner marker");
ok((await orgEvents(LAKE, OWN)).some((e) => e.type === "league" && e.code === cLg.code), "C: club league is in Lakeside's index");
// same engine, driven by the console credential
const conM = await J(await post(`/api/org/${LAKE}/league/${cLg.code}/console`, MGR, {}));
// FACSEC8: corrected — P7 asserted the console returned the league's SHARED secret (the defect under review); each
// staff open now returns that account's own grant, never the creator's / the event's credential.
ok(conM.ok && conM.adminSecret && conM.adminSecret.startsWith("fsg_") && conM.adminSecret !== cLg.adminSecret, "C: manager opens the console (own per-staff grant, not a shared credential)");
const conA = await J(await post(`/api/org/${LAKE}/league/${cLg.code}/console`, ADM, {}));
ok(conA.ok && conA.adminSecret, "C: another Lakeside event manager (admin) opens the console");
ok((await J(await post(`/api/org/${LAKE}/league/${cLg.code}/console`, PRO, {}))).error === "forbidden", "C: pro-shop refused the console");
ok((await J(await post(`/api/org/${LAKE}/league/${cLg.code}/console`, VIEW, {}))).error === "forbidden", "C: viewer refused the console");
ok((await J(await post(`/api/org/${LAKE}/league/${cLg.code}/console`, MGR2, {}))).error === "not-a-member", "C: Hilltop's manager refused via Lakeside's route");
ok((await J(await post(`/api/org/${HILL}/league/${cLg.code}/console`, MGR2, {}))).error === "other-facility", "C: Hilltop's manager refused via Hilltop's route");
ok((await J(await post(`/api/org/${LAKE}/league/${cLg.code}/console`, GOLF, {}))).error === "not-a-member", "C: a golfer refused the console");
// CTX9 correction: a staff grant is presented by its own account (the SPA always sends the signed-in account); before CTX9 these calls sent it with no account, which only worked because the grant was a bearer token.
let la = await leagueAdmin(cLg.code, conM.adminSecret, { op: "season.save", season: { name: "Summer 2026", start: "2026-05-01", end: "2026-08-31", format: "net" } }, MGR);
ok(la.ok, "C: season set up through the SAME league admin endpoint");
let ls = await leagueState(cLg.code, conM.adminSecret, MGR);
const seasonId = ls.seasons?.[0]?.id;
ok(seasonId && ls.role === "admin", "C: league state shows the season and admin view");
la = await leagueAdmin(cLg.code, conM.adminSecret, { op: "event.save", event: { seasonId, date: "2026-05-05", holes: 18, name: "Week 1" } }, MGR);
ok(la.ok, "C: weekly event scheduled");
la = await leagueAdmin(cLg.code, conM.adminSecret, { op: "member.save", member: { name: "Ann Archer", hcp: 9 } }, MGR);
ok(la.ok, "C: roster member added");
cl = await comps(LAKE, VIEW);
const lrow = cl.competitions?.find((c) => c.code === cLg.code);
ok(cl.ok && lrow && lrow.summary?.seasons === 1 && lrow.summary?.events === 1 && cl.canManage === false, "C: competitions list (viewer) shows the club league with its status; viewer not a manager");
ok(!JSON.stringify(cl).includes(cLg.adminSecret), "C: the list never carries the organizer credential");
ok((await comps(LAKE, GOLF)).s === 403, "C: a golfer cannot list a club's competitions");
ok((await comps(LAKE, MGR2)).s === 403, "C: another club's manager cannot list Lakeside's competitions");

// ================================================================ D. club Ryder Cup
r = await J(await post(`/api/org/${LAKE}/cup`, VIEW, { cfg: { name: "Nope" } }));
ok(r.s === 403, "D: viewer cannot create a club Ryder Cup");
const cCup = await J(await post(`/api/org/${LAKE}/cup`, MGR, { cfg: { name: "Club Cup", method: "full", teams: { A: { name: "Members" }, B: { name: "Juniors" } }, course: CUPCOURSE, roster: [{ id: "x", name: "Injected" }], owner: { kind: "golfer" } } }));
ok(cCup.ok && cCup.code && cCup.adminToken, "D: manager creates a club Ryder Cup");
let cs = await cupState(cCup.code);
ok(cs.name === "Club Cup" && cs.teams?.A?.name === "Members" && (cs.roster || []).length === 0, "D: same Cup engine; injected roster ignored");
const cupOwnerRec = await J(await mf.getDurableObjectNamespace("CUP_EVENT").then((ns) => ns.get(ns.idFromName(cCup.code)).fetch("https://do/__owner", { method: "POST", body: "{}" })));
ok(cupOwnerRec.owner?.kind === "facility" && cupOwnerRec.owner?.facilityId === LAKE, "D: club Cup carries the facility owner marker");
const conC = await J(await post(`/api/org/${LAKE}/cup/${cCup.code}/console`, ADM, {}));
ok(conC.ok && conC.adminToken && conC.adminToken.startsWith("fsg_") && conC.adminToken !== cCup.adminToken, "D: admin opens the Cup console (own per-staff grant; FACSEC8 corrected)");
ok(await cupRename(cCup.code, conC.adminToken, "Club Cup 2026", ADM), "D: the console credential drives the commissioner socket");
ok((await J(await post(`/api/org/${LAKE}/cup/${cCup.code}/console`, PRO, {}))).error === "forbidden", "D: pro-shop refused the Cup console");
ok((await J(await post(`/api/org/${HILL}/cup/${cCup.code}/console`, OWN2, {}))).error === "other-facility", "D: Hilltop's owner refused");
ok((await J(await post(`/api/org/${LAKE}/cup/${cCup.code}/console`, GOLF, {}))).error === "not-a-member", "D: a golfer refused");
ok(!(await cupRename(cCup.code, "wrong-token-123456", "Hijack")), "D: a guessed token is not a commissioner");
cl = await comps(LAKE, MGR);
const crow = cl.competitions?.find((c) => c.code === cCup.code);
ok(crow && crow.type === "cup" && crow.summary?.teams?.A?.name === "Members" && crow.summary?.phase && cl.canManage === true, "D: competitions list shows the club Cup with its phase");

// ================================================================ E. revocation
// FACSEC8: corrected — P7 used the ADMIN's copy of the shared Cup credential to show the revoked MANAGER lost access
// (only true because one credential was shared). The revoked manager's OWN Cup grant is what must stop working.
const conMC = await J(await post(`/api/org/${LAKE}/cup/${cCup.code}/console`, MGR, {}));
ok(conMC.ok && await cupRename(cCup.code, conMC.adminToken, "Club Cup by MGR", MGR), "E: manager's own Cup grant works before revocation");
const before = conM.adminSecret, beforeCup = conMC.adminToken;
ok((await J(await post(`/api/org/${LAKE}/revoke`, OWN, { accountId: MGR.id }))).ok, "E: owner revokes the manager");
ok((await J(await post(`/api/org/${LAKE}/league/${cLg.code}/console`, MGR, {}))).error === "not-a-member", "E: revoked manager refused the console");
la = await leagueAdmin(cLg.code, before, { op: "event.save", event: { seasonId, date: "2026-05-12", holes: 18 } }, MGR);
ok(!la.ok, "E: revoked manager's earlier league grant no longer works");
ok(!(await cupRename(cCup.code, beforeCup, "Revoked rename", MGR)), "E: revoked manager's earlier Cup grant no longer works");
ok(await cupRename(cCup.code, conC.adminToken, "Club Cup by ADM", ADM), "E: the remaining admin's own grant is unaffected by another member's revocation");
const conA2 = await J(await post(`/api/org/${LAKE}/league/${cLg.code}/console`, ADM, {}));
ok(conA2.ok && conA2.adminSecret && conA2.adminSecret !== before, "E: remaining staff re-open the console with the new credential");
ok((await leagueAdmin(cLg.code, conA2.adminSecret, { op: "event.save", event: { seasonId, date: "2026-05-12", holes: 18, name: "Week 2" } }, ADM)).ok, "E: the new credential works");
ok((await leagueAdmin(pl.code, pl.adminSecret, { op: "event.save", event: { seasonId: (await leagueState(pl.code, pl.adminSecret, GOLF)).seasons[0].id, date: "2026-05-01", holes: 18 } }, GOLF)).ok, "E: the private league's credential was never rotated");
// demotion of an event manager to pro-shop rotates too
const MGR3 = await member(LAKE, OWN, "manager");
const con3 = await J(await post(`/api/org/${LAKE}/cup/${cCup.code}/console`, MGR3, {}));
ok(con3.ok, "E: a new manager opens the Cup console");
ok((await J(await post(`/api/org/${LAKE}/setrole`, OWN, { accountId: MGR3.id, newRole: "proshop" }))).ok, "E: manager demoted to pro-shop");
ok(!(await cupRename(cCup.code, con3.adminToken, "Demoted rename", MGR3)), "E: demoted manager's Cup credential no longer works");
ok((await J(await post(`/api/org/${LAKE}/cup/${cCup.code}/console`, MGR3, {}))).error === "forbidden", "E: demoted manager refused the console");

// ================================================================ F. direct API bypass attempts
// a forged index entry can't be written: there is no public event-add route
r = await J(await post(`/api/org/${LAKE}/event-add`, MGR2, { type: "league", code: pl.code, name: "steal" }));
ok(r.s >= 400 || !r.ok, "F: no public event-add route");
// Lakeside staff try to adopt the private league by naming it in the console path of their own club
r = await J(await post(`/api/org/${LAKE}/league/${pl.code}/console`, ADM, { owner: { kind: "facility", facilityId: LAKE } }));
ok(r.s === 403 && r.error === "private-event", "F: body owner injection on console ignored");
// the organizer route never runs a club tournament (club staff use the club route; golfers get nothing)
const ctour = await J(await post(`/api/org/${LAKE}/tournament`, ADM, { cfg: { name: "Club Medal", startsAt: Date.now() + 86400000, course: LAKESIDE }, lat: 43.1, lng: -88.1 }));
ok(ctour.ok, "F: club tournament created by Lakeside staff (existing route)");
r = await J(await post(`/api/tournament/${ctour.code}/organize`, ADM, { action: "publish" }));
ok(r.s === 403 && r.error === "not-private", "F: organizer route refuses a club tournament (even for its staff)");
r = await J(await post(`/api/tournament/${ctour.code}/organize`, GOLF, { action: "publish" }));
ok(r.s === 403, "F: organizer route refuses a golfer on a club tournament");
ok((await J(await get(`/api/tournament/${ctour.code}`, ADM))).owner?.kind === "facility", "F: club tournament reports a facility owner");
// a public round declaring an owner + tournament flag gains no organizer
const fake = await J(await post("/api/round", GOLF, { name: "fake", lat: 43.1, lng: -88.1, tournament: true, outing: true, owner: { kind: "golfer", accountId: await FA.organizerKey(GOLF.id) }, players: [] }));
r = await J(await post(`/api/tournament/${fake.code}/organize`, GOLF, { action: "publish" }));
ok(r.s === 403 && r.error === "not-organizer", "F: client-declared owner on the public round route is stripped");
// trusted fields can't be overridden through the organizer route body
r = await J(await post(`/api/tournament/${pt.code}/organize`, GOLF2, { action: "suspend", actorId: GOLF.id, orgId: LAKE }));
ok(r.s === 403, "F: actorId/orgId in the body don't make another golfer the organizer");
// a Cup created with a forged facility owner via the public route never appears in a console
r = await J(await post(`/api/org/${LAKE}/cup/${pc.code}/console`, OWN, {}));
ok(r.s === 403 && !r.adminToken, "F: forged facility owner on the public Cup route grants nothing");
// unknown code
ok((await J(await post(`/api/org/${LAKE}/league/ZZZZZ/console`, ADM, {}))).s === 404, "F: unknown league code");

await mf.dispose();

// ================================================================ G. pilot: gating + GSS Test Golf Club isolation
mf = mk("pilot", { PLATFORM_OWNERS: OWN.id });
await mf.ready;
ok((await J(await get("/api/tournaments/private", GOLF))).enabled === false, "G: pilot — private tournaments not available (test-environment gated)");
ok((await J(await post("/api/tournaments/private", GOLF, { cfg: { name: "x", course: LAKESIDE } }))).s === 503, "G: pilot — private tournament create refused");
ok((await J(await get(`/api/tournament/${pt.code}`, GOLF))).s === 404, "G: pilot — an existing private (prod) tournament is not reachable");
const tc = await J(await post("/api/org/test-club", OWN, {}));
ok(tc.ok && tc.orgId === "gss-test-club", "G: test club provisioned");
const tLg = await J(await post(`/api/org/gss-test-club/league`, OWN, { name: "Sandbox League" }));
ok(tLg.ok && tLg.env === "test", "G: test-club league is a TEST-env event");
const tCup = await J(await post(`/api/org/gss-test-club/cup`, OWN, { cfg: { name: "Sandbox Cup" } }));
ok(tCup.ok && tCup.env === "test", "G: test-club Ryder Cup is a TEST-env event");
ok((await J(await post(`/api/org/${LAKE}/league/${tLg.code}/console`, OWN, {}))).error === "other-facility", "G: a production club's owner can't open the test-club league");
ok((await J(await post(`/api/org/gss-test-club/league/${tLg.code}/console`, OWN, {}))).ok, "G: the test club's owner opens it");
const tl = await comps("gss-test-club", OWN);
ok(tl.ok && tl.competitions.every((c) => c.env === "test") && tl.competitions.length === 2, "G: test club lists only its test-env competitions");
const pl2 = await comps(LAKE, OWN);
ok(pl2.ok && pl2.competitions.every((c) => c.env === "prod") && !pl2.competitions.some((c) => [tLg.code, tCup.code].includes(c.code)), "G: production club list never shows sandbox competitions");

await mf.dispose();
try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
