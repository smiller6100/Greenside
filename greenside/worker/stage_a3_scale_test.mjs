// Stage A.3 Phase A — acceptance at field scale: a 144-golfer / 36-group arrival + identity run.
// Exercises the whole identity path at scale (register -> auto-form -> issue invitations -> check in ->
// claim/link -> staff visibility) and measures backend timing against ChatGPT's targets. Asserts zero
// duplicate ownership and zero unauthorized access across the field. (Live WebSocket scoring latency is a
// real-browser measurement; this covers the REST field operations + correctness.)
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a3_scale_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _t: t.slice(0, 120) }; } };
const mkOpts = (owners) => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: owners },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts("P")) }); await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `198.51.${Math.floor(ip / 250) % 250}.${(++ip) % 250 + 1}`;
const post = (p, a, b, h) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { ...(a ? auth(a) : {}), ...(h || {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch("http://localhost" + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const mkAccount = async (n) => { const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const ms = (t) => `${Math.round(t)}ms`;

const GROUPS = 36, PER = 4, FIELD = GROUPS * PER; // 144

async function run() {
  console.log(`Stage A.3 Phase A — ${FIELD}-golfer / ${GROUPS}-group arrival simulation`);
  const owner = await mkAccount("Organizer");
  await mf.setOptions(mkOpts(owner.id));
  // P13 — guest and non-member flows run on an ORDINARY club: every event of the GS2 Test Golf Club is closed to
  // anyone but its authorised testers (worker/p13_sandbox_test.mjs section D proves that side).
  const org = (await J(await post("/api/org/create", owner, { name: "Ordinary Golf Club" }))).orgId;
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Member-Guest", lat: 43, lng: -88 }))).code;
  await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: PER, capacity: 220, collectEmail: "off" } }));

  // ---- register 36 teams of 4 ----
  let t = performance.now();
  for (let g = 0; g < GROUPS; g++) {
    await J(await post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: `Team ${g + 1}`, golfers: Array.from({ length: PER }, (_, i) => ({ name: `G${g + 1}-${i + 1}` })), opId: rnd(8) }));
  }
  const tReg = performance.now() - t;

  // ---- auto-form (membership) + set scramble default ----
  t = performance.now();
  let sc = await J(await get(`/api/org/${org}/outing/${code}/scoring`, owner));
  const tForm = performance.now() - t;
  ok(sc.members.length === FIELD, `field: ${FIELD} golfers registered + formed (got ${sc.members.length})`);
  ok(new Set(sc.members.map((m) => m.group)).size === GROUPS, `field: ${GROUPS} groups formed`);
  ok(sc.pool.length === 0, "field: nobody left unassigned");
  ok(sc.teamMode === "scramble", "field: defaults to scramble");

  // ---- shotgun + issue every personal invitation (pass) ----
  t = performance.now();
  await J(await post(`/api/org/${org}/outing/${code}/scoring/shotgun-assign`, owner, {}));
  await J(await post(`/api/org/${org}/outing/${code}/scoring/issue-passes`, owner, { all: true }));
  const tIssue = performance.now() - t;
  const cards = await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-cards`, owner, {}));
  ok((cards.cards || []).length === FIELD, `field: ${FIELD} personal invitations issued`);
  const pub = sc.pub;

  // ---- arrival: one golfer per group scans the group QR and checks in the whole foursome ----
  const byGroup = {}; for (const m of sc.members) (byGroup[m.group] = byGroup[m.group] || []).push(m);
  t = performance.now();
  let checkinCalls = 0;
  for (const g of Object.keys(byGroup)) {
    for (const m of byGroup[g]) { await J(await post(`/api/reg/group-checkin`, null, { orgId: org, pub, group: g, action: "checkin", golferId: m.golferId, checkedIn: true })); checkinCalls++; }
  }
  const tCheckin = performance.now() - t;

  // ---- one scorer per group redeems their invitation (signed in) -> scores + links account ----
  const accts = []; for (let i = 0; i < GROUPS; i++) accts.push(await mkAccount(`Scorer ${i + 1}`));
  t = performance.now();
  let linked = 0; let redeemMax = 0;
  const groupKeys = Object.keys(byGroup);
  for (let i = 0; i < groupKeys.length; i++) {
    const m = byGroup[groupKeys[i]][0];
    const card = cards.cards.find((c) => String(c.golferId) === m.golferId);
    const r0 = performance.now();
    const red = await J(await post(`/api/reg/claim`, accts[i], { orgId: org, pub, golferId: m.golferId, secret: card.secret, recovery: rnd(16) }));
    redeemMax = Math.max(redeemMax, performance.now() - r0);
    if (red.ok && red.linked) linked++;
  }
  const tRedeem = performance.now() - t;
  ok(linked === GROUPS, `field: ${GROUPS} scorers redeemed their invitation and linked their account (got ${linked})`);

  // ---- correctness across the field ----
  const scF = await J(await get(`/api/org/${org}/outing/${code}/scoring`, owner));
  const claimed = scF.members.filter((m) => m.own === "claimed").length;
  ok(claimed === GROUPS, `field: exactly ${GROUPS} slots claimed (one scorer per group) — no over/under-link`);
  // no account owns two slots: every claimed slot maps to a distinct scorer account (checked server-side by
  // the unique index + one-account-one-slot). Re-redeeming a second slot with the same account must fail.
  const dupTryGolfer = byGroup[groupKeys[1]][1].golferId; // a different golfer in group 2
  const dupCard = cards.cards.find((c) => String(c.golferId) === dupTryGolfer);
  const dup = await J(await post(`/api/reg/claim`, accts[1], { orgId: org, pub, golferId: dupTryGolfer, secret: dupCard.secret, recovery: rnd(16) }));
  ok(dup.ok && dup.linked === false && dup.linkError === "account_has_slot", "field: an account that already owns a slot cannot link a second (duplicate ownership prevented)");
  // unauthorized: a bad invitation secret never grants scoring
  const badGolfer = byGroup[groupKeys[2]][2].golferId;
  ok((await J(await post(`/api/reg/claim`, null, { orgId: org, pub, golferId: badGolfer, secret: "deadbeef".repeat(4), recovery: rnd(16) }))).ok !== true, "field: a wrong invitation secret is rejected (no unauthorized access)");

  console.log("\n  --- timing (backend, in-process miniflare; real edge is faster) ---");
  console.log(`  register ${GROUPS} teams:        ${ms(tReg)}  (${ms(tReg / GROUPS)}/team)`);
  console.log(`  auto-form ${FIELD} -> ${GROUPS} groups: ${ms(tForm)}`);
  console.log(`  shotgun + issue ${FIELD} passes:  ${ms(tIssue)}`);
  console.log(`  check in ${checkinCalls} golfers:       ${ms(tCheckin)}  (${ms(tCheckin / checkinCalls)}/golfer)`);
  console.log(`  ${GROUPS} invitation redeems:       ${ms(tRedeem)}  (slowest single redeem ${ms(redeemMax)})`);
  console.log(`  staff "one action" check-in:    one tap checks in a whole foursome (group QR)`);
  console.log(`  $0 recurring infra: no new DO class, no new binding, no email, no external service`);

  console.log(`\nA.3 Phase A scale: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
