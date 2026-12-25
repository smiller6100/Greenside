// P12F — tee-specific distances along the centreline, and validation of the tee the golfer selected.
// Real OpenStreetMap geometry (worker/fixtures/osm) parsed by the REAL worker (so every hole carries its mapped tee
// boxes), against the four OFFICIAL multi-tee scorecards of the corpus (worker/fixtures/corpus_p12). The named courses
// are regression fixtures; nothing in the engine names a course.
//   A. teePlayYards: the distance a hole PLAYS from a tee position follows the mapped centreline round a dogleg
//   B. the defect: under the earlier rule the shortest forward (family) tees of two courses failed their OWN course
//      (reproduced here with the earlier rule); now no tee of a course's own card is rejected (27 of 27)
//   C. wrong-course rejection is not weakened: every one-tee card of another course is still a mismatch (81 of 81),
//      with mapped tee boxes and with centrelines only; a far-forward card is judged on par, one impossible hole rejects
//      it, and it is never called "ok"
//   D. positive evidence: a selected tee that IS mapped follows its tee boxes; a wrong course's tee never does
//   E. multi-tee cards, nine by nine: with mapped tee boxes all 24 wrong nine-vs-nine pairs are rejected (2 were not),
//      and no course's own nine is
//   F. tee association for the hole view compares a card yardage with the box's PLAYING distance (dogleg), so a tee
//      on a dogleg is associated where the straight-line distance could not be
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
//        npx esbuild src/lib/holeAssoc.ts --bundle --format=esm --outfile=assoc_bundle.mjs --log-level=error
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ENG from "../assoc_bundle.mjs";
const { measureHole, assocReport, cardFromRecord, selectedTeeRows, selectedTeeFit, teePlayYards, teeFits, teeMismatch, geoYards, ASSOC_ENGINE } = ENG;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(); const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
console.log("P12F tee distances + selected-tee validation");

// ---------------------------------------------------------------------------------------------- A. pure geometry
console.log("A. playing distance from a tee position (dogleg-aware)");
const O = [43, -88], P = (east, north) => [O[0] + north / 111320, O[1] + east / (111320 * Math.cos(O[0] * Math.PI / 180))]; // metres
const Y = 1.0936133;
{ // a 90-degree dogleg: 250 m north, then 150 m east to the green
  const hole = { ref: 1, line: [P(0, 0), P(0, 250), P(150, 250)], greenC: P(150, 250) };
  const back = teePlayYards(hole, P(0, -20)), tips = teePlayYards(hole, P(0, 0)), fwd = teePlayYards(hole, P(8, 120)), onLeg2 = teePlayYards(hole, P(60, 256));
  const straightBack = geoYards(P(0, -20), P(150, 250));
  ok(Math.abs(tips - 400 * Y) < 2, `from the start of the line: the two legs, ${Math.round(tips)} yds (400 m)`);
  ok(Math.abs(back - 420 * Y) < 2 && back - straightBack > 100, `a tee 20 m behind the line adds its run-up and follows the bend: ${Math.round(back)} yds, not the ${Math.round(straightBack)} straight`);
  ok(Math.abs(fwd - (Math.hypot(8, 130) + 150) * Y) < 2, `a forward tee beside the first leg joins the line where it stands (${Math.round(fwd)} yds)`);
  ok(Math.abs(onLeg2 - Math.hypot(90, 6) * Y) < 2, `a tee beyond the corner plays straight at the green (${Math.round(onLeg2)} yds)`);
  ok(teePlayYards(hole, null) === null && teePlayYards({ ref: 1 }, P(0, 0)) === null, "no position or no green: no distance (nothing is made up)");
  const m = measureHole({ ...hole, tees: [[P(-4, -24), P(4, -24), P(4, -16), P(-4, -16)], [P(4, 116), P(12, 116), P(12, 124), P(4, 124)]] });
  ok(m.teeLineYds.length === 2 && Math.abs(m.teeLineYds[1] - 420 * Y) < 2 && m.teeYds[1] < m.teeLineYds[1] - 100, `measureHole reports every mapped tee box along the centreline (${m.teeLineYds.join(", ")}) beside the straight distances (${m.teeYds.join(", ")})`);
  ok(measureHole({ ref: 1, line: hole.line }).teeLineYds === undefined, "a hole with no mapped tee box reports none");
}

// ---------------------------------------------------------------------------------------------- real maps
const CARDED = [{ slug: "legend_merrill_hills", lat: 42.9834, lng: -88.2921 }, { slug: "legend_brandybrook", lat: 43.0066, lng: -88.3513 }, { slug: "legend_bristlecone", lat: 43.1141, lng: -88.3225 }, { slug: "legend_bergamont", lat: 42.9181, lng: -89.4094 }];
let CUR = null; const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url); if (/overpass/.test(u.hostname)) return new Response(JSON.stringify({ elements: CUR ? CUR.elements : [] }), { headers: { "content-type": "application/json" } }); return new Response("unavailable", { status: 503 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const LEG = [];
for (const c of CARDED) { CUR = J(`worker/fixtures/osm/${c.slug}.json`); const card = J(`worker/fixtures/corpus_p12/p12_${c.slug}_card.json`);
  const m = await (await mf.dispatchFetch(`http://127.0.0.1:8787/api/holemap?lat=${c.lat}&lng=${c.lng}&holes=18&course=${encodeURIComponent("Fixture " + c.slug)}&hv=1`, { headers: { "cf-connecting-ip": "198.51.100.7" } })).json();
  const tees = card.tees.map((t) => ({ name: t.name, total: t.yards.reduce((a, b) => a + b, 0), holes: t.yards.map((y, i) => ({ num: i + 1, par: card.rows[t.parRow][i], si: card.rows[t.siRow][i], yards: y })) }));
  LEG.push({ short: c.slug.replace("legend_", ""), tees, rows: cardFromRecord(tees[0].holes, tees), holes: (m.holes || []).slice().sort((a, b) => a.ref - b.ref) }); }
await mf.dispose();
ok(LEG.every((g) => g.holes.length === 18 && g.holes.filter((h) => (h.tees || []).length > 0).length >= 16), `setup: the worker's parser gives 18 holes per course with mapped tee boxes (${LEG.map((g) => `${g.short} ${g.holes.reduce((s, h) => s + (h.tees || []).length, 0)} boxes`).join(", ")})`);
const linesOnly = (hs) => hs.map((h) => ({ ref: h.ref, line: h.line }));
const one = (t) => selectedTeeRows(t.holes.map((h) => ({ num: h.num, par: h.par, yards: h.yards })));

// ---------------------------------------------------------------------------------------------- B. the defect
console.log("B. a course's own tees");
{ // the EARLIER rule on the same inputs: the one-tee sequence test alone (offsets + rank correlation)
  const earlier = (holes, rows) => { const ms = holes.map(measureHole); const tf = teeFits(rows.map((c) => { const m = ms.find((x) => x.ref === c.num); return m ? (m.lineYds ?? m.straightYds) : null; }), rows); return tf.length > 0 && tf.every((t) => teeMismatch(t, true)); };
  const was = [], now = [], review = []; let n = 0;
  for (const g of LEG) for (const t of g.tees) { n++; if (earlier(g.holes, one(t))) was.push(`${g.short} ${t.name} (${t.total} yds)`);
    for (const hs of [g.holes, linesOnly(g.holes)]) { const r = assocReport(hs, one(t)); if (r.status === "mismatch") now.push(`${g.short} ${t.name}`); else if (r.status !== "ok") review.push(`${g.short} ${t.name}`); } }
  console.log(`   earlier rule rejected on its own course: ${was.join("; ") || "none"}`);
  ok(n === 27 && was.length === 2 && was.every((x) => /Teal/.test(x)), `reproduced: the earlier rule rejected the shortest forward tee of two courses on their own course (${was.length} of ${n})`);
  ok(now.length === 0, `now no tee of a course's own official card is rejected, with tee boxes or with centrelines only (${now.length} of ${n * 2}: ${now.join(", ") || "none"})`);
  // QA4 (engine 10) — "never a Black, Blue or White tee" held while par tags counted as proof. Par order establishes
  // nothing, so ONE tee is validated only by its own yardages: the back tee always is (with tee boxes or centrelines), a
  // second tee where the lengths follow it closely; the rest are "review" (withheld until verified), never rejected.
  const okNow = []; for (const g of LEG) for (const t of g.tees) if (assocReport(g.holes, one(t)).status === "ok") okNow.push(`${g.short} ${t.name}`);
  ok(LEG.every((g) => okNow.includes(`${g.short} ${g.tees[0].name}`)) && [...new Set(review)].every((x) => !/Black/.test(x)), `every course's own BACK tee is "ok" on its own eighteen, with tee boxes and on centrelines alone (ok with tee boxes: ${okNow.join(", ")})`);
  ok(okNow.length === 8 && review.length === 39 && review.every((x) => !/Black/.test(x)), `the other tees are not rejected and not called validated where their yardages are not the mapped distances (${okNow.length} of 27 "ok" with tee boxes; ${review.length} of 54 comparisons "review": ${[...new Set(review)].join(", ")})`);
}

// ---------------------------------------------------------------------------------------------- C. wrong courses
console.log("C. another course's tees");
{ let cross = 0, kept = []; let fwdCross = 0, fwdByPar = 0;
  for (const a of LEG) for (const g of LEG) { if (a === g) continue; for (const t of a.tees) for (const [mode, hs] of [["boxes", g.holes], ["lines", linesOnly(g.holes)]]) { cross++; const r = assocReport(hs, one(t)); if (r.status !== "mismatch") kept.push(`${a.short} ${t.name} on ${g.short} (${mode})`);
    if (r.selTee.farForward) { fwdCross++; if (r.fails >= 1) fwdByPar++; } } }
  ok(cross === 162 && kept.length === 0, `every tee of a WRONG course's card is a mismatch (${cross - kept.length} of ${cross}; accepted: ${kept.join(", ") || "none"})`);
  ok(fwdCross >= 16 && fwdByPar === fwdCross, `a far-forward card of a wrong course is rejected because a hole cannot be its par (${fwdByPar} of ${fwdCross})`);
  const g = LEG[1], teal = g.tees[g.tees.length - 1], r = assocReport(g.holes, one(teal));
  ok(r.selTee.farForward === true && r.selTee.follows === false && r.status === "review" && r.fails === 0 && r.issues.some((x) => /far forward of every mapped tee/.test(x)), `a far-forward tee on its own course is "review" with the reason, never "ok" (${r.status}: ${r.issues.join(" | ")})`);
  // one impossible par on a far-forward card is enough (the yardages prove nothing, so par is the only evidence left)
  const bad = one(teal).map((c) => ({ ...c })); const par3 = bad.find((c) => c.par === 3); const idx = bad.indexOf(par3); bad[idx] = selectedTeeRows([{ num: par3.num, par: 5, yards: par3.tees[0] }])[0];
  const rb = assocReport(g.holes, bad); ok(rb.fails === 1 && rb.status === "mismatch", `one hole that cannot be the card's par rejects a far-forward card (${rb.fails} failing, ${rb.status})`);
}

// ---------------------------------------------------------------------------------------------- D. positive evidence
console.log("D. the selected tee against the mapped tee boxes");
{ let ownFollow = 0, ownMiss = 0, crossFollow = 0, crossBest = 0, ownWorst = 1;
  for (const a of LEG) for (const g of LEG) for (const t of a.tees) { const f = selectedTeeFit(g.holes.map(measureHole), one(t)); const cmp = f.match + f.miss;
    if (a === g) { if (f.follows) ownFollow++; ownMiss = Math.max(ownMiss, f.miss); if (cmp >= 8) ownWorst = Math.min(ownWorst, f.match / cmp); } else { if (f.follows) crossFollow++; if (cmp >= 8) crossBest = Math.max(crossBest, f.match / cmp); } }
  console.log(`   own tees: ${ownFollow} follow a mapped tee box set; most misses on any own tee ${ownMiss}; worst own match rate ${(ownWorst * 100).toFixed(0)}% · wrong course: best match rate ${(crossBest * 100).toFixed(0)}%`);
  ok(ownFollow >= 16 && ownMiss <= 3 && ownWorst >= 0.8, `a tee that is mapped follows its boxes (${ownFollow} of 27 tees; never more than ${ownMiss} holes missed; at least ${(ownWorst * 100).toFixed(0)}% of comparable holes)`);
  ok(crossFollow === 0 && crossBest < 0.8, `no tee of a wrong course follows the mapped boxes (${crossFollow}; best ${(crossBest * 100).toFixed(0)}%)`);
}

// ---------------------------------------------------------------------------------------------- E. nine by nine
console.log("E. multi-tee cards nine by nine (wrong nine-hole loops)");
{ let total = 0, missBoxes = [], missLines = [], ownBad = [];
  for (const a of LEG) for (const g of LEG) for (const half of [0, 9]) { const rows = a.rows.slice(half, half + 9), hs = g.holes.filter((h) => h.ref > half && h.ref <= half + 9);
    const r = assocReport(hs, rows), rl = assocReport(linesOnly(hs), rows);
    if (a === g) { if (r.status !== "ok" || rl.status !== "ok") ownBad.push(`${a.short} ${half ? "back" : "front"} ${r.status}/${rl.status}`); continue; }
    total++; if (r.status !== "mismatch") missBoxes.push(`${a.short} card / ${g.short} ${half ? "back" : "front"}`); if (rl.status !== "mismatch") missLines.push(`${a.short} card / ${g.short} ${half ? "back" : "front"}`); }
  console.log(`   wrong nine-vs-nine pairs (${total}): not rejected with centrelines only: ${missLines.join("; ") || "none"}; with mapped tee boxes: ${missBoxes.join("; ") || "none"}`);
  // GAP1(c) — these two (Brandybrook card / Merrill Hills back, Bergamont card / Bristlecone back) were accepted on centrelines alone
  // because the lengths happened to rise and fall together (rank correlation 0.68 and 0.91) although 5 of 9 holes were off
  // every printed tee. A multi-tee card none of whose tees is followed, with no tee box to anchor one, is now a mismatch.
  ok(total === 24 && missLines.length === 0, `on centrelines alone every wrong nine is rejected too (${total - missLines.length} of ${total}; 22 of 24 before)`);
  { const rb = assocReport(linesOnly(LEG[2].holes.filter((h) => h.ref > 9)), LEG[3].rows.slice(9)); ok(rb.status === "mismatch" && rb.issues.some((x) => /no tee of the scorecard is followed by the mapped hole lengths \(closest: tee \d+, 5 of 9 holes off\) and no mapped tee position anchors one/.test(x)), `the reason is stated for the pair that used to be "ok" (${rb.issues[rb.issues.length - 1]})`); }
  ok(missBoxes.length === 0, `with mapped tee boxes every wrong nine is rejected (${total - missBoxes.length} of ${total})`);
  // QA4 (engine 10) — every proof now has to hold against another course's holes re-ordered to this map's par order. With
  // its tee boxes mapped every own nine is still "ok" (several printed tees on several mapped positions). With the tee
  // boxes REMOVED, a nine is "ok" only when a printed tee is the centreline itself on 6 of 9 holes: Brandybrook's back
  // tee is on 5 and 4, so its two nines are "review" there (withheld, never rejected). Stated cost, pinned exactly.
  ok(ownBad.join("; ") === "brandybrook front ok/review; brandybrook back ok/review", `no course's own nine is rejected; with tee boxes all eight are "ok"; on centrelines alone Brandybrook's two are "review" (${ownBad.join("; ") || "none"})`);
  const whole = LEG.every((g) => assocReport(g.holes, g.rows).status === "ok"); ok(whole, "every course's own 18 is still ok against its full official card");
  const r = assocReport(LEG[2].holes.filter((h) => h.ref > 9), LEG[3].rows.slice(9)); ok(r.issues.some((x) => /no tee of the scorecard is the playing distance of the mapped tee positions/.test(x)), `the reason is stated (${r.issues[r.issues.length - 1]})`);
}

// ---------------------------------------------------------------------------------------------- F. hole-view tee association
console.log("F. tee association by playing distance");
{ const b = await build({ stdin: { contents: `export * from "${ROOT}/src/lib/teeAssoc.ts";`, resolveDir: ROOT, loader: "ts" }, bundle: true, format: "esm", write: false, logLevel: "silent" });
  const T = await import("data:text/javascript;base64," + Buffer.from(b.outputFiles[0].text).toString("base64"));
  const sq = (e, n) => [P(e - 4, n - 4), P(e + 4, n - 4), P(e + 4, n + 4), P(e - 4, n + 4)];
  const hole = { ref: 5, par: 4, line: [P(0, 0), P(0, 250), P(150, 250)], tee: P(0, 0), greenC: P(150, 250), tees: [sq(0, 0), sq(0, 60)] };
  const boxes = T.teeBoxes(hole); const backBox = boxes.find((x) => x.idx === 0), fwdBox = boxes.find((x) => x.idx === 1);
  ok(Math.abs(backBox.playYds - 400 * Y) <= 1 && backBox.distYds < backBox.playYds - 100 && Math.abs(fwdBox.playYds - 340 * Y) <= 1, `each box carries its playing distance (${backBox.playYds} / ${fwdBox.playYds}) beside the straight one (${backBox.distYds} / ${fwdBox.distYds})`);
  const card = backBox.playYds; // what a scorecard prints for the back tee of this dogleg (400 m round the corner)
  const close = (cardY, mapY) => Math.abs(cardY - mapY) <= Math.max(12, cardY * 0.04);
  ok(!close(card, backBox.distYds), `reproduced: the straight-line distance (${backBox.distYds}) cannot be matched to the printed ${card}`);
  const a = T.associateTee({ mapHole: hole, card: { num: 5, par: 4, yards: card }, tee: "Blue", allTees: [{ name: "Blue", yards: card }, { name: "Red", yards: fwdBox.playYds }] });
  ok(a.box === 0 && a.status === "probable" && a.originPlayYds === card && a.label === "≈ Blue tee", `the printed yardage is associated with the back box by playing distance (${a.status}, box ${a.box}, ${a.originPlayYds} yds)`);
  const red = T.associateTee({ mapHole: hole, card: { num: 5, par: 4, yards: fwdBox.playYds }, tee: "Red", allTees: [{ name: "Blue", yards: card }, { name: "Red", yards: fwdBox.playYds }] });
  ok(red.box === 1 && red.status === "probable", `and the forward tee with the forward box (${red.status}, box ${red.box})`);
  const none = T.associateTee({ mapHole: hole, card: { num: 5, par: 4, yards: 300 }, tee: "Gold", allTees: null });
  ok(none.origin === null && none.status === "uncertain", "a yardage no mapped box plays is not given a position (nothing is computed from a yardage)");
  const hv = T.holeForTee(hole, a); ok(hv.teePlayYds === card && hv.teeToGreenYds === backBox.distYds, "the hole handed to the hole view carries both the playing and the straight distance for the selected tee");
  // real courses, every tee set of every hole: how many printed yardages have a mapped box at that distance, measured
  // straight and measured along the centreline
  let byPlay = 0, byStraight = 0, pairs = 0, shorter = 0;
  for (const g of LEG) for (const h of g.holes) { const bx = T.teeBoxes(h).filter((x) => x.onHole); if (bx.some((x) => x.playYds < x.distYds)) shorter++;
    for (const t of g.tees) { const y = t.holes[h.ref - 1].yards; pairs++; if (bx.some((x) => close(y, x.playYds))) byPlay++; if (bx.some((x) => close(y, x.distYds))) byStraight++; } }
  console.log(`   four real courses, ${pairs} tee/hole yardages: a mapped box at the printed distance for ${byPlay} measured along the centreline, ${byStraight} measured straight`);
  ok(shorter === 0, "a playing distance is never shorter than the straight line");
  ok(byPlay > byStraight && byPlay >= pairs * 0.5, `more printed yardages find their tee box by playing distance than by straight line (${byPlay} vs ${byStraight} of ${pairs})`);
}
{ const g = LEG[0].holes, moved = JSON.parse(JSON.stringify(g)); const h = moved.find((x) => (x.tees || []).length); h.tees[0] = h.tees[0].map((p) => [p[0] + 0.0003, p[1]]);
  const dropped = JSON.parse(JSON.stringify(g)); dropped.find((x) => (x.tees || []).length).tees = [];
  ok(ENG.geoSigOf(g) === ENG.geoSigOf(JSON.parse(JSON.stringify(g))) && ENG.geoSigOf(moved) !== ENG.geoSigOf(g) && ENG.geoSigOf(dropped) !== ENG.geoSigOf(g), "the geometry signature covers the mapped tee boxes: moving or removing one makes a stored validation stamp stale");
  ok(ENG.geoSigOf(linesOnly(g)) === ENG.geoSigOf(linesOnly(g).map((x) => ({ ...x, tees: [] }))), "a hole without tee boxes signs the same with or without an empty list"); }
ok(ASSOC_ENGINE === 10, "the engine revision is bumped, so stored validation stamps made under the earlier rule are judged again");
console.log(`\nP12F tee fit: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
