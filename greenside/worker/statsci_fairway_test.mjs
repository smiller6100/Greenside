// STATS-CI — personal fairway stats, verified against every source a golfer's History can hold, plus Cup miss
// direction on the real worker (CUP_HISTORY path, which stays OFF by default).
//   A. the fairway rule: one denominator, invalid entries named and excluded, recorded-miss-without-side distinct
//      from not recorded, par 3s excluded
//   B. the summary: spatial rows, percentages of one stated denominator, most-common-miss threshold (MISS_SIDE_MIN)
//   C. the real record pipeline: completed everyday round, a score correction (same id, higher revision), an import
//      built by buildImportedRound, a league-linked duplicate, a tournament round, scramble / foursomes team ball,
//      provisional and test-env copies → exactly the expected tallies, once each; filters by format/course
//   D. Cup on the real worker: singles / four-ball miss direction (L / R / side unknown) reaches personal Stats via
//      the export, foursomes contributes nothing, a re-export or account+seat export never adds a second record,
//      the Cup's own tally (golfStats.holeStats) agrees with personal Stats, and the route is off without CUP_HISTORY
// Bundles: statsci_bundle.mjs (worker/_statsci_entry.ts) and worker_bundle.mjs — both built by run_all_tests.sh.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import * as S from "../statsci_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
// A crash (e.g. a record missing from an export) is a FAILURE with a summary line, never a silent stop.
const crash = (e) => { fail++; console.log("  FAIL: test crashed:", (e && e.stack) || e); console.log(`STATS-CI fairway stats: ${pass} passed, ${fail} failed`); process.exit(1); };
process.on("uncaughtException", crash); process.on("unhandledRejection", crash);
const sum = (fw) => `hit ${fw.hit} L ${fw.left} R ${fw.right} ?${fw.miss} / ${fw.opps} (unrec ${fw.unrecorded}, invalid ${fw.invalid}, par3 ${fw.par3})`;

// ---------------- A. the rule ----------------
const PARS = [4, 4, 3, 5, 4, 3, 4, 5, 4];
const course = PARS.map((par, i) => ({ num: i + 1, par }));
const sc = (a) => Object.fromEntries(a.map((v, i) => [i + 1, v]).filter(([, v]) => v != null));
{
  const scores = sc([4, 5, 3, null, 4, 3, 5, 6, 4]);                     // hole 4 (par 5) has NO score
  const stats = {
    1: { fir: true }, 2: { fir: false, fwMiss: "L" },
    3: { fir: true },                                                      // par 3: never counted
    4: { fir: false, fwMiss: "R" },                                        // result on an UNSCORED hole → invalid
    5: { fir: "X" },                                                       // unrecognised stored value → invalid
    7: { fir: false, putts: 9 },                                           // putts > strokes (5) → unresolved → invalid
    8: { fir: false },                                                     // recorded miss, side unknown
    // 9: nothing recorded → NOT recorded (not a miss)
  };
  const t = S.fairwayTally(course, scores, stats);
  ok(t.hit === 1 && t.left === 1 && t.right === 0 && t.miss === 1, `A: only valid results count — ${sum(t)}`);
  ok(t.opps === t.hit + t.left + t.right + t.miss && t.opps === 3, "A: one denominator: opps = hit + left + right + side-unknown (3)");
  ok(t.invalid === 3, `A: invalid entries (unscored hole, unknown value, putts > strokes) are counted as invalid, never as results (got ${t.invalid})`);
  ok(t.unrecorded === 1, "A: a scored par 4/5 with nothing recorded is NOT RECORDED (1), never a miss");
  ok(t.par3 === 2, "A: par 3s are excluded (and counted as such)");
  const nullFir = S.fairwayTally([{ num: 1, par: 4 }], { 1: 4 }, { 1: { fir: null, putts: 2 } });
  ok(nullFir.unrecorded === 1 && nullFir.invalid === 0 && nullFir.opps === 0, "A: fir:null (the wire 'clear') reads as not recorded, not invalid");
  const cell = { fir: true }; S.applyFirWire(cell, false);
  ok(S.fairwayOf(cell) === "miss", "A: the wire value false is a recorded miss with unknown side");
}

// ---------------- B. the summary ----------------
{
  const base = { hit: 0, left: 0, right: 0, miss: 0, opps: 0, unrecorded: 0, par3: 0, invalid: 0 };
  const mk = (o) => { const f = { ...base, ...o }; f.opps = f.hit + f.left + f.right + f.miss; return f; };
  const s1 = S.fairwaySummary(mk({ hit: 12, left: 4, right: 4, miss: 2, unrecorded: 6, par3: 8 }));
  ok(s1.rows.map((r) => r.k).join() === "left,hit,right,miss", "B: rows in spatial order: left, hit, right, then side unknown");
  ok(s1.rows.every((r) => r.pct === Math.round((r.n / 22) * 100)), "B: every percentage is a share of the same denominator (22)");
  ok(s1.tendency.kind === "even" && s1.tendency.each === 4, "B: 4 left / 4 right (8 with a side, >= threshold) → 'no single miss side'");
  ok(s1.excluded.unrecorded === 6 && s1.excluded.par3 === 8 && s1.small === false, "B: exclusions carried; 22 >= SMALL_SAMPLE is not small");
  ok(S.MISS_SIDE_MIN === 5 && S.SMALL_SAMPLE === 20, "B: thresholds: most common miss from 5 misses with a recorded side; small sample under 20");
  const s2 = S.fairwaySummary(mk({ hit: 5, left: 3, right: 1, miss: 6 }));
  ok(s2.tendency.kind === "need" && s2.tendency.have === 4 && s2.tendency.need === 5, "B: 4 misses with a side (6 side-unknown don't count toward it) → not enough data yet");
  const s3 = S.fairwaySummary(mk({ hit: 5, left: 4, right: 1, miss: 2 }));
  ok(s3.tendency.kind === "side" && s3.tendency.side === "left" && s3.tendency.n === 4 && s3.tendency.of === 5 && s3.tendency.pct === 80 && s3.tendency.unknown === 2,
    "B: 4 of 5 misses with a side went left (80%), 2 side-unknown reported separately");
  const s4 = S.fairwaySummary(mk({ hit: 6 }));
  ok(s4.tendency.kind === "none" && s4.small === true && s4.hitPct === 100, "B: no misses → no miss line; 6 results is a small sample");
  ok(S.fairwaySummary(mk({})).hitPct === null, "B: no results → no percentage (never a fabricated 0%)");
}

// ---------------- C. every record source through the real pipeline ----------------
const now = Date.now(), DAY = 86400000;
const fwStats = (arr) => Object.fromEntries(arr.map((v, i) => [i + 1, v]).filter(([, v]) => v));
// 1. a completed everyday round (casual) @ Wanaki: hit, L, [par3], R, ?, [par3], hit, -, hit
const everyday = { code: "EV1", me: "p1", courseName: "Wanaki", course, scores: { p1: sc([4, 5, 3, 5, 4, 3, 4, 5, 4]) },
  stats: { p1: fwStats([{ fir: true }, { fir: false, fwMiss: "L" }, null, { fir: false, fwMiss: "R" }, { fir: false }, null, { fir: true }, null, { fir: true }]) },
  source: "casual", env: "prod", eventId: "-", endedAt: now - 10 * DAY, savedAt: now - 10 * DAY };
// 2. a score/stat correction of a finalized round: the corrected copy (same id, higher revision) replaces the original.
const tourOrig = { code: "TR1", me: "p1", courseName: "Cedar Ridge", name: "Club Championship", course, scores: { p1: sc([4, 4, 3, 5, 4, 3, 4, 5, 4]) },
  stats: { p1: fwStats([{ fir: true }, { fir: true }, null, { fir: true }, { fir: true }, null, { fir: true }, { fir: true }, { fir: true }]) },
  source: "tournament", env: "prod", eventId: "T1", rev: 100, lifecycle: "finalized", endedAt: now - 3 * DAY };
const tourCorr = { ...tourOrig, rev: 101, lifecycle: "corrected",
  stats: { p1: fwStats([{ fir: true }, { fir: false, fwMiss: "R" }, null, { fir: true }, { fir: false, fwMiss: "R" }, null, { fir: true }, { fir: true }, { fir: true }]) } };
// 3. an import through the real builder (OWNER-3 stats: putts / fir / fwMiss), with par from the confirmed course.
const review = { course: "Blackwolf Run", holes: 9, anyUncertain: false, players: [{ name: "Sam", cells: PARS.map((p, i) => ({ hole: i + 1, value: p + 1, uncertain: false })) }] };
const imported = S.buildImportedRound(review, { whenTs: now - 40 * DAY, meIndex: 0, coursePars: PARS, parsComplete: true,
  stats: { 0: { 1: { fir: false, fwMiss: "L" }, 2: { fir: false, fwMiss: "L" }, 4: { fir: false, fwMiss: "L" }, 5: { fir: true }, 3: { fir: false, fwMiss: "R" } } } });
// 4. the everyday round ALSO stored as its authoritative league-linked copy (same played round): counts once.
const league = { ...everyday, source: "league", eventId: "LG1", associations: ["LG1"], rev: now - 9 * DAY, lifecycle: "finalized" };
// 5. never counted: scramble + foursomes team ball, a provisional managed copy, a test-env round.
const allHit = fwStats(PARS.map(() => ({ fir: true })));
const scramble = { ...everyday, code: "SC1", teamMode: "scramble", stats: { p1: allHit }, rev: undefined, lifecycle: undefined };
const foursomes = { ...scramble, code: "FS1", teamMode: "foursomes" };
const provisional = { ...everyday, code: "PV1", source: "outing", provisional: true, stats: { p1: allHit } };
const testEnv = { ...everyday, code: "TE1", env: "test", stats: { p1: allHit } };
const stored = [everyday, tourOrig, imported, scramble, foursomes, provisional, testEnv, league, tourCorr];

const elig = S.eligibleForIndividualStats(stored, "prod");
ok(elig.length === 3, `C: 3 eligible individual records (everyday/league once, corrected tournament once, import) — got ${elig.length}: ${elig.map((r) => r.code).join()}`);
ok(elig.find((r) => r.code === "TR1")?.rev === 101, "C: the CORRECTED tournament copy is the one counted (same id, higher revision)");
ok(elig.find((r) => r.code === "EV1")?.source === "league", "C: the league-linked authoritative copy is the one counted");
const rms = elig.map(S.roundMetrics).filter(Boolean);
const tot = rms.reduce((t, r) => S.addFairway(t, r.fw), S.emptyFairway());
// expected: everyday hit 3, L 1, R 1, ?1, unrec 1 · tournament(corrected) hit 5, R 2 · import hit 1, L 3 (hole 3 is par 3 → excluded), unrec 3
const EXP = { hit: 3 + 5 + 1, left: 1 + 0 + 3, right: 1 + 2 + 0, miss: 1, unrecorded: 1 + 0 + 3, invalid: 0 };
ok(tot.hit === EXP.hit && tot.left === EXP.left && tot.right === EXP.right && tot.miss === EXP.miss, `C: totals across sources ${sum(tot)} (expected hit ${EXP.hit} L ${EXP.left} R ${EXP.right} ?${EXP.miss})`);
ok(tot.unrecorded === EXP.unrecorded && tot.invalid === 0, `C: not recorded ${tot.unrecorded} (expected ${EXP.unrecorded}); no invalid entries in clean data`);
ok(tot.opps === 17, `C: one denominator — 17 par 4/5 tee shots with a result (got ${tot.opps})`);
const imp = rms.find((r) => r.source === "import");
ok(imp && imp.fw.left === 3 && imp.fw.hit === 1 && imp.fw.right === 0 && imp.fw.par3 === 2, "C: the imported round's left/right/hit (from the shared ScoreEditor fields) is read by the same rule; its par-3 'R' is excluded");
const tour = rms.find((r) => r.source === "tournament");
ok(tour.fw.right === 2 && tour.fw.hit === 5, "C: the correction's changed fairways (two misses right) replace the original all-hit card");
const byKind = (k) => S.filterRounds(rms, { range: "all", kind: k, course: "" }, now).reduce((t, r) => S.addFairway(t, r.fw), S.emptyFairway());
ok(byKind("league").left === 1 && byKind("league").opps === 6, "C: Format=League → the league-linked round only");
ok(byKind("import").left === 3 && byKind("tournament").right === 2 && byKind("casual").opps === 0, "C: Format=Imported / Tournament narrow correctly; no casual duplicate of the league round");
ok(S.filterRounds(rms, { range: "30", kind: "all", course: "" }, now).length === 2, "C: Dates=Last 30 days drops the 40-day-old import");
ok(S.filterRounds(rms, { range: "all", kind: "all", course: rms.find((r) => r.courseName === "Blackwolf Run").courseKey }, now).length === 1, "C: Course filter");
ok(S.historyForDisplay(stored, "prod").filter((r) => r.code === "EV1").length === 1 && S.historyForDisplay(stored, "prod").filter((r) => r.code === "TR1").length === 1,
  "C: History shows the everyday/league round once and the corrected tournament round once");

// ---------------- D. Cup on the real worker (CUP_HISTORY path) ----------------
const DO = (c) => ({ className: c, useSQLite: true });
const mk = (bindings) => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: new URL("../worker_bundle.mjs", import.meta.url).pathname, compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", ...bindings },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = mk({ CUP_HISTORY: "on" }); await mf.ready;
const B = "http://127.0.0.1:8787";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ipn = 20;
const H = () => ({ "content-type": "application/json", "cf-connecting-ip": `203.0.113.${ipn++ % 250}` });
const post = (p, b, h = {}, m = mf) => m.dispatchFetch(B + p, { method: "POST", headers: { ...H(), ...h }, body: JSON.stringify(b) });
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(B + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const getState = async (code) => (await mf.dispatchFetch(`${B}/api/cup/${code}`, { headers: H() })).json();
async function sock(code) {
  const r = await mf.dispatchFetch(`${B}/api/cup/${code}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { msgs, send: (o) => ws.send(JSON.stringify(o)), last: (t) => msgs.filter((m) => m.type === t).pop(), close: () => { try { ws.close(); } catch {} } };
}
const signup = async (u, n) => (await post("/api/account/signup", { username: u, password: "secret123", name: n })).json();
const auth = (a) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret });
const CP = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 5, 4, 4, 3, 4, 5, 4];
const cup = await (await post("/api/cup/create", { name: "Fairway Cup", course: { name: "Cedar Ridge", holes: CP.map((par, i) => ({ num: i + 1, par, si: i + 1 })) } }, await creatorH())).json();
const C = cup.code;
const admin = await sock(C); const A = (o) => admin.send({ ...o, token: cup.adminToken });
A({ type: "meta", statsOn: true, method: "gross" }); A({ type: "inviteGet" }); await sleep(250);
const INV = admin.last("invite")?.token;
const sam = await signup("sam_statsci", "Sam Shaw");
const sj = await (await post(`/api/cup/${C}/account`, { action: "join", name: "Sam Shaw", hcp: 9, invite: INV }, auth(sam))).json();
const SAM = sj.id, samTok = sj.token;
ok(SAM === "acct_" + sam.accountId && !!samTok, "D setup: Sam joins with his account (account seat + seat credential)");
A({ type: "rosterAdd", players: [{ name: "Pat Partner", hcp: 7, team: "A" }, { name: "Oli Opp", hcp: 8, team: "B" }, { name: "Vic Vance", hcp: 9, team: "B" }] }); await sleep(250);
let st = await getState(C);
const id = (n) => st.roster.find((p) => p.name === n).id; const PAT = id("Pat Partner"), OLI = id("Oli Opp"), VIC = id("Vic Vance");
A({ type: "rosterUpdate", id: SAM, team: "A" });
A({ type: "sessionAdd", name: "Singles", format: "singles" }); A({ type: "sessionAdd", name: "Four-Ball", format: "fourball" }); A({ type: "sessionAdd", name: "Foursomes", format: "foursomes" }); await sleep(300);
st = await getState(C); const sid = (n) => st.sessions.find((s) => s.name === n).id;
A({ type: "matchAdd", sessionId: sid("Singles"), sideA: [SAM], sideB: [OLI] });
A({ type: "matchAdd", sessionId: sid("Four-Ball"), sideA: [SAM, PAT], sideB: [OLI, VIC] });
A({ type: "matchAdd", sessionId: sid("Foursomes"), sideA: [SAM, PAT], sideB: [OLI, VIC] }); await sleep(300);
st = await getState(C);
const mOf = (n) => st.matches.find((m) => m.sessionId === sid(n)).id; const MS = mOf("Singles"), MF = mOf("Four-Ball"), MO = mOf("Foursomes");
let rq = 0;
const score = (m, slot, h, v) => A({ type: "score", matchId: m, slot, hole: h, value: v, reqId: "s" + rq++ });
// [COMMISH O5-04] the commissioner may not record a golfer's stats during play: Sam records his own with his seat
// credential (as the app does); the seatless partner / opponent entries go in through Sam in group mode.
const stat = (m, p, h, k, v) => admin.send({ type: "stat", matchId: m, playerId: p, hole: h, key: k, value: v, reqId: "t" + rq++, ptoken: samTok });
const groupMode = async (on) => { A({ type: "meta", statEntryMode: on ? "group" : "personal" }); await sleep(150); };
// Singles, 18 holes all halved (final, Halved). Sam's fairways: h0 L, h1 R, h3 L, h4 miss (no side), h5 hit, h2 (par 3) "L" (excluded).
for (let h = 0; h < 18; h++) { score(MS, SAM, h, CP[h]); score(MS, OLI, h, CP[h]); }
await sleep(500);
stat(MS, SAM, 0, "fir", "L"); stat(MS, SAM, 1, "fir", "R"); stat(MS, SAM, 3, "fir", "L"); stat(MS, SAM, 4, "fir", false); stat(MS, SAM, 5, "fir", true); stat(MS, SAM, 2, "fir", "L");
await groupMode(true); stat(MS, OLI, 0, "fir", "R"); await sleep(150); await groupMode(false); // the opponent's: never Sam's
// Four-ball, 6 holes in (live; a live match never counts in Stats). Then all 18 so it is final.
for (let h = 0; h < 18; h++) { score(MF, SAM, h, CP[h]); score(MF, PAT, h, CP[h]); score(MF, OLI, h, CP[h]); score(MF, VIC, h, CP[h]); }
await sleep(500);
stat(MF, SAM, 0, "fir", "R"); stat(MF, SAM, 1, "fir", true);
await groupMode(true); stat(MF, PAT, 3, "fir", "L"); await sleep(150); await groupMode(false); // Pat's miss is Pat's
// Foursomes: team ball, all 18; a fairway entered against Sam on the shared ball must never reach his Stats.
for (let h = 0; h < 18; h++) { score(MO, "A", h, CP[h]); score(MO, "B", h, CP[h]); }
stat(MO, SAM, 0, "fir", "L");
await sleep(800);
st = await getState(C);

ok(st.matches.find((x) => x.id === MS).stats?.[OLI]?.[0]?.fwMiss === "R" && st.matches.find((x) => x.id === MF).stats?.[PAT]?.[3]?.fwMiss === "L",
  "D setup: the opponent's and partner's own misses were recorded (group mode), so the attribution checks below are real");
// The Cup's own tally (what the Cup hub "You" panel and the match-complete sheet show), now with miss sides.
const cupTally = (m, p) => S.holeStats(S.courseForSession(st, st.matches.find((x) => x.id === m).sessionId).holes, st.matches.find((x) => x.id === m).scores[p] || [], (st.matches.find((x) => x.id === m).stats || {})[p] || {});
const own = S.addTally(cupTally(MS, SAM), cupTally(MF, SAM));
ok(own.fwAtt === 7 && own.fwHit === 2 && own.fwL === 2 && own.fwR === 2 && own.fwU === 1, `D: Cup tally splits misses by side — hit ${own.fwHit} L ${own.fwL} R ${own.fwR} ?${own.fwU} of ${own.fwAtt} (par-3 'L' excluded)`);
ok(own.fwHit + own.fwL + own.fwR + own.fwU === own.fwAtt, "D: Cup tally: hit + left + right + side-unknown = attempts");
ok(S.missSideLine(own) === "Missed left 2 · right 2 · direction not tracked 1", `D: Cup miss line reads "${S.missSideLine(own)}"`);
ok(S.missSideLine(S.emptyTally()) === null, "D: no misses → no miss line");
{
  const loose = S.holeStats([{ par: 4 }, { par: 4 }], [4, null], { 0: { fir: false, fwMiss: "L" }, 1: { fir: false, fwMiss: "R" } });
  ok(loose.fwAtt === 1 && loose.fwL === 1 && loose.fwR === 0, "D: Cup tally counts a fairway only on a hole with a recorded gross (same rule as personal Stats)");
}

// Export (seat credential) → personal Stats.
const exp = async (body, h = {}, m = mf) => { const r = await post(`/api/cup/${C}/history`, body, h, m); return { status: r.status, d: await r.json().catch(() => null) }; };
const e1 = await exp({ ptoken: samTok });
ok(e1.status === 200 && e1.d.records.length === 3, `D: export returns Sam's 3 matches (got ${e1.status} ${e1.d?.records?.length})`);
const recS = e1.d.records.find((r) => r.cup.matchId === MS), recF = e1.d.records.find((r) => r.cup.matchId === MF), recO = e1.d.records.find((r) => r.cup.matchId === MO);
ok(recS.stats[SAM][1].fwMiss === "L" && recS.stats[SAM][2].fwMiss === "R" && recS.stats[SAM][5].fir === false && recS.stats[SAM][5].fwMiss === undefined, "D: the singles record carries fairway miss direction (L / R / side unknown) by hole number");
ok(!recF.stats[SAM][4], "D: four-ball: the partner's left miss is never in Sam's record");
ok(Object.keys(recO.stats).length === 0 && !S.isIndividualEligible(recO), "D: foursomes (shared ball) carries no fairway and is not individually eligible");
const cupStats = (recs) => S.eligibleForIndividualStats(recs, "prod").map(S.roundMetrics).filter(Boolean).reduce((t, r) => S.addFairway(t, r.fw), S.emptyFairway());
const pc = cupStats(e1.d.records);
ok(pc.hit === own.fwHit && pc.left === own.fwL && pc.right === own.fwR && pc.miss === own.fwU && pc.opps === own.fwAtt,
  `D: personal Stats from the Cup export equal the Cup's own tally (${sum(pc)})`);
// Re-export, and export by ACCOUNT on the same device: one record per match, no extra contribution.
const e2 = await exp({ ptoken: samTok }); const e3 = await exp({}, auth(sam));
ok(e3.status === 200 && e3.d.records.length === 3, "D: account export works for the account seat");
const merged = S.dedupeRecords([...e1.d.records, ...e2.d.records, ...e3.d.records]);
ok(merged.length === 3, `D: seat + re-export + account export dedupe to 3 records (got ${merged.length})`);
const pm = cupStats(merged);
ok(pm.opps === pc.opps && pm.left === pc.left && pm.right === pc.right, "D: no duplicate History/Stats contribution after repeated and account exports");
ok(S.historyForDisplay([...e1.d.records, ...e3.d.records], "prod").length === 3, "D: History shows each match once");
// Mixed with the personal rounds: the Cup format filter isolates the Cup's miss direction.
const all = [...stored, ...e1.d.records, ...e3.d.records];
const allRms = S.eligibleForIndividualStats(all, "prod").map(S.roundMetrics).filter(Boolean);
const cupOnly = S.filterRounds(allRms, { range: "all", kind: "cup", course: "" }, now).reduce((t, r) => S.addFairway(t, r.fw), S.emptyFairway());
ok(cupOnly.left === 2 && cupOnly.right === 2 && cupOnly.miss === 1 && cupOnly.opps === 7, `D: Format=Ryder Cup shows the Cup's own-ball fairways only (${sum(cupOnly)})`);
ok(allRms.length === 5, `D: 3 personal + 2 own-ball Cup records = 5 Stats rounds (foursomes excluded; got ${allRms.length})`);
ok(S.eligibleForHandicapInput(all, "prod").every((r) => r.source !== "cup"), "D: Cup matches never feed the handicap inputs");
// Default OFF: without CUP_HISTORY the export answers 404 disabled; production config does not bind it.
{
  const off = mk({}); await off.ready;
  const r = await exp({ ptoken: samTok }, {}, off);
  ok(r.status === 404 && r.d?.error === "disabled", "D: without CUP_HISTORY the export route is off (404 disabled)");
  await off.dispose();
  const wr = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  ok(!/CUP_HISTORY/.test(wr), "D: wrangler.jsonc does not bind CUP_HISTORY (stays disabled by default)");
}
admin.close();
await mf.dispose();
console.log(`STATS-CI fairway stats: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
