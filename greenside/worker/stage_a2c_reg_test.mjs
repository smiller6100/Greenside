// Stage A.2c — FULL-WORKER staff registration management tests (real worker/index.ts in workerd).
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2c_reg_test.mjs
import mfpkg from "miniflare";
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

async function run() {
  console.log("Stage A.2c — full-worker staff registration management tests");
  const A = await acct("Owner");
  const org = (await J(await post("/api/org/create", A, { name: "GC" }))).orgId;
  const M = await member(org, A, "manager");   // manageEvents + viewContact
  const P = await member(org, A, "proshop");   // runBoard + view, NO viewContact
  const V = await member(org, A, "viewer");    // view only
  const code = (await J(await post(`/api/org/${org}/outing`, A, { name: "Scramble", lat: 43, lng: -88 }))).code;
  const link = (await J(await post(`/api/org/${org}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 4, waitlist: true, collectEmail: "optional" } }))).regLinkId;
  const sgn = async (kind, teamName, golfers) => J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind, teamName, golfers }));

  await sgn("team", "Falcons", [{ name: "Amy", email: "amy@x.com" }, { name: "Ben", email: "ben@x.com" }]);
  await sgn("individual", null, [{ name: "Zoe", email: "zoe@x.com" }]);
  await sgn("individual", null, [{ name: "Walt", email: "walt@x.com" }]); // 4/4 → full
  const wl = await sgn("individual", null, [{ name: "Wendy", email: "wendy@x.com" }]);
  ok(wl.status === "waitlisted", "signup beyond capacity is waitlisted");

  // ===== roster list + counts + search =====
  const list = await J(await get(`/api/org/${org}/outing/${code}/registrations`, M));
  ok(list.ok && list.total === 4 && list.counts.registered === 4 && list.counts.waitlisted === 1, "manager sees roster with golfer-based counts");
  ok((await J(await get(`/api/org/${org}/outing/${code}/registrations?q=falcon`, M))).total === 1, "search by team name");
  ok((await J(await get(`/api/org/${org}/outing/${code}/registrations?status=waitlisted`, M))).total === 1, "status filter");
  const page = await J(await get(`/api/org/${org}/outing/${code}/registrations?limit=2&offset=0`, M));
  ok(page.registrations.length === 2 && page.total === 4, "pagination (limit/offset) with total");

  // ===== PII gating by role =====
  const mgrView = await J(await get(`/api/org/${org}/outing/${code}/registrations?q=falcon`, M));
  ok(mgrView.canContact && mgrView.registrations[0].golfers[0].email === "amy@x.com", "manager (viewContact) sees contact PII");
  const proView = await J(await get(`/api/org/${org}/outing/${code}/registrations?q=falcon`, P));
  ok(!proView.canContact && proView.registrations[0].golfers[0].email === null, "proshop (no viewContact) does NOT see contact PII");
  const viewerView = await J(await get(`/api/org/${org}/outing/${code}/registrations?q=falcon`, V));
  ok(viewerView.ok && viewerView.registrations[0].golfers[0].email === null, "viewer sees the roster without PII");

  // ===== staff walk-in: never silently oversell =====
  const walkFull = await J(await post(`/api/org/${org}/outing/${code}/registrations`, M, { action: "create", kind: "individual", golfers: [{ name: "Walkin" }] }));
  ok(walkFull.ok && walkFull.status === "waitlisted", "a staff walk-in while full is waitlisted, never silently oversold");

  // ===== corrections =====
  const falcons = (await J(await get(`/api/org/${org}/outing/${code}/registrations?q=falcon`, M))).registrations[0];
  ok((await J(await post(`/api/org/${org}/outing/${code}/registrations`, M, { action: "updateGolfer", golferId: falcons.golfers[0].id, patch: { name: "Amy R." } }))).ok, "updateGolfer");
  ok((await J(await post(`/api/org/${org}/outing/${code}/registrations`, M, { action: "updateTeam", regId: falcons.id, teamName: "Falcons FC" }))).ok, "updateTeam");
  ok((await J(await post(`/api/org/${org}/outing/${code}/registrations`, M, { action: "addGolfer", regId: falcons.id, name: "Cara" }))).error === "capacity", "addGolfer over capacity refused");
  ok((await J(await post(`/api/org/${org}/outing/${code}/registrations`, M, { action: "updateTeam", regId: falcons.id, teamName: "Falcons United" }))).ok === true, "manager can correct while full");

  // ===== check-in: proshop (runBoard) yes, viewer no =====
  ok((await J(await post(`/api/org/${org}/outing/${code}/registrations`, P, { action: "checkin", golferId: falcons.golfers[0].id, checkedIn: true }))).ok, "proshop can check in (runBoard)");
  ok((await J(await post(`/api/org/${org}/outing/${code}/registrations`, V, { action: "checkin", golferId: falcons.golfers[1].id, checkedIn: true }))).s === 403, "viewer CANNOT check in");
  ok((await J(await get(`/api/org/${org}/outing/${code}/registrations`, M))).counts.checkedIn === 1, "checked-in count reflected");

  // ===== a viewer cannot mutate =====
  ok((await J(await post(`/api/org/${org}/outing/${code}/registrations`, V, { action: "cancel", regId: falcons.id }))).s === 403, "viewer cannot cancel");

  // ===== waitlist promotion + FIFO override =====
  // free a spot: cancel Zoe (registered), then promote. Two waitlisted exist (Wendy oldest, Walkin newer).
  const zoe = (await J(await get(`/api/org/${org}/outing/${code}/registrations?q=zoe`, M))).registrations[0];
  await post(`/api/org/${org}/outing/${code}/registrations`, M, { action: "cancel", regId: zoe.id });
  const walkin = (await J(await get(`/api/org/${org}/outing/${code}/registrations?q=walkin`, M))).registrations[0];
  ok((await J(await post(`/api/org/${org}/outing/${code}/registrations`, M, { action: "promote", regId: walkin.id }))).error === "fifo", "promoting a newer waitlisted entry before the oldest requires override");
  ok((await J(await post(`/api/org/${org}/outing/${code}/registrations`, M, { action: "promote", regId: walkin.id, override: true }))).ok, "explicit FIFO override promotes a later entry");

  // ===== CSV export: contact gating =====
  const expMgr = await post(`/api/org/${org}/outing/${code}/registrations/export`, M);
  const csvMgr = await expMgr.text();
  ok(expMgr.headers.get("content-type").includes("text/csv") && csvMgr.includes("amy@x.com"), "manager export includes contact columns");
  ok((await post(`/api/org/${org}/outing/${code}/registrations/export`, P)).status === 403, "proshop cannot export (manageEvents required)");

  // ===== CSV import: preview (validation + duplicate WARNINGS) then commit with team grouping (F5) =====
  // raise capacity so imports register; duplicate names are warnings, not blockers.
  await post(`/api/org/${org}/outing/${code}/registration`, M, { patch: { capacity: 30 } });
  const rows = [
    { name: "New Person", email: "np@x.com" },             // row 0 individual, valid
    { name: "Amy R.", email: "dup@x.com" },                // row 1 duplicate name (warning, not blocked)
    { name: "", email: "bad@x.com" },                      // row 2 invalid (no name)
    { name: "Taz One", teamName: "Import Team" },          // row 3 team member
    { name: "Taz Two", teamName: "Import Team" },          // row 4 same team → grouped
  ];
  const prev = await J(await post(`/api/org/${org}/outing/${code}/registrations/import`, M, { rows }));
  ok(prev.ok && prev.preview[1].duplicate && prev.preview[2].ok === false, "import preview flags a duplicate (warning) and an invalid row");
  ok(prev.preview[3].group === prev.preview[4].group && prev.preview[3].team === "Import Team", "F5: rows with the same team column group into one team");
  // commit: include the individual + the SAME-NAME duplicate (explicitly) + the invalid + the team group.
  const incl = [prev.preview[0].group, prev.preview[1].group, prev.preview[2].group, prev.preview[3].group];
  const commit = await J(await post(`/api/org/${org}/outing/${code}/registrations/import`, M, { rows, commit: true, importId: "imp-1", includeGroups: incl }));
  const done = (r) => r.status === "registered" || r.status === "waitlisted";
  ok(commit.ok && commit.created === 3 && commit.failed === 1 && commit.results.some((r) => r.status === "failed" && r.reason), "F5: commit creates included groups (incl. same-name), reports failed rows WITH reasons");
  ok(done(commit.results.find((r) => r.team === "Import Team")), "F5: the team group is created as a single team registration");
  // retry-safe: re-commit with the SAME importId → idempotent (created rows come back as replays)
  const recommit = await J(await post(`/api/org/${org}/outing/${code}/registrations/import`, M, { rows, commit: true, importId: "imp-1", includeGroups: incl }));
  ok(recommit.ok && recommit.results.filter(done).every((r) => r.replay), "F5: re-committing the same importId is retry-safe (idempotent, no duplicates)");

  // ===== contact purge keeps history =====
  ok((await J(await post(`/api/org/${org}/outing/${code}/registrations`, M, { action: "purgeContact" }))).ok, "manager can purge contact data");
  ok((await J(await get(`/api/org/${org}/outing/${code}/registrations?q=amy`, M))).registrations[0].golfers[0].email === null, "contact purge removed email; names remain");

  // ===== safe deletion =====
  const delTarget = (await J(await get(`/api/org/${org}/outing/${code}/registrations?q=walt`, M))).registrations[0];
  ok((await J(await post(`/api/org/${org}/outing/${code}/registrations`, M, { action: "delete", regId: delTarget.id }))).ok, "manager can delete a registration");
  ok((await J(await get(`/api/org/${org}/outing/${code}/registrations?q=walt`, M))).total === 0, "deleted registration is gone");

  // ===== sandbox reset integration (test org) purges registration data =====
  const PO = await acct("TestOwner");
  const torgNs = await mf.getDurableObjectNamespace("ORG");
  await torgNs.get(torgNs.idFromName("torg2")).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: "torg2", name: "Sandbox", ownerAccountId: PO.id, env: "test", plan: "free" }) });
  const tcode = (await J(await post(`/api/org/torg2/outing`, PO, { name: "T", lat: 43, lng: -88 }))).code;
  const tlink = (await J(await post(`/api/org/torg2/outing/${tcode}/registration`, PO, { rotate: true, patch: { mode: "individual" } }))).regLinkId;
  await J(await post("/api/reg/signup", null, { regLinkId: tlink, idemKey: rnd(16), mgmtSecret: rnd(24), golfers: [{ name: "Temp" }] }));
  ok((await J(await get(`/api/org/torg2/outing/${tcode}/registrations`, PO))).total === 1, "sandbox outing has a registration before reset");
  ok((await J(await post(`/api/org/torg2/reset`, PO))).ok, "sandbox reset succeeds");
  // the outing is removed from the index; the GolfRound reg data is purged (signup link cleared too)
  ok((await J(await post("/api/reg/resolve", null, { regLinkId: tlink }))).s === 404, "after reset, the old sandbox signup link no longer resolves (reg data purged)");
  // a prod org cannot be reset
  ok((await J(await post(`/api/org/${org}/reset`, A))).error === "reset-only-on-test-org", "a production org cannot be reset");

  // ===== F1: GolfRound INDEPENDENTLY denies a non-member/revoked actor at the mutation boundary =====
  const golfNs = await mf.getDurableObjectNamespace("GOLF_ROUND");
  const grCall = (op, body) => golfNs.get(golfNs.idFromName(code)).fetch("https://do/reg/" + op, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  ok((await (await grCall("staff-mutate", { orgId: org, code, actorId: "not-a-member-id", action: "cancel", regId: "x" })).json()).error === "not-a-member", "F1: GolfRound denies a non-member actor even with a valid orgId (live role re-check)");
  ok((await (await grCall("staff-mutate", { orgId: org, code, actorId: V.id, action: "cancel", regId: "x" })).json()).error === "forbidden", "F1: GolfRound denies a viewer actor for a manageEvents mutation (live permission re-check)");
  ok((await (await grCall("staff-mutate", { orgId: org, code, action: "cancel", regId: "x" })).json()).error === "no-actor", "F1: GolfRound denies a staff mutation with no actor");
  // revocation during an operation: revoke a manager, then their mutation is denied by GolfRound's live check
  const M2 = await member(org, A, "manager");
  ok((await (await grCall("staff-mutate", { orgId: org, code, actorId: M2.id, action: "purgeContact" })).json()).ok, "F1: an active manager can mutate via GolfRound");
  await post(`/api/org/${org}/revoke`, A, { accountId: M2.id });
  ok((await (await grCall("staff-mutate", { orgId: org, code, actorId: M2.id, action: "purgeContact" })).json()).error === "not-a-member", "F1: a REVOKED manager is denied at the GolfRound boundary (cross-DO revocation)");

  // ===== F6: redisplay the existing signup link WITHOUT rotation =====
  const o6 = await J(await post(`/api/org/${org}/outing`, A, { name: "Redisplay", lat: 43, lng: -88 }));
  const open6 = await J(await post(`/api/org/${org}/outing/${o6.code}/registration`, A, { rotate: true }));
  const link6 = open6.regLinkId;
  const show6 = await J(await post(`/api/org/${org}/outing/${o6.code}/registration`, A, { show: true }));
  ok(show6.ok && show6.regLinkId === link6, "F6: 'show' redisplays the SAME signup link without rotating it");
  ok((await J(await post("/api/reg/resolve", null, { regLinkId: show6.regLinkId }))).ok, "F6: the redisplayed link still resolves");
  const rot6 = await J(await post(`/api/org/${org}/outing/${o6.code}/registration`, A, { rotate: true }));
  ok(rot6.regLinkId !== link6 && (await J(await post("/api/reg/resolve", null, { regLinkId: link6 }))).s === 404, "F6: explicit rotation still produces a new link and kills the old one");

  // ===== F2: reset is idempotent / retry-safe =====
  const PO2 = await acct("TestOwner2");
  const ns2 = await mf.getDurableObjectNamespace("ORG");
  await ns2.get(ns2.idFromName("torg3")).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: "torg3", name: "Sandbox3", ownerAccountId: PO2.id, env: "test", plan: "free" }) });
  const tc3 = (await J(await post(`/api/org/torg3/outing`, PO2, { name: "T3", lat: 43, lng: -88 }))).code;
  const tl3 = (await J(await post(`/api/org/torg3/outing/${tc3}/registration`, PO2, { rotate: true }))).regLinkId;
  await J(await post("/api/reg/signup", null, { regLinkId: tl3, idemKey: rnd(16), mgmtSecret: rnd(24), golfers: [{ name: "T" }] }));
  ok((await J(await post(`/api/org/torg3/reset`, PO2))).ok, "F2: reset succeeds and confirms all purges before clearing the index");
  ok((await J(await post(`/api/org/torg3/reset`, PO2))).ok, "F2: a second reset is idempotent (safe retry)");
  ok((await J(await post("/api/reg/resolve", null, { regLinkId: tl3 }))).s === 404, "F2: the old signup link no longer resolves after reset (data purged, link invalidated)");

  console.log(`\nA.2c staff management: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
