// P12F — the NON-DESTRUCTIVE AUDIT of stored maps, and what the Mapping Center now captures by itself.
// Real worker (Miniflare) + real OpenStreetMap geometry (worker/fixtures/osm) + the official Legend at Bristlecone and
// Bergamont scorecards (worker/fixtures/corpus_p12). Named courses are regression fixtures only.
//   A. the audit re-judges every stored map against the current rules and the authoritative scorecard and files tasks
//      (maps stored with defects nobody has met yet: no task exists before the audit, the right task exists after)
//   B. it is READ-ONLY: every column of every stored map row, the revision and draft tables and the course records are
//      byte-identical before and after — a verified map included; the page's own self-check says so too
//   C. bounded and paged: the page size is capped, the cursor walks every map exactly once, then the course records
//   D. no duplicates: a second full audit creates nothing; a dry run files nothing
//   E. auto-resolve only on positive validation: a task closes when a later audit finds the map corrected, and an
//      audit of a map it cannot judge closes nothing
//   F. earlier (name / coordinate keyed) maps, archived courses: reported, nothing filed, nothing adopted
//   G. conflicting scorecards and duplicate identities become tasks (one per pair), and close when reconciled
//   H. missing courses: demand for uncatalogued typed courses, deduplicated and bounded, never a task per golfer; it
//      leaves when the course is authoritatively catalogued
//   I. a persistent provider failure (the whole automatic retry budget spent) becomes a working-queue task and closes
//      when the provider answers
//   J. authorization
//   K. P15: a par OpenStreetMap contradicts, and a saved position in another state than the address
//   L. P15: the two reference courses as they are stored in production: their questions stay open until a person
//      corrects the record, and the prepared corrections (docs/review/p15, NOT applied) are valid and close them
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(); const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
console.log("P12F stored-map audit (read-only) + Mapping Center capture");

const cardJ = J("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json"), berJ = J("worker/fixtures/corpus_p12/p12_legend_bergamont_card.json");
const teesOf = (c) => c.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: c.rows[t.parRow][i], si: c.rows[t.siRow][i], yards: y })) }));
const TEES = teesOf(cardJ), HOLES = TEES.find((t) => t.name === "Blue").holes, BER_TEES = teesOf(berJ), BER_HOLES = BER_TEES.find((t) => t.name === "Blue").holes;
const OSM = J("worker/fixtures/osm/legend_bristlecone.json");
const AT = { lat: 43.1141, lng: -88.3225 };
const OSM_MERRILL = J("worker/fixtures/osm/legend_merrill_hills.json"), MERRILL = { lat: 42.983442, lng: -88.2921125 };
let down = false;
const near = (la, ln, c) => Math.abs(la - c.lat) < 0.06 && Math.abs(ln - c.lng) < 0.08;
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", MC_RETRY_BASE_S: "1", MC_MAX_RETRY: "2", MC_MAX_MISSING: "4" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { if (down) return new Response("down", { status: 504 });
      const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const la = m ? Number(m[1]) : NaN, ln = m ? Number(m[2]) : NaN;
      return new Response(JSON.stringify({ elements: near(la, ln, AT) ? OSM.elements : near(la, ln, MERRILL) ? OSM_MERRILL.elements : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return down ? new Response("down", { status: 503 }) : new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } });
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 20;
const call = async (p, { body, admin = true, key = "K", method } = {}) => { const r = await mf.dispatchFetch(base + p, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++ % 250}`, ...(admin ? { "x-admin-key": key } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 40)); } };
const up = (name, extra = {}) => cat("upsert", { name, where: "Hartland, WI", holes: HOLES, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT, ...extra });
const golfer = async (c, at = AT) => (await mf.dispatchFetch(`${base}/api/holemap?lat=${at.lat}&lng=${at.lng}&holes=18&cid=${c.id}`)).json();
const list = async (status = "active", id = "") => (await call(`/api/admin/courses/mapcenter?status=${status}${id ? `&id=${id}` : ""}&limit=400`)).j;
const flat = (l) => (l.courses || []).flatMap((c) => c.layouts.flatMap((x) => x.holes.flatMap((h) => h.tasks)));
const tasksOf = async (c, status = "active") => flat(await list(status, c.id));
const sig = (ts) => ts.map((t) => `${t.code}#${t.hole || 0}`).sort().join(" ");
const audit = async (body = {}) => (await call("/api/admin/courses/mapcenter/audit", { body })).j;
const fullAudit = async (opt = {}) => { const pages = []; let cursor = ""; for (let i = 0; i < 60; i++) { const p = await audit({ cursor, ...opt }); pages.push(p); if (!p.ok || p.done) break; cursor = p.next; } return pages; };
const raw = async () => { const out = []; let after = ""; for (;;) { const d = await cat("mc", { op: "rawmaps", after, limit: 3 }); out.push(...d.rows); if (d.rows.length < 3) return { rows: out, revs: d.revs, drafts: d.drafts, courses: d.courses }; after = d.rows[d.rows.length - 1].coordkey; } };
const bytes = (r) => JSON.stringify(r);

// ---- setup: one real, complete map built through the golfer path, then stored maps with defects nobody has met
const HEALTHY = await up("Healthy Pines Golf Club"); const REAL = await golfer(HEALTHY);
ok(REAL.available && REAL.holes.length === 18 && REAL.geoState === "plausible", `setup: the real geometry fits its official card (${REAL.geoState})`);
await until(async () => (await raw()).rows.some((r) => r.coordkey === `cid:${HEALTHY.id}`));
const seed = (c, holes, extra = {}) => cat("savemap", { coordkey: `cid:${c.id}`, name: "admin", provenance: "admin", force: true, map: { available: true, holes, osmName: REAL.osmName }, ...extra });
const copy = () => JSON.parse(JSON.stringify(REAL.holes));
const short3 = () => { const hs = copy(); const h = hs.find((x) => x.ref === 3); const a = h.line[h.line.length - 1], b = h.line[0]; const t = [a[0] + (b[0] - a[0]) * 0.3, a[1] + (b[1] - a[1]) * 0.3]; h.line = [t, a]; h.tee = t; h.tees = []; return hs; };
const MISS = await up("Missing Seventh Golf Club"); await seed(MISS, copy().filter((h) => h.ref !== 7));
const VER = await up("Verified Conflict Golf Club"); await seed(VER, short3(), { verified: true });
const WRONG = await cat("upsert", { name: "Wrong Ground Golf Club", where: "Verona, WI", holes: BER_HOLES, tees: BER_TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: 43.2, lng: -88.5 }); await seed(WRONG, copy());
const ARCH = await up("Archived Links Golf Club"); await seed(ARCH, short3()); await call("/api/admin/courses/archive", { body: { id: ARCH.id, reason: "closed for good" } });
const EARLIER_KEY = "43.3000,-88.7000|earlierpinesgolfclub";
await cat("savemap", { coordkey: EARLIER_KEY, name: "Earlier Pines Golf Club", provenance: "osm", force: true, map: { available: true, holes: copy(), osmName: "Earlier Pines" } });
const before = await raw();
ok(before.rows.length === 6 && before.rows.some((r) => r.coordkey === EARLIER_KEY) && Number(before.rows.find((r) => r.coordkey === `cid:${VER.id}`).verified) === 1, `setup: 6 stored maps (one verified, one earlier name-keyed) (${before.rows.map((r) => r.coordkey).length})`);
ok(flat(await list()).length === 0, "setup: nobody has met these maps: the Mapping Center holds no task yet");

// ------------------------------------------------------------------------------------------------ A-C
console.log("A-C. the audit: detection, read-only, bounded and paged");
const dry = await fullAudit({ dry: true, limit: 2 });
ok(dry.every((p) => p.ok && p.dry === true) && flat(await list()).length === 0, "D: a dry run judges every map and files nothing");
const pages = await fullAudit({ limit: 2 });
const mapPages = pages.filter((p) => p.phase === "maps"), recPages = pages.filter((p) => p.phase === "courses");
ok(pages.every((p) => p.ok) && pages[pages.length - 1].done === true && pages[pages.length - 1].next === null, "C: the audit pages to an end (done, no cursor)");
ok(mapPages.length === 4 && mapPages.every((p) => p.checked <= 2) && mapPages.slice(0, 3).every((p) => p.checked === 2), `C: each call judges at most the page size (2): ${mapPages.map((p) => p.checked).join(",")}`);
const seen = mapPages.flatMap((p) => p.results.map((r) => r.key));
ok(seen.length === 6 && new Set(seen).size === 6 && [...seen].sort().join() === before.rows.map((r) => r.coordkey).sort().join(), "C: every stored map was judged exactly once");
ok((await audit({ limit: 9999 })).checked <= 25 && (await audit({ cursor: "c:", limit: 9999 })).checked <= 40, "C: the page size cannot be raised past the cap (25 maps / 40 course records)");
ok(mapPages.every((p) => p.unchanged === true), "B: every page's own self-check reports the stored rows unchanged");
const R = Object.fromEntries(mapPages.flatMap((p) => p.results).map((r) => [r.key, r]));
ok(R[`cid:${HEALTHY.id}`].status === "ok" && R[`cid:${HEALTHY.id}`].issues === 0, "A: the healthy stored map is judged ok with nothing to file");
ok(R[`cid:${MISS.id}`].codes.includes("hole-missing") && sig(await tasksOf(MISS)) === "hole-missing#7", `A: a stored map with no hole 7 -> one task for hole 7 (${sig(await tasksOf(MISS))})`);
ok(R[`cid:${VER.id}`].verified === true && R[`cid:${VER.id}`].hold.join() === "3" && sig(await tasksOf(VER)) === "verified-conflict#3", `A: a VERIFIED stored map the card contradicts on hole 3 -> one verified-conflict task (${sig(await tasksOf(VER))})`);
ok(R[`cid:${WRONG.id}`].status === "mismatch" && (await tasksOf(WRONG)).some((t) => t.code === "course-mismatch" && t.severity === "block"), "A: a stored map that is another course's holes -> a blocking course-mismatch task");
ok(R[`cid:${ARCH.id}`].kind === "inactive" && (await list("active", ARCH.id)).total === 0, "F: an archived course's stored map is reported and files nothing");
ok(R[EARLIER_KEY].kind === "earlier" && R[EARLIER_KEY].holes === 18 && !R[EARLIER_KEY].cid, "F: an earlier name-keyed map is reported as earlier / unassigned (no identity is invented for it)");
const after = await raw();
ok(after.rows.length === before.rows.length && after.rows.every((r, i) => bytes(r) === bytes(before.rows[i])), "B: every column of every stored map row is byte-identical after the audit");
{ const v0 = before.rows.find((r) => r.coordkey === `cid:${VER.id}`), v1 = after.rows.find((r) => r.coordkey === `cid:${VER.id}`);
  ok(v1.map === v0.map && Number(v1.verified) === 1 && v1.version === v0.version && v1.updated === v0.updated && v1.validation === v0.validation && v1.resolved === v0.resolved, "B: the verified map keeps its geometry, verified flag, version, timestamp, validation stamp and resolutions"); }
ok(after.revs === before.revs && after.drafts === before.drafts && bytes(after.courses) === bytes(before.courses), "B: no revision, draft or course record was written");
ok(after.rows.every((r) => r.coordkey !== `cid:${ARCH.id}/x`) && !after.rows.some((r) => r.legacy_of === EARLIER_KEY), "F: the earlier map was not adopted by any course");
{ const act = (await call("/api/admin/courses/activity")).j; ok(JSON.stringify(act).includes("stored-audit"), "the audit run is written to the audit trail"); }
ok((await list()).audit && (await list()).audit.done === true, "the Mapping Center answer carries the last audit run (done)");

// ------------------------------------------------------------------------------------------------ D
console.log("D. no duplicates");
const n1 = flat(await list()).length; const again = await fullAudit({ limit: 25 });
ok(again.reduce((s, p) => s + p.filed.created, 0) === 0 && flat(await list()).length === n1, `a second full audit creates no task (${n1} before and after)`);
ok(bytes((await raw()).rows) === bytes(before.rows), "B: still byte-identical after the second audit");

// ------------------------------------------------------------------------------------------------ E
console.log("E. auto-resolve only on positive validation");
await seed(MISS, copy()); // corrected outside the workspace (no re-check ran: the seed is not an administrator's write)
ok(sig(await tasksOf(MISS)) === "hole-missing#7", "the task is still open before anything re-judges the corrected map");
await fullAudit({ limit: 25 });
{ const t = (await tasksOf(MISS, "resolved")).find((x) => x.code === "hole-missing"); ok(sig(await tasksOf(MISS)) === "" && t && t.resolvedBy === "system" && /now mapped/.test(t.resolution), "the audit found hole 7 mapped: the task closes itself with the reason"); }
// a map the audit cannot judge (its scorecard is gone from authority): geometry-vs-card tasks stay open
{ const t0 = sig(await tasksOf(WRONG)); await cat("savemap", { coordkey: `cid:${WRONG.id}`, name: "admin", provenance: "admin", force: true, map: { available: false, holes: [] } }); await fullAudit({ limit: 25 });
  ok(sig(await tasksOf(WRONG)) === t0 && t0.includes("course-mismatch"), `no map to judge: the course-mismatch task is NOT closed (${sig(await tasksOf(WRONG))})`); }

// ------------------------------------------------------------------------------------------------ G
console.log("G. conflicting scorecards / duplicate identities");
// two provider listings of one course under two spellings (one location only geocoded from its name): the
// reconciliation tool calls the pair ambiguous; a third record 40 km away with the same name is provably distinct
const recAudit = () => CAT.fetch("https://do/mc", { method: "POST", body: JSON.stringify({ op: "audit", cursor: "c:", limit: 40 }) }).then((r) => r.json());
const TW = { lat: 44.9, lng: -89.9 };
const TWIN_A = await cat("upsert", { name: "The Legends of Twin Oaks", where: "Twinville, WI", holes: HOLES, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...TW, ext: { gca: "to-1" } });
const TWIN_B = await cat("upsert", { name: "Legend at Twin Oaks", where: "Twinville, WI", holes: HOLES, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "geocode", lat: TW.lat + 0.0003, lng: TW.lng + 0.0004, ext: { golfcore: "legend-twin-oaks" } });
const TWIN_FAR = await cat("upsert", { name: "Legend at Twin Oaks", where: "Farville, WI", holes: HOLES, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: TW.lat + 0.4, lng: TW.lng, ext: { golfcore: "legend-twin-oaks-far" } });
{ const d = (await call("/api/admin/courses/duplicates")).j; const pr = (d.pairs || []).find((x) => [x.a.id, x.b.id].sort().join() === [TWIN_A.id, TWIN_B.id].sort().join());
  ok(TWIN_A.id && TWIN_B.id && TWIN_FAR.id && new Set([TWIN_A.id, TWIN_B.id, TWIN_FAR.id]).size === 3 && pr && pr.verdict !== "distinct", `fixture check: three separate records; the reconciliation tool cannot call the near pair distinct (${pr?.verdict})`);
  await recAudit();
  const all = flat(await list()).filter((t) => t.code === "identity-duplicate"); const [lo, hi] = [TWIN_A.id, TWIN_B.id].sort();
  ok(all.filter((t) => t.cid === lo).length === 1 && all.filter((t) => t.cid === hi).length === 0, `ONE identity-duplicate task for the pair, on the lower id (${all.map((t) => t.cid).join()})`);
  ok(!all.some((t) => t.cid === TWIN_FAR.id) && !/Farville/.test(JSON.stringify(all)), "a same-named course 40 km away is a different course: no task");
  await recAudit(); ok(flat(await list()).filter((t) => t.code === "identity-duplicate").length === all.length, "a second audit files no second task");
  await call("/api/admin/courses/archive", { body: { id: hi, reason: "duplicate record" } }); await recAudit();
  ok(!flat(await list()).some((t) => t.code === "identity-duplicate" && t.cid === lo) && (await tasksOf({ id: lo }, "resolved")).some((t) => t.code === "identity-duplicate" && t.resolvedBy === "system"), "once the duplicate record leaves golfer search the task closes itself"); }
// a scorecard that disagrees with the authoritative one is offered by a golfer's round: conflicting scorecards
{ const C = await up("Conflicted Card Golf Club");
  await cat("upsert", { name: "Conflicted Card Golf Club", where: "Hartland, WI", courseId: C.id, holes: HOLES.map((h) => (h.num === 4 ? { ...h, par: h.par === 3 ? 4 : 3 } : h)), source: "scan-user", ...AT });
  const rawC = (await raw()).courses.find((x) => x.id === C.id); const flagged = !!(rawC && ((rawC.candidates && rawC.candidates !== "[]") || (rawC.scan_issues && rawC.scan_issues !== "[]")));
  ok(flagged, "fixture check: the catalog recorded the disagreeing contribution (candidates / scan flags)");
  await recAudit();
  const t = (await tasksOf(C)).filter((x) => x.code === "card-conflict");
  ok(t.length === 1 && t[0].severity === "review" && /par and stroke index are never changed automatically/.test(t[0].detail), `a contributed scorecard that disagrees with the card on record -> one card-conflict task (${sig(await tasksOf(C))})`);
  const c2 = (await raw()).courses.find((x) => x.id === C.id); ok(c2.holes === rawC.holes && c2.version === rawC.version, "the authoritative card itself is untouched by the conflict task"); }
// a round that sends only the tee it played (no tees table, the same par / stroke index / yardages) is kept by the
// catalog as a contribution, but it contradicts nothing: no task
{ const C = await up("Same Card Golf Club");
  await cat("upsert", { name: "Same Card Golf Club", where: "Hartland, WI", courseId: C.id, holes: HOLES, defaultTee: "Blue", source: "scan-user", ...AT });
  const rawC = (await raw()).courses.find((x) => x.id === C.id);
  ok(!!rawC.candidates && rawC.candidates !== "[]", "fixture check: the catalog kept the round's card as a contribution");
  await recAudit(); ok((await tasksOf(C)).filter((x) => x.code === "card-conflict").length === 0, `a contribution whose rows equal the card on record is not a conflict (${sig(await tasksOf(C))})`); }

// ------------------------------------------------------------------------------------------------ H
console.log("H. missing courses (uncatalogued demand)");
const HOLES9 = Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 350 }));
const round = (courseName, extra = {}) => call("/api/round", { admin: false, body: { name: "r", courseName, courseWhere: "Nowhere, WI", course: HOLES9, players: [{ id: "p1", name: "A", hcp: 0 }], lat: 44.5, lng: -89.5, ...extra } });
const missing = async () => (await list()).missing || [];
await round("Typed Meadows Golf Course"); await until(async () => (await missing()).some((m) => m.name === "Typed Meadows Golf Course"));
await round("typed  meadows GOLF course"); await round("Typed Meadows Golf Course");
{ const m = await until(async () => { const x = (await missing()).filter((r) => /typed\s+meadows/i.test(r.name)); return x.length && x[0].n === 3 ? x : null; });
  ok(m && m.length === 1 && m[0].n === 3 && m[0].days === 1 && m[0].firstAt <= m[0].lastAt, `three rounds at one typed course (spelled three ways) are ONE row with a count of 3 (${m ? m.map((x) => `${x.name}:${x.n}`).join() : "none"})`);
  ok(m && !("by" in m[0]) && !("account" in m[0]) && !JSON.stringify(m[0]).includes("p1"), "no golfer identity is kept with the demand");
  ok(!flat(await list()).some((t) => /Typed Meadows/i.test(JSON.stringify(t))) && (await list()).counts.missingCourses >= 1, "it is demand, not a task per golfer; the dashboard counts missing courses");
  ok(m && m[0].cid === null && !((await cat("listfull")).courses || []).some((c) => /typed\s+meadows/i.test(c.name)) && (await cat("listfull")).courses.length > 0, "the rounds put no record in the shared catalog: the row is the task, and an administrator starts the course from it"); }
await call("/api/round", { admin: false, body: { name: "r", courseName: "Healthy Pines Golf Club", courseWhere: "Hartland, WI", courseId: HEALTHY.id, course: HOLES, players: [{ id: "p1", name: "A", hcp: 0 }], ...AT } });
await new Promise((r) => setTimeout(r, 300));
ok(!(await missing()).some((m) => /Healthy Pines/.test(m.name)), "a round at an authoritatively catalogued course is not a missing course");
for (const n of ["Alpha Typed GC", "Bravo Typed GC", "Charlie Typed GC", "Delta Typed GC", "Echo Typed GC"]) await round(n, { lat: 45 + Math.random(), lng: -90 });
{ const l = await until(async () => { const x = await list(); return x.caps.hit && x.caps.hit.kind === "missing" ? x : null; });
  ok(l && l.counts.missingCourses === 4 && l.missing.length === 4, `bounded: the table holds at most MC_MAX_MISSING rows (4) and the cap is reported (${l ? l.counts.missingCourses : "?"})`); }
// positively catalogued: the course is imported -> the row leaves by itself; a namesake somewhere else does not answer it
{ const m0 = (await missing()).find((r) => /typed\s+meadows/i.test(r.name));
  await cat("upsert", { name: "Typed Meadows Golf Course", where: "Elsewhere, TX", holes: HOLES9, source: "provider", coordSrc: "provider", lat: 31.5, lng: -97.5 }); ok(m0.cid === null && (await missing()).some((r) => /typed\s+meadows/i.test(r.name)), "a course of the same name in another state does not answer it");
  const near = await cat("upsert", { name: "Typed Meadows Golf Course", where: "Nowhere, WI", holes: HOLES9, source: "provider", coordSrc: "provider", lat: 44.5, lng: -89.5 });
  const auth = (await raw()).courses.find((c) => c.id === near.id)?.provenance;
  ok(auth === "provider", "fixture check: the import made an authoritative record");
  ok(!(await missing()).some((r) => /typed\s+meadows/i.test(r.name)) && (await list()).counts.missingCourses === 3, "once the course has an authoritative record its demand row leaves by itself"); }

{ const old = await cat("upsert", { name: "Old Golfer Card GC", where: "Nowhere, WI", holes: HOLES9, source: "scan-user", lat: 44.9, lng: -89.9 }), n0 = (await missing()).length; // a record golfers made before course authority
  await round("Old Golfer Card GC", { courseId: old.id, lat: 44.9, lng: -89.9, tees: [{ name: "White", holes: HOLES9.map((h) => ({ ...h, par: 3 })) }], teeName: "White" }); await until(async () => ((await raw()).courses.find((c) => c.id === old.id)?.candidates || "[]") !== "[]");
  await recAudit(); const typed = [old.id]; ok(((await raw()).courses.find((c) => c.id === old.id)?.candidates || "[]") !== "[]" && n0 === 3, "fixture check: a round's different card waits beside that record");
  ok(typed.length >= 1 && !flat(await list()).some((t) => t.code === "card-conflict" && typed.includes(t.cid)), "a golfer-entered record is never a card-conflict task: it has no official card to contradict"); }

// ------------------------------------------------------------------------------------------------ I
console.log("I. persistent provider failure");
{ const P = await up("Unreachable Hills Golf Club", { lat: 46.1, lng: -91.1 }); down = true;
  const at = { lat: 46.1, lng: -91.1 }; await golfer(P, at);
  const o = await until(async () => flat(await list("outage", P.id)).find((t) => t.code === "provider-outage"));
  ok(o && !(await tasksOf(P)).some((t) => t.code === "provider-failing"), "an outage is first an outage task only (not in the working queue)");
  // the bounded automatic re-asks (budget 2), each still unreachable
  for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r, 1100 * (i < 2 ? 2 ** i : 0.2))); await call("/api/admin/courses/mapcenter"); await new Promise((r) => setTimeout(r, 250)); if ((await tasksOf(P)).some((t) => t.code === "provider-failing")) break; }
  const f = await until(async () => (await tasksOf(P)).find((t) => t.code === "provider-failing"), 6000);
  const o2 = flat(await list("outage", P.id)).find((t) => t.code === "provider-outage");
  ok(f && f.severity === "review" && o2 && o2.retryN === 2, `after the whole retry budget (2) the failure is a working-queue task (retries ${o2 ? o2.retryN : "?"})`);
  ok((await tasksOf(P)).filter((t) => t.code === "provider-failing").length === 1, "one task, not one per retry");
  down = false; await golfer(P, at);
  const closed = await until(async () => (await tasksOf(P, "resolved")).find((t) => t.code === "provider-failing"));
  ok(closed && closed.resolvedBy === "system" && !(await tasksOf(P)).some((t) => t.code === "provider-failing"), "the provider answers: the persistent-failure task closes itself"); }

// ------------------------------------------------------------------------------------------------ K
console.log("K. P15: a par the map source itself contradicts, and a position in another state");
{ // a 509-yard par 5 printed as a par 4 in every tee: its yardage allows both, OpenStreetMap's own tag says 5
  const n = 7, as4 = (hs) => hs.map((h) => (h.num === n ? { ...h, par: 4 } : h)), Y = HOLES.find((h) => h.num === n);
  const C = await up("Quiet Mistake Golf Club", { holes: as4(HOLES), tees: TEES.map((t) => ({ ...t, holes: as4(t.holes) })) }); await seed(C, copy()); const c0 = (await raw()).courses.find((x) => x.id === C.id);
  await fullAudit({ limit: 25 }); const t = (await tasksOf(C)).filter((x) => x.code === "card-par-doubt");
  ok(Y.par === 5 && t.length === 1 && t[0].hole === n && /scorecard says par 4, OpenStreetMap says par 5/.test(t[0].detail) && t[0].severity === "review", `a par the map source contradicts becomes ONE question on that hole (${sig(await tasksOf(C))}; ${t[0]?.detail})`);
  const c1 = (await raw()).courses.find((x) => x.id === C.id); ok(c1.holes === c0.holes && c1.version === c0.version, "the scorecard itself is untouched");
  ok(!(await tasksOf(HEALTHY)).some((x) => x.code === "card-par-doubt"), "the same map with the right card asks nothing");
  await cat("upsert", { name: "Quiet Mistake Golf Club", where: "Hartland, WI", courseId: C.id, holes: HOLES, tees: TEES, defaultTee: "Blue", source: "admin", force: true, ...AT }); const fixed = JSON.parse((await raw()).courses.find((x) => x.id === C.id).holes).find((h) => h.num === n).par;
  await fullAudit({ limit: 25 }); ok(fixed === 5 && !(await tasksOf(C)).some((x) => x.code === "card-par-doubt"), `once a person corrects the card the question closes itself (par now ${fixed}; ${sig(await tasksOf(C))})`); }
{ const S = await up("Namesake Golf Club", { where: "Sussex WI", lat: 41.543, lng: -84.164 }), R = await up("Rightplace Golf Club", { where: "Sussex WI", lat: 43.1317, lng: -88.2792 }); await recAudit();
  const t = (await tasksOf(S)).filter((x) => x.code === "location-state");
  ok(t.length === 1 && t[0].severity === "block" && /address says WI/.test(t[0].detail), `a Wisconsin course saved in Ohio is put in front of an administrator (${sig(await tasksOf(S))})`);
  ok(!(await tasksOf(R)).some((x) => x.code === "location-state"), "a course in its own state is not");
  await recAudit(); ok((await tasksOf(S)).filter((x) => x.code === "location-state").length === 1, "asked once, not once per audit");
  const c = (await raw()).courses.find((x) => x.id === S.id); ok(Math.abs(Number(c.lat) - 41.543) < 1e-6, "the position is never moved automatically");
  await call("/api/admin/courses/location", { body: { id: S.id, lat: 43.1317, lng: -88.2792, expect: { lat: 41.543, lng: -84.164 }, reason: "right place" } }); await recAudit();
  const c2 = (await raw()).courses.find((x) => x.id === S.id); ok(Math.abs(Number(c2.lat) - 43.1317) < 1e-3 && !(await tasksOf(S)).some((x) => x.code === "location-state"), `an administrator's corrected location closes it (${c2.lat})`); }

// ------------------------------------------------------------------------------------------------ L
console.log("L. P15: the reference courses, as stored in production, until they are corrected");
{ const stored = (id) => { const { id: _i, version: _v, verified: _f, provenance: _p, ...c } = J(`worker/fixtures/par9/catalog/${id}.json`); return cat("upsert", { ...c, source: "provider", coordSrc: "provider" }); };
  const both = async () => { await fullAudit({ limit: 25 }); await recAudit(); }, open = async (c) => sig((await tasksOf(c)).filter((t) => ["card-par-doubt", "card-conflict", "location-state"].includes(t.code))), said = async (c) => (await tasksOf(c)).filter((t) => t.code === "card-conflict").map((t) => t.detail).join("; "), ver = async (c) => (await raw()).courses.find((x) => x.id === c.id).version;
  const M = await stored("c_d33c5b93"); await golfer(M, MERRILL); const I = await stored("c_d9ffb1d8"); await both(); const m0 = await open(M), i0 = await open(I);
  ok(m0.includes("card-par-doubt#17"), `Merrill Hills 17 is a question for a person (${m0})`); ok(i0.includes("location-state#0") && /Hole 6 \(The Meath\): par 3 at 547/.test(await said(I)), `Ironwood: its position, and its scorecard (The Meath, whose own yardages rule its pars out), are questions (${i0}; ${await said(I)})`);
  await both(); await both(); ok((await open(M)) === m0 && (await open(I)) === i0, "two more audits later the same questions are still open, once each: nothing closes them but a correction");
  const pre = J("docs/review/p15/merrillhills_correction.json").body, v0 = await ver(M), send = (b) => call("/api/admin/courses/correct", { body: { ...pre, id: M.id, baseVersion: v0, ...b } });
  const p = (await send({})).j; ok(p.ok && p.preview && (await ver(M)) === v0 && (await open(M)) === m0, `the prepared Merrill Hills card passes every check, and a preview changes nothing (${JSON.stringify(p).slice(0, 160)})`);
  const w = (await send({ preview: false })).j; await both(); ok(w.ok && !(await open(M)).includes("#17"), `applied to a copy, it closes the question on 17 (${w.error || "ok"}; left: ${await open(M)})`);
  const loc = J("docs/review/p15/ironwood_location.json").body, l = (await call("/api/admin/courses/location", { body: { ...loc, id: I.id, preview: false } })).j; await both(); const i1 = await open(I); ok(l.ok && !i1.includes("location-state") && i1.includes("card-conflict#0"), `the prepared Ironwood position closes only the position question (${l.error || "ok"}; left: ${i1})`);
  // (test copy only: the owner's photograph of the card reads 4 5 3 5 on Meath 5 to 8; the real record waits for the owner)
  const { id: _a, version: _b, verified: _c, provenance: _d, ...R } = J("worker/fixtures/par9/catalog/c_d9ffb1d8.json"), row = { 5: 4, 6: 5, 7: 3, 8: 5 }, fx = (hs) => hs.map((h) => (h.nine === "The Meath" && row[h.num] ? { ...h, par: row[h.num] } : h));
  await cat("upsert", { ...R, courseId: I.id, holes: fx(R.holes), tees: R.tees.map((t) => ({ ...t, holes: fx(t.holes) })), source: "admin", force: true, lat: loc.lat, lng: loc.lng }); await both(); ok((await open(I)) === "", `a corrected row closes the last one (${await open(I)} ${await said(I)})`); }

// ------------------------------------------------------------------------------------------------ J
console.log("J. authorization");
ok((await call("/api/admin/courses/mapcenter/audit", { body: {}, admin: false })).status === 401 && (await call("/api/admin/courses/mapcenter/audit", { body: {}, key: "wrong" })).status === 401, "the audit route needs an administrator");
ok((await call("/api/mc", { body: { op: "rawmaps" }, admin: false })).status === 404, "the raw-row read is not reachable from outside");

await mf.dispose();
console.log(`\nP12F stored-map audit: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
