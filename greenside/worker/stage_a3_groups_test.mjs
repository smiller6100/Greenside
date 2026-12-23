// Stage A.3 (Phase 1) — outing grouping foundations: per-outing handicap-collection toggle (default OFF
// for new outings), per-group starting holes (set/validate/clear + shotgun auto-assign), and that both
// surface in the /scoring snapshot. Membership/credential model is unchanged by these settings.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a3_groups_test.mjs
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

async function setup(owner, org, patch = {}) {
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "S", lat: 43, lng: -88 }))).code;
  await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 60, collectEmail: "off", ...patch } }));
  return code;
}
const addGroup = (owner, org, code, name, members) => post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: name, golfers: members.map((n) => ({ name: n })), opId: rnd(8) });
const scoring = async (owner, org, code) => J(await get(`/api/org/${org}/outing/${code}/scoring`, owner));
const sx = async (owner, org, code, op, b) => J(await post(`/api/org/${org}/outing/${code}/scoring/${op}`, owner, b));

async function run() {
  console.log("Stage A.3 Phase 1 — grouping foundations");
  const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name: "Owner" }) }));
  const owner = { id: d.accountId, secret: d.secret };
  await mf.setOptions(mkOpts(owner.id));
  await J(await post("/api/org/test-club", owner, { ownerAccountId: owner.id }, { "x-admin-key": "ADMINKEY" }));
  const org = "gss-test-club";

  // ---- 1) handicaps default OFF for a new outing; toggle flips it; /scoring reflects it ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "Aces", ["A1", "A2", "A3", "A4"]));
    let sc = await scoring(owner, org, code);
    ok(sc.collectHcp === false, "1: a new outing collects handicaps = OFF by default");
    const on = await sx(owner, org, code, "set-collect-hcp", { enabled: true });
    ok(on.ok && on.collectHcp === true, "1: set-collect-hcp enabled:true turns it on");
    sc = await scoring(owner, org, code);
    ok(sc.collectHcp === true, "1: /scoring now reports collectHcp true");
    const off = await sx(owner, org, code, "set-collect-hcp", { enabled: false });
    ok(off.ok && off.collectHcp === false, "1: set-collect-hcp enabled:false turns it back off");
    ok((await scoring(owner, org, code)).collectHcp === false, "1: /scoring reports collectHcp false again");
    // a non-boolean / missing enabled is treated as false (strict)
    ok((await sx(owner, org, code, "set-collect-hcp", {})).collectHcp === false, "1: missing enabled is treated as OFF (strict boolean)");
  }

  // ---- 2) set-group-start: canonicalizes hole + wave, validates range, clears on empty/invalid ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "Birdies", ["B1", "B2", "B3", "B4"]));
    await scoring(owner, org, code); // trigger auto-form so group "1" exists
    ok((await sx(owner, org, code, "set-group-start", { group: "1", start: "10a" })).start === "10A", "2: '10a' canonicalizes to '10A'");
    ok((await scoring(owner, org, code)).groupStarts["1"] === "10A", "2: /scoring returns the stored start");
    ok((await sx(owner, org, code, "set-group-start", { group: "1", start: "1B" })).start === "1B", "2: '1B' is accepted as-is");
    ok((await sx(owner, org, code, "set-group-start", { group: "1", start: "19" })).start === "", "2: hole 19 is out of range -> cleared");
    ok((await scoring(owner, org, code)).groupStarts["1"] === undefined, "2: an invalid value clears the start");
    await sx(owner, org, code, "set-group-start", { group: "1", start: "7" });
    ok((await sx(owner, org, code, "set-group-start", { group: "1", start: "" })).start === "", "2: empty start clears");
    ok((await scoring(owner, org, code)).groupStarts["1"] === undefined, "2: cleared start is gone from /scoring");
    ok((await sx(owner, org, code, "set-group-start", { group: "999", start: "X" })).start === "", "2: a junk start on a group is cleared, not stored");
  }

  // ---- 3) shotgun-assign gives every occupied group a starting hole, in group order ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "G1", ["a", "b", "c", "d"]));
    await J(await addGroup(owner, org, code, "G2", ["e", "f", "g", "h"]));
    await J(await addGroup(owner, org, code, "G3", ["i", "j", "k", "l"]));
    const sc0 = await scoring(owner, org, code); // auto-forms 3 groups
    const groups = Array.from(new Set(sc0.members.map((m) => m.group))).sort();
    ok(groups.length === 3, "3: three groups auto-formed");
    const r = await sx(owner, org, code, "shotgun-assign", {});
    ok(r.ok && r.assigned === 3, "3: shotgun-assign reports 3 groups assigned");
    const sc = await scoring(owner, org, code);
    ok(sc.groupStarts["1"] === "1" && sc.groupStarts["2"] === "17" && sc.groupStarts["3"] === "18", `3: P11 owner rule — 3 groups compress from the back: holes 1/17/18, no wave letter (${JSON.stringify(sc.groupStarts)})`);
    // a manual edit survives until the next shotgun; shotgun overwrites it
    await sx(owner, org, code, "set-group-start", { group: "2", start: "14B" });
    ok((await scoring(owner, org, code)).groupStarts["2"] === "14B", "3: a manual start edit is stored");
    await sx(owner, org, code, "shotgun-assign", {});
    ok((await scoring(owner, org, code)).groupStarts["2"] === "17", "3: a fresh shotgun overwrites manual edits");
  }

  // ---- 4) the new settings never touch membership or credentials ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "Pars", ["P1", "P2", "P3", "P4"]));
    const before = await scoring(owner, org, code);
    await sx(owner, org, code, "set-collect-hcp", { enabled: true });
    await sx(owner, org, code, "shotgun-assign", {});
    await sx(owner, org, code, "set-group-start", { group: "1", start: "5" });
    const after = await scoring(owner, org, code);
    ok(after.members.length === before.members.length && before.members.length === 4, "4: member count is unchanged by the new settings");
    ok(after.members.every((m) => !m.pass.issued), "4: no scoring passes were issued as a side effect");
    ok(after.pool.length === 0, "4: the pool is unchanged");
  }

  // ---- 5) scoring format (teamMode): new outings default to scramble; staff switch; individual clears ----
  {
    const code = await setup(owner, org);
    await J(await addGroup(owner, org, code, "Scram", ["S1", "S2", "S3", "S4"]));
    let sc = await scoring(owner, org, code);
    ok(sc.teamMode === "scramble", "5: a new outing defaults to scramble scoring");
    ok((await sx(owner, org, code, "set-team-mode", { mode: "bestball" })).teamMode === "bestball", "5: staff can switch to best ball");
    ok((await scoring(owner, org, code)).teamMode === "bestball", "5: /scoring reflects best ball");
    const ind = await sx(owner, org, code, "set-team-mode", { mode: "individual" });
    ok(ind.ok && ind.teamMode === null, "5: individual clears the team mode");
    ok((await scoring(owner, org, code)).teamMode === null, "5: /scoring reports individual (null team mode)");
    ok((await sx(owner, org, code, "set-team-mode", { mode: "nonsense" })).error === "bad-mode", "5: an unknown format is rejected");
  }

  console.log(`A.3 Phase 1: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
