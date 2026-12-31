"""Which prepared scorecards may be published together. No network. Exits non-zero on a failure."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from order import order
P = F = 0


def ok(c, m):
    global P, F
    P, F = P + bool(c), F + (not c)
    if not c: print("  FAIL:", m)


C = lambda i, **k: {"id": i, "batch": 6, "second": "2026-12-31", "fits": [18, 18], **k}
Y = lambda i, **k: {"id": i, "name": i, "ok": True, "holes": [{"num": 1, "bad": []}], **k}
def go(card, *proofs): c = [dict(card)]; order(c, [list(proofs)]); return c[0].get("go")
ok(go(C("a"), Y("a")) == 2, "read twice, plays, and the map measures every hole: published with the others")
ok(go(C("a")) is None, "never opened in the app: a person"); ok(go(C("a", second=None), Y("a")) is None, "read once: a person")
ok(go(C("a", fits=[17, 18]), Y("a")) is None and go(C("a", fits=None), Y("a")) is None, "one hole the map measures another way, or not measured: a person")
ok(go(C("a", hold="two cards"), Y("a")) is None, "held: a person"); ok(go(C("a"), Y("a", ok=False, waits="Hole 3 is printed par 4 or 5", why="kept")) is None, "a question open: a person")
ok(go(C("a"), Y("a", ok=False, holes=[{"num": 1, "bad": ["no distance"]}])) is None, "a hole without its distance: a person")
ok(go(C("a", fits=None), Y("a", ok=False, withheld=True)) == 50, "no map, or one that is withheld: it can be scored")
ok(go(C("a"), Y("a"), Y("a", name="other", ok=False, withheld=True)) is None, "one course of the club with distances and one without: a person")
ok(go(C("a", go=1)) == 1 and go(C("a", go=1, second=None)) is None and go(C("a", go=3)) is None, "a first group somebody chose stays; any other is worked out again")
c = [C(f"w{k}") for k in range(45)]; order(c, [[Y(x["id"]) for x in c]]); ok([sum(x["go"] == g for x in c) for g in (2, 3, 4)] == [20, 20, 5], "twenty at a time")
c = [C("a")]; order(c, [[Y("a", ok=False, why="kept")], [Y("a")]]); ok(c[0]["go"] == 2, "proved again later: the later answer counts"); order(c, []); ok("go" not in c[0], "nothing is left over from before")
print(f"{P} passed, {F} failed"); sys.exit(1 if F else 0)
