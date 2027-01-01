type P = { x: number; y: number };
// Markers people tap must not cover one another: groups close together are moved apart just enough for a finger, and a
// thin line leads back to where each one really is. The corner with the map's own button is kept clear.
const TAP = 45, KEEP = 60;
export function spread<T extends { p: P }>(l: T[], w: number, h: number): T[] {
  const lim = (v: number, max: number) => Math.min(Math.max(v, TAP / 2), Math.max(TAP / 2, max - TAP / 2));
  for (let pass = 0; pass < 60; pass++) {
    let moved = false;
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      const a = l[i].p, b = l[j].p, dx = b.x - a.x, dy = b.y - a.y, ox = TAP - Math.abs(dx), oy = TAP - Math.abs(dy);
      if (ox <= 0.01 || oy <= 0.01) continue;
      moved = true;
      if (ox <= oy) { const k = (ox / 2 + 0.1) * (dx < 0 ? -1 : 1); a.x -= k; b.x += k; } else { const k = (oy / 2 + 0.1) * (dy < 0 ? -1 : 1); a.y -= k; b.y += k; }
    }
    for (const { p } of l) { const ox = p.x + TAP / 2 - (w - KEEP), oy = KEEP - (p.y - TAP / 2); if (ox > 0 && oy > 0) { moved = true; if (ox < oy) p.x -= ox; else p.y += oy; } p.x = lim(p.x, w); p.y = lim(p.y, h); }
    if (!moved) break;
  }
  return l;
}
