#!/usr/bin/env python3
"""Every golf course of a state, province or country, with its whole ground, out of one OpenStreetMap file. Offline: it reads a file and asks nobody.

  osm_extract.py <region.osm.pbf> <work folder> --area US-WI [--area US-MI ...] [--source <where the file came from>]
  osm_extract.py <region.osm.pbf> <work folder> --whole NAME          the whole file is the area (a country's own file)

The area is the boundary OpenStreetMap itself has for the ISO 3166-2 code, so no place is written into this program. A file that covers more than the
area (a region, a continent) is the right input: nothing at the border is cut then. Data (c) OpenStreetMap contributors, ODbL 1.0.

  1. reduce    <work>/reduced-<fingerprint>.osm.pbf   only golf, golf courses, water and the areas' boundaries, each with every piece it refers to.
                                                      Made once per file; a second run starts from it.
  2. ground    <work>/<area>/ground.ndjson.gz         one line per course: its tags, the square around it, its neighbours, and which shapes are on it
               <work>/<area>/shapes.ndjson.gz         every shape once, whole (relations with all members and roles), as the map service would send it
               <work>/<area>/manifest.json            source, date, licence, counts, times, and a fingerprint of every course and shape

With an earlier manifest in the folder, the new one says which courses are new, gone, changed (and which shapes of them) or the same. Nothing here
writes to GS2: a changed course is a question for a person where GS2 holds work of its own.
"""
import argparse, gzip, hashlib, json, math, os, sys, time
from collections import defaultdict
from pathlib import Path
import osmium
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import polygonize, unary_union
from shapely.prepared import prep
from shapely.strtree import STRtree

ENGINE = 1  # raise it when the files this writes change shape
LICENCE = "(c) OpenStreetMap contributors, Open Database License 1.0 (https://www.openstreetmap.org/copyright)"
KEEP_NODES = {"pin", "green", "tee"}
GEO_TAGS = ("golf", "leisure", "natural", "water", "ref", "par", "handicap", "name", "golf:course:name", "golf:course", "golf:holes", "holes", "golf:par", "website", "contact:website")


def file_mark(path: Path) -> str:
    """The same file has the same mark: its size and three pieces of it (a whole hash of some gigabytes would cost a minute each run)."""
    h, size = hashlib.sha256(), path.stat().st_size
    h.update(str(size).encode())
    with open(path, "rb") as f:
        for at in (0, size // 2, max(0, size - (1 << 20))):
            f.seek(at); h.update(f.read(1 << 20))
    return h.hexdigest()[:16]


def wanted(o) -> bool:
    t = o.tags
    if "golf" in t or t.get("leisure") == "golf_course" or t.get("natural") == "water":
        return True
    return o.is_relation() and "ISO3166-2" in t and t.get("boundary") == "administrative"


def reduce_file(src: Path, work: Path, mark: str) -> Path:
    out = work / f"reduced-{mark}.osm.pbf"
    if out.exists():
        return out
    for old in work.glob("reducing-*.osm.pbf"):  # what an interrupted run left
        old.unlink()
    part = work / f"reducing-{mark}.osm.pbf"
    with osmium.BackReferenceWriter(str(part), ref_src=str(src), overwrite=True, remove_tags=False, relation_depth=1) as w:
        for o in osmium.FileProcessor(str(src)).with_filter(osmium.filter.KeyFilter("golf", "leisure", "natural", "ISO3166-2")):
            if (not o.is_node() or o.tags.get("golf") in KEEP_NODES) and wanted(o):
                w.add(o)
    part.rename(out)
    return out


def load(path: Path, codes: list):
    """Nodes with a golf tag, ways with their points, relations with their members. A point or member the file does not have stays named, as missing.

    Most of a region's file is water nowhere near a golf course: of that only the square around it is looked at, and it is left where it is."""
    rels = {}
    for o in osmium.FileProcessor(str(path), osmium.osm.RELATION):
        rels[o.id] = {"tags": dict(o.tags), "m": [(m.type, m.ref, m.role) for m in o.members]}
    is_golf = lambda t: "golf" in t or t.get("leisure") == "golf_course"
    first = {ref for r in rels.values() if is_golf(r["tags"]) or r["tags"].get("ISO3166-2") in codes for t, ref, _ in r["m"] if t == "w"}
    nodes, ways, size, lost = {}, {}, {}, 0
    line = lambda o: [(n.location.lat, n.location.lon) if n.location.valid() else None for n in o.nodes]
    for o in osmium.FileProcessor(str(path), osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)):
        if o.id in first or is_golf(o.tags):
            ways[o.id] = {"tags": dict(o.tags), "g": line(o)}
        else:
            try:
                e = o.envelope(); size[o.id] = (e.bottom_left.lat, e.bottom_left.lon, e.top_right.lat, e.top_right.lon) if e.valid() else None
            except Exception:
                size[o.id] = None  # some of its points are not in the file: looked at in full below
    for o in osmium.FileProcessor(str(path), osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("golf")):
        if o.tags.get("golf") in KEEP_NODES:
            nodes[o.id] = {"tags": dict(o.tags), "at": (o.location.lat, o.location.lon)}
    # which water comes near a course: a grid of tenths of a degree over every course's square and a little more
    grid = set()
    cells = lambda b: ((i, j) for i in range(math.floor(b[0] * 10), math.floor(b[2] * 10) + 1) for j in range(math.floor(b[1] * 10), math.floor(b[3] * 10) + 1))
    for kind, group in (("way", ways), ("relation", rels)):
        for i, x in group.items():
            if x["tags"].get("leisure") == "golf_course" and (pts := points(kind, i, ways, rels)):
                b = bounds(pts); grid.update(cells((b[0] - 0.05, b[1] - 0.07, b[2] + 0.05, b[3] + 0.07)))
    near = lambda b: b is None or (b[2] - b[0]) * (b[3] - b[1]) > 4 or any(c in grid for c in cells(b))
    in_water = defaultdict(list)
    for i, r in rels.items():
        if not is_golf(r["tags"]) and r["tags"].get("natural") == "water":
            for t, ref, _ in r["m"]:
                if t == "w":
                    in_water[ref].append(i)
    whole = {i for ref, l in in_water.items() if (ref in size and near(size[ref])) or ref in ways for i in l}  # a lake near a course comes with every piece of its shore
    need = {i for i, b in size.items() if i not in in_water and near(b)} | {ref for i in whole for t, ref, _ in rels[i]["m"] if t == "w" and ref in size}
    for i in [i for i, r in rels.items() if r["tags"].get("natural") == "water" and not is_golf(r["tags"]) and i not in whole]:
        del rels[i]
    ids = osmium.IdTracker()
    for i in need:
        ids.add_way(i)
    for o in osmium.FileProcessor(str(path), osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(ids.id_filter()):
        ways[o.id] = {"tags": dict(o.tags), "g": line(o)}
    lost = sum(p is None for w in ways.values() for p in w["g"])
    return nodes, ways, rels, lost


def outline(kind: str, oid: int, ways, rels):
    """The area inside a closed way, or inside a relation's outer rings without its inner ones. None when it does not close."""
    try:
        if kind == "way":
            g = ways[oid]["g"]
            if None in g or len(g) < 4 or g[0] != g[-1]:
                return None
            p = Polygon([(x, y) for y, x in g])
        else:
            line = {"outer": [], "inner": []}
            for t, ref, role in rels[oid]["m"]:
                if t == "w" and (role or "outer") in line and ref in ways and None not in ways[ref]["g"] and len(ways[ref]["g"]) > 1:
                    line[role or "outer"].append(LineString([(x, y) for y, x in ways[ref]["g"]]))
            outer = unary_union(list(polygonize(unary_union(line["outer"])))) if line["outer"] else None
            if outer is None or outer.is_empty:
                return None
            p = outer.difference(unary_union(list(polygonize(unary_union(line["inner"]))))) if line["inner"] else outer
        p = p if p.is_valid else p.buffer(0)
        return None if p.is_empty else p
    except Exception:
        return None


def points(kind, oid, ways, rels):
    if kind == "way":
        return [p for p in ways[oid]["g"] if p]
    return [p for t, ref, _ in rels[oid]["m"] if t == "w" and ref in ways for p in ways[ref]["g"] if p]


def bounds(pts):
    la, lo = [p[0] for p in pts], [p[1] for p in pts]
    return min(la), min(lo), max(la), max(lo)


def element(kind, oid, nodes, ways, rels):
    """As the map service sends it ("out geom"): a relation with every member, its role and its line."""
    pt = lambda p: None if p is None else {"lat": round(p[0], 7), "lon": round(p[1], 7)}
    if kind == "node":
        n = nodes[oid]
        return {"type": "node", "id": oid, "lat": round(n["at"][0], 7), "lon": round(n["at"][1], 7), "tags": n["tags"]}
    if kind == "way":
        return {"type": "way", "id": oid, "geometry": [pt(p) for p in ways[oid]["g"]], "tags": ways[oid]["tags"]}
    ms = []
    for t, ref, role in rels[oid]["m"]:
        m = {"type": {"n": "node", "w": "way", "r": "relation"}[t], "ref": ref, "role": role}
        if t == "w" and ref in ways:
            m["geometry"] = [pt(p) for p in ways[ref]["g"]]
        ms.append(m)
    return {"type": "relation", "id": oid, "members": ms, "tags": rels[oid]["tags"]}


def shape_mark(e) -> str:
    """What a map is drawn from and what a card is read from; an edit of anything else (an operator's phone number) is no change of the course."""
    tags = {k: v for k, v in sorted(e.get("tags", {}).items()) if k in GEO_TAGS}
    geo = e.get("geometry") or [(m["type"], m["ref"], m["role"], m.get("geometry")) for m in e.get("members", [])] or (e.get("lat"), e.get("lon"))
    return hashlib.sha1(json.dumps([tags, geo], sort_keys=True, separators=(",", ":")).encode()).hexdigest()[:12]


def square(b):
    """The square around an outline: its middle and half its side in metres, the outline and 60 metres (the rule of worker/osmCourse.ts, outlineBox)."""
    lat, lng = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
    half = math.ceil(max((b[2] - b[0]) / 2 * 111320, (b[3] - b[1]) / 2 * 111320 * math.cos(math.radians(lat)))) + 60
    return lat, lng, half


def around(lat, lng, half):
    dy = half / 111320
    dx = dy / math.cos(math.radians(lat))
    return box(lng - dx, lat - dy, lng + dx, lat + dy)


def main() -> int:
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("pbf", type=Path); a.add_argument("work", type=Path)
    a.add_argument("--area", action="append", default=[], help="ISO 3166-2 code, e.g. US-WI, CA-ON, GB-SCT")
    a.add_argument("--whole", help="take everything in the file, under this name"); a.add_argument("--source", default="")
    o = a.parse_args()
    if not o.area and not o.whole:
        a.error("name an --area, or --whole for the whole file")
    t0 = time.time(); times = {}; lap = lambda k: times.__setitem__(k, round(time.time() - t0 - sum(times.values()), 1))
    o.work.mkdir(parents=True, exist_ok=True)
    mark = file_mark(o.pbf)
    head = osmium.io.Reader(str(o.pbf), osmium.osm.osm_entity_bits.NOTHING).header()
    stamp = head.get("osmosis_replication_timestamp") or head.get("timestamp") or ""
    small = reduce_file(o.pbf, o.work, mark); lap("reduce")
    nodes, ways, rels, lost = load(small, o.area); lap("load")

    courses = [("way", i) for i, w in ways.items() if w["tags"].get("leisure") == "golf_course"] + [("relation", i) for i, r in rels.items() if r["tags"].get("leisure") == "golf_course"]
    shape = {c: outline(*c, ways, rels) for c in courses}
    # what can be on a course: golf shapes, other courses, water
    stuff = [("way", i) for i, w in ways.items() if "golf" in w["tags"] or w["tags"].get("natural") == "water" or w["tags"].get("leisure") == "golf_course"]
    stuff += [("relation", i) for i, r in rels.items() if "golf" in r["tags"] or r["tags"].get("natural") == "water" or r["tags"].get("leisure") == "golf_course"]
    stuff += [("node", i) for i in nodes]
    at, keys = [], []
    for k in stuff:
        pts = [nodes[k[1]]["at"]] if k[0] == "node" else points(*k, ways, rels)
        if pts:
            b = bounds(pts); at.append(box(b[1], b[0], b[3], b[2]) if b[0] != b[2] or b[1] != b[3] else Point(b[1], b[0])); keys.append(k)
    tree = STRtree(at); lap("index")

    lines, grounds = {}, {}

    def touches(k, sq):
        """Is this shape really on this square: one of its lines crosses it, or the square lies inside it?"""
        if k not in lines:
            parts = [ways[k[1]]["g"]] if k[0] == "way" else [ways[ref]["g"] for t, ref, _ in rels[k[1]]["m"] if t == "w" and ref in ways]
            lines[k] = STRtree([LineString([(x, y) for y, x in filter(None, g)]) for g in parts if sum(p is not None for p in g) > 1]); inner = outline(*k, ways, rels); grounds[k] = inner and prep(inner)
        return len(lines[k].query(sq, predicate="intersects")) > 0 or bool(grounds[k] and grounds[k].intersects(sq))

    areas = {}
    for code in o.area:
        r = next((i for i, x in rels.items() if x["tags"].get("ISO3166-2") == code and x["tags"].get("boundary") == "administrative"), None)
        g = outline("relation", r, ways, rels) if r else None
        if g is None:
            print(f"{code}: this file has no whole boundary for it. Use a file that covers more than the area.", file=sys.stderr); return 2
        areas[code] = (g, r, rels[r]["tags"].get("name", code))
    if o.whole:
        areas[o.whole] = (None, None, o.whole)
    code_of = lambda c: "".join(ch if ch.isalnum() else "-" for ch in c.lower())

    for code, (ground, rel, name) in areas.items():
        t1 = time.time(); home = o.work / code_of(code); home.mkdir(exist_ok=True); inside = prep(ground) if ground is not None else None
        rows, used, marks = [], {}, {}
        for kind, oid in courses:
            tags = (ways if kind == "way" else rels)[oid]["tags"]; pts = points(kind, oid, ways, rels)
            if not pts:
                continue
            b = bounds(pts); g = shape[(kind, oid)]; area = g if g is not None else box(b[1], b[0], b[3], b[2])
            if inside is not None and not inside.intersects(area):
                continue
            row = {"id": f"osm_{kind[0]}{oid}", "type": kind, "ref": oid, "tags": tags, "bounds": {"minlat": b[0], "minlon": b[1], "maxlat": b[2], "maxlon": b[3]}}
            if inside is not None and not inside.contains(area):  # it lies across the border: whole, in the state that has most of it
                row["border"] = round(area.intersection(ground).area / area.area, 3) if area.area else 0
            if g is None:
                row["open"] = True  # its outline does not close
            lat, lng, half = square(b); mine = []
            if half <= 5000:
                sq = around(lat, lng, half)
                for j in tree.query(sq, predicate="intersects"):
                    k = keys[int(j)]
                    # a long shore: its square covers the course, and its line may be nowhere near
                    if k[0] != "node" and at[int(j)].area > sq.area and not touches(k, sq):
                        continue
                    mine.append(k)
            # A piece of a lake that this file does not have: a piece that crossed the course's ground would have a point in the file, wherever the
            # file covers that ground. So it lies elsewhere, and says so ("away"), exactly as the live map service's answer is read.
            covered = inside is None or inside.contains(around(lat, lng, half))
            ids = []
            for k in mine:
                sid = f"{k[0][0]}{k[1]}"; ids.append(sid)
                if sid not in used:
                    e = element(*k, nodes, ways, rels); used[sid] = e; marks[sid] = shape_mark(e)
            row["covered"] = covered; row["shapes"] = sorted(ids)
            row["mark"] = hashlib.sha1("|".join(f"{i}:{marks[i]}" for i in row["shapes"]).encode()).hexdigest()[:12]
            rows.append(row)
        rows.sort(key=lambda r: r["id"])
        was = json.loads((home / "manifest.json").read_text()) if (home / "manifest.json").exists() else None
        now = {r["id"]: {"mark": r["mark"], "shapes": {i: marks[i] for i in r["shapes"]}} for r in rows}
        diff = {"new": [], "gone": [], "changed": {}, "same": 0}
        if was and was.get("engine") == ENGINE:
            old = was["courses"]
            diff["new"] = sorted(set(now) - set(old)); diff["gone"] = sorted(set(old) - set(now))
            for i in set(now) & set(old):
                if now[i]["mark"] == old[i]["mark"]:
                    diff["same"] += 1; continue
                p, q = old[i]["shapes"], now[i]["shapes"]
                diff["changed"][i] = {"added": sorted(set(q) - set(p)), "removed": sorted(set(p) - set(q)), "edited": sorted(k for k in set(p) & set(q) if p[k] != q[k])}
        for name_, lines in (("ground", rows), ("shapes", ({"k": k, **{"e": used[k]}} for k in sorted(used)))):
            part = home / f"{name_}.part"
            with gzip.open(part, "wt", compresslevel=6) as f:
                for x in lines:
                    f.write(json.dumps(x, ensure_ascii=False, separators=(",", ":")) + "\n")
            part.replace(home / f"{name_}.ndjson.gz")
        man = {"engine": ENGINE, "area": code, "name": name, "boundary": rel, "source": {"file": o.pbf.name, "from": o.source, "bytes": o.pbf.stat().st_size, "mark": mark, "dataUntil": stamp}, "licence": LICENCE,
               "madeAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "found": len(rows), "acrossBorder": sum("border" in r for r in rows), "openOutline": sum(bool(r.get("open")) for r in rows), "shapes": len(used),
               "since": was and {"dataUntil": was["source"]["dataUntil"], **diff}, "seconds": {**times, "ground": round(time.time() - t1, 1)}, "courses": now}
        part = home / "manifest.part"; part.write_text(json.dumps(man, separators=(",", ":"))); part.replace(home / "manifest.json")
        print(json.dumps({k: v for k, v in man.items() if k not in ("courses", "licence")} | {"since": man["since"] and {k: (len(v) if hasattr(v, "__len__") and not isinstance(v, str) else v) for k, v in man["since"].items()}}))
    print(f"done in {time.time() - t0:.0f} s; points the file does not have: {lost}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
