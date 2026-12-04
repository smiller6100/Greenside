"""Evaluate detected greens against independently-reviewed reference geometry.

Metrics (per the review): green object precision/recall, false-positive count, polygon IoU for matched
pairs, median & 95th-percentile centre error in YARDS, and the share of centres within five yards.
Matching is greedy by centre distance with an IoU gate when reference polygons are available, else by a
distance gate. Scorecard yardages are NOT used as ground truth here — only reviewed coordinates are.
"""
from __future__ import annotations
from dataclasses import dataclass, asdict
import numpy as np
from shapely.geometry import Point

from .geo import yards_between_xy


@dataclass
class EvalResult:
    n_detected: int
    n_reference: int
    true_positives: int
    false_positives: int
    false_negatives: int
    precision: float
    recall: float
    median_centre_err_yd: float | None
    p95_centre_err_yd: float | None
    pct_within_5yd: float | None
    mean_iou: float | None
    runtime_s: float | None = None
    peak_mem_mb: float | None = None

    def as_dict(self):
        return asdict(self)


def _iou(a, b) -> float:
    if a is None or b is None:
        return float("nan")
    inter = a.intersection(b).area
    union = a.union(b).area
    return inter / union if union > 0 else 0.0


def evaluate(detected, reference_centres_xy, *, reference_polys=None,
             match_yd: float = 10.0, iou_gate: float = 0.3) -> EvalResult:
    """detected: list[GreenFeature]; reference_centres_xy: list[(x,y)] in the same projected CRS.

    reference_polys (optional, same CRS) enables real polygon IoU; otherwise IoU is left as None.
    """
    det = list(detected)
    ref_pts = list(reference_centres_xy)
    matched_det, matched_ref = set(), set()
    pairs = []
    # Greedy nearest-centre matching.
    cand = []
    for di, d in enumerate(det):
        for ri, rp in enumerate(ref_pts):
            dist_yd = yards_between_xy(d.centre_xy, rp)
            if dist_yd <= match_yd:
                cand.append((dist_yd, di, ri))
    for dist_yd, di, ri in sorted(cand):
        if di in matched_det or ri in matched_ref:
            continue
        if reference_polys is not None:
            if _iou(det[di].geom, reference_polys[ri]) < iou_gate:
                continue
        matched_det.add(di); matched_ref.add(ri); pairs.append((di, ri, dist_yd))

    tp = len(pairs)
    fp = len(det) - tp
    fn = len(ref_pts) - tp
    precision = tp / len(det) if det else 0.0
    recall = tp / len(ref_pts) if ref_pts else 0.0

    errs = sorted(d for (_, _, d) in pairs)
    if errs:
        median = float(np.median(errs))
        p95 = float(np.percentile(errs, 95))
        within5 = 100.0 * sum(1 for e in errs if e <= 5.0) / len(errs)
    else:
        median = p95 = within5 = None

    if reference_polys is not None and pairs:
        ious = [_iou(det[di].geom, reference_polys[ri]) for (di, ri, _) in pairs]
        mean_iou = float(np.mean(ious))
    else:
        mean_iou = None

    return EvalResult(n_detected=len(det), n_reference=len(ref_pts), true_positives=tp,
                      false_positives=fp, false_negatives=fn, precision=precision, recall=recall,
                      median_centre_err_yd=median, p95_centre_err_yd=p95, pct_within_5yd=within5,
                      mean_iou=mean_iou)
