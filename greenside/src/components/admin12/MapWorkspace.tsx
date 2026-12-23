// P12 §3 — the full-screen course mapping workspace (Course Data Admin -> a course -> Map). One editor for ANY catalog
// course and layout:
//   - imagery under the vectors (pan, zoom, rotate, pinch; "hole up" orientation); whole-course and single-hole views;
//   - the saved map, the OpenStreetMap courses drawn at the facility (each judged against the scorecard), and hand
//     mapping from nothing;
//   - per hole: tee, green centre, centerline, green outline, tee boxes, fairways, bunkers, water — points dragged,
//     vertices added / removed, shapes drawn and deleted; a measuring tape;
//   - hole NUMBERS reassigned or swapped in one tap (the Greywalls class of fault), with the suggested numbering one
//     click away;
//   - the scorecard beside the mapped distances, re-judged live as the draft changes;
//   - draft -> review changes (server preview) -> save (reason; evidence on a verified map) -> verify. Undo / redo.
// Server rules are unchanged and enforced there: version check, reason, evidence, audit, verified-map protection.
// Imagery: Esri World Imagery tiles, displayed with attribution and never stored (same terms as the hole view).
import { useEffect, useMemo, useRef, useState } from "react";
import { Undo2, Redo2, Plus, Minus, RotateCcw, RotateCw, Compass, Maximize2, Ruler, MousePointer2, Flag, CircleDot, Spline, Pentagon, Trash2, Check, X, RefreshCw, Layers, ArrowUp } from "lucide-react";
import { askText, askConfirm } from "../ui/ask9";
import { assocReport, measureHole, geoYards, bearingDeg, type CardHole } from "../../lib/holeAssoc";

type Pt = [number, number];
type Hz = { kind: "bunker" | "water"; poly: Pt[] };
type DHole = { uid: string; o: number | null; ref: number; par?: number | null; line: Pt[]; tee?: Pt | null; greenC?: Pt | null; green?: Pt[] | null; tees: Pt[][]; fairways: Pt[][]; hazards: Hz[] };
type ShapeKind = "green" | "teebox" | "fairway" | "bunker" | "water";
type Tool = "move" | "tee" | "greenC" | "line" | "measure" | ShapeKind;
type Sel = { kind: "line" | ShapeKind; idx: number; v: number | null } | null;
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile";
const TOOL_LABEL: Record<Tool, string> = { move: "Move points", tee: "Tee", greenC: "Green centre", line: "Centerline", measure: "Measure", green: "Green outline", teebox: "Tee box", fairway: "Fairway", bunker: "Bunker", water: "Water" };
const D2R = Math.PI / 180;
const wx = (lng: number) => ((lng + 180) / 360) * 256;
const wy = (lat: number) => { const s = Math.sin(lat * D2R); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256; };
const latOf = (y: number) => { const n = Math.PI - (2 * Math.PI * y) / 256; return Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))) / D2R; };
const lngOf = (x: number) => (x / 256) * 360 - 180;
const okPt = (p: any): p is Pt => Array.isArray(p) && p.length >= 2 && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1]));
const ring = (r: any): Pt[] => (Array.isArray(r) ? r.filter(okPt).map((p: any) => [Number(p[0]), Number(p[1])] as Pt) : []);
const centroid = (r: Pt[]): Pt => [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length];
const toDraft = (holes: any[]): DHole[] => (holes || []).filter((h) => h && Number.isFinite(Number(h.ref))).map((h, i) => ({
  uid: `h${i}_${h.ref}`, o: Number(h.ref), ref: Number(h.ref), par: h.par ?? null, line: ring(h.line), tee: okPt(h.tee) ? [Number(h.tee[0]), Number(h.tee[1])] : null, greenC: okPt(h.greenC) ? [Number(h.greenC[0]), Number(h.greenC[1])] : null,
  green: Array.isArray(h.green) && h.green.length >= 3 ? ring(h.green) : null, tees: (h.tees || []).map(ring).filter((r: Pt[]) => r.length >= 3), fairways: (h.fairways || []).map(ring).filter((r: Pt[]) => r.length >= 3),
  hazards: (h.hazards || []).filter((z: any) => z && (z.kind === "bunker" || z.kind === "water") && Array.isArray(z.poly)).map((z: any) => ({ kind: z.kind, poly: ring(z.poly) })).filter((z: Hz) => z.poly.length >= 3) }));
const geomKey = (h: DHole) => JSON.stringify([h.line, h.tee, h.greenC, h.green, h.tees, h.fairways, h.hazards]);
const holePts = (h: DHole): Pt[] => [...h.line, ...(h.tee ? [h.tee] : []), ...(h.greenC ? [h.greenC] : []), ...(h.green || []), ...h.tees.flat(), ...h.fairways.flat(), ...h.hazards.flatMap((z) => z.poly)];

export default function MapWorkspace({ adminKey, courseId, onChanged }: { adminKey: string; courseId: string; onChanged?: () => void }) {
  const H8 = { "x-admin-key": adminKey, "content-type": "application/json" };
  const [layout, setLayout] = useState<string | null>(null);
  const [view, setView] = useState<any>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [hist, setHist] = useState<DHole[][]>([[]]);
  const [hi, setHi] = useState(0);
  const [live, setLive] = useState<DHole[] | null>(null);          // a drag in progress (not yet in history)
  const [selHole, setSelHole] = useState<string | null>(null);
  const [sel, setSel] = useState<Sel>(null);
  const [tool, setTool] = useState<Tool>("move");
  const [draw, setDraw] = useState<Pt[]>([]);                       // shape / centerline being drawn
  const [tape, setTape] = useState<Pt[]>([]);
  const [imagery, setImagery] = useState(true);
  const [osm, setOsm] = useState<any>(null);
  const [review, setReview] = useState<any>(null);
  const [cam, setCam] = useState({ cx: 128, cy: 128, k: 4, rot: 0 });
  const [size, setSize] = useState({ w: 600, h: 420 });
  const boxRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const gest = useRef<any>(null);

  const holes = live || hist[hi];
  const base = useMemo(() => toDraft(view?.saved?.map?.holes || []), [view]);
  const cur = holes.find((h) => h.uid === selHole) || null;
  const card: CardHole[] | null = view?.card || null;
  const cardHoles: any[] = useMemo(() => {
    const all = view?.course?.holes || [];
    if (!view?.layout) return all.filter((h: any, i: number, a: any[]) => a.findIndex((x: any) => x.num === h.num && (x.nine || "") === (h.nine || "")) === i);
    const nines = String(view.layout).slice(2).split("+");
    return all.filter((h: any) => nines.includes(String(h.nine || "").toLowerCase().replace(/[^a-z0-9]/g, "")));
  }, [view]);
  const nHoles = Math.max(cardHoles.length, 9);
  const rep = useMemo(() => (card && holes.length ? assocReport(holes, card) : null), [card, holes]);

  // ---- load
  const load = async (lay = layout, keepCam = false) => {
    setBusy("load"); setMsg("");
    try {
      const d: any = await (await fetch(`/api/admin/courses/mapview?id=${encodeURIComponent(courseId)}${lay ? `&layout=${encodeURIComponent(lay)}` : ""}`, { headers: H8 })).json();
      if (!d.ok) { setView(null); setMsg("Couldn't open that course."); return; }
      setView(d); const dr = toDraft(d.saved?.map?.holes || []); setHist([dr]); setHi(0); setLive(null); setSel(null); setDraw([]); setTape([]); setTool("move"); setReview(null);
      if (!keepCam) { setSelHole(null); fitTo(dr.flatMap(holePts), 0, d.course); }
    } catch { setMsg("Couldn't open the map — check the connection."); } finally { setBusy(""); }
  };
  useEffect(() => { void load(layout); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [courseId, layout]);
  useEffect(() => {
    const el = boxRef.current; if (!el) return;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width > 40 && r.height > 40) setSize({ w: Math.round(r.width), h: Math.round(r.height) }); });
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const sizeRef = useRef(size); sizeRef.current = size;
  const refit = useRef(true);
  useEffect(() => { if (refit.current && view && size.w > 100) { refit.current = false; fitTo((hist[hi] || []).flatMap(holePts), 0, view.course); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [size.w, size.h, view]);

  // ---- camera
  const cos = Math.cos(cam.rot * D2R), sin = Math.sin(cam.rot * D2R);
  const S = (p: Pt): [number, number] => { const dx = (wx(p[1]) - cam.cx) * cam.k, dy = (wy(p[0]) - cam.cy) * cam.k; return [size.w / 2 + dx * cos - dy * sin, size.h / 2 + dx * sin + dy * cos]; };
  const U = (x: number, y: number): Pt => { const dx = x - size.w / 2, dy = y - size.h / 2; const X = (dx * cos + dy * sin) / cam.k + cam.cx, Y = (-dx * sin + dy * cos) / cam.k + cam.cy; return [Number(latOf(Y).toFixed(7)), Number(lngOf(X).toFixed(7))]; };
  function fitTo(pts: Pt[], rot: number, course?: any) {
    const { w, h } = sizeRef.current;
    if (!pts.length) { if (course && course.lat != null) setCam({ cx: wx(Number(course.lng)), cy: wy(Number(course.lat)), k: 2 ** 16, rot: 0 }); return; }
    const c = Math.cos(rot * D2R), s = Math.sin(rot * D2R);
    const rp = pts.map((p) => { const X = wx(p[1]), Y = wy(p[0]); return [X * c - Y * s, X * s + Y * c]; });
    const x0 = Math.min(...rp.map((p) => p[0])), x1 = Math.max(...rp.map((p) => p[0])), y0 = Math.min(...rp.map((p) => p[1])), y1 = Math.max(...rp.map((p) => p[1]));
    const k = Math.min(2 ** 21, Math.min(w / Math.max(1e-9, (x1 - x0) * 1.25), h / Math.max(1e-9, (y1 - y0) * 1.25)));
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    setCam({ cx: mx * c + my * s, cy: -mx * s + my * c, k, rot });
  }
  const zoomAt = (f: number, x = size.w / 2, y = size.h / 2) => setCam((c0) => {
    const k = Math.max(2 ** 10, Math.min(2 ** 22, c0.k * f)); const c = Math.cos(c0.rot * D2R), s = Math.sin(c0.rot * D2R);
    const dx = x - size.w / 2, dy = y - size.h / 2; const X = (dx * c + dy * s), Y = (-dx * s + dy * c);
    return { ...c0, k, cx: c0.cx + X / c0.k - X / k, cy: c0.cy + Y / c0.k - Y / k };
  });
  const holeUp = (h: DHole) => { const a = h.tee || h.line[0], b = h.greenC || h.line[h.line.length - 1]; const rot = a && b ? -bearingDeg(a, b) : 0; fitTo(holePts(h), rot); };

  // ---- draft
  const commit = (next: DHole[]) => { setHist((H) => [...H.slice(0, hi + 1), next].slice(-60)); setHi((i) => Math.min(i + 1, 59)); setLive(null); setReview(null); };
  const patch = (uid: string, f: (h: DHole) => DHole, into: DHole[] = hist[hi]) => into.map((h) => (h.uid === uid ? f(h) : h));
  const undo = () => { if (hi > 0) { setHi(hi - 1); setLive(null); setReview(null); } };
  const redo = () => { if (hi < hist.length - 1) { setHi(hi + 1); setReview(null); } };
  const dirty = useMemo(() => {
    const b = new Map(base.map((h) => [h.o, h])); let n = 0;
    for (const h of hist[hi]) { const o = h.o != null ? b.get(h.o) : null; if (!o || o.ref !== h.ref || geomKey(o) !== geomKey(h)) n++; }
    return n;
  }, [hist, hi, base]);
  const setNumber = (uid: string, n: number) => {
    const me = hist[hi].find((h) => h.uid === uid); if (!me || me.ref === n) return;
    const other = hist[hi].find((h) => h.ref === n);
    commit(hist[hi].map((h) => (h.uid === uid ? { ...h, ref: n } : other && h.uid === other.uid ? { ...h, ref: me.ref } : h)));
    setMsg(other ? `Holes ${me.ref} and ${n} swapped numbers.` : `Hole ${me.ref} is now hole ${n}.`);
  };
  const applySuggestion = () => { if (!rep?.suggestion) return; const m = new Map(rep.suggestion.mapping.map((x) => [x.ref, x.num])); commit(hist[hi].map((h) => (m.has(h.ref) ? { ...h, ref: m.get(h.ref)! } : h))); setMsg("Suggested numbering applied to the draft — review, then save."); };
  const addHole = () => {
    const used = new Set(hist[hi].map((h) => h.ref)); let n = 1; while (used.has(n) && n < 36) n++;
    const h: DHole = { uid: `n${Date.now()}`, o: null, ref: n, par: null, line: [], tee: null, greenC: null, green: null, tees: [], fairways: [], hazards: [] };
    commit([...hist[hi], h]); setSelHole(h.uid); setTool("tee"); setMsg(`Hole ${n} added — tap the map to place its tee, then its green.`);
  };
  const shapeOf = (h: DHole, s: NonNullable<Sel>): Pt[] | null => s.kind === "line" ? h.line : s.kind === "green" ? h.green || null : s.kind === "teebox" ? h.tees[s.idx] || null : s.kind === "fairway" ? h.fairways[s.idx] || null : (h.hazards.filter((z) => z.kind === s.kind)[s.idx]?.poly || null);
  const withShape = (h: DHole, s: NonNullable<Sel>, r: Pt[] | null): DHole => {
    if (s.kind === "line") return { ...h, line: r || [] };
    if (s.kind === "green") return { ...h, green: r, greenC: r && r.length >= 3 ? ([Number(centroid(r)[0].toFixed(7)), Number(centroid(r)[1].toFixed(7))] as Pt) : h.greenC };
    if (s.kind === "teebox") return { ...h, tees: r ? h.tees.map((t, i) => (i === s.idx ? r : t)) : h.tees.filter((_, i) => i !== s.idx) };
    if (s.kind === "fairway") return { ...h, fairways: r ? h.fairways.map((t, i) => (i === s.idx ? r : t)) : h.fairways.filter((_, i) => i !== s.idx) };
    let k = -1; const hz = h.hazards.map((z) => { if (z.kind !== s.kind) return z; k++; return k === s.idx ? (r ? { ...z, poly: r } : null) : z; }).filter(Boolean) as Hz[];
    return { ...h, hazards: hz };
  };
  const deleteSel = () => {
    if (!cur || !sel) return; const r = shapeOf(cur, sel); if (!r) return;
    const min = sel.kind === "line" ? 2 : 3;
    if (sel.v != null && r.length > min) { commit(patch(cur.uid, (h) => withShape(h, sel, r.filter((_, i) => i !== sel.v)))); setSel({ ...sel, v: null }); }
    else if (sel.kind !== "line") { commit(patch(cur.uid, (h) => withShape(h, sel, null))); setSel(null); }
  };
  const finishDraw = () => {
    if (!cur) return; const pts = draw; setDraw([]);
    if (tool === "line") { if (pts.length >= 2) commit(patch(cur.uid, (h) => ({ ...h, line: pts, tee: h.tee || pts[0], greenC: h.greenC || pts[pts.length - 1] }))); }
    else if (pts.length >= 3) {
      const t = tool as ShapeKind;
      commit(patch(cur.uid, (h) => t === "green" ? withShape(h, { kind: "green", idx: 0, v: null }, pts) : t === "teebox" ? { ...h, tees: [...h.tees, pts] } : t === "fairway" ? { ...h, fairways: [...h.fairways, pts] } : { ...h, hazards: [...h.hazards, { kind: t, poly: pts }] }));
    }
    setTool("move");
  };
  const pickTool = (t: Tool) => { setDraw([]); if (t !== "measure") setTape([]); setSel(null); setTool(t); };

  // ---- pointer
  const local = (e: { clientX: number; clientY: number }) => { const r = svgRef.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const onDown = (e: React.PointerEvent) => {
    const p = local(e); ptrs.current.set(e.pointerId, p);
    try { svgRef.current?.setPointerCapture(e.pointerId); } catch { /* */ }
    if (ptrs.current.size === 2) { const [a, b] = [...ptrs.current.values()]; gest.current = { type: "pinch", d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), cam }; setLive(null); return; }
    const t = e.target as Element; const hd = t.getAttribute?.("data-h");
    if (hd && cur && tool === "move") { gest.current = { type: "handle", hd, moved: false, start: p }; e.preventDefault(); return; }
    gest.current = { type: "pan", start: p, cam, moved: false, hole: t.getAttribute?.("data-hole") || null, shape: t.getAttribute?.("data-s") || null };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!ptrs.current.has(e.pointerId)) return; const p = local(e); ptrs.current.set(e.pointerId, p); const g = gest.current; if (!g) return;
    if (g.type === "pinch" && ptrs.current.size >= 2) {
      const [a, b] = [...ptrs.current.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
      setCam({ ...g.cam, k: Math.max(2 ** 10, Math.min(2 ** 22, g.cam.k * (d / Math.max(1, g.d)))), rot: g.cam.rot + ((ang - g.ang) / D2R) }); return;
    }
    if (g.type === "pan") {
      const dx = p.x - g.start.x, dy = p.y - g.start.y; if (Math.hypot(dx, dy) > 5) g.moved = true;
      if (g.moved) { const c = Math.cos(g.cam.rot * D2R), s = Math.sin(g.cam.rot * D2R); setCam({ ...g.cam, cx: g.cam.cx - (dx * c + dy * s) / g.cam.k, cy: g.cam.cy - (-dx * s + dy * c) / g.cam.k }); }
      return;
    }
    if (g.type === "handle" && cur) {
      if (Math.hypot(p.x - g.start.x, p.y - g.start.y) > 3) g.moved = true; if (!g.moved) return;
      const ll = U(p.x, p.y); const [kind, a, b] = String(g.hd).split(":");
      setLive(patch(cur.uid, (h) => {
        if (kind === "tee") return { ...h, tee: ll };
        if (kind === "greenC") { const prev = h.greenC; return { ...h, greenC: ll, green: prev && h.green ? h.green.map((q) => [q[0] + ll[0] - prev[0], q[1] + ll[1] - prev[1]] as Pt) : h.green }; }
        const s: NonNullable<Sel> = { kind: kind as any, idx: Number(a), v: Number(b) }; const r = shapeOf(h, s); if (!r) return h;
        return withShape(h, s, r.map((q, i) => (i === s.v ? ll : q)));
      }));
    }
  };
  const onUp = (e: React.PointerEvent) => {
    const p = ptrs.current.get(e.pointerId) || local(e); ptrs.current.delete(e.pointerId); const g = gest.current;
    if (ptrs.current.size > 0) return; gest.current = null; if (!g) return;
    if (g.type === "handle") {
      const [kind, a, b] = String(g.hd).split(":");
      if (g.moved && live) commit(live);
      else if (kind !== "tee" && kind !== "greenC") setSel({ kind: kind as any, idx: Number(a), v: Number(b) });
      return;
    }
    if (g.type !== "pan" || g.moved) return;
    // a tap
    const ll = U(p.x, p.y);
    if (tool === "measure") { setTape((t) => [...t, ll]); return; }
    if (cur && tool === "tee") { commit(patch(cur.uid, (h) => ({ ...h, tee: ll }))); setTool(cur.greenC ? "move" : "greenC"); return; }
    if (cur && tool === "greenC") { commit(patch(cur.uid, (h) => ({ ...h, greenC: ll, line: h.line.length >= 2 ? h.line : h.tee ? [h.tee, ll] : h.line }))); setTool("move"); return; }
    if (cur && tool !== "move") { setDraw((d) => [...d, ll]); return; }
    if (g.shape && cur) { const [kind, idx] = String(g.shape).split(":"); setSel({ kind: kind as any, idx: Number(idx), v: null }); return; }
    if (g.hole) { const h = holes.find((x) => x.uid === g.hole); if (h) { setSelHole(h.uid); setSel(null); holeUp(h); } return; }
    setSel(null);
  };
  const onWheel = (e: React.WheelEvent) => { const p = local(e); zoomAt(e.deltaY < 0 ? 1.25 : 0.8, p.x, p.y); };

  // ---- server
  const buildBody = () => {
    const b = new Map(base.map((h) => [h.o, h])); const renumber: Record<string, number> = {}; const edits: any[] = [];
    for (const h of hist[hi]) {
      const o = h.o != null ? b.get(h.o) : null;
      if (o && o.ref !== h.ref) renumber[String(o.ref)] = h.ref;
      if (o && geomKey(o) === geomKey(h)) continue;
      const e: any = { ref: h.ref }; const ch = (k: keyof DHole) => !o || JSON.stringify(o[k]) !== JSON.stringify(h[k]);
      if (ch("tee") && h.tee) e.tee = h.tee;
      if (ch("green")) e.green = h.green;
      if (ch("greenC") && h.greenC) e.greenC = h.greenC;
      if (ch("line") && h.line.length >= 2) e.line = h.line;
      if (ch("tees")) e.tees = h.tees;
      if (ch("fairways")) e.fairways = h.fairways;
      if (ch("hazards")) e.hazards = h.hazards;
      if (Object.keys(e).length > 1) edits.push(e);
    }
    return { id: courseId, layout: view.layout, baseVersion: view.saved ? view.saved.version : 0, create: !view.saved, edits, ...(Object.keys(renumber).length ? { renumber } : {}) };
  };
  const errText = (d: any) => d.error === "stale-map" ? "Someone changed this map meanwhile. It has been reloaded; redo your change." : d.error === "evidence-required" ? "Evidence is required for a verified map (at least a few words on what you checked)." : d.error === "no-changes" ? "Nothing to save." : d.error === "renumber-collision" ? "Two holes would share a number — give each hole its own number." : d.error === "provider-unavailable" ? "Couldn't reach OpenStreetMap just now — try again in a minute." : d.error === "no-geometry" ? "OpenStreetMap has no golf holes drawn here." : d.error === "bad-shape" ? `Hole ${d.ref}: that ${d.field} isn't a valid shape.` : "Couldn't save the map.";
  const post = async (body: any) => (await fetch("/api/admin/courses/mapedit", { method: "POST", headers: H8, body: JSON.stringify(body) })).json();
  const doReview = async () => {
    setBusy("review"); setMsg("");
    try { const d: any = await post({ ...buildBody(), reason: "preview", evidence: view.saved?.verified ? "preview only" : "", preview: true }); if (d.ok) setReview(d); else setMsg(errText(d)); }
    catch { setMsg("Couldn't check the changes — check the connection."); } finally { setBusy(""); }
  };
  const save = async (extra: Record<string, unknown> = {}, verify = false) => {
    const reason = await askText(verify ? "Why is this map correct? (what you checked)" : "Why are you changing this map?", { required: true, confirmLabel: verify || view.saved?.verified ? "Continue" : "Save" });
    if (!reason) return;
    let evidence = "";
    if (verify || view.saved?.verified) { evidence = (await askText(verify ? "Evidence for verifying (e.g. walked the course, club yardage book, survey)" : "This map is verified. Evidence for the change:", { required: true, confirmLabel: verify ? "Verify map" : "Save" })) || ""; if (!evidence) return; }
    setBusy("save"); setMsg("");
    try {
      const d: any = await post(verify ? { id: courseId, layout: view.layout, baseVersion: view.saved.version, reason, evidence, verify: true } : { ...buildBody(), ...extra, reason, evidence });
      if (d.ok) { await load(layout, true); onChanged?.(); setMsg(verify ? "Map verified." : `Saved ${d.changes?.length || 0} change${d.changes?.length === 1 ? "" : "s"}.`); }
      else { setMsg(errText(d)); if (d.error === "stale-map") await load(layout, true); }
    } catch { setMsg("Couldn't save — check the connection."); } finally { setBusy(""); }
  };
  const loadOsm = async () => {
    setBusy("osm"); setMsg("");
    try { const r = await fetch(`/api/admin/courses/osmcourses?id=${encodeURIComponent(courseId)}`, { headers: H8 }); const d: any = await r.json(); if (d.ok) setOsm(d); else { setOsm(null); setMsg(errText(d)); } }
    catch { setMsg("Couldn't reach the map service — try again."); } finally { setBusy(""); }
  };
  const useOsm = async (c: any) => {
    if (dirty && !(await askConfirm("Replace the draft with this OpenStreetMap course? Your unsaved changes will be lost.", { confirmLabel: "Replace" }))) return;
    setHist([base]); setHi(0);
    await save({ useOsm: { osmId: c.osmId, sig: c.sig, ...(c.loop ? { loop: c.loop } : {}) }, edits: [], renumber: undefined, create: undefined });
    setOsm(null);
  };

  // ---- render helpers
  const path = (r: Pt[], close = true) => r.map((p, i) => { const [x, y] = S(p); return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`; }).join(" ") + (close ? "Z" : "");
  const z = Math.max(1, Math.min(19, Math.round(Math.log2(cam.k))));
  const tiles = useMemo(() => {
    if (!imagery || size.w < 50) return [] as { key: string; x: number; y: number; s: number; href: string }[];
    const corners = [[0, 0], [size.w, 0], [0, size.h], [size.w, size.h]].map(([x, y]) => { const dx = x - size.w / 2, dy = y - size.h / 2; return [(dx * cos + dy * sin) / cam.k + cam.cx, (-dx * sin + dy * cos) / cam.k + cam.cy]; });
    const ts = 256 / 2 ** z, n = 2 ** z;
    const x0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0])) / ts)), x1 = Math.min(n - 1, Math.floor(Math.max(...corners.map((c) => c[0])) / ts));
    const y0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1])) / ts)), y1 = Math.min(n - 1, Math.floor(Math.max(...corners.map((c) => c[1])) / ts));
    const out: { key: string; x: number; y: number; s: number; href: string }[] = [];
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 120) return out;
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ key: `${z}/${x}/${y}`, x: x * ts, y: y * ts, s: ts, href: `${ESRI}/${z}/${y}/${x}` });
    return out;
  }, [imagery, cam.cx, cam.cy, cam.k, cam.rot, size.w, size.h, z]); // eslint-disable-line react-hooks/exhaustive-deps
  const tapeYds = tape.length > 1 ? Math.round(tape.slice(1).reduce((a, p, i) => a + geoYards(tape[i], p), 0)) : null;
  const shown = cur ? [cur] : holes;
  const handle = (id: string, p: Pt, cls: string, on = false) => { const [x, y] = S(p); return <g key={id}><circle cx={x} cy={y} r={17} className="mw-hit" data-h={id} /><circle cx={x} cy={y} r={on ? 8 : 6} className={`mw-handle ${cls} ${on ? "on" : ""}`} data-h={id} /></g>; };
  const course = view?.course;
  const drawing = cur && tool !== "move" && tool !== "tee" && tool !== "greenC" && tool !== "measure";
  const fitOf = (num: number) => rep?.holes.find((h) => h.num === num) || null;
  const numberOpts = Array.from({ length: Math.max(nHoles, ...holes.map((h) => h.ref)) }, (_, i) => i + 1);

  return (
    <div className="mw" data-testid="map-workspace">
      <div className="mw-bar">
        <div className="mw-status">
          {view?.layouts?.length > 1 && (
            <select aria-label="Layout" value={layout ?? ""} onChange={(e) => { refit.current = true; setLayout(e.target.value || null); }}>
              {view.layouts.map((l: any) => <option key={l.layout ?? ""} value={l.layout ?? ""}>{l.label}</option>)}
            </select>
          )}
          {view && <span className={`cda-chip ${view.saved?.verified ? "ok" : view.saved ? "" : "warn"}`} data-testid="mw-state">{view.saved ? `${view.saved.verified ? "Verified" : "Not verified"} · version ${view.saved.version}` : "No map yet"}</span>}
          {rep && rep.status !== "unknown" && <span className={`cda-chip ${rep.status === "ok" ? "ok" : rep.status === "mismatch" ? "bad" : "warn"}`} data-testid="mw-assoc">{rep.status === "ok" ? "Matches the scorecard" : rep.status === "mismatch" ? "Does not match the scorecard" : "Check against the scorecard"}</span>}
          {dirty > 0 && <span className="cda-chip warn" data-testid="mw-dirty">{dirty} unsaved hole{dirty > 1 ? "s" : ""}</span>}
        </div>
        <div className="mw-acts">
          <button className="cda-icon" onClick={undo} disabled={hi === 0} aria-label="Undo"><Undo2 size={18} /></button>
          <button className="cda-icon" onClick={redo} disabled={hi >= hist.length - 1} aria-label="Redo"><Redo2 size={18} /></button>
          <button className="ghostbtn" disabled={!dirty || !!busy} onClick={() => void doReview()}>Review changes</button>
          <button className="primary" disabled={!dirty || !!busy} onClick={() => void save()}>{busy === "save" ? "Saving…" : "Save"}</button>
          <button className="ghostbtn" disabled={!!busy || dirty > 0 || !view?.saved} onClick={() => void save({}, true)}>{view?.saved?.verified ? "Re-verify" : "Verify"}</button>
        </div>
      </div>
      {msg && <p className="mw-msg" role="status">{msg}</p>}
      {rep?.suggestion && (
        <div className="mw-suggest" data-testid="mw-suggest">
          <span>The hole numbers look wrong: {rep.suggestion.detail}.</span>
          <button className="ghostbtn" onClick={applySuggestion}>Apply suggested numbering</button>
        </div>
      )}
      {review && (
        <div className="mw-review" data-testid="mw-review">
          <div className="mw-review-h"><b>{review.changes.length} change{review.changes.length === 1 ? "" : "s"} to save</b><button className="cda-icon" onClick={() => setReview(null)} aria-label="Close review"><X size={18} /></button></div>
          <ul>{review.changes.slice(0, 40).map((c: any, i: number) => <li key={i}>{c.ref ? `Hole ${c.ref}: ` : ""}{c.field === "number" ? `number ${c.from} → ${c.to}` : c.field === "holes" ? `${c.from} → ${c.to}` : c.field === "map" ? "new map started" : `${String(c.field).replace(/-/g, " ")}${typeof c.to === "string" || typeof c.to === "number" ? ` (${c.to})` : " moved"}`}</li>)}</ul>
          <p className="hint left">Nothing is saved yet. Save records who changed it and why.</p>
        </div>
      )}
      <div className="mw-main">
        <div className="mw-stage">
          <div className="mw-canvas" ref={boxRef}>
            <svg ref={svgRef} className={`mw-svg ${tool !== "move" ? "placing" : ""}`} width={size.w} height={size.h} role="application" aria-label={cur ? `Hole ${cur.ref} map editor` : "Whole course map"}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel}>
              <rect width={size.w} height={size.h} className="mw-bg" />
              {imagery && <g transform={`translate(${size.w / 2} ${size.h / 2}) rotate(${cam.rot}) scale(${cam.k}) translate(${-cam.cx} ${-cam.cy})`} className="mw-tiles">{tiles.map((t) => <image key={t.key} href={t.href} x={t.x} y={t.y} width={t.s} height={t.s} preserveAspectRatio="none" />)}</g>}
              {osm && (osm.courses || []).map((c: any) => (c.outline || []).map((h: any) => h.line && h.line.length > 1 ? <path key={`o${c.i}_${h.ref}`} d={path(h.line, false)} className={`mw-osm ${c.assoc?.status === "mismatch" ? "bad" : ""}`} /> : null))}
              {shown.map((h) => (
                <g key={h.uid} className={`mw-hole ${cur ? "on" : ""}`}>
                  {h.fairways.map((f, i) => <path key={`f${i}`} d={path(f)} className={`mw-fw ${cur && sel?.kind === "fairway" && sel.idx === i ? "sel" : ""}`} data-s={cur ? `fairway:${i}` : undefined} data-hole={cur ? undefined : h.uid} />)}
                  {(() => { let b = -1, w = -1; return h.hazards.map((zz, i) => { const idx = zz.kind === "bunker" ? ++b : ++w; return <path key={`z${i}`} d={path(zz.poly)} className={`mw-${zz.kind} ${cur && sel?.kind === zz.kind && sel.idx === idx ? "sel" : ""}`} data-s={cur ? `${zz.kind}:${idx}` : undefined} data-hole={cur ? undefined : h.uid} />; }); })()}
                  {h.tees.map((t, i) => <path key={`t${i}`} d={path(t)} className={`mw-teebox ${cur && sel?.kind === "teebox" && sel.idx === i ? "sel" : ""}`} data-s={cur ? `teebox:${i}` : undefined} data-hole={cur ? undefined : h.uid} />)}
                  {h.green && <path d={path(h.green)} className={`mw-green ${cur && sel?.kind === "green" ? "sel" : ""}`} data-s={cur ? "green:0" : undefined} data-hole={cur ? undefined : h.uid} />}
                  {h.line.length > 1 && <><path d={path(h.line, false)} className="mw-linehit" data-hole={cur ? undefined : h.uid} /><path d={path(h.line, false)} className="mw-line" /></>}
                  {!cur && (h.greenC || h.line.length > 0) && (() => { const [x, y] = S(h.greenC || h.line[h.line.length - 1]); const f = fitOf(h.ref); return <g data-hole={h.uid} className="mw-tag"><circle cx={x} cy={y} r={13} className={`mw-num ${f?.verdict === "fails" ? "bad" : ""}`} data-hole={h.uid} /><text x={x} y={y + 4.5} textAnchor="middle" data-hole={h.uid}>{h.ref}</text></g>; })()}
                </g>
              ))}
              {cur && tool === "move" && (
                <g>
                  {sel && (shapeOf(cur, sel) || []).map((p, i) => handle(`${sel.kind}:${sel.idx}:${i}`, p, "v", sel.v === i))}
                  {(!sel || sel.kind !== "line") && cur.line.map((p, i) => handle(`line:0:${i}`, p, "ln"))}
                  {cur.tee && handle("tee", cur.tee, "tee")}
                  {cur.greenC && handle("greenC", cur.greenC, "pin")}
                </g>
              )}
              {draw.length > 0 && <><path d={path(draw, false)} className="mw-draw" />{draw.map((p, i) => { const [x, y] = S(p); return <circle key={i} cx={x} cy={y} r={5} className="mw-drawpt" />; })}</>}
              {tape.length > 0 && <><path d={path(tape, false)} className="mw-tape" />{tape.map((p, i) => { const [x, y] = S(p); return <circle key={i} cx={x} cy={y} r={5} className="mw-tapept" />; })}</>}
            </svg>
            <div className="mw-ctl" role="group" aria-label="Map view">
              <button className="cda-icon" onClick={() => zoomAt(1.5)} aria-label="Zoom in"><Plus size={18} /></button>
              <button className="cda-icon" onClick={() => zoomAt(1 / 1.5)} aria-label="Zoom out"><Minus size={18} /></button>
              <button className="cda-icon" onClick={() => setCam((c) => ({ ...c, rot: c.rot - 15 }))} aria-label="Rotate left"><RotateCcw size={18} /></button>
              <button className="cda-icon" onClick={() => setCam((c) => ({ ...c, rot: c.rot + 15 }))} aria-label="Rotate right"><RotateCw size={18} /></button>
              <button className="cda-icon" onClick={() => setCam((c) => ({ ...c, rot: 0 }))} aria-label="North up"><Compass size={18} /></button>
              {cur && <button className="cda-icon" onClick={() => holeUp(cur)} aria-label="Hole up: tee at the bottom"><ArrowUp size={18} /></button>}
              <button className="cda-icon" onClick={() => { setSelHole(null); setSel(null); setTool("move"); setDraw([]); fitTo(holes.flatMap(holePts), 0, course); }} aria-label="Whole course"><Maximize2 size={18} /></button>
              <button className={`cda-icon ${imagery ? "on" : ""}`} onClick={() => setImagery(!imagery)} aria-label={imagery ? "Hide satellite imagery" : "Show satellite imagery"} aria-pressed={imagery}><Layers size={18} /></button>
            </div>
            {tapeYds != null && <div className="mw-tapeout" data-testid="mw-tape">{tapeYds} yds <button className="cda-icon sm" onClick={() => setTape([])} aria-label="Clear measurement"><X size={14} /></button></div>}
            {busy === "load" && <div className="mw-wait"><span className="spin sm" /> Opening the map…</div>}
            <div className="mw-attr">{imagery ? "Imagery © Esri, Maxar, Earthstar Geographics · " : ""}© OpenStreetMap contributors</div>
          </div>
          <div className="mw-tools" role="toolbar" aria-label="Editing tools">
            {cur ? (
              <>
                <b className="mw-cur">Hole {cur.ref}</b>
                {([["move", MousePointer2], ["tee", CircleDot], ["greenC", Flag], ["line", Spline], ["green", Pentagon], ["teebox", Pentagon], ["fairway", Pentagon], ["bunker", Pentagon], ["water", Pentagon], ["measure", Ruler]] as [Tool, any][]).map(([t, Icon]) => (
                  <button key={t} className={`mw-tool ${tool === t ? "on" : ""} mw-t-${t}`} aria-pressed={tool === t} onClick={() => pickTool(t)}><Icon size={15} /> {TOOL_LABEL[t]}</button>
                ))}
                {drawing && <><button className="mw-tool go" disabled={draw.length < (tool === "line" ? 2 : 3)} onClick={finishDraw}><Check size={15} /> Finish {TOOL_LABEL[tool].toLowerCase()}</button><button className="mw-tool" onClick={() => { setDraw([]); setTool("move"); }}><X size={15} /> Cancel</button></>}
                {tool === "move" && sel && <button className="mw-tool del" onClick={deleteSel}><Trash2 size={15} /> {sel.v != null ? "Remove point" : sel.kind === "line" ? "Select a point to remove" : `Delete ${TOOL_LABEL[sel.kind as Tool].toLowerCase()}`}</button>}
                <span className="mw-hint">{tool === "move" ? (sel ? "Drag a point to move it. Tap a point to select it." : "Drag the tee, the flag or a centerline point. Tap a shape to edit it.") : tool === "tee" ? "Tap where the tee is." : tool === "greenC" ? "Tap the centre of the green." : tool === "measure" ? "Tap two or more points to measure." : tool === "line" ? "Tap along the hole from tee to green, then Finish." : `Tap around the ${TOOL_LABEL[tool].toLowerCase()}, then Finish.`}</span>
              </>
            ) : (
              <>
                <button className={`mw-tool ${tool === "measure" ? "on" : ""}`} aria-pressed={tool === "measure"} onClick={() => pickTool(tool === "measure" ? "move" : "measure")}><Ruler size={15} /> Measure</button>
                <button className="mw-tool" onClick={addHole}><Plus size={15} /> Add a hole</button>
                <button className="mw-tool" disabled={!!busy || !view?.location} onClick={() => void loadOsm()}><RefreshCw size={15} /> {busy === "osm" ? "Checking OpenStreetMap…" : "OpenStreetMap courses here"}</button>
                <span className="mw-hint">{holes.length ? "Tap a hole to edit it." : view && !view.location ? "This course has no saved location yet — set it on the Scorecard tab first." : "No holes yet: find them in OpenStreetMap, or add a hole and place it on the imagery."}</span>
              </>
            )}
          </div>
          {osm && (
            <div className="mw-osmlist" data-testid="mw-osm">
              <div className="mw-review-h"><b>OpenStreetMap courses at this facility</b><button className="cda-icon" onClick={() => setOsm(null)} aria-label="Close OpenStreetMap courses"><X size={18} /></button></div>
              {(osm.courses || []).map((c: any) => (
                <div className="mw-osmrow" key={(c.osmId || c.i) + (c.loop ? `/${c.loop}` : "")} data-osm={c.osmId} data-loop={c.loop || undefined}>
                  <div><b>{c.name || "Unnamed course"}</b><span>{c.holes} holes{c.atPoint ? " · at the saved location" : ` · ${c.meters} m away`}</span></div>
                  <span className={`cda-chip ${c.assoc?.status === "ok" ? "ok" : c.assoc?.status === "mismatch" ? "bad" : "warn"}`}>{!c.assoc ? "Not compared" : c.assoc.status === "ok" ? "Matches the scorecard" : c.assoc.status === "mismatch" ? `Does not match (${c.assoc.fails} holes)` : "Partly matches"}</span>
                  <button className="ghostbtn" disabled={!!busy} onClick={() => void useOsm(c)}>Use this course</button>
                </div>
              ))}
              {!(osm.courses || []).length && <p className="hint left">OpenStreetMap has no golf holes drawn here.</p>}
            </div>
          )}
        </div>
        <div className="mw-side">
          <table className="mw-table" data-testid="mw-table">
            <thead><tr><th>Hole</th><th>Par</th><th>Card yds</th><th>Map yds</th><th>Check</th><th>Number</th></tr></thead>
            <tbody>
              {cardHoles.map((c: any, i: number) => {
                const num = view?.layout ? i + 1 : c.num; const h = holes.find((x) => x.ref === num) || null; const m = h ? measureHole(h) : null; const f = fitOf(num);
                const ys = (card || []).find((x) => x.num === num); const lo = ys?.yardsMin ?? ys?.yards ?? null, hi2 = ys?.yardsMax ?? ys?.yards ?? null;
                return (
                  <tr key={`${c.nine || ""}${c.num}`} className={`${cur && h && cur.uid === h.uid ? "on" : ""} ${f?.verdict === "fails" ? "bad" : ""}`} onClick={() => { if (h) { setSelHole(h.uid); setSel(null); setTool("move"); holeUp(h); /* phone: the table sits under the map */ try { const r = boxRef.current?.getBoundingClientRect(); if (r && (r.top < 0 || r.top > window.innerHeight * 0.5)) boxRef.current?.scrollIntoView({ block: "start" }); } catch { /* */ } } }}>
                    <td>{c.nine ? `${c.nine} ` : ""}{c.num}</td>
                    <td>{c.par ?? "—"}{h && Number(h.par) && c.par && Number(h.par) !== c.par ? <em className="mw-osmpar" title="OpenStreetMap's par tag differs; the scorecard is used"> (OSM {Number(h.par)})</em> : null}</td>
                    <td>{lo == null ? "—" : lo === hi2 ? lo : `${lo}–${hi2}`}</td>
                    <td>{m ? (m.lineYds ?? m.straightYds ?? "—") : "—"}</td>
                    <td>{!h ? <span className="cda-chip">Not mapped</span> : !f || f.verdict === "unknown" ? <span className="cda-chip">—</span> : <span className={`cda-chip ${f.verdict === "fits" ? "ok" : f.verdict === "fails" ? "bad" : "warn"}`} title={f.notes.join("; ")}>{f.verdict === "fits" ? "Fits" : f.verdict === "fails" ? "Does not fit" : "Loose"}</span>}</td>
                    <td onClick={(e) => e.stopPropagation()}>{h && <select aria-label={`Hole number for the geometry now numbered ${h.ref}`} value={h.ref} onChange={(e) => setNumber(h.uid, Number(e.target.value))}>{numberOpts.map((n) => <option key={n} value={n}>{n}</option>)}</select>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {holes.filter((h) => !cardHoles.some((c: any, i: number) => (view?.layout ? i + 1 : c.num) === h.ref)).length > 0 && (
            <p className="hint left" data-testid="mw-extra">Mapped but not on the scorecard: {holes.filter((h) => !cardHoles.some((c: any, i: number) => (view?.layout ? i + 1 : c.num) === h.ref)).map((h) => h.ref).join(", ")}.</p>
          )}
          {!card && view && <p className="hint left">Composed nines are not checked against the scorecard yet; distances are still shown.</p>}
        </div>
      </div>
    </div>
  );
}
