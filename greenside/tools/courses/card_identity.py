#!/usr/bin/env python3
"""Whose scorecard is this? A card on a club's website is not that course's card because it is there: the club may run three courses, and its page may show the
card of another one. Every wrong value the reader was ever sure of came from exactly that. So a card belongs to a course only on positive evidence, and the
evidence is written beside it.

What counts, strongest first
  ground     the card's yardages follow the holes of this course's own map, and of no other course's: they are compared with every mapped course there is
             (1,468 in four states), hole by hole, at any one scale. On 43 cards checked by hand, the card's own ground came first 42 times.
  name       the card itself prints the course's own name (not "golf", "club", "Lake"), and no other course's of the same site
  address    the card itself prints the club's telephone number, street with its number, or its website
  file       the file's name or the words of the link name this course, on a site that several courses share
What counts against
  another ground     the yardages follow another course's holes better, over at least 14 of them
  not this ground    this course's map is numbered, and the yardages do not follow it in any order of its nines
  another name       the file, the link or the card names another course of the site and not this one
  shared             the same file was found for another course as well

  proved     ground, or two of the others (a website of one course whose
             telephone, street or town is this course's counts beside the name)   its values may be certain
  likely     one of name, address, file, and nothing against                  the card is prepared, every value waits for a person
  open       only that it is on the club's site; or something against          nothing is taken from it
"""
import re, statistics as st

PROVED, NEAR, FAR = 0.07, 1.25, 0.12       # a card's own ground lies within 0.07; the next course is at least a quarter further off; beyond 0.12 it is not this ground


def drawn(m):
    """{hole: yards} of a map (osm_read.mjs --maps), where every number is there once. {} when the holes are not numbered."""
    h = {}
    for q in m.get("holes") or []:
        n, y = int(q.get("ref") or q.get("num") or 0), q.get("teeToGreenYds") or q.get("yards")
        if n and n in h: return {}
        if n and y: h[n] = y
    return h if len(h) >= 7 else {}


def follow(yards, h, shift=0):
    """How far a row of yardages is from the drawn lengths, at the scale that suits it best: (mean difference, scale, holes compared)."""
    n = len(yards); p = [(y, h[(i + shift) % n + 1]) for i, y in enumerate(yards) if y and (i + shift) % n + 1 in h]
    if len(p) < 7: return None
    r = [a / b for a, b in p]; s = st.median(r); return (st.mean(min(0.3, abs(x / s - 1)) for x in r), s, len(p)) if 0.7 < s < 1.25 else None


def ground(tees, own, maps):
    """tees: rows of yardages (None where not read). maps: {id: {hole: yards}}. What the ground says about whose card it is."""
    tees = [t for t in tees if len(t) in (9, 18) and sum(v is not None for v in t) >= 7]
    if not tees: return None
    def best(h):
        out = []
        for t in tees:
            for shift in ((0, 9) if len(t) == 18 and len(h) > 9 else (0,)):
                f = follow(t, h, shift)
                if f and f[2] >= 0.75 * min(sum(v is not None for v in t), len(h)): out.append((f[0], shift, f[2]))
        return min(out) if out else None
    all_ = sorted((b, k) for k, h in maps.items() if (b := best(h))); mine = next((b for b, k in all_ if k == own), None); other = next(((b, k) for b, k in all_ if k != own), None)
    n = max(sum(v is not None for v in t) for t in tees); r = {"compared": len(all_), **({"off": round(mine[0], 3), "holes": mine[2], **({"nines": "swapped"} if mine[1] else {})} if mine else {}), **({"next": round(other[0][0], 3), "nextIs": other[1]} if other else {})}
    # another course's ground: nearly all of its holes and of the card's
    theirs = next(((b, k) for b, k in all_ if k != own and b[2] >= 14 and b[2] >= 0.75 * n), None)
    if theirs and theirs[0][0] <= 0.05 and (not mine or mine[0] > theirs[0][0] * NEAR): return {**r, "says": "another", "is": theirs[1]}
    if mine and mine[0] <= PROVED and mine[2] >= 9 and (not other or other[0][0] >= max(mine[0] * NEAR, mine[0] + 0.01) or mine[2] >= 14 and other[0][2] < 12): return {**r, "says": "this"}
    if own in maps and len(maps[own]) >= 9 and (not mine or mine[0] > FAR): return {**r, "says": "not-this"}
    return {**r, "says": "nothing"}


digits = lambda x: re.sub(r"\D", "", x or "")
def printed(text, place, site=""):
    """The club's telephone number, its street or its website, printed on the card itself."""
    p = place or {}; tel = digits(p.get("phone"))[-10:]; low = re.sub(r"\s+", " ", (text or "").lower()); run = digits(text); host = re.sub(r"^www\.", "", re.sub(r"^https?://", "", (site or "").lower()).split("/")[0])
    s = re.match(r"\s*([nsew]?\d[\dnsew-]*)\s+(?:[nsew]\.?\s+|north |south |east |west )?(\w{3,})", (p.get("street") or "").lower())
    return [k for k, ok in (("phone", len(tel) == 10 and tel in run), ("street", bool(s) and bool(re.search(rf"\b{re.escape(s[1])}\s+(?:\w+\.?\s+)?{re.escape(s[2])}", low))), ("website", len(host) > 7 and host in low.replace(" ", ""))) if ok]


def verdict(name=False, address=(), file=None, others=False, gr=None, shared=(), site=""):
    """name: the card prints the course's own name. site: how the website was tied to the place of the course ("name and phone"). file: True names this course, False names another, None says nothing. others: the site has other courses."""
    says = (gr or {}).get("says"); yes, no = [], []
    if says == "this": yes.append(f"its yardages follow this course's {gr['holes']} mapped holes, and those of no other of {gr['compared']} courses" + ("; the map has the two nines the other way round" if gr.get("nines") else ""))
    if name: yes.append("the card prints the course's name")
    if address: yes.append("the card prints the club's " + " and ".join(address))
    if file: yes.append("the file or its link names this course")
    if says == "another": no.append(f"its yardages follow the holes of another course ({gr['is']})")
    if says == "not-this": no.append("its yardages do not follow this course's mapped holes")
    if file is False: no.append("the file or its link names another course of the site")
    if shared and says != "this" and not file: no.append("the same document was found for " + ", ".join(shared))
    # the club's address says which club, not which of its courses
    home = bool(re.search(r"phone|street|postcode|town", site or "")) and not others and bool(name)      # its name on the card, and a site of one course that says it is in this place
    if home: yes.append(f"the website is this course's by its {site}")
    n = bool(name) + bool(address and not others) + bool(file and others) + home
    return {"state": "open" if no or not yes else "proved" if says == "this" or n >= 2 else "likely" if n else "open", "for": yes, "against": no, **({"ground": gr} if gr else {})}
