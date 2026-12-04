"""NAIP 4-band imagery acquisition for the AutoMapper harness.

Two paths:
  * `stac_search` / `fetch_window` — the REAL path: query Microsoft Planetary Computer's free NAIP STAC
    collection for a course bounding box, report resolution/vintage, and window-read a 4-band
    (R,G,B,NIR) GeoTIFF. Requires outbound network to planetarycomputer.microsoft.com (blocked in some
    sandboxes). No API key, no recurring cost.
  * `synthetic_course` — the OFFLINE path used to develop/test the harness without any imagery or model
    weights: writes a georeferenced 4-band GeoTIFF with planted "greens" and returns their true centres.

The real path is intentionally thin and dependency-light (requests only) so it runs wherever the
network is open; the heavy pipeline downstream is imagery-source-agnostic.
"""
from __future__ import annotations
from dataclasses import dataclass
import json
import numpy as np
import rasterio
from rasterio.transform import from_origin

PC_STAC = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
NAIP_COLLECTION = "naip"


@dataclass
class Coverage:
    """What imagery is actually available for a course — the honest input to the greens vs tees call."""
    found: int
    gsd_m: float | None          # ground sample distance in metres (0.6 or 0.3 for NAIP)
    vintage: str | None          # acquisition date of the best item
    bands: int | None            # 4 means RGBN (NIR present)
    note: str = ""


def stac_search(bbox: tuple[float, float, float, float], datetime_range: str | None = None) -> list[dict]:
    """POST a bbox search to Planetary Computer's NAIP collection. bbox is (minlon,minlat,maxlon,maxlat).

    Returns the raw STAC items. Raises on network failure so callers can fall back / report the block.
    """
    import requests  # local import: the offline path must not require it
    body: dict = {"collections": [NAIP_COLLECTION], "bbox": list(bbox), "limit": 50}
    if datetime_range:
        body["datetime"] = datetime_range
    r = requests.post(PC_STAC, json=body, timeout=30)
    r.raise_for_status()
    return r.json().get("features", [])


def coverage_from_items(items: list[dict]) -> Coverage:
    """Summarise resolution / vintage / band count from STAC items (newest, finest first)."""
    if not items:
        return Coverage(found=0, gsd_m=None, vintage=None, bands=None, note="no NAIP items for bbox")
    best = None
    for it in items:
        p = it.get("properties", {})
        gsd = p.get("gsd") or p.get("naip:gsd")
        dt = p.get("datetime") or p.get("naip:year")
        eo = p.get("eo:bands") or []
        bands = len(eo) if eo else (4 if "image" in it.get("assets", {}) else None)
        cand = {"gsd": gsd, "dt": dt, "bands": bands}
        if best is None or (gsd is not None and best["gsd"] is not None and gsd < best["gsd"]):
            best = cand
    return Coverage(found=len(items), gsd_m=best["gsd"], vintage=str(best["dt"]), bands=best["bands"],
                    note="NIR present" if (best["bands"] or 0) >= 4 else "verify NIR band")


def synthetic_course(path: str, *, epsg: int = 32616, gsd_m: float = 0.6,
                     width_px: int = 1400, height_px: int = 1100,
                     green_centres_m: list[tuple[float, float]] | None = None,
                     green_radius_m: float = 11.0, seed: int = 7) -> dict:
    """Write a georeferenced 4-band uint8 GeoTIFF with planted greens; return ground truth.

    Greens are planted as circular patches with a distinctive turf signature (high green reflectance,
    moderate NIR) against a noisy rough/tree background. This is ONLY for exercising the pipeline — it is
    not a model and makes no claim about real turf spectra.
    """
    rng = np.random.default_rng(seed)
    # Origin (top-left) in the projected CRS. Arbitrary but fixed so tests are deterministic.
    x0, y0 = 500000.0, 4800000.0
    transform = from_origin(x0, y0, gsd_m, gsd_m)

    if green_centres_m is None:
        # Default scene: a few greens, including one deliberately straddling a 512px tile seam at x~512.
        green_centres_m = [
            (x0 + 300 * gsd_m, y0 - 250 * gsd_m),
            (x0 + 512 * gsd_m, y0 - 600 * gsd_m),   # straddles the first vertical tile boundary
            (x0 + 900 * gsd_m, y0 - 300 * gsd_m),
            (x0 + 1100 * gsd_m, y0 - 820 * gsd_m),
            (x0 + 420 * gsd_m, y0 - 950 * gsd_m),
        ]

    # Background: rough/trees/cart paths — NOT pure green (red ~ green), so it stays well below the
    # putting-green signature. Noisy NIR. This keeps greens separable without a real model.
    r = rng.integers(70, 120, (height_px, width_px), dtype=np.int16)
    g = rng.integers(75, 120, (height_px, width_px), dtype=np.int16)
    b = rng.integers(55, 95, (height_px, width_px), dtype=np.int16)
    n = rng.integers(110, 190, (height_px, width_px), dtype=np.int16)

    ys, xs = np.mgrid[0:height_px, 0:width_px]
    rad_px = green_radius_m / gsd_m
    truth = []
    for (cx_m, cy_m) in green_centres_m:
        col = (cx_m - x0) / gsd_m
        row = (y0 - cy_m) / gsd_m
        disk = (xs - col) ** 2 + (ys - row) ** 2 <= rad_px ** 2
        # Planted putting-green signature: bright uniform green, low-ish blue, moderate NIR.
        r[disk] = 70 + rng.integers(-5, 6)
        g[disk] = 165 + rng.integers(-5, 6)
        b[disk] = 60 + rng.integers(-5, 6)
        n[disk] = 150 + rng.integers(-5, 6)
        truth.append({"x": cx_m, "y": cy_m, "col": float(col), "row": float(row)})

    stack = np.clip(np.stack([r, g, b, n]), 0, 255).astype(np.uint8)
    profile = {"driver": "GTiff", "height": height_px, "width": width_px, "count": 4,
               "dtype": "uint8", "crs": f"EPSG:{epsg}", "transform": transform}
    with rasterio.open(path, "w", **profile) as dst:
        dst.write(stack)
        dst.descriptions = ("red", "green", "blue", "nir")

    meta = {"path": path, "epsg": epsg, "gsd_m": gsd_m, "green_radius_m": green_radius_m,
            "truth_centres_m": [(t["x"], t["y"]) for t in truth]}
    with open(path + ".truth.json", "w") as f:
        json.dump(meta, f, indent=2)
    return meta
