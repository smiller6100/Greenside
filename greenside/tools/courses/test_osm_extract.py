#!/usr/bin/env python3
"""osm_extract.py against a small made-up country. Needs pyosmium and shapely (pip install osmium shapely), as the program itself does.
Run: python3 tools/courses/test_osm_extract.py"""
import gzip, json, subprocess, sys, tempfile
from pathlib import Path
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import osmium
PASS = FAIL = 0


def ok(c, m):
    global PASS, FAIL
    if c: PASS += 1
    else: FAIL += 1; print("  FAIL:", m)


class World:
    def __init__(self): self.n, self.w, self.r, self.i = {}, {}, {}, 0
    def pts(self, l):
        out = []
        for p in l:
            if p not in self.n: self.i += 1; self.n[p] = (self.i, {})
            out.append(self.n[p][0])
        return out
    def way(self, i, l, **t): self.w[i] = (self.pts(l), {k.replace("__", ":"): v for k, v in t.items()}); return i
    def ring(self, i, la, lo, d=0.004, **t): return self.way(i, [(la, lo), (la, lo + d), (la + d, lo + d), (la + d, lo), (la, lo)], **t)
    def rel(self, i, ms, **t): self.r[i] = (ms, {k.replace("__", ":"): v for k, v in t.items()})
    def write(self, f, drop_ways=()):
        esc = lambda s: str(s).replace("&", "&amp;").replace('"', "&quot;")
        tg = lambda t: "".join(f'<tag k="{esc(k)}" v="{esc(v)}"/>' for k, v in t.items())
        x = ['<osm version="0.6">'] + [f'<node id="{i}" version="1" lat="{la}" lon="{lo}">{tg(t)}</node>' for (la, lo), (i, t) in sorted(self.n.items(), key=lambda q: q[1][0])]
        x += [f'<way id="{i}" version="1">{"".join(f"<nd ref=\"{n}\"/>" for n in ns)}{tg(t)}</way>' for i, (ns, t) in sorted(self.w.items()) if i not in drop_ways]
        x += [f'<relation id="{i}" version="1">{"".join(f"<member type=\"{t}\" ref=\"{r}\" role=\"{o}\"/>" for t, r, o in ms)}{tg(t)}</relation>' for i, (ms, t) in sorted(self.r.items())]
        src = Path(str(f) + ".osm"); src.write_text("\n".join(x) + "</osm>")
        with osmium.SimpleWriter(str(f), overwrite=True) as w:
            for o in osmium.FileProcessor(str(src)): w.add(o)


def country():
    w = World()
    # two states, side by side, with the border at 10.0; the west one's boundary is in two pieces
    w.way(1, [(50, 10), (50, 9), (51, 9), (51, 10)]); w.way(2, [(51, 10), (50, 10)]); w.way(3, [(50, 10), (50, 11), (51, 11), (51, 10)])
    for i, ms, c, n in ((901, [1, 2], "XX-WE", "West"), (902, [3, 2], "XX-EA", "East")): w.rel(i, [("way", m, "outer") for m in ms], boundary="administrative", ISO3166_2=c, name=n)
    for i in (901, 902): w.r[i][1]["ISO3166-2"] = w.r[i][1].pop("ISO3166_2")
    w.ring(10, 50.5, 9.5, leisure="golf_course", name="Inland Golf Club", website="https://x"); w.way(11, [(50.501, 9.501), (50.503, 9.503)], golf="hole", ref="1", par="4"); w.ring(12, 50.5031, 9.5031, 0.0002, golf="green")
    w.ring(20, 50.2, 9.999, leisure="golf_course", name="Border Links")           # a quarter in the west, three quarters in the east
    w.ring(30, 50.7, 9.2, leisure="golf_course")                                   # no name
    # a course in two outer pieces with a hole in it
    w.way(40, [(50.3, 9.3), (50.3, 9.304), (50.304, 9.304)]); w.way(41, [(50.304, 9.304), (50.304, 9.3), (50.3, 9.3)]); w.ring(42, 50.301, 9.301, 0.001); w.rel(43, [("way", 40, "outer"), ("way", 41, "outer"), ("way", 42, "inner")], type="multipolygon", leisure="golf_course", name="Pieces")
    # a lake across Inland, in two pieces, with an island; one piece lies far from the course
    w.way(50, [(50.502, 9.5), (50.502, 9.502), (50.6, 9.8)], note="shore"); w.way(51, [(50.6, 9.8), (50.6, 9.5), (50.502, 9.5)]); w.ring(52, 50.59, 9.6, 0.002); w.rel(53, [("way", 50, "outer"), ("way", 51, "outer"), ("way", 52, "inner")], type="multipolygon", natural="water", name="Long Lake")
    w.ring(60, 50.9, 9.9, natural="water")                                          # a pond nowhere near a course
    w.way(70, [(50.72, 9.0), (50.72, 9.4), (50.76, 9.4), (50.76, 9.0), (50.72, 9.0)], natural="water")  # its square touches nothing of the unnamed course
    w.way(90, [(50.0, 9.0), (50.0, 9.95), (50.01, 9.95)]); w.way(91, [(50.01, 9.95), (50.95, 9.95), (50.95, 9.94), (50.02, 9.94), (50.02, 9.0), (50.0, 9.0)]); w.rel(92, [("way", 90, "outer"), ("way", 91, "outer")], type="multipolygon", natural="water", name="Great Lake")  # its square is the whole state
    w.way(80, [(50.1, 9.1), (50.1, 9.104), (50.104, 9.104)], leisure="golf_course", name="Never Closed")
    return w


def run(pbf, work, *a, want=0):
    r = subprocess.run([sys.executable, str(HERE / "osm_extract.py"), str(pbf), str(work), *a], capture_output=True, text=True); ok(r.returncode == want, f"ends with {want}: {r.returncode} {r.stderr[-400:]}"); return r
def rows(d): return {json.loads(l)["ref"]: json.loads(l) for l in gzip.open(d / "ground.ndjson.gz", "rt")}
def shapes(d): return {x["k"]: x["e"] for x in map(json.loads, gzip.open(d / "shapes.ndjson.gz", "rt"))}


with tempfile.TemporaryDirectory() as t:
    t = Path(t); w = country(); w.write(t / "a.osm.pbf"); run(t / "a.osm.pbf", t / "o", "--area", "XX-WE", "--area", "XX-EA", "--source", "made up")
    W, E, sh, man = rows(t / "o/xx-we"), rows(t / "o/xx-ea"), shapes(t / "o/xx-we"), json.loads((t / "o/xx-we/manifest.json").read_text())
    ok(set(W) == {10, 20, 30, 43, 80}, f"every course of the west: {sorted(W)}"); ok(set(E) == {20}, f"and of the east: {sorted(E)}")
    ok(abs(W[20]["border"] - 0.25) < 0.01 and abs(E[20]["border"] - 0.75) < 0.01, "a course across the border is in both, with its share, and whole"); ok(W[20]["bounds"] == E[20]["bounds"] and W[20]["bounds"]["maxlon"] == 10.003, "not cut at the border")
    ok(W[80].get("open") is True and not W[10].get("open"), "an outline that does not close says so")
    ok({"w10", "w11", "w12", "r53"} <= set(W[10]["shapes"]) and "w60" not in sh, f"its ground, and no pond of another county: {W[10]['shapes']}"); ok("w70" not in W[30]["shapes"], "a lake that only comes near is not on it"); ok(not any("r92" in r["shapes"] for r in W.values()), "nor a great lake whose square is half the state")
    lake = sh["r53"]; ok([(m["ref"], m["role"], len(m["geometry"])) for m in lake["members"]] == [(50, "outer", 3), (51, "outer", 3), (52, "inner", 5)], "the lake with every piece, its island and their roles"); ok(sh["r43"]["members"][2]["role"] == "inner", "and so the course in pieces")
    ok(sh["w11"]["tags"] == {"golf": "hole", "ref": "1", "par": "4"} and sh["w11"]["geometry"][0] == {"lat": 50.501, "lon": 9.501}, "a hole as the map service sends it")
    ok(W[10]["tags"]["website"] == "https://x" and man["source"]["from"] == "made up" and "ODbL" not in man["licence"] and "Open Database License" in man["licence"], "the club's website, the source and the licence"); ok(man["found"] == 5 and man["acrossBorder"] == 1 and man["since"] is None, "counted")
    ok(set(rows(t / "o/xx-we")) and run(t / "a.osm.pbf", t / "p", "--whole", "All of it") and set(rows(t / "p/all-of-it")) == {10, 20, 30, 43, 80}, "a country's own file, whole")
    run(t / "a.osm.pbf", t / "two", "--area", "XX-EA", "--area", "XX-WE"); ok((t / "two/xx-we/manifest.json").exists() and rows(t / "two/xx-we") == W, "the second area of a run is as whole as the first")
    r = run(t / "a.osm.pbf", t / "o", "--area", "XX-NO", want=2); ok("no whole boundary" in r.stderr, "an area the file does not have is refused, not guessed")

    # the same file again, then an edited one
    run(t / "a.osm.pbf", t / "o", "--area", "XX-WE"); s = json.loads((t / "o/xx-we/manifest.json").read_text())["since"]; ok(s["same"] == 5 and not s["new"] and not s["gone"] and not s["changed"], f"nothing changed: {s}")
    w.w[10][1]["phone"] = "1"; w.w[11] = (w.pts([(50.501, 9.501), (50.5032, 9.5032)]), w.w[11][1]); w.ring(13, 50.5011, 9.5011, 0.0002, golf="tee"); del w.w[12]; del w.w[30]; w.ring(31, 50.8, 9.3, leisure="golf_course", name="New One"); w.write(t / "b.osm.pbf")
    run(t / "b.osm.pbf", t / "o", "--area", "XX-WE"); s = json.loads((t / "o/xx-we/manifest.json").read_text())["since"]
    ok(s["new"] == ["osm_w31"] and s["gone"] == ["osm_w30"], f"new and gone: {s}"); ok(s["changed"] == {"osm_w10": {"added": ["w13"], "removed": ["w12"], "edited": ["w11"]}}, f"which shapes changed; a phone number is no change: {s['changed']}")
    # a file that lacks a piece of the lake (an extract cut at a border): the piece stays named
    w.write(t / "c.osm.pbf", drop_ways=(51,)); run(t / "c.osm.pbf", t / "q", "--area", "XX-WE"); m = shapes(t / "q/xx-we")["r53"]["members"][1]; ok(m["ref"] == 51 and "geometry" not in m, "a piece the file does not have is named, never left out"); ok(rows(t / "q/xx-we")[10]["covered"] is True, "and the course's own ground is all there")
    # an interrupted run leaves no half file behind
    (t / "o/reducing-dead.osm.pbf").write_bytes(b"x"); w.ring(32, 50.85, 9.3, leisure="golf_course"); w.write(t / "d.osm.pbf"); run(t / "d.osm.pbf", t / "o", "--area", "XX-WE"); ok(not list((t / "o").glob("reducing-*")) and not list((t / "o/xx-we").glob("*.part")), "nothing half made is left"); ok(32 in rows(t / "o/xx-we"), "and the run goes on")
print(f"osm_extract: {PASS} passed, {FAIL} failed"); sys.exit(1 if FAIL else 0)
