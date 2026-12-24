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
// P12R3 — the workflow around the editor: the draft is autosaved on the server and private to administrators;
// Preview shows what a golfer's request would be answered with; Publish (reason, audited; an override reason when the
// draft fails the scorecard) makes a new revision; History lists every revision and restores one as a new revision.
// Also: hole strip + previous / next (buttons, arrow keys), multi-point measuring in yards and metres, tee to green
// along the centerline, a point per scorecard tee set, point / line marks, the hole's scorecard beside the map, and a
// deep link (#/admin/course/<id>/map?layout=&hole=&issue=&msg=) that opens a hole with an issue highlighted.
// Imagery: Esri World Imagery tiles, displayed with attribution and never stored (same terms as the hole view).
import { useEffect, useMemo, useRef, useState } from "react";
import { Undo2, Redo2, Plus, Minus, RotateCcw, RotateCw, Compass, Maximize2, Ruler, MousePointer2, Flag, CircleDot, Spline, Pentagon, Trash2, Check, X, RefreshCw, Layers, ArrowUp, ChevronLeft, ChevronRight, History, Eye, AlertTriangle, MapPin } from "lucide-react";
import { MC_LABEL } from "./MappingCenter"; // the readable name of an issue code (the code itself is not shown)
import ConflictResolve from "./ConflictResolve"; // P12R3 — verified-map conflict resolution
import EarlierMap from "./EarlierMap"; // P12R3 — assign an earlier, unassigned map
import LoopAssign from "./LoopAssign"; // P12R3 — which OpenStreetMap loop is which nine
import { askText, askConfirm } from "../ui/ask9";
import { openOverlayCount } from "../../lib/overlay9"; // MODAL9: the one registry of open popups
import { assocReport, measureHole, geoYards, geoMeters, bearingDeg, type CardHole } from "../../lib/holeAssoc";

type Pt = [number, number];
type Hz = { kind: "bunker" | "water"; poly: Pt[] };
type Mk = { kind: "bunker" | "water" | "fairway"; pts: Pt[] };   // P12R3: a single point or a polyline (optional in the stored map)
type DHole = { uid: string; o: number | null; ref: number; par?: number | null; line: Pt[]; tee?: Pt | null; greenC?: Pt | null; green?: Pt[] | null; tees: Pt[][]; fairways: Pt[][]; hazards: Hz[]; marks: Mk[]; teePts: Record<string, Pt> };
type ShapeKind = "green" | "teebox" | "fairway" | "bunker" | "water";
type Tool = "move" | "tee" | "greenC" | "line" | "measure" | "teept" | ShapeKind;
type Sel = { kind: "line" | "mark" | ShapeKind; idx: number; v: number | null } | null;
export type MapLink = { layout?: string | null; hole?: number | null; issue?: string | null; msg?: string | null };
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile";
const TOOL_LABEL: Record<Tool, string> = { move: "Move points", tee: "Tee", greenC: "Green centre", line: "Centerline", measure: "Measure", teept: "Tee set point", green: "Green outline", teebox: "Tee box", fairway: "Fairway", bunker: "Bunker", water: "Water" };
const D2R = Math.PI / 180;
const wx = (lng: number) => ((lng + 180) / 360) * 256;
const wy = (lat: number) => { const s = Math.sin(lat * D2R); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256; };
const latOf = (y: number) => { const n = Math.PI - (2 * Math.PI * y) / 256; return Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))) / D2R; };
const lngOf = (x: number) => (x / 256) * 360 - 180;
const okPt = (p: any): p is Pt => Array.isArray(p) && p.length >= 2 && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1]));
// coordinates are kept to 7 decimals (about a centimetre), the precision the server stores a draft at, so a draft read
// back from the server compares equal to the published geometry it did not change
const n7 = (v: any) => Number(Number(v).toFixed(7));
const ring = (r: any): Pt[] => (Array.isArray(r) ? r.filter(okPt).map((p: any) => [n7(p[0]), n7(p[1])] as Pt) : []);
const centroid = (r: Pt[]): Pt => [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length];
const llOf = (p: any): Pt => [n7(p[0]), n7(p[1])];
const teePtsOf = (h: any, fromDraft: boolean): Record<string, Pt> => { const o: Record<string, Pt> = {}; const src = fromDraft ? h.teePts : h.teeSets; if (src && typeof src === "object") for (const [k, v] of Object.entries(src)) { const c: any = fromDraft ? v : (v as any)?.c; if (okPt(c)) o[k] = llOf(c); } return o; };
// fromDraft: the holes are a server-side draft (they carry `o`, the number each has in the published map, and teePts)
const toDraft = (holes: any[], fromDraft = false): DHole[] => (holes || []).filter((h) => h && Number.isFinite(Number(h.ref))).map((h, i) => ({
  uid: `h${i}_${h.ref}`, o: fromDraft ? (h.o == null ? null : Number(h.o)) : Number(h.ref), ref: Number(h.ref),
  marks: (Array.isArray(h.marks) ? h.marks : []).filter((m: any) => m && ["bunker", "water", "fairway"].includes(m.kind)).map((m: any) => ({ kind: m.kind, pts: ring(m.pts) })).filter((m: Mk) => m.pts.length >= 1), teePts: teePtsOf(h, fromDraft), par: h.par ?? null, line: ring(h.line), tee: okPt(h.tee) ? llOf(h.tee) : null, greenC: okPt(h.greenC) ? llOf(h.greenC) : null,
  green: Array.isArray(h.green) && h.green.length >= 3 ? ring(h.green) : null, tees: (h.tees || []).map(ring).filter((r: Pt[]) => r.length >= 3), fairways: (h.fairways || []).map(ring).filter((r: Pt[]) => r.length >= 3),
  hazards: (h.hazards || []).filter((z: any) => z && (z.kind === "bunker" || z.kind === "water") && Array.isArray(z.poly)).map((z: any) => ({ kind: z.kind, poly: ring(z.poly) })).filter((z: Hz) => z.poly.length >= 3) }));
const geomKey = (h: DHole) => JSON.stringify([h.line, h.tee, h.greenC, h.green, h.tees, h.fairways, h.hazards, h.marks, Object.keys(h.teePts).sort().map((k) => [k, h.teePts[k]])]);
const holePts = (h: DHole): Pt[] => [...h.line, ...(h.tee ? [h.tee] : []), ...(h.greenC ? [h.greenC] : []), ...(h.green || []), ...h.tees.flat(), ...h.fairways.flat(), ...h.hazards.flatMap((z) => z.poly), ...h.marks.flatMap((m) => m.pts), ...Object.values(h.teePts)];
// what the server keeps as the draft: every hole, `o` = its number in the published map it started from
const serDraft = (hs: DHole[]) => hs.map((h) => ({ ref: h.ref, o: h.o, par: h.par ?? null, tee: h.tee || null, greenC: h.greenC || null, line: h.line.length >= 2 ? h.line : [], green: h.green && h.green.length >= 3 ? h.green : null, tees: h.tees, fairways: h.fairways, hazards: h.hazards, marks: h.marks, teePts: h.teePts }));
const dirtyOf = (hs: DHole[], base: DHole[]) => { const b = new Map(base.map((h) => [h.o, h])); const seen = new Set<number>(); let n = 0; for (const h of hs) { const o = h.o != null ? b.get(h.o) : null; if (h.o != null) seen.add(h.o); if (!o || o.ref !== h.ref || geomKey(o) !== geomKey(h)) n++; } for (const h of base) if (h.o != null && !seen.has(h.o)) n++; return n; };
const M2Y = 1.0936133;
const ydm = (y: number) => `${Math.round(y)} yds · ${Math.round(y / M2Y)} m`;
const GEO_LABEL: Record<string, string> = { verified: "Verified map: golfers see distances", plausible: "Golfers see distances", incomplete: "Partly mapped: golfers see distances on the mapped holes", conflicting: "Does not match the scorecard", unavailable: "Golfers get no map", unchecked: "No authoritative scorecard to check against: golfers see distances" };
const REV_LABEL: Record<string, string> = { baseline: "Earlier map", "admin-publish": "Published", "admin-publish-override": "Published with override", "admin-restore": "Restored", "admin-restore-override": "Restored with override", "admin-edit": "Edited", "admin-verify": "Verified", "admin-create": "Started", "admin-replace": "Replaced from OpenStreetMap" };
const whenTxt = (t: number) => { try { return new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch { return ""; } };

export default function MapWorkspace({ adminKey, courseId, onChanged, link }: { adminKey: string; courseId: string; onChanged?: () => void; link?: MapLink | null }) {
  const H8 = { "x-admin-key": adminKey, "content-type": "application/json" };
  const [layout, setLayout] = useState<string | null>(link?.layout || null);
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
  const [review, setReview] = useState<any>(null);            // the server's preview of the draft (what golfers would get)
  const [revs, setRevs] = useState<any>(null);                // revision history panel
  const [draftInfo, setDraftInfo] = useState<{ state: "" | "saving" | "saved" | "error"; at?: number | null }>({ state: "" });
  const [stale, setStale] = useState<{ from: number } | null>(null); // the published map moved on under an open draft
  const [issue, setIssue] = useState<{ hole: number | null; code: string; msg: string } | null>(() => (link && (link.issue || link.msg) ? { hole: link.hole ?? null, code: String(link.issue || "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 40), msg: String(link.msg || "").slice(0, 240) } : null));
  const [teeName, setTeeName] = useState("");
  const savedRef = useRef("");                                // the draft as the server last stored it ("" = none there)
  const linkHole = useRef<number | null>(link?.hole ?? null);
  const [cam, setCam] = useState({ cx: 128, cy: 128, k: 4, rot: 0 });
  const [size, setSize] = useState({ w: 600, h: 420 });
  const boxRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const gest = useRef<any>(null);

  const holes = live || hist[hi];
  // P12R3 (review 3) — with nothing published, the starting point is the OpenStreetMap build golfers are served now
  // (view.live). It is shown and can be edited like a published map, but it is NOT a draft until something is changed.
  const base = useMemo(() => toDraft(view?.saved?.map?.holes || view?.live?.holes || []), [view]);
  const liveShown = !!view && !view.saved && !!view.live;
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
      if (!d.ok) { if (d.error === "bad-layout" && lay) { setLayout(null); return; } setView(null); setMsg("Couldn't open that course."); return; }
      const hasDraft = !!(d.draft && Array.isArray(d.draft.holes));
      const dr = hasDraft ? toDraft(d.draft.holes, true) : toDraft(d.saved?.map?.holes || (!d.saved && d.live?.holes) || []);
      savedRef.current = hasDraft ? JSON.stringify(serDraft(dr)) : ""; setStale(hasDraft && d.draft.stale ? { from: Number(d.draft.baseVersion) || 0 } : null); setDraftInfo(hasDraft ? { state: "saved", at: d.draft.updated } : { state: "" });
      setView(d); setHist([dr]); setHi(0); setLive(null); setSel(null); setDraw([]); setTape([]); setTool("move"); setReview(null);
      if (!keepCam) { setSelHole(null); fitTo(dr.flatMap(holePts), 0, d.course); }
      if (linkHole.current != null) { const want = linkHole.current; linkHole.current = null; const h = dr.find((x) => x.ref === want); if (h) { setSelHole(h.uid); refit.current = false; setTimeout(() => holeUpRef.current(h), 0); } }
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
  const holeUpRef = useRef<(h: DHole) => void>(() => {});
  const holeUp = (h: DHole) => { const a = h.tee || h.line[0], b = h.greenC || h.line[h.line.length - 1]; const rot = a && b ? -bearingDeg(a, b) : 0; fitTo(holePts(h), rot); };

  holeUpRef.current = holeUp;
  // ---- draft
  const commit = (next: DHole[]) => { setHist((H) => [...H.slice(0, hi + 1), next].slice(-60)); setHi((i) => Math.min(i + 1, 59)); setLive(null); setReview(null); };
  const patch = (uid: string, f: (h: DHole) => DHole, into: DHole[] = hist[hi]) => into.map((h) => (h.uid === uid ? f(h) : h));
  const undo = () => { if (hi > 0) { setHi(hi - 1); setLive(null); setReview(null); } };
  const redo = () => { if (hi < hist.length - 1) { setHi(hi + 1); setReview(null); } };
  const dirty = useMemo(() => dirtyOf(hist[hi], base), [hist, hi, base]);
  const baseVersion = view?.saved ? view.saved.version : 0;
  const wf = async (p: string, body: any) => (await fetch(`/api/admin/courses/${p}`, { method: "POST", headers: H8, body: JSON.stringify({ id: courseId, layout: view?.layout ?? null, ...body }) })).json();
  // The draft lives on the server (private to administrators). It is saved a moment after every change; a draft that
  // is back to the published map is removed. Returns false when the server could not take it.
  const saveDraft = async (hs: DHole[], forPublish = false): Promise<boolean> => {
    if (!view || !view.location) return false;
    try {
      // (an untouched OpenStreetMap build is stored as a draft only for the moment it is previewed or published)
      if (dirtyOf(hs, base) === 0 && !(forPublish && liveShown)) { if (savedRef.current) { await wf("mapdraft", { op: "discard" }); savedRef.current = ""; } setDraftInfo({ state: "" }); return true; }
      const body = serDraft(hs), txt = JSON.stringify(body);
      if (txt === savedRef.current) return true;
      setDraftInfo((d) => ({ ...d, state: "saving" }));
      const d: any = await wf("mapdraft", { op: "save", baseVersion, holes: body });
      if (d.ok) { savedRef.current = txt; setDraftInfo({ state: "saved", at: d.updated }); return true; }
      setDraftInfo({ state: "error" }); if (d.error === "stale-map") { setMsg("Someone published this map meanwhile. Reloading; your draft is kept."); await load(layout, true); } return false;
    } catch { setDraftInfo({ state: "error" }); return false; }
  };
  const saveDraftRef = useRef(saveDraft); saveDraftRef.current = saveDraft;
  useEffect(() => {
    if (!view || !view.location || live || stale || busy === "load") return;
    const hs = hist[hi]; const t = setTimeout(() => { void saveDraftRef.current(hs); }, 700);
    return () => clearTimeout(t);
  }, [hist, hi, view, live, stale, busy]); // eslint-disable-line react-hooks/exhaustive-deps
  const discardDraft = async () => {
    if (!(await askConfirm("Discard this draft? The published map is not changed.", { confirmLabel: "Discard draft" }))) return;
    try { await wf("mapdraft", { op: "discard" }); } catch { /* reload decides */ }
    savedRef.current = ""; await load(layout, true); setMsg("Draft discarded.");
  };
  const keepDraft = () => { savedRef.current = "\u0000"; setStale(null); setMsg("Your draft now continues from the published version. Check it against the map before publishing."); };
  const setNumber = (uid: string, n: number) => {
    const me = hist[hi].find((h) => h.uid === uid); if (!me || me.ref === n) return;
    const other = hist[hi].find((h) => h.ref === n);
    commit(hist[hi].map((h) => (h.uid === uid ? { ...h, ref: n } : other && h.uid === other.uid ? { ...h, ref: me.ref } : h)));
    setMsg(other ? `Holes ${me.ref} and ${n} swapped numbers.` : `Hole ${me.ref} is now hole ${n}.`);
  };
  const applySuggestion = () => { if (!rep?.suggestion) return; const m = new Map(rep.suggestion.mapping.map((x) => [x.ref, x.num])); commit(hist[hi].map((h) => (m.has(h.ref) ? { ...h, ref: m.get(h.ref)! } : h))); setMsg("Suggested numbering applied to the draft — review, then save."); };
  const addHole = (want?: number) => {
    const used = new Set(hist[hi].map((h) => h.ref)); let n = want && !used.has(want) ? want : 1; while (used.has(n) && n < 36) n++;
    if (used.has(n)) return;
    const h: DHole = { uid: `n${Date.now()}`, o: null, ref: n, par: null, line: [], tee: null, greenC: null, green: null, tees: [], fairways: [], hazards: [], marks: [], teePts: {} };
    commit([...hist[hi], h]); setSelHole(h.uid); setTool("tee"); setMsg(`Hole ${n} added — tap the map to place its tee, then its green.`);
  };
  const shapeOf = (h: DHole, s: NonNullable<Sel>): Pt[] | null => s.kind === "line" ? h.line : s.kind === "mark" ? h.marks[s.idx]?.pts || null : s.kind === "green" ? h.green || null : s.kind === "teebox" ? h.tees[s.idx] || null : s.kind === "fairway" ? h.fairways[s.idx] || null : (h.hazards.filter((z) => z.kind === s.kind)[s.idx]?.poly || null);
  const withShape = (h: DHole, s: NonNullable<Sel>, r: Pt[] | null): DHole => {
    if (s.kind === "line") return { ...h, line: r || [] };
    if (s.kind === "mark") return { ...h, marks: r && r.length ? h.marks.map((m, i) => (i === s.idx ? { ...m, pts: r } : m)) : h.marks.filter((_, i) => i !== s.idx) };
    if (s.kind === "green") return { ...h, green: r, greenC: r && r.length >= 3 ? ([Number(centroid(r)[0].toFixed(7)), Number(centroid(r)[1].toFixed(7))] as Pt) : h.greenC };
    if (s.kind === "teebox") return { ...h, tees: r ? h.tees.map((t, i) => (i === s.idx ? r : t)) : h.tees.filter((_, i) => i !== s.idx) };
    if (s.kind === "fairway") return { ...h, fairways: r ? h.fairways.map((t, i) => (i === s.idx ? r : t)) : h.fairways.filter((_, i) => i !== s.idx) };
    let k = -1; const hz = h.hazards.map((z) => { if (z.kind !== s.kind) return z; k++; return k === s.idx ? (r ? { ...z, poly: r } : null) : z; }).filter(Boolean) as Hz[];
    return { ...h, hazards: hz };
  };
  const deleteSel = () => {
    if (!cur || !sel) return; const r = shapeOf(cur, sel); if (!r) return;
    const min = sel.kind === "line" ? 2 : sel.kind === "mark" ? 1 : 3;
    if (sel.v != null && r.length > min) { commit(patch(cur.uid, (h) => withShape(h, sel, r.filter((_, i) => i !== sel.v)))); setSel({ ...sel, v: null }); }
    else if (sel.kind !== "line") { commit(patch(cur.uid, (h) => withShape(h, sel, null))); setSel(null); }
  };
  const finishDraw = () => {
    if (!cur) return; const pts = draw; setDraw([]);
    if (tool === "line") { if (pts.length >= 2) commit(patch(cur.uid, (h) => ({ ...h, line: pts, tee: h.tee || pts[0], greenC: h.greenC || pts[pts.length - 1] }))); }
    else if (pts.length >= 1 && pts.length < 3 && (tool === "bunker" || tool === "water" || tool === "fairway")) { const k = tool; commit(patch(cur.uid, (h) => ({ ...h, marks: [...h.marks, { kind: k, pts }] }))); } // a spot or a line
    else if (pts.length >= 3) {
      const t = tool as ShapeKind;
      commit(patch(cur.uid, (h) => t === "green" ? withShape(h, { kind: "green", idx: 0, v: null }, pts) : t === "teebox" ? { ...h, tees: [...h.tees, pts] } : t === "fairway" ? { ...h, fairways: [...h.fairways, pts] } : { ...h, hazards: [...h.hazards, { kind: t, poly: pts }] }));
    }
    setTool("move");
  };
  const pickTool = (t: Tool) => { setDraw([]); if (t !== "measure") setTape([]); setSel(null); setTool(t); };
  // ---- hole navigation (strip, previous / next, arrow keys)
  const openHole = (h: DHole) => { setSelHole(h.uid); setSel(null); setDraw([]); setTape([]); setTool("move"); holeUp(h); };
  const wholeCourse = () => { setSelHole(null); setSel(null); setTool("move"); setDraw([]); fitTo(holes.flatMap(holePts), 0, view?.course); };
  const stepHole = (d: number) => { const o = [...holes].sort((a, b) => a.ref - b.ref); if (!o.length) return; const i = cur ? o.findIndex((h) => h.uid === cur.uid) : d > 0 ? -1 : 0; openHole(o[(i + d + o.length) % o.length]); };
  const removeHole = async () => { if (!cur) return; if (!(await askConfirm(`Remove hole ${cur.ref} from the draft? The published map is not changed until you publish.`, { confirmLabel: "Remove hole" }))) return; commit(hist[hi].filter((h) => h.uid !== cur.uid)); setSelHole(null); setSel(null); setTool("move"); };
  const teeToGreen = () => { if (!cur) return; const a = cur.tee || cur.line[0], b = cur.greenC || cur.line[cur.line.length - 1]; if (!a || !b) return; setDraw([]); setSel(null); setTool("measure"); setTape(cur.line.length >= 3 ? [a, ...cur.line.slice(1, -1), b] : [a, b]); };
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null; if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
    if (openOverlayCount()) return; // a question (or any popup) is open: the shared overlay contract owns the keyboard
    const mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === "z" || e.key === "Z")) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && (e.key === "y" || e.key === "Y")) { e.preventDefault(); redo(); return; }
    if (mod || e.altKey) return;
    if (e.key === "ArrowRight" || e.key === "]" || e.key === "PageDown") { e.preventDefault(); stepHole(1); }
    else if (e.key === "ArrowLeft" || e.key === "[" || e.key === "PageUp") { e.preventDefault(); stepHole(-1); }
    else if (e.key === "Escape") { if (draw.length || tool !== "move") { setDraw([]); setTape([]); setTool("move"); } else if (cur) wholeCourse(); }
  };
  useEffect(() => { const on = (e: KeyboardEvent) => keyRef.current(e); window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on); }, []);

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
        if (kind === "teept") { const nm = Object.keys(h.teePts).sort()[Number(a)]; return nm ? { ...h, teePts: { ...h.teePts, [nm]: ll } } : h; }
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
      else if (kind !== "tee" && kind !== "greenC" && kind !== "teept") setSel({ kind: kind as any, idx: Number(a), v: Number(b) });
      return;
    }
    if (g.type !== "pan" || g.moved) return;
    // a tap
    const ll = U(p.x, p.y);
    if (tool === "measure") { setTape((t) => [...t, ll]); return; }
    if (cur && tool === "tee") { commit(patch(cur.uid, (h) => ({ ...h, tee: ll }))); setTool(cur.greenC ? "move" : "greenC"); return; }
    if (cur && tool === "teept") { if (teeSel) commit(patch(cur.uid, (h) => ({ ...h, teePts: { ...h.teePts, [teeSel]: ll } }))); return; }
    if (cur && tool === "greenC") { commit(patch(cur.uid, (h) => ({ ...h, greenC: ll, line: h.line.length >= 2 ? h.line : h.tee ? [h.tee, ll] : h.line }))); setTool("move"); return; }
    if (cur && tool !== "move") { setDraw((d) => [...d, ll]); return; }
    if (g.shape && cur) { const [kind, idx] = String(g.shape).split(":"); setSel({ kind: kind as any, idx: Number(idx), v: null }); return; }
    if (g.hole) { const h = holes.find((x) => x.uid === g.hole); if (h) { setSelHole(h.uid); setSel(null); holeUp(h); } return; }
    setSel(null);
  };
  const onWheel = (e: React.WheelEvent) => { const p = local(e); zoomAt(e.deltaY < 0 ? 1.25 : 0.8, p.x, p.y); };

  // ---- server
  const errText = (d: any) => d.error === "stale-map" ? "Someone changed this map meanwhile. It has been reloaded; your draft is kept." : d.error === "evidence-required" ? "Evidence is required for a verified map (at least a few words on what you checked)." : d.error === "no-changes" ? "Nothing to publish." : d.error === "no-draft" ? "There is no draft to publish." : d.error === "far-override-short" ? "Not saved: the override reason needs at least 12 characters." : d.error === "assoc-override-required" ? "Not published: this map does not match the scorecard and no override reason was given." : d.error === "far-from-course" ? `Not saved: ${d.far?.holes?.length ? `hole${d.far.holes.length > 1 ? "s" : ""} ${d.far.holes.slice(0, 12).join(", ")}` : "part of the map"} would be ${d.far?.maxM ? (d.far.maxM / 1000).toFixed(1) + " km" : "a long way"} from this course's stored location. Correct the location, or save again and give an override reason.` : d.error === "renumber-collision" ? "Two holes would share a number — give each hole its own number." : d.error === "provider-unavailable" ? "Couldn't reach OpenStreetMap just now — try again in a minute." : d.error === "no-geometry" ? "OpenStreetMap has no golf holes drawn here." : d.error === "bad-shape" || d.error === "bad-point" ? `Hole ${d.ref}: that ${d.field || "point"} isn't a valid shape.` : "Couldn't save the map.";
  const post = async (body: any) => (await fetch("/api/admin/courses/mapedit", { method: "POST", headers: H8, body: JSON.stringify(body) })).json();
  // Preview: the server builds what the draft would publish and stamps it exactly as a golfer's request is stamped.
  const doReview = async () => {
    setBusy("review"); setMsg("");
    try { if (!(await saveDraft(hist[hi], true))) { setMsg("Couldn't save the draft — check the connection."); return; } const d: any = await wf("mappreview", {}); if (d.ok) { setReview(d); setRevs(null); } else setMsg(errText(d)); }
    catch { setMsg("Couldn't build the preview — check the connection."); } finally { setBusy(""); }
  };
  const askOverride = (failing: number[]) => askText(`This map does not match the scorecard${failing.length ? ` (hole${failing.length > 1 ? "s" : ""} ${failing.slice(0, 12).join(", ")})` : ""}. To publish it anyway, state the evidence: what shows the map is right and the scorecard is not.`, { required: true, confirmLabel: "Publish with override" });
  // The far-from-course rule (the one a golfer's pin is held to): a save that places geometry over the limit from the
  // course's stored location is refused until the administrator gives a reason, which is recorded with the revision.
  const askFar = (far: any) => askText(`${far?.holes?.length ? `Hole${far.holes.length > 1 ? "s" : ""} ${far.holes.slice(0, 12).join(", ")}` : "Part of this map"} would be ${far?.maxM ? (far.maxM / 1000).toFixed(1) + " km" : "a long way"} from this course's stored location (the limit is ${far?.limitM ? far.limitM / 1000 : 5} km). If the position is right, say why (for example: the stored location is wrong and is being corrected). The reason is recorded.`, { required: true, confirmLabel: "Save with override" });
  const withFar = async (send: (geoOverride: string) => Promise<any>): Promise<any> => {
    let d: any = await send("");
    if (!d.ok && d.error === "far-from-course") { setBusy(""); const why = ((await askFar(d.far)) || "").trim(); if (why.length < 12) { if (why) d = { ...d, error: "far-override-short" }; return d; } setBusy("save"); d = await send(why); }
    return d;
  };
  // Publish the draft: golfers receive the published revision. Reason always; evidence on a verified map.
  const publish = async (verify = false) => {
    if (!view) return;
    if (!(await saveDraft(hist[hi], true))) { setMsg("Couldn't save the draft — check the connection."); return; }
    const reason = await askText(verify ? "Why is this map correct? (what you checked)" : "Why are you publishing this map? Golfers receive it as soon as it is published.", { required: true, confirmLabel: verify || view.saved?.verified ? "Continue" : "Publish" });
    if (!reason) return;
    let evidence = "";
    if (verify || view.saved?.verified) { evidence = (await askText(verify ? "Evidence for verifying (e.g. walked the course, club yardage book, survey)" : "This map is verified. Evidence for the change:", { required: true, confirmLabel: verify ? "Publish verified" : "Publish" })) || ""; if (!evidence) return; }
    let override = "";
    if (rep?.status === "mismatch") { override = (await askOverride(rep.holes.filter((h) => h.verdict === "fails").map((h) => h.num))) || ""; if (!override) return; }
    setBusy("save"); setMsg("");
    try {
      let d: any = await withFar((geoOverride) => wf("mappublish", { baseVersion, reason, evidence, override, verify, geoOverride }));
      if (!d.ok && d.error === "assoc-override-required" && !override) { setBusy(""); override = (await askOverride(d.assoc?.failing || [])) || ""; if (!override) { setMsg(errText(d)); return; } setBusy("save"); d = await withFar((geoOverride) => wf("mappublish", { baseVersion, reason, evidence, override, verify, geoOverride })); }
      if (d.ok) { await load(layout, true); onChanged?.(); setMsg(`Published version ${d.version}${d.verified ? ", verified" : ""}${d.override ? ", with an override (recorded)" : ""}.`); }
      else { setMsg(errText(d)); if (d.error === "stale-map") await load(layout, true); }
    } catch { setMsg("Couldn't publish — check the connection."); } finally { setBusy(""); }
  };
  // Direct, audited server operations that are not draft edits: verify the published map, or take an OpenStreetMap course.
  const save = async (extra: Record<string, unknown> = {}, verify = false) => {
    const reason = await askText(verify ? "Why is this map correct? (what you checked)" : "Why are you changing this map?", { required: true, confirmLabel: verify || view.saved?.verified ? "Continue" : "Publish" });
    if (!reason) return;
    let evidence = "";
    if (verify || view.saved?.verified) { evidence = (await askText(verify ? "Evidence for verifying (e.g. walked the course, club yardage book, survey)" : "This map is verified. Evidence for the change:", { required: true, confirmLabel: verify ? "Verify map" : "Publish" })) || ""; if (!evidence) return; }
    setBusy("save"); setMsg("");
    try {
      const d: any = await withFar((geoOverride) => post(verify ? { id: courseId, layout: view.layout, baseVersion: view.saved.version, reason, evidence, verify: true } : { id: courseId, layout: view.layout, baseVersion, create: !view.saved, edits: [], ...extra, reason, evidence, geoOverride }));
      if (d.ok) { await load(layout, true); onChanged?.(); setMsg(verify ? "Map verified." : `Published version ${d.version}.`); }
      else { setMsg(errText(d)); if (d.error === "stale-map") await load(layout, true); }
    } catch { setMsg("Couldn't save — check the connection."); } finally { setBusy(""); }
  };
  // Revision history: every published revision, who / when / why; restore one as a NEW revision.
  const openHistory = async () => {
    setBusy("revs"); setMsg("");
    try { const d: any = await (await fetch(`/api/admin/courses/maprevs?id=${encodeURIComponent(courseId)}${view?.layout ? `&layout=${encodeURIComponent(view.layout)}` : ""}`, { headers: H8 })).json(); if (d.ok) { setRevs(d); setReview(null); } else setMsg("Couldn't load the history."); }
    catch { setMsg("Couldn't load the history — check the connection."); } finally { setBusy(""); }
  };
  const restore = async (r: any) => {
    if (dirty && !(await askConfirm("You have a draft. Restoring publishes the earlier revision; your draft is kept and will need to be checked against it.", { confirmLabel: "Continue" }))) return;
    const reason = await askText(`Why restore version ${r.version}? It is published as a new revision; nothing is deleted.`, { required: true, confirmLabel: "Continue" });
    if (!reason) return;
    let evidence = "";
    if (view.saved?.verified || r.verified) { evidence = (await askText("A verified map is involved. Evidence for the restore:", { required: true, confirmLabel: "Restore" })) || ""; if (!evidence) return; }
    setBusy("save"); setMsg("");
    try {
      let d: any = await withFar((geoOverride) => wf("maprestore", { rev: r.id, baseVersion, reason, evidence, geoOverride }));
      if (!d.ok && d.error === "assoc-override-required") { setBusy(""); const override = (await askOverride(d.assoc?.failing || [])) || ""; if (!override) { setMsg(errText(d)); return; } setBusy("save"); d = await withFar((geoOverride) => wf("maprestore", { rev: r.id, baseVersion, reason, evidence, override, geoOverride })); }
      if (d.ok) { await load(layout, true); onChanged?.(); setRevs(null); setMsg(`Version ${r.version} restored as version ${d.version}.`); }
      else { setMsg(d.error === "no-changes" ? "That revision is already the published map." : errText(d)); if (d.error === "stale-map") await load(layout, true); }
    } catch { setMsg("Couldn't restore — check the connection."); } finally { setBusy(""); }
  };
  const loadOsm = async () => {
    setBusy("osm"); setMsg("");
    try { const r = await fetch(`/api/admin/courses/osmcourses?id=${encodeURIComponent(courseId)}`, { headers: H8 }); const d: any = await r.json(); if (d.ok) setOsm(d); else { setOsm(null); setMsg(errText(d)); } }
    catch { setMsg("Couldn't reach the map service — try again."); } finally { setBusy(""); }
  };
  const useOsm = async (c: any) => {
    if (dirty && !(await askConfirm("Replace the draft with this OpenStreetMap course? Your unsaved changes will be lost.", { confirmLabel: "Replace" }))) return;
    setHist([base]); setHi(0);
    await save({ useOsm: { osmId: c.osmId, sig: c.sig, ...(c.loop ? { loop: c.loop } : {}) } });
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
  const tapeSegs = tape.slice(1).map((p, i) => geoYards(tape[i], p));
  const tapeYds = tape.length > 1 ? Math.round(tapeSegs.reduce((a, b) => a + b, 0)) : null;
  const tapeM = tape.length > 1 ? Math.round(tape.slice(1).reduce((a, p, i) => a + geoMeters(tape[i], p), 0)) : null;
  const teeNames: string[] = useMemo(() => [...new Set(((view?.course?.tees || []) as any[]).map((t) => String(t?.name || "").trim()).filter(Boolean))].slice(0, 12), [view]);
  const teeSel = teeNames.includes(teeName) ? teeName : teeNames[0] || "";
  // a scale bar: the fallback map (no imagery) still shows how far things are
  const scale = (() => { if (size.w < 120) return null; const per = geoYards(U(size.w / 2 - 50, size.h / 2), U(size.w / 2 + 50, size.h / 2)) / 100; if (!(per > 0)) return null; const nice = [5, 10, 25, 50, 100, 200, 500, 1000, 2000].reduce((a, b) => (Math.abs(b / per - 90) < Math.abs(a / per - 90) ? b : a)); return { px: nice / per, yds: nice }; })();
  const holeNums = useMemo(() => { const n = new Set<number>(); cardHoles.forEach((c: any, i: number) => n.add(view?.layout ? i + 1 : Number(c.num))); holes.forEach((h) => n.add(h.ref)); return [...n].filter((x) => Number.isInteger(x) && x > 0).sort((a, b) => a - b); }, [cardHoles, holes, view]);
  const shown = cur ? [cur] : holes;
  const handle = (id: string, p: Pt, cls: string, on = false) => { const [x, y] = S(p); return <g key={id}><circle cx={x} cy={y} r={17} className="mw-hit" data-h={id} /><circle cx={x} cy={y} r={on ? 8 : 6} className={`mw-handle ${cls} ${on ? "on" : ""}`} data-h={id} /></g>; };
  const course = view?.course;
  const drawing = cur && tool !== "move" && tool !== "tee" && tool !== "greenC" && tool !== "measure";
  const fitOf = (num: number) => rep?.holes.find((h) => h.num === num) || null;
  // P12R3 — the unit of the scorecard's distances: recorded by an administrator, declared by the card's source,
  // inferred from the mapped lengths (said so), or not known (read as yards).
  const cardUnit = (() => { const rec = course?.unit === "m" || course?.unit === "yd" ? course.unit : null; const inf = rep?.unit && rep.unit.source !== "assumed" ? rep.unit : null;
    const unit: "m" | "yd" = rec || (inf ? inf.unit : "yd"); const how = rec ? (course?.unitRecorded ? "recorded" : "declared") : inf ? inf.source : "unknown";
    return { unit, how, abbr: unit === "m" ? "m" : "yds", word: unit === "m" ? "metres" : "yards" }; })();
  const inCard = (yds: number | null | undefined) => (yds == null ? null : cardUnit.unit === "m" ? Math.round(yds / M2Y) : yds);
  // the current hole's scorecard rows (every tee) beside what is mapped
  const curCard = (() => {
    if (!cur) return null; const idx = cardHoles.findIndex((c: any, i: number) => (view?.layout ? i + 1 : c.num) === cur.ref); const c: any = idx >= 0 ? cardHoles[idx] : null;
    const m = measureHole(cur); const f = fitOf(cur.ref); const g = cur.greenC || null;
    // P12R3 — per-tee numbers are shown and compared in the CARD's unit (a metric card is not read as yards)
    const tees = ((course?.tees || []) as any[]).map((t) => { const th = c ? (t.holes || []).find((x: any) => x.num === c.num && (x.nine || "") === (c.nine || "")) : null; const p = cur.teePts[String(t?.name || "").trim()] || null; return { name: String(t?.name || "Tee"), yards: th && Number(th.yards) > 0 ? Number(th.yards) : null, mapped: p && g ? Math.round(geoYards(p, g) / (cardUnit.unit === "m" ? M2Y : 1)) : null }; });
    const warn: string[] = [];
    if (f && (f.verdict === "fails" || f.verdict === "loose")) warn.push(...f.notes.slice(0, 3));
    for (const t of tees) if (t.yards && t.mapped != null && Math.abs(t.mapped - t.yards) > Math.max(25, t.yards * 0.08)) warn.push(`${t.name}: mapped ${t.mapped} ${cardUnit.abbr} from its tee point, the card says ${t.yards}. Check the tee point or the green.`);
    if (rep?.suggestion && rep.suggestion.mapping.some((x) => x.ref === cur.ref && x.num !== cur.ref)) warn.push(`Likely the wrong hole number: ${rep.suggestion.detail}.`);
    if (c && c.par && Number(cur.par) && Number(cur.par) !== c.par) warn.push(`OpenStreetMap tags this hole par ${Number(cur.par)}; the scorecard (par ${c.par}) is the authority.`);
    if (!c) warn.push("This hole number is not on the scorecard.");
    if (!cur.greenC) warn.push("No green yet: golfers get no distance on this hole.");
    return { c, m, f, tees, warn };
  })();
  const gHold = (ref: number) => !!review?.golfer && (review.golfer.guidance === "withheld" || (review.golfer.holdHoles || []).includes(ref));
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
          {dirty > 0 && <span className={`cda-chip ${draftInfo.state === "error" ? "bad" : ""}`} data-testid="mw-draft" data-state={draftInfo.state}>{draftInfo.state === "saved" ? `Draft saved${draftInfo.at ? ` ${whenTxt(draftInfo.at)}` : ""}` : draftInfo.state === "error" ? "Draft not saved" : "Saving draft…"}</span>}
          {dirty > 0 && <button className="cda-link mw-discard" onClick={() => void discardDraft()}>Discard draft</button>}
        </div>
        <div className="mw-acts">
          <button className="cda-icon" onClick={undo} disabled={hi === 0} aria-label="Undo"><Undo2 size={18} /></button>
          <button className="cda-icon" onClick={redo} disabled={hi >= hist.length - 1} aria-label="Redo"><Redo2 size={18} /></button>
          <button className="ghostbtn" disabled={!!busy || !view?.location || (!dirty && !view?.saved && !liveShown)} onClick={() => void doReview()}><Eye size={16} /> Preview</button>
          <button className="primary" disabled={(!dirty && !liveShown) || !!busy || !!stale} onClick={() => void publish()}>{busy === "save" ? "Publishing…" : "Publish"}</button>
          {dirty > 0
            ? <button className="ghostbtn" disabled={!!busy || !!stale} onClick={() => void publish(true)}>Publish verified</button>
            : <button className="ghostbtn" disabled={!!busy || !view?.saved} onClick={() => void save({}, true)}>{view?.saved?.verified ? "Re-verify" : "Verify"}</button>}
          <button className="ghostbtn" disabled={!!busy || !view?.location} onClick={() => void openHistory()}><History size={16} /> History</button>
        </div>
      </div>
      {msg && <p className="mw-msg" role="status">{msg}</p>}
      {issue && (
        <div className="mw-issue" data-testid="mw-issue" data-code={issue.code || undefined} role="alert">
          <AlertTriangle size={18} aria-hidden />
          <span><b>{issue.hole ? `Hole ${issue.hole}` : "This map"}</b>{issue.msg ? ` ${issue.msg}` : issue.code && MC_LABEL[issue.code] ? ` ${MC_LABEL[issue.code]}` : ""}{issue.hole && view && !holes.some((h) => h.ref === issue.hole) ? (view.liveState === "unreachable" ? " (Nothing is published, and OpenStreetMap could not be reached just now, so this hole cannot be shown.)" : liveShown ? " (This hole is not in the OpenStreetMap build golfers are served.)" : " (This hole is not mapped yet.)") : ""}</span>
          <button className="cda-icon sm" onClick={() => setIssue(null)} aria-label="Dismiss the issue"><X size={14} /></button>
        </div>
      )}
      {view && view.location && !view.saved && view.liveState && (
        <p className="mw-live" data-testid="mw-live" data-state={view.liveState} role="status">
          {view.liveState === "served"
            ? <>Nothing is published for this course. This is the OpenStreetMap build golfers are served now{view.live?.osmName ? ` (${view.live.osmName})` : ""}: {view.live.holes.length} hole{view.live.holes.length === 1 ? "" : "s"}{view.live.guidance === "withheld" ? ", all distances withheld" : view.live.hold?.length ? `, hole${view.live.hold.length > 1 ? "s" : ""} ${view.live.hold.join(", ")} held (no distances shown)` : ""}. It is not saved{view.draft ? "; your draft started from it" : ""}. Correct it here and publish to make it this course's map.</>
            : view.liveState === "unreachable" ? "Nothing is published for this course, and OpenStreetMap could not be reached just now, so the build golfers are served cannot be shown. Try again shortly."
            : "Nothing is published for this course and OpenStreetMap has no holes drawn here: golfers get no map. Draw the holes here, or use the Course Mapper."}
        </p>)}
      <LoopAssign adminKey={adminKey} courseId={courseId} onChanged={() => { void load(layout, true); onChanged?.(); }} />
      {view && <EarlierMap adminKey={adminKey} courseId={courseId} layout={layout} view={view} onChanged={() => { void load(layout, true); onChanged?.(); }} />}
      {view && <ConflictResolve key={`${view.integrity?.cardRev}|${view.integrity?.geoSig}|${(view.integrity?.hold || []).join(",")}`} adminKey={adminKey} courseId={courseId} layout={layout} view={view} onChanged={() => { void load(layout, true); onChanged?.(); }} />}
      {stale && (
        <div className="mw-suggest" data-testid="mw-stale">
          <span>The published map changed (now version {baseVersion}) after this draft was started on version {stale.from}. Your draft is kept and has not been published.</span>
          <button className="ghostbtn" onClick={keepDraft}>Keep my draft</button>
          <button className="ghostbtn" onClick={() => void discardDraft()}>Discard draft</button>
        </div>
      )}
      {rep?.suggestion && (
        <div className="mw-suggest" data-testid="mw-suggest">
          <span>The hole numbers look wrong: {rep.suggestion.detail}.</span>
          <button className="ghostbtn" onClick={applySuggestion}>Apply suggested numbering</button>
        </div>
      )}
      {review && (
        <div className="mw-review" data-testid="mw-review">
          <div className="mw-review-h"><b>Preview: what golfers would receive</b><button className="cda-icon" onClick={() => setReview(null)} aria-label="Close preview"><X size={18} /></button></div>
          {(() => { const g = review.golfer || {}; const withheld = g.guidance === "withheld"; const held: number[] = g.holdHoles || []; const st = !g.available ? "unavailable" : g.geoState || "unchecked";
            return (
              <>
                <p className={`mw-pv-state ${withheld || !g.available ? "bad" : held.length ? "warn" : "ok"}`} data-testid="mw-pv-state" data-geo={st}>
                  {!g.available ? "Golfers get no map: no hole has a green yet." : withheld ? "Golfers are shown NO distances: this map does not match the scorecard and is not verified." : GEO_LABEL[st] || "Golfers see distances"}
                  {!withheld && held.length ? ` Held back (shown as being checked): hole${held.length > 1 ? "s" : ""} ${held.join(", ")}.` : ""}
                  {g.conflict && g.conflict.length ? ` Verified, but flagged for review: hole${g.conflict.length > 1 ? "s" : ""} ${g.conflict.join(", ")}.` : ""}
                </p>
                {g.available && <div className="mw-pv-holes" data-testid="mw-pv-holes">{(review.measures || []).map((m: any) => <span key={m.ref} className={`mw-pv-hole ${gHold(m.ref) ? "held" : ""}`}><b>{m.ref}</b>{gHold(m.ref) ? "no distance" : m.hasGreen ? (m.lineYds ?? m.straightYds) != null ? `${m.lineYds ?? m.straightYds} yds` : "green only" : "not mapped"}</span>)}</div>}
              </>
            ); })()}
          <b className="mw-pv-sub">{!review.draft ? "No draft: this is the published map" : `${review.changes.length} change${review.changes.length === 1 ? "" : "s"} in the draft`}</b>
          <ul>{review.changes.slice(0, 40).map((c: any, i: number) => <li key={i}>{c.ref ? `Hole ${c.ref}: ` : ""}{c.field === "number" ? `number ${c.from} → ${c.to}` : c.field === "holes" ? `${c.from} → ${c.to}` : c.field === "map" ? "new map started" : c.field === "hole" ? String(c.to) : `${String(c.field).replace(/-/g, " ")}${typeof c.to === "string" || typeof c.to === "number" ? ` (${c.to})` : " moved"}`}</li>)}</ul>
          <p className="hint left">{review.draft ? "Nothing is published yet. Publishing records who changed it and why." : "Golfers receive this now."}</p>
        </div>
      )}
      {revs && (
        <div className="mw-review mw-revs" data-testid="mw-revs">
          <div className="mw-review-h"><b>Revision history</b><button className="cda-icon" onClick={() => setRevs(null)} aria-label="Close history"><X size={18} /></button></div>
          {!(revs.revisions || []).length && <p className="hint left">No published revisions yet. The first publish starts the history.</p>}
          {(revs.revisions || []).map((r: any) => (
            <div className="mw-rev" key={r.id} data-rev={r.version}>
              <div className="mw-rev-main">
                <b>Version {r.version}{r.version === revs.version ? " (published)" : ""}</b>
                <span>{REV_LABEL[r.op] || r.op} · {whenTxt(r.at)} · {r.by || "unknown"} · {r.holes} hole{r.holes === 1 ? "" : "s"}{r.fromRev ? " · from an earlier revision" : ""}</span>
                {r.reason && <span className="mw-rev-why">{r.reason}</span>}
                {r.evidence && <span className="mw-rev-why">Evidence: {r.evidence}</span>}
                {r.override && <span className="mw-rev-why bad">Override: {r.override}</span>}
              </div>
              <span className="cda-chips">
                {r.verified && <span className="cda-chip ok">Verified</span>}
                {r.assoc && r.assoc.status !== "unknown" && <span className={`cda-chip ${r.assoc.status === "ok" ? "ok" : r.assoc.status === "mismatch" ? "bad" : "warn"}`}>{r.assoc.status === "ok" ? "Matched the scorecard" : r.assoc.status === "mismatch" ? "Did not match" : "Partly matched"}</span>}
              </span>
              {r.version !== revs.version && <button className="ghostbtn" disabled={!!busy} onClick={() => void restore(r)}>Restore</button>}
            </div>
          ))}
          <p className="hint left">Restoring publishes that revision again as a new version. Nothing is deleted.</p>
        </div>
      )}
      {view?.location && (
        <div className="mw-strip" role="group" aria-label="Holes" data-testid="mw-strip">
          <button className="cda-icon" onClick={() => stepHole(-1)} disabled={!holes.length} aria-label="Previous hole"><ChevronLeft size={18} /></button>
          <div className="mw-strip-nums">
            <button className={`mw-hbtn all ${!cur ? "on" : ""}`} aria-pressed={!cur} onClick={wholeCourse}>All</button>
            {holeNums.map((n) => { const h = holes.find((x) => x.ref === n); const f = fitOf(n);
              return <button key={n} className={`mw-hbtn ${cur && h && cur.uid === h.uid ? "on" : ""} ${h ? "" : "none"} ${f?.verdict === "fails" ? "bad" : ""} ${issue?.hole === n ? "issue" : ""}`} aria-pressed={!!(cur && h && cur.uid === h.uid)} aria-label={`Hole ${n}${h ? "" : ", not mapped: add it"}${issue?.hole === n ? ", has an issue" : ""}`} onClick={() => (h ? openHole(h) : addHole(n))}>{n}</button>; })}
          </div>
          <button className="cda-icon" onClick={() => stepHole(1)} disabled={!holes.length} aria-label="Next hole"><ChevronRight size={18} /></button>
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
                  {h.marks.map((m, i) => { const on = !!cur && sel?.kind === "mark" && sel.idx === i; if (m.pts.length === 1) { const [x, y] = S(m.pts[0]); return <circle key={`m${i}`} cx={x} cy={y} r={7} className={`mw-mk mw-mk-${m.kind} ${on ? "sel" : ""}`} data-s={cur ? `mark:${i}` : undefined} data-hole={cur ? undefined : h.uid} />; } return <path key={`m${i}`} d={path(m.pts, false)} className={`mw-mkline mw-mk-${m.kind} ${on ? "sel" : ""}`} data-s={cur ? `mark:${i}` : undefined} data-hole={cur ? undefined : h.uid} />; })}
                  {issue?.hole === h.ref && (h.greenC || h.line.length > 0) && (() => { const [x, y] = S(h.greenC || h.line[h.line.length - 1]); return <circle cx={x} cy={y} r={24} className="mw-issue-ring" data-testid="mw-issue-ring" />; })()}
                  {!cur && (h.greenC || h.line.length > 0) && (() => { const [x, y] = S(h.greenC || h.line[h.line.length - 1]); const f = fitOf(h.ref); return <g data-hole={h.uid} className="mw-tag"><circle cx={x} cy={y} r={13} className={`mw-num ${f?.verdict === "fails" ? "bad" : ""} ${issue?.hole === h.ref ? "issue" : ""}`} data-hole={h.uid} /><text x={x} y={y + 4.5} textAnchor="middle" data-hole={h.uid}>{h.ref}</text></g>; })()}
                </g>
              ))}
              {cur && tool === "move" && (
                <g>
                  {sel && (shapeOf(cur, sel) || []).map((p, i) => handle(`${sel.kind}:${sel.idx}:${i}`, p, "v", sel.v === i))}
                  {(!sel || sel.kind !== "line") && cur.line.map((p, i) => handle(`line:0:${i}`, p, "ln"))}
                  {Object.keys(cur.teePts).sort().map((nm, i) => { const [x, y] = S(cur.teePts[nm]); return <g key={`tp${nm}`}>{handle(`teept:${i}`, cur.teePts[nm], "teept")}<text x={x + 11} y={y + 4} className="mw-teept-lbl">{nm}</text></g>; })}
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
              <button className="cda-icon" onClick={wholeCourse} aria-label="Whole course"><Maximize2 size={18} /></button>
              <button className={`cda-icon ${imagery ? "on" : ""}`} onClick={() => setImagery(!imagery)} aria-label={imagery ? "Hide satellite imagery" : "Show satellite imagery"} aria-pressed={imagery}><Layers size={18} /></button>
            </div>
            {tape.length > 0 && (
              <div className="mw-tapeout" data-testid="mw-tape">
                <span className="mw-tape-tot">{tapeYds != null ? `${tapeYds} yds · ${tapeM} m` : "Tap the next point"}</span>
                {tape.length > 1 && <button className="cda-icon sm" onClick={() => setTape((t) => t.slice(0, -1))} aria-label="Remove the last measured point"><Undo2 size={14} /></button>}
                <button className="cda-icon sm" onClick={() => setTape([])} aria-label="Clear measurement"><X size={14} /></button>
                {tapeSegs.length > 1 && <ol className="mw-tape-segs" data-testid="mw-tape-segs">{tapeSegs.map((y, i) => <li key={i}>{ydm(y)}</li>)}</ol>}
              </div>
            )}
            {scale && <div className="mw-scale" style={{ width: Math.round(scale.px) }} data-testid="mw-scale">{scale.yds} yds · {Math.round(scale.yds / M2Y)} m</div>}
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
                <button className="mw-tool" disabled={!(cur.tee || cur.line[0]) || !(cur.greenC || cur.line.length > 1)} onClick={teeToGreen}><Ruler size={15} /> Tee to green</button>
                {teeNames.length > 0 && <>
                  <button className={`mw-tool ${tool === "teept" ? "on" : ""}`} aria-pressed={tool === "teept"} onClick={() => pickTool("teept")}><MapPin size={15} /> {TOOL_LABEL.teept}</button>
                  {tool === "teept" && <select className="mw-teesel" aria-label="Tee set to place" value={teeSel} onChange={(e) => setTeeName(e.target.value)}>{teeNames.map((n) => <option key={n} value={n}>{n}</option>)}</select>}
                  {tool === "teept" && cur.teePts[teeSel] && <button className="mw-tool del" onClick={() => commit(patch(cur.uid, (h) => { const t = { ...h.teePts }; delete t[teeSel]; return { ...h, teePts: t }; }))}><Trash2 size={15} /> Remove {teeSel} point</button>}
                </>}
                {tool === "move" && !sel && <button className="mw-tool del" onClick={() => void removeHole()}><Trash2 size={15} /> Remove hole</button>}
                {drawing && <><button className="mw-tool go" disabled={draw.length < (tool === "line" ? 2 : tool === "bunker" || tool === "water" || tool === "fairway" ? 1 : 3)} onClick={finishDraw}><Check size={15} /> Finish {TOOL_LABEL[tool].toLowerCase()}</button><button className="mw-tool" onClick={() => { setDraw([]); setTool("move"); }}><X size={15} /> Cancel</button></>}
                {tool === "move" && sel && <button className="mw-tool del" onClick={deleteSel}><Trash2 size={15} /> {sel.v != null ? "Remove point" : sel.kind === "line" ? "Select a point to remove" : sel.kind === "mark" ? "Delete mark" : `Delete ${TOOL_LABEL[sel.kind as Tool].toLowerCase()}`}</button>}
                <span className="mw-hint">{tool === "move" ? (sel ? "Drag a point to move it. Tap a point to select it." : "Drag the tee, the flag or a centerline point. Tap a shape to edit it.") : tool === "tee" ? "Tap where the tee is." : tool === "greenC" ? "Tap the centre of the green." : tool === "measure" ? "Tap two points for a distance; keep tapping to measure around a dogleg." : tool === "teept" ? `Tap where the ${teeSel} tee is on this hole.` : tool === "line" ? "Tap along the hole from tee to green, then Finish." : tool === "bunker" || tool === "water" || tool === "fairway" ? `Tap around the ${TOOL_LABEL[tool].toLowerCase()}, then Finish. One point marks a spot, two a line.` : `Tap around the ${TOOL_LABEL[tool].toLowerCase()}, then Finish.`}</span>
              </>
            ) : (
              <>
                <button className={`mw-tool ${tool === "measure" ? "on" : ""}`} aria-pressed={tool === "measure"} onClick={() => pickTool(tool === "measure" ? "move" : "measure")}><Ruler size={15} /> Measure</button>
                <button className="mw-tool" onClick={() => addHole()}><Plus size={15} /> Add a hole</button>
                <button className="mw-tool" disabled={!!busy || !view?.location} onClick={() => void loadOsm()}><RefreshCw size={15} /> {busy === "osm" ? "Checking OpenStreetMap…" : "OpenStreetMap courses here"}</button>
                <span className="mw-hint">{holes.length ? "Tap a hole to edit it." : view && !view.location ? "This course has no saved location yet — set it on the Scorecard tab first." : "No holes yet: find them in OpenStreetMap, or tap a hole number to place its tee and green on the map."}</span>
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
          {cur && curCard && (
            <div className="mw-holecard" data-testid="mw-holecard">
              <div className="mw-hc-h"><b>Hole {cur.ref}</b><span>{curCard.c ? `Par ${curCard.c.par ?? "—"}${curCard.c.si != null ? ` · Stroke index ${curCard.c.si}` : ""}` : "Not on the scorecard"}</span>
                {curCard.f && curCard.f.verdict !== "unknown" && <span className={`cda-chip ${curCard.f.verdict === "fits" ? "ok" : curCard.f.verdict === "fails" ? "bad" : "warn"}`}>{curCard.f.verdict === "fits" ? "Fits the card" : curCard.f.verdict === "fails" ? "Does not fit" : "Loose fit"}</span>}</div>
              <div className="mw-hc-len" data-testid="mw-hc-len">Mapped: {curCard.m.lineYds != null ? <b>{ydm(curCard.m.lineYds)}</b> : <b>—</b>} along the centerline{curCard.m.straightYds != null && curCard.m.straightYds !== curCard.m.lineYds ? `, ${ydm(curCard.m.straightYds)} straight` : ""}</div>
              {curCard.tees.length > 0 ? (
                <table className="mw-hc-tees"><thead><tr><th>Tee</th><th>Card</th><th>From its point</th></tr></thead>
                  <tbody>{curCard.tees.map((t) => <tr key={t.name}><td>{t.name}</td><td>{t.yards != null ? `${t.yards} ${cardUnit.abbr}` : "—"}</td><td>{t.mapped != null ? `${t.mapped} ${cardUnit.abbr}${t.yards ? ` (${t.mapped - t.yards >= 0 ? "+" : ""}${t.mapped - t.yards})` : ""}` : "no point"}</td></tr>)}</tbody></table>
              ) : curCard.c && Number(curCard.c.yards) > 0 ? <div className="mw-hc-len">Card: {curCard.c.yards} {cardUnit.abbr}</div> : <div className="mw-hc-len">The scorecard has no yardage for this hole.</div>}
              {curCard.warn.length > 0 && <ul className="mw-hc-warn" data-testid="mw-hc-warn">{curCard.warn.map((w, i) => <li key={i}>{w}</li>)}</ul>}
            </div>
          )}
          {(() => { const list = (view?.issues || []).filter((x: any) => x.severity !== "info"); if (!list.length) return null; return (
            <div className="mw-issues" data-testid="mw-issues">
              <b>{liveShown ? "Open problems with the map golfers are served (OpenStreetMap build, not saved)" : "Open problems with the published map"}</b>
              <ul>{list.slice(0, 14).map((x: any, i: number) => { const h = x.hole ? holes.find((y) => y.ref === x.hole) : null; return (
                <li key={i} className={x.severity === "block" ? "bad" : ""}>{x.hole ? <button className="cda-link" onClick={() => { if (h) { setSelHole(h.uid); setSel(null); setTool("move"); holeUp(h); } else addHole(x.hole); }}>Hole {x.hole}</button> : <span>Course</span>} {x.detail}</li>); })}</ul>
              {list.length > 14 && <p className="hint left">and {list.length - 14} more.</p>}
            </div>); })()}
          {cardHoles.length > 0 && <p className="hint left" data-testid="mw-card-unit" data-unit={cardUnit.unit} data-how={cardUnit.how}>Scorecard distances are in <b>{cardUnit.word}</b>{cardUnit.how === "recorded" ? " (recorded for this course)" : cardUnit.how === "declared" ? " (stated by the card's source)" : cardUnit.how === "inferred" ? " — worked out from the mapped lengths, not recorded. Record the unit on the Scorecard tab." : " — no unit is recorded; they are read as yards. Record the unit on the Scorecard tab if this card is metric."}{cardUnit.unit === "m" ? " The map column is shown in metres to match." : ""}</p>}
          <table className="mw-table" data-testid="mw-table">
            <thead><tr><th>Hole</th><th>Par</th><th>Card {cardUnit.abbr}</th><th>Map {cardUnit.abbr}</th><th>Check</th><th>Number</th></tr></thead>
            <tbody>
              {cardHoles.map((c: any, i: number) => {
                const num = view?.layout ? i + 1 : c.num; const h = holes.find((x) => x.ref === num) || null; const m = h ? measureHole(h) : null; const f = fitOf(num);
                const ys = (card || []).find((x) => x.num === num); const lo = ys?.yardsMin ?? ys?.yards ?? null, hi2 = ys?.yardsMax ?? ys?.yards ?? null;
                return (
                  <tr key={`${c.nine || ""}${c.num}`} className={`${cur && h && cur.uid === h.uid ? "on" : ""} ${f?.verdict === "fails" ? "bad" : ""} ${issue?.hole === num ? "issue" : ""}`} onClick={() => { if (!h) { addHole(num); try { boxRef.current?.scrollIntoView({ block: "start" }); } catch { /* */ } } if (h) { setSelHole(h.uid); setSel(null); setTool("move"); holeUp(h); /* phone: the table sits under the map */ try { const r = boxRef.current?.getBoundingClientRect(); if (r && (r.top < 0 || r.top > window.innerHeight * 0.5)) boxRef.current?.scrollIntoView({ block: "start" }); } catch { /* */ } } }}>
                    <td>{c.nine ? `${c.nine} ` : ""}{c.num}</td>
                    <td>{c.par ?? "—"}{h && Number(h.par) && c.par && Number(h.par) !== c.par ? <em className="mw-osmpar" title="OpenStreetMap's par tag differs; the scorecard is used"> (OSM {Number(h.par)})</em> : null}</td>
                    <td>{(() => { if (cardUnit.unit !== "m") return lo == null ? "—" : lo === hi2 ? lo : `${lo}–${hi2}`;
                      // a metric card: the numbers as printed (not converted there and back)
                      const raw = [...((course?.tees || []) as any[]).map((t) => (t.holes || []).find((x: any) => x.num === c.num && (x.nine || "") === (c.nine || ""))?.yards), c.yards].map(Number).filter((v) => v > 0);
                      return raw.length ? (Math.min(...raw) === Math.max(...raw) ? raw[0] : `${Math.min(...raw)}–${Math.max(...raw)}`) : "—"; })()}</td>
                    <td>{m ? (inCard(m.lineYds ?? m.straightYds) ?? "—") : "—"}</td>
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
