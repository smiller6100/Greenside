// Stage A — FULL-WORKER runtime authorization tests (real worker/index.ts in workerd via miniflare,
// with all Durable Objects). Exercises the ACTUAL /api/org/:id/board endpoint and the Organization DO
// role layer, not just GolfRound. Build + run from the project root:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a_worker_auth_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };

const DO = (className) => ({ className, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }),
  modules: true,
  scriptPath: process.cwd() + "/worker_bundle.mjs",
  compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga" }, // allow org creation in the harness; the board accepts pilot|ga alike
  durableObjects: {
    GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"),
    LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"),
    RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization"),
  },
});
await mf.ready;

const base = "http://localhost";
const J = async (res) => { const t = await res.text(); try { return JSON.parse(t); } catch { return { _status: res.status, _text: t }; } };
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
async function newAccount(name) {
  const r = await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name }) });
  const d = await J(r); return { id: d.accountId, secret: d.secret };
}
const post = (path, a, body) => mf.dispatchFetch(`${base}${path}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json" }, body: JSON.stringify(body || {}) });
const getBoard = (orgId, a) => mf.dispatchFetch(`${base}/api/org/${orgId}/board`, { headers: a ? auth(a) : {} });

async function run() {
  console.log("Stage A — full-worker authorization runtime tests (workerd)");

  // ---- Seed: owner A creates org1; manager M is invited and accepts ----
  const A = await newAccount("Owner A");
  const org1 = (await J(await post("/api/org/create", A, { name: "Alpha GC" }))).orgId;
  ok(!!org1, "owner can create an organization");
  const M = await newAccount("Manager M");
  const inv = await J(await post(`/api/org/${org1}/invite`, A, { role: "manager" }));
  ok(inv.ok && inv.code, "owner can mint a staff invite");
  const acc = await J(await post(`/api/org/${org1}/accept`, M, { code: inv.code }));
  ok(acc.ok && acc.role === "manager", "invited staff can accept and become a member");

  // ---- Staff member CAN read the board; a non-member and an anonymous request CANNOT ----
  ok((await getBoard(org1, A)).status === 200, "owner can read the org board");
  ok((await getBoard(org1, M)).status === 200, "a current staff member can read the org board");
  ok((await getBoard(org1)).status === 401, "an unauthenticated board request is 401");
  const Outsider = await newAccount("Outsider");
  ok((await getBoard(org1, Outsider)).status === 403, "a non-member (cross-account) is forbidden from the board");

  // ---- Cross-ORGANIZATION access: a member of org2 cannot read org1's board ----
  const B = await newAccount("Owner B");
  const org2 = (await J(await post("/api/org/create", B, { name: "Beta GC" }))).orgId;
  ok((await getBoard(org1, B)).status === 403, "an owner of a DIFFERENT org cannot read this org's board (cross-org denied)");
  ok((await getBoard(org2, A)).status === 403, "and the reverse direction is denied too");

  // ---- STAFF REVOCATION: after the owner revokes M, M is immediately denied (live role, no cache) ----
  ok((await J(await post(`/api/org/${org1}/revoke`, A, { accountId: M.id }))).ok, "owner can revoke a staff member");
  ok((await getBoard(org1, M)).status === 403, "a REVOKED staff member is immediately denied the GPS board");

  // ---- ENVIRONMENT ISOLATION: a round whose env != the org env is dropped from the board ----
  // Positive control: a normally-created prod outing appears. Then seed a mismatched test-env round that
  // claims the org and index it; the board must exclude it. Seeding uses direct DO access; the ASSERTION
  // goes through the real worker board endpoint.
  const prodOuting = await J(await post(`/api/org/${org1}/outing`, A, { name: "Club Prod Outing", lat: 43.0, lng: -88.0 }));
  ok(prodOuting.ok && prodOuting.code, "owner can create a prod outing in a prod org");
  const golf = await mf.getDurableObjectNamespace("GOLF_ROUND");
  const orgNs = await mf.getDurableObjectNamespace("ORG");
  const MISM = "ZTESTENV";
  await golf.get(golf.idFromName(MISM)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ outing: true, orgId: org1, env: "test", players: [], scores: {} }) });
  await orgNs.get(orgNs.idFromName(org1)).fetch("https://do/event-add", { method: "POST", headers: { "x-actor": A.id, "content-type": "application/json" }, body: JSON.stringify({ type: "outing", code: MISM, name: "Mismatched env round" }) });
  const board = await J(await getBoard(org1, A));
  const codes = (board.rounds || []).map((r) => r.code);
  ok(codes.includes(prodOuting.code), "the matching-env (prod) outing appears on the board");
  ok(!codes.includes(MISM), "a test-env round claiming a prod org is EXCLUDED (environment isolation)");

  // ---- Where a golfer stands is for the staff who run the field, not for the reading role; the whole state of an event only for who runs it ----
  { const V = await newAccount("Reader"), vi = await J(await post(`/api/org/${org1}/invite`, A, { role: "viewer" })); await post(`/api/org/${org1}/accept`, V, { code: vi.code });
    const GPS = "ZGPSOUT", hole = { 1: 4 }; await golf.get(golf.idFromName(GPS)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ outing: true, orgId: org1, env: "prod", lat: 43, lng: -88, players: [{ id: "g1", name: "Gps Golfer", group: "1" }, { id: "g2", name: "Second Group", group: "2" }], course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4 })), scores: { g1: hole }, positions: { g1: { lat: 43.01234, lng: -88.05678, hole: 2, acc: 5, ts: Date.now() } } }) });
    await orgNs.get(orgNs.idFromName(org1)).fetch("https://do/event-add", { method: "POST", headers: { "x-actor": A.id, "content-type": "application/json" }, body: JSON.stringify({ type: "outing", code: GPS, name: "Located" }) });
    const run = await (await getBoard(org1, A)).text(), read = await getBoard(org1, V), rt = await read.text();
    ok(/43\.01234/.test(run), "the staff who run the field see where a golfer is"); ok(read.status === 200 && rt.includes("Located") && !/43\.01234|88\.05678/.test(rt), "the reading role sees the event and the groups, never a coordinate");
    // starter and ranger: the course while it is played, and nothing of the club's
    const hire = async (role) => { const x = await newAccount(role), i = await J(await post(`/api/org/${org1}/invite`, A, { role })), r = await J(await post(`/api/org/${org1}/accept`, x, { code: i.code })); ok(r.ok && r.role === role, `a ${role} can be invited`); return x; }, R = await hire("ranger"), T = await hire("starter");
    ok(/43\.01234/.test(await (await getBoard(org1, R)).text()) && /43\.01234/.test(await (await getBoard(org1, T)).text()), "both see where the groups are");
    const seen = async (x) => (await post(`/api/org/${org1}/ranger`, x, { code: GPS, group: "1", action: "seen", hole: 2 })).status; ok((await seen(R)) === 200 && (await seen(T)) === 200 && (await seen(V)) === 403, "both record a group seen; the reading role does not");
    const field = (x, b) => post(`/api/org/${org1}/ranger`, x, { code: GPS, ...b }), off = await J(await field(T, { group: "1", action: "out" })), again = await J(await field(R, { group: "1", groups: ["1", "2"], action: "out" }));
    ok(off.ok && off.seen.out > 0 && again.all[`${GPS}:1`].out === off.seen.out && again.all[`${GPS}:2`].out > 0, "the starter sends a group off; a second word does not move its start"); ok((await field(V, { group: "1", action: "out" })).status === 403 && (await field(V, { group: "1", action: "note", text: "x" })).status === 403, "the reading role sends nobody off and writes no note");
    const no = async (b) => (await J(await field(T, b))).ok === false; ok((await no({ group: "1", groups: ["1", "<b>"], action: "out" })) && (await no({ group: "1", action: "launch" })), "a wrong group or a made-up action is refused");
    const long = await J(await field(R, { group: "1", action: "note", text: "  slow   play " + "x".repeat(300) })); ok(long.seen.note.text.length === 140 && long.seen.note.text.startsWith("slow play x") && long.seen.hole === 2 && long.seen.out === off.seen.out, "a note is short, and keeps the sighting and the start"); ok(/slow play/.test(await (await getBoard(org1, T)).text()) && !/slow play/.test(await (await getBoard(org1, V)).text()), "and only the staff on the course read it"); ok(!(await J(await field(R, { group: "1", action: "note", text: "" }))).seen.note, "an empty note removes it");
    const club = async (x) => [await post(`/api/org/${org1}/tv-key`, x, { action: "disable" }), await post(`/api/org/${org1}/invite`, x, { role: "viewer" }), await post(`/api/org/${org1}/outing`, x, { name: "Not theirs", lat: 43, lng: -88 }), await post(`/api/org/${org1}/pace-settings`, x, { targetMin18: 200 })].map((r) => r.status); ok([...(await club(R)), ...(await club(T))].every((x) => x === 403), "neither changes the displays, the staff, the events or the club's settings");
    const tick = async (x) => (await post(`/api/org/${org1}/outing/${GPS}/registrations`, x, { action: "checkin", golferId: "nobody", checkedIn: true })).status; ok((await tick(R)) === 403 && (await tick(V)) === 403 && (await tick(T)) !== 403, "the starter checks golfers in; the ranger and the reading role do not");
    const bare = (o) => mf.dispatchFetch(`${base}/api/org/${org1}/outing/${GPS}`, { headers: auth(o) }); ok((await bare(V)).status === 403, "the reading role does not get the whole state of an event"); const own = await bare(A), ot = await own.text(); ok(own.status === 200 && !/43\.01234/.test(ot), "and nobody gets coordinates by that address"); }

  // ---- No-store: the board response must not be cacheable (defense against stale sensitive state) ----
  ok((await getBoard(org1, A)).headers.get("cache-control") === "no-store", "board responses are marked no-store");

  // ============ Stage A.1 — scoped outing-detail + scheduling ============
  const getDetail = (orgId, code, acct) => mf.dispatchFetch(`${base}/api/org/${orgId}/outing/${code}/detail`, { headers: acct ? auth(acct) : {} });
  const postSchedule = (orgId, code, acct, body) => mf.dispatchFetch(`${base}/api/org/${orgId}/outing/${code}/schedule`, { method: "POST", headers: { ...(acct ? auth(acct) : {}), "content-type": "application/json" }, body: JSON.stringify(body || {}) });

  // Create a richer outing (roster, groups, partial scores) to verify truthful counts + scoring reuse.
  const course18 = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));
  const rich = await J(await post(`/api/org/${org1}/outing`, A, {
    name: "Member-Guest", lat: 43.0, lng: -88.0, formats: { net: true }, customCard: { reason: "test scorecard" }, course: course18,
    players: [{ id: "a", name: "Al", hcp: 5, group: "1" }, { id: "b", name: "Bo", hcp: 10, group: "1" }, { id: "c", name: "Cy", hcp: 3, group: "2" }],
    scores: { a: { 1: 4, 2: 5 }, b: { 1: 5 } },
  }));
  ok(rich.ok && rich.code, "owner can create a rich outing");
  const RC = rich.code;

  // Authorization + env on the detail endpoint
  const dOwner = await J(await getDetail(org1, RC, A));
  ok(dOwner.ok && dOwner.outing.code === RC, "owner gets a scoped detail response");
  ok(dOwner.outing.players.length === 3 && dOwner.gps.golfers === 0, "truthful counts: roster 3, no GPS sharing");
  ok(dOwner.outing.schedule.startsAt === null, "an outing with no schedule reports Not scheduled (null), never createdAt");
  ok(dOwner.outing.scores && !("adminToken" in dOwner.outing) && dOwner.outing.lat != null, "detail carries scoring data + course location, not credentials");
  ok((await getDetail(org1, RC, A)).headers.get("cache-control") === "no-store", "detail responses are no-store");
  ok((await getDetail(org1, RC)).status === 401, "unauthenticated detail request is 401");
  ok((await getDetail(org1, RC, Outsider)).status === 403, "a non-member cannot read outing detail");
  ok((await getDetail(org1, RC, B)).status === 403, "cross-org: another org's owner cannot read this outing's detail");
  ok((await getDetail(org1, RC, M)).status === 403, "a REVOKED staff member cannot read outing detail");

  // Foreign / non-outing codes
  ok((await getDetail(org1, "NOPE1234", A)).status === 404, "a code not in this org's event index returns not-found (no leak)");
  ok((await getDetail(org1, MISM, A)).status === 403, "a test-env round claiming a prod org is rejected on detail (env isolation)");

  // Viewer can read but cannot edit the schedule (action-specific permission)
  const V = await newAccount("Viewer V");
  const vinv = await J(await post(`/api/org/${org1}/invite`, A, { role: "viewer" }));
  await post(`/api/org/${org1}/accept`, V, { code: vinv.code });
  ok((await getDetail(org1, RC, V)).status === 200, "a viewer (view permission) can read outing detail");
  ok((await J(await postSchedule(org1, RC, V, { startsAt: Date.now() }))).error === "forbidden", "a viewer CANNOT edit the schedule (manageEvents required)");
  ok((await J(await postSchedule(org1, RC, Outsider, { startsAt: Date.now() }))).error !== undefined, "a non-member cannot edit the schedule");

  // Authorized schedule create → edit → clear
  const when = Date.UTC(2027, 5, 1, 14, 30);
  ok((await J(await postSchedule(org1, RC, A, { startsAt: when, tz: "America/Chicago" }))).ok, "owner (manageEvents) can set a schedule");
  let d2 = await J(await getDetail(org1, RC, A));
  ok(d2.outing.schedule.startsAt === when && d2.outing.schedule.tz === "America/Chicago", "the schedule is persisted and returned");
  ok((await J(await postSchedule(org1, RC, A, { startsAt: null }))).ok, "owner can clear the schedule");
  d2 = await J(await getDetail(org1, RC, A));
  ok(d2.outing.schedule.startsAt === null, "cleared schedule reverts to Not scheduled");

  // Schedule write is rejected cross-org and for env mismatch
  ok((await postSchedule(org1, RC, B, { startsAt: when })).status === 403, "cross-org schedule write is forbidden");
  ok((await J(await postSchedule(org1, MISM, A, { startsAt: when }))).error === "forbidden", "schedule write on an env-mismatched round is forbidden");

  // STRICT schedule validation
  ok((await postSchedule(org1, RC, A, { startsAt: "not-a-number" })).status === 400, "a malformed startsAt is rejected (400)");
  ok((await postSchedule(org1, RC, A, { startsAt: when, tz: "Not/AZone" })).status === 400, "an invalid IANA time zone is rejected (400)");
  ok((await J(await postSchedule(org1, RC, A, { startsAt: when, tz: "America/Chicago" }))).ok, "a valid timestamp + IANA zone is accepted");
  ok((await J(await postSchedule(org1, RC, A, { startsAt: null }))).ok, "explicit null clears the schedule");
  ok((await J(await postSchedule(org1, RC, A, {}))).error === "missing-startsAt", "a missing startsAt is rejected (not a silent clear)");
  ok((await J(await postSchedule(org1, RC, A, { startsAt: "" }))).error === "invalid-startsAt", "an empty-string startsAt is rejected (not a clear)");
  ok((await J(await postSchedule(org1, RC, A, { startsAt: when }))).error === "missing-tz", "a scheduled instant without a time zone is rejected");
  ok((await mf.dispatchFetch(`${base}/api/org/${org1}/outing/${RC}/schedule`, { method: "POST", headers: { ...auth(A), "content-type": "application/json" }, body: "{not json" })).status === 400, "a malformed JSON body is rejected (400)");

  // GPS counts: authoritative ZERO (available:true, golfers:0) is distinct from unavailable
  const dg = await J(await getDetail(org1, RC, A));
  ok(dg.gps && dg.gps.available === true && dg.gps.golfers === 0, "GPS reports an authoritative zero (available, 0 sharing), not 'unavailable'");

  // The ORIGINAL (bare) outing endpoint now enforces env + outing-type + no-store, like the detail one
  ok((await mf.dispatchFetch(`${base}/api/org/${org1}/outing/${RC}`, { headers: auth(A) })).status === 200, "bare outing endpoint: owner 200");
  ok((await mf.dispatchFetch(`${base}/api/org/${org1}/outing/${RC}`, { headers: auth(A) })).headers.get("cache-control") === "no-store", "bare outing endpoint: no-store");
  ok((await mf.dispatchFetch(`${base}/api/org/${org1}/outing/${RC}`, { headers: auth(B) })).status === 403, "bare outing endpoint: cross-org 403");
  ok((await mf.dispatchFetch(`${base}/api/org/${org1}/outing/${MISM}`, { headers: auth(A) })).status === 403, "bare outing endpoint: env-mismatch 403 (gap closed)");

  console.log(`\n${pass} passed, ${fail} failed`);
  await mf.dispose();
  if (fail) process.exit(1);
}
run().catch((e) => { console.error(e); process.exit(1); });
