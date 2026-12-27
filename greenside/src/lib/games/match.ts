// GAMES9 — match and points games: singles match play, four-ball match play, Nassau, round robin, Nine Points,
// 6-6-6 (Sixes), Vegas. PURE. Hole-by-hole match results come from the ONE shared match engine (src/lib/cup.ts
// computeMatch — the Ryder Cup / league / tournament engine); this module only chooses strokes and rolls results up.
//
// Strokes (Appendix C, Rules of Handicapping):
//   singles match   Playing Handicap = round(CH x 100%) for each golfer; the higher receives the difference.
//   four-ball match each CH x 90% (unrounded); strokes = round(adjusted - lowest adjusted), so the lowest plays
//                   off zero (the WHS8 / TOUR7 sequence, src/lib/whs.ts strokesOffLowest).
//   Nassau          the singles or four-ball rule above, by team size (Nassau is three match-play matches).
//   6-6-6           four-ball match allowance (90%, off the lowest of the four) applied for the whole round.
//   round robin     every pairing is a singles match (difference of 100% Playing Handicaps).
//   Nine Points, Vegas  GS2 custom: each golfer plays off their full Playing Handicap (allowance configurable).
import { computeMatch, type MatchResult } from "../cup.ts";
import { roundWHS } from "../whs.ts";
import { type GameCards, type Handicaps, type GameResult, type ResultRow, type ResultLine, type LineMatch, holeVal, playingHcp, strokeMap, holesOf, rankRows, fmtPts, failed, teamLabel, nameOf } from "./core.ts";

const pctOf = (cfg: any, d: number) => (Array.isArray(cfg.allowance) && cfg.allowance.length ? Number(cfg.allowance[0]) : d);

// Strokes each golfer receives in a match among `pids`: singles = difference of rounded PHs; off-low = rounded once.
export function matchStrokes(pids: string[], hcps: Handicaps, pct: number, method: "singles" | "offlow"): Record<string, number> {
  const out: Record<string, number> = {};
  if (method === "singles") {
    const ph = pids.map((p) => playingHcp(hcps[p], pct));
    const lo = Math.min(...ph);
    pids.forEach((p, i) => { out[p] = ph[i] - lo; });
    return out;
  }
  const adj = pids.map((p) => (hcps[p] == null ? 0 : Number(hcps[p]) * pct / 100));
  const lo = Math.min(...adj);
  pids.forEach((p, i) => { out[p] = roundWHS(adj[i] - lo); });
  return out;
}

function runMatch(cards: GameCards, a: string[], b: string[], strokes: Record<string, number>): MatchResult {
  const holes = cards.holes;
  const gross: Record<string, (number | null)[]> = {};
  for (const p of [...a, ...b]) gross[p] = holes.map((h) => holeVal(cards, p, h.num));
  return computeMatch({
    format: a.length > 1 || b.length > 1 ? "fourball" : "singles", method: "full",
    sideA: a.map((id) => ({ id, hcp: strokes[id] || 0 })), sideB: b.map((id) => ({ id, hcp: strokes[id] || 0 })),
    gross, course: { pars: holes.map((h) => h.par), sis: holes.map((h) => h.si), sisBy: cards.playerHoles ? Object.fromEntries([...a, ...b].map((p) => [p, holesOf(cards, p).map((h) => h.si)])) : null }, scoring: "match",
  });
}
// "Ava 2 up · thru 7", "Ava wins 3&2", "All square · thru 4", "Halved"
export function matchText(r: MatchResult, nameA: string, nameB: string): string {
  if (!r.holesPlayed) return "Not started";
  const lead = r.leader === "A" ? nameA : r.leader === "B" ? nameB : null;
  if (r.decided) { const m = r.label.replace(/^[AB] /, ""); return `${lead} wins ${m}`; }
  if (r.final) return r.up === 0 ? "Halved" : `${lead} wins ${Math.abs(r.up)} up`;
  if (r.dormie) return `${lead} dormie · thru ${r.holesPlayed}`;
  return r.up === 0 ? `All square · thru ${r.holesPlayed}` : `${lead} ${Math.abs(r.up)} up · thru ${r.holesPlayed}`;
}

// The finished match in the words of matchText ("3&2", "1 up"), else the live lead.
const lineMatch = (r: MatchResult, a: string[], b: string[], n: number): LineMatch => {
  const m = r.decided ? r.label.replace(/^[AB] /, "") : "";
  return { a, b, lo: 0, hi: n - 1, up: r.decided && r.leader ? (r.leader === "A" ? 1 : -1) * (Number(m.split("&")[0]) || Math.abs(r.up)) : r.up, thru: r.holesPlayed, done: !!r.final, ...(m && !/&0$/.test(m) ? { won: m } : {}), ...(r.dormie && !r.final ? { dormie: true } : {}) };
};
function twoSides(cards: GameCards, size: number): [string[], string[]] | null {
  const ids = cards.players.map((p) => p.id);
  if (ids.length !== size * 2) return null;
  const t = Array.isArray(cards.teams) ? cards.teams.filter((x) => Array.isArray(x) && x.length === size) : [];
  if (t.length === 2 && new Set([...t[0], ...t[1]]).size === size * 2 && [...t[0], ...t[1]].every((p) => ids.includes(p))) return [t[0], t[1]];
  return [ids.slice(0, size), ids.slice(size)];
}
const sideRow = (cards: GameCards, key: string, pids: string[], value: number, display: string, thru: number, detail: string): ResultRow =>
  ({ key, name: pids.length > 1 ? teamLabel(cards, pids) : nameOf(cards, pids[0]), members: pids, value, display, detail, thru, pos: null, posLabel: "" });

// ---------------------------------------------------------------- singles / four-ball match play
export function scoreMatch(gameId: string, cfg: any, cards: GameCards, hcps: Handicaps, size: 1 | 2): GameResult {
  const sides = twoSides(cards, size);
  if (!sides) return failed(gameId, "high", size === 1 ? "Singles match play needs exactly 2 golfers." : "Four-ball match play needs exactly 4 golfers (two teams of two).");
  const [a, b] = sides;
  const net = cfg.competition !== "gross";
  const pct = pctOf(cfg, size === 1 ? 100 : 90);
  const strokes = net ? matchStrokes([...a, ...b], hcps, pct, size === 1 ? "singles" : "offlow") : Object.fromEntries([...a, ...b].map((p) => [p, 0]));
  const r = runMatch(cards, a, b, strokes);
  const nA = size === 1 ? nameOf(cards, a[0]) : teamLabel(cards, a), nB = size === 1 ? nameOf(cards, b[0]) : teamLabel(cards, b);
  const status = matchText(r, nA, nB);
  const pts = r.final ? r.points : r.projected;
  const rows = [
    sideRow(cards, "t0", a, pts.A, r.up > 0 ? `${r.decided ? Math.abs(r.up) : Math.abs(r.up)} up` : r.up < 0 ? `${Math.abs(r.up)} down` : r.holesPlayed ? "AS" : "\u2013", r.holesPlayed, ""),
    sideRow(cards, "t1", b, pts.B, r.up < 0 ? `${Math.abs(r.up)} up` : r.up > 0 ? `${Math.abs(r.up)} down` : r.holesPlayed ? "AS" : "\u2013", r.holesPlayed, ""),
  ];
  if (r.final) { rows[0].display = r.points.A === 1 ? "Won" : r.points.A === 0 ? "Lost" : "Halved"; rows[1].display = r.points.B === 1 ? "Won" : r.points.B === 0 ? "Lost" : "Halved"; }
  for (const row of rows) row.detail = row.members!.map((p) => `${nameOf(cards, p)} gets ${strokes[p] || 0}`).join(" · ");
  return {
    gameId, ok: true, better: "high", rows: rankRows(rows, "high"), lines: [{ label: "Match", status, leader: r.leader === "A" ? "t0" : r.leader === "B" ? "t1" : null, m: lineMatch(r, a, b, cards.holes.length) }],
    playing: strokes, allowanceText: net ? `${pct}% of Course Handicap; ${size === 1 ? "the higher Playing Handicap receives the difference" : "strokes off the lowest of the four"}` : "Gross: no handicap strokes",
    tieText: "A match level after the last hole is halved (½ point each)", complete: r.final,
  };
}

// ---------------------------------------------------------------- Nassau (front 9 / back 9 / overall)
export function scoreNassau(gameId: string, cfg: any, cards: GameCards, hcps: Handicaps): GameResult {
  const holes = cards.holes;
  if (holes.length !== 18) return failed(gameId, "high", "Nassau needs an 18-hole round (front nine, back nine and overall).");
  const n = cards.players.length;
  const size = n === 2 ? 1 : n === 4 ? 2 : 0;
  if (!size) return failed(gameId, "high", "Nassau needs 2 golfers (singles) or 4 golfers (two teams of two).");
  const [a, b] = twoSides(cards, size)!;
  const net = cfg.competition !== "gross";
  const pct = pctOf(cfg, size === 1 ? 100 : 90);
  const strokes = net ? matchStrokes([...a, ...b], hcps, pct, size === 1 ? "singles" : "offlow") : Object.fromEntries([...a, ...b].map((p) => [p, 0]));
  const r = runMatch(cards, a, b, strokes);
  const hardest = cfg.tie === "hardest";
  const segPts = { front: 1, back: 1, overall: Number(cfg.overallPoints) === 2 ? 2 : 1 };
  const segs = [{ key: "front", label: "Front 9", lo: 0, hi: 8 }, { key: "back", label: "Back 9", lo: 9, hi: 17 }, { key: "overall", label: "Overall", lo: 0, hi: 17 }] as const;
  const nA = size === 1 ? nameOf(cards, a[0]) : teamLabel(cards, a), nB = size === 1 ? nameOf(cards, b[0]) : teamLabel(cards, b);
  let A = 0, B = 0, complete = true;
  const lines: ResultLine[] = segs.map((s) => {
    let wa = 0, wb = 0, played = 0; const len = s.hi - s.lo + 1;
    for (let i = s.lo; i <= s.hi; i++) { const x = r.holeResults[i]; if (x == null) continue; played++; if (x === "A") wa++; else if (x === "B") wb++; }
    const done = played === len || Math.abs(wa - wb) > len - played;
    let win: "A" | "B" | null = wa > wb ? "A" : wb > wa ? "B" : null;
    if (!win && done && hardest) {
      const won = []; for (let i = s.lo; i <= s.hi; i++) { const x = r.holeResults[i]; if (x === "A" || x === "B") won.push({ si: holes[i].si, x }); }
      won.sort((p, q) => p.si - q.si); if (won.length) win = won[0].x as "A" | "B";
    }
    const pts = segPts[s.key];
    if (played) { if (win === "A") A += pts; else if (win === "B") B += pts; else { A += pts / 2; B += pts / 2; } }
    if (!done) complete = false;
    const up = Math.abs(wa - wb);
    const lead = wa > wb ? nA : wb > wa ? nB : null;
    const status = !played ? "Not started" : done ? (win ? `${win === "A" ? nA : nB} wins${!lead ? " (hardest hole)" : ` ${up} up`}` : "Halved") : lead ? `${lead} ${up} up · thru ${played}` : `All square · thru ${played}`;
    return { label: `${s.label} · ${pts} pt${pts > 1 ? "s" : ""}`, status, leader: win === "A" ? "t0" : win === "B" ? "t1" : null, m: { a, b, lo: s.lo, hi: s.hi, up: lead ? wa - wb : done && win ? (win === "A" ? 1 : -1) : 0, thru: played, done, ...(done && win && !lead ? { won: "on the hardest hole" } : {}) } };
  });
  const thru = r.holesPlayed;
  const rows = [sideRow(cards, "t0", a, A, thru ? `${fmtPts(A)} pts` : "\u2013", thru, ""), sideRow(cards, "t1", b, B, thru ? `${fmtPts(B)} pts` : "\u2013", thru, "")];
  for (const row of rows) row.detail = row.members!.map((p) => `${nameOf(cards, p)} gets ${strokes[p] || 0}`).join(" · ");
  return {
    gameId, ok: true, better: "high", rows: rankRows(rows, "high"), lines, playing: strokes,
    allowanceText: net ? `${pct}% of Course Handicap (${size === 1 ? "singles: the difference" : "four-ball: strokes off the lowest"})` : "Gross: no handicap strokes",
    tieText: hardest ? "A level segment goes to the side that won the hardest (lowest stroke index) hole in it; no holes won = halved" : "A level segment is halved (half the points each)",
    complete,
  };
}

// ---------------------------------------------------------------- round robin (everyone plays everyone, singles)
export function scoreRoundRobin(gameId: string, cfg: any, cards: GameCards, hcps: Handicaps): GameResult {
  const ids = cards.players.map((p) => p.id);
  if (ids.length < 3 || ids.length > 4) return failed(gameId, "high", "Round robin needs 3 or 4 golfers.");
  const net = cfg.competition !== "gross";
  const pct = pctOf(cfg, 100);
  const pts: Record<string, number> = {}, rec: Record<string, [number, number, number]> = {};
  ids.forEach((p) => { pts[p] = 0; rec[p] = [0, 0, 0]; });
  const lines: ResultLine[] = []; let complete = true, thru = 0;
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const a = ids[i], b = ids[j];
    const st = net ? matchStrokes([a, b], hcps, pct, "singles") : { [a]: 0, [b]: 0 };
    const r = runMatch(cards, [a], [b], st);
    thru = Math.max(thru, r.holesPlayed);
    if (!r.final) complete = false;
    const p = r.final ? r.points : r.projected;
    pts[a] += p.A; pts[b] += p.B;
    if (r.final) { if (p.A === 1) { rec[a][0]++; rec[b][1]++; } else if (p.B === 1) { rec[b][0]++; rec[a][1]++; } else { rec[a][2]++; rec[b][2]++; } }
    lines.push({ label: `${nameOf(cards, a)} v ${nameOf(cards, b)}`, status: matchText(r, nameOf(cards, a), nameOf(cards, b)), leader: r.leader === "A" ? a : r.leader === "B" ? b : null, m: lineMatch(r, [a], [b], cards.holes.length) });
  }
  const rows: ResultRow[] = ids.map((p) => {
    const t = cards.holes.filter((h) => holeVal(cards, p, h.num) != null).length;
    return { key: p, name: nameOf(cards, p), value: pts[p], display: t ? `${fmtPts(pts[p])} pts` : "\u2013", detail: `Won ${rec[p][0]} · lost ${rec[p][1]} · halved ${rec[p][2]}`, thru: t, pos: null, posLabel: "" };
  });
  return {
    gameId, ok: true, better: "high", rows: rankRows(rows, "high"), lines,
    playing: Object.fromEntries(ids.map((p) => [p, net ? playingHcp(hcps[p], pct) : 0])),
    allowanceText: net ? `Each match: ${pct}% of Course Handicap, the higher receives the difference` : "Gross: no handicap strokes",
    tieText: "1 point per match won, ½ per match halved (live points while matches are in progress); level totals share the position", complete,
  };
}

// ---------------------------------------------------------------- 6-6-6 (Sixes): partners rotate every six holes
export function scoreSixes(gameId: string, cfg: any, cards: GameCards, hcps: Handicaps): GameResult {
  const holes = cards.holes, P = cards.players.map((p) => p.id);
  if (P.length !== 4) return failed(gameId, "high", "6-6-6 needs exactly 4 golfers.");
  if (holes.length !== 18) return failed(gameId, "high", "6-6-6 needs an 18-hole round (three six-hole matches).");
  const net = cfg.competition !== "gross";
  const pct = pctOf(cfg, 90);
  const strokes = net ? matchStrokes(P, hcps, pct, "offlow") : Object.fromEntries(P.map((p) => [p, 0]));
  const sm: Record<string, Record<number, number>> = {}; for (const p of P) sm[p] = strokeMap(strokes[p] || 0, holesOf(cards, p));
  const segs = [{ a: [P[0], P[1]], b: [P[2], P[3]], lo: 0 }, { a: [P[0], P[2]], b: [P[1], P[3]], lo: 6 }, { a: [P[0], P[3]], b: [P[1], P[2]], lo: 12 }];
  const pts: Record<string, number> = Object.fromEntries(P.map((p) => [p, 0]));
  const bySegments = cfg.scoring === "segments";
  let complete = true;
  const best = (team: string[], h: { num: number }) => { const v = team.map((p) => { const g = holeVal(cards, p, h.num); return g == null ? null : g - (sm[p][h.num] || 0); }).filter((x): x is number => x != null); return v.length ? Math.min(...v) : null; };
  const lines: ResultLine[] = segs.map((s, k) => {
    let wa = 0, wb = 0, played = 0;
    for (let i = s.lo; i < s.lo + 6; i++) {
      const h = holes[i]; const x = best(s.a, h), y = best(s.b, h);
      if (x == null || y == null) continue; played++;
      if (x < y) { wa++; if (!bySegments) s.a.forEach((p) => pts[p]++); } else if (y < x) { wb++; if (!bySegments) s.b.forEach((p) => pts[p]++); }
    }
    const done = played === 6 || Math.abs(wa - wb) > 6 - played;
    if (!done) complete = false;
    if (bySegments && done) { if (wa > wb) s.a.forEach((p) => pts[p]++); else if (wb > wa) s.b.forEach((p) => pts[p]++); else P.forEach((p) => { pts[p] += 0.5; }); }
    const nA = teamLabel(cards, s.a), nB = teamLabel(cards, s.b), up = Math.abs(wa - wb);
    const status = !played ? "Not started" : done ? (wa === wb ? "Halved" : `${wa > wb ? nA : nB} win ${up} up`) : wa === wb ? `All square · thru ${played}` : `${wa > wb ? nA : nB} ${up} up · thru ${played}`;
    return { label: `Holes ${k * 6 + 1}\u2013${k * 6 + 6}: ${nA} v ${nB}`, status, leader: wa > wb ? s.a.join(",") : wb > wa ? s.b.join(",") : null, m: { a: s.a, b: s.b, lo: s.lo, hi: s.lo + 5, up: wa - wb, thru: played, done } };
  });
  const rows: ResultRow[] = P.map((p) => { const t = holes.filter((h) => holeVal(cards, p, h.num) != null).length; return { key: p, name: nameOf(cards, p), value: pts[p], display: t ? `${fmtPts(pts[p])} pts` : "\u2013", detail: `Gets ${strokes[p] || 0}`, thru: t, pos: null, posLabel: "" }; });
  return {
    gameId, ok: true, better: "high", rows: rankRows(rows, "high"), lines, playing: strokes,
    allowanceText: net ? `${pct}% of Course Handicap, strokes off the lowest of the four` : "Gross: no handicap strokes",
    tieText: bySegments ? "1 point to each partner for a six-hole match won, ½ each for a halved match" : "1 point to each partner for every hole their side wins; halved holes score nothing",
    complete,
  };
}

// ---------------------------------------------------------------- Nine Points (5 / 3 / 1 per hole, three golfers)
export function scoreNinePoints(gameId: string, cfg: any, cards: GameCards, hcps: Handicaps): GameResult {
  const holes = cards.holes, P = cards.players.map((p) => p.id);
  if (P.length !== 3) return failed(gameId, "high", "Nine Points needs exactly 3 golfers.");
  const net = cfg.competition !== "gross";
  const pct = pctOf(cfg, 100);
  const ph: Record<string, number> = {}, sm: Record<string, Record<number, number>> = {};
  for (const p of P) { ph[p] = net ? playingHcp(hcps[p], pct) : 0; sm[p] = strokeMap(ph[p], holesOf(cards, p)); }
  const pts: Record<string, number> = Object.fromEntries(P.map((p) => [p, 0]));
  const award = [5, 3, 1]; let complete = true;
  for (const h of holes) {
    const arr = P.map((p) => { const g = holeVal(cards, p, h.num); return g == null ? null : { p, v: g - (sm[p][h.num] || 0) }; });
    if (arr.some((x) => x == null)) { complete = false; continue; }
    const s = (arr as { p: string; v: number }[]).sort((x, y) => x.v - y.v);
    let i = 0;
    while (i < 3) { let j = i; while (j + 1 < 3 && s[j + 1].v === s[i].v) j++; const share = award.slice(i, j + 1).reduce((x, y) => x + y, 0) / (j - i + 1); for (let k = i; k <= j; k++) pts[s[k].p] += share; i = j + 1; }
  }
  const rows: ResultRow[] = P.map((p) => { const t = holes.filter((h) => holeVal(cards, p, h.num) != null).length; return { key: p, name: nameOf(cards, p), value: pts[p], display: t ? `${fmtPts(pts[p])} pts` : "\u2013", detail: net ? `PH ${ph[p]}` : "", thru: t, pos: null, posLabel: "" }; });
  return {
    gameId, ok: true, better: "high", rows: rankRows(rows, "high"), playing: ph,
    allowanceText: net ? `GS2 custom: each golfer plays off ${pct}% of Course Handicap` : "Gross: no handicap strokes",
    tieText: "Tied golfers on a hole split the points they cover (two low: 4 each; two high: 2 each; all three: 3 each)", complete,
  };
}

// ---------------------------------------------------------------- Vegas (two teams of two)
export function vegasNumber(a: number, b: number, flip: boolean): number {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  return Number(flip || hi >= 10 ? `${hi}${lo}` : `${lo}${hi}`);
}
export function scoreVegas(gameId: string, cfg: any, cards: GameCards, hcps: Handicaps): GameResult {
  const holes = cards.holes;
  const sides = twoSides(cards, 2);
  if (!sides) return failed(gameId, "high", "Vegas needs exactly 4 golfers (two teams of two).");
  const [a, b] = sides;
  const net = cfg.competition !== "gross";
  const pct = pctOf(cfg, 100);
  const ph: Record<string, number> = {}, sm: Record<string, Record<number, number>> = {};
  for (const p of [...a, ...b]) { ph[p] = net ? playingHcp(hcps[p], pct) : 0; sm[p] = strokeMap(ph[p], holesOf(cards, p)); }
  const flipOn = cfg.birdieFlip !== false && cfg.birdieFlip !== "off";
  let A = 0, B = 0, thru = 0, complete = true;
  const notes: { num: number; note: string; winner: string | null }[] = [];
  for (const h of holes) {
    const sc = (team: string[]) => team.map((p) => { const g = holeVal(cards, p, h.num); return g == null ? null : g - (sm[p][h.num] || 0); });
    const xa = sc(a), xb = sc(b);
    if ([...xa, ...xb].some((v) => v == null)) { complete = false; continue; }
    thru++;
    const birdA = Math.min(...(xa as number[])) <= h.par - 1, birdB = Math.min(...(xb as number[])) <= h.par - 1;
    const na = vegasNumber(xa[0]!, xa[1]!, flipOn && birdB && !birdA), nb = vegasNumber(xb[0]!, xb[1]!, flipOn && birdA && !birdB);
    if (na < nb) A += nb - na; else if (nb < na) B += na - nb;
    notes.push({ num: h.num, note: `${na} v ${nb}${flipOn && birdA !== birdB ? " (birdie flip)" : ""}`, winner: na < nb ? "t0" : nb < na ? "t1" : null });
  }
  const rows = [sideRow(cards, "t0", a, A - B, thru ? `${A >= B ? "+" : "\u2212"}${Math.abs(A - B)}` : "\u2013", thru, `${A} points won`), sideRow(cards, "t1", b, B - A, thru ? `${B >= A ? "+" : "\u2212"}${Math.abs(A - B)}` : "\u2013", thru, `${B} points won`)];
  return {
    gameId, ok: true, better: "high", rows: rankRows(rows, "high"), holes: notes, playing: ph,
    allowanceText: net ? `GS2 custom: each golfer plays off ${pct}% of Course Handicap` : "Gross: no handicap strokes",
    tieText: flipOn ? "Equal numbers halve the hole. Birdie flip: a team's birdie reverses the other team's number (high digit first) unless both teams birdie" : "Equal numbers halve the hole",
    complete,
  };
}
