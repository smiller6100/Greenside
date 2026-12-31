"""What Build Course is given from the photographs. No network, no photographs. Exits non-zero on a failure."""
import json, sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from aerial_ground import holes_of, main, pick
P = F = 0


def ok(c, m):
    global P, F
    P, F = P + bool(c), F + (not c)
    if not c: print("  FAIL:", m)


q = lambda s, a=43.12345678: {"score": s, "c": [a, -88.1]}
ok(pick([], 9, .8, 21) == [], "nothing found, nothing given")
ok(len(pick([q(.9)] * 9 + [q(.75), q(.5)], 9, .8, 21)) == 10, "the nine best and one nearly as good; the weak one is left out")
ok(len(pick([q(.9)] * 40, 9, .8, 21)) == 21, "never more than the most")
ok(pick([q(.3), q(.9, 42.0)], 1, .8, 21) == [[42.0, -88.1]], "the best first, whatever the order; six decimals")
tee = lambda n: {"name": "White", "yards": " ".join(["400"] * n)}
ok(holes_of({"layouts": [{"tees": [tee(18)]}, {"tees": [tee(9)]}]}) == 27, "every nine of the club counts")
with tempfile.TemporaryDirectory() as d:
    d = Path(d); [(d / k).mkdir() for k in ("cand", "naip")]
    def course(i, greens, photo=True):
        (d / "cand" / f"osm_{i}.json").write_text(json.dumps({"greens": [q(.9, 43 + k / 100) for k in range(greens)], "tees": [q(.5)] * 30, "fairways": [[[43.12345678, -88.1], [43.2, -88.1], [43.1, -88.2]]]}))
        if photo: (d / "naip" / f"osm_{i}.json").write_text(json.dumps({"photographs": [{"Year": 2022}, {"Year": 2020}]}))
        return {"id": i, "layouts": [{"tees": [tee(9)]}]}
    (d / "cards.json").write_text(json.dumps([course("w3", 11), course("w1", 9), course("w2", 8), course("w4", 9, False), {"id": "w9", "layouts": [{"tees": [tee(9)]}]}]))
    main(d, d / "cards.json", d / "out" / "wi.json"); o = json.loads((d / "out" / "wi.json").read_text())
    ok(list(o) == ["w1", "w3"], "a course with fewer greens than holes, without a photograph or never looked at is not in the file")
    ok(o["w3"]["year"] == 2022 and len(o["w3"]["greens"]) == 11 and o["w3"]["fairways"][0][0] == [43.123457, -88.1], "the year of the photograph goes with it")
print(f"{P} passed, {F} failed"); sys.exit(1 if F else 0)
