// Stage A.2b — FULL-WORKER public registration tests (real worker/index.ts in workerd via miniflare,
// all DOs). Exercises the no-login public endpoints + staff registration control + the F3 interleavings
// end-to-end through the actual Worker, Organization DO and GolfRound DO. Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2b_reg_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (className) => ({ className, useSQLite: true });
const base = "http://localhost";
const J = async (res) => { const t = await res.text(); try { return { s: res.status, ...JSON.parse(t) }; } catch { return { s: res.status, _text: t }; } };

function mkMf(withRateLimit = true) {
  const durableObjects = {
    GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"),
    LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), ORG: DO("Organization"),
  };
  if (withRateLimit) durableObjects.RATE_LIMIT = DO("RateLimit");
  return new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga" }, durableObjects });
}

const mf = mkMf(true);
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
// Each logical caller gets a distinct client IP (real clients do), so per-IP rate-limit buckets don't
// contend across unrelated assertions. A fixed `ip` is passed only where a test deliberately reuses one.
let ipSeq = 0;
const freshIp = () => `203.0.113.${(++ipSeq) % 250 + 1}`;
const post = (p, a, body, inst = mf, ip = freshIp()) => inst.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": ip }, body: JSON.stringify(body || {}) });
const get = (p, a, inst = mf) => inst.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": freshIp() } });
async function newAccount(name, inst = mf) { const d = await J(await inst.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name }) })); return { id: d.accountId, secret: d.secret }; }
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const client = () => ({ idemKey: rnd(16), mgmtSecret: rnd(24) });

async function run() {
  console.log("Stage A.2b — full-worker public registration tests (workerd)");

  // ---- seed: owner, org, outing ----
  const A = await newAccount("Owner A");
  const org1 = (await J(await post("/api/org/create", A, { name: "Alpha GC" }))).orgId;
  const outing = await J(await post(`/api/org/${org1}/outing`, A, { name: "Member Guest", lat: 43, lng: -88 }));
  const code = outing.code;
  ok(!!code, "seed: owner creates an org + outing");

  // ---- registration disabled by default ----
  const reg0 = await J(await get(`/api/org/${org1}/outing/${code}/registration`, A));
  ok(reg0.ok && reg0.config.enabled === false, "registration is disabled by default");

  // ---- staff opens registration + mints a signup link ----
  const open = await J(await post(`/api/org/${org1}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 4, waitlist: true, collectEmail: "optional" } }));
  ok(open.ok && typeof open.regLinkId === "string" && open.config.enabled, "staff enables registration and gets a regLinkId");
  const link = open.regLinkId;

  // ---- a non-manager cannot open/rotate ----
  const V = await newAccount("Viewer V");
  const invV = await J(await post(`/api/org/${org1}/invite`, A, { role: "viewer" }));
  await post(`/api/org/${org1}/accept`, V, { code: invV.code });
  ok((await J(await post(`/api/org/${org1}/outing/${code}/registration`, V, { rotate: true }))).s === 403, "a viewer cannot open/rotate registration (manageEvents required)");
  ok((await J(await get(`/api/org/${org1}/outing/${code}/registration`, V))).ok, "but a viewer CAN read the registration snapshot (no PII)");

  // ---- public resolve (no login) ----
  const res = await J(await post("/api/reg/resolve", null, { regLinkId: link }));
  ok(res.ok && res.event.code === code && res.event.config.enabled && res.event.config.spotsRemaining === 4, "public resolve returns the event + PII-free config");
  ok(res.event.config.signupSecretHash === undefined, "resolve never leaks the signup hash");

  // ---- public signup ----
  const c1 = client();
  const s1 = await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: c1.idemKey, mgmtSecret: c1.mgmtSecret, teamName: "Team Tiger", golfers: [{ name: "Alice", email: "a@x.com" }, { name: "Bob" }] }));
  ok(s1.ok && s1.regId && s1.status === "registered" && s1.locator.code === code, "public signup registers a 2-golfer team");
  ok(s1.mgmtSecret === undefined, "signup response never echoes the management secret");
  ok((await J(await post("/api/reg/resolve", null, { regLinkId: link }))).event.config.spotsRemaining === 2, "spots remaining drops to 2 after a 2-golfer signup");

  // idempotent retry (lost response) → same registration
  const s1b = await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: c1.idemKey, mgmtSecret: c1.mgmtSecret, teamName: "Team Tiger", golfers: [{ name: "Alice", email: "a@x.com" }, { name: "Bob" }] }));
  ok(s1b.ok && s1b.replay && s1b.regId === s1.regId, "an identical retry returns the SAME registration (lost-response recovery)");

  // ---- strict input limits ----
  ok((await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: "short", mgmtSecret: c1.mgmtSecret, golfers: [{ name: "Z" }] }))).error === "bad-idem", "a too-short idempotency key is rejected");
  ok((await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: "short", golfers: [{ name: "Z" }] }))).error === "bad-secret", "a too-short management secret is rejected");
  ok((await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), golfers: [] }))).error === "bad-golfers", "an empty golfer list is rejected");

  // ---- authoritative server-side validation (individual mode etc. handled by GolfRound) ----
  const c2 = client();
  const sv = await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: c2.idemKey, mgmtSecret: c2.mgmtSecret, golfers: [{ name: "" }] }));
  ok(!sv.ok && sv.error === "config" && sv.field === "name", "a blank name is rejected authoritatively by the worker→DO path");

  // ---- self-management (client-held secret) ----
  const mv = await J(await post("/api/reg/manage", null, { orgId: org1, code, regId: s1.regId, mgmtSecret: c1.mgmtSecret, action: "view" }));
  ok(mv.ok && mv.registration.golfers.length === 2 && mv.registration.golfers[0].name === "Alice" && mv.registration.golfers[1].name === "Bob", "the registrant views their own record, roster in entry order, with the management secret");
  ok((await J(await post("/api/reg/manage", null, { orgId: org1, code, regId: s1.regId, mgmtSecret: "wrong-secret-wrong-secret", action: "view" }))).s === 401, "a wrong management secret is rejected");

  // ---- management survives rotation ----
  const open2 = await J(await post(`/api/org/${org1}/outing/${code}/registration`, A, { rotate: true }));
  const link2 = open2.regLinkId;
  ok(link2 !== link, "rotation mints a new regLinkId");
  ok((await J(await post("/api/reg/resolve", null, { regLinkId: link }))).s === 404, "the OLD signup link no longer resolves after rotation");
  ok((await J(await post("/api/reg/resolve", null, { regLinkId: link2 }))).ok, "the NEW signup link resolves");
  ok((await J(await post("/api/reg/manage", null, { orgId: org1, code, regId: s1.regId, mgmtSecret: c1.mgmtSecret, action: "view" }))).ok, "management still works after signup-link rotation");

  // ---- management survives closure ----
  await post(`/api/org/${org1}/outing/${code}/registration`, A, { disable: true });
  ok((await J(await post("/api/reg/resolve", null, { regLinkId: link2 }))).s === 404, "resolve is closed after disable");
  ok((await J(await post("/api/reg/signup", null, { regLinkId: link2, idemKey: rnd(16), mgmtSecret: rnd(24), golfers: [{ name: "Late" }] }))).error === "not-open", "signup is refused after disable");
  ok((await J(await post("/api/reg/manage", null, { orgId: org1, code, regId: s1.regId, mgmtSecret: c1.mgmtSecret, action: "view" }))).ok, "management STILL works after registration is closed");

  // ---- deadline (fresh outing) ----
  const o2 = await J(await post(`/api/org/${org1}/outing`, A, { name: "Deadline Cup", lat: 43, lng: -88 }));
  const dlink = (await J(await post(`/api/org/${org1}/outing/${o2.code}/registration`, A, { rotate: true, patch: { deadline: Date.now() - 1000 } }))).regLinkId;
  ok((await J(await post("/api/reg/signup", null, { regLinkId: dlink, idemKey: rnd(16), mgmtSecret: rnd(24), golfers: [{ name: "Past" }] }))).error === "deadline", "signup after the deadline is refused");

  // ---- capacity → waitlist ----
  const o3 = await J(await post(`/api/org/${org1}/outing`, A, { name: "Small Scramble", lat: 43, lng: -88 }));
  const clink = (await J(await post(`/api/org/${org1}/outing/${o3.code}/registration`, A, { rotate: true, patch: { capacity: 1, waitlist: true } }))).regLinkId;
  ok((await J(await post("/api/reg/signup", null, { regLinkId: clink, idemKey: rnd(16), mgmtSecret: rnd(24), golfers: [{ name: "First" }] }))).status === "registered", "first golfer fills capacity 1");
  ok((await J(await post("/api/reg/signup", null, { regLinkId: clink, idemKey: rnd(16), mgmtSecret: rnd(24), golfers: [{ name: "Second" }] }))).status === "waitlisted", "the next golfer is waitlisted");

  // ---- concurrent final-spot (waitlist off) ----
  const o4 = await J(await post(`/api/org/${org1}/outing`, A, { name: "Race", lat: 43, lng: -88 }));
  const rlink = (await J(await post(`/api/org/${org1}/outing/${o4.code}/registration`, A, { rotate: true, patch: { capacity: 1, waitlist: false } }))).regLinkId;
  const [ra, rb] = await Promise.all([
    J(await post("/api/reg/signup", null, { regLinkId: rlink, idemKey: rnd(16), mgmtSecret: rnd(24), golfers: [{ name: "RaceA" }] })),
    J(await post("/api/reg/signup", null, { regLinkId: rlink, idemKey: rnd(16), mgmtSecret: rnd(24), golfers: [{ name: "RaceB" }] })),
  ]);
  ok([ra, rb].filter((r) => r.ok).length === 1 && [ra, rb].filter((r) => r.error === "capacity").length === 1, "concurrent final-spot public signups: exactly one registers, one gets capacity");

  // ---- cross-org tamper: a link's orgId routes, but a different org has no such signup hash ----
  const B = await newAccount("Owner B");
  const org2 = (await J(await post("/api/org/create", B, { name: "Beta GC" }))).orgId;
  // rebuild a link that points at org2 but carries org1's secret → org2 has no matching reglink
  const tampered = link2.includes(".") ? Buffer.from(org2).toString("base64url") + "." + link2.split(".")[1] : link2;
  ok((await J(await post("/api/reg/resolve", null, { regLinkId: tampered }))).s === 404, "a link whose orgId is swapped to another org does not resolve (routing ≠ authorization)");

  // ---- rate limiting is active (threshold) — a SINGLE IP hammering resolve trips the limit ----
  let got429 = false;
  for (let i = 0; i < 65; i++) { const r = await post("/api/reg/resolve", null, { regLinkId: link2 }, mf, "198.51.100.7"); if (r.status === 429) { got429 = true; break; } }
  ok(got429, "resolve is rate limited past its per-IP threshold");

  console.log(`  (subtotal ${pass} passed, ${fail} failed; now testing fail-closed rate limiting)`);

  // ---- fail-closed: with NO RateLimit binding, a required-limit public route is blocked ----
  const mf2 = mkMf(false);
  await mf2.ready;
  const r2 = await post("/api/reg/resolve", null, { regLinkId: link2 }, mf2);
  ok(r2.status === 429, "fail-closed: with the rate limiter unavailable, public signup/resolve is blocked (not open)");
  await mf2.dispose();

  console.log(`\nA.2b public registration: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
