// Stage A.3 (Phase 2) — PUBLIC group check-in. A golfer scans the group's QR, the group's foursome is
// listed, and tapping a name checks that golfer in (self-serve; one person can check in several). Verifies
// the public route is pub-resolved + membership-scoped, flips only the check-in flag (no scoring access),
// rejects non-members / bad locators / empty groups, and that staff see the result.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a3_checkin_test.mjs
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
const post = (p, a, b) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch("http://localhost" + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };

async function setup(owner, org, patch = {}) {
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "S", lat: 43, lng: -88 }))).code;
  await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 60, collectEmail: "off", ...patch } }));
  return code;
}
const addGroup = (owner, org, code, name, members) => post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: name, golfers: members.map((n) => ({ name: n })), opId: rnd(8) });
const scoring = async (owner, org, code) => J(await get(`/api/org/${org}/outing/${code}/scoring`, owner));
const regs = async (owner, org, code) => J(await get(`/api/org/${org}/outing/${code}/registrations?status=registered&limit=100`, owner));
const gci = (orgId, pub, body) => post(`/api/reg/group-checkin`, null, { orgId, pub, ...body });

async function run() {
  console.log("Stage A.3 Phase 2 — public group check-in");
  const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name: "Owner" }) }));
  const owner = { id: d.accountId, secret: d.secret };
  await mf.setOptions(mkOpts(owner.id));
  // P13 — guest and non-member flows run on an ORDINARY club: every event of the GS2 Test Golf Club is closed to
  // anyone but its authorised testers (worker/p13_sandbox_test.mjs section D proves that side).
  const org = (await J(await post("/api/org/create", owner, { name: "Ordinary Golf Club" }))).orgId;

  const code = await setup(owner, org);
  await J(await addGroup(owner, org, code, "Eagles", ["Ann", "Bo", "Cy", "Di"]));
  const sc = await scoring(owner, org, code);          // auto-forms group "1" + returns pub
  const pub = sc.pub;
  ok(!!pub, "setup: staff scoring returns the public locator (pub)");
  ok(sc.members.length === 4 && sc.members.every((m) => m.group === "1"), "setup: 4 golfers auto-formed into group 1");

  // ---- 1) public VIEW lists the group's foursome, none checked in, no secrets ----
  {
    const v = await J(await gci(org, pub, { group: "1" }));
    ok(v.ok && v.golfers.length === 4, "1: public view lists all four group members");
    ok(v.golfers.every((g) => g.checkedIn === false), "1: nobody is checked in yet");
    ok(v.groupLabel === "Eagles" && v.groupNum === "1", "1: the group's name + number are shown");
    ok(v.golfers.every((g) => g.golferId && g.name) && JSON.stringify(v).indexOf("secret") === -1, "1: names + ids only — no secrets in the payload");
  }

  // ---- 2) tapping a name checks that golfer in; staff see it; one device can check in several ----
  let ann;
  {
    const v = await J(await gci(org, pub, { group: "1" }));
    ann = v.golfers[0]; const bo = v.golfers[1];
    const r1 = await J(await gci(org, pub, { group: "1", action: "checkin", golferId: ann.golferId, checkedIn: true }));
    ok(r1.ok && r1.golfers.find((g) => g.golferId === ann.golferId).checkedIn === true, "2: tapping a name checks that golfer in");
    // same device checks in a second member
    const r2 = await J(await gci(org, pub, { group: "1", action: "checkin", golferId: bo.golferId, checkedIn: true }));
    ok(r2.ok && r2.golfers.filter((g) => g.checkedIn).length === 2, "2: one person can check in several (2 now in)");
    // staff registrations reflect it
    const rr = await regs(owner, org, code);
    const checked = rr.registrations.flatMap((x) => x.golfers).filter((g) => g.checkin === "checkedin").length;
    ok(checked === 2, "2: staff roster shows the two check-ins");
  }

  // ---- 3) check-in can be undone (tap again) ----
  {
    const r = await J(await gci(org, pub, { group: "1", action: "checkin", golferId: ann.golferId, checkedIn: false }));
    ok(r.ok && r.golfers.find((g) => g.golferId === ann.golferId).checkedIn === false, "3: tapping a checked-in name undoes it");
  }

  // ---- 4) a golfer who is NOT in that group can't be checked in through its QR ----
  {
    // make a second group and grab one of its members
    await J(await addGroup(owner, org, code, "Hawks", ["Ed", "Fi", "Gu", "Ha"]));
    const sc2 = await scoring(owner, org, code);
    const other = sc2.members.find((m) => m.group === "2");
    ok(!!other, "4: a second group formed");
    const r = await J(await gci(org, pub, { group: "1", action: "checkin", golferId: other.golferId, checkedIn: true }));
    ok(r.s === 404 && r.error === "not-in-group", "4: a non-member of the scanned group is rejected");
  }

  // ---- 5) bad locator / empty group / bad group number ----
  {
    ok((await J(await gci(org, "deadbeefdeadbeef", { group: "1" }))).s === 404, "5: an unknown pub is not found");
    ok((await J(await gci(org, pub, { group: "99" }))).error === "empty-group", "5: a group with no members is empty-group");
    ok((await J(await gci(org, pub, { group: "x" }))).error === "bad-group", "5: a non-numeric group is rejected");
  }

  // ---- 6) check-in never grants a PASS: the member still has no issued pass after checking in ----
  {
    const v = await J(await gci(org, pub, { group: "1", action: "checkin", golferId: ann.golferId, checkedIn: true }));
    ok(v.ok, "6: re-check-in ok");
    const sc3 = await scoring(owner, org, code);
    const m = sc3.members.find((x) => x.golferId === ann.golferId);
    ok(m && !m.pass.issued, "6: a checked-in golfer still has NO issued scoring pass");
  }

  // ---- 7) Contract E: check-in grants NO scoring. The legacy "enter" bypass is removed. ----
  {
    const v = await J(await gci(org, pub, { group: "1" }));
    const g0 = v.golfers[0];
    const e = await J(await gci(org, pub, { group: "1", action: "enter", golferId: g0.golferId }));
    ok(e.s === 403 && e.error === "scoring-requires-claim", "7: check-in 'enter' is refused (scoring requires a secure claim)");
    ok(!e.sk && !e.code && !e.enter && !e.pid, "7: no sk, no code, no pid, no enter flag leaks from check-in");
    // check-in itself still records presence (older clients fail safe: presence, never a credential)
    const c = await J(await gci(org, pub, { group: "1", action: "checkin", golferId: g0.golferId, checkedIn: true }));
    ok(c.ok && c.golfers.find((x) => x.golferId === g0.golferId).checkedIn === true, "7: check-in still records presence");
  }

  console.log(`A.3 Phase 2: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
