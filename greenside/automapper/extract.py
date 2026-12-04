"""Turn per-tile green probabilities into deduplicated, georeferenced green features.

Steps: threshold the green channel -> vectorise to polygons (in the tile's projected CRS) -> keep
plausible greens (area filter) -> attach a confidence (mean prob inside) -> merge polygons that overlap
or whose centres are within a few metres across overlapping tiles. Output polygons are in the raster's
projected CRS (metres); centres are also given in WGS84 lon/lat for export.
"""
from __future__ import annotations
from dataclasses import dataclass, field
import numpy as np
import rasterio
from rasterio.features import shapes
from shapely.geometry import shape, Point
from shapely.ops import unary_union

from .segment import Segmenter, GREEN_CLASS
from .tiling import iter_tiles
from .geo import Crs

# A real putting green is roughly 250-900 m^2. Filter out specks and giant blobs.
MIN_GREEN_M2 = 120.0
MAX_GREEN_M2 = 3000.0


@dataclass
class GreenFeature:
    geom: object                 # shapely Polygon in projected CRS (metres)
    confidence: float
    centre_xy: tuple[float, float]
    centre_lonlat: tuple[float, float] = (0.0, 0.0)
    n_merged: int = 1
    tiles: list[tuple[int, int]] = field(default_factory=list)


def _polys_from_tile(prob_green: np.ndarray, transform, threshold: float):
    mask = (prob_green >= threshold).astype(np.uint8)
    if mask.sum() == 0:
        return []
    out = []
    for geom, val in shapes(mask, mask=mask.astype(bool), transform=transform):
        if val != 1:
            continue
        poly = shape(geom)
        if not poly.is_valid:
            poly = poly.buffer(0)
        if MIN_GREEN_M2 <= poly.area <= MAX_GREEN_M2:
            out.append(poly)
    return out


def _mean_prob_in(poly, prob_green, transform) -> float:
    # Sample the probability raster at the polygon centroid's pixel (cheap, robust confidence proxy).
    c = poly.centroid
    inv = ~transform
    col, row = inv * (c.x, c.y)
    r, cc = int(row), int(col)
    if 0 <= r < prob_green.shape[0] and 0 <= cc < prob_green.shape[1]:
        return float(prob_green[r, cc])
    return float(threshold_floor)


threshold_floor = 0.5


def extract_greens(raster_path: str, segmenter: Segmenter, *, epsg: int | None = None,
                   threshold: float = 0.5, tile: int = 512, overlap: int = 64,
                   merge_m: float = 10.0) -> list[GreenFeature]:
    with rasterio.open(raster_path) as src:
        epsg = epsg or (src.crs.to_epsg() if src.crs else 3857)
    raw: list[GreenFeature] = []
    for t in iter_tiles(raster_path, size=tile, overlap=overlap):
        probs = segmenter.predict(t.array)
        pg = probs[GREEN_CLASS]
        for poly in _polys_from_tile(pg, t.transform, threshold):
            conf = _mean_prob_in(poly, pg, t.transform)
            raw.append(GreenFeature(geom=poly, confidence=conf,
                                    centre_xy=(poly.centroid.x, poly.centroid.y),
                                    tiles=[(t.col_off, t.row_off)]))
    merged = _dedup(raw, merge_m=merge_m)
    crs = Crs(epsg)
    for f in merged:
        f.centre_lonlat = crs.to_wgs84(f.centre_xy[0], f.centre_xy[1])
    return merged


def _dedup(feats: list[GreenFeature], merge_m: float) -> list[GreenFeature]:
    """Union-merge features that overlap or whose centres are within merge_m (handles tile seams)."""
    used = [False] * len(feats)
    out: list[GreenFeature] = []
    for i, f in enumerate(feats):
        if used[i]:
            continue
        group = [f]
        used[i] = True
        changed = True
        while changed:
            changed = False
            for j, g in enumerate(feats):
                if used[j]:
                    continue
                if any(gg.geom.intersects(g.geom) or Point(gg.centre_xy).distance(Point(g.centre_xy)) <= merge_m
                       for gg in group):
                    group.append(g); used[j] = True; changed = True
        geom = unary_union([g.geom for g in group])
        if geom.geom_type == "MultiPolygon":
            geom = max(geom.geoms, key=lambda p: p.area)
        conf = max(g.confidence for g in group)
        tiles = sorted({tt for g in group for tt in g.tiles})
        out.append(GreenFeature(geom=geom, confidence=conf,
                                centre_xy=(geom.centroid.x, geom.centroid.y),
                                n_merged=len(group), tiles=tiles))
    return out
