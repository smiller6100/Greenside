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
const mf = new Miniflare({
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

  // ---- No-store: the board response must not be cacheable (defense against stale sensitive state) ----
  ok((await getBoard(org1, A)).headers.get("cache-control") === "no-store", "board responses are marked no-store");

  console.log(`\n${pass} passed, ${fail} failed`);
  await mf.dispose();
  if (fail) process.exit(1);
}
run().catch((e) => { console.error(e); process.exit(1); });
