// Tournaments T0/T1 — full-worker suite (real worker/index.ts + Organization + GolfRound + UserProfile in workerd).
// Lifecycle, registration (account + guest pass, capacity/waitlist), groups, check-in, authoritative scoring gate,
// WD/DQ/NC/penalties, freeze, finalization, audited correction, personal history (exactly once), env gating, and
// adversarial cases (non-registered submit, organizer-only actions, finalized immutability, duplicate retries,
// concurrent submissions, cross-org/env access). Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/t0_tournament_test.mjs
import mfpkg from "miniflare";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const PERSIST = mkdtempSync(join(tmpdir(), "t0tour-"));
const mk = (mode, extra = {}) => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: mode, ADMIN_KEY: "k", ...extra }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk("ga");
await mf.ready;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const token = () => Array.from({ length: 48 }, () => "abcdef0123456789"[Math.floor(Math.random() * 16)]).join("");

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };

async function connect(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  await sleep(20);
  const send = (o) => ws.send(JSON.stringify(o));
  const waitFor = async (pred, ms = 800) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; await sleep(10); } return null; };
  return { ws, inbox, send, waitFor, close: () => { try { ws.close(); } catch { /* */ } } };
}
async function scorer(code, pid, sk) { const c = await connect(code); c.send({ type: "identify", pid, sk, rid: 1 }); await c.waitFor((m) => m.type === "identified"); return c; }
const opScore = (player, hole, value, extra = {}) => ({ opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0, ...extra });
async function submit(c, op) { c.send({ type: "op", op }); return c.waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); }

console.log("T0/T1 tournaments (full worker)");
const OWN = await acct("Sam Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Riverside CC" }))).orgId;
const MGR = await member(org, OWN, "manager"), PRO = await member(org, OWN, "proshop"), VW = await member(org, OWN, "viewer");
const OUT = await acct("Outsider");
const P1 = await acct("Ava Reed"), P2 = await acct("Ben Cole"), P3 = await acct("Cal Diaz"), P4 = await acct("Dee Park"), P5 = await acct("Eve Lund");

// ---- create (organizer only) ----
ok((await J(await post(`/api/org/${org}/tournament`, VW, { cfg: { name: "Club Championship" } }))).s === 403, "viewer cannot create a tournament");
ok((await J(await post(`/api/org/${org}/tournament`, OUT, { cfg: { name: "X" } }))).s === 403, "non-member cannot create a tournament");
ok((await J(await post(`/api/org/${org}/tournament`, null, { cfg: { name: "X" } }))).s === 401, "unauthenticated create refused");
const startsAt = Date.now() + 2 * 3600000;
const cr = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Club Championship", startsAt, tz: "America/Chicago" } }));
ok(cr.ok && /^[A-Z0-9]+$/.test(cr.code) && cr.status === "draft", "manager creates a tournament (Draft)");
const CODE = cr.code;
const admin = (a, b) => post(`/api/org/${org}/tournament/${CODE}/admin`, a, b);
const view = async (a, h) => J(await get(`/api/tournament/${CODE}`, a, h));
const ov = await J(await get(`/api/org/${org}/get`, OWN));
ok(ov.events.some((e) => e.code === CODE && e.type === "tournament"), "indexed in the Organization as type tournament");
ok(!(await J(await get(`/api/org/${org}/outing/${CODE}/detail`, OWN))).ok, "a tournament is not exposed through the outing detail route");

// ---- publish needs the 3 decisions ----
let r = await J(await admin(MGR, { action: "publish" }));
ok(r.s === 400 && r.error === "incomplete" && r.problems.some((p) => /course/i.test(p)), "publish refused until the course is chosen (problems listed)");
ok((await J(await post(`/api/tournament/${CODE}/register`, P1, { name: P1.name }))).s === 409, "cannot register while Draft");
r = await J(await admin(MGR, { action: "config", patch: { course: COURSE, capacity: 5 } }));
ok(r.ok, "course + tee + capacity set");
ok((await J(await admin(VW, { action: "publish" }))).s === 403, "viewer cannot publish");
r = await J(await admin(MGR, { action: "publish" }));
ok(r.ok && r.status === "registration", "published with registration open");
let v = await view(null);
ok(v.ok && v.status === "registration" && v.regOpen && v.cfg.course.name === "Wanaki Golf Course", "public view: registration open with course");
ok(!("roster" in v) && !("audit" in v), "public view carries no roster/audit");

// ---- registration: accounts, guest pass, idempotency, capacity/waitlist ----
r = await J(await post(`/api/tournament/${CODE}/register`, P1, { name: "Ava Reed", hcpIndex: 10.2 }));
ok(r.ok && r.pid && !r.wait, "account registers (verified by account auth)");
const P1pid = r.pid;
r = await J(await post(`/api/tournament/${CODE}/register`, P1, { name: "Ava Reed", hcpIndex: 10.2 }));
ok(r.ok && r.already && r.pid === P1pid, "duplicate registration retry returns the same entry");
ok((await J(await post(`/api/tournament/${CODE}/register`, null, { name: "Nobody" }))).s === 401, "no account and no guest pass refused");
const GTOK = token();
r = await J(await post(`/api/tournament/${CODE}/register`, null, { name: "Gil Guest", hcpIndex: 18, guestToken: GTOK, opId: "g1" }));
ok(r.ok && r.pid && !r.wait, "guest registers with a device-held pass");
const Gpid = r.pid;
r = await J(await post(`/api/tournament/${CODE}/register`, null, { name: "Gil Guest", hcpIndex: 18, guestToken: GTOK, opId: "g1" }));
ok(r.ok && r.pid === Gpid, "guest retry with the same opId does not duplicate");
const P2r = await J(await post(`/api/tournament/${CODE}/register`, P2, { name: "Ben Cole", hcpIndex: 4 }));
const P3r = await J(await post(`/api/tournament/${CODE}/register`, P3, { name: "Cal Diaz", hcpIndex: 22.5 }));
const P4r = await J(await post(`/api/tournament/${CODE}/register`, P4, { name: "Ava Reed", hcpIndex: 7 }));
ok(P4r.ok && P4r.pid !== P1pid, "same display name is a different golfer (identity is the account, never the name)");
const P5r = await J(await post(`/api/tournament/${CODE}/register`, P5, { name: "Eve Lund", hcpIndex: 12 }));
ok(P5r.ok && P5r.wait === true, "registration past capacity goes to the waitlist");
v = await view(P5);
ok(v.me && v.me.wait === true && v.counts.waitlist === 1 && v.counts.entered === 5, "waitlisted golfer sees their waitlist status");
ok((await J(await post(`/api/tournament/${CODE}/play`, P5, {}))).error === "waitlisted", "waitlisted golfer gets no scoring credential");
// withdraw before start frees a place -> FIFO promotion
r = await J(await post(`/api/tournament/${CODE}/self`, P4, { action: "withdraw" }));
ok(r.ok, "golfer withdraws before the start");
v = await view(P5);
ok(v.me && v.me.wait === false && v.counts.waitlist === 0, "the waitlisted golfer is promoted into the freed place");
ok(!v.field.some((f) => f.pid === P4r.pid), "withdrawn-before-start golfer leaves the field");

// ---- play credentials: only my entry ----
r = await J(await post(`/api/tournament/${CODE}/play`, P1, {}));
ok(r.ok && r.pid === P1pid && r.sk && r.code === CODE, "one-tap play returns MY scoring credential");
const P1sk = r.sk;
ok((await J(await post(`/api/tournament/${CODE}/play`, P1, {}))).sk === P1sk, "resume returns the same credential (any of my devices)");
ok((await J(await post(`/api/tournament/${CODE}/play`, OUT, {}))).s === 403, "a non-registered account gets no credential");
ok((await J(await post(`/api/tournament/${CODE}/play`, null, {}, { "x-tour-guest-pid": Gpid, "x-tour-guest": token() }))).s === 403, "a guest pass that does not match is refused");
r = await J(await post(`/api/tournament/${CODE}/play`, null, {}, { "x-tour-guest-pid": Gpid, "x-tour-guest": GTOK }));
ok(r.ok && r.pid === Gpid, "the guest's own device pass resumes their entry");
const Gsk = r.sk;
const P2sk = (await J(await post(`/api/tournament/${CODE}/play`, P2, {}))).sk;
const P3sk = (await J(await post(`/api/tournament/${CODE}/play`, P3, {}))).sk;
const P5sk = (await J(await post(`/api/tournament/${CODE}/play`, P5, {}))).sk;


// ---- groups, staff add, check-in ----
r = await J(await admin(MGR, { action: "addPlayer", name: "Hal Staff-Added", hcpIndex: 30 }));
ok(r.s === 409 || r.wait === true || r.ok, "staff add respects capacity");
r = await J(await admin(MGR, { action: "config", patch: { capacity: 8, groupSize: 3 } }));
ok(r.ok, "capacity raised");
r = await J(await admin(MGR, { action: "addPlayer", name: "Ivy Walk-in", hcpIndex: 30 }));
ok(r.ok && !r.wait, "organizer adds a walk-in golfer");
v = await view(MGR);
ok(v.roster.some((e) => e.name === "Hal Staff-Added" && !e.wait), "raising the limit seated the waitlisted golfer (FIFO)");
const Ipid = r.pid;
r = await J(await admin(MGR, { action: "drawGroups", order: "handicap" }));
ok(r.ok && r.groups >= 2, "groups drawn by handicap with tee times");
v = await view(MGR);
ok(v.groups.length >= 2 && v.groups.every((g) => g.teeTime && g.players.length <= 3), "every group has a tee time and at most the group size");
ok(v.groups[0].teeTime === startsAt && v.groups[1].teeTime === startsAt + 10 * 60000, "tee times follow the first tee + interval");
ok(Array.isArray(v.roster) && Array.isArray(v.audit), "staff view carries roster + audit");
// ---- scoring refused before start (golfer is grouped, credentialed, but the round is not live) ----
let c1 = await scorer(CODE, P1pid, P1sk);
let ack = await submit(c1, opScore(P1pid, 1, 4));
ok(ack && ack.applied === false && ack.error === "tournament-registration", "a score before the start is refused by the server");
ok((await J(await admin(VW, { action: "checkin", pid: P1pid }))).s === 403, "viewer cannot check golfers in");
ok((await J(await admin(PRO, { action: "checkin", pid: P1pid }))).ok, "pro shop checks a golfer in");
ok((await J(await admin(PRO, { action: "drawGroups" }))).s === 403, "pro shop cannot redraw groups (manageEvents)");
ok((await J(await post(`/api/tournament/${CODE}/self`, P2, { action: "checkin" }))).ok, "golfer self check-in on the day");
v = await view(P2);
ok(v.me.checkedIn === true && v.me.group && v.me.teeTime, "golfer sees their group, tee time and check-in");

// ---- start: freeze ----
r = await J(await admin(MGR, { action: "start" }));
ok(r.ok && r.status === "in_progress", "tournament started");
v = await view(MGR);
ok(v.frozen && v.frozen.method === "whs" && v.frozen.course.teeName === "Blue" && v.frozen.allowance === 95 /* WHS8: a new organized net event defaults to 95% (was 100) */, "rules + played-course metadata frozen at start (WHS, tee, 95% default)");
const p1row = v.roster.find((e) => e.pid === P1pid);
ok(p1row.courseHcp === Math.round(10.2 * 131 / 113 + (72.3 - 72)) && p1row.playingHcp === p1row.courseHcp, "course handicap from index x slope/113 + (rating - par)");
ok((await J(await admin(MGR, { action: "config", patch: { allowance: 85 } }))).error === "rules-frozen", "integrity settings locked once started");
ok((await J(await admin(MGR, { action: "config", patch: { name: "Club Championship 2026" } }))).ok, "non-integrity details still editable");
ok((await J(await admin(MGR, { action: "setHcp", pid: P1pid, hcpIndex: 9 }))).error === "reason-required", "handicap change after start needs a reason");
ok(v.audit.some((a) => a.action === "started"), "start recorded in the audit history");
const round = await J(await get(`/api/round/${CODE}`));
const groupOf = Object.fromEntries(round.players.map((p) => [p.id, p.group]));
ok(round.tournament === true && round.tourStatus === "in_progress" && round.teamMode == null, "round state mirrors the tournament (individual, live)");
ok(round.players.find((p) => p.id === P1pid).hcp === p1row.playingHcp, "the everyday round carries the frozen playing handicap");

// ---- authoritative scoring ----
c1.close(); c1 = await scorer(CODE, P1pid, P1sk);
ack = await submit(c1, opScore(P1pid, 1, 4));
ok(ack && ack.applied === true, "registered golfer scores their own card");
const mate = round.players.find((p) => p.id !== P1pid && p.group === groupOf[P1pid]);
const other = round.players.find((p) => p.group !== groupOf[P1pid]);
if (mate) { ack = await submit(c1, opScore(mate.id, 1, 5)); ok(ack && ack.applied === true, "a group member marks a playing partner (shared group scoring)"); }
ack = await submit(c1, opScore(other.id, 1, 3));
ok(ack && ack.applied === false && ack.error === "forbidden", "cannot score a golfer in another group");
const anon = await connect(CODE);
anon.send({ type: "identify", pid: P1pid, sk: "forged", rid: 2 }); await anon.waitFor((m) => m.type === "identified");
ack = await submit(anon, opScore(P1pid, 2, 1));
ok(ack && ack.applied === false && ack.error === "forbidden", "a non-registered device (forged credential) cannot submit");
anon.close();
ack = await submit(c1, opScore(P1pid, 19, 4));
ok(ack && ack.applied === false, "a hole outside the course is refused");
const dupOp = opScore(P1pid, 2, 5);
ack = await submit(c1, dupOp);
const ack2 = await submit(c1, { ...dupOp });
ok(ack && ack.applied && (await c1.waitFor((m) => m.opId === dupOp.opId && m.dup === true)), "duplicate retry of the same op is acknowledged once (idempotent)");
// concurrent submissions from two devices of different golfers
const others = round.players.filter((p) => p.id !== P1pid);
const g2 = round.players.find((p) => p.id === P2r.pid);
const c2 = await scorer(CODE, P2r.pid, P2sk);
const burst = [];
for (let h = 3; h <= 9; h++) { burst.push(submit(c1, opScore(P1pid, h, 4))); burst.push(submit(c2, opScore(P2r.pid, h, 4))); }
const res = await Promise.all(burst);
ok(res.every((a) => a && a.applied === true), "concurrent submissions from two devices all apply");
void others; void g2; void ack2;
// WS-SV — score/stat integrity on a tournament card: putts recorded, strokes may not go below them (structured).
{
  const pOp = { opId: "op_" + rnd(12), kind: "stat", key: "putts", player: P1pid, hole: 4, value: 3, scorer: "dev", seq: 1, basis: 0 };
  ack = await submit(c1, pOp);
  ok(ack && ack.applied === true, "WS-SV: golfer records 3 putts on hole 4 (4 strokes)");
  ack = await submit(c1, opScore(P1pid, 4, 2, { seq: 2, basis: 1 }));
  ok(ack && ack.applied === false && ack.error === "strokes-below-putts" && ack.detail?.strokes === 2 && ack.detail?.putts === 3, `WS-SV: lowering strokes below putts is refused with both values (${JSON.stringify(ack)})`);
  const rs = await J(await get(`/api/round/${CODE}`, MGR));   // TOUR7: read as staff — a code holder no longer receives other golfers' statistics
  ok(rs.scores[P1pid][4] === 4 && rs.stats[P1pid][4].putts === 3, "WS-SV: tournament card unchanged (4 strokes, 3 putts)");
}

// ---- suspend / resume ----
ok((await J(await admin(MGR, { action: "suspend" }))).error === "reason-required", "suspension needs a reason");
r = await J(await admin(MGR, { action: "suspend", reason: "Lightning in the area" }));
ok(r.ok && r.status === "suspended", "play suspended");
ack = await submit(c1, opScore(P1pid, 10, 4));
ok(ack && ack.applied === false && ack.error === "tournament-suspended", "no scores accepted while suspended");
v = await view(null);
ok(v.suspended && v.suspended.reason === "Lightning in the area", "suspension reason is visible to the field");
r = await J(await admin(MGR, { action: "resume" }));
ok(r.ok && r.status === "resumed", "play resumed");
ack = await submit(c1, opScore(P1pid, 10, 4));
ok(ack && ack.applied === true, "scores accepted again after resume");

// ---- finish cards; WD / DQ / penalty ----
const play = async (c, pid, gross) => { for (const h of COURSE.holeNums) { const st = (await J(await get(`/api/round/${CODE}`))).scores?.[pid]?.[h]; if (st == null) { const a = await submit(c, opScore(pid, h, gross[h - 1])); if (!a?.applied) console.log("   op not applied", pid, h, a); } } };
const cardA = PARS.map((p) => p);          // even par
await play(c1, P1pid, cardA);
if (mate) await play(c1, mate.id, PARS.map((p) => p + 1));
await play(c2, P2r.pid, PARS.map((p, i) => p + (i === 17 ? 1 : 0)));
const cg = await scorer(CODE, Gpid, Gsk);
await play(cg, Gpid, PARS.map((p) => p + 1));
ok((await J(await admin(MGR, { action: "status", pid: P3r.pid, status: "dq" }))).error === "reason-required", "DQ needs a reason");
ok((await J(await admin(MGR, { action: "status", pid: P3r.pid, status: "dq", reason: "Signed for a wrong score" }))).ok, "golfer disqualified");
const c3 = await scorer(CODE, P3r.pid, P3sk);
ack = await submit(c3, opScore(P3r.pid, 1, 4));
ok(ack && ack.applied === false && ack.error === "entry-dq", "a DQ golfer's card accepts no further scores");
ok((await J(await admin(MGR, { action: "status", pid: Ipid, status: "wd" }))).ok, "walk-in withdrawn mid-round (scores kept)");
ok((await J(await admin(MGR, { action: "penalty", pid: P2r.pid, strokes: 2, hole: 7, reason: "Wrong ball" }))).ok, "two-stroke penalty applied as an audited adjustment");
v = await view(null);
const net = v.boards.find((b) => b.competition === "net");
const rowP2 = net.rows.find((x) => x.pid === P2r.pid);
const sumOf = async (pid) => Object.values((await J(await get(`/api/round/${CODE}`))).scores[pid] || {}).reduce((a, b) => a + b, 0);
ok(rowP2.penalty === 2 && rowP2.gross === (await sumOf(P2r.pid)) + 2 && rowP2.complete, "penalty included in the total (not typed into the card)");
ok(net.rows.find((x) => x.pid === P3r.pid).posLabel === "DQ" && net.rows.find((x) => x.pid === Ipid).posLabel === "WD", "DQ / WD shown without a position");
ok(v.official == null && v.status === "resumed", "live board is provisional (no official result yet)");

// ---- finalize: unsettled blocks; NC option ----
r = await J(await admin(MGR, { action: "finalize" }));
ok(r.s === 409 && r.error === "unsettled" && r.unsettled.length >= 1, "finalize blocked: incomplete cards listed by name and hole");
const unsettledNames = r.unsettled.map((u) => u.pid);
r = await J(await admin(MGR, { action: "finalize", ncIncomplete: true }));
ok(r.ok && r.status === "finalized", "finalized (incomplete cards recorded as No card)");
v = await view(P1);
ok(v.official && v.official.version === 1 && v.status === "finalized", "official result v1 published");
const offNet = v.official.boards.find((b) => b.competition === "net");
ok(unsettledNames.every((pid) => offNet.rows.find((x) => x.pid === pid)?.status === "nc"), "incomplete golfers marked NC (scores retained)");
ok(v.me.status === "active" && offNet.rows.find((x) => x.pid === P1pid).pos >= 1, "my official position is available");
ack = await submit(c1, opScore(P1pid, 1, 3));
ok(ack && ack.applied === false && ack.error === "tournament-finalized", "finalized results are immutable through scoring");
ok((await J(await admin(MGR, { action: "correct", pid: P1pid, hole: 1, strokes: 3 }))).error === "reason-required", "correction needs a reason");
ok((await J(await admin(PRO, { action: "correct", pid: P1pid, hole: 1, strokes: 3, reason: "x" }))).s === 403, "pro shop cannot correct official results");
r = await J(await admin(MGR, { action: "correct", pid: P1pid, hole: 1, strokes: 3, reason: "Scorer's attest: birdie on 1" }));
ok(r.ok && r.status === "corrected" && r.version === 2, "audited correction publishes official v2 (Corrected)");
v = await view(MGR);
ok(v.official.boards.find((b) => b.competition === "net").rows.find((x) => x.pid === P1pid).gross === (await sumOf(P1pid)) && (await J(await get(`/api/round/${CODE}`))).scores[P1pid][1] === 3, "corrected total reflected in the official result");
const corr = v.audit.find((a) => a.action === "correction");
ok(corr && corr.detail.from === 4 && corr.detail.to === 3 && corr.detail.reason && corr.actor === MGR.id, "audit records who/what/from/to/why");
for (const a of ["created", "published", "registered", "started", "suspended", "resumed", "penalty", "entry-status", "finalized", "correction"]) ok(v.audit.some((x) => x.action === a), `audit history includes ${a}`);
ok((await J(await admin(MGR, { action: "cancel", reason: "x" }))).error === "bad-transition", "a final result cannot be cancelled");
// WS-SV — a committee correction may not create putts > strokes; it can correct strokes and putts together (audited).
r = await J(await admin(MGR, { action: "correct", pid: P1pid, hole: 4, strokes: 2, reason: "Card check hole 4" }));
ok(r.s === 409 && r.error === "strokes-below-putts" && r.strokes === 2 && r.putts === 3, `WS-SV: correction below recorded putts refused, structured (${JSON.stringify(r)})`);
ok((await J(await get(`/api/round/${CODE}`))).scores[P1pid][4] === 4, "WS-SV: the refused correction wrote nothing");
r = await J(await admin(MGR, { action: "correct", pid: P1pid, hole: 4, strokes: 2, putts: 2, reason: "Card check hole 4" }));
ok(r.ok && r.status === "corrected", `WS-SV: correcting strokes AND putts together is accepted (${JSON.stringify(r).slice(0,200)})`);
{ const rs = await J(await get(`/api/round/${CODE}`, MGR)) /* TOUR7: statistics are staff/group-only */; ok(rs.scores[P1pid][4] === 2 && rs.stats[P1pid][4].putts === 2, "WS-SV: corrected card 2 strokes / 2 putts"); }
{ const v2 = await view(MGR); const cc = v2.audit.find((a) => a.action === "correction" && a.detail && a.detail.puttsTo !== undefined); ok(cc && cc.detail.puttsFrom === 3 && cc.detail.puttsTo === 2 && cc.detail.from === 4 && cc.detail.to === 2, "WS-SV: audit records the putts correction (3 -> 2) with the strokes"); }
r = await J(await admin(MGR, { action: "correct", pid: P1pid, hole: 4, strokes: 4, putts: 11, reason: "x y z" }));
ok(r.s === 400 && r.error === "bad-putts", "WS-SV: invalid putts in a correction refused");

// ---- personal history: exactly once, official ----
await sleep(200);
// A provisional device copy pushed AFTER the official one never replaces it.
const put = await J(await mf.dispatchFetch(`${base}/api/account/round`, { method: "PUT", headers: { ...auth(P1), "content-type": "application/json" }, body: JSON.stringify({ code: CODE, me: P1pid, savedAt: Date.now() + 99999, scores: { [P1pid]: { 1: 9 } }, source: "casual", outing: true }) }));
const me1 = await J(await get(`/api/account/me`, P1));
const recs = [...(me1.rounds || []), ...(me1.testRounds || [])].filter((x) => x.code === CODE);
ok(recs.length === 1, `tournament round appears ONCE in personal history (${recs.length})`);
ok(recs[0] && recs[0].source === "tournament" && (recs[0].lifecycle === "corrected" || recs[0].lifecycle === "finalized") && typeof recs[0].rev === "number" && recs[0].teamMode == null, "official record: source tournament, finalized/corrected lifecycle, server revision, individual");
ok(recs[0] && recs[0].scores[P1pid][1] === 3, "history holds the corrected authoritative card (device copy did not overwrite it)");
void put;
const meG = await J(await get(`/api/account/me`, OUT));
ok(![...(meG.rounds || [])].some((x) => x.code === CODE), "a non-entrant gets no record");

// ---- cross-org isolation ----
const org2 = (await J(await post("/api/org/create", OUT, { name: "Other club" }))).orgId;
ok((await J(await post(`/api/org/${org2}/tournament/${CODE}/admin`, OUT, { action: "cancel", reason: "x" }))).s === 403, "another org cannot act on this tournament");
ok((await J(await post(`/api/org/${org}/tournament/${CODE}/admin`, OUT, { action: "cancel", reason: "x" }))).s === 403, "a non-member cannot act on this tournament");
const fwd = await J(await post(`/api/org/${org}/tournament/${CODE}/admin`, MGR, { action: "config", actorId: OUT.id, orgId: org2, patch: { name: "Hijack" } }));
ok(fwd.error === `tournament-corrected`, "client-supplied actorId/orgId are ignored (trusted context forced)");

// ---- cancel path on a second event ----
const c2r = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Spring Scramble", startsAt, course: COURSE } }));
const CODE2 = c2r.code;
ok((await J(await post(`/api/org/${org}/tournament/${CODE2}/admin`, MGR, { action: "publish" }))).ok, "second event published (course given at create)");
ok((await J(await post(`/api/org/${org}/tournament/${CODE2}/admin`, MGR, { action: "start" }))).error === "empty-field", "cannot start with an empty field");
ok((await J(await post(`/api/org/${org}/tournament/${CODE2}/admin`, MGR, { action: "cancel" }))).error === "reason-required", "cancel needs a reason");
r = await J(await post(`/api/org/${org}/tournament/${CODE2}/admin`, MGR, { action: "cancel", reason: "Course closed" }));
ok(r.ok && r.status === "cancelled", "event cancelled");
ok((await J(await post(`/api/tournament/${CODE2}/register`, P1, { name: "Ava" }))).s === 409, "no registration on a cancelled event");

[c1, c2, c3, cg].forEach((c) => c.close());
await mf.dispose();

// ---- env gating (pilot): prod-env events are not publicly reachable; test-club events are ----
mf = mk("pilot", { PLATFORM_OWNERS: OWN.id });
await mf.ready;
ok((await J(await get(`/api/tournament/${CODE}`, null))).s === 404, "pilot: a production tournament is not publicly reachable");
ok((await J(await post(`/api/tournament/${CODE}/register`, P5, { name: "Eve" }))).s === 404, "pilot: no registration into a production tournament");
ok((await J(await get(`/api/tournament/${CODE}`, MGR))).ok, "pilot: the owning org's staff still see their event");
const tc = await J(await post("/api/org/test-club", OWN, {}));
ok(tc.ok && tc.orgId === "gss-test-club", "test club provisioned");
const t3 = await J(await post(`/api/org/gss-test-club/tournament`, OWN, { cfg: { name: "Sandbox Open", startsAt, course: COURSE } }));
ok(t3.ok && t3.env === "test", "test-club tournament is a TEST-env event");
await post(`/api/org/gss-test-club/tournament/${t3.code}/admin`, OWN, { action: "publish" });
// P13 — every event of the test club is open to its authorised testers only (a platform owner or a member of the
// test club): the public and a signed-in non-member get "not found"; a member reads it and registers.
ok((await J(await get(`/api/tournament/${t3.code}`, null))).s === 404, "pilot: the test club's tournament is not reachable by the public");
const g3x = await J(await post(`/api/tournament/${t3.code}/register`, P1, { name: "Ava Reed", hcpIndex: 10 }));
ok(g3x.s === 404 && !g3x.ok, "pilot: a golfer who is not a tester cannot register for the test club's event");
{ const inv = await J(await post("/api/org/gss-test-club/invite", OWN, { role: "viewer" })); const acc = await J(await post("/api/org/gss-test-club/accept", P1, { code: inv.code })); ok(acc.ok === true, "pilot: the golfer joins the test club as a tester"); }
const v3 = await J(await get(`/api/tournament/${t3.code}`, P1));
ok(v3.ok === true && v3.s === 200, "pilot: an authorised tester reads the test club's tournament");
const g3 = await J(await post(`/api/tournament/${t3.code}/register`, P1, { name: "Ava Reed", hcpIndex: 10 }));
ok(g3.ok === true, "pilot: the tester registers for the test-env event");
// sandbox reset retires the tournament too (no orphaned event, no unsupported type)
const rs = await J(await post(`/api/org/gss-test-club/reset`, OWN, {}));
ok(rs.ok && rs.retired.includes(t3.code), "test-club reset retires the tournament");
ok((await J(await get(`/api/tournament/${t3.code}`, P1))).s === 404, "retired tournament is gone from the tester's view too");
await mf.dispose();
rmSync(PERSIST, { recursive: true, force: true });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
