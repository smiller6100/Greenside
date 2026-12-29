// B4 and B8 on the map, only while the golfer asks for them: where 8 of 10 of their own shots with the suggested club finish, and
// the reach and clear distance of the next few hazards. Drawn from the same view the caddie's sheet reads; it takes no taps.
import { useEffect, useMemo } from "react";
import maplibregl from "maplibre-gl";
import { X } from "lucide-react";
import { hazardList, spreadShape, type LL } from "../../lib/caddie";
import { dispDist } from "../../lib/prefs";
import type { CaddieView, OnMap } from "./Caddie";

const SRC = "cad-spread", SHOWN = 8, flip = ([a, b]: LL): [number, number] => [b, a];
const shapeOf = (v: CaddieView) => (v.shots?.level === "reliable" && v.pick ? spreadShape(v.line.from, v.line.aim, v.shots, v.pick.k) : null);

export default function CaddieLayer({ map, v, show }: { map: maplibregl.Map | null; v: CaddieView; show: OnMap }) {
  const l = v.line, sig = JSON.stringify([l.from, l.aim, l.landing, l.green, v.pick?.club.id, v.pick?.k, v.shots?.p10, v.shots?.p90, v.shots?.side?.p10, v.shots?.side?.p90, v.shots?.level]);
  const shape = useMemo(() => (show.spread ? shapeOf(v) : null), [show.spread, sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const haz = useMemo(() => (show.hazards ? hazardList(l.from, l.aim, l.hole, l.green, l.landing).slice(0, SHOWN) : []), [show.hazards, sig, l.hole]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!map || !shape) return; const line = (p: LL[]) => ({ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: p.map(flip) } });
    const ring = [...shape.near, ...[...shape.far].reverse(), shape.near[0]], features: any[] = shape.sides ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring.map(flip)] } }, line(ring)] : [line(shape.near), line(shape.far)];
    try {
      map.addSource(SRC, { type: "geojson", data: { type: "FeatureCollection", features } as any });
      map.addLayer({ id: SRC + "-f", type: "fill", source: SRC, filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#ffffff", "fill-opacity": 0.26 } });
      map.addLayer({ id: SRC + "-l", type: "line", source: SRC, filter: ["==", ["geometry-type"], "LineString"], layout: { "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": 2.5 } });
    } catch { /* the map is being replaced */ }
    return () => { try { for (const id of ["-f", "-l"]) if (map.getLayer(SRC + id)) map.removeLayer(SRC + id); if (map.getSource(SRC)) map.removeSource(SRC); } catch { /* the map is gone */ } };
  }, [map, shape]);
  useEffect(() => {
    if (!map) return; const marks = haz.map((h) => {
      const el = document.createElement("div"); el.className = `hz-tag ${h.kind}`; el.setAttribute("aria-hidden", "true"); const a = document.createElement("b"), b = document.createElement("span"); a.textContent = h.reach ? String(dispDist(h.reach)) : "In"; b.textContent = String(dispDist(h.clear)); el.appendChild(a); el.appendChild(b);
      return new maplibregl.Marker({ element: el, anchor: h.side === "left" ? "right" : "left" }).setLngLat(flip([(h.near[0] + h.far[0]) / 2, (h.near[1] + h.far[1]) / 2])).addTo(map);
    });
    // A label never lies over another or under a panel: it moves to the other side of its hazard, and if there is no room there either it waits
    // until the golfer zooms in. The nearest hazard goes first.
    const root = map.getContainer().closest(".holemap-wrap"), tidy = () => {
      const kept = [".glmap-panel", ".glmap-tot", ".glmap-top"].flatMap((c) => { const e = root?.querySelector(c); return e ? [e.getBoundingClientRect()] : []; }), hit = (r: DOMRect) => kept.some((k) => r.left < k.right + 2 && r.right > k.left - 2 && r.top < k.bottom + 2 && r.bottom > k.top - 2);
      marks.forEach((m, i) => { const e = m.getElement() as HTMLElement, left = haz[i].side === "left", w = e.offsetWidth + 8; e.style.visibility = ""; m.setOffset([0, 0]); if (hit(e.getBoundingClientRect())) m.setOffset([left ? w : -w, 0]); const r = e.getBoundingClientRect(); if (hit(r)) e.style.visibility = "hidden"; else kept.push(r); });
    };
    tidy(); map.on("moveend", tidy);
    return () => { map.off("moveend", tidy); for (const m of marks) m.remove(); };
  }, [map, haz]);
  return null;
}

/** What is drawn, in one line above the score bar, and the way to put it away. */
export function CaddieLegend({ v, show, onHide }: { v: CaddieView; show: OnMap; onHide: () => void }) {
  const s = show.spread ? shapeOf(v) : null; if (!s && !show.hazards) return null;
  return (
    <div className="cad-legend" data-testid="caddie-legend">
      <span>
        {s && <span data-testid="spread-legend"><b>{v.pick!.club.name} {dispDist(s.lo)} to {dispDist(s.hi)}</b> {Math.abs(v.pick!.k - 1) < 0.005 ? "8 of 10 finish here" : "8 of 10, adjusted for today"}{s.sides ? "" : ". Distance only"}</span>}
        {show.hazards && <span data-testid="hazard-legend"><b>Reach</b> and clear, {v.line.gps && v.line.fresh ? "from you" : "approx."}</span>}
      </span>
      <button aria-label="Hide from the map" onClick={onHide}><X size={16} /></button>
    </div>
  );
}
