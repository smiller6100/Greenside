/// <reference types="@cloudflare/workers-types" />
// WS-T5 — tournament administration for T3 (manual pairing) and T4 (match play knockout, team formats), BESIDE the
// T0-T3 engine. Called from worker/tourPairings.ts adminT3 / viewT3, so it runs inside the same GolfRound write
// lock as every other organizer action (serialization with scoring unchanged) and its audit rows are written in the
// same commit as the record (TourEngine.save). The rules are pure and shared with the screens:
// src/lib/tourMatch.ts (bracket) and src/lib/tourTeams.ts (team boards).
//
//   swap / lockGroup / move   manual pairing: exchange two golfers, lock a group against redraws and moves
//   seedBracket               match play: seeds -> first-round matches (byes to the top seeds), rounds = bracket size
//   decideMatch / clearDecision  concessions, extra-hole results, committee rulings (audited, reasoned)
//   completeRound / finalize  a bracket round closes when every match is decided (a match won 5&4 has no card
//                             to finish); losers are out; the next round's pairings come from the bracket
import { cleanConfig, playingHandicap, isPreStart, isOfficial, type TourCourse } from "../src/lib/tournament.ts";
import { planStarts } from "../src/lib/tourFormats.ts";
import { HCP_CALC, calcOf, isUnrounded, wireCalc, eventCalc } from "../src/lib/whs.ts";
import { pairKey } from "../src/lib/teamBall.ts"; // WHS8 // TOUR7 — versioned handicap calculation
import { computeBracket, openMatches, losersOf, matchGroups, matchOf, progressOf, seedOrder, MAX_BRACKET, type BracketState, type MatchDecision, type MatchCtx } from "../src/lib/tourMatch.ts";
import type { Tour, TourEngine, TourEntry } from "./tournament.ts";
import { adminShare, viewShare } from "./tourShare.ts";
import { adminT6, sidesOf, sidePids, sideOfPid, sideName, teamRoundGroupsT6, teamViewT6 } from "./tourT6.ts"; // T6 — four-ball pairs, golfer concessions, teams over rounds

const H = { "cache-control": "no-store" } as const;
const J = (d: any, status = 200) => Response.json(d, { status, headers: H });
const cleanReason = (v: any) => String(v || "").trim().slice(0, 200);
const isEligible = (e: TourEntry) => !e.wait && e.status === "active" && !(e.cut && e.cut.made === false);
const T = (t: Tour) => t as Tour & { locks?: string[]; seats?: Record<string, number>; bracket?: { seeds: string[]; mode: string; seed?: number; at: number; by: string } | null; decisions?: Record<string, MatchDecision>; bracketOfficial?: any };
export const roundCourse = (t: Tour, n: number): TourCourse | null => { const r = t.rounds[n - 1]; return r?.course || (n === 1 ? (t.frozen?.course || t.cfg.course) : null); };

// ---------------------------------------------------------------- shared helpers
async function groupOfR1(eng: TourEngine): Promise<Record<string, string | null>> {
  const st: any = await eng.storage.get("state");
  const out: Record<string, string | null> = {};
  for (const p of st?.players || []) out[p.id] = p.group != null ? String(p.group) : null;
  return out;
}
// TOUR7 — under the current calculation (src/lib/whs.ts) match play differences UNROUNDED Course Handicaps (`chu`,
// stored when the handicaps were locked); an event locked under the legacy calculation keeps its rounded values.
export function courseHcpOf(t: Tour, n: number, pid: string): number {
  const cur = !t.frozen || isUnrounded(calcOf(t.frozen.calc)); // WHS8: version family
  const pick = (h: { courseHcp: number; chu?: number }) => (cur && typeof h.chu === "number" ? h.chu : h.courseHcp);
  const r = t.rounds[n - 1];
  if (n > 1 && r?.hcp?.[pid]) return pick(r.hcp[pid] as any);
  const fr = t.frozen?.players[pid]; if (fr) return pick(fr);
  const e = t.entries[pid]; if (!e) return 0;
  return pick(playingHandicap(e.hcpIndex, t.cfg.course, 100, t.cfg.maxHcp));
}
// The bracket from the stored seeds + decisions and each started round's cards.
export function bracketOf(t: Tour, scores: Record<number, Record<string, Record<string, number>>>): BracketState | null {
  const x = T(t); if (!t.cfg.match || !x.bracket?.seeds?.length) return null;
  const ctx = (round: number): MatchCtx | null => {
    const r = t.rounds[round - 1]; if (!r || r.status === "scheduled") return null;
    const course = roundCourse(t, round);
    const sides = sidesOf(t); // T6 — four-ball: pair id -> golfers (null for singles)
    const ch: Record<string, number> = {}; for (const s of x.bracket!.seeds) for (const pid of sidePids(t, s)) ch[pid] = courseHcpOf(t, round, pid);
    return { course: course ? { holeNums: r.count ? course.holeNums.slice(0, r.count) : course.holeNums, pars: course.pars, si: course.si } : null, scores: scores[round] || {}, courseHcp: ch, ...(sides ? { sides } : {}), calc: eventCalc(t.frozen as any), fsRes: (x as any).fsRes?.[String(round)] || null }; // TOUR7 (WHS8: foursomes resolutions)
  };
  return computeBracket({ seeds: x.bracket.seeds, decisions: x.decisions || {}, rule: t.cfg.match, ctx });
}
// Hook for tournament.ts startRound: the next bracket round's pairings (one group per match), or null.
export function matchRoundGroups(t: Tour, n: number, scores: Record<number, any>): Record<string, string> | null {
  const b = bracketOf(t, scores); if (!b) return teamRoundGroupsT6(t, n, scores); // T6 — team events keep teams together
  const g = expandGroups(t, matchGroups(b, n));
  return Object.keys(g).length ? g : null;
}
// T6 — bracket groups are keyed by side; a four-ball side puts both golfers in the match's group.
function expandGroups(t: Tour, g: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [side, grp] of Object.entries(g)) for (const pid of sidePids(t, side)) out[pid] = grp;
  return out;
}
// Write a round-1 pairing (pid -> group) with tee times / starting holes under the start plan.
async function writeR1Groups(eng: TourEngine, t: Tour, assign: Record<string, string>) {
  const n = Object.values(assign).reduce((m, g) => Math.max(m, Number(g)), 0);
  const starts = planStarts({ groups: n, plan: t.cfg.start, holeNums: t.cfg.course?.holeNums || [], pars: t.cfg.course?.pars, first: t.cfg.startsAt, interval: t.cfg.teeInterval });
  t.teeTimes = {}; for (let g = 1; g <= n; g++) t.teeTimes[String(g)] = starts[String(g)].teeTime;
  (t.rounds[0] as any).starts = Object.fromEntries(Object.entries(starts).map(([g, s]) => [g, s.label]));
  await eng.gr.mutateState((state: any) => {
    for (const p of state.players || []) { if (assign[p.id]) p.group = assign[p.id]; else delete p.group; }
    state.groupStarts = { ...(t.rounds[0] as any).starts };
  });
  return n;
}
// Lock-aware renumbering for a draw: locked groups keep their golfers and numbers; the drawn groups take the free
// numbers in order. Used by tourPairings.drawT3.
export function applyLocks(t: Tour, drawn: Record<string, string>, current: Record<string, string | null>): Record<string, string> {
  const locks = new Set(T(t).locks || []);
  if (!locks.size) return drawn;
  const out: Record<string, string> = {};
  for (const [pid, g] of Object.entries(current)) if (g && locks.has(g) && t.entries[pid] && !t.entries[pid].wait && t.entries[pid].status === "active") out[pid] = g;
  // re-draw the rest without the locked golfers, keeping the drawn order and group sizes
  const order = Object.keys(drawn).filter((p) => !(p in out)).sort((a, b) => Number(drawn[a]) - Number(drawn[b]));
  const size = Math.max(1, t.cfg.groupSize);
  const n = Math.ceil(order.length / size);
  const base = n ? Math.floor(order.length / n) : 0, extra = n ? order.length % n : 0;
  let k = 0, next = 0;
  for (let g = 0; g < n; g++) {
    do next++; while (locks.has(String(next)));
    const cnt = base + (g < extra ? 1 : 0);
    for (let j = 0; j < cnt; j++) out[order[k++]] = String(next);
  }
  return out;
}
export function seatDraw(t: Tour, assign: Record<string, string>) {
  const x = T(t); const seats: Record<string, number> = {}; let i = 0;
  for (const pid of Object.keys(assign).sort((a, b) => Number(assign[a]) - Number(assign[b]))) seats[pid] = ++i;
  x.seats = { ...(x.seats || {}), ...seats };
}

// ---------------------------------------------------------------- organizer actions
export async function adminT4(gr: any, eng: TourEngine, t: Tour, b: any, action: string, finish: (t: Tour, extra?: any) => Promise<Response>): Promise<Response | null> {
  const x = T(t);
  const actor = String(b.actorId);
  const reason = cleanReason(b.reason);
  const official = isOfficial(t.status);
  const r = t.rounds[t.cur - 1];
  const sh = await adminShare(gr, eng, t, b, action, finish); if (sh) return sh;
  const t6 = await adminT6(gr, eng, t, b, action, finish); if (t6) return t6; // T6

  // ---- T3 manual pairing
  if (action === "lockGroup") {
    if (official || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
    const g = String(b.group || ""); if (!/^\d{1,3}$/.test(g)) return J({ ok: false, error: "bad-group" }, 400);
    const on = b.on !== false;
    const set = new Set(x.locks || []); if (on) set.add(g); else set.delete(g);
    x.locks = [...set].sort((a, c) => Number(a) - Number(c));
    eng.audit(actor, on ? "group-locked" : "group-unlocked", { group: g, round: r.n });
    return finish(t);
  }
  if (action === "move" || action === "swap") {
    const e = t.entries[String(b.pid || "")];
    const locks = new Set(x.locks || []);
    if (action === "move") {
      // pre-check only (the T0 move handler does the move): locked groups and the seat (end of the new group)
      if (!e) return null;
      const gm = r.n > 1 ? { ...(r.groups || {}) } : await groupOfR1(eng);
      const from = gm[e.pid] || null, to = String(b.group || "");
      if ((from && locks.has(from)) || locks.has(to)) return J({ ok: false, error: "group-locked", group: from && locks.has(from) ? from : to }, 409);
      if (t.cfg.match && x.bracket && isPreStart(t.status)) return J({ ok: false, error: "use-bracket" }, 409);
      x.seats = { ...(x.seats || {}), [e.pid]: Date.now() };
      return null;
    }
    const o = t.entries[String(b.with || "")];
    if (!e || !o || e.pid === o.pid || e.wait || o.wait) return J({ ok: false, error: "no-entry" }, 404);
    if (official || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
    if (t.cfg.match && x.bracket && isPreStart(t.status)) return J({ ok: false, error: "use-bracket" }, 409);
    if (r.n > 1 && !(r.groups && e.pid in r.groups && o.pid in r.groups)) return J({ ok: false, error: "no-entry" }, 404);
    const gm = r.n > 1 ? { ...(r.groups || {}) } : await groupOfR1(eng);
    const ga = gm[e.pid] || null, gb = gm[o.pid] || null;
    if (!ga || !gb) return J({ ok: false, error: "not-grouped" }, 409);
    if (ga === gb) return J({ ok: false, error: "same-group" }, 409);
    if (locks.has(ga) || locks.has(gb)) return J({ ok: false, error: "group-locked", group: locks.has(ga) ? ga : gb }, 409);
    if (!isPreStart(t.status)) {
      const sc = await eng.roundScores(t, r);
      if (sc == null) return J({ ok: false, error: "round-unreachable", round: r.n }, 503);
      if (Object.keys(sc[e.pid] || {}).length || Object.keys(sc[o.pid] || {}).length) return J({ ok: false, error: "has-scores" }, 409);
    }
    if (r.n > 1) { r.groups![e.pid] = gb; r.groups![o.pid] = ga; }
    else await eng.gr.mutateState((s: any) => { for (const p of s.players || []) { if (p.id === e.pid) p.group = gb; else if (p.id === o.pid) p.group = ga; } });
    const seats = { ...(x.seats || {}) }; const sa = seats[e.pid] ?? 0, sb = seats[o.pid] ?? 0; seats[e.pid] = sb; seats[o.pid] = sa; x.seats = seats;
    eng.audit(actor, "swapped", { a: e.name, b: o.name, pidA: e.pid, pidB: o.pid, groupA: ga, groupB: gb, round: r.n });
    return finish(t);
  }

  // ---- format rules may only change before the start
  if (action === "config") {
    const patch = b.patch && typeof b.patch === "object" ? b.patch : {};
    if (("match" in patch || "team" in patch) && !isPreStart(t.status)) return J({ ok: false, error: "rules-frozen" }, 409);
    if ("match" in patch && JSON.stringify(patch.match ?? null) !== JSON.stringify(t.cfg.match)) { x.bracket = null; x.decisions = {}; }
    if (t.cfg.match && "rounds" in patch && x.bracket) return J({ ok: false, error: "rounds-from-bracket" }, 409);
    return null;
  }

  if (!t.cfg.match) return null;
  // =============================================================== match play knockout
  if (action === "drawGroups") return J({ ok: false, error: "use-bracket" }, 409);
  if (action === "seedBracket") {
    if (!isPreStart(t.status)) return J({ ok: false, error: "already-started" }, 409);
    const golfers = Object.values(t.entries).filter((e) => !e.wait && e.status === "active");
    // T6 — four-ball: the bracket's sides are the pairs (formed first with "pairTeams"); each pair seeds on the sum of its indexes
    const sides = sidesOf(t);
    if (sides && (!Object.keys(sides).length || JSON.stringify(Object.values(sides).flat().sort()) !== JSON.stringify(golfers.map((e) => e.pid).sort()))) return J({ ok: false, error: "pairs-required" }, 409);
    const field = sides ? Object.entries(sides).map(([id, ps]) => ({ pid: id, createdAt: Math.min(...ps.map((p) => t.entries[p]?.createdAt || 0)), hcpIndex: ps.reduce<number>((a, p) => a + (t.entries[p]?.hcpIndex ?? 36), 0) })) : golfers.map((e) => ({ pid: e.pid, createdAt: e.createdAt, hcpIndex: e.hcpIndex }));
    if (field.length < 2) return J({ ok: false, error: "bracket-too-small" }, 409);
    if (field.length > MAX_BRACKET) return J({ ok: false, error: "bracket-too-large", max: MAX_BRACKET }, 409);
    const mode = (["handicap", "entry", "random", "manual"].includes(b.mode) ? b.mode : t.cfg.match.seeding) as any;
    const seed = Number.isInteger(Number(b.seed)) && Number(b.seed) > 0 ? Number(b.seed) : Math.floor(Math.random() * 2 ** 31) + 1;
    const manual: string[] = Array.isArray(b.seeds) ? b.seeds.map(String).slice(0, MAX_BRACKET) : [];
    const seeds = seedOrder(field, mode, seed, manual);
    x.bracket = { seeds, mode, ...(mode === "random" ? { seed } : {}), at: Date.now(), by: actor };
    x.decisions = {};
    const rounds = Math.ceil(Math.log2(Math.max(2, seeds.length)));
    t.cfg = cleanConfig({ rounds, groupSize: 2, cut: null }, t.cfg);
    const br = bracketOf(t, {})!;
    const n = await writeR1Groups(eng, t, expandGroups(t, matchGroups(br, 1)));
    x.locks = [];
    eng.audit(actor, "bracket-seeded", { field: seeds.length, ...(sides ? { pairs: true } : {}), mode, rounds, byes: br.matches[0].filter((m) => m.bye).length, groups: n, ...(mode === "random" ? { seed } : {}) });
    return finish(t, { rounds, seeds: seeds.length });
  }
  if (action === "start") {
    const field = Object.values(t.entries).filter((e) => !e.wait && e.status === "active").map((e) => e.pid).sort();
    if (!x.bracket) return J({ ok: false, error: "bracket-required" }, 409);
    if (JSON.stringify(x.bracket.seeds.flatMap((s) => sidePids(t, s)).sort()) !== JSON.stringify(field)) return J({ ok: false, error: "bracket-stale" }, 409);
    return null;
  }
  if (action === "addPlayer" || action === "promote" || action === "substitute") {
    if (!isPreStart(t.status)) return J({ ok: false, error: "bracket-started" }, 409);
    return null; // the field changed: the organizer re-seeds (start refuses a stale bracket)
  }
  if (action === "decideMatch" || action === "clearDecision") {
    if (official || t.status === "cancelled" || isPreStart(t.status)) return J({ ok: false, error: `tournament-${t.status}` }, 409);
    const id = String(b.matchId || ""); const m = id.match(/^(\d)-(\d{1,2})$/); if (!m) return J({ ok: false, error: "bad-match" }, 400);
    const round = Number(m[1]);
    if (round !== t.cur || !(r.status === "live" || r.status === "suspended")) return J({ ok: false, error: "round-closed" }, 409);
    const scores = await eng.allScores(t);
    const br = bracketOf(t, scores)!;
    const cell = (br.matches[round - 1] || []).find((c) => c.id === id);
    if (!cell || cell.bye || !cell.a || !cell.b) return J({ ok: false, error: "bad-match" }, 400);
    const names = (p: string) => sideName(t, p);
    if (action === "clearDecision") {
      if (!x.decisions?.[id]) return J({ ok: false, error: "no-decision" }, 409);
      if (!reason) return J({ ok: false, error: "reason-required" }, 400);
      const prev = x.decisions[id]; const d = { ...(x.decisions || {}) }; delete d[id]; x.decisions = d;
      eng.audit(actor, "match-decision-cleared", { match: id, how: prev.how, winner: names(prev.winner), reason });
      return finish(t);
    }
    const how = b.how === "extra-holes" || b.how === "committee" ? b.how : b.how === "concession" ? "concession" : null;
    if (!how) return J({ ok: false, error: "bad-decision" }, 400);
    let winner = sideOfPid(t, String(b.winner || "")), conceded: string | null = null, holes: number | null = null;
    if (how === "concession") { conceded = sideOfPid(t, String(b.pid || "")); if (conceded !== cell.a && conceded !== cell.b) return J({ ok: false, error: "bad-player" }, 400); winner = conceded === cell.a ? cell.b : cell.a; }
    if (winner !== cell.a && winner !== cell.b) return J({ ok: false, error: "bad-player" }, 400);
    if (cell.winner && !cell.decision && how !== "committee") return J({ ok: false, error: "already-decided", label: cell.label }, 409);
    if (how === "extra-holes") {
      if (cell.needs !== "decision") return J({ ok: false, error: "not-halved" }, 409);
      holes = Number(b.holes); const total = (roundCourse(t, round)?.holeNums.length || 18);
      if (!Number.isInteger(holes) || holes <= total || holes > total + 18) return J({ ok: false, error: "bad-holes", min: total + 1 }, 400);
    }
    if (how === "committee" && !reason) return J({ ok: false, error: "reason-required" }, 400);
    x.decisions = { ...(x.decisions || {}), [id]: { how, winner, conceded, holes, reason: reason || null, at: Date.now(), by: actor } };
    eng.audit(actor, "match-decided", { match: id, how, winner: names(winner), loser: names(winner === cell.a ? cell.b : cell.a), ...(holes ? { holes } : {}), ...(conceded ? { conceded: names(conceded) } : {}), ...(reason ? { reason } : {}) });
    return finish(t, { label: how });
  }
  const last = t.cur >= t.rounds.length;
  if ((action === "completeRound" && !last) || (action === "finalize" && last && !b.shorten)) {
    if (!(r.status === "live" || r.status === "suspended")) return null; // let the T0-T2 handler answer
    if (!(t.status === "in_progress" || t.status === "resumed" || t.status === "suspended")) return J({ ok: false, error: `tournament-${t.status}` }, 409);
    const scores = await eng.allScores(t); // strict: an unreadable round -> 503, nothing changes
    const br = bracketOf(t, scores)!;
    // WHS8 — a foursomes side's ball is ONE score: while partners' cards disagree on a hole of an undecided match the
    // round cannot close and the event cannot become official (fail closed; the committee resolves or the pair
    // corrects a card). A match settled by a recorded decision (concession, ruling) no longer depends on its cards.
    const fsOpen = (br.matches[r.n - 1] || []).filter((m) => m.conflicts?.length && !m.decision);
    if (fsOpen.length) return J({ ok: false, error: "teamball-conflicts", round: r.n, matches: fsOpen.map((m) => ({ id: m.id, a: sideName(t, m.a!), b: sideName(t, m.b!), holes: [...new Set(m.conflicts!.map((k) => k.hole))] })) }, 409);
    const open = openMatches(br, r.n);
    if (open.length) return J({ ok: false, error: "matches-undecided", round: r.n, matches: open.map((m) => ({ id: m.id, a: t.entries[m.a!]?.name, b: t.entries[m.b!]?.name, label: m.label || "Not started", needs: m.needs })) }, 409);
    // Close through the shared, integrity-hardened settle (closing projection, rollback on a lost ack). A match
    // decided early leaves its holes unplayed: that is not a missing card in match play, so the "No card" the
    // stroke-play settle records is reverted for golfers whose match is decided.
    const before = Object.fromEntries(Object.values(t.entries).map((e) => [e.pid, { status: e.status, reason: e.reason }]));
    const s = await eng.settleCurrent(t, actor, true, "complete");
    if (!s.ok) return s.res;
    for (const e of Object.values(t.entries)) if (e.status === "nc" && before[e.pid] && before[e.pid].status !== "nc") { e.status = before[e.pid].status; e.reason = before[e.pid].reason; }
    eng.pending.splice(0, eng.pending.length, ...eng.pending.filter((a) => a.action !== "no-card"));
    if (t.status === "suspended") { t.status = "in_progress"; t.suspended = null; }
    const losers = losersOf(br, r.n);
    for (const side of losers) for (const pid of sidePids(t, side)) { const e = t.entries[pid]; if (e) e.cut = { after: r.n, made: false }; }
    const winners = (br.matches[r.n - 1] || []).filter((m) => m.winner).map((m) => sideName(t, m.winner!));
    if (action === "completeRound") {
      eng.audit(actor, "match-round-complete", { round: r.n, name: br.names[r.n - 1], through: winners, out: losers.map((p) => sideName(t, p)) });
      return finish(t, { round: r.n });
    }
    t.status = "finalized"; t.suspended = null;
    await eng.officialize(t, actor, "finalized");
    x.bracketOfficial = { at: Date.now(), champion: br.champion, runnerUp: losers[0] || null };
    eng.audit(actor, "finalized", { version: t.official!.version, champion: br.champion ? sideName(t, br.champion) : null, format: "match" });
    return finish(t, { version: t.official!.version });
  }
  if (action === "finalize" && b.shorten) return J({ ok: false, error: "not-for-match-play" }, 409);
  if (action === "shortenRound" || action === "cancelRound") return J({ ok: false, error: "not-for-match-play" }, 409);
  return null;
}

// WHS8 — the pair's own foursomes resolutions for the live match line: only their side, value + bound card values
// (no actor, time or reason; worker/publicSchemas.ts EVENT_PUBLIC match.me.live.fsRes).
function ownFsRes(round: any, mine: string[]): Record<string, Record<string, { v: number; cards: Record<string, number | null> }>> {
  const k = pairKey(mine); const r = round?.[k]; if (!r) return {};
  return { [k]: Object.fromEntries(Object.entries<any>(r).map(([h, x]) => [h, { v: x.v, cards: x.cards }])) };
}

// ---------------------------------------------------------------- view additions
export function viewT4(t: Tour, view: any, o: { state: any; scores: Record<number, any>; groupOf: Record<string, string | null>; staff: boolean }) {
  const x = T(t);
  const name = (p: string | null | undefined) => (p ? t.entries[p]?.name || "" : "");
  view.locks = x.locks || [];
  // groups list golfers in seat order (draw order, swaps exchange seats, a move goes to the end): this is the order
  // teams are formed in, so the board and the team boards agree
  const seats = x.seats || {};
  for (const g of view.groups || []) g.players.sort((a: any, b: any) => (seats[a.pid] ?? 1e15) - (seats[b.pid] ?? 1e15));
  // ---- match play
  if (t.cfg.match) {
    const br = bracketOf(t, o.scores);
    const names: Record<string, string> = {};
    for (const p of x.bracket?.seeds || []) names[p] = sideName(t, p);
    view.match = { rule: t.cfg.match, seeded: !!br, mode: x.bracket?.mode || null, seeds: x.bracket?.seeds || [], names,
      stale: !!x.bracket && isPreStart(t.status) && JSON.stringify(x.bracket.seeds.flatMap((sd) => sidePids(t, sd)).sort()) !== JSON.stringify(Object.values(t.entries).filter((e) => !e.wait && e.status === "active").map((e) => e.pid).sort()),
      bracket: br ? { rounds: br.rounds, names: br.names, champion: br.champion, matches: br.matches.map((rs) => rs.map((c) => ({ id: c.id, round: c.round, slot: c.slot, a: c.a, b: c.b, winner: c.winner, bye: c.bye, label: c.label, needs: c.needs, holesPlayed: c.holesPlayed, decision: c.decision ? { how: c.decision.how, holes: c.decision.holes ?? null, reason: c.decision.reason ?? null, conceded: c.decision.conceded ?? null, byGolfer: !!c.decision.self } : null,
        leader: c.status && c.status.leader ? (c.status.leader === "A" ? c.a : c.b) : null, phase: c.status?.phase || null,
        ...(o.staff && c.conflicts?.length ? { conflicts: c.conflicts.map((k) => ({ side: k.side === "A" ? c.a : c.b, hole: k.hole, cards: Object.entries(k.cards).map(([pid, v]) => ({ pid, name: name(pid), v })) })) } : {}) }))) } : null }; // WHS8 — foursomes conflicts: committee only
    const me = view.me?.pid ? sideOfPid(t, view.me.pid) : null; // T6 — my SIDE (my pair in four-ball)
    if (me && sidesOf(t)) view.match.mySide = me;
    if (sidesOf(t)) { view.match.pairs = sidesOf(t); for (const [k, ps] of Object.entries(sidesOf(t)!)) if (!names[k]) names[k] = sideName(t, k); view.match.pairMode = (x as any).pairMode || null; }
    if (br && me) {
      const cur = matchOf(br, Math.min(t.cur, br.rounds), me);
      view.match.me = { opp: cur ? (cur.a === me ? cur.b : cur.a) : null, progress: progressOf(br, me), matchId: cur?.id || null, opponent: cur ? (cur.a === me ? cur.b : cur.a) ? sideName(t, (cur.a === me ? cur.b : cur.a)!) : null : null, bye: !!cur?.bye, label: cur?.label || "", leader: cur?.status?.leader ? (cur.status.leader === "A" ? cur.a : cur.b) : null, round: cur ? br.names[cur.round - 1] : null, won: cur && cur.winner && !cur.bye ? cur.winner === me : null };
      // T6 — what the Round screen needs to show this match live from its own cards (src/lib/tourT6.ts liveMatch)
      if (cur && cur.a && cur.b && !cur.bye) {
        const A = sidePids(t, cur.a), B = sidePids(t, cur.b); const ch: Record<string, number> = {};
        for (const p of [...A, ...B]) ch[p] = courseHcpOf(t, cur.round, p);
        const rr = t.rounds[cur.round - 1];
        view.match.me.live = { round: cur.round, roundCode: rr?.code || null, sides: { A, B }, mySide: cur.a === me ? "A" : "B", ch, count: rr?.count || null, calc: wireCalc(eventCalc(t.frozen as any)), calcV: eventCalc(t.frozen as any), // TOUR7 (WHS8: wire-compatible calc + exact version)
          ...(t.cfg.match?.kind === "foursomes" ? { fsRes: ownFsRes((x as any).fsRes?.[String(cur.round)], cur.a === me ? A : B), conflicts: (cur.conflicts || []).filter((k) => (k.side === "A" ? cur.a : cur.b) === me).map((k) => ({ hole: k.hole, cards: Object.entries(k.cards).map(([pid, v]) => ({ pid, name: name(pid), v })) })) } : {}), // WHS8 — the pair sees its own conflicts
          decided: cur.winner ? { won: cur.winner === me, label: cur.label } : null, concede: cur.decision?.self ? { pid: cur.decision.self.pid, undoUntil: cur.decision.self.undoUntil } : null };
      }
    }
    for (const g of view.groups || []) {
      if (!br) continue;
      const pid = g.players?.[0]?.pid; const m = pid ? matchOf(br, t.cur, sideOfPid(t, pid)) : null;
      if (m) g.match = { id: m.id, bye: m.bye, label: m.bye ? "Bye" : `${br.names[m.round - 1]} · match ${m.slot}` };
    }
  }
  // ---- team stroke play (T6: per round, summed over the rounds, official snapshots per round) — worker/tourT6.ts
  if (t.cfg.team) teamViewT6(t, view, o);
  viewShare(t, view, o);
}
