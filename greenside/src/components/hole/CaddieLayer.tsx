// B4 and B8 on the map, only while the golfer asks for them: the typical range of their own shots with the suggested club, and the reach and clear
// distance of the next few hazards, each with a dot on the two points of its mapped outline that were measured. Drawn from the same view the caddie's sheet reads; it takes no taps.
import { useEffect, useMemo } from "react";
import maplibregl from "maplibre-gl";
import { X } from "lucide-react";
import { hazardList, spreadShape, type LL } from "../../lib/caddie";
import { dispDist } from "../../lib/prefs";
import type { CaddieView, OnMap } from "./Caddie";
import { hits, rectOf, taken, type Rect } from "./overlayRoom";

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
    if (!map) return; try {
      map.addSource("hz-edge", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "hz-edge", type: "circle", source: "hz-edge", paint: { "circle-radius": 3, "circle-color": "#ffffff", "circle-stroke-color": "#0a0d11", "circle-stroke-width": 1 } });
    } catch { /* the map is being replaced */ }
    const marks = haz.map((h) => {
      const el = document.createElement("div"); el.className = `hz-tag ${h.kind}`; el.setAttribute("aria-hidden", "true"); const a = document.createElement("b"), b = document.createElement("span"); a.textContent = h.reach ? String(dispDist(h.reach)) : "In"; b.textContent = String(dispDist(h.clear)); el.appendChild(a); el.appendChild(b);
      return new maplibregl.Marker({ element: el, anchor: h.side === "left" ? "right" : "left" }).setLngLat(flip(h.reach ? h.near : h.far)).addTo(map); // beside the edge its first number is measured to
    });
    // A label never lies over another, the target or a control: it moves to the other side of its hazard, and if there is no room there either it waits
    // until the golfer zooms in. The nearest hazard goes first.
    const canvas = map.getContainer(), tidy = () => {
      const kept = taken(canvas, false), box = canvas.getBoundingClientRect(), dots: (typeof haz)[number][] = [], bad = (r: Rect) => r.left < box.left + 2 || r.right > box.right - 2 || r.top < box.top || r.bottom > box.bottom || hits(r, kept, 2);
      marks.forEach((m, i) => { const e = m.getElement() as HTMLElement, left = haz[i].side === "left", w = e.offsetWidth + 8; e.style.visibility = ""; m.setOffset([0, 0]); if (bad(rectOf(e))) m.setOffset([left ? w : -w, 0]); const r = rectOf(e); if (bad(r)) e.style.visibility = "hidden"; else { kept.push(r); dots.push(haz[i]); } });
      // the measured points of the labels that show, and of no others
      (map.getSource("hz-edge") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: dots.flatMap((h) => [...(h.reach ? [h.near] : []), h.far].map((p) => ({ type: "Feature" as const, properties: {}, geometry: { type: "Point" as const, coordinates: flip(p) } }))) });
    };
    tidy(); map.on("moveend", tidy); const side = canvas.closest(".holemap-wrap")?.querySelector(".glmap-left"), ro = side && typeof ResizeObserver !== "undefined" ? new ResizeObserver(tidy) : null; if (side) ro?.observe(side); // Track Shot opened or put away
    return () => { ro?.disconnect(); map.off("moveend", tidy); for (const m of marks) m.remove(); try { if (map.getLayer("hz-edge")) map.removeLayer("hz-edge"); if (map.getSource("hz-edge")) map.removeSource("hz-edge"); } catch { /* the map is gone */ } };
  }, [map, haz]);
  return null;
}

/** What is drawn, as the last lines of the distance panel (never a bar across the tee), and the way to put it away. */
export function CaddieLegend({ v, show, onHide }: { v: CaddieView; show: OnMap; onHide: () => void }) {
  const s = show.spread ? shapeOf(v) : null; if (!s && !show.hazards) return null; const near = v.line.gps && v.line.fresh;
  return (
    <div className="cad-legend" data-testid="caddie-legend">
      <span>
        {s && <span data-testid="spread-legend"><b>{dispDist(s.lo)}{"\u2013"}{dispDist(s.hi)}</b> <span className="sr-only">{v.pick!.club.name}, </span>{s.sides ? "Typical shot range" : "Typical distance"}{Math.abs(v.pick!.k - 1) < 0.005 ? "" : ", est. for today"}</span>}
        {show.hazards && <span data-testid="hazard-legend"><b>Reach</b> and clear{near ? "" : ", approx."}</span>}
      </span>
      <button aria-label="Hide from the map" onClick={onHide}><X size={16} /></button>
    </div>
  );
}
