// P0-TOUR — tournament distributed-state integrity under failure injection (real worker/index.ts + Organization +
// GolfRound parent and child round objects in workerd). Covers, with an interruption between EVERY durable write:
//   A  projection apply in the child (atomic projection + state; applied-version marker; same-version redelivery
//      heals a lagging state; nothing acknowledged unless persisted; lost acks)
//   B  scoring during a gate refresh (state reloaded after the refresh; authorization re-checked on it; concurrent burst)
//   C  verification answers that arrive after the lease would have expired (never grant; lease from issue time)
//   F  lifecycle change (record commit -> fan-out -> ack persist -> round-1 mirror)
//   E  round completion (close intent -> child close -> ack persist -> record commit), healed by the alarm alone
//   D  commissioner corrections (intent -> card+marker -> record+audit), idempotent correction ids, lost responses
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/p0_tour_integrity_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const LEASE = 1000, RETRY = 250;
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1", TOUR_LEASE_MS: String(LEASE), TOUR_RETRY_MS: String(RETRY) },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const NS = await mf.getDurableObjectNamespace("GOLF_ROUND");
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
// Reproduction aid for host-speed races: P0_STEP_DELAY_MS=<ms> makes every HTTP step of this test that slow (a
// stalled CI runner, deterministically). Any check that only passes because the test out-runs the retry alarm
// fails with e.g. P0_STEP_DELAY_MS=400 (the alarm retries after 250 ms). Unset = no delay.
const STEP = Number(process.env.P0_STEP_DELAY_MS) || 0;
const step = async () => { if (STEP > 0) await sleep(STEP); };
const post = async (p, a, b, h = {}) => (await step(), mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) }));
const get = async (p, a, h = {}) => (await step(), mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } }));
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const doPost = async (code, path, body) => J((await step(), 0) || await NS.get(NS.idFromName(code)).fetch("https://do" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) }));
const raw = (code, keys, extra = {}) => doPost(code, "/tour/__test", { get: keys, ...extra });
const setFlag = (code, k, v) => doPost(code, "/tour/__test", { set: { [k]: v } });
// The parent's retry alarm re-delivers TOUR_RETRY_MS (250 ms here) after any interrupted delivery - that is the
// designed recovery. A check that inspects the INTERRUPTED state therefore holds the alarm first and releases it
// afterwards (TEST_MODE flag read by retryTourDeliveries); otherwise the alarm can heal the state between the
// interruption and the read on a slow host, and the check would be reading the recovered state instead. The hold
// changes nothing that is asserted, and every "the alarm alone heals it" check runs after the release.
const holdAlarm = (on) => setFlag(CODE, "__tourHoldAlarm", on ? true : null);

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };

async function connect(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  await sleep(20);
  const send = (o) => ws.send(JSON.stringify(o));
  const waitFor = async (pred, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; await sleep(10); } return null; };
  return { ws, inbox, send, waitFor, close: () => { try { ws.close(); } catch { /* */ } } };
}
async function scorer(code, pid, sk) { const c = await connect(code); c.send({ type: "identify", pid, sk, rid: 1 }); await c.waitFor((m) => m.type === "identified"); return c; }
const opScore = (player, hole, value) => ({ opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0 });
async function submit(c, op) { c.send({ type: "op", op }); return c.waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); }
const childState = async (code) => (await raw(code, ["state"])).state;

console.log("P0-TOUR: tournament distributed-state integrity (full worker, failure injection)");
const OWN = await acct("Sam Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Riverside CC" }))).orgId;
const MGR = await member(org, OWN, "manager");
const G = []; for (const n of ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Moss"]) G.push(await acct(n));
const startsAt = Date.now() + 2 * 3600000;
const cr = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Integrity Classic", startsAt, course: COURSE, format: "gross", rounds: 3, laterRounds: [{ startsAt: startsAt + 86400000, course: COURSE }, { startsAt: startsAt + 2 * 86400000, course: COURSE }], checkin: "off", groupSize: 3 } }));
const CODE = cr.code, CODE2 = CODE + "R2", CODE3 = CODE + "R3";
const adm = async (b, a = MGR) => J(await post(`/api/org/${org}/tournament/${CODE}/admin`, a, b));
const view = async () => J(await get(`/api/tournament/${CODE}`, MGR));
const gateOf = async (n) => (await view()).rounds[n - 1].gate;
const waitConfirmed = async (n, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const g = await gateOf(n); if (g && !g.pending) return g; await sleep(100); } return null; };
const proj = async (n) => (await raw(CODE, [`tourProj:${n}`]))[`tourProj:${n}`];
const failPush = (n, on, mode = "before", gate) => adm({ action: "__failChild", n, on, mode, ...(gate !== undefined ? { gate } : {}) });
// The child's projection and its mirrored state agree (marker = projection version, players mirror the payload).
const consistent = async (code) => {
  const d = await raw(code, ["state", "tourChild"]); const st = d.state, c = d.tourChild;
  const pl = (c?.p?.players || []).every((q) => { const x = (st.players || []).find((y) => y.id === q.id); return x && x.hcp === q.hcp && String(x.group) === String(q.group); });
  return { ok: !!c && st.tourProjSeq === c.seq && st.tourRoundStatus === c.status && pl, st, c };
};

await adm({ action: "publish" });
const reg = []; for (let i = 0; i < 6; i++) reg.push((await J(await post(`/api/tournament/${CODE}/register`, G[i], { name: G[i].name, hcpIndex: 5 + i }))).pid);
const gi = (pid) => reg.indexOf(pid);
await adm({ action: "drawGroups" });
ok((await adm({ action: "start" })).ok, "3-round event started");
{
  const cs = {}; for (let i = 0; i < 6; i++) cs[reg[i]] = await scorer(CODE, reg[i], (await J(await post(`/api/tournament/${CODE}/play`, G[i], {}))).sk);
  await Promise.all(reg.map(async (pid) => { for (let h = 1; h <= 18; h++) await submit(cs[pid], opScore(pid, h, PARS[h - 1] + (gi(pid) % 2))); }));
  Object.values(cs).forEach((c) => c.close());
}
ok((await adm({ action: "completeRound" })).ok, "round 1 complete");
let r = await adm({ action: "startRound" });
ok(r.ok && r.code === CODE2 && r.projection === "delivered", "round 2 started and confirmed");
const c2 = {}; for (let i = 0; i < 6; i++) c2[reg[i]] = await scorer(CODE2, reg[i], (await J(await post(`/api/tournament/${CODE}/play`, G[i], {}))).sk);
let k = await consistent(CODE2);
ok(k.ok && k.c.p && k.c.p.parent === CODE, `child holds its full payload and the state carries the applied-version marker (v${k.c.seq})`);
const used = {}; const nh = (pid) => (used[pid] = (used[pid] || 0) + 1);
const sc = (pid, v = 4) => submit(c2[pid], opScore(pid, nh(pid), v));
const groups2 = (await raw(CODE, ["tour"])).tour.rounds[1].groups;
const [A, B, C, D, E, F] = reg;
let ack = await sc(A);
ok(ack?.applied === true, "round 2 scoring open");

// ================================================================ A. projection apply in the child
// A1 interruption BEFORE the single atomic put: nothing durable, nothing acknowledged
await holdAlarm(true);
await setFlag(CODE2, "__tourCrashApply", "beforePut");
let before = await raw(CODE2, ["state", "tourChild"]);
r = await adm({ action: "setHcp", pid: B, hcpIndex: 2.0, reason: "Revised index" });
let pp = await proj(2);
let after = await raw(CODE2, ["state", "tourChild"]);
ok(r.ok && r.gate.pending.includes(2) && pp.ack < pp.seq && pp.lastErr === "injected-crash", "A1 apply interrupted before its put: parent NOT acknowledged (pending, error recorded)");
ok(after.tourChild.seq === before.tourChild.seq && after.state.tourProjSeq === before.state.tourProjSeq && JSON.stringify(after.state.players) === JSON.stringify(before.state.players), "A1 …and neither the projection nor the state changed (no half-applied version)");
ok((await raw(CODE2, ["__tourCrashApply"])).__tourCrashApply === null, "A1 the injected interruption was consumed by that apply (it cannot hit a later one)");
await holdAlarm(false);
r = await adm({ action: "sync" });
k = await consistent(CODE2);
ok(r.ok && r.pending.length === 0 && k.ok && k.c.seq === pp.seq, "A1 redelivery applies projection + state together and is acknowledged");

// A2 the two-step interruption the earlier code allowed (projection durable, state not): same-version redelivery heals
await holdAlarm(true);
await setFlag(CODE2, "__tourCrashApply", "legacyPartial");
r = await adm({ action: "setHcp", pid: B, hcpIndex: 3.0, reason: "Second revision" });
pp = await proj(2);
k = await consistent(CODE2);
const hcpB = pp.p.players.find((x) => x.id === B).hcp;
ok(r.ok && r.gate.pending.includes(2) && k.c.seq === pp.seq && k.st.tourProjSeq < pp.seq && !k.ok, "A2 projection v" + pp.seq + " durable but the state lags (marker v" + k.st.tourProjSeq + "): reported pending, not acknowledged");
let rp = await doPost(CODE2, "/tour/child/project", { seq: pp.seq, p: pp.p, reopen: false, issuedAt: Date.now() });
k = await consistent(CODE2);
ok(rp.ok && rp.seq === pp.seq && rp.healed === true && k.ok && k.st.players.find((x) => x.id === B).hcp === hcpB, "A2 same-version redelivery RE-APPLIES the state before echoing the version (healed)");
const healedAt = k.c.appliedAt;
rp = await doPost(CODE2, "/tour/child/project", { seq: pp.seq, p: pp.p, reopen: false, issuedAt: Date.now() });
ok(rp.ok && rp.dup && !rp.healed && (await raw(CODE2, ["tourChild"])).tourChild.appliedAt === healedAt, "A2 once consistent, a duplicate is echoed and not re-applied");
await holdAlarm(false);
r = await adm({ action: "sync" });
ok(r.ok && r.pending.length === 0, "A2 parent confirms");

// A3 the same lag healed through the VERIFICATION path (scoring with a stale lease), not a push
await failPush(2, true, "before");
r = await adm({ action: "setHcp", pid: C, hcpIndex: 1.0, reason: "Third revision" });
await setFlag(CODE2, "__tourCrashApply", "legacyPartial"); // armed for the verification read
await sleep(LEASE + 100);
ack = await sc(C);
ok(ack?.applied === false && ack.transient === true && ack.error === "gate-unverified", "A3 verification hit the interrupted apply: refused transiently (never granted on an unpersisted projection)");
k = await consistent(CODE2);
ok(!k.ok && k.c.seq === (await proj(2)).seq, "A3 child left with projection durable, state lagging");
const hC = (await proj(2)).p.players.find((x) => x.id === C).hcp;
ack = await sc(C);
k = await consistent(CODE2);
ok(ack?.applied === true && k.ok && k.st.players.find((x) => x.id === C).hcp === hC && k.st.scores[C][used[C]] === 4, "A3 next verification heals the state, then the score lands on the healed state");
await failPush(2, false);
ok(!!(await waitConfirmed(2)), "A3 alarm confirms");

// A4 lost ack after a durable apply: pending until a verified echo; never applied twice
await failPush(2, true, "after");
r = await adm({ action: "setHcp", pid: D, hcpIndex: 9.0, reason: "Fourth revision" });
pp = await proj(2); k = await consistent(CODE2);
ok(r.ok && r.gate.pending.includes(2) && k.ok && k.c.seq === pp.seq, "A4 applied (projection + state consistent) but the ack was lost: still pending at the parent");
const a4 = k.c.appliedAt;
await failPush(2, false);
r = await adm({ action: "sync" });
ok(r.ok && r.pending.length === 0 && (await raw(CODE2, ["tourChild"])).tourChild.appliedAt === a4, "A4 retry acknowledged without re-applying");

// ================================================================ B. scoring during a gate refresh
// B1 the refresh applies a newer projection INSIDE the score's critical section; the score must not persist the
//    pre-refresh state snapshot
await failPush(2, true, "before");
r = await adm({ action: "setHcp", pid: E, hcpIndex: 0.0, reason: "Fifth revision" });
pp = await proj(2);
const hE = pp.p.players.find((x) => x.id === E).hcp;
ok(r.gate.pending.includes(2) && (await childState(CODE2)).players.find((x) => x.id === E).hcp !== hE, "B1 handicap change pending; the child's state still has the old value");
await sleep(LEASE + 100);
ack = await sc(E);
k = await consistent(CODE2);
ok(ack?.applied === true && k.ok && k.st.tourProjSeq === pp.seq && k.st.players.find((x) => x.id === E).hcp === hE && k.st.scores[E][used[E]] === 4, "B1 score accepted AND the refreshed projection survives in the stored state (no stale-snapshot write)");
await failPush(2, false);
ok(!!(await waitConfirmed(2)), "B1 confirmed");

// B2 authorization is re-checked against the RELOADED state: a group move learnt during the refresh revokes a
//    partner's right to score for the moved golfer
const moved = [B, D, F].find((p) => !used[p]);
const partnerOf = reg.find((p) => p !== moved && groups2[p] === groups2[moved]);
const other = String(Math.max(...Object.values(groups2).map(Number)) + 1);
const partner = moved;
ok(!!moved && !!partnerOf, "B2 found a golfer with no round-2 scores and a playing partner");
ack = await submit(c2[partnerOf], opScore(partner, 18, 5));
ok(ack?.applied === true, "B2 a golfer may score for a partner in the same group (fresh lease)");
await doPost(CODE2, "/tour/child/correct", { pid: partner, hole: 18, strokes: null }); // clear it so the move is allowed
await failPush(2, true, "before");
r = await adm({ action: "move", pid: partner, group: other });
ok(r.ok && r.gate.pending.includes(2), "B2 partner moved to another group; delivery pending");
await sleep(LEASE + 100);
const opP = opScore(partner, 17, 5);
ack = await submit(c2[partnerOf], opP);
const st2 = await childState(CODE2);
ok(ack?.applied === false && ack.error === "forbidden" && st2.scores[partner]?.[17] == null, "B2 the partner's score for the moved golfer is refused (authorized on the post-refresh state), nothing stored");
ok(String(st2.players.find((x) => x.id === partner).group) === other, "B2 the refresh's group move is what the stored state holds");
await failPush(2, false);
ok(!!(await waitConfirmed(2)), "B2 confirmed");

// B3 concurrent scoring while a refresh applies a newer projection: every applied score is stored and the stored
//    state is the refreshed one
await failPush(2, true, "before");
r = await adm({ action: "setHcp", pid: F, hcpIndex: 4.4, reason: "Sixth revision" });
pp = await proj(2);
await sleep(LEASE + 100);
const burst = [];
for (const pid of [A, B, C, D, E, F]) for (let i = 0; i < 2; i++) { const h = nh(pid); burst.push(submit(c2[pid], opScore(pid, h, 5)).then((a) => ({ pid, h, a }))); }
const res = await Promise.all(burst);
k = await consistent(CODE2);
const appl = res.filter((x) => x.a?.applied);
ok(appl.length === res.length && appl.every((x) => k.st.scores[x.pid]?.[x.h] === 5), `B3 ${appl.length}/${res.length} concurrent scores applied and every one is in the stored card`);
ok(k.ok && k.st.tourProjSeq === pp.seq && k.st.players.find((x) => x.id === F).hcp === pp.p.players.find((x) => x.id === F).hcp, "B3 the stored state carries the refreshed projection (marker + handicap)");
await failPush(2, false);
ok(!!(await waitConfirmed(2)), "B3 confirmed");

// ================================================================ C. delayed verification beyond the lease
await sleep(LEASE + 100);
await setFlag(CODE2, "__tourGateDelay", LEASE + 300);
const askedBefore = Date.now(); // taken immediately before the score that asks (after arming), so the 200 ms window below measures the ask itself and not how long the arming step took on this host
ack = await sc(A);
let cp = (await raw(CODE2, ["tourChild"])).tourChild;
ok(ack?.applied === false && ack.error === "gate-unverified" && ack.transient === true && (await childState(CODE2)).scores[A]?.[used[A]] == null, "C1 a permissive verification answer that arrives after the lease ran out does NOT grant (transient, not stored)");
ok(cp.leaseAt >= askedBefore && cp.leaseAt <= askedBefore + 200, "C1 the renewed lease is dated from when the request was issued, not when the answer arrived");
ack = await submit(c2[A], opScore(A, used[A], 4));
ok(ack?.applied === true, "C1 a timely verification grants (the queued score is retried and lands)");
// restrictive answer that is late: refuses (only transiently, since it may itself be out of date)
await failPush(2, true, "before");
r = await adm({ action: "status", pid: D, status: "dq", reason: "Signed for a wrong score" });
await sleep(LEASE + 100);
await setFlag(CODE2, "__tourGateDelay", LEASE + 300);
ack = await sc(D);
ok(ack?.applied === false && ack.error === "entry-dq" && ack.transient === true, "C2 a late restrictive answer still refuses (fails closed)");
ack = await sc(D);
ok(ack?.applied === false && ack.error === "entry-dq" && !ack.transient, "C2 a timely one refuses for good");
await failPush(2, false);
ok(!!(await waitConfirmed(2)), "C2 confirmed");
r = await adm({ action: "status", pid: D, status: "active", reason: "Overturned" });
ok(r.ok && r.gate.confirmed.includes(2), "C2 reinstated");

// ================================================================ F. lifecycle change: interruption between every durable write
// F1 crash after the fan-out delivered, before the ack was persisted
await holdAlarm(true);
await setFlag(CODE, "__tourCrashAt", "fanout-afterDeliver");
r = await adm({ action: "suspend", reason: "Lightning" });
let v = await view();
await holdAlarm(false);
ok(r.s === 500 && v.status === "suspended" && v.rounds[1].gate.pending && v.audit.some((x) => x.action === "suspended"), "F1 crash after delivery: record + audit durable, change still shown PENDING (the ack was never persisted)");
ack = await sc(A);
ok(ack?.applied === false && ack.error === "tournament-suspended", "F1 the child enforces it");
ok(!!(await waitConfirmed(2)), "F1 the alarm confirms it (exact echo, no organizer action)");
// F2 crash after the ack was persisted, before the round-1 mirror
await setFlag(CODE, "__tourCrashAt", "fanout-beforeMirror");
r = await adm({ action: "resume" });
v = await view();
ok(r.s === 500 && v.status === "resumed" && !v.rounds[1].gate.pending, "F2 crash before the mirror: record committed and the child's ack recorded");
ack = await sc(A);
ok(ack?.applied === true, "F2 scoring resumes in round 2");
const st1a = (await raw(CODE, ["state"])).state;
r = await adm({ action: "sync" });
const st1b = (await raw(CODE, ["state"])).state;
ok(st1a.tourStatus !== "resumed" && st1b.tourStatus === "resumed", "F2 the stale round-1 mirror is rewritten by the next action (Retry now)");
// F3 crash before the record commit / right after it (intent) — the protocol's original two points, re-checked here
await setFlag(CODE, "__tourCrash", "beforeIntent");
r = await adm({ action: "status", pid: E, status: "wd", reason: "Injury" });
v = await view();
ok(r.s === 500 && v.roster.find((x) => x.pid === E).status === "active" && !(await gateOf(2)).pending, "F3 crash before commit: nothing happened");
await failPush(2, true, "before");
await setFlag(CODE, "__tourCrash", "afterIntent");
r = await adm({ action: "status", pid: E, status: "wd", reason: "Injury" });
v = await view();
ok(r.s === 500 && v.roster.find((x) => x.pid === E).status === "wd" && v.rounds[1].gate.pending, "F3 crash after commit: WD durable and pending");
await failPush(2, false);
ok(!!(await waitConfirmed(2)), "F3 alarm completes it");
r = await adm({ action: "status", pid: E, status: "active", reason: "Recovered" });
ok(r.ok && r.gate.confirmed.includes(2), "F3 reinstated");

// ================================================================ E. completion: interruption between every durable write
// fill every round-2 card so the round can complete
for (const pid of reg) { const st = await childState(CODE2); for (let h = 1; h <= 18; h++) if (!(st.scores[pid]?.[h] >= 1)) { const a = await submit(c2[pid], { ...opScore(pid, h, 4), basis: st.cellMeta?.[`score:${pid}:${h}`]?.rev || 0 }); if (!a?.applied) console.log("   fill", pid, h, JSON.stringify(a)); } }
const settled = async (why) => {
  // no organizer action: the retry alarm alone must put the child back in line with the record (live)
  const t0 = Date.now(); let kk = null;
  while (Date.now() - t0 < 6000) { kk = await consistent(CODE2); const g = await gateOf(2); if (kk.ok && kk.c.status === "live" && !g.pending) break; await sleep(100); }
  const vv = await view();
  ok(vv.status !== "finalized" && vv.rounds[1].status === "live" && kk.ok && kk.c.status === "live" && !(await gateOf(2)).pending, `${why}: the alarm alone rolled the orphaned close back; child live, consistent and confirmed`);
  return vv;
};
let rb0 = (await view()).audit.filter((x) => x.action === "round-close-rolled-back").length;
await holdAlarm(true);
await setFlag(CODE, "__tourCrashAt", "project-afterIntent");
r = await adm({ action: "completeRound" });
const e1 = { intent: (await proj(2)).p.status, child: (await raw(CODE2, ["tourChild"])).tourChild.status };
await holdAlarm(false);
ok(r.s === 500 && e1.intent === "complete" && e1.child === "live", "E1 crash after the close intent, before delivery: intent durable, child not closed");
v = await settled("E1");
ok(v.audit.filter((x) => x.action === "round-close-rolled-back").length > rb0, "E1 rollback audited");
await setFlag(CODE, "__tourCrashAt", "project-afterDeliver");
r = await adm({ action: "completeRound" });
ok(r.s === 500, "E2 crash after the child closed, before the ack was persisted");
await settled("E2");
await holdAlarm(true);
await setFlag(CODE, "__tourCrashSettle", true);
r = await adm({ action: "completeRound" });
const e3 = await proj(2);
await holdAlarm(false);
ok(r.s === 500 && e3.ack === e3.seq, "E3 crash after the close was acknowledged, before the record committed");
await settled("E3");
r = await adm({ action: "completeRound" });
v = await view();
ok(r.ok && v.rounds[1].status === "complete" && (await raw(CODE2, ["tourChild"])).tourChild.status === "complete", "E4 completion then succeeds normally (record + child closed)");
ok(v.officialLog.length === 0 && v.audit.filter((x) => x.action === "round-complete" && x.detail?.round === 2).length === 1, "E4 exactly one round-complete audit for round 2");

// ================================================================ D. commissioner corrections
r = await adm({ action: "startRound" });
ok(r.ok && r.code === CODE3, "round 3 started");
{
  const c3 = {}; for (let i = 0; i < 6; i++) c3[reg[i]] = await scorer(CODE3, reg[i], (await J(await post(`/api/tournament/${CODE}/play`, G[i], {}))).sk);
  await Promise.all(reg.map(async (pid) => { for (let h = 1; h <= 18; h++) await submit(c3[pid], opScore(pid, h, 4)); }));
  Object.values(c3).forEach((c) => c.close());
}
r = await adm({ action: "finalize" });
ok(r.ok && r.status === "finalized" && r.version === 1, "finalized v1");
const corrAudits = async () => (await view()).audit.filter((x) => x.action === "correction");
const card = async (code, pid, h) => (await childState(code)).scores?.[pid]?.[h] ?? null;
const v0 = (await view()).official.version;
// D1 crash after the intent, before any card write
const orig2 = await card(CODE2, A, 5);
await setFlag(CODE, "__tourCrashAt", "corr-afterIntent");
r = await adm({ action: "correct", correctionId: "corr_d1_0001", pid: A, round: 2, hole: 5, strokes: 2, reason: "Attested eagle" });
v = await view();
ok(r.s === 500 && v.official.version === v0 && (await card(CODE2, A, 5)) === orig2 && !(await corrAudits()).length, "D1 crash after the intent: no card change, no version, no audit");
ok(v.pendingCorrections?.length === 1 && v.pendingCorrections[0].correctionId === "corr_d1_0001" && v.pendingCorrections[0].round === 2, "D1 the unfinished correction is shown to the organizer as pending");
r = await adm({ action: "correct", correctionId: "corr_d1_0001", pid: A, round: 2, hole: 5, strokes: 2, reason: "Attested eagle" });
v = await view();
let ca = await corrAudits();
ok(r.ok && r.version === v0 + 1 && (await card(CODE2, A, 5)) === 2 && ca.length === 1 && ca[0].detail.from === orig2 && ca[0].detail.to === 2 && ca[0].detail.correctionId === "corr_d1_0001", "D1 retry with the same id completes it once: card, version and audit (with the true before-value)");
ok(!v.pendingCorrections?.length, "D1 no longer pending");
// D2 crash after the card + marker write, before the record
const orig3 = await card(CODE2, B, 6);
await setFlag(CODE, "__tourHoldCorrAlarm", true); // TOUR4b: the retry alarm (which finishes written corrections) waits until D2 is inspected
await setFlag(CODE, "__tourCrashAt", "corr-afterCard");
r = await adm({ action: "correct", correctionId: "corr_d2_0002", pid: B, round: 2, hole: 6, strokes: 7, reason: "Lost ball not counted" });
v = await view();
ok(r.s === 500 && (await card(CODE2, B, 6)) === 7 && v.official.version === v0 + 1 && (await corrAudits()).length === 1 && v.pendingCorrections.length === 1, "D2 crash after the card write: card changed but no version and no audit yet — reported pending");
r = await adm({ action: "correct", correctionId: "corr_d2_0002", pid: B, round: 2, hole: 6, strokes: 7, reason: "Lost ball not counted" });
ca = await corrAudits();
const d2 = ca.find((x) => x.detail.correctionId === "corr_d2_0002");
await setFlag(CODE, "__tourHoldCorrAlarm", null); // TOUR4b: release the hold
ok(r.ok && r.version === v0 + 2 && ca.length === 2 && d2 && d2.detail.from === orig3 && d2.detail.to === 7, `D2 retry: exactly one version + audit, and "from" is the ORIGINAL value (${orig3}), not the already-corrected card`);
// D3 crash after the record commit (lost response): the retry is a replay
await setFlag(CODE, "__tourCrash", "afterIntent");
r = await adm({ action: "correct", correctionId: "corr_d3_0003", pid: C, round: 3, hole: 1, strokes: 3, reason: "Birdie confirmed" });
v = await view();
ok(r.s === 500 && v.official.version === v0 + 3 && (await corrAudits()).length === 3, "D3 crash after the record commit: the correction is committed (v" + (v0 + 3) + ")");
r = await adm({ action: "correct", correctionId: "corr_d3_0003", pid: C, round: 3, hole: 1, strokes: 3, reason: "Birdie confirmed" });
v = await view();
ok(r.ok && r.replay === true && r.version === v0 + 3 && v.official.version === v0 + 3 && (await corrAudits()).length === 3 && !v.pendingCorrections.length, "D3 retry is a replay: same version, no second audit, nothing pending");
// D4 lost response with no crash at all: same id twice
r = await adm({ action: "correct", correctionId: "corr_d4_0004", pid: D, round: 3, hole: 2, strokes: 6, reason: "Penalty drop" });
const r2 = await adm({ action: "correct", correctionId: "corr_d4_0004", pid: D, round: 3, hole: 2, strokes: 6, reason: "Penalty drop" });
ok(r.ok && r2.ok && r2.replay && r2.version === r.version && (await corrAudits()).length === 4, "D4 duplicate submission: one correction");
// D5 the same id with different content is refused
r = await adm({ action: "correct", correctionId: "corr_d4_0004", pid: D, round: 3, hole: 3, strokes: 6, reason: "Penalty drop" });
ok(r.ok && r.replay === true, "D5 a committed id is answered as a replay whatever else is sent (never applied again)");
await setFlag(CODE, "__tourCrashAt", "corr-afterIntent");
await adm({ action: "correct", correctionId: "corr_d5_0005", pid: E, round: 3, hole: 4, strokes: 5, reason: "Scorer error" });
r = await adm({ action: "correct", correctionId: "corr_d5_0005", pid: E, round: 3, hole: 4, strokes: 6, reason: "Scorer error" });
ok(r.s === 409 && r.error === "correction-id-reused", "D5 a pending id reused for a different change is refused (409)");
// D6 Retry now (sync) finishes a pending correction — exactly once
r = await adm({ action: "sync" });
v = await view();
ca = await corrAudits();
ok(r.ok && (r.corrected || []).includes("corr_d5_0005") && !v.pendingCorrections.length && ca.filter((x) => x.detail.correctionId === "corr_d5_0005").length === 1 && (await card(CODE3, E, 4)) === 5, "D6 Retry now rolls the pending correction forward once");
r = await adm({ action: "sync" });
ok(r.ok && !(r.corrected || []).length && (await corrAudits()).length === ca.length, "D6 a second Retry now changes nothing");
// D7 round 1 (hosted in the parent): card + marker in one put; crash after it; retry keeps the true before-value
const st1 = (await raw(CODE, ["state"])).state; const orig1 = st1.scores[F][7];
await holdAlarm(true); // as in D2: the alarm finishes a WRITTEN correction by itself; hold it until the interrupted state is inspected
await setFlag(CODE, "__tourCrashAt", "corr-afterCard");
r = await adm({ action: "correct", correctionId: "corr_d7_0007", pid: F, round: 1, hole: 7, strokes: 9, reason: "Ruling on hole 7" });
const mk = (await raw(CODE, ["tourCorrCard:corr_d7_0007"]))["tourCorrCard:corr_d7_0007"];
const d7card = (await raw(CODE, ["state"])).state.scores[F][7];
await holdAlarm(false);
ok(r.s === 500 && d7card === 9 && mk && mk.prev === orig1, "D7 round 1: crash after the card; the marker holding the before-value was written with it");
r = await adm({ action: "correct", correctionId: "corr_d7_0007", pid: F, round: 1, hole: 7, strokes: 9, reason: "Ruling on hole 7" });
ca = await corrAudits();
const d7 = ca.find((x) => x.detail.correctionId === "corr_d7_0007");
ok(r.ok && d7 && d7.detail.from === orig1 && ca.filter((x) => x.detail.correctionId === "corr_d7_0007").length === 1, "D7 retry: one audit with the original value");
// D8 audit, official log and committed ids agree version for version
v = await view();
const vs = v.audit.filter((x) => (x.action === "correction" || x.action === "finalized") && x.detail?.version).map((x) => x.detail.version).sort((a, b) => a - b);
ok(JSON.stringify(vs) === JSON.stringify(v.officialLog.map((x) => x.version)), `D8 audit and official log agree version for version (${vs.join(",")})`);
const t8 = (await raw(CODE, ["tour"])).tour;
ok(Object.keys(t8.corrIds || {}).length === 6 && !(await J(await get(`/api/tournament/${CODE}`, MGR))).pendingCorrections.length, "D8 six committed correction ids; nothing left pending");
// D9 the board reflects every correction exactly once
const rowA = v.official.agg[0].rows.find((x) => x.pid === A);
ok(rowA && rowA.rounds[1].strokes === Object.values((await childState(CODE2)).scores[A]).reduce((a, b) => a + b, 0), "D9 official round-2 strokes equal the corrected child card");

Object.values(c2).forEach((c) => c.close());
await mf.dispose();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
