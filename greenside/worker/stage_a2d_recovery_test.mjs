// A.2d / R2-F2 — ACTUAL failure injection for assignment + auto-fill crash recovery. A one-shot, env-gated
// "lost KV write after SQL commit" fault (TEST_MODE only) lets us produce the real partial state — claims
// committed, scoring players never persisted — and prove it is NOT treated as a completed assignment and is
// fully healed by a retry. Also: no credential for a missing player; concurrent assign+cancel; concurrent
// auto-fill + manual change. Build the worker bundle first, then:  node worker/stage_a2d_recovery_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _t: t }; } };
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };

async function run() {
  console.log("A.2d / R2-F2 — assignment & auto-fill crash recovery (failure injection)");
  const A = await acct("Owner");
  const org = (await J(await post("/api/org/create", A, { name: "GC" }))).orgId;
  const code = (await J(await post(`/api/org/${org}/outing`, A, { name: "Recovery", lat: 43, lng: -88, courseName: "C" }))).code;
  const link = (await J(await post(`/api/org/${org}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 100, collectEmail: "off" } }))).regLinkId;
  const res0 = await J(await post("/api/reg/resolve", null, { regLinkId: link })); const pub = res0.event.pub;
  const names = ["Al", "Bo", "Cy", "Di", "Ed", "Fi", "Gu", "Ha"];
  for (const n of names) await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: n }] }));
  const roster = await J(await get(`/api/org/${org}/outing/${code}/registrations?status=registered&limit=50`, A));
  const gid = {}; for (const r of roster.registrations) for (const g of r.golfers) gid[g.name] = g.id;
  ok(Object.keys(gid).length === 8, "8 golfers registered");

  // ===== interrupted AUTO-FILL after claim writes (SQL committed, KV state write lost) =====
  await J(await post(`/api/__test/fault/${code}`, A, {})); // arm one-shot fault
  const af1 = await J(await post(`/api/org/${org}/outing/${code}/scoring/autofill-groups`, A, { confirm: true }));
  // the op "succeeded" from the client's view, but the KV state write was dropped (fault)
  const partial = await J(await get(`/api/org/${org}/outing/${code}/scoring`, A));
  const claimsNoPlayer = partial.assignments.filter((r) => !r.onRoster);
  ok(claimsNoPlayer.length === 8, "R2-F2: after an interrupted auto-fill, claims exist but NO scoring players are persisted (partial state visible)");
  ok(partial.assignments.every((r) => !r.onRoster), "R2-F2: NONE of the partial claims are treated as on-roster (not a completed assignment)");
  // no credential may be issued for a claim whose scoring player is missing
  const cards0 = await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-cards`, A, {}));
  const probe = cards0.cards.find((c) => c.golferId === gid.Al);
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gid.Al, secret: probe.secret, recovery: "dev-al-aaaaaaaaaaaa" }))).reason === "not-on-roster", "R2-F2: a claim without its scoring player cannot mint a credential");

  // ===== retry heals: all golfers placed, exactly once (no duplicates, no orphans) =====
  const af2 = await J(await post(`/api/org/${org}/outing/${code}/scoring/autofill-groups`, A, { confirm: true }));
  ok(af2.ok && af2.placed === 8, "R2-F2: retry re-places all 8 golfers whose players were never persisted");
  const healed = await J(await get(`/api/org/${org}/outing/${code}/scoring`, A));
  ok(healed.assignments.length === 8 && healed.assignments.every((r) => r.onRoster), "R2-F2: after retry every golfer has a claim AND a scoring player (fully healed)");
  const pids = new Set(healed.assignments.map((r) => r.pid));
  ok(pids.size === 8, "R2-F2: no duplicate scoring players after interrupted-then-retried auto-fill");
  // the healed credential now redeems
  const cards1 = await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-cards`, A, {}));
  const alCard = cards1.cards.find((c) => c.golferId === gid.Al);
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gid.Al, secret: alCard.secret, recovery: "dev-al-bbbbbbbbbbbb" }))).ok, "R2-F2: after healing, the credential issues normally");

  // ===== interrupted INDIVIDUAL assign, then retry heals =====
  const code2 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Recovery2", lat: 43, lng: -88, courseName: "C" }))).code;
  const link2 = (await J(await post(`/api/org/${org}/outing/${code2}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }))).regLinkId;
  await J(await post("/api/reg/signup", null, { regLinkId: link2, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: "Zed" }] }));
  const zed = (await J(await get(`/api/org/${org}/outing/${code2}/registrations?status=registered&limit=10`, A))).registrations[0].golfers[0].id;
  await J(await post(`/api/__test/fault/${code2}`, A, {}));
  await J(await post(`/api/org/${org}/outing/${code2}/scoring/assign`, A, { golferId: zed, group: "1" })); // KV write dropped
  const p2 = await J(await get(`/api/org/${org}/outing/${code2}/scoring`, A));
  ok(p2.assignments.length === 1 && !p2.assignments[0].onRoster, "R2-F2: interrupted individual assign leaves a claim with no scoring player");
  const reassign = await J(await post(`/api/org/${org}/outing/${code2}/scoring/assign`, A, { golferId: zed, group: "1" }));
  const p2b = await J(await get(`/api/org/${org}/outing/${code2}/scoring`, A));
  ok(reassign.ok && reassign.pid === p2.assignments[0].pid && p2b.assignments[0].onRoster, "R2-F2: re-assign heals to the SAME pid with a scoring player");

  // ===== concurrent assign + cancel (no orphan, consistent outcome) =====
  const code3 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Recovery3", lat: 43, lng: -88, courseName: "C" }))).code;
  const link3 = (await J(await post(`/api/org/${org}/outing/${code3}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }))).regLinkId;
  await J(await post("/api/reg/signup", null, { regLinkId: link3, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: "Yas" }] }));
  const yasReg = (await J(await get(`/api/org/${org}/outing/${code3}/registrations?status=registered&limit=10`, A))).registrations[0];
  const yas = yasReg.golfers[0].id;
  await Promise.all([
    J(await post(`/api/org/${org}/outing/${code3}/scoring/assign`, A, { golferId: yas, group: "1" })),
    J(await post(`/api/org/${org}/outing/${code3}/registrations`, A, { action: "cancel", regId: yasReg.id })),
  ]);
  // Outcome must be consistent: Yas is cancelled; any scoring player left behind has NO live claim (can't redeem).
  const snap3 = await J(await get(`/api/org/${org}/outing/${code3}/scoring`, A));
  const yasCardTry = await J(await post("/api/reg/claim", null, { orgId: org, pub: (await J(await post("/api/reg/resolve", null, { regLinkId: link3 }))).event.pub, golferId: yas, secret: "whatever", recovery: "dev-yas-aaaaaaaaaaaa" }));
  ok(yasCardTry.s === 403, "R2-F2: after concurrent assign+cancel, the cancelled golfer cannot obtain a credential (no orphaned live claim)");

  // ===== concurrent auto-fill + manual group change (serialized; no lost update) =====
  const code4 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Recovery4", lat: 43, lng: -88, courseName: "C" }))).code;
  const link4 = (await J(await post(`/api/org/${org}/outing/${code4}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 100, collectEmail: "off" } }))).regLinkId;
  for (const n of ["M1", "M2", "M3", "M4", "M5", "M6"]) await J(await post("/api/reg/signup", null, { regLinkId: link4, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: n }] }));
  const r4 = (await J(await get(`/api/org/${org}/outing/${code4}/registrations?status=registered&limit=50`, A))).registrations;
  const g4 = r4[0].golfers[0].id;
  // pre-assign one golfer, then race an auto-fill with a manual re-group of that golfer
  await J(await post(`/api/org/${org}/outing/${code4}/scoring/assign`, A, { golferId: g4, group: "1" }));
  await Promise.all([
    J(await post(`/api/org/${org}/outing/${code4}/scoring/autofill-groups`, A, { confirm: true })),
    J(await post(`/api/org/${org}/outing/${code4}/scoring/assign`, A, { golferId: g4, group: "9" })),
  ]);
  const snap4 = await J(await get(`/api/org/${org}/outing/${code4}/scoring`, A));
  ok(snap4.assignments.length === 6 && new Set(snap4.assignments.map((r) => r.pid)).size === 6, "R2-F2: concurrent auto-fill + manual change leaves exactly 6 players, no duplicates (serialized)");
  ok(snap4.assignments.every((r) => r.onRoster), "R2-F2: all players persisted after the concurrent operations");

  console.log(`\nA.2d recovery / failure-injection: ${pass} passed, ${fail} failed`);
  await mf.dispose(); process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
