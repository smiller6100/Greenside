// Stage A.2b — FULL-WORKER public registration tests (real worker/index.ts in workerd via miniflare,
// all DOs). Covers A.2b + the A.2b-review corrections F1–F4. Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2b_reg_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (className) => ({ className, useSQLite: true });
const base = "http://localhost";
const J = async (res) => { const t = await res.text(); try { return { s: res.status, ...JSON.parse(t) }; } catch { return { s: res.status, _text: t }; } };

function mkMf(courseMgmt = "ga", withRateLimit = true) {
  const durableObjects = {
    GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"),
    LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), ORG: DO("Organization"),
  };
  if (withRateLimit) durableObjects.RATE_LIMIT = DO("RateLimit");
  return new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: courseMgmt, PLATFORM_OWNERS: "OWNER" }, durableObjects });
}

const mf = mkMf("ga");
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ipSeq = 0;
const freshIp = () => `203.0.113.${(++ipSeq) % 250 + 1}`;
const post = (p, a, body, inst = mf, ip = freshIp(), extra = {}) => inst.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": ip, ...extra }, body: JSON.stringify(body || {}) });
const get = (p, a, inst = mf) => inst.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": freshIp() } });
// Management/recovery send the client-held secret in an Authorization: Bearer header (F1).
const bearer = (p, secret, body, inst = mf) => post(p, null, body, inst, freshIp(), { authorization: "Bearer " + secret });
async function newAccount(name, inst = mf) { const d = await J(await inst.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name }) })); return { id: d.accountId, secret: d.secret }; }
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const client = () => ({ idemKey: rnd(16), mgmtSecret: rnd(24) });

async function run() {
  console.log("Stage A.2b — full-worker public registration tests (workerd) — F1–F4");

  const A = await newAccount("Owner A");
  const org1 = (await J(await post("/api/org/create", A, { name: "Alpha GC" }))).orgId;
  const outing = await J(await post(`/api/org/${org1}/outing`, A, { name: "Member Guest", lat: 43, lng: -88 }));
  const code = outing.code;
  ok(!!code, "seed: owner creates an org + outing");

  ok((await J(await get(`/api/org/${org1}/outing/${code}/registration`, A))).config.enabled === false, "registration disabled by default");

  // staff opens registration + mints a signup link
  const open = await J(await post(`/api/org/${org1}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 4, waitlist: true, collectEmail: "optional" } }));
  ok(open.ok && typeof open.regLinkId === "string" && open.config.enabled, "staff enables registration and gets a regLinkId");
  const link = open.regLinkId;

  // viewer cannot rotate; CAN read snapshot
  const V = await newAccount("Viewer V");
  const invV = await J(await post(`/api/org/${org1}/invite`, A, { role: "viewer" }));
  await post(`/api/org/${org1}/accept`, V, { code: invV.code });
  ok((await J(await post(`/api/org/${org1}/outing/${code}/registration`, V, { rotate: true }))).s === 403, "viewer cannot rotate (manageEvents required)");
  ok((await J(await get(`/api/org/${org1}/outing/${code}/registration`, V))).ok, "viewer CAN read the snapshot");

  // ===== F2: public resolve — opaque locator, no scoring code, schedule/format present =====
  // add a schedule so resolve can surface it
  await post(`/api/org/${org1}/outing/${code}/schedule`, A, { startsAt: Date.now() + 86400000, tz: "America/Chicago" });
  const res = await J(await post("/api/reg/resolve", null, { regLinkId: link }));
  ok(res.ok && res.event.pub && res.event.config.spotsRemaining === 4, "public resolve returns an opaque pub + PII-free config");
  ok(res.event.code === undefined && JSON.stringify(res.event).indexOf(code) === -1, "resolve NEVER exposes the scoring round code (F2)");
  ok(res.event.config.signupSecretHash === undefined, "resolve never leaks the signup hash");
  ok(res.event.schedule && res.event.schedule.tz === "America/Chicago", "resolve returns schedule + time zone (F4)");
  ok(Array.isArray(res.event.config.formats), "resolve returns scoring format(s)");
  const pub = res.event.pub;

  // ===== public signup (opaque locator back) =====
  const c1 = client();
  const s1 = await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: c1.idemKey, mgmtSecret: c1.mgmtSecret, kind: "team", teamName: "Team Tiger", golfers: [{ name: "Alice", email: "a@x.com" }, { name: "Bob" }] }));
  ok(s1.ok && s1.regId && s1.status === "registered" && s1.locator.pub === pub && s1.locator.code === undefined, "signup registers; locator is opaque (no code)");
  ok(s1.mgmtSecret === undefined, "signup never echoes the management secret");

  // idempotent retry
  const s1b = await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: c1.idemKey, mgmtSecret: c1.mgmtSecret, kind: "team", teamName: "Team Tiger", golfers: [{ name: "Alice", email: "a@x.com" }, { name: "Bob" }] }));
  ok(s1b.ok && s1b.replay && s1b.regId === s1.regId, "identical retry returns the same registration (lost-response recovery)");
  // F4: conflicting idempotency reuse → 409
  ok((await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: c1.idemKey, mgmtSecret: c1.mgmtSecret, golfers: [{ name: "DIFFERENT" }] }))).s === 409, "conflicting idempotency reuse returns 409 (F4)");

  // ===== F4: strict input + kind =====
  ok((await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: "short", mgmtSecret: c1.mgmtSecret, golfers: [{ name: "Z" }] }))).error === "bad-idem", "too-short idem key rejected");
  ok((await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: "short", golfers: [{ name: "Z" }] }))).error === "bad-secret", "too-short mgmt secret rejected");
  ok((await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), golfers: [{ name: "x".repeat(61) }] }))).error === "bad-golfer-field", "over-long golfer name rejected (bounded size)");
  ok((await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "nope", golfers: [{ name: "Z" }] }))).error === "bad-kind", "invalid kind rejected");
  // one-person team (partial) is a valid TEAM entry
  const cpt = client();
  const spt = await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: cpt.idemKey, mgmtSecret: cpt.mgmtSecret, kind: "team", teamName: "Solo Squad", golfers: [{ name: "Lonewolf" }] }));
  ok(spt.ok, "a one-person partial TEAM entry is accepted (F4)");
  const mvpt = await J(await bearer("/api/reg/manage", cpt.mgmtSecret, { orgId: org1, pub, regId: spt.regId, action: "view" }));
  ok(mvpt.ok && mvpt.registration.kind === "team", "the partial entry is stored as a team, not an individual");

  // ===== F1: self-management via Authorization header + independent recovery =====
  const mv = await J(await bearer("/api/reg/manage", c1.mgmtSecret, { orgId: org1, pub, regId: s1.regId, action: "view" }));
  ok(mv.ok && mv.registration.golfers.length === 2 && mv.registration.golfers[0].name === "Alice", "manage view via Authorization header, roster in entry order");
  ok((await J(await bearer("/api/reg/manage", "wrong-secret-wrong-secret", { orgId: org1, pub, regId: s1.regId, action: "view" }))).s === 401, "wrong management secret rejected");
  // independent recovery: NO regId, NO signup link — only the client-held secret + opaque pub
  const rec = await J(await bearer("/api/reg/recover", c1.mgmtSecret, { orgId: org1, pub }));
  ok(rec.ok && rec.regId === s1.regId, "independent recovery finds the registration by the client-held secret alone (F1)");

  // ===== F3: management + recovery survive link rotation and closure =====
  const open2 = await J(await post(`/api/org/${org1}/outing/${code}/registration`, A, { rotate: true }));
  ok(open2.regLinkId !== link, "rotation mints a new regLinkId");
  ok((await J(await post("/api/reg/resolve", null, { regLinkId: link }))).s === 404, "the OLD signup link no longer resolves after rotation");
  ok((await J(await post("/api/reg/resolve", null, { regLinkId: open2.regLinkId }))).ok, "the NEW signup link resolves");
  ok((await J(await bearer("/api/reg/recover", c1.mgmtSecret, { orgId: org1, pub }))).ok, "recovery still works after rotation (pub is stable)");
  await post(`/api/org/${org1}/outing/${code}/registration`, A, { disable: true });
  ok((await J(await post("/api/reg/resolve", null, { regLinkId: open2.regLinkId }))).s === 404, "resolve closed after disable");
  ok((await J(await bearer("/api/reg/manage", c1.mgmtSecret, { orgId: org1, pub, regId: s1.regId, action: "view" }))).ok, "management STILL works after closure");

  // F3: an ordinary config patch can neither toggle enabled nor revive an old link
  const reopen = await J(await post(`/api/org/${org1}/outing/${code}/registration`, A, { patch: { enabled: true } }));
  ok(reopen.ok && reopen.config.enabled === false, "a config patch with enabled:true does NOT re-open registration");
  ok((await J(await post("/api/reg/resolve", null, { regLinkId: open2.regLinkId }))).s === 404, "the pre-disable link cannot be revived by a config change (F3)");

  // ===== F4: strict booleans in config =====
  const freshO = await J(await post(`/api/org/${org1}/outing`, A, { name: "Bools", lat: 43, lng: -88 }));
  ok((await J(await post(`/api/org/${org1}/outing/${freshO.code}/registration`, A, { patch: { waitlist: "true" } }))).error === "config", "waitlist as a truthy STRING is rejected (strict boolean)");
  ok((await J(await post(`/api/org/${org1}/outing/${freshO.code}/registration`, A, { patch: { waitlist: true } }))).ok, "waitlist as a real boolean is accepted");

  // ===== F3: generation-aware / failure-reporting rotation =====
  // concurrent rotations: both return a link, but only one routing generation survives; both links are
  // valid signup secrets authoritatively? No — the engine keeps only the latest hash, so the newer wins.
  const o5 = await J(await post(`/api/org/${org1}/outing`, A, { name: "Rotate Race", lat: 43, lng: -88 }));
  const [rotA, rotB] = await Promise.all([
    J(await post(`/api/org/${org1}/outing/${o5.code}/registration`, A, { rotate: true })),
    J(await post(`/api/org/${org1}/outing/${o5.code}/registration`, A, { rotate: true })),
  ]);
  const okRot = [rotA, rotB].filter((r) => r.ok && r.regLinkId);
  ok(okRot.length >= 1, "at least one concurrent rotation succeeds");
  // exactly one of the two links resolves (the surviving generation); a stale one is dead
  const resolves = await Promise.all(okRot.map(async (r) => J(await post("/api/reg/resolve", null, { regLinkId: r.regLinkId }))));
  ok(resolves.filter((x) => x.ok).length === 1, "only ONE generation of a concurrent rotation is live (no stale link stays valid)");

  // ===== capacity → waitlist, concurrent final-spot (unchanged behavior) =====
  const o3 = await J(await post(`/api/org/${org1}/outing`, A, { name: "Small", lat: 43, lng: -88 }));
  const clink = (await J(await post(`/api/org/${org1}/outing/${o3.code}/registration`, A, { rotate: true, patch: { capacity: 1, waitlist: true } }))).regLinkId;
  ok((await J(await post("/api/reg/signup", null, { regLinkId: clink, idemKey: rnd(16), mgmtSecret: rnd(24), golfers: [{ name: "First" }] }))).status === "registered", "first golfer fills capacity 1");
  ok((await J(await post("/api/reg/signup", null, { regLinkId: clink, idemKey: rnd(16), mgmtSecret: rnd(24), golfers: [{ name: "Second" }] }))).status === "waitlisted", "next golfer is waitlisted");
  const o4 = await J(await post(`/api/org/${org1}/outing`, A, { name: "Race", lat: 43, lng: -88 }));
  const rlink = (await J(await post(`/api/org/${org1}/outing/${o4.code}/registration`, A, { rotate: true, patch: { capacity: 1, waitlist: false } }))).regLinkId;
  const [ra, rb] = await Promise.all([
    J(await post("/api/reg/signup", null, { regLinkId: rlink, idemKey: rnd(16), mgmtSecret: rnd(24), golfers: [{ name: "RaceA" }] })),
    J(await post("/api/reg/signup", null, { regLinkId: rlink, idemKey: rnd(16), mgmtSecret: rnd(24), golfers: [{ name: "RaceB" }] })),
  ]);
  ok([ra, rb].filter((r) => r.ok).length === 1 && [ra, rb].filter((r) => r.s === 409 || r.error === "capacity").length === 1, "concurrent final-spot: exactly one registers, one refused");

  // ===== cross-org tamper =====
  const B = await newAccount("Owner B");
  const org2 = (await J(await post("/api/org/create", B, { name: "Beta GC" }))).orgId;
  const tampered = open2.regLinkId.includes(".") ? Buffer.from(org2).toString("base64url") + "." + open2.regLinkId.split(".")[1] : open2.regLinkId;
  ok((await J(await post("/api/reg/resolve", null, { regLinkId: tampered }))).s === 404, "a link whose orgId is swapped to another org does not resolve");

  // ===== rate limit threshold + fail-closed =====
  let got429 = false;
  const liveLink = okRot.find((r) => resolves[okRot.indexOf(r)]?.ok)?.regLinkId || open.regLinkId;
  for (let i = 0; i < 320; i++) { const r = await post("/api/reg/resolve", null, { regLinkId: liveLink }, mf, "198.51.100.7"); if (r.status === 429) { got429 = true; break; } }
  ok(got429, "resolve is rate limited past its per-IP threshold");
  console.log(`  (subtotal ${pass} passed, ${fail} failed)`);

  const mf2 = mkMf("ga", false);
  await mf2.ready;
  ok((await post("/api/reg/resolve", null, { regLinkId: open2.regLinkId }, mf2)).status === 429, "fail-closed: with the limiter unavailable, public routes are blocked");
  await mf2.dispose();

  // ===== F2: PILOT cannot open anonymous PRODUCTION registration =====
  const mfp = mkMf("pilot");
  await mfp.ready;
  const PA = await newAccount("Pilot Owner", mfp);
  const orgNs = await mfp.getDurableObjectNamespace("ORG");
  // test club (env=test) — the sandbox — CAN open in pilot. Seed a test org directly (test-club
  // provisioning needs a PLATFORM_OWNERS match we don't have for a generated account id).
  await orgNs.get(orgNs.idFromName("torg")).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: "torg", name: "Sandbox Club", ownerAccountId: PA.id, env: "test", plan: "free" }) });
  const tout = await J(await post(`/api/org/torg/outing`, PA, { name: "Sandbox Outing", lat: 43, lng: -88 }, mfp));
  ok((await J(await post(`/api/org/torg/outing/${tout.code}/registration`, PA, { rotate: true }, mfp))).ok, "pilot: the SANDBOX (test env) can open public registration");
  // a PROD org/outing in pilot — seed the org DO directly, create a prod outing, attempt to open it
  await orgNs.get(orgNs.idFromName("porg")).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: "porg", name: "Prod Club", ownerAccountId: PA.id, env: "prod", plan: "free" }) });
  const pout = await J(await post(`/api/org/porg/outing`, PA, { name: "Prod Outing", lat: 43, lng: -88 }, mfp));
  ok((await J(await post(`/api/org/porg/outing/${pout.code}/registration`, PA, { rotate: true }, mfp))).error === "prod-registration-not-open", "pilot: opening PRODUCTION registration is refused (sandbox vs production policy)");
  await mfp.dispose();

  console.log(`\nA.2b public registration (F1-F4): ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
