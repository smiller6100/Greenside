#!/usr/bin/env python3
"""How right is card_read.py? Its answers against cards that were read twice, blind, from the clubs' own pictures (src/courses/<state>.json).

  card_accuracy.py <cards.json> <folder of card_read results, <id>.json> [--list]

Counted by field, hole by hole. The number that matters is "wrong although sure": a value the reader called agreed or adds-up, and that is not what the
card says. The checked cards are never an input of the reader: they are only opened here.
"""
import json, sys
from collections import Counter, defaultdict
from pathlib import Path

SURE = ("agreed", "adds-up")
nums = lambda s: [x for x in str(s or "").split()]


def truth(c):
    """Every printed row of a checked card: (field, name, values, totals)."""
    out = []
    for l in c["layouts"]:
        both = lambda v, r: [next(("/".join(map(str, w["options"])) for w in r.get("two") or [] if w["hole"] == i + 1), x) for i, x in enumerate(v)]   # a box that prints two values is right when both were read
        for t in l["tees"]: out.append(("yards", t["name"], both(nums(t["yards"]), next((r for r in l["lines"] if r["kind"] == "yards" and r["label"] == t["name"]), {})), t.get("printed") or {}))
        for r in l["lines"]:
            if r.get("values"): out.append((r["kind"], r["label"], both(nums(r["values"]), r), r.get("printed") or {}))
    return out


def same(a, b): return str(a) == str(b) or str(a).split("/")[0] == str(b).split("/")[0] and "/" not in f"{a}{b}"


def score(card, got):
    n = defaultdict(Counter); bad = []; want = truth(card); pairs = []
    for w, (field, name, vals, tot) in enumerate(want):          # each printed row has one read row, the most alike first; the same read row never answers for two
        for j, r in enumerate(got["rows"]):
            if r["kind"] == field:
                for i in range(0, max(1, len(r["values"]) - len(vals) + 1), 9): pairs.append((-sum(same(x, y) for x, y in zip(vals[r["holes"][0] - 1 if len(r["values"]) < len(vals) else 0:], r["values"][i:])), w, j, i))
    mine, used = {}, set()
    for hit, w, j, i in sorted(pairs):
        if w not in mine and (j, i) not in used: mine[w] = (got["rows"][j], i, -hit); used.add((j, i))
    for w, (field, name, vals, tot) in enumerate(want):
        c = mine.get(w); hit = c[2] if c else 0; f = n[field]; f["cells"] += len(vals)
        if hit < len(vals) * 0.3 or hit < 4: f["row not found"] += len(vals); bad.append((field, name, "row not found")); continue
        r, i, _ = c; at = r["holes"][0] - 1 if len(r["values"]) < len(vals) and r["holes"][0] == 10 else 0; r = {**r, "values": [None] * at + r["values"][i:i + len(vals)]}; sure = r["sure"] in SURE
        for h, (x, y) in enumerate(zip(vals, r["values"] + [None] * 18)):
            k = "right" if y is not None and same(x, y) else "not read" if y is None else "wrong"; f[k] += 1; f["sure"] += sure; f["wrong although sure"] += sure and k == "wrong"
            if k == "wrong": bad.append((field, name, f"hole {h + 1}: card {x}, read {y}{' SURE' if sure else ''}"))
        for k in ("out", "in", "tot"):
            if tot.get(k) and len(vals) == len(c[0]["values"]): n["totals"]["cells"] += 1; n["totals"]["right" if r.get(k) == tot[k] else "not read" if r.get(k) is None else "wrong"] += 1
    want = [(t.get("rating" + w), t.get("slope" + w)) for l in card["layouts"] for t in l["tees"] for w in ("", "W") if t.get("rating" + w)]; have = Counter((x["rating"], x["slope"]) for x in got["ratings"])
    for q in set(want): n["ratings"]["cells"] += 1; n["ratings"]["right" if have.get(q) else "not read"] += 1
    return n, bad


def main(cards, folder, show=False):
    tot = defaultdict(Counter); per = []
    for c in json.loads(Path(cards).read_text()):
        f = Path(folder) / f"osm_{c['id']}.json"
        if not f.exists(): continue
        got = json.loads(f.read_text()); n, bad = score(c, got); k = sum((n[x] for x in ("par", "handicap", "yards")), Counter()); per.append((c["name"], k["cells"], k["right"], k["wrong although sure"], bool(got["rows"]), got["status"]))
        for x, v in n.items(): tot[x].update(v)
        if show and bad: print(c["name"], *(f"\n    {' | '.join(b)}" for b in bad[:12]))
    print(f"{len(per)} cards, {sum(p[4] for p in per)} with rows"); print(f"{'field':10}{'cells':>7}{'right':>14}{'wrong':>7}{'not read':>10}{'no row':>8}{'sure':>7}{'wrong although sure':>21}")
    for x in ("par", "handicap", "yards", "totals", "ratings"):
        v = tot[x]; print(f"{x:10}{v['cells']:7}{v['right']:7} {v['right'] / max(1, v['cells']):6.1%}{v['wrong']:7}{v['not read']:10}{v['row not found']:8}{v['sure']:7}{v['wrong although sure']:21}")
    for p in sorted(per, key=lambda p: p[2] / max(1, p[1])): print(f"  {p[0][:40]:40} {p[2]:4}/{p[1]:<4} sure and wrong {p[3]}  {p[5]}")
    return tot


if __name__ == "__main__": main(sys.argv[1], sys.argv[2], "--list" in sys.argv)
