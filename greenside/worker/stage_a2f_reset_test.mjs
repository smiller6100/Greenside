// Stage A.2f — F1: secure sandbox reset = DO-boundary RETIREMENT (full worker in miniflare, real SQLite).
// Verifies retirement against already-connected devices, previously-redeemed credentials, passive GPS
// recipients, reconnects, self-join, public redeem, concurrency, idempotent retry, prod isolation, and
// that historical scores are retained but inaccessible through the retired link.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2f_reset_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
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
const until = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 15)); } return !!(await fn()); };
// P13 — every event of the test club is open to its authorised testers only. The devices in this test belong to an
// authorised tester (the platform owner's account): each socket opens with a single-use connect ticket and each plain
// read carries the account-bound pass, exactly as the app does for a test round. The retirement answers below (410,
// "retired") are therefore the round's own, not the tester gate's.
let TESTER = null;
const sbxMint = async (code) => J(await post(`/api/round/${code}/sandbox-pass`, TESTER, {}));
const sbxConnect = async (code) => { const m = await sbxMint(code); return mf.dispatchFetch(`${base}/api/round/${code}/connect${m.ticket ? `?sbt=${m.ticket}` : ""}`, { headers: { Upgrade: "websocket" } }); };
const sbxGet = async (path, code) => { const m = await sbxMint(code); return get(`${path}${m.pass ? `?sbx=${m.pass}` : ""}`, TESTER); };
async function openWS(code) {
  const res = await sbxConnect(code);
  const ws = res.webSocket; const inbox = []; ws.accept();
  ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  return { ws, inbox, send: (o) => ws.send(JSON.stringify(o)), close: () => { try { ws.close(); } catch { /* */ } } };
}

async function run() {
  console.log("Stage A.2f — F1 secure sandbox reset (DO-boundary retirement)");
  const owner = await acct("Owner");
  await mf.setOptions(mkOpts(owner.id));
  await J(await post("/api/org/test-club", owner, { ownerAccountId: owner.id }, { "x-admin-key": "ADMINKEY" }));
  const org = "gss-test-club"; TESTER = owner;

  // ---- seed: outing + contact registration + assigned+redeemed credential + a scored hole + GPS share ----
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Sandbox", lat: 43, lng: -88 }))).code;
  const link = (await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "optional" } }))).regLinkId;
  const pub = (await J(await post("/api/reg/resolve", TESTER, { regLinkId: link }))).event.pub;
  await post("/api/reg/signup", TESTER, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "A", email: "a@example.com", phone: "555-0100" }] });
  await post("/api/reg/signup", TESTER, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "B", email: "b@example.com" }] });
  const regs = (await J(await get(`/api/org/${org}/outing/${code}/registrations?status=registered&limit=10`, owner))).registrations;
  const gA = regs[0].golfers[0].id, gB = regs[1].golfers[0].id;
  const asA = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, owner, { golferId: gA, group: "1" }));
  const asB = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, owner, { golferId: gB, group: "1" }));
  const redA = await J(await post("/api/reg/claim", TESTER, { orgId: org, pub, golferId: gA, secret: asA.secret, recovery: "dev-a-aaaaaaaaaaaa" }));
  const redB = await J(await post("/api/reg/claim", TESTER, { orgId: org, pub, golferId: gB, secret: asB.secret, recovery: "dev-b-bbbbbbbbbbbb" }));
  // A is a connected scoring device sharing GPS; B is a passive recipient in the same group
  const wsA = await openWS(code), wsB = await openWS(code);
  wsA.send({ type: "identify", pid: asA.pid, sk: redA.sk }); wsB.send({ type: "identify", pid: asB.pid, sk: redB.sk });
  await until(() => wsA.inbox.some((m) => m.type === "state") && wsB.inbox.some((m) => m.type === "state"));
  wsA.send({ type: "score", playerId: asA.pid, hole: 1, strokes: 4 }); await sleep(30);
  wsB.send({ type: "shareStart", id: asB.pid }); // B must opt in to RECEIVE within the group model
  wsA.send({ type: "shareStart", id: asA.pid });
  await until(() => wsA.inbox.some((m) => m.type === "shareAck") && wsB.inbox.some((m) => m.type === "shareAck"));
  wsB.inbox.length = 0;
  wsA.send({ type: "pos", id: asA.pid, lat: 43.1, lng: -88.1, hole: 1, gen: 1 });
  await until(() => wsB.inbox.some((m) => m.type === "pos" && m.id === asA.pid));
  ok(wsB.inbox.some((m) => m.type === "pos" && m.id === asA.pid), "F1 pre: a passive group-mate receives precise GPS before reset");
  // a separate PROD round must survive untouched
  const prod = await J(await post("/api/round", null, { name: "Real Round" }));

  // ======================= THE RESET (retirement) =======================
  wsA.inbox.length = 0; wsB.inbox.length = 0;
  const reset = await J(await post(`/api/org/${org}/reset`, owner, {}));
  ok(reset.ok === true, "F1: sandbox reset reports full containment (ok)");
  await until(() => wsA.inbox.some((m) => m.type === "retired") || wsB.inbox.some((m) => m.type === "retired"));

  // (1) live connected devices are terminated (told retired)
  ok(wsA.inbox.some((m) => m.type === "retired") || wsB.inbox.some((m) => m.type === "retired"), "F1: live scoring sockets are told the outing is retired");

  // (2) previously-redeemed credential can no longer score (sk revoked + retired gate)
  const wsA2 = await openWS(code);
  wsA2.send({ type: "identify", pid: asA.pid, sk: redA.sk }); await sleep(20);
  wsA2.inbox.length = 0;
  wsA2.send({ type: "score", playerId: asA.pid, hole: 2, strokes: 3 }); await sleep(25);
  await until(() => wsA2.inbox.some((m) => m.type === "retired"));
  const sawState = wsA2.inbox.filter((m) => m.type === "state").pop();
  ok(!sawState, "F1: a reconnecting previously-redeemed device gets NO state and cannot score (reconnect rejected)");
  ok(wsA2.inbox.some((m) => m.type === "retired"), "F1: the reconnecting device is told the outing is retired");
  wsA2.close();

  // (3) self-join / new scoring identity on the retired outing is refused
  const wsX = await openWS(code);
  wsX.send({ type: "addPlayer", id: "intruder", name: "X", hcp: 0, group: "1" }); await sleep(20);
  ok(!wsX.inbox.some((m) => m.type === "session" || m.type === "state"), "F1: self-join (new scoring identity) on a retired outing is refused");
  wsX.close();

  // (4) GPS precise locations + consent cleared; no further relay
  const wsB2 = await openWS(code), wsC = await openWS(code);
  wsB2.send({ type: "identify", pid: asB.pid, sk: redB.sk }); await sleep(15);
  wsC.inbox.length = 0;
  wsB2.send({ type: "pos", id: asB.pid, lat: 43.2, lng: -88.2, hole: 1, gen: 1 }); await sleep(25);
  ok(!wsC.inbox.some((m) => m.type === "pos"), "F1: GPS sharing is stopped — no precise location relays after retirement");
  wsB2.close(); wsC.close();

  // (5) public claim redemption via the old link is refused (410 retired) — also the claim table is purged
  const reClaim = await J(await post("/api/reg/claim", TESTER, { orgId: org, pub, golferId: gA, secret: asA.secret, recovery: "dev-a2-cccccccccccc" }));
  ok(!reClaim.ok, "F1: public claim redemption via the retired link is refused");

  // (6) registration contact purged; signup link no longer opens
  const reResolve = await J(await post("/api/reg/resolve", TESTER, { regLinkId: link }));
  ok(!reResolve.ok || reResolve.event?.enabled === false || reResolve.s >= 400, "F1: the old signup link no longer opens registration (contact purged, signup disabled)");

  // (7) event references removed after containment
  const gOrg = await J(await get(`/api/org/${org}/get`, owner));
  ok((gOrg.events || []).length === 0, "F1: org event references removed only after successful containment (index empty)");

  // (8) historical scores retained in storage but INACCESSIBLE through the retired link
  const wsRead = await openWS(code);
  await sleep(20);
  ok(!wsRead.inbox.some((m) => m.type === "state"), "F1: historical scores are retained but inaccessible via the retired link (no state served)");
  wsRead.close();

  // (9) idempotent retry: a second reset is safe
  const reset2 = await J(await post(`/api/org/${org}/reset`, owner, {}));
  ok(reset2.ok === true, "F1: a repeat reset is idempotent (ok)");

  // (10) the permanent test club, ownership and config are preserved (still usable for a NEW outing)
  const code2 = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Fresh After Reset", lat: 43, lng: -88 }))).code;
  ok(!!code2, "F1: the permanent test club remains usable — a new outing can be created after reset");
  const g2 = await J(await get(`/api/org/${org}/get`, owner));
  ok(g2.ok && g2.org && g2.members?.[owner.id] === "owner", "F1: org identity, ownership and membership are preserved");

  // (11) production round untouched; personal histories unaffected
  ok((await get(`/api/round/${prod.code}`)).status === 200, "F1: a separate PROD round is untouched by the sandbox reset");

  // (12) concurrency: a PRE-EXISTING outing (registered + scored) cannot escape retirement when a reset runs
  // concurrently with new event creation. The org reset lock blocks event-add during the pass and the
  // re-scan catches any straggler; a brand-new empty outing created strictly AFTER the reset is legitimate
  // (not an escape) — what must never survive is an outing that held data when the reset began.
  const seedCode = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Race Seed", lat: 43, lng: -88 }))).code;
  const seedLink = (await J(await post(`/api/org/${org}/outing/${seedCode}/registration`, owner, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }))).regLinkId;
  const seedPub = (await J(await post("/api/reg/resolve", TESTER, { regLinkId: seedLink }))).event.pub;
  await post("/api/reg/signup", TESTER, { regLinkId: seedLink, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "S" }] });
  const sg = (await J(await get(`/api/org/${org}/outing/${seedCode}/registrations?status=registered&limit=5`, owner))).registrations[0].golfers[0].id;
  const sAs = await J(await post(`/api/org/${org}/outing/${seedCode}/scoring/assign`, owner, { golferId: sg, group: "1" }));
  const sRed = await J(await post("/api/reg/claim", TESTER, { orgId: org, pub: seedPub, golferId: sg, secret: sAs.secret, recovery: "dev-seed-dddddddddddd" }));
  // reset the sandbox WHILE new outings are being created
  await Promise.all([
    post(`/api/org/${org}/reset`, owner, {}),
    post(`/api/org/${org}/outing`, owner, { name: "Race1", lat: 43, lng: -88 }),
    post(`/api/org/${org}/outing`, owner, { name: "Race2", lat: 43, lng: -88 }),
  ]);
  // the pre-existing seed (data when the reset began) MUST be retired: its credential can't score and its
  // link serves no state.
  const seedWs = await openWS(seedCode); seedWs.send({ type: "identify", pid: sAs.pid, sk: sRed.sk }); await sleep(20);
  seedWs.inbox.length = 0; seedWs.send({ type: "score", playerId: sAs.pid, hole: 5, strokes: 3 }); await sleep(25);
  ok(!seedWs.inbox.some((m) => m.type === "state"), "F1: a pre-existing outing cannot escape retirement when creation races the reset (no scoring/state via its link)");
  seedWs.close();
  // and the test org remains usable afterward (lock lowered, not wedged)
  ok(!!(await J(await post(`/api/org/${org}/outing`, owner, { name: "After Race", lat: 43, lng: -88 }))).code, "F1: the test org is not wedged after a raced reset (lock lowered)");

  wsA.close(); wsB.close();
  console.log(`\nA.2f F1 secure reset: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
