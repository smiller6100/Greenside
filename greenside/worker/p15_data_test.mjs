// P15 review, corrections 5 and 6: a scorecard GS2 cannot settle by itself is put in front of a Course Data administrator
// (never changed), on ANY course; and a round GS2 cannot trust for a handicap stays in the golfer's history and stats.
// The courses here are made up. BUNDLE is not needed: the modules are built from the source under test (SRC=<root>).
import { build } from "esbuild";
import { readFileSync, rmSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
const ROOT = process.env.SRC || join(dirname(fileURLToPath(import.meta.url)), "..");
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const out = join(tmpdir(), `p15data-${process.pid}.mjs`);
await build({ stdin: { contents: `export * as A from "./src/lib/holeAssoc"; export * as H from "./src/lib/history"; export * as G from "./src/lib/golf"; export * as M from "./worker/mapCenter";`, resolveDir: ROOT, loader: "ts" }, bundle: true, format: "esm", platform: "neutral", mainFields: ["module", "main"], outfile: out, logLevel: "error" });
const { A, H, G, M } = await import(pathToFileURL(out)); rmSync(out);
let U = null; try { const o2 = out.replace(".mjs", "-u.mjs"); await build({ entryPoints: [join(ROOT, "src/lib/usStates.ts")], bundle: true, format: "esm", outfile: o2, logLevel: "silent" }); U = await import(pathToFileURL(o2)); rmSync(o2); } catch { /* the earlier release has no such check */ }

// ---- 5a. the map source's own par tag against the scorecard
const PAR = [4, 5, 3, 4, 4, 3, 4, 5, 4], YDS = [400, 520, 170, 390, 410, 160, 380, 527, 405];
const mapHole = (n, len, par, tagged = true) => { const la = 43 + n * 0.01, d = (len * 0.9144) / 111320; return { ref: n, par, osmPar: par, ...(tagged ? { q: {} } : {}), tee: [la, -88], green: [la + d, -88], line: [[la, -88], [la + d, -88]] }; };
const card = (pars) => pars.map((par, i) => ({ num: i + 1, par, yards: YDS[i], tees: [YDS[i]] }));
const holes = PAR.map((p, i) => mapHole(i + 1, YDS[i], p));
const tagged = A.measureHole(holes[0]).parTag === true; ok(tagged, "setup: the mapped holes carry the map source's own par");
const iss = (pars, hs = holes, extra = {}) => A.mapIssues({ map: { available: true, holes: hs }, card: card(pars), cardState: "authoritative", ...extra }).filter((x) => x.code === "card-par-doubt");
const one = PAR.slice(); one[7] = 4; // 527 yards called a par 4: plausible by yardage, so only the map's own par can question it
ok(A.cardParDoubts(card(one)).doubt.length === 0, "setup: yardage alone cannot question a 527-yard par 4");
{ const r = iss(one); ok(r.length === 1 && r[0].hole === 8 && /par 4/.test(r[0].detail) && /par 5/.test(r[0].detail), `one hole's par differs from the map's own: one question, on that hole, naming both pars (${JSON.stringify(r)})`); ok(r[0]?.severity === "review", "it is a question for a person, never a block"); }
ok(iss(PAR).length === 0, "the pars agree: nothing is asked");
ok(iss(one, holes.map((h) => ({ ...h, par: null, osmPar: null }))).length === 0, "the map states no par: nothing is asked");
{ const other = [5, 4, 4, 5, 3, 4, 5, 4, 3]; ok(iss(other).filter((x) => /OpenStreetMap/.test(x.detail)).length === 0, "most pars differ: that is another course's card, not nine par questions"); }
{ const c0 = JSON.stringify(card(one)); const c = card(one); A.mapIssues({ map: { available: true, holes }, card: c, cardState: "authoritative" }); ok(JSON.stringify(c) === c0, "the scorecard is never changed"); }
{ const swap = PAR.slice(); swap[5] = 5; ok(iss(swap).filter((x) => x.hole === 6).length === 1, "a par its own yardage already questions is asked once, not twice"); }
ok(M.gone("card-par-doubt", 8, { card: true, refs: [8], map: true }) && !M.gone("card-par-doubt", 8, { card: false, refs: [8], map: true }), "the question closes once a readable card agrees, not while the card cannot be read");

// ---- 5b. a saved position in another state than the address
ok(!!U, "the state check exists");
if (U) {
  ok(U.outsideItsState("Sussex WI", 41.54, -84.16) === "WI", "a Wisconsin address with a position in Ohio is found");
  ok(U.outsideItsState("Sussex, WI 53089, USA", 41.54, -84.16) === "WI", "... also with a ZIP code and the country");
  ok(U.outsideItsState("Sussex WI", 43.13, -88.28) === null && U.outsideItsState("Kenosha, WI", 42.45, -87.9) === null, "a position in its own state, or just over the line, is not questioned");
  ok(U.outsideItsState("Dublin, Ireland", 53.3, -6.2) === null && U.outsideItsState("", 1, 1) === null && U.outsideItsState("Sussex WI", null, null) === null && U.outsideItsState("Kohler, WI, Canada", 50, -100) === null, "no state named, or no position: nothing is claimed");
  ok(U.outsideItsState("Adak, AK", 51.9, 176.6) === null && U.outsideItsState("Honolulu, HI", 21.3, -157.8) === null, "Alaska across the date line and Hawaii are in their states");
}

// ---- 6. handicap inputs
const P18 = [4, 5, 3, 4, 4, 3, 4, 5, 4, 4, 5, 3, 4, 4, 3, 4, 5, 4], Y18 = [400, 520, 170, 390, 410, 160, 380, 530, 405, 402, 515, 165, 395, 412, 175, 388, 525, 407];
const course = (n = 18, f = (h) => h) => P18.slice(0, n).map((par, i) => f({ num: i + 1, par, si: i + 1, yards: Y18[i] }));
let id = 0; const sc = (from, to) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [from + i, 5]));
const rd = (c, s, x = {}) => ({ code: `R${++id}`, me: "p1", endedAt: 1e12 + id, savedAt: 1e12 + id, course: c, scores: { p1: s }, players: [{ id: "p1", name: "Golfer" }], ...x });
const inH = (r) => H.eligibleForHandicap(r), inS = (r) => H.eligibleForIndividualStats([r]).length === 1, shown = (r) => H.historyForDisplay([r]).length === 1, why = (r) => (H.whyNotInHandicap ? H.whyNotInHandicap(r) : "(no reason given)"), quiet = (r) => !H.whyNotInHandicap || H.whyNotInHandicap(r) === null;
{ const r = rd(course(), sc(1, 18)); ok(inH(r) && inS(r) && shown(r) && quiet(r), "a full eighteen counts"); }
{ const f = rd(course(), sc(1, 9)), b = rd(course(), sc(10, 18)), n = rd(course(9), sc(1, 9)); ok(inH(f) && inH(b) && inH(n) && quiet(b), "a whole front, back or nine-hole round counts"); }
{ const r = rd(course(), sc(1, 13)); ok(!inH(r) && inS(r) && shown(r) && /full nine or eighteen/.test(why(r)), `stopped on 13: not a handicap round, still in stats and history, with the reason (${why(r)})`); }
{ const s = sc(1, 18); delete s[7]; const r = rd(course(), s); ok(!inH(r) && inS(r) && shown(r), "one hole never entered: the same"); }
{ const r = rd(course(), sc(5, 13)); ok(!inH(r) && shown(r), "nine holes across the turn are not a nine"); }
{ const r = rd(course(18, (h) => (h.num === 6 ? { ...h, par: 5 } : h)), sc(1, 18)); ok(!inH(r) && shown(r) && inS(r) && /hole 6/.test(why(r)), `a par its yardage rules out (160 yards, par 5): out of the estimate, still in history and stats, naming the hole (${why(r)})`); }
{ const r = rd(course(18, (h) => (h.num === 4 ? { ...h, par: null } : h)), sc(1, 18)); ok(!inH(r) && shown(r) && H.eligibleForGrossStats([r]).length === 1 && /not known/.test(why(r)), "an unknown par: out of the estimate, still in history and gross bests"); }
{ const r = rd(course(18, ({ yards, ...h }) => { void yards; return h; }), sc(1, 18)); ok(inH(r) && quiet(r), "a card with real pars and no yardages still counts: nothing about it is in doubt"); }
{ const r = rd(course(18, (h) => (h.num === 8 ? { ...h, par: 4 } : h)), sc(1, 18)); ok(inH(r), "a long but possible par 4 still counts: a maybe is not a reason to drop a golfer's round"); }
{ const c = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json"), "utf8")); const l = c.tees.map((t) => [t.name, t.yards.map((yards, i) => ({ num: i + 1, par: c.rows[t.parRow][i], si: c.rows[t.siRow][i], yards }))]);
  const out = l.filter(([, h]) => !inH(rd(h, sc(1, 18)))).map(([n]) => n); ok(l.length === 7 && Math.min(...l.map(([, h]) => h[2].yards)) < 100 && !out.length, `every tee of an official card counts, down to a par 5 of 95 yards from the junior tee (left out: ${out})`); }
{ const r = rd(course(), sc(1, 18), { provisional: true, src: "outing" }); ok(!inH(r) && shown(r), "an unconfirmed managed result is not used"); }
{ const l = [rd(course(), sc(1, 18)), rd(course(), sc(1, 18)), rd(course(), sc(1, 13))]; ok(G.estimateHandicap(G.roundDiffs(H.eligibleForHandicapInput(l))) === null, "two whole rounds and a 13-hole one do not make an estimate"); }
console.log(`\np15_data: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
