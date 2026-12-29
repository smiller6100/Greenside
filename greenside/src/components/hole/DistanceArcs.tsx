// Distance arcs on the hole (off until the golfer turns them on in the hole's settings). It listens to the position the hole already has and to the
// map's own movements: nothing is asked of the network or of GPS. An arc is drawn only where its number can be read; a control, a hazard's label, the
// target and the golfer always come first.
import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import { arcsTo, type LL } from "../../lib/distanceArcs";
import { getDistUnit } from "../../lib/prefs";
import { hits, taken } from "./overlayRoom";

const SRC = "arcs", TRY = [24, 0, 21, 3, 17, 7]; // the right end first, then the left, then further in
export default function DistanceArcs({ map, from, green, line, approx, target, busy }: { map: maplibregl.Map; from: LL | null; green: LL | null; line?: [number, number][]; /** measured from the mapped tee, or from a position that is not current or not accurate */ approx: boolean; target: LL | null; /** what else is drawn on the map */ busy: string }) {
  const now = useRef({ from, green, line, approx }); now.current = { from, green, line, approx };
  const again = useRef<() => void>(() => {});
  useEffect(() => {
    let raf = 0; const pool: maplibregl.Marker[] = [], canvas = map.getContainer();
    try {
      map.addSource(SRC, { type: "geojson", data: { type: "FeatureCollection", features: [] } }); const under = map.getLayer("aim") ? "aim" : undefined;
      map.addLayer({ id: SRC + "-c", type: "line", source: SRC, layout: { "line-cap": "round" }, paint: { "line-color": "#0a0d11", "line-width": 3.5, "line-opacity": 0.22 } }, under);
      map.addLayer({ id: SRC + "-l", type: "line", source: SRC, layout: { "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": 1.4, "line-opacity": 0.62 } }, under);
    } catch { /* the map is being replaced */ }
    const draw = () => {
      const { from: o, green: g, line: l, approx: a } = now.current, src = map.getSource(SRC) as maplibregl.GeoJSONSource | undefined; if (!src) return;
      const box = canvas.getBoundingClientRect(), arcs = o && g && box.width > 20 ? arcsTo(o, g, l, map.getZoom(), getDistUnit()) : [], kept = taken(canvas, true), shown: LL[][] = [];
      let n = 0; for (const arc of arcs) {
        const m = pool[n] || (() => { const el = document.createElement("div"); el.className = "arc-tag"; el.setAttribute("aria-hidden", "true"); return (pool[n] = new maplibregl.Marker({ element: el }).setLngLat(arc.pts[0]).addTo(map)); })();
        const el = m.getElement() as HTMLElement; el.textContent = (a ? "\u2248" : "") + arc.d; const w = el.offsetWidth / 2, h = el.offsetHeight / 2;
        const at = TRY.map((i) => arc.pts[i]).find((p) => { const q = map.project(p), x = box.left + q.x, y = box.top + q.y, r = { left: x - w, right: x + w, top: y - h, bottom: y + h }; if (r.left < box.left + 4 || r.right > box.right - 4 || r.top < box.top || r.bottom > box.bottom || hits(r, kept)) return false; kept.push(r); return true; });
        if (!at) continue; m.setLngLat(at); el.dataset.d = String(arc.d); shown.push(arc.pts); n++;
      }
      while (pool.length > n) pool.pop()!.remove();
      src.setData({ type: "FeatureCollection", features: shown.map((c) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: c } })) });
      canvas.dataset.arcs = String(n);
    };
    const soon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); }; again.current = soon; // after the hazards have taken their places
    soon(); map.on("moveend", soon); map.on("resize", soon);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(soon), root = canvas.closest(".holemap-wrap"); if (ro && root) root.querySelectorAll(".glmap-panel, .glmap-tot, .glmap-top, .glmap-tray, .glmap-dock").forEach((e) => ro.observe(e));
    return () => {
      cancelAnimationFrame(raf); again.current = () => {}; ro?.disconnect(); map.off("moveend", soon); map.off("resize", soon); pool.forEach((m) => m.remove()); delete canvas.dataset.arcs;
      try { for (const id of ["-c", "-l"]) if (map.getLayer(SRC + id)) map.removeLayer(SRC + id); if (map.getSource(SRC)) map.removeSource(SRC); } catch { /* the map is gone */ }
    };
  }, [map]);
  useEffect(() => { again.current(); }, [from?.[0], from?.[1], green?.[0], green?.[1], line, approx, target?.[0], target?.[1], busy]);
  return null;
}
