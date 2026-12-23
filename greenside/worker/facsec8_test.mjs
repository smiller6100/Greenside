// FACSEC8 — facility staff authority for club competitions, full worker under miniflare (worker/index.ts + Organization +
// League + CupEvent + UserProfile in workerd). Failure injection is REAL: TEST_MODE seams make the Organization DO fail
// its role reads, make an event DO refuse or lose the acknowledgement of a clean-up delivery, hold the clean-up so it
// never runs before a full runtime restart (dispose + recreate on the same persisted storage).
//   A  per-staff grants: no shared credential is ever returned; each staff member's grant is their own
//   B  stale (Package 7) shared credentials: refused with "reopen from Course Management", never silent success;
//      the shared secret is retired on first touch (a rollback could not revive a copy a revoked member kept)
//   C  server-authoritative + fail closed: Org DO unavailable -> console, league admin and Cup socket admin all refuse
//   D  revocation: immediate for every later request (even while the clean-up is still pending); unavailable child;
//      partial propagation (first child throws, the rest still complete); lost acknowledgement; retry by alarm;
//      honest status ("pending" + what remains, "complete" only when every event acknowledged)
//   E  restart mid-revocation: the clean-up intent survives a full restart and completes from the durable alarm
//   F  concurrent role changes: demote while acting; demote + re-promote keeps old grants dead
//   G  sockets + queued ops: a revoked staff socket is told and closed; a queued admin op replayed later is refused
//   H  cross-club: club A staff cannot touch club B's events by any path
//   I  actor-specific audit: which staff account did what
//   J  private events: golfer commissioners unaffected; O5-04 (staff organizing != editing a golfer's stats in play)
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/facsec8_test.mjs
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
const PERSIST = mkdtempSync(join(tmpdir(), "facsec8-"));
const mk = () => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1" }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const ns = async (n) => mf.getDurableObjectNamespace(n);
const doPost = async (n, name, path, body) => { const x = await ns(n); return J(await x.get(x.idFromName(name)).fetch("https://do" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) })); };
const orgFail = (org, n) => doPost("ORG", org, "/__test_fail_meta", { n });
const evFail = (kind, code, mode, n) => doPost(kind === "league" ? "LEAGUE" : "CUP_EVENT", code, "/__test_fs8", { mode, n });
const peek = (kind, code) => doPost(kind === "league" ? "LEAGUE" : "CUP_EVENT", code, "/__test_fs8", { peek: true });
const revStatus = async (org) => { const x = await ns("ORG"); return J(await x.get(x.idFromName(org)).fetch("https://do/staff-rev-status")); };
const waitComplete = async (org, ms = 6000) => { const t0 = Date.now(); let s; do { s = await revStatus(org); if (s.status === "complete") return s; await sleep(150); } while (Date.now() - t0 < ms); return s; };
// CTX9 correction: a staff grant is bound to the account it was issued to, so a league request presents it from that
// account's signed-in client (as the SPA always does). The helpers therefore default the caller to the grant's own
// account. Before CTX9 they sent the grant with NO account, which only worked because the grant was a bearer token
// (the defect CTX9 closes: another account or a signed-out device holding the grant acted as its owner).
const GRANT_OWNER = new Map();
const console_ = (org, kind, code, a) => post(`/api/org/${org}/${kind}/${code}/console`, a, {}).then(J).then((d) => { if (d && d.ok && a) GRANT_OWNER.set(d.adminSecret || d.adminToken, a); return d; });
const ownerOf = (cred, a) => (a === null && cred && GRANT_OWNER.has(cred) ? GRANT_OWNER.get(cred) : a);
const lAdmin = (code, cred, body, a = null) => post(`/api/league/${code}/admin`, ownerOf(cred, a), body, cred ? { "x-league-admin": cred } : {}).then(J);
const lState = (code, cred, a = null) => get(`/api/league/${code}/state`, ownerOf(cred, a), cred ? { "x-league-admin": cred } : {}).then(J);
const cupState = async (code) => J(await get(`/api/cup/${code}`, null));
async function sock(code) {
  const res = await mf.dispatchFetch(`${base}/api/cup/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; ws.accept(); const msgs = []; let closed = null;
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch { /* */ } });
  ws.addEventListener("close", (e) => { closed = e.code || 1000; });
  await sleep(30);
  return { msgs, send: (o) => { try { ws.send(JSON.stringify(o)); } catch { /* closed */ } }, close: () => { try { ws.close(); } catch { /* */ } }, closed: () => closed, last: (t) => msgs.filter((m) => m.type === t).pop() };
}
// P10-G: a staff grant is honoured only when presented by its own PROVEN account, so every staff socket first proves the
// staff member's account with "staffHello" {token, acctId, acctSecret} (as the SPA does on connect). The hello is
// answered by the staff-shaped state (or a denial frame) — wait for that reply, never a fixed sleep.
const until = async (f, ms = 3000) => { const t0 = Date.now(); while (!(await f())) { if (Date.now() - t0 > ms) return false; await sleep(15); } return true; };
const hello = async (s, token, a) => { const n0 = s.msgs.length; s.send({ type: "staffHello", token, acctId: a.id, acctSecret: a.secret }); return until(() => s.msgs.slice(n0).some((m) => m.type === "state" || m.type === "denied")); };
const rename = async (s, code, token, name) => { s.send({ type: "meta", token, name }); await sleep(150); return (await cupState(code)).name === name; };
const SEASON = { name: "2026", start: "2026-04-01", end: "2026-09-30", format: "net" };
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
const CUPCOURSE = { name: "Lakeside GC", lat: 43.1, lng: -88.1, holes };

console.log("FACSEC8: facility staff authority (full worker, failure injection)");

// ---------------------------------------------------------------- setup
const OWN = await acct("Olive Owner");
const LAKE = (await J(await post("/api/org/create", OWN, { name: "Lakeside GC" }))).orgId;
const MGR = await member(LAKE, OWN, "manager"), ADM = await member(LAKE, OWN, "admin"), PRO = await member(LAKE, OWN, "proshop");
const OWN2 = await acct("Hank Hilltop");
const HILL = (await J(await post("/api/org/create", OWN2, { name: "Hilltop CC" }))).orgId;
const MGR2 = await member(HILL, OWN2, "manager");
const GOLF = await acct("Gail Golfer"), GOLF2 = await acct("Gus Golfer");
const L1 = await J(await post(`/api/org/${LAKE}/league`, MGR, { name: "Tuesday League" }));
const L2 = await J(await post(`/api/org/${LAKE}/league`, MGR, { name: "Thursday League" }));
const C1 = await J(await post(`/api/org/${LAKE}/cup`, MGR, { cfg: { name: "Club Cup", course: CUPCOURSE } }));
const C2 = await J(await post(`/api/org/${LAKE}/cup`, ADM, { cfg: { name: "Junior Cup", course: CUPCOURSE } }));
const H1 = await J(await post(`/api/org/${HILL}/league`, MGR2, { name: "Hilltop League" }));
ok([L1, L2, C1, C2, H1].every((x) => x.ok && x.code), "setup: two clubs, four Lakeside club events, one Hilltop league");

// ---------------------------------------------------------------- A. per-staff grants, no shared credential
ok(L1.staff === true && L1.adminSecret.startsWith("fsg_") && C1.adminToken.startsWith("fsg_"), "A: create returns the creator's own staff grant (fsg_), not the event's shared credential");
const gM = await console_(LAKE, "league", L1.code, MGR), gA = await console_(LAKE, "league", L1.code, ADM);
ok(gM.ok && gA.ok && gM.adminSecret !== gA.adminSecret && gM.adminSecret !== L1.adminSecret, "A: each console open issues a distinct, account-bound grant");
const ownL = await doPost("LEAGUE", L1.code, "/__owner", {}), ownC = await doPost("CUP_EVENT", C1.code, "/__owner", {});
ok(ownL.adminSecret === "" && ownC.adminToken === "", "A: the owner read never releases a shared credential any more");
const pk = await peek("league", L1.code);
ok(pk.grants.length >= 3 && pk.grants.every((g) => g.acct && g.ref && g.exp > Date.now() && !("token" in g)) && !JSON.stringify(pk.grants).includes(gM.adminSecret), "A: only hashes of grants are stored, each bound to its account, with an expiry");
ok((await lAdmin(L1.code, gM.adminSecret, { op: "season.save", season: SEASON })).ok, "A: the manager's own grant runs the league (same engine)");
ok((await lState(L1.code, null, MGR)).role === "admin", "A: staff may also act with their own account credentials alone (verified live)");
ok((await lState(L1.code, null, PRO)).role !== "admin" && (await lState(L1.code, null, GOLF)).s === 403, "A: pro-shop / a golfer account is not an organizer of a club league");
ok((await console_(LAKE, "cup", C1.code, PRO)).error === "forbidden", "A: pro-shop gets no grant");

// ---------------------------------------------------------------- B. stale Package 7 shared credentials
// Recreate a P7-era club league + Cup exactly as Package 7 stored them (shared secret known to staff), in the index.
const P7L = "P7LGA", P7C = "P7CUPA", P7SEC = "P7SHAREDSECRET1234", P7TOK = "P7SHAREDTOKEN123456789";
await doPost("LEAGUE", P7L, "/create", { name: "P7 League", code: P7L, adminSecret: P7SEC, env: "prod", owner: { kind: "facility", facilityId: LAKE } });
await doPost("CUP_EVENT", P7C, "/init", { name: "P7 Cup", code: P7C, adminToken: P7TOK, roster: [], owner: { kind: "facility", facilityId: LAKE }, env: "prod", course: CUPCOURSE });
{ const x = await ns("ORG"); const st = x.get(x.idFromName(LAKE));
  for (const [type, code] of [["league", P7L], ["cup", P7C]]) await st.fetch("https://do/event-add", { method: "POST", headers: { "x-actor": OWN.id, "content-type": "application/json" }, body: JSON.stringify({ type, code, name: code }) }); }
ok((await doPost("LEAGUE", P7L, "/__test_fs8", { peek: true, legacy: P7SEC })).legacyIs === true, "B: (setup) the P7 league still holds the shared secret its staff were given");
let r = await lAdmin(P7L, P7SEC, { op: "season.save", season: SEASON });
ok(r.s === 403 && r.error === "staff-reauth" && /Course Management/.test(r.message || ""), "B: a Package 7 shared league secret is refused with 'reopen from Course Management'");
r = await lState(P7L, P7SEC);
ok(r.s === 403 && r.error === "staff-reauth", "B: ...also on a plain state read (never a silent member/admin fallback)");
let s0 = await sock(P7C);
s0.send({ type: "meta", token: P7TOK, name: "Hijack", reqId: "p7" }); await sleep(150);
ok((await cupState(P7C)).name === "P7 Cup" && s0.msgs.some((m) => m.type === "denied" && m.reason === "staff-reauth"), "B: a Package 7 shared Cup token is refused on the socket, with a clear denial frame");
s0.close();
const gP = await console_(LAKE, "league", P7L, MGR);
ok(gP.ok && gP.adminSecret.startsWith("fsg_") && (await lAdmin(P7L, gP.adminSecret, { op: "season.save", season: SEASON })).ok, "B: reopening from Course Management gives a working per-staff grant (forward-compatible)");
const metaAfter = await doPost("LEAGUE", P7L, "/__owner", {});
r = await lAdmin(P7L, P7SEC, { op: "season.save", season: SEASON });
ok(metaAfter.adminSecret === "" && r.s === 403, "B: the shared secret was retired on first touch (still refused)");
await console_(LAKE, "cup", P7C, MGR);
ok((await doPost("CUP_EVENT", P7C, "/__test_fs8", { peek: true, legacy: P7TOK })).legacyIs === false, "B: P7 Cup reopened; its shared token was retired");
const lk = await doPost("LEAGUE", P7L, "/__test_fs8", { peek: true, legacy: P7SEC });
ok(lk.retired && lk.legacyIs === false, "B: the P7 league's shared secret was replaced by a never-disclosed value (a rollback to 921e9b8 would not revive copies held by removed staff)");
// a Course Management list view alone retires every club event's P7 secret (no console open needed)
const P7L2 = "P7LGB";
await doPost("LEAGUE", P7L2, "/create", { name: "P7 League 2", code: P7L2, adminSecret: P7SEC + "B", env: "prod", owner: { kind: "facility", facilityId: LAKE } });
{ const x = await ns("ORG"); await x.get(x.idFromName(LAKE)).fetch("https://do/event-add", { method: "POST", headers: { "x-actor": OWN.id, "content-type": "application/json" }, body: JSON.stringify({ type: "league", code: P7L2, name: P7L2 }) }); }
await get(`/api/org/${LAKE}/competitions`, PRO);
ok((await doPost("LEAGUE", P7L2, "/__test_fs8", { peek: true, legacy: P7SEC + "B" })).legacyIs === false, "B: a Course Management list view (even by pro-shop) retires the P7 secret of every listed club event");

// ---------------------------------------------------------------- C. fail closed (Org DO unavailable)
const SID1 = (await lState(L1.code, gA.adminSecret)).seasons[0].id;
await orgFail(LAKE, 1);
r = await lAdmin(L1.code, gM.adminSecret, { op: "event.save", event: { seasonId: SID1, date: "2026-05-05", holes: 18, name: "Week X" } });
ok(r.s === 503 && r.error === "auth-unavailable", "C: role unverifiable -> league admin refused 503 auth-unavailable (fail closed)");
ok(!((await lState(L1.code, gA.adminSecret)).events || []).some((e) => e.name === "Week X"), "C: ...and nothing was written");
await orgFail(LAKE, 1);
ok((await console_(LAKE, "league", L1.code, ADM)).error === "auth-unavailable", "C: console refuses when the role can't be established");
const gC1 = await console_(LAKE, "cup", C1.code, ADM);
const sc = await sock(C1.code);
await hello(sc, gC1.adminToken, ADM); // proven while the Org DO still answers
await orgFail(LAKE, 1);
sc.send({ type: "meta", token: gC1.adminToken, name: "Unverified", reqId: "fc" }); await sleep(150);
ok((await cupState(C1.code)).name === "Club Cup" && sc.msgs.some((m) => m.type === "denied" && m.reason === "auth-unavailable"), "C: Cup socket admin refused while the role can't be verified");
ok(await rename(sc, C1.code, gC1.adminToken, "Club Cup 2026"), "C: once the Org DO answers again the same grant works (no lock-out)");
sc.close();

// ---------------------------------------------------------------- D. revocation: unavailable child, partial, lost ack, retry
const gMC1 = await console_(LAKE, "cup", C1.code, MGR), gML2 = await console_(LAKE, "league", L2.code, MGR);
const sm = await sock(C1.code);
await hello(sm, gMC1.adminToken, MGR);
ok(await rename(sm, C1.code, gMC1.adminToken, "Club Cup by MGR"), "D: manager acting on the Cup over an open socket");
ok((await peek("cup", C1.code)).sockets.some((a) => a && a.staff === MGR.id), "D: the socket is bound to the manager's verified staff account");
await evFail("league", L2.code, "down", 1000);           // child unavailable (every delivery throws a 500)
await evFail("cup", C1.code, "ackloss", 1);               // revocation applied but acknowledgement lost once
const rv = await J(await post(`/api/org/${LAKE}/revoke`, OWN, { accountId: MGR.id }));
ok(rv.ok && rv.revocation?.adminAccess === "revoked", "D: revoke succeeds; admin access is revoked at once");
ok(rv.revocation.cleanup === "pending" && rv.revocation.pending.some((p) => p.code === L2.code) && rv.revocation.pending.some((p) => p.code === C1.code), "D: status is honest: 'pending' and names the unavailable child + the lost acknowledgement");
ok(!rv.revocation.pending.some((p) => p.code === L1.code) && !rv.revocation.pending.some((p) => p.code === C2.code), "D: partial propagation: the other events completed in the same pass (one failure doesn't stop the rest)");
r = await lAdmin(L2.code, gML2.adminSecret, { op: "season.save", season: SEASON });
ok(r.s === 403 && r.error === "revoked", "D: the revoked grant is refused on the UNAVAILABLE child's event even though its clean-up hasn't arrived");
r = await lAdmin(L1.code, gM.adminSecret, { op: "season.save", season: SEASON });
ok(r.s === 403 && ["revoked", "staff-reauth"].includes(r.error), "D: ...and on every other club event (dead grant, or already cleaned up) " + r.error);
ok((await lState(L1.code, null, MGR)).role !== "admin", "D: the account path is refused too");
await sleep(200);
ok(sm.closed() === 4403 || sm.msgs.some((m) => m.type === "denied" && m.reason === "revoked"), "D: the revoked manager's open Cup socket was told and closed (even though its ack was lost)");
ok((await cupState(C1.code)).name === "Club Cup by MGR", "D: nothing written after revocation");
let stt = await revStatus(LAKE);
ok(stt.status === "pending" && stt.pending.length >= 1, "D: still pending while the child is down");
const view = await J(await get(`/api/org/${LAKE}/get`, OWN));
ok(view.staffRev?.status === "pending" && view.staffRev.pending.some((p) => p.code === L2.code), "D: Course Management's view shows the pending clean-up");
await evFail("league", L2.code, "down", 0);              // child back
stt = await waitComplete(LAKE);
ok(stt.status === "complete", "D: the durable intent completes by itself (alarm retry) once the child is back");
ok(!(await peek("league", L2.code)).grants.some((g) => g.acct === MGR.id) && !(await peek("cup", C1.code)).grants.some((g) => g.acct === MGR.id), "D: the revoked account's grants are gone from every event (idempotent redelivery after the lost ack)");
ok((await J(await get(`/api/org/${LAKE}/get`, OWN))).staffRev?.status === "complete", "D: view now reports complete");
ok((await lAdmin(L1.code, gA.adminSecret, { op: "event.save", event: { seasonId: (await lState(L1.code, gA.adminSecret)).seasons[0].id, date: "2026-05-12", holes: 18, name: "Week 2" } })).ok, "D: other staff are unaffected");

// ---------------------------------------------------------------- E. restart mid-revocation
const MGR4 = await member(LAKE, OWN, "manager");
const g4 = await console_(LAKE, "league", L1.code, MGR4), g4c = await console_(LAKE, "cup", C2.code, MGR4);
ok(g4.ok && g4c.ok, "E: a new manager holds grants on two events");
await doPost("ORG", LAKE, "/__test_rev_hold", { on: true });   // the instance "dies" before any delivery
const rv4 = await J(await post(`/api/org/${LAKE}/setrole`, OWN, { accountId: MGR4.id, newRole: "viewer" }));
ok(rv4.ok && rv4.revocation?.cleanup === "pending" && rv4.revocation.pending.length >= 4, "E: demotion committed; clean-up reported pending for every event (nothing delivered)");
r = await lAdmin(L1.code, g4.adminSecret, { op: "season.save", season: SEASON });
const REFUSED = (x) => x.s === 403 && ["revoked", "forbidden", "staff-reauth"].includes(x.error);
ok(REFUSED(r), "E: yet the grant is already dead (generation bumped atomically with the role change) " + JSON.stringify(r).slice(0, 200));
await mf.dispose(); mf = mk(); await mf.ready;           // full runtime restart on the same durable storage
ok(REFUSED(await lAdmin(L1.code, g4.adminSecret, { op: "season.save", season: SEASON })), "E: after restart the grant is still refused");
stt = await waitComplete(LAKE, 8000);
ok(stt.status === "complete", "E: the clean-up intent survived the restart and completed from the durable alarm");
ok(!(await peek("league", L1.code)).grants.some((g) => g.acct === MGR4.id) && !(await peek("cup", C2.code)).grants.some((g) => g.acct === MGR4.id), "E: grants removed after restart");

// ---------------------------------------------------------------- F. concurrent role changes
const MGR5 = await member(LAKE, OWN, "manager");
const g5 = await console_(LAKE, "league", L2.code, MGR5);
const sid = (await lState(L2.code, g5.adminSecret)).seasons?.[0]?.id || (await lAdmin(L2.code, g5.adminSecret, { op: "season.save", season: SEASON })).seasons?.[0]?.id;
const sid2 = sid || (await lState(L2.code, g5.adminSecret)).seasons[0].id;
const ADM_L2 = (await console_(LAKE, "league", L2.code, ADM)).adminSecret;
const burst = Array.from({ length: 6 }, (_, i) => lAdmin(L2.code, g5.adminSecret, { op: "member.save", member: { name: "Race " + i, hcp: 10 } }));
const dem = post(`/api/org/${LAKE}/setrole`, OWN, { accountId: MGR5.id, newRole: "proshop" }).then(J);
const results = await Promise.all([...burst, dem]);
ok(results.slice(0, 6).every((x) => x.ok || REFUSED(x)) && results[6].ok, JSON.stringify(results.map((x) => x.error || x.ok)) + " F: demote while acting: each racing op either completed or was cleanly refused (no partial/500)");
ok(REFUSED(await lAdmin(L2.code, g5.adminSecret, { op: "member.save", member: { name: "After", hcp: 10 } })), "F: every op after the demotion commits is refused");
const okBefore = results.slice(0, 6).filter((x) => x.ok).length;
const roster = (await lState(L2.code, ADM_L2)).members.filter((m) => m.name.startsWith("Race ")).length;
ok(roster === okBefore, "F: the roster holds exactly the ops that were acknowledged");
await waitComplete(LAKE);
await post(`/api/org/${LAKE}/setrole`, OWN, { accountId: MGR5.id, newRole: "manager" });
const g5x = await console_(LAKE, "league", L2.code, MGR5); // a grant issued while a manager again
await doPost("ORG", LAKE, "/__test_rev_hold", { on: true }); // keep the clean-up from deleting it: test the generation alone
await post(`/api/org/${LAKE}/setrole`, OWN, { accountId: MGR5.id, newRole: "proshop" });
await post(`/api/org/${LAKE}/setrole`, OWN, { accountId: MGR5.id, newRole: "manager" });
r = await lAdmin(L2.code, g5x.adminSecret, { op: "member.save", member: { name: "Old grant", hcp: 10 } });
ok(r.s === 403 && r.error === "revoked", "F: demote + re-promote: the OLD grant stays dead by generation alone (clean-up held) " + r.error);
await doPost("ORG", LAKE, "/__test_rev_hold", { on: false });
const g5b = await console_(LAKE, "league", L2.code, MGR5);
ok(g5b.ok && (await lAdmin(L2.code, g5b.adminSecret, { op: "member.save", member: { name: "New grant", hcp: 10 } })).ok, "F: re-promoted manager reopens and works with a new grant");
await waitComplete(LAKE);
ok((await lAdmin(L2.code, g5b.adminSecret, { op: "member.save", member: { name: "New grant 2", hcp: 10 } })).ok, "F: the late clean-up delivery for the earlier demotion never kills the NEW grant");
void sid2;

// ---------------------------------------------------------------- G. sockets + queued operations
const MGR6 = await member(LAKE, OWN, "manager");
const g6 = await console_(LAKE, "cup", C2.code, MGR6);
const s6 = await sock(C2.code);
await hello(s6, g6.adminToken, MGR6);
ok(await rename(s6, C2.code, g6.adminToken, "Junior Cup A"), "G: manager's socket organizes the Cup");
const s6h = await sock(C2.code); await hello(s6h, g6.adminToken, MGR6); // a screen that only opened the Cup (said hello WITH its account)
ok((await peek("cup", C2.code)).sockets.filter((a) => a && a.staff === MGR6.id).length === 2, "G: a socket that only said hello is bound to the staff account too");
const queued = { type: "meta", token: g6.adminToken, name: "Queued while offline", reqId: "q1" };
const rv6 = await J(await post(`/api/org/${LAKE}/revoke`, OWN, { accountId: MGR6.id }));
ok(rv6.revocation?.cleanup === "complete" && rv6.revocation.pending.length === 0, "G: with every event reachable the status is 'complete'");
await sleep(150);
ok(s6.closed() === 4403 && s6.msgs.some((m) => m.type === "denied" && m.reason === "revoked"), "G: the revoked staff socket was told and closed (4403)");
ok(s6h.closed() === 4403, "G: ...and so was the idle (hello-only) organizer screen");
const s6b = await sock(C2.code); await hello(s6b, g6.adminToken, MGR6); s6b.send(queued); await sleep(150); // reconnect proves the (revoked) account, then replays
ok((await cupState(C2.code)).name === "Junior Cup A" && s6b.msgs.some((m) => m.type === "denied" && m.reason === "staff-reauth" && m.reqId === "q1"), "G: a queued admin op replayed on reconnect (account proven) is refused, nothing written");
s6b.close();

// ---------------------------------------------------------------- H. cross-club
ok((await console_(LAKE, "league", L1.code, MGR2)).error === "not-a-member" && (await console_(HILL, "league", L1.code, MGR2)).error === "other-facility", "H: Hilltop's manager gets no Lakeside grant by either club route");
ok((await lState(L1.code, null, MGR2)).s === 403, "H: Hilltop's manager account is not an organizer of a Lakeside league");
r = await lAdmin(L1.code, H1.adminSecret, { op: "season.save", season: SEASON });
ok(r.s === 403 && r.error === "staff-reauth", "H: a Hilltop grant presented to a Lakeside league is refused");
const s7 = await sock(C1.code); await hello(s7, H1.adminSecret, MGR2); s7.send({ type: "meta", token: H1.adminSecret, name: "Cross club" }); await sleep(150);
ok((await cupState(C1.code)).name !== "Cross club", "H: ...and to a Lakeside Cup"); s7.close();
ok((await J(await post(`/api/org/${HILL}/league/${L1.code}/console`, OWN2, {}))).error === "other-facility", "H: Hilltop's owner refused too");

// ---------------------------------------------------------------- I. actor-specific audit
const la = (await peek("league", L1.code));
const refs = new Set(la.audit.map((e) => e.ref).filter(Boolean));
ok(refs.size >= 2 && la.audit.some((e) => e.op === "league.season.save") && la.audit.every((e) => !JSON.stringify(e).includes(MGR.id)), "I: league staff audit records per-account refs (no raw account id)");
const evAudit = (await lState(L1.code, gA.adminSecret)).events.flatMap((e) => e.audit || []);
ok(evAudit.some((e) => /^staff:s:[0-9a-f]{12}$/.test(e.by)) && !evAudit.some((e) => e.by === "admin"), "I: week audit entries name the staff actor, never a generic 'admin'");
const ca = (await peek("cup", C2.code)).audit;
ok(ca.some((e) => e.op === "cup.meta" && e.ref) && ca.some((e) => e.op === "staff.revoked"), "I: Cup staff audit records who changed settings and the revocation clean-up");
ok(!JSON.stringify(await cupState(C2.code)).includes(MGR6.id), "I: no staff account id in the public Cup state");

// ---------------------------------------------------------------- J. private events + O5-04
const pl = await J(await post("/api/league/create", GOLF, { name: "Friday Skins", creatorName: "Gail", owner: { kind: "facility", facilityId: LAKE } }));
ok((await lAdmin(pl.code, pl.adminSecret, { op: "season.save", season: SEASON }, GOLF)).ok, "J: a golfer's private league is run by its commissioner account (unchanged)");
ok((await console_(LAKE, "league", pl.code, OWN)).error === "private-event" && (await lState(pl.code, null, OWN)).role !== "admin", "J: club staff gain nothing over a private league");
const pc = await J(await post("/api/cup/create", GOLF, { name: "Lads Cup", creatorName: "Gail", course: CUPCOURSE }));
const sp = await sock(pc.code);
ok(await rename(sp, pc.code, pc.adminToken, "Lads Cup 2026"), "J: a private Cup's lead commissioner still organizes it");
ok((await cupState(pc.code)).commissioners?.[0]?.role === "lead", "J: lead commissioner preserved");
sp.send({ type: "meta", token: gA.adminSecret, name: "Staff on private" }); await sleep(120);
ok((await cupState(pc.code)).name === "Lads Cup 2026" && !sp.msgs.some((m) => m.reason === "staff-reauth"), "J: a staff grant means nothing on a private Cup (no club lane exists there)");
sp.close();
// O5-04 on a club Cup run by staff: staff can organize, but cannot record a golfer's statistic during play
const gO = await console_(LAKE, "cup", C1.code, ADM);
const so = await sock(C1.code);
await hello(so, gO.adminToken, ADM);
const A = (o) => so.send({ ...o, token: gO.adminToken });
A({ type: "inviteGet" }); await sleep(150);
const INV = so.last("invite")?.token;
const seat = {};
for (const g of [GOLF, GOLF2]) seat[g.id] = (await J(await post(`/api/cup/${C1.code}/account`, g, { action: "join", name: g.name, hcp: 10, invite: INV }))).token;
ok(!!INV && seat[GOLF.id] && seat[GOLF2.id], "J: two golfers join the club Cup (invite from staff)");
A({ type: "rosterUpdate", id: "acct_" + GOLF.id, team: "A" }); A({ type: "rosterUpdate", id: "acct_" + GOLF2.id, team: "B" });
A({ type: "sessionAdd", name: "Singles", format: "singles" }); await sleep(200);
let cst = await cupState(C1.code);
A({ type: "matchAdd", sessionId: cst.sessions[0].id, sideA: ["acct_" + GOLF.id], sideB: ["acct_" + GOLF2.id] }); A({ type: "meta", statsOn: true }); await sleep(200);
cst = await cupState(C1.code); const MT = cst.matches?.[0]?.id;
ok(!!MT, "J: staff set up a singles match (organizer powers intact) " + JSON.stringify({ r: cst.roster?.map((p) => p.team), s: cst.sessions?.length, d: so.msgs.filter((m) => m.type === "denied") }).slice(0, 300));
const sg = await sock(C1.code);
sg.send({ type: "score", ptoken: seat[GOLF.id], matchId: MT, slot: "acct_" + GOLF.id, hole: 0, value: 4, reqId: "own-s", basis: cst.matches[0].rev }); await sleep(150);
cst = await cupState(C1.code);
sg.send({ type: "stat", ptoken: seat[GOLF.id], matchId: MT, playerId: "acct_" + GOLF.id, hole: 0, key: "putts", value: 2, reqId: "own", basis: cst.matches[0].rev }); await sleep(150);
ok(sg.msgs.some((m) => m.reqId === "own" && m.ok), JSON.stringify(sg.msgs.filter((m) => m.reqId)).slice(0, 300) + " J: the golfer records their own putts with their seat");
A({ type: "stat", matchId: MT, playerId: "acct_" + GOLF.id, hole: 0, key: "putts", value: 1, reqId: "staff-stat", basis: (await cupState(C1.code)).matches[0].rev }); await sleep(150);
const ss = so.msgs.find((m) => m.reqId === "staff-stat");
ok(ss && ss.ok === false && (await cupState(C1.code)).matches[0].stats["acct_" + GOLF.id][0].putts === 2, "J: O5-04 — staff cannot change a golfer's stats during play");
so.close(); sg.close();
// TV / display read stays public and credential-free
ok((await cupState(C1.code)).name && !(await cupState(C1.code)).commissioners?.length, "J: the Cup's public board still reads without any credential");

await mf.dispose();
try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`\nFACSEC8: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
