// TOUR4 — tournament distributed-state integrity, second pass (real worker/index.ts + Organization + GolfRound parent
// and child round objects in workerd). Builds on worker/p0_tour_integrity_test.mjs (kept unchanged) and adds:
//   V  real Durable Object eviction (ctx.abort: memory, caches and locks dropped; rebuilt from storage) mid-flow
//   R  restrictions (DQ / withdraw / suspend) under eviction, hung / throwing / slow children, duplicate and
//      out-of-order acknowledgements, expired leases with the parent unavailable, and concurrent restrictions
//   E  completion / finalize with a hung child and an evicted parent: never a partially finalized result
//   K  commissioner corrections interleaved with restrictions on the same golfer, round and hole; one unfinished
//      correction at a time; Discard (audited, tombstoned against late writes); alarm-only finishing; concurrency
// Every check that matters asserts exact audit-row counts and official version numbers.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/tour4_integrity_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const LEASE = 1000, RETRY = 250, CALL = 500;
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.env.TOUR4_BUNDLE || (process.cwd() + "/worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1", TOUR_LEASE_MS: String(LEASE), TOUR_RETRY_MS: String(RETRY), TOUR_CALL_MS: String(CALL) },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const NS = await mf.getDurableObjectNamespace("GOLF_ROUND");
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const doPost = async (code, path, body) => { try { return await J(await NS.get(NS.idFromName(code)).fetch("https://do" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) })); } catch (e) { return { s: 0, error: "exception", msg: String(e?.message || e) }; } };
const raw = (code, keys, extra = {}) => doPost(code, "/tour/__test", { get: keys, ...extra });
const setFlag = (code, k, v) => doPost(code, "/tour/__test", { set: { [k]: v } });
const inst = async (code) => (await raw(code, [])).inst;
const evict = async (code) => { await doPost(code, "/tour/__test", { evict: true }); };
const childFault = (code, seg, mode, ms = 0, n = 1) => setFlag(code, "__tourChildFault", { seg, mode, ms, n });
const waitFor = async (fn, ms = 12000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await sleep(100); } return null; };

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };

async function connect(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; let closed = false;
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  ws.addEventListener("close", () => { closed = true; }); ws.addEventListener("error", () => { closed = true; });
  await sleep(20);
  const send = (o) => ws.send(JSON.stringify(o));
  const waitFor = async (pred, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; if (closed) return null; await sleep(10); } return null; };
  return { ws, inbox, send, waitFor, closed: () => closed, close: () => { try { ws.close(); } catch { /* */ } } };
}
async function scorer(code, pid, sk) { const c = await connect(code); c.send({ type: "identify", pid, sk, rid: 1 }); await c.waitFor((m) => m.type === "identified"); return c; }
const opScore = (player, hole, value, basis = 0) => ({ opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis });

console.log("TOUR4: tournament integrity under eviction, unavailable objects, late/duplicate acks and interleaved corrections");
const OWN = await acct("Sam Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Riverside CC" }))).orgId;
const MGR = await member(org, OWN, "manager");
const G = []; for (const n of ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Moss"]) G.push(await acct(n));
const startsAt = Date.now() + 2 * 3600000;
const cr = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Tour4 Classic", startsAt, course: COURSE, format: "gross", rounds: 3, laterRounds: [{ startsAt: startsAt + 86400000, course: COURSE }, { startsAt: startsAt + 2 * 86400000, course: COURSE }], checkin: "off", groupSize: 3 } }));
const CODE = cr.code, CODE2 = CODE + "R2", CODE3 = CODE + "R3";
// The parent's retry alarm re-delivers TOUR_RETRY_MS (250 ms here) after an interrupted delivery. A check that inspects
// the INTERRUPTED state holds the alarm first and releases it afterwards (TEST_MODE flag read by retryTourDeliveries),
// so what it reads does not depend on the test out-running the alarm on a slow host (see p0_tour_integrity_test.mjs).
const holdAlarm = (on) => setFlag(CODE, "__tourHoldAlarm", on ? true : null);
const adm = async (b, a = MGR) => { try { return await J(await post(`/api/org/${org}/tournament/${CODE}/admin`, a, b)); } catch (e) { return { s: 0, error: "exception" }; } };
const proj = async (n) => (await raw(CODE, [`tourProj:${n}`]))[`tourProj:${n}`];
const tour = async () => (await raw(CODE, ["tour"])).tour;
const audit = async () => (await raw(CODE, [], { audit: true })).audit || [];
const cnt = async (pred) => (await audit()).filter(pred).length;
const acked = async (n) => { const p = await proj(n); return p && p.ack === p.seq ? p : null; };
const waitAck = (n, ms) => waitFor(() => acked(n), ms);
const failPush = (n, on, mode = "before") => adm({ action: "__failChild", n, on, mode });
const consistent = async (code) => {
  const d = await raw(code, ["state", "tourChild"]); const st = d.state, c = d.tourChild;
  const pl = (c?.p?.players || []).every((q) => { const x = (st.players || []).find((y) => y.id === q.id); return x && x.hcp === q.hcp && String(x.group) === String(q.group); });
  return { ok: !!c && st.tourProjSeq === c.seq && st.tourRoundStatus === c.status && pl, st, c };
};

await adm({ action: "publish" });
const reg = []; for (let i = 0; i < 6; i++) reg.push((await J(await post(`/api/tournament/${CODE}/register`, G[i], { name: G[i].name, hcpIndex: 5 + i }))).pid);
const [A, B, C, D, E, F] = reg;
await adm({ action: "drawGroups" });
ok((await adm({ action: "start" })).ok, "3-round event started");
const sks = {};
async function fill(code) {
  const cs = {}; for (let i = 0; i < 6; i++) cs[reg[i]] = await scorer(code, reg[i], (await J(await post(`/api/tournament/${CODE}/play`, G[i], {}))).sk);
  for (const pid of reg) { const st = (await raw(code, ["state"])).state; for (let h = 1; h <= 18; h++) if (!(st.scores?.[pid]?.[h] >= 1)) { cs[pid].send({ type: "op", op: opScore(pid, h, PARS[h - 1], st.cellMeta?.[`score:${pid}:${h}`]?.rev || 0) }); } }
  await waitFor(async () => { const st = (await raw(code, ["state"])).state; return reg.every((p) => Object.keys(st.scores?.[p] || {}).length === 18); }, 15000);
  Object.values(cs).forEach((c) => c.close());
}
await fill(CODE);
ok((await adm({ action: "completeRound" })).ok, "round 1 complete");
let r = await adm({ action: "startRound" });
ok(r.ok && r.code === CODE2 && r.projection === "delivered", "round 2 started and confirmed");
for (let i = 0; i < 6; i++) sks[reg[i]] = (await J(await post(`/api/tournament/${CODE}/play`, G[i], {}))).sk;
let c2 = {};
const reconnect2 = async () => { Object.values(c2).forEach((c) => c.close()); c2 = {}; for (const pid of reg) c2[pid] = await scorer(CODE2, pid, sks[pid]); };
await reconnect2();
const used = {}; const nh = (pid) => (used[pid] = (used[pid] || 0) + 1);
// Score the golfer's next unused round-2 hole; reconnects once if the child object was replaced under the socket.
async function sc(pid, v = 4) {
  const h = nh(pid); const op = opScore(pid, h, v);
  for (let i = 0; i < 2; i++) {
    if (c2[pid].closed()) c2[pid] = await scorer(CODE2, pid, sks[pid]);
    c2[pid].send({ type: "op", op });
    const a = await c2[pid].waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId);
    if (a) return { ...a, h };
  }
  return { h };
}
const stored = async (pid, h) => (await raw(CODE2, ["state"])).state.scores?.[pid]?.[h] ?? null;
let ack = await sc(A);
ok(ack.applied === true, "round 2 scoring open");

// ================================================================ V. real eviction
{
  const p1 = await inst(CODE), c1 = await inst(CODE2);
  const t1 = await tour();
  await evict(CODE); await evict(CODE2);
  const p2 = await inst(CODE), c2i = await inst(CODE2);
  ok(p1 && p2 && p1 !== p2 && c1 && c2i && c1 !== c2i, "V1 eviction replaces the parent and the child instance (all in-memory fields dropped)");
  ok(JSON.stringify(await tour()) === JSON.stringify(t1) && (await consistent(CODE2)).ok, "V1 the record and the child's projection+state are rebuilt from storage unchanged");
  ack = await sc(A);
  ok(ack.applied === true && (await stored(A, ack.h)) === 4, "V1 scoring works on the fresh child instance (socket reconnected)");
}

// ================================================================ R. restrictions
// R1 parent evicted after the DQ was delivered, before the ack was persisted
{
  const p1 = await inst(CODE); const n0 = await cnt((x) => x.action === "entry-status" && x.detail?.pid === A && x.detail?.to === "dq");
  await holdAlarm(true);
  await setFlag(CODE, "__tourCrashAt", "fanout-afterDeliver!evict");
  r = await adm({ action: "status", pid: A, status: "dq", reason: "Signed for a wrong score" });
  const t = await tour(); const pp = await proj(2);
  await holdAlarm(false);
  ok(r.s !== 200 && (await inst(CODE)) !== p1 && t.entries[A].status === "dq" && pp.ack < pp.seq, "R1 parent evicted mid fan-out: DQ durable on the rebuilt instance, still pending (ack never persisted)");
  ok((await cnt((x) => x.action === "entry-status" && x.detail?.pid === A && x.detail?.to === "dq")) === n0 + 1, "R1 exactly one audit row for the DQ");
  ack = await sc(A);
  ok(ack.applied === false && ack.error === "entry-dq" && (await stored(A, ack.h)) == null, "R1 the child enforces it");
  ok(!!(await waitAck(2)), "R1 the alarm on the fresh instance confirms it (no organizer action)");
  r = await adm({ action: "status", pid: A, status: "active", reason: "Overturned" });
  ok(r.ok && r.gate.confirmed.includes(2), "R1 reinstated");
}
// R2 parent evicted after commit with the push failing: the child learns the withdrawal through verification
{
  await failPush(2, true);
  await setFlag(CODE, "__tourCrashAt", "fanout-afterDeliver!evict");
  r = await adm({ action: "status", pid: B, status: "wd", reason: "Injury" });
  const pp = await proj(2);
  ok(r.s !== 200 && (await tour()).entries[B].status === "wd" && pp.ack < pp.seq && (await raw(CODE2, ["tourChild"])).tourChild.seq < pp.seq, "R2 WD committed, not delivered, parent evicted");
  await sleep(LEASE + 100);
  ack = await sc(B);
  ok(ack.applied === false && ack.error === "entry-wd" && !ack.transient && (await stored(B, ack.h)) == null, "R2 after the lease the child verifies with the rebuilt parent and refuses for good");
  await failPush(2, false);
  ok(!!(await waitAck(2)), "R2 alarm confirms once the child is reachable");
  ok((await adm({ action: "status", pid: B, status: "active", reason: "Recovered" })).ok, "R2 reinstated");
}
// R3 child evicted in the middle of applying a projection
{
  const before = await consistent(CODE2); const c1 = await inst(CODE2);
  await holdAlarm(true);
  await setFlag(CODE2, "__tourCrashApply", "evictBeforePut");
  r = await adm({ action: "status", pid: C, status: "wd", reason: "Unwell" });
  const pp = await proj(2); const mid = await consistent(CODE2);
  await holdAlarm(false);
  ok(r.ok && r.gate.pending.includes(2) && /child-/.test(pp.lastErr || "") && (await inst(CODE2)) !== c1, "R3 child evicted mid-apply: parent sees it unreachable, change pending");
  ok(mid.ok && mid.c.seq === before.c.seq && mid.st.tourProjSeq === before.st.tourProjSeq, "R3 nothing half-applied: the rebuilt child holds the previous version, consistent");
  ok(!!(await waitAck(2)), "R3 alarm re-delivers to the fresh child");
  const k = await consistent(CODE2);
  ack = await sc(C);
  ok(k.ok && k.c.seq === pp.seq && k.c.entries[C].ok === false && ack.applied === false && ack.error === "entry-wd", "R3 applied once, consistent, enforced");
  ok((await adm({ action: "status", pid: C, status: "active", reason: "Feeling better" })).ok, "R3 reinstated");
}
// R4 scoring on a freshly rebuilt child, inside and after the lease
{
  await evict(CODE2);
  ack = await sc(A);
  ok(ack.applied === true, "R4 fresh child, valid lease: score accepted");
  await sleep(LEASE + 100); await evict(CODE2);
  ack = await sc(D);
  const k = await consistent(CODE2);
  ok(ack.applied === true && (await stored(D, ack.h)) === 4 && k.ok, "R4 fresh child, expired lease: verified with the parent, score stored, state consistent");
}
// R5 delivery that hangs (applied, answer late): pending until a verified echo, never re-applied
{
  await childFault(CODE2, "project", "hang", 1200);
  const t0 = Date.now();
  r = await adm({ action: "suspend", reason: "Lightning" });
  const el = Date.now() - t0; const pp = await proj(2); const k = await consistent(CODE2);
  ok(r.ok && el < 1100 && r.gate.pending.includes(2) && !r.gate.confirmed.includes(2), `R5 hung child: the parent stops waiting after the call bound (${el} ms) and reports it pending`);
  ok(k.ok && k.c.seq === pp.seq && k.c.status === "suspended", "R5 the child did apply it (consistent)");
  const a5 = k.c.appliedAt;
  ok(!!(await waitAck(2)) && (await raw(CODE2, ["tourChild"])).tourChild.appliedAt === a5, "R5 the alarm's redelivery is acknowledged without re-applying");
  ack = await sc(A);
  ok(ack.applied === false && ack.error === "tournament-suspended", "R5 suspension enforced");
  ok((await adm({ action: "resume" })).ok && !!(await waitAck(2)), "R5 resumed");
}
// R6 an OLD delivery that arrives after a newer one; R7 the same version acknowledged twice
{
  const nDq = await cnt((x) => x.action === "entry-status" && x.detail?.pid === D && x.detail?.to === "dq");
  const nSu = await cnt((x) => x.action === "suspended");
  await childFault(CODE2, "project", "delay", 1600);
  const t0 = Date.now();
  r = await adm({ action: "status", pid: D, status: "dq", reason: "Wrong ball" });
  const vOld = (await proj(2)).seq;
  ok(r.ok && r.gate.pending.includes(2), "R6 DQ v" + vOld + " sent, the request is slow to arrive: pending");
  r = await adm({ action: "suspend", reason: "Darkness" });
  const pp = await proj(2);
  const k1 = await consistent(CODE2);
  ok(r.ok && pp.seq > vOld && pp.ack === pp.seq && k1.ok && k1.c.seq === pp.seq, "R6 the newer suspension v" + pp.seq + " is applied and acknowledged first");
  await sleep(Math.max(0, 1600 - (Date.now() - t0)) + 300);
  const k2 = await consistent(CODE2);
  ok(k2.ok && k2.c.seq === pp.seq && k2.c.appliedAt === k1.c.appliedAt && k2.c.status === "suspended" && k2.c.entries[D].ok === false, "R6 the late old delivery is ignored: newer version kept, nothing re-applied, DQ and suspension stand");
  ok((await proj(2)).ack === pp.seq, "R6 the parent's ack stays at the newest version");
  ok((await cnt((x) => x.action === "entry-status" && x.detail?.pid === D && x.detail?.to === "dq")) === nDq + 1 && (await cnt((x) => x.action === "suspended")) === nSu + 1, "R6 one audit row per change");
  // R7 duplicates
  const d1 = await doPost(CODE2, "/tour/child/project", { seq: pp.seq, p: pp.p, reopen: false, issuedAt: Date.now() });
  const d2 = await doPost(CODE2, "/tour/child/project", { seq: pp.seq, p: pp.p, reopen: false, issuedAt: Date.now() });
  ok(d1.ok && d2.ok && d1.dup && d2.dup && d1.seq === pp.seq && d2.seq === pp.seq && (await raw(CODE2, ["tourChild"])).tourChild.appliedAt === k1.c.appliedAt, "R7 the same version delivered twice: echoed twice, applied once");
  const old = JSON.parse(JSON.stringify(pp.p)); old.status = "live"; for (const x of Object.values(old.entries)) { x.ok = true; delete x.why; }
  const d3 = await doPost(CODE2, "/tour/child/project", { seq: pp.seq - 1, p: old, reopen: true, issuedAt: Date.now() });
  const k3 = await consistent(CODE2);
  ok(d3.ok && d3.dup && d3.seq === pp.seq && k3.c.status === "suspended" && k3.c.entries[D].ok === false, "R7 an older permissive version (even flagged reopen) is ignored: restrictive wins");
  const j1 = JSON.stringify(await proj(2)); await adm({ action: "sync" }); await adm({ action: "sync" });
  ok(JSON.stringify(await proj(2)) === j1, "R7 Retry now twice on a confirmed change changes nothing");
  ok((await adm({ action: "resume" })).ok && (await adm({ action: "status", pid: D, status: "active", reason: "Overturned" })).ok && !!(await waitAck(2)), "R6 resumed and reinstated");
}
// R8 parent unavailable for verification with an expired lease
{
  await sleep(LEASE + 100);
  await setFlag(CODE, "__tourGateFault", "throw");
  ack = await sc(E);
  ok(ack.applied === false && ack.transient === true && ack.error === "gate-unverified" && (await stored(E, ack.h)) == null, "R8 parent throws: score refused transiently (kept on the device), not stored");
  await sleep(LEASE + 100);
  await setFlag(CODE, "__tourGateFault", { hang: 1500 });
  const t0 = Date.now(); ack = await sc(E); const el = Date.now() - t0;
  ok(ack.applied === false && ack.transient === true && el < 1300 && (await stored(E, ack.h)) == null, `R8 parent hangs: refused transiently after the call bound (${el} ms), the child's lock is not held hostage`);
  ack = await sc(E);
  ok(ack.applied === true && (await stored(E, ack.h)) === 4, "R8 parent back: the next attempt verifies and lands");
  r = await adm({ action: "status", pid: F, status: "dq", reason: "Rules breach" });
  ok(r.ok && r.gate.confirmed.includes(2), "R8 F disqualified (delivered)");
  await sleep(LEASE + 100);
  await setFlag(CODE, "__tourGateFault", "throw");
  ack = await sc(F);
  ok(ack.applied === false && ack.error === "entry-dq" && ack.transient === true, "R8 a stored DQ with the parent unavailable still refuses (transiently: it can't be confirmed)");
  ack = await sc(F);
  ok(ack.applied === false && ack.error === "entry-dq" && !ack.transient, "R8 confirmed with the parent: refused for good");
  ok((await adm({ action: "status", pid: F, status: "active", reason: "Overturned" })).ok, "R8 reinstated");
}
// R9 fan-out to a child that throws
{
  await holdAlarm(true);
  await childFault(CODE2, "project", "throw");
  r = await adm({ action: "setHcp", pid: A, hcpIndex: 1.5, reason: "Revised" });
  const err9 = (await proj(2)).lastErr;
  await holdAlarm(false);
  ok(r.ok && r.gate.pending.includes(2) && err9 === "child-unreachable", "R9 child throws on delivery: pending");
  ok(!!(await waitAck(2)) && (await consistent(CODE2)).ok, "R9 alarm completes it");
}
// R10 concurrent restrictions (and scores) on the same round
{
  const n0 = { dq: await cnt((x) => x.action === "entry-status" && x.detail?.pid === E && x.detail?.to === "dq"), wd: await cnt((x) => x.action === "withdrew" && x.detail?.pid === F), su: await cnt((x) => x.action === "suspended") };
  const s0 = (await proj(2)).seq;
  const res = await Promise.all([
    adm({ action: "status", pid: E, status: "dq", reason: "Concurrent DQ" }),
    J(await post(`/api/tournament/${CODE}/self`, G[5], { action: "withdraw" })),
    adm({ action: "suspend", reason: "Concurrent suspend" }),
    sc(A), sc(B),
  ]);
  ok(res[0].ok && res[1].ok && res[2].ok, "R10 DQ, self-withdrawal and suspension issued concurrently all succeed (serialized)");
  ok((await cnt((x) => x.action === "entry-status" && x.detail?.pid === E && x.detail?.to === "dq")) === n0.dq + 1 && (await cnt((x) => x.action === "withdrew" && x.detail?.pid === F)) === n0.wd + 1 && (await cnt((x) => x.action === "suspended")) === n0.su + 1, "R10 exactly one audit row each");
  const pp = await waitAck(2); const k = await consistent(CODE2);
  ok(pp && pp.seq === s0 + 3 && k.ok && k.c.seq === pp.seq && k.c.status === "suspended" && k.c.entries[E].ok === false && k.c.entries[F].ok === false, "R10 three versions, the child holds the last one with all three restrictions");
  for (const x of [res[3], res[4]]) ok(x.applied === true ? true : (x.applied === false && (x.error === "tournament-suspended")), "R10 a racing score is either applied or refused by the suspension");
  const st = (await raw(CODE2, ["state"])).state;
  ok(st.scores[A]?.[res[3].h] === (res[3].applied ? 4 : undefined) && st.scores[B]?.[res[4].h] === (res[4].applied ? 4 : undefined), "R10 the card holds exactly the applied racing scores");
  ok((await adm({ action: "resume" })).ok && (await adm({ action: "status", pid: E, status: "active", reason: "Overturned" })).ok && (await adm({ action: "status", pid: F, status: "active", reason: "Back in" })).ok && !!(await waitAck(2)), "R10 resumed, reinstated");
}

// ================================================================ E. completion / finalize
await fill(CODE2); await reconnect2();
{
  const rc0 = await cnt((x) => x.action === "round-complete" && x.detail?.round === 2);
  const rb0 = await cnt((x) => x.action === "round-close-rolled-back");
  await childFault(CODE2, "project", "hang", 1200);
  r = await adm({ action: "completeRound" });
  ok(r.s === 503 && r.error === "round-unreachable" && (await tour()).rounds[1].status === "live", "E1 completion whose close answer hangs: refused (503), record still live");
  ok((await cnt((x) => x.action === "round-complete" && x.detail?.round === 2)) === rc0 && (await cnt((x) => x.action === "round-close-rolled-back")) === rb0 + 1, "E1 no round-complete audit; the rollback is audited once");
  const k = await waitFor(async () => { const kk = await consistent(CODE2); const p = await acked(2); return kk.ok && kk.c.status === "live" && p ? kk : null; });
  ok(!!k, "E1 the child is live again, consistent and confirmed");
  const p1 = await inst(CODE);
  await setFlag(CODE, "__tourCrashAt", "project-afterDeliver!evict");
  r = await adm({ action: "completeRound" });
  ok(r.s !== 200 && (await inst(CODE)) !== p1 && (await tour()).rounds[1].status === "live", "E2 parent evicted after the child closed, before the record committed");
  const k2 = await waitFor(async () => { const kk = await consistent(CODE2); const p = await acked(2); return kk.ok && kk.c.status === "live" && p ? kk : null; });
  ok(!!k2 && (await cnt((x) => x.action === "round-close-rolled-back")) === rb0 + 2, "E2 the alarm alone (fresh instance) rolls the orphaned close back, audited once");
  r = await adm({ action: "completeRound" });
  ok(r.ok && (await cnt((x) => x.action === "round-complete" && x.detail?.round === 2)) === rc0 + 1 && (await raw(CODE2, ["tourChild"])).tourChild.status === "complete", "E3 completion succeeds: exactly one round-complete audit");
}
r = await adm({ action: "startRound" });
ok(r.ok && r.code === CODE3, "round 3 started");
await fill(CODE3);
{
  await childFault(CODE3, "project", "hang", 1200);
  r = await adm({ action: "finalize" });
  const t = await tour();
  ok(r.s === 503 && !t.official && t.officialLog.length === 0 && t.status !== "finalized" && (await cnt((x) => x.action === "finalized")) === 0, "E4 finalize whose close answer hangs: nothing official, no finalized audit");
  ok(!!(await waitFor(async () => { const d = await raw(CODE3, ["tourChild", "state"]); const p = await acked(3); return d.tourChild.status === "live" && d.state.tourProjSeq === d.tourChild.seq && p; })), "E4 round 3 back to live and confirmed");
  r = await adm({ action: "finalize" });
  const t2 = await tour();
  ok(r.ok && r.version === 1 && t2.officialLog.length === 1 && (await cnt((x) => x.action === "finalized")) === 1, "E5 finalize: v1, exactly one finalized audit");
}

// ================================================================ K. corrections interleaved with restrictions
const card = async (code, pid, h) => (await raw(code, ["state"])).state.scores?.[pid]?.[h] ?? null;
const ver = async () => (await tour()).official.version;
const intents = async () => Object.keys((await raw(CODE, [], { list: "tourCorr:" })).list || {});
const corrRows = async (cid) => (await audit()).filter((x) => x.action === "correction" && x.detail?.correctionId === cid);
const nCorr = async () => cnt((x) => x.action === "correction");
const waitVer = (v) => waitFor(async () => ((await ver()) === v && !(await intents()).length ? true : null), 15000);
// K1 an unfinished correction (card written) blocks every other new official version on the same golfer/round/hole
{
  const v0 = await ver(); const orig = await card(CODE2, A, 5); const n0 = await nCorr();
  await childFault(CODE2, "corrmark", "before", 0, 1000); // keep the alarm out of the way while the organizer tries
  await setFlag(CODE, "__tourCrashAt", "corr-afterCard");
  r = await adm({ action: "correct", correctionId: "t4_k1_000001", pid: A, round: 2, hole: 5, strokes: 2, reason: "Attested eagle" });
  ok(r.s === 500 && (await card(CODE2, A, 5)) === 2 && (await ver()) === v0, "K1 correction interrupted after the card write: card corrected, no version yet");
  const rs = await adm({ action: "status", pid: A, status: "dq", reason: "Wrong card" });
  const rp = await adm({ action: "penalty", pid: A, round: 2, hole: 5, strokes: 2, reason: "Wrong green" });
  const ro = await adm({ action: "correct", correctionId: "t4_k1_other1", pid: A, round: 2, hole: 5, strokes: 3, reason: "Different view" });
  ok([rs, rp, ro].every((x) => x.s === 409 && x.error === "correction-pending" && x.correctionId === "t4_k1_000001"), "K1 DQ, penalty and a second correction on the same golfer/hole are refused while it is unfinished (409 correction-pending)");
  const t = await tour();
  ok(t.official.version === v0 && t.entries[A].status === "active" && !t.entries[A].penalties.some((p) => p.round === 2 && p.hole === 5) && (await nCorr()) === n0 && !(await intents()).includes("tourCorr:t4_k1_other1"), "K1 …and nothing of them was recorded (version, entry, penalties, audit, intents)");
  await setFlag(CODE2, "__tourChildFault", null);
  ok(!!(await waitVer(v0 + 1)), "K1 with no organizer, the alarm finishes it: v" + (v0 + 1));
  const rows = await corrRows("t4_k1_000001");
  ok(rows.length === 1 && rows[0].detail.from === orig && rows[0].detail.to === 2 && rows[0].detail.version === v0 + 1 && rows[0].detail.completedBy === "system", "K1 one audit row, original before-value, completed by the system");
  r = await adm({ action: "status", pid: A, status: "dq", reason: "Wrong card" });
  ok(r.ok && (await ver()) === v0 + 2 && (await cnt((x) => x.action === "correction" && x.detail?.what === "status" && x.detail?.pid === A)) === 1, "K1 the DQ then publishes its own version v" + (v0 + 2));
}
// K2 intent only (card never written): the alarm leaves it; Discard (audited) tombstones it against late writes
{
  const v0 = await ver(); const orig = await card(CODE2, B, 6);
  await setFlag(CODE, "__tourCrashAt", "corr-afterIntent");
  r = await adm({ action: "correct", correctionId: "t4_k2_000002", pid: B, round: 2, hole: 6, strokes: 9, reason: "Lost ball" });
  await sleep(1200);
  ok(r.s === 500 && (await ver()) === v0 && (await intents()).includes("tourCorr:t4_k2_000002") && (await card(CODE2, B, 6)) === orig, "K2 interrupted before any card write: the alarm does NOT publish it (still pending, card unchanged)");
  r = await adm({ action: "discardCorrection", correctionId: "t4_k2_000002" });
  const rows = await cnt((x) => x.action === "correction-discarded" && x.detail?.correctionId === "t4_k2_000002");
  ok(r.ok && r.discarded && rows === 1 && (await ver()) === v0 && !(await intents()).length && (await card(CODE2, B, 6)) === orig, "K2 Discard: one audit row, no version, card unchanged, nothing pending");
  r = await adm({ action: "correct", correctionId: "t4_k2_000002", pid: B, round: 2, hole: 6, strokes: 9, reason: "Lost ball" });
  ok(r.s === 409 && r.error === "correction-discarded", "K2 the discarded id can't be resubmitted");
  const late = await doPost(CODE2, "/tour/child/correct", { pid: B, hole: 6, strokes: 9, cid: "t4_k2_000002" });
  ok(!late.ok && late.error === "correction-discarded" && (await card(CODE2, B, 6)) === orig, "K2 a late card write for the discarded id is refused by the tombstone");
  r = await adm({ action: "discardCorrection", correctionId: "t4_k2_000002" });
  ok(r.ok && r.replay && (await cnt((x) => x.action === "correction-discarded")) === 1, "K2 a repeated Discard is a replay (no second audit row)");
}
// K3 Discard is refused once the card was written; the alarm then finishes it
{
  const v0 = await ver(); const orig = await card(CODE3, C, 1);
  await childFault(CODE3, "corrmark", "before", 0, 1000);
  await setFlag(CODE, "__tourCrashAt", "corr-afterCard");
  await adm({ action: "correct", correctionId: "t4_k3_000003", pid: C, round: 3, hole: 1, strokes: 3, reason: "Birdie confirmed" });
  r = await adm({ action: "discardCorrection", correctionId: "t4_k3_000003" });
  ok(r.s === 409 && r.error === "correction-written" && (await card(CODE3, C, 1)) === 3 && (await cnt((x) => x.action === "correction-discarded" && x.detail?.correctionId === "t4_k3_000003")) === 0, "K3 Discard refused: the card already holds the corrected value");
  await setFlag(CODE3, "__tourChildFault", null);
  ok(!!(await waitVer(v0 + 1)), "K3 alarm finishes it");
  const rows = await corrRows("t4_k3_000003");
  ok(rows.length === 1 && rows[0].detail.from === orig && rows[0].detail.version === v0 + 1, "K3 one audit row with the original value");
}
// K4 parent unavailable for corrections: the child hangs after writing the card
{
  const v0 = await ver(); const orig = await card(CODE2, E, 8);
  await childFault(CODE2, "correct", "hang", 1200);
  r = await adm({ action: "correct", correctionId: "t4_k4_000004", pid: E, round: 2, hole: 8, strokes: 6, reason: "Scorer error" });
  ok(r.s === 503 && r.error === "child-timeout", "K4 card call timed out: 503 (the organizer is told it didn't finish)");
  ok(!!(await waitVer(v0 + 1)), "K4 the alarm alone finishes it (the card was written)");
  const rows = await corrRows("t4_k4_000004");
  ok(rows.length === 1 && rows[0].detail.from === orig && rows[0].detail.to === 6 && (await card(CODE2, E, 8)) === 6, "K4 exactly one version and audit row, original before-value");
  r = await adm({ action: "correct", correctionId: "t4_k4_000004", pid: E, round: 2, hole: 8, strokes: 6, reason: "Scorer error" });
  ok(r.ok && r.replay && r.version === v0 + 1 && (await corrRows("t4_k4_000004")).length === 1, "K4 the organizer's retry is a replay");
}
// K5 the child throws (nothing written): the alarm leaves it; Finish now publishes it once
{
  const v0 = await ver(); const orig = await card(CODE3, F, 4);
  await childFault(CODE3, "correct", "throw");
  r = await adm({ action: "correct", correctionId: "t4_k5_000005", pid: F, round: 3, hole: 4, strokes: 7, reason: "Two-stroke penalty" });
  await sleep(1200);
  ok(r.s === 503 && (await ver()) === v0 && (await card(CODE3, F, 4)) === orig && (await intents()).includes("tourCorr:t4_k5_000005"), "K5 child threw: 503, nothing written, still pending after the alarm");
  r = await adm({ action: "sync" });
  const rows = await corrRows("t4_k5_000005");
  ok(r.ok && (r.corrected || []).includes("t4_k5_000005") && (await ver()) === v0 + 1 && rows.length === 1 && rows[0].detail.from === orig && (await card(CODE3, F, 4)) === 7, "K5 Finish now: one version, one audit row");
}
// K6 the card request is SLOW to arrive; Discard overtakes it and the late write is refused
{
  const v0 = await ver(); const orig = await card(CODE3, A, 5); const t0 = Date.now();
  await childFault(CODE3, "correct", "delay", 1500);
  r = await adm({ action: "correct", correctionId: "t4_k6_000006", pid: A, round: 3, hole: 5, strokes: 8, reason: "Disputed" });
  const rd = await adm({ action: "discardCorrection", correctionId: "t4_k6_000006" });
  ok(r.s === 503 && rd.ok && rd.discarded, "K6 card call timed out, then the organizer discards it");
  await sleep(Math.max(0, 1500 - (Date.now() - t0)) + 400);
  ok((await card(CODE3, A, 5)) === orig && (await ver()) === v0 && !(await intents()).length && (await corrRows("t4_k6_000006")).length === 0, "K6 the delayed card write landed after the Discard and wrote nothing");
}
// K7 concurrent: a correction (and its duplicate), a status change and a penalty on the same golfer/round/hole
{
  const v0 = await ver(); const n0 = await nCorr(); const l0 = (await tour()).officialLog.length;
  const res = await Promise.all([
    adm({ action: "correct", correctionId: "t4_k7_000007", pid: D, round: 3, hole: 2, strokes: 7, reason: "Lost ball" }),
    adm({ action: "correct", correctionId: "t4_k7_000007", pid: D, round: 3, hole: 2, strokes: 7, reason: "Lost ball" }),
    adm({ action: "status", pid: D, status: "wd", reason: "Withdrew after round" }),
    adm({ action: "penalty", pid: D, round: 3, hole: 2, strokes: 2, reason: "Wrong ball" }),
  ]);
  const t = await tour();
  ok(res.every((x) => x.ok) && res.filter((x) => x.replay).length === 1, "K7 all four succeed, the duplicate as a replay");
  ok(t.official.version === v0 + 3 && t.officialLog.length === l0 + 3 && (await nCorr()) === n0 + 3, "K7 exactly three new versions and three audit rows");
  const k7 = await corrRows("t4_k7_000007");
  ok(k7.length === 1 && k7[0].detail.version === t.corrIds["t4_k7_000007"].version && res[0].version === res[1].version, "K7 the correction's id, its audit row and both answers agree on one version");
}
// K8 parent evicted in the middle of a correction
{
  const v0 = await ver(); const orig = await card(CODE3, E, 3); const p1 = await inst(CODE);
  await setFlag(CODE, "__tourCrashAt", "corr-afterCard!evict");
  r = await adm({ action: "correct", correctionId: "t4_k8_000008", pid: E, round: 3, hole: 3, strokes: 2, reason: "Holed out" });
  ok(r.s !== 200 && (await inst(CODE)) !== p1 && (await card(CODE3, E, 3)) === 2, "K8 parent evicted after the card write");
  ok(!!(await waitVer(v0 + 1)), "K8 the alarm on the fresh instance finishes it");
  const rows = await corrRows("t4_k8_000008");
  ok(rows.length === 1 && rows[0].detail.from === orig, "K8 one audit row, original value");
  const p2 = await inst(CODE);
  await setFlag(CODE, "__tourCrashAt", "corr-afterIntent!evict");
  r = await adm({ action: "correct", correctionId: "t4_k8_000009", pid: F, round: 1, hole: 2, strokes: 6, reason: "Ruling" });
  await sleep(1000);
  ok(r.s !== 200 && (await inst(CODE)) !== p2 && (await ver()) === v0 + 1 && (await intents()).includes("tourCorr:t4_k8_000009"), "K8 round 1: evicted after the intent: nothing published, still pending");
  r = await adm({ action: "correct", correctionId: "t4_k8_000009", pid: F, round: 1, hole: 2, strokes: 6, reason: "Ruling" });
  ok(r.ok && r.version === v0 + 2 && (await corrRows("t4_k8_000009")).length === 1, "K8 same-id retry finishes it once");
}
// K9 the alarm can't read a round: it retries and finishes once the round is back
{
  const v0 = await ver();
  await childFault(CODE3, "corrmark", "before", 0, 1000);
  await setFlag(CODE, "__tourCrashAt", "corr-afterCard");
  await adm({ action: "correct", correctionId: "t4_k9_000010", pid: B, round: 3, hole: 6, strokes: 8, reason: "Penalty drop" });
  await setFlag(CODE2, "__tourFailScores", true);
  await setFlag(CODE3, "__tourChildFault", null);
  await sleep(1500);
  const it = (await raw(CODE, ["tourCorr:t4_k9_000010"]))["tourCorr:t4_k9_000010"];
  ok((await ver()) === v0 && it && it.alarmTries >= 1 && (await corrRows("t4_k9_000010")).length === 0, "K9 round 2 unreadable: the alarm publishes nothing and retries (" + (it?.alarmTries || 0) + " tries)");
  await setFlag(CODE2, "__tourFailScores", null);
  ok(!!(await waitVer(v0 + 1)) && (await corrRows("t4_k9_000010")).length === 1, "K9 round readable again: finished once");
}
// K10 invariants over everything above
{
  const t = await tour(); const all = await audit();
  const vs = all.filter((x) => (x.action === "correction" || x.action === "finalized") && x.detail?.version).map((x) => x.detail.version).sort((a, b) => a - b);
  ok(JSON.stringify(vs) === JSON.stringify(t.officialLog.map((x) => x.version)) && t.official.version === vs[vs.length - 1], `K10 audit and official log agree version for version (${vs.join(",")}), no gaps, no duplicates`);
  const cids = all.filter((x) => x.action === "correction" && x.detail?.correctionId).map((x) => x.detail.correctionId);
  ok(new Set(cids).size === cids.length, "K10 no correction id audited twice");
  const committed = Object.entries(t.corrIds || {}).filter(([, x]) => !x.discarded).map(([k]) => k).sort();
  ok(JSON.stringify(committed) === JSON.stringify([...cids].sort()), "K10 committed ids are exactly the audited ones");
  ok(Object.entries(t.corrIds || {}).filter(([, x]) => x.discarded).length === 2 && all.filter((x) => x.action === "correction-discarded").length === 2, "K10 two discards, two audit rows");
  ok(!(await intents()).length, "K10 nothing left pending");
  const rowA = t.official.agg[0].rows.find((x) => x.pid === C);
  const s3 = (await raw(CODE3, ["state"])).state.scores[C];
  ok(rowA && rowA.rounds[2].strokes === Object.values(s3).reduce((a, b) => a + b, 0), "K10 the official board equals the corrected cards");
}

Object.values(c2).forEach((c) => c.close());
await mf.dispose();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
