// GAMES9 — independent worked examples for every playable catalog game (pure, no worker).
// Every expected value below was computed BY HAND from the card in the comment next to it (the derivations are in
// docs/review/games9/NOTES.md "Worked examples"). The test calls only the public API (scoreGame, cleanConfig,
// defaultConfig, payloadFromGames, cleanRoundGames, cardsFromRound, GAMES/availableIn) and never an engine helper to
// produce an expectation.
// Build + run from greenside/:
//   npx esbuild worker/_games9_entry.ts --bundle --format=esm --outfile=games9_bundle.mjs && node worker/games9_test.mjs
import * as G from "../games9_bundle.mjs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
console.log("GAMES9 game catalog — hand-computed fixtures");

// ---------------------------------------------------------------- the course (par 72) and four cards
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const SI = [5, 13, 17, 1, 9, 7, 15, 11, 3, 6, 14, 18, 2, 10, 8, 16, 12, 4];
const HOLES = PARS.map((par, i) => ({ num: i + 1, par, si: SI[i] }));
const card = (over) => Object.fromEntries(PARS.map((p, i) => [i + 1, over[i + 1] ?? p]));
// Ann CH 12: par everywhere except birdie 4 on h4, double bogey 5 on h3, bogey 4 on h12 -> gross 74
// Bob CH 0:  par everywhere except 9 on h2 (par 4)                                         -> gross 77
// Cy  CH 0:  bogey 5 on h1, birdie 4 on h18                                                -> gross 72
// Dee CH 0:  birdie 3 on h1, bogey 6 on h18                                                -> gross 72
const SC = { ann: card({ 4: 4, 3: 5, 12: 4 }), bob: card({ 2: 9 }), cy: card({ 1: 5, 18: 4 }), dee: card({ 1: 3, 18: 6 }) };
const P4 = [{ id: "ann", name: "Ann" }, { id: "bob", name: "Bob" }, { id: "cy", name: "Cy" }, { id: "dee", name: "Dee" }];
const H4 = { ann: 12, bob: 0, cy: 0, dee: 0 };
const cards = (ids, extra = {}) => ({ holes: HOLES, players: P4.filter((p) => ids.includes(p.id)), scores: SC, ...extra });
const ALL = ["ann", "bob", "cy", "dee"];
const row = (r, k) => r.rows.find((x) => x.key === k);
const order = (r) => r.rows.map((x) => `${x.posLabel}:${x.key}`).join(" ");

// ---------------------------------------------------------------- catalog integrity
{
  const ids = G.GAMES.map((g) => g.id);
  ok(new Set(ids).size === ids.length, "C1 catalog ids are unique");
  const need = ["stroke-gross", "stroke-net", "stableford", "stableford-modified", "quota", "chicago", "par-bogey", "max-score", "match-singles", "match-fourball", "match-foursomes", "nassau", "round-robin", "nine-points", "six-six-six",
    "scramble-2", "scramble-3", "scramble-4", "texas-scramble", "shamble", "better-ball", "best-1-of-4", "best-2-of-4", "best-3-of-4", "aggregate", "alternate-shot", "greensomes", "chapman", "irish-fourball",
    "wolf", "vegas", "bbb", "skins-gross", "skins-net", "ctp", "longest-drive", "longest-putt", "mystery-hole"];
  for (const id of need) ok(ids.includes(id), `C2 memo §9 game registered: ${id}`);
  // playable is derived: every playable context names all six pillars; unplayable games return a refusal
  for (const g of G.GAMES) for (const c of G.availableIn(g)) { const p = g.pillars[c]; ok(p.engine && p.input && p.handicap && p.results && p.ux && p.tests, `C3 ${g.id} in ${c}: every pillar named`); }
  for (const id of ["texas-scramble", "shamble", "alternate-shot", "greensomes", "chapman", "longest-putt", "mystery-hole", "scramble-3"]) {
    ok(!G.isPlayable(G.gameDef(id)), `C4 ${id} is registered but NOT playable`);
    ok(!G.scoreGame(id, {}, cards(ALL), H4).ok || id === "scramble-3", `C4 ${id}: scoreGame refuses`);
  }
  ok(G.gamesFor("everyday").every((g) => g.pillars.everyday.tests), "C5 every everyday game cites its tests");
  ok(!G.gamesFor("everyday").some((g) => g.id === "match-foursomes" || g.id.startsWith("scramble")), "C5 team-ball formats are not offered in everyday rounds (no team-ball input there)");
  ok(G.isPlayable(G.gameDef("match-foursomes"), "cup") && G.isPlayable(G.gameDef("scramble-4"), "tournament"), "C5 foursomes / scramble stay playable where their input exists (Ryder Cup / tournament)");
  // points only: no stake / money / bet variant anywhere
  ok(!JSON.stringify(G.GAMES.map((g) => g.variants)).match(/stake|money|wager|\bbet\b|\$/i), "C6 no wagering option in any game");
  // Appendix C: the reviewer-confirmed list matches the catalog
  const W = Object.fromEntries(G.WHS_ALLOWANCES.map((r) => [r.format, r.pct.join()]));
  const pctOf = (id) => G.gameDef(id).allowance.pct.join();
  eq(pctOf("stroke-net"), W["individual-stroke"], "C7 net stroke play = Appendix C individual stroke play (95)");
  eq(pctOf("match-singles"), W["singles-match"], "C7 singles match 100");
  eq(pctOf("better-ball"), W["fourball-stroke"], "C7 better ball = four-ball stroke play 85");
  eq(pctOf("match-fourball"), W["fourball-match"], "C7 four-ball match 90");
  eq(pctOf("match-foursomes"), W["foursomes"], "C7 foursomes 50");
  eq(pctOf("scramble-2"), W["scramble-2"], "C7 scramble 2: 35/15");
  eq(pctOf("scramble-4"), W["scramble-4"], "C7 scramble 4: 25/20/15/10");
  eq(["best-1-of-4", "best-2-of-4", "best-3-of-4"].map(pctOf), ["75", "85", "100"], "C7 best 1/2/3 of 4 = 75 / 85 / 100 (Appendix C, flagged unconfirmed)");
  ok(["quota", "chicago", "nine-points", "vegas", "skins-net", "wolf"].every((id) => G.gameDef(id).allowance.source === "custom"), "C7 games outside Appendix C are labelled GS2 custom");
  ok(G.gameDef("stableford").allowance.confirmed === false && G.gameDef("stroke-net").allowance.confirmed === true, "C7 values not re-verified against usga.org are flagged confirmed:false");
}

// ---------------------------------------------------------------- individual
{
  // Ann CH 12 at 100% -> PH 12, strokes on SI 1..12. Net 74 - 12 = 62 (-10). Cy E, Dee E, Bob +5.
  const r = G.scoreGame("stroke-net", { allowance: [100] }, cards(ALL), H4);
  eq(row(r, "ann").value, -10, "I1 net stroke: Ann 74 - 12 = 62, -10");
  eq(order(r), "1:ann T2:cy T2:dee 4:bob", "I1 ties share the position (Cy and Dee level at E)");
  const c = G.scoreGame("stroke-net", { allowance: [100], tieBreak: "cardoff" }, cards(ALL), H4);
  eq(order(c), "1:ann 2:cy 3:dee 4:bob", "I2 card-off: Cy back nine 35 beats Dee 37");
  // 95%: 12 x .95 = 11.4 -> PH 11 (SI 12 loses its stroke) -> net 63, -9
  eq(row(G.scoreGame("stroke-net", { allowance: [95] }, cards(ALL), H4), "ann").value, -9, "I3 net at 95%: PH 11 -> 63, -9");
  const g = G.scoreGame("stroke-gross", {}, cards(ALL), H4);
  eq([row(g, "ann").value, row(g, "bob").value, row(g, "cy").value], [2, 5, 0], "I4 gross: Ann +2, Bob +5, Cy E");
  eq(order(G.scoreGame("stroke-gross", { tieBreak: "cardoff" }, cards(ALL), H4)), "1:cy 2:dee 3:ann 4:bob", "I4 gross card-off: Cy over Dee");
  // Stableford net PH 12: 36 + (72 - 62) = 46 (no hole below zero; h3 exactly 0). Gross: 36 - 2 = 34.
  eq(row(G.scoreGame("stableford", { allowance: [100] }, cards(ALL), H4), "ann").value, 46, "I5 Stableford net: Ann 46 points");
  eq(row(G.scoreGame("stableford", { competition: "gross" }, cards(ALL), H4), "ann").value, 34, "I5 Stableford gross: Ann 34");
  eq(row(G.scoreGame("stableford", { competition: "gross" }, cards(ALL), H4), "bob").value, 34, "I5 Stableford gross: Bob 9 on a par 4 scores 0 there, not negative (36 - 2 = 34)");
  // Modified (tour table) gross: birdie +2, double -3, bogey -1 -> -2. Net PH 12: eagle h4 +5, 11 net birdies +22, h3 -3, h12 -1 -> 23
  eq(row(G.scoreGame("stableford-modified", { competition: "gross" }, cards(ALL), H4), "ann").value, -2, "I6 Modified Stableford gross: Ann -2");
  eq(row(G.scoreGame("stableford-modified", { allowance: [100] }, cards(ALL), H4), "ann").value, 23, "I6 Modified Stableford net: Ann 23");
  eq(row(G.scoreGame("stableford-modified", { competition: "gross", table: { albatross: 5, eagle: 4, birdie: 3, par: 1, bogey: 0, double: -1 } }, cards(ALL), H4), "ann").value, 3 + 15 * 1 + 0 - 1,
    "I6 custom point table applied (birdie 3 + 15 pars x 1 + bogey 0 + double -1 = 17)");
  // Quota: gross points 15 pars x2 + birdie 4 + bogey 1 + double 0 = 35; quota 36 - 12 = 24 -> +11. Chicago: 39 - 12 -> +8
  eq(row(G.scoreGame("quota", {}, cards(ALL), H4), "ann").value, 11, "I7 Quota base 36: 35 points - 24 = +11");
  eq(row(G.scoreGame("quota", { base: "39" }, cards(ALL), H4), "ann").value, 8, "I7 Quota base 39: +8");
  eq(row(G.scoreGame("chicago", {}, cards(ALL), H4), "ann").value, 8, "I7 Chicago: 35 - (39 - 12) = +8");
  // Par/Bogey net PH 12: 12 stroke holes all better than par (+12), h3 and h12 lost (-2) -> 10 up
  const pb = G.scoreGame("par-bogey", { allowance: [100] }, cards(ALL), H4);
  eq([row(pb, "ann").value, row(pb, "ann").display], [10, "10 up"], "I8 Par/Bogey: Ann 10 up");
  eq(row(pb, "bob").display, "1 down", "I8 Par/Bogey: Bob 1 down (lost h2 only)");
  // Maximum score: Bob's 9 on h2 capped
  const cap = (c) => row(G.scoreGame("max-score", { cap: c, competition: "gross" }, cards(ALL), H4), "bob").value;
  eq([cap("ndb"), cap("par3"), cap("dpar"), cap("f8"), cap("f10")], [2, 3, 4, 4, 5], "I9 Maximum score: Bob's 9 capped at ndb 6 / par+3 7 / double par 8 / 8 / 10 (9)");
  // provisional net
  ok(row(G.scoreGame("stroke-net", {}, cards(ALL), { ...H4, bob: null }), "bob").provisional === true, "I10 a golfer without a handicap is provisional in a net game");
}

// ---------------------------------------------------------------- 9 holes and plus handicaps
{
  const nine = { holes: HOLES.slice(0, 9), players: [P4[0]], scores: SC };
  // 9-hole CH 6: strokes on the six lowest SI of the nine (h4 1, h9 3, h1 5, h6 7, h5 9, h8 11). Gross 37 -> net 31, -5.
  eq(row(G.scoreGame("stroke-net", { allowance: [100] }, nine, { ann: 6 }), "ann").value, -5, "N1 9 holes: PH 6 allocated over the nine's SI order -> -5");
  const { handicaps } = G.cardsFromRound({ course: HOLES.slice(0, 9), players: [{ id: "ann", name: "Ann", hcp: 12 }], handicapMode: "perHole", scores: SC });
  eq(handicaps.ann, 6, "N2 everyday 9-hole round plays off half the entered 18-hole handicap");
  const pro = { holes: HOLES, players: [{ id: "pro", name: "Pro" }], scores: { pro: card({ 4: 4, 13: 4 }) } };
  // plus 2 gives two strokes back on SI 18 and 17: gross 70 -> net 72 (E)
  eq(row(G.scoreGame("stroke-net", { allowance: [100] }, pro, { pro: -2 }), "pro").value, 0, "N3 plus handicap +2: strokes given back, 70 -> 72");
  // plus 2.5 at 100% -> +3 (.5 away from zero): 70 -> 73, +1
  eq(row(G.scoreGame("stroke-net", { allowance: [100] }, pro, { pro: -2.5 }), "pro").value, 1, "N3 plus 2.5 rounds to +3");
}

// ---------------------------------------------------------------- match play
{
  // Ann (PH 12) v Cy (0): A h1 h4 h5 h6 h8 h9 h10, B h3 h12, halved h2 h7 h11; after h13 Ann 6 up with 5 to play
  const m = G.scoreGame("match-singles", {}, cards(["ann", "cy"]), H4);
  eq(m.lines[0].status, "Ann wins 6&5", "M1 singles: Ann wins 6&5");
  eq([row(m, "t0").value, row(m, "t1").value, m.complete], [1, 0, true], "M1 1 point to the winner; match complete");
  eq(m.playing, { ann: 12, cy: 0 }, "M1 singles strokes: the difference of Playing Handicaps");
  // Four-ball 90%: adj 10.8 -> 11 strokes for Ann; AB v CD: AB wins 7&5
  const fb = G.scoreGame("match-fourball", { teams: [["ann", "bob"], ["cy", "dee"]] }, cards(ALL), H4);
  eq(fb.playing, { ann: 11, bob: 0, cy: 0, dee: 0 }, "M2 four-ball strokes off the lowest at 90% (10.8 -> 11)");
  eq(fb.lines[0].status, "Ann & Bob wins 7&5", "M2 four-ball: Ann & Bob 7&5");
  ok(!G.scoreGame("match-singles", {}, cards(ALL), H4).ok, "M3 singles refuses 4 golfers");
  // Nassau Ann v Cy: front Ann 5 up, back Ann 4 up, overall Ann 9 up -> 3-0; overall worth 2 -> 4-0
  eq([row(G.scoreGame("nassau", {}, cards(["ann", "cy"]), H4), "t0").value, row(G.scoreGame("nassau", { overallPoints: "2" }, cards(["ann", "cy"]), H4), "t0").value], [3, 4], "M4 Nassau: 3 points (4 with a 2-point overall)");
  // Cy v Dee: Dee wins front (h1), Cy wins back (h18), overall level -> halved 1½ each; hardest-hole: h18 SI 4 beats h1 SI 5 -> Cy 2-1
  const nh = G.scoreGame("nassau", {}, cards(["cy", "dee"]), H4);
  eq([row(nh, "t0").value, row(nh, "t1").value, row(nh, "t0").display], [1.5, 1.5, "1½ pts"], "M5 Nassau level overall halved: 1½ each");
  const nhh = G.scoreGame("nassau", { tie: "hardest" }, cards(["cy", "dee"]), H4);
  eq([row(nhh, "t0").value, row(nhh, "t1").value], [2, 1], "M5 hardest-hole rule: Cy (h18, SI 4) takes the overall");
  ok(!G.scoreGame("nassau", {}, { ...cards(["ann", "cy"]), holes: HOLES.slice(0, 9) }, H4).ok, "M6 Nassau refuses a 9-hole round");
  // Round robin Ann, Cy, Dee: Ann beats Cy 6&5 and Dee 6&4; Cy v Dee halved -> Ann 2, Cy ½, Dee ½
  const rr = G.scoreGame("round-robin", {}, cards(["ann", "cy", "dee"]), H4);
  eq([row(rr, "ann").value, row(rr, "cy").value, row(rr, "dee").value], [2, 0.5, 0.5], "M7 round robin: 2 / ½ / ½");
  eq(order(rr), "1:ann T2:cy T2:dee", "M7 level totals share");
  ok(rr.lines.some((l) => l.status === "Ann wins 6&4") && rr.lines.some((l) => l.status === "Halved"), "M7 each pairing's own result is listed");
  // Nine Points: Ann 72, Cy 45, Dee 45 (162 points over 18 holes)
  const np = G.scoreGame("nine-points", {}, cards(["ann", "cy", "dee"]), H4);
  eq([row(np, "ann").value, row(np, "cy").value, row(np, "dee").value], [72, 45, 45], "M8 Nine Points: 72 / 45 / 45");
  ok(!G.scoreGame("nine-points", {}, cards(ALL), H4).ok, "M8 Nine Points refuses 4 golfers");
  // 6-6-6: Ann 11 strokes; each six-hole match won 3 up by Ann's side
  const s6 = G.scoreGame("six-six-six", {}, cards(ALL), H4);
  eq([row(s6, "ann").value, row(s6, "bob").value, row(s6, "cy").value, row(s6, "dee").value], [9, 3, 3, 3], "M9 6-6-6 (points per hole won): 9 / 3 / 3 / 3");
  const s6s = G.scoreGame("six-six-six", { scoring: "segments" }, cards(ALL), H4);
  eq([row(s6s, "ann").value, row(s6s, "bob").value], [3, 1], "M9 6-6-6 (points per six-hole match): 3 / 1");
  // Vegas on a 3-hole card, gross. h1 45 v 46 (+1 T1); h2 35 (birdie) flips 45 -> 54 (+19 T1); h3 3 & 10 -> 103 v 44 (+59 T2)
  const V3 = [{ num: 1, par: 4, si: 1 }, { num: 2, par: 4, si: 2 }, { num: 3, par: 3, si: 3 }];
  const vc = { holes: V3, players: [{ id: "p", name: "Pat" }, { id: "q", name: "Quinn" }, { id: "r", name: "Ray" }, { id: "s", name: "Sam" }],
    scores: { p: { 1: 4, 2: 3, 3: 3 }, q: { 1: 5, 2: 5, 3: 10 }, r: { 1: 4, 2: 4, 3: 4 }, s: { 1: 6, 2: 5, 3: 4 } } };
  const vg = G.scoreGame("vegas", { competition: "gross" }, vc, {});
  eq([row(vg, "t1").value, row(vg, "t0").value, row(vg, "t1").display], [39, -39, "+39"], "M10 Vegas with birdie flip: Ray & Sam +39");
  eq(row(G.scoreGame("vegas", { competition: "gross", birdieFlip: "off" }, vc, {}), "t1").value, 48, "M10 Vegas without the flip: +48");
  eq([G.vegasNumber(4, 5, false), G.vegasNumber(10, 4, false), G.vegasNumber(4, 5, true)], [45, 104, 54], "M10 Vegas numbers (10+ goes first; flip reverses)");
}

// ---------------------------------------------------------------- team (own ball)
{
  // Better ball 85%: Ann PH 10 (10.2) -> AB -11; CD -2
  const bb = G.scoreGame("better-ball", { teams: [["ann", "bob"], ["cy", "dee"]] }, cards(ALL), H4);
  eq([row(bb, "t0").value, row(bb, "t1").value, bb.playing.ann], [-11, -2, 10], "T1 better ball 85%: Ann & Bob -11, Cy & Dee -2 (Ann PH 10)");
  // Best 2 of 4 at 85% (one team of four): -13; Irish four-ball (best 2 Stableford of 4, 85%): 72 + 13 = 85
  eq(row(G.scoreGame("best-2-of-4", {}, cards(ALL), H4), "t0").value, -13, "T2 best 2 of 4: -13");
  eq(row(G.scoreGame("irish-fourball", {}, cards(ALL), H4), "t0").value, 85, "T3 Irish four-ball: 85 points");
  // Best 1 of 4 at 75%: Ann PH 9 (12 x .75), strokes on SI 1..9 (h1 h4 h5 h6 h9 h10 h13 h15 h18). Lowest net of the four:
  //   h1 3 (-1, Ann/Dee) h4 3 (-2) h5 h6 h9 h10 h13 h15 h18 one under each (-7); every other hole par -> -10
  eq(row(G.scoreGame("best-1-of-4", {}, cards(ALL), H4), "t0").value, -10, "T4 best 1 of 4 at 75%: -10");
  // Aggregate pairs 95%: Ann PH 11 -> 63 + Bob 77 = 140 v 144 -> -4; Cy + Dee 144 -> E
  const ag = G.scoreGame("aggregate", { teams: [["ann", "bob"], ["cy", "dee"]] }, cards(ALL), H4);
  eq([row(ag, "t0").value, row(ag, "t1").value], [-4, 0], "T5 aggregate (pairs, 95%): -4 and E");
  ok(!G.scoreGame("best-2-of-4", {}, cards(["ann"]), H4).ok, "T6 best 2 of 4 refuses a one-golfer card");
  // Scramble 2 (team ball): AB 71 gross, team handicap 0 x 35% + 12 x 15% = 1.8 -> 2 -> 69 (-3); CD 72 (E)
  const tsA = Object.fromEntries(PARS.map((p, i) => [i + 1, i === 0 ? 3 : p])), tsB = Object.fromEntries(PARS.map((p, i) => [i + 1, p]));
  const scr = G.scoreGame("scramble-2", {}, { ...cards(ALL), teams: [["ann", "bob"], ["cy", "dee"]], extra: { teamScores: { 0: tsA, 1: tsB } } }, H4);
  eq([row(scr, "t0").value, scr.playing.t0, row(scr, "t1").value], [-3, 2, 0], "T7 2-person scramble: team handicap 2, -3");
}

// ---------------------------------------------------------------- side games
{
  // Net skins, carry-over: Ann 17, one skin still open (h18 tie)
  const sn = G.scoreGame("skins-net", {}, cards(ALL), H4);
  eq([row(sn, "ann").value, row(sn, "bob").value + row(sn, "cy").value + row(sn, "dee").value], [17, 0], "S1 net skins: Ann 17");
  ok(/1 skin still open/.test(sn.tieText), "S1 the unwon carry is reported (1 open)");
  // Gross skins, carry-over: Dee 1 (h1), Ann 3 (h4), Cy 14 (h18 after 13 carried)
  const sg = G.scoreGame("skins-gross", {}, cards(ALL), H4);
  eq([row(sg, "dee").value, row(sg, "ann").value, row(sg, "cy").value, row(sg, "bob").value], [1, 3, 14, 0], "S2 gross skins with carry-over: 1 / 3 / 14 / 0");
  const sgn = G.scoreGame("skins-gross", { carryover: "off" }, cards(ALL), H4);
  eq([row(sgn, "dee").value, row(sgn, "ann").value, row(sgn, "cy").value], [1, 1, 1], "S2 no carry-over: one skin each on h1, h4, h18");
  // Validation on a 3-hole card: X wins h1, fails to back it up on h2 (Y wins h2 with the carried skin: pot 2),
  // Y ties h3 (the last hole) -> validated, gets 2; h3 tied -> 1 open
  const VH = [{ num: 1, par: 4, si: 1 }, { num: 2, par: 4, si: 2 }, { num: 3, par: 4, si: 3 }];
  const val = G.scoreGame("skins-gross", { validate: "on" }, { holes: VH, players: [{ id: "x", name: "X" }, { id: "y", name: "Y" }], scores: { x: { 1: 3, 2: 5, 3: 4 }, y: { 1: 4, 2: 4, 3: 4 } } }, {});
  eq([row(val, "x").value, row(val, "y").value], [0, 2], "S3 validation: unbacked skin carries; Y wins 2");
  ok(/1 skin still open/.test(val.tieText), "S3 tied last hole leaves 1 open");
  // Wolf (everyday engine): h1 wolf W picks X and their side wins (1 each), h2 wolf X lone wins (3)
  const W4 = [{ id: "w", name: "W" }, { id: "x", name: "X" }, { id: "y", name: "Y" }, { id: "z", name: "Z" }];
  const wc = { holes: VH.slice(0, 2), players: W4, scores: { w: { 1: 4, 2: 4 }, x: { 1: 5, 2: 3 }, y: { 1: 5, 2: 4 }, z: { 1: 5, 2: 5 } }, extra: { wolf: { 1: "x", 2: "lone" } } };
  const wr = G.scoreGame("wolf", { competition: "gross" }, wc, {});
  eq([row(wr, "x").value, row(wr, "w").value, row(wr, "y").value], [4, 1, 0], "S4 Wolf: X 4, W 1");
  const br = G.scoreGame("bbb", {}, { ...wc, extra: { bbb: { 1: { bingo: "w", bango: "x", bongo: "w" } } } }, {});
  eq([row(br, "w").value, row(br, "x").value], [2, 1], "S5 Bingo Bango Bongo: W 2, X 1");
  const ct = G.scoreGame("ctp", {}, { ...wc, extra: { contests: { ctp: { 3: { id: "y", dist: 12 }, 7: { id: "y", dist: 5 } }, long: { 1: { id: "z", dist: 280 } } } } }, {});
  eq([row(ct, "y").value, ct.rows[0].key], [2, "y"], "S6 closest to the pin: Y 2 holes");
  eq(row(G.scoreGame("longest-drive", {}, { ...wc, extra: { contests: { long: { 1: { id: "z", dist: 280 } } } } }, {}), "z").value, 1, "S6 longest drive: Z");
}

// ---------------------------------------------------------------- configuration and the everyday round
{
  eq(G.cleanConfig("stableford-modified", { table: { birdie: 99, par: "x" }, competition: "zzz", allowance: [250], junk: 1 }),
    { competition: "net", table: { albatross: 8, eagle: 5, birdie: 20, par: 0, bogey: -1, double: -3 }, allowance: [100], tieBreak: "share" }, "K1 cleanConfig clamps the table, ignores unknown values and keys");
  eq(G.defaultConfig("stroke-net").allowance, [100], "K2 everyday net stroke defaults to 100% (WHS8 casual default)");
  eq(G.defaultConfig("stroke-net", "tournament").allowance, [95], "K2 organized net stroke defaults to the Appendix C 95%");
  eq(G.defaultConfig("best-2-of-4").allowance, [85], "K2 best 2 of 4 defaults to 85%");
  ok(G.defaultConfig("nassau").allowance === undefined && G.scoreGame("nassau", G.defaultConfig("nassau"), cards(ALL), H4).playing.ann === 11, "K2 Nassau allowance is automatic: four-ball 90% (Ann 11)");
  eq(G.allowanceBadge("stroke-net", 95, "everyday"), "WHS recommended", "K3 95% net stroke badge");
  eq(G.allowanceBadge("stroke-net", 100, "everyday"), "GS2 everyday default", "K3 100% everyday badge");
  eq(G.allowanceBadge("quota", 100), "GS2 custom (not in Appendix C)", "K3 custom badge");
  // payloads: the classic net round stays a classic round; a catalog game writes gameId + a net fallback tab
  const p1 = G.payloadFromGames(G.DEFAULT_GAMES());
  eq([p1.gameId, p1.formats.net, p1.sideGames.length], [null, true, 0], "R1 default selection = classic Net round (no gameId)");
  const p2 = G.payloadFromGames({ main: { gameId: "stableford", gameConfig: {} }, sides: [{ gameId: "skins-net", gameConfig: { carryover: "off" } }, { gameId: "wolf", gameConfig: {} }] });
  eq([p2.gameId, p2.formats.net, p2.games.wolf, p2.sideGames.map((s) => s.gameId), p2.sideGames[0].gameConfig.carryover], ["stableford", true, true, ["skins-net"], "off"], "R2 Stableford + net skins + Wolf: catalog ids stored, Wolf reuses the Round's wolf input");
  const p3 = G.payloadFromGames({ main: { gameId: "stroke-gross", gameConfig: {} }, sides: [] });
  eq([p3.gameId, p3.formats.gross, p3.formats.net], [null, true, false], "R3 gross stroke = classic Gross tab");
  eq(G.payloadFromGames({ main: { gameId: "stroke-net", gameConfig: { allowance: [95] } }, sides: [] }).gameId, "stroke-net", "R4 a non-default net (95%) is stored as a catalog game");
  // server cleaning
  const cl = G.cleanRoundGames({ gameId: "skins-net", sideGames: [{ gameId: "stableford" }, { gameId: "skins-gross" }, { gameId: "skins-gross" }, { gameId: "wolf" }, { gameId: "nope" }] });
  eq([cl.gameId, cl.sideGames.map((s) => s.gameId)], [null, ["stableford", "skins-gross"]], "R5 server drops a side-only game as main, duplicates, Wolf (travels as games.wolf) and unknown ids");
  eq(G.cleanRoundGames({ gameId: "stableford", sideGames: [{ gameId: "stableford" }, { gameId: "stroke-net" }, { gameId: "nassau" }] }).sideGames.map((s) => s.gameId), ["nassau"], "R5 a side game never repeats the main format or the classic Net tab; Nassau can ride alongside");
  eq(G.cleanRoundGames({ gameId: "match-foursomes" }).gameId, null, "R5 server refuses a format not playable in everyday rounds");
  eq(G.cleanRoundGames({ gameId: "quota", gameConfig: { base: "39", evil: "<x>" } }).gameConfig, { base: "39", table: { eagle: 8, birdie: 4, par: 2, bogey: 1, double: 0 }, tieBreak: "share" }, "R5 config cleaned on the server");
  // round boards from a stored round
  const st = { course: HOLES, players: [{ id: "ann", name: "Ann", hcp: 12 }, { id: "cy", name: "Cy", hcp: 0 }], scores: SC, handicapMode: "perHole", gameId: "quota", gameConfig: {}, sideGames: [{ gameId: "skins-net", gameConfig: {} }] };
  const boards = G.roundBoards(st);
  eq(boards.map((b) => b.gameId), ["quota", "skins-net"], "R6 the round shows its catalog boards (main, then side games)");
  eq(row(boards[0].result, "ann").value, 11, "R6 quota board from round state: Ann +11");
  const off = G.roundBoards({ ...st, handicapMode: "gross", gameId: "stableford" });
  eq(row(off[0].result, "ann").value, 34, "R7 handicaps Off for the round: Stableford scored gross (34)");
  const back = G.gamesFromRound({ formats: { net: true }, games: { wolf: true, vegas: true } });
  eq([back.main.gameId, back.sides.map((s) => s.gameId)], ["stroke-net", ["wolf", "legacy:vegas"]], "R8 a pre-GAMES9 round reads back as Net + Wolf + classic Vegas (kept as it was)");
  eq(G.payloadFromGames(back).games.vegas, true, "R8 saving it again keeps the classic Vegas");
  const prevSt = { formats: { net: true, gross: true, stableford: true }, games: { vegas: true } };
  const keep = G.payloadFromGames(G.gamesFromRound(prevSt), prevSt);
  eq([keep.formats.net, keep.formats.gross, keep.formats.stableford, keep.gameId], [true, true, true, null], "R9 editing an old Net + Gross + Stableford round keeps all three tabs");
  const dropV = G.payloadFromGames({ ...G.gamesFromRound(prevSt), sides: [] }, prevSt);
  eq(dropV.games.vegas, false, "R9 removing the classic Vegas in Edit round really removes it");
  const toQ = G.payloadFromGames({ main: { gameId: "quota", gameConfig: {} }, sides: [] }, prevSt);
  eq([toQ.formats.net, toQ.formats.gross, toQ.formats.stableford, toQ.gameId], [true, false, false, "quota"], "R9 switching to a catalog game replaces the old tabs with its own board (Net kept for old clients)");
  const toG = G.payloadFromGames({ main: { gameId: "stroke-gross", gameConfig: {} }, sides: [] }, { formats: { net: true } });
  eq([toG.formats.net, toG.formats.gross], [false, true], "R9 switching Net to Gross does not leave Net as the primary tab");
}

{ // L — LGSCHED9 league hook: every league-playable catalog game maps to an existing league engine id
  eq(G.unmappedLeagueGames(), [], "L1 every catalog game playable in a league has a league engine");
  const ids = G.leagueGames().map((g) => g.id);
  eq(Object.values(G.CATALOG_TO_LEAGUE).every((id) => ids.includes(id)), true, "L2 each mapped id is a registered league game");
  eq([G.gameFormat(G.leagueIdFor("stroke-net")), G.gameFormat(G.leagueIdFor("match-fourball")), G.leagueIdFor("quota")], ["net", "match", null], "L3 ids translate; Quota has no league engine");
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
