# AutoMapper — greens-only PoC harness (research, offline)

A **model-independent** evaluation harness for automatically detecting golf **green** geometry from
4-band NAIP aerial imagery, then measuring how good the detections are. This is the first milestone of
the AutoMapper research direction (see Issue #1). It is **offline research only** — it writes nothing to
the GSS course catalog and makes no production changes.

## What it does

```
NAIP 4-band raster  →  overlapping 512px tiles  →  segmenter.predict (per-class probs)
     →  green polygons (vectorised, area-filtered)  →  pixel→projected→WGS84
     →  cross-tile dedup (seam greens merged)  →  confidence  →  GeoJSON + overlay PNG + metrics
```

Output GeoJSON is shaped to match the GSS endpoint model: each green carries a WGS84 centre, a
confidence, and `provenance: "ai"`, `staged: true`, `published: false` — so it can later be staged
*below* crowd/verified contributions in the same per-endpoint store. Holes are left **unnumbered**
(`hole: null`) — numbering is a separate routing step, deliberately not done here.

## Run it (offline, no imagery rights, no model weights)

```bash
python -m automapper.test_synthetic      # end-to-end self-test (6 checks)
python -m automapper.run_poc --synthetic --out automapper/out   # writes geojson + overlay + metrics
```

The synthetic path generates a georeferenced 4-band course with known green centres (one straddling a
tile seam) and a stand-in `SyntheticSegmenter`, so the whole pipeline is exercised and scored without
any imagery or model.

## Real imagery / real model

- **Imagery:** `naip.stac_search` / `coverage_from_items` query Microsoft Planetary Computer's free NAIP
  STAC collection (no key, no recurring cost) for a course bbox and report resolution/vintage/bands.
  Requires outbound network to `planetarycomputer.microsoft.com` (blocked in some sandboxes).
- **Model:** `segment.AriadSegmenter` wires the real `ariadgolf/golf-course-segmentation` model
  (U-Net/ResNet-34, bands R,G,B,NIR, 512px @ 0.6 m, class 1 = green, exact normalization from its card).
  It **refuses to run** unless constructed with `license_ok=True`, because the published weights carry
  **no usage grant**. Do not set that flag until written permission from Ariad is on file. Any other
  model can be dropped in by implementing the one-method `Segmenter` protocol.

## Modules

| file | role |
|---|---|
| `naip.py` | STAC search + coverage report; synthetic 4-band course generator |
| `tiling.py` | overlapping-tile iterator with per-tile transforms |
| `segment.py` | `Segmenter` protocol; `SyntheticSegmenter`; license-gated `AriadSegmenter` |
| `extract.py` | mask→polygons→centres→confidence→cross-tile dedup |
| `evaluate.py` | precision/recall, polygon IoU, centre error (median/p95/%≤5yd), runtime/mem |
| `export.py` | GeoJSON (GSS-shaped) + review overlay PNG |
| `run_poc.py` | orchestrator |
| `test_synthetic.py` | end-to-end self-test |

## Status

Pipeline validated on synthetic data (recall 1.0, 0 false positives, median centre error ~0.5 yd, seam
green correctly merged). Real-imagery evaluation on Wanaki and Sage Run is **pending** (a) Ariad license
clarification and (b) network access to NAIP, neither of which is available in the build sandbox.
