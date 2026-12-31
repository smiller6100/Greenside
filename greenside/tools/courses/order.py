#!/usr/bin/env python3
"""Which prepared scorecards are published together, and in which order: `go` in src/courses/<state>.json, from what prove.mjs saw in the running app.

  python3 -I order.py <src/courses/wi.json> <proof.ndjson of prove.mjs> [more proof files, the later ones win]

  1        a first group a person chose (`go: 1` written by hand); it is not changed here, unless a card in it is held or was read once
  2, 3 ..  read twice and equal, nothing left to answer, every hole opened with distances, and the map measures EVERY hole as the scorecard prints it; twenty at a time
  50 ..    the same, but GS2 shows no distances (no map, or a map that is withheld): the course can be scored
  none     everything else: held, read once, a question open, a hole without distance, a map that numbers its holes another way. A person opens it.
Nothing is published by this. Standard library only."""
import json, sys
from pathlib import Path


def group(c, proof):
    if c.get("hold") or not c.get("second") or not proof or any(p.get("why") or p.get("waits") or p.get("errs") for p in proof): return None
    if any(b for p in proof for h in p.get("holes") or [] for b in h.get("bad") or []): return None
    if all(p.get("withheld") for p in proof): return 50
    f = c.get("fits"); return 2 if all(p.get("ok") for p in proof) and f and f[0] == f[1] else None


def order(cards, proofs, size=20):
    seen = {}
    for one in proofs:
        by = {}
        for p in one: by.setdefault(p["id"], {})[p["name"], p.get("layout")] = p          # (a course proved again in the same file: the last answer)
        seen.update({k: list(v.values()) for k, v in by.items()})
    n = {}
    for c in cards:
        was = c.pop("go", None); g = group(c, seen.get(c["id"], []))
        if was == 1 and c.get("second") and not c.get("hold"): c["go"] = 1
        elif g: c["go"] = g + n.get(g, 0) // size; n[g] = n.get(g, 0) + 1
    return n


def main(f, *proofs):
    cards = json.loads(Path(f).read_text()); n = order(cards, [[json.loads(l) for l in Path(p).read_text().splitlines() if l] for p in proofs])
    Path(f).write_text("[\n" + ",\n".join(json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in cards) + "\n]\n"); print(f, {"with distances": n.get(2, 0), "scored without": n.get(50, 0), "first": sum(c.get("go") == 1 for c in cards), "a person": sum("go" not in c for c in cards)})


if __name__ == "__main__": main(*sys.argv[1:])
