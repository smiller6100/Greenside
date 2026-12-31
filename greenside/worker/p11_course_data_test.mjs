// P11 — course data release blockers, against the REAL worker bundle + Durable Objects (miniflare), using the
// actual production record of the owner-reported course (worker/fixtures/p11_brandybrook_scan.json).
//   1. Provider ids: GolfCourseAPI ids are now alphanumeric ("t5qtw9te"); the detail route used to 404 on them.
//   2. Scanned "Par"/"Handicap" rows are never tees; the default tee is a real tee; hole yards are never a fake 0.
//   3. Alias spellings ("The Legends of Brandybrook" / "The Legend At Brandybrook") are one catalog record.
//   4. Pure checks: alias keys, distinct courses at one facility stay distinct, sanitizer rules.
//   5. ChatGPT P11 review A-E: provider conversion, search de-duplication, alias evidence, coordinates, sanitizer.
// Run: node worker/p11_course_data_test.mjs  (needs worker_bundle.mjs, card_sanitize_bundle.mjs, course_alias_bundle.mjs, provider_cards_bundle.mjs)
import { seedCourse } from "./_seed.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { join } from "node:path";
import { readFileSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
const { sanitizeCard, isRowLabelTee } = await import(join(ROOT, "card_sanitize_bundle.mjs"));
const { courseAliasKey, aliasCandidates, sameForDisplay, corroborated, kmApart } = await import(join(ROOT, "course_alias_bundle.mjs"));
const { courseToHoles, gcToHoles, poolListings } = await import(join(ROOT, "provider_cards_bundle.mjs"));
const SCAN = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/p11_brandybrook_scan.json"), "utf8"));
console.log("P11 course data (provider ids, scanned rows, aliases)");

// ---- 4. pure: alias evidence (C) ----
const BB = { name: "The Legends of Brandybrook", where: "Wales WI", lat: 43.0066, lng: -88.3545 };
ok(courseAliasKey("The Legends of Brandybrook") === courseAliasKey("The Legend At Brandybrook"), "Legends of / Legend At share an alias key");
ok(aliasCandidates(BB, { name: "The Legend At Brandybrook", where: "Wales, WI" }), "alias spelling is a CANDIDATE");
ok(!corroborated(BB, { name: "The Legend At Brandybrook", where: "Wales, WI" }), "a name + town alone does NOT corroborate (no coordinates)");
ok(!corroborated(BB, { name: "The Legend At Brandybrook", where: "" , lat: null, lng: null }), "blank town + no coords never corroborates");
ok(!corroborated(BB, { name: "The Legend At Brandybrook", where: "", lat: 43.0071, lng: -88.3550 }), "a blank town never corroborates, even with near coordinates");
ok(corroborated(BB, { name: "The Legend At Brandybrook", where: "Wales, WI", lat: 43.0071, lng: -88.3550 }), "same known town + coordinates within 3 km corroborate (name evidence)");
ok(!corroborated(BB, { name: "The Legend At Brandybrook", where: "Wales, WI", lat: 43.30, lng: -88.35 }), "conflicting coordinates (33 km) never corroborate, even with the same town");
ok(!sameForDisplay(BB, { name: "The Legend At Brandybrook", where: "Wales, WI", lat: 43.30, lng: -88.35 }), "conflicting coordinates: search shows both");
ok(sameForDisplay(BB, { name: "The Legend At Brandybrook", where: "Wales, WI" }), "same known town, no conflicting coords: search shows one");
ok(!sameForDisplay(BB, { name: "The Legend At Brandybrook", where: "" }), "missing town and no coords: search shows both");
ok(!aliasCandidates({ name: "Blackwolf Run - River", where: "Kohler, WI" }, { name: "Blackwolf Run - Meadow Valleys", where: "Kohler, WI" }), "two courses at one facility stay distinct");
ok(courseAliasKey("Brown Deer Park Golf Course") === "brown deer park", "filler words dropped");
const near = kmApart({ lat: 43, lng: -88 }, { lat: 43.009, lng: -88 }); ok(near > 0.9 && near < 1.1, `haversine ~1 km (${near})`);
ok(kmApart({ lat: 0, lng: 0 }, { lat: 43, lng: -88 }) === null, "0,0 is not a coordinate");

// ---- 4b. search pool (B): independent expected results ----
const L = (id, name, where, lat, lng, extra = {}) => ({ id, name, where, lat, lng, ...extra });
const ids = (p) => p.map((c) => c.id).sort().join(",");
ok(ids(poolListings([], [], [L("a1", "Pine Valley GC", "Clementon, NJ", 39.78, -74.97), L("a2", "Pine Valley GC", "Pine Valley, CA", 32.82, -116.53)])) === "a1,a2", "same name, different towns: both shown");
ok(ids(poolListings([L("c_1", "Riverside", "Portland, OR", 45.5, -122.6, { saved: true })], [], [L("a3", "Riverside", "Portland, ME", 43.6, -70.3)])) === "a3,c_1", "same name, different states: both shown");
ok(ids(poolListings([], [L("g1", "Royal Links", "Ayr, UK", 55.46, -4.63)], [L("a4", "Royal Links", "Ayr, AU", -19.57, 147.4)])) === "a4,g1", "same name, different countries: both shown");
ok(ids(poolListings([], [], [L("a5", "Blackwolf Run — River", "Kohler, WI", 43.72, -87.8), L("a6", "Blackwolf Run — Meadow Valleys", "Kohler, WI", 43.72, -87.8)])) === "a5,a6", "same facility, different layouts: both shown");
{ const p = poolListings([L("c_9", "The Legends of Brandybrook", "Wales, WI", 43.0066, -88.3545, { saved: true, confidence: 0.2 })], [], [L("t5qtw9te", "The Legend At Brandybrook", "Wales, WI", 43.0070, -88.3549)]);
  ok(p.length === 1 && p[0].id === "t5qtw9te" && p[0].aliases?.[0]?.id === "c_9", "alternate names, same place: one listing, better card kept, alias retained"); }
ok(ids(poolListings([L("c_8", "Oak Hill", "", null, null, { saved: true })], [], [L("a7", "Oak Hill", "Rochester, NY", 43.1, -77.5)])) === "a7,c_8", "missing town: not hidden");
ok(ids(poolListings([L("c_7", "Oak Hill", "Rochester, NY", 43.30, -77.5, { saved: true })], [], [L("a8", "Oak Hill", "Rochester, NY", 43.1, -77.5)])) === "a8,c_7", "conflicting coordinates: not hidden");
ok(ids(poolListings([], [], [L("a9", "Eagle Creek", "Indianapolis, IN", 39.86, -86.3), L("b1", "Eagle Creek", "Indianapolis, IN", 39.86, -86.3)])) === "a9,b1", "same name, different provider ids: both shown");
{ const mine = (id, name, where, lat, lng, x) => L(id, name, where, lat, lng, { saved: true, confidence: 0.2, ...x }), one = (p) => p.map((c) => String(c.id)).join(","); // a course GS2 holds, and what the card service calls it
  const res = poolListings([mine("c_mo", "Majestic Oaks at Lake Lawn Resort", "Delavan, WI", 42.624, -88.602, { ext: { gca: "fry" } })], [], [L("fry", "Majestic Oaks", "Delavan, WI", 42.622, -88.603), L("oth", "Lake Lawn Majestic", "Delavan, WI", 42.62, -88.6)]); ok(one(res) === "c_mo,oth" && res[0].aliases?.[0]?.id === "fry" && !("ext" in res[0]), "the listing GS2 holds under another name is one listing, GS2's own; another id stays: " + one(res));
  const three = mine("c_ma", "Mascoutin Golf Club", "Berlin, WI", 43.944, -88.96, { nines: ["Red", "White", "Blue"] }), T = "\u2014", l = [L("m1", `Mascoutin Golf Club ${T} Blue/Red`, "Berlin, WI", 43.945, -88.963), L("m2", `Mascoutin Golf Club ${T} White Course`, "Berlin, WI", null, null), L("m3", `Mascoutin Golf Club ${T} Executive`, "Berlin, WI", 43.945, -88.963), L("m4", `Mascoutin Golf Club ${T} Blue/Red`, "Berlin, MD", 38.3, -75.2)]; ok(one(poolListings([three], [], l)) === "c_ma,m3,m4", "its nines are chosen inside it; a course that is none of them, or elsewhere, stays: " + one(poolListings([three], [], l)));
  ok(one(poolListings([mine("c_mb", "Mascoutin Golf Club", "Berlin, WI", 43.944, -88.96, {})], [], l.slice(0, 1))) === "c_mb,m1", "without nines of its own nothing is folded into it"); }
ok(poolListings([L("c_6", "Eagle Creek", "Indianapolis, IN", 39.86, -86.3, { saved: true })], [], [L("a9", "Eagle Creek", "Indianapolis, IN", 39.86, -86.3)]).length === 1, "the same course from two sources: one listing");

// ---- 4c. provider conversion (A): expected values written from the fixture card, not from the converter ----
const GCA = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/p11_gca_course.json"), "utf8"));
const cv = courseToHoles(GCA.course);
ok(cv.tees.length === 4, `men's AND women's tees kept (${cv.tees.map((t) => t.name)})`);
ok(JSON.stringify(cv.tees.map((t) => t.name)) === JSON.stringify(["Blue", "White", "Red", "White (W)"]), "a women's tee sharing a men's name is labelled (W)");
const red = cv.tees.find((t) => t.name === "Red"), blue = cv.tees.find((t) => t.name === "Blue"), wW = cv.tees.find((t) => t.name === "White (W)");
ok(red.holes[3].par === 5 && blue.holes[3].par === 4, "per-tee par kept (hole 4: women 5, men 4)");
ok(red.holes[0].si === 5 && blue.holes[0].si === 7 && wW.holes[1].si === 1, "per-tee stroke index kept (never overwritten by another tee)");
ok(blue.rating === 72.4 && blue.slope === 131 && red.rating === 71.1 && red.slope === 124, "course rating and slope kept per tee");
ok(cv.defaultTee === "White" && cv.rating === 70.6 && cv.slope === 127, `default = middle men's tee with its rating/slope (${cv.defaultTee})`);
ok(cv.holes.length === 18 && cv.holes[0].yards === 360 && cv.holes[17].num === 18, "hole 1..18 in card order");
ok(cv.siEstimated === false && cv.siMissing === false, "nothing estimated");
const gap = JSON.parse(JSON.stringify(GCA.course)); gap.tees.male[1].holes[6].par = null; gap.tees.male[1].holes[2].yardage = 0; gap.tees.male[1].holes.forEach((h) => { h.handicap = 0; });
const cg = courseToHoles(gap); const gw = cg.tees.find((t) => t.name === "White");
ok(gw.holes[6].par === 0 && cg.parMissing.includes(7), "missing par stays unknown (0), reported (never defaulted to 4)");
ok(gw.holes[2].yards === 0, "missing yardage stays unknown");
ok(gw.holes.every((h) => h.si === 0) && cg.siMissing && cg.siEstimated === false, "missing stroke index stays unknown (never estimated or borrowed)");
const dupSi = JSON.parse(JSON.stringify(GCA.course)); dupSi.tees.male[0].holes[5].handicap = 1;
ok(courseToHoles(dupSi).tees[0].holes.every((h) => h.si === 0), "a non-permutation SI row is unknown, not half-trusted");
ok(courseToHoles({ club_name: "X", tees: {} }).holes.length === 0, "no tees: no holes (no fake card)");
ok(courseToHoles({ club_name: "X", tees: { male: [{ tee_name: "B", holes: [{ par: 9, yardage: -5, handicap: 1 }] }] } }).holes[0].par === 0, "implausible par 9 is unknown");
const GC = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/p11_golfcore_course.json"), "utf8"));
const gcv = gcToHoles(GC);
ok(gcv.layouts.length === 2 && gcv.tees.length === 2, `both GolfCore layouts kept (${gcv.tees.map((t) => t.name)})`);
ok(gcv.tees[1].name === "South/East · Blue" && gcv.tees[1].holes[3].par === 5 && gcv.tees[1].holes[0].si === 5, "second layout keeps its own par and SI");
ok(gcv.defaultTee === "North/South · Blue" && gcv.holes[3].par === 4, "default from the first layout");
ok(gcToHoles({ name: "Y", layouts: [] }).holes.length === 0, "GolfCore: no layouts -> empty, no fake card");

// ---- 4d. sanitizer (E) ----
for (const n of ["Par", "Handicap", "HCP", "Men's Handicap", "S.I.", "Index", "Total"]) ok(isRowLabelTee(n), `row label is not a tee: ${n}`);
for (const n of ["Elders", "Junior", "Blue", "Gold", "Black/Blue", "Championship"]) ok(!isRowLabelTee(n), `real tee kept: ${n}`);
const sc = sanitizeCard(SCAN.holes, SCAN.tees, SCAN.defaultTee);
ok(JSON.stringify(sc.dropped.sort()) === JSON.stringify(["Handicap", "Par"]), `Par + Handicap rows dropped (${sc.dropped})`);
ok(sc.defaultTee === "Elders", `default tee is a real tee (${sc.defaultTee})`);
ok(sc.holes.every((h) => h.yards > 0) && sc.holes[0].yards === 282, "hole yards come from the real default tee");
ok(sc.holes.every((h, i) => h.par === SCAN.holes[i].par && h.si === SCAN.holes[i].si), "pars and stroke indexes are never altered");
ok(sc.structural === true && sc.issues.some((i) => i.code === "row-as-tee"), "the Brandybrook scan is flagged as structurally defective (needs review)");
const siRow = sanitizeCard(SCAN.holes, [{ name: "Blue", holes: SCAN.holes.map((h) => ({ yards: h.si })) }, SCAN.tees[0]], "Blue");
ok(siRow.tees.length === 1 && siRow.defaultTee === "Elders", "a stroke-index row under a tee-like name is dropped");
const partial = sanitizeCard(SCAN.holes.map((h) => ({ ...h, yards: 0 })), [SCAN.tees[1]], "Junior");
ok(partial.yardsMissing.length === 1 && partial.yardsMissing[0] === 18 && partial.holes[17].yards === 0, "a missing yard stays 0 and is reported as missing, never invented");
const none = sanitizeCard(SCAN.holes.map((h) => ({ ...h, yards: 0 })), [{ name: "Par", holes: SCAN.holes }], "Par");
ok(none.tees === null && none.defaultTee === null && none.yardsMissing.length === 18, "card with no real tee: no fake tee, all yards missing");
{ // reordered tee holes: matched by hole NUMBER, not position
  const hs = [1, 2, 3].map((n) => ({ num: n, par: 4, si: n, yards: 0 }));
  const r = sanitizeCard(hs, [{ name: "Blue", holes: [{ num: 3, yards: 330 }, { num: 1, yards: 310 }, { num: 2, yards: 320 }] }], "Blue");
  ok(r.holes.map((h) => h.yards).join() === "310,320,330", "reordered tee holes refill by hole number"); }
{ // partial: only the unknown holes are filled, a known hole value is never overwritten
  const hs = [{ num: 1, par: 4, si: 1, yards: 300 }, { num: 2, par: 4, si: 2, yards: 0 }];
  const r = sanitizeCard(hs, [{ name: "Blue", holes: [{ num: 1, yards: 350 }, { num: 2, yards: 410 }] }], "Blue");
  ok(r.holes[0].yards === 300 && r.holes[1].yards === 410, "partial card: hole 2 filled, hole 1 kept"); }
{ const r = sanitizeCard([{ num: 1, par: 4, si: 1, yards: -40 }, { num: 2, par: 4, si: 2, yards: 2400 }], null, null);
  ok(r.holes[0].yards === 0 && r.holes[1].yards === 0 && r.issues.filter((i) => i.code === "yards-implausible").length === 2, "negative / implausible yards become unknown and are reported"); }
{ const r = sanitizeCard([1, 2, 3].map((n) => ({ num: n, par: 4, si: n, yards: 0 })), [{ name: "Blue", holes: [{ yards: 300 }, { yards: 310 }] }], "Blue");
  ok(r.holes.every((h) => h.yards === 0), "unnumbered tee of a different length: no positional guess"); }
{ const nine = Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 350 }));
  const r = sanitizeCard(nine, [{ name: "White", holes: nine.map((h) => ({ num: h.num, yards: 350 })) }], "White");
  ok(r.structural === false && r.issues.length === 0, "a clean nine-hole card raises no issues"); }
{ const multi = ["Red", "White"].flatMap((nine) => Array.from({ length: 9 }, (_, i) => ({ nine, num: i + 1, par: 4, si: 2 * i + 1, yards: 0 })));
  const r = sanitizeCard(multi, [{ name: "Blue", holes: multi.map((h) => ({ nine: h.nine, num: h.num, yards: h.nine === "Red" ? 300 + h.num : 400 + h.num })) }], "Blue");
  ok(r.holes[0].yards === 301 && r.holes[9].yards === 401 && !r.issues.some((i) => i.code === "hole-number-duplicate"), "multi-nine card: refill by nine + number, no false duplicate"); }
{ const r = sanitizeCard([{ num: 1, par: 8, si: 1, yards: 300 }, { num: 2, par: 4, si: 1, yards: 300 }], null, null);
  ok(r.holes[0].par === 8 && r.issues.some((i) => i.code === "par-implausible") && r.issues.some((i) => i.code === "si-invalid") && r.structural, "bad par / repeated SI are reported, never 'fixed'"); }

// ---- routes ----
const DO = (c) => ({ className: c, useSQLite: true });
// No outbound network: results must not depend on whether the runner can reach a geocoder or OSM (CI can; this
// container cannot — a geocoded "no coordinates" listing made the alias check environment-dependent on CI).
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  // A stubbed geocoder answers ONLY for "Legends Brandybrook" (with the Wales location), reproducing what CI's real
  // geocoder did: coordinates derived from the name itself must never count as identity evidence.
  outboundService: (req) => { const u = new URL(req.url);
    if (u.hostname === "nominatim.openstreetmap.org" && /legends brandybrook/i.test(u.searchParams.get("q") || "")) return Response.json([{ class: "leisure", type: "golf_course", lat: "43.0068", lon: "-88.3547" }]);
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787";
let ip = 10;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _raw: t }; } };
const api = async (p, b) => { const r = await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++}` }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await J(r) }; };

// 1. provider id shape reaches the provider branch (no key here -> 503 "Not configured"), never a 404 "Not found".
for (const id of ["t5qtw9te", "skd3626a", "12345"]) { const r = await api(`/api/courses/${id}`); ok(r.status === 503, `provider id ${id} is routed to the provider (got ${r.status})`); }
ok((await api("/api/courses/bad.id")).status === 404, "malformed id still 404");

// 2. the misread scan as production holds it (golfers' rounds put such records there before course authority); reads come back repaired.
const LAT = 43.0066, LNG = -88.3545;
const r1 = await api("/api/round", { name: "Sat", courseName: "The Legends of Brandybrook", courseWhere: "Wales WI", lat: LAT, lng: LNG,
  course: SCAN.holes, tees: SCAN.tees, teeName: "Handicap", players: [{ name: "Sam" }], formats: { gross: true } });
ok(!((await api("/api/courses/search?q=brandybrook")).body.courses || []).some((c) => c.saved), "a golfer's round puts no course on the shared list");
const old = (name, where, holes, tees, more) => seedCourse(mf, { name, where, holes, tees, ...more }), one = [SCAN.tees[0]], oneHoles = SCAN.tees[0].holes || SCAN.holes;
await old("The Legends of Brandybrook", "Wales WI", SCAN.holes, SCAN.tees, { lat: LAT, lng: LNG, defaultTee: "Handicap" });
ok(r1.status === 200, `round created (${r1.status})`);
let s = await api("/api/courses/search?q=brandybrook");
const cid = (s.body.courses || []).find((c) => c.saved)?.id;
ok(cid && cid.startsWith("c_"), "scan banked in the catalog");
const g = await api(`/api/courses/${cid}`);
ok(Array.isArray(g.body.tees) && !g.body.tees.some((t) => /^(par|handicap)$/i.test(t.name)), `read: no Par/Handicap tee (${(g.body.tees || []).map((t) => t.name)})`);
ok(g.body.defaultTee && !/^(par|handicap)$/i.test(g.body.defaultTee), `read: default tee is real (${g.body.defaultTee})`);
ok((g.body.holes || []).every((h) => h.yards > 0), "read: no zero-yard holes");
ok(g.body.needsReview === true && g.body.verified === false && (g.body.cardIssues || []).includes("row-as-tee"), "E: the defective scanned card is flagged needs-review, never verified");
ok(typeof s.body.courses[0].confidence === "number" && s.body.courses[0].confidence < 0.5, `search carries card confidence (${s.body.courses[0].confidence})`);

// 3. the alias spelling resolves to the same record (no duplicate listing).
await old("The Legend At Brandybrook", "Wales, WI", oneHoles, one, { lat: LAT, lng: LNG, defaultTee: "Elders" });
s = await api("/api/courses/search?q=brandybrook");
const saved = (s.body.courses || []).filter((c) => c.saved);
const recIds = () => new Set((s.body.courses || []).flatMap((c) => [c, ...(c.aliases || [])]).map((c) => c.id).filter((x) => String(x).startsWith("c_")));
// P11-4: a round's client-supplied coordinates are NOT independent evidence -> a separate (recoverable) record...
ok(recIds().size === 2, `alias spelling from a round is its own record (${[...recIds()]})`);
// ...but search shows ONE listing for the same place (display only; the other kept as an alias).
ok(saved.length === 1 && (saved[0].aliases || []).length === 1, `search shows one Brandybrook listing (${saved.map((c) => c.id + ":" + c.name)})`);
// A genuinely different course at a different town is still its own record.
await old("Brandybrook Links", "Elsewhere, MN", SCAN.holes, one, { lat: 45.1, lng: -93.2, defaultTee: "Elders" });
s = await api("/api/courses/search?q=brandybrook");
ok((s.body.courses || []).filter((c) => c.saved).length === 2 && recIds().size === 3, "a different course (other town) is neither merged nor hidden");

// C/D. an alias spelling WITHOUT its own coordinates is not associated, even when a geocoder finds the alias's location
// from the name (circular evidence) -> its own, recoverable record.
await old("Legends Brandybrook", "", oneHoles, one, { lat: 43.0068, lng: -88.3543, coordsFromName: true, defaultTee: "Elders" });
const all = await (await mf.getDurableObjectNamespace("COURSE_CATALOG")).get((await mf.getDurableObjectNamespace("COURSE_CATALOG")).idFromName("catalog"));
s = await api("/api/courses/search?q=brandybrook");
{ const all = (s.body.courses || []).flatMap((c) => [c, ...(c.aliases || [])]);
  const tid = all.find((c) => c.name === "Legends Brandybrook")?.id;
  const tue = tid ? (await api(`/api/courses/${tid}`)).body : null;
  ok(tue && Math.abs(tue.lat - 43.0068) < 1e-6 && tue.coordSrc === "geocode", `scenario check: the name-only listing got name-geocoded coordinates, stored AS geocode (${tue?.lat}, ${tue?.coordSrc})`); }
ok(recIds().size === 4, `a name-only alias (no town, name-geocoded coords) is NOT merged into the Wales record (${[...recIds()]})`);
// D. a later save with null coordinates never erases the stored location.
await api("/api/round", { name: "Wed", courseName: "The Legends of Brandybrook", courseWhere: "Wales WI", lat: null, lng: null, course: oneHoles, tees: one, teeName: "Elders", players: [{ name: "Di" }], formats: { gross: true } });
await old("The Legends of Brandybrook", "Wales WI", oneHoles, one, { lat: null, lng: null, defaultTee: "Elders" });
const g2 = await api(`/api/courses/${cid}`);
ok(Math.abs(g2.body.lat - LAT) < 1e-6 && Math.abs(g2.body.lng - LNG) < 1e-6, `null coordinates do not erase the location (${g2.body.lat},${g2.body.lng})`);
// A. a round whose stroke index was ESTIMATED reaches the shared list not at all.
{ const hs = SCAN.tees[0].holes ? SCAN.tees[0].holes.map((h, i) => ({ num: i + 1, par: SCAN.holes[i].par, yards: h.yards ?? 300, si: 18 - i })) : [];
  await api("/api/round", { name: "Thu", courseName: "Estimate Hollow", courseWhere: "Nowhere, WI", lat: 44.5, lng: -89.5, course: hs, tees: [{ name: "Blue", holes: hs }], teeName: "Blue", siEstimated: true, players: [{ name: "Ed" }], formats: { gross: true } });
  ok(!((await api("/api/courses/search?q=estimate%20hollow")).body.courses || []).some((c) => c.saved), "an estimated stroke index never becomes shared card data"); }
await mf.dispose();

// ---- 6. provider responses through the real route (stubbed upstream; no network, no credentials) ----
const GCA_BODY = readFileSync(join(ROOT, "worker/fixtures/p11_gca_course.json"), "utf8");
const calls = {}; let mode = {};
const mf2 = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", GOLF_API_KEY: "test-dummy" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (u.hostname !== "api.golfcourseapi.com") return new Response("blocked in test", { status: 599 });
    const id = u.pathname.split("/").pop(); calls[id] = (calls[id] || 0) + 1;
    const m = mode[id];
    if (m === "ok") return new Response(GCA_BODY, { headers: { "content-type": "application/json" } });
    if (m === "429") return new Response("slow down", { status: 429 });
    if (m === "429-then-ok") return calls[id] < 2 ? new Response("slow down", { status: 429 }) : new Response(GCA_BODY, { headers: { "content-type": "application/json" } });
    if (m === "500") return new Response("down", { status: 503 });
    if (m === "invalid") return new Response("<html>oops</html>", { headers: { "content-type": "text/html" } });
    if (m === "schema") return new Response(JSON.stringify({ data: { club: "x" } }), { headers: { "content-type": "application/json" } });
    if (m === "noholes") return new Response(JSON.stringify({ course: { club_name: "Empty", tees: { male: [{ tee_name: "B", holes: [] }] } } }), { headers: { "content-type": "application/json" } });
    return new Response("{}", { status: 404 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf2.ready;
const get2 = async (id) => { const r = await mf2.dispatchFetch(`${base}/api/courses/${id}`); return { status: r.status, body: await J(r) }; };
mode = { t5qtw9te: "ok", rl429aaa: "429", rlthenok: "429-then-ok", outage01: "500", badbody1: "invalid", schema01: "schema", noholes1: "noholes", missing1: "404" };
{ const r = await get2("t5qtw9te");
  ok(r.status === 200 && r.body.tees?.length === 4 && r.body.defaultTee === "White" && r.body.rating === 70.6 && r.body.slope === 127, `alphanumeric provider id returns the full card (${r.status} ${r.body.defaultTee})`);
  ok(r.body.tees.find((t) => t.name === "Red")?.holes[3].par === 5, "women's tee par survives the route"); }
{ const r = await get2("rl429aaa"); ok(r.status === 429 && calls.rl429aaa === 3, `rate limit: retried 3x then reported 429 (${r.status}, ${calls.rl429aaa} calls)`); }
{ const r = await get2("rlthenok"); ok(r.status === 200 && r.body.holes?.length === 18, "rate-limit blip: retry recovers"); }
{ const r = await get2("outage01"); ok(r.status === 503 && r.body.error === "upstream", `outage: reported, not a fake card (${r.status})`); }
{ const r = await get2("badbody1"); ok(r.status === 502 && r.body.error === "upstream-schema", `invalid body: 502 upstream-schema (${r.status})`); }
{ const r = await get2("schema01"); ok(r.status === 502 && r.body.error === "upstream-schema", `schema change: 502, not an empty card (${r.status})`); }
{ const r = await get2("noholes1"); ok(r.status === 502 && r.body.error === "upstream-no-holes", `no holes: 502 (${r.status})`); }
{ const n0 = calls.schema01; await get2("schema01"); ok(calls.schema01 > n0, "an upstream error is not cached (next request asks the provider again)"); }
{ const r = await get2("missing1"); ok(r.status === 404 && calls.missing1 === 1, "a real miss (404) is not retried"); }
await mf2.dispose();
console.log(`\nP11 course data: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
