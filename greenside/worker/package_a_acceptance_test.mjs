// Package A — HTTP acceptance evidence against the real account endpoints + UserProfile DO:
// two-account isolation, two-device sync convergence, revision-safe correction, personal deletion
// (distinct from authoritative), handicap-seed sync, and server-enforced sandbox isolation (a test-env
// round never enters real history). Drives the Worker over miniflare.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/package_a_acceptance_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mkOpts = (owners) => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: owners },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare(mkOpts("P")); await mf.ready;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _t: t.slice(0, 160) }; } };
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.123.${(++ip) % 250 + 1}`;
const post = (p, a, b, h) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { ...(a ? auth(a) : {}), ...(h || {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const put = (p, a, b) => mf.dispatchFetch("http://localhost" + p, { method: "PUT", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const del = (p, a, b) => mf.dispatchFetch("http://localhost" + p, { method: "DELETE", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch("http://localhost" + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const mkAccount = async (name) => { const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name }) })); return { id: d.accountId, secret: d.secret }; };
const me = async (a) => J(await get("/api/account/me", a));
const pushRound = (a, snap) => put("/api/account/round", a, snap);

async function run() {
  console.log("Package A — two-account / two-device acceptance");
  const A = await mkAccount("Ann");
  const B = await mkAccount("Bob");

  // Two-device sync convergence: A "device 1" pushes a round; A "device 2" (same credentials) sees it.
  await J(await pushRound(A, { code: "RA01", me: "p1", savedAt: 1000, endedAt: 1000, name: "Casual 1", source: "casual" }));
  const a2 = await me(A); // a second device = a fresh GET with the same account
  ok(a2.ok && (a2.rounds || []).some((r) => r.code === "RA01"), "two-device: a round pushed on device 1 appears on device 2 (server is the source)");

  // Account isolation: B never sees A's rounds.
  const bView = await me(B);
  ok(bView.ok && !(bView.rounds || []).some((r) => r.code === "RA01"), "isolation: account B does not see account A's rounds");

  // Revision-safe correction: a higher-revision copy of the same round replaces the older one on sync.
  await J(await pushRound(A, { code: "RA01", me: "p1", savedAt: 2000, endedAt: 2000, name: "Casual 1 (corrected)", rev: 2, source: "casual" }));
  const a3 = await me(A);
  const ra01 = (a3.rounds || []).filter((r) => r.code === "RA01");
  ok(ra01.length === 1 && ra01[0].name === "Casual 1 (corrected)", "correction: the newer revision is the one stored (no duplicate)");

  // Personal deletion is distinct from an authoritative record: DELETE removes it from personal history.
  await J(await del("/api/account/round", A, { code: "RA01" }));
  const a4 = await me(A);
  ok(a4.ok && !(a4.rounds || []).some((r) => r.code === "RA01"), "deletion: a personal delete removes the round from the account's history");

  // Handicap-seed sync + isolation.
  const hp = await J(await put("/api/account/hcp", A, { index: 12.4 }));
  ok(hp.ok && hp.hcpSeed && hp.hcpSeed.index === 12.4 && hp.hcpSeed.source === "entered" && hp.hcpSeed.enteredAt, "seed: stored with value, provenance and date");
  ok((await me(A)).hcpSeed?.index === 12.4, "seed: follows the account (returned in /me)");
  ok(!(await me(B)).hcpSeed, "seed: account B has its own (none) — not A's");
  ok((await J(await put("/api/account/hcp", A, { index: 99 }))).ok === false, "seed: an out-of-range index is rejected");
  // B-05 — strict server-side validation: null/empty must NOT become 0 (Number(null)===0 guarded).
  ok((await J(await put("/api/account/hcp", A, { index: null }))).ok === false, "B-05: a null index is rejected server-side (never coerced to 0)");
  ok((await J(await put("/api/account/hcp", A, { index: "" }))).ok === false, "B-05: an empty index is rejected server-side");
  ok((await me(A)).hcpSeed?.index === 12.4, "B-05: a rejected payload leaves the prior seed intact (not zeroed)");

  // B-02 — server-side authority/ordering at the persistence boundary.
  const S = await mkAccount("Sol");
  await J(await pushRound(S, { code: "ORD", me: "p1", savedAt: 5000, name: "newer", source: "casual", env: "prod" }));
  await J(await pushRound(S, { code: "ORD", me: "p1", savedAt: 3000, name: "older", source: "casual", env: "prod" }));  // delayed OLDER upload
  ok((await me(S)).rounds.find((r) => r.code === "ORD")?.name === "newer", "B-02: an older snapshot uploaded after a newer one does NOT overwrite it");
  // B-02 — durable delete: a delayed re-upload of a not-newer snapshot cannot resurrect a deleted round.
  await J(await del("/api/account/round", S, { code: "ORD" }));
  ok(!(await me(S)).rounds.some((r) => r.code === "ORD"), "B-02: the round is deleted");
  await J(await pushRound(S, { code: "ORD", me: "p1", savedAt: 4000, name: "zombie", source: "casual", env: "prod" }));  // stale re-upload
  ok(!(await me(S)).rounds.some((r) => r.code === "ORD"), "B-02: a delayed stale upload cannot resurrect a deleted round (server tombstone)");
  // A genuinely NEWER re-save (after the delete) IS allowed, clearing the tombstone.
  await J(await pushRound(S, { code: "ORD", me: "p1", savedAt: Date.now(), name: "replayed", source: "casual", env: "prod" }));
  ok((await me(S)).rounds.find((r) => r.code === "ORD")?.name === "replayed", "B-02: a genuinely newer re-save after deletion is accepted (tombstone cleared)");

  // Server-enforced sandbox isolation: a round whose code resolves to a TEST-env outing never enters real
  // history (it is namespaced to testRounds), regardless of any client-supplied env.
  const owner = await mkAccount("Organizer");
  await mf.setOptions(mkOpts(owner.id));
  await J(await post("/api/org/test-club", owner, { ownerAccountId: owner.id }, { "x-admin-key": "ADMINKEY" }));
  const org = "gss-test-club";
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Sandbox", lat: 43, lng: -88 }))).code;
  await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 60, collectEmail: "off" } }));
  await J(await post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: "Aces", golfers: ["Ann Rivera", "Bo Kim", "Cy Patel", "Di Brooks"].map((n) => ({ name: n })), opId: rnd(8) }));
  const sc = await J(await get(`/api/org/${org}/outing/${code}/scoring`, owner));
  const g0 = sc.members[0].golferId;

  // B-03 — BEFORE A owns a slot: a managed round pushed to a personal account is REFUSED (unverified
  // participation is never attached), and the round does NOT enter history.
  const refused = await J(await pushRound(A, { code, me: "p1", savedAt: 2900, endedAt: 2900, name: "Not mine", env: "prod", source: "casual" }));
  ok(refused.ok === false && refused.error === "unverified-managed", "B-03: a managed round is REFUSED until the account owns a verified slot");
  ok(!((await me(A)).testRounds || []).some((r) => r.code === code), "B-03: the refused managed round is not stored anywhere");

  // Establish real Phase A ownership: staff assigns the slot to account A.
  await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-slot`, owner, { golferId: g0, accountId: A.id }));

  // Now A owns a verified slot. A pushes with env=prod AND a client-minted authoritative revision/lifecycle;
  // the server overrides env to test, strips the authority fields, and stores a provisional outing copy.
  await J(await pushRound(A, { code, me: "p1", savedAt: 3000, endedAt: 3000, name: "Sandbox round", env: "prod", source: "casual", rev: 5, lifecycle: "finalized", authoritative: true }));
  const a5 = await me(A);
  ok(!(a5.rounds || []).some((r) => r.code === code), "sandbox: a test-env round is NOT in real history (server overrides client env)");
  const tr = (a5.testRounds || []).find((r) => r.code === code);
  ok(!!tr, "sandbox: the owned test-env round is isolated to testRounds");
  ok(tr && tr.rev === undefined && tr.lifecycle === undefined && tr.authoritative === undefined, "A-03: server STRIPS client-minted rev/lifecycle/authoritative on a managed round");
  ok(tr && tr.provisional === true && tr.source === "outing", "A-03: an owned managed round is stored provisional + source resolved server-side");

  // B-03 — a DIFFERENT account that does NOT own a slot is still refused for the same managed code.
  const C = await mkAccount("Cal");
  const refusedC = await J(await pushRound(C, { code, me: "p1", savedAt: 3100, name: "Interloper", env: "prod" }));
  ok(refusedC.ok === false && refusedC.error === "unverified-managed", "B-03: a non-owner account cannot attach the same managed round");

  console.log(`Package A acceptance: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
