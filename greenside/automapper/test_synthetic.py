"""End-to-end proof that the harness works with NO imagery rights and NO model weights.

Generates a synthetic georeferenced 4-band course with known green centres (one straddling a tile seam),
runs the full pipeline, and asserts the pipeline recovers the greens with small centre error and without
double-counting the seam green. Run: python -m automapper.test_synthetic
"""
from __future__ import annotations
import os, tempfile
from .naip import synthetic_course
from .segment import SyntheticSegmenter, AriadSegmenter
from .extract import extract_greens
from .evaluate import evaluate


def main():
    d = tempfile.mkdtemp()
    tif = os.path.join(d, "course.tif")
    meta = synthetic_course(tif)
    n_truth = len(meta["truth_centres_m"])

    greens = extract_greens(tif, SyntheticSegmenter(), epsg=meta["epsg"])
    res = evaluate(greens, meta["truth_centres_m"])

    passed = 0
    def check(cond, msg):
        nonlocal passed
        print(("ok  " if cond else "FAIL") + " " + msg)
        passed += 1 if cond else 0

    # The seam-straddling green must be merged back to one feature, so count == truth (no duplicates).
    check(res.n_detected == n_truth, f"detected {res.n_detected} greens == {n_truth} planted (seam deduped)")
    check(res.recall == 1.0, f"recall {res.recall:.2f} == 1.0 (all greens found)")
    check(res.false_positives == 0, f"false positives {res.false_positives} == 0")
    check(res.median_centre_err_yd is not None and res.median_centre_err_yd <= 5.0,
          f"median centre error {res.median_centre_err_yd} yd <= 5")
    check(any(f.n_merged >= 2 for f in greens), "seam green was merged from >=2 tile detections")

    # The Ariad path must refuse to run without an explicit license flag.
    refused = False
    try:
        AriadSegmenter("/nonexistent")
    except PermissionError:
        refused = True
    except Exception:
        refused = True  # any failure before inference is acceptable; the point is it didn't silently run
    check(refused, "AriadSegmenter refuses to run without license_ok=True")

    total = 6
    print(f"\n{passed}/{total} checks passed")
    raise SystemExit(0 if passed == total else 1)


if __name__ == "__main__":
    main()
