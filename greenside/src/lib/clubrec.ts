// B5 — personalized club recommendation (pure, deterministic, no AI/service). Given the golfer's configured
// clubs (with golfer-entered carry distances) and a target distance, pick the club whose carry best covers
// the shot, with an alternative and clear guidance at the extremes. Never recommends a putter from distance
// alone; never fabricates a distance.
import type { Club } from "./bag";

export type RecKind = "club" | "beyond" | "partial" | "none";
export type ClubRec = {
  kind: RecKind;
  club: Club | null;        // the suggested club
  alt: Club | null;         // optional alternative (next longer/shorter)
  targetYds: number;        // the distance the recommendation is for
  carryYds: number | null;  // the suggested club's configured carry
  note: string;             // human explanation (beyond-longest, partial, etc.)
};

// Full-swing clubs only, with a usable carry, longest→shortest.
function playable(bag: Club[]): Club[] {
  return (bag || [])
    .filter((c) => c && c.type !== "putter" && c.carry != null && Number.isFinite(Number(c.carry)) && Number(c.carry) > 0)
    .sort((a, b) => Number(b.carry) - Number(a.carry));
}

export function recommendClub(bag: Club[], targetYds: number): ClubRec {
  const t = Math.round(Number(targetYds));
  const clubs = playable(bag);
  const base: ClubRec = { kind: "none", club: null, alt: null, targetYds: t, carryYds: null, note: "" };
  if (!Number.isFinite(t) || t <= 0) return { ...base, note: "No target distance yet." };
  if (!clubs.length) return { ...base, note: "Add clubs with carry distances in My Bag to get a suggestion." };

  const longest = clubs[0], shortest = clubs[clubs.length - 1];
  // Beyond the longest club: never pretend a club reaches it.
  if (t > Number(longest.carry)) {
    return { kind: "beyond", club: longest, alt: null, targetYds: t, carryYds: Number(longest.carry),
      note: `Past your longest club — ${longest.name} carries ~${Number(longest.carry)} yds. Consider laying up to a comfortable number.` };
  }
  // Shorter than a full shortest full-swing club: a partial/finesse shot, not a full swing.
  if (t < Number(shortest.carry)) {
    return { kind: "partial", club: shortest, alt: null, targetYds: t, carryYds: Number(shortest.carry),
      note: `Less than a full ${shortest.name} (~${Number(shortest.carry)} yds) — a partial or finesse shot.` };
  }
  // Otherwise pick the club whose carry is closest to the target; tie-breaks to the LONGER club (easier to
  // swing smooth than to force). The alternative is the neighbour on the other side of the target.
  let best = clubs[0], bestD = Infinity;
  for (const c of clubs) { const d = Math.abs(Number(c.carry) - t); if (d < bestD || (d === bestD && Number(c.carry) > Number(best.carry))) { bestD = d; best = c; } }
  const idx = clubs.indexOf(best);
  const longer = clubs[idx - 1] || null;   // next longer carry
  const shorter = clubs[idx + 1] || null;  // next shorter carry
  // Alternative = whichever neighbour sits on the opposite side of the target from `best`.
  const alt = Number(best.carry) >= t ? (shorter || longer) : (longer || shorter);
  return { kind: "club", club: best, alt, targetYds: t, carryYds: Number(best.carry),
    note: `${best.name} — carries ~${Number(best.carry)} yds${alt ? `; or ${alt.name}` : ""}.` };
}

// ---- Plays-like distance (opt-in; never fabricated) ---------------------------------------------------
// Adjust a raw distance for conditions, but ONLY from data actually supplied. Temperature uses the common
// ~1.7% per 10°F from a 70°F baseline; wind uses the component along the shot bearing (headwind plays
// longer, tailwind shorter) at a conservative ~0.8 yd per mph per 100 yds of carry. Elevation is applied
// only if an explicit delta is given (we do NOT infer per-shot elevation). Returns raw unchanged when no
// reliable inputs are present — the caller always keeps raw visible.
export type PlaysLikeInputs = { tempF?: number | null; windMph?: number | null; windDeg?: number | null; shotBearing?: number | null; elevationDeltaFt?: number | null };
export function playsLikeYds(rawYds: number, c: PlaysLikeInputs): { yds: number; applied: string[] } {
  const applied: string[] = [];
  let y = Number(rawYds);
  if (!Number.isFinite(y) || y <= 0) return { yds: Math.round(Number(rawYds) || 0), applied };
  if (c.tempF != null && Number.isFinite(Number(c.tempF))) {
    const adj = y * (0.017 * ((70 - Number(c.tempF)) / 10)); // colder => plays longer
    if (Math.abs(adj) >= 1) { y += adj; applied.push("temp"); }
  }
  if (c.windMph != null && c.windDeg != null && c.shotBearing != null &&
      Number.isFinite(Number(c.windMph)) && Number.isFinite(Number(c.windDeg)) && Number.isFinite(Number(c.shotBearing)) && Number(c.windMph) > 0) {
    // Component of wind ALONG the shot. windDeg is the direction the wind blows FROM (meteorological);
    // a headwind is wind coming from the target direction. headComponent > 0 => headwind.
    const rel = ((Number(c.windDeg) - Number(c.shotBearing)) * Math.PI) / 180;
    const head = Math.cos(rel) * Number(c.windMph); // + = headwind, - = tailwind
    const adj = head * 0.8 * (y / 100);
    if (Math.abs(adj) >= 1) { y += adj; applied.push(head >= 0 ? "headwind" : "tailwind"); }
  }
  if (c.elevationDeltaFt != null && Number.isFinite(Number(c.elevationDeltaFt)) && Number(c.elevationDeltaFt) !== 0) {
    y += Number(c.elevationDeltaFt) * 0.3; // ~1 yd per ~3 ft of elevation change
    applied.push("elevation");
  }
  return { yds: Math.round(y), applied };
}

// A measured GPS shot displacement is NOT automatically a carry distance (it includes roll, and may be a
// mishit). This computes the displacement for the data model, flagged as measured-not-carry; the golfer
// decides whether to treat it as representative. Never overwrites a golfer-entered carry.
export function shotDisplacementYds(fromLatLon: [number, number], toLatLon: [number, number]): number {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (toLatLon[0] - fromLatLon[0]) * toR, dLon = (toLatLon[1] - fromLatLon[1]) * toR;
  const la1 = fromLatLon[0] * toR, la2 = toLatLon[0] * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(x))) * 1.0936133);
}
