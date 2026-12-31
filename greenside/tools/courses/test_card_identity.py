#!/usr/bin/env python3
"""card_identity.py: whose card is it. Made-up courses, no network. Run: python3 tools/courses/test_card_identity.py"""
import os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import card_identity as c

PASS = FAIL = 0
def ok(v, m):
    global PASS, FAIL
    if v: PASS += 1
    else: FAIL += 1; print("  FAIL:", m)

R = random.Random(4)
def course(n=18): return {i + 1: R.choice([R.randint(130, 210), R.randint(300, 440), R.randint(300, 440), R.randint(300, 440), R.randint(470, 560)]) for i in range(n)}
MAPS = {f"c{i}": course() for i in range(400)}; OWN = MAPS["c7"]
def card(h, off=6, scale=1.0, lost=()): return [None if i in lost else round(h[i + 1] * scale + R.gauss(0, off)) for i in range(len(h))]

# the ground says whose card it is
g = c.ground([card(OWN), card(OWN, scale=0.93), card(OWN, scale=0.82)], "c7", MAPS); ok(g["says"] == "this" and g["compared"] >= 390, f"a card follows its own course, among 400: {g}")
ok(c.ground([card(OWN, lost=(2, 9, 14))], "c7", MAPS)["says"] == "this", "with three holes that could not be read")
g = c.ground([card(MAPS["c9"])], "c7", MAPS); ok(g["says"] == "another" and g["is"] == "c9", f"another course's card says whose it is: {g}")
strange = course(); g = c.ground([card(strange)], "c7", MAPS); ok(g["says"] == "not-this", f"a card of a course nobody has mapped is not this one's: {g}")
turned = {i: OWN[(i + 8) % 18 + 1] for i in range(1, 19)}; g = c.ground([card(turned)], "c7", MAPS); ok(g["says"] == "this" and g.get("nines") == "swapped", f"its nines the other way round: its own ground, and it says so: {g}")
ok(c.ground([card(OWN)], "x", MAPS)["says"] == "another", "a course without a map, a card that follows a mapped one: another's")
ok(c.ground([card(strange)], "x", MAPS)["says"] == "nothing", "no map, no match: the ground says nothing, which is not a yes")
ok(c.ground([card(strange)[:5]], "c7", MAPS) is None and c.ground([], "c7", MAPS) is None, "too few holes to compare: nothing at all")
flat = {f"f{i}": {k + 1: 120 for k in range(18)} for i in range(3)}; g = c.ground([[120] * 18], "f1", flat); ok(g["says"] == "nothing", f"three courses with the same lengths cannot be told apart: {g}")
wrong = sum(c.ground([card(MAPS[f"c{i}"], off=9)], "c7", MAPS)["says"] == "this" for i in range(20, 140)); ok(wrong == 0, f"120 cards of other courses: none is said to be this one's ({wrong})")
own = sum(c.ground([card(MAPS[f"c{i}"], off=8)], f"c{i}", MAPS)["says"] == "this" for i in range(20, 140)); ok(own >= 114, f"120 cards of their own courses: {own} are known by the ground")
ok(c.drawn({"holes": [{"ref": 1, "yards": 300}, {"ref": 1, "yards": 310}]}) == {} and c.drawn({"holes": [{"ref": i, "yards": 300} for i in range(1, 6)]}) == {}, "a map with a number twice, or with five holes, is not compared")
ok(len(c.drawn({"holes": [{"num": i, "teeToGreenYds": 300 + i} for i in range(1, 19)]})) == 18, "a map with its holes numbered is")

# what is printed on it
P = {"phone": "+1 (608) 555-0134", "street": "4635 Odana Road"}
ok(c.printed("Call 608.555.0134 for tee times", P) == ["phone"], "the telephone number, however it is written"); ok(c.printed("4635 W. Odana Rd, Anytown", P) == ["street"], "the street with its number"); ok(c.printed("4635 Elm Street", P) == [] and c.printed("Odana Road", P) == [], "not the number alone, nor the street alone")
ok(c.printed("www.elmridgegolf.example", {}, "https://www.elmridgegolf.example/course/") == ["website"], "the website"); ok(c.printed("", None) == [] and c.printed("x", {"phone": "555"}) == [], "nothing printed, nothing found")

# together
V = lambda **k: c.verdict(**k)["state"]
ok(V() == "open", "only that it is on the club's site: nothing is taken from it"); ok(V(gr={"says": "this", "holes": 18, "compared": 400}) == "proved", "the ground alone is proof")
ok(V(name=True) == "likely" and V(name=True, address=["phone"]) == "proved", "the name alone waits for a person; with the club's telephone it is proof")
ok(V(address=["phone"], others=True) == "open" and V(name=True, address=["phone"], others=True) == "likely", "at a club with several courses its telephone does not say which one")
ok(V(name=True, site="name and phone") == "proved" and V(name=True, site="name and phone", others=True) == "likely" and V(name=True, site="name") == "likely", "a website that is this course's by its place counts beside the name, not where there are several courses")
ok(V(name=True, file=True, others=True) == "proved" and V(file=False, name=True, others=True) == "open", "the file's name for one of several courses; and against it")
for gr in ({"says": "another", "is": "c9"}, {"says": "not-this"}): ok(V(name=True, address=["phone", "street"], file=True, others=True, gr=gr) == "open", f"whatever is printed on it, not when the ground says {gr['says']}")
v = c.verdict(name=True, address=["phone"], shared=["Oak Golf Club"]); ok(v["state"] == "open" and any("Oak" in x for x in v["against"]), "the same document found for another course"); ok(V(name=True, shared=["Oak"], gr={"says": "this", "holes": 18, "compared": 9}) == "proved", "unless the ground says it is this one's")
v = c.verdict(name=True, gr={"says": "this", "holes": 18, "compared": 400, "nines": "swapped"}); ok(any("other way round" in x for x in v["for"]) and v["ground"]["nines"] == "swapped", "the evidence is written down, the nines the other way round among it")
print(f"\n{PASS} passed, {FAIL} failed"); sys.exit(1 if FAIL else 0)
