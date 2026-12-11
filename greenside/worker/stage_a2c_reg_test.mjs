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
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga" },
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

  // ===== CSV import: preview (validation + duplicates) then commit =====
  const rows = [{ name: "New Person", email: "np@x.com" }, { name: "Amy R.", email: "dup@x.com" }, { name: "", email: "bad@x.com" }];
  const prev = await J(await post(`/api/org/${org}/outing/${code}/registrations/import`, M, { rows }));
  ok(prev.ok && prev.preview[1].duplicate && prev.preview[2].ok === false, "import preview flags a duplicate and an invalid row");
  const commit = await J(await post(`/api/org/${org}/outing/${code}/registrations/import`, M, { rows, commit: true, skip: [1] }));
  ok(commit.ok && commit.created === 1, "import commit creates the valid, non-skipped rows");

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

  console.log(`\nA.2c staff management: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
