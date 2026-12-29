// OWNER5-HOLE (O5-05) — the hole's "playing view" camera: the golfer standing on the tee looking down the hole, tee at
// the bottom, green at the top, the line of play (dogleg corners included) filling the visible map band between the
// hole header and the scoring dock.
//
// Why this exists (root causes of the owner's inconsistent orientation, found in HoleMapGL):
//  1. MapLibre fitBounds(bounds, {bearing}) fits the AXIS-ALIGNED lng/lat box rotated by the bearing. For any hole
//     that does not run north-south or east-west the box's empty corners swing out sideways (a 45-degree hole becomes a
//     square diamond), the WIDTH constraint wins on a portrait phone and the hole was drawn at ~18% of the height.
//  2. Horizontal padding was the width of the B/C/F panel + the totals card (which sit only at the TOP). The Cup's
//     totals card is wider, so Cup holes were framed smaller and off-centre compared with everyday rounds.
//  3. Fixed top/bottom padding (54 / 150 px) ignored the real hole-header and dock heights (taller with group dock
//     rows, safe-area padding, larger text), so the tee could sit under the dock or the green under the header.
//  4. The camera was framed once, when the map first loaded; a later change in the map's size (the 100dvh layout
//     settling, the Cup header growing when the match loads, rotating the phone) kept the old centre/zoom.
//  5. Tee-only holes jumped without a bearing (inheriting the previous hole's rotation); holes with no real tee (a
//     Course-Mapper export uses the green FRONT as its "tee") were oriented from a point on the green.
// The solver below works on the actual points (tee, line of play, green outline) in the rotated screen frame, so the
// framing is exact for every bearing; HoleMapGL measures the overlays and re-applies it on resize while untouched.
export type LL = [number, number]; // [lon, lat]
export type Pad = { top: number; bottom: number; left: number; right: number };

const okLL = (p: any): p is LL => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
const toLL = (p: number[]): LL => [p[1], p[0]];

export function bearingDeg(a: LL, b: LL): number {
  const toR = Math.PI / 180, toD = 180 / Math.PI;
  const dL = (b[0] - a[0]) * toR;
  const y = Math.sin(dL) * Math.cos(b[1] * toR);
  const x = Math.cos(a[1] * toR) * Math.sin(b[1] * toR) - Math.sin(a[1] * toR) * Math.cos(b[1] * toR) * Math.cos(dL);
  return (Math.atan2(y, x) * toD + 360) % 360;
}
export function metres(a: LL, b: LL): number {
  const R = 6371008.8, toR = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toR, dLng = (b[0] - a[0]) * toR;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toR) * Math.cos(b[1] * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export type PlayingAnchor = {
  pts: LL[];          // points the playing view must show (tee, line of play, green outline)
  bearing: number;    // camera bearing: the direction of play points up the screen
  basis: "tee" | "approach" | "north" | "tee-only";
  focus: LL;          // a sensible centre when the solver has a single point
};
// A "tee" closer than this to the green centre is not a tee (a mapper export without one uses the green front).
const MIN_TEE_M = 45;

/** The playing-view anchor for a hole as served by /api/holemap ([lat,lon] coordinates). Null: nothing usable. */
export function playingAnchor(hole: { tee?: number[] | null; greenC?: number[] | null; green?: number[][] | null; line?: number[][] | null }): PlayingAnchor | null {
  const tee = Array.isArray(hole.tee) ? toLL(hole.tee) : null;
  const green = Array.isArray(hole.greenC) ? toLL(hole.greenC) : null;
  const teeOk = okLL(tee) ? tee : null, greenOk = okLL(green) ? green : null;
  const outline = (hole.green || []).map((v) => (Array.isArray(v) ? toLL(v) : null)).filter(okLL) as LL[];
  const line = (hole.line || []).map((v) => (Array.isArray(v) ? toLL(v) : null)).filter(okLL) as LL[];
  if (greenOk) {
    if (teeOk && metres(teeOk, greenOk) >= MIN_TEE_M) {
      // The line of play between tee and green (dogleg corners), never points beyond either end.
      const mid = line.filter((p) => metres(p, teeOk) > 5 && metres(p, greenOk) > 5);
      return { pts: [teeOk, ...mid, greenOk, ...outline], bearing: bearingDeg(teeOk, greenOk), basis: "tee", focus: greenOk };
    }
    // No real tee. A green-front stand-in still says which way the green faces (front -> centre is the approach).
    if (teeOk && metres(teeOk, greenOk) >= 4) return { pts: [greenOk, ...outline], bearing: bearingDeg(teeOk, greenOk), basis: "approach", focus: greenOk };
    return { pts: [greenOk, ...outline], bearing: 0, basis: "north", focus: greenOk };
  }
  if (teeOk) {
    const far = line.find((p) => metres(p, teeOk) >= MIN_TEE_M);
    return { pts: [teeOk], bearing: far ? bearingDeg(teeOk, far) : 0, basis: "tee-only", focus: teeOk };
  }
  return null;
}

// Web Mercator in MapLibre's world units (512 px tiles at zoom 0).
const W0 = 512;
const merc = (p: LL) => {
  const x = ((p[0] + 180) / 360) * W0;
  const s = Math.sin((Math.max(-85.05, Math.min(85.05, p[1])) * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * W0;
  return { x, y };
};
const unmerc = (x: number, y: number): LL => {
  const lng = (x / W0) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / W0;
  return [lng, (180 / Math.PI) * Math.atan(Math.sinh(n))];
};
const rot = (x: number, y: number, deg: number) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return { x: x * c - y * s, y: x * s + y * c }; };

/**
 * Centre + zoom that put every anchor point inside the padded area of a width x height map at the given bearing,
 * the padded area's centre on the points' rotated bounding-box centre. Pure; no MapLibre needed.
 * `minSpanM` keeps a single point / tiny green from zooming to street level.
 */
export function solvePlayingCamera(a: PlayingAnchor, width: number, height: number, pad: Pad, opts: { maxZoom?: number; minZoom?: number; minSpanM?: number } = {}): { center: LL; zoom: number; bearing: number } {
  const maxZoom = opts.maxZoom ?? 18.5, minZoom = opts.minZoom ?? 12;
  const ws = a.pts.map(merc).map((p) => rot(p.x, p.y, -a.bearing));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of ws) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  // world units per metre at this latitude
  const lat = a.focus[1];
  const upm = W0 / (40075016.686 * Math.cos((lat * Math.PI) / 180));
  const minSpan = (opts.minSpanM ?? 60) * upm;
  const spanX = Math.max(x1 - x0, minSpan * 0.6), spanY = Math.max(y1 - y0, minSpan);
  const availW = Math.max(40, width - pad.left - pad.right), availH = Math.max(40, height - pad.top - pad.bottom);
  const scale = Math.min(availW / spanX, availH / spanY);
  const zoom = Math.max(minZoom, Math.min(maxZoom, Math.log2(scale)));
  const k = 2 ** zoom;
  // the padded area's centre sits (left-right)/2, (top-bottom)/2 px from the map centre
  const cx = (x0 + x1) / 2 - (pad.left - pad.right) / 2 / k;
  const cy = (y0 + y1) / 2 - (pad.top - pad.bottom) / 2 / k;
  const w = rot(cx, cy, a.bearing);
  return { center: unmerc(w.x, w.y), zoom, bearing: a.bearing };
}

export type Box = { l: number; t: number; r: number; b: number };
/** Padding from the controls floating over the map: below the hole panel, above the score bar (or whatever is lowest). */
export function measurePlayingPad(mapEl: HTMLElement | null): Pad {
  const fallback = { top: 64, bottom: 160, left: 20, right: 20 };
  if (!mapEl) return fallback;
  const mr = mapEl.getBoundingClientRect();
  if (mr.height < 40) return fallback;
  const q = (s: string) => { const e = mapEl.querySelector(s) as HTMLElement | null; if (!e) return null; const r = e.getBoundingClientRect(); return r.height > 0 ? r : null; };
  const top = q(".glmap-top"), nav = mapEl.closest(".frame")?.querySelector(".oc-nav")?.getBoundingClientRect() || null;
  // what stands across the middle at the bottom; in landscape the navigation sits in the corner, beside the score bar
  const low = [q(".glmap-tray"), q(".glmap-dock"), nav && nav.height > 0 && nav.left < mr.left + mr.width / 2 && nav.right > mr.left + mr.width / 2 ? nav : null].filter((r): r is DOMRect => !!r).map((r) => r.top);
  const t = top ? top.bottom - mr.top + 14 : 20;
  const b = low.length ? mr.bottom - Math.min(...low) + 14 : 40;
  const side = Math.max(16, Math.min(28, mr.width * 0.05));
  // never let the padding eat the whole map (tiny landscape heights): 150 px, or 40% of it, stay for the hole
  const room = Math.max(mr.height * 0.6, mr.height - 150);
  const scaleV = t + b > room ? room / (t + b) : 1;
  return { top: t * scaleV, bottom: b * scaleV, left: side, right: side };
}
/** Everything that floats over the hole, in map pixels: the hole panel, the distances on the left, the totals on the right,
 *  the score bar with what stands above it, and the navigation. */
export function measurePanels(mapEl: HTMLElement | null): Box[] {
  if (!mapEl) return []; const mr = mapEl.getBoundingClientRect(), nav = mapEl.closest(".frame")?.querySelector(".oc-nav");
  return [...[".glmap-top", ".glmap-panel", ".glmap-shot", ".glmap-tot", ".glmap-tray", ".glmap-dock"].map((s) => mapEl.querySelector(s)), nav].map((e) => e?.getBoundingClientRect()).filter((r): r is DOMRect => !!r && r.height > 0)
    .map((r) => ({ l: r.left - mr.left, t: r.top - mr.top, r: r.right - mr.left, b: r.bottom - mr.top }));
}
const GAP = 9;
/** Does a camera keep the tee, the line of play and the flag out from under every panel? */
function clearOf(a: PlayingAnchor, width: number, height: number, panels: Box[]) {
  const way: LL[] = []; a.pts.forEach((p, i) => { const n = a.pts[i + 1]; way.push(p); if (n) for (let k = 1; k < 6; k++) way.push([p[0] + ((n[0] - p[0]) * k) / 6, p[1] + ((n[1] - p[1]) * k) / 6]); });
  const ws = way.map(merc).map((p) => rot(p.x, p.y, -a.bearing)), pin = rot(merc(a.focus).x, merc(a.focus).y, -a.bearing), M = GAP;
  return (c: { center: LL; zoom: number }) => { const k = 2 ** c.zoom, m = merc(c.center), o = rot(m.x, m.y, -a.bearing); const at = (p: { x: number; y: number }) => ({ x: width / 2 + (p.x - o.x) * k, y: height / 2 + (p.y - o.y) * k });
    const f = at(pin), pts = [...ws.map(at), ...[0, 20, 42].flatMap((d) => [{ x: f.x - 13, y: f.y - d }, { x: f.x + 13, y: f.y - d }])];
    return !pts.some((p) => panels.some((r) => p.x > r.l - M && p.x < r.r + M && p.y > r.t - M && p.y < r.b + M)); };
}
export const inTheClear = (a: PlayingAnchor, width: number, height: number, c: { center: LL; zoom: number }, panels: Box[]): boolean => clearOf(a, width, height, panels)(c);
/** The playing view with every part of the hole in the clear: tee, line of play and green (and the flag that stands above
 *  it) are kept out from under the panels, giving up as little size as possible. With nothing in the way this is exactly
 *  solvePlayingCamera; when nothing fits (a very small screen) the plain view stands. */
export function framePlayingView(a: PlayingAnchor, width: number, height: number, pad: Pad, panels: Box[], opts: Parameters<typeof solvePlayingCamera>[4] = {}) {
  const plain = solvePlayingCamera(a, width, height, pad, opts); if (!panels.length) return plain;
  const M = GAP, clear = clearOf(a, width, height, panels);
  if (clear(plain)) return plain;
  const beside = panels.filter((r) => r.b < height * 0.75), left = beside.filter((r) => r.r < width / 2), right = beside.filter((r) => r.l > width / 2);
  const ls = [pad.left, ...left.map((r) => r.r + M + 14)], rs = [pad.right, ...right.map((r) => width - r.l + M + 14)], ts: number[] = []; const low = Math.max(pad.top + 60, ...beside.map((r) => r.b + M + 46));
  for (let t = pad.top; t <= Math.min(low, height * 0.6); t += 12) ts.push(t);
  // A gap between the boxes along the bottom edge (a phone on its side) lets the hole run down through it: far more height than stopping above them.
  const low3 = panels.filter((r) => r.t > height * 0.4).sort((x, y) => x.l - y.l), gaps: Pad[] = []; { let edge = 0; for (const r of [...low3, { l: width, r: width } as Box]) { if (r.l - edge >= 80) gaps.push({ top: 0, bottom: 30, left: edge + M + 6, right: width - r.l + M + 6 }); edge = Math.max(edge, r.r); } }
  let best: ReturnType<typeof solvePlayingCamera> | null = null;
  for (const top of ts) for (const l of ls) for (const r of rs) { if (width - l - r < 60 || height - top - pad.bottom < 60) continue; const c = solvePlayingCamera(a, width, height, { top, bottom: pad.bottom, left: l, right: r }, opts); if ((!best || c.zoom > best.zoom) && clear(c)) best = c; }
  for (const top of ts) for (const g of gaps) { if (width - g.left - g.right < 40) continue; const c = solvePlayingCamera(a, width, height, { ...g, top }, opts); if ((!best || c.zoom > best.zoom) && clear(c)) best = c; }
  return best || plain;
}
