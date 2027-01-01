#!/usr/bin/env python3
"""A batch of prepared courses as one file, for "Add a course file" in Course Data Admin, Statewide Imports. The way for new course data that is not published yet:
it needs no release of the software and has no place in this public repository.

  python3 -I pack.py <wi> <out.json> [--cards wi.json] [--auto auto.json] [--ground ground.json] [--list osm/wi.json] [--than <src/courses folder>]

  --than    leave out what the app's server has already, word for word
The server reads the file as strictly as an answer from a stranger (worker/preparedData.ts) and refuses it whole if one course in it is wrong; an administrator
adds it, and publishing stays its own step. Standard library only."""
import argparse, json, re, sys
from pathlib import Path
MOST = 1000


def pack(state, cards=(), auto=(), ground=None, lst=None, had=None):
    had = had or {}; new = lambda k, l: [c for c in l if c != {x["id"]: x for x in had.get(k, [])}.get(c["id"])]
    b = {"gs2": "course-batch", "state": state, "cards": new("cards", cards), "auto": new("auto", auto), "ground": {k: v for k, v in (ground or {}).items() if v != (had.get("ground") or {}).get(k)}, **({"list": lst} if lst else {})}
    for k in ("cards", "auto"):
        ids = [c["id"] for c in b[k]]; twice = sorted({i for i in ids if ids.count(i) > 1}); wrong = [i for i in ids if not re.fullmatch(r"[wr]\d{1,14}", i)] + [c["id"] for c in b[k] if (c.get("by") == "reader") != (k == "auto")]
        if nameless := [c["id"] for c in b[k] if not str(c.get("name") or "").strip()]: raise SystemExit(f"{k}: no name, and the server takes none without: {', '.join(nameless)}")
        if twice or wrong: raise SystemExit(f"{k}: {'twice in it: ' + ', '.join(twice) if twice else 'not a course for this list: ' + ', '.join(wrong)}")
    n = len(b["cards"]) + len(b["auto"]) + len(b["ground"])
    if n > MOST: raise SystemExit(f"{n} courses; at most {MOST} in one file")
    if not n and not lst: raise SystemExit("nothing new")
    return b


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); a.add_argument("state"); a.add_argument("out", type=Path); [a.add_argument(f"--{k}", type=Path) for k in ("cards", "auto", "ground", "list", "than")]; o = a.parse_args()
    rd = lambda p, d: json.loads(p.read_text()) if p and p.exists() else d; t = o.than; had = {"cards": rd(t / f"{o.state}.json", []), "auto": rd(t / "auto" / f"{o.state}.json", []), "ground": rd(t / "ground" / f"{o.state}.json", {})} if t else {}
    b = pack(o.state, rd(o.cards, []), rd(o.auto, []), rd(o.ground, {}), rd(o.list, None), had); o.out.write_text(json.dumps(b, ensure_ascii=False, separators=(",", ":")))
    print(f"{o.out}: {len(b['cards'])} scorecards, {len(b['auto'])} read by software, {len(b['ground'])} with greens from photographs{', a list' if 'list' in b else ''}, {o.out.stat().st_size // 1024} KB")


if __name__ == "__main__": sys.exit(main())
