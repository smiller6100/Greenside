// Simulator golf — the parts with no server and no screen: how the round is stored, how a card is read, what is counted.
// The card layouts are GS2's own reconstructions (worker/fixtures/sim_cards.mjs), not samples of any named product.
import * as M from "../sim_bundle.mjs";
import { CARDS, PAR, SI, AVA, BO, AVA_PUTTS, wide } from "./fixtures/sim_cards.mjs";
let pass = 0, fail = 0; const T = (n, c, d) => { if (c) pass++; else { fail++; console.log("FAIL:", n, d === undefined ? "" : JSON.stringify(d)); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const NUMS = PAR.map((_, i) => i + 1); const by = (a) => Object.fromEntries(a.map((v, i) => [i + 1, v]));
const D = (y, m, d) => new Date(y, m - 1, d, 12).getTime();
const TODAY = "2026-12-26";

// ---- 1. reading a card -------------------------------------------------------------------------------------------------
for (const c of CARDS) {
  const r = M.readSimReply(c.reply); T(`[${c.id}] is read`, !!r); if (!r) continue;
  for (const k of Object.keys(c.want)) if (k !== "players") T(`[${c.id}] ${k}`, eq(r[k], c.want[k]), r[k]);
  T(`[${c.id}] finds exactly the golfers on the card`, r.players.length === c.want.players.length, r.players.map((p) => p.name));
  c.want.players.forEach((w, i) => {
    const p = r.players[i] || {};
    for (const k of Object.keys(w)) { if (k === "allUnsure") T(`[${c.id}] no score is presented as certain`, p.unsure?.length > 0 && p.unsure.every(Boolean), p.unsure); else T(`[${c.id}] golfer ${i + 1} ${k}`, eq(p[k], w[k]), p[k]); }
    if (w.scores && !w.unsure) T(`[${c.id}] golfer ${i + 1} nothing left to check`, p.unsure?.every((u) => !u), p.unsure);
    if (!w.notes) T(`[${c.id}] golfer ${i + 1} totals agree`, eq(p.notes, []), p.notes);
  });
}
T("a picture with nothing on it is not a card", M.readSimReply("") === null && M.readSimReply("I cannot see a scorecard in this image.") === null && M.readSimReply('{"tables":[],"lines":[]}') === null);
T("a reply cut off in the middle does not break the reader", M.readSimReply(CARDS[0].reply.slice(0, 220)) === null || Array.isArray(M.readSimReply(CARDS[0].reply.slice(0, 220)).players));
T("markup in a name is not kept", !/[<>]/.test(M.readSimReply(JSON.stringify({ tables: [{ header: ["Hole", ...NUMS.map(String)], rows: [["<b>Ava</b>", ...AVA.map(String)]] }] })).players[0].name));
T("an ambiguous numeric date is not guessed", M.printedDate("03/04/2026") === null && M.printedDate("4 March 2026") === "2026-03-04" && M.printedDate("Feb 31, 2026") === null);
{ // broken rows: a dropped, doubled or added cell must never pass as a certain wrong score unless the card's own sums allow it
  const H = ["Hole", ...NUMS.slice(0, 9), "OUT", ...NUMS.slice(9), "IN", "TOT"].map(String); let seed = 7; const R = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  let wrong = 0, one = 0; const N = 1500;
  for (let i = 0; i < N; i++) {
    const sc = PAR.map((p) => Math.max(1, p + Math.floor(R() * 5) - 1)); const row = wide(sc); const at = Math.floor(R() * row.length), o = R();
    if (o < 0.5) row.splice(at, 1); else if (o < 0.8) row.splice(at, 0, ""); else row.splice(at, 0, row[at]);
    const r = M.readSimReply({ tables: [{ header: H, rows: [["Par", ...wide(PAR)], ["Ava", ...row]] }] }); if (!r) continue; const p = r.players[0];
    if (p.scores.some((v, j) => v != null && !p.unsure[j] && v !== sc[r.holeNums[j] - 1]) && !p.notes.length) wrong++;
    if (p.scores.some((v, j) => v != null && !p.unsure[j])) one++;
  }
  T("1500 cards with one cell dropped or added: no certain score is wrong", wrong === 0, wrong);
  T("and many of them are still read", one > N * 0.4, one);
}

// ---- 2. the model call (stubbed: the vision models do not run here) ------------------------------------------------------
{
  const calls = []; const ai = (replies) => ({ run: async (m, body) => { calls.push({ m, body }); const r = replies.shift(); if (r instanceof Error) throw r; return r; } });
  const png = new Uint8Array(200); png.set([0x89, 0x50, 0x4e, 0x47]);
  let r = await M.scanSimCard(ai([{ response: CARDS[0].reply }]), png); let j = await r.json();
  T("a good first reading is used and no second model is called", r.status === 200 && j.kind === "sim" && eq(j.players[0].scores, AVA) && calls.length === 1);
  T("the picture's own type is declared (a screenshot is a PNG)", /^data:image\/png;base64,/.test(calls[0].body.messages[0].content[1].image_url.url));
  T("the reply is marked not to be stored", r.headers.get("cache-control") === "no-store");
  calls.length = 0; r = await M.scanSimCard(ai([new Error("down"), { answer: "no idea" }, { response: CARDS[10].reply }]), png); j = await r.json();
  T("the next model is tried when one fails or reads nothing", calls.length === 3 && eq(j.players[0].scores, AVA));
  r = await M.scanSimCard(ai([{ response: "" }, { answer: "" }, { response: "a golf swing" }]), png);
  T("an unreadable picture says so and offers no scores", r.status === 422 && (await r.json()).error === "unreadable");
  T("the model is told never to fill in a number", /Never calculate, correct or fill in/.test(M.SIM_PROMPT));
}

// ---- 3. from card to record ----------------------------------------------------------------------------------------------
const read = (id) => M.readSimReply(CARDS.find((c) => c.id === id).reply);
{
  const scan = read("wide-three"); const d = M.draftFromScan(scan, 1);
  T("choosing a row takes only that golfer's scores", eq(NUMS.map((h) => d.scores[h]), BO));
  const rec = M.recordFromDraft(d, { whenTs: D(2026, 12, 14), name: "Bo Hart", acct: "a1" }, 5000);
  const s = JSON.stringify(rec);
  T("no other golfer is in the record", rec.players.length === 1 && !/Ava|Cy/.test(s) && rec.players[0].name === "Bo Hart");
  T("the record holds the card, sealed", eq(NUMS.map((h) => rec.sim.scores[h]), BO) && eq(rec.course, []) && eq(rec.scores, {}) && eq(rec.stats, {}) && rec.sim.v === 1);
  T("the round is an account round like any other", rec.source === "import" && rec.imported === true && rec.env === "prod" && rec.acct === "a1" && /^sim_[a-z0-9]+$/.test(rec.code) && rec.playedAt === D(2026, 12, 14));
  const o = M.openSim(rec); T("opened for display it has its scores and pars again", eq(NUMS.map((h) => o.scores.ip1[h]), BO) && eq(o.course.map((h) => h.par), PAR));
  T("opening does not change the stored record", eq(rec.scores, {}));
}
{
  const d = M.draftFromScan(read("tall-list"), 0); const rec = M.recordFromDraft(d, { whenTs: D(2026, 12, 14), name: "Ava" });
  T("putts, fairways and greens come across", rec.sim.stats[1].putts === 2 && rec.sim.stats[1].fir === false && rec.sim.stats[1].fwMiss === "L" && typeof rec.sim.stats[3].gir === "boolean" && rec.sim.stats[3].fir === undefined, rec.sim.stats[1]);
}
{
  const d = M.draftFromScan(read("unreadable-cells"), 0);
  T("scores to check stop the save", M.draftProblem(d, "2026-12-14", TODAY) === "Check the highlighted scores first.");
  delete d.unsure[3]; delete d.unsure[12];
  T("left blank on purpose, the round can be saved", M.draftProblem(d, "2026-12-14", TODAY) === "");
  const rec = M.recordFromDraft(d, { whenTs: 1, name: "Ava" }); T("and the blank stays blank, never par or zero", !("3" in rec.sim.scores) && !("6" in rec.sim.scores));
}
{
  const d = M.draftFromScan(read("results-list"), 0); T("a results screen becomes a total-only round", d.mode === "total" && d.gross === "84" && d.parTotal === "72" && d.side === "18");
  const rec = M.recordFromDraft({ ...d, stats: { 1: { putts: 2 } }, scores: { 1: 4 } }, { whenTs: 1, name: "Ava" });
  T("total-only makes no hole scores and no hole statistics", rec.sim.totalOnly === true && rec.sim.gross === 84 && eq(rec.sim.scores, {}) && eq(rec.sim.stats, {}) && eq(rec.sim.course, []));
}
{
  const d = M.emptyDraft("back"); d.scores = { 9: 4, 10: 5, 11: 4 };
  T("nothing has to be filled in but a score", M.draftProblem(d, "2026-12-26", TODAY) === "");
  const rec = M.recordFromDraft(d, { whenTs: 1, name: "Ava" }); T("a back nine keeps holes 10 to 18 and drops the hidden front", rec.sim.holes === 9 && rec.sim.course[0].num === 10 && eq(rec.sim.scores, { 10: 5, 11: 4 }));
  T("an unnamed round has a plain title", rec.name === "Simulator round" && rec.courseName === "");
  T("a future date is refused", /future/.test(M.draftProblem(d, "2026-12-27", TODAY)));
  T("more putts than strokes is refused", /hole 10/.test(M.draftProblem({ ...d, stats: { 10: { putts: 6 } } }, "2026-12-26", TODAY)));
  const t = { ...M.emptyDraft("18"), mode: "total" }; T("a total is needed, and must fit the number of holes", !!M.draftProblem(t, "2026-12-26", TODAY) && !!M.draftProblem({ ...t, gross: "31" }, "2026-12-26", TODAY) && M.draftProblem({ ...t, gross: "91" }, "2026-12-26", TODAY) === "");
}
{
  const d = M.draftFromScan(read("wide-single"), 0); const pick = { id: "c1", name: "Harbor Links", holeNums: NUMS, pars: NUMS.map(() => 4), si: NUMS, yards: NUMS.map(() => 100), teeName: "Blue", layout: "18" };
  const w = M.withCourse(d, pick); T("choosing a course never overwrites the printed card", eq(NUMS.map((h) => w.par[h]), PAR) && eq(NUMS.map((h) => w.si[h]), SI) && w.courseId === "c1");
  const e = M.withCourse(M.emptyDraft("18"), { ...pick, holeNums: NUMS.slice(9), pars: PAR.slice(9), si: null, yards: null }); T("with nothing entered it brings its own holes and pars", e.side === "back" && e.par[10] === 4 && e.par[1] === undefined);
}
{
  const scan = M.asSimScan({ course: "Old", holes: 9, players: [{ name: "Ava", scores: [4, 5, 0, 4, 4, 4, 3, 5, 4] }] });
  const d = M.draftFromScan(scan, 0); T("a server without the simulator reader still gives a card to check", d.side === "front" && d.scores[1] === 4 && d.scores[3] === undefined && d.unsure[3] === true);
}

// ---- 4. edit and duplicates ------------------------------------------------------------------------------------------------
const mk = (over = {}, o = {}) => { const d = { ...M.emptyDraft("18"), course: "Harbor Links", par: by(PAR), si: by(SI), scores: by(AVA), stats: by(AVA_PUTTS.map((p) => ({ putts: p }))), parFrom: "card", ...over }; return M.recordFromDraft(d, { whenTs: D(2026, 12, 14), name: "Ava", acct: "a1", ...o }); };
{
  const a = mk(); const d = M.draftFromRecord(a); T("a saved round reopens exactly as entered", eq(NUMS.map((h) => d.scores[h]), AVA) && d.course === "Harbor Links" && eq(d.stats[1], { putts: 2 }));
  d.scores[1] = 4; const b = M.recordFromDraft(d, { whenTs: a.playedAt, name: "x", orig: a }, a.savedAt - 50);
  T("an edit keeps the round's identity and wins on every device", b.code === a.code && b.savedAt > a.savedAt && b.sim.scores[1] === 4 && b.acct === "a1" && b.players[0].name === "Ava" && !("restore" in JSON.parse(JSON.stringify(b))));
  T("the same card again is found", M.findSimDuplicate(mk(), [a])?.code === a.code);
  T("a different day is not", M.findSimDuplicate(mk({}, { whenTs: D(2026, 12, 15) }), [a]) === null);
  T("a different round the same day is not", M.findSimDuplicate(mk({ scores: by(BO.map((s) => s + 1)) }), [a]) === null);
  const t = mk({ mode: "total", gross: "84" }); T("its total entered on its own is found", M.findSimDuplicate(t, [a])?.code === a.code && M.findSimDuplicate(a, [t])?.code === t.code);
  T("another total is not", M.findSimDuplicate(mk({ mode: "total", gross: "85" }), [a, t]) === null);
  const outdoor = { ...M.openSim(a), sim: undefined, code: "out1" }; T("an outdoor round is never offered as its duplicate", M.findSimDuplicate(mk(), [outdoor]) === null);
}

// ---- 5. nothing outdoors is touched -----------------------------------------------------------------------------------------
const sims = [mk(), mk({ scores: by(PAR.map((p) => p - 1)) }, { whenTs: D(2026, 12, 15) }), mk({ scores: by(PAR) }, { whenTs: D(2026, 12, 16) })];
const outdoor = [1, 2, 3].map((i) => ({ code: `out${i}`, me: "p1", acct: "a1", name: "Real Course", courseName: "Real Course", players: [{ id: "p1", name: "Ava" }], course: NUMS.map((n) => ({ num: n, par: PAR[n - 1], si: SI[n - 1] })), scores: { p1: by(AVA) }, stats: {}, savedAt: D(2026, 10, i), endedAt: D(2026, 10, i), teamMode: "individual", source: "casual", env: "prod" }));
{
  const { H } = M; const all = [...outdoor, ...sims];
  T("outdoor statistics", eq(H.eligibleForIndividualStats(all).map((r) => r.code).sort(), ["out1", "out2", "out3"]));
  T("outdoor gross records", H.eligibleForGrossStats(all).length === 3 && M.personalBests(all).bestGross18.gross === 84);
  T("handicap", H.eligibleForHandicapInput(all).length === 3 && eq(M.estimateHandicap(M.roundDiffs(all)), M.estimateHandicap(M.roundDiffs(outdoor))));
  T("a simulator round is always out of the handicap", sims.every((r) => H.isHandicapExcluded(r)));
  T("but it is in the history list", H.historyForDisplay(all).length === 6 && H.playedAsOf(sims[0]) === "simulator" && H.playedAsOf(outdoor[0]) === "casual");
  T("opened copies are still recognised", H.eligibleForIndividualStats(sims.map((r) => M.openSim(r))).length === 0 && M.roundDiffs(sims.map((r) => M.openSim(r))).length === 0);
  T("a round logged before signing in is offered to the account", H.unassociatedGuestCasual([{ ...sims[0], acct: undefined }, { ...outdoor[0], acct: undefined }, sims[1]]).length === 2);
  // An older build (or an older server) reads the same record and does not know `sim`: that is the record without it.
  const old = sims.map(({ sim, ...r }) => r);
  T("OLD CLIENT: the raw handicap input finds nothing", M.roundDiffs(old).length === 0);
  T("OLD CLIENT / OLD SERVER: per-round figures find nothing", old.every((r) => M.roundMetrics(r) === null));
  T("OLD CLIENT: no personal best", eq(M.personalBests([...outdoor, ...old]), M.personalBests(outdoor)));
  T("OLD CLIENT: handicap eligibility says no", H.eligibleForHandicapInput(old).length === 0);
  T("OLD CLIENT: the round is still listed as a finished round", H.historyForDisplay(old).length === 3 && old.every((r) => r.endedAt));
}

// ---- 6. simulator statistics ---------------------------------------------------------------------------------------------------
{
  const many = [mk(), mk({ scores: by(BO), putting: "auto" }, { whenTs: D(2026, 12, 17) }), mk({ scores: by(PAR), mulligans: true }, { whenTs: D(2026, 12, 18) }), mk({ mode: "total", gross: "80" }, { whenTs: D(2026, 12, 19) }), mk({ side: "front", gimmies: true }, { whenTs: D(2026, 12, 20) }), mk({ scores: { 1: 5, 2: 5 } }, { whenTs: D(2026, 12, 21) }), mk({ par: {} , scores: by(AVA.map((s) => s - 1)) }, { whenTs: D(2026, 12, 22) })];
  const e = M.simEntries([...outdoor, ...many]); T("only simulator rounds, newest first", e.length === 7 && e[0].date === D(2026, 12, 22));
  const b = M.simBests(e);
  T("lowest 18 is a complete round without mulligans, total-only included", b.h18.low.gross === 66 && b.h18.n === 4 && Math.round(b.h18.avg * 4) === 84 + 85 + 80 + 66, b.h18);
  T("nine and eighteen are apart", b.h9.n === 1 && b.h9.low.gross === 42);
  T("what was left out is counted", b.mulligans === 1 && b.partial === 1 && b.rounds === 7);
  const s = M.simMetrics(e, false), x = M.simMetrics(e, true);
  T("hole figures leave out total-only, mulligan and par-less rounds", s.length === 4 && s.every((m) => m.source === "simulator"));
  T("automatic putts are never the golfer's", s.find((m) => m.date === D(2026, 12, 17)).puttsN === 0 && s.find((m) => m.date === D(2026, 12, 14)).puttsN === 18);
  T("gimmies count in simulator statistics, not beside outdoor putting", s.find((m) => m.hp === 9).puttsN === 9 && x.find((m) => m.hp === 9).puttsN === 0);
  T("greens printed on the card count without putts", M.roundMetrics(M.openSim(mk({ stats: { 1: { gir: true }, 2: { gir: false } } }))).girElig === 2);
}

// ---- 7. the server's check --------------------------------------------------------------------------------------------------------
{
  const rec = mk(); T("an ordinary round passes by untouched", M.intakeSim({ code: "x", scores: { a: { 1: 4 } } }, true) === null);
  const dirty = { ...rec, course: outdoor[0].course, scores: { ip1: by(AVA), ip2: by(BO) }, stats: { ip2: { 1: { putts: 1 } } }, players: [{ id: "ip1", name: "Ava" }, { id: "ip2", name: "Bo" }], handicapExcluded: false, rev: 9, extra: "x", sim: { ...rec.sim, junk: 1, platform: "<b>Studio</b> " + "x".repeat(99) } };
  const k = M.intakeSim(dirty, true).snap;
  T("whatever is sent beside it is dropped", eq(k.scores, {}) && eq(k.course, []) && k.players.length === 1 && !JSON.stringify(k).includes("Bo") && k.handicapExcluded === true && k.extra === undefined && k.sim.junk === undefined);
  T("text is cleaned and short", k.sim.platform.length <= 40 && !/[<>]/.test(k.sim.platform));
  const live = { ...rec }; T("a round played live in GS2 cannot be turned into a simulator round", M.intakeSim(live, false) === null && live.sim === undefined);
  const bad = async (sim) => { const r = M.intakeSim({ ...rec, sim }, true); return r && r.res ? [r.res.status, (await r.res.json()).error] : null; };
  for (const [n, sim] of [["not an object", "yes"], ["no holes", {}], ["7 holes", { ...rec.sim, holes: 7 }], ["a hole twice", { ...rec.sim, course: rec.sim.course.map(() => rec.sim.course[0]) }], ["no score at all", { ...rec.sim, scores: {} }], ["an impossible total", { holes: 18, totalOnly: true, gross: 900 }]]) T(`refused: ${n}`, eq(await bad(sim), [422, "bad-sim"]), await bad(sim));
  T("refused: more putts than strokes", eq(await bad({ ...rec.sim, stats: { 1: { putts: 9 } } }), [422, "stats-invalid"]));
  T("cleaning twice changes nothing", eq(M.cleanSim(k.sim), k.sim) && eq(M.intakeSim(k, true).snap, k));
}

// ---- 8. a round being played, started with the switch on Home (Package 14 H) -------------------------------------------------------
{
  const T0 = Date.now(), day0 = { ...M.emptyDraft("18"), course: "Alder Creek", courseId: "c1", par: by(PAR) };
  const start = M.recordFromDraft(day0, { whenTs: T0, name: "Ana", acct: "A", open: true }, T0);
  T("it can be started with nothing entered", !!start && start.sim.open === true && eq(start.sim.scores, {}) && !start.sim.at);
  T("the same card, not being played, is still refused", M.recordFromDraft(day0, { whenTs: T0, name: "Ana", acct: "A" }, T0) === null && M.cleanSim({ ...start.sim, open: undefined }) === null && M.cleanSim({ ...start.sim, open: "yes" }) === null);
  T("sealed from its first moment", eq(start.scores, {}) && eq(start.course, []) && eq(start.stats, {}) && start.handicapExcluded === true && start.me === "ip1");
  const enter = (rec, holes, now, open = true) => M.recordFromDraft({ ...M.draftFromRecord(rec), scores: { ...M.draftFromRecord(rec).scores, ...holes } }, { whenTs: rec.playedAt, name: "", orig: rec, open }, now);
  const h1 = enter(start, { 1: 5 }, T0 + 1000), done18 = enter(start, by(AVA), T0 + 2000), fin = enter(done18, {}, T0 + 3000, false);
  T("a hole keeps the time it was entered, the others none", eq(h1.sim.at, { 1: T0 + 1000 }), h1.sim.at);
  T("it stays the same round", h1.code === start.code && fin.code === start.code && fin.playedAt === T0);
  T("being played is not finished, finishing is", !M.H.isFinalized(start) && !M.H.isFinalized(done18) && M.H.isFinalized(fin) && fin.sim.open === undefined);
  const figures = (rs) => JSON.stringify([M.H.eligibleForIndividualStats(rs), M.H.eligibleForGrossStats(rs), M.H.eligibleForHandicapInput(rs), M.roundDiffs(rs), M.estimateHandicap(M.roundDiffs(rs)), M.personalBests(rs)]), plain = ({ sim, ...r }) => r;
  const old = (r) => M.H.eligibleForHandicapInput([...outdoor, r]).length === 3 && M.roundDiffs([r]).length === 0 && eq(M.personalBests([...outdoor, r]), M.personalBests(outdoor));
  const nothing = (r) => [r, M.openSim(r)].every((x) => figures([...outdoor, x]) === figures(outdoor)) && old(plain(r)) && !M.H.eligibleForHandicap(r) && M.roundMetrics(plain(r)) === null;   // as stored, opened, and what a build without `sim` can work out of it
  for (const [n, r] of [["just started", start], ["one hole in", h1], ["every hole in, not finished", done18]]) {
    T(`${n}: in no simulator statistic yet`, M.simEntries([r]).length === 0);
    T(`${n}: changes no outdoor statistic, handicap or record, on this build or an older one`, nothing(r));
  }
  T("finished: one simulator round, still nothing outdoors", M.simEntries([fin]).length === 1 && nothing(fin));
  const resume = (rounds, now = T0 + 5000) => M.resumableRounds({ rounds, now, lastCode: "", ended: () => false, filed: () => false, inLeague: true });
  T("Home offers it, marked as what it is", eq(resume([h1]).map((x) => [x.code, x.kind, x.format, x.thru, x.sim]), [[start.code, "resume", "Simulator", 1, true]]), resume([h1]));
  T("also with every hole in: it is never sent to a league", eq(resume([done18]).map((x) => x.kind), ["resume"]));
  T("not once finished, and never a simulator round entered later", resume([fin]).length === 0 && resume([mk()]).length === 0);

  // two phones
  const one = enter(h1, { 2: 4, 3: 6 }, T0 + 5000), two = enter(h1, { 4: 3, 5: 5 }, T0 + 9000);
  const want = { 1: 5, 2: 4, 3: 6, 4: 3, 5: 5 };
  T("two phones: every hole from both is kept, in either order", eq(M.mergeSim(two, one).sim.scores, want) && eq(M.mergeSim(one, two).sim.scores, want), M.mergeSim(one, two).sim.scores);
  T("the mixed copy is newer than both, and mixing again changes nothing", M.mergeSim(two, one).savedAt > two.savedAt && M.mergeSim(M.mergeSim(two, one), one).savedAt === M.mergeSim(two, one).savedAt);
  T("history mixes them the same way", eq(M.H.mergeRecords([one], [two])[0].sim.scores, want) && M.H.mergeRecords([one], [two]).length === 1);
  const fix = enter(one, { 2: 7 }, T0 + 20000); T("the later entry of one hole stands, whichever copy was saved last", M.mergeSim({ ...one, savedAt: T0 + 90000 }, fix).sim.scores[2] === 7 && M.mergeSim(fix, one).sim.scores[2] === 7);
  { const d = M.draftFromRecord(one); delete d.scores[3]; const cleared = M.recordFromDraft(d, { whenTs: T0, name: "", orig: one, open: true }, T0 + 30000); T("a hole cleared later stays cleared", M.mergeSim(two, cleared).sim.scores[3] === undefined && M.mergeSim(cleared, two).sim.scores[3] === undefined && M.mergeSim(cleared, two).sim.scores[4] === 3); }
  T("a finished round is not reopened by a phone still playing it", M.mergeSim(enter(one, { 9: 4 }, T0 + 99000), fin).sim.open === undefined && M.mergeSim(fin, one).sim.open === undefined);
  T("mixing keeps it sealed and clean", eq(M.cleanSim(M.mergeSim(two, one).sim), M.mergeSim(two, one).sim) && eq(M.mergeSim(two, one).scores, {}));
  const a1 = mk(), a2 = { ...a1, savedAt: a1.savedAt + 10, sim: { ...a1.sim, scores: { ...a1.sim.scores, 1: 9 } } }; T("rounds entered afterwards: the later save stands, untouched", M.mergeSim(a2, a1) === a2 && a1.sim.at === undefined);
}
// ---- 9. the switch on Add a past round carries what was entered, both ways ---------------------------------------------------------
{
  const cells = PAR.slice(0, 9).map((_, i) => ({ hole: i + 1, value: i < 3 ? AVA[i] : null, uncertain: i === 4 }));
  const rv = { course: "Alder Creek", holes: 9, anyUncertain: true, players: [{ name: "Cal", cells: cells.map((c) => ({ ...c, value: 8 })) }, { name: "Ana", cells }] };
  const pick = { id: "c1", version: 2, name: "Alder Creek", holeNums: [1, 2, 3, 4, 5, 6, 7, 8, 9], pars: PAR.slice(0, 9), si: SI.slice(0, 9), yards: null, teeName: "White" };
  const d = M.draftFromReview(rv, 1, pick, { 1: { putts: 2, fir: true } }, null);
  T("on: course, tee, holes, scores, statistics and doubts come along; nobody else's scores", d.side === "front" && d.courseId === "c1" && d.teeName === "White" && eq(d.scores, by(AVA.slice(0, 3))) && d.unsure[5] === true && eq(d.stats, { 1: { putts: 2, fir: true } }) && eq(d.par, by(PAR.slice(0, 9))), d);
  const b = M.reviewFromDraft(d, "Ana"); T("off: the same scores, blanks, doubts and course are back", eq(b.review.players, [{ name: "Ana", cells }]) && eq(b.pick.pars, pick.pars) && b.pick.id === "c1" && b.pick.teeName === "White" && eq(b.stats, { 1: { putts: 2, fir: true } }), b);
  const kept = { ...d, platform: "Studio 9", mulligans: true }; const again = M.draftFromReview(b.review, 0, b.pick, b.stats, kept); T("on again: the simulator settings are still there", again.platform === "Studio 9" && again.mulligans === true && eq(again.scores, d.scores));
  T("a blank hole is never filled", M.simOf(d) && Object.keys(M.simOf(d).scores).length === 3);
}
console.log(`sim unit: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
