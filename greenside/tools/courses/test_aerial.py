#!/usr/bin/env python3
"""aerial.py on made-up photographs of made-up courses: no network, a few seconds.   python tools/courses/test_aerial.py"""
import gzip, json, sys, tempfile, types
from pathlib import Path
import cv2, numpy as np, rasterio
from rasterio.transform import from_origin
sys.path.insert(0, str(Path(__file__).parent)); import aerial as A

good, bad = [], []
def check(what, ok): print(("ok   " if ok else "FAIL ") + what); (good if ok else bad).append(what)
CRS, H, W = "EPSG:26916", 420, 460
LOOK = {0: (95, 110, 70, 140), 1: (100, 140, 85, 190), 2: (50, 70, 80, 25), 3: (115, 155, 95, 200), 4: (120, 165, 100, 215), 5: (215, 205, 170, 210)}      # red, green, blue, infrared


def course(seed, holes=4):
    """Holes side by side: a tee box, a fairway, a green with two bunkers; a pond. Returns the course as osm_extract.py keeps it, its shapes and its picture."""
    r = np.random.default_rng(seed); lab, cid = np.zeros((H, W), np.uint8), f"w{seed}"; tf = from_origin(350000 + 5000 * seed, 4800000, A.RES, A.RES); f = A.Frame(np.zeros((4, H, W), np.uint8), tf, CRS); shapes = {}
    def put(tags, p, closed=True, v=None):
        if v is not None: cv2.fillPoly(lab, [np.round(p).astype(np.int32)], v)
        k = f"w{seed * 1000 + len(shapes)}"; g = [{"lat": b, "lon": a} for a, b in f.ll(np.vstack([p, p[:1]]) if closed else p)]; shapes[k] = {"type": "way", "id": int(k[1:]), "geometry": g, "tags": tags}
    oval = lambda x, y, a, b: np.array([(x + a * np.cos(t), y + b * np.sin(t)) for t in np.linspace(0, 6.283, 24, endpoint=False)]); wide = W / holes
    for n in range(holes):
        x, up = wide * (n + 0.5) + r.uniform(-6, 6), n % 2; Y = (lambda y: H - y) if up else (lambda y: y); tee, green = (x, Y(50)), (x, Y(355))
        put({"golf": "fairway"}, oval(x, Y(215), 20, 100), v=1); put({"golf": "tee"}, np.array([(x - 7, tee[1] - 9), (x + 7, tee[1] - 9), (x + 7, tee[1] + 9), (x - 7, tee[1] + 9)]), v=3); put({"golf": "green"}, oval(*green, 17, 19), v=4)
        for s in (-1, 1): put({"golf": "bunker"}, oval(x + 29 * s, green[1] + 5 * s, 6, 9), v=5)
        put({"golf": "hole", "ref": str(n + 1), "par": "4"}, np.array([tee, (x, Y(215)), green]), closed=False)
    if seed != 1: put({"natural": "water"}, oval(wide * 1.0, H / 2, 13, 34), v=2)          # the first course has none: a kind that is not there must not stop the training
    img = np.stack([np.choose(lab, [LOOK[k][b] for k in range(6)]) for b in range(4)]).astype(np.float32); trees = cv2.GaussianBlur(r.normal(0, 60, (H, W)).astype(np.float32), (0, 0), 3) * (lab == 0)
    img = np.stack([cv2.GaussianBlur(b + 3 * trees + r.normal(0, 4, (H, W)), (0, 0), 0.7) for b in img]).clip(0, 255).astype(np.uint8)
    box = np.array([(4, 4), (W - 5, 4), (W - 5, H - 5), (4, H - 5)], float); put({"leisure": "golf_course"}, box); shapes[cid] = shapes.pop(list(shapes)[-1]); ll = f.ll(box)
    b = {"minlon": min(p[0] for p in ll), "maxlon": max(p[0] for p in ll), "minlat": min(p[1] for p in ll), "maxlat": max(p[1] for p in ll)}
    return {"id": f"osm_{cid}", "tags": {"name": f"Course {seed}"}, "bounds": b, "shapes": [k for k in shapes if k != cid]}, shapes, img, tf


with tempfile.TemporaryDirectory() as d:
    d = Path(d); made = [course(s) for s in (1, 2, 3, 4)]; (d / "area").mkdir(); (d / "naip").mkdir()
    for name, rows in (("ground", [m[0] for m in made]), ("shapes", [{"k": k, "e": e} for m in made for k, e in m[1].items()])):
        with gzip.open(d / "area" / f"{name}.ndjson.gz", "wt") as f: f.write("".join(json.dumps(x) + "\n" for x in rows))
    for c, _, img, tf in made:
        with rasterio.open(d / "naip" / f"{c['id']}.tif", "w", driver="GTiff", height=H, width=W, count=4, dtype="uint8", crs=CRS, transform=tf) as t: t.write(img)
    ids = [m[0]["id"] for m in made]; gs = A.grounds(d / "area", ids); f = A.Frame.open(d / "naip" / f"{ids[3]}.tif")
    p = np.array([[10.0, 20.0], [300.0, 100.0]]); check("a pixel goes to the world and back", np.abs(f.px(f.ll(p)) - p).max() < 0.1)
    inside, lab, refs = A.truth(gs[3], f); check("the drawn shapes are read: 4 greens, 4 tees, 8 bunkers, 4 fairways, 1 water", [len(np.unique(refs[k])) - 1 for k in ("green", "tee", "bunker", "fairway", "water")] == [4, 4, 8, 4, 1])
    i, c, _, _ = A.meet(refs["green"], [int(v) for v in np.unique(refs["green"]) if v], refs["green"]); check("a shape against itself is a hit, against the others none", np.allclose(np.diag(i), 1) and i.sum() == len(i) and c.sum() == len(c))
    model = A.train(gs[:3], d, dict(rows=700, trees=12, forest=40), say=lambda s: None); s, marks, got = A.score(gs[3], f, model); k = s["kinds"]; print("    ", {x: (v["hitIoU"], v["said"], v["drawn"]) for x, v in k.items()}, s["holes"])
    check("greens and bunkers of a course it has not seen are found", k["green"]["hitIoU"] == 4 and k["green"]["said"] <= 5 and k["bunker"]["hitIoU"] >= 7); check("their centres are within two yards", max(k["green"]["off"]) < 2)
    check("tee and green are paired as drawn", s["holes"]["right"] >= 3)
    bare = A.grounds(d / "area", [ids[3]])[0]; bare.drawn, bare.holes = [], []; note = {"photographs": [{"Year": 2022}]}; dr = A.propose(bare, f, model, note)
    check("a course nobody has drawn gets a draft; every feature says what, how sure and from where", dr["features"] and all(x["properties"]["state"] == "draft" and x["properties"]["source"] == "NAIP 2022" and 0 <= x["properties"]["score"] <= 1 and x["properties"]["kind"] in A.KINDS + ["hole"] for x in dr["features"]))
    hs = dr["mapdraft"]["holes"]; lat = gs[3].bounds["minlat"] <= hs[0]["line"][0][0] <= gs[3].bounds["maxlat"]; check("the holes are in the mapper's form: latitude first, green and centre together, no number claimed", lat and all((h["green"] is None) == (h["greenC"] is None) and len(h["line"]) >= 2 for h in hs) and not dr["numbersKnown"])
    part = A.grounds(d / "area", [ids[3]])[0]; part.drawn = [x for x in part.drawn if x[0] != "green"]; mine = [[43.3, -88.3], [43.3, -88.3001], [43.3001, -88.3]]; dr = A.propose(part, f, model, note, {"holes": [{"ref": 1, "green": mine, "greenC": mine[0]}]}); hs = {h["ref"]: h for h in dr["mapdraft"]["holes"]}
    check("a green that is there stays, a missing one is filled at the end of its own line", hs[1]["green"] == mine and sum(bool(h["green"]) for h in hs.values()) == 4); check("what is drawn already is not proposed again", not any(x["properties"]["kind"] == "bunker" for x in dr["features"]))
    A.urllib.request.urlopen = lambda *a, **k: (_ for _ in ()).throw(AssertionError("network")); (d / "naip" / f"{ids[0]}.json").write_text('{"kept": 1}'); check("a photograph that is there is not asked for again", A.fetch(gs[0], d) == {"kept": 1})
print(f"{len(good)} passed, {len(bad)} failed"); sys.exit(1 if bad else 0)
