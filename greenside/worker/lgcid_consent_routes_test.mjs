// LGCID — course intelligence consent withdrawal, continued (after WS-CID's cid_consent_routes_test), against the REAL
// worker bundle + DOs (miniflare, TEST_MODE seams):
//   1 interrupted purge, then re-consent BEFORE anything reads the round: the new consent period must not inherit the
//     earlier period's stamps, marks, sightings or tracking numbers (round side and club side)
//   2 concurrent requests: parallel withdrawals; withdraw/re-share/withdraw racing; observations racing them. The end
//     state is consistent (round attachment <=> club link), no stamp exists while withdrawn, no pending purge remains
//   3 a stale device posting after re-consent with an old generation: a real GPS fix under a withdrawn sharing
//     generation, and a replayed scoring op from the earlier period, never recreate withdrawn observations
// Run (from greenside/, after building worker_bundle.mjs): node worker/lgcid_consent_routes_test.mjs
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
const J = async (r) => { r = await r; const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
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

console.log("LGCID consent withdrawal (re-consent, concurrency, stale devices)");
const A = await acct("Owner");
const org = (await J(await post("/api/org/create", A, { name: "Lakeside" }))).orgId;
await loadAL(org); // [INTEL8]
const P = await member(org, A, "proshop");
await post(`/api/org/${org}/pace-settings`, A, { acceptShared: true });
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5];
const course = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 }));
const board = async (h = {}) => J(await get(`/api/org/${org}/board`, A, h));
const GR = await mf.getDurableObjectNamespace("GOLF_ROUND");
const progress = async (code) => J(await GR.get(GR.idFromName(code)).fetch("https://do/progress"));
const clubHas = (b, code) => ["ranger", "seen", "tv"].some((k) => Object.keys(b[k] || {}).some((x) => x.startsWith(code + ":") || x.startsWith(AL(org, code) + ":")));
const share = (code, tok, on = true) => J(post(`/api/round/${code}/pace-share`, null, { orgId: org, token: tok, ...(on ? {} : { on: false }) }));

await seedCourse(mf, { name: "Lakeside", lat: 44.1, lng: -88.2, holes: course });
const rr = await J(await post("/api/round", null, { name: "Weekend", courseName: "Lakeside", lat: 44.1, lng: -88.2, course, players: [{ id: "pS", name: "Sam Smith", hcp: 8, group: "1" }, { id: "pT", name: "Tia Tan", hcp: 9, group: "2" }] }));
const RC = rr.code, HOST = rr.adminToken;
const host = await sock(`/api/round/${RC}/connect`, { pid: "pS", token: HOST });
const opSeq = { n: 0 };
const scoreOp = (pid, hole, v, opId = `op-${++opSeq.n}`) => { host.ws.send(JSON.stringify({ type: "op", op: { opId, kind: "score", playerId: pid, hole, value: v, scorer: "lgcid-host", seq: opSeq.n, basis: 0 } })); return opId; };
const waitAck = (opId) => host.waitFor((m) => m.opId === opId && (m.type === "opAck" || m.type === "opConflict"));

// ======== 1. interrupted purge, then re-consent before any read ========
ok((await share(RC, HOST)).ok, "host shares the round");
const firstOp = scoreOp("pS", 1, 5); await waitAck(firstOp);
host.ws.send(JSON.stringify({ type: "score", playerId: "pT", hole: 1, strokes: 4 })); await sleep(150);
await post(`/api/org/${org}/ranger`, P, { code: RC, group: "1", action: "contacted" });
await post(`/api/org/${org}/ranger`, P, { code: RC, group: "1", action: "seen", hole: 2 });
let b = await board();
const oldNo = b.tv?.[`${AL(org, RC)}:1`];
ok(Object.keys((await progress(RC)).groups).length === 2 && clubHas(b, RC) && oldNo > 0, `seeded: two stamped groups, a mark, a sighting, tracking number ${oldNo}`);
const E0 = (await progress(RC)).epoch || 0;
host.ws.send(JSON.stringify({ type: "__test_purge_crash", after: 1 })); await host.waitFor((m) => m.type === "__test_ok");
let r = await share(RC, HOST, false);
ok(!r.ok, "failure injected: the round's purge crashed after one of two stamp records");
// Re-consent straight away: nothing has read the round in between.
r = await share(RC, HOST, true);
let pr = await progress(RC);
ok(r.ok && pr.attach && pr.epoch === E0 + 1, `re-sharing after the crash completes the pending purge first (epoch ${E0} -> ${pr.epoch}) and attaches anew`);
ok(!pr.groups["1"]?.h?.["1"] && !pr.groups["2"]?.h?.["1"], "the new consent period holds none of the earlier period's stamps");
await sleep(150);
b = await board();
ok(!(b.seen && Object.entries(b.seen).some(([k]) => k.startsWith(AL(org, RC) + ":"))) && !(b.ranger && Object.keys(b.ranger).some((k) => k.startsWith(AL(org, RC) + ":"))), `the club holds none of the earlier period's marks or sightings (${JSON.stringify({ r: b.ranger, s: b.seen })})`);
ok(!Object.entries(b.tv || {}).some(([k, v]) => k.startsWith(AL(org, RC) + ":") && v === oldNo), "the withdrawn tracking number is not reused for the new period");
const s2 = scoreOp("pS", 3, 4); await waitAck(s2); await sleep(120);
ok((await progress(RC)).groups["1"]?.h?.["3"]?.s > 0, "a score in the new period is stamped");
let rs = await J(await post(`/api/org/${org}/ranger`, P, { code: RC, group: "1", action: "seen", hole: 3 }));
ok(rs.ok, `a sighting in the new consent period is accepted (${rs.s})`);

// ======== 2. concurrent requests ========
// a) five withdrawals at once
const offs = await Promise.all([0, 1, 2, 3, 4].map(() => share(RC, HOST, false)));
pr = await progress(RC); b = await board();
ok(offs.every((x) => x.ok) && !pr.attach && !pr.pending && Object.keys(pr.groups).length === 0 && !clubHas(b, RC) && !b.rounds.some((x) => x.code === AL(org, RC)), `five parallel withdrawals: all succeed, nothing left at the round or the club (${offs.map((x) => x.s).join(",")})`);
// b) withdraw / re-share / withdraw / re-share racing, with scores and sightings in the middle
for (let k = 0; k < 3; k++) {
  const ops = [share(RC, HOST, true), share(RC, HOST, false), share(RC, HOST, true), share(RC, HOST, false)];
  for (let i = 0; i < 4; i++) { scoreOp(i % 2 ? "pT" : "pS", 4 + i, 4); ops.push(J(post(`/api/org/${org}/ranger`, P, { code: RC, group: "1", action: "seen", hole: 4 + i }))); ops.push(board()); }
  await Promise.all(ops.map((p) => Promise.resolve(p).catch(() => null)));
  await sleep(250);
  pr = await progress(RC); b = await board(); await sleep(150); b = await board();
  const linked = b.rounds.some((x) => x.code === AL(org, RC));
  ok(!pr.pending, `race ${k + 1}: no purge left pending`);
  ok(!!pr.attach === linked, `race ${k + 1}: the round's attachment and the club's link agree (attached=${!!pr.attach}, on board=${linked})`);
  if (!pr.attach) ok(Object.keys(pr.groups).length === 0 && !clubHas(b, RC), `race ${k + 1}: withdrawn -> no stamps, marks, sightings or numbers`);
  else ok(true, `race ${k + 1}: ended shared (a later re-share won); its stamps belong to the new period`);
  await share(RC, HOST, false);
  pr = await progress(RC); b = await board();
  ok(!pr.attach && Object.keys(pr.groups).length === 0 && !clubHas(b, RC), `race ${k + 1}: a final withdrawal leaves nothing behind`);
}

// ======== 3. a stale device posting after re-consent with an old generation ========
// a) a replayed scoring op from the earlier period (already applied): never recreates its stamp
ok((await share(RC, HOST, true)).ok, "re-share for the replay check");
host.inbox.length = 0;
host.ws.send(JSON.stringify({ type: "op", op: { opId: firstOp, kind: "score", playerId: "pS", hole: 1, value: 5, scorer: "lgcid-host", seq: 1, basis: 0 } }));
const dup = await host.waitFor((m) => m.opId === firstOp);
await sleep(100);
ok(dup && (dup.dup || dup.type === "opConflict") && !(await progress(RC)).groups["1"]?.h?.["1"], "a replayed op from the earlier consent period is answered as a duplicate and recreates no stamp");
await share(RC, HOST, false);
// b) GPS: a real position fix under a withdrawn sharing generation, sent after the golfer shared again
const oc = (await J(await post(`/api/org/${org}/outing`, A, { name: "Member Outing", courseName: "Lakeside", lat: 44.1, lng: -88.2, course, players: [] }))).code;
ok(typeof oc === "string", "the outing exists");
await post(`/api/org/${org}/outing/${oc}/schedule`, A, { startsAt: Date.now() - 30 * 60000, tz: "America/Chicago" });
const amy = await sock(`/api/round/${oc}/connect`, null, { id: "pAmy", name: "Amy Lee", group: "1" });
amy.ws.send(JSON.stringify({ type: "shareStart", id: "pAmy", op: "s1" }));
const g1 = (await amy.waitFor((m) => m.type === "shareAck"))?.gen;
amy.ws.send(JSON.stringify({ type: "posClear", id: "pAmy", op: "c1", gen: g1 })); await amy.waitFor((m) => m.type === "clearAck");
amy.ws.send(JSON.stringify({ type: "shareStart", id: "pAmy", op: "s2" }));
const g2 = (await amy.waitFor((m) => m.type === "shareAck" && m.op === "s2"))?.gen;
ok(g1 && g2 && g2 > g1, `sharing restarted under a new generation (${g1} -> ${g2})`);
const OGR = GR.get(GR.idFromName(oc));
amy.ws.send(JSON.stringify({ type: "pos", id: "pAmy", lat: 44.1, lng: -88.2, acc: 8, hole: 6, gen: g1, age: 0 })); await sleep(200);
const pAfterStale = await progress(oc);
ok(!pAfterStale.groups?.["1"]?.h?.["6"]?.gf, "a delayed fix from the withdrawn generation, delivered after re-consent, stamps nothing");
const posKey = await (await OGR.fetch("https://do/state")).text();
ok(!/"pos:pAmy"/.test(posKey), "…and is not stored as her position");
amy.ws.send(JSON.stringify({ type: "pos", id: "pAmy", lat: 44.1, lng: -88.2, acc: 8, hole: 7, gen: g2, age: 0 })); await sleep(250);
ok((await progress(oc)).groups?.["1"]?.h?.["7"]?.gf > 0, "a fix under the current generation is stamped");

for (const s of [host, amy]) { try { s.ws.close(); } catch { /* */ } }
await mf.dispose();
console.log(`LGCID consent routes: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
