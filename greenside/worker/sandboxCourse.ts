// P12 §4 — the GS2 Test Golf Club's course: a complete, SYNTHETIC 18-hole course (three tees, par, stroke index,
// ratings, and a full hole map) generated from this file. It is not a real place: nothing here was copied from any
// course, and it is never presented as one. It exists so every round format, the hole view, GPS distances and the
// Course Management screens can be exercised end to end without standing on a golf course and without touching
// live data (rounds played on it are sandbox rounds — see the Worker's /api/round).
export const SANDBOX_ORG_ID = "gss-test-club";             // the existing sandbox organization (internal id unchanged)
export const SANDBOX_NAME = "GS2 Test Golf Club";
export const SANDBOX_WHERE = "Test course (not a real place)";
export const SANDBOX_ORIGIN: [number, number] = [43.2204, -89.7012];

const PAR = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 5, 3, 4, 4];
const SI = [7, 3, 15, 1, 11, 17, 5, 13, 9, 8, 16, 4, 2, 12, 6, 18, 10, 14];
const WHITE = [372, 512, 158, 401, 348, 141, 527, 365, 389, 380, 166, 498, 412, 336, 521, 149, 394, 371];
const TEES = [
  { name: "Blue", k: 1.07, rating: 72.4, slope: 131 },
  { name: "White", k: 1, rating: 70.1, slope: 125 },
  { name: "Red", k: 0.84, rating: 69.8, slope: 119 },
];
const Y2M = 0.9144, RAD = Math.PI / 180, R = 6371008.8;
const yardsFor = (k: number, i: number) => Math.round(WHITE[i] * k);

export function sandboxCard(): { holes: any[]; tees: any[]; defaultTee: string } {
  const holesFor = (k: number) => PAR.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: yardsFor(k, i) }));
  return { holes: holesFor(1), defaultTee: "White", tees: TEES.map((t) => ({ name: t.name, rating: t.rating, slope: t.slope, holes: holesFor(t.k) })) };
}

// Move `m` metres from p on bearing `deg` (spherical destination — the same geodesic model the measurement engine uses).
function dest(p: [number, number], deg: number, m: number): [number, number] {
  const d = m / R, b = deg * RAD, la = p[0] * RAD, lo = p[1] * RAD;
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
  const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
  return [Math.round((la2 / RAD) * 1e7) / 1e7, Math.round((lo2 / RAD) * 1e7) / 1e7];
}
const ring = (c: [number, number], rx: number, ry: number, rot: number, n = 14): [number, number][] =>
  Array.from({ length: n + 1 }, (_, i) => { const a = (i % n) * (360 / n); const x = rx * Math.cos(a * RAD), y = ry * Math.sin(a * RAD); return dest(c, rot + Math.atan2(x, y) / RAD, Math.hypot(x, y)); });

// Two loops of nine out from the clubhouse and back. Par 4s and 5s bend (alternating left / right) so the centerline
// is longer than the straight tee-to-green distance, exactly like a real dogleg; par 3s are straight. Each centerline
// is built to the White yardage, so the map and the card agree by construction.
export function sandboxMap(): { available: true; holes: any[]; osmName: string } {
  const holes: any[] = []; let at: [number, number] = dest(SANDBOX_ORIGIN, 20, 60);
  const HEAD = [0, 8, 95, 175, 185, 270, 300, 190, 150, 185, 195, 270, 5, 355, 80, 100, 172, 30];
  for (let i = 0; i < 18; i++) {
    const par = PAR[i], len = WHITE[i] * Y2M, head = HEAD[i], side = i % 2 ? 1 : -1, turn = par === 3 ? 0 : par === 5 ? 34 : 24;
    const tee = at;
    const elbow = par === 3 ? null : dest(tee, head - (side * turn) / 2, len * (par === 5 ? 0.52 : 0.58));
    const greenC = elbow ? dest(elbow, head + (side * turn) / 2, len * (par === 5 ? 0.48 : 0.42)) : dest(tee, head, len);
    const line = elbow ? [tee, elbow, greenC] : [tee, greenC];
    const backTee = dest(tee, head + 180, (yardsFor(1.07, i) - WHITE[i]) * Y2M), fwdTee = dest(tee, head - (elbow ? (side * turn) / 2 : 0), (WHITE[i] - yardsFor(0.84, i)) * Y2M);
    const fairways = elbow ? [ring(dest(tee, head - (side * turn) / 2, len * 0.36), 17, len * 0.2, head - (side * turn) / 2), ring(dest(elbow, head + (side * turn) / 2, len * 0.2), 16, len * 0.17, head + (side * turn) / 2)] : [];
    const hazards = [{ kind: "bunker", poly: ring(dest(greenC, head + 90 * side, 19), 6, 9, head) }, ...(i % 4 === 1 ? [{ kind: "water", poly: ring(dest(elbow || tee, head - 70 * side, 38), 22, 30, head) }] : [])];
    holes.push({ ref: i + 1, par, tee, greenC, line, green: ring(greenC, 11, 14, head), tees: [ring(backTee, 4, 6, head, 8), ring(tee, 4, 6, head, 8), ring(fwdTee, 4, 6, head, 8)], fairways, rough: [], hazards, teeToGreenYds: WHITE[i], synthetic: true });
    at = dest(greenC, HEAD[(i + 1) % 18] + 60, 45); // a short walk to the next tee
  }
  return { available: true, holes, osmName: SANDBOX_NAME };
}
