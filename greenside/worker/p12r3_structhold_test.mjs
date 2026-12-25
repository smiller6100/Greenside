// P12 round 3 — structural hold policy. A structural finding is normally a report. Two are held on an UNVERIFIED map
// because the evidence is positive: a hole MEASURED at least 100 m outside the course boundary, and a hole routing
// shows reversed while no mapped green fixes its direction. General rules; no course is named in the code.
//   N. NO FALSE HOLD on real data: every real OpenStreetMap fixture in the corpus (28 courses, 16 countries) is served
//      through the real worker with no structural hold; the four Legend courses with OFFICIAL scorecards are served
//      through the catalog path with no hole held at all
//   R. reversal (DERIVED from real Bristlecone geometry by turning one hole round): held when the green is only the
//      end of the line or is another hole's green; reported but not held when its own mapped green fixes the direction; never on a verified map; the
//      scorecard cannot see it (lengths are unchanged), the structure does
//   O. outside the boundary (DERIVED: real holes against a boundary ring, and the parser's distance stamp): held from
//      100 m, not for a boundary drawn a little tight, not for a bare flag with no measured distance
//   E. end to end: the real Bristlecone OSM data with ONE hole way reversed and its green outline removed is served
//      by the real worker with that hole held, with and without the official scorecard
// Build: worker_bundle.mjs, assoc_bundle.mjs (src/lib/holeAssoc.ts), sharedmap_bundle.mjs (worker/sharedMap.ts)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { structuralEvidence, structuralHolds, structSummary, OUT_HOLD_M, geoMeters } from "../assoc_bundle.mjs";
import { stampAssoc } from "../sharedmap_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DIR = join(ROOT, "worker/fixtures/osm"); const J = (p) => JSON.parse(readFileSync(p, "utf8"));
console.log("P12R3 structural hold policy (real OSM fixtures; positive cases are derived from real geometry and say so)");
const FX = {};
for (const f of readdirSync(DIR).filter((x) => x.endsWith(".json")).sort()) { const osm = J(join(DIR, f)); const pts = osm.elements.filter((e) => e.tags && e.tags.golf === "hole" && e.geometry).flatMap((e) => e.geometry.map((p) => [p.lat, p.lon])); if (pts.length) FX[f.replace(".json", "")] = { osm, at: [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length] }; }
let serve = null;
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) return new Response(JSON.stringify({ elements: serve ? serve : [] }), { headers: { "content-type": "application/json" } });
    if (u.hostname === "api.openstreetmap.org") return new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } });
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787";
const HV = (p) => (p.startsWith("/api/holemap?") ? p + "&hv=1" : p); // hv=1: read as the current app does (it enforces holds itself); the older-client answer is asserted in p12r3_integrity_test (section I)
const get = async (p) => (await mf.dispatchFetch(base + HV(p))).json().catch(() => ({}));
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const clone = (x) => JSON.parse(JSON.stringify(x));

// ---------------------------------------------------------------- N. no false hold on real data
{ let n = 0, holes = 0; const held = [], flagged = [];
  for (const [k, f] of Object.entries(FX)) { serve = f.osm.elements; const m = await get(`/api/holemap?lat=${f.at[0]}&lng=${f.at[1]}&holes=18`);
    if (!m.available) continue; n++; holes += m.holes.length; const se = structuralEvidence(m);
    if (structuralHolds(se).length || (m.struct && m.struct.held)) held.push(k);
    if (se.reversed.length || se.outside.length) flagged.push(`${k}: reversed ${se.reversed.join(",") || "-"} outside ${se.outside.join(",") || "-"}`); }
  ok(n >= 28 && holes >= 400, `N: ${n} real courses (${holes} holes) were built by the real worker`);
  ok(held.length === 0, `N: no real course has a hole held for structure (${held.join(", ") || "none"}); reversal / outside suspicions reported on real data: ${flagged.join("; ") || "none"}`);
  // the four Legend courses with OFFICIAL scorecards, through the catalog path
  for (const key of ["bristlecone", "brandybrook", "bergamont", "merrill_hills"]) { const f = FX[`legend_${key}`]; const cj = J(join(ROOT, `worker/fixtures/corpus_p12/p12_legend_${key}_card.json`));
    const tees = cj.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: cj.rows[t.parRow][i], si: cj.rows[t.siRow][i], yards: y })) }));
    const c = await cat("upsert", { name: `The Legend at ${key}`, where: "WI", lat: f.at[0], lng: f.at[1], holes: tees[0].holes, tees, defaultTee: tees[0].name, source: "provider", coordSrc: "provider" });
    serve = f.osm.elements; const m = await get(`/api/holemap?lat=${f.at[0]}&lng=${f.at[1]}&holes=18&cid=${c.id}`);
    ok(m.available && m.holes.length === 18 && !m.holdHoles && !(m.struct && m.struct.held) && m.guidance !== "withheld" && m.validation && m.validation.status === "ok", `N: ${key} (official card): 18 holes, none held, validated (${m.validation?.status}; struct flags: ${(m.struct?.flags || []).join("; ") || "none"})`); }
}

// the real Bristlecone build used for the derived cases
serve = FX.legend_bristlecone.osm.elements; const BASE = await get(`/api/holemap?lat=${FX.legend_bristlecone.at[0]}&lng=${FX.legend_bristlecone.at[1]}&holes=18`);
const K = 7; const hole = (m, n) => m.holes.find((h) => h.ref === n);
const flip = (m, n, keepGreen) => { const h = hole(m, n); const tee = h.tee, g = h.greenC; h.line = h.line.slice().reverse(); h.tee = g; h.greenC = tee; if (!keepGreen) { h.green = null; h.q = { ...(h.q || {}), g: "end" }; } else h.q = { ...(h.q || {}), g: "area" }; return m; };
const strip = (m) => { for (const k of ["assoc", "guidance", "trusted", "holdHoles", "geoState", "conflict", "resolvedHoles", "validation", "struct"]) delete m[k]; return m; };

// ---------------------------------------------------------------- R. reversal
{ const se0 = structuralEvidence(BASE);
  ok(BASE.holes.length === 18 && se0.reversed.length === 0 && structuralHolds(se0).length === 0, "R: (setup) the real map has no reversal suspicion");
  const a = flip(strip(clone(BASE)), K, false); const seA = structuralEvidence(a); stampAssoc(a, null, false);
  ok(seA.reversed.join() === String(K) && JSON.stringify(structuralHolds(seA).map((x) => [x.num, x.why])) === JSON.stringify([[K, "reversed"]]), `R: hole ${K} turned round is found by routing (reversed: ${seA.reversed.join()})`);
  ok(JSON.stringify(a.holdHoles) === `[${K}]` && a.struct.held.length === 1 && a.struct.held[0].hole === K && a.struct.held[0].why === "reversed" && a.geoState === "unchecked", `R: on an unverified map with NO scorecard the reversed hole is held (holdHoles ${JSON.stringify(a.holdHoles)}); the other 17 are not`);
  const b = flip(strip(clone(BASE)), K, true); const seB = structuralEvidence(b); stampAssoc(b, null, false);
  ok(seB.reversed.join() === String(K) && structuralHolds(seB).length === 0 && !b.holdHoles && b.struct.reversed.join() === String(K) && !b.struct.held, "R: the same suspicion with a MAPPED green fixing the direction is reported, not held");
  const v = flip(strip(clone(BASE)), K, false); stampAssoc(v, null, true);
  ok(!v.holdHoles && v.trusted === true && v.struct.reversed.join() === String(K), "R: a verified map is never altered by structure (reported only)");
  // the scorecard cannot see a reversal: with the official card the reversed hole still "fits" by length; structure holds it
  const cj = J(join(ROOT, "worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json")); const t0 = cj.tees.find((t) => t.name === "Blue") || cj.tees[0];
  const card = t0.yards.map((y, i) => ({ num: i + 1, par: cj.rows[t0.parRow][i], yardsMin: y, yardsMax: y }));
  const c0 = strip(clone(BASE)); stampAssoc(c0, card, false, { authCard: true });
  const c1 = flip(strip(clone(BASE)), K, false); stampAssoc(c1, card, false, { authCard: true });
  ok(c0.assoc.status === "ok" && !c0.holdHoles && c1.assoc.status === "ok" && c1.assoc.fails === 0 && JSON.stringify(c1.holdHoles) === `[${K}]`, `R: against the official card the turned-round hole still fits by length (status ${c1.assoc.status}, 0 fails), so only the structural rule holds it`);
}

// ---------------------------------------------------------------- O. outside the boundary
{ const pts = BASE.holes.flatMap((h) => [h.tee, h.greenC]); const lat = pts.map((p) => p[0]), lng = pts.map((p) => p[1]); const pad = 0.0005;
  const ring = [[Math.min(...lat) - pad, Math.min(...lng) - pad], [Math.min(...lat) - pad, Math.max(...lng) + pad], [Math.max(...lat) + pad, Math.max(...lng) + pad], [Math.max(...lat) + pad, Math.min(...lng) - pad], [Math.min(...lat) - pad, Math.min(...lng) - pad]];
  const seIn = structuralEvidence(BASE, { rings: [ring] });
  ok(seIn.outside.length === 0 && seIn.contained === 18 && structuralHolds(seIn).length === 0, "O: (setup) inside a ring drawn round the real course every hole is contained");
  const shiftHole = (m, n, dLat) => { const h = hole(m, n); const mv = (p) => [p[0] + dLat, p[1]]; h.line = h.line.map(mv); h.tee = mv(h.tee); h.greenC = mv(h.greenC); return m; };
  const north = BASE.holes.slice().sort((x, y) => Math.max(y.tee[0], y.greenC[0]) - Math.max(x.tee[0], x.greenC[0]))[0].ref; const top = Math.max(...lat) + pad;
  const hN = hole(BASE, north), edge = top - Math.max(hN.tee[0], hN.greenC[0]); // degrees from the hole's northmost end to the ring
  const tight = structuralEvidence(shiftHole(clone(BASE), north, edge + 30 / 110540), { rings: [ring] }), far = structuralEvidence(shiftHole(clone(BASE), north, edge + 400 / 110540), { rings: [ring] });
  const tM = tight.holes.find((h) => h.num === north).outsideM, fM = far.holes.find((h) => h.num === north).outsideM;
  ok(tight.outside.join() === String(north) && tM >= 25 && tM <= 35 && structuralHolds(tight).length === 0, `O: a hole ${tM} m past a tightly drawn boundary is reported outside, NOT held`);
  ok(far.outside.join() === String(north) && fM >= 390 && fM <= 410 && JSON.stringify(structuralHolds(far).map((x) => [x.num, x.why])) === JSON.stringify([[north, "outside"]]), `O: the same hole ${fM} m outside is held (rule: at least ${OUT_HOLD_M} m, measured)`);
  // the parser's stamp on a served map (q.in / q.out), through the serving stamp
  // (review fix) a hole is held for being outside only when routing does NOT join it to the course: the stamped hole is
  // also moved 2 km away, so neither neighbour links to it. The same flag on a hole still in its place is the new
  // "continues the numbering and routing" case asserted below.
  const stamp = (out, moved = true) => { const m = strip(clone(BASE)); if (moved) shiftHole(m, 12, 0.02); hole(m, 12).q = { ...(hole(m, 12).q || {}), in: 0, ...(out == null ? {} : { out }) }; if (out == null) delete hole(m, 12).q.out; for (const h of m.holes) if (h.ref !== 12) h.q = { ...(h.q || {}), in: 1 }; stampAssoc(m, null, false); return m; };
  const bare = stamp(null), near = stamp(OUT_HOLD_M - 1), at = stamp(OUT_HOLD_M), ver = (() => { const m = strip(clone(BASE)); shiftHole(m, 12, 0.02); hole(m, 12).q = { ...(hole(m, 12).q || {}), in: 0, out: 600 }; stampAssoc(m, null, true); return m; })();
  const joinedOut = stamp(600, false);
  ok(joinedOut.struct.outside.join() === "12" && !joinedOut.holdHoles && !joinedOut.struct.held, "O: a hole stamped 600 m outside that still continues the numbering and routing of the contained holes is reported, NOT held (one rule with the parser's rescue)");
  // a boundary drawn round the first nine only: 10-18 lie outside it, joined on by routing -> none is held; a hole that routing does not join still is
  { const m = strip(clone(BASE)); for (const h of m.holes) h.q = { ...(h.q || {}), in: h.ref <= 9 ? 1 : 0, ...(h.ref <= 9 ? {} : { out: 150 + h.ref * 40 }) }; stampAssoc(m, null, false);
    const brk = strip(clone(BASE)); shiftHole(brk, 14, 0.03); for (const h of brk.holes) h.q = { ...(h.q || {}), in: h.ref <= 9 ? 1 : 0, ...(h.ref <= 9 ? {} : { out: h.ref === 14 ? 3300 : 150 + h.ref * 40 }) }; stampAssoc(brk, null, false);
    ok(m.struct.outside.length === 9 && !m.holdHoles && Array.isArray(brk.holdHoles) && brk.holdHoles.includes(14) && !brk.holdHoles.includes(10) && !brk.holdHoles.includes(13), `O: a boundary round holes 1-9 only: the nine holes outside it that follow on by routing are not held (${JSON.stringify(m.holdHoles || [])}); one moved 3 km away, which nothing joins, is (${JSON.stringify(brk.holdHoles)})`); }
  ok(bare.struct.outside.join() === "12" && !bare.holdHoles && !near.holdHoles && near.struct.outside.join() === "12", `O: a bare "outside" flag with no measured distance, and ${OUT_HOLD_M - 1} m, are reported and not held`);
  ok(JSON.stringify(at.holdHoles) === "[12]" && at.struct.held[0].why === "outside" && !ver.holdHoles && ver.struct.outside.join() === "12", `O: ${OUT_HOLD_M} m is held on an unverified map; a verified map is not altered`);
  ok(structSummary(structuralEvidence(BASE)).held === undefined && geoMeters([0, 0], [0, 0]) === 0, "O: the real map's summary carries no held list");
}

// ---------------------------------------------------------------- E. end to end through the real worker
{ const f = FX.legend_bristlecone; const els = clone(f.osm.elements);
  const ways = els.filter((e) => e.tags && e.tags.golf === "hole" && e.geometry); const w = ways.find((e) => String(e.tags.ref) === String(K));
  const h0 = hole(BASE, K); const end = (e) => [e.center ? e.center.lat : e.geometry.reduce((s, p) => s + p.lat, 0) / e.geometry.length, e.center ? e.center.lon : e.geometry.reduce((s, p) => s + p.lon, 0) / e.geometry.length];
  // remove what fixes this hole's direction (green outline / pin near its green, tee boxes near its tee), then reverse the way
  const drop = new Set(els.filter((e) => e.tags && (((e.tags.golf === "green" || e.tags.golf === "pin") && e.geometry && geoMeters(end(e), h0.greenC) < 60) || (e.tags.golf === "tee" && (e.geometry || e.lat != null) && geoMeters(e.geometry ? end(e) : [e.lat, e.lon], h0.tee) < 80))).map((e) => `${e.type}/${e.id}`));
  w.geometry = w.geometry.slice().reverse(); if (Array.isArray(w.nodes)) w.nodes = w.nodes.slice().reverse();
  const mod = els.filter((e) => !drop.has(`${e.type}/${e.id}`));
  ok(w && drop.size >= 1, `E: (setup) hole ${K}'s way is reversed in the real data and ${drop.size} feature(s) fixing its direction removed`);
  const at = [f.at[0] + 0.00021, f.at[1]]; serve = mod; const m = await get(`/api/holemap?lat=${at[0]}&lng=${at[1]}&holes=18`); const hk = hole(m, K);
  const sharer = (m.holes.find((h) => h.ref !== K && geoMeters(h.greenC, hk.greenC) < 15) || {}).ref ?? null;
  ok(m.available && m.holes.length === 18 && hk && geoMeters(hk.tee, h0.greenC) < 40 && hk.q.g === "area" && sharer != null, `E: the worker builds it with hole ${K} running the wrong way (its "tee" is ${Math.round(geoMeters(hk.tee, h0.greenC))} m from the real green) and gives it hole ${sharer}'s green, which sits beside its real tee`);
  ok(JSON.stringify(m.holdHoles) === `[${K}]` && m.struct.held && m.struct.held[0].hole === K && m.struct.held[0].why === "reversed", `E: served with no scorecard, hole ${K} is held (${JSON.stringify(m.holdHoles)})`);
  const cj = J(join(ROOT, "worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json")); const tees = cj.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: cj.rows[t.parRow][i], si: cj.rows[t.siRow][i], yards: y })) }));
  const c = await cat("upsert", { name: "Reversed Seven Golf Club", where: "WI", lat: at[0] + 0.0002, lng: at[1], holes: tees[0].holes, tees, defaultTee: tees[0].name, source: "provider", coordSrc: "provider" });
  const mc = await get(`/api/holemap?lat=${at[0] + 0.0002}&lng=${at[1]}&holes=18&cid=${c.id}`); const again = await get(`/api/holemap?lat=${at[0] + 0.0002}&lng=${at[1]}&holes=18&cid=${c.id}`);
  ok(mc.available && (mc.holdHoles || []).includes(K) && mc.validation && (again.holdHoles || []).includes(K), `E: with the official scorecard (validation ${mc.validation?.status}) hole ${K} is still held, on the first build and on the next read (${JSON.stringify(again.holdHoles)})`);
}
console.log(`P12R3 structural hold: ${PASS} passed, ${FAIL} failed`);
await mf.dispose();
process.exit(FAIL ? 1 : 0);
