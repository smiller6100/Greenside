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
//   - draft -> preview (what golfers would get) -> publish -> verify. Undo / redo. Nothing has to be written (P13): the
//     server records who, when and what; one plain question is asked only when something needs a second look.
// P12R3 — the workflow around the editor: the draft is autosaved on the server and private to administrators;
// Preview shows what a golfer's request would be answered with; Publish makes a new
// revision and golfers get it at once; History lists every revision and restores one as a new revision.
// Also: hole strip + previous / next (buttons, arrow keys), multi-point measuring in yards and metres, tee to green
// along the centerline, a point per scorecard tee set, point / line marks, the hole's scorecard beside the map, and a
// deep link (#/admin/course/<id>/map?layout=&hole=&issue=&msg=) that opens a hole with an issue highlighted.
// Imagery: Esri World Imagery tiles, displayed with attribution and never stored (same terms as the hole view).
// P12F — the base map is a layer of ordinary <img> tiles positioned in screen pixels UNDER a transparent vector layer
// (it was SVG <image> elements a thousandth of a unit wide under a 100,000x scale transform, which gives no load or
// error signal and is the kind of drawing that differs between browser engines). Every tile reports load / error, so
// the editor always says what it is showing: satellite, street map, a plain grid, imagery loading, imagery
// unavailable (retry / switch layer / continue on the grid), or "this course has no location" with the means to set
// one here. Geometry changed while no reference was on screen is flagged on the draft and
// confirmed with one tap when it is published. Full-screen mode, one recentre control, a compact hole readout on the map.
// Licensing and permitted use: docs/review/p12/final/IMAGERY_LICENSING.md.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Undo2, Redo2, Plus, Minus, RotateCcw, RotateCw, Compass, Maximize2, Ruler, MousePointer2, Flag, CircleDot, Spline, Pentagon, Trash2, Check, X, RefreshCw, Layers, ChevronLeft, ChevronRight, History, Eye, AlertTriangle, MapPin, Minimize2, LocateFixed, Search, Activity, Sparkles, BoxSelect, EyeOff, Shapes } from "lucide-react";
import { MC_LABEL } from "./MappingCenter"; // the readable name of an issue code (the code itself is not shown)
import ConflictResolve from "./ConflictResolve"; // P12R3 — verified-map conflict resolution
import EarlierMap from "./EarlierMap"; // P12R3 — assign an earlier, unassigned map
import LoopAssign from "./LoopAssign"; // P12R3 — which OpenStreetMap loop is which nine
import { askConfirm } from "../ui/ask9";
import More from "./More";
import MapDiagnostics, { type DiagSnapshot } from "./MapDiagnostics"; // GAP1(b) — what the map is doing on this device
import { openOverlayCount } from "../../lib/overlay9"; // MODAL9: the one registry of open popups
import { assocReport, measureHole, geoYards, geoMeters, bearingDeg, type CardHole } from "../../lib/holeAssoc";
import { moveTee, moveGreenC } from "../../lib/mapEnds";
import { survey } from "../../lib/survey"; import { stillThere, yardsOf, type Survey } from "../../lib/surveyed"; // a green or a tee marked by standing on it
import HoleHeights from "./HoleHeights";
import { framePts } from "../../lib/holeShapes";
import { stateOfAddress } from "../../lib/usStates";
import { preparedData } from "./preparedData";
import { askNext, confirmed, placeHolesSoon, withAerial, type AerialGround, type Answers, type BuildGround, type BuildResult } from "../../lib/courseBuild"; // Build Course: the holes the map does not number, placed by the scorecard


type Pt = [number, number];
type Hz = { kind: "bunker" | "water"; poly: Pt[]; /** islands */ holes?: Pt[][] };
type Mk = { kind: "bunker" | "water" | "fairway"; pts: Pt[] };   // P12R3: a single point or a polyline (optional in the stored map)
type DHole = { uid: string; o: number | null; ref: number; par?: number | null; line: Pt[]; tee?: Pt | null; greenC?: Pt | null; green?: Pt[] | null; tees: Pt[][]; fairways: Pt[][]; hazards: Hz[]; marks: Mk[]; teePts: Record<string, Pt>; rough: Pt[][]; /** a person looked: there is none on this hole (not the same as "nobody has drawn one") */ none: NoneKind[]; /** placed by GS2, not looked at yet: why there, and the next best place */ prop?: Prop | null; built?: boolean; /** the points that were marked by standing there */ gps?: Survey };
type Prop = { sure: boolean; why: string[]; other?: { line: Pt[]; yards: number | null } };
type NoneKind = "bunker" | "water";
type ShapeKind = "green" | "teebox" | "fairway" | "rough" | "bunker" | "water";
type Tool = "boundary" | "move" | "tee" | "greenC" | "line" | "measure" | "teept" | ShapeKind;
type Sel = { kind: "line" | "mark" | ShapeKind; idx: number; v: number | null } | null;
export type MapLink = { layout?: string | null; hole?: number | null; issue?: string | null; msg?: string | null; /** came from "Build Course": it starts by itself, once */ build?: boolean };
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile";
// The reference layers. Satellite tiles are addressed z/y/x, street-map tiles z/x/y. `maxZ`: deeper views enlarge the
// deepest tiles rather than request levels the service does not have.
type Layer = "sat" | "street" | "grid";
const LAYERS: Record<"sat" | "street", { name: string; maxZ: number; attr: string; url: (z: number, x: number, y: number) => string }> = {
  sat: { name: "Satellite", maxZ: 19, attr: "Imagery © Esri, Maxar, Earthstar Geographics", url: (z, x, y) => `${ESRI}/${z}/${y}/${x}` },
  street: { name: "Street map", maxZ: 19, attr: "Base map © OpenStreetMap contributors", url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png` },
};
const LAYER_NEXT: Record<Layer, Layer> = { sat: "street", street: "grid", grid: "sat" };
const LAYER_NAME: Record<Layer, string> = { sat: "Satellite", street: "Street map", grid: "Plain grid" };
// a coordinate the map may be centred on: finite, on the globe (inside Web Mercator), and not the 0,0 "no value" point
const okLL = (lat: any, lng: any) => lat != null && lng != null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && Math.abs(Number(lat)) <= 85 && Math.abs(Number(lng)) <= 180 && !(Number(lat) === 0 && Number(lng) === 0);
const parseLL = (t: string): Pt | null => { const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(t); if (!m) return null; const la = Number(m[1]), ln = Number(m[2]); return okLL(la, ln) ? [la, ln] : null; };
const TOOL_LABEL: Record<Tool, string> = { move: "Move points", tee: "Tee", greenC: "Green centre", line: "Centerline", measure: "Measure", teept: "Tee set point", green: "Green outline", teebox: "Tee box", fairway: "Fairway", rough: "Rough", bunker: "Bunker", water: "Water", boundary: "Course outline" };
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
  hazards: (h.hazards || []).filter((z: any) => z && (z.kind === "bunker" || z.kind === "water") && Array.isArray(z.poly)).map((z: any) => ({ kind: z.kind, poly: ring(z.poly), ...(Array.isArray(z.holes) && z.holes.length ? { holes: z.holes.map(ring) } : {}) })).filter((z: Hz) => z.poly.length >= 3),
  rough: (h.rough || []).map(ring).filter((r: Pt[]) => r.length >= 3), none: (Array.isArray(h.none) ? h.none : []).filter((k: any) => k === "bunker" || k === "water"),
  ...(fromDraft && h.prop && Array.isArray(h.prop.why) ? { prop: { sure: h.prop.sure === true, why: h.prop.why, ...(h.prop.other?.line?.length > 1 ? { other: { line: ring(h.prop.other.line), yards: h.prop.other.yards ?? null } } : {}) } } : {}), ...(fromDraft && (h.built || h.prop) ? { built: true } : {}), ...(h.gps && typeof h.gps === "object" ? { gps: h.gps } : {}) }));
const geomKey = (h: DHole) => JSON.stringify([h.line, h.tee, h.greenC, h.green, h.tees, h.fairways, h.hazards, h.rough, h.none, h.marks, Object.keys(h.teePts).sort().map((k) => [k, h.teePts[k]])]);
const gpsOf = (h: DHole): Survey | null => { const g = stillThere(h.gps, h); return Object.keys(g).length ? g : null; };
const holePts = (h: DHole): Pt[] => [...h.line, ...(h.tee ? [h.tee] : []), ...(h.greenC ? [h.greenC] : []), ...(h.green || []), ...h.tees.flat(), ...h.fairways.flat(), ...h.hazards.flatMap((z) => framePts(z.poly, h.line) as Pt[]), ...h.marks.flatMap((m) => m.pts), ...Object.values(h.teePts)];
// what the server keeps as the draft: every hole, `o` = its number in the published map it started from
const serDraft = (hs: DHole[]) => hs.map((h) => ({ ref: h.ref, o: h.o, par: h.par ?? null, tee: h.tee || null, greenC: h.greenC || null, line: h.line.length >= 2 ? h.line : [], green: h.green && h.green.length >= 3 ? h.green : null, tees: h.tees, fairways: h.fairways, hazards: h.hazards, rough: h.rough, none: h.none, marks: h.marks, teePts: h.teePts, ...(h.prop ? { prop: h.prop } : {}), ...(h.built ? { built: true } : {}), ...(gpsOf(h) ? { gps: gpsOf(h) } : {}) }));
const dirtyOf = (hs: DHole[], base: DHole[]) => { const b = new Map(base.map((h) => [h.o, h])); const seen = new Set<number>(); let n = 0; for (const h of hs) { const o = h.o != null ? b.get(h.o) : null; if (h.o != null) seen.add(h.o); if (!o || o.ref !== h.ref || geomKey(o) !== geomKey(h)) n++; } for (const h of base) if (h.o != null && !seen.has(h.o)) n++; return n; };
const M2Y = 1.0936133;
const NOREF = "|noref";
const ydm = (y: number) => `${Math.round(y)} yds · ${Math.round(y / M2Y)} m`;
const GEO_LABEL: Record<string, string> = { verified: "Verified map: golfers see distances", plausible: "Golfers see distances", incomplete: "Partly mapped: golfers see distances on the mapped holes", conflicting: "Does not match the scorecard", unavailable: "Golfers get no map", unchecked: "No authoritative scorecard to check against: golfers see distances" };
const REV_LABEL: Record<string, string> = { baseline: "Earlier map", "admin-publish": "Published", "admin-publish-override": "Published with override", "admin-restore": "Restored", "admin-restore-override": "Restored with override", "admin-edit": "Edited", "admin-verify": "Verified", "admin-create": "Started", "admin-replace": "Replaced from OpenStreetMap" };
// The widest text the autosave status can show today (a two-digit hour). The status keeps that width through "Saving" and
// "Saved": when it did not, the bar above the map could wrap as the save answered, and the map moved 50 px under a tap.
const draftFit = () => { const d = new Date(); d.setHours(d.getHours() < 12 ? 10 : 22, 58); return `Draft saved ${whenTxt(d.getTime())}`; };
const whenTxt = (t: number) => { try { return new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch { return ""; } };

export default function MapWorkspace({ adminKey, courseId, onChanged, link }: { adminKey: string; courseId: string; onChanged?: () => void; link?: MapLink | null }) {
  const H8 = { "x-admin-key": adminKey, "content-type": "application/json" };
  const [layout, setLayout] = useState<string | null>(link?.layout || null);
  const [view, setView] = useState<any>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  // The "place its tee, then its green" instruction for a hole just added: worked out from the hole as it is now, so
  // it moves on when the tee is placed and goes away once both are (it used to stay on screen after the hole was done).
  const [placeHint, setPlaceHint] = useState("");
  const [hist, setHist] = useState<DHole[][]>([[]]);
  const [hi, setHi] = useState(0);
  const [live, setLive] = useState<DHole[] | null>(null);          // a drag in progress (not yet in history)
  const [selHole, setSelHole] = useState<string | null>(null);
  const [sel, setSel] = useState<Sel>(null);
  const [tool, setTool] = useState<Tool>("move");
  const [draw, setDraw] = useState<Pt[]>([]);                       // shape / centerline being drawn
  const [tape, setTape] = useState<Pt[]>([]);
  const [layer, setLayer] = useState<Layer>("sat");
  const [tileSt, setTileSt] = useState<Record<string, "ok" | "err">>({}); // every tile reports: loaded or failed
  const [tileGen, setTileGen] = useState(0);                        // "Retry" asks for the tiles again
  const [slow, setSlow] = useState("");                             // the view whose tiles are still not here after 8 s
  const [geoOn, setGeoOn] = useState(true); // the drawn shapes over the picture
  const [full, setFull] = useState(false);                          // the editor over the whole screen
  const [diag, setDiag] = useState(false);                          // GAP1(b) — the "Map diagnostics" report is open
  const tileLog = useRef({ ok: 0, err: 0, lastErr: "", lastErrAt: 0, lastOk: "", sizeSrc: "default (not measured yet)", ro: 0 });
  const [blind, setBlind] = useState<boolean[]>([false]);           // per history step: geometry was changed with no reference on screen
  const [bnds, setBnds] = useState<Pt[][][]>([[]]);                 // per history step: the course outline
  const [bLive, setBLive] = useState<Pt[][] | null>(null);          // an outline point being dragged
  const [fillRes, setFillRes] = useState<any>(null);                // what Auto-generate added
  const [locEdit, setLocEdit] = useState(false);                    // correcting an existing course location
  const [cand, setCand] = useState<{ from: string } | null>(null);  // a location is being chosen: the cross marks it
  const [locTxt, setLocTxt] = useState("");
  const [locBusy, setLocBusy] = useState("");
  const [locMsg, setLocMsg] = useState("");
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
  const outlineOf = (m: any): Pt[][] => (Array.isArray(m?.boundary) ? m.boundary.map(ring).filter((r: Pt[]) => r.length >= 3) : []);
  const baseB = useMemo(() => outlineOf(view?.saved?.map), [view]); // eslint-disable-line react-hooks/exhaustive-deps
  const bnd = bLive || bnds[hi] || [], bDirty = JSON.stringify(bnds[hi] || []) !== JSON.stringify(baseB);
  const liveShown = !!view && !view.saved && !!view.live;
  const cur = holes.find((h) => h.uid === selHole) || null;
  const hintHole = placeHint ? holes.find((h) => h.uid === placeHint) || null : null;
  const placeMsg = !hintHole ? "" : !hintHole.tee ? `Hole ${hintHole.ref} added — tap the map to place its ${tool === "greenC" ? "green" : "tee, then its green"}.` : !hintHole.greenC && !(hintHole.green && hintHole.green.length) ? `Hole ${hintHole.ref}: the tee is placed — now tap the centre of its green.` : "";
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
      if (!d.ok) { if (d.error === "bad-layout" && lay) { linkHole.current = null; setIssue((x) => x && { ...x, hole: null, msg: `${x.msg} (Those nines are not on this course now, so no hole is opened.)`.slice(0, 300) }); setLayout(null); return; } /* P16: never the same number on other nines */ setView(null); setMsg("Couldn't open that course."); return; }
      const hasDraft = !!(d.draft && Array.isArray(d.draft.holes));
      const dr = hasDraft ? toDraft(d.draft.holes, true) : toDraft(d.saved?.map?.holes || (!d.saved && d.live?.holes) || []);
      savedRef.current = hasDraft ? JSON.stringify(serDraft(dr)) + JSON.stringify(d.draft.boundary ?? null) + (d.draft.noRef ? NOREF : "") : ""; setStale(hasDraft && d.draft.stale ? { from: Number(d.draft.baseVersion) || 0 } : null); setDraftInfo(hasDraft ? { state: "saved", at: d.draft.updated } : { state: "" });
      setView(d); setHist([dr]); setBlind([!!(hasDraft && d.draft.noRef)]); const b0 = hasDraft && Array.isArray(d.draft.boundary) ? outlineOf(d.draft) : outlineOf(d.saved?.map); setBnds([b0]); setBLive(null); setFillRes(null); setHi(0); answers.current = null; setLive(null); setSel(null); setDraw([]); setTape([]); setTool("move"); setReview(null);
      if (!keepCam) { setSelHole(null); fitTo(dr.length ? dr.flatMap(holePts) : outlineOf(d.saved?.map).flat(), 0, d.course); }
      if (linkHole.current != null) { const want = linkHole.current; linkHole.current = null; const h = dr.find((x) => x.ref === want); if (h) { setSelHole(h.uid); refit.current = false; setTimeout(() => holeUpRef.current(h), 0); } }
    } catch { setMsg("Couldn't open the map — check the connection."); } finally { setBusy(""); }
  };
  useEffect(() => { void load(layout); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [courseId, layout]);
  useEffect(() => {
    const el = boxRef.current; if (!el) return;
    // GAP1(b) — the map's size is measured at once and again on every change. It used to rely on a ResizeObserver alone:
    // a browser without one threw here (blank screen), and one that delivers its first callback late drew the map at the
    // 600 x 420 default until then. Window / visual-viewport / orientation changes are listened to as well.
    const measure = (src: string) => { const r = el.getBoundingClientRect(); if (r.width > 40 && r.height > 40) { tileLog.current.sizeSrc = src; setSize((s) => (s.w === Math.round(r.width) && s.h === Math.round(r.height) ? s : { w: Math.round(r.width), h: Math.round(r.height) })); } };
    measure("first layout");
    const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame(() => measure("next frame")) : 0;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { tileLog.current.ro++; measure("resize observer"); }) : null;
    ro?.observe(el);
    const onWin = () => measure("window resize");
    window.addEventListener("resize", onWin); window.addEventListener("orientationchange", onWin);
    const vv: any = (window as any).visualViewport; vv?.addEventListener?.("resize", onWin);
    return () => { ro?.disconnect(); if (raf) cancelAnimationFrame(raf); window.removeEventListener("resize", onWin); window.removeEventListener("orientationchange", onWin); vv?.removeEventListener?.("resize", onWin); };
  }, []);
  const sizeRef = useRef(size); sizeRef.current = size;
  // The last automatic framing, and whether the administrator has moved the camera since. While they have not, a
  // change in the map's size (first layout, full screen, turning the phone) frames the same thing again.
  const lastFit = useRef<{ pts: Pt[]; rot: number; course?: any; top?: number; at: number } | null>(null);
  const moved = useRef(false);
  // A row that comes or goes above or below the map (a hint, "Draft saved") makes it a little taller or shorter. Once work has begun the
  // ground stays where it is on the screen: it is neither fitted again nor centred again, so the next point lands where it is tapped.
  // Opening a hole brings its own tools with it: that is still the same framing, until the map is touched.
  const lastSize = useRef(size), working = hist.length > 1 || draw.length > 0;
  useLayoutEffect(() => { const was = lastSize.current, dh = size.h - was.h; lastSize.current = size; if (size.w === was.w && dh && Math.abs(dh) <= 160 && (moved.current || (working && !(lastFit.current && performance.now() - lastFit.current.at < 700)))) { moved.current = true; setCam((c) => { const y = dh / 2 / c.k; return { ...c, cx: c.cx + y * Math.sin(c.rot * D2R), cy: c.cy + y * Math.cos(c.rot * D2R) }; }); return; }
    const f = lastFit.current; if (f && !moved.current && !refit.current && size.w > 100) fitTo(f.pts, f.rot, f.course, f.top); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [size.w, size.h]);
  const refit = useRef(true);
  useEffect(() => { if (refit.current && view && size.w > 100) { refit.current = false; fitTo((hist[hi] || []).flatMap(holePts), 0, view.course); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [size.w, size.h, view]);

  // ---- camera
  const cos = Math.cos(cam.rot * D2R), sin = Math.sin(cam.rot * D2R);
  const S = (p: Pt): [number, number] => { const dx = (wx(p[1]) - cam.cx) * cam.k, dy = (wy(p[0]) - cam.cy) * cam.k; return [size.w / 2 + dx * cos - dy * sin, size.h / 2 + dx * sin + dy * cos]; };
  const U = (x: number, y: number): Pt => { const dx = x - size.w / 2, dy = y - size.h / 2; const X = (dx * cos + dy * sin) / cam.k + cam.cx, Y = (-dx * sin + dy * cos) / cam.k + cam.cy; return [Number(latOf(Y).toFixed(7)), Number(lngOf(X).toFixed(7))]; };
  // Centring uses validated coordinates only: a point that is not on the globe is ignored, and with nothing mapped the
  // course's own stored location is used. With neither, the camera is left alone (the "no location" state says so).
  function fitTo(pts0: Pt[], rot: number, course?: any, top = 0) { // `top`: how much of the picture a panel covers there
    const { w, h } = sizeRef.current;
    lastFit.current = { pts: pts0, rot, course, top, at: performance.now() }; moved.current = false;
    const pts = pts0.filter((p) => okLL(p[0], p[1]));
    if (!pts.length) { if (course && okLL(course.lat, course.lng)) setCam({ cx: wx(Number(course.lng)), cy: wy(Number(course.lat)), k: 2 ** 16, rot: 0 }); return; }
    const c = Math.cos(rot * D2R), s = Math.sin(rot * D2R);
    const rp = pts.map((p) => { const X = wx(p[1]), Y = wy(p[0]); return [X * c - Y * s, X * s + Y * c]; });
    const x0 = Math.min(...rp.map((p) => p[0])), x1 = Math.max(...rp.map((p) => p[0])), y0 = Math.min(...rp.map((p) => p[1])), y1 = Math.max(...rp.map((p) => p[1]));
    const k = Math.min(2 ** 21, Math.min(w / Math.max(1e-9, (x1 - x0) * 1.25), (h - top) / Math.max(1e-9, (y1 - y0) * 1.25)));
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2 - top / 2 / k;
    const next = { cx: mx * c + my * s, cy: -mx * s + my * c, k, rot };
    if ([next.cx, next.cy, next.k, next.rot].every(Number.isFinite) && next.k > 0) setCam(next);
  }
  const zoomAt = (f: number, x = size.w / 2, y = size.h / 2) => { moved.current = true; setCam((c0) => {
    const k = Math.max(2 ** 10, Math.min(2 ** 22, c0.k * f)); const c = Math.cos(c0.rot * D2R), s = Math.sin(c0.rot * D2R);
    const dx = x - size.w / 2, dy = y - size.h / 2; const X = (dx * c + dy * s), Y = (-dx * s + dy * c);
    return { ...c0, k, cx: c0.cx + X / c0.k - X / k, cy: c0.cy + Y / c0.k - Y / k };
  }); };
  const stripRef = useRef<HTMLDivElement>(null);
  const holeUpRef = useRef<(h: DHole) => void>(() => {});
  const holeUp = (h: DHole) => { const a = h.tee || h.line[0], b = h.greenC || h.line[h.line.length - 1]; const rot = a && b ? -bearingDeg(a, b) : 0; fitTo(holePts(h), rot, undefined, h.prop ? (sizeRef.current.w < 600 ? 128 : 72) : 0); };

  holeUpRef.current = holeUp;
  // ---- draft
  // A step that changes geometry while no reference (imagery or street map) is painted is remembered as such; undo
  // steps back out of it. Renumbering or removing a hole changes no position and is not counted.
  const commit = (next0: DHole[], outline: Pt[][] = bnds[hi] || [], built = false) => {
    if (busy === "fill" && !built) return; // while the course is being built the draft holds still
    if (!built) answers.current = null; // drawn or renumbered by hand: what the build left open no longer describes this draft
    const prev = hist[hi], next = built ? next0 : next0.map((h) => { const p = h.prop && prev.find((x) => x.uid === h.uid); return p && p.prop === h.prop && geomKey(p) !== geomKey(h) ? { ...h, prop: null } : h; }); // a proposal a person has moved is that person's
    const geo = next.some((h) => { const p = prev.find((x) => x.uid === h.uid); return holePts(h).length > 0 && (!p || geomKey(p) !== geomKey(h)); });
    const b = !!blind[hi] || (geo && !refOkRef.current);
    setHist((H) => [...H.slice(0, hi + 1), next].slice(-60)); setBlind((B) => [...B.slice(0, hi + 1), b].slice(-60)); setBnds((B) => [...B.slice(0, hi + 1), outline].slice(-60)); setBLive(null); setHi((i) => Math.min(i + 1, 59)); setLive(null); setReview(null);
  };
  const refOkRef = useRef(false);
  const patch = (uid: string, f: (h: DHole) => DHole, into: DHole[] = hist[hi]) => into.map((h) => (h.uid === uid ? f(h) : h));
  const undo = () => { answers.current = null; if (hi > 0) { setHi(hi - 1); setLive(null); setReview(null); } };
  const redo = () => { if (hi < hist.length - 1) { setHi(hi + 1); setReview(null); } };
  const dirty = useMemo(() => dirtyOf(hist[hi], base) + (bDirty ? 1 : 0), [hist, hi, base, bDirty]);
  const baseVersion = view?.saved ? view.saved.version : 0;
  const wf = async (p: string, body: any) => (await fetch(`/api/admin/courses/${p}`, { method: "POST", headers: H8, body: JSON.stringify({ id: courseId, layout: view?.layout ?? null, ...body }) })).json();
  // The draft lives on the server (private to administrators). It is saved a moment after every change; a draft that
  // is back to the published map is removed. Returns false when the server could not take it.
  const saveDraft = async (hs: DHole[], forPublish = false): Promise<boolean> => {
    if (!view || !view.location) return false;
    try {
      // (an untouched OpenStreetMap build is stored as a draft only for the moment it is previewed or published)
      if (dirtyOf(hs, base) === 0 && !bDirty && !(forPublish && liveShown)) { if (savedRef.current) { await wf("mapdraft", { op: "discard" }); savedRef.current = ""; } setDraftInfo({ state: "" }); return true; }
      const noRef = !!blind[hi];
      const body = serDraft(hs), outline = bDirty ? bnds[hi] : undefined, txt = JSON.stringify(body) + JSON.stringify(outline ?? null) + (noRef ? NOREF : "");
      if (txt === savedRef.current) return true;
      setDraftInfo((d) => ({ ...d, state: "saving" }));
      const d: any = await wf("mapdraft", { op: "save", baseVersion, holes: body, ...(outline ? { boundary: outline } : {}), noRef });
      if (d.ok) { savedRef.current = txt; setDraftInfo({ state: "saved", at: d.updated }); return true; }
      setDraftInfo({ state: "error" }); if (d.error === "stale-map") { setMsg("Someone published this map meanwhile. Reloading; your draft is kept."); await load(layout, true); } return false;
    } catch { setDraftInfo({ state: "error" }); return false; }
  };
  const saveDraftRef = useRef(saveDraft); saveDraftRef.current = saveDraft;
  useEffect(() => {
    if (!view || !view.location || live || stale || busy === "load") return;
    const hs = hist[hi]; const t = setTimeout(() => { void saveDraftRef.current(hs); }, 700);
    return () => clearTimeout(t);
  }, [hist, hi, view, live, stale, busy, blind, bnds]); // eslint-disable-line react-hooks/exhaustive-deps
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
    const h: DHole = { uid: `n${Date.now()}`, o: null, ref: n, par: null, line: [], tee: null, greenC: null, green: null, tees: [], fairways: [], hazards: [], marks: [], teePts: {}, rough: [], none: [] };
    commit([...hist[hi], h]); setSelHole(h.uid); setTool("tee"); setMsg(""); setPlaceHint(h.uid);
  };
  const shapeOf = (h: DHole, s: NonNullable<Sel>): Pt[] | null => s.kind === "line" ? h.line : s.kind === "mark" ? h.marks[s.idx]?.pts || null : s.kind === "green" ? h.green || null : s.kind === "teebox" ? h.tees[s.idx] || null : s.kind === "fairway" ? h.fairways[s.idx] || null : s.kind === "rough" ? h.rough[s.idx] || null : (h.hazards.filter((z) => z.kind === s.kind)[s.idx]?.poly || null);
  const withShape = (h: DHole, s: NonNullable<Sel>, r: Pt[] | null): DHole => {
    if (s.kind === "line") return { ...h, line: r || [] };
    if (s.kind === "mark") return { ...h, marks: r && r.length ? h.marks.map((m, i) => (i === s.idx ? { ...m, pts: r } : m)) : h.marks.filter((_, i) => i !== s.idx) };
    if (s.kind === "green") return { ...h, green: r, greenC: r && r.length >= 3 ? ([Number(centroid(r)[0].toFixed(7)), Number(centroid(r)[1].toFixed(7))] as Pt) : h.greenC };
    if (s.kind === "teebox") return { ...h, tees: r ? h.tees.map((t, i) => (i === s.idx ? r : t)) : h.tees.filter((_, i) => i !== s.idx) };
    if (s.kind === "fairway") return { ...h, fairways: r ? h.fairways.map((t, i) => (i === s.idx ? r : t)) : h.fairways.filter((_, i) => i !== s.idx) };
    if (s.kind === "rough") return { ...h, rough: r ? h.rough.map((t, i) => (i === s.idx ? r : t)) : h.rough.filter((_, i) => i !== s.idx) };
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
    if (tool === "boundary") { if (draw.length >= 3) commit(hist[hi], [...(bnds[hi] || []), draw]); setDraw([]); setTool("move"); return; }
    if (!cur) return; const pts = draw; setDraw([]);
    if (tool === "line") { if (pts.length >= 2) commit(patch(cur.uid, (h) => ({ ...h, line: pts, tee: h.tee || pts[0], greenC: h.greenC || pts[pts.length - 1] }))); }
    else if (pts.length >= 1 && pts.length < 3 && (tool === "bunker" || tool === "water" || tool === "fairway")) { const k = tool; commit(patch(cur.uid, (h) => ({ ...h, marks: [...h.marks, { kind: k, pts }] }))); } // a spot or a line
    else if (pts.length >= 3) {
      const t = tool as ShapeKind;
      commit(patch(cur.uid, (h) => t === "green" ? withShape(h, { kind: "green", idx: 0, v: null }, pts) : t === "teebox" ? { ...h, tees: [...h.tees, pts] } : t === "fairway" ? { ...h, fairways: [...h.fairways, pts] } : t === "rough" ? { ...h, rough: [...h.rough, pts] } : { ...h, hazards: [...h.hazards, { kind: t, poly: pts }], none: h.none.filter((k) => k !== t) }));
    }
    setTool("move");
  };
  // Standing on the green or the tee: the phone's position is the point. It needs no picture on the screen, and moved by hand it is a drawn point again.
  const [here, setHere] = useState(false), surveying = tool === "greenC" || tool === "tee" || tool === "teept", onPhone = useMemo(() => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches, []), nowRef = useRef({ uid: "", hi: 0, tool: "" as string }); nowRef.current = { uid: cur?.uid || "", hi, tool };
  const markHere = async () => {
    if (!cur || here) return; const was = nowRef.current, k = tool, set = teeSel, ref = cur.ref; setHere(true); setMsg("");
    const near = [...hist[hi].flatMap(holePts), ...(okLL(view?.course?.lat, view?.course?.lng) ? [[Number(view.course.lat), Number(view.course.lng)] as Pt] : [])], r = await survey(navigator.geolocation as any, near); setHere(false);
    const n = nowRef.current; if (n.uid !== was.uid || n.hi !== was.hi || n.tool !== was.tool) return; // another hole or another tool meanwhile: nothing is placed
    if ("say" in r) { setMsg(r.say); return; }
    const p = r.got.p as Pt, key = k === "teept" ? `set:${set}` : k, seen = refOkRef.current; refOkRef.current = true;
    commit(patch(was.uid, (h) => ({ ...(k === "tee" ? moveTee(h, p) : k === "greenC" ? moveGreenC(h, p) : { ...h, teePts: { ...h.teePts, [set]: p } }), gps: { ...(gpsOf(h) || {}), [key]: r.got } }))); refOkRef.current = seen; moved.current = true; setCam((c) => ({ ...c, cx: wx(p[1]), cy: wy(p[0]) }));
    setMsg(`Hole ${ref}: ${k === "greenC" ? "green" : k === "tee" ? "tee" : `${set} tee`} marked where you stand, within ${yardsOf(r.got.acc)} yards.`); if (k === "tee") setTool(cur.greenC ? "move" : "greenC"); else if (k === "greenC") setTool("move");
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
    else if (e.key === "Escape") { if (full) setFull(false); else if (draw.length || tool !== "move") { setDraw([]); setTape([]); setTool("move"); } else if (cur) wholeCourse(); }
  };
  useEffect(() => { const on = (e: KeyboardEvent) => keyRef.current(e); window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on); }, []);

  // ---- pointer
  const local = (e: { clientX: number; clientY: number }) => { const r = svgRef.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  // How far a finger moved is measured on the screen, and a tap lands where it was pressed: if content above the map
  // arrives and moves the map during the press, the tap is not taken for a drag and its point does not move with it.
  const pressed = (g: any, e: { clientX: number; clientY: number }) => { const dx = e.clientX - g.at.x, dy = e.clientY - g.at.y; return { dx, dy, x: g.start.x + dx, y: g.start.y + dy }; };
  const onDown = (e: React.PointerEvent) => {
    if (lastFit.current) lastFit.current.at = -Infinity; // from the first touch on, the ground stays where the person sees it
    const p = local(e), at = { x: e.clientX, y: e.clientY }; ptrs.current.set(e.pointerId, p);
    try { svgRef.current?.setPointerCapture(e.pointerId); } catch { /* */ }
    if (ptrs.current.size === 2) { const [a, b] = [...ptrs.current.values()]; gest.current = { type: "pinch", d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), cam }; setLive(null); return; }
    const t = e.target as Element; const hd = t.getAttribute?.("data-h");
    if (hd && ((cur && tool === "move") || (hd.startsWith("bnd") && tool === "boundary" && !draw.length))) { gest.current = { type: "handle", hd, moved: false, start: p, at }; e.preventDefault(); return; }
    gest.current = { type: "pan", start: p, at, cam, moved: false, hole: t.getAttribute?.("data-hole") || null, shape: t.getAttribute?.("data-s") || null };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!ptrs.current.has(e.pointerId)) return; const p = local(e); ptrs.current.set(e.pointerId, p); const g = gest.current; if (!g) return;
    if (g.type === "pinch" && ptrs.current.size >= 2) {
      const [a, b] = [...ptrs.current.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
      moved.current = true; setCam({ ...g.cam, k: Math.max(2 ** 10, Math.min(2 ** 22, g.cam.k * (d / Math.max(1, g.d)))), rot: g.cam.rot + ((ang - g.ang) / D2R) }); return;
    }
    if (g.type === "pan") {
      const { dx, dy, x, y } = pressed(g, e); g.tap = { x, y }; if (Math.hypot(dx, dy) > 5) g.moved = true;
      if (g.moved) { moved.current = true; const c = Math.cos(g.cam.rot * D2R), s = Math.sin(g.cam.rot * D2R); setCam({ ...g.cam, cx: g.cam.cx - (dx * c + dy * s) / g.cam.k, cy: g.cam.cy - (-dx * s + dy * c) / g.cam.k }); }
      return;
    }
    if (g.type === "handle" && String(g.hd).startsWith("bnd")) {
      const d = pressed(g, e); if (Math.hypot(d.dx, d.dy) > 3) g.moved = true; if (!g.moved) return; const ll = U(p.x, p.y), [, a, b] = String(g.hd).split(":"); setBLive((bnds[hi] || []).map((r, i) => (i === Number(a) ? r.map((q, j) => (j === Number(b) ? ll : q)) : r))); return;
    }
    if (g.type === "handle" && cur) {
      const d = pressed(g, e); if (Math.hypot(d.dx, d.dy) > 3) g.moved = true; if (!g.moved) return;
      const ll = U(p.x, p.y); const [kind, a, b] = String(g.hd).split(":");
      setLive(patch(cur.uid, (h) => {
        if (kind === "tee") return moveTee(h, ll);
        if (kind === "teept") { const nm = Object.keys(h.teePts).sort()[Number(a)]; return nm ? { ...h, teePts: { ...h.teePts, [nm]: ll } } : h; }
        if (kind === "greenC") { const prev = h.greenC; return { ...moveGreenC(h, ll), green: prev && h.green ? h.green.map((q) => [q[0] + ll[0] - prev[0], q[1] + ll[1] - prev[1]] as Pt) : h.green }; }
        const s: NonNullable<Sel> = { kind: kind as any, idx: Number(a), v: Number(b) }; const r = shapeOf(h, s); if (!r) return h;
        return withShape(h, s, r.map((q, i) => (i === s.v ? ll : q)));
      }));
    }
  };
  const onUp = (e: React.PointerEvent) => {
    ptrs.current.delete(e.pointerId); const g = gest.current;
    if (ptrs.current.size > 0) return; gest.current = null; if (!g) return;
    if (g.type === "handle") {
      const [kind, a, b] = String(g.hd).split(":");
      if (kind === "bnd") { if (g.moved && bLive) commit(hist[hi], bLive); return; }
      if (g.moved && live) commit(live);
      else if (kind !== "tee" && kind !== "greenC" && kind !== "teept") setSel({ kind: kind as any, idx: Number(a), v: Number(b) });
      return;
    }
    if (g.type !== "pan" || g.moved) return;
    // a tap
    const { x, y } = g.tap || g.start, ll = U(x, y);
    if (tool === "measure") { setTape((t) => [...t, ll]); return; }
    if (tool === "boundary") { setDraw((d) => [...d, ll]); return; }
    if (cur && tool === "tee") { commit(patch(cur.uid, (h) => moveTee(h, ll))); setTool(cur.greenC ? "move" : "greenC"); return; }
    if (cur && tool === "teept") { if (teeSel) commit(patch(cur.uid, (h) => ({ ...h, teePts: { ...h.teePts, [teeSel]: ll } }))); return; }
    if (cur && tool === "greenC") { commit(patch(cur.uid, (h) => moveGreenC(h, ll))); setTool("move"); return; }
    if (cur && tool !== "move") { setDraw((d) => [...d, ll]); return; }
    if (g.shape && cur) { const [kind, idx] = String(g.shape).split(":"); setSel({ kind: kind as any, idx: Number(idx), v: null }); return; }
    if (g.hole) { const h = holes.find((x) => x.uid === g.hole); if (h) { setSelHole(h.uid); setSel(null); holeUp(h); } return; }
    setSel(null);
  };
  const onWheel = (e: React.WheelEvent) => { const p = local(e); zoomAt(e.deltaY < 0 ? 1.25 : 0.8, p.x, p.y); };

  // ---- server
  const errText = (d: any) => d.error === "stale-map" ? "Someone changed this map meanwhile. It has been reloaded; your draft is kept." : d.error === "no-location" ? "This course has no location yet. Set it first." : d.error === "no-changes" ? "Nothing to publish." : d.error === "proposals-open" || d.error === "proposals-unseen" ? `Check ${holeList((d.holes || []).map(Number))} first.` : d.error === "no-draft" ? "There is no draft to publish." : d.error === "renumber-collision" ? "Two holes would share a number — give each hole its own number." : d.error === "provider-unavailable" ? "Couldn't reach OpenStreetMap just now — try again in a minute." : d.error === "no-geometry" ? "OpenStreetMap has no golf holes drawn here." : d.error === "bad-shape" || d.error === "bad-point" ? `Hole ${d.ref}: that ${d.field || "point"} isn't a valid shape.` : "Couldn't save the map.";
  const post = async (body: any) => (await fetch("/api/admin/courses/mapedit", { method: "POST", headers: H8, body: JSON.stringify(body) })).json();
  // Preview: the server builds what the draft would publish and stamps it exactly as a golfer's request is stamped.
  const doReview = async () => {
    setBusy("review"); setMsg("");
    try { if (!(await saveDraft(hist[hi], true))) { setMsg("Couldn't save the draft — check the connection."); return; } const d: any = await wf("mappreview", {}); if (d.ok) { setReview(d); setRevs(null); } else setMsg(errText(d)); }
    catch { setMsg("Couldn't build the preview — check the connection."); } finally { setBusy(""); }
  };
  // P13 — nothing has to be written. The server says beforehand what a person should know (it does not match the
  // scorecard, it is far from the course, it was placed with no picture on screen); that is ONE question, in plain
  // words, and only when there is something to ask. Who, when and what changed are recorded by the server.
  const holeList = (n: number[]) => { const l = [...new Set(n)].sort((a, b) => a - b), o: string[] = []; for (let i = 0; i < l.length; ) { let j = i; while (l[j + 1] === l[j] + 1) j++; o.push(j - i > 1 ? `${l[i]} to ${l[j]}` : l.slice(i, j + 1).join(", ")); i = j + 1; } return `hole${l.length > 1 ? "s" : ""} ${o.join(", ")}`; };
  const concerns = (d: any): string[] => { const off: number[] = [...new Set<number>([...(d?.off || []), ...(d?.override ? d?.assoc?.failing || [] : [])].map(Number))].sort((x, y) => x - y); const out: string[] = [];
    if (d?.override && !off.length) out.push("This map does not match the course's scorecard."); else if (off.length) out.push(`${holeList(off).replace(/^h/, "H")} ${off.length > 1 ? "do" : "does"} not match the scorecard.`);
    if (d?.far) out.push(`${d.far.holes?.length ? holeList(d.far.holes).replace(/^h/, "H") : "Part of this map"} would be ${d.far.maxM ? (d.far.maxM / 1000).toFixed(1) + " km" : "a long way"} from this course's saved location.`);
    if (d?.placed?.length) out.push(`GS2 placed ${holeList(d.placed)} by the scorecard's distances.`);
    if (d?.noRef) out.push("Some positions were placed with no satellite picture or map on screen.");
    return out; };
  const askGo = (why: string[], confirmLabel: string) => (why.length ? askConfirm(`${why.join(" ")} Golfers will see the map as you have it. If the scorecard is what is wrong, you can correct it on the Scorecard tab.`, { title: "Check this first", confirmLabel }) : Promise.resolve(true));
  const doneText = (what: string, d: any) => { const held: number[] = (d?.held || d?.integrity?.hold || []).map(Number); if (d?.assoc?.status === "mismatch" && !d?.override && !d?.verified) return `${what} Golfers get no distances from it yet: it does not match the scorecard. Check that this is the right course, or correct the scorecard.`; return `${what} ${held.length ? `Golfers see it now, except distances on ${holeList(held)}, which ${held.length > 1 ? "do" : "does"} not match the scorecard.` : "Golfers see it now."}`; };
  // Look first (`preview` writes nothing), ask only what needs asking, then write.
  const checked = async (send: (x: Record<string, unknown>) => Promise<any>, confirmLabel: string): Promise<any> => {
    const pv: any = await send({ preview: true }); if (!pv.ok && pv.error !== "far-from-course" && pv.error !== "assoc-override-required" && pv.error !== "reference-ack-required") return pv;
    const why = concerns(pv.ok ? pv : { ...pv, override: pv.error === "assoc-override-required", noRef: pv.error === "reference-ack-required" });
    if (why.length) { setBusy(""); if (!(await askGo(why, confirmLabel))) return { ok: false, cancelled: true }; setBusy("save"); }
    return send(why.length ? { confirm: true, geoOverride: true } : {});
  };
  const publish = async (verify = false) => {
    if (!view) return; if (open9.length) { setFillRes(null); openHole(open9[0]); setMsg(`Before you publish: ${holeList(open9.map((h) => h.ref))} ${open9.length > 1 ? "have" : "has"} to be checked.`); return; }
    if (!(await saveDraft(hist[hi], true))) { setMsg("Couldn't save the draft — check the connection."); return; }
    setBusy("save"); setMsg("");
    try {
      const d: any = await checked((x) => wf("mappublish", { baseVersion, verify, ...x }), "Publish anyway");
      if (d.cancelled) { setMsg("Not published. Your draft is kept."); return; }
      if (d.ok) { await load(layout, true); onChanged?.(); setMsg(doneText(verify ? "Published and verified." : "Published.", d)); }
      else { setMsg(errText(d)); if (d.error === "stale-map") await load(layout, true); }
    } catch { setMsg("Couldn't publish — check the connection."); } finally { setBusy(""); }
  };
  // Direct, audited server operations that are not draft edits: verify the published map, or take an OpenStreetMap course.
  const save = async (extra: Record<string, unknown> = {}, verify = false) => {
    setBusy("save"); setMsg("");
    try {
      const d: any = verify ? await post({ id: courseId, layout: view.layout, baseVersion: view.saved.version, verify: true })
        : await checked((x) => post({ id: courseId, layout: view.layout, baseVersion, create: !view.saved, edits: [], ...extra, ...x }), "Use this map");
      if (d.cancelled) { setMsg("Nothing was changed."); return; }
      if (d.ok) { await load(layout, true); onChanged?.(); setMsg(doneText(verify ? "Marked as verified." : "Saved.", d)); }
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
    setBusy("save"); setMsg("");
    try {
      const d: any = await checked((x) => wf("maprestore", { rev: r.id, baseVersion, ...x }), "Restore anyway");
      if (d.cancelled) { setMsg("Nothing was changed."); return; }
      if (d.ok) { await load(layout, true); onChanged?.(); setRevs(null); setMsg(doneText(`Version ${r.version} restored.`, d)); }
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
    setHist([base]); setBlind([false]); setBnds([baseB]); setHi(0);
    await save({ useOsm: { osmId: c.osmId, sig: c.sig, ...(c.loop ? { loop: c.loop } : {}) } });
    setOsm(null);
  };

  // ---- Build Course. First what OpenStreetMap says outright is laid into the draft (only what is empty is filled, worker/mapFill.ts). Then the holes of the
  // scorecard it does not number are placed on its greens and tees by their printed distances (src/lib/courseBuild.ts), as proposals, and get their shapes the
  // same way. One undo takes all of it back.
  const ground = useRef<BuildGround | null>(null), answers = useRef<Answers | null>(null); // (what is still open after a build, for the order of the questions; gone after a reload: then by number)
  const solverCard = () => cardHoles.map((c: any, i: number) => { const num = view?.layout ? i + 1 : Number(c.num), k = cardUnit.unit === "m" ? M2Y : 1, ys = [...((course?.tees || []) as any[]).map((t) => (t.holes || []).find((x: any) => x.num === c.num && (x.nine || "") === (c.nine || ""))?.yards), c.yards].map(Number).filter((y) => y > 0).map((y) => Math.round(y * k)); return { num, par: Number(c.par) || null, yards: [...new Set(ys)] }; });
  const merge = (now: DHole[], d: any): DHole[] => { const byRef = new Map(now.map((h) => [h.ref, h])); return toDraft(d.holes, true).map((h, i) => ({ ...h, uid: byRef.get(h.ref)?.uid || `a${Date.now()}_${i}`, marks: byRef.get(h.ref)?.marks || h.marks, ...(h.gps || !byRef.get(h.ref)?.gps ? {} : { gps: byRef.get(h.ref)!.gps }) })); };
  const proposed = (r: BuildResult, into: DHole[]): DHole[] => { const n = new Map(r.placed.map((p) => [p.ref, p])), t = Date.now(); return [...into.filter((h) => !n.has(h.ref)), ...r.placed.map((p): DHole => { const was = into.find((h) => h.ref === p.ref), mine = !!was?.greenC && String(was.greenC) === String(llOf(p.greenC)); return { uid: was?.uid || `b${t}_${p.ref}`, o: was?.o ?? null, ref: p.ref, par: null, line: p.line.map(llOf), tee: llOf(p.tee), greenC: llOf(p.greenC), green: mine ? was!.green : null, tees: [], fairways: [], hazards: [], marks: mine ? was!.marks : [], teePts: mine ? was!.teePts : {}, rough: [], none: mine ? was!.none : [], ...(mine && gpsOf(was!) ? { gps: gpsOf(was!)! } : {}), prop: p.prop, built: true }; })].sort((x, y) => x.ref - y.ref); };
  const put = (next: DHole[], outline: Pt[][]) => { const seen = refOkRef.current; refOkRef.current = true; commit(next, outline, true); refOkRef.current = seen; };
  const build = async (only: number | null, o: { redo?: boolean; at?: { ref: number; green: Pt } } = {}) => {
    if (!view?.location) return; setBusy("fill"); setMsg(""); setFillRes(null); setReview(null);
    try {
      const now = o.redo && only != null ? hist[hi].filter((h) => h.ref !== only) : hist[hi], was = new Map(base.map((h) => [h.o, h])), count = (h: DHole) => ({ green: h.green ? 1 : 0, teebox: h.tees.length, fairway: h.fairways.length, rough: h.rough.length, bunker: h.hazards.filter((z) => z.kind === "bunker").length, water: h.hazards.filter((z) => z.kind === "water").length });
      const keep: Record<string, string[]> = {}; for (const h of now) { const b0 = h.o != null ? was.get(h.o) : null; if (!b0) continue; const a = count(b0), b = count(h), k = (Object.keys(a) as (keyof typeof a)[]).filter((x) => a[x] && !b[x]); if (k.length) keep[String(h.ref)] = k; } // removed by hand in this draft: stays removed
      const anew = !!o.redo || !!o.at, d: any = await wf("mapfill", { holes: serDraft(now), only: anew ? null : only, keep, ground: true });
      if (d.ground?.id && d.ground.greens.length < cardHoles.length) { const g = await preparedData<Record<string, AerialGround>>(adminKey, "ground", (stateOfAddress(course?.where || "") || "").toLowerCase()).catch(() => null); d.ground = withAerial(d.ground, g?.[d.ground.id]); }
      if (d.ground) ground.current = d.ground; if (!d.ok && !(d.error === "no-geometry" && d.ground)) { setMsg(d.error === "no-geometry" ? "OpenStreetMap has nothing drawn here. Draw the holes on the satellite picture." : errText(d)); return; }
      let next = anew ? hist[hi] : d.ok ? merge(now, d) : now; const outline = !(bnds[hi] || []).length && d.boundary && !anew ? outlineOf(d) : bnds[hi] || [], card0 = solverCard(), lacks = card0.filter((c) => { const h = next.find((x) => x.ref === c.num); return !h || !h.greenC || !(h.tee || h.line.length); }).map((c) => c.num);
      let made: BuildResult | null = null, rows = anew ? [] : (d.rows || []).filter((r: any) => r.hole || Object.keys(r.added || {}).length);
      if (d.ground && (anew || (only == null ? lacks.length : lacks.includes(only)))) {
        // choosing another place for one hole moves the other proposals with it; what a person has accepted stays
        const redo = o.at ? next.filter((h) => h.prop).map((h) => h.ref) : [...lacks, ...(anew && only != null ? [only] : [])]; made = await placeHolesSoon(d.ground, next as any, card0, { redo, ...(o.at ? { at: o.at } : {}) });
        answers.current = made.answers && (only == null || o.at) ? made.answers : null;
        if (only != null && !o.at) made = { ...made, placed: made.placed.filter((p) => p.ref === only), open: made.open.filter((n) => n === only) };
        if (made.placed.length) { next = proposed(made, next); const f: any = await wf("mapfill", { holes: serDraft(next), only: null, keep }); if (f.ok) { const mine = new Set(made.placed.map((p) => p.ref)), full = merge(next, f); next = next.map((h) => (mine.has(h.ref) ? full.find((x) => x.ref === h.ref) || h : h)); } rows = [...rows, ...made.placed.map((p) => ({ ref: p.ref, hole: "added", added: {}, notDrawn: [] }))]; }
      }
      const added = rows.length > 0 || outline !== (bnds[hi] || []); if (added) { put(next, outline); if (only != null) { const h = next.find((x) => x.ref === only); if (h) { setSelHole(h.uid); holeUp(h); } } else if (rows.some((r: any) => r.hole)) { setSelHole(null); fitTo(next.flatMap(holePts), 0, view.course); } }
      if (d.choose && only == null && !made?.placed.length) await loadOsm();
      if (!(o.at && made?.placed.length)) setFillRes({ ...d, rows, missing: made ? made.open : d.missing || [], choose: d.choose && !made?.placed.length, made, only, added, outline: outline !== (bnds[hi] || []) });
    } catch { setMsg("Couldn't reach the map service. Try again."); } finally { setBusy(""); }
  };
  // the hole on the screen is in view in the strip as well, however it was opened
  useEffect(() => { const b = stripRef.current, e = b?.querySelector<HTMLElement>(".mw-hbtn.on"); if (b && e && (e.offsetLeft < b.scrollLeft + b.offsetLeft || e.offsetLeft + e.offsetWidth > b.scrollLeft + b.offsetLeft + b.clientWidth)) b.scrollLeft = e.offsetLeft - b.offsetLeft - (b.clientWidth - e.offsetWidth) / 2; }, [selHole, holes.length]);
  const starts = useRef(!!link?.build), buildRef = useRef(build); buildRef.current = build;
  useEffect(() => { if (!starts.current || !view || busy || !view.location) return; starts.current = false; history.replaceState(null, "", location.hash.replace(/([?&])build=1&?/, "$1").replace(/[?&]$/, "")); void buildRef.current(null); }, [view, busy]);
  const open9 = [...holes].filter((h) => h.prop && !h.prop.sure).sort((x, y) => x.ref - y.ref);
  const askWhich = (l: DHole[]): DHole | undefined => { const n = askNext(answers.current, l.map((h) => h.ref)); return l.find((h) => h.ref === n) || l[0]; };
  // "Looks right": the hole is this administrator's now. What it rules out makes other holes certain, and the next question is the one that settles most of the rest.
  const accept = (uid: string) => { const me = hist[hi].find((h) => h.uid === uid)!, now = new Set(answers.current ? confirmed(answers.current, me.ref) : []), next = hist[hi].map((h) => (h.uid === uid ? { ...h, prop: null } : h.prop && !h.prop.sure && now.has(h.ref) ? { ...h, prop: { ...h.prop, sure: true } } : h)); commit(next, undefined, true);
    const left = next.filter((h) => h.prop && !h.prop.sure).sort((x, y) => x.ref - y.ref), to = answers.current ? askWhich(left) : left.find((h) => h.ref > me.ref) || left[0]; setFillRes(null); if (to) openHole(to); else wholeCourse(); };
  const FILL_WORD: Record<string, [string, string]> = { green: ["green", "greens"], teebox: ["tee box", "tee boxes"], fairway: ["fairway", "fairways"], rough: ["rough area", "rough areas"], bunker: ["bunker", "bunkers"], water: ["water hazard", "water hazards"] };
  const fillText = (r: any): { got: string; not: string } => {
    const sum: Record<string, number> = {}, holes0 = r.rows.filter((x: any) => x.hole).length, lack: Record<string, number[]> = {}; for (const x of r.rows) { for (const [k, n] of Object.entries(x.added || {})) sum[k] = (sum[k] || 0) + Number(n); for (const k of x.notDrawn || []) (lack[k] ||= []).push(x.ref); }
    const m = r.made as BuildResult | null, n9 = (l: number[]) => (l.length > 1 ? `Holes ${l.join(", ")}` : `Hole ${l[0]}`);
    if (m?.reason) return { got: got0(), not: m.reason === "no-yards" ? "The other holes are placed by the scorecard's distances, and some are missing." : `${n9(r.missing)}: ${m.reason === "no-greens" ? "too few greens are on the map" : "nothing on the map fits the scorecard"}. Draw ${r.missing.length > 1 ? "them" : "it"} on the satellite picture.` };
    function got0() { return holes0 ? `Added ${holes0} hole${holes0 > 1 ? "s" : ""}.` : "Nothing new to add."; }
    const got = [holes0 ? `${holes0} hole${holes0 > 1 ? "s" : ""}` : "", ...Object.entries(sum).map(([k, n]) => `${n} ${FILL_WORD[k][n === 1 ? 0 : 1]}`), r.outline ? "the course outline" : ""].filter(Boolean);
    const all = r.rows.length, word = (k: string) => (k === "bunker" ? "Bunkers" : k === "water" ? "Water" : k === "teebox" ? "Tee boxes" : k === "green" ? "Greens" : k === "fairway" ? "Fairways" : "Rough");
    const not = [r.missing?.length ? `${n9(r.missing)} could not be placed. Draw ${r.missing.length > 1 ? "them" : "it"} on the satellite picture.` : "", ...["green", "teebox", "fairway", "bunker", "water"].filter((k) => lack[k]?.length).map((k) => `${word(k)}: not drawn on ${lack[k].length === all && all > 1 ? "any of these holes" : holeList(lack[k])}.`)].filter(Boolean);
    return { got: got.length ? `Added ${got.join(", ").replace(/, ([^,]*)$/, " and $1")}.` : "Nothing new to add.", not: not.join(" ") };
  };

  // ---- render helpers
  const path = (r: Pt[], close = true) => r.map((p, i) => { const [x, y] = S(p); return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`; }).join(" ") + (close ? "Z" : "");
  // ---- the reference layer. Tiles are plain images placed in SCREEN pixels around the camera centre (double
  // precision arithmetic here, small numbers in the page), inside a box that carries only the rotation.
  const hasLoc = !!view?.location;
  const mapOn = hasLoc || !!cand;                         // there is somewhere to show: a stored or a candidate location
  const tiles = useMemo(() => {
    type T = { key: string; l: number; t: number; s: number; src: string };
    if (layer === "grid" || !mapOn || size.w < 50) return [] as T[];
    const L = LAYERS[layer];
    const corners = [[0, 0], [size.w, 0], [0, size.h], [size.w, size.h]].map(([x, y]) => { const dx = x - size.w / 2, dy = y - size.h / 2; return [(dx * cos + dy * sin) / cam.k + cam.cx, (-dx * sin + dy * cos) / cam.k + cam.cy]; });
    // (a high-density screen takes the next level sooner, so imagery stays sharp enough to trace a green on a phone)
    const dense = typeof window !== "undefined" && window.devicePixelRatio >= 2 ? 0.5 : 0;
    for (let z = Math.max(1, Math.min(L.maxZ, Math.round(Math.log2(cam.k) + dense))); z >= 1; z--) {
      const ts = 256 / 2 ** z, n = 2 ** z;
      const x0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0])) / ts)), x1 = Math.min(n - 1, Math.floor(Math.max(...corners.map((c) => c[0])) / ts));
      const y0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1])) / ts)), y1 = Math.min(n - 1, Math.floor(Math.max(...corners.map((c) => c[1])) / ts));
      if (x1 < x0 || y1 < y0) return [] as T[];
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 64) continue;   // too many at this level (a large rotated view): use a coarser one
      const out: T[] = [];
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ key: `${layer}/${z}/${x}/${y}`, l: (x * ts - cam.cx) * cam.k, t: (y * ts - cam.cy) * cam.k, s: ts * cam.k, src: L.url(z, x, y) });
      return out;
    }
    return [] as T[];
  }, [layer, mapOn, cam.cx, cam.cy, cam.k, cam.rot, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps
  const tOk = tiles.filter((t) => tileSt[t.key] === "ok").length, tErr = tiles.filter((t) => tileSt[t.key] === "err").length;
  const tSig = tiles.length ? `${tileGen}|${tiles[0].key}|${tiles.length}` : "";
  // What the reference layer is doing, in words the screen shows. Never an unexplained blank:
  //   noloc: nothing to centre on · grid: the plain grid was chosen · ok: tiles are painted · loading / slow: on
  //   their way · unavailable: every tile in view failed (the grid is drawn instead, with the way out).
  // Once every tile in view has failed it stays "unavailable" until one arrives or a person asks again: the bar that says so makes the map smaller, which
  // asks for other tiles; going back to "loading" took the bar away again, and the map jumped between two sizes for as long as nothing came.
  const raw: "noloc" | "grid" | "ok" | "loading" | "slow" | "unavailable" = !view ? "loading" : !mapOn ? "noloc" : layer === "grid" ? "grid" : tOk > 0 ? "ok" : tiles.length > 0 && tErr === tiles.length ? "unavailable" : slow && slow === tSig ? "slow" : "loading";
  const [lost, setLost] = useState(""), lostKey = `${layer}|${tileGen}`; useEffect(() => { if (raw === "unavailable") setLost(lostKey); else if (raw === "ok") setLost(""); }, [raw, lostKey]);
  const imgState = (raw === "loading" || raw === "slow") && lost === lostKey ? "unavailable" : raw;
  const refOk = imgState === "ok";
  refOkRef.current = refOk;
  useEffect(() => { if (!tSig || tOk > 0) return; const t = setTimeout(() => setSlow(tSig), 8000); return () => clearTimeout(t); }, [tSig, tOk > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const markTile = (key: string, st: "ok" | "err") => { const L = tileLog.current; if (st === "ok") { L.ok++; L.lastOk = key; } else { L.err++; L.lastErr = key; L.lastErrAt = Date.now(); } markTile0(key, st); };
  const markTile0 = (key: string, st: "ok" | "err") => setTileSt((m) => { if (m[key] === st) return m; const keys = Object.keys(m); const base = keys.length > 900 ? Object.fromEntries(keys.slice(-300).map((k) => [k, m[k]])) : m; return { ...base, [key]: st }; });
  // GAP1(b) — everything the diagnostics report states, read at the moment it is opened (and again on "Run again").
  const diagSnapshot = (): DiagSnapshot => {
    const el = boxRef.current, r = el ? el.getBoundingClientRect() : null, L = tileLog.current;
    const n = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : "?");
    const imgs = el ? [...el.querySelectorAll<HTMLImageElement>("img.mw-tile")] : [];
    const painted = imgs.filter((i) => i.complete && i.naturalWidth > 0).length;
    const first = imgs[0] ? imgs[0].getBoundingClientRect() : null;
    const svgR = svgRef.current ? svgRef.current.getBoundingClientRect() : null;
    let top = "?"; try { if (r) { const t = ((document.elementsFromPoint ? document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2) : []) as Element[]).find((e) => !!el && el.contains(e)) || null; /* this report's own dialog is skipped */ top = t ? `${t.tagName.toLowerCase()}${t.getAttribute("class") ? "." + String(t.getAttribute("class")).split(/\s+/).slice(0, 2).join(".") : ""}` : "nothing"; } } catch { /* */ }
    const centre: Pt = [latOf(cam.cy), lngOf(cam.cx)];
    const c: any = view?.course || course || {};
    const hs = holes || [];
    const vv: any = (window as any).visualViewport;
    const pend = tiles.length - tOk - tErr;
    return { probeUrl: tiles.length ? tiles[Math.floor(tiles.length / 2)].src : null, rows: [
      ["Course", `${c.name || "?"} (${courseId})${layout ? " · layout " + layout : ""}`],
      ["Map container", r ? `${n(r.width)} x ${n(r.height)} CSS px at ${n(r.left)}, ${n(r.top)}; editor is using ${size.w} x ${size.h} (${L.sizeSrc}; resize observer ${typeof ResizeObserver === "undefined" ? "not available" : `fired ${L.ro} times`})` : "not on the page"],
      ["Vector layer (SVG)", svgR ? `${n(svgR.width)} x ${n(svgR.height)} CSS px` : "not on the page"],
      ["Window", `${window.innerWidth} x ${window.innerHeight}${vv ? `; visual viewport ${n(vv.width)} x ${n(vv.height)} scale ${n(vv.scale)}` : ""}; full screen ${full ? "on" : "off"}`],
      ["Device pixel ratio", n(window.devicePixelRatio || 1)],
      ["Reference layer", `${LAYER_NAME[layer]} (${layer}); state: ${imgState}`],
      ["Tiles in this view", `${tiles.length} wanted: ${tOk} loaded, ${tErr} failed, ${pend} pending; ${painted} of ${imgs.length} image elements hold pixels${tiles.length ? `; level ${tiles[0].key.split("/")[1]}` : ""}`],
      ["Tiles since the map opened", `${L.ok} loaded, ${L.err} failed`],
      ["Last tile error", L.lastErr ? `${L.lastErr} at ${new Date(L.lastErrAt).toISOString()} (the browser gives no reason for a failed image; see the tile probe below)` : "none"],
      ["First tile element", first ? `${n(first.width)} x ${n(first.height)} CSS px at ${n(first.left)}, ${n(first.top)}` : "none"],
      ["Topmost map element at the map centre", top],
      ["Centre", mapOn ? `${centre[0].toFixed(6)}, ${centre[1].toFixed(6)}` : "no location to centre on"],
      ["Zoom", `${n(Math.log2(cam.k))} (scale ${n(cam.k)}); rotation ${n(cam.rot)} deg`],
      ["Course location", hasLoc && okLL(c.lat, c.lng) ? `${Number(c.lat).toFixed(6)}, ${Number(c.lng).toFixed(6)}; source: ${c.coordSrc || "not recorded"}` : cand ? `none stored; a candidate is being placed (found by ${cand.from})` : "none stored"],
      ["Geometry", `${hs.length} holes: ${hs.filter((h) => h.tee).length} with a tee, ${hs.filter((h) => h.greenC).length} with a green centre, ${hs.filter((h) => h.line.length > 1).length} with a centre line, ${hs.filter((h) => h.green).length} green outlines, ${hs.reduce((a, h) => a + h.tees.length, 0)} tee boxes, ${hs.reduce((a, h) => a + h.fairways.length, 0)} fairways, ${hs.reduce((a, h) => a + h.hazards.length, 0)} hazards${cur ? `; hole ${cur.ref} open` : "; whole course shown"}`],
      ["Map source", view ? (view.saved ? `published map, version ${view.saved.version ?? "?"}` : view.live ? "OpenStreetMap build (nothing published)" : "nothing mapped") + (dirty ? "; unsaved draft changes" : "") : "not loaded"],
    ] };
  };
  const retryTiles = () => { setTileSt({}); setSlow(""); setTileGen((g) => g + 1); };
  const pickLayer = (l: Layer) => { setLayer(l); setSlow(""); setMsg(l === "grid" ? "Plain grid: no imagery or street map. Positions cannot be checked by eye; you will be asked to confirm them when you publish." : `${LAYER_NAME[l]} shown.`); };
  const recentre = () => { if (cur && holePts(cur).length) holeUp(cur); else if (cand) return; else fitTo(holes.flatMap(holePts), 0, view?.course); };

  // ---- the course's location (P12F): a course with none cannot be mapped, found by GPS or centred. It is set HERE:
  // find the course by name, or type its coordinates, move the map until the cross is on the course, then save.
  // The server keeps it audited (reason + evidence) and refuses a change made against a location that moved meanwhile.
  const locating = !!view && (!hasLoc || locEdit);
  const goCand = (p: Pt, from: string) => { lastFit.current = null; setCand({ from }); setCam({ cx: wx(p[1]), cy: wy(p[0]), k: 2 ** 16, rot: 0 }); setLocMsg(""); };
  const findByName = async () => {
    if (!course) return; setLocBusy("find"); setLocMsg("");
    try { const d: any = await (await fetch(`/api/geocode?name=${encodeURIComponent(course.name || "")}&where=${encodeURIComponent(course.where || "")}`)).json();
      if (okLL(d?.lat, d?.lng)) goCand([Number(d.lat), Number(d.lng)], "name"); else setLocMsg("No golf course of that name was found. Type its coordinates instead (for example from the club's website or a map app)."); }
    catch { setLocMsg("Couldn't search just now. Check the connection, or type the coordinates."); } finally { setLocBusy(""); }
  };
  const goTyped = () => { const p = parseLL(locTxt); if (!p) { setLocMsg("Type a latitude and a longitude, for example 43.0731, -89.4012."); return; } goCand(p, "typed"); };
  const saveLocation = async () => {
    if (!view || !cand) return; const p = U(size.w / 2, size.h / 2);
    setLocBusy("save"); setLocMsg("");
    try {
      const expect = okLL(view.course?.lat, view.course?.lng) ? { lat: Number(view.course.lat), lng: Number(view.course.lng) } : null;
      const d: any = await (await fetch("/api/admin/courses/location", { method: "POST", headers: H8, body: JSON.stringify({ id: courseId, lat: p[0], lng: p[1], expect, opId: `loc${Date.now()}` }) })).json();
      if (d.ok) { setCand(null); setLocEdit(false); setLocTxt(""); refit.current = true; await load(layout); onChanged?.(); setMsg("Course location saved. The map is centred on it."); }
      else setLocMsg(d.error === "location-conflict" ? "Not saved: someone else changed this course's location meanwhile. Reopen the map." : d.error === "invalid-coords" ? "Not saved: that is not a valid position." : "Couldn't save the location.");
    } catch { setLocMsg("Couldn't save the location. Check the connection."); } finally { setLocBusy(""); }
  };
  const tapeSegs = tape.slice(1).map((p, i) => geoYards(tape[i], p));
  const tapeYds = tape.length > 1 ? Math.round(tapeSegs.reduce((a, b) => a + b, 0)) : null;
  const tapeM = tape.length > 1 ? Math.round(tape.slice(1).reduce((a, p, i) => a + geoMeters(tape[i], p), 0)) : null;
  const teeNames: string[] = useMemo(() => [...new Set(((view?.course?.tees || []) as any[]).map((t) => String(t?.name || "").trim()).filter(Boolean))].slice(0, 12), [view]);
  const teeSel = teeNames.includes(teeName) ? teeName : teeNames[0] || "";
  // a scale bar: the fallback map (no imagery) still shows how far things are
  const scale = (() => { if (size.w < 120 || !mapOn || cam.k < 2 ** 11) return null; const per = geoYards(U(size.w / 2 - 50, size.h / 2), U(size.w / 2 + 50, size.h / 2)) / 100; if (!(per > 0)) return null; const nice = [5, 10, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].reduce((a, b) => (Math.abs(b / per - 90) < Math.abs(a / per - 90) ? b : a)); return { px: nice / per, yds: nice }; })();
  const holeNums = useMemo(() => { const n = new Set<number>(); cardHoles.forEach((c: any, i: number) => n.add(view?.layout ? i + 1 : Number(c.num))); holes.forEach((h) => n.add(h.ref)); const kept = view?.saved?.map?.holes || view?.live?.holes || []; if (!cardHoles.length && !(kept.length === 9 && kept.every((h: any) => h.ref <= 9))) for (let i = 1; i <= 18; i++) n.add(i); /* nothing says how many there are yet: all can be drawn */ return [...n].filter((x) => Number.isInteger(x) && x > 0).sort((a, b) => a - b); }, [cardHoles, holes, view]);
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
    if (!c && cardHoles.length) warn.push("This hole number is not on the scorecard.");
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
          {view && <span className={`cda-chip ${view.saved?.verified ? "ok" : view.saved ? "" : "warn"}`} data-testid="mw-state" data-version={view.saved?.version ?? undefined}>{view.saved ? (view.saved.verified ? "Verified" : "Not verified") : "No map yet"}</span>}
          {rep && rep.status !== "unknown" && <span className={`cda-chip ${rep.status === "ok" ? "ok" : rep.status === "mismatch" ? "bad" : "warn"}`} data-testid="mw-assoc">{rep.status === "ok" ? "Matches the scorecard" : rep.status === "mismatch" ? "Does not match the scorecard" : "Check against the scorecard"}</span>}
          {/* what golfers get of the published map while it, or a draft of it, is worked on */}
          {!layout && view?.saved && !view.saved.verified && view.integrity && view.integrity.validated !== true && view.integrity.status !== "mismatch" && <span className="cda-chip bad" data-testid="mw-golfers" data-shown="0">Not shown to golfers</span>}
          {!layout && view?.saved && !view.saved.verified && view.integrity?.validated === true && <span className="cda-chip ok" data-testid="mw-golfers" data-shown="1">{(view.integrity.hold || []).length ? `Golfers see it, except ${holeList((view.integrity.hold || []).map(Number))}` : "Golfers see it"}</span>}
          {dirty > 0 && <span className={`cda-chip mw-draft ${draftInfo.state === "error" ? "bad" : ""}`} data-testid="mw-draft" data-dirty={dirty} data-state={draftInfo.state} data-fit={draftFit()}>{draftInfo.state === "saved" ? `Draft saved${draftInfo.at ? ` ${whenTxt(draftInfo.at)}` : ""}` : draftInfo.state === "error" ? "Draft not saved" : "Saving draft…"}</span>}
          {dirty > 0 && blind[hi] && <span className="cda-chip warn" data-testid="mw-noref">Placed without imagery</span>}
        </div>
        <div className="mw-acts">
          <button className="cda-icon" onClick={undo} disabled={hi === 0} aria-label="Undo"><Undo2 size={18} /></button>
          <button className="cda-icon" onClick={redo} disabled={hi >= hist.length - 1} aria-label="Redo"><Redo2 size={18} /></button>
          <button className="ghostbtn mw-auto" disabled={!!busy || !hasLoc || !!stale} onClick={() => void build(cur ? cur.ref : null)} aria-label={cur ? `${holePts(cur).length ? "Fill in" : "Build"} hole ${cur.ref}` : "Build Course"} data-testid="mw-auto"><Sparkles size={16} aria-hidden /> <span className="mw-l">{busy === "fill" ? "Building…" : cur ? `${holePts(cur).length ? "Fill in" : "Build"} hole ${cur.ref}` : "Build Course"}</span><span className="mw-s" aria-hidden>{busy === "fill" ? "…" : "Build"}</span></button>
          <button className="ghostbtn mw-pvb" aria-label="Preview" disabled={!!busy || !view?.location || (!dirty && !view?.saved && !liveShown)} onClick={() => void doReview()}><Eye size={16} aria-hidden /> <span className="mw-l">Preview</span></button>
          <button className="primary" disabled={(!dirty && !liveShown) || !!busy || !!stale} onClick={() => void publish()}>{busy === "save" ? "Publishing…" : "Publish"}</button>
          <More id="mw-more" label="More map actions" items={[
            dirty > 0 ? { label: "Publish verified", icon: <Check size={16} aria-hidden />, off: !!busy || !!stale, on: () => void publish(true) } : { label: view?.saved?.verified ? "Re-verify" : "Verify", icon: <Check size={16} aria-hidden />, off: !!busy || !view?.saved, on: () => void save({}, true) },
            { label: "History", icon: <History size={16} aria-hidden />, off: !!busy || !view?.location, on: () => void openHistory() },
            cur && cardHoles.length > 0 && holePts(cur).length > 0 && { label: `Build hole ${cur.ref} again`, icon: <Sparkles size={16} aria-hidden />, off: !!busy || !!stale, on: () => void build(cur.ref, { redo: true }), id: "mw-rebuild" },
            { label: "OpenStreetMap courses here", icon: <RefreshCw size={16} aria-hidden />, off: !!busy || !view?.location, on: () => void loadOsm() },
            hasLoc && { label: "Course location", icon: <MapPin size={16} aria-hidden />, off: locEdit, on: () => { setLocEdit(true); setSelHole(null); }, id: "mw-loc-edit" },
            { label: "Map diagnostics", icon: <Activity size={16} aria-hidden />, on: () => setDiag(true), id: "mw-diag-open" },
            dirty > 0 && { label: "Discard draft", icon: <Trash2 size={16} aria-hidden />, on: () => void discardDraft(), bad: true },
          ]} />
        </div>
      </div>
      {issue && (
        <div className="mw-issue" data-testid="mw-issue" data-code={issue.code || undefined} role="alert">
          <AlertTriangle size={18} aria-hidden />
          <span><b>{issue.hole ? `Hole ${issue.hole}` : "This map"}</b>{issue.msg ? ` ${issue.msg}` : issue.code && MC_LABEL[issue.code] ? ` ${MC_LABEL[issue.code]}` : ""}{issue.hole && view && !holes.some((h) => h.ref === issue.hole) ? (view.liveState === "unreachable" ? " (Nothing is published, and OpenStreetMap could not be reached just now, so this hole cannot be shown.)" : liveShown ? " (This hole is not in the OpenStreetMap build golfers are served.)" : " (This hole is not mapped yet.)") : ""}</span>
          <button className="cda-icon sm" onClick={() => setIssue(null)} aria-label="Dismiss the issue"><X size={14} /></button>
        </div>
      )}
      {view && view.location && !view.saved && view.liveState && !(view.liveState === "none" && (!holes.length || dirty > 0)) && (
        <p className="mw-live" data-testid="mw-live" data-state={view.liveState} role="status">
          {view.liveState === "served"
            ? <>OpenStreetMap build golfers are served now, not saved{view.live?.osmName ? ` (${view.live.osmName})` : ""}: {view.live.holes.length} hole{view.live.holes.length === 1 ? "" : "s"}{view.live.guidance === "withheld" ? ", all distances withheld" : view.live.hold?.length ? `, hole${view.live.hold.length > 1 ? "s" : ""} ${view.live.hold.join(", ")} held (no distances shown)` : ""}.</>
            : view.liveState === "unreachable" ? "OpenStreetMap could not be reached just now. Try again shortly, or draw the holes here."
            : "OpenStreetMap has no holes drawn here. Tap a hole number and draw it."}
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
                  {!g.available ? "Golfers get no map: no hole has a green yet." : withheld ? (g.guidanceWhy === "mismatch" ? "Golfers are shown NO distances: this map does not match the scorecard and is not verified." : g.guidanceWhy === "ambiguous" ? "Golfers are shown NO distances: several courses or nines are blended in this map and it is not verified." : "Golfers are shown NO distances: nothing positively ties this map to the scorecard yet and it is not verified. Verify it to show distances.") : GEO_LABEL[st] || "Golfers see distances"}
                  {!withheld && held.length ? ` Held back (shown as being checked): hole${held.length > 1 ? "s" : ""} ${held.join(", ")}.` : ""}
                  {g.conflict && g.conflict.length ? ` Verified, but flagged for review: hole${g.conflict.length > 1 ? "s" : ""} ${g.conflict.join(", ")}.` : ""}
                </p>
                {g.available && <div className="mw-pv-holes" data-testid="mw-pv-holes">{(review.measures || []).map((m: any) => <span key={m.ref} className={`mw-pv-hole ${gHold(m.ref) ? "held" : ""}`}><b>{m.ref}</b>{gHold(m.ref) ? "no distance" : m.hasGreen ? (m.lineYds ?? m.straightYds) != null ? `${m.lineYds ?? m.straightYds} yds` : "green only" : "not mapped"}</span>)}</div>}
              </>
            ); })()}
          <b className="mw-pv-sub">{!review.draft ? "No draft: this is the published map" : `${review.changes.length} change${review.changes.length === 1 ? "" : "s"} in the draft`}</b>
          <ul>{review.changes.slice(0, 40).map((c: any, i: number) => <li key={i}>{c.ref ? `Hole ${c.ref}: ` : ""}{c.field === "number" ? `number ${c.from} → ${c.to}` : c.field === "holes" ? `${c.from} → ${c.to}` : c.field === "map" ? "new map started" : c.field === "hole" ? String(c.to) : `${String(c.field).replace(/-/g, " ")}${typeof c.to === "string" || typeof c.to === "number" ? ` (${c.to})` : " moved"}`}</li>)}</ul>
          <p className="hint left">{review.draft ? "Nothing is published yet." : "Golfers receive this now."}</p>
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
        </div>
      )}
      <div className="mw-main">
        <div className={`mw-stage ${full ? "mw-full" : ""}`} data-testid="mw-stage" data-full={full ? "1" : undefined}>
          {locating && (
            <div className="mw-noloc" data-testid="mw-noloc" role="group" aria-label="Course location">
              <div className="mw-noloc-h"><MapPin size={18} aria-hidden /><b>{hasLoc ? "Move this course's location" : "This course has no location yet"}</b>{hasLoc && <button className="cda-icon" onClick={() => { setLocEdit(false); setCand(null); setLocMsg(""); refit.current = true; fitTo(holes.flatMap(holePts), 0, view?.course); }} aria-label="Close"><X size={18} /></button>}</div>
              <p>{cand ? "Move the map until the cross is on the course (the clubhouse or the middle of the holes), then save." : hasLoc ? "Find the course by name or type its coordinates. Nothing changes until you save." : "Without a location the map cannot be centred, golfers get no hole map and the course is not found by GPS. Find it by name, or type its coordinates."}</p>
              <div className="mw-noloc-row">
                <button className="mw-tool" disabled={!!locBusy} onClick={() => void findByName()} data-testid="mw-loc-find"><Search size={15} /> {locBusy === "find" ? "Searching…" : "Find by name"}</button>
                <input className="mw-loc-in" aria-label="Latitude, longitude" placeholder="Latitude, longitude" inputMode="text" autoCapitalize="none" autoCorrect="off" value={locTxt} onChange={(e) => setLocTxt(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") goTyped(); }} />
                <button className="mw-tool" disabled={!locTxt.trim()} onClick={goTyped}>Go there</button>
                {cand && <button className="mw-tool go" disabled={!!locBusy} onClick={() => void saveLocation()} data-testid="mw-loc-save"><Check size={15} /> {locBusy === "save" ? "Saving…" : "Save this location"}</button>}
              </div>
              {locMsg && <p className="mw-noloc-msg" role="status">{locMsg}</p>}
            </div>
          )}
          {view && (imgState === "unavailable" || imgState === "slow" || imgState === "grid") && (
            <div className={`mw-imgbar ${imgState}`} data-testid="mw-imgbar" data-state={imgState} role="status">
              <AlertTriangle size={16} aria-hidden />
              <span>{imgState === "grid" ? "Plain grid: no imagery. Positions cannot be checked by eye." : imgState === "slow" ? `${LAYER_NAME[layer]} is taking a long time to load.` : `${LAYER_NAME[layer]} could not be loaded. A plain grid is shown instead; positions cannot be checked by eye.`}</span>
              {imgState !== "grid" && <button className="mw-tool" onClick={retryTiles}><RefreshCw size={15} /> Retry</button>}
              {layer !== "sat" && <button className="mw-tool" onClick={() => pickLayer("sat")}>Satellite</button>}
              {layer !== "street" && <button className="mw-tool" onClick={() => pickLayer("street")}>Street map</button>}
              {layer !== "grid" && <button className="mw-tool" onClick={() => pickLayer("grid")}>Continue on a plain grid</button>}
            </div>
          )}
          {view?.location && (
            <div className="mw-strip" role="group" aria-label="Holes" data-testid="mw-strip">
              <button className="cda-icon" onClick={() => stepHole(-1)} disabled={!holes.length} aria-label="Previous hole"><ChevronLeft size={18} /></button>
              <div className="mw-strip-nums" ref={stripRef}>
                <button className={`mw-hbtn all ${!cur ? "on" : ""}`} aria-pressed={!cur} onClick={wholeCourse}>All</button>
                {holeNums.map((n) => { const h = holes.find((x) => x.ref === n); const f = fitOf(n);
                  return <button key={n} className={`mw-hbtn ${cur && h && cur.uid === h.uid ? "on" : ""} ${h ? "" : "none"} ${f?.verdict === "fails" ? "bad" : ""} ${h?.prop && !h.prop.sure ? "ask" : ""} ${issue?.hole === n ? "issue" : ""}`} aria-pressed={!!(cur && h && cur.uid === h.uid)} aria-label={`Hole ${n}${h ? (h.prop && !h.prop.sure ? ", check its place" : "") : ", not mapped: add it"}${issue?.hole === n ? ", has an issue" : ""}`} onClick={() => (h ? openHole(h) : addHole(n))}>{n}</button>; })}
              </div>
              <button className="cda-icon" onClick={() => stepHole(1)} disabled={!holes.length} aria-label="Next hole"><ChevronRight size={18} /></button>
            </div>
          )}
          <div className="mw-canvas" ref={boxRef} data-img={imgState} data-layer={layer}>
            {tiles.length > 0 && (
              <div className="mw-tilebox" aria-hidden style={cam.rot % 360 !== 0 ? { transform: `rotate(${cam.rot}deg)` } : undefined} data-testid="mw-tilebox">
                {tiles.map((t) => <img key={`${tileGen}/${t.key}`} className="mw-tile" alt="" draggable={false} src={t.src} data-k={t.key} data-st={tileSt[t.key] || "wait"} style={{ left: size.w / 2 + t.l, top: size.h / 2 + t.t, width: t.s + 0.6, height: t.s + 0.6 }} onLoad={(e) => markTile(t.key, (e.currentTarget.naturalWidth || 0) > 0 ? "ok" : "err")} onError={() => markTile(t.key, "err")} />)}
              </div>
            )}
            <svg ref={svgRef} className={`mw-svg ${tool !== "move" ? "placing" : ""} ${geoOn ? "" : "nogeo"}`} width={size.w} height={size.h} role="application" aria-label={cur ? `Hole ${cur.ref} map editor` : "Whole course map"}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel}>
              {!refOk && (() => { const sp = scale ? Math.max(24, scale.px) : 48; const [ox, oy] = mapOn && view?.course && okLL(view.course.lat, view.course.lng) ? S([Number(view.course.lat), Number(view.course.lng)]) : [size.w / 2, size.h / 2];
                return <><defs><pattern id="mw-gridp" width={sp} height={sp} patternUnits="userSpaceOnUse" patternTransform={`translate(${(ox % sp).toFixed(2)} ${(oy % sp).toFixed(2)}) rotate(${cam.rot})`}><path d={`M${sp} 0H0V${sp}`} className="mw-gridl" /></pattern></defs><rect width={size.w} height={size.h} fill="url(#mw-gridp)" className="mw-grid" data-testid="mw-grid" /></>; })()}
              {osm && (osm.courses || []).map((c: any) => (c.outline || []).map((h: any) => h.line && h.line.length > 1 ? <path key={`o${c.i}_${h.ref}`} d={path(h.line, false)} className={`mw-osm ${c.assoc?.status === "mismatch" ? "bad" : ""}`} /> : null))}
              {(!cur || tool === "boundary") && bnd.map((r, i) => <path key={`b${i}`} d={path(r)} className="mw-bnd" data-testid="mw-bnd" />)}
              {tool === "boundary" && !draw.length && bnd.map((r, i) => { let last: [number, number] | null = null; return r.map((p, j) => { const at = S(p); if (last && Math.hypot(at[0] - last[0], at[1] - last[1]) < 22) return null; last = at; return handle(`bnd:${i}:${j}`, p, "v"); }); })}
              {shown.map((h) => (
                <g key={h.uid} className={`mw-hole ${cur ? "on" : ""}`}>
                  {h.rough.map((f, i) => <path key={`r${i}`} d={path(f)} className={`mw-rough ${cur && sel?.kind === "rough" && sel.idx === i ? "sel" : ""}`} data-s={cur ? `rough:${i}` : undefined} data-hole={cur ? undefined : h.uid} />)}
                  {h.fairways.map((f, i) => <path key={`f${i}`} d={path(f)} className={`mw-fw ${cur && sel?.kind === "fairway" && sel.idx === i ? "sel" : ""}`} data-s={cur ? `fairway:${i}` : undefined} data-hole={cur ? undefined : h.uid} />)}
                  {(() => { let b = -1, w = -1; return h.hazards.map((zz, i) => { const idx = zz.kind === "bunker" ? ++b : ++w; return <path key={`z${i}`} d={[zz.poly, ...(zz.holes || [])].map((r) => path(r)).join(" ")} fillRule="evenodd" className={`mw-${zz.kind} ${cur && sel?.kind === zz.kind && sel.idx === idx ? "sel" : ""}`} data-s={cur ? `${zz.kind}:${idx}` : undefined} data-hole={cur ? undefined : h.uid} />; }); })()}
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
              {cand && <g className="mw-cross" data-testid="mw-cross" pointerEvents="none"><circle cx={size.w / 2} cy={size.h / 2} r={15} /><path d={`M${size.w / 2 - 26} ${size.h / 2}H${size.w / 2 + 26}M${size.w / 2} ${size.h / 2 - 26}V${size.h / 2 + 26}`} /></g>}
            </svg>
            {mapOn && <>
            <div className="mw-ctl" role="group" aria-label="Map view">
              <button className="cda-icon" onClick={() => zoomAt(1.5)} aria-label="Zoom in"><Plus size={18} /></button>
              <button className="cda-icon" onClick={() => zoomAt(1 / 1.5)} aria-label="Zoom out"><Minus size={18} /></button>
              <button className="cda-icon" onClick={recentre} disabled={!mapOn} aria-label={cur ? `Recentre on hole ${cur.ref}` : "Recentre on the course"} data-testid="mw-recentre"><LocateFixed size={18} /></button>
              <button className={`cda-icon ${layer !== "grid" ? "on" : ""}`} onClick={() => pickLayer(LAYER_NEXT[layer])} aria-label={`Map layer: ${LAYER_NAME[layer]}. Switch to ${LAYER_NAME[LAYER_NEXT[layer]].toLowerCase()}`} data-testid="mw-layer" data-layer={layer}><Layers size={18} /></button>
              <button className={`cda-icon ${geoOn ? "on" : ""}`} onClick={() => setGeoOn(!geoOn)} aria-pressed={geoOn} aria-label={geoOn ? "Hide the drawn shapes" : "Show the drawn shapes"} data-testid="mw-geo">{geoOn ? <Shapes size={18} /> : <EyeOff size={18} />}</button>
              <button className={`cda-icon ${full ? "on" : ""}`} onClick={() => setFull(!full)} aria-label={full ? "Exit full screen" : "Full screen"} aria-pressed={full} data-testid="mw-full">{full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}</button>
            </div>
            <div className="mw-ctl mw-ctl-rot" role="group" aria-label="Map rotation">
              <button className="cda-icon" onClick={() => { moved.current = true; setCam((c) => ({ ...c, rot: c.rot - 15 })); }} aria-label="Rotate left"><RotateCcw size={18} /></button>
              <button className="cda-icon" onClick={() => { moved.current = true; setCam((c) => ({ ...c, rot: c.rot + 15 })); }} aria-label="Rotate right"><RotateCw size={18} /></button>
              <button className="cda-icon" onClick={() => { moved.current = true; setCam((c) => ({ ...c, rot: 0 })); }} disabled={cam.rot % 360 === 0} aria-label="North up"><Compass size={18} style={{ transform: `rotate(${cam.rot - 45}deg)` }} /></button>
            </div>
            </>}
            {cur && curCard && !cur.prop && tape.length === 0 && (
              <div className="mw-readout" data-testid="mw-readout">
                <b>Hole {cur.ref}</b>
                {curCard.c && <span>Par {curCard.c.par ?? "—"}</span>}
                {(() => { const cy = curCard.tees.find((t) => t.yards != null)?.yards ?? (curCard.c && Number(curCard.c.yards) > 0 ? Number(curCard.c.yards) : null); return cy != null ? <span>Card {cy} {cardUnit.abbr}</span> : null; })()}
                <span>{curCard.m.lineYds != null ? `Mapped ${inCard(curCard.m.lineYds)} ${cardUnit.abbr}` : "Not measured yet"}</span>
                {curCard.f && curCard.f.verdict !== "unknown" && <em className={curCard.f.verdict === "fits" ? "ok" : curCard.f.verdict === "fails" ? "bad" : "warn"}>{curCard.f.verdict === "fits" ? "Fits" : curCard.f.verdict === "fails" ? "Does not fit" : "Loose"}</em>}
              </div>
            )}
            {view && imgState !== "ok" && imgState !== "noloc" && <div className="mw-imgnote" data-testid="mw-imgnote" data-state={imgState}>{imgState === "loading" || imgState === "slow" ? <><span className="spin xs" /> Loading {LAYER_NAME[layer].toLowerCase()}…</> : imgState === "grid" ? `Plain grid${scale ? `: squares are ${scale.yds} yds` : ""}` : `${LAYER_NAME[layer]} unavailable: plain grid${scale ? `, squares are ${scale.yds} yds` : ""}`}</div>}
            {view && imgState === "noloc" && <div className="mw-empty" data-testid="mw-empty-noloc">No location: nothing can be shown here yet. Use "Find by name" or type the coordinates above.</div>}
            {view && mapOn && !cand && cur && holePts(cur).length === 0 && <div className="mw-empty sm" data-testid="mw-empty-hole">Hole {cur.ref} has nothing mapped yet. {tool === "tee" ? "Tap the map where its tee is." : tool === "greenC" ? "Tap the map where its green is." : "Choose Tee, then tap the map."}</div>}
            {view && mapOn && !cand && !cur && holes.length === 0 && busy !== "load" && <div className="mw-empty sm" data-testid="mw-empty-course">{view.liveState === "none" ? "OpenStreetMap has no holes drawn here. Tap a hole number and draw it." : "No holes are mapped here yet. Tap a hole number above to start."}</div>}
            {tape.length > 0 && (
              <div className="mw-tapeout" data-testid="mw-tape">
                <span className="mw-tape-tot">{tapeYds != null ? `${tapeYds} yds · ${tapeM} m` : "Tap the next point"}</span>
                {tape.length > 1 && <button className="cda-icon sm" onClick={() => setTape((t) => t.slice(0, -1))} aria-label="Remove the last measured point"><Undo2 size={14} /></button>}
                <button className="cda-icon sm" onClick={() => setTape([])} aria-label="Clear measurement"><X size={14} /></button>
                {tapeSegs.length > 1 && <ol className="mw-tape-segs" data-testid="mw-tape-segs">{tapeSegs.map((y, i) => <li key={i}>{ydm(y)}</li>)}</ol>}
              </div>
            )}
      {fillRes && !cur?.prop && (() => { const t = fillText(fillRes); return (
        <div className="mw-fill" data-testid="mw-fill" role="status">
          <span><b>{t.got}</b>{fillRes.choose && fillRes.only == null ? " Several courses or nines are drawn here: choose this one in the list." : ""}{t.not ? ` ${t.not}` : ""}</span>
          {fillRes.added && <button className="ghostbtn" onClick={() => { undo(); setFillRes(null); }}>Undo</button>}
          {!cur && open9.length > 0 && <button className="primary" onClick={() => { setFillRes(null); openHole(askWhich(open9)!); }}>Check {open9.length} hole{open9.length > 1 ? "s" : ""}</button>}
          <button className="cda-icon" onClick={() => setFillRes(null)} aria-label="Close"><X size={18} /></button>
        </div>); })()}
      {cur?.prop && !fillRes?.made?.reason && (
        <div className="mw-fill mw-prop" data-testid="mw-prop" data-sure={cur.prop.sure ? "1" : "0"} role="status">
          <span><b>Is this hole {cur.ref}?</b> {cur.prop.why.join(". ")}.</span>
          {cur.prop.other && <button className="ghostbtn" disabled={!!busy || !!stale} onClick={() => void build(cur.ref, { at: { ref: cur.ref, green: cur.prop!.other!.line[cur.prop!.other!.line.length - 1] } })}>Other place</button>}
          <button className="primary" disabled={!!busy || !!stale} onClick={() => accept(cur.uid)}>Looks right</button>
        </div>)}
      {!cur && !fillRes && open9.length > 0 && (
        <div className="mw-fill mw-prop" data-testid="mw-props" role="status">
          <span><b>{open9.length} hole{open9.length > 1 ? "s" : ""} to check</b></span>
          <button className="primary" onClick={() => openHole(askWhich(open9)!)}>Check hole {askWhich(open9)!.ref}</button>
        </div>)}
            {(msg || placeMsg) && <p className="mw-msg" role="status">{msg || placeMsg}{msg && <button type="button" className="cda-icon sm" onClick={() => setMsg("")} aria-label="Close the message"><X size={14} /></button>}</p>}
            {busy === "load" && <div className="mw-wait"><span className="spin sm" /> Opening the map…</div>}
            {cur && surveying && onPhone && mapOn && !cand && <button className="mw-tool go mw-here" disabled={here || !!busy || !!stale} onClick={() => void markHere()} aria-label="Mark here, where I am standing" data-testid="mw-here"><LocateFixed size={16} /> {here ? "Finding you…" : "Mark here"}</button>}
            <div className="mw-foot">
              {scale && <div className="mw-scale" style={{ width: Math.round(scale.px) }} data-testid="mw-scale">{scale.yds} yds · {Math.round(scale.yds / M2Y)} m</div>}
              <div className="mw-attr" data-testid="mw-attr">{layer !== "grid" && (imgState === "ok" || imgState === "loading" || imgState === "slow") ? `${LAYERS[layer].attr} · ` : ""}Map data © OpenStreetMap contributors</div>
            </div>
          </div>
          <div className="mw-tools" role="toolbar" aria-label="Editing tools">
            {cur ? (
              <>
                <b className="mw-cur">Hole {cur.ref}</b>
                {([["move", MousePointer2], ["tee", CircleDot], ["greenC", Flag], ["line", Spline], ["green", Pentagon], ["teebox", Pentagon], ["fairway", Pentagon], ["rough", Pentagon], ["bunker", Pentagon], ["water", Pentagon], ["measure", Ruler]] as [Tool, any][]).map(([t, Icon]) => (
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
                <button className="mw-tool" disabled={!hasLoc || locEdit} onClick={() => addHole()}><Plus size={15} /> Add a hole</button>
                <button className={`mw-tool ${tool === "boundary" ? "on" : ""}`} aria-pressed={tool === "boundary"} disabled={!hasLoc || locEdit} onClick={() => pickTool(tool === "boundary" ? "move" : "boundary")} data-testid="mw-boundary"><BoxSelect size={15} /> Course outline</button>
                {tool === "boundary" && draw.length > 0 && <><button className="mw-tool go" disabled={draw.length < 3} onClick={finishDraw}><Check size={15} /> Finish course outline</button><button className="mw-tool" onClick={() => setDraw([])}><X size={15} /> Cancel</button></>}
                {tool === "boundary" && !draw.length && bnd.length > 0 && <button className="mw-tool del" onClick={() => commit(hist[hi], [])}><Trash2 size={15} /> Remove outline</button>}
                <span className="mw-hint">{tool === "boundary" ? (draw.length ? "Tap around the course, then Finish." : bnd.length ? "Drag a point, or tap around the course to add another outline." : "Tap around the course, then Finish.") : holes.length ? "Tap a hole to edit it." : view && !view.location ? "This course has no location yet: set it above to start mapping." : "No holes yet: use Build Course, or tap a hole number and draw it."}</span>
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
          {diag && <MapDiagnostics snapshot={diagSnapshot} onClose={() => setDiag(false)} />}
        </div>
        <div className="mw-side">
          {cur && curCard && (
            <div className="mw-holecard" data-testid="mw-holecard">
              <div className="mw-hc-h"><b>Hole {cur.ref}</b><span>{curCard.c ? `Par ${curCard.c.par ?? "—"}${curCard.c.si != null ? ` · Stroke index ${curCard.c.si}` : ""}` : cardHoles.length ? "Not on the scorecard" : ""}</span>
                {curCard.f && curCard.f.verdict !== "unknown" && <span className={`cda-chip ${curCard.f.verdict === "fits" ? "ok" : curCard.f.verdict === "fails" ? "bad" : "warn"}`}>{curCard.f.verdict === "fits" ? "Fits the card" : curCard.f.verdict === "fails" ? "Does not fit" : "Loose fit"}</span>}</div>
              <div className="mw-hc-len" data-testid="mw-hc-len">Mapped: {curCard.m.lineYds != null ? <b>{ydm(curCard.m.lineYds)}</b> : <b>—</b>} along the centerline{curCard.m.straightYds != null && curCard.m.straightYds !== curCard.m.lineYds ? `, ${ydm(curCard.m.straightYds)} straight` : ""}</div>
              {curCard.tees.length > 0 ? (
                <table className="mw-hc-tees"><thead><tr><th>Tee</th><th>Card</th><th>From its point</th></tr></thead>
                  <tbody>{curCard.tees.map((t) => <tr key={t.name}><td>{t.name}</td><td>{t.yards != null ? `${t.yards} ${cardUnit.abbr}` : "—"}</td><td>{t.mapped != null ? `${t.mapped} ${cardUnit.abbr}${t.yards ? ` (${t.mapped - t.yards >= 0 ? "+" : ""}${t.mapped - t.yards})` : ""}` : "no point"}</td></tr>)}</tbody></table>
              ) : curCard.c && Number(curCard.c.yards) > 0 ? <div className="mw-hc-len">Card: {curCard.c.yards} {cardUnit.abbr}</div> : <div className="mw-hc-len">The scorecard has no yardage for this hole.</div>}
              {cur.line.length > 1 && <HoleHeights key={JSON.stringify([cur.line[0], cur.line[cur.line.length - 1]])} line={cur.line} metric={cardUnit.unit === "m"} adminKey={adminKey} />}
              <ul className="mw-hc-feat" data-testid="mw-hc-feat">{([["green", "Green", cur.green ? 1 : 0], ["teebox", "Tee boxes", cur.tees.length], ["fairway", "Fairway", cur.fairways.length], ["rough", "Rough", cur.rough.length], ["bunker", "Bunkers", cur.hazards.filter((z) => z.kind === "bunker").length + cur.marks.filter((m) => m.kind === "bunker").length], ["water", "Water", cur.hazards.filter((z) => z.kind === "water").length + cur.marks.filter((m) => m.kind === "water").length]] as [ShapeKind, string, number][]).map(([k, w, n]) => { const can = k === "bunker" || k === "water", no = can && cur.none.includes(k); return (
                <li key={k} data-kind={k} data-state={n ? "drawn" : no ? "none" : "unknown"}><span>{w}</span>{n ? <b>{n}</b> : can ? <button type="button" className={`mw-none ${no ? "on" : ""}`} aria-pressed={no} onClick={() => commit(patch(cur.uid, (h) => ({ ...h, none: no ? h.none.filter((x) => x !== k) : [...h.none, k] })))}>None on this hole</button> : <em>Not drawn</em>}</li>); })}</ul>
              {curCard.warn.length > 0 && <ul className="mw-hc-warn" data-testid="mw-hc-warn">{curCard.warn.map((w, i) => <li key={i}>{w}</li>)}</ul>}
            </div>
          )}
          {(() => { const list = (view?.issues || []).filter((x: any) => x.severity !== "info" && !(x.code === "card-absent" && !cardHoles.length) && !(x.code === "map-missing" && holes.length > 0)); if (!list.length) return null; return (
            <div className="mw-issues" data-testid="mw-issues">
              <b>{liveShown ? "Open problems with the map golfers are served (OpenStreetMap build, not saved)" : "Open problems with the published map"}</b>
              <ul>{list.slice(0, 14).map((x: any, i: number) => { const h = x.hole ? holes.find((y) => y.ref === x.hole) : null; return (
                <li key={i} className={x.severity === "block" ? "bad" : ""}>{x.hole ? <button className="cda-link" onClick={() => { if (h) { setSelHole(h.uid); setSel(null); setTool("move"); holeUp(h); } else addHole(x.hole); }}>Hole {x.hole}</button> : <span>Course</span>} {x.detail}</li>); })}</ul>
              {list.length > 14 && <p className="hint left">and {list.length - 14} more.</p>}
            </div>); })()}
          {cardHoles.length > 0 && <p className="hint left" data-testid="mw-card-unit" data-unit={cardUnit.unit} data-how={cardUnit.how}>Scorecard distances are in <b>{cardUnit.word}</b>{cardUnit.how === "recorded" ? " (recorded for this course)" : cardUnit.how === "declared" ? " (stated by the card's source)" : cardUnit.how === "inferred" ? " — worked out from the mapped lengths, not recorded. Record the unit on the Scorecard tab." : " — no unit is recorded; they are read as yards. Record the unit on the Scorecard tab if this card is metric."}{cardUnit.unit === "m" ? " The map column is shown in metres to match." : ""}</p>}
          {view && cardHoles.length === 0 && !cur && <p className="hint left mw-nocard">There is no scorecard yet. The map can be drawn first.</p>}
          <table className="mw-table" data-testid="mw-table" hidden={cardHoles.length === 0}>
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
          {cardHoles.length > 0 && holes.filter((h) => !cardHoles.some((c: any, i: number) => (view?.layout ? i + 1 : c.num) === h.ref)).length > 0 && (
            <p className="hint left" data-testid="mw-extra">Mapped but not on the scorecard: {holes.filter((h) => !cardHoles.some((c: any, i: number) => (view?.layout ? i + 1 : c.num) === h.ref)).map((h) => h.ref).join(", ")}.</p>
          )}
          {!card && view && <p className="hint left">Composed nines are not checked against the scorecard yet; distances are still shown.</p>}
        </div>
      </div>
    </div>
  );
}
