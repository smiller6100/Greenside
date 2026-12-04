"""Hole numbering / routing engine — assign detected greens+tees to hole numbers 1..H.

This is the part that answers "which green is hole 1?" It is pure constraint optimization (OR-Tools
CP-SAT) over detected geometry + the scorecard — NOT a GPU/vision job. The scorecard is the anchor:
each hole's straight-line tee->green distance should fit that hole's card yardage (dogleg-aware: the
straight line runs SHORTER than the card, never meaningfully longer), and consecutive holes should
connect (hole h's green sits near hole h+1's tee). Holes that can't be placed confidently are left
UNNUMBERED rather than guessed, matching the coverage-first / don't-publish-a-wrong-number rule.

Inputs are in a projected CRS (metres). Nothing here touches imagery, the network, or the catalog.
"""
from __future__ import annotations
from dataclasses import dataclass, field
import math
from ortools.sat.python import cp_model

M_PER_YD = 0.9144


def _d(a, b) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


@dataclass
class HoleResult:
    hole: int
    tee_idx: int | None
    green_idx: int | None
    dist_yd: float | None
    card_yd: float
    confidence: float
    flag: str = ""   # "" ok, "unnumbered" held, "uncertain" published-but-check


@dataclass
class RoutingResult:
    holes: list[HoleResult]
    assigned: int
    status: str
    def numbered_pct(self) -> float:
        return 100.0 * self.assigned / len(self.holes) if self.holes else 0.0


def number_holes(greens, tees, scorecard, *, clubhouse=None, nine_boundaries=(9,),
                 clubhouse_weight: float = 0.8,
                 ylo: float = 0.55, yhi: float = 1.12, conn_weight: float = 0.6,
                 unassigned_cost: float = 600.0, max_cand_per_hole: int = 14,
                 time_limit: float = 12.0) -> RoutingResult:
    """greens/tees: list[(x,y)] metres. scorecard: list of {num,par,yards}. Returns per-hole assignment."""
    H = len(scorecard)
    yards_m = [h["yards"] * M_PER_YD for h in scorecard]

    # Candidate (tee,green) pairs per hole, pre-filtered by a dogleg-aware yardage window.
    cand: list[list[tuple[int, int, float, float]]] = [[] for _ in range(H)]
    for h in range(H):
        ym = yards_m[h]
        for i, t in enumerate(tees):
            for j, g in enumerate(greens):
                d = _d(t, g)
                if ylo * ym <= d <= yhi * ym:
                    diff = d - ym                      # straight-line minus card
                    cost = (-diff) if diff < 0 else diff * 2.0  # overshoot (map longer than card) penalised 2x
                    cand[h].append((i, j, d, cost))
        # Keep only the best-fitting pairs per hole to bound the model (drops clearly-worse yardage fits).
        cand[h].sort(key=lambda c: c[3])
        cand[h] = cand[h][:max_cand_per_hole]

    model = cp_model.CpModel()
    x: dict = {}
    u: list = []  # per-hole "leave unnumbered" escape so a hard hole is held, not forced
    for h in range(H):
        for k in range(len(cand[h])):
            x[(h, k)] = model.NewBoolVar(f"x_{h}_{k}")
        uh = model.NewBoolVar(f"u_{h}")
        u.append(uh)
        model.Add(sum(x[(h, k)] for k in range(len(cand[h]))) + uh == 1)

    # Each green and each tee used at most once across all holes.
    for j in range(len(greens)):
        terms = [x[(h, k)] for h in range(H) for k, (i, jj, _, _) in enumerate(cand[h]) if jj == j]
        if terms:
            model.Add(sum(terms) <= 1)
    for i in range(len(tees)):
        terms = [x[(h, k)] for h in range(H) for k, (ii, jj, _, _) in enumerate(cand[h]) if ii == i]
        if terms:
            model.Add(sum(terms) <= 1)

    obj = []
    for h in range(H):
        for k, (i, j, d, c) in enumerate(cand[h]):
            obj.append(int(round(c)) * x[(h, k)])
        obj.append(int(round(unassigned_cost)) * u[h])

    # Connectivity: consecutive holes should connect green[h] -> tee[h+1]. Skipped across a nine
    # boundary (e.g. 9->10), where play returns to the clubhouse instead of walking to the next tee.
    for h in range(H - 1):
        if (h + 1) in nine_boundaries:   # hole number h+1 ends a nine -> no walk to the next tee
            continue
        for k, (i1, j1, _, _) in enumerate(cand[h]):
            for l, (i2, j2, _, _) in enumerate(cand[h + 1]):
                cm = _d(greens[j1], tees[i2])
                y = model.NewBoolVar(f"y_{h}_{k}_{l}")
                model.Add(y <= x[(h, k)])
                model.Add(y <= x[(h + 1, l)])
                model.Add(y >= x[(h, k)] + x[(h + 1, l)] - 1)
                obj.append(int(round(cm * conn_weight)) * y)

    # Clubhouse signal: nines START near the clubhouse (hole 1 and each boundary+1 tee) and END near it
    # (each boundary and the last hole green). A cheap, strong prior for the returning-nine seams.
    if clubhouse is not None:
        nine_starts = {1} | {b + 1 for b in nine_boundaries}
        nine_ends = set(nine_boundaries) | {H}
        for h in range(H):
            num = scorecard[h]["num"]
            for k, (i, j, _, _) in enumerate(cand[h]):
                if num in nine_starts:
                    obj.append(int(round(_d(tees[i], clubhouse) * clubhouse_weight)) * x[(h, k)])
                if num in nine_ends:
                    obj.append(int(round(_d(greens[j], clubhouse) * clubhouse_weight)) * x[(h, k)])

    model.Minimize(sum(obj))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = time_limit
    solver.parameters.num_search_workers = 8
    st = solver.Solve(model)
    status = {cp_model.OPTIMAL: "optimal", cp_model.FEASIBLE: "feasible"}.get(st, "infeasible")

    results: list[HoleResult] = []
    assigned = 0
    for h in range(H):
        card = scorecard[h]["yards"]
        chosen = None
        if status in ("optimal", "feasible"):
            for k, (i, j, d, c) in enumerate(cand[h]):
                if solver.Value(x[(h, k)]) == 1:
                    chosen = (i, j, d)
                    break
        if chosen is None:
            results.append(HoleResult(hole=scorecard[h]["num"], tee_idx=None, green_idx=None,
                                      dist_yd=None, card_yd=card, confidence=0.0, flag="unnumbered"))
            continue
        i, j, d = chosen
        dist_yd = d / M_PER_YD
        # Confidence: yardage fit × ambiguity penalty. Ambiguity = how many OTHER plausible pairs could
        # have been this hole at a tight yardage tolerance (competing explanations lower confidence).
        yfit = max(0.0, 1.0 - abs(dist_yd - card) / (0.25 * card))
        competitors = 0
        for hk in range(H):
            for (ii, jj, dd, _) in cand[hk]:
                if (ii, jj) != (i, j) and abs(dd / M_PER_YD - card) <= 0.06 * card:
                    competitors += 1
        conf = round(yfit / (1.0 + 0.6 * competitors), 3)
        flag = "" if conf >= 0.6 else "uncertain"
        assigned += 1
        results.append(HoleResult(hole=scorecard[h]["num"], tee_idx=i, green_idx=j,
                                   dist_yd=round(dist_yd, 1), card_yd=card, confidence=conf, flag=flag))
    return RoutingResult(holes=results, assigned=assigned, status=status)
