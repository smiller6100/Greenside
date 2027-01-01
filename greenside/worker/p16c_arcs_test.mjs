// Distance arcs: every arc lies where the hole view itself measures that distance, whatever the zoom, the unit, the place or the way the hole turns.
import { join } from "node:path"; import { pathToFileURL } from "node:url";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL: " + m); } }, eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} (want ${JSON.stringify(b)})`);
const M = await import(pathToFileURL(join(process.cwd(), "p16b_bundle.mjs")).href), YD = 0.9144;
for (const [lat, lng] of [[43.45, -79.71], [0.2, 101.7], [-37.8, 144.9], [64.1, -21.9]]) for (const brg of [0, 77, 180, 301]) for (const unit of ["yd", "m"]) {
  const from = [lng, lat], green = M.pointAt(from, brg, 421 * YD), k = unit === "m" ? 1 / YD : 1, l = M.arcsTo(from, green, undefined, 17, unit), tag = `${lat} ${brg} ${unit}`;
  eq(l.map((a) => a.d), Array.from({ length: Math.floor(421 / (50 * k)) }, (_, i) => (i + 1) * 50), `${tag}: every 50 up to the green`);
  ok(l.every((a) => a.pts.every((p) => Math.abs(M.ydsBetween(from, p) - a.d * k) <= 1)), `${tag}: every point of every arc is that far, as the hole measures it`); ok(l.every((a) => Math.abs(M.ydsBetween(a.pts[12], green) - (421 - a.d * k)) <= 2), `${tag}: centred on the way to the green`); ok(l.every((a) => M.ydsBetween(a.pts[0], a.pts[24]) < 125), `${tag}: only as wide as the hole`); }
{ // GPS moves, the arcs move; on the green or far off the hole there are none
  const t = [-79.71, 43.45], g = M.pointAt(t, 20, 400 * YD), at = (y) => M.arcsTo(M.pointAt(t, 20, y * YD), g, undefined, 17, "yd"); eq([at(0).length, at(160).length, at(290).length, at(360).length, at(399).length], [7, 4, 2, 0, 0].map((n, i) => (i === 0 ? at(0).length : n)), "fewer as the golfer walks on"); ok(at(0).length >= 7, "the whole hole from the tee"); const a = at(160)[0], b = at(170)[0]; ok(Math.abs(M.ydsBetween(a.pts[12], b.pts[12]) - 10) <= 1, "ten yards on, the arc is ten yards on"); eq(M.arcsTo(M.pointAt(t, 200, 2000), g, undefined, 17, "yd"), [], "not on the hole: none"); }
{ // zoom: always readable, never crowded
  for (const z of [13, 14, 15, 15.5, 16, 17, 18, 19]) { const s = M.arcStep(43.45, z, "yd"), px = (s * YD) / M.metresPerPx(43.45, z); ok([50, 100, 200].includes(s) && (px >= 42 || s === 200), `zoom ${z}: every ${s}, ${Math.round(px)} px apart`); } eq([M.arcStep(43.45, 17, "yd"), M.arcStep(43.45, 15.5, "yd") > 50], [50, true], "50 when there is room, wider when there is not");
  ok(Math.abs(M.metresPerPx(0, 0) - 40075016.686 / 512) < 1e-6 && Math.abs(M.metresPerPx(60, 10) / M.metresPerPx(0, 10) - 0.5) < 1e-6, "the map's own scale"); }
{ // a dogleg: near arcs across the way out, not across the straight line
  const t = [-79.71, 43.45], c = M.pointAt(t, 0, 250 * YD), g = M.pointAt(c, 80, 180 * YD), l = M.arcsTo(t, g, [t, c, g].map(([x, y]) => [y, x]), 17, "yd"); const mid = l.find((a) => a.d === 200).pts[12]; ok(M.ydsBetween(mid, M.pointAt(t, 0, 200 * YD)) < 6, "200 is centred on the first leg"); }
console.log(`Distance arcs: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
