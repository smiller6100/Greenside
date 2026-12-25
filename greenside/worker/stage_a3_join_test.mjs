// Stage A.3 Phase A — unified Join flow (D-entry). A golfer who enters the outing CODE lands in the same
// account-aware identify step as the group QR: code -> join-info -> name search -> their group's check-in.
// A plain (non-managed) round reports managed:false. Candidate identification only — no scoring granted.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a3_join_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _t: t.slice(0, 160) }; } };
const mkOpts = (owners) => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: owners },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts("P")) }); await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.115.${(++ip) % 250 + 1}`;
const post = (p, a, b, h) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { ...(a ? auth(a) : {}), ...(h || {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch("http://localhost" + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const mkAccount = async (name) => { const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name }) })); return { id: d.accountId, secret: d.secret }; };
const sx = (a, org, code, op, b) => post(`/api/org/${org}/outing/${code}/scoring/${op}`, a, b);

async function run() {
  console.log("Stage A.3 Phase A — unified Join flow (D-entry)");
  const owner = await mkAccount("Owner");
  await mf.setOptions(mkOpts(owner.id));
  // P13 — guest and non-member flows run on an ORDINARY club: every event of the GS2 Test Golf Club is closed to
  // anyone but its authorised testers (worker/p13_sandbox_test.mjs section D proves that side).
  const org = (await J(await post("/api/org/create", owner, { name: "Ordinary Golf Club" }))).orgId;
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Member-Guest", lat: 43, lng: -88 }))).code;
  await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 60, collectEmail: "off" } }));
  await J(await post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: "Aces", golfers: ["Ann Rivera", "Bo Kim", "Cy Patel", "Di Brooks"].map((n) => ({ name: n })), opId: rnd(8) }));
  const sc = await J(await get(`/api/org/${org}/outing/${code}/scoring`, owner));
  const pub = sc.pub, g0 = sc.members[0].golferId, grp = sc.members[0].group;

  // Step 1 — a typed code resolves to the managed outing + its opaque pub locator (never leaks the field).
  const ji = await J(await get(`/api/outing/${code}/join-info`));
  ok(ji.ok && ji.managed === true && ji.orgId && ji.pub === pub, "1: join-info resolves a managed outing to {orgId, pub}");
  ok(ji.outingName === "Member-Guest" && JSON.stringify(ji).indexOf("golfer") === -1, "1: join-info is PII-free (name of outing only, no roster)");

  // A bogus / non-managed code reports managed:false (client opens it as a plain round) — no enumeration.
  const jm = await J(await get(`/api/outing/ZZZ9/join-info`));
  ok(jm.ok && jm.managed === false, "2: an unknown code reports managed:false (no enumeration, no error leak)");

  // Step 2 — candidate identification by name. A search returns matches with their group, account-aware.
  const ann = await mkAccount("Ann");
  const f1 = await J(await post(`/api/reg/find`, ann, { orgId: org, pub, name: "ann" }));
  ok(f1.ok && f1.matches.length === 1 && f1.matches[0].golferId === g0 && f1.matches[0].group === grp, "3: name search finds the golfer and their group");
  ok(f1.matches[0].mine === false && f1.matches[0].taken === false, "3: an open slot shows neither mine nor taken");
  ok(JSON.stringify(f1).indexOf(ann.id) === -1, "3: no account id leaks in the find result");

  // A short / empty term is refused (never dumps the roster).
  const f2 = await J(await post(`/api/reg/find`, ann, { orgId: org, pub, name: "a" }));
  ok(f2.s === 400 && f2.error === "need-name", "4: a search needs a real term — the roster is never dumped");

  // Account-aware: once Ann claims her slot (staff), the find result marks it mine for her, taken for others.
  await J(await sx(owner, org, code, "claim-slot", { golferId: g0, accountId: ann.id }));
  const f3 = await J(await post(`/api/reg/find`, ann, { orgId: org, pub, name: "rivera" }));
  ok(f3.ok && f3.matches[0].mine === true && f3.matches[0].taken === true, "5: Ann sees her own claimed slot as mine");
  const other = await mkAccount("Other");
  const f4 = await J(await post(`/api/reg/find`, other, { orgId: org, pub, name: "rivera" }));
  ok(f4.ok && f4.matches[0].mine === false && f4.matches[0].taken === true, "5: another account sees it as taken, not mine");

  // The find step grants NO scoring — it is identification only (matches carry no credential).
  ok(!("sk" in (f4.matches[0] || {})) && !("secret" in (f4.matches[0] || {})), "6: candidate identification carries no scoring credential");

  console.log(`A.3 Phase A join: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
