#!/usr/bin/env python3
"""Two readings of the same scorecard side by side: cards written down from the picture (src/courses/<state>.json, or one file per card) against what card_read.py read there.
Neither reader saw the other. A value both have is confirmed; one the software was sure of and that differs is printed, to be looked at in the document; one the software could not read stands on one reading.

    python3 tools/courses/compare.py CARDS.json|folder readings_folder [--out result.json]
"""
import json, sys
from pathlib import Path

nums = lambda s: [int(x) if x.lstrip("-").isdigit() else 0 for x in str(s).split()]

def nines(values):
    return [(k, values[k:k + 9]) for k in range(0, len(values), 9)]

def read_rows(reading):
    out = []
    for r in reading.get("rows") if isinstance(reading.get("rows"), list) else []:
        v = [(int(str(x)) if str(x).isdigit() else 0) for x in r["values"]]; hi = [s == "high" for s in r.get("sure", [])]
        for k, part in nines(v): out.append((r["kind"], part, hi[k:k + 9]))
    return out

def compare(card, readings):
    rows = [r for x in readings for r in read_rows(x)]; got = dict(values=0, same=0, unread=0, differs=[]); printed = []
    for l in card["layouts"]:
        for t in l["tees"]: printed.append((l["name"], "yards", t["name"], nums(t["yards"])))
        for x in l["lines"]:
            if x["kind"] in ("par", "handicap") and x.get("values"): printed.append((l["name"], x["kind"], x["label"], nums(x["values"])))
    whole = {(k, tuple(v)) for _, k, _, vals in printed for _, v in nines(vals)}  # a line the software read that is another line of the card in full (a combination tee has holes of two tees)
    for lay, kind, label, vals in printed:
        for at, part in nines(vals):
            best = max((([a == b and a > 0 for a, b in zip(part, r)], r, hi) for k, r, hi in rows if k == kind and len(r) == len(part)), key=lambda q: sum(q[0]), default=None)
            near = best and sum(best[0]) >= (4 if kind == "yards" else 5) and (all(best[0]) or (kind, tuple(best[1])) not in whole)
            for i, v in enumerate(part):
                if not v: continue
                got["values"] += 1
                if near and best[0][i]: got["same"] += 1
                elif near and best[2][i] and best[1][i]: got["differs"].append(dict(layout=lay, row=label, hole=at + i + 1, card=v, software=best[1][i]))
                else: got["unread"] += 1
    return got

if __name__ == "__main__":
    a = sys.argv; src = Path(a[1]); cards = [json.loads(f.read_text()) for f in sorted(src.glob("*.json"))] if src.is_dir() else json.loads(src.read_text()); out = {}
    for c in cards:
        f = Path(a[2]) / f"osm_{c['id']}.json"
        if not c.get("layouts") or not f.exists(): continue
        g = json.loads(f.read_text()); r = compare(c, [g, *g.get("others", [])]); out[c["id"]] = r
        print(f"{c['id']:<14}{c.get('name', '')[:34]:<36}{r['same']:>4} of {r['values']:<4} confirmed, {r['unread']} on one reading" + "".join(f"\n      {d['layout']} {d['row']} {d['hole']}: card {d['card']}, software {d['software']}" for d in r["differs"]))
    t = {k: sum(r[k] for r in out.values()) for k in ("values", "same", "unread")}; print(json.dumps({"cards": len(out), **t, "differs": sum(len(r["differs"]) for r in out.values())}))
    if "--out" in a: Path(a[a.index("--out") + 1]).write_text(json.dumps(out, indent=1))
