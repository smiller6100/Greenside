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
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts("P")) }); await mf.ready;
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
  // §5 — explicit, synchronized starting-index REMOVAL (done last so the seed is present for the checks above).
  // A rev-bearing seed requires the matching revision to delete (legacy-safe compare-and-delete).
  const curRev = (await me(A)).hcpSeed?.rev;
  ok(typeof curRev === "number", "seed-removal: the stored seed carries a server revision");
  ok((await J(await del("/api/account/hcp", A))).ok === false, "seed-removal: a no-rev DELETE of a rev-bearing seed is refused (no unconditional bypass)");
  ok((await me(A)).hcpSeed?.index === 12.4, "seed-removal: the refused no-rev DELETE left the seed intact");
  const rm = await J(await del("/api/account/hcp?rev=" + curRev, A));
  ok(rm.ok && rm.hcpSeed === null, "seed-removal: DELETE with the matching revision clears the seed and returns hcpSeed:null");
  ok(!(await me(A)).hcpSeed, "seed-removal: the seed is gone from the account (won't resurrect on sync)");
  ok((await J(await del("/api/account/hcp", A))).ok === true, "seed-removal: removing an already-empty seed is a safe no-op");
  // Durable revision: after deletion, a fresh PUT must NOT reuse an earlier revision.
  const re = await J(await put("/api/account/hcp", A, { index: 7.2 }));
  ok(re.ok && typeof re.hcpSeed.rev === "number" && re.hcpSeed.rev > curRev, "seed-removal: a re-saved seed gets a HIGHER revision (no reuse after delete)");
  await J(await del("/api/account/hcp?rev=" + re.hcpSeed.rev, A));  // clean up so later assertions see no seed

  // B-02 — server-side authority/ordering at the persistence boundary.
  const S = await mkAccount("Sol");
  await J(await pushRound(S, { code: "ORD", me: "p1", savedAt: 5000, name: "newer", source: "casual", env: "prod" }));
  await J(await pushRound(S, { code: "ORD", me: "p1", savedAt: 3000, name: "older", source: "casual", env: "prod" }));  // delayed OLDER upload
  ok((await me(S)).rounds.find((r) => r.code === "ORD")?.name === "newer", "B-02: an older snapshot uploaded after a newer one does NOT overwrite it");
  // B-02/C-3 — durable delete: a tombstone blocks EVERY ordinary upload, even one with a NEWER savedAt (a
  // newer timestamp alone is not proof of intentional restoration — it may be a stale-device replay).
  const delORD = await J(await del("/api/account/round", S, { code: "ORD", basis: 5000 }));
  ok(!(await me(S)).rounds.some((r) => r.code === "ORD"), "C-3: the round is deleted");
  await J(await pushRound(S, { code: "ORD", me: "p1", savedAt: 9e12, name: "zombie", source: "casual", env: "prod" }));  // newer, but not an explicit restore
  ok(!(await me(S)).rounds.some((r) => r.code === "ORD"), "C-3: a newer plain upload cannot resurrect a deleted round (newer savedAt alone is insufficient)");
  // Only an EXPLICIT restore clears the tombstone.
  await J(await pushRound(S, { code: "ORD", me: "p1", savedAt: 9e12, name: "restored", source: "casual", env: "prod", restore: true, restoreGen: delORD.gen })); // P12R §6: a restore names the deletion it undoes
  ok((await me(S)).rounds.find((r) => r.code === "ORD")?.name === "restored", "C-3: an explicit restore (restore:true) re-associates the round");
  // C-3 — a DELAYED delete retry addressed to the OLD basis cannot remove the authorized restoration.
  await J(await del("/api/account/round", S, { code: "ORD", basis: 5000 }));  // stale device still deleting the old version
  ok((await me(S)).rounds.some((r) => r.code === "ORD"), "C-3: a stale delete (old basis) does NOT remove a newer authorized restoration");

  // C-2 — a verified slot owner cannot attach ANOTHER golfer's participant. The stored managed snapshot's
  // participant is the server-verified slot, overriding any client-claimed participant id. (Verified below in
  // the sandbox block once ownership is established.)
  // C-4 — canonical identity invariant evidence (per-account code + env mutual exclusivity).
  const K1 = await mkAccount("Kai"); const K2 = await mkAccount("Kim");
  await J(await pushRound(K1, { code: "DUP", me: "p1", savedAt: 1, name: "kai's", source: "casual", env: "prod" }));
  await J(await pushRound(K2, { code: "DUP", me: "zz", savedAt: 1, name: "kim's", source: "casual", env: "prod" }));
  ok((await me(K1)).rounds.find((r) => r.code === "DUP")?.name === "kai's" && (await me(K2)).rounds.find((r) => r.code === "DUP")?.name === "kim's", "C-4: the same code under two accounts maps to two INDEPENDENT records (per-account canonical identity)");
  // C-4 — a code lives in exactly ONE env namespace (prod XOR test), so a code-addressed delete/tombstone is
  // unambiguous. A prod casual round is in `rounds`, never in `testRounds`.
  ok((await me(K1)).rounds.some((r) => r.code === "DUP") && !((await me(K1)).testRounds || []).some((r) => r.code === "DUP"), "C-4: a prod round is in exactly one namespace (env mutual-exclusivity)");
  // C-4 — retention: the SERVER keeps the full history (no cap); the 2000 client cap is a display cache only.
  const R = await mkAccount("Ren");
  for (let i = 0; i < 30; i++) await J(await pushRound(R, { code: "H" + i, me: "p1", savedAt: i + 1, name: "r" + i, source: "casual", env: "prod" }));
  ok((await me(R)).rounds.length === 30, "C-4: the server returns the full lifetime history (no server-side record cap)");

  // Server-enforced sandbox isolation: a round whose code resolves to a TEST-env outing never enters real
  // history (it is namespaced to testRounds), regardless of any client-supplied env.
  const owner = await mkAccount("Organizer");
  await mf.setOptions(mkOpts(owner.id));
  await J(await post("/api/org/test-club", owner, { ownerAccountId: owner.id }, { "x-admin-key": "ADMINKEY" }));
  const org = "gss-test-club";
  // P13 — every event of the test club is open to its authorised testers only, so the golfers in this section are
  // members of the test club; an account that is not one is refused before any ownership rule is consulted.
  const tester = async (acc) => { const inv = await J(await post(`/api/org/${org}/invite`, owner, { role: "viewer" })); const r = await J(await post(`/api/org/${org}/accept`, acc, { code: inv.code })); if (!r.ok) throw new Error("tester join failed: " + JSON.stringify(r)); return acc; };
  await tester(A);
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

  // Now A owns a verified slot. A pushes with env=prod, a client-minted authoritative revision/lifecycle, AND
  // a bogus client participant id; the server overrides env to test, strips authority fields, binds the
  // VERIFIED participant slot (ignoring the client claim), and stores a provisional outing copy.
  await J(await pushRound(A, { code, me: "p1", savedAt: 3000, endedAt: 3000, name: "Sandbox round", env: "prod", source: "casual", rev: 5, lifecycle: "finalized", authoritative: true, participant: "someone-elses-golfer" }));
  const a5 = await me(A);
  ok(!(a5.rounds || []).some((r) => r.code === code), "sandbox: a test-env round is NOT in real history (server overrides client env)");
  const tr = (a5.testRounds || []).find((r) => r.code === code);
  ok(!!tr, "sandbox: the owned test-env round is isolated to testRounds");
  ok(tr && tr.rev === undefined && tr.lifecycle === undefined && tr.authoritative === undefined, "A-03: server STRIPS client-minted rev/lifecycle/authoritative on a managed round");
  ok(tr && tr.provisional === true && tr.source === "outing", "A-03: an owned managed round is stored provisional + source resolved server-side");
  ok(tr && tr.participant === String(g0) && tr.participant !== "someone-elses-golfer", "C-2: the stored managed participant is the SERVER-VERIFIED slot, not the client-claimed id");

  // B-03 — a DIFFERENT account that does NOT own a slot is still refused for the same managed code.
  const C = await tester(await mkAccount("Cal"));
  const X = await mkAccount("Not a tester");
  const refusedX = await J(await pushRound(X, { code, me: "p1", savedAt: 3100, name: "Outsider", env: "prod" }));
  ok(refusedX.s === 403 && refusedX.error === "sandbox-auth" && !((await me(X)).testRounds || []).length && !((await me(X)).rounds || []).length, "sandbox: an account that is not a tester cannot attach a test-club round at all (403, nothing stored)");
  const refusedC = await J(await pushRound(C, { code, me: "p1", savedAt: 3100, name: "Interloper", env: "prod" }));
  ok(refusedC.ok === false && refusedC.error === "unverified-managed", "B-03: a non-owner account cannot attach the same managed round");

  // D-3 — concurrent persistence asserts the INTENDED WINNING state for each serialized order (the DO
  // serializes; we drive both orders explicitly and assert the deterministic winner), plus a consistency
  // check that a true concurrent race never yields a corrupt/duplicate state.
  // Order 1 — DELETE then PUT (no restore): the delete wins; the later plain PUT is blocked by the tombstone.
  const Z1 = await mkAccount("Zed1");
  await J(await pushRound(Z1, { code: "RC1", me: "p1", savedAt: 100, name: "seed", source: "casual", env: "prod" }));
  await J(await del("/api/account/round", Z1, { code: "RC1", basis: 100 }));
  await J(await pushRound(Z1, { code: "RC1", me: "p1", savedAt: 200, name: "late", source: "casual", env: "prod" }));
  ok(!(await me(Z1)).rounds.some((r) => r.code === "RC1"), "D-3: DELETE-then-PUT -> deletion wins (tombstone blocks the later put)");
  // Order 2 — two PUTs: the HIGHER revision wins and a lower one never overwrites it.
  const Z2 = await mkAccount("Zed2");
  await J(await pushRound(Z2, { code: "RC2", me: "p1", savedAt: 300, name: "higher", source: "casual", env: "prod" }));
  await J(await pushRound(Z2, { code: "RC2", me: "p1", savedAt: 200, name: "lower", source: "casual", env: "prod" }));
  ok((await me(Z2)).rounds.find((r) => r.code === "RC2")?.name === "higher", "D-3: competing PUTs -> the higher-revision snapshot is the winner");
  // Consistency under a true race: Promise.all of PUT+DELETE yields exactly one consistent end state.
  const Z3 = await mkAccount("Zed3");
  await J(await pushRound(Z3, { code: "RC3", me: "p1", savedAt: 100, name: "seed", source: "casual", env: "prod" }));
  await Promise.all([
    pushRound(Z3, { code: "RC3", me: "p1", savedAt: 200, name: "put", source: "casual", env: "prod" }),
    del("/api/account/round", Z3, { code: "RC3", basis: 100 }),
  ]);
  const z3 = (await me(Z3)).rounds.filter((r) => r.code === "RC3");
  ok(z3.length <= 1, "D-3: a true concurrent PUT/DELETE race leaves no duplicate/corrupt state");

  console.log(`Package A acceptance: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
