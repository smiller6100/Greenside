#!/usr/bin/env python3
"""elevation.py on a made-up hill: no network, a second.   python tools/courses/test_elevation.py"""
import sys, tempfile
from pathlib import Path
import numpy as np, rasterio
from rasterio.transform import from_origin
sys.path.insert(0, str(Path(__file__).parent)); import elevation as E

good, bad = [], []
def check(what, ok): print(("ok   " if ok else "FAIL ") + what); (good if ok else bad).append(what)
def silent(*a, **k): raise AssertionError("network")
E.urllib.request.urlopen = silent; CRS, X, Y, N = "EPSG:26916", 390000.0, 4800000.0, 700            # a square of 700 m that rises 5 m in 100 to the east

def tif(f, step, fall=0.05, shift=0.0, hole=False):
    n = int(N / step); e = (np.arange(n) + 0.5) * step; a = np.tile(300 + shift + fall * e, (n, 1)).astype(np.float32)
    if hole: a[: n // 2] = -999999
    with rasterio.open(f, "w", driver="GTiff", height=n, width=n, count=1, dtype="float32", crs=CRS, transform=from_origin(X, Y, step, step), nodata=-999999) as t: t.write(a, 1)
    return str(f)
def ll(e, n): lon, lat = E.warp(CRS, "EPSG:4326", [X + e], [Y - n]); return [lat[0], lon[0]]
def ring(e, n, a): return [ll(e - a, n - a), ll(e + a, n - a), ll(e + a, n + a), ll(e - a, n + a)]

with tempfile.TemporaryDirectory() as d:
    d = Path(d); tee, green = ll(100, 350), ll(465.76, 350); h = {"ref": 1, "par": 4, "tee": tee, "greenC": green, "green": ring(465.76, 350, 9), "tees": [ring(100, 350, 4), ring(140, 350, 4)], "line": [tee, ll(300, 350), green]}
    P = h["line"]; box = (min(p[0] for p in P) - 1e-3, min(p[1] for p in P), max(p[0] for p in P) + 1e-3, max(p[1] for p in P)); H = E.window([tif(d / "one.tif", 1)], box); r = E.hole(h, H)
    check("a height between the cells", abs(H.at([ll(200.25, 350)])[0] - (300 + 0.05 * 200.25)) < 0.01); check("400 yards of line", abs(r["yards"] - 400) <= 2)
    check("tee to green 60 feet up plays 20 yards longer, by GS2's rule", abs(r["riseFt"] - 365.76 * 0.05 / 0.3048) < 0.3 and r["plays"] == 20)
    check("a point every 25 yards, rising evenly", len(r["path"]) == 16 and np.allclose(np.diff(r["path"]), 25 * 0.9144 * 0.05, atol=0.02)); check("the landing area at 250 yards", abs(r["land"][2] - r["tee"] - 250 * 0.9144 * 0.05) < 0.1)
    check("the green falls 5 per cent and is otherwise flat", abs(r["greenShape"]["fall"] - 5) < 0.05 and r["greenShape"]["about"] < 0.01); check("only the box the hole starts from is its tee", abs(r["teeBox"]["mean"] - 305) < 0.05)
    k = E.kept([r]); check("kept as whole decimetres above the lowest point", k["holes"][0][1] == 0 and abs(k["holes"][0][2] - 183) <= 1 and all(isinstance(v, int) for v in k["holes"][0][3]))
    same = E.beside([r], [E.hole(h, E.window([tif(d / "two.tif", 1, shift=0.4)], box))]); check("a model that lies 40 cm higher changes the points and not the climb", abs(same["pointsM"]["mean"] + 0.4) < 0.01 and same["riseFt"]["max"] < 0.02 and same["playsChanged"] == 0)
    gap = E.window([tif(d / "gap.tif", 1, hole=True)], box); check("no heights there: said so, no number made up", E.hole({**h, "line": [ll(100, 200), ll(400, 200)], "tee": ll(100, 200), "greenC": ll(400, 200), "tees": [], "green": None}, gap).get("gap") is True)
    H.save(d / "x.npz"); check("kept and read again", np.array_equal(E.Heights.load(d / "x.npz").a, H.a, equal_nan=True)); check("a grid of 10 m is right to 10 cm on an even slope", E.grids(H, box)[1]["p95"] < 0.1)
    idx = [["A_2017", None, 39, 480, "a"], ["B_24", 16, 39, 480, "b"], ["C_24", 15, 39, 480, "c"], ["D_24", 16, 40, 480, "d"]]; check("the squares over a course, in its own zone", E.files_for(idx, box) == {"A_2017": ["a"], "B_24": ["b"]})
print(f"{len(good)} passed, {len(bad)} failed"); sys.exit(1 if bad else 0)
