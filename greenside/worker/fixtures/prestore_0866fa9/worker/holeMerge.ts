// Shared, pure geometry + merge logic for crowd-mapped holes (endpoint-derived layouts).
//
// A crowd hole is described by up to two confirmed ENDPOINTS — the tee and the green center — each
// carried with its own confidence/provenance/corroboration/timestamp. From those two points we derive
// a basic playable layout (a straight tee->green reference line, a small synthetic green patch for the
// map, and the straight-line yardage). We deliberately do NOT invent fairways, hazards, green polygons
// or dogleg routing — the reference line is a reference, not a verified route.
//
// The merge is endpoint-aware: a contribution that carries only one endpoint must never erase the other
// endpoint already stored. Verified endpoints are never downgraded; nearby contributions corroborate
// (raise confidence); a stronger non-agreeing contribution replaces; a weaker one is ignored.

const M_PER_LAT = 110540;

export function metersBetween(a: number[], b: number[]): number {
  const mPerLng = 111320 * Math.cos((a[0] * Math.PI) / 180);
  const n = (b[0] - a[0]) * M_PER_LAT, e = (b[1] - a[1]) * mPerLng;
  return Math.hypot(n, e);
}

// A small diamond around the green center so the map can draw a green patch. This is a synthetic patch,
// not a surveyed boundary — callers must not present its front/back as measured green depth.
function greenPatch(c: number[]): number[][] {
  const mPerLng = 111320 * Math.cos((c[0] * Math.PI) / 180);
  const off = (nm: number, em: number) => [c[0] + nm / M_PER_LAT, c[1] + em / mPerLng];
  const r = 11;
  return [off(r, 0), off(0, r), off(-r, 0), off(0, -r)];
}

// (Re)compute the derived layout fields from whatever endpoints the hole currently has.
export function deriveGeom(hole: any): any {
  const tee = Array.isArray(hole.tee) ? hole.tee : null;
  const greenC = Array.isArray(hole.greenC) ? hole.greenC : null;
  hole.tee = tee;
  hole.greenC = greenC;
  hole.green = greenC ? greenPatch(greenC) : null;
  if (tee && greenC) {
    hole.line = [tee, greenC];
    hole.teeToGreenYds = Math.round(metersBetween(tee, greenC) * 1.09361);
  } else {
    hole.line = greenC ? [greenC, greenC] : tee ? [tee, tee] : [];
    hole.teeToGreenYds = 0;
  }
  // How complete this hole is, for callers that distinguish endpoint-derived from detailed geometry.
  hole.derived = true;
  hole.endpoints = { tee: !!tee, green: !!greenC };
  return hole;
}

export type MergeOpts = { hasTee: boolean; hasGreen: boolean; teeConf: number; greenConf: number; now: number };

// Merge a contribution (which confirms one or both endpoints) into the existing stored hole (or null).
// Returns the merged hole and whether anything changed. Never erases an endpoint the contribution omits.
export function mergeHole(ex: any, incoming: any, opts: MergeOpts): { hole: any; changed: boolean } {
  const { hasTee, hasGreen, teeConf, greenConf, now } = opts;
  if (!ex) {
    const h: any = {
      ref: incoming.ref, par: incoming.par ?? null, fairways: [], rough: [], tees: [], hazards: [], _prov: "crowd",
      tee: hasTee && Array.isArray(incoming.tee) ? incoming.tee : null,
      greenC: hasGreen && Array.isArray(incoming.greenC) ? incoming.greenC : null,
      _teeConf: hasTee ? teeConf : undefined, _greenConf: hasGreen ? greenConf : undefined,
      _teeProv: hasTee ? "crowd" : undefined, _greenProv: hasGreen ? "crowd" : undefined,
      _teeCorr: hasTee ? 1 : undefined, _greenCorr: hasGreen ? 1 : undefined,
      _teeAt: hasTee ? now : undefined, _greenAt: hasGreen ? now : undefined,
    };
    return { hole: deriveGeom(h), changed: hasTee || hasGreen };
  }
  const h: any = { ...ex };
  let changed = false;
  const apply = (key: "tee" | "green", coord: number[], conf: number) => {
    if (!Array.isArray(coord)) return;
    const coordKey = key === "green" ? "greenC" : "tee";
    const kConf = `_${key}Conf`, kProv = `_${key}Prov`, kCorr = `_${key}Corr`, kAt = `_${key}At`;
    const exCoord = Array.isArray(h[coordKey]) ? h[coordKey] : null;
    const exConf = Number.isFinite(h[kConf]) ? Number(h[kConf]) : (Number.isFinite(h._conf) ? Number(h._conf) : 0.7);
    const exProv = h[kProv] || h._prov || "crowd";
    if (exProv === "verified") return; // never downgrade a verified endpoint
    if (exCoord && metersBetween(exCoord, coord) < 12) {
      // Agreement — corroborate and nudge confidence up, keep the existing coordinate.
      h[kConf] = Math.min(0.95, Math.max(exConf, conf) + 0.1);
      h[kCorr] = (Number(h[kCorr]) || 1) + 1;
      h[kAt] = now; changed = true;
    } else if (conf >= exConf || !exCoord) {
      // Stronger (or first) placement replaces this endpoint; the other endpoint is untouched.
      h[coordKey] = coord;
      h[kConf] = conf; h[kProv] = "crowd"; h[kCorr] = 1; h[kAt] = now; changed = true;
    }
    // else: weaker, non-agreeing — ignored.
  };
  if (hasGreen && Array.isArray(incoming.greenC)) apply("green", incoming.greenC, greenConf);
  if (hasTee && Array.isArray(incoming.tee)) apply("tee", incoming.tee, teeConf);
  return { hole: deriveGeom(h), changed };
}
