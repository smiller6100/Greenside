#!/usr/bin/env python3
"""How right is card_read.py? Every value it gives, against cards read by hand from the clubs' own documents (src/courses/<state>.json).

  card_accuracy.py <cards.json> <folder of card_read results, <id>.json> [--list] [--json out.json]

A value has an address: facility, layout, hole, field, and the tee (yards), the golfers (stroke index, par, rating) or the printed row. It is right only when
the same value stands at the same address. The right number at another hole, tee or row is wrong, and counted as "misplaced". Rows are matched by what they
say (the tee's name, the row's words and its order among rows of the same words), never by how alike their numbers are. For every field:

  precision      of the values given, how many are right             (all, and those called high)
  completeness   of the values on the card, how many were given right
  high           how many of the card's values were given as certain; "high and wrong" is the number that matters

and beside them: not read, rows the card has and the reading has not, rows and values the card does not have, the same row given twice, values without an
address (a row that nobody can name, a course of several layouts whose layout is not said). The cards are only opened here: they are never input of a reader.
"""
import argparse, json, re, sys
from collections import Counter, defaultdict
from pathlib import Path
sys.dont_write_bytecode = True; sys.path.insert(0, str(Path(__file__).resolve().parent))
from card_grid import letters, name_of, who_of

nums = lambda s: str(s or "").split(); FIELDS = ("par", "handicap", "yards", "totals", "ratings")
tee = lambda s: "/".join(sorted(letters(p) for p in name_of(s).split("/"))) or letters(s)


def who(label, alone):
    return who_of(label) or ("all" if alone else "unsaid")


def truth(card):
    """{address: value} of a checked card. A box that prints two values holds "4/5"; either reading of it is not enough, both have to be there."""
    out = {}; many = len(card["layouts"]) > 1
    for l in card["layouts"]:
        L = letters(l["name"]) if many else ""; two = {(r["label"], w["hole"]): "/".join(map(str, w["options"])) for r in l["lines"] for w in r.get("two") or []}
        for t in l["tees"]:
            v = nums(t["yards"])
            for i, x in enumerate(v): out[(L, "yards", tee(t["name"]), i + 1)] = two.get((t["name"], i + 1), x)
            for k, x in (t.get("printed") or {}).items():
                if x: out[(L, "totals", tee(t["name"]), k)] = str(x)
            for w, g in (("", "men"), ("W", "women")):
                if t.get("rating" + w): out[(L, "ratings", tee(t["name"]), g)] = f"{float(t['rating' + w]):.1f}/{t['slope' + w]}"
        for f in ("par", "handicap"):
            rows = [r for r in l["lines"] if r["kind"] == f and r.get("values")]; n = Counter()
            if all(r["values"] == rows[0]["values"] and not who_of(r["label"]) for r in rows): rows = rows[:1]       # printed twice, the same both times: one row, everybody's
            for r in rows:
                w = who(r["label"], len(rows) == 1); n[w] += 1
                for i, x in enumerate(nums(r["values"])): out[(L, f, f"{w}{n[w] if n[w] > 1 else ''}", i + 1)] = two.get((r["label"], i + 1), x)
    return out


def given(got, card):
    """[(address or None, value, high, row)] of a reading. No address: nobody can say whose value it is."""
    nine = all(len(nums(t["yards"])) == 9 for l in card["layouts"] for t in l["tees"]); out = []; many = len(card["layouts"]) > 1; names = {letters(l["name"]) for l in card["layouts"]}; order = defaultdict(int); seen = Counter()
    for j, r in enumerate(got["rows"]):
        L = letters(r.get("layout")) if many else ""; f = r["kind"]; placed = not many or L in names
        if f == "yards": key = tee(r["tee"]) if r.get("tee") else None; seen[(L, key)] += 1; twice = key is not None and seen[(L, key)] > 1
        else: order[(L, f, r["who"])] += 1; n = order[(L, f, r["who"])]; key = f"{r['who']}{n if n > 1 else ''}"; twice = False
        sure = r.get("teeSure", True) is not False
        for h, v, s in zip(r["holes"], r["values"], r["sure"]):
            if v is not None: out.append(((L, f, key, h) if key and placed and not twice else None, v, s == "high" and sure and placed and bool(key) and not twice, (j, "twice" if twice else "")))
        if f == "yards":
            for k in ("out", "in", "tot"):
                if r.get(k) is not None: out.append(((L, "totals", key, "tot" if len(r["holes"]) == 9 and k == "out" and nine else k) if key and placed and not twice else None, str(r[k]), k in r.get("totSure", []) and sure and placed and bool(key) and not twice, (j, "total")))
    for q in got["ratings"]: L = letters(q.get("layout")) if many else ""; ok = q["tee"] and (not many or L in names); out.append(((L, "ratings", tee(q["tee"]), "women" if q["who"] == "women" else "men") if ok else None, f"{q['rating']:.1f}/{q['slope']}", q["sure"] == "high" and bool(ok), (-1, "rating")))
    return out


same = lambda a, b: a == b or "/" in a and "/" in b and a.count(".") == 0 and set(a.split("/")) == set(b.split("/"))


def score(card, got):
    want = truth(card); n = {f: Counter() for f in FIELDS}; bad = []; done = set()
    for a in want: n[a[1]]["on the card"] += 1
    ways = {}
    for (at, v, high, why) in given(got, card):
        f = at[1] if at else ("ratings" if why[1] == "rating" else "totals" if why[1] == "total" else got["rows"][why[0]]["kind"]); c = n[f]
        if at in done: c["given twice"] += 1; continue
        c["given"] += 1; c["high"] += high
        if at is None: c["row given twice" if why[1] == "twice" else "no address"] += 1; continue
        done.add(at)
        if at not in want:
            row = any(k[:3] == at[:3] for k in want); c["not on the card"] += 1; c["high and wrong"] += high; bad.append((high, at, "nothing there" if row else "no such row", v)); continue
        if same(want[at], v): c["right"] += 1; c["high and right"] += high; continue
        near = [k for k in want if k[0] == at[0] and k[1] == at[1] and want[k] == v and (k[2] == at[2]) + (k[3] == at[3]) == 1] if f == "yards" else []
        c["wrong"] += 1; c["misplaced"] += bool(near); c["high and wrong"] += high; bad.append((high, at, want[at], v))
    rows = {a[:3] for a in want}; read = {a[:3] for a in done}
    for r in rows - read: n[r[1]]["rows not found"] += 1
    for a in want:
        if a not in done: n[a[1]]["not read"] += 1
    return n, bad


def table(tot):
    pc = lambda a, b: f"{a / b:7.1%}" if b else "      -"; print(f"{'field':10}{'on card':>8}{'given':>7}{'precision':>10}{'complete':>9} |{'high':>6}{'precision':>10}{'of card':>8}{'HIGH+WRONG':>11} |{'wrong':>6}{'misplaced':>10}{'not on card':>12}{'no address':>11}{'twice':>6}{'not read':>9}{'rows missing':>13}")
    for f in (*FIELDS, "all"):
        c = tot[f]; judged = c["given"] - c["no address"] - c["row given twice"]; print(f"{f:10}{c['on the card']:8}{c['given']:7}{pc(c['right'], judged):>10}{pc(c['right'], c['on the card']):>9} |{c['high']:6}{pc(c['high and right'], c['high']):>10}{pc(c['high and right'], c['on the card']):>8}{c['high and wrong']:11} |{c['wrong']:6}{c['misplaced']:10}{c['not on the card']:12}{c['no address']:11}{c['row given twice'] + c['given twice']:6}{c['not read']:9}{c['rows not found']:13}")


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); a.add_argument("cards", type=Path); a.add_argument("folder", type=Path); a.add_argument("--list", action="store_true"); a.add_argument("--json", type=Path); o = a.parse_args(); tot = defaultdict(Counter); per = []
    for c in json.loads(o.cards.read_text()):
        f = o.folder / f"osm_{c['id']}.json"
        if not f.exists(): continue
        n, bad = score(c, json.loads(f.read_text())); k = sum(n.values(), Counter()); per.append((c["name"], k))
        for x, v in n.items(): tot[x].update(v); tot["all"].update(v)
        if bad and (o.list or any(b[0] for b in bad)):
            print(c["name"]); [print("    HIGH" if b[0] else "        ", *b[1], "| card:", b[2], "| read:", b[3]) for b in sorted(bad, key=lambda b: not b[0])[: 40 if o.list else 12] if o.list or b[0]]
    print(f"\n{len(per)} cards"); table(tot); print()
    for name, k in sorted(per, key=lambda p: p[1]["high and right"] / max(1, p[1]["on the card"])): print(f"  {name[:40]:40} on card {k['on the card']:4}  right {k['right']:4}  high {k['high']:4}  high and wrong {k['high and wrong']:3}")
    if o.json: o.json.write_text(json.dumps({"cards": len(per), "fields": {f: dict(tot[f]) for f in tot}}, indent=1))


if __name__ == "__main__": sys.exit(main())
