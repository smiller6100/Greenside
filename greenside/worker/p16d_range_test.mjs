// At the course, or away from it: whose distances a hole shows. The owner's phone, 38 miles from the course, showed 67,624 yards and a 3 wood: the
// position and the arithmetic were right, and there was no rule for not being there.
import { join } from "node:path"; import { pathToFileURL } from "node:url"; import { readFileSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL: " + m); } }, eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} (want ${JSON.stringify(b)})`);
const store = new Map(); globalThis.localStorage ||= { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const M = await import(pathToFileURL(join(process.cwd(), "p16b_bundle.mjs")).href), YD = 0.9144, at = ([a, b], brg, m) => { const [x, y] = M.pointAt([b, a], brg, m); return { lat: y, lng: x }; };
const tee = [43.45, -79.71], g = at(tee, 20, 400 * YD), one = [{ tee, greenC: [g.lat, g.lng], line: [tee, [g.lat, g.lng]] }];
{ // the number itself: a real distance to a real place, by two separate calculations
  const p = at([g.lat, g.lng], 200, 67624 * YD); eq(M.ydsBetween([p.lng, p.lat], [g.lng, g.lat]), 67624, "67,624 yards is what the hole view measures 38.4 miles away"); ok(Math.abs(M.metresApart([p.lat, p.lng], [g.lat, g.lng]) - 67624 * YD) < 1, "and what the second calculation gives");
  ok(M.awayFromCourse(p, one) > 60000, "that golfer is away"); eq(M.awayText(M.awayFromCourse(p, one)), "38 mi", "said in miles"); }
for (const brg of [0, 45, 90, 180, 270, 310]) { // every way out from the tee; the green end of the hole is nearer on some
  for (const m of [0, 30, 150, 400, 900, 1500]) eq(M.awayFromCourse(at(tee, brg, m), one), null, `${m} m from the tee, ${brg}: at the course`);
  for (const m of [2100, 5000, 61000, 4000000]) ok(M.awayFromCourse(at(tee, brg, m), one) > M.AWAY_M, `${m} m from the tee, ${brg}: away`); }
{ // the nearest hole decides, not the hole on screen: 2.4 km from hole 1 and standing on hole 9 is at the course
  const far = at(tee, 90, 2400), nine = { tee: [far.lat, far.lng], greenC: null, line: null }; ok(M.awayFromCourse(far, one) > 0, "with only the first hole mapped, too far to be measured to it"); eq(M.awayFromCourse(far, [...one, nine]), null, "beside another hole of the round: at the course"); }
{ // a whole real course: nobody standing anywhere on it, or a mile out of bounds, is away
  const osm = JSON.parse(readFileSync("worker/fixtures/osm/glen_abbey_ca.json", "utf8")), pts = osm.elements.flatMap((e) => (e.tags?.golf === "hole" && Array.isArray(e.geometry) ? [e.geometry.map((p) => [p.lat, p.lon])] : [])); ok(pts.length >= 18, `${pts.length} mapped holes`);
  const holes = pts.map((l) => ({ tee: l[0], greenC: l[l.length - 1], line: l })); let bad = 0, n = 0; for (const l of pts) for (const p of l) for (const [b, m] of [[0, 0], [90, 60], [270, 200], [180, 700], [33, 1200]]) { n++; if (M.awayFromCourse(at(p, b, m), holes) != null) bad++; } eq(bad, 0, `${n} places on and around the course`);
  const half = holes.slice(0, 2); eq(holes.filter((h) => M.awayFromCourse({ lat: h.tee[0], lng: h.tee[1] }, half) != null).length, 0, "with two holes mapped, every other tee is still at the course"); }
eq([M.awayFromCourse(null, one), M.awayFromCourse({ lat: 1, lng: 1 }, []), M.awayFromCourse({ lat: 1, lng: 1 }, null), M.awayFromCourse({ lat: 1, lng: 1 }, [{ tee: null, greenC: [NaN, 2], line: null }])], [null, null, null, null], "no position, or nothing mapped to tell by: nothing is claimed");
eq([M.awayText(2253), M.awayText(16093), M.awayText(4506163)], ["1.4 mi", "10 mi", "2,800 mi"], "near and far"); localStorage.setItem("gs:bagunit", "m"); eq([M.awayText(2253), M.awayText(61800)], ["2.3 km", "62 km"], "kilometres for a golfer who plays in metres"); localStorage.removeItem("gs:bagunit");
console.log(`At the course or away: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
