// P11 — course data release blockers, against the REAL worker bundle + Durable Objects (miniflare), using the
// actual production record of the owner-reported course (worker/fixtures/p11_brandybrook_scan.json).
//   1. Provider ids: GolfCourseAPI ids are now alphanumeric ("t5qtw9te"); the detail route used to 404 on them.
//   2. Scanned "Par"/"Handicap" rows are never tees; the default tee is a real tee; hole yards are never a fake 0.
//   3. Alias spellings ("The Legends of Brandybrook" / "The Legend At Brandybrook") are one catalog record.
//   4. Pure checks: alias keys, distinct courses at one facility stay distinct, sanitizer rules.
// Run: node worker/p11_course_data_test.mjs  (needs worker_bundle.mjs, card_sanitize_bundle.mjs, course_alias_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { join } from "node:path";
import { readFileSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
const { sanitizeCard, isRowLabelTee } = await import(join(ROOT, "card_sanitize_bundle.mjs"));
const { courseAliasKey, sameCourseListing } = await import(join(ROOT, "course_alias_bundle.mjs"));
const SCAN = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/p11_brandybrook_scan.json"), "utf8"));
console.log("P11 course data (provider ids, scanned rows, aliases)");

// ---- 4. pure ----
ok(courseAliasKey("The Legends of Brandybrook") === courseAliasKey("The Legend At Brandybrook"), "Legends of / Legend At share an alias key");
ok(sameCourseListing({ name: "The Legends of Brandybrook", where: "Wales WI" }, { name: "The Legend At Brandybrook", where: "Wales, WI" }), "same course across punctuation in town");
ok(!sameCourseListing({ name: "Blackwolf Run - River", where: "Kohler, WI" }, { name: "Blackwolf Run - Meadow Valleys", where: "Kohler, WI" }), "two courses at one facility stay distinct");
ok(!sameCourseListing({ name: "Legend Golf Club", where: "Wales, WI" }, { name: "Legend Golf Club", where: "Bend, OR" }), "same name in another town stays distinct");
ok(courseAliasKey("Brown Deer Park Golf Course") === "brown deer park", "filler words dropped");
for (const n of ["Par", "Handicap", "HCP", "Men's Handicap", "S.I.", "Index", "Total"]) ok(isRowLabelTee(n), `row label is not a tee: ${n}`);
for (const n of ["Elders", "Junior", "Blue", "Gold", "Black/Blue", "Championship"]) ok(!isRowLabelTee(n), `real tee kept: ${n}`);
const sc = sanitizeCard(SCAN.holes, SCAN.tees, SCAN.defaultTee);
ok(JSON.stringify(sc.dropped.sort()) === JSON.stringify(["Handicap", "Par"]), `Par + Handicap rows dropped (${sc.dropped})`);
ok(sc.defaultTee === "Elders", `default tee is a real tee (${sc.defaultTee})`);
ok(sc.holes.every((h) => h.yards > 0) && sc.holes[0].yards === 282, "hole yards come from the real default tee");
ok(sc.holes.every((h, i) => h.par === SCAN.holes[i].par && h.si === SCAN.holes[i].si), "pars and stroke indexes are never altered");
const siRow = sanitizeCard(SCAN.holes, [{ name: "Blue", holes: SCAN.holes.map((h) => ({ yards: h.si })) }, SCAN.tees[0]], "Blue");
ok(siRow.tees.length === 1 && siRow.defaultTee === "Elders", "a stroke-index row under a tee-like name is dropped");
const partial = sanitizeCard(SCAN.holes.map((h) => ({ ...h, yards: 0 })), [SCAN.tees[1]], "Junior");
ok(partial.yardsMissing.length === 1 && partial.yardsMissing[0] === 18 && partial.holes[17].yards === 0, "a missing yard stays 0 and is reported as missing, never invented");
const none = sanitizeCard(SCAN.holes.map((h) => ({ ...h, yards: 0 })), [{ name: "Par", holes: SCAN.holes }], "Par");
ok(none.tees === null && none.defaultTee === null && none.yardsMissing.length === 18, "card with no real tee: no fake tee, all yards missing");

// ---- routes ----
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787";
let ip = 10;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _raw: t }; } };
const api = async (p, b) => { const r = await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++}` }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await J(r) }; };

// 1. provider id shape reaches the provider branch (no key here -> 503 "Not configured"), never a 404 "Not found".
for (const id of ["t5qtw9te", "skd3626a", "12345"]) { const r = await api(`/api/courses/${id}`); ok(r.status === 503, `provider id ${id} is routed to the provider (got ${r.status})`); }
ok((await api("/api/courses/bad.id")).status === 404, "malformed id still 404");

// 2. a round banks the misread scan exactly as production did; reads come back repaired.
const LAT = 43.0066, LNG = -88.3545;
const r1 = await api("/api/round", { name: "Sat", courseName: "The Legends of Brandybrook", courseWhere: "Wales WI", lat: LAT, lng: LNG,
  course: SCAN.holes, tees: SCAN.tees, teeName: "Handicap", players: [{ name: "Sam" }], formats: { gross: true } });
ok(r1.status === 200, `round created (${r1.status})`);
let s = await api("/api/courses/search?q=brandybrook");
const cid = (s.body.courses || []).find((c) => c.saved)?.id;
ok(cid && cid.startsWith("c_"), "scan banked in the catalog");
const g = await api(`/api/courses/${cid}`);
ok(Array.isArray(g.body.tees) && !g.body.tees.some((t) => /^(par|handicap)$/i.test(t.name)), `read: no Par/Handicap tee (${(g.body.tees || []).map((t) => t.name)})`);
ok(g.body.defaultTee && !/^(par|handicap)$/i.test(g.body.defaultTee), `read: default tee is real (${g.body.defaultTee})`);
ok((g.body.holes || []).every((h) => h.yards > 0), "read: no zero-yard holes");
ok(typeof s.body.courses[0].confidence === "number" && s.body.courses[0].confidence < 0.5, `search carries card confidence (${s.body.courses[0].confidence})`);

// 3. the alias spelling resolves to the same record (no duplicate listing).
await api("/api/round", { name: "Sun", courseName: "The Legend At Brandybrook", courseWhere: "Wales, WI", lat: LAT, lng: LNG,
  course: SCAN.tees[0].holes || SCAN.holes, tees: [SCAN.tees[0]], teeName: "Elders", players: [{ name: "Ann" }], formats: { gross: true } });
s = await api("/api/courses/search?q=brandybrook");
const saved = (s.body.courses || []).filter((c) => c.saved);
ok(saved.length === 1 && saved[0].id === cid, `one Brandybrook listing, same id (${saved.map((c) => c.id + ":" + c.name)})`);
// A genuinely different course at a different town is still its own record.
await api("/api/round", { name: "Mon", courseName: "Brandybrook Links", courseWhere: "Elsewhere, MN", lat: 45.1, lng: -93.2,
  course: SCAN.holes, tees: [SCAN.tees[0]], teeName: "Elders", players: [{ name: "Bo" }], formats: { gross: true } });
s = await api("/api/courses/search?q=brandybrook");
ok((s.body.courses || []).filter((c) => c.saved).length === 2, "a different course is not merged");

await mf.dispose();
console.log(`\nP11 course data: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
