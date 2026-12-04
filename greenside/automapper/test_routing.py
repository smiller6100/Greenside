"""Does the numbering engine recover a course's true 1..18 from only greens + tees + the scorecard?

Generates a known synthetic course (ground-truth routing), scrambles the green/tee lists, adds detection
noise, and checks how many holes the solver labels correctly — on a CLEAN course (distinct yardages,
good connectivity) and a HARD course (many identical-length holes, interleaved). Also ablates the
connectivity signal to show what the scorecard alone can and can't do. Pure CPU; run:
    python -m automapper.test_routing
"""
from __future__ import annotations
import math, random, statistics
from .routing import number_holes

M = 0.9144


def _gen_nine(rng, start, yards, kind):
    """A nine as a consistently-turning loop (returns roughly to the clubhouse). Returns tees, greens."""
    tees, greens = [], []
    x, y = start
    ang = rng.uniform(0, 2 * math.pi)
    for yd in yards:
        ym = yd * M
        tees.append((x, y))
        bend = rng.uniform(-0.3, 0.3)
        straight = ym * (1.0 - abs(bend) * 0.25)   # straight-line shorter than card on doglegs
        gx, gy = x + straight * math.cos(ang + bend), y + straight * math.sin(ang + bend)
        greens.append((gx, gy))
        ang += rng.uniform(0.40, 0.75)             # consistent turn -> the nine loops back near start
        walk = rng.uniform(20, 45)
        x, y = gx + walk * math.cos(ang), gy + walk * math.sin(ang)
    return tees, greens


def make_course(kind: str, seed: int, noise_m: float = 6.0):
    rng = random.Random(seed)
    clubhouse = (0.0, 0.0)
    if kind == "clean":
        yards = [380, 165, 520, 410, 350, 190, 440, 505, 400, 370, 155, 540, 420, 360, 205, 430, 495, 385]
    else:  # hard: many identical lengths AND the two nines overlap the same ground (greens near wrong tees)
        yards = [400, 175, 520, 400, 400, 175, 400, 520, 400, 400, 175, 520, 400, 400, 175, 400, 520, 400]
    pars = [3 if y < 230 else (5 if y > 470 else 4) for y in yards]
    scorecard = [{"num": h + 1, "par": pars[h], "yards": yards[h]} for h in range(18)]

    # Two returning nines, each starting near the clubhouse. On the hard course they share the same
    # patch of ground (overlap), so greens sit near non-consecutive tees — the real ambiguity.
    f_start = (rng.uniform(-25, 25), rng.uniform(-25, 25))
    b_start = (rng.uniform(-25, 25), rng.uniform(-25, 25)) if kind == "hard" else (rng.uniform(150, 220), rng.uniform(150, 220))
    tf, gf = _gen_nine(rng, f_start, yards[:9], kind)
    tb, gb = _gen_nine(rng, b_start, yards[9:], kind)
    tee_gt, green_gt = tf + tb, gf + gb

    # Scramble, add detection noise, and sprinkle a few SPURIOUS tee detections (false positives).
    perm_g = list(range(18)); rng.shuffle(perm_g)
    perm_t = list(range(18)); rng.shuffle(perm_t)
    jit = lambda p: (p[0] + rng.gauss(0, noise_m), p[1] + rng.gauss(0, noise_m))
    greens_in = [jit(green_gt[o]) for o in perm_g]
    tees_in = [jit(tee_gt[o]) for o in perm_t]
    allx = [p[0] for p in tee_gt + green_gt]; ally = [p[1] for p in tee_gt + green_gt]
    for _ in range(4):  # spurious tees the detector might emit
        tees_in.append((rng.uniform(min(allx), max(allx)), rng.uniform(min(ally), max(ally))))
    green_true_hole = {k: perm_g[k] for k in range(18)}  # greens_in[k] is truly hole perm_g[k] (0-based)
    return scorecard, greens_in, tees_in, green_true_hole, clubhouse


def score(kind: str, seeds, **kw):
    corrects, numbered_counts, flagged_errorcatch = [], [], []
    for s in seeds:
        sc, greens, tees, gth, clubhouse = make_course(kind, s)
        res = number_holes(greens, tees, sc, clubhouse=clubhouse, **kw)
        numbered = [hr for hr in res.holes if hr.green_idx is not None]
        correct = sum(1 for hr in numbered if gth[hr.green_idx] == hr.hole - 1)
        wrong = [hr for hr in numbered if gth[hr.green_idx] != hr.hole - 1]
        # did low-confidence flags / unnumbered catch the wrong ones?
        caught = sum(1 for hr in wrong if hr.flag in ("uncertain", "unnumbered"))
        corrects.append(correct)
        numbered_counts.append(len(numbered))
        flagged_errorcatch.append((len(wrong), caught))
    return corrects, numbered_counts, flagged_errorcatch


def main():
    seeds = list(range(1, 6))
    print(f"Numbering recovery (18 holes, scrambled + ~6m detection noise, {len(seeds)} courses each)\n")
    for kind in ("clean", "hard"):
        c, n, f = score(kind, seeds)
        c_full = score(kind, seeds, conn_weight=0.0)[0]  # ablation: scorecard yardage only, no connectivity
        tot_wrong = sum(w for w, _ in f); tot_caught = sum(cc for _, cc in f)
        print(f"  {kind.upper()} course:")
        print(f"    correct hole numbers (with connectivity):   {statistics.mean(c):.1f}/18  (range {min(c)}-{max(c)})")
        print(f"    correct hole numbers (scorecard only, no connectivity): {statistics.mean(c_full):.1f}/18")
        print(f"    holes numbered (rest held unnumbered):       {statistics.mean(n):.1f}/18")
        print(f"    of the wrong ones, flagged uncertain/held:   {tot_caught}/{tot_wrong}")
        print()
    print("Takeaway: the scorecard + connectivity recovers clean courses almost perfectly; hard\n"
          "(many identical-length, interleaved holes) is where it drops and leans on flags/holding.")


if __name__ == "__main__":
    main()
