// Stage A.2h — corrections from independent review: oversized/whole-group capacity on auto-formation,
// formation history (staff removal is never undone), issue-passes scope + revalidation + partial reporting,
// and legacy assign/autofill membership/credential consistency.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2h_corrections_test.mjs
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
const sx = async (owner, org, code, op, b) => J(await post(`/api/org/${org}/outing/${code}/scoring/${op}`, owner, b));

async function run() {
  console.log("Stage A.2h corrections");
  const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name: "Owner" }) }));
  const owner = { id: d.accountId, secret: d.secret };
  await mf.setOptions(mkOpts(owner.id));
  await J(await post("/api/org/test-club", owner, { ownerAccountId: owner.id }, { "x-admin-key": "ADMINKEY" }));
  const org = "gss-test-club";

  // ---- 1) an oversized registration (members > playing group size) is NOT auto-formed; staff resolve it ----
  {
    const code = await setup(owner, org, { teamSize: 6 });                 // registration allows 6
    await (await sx(owner, org, code, "set-group-size", { size: 4 }));    // playing groups of 4
    await J(await addGroup(owner, org, code, "Big Squad", ["B1", "B2", "B3", "B4", "B5"])); // 5 > 4
    const sc = await scoring(owner, org, code);
    ok(sc.members.length === 0, "1: a 5-person registration is NOT auto-formed into a playing group of 4");
    ok(sc.pool.filter((p) => p.name.startsWith("B")).length === 5, "1: its golfers wait in the pool for explicit staff placement (no split, no overfill)");
  }

  // ---- 2) formation history: removing every member of an auto-formed group does NOT re-form it ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "Eagles", ["E1", "E2", "E3", "E4"]));
    let sc = await scoring(owner, org, code);
    ok(sc.members.length === 4, "2: the group auto-forms once");
    for (const m of sc.members) await (await sx(owner, org, code, "remove-member", { golferId: m.golferId }));
    sc = await scoring(owner, org, code);          // read triggers reconcile again
    ok(sc.members.length === 0, "2: after staff remove all members, the group is NOT auto-formed again (removal respected)");
    ok(sc.pool.filter((p) => p.name.startsWith("E")).length === 4, "2: the removed golfers stay in the pool");
  }

  // ---- 3) issue-passes requires exactly one explicit, valid scope ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "Hawks", ["H1", "H2", "H3", "H4"]));
    const sc = await scoring(owner, org, code);
    ok((await sx(owner, org, code, "issue-passes", { code })).error === "bad-scope", "3: issue-passes with NO scope is rejected");
    ok((await sx(owner, org, code, "issue-passes", { all: true, group: "1", code })).error === "bad-scope", "3: issue-passes with ambiguous scope is rejected");
    ok((await sx(owner, org, code, "issue-passes", { golferId: "glf_nonexistent", code })).error === "not-a-member", "3: issue-passes for a non-member is rejected");
    const good = await sx(owner, org, code, "issue-passes", { all: true, code });
    ok(good.ok && good.issued === 4, "3: a valid all-scope issues every member's pass");
  }

  // ---- 4) issue-passes reports partial failures (a concurrently cancelled registration can't get a pass) ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "Twos", ["T1", "T2"]));
    let sc = await scoring(owner, org, code);
    // cancel the registration (both golfers) but they remain members until staff reconcile the roster
    const reg = (await J(await get(`/api/org/${org}/outing/${code}/registrations?status=registered&limit=10`, owner))).registrations[0];
    await J(await post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "cancel", regId: reg.id }));
    const iss = await sx(owner, org, code, "issue-passes", { all: true, code });
    ok(iss.ok && iss.issued === 0 && iss.failed === 2, "4: issuing passes to cancelled registrants reports 0 issued / 2 failed (accurate partial reporting)");
    ok(Array.isArray(iss.failures) && iss.failures.length === 2, "4: failures are enumerated");
  }

  // ---- 5) legacy assign stays consistent with the membership model (gid present; not double-formed) ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "Legacy", ["L1", "L2", "L3", "L4"]));
    let sc = await scoring(owner, org, code);
    const l1 = sc.members.find((m) => m.name === "L1").golferId;
    // legacy assign (issues a claim) of an already-auto-formed member to a different group: no duplicate
    await (await sx(owner, org, code, "assign", { golferId: l1, group: "3", code }));
    sc = await scoring(owner, org, code);
    ok(sc.members.filter((m) => m.name === "L1").length === 1, "5: legacy assign of a member does not create a duplicate");
    ok(sc.members.find((m) => m.name === "L1").group === "3", "5: legacy assign moved the member");
    ok(sc.members.every((m) => m.golferId), "5: every member carries a golferId (gid) — model consistent across paths");
  }

  // ---- 6) merge and split groups via membership moves (place), credentials untouched ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "A", ["A1", "A2"]));
    await J(await addGroup(owner, org, code, "B", ["B1", "B2"]));
    let sc = await scoring(owner, org, code);
    const grpOf = (n) => sc.members.find((m) => m.name === n).group;
    const gA = grpOf("A1");
    // MERGE: move B1 and B2 into group A (total 4, within cap)
    for (const nm of ["B1", "B2"]) await (await sx(owner, org, code, "place", { golferId: sc.members.find((m) => m.name === nm).golferId, group: gA }));
    sc = await scoring(owner, org, code);
    ok(sc.members.filter((m) => m.group === gA).length === 4, "6: MERGE — two groups combined into one via member moves");
    // SPLIT: move A2 and B2 out to a new group
    for (const nm of ["A2", "B2"]) await (await sx(owner, org, code, "place", { golferId: sc.members.find((m) => m.name === nm).golferId, group: "9" }));
    sc = await scoring(owner, org, code);
    ok(sc.members.filter((m) => m.group === "9").length === 2 && sc.members.filter((m) => m.group === gA).length === 2, "6: SPLIT — a group divided into two via member moves");
  }

  // ---- 7) Auto-fill is MEMBERSHIP ONLY: no credentials issued, existing passes preserved, oversized skipped ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "Reg4", ["R1", "R2", "R3", "R4"]));
    // one golfer is explicitly assigned+passed BEFORE auto-fill (legacy assign issues a claim)
    let sc = await scoring(owner, org, code);
    const r1 = sc.members.find((m) => m.name === "R1").golferId;
    await (await sx(owner, org, code, "assign", { golferId: r1, group: "1", code }));
    const before = (await sx(owner, org, code, "claim-cards", { code })).cards.find((c) => c.name === "R1").secret;
    // add loose individuals, then Auto-fill
    for (const n of ["I1", "I2", "I3"]) await J(await post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "individual", golfers: [{ name: n }], opId: rnd(8) }));
    const af = await sx(owner, org, code, "autofill-groups", { size: 4, confirm: true, code });
    ok(af.ok && af.placed >= 3, "7: Auto-fill places the unassigned golfers (membership)");
    sc = await scoring(owner, org, code);
    // only R1 (explicitly passed) holds a credential; everyone Auto-fill placed has NONE
    ok(sc.members.filter((m) => m.pass.issued).length === 1, "7: Auto-fill issues NO credentials — only the explicitly-passed golfer has one");
    ok(sc.members.find((m) => m.name === "I1").pass.issued === false, "7: an Auto-filled individual has no pass (membership only)");
    // the pre-existing pass is preserved unchanged (same secret, not rotated)
    const after = (await sx(owner, org, code, "claim-cards", { code })).cards.find((c) => c.name === "R1").secret;
    ok(before && before === after, "7: Auto-fill preserves an existing valid credential (no rotation)");
  }

  // ---- 8) Auto-fill never overfills/splits a registered group larger than the playing size ----
  {
    const code = await setup(owner, org, { teamSize: 6 });
    await (await sx(owner, org, code, "set-group-size", { size: 3 }));
    await J(await addGroup(owner, org, code, "Fiver", ["F1", "F2", "F3", "F4", "F5"]));
    const af = await sx(owner, org, code, "autofill-groups", { size: 3, confirm: true, code });
    ok(af.ok && af.placed === 0 && af.skipped === 5 && af.capped === true, "8: Auto-fill skips an oversized registered group (no split, no overfill) and reports it");
    const sc = await scoring(owner, org, code);
    ok(sc.members.length === 0 && sc.pool.filter((p) => p.name.startsWith("F")).length === 5, "8: the oversized group waits in the pool for staff");
  }

  console.log(`\nA.2h corrections: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
