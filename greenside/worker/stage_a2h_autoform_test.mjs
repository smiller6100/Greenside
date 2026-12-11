// Stage A.2h — AUTOMATIC playing-group formation, decoupled from credentials. A confirmed GROUP
// registration becomes a named playing group with NO staff action and NO scoring credential issued.
// Individuals stay in the pool. Idempotent, staff-safe, waitlist-aware.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2h_autoform_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _t: t.slice(0, 160) }; } };
const mkOpts = (owners) => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: owners },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare(mkOpts("P")); await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b, h) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { ...(a ? auth(a) : {}), ...(h || {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch("http://localhost" + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };

async function setup(owner, org, patch = {}) {
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Scramble", lat: 43, lng: -88 }))).code;
  await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, collectEmail: "off", ...patch } }));
  return code;
}
const addGroup = (owner, org, code, name, members, extra) => post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: name, golfers: members.map((n) => ({ name: n })), opId: rnd(8), ...(extra || {}) });
const addIndiv = (owner, org, code, name) => post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "individual", golfers: [{ name }], opId: rnd(8) });
const scoring = async (owner, org, code) => J(await get(`/api/org/${org}/outing/${code}/scoring`, owner));
const byGroup = (members) => { const b = {}; for (const m of members) (b[m.group] = b[m.group] || []).push(m.name); return b; };

async function run() {
  console.log("Stage A.2h — automatic playing-group formation (no credentials)");
  const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name: "Owner" }) }));
  const owner = { id: d.accountId, secret: d.secret };
  await mf.setOptions(mkOpts(owner.id));
  await J(await post("/api/org/test-club", owner, { ownerAccountId: owner.id }, { "x-admin-key": "ADMINKEY" }));
  const org = "gss-test-club";

  // ---- 1) a group registers -> it auto-appears as a named playing group, NO staff action, NO credential ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "The Birdie Hunters", ["Alex", "Jordan", "Sam", "Casey"]));
    await J(await addIndiv(owner, org, code, "Lone Wolf"));
    const sc = await scoring(owner, org, code);
    const grp = byGroup(sc.members);
    const theGroup = Object.entries(grp).find(([, names]) => names.includes("Alex"));
    ok(theGroup && theGroup[1].length === 4, "1: the registered foursome auto-forms as one playing group (no staff action)");
    ok(sc.groupNames[theGroup[0]] === "The Birdie Hunters", "1: the registered group's name carries onto the playing group");
    ok(sc.members.every((m) => m.pass.issued === false), "1: NO scoring credential is issued by formation (membership only)");
    ok(sc.members.length === 4, "1: only the group's 4 are members; the individual is not auto-placed");
    ok(sc.pool.some((p) => p.name === "Lone Wolf") && !sc.pool.some((p) => p.name === "Alex"), "1: the individual sits in the unassigned pool, the group does not");
    // membership grants no scoring: no printable claim cards exist yet
    const cards = await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-cards`, owner, { code }));
    ok(cards.ok && (cards.cards || []).length === 0, "1: membership issues no claim cards — scoring access is separate");
  }

  // ---- 2) idempotent: reading again does not duplicate the group ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "Dupe Check", ["D1", "D2", "D3", "D4"]));
    await scoring(owner, org, code); await scoring(owner, org, code);
    const sc = await scoring(owner, org, code);
    ok(sc.members.length === 4 && new Set(sc.members.map((m) => m.pid)).size === 4, "2: repeated reads never duplicate members");
    ok(Object.keys(byGroup(sc.members)).length === 1, "2: still exactly one playing group");
  }

  // ---- 3) a 2-person group forms a 2-person playing group (partial group supported) ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "Twosome", ["T1", "T2"]));
    const sc = await scoring(owner, org, code);
    ok(sc.members.length === 2 && Object.keys(byGroup(sc.members)).length === 1, "3: a 2-person group forms a 2-person playing group");
  }

  // ---- 4) staff-safe: if staff place one golfer of a group first, the group is NOT auto-reformed ----
  {
    const code = await setup(owner, org);
    const r = await J(await addGroup(owner, org, code, "Mixed Hands", ["M1", "M2", "M3", "M4"]));
    const gid = (await J(await get(`/api/org/${org}/outing/${code}/registrations?status=registered&limit=10`, owner))).registrations[0].golfers[0].id;
    await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, owner, { golferId: gid, group: "7", code }));
    const sc = await scoring(owner, org, code);
    const groups = Object.keys(byGroup(sc.members.filter((m) => m.group)));
    ok(sc.members.length === 1 && groups.length === 1, "4: a partially staff-placed group is NOT auto-reformed (no overwrite, no duplicate)");
    ok(sc.pool.filter((p) => ["M2", "M3", "M4"].includes(p.name)).length === 3, "4: the group's other golfers remain in the pool for staff to decide");
  }

  // ---- 5) waitlist-aware: a waitlisted group does not occupy a playing group until promoted ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "In Group", ["A1", "A2", "A3", "A4"]));
    await J(await addGroup(owner, org, code, "Wait Group", ["B1", "B2", "B3", "B4"], { forceWaitlist: true })); // waitlisted
    let sc = await scoring(owner, org, code);
    ok(sc.members.length === 4 && !sc.members.some((m) => m.name === "B1"), "5: a waitlisted group does NOT auto-form a playing group");
    const wlReg = (await J(await get(`/api/org/${org}/outing/${code}/registrations?status=waitlisted&limit=10`, owner))).registrations[0];
    await J(await post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "promote", regId: wlReg.id, override: true }));
    sc = await scoring(owner, org, code);
    ok(sc.members.some((m) => m.name === "B1") && sc.members.filter((m) => ["B1", "B2", "B3", "B4"].includes(m.name)).length === 4, "5: once promoted, the group auto-forms its playing group");
  }

  console.log(`\nA.2h auto-form: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
