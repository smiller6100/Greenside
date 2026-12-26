// SV2 — the putts/strokes CORRECTION workflow on the server, in both directions and in every format, plus offline
// replay and commissioner corrections of finalized results. Real worker bundle (miniflare; GolfRound, Organization,
// League, CupEvent DOs over the real socket + HTTP protocols). Asserts authoritative storage after every step.
//   M  matrix, for everyday, verified outing, league-linked and tournament (round 1 and a later round) cards:
//      lowering strokes below putts refused (structured) / raising putts above strokes refused (structured) /
//      both corrected together in client order (putts first when lowering, strokes first when raising) /
//      clearing putts keeps strokes / clearing strokes keeps putts
//   O  offline replay: a queued correction (putts, then strokes) replays in order; a queued strokes edit refused on
//      replay (putts arrived meanwhile) is refused with both values, NOT recorded in the op ledger, and the SAME op
//      re-sent after the fix is re-evaluated and applied (never silently dropped, never a false "dup")
//   G  authorized group scoring on replay: a scorer's queued putts change refused because the golfer recorded
//      putts meanwhile (stat-owner); the golfer's value stands
//   T  tournament committee correction (official): putts-only correction (strokes restated), clearing putts,
//      raising putts above strokes refused, raising both, audit carries putts; a later-round (child) correction
//      with putts; idempotent replay by correctionId
//   C  Cup finalized correction: player locked out; commissioner putts above strokes refused, strokes below putts
//      refused, putts-then-strokes and strokes-then-putts accepted with a reason and audited, putts cleared alone
//   L  league finalized correction: reopen with a reason, the round admin corrects the card (refusal, then putts +
//      strokes), the card is re-filed as a correction of the same result with the new score
// Run: node worker/ws_sv2_corrections_test.mjs (after building worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost";
let ipN = 1; const ip = () => `198.51.100.${(ipN++ % 250) + 1}`;
const J = async (r) => { const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status, _t: t.slice(0, 200) }; } };
const post = (p, body, headers = {}) => mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip(), ...headers }, body: JSON.stringify(body) }).then(J);
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const get = (p, headers = {}) => mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": ip(), ...headers } }).then(J);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const course18 = PARS.map((par, i) => ({ num: i + 1, par, yards: 380, si: i + 1 }));
const today = new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
let n = 0; const rid = () => `op_${++n}_${Math.random().toString(36).slice(2, 8)}`;

async function connect(code) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const inbox = []; ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch {} });
  const waitFor = async (pred, ms = 2000, from = 0) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const h = inbox.slice(from).find(pred); if (h) return h; await sleep(10); } return null; };
  const send = (o) => ws.send(JSON.stringify(o));
  const identify = async (pid, extra = {}) => { const from = inbox.length; send({ type: "identify", pid, rid: ++n, ...extra }); return waitFor((m) => m.type === "identified", 2000, from); };
  const raw = async (x) => { const from = inbox.length; send({ type: "op", op: x }); return waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === x.opId, 2000, from); };
  const op = (o) => raw({ opId: rid(), scorer: "dev", seq: ++n, basis: o.basis ?? 0, ...o });
  return { ws, inbox, send, waitFor, identify, op, raw, close: () => { try { ws.close(); } catch {} } };
}
// TOUR7: tournament round reads go through the privacy projection; a code holder no longer receives other
// golfers' statistics (putts), so the tournament section reads the card as the organizer (staff, unprojected).
let READ_HDR = {};
const state = (code) => get(`/api/round/${code}`, READ_HDR);
const revOf = (s, key) => s?.cellMeta?.[key]?.rev ?? 0;
const keyOf = (o) => o.kind === "stat" ? `stat:${o.key}:${o.player}:${o.hole}` : `score:${o.player}:${o.hole}`;
const fresh = async (c, code, o) => { const s = await state(code); return c.op({ ...o, basis: revOf(s, keyOf(o)) }); };
const cell = async (code, pid, h) => { const s = await state(code); return { s: s.scores?.[pid]?.[h] ?? null, p: s.stats?.[pid]?.[h]?.putts ?? null }; };

console.log("SV2 — putts/strokes correction workflow (server, every format)");

// The same matrix on any GolfRound card. `c` may score + record stats for `pid`.
async function matrix(tag, c, code, pid, h) {
  const sc = (v) => fresh(c, code, { kind: "score", player: pid, hole: h, value: v });
  const pt = (v) => fresh(c, code, { kind: "stat", key: "putts", player: pid, hole: h, value: v });
  let a = await sc(5); const b = await pt(3);
  ok(a?.applied && b?.applied, `${tag}: 5 strokes / 3 putts recorded`);
  a = await sc(2);
  let v = await cell(code, pid, h);
  ok(a?.applied === false && a.error === "strokes-below-putts" && a.detail?.strokes === 2 && a.detail?.putts === 3 && v.s === 5 && v.p === 3, `${tag}: lowering strokes (2) below putts (3) refused with both values; nothing written (${JSON.stringify(a)})`);
  a = await pt(6); v = await cell(code, pid, h);
  ok(a?.applied === false && a.error === "putts-exceed" && a.detail?.strokes === 5 && a.detail?.putts === 6 && v.p === 3, `${tag}: raising putts (6) above strokes (5) refused with both values; nothing written`);
  // both corrected together, the way the editor sends them: putts first when lowering…
  a = await pt(2); const s2 = await sc(2); v = await cell(code, pid, h);
  ok(a?.applied && s2?.applied && v.s === 2 && v.p === 2, `${tag}: lower both (putts 2, then strokes 2): 2 / 2 stored`);
  // …strokes first when raising
  a = await sc(7); const p5 = await pt(5); v = await cell(code, pid, h);
  ok(a?.applied && p5?.applied && v.s === 7 && v.p === 5, `${tag}: raise both (strokes 7, then putts 5): 7 / 5 stored`);
  a = await pt(null); v = await cell(code, pid, h);
  ok(a?.applied && v.s === 7 && v.p == null, `${tag}: clearing putts keeps the strokes (7 / unknown, not 0)`);
  await pt(2); a = await fresh(c, code, { kind: "clear", player: pid, hole: h, value: null }); v = await cell(code, pid, h);
  ok(a?.applied && v.s == null && v.p === 2, `${tag}: clearing strokes keeps the putts (unknown / 2)`);
  a = await sc(4); v = await cell(code, pid, h);
  ok(a?.applied && v.s === 4 && v.p === 2, `${tag}: strokes re-entered at or above the kept putts (4 / 2)`);
}

// ===== M + O + G: everyday round =====
const R = await post("/api/round", { name: "Everyday", players: [{ id: "p1", name: "Pat", hcp: 0 }, { id: "p2", name: "Quinn", hcp: 0 }], course: course18 });
{
  const golfer = await connect(R.code); await golfer.identify("p1");
  await matrix("M everyday", golfer, R.code, "p1", 1);
  // O1 — an offline correction (5/3 -> 2/2) queued as putts-then-strokes with the bases last seen, replayed in order
  await fresh(golfer, R.code, { kind: "score", player: "p1", hole: 2, value: 5 }); await fresh(golfer, R.code, { kind: "stat", key: "putts", player: "p1", hole: 2, value: 3 });
  let s = await state(R.code);
  const qP = { opId: rid(), scorer: "dev-off", seq: 1, kind: "stat", key: "putts", player: "p1", hole: 2, value: 2, basis: revOf(s, "stat:putts:p1:2") };
  const qS = { opId: rid(), scorer: "dev-off", seq: 2, kind: "score", player: "p1", hole: 2, value: 2, basis: revOf(s, "score:p1:2") };
  const replay = await connect(R.code); await replay.identify("p1");
  const aP = await replay.raw(qP), aS = await replay.raw(qS);
  let v = await cell(R.code, "p1", 2);
  ok(aP?.applied && aS?.applied && v.s === 2 && v.p === 2, `O1: offline correction replayed in order (putts, then strokes): 2 / 2 (${JSON.stringify([aP?.applied, aS?.applied])})`);
  ok((await replay.raw(qS))?.dup === true, "O1: replaying the applied op again is a dup (applied once)");
  // O2 — queued strokes (3) on hole 3 while offline; another device records 4 putts first; replay is refused
  s = await state(R.code);
  const q3 = { opId: rid(), scorer: "dev-off", seq: 3, kind: "score", player: "p1", hole: 3, value: 3, basis: revOf(s, "score:p1:3") };
  await fresh(golfer, R.code, { kind: "stat", key: "putts", player: "p1", hole: 3, value: 4 });
  let a = await replay.raw(q3); v = await cell(R.code, "p1", 3);
  ok(a?.applied === false && a.error === "strokes-below-putts" && a.detail?.strokes === 3 && a.detail?.putts === 4 && v.s == null && v.p === 4, `O2: the replayed 3 strokes are refused with both values (${JSON.stringify(a)})`);
  ok(!a?.dup && !a?.transient, "O2: a terminal refusal (surfaced to the golfer), not a dup and not silently retried");
  // fix (the editor's "Set putts to 3"), then the SAME op is re-sent: re-evaluated, applied
  await fresh(golfer, R.code, { kind: "stat", key: "putts", player: "p1", hole: 3, value: 3 });
  a = await replay.raw(q3); v = await cell(R.code, "p1", 3);
  ok(a?.applied === true && v.s === 3 && v.p === 3, `O2: after the putts fix the same op re-sent is re-evaluated and applied (3 / 3) (${JSON.stringify(a)})`);
  // G — authorized group scoring: Quinn scores Pat; Quinn's queued putts change is refused once Pat recorded his own
  const scorer = await connect(R.code); await scorer.identify("p2");
  a = await fresh(scorer, R.code, { kind: "score", player: "p1", hole: 4, value: 5 });
  ok(a?.applied === true, "G: the group scorer enters the golfer's strokes");
  s = await state(R.code);
  const gq = { opId: rid(), scorer: "dev-q", seq: 1, kind: "stat", key: "putts", player: "p1", hole: 4, value: 1, basis: revOf(s, "stat:putts:p1:4") };
  await fresh(golfer, R.code, { kind: "stat", key: "putts", player: "p1", hole: 4, value: 2 });
  a = await scorer.raw(gq); v = await cell(R.code, "p1", 4);
  ok(a?.applied === false && (a.error === "stat-owner" || a.conflict || a.type === "opConflict") && v.p === 2, `G: the scorer's queued putts change is refused on replay; Pat's 2 putts stand (${JSON.stringify(a).slice(0, 140)})`);
  a = await fresh(scorer, R.code, { kind: "score", player: "p1", hole: 4, value: 1 }); v = await cell(R.code, "p1", 4);
  ok(a?.applied === false && a.error === "strokes-below-putts" && v.s === 5, "G: the scorer can't lower Pat's strokes below Pat's putts either");
  a = await fresh(scorer, R.code, { kind: "score", player: "p1", hole: 4, value: 3 }); v = await cell(R.code, "p1", 4);
  ok(a?.applied && v.s === 3 && v.p === 2, "G: …but still corrects the strokes within the rule (3 / 2)");
  a = await fresh(scorer, R.code, { kind: "stat", key: "putts", player: "p2", hole: 4, value: 2 });
  const a2 = await fresh(scorer, R.code, { kind: "stat", key: "putts", player: "p1", hole: 5, value: 1 });
  const a3 = await fresh(scorer, R.code, { kind: "stat", key: "putts", player: "p1", hole: 5, value: 2 });
  ok(a?.applied && a2?.applied && a3?.applied, "G: the scorer fills Pat's empty putts and corrects what they recorded themselves");
  for (const x of [golfer, replay, scorer]) x.close();
}

// ===== M: verified outing =====
{
  const O = await post("/api/round", { name: "Member outing", outing: true, teamMode: "individual", players: [], customCard: { reason: "test scorecard" }, course: course18 });
  const c = await connect(O.code); const from = c.inbox.length; c.send({ type: "addPlayer", id: "u1", name: "Uma", hcp: 0, group: "1" });
  const ses = await c.waitFor((m) => m.type === "session" && m.pid === "u1", 2000, from); await c.identify("u1", { sk: ses?.sk });
  await matrix("M outing", c, O.code, "u1", 6);
  c.close();
}

// ===== M + L: league-linked round, finalized correction =====
{
  const CH_LA = await creatorH(); const lc = await post("/api/league/create", { name: "SV2 League", tz: "UTC" }, CH_LA); const LA = { "x-league-admin": lc.adminSecret, ...CH_LA }; // P10-A: creator = commissioner account
  const sid = (await post(`/api/league/${lc.code}/admin`, { op: "season.save", season: { name: "S", start: addDays(today, -40), end: addDays(today, 40), format: "gross", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } }, LA)).seasons[0].id;
  const ev = (await post(`/api/league/${lc.code}/admin`, { op: "event.save", event: { seasonId: sid, date: today, holes: 18 } }, LA)).events[0];
  // P10-A2: joining a league needs a signed-in GS2 account; the member then acts signed in (as the app does).
  const ANN_AH = await creatorH("Ann Fox");
  const ann = await post(`/api/league/${lc.code}/join`, { name: "Ann Fox" }, ANN_AH);
  ok(!!ann.memberToken, "L: Ann joins the league signed in");
  const LR = await post("/api/round", { noClubAssist: true, name: "League night", courseName: "Wanaki GC", customCard: { reason: "test scorecard" }, players: [], course: course18, formats: { net: true }, handicapMode: "perHole" });
  const c = await connect(LR.code); const from = c.inbox.length;
  c.send({ type: "addPlayer", id: "a1", name: "Ann Fox", hcp: 0 });
  const ses = await c.waitFor((m) => m.type === "session" && m.pid === "a1", 2000, from); await c.identify("a1", { sk: ses?.sk });
  await matrix("M league", c, LR.code, "a1", 7);
  for (let h = 1; h <= 18; h++) if (h !== 7) await fresh(c, LR.code, { kind: "score", player: "a1", hole: h, value: 4 });
  await fresh(c, LR.code, { kind: "stat", key: "putts", player: "a1", hole: 8, value: 2 });
  const file = (extra = {}) => post(`/api/league/${lc.code}/submit`, { roundCode: LR.code, eventId: ev.id, asPlayerId: "a1", playerKey: ses?.sk, ...extra }, { "x-league-token": ann.memberToken, ...ANN_AH });
  let r = await file();
  ok(r.ok, `L: Ann's card filed (${JSON.stringify(r).slice(0, 140)})`);
  const gross0 = (await get(`/api/league/${lc.code}/state`, LA)).events?.find((e) => e.id === ev.id)?.results?.[ann.memberId]?.gross;
  r = await post(`/api/league/${lc.code}/admin`, { op: "event.finalize", eventId: ev.id }, LA);
  ok(r.ok, `L: week finalized (${JSON.stringify(r).slice(0, 120)})`);
  r = await file();
  ok(r.ok === false && r.status === 409, "L: a finalized week refuses a re-file");
  r = await post(`/api/league/${lc.code}/admin`, { op: "event.reopen", eventId: ev.id, reason: "Card correction on 8" }, LA);
  ok(r.ok, "L: the commissioner reopens the week with a reason");
  const adm = await connect(LR.code); await adm.identify("", { token: LR.adminToken });
  let a = await fresh(adm, LR.code, { kind: "score", player: "a1", hole: 8, value: 1 });
  ok(a?.applied === false && a.error === "strokes-below-putts" && a.detail?.putts === 2, "L: the round admin's correction below the putts is refused with both values");
  a = await fresh(adm, LR.code, { kind: "stat", key: "putts", player: "a1", hole: 8, value: 1 });
  const a2 = await fresh(adm, LR.code, { kind: "score", player: "a1", hole: 8, value: 1 });
  let v = await cell(LR.code, "a1", 8);
  ok(a?.applied && a2?.applied && v.s === 1 && v.p === 1, "L: putts, then strokes corrected (1 / 1)");
  r = await file();
  const st = await get(`/api/league/${lc.code}/state`, LA);
  const res = st.events?.find((e) => e.id === ev.id)?.results?.[ann.memberId];
  ok(r.ok && res && res.roundCode === LR.code && gross0 != null && res.gross === gross0 - 3, `L: re-filed as a correction of the same result (gross ${gross0} -> ${res?.gross}) (${JSON.stringify(r).slice(0, 140)})`);
  const evx = st.events?.find((e) => e.id === ev.id);
  ok(JSON.stringify(evx?.audit || []).includes("result.correct") || JSON.stringify(st).includes("result.correct"), "L: the correction is in the week's history");
  c.close(); adm.close();
}

// ===== M + T: tournament (2 rounds) =====
{
  const acct = async (nm) => { const d = await post("/api/account/create", { name: nm }); return { id: d.accountId, secret: d.secret }; };
  const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
  const OWN = await acct("Sam Owner"); const G1 = await acct("Ava Reed"), G2 = await acct("Ben Cole");
  const org = (await post("/api/org/create", { name: "SV2 Club" }, auth(OWN))).orgId;
  const COURSE = { customCard: { reason: "test scorecard" }, id: "sv2", name: "SV2 GC", where: "", teeName: "White", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: PARS.map((_, i) => i + 1), yards: PARS.map(() => 380), rating: 70, slope: 120 };
  const startsAt = Date.now() + 2 * 3600000;
  const cr = await post(`/api/org/${org}/tournament`, { cfg: { name: "SV2 Open", startsAt, course: COURSE, format: "gross", rounds: 2, laterRounds: [{ startsAt: startsAt + 86400000, course: COURSE }], checkin: "off", groupSize: 2 } }, auth(OWN));
  const CODE = cr.code, CODE2 = CODE + "R2";
  const adm = (b) => post(`/api/org/${org}/tournament/${CODE}/admin`, b, auth(OWN));
  READ_HDR = auth(OWN); // TOUR7: staff read (see state())
  await adm({ action: "publish" });
  const P1 = (await post(`/api/tournament/${CODE}/register`, { name: "Ava Reed", hcpIndex: 8 }, auth(G1))).pid;
  const P2 = (await post(`/api/tournament/${CODE}/register`, { name: "Ben Cole", hcpIndex: 12 }, auth(G2))).pid;
  await adm({ action: "drawGroups" });
  ok((await adm({ action: "start" })).ok && P1 && P2, "T: 2-round tournament started");
  const play = async (code, a, pid) => { const sk = (await post(`/api/tournament/${CODE}/play`, {}, auth(a))).sk; const c = await connect(code); await c.identify(pid, { sk }); return c; };
  let c1 = await play(CODE, G1, P1), c2 = await play(CODE, G2, P2);
  await matrix("M tournament", c1, CODE, P1, 9);
  for (const [c, pid] of [[c1, P1], [c2, P2]]) for (let h = 1; h <= 18; h++) if (!(pid === P1 && h === 9)) await fresh(c, CODE, { kind: "score", player: pid, hole: h, value: 4 });
  await fresh(c1, CODE, { kind: "stat", key: "putts", player: P1, hole: 10, value: 3 });
  c1.close(); c2.close();
  ok((await adm({ action: "completeRound" })).ok, "T: round 1 complete");
  ok((await adm({ action: "startRound" })).ok, "T: round 2 started");
  c1 = await play(CODE2, G1, P1); c2 = await play(CODE2, G2, P2);
  await matrix("M tournament round 2", c1, CODE2, P1, 3);
  for (const [c, pid] of [[c1, P1], [c2, P2]]) for (let h = 1; h <= 18; h++) if (!(pid === P1 && h === 3)) await fresh(c, CODE2, { kind: "score", player: pid, hole: h, value: 4 });
  await fresh(c1, CODE2, { kind: "stat", key: "putts", player: P1, hole: 5, value: 2 });
  c1.close(); c2.close();
  // the last round is completed by finalize
  let r = await adm({ action: "finalize" });
  ok(r.ok && r.status === "finalized", `T: official (${r.status})`);
  // round 1, hole 10: 4 strokes / 3 putts
  r = await adm({ action: "correct", correctionId: "sv2_t1", pid: P1, round: 1, hole: 10, strokes: 4, putts: 2, reason: "Putts on 10" });
  let v = await cell(CODE, P1, 10);
  ok(r.ok && v.s === 4 && v.p === 2, `T: putts-only correction (strokes restated): 4 / 2 (${JSON.stringify(r).slice(0, 100)})`);
  const again = await adm({ action: "correct", correctionId: "sv2_t1", pid: P1, round: 1, hole: 10, strokes: 4, putts: 2, reason: "Putts on 10" });
  ok(again.ok && again.replay === true, "T: the same correction id replays (published once)");
  r = await adm({ action: "correct", correctionId: "sv2_t2", pid: P1, round: 1, hole: 10, strokes: 3, putts: 5, reason: "Raise putts" });
  v = await cell(CODE, P1, 10);
  ok(r.status === 409 && r.error === "strokes-below-putts" && r.strokes === 3 && r.putts === 5 && v.s === 4 && v.p === 2, `T: a correction with putts above strokes is refused with both values; nothing written (${JSON.stringify(r).slice(0, 140)})`);
  r = await adm({ action: "correct", correctionId: "sv2_t3", pid: P1, round: 1, hole: 10, strokes: 6, putts: 4, reason: "Raise both" });
  v = await cell(CODE, P1, 10);
  ok(r.ok && v.s === 6 && v.p === 4, "T: raising both together: 6 / 4");
  r = await adm({ action: "correct", correctionId: "sv2_t4", pid: P1, round: 1, hole: 10, strokes: 6, putts: null, reason: "Putts unknown" });
  v = await cell(CODE, P1, 10);
  ok(r.ok && v.s === 6 && v.p == null, "T: clearing putts in a correction keeps the strokes (6 / unknown)");
  r = await adm({ action: "correct", correctionId: "sv2_t5", pid: P1, round: 1, hole: 10, strokes: 5, reason: "Strokes only" });
  v = await cell(CODE, P1, 10);
  ok(r.ok && v.s === 5 && v.p == null, "T: a strokes-only correction (putts kept as recorded)");
  // later round (child card): round 2, hole 5: 4 / 2
  r = await adm({ action: "correct", correctionId: "sv2_t6", pid: P1, round: 2, hole: 5, strokes: 1, reason: "Ace?" });
  v = await cell(CODE2, P1, 5);
  ok(r.status === 409 && r.error === "strokes-below-putts" && r.putts === 2 && v.s === 4, `T: round 2 correction below the putts refused (${JSON.stringify(r).slice(0, 120)})`);
  r = await adm({ action: "correct", correctionId: "sv2_t7", pid: P1, round: 2, hole: 5, strokes: 1, putts: 0, reason: "Ace confirmed" });
  v = await cell(CODE2, P1, 5);
  ok(r.ok && v.s === 1 && v.p === 0, `T: round 2 strokes and putts corrected together: 1 / 0 (${JSON.stringify(r).slice(0, 100)})`);
  const view = await get(`/api/tournament/${CODE}`, auth(OWN));
  const cc = (view.audit || []).filter((x) => x.action === "correction");
  ok(cc.some((x) => x.detail?.round === 2 && x.detail?.puttsFrom === 2 && x.detail?.puttsTo === 0) && cc.some((x) => x.detail?.puttsFrom === 4 && x.detail?.puttsTo === null), "T: the audit records each putts change (round 2: 2 -> 0; round 1: 4 -> cleared)");
  ok(!(view.pendingCorrections || []).length, "T: no refused correction is left as 'not finished'");
  READ_HDR = {};
}

// ===== C: Cup finalized correction =====
{
  const sockC = async (C) => { const r = await mf.dispatchFetch(`${base}/api/cup/${C}`, { headers: { Upgrade: "websocket" } }); const ws = r.webSocket; ws.accept(); const msgs = []; ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} }); const waitFor = async (pred, ms = 2000, from = msgs.length) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const h = msgs.slice(from).find(pred); if (h) return h; await sleep(10); } return null; }; return { ws, msgs, waitFor, send: (o) => ws.send(JSON.stringify(o)), close: () => { try { ws.close(); } catch {} } }; };
  const cupState = (C) => get(`/api/cup/${C}`);
  const cup = await post("/api/cup/create", { name: "SV2 Cup", course: { customCard: { reason: "test scorecard" }, name: "C", holes: course18.map((h) => ({ num: h.num, par: h.par, si: h.si })) } }, await creatorH());
  const C = cup.code, ADM = cup.adminToken;
  const admin = await sockC(C);
  admin.send({ type: "inviteGet", token: ADM }); const INV = (await admin.waitFor((m) => m.type === "invite", 2000, 0))?.token;
  // P10-A2: a guest can no longer seat themselves with the invite (account required); the commissioner seats each guest on the guest's own device.
  const join = async (id, name) => { const s = await sockC(C); s.send({ type: "join", id, name, hcp: 10, token: ADM, nonce: "nonce_" + id + "_0123456789abcdef" }); const y = await s.waitFor((m) => m.type === "youare", 2000, 0); return { s, tok: y?.token }; };
  const PA = await join("gst_a", "Pat"), PB = await join("gst_b", "Quinn");
  const A = (o) => admin.send({ ...o, token: ADM });
  A({ type: "meta", statsOn: true, statEntryMode: "personal" });
  A({ type: "rosterUpdate", id: "gst_a", team: "A" }); A({ type: "rosterUpdate", id: "gst_b", team: "B" });
  A({ type: "sessionAdd", name: "Singles", format: "singles" }); await sleep(200);
  let st = await cupState(C); A({ type: "matchAdd", sessionId: st.sessions[0].id, sideA: ["gst_a"], sideB: ["gst_b"] }); await sleep(250);
  st = await cupState(C); const M = st.matches[0].id;
  let k = 0; const oid = () => `cup:sv2:${++k}:${Math.random().toString(36).slice(2, 8)}`;
  const ack = (s, id, from) => s.waitFor((m) => m.type === "ack" && m.reqId === id, 2000, from);
  // CUP3 integration — every current client sends `basis` (the match revision it is looking at); a basis-less rewrite of
  // an already-scored cell is refused "upgrade-required" since CUP3. The helpers send the fresh match revision.
  const revOf = async () => (await cupState(C)).matches.find((x) => x.id === M)?.rev || 0;
  const score = async (who, o) => { const opId = oid(); const basis = await revOf(); const from = who.s.msgs.length; who.s.send({ type: "score", ptoken: who.tok, matchId: M, scorer: "dev", seq: 1, basis, ...o, opId, reqId: opId }); return ack(who.s, opId, from); };
  const stat = async (who, o) => { const opId = oid(); const basis = await revOf(); const from = who.s.msgs.length; who.s.send({ type: "stat", ptoken: who.tok, matchId: M, scorer: "dev", seq: 1, key: "putts", basis, ...o, opId, reqId: opId }); return ack(who.s, opId, from); };
  const cc = async (h) => { const m = (await cupState(C)).matches.find((x) => x.id === M); return { s: m.scores.gst_a?.[h] ?? null, p: m.stats?.gst_a?.[h]?.putts ?? null }; };
  // the same matrix for a player, live
  let a = await score(PA, { slot: "gst_a", hole: 2, value: 5 }); let b = await stat(PA, { playerId: "gst_a", hole: 2, value: 3 });
  ok(a?.ok && b?.ok, "C: 5 / 3 recorded on the Cup card");
  a = await score(PA, { slot: "gst_a", hole: 2, value: 2 });
  ok(a?.ok === false && a.reason === "strokes-below-putts" && a.detail?.putts === 3, "C: lowering strokes below putts refused (both values)");
  a = await stat(PA, { playerId: "gst_a", hole: 2, value: 6 });
  ok(a?.ok === false && a.reason === "putts-exceed" && a.detail?.strokes === 5, "C: raising putts above strokes refused (both values)");
  a = await stat(PA, { playerId: "gst_a", hole: 2, value: 2 }); b = await score(PA, { slot: "gst_a", hole: 2, value: 2 });
  let v = await cc(2);
  ok(a?.ok && b?.ok && v.s === 2 && v.p === 2, "C: both lowered together (putts, then strokes): 2 / 2");
  a = await stat(PA, { playerId: "gst_a", hole: 2, value: null }); v = await cc(2);
  ok(a?.ok && v.s === 2 && v.p == null, "C: clearing putts keeps the strokes");
  for (let h = 0; h < 18; h++) { await score(PA, { slot: "gst_a", hole: h, value: 4 }); await score(PB, { slot: "gst_b", hole: h, value: 5 }); }
  await stat(PA, { playerId: "gst_a", hole: 6, value: 2 });
  A({ type: "cupFinalize", reason: "Done" }); await sleep(250);
  a = await stat(PA, { playerId: "gst_a", hole: 6, value: 1 });
  ok(a?.ok === false && a.reason === "finalized", "C: after finalize the player's correction is refused (surfaced, not dropped)");
  const AD = { s: admin };
  a = await stat(AD, { token: ADM, playerId: "gst_a", hole: 6, value: 5, reason: "Card check" });
  ok(a?.ok === false && a.reason === "putts-exceed" && a.detail?.strokes === 4 && a.detail?.putts === 5, `C: commissioner putts above strokes refused (${JSON.stringify(a)})`);
  a = await score(AD, { token: ADM, slot: "gst_a", hole: 6, value: 1, reason: "Card check" });
  ok(a?.ok === false && a.reason === "strokes-below-putts", "C: commissioner strokes below putts refused");
  a = await score(AD, { token: ADM, slot: "gst_a", hole: 6, value: 6, reason: "Card check" }); b = await stat(AD, { token: ADM, playerId: "gst_a", hole: 6, value: 5, reason: "Card check" });
  v = await cc(6);
  ok(a?.ok && b?.ok && v.s === 6 && v.p === 5, "C: commissioner raises both (strokes, then putts): 6 / 5");
  a = await stat(AD, { token: ADM, playerId: "gst_a", hole: 6, value: 1, reason: "Recount" }); b = await score(AD, { token: ADM, slot: "gst_a", hole: 6, value: 3, reason: "Recount" });
  v = await cc(6);
  ok(a?.ok && b?.ok && v.s === 3 && v.p === 1, "C: commissioner lowers both (putts, then strokes): 3 / 1");
  a = await stat(AD, { token: ADM, playerId: "gst_a", hole: 6, value: null, reason: "Putts not kept" }); v = await cc(6);
  ok(a?.ok && v.s === 3 && v.p == null, "C: commissioner clears the putts alone; strokes kept");
  st = await cupState(C);
  const au = (st.audit || []).filter((x) => x.hole === 6);
  ok(au.some((x) => x.key === "putts" && x.from === 2 && x.to === 5) && au.some((x) => !x.key && x.from === 4 && x.to === 6) && au.some((x) => x.key === "putts" && x.from === 1 && x.to == null), "C: every correction audited (scores and putts, with the key)");
  for (const x of [admin, PA.s, PB.s]) x.close();
}

console.log(`SV2 corrections: ${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
