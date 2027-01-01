// Package 16 — the round report: one finished round read against the golfer's own earlier rounds. Pure, unit-tested in
// worker/p16_report_test.mjs.
//
// It owns no statistics. Every figure comes from the shared rules: roundMetrics / fairwaySummary (personalStats),
// personalBests (highlights), simEntries / simMetrics / simBests (simStats), computeStandings (net), and the eligibility
// rules in history. What is new here is only the comparison and the choice of what is worth saying.
//
//   - Compared with: the golfer's own rounds played BEFORE this one, in the same place (outdoor with outdoor, simulator
//     with simulator), so a report never changes because of a later round. The most recent RECENT of them are "usual".
//   - EVERY comparison, scores and statistics alike, is 18 with 18 and 9 with 9, own ball at stroke play. A partial round (nine
//     scattered holes are one: personalStats.roundKindOf), a
//     match (holes are conceded) and an unconfirmed result have their own figures and no "usual"; matches are never part of it.
//   - "Usual" needs MIN_ROUNDS such rounds that recorded that very thing, and enough chances in them (Facet.prior). A
//     difference is only said when it is larger than this golfer's normal round to round change.
//   - "At this course" needs the same course and the same holes, both established (lib/playedLayout): not a shared name, not
//     nine holes that merely carry the same numbers.
//   - What was not recorded is said as "not recorded". It never counts as a miss and never becomes advice.
//   - A shared ball (scramble, foursomes) is nobody's own round: no report.
import { computeStandings } from "./golf";
import { hcpUnset } from "./hcp";
import { personalBests } from "./highlights";
import { eligibleForIndividualStats, hasUsablePar, isFinalized, isHandicapExcluded, isIndividualEligible, isProvisional, playedAtOf, sourceOf, type RoundRecord } from "./history";
import { canonicalizeCourses, fairwaySummary, MISS_SIDE_MIN, pct, roundMetrics, type FairwaySummary, type RM, type RoundKind } from "./personalStats";
import { isSimOpen, isSimTotalOnly, isSimulator, openSim } from "./simRecord";
import { simBests, simEntries, simMetrics } from "./simStats";
import { holesFor } from "./teeCat.ts";
import { playedLayout } from "./playedLayout";

export const RECENT = 10, MIN_ROUNDS = 5, MIN_FOR_RECORD = 3; // a record is a plain fact about earlier rounds; "usual" is an estimate
export type Insight = { key: string; title: string; detail: string };
export type Compared = { n: number; d: number; pct: number | null; usual: number | null };   // usual: a percentage from earlier rounds
export type RoundReport = {
  place: "outdoor" | "simulator"; kind: RoundKind; match: boolean; waiting: boolean;
  holes: number; onCard: number; gross: number; toPar: number; net: { score: number; toPar: number } | null;
  basis: { n: number; kind: RoundKind } | null;                                                // the rounds "usual" comes from; null = nothing is compared
  recent: { n: number; avg: number; diff: number } | null;                                      // same length, to par; diff < 0 is better
  course: { n: number; best: number; avg: number | null; place: number; layout: string } | null; // same course, same holes and pars, to par; avg from MIN_FOR_RECORD
  records: Insight[]; better: Insight[]; work: Insight[];
  fairways: (Compared & { summary: FairwaySummary }) | null; greens: Compared | null; scrambling: Compared | null;
  putts: { total: number; holes: number; three: number; usual: number | null } | null;            // usual: for this many holes
  byPar: { par: number; n: number; avg: number; usual: number | null }[];
  dist: RM["dist"]; missing: string[];
};

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
export const toParText = (n: number, d = 0) => { const v = Number(n.toFixed(d)); return v === 0 ? "E" : v > 0 ? `+${v.toFixed(d)}` : v.toFixed(d); };
const num = (n: number) => String(Number(n.toFixed(1)));
const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((t, x) => t + f(x), 0);
/** The holes a round was PLAYED on, with their pars: the front nine of an eighteen is not its back nine. "" when it is not known
 *  which holes they were. */
const cardOf = (r: any, key: string, nines: Record<string, number>) => {
  const L = playedLayout({ ...r, course: holesFor<any>(r, String(r.me)) }, key.startsWith("c:") ? nines[key.slice(2)] || 0 : 0), sc = (r.scores || {})[String(r.me)] || {}, on = L.holes.filter((h) => sc[h.num] != null && sc[h.num] !== "");
  return { sig: L.known ? on.map((h) => `${h.pid}=${h.par}`).join() : "", label: on.length === L.holes.length ? L.label : playedLayout({ course: on.map((h) => ({ num: h.num, par: h.par, nine: h.nine || undefined })) }).label };
};

/** One thing that can be compared: what this round had, out of how many chances. min: chances needed in this round;
 *  prior: in the earlier ones together; least: the smallest difference worth a line. */
type Facet = { key: string; good: 1 | -1; val: (r: RM) => number; of: (r: RM) => number; min: number; prior: number; least: number };
const FACETS: Facet[] = [
  { key: "putts", good: -1, val: (r) => r.putts, of: (r) => r.puttsN, min: 9, prior: 45, least: 1.5 },
  { key: "greens", good: 1, val: (r) => r.girC, of: (r) => r.girElig, min: 9, prior: 45, least: 1.5 },
  { key: "fairways", good: 1, val: (r) => r.fw.hit, of: (r) => r.fw.opps, min: 5, prior: 25, least: 1.5 },
  { key: "saves", good: 1, val: (r) => r.scrMade, of: (r) => r.scrTries, min: 4, prior: 15, least: 1.5 },
  { key: "big", good: -1, val: (r) => r.dist.dbl, of: (r) => r.hp, min: 9, prior: 45, least: 1.5 },
  ...[3, 4, 5].map((p): Facet => ({ key: `par${p}`, good: -1, val: (r) => r.byPar[p].d, of: (r) => r.byPar[p].n, min: 2, prior: 10, least: 1 })),
];
type Read = { f: Facet; val: number; of: number; usual: number; diff: number; weight: number };
/** This round against the recent ones: `usual` is what the golfer's own rate gives over the same number of chances. */
function read(f: Facet, me: RM, recent: RM[]): Read | null {
  const had = recent.filter((r) => f.of(r) > 0), of = f.of(me);
  if (had.length < MIN_ROUNDS || of < f.min || sum(had, f.of) < f.prior) return null;
  const rate = sum(had, f.val) / sum(had, f.of), usual = rate * of, val = f.val(me), diff = (val - usual) * f.good;
  const spread = Math.sqrt(sum(had, (r) => (f.val(r) / f.of(r) * of - usual) ** 2) / had.length);
  return { f, val, of, usual, diff, weight: diff / Math.max(spread, 0.75) };
}
function say(r: Read): Insight {
  const n = Math.abs(r.val - r.usual), more = r.val > r.usual, u = num(r.usual), k = r.f.key, by = num(n);
  if (k === "putts") return { key: k, title: `${by} ${more ? "more" : "fewer"} putts than usual`, detail: `${r.val} on ${plural(r.of, "hole")}, usually ${u}` };
  if (k === "greens") return { key: k, title: `${by} ${more ? "more" : "fewer"} greens than usual`, detail: `${r.val} of ${r.of}, usually ${u}` };
  if (k === "fairways") return { key: k, title: `${by} ${more ? "more" : "fewer"} fairways than usual`, detail: `${r.val} of ${r.of}, usually ${u}` };
  if (k === "saves") return { key: k, title: `Par saved ${more ? "more" : "less"} often than usual`, detail: `${r.val} of ${plural(r.of, "missed green")}, usually ${u}` };
  if (k === "big") return { key: k, title: `${by} ${more ? "more" : "fewer"} holes at double bogey or worse than usual`, detail: `${r.val}, usually ${u}` };
  const p = k.slice(3); return { key: k, title: `Par ${p}s: ${by} ${more ? "over" : "better than"} your usual`, detail: `${toParText(r.val)} on ${r.of}, usually ${toParText(Number(num(r.usual)), Number.isInteger(Number(num(r.usual))) ? 0 : 1)}` };
}

export function buildRoundReport(raw: RoundRecord, all: RoundRecord[], canon: Record<string, string> = {}, nines: Record<string, number> = {}): RoundReport | null {
  const sim = isSimulator(raw), r: any = sim ? openSim(raw) : raw, id = `${r.code}:${r.me}`;
  if (isSimOpen(raw) || isSimTotalOnly(raw) || !isIndividualEligible(r) || !hasUsablePar(r)) return null;
  const others = all.filter((x) => `${x.code}:${x.me}` !== id), at = playedAtOf(r) || 0, before = (t: number) => t < at || !at;
  const sims = sim ? simEntries(others).filter((e) => before(e.date)) : [], fair = !sim || !r.sim.mulligans;
  const own = sim && fair ? simMetrics(simEntries([raw]), false)[0] : roundMetrics(r);
  if (!own) return null;
  const onCard = holesFor<any>(r, String(r.me)).length, finished = isFinalized(r), waiting = !finished || isProvisional(r);
  if (!finished && own.hp < onCard) return null;                       // still being played
  const match = sourceOf(r) === "cup", scored = !match && !waiting && fair;  // may its score be compared and set a record

  const recs = sim ? [] : eligibleForIndividualStats(others).filter((x) => before(playedAtOf(x) || 0));
  const past0 = sim ? simMetrics(sims, false) : recs.map(roundMetrics).filter((x): x is RM => !!x);
  const [me, ...past] = canonicalizeCourses([own, ...past0], canon);
  const newest = [...past].sort((a, b) => b.date - a.date);
  const strokePlay = new Set(sim ? past.map((x) => x.id) : recs.filter((x) => !isHandicapExcluded(x)).map((x) => `${x.code}:${x.me}`));
  const same = newest.filter((x) => strokePlay.has(x.id) && x.kind === me.kind), full = me.kind !== "partial";

  const last = same.slice(0, RECENT), avg = last.length ? sum(last, (x) => x.toPar) / last.length : 0;
  const recent = scored && full ? last : []; // what "usual" may be worked out from
  const mine = me.courseKnown ? cardOf(r, me.courseKey, nines) : { sig: "", label: "" }, raws = new Map((sim ? sims.map((e) => e.round) : recs).map((x: any) => [`${x.code}:${x.me}`, x]));
  const here = mine.sig ? same.filter((x) => x.courseKnown && x.courseKey === me.courseKey && cardOf(raws.get(x.id), x.courseKey, nines).sig === mine.sig) : [];

  // ---- records: the same bests My Stats shows, as they stood before this round -----------------------------------
  const records: Insight[] = [], score = (label: string, was: number) => { if (me.gross <= was) records.push({ key: "low", title: me.gross < was ? `Your lowest ${label}` : `Matches your lowest ${label}`, detail: me.gross < was ? `${me.gross}, was ${was}` : String(was) }); };
  if (scored && full && same.length >= MIN_FOR_RECORD) {
    const len = me.kind === "full18" ? 18 : 9;
    if (sim) { const b = simBests(sims), g = len === 18 ? b.h18.low : b.h9.low; if (g) score(`simulator ${len}`, g.gross); }
    else {
      const b = personalBests(recs), g = len === 18 ? b.bestGross18 : b.bestGross9; if (g) score(String(len), g.gross);
      const birdies = me.dist.birdie + me.dist.eagle, most = b.mostBirdies ? b.mostBirdies.birdies + b.mostBirdies.eagles : 0;
      if (me.dist.eagle && !b.firstEagle) records.push({ key: "eagle", title: "Your first eagle", detail: plural(me.dist.eagle, "eagle") });
      if (birdies > most && birdies > 1) records.push({ key: "birdies", title: "Your most birdies in a round", detail: `${birdies}, was ${most}` });
    }
    const putted = same.filter((x) => x.puttsN === x.hp && x.puttsN > 0), low = Math.min(...putted.map((x) => x.putts));
    if (me.puttsN === me.hp && putted.length >= MIN_FOR_RECORD && me.putts < low) records.push({ key: "fewest", title: `Your fewest putts over ${len} holes`, detail: `${me.putts}, was ${low}` });
  }

  // ---- what stands out ---------------------------------------------------------------------------------------------
  const reads = FACETS.map((f) => read(f, me, recent)).filter((x): x is Read => !!x), of = (k: string) => reads.find((x) => x.f.key === k) || null;
  // Fewer greens leave shorter first putts, and more greens longer ones: putting is then not what changed.
  const g = of("greens"), told = reads.filter((x) => Math.abs(x.val - x.usual) >= x.f.least && Math.abs(x.weight) >= 1 && !(x.f.key === "putts" && g && (x.diff > 0 ? g.diff <= -2 : g.diff >= 2)));
  const better = told.filter((x) => x.diff > 0 && !(x.f.key === "putts" && records.some((y) => y.key === "fewest"))).sort((a, b) => b.weight - a.weight).slice(0, 3).map(say);
  const work: (Insight & { w: number })[] = told.filter((x) => x.diff < 0).map((x) => ({ ...say(x), w: x.f.key.startsWith("par") || x.f.key === "big" || x.f.key === "putts" ? -x.diff : -x.diff / 2 }));
  const add = (i: Insight, w: number, covers: string[] = []) => { for (const k of [i.key, ...covers]) { const j = work.findIndex((x) => x.key === k); if (j >= 0) work.splice(j, 1); } work.push({ ...i, w }); };
  const card = holesFor<any>(r, String(r.me)), sc = (r.scores || {})[String(r.me)] || {};
  const big = card.filter((h: any) => sc[h.num] != null && sc[h.num] - h.par >= 2), lost = sum(big, (h: any) => sc[h.num] - h.par - 1);
  const onePar = big.length >= 3 && big.every((h: any) => h.par === big[0].par) ? Number(big[0].par) : 0; // all of them on one par: those strokes are said once
  if (big.length >= 2) add({ key: "big", title: `${big.length} holes at double bogey or worse`, detail: `Holes ${big.map((h: any) => h.num).join(", ")}${onePar ? `, all par ${onePar}s` : ""}. A bogey on each saves ${plural(lost, "shot")}` }, lost, onePar ? [`par${onePar}`] : []);
  if (me.putt3 >= 2) add({ key: "putts", title: `${me.putt3} holes with three putts or more`, detail: `Two putts on each saves at least ${plural(me.putt3, "shot")}` }, me.putt3);
  // The highest average and the most strokes in all are two different things: ten par 4s at a half over cost more than four
  // par 3s at one over. "Cost you the most" is only said of the par that did.
  const per = me.toPar / me.hp, pars = [3, 4, 5].map((p) => ({ p, ...me.byPar[p] })), worst = pars.filter((b) => b.n >= 3 && b.d >= 3 && b.d / b.n >= per + 0.5).sort((a, b) => b.d / b.n - a.d / a.n)[0];
  if (worst && worst.p !== onePar) { const most = [...pars].sort((a, b) => b.d - a.d)[0], each = `${toParText(worst.d / worst.n, 1)} a hole`;
    add(most.d > worst.d ? { key: `par${worst.p}`, title: `Par ${worst.p}s were your toughest`, detail: `${each}, ${toParText(worst.d)} on ${worst.n}. Par ${most.p}s cost more in all: ${toParText(most.d)} on ${most.n}` }
      : { key: `par${worst.p}`, title: `Par ${worst.p}s cost you the most`, detail: `${toParText(worst.d)} on ${worst.n}, ${each}` }, (worst.d / worst.n - per) * worst.n); }
  const fs = fairwaySummary(me.fw), side = Math.max(me.fw.left, me.fw.right);
  const off = work.find((x) => x.key === "fairways"), way = me.fw.left > me.fw.right ? "left" : "right";
  if (fs.sideKnown >= MISS_SIDE_MIN && side / fs.sideKnown >= 0.75) if (off) off.detail += `. ${side} of ${fs.sideKnown} misses went ${way}`; else add({ key: "side", title: `Missing ${way} off the tee`, detail: `${side} of ${fs.sideKnown} misses with a direction` }, Math.max(1, (2 * side - fs.sideKnown) / 4)); // twelve of thirteen says more than five of six

  const cmp = (k: string, n: number, d: number): Compared | null => { if (!d) return null; const x = of(k); return { n, d, pct: pct(n, d), usual: x ? pct(x.usual, x.of) : null }; };
  const fw = cmp("fairways", me.fw.hit, me.fw.opps), tees = me.fw.opps + me.fw.unrecorded + me.fw.invalid, up = of("putts");
  const auto = sim && r.sim.putting === "auto", missing: string[] = [];
  if (!me.puttsN && !auto) missing.push("Putts"); else if (!auto && me.puttsN < me.hp) missing.push(`Putts on ${plural(me.hp - me.puttsN, "hole")}`);
  if (tees && !me.fw.opps) missing.push("Fairways"); else if (me.fw.unrecorded + me.fw.invalid > 0) missing.push(`Fairways on ${plural(me.fw.unrecorded + me.fw.invalid, "hole")}`);
  if (me.kind === "partial" && me.hp < onCard) missing.push(`Scores on ${plural(onCard - me.hp, "hole")}`);
  // Net is the round's own net (its handicap mode and the strokes it gave), and only when a handicap was really set.
  const p = (r.players || []).find((x: any) => x.id === r.me), st = !sim && !match && r.handicapMode !== "gross" && p && p.hcp != null && !hcpUnset(p) ? computeStandings(r, "net").find((x) => x.id === r.me) : null;
  return {
    place: sim ? "simulator" : "outdoor", kind: me.kind, match, waiting, holes: me.hp, onCard, gross: me.gross, toPar: me.toPar,
    net: st && st.thru === me.hp && Number.isFinite(st.net) ? { score: st.net, toPar: st.toParNet } : null,
    basis: recent.length >= MIN_ROUNDS ? { n: recent.length, kind: me.kind } : null,
    recent: recent.length >= MIN_ROUNDS ? { n: last.length, avg, diff: me.toPar - avg } : null,
    course: scored && full && here.length ? { n: here.length + 1, best: Math.min(me.toPar, ...here.map((x) => x.toPar)), avg: here.length + 1 >= MIN_FOR_RECORD ? (sum(here, (x) => x.toPar) + me.toPar) / (here.length + 1) : null, layout: mine.label, place: 1 + here.filter((x) => x.toPar < me.toPar).length } : null,
    records, better, work: work.sort((a, b) => b.w - a.w).slice(0, 3).map(({ w: _w, ...i }) => i),
    fairways: fw ? { ...fw, summary: fs } : null, greens: cmp("greens", me.girC, me.girElig), scrambling: cmp("saves", me.scrMade, me.scrTries),
    putts: me.puttsN ? { total: me.putts, holes: me.puttsN, three: me.putt3, usual: up ? up.usual : null } : null,
    byPar: [3, 4, 5].filter((q) => me.byPar[q].n).map((q) => { const x = of(`par${q}`); return { par: q, n: me.byPar[q].n, avg: me.byPar[q].d / me.byPar[q].n, usual: x ? x.usual / x.of : null }; }),
    dist: me.dist, missing,
  };
}
