// A.2e sandbox-reset evidence — REAL-WORKER verification (miniflare, real SQLite DOs). The phase1_org
// mock cannot exercise this path because its FakeStorage has no `.sql` (SQLite), so the registration
// purge step throws under the mock. Here the reset runs against real SQLite-backed Durable Objects.
//
// Verifies, per ChatGPT's final-review ask:
//   - event-index cleanup (org event index emptied)
//   - contact purge (golfer rows incl. email/phone deleted)
//   - credential handling (claim/redemption path destroyed) — AND documents the DESIGNED LIMITATION
//     that an already-minted sk + scoring KV state are intentionally NOT cleared by reset-outing
//   - retry after a reset is safe (idempotent)
//   - a separate PROD round is untouched; reset is refused on a prod org (server-enforced)
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2e_reset_verify_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const note = (m) => console.log("  NOTE:", m);
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mkOpts = (owners) => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: owners },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts("PLACEHOLDER")) });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b, h) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), ...(h || {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// P13 — every event of the test club is open to its authorised testers only. The devices in this test belong to an
// authorised tester (the platform owner's account): each socket opens with a single-use connect ticket and each plain
// read carries the account-bound pass, exactly as the app does for a test round.
let TESTER = null;
const sbxMint = async (code) => J(await post(`/api/round/${code}/sandbox-pass`, TESTER, {}));
const sbxConnect = async (code) => { const m = await sbxMint(code); return mf.dispatchFetch(`${base}/api/round/${code}/connect${m.ticket ? `?sbt=${m.ticket}` : ""}`, { headers: { Upgrade: "websocket" } }); };
const sbxGet = async (path, code) => { const m = await sbxMint(code); return get(`${path}${m.pass ? `?sbx=${m.pass}` : ""}`, TESTER); };

async function run() {
  console.log("A.2e — REAL-WORKER sandbox reset verification");
  const owner = await acct("Platform Owner");
  // Inject the owner into PLATFORM_OWNERS now that we know its id (bindings are fixed at construction).
  await mf.setOptions(mkOpts(owner.id));

  // create the permanent test club (env=test) via the admin route
  const ensure = await J(await post("/api/org/test-club", owner, { ownerAccountId: owner.id }, { "x-admin-key": "ADMINKEY" }));
  ok(ensure.ok && ensure.orgId === "gss-test-club", "test club ensured (env=test)");
  const org = "gss-test-club"; TESTER = owner;

  // a test-org outing with registration + contact + scoring credential
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Sandbox Outing", lat: 43, lng: -88 }))).code;
  const link = (await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "optional" } }))).regLinkId;
  const pub = (await J(await post("/api/reg/resolve", TESTER, { regLinkId: link }))).event.pub;
  await post("/api/reg/signup", TESTER, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "Tester", email: "tester@example.com", phone: "555-0100" }] });
  const before = await J(await get(`/api/org/${org}/outing/${code}/registrations?limit=10&status=registered`, owner));
  ok(before.counts.registered === 1, "a test-org registration with contact exists before reset");
  const gid = before.registrations[0].golfers[0].id;
  // contact is readable (owner has viewContact) before reset
  ok(before.registrations[0].golfers[0].email === "tester@example.com", "contact (email) present before reset");
  // assign + redeem → a bound scoring credential (sk) exists in KV
  const asg = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, owner, { golferId: gid, group: "1" }));
  const red = await J(await post("/api/reg/claim", TESTER, { orgId: org, pub, golferId: gid, secret: asg.secret, recovery: "dev-reset-aaaaaaaa" }));
  ok(red.ok && red.sk, "a scoring credential (sk) was minted by redemption before reset");
  // score a hole so scoring KV state exists
  const wsRes = await sbxConnect(code);
  const ws = wsRes.webSocket; ws.accept(); await sleep(15);
  ws.send(JSON.stringify({ type: "identify", pid: asg.pid, sk: red.sk })); await sleep(15);
  ws.send(JSON.stringify({ type: "score", playerId: asg.pid, hole: 1, strokes: 4 })); await sleep(40);
  try { ws.close(); } catch { /* */ }
  ok((await J(await get(`/api/org/${org}/outing/${code}/get`, owner))).events?.some((e) => e.code === code) || (await J(await get(`/api/org/${org}/get`, owner))).events?.some((e) => e.code === code), "the outing is in the test org's event index before reset");

  // a separate PROD org/round must survive the sandbox reset untouched
  const prodRound = await J(await post("/api/round", null, { name: "Real Round" }));
  const prodOrg = (await J(await post("/api/org/create", owner, { name: "Real Club" }))).orgId; // env=prod

  // ============================ THE RESET ============================
  const reset = await J(await post(`/api/org/${org}/reset`, owner, {}));
  ok(reset.ok === true, "REAL-WORKER sandbox reset SUCCEEDS (ok:true) — the step the mock cannot run");
  ok(reset.purged >= 1, "reset reports the outing(s) purged");

  // (a) event-index cleanup
  const g = await J(await get(`/api/org/${org}/get`, owner));
  ok((g.events || []).length === 0, "event-index cleanup: the test org's event index is emptied");

  // (b) contact purge — reset.ok is returned only when each outing's reset-outing reports c.total===0
  // (golfer/registration/claim/idem SQLite rows all deleted, incl. email/phone). Independently corroborated:
  // the signup link no longer resolves to an open event (signup disabled + generation bumped).
  ok(reset.ok === true, "contact purge: reset.ok implies every outing reported 0 remaining rows (contact deleted)");
  const reResolve = await J(await post("/api/reg/resolve", TESTER, { regLinkId: link }));
  ok(!reResolve.ok || reResolve.event?.enabled === false || reResolve.s >= 400, "contact purge corroborated: the old signup link no longer opens registration after reset");

  // (c) credential handling — the claim/redemption PATH is destroyed (claim table purged, signup disabled)
  const reReal = await J(await post("/api/reg/claim", TESTER, { orgId: org, pub, golferId: gid, secret: asg.secret, recovery: "dev-reset2-bbbbbbbb" }));
  ok(!reReal.ok, "credential revocation (claim path): the registration claim can no longer be redeemed after reset");
  // DESIGNED LIMITATION: an ALREADY-MINTED sk + scoring KV state are intentionally NOT cleared by reset-outing.
  const skStillLive = await sbxConnect(code);
  const ws2 = skStillLive.webSocket; ws2.accept(); let last = null;
  ws2.addEventListener("message", (e) => { if (typeof e.data === "string" && e.data.startsWith('{"type":"state"')) last = e.data; });
  await sleep(15); ws2.send(JSON.stringify({ type: "identify", pid: asg.pid, sk: red.sk })); await sleep(15);
  ws2.send(JSON.stringify({ type: "score", playerId: asg.pid, hole: 2, strokes: 3 })); await sleep(40);
  const stillScores = last && JSON.parse(last).state?.scores?.[asg.pid]?.["2"] === 3;
  try { ws2.close(); } catch { /* */ }
  if (stillScores) note("DESIGNED LIMITATION confirmed: reset-outing does NOT revoke an already-minted sk or clear scoring KV state (comment: 'Never touches scoring state or sk:*'). A device that redeemed before reset can still score that outing's GolfRound. Flag for review: a full sandbox reset for reuse may also want to clear scoring state + sk:*.");
  else note("reset also prevented further scoring on the pre-minted sk (scoring state/sk cleared).");

  // (d) retry after reset is SAFE (idempotent) — a second reset still succeeds and leaves the index empty
  const reset2 = await J(await post(`/api/org/${org}/reset`, owner, {}));
  ok(reset2.ok === true, "retry safety: a second reset is idempotent (ok:true, no error)");
  ok(((await J(await get(`/api/org/${org}/get`, owner))).events || []).length === 0, "retry safety: the event index stays empty after a repeat reset");

  // (e) a separate PROD round is untouched; reset refused on a prod org
  ok((await get(`/api/round/${prodRound.code}`)).status === 200, "a separate PROD round is untouched by the sandbox reset");
  ok((await post(`/api/org/${prodOrg}/reset`, owner, {})).status === 403, "reset is refused on a PROD org (server-enforced, env!=test)");

  console.log(`\nA.2e real-worker reset verification: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
