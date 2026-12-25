// GAMES9 — team games scored from each golfer's own ball (better ball, best 1 / 2 / 3 of four, aggregate, Irish
// four-ball, shamble) and from one team ball (scramble). PURE.
//
//   best N        On each hole the best N net scores of the team count (strokes: lowest N; Stableford: highest N
//                 points). A hole counts once at least N teammates have a score on it. Team result = total to par
//                 (strokes) or total points (Stableford). Better ball = best 1 of 2; aggregate = every score counts.
//   scramble      One team ball recorded per team (cards.extra.teamScores). Team handicap = sum of allowance x CH
//                 over the team, lowest CH first, rounded once (Appendix C; src/lib/whs.ts teamHandicapU + roundWHS).
// Handicaps: each golfer's Playing Handicap = round(CH x allowance) (Appendix C: four-ball 85%, best 1 of 4 75%,
// best 2 of 4 85%, best 3 of 4 100%, all four 100%; two-person aggregate 95% is a GS2 committee default).
import { teamHandicapU, roundWHS } from "../whs.ts";
import { type GameCards, type Handicaps, type GameResult, type ResultRow, holeVal, playingHcp, strokeMap, holesOf, rankRows, fmtToPar, fmtPts, failed, teamLabel, teamsOf, pctText } from "./core.ts";

export function scoreBestN(gameId: string, cfg: any, cards: GameCards, hcps: Handicaps, size: number, count: number, metric: "strokes" | "stableford"): GameResult {
  const holes = cards.holes;
  const better = metric === "stableford" ? "high" : "low";
  if (cards.players.length < count) return failed(gameId, better, `Needs at least ${count} golfer${count > 1 ? "s" : ""} on a team.`);
  const teams = teamsOf(cards, size);
  const short = teams.find((t) => t.length < count);
  if (short) return failed(gameId, better, `Every team needs at least ${count} golfer${count > 1 ? "s" : ""} (teams of ${size}).`);
  const net = cfg.competition !== "gross";
  const pct = Array.isArray(cfg.allowance) && cfg.allowance.length ? Number(cfg.allowance[0]) : 100;
  const ph: Record<string, number> = {}, sm: Record<string, Record<number, number>> = {};
  for (const p of cards.players) { ph[p.id] = net ? playingHcp(hcps[p.id], pct) : 0; sm[p.id] = strokeMap(ph[p.id], holesOf(cards, p.id)); }
  let complete = true;
  const rows: ResultRow[] = teams.map((t, k) => {
    let thru = 0, total = 0, par = 0;
    for (const h of holes) {
      const vals = t.map((p) => { const g = holeVal(cards, p, h.num); if (g == null) return null; const n = g - (net ? sm[p][h.num] || 0 : 0); return metric === "stableford" ? Math.max(0, 2 + (holesOf(cards, p).find((x) => x.num === h.num)?.par ?? h.par) - n) : n; }).filter((v): v is number => v != null);
      if (vals.length < Math.min(count, t.length) || vals.length < t.length) complete = false;
      if (vals.length < count) continue;
      vals.sort((x, y) => (metric === "stableford" ? y - x : x - y));
      thru++; par += h.par * count; total += vals.slice(0, count).reduce((x, y) => x + y, 0);
    }
    const value = metric === "stableford" ? total : total - par;
    return {
      key: `t${k}`, name: teamLabel(cards, t), members: t, value, thru, pos: null, posLabel: "",
      display: thru ? (metric === "stableford" ? `${fmtPts(total)} pts` : fmtToPar(value)) : "\u2013",
      detail: `Thru ${thru === holes.length ? "F" : thru}${net ? ` · PH ${t.map((p) => ph[p]).join(" / ")}` : ""}`,
      provisional: net && t.some((p) => hcps[p] == null),
    };
  });
  return {
    gameId, ok: true, better, rows: rankRows(rows, better), playing: ph, allowanceText: pctText([pct], net),
    tieText: "Ties share the position", complete,
  };
}

export function scoreScramble(gameId: string, cfg: any, cards: GameCards, hcps: Handicaps, size: number): GameResult {
  const holes = cards.holes;
  const teams = teamsOf(cards, size);
  if (!teams.length) return failed(gameId, "low", "Add golfers to form a team.");
  const net = cfg.competition !== "gross";
  const pcts: number[] = Array.isArray(cfg.allowance) && cfg.allowance.length ? cfg.allowance.map(Number) : size === 4 ? [25, 20, 15, 10] : [35, 15];
  const ts = cards.extra?.teamScores || {};
  const playing: Record<string, number> = {};
  let complete = true;
  const rows: ResultRow[] = teams.map((t, k) => {
    const team = net ? roundWHS(teamHandicapU(t.map((p) => Number(hcps[p] ?? 0)), pcts)) : 0;
    playing[`t${k}`] = team;
    const sm = strokeMap(team, holes);
    let thru = 0, tot = 0, par = 0;
    for (const h of holes) {
      const g = Number(ts[String(k)]?.[h.num]);
      if (!Number.isInteger(g) || g < 1) { complete = false; continue; }
      thru++; par += h.par; tot += g - (sm[h.num] || 0);
    }
    return { key: `t${k}`, name: teamLabel(cards, t), members: t, value: tot - par, display: thru ? fmtToPar(tot - par) : "\u2013", detail: `Thru ${thru === holes.length ? "F" : thru}${net ? ` · team handicap ${team}` : ""}`, thru, pos: null, posLabel: "", provisional: net && t.some((p) => hcps[p] == null) };
  });
  return { gameId, ok: true, better: "low", rows: rankRows(rows, "low"), playing, allowanceText: net ? pctText(pcts, true) : "Gross: no handicap strokes", tieText: "Ties share the position", complete };
}
