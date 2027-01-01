#!/usr/bin/env python3
"""Greens and tees that aerial_net.py found on the public photographs, written for Build Course (src/courses/ground/<state>.json).

  python3 -I aerial_ground.py <work> <prepared cards.json> <out.json>        only courses with a prepared card: its hole count says how many greens to expect

These are places to look at, never holes: Build Course uses them only where the map has fewer greens than the card has holes, marks what it makes of them
as unsure, and a person accepts each hole. Standard library only."""
import json, sys
from pathlib import Path


def pick(found, n, part, most):
    """The n best, and what is nearly as good as the last of them."""
    s = sorted(found, key=lambda q: -q["score"])
    if not s: return []
    least = part * s[min(n, len(s)) - 1]["score"]
    return [[round(v, 6) for v in q["c"]] for q in s if q["score"] >= least][:most]


def ground(cand, year, holes):
    thin = lambda l: [[round(v, 6) for v in p] for p in l]
    return {"year": year, "greens": pick(cand["greens"], holes, .8, holes + 12), "tees": pick(cand["tees"], 2 * holes, .5, holes * 11), "fairways": [thin(l) for l in cand["fairways"]]}


def holes_of(course):
    return sum(len(l["tees"][0]["yards"].split()) for l in course["layouts"])


def main(work, cards, out):
    done = {}
    for c in sorted(json.loads(Path(cards).read_text()), key=lambda c: c["id"]):
        f, p, n = Path(work) / "cand" / f"osm_{c['id']}.json", Path(work) / "naip" / f"osm_{c['id']}.json", holes_of(c)
        if not f.exists() or not p.exists() or n < 9: continue
        year = max(q["Year"] for q in json.loads(p.read_text())["photographs"]); g = ground(json.loads(f.read_text()), year, n)
        if len(g["greens"]) >= n: done[c["id"]] = g
        else: print("too few greens on the photograph:", c["id"], len(g["greens"]), "of", n)
    Path(out).parent.mkdir(parents=True, exist_ok=True); Path(out).write_text("{\n" + ",\n".join(f"{json.dumps(k)}:{json.dumps(v, separators=(',', ':'))}" for k, v in done.items()) + "\n}\n")
    print(len(done), "courses,", Path(out).stat().st_size, "bytes")


if __name__ == "__main__": main(*sys.argv[1:4])
