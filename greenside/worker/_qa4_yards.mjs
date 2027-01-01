// QA4 — test helper. Since engine 10 a scorecard that prints no yardage is never validated by par order alone, so a
// suite that needs "an ordinary, automatically validated and banked map" gives its fixture course a card whose yardages
// are the lengths measured on that course's own mapped holes (the same measure the engine takes: tee, along the mapped
// centreline, to the green centre). Returns { holeNumber: yards }.
const R = 6371000, RAD = Math.PI / 180, M2Y = 1.0936133;
const yds = (a, b) => { const dLat = (b[0] - a[0]) * RAD, dLng = (b[1] - a[1]) * RAD; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.min(1, Math.sqrt(h))) * M2Y; };
export function mappedYards(holes) {
  const out = {};
  for (const h of holes || []) { const line = Array.isArray(h.line) ? h.line : []; const tee = h.tee || line[0], green = h.greenC || line[line.length - 1]; if (!tee || !green || h.ref == null) continue;
    let d = 0, p = tee; for (const q of line.length >= 3 ? [...line.slice(1, -1), green] : [green]) { d += yds(p, q); p = q; } out[h.ref] = Math.round(d); }
  return out;
}
