// CTX9 — competition ownership vs administrative authority vs golfer participation; authorization matrix against the
// REAL backend (worker/index.ts + Organization + League + CupEvent + UserProfile in workerd under miniflare), plus the
// pure context matrix the SPA follows (src/lib/compContext.ts).
//   M  pure matrix: lists shown and admin power per role x context x kind
//   A  league: a staff grant works ONLY when presented by its own account (signed out / another account / pro-shop: refused,
//      nothing written, the grant itself survives for its owner)
//   B  league context: x-gs-ctx golfer never takes the staff lane (staff who play see the golfer view); private-league
//      commissioners are unaffected by the context header
//   C  staff join as a golfer: participation is separate from authority (golfer ctx = member view, mgmt ctx = admin)
//   D  ordinary participant of a club league: member view in every context, never admin
//   E  revocation + renewal: stale grant refused for its own account; renewed role -> new grant works, old stays dead
//   F  Cup socket actor binding: CTX9 grants need an account proof from the grant's account; bad secret / other account /
//      signed out refused; account switch on one socket; two tabs (two sockets, two accounts); legacy grants keep working
//      on an unproven socket (old SPA, <= 24 h) but never for a different proven account
//   G  Cup /acct route: another account cannot use someone else's grant to take a seat without an invite
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && npx esbuild src/lib/compContext.ts --bundle --format=esm --outfile=ctx9_bundle.mjs && node worker/ctx9_test.mjs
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
const PERSIST = mkdtempSync(join(tmpdir(), "ctx9-"));

console.log("CTX9: competition context, ownership and authority (full worker)");

// ---------------------------------------------------------------- M. the pure matrix (src/lib/compContext.ts)
const C = await import(process.cwd() + "/ctx9_bundle.mjs");
const F = (club, participant, personalOrganizer, staffGrant) => ({ club, participant, personalOrganizer, staffGrant });
const rows = [
  // role                                  facts                         personal  CM     admin(personal) admin(mgmt)
  ["staff, club event, not playing",       F(true, false, false, true),   false,    true,  false,          true],
  ["staff, club event, playing",           F(true, true, false, true),    true,     true,  false,          true],
  ["participant, club event",              F(true, true, false, false),   true,     true,  false,          false],
  ["non-staff viewer, club event",         F(true, false, false, false),  false,    true,  false,          false],
  ["golfer organizer, private event",      F(false, true, true, false),   true,     false, true,           false],
  ["golfer organizer not playing",         F(false, false, true, false),  true,     false, true,           false],
  ["participant, private event",           F(false, true, false, false),  true,     false, false,          false],
  ["staff of the course, private event",   F(false, false, false, false), false,    false, false,          false],
];
for (const [label, f, pl, cm, ap, am] of rows) {
  ok(C.listedPersonally(f) === pl, `M: ${label}: personal list = ${pl}`);
  ok(C.listedInCm(f) === cm, `M: ${label}: Course Management list = ${cm}`);
  ok(C.adminIn("personal", f) === ap, `M: ${label}: admin in personal context = ${ap}`);
  ok(C.adminIn("management", f) === am, `M: ${label}: admin in management context = ${am}`);
}

// ---------------------------------------------------------------- real backend
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1" }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const CTX9 = { "x-gs-ctx": "9" }; // the CTX9 SPA's declaration on console/create (grants it gets need the account proof)
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) }).then(J);
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } }).then(J);
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role) { const m = await acct(role); const inv = await post(`/api/org/${org}/invite`, A, { role }); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const ns = async (n) => mf.getDurableObjectNamespace(n);
const peek = async (kind, code) => { const x = await ns(kind === "league" ? "LEAGUE" : "CUP_EVENT"); return J(await x.get(x.idFromName(code)).fetch("https://do/__test_fs8", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ peek: true }) })); };
const lState = (code, a, h = {}) => get(`/api/league/${code}/state`, a, { "x-league-client": "2", ...h });
const lAdmin = (code, a, body, h = {}) => post(`/api/league/${code}/admin`, a, body, { "x-league-client": "2", ...h });
const SEASON = { name: "2026", start: "2026-04-01", end: "2026-09-30", format: "net" };
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
const CUPCOURSE = { name: "Lakeside GC", lat: 43.1, lng: -88.1, holes };
async function sock(code) {
  const res = await mf.dispatchFetch(`${base}/api/cup/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; ws.accept(); const msgs = []; let closed = null;
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch { /* */ } });
  ws.addEventListener("close", (e) => { closed = e.code || 1000; });
  await sleep(30);
  return { msgs, send: (o) => { try { ws.send(JSON.stringify(o)); } catch { /* */ } }, close: () => { try { ws.close(); } catch { /* */ } }, last: (t) => msgs.filter((m) => m.type === t).pop() };
}
const cupName = async (code) => (await get(`/api/cup/${code}`, null)).name;
const rename = async (s, code, token, name) => { const n0 = s.msgs.length; s.send({ type: "meta", token, name, reqId: name }); await sleep(160); return { ok: (await cupName(code)) === name, denied: s.msgs.slice(n0).find((m) => m.type === "denied") || null }; };
const hello = async (s, token, a, secret) => { s.send({ type: "staffHello", token, acctId: a ? a.id : "", acctSecret: secret !== undefined ? secret : a ? a.secret : "" }); await sleep(120); };

const OWN = await acct("Olive Owner");
const LAKE = (await post("/api/org/create", OWN, { name: "Lakeside GC" })).orgId;
const MGR = await member(LAKE, OWN, "manager"), PRO = await member(LAKE, OWN, "proshop");
const OTHER = await acct("Oscar Other"), GOLF = await acct("Gail Golfer");

// ---------------------------------------------------------------- A. league grant bound to its account
const L = await post(`/api/org/${LAKE}/league`, MGR, { name: "Club Tuesday" }, CTX9);
ok(L.ok && L.adminSecret.startsWith("fsg_"), "setup: the manager creates a club league from Course Management and gets their own grant");
const G = L.adminSecret;
const pk = await peek("league", L.code);
ok(pk.grants?.some((g) => g.bind === 1), "A: a grant issued to the CTX9 client is marked bound (needs its account on every use)");
ok((await lAdmin(L.code, MGR, { op: "season.save", season: SEASON }, { "x-league-admin": G, "x-gs-ctx": "mgmt" })).ok, "A: the manager runs the league with their grant from their own account (management context)");
let r = await lAdmin(L.code, null, { op: "league.rename", name: "Signed-out rename" }, { "x-league-admin": G });
ok(r.s === 403 && r.error === "staff-reauth" && r.why === "staff-account", "A: the grant presented signed out (logout / guest mode, stale storage) is refused: " + JSON.stringify(r).slice(0, 120));
r = await lAdmin(L.code, OTHER, { op: "league.rename", name: "Other rename" }, { "x-league-admin": G });
ok(r.s === 403 && r.why === "staff-account", "A: a DIFFERENT signed-in account presenting the stored grant is refused (no inherited authority)");
r = await lAdmin(L.code, PRO, { op: "league.rename", name: "Pro rename" }, { "x-league-admin": G });
ok(r.s === 403 && !r.ok, "A: a pro-shop account of the same club presenting the manager's grant is refused");
ok((await lState(L.code, OTHER, { "x-league-admin": G })).role !== "admin", "A: the other account's state read is not the admin view");
const st0 = await lState(L.code, MGR, { "x-league-admin": G, "x-gs-ctx": "mgmt" });
ok(st0.role === "admin" && st0.league?.name === "Club Tuesday", "A: nothing was written by the refused requests, and the grant still works for its owner afterwards");
// old SPA (no context header): unchanged for the grant's own account
ok((await lState(L.code, MGR, { "x-league-admin": G })).role === "admin", "A: an older SPA (no context header) keeps working for the grant's own account");

// ---------------------------------------------------------------- B. golfer context never takes the staff lane
ok((await lState(L.code, MGR, { "x-league-admin": G, "x-gs-ctx": "golfer" })).s === 403, "B: staff NOT playing, golfer context: no access to the club league at all (it is not in their personal list)");
const P = await post("/api/league/create", GOLF, { name: "Gail's Friday", tz: "America/Chicago", creatorName: "Gail" });
const pj = await post(`/api/league/${P.code}/join`, GOLF, { name: "Gail", hcp: 10 });
ok(P.ok && pj.ok, "setup: a golfer's private league (Gail is its commissioner and plays)");
ok((await lState(P.code, GOLF, { "x-league-token": pj.memberToken, "x-gs-ctx": "golfer" })).role === "admin", "B: a private league's commissioner keeps admin in their PERSONAL context (personal organizing)");
ok((await lState(P.code, MGR, { "x-gs-ctx": "mgmt" })).s === 403, "B: club staff gain nothing on a golfer's private league in any context");

// ---------------------------------------------------------------- C. staff join as a golfer explicitly
const mj = await post(`/api/league/${L.code}/join`, MGR, { name: "Mia Manager", hcp: 12 });
ok(mj.ok && mj.memberToken, "C: the manager joins the club league as a golfer (explicit)");
const gv = await lState(L.code, MGR, { "x-league-token": mj.memberToken, "x-gs-ctx": "golfer" });
ok(gv.ok && gv.role !== "admin" && gv.me === mj.memberId, "C: personal context (My leagues): the manager sees the golfer view of their own spot, no admin power");
ok((await lAdmin(L.code, MGR, { op: "league.rename", name: "Golfer ctx rename" }, { "x-league-token": mj.memberToken, "x-gs-ctx": "golfer" })).s === 403, "C: an admin op from the personal context is refused");
const mv = await lState(L.code, MGR, { "x-league-token": mj.memberToken, "x-league-admin": G, "x-gs-ctx": "mgmt" });
ok(mv.role === "admin" && mv.me === mj.memberId, "C: management context: admin, and the same person is also on the roster (both contexts)");

// ---------------------------------------------------------------- D. ordinary participant of a club league
const gj = await post(`/api/league/${L.code}/join`, GOLF, { name: "Gail", hcp: 10 });
ok(gj.ok, "D: an ordinary golfer joins the club league");
for (const ctx of ["golfer", "mgmt", ""]) {
  const v = await lState(L.code, GOLF, { "x-league-token": gj.memberToken, ...(ctx ? { "x-gs-ctx": ctx } : {}) });
  ok(v.ok && v.role !== "admin" && v.me === gj.memberId, `D: participant (${ctx || "no"} context header): member view, never admin`);
}
ok((await lAdmin(L.code, GOLF, { op: "league.rename", name: "Golfer rename" }, { "x-league-token": gj.memberToken, "x-league-admin": G, "x-gs-ctx": "mgmt" })).s === 403, "D: a participant holding a copy of the manager's grant still cannot administer");

// ---------------------------------------------------------------- E. revocation + role renewal
await post(`/api/org/${LAKE}/setrole`, OWN, { accountId: MGR.id, newRole: "viewer" });
r = await lAdmin(L.code, MGR, { op: "league.rename", name: "Demoted rename" }, { "x-league-admin": G, "x-gs-ctx": "mgmt" });
ok(r.s === 403 && !r.ok, "E: after demotion the stale grant is refused for its own account");
const mvD = await lState(L.code, MGR, { "x-league-token": mj.memberToken, "x-league-admin": G, "x-gs-ctx": "mgmt" });
ok(mvD.role !== "admin" && mvD.me === mj.memberId, "E: the demoted manager keeps their golfer spot (participation is not authority)");
await post(`/api/org/${LAKE}/setrole`, OWN, { accountId: MGR.id, newRole: "manager" });
r = await lAdmin(L.code, MGR, { op: "league.rename", name: "Old grant after renewal" }, { "x-league-admin": G, "x-gs-ctx": "mgmt" });
ok(r.s === 403, "E: the renewed role does not revive the old grant");
const G2 = (await post(`/api/org/${LAKE}/league/${L.code}/console`, MGR, {}, CTX9)).adminSecret;
ok(G2 && G2 !== G && (await lAdmin(L.code, MGR, { op: "league.rename", name: "Club Tuesday" }, { "x-league-admin": G2, "x-gs-ctx": "mgmt" })).ok, "E: reopening from Course Management after renewal issues a new grant that works");
ok((await lAdmin(L.code, OTHER, { op: "league.rename", name: "Other after renewal" }, { "x-league-admin": G2 })).why === "staff-account", "E: the new grant is just as account-bound");

// ---------------------------------------------------------------- F. Cup socket actor binding
const CP = await post(`/api/org/${LAKE}/cup`, MGR, { cfg: { name: "Club Cup", course: CUPCOURSE } }, CTX9);
ok(CP.ok && CP.adminToken.startsWith("fsg_"), "setup: a club Cup created from Course Management (CTX9 grant)");
const T = CP.adminToken;
const s1 = await sock(CP.code);
let x = await rename(s1, CP.code, T, "Unproven");
ok(!x.ok && x.denied?.reason === "staff-reauth", "F: a CTX9 grant on a socket that never proved its account is refused (told to reopen)");
await hello(s1, T, MGR, "wrong-secret");
x = await rename(s1, CP.code, T, "Bad secret");
ok(!x.ok && !!x.denied, "F: a wrong account secret proves nothing: refused");
await hello(s1, T, MGR);
x = await rename(s1, CP.code, T, "Proven by owner");
ok(x.ok, "F: after the grant's own account proves itself, the organizer works");
await hello(s1, T, OTHER); // account switch in this tab
x = await rename(s1, CP.code, T, "After switch");
ok(!x.ok && !!x.denied, "F: account switch mid-session (same socket now proves another account): the stored grant is refused");
await hello(s1, T, null); // logout in this tab
x = await rename(s1, CP.code, T, "After logout");
ok(!x.ok && !!x.denied, "F: logout mid-session (empty proof): refused");
// two tabs: tab A still the manager, tab B switched to another account (both hold the same stored grant)
const tA = await sock(CP.code), tB = await sock(CP.code);
await hello(tA, T, MGR); await hello(tB, T, OTHER);
x = await rename(tB, CP.code, T, "Tab B");
ok(!x.ok && !!x.denied, "F: two tabs: the tab signed in as another account cannot use the grant");
x = await rename(tA, CP.code, T, "Tab A");
ok(x.ok, "F: two tabs: the manager's own tab keeps working");
// P10-G: a grant issued WITHOUT the CTX9 context header (an older SPA) is bound to its account all the same —
// the previous "legacy unproven" compatibility lane is closed.
const TL = (await post(`/api/org/${LAKE}/cup/${CP.code}/console`, MGR, {})).adminToken;
const s2 = await sock(CP.code);
x = await rename(s2, CP.code, TL, "Legacy unproven");
ok(!x.ok && !!x.denied, "F (P10-G): a grant presented by an unproven socket is refused");
await hello(s2, TL, MGR);
x = await rename(s2, CP.code, TL, "Legacy proven");
ok(x.ok, "F (P10-G): ...and the same grant works once its own account proves itself on that socket");
const s3 = await sock(CP.code); await hello(s3, TL, OTHER);
x = await rename(s3, CP.code, TL, "Legacy other");
ok(!x.ok && !!x.denied, "F: ...but never for a DIFFERENT proven account");
// revoked staff: proven owner, stale grant
await post(`/api/org/${LAKE}/setrole`, OWN, { accountId: MGR.id, newRole: "viewer" });
const s4 = await sock(CP.code); await hello(s4, T, MGR);
x = await rename(s4, CP.code, T, "Revoked proven");
ok(!x.ok && !!x.denied, "F: a revoked member's grant is refused even with a valid account proof");
await post(`/api/org/${LAKE}/setrole`, OWN, { accountId: MGR.id, newRole: "manager" });
[s1, tA, tB, s2, s3, s4].forEach((s) => s.close());

// ---------------------------------------------------------------- G. Cup /acct route
const T3 = (await post(`/api/org/${LAKE}/cup/${CP.code}/console`, MGR, {}, CTX9)).adminToken;
const jo = await post(`/api/cup/${CP.code}/account`, OTHER, { action: "join", name: "Oscar", hcp: 10, token: T3 });
ok(!jo.token, "G: another account cannot use the manager's grant in place of an invite to take a seat");
const jm = await post(`/api/cup/${CP.code}/account`, MGR, { action: "join", name: "Mia", hcp: 12, token: T3 });
ok(jm.s === 403 && !jm.token && jm.reason === "staff-context", "G: P15-E: the manager's own grant does not make them a golfer either (they join with an invite, from personal golf)");
const cs = await get(`/api/cup/${CP.code}`, null);
ok(!cs.roster.some((p) => p.id === "acct_" + MGR.id) && !cs.roster.some((p) => p.id === "acct_" + OTHER.id), "G: the roster holds neither of them");

console.log(`CTX9: ${pass} passed, ${fail} failed`);
await mf.dispose();
try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
process.exit(fail ? 1 : 0);
