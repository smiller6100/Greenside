// Stage A.2f — F5: pilot registration cannot be opened through a PRE-EXISTING production organization,
// a non-test event, or an alternate public endpoint. Blocking new prod-org CREATION does not prove no
// prod org exists, so this builds a real prod org at GA, then switches to pilot and proves registration
// stays closed on it and its public links cannot bypass the gate.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2f_pilot_security_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mkOpts = (mode) => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: mode, ADMIN_KEY: "k" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts("ga")) });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };

async function run() {
  console.log("Stage A.2f — F5 pilot security vs a PRE-EXISTING prod org");
  // ---- at GA: a real PROD org with OPEN registration + a public pub locator exists BEFORE pilot ----
  const A = await acct("Owner");
  const org = (await J(await post("/api/org/create", A, { name: "Prod Club" }))).orgId; // env=prod
  const code = (await J(await post(`/api/org/${org}/outing`, A, { name: "Prod Outing", lat: 43, lng: -88 }))).code;
  const link = (await J(await post(`/api/org/${org}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 50, collectEmail: "off" } }))).regLinkId;
  const resolved = await J(await post("/api/reg/resolve", null, { regLinkId: link }));
  ok(resolved.ok && resolved.event.pub, "GA: a pre-existing prod org has OPEN public registration (pub exists)");
  const pub = resolved.event.pub;
  ok(resolved.event.env === "prod", "GA: the pre-existing outing is env=prod");

  // ======================= SWITCH TO PILOT (prod org + its links already exist) =======================
  await mf.setOptions(mkOpts("pilot"));

  // the pre-existing prod org cannot RE-OPEN / rotate registration at pilot
  const reopen = await J(await post(`/api/org/${org}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 50 } }));
  ok(reopen.s === 403 && reopen.error === "prod-registration-not-open", "pilot: a PRE-EXISTING prod org cannot (re)open registration (403 prod-registration-not-open)");

  // its already-minted PUBLIC links cannot bypass the gate (publicEnvAllowed blocks a non-test event)
  const rz = await J(await post("/api/reg/resolve", null, { regLinkId: link }));
  ok(rz.s === 404 || rz.ok === false, "pilot: the pre-existing prod signup link no longer resolves (alternate endpoint blocked)");
  const sg = await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: "X" }] }));
  ok(sg.s === 404 || sg.ok === false, "pilot: public signup to the pre-existing prod outing is refused (publicEnvAllowed)");
  const cl = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: "whatever", secret: "x", recovery: "dev-x-aaaaaaaaaaaa" }));
  ok(cl.s === 404 || cl.ok === false, "pilot: public claim redemption against the prod outing is refused (publicEnvAllowed)");

  // and new prod org creation stays blocked too
  ok((await J(await post("/api/org/create", A, { name: "Another Prod" }))).s === 403, "pilot: creating a new prod org is also blocked");

  console.log(`\nA.2f F5 pilot security: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
