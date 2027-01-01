"""The batch file, and the count of what is done. No network. Exits non-zero on a failure."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from pack import pack
from coverage import count, opened_ok
P = F = 0


def ok(c, m):
    global P, F
    P, F = P + bool(c), F + (not c)
    if not c: print("  FAIL:", m)


def refused(*a, **k):
    try: pack(*a, **k); return ""
    except SystemExit as e: return str(e)


C = lambda i, **k: {"id": i, "name": i, **k}
b = pack("wi", [C("w1", a=1), C("w2", a=2)], [C("w3", by="reader")], {"w4": {"year": 2024}}, None, {"cards": [C("w1", a=1), C("w2", a=1)], "ground": {"w4": {"year": 2022}}})
ok(b["gs2"] == "course-batch" and b["state"] == "wi" and [c["id"] for c in b["cards"]] == ["w2"] and len(b["auto"]) == 1 and list(b["ground"]) == ["w4"] and "list" not in b, "only what is new or changed goes in")
ok("twice" in refused("wi", [C("w1"), C("w1")]), "a course that is in it twice is refused"); ok("not a course" in refused("wi", [C("w1", by="reader")]), "a card read by software never goes in among the compared ones")
ok("not a course" in refused("wi", [], [C("w1")]) and "not a course" in refused("wi", [C("osm_w1")]), "nor the other way round, nor under another kind of number"); ok("nothing new" in refused("wi", [C("w1")], had={"cards": [C("w1")]}), "nothing new: no file")
ok("no name" in refused("wi", [{"id": "w1", "name": " "}]), "a course nobody could name does not go out, as the server would refuse the whole file"); ok("at most" in refused("wi", [C(f"w{k}") for k in range(1001)]), "never more than the server takes")

R = lambda i, g="complete", **k: {"id": "osm_" + i, "geo": g, **k}; Y = {"second": "2026-12-31"}
n = count([R("w1"), R("w2"), R("w3", "partial"), R("w4", "none"), R("w5"), R("w6"), R("w7")], [C("w1", **Y, fits=[18, 18]), C("w2", **Y, fits=[17, 18]), C("w3", **Y), C("w5"), C("w6", **Y, hold="two cards")], [C("w7"), C("w1")])
ok((n["courses"], n["map"], n["some"], n["nomap"]) == (7, 5, 1, 1), "maps counted by how much is drawn"); ok((n["card"], n["once"], n["held"], n["draft"]) == (3, 1, 1, 1), "cards counted by how they were read; a draft of a course with a card is not a second one")
ok((n["both"], n["fits"], n["maponly"], n["cardonly"]) == (2, 1, 3, 1), "done is a complete map AND a card read twice, of the same course; held, once and software never count"); ok(n["need75"] == 6, "75 percent, rounded up")
n = count([R("w1", twice="osm_w2"), R("w2", twice="osm_w1"), R("w3")], [C("w2", **Y)], (), {"osm_w3": "closed for good"}); ok((n["listed"], n["twice"], n["gone"], n["courses"]) == (3, 1, 1, 1), "a second drawing and a closed course are taken off the total, and said"); ok(n["card"] == n["both"] == 1, "and the drawing that has the card is the one that counts")
n = count([R("w1")], [C("w1", hold="x"), C("w1", **Y)]); ok(n["both"] == 1 and n["held"] == 0, "a later batch stands in place of the earlier card")
L = {f"osm_{k}": v for k, v in {"w1": {"verdict": "whole"}, "w2": {"verdict": "open", "open": ["7"]}, "w3": {"verdict": "short", "open": ["Blue 1", "Blue 2"]}, "w4": {"verdict": "no card", "drawnWhole": True, "lacks": 0}, "w5": {"verdict": "no card", "drawnWhole": False, "lacks": 1}, "w6": {"verdict": "whole"}, "w7": {"verdict": "whole", "asks": ["si-missing"]}, "w8": {"verdict": "whole", "asks": ["par-choice"]}}.items()}
n = count([R("w1", "partial"), R("w2"), R("w3"), R("w4", "partial"), R("w5", "partial"), R("w6"), R("w7"), R("w8")], [C("w1", **Y), C("w2", **Y), C("w3", **Y), C("w6", **Y, hold="two cards"), C("w7", **Y), C("w8", **Y)], (), (), L)
ok(n["done"] == 1, "completed: read twice, and every hole of every layout on the card drawn at its length; not one with a hole that differs, a nine that is not drawn, or a card that is held"); ok(n["asks"] == 2, f"a card without a handicap for every hole, or with two pars for one, is not complete ({n['asks']})"); ok(n["fix"] == 2 and n["drawn"] == 2 and n["few"] == 2, f"what is left is said apart: a correction, only the card, one to three holes ({n['fix']}, {n['drawn']}, {n['few']})")
O = opened_ok(['{"id":"w1","ok":true}', '', '{"id":"w2","ok":true}', '{"id":"w2","ok":false,"withheld":true}']); z = [count([R("w1"), R("w2"), R("w3")], [C("w1", **Y), C("w2", **Y), C("w3", **Y)], (), (), {f"osm_w{k}": {"verdict": "whole"} for k in (1, 2, 3)}, o) for o in (O, None)]
ok((z[0]["done"], z[0]["look"], z[1]["done"]) == (1, 2, 3), f"a course the app kept the map back of, also one of two under one outline, or that was never opened, waits for a look ({z[0]['done']}, {z[0]['look']})")
T = lambda n, k=1: {"layouts": [{"name": str(j), "tees": [{"yards": " ".join(["300"] * n)}]} for j in range(k)]}; N = {"nine": 1, "holes": 9}
n = count([R(f"w{k}", "partial", **N) for k in range(1, 7)] + [R("w7", "partial", lack=[4])], [C("w1", **Y, **T(9)), C("w2", **Y, **T(18)), C("w3", **T(9)), C("w4", **Y, **T(9), hold="old"), C("w5", **Y, **T(9, 2)), C("w7", **Y, **T(9))])
ok((n["map"], n["some"], n["both"]) == (1, 6, 1), "nine whole holes are a complete map only with the course's own nine-hole card, read twice; an eighteen, a second nine, one reading, a held card or a hole that is missing leave it in part")
print(f"{P} passed, {F} failed"); sys.exit(1 if F else 0)
