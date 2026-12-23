// Stage A.2g — TEAM-AWARE auto-fill: a golfer who signs up as part of a group plays in that group, loose
// individuals pack densely into the gaps, and a registered group larger than the group size stays together
// (flagged oversized rather than split). Idempotent on re-run.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2g_grouping_test.mjs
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

// Group every assignment by its playing group → { groupNum: [names...] }.
const groupsOf = (assignments) => { const by = {}; for (const a of assignments) (by[a.group] = by[a.group] || []).push(a.name); return by; };

async function setupOuting(owner, org, { size = 4 } = {}) {
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Grouping", lat: 43, lng: -88 }))).code;
  await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: size, capacity: 200, collectEmail: "off" } }));
  await J(await post(`/api/org/${org}/outing/${code}/scoring/set-group-size`, owner, { size }));
  return code;
}
const addTeam = (owner, org, code, name, members) => post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: name, golfers: members.map((n) => ({ name: n })), opId: rnd(8) });
const addIndiv = (owner, org, code, name) => post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "individual", golfers: [{ name }], opId: rnd(8) });
const autofill = async (owner, org, code, size) => J(await post(`/api/org/${org}/outing/${code}/scoring/autofill-groups`, owner, { size, confirm: true, code }));
const scoring = async (owner, org, code) => J(await get(`/api/org/${org}/outing/${code}/scoring`, owner));

async function run() {
  console.log("Stage A.2g — team-aware auto-fill grouping");
  const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name: "Owner" }) }));
  const owner = { id: d.accountId, secret: d.secret };
  await mf.setOptions(mkOpts(owner.id));
  await J(await post("/api/org/test-club", owner, { ownerAccountId: owner.id }, { "x-admin-key": "ADMINKEY" }));
  const org = "gss-test-club";

  // ---- 1) a registered group of 4 + two individuals: the group stays together ----
  {
    const code = await setupOuting(owner, org);
    await J(await addTeam(owner, org, code, "Smith Four", ["S1", "S2", "S3", "S4"]));
    await J(await addIndiv(owner, org, code, "Ind A"));
    await J(await addIndiv(owner, org, code, "Ind B"));
    const af = await autofill(owner, org, code, 4);
    ok(af.ok && af.placed === 6, "1: all 6 golfers placed");
    const by = groupsOf((await scoring(owner, org, code)).members);
    const smithGroup = Object.values(by).find((names) => names.includes("S1"));
    ok(smithGroup && smithGroup.length === 4 && ["S1", "S2", "S3", "S4"].every((n) => smithGroup.includes(n)), "1: the registered foursome is together in one group");
    const indGroup = Object.values(by).find((names) => names.includes("Ind A"));
    ok(indGroup && indGroup.includes("Ind B") && !indGroup.includes("S1"), "1: the two individuals share their own group, not the foursome's");
    ok(Object.keys(by).length === 2, "1: exactly two playing groups");
  }

  // ---- 2) interleaved teams + individuals pack densely (no half-empty groups) ----
  {
    const code = await setupOuting(owner, org);
    await J(await addIndiv(owner, org, code, "I1"));
    await J(await addTeam(owner, org, code, "A", ["A1", "A2", "A3", "A4"]));
    await J(await addIndiv(owner, org, code, "I2"));
    await J(await addTeam(owner, org, code, "B", ["B1", "B2", "B3", "B4"]));
    for (let i = 3; i <= 6; i++) await J(await addIndiv(owner, org, code, `I${i}`)); // 6 individuals total + 2 teams
    const af = await autofill(owner, org, code, 4);
    ok(af.ok && af.placed === 14, "2: all 14 golfers placed (2 teams + 6 individuals)");
    const by = groupsOf((await scoring(owner, org, code)).members);
    const teamA = Object.values(by).find((n) => n.includes("A1"));
    const teamB = Object.values(by).find((n) => n.includes("B1"));
    ok(teamA && teamA.length === 4 && teamB && teamB.length === 4, "2: both registered teams stay intact (4 each)");
    ok(!teamA.some((n) => n.startsWith("I")) && !teamB.some((n) => n.startsWith("I")), "2: no individual is mixed into a registered team");
    // 2 team groups (4,4) + 6 individuals -> two more groups (4,2): dense, so 4 groups total, none half-empty beyond the last
    ok(Object.keys(by).length === 4, "2: individuals gap-fill into the fewest groups (4 total, not scattered)");
    ok(af.groups === 4, "2: reported group count matches");
  }

  // ---- 3) a registered group larger than the PLAYING group size stays together (oversized, not split) ----
  // Registration allows a foursome (teamSize 4), but the playing-group size is later set to 3. The
  // registered four must still play together rather than be split across two playing groups.
  {
    // A.2h — Auto-fill never silently splits or overfills a registered group. A registration larger than
    // the playing-group size is NOT auto-placed; it waits in the pool for explicit staff resolution.
    const code = await setupOuting(owner, org, { size: 4 });               // registration allows a 4-person group
    await J(await post(`/api/org/${org}/outing/${code}/scoring/set-group-size`, owner, { size: 3 })); // playing size 3
    await J(await addTeam(owner, org, code, "BigFour", ["G1", "G2", "G3", "G4"]));
    const af = await autofill(owner, org, code, 3);
    ok(af.ok && af.placed === 0 && af.skipped === 4 && af.capped === true, "3: an oversized registered group is NOT auto-placed or split (left for staff, reported as skipped)");
    const sc = await scoring(owner, org, code);
    ok(sc.members.length === 0 && sc.pool.filter((p) => p.name.startsWith("G")).length === 4, "3: its golfers wait in the pool for explicit staff placement");
  }

  // ---- 3b) a registered group's NAME carries into its playing group; staff can rename/clear ----
  {
    const code = await setupOuting(owner, org, { size: 4 });
    await J(await addTeam(owner, org, code, "The Sandbaggers", ["N1", "N2", "N3", "N4"]));
    await J(await addIndiv(owner, org, code, "Solo"));
    await autofill(owner, org, code, 4);
    let sc = await scoring(owner, org, code);
    const named = Object.entries(sc.groupNames || {}).find(([, v]) => v === "The Sandbaggers");
    ok(named, "3b: the registered group's name carries into its playing group");
    const indivGroupNum = Object.keys(groupsOf(sc.members)).find((g) => g !== named[0]);
    ok(!(sc.groupNames || {})[indivGroupNum], "3b: the individual-filled group has no auto name (stays 'Group N')");
    // rename the individual group
    const rn = await J(await post(`/api/org/${org}/outing/${code}/scoring/set-group-name`, owner, { group: indivGroupNum, name: "Singles" }));
    ok(rn.ok, "3b: staff can name a group");
    sc = await scoring(owner, org, code);
    ok(sc.groupNames[indivGroupNum] === "Singles", "3b: the new name is persisted and returned");
    // clearing the name removes it
    await J(await post(`/api/org/${org}/outing/${code}/scoring/set-group-name`, owner, { group: named[0], name: "" }));
    sc = await scoring(owner, org, code);
    ok(!sc.groupNames[named[0]], "3b: clearing a name removes it (falls back to 'Group N')");
    // a non-manager cannot rename
    const viewer = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name: "V" }) }));
    const nm = await J(await post(`/api/org/${org}/outing/${code}/scoring/set-group-name`, { id: viewer.accountId, secret: viewer.secret }, { group: indivGroupNum, name: "Hack" }));
    ok(nm.s === 403 || nm.ok === false, "3b: a non-member/non-manager cannot rename a group");
  }

  // ---- 4) idempotent: a second auto-fill places nobody new and doesn't duplicate ----
  {
    const code = await setupOuting(owner, org);
    await J(await addTeam(owner, org, code, "T", ["x1", "x2", "x3", "x4"]));
    await J(await addIndiv(owner, org, code, "y1"));
    const first = await autofill(owner, org, code, 4);
    const second = await autofill(owner, org, code, 4);
    ok(first.placed === 5 && second.placed === 0, "4: re-running auto-fill places nobody new (idempotent)");
    const by = groupsOf((await scoring(owner, org, code)).members);
    const total = Object.values(by).reduce((s, n) => s + n.length, 0);
    ok(total === 5, "4: no duplicate scoring slots after a repeat run");
  }

  console.log(`\nA.2g grouping: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
