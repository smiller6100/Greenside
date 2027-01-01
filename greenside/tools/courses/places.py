#!/usr/bin/env python3
"""The golf places of an area out of Overture Maps' open places file: a name, a point, an address, a telephone number and the club's own website.

  places.py <area folder from osm_extract.py> <out.ndjson> [--release 2026-12-16.0]

One download of public data (no key, no cost, about a minute): only the rows of the area are fetched. Licence: Overture places are CDLA-Permissive-2.0 (parts
Apache-2.0 and CC0); every row keeps its sources and their licences. It is a directory, not the club: what it says is a lead that crawl.py checks on the site.
Needs pyarrow.
"""
import argparse, gzip, json, sys
from pathlib import Path


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); a.add_argument("area", type=Path); a.add_argument("out", type=Path); a.add_argument("--release", default=""); o = a.parse_args()
    import pyarrow.compute as pc, pyarrow.dataset as ds, pyarrow.fs as fs
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2"); root = "overturemaps-us-west-2/release"
    rel = o.release or max(x.base_name for x in s3.get_file_info(fs.FileSelector(root)) if x.base_name[:2] == "20")
    b = [json.loads(l)["bounds"] for l in gzip.open(o.area / "ground.ndjson.gz", "rt")]; w, s, e, n = min(x["minlon"] for x in b) - .05, min(x["minlat"] for x in b) - .05, max(x["maxlon"] for x in b) + .05, max(x["maxlat"] for x in b) + .05
    d = ds.dataset(f"{root}/{rel}/theme=places/type=place/", filesystem=s3, format="parquet"); f = lambda *k: pc.field("bbox", *k)
    cols = [c for c in ("id", "names", "taxonomy", "basic_category", "websites", "addresses", "phones", "confidence", "sources", "bbox", "operating_status") if c in d.schema.names]; seen = kept = 0
    with open(o.out, "w") as out:
        for rb in d.to_batches(columns=cols, filter=(f("xmin") > w) & (f("xmin") < e) & (f("ymin") > s) & (f("ymin") < n)):
            for r in rb.to_pylist():
                seen += 1; name = (r["names"] or {}).get("primary") or ""; kind = json.dumps([r.get("taxonomy"), r.get("basic_category")]).lower()
                if "golf" not in kind and "country_club" not in kind and "golf" not in name.lower() and "country club" not in name.lower(): continue
                if any(x in kind for x in ("disc_golf", "miniature_golf", "golf_cart", "equipment", "instructor", "sporting_goods")): continue
                ad = (r["addresses"] or [None])[0] or {}; kept += 1
                out.write(json.dumps({"id": r["id"], "name": name, "kind": (r.get("taxonomy") or {}).get("primary") or r.get("basic_category"), "at": [r["bbox"]["ymin"], r["bbox"]["xmin"]], "sites": r["websites"] or [], "phone": (r["phones"] or [None])[0], "street": ad.get("freeform"), "town": ad.get("locality"), "region": ad.get("region"), "postcode": ad.get("postcode"),
                                      "open": r.get("operating_status") != "permanently_closed", "sure": round(r.get("confidence") or 0, 3), "from": sorted({f"{x['dataset']} ({x.get('license')})" for x in r["sources"] or [] if not x["dataset"].startswith("Overture")}), "release": rel}, ensure_ascii=False) + "\n")
    print(json.dumps({"release": rel, "places": seen, "golf": kept}))


if __name__ == "__main__": sys.exit(main())
