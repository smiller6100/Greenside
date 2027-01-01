// WS-CID — stable physical course/layout identity for saved hole maps, pure rules (src/lib/courseMapIdentity.ts).
//   * courseMapIdent / idMapKey: catalog id + composed nines; no name, no coordinate in the key.
//   * idAdoptable: which earlier (name-scoped / coordinate-only) map may be copied into an id key.
//   * mapFitsIdent: client offline-cache fallback never serves another course's / other nines' map.
// Run: node worker/cid_map_identity_test.mjs
import { build } from "esbuild";
import { unlinkSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const cwd = process.cwd();
const out = cwd + "/_cid_ident_bundle.mjs";
await build({ stdin: { contents: `export * from "${cwd}/src/lib/courseMapIdentity.ts"; export { mapScope, scopedMapKey } from "${cwd}/src/lib/teeAssoc.ts";`, resolveDir: cwd, loader: "ts" }, bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const M = await import(out + "?t=" + Date.now());
try { unlinkSync(out); } catch {}
console.log("WS-CID map identity (pure rules)");

// ---- identity + keys ----
const a = M.courseMapIdent({ courseId: "c_1a2b3c4d", layout: "18" });
ok(a && a.cid === "c_1a2b3c4d" && a.layout === null && M.idMapKey(a) === "cid:c_1a2b3c4d", "18-hole layout -> cid:<id>");
for (const l of ["front9", "back9", "9", null, undefined]) ok(M.idMapKey(M.courseMapIdent({ courseId: "c_1a2b3c4d", layout: l })) === "cid:c_1a2b3c4d", `layout ${l} keeps the course's own numbering -> same key`);
const rw = M.courseMapIdent({ courseId: "c_1a2b3c4d", layout: "nines", nines: ["Red", "White"] });
const rb = M.courseMapIdent({ courseId: "c_1a2b3c4d", layout: "nines", nines: ["Red", "Blue"] });
const wr = M.courseMapIdent({ courseId: "c_1a2b3c4d", layout: "nines", nines: ["White", "Red"] });
ok(M.idMapKey(rw) === "cid:c_1a2b3c4d/n:red+white", `composed nines key (${M.idMapKey(rw)})`);
ok(new Set([M.idMapKey(rw), M.idMapKey(rb), M.idMapKey(wr), M.idMapKey(a)]).size === 4, "Red+White, Red+Blue, White+Red and the course key are four different maps (play-order numbering)");
const one = M.courseMapIdent({ courseId: "c_1a2b3c4d", layout: "9", nines: ["Blue"] });
ok(M.idMapKey(one) === "cid:c_1a2b3c4d/n:blue", "a single named nine of a 27-hole facility is its own layout");
ok(M.courseMapIdent({ courseId: "c_1a2b3c4d", layout: "nines", nines: [] }) === null, "composed nines without names: no identity (falls back to the name scope)");
ok(M.courseMapIdent({ courseId: "c_1a2b3c4d", layout: "nines", nines: ["Red", ""] }) === null, "an unnamed nine: no identity");
ok(M.courseMapIdent({ courseId: null, layout: "18" }) === null && M.courseMapIdent({ courseId: "Brown Deer" }) === null && M.courseMapIdent({ courseId: "c_x" }) === null, "no / free-text / malformed id: no identity");
ok(M.validLayout("n:red+white") && !M.validLayout("n:Red") && !M.validLayout("n:a+b+c+d+e") && !M.validLayout("x"), "layout string validation");
// rename invariance: the key has no name and no coordinate
ok(!/[0-9]+\.[0-9]{4}/.test(M.idMapKey(a)) && !/brown|deer/.test(M.idMapKey(a)), "the key carries no coordinate and no course name (rename / re-geocode safe)");
// long names: WS-G name scopes collide past 48 characters, id keys do not
const long1 = "The Very Long Championship Golf Course At Pleasant Valley Resort North", long2 = "The Very Long Championship Golf Course At Pleasant Valley Resort South";
ok(M.mapScope(long1) === M.mapScope(long2), "control: WS-G name scope truncates to 48 chars -> the two long names collide");
ok(M.idMapKey({ cid: "c_aaaa1111", layout: null }) !== M.idMapKey({ cid: "c_bbbb2222", layout: null }), "id keys of the two long-named courses differ");
ok(M.mapScope("Brown-Deer Park") === M.mapScope("Brown Deer Park!"), "control: punctuation-only differences normalize to one name scope");
ok(M.idCacheKey(rw, 18) === "gs:holemap:cid:c_1a2b3c4d/n:red+white:18", "client offline cache key");

// ---- adoption rules ----
const base = { ident: a, key: "cid:c_1a2b3c4d", selfName: "Brown Deer Park", siblings: [], claimedBy: [], legacyHoles: 18, wantHoles: 18 };
ok(M.idAdoptable({ ...base, source: "scoped", srcScope: "browndeerpark" }).ok, "name-scoped map, sole course of that name -> adopt");
let d = M.idAdoptable({ ...base, source: "scoped", srcScope: "browndeerpark", siblings: ["Brown Deer Park"] });
ok(!d.ok && /ambiguous/.test(d.reason), `identically named layout at the facility -> not adopted (${d.reason})`);
d = M.idAdoptable({ ...base, source: "scoped", srcScope: M.mapScope(long1), selfName: long1, siblings: [long2] });
ok(!d.ok && /ambiguous/.test(d.reason), "long names colliding in the name scope -> not adopted");
d = M.idAdoptable({ ...base, source: "scoped", srcScope: "browndeerpark", claimedBy: ["cid:c_99999999"] });
ok(!d.ok && /already assigned/.test(d.reason), "already copied into another course's id key -> no");
ok(M.idAdoptable({ ...base, source: "scoped", srcScope: "browndeerpark", claimedBy: ["cid:c_1a2b3c4d"] }).ok, "own earlier claim is not a competing claim");
d = M.idAdoptable({ ...base, source: "scoped", srcScope: "browndeerpark", legacyCid: "c_99999999" });
ok(!d.ok && /another course id/.test(d.reason), "stamped for another course id -> no");
ok(M.idAdoptable({ ...base, source: "scoped", srcScope: "browndeerpark", legacyCid: "c_1a2b3c4d", siblings: ["Brown Deer Park"] }).ok, "stamped for THIS id -> adopt even at an ambiguous facility");
// composed nines
const nb = { ...base, ident: rw, key: "cid:c_1a2b3c4d/n:red+white" };
d = M.idAdoptable({ ...nb, source: "scoped", srcScope: "browndeerpark" });
ok(!d.ok && /nines/.test(d.reason), "unstamped earlier map is never adopted for composed nines");
ok(M.idAdoptable({ ...nb, source: "scoped", srcScope: "browndeerpark", legacyLayout: "n:red+white" }).ok, "earlier map stamped with exactly these nines -> adopt");
ok(!M.idAdoptable({ ...nb, source: "scoped", srcScope: "browndeerpark", legacyLayout: "n:red+blue" }).ok, "stamped with other nines -> no");
ok(!M.idAdoptable({ ...base, source: "scoped", srcScope: "browndeerpark", legacyLayout: "n:red+white" }).ok, "a nines map is not handed to the whole-course key");
d = M.idAdoptable({ ...base, source: "scoped", srcScope: "browndeerpark", legacyHoles: 27 });
ok(!d.ok && /27 holes/.test(d.reason), "27-hole map not handed to an 18");
// coordinate-only (unidentified) legacy maps
ok(M.idAdoptable({ ...base, source: "coord", legacyName: "osm" }).ok, "unidentified coordinate map, only course at the facility -> adopt");
d = M.idAdoptable({ ...base, source: "coord", legacyName: "osm", siblings: ["Brown Deer South"] });
ok(!d.ok && /unidentified/.test(d.reason), `unidentified coordinate map at a multi-course facility -> not adopted (${d.reason})`);
ok(M.idAdoptable({ ...base, source: "coord", legacyName: "Brown Deer Park", siblings: ["Brown Deer South"] }).ok, "hand-mapped under this course's name, other course differently named -> adopt");
ok(!M.idAdoptable({ ...base, source: "coord", legacyName: "Brown Deer Park", siblings: ["Brown Deer Park"] }).ok, "hand-mapped name fits an identically named sibling -> no");
ok(!M.idAdoptable({ ...base, source: "coord", legacyName: "Other Course" }).ok, "mapped under another course name -> no");
ok(M.idAdoptable({ ...base, source: "coord", legacyName: "osm", legacyOsmName: "Brown Deer Park Golf Course", siblings: ["Lincoln Park"] }).ok, "OSM boundary name identifies this course -> adopt");
ok(!M.idAdoptable({ ...base, source: "coord", legacyName: "osm", claimedBy: ["43.1,-88.1|lincolnpark"] }).ok, "coordinate map already copied by another course's name key -> no");
ok(M.idAdoptable({ ...base, source: "coord", legacyName: "osm", claimedBy: ["43.1,-88.1|browndeerpark"] }).ok, "copied by this course's own WS-G name key -> still this course's");

// ---- client cache fit ----
ok(M.mapFitsIdent({ available: true, cid: "c_1a2b3c4d", layout: null }, a, null), "own id map fits");
ok(!M.mapFitsIdent({ available: true, cid: "c_99999999" }, a, null), "another id's map never served offline");
ok(M.mapFitsIdent({ available: true }, a, null), "unstamped legacy cache entry usable for a whole-course identity (same as before)");
ok(!M.mapFitsIdent({ available: true }, rw, null), "unstamped cache entry never served for composed nines");
ok(!M.mapFitsIdent({ available: true, cid: "c_1a2b3c4d", layout: "n:red+blue" }, rw, null), "other nines never served");
ok(!M.mapFitsIdent({ available: true, scope: "other" }, a, "browndeerpark"), "stamped for another name scope -> not served");

console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
