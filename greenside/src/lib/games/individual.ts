// GAMES9 — individual games: gross / net stroke play, Stableford, Modified Stableford, Quota, Chicago, Par/Bogey,
// Maximum Score. PURE. Every game here needs only the golfers' stroke scores.
//
// Rules implemented (hole metric from gross g, par p, strokes received s on the hole):
//   stroke         gross: g; net: g - s. Ranked by total to par (lowest first).
//   stableford     points = max(0, 2 + p - (g - s)) (net) or max(0, 2 + p - g) (gross): 0 for net double bogey or
//                  worse, 1 bogey, 2 par, 3 birdie, 4 eagle, 5 albatross. Most points wins.
//   modified       Modified Stableford: points from a configurable table by (g - s) - p:
//                  albatross or better / eagle / birdie / par / bogey / double bogey or worse.
//                  Default table (the widely used professional table): +8 / +5 / +2 / 0 / -1 / -3.
//   quota          Quota points from GROSS score vs par (default bogey 1, par 2, birdie 4, eagle or better 8, double
//                  bogey or worse 0; configurable). Quota = base x holes/18 - Playing Handicap (base 36 or 39).
//                  Result = points - quota (higher wins). While the round is in progress the quota is prorated by
//                  holes played so the live order is meaningful; the final result uses the whole quota.
//   chicago        Quota with base 39 and the standard table (the everyday "Chicago" format: golf.ts chicagoPts).
//   par-bogey      Each hole against par with net strokes: better than par = +1 (won), par = 0 (halved), worse = -1
//                  (lost). Result "2 up" / "All square" / "3 down"; highest wins.
//   max-score      Stroke play with a per-hole maximum: the gross score on a hole is capped (net double bogey = par +
//                  2 + strokes received; par + 3; double par; or a fixed 8 / 10), then net = capped - strokes.
// Ties: "share" (tied golfers share the position) or "cardoff" (compare the last 9, 6, 3 and final hole of the card
// on the same hole metric; still tied -> shared). Card-off uses per-hole net values (the strokes received on those
// holes), not the 1/2, 1/3, 1/6 handicap fractions some committees use — stated with the result.
import { type GameCards, type Handicaps, type GameResult, type ResultRow, holeVal, playingHcp, strokeMap, holesOf, rankRows, fmtToPar, fmtPts, fmtSigned, pctText, failed } from "./core.ts";

export type IndividualKind = "stroke" | "stableford" | "modified" | "quota" | "chicago" | "par-bogey" | "max-score";
export const MOD_TABLE_DEFAULT = { albatross: 8, eagle: 5, birdie: 2, par: 0, bogey: -1, double: -3 };
export const QUOTA_TABLE_DEFAULT = { eagle: 8, birdie: 4, par: 2, bogey: 1, double: 0 };

function capOf(cap: string, par: number, s: number): number {
  if (cap === "par3") return par + 3;
  if (cap === "dpar") return par * 2;
  if (cap === "f8") return 8;
  if (cap === "f10") return 10;
  return par + 2 + s; // net double bogey
}
const relRow = (rel: number, t: any) => (rel <= -3 ? t.albatross : rel === -2 ? t.eagle : rel === -1 ? t.birdie : rel === 0 ? t.par : rel === 1 ? t.bogey : t.double);
const quotaRow = (rel: number, t: any) => (rel <= -2 ? t.eagle : rel === -1 ? t.birdie : rel === 0 ? t.par : rel === 1 ? t.bogey : t.double);

export function scoreIndividual(gameId: string, kind: IndividualKind, cfg: any, cards: GameCards, hcps: Handicaps): GameResult {
  const holes = cards.holes || [];
  const better: "low" | "high" = kind === "stroke" || kind === "max-score" ? "low" : "high";
  if (!holes.length) return failed(gameId, better, "No holes on the card.");
  if (!cards.players?.length) return failed(gameId, better, "Add at least one golfer.");
  const quotaLike = kind === "quota" || kind === "chicago";
  const net = quotaLike || cfg.competition !== "gross";
  const pct = Array.isArray(cfg.allowance) && cfg.allowance.length ? Number(cfg.allowance[0]) : 100;
  const playing: Record<string, number> = {};
  const perHole: Record<string, number[]> = {};
  let complete = true;
  const rows: ResultRow[] = cards.players.map((p) => {
    const ph = net ? playingHcp(hcps[p.id], pct) : 0;
    playing[p.id] = ph;
    const own = holesOf(cards, p.id); // this golfer's own par and stroke index (tee / category)
    const sm = strokeMap(ph, own);
    let thru = 0, gross = 0, netT = 0, par = 0, pts = 0;
    const metric: number[] = [];
    for (const h of own) {
      const g = holeVal(cards, p.id, h.num);
      if (g == null) { complete = false; continue; }
      const s = sm[h.num] || 0;
      thru++; gross += g; par += h.par;
      let m = 0;
      if (kind === "stroke") { m = g - s; netT += m; m = (net ? g - s : g); }
      else if (kind === "max-score") { const gc = Math.min(g, capOf(cfg.cap, h.par, s)); m = net ? gc - s : gc; netT += m; }
      else if (kind === "stableford") m = Math.max(0, 2 + h.par - (net ? g - s : g));
      else if (kind === "modified") m = Number(relRow((net ? g - s : g) - h.par, cfg.table || MOD_TABLE_DEFAULT)) || 0;
      else if (quotaLike) m = Number(quotaRow(g - h.par, cfg.table || QUOTA_TABLE_DEFAULT)) || 0;
      else if (kind === "par-bogey") { const rel = (net ? g - s : g) - h.par; m = rel < 0 ? 1 : rel > 0 ? -1 : 0; }
      if (kind !== "stroke" && kind !== "max-score") pts += m;
      metric.push(m);
    }
    perHole[p.id] = metric;
    const provisional = net && hcps[p.id] == null;
    let value = 0, display = "\u2013", detail = `Thru ${thru === holes.length ? "F" : thru}`;
    if (kind === "stroke") {
      value = (net ? netT : gross) - par;
      display = thru ? fmtToPar(value) : "\u2013";
      if (thru) detail = `${net ? `Net ${netT} · ` : ""}Gross ${gross} · ${detail}`;
    } else if (kind === "max-score") {
      value = netT - par;
      display = thru ? fmtToPar(value) : "\u2013";
      if (thru) detail = `${net ? "Net" : "Gross"} ${netT} after maximums · ${detail}`;
    } else if (quotaLike) {
      const base = kind === "chicago" ? 39 : Number(cfg.base) === 39 ? 39 : 36;
      const quota = base * holes.length / 18 - ph;
      const live = thru === holes.length ? quota : quota * thru / holes.length;
      value = Math.round((pts - live) * 10) / 10;
      display = thru ? fmtSigned(value) : "\u2013";
      detail = `${pts} pts · quota ${fmtPts(Math.round(quota * 10) / 10)} · ${detail}`;
    } else if (kind === "par-bogey") {
      value = pts;
      display = !thru ? "\u2013" : pts > 0 ? `${pts} up` : pts < 0 ? `${-pts} down` : "All square";
    } else {
      value = pts;
      display = thru ? `${fmtPts(pts)} pts` : "\u2013";
    }
    if (net && thru) detail += ` · PH ${ph < 0 ? `+${-ph}` : ph}`;
    return { key: p.id, name: p.name, value, display, detail, thru, pos: null, posLabel: "", provisional };
  });
  const cardoff = cfg.tieBreak === "cardoff";
  const tieKey = cardoff ? (r: ResultRow) => { const m = perHole[r.key] || []; return [9, 6, 3, 1].map((k) => m.slice(-k).reduce((a, b) => a + b, 0)); } : undefined;
  const ranked = rankRows(rows, better, tieKey);
  return {
    gameId, ok: true, better, rows: ranked, playing,
    allowanceText: quotaLike ? `Quota uses ${pct}% of Course Handicap` : pctText([pct], net),
    tieText: cardoff ? "Ties: card-off on the last 9, 6, 3 and final hole (hole-by-hole net values), then shared" : "Ties share the position",
    complete,
  };
}
