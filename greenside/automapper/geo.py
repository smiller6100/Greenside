"""Coordinate + distance helpers for the AutoMapper PoC harness.

Everything geographic flows through here so the pixel->ground->WGS84 chain is in one place and
testable. We keep detections in the raster's projected CRS (metres) for area/IoU/centre math, and
convert to lon/lat only at the edges (GeoJSON export, geodesic distances).
"""
from __future__ import annotations
from dataclasses import dataclass
from pyproj import Transformer, Geod

_GEOD = Geod(ellps="WGS84")
M_TO_YD = 1.09361


@dataclass(frozen=True)
class Crs:
    """A projected CRS (metres) plus a cached transformer to WGS84 lon/lat."""
    epsg: int

    def to_wgs84(self, x: float, y: float) -> tuple[float, float]:
        t = Transformer.from_crs(f"EPSG:{self.epsg}", "EPSG:4326", always_xy=True)
        lon, lat = t.transform(x, y)
        return lon, lat


def yards_between_lonlat(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Geodesic distance in yards between two (lon, lat) points."""
    _, _, dist_m = _GEOD.inv(a[0], a[1], b[0], b[1])
    return dist_m * M_TO_YD


def yards_between_xy(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Planar distance in yards between two projected-metre points (same CRS)."""
    return ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5 * M_TO_YD
