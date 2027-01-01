#!/usr/bin/env python3
"""How much of a state is done: courses with BOTH a complete map and an accurate scorecard, never the two counted apart and added.

  python3 -I coverage.py <src/courses folder> [--more <a folder of batches not in the repository, wi.json ..>] [--not <file: {"osm id": "closed for good" ..}>] [--layouts <folder of layouts.ts answers, wi.json ..>] [--opened <what prove.mjs wrote, proof.ndjson>] [--json]

  listed        the facilities of the state's list (OpenStreetMap)
  courses       listed, less a second drawing of the same facility and less what a person found to be closed for good or no golf course
  map           every hole drawn (complete), some, or none. Nine whole holes of a course that does not say its number are complete when its own scorecard has nine
  card          read twice from the club's own document and equal, nothing held; once; held for a person; read by software only (a draft, never counted as done)
  both          a complete map AND a card read twice: what counts towards 75% and 100%. `fits`: of those, the map measures every hole as the card prints it
With --layouts the map is held against the whole card, hole by hole (layouts.ts), and these are added:
  done          read twice, every hole of EVERY layout on that card drawn under its own number, and its length what the card prints: GS2's own check of the card asks nothing, and the real app opened every hole rightly: the only figure that counts as completed
  look          the same, but the real app keeps the map back or has not shown every hole of it yet (--opened): a person looks at the map first. Never counted as completed
  asks          the same, but GS2's own check of the card still asks something: the club prints no handicap or no par for a hole, or two pars. Never counted as completed
  fix           read twice and drawn, and named holes disagree (another number, a length off, a nine that is not drawn): a person corrects those
  drawn         no card yet, and the holes 1 to 9 or 1 to 18 are all drawn, each number the same times: only the card is missing
  few           one to three holes are not drawn; the card, or the count of nine or eighteen, says which
`both` stays as it was counted before, so that the two can be compared: it took a map for whole when OpenStreetMap had every par and index, and did not ask whether the card has more nines.
Nothing here says that a course is published, or that a person compared it: that is the administrators' work, and is counted in GS2. Standard library only."""
import argparse, json, math, sys
from pathlib import Path
rd = lambda p, d: json.loads(p.read_text()) if p.exists() else d


def opened_ok(lines):
    """What prove.mjs wrote: a facility counts when every course of it was opened, and every hole was right."""
    ok = {}
    for r in map(json.loads, filter(str.strip, lines)): ok[r["id"]] = ok.get(r["id"], True) and r.get("ok") is True
    return ok


def count(rows, cards, auto=(), out=(), lay=None, opened=None):
    """One state: rows of the list, prepared cards (a later one replaces an earlier one of the same course), software's drafts, and ids that are no course."""
    C = {c["id"]: c for c in cards}; A = {c["id"] for c in auto} - set(C); seen, n = set(), dict.fromkeys(("listed", "twice", "gone", "courses", "map", "some", "nomap", "card", "once", "held", "draft", "both", "fits", "maponly", "cardonly") + (("done", "look", "asks", "fix", "drawn", "few") if lay is not None else ()), 0)
    nine = lambda c: len(c.get("layouts") or []) == 1 and all(len(t["yards"].split()) == 9 for t in c["layouts"][0]["tees"])
    whole = lambda r, c: r.get("geo") == "complete" or bool(r.get("nine") and c and c.get("second") and not c.get("hold") and nine(c))
    good = lambda r: (r["id"].removeprefix("osm_") in C) * 2 + (r.get("geo") == "complete")
    for r in sorted(rows, key=good, reverse=True):                                                   # (of two drawings of one facility, the one that has the most counts)
        i = r["id"].removeprefix("osm_"); n["listed"] += 1
        if r["id"] in out or i in out: n["gone"] += 1; continue
        if r.get("twice") in seen: n["twice"] += 1; continue                                      # (two drawings name each other: the first one met stands)
        seen.add(r["id"]); n["courses"] += 1; g = r.get("geo"); c = C.get(i); m = whole(r, c); n["map" if m else "some" if g in ("partial", "layouts") else "nomap"] += 1
        done = bool(c and c.get("second") and not c.get("hold"))
        if c: n["held" if c.get("hold") else "card" if done else "once"] += 1
        elif i in A: n["draft"] += 1
        n["both"] += m and done; n["maponly"] += m and not done; n["cardonly"] += done and not m; f = (c or {}).get("fits"); n["fits"] += bool(m and done and f and f[0] == f[1])
        if lay is None: continue
        a = lay.get(r["id"], {}); v = a.get("verdict"); short = sum(1 for _ in a.get("open", ())) if v == "short" else 0
        if done: q = a.get("asks") or []; w = v == "whole" and not q; seen_ok = opened is None or opened.get(i) is True; n["done"] += w and seen_ok; n["look"] += w and not seen_ok; n["asks"] += v == "whole" and bool(q); n["fix"] += v != "whole" and (m or v == "open"); n["few"] += v == "short" and short <= 3
        elif not c or not done: n["drawn"] += bool(a.get("drawnWhole") or m); n["few"] += bool(0 < a.get("lacks", 0) <= 3 and not m)
    n["need75"] = math.ceil(0.75 * n["courses"]); return n


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); a.add_argument("folder", type=Path); a.add_argument("--more", type=Path); a.add_argument("--not", dest="gone", type=Path); a.add_argument("--layouts", type=Path); a.add_argument("--opened", type=Path); a.add_argument("--json", action="store_true"); o = a.parse_args(); out = rd(o.gone, {}) if o.gone else {}; T = {}; seen = opened_ok(o.opened.read_text().splitlines()) if o.opened else None
    for f in sorted((o.folder / "osm").glob("*.json")):
        s = f.stem; T[s] = count(json.loads(f.read_text())["rows"], rd(o.folder / f"{s}.json", []) + (rd(o.more / f"{s}.json", []) if o.more else []), rd(o.folder / "auto" / f"{s}.json", []), out, {x["id"]: x for x in rd(o.layouts / f"{s}.json", [])} if o.layouts else None, seen)
    if o.json: print(json.dumps(T, indent=1)); return
    K = [k for k in next(iter(T.values()))]; print("state  " + " ".join(f"{k:>8}" for k in K) + "     done")
    T["all"] = {k: sum(t[k] for t in T.values()) for k in K}
    for s, t in T.items(): print(f"{s:<6} " + " ".join(f"{t[k]:>8}" for k in K) + f"  {100 * t['done' if 'done' in t else 'both'] / max(1, t['courses']):5.1f}%")


if __name__ == "__main__": sys.exit(main())
