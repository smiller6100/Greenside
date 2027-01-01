// Stage A.3 Phase A — candidate reservation must never obstruct legitimate ownership (R-entry correction).
// A valid personal invitation (authoritative proof) claims a slot even if another account holds an
// unverified "this is me" pending reservation. Plus candidate cancellation / wrong-selection recovery, and
// one-account-one-slot across pending + claimed.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a3_candidate_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _t: t.slice(0, 160) }; } };
const mkOpts = (owners) => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: owners },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts("P")) }); await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.118.${(++ip) % 250 + 1}`;
const post = (p, a, b, h) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { ...(a ? auth(a) : {}), ...(h || {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch("http://localhost" + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const mkAccount = async (name) => { const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name }) })); return { id: d.accountId, secret: d.secret }; };
const sx = (a, org, code, op, b) => post(`/api/org/${org}/outing/${code}/scoring/${op}`, a, b);
const link = (a, org, pub, body) => post(`/api/reg/link`, a, { orgId: org, pub, ...body });
const ownOf = async (owner, org, code, gid) => { const sc = await J(await get(`/api/org/${org}/outing/${code}/scoring`, owner)); return (sc.members.find((m) => m.golferId === gid) || {}).own; };

async function run() {
  console.log("Stage A.3 Phase A — candidate reservation vs legitimate ownership");
  const owner = await mkAccount("Owner");
  await mf.setOptions(mkOpts(owner.id));
  // P13 — guest and non-member flows run on an ORDINARY club: every event of the GS2 Test Golf Club is closed to
  // anyone but its authorised testers (worker/p13_sandbox_test.mjs section D proves that side).
  const org = (await J(await post("/api/org/create", owner, { name: "Ordinary Golf Club" }))).orgId;
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Cand", lat: 43, lng: -88 }))).code;
  await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 60, collectEmail: "off" } }));
  await J(await post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: "Aces", golfers: ["Ann", "Bo", "Cy", "Di"].map((n) => ({ name: n })), opId: rnd(8) }));
  const sc = await J(await get(`/api/org/${org}/outing/${code}/scoring`, owner));
  const pub = sc.pub, g0 = sc.members[0].golferId, g1 = sc.members[1].golferId, g2 = sc.members[2].golferId, g3 = sc.members[3].golferId;
  await J(await sx(owner, org, code, "issue-passes", { all: true }));
  const cards = await J(await sx(owner, org, code, "claim-cards", {}));
  const secretOf = (gid) => cards.cards.find((c) => String(c.golferId) === gid).secret;

  // ---- 1) an unverified pending reservation must NOT block a valid invitation from another account ----
  const A = await mkAccount("A"), B = await mkAccount("B");
  ok((await J(await link(A, org, pub, { golferId: g0, action: "select" }))).ok, "setup: A reserves g0 (pending)");
  ok(await ownOf(owner, org, code, g0) === "pending", "setup: g0 is pending");
  const red = await J(await post(`/api/reg/claim`, B, { orgId: org, pub, golferId: g0, secret: secretOf(g0), recovery: rnd(20) }));
  ok(red.ok && red.sk && red.linked, "1: B's valid invitation CLAIMS g0 despite A's pending reservation");
  ok(await ownOf(owner, org, code, g0) === "claimed", "1: g0 is now claimed (by B)");

  // ---- 2) candidate cancellation / wrong-selection recovery ----
  ok((await J(await link(A, org, pub, { golferId: g1, action: "select" }))).ok, "2: A reserves g1");
  ok((await J(await link(A, org, pub, { golferId: g1, action: "cancel" }))).ok, "2: A cancels its own reservation");
  ok(await ownOf(owner, org, code, g1) === "open", "2: g1 is open again after cancel");
  ok((await J(await link(B, org, pub, { golferId: g1, action: "cancel" }))).s === 409, "2: a non-holder cannot cancel someone's reservation");

  // ---- 3) a fresh pending reservation does hold vs another candidate, until released ----
  ok((await J(await link(A, org, pub, { golferId: g2, action: "select" }))).ok, "3: A reserves g2");
  const C = await mkAccount("C");
  ok((await J(await link(C, org, pub, { golferId: g2, action: "select" }))).error === "slot_pending_other", "3: C cannot grab A's fresh reservation");
  ok((await J(await link(A, org, pub, { golferId: g2, action: "cancel" }))).ok, "3: A releases g2");
  ok((await J(await link(C, org, pub, { golferId: g2, action: "select" }))).ok, "3: now C can reserve g2");

  // ---- 4) claiming a real slot releases the account's other stray pending ----
  const D = await mkAccount("D");
  ok((await J(await link(D, org, pub, { golferId: g3, action: "select" }))).ok, "4: D reserves g3");
  // D now redeems g1's invitation (claims g1); its stray g3 reservation must be released
  const redD = await J(await post(`/api/reg/claim`, D, { orgId: org, pub, golferId: g1, secret: secretOf(g1), recovery: rnd(20) }));
  ok(redD.ok && redD.linked, "4: D claims g1 via invitation");
  ok(await ownOf(owner, org, code, g3) === "open", "4: D's stray g3 reservation is released on claim");

  console.log(`A.3 Phase A candidate: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
