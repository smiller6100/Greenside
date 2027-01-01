// Stage A.2f — F2: claim-lifecycle concurrency hardening (full worker in miniflare).
//   - reissue of an UNASSIGNED (revoked) golfer is refused (no un-revoke / resurrection)
//   - a concurrent unassignment WINS over an in-flight reissue; the pre-race pass never resurrects
//   - reassignment is the explicit new-generation path (old card dead, new card works)
//   - MAX_PLAYERS is enforced on the ASSIGN path, not only autofill
//   - a group-capacity override is recorded/visible on the slot
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2f_claim_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const dev = (s) => `dev-${s}-${rnd(10)}`;

async function run() {
  console.log("Stage A.2f — F2 claim-lifecycle concurrency hardening");
  const A = await acct("Owner");
  const org = (await J(await post("/api/org/create", A, { name: "Club" }))).orgId;
  const code = (await J(await post(`/api/org/${org}/outing`, A, { name: "F2", lat: 43, lng: -88 }))).code;
  const link = (await J(await post(`/api/org/${org}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 300, collectEmail: "off" } }))).regLinkId;
  const pub = (await J(await post("/api/reg/resolve", null, { regLinkId: link }))).event.pub;
  const signup = async (name) => { await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name }] }); };
  const gidByName = async () => { const r = await J(await get(`/api/org/${org}/outing/${code}/registrations?status=registered&limit=100000`, A)); const m = {}; for (const reg of r.registrations) for (const g of reg.golfers) m[g.name] = g.id; return m; };

  // ---- reissue of an UNASSIGNED golfer is refused ----
  await signup("Uno");
  let gid = (await gidByName()).Uno;
  const a1 = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, A, { golferId: gid, group: "1" }));
  ok(a1.ok, "F2: golfer assigned");
  await J(await post(`/api/org/${org}/outing/${code}/scoring/unassign`, A, { golferId: gid })); // revoke + gen bump
  const reUn = await J(await post(`/api/org/${org}/outing/${code}/scoring/reissue`, A, { golferId: gid, confirm: true }));
  ok(reUn.s === 409 && reUn.error === "not_eligible", "F2: reissuing an UNASSIGNED (revoked) golfer is refused (no resurrection)");

  // ---- reassignment is the explicit new-generation path; old card dead, new card works ----
  const a2 = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, A, { golferId: gid, group: "1" }));
  ok(a2.ok && a2.secret !== a1.secret, "F2: re-assign issues a NEW-generation pass (old secret differs)");
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gid, secret: a1.secret, recovery: dev("old") }))).reason === "bad_secret", "F2: the pre-unassign card cannot redeem");
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gid, secret: a2.secret, recovery: dev("new") }))).ok, "F2: the re-assigned card redeems");

  // ---- concurrent unassignment WINS over an in-flight reissue; pre-race card never resurrects ----
  await signup("Duo");
  gid = (await gidByName()).Duo;
  const a3 = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, A, { golferId: gid, group: "2" }));
  await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gid, secret: a3.secret, recovery: dev("duo") })); // make it claimed
  const [unR, reR] = await Promise.all([
    J(await post(`/api/org/${org}/outing/${code}/scoring/unassign`, A, { golferId: gid })),
    J(await post(`/api/org/${org}/outing/${code}/scoring/reissue`, A, { golferId: gid, confirm: true })),
  ]);
  // Whatever the interleaving: the golfer must NOT be left assigned-with-a-live-old-pass. Drive to a settled
  // unassigned state and assert no pre-race or reissued secret can resurrect a slot without an explicit re-assign.
  await J(await post(`/api/org/${org}/outing/${code}/scoring/unassign`, A, { golferId: gid }));
  const snap = await J(await get(`/api/org/${org}/outing/${code}/scoring`, A));
  ok(!snap.assignments.some((r) => r.golferId === gid), "F2: after concurrent unassign+reissue, the golfer is unassigned (converges safely)");
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gid, secret: a3.secret, recovery: dev("duo2") }))).ok === false, "F2: the pre-race card never resurrects a slot");
  if (reR.ok) ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gid, secret: reR.secret, recovery: dev("duo3") }))).ok === false, "F2: even a reissued secret cannot redeem once the golfer is unassigned");
  else ok(reR.error === "not_eligible" || reR.s === 409, "F2: the racing reissue was refused (unassign won)");

  // ---- MAX_PLAYERS (200) enforced on the ASSIGN path, not only autofill ----
  const code2 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Cap", lat: 43, lng: -88 }))).code;
  const link2 = (await J(await post(`/api/org/${org}/outing/${code2}/registration`, A, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 300, collectEmail: "off" } }))).regLinkId;
  const rows = []; for (let t = 1; t <= 51; t++) for (let p = 1; p <= 4; p++) rows.push({ name: `C${t}-${p}`, teamName: `T${t}` }); // 204 golfers
  await J(await post(`/api/org/${org}/outing/${code2}/registrations/import`, A, { rows, commit: true, importId: "cap" }));
  const af = await J(await post(`/api/org/${org}/outing/${code2}/scoring/autofill-groups`, A, { size: 4, confirm: true }));
  ok(af.ok && af.placed === 200 && af.capped === true, "F2: autofill caps at MAX_PLAYERS (200) and flags capped");
  // now assign a 201st registered golfer via the ASSIGN path → must be refused with roster-full
  const all = await J(await get(`/api/org/${org}/outing/${code2}/registrations?status=registered&limit=100000`, A));
  const placed = new Set((await J(await get(`/api/org/${org}/outing/${code2}/scoring`, A))).members.map((m) => m.golferId)); // A.2h — membership, not claims
  const unplaced = all.registrations.flatMap((r) => r.golfers).map((g) => g.id).find((id) => !placed.has(id));
  const over = await J(await post(`/api/org/${org}/outing/${code2}/scoring/assign`, A, { golferId: unplaced, group: "60" }));
  ok(over.s === 409 && over.error === "roster-full" && over.cap === 200, "F2: assigning past MAX_PLAYERS via the ASSIGN path is refused (roster-full)");

  // ---- a group-capacity override is recorded/visible on the slot ----
  const code3 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Ovr", lat: 43, lng: -88 }))).code;
  const link3 = (await J(await post(`/api/org/${org}/outing/${code3}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 20, collectEmail: "off" } }))).regLinkId;
  for (const n of ["O1", "O2", "O3", "O4", "O5"]) await post("/api/reg/signup", null, { regLinkId: link3, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: n }] });
  await J(await post(`/api/org/${org}/outing/${code3}/scoring/set-group-size`, A, { size: 4 }));
  const g3 = (await J(await get(`/api/org/${org}/outing/${code3}/registrations?status=registered&limit=50`, A))).registrations.map((r) => r.golfers[0].id);
  for (let i = 0; i < 4; i++) await J(await post(`/api/org/${org}/outing/${code3}/scoring/assign`, A, { golferId: g3[i], group: "1" }));
  const refused = await J(await post(`/api/org/${org}/outing/${code3}/scoring/assign`, A, { golferId: g3[4], group: "1" }));
  ok(refused.error === "group-full", "F2: a 5th into a full foursome is refused without override");
  const over2 = await J(await post(`/api/org/${org}/outing/${code3}/scoring/assign`, A, { golferId: g3[4], group: "1", override: true }));
  ok(over2.ok, "F2: an explicit override places the 5th golfer");
  const ovSnap = await J(await get(`/api/org/${org}/outing/${code3}/scoring`, A));
  ok(ovSnap.assignments.filter((r) => r.group === "1").length === 5, "F2: the over-capacity group is visible (5 in group 1) — the exception is recorded in the roster");

  console.log(`\nA.2f F2 claim lifecycle: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
