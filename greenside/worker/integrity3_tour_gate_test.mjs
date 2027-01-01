// Integrity 3 — tournament GATE REVOCATION under failure (real worker/index.ts + Organization + GolfRound parent and
// child round objects in workerd). The protocol (worker/tournament.ts "Integrity 3", docs/review/integrity3/NOTES.md):
// intent persisted before fan-out with a per-round monotonic version; verified acks (exact echo); pending vs
// confirmed; alarm-driven re-delivery; permissive projections are LEASES re-verified with the parent under the
// child's write lock; restrictive-wins and no reopen by replay.
// Failure matrix covered: network failure on fan-out, parent crash before/after the intent commit, parent crash
// after a child closed (interrupted completion), lost ack (child side + parent side), stale projection replay,
// scores racing a suspension, retry/idempotency — across suspend, cancel (round + event), finalize, withdrawal
// (admin + self), DQ, check-in revocation, eligibility (NC + reinstatement) — plus strict authoritative reads and
// finalized corrections (reason + audit + new version).
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/integrity3_tour_gate_test.mjs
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
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
// Direct, internal DO access (what only another object could do): raw reads + TEST_MODE failure flags.
const doPost = async (code, path, body) => J(await NS.get(NS.idFromName(code)).fetch("https://do" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) }));
const raw = (code, keys, extra = {}) => doPost(code, "/tour/__test", { get: keys, ...extra });
const setFlag = (code, k, v) => doPost(code, "/tour/__test", { set: { [k]: v } });

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };

async function connect(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  await sleep(20);
  const send = (o) => ws.send(JSON.stringify(o));
  const waitFor = async (pred, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; await sleep(10); } return null; };
  return { ws, inbox, send, waitFor, close: () => { try { ws.close(); } catch { /* */ } } };
}
async function scorer(code, pid, sk) { const c = await connect(code); c.send({ type: "identify", pid, sk, rid: 1 }); await c.waitFor((m) => m.type === "identified"); return c; }
const opScore = (player, hole, value) => ({ opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0 });
async function submit(c, op) { c.send({ type: "op", op }); return c.waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); }
const roundState = async (code) => J(await get(`/api/round/${code}`));
const nextHole = {}; const hole = (pid) => (nextHole[pid] = (nextHole[pid] || 0) + 1);
const score = (c, pid) => submit(c, opScore(pid, hole(pid), 4));

console.log("Integrity 3: tournament gate revocation under failure (full worker)");
const OWN = await acct("Sam Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Riverside CC" }))).orgId;
const MGR = await member(org, OWN, "manager"), PRO = await member(org, OWN, "proshop");
const G = []; for (const n of ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Moss"]) G.push(await acct(n));

const startsAt = Date.now() + 2 * 3600000;
const cr = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Integrity Open", startsAt, course: COURSE, format: "gross", rounds: 3, laterRounds: [{ startsAt: startsAt + 86400000, course: COURSE }, { startsAt: startsAt + 2 * 86400000, course: COURSE }], checkin: "require", groupSize: 3 } }));
const CODE = cr.code, CODE2 = CODE + "R2", CODE3 = CODE + "R3";
// The parent's retry alarm re-delivers TOUR_RETRY_MS (250 ms here) after an interrupted delivery. A check that inspects
// the INTERRUPTED state holds the alarm first and releases it afterwards (TEST_MODE flag read by retryTourDeliveries),
// so what it reads does not depend on the test out-running the alarm on a slow host (see p0_tour_integrity_test.mjs).
const holdAlarm = (on) => setFlag(CODE, "__tourHoldAlarm", on ? true : null);
const adm = async (b, a = MGR) => J(await post(`/api/org/${org}/tournament/${CODE}/admin`, a, b));
const view = async () => J(await get(`/api/tournament/${CODE}`, MGR));
const gateOf = async (n) => (await view()).rounds[n - 1].gate;
const waitConfirmed = async (n, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const g = await gateOf(n); if (g && !g.pending) return g; await sleep(100); } return null; };

await adm({ action: "publish" });
const reg = []; for (let i = 0; i < 6; i++) reg.push((await J(await post(`/api/tournament/${CODE}/register`, G[i], { name: G[i].name, hcpIndex: 5 + i }))).pid);
const [A, B, C, D, E, F] = reg;
await adm({ action: "drawGroups" });
ok((await adm({ action: "start" })).ok, "3-round event started (check-in required)");
for (const pid of reg) await adm({ action: "checkin", pid }, PRO);
let sk = {}; for (let i = 0; i < 6; i++) sk[reg[i]] = (await J(await post(`/api/tournament/${CODE}/play`, G[i], {}))).sk;
{
  const cs = {}; for (const pid of reg) cs[pid] = await scorer(CODE, pid, sk[pid]);
  await Promise.all(reg.map(async (pid) => { for (let h = 1; h <= 18; h++) await submit(cs[pid], opScore(pid, h, PARS[h - 1])); }));
  Object.values(cs).forEach((c) => c.close());
}
ok((await adm({ action: "completeRound" })).ok, "round 1 complete (parent-hosted, atomic gate)");
ok((await gateOf(1)).atomic === true && (await gateOf(1)).pending === false, "round 1's gate is atomic with the record (never pending)");
let r = await adm({ action: "startRound" });
ok(r.ok && r.code === CODE2 && r.projection === "delivered" && r.gate?.confirmed?.includes(2), "round 2 started: projection delivered and CONFIRMED (verified ack)");
for (const pid of reg) await adm({ action: "checkin", pid }, PRO);
let g = await gateOf(2);
let cp = (await raw(CODE2, ["tourChild"])).tourChild;
let pp = (await raw(CODE, ["tourProj:2"]))["tourProj:2"];
ok(g && !g.pending && g.ack === g.seq && cp.seq === pp.seq && pp.ack === pp.seq, `after check-ins: parent intent v${pp.seq} acknowledged, child holds exactly v${cp.seq}`);
const c2 = {}; for (let i = 0; i < 6; i++) c2[reg[i]] = await scorer(CODE2, reg[i], (await J(await post(`/api/tournament/${CODE}/play`, G[i], {}))).sk);
let ack = await score(c2[A], A);
ok(ack?.applied === true, "round 2 scoring open for an eligible, checked-in golfer");

// ---------------------------------------------------------------- S1 network failure on fan-out: DQ
await adm({ action: "__failChild", n: 2, on: true, mode: "before" });
r = await adm({ action: "status", pid: C, status: "dq", reason: "Wrong ball, not corrected" });
ok(r.ok && r.gate?.pending?.includes(2) && !r.gate.confirmed.includes(2), "DQ committed in the parent; round 2 reported PENDING (push failed)");
g = await gateOf(2);
ok(g.pending && g.lastErr === "injected" && g.effectiveBy && g.effectiveBy - g.since === LEASE, "pending gate shows the error and the lease bound (takes effect by since + lease)");
cp = (await raw(CODE2, ["tourChild"])).tourChild;
ok(cp.seq < g.seq && cp.entries[C].ok === true, "the child has NOT received the DQ (still a permissive projection)");
await sleep(LEASE + 100);
ack = await score(c2[C], C);
ok(ack?.applied === false && ack.error === "entry-dq" && !ack.transient, "DQ'd golfer's score once the lease expired: the child re-verified with the parent and refused for good");
cp = (await raw(CODE2, ["tourChild"])).tourChild;
const pulledAt = cp.appliedAt;
ok(cp.seq === g.seq, "the child PULLED the parent's durable intent (same version)");
ok((await gateOf(2)).pending === true, "still pending at the parent: only a verified ack completes the change");
await adm({ action: "__failChild", n: 2, on: false });
g = await waitConfirmed(2);
ok(g && g.ack === g.seq, "alarm re-delivery confirmed the change with no organizer action");
cp = (await raw(CODE2, ["tourChild"])).tourChild;
ok(cp.appliedAt === pulledAt && cp.seq === g.seq, "re-delivery of the same version was idempotent (acknowledged, not re-applied)");

// ---------------------------------------------------------------- S2 lease bound: push AND verification failing (suspend)
await sleep(LEASE + 100);
ack = await score(c2[A], A); // stale lease -> verified -> renewed now
ok(ack?.applied === true, "stale lease re-verified with the parent; score accepted");
const leaseStart = Date.now();
await adm({ action: "__failChild", n: 2, on: true, mode: "before", gate: true });
r = await adm({ action: "suspend", reason: "Lightning" });
ok(r.ok && r.gate.pending.includes(2), "suspend committed; round 2 pending");
ack = await score(c2[A], A);
const inLease = Date.now() - leaseStart < LEASE;
ok(ack && (ack.applied === true ? inLease : ack.transient === true), `inside the unexpired lease the child may still accept (bounded window, ${inLease ? "inside" : "outside"} lease) — never after it`);
await sleep(LEASE + 100);
ack = await score(c2[A], A);
ok(ack?.applied === false && ack.error === "gate-unverified" && ack.transient === true, "lease expired + parent unreachable: refused TRANSIENTLY (restrictive-wins; the score stays queued on the phone)");
await adm({ action: "__failChild", n: 2, on: true, mode: "before", gate: false });
ack = await score(c2[A], A);
ok(ack?.applied === false && ack.error === "tournament-suspended" && ack.transient === true, "verification reachable again: the child learns the suspension before accepting");
await adm({ action: "__failChild", n: 2, on: false });
ok(!!(await waitConfirmed(2)), "suspension confirmed by re-delivery");
r = await adm({ action: "resume" });
ok(r.ok && r.gate.confirmed.includes(2) && r.gate.pending.length === 0, "resume delivered and confirmed in the same action");
ack = await score(c2[A], A);
ok(ack?.applied === true, "after a confirmed resume scoring continues");

// ---------------------------------------------------------------- S3 parent crash mid-write
await setFlag(CODE, "__tourCrash", "beforeIntent");
const before = (await raw(CODE, ["tourProj:2"]))["tourProj:2"];
r = await adm({ action: "status", pid: D, status: "wd", reason: "Injury" });
let v = await view();
const after = (await raw(CODE, ["tourProj:2"]))["tourProj:2"];
ok(r.s === 500 && v.roster.find((x) => x.pid === D).status === "active" && after.seq === before.seq && !v.audit.some((x) => x.action === "entry-status" && x.detail?.pid === D), "crash BEFORE the commit: no record change, no intent, no audit — the WD never happened");
ack = await score(c2[D], D);
ok(ack?.applied === true, "…and the golfer may still score (consistent with the record)");
await adm({ action: "__failChild", n: 2, on: true, mode: "before" });
await setFlag(CODE, "__tourCrash", "afterIntent");
r = await adm({ action: "checkin", pid: B, on: false }, PRO);
v = await view();
const al = await raw(CODE, [], { alarm: true });
ok(r.s === 500 && v.roster.find((x) => x.pid === B).checkedIn === false && v.rounds[1].gate.pending && v.audit.some((x) => x.action === "check-in-cleared" && x.detail?.pid === B), "crash AFTER the commit, before any fan-out: check-in revocation + audit + intent all durable, reported pending");
ok(al.alarm != null, "the retry alarm was armed in the same commit");
await sleep(LEASE + 100);
ack = await score(c2[B], B);
ok(ack?.applied === false && ack.error === "not-checked-in" && ack.transient, "the child enforces the revocation it never received (lease expired -> verified)");
await adm({ action: "__failChild", n: 2, on: false });
ok(!!(await waitConfirmed(2)), "the interrupted fan-out completed from the alarm");
r = await adm({ action: "checkin", pid: B, on: true }, PRO);
ok(r.ok && r.gate.confirmed.includes(2), "check-in restored (permissive) and confirmed");
ack = await score(c2[B], B);
ok(ack?.applied === true, "B scores again");

// ---------------------------------------------------------------- S4 lost acknowledgements
await adm({ action: "__failChild", n: 2, on: true, mode: "after" });
r = await J(await post(`/api/tournament/${CODE}/self`, G[5], { action: "withdraw" }));
ok(r.ok && r.gate?.pending?.includes(2), "self-withdrawal: child applied it but the ack was lost -> pending");
cp = (await raw(CODE2, ["tourChild"])).tourChild;
pp = (await raw(CODE, ["tourProj:2"]))["tourProj:2"];
ok(cp.seq === pp.seq && pp.ack < pp.seq && cp.entries[F].ok === false, "child holds the new version; parent has not recorded an ack");
ack = await score(c2[F], F);
ok(ack?.applied === false && ack.error === "entry-wd" && !ack.transient, "the withdrawn golfer is refused at once");
const appliedOnce = cp.appliedAt;
await adm({ action: "__failChild", n: 2, on: false });
r = await adm({ action: "sync" });
ok(r.ok && r.pending.length === 0, "sync: the retry is acknowledged (exact version echoed)");
cp = (await raw(CODE2, ["tourChild"])).tourChild;
ok(cp.appliedAt === appliedOnce, "the retried version was not applied twice");
r = await adm({ action: "sync" });
ok(r.ok && r.pending.length === 0 && (await raw(CODE2, ["tourChild"])).tourChild.seq === cp.seq, "repeated sync is idempotent (no new version, nothing re-applied)");
await setFlag(CODE, "__tourLoseAck", true);
r = await adm({ action: "status", pid: E, status: "nc", reason: "Card not returned" });
ok(r.ok && r.gate.pending.includes(2), "eligibility change (NC) with the ack lost at the PARENT -> pending");
ack = await score(c2[E], E);
ok(ack?.applied === false && ack.error === "entry-nc", "the child already enforces it");
r = await adm({ action: "sync" });
ok(r.ok && r.pending.length === 0, "sync completes it (duplicate delivery echoes the same version)");

// ---------------------------------------------------------------- S5 stale projection replay
cp = (await raw(CODE2, ["tourChild"])).tourChild;
pp = (await raw(CODE, ["tourProj:2"]))["tourProj:2"];
const permissive = JSON.parse(JSON.stringify(pp.p)); for (const k of Object.keys(permissive.entries)) permissive.entries[k] = { ok: true, checkedIn: true };
let rp = await doPost(CODE2, "/tour/child/project", { seq: cp.seq - 1, p: permissive, issuedAt: Date.now() });
ok(rp.ok && rp.dup && rp.seq === cp.seq, "an OLDER projection replayed to the child is ignored and the current version echoed");
ack = await score(c2[C], C);
ok(ack?.applied === false && ack.error === "entry-dq", "…the DQ stands (a stale projection never reopens anything)");
rp = await doPost(CODE2, "/tour/child/project", { seq: cp.seq + 50, p: { ...permissive, parent: "ZZZZZZ" }, issuedAt: Date.now() });
ok(rp.ok === false && rp.error === "not-a-child", "a projection from any object but the parent is refused");
rp = await doPost(CODE, "/tour/gate", { n: 2, child: "NOPE" });
ok(rp.ok === false && rp.s === 403, "the parent answers lease verification only for its own child round");

// ---------------------------------------------------------------- S6 a burst of scores racing a confirmed suspension
const burst = [];
for (const pid of [A, B, D]) for (let k = 0; k < 5; k++) { const h = hole(pid); burst.push(submit(c2[pid], opScore(pid, h, 5)).then((a) => ({ pid, h, a }))); }
r = await adm({ action: "suspend", reason: "Storm" });
const res = await Promise.all(burst);
ok(r.ok && r.gate.confirmed.includes(2), "suspension confirmed by the child within the action");
let st2 = await roundState(CODE2);
const appl = res.filter((x) => x.a?.applied), refu = res.filter((x) => x.a && x.a.applied === false);
ok(appl.length + refu.length === res.length && appl.every((x) => st2.scores[x.pid]?.[x.h] === 5) && refu.every((x) => st2.scores[x.pid]?.[x.h] == null && x.a.transient), `race: applied <=> stored, refused <=> not stored + transient (${appl.length}/${refu.length})`);
ack = await score(c2[A], A);
ok(ack?.applied === false && ack.error === "tournament-suspended", "after the confirmed suspension nothing is accepted");
await adm({ action: "resume" });

// ---------------------------------------------------------------- S7 a permissive change converges too (reinstatement)
await adm({ action: "__failChild", n: 2, on: true, mode: "before" });
r = await adm({ action: "status", pid: C, status: "active", reason: "Ruling reversed on appeal" });
ok(r.ok && r.gate.pending.includes(2), "reinstatement committed; delivery pending");
ack = await score(c2[C], C);
if (!ack?.applied) console.log("   S7 ack", JSON.stringify(ack), JSON.stringify((await raw(CODE2, ["tourChild"])).tourChild.entries[C]));
ok(ack?.applied === true, "the child verified before refusing: the reinstated golfer's score is accepted, not dropped");
await adm({ action: "__failChild", n: 2, on: false });
ok(!!(await waitConfirmed(2)), "reinstatement confirmed");

// ---------------------------------------------------------------- S8 cancel a round with the push failing
await adm({ action: "__failChild", n: 2, on: true, mode: "before" });
r = await adm({ action: "cancelRound", reason: "Course closed" });
ok(r.ok && r.gate.pending.includes(2), "round 2 cancelled in the parent; pending at the child");
await sleep(LEASE + 100);
ack = await score(c2[A], A);
ok(ack?.applied === false && ack.error === "round-cancelled" && !ack.transient, "after the lease the child refuses: round cancelled");
await adm({ action: "__failChild", n: 2, on: false });
ok(!!(await waitConfirmed(2)), "cancellation confirmed");
cp = (await raw(CODE2, ["tourChild"])).tourChild;
rp = await doPost(CODE2, "/tour/child/project", { seq: cp.seq + 10, p: { ...permissive, status: "live" }, issuedAt: Date.now() });
ok(rp.ok === false && rp.error === "round-closed", "a NEWER but non-reopen projection can't reopen a closed round (restrictive-wins)");
ok((await raw(CODE2, ["tourChild"])).tourChild.status === "cancelled", "the closed round stays closed");

// ---------------------------------------------------------------- round 3: finalize under failure
r = await adm({ action: "startRound" });
ok(r.ok && r.code === CODE3, "round 3 started");
for (const pid of [A, B, C, D]) await adm({ action: "checkin", pid }, PRO);
const c3 = {}; for (const i of [0, 1, 2, 3]) c3[reg[i]] = await scorer(CODE3, reg[i], (await J(await post(`/api/tournament/${CODE}/play`, G[i], {}))).sk);
for (const pid of [A, B, C, D]) nextHole[pid] = 0;
for (const pid of [A, B, C]) for (let k = 0; k < 18; k++) await score(c3[pid], pid);
for (let k = 0; k < 6; k++) await score(c3[D], D);
// S9 finalize while the child can't be closed
await adm({ action: "__failChild", n: 3, on: true, mode: "before" });
r = await adm({ action: "finalize", ncIncomplete: true });
v = await view();
ok(r.s === 503 && r.error === "round-unreachable" && v.status !== "finalized" && v.rounds[2].status === "live", "finalize refused (503) when the round can't be closed; nothing official");
ok(v.audit.some((x) => x.action === "round-close-rolled-back" && x.detail?.why === "unacknowledged"), "the unacknowledged close was rolled back by a newer intent (audited)");
await adm({ action: "__failChild", n: 3, on: false });
ok(!!(await waitConfirmed(3)), "rollback delivered");
ack = await score(c3[D], D);
ok(ack?.applied === true, "round 3 is still open for play (never left closed while the record says live)");
// S10 lost ack on the close
await adm({ action: "__failChild", n: 3, on: true, mode: "after" });
r = await adm({ action: "finalize", ncIncomplete: true });
ok(r.s === 503 && (await view()).status !== "finalized", "close applied but its ack lost: finalize refused");
ack = await score(c3[D], D);
ok(ack?.applied === true, "the child was reopened by the rollback (applied even though its ack was lost too)");
await adm({ action: "__failChild", n: 3, on: false });
ok((await adm({ action: "sync" })).pending.length === 0, "sync completes the rollback");
// S11 parent dies after the child closed, before the record commits
await holdAlarm(true); // the alarm rolls the orphaned close back by itself; hold it while the closed child is observed
await setFlag(CODE, "__tourCrashSettle", true);
r = await adm({ action: "finalize", ncIncomplete: true });
v = await view();
ok(r.s === 500 && v.status !== "finalized" && v.rounds[2].status === "live", "interrupted completion: the record never committed");
ack = await score(c3[D], D);
await holdAlarm(false);
ok(ack?.applied === false && ack.error === "round-complete", "…the child is closed meanwhile (fails closed)");
r = await adm({ action: "sync" });
v = await view();
ok(r.ok && r.pending.length === 0 && v.audit.some((x) => x.action === "round-close-rolled-back" && x.actor === "system"), "Retry now reconciles: the orphaned close is rolled back explicitly (audited)");
ack = await score(c3[D], D);
ok(ack?.applied === true, "round 3 open again, consistent with the record");
// S12 finalize for real, racing scores; then nothing reopens it
const race = []; for (let k = 0; k < 6; k++) { const h = hole(D); race.push(submit(c3[D], opScore(D, h, 4)).then((a) => ({ h, a }))); }
r = await adm({ action: "finalize", ncIncomplete: true });
const rr = await Promise.all(race);
ok(r.ok && r.status === "finalized" && r.version === 1, "finalized (round 3 closed atomically with its card read)");
const st3 = await roundState(CODE3);
v = await view();
const offD = v.official.agg[0].rows.find((x) => x.pid === D);
ok(rr.every((x) => (x.a?.applied ? st3.scores[D][x.h] === 4 : st3.scores[D]?.[x.h] == null)), "every racing score is either in the closed card or refused");
ok(offD && offD.rounds[2] && offD.rounds[2].strokes === Object.values(st3.scores[D] || {}).reduce((a, b) => a + b, 0), "official round-3 strokes equal the child's authoritative card");
cp = (await raw(CODE3, ["tourChild"])).tourChild;
rp = await doPost(CODE3, "/tour/child/project", { seq: cp.seq + 99, p: { ...(await raw(CODE, ["tourProj:3"]))["tourProj:3"].p, status: "live" }, issuedAt: Date.now() });
ok(rp.ok === false && rp.error === "round-closed", "a replayed live projection can't reopen the finalized round");
ack = await score(c3[A], A);
ok(ack?.applied === false, "finalized round accepts nothing");

// ---------------------------------------------------------------- corrections after official
r = await adm({ action: "correct", pid: A, round: 3, hole: 1, strokes: 3 });
ok(r.error === "reason-required", "a finalized correction needs a reason");
r = await adm({ action: "status", pid: B, status: "dq" });
ok(r.error === "reason-required", "an official status change needs a reason");
r = await adm({ action: "correct", pid: A, round: 3, hole: 1, strokes: 3, reason: "Attested birdie" });
v = await view();
ok(r.ok && r.version === 2 && v.status === "corrected" && (await roundState(CODE3)).scores[A][1] === 3, "correction writes the child card and publishes v2");
ok(v.audit.some((x) => x.action === "correction" && x.detail?.version === 2 && x.detail?.reason === "Attested birdie" && x.detail?.from === 4 && x.detail?.to === 3), "the correction is audited with reason, before/after and version");
// strict authoritative reads: an unreadable round never counts as an empty card
await adm({ action: "__failChild", n: 2, on: true, mode: "before" });
await setFlag(CODE2, "__tourFailScores", true);
r = await adm({ action: "penalty", pid: A, strokes: 2, round: 3, reason: "Slow play" });
v = await view();
ok(r.s === 503 && r.error === "round-unreachable" && v.official.version === 2, "a correction that can't read every round is refused (no official version from partial cards)");
ok(Array.isArray(v.unreadable) && v.unreadable.includes(2), "the read-only view says which round it could not read");
await setFlag(CODE2, "__tourFailScores", null);
await adm({ action: "__failChild", n: 2, on: false });
r = await adm({ action: "penalty", pid: A, strokes: 2, round: 3, reason: "Slow play" });
ok(r.ok && (await view()).official.version === 3, "with every round readable the correction publishes v3");
v = await view();
ok(JSON.stringify(v.audit.filter((x) => (x.action === "correction" || x.action === "finalized") && x.detail?.version).map((x) => x.detail.version).sort((a, b) => a - b)) === JSON.stringify(v.officialLog.map((x) => x.version)), "audit and official log agree version for version (no orphan from the refused attempt)");

// ---------------------------------------------------------------- cancel the WHOLE event with the push failing
{
  const cc = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Cancel Cup", startsAt, course: COURSE, format: "gross", rounds: 2, laterRounds: [{ startsAt: startsAt + 86400000, course: COURSE }], checkin: "off" } }));
  const K = cc.code; const kAdm = async (b) => J(await post(`/api/org/${org}/tournament/${K}/admin`, MGR, b));
  await kAdm({ action: "publish" });
  const kp = []; for (const i of [0, 1]) kp.push((await J(await post(`/api/tournament/${K}/register`, G[i], { name: G[i].name, hcpIndex: 8 }))).pid);
  await kAdm({ action: "start" });
  const kc = []; for (const i of [0, 1]) kc.push(await scorer(K, kp[i], (await J(await post(`/api/tournament/${K}/play`, G[i], {}))).sk));
  for (const i of [0, 1]) for (let h = 1; h <= 18; h++) await submit(kc[i], opScore(kp[i], h, 4));
  await kAdm({ action: "completeRound" }); await kAdm({ action: "startRound" });
  const k2 = await scorer(K + "R2", kp[0], (await J(await post(`/api/tournament/${K}/play`, G[0], {}))).sk);
  ack = await submit(k2, opScore(kp[0], 1, 4));
  ok(ack?.applied === true, "event B: round 2 live");
  await kAdm({ action: "__failChild", n: 2, on: true, mode: "before" });
  r = await kAdm({ action: "cancel", reason: "Club closed for the season" });
  ok(r.ok && r.status === "cancelled" && r.gate.pending.includes(2), "event cancelled; round 2 pending");
  await sleep(LEASE + 100);
  ack = await submit(k2, opScore(kp[0], 2, 4));
  ok(ack?.applied === false && ack.error === "round-cancelled", "the child enforces the cancellation after the lease");
  await kAdm({ action: "__failChild", n: 2, on: false });
  const t0 = Date.now(); let kg = null; while (Date.now() - t0 < 5000) { kg = (await J(await get(`/api/tournament/${K}`, MGR))).rounds[1].gate; if (!kg.pending) break; await sleep(100); }
  ok(kg && !kg.pending, "cancellation confirmed from the alarm");
  kc.forEach((c) => c.close()); k2.close();
}

Object.values(c2).forEach((c) => c.close()); Object.values(c3).forEach((c) => c.close());
await mf.dispose();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
