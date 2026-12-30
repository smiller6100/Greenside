// The hazards a hole diagram can draw. A hazard built from OpenStreetMap carries its outline and a centre point; one
// drawn in the mapping workspace carries the outline only. The diagram labels each hazard at its centre, so the centre
// is worked out from the outline when it is not given, and anything without a drawable outline is left out (the
// diagram used to stop with an error on the first hazard that had no centre: every workspace-drawn course).
const pt = (p: unknown): p is number[] => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
export type DiagramHazard = { kind: string; poly: number[][]; /** islands */ holes?: number[][][]; c: number[] };
export function diagramHazards(list: unknown): DiagramHazard[] {
  if (!Array.isArray(list)) return [];
  const out: DiagramHazard[] = [];
  for (const h of list as any[]) {
    if (!h || typeof h.kind !== "string" || !Array.isArray(h.poly)) continue;
    const poly = (h.poly as unknown[]).filter(pt);
    if (poly.length < 3) continue;
    const c = pt(h.c) ? [h.c[0], h.c[1]] : [poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length];
    const holes = (Array.isArray(h.holes) ? h.holes : []).filter((r: any) => Array.isArray(r) && r.length >= 3 && r.every(pt));
    out.push({ kind: h.kind, poly, ...(holes.length ? { holes } : {}), c });
  }
  return out;
}
