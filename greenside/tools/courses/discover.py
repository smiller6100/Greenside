#!/usr/bin/env python3
"""Finds the official website of every golf course of an area, from directories that may be used, and says how sure it is. Nothing is asked of a club here.

  discover.py <area folder> <places.ndjson from places.py> --out sites.json [--sites confirmed.json] [--hosts allowed.txt]

A course of the map and a place of the directory are the same when they stand in the same spot (the place inside the course's ground or within 400 m of it, or
2.5 km for a course whose clubhouse is drawn elsewhere) AND say so in another way: the course's own words in the place's name, or the same telephone number or
street. Two courses that could both be meant: nobody is chosen, the course is a "conflict" for a person. A site is only ever a lead: crawl.py opens it and
the site itself has to say that it is this course, in this town. `sites.json` is what crawl.py --sites reads; the manifest beside it says for every course

  found            one address or more to try, where each came from                     conflict     two places, or two courses, fit equally well
  not-discovered   no directory names a website                                       closed       the directory says the place is closed for good
"""
import argparse, gzip, json, math, re, sys
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlparse
sys.dont_write_bytecode = True; sys.path.insert(0, str(Path(__file__).resolve().parent))
from crawl import club_site, digits, site_key, words

NOT_COURSE = ("driving_range", "indoor_golf_center", "restaurant", "bar", "hotel", "bed_and_breakfast", "wedding_venue", "banquet_hall", "sports_league", "sport_league", "golf_club_dealer", "shopping", "real_estate", "residential")


def km(a, b):
    k = math.pi / 180; x = (b[1] - a[1]) * k * math.cos((a[0] + b[0]) / 2 * k); return 6371 * math.hypot(x, (b[0] - a[0]) * k)

def away(at, b):
    """How far a point is from the course's ground (its bounds). 0 = on it."""
    p = (min(max(at[0], b["minlat"]), b["maxlat"]), min(max(at[1], b["minlon"]), b["maxlon"])); return km(at, p)

def tidy(u):
    """A directory's address without what follows visitors about; a deep page of a club stays as it is."""
    u = (u or "").strip(); u = u if "//" in u else "https://" + u; p = urlparse(u); return p._replace(query="&".join(x for x in p.query.split("&") if x and not re.match(r"utm_|fbclid|gclid|y_source|source=|cid=", x)), fragment="").geturl()

def street(s): m = re.match(r"\s*([nsew]?\d[\dnsew-]*)\s+(?:[nsew]\.?\s+|north\s+|south\s+|east\s+|west\s+)?([a-z0-9]+)", (s or "").lower()); return m and (m[1], m[2])

def like(c, p):
    """Why a place is this course, besides standing there."""
    a, b, why = set(words(c["name"])), set(words(p["name"])), []
    if digits(c.get("phone"))[-10:] and digits(c.get("phone"))[-10:] == digits(p["phone"])[-10:]: why.append("phone")
    if street(c.get("street")) and street(c["street"]) == street(p["street"]): why.append("street")
    if a and a == b: why.append("name")
    elif a and b and (a <= b or b <= a): why.append("part of the name")
    return why


def match(courses, places):
    """{course id: {state, sites, place, why, with}}. A directory has several entries for one club (the course, its grill): their one website is one answer."""
    grid = defaultdict(list); near = lambda x, y: [(int(x * 20) + i, int(y * 20) + j) for i in (-1, 0, 1) for j in (-1, 0, 1)]
    for p in places: grid[(int(p["at"][0] * 20), int(p["at"][1] * 20))].append(p)
    fits = defaultdict(list)
    for c in courses:
        b = c["bounds"]; mid = ((b["minlat"] + b["maxlat"]) / 2, (b["minlon"] + b["maxlon"]) / 2)
        for p in {q["id"]: q for k in near(*mid) for q in grid[k]}.values():
            d = away(p["at"], b)
            if d > 2.5 or any(x in (p["kind"] or "") for x in NOT_COURSE) and "golf" not in p["name"].lower(): continue
            why = like(c, p); strong = [w for w in why if w != "part of the name"]
            if strong or (why and d < 0.4) or (d == 0 and p["kind"] == "golf_course"): fits[c["id"]].append({"p": p, "d": d, "why": why or ["stands on it"], "n": (2 * ("phone" in why) + 2 * ("name" in why) + 2 * ("street" in why) + 1.5 * ("part of the name" in why) + (1 if d < 0.4 else 0) + (0.5 if p["kind"] == "golf_course" else 0))})
    best_of = defaultdict(float)                             # a place answers for the course it fits best; for another only when it fits that one as well (one club, two courses)
    for cid, l in fits.items():
        for x in l: best_of[x["p"]["id"]] = max(best_of[x["p"]["id"]], x["n"])
    out = {}
    for c in courses:
        l = sorted((x for x in fits[c["id"]] if x["n"] >= best_of[x["p"]["id"]]), key=lambda x: (-x["n"], x["d"], -x["p"]["sure"]))
        if not l: out[c["id"]] = {"state": "not-discovered", "sites": [], "why": "no golf place of the directory fits"}; continue
        top = [x for x in l if x["n"] >= l[0]["n"] - 0.5]; sites, seen = [], set()
        for x in l:
            for u in map(tidy, x["p"]["sites"]):
                if club_site(u) and site_key(u) not in seen: seen.add(site_key(u)); sites.append({"url": u, "from": "Overture Maps", "why": x["why"], "place": x["p"]["name"], "score": x["n"]})
        p = l[0]["p"]; where = {k: p[k] for k in ("phone", "street", "town", "postcode") if p.get(k)}
        hosts = {site_key(s["url"])[0] for s in sites if s["score"] >= l[0]["n"] - 0.5}; names = {" ".join(sorted(words(x["p"]["name"]))) for x in top}
        weak = l[0]["why"] in (["stands on it"], ["part of the name"])
        if not p["open"] and not any(x["p"]["open"] for x in top): out[c["id"]] = {"state": "closed", "sites": sites[:3], "place": where, "why": f"{p['name']}: closed for good"}
        elif len(hosts) > 1 and len(names) > 1 and weak: out[c["id"]] = {"state": "conflict", "sites": sites[:3], "place": where, "why": "it could be " + " or ".join(sorted({x["p"]["name"] for x in top}))[:200]}
        elif sites: out[c["id"]] = {"state": "found", "sites": sites[:3], "place": where, "why": f"{', '.join(l[0]['why'])}; {round(l[0]['d'] * 1000)} m"}
        else: out[c["id"]] = {"state": "not-discovered", "sites": [], "place": where, "why": f"{p['name']} is listed without a website of its own"}
    return out


def courses_of(area):
    for l in gzip.open(area / "ground.ndjson.gz", "rt"):
        r = json.loads(l); t = r["tags"]; yield {"id": r["id"], "name": t.get("name", ""), "bounds": r["bounds"], "phone": t.get("phone") or t.get("contact:phone"), "street": f"{t.get('addr:housenumber', '')} {t.get('addr:street', '')}".strip(), "site": t.get("website") or t.get("contact:website") or ""}


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); a.add_argument("area", type=Path); a.add_argument("places", type=Path); a.add_argument("--out", type=Path, required=True); a.add_argument("--sites", type=Path); a.add_argument("--hosts", type=Path); o = a.parse_args()
    cs = list(courses_of(o.area)); m = match(cs, [json.loads(l) for l in open(o.places)]); person = json.loads(o.sites.read_text()) if o.sites else {}; hosts = {h.strip() for h in o.hosts.read_text().split()} if o.hosts else None; before = after = 0
    for c in cs:
        r = m[c["id"]]; own = c["site"] and club_site(c["site"] if "//" in c["site"] else "https://" + c["site"]); before += bool(own); x = person.get(c["id"])
        if x: r["sites"] = [{"url": x, "from": "a person"}, *r["sites"]]; r["state"] = "found"
        r["map"] = c["site"] if own else ""; r["name"] = c["name"]; r["state"] = "found" if own else r["state"]; after += r["state"] == "found"
        if not c["name"] and r["sites"]: r["called"] = r["sites"][0].get("place", "")          # the map draws this course without a name; the site has to say this one, and where it is
        r["hosts"] = sorted({urlparse(u if "//" in u else "https://" + u).hostname or "" for u in ([c["site"]] if own else []) + [s["url"] for s in r["sites"]]})
        if own and r["sites"]: r["agree"] = any(site_key(tidy(c["site"]))[0] == site_key(s["url"])[0] for s in r["sites"])
    o.out.write_text(json.dumps(m, ensure_ascii=False, indent=0)); all_hosts = {h for r in m.values() if r["state"] == "found" for h in r["hosts"]}
    print(json.dumps({"courses": len(cs), "website on the map": before, "with the directory": after, "states": Counter(r["state"] for r in m.values()), "both name one": Counter(r["agree"] for r in m.values() if "agree" in r), "sites": len(all_hosts), **({"reachable from here": len(all_hosts & hosts)} if hosts is not None else {})}, indent=1))


if __name__ == "__main__": sys.exit(main())
