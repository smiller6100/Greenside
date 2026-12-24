// A.2e pilot-security evidence — server-side enforcement at COURSE_MGMT="pilot":
//   Layer 1: /api/org/create is BLOCKED at pilot — ordinary users cannot create (prod) organizations;
//            only the owner-provisioned test club (env=test) exists.
//   Layer 2: opening registration on a prod (env!=test) org is refused (index.ts ~1981) — defense in depth.
//   Layer 3: public routes (resolve/signup/claim) gate on event env via publicEnvAllowed (~1798/1818/1858/1916).
//   Allowed: a gss-test-club (env=test) outing CAN open registration and an authorised tester signs up — at pilot.
//   Gated (P13): the public and non-tester accounts cannot resolve the link or sign up.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2e_pilot_security_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mkOpts = (owners) => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "pilot", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: owners },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts("PLACEHOLDER")) });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b, h) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), ...(h || {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };

async function run() {
  console.log("A.2e — pilot-security (COURSE_MGMT=pilot)");
  const owner = await acct("Owner");

  // Layer 1 — no org creation at pilot
  const createAttempt = await J(await post("/api/org/create", owner, { name: "Prod Club" }));
  ok(createAttempt.s === 403 && /pilot/i.test(createAttempt.error || ""), "Layer 1: /api/org/create is refused at pilot (no new prod orgs)");

  // Allowed — the owner-provisioned test club (env=test) via the admin route, then registration works
  await mf.setOptions(mkOpts(owner.id)); // platform owner now authorized for the admin test-org route
  const ensure = await J(await post("/api/org/test-club", owner, { ownerAccountId: owner.id }, { "x-admin-key": "ADMINKEY" }));
  ok(ensure.ok && ensure.orgId === "gss-test-club", "Allowed: platform owner provisions the test club (env=test) at pilot");
  const org = "gss-test-club";
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Sandbox Outing", lat: 43, lng: -88 }))).code;
  const link = (await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }))).regLinkId;
  ok(!!link, "Allowed: a TEST-env outing CAN open registration at pilot");
  // P13 — the test club's events are open to its authorised testers only (a platform owner or a member of the test
  // club). The public is refused; a tester resolves the link and signs up.
  const body = () => ({ regLinkId: link, idemKey: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("hex"), mgmtSecret: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("hex"), kind: "individual", golfers: [{ name: "Guest" }] });
  const pubRes = await J(await post("/api/reg/resolve", null, { regLinkId: link }));
  ok(pubRes.ok !== true && !pubRes.event, "Gated: the test club's signup link does not resolve for the public");
  const stranger = await acct("Stranger");
  const strRes = await J(await post("/api/reg/resolve", stranger, { regLinkId: link }));
  ok(strRes.ok !== true && !strRes.event, "Gated: nor for a signed-in account that is not a tester");
  const pubSign = await J(await post("/api/reg/signup", null, body()));
  ok(pubSign.ok !== true && !pubSign.regId, "Gated: a public signup on the test club's outing is refused");
  const inv = await J(await post(`/api/org/${org}/invite`, owner, { role: "viewer" }));
  const tester = await acct("Tester"); const acc = await J(await post(`/api/org/${org}/accept`, tester, { code: inv.code }));
  ok(acc.ok === true, "Allowed: an invited account joins the test club at pilot");
  const res = await J(await post("/api/reg/resolve", tester, { regLinkId: link }));
  ok(res.ok === true && typeof res.event?.pub === "string", "Allowed: the test-env signup link resolves for an authorised tester at pilot");
  ok(res.event?.env === "test", "Allowed: the resolved event is env=test");
  const signup = await J(await post("/api/reg/signup", tester, body()));
  if (!signup.ok) console.log("    signup resp:", JSON.stringify(signup));
  ok(signup.ok === true && !!signup.regId, "Allowed: a tester's signup succeeds on the test-env outing at pilot");
  const after = await J(await mf.dispatchFetch(`${base}/api/org/${org}/outing/${code}/registrations?limit=10&status=registered`, { headers: auth(owner) }));
  ok(after.counts?.registered === 1, `Gated: exactly the tester's registration exists (the refused attempts left nothing): ${after.counts?.registered}`);

  console.log(`\nA.2e pilot-security: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
