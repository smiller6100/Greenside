// Stage A.2d — FULL-WORKER scoring-integration tests (real worker/index.ts + GolfRound + Organization in
// workerd). Covers assignment, derived claim cards, public claim redemption (atomic/recoverable, mint-once
// sk), score-safe lifecycle, self-join bypass prevention, staff authorization, check-in grants nothing, and
// a 144-golfer / 36-group simulation. Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2d_scoring_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "test-admin-key" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// open a scoring WebSocket to a round, drive a few messages, return collected inbound messages
async function wsRound(code, drive) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  await sleep(20);
  await drive(ws, inbox);
  await sleep(20);
  try { ws.close(); } catch { /* */ }
  return inbox;
}

async function run() {
  console.log("Stage A.2d — full-worker scoring-integration tests");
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

  // ===== assignment snapshot (view) =====
  const snap = await J(await get(`/api/org/${org}/outing/${code}/scoring`, V));
  ok(snap.ok && snap.assignments.length === 3, "assignment snapshot lists 3 assigned golfers (viewer)");
  ok(snap.assignments.every((r) => r.onRoster && !r.scored), "assigned players are on the scoring roster, none scored yet");

  // ===== public claim redemption (atomic + recoverable + mint-once) =====
  const badSecret = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: "wrong" }));
  ok(badSecret.s === 403 && badSecret.reason === "bad_secret", "wrong claim secret rejected");
  const crossSecret = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Ben, secret: asgAmy2.secret }));
  ok(crossSecret.s === 403, "Amy's secret cannot redeem Ben's slot");
  const redeem1 = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: asgAmy2.secret }));
  ok(redeem1.ok && redeem1.sk && redeem1.pid === asgAmy.pid && redeem1.group === "2", "Amy redeems → sk for her pid, group 2");
  const redeem2 = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: asgAmy2.secret }));
  ok(redeem2.ok && redeem2.sk === redeem1.sk, "re-redeem returns the SAME sk (mint-once / lost-response recovery)");
  const [rc1, rc2] = await Promise.all([
    J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Zoe, secret: asgZoe.secret })),
    J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Zoe, secret: asgZoe.secret })),
  ]);
  ok(rc1.ok && rc2.ok && rc1.sk === rc2.sk, "concurrent redemption yields a single sk (no second slot)");

  // ===== claim-cards re-derive current secrets for printing =====
  const cards = await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-cards`, M, {}));
  ok(cards.ok && cards.cards.length === 3 && cards.cards.every((c) => c.secret), "claim-cards returns a re-derivable secret per assigned golfer");
  const amyCard = cards.cards.find((c) => c.golferId === gById.Amy);
  const redeemCard = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: amyCard.secret }));
  ok(redeemCard.ok && redeemCard.sk === redeem1.sk, "a reprinted claim card redeems to the same sk");
  ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-cards`, P, {}))).s === 403, "proshop cannot print claim cards (secrets)");

  // ===== self-join bypass prevention (WS) =====
  // (a) a stranger self-joins with a brand-new id on an org outing → refused, no player added
  const before = (await J(await get(`/api/org/${org}/outing/${code}/scoring`, V))).assignments.length;
  const inboxA = await wsRound(code, async (ws) => { ws.send(JSON.stringify({ type: "addPlayer", id: "intruder", name: "Intruder", hcp: 0, group: "1" })); });
  ok(inboxA.some((m) => m.type === "joinRefused"), "org-outing self-join (new id) is refused");
  // (b) a stranger tries to claim an ASSIGNED pid by self-joining with it → refused, assigned sk unchanged
  const inboxB = await wsRound(code, async (ws) => { ws.send(JSON.stringify({ type: "addPlayer", id: asgBen.pid, name: "x", hcp: 0 })); });
  ok(inboxB.some((m) => m.type === "joinRefused"), "org-outing self-join onto an assigned pid is refused");
  const benStill = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Ben, secret: asgBen.secret }));
  ok(benStill.ok && benStill.pid === asgBen.pid, "Ben's assigned slot is intact after the bypass attempt");

  // ===== check-in grants NO scoring credential =====
  await J(await post(`/api/org/${org}/outing/${code}/registrations`, P, { action: "checkin", golferId: gById.Walt, checkedIn: true }));
  const walkState = await J(await get(`/api/org/${org}/outing/${code}/scoring`, V));
  ok(!walkState.assignments.some((r) => r.golferId === gById.Walt), "check-in alone does NOT assign a scoring slot");
  // Walt was never assigned → he has no claim → cannot redeem
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Walt, secret: "anything" }))).s === 403, "a checked-in but unassigned golfer has no scoring credential");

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
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: amyCard.secret }))).reason === "revoked", "a scored golfer's revoked claim can no longer redeem");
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
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gById.Amy, secret: amyCard.secret }))).s === 403, "cancellation revokes the scoring claim");
  const afterCancel = await J(await get(`/api/org/${org}/outing/${code}/scoring`, V));
  ok(afterCancel.unlinked.some((p) => p.pid === asgAmy.pid && p.scored) || afterCancel.assignments.some((r) => r.pid === asgAmy.pid && r.scored), "a cancelled golfer's recorded scores are NEVER silently deleted");

  // ===== revoked staff cannot act (live re-check at the GolfRound boundary) =====
  const M2 = await member(org, A, "manager");
  await J(await post(`/api/org/${org}/revoke`, A, { accountId: M2.id })); // revoke membership
  ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M2, { golferId: gById.Walt, group: "3" }))).s === 403, "a revoked manager cannot assign (live authorization)");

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
  const bigSnap = await J(await get(`/api/org/${org}/outing/${code2}/scoring`, M));
  ok(bigSnap.assignments.length === 144, "all 144 golfers are assigned scoring slots");
  const groups = new Set(bigSnap.assignments.map((r) => r.group));
  ok(groups.size === 36 && [...groups].every((g) => bigSnap.assignments.filter((r) => r.group === g).length === 4), "exactly 36 groups of 4");
  // bulk claim cards for all 144 — single call, each a distinct re-derivable secret
  const bigCards = await J(await post(`/api/org/${org}/outing/${code2}/scoring/claim-cards`, M, {}));
  ok(bigCards.ok && bigCards.cards.length === 144 && new Set(bigCards.cards.map((c) => c.secret)).size === 144, "144 distinct printable claim cards in one call");
  // spot-check: one golfer from the bulk set can redeem their card to a scoring credential
  const oneCard = bigCards.cards[70];
  const bigRedeem = await J(await post("/api/reg/claim", null, { orgId: org, pub: pub2, golferId: oneCard.golferId, secret: oneCard.secret }));
  ok(bigRedeem.ok && bigRedeem.sk && bigRedeem.pid === oneCard.pid, "a bulk-printed claim card redeems to the golfer's assigned slot");
  // no shared group QR: each card's secret is golfer-specific (another golfer's card can't redeem this slot)
  const otherCard = bigCards.cards[71];
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub: pub2, golferId: oneCard.golferId, secret: otherCard.secret }))).s === 403, "a different golfer's card cannot claim this slot (no shared-group impersonation)");

  console.log(`\nA.2d scoring integration: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
