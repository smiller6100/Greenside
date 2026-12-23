// WS-CUPSTATS — Ryder Cup matches into personal History / Stats (real worker bundle + miniflare, HTTP + WebSocket,
// real accounts), then the exported records through the SAME personal record pipeline the app uses.
//   - singles + four-ball: own-ball individual stats (own gross, own putts / fairways only)
//   - foursomes: participation only (no individual score or stat is ever attributed)
//   - abbreviated match (won 4&3): holes 16-18 absent, nothing invented, no duplicate contribution
//   - identity: one record per golfer per match, stable across repeated fetches, seat vs account, devices
//   - privacy: the golfer is resolved from the credential; nobody can fetch another golfer's export
//   - handicap: Cup matches are excluded from the estimate and from stroke-play personal bests
//   - test gate: the route is off unless CUP_HISTORY="on" (or TEST_MODE)
// Run: node worker/ws_cupstats_test.mjs   (needs worker_bundle.mjs and cupstats_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import * as P from "../cupstats_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mk = (bindings) => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: new URL("../worker_bundle.mjs", import.meta.url).pathname, compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", ...bindings },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = mk({ CUP_HISTORY: "on" }); await mf.ready;
const B = "http://127.0.0.1:8787";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => { const t0 = Date.now(); while (!(await f())) { if (Date.now() - t0 > ms) return false; await sleep(15); } return true; };
let ipn = 10;
const H = () => ({ "content-type": "application/json", "cf-connecting-ip": `203.0.113.${ipn++ % 250}` });
const get = (p, m = mf) => m.dispatchFetch(B + p, { headers: H() });
const post = (p, b, h = {}, m = mf) => m.dispatchFetch(B + p, { method: "POST", headers: { ...H(), ...h }, body: JSON.stringify(b) });
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(B + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
async function sock(code) {
  const r = await mf.dispatchFetch(`${B}/api/cup/${code}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)), last: (t) => msgs.filter((m) => m.type === t).pop(), close: () => { try { ws.close(); } catch {} } };
}
const state = async (code) => (await get(`/api/cup/${code}`)).json();
const signup = async (u, n) => (await post("/api/account/signup", { username: u, password: "secret123", name: n })).json();
const auth = (a) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret });
const exportSeat = async (code, ptoken, extra = {}) => { const r = await post(`/api/cup/${code}/history`, { ptoken, ...extra }); return { status: r.status, d: await r.json().catch(() => null) }; };
const exportAcct = async (code, a) => { const r = await post(`/api/cup/${code}/history`, {}, auth(a)); return { status: r.status, d: await r.json().catch(() => null) }; };

// ---------------- setup: a Cup with three sessions, played through the real socket protocol ----------------
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 5, 4, 4, 3, 4, 5, 4];
const cup = await (await post("/api/cup/create", { name: "Stats Cup", course: { customCard: { reason: "test scorecard" }, name: "Cedar Ridge", holes: PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 })) } }, await creatorH())).json();
const C = cup.code, ADM = cup.adminToken;
const admin = await sock(C);
const A = (o) => admin.send({ ...o, token: ADM });
A({ type: "meta", statsOn: true, method: "gross" }); A({ type: "inviteGet" }); await sleep(200); // gross: results follow the strokes entered
const INV = admin.last("invite")?.token;
// Ann: guest seat (holds a ptoken) — P10-A2: seated by the commissioner on her device (a guest can't self-join).
// Bob: account golfer via the authenticated account route.
const annS = await sock(C); annS.send({ type: "join", token: ADM, id: "g_ann_cupstats1", name: "Ann Archer", hcp: 8, nonce: "nonce_ann_cupstats_abcdefgh" }); await until(() => annS.last("youare"));
const ANN = "g_ann_cupstats1", annTok = annS.last("youare")?.token;
ok(!!annTok, "setup: Ann joins (guest seat credential)");
const bobA = await signup("bob_cupstats", "Bob Baker"); const carlA = await signup("carl_cupstats", "Carl Spectator");
const bj = await (await post(`/api/cup/${C}/account`, { action: "join", name: "Bob Baker", hcp: 12, invite: INV }, auth(bobA))).json();
const BOB = bj.id, bobTok = bj.token;
ok(BOB === "acct_" + bobA.accountId && !!bobTok, "setup: Bob joins with his account (verified seat + credential)");
A({ type: "rosterAdd", players: [{ name: "Ida Iver", hcp: 5, team: "A" }, { name: "Gil Grant", hcp: 10, team: "B" }] }); await sleep(250);
let st = await state(C);
const IDA = st.roster.find((p) => p.name === "Ida Iver").id, GIL = st.roster.find((p) => p.name === "Gil Grant").id;
A({ type: "rosterUpdate", id: ANN, team: "A" }); A({ type: "rosterUpdate", id: BOB, team: "B" });
A({ type: "sessionAdd", name: "Saturday Singles", format: "singles" }); A({ type: "sessionAdd", name: "Four-Ball", format: "fourball" });
A({ type: "sessionAdd", name: "Foursomes", format: "foursomes" }); A({ type: "sessionAdd", name: "Sunday Singles", format: "singles" }); await sleep(300);
st = await state(C);
const sid = (n) => st.sessions.find((s) => s.name === n).id;
A({ type: "matchAdd", sessionId: sid("Saturday Singles"), sideA: [ANN], sideB: [BOB] });
A({ type: "matchAdd", sessionId: sid("Four-Ball"), sideA: [ANN, IDA], sideB: [BOB, GIL] });
A({ type: "matchAdd", sessionId: sid("Foursomes"), sideA: [ANN, IDA], sideB: [BOB, GIL] });
A({ type: "matchAdd", sessionId: sid("Sunday Singles"), sideA: [IDA], sideB: [GIL] }); await sleep(300);
st = await state(C);
const mOf = (n) => st.matches.find((m) => m.sessionId === sid(n));
const MS = mOf("Saturday Singles").id, MF = mOf("Four-Ball").id, MO = mOf("Foursomes").id, MU = mOf("Sunday Singles").id;
let rq = 0;
const score = (matchId, slot, hole, value) => A({ type: "score", matchId, slot, hole, value, reqId: "s" + rq++ });
// [COMMISH] O5-04: the commissioner may not record a golfer's stats during play, so each golfer's stats are entered with
// that golfer's own seat credential (the path the app uses). Ida has no seat: Ann records her partner's stat in group mode.
const SEAT = { [ANN]: annTok, [BOB]: bobTok };
const stat = (matchId, playerId, hole, key, value, by = playerId) => admin.send({ type: "stat", matchId, playerId, hole, key, value, reqId: "t" + rq++, ptoken: SEAT[by] });

// Singles: Ann wins holes 1-4, halves 5-15 → 4 UP with 3 to play = won 4&3. Holes 16-18 are never entered.
for (let h = 0; h < 15; h++) { score(MS, ANN, h, h < 4 ? PARS[h] - 1 : PARS[h]); score(MS, BOB, h, PARS[h]); }
await sleep(500);
// Ann's stats: putts on every hole (2, one-putt on birdies), fairways on par 4/5: hit, L, R, miss-unknown, rest unrecorded.
for (let h = 0; h < 15; h++) stat(MS, ANN, h, "putts", h < 4 ? 1 : 2);
stat(MS, ANN, 0, "fir", true); stat(MS, ANN, 1, "fir", "L"); stat(MS, ANN, 3, "fir", "R"); stat(MS, ANN, 4, "fir", false); stat(MS, ANN, 5, "fir", true);
stat(MS, BOB, 0, "putts", 2); stat(MS, BOB, 0, "fir", true);
await sleep(500);
// Four-ball: 10 holes, Ann's side wins every hole → won 10&8. Ann PICKS UP on hole 3 (no score); Ida scores it.
for (let h = 0; h < 10; h++) {
  if (h !== 2) score(MF, ANN, h, PARS[h]);
  score(MF, IDA, h, PARS[h] - 1); score(MF, BOB, h, PARS[h] + 1); score(MF, GIL, h, PARS[h]);
}
await sleep(400);
stat(MF, ANN, 0, "putts", 2); stat(MF, ANN, 0, "fir", true); stat(MF, ANN, 1, "putts", 3); stat(MF, ANN, 1, "fir", "R");
A({ type: "meta", statEntryMode: "group" }); await sleep(150);
stat(MF, IDA, 0, "putts", 1, ANN); // a partner's stat: never in Ann's record
await sleep(150); A({ type: "meta", statEntryMode: "personal" });
await sleep(300);
// Foursomes: the TEAM ball (slots A / B) over 18 holes, halved.
for (let h = 0; h < 18; h++) { score(MO, "A", h, PARS[h]); score(MO, "B", h, PARS[h]); }
// Sunday Singles (Ida v Gil) only 2 holes in — not Ann's match at all.
score(MU, IDA, 0, 4); score(MU, GIL, 0, 5);
await sleep(700);
st = await state(C);
ok(st.matches.find((m) => m.id === MS).scores[ANN].filter((v) => v != null).length === 15, "setup: singles has 15 holes entered for Ann");

// ---------------- test gate ----------------
{
  const off = mk({}); await off.ready;
  const r = await post(`/api/cup/${C}/history`, { ptoken: annTok }, {}, off);
  const d = await r.json().catch(() => null);
  ok(r.status === 404 && d?.error === "disabled", "gate: without CUP_HISTORY the export route is off (404 disabled)");
  await off.dispose();
}
const pub = await mf.dispatchFetch(`${B}/api/cup/${C}/history-export`, { method: "POST", headers: H(), body: JSON.stringify({ acctId: bobA.accountId }) });
ok(pub.status === 404, "the DO's internal history-export handler is not reachable from the public internet");

// ---------------- Ann (seat credential) ----------------
const e1 = await exportSeat(C, annTok);
ok(e1.status === 200 && e1.d.ok && e1.d.me === ANN, "Ann's seat credential exports Ann's matches");
const recs = e1.d.records;
ok(recs.length === 3, `three played matches → three records (unstarted/other golfers' matches excluded; got ${recs.length})`);
const rS = recs.find((r) => r.cup.matchId === MS), rF = recs.find((r) => r.cup.matchId === MF), rO = recs.find((r) => r.cup.matchId === MO);
ok(rS && rF && rO, "singles, four-ball and foursomes records present");
ok(recs.every((r) => r.code === P.cupRecordCode(C, r.cup.matchId) && r.me === ANN && r.source === "cup" && r.env === "prod" && r.eventId === C), "identity: code CUP-<cup>-<match>, me = Ann's seat, source cup, prod, associated with the Cup");
ok(recs.every((r) => r.handicapExcluded === true), "every Cup record is marked handicap-excluded");

// Singles, abbreviated 4&3
ok(rS.cup.result === "Won 4&3" && rS.cup.closedOut && rS.cup.phase === "final" && rS.lifecycle === "finalized" && rS.endedAt > 0, `singles: Won 4&3, closed out, finalized (got ${rS.cup.result})`);
ok(rS.course.length === 15 && rS.course.map((h) => h.num).join() === Array.from({ length: 15 }, (_, i) => i + 1).join(), "abbreviated: course lists holes 1-15 only (16-18 unplayed, not invented)");
ok(Object.keys(rS.scores[ANN]).length === 15 && rS.scores[ANN][16] == null && rS.scores[ANN][17] == null && rS.scores[ANN][18] == null, "abbreviated: 15 own scores; nothing on 16-18");
ok(Object.keys(rS.scores).join() === ANN && !rS.stats[BOB], "singles: only Ann's own ball is in Ann's record (never the opponent's)");
ok(rS.cup.holesPlayed === 15 && rS.cup.holesTotal === 18 && rS.cup.points === 1 && rS.cup.opponents.join() === "Bob Baker", "singles meta: 15 of 18 holes, 1 point, v Bob Baker");
ok(rS.teamMode === "singles" && P.isIndividualEligible(rS), "singles is individually eligible");

// Four-ball: own ball, picked-up hole
ok(rF.teamMode === "fourball" && P.isIndividualEligible(rF), "four-ball (own ball) is individually eligible");
ok(rF.course.length === 10 && Object.keys(rF.scores[ANN]).length === 9 && rF.scores[ANN][3] == null, "four-ball: 10 match holes, Ann's 9 own scores — the picked-up hole 3 has no score for her");
ok(Object.keys(rF.scores).join() === ANN && Object.keys(rF.stats).join() === ANN, "four-ball: partner Ida's scores and stats are never attributed to Ann");
ok(rF.stats[ANN][1].putts === 2 && rF.stats[ANN][1].fir === true && rF.stats[ANN][2].fir === false && rF.stats[ANN][2].fwMiss === "R", "four-ball: Ann's own putts / fairway (hit, missed right) carried by hole number");
ok(rF.cup.result === "Won 10&8" && rF.cup.partners.join() === "Ida Iver", `four-ball: Won 10&8 with Ida Iver (got ${rF.cup.result})`);

// Foursomes: participation only
ok(rO.teamMode === "foursomes" && !P.isIndividualEligible(rO), "foursomes is NOT individually eligible");
ok(Object.keys(rO.scores).length === 0 && Object.keys(rO.stats).length === 0, "foursomes: no individual score or stat attributed (shared ball)");
ok(rO.course.length === 18 && rO.cup.result === "Halved" && rO.cup.points === 0.5, `foursomes: participation with the match result (Halved, ½; got ${rO.cup.result})`);

// ---------------- pipeline: History / Stats / handicap ----------------
const hist = P.historyForDisplay(recs, "prod");
ok(hist.length === 3, "History shows all three Cup matches (foursomes as participation)");
const elig = P.eligibleForIndividualStats(recs, "prod");
ok(elig.length === 2 && elig.every((r) => r.teamMode !== "foursomes"), "Stats: singles + four-ball only; foursomes never");
const mS = P.roundMetrics(rS);
ok(mS.hp === 15 && mS.puttsN === 15 && mS.putts === 4 * 1 + 11 * 2, `Stats singles: 15 holes, 26 putts (got hp ${mS.hp}, putts ${mS.putts})`);
ok(mS.fw.hit === 2 && mS.fw.left === 1 && mS.fw.right === 1 && mS.fw.miss === 1 && mS.fw.opps === 5, `Stats fairways: hit 2 / L 1 / R 1 / miss 1 of 5 (got ${JSON.stringify(mS.fw)})`);
ok(mS.fw.par3 > 0 && mS.toPar === -4, "par 3s excluded from fairways; singles -4 over 15 holes");
const mF = P.roundMetrics(rF);
ok(mF.hp === 9 && mF.puttsN === 2 && mF.putts === 5, "Stats four-ball: 9 own holes, Ann's 2 recorded putt holes only (Ida's excluded)");
ok(P.eligibleForHandicapInput(recs, "prod").length === 0 && P.isHandicapExcluded(rS), "handicap: Cup matches never feed the estimate");
// Even a full 18-hole own-ball Cup round with every rule otherwise satisfied stays out.
const full18 = { ...rS, code: "CUP-X-full", course: PARS.map((par, i) => ({ num: i + 1, par })), scores: { [ANN]: Object.fromEntries(PARS.map((p, i) => [i + 1, p])) } };
ok(!P.eligibleForHandicap(full18) && P.eligibleForHandicap({ ...full18, source: "casual", handicapExcluded: false, rev: undefined, lifecycle: undefined, endedAt: 1 }), "rule: a complete 18-hole Cup singles is excluded; the same card as a casual round is eligible");
ok(P.personalBests([...recs, full18], "prod").rounds === 0, "stroke-play personal bests exclude Cup match play");
ok(P.filterOptions([mS, mF]).kinds.join() === "cup" && P.filterRounds([mS, mF], { range: "all", kind: "cup", course: "" }, Date.now()).length === 2 && P.KIND_LABEL.cup === "Ryder Cup", "Stats format filter offers Ryder Cup and filters to it");

// ---------------- identity stability ----------------
await sleep(5);
const e2 = await exportSeat(C, annTok);
ok(e2.d.records.length === 3 && e2.d.records.every((r) => recs.some((x) => P.recordId(x) === P.recordId(r))), "repeated fetch: same three identities");
// CUPSTATS2 — corrected assertion: this used to require a HIGHER revision on every fetch (the export stamped the
// server clock, so every refresh rewrote unchanged records). The revision is now content-derived: an unchanged
// match re-exports the IDENTICAL record; only a real change (e.g. a correction, below) raises it.
ok(JSON.stringify(e2.d.records) === JSON.stringify(recs) && e2.d.records.every((r) => Number.isFinite(r.rev) && r.rev > 0), "an unchanged match re-exports the identical record (content-derived revision; nothing rewritten)");
const merged = P.dedupeRecords([...recs, ...e2.d.records, ...recs]);
ok(merged.length === 3 && merged.every((r) => e2.d.records.some((x) => P.recordId(x) === P.recordId(r) && x.rev === r.rev)), "dedupe: fetched three times → three records");
ok(P.mergeRecords(recs, e2.d.records).length === 3, "sync merge (two devices) → three records");
ok(P.eligibleForIndividualStats([...recs, ...e2.d.records], "prod").length === 2, "Stats never double-count a re-fetched match");

// Bob: account route and seat credential resolve to the SAME identity (cross-device / cross-credential).
const b1 = await exportAcct(C, bobA), b2 = await exportSeat(C, bobTok);
ok(b1.status === 200 && b1.d.me === BOB && b2.d.me === BOB, "Bob's verified account and his seat credential both resolve to his seat");
ok(b1.d.records.length === 3 && b1.d.records.every((r) => b2.d.records.some((x) => P.recordId(x) === P.recordId(r))), "account vs seat export: identical record identities");
ok(P.dedupeRecords([...b1.d.records, ...b2.d.records]).length === 3, "account + seat copies on one device dedupe to three");
const bS = b1.d.records.find((r) => r.cup.matchId === MS);
ok(bS.cup.result === "Lost 4&3" && bS.cup.points === 0 && Object.keys(bS.scores).join() === BOB && bS.stats[BOB][1].putts === 2, "Bob's singles: Lost 4&3, his own ball and stats only");
ok(!b1.d.records.some((r) => P.recordId(r) === P.recordId(rS)), "Ann and Bob in the same match are two different personal records");

// ---------------- privacy ----------------
const gilJoin = await sock(C); A({ type: "seatRotate", id: GIL, reqId: "gr" }); await sleep(200);
const gcode = admin.last("seatRotated")?.code; gilJoin.send({ type: "claim", id: GIL, seatCode: gcode }); await sleep(200);
const gilTok = gilJoin.last("youare")?.token;
const g = await exportSeat(C, gilTok);
ok(g.status === 200 && g.d.me === GIL && g.d.records.every((r) => r.me === GIL) && !JSON.stringify(g.d).includes('"' + ANN + '":{'), "Gil's credential returns only Gil's records — never Ann's scores");
ok(g.d.records.length === 3 && !g.d.records.some((r) => r.cup.matchId === MS), "Gil gets his own three matches (incl. Sunday Singles in progress), not Ann's singles");
const gU = g.d.records.find((r) => r.cup.matchId === MU);
ok(gU && !gU.lifecycle && gU.cup.phase === "live" && P.historyForDisplay([gU]).length === 1 && P.eligibleForIndividualStats([gU]).length === 0, "an in-progress match shows in History but never in Stats until final");
const tryId = await exportSeat(C, gilTok, { id: ANN, me: ANN, rosterId: ANN, acctId: bobA.accountId });
ok(tryId.d.me === GIL, "client-supplied id / me / acctId are ignored: identity comes from the credential only");
const forged = await exportSeat(C, "", { acctId: bobA.accountId });
ok(forged.status === 403, "an acctId in the body without account authentication is refused (403)");
ok((await exportSeat(C, "not-a-real-token")).status === 403 && (await exportSeat(C, "")).status === 403, "a bad or missing seat credential is refused");
ok((await exportSeat(C, ADM)).status === 403, "the commissioner's admin token is not a golfer credential");
const badSecret = await post(`/api/cup/${C}/history`, {}, { "x-account-id": bobA.accountId, "x-account-secret": "wrong" });
ok(badSecret.status === 401, "a wrong account secret is refused (401)");
const carl = await exportAcct(C, carlA);
ok(carl.status === 404 && !carl.d.records, "a signed-in golfer who is not on the roster gets nothing (spectators can't export)");
const other = await (await post("/api/cup/create", { name: "Other Cup" }, await creatorH())).json();
ok((await exportSeat(other.code, annTok)).status === 403, "a credential from one Cup is worthless in another");

// ---------------- audited correction after finalize ----------------
A({ type: "cupFinalize", reason: "Weekend over" }); await sleep(250);
// CUP3 — CORRECTED: the correction used to be sent WITHOUT `basis` (an older client's wire) to an already-scored
// cell; since CUP3 that is refused "upgrade-required". The app's correction form sends the match revision it saw.
A({ type: "score", matchId: MS, slot: ANN, hole: 14, value: PARS[14] + 1, reqId: "corr", reason: "card signed with a bogey", basis: (await state(C)).matches.find((m) => m.id === MS).rev || 0 }); await sleep(300);
const e3 = await exportSeat(C, annTok);
const rS3 = e3.d.records.find((r) => r.cup.matchId === MS);
ok(rS3.lifecycle === "corrected" && rS3.cup.cupFinal && rS3.scores[ANN][15] === PARS[14] + 1, "after an audited correction the record is 'corrected' and carries the corrected score");
ok(P.recordId(rS3) === P.recordId(rS) && rS3.rev > rS.rev, "CUPSTATS2: the correction is the same record id with a strictly higher revision");
const after = P.dedupeRecords([...recs, ...e2.d.records, ...e3.d.records]);
ok(after.length === 3 && after.find((r) => r.cup.matchId === MS).lifecycle === "corrected", "the corrected export supersedes the earlier copies (one record)");
const gU3 = (await exportSeat(C, gilTok)).d.records.find((r) => r.cup.matchId === MU);
ok(gU3.lifecycle === "finalized" && /^Stopped/.test(gU3.cup.result) && gU3.course.length === 1, `a match stopped by finalizing the Cup is final as played (1 hole, ${gU3.cup.result})`);

// ---------------- static: CupEvent edit is confined to the export handler ----------------
const ce = readFileSync(new URL("./CupEvent.ts", import.meta.url), "utf8");
ok((ce.match(/WS-CUPSTATS/g) || []).length === 2 && /history-export[\s\S]{0,200}url\.hostname === "do"|url\.hostname === "do" && url\.pathname\.endsWith\("\/history-export"\)/.test(ce), "CupEvent: one internal-only handler + its import, nothing else");
const ex = readFileSync(new URL("./cupExport.ts", import.meta.url), "utf8");
ok(!/storage\.put|storage\.delete/.test(ex), "the export is read-only (never writes Cup storage)");

admin.close(); annS.close(); gilJoin.close();
await mf.dispose();
console.log(`WS-CUPSTATS cup history export: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
