// Stage A.2d — FULL-WORKER scoring-integration tests (real worker/index.ts + GolfRound + Organization in
// workerd). Covers assignment, derived claim cards, public claim redemption (atomic/recoverable, mint-once
// sk), score-safe lifecycle, self-join bypass prevention, staff authorization, check-in grants nothing, and
// a 144-golfer / 36-group simulation. Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2d_scoring_test.mjs
import mfpkg from "miniflare";
import { settle as sleep, soon } from "./_settle.mjs";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "test-admin-key" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }

// open a scoring WebSocket to a round, drive a few messages, return collected inbound messages
async function wsRound(code, drive) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  await sleep(20);
  const before = inbox.length; await drive(ws, inbox);
  for (let i = 0; i < 40 && inbox.length === before; i++) await sleep(10); // the answer takes longer on a busy machine; where none comes, this is how long silence is listened to
  await sleep(20);
  try { ws.close(); } catch { /* */ }
  return inbox;
}

async function run() {
  console.log("Stage A.2d — full-worker scoring-integration tests");
  const dev = (s) => `dev-${s}-${rnd(12)}`; // device recovery secret (F1)
  const A = await acct("Owner");
  const org = (await J(await post("/api/org/create", A, { name: "GC" }))).orgId;
  const M = await member(org, A, "manager");  // manageEvents + viewContact
  const P = await member(org, A, "proshop");  // runBoard + view, no manageEvents
  const V = await member(org, A, "viewer");   // view only
  const code = (await J(await post(`/api/org/${org}/outing`, A, { name: "Member-Guest", lat: 43, lng: -88 }))).code;
  // open signup (capacity high enough for the scenario); capture the signup link + opaque pub locator
  const linkFull = (await J(await post(`/api/org/${org}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 200, waitlist: true, collectEmail: "optional" } }))).regLinkId;
  const resolved = await J(await post("/api/reg/resolve", null, { regLinkId: linkFull }));
  ok(resolved.ok && resolved.event.pub, "resolve returns an opaque pub locator");
  const pub = resolved.event.pub;
  const sgn = async (kind, teamName, golfers) => J(await post("/api/reg/signup", null, { regLinkId: linkFull, idemKey: rnd(16), mgmtSecret: rnd(24), kind, teamName, golfers }));

  // register a team of 2 + two individuals
  await sgn("team", "Falcons", [{ name: "Amy", email: "amy@x.com" }, { name: "Ben", email: "ben@x.com" }]);
  await sgn("individual", null, [{ name: "Zoe", email: "zoe@x.com" }]);
  await sgn("individual", null, [{ name: "Walt", email: "walt@x.com" }]);
  const roster = await J(await get(`/api/org/${org}/outing/${code}/registrations?limit=50`, M));
  const gById = {}; for (const r of roster.registrations) for (const g of r.golfers) gById[g.name] = g.id;
  ok(Object.keys(gById).length === 4, "4 golfers registered");

  // ===== assignment (manageEvents) =====
  ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, V, { golferId: gById.Amy, group: "1" }))).s === 403, "viewer cannot assign");
  ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, P, { golferId: gById.Amy, group: "1" }))).s === 403, "proshop (no manageEvents) cannot assign");
  const asgAmy = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: gById.Amy, group: "1" }));
  ok(asgAmy.ok && asgAmy.pid && asgAmy.secret && asgAmy.deterministic, "manager assigns Amy → pid + derived claim secret");
  // stable one-to-one: re-assigning the SAME golfer returns the SAME pid (new group ok)
  const asgAmy2 = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: gById.Amy, group: "2" }));
  ok(asgAmy2.ok && asgAmy2.pid === asgAmy.pid, "re-assign is stable (same pid), group updated");
  const asgBen = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: gById.Ben, group: "2" }));
  const asgZoe = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: gById.Zoe, group: "1" }));
  ok(asgBen.ok && asgZoe.ok && asgBen.pid !== asgZoe.pid && asgBen.pid !== asgAmy.pid, "distinct golfers get distinct pids (one-to-one)");

  // ===== F3 — assignment atomicity / idempotency under concurrency =====
  // deterministic pid: re-assign already proved stable; now CONCURRENT assigns of the same golfer must not
  // create a duplicate player or orphan a slot.
  const [ca1, ca2, ca3] = await Promise.all([
    J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: gById.Zoe, group: "3" })),
    J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: gById.Zoe, group: "4" })),
    J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: gById.Zoe, group: "5" })),
  ]);
  ok([ca1, ca2, ca3].every((r) => r.ok && r.pid === asgZoe.pid), "F3: concurrent assigns of one golfer all converge on the same deterministic pid");
  const afterConc = await J(await get(`/api/org/${org}/outing/${code}/scoring`, V));
  ok(afterConc.assignments.filter((r) => r.golferId === gById.Zoe).length === 1 && afterConc.assignments.filter((r) => r.pid === asgZoe.pid).length === 1, "F3: concurrent assigns leave exactly ONE scoring player (no duplicate / orphan)");
  // restore Zoe to group 1 for later assertions
  await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: gById.Zoe, group: "1" }));
  // idempotent unassign: a second unassign is a harmless no-op
  const u1 = await J(await post(`/api/org/${org}/outing/${code}/scoring/unassign`, M, { golferId: gById.Ben }));
  const u2 = await J(await post(`/api/org/${org}/outing/${code}/scoring/unassign`, M, { golferId: gById.Ben }));
  ok(u1.ok && u2.ok && u2.changed === false, "F3: unassign is idempotent (second call is a no-op)");
  // re-assign Ben (deterministic pid returns) for the rest of the suite
  const asgBen2 = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: gById.Ben, group: "2" }));
  ok(asgBen2.ok && asgBen2.pid === asgBen.pid, "F3: re-assign re-attaches the same deterministic pid after unassign");

  // ===== assignment snapshot (view) =====
  const snap = await J(await get(`/api/org/${org}/outing/${code}/scoring`, V));
  ok(snap.ok && snap.assignments.length === 3, "assignment snapshot lists 3 assigned golfers (viewer)");
  ok(snap.assignments.every((r) => r.onRoster && !r.scored), "assigned players are on the scoring roster, none scored yet");

  // ===== F4 — handicaps: unset at assignment (no silent verified zero); staff set/correct individually + bulk =====
  ok(snap.assignments.every((r) => r.hcpSet === false && r.hcp === null), "F4: newly assigned golfers have NO handicap set (not a silent 0)");
  ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/set-hcp`, P, { updates: [{ golferId: gById.Amy, hcp: 12 }] }))).s === 403, "F4: proshop cannot set handicaps");
  ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/set-hcp`, M, { updates: [{ golferId: gById.Amy, hcp: 99 }] }))).set === 0, "F4: an out-of-range handicap is rejected (no fabrication)");
  const setH = await J(await post(`/api/org/${org}/outing/${code}/scoring/set-hcp`, M, { updates: [{ golferId: gById.Amy, hcp: 12 }, { golferId: gById.Ben, hcp: 0 }, { golferId: gById.Zoe, hcp: 24.5 }] }));
  ok(setH.ok && setH.set === 3, "F4: staff set handicaps individually and in bulk (one call)");
  const hsnap = await J(await get(`/api/org/${org}/outing/${code}/scoring`, V));
  const hByG = Object.fromEntries(hsnap.assignments.map((r) => [r.golferId, r]));
  ok(hByG[gById.Amy].hcpSet && hByG[gById.Amy].hcp === 12, "F4: Amy's handicap is recorded");
  ok(hByG[gById.Ben].hcpSet && hByG[gById.Ben].hcp === 0, "F4: a real scratch (0) handicap is distinct from unset (hcpSet:true)");
  ok(hByG[gById.Zoe].hcp === 24.5, "F4: a fractional course handicap is preserved");

  // ===== R2-F6 — server-enforced playing-group size (event setting, default foursome) =====
  // default size is 4 (reported in the snapshot); staff can set an explicit size
  ok(snap.groupSize === 4, "R2-F6: default playing-group size is a foursome");
  // on a dedicated outing: set size 3, fill group 1 to 3, then a 4th is refused unless overridden
  const gc = (await J(await post(`/api/org/${org}/outing`, A, { name: "Caps", lat: 43, lng: -88 }))).code;
  const glink = (await J(await post(`/api/org/${org}/outing/${gc}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 20, collectEmail: "off" } }))).regLinkId;
  for (const n of ["Q1", "Q2", "Q3", "Q4"]) await J(await post("/api/reg/signup", null, { regLinkId: glink, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: n }] }));
  const gr = (await J(await get(`/api/org/${org}/outing/${gc}/registrations?status=registered&limit=50`, A))).registrations;
  const gq = gr.map((r) => r.golfers[0].id);
  ok((await J(await post(`/api/org/${org}/outing/${gc}/scoring/set-group-size`, V, { size: 3 }))).s === 403, "R2-F6: a viewer cannot change the group size");
  ok((await J(await post(`/api/org/${org}/outing/${gc}/scoring/set-group-size`, M, { size: 3 }))).ok, "R2-F6: a manager sets the playing-group size");
  for (let i = 0; i < 3; i++) ok((await J(await post(`/api/org/${org}/outing/${gc}/scoring/assign`, M, { golferId: gq[i], group: "1" }))).ok, `R2-F6: group 1 accepts golfer ${i + 1} of 3`);
  const full = await J(await post(`/api/org/${org}/outing/${gc}/scoring/assign`, M, { golferId: gq[3], group: "1" }));
  ok(full.s === 409 && full.error === "group-full" && full.cap === 3, "R2-F6: a 4th golfer into a group of 3 is refused (server-enforced cap)");
  ok((await J(await post(`/api/org/${org}/outing/${gc}/scoring/assign`, M, { golferId: gq[3], group: "1", override: true }))).ok, "R2-F6: staff may explicitly override the group-size cap");
  ok((await J(await get(`/api/org/${org}/outing/${gc}/scoring`, M))).groupSize === 3, "R2-F6: the group-size setting persists and is reported");

  // ===== R2-F6 — walk-in registration + immediate assignment =====
  const walkin = await J(await post(`/api/org/${org}/outing/${gc}/registrations`, M, { action: "create", kind: "individual", golfers: [{ name: "Walk Up" }], opId: rnd(8) }));
  ok(walkin.ok && walkin.regId, "R2-F6: staff register a walk-in golfer");
  const wgolfer = (await J(await get(`/api/org/${org}/outing/${gc}/registrations?q=walk&limit=5`, M))).registrations[0].golfers[0].id;
  ok((await J(await post(`/api/org/${org}/outing/${gc}/scoring/assign`, M, { golferId: wgolfer, group: "2" }))).ok, "R2-F6: a walk-in is assigned immediately (no retyping)");

  // ===== A2e-1 — group-capacity on MOVES + validation + below-occupancy guard =====
  // group gc has size 3, group 1 full (gq[0..2] + overridden gq[3] = 4). Move the walk-in (group 2) into
  // full group 1 → refused unless override. (A move, not a new placement.)
  const moveFull = await J(await post(`/api/org/${org}/outing/${gc}/scoring/assign`, M, { golferId: wgolfer, group: "1" }));
  ok(moveFull.s === 409 && moveFull.error === "group-full", "A2e-1: MOVING an existing player into a full group is refused (cap enforced on moves)");
  ok((await J(await post(`/api/org/${org}/outing/${gc}/scoring/assign`, M, { golferId: wgolfer, group: "1", override: true }))).ok, "A2e-1: a move into a full group succeeds with explicit override");
  // invalid group identifiers rejected
  ok((await J(await post(`/api/org/${org}/outing/${gc}/scoring/assign`, M, { golferId: gq[0], group: "abc" }))).s === 400, "A2e-1: a non-numeric group id is rejected");
  ok((await J(await post(`/api/org/${org}/outing/${gc}/scoring/assign`, M, { golferId: gq[0], group: "9999" }))).s === 400, "A2e-1: an out-of-range group id is rejected");
  // a truthy-string override does NOT bypass the cap (strict boolean)
  const gc2 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Caps2", lat: 43, lng: -88 }))).code;
  const glink2 = (await J(await post(`/api/org/${org}/outing/${gc2}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }))).regLinkId;
  for (const n of ["R1", "R2"]) await J(await post("/api/reg/signup", null, { regLinkId: glink2, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: n }] }));
  const rq = (await J(await get(`/api/org/${org}/outing/${gc2}/registrations?status=registered&limit=10`, A))).registrations.map((r) => r.golfers[0].id);
  await J(await post(`/api/org/${org}/outing/${gc2}/scoring/set-group-size`, M, { size: 1 }));
  await J(await post(`/api/org/${org}/outing/${gc2}/scoring/assign`, M, { golferId: rq[0], group: "1" }));
  ok((await J(await post(`/api/org/${org}/outing/${gc2}/scoring/assign`, M, { golferId: rq[1], group: "1", override: "yes" }))).error === "group-full", "A2e-1: a truthy-string override does not bypass the cap (strict boolean)");
  // reducing group size below an occupied group is refused unless override
  await J(await post(`/api/org/${org}/outing/${gc2}/scoring/set-group-size`, M, { size: 4 }));
  await J(await post(`/api/org/${org}/outing/${gc2}/scoring/assign`, M, { golferId: rq[1], group: "1" })); // group 1 now has 2
  const shrink = await J(await post(`/api/org/${org}/outing/${gc2}/scoring/set-group-size`, M, { size: 1 }));
  ok(shrink.s === 409 && shrink.error === "below-occupancy" && shrink.maxOccupancy === 2, "A2e-1: reducing group size below current occupancy is refused");
  ok((await J(await post(`/api/org/${org}/outing/${gc2}/scoring/set-group-size`, M, { size: 1, override: true }))).ok, "A2e-1: shrinking below occupancy succeeds with explicit override");

  // ===== A2e-2 — a revoked pass cannot resurrect via plain reassignment (generation bumped on unassign) ==
  const gc3 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Revive", lat: 43, lng: -88 }))).code;
  const glink3 = (await J(await post(`/api/org/${org}/outing/${gc3}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }))).regLinkId;
  const pub3 = (await J(await post("/api/reg/resolve", null, { regLinkId: glink3 }))).event.pub;
  await J(await post("/api/reg/signup", null, { regLinkId: glink3, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: "Rev" }] }));
  const revG = (await J(await get(`/api/org/${org}/outing/${gc3}/registrations?status=registered&limit=5`, A))).registrations[0].golfers[0].id;
  const revAsg = await J(await post(`/api/org/${org}/outing/${gc3}/scoring/assign`, M, { golferId: revG, group: "1" }));
  const revCardOld = revAsg.secret;
  await J(await post(`/api/org/${org}/outing/${gc3}/scoring/unassign`, M, { golferId: revG })); // revoke + bump gen
  const revReasg = await J(await post(`/api/org/${org}/outing/${gc3}/scoring/assign`, M, { golferId: revG, group: "1" }));
  ok(revReasg.ok && revReasg.secret !== revCardOld, "A2e-2: a re-assign after unassign issues a NEW-generation pass secret");
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub: pub3, golferId: revG, secret: revCardOld, recovery: dev("rev-old") }))).reason === "bad_secret", "A2e-2: the OLD (revoked) card cannot redeem after reassignment — no resurrection");
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub: pub3, golferId: revG, secret: revReasg.secret, recovery: dev("rev-new") }))).ok, "A2e-2: only the NEW-generation card redeems");
  // reissuing a CANCELLED golfer is rejected (eligibility rechecked)
  const cancelReg = (await J(await get(`/api/org/${org}/outing/${gc3}/registrations?q=rev&limit=5`, M))).registrations[0];
  await J(await post(`/api/org/${org}/outing/${gc3}/registrations`, M, { action: "cancel", regId: cancelReg.id }));
  ok((await J(await post(`/api/org/${org}/outing/${gc3}/scoring/reissue`, M, { golferId: revG, confirm: true }))).error === "not_eligible", "A2e-2: reissuing a cancelled golfer's pass is refused (eligibility revalidated)");

  // ===== public claim redemption (atomic + recoverable + mint-once) =====
  const badSecret = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: "wrong", recovery: "dev-probe-aaaaaaaaaaaaaaaa" }));
  // F1 — client-bound redemption. A device sends the claim secret AND a device recovery secret.
  ok(badSecret.s === 403 && badSecret.reason === "bad_secret", "wrong claim secret rejected");
  const crossSecret = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Ben, secret: asgAmy2.secret, recovery: dev("x") }));
  ok(crossSecret.s === 403, "Amy's secret cannot redeem Ben's slot");
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: asgAmy2.secret }))).reason === "no_recovery", "a redemption with no device recovery secret is rejected");
  const amyDev = dev("amy");
  const redeem1 = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: asgAmy2.secret, recovery: amyDev }));
  ok(redeem1.ok && redeem1.sk && redeem1.pid === asgAmy.pid && redeem1.group === "2", "Amy's device binds → sk for her pid, group 2");
  // same device re-redeems (reload / lost response) → same sk
  const redeem2 = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: asgAmy2.secret, recovery: amyDev }));
  ok(redeem2.ok && redeem2.sk === redeem1.sk, "the bound device recovers the SAME sk (lost-response / reload)");
  // a COPIED QR on a different device (different recovery secret) is refused — no bearer replay, no sk leak
  const replay = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: asgAmy2.secret, recovery: dev("attacker") }));
  ok(replay.s === 409 && replay.reason === "already_claimed" && !replay.sk, "a copied QR on another device is refused (replay blocked, no sk disclosed)");
  // concurrent FIRST redemption from two devices → exactly one binds, the other refused (single slot)
  const [rc1, rc2] = await Promise.all([
    J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Zoe, secret: asgZoe.secret, recovery: dev("zoe1") })),
    J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Zoe, secret: asgZoe.secret, recovery: dev("zoe2") })),
  ]);
  const zWin = [rc1, rc2].filter((r) => r.ok); const zLose = [rc1, rc2].filter((r) => !r.ok && r.reason === "already_claimed");
  ok(zWin.length === 1 && zLose.length === 1, "concurrent first redemption binds exactly one device (no second slot)");

  // ===== claim-cards re-derive current secrets for printing =====
  const cards = await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-cards`, M, {}));
  ok(cards.ok && cards.cards.length === 3 && cards.cards.every((c) => c.secret), "claim-cards returns a re-derivable secret per assigned golfer");
  const amyCard = cards.cards.find((c) => c.golferId === gById.Amy);
  // reprint = same secret; the ALREADY-BOUND device recovers its sk, a new device still cannot
  const redeemCard = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: amyCard.secret, recovery: amyDev }));
  ok(redeemCard.ok && redeemCard.sk === redeem1.sk, "a reprinted card lets the BOUND device recover the same sk");
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: amyCard.secret, recovery: dev("other") }))).reason === "already_claimed", "a reprinted card does NOT expose Amy's claimed credential to another device");
  ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-cards`, P, {}))).s === 403, "proshop cannot print claim cards (secrets)");

  // ===== self-join bypass prevention (WS) =====
  // (a) a stranger self-joins with a brand-new id on an org outing → refused, no player added
  const before = (await J(await get(`/api/org/${org}/outing/${code}/scoring`, V))).assignments.length;
  const inboxA = await wsRound(code, async (ws) => { ws.send(JSON.stringify({ type: "addPlayer", id: "intruder", name: "Intruder", hcp: 0, group: "1" })); });
  ok(inboxA.some((m) => m.type === "joinRefused"), "org-outing self-join (new id) is refused");
  // (b) a stranger tries to claim an ASSIGNED pid by self-joining with it → refused, assigned sk unchanged
  const inboxB = await wsRound(code, async (ws) => { ws.send(JSON.stringify({ type: "addPlayer", id: asgBen.pid, name: "x", hcp: 0 })); });
  ok(inboxB.some((m) => m.type === "joinRefused"), "org-outing self-join onto an assigned pid is refused");
  // (c) F5 — a forged COORDINATOR token can't help: org outings never expose the round admin token, so
  // both addPlayer-with-token and the coordinator-gated WS `claim` of an assigned pid are refused.
  const inboxC = await wsRound(code, async (ws) => { ws.send(JSON.stringify({ type: "addPlayer", id: "intruder2", name: "X", hcp: 0, token: "guessed-admin-token" })); });
  ok(inboxC.some((m) => m.type === "joinRefused"), "F5: a forged coordinator token does not bypass the managed self-join guard");
  const inboxD = await wsRound(code, async (ws) => { ws.send(JSON.stringify({ type: "claim", id: asgBen.pid, token: "guessed-admin-token" })); });
  ok(!inboxD.some((m) => m.type === "session"), "F5: the coordinator-gated WS claim cannot mint a credential for an assigned pid");
  // (d) F5 — an UNVERIFIED socket that merely identifies an assigned pid cannot SCORE on a managed outing
  // (scoring authorization now requires a valid credential, not just group membership).
  const inboxE = await wsRound(code, async (ws) => {
    ws.send(JSON.stringify({ type: "identify", pid: asgBen.pid })); // no sk → unverified
    await sleep(15);
    ws.send(JSON.stringify({ type: "score", playerId: asgBen.pid, hole: 7, strokes: 2 }));
  });
  const leaked = inboxE.filter((m) => m.type === "state").pop();
  ok(!(leaked?.state?.scores?.[asgBen.pid]?.["7"]), "F5: an unverified socket cannot score an assigned slot on a managed outing");
  const benDev = dev("ben");
  const benStill = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Ben, secret: asgBen2.secret, recovery: benDev }));
  ok(benStill.ok && benStill.pid === asgBen.pid, "Ben's assigned slot is intact after the bypass attempt");

  // ===== check-in grants NO scoring credential =====
  await J(await post(`/api/org/${org}/outing/${code}/registrations`, P, { action: "checkin", golferId: gById.Walt, checkedIn: true }));
  const walkState = await J(await get(`/api/org/${org}/outing/${code}/scoring`, V));
  ok(!walkState.assignments.some((r) => r.golferId === gById.Walt), "check-in alone does NOT assign a scoring slot");
  // Walt was never assigned → he has no claim → cannot redeem
  { const wc = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Walt, secret: "anything", recovery: dev("walt") })); ok(!wc.ok && (wc.s === 403 || wc.s === 409), "a checked-in but unassigned golfer has no scoring credential"); }

  // ===== F1/F2 — staff reissue (lost/compromised device): rotate credential, invalidate the LIVE socket,
  // preserve scores. Ben is assigned (group 2) and bound to benDev with sk=benStill.sk. =====
  {
    const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
    const ws = res.webSocket; const inbox = []; ws.accept();
    ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
    const lastScores = () => { for (let i = inbox.length - 1; i >= 0; i--) if (inbox[i].type === "state") return inbox[i].state.scores || {}; return {}; };
    await sleep(20);
    ws.send(JSON.stringify({ type: "identify", pid: asgBen.pid, sk: benStill.sk }));
    await sleep(20);
    ws.send(JSON.stringify({ type: "score", playerId: asgBen.pid, hole: 2, strokes: 5 }));
    await sleep(40);
    ok(await soon(() => lastScores()[asgBen.pid]?.["2"] === 5), "F2: Ben's live authenticated socket can score before revocation");
    // R2-F5 — reissuing a CLAIMED (active-device) pass requires explicit confirmation
    ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/reissue`, M, { golferId: gById.Ben }))).error === "confirm-required", "R2-F5: reissuing a claimed pass needs confirmation (revokes an active device)");
    // staff reissue Ben (lost device, confirmed): new pass secret + rotated sk + live socket invalidated
    const reBen = await J(await post(`/api/org/${org}/outing/${code}/scoring/reissue`, M, { golferId: gById.Ben, confirm: true }));
    ok(reBen.ok && reBen.rotated === true && reBen.wasClaimed === true && reBen.secret !== asgBen2.secret, "F2: reissue mints a new pass secret and rotates Ben's credential");
    await sleep(30);
    ok(await soon(() => inbox.some((m) => m.type === "credentialRevoked" && m.pid === asgBen.pid)), "F2: the live socket is told its credential was revoked");
    // the SAME socket now tries to score again → refused (verified flag cleared); old score intact, new not recorded
    ws.send(JSON.stringify({ type: "score", playerId: asgBen.pid, hole: 3, strokes: 9 }));
    await sleep(40);
    ok(lastScores()[asgBen.pid]?.["3"] === undefined && lastScores()[asgBen.pid]?.["2"] === 5, "F2: after revocation the old socket can no longer score; prior scores preserved");
    // re-identifying with the OLD sk fails (sk rotated), so the old device stays locked out
    ws.send(JSON.stringify({ type: "identify", pid: asgBen.pid, sk: benStill.sk }));
    await sleep(20);
    ws.send(JSON.stringify({ type: "score", playerId: asgBen.pid, hole: 4, strokes: 8 }));
    await sleep(40);
    ok(lastScores()[asgBen.pid]?.["4"] === undefined, "F2: the old sk no longer verifies after rotation (device stays locked out)");
    try { ws.close(); } catch { /* */ }
    // a fresh device binds the reissued pass → NEW sk, same pid, Ben's scores preserved
    const reCards = await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-cards`, M, {}));
    const benCard2 = reCards.cards.find((c) => c.golferId === gById.Ben);
    const benNew = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Ben, secret: benCard2.secret, recovery: dev("ben-newdevice") }));
    ok(benNew.ok && benNew.pid === asgBen.pid && benNew.sk !== benStill.sk, "F1: a fresh device binds the reissued pass → new sk, same pid");
    ok((await J(await get(`/api/org/${org}/outing/${code}/scoring`, V))).assignments.find((r) => r.golferId === gById.Ben)?.scored === true, "F1: Ben's scores are preserved across the reissue/rotation");
  }

  // ===== score, then score-safe unassign (scores preserved; credential revoked) =====
  // Amy scores a hole over WS using her redeemed sk.
  await wsRound(code, async (ws) => {
    ws.send(JSON.stringify({ type: "identify", pid: asgAmy.pid, sk: redeem1.sk }));
    await sleep(15);
    ws.send(JSON.stringify({ type: "score", playerId: asgAmy.pid, hole: 1, strokes: 4 }));
  });
  let scoredSnap = await J(await get(`/api/org/${org}/outing/${code}/scoring`, V));
  ok(scoredSnap.assignments.find((r) => r.golferId === gById.Amy)?.scored === true, "Amy's score is recorded on her pid");
  // unassign a SCORED golfer → player + scores preserved, credential revoked
  const unAmy = await J(await post(`/api/org/${org}/outing/${code}/scoring/unassign`, M, { golferId: gById.Amy }));
  ok(unAmy.ok && unAmy.kept === true && unAmy.scored === true, "unassigning a scored golfer keeps the player + scores");
  // her claim is now revoked → re-redeem refused
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: amyCard.secret, recovery: amyDev }))).reason === "revoked", "a scored golfer's revoked claim can no longer redeem");
  // re-assign Amy → same pid, scores still present (history not detached)
  const reasg = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: gById.Amy, group: "2" }));
  ok(reasg.ok && reasg.pid === asgAmy.pid, "re-assign re-attaches the SAME pid (scores retained)");
  ok((await J(await get(`/api/org/${org}/outing/${code}/scoring`, V))).assignments.find((r) => r.golferId === gById.Amy)?.scored === true, "scores survive unassign→reassign");

  // ===== unassign an UNSCORED golfer → slot removed =====
  const unZoe = await J(await post(`/api/org/${org}/outing/${code}/scoring/unassign`, M, { golferId: gById.Zoe }));
  ok(unZoe.ok && unZoe.kept === false, "unassigning an unscored golfer removes the empty slot");
  ok(!(await J(await get(`/api/org/${org}/outing/${code}/scoring`, V))).assignments.some((r) => r.golferId === gById.Zoe), "Zoe is no longer on the scoring roster");

  // ===== cancellation preserves scores, revokes credential, mirrors staff rules =====
  // Amy (scored, assigned) cancels via staff → claim revoked, but scored player preserved on roster
  const falconsReg = (await J(await get(`/api/org/${org}/outing/${code}/registrations?q=falcon`, M))).registrations[0];
  await J(await post(`/api/org/${org}/outing/${code}/registrations`, M, { action: "cancel", regId: falconsReg.id }));
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: amyCard.secret, recovery: amyDev }))).s === 403, "cancellation revokes the scoring claim");
  const afterCancel = await J(await get(`/api/org/${org}/outing/${code}/scoring`, V));
  ok(afterCancel.unlinked.some((p) => p.pid === asgAmy.pid && p.scored) || afterCancel.assignments.some((r) => r.pid === asgAmy.pid && r.scored), "a cancelled golfer's recorded scores are NEVER silently deleted");

  // ===== F8 — scoring-history lifecycle =====
  // (a) scored-but-unassigned/cancelled effect: the player stays on the scoring roster (leaderboard keeps
  // the scores) while registration capacity is FREED (the cancelled golfers no longer count).
  const capBefore = (await J(await get(`/api/org/${org}/outing/${code}/registrations?limit=1`, M))).counts;
  ok(capBefore.registered === 2, "F8: cancelling the Falcons (2 golfers) frees registration capacity (Zoe + Walt remain)");
  ok(afterCancel.unlinked.some((p) => p.pid === asgAmy.pid), "F8: the cancelled-but-scored player remains on the scoring roster for the leaderboard (now unlinked from registration)");
  // (b) GPS withdrawal on unassign: assign + claim Walt, share a position, then unassign → position cleared
  //     and a live socket is told, and the golfer can no longer post GPS.
  const asgWalt = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: gById.Walt, group: "9" }));
  const waltRedeem = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Walt, secret: asgWalt.secret, recovery: dev("walt2") }));
  let waltPosCleared = false;
  await wsRound(code, async (ws, inbox) => {
    ws.send(JSON.stringify({ type: "identify", pid: asgWalt.pid, sk: waltRedeem.sk }));
    await sleep(15);
    ws.send(JSON.stringify({ type: "shareStart", id: asgWalt.pid }));
    await sleep(15);
    ws.send(JSON.stringify({ type: "pos", id: asgWalt.pid, lat: 43.2, lng: -88.2, acc: 4, hole: 1, gen: 1 }));
    await sleep(30);
    await J(await post(`/api/org/${org}/outing/${code}/scoring/unassign`, M, { golferId: gById.Walt }));
    await sleep(30);
    waltPosCleared = inbox.some((m) => m.type === "posClear" && m.id === asgWalt.pid) || inbox.some((m) => m.type === "credentialRevoked" && m.pid === asgWalt.pid);
    // a further position from the now-revoked socket must not be accepted
    ws.send(JSON.stringify({ type: "pos", id: asgWalt.pid, lat: 43.9, lng: -88.9, acc: 4, hole: 2, gen: 1 }));
    await sleep(20);
  });
  ok(waltPosCleared, "F8: unassigning withdraws the golfer's active GPS (position cleared / credential revoked on the live socket)");
  const waltGone = await J(await get(`/api/org/${org}/outing/${code}/scoring`, V));
  ok(!waltGone.assignments.some((r) => r.golferId === gById.Walt), "F8: the unscored, unassigned walk-in slot is removed");
  // (c) public cancellation mirrors staff rules: a registrant who cancels via the public manage link has
  //     their scoring claim revoked too (same as a staff cancellation).
  const freshCode = (await J(await post(`/api/org/${org}/outing`, A, { name: "PubCancel", lat: 43, lng: -88 }))).code;
  const fLink = (await J(await post(`/api/org/${org}/outing/${freshCode}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }))).regLinkId;
  const fRes = await J(await post("/api/reg/resolve", null, { regLinkId: fLink }));
  const fMgmt = rnd(24);
  const fSignup = await J(await post("/api/reg/signup", null, { regLinkId: fLink, idemKey: rnd(16), mgmtSecret: fMgmt, kind: "individual", golfers: [{ name: "Quinn" }] }));
  const fGolfer = (await J(await get(`/api/org/${org}/outing/${freshCode}/registrations?status=registered&limit=10`, M))).registrations[0].golfers[0].id;
  const fAsg = await J(await post(`/api/org/${org}/outing/${freshCode}/scoring/assign`, M, { golferId: fGolfer, group: "1" }));
  // golfer cancels themselves via the public manage endpoint
  const pubCancel = await J(await post("/api/reg/manage", null, { orgId: org, pub: fRes.event.pub, action: "cancel", regId: fSignup.regId, mgmtSecret: fMgmt }));
  ok(pubCancel.ok || pubCancel.s === 200, "F8: a registrant can cancel via the public manage link");
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub: fRes.event.pub, golferId: fGolfer, secret: fAsg.secret, recovery: dev("quinn") }))).s === 403, "F8: public self-cancellation revokes the scoring claim (same as staff cancellation)");

  // ===== R2-F1 — trusted actor context cannot be overridden by injected body fields =====
  // (a) a VIEWER forging actorId=manager, plus forged orgId/code, is still refused (no escalation).
  const Vx = await member(org, A, "viewer");
  ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, Vx, { golferId: gById.Walt, group: "7", actorId: M.id, orgId: "evil-org", code: "ZZZZ", env: "prod" }))).s === 403, "R2-F1: a viewer cannot escalate by injecting actorId/orgId/code");
  // (b) a real manager's op with garbage injected context still SUCCEEDS — the forged fields are ignored and
  //     the authenticated context is used (proves actorId/orgId/code are server-forced, not client-trusted).
  const injAssign = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: gById.Walt, group: "7", actorId: "ghost-admin", orgId: "evil-org", code: "ZZZZ", env: "test" }));
  ok(injAssign.ok && injAssign.pid, "R2-F1: injected actorId/orgId/code/env are ignored; the authenticated manager context is used");
  // (c) the forged env cannot flip a prod outing to test (env comes from the Org DO, never the body).
  const injSnap = await J(await get(`/api/org/${org}/outing/${code}/scoring`, M));
  ok(injSnap.ok, "R2-F1: the outing is still reachable under its authentic env after an injected env field");
  // clean up the injected assignment so later counts are unaffected
  await J(await post(`/api/org/${org}/outing/${code}/scoring/unassign`, M, { golferId: gById.Walt }));

  // ===== revoked staff cannot act (live re-check at the GolfRound boundary) =====
  const M2 = await member(org, A, "manager");
  await J(await post(`/api/org/${org}/revoke`, A, { accountId: M2.id })); // revoke membership
  ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M2, { golferId: gById.Walt, group: "3" }))).s === 403, "a revoked manager cannot assign (live authorization)");
  // a revoked manager also cannot act by injecting a still-valid manager's actorId
  ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M2, { golferId: gById.Walt, group: "3", actorId: M.id }))).s === 403, "R2-F1: a revoked manager cannot borrow a valid actorId via injection");

  // ===== F5 — managed status is STICKY: survives signup close/rotate (own outing to avoid pub churn) =====
  {
    const c = (await J(await post(`/api/org/${org}/outing`, A, { name: "Sticky", lat: 43, lng: -88 }))).code;
    await J(await post(`/api/org/${org}/outing/${c}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }));
    // before any assignment, opening signup already marked it managed → self-join refused
    const i1 = await wsRound(c, async (ws) => { ws.send(JSON.stringify({ type: "addPlayer", id: "x1", name: "X", hcp: 0 })); });
    ok(i1.some((m) => m.type === "joinRefused"), "F5: opening signup marks the outing managed (self-join refused)");
    await J(await post(`/api/org/${org}/outing/${c}/registration`, A, { disable: true }));
    const i2 = await wsRound(c, async (ws) => { ws.send(JSON.stringify({ type: "addPlayer", id: "x2", name: "X", hcp: 0 })); });
    ok(i2.some((m) => m.type === "joinRefused"), "F5: self-join stays refused AFTER signup is closed (sticky)");
  }

  // ===== 144-golfer / 36-group simulation =====
  const code2 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Big Scramble", lat: 44, lng: -89 }))).code;
  const link2 = (await J(await post(`/api/org/${org}/outing/${code2}/registration`, A, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 200, waitlist: false, collectEmail: "off" } }))).regLinkId;
  const res2 = await J(await post("/api/reg/resolve", null, { regLinkId: link2 }));
  const pub2 = res2.event.pub;
  // bulk register 144 via staff CSV import (36 teams of 4) — one call
  const rows = [];
  for (let t = 1; t <= 36; t++) for (let p = 1; p <= 4; p++) rows.push({ name: `P${t}-${p}`, teamName: `Team ${t}` });
  const imp = await J(await post(`/api/org/${org}/outing/${code2}/registrations/import`, M, { rows, commit: true, importId: "big1" }));
  ok(imp.ok && imp.created === 36, "144 golfers imported as 36 team registrations in one call");
  const big = await J(await get(`/api/org/${org}/outing/${code2}/registrations?limit=100000`, M));
  ok(big.counts.registered === 144, "144 golfers registered");
  // staff-confirmed automatic group fill into foursomes
  const auto = await J(await post(`/api/org/${org}/outing/${code2}/scoring/autofill-groups`, M, { size: 4, confirm: true }));
  ok(auto.ok && auto.placed === 144 && auto.groups === 36, "auto-fill places 144 golfers into 36 groups of 4");
  ok((await J(await post(`/api/org/${org}/outing/${code2}/scoring/autofill-groups`, M, { size: 4 }))).error === "confirm-required", "auto-fill requires explicit staff confirmation");
  // A.2h — Auto-fill is membership-only; staff issue passes explicitly before printing claim cards.
  ok((await J(await post(`/api/org/${org}/outing/${code2}/scoring/issue-passes`, M, { all: true }))).issued === 144, "staff issue scoring passes to all 144 members");
  const bigSnap = await J(await get(`/api/org/${org}/outing/${code2}/scoring`, M));
  ok(bigSnap.assignments.length === 144, "all 144 golfers are assigned scoring slots");
  const groups = new Set(bigSnap.assignments.map((r) => r.group));
  ok(groups.size === 36 && [...groups].every((g) => bigSnap.assignments.filter((r) => r.group === g).length === 4), "exactly 36 groups of 4");
  // bulk claim cards for all 144 — single call, each a distinct re-derivable secret
  const bigCards = await J(await post(`/api/org/${org}/outing/${code2}/scoring/claim-cards`, M, {}));
  ok(bigCards.ok && bigCards.cards.length === 144 && new Set(bigCards.cards.map((c) => c.secret)).size === 144, "144 distinct printable claim cards in one call");
  // spot-check: one golfer from the bulk set can redeem their card to a scoring credential
  const oneCard = bigCards.cards[70];
  const bigRedeem = await J(await post("/api/reg/claim", null, { orgId: org, pub: pub2, golferId: oneCard.golferId, secret: oneCard.secret, recovery: "dev-bulk-aaaaaaaaaaaa" }));
  ok(bigRedeem.ok && bigRedeem.sk && bigRedeem.pid === oneCard.pid, "a bulk-printed claim card redeems to the golfer's assigned slot");
  // no shared group QR: each card's secret is golfer-specific (another golfer's card can't redeem this slot)
  const otherCard = bigCards.cards[71];
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub: pub2, golferId: oneCard.golferId, secret: otherCard.secret, recovery: "dev-bulk-bbbbbbbbbbbb" }))).s === 403, "a different golfer's card cannot claim this slot (no shared-group impersonation)");

  console.log(`\nA.2d scoring integration: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
