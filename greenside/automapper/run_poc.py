"""Orchestrate one course through the greens-only PoC and print/return metrics.

Usage (offline/synthetic, no imagery or weights needed):
    python -m automapper.run_poc --synthetic --out automapper/out

Usage (real, where network + a LICENSED model are available):
    python -m automapper.run_poc --bbox minlon minlat maxlon maxlat --weights <dir> --license-ok \
        --reference reference_greens.geojson --epsg 32616 --out automapper/out

Nothing here writes to the GSS catalog. Real NAIP is pulled from Planetary Computer (free, no key).
"""
from __future__ import annotations
import argparse, json, os, time, tracemalloc

from .segment import SyntheticSegmenter
from .extract import extract_greens
from .evaluate import evaluate
from .export import to_geojson, overlay_png


def run(raster_path: str, segmenter, epsg: int, reference_xy, out_dir: str, course_id: str = "poc"):
    os.makedirs(out_dir, exist_ok=True)
    tracemalloc.start()
    t0 = time.time()
    greens = extract_greens(raster_path, segmenter, epsg=epsg)
    runtime = time.time() - t0
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    res = evaluate(greens, reference_xy)
    res.runtime_s = round(runtime, 3)
    res.peak_mem_mb = round(peak / 1e6, 1)

    gj = os.path.join(out_dir, f"{course_id}_greens.geojson")
    png = os.path.join(out_dir, f"{course_id}_overlay.png")
    to_geojson(greens, epsg, gj, course_id=course_id)
    overlay_png(raster_path, greens, reference_xy, png, title=f"AutoMapper — {course_id}")
    with open(os.path.join(out_dir, f"{course_id}_metrics.json"), "w") as f:
        json.dump(res.as_dict(), f, indent=2)
    return greens, res


def _synthetic(out_dir: str):
    from .naip import synthetic_course
    os.makedirs(out_dir, exist_ok=True)
    tif = os.path.join(out_dir, "synthetic_course.tif")
    meta = synthetic_course(tif)
    seg = SyntheticSegmenter()
    greens, res = run(tif, seg, meta["epsg"], meta["truth_centres_m"], out_dir, course_id="synthetic")
    print(json.dumps(res.as_dict(), indent=2))
    return res


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--synthetic", action="store_true")
    ap.add_argument("--out", default="automapper/out")
    args, _ = ap.parse_known_args()
    if args.synthetic:
        _synthetic(args.out)
    else:
        raise SystemExit("Real-imagery mode needs --bbox, a LICENSED --weights dir, and --license-ok. "
                         "See README; this harness refuses to run Ariad weights without permission.")
