// P12R §2 — REAL-COURSE validation corpus: OpenStreetMap hole geometry against official scorecards.
//
// Every OSM fixture in worker/fixtures/osm/ is real data ((c) OpenStreetMap contributors, ODbL; source + date in each
// file's _source). Each is served to the REAL worker (worker_bundle.mjs, in Miniflare) as its OSM provider and read back
// through GET /api/holemap — the same parser, course choice and association check a golfer's device gets.
//
//  * Courses WITH an official card (worker/fixtures/corpus_p12/p12_*_card.json — the four Legend Clubs courses, from the
//    club's own scorecard PDFs): the card rows carry par + the yardage range over every tee; the per-hole table below
//    is the evidence, and the assertions pin what was OBSERVED on 2026-12-23. Nothing in the engine was loosened to
//    make a course pass; a real course that shows failing holes is asserted as such and listed for human review.
//  * Negative controls: course A's official card against course B's geometry.
//  * Courses WITHOUT a reachable official card (Marquette GC, Wanaki, Timber Ridge, the 9-hole, 27-hole and 36-hole
//    facilities): structural facts only — hole count, numbering, measurable centerlines. These are NEVER "verified".
//
// Run: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
//      npx esbuild src/lib/holeAssoc.ts --bundle --format=esm --outfile=assoc_bundle.mjs --log-level=error
//      node worker/p12_realcourse_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ENG from "../assoc_bundle.mjs";
const { measureHole, assocReport, cardFromRecord } = ENG;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const osmOf = (slug) => J(`worker/fixtures/osm/${slug}.json`);
console.log("P12 real-course corpus (real OpenStreetMap geometry vs official scorecards)");

// ------------------------------------------------------------------ the corpus
// lat/lng: the centre of the course's OSM boundary box (the production catalog coordinate is not known here, except
// Marquette's, which is the shared clubhouse point used by p12_assoc_test).
const CARDED = [
  { slug: "legend_merrill_hills", lat: 42.9834, lng: -88.2921 },
  { slug: "legend_brandybrook", lat: 43.0066, lng: -88.3513 },
  { slug: "legend_bristlecone", lat: 43.1141, lng: -88.3225 },
  { slug: "legend_bergamont", lat: 42.9181, lng: -89.4094 },
];
for (const c of CARDED) {
  c.card = J(`worker/fixtures/corpus_p12/p12_${c.slug}_card.json`); c.osm = osmOf(c.slug);
  c.tees = c.card.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: c.card.rows[t.parRow][i], si: c.card.rows[t.siRow][i], yards: y })) }));
  c.rows = cardFromRecord(c.tees.find((t) => t.name === "Blue").holes, c.tees); // par + yardsMin/yardsMax over EVERY tee
}

// ------------------------------------------------------------------ the real worker, fed one fixture at a time
let CUR = null, osmCalls = 0;
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { osmCalls++; return new Response(JSON.stringify({ elements: CUR ? CUR.elements : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return new Response("unavailable", { status: 503 });
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 20;
const get = async (p) => { const r = await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": `198.51.100.${ip++ % 250}` } }); let j = {}; try { j = await r.json(); } catch { /* */ } return j; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
const holemap = async (osm, { lat, lng, holes, name, cid }) => { CUR = osm; const before = osmCalls;
  const m = await get(`/api/holemap?lat=${lat}&lng=${lng}&holes=${holes}&course=${encodeURIComponent(name)}${cid ? `&cid=${cid}` : ""}`);
  m._live = osmCalls > before; return m; };

const pad = (s, n) => String(s).padEnd(n), lp = (s, n) => String(s).padStart(n);
const structure = (m) => { const refs = (m.holes || []).map((h) => h.ref); const ms = (m.holes || []).map(measureHole);
  return { n: refs.length, refs, unique: new Set(refs).size === refs.length, numbered: refs.every((r) => Number.isInteger(r)),
    measurable: ms.every((x) => x.lineYds > 0 && x.straightYds > 0), yds: ms.map((x) => x.lineYds), total: ms.reduce((s, x) => s + (x.lineYds || 0), 0) }; };
const osmHoleWays = (osm) => osm.elements.filter((e) => e.type === "way" && e.tags.golf === "hole");
const hold = (rep) => (typeof ENG.holesToHold === "function" ? ENG.holesToHold(rep) : rep.holes.filter((h) => h.verdict === "fails").map((h) => h.num));

// ------------------------------------------------------------------ 1. courses with an OFFICIAL card
// What was observed on 2026-12-23 (engine unchanged). `fails`/`loose` are upper bounds: fewer is fine, more is a
// regression (or changed data) a person must look at.
const OBSERVED = {
  legend_merrill_hills: { status: ["ok"], fails: 0, loose: 0 },
  legend_brandybrook: { status: ["ok"], fails: 0, loose: 0 },
  legend_bristlecone: { status: ["ok"], fails: 0, loose: 0 },
  legend_bergamont: { status: ["ok"], fails: 0, loose: 0 },
};
for (const c of CARDED) {
  console.log(`\n== ${c.card.course} (${c.card.where}) — OFFICIAL card: ${c.card._source} (fetched ${c.card._fetched})`);
  ok(c.card._official === true && c.card.tees.every((t) => t.yards.length === 18 && t.yards.every((y) => Number.isInteger(y) && y > 0)) && c.card.par.length === 18 && c.card.si.length === 18 && [...c.card.si].sort((a, b) => a - b).every((v, i) => v === i + 1),
    `${c.slug}: the card fixture is complete (every tee 18 yardages, par, stroke index 1..18 once each)`);
  const rec = await up({ name: c.card.course, where: c.card.where, holes: c.tees.find((t) => t.name === "Blue").holes, tees: c.tees, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: c.lat, lng: c.lng });
  const m = await holemap(c.osm, { lat: c.lat, lng: c.lng, holes: 18, name: c.card.course, cid: rec.id });
  c.map = m; const st = structure(m); const rep = assocReport(m.holes || [], c.rows); c.rep = rep;
  const exp = OBSERVED[c.slug]; const loose = rep.holes.filter((h) => h.verdict === "loose"), fails = rep.holes.filter((h) => h.verdict === "fails");
  console.log(`   OSM course: ${m.osmName || "?"} · ${osmHoleWays(c.osm).length} golf=hole ways in the fixture · ${st.n} mapped holes returned`);
  console.log("   hole par  SI  card min–max   mapped  straight  tee boxes (yds to green)        verdict");
  for (const h of rep.holes) { const mh = (m.holes || []).find((x) => x.ref === h.num); const mm = mh ? measureHole(mh) : null;
    console.log(`   ${lp(h.num, 3)}  ${lp(h.par ?? "-", 2)}  ${lp(c.card.si[h.num - 1], 2)}  ${pad(`${h.cardMin}–${h.cardMax}`, 12)}  ${lp(h.lineYds ?? "-", 5)}  ${lp(h.straightYds ?? "-", 7)}   ${pad(mm && mm.teeYds.length ? mm.teeYds.join(",") : "-", 30)}  ${h.verdict}${h.notes.length ? " — " + h.notes.join("; ") : ""}`); }
  const cardBack = Math.max(...c.card.tees.map((t) => t.yards.reduce((a, b) => a + b, 0)));
  console.log(`   total mapped centerline ${st.total} yds vs longest tee ${cardBack} yds (${(st.total / cardBack * 100).toFixed(1)}%) · status ${rep.status} · confidence ${rep.confidence} · fails ${fails.length} · loose ${loose.length}${rep.issues.length ? " · issues: " + rep.issues.join(" | ") : ""}`);
  ok(m.available && m._live, `${c.slug}: the map was derived by the worker's parser from the fixture (not a saved map)`);
  ok(st.n === 18 && st.unique && st.numbered && [...st.refs].sort((a, b) => a - b).every((r, i) => r === i + 1), `${c.slug}: 18 mapped holes, numbered 1..18, each number once (${st.refs.join(",")})`);
  ok(st.measurable, `${c.slug}: every hole has a measurable centerline`);
  ok(exp.status.includes(rep.status) && rep.status !== "mismatch", `${c.slug}: association status against the official card is ${exp.status.join("/")} (got ${rep.status})`);
  ok(fails.length <= exp.fails, `${c.slug}: failing holes ≤ ${exp.fails} (got ${fails.length}: ${fails.map((h) => h.num).join(",") || "none"})`);
  ok(loose.length <= exp.loose, `${c.slug}: loose holes ≤ ${exp.loose} (got ${loose.length}: ${loose.map((h) => h.num).join(",") || "none"})`);
  ok(!rep.suggestion, `${c.slug}: no renumbering is suggested`);
  ok(m.assoc && m.assoc.status === rep.status && m.guidance !== "withheld" && hold(rep).length <= exp.fails, `${c.slug}: the worker's own verdict agrees (${m.assoc?.status}) and guidance is not withheld`);
  ok(Math.abs(st.total / cardBack - 1) < 0.08, `${c.slug}: mapped centerlines total within 8% of the longest tee's card total (${st.total} vs ${cardBack})`);
  // the OSM par tags are NOT the authority: record where they disagree with the official card
  const parDiff = (m.holes || []).filter((h) => h.par != null && h.par !== c.rows[h.ref - 1].par).map((h) => `${h.ref} (OSM ${h.par}, card ${c.rows[h.ref - 1].par})`);
  console.log(`   OSM par tags that disagree with the official card: ${parDiff.join(", ") || "none"}`);
}

// ------------------------------------------------------------------ 2. negative controls: card A vs geometry B
console.log("\n== negative controls: one course's OFFICIAL card against another course's geometry (rows = card, columns = geometry)");
{
  const tag = (r) => `${r.status}/${r.fails}f`;
  console.log("   " + pad("card \\ geometry", 24) + CARDED.map((g) => pad(g.slug.replace("legend_", ""), 16)).join("") + "   (all-tee range)");
  const M = {}, M2 = {};
  for (const a of CARDED) { M[a.slug] = {}; M2[a.slug] = {};
    // the same card restricted to the full-length tees (no forward/family tee): a narrower, more discriminating range
    const tipsRows = cardFromRecord(a.tees[0].holes, a.tees.slice(0, 3));
    for (const g of CARDED) { M[a.slug][g.slug] = assocReport(g.map.holes || [], a.rows); M2[a.slug][g.slug] = assocReport(g.map.holes || [], tipsRows); }
    console.log("   " + pad(a.slug.replace("legend_", ""), 24) + CARDED.map((g) => pad(tag(M[a.slug][g.slug]), 16)).join(""));
  }
  console.log("   " + pad("card \\ geometry", 24) + CARDED.map((g) => pad(g.slug.replace("legend_", ""), 16)).join("") + "   (three longest tees only)");
  for (const a of CARDED) console.log("   " + pad(a.slug.replace("legend_", ""), 24) + CARDED.map((g) => pad(tag(M2[a.slug][g.slug]), 16)).join(""));
  for (const a of CARDED) for (const g of CARDED) { const r = M[a.slug][g.slug], r2 = M2[a.slug][g.slug];
    if (a === g) ok(r.status === "ok" && r2.status !== "mismatch", `${a.slug}: its own card on its own geometry is ok (${r.status}; longest three tees ${r2.status})`);
    else { ok(r.status === "mismatch" && r.fails >= 2, `card ${a.slug} on ${g.slug} geometry is a mismatch (${r.status}, ${r.fails} holes fail)`);
      ok(r2.status === "mismatch", `card ${a.slug} (longest three tees) on ${g.slug} geometry is a mismatch (${r2.status}, ${r2.fails} fail)`); } }
  const weakest = CARDED.flatMap((a) => CARDED.filter((g) => g !== a).map((g) => ({ k: `${a.slug} card / ${g.slug} geometry`, f: M[a.slug][g.slug].fails }))).sort((x, y) => x.f - y.f)[0];
  console.log(`   weakest separation: ${weakest.k} — only ${weakest.f} of 18 holes fail (the all-tee range reaches down to the family tee, so most par 4s/5s "fit" anything)`);
}

// ------------------------------------------------------------------ 3. NO official card — geometry only (never "verified")
console.log("\n== no official card — geometry only (structure is checked; nothing below is verified against a scorecard)");
const geo = async (label, slug, q) => { const osm = osmOf(slug); const m = await holemap(osm, q); const st = structure(m); const ways = osmHoleWays(osm);
  const rawRefs = ways.map((w) => w.tags.ref ?? "∅");
  console.log(`\n   ${label} — no official card — geometry only`);
  console.log(`     fixture: ${ways.length} golf=hole ways (ref tags: ${rawRefs.join(",")})`);
  console.log(`     asked for ${q.holes} holes as "${q.name}" -> ${m.available ? `${st.n} holes from OSM course "${m.osmName || "?"}"` : `unavailable (${m.reason || m.error || "?"})`}; geoState ${m.geoState ?? "-"}; assoc ${m.assoc ? m.assoc.status : "none"}`);
  if (m.available) console.log(`     mapped: ${(m.holes || []).map((h, i) => `${h.ref ?? "?"}:${st.yds[i]}${h.par ? "/p" + h.par : ""}`).join("  ")}  (hole:centerline yds/OSM par tag) · total ${st.total} yds`);
  return { m, st, ways, osm }; };
const neverVerified = (m) => !m.assoc && !m.trusted && m.geoState !== "verified" && m.geoState !== "plausible";

const near = (h, w) => { const g = w.geometry, a = g[0], z = g[g.length - 1]; const d = (p) => Math.abs(h.tee[0] - p.lat) + Math.abs(h.tee[1] - p.lon); return Math.min(d(a), d(z)) < 2e-6; };
const wayIdx = (r, h) => r.ways.findIndex((w) => near(h, w)); // which fixture way a returned hole came from
const FINDINGS = []; const finding = (t) => { FINDINGS.push(t); console.log(`     FINDING: ${t}`); };
const basic = (slug, r, n) => {
  ok(r.m.available && r.m._live && r.st.measurable, `${slug}: a map is derived and every returned hole has a measurable centerline`);
  ok(neverVerified(r.m), `${slug}: with no scorecard the map is never called verified or plausible (geoState ${r.m.geoState ?? "-"}, no assoc stamp)`);
  if (n) ok(r.st.n === n && r.st.unique && r.st.numbered && [...r.st.refs].sort((x, y) => x - y).every((v, i) => v === i + 1), `${slug}: ${n} holes, numbered 1..${n}, each number once (${r.st.refs.join(",")})`);
};

// 3a. Marquette Golf Club — two 18s, two named OSM boundaries, one clubhouse coordinate. No official card is reachable
// from this environment (the two Greywalls rows the owner read off the card are exercised in p12_assoc_test.mjs).
{
  const CLUB = { lat: 46.5336581, lng: -87.4238937 };
  const gw = await geo("Marquette Golf Club — Greywalls (Marquette, MI)", "marquette_gc", { ...CLUB, holes: 18, name: "Marquette Golf Club Greywalls" });
  basic("marquette greywalls", gw, 18);
  ok(gw.m.osmName === "Marquette Golf Club Greywalls" && gw.m.holes.every((h) => h.tee[0] < 46.5312), "marquette greywalls: the named course is picked — all 18 holes are the southern (Greywalls) holes");
  const ht = await geo("Marquette Golf Club — Heritage (Marquette, MI)", "marquette_gc", { lat: CLUB.lat + 0.0001, lng: CLUB.lng, holes: 18, name: "Marquette Golf Club" });
  basic("marquette heritage", ht, 18);
  ok(ht.m.osmName === "Marquette Golf Club" && ht.m.holes.every((h) => h.tee[0] >= 46.5312), "marquette heritage: the named course is picked — all 18 holes are the northern (Heritage) holes");
  ok(gw.ways.length === 36 && new Set([...gw.m.holes, ...ht.m.holes].map((h) => wayIdx(gw, h))).size === 36, "marquette: the two courses share no hole — 36 distinct OSM ways across the two maps");
}

// 3b. single 18-hole courses, card not reachable
{
  const w = await geo("Wanaki Golf Course (Menomonee Falls, WI)", "wanaki", { lat: 43.1108, lng: -88.1733, holes: 18, name: "Wanaki Golf Course" });
  basic("wanaki", w, 18); ok(w.m.osmName === "Wanaki Golf Course", "wanaki: OSM course name");
  // "Timber Ridge" is ambiguous: OSM/Nominatim (2026-12-23) know ONE in Wisconsin — Timber Ridge Golf Club, Minocqua
  // (Oneida County, ~200 miles north of the other corpus courses) — plus Timber Ridge Golf Club in East Lansing MI and
  // Brockport NY. The Wisconsin one is used; the owner should confirm which course was meant.
  const t = await geo("Timber Ridge Golf Club (Minocqua, WI — candidate, see note)", "timber_ridge_minocqua", { lat: 45.8225, lng: -89.7449, holes: 18, name: "Timber Ridge Golf Club" });
  basic("timber ridge (minocqua)", t, 18); ok(t.m.osmName === "Timber Ridge Golf Club", "timber ridge: OSM course name");
}

// 3c. 9-hole courses
{
  const a = await geo("Moor Downs Golf Course (Waukesha, WI) — 9 holes", "moor_downs_9", { lat: 43.021, lng: -88.2333, holes: 9, name: "Moor Downs Golf Course" });
  basic("moor downs", a, 9);
  const b = await geo("Lincoln Park Golf Course (Glendale, WI) — 9 holes", "lincoln_park_9", { lat: 43.1083, lng: -87.9214, holes: 9, name: "Lincoln Park Golf Course" });
  basic("lincoln park", b, 9);
  // a 9-hole map asked for as an 18-hole round must not be padded out to 18
  const c = await geo("Moor Downs asked for as 18 holes", "moor_downs_9", { lat: 43.0211, lng: -88.2333, holes: 18, name: "Moor Downs Golf Course" });
  ok(c.m.available && c.st.n === 9 && c.st.unique, `moor downs: asked for 18, the worker returns the 9 that exist and invents none (${c.st.n})`);
}

// 3d. 27-hole facilities. OSM draws three nines inside ONE boundary, each numbered 1..9 (Ironwood) or 1N..9N / 1E..9E /
// 1S..9S (Evergreen). Structural facts are asserted; what the parser does with them today is REPORTED as findings, not
// blessed: nothing here says the returned nine is the nine the golfer is playing.
{
  const i = await geo("Ironwood Golf Course (Sussex, WI) — 27 holes (three nines)", "ironwood_27", { lat: 43.1321, lng: -88.2806, holes: 27, name: "Ironwood Golf Course" });
  ok(i.m.available && i.m._live && i.st.measurable && neverVerified(i.m), "ironwood: a map is derived, measurable, and never called verified");
  ok(i.ways.length === 27 && i.m.counts.found === 27, "ironwood: the fixture carries all 27 hole ways and the parser sees them");
  ok(i.st.n <= 27 && i.m.holes.filter((h) => h.ref != null).every((h) => h.ref >= 1 && h.ref <= 9), `ironwood: no hole number above 9 is invented for a 27-hole facility (${i.st.n} holes returned)`);
  const idx = i.m.holes.map((h) => wayIdx(i, h)); const nines = new Set(idx.filter((x) => x >= 0).map((x) => Math.floor(x / 9)));
  if (i.st.n !== 27) finding(`Ironwood: 27 holes requested, ${i.st.n} returned (refs ${i.st.refs.map((r) => r ?? "?").join(",")}). The three nines all carry ref 1..9 in one boundary; the parser keeps the FIRST way per number and drops the rest.`);
  if (nines.size > 1 && i.st.n < 27) finding(`Ironwood: the returned holes are a MIX of ${nines.size} different nines (fixture way index per returned hole: ${idx.join(",")}; 0-8 = first nine, 9-17 = second, 18-26 = third). Two ways are tagged ref "Birr - 1"/"Birr - 2" (not a number), so holes 1-2 come from another nine and the real Birr 1-2 come back unnumbered.`);
  const e = await geo("Evergreen Country Club (Walworth County, WI) — 27 holes (North / East / South nines)", "evergreen_27", { lat: 42.7149, lng: -88.5355, holes: 27, name: "Evergreen Country Club" });
  ok(e.m.available && e.m._live && e.st.measurable && neverVerified(e.m), "evergreen: a map is derived, measurable, and never called verified");
  ok(e.ways.length === 26 && !e.ways.some((w) => w.tags.ref === "6S"), "evergreen: OSM (api.openstreetmap.org, 2026-12-23) has 26 hole ways — 6S is missing (way 1016259969 was retagged golf=cartpath in June 2026)");
  ok(e.st.unique && e.st.numbered && e.st.refs.every((r) => r >= 1 && r <= 9), `evergreen: returned hole numbers are unique and within 1..9 (${e.st.refs.join(",")})`);
  const eidx = e.m.holes.map((h) => wayIdx(e, h)); const letters = new Set(eidx.map((x) => (e.ways[x]?.tags.ref || "?").slice(-1)));
  ok(letters.size === 1, `evergreen: the returned holes all belong to ONE nine (${[...letters].join(",")})`);
  if (e.st.n !== 27) finding(`Evergreen: 27 holes requested, ${e.st.n} returned — only the ${[...letters].join("/")} nine. Refs "1N"/"1E"/"1S" all parse to 1, so the other two nines are dropped as duplicates; there is no way to ask for the East or South nine, and South can never be complete (6S missing in OSM).`);
  if (e.m.counts.courses > 1) finding(`Evergreen: the boundary is a multipolygon relation whose outer ring is split over ${e.m.counts.courses} member ways; the parser treats each member way as its own closed "course" ring instead of joining them.`);
}

// 3e. two 18-hole courses sharing a clubhouse AND one OSM boundary (Grand Geneva: The Brute and The Highlands).
{
  const q = (name, d) => ({ lat: 42.6092 + d, lng: -88.3938, holes: 18, name });
  const a = await geo("Grand Geneva Resort (Lake Geneva, WI) — asked for \"The Brute\"", "grand_geneva_36", q("Grand Geneva Resort — The Brute", 0));
  const b = await geo("Grand Geneva Resort (Lake Geneva, WI) — asked for \"The Highlands\"", "grand_geneva_36", q("Grand Geneva Resort — The Highlands", 0.0001));
  for (const [n, r] of [["brute", a], ["highlands", b]]) basic(`grand geneva (${n})`, r, 18);
  ok(a.ways.length === 36 && a.m.counts.found === 36 && a.m.counts.courses === 1, "grand geneva: 36 hole ways, each number 1..18 twice, inside a single unnamed-per-course boundary");
  const ia = a.m.holes.map((h) => wayIdx(a, h)), ib = b.m.holes.map((h) => wayIdx(b, h));
  const oneCourse = (ix) => ix.every((x) => x >= 0 && x < 18) || ix.every((x) => x >= 18);
  ok(oneCourse(ia) && oneCourse(ib), "grand geneva: each returned 18 is one physical course, not a blend of the two (observed: the first-drawn 18)");
  if (ia.join() === ib.join()) finding(`Grand Geneva: asking for "The Brute" and for "The Highlands" returns the SAME 18 holes (the 18 that happen to come first in OSM's element order). OSM has one boundary ("${a.m.osmName}") and no per-course name on the hole ways, so the parser cannot pick the named course; without a catalog scorecard nothing detects that one of the two names is being shown the other course's holes.`);
  // the two courses are distinguishable by measurement: a card would separate them
  const g1 = a.ways.slice(0, 18), g2 = a.ways.slice(18);
  const asMap = (ws) => ws.map((w) => ({ ref: Number(w.tags.ref), line: w.geometry.map((p) => [p.lat, p.lon]) })).sort((x, y) => x.ref - y.ref);
  const selfCard = (ws) => asMap(ws).map((h) => ({ num: h.ref, par: Number(ws.find((w) => Number(w.tags.ref) === h.ref).tags.par), yards: measureHole(h).lineYds }));
  const cross = assocReport(asMap(g2), selfCard(g1)), same = assocReport(asMap(g1), selfCard(g1));
  console.log(`     the second 18 measured against the first 18's own lengths + OSM par tags (NOT an official card): ${cross.status}, ${cross.fails} holes fail; the first 18 against itself: ${same.status}`);
  ok(same.status === "ok" && cross.status === "mismatch", "grand geneva: the two 18s are measurably different courses (a scorecard would tell them apart)");
}

// ------------------------------------------------------------------ 4. negative control through the worker itself
// A catalog course carrying Merrill Hills' OFFICIAL card, placed (wrongly) on Bristlecone's ground: the golfer must not
// get Bristlecone's holes as GPS guidance for it.
{
  const mh = CARDED[0], bc = CARDED[2];
  const rec = await up({ name: "P12 Control Course", where: "Hartland, WI", holes: mh.tees.find((t) => t.name === "Blue").holes, tees: mh.tees, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: bc.lat + 0.0003, lng: bc.lng });
  const m = await holemap(bc.osm, { lat: bc.lat + 0.0003, lng: bc.lng, holes: 18, name: "P12 Control Course", cid: rec.id });
  console.log(`\n== worker negative control: Merrill Hills' official card on Bristlecone's geometry -> available ${!!m.available}, assoc ${m.assoc?.status ?? "-"} (${m.assoc?.fails ?? "-"} fail), guidance ${m.guidance ?? "shown"}, geoState ${m.geoState ?? "-"}`);
  ok(!m.available || (m.guidance === "withheld" && m.assoc && m.assoc.status === "mismatch"), "worker: another course's geometry is not offered as guidance for this card (withheld, mismatch)");
}

if (FINDINGS.length) { console.log(`\n== ${FINDINGS.length} findings for human review (reported, not asserted as correct behaviour)`); FINDINGS.forEach((f, i) => console.log(`   ${i + 1}. ${f}`)); }

await mf.dispose();
console.log(`P12 real-course corpus: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
