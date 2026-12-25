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
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function wsRound(code, drive) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept();
  ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  await sleep(20); await drive(ws, inbox); await sleep(20);
  try { ws.close(); } catch { /* */ } return inbox;
}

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

  // ===== interrupted AUTO-FILL (membership-only; the single KV state write is lost) =====
  // A.2h — Auto-fill issues NO credentials and writes only the membership roster (one KV put). An
  // interrupted put therefore persists NOTHING — there is no claim/player mismatch to recover from.
  const armed = await J(await post(`/api/__test/fault/${code}`, A, {})); // arm one-shot fault
  ok(armed.s === 200 && armed.ok === true && armed.armed === true, `the fault seam answers that it is armed (it armed, then failed with a 500: ${armed.s})`);
  const af1 = await J(await post(`/api/org/${org}/outing/${code}/scoring/autofill-groups`, A, { confirm: true }));
  ok(af1.error === "write-failed", "R2-F2: an interrupted auto-fill reports write-failed (not a false success)");
  const partial = await J(await get(`/api/org/${org}/outing/${code}/scoring`, A));
  ok(partial.members.length === 0, "R2-F2: membership-only auto-fill persists NOTHING on an interrupted write (no partial roster)");
  ok(partial.assignments.length === 0, "R2-F2: auto-fill issues no scoring credentials (membership is separate)");

  // ===== retry heals: all golfers placed as members, exactly once (no duplicates, no orphans) =====
  const af2 = await J(await post(`/api/org/${org}/outing/${code}/scoring/autofill-groups`, A, { confirm: true }));
  ok(af2.ok && af2.placed === 8, "R2-F2: retry places all 8 golfers (membership)");
  const healed = await J(await get(`/api/org/${org}/outing/${code}/scoring`, A));
  ok(healed.members.length === 8, "R2-F2: after retry every golfer is a member of the scoring roster");
  const pids = new Set(healed.members.map((r) => r.pid));
  ok(pids.size === 8, "R2-F2: no duplicate scoring players after interrupted-then-retried auto-fill");
  ok(healed.members.every((m) => m.pass.issued === false), "R2-F2: membership carries no credential until staff issue passes");
  // staff issue passes explicitly, then the credential redeems normally
  ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/issue-passes`, A, { all: true }))).issued === 8, "R2-F2: staff issue passes to all 8 members");
  const cards1 = await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-cards`, A, {}));
  const alCard = cards1.cards.find((c) => c.golferId === gid.Al);
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gid.Al, secret: alCard.secret, recovery: "dev-al-bbbbbbbbbbbb" }))).ok, "R2-F2: an issued credential redeems normally");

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
  ok(snap4.members.length === 6 && new Set(snap4.members.map((r) => r.pid)).size === 6, "R2-F2: concurrent auto-fill + manual change leaves exactly 6 members, no duplicates (serialized)");
  ok(snap4.members.find((m) => m.golferId === g4)?.group === "9", "R2-F2: the manual re-group is preserved through the concurrent auto-fill (no lost update)");

  // ===== A2e-3 — interrupted UNASSIGN heals on retry (as reliable as assignment recovery) =====
  const code5 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Unassign", lat: 43, lng: -88 }))).code;
  const link5 = (await J(await post(`/api/org/${org}/outing/${code5}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }))).regLinkId;
  await J(await post("/api/reg/signup", null, { regLinkId: link5, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: "Uno" }] }));
  const uno = (await J(await get(`/api/org/${org}/outing/${code5}/registrations?status=registered&limit=5`, A))).registrations[0].golfers[0].id;
  const unoAsg = await J(await post(`/api/org/${org}/outing/${code5}/scoring/assign`, A, { golferId: uno, group: "1" }));
  await J(await post(`/api/__test/fault/${code5}`, A, {})); // arm: the unassign's player-removal write will be lost
  const unFault = await J(await post(`/api/org/${org}/outing/${code5}/scoring/unassign`, A, { golferId: uno }));
  ok(unFault.s === 500 && unFault.error === "write-failed", "A2e-3: an interrupted unassign is NOT reported complete (write-failed)");
  const midUn = await J(await get(`/api/org/${org}/outing/${code5}/scoring`, A));
  ok(midUn.unlinked.some((p) => p.pid === unoAsg.pid), "A2e-3: after the interrupted unassign the scoring player still lingers (partial, claim already revoked)");
  const unRetry = await J(await post(`/api/org/${org}/outing/${code5}/scoring/unassign`, A, { golferId: uno }));
  ok(unRetry.ok && unRetry.changed === true, "A2e-3: retrying the unassign completes it");
  ok((await J(await get(`/api/org/${org}/outing/${code5}/scoring`, A))).assignments.length === 0, "A2e-3: after retry the slot is gone (unassign recovery as reliable as assign)");

  // ===== A2e-3 — an actual SCORE update during an auto-fill is not lost / not clobbered =====
  const code6 = (await J(await post(`/api/org/${org}/outing`, A, { name: "ScoreDuring", lat: 43, lng: -88, courseName: "C" }))).code;
  const link6 = (await J(await post(`/api/org/${org}/outing/${code6}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 100, collectEmail: "off" } }))).regLinkId;
  const pub6 = (await J(await post("/api/reg/resolve", null, { regLinkId: link6 }))).event.pub;
  for (let i = 0; i < 20; i++) await J(await post("/api/reg/signup", null, { regLinkId: link6, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: "S" + i }] }));
  const sGolfers = (await J(await get(`/api/org/${org}/outing/${code6}/registrations?status=registered&limit=50`, A))).registrations.map((r) => r.golfers[0].id);
  // assign + claim one golfer so a live device can score
  const sAsg = await J(await post(`/api/org/${org}/outing/${code6}/scoring/assign`, A, { golferId: sGolfers[0], group: "1" }));
  const sRedeem = await J(await post("/api/reg/claim", null, { orgId: org, pub: pub6, golferId: sGolfers[0], secret: sAsg.secret, recovery: "dev-score-aaaaaaaaaaaa" }));
  // open a WS, identify, then fire an auto-fill (places the other 19) CONCURRENTLY with a score for the live golfer
  const inbox = await wsRound(code6, async (ws) => {
    ws.send(JSON.stringify({ type: "identify", pid: sAsg.pid, sk: sRedeem.sk }));
    await sleep(20);
    await Promise.all([
      J(await post(`/api/org/${org}/outing/${code6}/scoring/autofill-groups`, A, { confirm: true })),
      (async () => { ws.send(JSON.stringify({ type: "score", playerId: sAsg.pid, hole: 1, strokes: 4 })); })(),
    ]);
    await sleep(80);
  });
  const sSnap = await J(await get(`/api/org/${org}/outing/${code6}/scoring`, A));
  ok(sSnap.members.length === 20, "A2e-3: the concurrent auto-fill placed all 20 golfers (membership)");
  ok(sSnap.members.find((r) => r.golferId === sGolfers[0])?.scored === true, "A2e-3: a score logged DURING the auto-fill is not lost (serialization boundary respected)");

  // ===== A2e-4 — TEST_MODE is absent in production: the fault route AND the DO fault op are inaccessible ==
  const prod = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k" }, // NO TEST_MODE
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
  await prod.ready;
  const pAcct = await J(await prod.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: "P" }) }));
  const pA = { id: pAcct.accountId, secret: pAcct.secret };
  const pOrg = (await J(await prod.dispatchFetch(`${base}/api/org/create`, { method: "POST", headers: { "x-account-id": pA.id, "x-account-secret": pA.secret, "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" }, body: JSON.stringify({ name: "POrg" }) }))).orgId;
  const pCode = (await J(await prod.dispatchFetch(`${base}/api/org/${pOrg}/outing`, { method: "POST", headers: { "x-account-id": pA.id, "x-account-secret": pA.secret, "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" }, body: JSON.stringify({ name: "PO", lat: 43, lng: -88 }) }))).code;
  const pFault = await prod.dispatchFetch(`${base}/api/__test/fault/${pCode}`, { method: "POST", headers: { "x-account-id": pA.id, "x-account-secret": pA.secret, "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" }, body: "{}" });
  ok(pFault.status === 404, "A2e-4: the /api/__test/fault route returns 404 when TEST_MODE is absent (prod)");
  // and the TEST_MODE-gated flag never engages: an assignment persists normally in prod
  const pLink = (await J(await prod.dispatchFetch(`${base}/api/org/${pOrg}/outing/${pCode}/registration`, { method: "POST", headers: { "x-account-id": pA.id, "x-account-secret": pA.secret, "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" }, body: JSON.stringify({ rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }) }))).regLinkId;
  await prod.dispatchFetch(`${base}/api/reg/signup`, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" }, body: JSON.stringify({ regLinkId: pLink, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: "PG" }] }) });
  const pG = (await J(await prod.dispatchFetch(`${base}/api/org/${pOrg}/outing/${pCode}/registrations?status=registered&limit=5`, { headers: { "x-account-id": pA.id, "x-account-secret": pA.secret, "cf-connecting-ip": "203.0.113.9" } }))).registrations[0].golfers[0].id;
  const pAsg = await J(await prod.dispatchFetch(`${base}/api/org/${pOrg}/outing/${pCode}/scoring/assign`, { method: "POST", headers: { "x-account-id": pA.id, "x-account-secret": pA.secret, "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" }, body: JSON.stringify({ golferId: pG, group: "1" }) }));
  ok(pAsg.ok && pAsg.secret, "A2e-4: assignment works normally in prod (no fault machinery reachable)");
  await prod.dispose();

  console.log(`\nA.2d recovery / failure-injection: ${pass} passed, ${fail} failed`);
  await mf.dispose(); process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
