// WS-CID consent hardening — course intelligence consent withdrawal under failure and concurrency, against the REAL
// worker bundle + DOs (miniflare, TEST_MODE seams for failure injection):
//   * interrupted purge (crash mid-purge at the round, at the Cup, at the club) -> retry / next read completes it,
//     idempotently;
//   * concurrent observations (ranger sightings + contacts, scores) during and after withdrawal;
//   * TV / board refreshes during withdrawal, including a stale tracking-number assignment;
//   * in-flight data requests (board, TV, reports) that started before a withdrawal;
//   * stale operations (score-time stamps captured at an old epoch, GPS stamps after sharing stopped) never recreate
//     withdrawn observations, even after the round is shared again;
//   * public payload stays minimal; score timing is never presented as a measurement.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/cid_consent_routes_test.mjs
import { seedCourse } from "./_seed.mjs";
import mfpkg from "miniflare";
import { createHash, createHmac } from "node:crypto";
// [INTEL-NAV] shared projections reach staff under a per-club alias, never their code (the code opens the event).
// [INTEL8] staff aliases are HMAC(club key, code); the club key lives in that club's Org DO (worker-internal), so the
// test reads it there once (loadAL) — it cannot be computed from the code and club id any more.
const ALK = {};
const AL = (o, c) => { if (!ALK[o]) throw new Error("alias key not loaded for " + o); return "S" + createHmac("sha256", Buffer.from(ALK[o], "hex")).update(`pace-alias:${String(c).toUpperCase()}`).digest("hex").slice(0, 10).toUpperCase(); };
const AL_LEGACY = (o, c) => "S" + createHash("sha256").update(`pace-alias:${o}:${String(c).toUpperCase()}`).digest("hex").slice(0, 10).toUpperCase();
const loadAL = async (o) => { const NS = await mf.getDurableObjectNamespace("ORG"); ALK[o] = (await (await NS.get(NS.idFromName(o)).fetch("https://do/alias-key", { method: "POST" })).json()).key; };
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1", PLATFORM_OWNERS: "" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `198.19.${Math.floor(++ip / 250) % 250}.${ip % 250 + 1}`;
const post = (p, a, b, extra = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip(), ...extra }, body: JSON.stringify(b || {}) });
const get = (p, a, extra = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip(), ...extra } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
async function sock(path, ident, add) {
  const res = await mf.dispatchFetch(`${base}${path}`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { const m = inbox.find(pred); if (m) return m; await sleep(15); } return null; };
  if (add) {
    ws.send(JSON.stringify({ type: "addPlayer", id: add.id, name: add.name, hcp: 10, group: add.group }));
    const sess = await waitFor((m) => m.type === "session" && m.pid === add.id);
    ws.send(JSON.stringify({ type: "identify", pid: add.id, sk: sess?.sk, rid: 1 }));
    await waitFor((m) => m.type === "identified" || m.type === "state");
  } else if (ident) { ws.send(JSON.stringify({ type: "identify", ...ident, rid: 1 })); await waitFor((m) => m.type === "identified" || m.type === "state"); }
  return { ws, inbox, waitFor };
}

console.log("WS-CID consent hardening (full worker, failure injection)");
const A = await acct("Owner");
const org = (await J(await post("/api/org/create", A, { name: "Lakeside" }))).orgId;
await loadAL(org); // [INTEL8]
const P = await member(org, A, "proshop"), V = await member(org, A, "viewer");
await post(`/api/org/${org}/pace-settings`, A, { acceptShared: true });
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5];
const course = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 }));
const board = async (h = {}) => J(await get(`/api/org/${org}/board`, A, h));
const ORGNS = await mf.getDurableObjectNamespace("ORG"), ostub = ORGNS.get(ORGNS.idFromName(org));
const GR = await mf.getDurableObjectNamespace("GOLF_ROUND"), CE = await mf.getDurableObjectNamespace("CUP_EVENT");
const progress = async (code) => J(await GR.get(GR.idFromName(code)).fetch("https://do/progress"));
const audit = async () => (await J(await ostub.fetch("https://do/ranger-audit", { headers: { "x-actor": A.id } }))).audit || [];
const clubHas = (b, code) => ["ranger", "seen", "tv"].some((k) => Object.keys(b[k] || {}).some((x) => x.startsWith(code + ":") || x.startsWith(AL(org, code) + ":")));

// Everyday round with two groups (two prog: keys), shared with the club.
await seedCourse(mf, { name: "Lakeside", lat: 44.1, lng: -88.2, holes: course });
const rr = await J(await post("/api/round", null, { name: "Weekend", courseName: "Lakeside", lat: 44.1, lng: -88.2, course, players: [{ id: "pS", name: "Sam Smith", hcp: 8, group: "1" }, { id: "pT", name: "Tia Tan", hcp: 9, group: "2" }] }));
const RC = rr.code, HOST = rr.adminToken;
const host = await sock(`/api/round/${RC}/connect`, { pid: "pS", token: HOST });
const seed = async () => {
  ok((await J(await post(`/api/round/${RC}/pace-share`, null, { orgId: org, token: HOST }))).ok, "host shares the round");
  host.ws.send(JSON.stringify({ type: "score", playerId: "pS", hole: 1, strokes: 5 }));
  host.ws.send(JSON.stringify({ type: "score", playerId: "pT", hole: 1, strokes: 4 }));
  await sleep(200);
  await post(`/api/org/${org}/ranger`, P, { code: RC, group: "1", action: "contacted" });
  await post(`/api/org/${org}/ranger`, P, { code: RC, group: "1", action: "seen", hole: 2 });
  const b = await board();
  return b;
};

// ======== 1. Interrupted purge at the ROUND, then retry ========
let b = await seed();
ok(Object.keys((await progress(RC)).groups).length === 2 && clubHas(b, RC), "seeded: two groups stamped; club holds a mark, a sighting and tracking numbers");
host.ws.send(JSON.stringify({ type: "__test_purge_crash", after: 1 }));
await host.waitFor((m) => m.type === "__test_ok");
let r = await J(await post(`/api/round/${RC}/pace-share`, null, { orgId: org, token: HOST, on: false }));
ok(!r.ok, `failure injected: the round's purge crashed after deleting one of two stamp records (${r.s})`);
// The consent record went first (atomically with the tombstone): nothing new may be recorded, the board drops it
host.ws.send(JSON.stringify({ type: "score", playerId: "pS", hole: 2, strokes: 4 }));
await sleep(150);
b = await board();
ok(!b.rounds.some((x) => x.code === AL(org, RC)), "after the crash the round is already off the board (its consent record is gone)");
let pr = await progress(RC);
ok(pr.ok && Object.keys(pr.groups).length === 0 && !pr.attach && pr.epoch >= 1, `the next read completed the interrupted purge (no stamps, epoch ${pr.epoch})`);
// Club side was never reached by the crashed request: the board read self-heals it (background withdrawal)
await sleep(200);
b = await board();
ok(!clubHas(b, RC), "self-heal: the club-side mark, sighting and tracking numbers were withdrawn after the round reported no consent");
ok(!JSON.stringify(await audit()).includes(RC), "self-heal: audit rows de-identified");
r = await J(await post(`/api/round/${RC}/pace-share`, null, { orgId: org, token: HOST, on: false }));
ok(r.ok && r.shared === false, "retrying the withdrawal succeeds (idempotent)");
r = await J(await post(`/api/round/${RC}/pace-share`, null, { orgId: org, token: HOST, on: false }));
ok(r.ok && Object.keys((await progress(RC)).groups).length === 0, "and a second retry is harmless");

// ======== 2. Interrupted purge at the CLUB, then retry / next read ========
b = await seed();
const tvNo = b.tv[`${AL(org, RC)}:1`];
ok(tvNo > 0 && clubHas(b, RC), `re-shared: tracking number ${tvNo}, mark and sighting present`);
let cr = await ostub.fetch("https://do/pace-link-remove", { method: "POST", headers: { "content-type": "application/json", "x-test-crash-after": "2" }, body: JSON.stringify({ code: RC }) }).catch((e) => ({ status: 500 }));
ok(cr.status !== 200, "failure injected: the club purge crashed after two of four steps (marks, sightings done; audit, tracking numbers not)");
// While pending: every write path refuses the code
let rs = await J(await post(`/api/org/${org}/ranger`, P, { code: RC, group: "1", action: "seen", hole: 3 }));
ok(!rs.ok && (rs.s === 404 || rs.s === 410), `a sighting during the interrupted withdrawal is refused (${rs.s} ${rs.error})`);
rs = await J(await post(`/api/org/${org}/ranger`, P, { code: RC, group: "1", action: "contacted" }));
ok(!rs.ok, "a contact mark is refused too");
let ta = await J(await ostub.fetch("https://do/tv-assign", { method: "POST", body: JSON.stringify({ keys: [{ k: `${AL(org, RC)}:1`, act: Date.now() }, { k: `${AL(org, RC)}:2`, act: Date.now() }] }) }));
ok(ta.ok && !Object.keys(ta.map).some((k) => k.startsWith(RC)), "a stale tracking-number assignment for the withdrawn round is dropped");
// Next board read completes the purge
b = await board();
ok(!clubHas(b, RC) && !JSON.stringify(await audit()).includes(RC), "the next board read completed the purge (audit de-identified, numbers tombstoned)");
// The round still holds its consent (only the club side ran): the full retry completes everything
r = await J(await post(`/api/round/${RC}/pace-share`, null, { orgId: org, token: HOST, on: false }));
ok(r.ok && Object.keys((await progress(RC)).groups).length === 0 && !(await progress(RC)).attach, "the host's retry completes the withdrawal at the round");
b = await board();
ok(!Object.values(b.tv || {}).includes(tvNo), "the withdrawn group's number is not handed out again (tombstoned)");

// Staff-removal path: crash mid-purge, link already gone on retry, retry still reports `removed` and detaches
b = await seed();
cr = await ostub.fetch("https://do/pace-links", { method: "POST", headers: { "content-type": "application/json", "x-actor": P.id, "x-test-crash-after": "1" }, body: JSON.stringify({ code: RC }) }).catch(() => ({ status: 500 }));
ok(cr.status !== 200, "failure injected: staff removal crashed mid-purge (round not yet detached)");
r = await J(await post(`/api/org/${org}/pace-links`, P, { code: RC }));
ok(r.ok && r.removed?.code === AL(org, RC), "staff retry: the link is already gone but the retry still completes and reports the removal");
pr = await progress(RC);
ok(!pr.attach && Object.keys(pr.groups).length === 0, "staff retry detached the round and its stamps");

// ======== 3. Concurrent observations, scores, TV / board refreshes during and after withdrawal ========
const TVK = (await J(await post(`/api/org/${org}/tv-key`, P, {}))).key;
for (let round = 0; round < 3; round++) {
  await seed();
  const ops = [];
  for (let i = 0; i < 8; i++) {
    ops.push(post(`/api/org/${org}/ranger`, P, { code: RC, group: String(1 + (i % 2)), action: i % 2 ? "contacted" : "seen", hole: 1 + (i % 9) }));
    ops.push(get(`/api/org/${org}/board`, A));
    ops.push(get(`/api/org/${org}/tv`, null, { "x-tv-key": TVK }));
    host.ws.send(JSON.stringify({ type: "score", playerId: i % 2 ? "pT" : "pS", hole: 2 + (i % 7), strokes: 4 }));
    if (i === 3) ops.push(post(`/api/round/${RC}/pace-share`, null, { orgId: org, token: HOST, on: false }));
  }
  await Promise.all(ops.map((p) => p.then((x) => x.text()).catch(() => null)));
  await sleep(250);
  b = await board();
  pr = await progress(RC);
  ok(!b.rounds.some((x) => x.code === AL(org, RC)) && !clubHas(b, RC), `burst ${round + 1}: after the dust settles the club holds no mark, sighting or tracking number for the withdrawn round`);
  ok(!pr.attach && Object.keys(pr.groups).length === 0, `burst ${round + 1}: the round holds no stamps (scores racing the withdrawal were purged or refused)`);
  ok(!JSON.stringify(await audit()).includes(RC), `burst ${round + 1}: no audit row names the round`);
  // after the withdrawal
  host.ws.send(JSON.stringify({ type: "score", playerId: "pS", hole: 9, strokes: 4 }));
  rs = await J(await post(`/api/org/${org}/ranger`, P, { code: RC, group: "1", action: "seen", hole: 4 }));
  await sleep(120);
  ok(!rs.ok && Object.keys((await progress(RC)).groups).length === 0, `burst ${round + 1}: observations after the withdrawal are refused and nothing is stamped`);
  const tv = await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": TVK }));
  ok(tv.ok && tv.rows.every((x) => Object.keys(x).sort().join() === "est,hole,kind,no,pace,status,thru"), `burst ${round + 1}: public TV payload stays minimal`);
}

// ======== 4. Stale operations at an OLD epoch never recreate stamps (round, Cup, GPS) ========
await seed();
const E = (await progress(RC)).epoch;
r = await J(await post(`/api/round/${RC}/pace-share`, null, { orgId: org, token: HOST, on: false }));
ok(r.ok && (await progress(RC)).epoch === E + 1, `withdrawal bumps the round's durable epoch (${E} -> ${E + 1})`);
host.ws.send(JSON.stringify({ type: "__test_stale_stamp", pid: "pS", hole: 5, epoch: E }));
await host.waitFor((m) => m.type === "__test_ok"); await sleep(50);
ok(Object.keys((await progress(RC)).groups).length === 0, "a score-time stamp captured before the withdrawal is dropped");
ok((await J(await post(`/api/round/${RC}/pace-share`, null, { orgId: org, token: HOST }))).ok, "host shares again (new consent period)");
host.inbox.length = 0;
host.ws.send(JSON.stringify({ type: "__test_stale_stamp", pid: "pS", hole: 6, epoch: E }));
await host.waitFor((m) => m.type === "__test_ok"); await sleep(50);
ok(Object.keys((await progress(RC)).groups).length === 0, "even after re-sharing, the stale stamp from the earlier consent period is dropped");
host.ws.send(JSON.stringify({ type: "score", playerId: "pS", hole: 7, strokes: 4 }));
await sleep(150);
pr = await progress(RC);
ok(pr.groups["1"]?.h?.["7"]?.s > 0 && !pr.groups["1"]?.h?.["6"], "a fresh score in the new consent period is stamped normally");
await J(await post(`/api/round/${RC}/pace-share`, null, { orgId: org, token: HOST, on: false }));

// GPS stamps (outing): a fix sent under a sharing generation that has since been withdrawn is dropped
const oc = (await J(await post(`/api/org/${org}/outing`, A, { name: "Member Outing", courseName: "Lakeside", lat: 44.1, lng: -88.2, course, players: [] }))).code;
ok(typeof oc === "string", "the outing exists");
await post(`/api/org/${org}/outing/${oc}/schedule`, A, { startsAt: Date.now() - 30 * 60000, tz: "America/Chicago" });
const amy = await sock(`/api/round/${oc}/connect`, null, { id: "pAmy", name: "Amy Lee", group: "1" });
amy.ws.send(JSON.stringify({ type: "shareStart", id: "pAmy", op: "s1" }));
const ack = await amy.waitFor((m) => m.type === "shareAck");
amy.ws.send(JSON.stringify({ type: "posClear", id: "pAmy", op: "c1", gen: ack?.gen }));
await amy.waitFor((m) => m.type === "clearAck");
amy.ws.send(JSON.stringify({ type: "__test_stale_stamp", gps: true, pid: "pAmy", gen: ack?.gen, group: "1", hole: 3 }));
await amy.waitFor((m) => m.type === "__test_ok"); await sleep(50);
ok(!(await progress(oc)).groups?.["1"]?.h?.["3"]?.gf, "a GPS arrival stamp from before the golfer stopped sharing is dropped");
amy.ws.send(JSON.stringify({ type: "shareStart", id: "pAmy", op: "s2" }));
const ack2 = await amy.waitFor((m) => m.type === "shareAck" && m.op === "s2");
amy.inbox.length = 0;
amy.ws.send(JSON.stringify({ type: "__test_stale_stamp", gps: true, pid: "pAmy", gen: ack?.gen, group: "1", hole: 4 }));
await amy.waitFor((m) => m.type === "__test_ok"); await sleep(50);
ok(!(await progress(oc)).groups?.["1"]?.h?.["4"]?.gf, "... and stays dropped after she shares again (old generation)");
amy.inbox.length = 0;
amy.ws.send(JSON.stringify({ type: "__test_stale_stamp", gps: true, pid: "pAmy", gen: ack2?.gen, group: "1", hole: 5 }));
await amy.waitFor((m) => m.type === "__test_ok"); await sleep(50);
ok((await progress(oc)).groups?.["1"]?.h?.["5"]?.gf > 0, "a fix under the current generation is stamped");

// Ryder Cup: crash mid-purge + stale stamp at an old epoch
const CREATOR = await acct("Cup Creator"); // P10-A: creating a Cup requires a signed-in account
const cc = await J(await post("/api/cup/create", CREATOR, { name: "Club Cup", course: { name: "Lakeside", lat: 44.1, lng: -88.2, holes: course }, roster: [{ id: "a1", name: "Ann", hcp: 5, team: "A" }, { id: "b1", name: "Bob", hcp: 6, team: "B" }, { id: "a2", name: "Al", hcp: 7, team: "A" }, { id: "b2", name: "Bea", hcp: 8, team: "B" }] }));
const CUPC = cc.code, CTOK = cc.adminToken;
const cws = await sock(`/api/cup/${CUPC}/connect`);
const last = () => [...cws.inbox].reverse().find((m) => m.type === "state")?.state;
// (each step waits for the Cup's own answer: a busy runner takes longer than any fixed pause)
const cupSays = (f) => cws.waitFor((m) => m.type === "state" && f(m.state), 15000);
await cupSays((s) => !!s);
cws.ws.send(JSON.stringify({ type: "sessionAdd", token: CTOK, name: "Singles", format: "singles" })); await cupSays((s) => s.sessions?.length === 1);
const sessId = last()?.sessions?.[0]?.id;
cws.ws.send(JSON.stringify({ type: "matchAdd", token: CTOK, sessionId: sessId, sideA: ["a1"], sideB: ["b1"] })); await cupSays((s) => s.matches?.length === 1);
cws.ws.send(JSON.stringify({ type: "matchAdd", token: CTOK, sessionId: sessId, sideA: ["a2"], sideB: ["b2"] })); await cupSays((s) => s.matches?.length === 2);
const [m1, m2] = (last()?.matches || []).map((m) => m.id);
ok(m1 && m2, "Cup has two matches");
ok((await J(await post(`/api/cup/${CUPC}/pace-share`, null, { orgId: org, token: CTOK }))).ok, "commissioner shares the Cup");
cws.ws.send(JSON.stringify({ type: "score", token: CTOK, matchId: m1, slot: "a1", hole: 0, value: 4, reqId: "q1" }));
cws.ws.send(JSON.stringify({ type: "score", token: CTOK, matchId: m2, slot: "a2", hole: 0, value: 4, reqId: "q2" }));
await sleep(250);
const cstub = CE.get(CE.idFromName(CUPC));
const cprog = async () => J(await cstub.fetch("https://do/pace-progress"));
let cp = await cprog(); for (let i = 0; i < 100 && Object.keys(cp.progress || {}).length < 2; i++) { await sleep(100); cp = await cprog(); }
ok(Object.keys(cp.progress).length === 2 && cp.attach?.orgId === org, "two matches stamped");
const CE0 = cp.epoch;
await cstub.fetch("https://do/__test_purge_crash", { method: "POST", body: JSON.stringify({ after: 1 }) });
r = await J(await post(`/api/cup/${CUPC}/pace-share`, null, { orgId: org, token: CTOK, on: false }));
ok(!r.ok, "failure injected: the Cup purge crashed after one of two stamp records");
cp = await cprog();
ok(!cp.attach && Object.keys(cp.progress).length === 0 && cp.epoch === CE0 + 1, "the next read completed the Cup purge (no attachment, no stamps)");
r = await J(await post(`/api/cup/${CUPC}/pace-share`, null, { orgId: org, token: CTOK, on: false }));
ok(r.ok, "retrying the Cup withdrawal succeeds");
await cstub.fetch("https://do/__test_stale_stamp", { method: "POST", body: JSON.stringify({ match: m1, hole: 3, epoch: CE0 }) });
ok(Object.keys((await cprog()).progress).length === 0, "a stale Cup stamp from the earlier epoch is dropped");
ok((await J(await post(`/api/cup/${CUPC}/pace-share`, null, { orgId: org, token: CTOK }))).ok, "commissioner shares again");
await cstub.fetch("https://do/__test_stale_stamp", { method: "POST", body: JSON.stringify({ match: m1, hole: 4, epoch: CE0 }) });
ok(Object.keys((await cprog()).progress).length === 0, "... still dropped after re-sharing");
cws.ws.send(JSON.stringify({ type: "score", token: CTOK, matchId: m1, slot: "b1", hole: 1, value: 4, reqId: "q3" }));
for (let i = 0; i < 100 && !((await cprog()).progress[m1]?.h?.["2"]?.s > 0); i++) await sleep(100);
ok((await cprog()).progress[m1]?.h?.["2"]?.s > 0, "a fresh Cup score in the new consent period is stamped");

// ======== 5. In-flight data requests: a withdrawal lands while a board / TV / report read is building ========
await seed();
b = await board();
ok(b.rounds.some((x) => x.code === AL(org, RC)), "control: the shared round is on the board");
b = await board({ "x-test-midflight-withdraw": RC });
ok(b.ok && !b.rounds.some((x) => x.code === AL(org, RC)), "board: a withdrawal that lands mid-read is honoured in the same response");
ok(!Object.keys(b.tv || {}).some((k) => k.startsWith(AL(org, RC) + ":")), "board: no tracking number assigned for it in that response");
await seed();
const tvC = await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": TVK }));
const tvM = await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": TVK, "x-test-midflight-withdraw": RC }));
ok(tvC.rows.length > tvM.rows.length, `public TV: the group withdrawn mid-read is left out (${tvC.rows.length} -> ${tvM.rows.length})`);
await seed();
let rp = await J(await get(`/api/org/${org}/reports?days=7`, V));
ok(rp.report.events.some((e) => e.code === AL(org, RC)), "control: the shared round is in reports");
rp = await J(await get(`/api/org/${org}/reports?days=7`, V, { "x-test-midflight-withdraw": RC }));
ok(rp.ok && !rp.report.events.some((e) => e.code === AL(org, RC)), "reports: a withdrawal mid-read is honoured in the same response");
ok(!/measured playing|measured waiting/i.test(JSON.stringify(rp)), "reports never call score timing measured");
// seam is TEST_MODE-only
const prodMf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k" }, durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await prodMf.ready;
const pons = await prodMf.getDurableObjectNamespace("ORG");
const pst = pons.get(pons.idFromName("x"));
await pst.fetch("https://do/init", { method: "POST", body: JSON.stringify({ orgId: "x", ownerAccountId: "o" }) });
const pr0 = await pst.fetch("https://do/pace-link-remove", { method: "POST", headers: { "x-test-crash-after": "1" }, body: JSON.stringify({ code: "ABCDEF" }) });
ok(pr0.status === 200, "without TEST_MODE the crash seam is inert");
await prodMf.dispose();

for (const s of [host, amy, cws]) { try { s.ws.close(); } catch { /* */ } }
await mf.dispose();
console.log(`WS-CID consent routes: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
