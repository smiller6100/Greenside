// GAMES9 — side games: gross / net skins (carry-over and validation variants), Wolf, Bingo Bango Bongo, closest to
// the pin and longest drive. PURE. Points only: skins are counted, never valued.
//
//   skins       A hole is settled once every golfer has a score on it. The single lowest score (gross, or net with
//               strokes from the allowance) wins the hole's skins. A tie: with carry-over the skin carries to the
//               next hole (pots grow); without carry-over nobody wins it. Validation (optional): a skin won on a hole
//               must be backed up on the next hole — the winner must tie or beat the lowest score there — or it
//               carries forward into that hole's pot. The last hole needs no validation. With carry-over or
//               validation, holes are settled in order (a later hole cannot be settled before an earlier one).
//   wolf / bbb  The everyday Round engines (golf.ts computeGames) with their in-round input (wolf picks, BBB awards).
//   ctp / long  The outing field contests (GolfRound "contest"): the shortest closest-to-the-pin / longest drive
//               posted on a hole wins that hole.
import { computeGames, type RoundState } from "../golf.ts";
import { type GameCards, type Handicaps, type GameResult, type ResultRow, holeVal, playingHcp, strokeMap, holesOf, rankRows, failed, nameOf } from "./core.ts";

export function scoreSkins(gameId: string, cfg: any, cards: GameCards, hcps: Handicaps, net: boolean): GameResult {
  const holes = cards.holes, P = cards.players.map((p) => p.id);
  if (P.length < 2) return failed(gameId, "high", "Skins needs at least 2 golfers.");
  const pct = Array.isArray(cfg.allowance) && cfg.allowance.length ? Number(cfg.allowance[0]) : 100;
  const carryover = cfg.carryover !== false, validate = cfg.validate === true;
  const ph: Record<string, number> = {}, sm: Record<string, Record<number, number>> = {};
  for (const p of P) { ph[p] = net ? playingHcp(hcps[p], pct) : 0; sm[p] = strokeMap(ph[p], holesOf(cards, p)); }
  const won: Record<string, number> = Object.fromEntries(P.map((p) => [p, 0]));
  const notes: { num: number; note: string; winner: string | null }[] = [];
  const ordered = carryover || validate;
  let carry = 0, pending: { pid: string; pot: number; num: number } | null = null, stopped = false, settled = 0;
  holes.forEach((h, idx) => {
    if (stopped) { notes.push({ num: h.num, note: "Not settled", winner: null }); return; }
    const vals = P.map((p) => { const g = holeVal(cards, p, h.num); return g == null ? null : { p, v: g - (sm[p][h.num] || 0) }; });
    if (vals.some((x) => x == null)) { notes.push({ num: h.num, note: "Not settled", winner: null }); if (ordered) stopped = true; return; }
    settled++;
    const vs = vals as { p: string; v: number }[];
    const low = Math.min(...vs.map((x) => x.v));
    const winners = vs.filter((x) => x.v === low);
    let pot = 1 + (carryover ? carry : 0);
    let pre = "";
    if (pending) {
      const pv = vs.find((x) => x.p === pending!.pid)!.v;
      if (pv <= low) { won[pending.pid] += pending.pot; pre = `${nameOf(cards, pending.pid)} validated hole ${pending.num} (${pending.pot}). `; const n = notes.find((x) => x.num === pending!.num); if (n) n.note = `${nameOf(cards, pending.pid)} wins ${pending.pot} (validated)`; }
      else { pot += pending.pot; pre = `Hole ${pending.num} not validated: carries. `; const n = notes.find((x) => x.num === pending!.num); if (n) { n.note = `Not validated: ${pending.pot} carried to hole ${h.num}`; n.winner = null; } }
      pending = null;
    }
    if (winners.length === 1) {
      const w = winners[0].p;
      carry = 0;
      if (validate && idx < holes.length - 1) { pending = { pid: w, pot, num: h.num }; notes.push({ num: h.num, note: `${pre}${nameOf(cards, w)} wins ${pot} if validated on the next hole`, winner: w }); }
      else { won[w] += pot; notes.push({ num: h.num, note: `${pre}${nameOf(cards, w)} wins ${pot}`, winner: w }); }
    } else {
      carry = carryover ? pot : 0;
      notes.push({ num: h.num, note: `${pre}Tied${carryover ? ` \u2014 ${pot} carr${pot === 1 ? "ies" : "y"}` : " \u2014 no skin"}`, winner: null });
    }
  });
  const rows: ResultRow[] = P.map((p) => { const t = holes.filter((h) => holeVal(cards, p, h.num) != null).length; return { key: p, name: nameOf(cards, p), value: won[p], display: t ? `${won[p]} skin${won[p] === 1 ? "" : "s"}` : "\u2013", detail: net ? `PH ${ph[p]}` : "", thru: t, pos: null, posLabel: "", provisional: net && hcps[p] == null }; });
  const pend = pending as { pot: number } | null;
  const open = carry + (pend ? pend.pot : 0);
  return {
    gameId, ok: true, better: "high", rows: rankRows(rows, "high"), holes: notes, playing: ph,
    allowanceText: net ? `GS2 custom: each golfer plays off ${pct}% of Course Handicap` : "Gross: no handicap strokes",
    tieText: `${carryover ? "Tied holes carry over" : "Tied holes: no skin"}${validate ? "; a skin must be validated on the next hole" : ""}${open ? ` · ${open} skin${open === 1 ? "" : "s"} still open` : ""}`,
    complete: settled === holes.length && !pend,
  };
}

// Wolf / Bingo Bango Bongo through the everyday engine (golf.ts computeGames), so a round's Games panel and the
// catalog never disagree.
export function scoreLegacyGame(gameId: string, key: "wolf" | "bbb", cfg: any, cards: GameCards, hcps: Handicaps): GameResult {
  const n = cards.players.length;
  if (key === "wolf" && (n < 3 || n > 4)) return failed(gameId, "high", "Wolf needs 3 or 4 golfers.");
  if (key === "bbb" && n < 2) return failed(gameId, "high", "Bingo Bango Bongo needs at least 2 golfers.");
  const net = key === "wolf" && cfg.competition !== "gross";
  const pct = Array.isArray(cfg.allowance) && cfg.allowance.length ? Number(cfg.allowance[0]) : 100;
  const playing: Record<string, number> = {};
  const state: RoundState = {
    code: "", name: "", formats: { net: true, gross: false, stableford: false, chicago: false, skins: false },
    games: { sixes: false, wolf: key === "wolf", vegas: false, nassau: false, nines: false, bbb: key === "bbb", bestball: false },
    handicapMode: net ? "perHole" : "gross",
    players: cards.players.map((p) => { playing[p.id] = net ? playingHcp(hcps[p.id], pct) : 0; return { id: p.id, name: p.name, hcp: playing[p.id] }; }),
    course: cards.holes.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: 0 })),
    scores: cards.scores || {}, wolf: cards.extra?.wolf || {}, bbb: cards.extra?.bbb || {}, createdAt: 0,
  };
  const g = computeGames(state);
  const pts: Record<string, number> = (key === "wolf" ? g.wolf?.points : g.bbb?.points) || {};
  const picks = key === "wolf" ? cards.extra?.wolf || {} : cards.extra?.bbb || {};
  const rows: ResultRow[] = cards.players.map((p) => { const t = cards.holes.filter((h) => holeVal(cards, p.id, h.num) != null).length; return { key: p.id, name: p.name, value: pts[p.id] || 0, display: `${pts[p.id] || 0} pts`, thru: Math.max(t, Object.keys(picks).length ? 1 : 0), pos: null, posLabel: "" }; });
  return {
    gameId, ok: true, better: "high", rows: rankRows(rows, "high"), playing,
    allowanceText: key === "wolf" ? (net ? `GS2 custom: each golfer plays off ${pct}% of Course Handicap` : "Gross: no handicap strokes") : "No handicap: points are awarded on the course",
    tieText: "Level points share the position",
    complete: cards.holes.every((h) => picks[h.num] != null),
  };
}

export function scoreContest(gameId: string, kind: "ctp" | "long", cards: GameCards): GameResult {
  const c = cards.extra?.contests?.[kind] || {};
  const won: Record<string, number> = Object.fromEntries(cards.players.map((p) => [p.id, 0]));
  const notes = Object.entries(c).filter(([, e]) => e && won[e.id] != null).map(([num, e]) => { won[e.id]++; return { num: Number(num), note: `${nameOf(cards, e.id)} \u00b7 ${e.dist} ${kind === "ctp" ? "ft" : "yd"}`, winner: e.id }; }).sort((a, b) => a.num - b.num);
  const rows: ResultRow[] = cards.players.map((p) => ({ key: p.id, name: p.name, value: won[p.id], display: `${won[p.id]} won`, thru: notes.length ? 1 : 0, pos: null, posLabel: "" }));
  return { gameId, ok: true, better: "high", rows: rankRows(rows, "high"), holes: notes, playing: {}, allowanceText: "No handicap", tieText: kind === "ctp" ? "The first entry at the shortest distance stands" : "The first entry at the longest distance stands", complete: false };
}
