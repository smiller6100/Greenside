// Stage A.3 Phase A — account <-> slot ownership (the claim data model + candidate selection + staff
// claim/reopen). Ownership is separate from the scoring credential: claiming a slot never issues a pass.
// One account owns at most one slot per outing. Staff reversal returns a slot to open and invalidates any
// credential without deleting scores.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a3_identity_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _t: t.slice(0, 160) }; } };
const mkOpts = (owners) => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: owners },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts("P")) }); await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b, h) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { ...(a ? auth(a) : {}), ...(h || {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch("http://localhost" + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const mkAccount = async (name) => { const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name }) })); return { id: d.accountId, secret: d.secret }; };
const scoring = async (a, org, code) => J(await get(`/api/org/${org}/outing/${code}/scoring`, a));
const claim = (a, orgId, pub, body) => post(`/api/reg/link`, a, { orgId, pub, ...body });
const sx = (a, org, code, op, b) => post(`/api/org/${org}/outing/${code}/scoring/${op}`, a, b);

async function run() {
  console.log("Stage A.3 Phase A — account <-> slot ownership");
  const owner = await mkAccount("Owner");
  await mf.setOptions(mkOpts(owner.id));
  // P13 — guest and non-member flows run on an ORDINARY club: every event of the GS2 Test Golf Club is closed to
  // anyone but its authorised testers (worker/p13_sandbox_test.mjs section D proves that side).
  const org = (await J(await post("/api/org/create", owner, { name: "Ordinary Golf Club" }))).orgId;
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "S", lat: 43, lng: -88 }))).code;
  await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 60, collectEmail: "off" } }));
  await J(await post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: "Aces", golfers: ["Ann", "Bo", "Cy", "Di"].map((n) => ({ name: n })), opId: rnd(8) }));
  const sc0 = await scoring(owner, org, code);
  const pub = sc0.pub; const g0 = sc0.members[0].golferId, g1 = sc0.members[1].golferId;
  ok(!!pub && !!g0 && !!g1, "setup: pub + two golfer slots");
  ok(sc0.members.every((m) => m.own === "open"), "setup: every slot starts Open");

  const G1 = await mkAccount("Golfer One");
  const G2 = await mkAccount("Golfer Two");

  // ---- 1) a signed-in account selects a candidate slot -> Pending (no ownership, no credential) ----
  {
    const r = await J(await claim(G1, org, pub, { golferId: g0, action: "select" }));
    ok(r.ok && r.state === "pending", "1: account candidate-select -> pending");
    const sc = await scoring(owner, org, code);
    ok(sc.members.find((m) => m.golferId === g0).own === "pending", "1: /scoring shows the slot pending (staff visibility)");
    ok(!sc.members.find((m) => m.golferId === g0).pass.issued, "1: candidate selection issues NO scoring pass");
    ok(JSON.stringify(sc).indexOf(G1.id) === -1, "1: the raw accountId is never exposed in /scoring");
  }

  // ---- 2) one account, one slot: selecting a second slot is refused ----
  {
    const r = await J(await claim(G1, org, pub, { golferId: g1, action: "select" }));
    ok(r.error === "account_has_slot", "2: the same account cannot select a second slot");
  }

  // ---- 3) staff-assisted claim finalizes ownership (proof = staff) ----
  {
    const r = await J(await sx(owner, org, code, "claim-slot", { golferId: g0, accountId: G1.id }));
    ok(r.ok, "3: staff-assisted claim-slot succeeds");
    const sc = await scoring(owner, org, code);
    ok(sc.members.find((m) => m.golferId === g0).own === "claimed", "3: slot is now Claimed");
    ok(!sc.members.find((m) => m.golferId === g0).pass.issued, "3: ownership still grants NO scoring credential");
  }

  // ---- 4) a different account cannot select an already-claimed slot ----
  {
    const r = await J(await claim(G2, org, pub, { golferId: g0, action: "select" }));
    ok(r.error === "slot_taken", "4: a claimed slot is not selectable by another account");
  }

  // ---- 5) staff reversal returns the slot to Open (and invalidates any credential; scores preserved) ----
  {
    const r = await J(await sx(owner, org, code, "reopen-slot", { golferId: g0 }));
    ok(r.ok, "5: staff reopen-slot succeeds");
    const sc = await scoring(owner, org, code);
    ok(sc.members.find((m) => m.golferId === g0).own === "open", "5: slot is Open again");
    // and now a different account CAN select it
    ok((await J(await claim(G2, org, pub, { golferId: g0, action: "select" }))).ok, "5: after reopen, another account may select it");
  }

  // ---- 6) candidate selection requires sign-in ----
  {
    ok((await J(await claim(null, org, pub, { golferId: g1, action: "select" }))).s === 401, "6: claim without an account is 401 sign-in-required");
  }

  // ---- 7) confirm-invite cannot succeed from the claim route yet (no verified invitation) ----
  {
    const r = await J(await claim(G1, org, pub, { golferId: g1, action: "confirm-invite" }));
    ok(!r.ok, "7: confirm-invite is refused until a verified personal invitation is wired");
  }

  // ---- 8) Contract C: redeeming a personal invitation (pass) while signed in links the account ----
  {
    await J(await sx(owner, org, code, "issue-passes", { all: true }));
    const cards = await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-cards`, owner, {}));
    const card = (cards.cards || []).find((c) => String(c.golferId) === g1);
    ok(!!card && !!card.secret, "8: staff issued a personal invitation (pass) for the open slot");
    const G3 = await mkAccount("Golfer Three");
    const red = await J(await post(`/api/reg/claim`, G3, { orgId: org, pub, golferId: g1, secret: card.secret, recovery: rnd(16) }));
    ok(red.ok && !!red.code, "8: signed-in golfer redeems the invitation and gets scoring access");
    ok(red.linked === true, "8: redeeming the invitation linked the account to the slot");
    const sc = await scoring(owner, org, code);
    const m = sc.members.find((x) => x.golferId === g1);
    ok(m.own === "claimed", "8: the slot is now Claimed (ownership)...");
    ok(m.pass.issued, "8: ...and independently has a scoring credential");
  }

  // ---- 9) an anonymous invitation redeem scores + creates a recoverable GUEST record ----
  let guestTok;
  {
    await J(await sx(owner, org, code, "reopen-slot", { golferId: g0 }));
    await J(await sx(owner, org, code, "issue-passes", { all: true }));
    const cards = await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-cards`, owner, {}));
    const card = (cards.cards || []).find((c) => String(c.golferId) === g0);
    guestTok = rnd(16);
    const red = await J(await post(`/api/reg/claim`, null, { orgId: org, pub, golferId: g0, secret: card.secret, recovery: guestTok }));
    ok(red.ok && red.linked === undefined && red.guest === true, "9: anonymous redeem scores and creates a guest record");
    ok((await scoring(owner, org, code)).members.find((x) => x.golferId === g0).own === "guest", "9: staff see the slot as Guest");
  }

  // ---- 10) guest attaches an account: requires guest-ownership proof + an authenticated account ----
  {
    const G4 = await mkAccount("Golfer Four");
    ok((await J(await post(`/api/reg/link`, G4, { orgId: org, pub, golferId: g0, action: "attach", guestToken: "wrongtokenwrongtoken" }))).error === "guest-proof-failed", "10: attach with a wrong token is refused");
    const at = await J(await post(`/api/reg/link`, G4, { orgId: org, pub, golferId: g0, action: "attach", guestToken: guestTok }));
    ok(at.ok && at.state === "claimed", "10: attach with the real guest token claims the slot for the account");
    ok((await scoring(owner, org, code)).members.find((x) => x.golferId === g0).own === "claimed", "10: slot is now Claimed by the attached account");
  }

  // ---- 11) account-aware group check-in view: own slot "mine", others claimed "taken", no id leak ----
  {
    const Gv = await mkAccount("Viewer");
    const g2 = sc0.members[2].golferId, g3 = sc0.members[3].golferId;
    await J(await sx(owner, org, code, "claim-slot", { golferId: g2, accountId: Gv.id }));
    const v = await J(await post(`/api/reg/group-checkin`, Gv, { orgId: org, pub, group: "1" }));
    const row = (id) => v.golfers.find((x) => x.golferId === id);
    ok(row(g2).mine === true && row(g2).taken === true, "11: the viewer's own slot shows mine + taken");
    ok(row(g0).taken === true && row(g0).mine === false, "11: another account's claimed slot shows taken, not mine");
    ok(row(g3).taken === false && row(g3).mine === false, "11: an open slot shows neither taken nor mine");
    ok(JSON.stringify(v).indexOf(Gv.id) === -1, "11: no account id leaks in the public check-in view");
  }

  console.log(`A.3 Phase A identity: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
