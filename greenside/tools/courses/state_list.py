#!/usr/bin/env python3
"""The list of a state for Course Data Admin, Statewide Imports: what osm_read.mjs read, with what the crawler found out about each club's website.

  state_list.py <area folder of osm_extract.py, after osm_read.mjs> <src/courses/osm/wi.json> [--crawl <work folder of crawl.py>] [--sites <file of discover.py>] [--cards <folder of card_read.py>]

It is small (names, places, counts and marks; no shapes) and goes with the app. The administrator loads it; the server reads it as strictly as any other
input and writes no course from it. (c) OpenStreetMap contributors, ODbL 1.0.
"""
import argparse, json, sqlite3, sys
from pathlib import Path
KEEP = ("id", "name", "lat", "lng", "half", "st", "holes", "drawn", "whole", "geo", "code", "why", "held", "at", "twice", "web", "mark", "nine", "lack")
# The seven answers about a club's website, kept apart. Anything else: nobody has asked yet.
SITE = {"collected": "card", "none-published": "none", "needs-permission": "closed", "not-confirmed": "unsure", "not-allowed-here": "env", "unavailable": "down", "no-website": "nosite"}
KNOWN = {"found": "env", "conflict": "unsure", "not-discovered": "nosite"}                                          # what discover.py says, where the crawler has not been


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); a.add_argument("area", type=Path); a.add_argument("out", type=Path); a.add_argument("--crawl", type=Path); a.add_argument("--sites", type=Path); a.add_argument("--cards", type=Path); a.add_argument("--auto", type=Path, help="the package of assemble.ts: how many questions each course has"); o = a.parse_args()
    s = json.loads((o.area / "survey.json").read_text()); site = {}
    if o.crawl: site = {c: (SITE[t], u) for c, t, u in sqlite3.connect(f"file:{o.crawl / 'crawl.sqlite'}?mode=ro", uri=True).execute("SELECT id,state,site FROM course") if t in SITE}
    if o.sites:                                         # a website that is known although nobody has been there
        for c, d in json.loads(o.sites.read_text()).items():
            if c not in site and d["state"] in KNOWN: site[c] = (KNOWN[d["state"]], (d.get("sites") or [{}])[0].get("url") or "")
    read = {f.stem for f in o.cards.glob("osm_*.json") if json.loads(f.read_text()).get("rows")} if o.cards else set(); asks = {f"osm_{c['id']}": len(c["ask"]) for c in json.loads(o.auto.read_text())} if o.auto and o.auto.exists() else {}
    more = lambda c: {**({"site": site[c][0], **({"url": site[c][1]} if site[c][1] else {})} if c in site else {}), **({"read": 1} if c in read else {}), **({"asks": asks[c]} if asks.get(c) else {})}
    rows = [{**{k: r[k] for k in KEEP if r.get(k) not in (None, "", 0) or k in ("id", "name") or k == "holes" and k in r}, **more(r["id"])} for r in s["rows"] if r["st"] in ("done", "failed")]
    left = [r["id"] for r in s["rows"] if r["st"] not in ("done", "failed")]
    if left: print(f"not read yet: {len(left)}; run osm_read.mjs again", file=sys.stderr); return 1
    head = {"area": s["area"], "name": s["name"], "source": {"file": s["source"]["file"], "from": s["source"]["from"], "dataUntil": s["source"]["dataUntil"]}, "licence": s["licence"]}
    o.out.parent.mkdir(parents=True, exist_ok=True); o.out.write_text(json.dumps(head, ensure_ascii=False)[:-1] + ',"rows":[\n' + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "\n]}\n")
    print(f"{s['name']}: {len(rows)} courses, {sum(r.get('geo') == 'complete' for r in rows)} with every hole drawn, {sum(r.get('site') == 'card' for r in rows)} with a scorecard collected; {o.out.stat().st_size // 1024} KB"); return 0


if __name__ == "__main__": sys.exit(main())
