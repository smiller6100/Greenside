// WS-SV — score/statistic integrity on the SERVER, every write path outside the Cup op ledger (the Cup is covered in
// worker/a1_score_ops_test.mjs §4/§7 and tournaments in worker/t0_tournament_test.mjs). Real worker bundle (miniflare,
// real GolfRound / League / UserProfile DOs over the real socket + HTTP protocols):
//   A everyday (casual) round: strokes below putts refused (structured), putts above strokes refused, clearing
//     strokes never erases putts, unknown (null) vs 0 preserved, legacy (non-op) messages obey the same rule
//   B score permission != stat permission on a casual round: an authorized group scorer enters the golfer's strokes,
//     fills an EMPTY stat, changes a stat they recorded, but may not change/clear what the golfer (or the round
//     admin) recorded; the golfer and the admin may
//   C the same on a managed outing (verified credentials, group scoring), incl. an unverified self-claim
//   D league filing: a card with unresolved putts > strokes (legacy data) is refused with the holes to fix;
//     filed once fixed
//   E historical / imported records (account round PUT, no live round): putts > strokes refused with the cells;
//     0 putts accepted; a live-round mirror is not re-validated (its DO is the authority)
//   F a round creation payload can't inject statistics
// Run: node worker/ws_sv_integrity_test.mjs (after building worker_bundle.mjs)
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
const put = (p, body, headers = {}) => mf.dispatchFetch(base + p, { method: "PUT", headers: { "content-type": "application/json", "cf-connecting-ip": ip(), ...headers }, body: JSON.stringify(body) }).then(J);
const get = (p, headers = {}) => mf.dispatchFetch(base + p, { headers }).then(J);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const course18 = PARS.map((par, i) => ({ num: i + 1, par, yards: 380, si: i + 1 }));
const today = new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
let n = 0; const rid = () => `op_${++n}_${Math.random().toString(36).slice(2, 8)}`;

async function connect(code) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const inbox = []; ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch {} });
  const waitFor = async (pred, ms = 1500, from = 0) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const h = inbox.slice(from).find(pred); if (h) return h; await sleep(10); } return null; };
  const send = (o) => ws.send(JSON.stringify(o));
  const identify = async (pid, extra = {}) => { const from = inbox.length; send({ type: "identify", pid, rid: ++n, ...extra }); return waitFor((m) => m.type === "identified", 1500, from); };
  let seq = 0;
  const op = async (o) => { const x = { opId: rid(), scorer: "dev", seq: ++seq, basis: o.basis ?? 0, ...o }; const from = inbox.length; send({ type: "op", op: x }); return waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === x.opId, 1500, from); };
  return { ws, inbox, send, waitFor, identify, op, close: () => { try { ws.close(); } catch {} } };
}
const state = (code) => get(`/api/round/${code}`);
const revOf = (s, key) => s?.cellMeta?.[key]?.rev ?? 0;
// An op with the CURRENT basis (a fresh edit, not a stale replay).
const fresh = async (c, code, o) => { const s = await state(code); const key = o.kind === "stat" ? `stat:${o.key}:${o.player}:${o.hole}` : `score:${o.player}:${o.hole}`; return c.op({ ...o, basis: revOf(s, key) }); };

console.log("WS-SV — score/statistic integrity (server, every path)");

// ===== A. everyday round: validity =====
const R = await post("/api/round", { name: "Everyday", players: [{ id: "p1", name: "Pat", hcp: 0 }, { id: "p2", name: "Quinn", hcp: 0 }], course: course18 });
const host = await connect(R.code); await host.identify("p1", { token: R.adminToken });
{
  let a = await fresh(host, R.code, { kind: "score", player: "p1", hole: 1, value: 5 });
  ok(a?.applied === true, "A: strokes 5 recorded");
  a = await fresh(host, R.code, { kind: "stat", key: "putts", player: "p1", hole: 1, value: 2 });
  ok(a?.applied === true, "A: putts 2 recorded");
  a = await fresh(host, R.code, { kind: "score", player: "p1", hole: 1, value: 1 });
  ok(a?.applied === false && a.error === "strokes-below-putts" && a.detail?.strokes === 1 && a.detail?.putts === 2, `A: strokes 1 below putts 2 refused with both values (${JSON.stringify(a)})`);
  let s = await state(R.code);
  ok(s.scores.p1[1] === 5 && s.stats.p1[1].putts === 2, "A: refused edit wrote nothing (5 / 2 kept)");
  a = await fresh(host, R.code, { kind: "stat", key: "putts", player: "p1", hole: 1, value: 6 });
  ok(a?.applied === false && a.error === "putts-exceed" && a.detail?.strokes === 5 && a.detail?.putts === 6, "A: putts 6 above strokes 5 refused with both values");
  a = await fresh(host, R.code, { kind: "clear", player: "p1", hole: 1, value: null });
  s = await state(R.code);
  ok(a?.applied === true && s.scores.p1[1] == null && s.stats.p1[1].putts === 2, "A: clearing strokes keeps the putts (never erased)");
  a = await fresh(host, R.code, { kind: "score", player: "p1", hole: 1, value: 1 });
  ok(a?.applied === false && a.error === "strokes-below-putts", "A: re-entering strokes below the kept putts is refused");
  a = await fresh(host, R.code, { kind: "score", player: "p1", hole: 1, value: 2 });
  ok(a?.applied === true, "A: strokes equal to putts accepted");
  a = await fresh(host, R.code, { kind: "stat", key: "putts", player: "p1", hole: 2, value: 0 });
  s = await state(R.code);
  ok(a?.applied === true && s.stats.p1[2].putts === 0, "A: 0 putts with unknown strokes is stored as 0 (not unknown)");
  a = await fresh(host, R.code, { kind: "score", player: "p1", hole: 2, value: 3 });
  ok(a?.applied === true, "A: any strokes >= 0 putts accepted");
  a = await fresh(host, R.code, { kind: "stat", key: "putts", player: "p1", hole: 2, value: null });
  s = await state(R.code);
  ok(a?.applied === true && !("putts" in (s.stats.p1[2] || {})), "A: clearing putts makes them unknown (absent), not 0");
  // legacy (non-op) messages obey the same rule
  host.send({ type: "score", playerId: "p1", hole: 1, strokes: 1 });
  host.send({ type: "stat", playerId: "p1", hole: 1, key: "putts", val: 9 });
  await sleep(200); s = await state(R.code);
  ok(s.scores.p1[1] === 2 && s.stats.p1[1].putts === 2, "A: legacy score/stat messages can't create putts > strokes either");
}

// ===== B. casual round: score permission != stat permission =====
{
  const golfer = await connect(R.code); await golfer.identify("p1");            // Pat on his own phone (casual: declared)
  const scorer = await connect(R.code); await scorer.identify("p2");            // Quinn keeps the group's card
  const admin2 = await connect(R.code); await admin2.identify("", { token: R.adminToken });   // the round admin
  let a = await fresh(scorer, R.code, { kind: "score", player: "p1", hole: 3, value: 4 });
  ok(a?.applied === true, "B: an authorized group scorer enters the golfer's strokes (group scoring preserved)");
  a = await fresh(golfer, R.code, { kind: "stat", key: "putts", player: "p1", hole: 3, value: 2 });
  ok(a?.applied === true, "B: the golfer records their own putts");
  a = await fresh(scorer, R.code, { kind: "stat", key: "putts", player: "p1", hole: 3, value: 1 });
  ok(a?.applied === false && a.error === "stat-owner", "B: the scorer may NOT change the golfer's putts (stat-owner)");
  a = await fresh(scorer, R.code, { kind: "stat", key: "putts", player: "p1", hole: 3, value: null });
  ok(a?.applied === false && a.error === "stat-owner", "B: the scorer may NOT clear the golfer's putts");
  a = await fresh(scorer, R.code, { kind: "stat", key: "fir", player: "p1", hole: 3, value: true });
  ok(a?.applied === true, "B: the scorer may fill an EMPTY statistic (fairway)");
  a = await fresh(scorer, R.code, { kind: "stat", key: "fir", player: "p1", hole: 3, value: "L" });
  ok(a?.applied === true, "B: the scorer may change a statistic they recorded");
  a = await fresh(golfer, R.code, { kind: "stat", key: "fir", player: "p1", hole: 3, value: false });
  ok(a?.applied === true, "B: the golfer may change a statistic the scorer recorded");
  a = await fresh(scorer, R.code, { kind: "stat", key: "fir", player: "p1", hole: 3, value: true });
  ok(a?.applied === false && a.error === "stat-owner", "B: ...after which the scorer may no longer change it");
  a = await fresh(host, R.code, { kind: "stat", key: "putts", player: "p1", hole: 1, value: 1 });
  ok(a?.applied === true, "B: the golfer-or-admin device changes putts it recorded");
  a = await fresh(admin2, R.code, { kind: "stat", key: "putts", player: "p1", hole: 3, value: 1 });
  ok(a?.applied === true, "B: the round admin may correct the golfer's putts");
  a = await fresh(scorer, R.code, { kind: "stat", key: "putts", player: "p1", hole: 3, value: 2 });
  ok(a?.applied === false && a.error === "stat-owner", "B: the scorer may not change an admin-recorded statistic");
  scorer.send({ type: "stat", playerId: "p1", hole: 3, key: "putts", val: 0 }); await sleep(150);
  let s = await state(R.code);
  ok(s.stats.p1[3].putts === 1 && s.stats.p1[3].fir === false, "B: the legacy stat message obeys the same permission (unchanged)");
  ok(s.statBy?.p1?.[3]?.putts === "admin" && s.statBy?.p1?.[3]?.fir === "own", `B: provenance recorded (${JSON.stringify(s.statBy?.p1?.[3])})`);
  a = await fresh(scorer, R.code, { kind: "score", player: "p1", hole: 3, value: 5 });
  ok(a?.applied === true, "B: score permission is unchanged — the scorer still corrects the golfer's strokes");
  golfer.close(); scorer.close(); admin2.close();
}

// ===== C. managed outing: verified credentials, group scoring =====
{
  const O = await post("/api/round", { name: "Member outing", outing: true, teamMode: "individual", players: [], customCard: { reason: "test scorecard" }, course: course18 });
  const joinAs = async (id, group) => { const c = await connect(O.code); const from = c.inbox.length; c.send({ type: "addPlayer", id, name: id, hcp: 0, group }); const ses = await c.waitFor((m) => m.type === "session" && m.pid === id, 1500, from); await c.identify(id, { sk: ses?.sk }); return { c, sk: ses?.sk }; };
  const u1 = await joinAs("u1", "1"), u2 = await joinAs("u2", "1"), u3 = await joinAs("u3", "2");
  ok(u1.sk && u2.sk && u3.sk, "C: three verified golfers (groups 1, 1, 2)");
  let a = await fresh(u2.c, O.code, { kind: "score", player: "u1", hole: 1, value: 4 });
  ok(a?.applied === true, "C: a playing partner scores the golfer's strokes (group scoring)");
  a = await fresh(u3.c, O.code, { kind: "score", player: "u1", hole: 1, value: 5 });
  ok(a?.applied === false && a.error === "forbidden", "C: another group still can't score them");
  a = await fresh(u1.c, O.code, { kind: "stat", key: "putts", player: "u1", hole: 1, value: 2 });
  ok(a?.applied === true, "C: the verified golfer records their putts");
  a = await fresh(u2.c, O.code, { kind: "stat", key: "putts", player: "u1", hole: 1, value: 1 });
  ok(a?.applied === false && a.error === "stat-owner", "C: the partner may not change the golfer's putts");
  a = await fresh(u2.c, O.code, { kind: "stat", key: "fir", player: "u1", hole: 1, value: true });
  ok(a?.applied === true, "C: the partner may fill the empty fairway");
  a = await fresh(u2.c, O.code, { kind: "score", player: "u1", hole: 1, value: 1 });
  ok(a?.applied === false && a.error === "strokes-below-putts" && a.detail?.putts === 2, "C: the partner can't lower strokes below the golfer's putts (fix prompt)");
  const claim = await connect(O.code); await claim.identify("u1");            // unverified device claiming to be u1
  a = await fresh(claim, O.code, { kind: "stat", key: "putts", player: "u1", hole: 1, value: 0 });
  ok(a?.applied === false, `C: an unverified self-claim is not the golfer (${a?.error})`);
  const coord = await connect(O.code); await coord.identify("", { token: O.adminToken });
  a = await fresh(coord, O.code, { kind: "stat", key: "putts", player: "u1", hole: 1, value: 1 });
  ok(a?.applied === true, "C: the coordinator may correct the golfer's putts");
  for (const x of [u1.c, u2.c, u3.c, claim, coord]) x.close();
}

// ===== D. league filing refuses unresolved statistics =====
{
  const CH_LA = await creatorH(); const lc = await post("/api/league/create", { name: "SV League", tz: "UTC" }, CH_LA); const LA = { "x-league-admin": lc.adminSecret, ...CH_LA }; // P10-A: creator = commissioner account
  const sid = (await post(`/api/league/${lc.code}/admin`, { op: "season.save", season: { name: "S", start: addDays(today, -40), end: addDays(today, 40), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } }, LA)).seasons[0].id;
  const ev = (await post(`/api/league/${lc.code}/admin`, { op: "event.save", event: { seasonId: sid, date: today, holes: 18 } }, LA)).events[0];
  const annA = await creatorH("Ann Fox"); // P10-A2: self-service joining needs a verified GS2 account; each golfer signs up, and (P10-D) acts with token + account.
  const ann = await post(`/api/league/${lc.code}/join`, { name: "Ann Fox" }, annA);
  const LR = await post("/api/round", { noClubAssist: true, name: "League night", courseName: "Wanaki GC", customCard: { reason: "test scorecard" }, players: [], course: course18, formats: { net: true }, handicapMode: "perHole" });
  const c = await connect(LR.code); let from = c.inbox.length;
  c.send({ type: "addPlayer", id: "a1", name: "Ann Fox", hcp: 0 });
  const ses = await c.waitFor((m) => m.type === "session" && m.pid === "a1", 1500, from); await c.identify("a1", { sk: ses?.sk, token: LR.adminToken });
  for (let h = 1; h <= 18; h++) await c.op({ kind: "score", player: "a1", hole: h, value: 4 });
  from = c.inbox.length; c.send({ type: "__test_legacy_cell", pid: "a1", hole: 5, strokes: 3, putts: 4 });   // pre-fix data: 3 strokes, 4 putts
  await c.waitFor((m) => m.type === "__test_legacy_ok", 1500, from);
  let r = await post(`/api/league/${lc.code}/submit`, { roundCode: LR.code, eventId: ev.id, asPlayerId: "a1", playerKey: ses?.sk, roundToken: LR.adminToken }, { "x-league-token": ann.memberToken, ...annA });
  ok(r.status === 409 && r.error === "stats_unresolved" && r.cells?.[0]?.hole === 5 && r.cells[0].strokes === 3 && r.cells[0].putts === 4 && /hole 5/.test(r.message || ""), `D: filing refused with the hole to fix (${JSON.stringify(r).slice(0, 220)})`);
  const s = await state(LR.code);
  const a = await c.op({ kind: "stat", key: "putts", player: "a1", hole: 5, value: 3, basis: revOf(s, "stat:putts:a1:5") });
  ok(a?.applied === true, "D: the golfer fixes the putts (3 putts on 3 strokes)");
  r = await post(`/api/league/${lc.code}/submit`, { roundCode: LR.code, eventId: ev.id, asPlayerId: "a1", playerKey: ses?.sk, roundToken: LR.adminToken }, { "x-league-token": ann.memberToken, ...annA });
  ok(r.ok && (r.recorded || []).includes("Ann Fox"), `D: once fixed the card is filed (${JSON.stringify(r).slice(0, 160)})`);
  c.close();
}

// ===== E. historical / imported records (account store) =====
{
  const acc = await post("/api/account/create", { name: "Hist" });
  const AH = { "x-account-id": acc.accountId, "x-account-secret": acc.secret };
  const rec = (code, scores, stats) => ({ code, source: "import", savedAt: Date.now(), endedAt: Date.now(), me: "me", course: course18.slice(0, 9), players: [{ id: "me", name: "Me" }], scores: { me: scores }, stats: { me: stats } });
  let r = await put("/api/account/round", rec("HSV" + Math.random().toString(36).slice(2, 7).toUpperCase(), { 1: 3, 2: 4 }, { 1: { putts: 4 }, 2: { putts: 2 } }), AH);
  ok(r.status === 422 && r.error === "stats-invalid" && r.cells?.length === 1 && r.cells[0].hole === 1 && r.cells[0].putts === 4 && r.cells[0].strokes === 3, `E: an imported record with 4 putts on 3 strokes is refused with the cell (${JSON.stringify(r).slice(0, 200)})`);
  const code = "HSV" + Math.random().toString(36).slice(2, 7).toUpperCase();
  r = await put("/api/account/round", rec(code, { 1: 3, 2: 4 }, { 1: { putts: 0 }, 2: { putts: 2 } }), AH);
  ok(r.ok === true, "E: a valid imported record (0 putts is a real value) is accepted");
  const me = await get("/api/account/me", AH);
  const stored = (me.rounds || []).find((x) => x.code === code);
  ok(stored && stored.stats.me[1].putts === 0, "E: 0 putts stored as 0");
  // A mirror of a LIVE round (its GolfRound exists) is not re-validated here: the round DO validated every edit.
  r = await put("/api/account/round", { code: R.code, savedAt: Date.now(), me: "p1", course: course18, players: [{ id: "p1", name: "Pat" }], scores: { p1: { 1: 2 } }, stats: { p1: { 1: { putts: 2 } } } }, AH);
  ok(r.ok === true, "E: a live-round mirror is stored (authority is the round object)");
}

// ===== F. creation payload can't inject stats =====
{
  const X = await post("/api/round", { name: "Inject", players: [{ id: "p1", name: "P", hcp: 0 }], stats: { p1: { 1: { putts: 9 } } }, statBy: { p1: { 1: { putts: "own" } } } });
  const s = await state(X.code);
  ok(!s.stats?.p1 && !s.statBy?.p1, "F: statistics and provenance in a creation payload are ignored");
}
host.close();
console.log(`WS-SV integrity: ${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
