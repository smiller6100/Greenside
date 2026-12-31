#!/usr/bin/env python3
"""discover.py on places and courses made up here. Run: python3 tools/courses/test_discover.py (needs beautifulsoup4)"""
import gzip, io, json, contextlib, sys, tempfile
from pathlib import Path
sys.dont_write_bytecode = True; sys.path.insert(0, str(Path(__file__).resolve().parent))
import discover as D
PASS = FAIL = 0
def ok(c, m):
    global PASS, FAIL
    if c: PASS += 1
    else: FAIL += 1; print("  FAIL:", m)
def course(i, name, lat, lng, **k): return {"id": i, "name": name, "bounds": {"minlat": lat - .004, "maxlat": lat + .004, "minlon": lng - .005, "maxlon": lng + .005}, "phone": k.get("phone"), "street": k.get("street", ""), "site": k.get("site", "")}
def place(i, name, lat, lng, *sites, **k): return {"id": i, "name": name, "at": [lat, lng], "sites": list(sites), "phone": k.get("phone", ""), "street": k.get("street", ""), "town": k.get("town", ""), "postcode": "", "kind": k.get("kind", "golf_course"), "open": k.get("open", True), "sure": .9}
one = lambda c, *p: D.match([c], list(p))[c["id"]]; urls = lambda r: [s["url"] for s in r["sites"]]
oak = course("a", "Oak Hollow Golf Course", 44, -89, phone="(715) 555-0142")

r = one(oak, place(1, "Oak Hollow Golf Course", 44, -89, "https://oakhollow.example/?utm_source=x")); ok(r["state"] == "found" and urls(r) == ["https://oakhollow.example/"], f"on its ground, by its name; the address without its tracking: {r}")
r = one(oak, place(1, "Oak Hollow Golf Course", 44.4, -89, "https://other.example")); ok(r["state"] == "not-discovered" and not r["sites"], f"the same name 44 km away is another club: {r}")
r = one(oak, place(1, "Pine Lake Golf Course", 44, -88.98, "https://pinelake.example")); ok(r["state"] == "not-discovered", f"a neighbour with another name does not lend its site: {r}")
r = one(oak, place(1, "The Hollow Bar and Grill", 44.016, -89, "https://grill.example", phone="+17155550142", kind="restaurant")); ok(not r["sites"], f"a restaurant is not the club, also with its telephone: {r}")
r = one(oak, place(1, "OH Golf", 44.016, -89, "https://ohgolf.example", phone="+17155550142")); ok(r["state"] == "found" and "phone" in r["why"], f"a clubhouse 1.3 km off with the club's own telephone: {r}")
r = one(oak, place(1, "Oak Hollow Golf Course", 44, -89)); ok(r["state"] == "not-discovered" and "without a website" in r["why"], f"listed without a website is said so: {r}")
r = one(oak, place(1, "Oak Hollow Golf Course", 44, -89, "https://www.facebook.com/oak", "https://golfnow.com/oak")); ok(not r["sites"], f"a social page or a booking service is not its website: {r}")
r = one(oak, place(1, "Oak Hollow Golf Course", 44, -89, "https://oakhollow.example", open=False)); ok(r["state"] == "closed", f"closed for good: {r}")
r = one(course("n", "", 44, -89), place(1, "Cedar Golf Course", 44.001, -89, "https://cedar.example"), place(2, "Birch Golf Course", 43.999, -89, "https://birch.example")); ok(r["state"] == "conflict" and "Birch" in r["why"] and "Cedar" in r["why"], f"no name on the map and two clubs on the ground: a person chooses: {r}")
two = [course("n", "Oak Hollow North", 44, -89), course("s", "Oak Hollow South", 44.01, -89)]; m = D.match(two, [place(1, "Oak Hollow North", 44.002, -89, "https://north.example"), place(2, "Oak Hollow South", 44.009, -89, "https://south.example")]); ok(urls(m["n"])[:1] == ["https://north.example"] and urls(m["s"])[:1] == ["https://south.example"] and m["n"]["state"] == m["s"]["state"] == "found", f"neighbours of nearly one name each keep their own: {m}")
r = one(oak, place(1, "Oak Hollow Golf Course", 44, -89, "https://www.oakhollow.example"), place(2, "Oak Hollow Golf Course Pro Shop", 44, -89, "http://oakhollow.example/")); ok(len(r["sites"]) == 1, f"two entries of one club, one website: {urls(r)}")

with tempfile.TemporaryDirectory() as t:
    t = Path(t); (t / "area").mkdir(); g = lambda i, name, lat, **tags: {"id": i, "tags": {**({"name": name} if name else {}), **tags}, "bounds": course(i, "", lat, -89)["bounds"]}
    with gzip.open(t / "area/ground.ndjson.gz", "wt") as f: f.write("\n".join(map(json.dumps, [g("osm_a", "Oak Hollow Golf Course", 44, website="https://old.example"), g("osm_b", "", 45), g("osm_c", "Lone Golf Course", 46), g("osm_d", "Social Golf Course", 47, website="https://facebook.com/social")])))
    (t / "p").write_text("\n".join(map(json.dumps, [place(1, "Oak Hollow Golf Course", 44, -89, "https://new.example"), place(2, "Cedar Golf Course", 45, -89, "https://cedar.example")]))); (t / "own.json").write_text(json.dumps({"osm_c": "https://lone.example"}))
    sys.argv = ["discover.py", str(t / "area"), str(t / "p"), "--out", str(t / "o.json"), "--sites", str(t / "own.json")]
    with contextlib.redirect_stdout(io.StringIO()) as out: D.main()
    m = json.loads((t / "o.json").read_text()); n = json.loads(out.getvalue())
    ok(m["osm_a"]["agree"] is False and m["osm_a"]["map"] == "https://old.example" and urls(m["osm_a"]) == ["https://new.example"], f"the map and the directory name different sites: both are kept, and it is said: {m['osm_a']}")
    ok(m["osm_b"].get("called") == "Cedar Golf Course" and m["osm_b"]["name"] == "", f"a course without a name on the map: what the directory calls it, apart from its name: {m['osm_b']}"); ok(urls(m["osm_c"]) == ["https://lone.example"] and m["osm_c"]["sites"][0]["from"] == "a person", "an address a person gave comes first")
    ok(m["osm_d"]["state"] == "not-discovered" and n["website on the map"] == 1 and n["with the directory"] == 3, f"a social page on the map is not a website: {n}")
print(f"discover: {PASS} passed, {FAIL} failed"); sys.exit(1 if FAIL else 0)
