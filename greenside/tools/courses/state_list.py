#!/usr/bin/env python3
"""The list of a state for Course Data Admin, Statewide Imports: what osm_read.mjs read, with what the crawler found out about each club's website.

  state_list.py <area folder of osm_extract.py, after osm_read.mjs> <src/courses/osm/wi.json> [--crawl <work folder of crawl.py>]

It is small (names, places, counts and marks; no shapes) and goes with the app. The administrator loads it; the server reads it as strictly as any other
input and writes no course from it. (c) OpenStreetMap contributors, ODbL 1.0.
"""
import argparse, json, sqlite3, sys
from pathlib import Path
KEEP = ("id", "name", "lat", "lng", "half", "st", "holes", "drawn", "whole", "geo", "code", "why", "held", "twice", "web", "mark")
SITE = {"collected": "card", "needs-permission": "closed", "none-published": "none", "not-confirmed": "unsure"}   # anything else: nobody has asked the club's site yet


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); a.add_argument("area", type=Path); a.add_argument("out", type=Path); a.add_argument("--crawl", type=Path); o = a.parse_args()
    s = json.loads((o.area / "survey.json").read_text()); site = {}
    if o.crawl: site = {c: (SITE[t], u) for c, t, u in sqlite3.connect(f"file:{o.crawl / 'crawl.sqlite'}?mode=ro", uri=True).execute("SELECT id,state,site FROM course") if t in SITE}
    rows = [{**{k: r[k] for k in KEEP if r.get(k) not in (None, "", 0) or k in ("id", "name") or k == "holes" and k in r}, **({"site": site[r["id"]][0], "url": site[r["id"]][1]} if r["id"] in site else {})} for r in s["rows"] if r["st"] in ("done", "failed")]
    left = [r["id"] for r in s["rows"] if r["st"] not in ("done", "failed")]
    if left: print(f"not read yet: {len(left)}; run osm_read.mjs again", file=sys.stderr); return 1
    head = {"area": s["area"], "name": s["name"], "source": {"file": s["source"]["file"], "from": s["source"]["from"], "dataUntil": s["source"]["dataUntil"]}, "licence": s["licence"]}
    o.out.parent.mkdir(parents=True, exist_ok=True); o.out.write_text(json.dumps(head, ensure_ascii=False)[:-1] + ',"rows":[\n' + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "\n]}\n")
    print(f"{s['name']}: {len(rows)} courses, {sum(r.get('geo') == 'complete' for r in rows)} with every hole drawn, {sum(r.get('site') == 'card' for r in rows)} with a scorecard collected; {o.out.stat().st_size // 1024} KB"); return 0


if __name__ == "__main__": sys.exit(main())
