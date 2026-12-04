"""Outputs: a GeoJSON of detected greens (lon/lat) and a visual overlay PNG for human review.

The GeoJSON is deliberately shaped to match the GSS endpoint model: each green carries a WGS84 centre,
a confidence, and provenance "ai" so it can later be staged into the same per-endpoint store that crowd
and verified contributions use — below them in merge priority. Nothing here writes to the catalog.
"""
from __future__ import annotations
import json
import numpy as np
import rasterio
from pyproj import Transformer

from .geo import Crs


def to_geojson(detected, epsg: int, path: str, *, course_id: str = "poc") -> dict:
    feats = []
    crs = Crs(epsg)
    t = Transformer.from_crs(f"EPSG:{epsg}", "EPSG:4326", always_xy=True)
    for i, f in enumerate(detected):
        ring = [list(t.transform(x, y)) for (x, y) in f.geom.exterior.coords]
        feats.append({
            "type": "Feature",
            "geometry": {"type": "Polygon", "coordinates": [ring]},
            "properties": {
                "course_id": course_id, "feature": "green", "hole": None,  # unnumbered by design
                "centre": list(f.centre_lonlat), "confidence": round(float(f.confidence), 3),
                "provenance": "ai", "n_merged": f.n_merged, "staged": True, "published": False,
            },
        })
    fc = {"type": "FeatureCollection", "features": feats}
    with open(path, "w") as fp:
        json.dump(fc, fp, indent=2)
    return fc


def overlay_png(raster_path: str, detected, reference_xy, path: str, *, title: str = "AutoMapper greens"):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.patches import Polygon as MplPoly

    with rasterio.open(raster_path) as src:
        rgb = src.read([1, 2, 3]).transpose(1, 2, 0)
        tr = src.transform
    inv = ~tr

    fig, ax = plt.subplots(figsize=(9, 7), dpi=130)
    ax.imshow(rgb)
    for f in detected:
        px = [inv * (x, y) for (x, y) in f.geom.exterior.coords]
        ax.add_patch(MplPoly(px, closed=True, fill=False, edgecolor="#2ee06a", linewidth=2))
        cc = inv * (f.centre_xy[0], f.centre_xy[1])
        ax.plot(cc[0], cc[1], "o", color="#2ee06a", ms=5)
        ax.text(cc[0] + 6, cc[1], f"{f.confidence:.2f}", color="#2ee06a", fontsize=7, weight="bold")
    for (x, y) in (reference_xy or []):
        rc = inv * (x, y)
        ax.plot(rc[0], rc[1], "x", color="#ffd400", ms=9, mew=2.5)
    ax.set_title(title + "   (green = detected, yellow x = reference)", fontsize=10)
    ax.axis("off")
    fig.tight_layout()
    fig.savefig(path, bbox_inches="tight")
    plt.close(fig)
