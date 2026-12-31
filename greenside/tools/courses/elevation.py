#!/usr/bin/env python3
"""How high tee, landing areas and green of every hole lie, from the free 1-metre height model of the USGS (3DEP). A pilot: it measures, GS2 does not use it.

  elevation.py index  <work> --state WI                                                            which 1-metre projects cover the state, once
  elevation.py holes  <work> --maps maps.ndjson.gz --ids osm_w1,osm_r2     heights along each hole, and how far they can be trusted
  elevation.py report <work>                                                                       the measured numbers of all courses read so far

  --maps    the hole maps the app's own builder makes (osm_read.mjs --maps): tee, line, green, tee boxes

What it reads: prd-tnm.s3.amazonaws.com, the USGS' own public store. Only the piece of a file over the course is asked for (a few MB of up to 250), and kept in
<work>/dem, never in the repository. Beside a project's heights lies its description; the vertical accuracy printed here is the one stated in it, or "not stated".
What it writes: <work>/heights/<id>.json
  holes     tee, green and a point every 25 yards along the line, in decimetres above the lowest of them: the form GS2 could keep
  checks    the same points in the 1/3 arc-second model and in every other 1-metre project there; the spread inside tee boxes and greens
"plays" is GS2's own rule, one yard for three feet of climb (src/lib/caddie.ts, playsLike), applied here and changed nowhere.
"""
import argparse, gzip, json, math, os, re, sys, time, urllib.parse, urllib.request
from pathlib import Path
import numpy as np, rasterio
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from rasterio.warp import transform as warp
from rasterio.windows import from_bounds

STORE, AGENT = "https://prd-tnm.s3.amazonaws.com/", "golf-course-survey/1.0"
ONE, THIRD = "StagedProducts/Elevation/1m/Projects/", "StagedProducts/Elevation/13/TIFF/current/"
YD, FT, STEP, LAND = 0.9144, 0.3048, 25, (150, 200, 250)
GDAL = dict(GDAL_HTTP_USERAGENT=AGENT, GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif", GDAL_HTTP_MULTIRANGE="YES", GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES", GDAL_HTTP_MAX_RETRY="3", GDAL_HTTP_RETRY_DELAY="3")


def get(u): return urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": AGENT}), timeout=60).read().decode("utf-8", "replace")


def listing(prefix, folders=False):
    out, more = [], ""
    while True:
        x = get(f"{STORE}?list-type=2&prefix={urllib.parse.quote(prefix)}{'&delimiter=/' if folders else ''}{more}"); out += re.findall(r"<Prefix>([^<]+/)</Prefix>", x) if folders else re.findall(r"<Key>([^<]+)</Key>", x)
        t = re.search(r"<NextContinuationToken>([^<]+)<", x)
        if not t: return [k for k in out if k != prefix]
        more = "&continuation-token=" + urllib.parse.quote(t[1])


def index(work, state):
    """Every 1-metre file of a state: project, zone (older names do not say it), and the 10 km square it covers."""
    f = work / f"dem_{state}.json"
    if f.exists(): return json.loads(f.read_text())
    out = []
    for p in listing(f"{ONE}{state}_", True):
        for k in listing(p + "TIFF/"):
            m = re.search(r"Projects/([^/]+)/TIFF/.*?(?:1M_(\d\d)_)?x(\d+)y(\d+)_.*\.tif$", k)
            if m: out.append([m[1], int(m[2]) if m[2] else None, int(m[3]), int(m[4]), k])
    f.parent.mkdir(parents=True, exist_ok=True); f.write_text(json.dumps(out)); return out


# ---------------------------------------------------------------- a piece of the ground
class Heights:
    """Heights in metres on a grid, NaN where there are none. Points are (lat, lon), as in GS2's maps."""
    def __init__(self, a, tf, crs): self.a, self.tf, self.crs = np.asarray(a, np.float32), tf, crs
    def rc(self, p): x, y = warp("EPSG:4326", self.crs, [q[1] for q in p], [q[0] for q in p]); c, r = ~self.tf * (np.array(x), np.array(y)); return r - 0.5, c - 0.5
    def at(self, p):
        """Between the four nearest cells."""
        r, c = self.rc(p); H, W = self.a.shape; r0, c0 = np.floor(r).astype(int), np.floor(c).astype(int); ok = (r0 >= 0) & (c0 >= 0) & (r0 < H - 1) & (c0 < W - 1); r0, c0 = np.where(ok, r0, 0), np.where(ok, c0, 0); u, v = r - r0, c - c0; a = self.a
        return np.where(ok, (a[r0, c0] * (1 - v) + a[r0, c0 + 1] * v) * (1 - u) + (a[r0 + 1, c0] * (1 - v) + a[r0 + 1, c0 + 1] * v) * u, np.nan)
    def inside(self, ring):
        """The cells of a drawn shape: heights and their places in metres east and north of its middle."""
        x, y = warp("EPSG:4326", self.crs, [q[1] for q in ring], [q[0] for q in ring]); m = geometry_mask([{"type": "Polygon", "coordinates": [[*zip(x, y), (x[0], y[0])]]}], self.a.shape, self.tf, invert=True) & np.isfinite(self.a)
        r, c = np.nonzero(m); e, n = self.tf * (c + 0.5, r + 0.5); return self.a[m], np.asarray(e) - np.mean(e) if len(r) else e, np.asarray(n) - np.mean(n) if len(r) else n
    def save(self, f): f.parent.mkdir(parents=True, exist_ok=True); np.savez_compressed(f, a=self.a, tf=np.array(self.tf[:6]), crs=str(self.crs))
    @staticmethod
    def load(f): z = np.load(f); return Heights(z["a"], rasterio.Affine(*z["tf"]), str(z["crs"]))


def window(keys, box, crs=None):
    """The part of one or more files over a box (minlat, minlon, maxlat, maxlon), put together on the first one's grid."""
    out, made, n = None, None, 0
    with rasterio.Env(**GDAL):
        for k in keys:
            with rasterio.open("/vsicurl/" + STORE + k if not Path(k).exists() else k) as s:
                xs, ys = warp("EPSG:4326", s.crs, [box[1], box[1], box[3], box[3]], [box[0], box[2], box[0], box[2]]); step = s.res[0]; m = 40 if step > 0.01 else 4e-4
                if out is None:
                    w0, n0 = s.bounds.left + math.floor((min(xs) - m - s.bounds.left) / step) * step, s.bounds.top - math.floor((s.bounds.top - max(ys) - m) / step) * step
                    W, H = math.ceil((max(xs) + m - w0) / step), math.ceil((n0 - min(ys) + m) / step); out, made, crs = np.full((H, W), np.nan, np.float32), from_origin(w0, n0, step, step), s.crs
                b = (max(w0, s.bounds.left), max(n0 - H * step, s.bounds.bottom), min(w0 + W * step, s.bounds.right), min(n0, s.bounds.top))
                if b[0] >= b[2] or b[1] >= b[3] or s.crs != crs: continue
                r, c = round((n0 - b[3]) / step), round((b[0] - w0) / step); a = s.read(1, window=from_bounds(*b, s.transform).round_offsets().round_lengths()).astype(np.float32); a[(a == s.nodata) | (a < -500)] = np.nan
                a = a[:H - r, :W - c]; part = out[r:r + a.shape[0], c:c + a.shape[1]]; part[np.isnan(part)] = a[np.isnan(part)]; n += a.size
    return Heights(out, made, crs)


def files_for(idx, box):
    """Per project the files a box touches; a square whose zone the name does not say is tried in the zone of the box."""
    zone = int(((box[1] + box[3]) / 2 + 180) // 6) + 1; xs, ys = warp("EPSG:4326", f"EPSG:{26900 + zone}", [box[1], box[1], box[3], box[3]], [box[0], box[2], box[0], box[2]]); out = {}
    want = {(x, y) for x in range(int(min(xs) // 1e4), int(max(xs) // 1e4) + 1) for y in range(math.ceil(min(ys) / 1e4), math.ceil(max(ys) / 1e4) + 1)}
    for p, z, x, y, k in idx:
        if (x, y) in want and z in (None, zone): out.setdefault(p, []).append(k)
    return out


def described(project, key, work):
    """What the project's own description says about its height accuracy, word for word, its days and its terms of use."""
    f = work / "dem" / f"{project}.xml"
    if not f.exists():
        stem = Path(key).stem; near = listing(f"{ONE}{project}/metadata/"); k = next((x for x in near if stem in x and x.endswith(".xml")), next((x for x in near if x.endswith(".xml")), None))
        if not k: return {"file": None}
        f.parent.mkdir(parents=True, exist_ok=True); f.write_text(get(STORE + k)); (work / "dem" / f"{project}.from").write_text(k)
    t = f.read_text(); tag = lambda n: [re.sub(r"\s+", " ", x).strip() for x in re.findall(rf"<{n}>(.*?)</{n}>", t, re.S)]
    return {"file": (work / "dem" / f"{project}.from").read_text(), "verticalAccuracy": tag("vertaccr"), "value": tag("vertaccv"), "begins": tag("begdate"), "ends": tag("enddate"), "datum": tag("altdatum"), "units": tag("altunits"), "use": tag("useconst"), "access": tag("accconst")}


# ---------------------------------------------------------------- a hole
def metres(a, b): return math.hypot((a[0] - b[0]) * 111132, (a[1] - b[1]) * 111320 * math.cos(math.radians((a[0] + b[0]) / 2)))


def walk(line, at):
    """The points of a line at these distances in yards; None beyond its end."""
    cum = [0.0]
    for a, b in zip(line[:-1], line[1:]): cum.append(cum[-1] + metres(a, b) / YD)
    out = []
    for d in at:
        if d > cum[-1] + 1e-6: out.append(None); continue
        i = max(0, min(len(line) - 2, int(np.searchsorted(cum, d, "right")) - 1)); t = (d - cum[i]) / max(1e-9, cum[i + 1] - cum[i]); out.append([line[i][k] + (line[i + 1][k] - line[i][k]) * min(1, t) for k in (0, 1)])
    return out, cum[-1]


def plane(h, e, n):
    """Mean, spread, spread about the best plane, and the plane's fall in per cent."""
    if len(h) < 6: return None
    A = np.stack([np.ones(len(h)), e, n], 1); k, *_ = np.linalg.lstsq(A, h, rcond=None); return {"cells": len(h), "mean": float(np.mean(h)), "sd": float(np.std(h)), "about": float(np.std(h - A @ k)), "fall": float(math.hypot(k[1], k[2]) * 100)}


def plays(up_ft): return round(up_ft / 3)


def hole(h, H):
    """One hole of a map on one height model. The tee is the box the hole starts from (its mean), the green the drawn green (its mean)."""
    line = [p for p in h.get("line") or [] if p]
    tee, green = h.get("tee") or (line[0] if line else None), h.get("greenC") or (line[-1] if line else None)
    if not tee or not green: return None
    if len(line) < 2: line = [tee, green]
    box = min((b for b in h.get("tees") or [] if len(b) >= 3), key=lambda b: min(metres(tee, p) for p in b), default=None); box = box if box and min(metres(tee, p) for p in box) < 12 else None
    tb, gr = plane(*H.inside(box)) if box else None, plane(*H.inside(h["green"])) if h.get("green") else None
    _, total = walk(line, [0]); at = [d for d in range(0, int(total) + 1, STEP)]; path, _ = walk(line, at); land, _ = walk(line, LAND); up = lambda p: float(H.at([p])[0]) if p else None
    t, g = tb["mean"] if tb else up(tee), gr["mean"] if gr else up(green); prof = [float(x) for x in H.at(path)]
    if not all(map(math.isfinite, [t, g, *prof])): return {"ref": h.get("ref"), "gap": True}
    each = [p["mean"] for p in (plane(*H.inside(b)) for b in h.get("tees") or [] if len(b) >= 3) if p]
    rise = (g - t) / FT; return {"ref": h.get("ref"), "par": h.get("par"), "yards": round(total), "tee": t, "green": g, "path": prof, "land": [up(p) if p and total - d > 40 else None for p, d in zip(land, LAND)], "teeBox": tb, "greenShape": gr, "teesApartFt": (max(each) - min(each)) / FT if len(each) > 1 else None, "riseFt": rise, "plays": plays(rise)}


def kept(rows):
    """The form GS2 could store: whole decimetres above the lowest point of the course."""
    low = min(min(r["tee"], r["green"], *r["path"]) for r in rows); dm = lambda v: int(round((v - low) * 10)); return {"low": round(low, 1), "step": STEP, "holes": [[r["ref"], dm(r["tee"]), dm(r["green"]), [dm(v) for v in r["path"]]] for r in rows]}


def spread(d):
    d = np.asarray([x for x in d if x is not None and math.isfinite(x)], float)
    return {"n": len(d)} if not len(d) else {"n": len(d), "mean": round(float(d.mean()), 3), "sd": round(float(d.std()), 3), "rmse": round(float(np.sqrt((d ** 2).mean())), 3), "p95": round(float(np.percentile(abs(d), 95)), 3), "max": round(float(abs(d).max()), 3)}


def beside(rows, other):
    """The same holes on two models: every point, and what a golfer would see (tee to green, where a common shift falls away)."""
    two = [(a, b) for a, b in zip(rows, other) if a and b and not a.get("gap") and not b.get("gap")]; pt = [x - y for a, b in two for x, y in zip([a["tee"], a["green"], *a["path"]], [b["tee"], b["green"], *b["path"]])]
    return {"holes": len(two), "pointsM": spread(pt), "riseFt": spread([a["riseFt"] - b["riseFt"] for a, b in two]), "playsChanged": sum(a["plays"] != b["plays"] for a, b in two), "playsMost": max([abs(a["plays"] - b["plays"]) for a, b in two] or [0])}


def grids(H, box):
    """What a grid of the whole ground would cost, and how far off a height read from it is."""
    out, rng = [], np.random.default_rng(1); p = [[box[0] + (box[2] - box[0]) * a, box[1] + (box[3] - box[1]) * b] for a, b in rng.random((4000, 2))]; true = H.at(p); a = H.a
    for step in (5, 10, 20):
        g = np.round((a[::step, ::step] - np.nanmin(a)) * 10); G = Heights(g / 10 + np.nanmin(a), H.tf * rasterio.Affine.translation(0.5 - step / 2, 0.5 - step / 2) * rasterio.Affine.scale(step), H.crs); d = G.at(p) - true
        q = np.nan_to_num(g, nan=0).astype(np.int16); raw = np.diff(q, axis=1, prepend=0).astype("<i2").tobytes(); out.append({"metres": step, "gzBytes": len(gzip.compress(raw, 9)), **{k: v for k, v in spread(d).items() if k in ("sd", "p95")}})
    return out


def course(cid, m, idx, work):
    hs = [h for h in m["holes"] if h.get("line") or h.get("tee")]; P = [p for h in hs for p in (h.get("line") or []) + [q for q in (h.get("tee"), h.get("greenC")) if q]]; box = (min(p[0] for p in P), min(p[1] for p in P), max(p[0] for p in P), max(p[1] for p in P)); models, took = {}, {}
    def model(name, keys):
        f = work / "dem" / f"{cid}.{name}.npz"; t0 = time.time()
        if not f.exists(): window(keys, box).save(f)
        H = Heights.load(f); took[name] = round(time.time() - t0, 1); return H
    for p, keys in files_for(idx, box).items():
        H = model(p, keys)
        if np.isfinite(H.a).mean() > 0.5: models[p] = H
    name = lambda la, lo: f"n{math.ceil(la):02d}w{math.ceil(-lo):03d}"; cells = sorted({name(la, lo) for la in (box[0], box[2]) for lo in (box[1], box[3])}); third = model("third", [f"{THIRD}{c}/USGS_13_{c}.tif" for c in cells])
    if not models: return {"id": cid, "error": "no 1-metre heights here"}
    t0 = time.time(); every = {p: [hole(h, H) for h in hs] for p, H in models.items()}; full = {p: sum(1 for r in v if r and not r.get("gap")) for p, v in every.items()}
    year = lambda p: int(m[1]) if (m := re.search(r"_[A-Z](\d\d)$", p)) else 17 if "2017" in p else int(p[-2:]) if p[-2:].isdigit() else 0
    main = max(models, key=lambda p: (full[p], year(p))); rows = [r for r in every[main] if r and not r.get("gap")]; low = [hole(h, third) for h in hs]; seconds = time.time() - t0
    out = {"id": cid, "name": m.get("osmName"), "model": main, "projects": full, "holes": rows, "kept": kept(rows), "checks": {"third": beside(every[main], low), **{p: beside(every[main], v) for p, v in every.items() if p != main}}}
    H = models[main]; off = []                                           # a golfer is seldom on the line: how much does the ground change 20 yards beside it?
    for h in hs:
        l = h.get("line") or []
        if len(l) < 2: continue
        q, total = walk(l, range(STEP, int(metres(l[0], l[-1]) / YD), STEP)); q = [p for p in q if p]
        for a, b in zip(q[:-1], q[1:]): d = metres(a, b); n = [-(b[1] - a[1]) * math.cos(math.radians(a[0])), (b[0] - a[0]) / math.cos(math.radians(a[0]))]; off += [float(H.at([[a[0] + s * n[0] * 20 * YD / d, a[1] + s * n[1] * 20 * YD / d]])[0] - H.at([a])[0]) for s in (-1, 1)]
    raw = json.dumps(out["kept"], separators=(",", ":")).encode()
    out |= {"besideM": spread(off), "grids": grids(H, box), "bytes": {"json": len(raw), "gz": len(gzip.compress(raw, 9))}, "seconds": {"read": took, "holes": round(seconds, 2)}, "readBytes": {p.stem.split(".", 1)[1]: p.stat().st_size for p in (work / "dem").glob(f"{cid}.*.npz")}, "stated": {p: described(p, files_for(idx, box)[p][0], work) for p in models}}
    return out


def report(work):
    for f in sorted((work / "heights").glob("*.json")):
        c = json.loads(f.read_text()); r = c["holes"]; up = np.array([x["riseFt"] for x in r]); pl = np.array([x["plays"] for x in r]); t = lambda k, s: np.array([x[k][s] for x in r if x.get(k)]) * 100
        prof = np.array([(max(x["path"]) - min(x["path"])) / FT for x in r]); par3 = [x["plays"] for x in r if x.get("par") == 3]
        into = lambda d: np.array([plays((x["green"] - np.interp(x["yards"] - d, np.arange(len(x["path"])) * STEP, x["path"])) / FT) for x in r if x["yards"] >= d])       # the shot into the green: what "plays like" is asked for most
        print(json.dumps({"id": c["id"], "name": c["name"], "model": c["model"], "holes": len(r), "riseFt": [round(float(up.min()), 1), round(float(up.max()), 1)], "medianAbsFt": round(float(np.median(abs(up))), 1), "plays3+": int((abs(pl) >= 3).sum()), "plays5+": int((abs(pl) >= 5).sum()), "playsMost": int(abs(pl).max()), "par3": par3, "teesApartFt": [round(float(np.percentile(v, q)), 1) for q in (50, 90)] if (v := [x["teesApartFt"] for x in r if x.get("teesApartFt") is not None]) else None, "from150": {"holes": len(v := into(150)), "1+": int((abs(v) >= 1).sum()), "3+": int((abs(v) >= 3).sum()), "5+": int((abs(v) >= 5).sum()), "most": int(abs(v).max())}, "rangeOnHoleFt": round(float(np.median(prof)), 1),
            "teeSdCm": round(float(np.median(t("teeBox", "sd"))), 1), "teeAboutCm": round(float(np.median(t("teeBox", "about"))), 1), "greenSdCm": round(float(np.median(t("greenShape", "sd"))), 1), "greenAboutCm": round(float(np.median(t("greenShape", "about"))), 1), "greenFall%": round(float(np.median([x["greenShape"]["fall"] for x in r if x["greenShape"]])), 1),
            "besideM": c["besideM"], "bytes": c["bytes"], "grids": c["grids"], "checks": c["checks"], "seconds": c["seconds"]}))


def main():
    a = argparse.ArgumentParser(description=__doc__.split("\n")[0]); a.add_argument("do", choices=["index", "holes", "report"]); a.add_argument("work", type=Path); a.add_argument("--state", default="WI"); a.add_argument("--maps", type=Path); a.add_argument("--ids", default=""); o = a.parse_args()
    if o.do == "report": return report(o.work)
    idx = index(o.work, o.state)
    if o.do == "index": print(json.dumps({"files": len(idx), "projects": sorted({x[0] for x in idx})})); return
    want = o.ids.split(","); maps = {x["id"]: x["map"] for x in map(json.loads, gzip.open(o.maps, "rt", encoding="utf-8")) if x["id"] in want}
    for i in want:
        if i not in maps: print(json.dumps({"id": i, "error": "no map"})); continue
        c = course(i, maps[i], idx, o.work); f = o.work / "heights" / f"{i}.json"; f.parent.mkdir(parents=True, exist_ok=True); f.write_text(json.dumps(c)); print(json.dumps({k: c.get(k) for k in ("id", "name", "error", "model", "projects", "bytes", "seconds")}), flush=True)


if __name__ == "__main__": sys.exit(main())
