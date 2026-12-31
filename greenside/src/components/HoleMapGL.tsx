import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useOverlay } from "../lib/overlay9"; // MODAL9
import { Minus, Plus, Check, X, ChevronLeft, ChevronRight, MapPin, Settings, Crosshair, ArrowLeft, ArrowRight } from "lucide-react";
import HoleStandingLine, { type HoleStandingProps } from "./hole/HoleStandingLine"; // P15-A
import { CaddieBlock, CaddieSheet, useCaddie, type CaddieProps, type OnMap } from "./hole/Caddie"; import CaddieLayer, { CaddieLegend } from "./hole/CaddieLayer"; import DistanceArcs from "./hole/DistanceArcs"; // B4, B8, arcs
import { dispDist, dispUnit } from "../lib/prefs";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { ydsBetween, useTargetDistance, recommendationDistance } from "./hole/useTargetDistance";
import { useFocusReturn } from "./hole/useHoleViewport";
import { puttsCap, strokesBlock, puttsBlock } from "../lib/dockGuard";   // SV2
import { playingAnchor, framePlayingView, inTheClear, measurePlayingPad, measurePanels, type PlayingAnchor } from "./hole/playingCamera";   // OWNER5-HOLE
import GsLoading from "./GsLoading";   // LOAD9 — the shared branded loader

// WS-A2 — the score target picked in the totals card survives the Hole / Scorecard tab round-trip (the hole view
// unmounts) for the same group on the same hole. Keyed by the score entities + hole; in memory only, never stored.
const selMemo = new Map<string, string>();
// Esri World Imagery (the hole view's satellite basemap). LOAD9: tiles are NOT stored by the service worker or
// IndexedDB — the ArcGIS basemap terms allow normal browser caching but not storing or prefetching imagery for later
// use outside Esri's own offline tools — so the browser's HTTP cache (the CDN's own cache headers) is the only cache.
const ESRI_TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";

// The parsed hole from /api/holemap. All coordinates are [lat, lon] (OSM order).
type Hole = {
  ref: number | null; par: number | null;
  line: number[][]; tee: number[]; green: number[][] | null; greenC: number[];
  fairways: number[][][]; rough: number[][][]; tees: number[][][];
  hazards: { kind: string; poly: number[][]; /** islands */ holes?: number[][][]; /** a lake or river far larger than the hole */ cut?: boolean; c: number[] }[];
  teeToGreenYds: number;
  derived?: boolean;   // endpoint-derived hole (worker/holeMerge.ts): its green outline is synthetic, never measured to
};
type LL = [number, number]; // [lon, lat] for GeoJSON / MapLibre

// [lat,lon] -> [lon,lat], and close a ring so it's a valid GeoJSON polygon.
const toLL = (p: number[]): LL => [p[1], p[0]];
const ring = (poly: number[][]): LL[] => {
  const r = poly.map(toLL);
  if (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1])) r.push(r[0]);
  return r;
};
// Yards between two [lon,lat] points, computed on real geographic coordinates (not pixels).
const yds = ydsBetween;
// A usable map coordinate: finite and in range. Guards against garbage/NaN coords snapping the camera to
// the default world view (center [0,0], zoom 0) — a bad coordinate is treated as "no coordinate" instead.
const okLL = (p: LL | null | undefined): p is LL =>
  !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;


const ESRI_SOURCE = { type: "raster", tiles: [ESRI_TILES], tileSize: 256, attribution: "Imagery © Esri, Maxar, Earthstar Geographics" };
// The same imagery from further out, under the sharp picture: one to four tiles hold the whole view and most of the course around it, so a hole opens on a
// picture after one round trip and the next hole has one at once, while its own tiles arrive. Only what the view shows is asked for, nothing is stored or
// fetched ahead by GS2 (Esri's terms). Zoomed out, the sharp picture IS this one, so the layer steps aside.
const ESRI_FAR = { ...ESRI_SOURCE, maxzoom: 15 };
const IMAGERY: { id: string; src: any; layer: any }[] = [
  { id: "esri-far", src: ESRI_FAR, layer: { id: "esri-far", type: "raster", source: "esri-far", minzoom: 14.5, paint: { "raster-fade-duration": 0 } } },
  { id: "esri", src: ESRI_SOURCE, layer: { id: "esri", type: "raster", source: "esri", paint: { "raster-fade-duration": 100 } } }, // (300 ms of fading in, on every tile, was part of the wait)
];

// A phone's hole is about 20 tiles; asked for 16 at a time (MapLibre's limit) the last ones waited for a second round trip.
try { maplibregl.setMaxParallelImageRequests(32); } catch { /* keep its own limit */ }

/** GAP1 — state of the satellite tiles the map currently holds for its view. null when the cache cannot be read. */
function tileHealth(map: any, id = "esri"): { ok: number; failed: number; pending: number; known: boolean } | null {
  try {
    const sc = map?.style?.sourceCaches?.[id]; const tiles = sc && sc._tiles;
    if (!tiles) return null;
    // Only tiles that lie in the current view count: the cache also keeps tiles of the view just left while they fade.
    const b = map.getBounds(), W = b.getWest(), E = b.getEast(), S = b.getSouth(), N = b.getNorth();
    const lon = (x: number, z: number) => (x / 2 ** z) * 360 - 180, lat = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
    let ok = 0, failed = 0, pending = 0;
    for (const k of Object.keys(tiles)) {
      const t = tiles[k], c = t && t.tileID && t.tileID.canonical; if (!c) continue;
      if (lon(c.x + 1, c.z) < W || lon(c.x, c.z) > E || lat(c.y, c.z) < S || lat(c.y + 1, c.z) > N) continue;
      const st = t.state; if (st === "loaded" || st === "reloading" || st === "expired") ok++; else if (st === "errored") failed++; else if (st === "loading") pending++;
    }
    return { ok, failed, pending, known: true };
  } catch { return null; }
}

/** GAP1 — the hole as a plain outline (no WebGL, no imagery): the same features the map draws, projected locally with
 *  the tee at the bottom and the green at the top. Plain SVG shapes only. */
function PlainHole({ fc }: { fc: any }) {
  const feats: any[] = (fc && fc.features) || [];
  const pts: LL[] = [];
  for (const f of feats) { const c = f.geometry.type === "Polygon" ? f.geometry.coordinates[0] : f.geometry.coordinates; for (const p of c) pts.push(p); }
  if (pts.length < 2) return null;
  const center = feats.find((f) => f.properties.kind === "center");
  const lat0 = pts.reduce((a, p) => a + p[1], 0) / pts.length, lon0 = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320, ky = 110540;
  const m = (p: LL): [number, number] => [(p[0] - lon0) * kx, (p[1] - lat0) * ky];
  // rotate so the line of play runs up the screen
  let rot = 0;
  if (center) { const c = center.geometry.coordinates, a = m(c[0]), b = m(c[c.length - 1]); rot = Math.atan2(b[0] - a[0], b[1] - a[1]); }
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const r = (p: LL): [number, number] => { const [x, y] = m(p); return [x * cs - y * sn, -(x * sn + y * cs)]; };
  const all = pts.map(r);
  const minX = Math.min(...all.map((p) => p[0])), maxX = Math.max(...all.map((p) => p[0])), minY = Math.min(...all.map((p) => p[1])), maxY = Math.max(...all.map((p) => p[1]));
  const pad = Math.max(12, (maxY - minY) * 0.06), w = Math.max(40, maxX - minX) + pad * 2, h = Math.max(40, maxY - minY) + pad * 2;
  const sw = Math.max(w, h) / 220;
  const str = (c: LL[]) => c.map((p) => { const q = r(p); return `${(q[0] - minX + pad + (w - (maxX - minX) - pad * 2) / 2).toFixed(1)},${(q[1] - minY + pad + (h - (maxY - minY) - pad * 2) / 2).toFixed(1)}`; }).join(" ");
  const fill: Record<string, [string, number]> = { fairway: ["#8ed081", 0.35], water: ["#2f80ed", 0.55], bunker: ["#efe2b0", 0.8], tee: ["#4da3ff", 0.7], green: ["#2ecc71", 0.6] };
  const line = center ? center.geometry.coordinates as LL[] : null;
  const end = (p: LL) => str([p]).split(",").map(Number);
  return (
    <svg className="glmap-plain" viewBox={`0 0 ${w.toFixed(1)} ${h.toFixed(1)}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Hole outline">
      {feats.filter((f) => f.geometry.type === "Polygon").map((f, i) => { const k = f.properties.kind, st = fill[k] || ["#9aa4b2", 0.4]; return <path key={i} className={`pl-${k}`} fillRule="evenodd" d={f.geometry.coordinates.map((c: LL[]) => `M${str(c).replace(/ /g, "L")}Z`).join("")} fill={st[0]} fillOpacity={st[1]} stroke={st[0]} strokeWidth={sw * 0.7} />; })}
      {line && <polyline className="pl-center" points={str(line)} fill="none" stroke="currentColor" strokeWidth={sw} strokeDasharray={`${sw * 3} ${sw * 3}`} strokeOpacity={0.7} />}
      {line && <circle className="pl-teept" cx={end(line[0])[0]} cy={end(line[0])[1]} r={sw * 2.4} fill="#4da3ff" stroke="currentColor" strokeWidth={sw * 0.6} />}
      {line && <circle className="pl-greenpt" cx={end(line[line.length - 1])[0]} cy={end(line[line.length - 1])[1]} r={sw * 2} fill="#ffd60a" stroke="currentColor" strokeWidth={sw * 0.6} />}
    </svg>
  );
}

type PlayerScore = { id: string; name: string; isMe: boolean; val: number | null; toParTxt: string; toParCls: string; color?: string; putts?: number | null };

const strokesText = (who: string, n: number) => `${who} ${n > 0 ? (who === "You" ? "get" : "gets") : (who === "You" ? "give" : "gives")} ${n < 0 ? "back " : ""}${Math.abs(n)} stroke${Math.abs(n) > 1 ? "s" : ""} here`;

const NOT_SHOWN: OnMap = { spread: false, hazards: false };

export default function HoleMapGL({ pin, tempGreen, shot, away, arcs, onAimed, tray, hole, me, nav, track, players, onAdjust, onScorePar, capture, center, onSaveHole, onSkip, saving, selectableScoreTarget, expectedYards, caddie, distLabel, distReliable, menu, pops, trackFor, distApprox, teeCaption, scorePending }: {
  hole: Hole; me?: { lat: number; lng: number; acc?: number } | null;
  nav?: { num: number; par: number; yards: number; si: number; onPrev: () => void; onNext: () => void; canPrev: boolean; canNext: boolean; standing?: HoleStandingProps };
  track?: { on: boolean; strokes: number; fir?: boolean | null; onFir: (v: boolean | null) => void; putts?: number | null; onPutts: (v: number | null) => void; puttsLocked?: string | null };
  players?: PlayerScore[];
  onAdjust?: (id: string, d: number) => void;
  onScorePar?: (id: string) => void;
  capture?: boolean; center?: number[]; saving?: boolean;
  // Two-point "Map this hole": the golfer confirms a tee and/or a green; only confirmed endpoints are
  // sent. onSkip dismisses mapping for this hole so scoring is never blocked.
  onSaveHole?: (ends: { tee?: { lat: number; lng: number; src: "tap" | "gps" }; green?: { lat: number; lng: number; src: "tap" | "gps" } }) => void;
  onSkip?: () => void;
  expectedYards?: number | null; // the hole's scorecard yardage (selected tee), for a warn-only capture check
  // Opt-in (Cup group scoring): make the rows of the top-right totals card selectable so the dock edits the
  // chosen player. Off for regular rounds. The authenticated actor is unchanged — this only picks the
  // score target, which the parent already authorizes via onAdjust/onScorePar.
  selectableScoreTarget?: boolean;
  // R-SHARED-1 (S4) — ONE layout for every format (the former Cup-only compact layout fork is retired).
  // Handicap strokes received on this hole per score entity (adapter-computed); the dock caption shows the
  // active entity's pops.
  pops?: Record<string, number>;
  // OWNER-3 — per-entity stat capture for the dock (group/match scoring: the stats follow the selected ball).
  trackFor?: (id: string) => { on: boolean; strokes: number; fir?: boolean | null; fairway?: string | null; onFairway?: (v: any) => void; onFir: (v: boolean | null) => void; putts?: number | null; onPutts: (v: number | null) => void; puttsLocked?: string | null } | undefined;
  distApprox?: boolean;               // the mapped tee disagrees materially with the card: distances are approximate
  /** P18 — where the club says the hole is cut today [lat, lng]; the green and its center stay as they are */ pin?: [number, number] | null; tempGreen?: boolean;
  teeCaption?: string | null;         // WS-G: tee-specific origin caption ("From White tee" / "≈ White tee") when associated
  // WS-A2 — a score/stat write for this match is still in flight: switching the score target needs a second tap.
  scorePending?: boolean;
  // P13 I — the Smart Caddie for THIS golfer (their bag, the wind). Null when a competition does not allow advice or
  // the golfer turned it off: then no club, plays-like number or reason is shown. `distLabel` conveys GPS
  // reliability (current/approximate/last-known/tee-reference) so a suggestion is never shown as confident
  // from stale/absent GPS.
  caddie?: CaddieProps | null;
  distLabel?: string;
  distReliable?: boolean;
  // §4 — extra controls (GPS, share, club tips, shots) live behind a gear menu ON the map so nothing scrolls
  // below it. The parent supplies the menu items; the gear + dropdown + recenter are provided here.
  menu?: ReactNode;
  onAimed?: (ll: LL) => void;             // the golfer set the target themselves (a tap, or the end of a drag)
  arcs?: boolean;                         // the golfer wants distance arcs on the hole
  tray?: ReactNode;                       // what this hole asks or says, above the score bar
  shot?: ReactNode;                       // Track Shot, directly under the distances, while the golfer has it open
  away?: string | null;                   // how far the golfer is from this course when they are not at it ("38 mi"): `me` is null then
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const targetMk = useRef<maplibregl.Marker | null>(null);
  const meMk = useRef<maplibregl.Marker | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  // True once the camera has been framed to the first hole. Until then a localized loading overlay covers
  // the canvas so the default world view is never shown while the style/tiles load. Set once, never reset —
  // subsequent hole switches re-fit instantly (tiles + WebGL context are reused), so no per-hole flicker.
  const [framed, setFramed] = useState(false);
  // Honest unavailable/failure states (§2C/§2E): no usable hole geometry at all, or a style/tile/WebGL
  // failure. Either shows a localized overlay (never world-scale imagery); scoring overlays stay usable.
  const [unavailable, setUnavailable] = useState(false);
  const [mapFail, setMapFail] = useState(false);
  // LOAD9 — satellite imagery health, separate from the map itself. Tiles come from a third-party CDN; a slow or failing
  // tile must never hide the hole: the geometry, distances and scoring stay on screen over a plain background and a
  // small chip says what is missing. "slow" = tiles still arriving well after the hole is framed; "failed" = tile
  // requests are failing and none has arrived.
  // GAP1 — "loading" = tiles in flight, nothing wrong yet (no chip); the verdict is taken from the tiles the CURRENT
  // view needs (tileHealth), not from counters kept since the map was built: a round that loses signal on the 5th
  // hole used to keep saying nothing because hole 1's tiles had arrived.
  const [imagery, setImagery] = useState<"ok" | "loading" | "slow" | "failed">("loading");
  // GAP1 — whether any imagery is actually painted in the current view (the attribution credits only what is on screen).
  const [imgShown, setImgShown] = useState(false);
  // GAP1 — the map itself: "none" = WebGL could not be created on this device/browser (the constructor threw). The hole
  // is then drawn as a plain SVG outline; distances and scoring never depended on WebGL.
  const [noGl, setNoGl] = useState(false);
  const [glTry, setGlTry] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const gearRef = useRef<HTMLButtonElement>(null);
  useFocusReturn(menuOpen, () => gearRef.current);
  // MODAL9 — the map-tools menu is a non-modal popover: Escape and Back close it (never leaving the round).
  const gearMenuRef = useRef<HTMLDivElement>(null);
  useOverlay({ open: menuOpen, onClose: () => setMenuOpen(false), panel: gearMenuRef, lockScroll: false, trapFocus: false });
  // OWNER5-HOLE — the playing view (tee at the bottom, green at the top) for the current hole, and whether the golfer
  // has moved the camera since it was applied. Untouched, the view is re-solved whenever the map changes size;
  // touched, the golfer's camera is left alone until Recenter or the next hole. Score entry and GPS never move it.
  const playRef = useRef<PlayingAnchor | null>(null);
  const userMovedRef = useRef(false);
  const appliedSizeRef = useRef("");   // the map size the playing view was solved for (a transient flicker back to it is not a resize)
  const applyPlaying = (animate: boolean) => {
    const map = mapRef.current, a = playRef.current;
    if (!map || !a) return;
    const el = wrapRef.current?.parentElement as HTMLElement | null;
    const w = map.getContainer().clientWidth, h = map.getContainer().clientHeight;
    // PERF8 — no size yet (map parked off screen, or not laid out): remember that this hole's playing view is still
    // owed; the resize observer applies it the moment the map is back on screen.
    if (w < 20 || h < 20) { userMovedRef.current = false; appliedSizeRef.current = ""; return; }
    const cam = framePlayingView(a, w, h, measurePlayingPad(el), measurePanels(el), { maxZoom: 18.5, minSpanM: a.basis === "tee" ? 60 : 150 });
    userMovedRef.current = false;
    appliedSizeRef.current = `${w}x${h}`;
    if (animate) map.easeTo({ ...cam, pitch: 0, duration: 450 });
    else map.jumpTo({ ...cam, pitch: 0 });
  };
  const [target, setTarget] = useState<LL | null>(null);
  // Two-point capture: each endpoint carries its position, how it was placed, and whether the golfer
  // has actually confirmed it (a placeholder pin the golfer never touched is never saved). Which pin a
  // map tap moves is the "active" endpoint.
  type Endpt = { ll: LL; src: "tap" | "gps"; set: boolean; acc?: number };
  const teeMk = useRef<maplibregl.Marker | null>(null);
  const greenMk = useRef<maplibregl.Marker | null>(null);
  const [capTee, setCapTee] = useState<Endpt | null>(null);
  const [capGreen, setCapGreen] = useState<Endpt | null>(null);
  const [capActive, setCapActive] = useState<"tee" | "green">("tee");
  const capActiveRef = useRef<"tee" | "green">("tee");
  capActiveRef.current = capActive;
  // The single persistent map click handler branches on this (capture places a pin; otherwise moves the aim
  // target). Kept in a ref so the create-once handler always reads the current mode.
  const aimedRef = useRef(onAimed); aimedRef.current = onAimed;
  const captureRef = useRef(capture);
  captureRef.current = capture;

  // A hole can now be partial (endpoint-derived): tee or green may not exist yet. Keep both null-safe, and
  // reject any non-finite/out-of-range coordinate so it can never frame the camera to the world.
  const teeRaw: LL | null = Array.isArray(hole.tee) ? toLL(hole.tee) : null;
  const greenRaw: LL | null = Array.isArray(hole.greenC) ? toLL(hole.greenC) : null;
  const teeLL: LL | null = okLL(teeRaw) ? teeRaw : null;
  const greenCLL: LL | null = okLL(greenRaw) ? greenRaw : null;
  // The golfer's GPS is only a valid camera/origin point when its coordinates are finite and in range.
  const meLL: LL | null = me && okLL([me.lng, me.lat]) ? [me.lng, me.lat] : null;
  // A parent-supplied course center [lat,lon], validated the same way (used only to frame, never to measure).
  const centerLL: LL | null = Array.isArray(center) && center.length >= 2 && okLL([center[1], center[0]]) ? [center[1], center[0]] : null;
  // Distances are measured from a REAL reference only: the golfer's GPS when we have it, otherwise the tee.
  // Never the green itself (that would read as 0 to the green) and never [0,0]. Null = no valid reference,
  // so the readouts honestly show "—" instead of a fabricated distance.
  const originLL: LL | null = meLL || teeLL || null;

  // A CONTENT signature of THIS hole's identity + geometry. The per-hole update keys on this (not just
  // hole.ref) so an in-place geometry correction, OR a different course/layout that happens to reuse a ref,
  // still forces a full re-frame — previous-hole geometry can never linger. Unlike a length/count signature,
  // this folds every coordinate into a hash, so a same-ref edit that keeps the same vertex count (e.g. a
  // nudged fairway/green/centerline/hazard point) is still detected (§4).
  const holeSig = useMemo(() => {
    let h = 2166136261 >>> 0; // FNV-1a style rolling hash over identity + ALL geometry + feature metadata
    const mix = (n: number) => { h ^= (Math.round((Number.isFinite(n) ? n : 0) * 1e5) | 0) >>> 0; h = Math.imul(h, 16777619) >>> 0; };
    const mixStr = (s: string) => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } };
    const sep = (tag: number) => { h ^= (0xA5000000 | tag) >>> 0; h = Math.imul(h, 16777619) >>> 0; }; // structural boundary token
    const eat = (poly?: number[][]) => { (poly || []).forEach((p) => { if (Array.isArray(p)) { mix(p[0]); mix(p[1]); } }); sep(1); };
    mix(hole.ref ?? -1); mix(hole.par ?? -1); sep(0);
    if (Array.isArray(hole.tee)) { mix(hole.tee[0]); mix(hole.tee[1]); } sep(2);
    if (Array.isArray(hole.greenC)) { mix(hole.greenC[0]); mix(hole.greenC[1]); } sep(3);
    eat(hole.line); sep(4); eat(hole.green || undefined); sep(5);
    (hole.fairways || []).forEach(eat); sep(6);
    (hole.tees || []).forEach(eat); sep(7);
    // Hazards carry a kind (water/bunker/…) — fold the type in, with separators, so a kind change or a
    // feature moved between arrays (same coords) still changes the signature.
    (hole.hazards || []).forEach((hz) => { mixStr(String(hz?.kind || "")); eat(hz?.poly); (hz?.holes || []).forEach(eat); });
    sep(8);
    return h >>> 0;
  }, [hole]);

  // Front / center / back of the green, relative to the current origin. Null unless BOTH a green and a
  // valid measuring origin exist — green-only geometry with no golfer position or tee stays unknown.
  const gd = useMemo(() => {
    const none = { front: null as number | null, center: null as number | null, back: null as number | null };
    if (!greenCLL || !originLL) return none;
    const center = yds(originLL, greenCLL);
    // Front and back are MEASURED to the mapped green outline, or they are not shown at all. A hole that only has
    // a green centre (an administrator's tee + green pin, or an endpoint-derived hole whose green is a synthetic
    // patch) gives the centre distance alone: repeating it as "front" and "back" would be two invented numbers.
    let front: number | null = null, back: number | null = null;
    if (hole.green && hole.green.length && !hole.derived) {
      let mn = Infinity, mx = -Infinity;
      for (const v of hole.green) { const vl = toLL(v); if (!okLL(vl)) continue; const d = yds(originLL, vl); if (d < mn) mn = d; if (d > mx) mx = d; }
      if (mn !== Infinity) { front = mn; back = mx; }
    }
    return { front, center, back };
  }, [originLL?.[0], originLL?.[1], hole]);

  const pinLL: LL | null = pin && okLL([pin[1], pin[0]]) ? [pin[1], pin[0]] : null, pinYds = pinLL && originLL ? yds(originLL, pinLL) : null;
  useEffect(() => { // today's flag: it only shows, it is never in the way of a tap or a drag
    const map = mapRef.current; if (!map || !ready || capture || !pinLL) return;
    const el = document.createElement("div"); el.className = "gl-flag"; el.setAttribute("role", "img"); el.innerHTML = '<svg width="18" height="26" viewBox="0 0 18 26" aria-hidden="true"><path d="M4 2v22" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><path d="M5 2.5l11 4.2L5 11z" fill="#e5383b" stroke="#fff" stroke-width="1"/><circle cx="4" cy="24" r="2" fill="#fff"/></svg>';
    const mk = new maplibregl.Marker({ element: el, anchor: "bottom-left", offset: [-4, 2] }).setLngLat(pinLL).addTo(map); el.setAttribute("aria-label", "Pin today"); /* (the map library names every marker "Map marker" as it is added) */ return () => { mk.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinLL?.[0], pinLL?.[1], ready, capture, holeSig]);

  // Build the hole's GeoJSON (fairways, green, tees, hazards + the center line of play) for the "hole"
  // source. Rebuilt per hole and pushed via setData — no map teardown.
  const buildHoleFeatures = (): any => {
    const feats: any[] = [];
    // Drop non-finite/out-of-range vertices and skip degenerate polygons (fewer than 3 valid points), so a
    // single bad coordinate can't throw off rendering or stretch the map. Returns a closed ring or null.
    const safeRing = (poly: number[][] | undefined): LL[] | null => {
      const r = (poly || []).map(toLL).filter(okLL);
      if (r.length < 3) return null;
      if (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1]) r.push(r[0]);
      return r;
    };
    const addPolys = (polys: number[][][] | undefined, kind: string) =>
      (polys || []).forEach((poly) => { const r = safeRing(poly); if (r) feats.push({ type: "Feature", properties: { kind }, geometry: { type: "Polygon", coordinates: [r] } }); });
    addPolys(hole.fairways, "fairway");
    if (hole.green) { const r = safeRing(hole.green); if (r) feats.push({ type: "Feature", properties: { kind: "green" }, geometry: { type: "Polygon", coordinates: [r] } }); }
    addPolys(hole.tees, "tee");
    (hole.hazards || []).forEach((h) => { const r = safeRing(h.poly); if (r) feats.push({ type: "Feature", properties: { kind: h.kind, ...(h.cut ? { wide: 1 } : {}) }, geometry: { type: "Polygon", coordinates: [r, ...(h.holes || []).map(safeRing).filter((x): x is LL[] => !!x)] } }); }); // (the rest: islands, left clear)
    const line = (hole.line || []).map(toLL).filter(okLL);
    if (line.length >= 2) feats.push({ type: "Feature", properties: { kind: "center" }, geometry: { type: "LineString", coordinates: line } });
    return { type: "FeatureCollection", features: feats };
  };

  // Create/position the draggable aim target (normal view). Lazy: holes with no green have no target.
  const ensureTarget = (ll: LL) => {
    const map = mapRef.current;
    if (!map) return;
    if (!targetMk.current) {
      const t = new maplibregl.Marker({ draggable: true, color: "#ffd60a" }).setLngLat(ll).addTo(map);
      t.getElement().setAttribute("role", "img"); t.getElement().setAttribute("aria-label", "Target");
      targetMk.current = t;
      const sync = () => { const l = t.getLngLat(); setTarget([l.lng, l.lat]); };
      t.on("drag", sync); t.on("dragend", () => { sync(); const l = t.getLngLat(); aimedRef.current?.([l.lng, l.lat]); });
    } else {
      targetMk.current.setLngLat(ll);
    }
  };

  // Create the MapLibre instance ONCE and reuse it across holes. Previously the map was rebuilt on every
  // hole change (new WebGL context, fresh style load, re-fetched satellite tiles), which made switching
  // holes slow. Now the base style, sources, layers and click handler are set up once; hole changes only
  // swap the GeoJSON and re-frame the camera (per-hole effects below).
  useEffect(() => {
    if (!wrapRef.current) return;
    // ROOT-CAUSE FIX (satellite "whole world" flash): initialize the camera with VALID hole coordinates at
    // creation, so the map never renders the default world view (center [0,0], zoom 0) while the style/tiles
    // load. Prefer the HOLE geometry (green, then tee) over GPS — a fix can be anywhere, even far from the
    // selected course, whereas the hole is where we want the camera. GPS/course center are last-resort only.
    const initCenter: LL | null = greenCLL || teeLL || meLL || centerLL;
    // LOAD9 — build the map AT the hole's playing view when it can be solved now (the box is laid out). The map used
    // to start at zoom 15.5 on the green and then jump to the playing view, so a cold open downloaded a whole wave of
    // satellite tiles for a camera nobody saw before the tiles it actually shows (20 tiles instead of ~10 on a phone).
    let initCam: { center: LL; zoom: number; bearing?: number } | null = initCenter ? { center: initCenter, zoom: 15.5 } : null;
    try {
      const a0 = !capture ? playingAnchor(hole) : null, cw = wrapRef.current.clientWidth, ch = wrapRef.current.clientHeight;
      if (a0 && cw >= 20 && ch >= 20) { const c = framePlayingView(a0, cw, ch, measurePlayingPad(wrapRef.current.parentElement as HTMLElement | null), measurePanels(wrapRef.current.parentElement as HTMLElement | null), { maxZoom: 18.5, minSpanM: a0.basis === "tee" ? 60 : 150 }) as any; if (c && c.center && Number.isFinite(c.zoom)) initCam = { center: c.center, zoom: c.zoom, bearing: c.bearing }; }
    } catch { /* fall back to the green-centred start */ }
    // LOAD9 — a plain background under the imagery (an existing design token, so the appearance re-skins it): with tiles
    // still arriving, or unavailable, the hole geometry is drawn on it instead of on black.
    let bg = "";
    try { bg = getComputedStyle(wrapRef.current).getPropertyValue("--gsl-map-bg").trim(); } catch { /* */ }
    let map: maplibregl.Map;
    try { map = new maplibregl.Map({
      container: wrapRef.current,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      ...(initCam ? { center: initCam.center, zoom: initCam.zoom, ...(initCam.bearing != null ? { bearing: initCam.bearing } : {}) } : {}),
      style: {
        version: 8,
        sources: Object.fromEntries(IMAGERY.map((x) => [x.id, x.src])),
        layers: [...(bg ? [{ id: "gsl-bg", type: "background" as const, paint: { "background-color": bg } }] : []), ...IMAGERY.map((x) => x.layer)],
      },
    }); } catch (e) {
      // GAP1 — no WebGL (old device, GPU process gone, context limit reached): never an uncaught error, never a blank box.
      try { console.warn("hole map: WebGL unavailable", e); } catch { /* */ }
      try { wrapRef.current.innerHTML = ""; wrapRef.current.className = "glmap-canvas"; } catch { /* */ }
      setNoGl(true); setImagery("failed"); setImgShown(false);
      return;
    }
    setNoGl(false);
    mapRef.current = map;
    (wrapRef.current as any).__gsMap = map;   // OWNER5-HOLE — read-only handle for the running-app camera gate
    // Attribution is rendered as a dedicated React strip (.glmap-attrib) in a reserved band at the bottom of
    // the map that no overlay may cover — the compact MapLibre control sat under the scoring dock / club chip.
    // No zoom buttons — pinch to zoom keeps the hole view clean and large.

    // §2E — localized failure handling. A watchdog surfaces a retry if the style never finishes loading
    // (dead network / tile stall); WebGL context loss shows the same honest overlay and clears when the
    // context is restored. Scoring stays usable throughout (the dock/chips are React overlays, not WebGL).
    // LOAD9 — the watchdog asks whether the STYLE was parsed (styleUp), not isStyleLoaded(): MapLibre's isStyleLoaded()
    // also waits for every satellite tile, so one stalled tile used to cover a working hole view with "Couldn't load
    // the satellite map" after 12 s. Tile trouble is now the imagery chip; this cover is only for a map that can't draw.
    let styleUp = false;
    let loadTimer: any = setTimeout(() => { if (!styleUp) setMapFail(true); }, 12000);
    const canvas = map.getCanvas();
    const onLost = (e: Event) => { e.preventDefault(); setMapFail(true); };
    const onRestored = () => { setMapFail(false); if (!userMovedRef.current) applyPlaying(false); };
    canvas.addEventListener("webglcontextlost", onLost as EventListener);
    canvas.addEventListener("webglcontextrestored", onRestored as EventListener);

    // OWNER5-HOLE — a camera move that carries an input event is the golfer's own (drag, pinch, two-finger rotate,
    // wheel); programmatic moves (playing view, Recenter) carry none.
    map.on("movestart", (e: any) => { if (e && e.originalEvent) userMovedRef.current = true; });
    map.on("rotatestart", (e: any) => { if (e && e.originalEvent) userMovedRef.current = true; });
    // LOAD9 — the hole is set up as soon as the STYLE is ready ("style.load"), not on "load": "load" waits for every
    // satellite tile in view, so the geometry, the framing and the end of the "Loading hole" cover all waited for the
    // imagery CDN (4-5 s on a slow phone network). Tiles now stream in under an already usable hole.
    // GAP1 — judged on the tiles the current view holds (loaded / errored / still loading), re-read on every tile event.
    // Unavailable = nothing arrived and at least two requests failed, or the view has settled with more tiles missing
    // than painted. Slow = still waiting 8 s after the view started asking. The counters since the last settle are the
    // fallback when the tile cache cannot be read.
    let winErr = 0, winOk = 0, slowTimer: any = 0, slowAt = 0;
    const health = () => tileHealth(map) || { ok: winOk, failed: winErr, pending: 0, known: false };
    const judge = (settled: boolean) => {
      const h = health();
      setImgShown(h.ok > 0 || (tileHealth(map, "esri-far")?.ok || 0) > 0);
      if (h.failed > 0 && h.ok === 0 && (h.failed >= 2 || settled)) { setImagery("failed"); return; }
      if (h.pending > 0 && !settled) {
        if (!slowAt) { slowAt = Date.now(); clearTimeout(slowTimer); slowTimer = setTimeout(() => judge(false), 8000); }
        const waited = Date.now() - slowAt >= 7900;
        setImagery((v) => (waited ? "slow" : v === "slow" || v === "failed" ? v : h.ok > 0 ? "ok" : "loading"));
        return;
      }
      slowAt = 0; clearTimeout(slowTimer);
      if (h.failed > h.ok) { setImagery("failed"); return; }
      if (h.ok > 0) setImagery("ok");   // nothing held at all (map parked off screen, style just parsed): keep the last verdict
    };
    map.on("error", (e: any) => { if (e && (e.sourceId === "esri" || e.tile)) { winErr++; judge(false); } });
    map.on("data", (e: any) => { if (e && e.sourceId === "esri" && e.tile) { if (e.tile.state === "loaded") winOk++; judge(false); } else if (e && e.sourceId === "esri-far" && e.tile && e.tile.state === "loaded") judge(false); }); // (what is on screen is credited, the overview too)
    map.on("dataloading", (e: any) => { if (e && e.sourceId === "esri" && e.tile) judge(false); });
    map.on("idle", () => { judge(true); winErr = 0; winOk = 0; });
    const onStyle = () => {
      if (styleUp) return; styleUp = true;
      clearTimeout(loadTimer); setMapFail(false);
      judge(false);
      // Empty sources + static layers, added once. Hole geometry arrives via setData in the per-hole effect.
      map.addSource("hole", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      const fill = (id: string, kind: string, color: string, opacity: any) => {
        map.addLayer({ id, type: "fill", source: "hole", filter: ["==", ["get", "kind"], kind], paint: { "fill-color": color, "fill-opacity": opacity } });
        map.addLayer({ id: id + "-o", type: "line", source: "hole", filter: ["==", ["get", "kind"], kind], paint: { "line-color": color, "line-width": 1.3, "line-opacity": 0.9 } });
      };
      fill("fw", "fairway", "#8ed081", 0.20);
      fill("water", "water", "#2f80ed", ["case", ["==", ["get", "wide"], 1], 0.28, 0.45]); // a lake can fill the screen: lighter, so the picture stays a picture
      fill("bunker", "bunker", "#efe2b0", 0.55);
      fill("tee", "tee", "#4da3ff", 0.55);
      fill("green", "green", "#2ecc71", 0.42);
      map.addLayer({ id: "center", type: "line", source: "hole", filter: ["==", ["get", "kind"], "center"], paint: { "line-color": "#ffffff", "line-width": 2, "line-dasharray": [2, 2], "line-opacity": 0.5 } });

      // Aim line (golfer/tee → movable target) and capture reference line — both start empty.
      map.addSource("aim", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "aim", type: "line", source: "aim", paint: { "line-color": "#ffd60a", "line-width": 2.5 } });
      map.addSource("caplink", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "caplink", type: "line", source: "caplink", paint: { "line-color": "#ffffff", "line-width": 2, "line-dasharray": [2, 2], "line-opacity": 0.85 } });

      // ONE persistent click handler: in capture mode it moves/confirms the active pin; otherwise it moves
      // the aim target. It reads the current mode from refs, so it stays correct across hole changes.
      map.on("click", (e) => {
        const ll: LL = [e.lngLat.lng, e.lngLat.lat];
        if (captureRef.current) {
          if (capActiveRef.current === "tee") { teeMk.current?.setLngLat(e.lngLat); teeMk.current?.getElement().classList.add("set"); setCapTee({ ll, src: "tap", set: true }); }
          else { greenMk.current?.setLngLat(e.lngLat); greenMk.current?.getElement().classList.add("set"); setCapGreen({ ll, src: "tap", set: true }); }
        } else {
          ensureTarget(ll); setTarget(ll); aimedRef.current?.(ll);
        }
      });

      map.resize();
      setReady(true);
      try { performance.mark("gs:map-ready"); } catch { /* */ }
    };
    map.once("style.load", onStyle);
    if ((map as any).style?._loaded) onStyle();

    return () => {
      clearTimeout(loadTimer); clearTimeout(slowTimer);
      canvas.removeEventListener("webglcontextlost", onLost as EventListener);
      canvas.removeEventListener("webglcontextrestored", onRestored as EventListener);
      map.remove(); mapRef.current = null; meMk.current = null; targetMk.current = null; teeMk.current = null; greenMk.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glTry]);

  // §2E — retry after a failure: clear the overlay and re-frame. If the failure was transient (tile stall,
  // context restored) the map repaints; the style/tiles re-request on demand. No world-scale flash.
  const retryMap = () => {
    setMapFail(false);
    const map = mapRef.current;
    if (!map) { setGlTry((n) => n + 1); return; }   // GAP1 — no map was ever built: try to build it again
    setImagery("loading");
    // LOAD9 — re-request the imagery (failed tiles are otherwise only retried when the camera moves).
    // GAP1 — a failed tile is NOT re-requested by setTiles() (MapLibre reloads every tile except errored ones), so the
    // old Retry only hid the chip. The source is replaced, which drops its tile cache and asks again for the view.
    try {
      for (const x of IMAGERY) {
        if (map.getLayer(x.id)) map.removeLayer(x.id);
        if (map.getSource(x.id)) map.removeSource(x.id);
        map.addSource(x.id, x.src);
        map.addLayer(x.layer, map.getLayer("fw") ? "fw" : undefined);
      }
    } catch { /* */ }
    try { map.triggerRepaint(); } catch { /* ignore */ }
    applyPlaying(false);
  };

  // PER-HOLE UPDATE (normal view). Cheap: swap the GeoJSON, re-frame + orient the camera, reposition the
  // aim target. No map teardown, so satellite tiles and the WebGL context are reused between holes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || capture) return;
    (map.getSource("hole") as maplibregl.GeoJSONSource | undefined)?.setData(buildHoleFeatures());

    // OWNER5-HOLE — every hole opens in the playing view (see hole/playingCamera.ts for why fitBounds was replaced).
    const anchor = playingAnchor(hole);
    playRef.current = anchor;
    if (greenCLL && anchor) {
      setUnavailable(false);
      applyPlaying(false);
      ensureTarget(greenCLL);
      setTarget(greenCLL);
      setFramed(true);
    } else if (teeLL && anchor) {
      // Tee-only / partial hole: clear any stale target + aim line and frame on the tee with an EXPLICIT bearing (it
      // used to inherit the previous hole's rotation). Recenter uses this hole's anchor, never the previous hole's.
      targetMk.current?.remove(); targetMk.current = null; setTarget(null);
      (map.getSource("aim") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: [] });
      userMovedRef.current = false;
      map.jumpTo({ center: teeLL, zoom: 15.5, bearing: anchor.bearing, pitch: 0 });
      setUnavailable(false);
      setFramed(true);
    } else {
      // No usable geometry at all: don't leave the previous hole's camera/target behind, and don't expose
      // world-scale imagery — show the honest unavailable overlay instead (§2C). Scoring still works.
      targetMk.current?.remove(); targetMk.current = null; setTarget(null);
      (map.getSource("aim") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: [] });
      playRef.current = null;
      setUnavailable(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holeSig, ready, capture]);

  // OWNER5-HOLE — the map box changes size after the first frame (100dvh layout settling, the Cup header filling in,
  // rotating the phone, larger text): re-solve the playing view while the golfer hasn't moved the camera.
  useEffect(() => {
    const map = mapRef.current, el = wrapRef.current;
    if (!map || !ready || capture || !el || typeof ResizeObserver === "undefined") return;
    // Settled sizes only: a transient flicker (a status pill appearing and going, GPS "Locating…") that returns to
    // the size the view was solved for never re-frames, so GPS and score entry can't nudge the camera.
    let last = `${el.clientWidth}x${el.clientHeight}`, raf = 0, settle: any = 0;
    const ro = new ResizeObserver(() => {
      const now = `${el.clientWidth}x${el.clientHeight}`;
      if (now === last) return;
      last = now;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { try { map.resize(); } catch { /* removed */ } });
      clearTimeout(settle);
      settle = setTimeout(() => {
        const c = map.getContainer();
        if (`${c.clientWidth}x${c.clientHeight}` === appliedSizeRef.current) return;
        if (!userMovedRef.current && playRef.current && playRef.current.basis !== "tee-only") applyPlaying(false);
      }, 220);
    });
    ro.observe(el);
    return () => { cancelAnimationFrame(raf); clearTimeout(settle); ro.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, capture]);

  // OWNER5-HOLE — the B/C/F panel and the totals card sit just below the hole header. The header grows with larger
  // text (and its meta can wrap), so their offset follows its real height instead of a fixed 70px that let them
  // slide under it. Exposed as --gm-top-b on the map root; CSS keeps 70px as the floor.
  const rootRef = useRef<HTMLDivElement>(null);
  // Likewise the totals card may not run under the B/C/F panel (--gm-panel-r caps its width) and, in landscape, the
  // dock keeps clear of the card's real width (--gm-tot-w) instead of an assumed 170px.
  const hasTot = !!(players && players.length > 0 && !capture);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const q = (s: string) => root.querySelector(s) as HTMLElement | null, vars = (root.closest(".holemap-wrap") as HTMLElement | null || root).style; // the sheets beside the map read them too
    const set = () => {
      if (!root.offsetHeight) return;   // parked under the Scorecard: what was measured still stands
      const top = q(".glmap-top"), panel = q(".glmap-left"), tot = q(".glmap-tot"), bar = q(".glmap-dock"), tray = q(".glmap-tray");
      const dock = tray && tray.offsetHeight > 0 ? tray : bar || q(".glmap-attrib");   // the highest thing standing at the bottom
      vars.setProperty("--gm-bar-h", `${bar ? Math.round(bar.offsetHeight) : -6}px`);
      // The two edges first: the panel and the imagery chip are placed from them, and are measured just below.
      if (top) vars.setProperty("--gm-top-b", `${Math.round(top.offsetTop + top.offsetHeight + 8)}px`);
      if (dock) vars.setProperty("--gm-dock-t", `${Math.round(dock.offsetTop)}px`);   // LOAD9 — the imagery chip sits just above the dock
      // A short map (small phone, larger text, landscape) makes the panel shorter rather than letting it run into what is
      // below it: first the captions step aside and the caddie keeps its plays-like and club ("tight"); only when that
      // still does not fit does the caddie go too ("tightest"), and with Track Shot open under it on the smallest phones the
      // distance to the center stands alone ("least"). Each size is measured before anything is painted.
      if (panel && dock) {
        const below = [dock, bar, q(".gsl-imgchip"), root.closest(".frame")?.querySelector(".oc-nav") as HTMLElement | null].filter((e): e is HTMLElement => !!e && e.offsetHeight > 0 && e.getBoundingClientRect().left < panel.getBoundingClientRect().right).map((e) => e.getBoundingClientRect().top - root.getBoundingClientRect().top);
        const limit = Math.min(root.clientHeight - 28, ...below), fits = () => panel.offsetTop + panel.offsetHeight + 8 <= limit;
        root.classList.remove("gm-tight", "gm-tightest", "gm-least");
        if (!fits()) { root.classList.add("gm-tight"); if (!fits()) root.classList.add("gm-tightest"); if (!fits() && q(".glmap-shot")) root.classList.add("gm-least"); }
      }
      if (panel && panel.offsetWidth) vars.setProperty("--gm-panel-r", `${Math.round(panel.offsetLeft + panel.offsetWidth)}px`);
      if (tot) vars.setProperty("--gm-tot-w", `${Math.round(tot.offsetWidth)}px`);
    };
    set();
    const ro = new ResizeObserver(set);
    [root, q(".glmap-top"), q(".glmap-left"), q(".glmap-tot"), q(".glmap-dock"), q(".glmap-tray"), root.closest(".frame")?.querySelector(".oc-nav") as HTMLElement | null, root.closest(".frame")?.querySelector(".oc-head") as HTMLElement | null].forEach((e) => { if (e) ro.observe(e); });
    return () => ro.disconnect();
  }, [!!nav, hasTot, capture, imagery]);

  // CAPTURE setup ("Map this hole"). The capture mount remounts per hole (its React key includes the hole),
  // so this runs once per mount once the map is ready: show the hole geometry, frame it, and drop the two
  // draggable Tee/Green pins. The map click handler (above) confirms whichever pin is active.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !capture) return;
    (map.getSource("hole") as maplibregl.GeoJSONSource | undefined)?.setData(buildHoleFeatures());

    // Seed the tee from a trusted stored endpoint when we have one; otherwise both pins start as UNCONFIRMED
    // placeholders that are never saved until moved or GPS-confirmed. Course/GPS only frame the camera.
    const cLL: LL = centerLL || greenCLL || teeLL || meLL || [0, 0];
    map.jumpTo({ center: cLL, zoom: 16.2 });
    setFramed(true);

    const tSet = !!teeLL;
    const greenStart: LL = [cLL[0] + 0.0004, cLL[1]];
    const teeStart: LL = teeLL || [cLL[0] - 0.0012, cLL[1]];
    setCapGreen({ ll: greenStart, src: "tap", set: false });
    setCapTee({ ll: teeStart, src: "tap", set: tSet });
    setCapActive("green");
    capActiveRef.current = "green";

    const mkEl = (kind: "tee" | "green") => { const el = document.createElement("div"); el.className = `cap-pin ${kind}`; el.setAttribute("role", "img"); el.setAttribute("aria-label", kind === "tee" ? "Tee pin" : "Green pin"); el.innerHTML = `<span class="cap-lbl">${kind === "tee" ? "Tee" : "Green"}</span><span class="cap-dot"></span>`; return el; };
    const gEl = mkEl("green"), tEl = mkEl("tee");
    if (tSet) tEl.classList.add("set");
    const gm = new maplibregl.Marker({ element: gEl, draggable: true, anchor: "bottom" }).setLngLat(greenStart).addTo(map);
    const tm = new maplibregl.Marker({ element: tEl, draggable: true, anchor: "bottom" }).setLngLat(teeStart).addTo(map);
    greenMk.current = gm; teeMk.current = tm;

    const syncG = () => { const l = gm.getLngLat(); gEl.classList.add("set"); setCapGreen({ ll: [l.lng, l.lat], src: "tap", set: true }); setCapActive("green"); };
    const syncT = () => { const l = tm.getLngLat(); tEl.classList.add("set"); setCapTee({ ll: [l.lng, l.lat], src: "tap", set: true }); setCapActive("tee"); };
    gm.on("drag", syncG); gm.on("dragend", syncG); gEl.addEventListener("pointerdown", () => setCapActive("green"));
    tm.on("drag", syncT); tm.on("dragend", syncT); tEl.addEventListener("pointerdown", () => setCapActive("tee"));

    return () => { gm.remove(); tm.remove(); greenMk.current = null; teeMk.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, capture, holeSig]);

  // Keep the aim line and the golfer dot in sync as GPS / target move. §2B: the golfer dot tracks the
  // VALIDATED position (meLL) and is removed when there's no valid current fix, so a stale dot can't linger
  // on a persistent map after GPS is turned off or lost. The aim line needs a real origin to be meaningful.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const src = map.getSource("aim") as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(originLL && target
      ? { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [originLL, target] } }] }
      : { type: "FeatureCollection", features: [] });
    if (meLL) {
      if (!meMk.current) {
        const el = document.createElement("div");
        el.className = "gl-me"; el.setAttribute("role", "img"); el.setAttribute("aria-label", "You");
        meMk.current = new maplibregl.Marker({ element: el }).setLngLat(meLL).addTo(map); el.setAttribute("aria-label", "You");
      } else meMk.current.setLngLat(meLL);
    } else if (meMk.current) {
      meMk.current.remove(); meMk.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [originLL?.[0], originLL?.[1], target, ready, meLL?.[0], meLL?.[1]]);

  // Capture: draw a faint dashed reference line only once BOTH endpoints are confirmed, and mark the
  // active pin so a map tap is unambiguous. Never a verified line of play — just a visual reference.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !capture) return;
    const src = map.getSource("caplink") as maplibregl.GeoJSONSource | undefined;
    if (src) {
      const both = capTee?.set && capGreen?.set;
      src.setData({ type: "FeatureCollection", features: both ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [capTee!.ll, capGreen!.ll] } }] : [] });
    }
    const te = teeMk.current?.getElement(), ge = greenMk.current?.getElement();
    if (te) te.classList.toggle("active", capActive === "tee");
    if (ge) ge.classList.toggle("active", capActive === "green");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capTee, capGreen, capActive, ready, capture]);

  // GPS-confirm an endpoint: drop its pin at a fresh fix. The map tap/placement stays the primary path;
  // the backend still enforces the 15 m accuracy gate on save, so a rough fix is caught there too.
  const gpsSet = (which: "tee" | "green") => {
    if (!me) return;
    const ll: LL = [me.lng, me.lat];
    const mk = which === "tee" ? teeMk.current : greenMk.current;
    mk?.setLngLat(ll); mk?.getElement().classList.add("set");
    const e: Endpt = { ll, src: "gps", set: true, acc: me.acc };
    if (which === "tee") setCapTee(e); else setCapGreen(e);
    setCapActive(which);
  };
  // §4 — recenter/fit the hole (used by the gear menu). Re-applies the stored fit so the golfer can snap
  // back after panning/zooming. Does not fight manual interaction — it only runs when tapped.
  const recenter = () => {
    const map = mapRef.current;
    if (map && playRef.current) {
      if (playRef.current.basis === "tee-only") { userMovedRef.current = false; map.easeTo({ center: playRef.current.focus, zoom: 15.5, bearing: playRef.current.bearing, pitch: 0, duration: 450 }); }
      else applyPlaying(true);
    }
    setMenuOpen(false);
  };
  const saveHole = () => {
    const ends: any = {};
    if (capTee?.set) ends.tee = { lat: capTee.ll[1], lng: capTee.ll[0], src: capTee.src, acc: capTee.acc };
    if (capGreen?.set) ends.green = { lat: capGreen.ll[1], lng: capGreen.ll[0], src: capGreen.src, acc: capGreen.acc };
    if (ends.tee || ends.green) onSaveHole?.(ends);
  };

  const td = useTargetDistance(originLL, target, greenCLL, !!capture);
  const toTarget = td.toTarget;
  const targetToGreen = td.targetToGreen;
  // Honest distance display: "—" when there is no valid reference, never a fabricated number. The caption
  // says what the distance is measured from (your GPS, the tee), or that there's no reference yet.
  // On-course distances are stored/computed in yards; DISPLAY honors the golfer's chosen unit (My Bag / Account
  // Golf preferences). dShow converts the B/C/F GPS distances; U is the matching unit label.
  const U = dispUnit();
  const dShow = (n: number | null) => (n == null ? "—" : dispDist(n));
  // Say what the numbers are measured FROM: the golfer's GPS, or the mapped tee point (the start of the mapped
  // hole line — usually the back tee, which can differ from the scorecard's selected tee set).
  const distCap = meLL ? "From you" : teeLL ? (teeCaption || (distApprox ? "≈ mapped tee" : "From mapped tee")) : "No reference yet";

  // Only surface the target readout once the golfer has actually dragged it off the green.
  const showTarget = td.show;

  // B5 — personalized club suggestion. Default to the green-center distance; when the golfer drags the aim
  // target, recommend for THAT distance instead (memo §2). Suggestion belongs to the viewer (their own bag).
  const [recOpen, setRecOpen] = useState(false);
  const [onMap, setOnMap] = useState<OnMap>(NOT_SHOWN); useEffect(() => { setOnMap(NOT_SHOWN); }, [nav?.num]); // what was asked for on one hole is not carried to the next
  // The distance panel is a line or two longer while hazards or a shot range are drawn, and Track Shot stands under it while it is open. If either then
  // stands on the hole, the hole moves clear of it, unless the golfer has moved the map. Measured a frame later, once the panel has its final size.
  useEffect(() => { if (!onMap.hazards && !onMap.spread && !shot) return; const f = requestAnimationFrame(() => {
    const map = mapRef.current, a = playRef.current, el = wrapRef.current?.parentElement as HTMLElement | null; if (!map || !a || a.basis === "tee-only" || userMovedRef.current) return;
    const c = map.getCenter(), t = map.getContainer(); if (!inTheClear(a, t.clientWidth, t.clientHeight, { center: [c.lng, c.lat], zoom: map.getZoom() }, measurePanels(el))) applyPlaying(true); });
    return () => cancelAnimationFrame(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onMap, !!shot]);
  const recDist = recommendationDistance(td, gd.center);
  const flip = (p: LL | null | undefined): [number, number] | null => (p ? [p[1], p[0]] : null);
  const advice = useCaddie(capture ? null : caddie, { hole: hole as any, num: nav?.num ?? 0, from: flip(originLL), me: me && meLL ? { ll: [me.lat, me.lng], acc: me.acc } : null,
    target: flip(td.show ? target : greenCLL), green: flip(greenCLL), toGreen: !td.show, yds: recDist, front: gd.front, back: gd.back, fresh: !meLL || distReliable !== false });

  const par = nav?.par ?? hole.par ?? null;
  const myP = players?.find((p) => p.isMe) || null;
  // The on-map stepper edits the "active" player — the viewer by default; when score-target selection
  // is enabled, whichever rail chip is tapped. In the Cup facelift the viewer's own chip opens by
  // default on a new hole; the plain selectable mode resets to no explicit selection (falls to viewer).
  const selKey = `${(players || []).map((p) => p.id).sort().join(",")}#${nav?.num ?? ""}`;
  const [selId, setSelIdRaw] = useState<string | null>(() => selMemo.get(selKey) ?? null);
  useEffect(() => { setSelIdRaw(selMemo.get(selKey) ?? null); setSwitchAsk(null); }, [selKey]);
  const setSelId = (id: string) => { selMemo.set(selKey, id); setSelIdRaw(id); };
  // WS-A2 — while a score/stat write is in flight the selected golfer can't change by accident: the first tap on
  // another row only asks ("tap again to switch"); a second tap on the same row switches. Never a dead lock —
  // a write that never acknowledges (dropped connection) still lets the scorer move on deliberately.
  const [switchAsk, setSwitchAsk] = useState<string | null>(null);
  useEffect(() => { if (!scorePending) setSwitchAsk(null); }, [scorePending]);
  useEffect(() => { if (!switchAsk) return; const t = setTimeout(() => setSwitchAsk(null), 4000); return () => clearTimeout(t); }, [switchAsk]);
  const selectable = !!selectableScoreTarget;
  const canScoreAny = !!(onAdjust || onScorePar); // a watcher/commissioner-not-in-match gets read-only chips
  // Group scoring defaults to the viewer's own ball; a commissioner not in the match defaults to the first ball.
  const activeP = selectable ? (players?.find((p) => p.id === selId) || myP || (canScoreAny ? players?.[0] || null : null)) : myP;
  const activePops = activeP && pops ? (pops[activeP.id] || 0) : (track?.on ? track.strokes : 0);
  // OWNER-3 — the dock's putts/fairway belong to the ACTIVE ball when the format supplies per-entity stats.
  const dockTrack: any = trackFor ? (activeP ? trackFor(activeP.id) : undefined) : track;
  const fwNow: string | null = dockTrack ? (dockTrack.fairway !== undefined ? dockTrack.fairway : dockTrack.fir === true ? "hit" : dockTrack.fir === false ? "miss" : null) : null;
  const setFwDock = (v: "left" | "hit" | "right") => { if (!dockTrack) return; const next = fwNow === v ? null : v; if (dockTrack.onFairway) dockTrack.onFairway(next); else dockTrack.onFir(next == null ? null : next === "hit"); };
  // Viewer's handicap strokes on this hole (hole header): own ball / team ball pops, else the stat track's.
  const myPops = myP && pops && pops[myP.id] != null ? pops[myP.id] : (track?.strokes || 0);
  // The map instance persists across holes now, so transient on-map UI must be reset on hole change
  // (previously the remount did this for free): close the gear menu and the club popover.
  useEffect(() => { setMenuOpen(false); setRecOpen(false); }, [nav?.num]);
  // SV2 — the putts/strokes rule on the dock (OWNER-4: the dock never opens the editor). A change the rule would
  // refuse is not sent: the putts + stops at the strokes, a score below the recorded putts is not recorded, and
  // the reason shows inline in the dock caption. The full fix lives in the editor, from a Scorecard cell.
  const [dockNote, setDockNote] = useState<string | null>(null);
  useEffect(() => { setDockNote(null); }, [nav?.num, activeP?.id]);
  useEffect(() => { if (!dockNote) return; const t = setTimeout(() => setDockNote(null), 6000); return () => clearTimeout(t); }, [dockNote]);
  const dockPutts: number | null = activeP ? (activeP.putts !== undefined ? activeP.putts ?? null : dockTrack?.putts ?? null) : null;
  const canFixPutts = !!dockTrack?.on && !dockTrack?.puttsLocked;
  const strokesOk = (target: number | null) => { const m = strokesBlock(target, dockPutts, canFixPutts); setDockNote(m); return !m; };
  const pCap = puttsCap(activeP?.val);
  const puttsCapped = dockTrack?.putts != null && activeP?.val != null && (dockTrack.putts as number) >= pCap;
  const aRel = activeP && activeP.val != null && par != null ? activeP.val - par : null;
  const aRelCls = aRel == null ? "" : aRel < 0 ? "under" : aRel > 0 ? "over" : "even";
  const aRelTxt = aRel == null ? "" : aRel === 0 ? "E" : aRel > 0 ? `+${aRel}` : `${aRel}`;

  return (
    <div className="glmap" ref={rootRef} data-img={noGl || mapFail ? "unavailable" : imagery === "failed" ? "unavailable" : imagery} data-gl={noGl ? "none" : mapFail ? "lost" : "ok"}>
      <div ref={wrapRef} className="glmap-canvas" />

      {/* Localized loading/failure/unavailable states — each covers the canvas so the default world view is
          never shown. Scoring overlays below stay interactive throughout (they're React, not WebGL). */}
      {(() => {
        const base: any = { position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, background: "#101624", color: "#eaf0fb", fontWeight: 600, textAlign: "center", padding: 20, zIndex: 5 };
        // GAP1 — the map cannot draw (no WebGL, context lost, style never loaded): the hole is still drawn, as a plain
        // outline on the map's own background, with the reason and Retry in the chip. Never a blank or text-only box.
        if (noGl || mapFail) {
          const fc = buildHoleFeatures();
          return (
            <div className="glmap-fail" role="status">
              {fc.features.length ? <PlainHole fc={fc} /> : <span className="glmap-fail-none">This hole isn’t mapped yet. You can still score below or on the Scorecard.</span>}
              <div className="gsl-imgchip bad">
                <span>{noGl ? "Satellite map unavailable on this device" : "Satellite map unavailable"}</span>
                <button type="button" onClick={retryMap} aria-label="Retry satellite map">Retry</button>
              </div>
            </div>
          );
        }
        if (unavailable && !capture) return (
          <div className="glmap-unavail" role="status" style={base}>
            <span>This hole isn’t mapped yet.</span>
            <span style={{ fontWeight: 400, fontSize: 13, opacity: 0.85 }}>You can still score below or on the Scorecard.</span>
          </div>
        );
        // LOAD9 — the shared branded loader while the hole is being framed (essential content). It now clears as soon
        // as the style and geometry are ready, never waiting for satellite tiles.
        if (!framed) return (
          <div className="glmap-framing gsl-mapcover">
            <GsLoading inline label="Loading hole" />
          </div>
        );
        return null;
      })()}
      {framed && !mapFail && !noGl && !capture && (imagery === "slow" || imagery === "failed") && (
        <div className={`gsl-imgchip${imagery === "failed" ? " bad" : ""}`} role="status">
          <span>{imagery === "failed" ? (navigator.onLine ? "Satellite view unavailable" : "Offline · course outline only") : "Satellite view loading…"}</span>
          {imagery === "failed" && navigator.onLine && <button type="button" onClick={retryMap} aria-label="Retry satellite view">Retry</button>}
        </div>
      )}

      {/* §4 — gear menu (top-right): GPS, club tips, shots, share, recenter — so nothing scrolls below the map. */}
      {!capture && (
        <div className="glmap-gear">
          <button ref={gearRef} className="glmap-gearbtn" onClick={() => setMenuOpen((o) => !o)} aria-label="Settings" aria-expanded={menuOpen}><Settings size={18} strokeWidth={2.2} /></button>
          {menuOpen && (
            <>
              <div className="glmap-gearback" onClick={() => setMenuOpen(false)} />
              <div className="glmap-menu" role="menu" ref={gearMenuRef} onClick={() => setMenuOpen(false)}>
                <button className="glmenu-item" onClick={recenter}><Crosshair size={16} /> Recenter hole</button>
                {menu}
              </div>
            </>
          )}
        </div>
      )}

      {/* Hole selector + par/yards/SI across the top. */}
      {nav && (
        <div className="glmap-top" role="group" aria-label={`Hole ${nav.num}, par ${nav.par}`}>
          <button className="gm-navbtn" disabled={!nav.canPrev} onClick={nav.onPrev} aria-label="previous hole"><ChevronLeft size={24} strokeWidth={2.6} /></button>
          <HoleStandingLine {...(nav.standing || { list: [] })}>
          <div className="gm-navmid">
            <div className="gm-hn"><span>Hole </span><b>{nav.num}</b></div>
            <div className="gm-hmeta">
              <span className="gm-hm1"><em>Par</em> {nav.par}{nav.yards ? <> · {dispDist(nav.yards)} {U}</> : null}</span>
              <span className="gm-hm2"><em>SI</em> {nav.si}{myPops !== 0 && <i className="gm-hpop" role="img" aria-label={strokesText("You", myPops)}>{myPops > 0 ? <>{"•".repeat(Math.min(3, myPops))} +{myPops}</> : <>−{-myPops}</>}</i>}</span>
            </div>
          </div>
          </HoleStandingLine>
          <button className="gm-navbtn" disabled={!nav.canNext} onClick={nav.onNext} aria-label="next hole"><ChevronRight size={24} strokeWidth={2.6} /></button>
        </div>
      )}

      {/* §2 layout (per owner-approved mockup) — narrow upper-left: B/C/F distances, then a Suggested club
          block. Total sits upper-right; score/fairway/putts live in the full-width bottom dock. */}
      <div className="glmap-left" style={capture ? { display: "none" } : undefined}>
      <div className="glmap-panel" ref={panelRef}>
        <div className="gp-dist">
          {pinYds != null && <div className="dist-row hi" data-testid="dist-pin"><span>Pin</span><b>{dShow(pinYds)}</b></div>}
          {gd.back != null && <div className="dist-row" data-testid="dist-back"><span>B</span><b>{dShow(gd.back)}</b></div>}
          <div className={`dist-row${pinYds == null ? " hi" : ""}`} data-testid="dist-center"><span>C</span><b>{dShow(gd.center)}</b></div>
          {gd.front != null && <div className="dist-row" data-testid="dist-front"><span>F</span><b>{dShow(gd.front)}</b></div>}
          <div className="dist-cap">{distCap}</div>
          {tempGreen && <div className="dist-cap dist-temp" data-testid="temp-green">Temporary green</div>}
          {/* GPS is on and right, and the golfer is miles from here: these are the tee's numbers, not theirs */}
          {away && <div className="dist-away" data-testid="dist-away"><span className="sr-only">You are </span>{away} away</div>}
        </div>
        {/* Target distance — shown whenever a target is dragged, INDEPENDENT of My Bag / club advice (its
            removal had hidden it for golfers without a bag). Big yardage to the target + remaining-to-green. */}
        {showTarget && toTarget != null && (
          <div className="gp-tgt">
            <span className="gpcl-d">{dispDist(toTarget)}<em>{U}{distReliable ? "" : " ≈"}</em></span>
            {targetToGreen != null && <span className="gp-tgt-sub">{dispDist(targetToGreen)} to green</span>}
          </div>
        )}
        {/* P13 I — the caddie: plays-like and a club, one tap from the reasons. */}
        <CaddieBlock v={advice} hasBag={!!caddie?.bag.length} onOpen={() => setRecOpen(true)} />
        {advice && caddie && <CaddieLegend v={advice} show={onMap} onHide={() => setOnMap(NOT_SHOWN)} />}
      </div>
      {shot}
      </div>
      {recOpen && advice && caddie && <CaddieSheet v={advice} c={caddie} onClose={() => setRecOpen(false)} targetLabel={td.show ? "to your target" : "to the center"} onMap={onMap} setOnMap={setOnMap} />}
      {ready && advice && !capture && (onMap.spread || onMap.hazards) && <CaddieLayer map={mapRef.current} v={advice} show={onMap} />}
      {ready && arcs && !capture && mapRef.current && <DistanceArcs map={mapRef.current} from={originLL} green={greenCLL} line={hole.line as any} approx={!meLL || !distReliable} target={target} busy={`${onMap.hazards}${onMap.spread}`} />}
      {/* OWNER-4 — ONE totals card, upper-right, in EVERY format (everyday · outing · league · tournament · Cup).
          Where one phone scores the whole group/match (selectableScoreTarget), each row is also the tap-to-pick
          score target for the dock: the selected row gets a subtle IN-BOUNDS highlight (inset, never an outer
          ring that the screen edge could clip). Team colours ride on a small swatch. */}
      {players && players.length > 0 && !capture && (
        <div className={`glmap-tot ${selectable ? "pick" : ""}`} ref={rightRef} role={selectable && canScoreAny ? "group" : undefined} aria-label={selectable && canScoreAny ? "Choose whose score to enter" : "Totals"}>
          {players.length === 1 && !selectable
            ? <><span className="gmt-hdr">Total</span><b className={players[0].toParTxt ? players[0].toParCls : "even"}>{players[0].toParTxt || "E"}</b></>
            : players.map((p) => {
              const nm = p.isMe ? "You" : p.name.split(" ")[0];
              const pp = selectable && pops ? pops[p.id] || 0 : 0;
              const inner = <>{p.color && <i className="gmt-sw" style={{ background: p.color }} aria-hidden="true" />}<span><span className="gmt-nm">{nm}</span>{pp !== 0 && <i className="gmt-pop" aria-hidden="true">{pp > 0 ? "•".repeat(Math.min(pp, 3)) : `−${-pp}`}</i>}</span><b className={p.toParTxt ? p.toParCls : "even"}>{p.toParTxt || "E"}</b></>;
              if (selectable && canScoreAny) {
                const sel = activeP?.id === p.id;
                const locked = !!scorePending && !sel;
                const pick = () => {
                  if (sel) return;
                  if (scorePending && switchAsk !== p.id) { setSwitchAsk(p.id); return; }
                  setSwitchAsk(null); setSelId(p.id);
                };
                return <button key={p.id} className={`gmt-row tap ${p.isMe ? "self" : ""} ${sel ? "sel" : ""} ${locked ? "locked" : ""} ${switchAsk === p.id ? "ask" : ""}`} onClick={pick} aria-pressed={sel} aria-label={`Score for ${nm} ${p.toParTxt || "E"}${pp > 0 ? `, gets ${pp} stroke${pp > 1 ? "s" : ""}` : ""}${locked ? (switchAsk === p.id ? ". Saving — tap again to switch" : ". Saving") : ""}`}>{inner}</button>;
              }
              return <div key={p.id} className={`gmt-row ${p.isMe ? "self" : ""}`}>{inner}</div>;
            })}
        </div>
      )}
      {/* The score bar: strokes, fairway and putts on one line (two where the screen is too narrow). The controls explain
          themselves: a dashed par is a suggestion, a solid number is recorded, green is a handicap stroke. */}
      {activeP && canScoreAny && (
        <div className="glmap-dock" style={capture ? { display: "none" } : undefined}>
          <div className="gdk-row">
            <div className="gdk-grp gdk-scoregrp" role="group" aria-label={`Score for ${activeP.isMe ? "you" : activeP.name}`}>
              {/* WS-A2 — whose score the dock enters is always visible: in group/match scoring the label is the
                  selected ball ("You" or the golfer / team), with its team swatch, matching the highlighted row. */}
              {selectable && (players?.length || 0) > 1
                ? <span className="gdk-lbl gdk-who">{activeP.color && <i className="gmt-sw" style={{ background: activeP.color }} aria-hidden="true" />}{activeP.isMe ? "You" : activeP.name.split(" ")[0]}</span>
                : <span className="gdk-lbl">Score</span>}
              {activePops !== 0 && <span className="sr-only">{strokesText(selectable && !activeP.isMe ? activeP.name.split(" ")[0] : "You", activePops)}</span>}
              <div className="gdk-score">
                <button onClick={() => { if (activeP.val != null && !strokesOk(activeP.val - 1)) return; onAdjust?.(activeP.id, -1); }} aria-label="score down"><Minus size={18} strokeWidth={2.6} /></button>
                {/* OWNER-4 — the number never opens the editor. Empty: one tap RECORDS the shown par suggestion. Scored:
                    it is a plain readout (− / + change it; the full editor lives on the Scorecard cells). */}
                {activeP.val == null
                  ? <button className="gdk-num" aria-label={par != null ? `record par ${par}` : "no score"} disabled={par == null} onClick={() => { if (!strokesOk(par)) return; onScorePar?.(activeP.id); }}><b className="ghost">{par ?? "–"}</b></button>
                  : <span className="gdk-num" role="status" aria-label={`score ${activeP.val}${aRelTxt ? ` (${aRelTxt})` : ""}`}><b>{activeP.val}</b>{aRel != null && <small className={aRelCls}>{aRelTxt}</small>}</span>}
                <button onClick={() => onAdjust?.(activeP.id, 1)} aria-label="score up"><Plus size={18} strokeWidth={2.6} /></button>
              </div>
            </div>
            {dockTrack?.on && par != null && par >= 4 && (
              <div className="gdk-grp gdk-fwgrp"><span className="gdk-lbl">Fairway</span>
                <div className="gdk-fir">
                  <button className={fwNow === "left" ? "miss" : ""} onClick={() => setFwDock("left")} aria-label="fairway missed left" aria-pressed={fwNow === "left"}><ArrowLeft size={16} strokeWidth={2.8} /></button>
                  <button className={fwNow === "hit" ? "hit" : fwNow === "miss" ? "miss-any" : ""} onClick={() => setFwDock("hit")} aria-label="fairway hit" aria-pressed={fwNow === "hit"}><Check size={16} strokeWidth={3} /></button>
                  <button className={fwNow === "right" ? "miss" : ""} onClick={() => setFwDock("right")} aria-label="fairway missed right" aria-pressed={fwNow === "right"}><ArrowRight size={16} strokeWidth={2.8} /></button>
                </div>
              </div>
            )}
            {dockTrack?.on && (
              <div className="gdk-grp gdk-ptgrp"><span className="gdk-lbl">Putts</span>
                <div className="gdk-putts">
                  <button onClick={() => { if (dockTrack.putts == null) return; if (dockTrack.puttsLocked) { setDockNote(dockTrack.puttsLocked); return; } setDockNote(null); const n = (dockTrack.putts as number) - 1; dockTrack.onPutts(n < 0 ? null : n); }} aria-label="putts minus"><Minus size={16} strokeWidth={2.6} /></button>
                  <span className="gdk-pn">{dockTrack.putts ?? "–"}</span>
                  <button className={puttsCapped ? "sv2-capped" : ""} aria-disabled={puttsCapped || undefined} onClick={() => { const t = Math.min(pCap, (dockTrack.putts ?? 0) + 1); const m = puttsCapped ? puttsBlock((dockTrack.putts ?? 0) + 1, activeP.val) : dockTrack.putts != null && dockTrack.puttsLocked ? dockTrack.puttsLocked : null; if (m) { setDockNote(m); return; } setDockNote(null); dockTrack.onPutts(t); }} aria-label="putts plus"><Plus size={16} strokeWidth={2.6} /></button>
                </div>
              </div>
            )}
          </div>
          {(() => {
            const who = selectable && !activeP.isMe ? activeP.name.split(" ")[0] : null;
            const askP = switchAsk ? players?.find((p) => p.id === switchAsk) : null;
            if (dockNote && !askP) return <div className="gdk-cap sv2-dock-note" role="alert">{dockNote}</div>;   // SV2 — inline refusal
            return askP ? <div className="gdk-cap ask" role="status">{`Saving ${who ? `${who}'s` : "your"} score · tap ${askP.isMe ? "You" : askP.name.split(" ")[0]} again to switch`}</div> : null;
          })()}
        </div>
      )}
      {/* What this hole asks or has to say, above the score bar: a game's pick, a note, a sponsor. */}
      {!capture && <div className="glmap-tray">{tray}</div>}
      {/* Map attribution — one line at the very bottom edge; no control is ever laid on it. */}
      {/* GAP1 — imagery is credited only while some of it is on screen. */}
      <div className="glmap-attrib">{imgShown && !noGl && !mapFail ? "Imagery © Esri, Maxar, Earthstar Geographics · " : ""}© OpenStreetMap</div>

      {capture && (
        <div className="cap-ui">
          <div className="cap-instr">
            {capTee?.set && capGreen?.set ? "Nudge either pin if needed, then Save hole"
              : capActive === "tee" ? "Place the Tee — drag the pin, tap the map, or use GPS"
              : "Place the Green — drag the pin, tap the map, or use GPS"}
          </div>
          {/* Warn-only yardage sanity check: straight-line tee->green vs the card (doglegs run shorter,
              so only flag a big mismatch). Never blocks saving — the card may be stale or a different tee. */}
          {(() => {
            if (!(capTee?.set && capGreen?.set) || !expectedYards || expectedYards < 50) return null;
            const d = yds(capTee.ll, capGreen.ll);
            if (d <= expectedYards * 1.15 && d >= expectedYards * 0.55) return null;
            return <div className="cap-warn">Measured ~{dispDist(d)} {U}, but the card lists {dispDist(expectedYards)} {U}. Double-check the right tee and green — you can still save.</div>;
          })()}
          <div className="cap-seg">
            <button className={capActive === "tee" ? "on" : ""} onClick={() => setCapActive("tee")}><span className="cap-sw tee" />Tee{capTee?.set ? <Check size={12} strokeWidth={3.2} /> : null}</button>
            <button className={capActive === "green" ? "on" : ""} onClick={() => setCapActive("green")}><span className="cap-sw green" />Green{capGreen?.set ? <Check size={12} strokeWidth={3.2} /> : null}</button>
          </div>
          <div className="cap-row">
            {me && <button className="cap-gps" disabled={saving} onClick={() => gpsSet(capActive)}><MapPin size={14} /> I'm on the {capActive}{me.acc != null ? ` (±${Math.round(me.acc)}m)` : ""}</button>}
            <button className="cap-skip" disabled={saving} onClick={() => onSkip?.()}>Skip</button>
            <button className="cap-save" disabled={saving || !(capTee?.set || capGreen?.set)} onClick={saveHole}>{saving ? "Saving…" : "Save hole"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
