import { useEffect, useMemo, useRef, useState } from "react";
import { spread } from "../../lib/spread";
import type { DisplayHole, LL } from "../../lib/courseDisplay";

// DISPLAY-B — the whole course as a drawing (no map tiles, no provider request): fairways, greens, tees, bunkers,
// water and hole numbers, framed to the space it is given, with the live groups drawn over it. Pure presentation:
// the holes come from /api/org/:id/course-map (the shared-map path), the markers from the public display payload
// (tracking number + hole + pace). A marker is placed ON ITS HOLE, not at a coordinate: the display never receives
// one. Pace is shown twice: by colour and by the marker's shape.
export type MapMarker = { no: number; hole: number; status: string; pace?: string };
// GAP3 — STAFF ONLY (Course Management, Live Course): a group or golfer at a position the signed-in staff member is
// already authorised to see. Never passed by a public display: those get `markers` (a tracking number on a hole).
export type MapDot = { key: string; label: string; lat: number; lng: number; color: string; fresh?: boolean; estimated?: boolean; hole?: number; title?: string; alert?: boolean };
type P = { x: number; y: number };

const shapeOf = (status: string): "circle" | "diamond" | "alert" | "ring" =>
  status === "onpace" || status === "ahead" ? "circle" : status === "behind" ? "diamond" : status === "wellbehind" ? "alert" : "ring";
export const MARKER_CUE: { status: string; label: string }[] = [
  { status: "onpace", label: "On pace" }, { status: "behind", label: "Behind" }, { status: "wellbehind", label: "Well behind" }, { status: "unknown", label: "Pace not known" },
];

export function MarkerGlyph({ status, r, x = 0, y = 0 }: { status: string; r: number; x?: number; y?: number }) {
  const s = shapeOf(status);
  if (s === "circle") return <circle cx={x} cy={y} r={r} className="dsp-mk-body" />;
  if (s === "ring") return <circle cx={x} cy={y} r={r} className="dsp-mk-body dsp-mk-hollow" />;
  const d = r * 1.22;
  const pts = `${x},${y - d} ${x + d},${y} ${x},${y + d} ${x - d},${y}`;
  return <>{s === "alert" && <polygon points={`${x},${y - d * 1.3} ${x + d * 1.3},${y} ${x},${y + d * 1.3} ${x - d * 1.3},${y}`} className="dsp-mk-halo" />}<polygon points={pts} className="dsp-mk-body" /></>;
}

function along(line: P[], f: number): P {
  if (line.length === 1) return line[0];
  const seg = line.slice(1).map((p, i) => Math.hypot(p.x - line[i].x, p.y - line[i].y));
  const total = seg.reduce((a, b) => a + b, 0) || 1; let want = total * f;
  for (let i = 0; i < seg.length; i++) { if (want <= seg[i] || i === seg.length - 1) { const t = seg[i] ? Math.min(1, want / seg[i]) : 0; return { x: line[i].x + (line[i + 1].x - line[i].x) * t, y: line[i].y + (line[i + 1].y - line[i].y) * t }; } want -= seg[i]; }
  return line[line.length - 1];
}

export default function CourseBoardMap({ holes, markers, label, dots, selected, onPick }: { holes: DisplayHole[]; markers: MapMarker[]; label: string; dots?: MapDot[]; selected?: string | null; onPick?: (key: string) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const read = () => { const r = el.getBoundingClientRect(); setBox((b) => (Math.abs(b.w - r.width) < 1 && Math.abs(b.h - r.height) < 1 ? b : { w: Math.round(r.width), h: Math.round(r.height) })); };
    read();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(read) : null; ro?.observe(el);
    window.addEventListener("resize", read);
    return () => { ro?.disconnect(); window.removeEventListener("resize", read); };
  }, []);

  const view = useMemo(() => {
    const { w, h } = box; if (w < 40 || h < 40 || !holes.length) return null;
    // the frame is the HOLES (lines, greens, tees); water far outside them does not shrink the course
    const core: LL[] = holes.flatMap((x) => [...x.line, ...(x.green ? [x.green] : []), ...x.greenPoly, ...x.tees.flat()]);
    if (!core.length) return null;
    const lat0 = core.reduce((a, p) => a + p[0], 0) / core.length, lng0 = core.reduce((a, p) => a + p[1], 0) / core.length;
    const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110540;
    const m = (p: LL): P => ({ x: (p[1] - lng0) * kx, y: -(p[0] - lat0) * ky }); // metres, north up
    const u = Math.max(12.5, Math.min(56, Math.min(w, h) / 34)); // the type / marker unit for this screen
    const pad = u * 1.9;
    const fit = (rot: boolean) => {
      const q = core.map(m).map((p) => (rot ? { x: -p.y, y: p.x } : p)); // rot: north to the right
      const xs = q.map((p) => p.x), ys = q.map((p) => p.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const s = Math.min((w - 2 * pad) / Math.max(1, x1 - x0), (h - 2 * pad) / Math.max(1, y1 - y0));
      return { rot, s, x0, x1, y0, y1 };
    };
    const a = fit(false), b = fit(true);
    const f = b.s > a.s * 1.2 ? b : a; // turn the course a quarter only when it is clearly larger that way
    const ox = (w - (f.x1 - f.x0) * f.s) / 2, oy = (h - (f.y1 - f.y0) * f.s) / 2;
    const T = (p: LL): P => { const q0 = m(p), q = f.rot ? { x: -q0.y, y: q0.x } : q0; return { x: ox + (q.x - f.x0) * f.s, y: oy + (q.y - f.y0) * f.s }; };
    return { T, u, rot: f.rot, w, h };
  }, [box, holes]);

  const placed = useMemo(() => {
    if (!view) return []; const r = view.u * 0.8;
    const out = (dots || []).filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lng)).map((d) => { const at = view.T([d.lat, d.lng]); return { d, at, p: { ...at } }; })
      // a position off this course's drawing (another course, a bad fix) is not pinned to its edge: it is left out
      .filter(({ at }) => at.x >= -r && at.y >= -r && at.x <= view.w + r && at.y <= view.h + r);
    return onPick ? spread(out, view.w, view.h) : out;
  }, [view, dots, !!onPick]);

  const path = (poly: LL[], T: (p: LL) => P) => poly.map((p, i) => { const q = T(p); return `${i ? "L" : "M"}${q.x.toFixed(1)} ${q.y.toFixed(1)}`; }).join(" ") + " Z";
  const byHole = new Map<number, MapMarker[]>(); for (const k of markers) { const l = byHole.get(k.hole) || []; l.push(k); byHole.set(k.hole, l); }

  return (
    <div className="dsp-map" ref={wrap} data-testid="dsp-map" data-holes={holes.length} data-rot={view?.rot ? "1" : "0"}>
      {view && (
        <svg width={view.w} height={view.h} viewBox={`0 0 ${view.w} ${view.h}`} role={onPick ? "group" : "img"} aria-label={label}>
          <g className="dsp-water dsp-lakes">{holes.flatMap((h) => (h.lakes || []).map((l, i) => <path key={`k${h.n}-${i}`} fillRule="evenodd" d={l.map((p) => path(p, view.T)).join(" ")} />))}</g>
          <g className="dsp-water">{holes.flatMap((h) => h.water.map((p, i) => <path key={`w${h.n}-${i}`} d={path(p, view.T)} />))}</g>
          <g className="dsp-fw">{holes.flatMap((h) => h.fairways.map((p, i) => <path key={`f${h.n}-${i}`} d={path(p, view.T)} />))}</g>
          {holes.map((h) => { const l = h.line.map(view.T); return l.length >= 2 ? <polyline key={`l${h.n}`} className="dsp-line" points={l.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")} strokeWidth={Math.max(1.5, view.u * 0.1)} strokeDasharray={`${(view.u * 0.34).toFixed(1)} ${(view.u * 0.3).toFixed(1)}`} /> : null; })}
          <g className="dsp-bunker">{holes.flatMap((h) => h.bunkers.map((p, i) => <path key={`b${h.n}-${i}`} d={path(p, view.T)} />))}</g>
          <g className="dsp-tee">{holes.flatMap((h) => h.tees.map((p, i) => <path key={`t${h.n}-${i}`} d={path(p, view.T)} />))}</g>
          {holes.map((h) => {
            const g = h.green ? view.T(h.green) : h.line.length ? view.T(h.line[h.line.length - 1]) : null;
            return <g key={`g${h.n}`} className="dsp-green" data-green={h.n}>
              {h.greenPoly.length >= 3 ? <path d={path(h.greenPoly, view.T)} /> : null}
              {g && <circle cx={g.x} cy={g.y} r={Math.max(3, view.u * (h.greenPoly.length >= 3 ? 0.16 : 0.36))} className={h.greenPoly.length >= 3 ? "dsp-pin" : undefined} />}
            </g>;
          })}
          {holes.map((h) => {
            const a = h.line.length ? view.T(h.line[0]) : h.tee ? view.T(h.tee) : h.green ? view.T(h.green) : null; if (!a) return null;
            return <g key={`n${h.n}`} className="dsp-hn" data-hole={h.n} transform={`translate(${a.x.toFixed(1)} ${a.y.toFixed(1)})`}>
              <circle r={view.u * 0.66} /><text y={view.u * 0.25} fontSize={view.u * 0.72} textAnchor="middle">{h.n}</text>
            </g>;
          })}
          {holes.flatMap((h) => {
            const here = byHole.get(h.n) || []; if (!here.length) return [];
            const l = (h.line.length >= 2 ? h.line : h.green ? [h.green] : []).map(view.T); if (!l.length) return [];
            const r = view.u * 0.98, n = here.length;
            // Several groups on one hole: spread along the hole; on a hole too short for that, in a row through its
            // middle with a fixed gap, so no marker hides another.
            const len = l.slice(1).reduce((acc, q, i) => acc + Math.hypot(q.x - l[i].x, q.y - l[i].y), 0);
            const gap = r * 2.9, fits = n > 1 && (len * 0.5) / (n - 1) >= gap;
            const mid = along(l, 0.55), dx = l[l.length - 1].x - l[0].x, dy = l[l.length - 1].y - l[0].y, dl = Math.hypot(dx, dy) || 1;
            return here.map((k, i) => {
              const p = n === 1 ? mid : fits ? along(l, 0.3 + (0.5 * i) / (n - 1)) : { x: mid.x + (dx / dl) * gap * (i - (n - 1) / 2), y: mid.y + (dy / dl) * gap * (i - (n - 1) / 2) };
              return <g key={`m${k.no}`} className={`dsp-mk pz-${k.status}`} data-marker={k.no} data-hole={h.n} data-status={k.status} data-shape={shapeOf(k.status)} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`}>
                <title>{`Group ${k.no}, hole ${h.n}${k.pace ? `, ${k.pace}` : ""}`}</title>
                <MarkerGlyph status={k.status} r={r} />
                <text y={view.u * 0.24} fontSize={view.u * 0.7} textAnchor="middle">{k.no}</text>
              </g>;
            });
          })}
          {placed.map(({ d, at, p }) => Math.hypot(at.x - p.x, at.y - p.y) > view.u * 0.8 && <g key={`a${d.key}`} aria-hidden="true"><line className="dsp-dot-lead" x1={p.x} y1={p.y} x2={at.x} y2={at.y} /><circle className="dsp-dot-at" cx={at.x} cy={at.y} r={3} /></g>)}
          {placed.map(({ d, p }) => {
            const r = view.u * 0.8;
            const state = d.estimated ? "est" : d.fresh === false ? "stale" : "live";
            return <g key={`d${d.key}`} className={`dsp-dot dsp-dot-${state}${selected === d.key ? " sel" : ""}`} data-dot={d.key} data-state={state} data-hole={d.hole ?? ""} data-alert={d.alert ? "1" : undefined} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`}
              {...(onPick ? { role: "button", tabIndex: 0, "aria-label": d.title || d.label, "aria-pressed": selected === d.key, onClick: () => onPick(d.key), onKeyDown: (e: any) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(d.key); } } } : {})}>
              {d.title && <title>{d.title}</title>}{onPick && <circle r={Math.max(r, 22)} className="dsp-dot-hit" />}
              {d.alert && <circle r={r * 1.34} className="dsp-dot-alert" style={{ stroke: d.color }} />}
              {selected === d.key && <circle r={r * 1.5} className="dsp-dot-ring" />}
              <circle r={r} fill={d.color} />
              <text y={view.u * 0.22} fontSize={view.u * 0.62} textAnchor="middle">{d.label}</text>
            </g>;
          })}
          <g className="dsp-north" transform={`translate(${view.w - view.u * 1.5} ${view.u * 1.6}) rotate(${view.rot ? 90 : 0})`} aria-hidden="true">
            <path d={`M0 ${-view.u * 0.7} L${view.u * 0.36} ${view.u * 0.5} L0 ${view.u * 0.22} L${-view.u * 0.36} ${view.u * 0.5} Z`} />
          </g>
        </svg>
      )}
    </div>
  );
}
