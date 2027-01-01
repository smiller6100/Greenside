// Distance arcs: lines of equal distance from the golfer (or the mapped tee, before GPS), across the way to the green. Pure geometry on the same
// earth as every distance on the hole (useTargetDistance), so "150" lies exactly where the hole view measures 150, whichever way the map is turned.
import { aimAlong, bearingOf, type LL as LatLng } from "./caddie";
import type { DistUnit } from "./prefs";

export type LL = [number, number]; // [lon, lat]
export type Arc = { /** in the golfer's own unit */ d: number; pts: LL[] };
const RAD = Math.PI / 180, R = 6371008.8, M_YD = 1 / 1.0936133; // the radius @turf/distance uses
export const ARC_EVERY = 50, ARC_GAP = 42, ARC_HALF = 55; // the golfer's units between arcs; the least screen pixels between two; yards to each side
/** The point `m` metres from `o` on a bearing (degrees), on the sphere. */
export function pointAt(o: LL, bearing: number, m: number): LL {
  const a = m / R, b = bearing * RAD, la = o[1] * RAD, lo = o[0] * RAD, y = Math.asin(Math.sin(la) * Math.cos(a) + Math.cos(la) * Math.sin(a) * Math.cos(b));
  return [(lo + Math.atan2(Math.sin(b) * Math.sin(a) * Math.cos(la), Math.cos(a) - Math.sin(la) * Math.sin(y))) / RAD, y / RAD];
}
/** Metres on the ground under one screen pixel (MapLibre: 512 px tiles). */
export const metresPerPx = (lat: number, zoom: number): number => (40075016.686 * Math.cos(lat * RAD)) / (512 * 2 ** zoom);
/** Every 50; every 100 or 200 where the map is too small for them to stand apart. */
export function arcStep(lat: number, zoom: number, unit: DistUnit): number { const px = (ARC_EVERY * (unit === "m" ? 1 : M_YD)) / metresPerPx(lat, zoom); return px >= ARC_GAP ? ARC_EVERY : px * 2 >= ARC_GAP ? ARC_EVERY * 2 : ARC_EVERY * 4; }
/** The arcs from `from` up to the green, each centred on the hole's own way at that distance (round a dogleg, not across it). None when the golfer is not on the hole. */
export function arcsTo(from: LL, green: LL, line: LatLng[] | undefined, zoom: number, unit: DistUnit): Arc[] {
  const o: LatLng = [from[1], from[0]], g: LatLng = [green[1], green[0]], k = unit === "m" ? 1 : M_YD, all = hav(from, green); if (!(all > 25) || all > 800) return [];
  const step = arcStep(from[1], zoom, unit), out: Arc[] = [];
  for (let d = step; d * k <= all; d += step) {
    const m = d * k, mid = bearingOf(o, aimAlong(line, o, g, m / M_YD)), half = Math.min(50, (ARC_HALF * M_YD) / m / RAD);
    out.push({ d, pts: Array.from({ length: 25 }, (_, i) => pointAt(from, mid - half + (half * i) / 12, m)) });
  }
  return out;
}
const hav = (a: LL, b: LL): number => { const s = Math.sin(((b[1] - a[1]) * RAD) / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(((b[0] - a[0]) * RAD) / 2) ** 2; return 2 * R * Math.asin(Math.min(1, Math.sqrt(s))); };
