#!/usr/bin/env python3
"""Greens, tee boxes, fairways, bunkers and water proposed from free public aerial photographs, for a person to check. A pilot: drafts only.

  aerial.py fetch   <area folder from osm_extract.py> <work> --ids osm_w1,osm_r2        the photograph of each course's ground, once
  aerial.py train   <area> <work> --ids ... [--model model.joblib]                       from courses OpenStreetMap has drawn whole
  aerial.py score   <area> <work> --ids ... --model model.joblib [--view]                against OpenStreetMap, on courses it was not trained on
  aerial.py propose <area> <work> --ids ... --model model.joblib [--maps maps.ndjson.gz]   one draft file per course

Measured on four courses it had not seen: fairways, sand and water are mostly right, greens and tee boxes mostly wrong, so its holes are not usable
(docs/review/p17/aerial_and_elevation.md).
What it reads: NAIP (red, green, blue, near infrared; 0.6 m) from the USGS image service, one request at a time and a second apart. The service names the
photograph, its day and its size; they are kept beside the picture. The pictures stay in <work>: they are never part of the repository or of GS2.
How it works (no paid service, no graphics card, no model of anybody else's)
  1  every pixel: colour, infrared and plant indexes, their mean and roughness over 1 to 15 m, compared with the rest of the same photograph; boosted trees
  2  the same again, now with what step 1 thinks of the surroundings (a green has a fairway before it and sand beside it)
  3  pixels of a kind become objects; a small forest judges each object by its size, form, edge and neighbours
  4  tee and green are paired into holes by distance and by the fairway between them
Steps 2 to 4 learn from answers for courses the step before had not seen, and every limit is set on the training courses only.
What it writes: <work>/drafts/<id>.json. "features" is GeoJSON, each feature with kind, score, source and state "draft"; "mapdraft" is the body of
POST /api/admin/courses/mapdraft (worker/CourseCatalog.ts, cleanDraftHoles). This program sends nothing: loading a draft is an administrator's step.
Hole numbers cannot be seen from the air. Where OpenStreetMap has no hole lines the numbers in a draft are only places in the list.
"""
import argparse, gzip, hashlib, json, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path
import cv2, joblib, numpy as np, rasterio
from rasterio.warp import transform as warp
from scipy import ndimage as ndi
from scipy.optimize import linear_sum_assignment
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier

SERVICE = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer"
AGENT, GAP, RES, MARGIN = "golf-course-survey/1.0", 1.0, 0.6, 30.0
KINDS = ["fairway", "water", "tee", "green", "bunker"]                 # 1..5 in a label picture, painted in this order; 0 is everything else
TAGS = {"fairway": "fairway", "water_hazard": "water", "lateral_water_hazard": "water", "tee": "tee", "green": "green", "bunker": "bunker"}
LEAST = {"fairway": 300, "water": 60, "tee": 14, "green": 110, "bunker": 12}    # square metres; smaller is not looked for, nor counted as missed
MOST = {"fairway": 1e9, "water": 1e9, "tee": 1500, "green": 2500, "bunker": 4000}
SIZE = dict(rows=8000, trees=100, forest=300)                          # what training takes; the tests take less
SKIP, YD = 255, 1.09361


# ---------------------------------------------------------------- OpenStreetMap: what is drawn on a course's ground
def lines(f): return [json.loads(x) for x in gzip.open(f, "rt", encoding="utf-8")]
def pts(g): return [(p["lon"], p["lat"]) for p in g or [] if p]


def rings(e):
    """A way or a relation as (outer rings, inner rings); a ring that comes in pieces is put together."""
    if e["type"] == "way": r = pts(e.get("geometry")); return ([r] if len(r) >= 4 and r[0] == r[-1] else []), []
    out = {"outer": [], "inner": []}
    for role in out:
        parts = [pts(m.get("geometry")) for m in e.get("members", []) if m["type"] == "way" and (m.get("role") or "outer") == role]; parts = [p for p in parts if len(p) > 1]
        while parts:
            r = parts.pop()
            while r[0] != r[-1]:
                k = next((i for i, p in enumerate(parts) if r[-1] in (p[0], p[-1])), None)
                if k is None: break
                p = parts.pop(k); r = r + (p[1:] if p[0] == r[-1] else p[::-1][1:])
            if len(r) >= 4 and r[0] == r[-1]: out[role].append(r)
    return out["outer"], out["inner"]


class Ground:
    """One course as osm_extract.py kept it."""
    def __init__(self, c, shapes):
        self.id, self.name, self.bounds = c["id"], c["tags"].get("name", ""), c["bounds"]
        self.outline, self.drawn, self.range, self.holes = rings(shapes[c["id"][4:]]), [], [], []
        for k in c["shapes"]:
            e, t = shapes[k], shapes[k].get("tags") or {}; g = t.get("golf")
            if g == "hole" and e["type"] == "way": self.holes.append({"ref": t.get("ref"), "par": t.get("par"), "line": pts(e["geometry"])}); continue
            kind = TAGS.get(g) or ("water" if t.get("natural") == "water" else None)
            if e["type"] == "node" or not (kind or g == "driving_range"): continue
            o, i = rings(e)
            if o: (self.drawn.append((kind, o, i)) if kind else self.range.append((o, i)))


def grounds(area, ids=None):
    area = Path(area); shapes = {x["k"]: x["e"] for x in lines(area / "shapes.ndjson.gz")}
    got = {c["id"]: Ground(c, shapes) for c in lines(area / "ground.ndjson.gz") if ids is None or c["id"] in ids}
    if ids and (lost := [i for i in ids if i not in got]): raise SystemExit(f"Not in this area: {lost}")
    return [got[i] for i in ids] if ids else list(got.values())


# ---------------------------------------------------------------- the photograph
def ask(path, q):
    """One question to the service. When it is overloaded (5xx, no answer in time) it is left alone for a while, three times; a refusal is final."""
    for wait in (30, 60, 120, None):
        time.sleep(GAP)
        try:
            with urllib.request.urlopen(urllib.request.Request(f"{SERVICE}{path}?{urllib.parse.urlencode(q)}", headers={"User-Agent": AGENT}), timeout=90) as r: return r.read(), r.headers.get("content-type", "")
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            if wait is None or getattr(e, "code", 500) < 500: raise
            time.sleep(wait)


def fetch(g, work):
    tif, note = work / "naip" / f"{g.id}.tif", work / "naip" / f"{g.id}.json"
    if tif.exists() and note.exists(): return json.loads(note.read_text())
    tif.parent.mkdir(parents=True, exist_ok=True); t0, b = time.time(), g.bounds
    zone = int(((b["minlon"] + b["maxlon"]) / 2 + 180) // 6) + 1; crs = 26900 + zone            # the zone the photograph was made in: no pixel is resampled twice
    xs, ys = warp("EPSG:4326", f"EPSG:{crs}", [b["minlon"], b["minlon"], b["maxlon"], b["maxlon"]], [b["minlat"], b["maxlat"], b["minlat"], b["maxlat"]])
    snap = lambda v, up: (np.ceil if up else np.floor)((v + (MARGIN if up else -MARGIN)) / RES) * RES
    x0, x1, y0, y1 = snap(min(xs), 0), snap(max(xs), 1), snap(min(ys), 0), snap(max(ys), 1); w, h = round((x1 - x0) / RES), round((y1 - y0) / RES)
    if max(w, h) > 4000: raise SystemExit(f"{g.id}: {w} x {h} pixels, more than the service gives in one picture")
    box = json.dumps({"xmin": x0, "ymin": y0, "xmax": x1, "ymax": y1, "spatialReference": {"wkid": crs}})
    raw, _ = ask("/identify", {"geometry": box, "geometryType": "esriGeometryEnvelope", "returnGeometry": "false", "returnCatalogItems": "true", "f": "json"})
    shots = [{k: a.get(k) for k in ("raster_name", "Year", "acquisition_date", "agency", "resolution_value", "band_count")} for a in (f["attributes"] for f in (json.loads(raw).get("catalogItems") or {}).get("features", [])) if a.get("Category") == 1]
    img, kind = ask("/exportImage", {"bbox": f"{x0},{y0},{x1},{y1}", "bboxSR": crs, "imageSR": crs, "size": f"{w},{h}", "format": "tiff", "pixelType": "U8", "compression": "LZ77", "interpolation": "RSP_BilinearInterpolation", "f": "image"})
    if "tiff" not in kind: raise SystemExit(f"{g.id}: the service answered {kind}: {img[:200]!r}")
    tif.write_bytes(img)
    for s in shots:
        if s["acquisition_date"]: s["day"] = time.strftime("%Y-%m-%d", time.gmtime(s.pop("acquisition_date") / 1000))
    note.write_text(json.dumps(out := {"id": g.id, "bytes": len(img) + len(raw), "seconds": round(time.time() - t0, 1), "size": [w, h], "photographs": shots, "service": SERVICE}))
    return out


class Frame:
    """A photograph and the way between its pixels and the world."""
    def __init__(self, img, tf, crs): self.img, self.tf, self.crs, self.hw = img, tf, crs, img.shape[1:]
    @staticmethod
    def open(f):
        with rasterio.open(f) as s: return Frame(s.read(), s.transform, s.crs)
    def px(self, ll):
        x, y = warp("EPSG:4326", self.crs, [p[0] for p in ll], [p[1] for p in ll]); c, r = ~self.tf * (np.array(x), np.array(y)); return np.stack([c - 0.5, r - 0.5], 1)
    def ll(self, px):
        px = np.asarray(px, float).reshape(-1, 2); x, y = self.tf * (px[:, 0] + 0.5, px[:, 1] + 0.5); lon, lat = warp(self.crs, "EPSG:4326", list(x), list(y)); return [[round(a, 7), round(b, 7)] for a, b in zip(lon, lat)]
    def paint(self, shape, into=None, value=1):
        out = np.zeros(self.hw, np.uint8)
        for v, rs in zip((1, 0), shape):
            if rs: cv2.fillPoly(out, [np.round(self.px(r) * 16).astype(np.int32) for r in rs], v, shift=4)
        if into is None: return out
        into[out > 0] = value


def truth(g, f):
    """What OpenStreetMap has drawn: a label picture, and for each kind a picture of numbered objects with their areas in pixels."""
    inside, lab, refs = f.paint(g.outline), np.zeros(f.hw, np.uint8), {}
    for kind in KINDS:
        for k, o, i in g.drawn:
            if k == kind: f.paint((o, i), lab, KINDS.index(kind) + 1)
    for v, kind in enumerate(KINDS, 1):
        if kind in ("fairway", "water"): _, num = cv2.connectedComponents((lab == v).astype(np.uint8))      # pieces drawn side by side are one thing on the ground
        else:
            num = np.zeros(f.hw, np.int32)
            for n, (k, o, i) in enumerate(g.drawn, 1):
                if k == kind: f.paint((o, i), num, n)
        area = np.bincount(num.ravel()); within = np.bincount(num[inside > 0].ravel(), minlength=len(area)); least = LEAST[kind] / RES ** 2
        keep = (within >= least) & (within >= 0.5 * area); keep[0] = False; refs[kind] = np.where(keep[num], num, 0) * (inside > 0)
    away = np.zeros(f.hw, np.uint8)
    for r in g.range: f.paint(r, away)
    lab[(away > 0) & ((lab == 0) | (lab == 1))] = SKIP                  # a driving range looks like a fairway and is none: it neither teaches nor counts
    return inside > 0, lab, refs


# ---------------------------------------------------------------- 1, 2: every pixel
def blur(a, s): return cv2.GaussianBlur(a, (0, 0), s, borderType=cv2.BORDER_REFLECT)


def planes(img, inside):
    b = img.astype(np.float32); r, g, bl, n = b[:4]; e = 1e-3
    med = [np.percentile(x[inside], (50, 10, 90)) for x in b[:4]]
    base = [(n - r) / (n + r + e), (r - g) / (r + g + e), (bl - g) / (bl + g + e), (r + g + bl) / 765, n / 255] + [(x - m[0]) / max(8, m[2] - m[1]) for x, m in zip(b[:4], med)]
    m = {s: [blur(x, s) for x in base] for s in (1.5, 4, 10, 25)}; out = base + [x for s in m for x in m[s]]
    for k in range(5): out += [base[k] - m[4][k], m[1.5][k] - m[10][k], m[4][k] - m[25][k]]
    for k in (0, 3):
        out += [np.sqrt(np.maximum(0, blur(base[k] ** 2, s) - m[s][k] ** 2)) for s in (1.5, 4, 10)]
        for s in (1.5, 4): out.append(cv2.magnitude(cv2.Sobel(m[s][k], cv2.CV_32F, 1, 0), cv2.Sobel(m[s][k], cv2.CV_32F, 0, 1)))
    return [x.astype(np.float16) for x in out]                          # half the memory: a large course is five million pixels by a hundred numbers


def around(P): return [x.astype(np.float16) for p in P[1:].astype(np.float32) for x in (blur(p, 1), blur(p, 4), blur(p, 12), blur(p, 30), cv2.dilate(blur(p, 2), np.ones((41, 41), np.uint8)))]


def predict(model, pl, inside):
    P = np.zeros((6, *inside.shape), np.float32); at = np.flatnonzero(inside)
    for i in range(0, len(at), 200_000): k = at[i:i + 200_000]; P.reshape(6, -1)[np.ix_(model.classes_, k)] = model.predict_proba(np.stack([x.ravel()[k] for x in pl], 1)).T
    return P


def fit(sets, size):
    X, y, w = (np.concatenate(x) for x in zip(*sets))
    return HistGradientBoostingClassifier(max_iter=size["trees"], learning_rate=0.1, max_leaf_nodes=31, min_samples_leaf=60, l2_regularization=2, max_bins=128, max_features=0.4, early_stopping=False, random_state=1).fit(X, y, sample_weight=w)


def pick(pl, lab, inside, rows, seed):
    rng, at = np.random.default_rng(seed), []; w = []
    for v in range(6):
        k = np.flatnonzero(inside & (lab == v)); n = min(len(k), rows * (3 if v == 0 else 1))
        if n: at.append(rng.choice(k, n, replace=False)); w.append(np.full(n, (len(k) / n) ** 0.5))     # rare kinds count for more than their area, not for everything
    at = np.concatenate(at); return np.stack([x.ravel()[at] for x in pl], 1), lab.ravel()[at], np.concatenate(w)


# ---------------------------------------------------------------- 3: objects
def pieces(P, kind, least_p):
    p = blur(P[KINDS.index(kind) + 1], 1.0 if kind in ("tee", "bunker") else 2.0); m = (p > least_p).astype(np.uint8)
    if kind not in ("tee", "bunker"): m = cv2.morphologyEx(m, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    m = ndi.binary_fill_holes(m).astype(np.uint8) if kind in ("tee", "green", "bunker") else m
    n, num, st, cen = cv2.connectedComponentsWithStats(m, connectivity=4); px = RES ** 2
    keep = [i for i in range(1, n) if LEAST[kind] * 0.7 <= st[i, 4] * px <= MOST[kind] * 1.3]
    return num, st, cen, keep


def describe(P, look, num, st, cen, keep, kind, spots):
    """A row of numbers for each object: its size and form, what it is made of, what lies round it."""
    rows, (H, W) = [], num.shape
    for i in keep:
        x, y, w, h, a = st[i]; q = 25; x0, y0, x1, y1 = max(0, x - q), max(0, y - q), min(W, x + w + q), min(H, y + h + q); s = np.s_[y0:y1, x0:x1]
        me = (num[s] == i).astype(np.uint8); c = max(cv2.findContours(me, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)
        (_, (d1, d2), _), hull, per = cv2.minAreaRect(c), cv2.contourArea(cv2.convexHull(c)), cv2.arcLength(c, True)
        near, far = (cv2.dilate(me, np.ones((k, k), np.uint8)) for k in (7, 41)); r1, r2, m = (near > 0) & (me == 0), (far > 0) & (near == 0), me > 0
        row = [a * RES ** 2, max(d1, d2) * RES, min(d1, d2) * RES, a / max(1, hull), a / max(1, d1 * d2), 12.57 * a / max(1, per * per)]
        for p in P: v = p[s]; row += [v[m].mean(), v[r1].mean() if r1.any() else 0, v[r2].mean() if r2.any() else 0]
        v = P[KINDS.index(kind) + 1][s][m]; row += [v.max(), np.percentile(v, 25)]
        for l in look: v = l[s]; row += [v[m].mean(), v[m].std(), v[m].mean() - (v[r1].mean() if r1.any() else 0), v[m].mean() - (v[r2].mean() if r2.any() else 0)]
        for k in ("green", "tee"): d = np.hypot(*(spots[k] - cen[i]).T) * RES if len(spots[k]) else np.array([]); d = np.sort(d[d > 1]); row += [d[0] if len(d) else 999, d[1] if len(d) > 1 else 999]
        rows.append(row)
    return np.nan_to_num(np.array(rows, np.float32))


def meet(num, ids, ref):
    """Objects against drawn objects: overlap, IoU, and whether the centre of one lies in the other."""
    rid = [r for r in np.unique(ref) if r]; A, B = {i: a for a, i in enumerate(ids)}, {r: b for b, r in enumerate(rid)}; I = np.zeros((len(ids), len(rid)))
    both = (num > 0) & (ref > 0); k, c = np.unique(np.stack([num[both], ref[both]]), axis=1, return_counts=True)
    for (i, r), n in zip(k.T, c):
        if i in A and r in B: I[A[i], B[r]] = n
    an, ar = np.bincount(num.ravel()), np.bincount(ref.ravel()); an, ar = np.array([an[i] for i in ids]), np.array([ar[r] for r in rid])
    C = np.zeros_like(I, bool)
    if I.size:
        cn, cr = (np.array(ndi.center_of_mass(x > 0, x, k)).reshape(-1, 2) for x, k in ((num, ids), (ref, rid)))
        at = lambda pic, c: pic[np.clip(np.round(c[:, 0]).astype(int), 0, pic.shape[0] - 1), np.clip(np.round(c[:, 1]).astype(int), 0, pic.shape[1] - 1)]
        C = (at(ref, cn)[:, None] == np.array(rid)[None]) | (at(num, cr)[None] == np.array(ids)[:, None]); D = (cn[:, None] - cr[None]) * RES
    else: D = np.zeros((*I.shape, 2))
    return I / np.maximum(1, an[:, None] + ar[None] - I) if I.size else I, C, D, rid


def pairs(M, ok):
    """One to one, best first."""
    out = []; M = np.where(ok, M, -1.0)
    while M.size and M.max() >= 0: i, j = np.unravel_index(M.argmax(), M.shape); out.append((int(i), int(j))); M[i], M[:, j] = -1, -1
    return out


# ---------------------------------------------------------------- 4: holes
def terrain(P, step=6):
    q = lambda a: cv2.resize(a, (a.shape[1] // step, a.shape[0] // step), interpolation=cv2.INTER_AREA)
    play = q(np.clip(P[1] + P[3] + P[4] + 0.7 * P[5], 0, 1)); return play, q(P[2]), step


def ways(P, tees, greens):
    """For every tee and green within a hole's length: what lies between them. tees, greens: (x, y, score) in pixels."""
    play, wet, step = terrain(P); H, W = play.shape; n = np.arange(H * W).reshape(H, W); cost = 1 + 5 * (1 - play) + 3 * wet; I, J, V = [], [], []
    for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
        a = np.s_[0:H - dy, max(0, -dx):W - max(0, dx)]; b = np.s_[dy:H, max(0, dx):W + min(0, dx)]; I.append(n[a].ravel()); J.append(n[b].ravel()); V.append(((cost[a] + cost[b]) / 2).ravel() * np.hypot(dx, dy))
    G = coo_matrix((np.concatenate(V), (np.concatenate(I), np.concatenate(J))), (H * W, H * W)).tocsr(); m = step * RES
    cell = lambda p: int(np.clip(p[1] / step, 0, H - 1)) * W + int(np.clip(p[0] / step, 0, W - 1)); out = []
    for gi, g in enumerate(greens):
        dist, prev = dijkstra(G, directed=False, indices=cell(g), return_predecessors=True, limit=620 / m * 6)
        reach = np.array([np.hypot(t[0] - g[0], t[1] - g[1]) * RES for t in tees])
        for ti, t in enumerate(tees):
            d = reach[ti]
            if not 70 <= d <= 600 or not np.isfinite(dist[cell(t)]): continue
            path, k = [], cell(t)
            while k >= 0: path.append(k); k = prev[k]
            way = np.array([(k % W, k // W) for k in path], float); long = np.hypot(*np.diff(way, axis=0).T).sum() * m; p, v = play.ravel()[path], wet.ravel()[path]; z = max(1, len(p) // 3)
            s = np.linspace(0, 1, 60)[:, None] * (np.array(g[:2]) - t[:2]) / step + np.array(t[:2]) / step; q = play[np.clip(s[:, 1].astype(int), 0, H - 1), np.clip(s[:, 0].astype(int), 0, W - 1)]
            off = lambda o: np.hypot(*(way - np.array(o[:2]) / step).T).min() * m
            row = [d, long / d, dist[cell(t)] * m / d, p.mean(), p[:z].mean(), p[z:2 * z].mean(), p[2 * z:].mean(), (p < 0.3).mean(), v.mean(), q.mean(), q[20:].mean(), g[2], t[2],
                   sum(off(o) < 15 for i, o in enumerate(greens) if i != gi), min([np.hypot(o[0] - t[0], o[1] - t[1]) * RES for i, o in enumerate(greens) if i != gi] or [999]),
                   sum(off(o) < 15 for i, o in enumerate(tees) if i != ti), (reach < d).sum()]
            out.append((ti, gi, row, way * step))
    return out


def same_hole(line, tee, green, scale):
    """A proposed tee and green against a drawn hole: the green within 20 yards of the line's end; the tee within 20 yards of its first third."""
    L = np.asarray(line, float) * scale; t, g = np.asarray(tee[:2]) * scale, np.asarray(green[:2]) * scale; seg = np.hypot(*np.diff(L, axis=0).T); total = seg.sum()
    s = np.linspace(0, total * 0.34, 60); cum = np.r_[0, np.cumsum(seg)]; first = np.stack([np.interp(s, cum, L[:, k]) for k in (0, 1)], 1)
    return np.hypot(*(L[-1] - g)) * YD <= 20 and np.hypot(*(first - t).T).min() * YD <= 20


def holes_from(judge, P, tees, greens, least):
    w = ways(P, tees, greens)
    if not w: return []
    s = judge.predict_proba(np.array([x[2] for x in w], np.float32))[:, 1]; M = np.zeros((len(greens), len(tees))); at = {}
    for x, v in zip(w, s): M[x[1], x[0]] = v; at[x[1], x[0]] = x
    out = [(M[g, t], at[g, t]) for g, t in zip(*linear_sum_assignment(-M)) if M[g, t] >= least]; return sorted(out, key=lambda x: -x[0])


# ---------------------------------------------------------------- the whole of it, on one course
def spots_of(P):
    out = {}
    for k in ("green", "tee"): _, _, cen, keep = pieces(P, k, 0.5); out[k] = cen[keep].reshape(-1, 2)
    return out


def look_of(pl): p = [pl[k].astype(np.float32) for k in (0, 1, 3, 4, 27)]; return [*p[:4], p[0] - p[4]]          # plants, red against green, brightness, infrared, plants against the 6 m round it


def detect(f, inside, model):
    pl = planes(f.img, inside); P = predict(model["first"], pl, inside); P = predict(model["second"], pl + around(P), inside); return P, objects(P, look_of(pl), model["judges"])


def objects(P, look, judges):
    out, spots = {}, spots_of(P)
    for kind in KINDS:
        j = judges[kind]; num, st, cen, keep = pieces(P, kind, j["pixel"]); X = describe(P, look, num, st, cen, keep, kind, spots); s = j["forest"].predict_proba(X)[:, 1] if len(X) and j["forest"] else np.ones(len(X))
        out[kind] = {"num": num, "ids": [i for i, v in zip(keep, s) if v >= j["least"]], "score": [float(v) for v in s if v >= j["least"]], "cen": cen}
    return out


def ends(o): return [(*o["cen"][i], s) for i, s in zip(o["ids"], o["score"])]


def f1(hit, said, real): return 2 * hit / max(1, said + real)


def train(gs, work, size=SIZE, say=print):
    """Everything learned, and what the training courses said about it when each was left out in turn."""
    t0, n = time.time(), len(gs); fr = [Frame.open(work / "naip" / f"{g.id}.tif") for g in gs]; tr = [truth(g, f) for g, f in zip(gs, fr)]
    look, firsts, seconds = [], [], []; part = work / "part" / hashlib.sha1(json.dumps([[g.id for g in gs], size]).encode()).hexdigest()[:10]; part.mkdir(parents=True, exist_ok=True)

    def once(name, make):
        """Kept on disk: a training that is stopped goes on where it was."""
        if not (at := part / f"{name}.joblib").exists(): v = make(); joblib.dump(v.astype(np.float16) if isinstance(v, np.ndarray) else v, part / "new", compress=3); (part / "new").replace(at); say(f"  {name}: {time.time() - t0:.0f} s")
        return joblib.load(at)
    for k, (f, (ins, lab, _)) in enumerate(zip(fr, tr)): pl = planes(f.img, ins); look.append(look_of(pl)); firsts.append(pick(pl, lab, ins, size["rows"], k)); del pl
    without = lambda sets, k: fit([s for i, s in enumerate(sets) if i != k], size)
    P1 = [once(f"first look at {gs[k].id}, by the others", lambda: predict(without(firsts, k), planes(fr[k].img, tr[k][0]), tr[k][0])) for k in range(n)]
    first = once("first look", lambda: fit(firsts, size)); del firsts
    for k in range(n): seconds.append(pick(planes(fr[k].img, tr[k][0]) + around(P1[k]), tr[k][1], tr[k][0], size["rows"], 50 + k))
    P2 = [once(f"second look at {gs[k].id}, by the others", lambda: predict(without(seconds, k), planes(fr[k].img, tr[k][0]) + around(P1[k]), tr[k][0])) for k in range(n)]
    second = once("second look", lambda: fit(seconds, size)); del seconds, P1; P2 = [p.astype(np.float32) for p in P2]
    judges, spots = {}, [spots_of(P) for P in P2]; wood = lambda: RandomForestClassifier(size["forest"], min_samples_leaf=2, max_features=0.3, class_weight="balanced_subsample", n_jobs=2, random_state=1)
    for kind in KINDS:
        best = None
        for cut in (0.08, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65):
            X, y, own, real = [], [], [], 0
            for k in range(n):
                num, st, cen, keep = pieces(P2[k], kind, cut); iou, _, _, rid = meet(num, keep, tr[k][2][kind]); real += len(rid); hit = {i for i, _ in pairs(iou, iou >= 0.3)}
                X.append(describe(P2[k], look[k], num, st, cen, keep, kind, spots[k])); y.append([i in hit for i in range(len(keep))]); own += [k] * len(keep)
            if not (own and any(map(any, y)) and not all(map(all, y))): continue
            X, y, own = np.concatenate([x for x in X if len(x)]), np.concatenate([np.array(v, bool) for v in y]), np.array(own); s = np.zeros(len(y))
            for k in set(own.tolist()): a = own != k; s[~a] = wood().fit(X[a], y[a]).predict_proba(X[~a])[:, 1] if 0 < y[a].sum() < a.sum() else y.mean()
            for least in np.arange(0.2, 0.71, 0.05):
                said = s >= least; v = f1((said & y).sum(), said.sum(), real)
                if best is None or v > best["f1"] + 1e-9: best = {"f1": float(v), "pixel": cut, "least": float(least), "precision": float((said & y).sum() / max(1, said.sum())), "recall": float((said & y).sum() / max(1, real)), "fit": (X, y)}
        if best is None: judges[kind] = {"pixel": 0.5, "least": 0.0, "forest": None}; continue
        judges[kind] = {**{k: v for k, v in best.items() if k != "fit"}, "forest": wood().fit(*best["fit"])}; say(f"  {kind}: " + " ".join(f"{k} {v:.2f}" for k, v in judges[kind].items() if k != "forest"))
    X, y, own, sets = [], [], [], []
    for k in range(n):
        ob = objects(P2[k], look[k], judges); T, G = ends(ob["tee"]), ends(ob["green"]); L = [fr[k].px(h["line"]) for h in gs[k].holes if len(h["line"]) > 1]; w = ways(P2[k], T, G); sets.append((T, G, L))
        X += [x[2] for x in w]; y += [any(same_hole(l, T[x[0]], G[x[1]], RES) for l in L) for x in w]; own += [k] * len(w)
    X, y, own, judge, least = np.array(X, np.float32), np.array(y, bool), np.array(own), None, 0.5
    if len(y) and 0 < y.sum() < len(y):
        judge, tries = wood().fit(X, y), {}
        for k in range(n):
            a = own != k
            if not 0 < y[a].sum() < a.sum(): continue
            j = wood().fit(X[a], y[a])
            for c in (0.1, 0.2, 0.3, 0.4, 0.5, 0.6): got = holes_from(j, P2[k], *sets[k][:2], c); hit = sum(any(same_hole(l, sets[k][0][x[0]], sets[k][1][x[1]], RES) for l in sets[k][2]) for _, x in got); v = tries.setdefault(c, [0, 0, 0]); v[0] += hit; v[1] += len(got); v[2] += len(sets[k][2])
        if tries: least = max(tries, key=lambda c: f1(*tries[c])); say(f"  holes: least {least}, right {tries[least][0]} of {tries[least][1]} proposed, {tries[least][2]} drawn")
    return {"first": first, "second": second, "judges": judges, "holes": {"forest": judge, "least": least}, "trained": [g.id for g in gs], "seconds": round(time.time() - t0)}


# ---------------------------------------------------------------- how good
def score(g, f, model):
    t0 = time.time(); inside, lab, refs = truth(g, f); P, ob = detect(f, inside, model); took = time.time() - t0; out = {"id": g.id, "name": g.name, "hectares": round(inside.sum() * RES ** 2 / 1e4, 1), "seconds": round(took, 1), "kinds": {}}; away = lab == SKIP
    best = np.zeros(f.hw, np.uint8)
    for v, kind in enumerate(KINDS, 1): best[np.isin(ob[kind]["num"], ob[kind]["ids"])] = v
    marks = {}
    for v, kind in enumerate(KINDS, 1):
        o = ob[kind]; ids = [i for i in o["ids"] if kind != "fairway" or away[o["num"] == i].mean() < 0.5]; iou, cen, D, rid = meet(o["num"], ids, refs[kind]); a, b = pairs(iou, iou >= 0.3), pairs(iou + 0.001, cen); d = np.array([D[i, j] for i, j in b]).reshape(-1, 2)
        use = inside & ~away; out["kinds"][kind] = {"drawn": len(rid), "said": len(ids), "hitIoU": len(a), "hitCentre": len(b), "off": [round(float(x) * YD, 2) for x in np.hypot(*d.T)], "shift": [round(float(x) * YD, 2) for x in (np.median(d, 0) * [-1, 1] if len(d) else (0, 0))], "pxBoth": int((use & (best == v) & (lab == v)).sum()), "pxEither": int((use & ((best == v) | (lab == v))).sum())}
        marks[kind] = (o["num"], {ids[i] for i, _ in b} | {ids[i] for i, _ in a}, ids, refs[kind], {rid[j] for _, j in a} | {rid[j] for _, j in b})
    T, G = ends(ob["tee"]), ends(ob["green"]); L = [f.px(h["line"]) for h in g.holes if len(h["line"]) > 1]; got = holes_from(model["holes"]["forest"], P, T, G, model["holes"]["least"]) if model["holes"]["forest"] else []; found, err = set(), []
    for _, x in got:
        for k, l in enumerate(L):
            if k not in found and same_hole(l, T[x[0]], G[x[1]], RES): found.add(k); err.append(round((np.hypot(*np.diff(x[3], axis=0).T).sum() - np.hypot(*np.diff(l, axis=0).T).sum()) * RES * YD, 1)); break
    out["holes"] = {"drawn": len(L), "said": len(got), "right": len(found), "lengthOff": err, "greenAtEnd": sum(any(np.hypot(*(l[-1] - np.array(q[:2]))) * RES * YD <= 20 for q in G) for l in L)}
    return out, marks, got


def view(f, marks, got, file, shrink=2):
    """The photograph with what was right (thin), what was proposed and is not drawn (yellow), and what was drawn and missed (red)."""
    im = f.img[[2, 1, 0]].transpose(1, 2, 0).copy(); col = {"fairway": (120, 220, 120), "water": (255, 160, 60), "tee": (255, 255, 0), "green": (0, 160, 0), "bunker": (200, 230, 255)}
    for kind, (num, hit, ids, ref, seen) in marks.items():
        for i in ids: c, _ = cv2.findContours((num == i).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE); cv2.drawContours(im, c, -1, col[kind] if i in hit else (0, 255, 255), 1 if i in hit else 2)
        for r in np.unique(ref):
            if r and r not in seen: c, _ = cv2.findContours((ref == r).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE); cv2.drawContours(im, c, -1, (0, 0, 255), 2)
    for s, x in got: cv2.polylines(im, [np.round(x[3]).astype(np.int32)], False, (255, 0, 255), 1)
    file.parent.mkdir(parents=True, exist_ok=True); cv2.imwrite(str(file), cv2.resize(im, None, fx=1 / shrink, fy=1 / shrink, interpolation=cv2.INTER_AREA) if shrink != 1 else im)


# ---------------------------------------------------------------- a draft
def outline_of(num, i, most=200):
    c = max(cv2.findContours((num == i).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea); eps = 0.8
    while len(r := cv2.approxPolyDP(c, eps, True)[:, 0]) > most: eps *= 1.4
    return r


def along(line, p):
    """How far a point is from a line, and how far along the line (0 to 1) it comes."""
    s = np.concatenate([np.linspace(a, b, 40) for a, b in zip(line[:-1], line[1:])]); d = np.hypot(*(s - np.asarray(p[:2])).T); return d.min() * RES, d.argmin() / max(1, len(s) - 1)


def propose(g, f, model, note, built=None):
    """Only what is empty is filled: whatever OpenStreetMap has on a hole stays as the app's own map builder made it (`built`)."""
    inside = f.paint(g.outline) > 0; P, ob = detect(f, inside, model); years = sorted({s["Year"] for s in note["photographs"] if s.get("Year")}); src = f"NAIP {'/'.join(map(str, years)) or 'year unknown'}"
    flip = lambda px: [[b, a] for a, b in f.ll(px)]; T, G = ends(ob["tee"]), ends(ob["green"]); feats, holes, L = [], [], []
    drawn = np.zeros(f.hw, np.uint8)
    for k, o, i in g.drawn: f.paint((o, i), drawn, KINDS.index(k) + 1)
    empty = lambda ref, par=None: {"ref": ref, "o": None, "par": par, "tee": None, "greenC": None, "line": [], "green": None, "tees": [], "fairways": [], "hazards": [], "marks": [], "teePts": {}}
    if g.holes:
        by = {str(h.get("ref")): h for h in (built or {}).get("holes", [])}; seen = set()
        for h in g.holes:
            if not str(h["ref"] or "").isdigit() or not 1 <= int(h["ref"]) <= 36 or h["ref"] in seen or len(h["line"]) < 2: continue
            seen.add(h["ref"]); m, l = by.get(h["ref"], {}), f.px(h["line"]); d = empty(int(h["ref"]), int(h["par"]) if str(h["par"]).isdigit() else None); d["line"], d["tee"], d["_lines"] = [[b, a] for a, b in h["line"]], [h["line"][0][1], h["line"][0][0]], "OpenStreetMap"
            for k in ("green", "tees", "fairways"): d[k] = m.get(k) or d[k]
            d["greenC"] = m.get("greenC") if m.get("green") else None; d["hazards"] = [{"kind": z["kind"], "poly": z["poly"]} for z in m.get("hazards", []) if z.get("kind") in ("bunker", "water") and len(z.get("poly") or []) >= 3]; holes.append(d); L.append(l)
    else:
        for n, (s, x) in enumerate(holes_from(model["holes"]["forest"], P, T, G, model["holes"]["least"])[:36], 1):
            way = cv2.approxPolyDP(np.round(x[3]).astype(np.int32), 14, False)[:, 0].astype(float); way[0], way[-1] = T[x[0]][:2], G[x[1]][:2]; d = empty(n); d["line"] = flip(way); d["tee"] = d["line"][0]; holes.append(d); L.append(way)
            feats.append({"type": "Feature", "geometry": {"type": "LineString", "coordinates": f.ll(way)}, "properties": {"kind": "hole", "score": round(float(s), 2), "source": src, "state": "draft", "hole": n, "numberKnown": False}})
    was = [{k: bool(h[k]) for k in ("green", "tees", "fairways")} for h in holes]
    for kind in ("green", "tee", "fairway", "bunker", "water"):
        for i, s in sorted(zip(ob[kind]["ids"], ob[kind]["score"]), key=lambda x: -x[1]):
            me = ob[kind]["num"] == i
            if (drawn[me] == KINDS.index(kind) + 1).mean() > 0.2: continue       # there already
            r, c, on = outline_of(ob[kind]["num"], i), ob[kind]["cen"][i], None
            if len(r) < 3: continue
            near = [(along(l, c), k) for k, l in enumerate(L)]
            if kind == "green": fit_ = [(np.hypot(*(L[k][-1] - c)) * RES, k) for _, k in near]; fit_ = [x for x in fit_ if x[0] <= 30]
            elif kind == "tee": fit_ = [(d, k) for (d, t), k in near if d <= 25 and t <= 0.45]
            elif kind == "fairway": fit_ = [(-float(me[tuple(np.clip(np.round(np.concatenate([np.linspace(a, b, 60) for a, b in zip(l[:-1], l[1:])])[:, ::-1]).astype(int), 0, np.array(f.hw) - 1).T)].mean()), k) for k, l in enumerate(L)]; fit_ = [x for x in fit_ if x[0] < -0.05]
            else: fit_ = [(d, k) for (d, _), k in near if d <= (60 if kind == "bunker" else 90)]
            if fit_:
                k = min(fit_)[1]; h = holes[k]; poly = flip(r); room = {"tee": ("tees", 12), "fairway": ("fairways", 12)}.get(kind)
                if kind == "green" and not h["green"]: h["green"], h["greenC"], on = poly, flip([c])[0], h["ref"]
                elif room and not was[k][room[0]] and len(h[room[0]]) < room[1]: h[room[0]].append(poly); on = h["ref"]
                elif kind in ("bunker", "water") and len(h["hazards"]) < 60: h["hazards"].append({"kind": kind, "poly": poly}); on = h["ref"]
            ring = f.ll(np.vstack([r, r[:1]])); feats.append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]}, "properties": {"kind": kind, "score": round(s, 2), "source": src, "state": "draft", "hole": on}})
    for h in holes: h.pop("_lines", None)
    return {"format": "gs2-aerial-draft/1", "state": "draft", "course": {"id": g.id, "name": g.name}, "source": src, "photographs": note["photographs"], "linesFrom": "OpenStreetMap (ODbL)" if g.holes else src, "numbersKnown": bool(g.holes),
            "type": "FeatureCollection", "features": feats, "mapdraft": {"op": "save", "layout": None, "baseVersion": 0, "noRef": True, "holes": holes}}


def main():
    a = argparse.ArgumentParser(description=__doc__.split("\n")[0]); a.add_argument("do", choices=["fetch", "train", "score", "propose"]); a.add_argument("area", type=Path); a.add_argument("work", type=Path); a.add_argument("--ids", required=True)
    a.add_argument("--model", type=Path); a.add_argument("--view", action="store_true"); a.add_argument("--maps", type=Path, help="maps.ndjson.gz from osm_read.mjs --maps: what is drawn already"); o = a.parse_args(); ids, file = o.ids.split(","), o.model or o.work / "model.joblib"; gs = grounds(o.area, ids)
    if o.do == "fetch":
        for g in gs: print(json.dumps(fetch(g, o.work)), flush=True)
        return
    if o.do == "train": m = train(gs, o.work, say=lambda s: print(s, flush=True)); joblib.dump(m, file, compress=3); print(f"trained on {len(gs)} courses in {m['seconds']} s, {file.stat().st_size / 1e6:.1f} MB"); return
    m = joblib.load(file); built = {x["id"]: x["map"] for x in lines(o.maps)} if o.maps else {}
    for g in gs:
        if g.id in m["trained"]: raise SystemExit(f"{g.name} ({g.id}) was a training course: a score on it says nothing")
        f = Frame.open(o.work / "naip" / f"{g.id}.tif")
        if o.do == "score":
            s, marks, got = score(g, f, m); print(json.dumps(s), flush=True); (o.work / "scores").mkdir(exist_ok=True); (o.work / "scores" / f"{g.id}.json").write_text(json.dumps(s))
            if o.view: view(f, marks, got, o.work / "views" / f"{g.id}.png")
        else:
            t0 = time.time(); d = propose(g, f, m, json.loads((o.work / "naip" / f"{g.id}.json").read_text()), built.get(g.id)); out = o.work / "drafts" / f"{g.id}.json"; out.parent.mkdir(exist_ok=True); out.write_text(json.dumps(d, separators=(",", ":")))
            print(json.dumps({"id": g.id, "name": g.name, "seconds": round(time.time() - t0, 1), "features": {k: sum(x["properties"]["kind"] == k for x in d["features"]) for k in ["hole"] + KINDS}, "holes": len(d["mapdraft"]["holes"]), "bytes": out.stat().st_size}), flush=True)


if __name__ == "__main__": sys.exit(main())
