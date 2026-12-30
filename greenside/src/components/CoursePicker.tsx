import { authHeaders } from "../lib/account";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Sheet } from "./ui/Sheet"; // MODAL9
import { Search, X, MapPin, ChevronRight, Check, Bookmark, RotateCcw } from "lucide-react";
import { sameForDisplay } from "../lib/courseAlias";
import { recordCourse, recentlySearched, guestCourseCandidates, confirmGuestCourseMigration, dismissGuestCourseMigration } from "../lib/courses";
import { composeNines, ninesFromHoles, type Hole } from "../lib/golf";
import { validateCard, geometryVsCard, type CardReport, type GeoReport } from "../lib/courseQA";
import { assessCard } from "../lib/scorecardTrust"; // PAR9
import { pairRating } from "../lib/cardScope"; // the rating two nines are printed with
import { categoryOptions, defaultCategory, resolveTeeCard } from "../lib/teeCat"; // tee categories

// R-SHARED-3 — ONE shared course picker for every place a golfer chooses a course:
//   * everyday play (Home → Start): `variant="inline"` renders the discovery list in place on the setup
//     panel (search, favorites with star toggle, recents, GPS "Near you", guest→account course migration,
//     a slot for scanned/custom course entry) and hands the authoritative catalog scorecard back to Home,
//     which keeps its own course card (tee/scorecard editing, Full 18 / Front 9 / Back 9, nine selection).
//   * historical import (`variant="sheet"`, default): a modal that also confirms the layout (Full 18 /
//     Front 9 / Back 9, or which nines on a multi-nine course) and the tee, returning a CoursePick.
// Both variants share the same search (/api/courses/search, sequence-guarded), the same scorecard load
// (/api/courses/{id}, one retry on 429/5xx), the same favorites/recents memory (lib/courses), and the same
// multi-nine helpers (ninesRawFromCatalog / composeNineTees / NineChips). Nothing here fabricates course data
// for import; a manual unmatched fallback (honoring the golfer's chosen hole count) is always offered.
//
// The pick carries the ORIGINAL hole numbers for the chosen layout (e.g. 10–18 for a back nine), so the
// imported round stores authoritative hole identities — never renumbered 1–9. (Composed nines on a 27-hole
// course are numbered 1..N in play order, exactly as an everyday round on the same nines is.)
export type CoursePick = {
  id: string | null;                  // stable catalog id, or null for a manual unmatched course
  version: string | null;             // course version/snapshot id when the catalog provides one
  name: string;
  where?: string;
  holeNums: number[];                 // ORIGINAL hole numbers for the chosen layout, in play order
  pars: (number | null)[] | null;     // pars aligned to holeNums; null when no par data at all
  parsComplete: boolean;              // true only when EVERY hole in the layout has a reliable par
  si: (number | null)[] | null;       // stroke index aligned to holeNums, when the catalog has it
  yards: (number | null)[] | null;    // selected-tee yardages aligned to holeNums, when available
  teeName?: string;
  teeCategory?: string | null;        // the tee card's scoring category (men / women / ...) when its rows differ; pars / si / rating / slope are then that category's
  rating?: number | null;
  slope?: number | null;
  layout: "18" | "front9" | "back9" | "9" | "nines";
  nines?: string[];                   // multi-nine course: the nines played, in order
  fromMap?: boolean;                  // the par is OpenStreetMap's: no scorecard has been seen for this course
  holes: number;
  // P3 — carried for competition snapshots (all optional; import ignores what it doesn't need).
  lat?: number | null;
  lng?: number | null;
  teeTotal?: number | null;           // chosen tee's yardage total for this layout (null if any hole unknown)
  catalogTees?: any[] | null;         // the catalog's raw tee sets (tee recognition from scanned yardage rows)
  qa?: { ok: boolean; errors: string[]; warnings: number; geometry: string | null } | null;
  sides?: Record<"18" | "front9" | "back9", CoursePick>;   // an 18-hole course, past rounds only: the same course and tee for each part of it
};
export type CourseHit = { id: string; name: string; where: string; lat: number | null; lng: number | null; saved?: boolean; distance?: number };
// One nine of a multi-nine (27-hole) course, in the raw per-nine shape Home's round setup and catalog save use.
export type NineRaw = { name: string; par: number[]; si: number[]; tees: { name: string; yards: number[]; par?: (number | null)[]; si?: (number | null)[]; women?: { par: (number | null)[]; si: number[] | null }; alt?: any[]; pairs?: any[] }[] };
export type ComposedTee = { name: string; total: number; holes: Hole[]; rating?: number | null; slope?: number | null; ratings?: Record<string, { rating: number; slope: number }> };

type CourseHole = { num: number; par: number | null; si: number | null; nine?: string | null };
// P11-3 — a tee carries its OWN holes (par, stroke index, hole numbers) when the card has them: women's tees and
// separate physical layouts differ in par/SI/hole count, so the selected tee's scoring is never the default tee's.
type TeeInfo = { name: string; rating: number | null; slope: number | null; yardsByNum: Record<number, number | null>; holes: CourseHole[] | null };
type Detail = { id: string; version: string | null; name: string; where: string; holes: CourseHole[]; tees: TeeInfo[]; defaultTee: string; nines: NineRaw[] | null; lat: number | null; lng: number | null; raw: any; qa: CardReport };

// ---------- shared data helpers ----------

// Load a course's authoritative scorecard. One retry on rate-limit / server error. A non-OK answer reports
// the most specific status available (the worker may wrap an upstream status in the body).
/** The catalog listing for a remembered course that has no id: same course by name and place (never a guess between
 *  two different courses). null when the catalog has none, or search cannot be reached. */
export async function resolveByName(c: { name: string; where?: string; lat?: number | null; lng?: number | null }): Promise<CourseHit | null> {
  try {
    const r = await fetch(`/api/courses/search?q=${encodeURIComponent(c.name)}`, { headers: authHeaders() });
    if (!r.ok) return null;
    const list: CourseHit[] = ((await r.json()) as any)?.courses || [];
    const lc = (v: unknown) => String(v ?? "").trim().toLowerCase();
    const exact = list.filter((h) => h.id && lc(h.name) === lc(c.name) && (!lc(c.where) || !lc(h.where) || lc(h.where) === lc(c.where)));
    if (exact.length === 1) return exact[0];
    const alike = list.filter((h) => h.id && sameForDisplay(h, c));
    return alike.length === 1 ? alike[0] : null;
  } catch { return null; }
}
export async function fetchCourse(id: string): Promise<{ ok: true; data: any } | { ok: false; status: number }> {
  let r = await fetch(`/api/courses/${id}`, { headers: authHeaders() });
  if (!r.ok && (r.status === 429 || r.status >= 500)) { await new Promise((res) => setTimeout(res, 650)); r = await fetch(`/api/courses/${id}`, { headers: authHeaders() }); }
  if (!r.ok) {
    let status = r.status;
    try { const e: any = await r.json(); if (e && e.status) status = Number(e.status) || status; } catch { /* */ }
    return { ok: false, status };
  }
  return { ok: true, data: await r.json() };
}

// A saved 27-hole / three-nines catalog course (holes labeled by `nine`) as raw per-nine data; null for a
// standard single-layout course.
export function ninesRawFromCatalog(data: any): NineRaw[] | null {
  const rawHoles: any[] = (data?.holes || []).map((h: any) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si, nine: h.nine }));
  const labels = new Set(rawHoles.map((h) => h.nine).filter(Boolean));
  if (labels.size < 2) return null;
  const grouped = ninesFromHoles(rawHoles as any);
  const teesIn = (data.tees || []).map((t: any) => ({ name: t.name, pairs: t.pairs, holes: (t.holes || []).map((h: any) => ({ ...h })) }));
  return grouped.map((g) => ({
    name: g.name,
    par: g.holes.map((h) => h.par),
    si: g.holes.map((h) => (h as any).si),
    tees: teesIn.map((t: any) => { const th: any[] = t.holes.filter((h: any) => h.nine === g.name), w = th.length > 0 && th.every((h) => h.byCat?.F?.si >= 1); return { name: t.name, yards: th.map((h) => h.yards), par: th.map((h) => h.par), si: th.map((h) => h.si), ...(t.pairs ? { pairs: t.pairs } : {}), ...(th.some((h) => h.byCat?.F) ? { women: { par: th.map((h) => h.byCat?.F?.par ?? null), si: w ? th.map((h) => h.byCat.F.si) : null } } : {}), ...(th.some((h) => h.alt) ? { alt: th.map((h) => h.alt || null) } : {}) }; }).filter((t: any) => t.yards.length === g.holes.length),
  }));
}

// Compose the chosen nines (in play order) into one round course per tee: holes renumbered 1..N with a combined
// stroke index (composeNines), per-tee yardages from each nine, and only the tee names every chosen nine has.
// A tee keeps its own par and stroke index, its women's row, and the rating the card prints for that pair of nines.
export function composeNineTees(raw: NineRaw[], pick: number[]): { tees: ComposedTee[]; teeName: string } {
  const at = (i: number, tn: string | null) => raw[i].tees.find((t) => t.name === tn), full = (l: any, n: number): any[] | null => (Array.isArray(l) && l.length === n && l.some((v) => Number(v) > 0) ? l : null);
  const compose = (tn: string | null, women = false) => composeNines(pick.map((i) => { const t = at(i, tn), n = raw[i].par.length, par = full(t?.par, n) || raw[i].par, si = (women && t?.women?.si) || full(t?.si, n) || raw[i].si;
    return { name: raw[i].name, holes: raw[i].par.map((_, k) => ({ num: k + 1, par: Number((women && t?.women?.par?.[k]) || par[k]) || 0, yards: Number(t?.yards[k]) || 0, si: Number(si[k]) || 0, ...(!women && t?.alt?.[k] ? { alt: t.alt[k] } : {}) })) }; }));
  const lists = pick.map((i) => raw[i].tees.map((t) => t.name));
  let names = lists[0] || [];
  for (const a of lists.slice(1)) names = names.filter((nm) => a.includes(nm));
  if (!names.length) names = lists[0] || ["Tees"];
  const composedTees = names.map((tn) => {
    const own = compose(tn), w = pick.some((i) => at(i, tn)?.women) ? compose(tn, true) : null, holes = own.map((h, k) => (w && (w[k].par !== h.par || w[k].si !== h.si) ? { ...h, byCat: { F: { par: w[k].par, si: w[k].si } } } : h));
    const src = at(pick[0], tn), two = pick.map((i) => raw[i].name), r = pairRating(src, two), f = pairRating(src, two, "F");
    return { name: tn, total: holes.reduce((s, h) => s + h.yards, 0), holes, ...(r || {}), ...(f ? { ratings: { F: f } } : {}) };
  });
  return { tees: composedTees.length ? composedTees : [{ name: "Tees", total: 0, holes: compose(null) }], teeName: composedTees[0]?.name || "Tees" };
}

// Which nines are being played, in play order (tap order). Shared by Home's course card and the import sheet.
export function NineChips({ nines, pick, onToggle }: { nines: { name: string }[]; pick: number[]; onToggle: (i: number) => void }) {
  return (
    <div className="ninepick">
      <div className="ninepick-h">Which nines are you playing? <span>tap in the order you'll play</span></div>
      <div className="ninechips" role="group" aria-label="Nines">
        {nines.map((nine, i) => {
          const pos = pick.indexOf(i);
          return (
            <button key={i} className={`ninechip ${pos >= 0 ? "on" : ""}`} aria-pressed={pos >= 0} onClick={() => onToggle(i)}>
              {pos >= 0 && <span className="ninechip-n">{pos + 1}</span>}{nine.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}
const toggledPick = (pick: number[], i: number) => { const next = pick.includes(i) ? pick.filter((x) => x !== i) : [...pick, i]; return next.length ? next : pick; };

const miTxt = (m: number) => Math.max(0.1, Math.round(m / 160.9) / 10);
// A locally-remembered course (scanned / custom, no catalog id) is stored under a name::where key; it has no
// catalog scorecard to load, so it is picked by identity only.
const hitFromSaved = (c: any): CourseHit => ({ id: /::/.test(c.id) ? "" : c.id, name: c.name, where: c.where || "", lat: c.lat ?? null, lng: c.lng ?? null });

const SEARCH_DOWN = "Course search isn't available right now. Look on the map, or try again in a few minutes.", SEARCH_SHORT = "Course search isn't complete right now. Some courses may be missing.";

type SheetProps = {
  variant?: "sheet";
  open: boolean; onClose: () => void; onPick: (pick: CoursePick) => void; defaultHoles?: number; initialQuery?: string;
  // P3 — "competition" (Ryder Cup commissioner): requires a complete card (par + stroke index for every hole),
  // shows the card-vs-map check, and offers no unmatched fallback (a match can't be scored on an unknown card).
  purpose?: "import" | "competition";
  // Open straight on a course's confirm step (e.g. a scorecard-identification match), with the recognised
  // tee/layout preselected. The golfer still confirms.
  preselect?: { hit: CourseHit; tee?: string | null; layout?: "18" | "front9" | "back9" | "9" | null } | null;
  title?: string;
  part?: "18" | "front9" | "back9";       // the holes already chosen for this round: preselected on an 18-hole course
};
type InlineProps = {
  variant: "inline";
  onLoaded: (data: any, hit: CourseHit) => void;           // the catalog scorecard (raw), for Home's course card
  onLoadError?: (hit: CourseHit, status: number) => void;  // keep identity/location even without a scorecard
  getPosition?: () => Promise<{ lat: number; lng: number }>; // enables "Near you" (shared location fix)
  signedIn?: boolean;                                      // offers the guest→account course migration
  msgAction?: ReactNode;                                   // follow-up action under a search/load message
  children?: ReactNode;                                    // scanned / custom course entry
};

export default function CoursePicker(props: SheetProps | InlineProps) {
  const inline = props.variant === "inline";
  const sheet = !inline ? (props as SheetProps) : null;
  const inl = inline ? (props as InlineProps) : null;
  const open = inline ? true : !!sheet?.open;

  const [q, setQ] = useState("");
  const [results, setResults] = useState<CourseHit[]>([]);
  const [searchState, setSearchState] = useState<"idle" | "loading" | "ok" | "error">("idle");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [tee, setTee] = useState("");
  // Tee categories — asked only when the selected tee's card prints rows that differ (women's par / stroke index or
  // rating on a shared tee). null = follow the tee's own default.
  const [catPick, setCatPick] = useState<string | null>(null);
  const [layout, setLayout] = useState<"18" | "front9" | "back9" | "9">("18");
  const [ninePick, setNinePick] = useState<number[]>([]);
  const [err, setErr] = useState("");
  const [onMap, setOnMap] = useState<"" | "ask" | "loading" | "done">("");  // the same name on OpenStreetMap: only when the golfer asks for it
  const [short, setShort] = useState(false);                                // a course service did not answer, so this list may be missing some
  const [favTick, setFavTick] = useState(0);              // re-render after a star toggle / migration choice
  const [searchOpen, setSearchOpen] = useState(false);    // inline: surface favorites/recents/nearby after focus
  const [nearby, setNearby] = useState<CourseHit[]>([]);
  const [nearState, setNearState] = useState<"idle" | "locating" | "ok" | "off">("idle");
  const [geo, setGeo] = useState<{ map: any } | null>(null);     // competition: the hole map for the card-vs-map check
  const [geoState, setGeoState] = useState<"idle" | "loading" | "ok" | "none">("idle");
  const competition = !inline && (props as SheetProps).purpose === "competition";
  const inputRef = useRef<HTMLInputElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<Element | null>(null);
  const searchSeq = useRef(0);
  const detailSeq = useRef(0);

  useEffect(() => {
    if (inline) return;
    if (open) {
      restoreRef.current = document.activeElement;
      setQ(sheet?.initialQuery || ""); setResults([]); setSearchState("idle"); setDetail(null); setErr(""); setLayout("18"); setNinePick([]); setGeo(null); setGeoState("idle");
      searchSeq.current++; detailSeq.current++;
      if (sheet?.preselect?.hit) { const ps = sheet.preselect; choose(ps.hit, { tee: ps.tee || null, layout: ps.layout || null }); }
      else setTimeout(() => inputRef.current?.focus(), 60);
    } else if (restoreRef.current instanceof HTMLElement) {
      restoreRef.current.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Debounced name search. Every effect run bumps the sequence so a stale response (query changed / too
  // short / picker closed / course picked) is dropped.
  useEffect(() => {
    if (!open || detail) return;
    const term = q.trim();
    const seq = ++searchSeq.current; setOnMap(""); setShort(false);
    if (term.length < 2) { setResults([]); setSearchState("idle"); setErr(""); return; } // P11 — no stale error under an empty search, in either variant
    setSearchState("loading");
    const t = setTimeout(async () => {
      setErr(""); // P11 — a new search clears the previous course's error
      try {
        // P12 §4 — the signed-in account rides along so the server can decide who is offered the test course.
        const r = await fetch(`/api/courses/search?q=${encodeURIComponent(term)}`, { headers: authHeaders() });
        if (seq !== searchSeq.current) return;
        if (!inline && r.status === 429) { setSearchState("error"); setErr("Course search is busy — wait a moment and try again."); return; }
        if (!inline && !r.ok) { setSearchState("error"); setErr("Course search is unavailable right now."); return; }
        const d: any = await r.json().catch(() => (inline ? null : {}));
        if (seq !== searchSeq.current) return;
        if (inline && !d) throw new Error("bad json");
        const list: CourseHit[] = d.courses || [];
        if (inline) {
          if (!list.length) setErr(d.unavailable ? SEARCH_DOWN : "No match yet. Look for it on the map, or scan the scorecard to add it.");
          setResults(list);
        } else { setErr(!list.length && d.unavailable ? SEARCH_DOWN : ""); setResults(list.slice(0, 12)); }
        setShort(!!d.unavailable && list.length > 0); setOnMap(term.length >= 3 ? "ask" : "");
        setSearchState("ok");
      } catch {
        if (seq !== searchSeq.current) return;
        setSearchState("error"); setOnMap(term.length >= 3 ? "ask" : "");
        setErr(inline ? "Search unavailable. Scan the scorecard or use the demo course." : "Couldn't reach course search — check your connection.");
      }
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, open, detail]);

  if (!open) return null;


  // The course by its name on OpenStreetMap. A course with its whole card mapped is ready to play; any other keeps its name and place, and asks for the scan.
  async function lookOnMap() {
    const seq = ++searchSeq.current, had = results; setOnMap("loading"); setErr("");
    let d: any = null; try { const r = await fetch(`/api/courses/map?q=${encodeURIComponent(q.trim())}`, { headers: authHeaders() }); d = r.ok ? await r.json() : null; } catch { /* said below */ }
    if (seq !== searchSeq.current) return;
    if (!d || d.unavailable) { setOnMap("ask"); setErr("The map isn't answering right now. Try again in a few minutes."); return; }
    const fresh = ((d.courses || []) as CourseHit[]).filter((h) => !had.some((x) => x.id === h.id || sameForDisplay(x, h)));
    setResults([...had, ...fresh]); setOnMap("done"); setSearchState("ok"); if (!fresh.length) setErr(had.length ? "No other course by that name on the map." : "Not on the map either. Scan the scorecard to add it.");
  }
  const mapAsk = onMap === "ask" || onMap === "loading" ? <button type="button" className="cpi-map" disabled={onMap === "loading"} data-testid="cp-map" onClick={() => void lookOnMap()}><MapPin size={15} /> {onMap === "loading" ? "Looking on the map…" : results.length ? "Not listed? Look on the map" : "Look on the map"}</button> : null;
  const mapped = results.some((r) => /^osm_/.test(r.id)) ? <p className="cpi-osm">© OpenStreetMap contributors</p> : null;

  async function findNearby() {
    if (!inl?.getPosition || nearState === "locating") return;
    setNearState("locating");
    try {
      const p = await inl.getPosition();
      const r = await fetch(`/api/courses/nearby?lat=${p.lat}&lng=${p.lng}`);
      const d: any = await r.json();
      setNearby(d.courses || []); setNearState("ok");
    } catch { setNearby([]); setNearState("off"); }
  }

  async function choose(hit: CourseHit, pre?: { tee: string | null; layout: string | null }) {
    const seq = ++detailSeq.current;        // invalidate any in-flight detail/search
    searchSeq.current++;
    setLoadingDetail(true); setErr("");
    if (inline) { setResults([]); setQ(""); setSearchState("idle"); }
    try {
      // A course remembered without a catalog id (recorded from a round, or by an older build) is looked up by name
      // first: the catalog usually has its scorecard, and asking for a scan then is wrong.
      if (!hit.id) {
        const found = await resolveByName(hit);
        if (seq !== detailSeq.current) return;
        if (found) hit = { ...hit, id: found.id, lat: hit.lat ?? found.lat, lng: hit.lng ?? found.lng };
      }
      try { recordCourse(hit as any); } catch { /* remembering must never block */ }
      const res: { ok: true; data: any } | { ok: false; status: number } = hit.id ? await fetchCourse(hit.id) : { ok: false, status: 404 };
      if (seq !== detailSeq.current) return;  // superseded
      if (!res.ok) {
        const status = res.status;
        if (inline) {
          if (status === 429) setErr(`"${hit.name}" couldn't load — the course database is at its daily limit. Scan the scorecard and it'll save permanently for everyone.`);
          else if (status === 404) setErr(`No scorecard on file for "${hit.name}" yet. Scan it once and it saves for everyone.`);
          else setErr("Couldn't load that course. Try again in a moment, or scan it.");
          inl?.onLoadError?.(hit, status);
        } else {
          setErr(status === 404 ? "No scorecard on file for that course yet — enter it as an unmatched course below." : status === 429 ? "Course data is busy — try again, or enter it manually below." : "Couldn't load that course. Try again, or enter it manually below.");
        }
        setLoadingDetail(false); return;
      }
      const data: any = res.data;
      if (inline) {
        if (!(data?.holes || []).length) { setErr("That course had no scorecard data. Try another or scan it."); setLoadingDetail(false); return; }
        setLoadingDetail(false);
        inl!.onLoaded(data, hit);
        return;
      }
      // Import: validate course data rather than trusting it — pars/SI must be finite integers in range, and
      // hole numbers must be unique (per nine on a multi-nine course). Invalid values become null.
      const nines = ninesRawFromCatalog(data);
      const parseHoles = (arr: any[]): CourseHole[] => { const seenNums = new Set<number>(); return (arr || []).map((h: any) => {
        const num = Number(h.num);
        const par = Number.isInteger(h.par) && h.par >= 1 && h.par <= 8 ? h.par : null;
        const si = Number.isInteger(h.si) && h.si >= 1 && h.si <= 18 ? h.si : null;
        return { num, par, si, nine: h.nine ?? null };
      }).filter((h: CourseHole) => Number.isFinite(h.num) && h.num >= 1 && (nines ? true : !seenNums.has(h.num) && (seenNums.add(h.num), true))); };
      const holes: CourseHole[] = parseHoles(data.holes || []);
      if (!holes.length) { setErr("That course has no scorecard data yet — enter it as an unmatched course below."); setLoadingDetail(false); return; }
      const tees: TeeInfo[] = (data.tees || []).map((t: any) => {
        const yardsByNum: Record<number, number | null> = {};
        (t.holes || []).forEach((h: any) => { if (Number.isFinite(Number(h.num))) yardsByNum[Number(h.num)] = typeof h.yards === "number" ? h.yards : null; });
        const own = !nines && Array.isArray(t.holes) && t.holes.some((h: any) => h && (h.par != null || h.si != null)) ? parseHoles(t.holes) : null;
        return { name: String(t.name), rating: t.rating ?? null, slope: t.slope ?? null, yardsByNum, holes: own && own.length ? own : null };
      });
      const pick = nines ? (nines.length >= 2 ? [0, 1] : nines.map((_, i) => i)) : [];
      const catDefault = nines ? composeNineTees(nines, pick).teeName : String(data.defaultTee || tees[0]?.name || "");
      const defaultTee = pre?.tee && tees.some((t) => t.name === pre.tee) ? pre.tee : catDefault;
      const lat = Number.isFinite(Number(data.lat ?? hit.lat)) && (data.lat ?? hit.lat) != null ? Number(data.lat ?? hit.lat) : null;
      const lng = Number.isFinite(Number(data.lng ?? hit.lng)) && (data.lng ?? hit.lng) != null ? Number(data.lng ?? hit.lng) : null;
      const qa = validateCard({ holes: data.holes || [], tees: data.tees || [], defaultTee: data.defaultTee || null });
      setDetail({ id: String(data.id || hit.id), version: data.version != null ? String(data.version) : (data.rev != null ? String(data.rev) : null), name: String(data.name || hit.name), where: String(data.where || hit.where || ""), holes, tees, defaultTee, nines, lat, lng, raw: data, qa });
      setNinePick(pick);
      setTee(defaultTee); setCatPick(null);
      { const dt = tees.find((t) => t.name === defaultTee); const n = (dt?.holes || holes).length;
        setLayout(n === 9 ? "9" : pre?.layout === "front9" || pre?.layout === "back9" ? pre.layout : sheet?.part || "18"); }
      // Competition: load the hole map (same GET the hole view uses — saved map first) for the card-vs-map check.
      setGeo(null); setGeoState("idle");
      if (!inline && (props as SheetProps).purpose === "competition" && lat != null && lng != null && !nines) {
        setGeoState("loading");
        const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 15000);
        fetch(`/api/holemap?lat=${lat}&lng=${lng}&holes=${holes.length}&hv=1` /* WCA: geometry for the card-vs-map check only; no distance is shown from it */, { signal: ctrl.signal }).then((r) => r.json()).then((m: any) => {
          if (seq !== detailSeq.current) return;
          if (m && m.available && Array.isArray(m.holes) && m.holes.length) { setGeo({ map: m }); setGeoState("ok"); } else setGeoState("none");
        }).catch(() => { if (seq === detailSeq.current) setGeoState("none"); }).finally(() => clearTimeout(tm));
      }
    } catch { if (seq === detailSeq.current) setErr(inline ? "Couldn't load that course. Try another or scan it." : "Couldn't load that course. Try again, or enter it manually below."); }
    finally { if (seq === detailSeq.current) setLoadingDetail(false); }
  }

  const validPar = (p: any) => (Number.isInteger(p) && p >= 1 && p <= 8 ? (p as number) : null);

  // P3 — the card-vs-map check for the selected tee (competition only; standard single-layout courses).
  const geoReport: GeoReport | null = detail && geo && !detail.nines ? geometryVsCard({ holes: detail.raw?.holes || [], tees: detail.raw?.tees || [], defaultTee: detail.raw?.defaultTee || null }, geo.map, { tee, courseLat: detail.lat, courseLng: detail.lng }) : null;
  const qaSummary = () => detail ? {
    ok: detail.qa.ok, errors: detail.qa.issues.filter((i) => i.severity === "error").map((i) => i.msg), warnings: detail.qa.issues.filter((i) => i.severity === "warn").length,
    geometry: geoReport ? geoReport.summary : null,
  } : null;
  // P11-3 — the holes (numbers, par, SI) of the SELECTED tee; the card's top-level holes only when the tee has none.
  const holesFor = (teeName: string): CourseHole[] => { if (!detail) return []; const ti = detail.tees.find((x) => x.name === teeName); return ti?.holes && ti.holes.length ? ti.holes : detail.holes; };
  const baseHoles = (): CourseHole[] => holesFor(tee);
  // What the chosen layout needs to be playable as a competition card: par AND stroke index on every hole.
  const layoutHoles = (forTee?: string): CourseHole[] => {
    if (!detail) return [];
    const base = forTee != null ? holesFor(forTee) : baseHoles();
    const ordered = [...base].sort((a, b) => a.num - b.num);
    if (detail.nines) return ordered.filter((h) => ninePick.some((i) => detail.nines![i].name === h.nine));
    return ordered.length !== 18 ? ordered : layout === "front9" ? ordered.slice(0, 9) : layout === "back9" ? ordered.slice(9, 18) : ordered;
  };
  const compBlock = (): string => {
    if (!competition || !detail) return "";
    const lh = layoutHoles();
    if (!lh.length) return "This course has no holes on file.";
    if (detail.raw?.provenance === "osm" && !detail.raw?.verified) return "This course came from the map, without tees or yardages. Scan its scorecard before using it for a match. Everyday rounds can still use it.";
    // P11-6 — a card the catalog flagged (structural defects found when it was saved or read) can't be used for a match
    // until course data is reviewed; it is never presented as competition-ready.
    if (detail.raw?.needsReview) return "This course's scorecard is waiting for a course-data review, so it can't be used for a match yet. Everyday rounds can still use it.";
    if (detail.raw?.siMissing) return "This course's card has no stroke index on file — handicap strokes can't be allocated.";
    if (lh.some((h) => h.par == null)) return "This course's card is missing par on some holes — it can't be used for match play until it's complete.";
    if (lh.some((h) => h.si == null)) return "This course's card is missing the stroke index on some holes — handicap strokes can't be allocated.";
    const errs = detail.qa.issues.filter((i) => i.severity === "error");
    if (errs.length) return `This card failed a data check: ${errs[0].msg}`;
    // PAR9 — par integrity on the full card (judged on the longest tee, so family tees never trip it): a match can't
    // be played on a par that conflicts with the scorecard. The course is already in the admin review queue.
    const t = assessCard({ holes: detail.raw?.holes || [], tees: detail.raw?.tees || [] }, { provenance: detail.raw?.provenance, verified: detail.raw?.verified });
    const nums = new Set(lh.map((h) => `${h.nine || ""}#${h.num}`));
    const bad = t.holes.filter((h) => h.status === "suspect" && nums.has(`${h.nine || ""}#${h.num}`) && h.reasons.some((r) => !/^(map tags|another card)/.test(r)));
    if (bad.length) return `Par is in doubt on hole${bad.length > 1 ? "s" : ""} ${bad.slice(0, 4).map((h) => h.num).join(", ")} (${bad[0].reasons[0]}). This card is queued for course-data review and can't be used for a match yet.`;
    return "";
  };
  // Per-tee facts for the chosen layout: total yardage (only when every hole is known), par, rating/slope
  // (only when the tee is rated for this layout — never an 18-hole rating on a carved-out nine).
  const teeFacts = (t: { name: string; rating: number | null; slope: number | null }) => {
    if (!detail || detail.nines) return { yds: null as number | null, par: null as number | null, rs: null as string | null };
    const lh = layoutHoles(t.name);
    const ti = detail.tees.find((x) => x.name === t.name);
    const ys = lh.map((h) => (ti ? ti.yardsByNum[h.num] : null));
    const yds = ys.length && ys.every((y) => typeof y === "number" && y > 0) ? ys.reduce((a: number, y) => a + (y || 0), 0) : null;
    const par = lh.length && lh.every((h) => h.par != null) ? lh.reduce((a, h) => a + (h.par || 0), 0) : null;
    const rated = holesFor(t.name).length === 9 ? !(Number(t.rating) >= 50) : layout === "18";
    return { yds, par, rs: rated && t.rating != null && t.slope != null ? `${t.rating}/${t.slope}` : null };
  };

  const rawTee = detail && !detail.nines ? (detail.raw?.tees || []).find((t: any) => t && String(t.name) === tee) : null;
  const catOpts = rawTee ? categoryOptions(rawTee) : [];
  const cat = catOpts.length ? (catPick != null && catOpts.some((o) => o.value === catPick) ? catPick : (defaultCategory(rawTee) || "")) : "";
  function confirm() {
    if (!detail || !sheet) return;
    if (detail.nines && ninePick.length) {
      // Multi-nine course: compose the chosen nines in play order (numbered 1..N like an everyday round).
      const raw = detail.nines;
      const { tees: ct } = composeNineTees(raw, ninePick);
      const teeC = ct.find((t) => t.name === tee) || ct[0];
      const pars = teeC ? teeC.holes.map((h) => validPar(h.par)) : [];
      const allSi = ninePick.every((i) => { const own = raw[i].tees.find((x) => x.name === teeC?.name)?.si, l = own?.some((v) => Number(v) > 0) ? own : raw[i].si; return l.length === raw[i].par.length && l.every((v) => Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 9); });
      const composedSi = teeC ? teeC.holes.map((h) => h.si) : [];
      const yardsRaw = ninePick.flatMap((i) => { const t = raw[i].tees.find((x) => x.name === teeC?.name); return raw[i].par.map((_, k) => (t && typeof t.yards[k] === "number" && t.yards[k] > 0 ? t.yards[k] : null)); });
      const holeNums = pars.map((_, k) => k + 1);
      sheet.onPick({
        id: detail.id, version: detail.version, name: detail.name, where: detail.where,
        holeNums, pars: pars.some((p) => p != null) ? pars : null, parsComplete: pars.length > 0 && pars.every((p) => p != null),
        si: allSi ? composedSi : null, yards: yardsRaw.some((y) => y != null) ? yardsRaw : null,
        teeName: teeC?.name, rating: teeC?.rating ?? null, slope: teeC?.slope ?? null,   // only what the card prints for this pair of nines; never one nine's, never another pair's
        layout: ninePick.length === 1 ? "9" : "nines", nines: ninePick.map((i) => raw[i].name), holes: holeNums.length,
        lat: detail.lat, lng: detail.lng, teeTotal: yardsRaw.every((y) => y != null) ? yardsRaw.reduce((a: number, y) => a + (y || 0), 0) : null,
        catalogTees: detail.raw?.tees || null, qa: qaSummary(),
      });
      sheet.onClose();
      return;
    }
    const ordered = [...baseHoles()].sort((a, b) => a.num - b.num);
    const is18 = ordered.length === 18;
    const make = (layout: "18" | "front9" | "back9" | "9"): CoursePick => {
    const slice = !is18 ? ordered : layout === "front9" ? ordered.slice(0, 9) : layout === "back9" ? ordered.slice(9, 18) : ordered;
    const holeNums = slice.map((h) => h.num);                 // ORIGINAL numbers (back nine → 10..18)
    const pars = slice.map((h) => h.par);
    const si = slice.map((h) => h.si);
    const teeInfo = detail.tees.find((t) => t.name === tee) || detail.tees[0];
    const yards = slice.map((h) => (teeInfo ? (teeInfo.yardsByNum[h.num] ?? null) : null));
    const parsComplete = pars.length > 0 && pars.every((p) => typeof p === "number");
    const anyPar = pars.some((p) => typeof p === "number");
    const anySi = si.some((s) => typeof s === "number");
    const anyYd = yards.some((y) => typeof y === "number");
    const layoutFinal: CoursePick["layout"] = ordered.length === 9 ? "9" : is18 ? layout : "18";
    // A tee's rating/slope describes the WHOLE rated layout. It is valid for a full 18 or a natively-rated
    // nine, but NOT for a front/back nine carved out of an 18-hole course — don't present an 18-hole
    // rating/slope as a nine-hole rating/slope.
    const ratingValid = layoutFinal === "18" || (ordered.length === 9 && !(Number(teeInfo?.rating) >= 50)); // (an 18-hole rating on a nine-hole card belongs to the nine played twice)
    // A chosen category brings ITS par, stroke index, rating and slope (the server checks them against the catalog).
    const tc = cat ? resolveTeeCard(detail.raw?.tees || [], tee, cat, slice.map((h) => ({ num: h.num, nine: h.nine || null }))) : null;
    if (tc) return {
      id: detail.id, version: detail.version, name: detail.name, where: detail.where,
      holeNums, pars: tc.holes.map((h) => h.par || null), parsComplete: tc.holes.every((h) => h.par > 0), si: tc.holes.some((h) => h.si > 0) ? tc.holes.map((h) => h.si || null) : null, yards: anyYd ? yards : null,
      teeName: tc.tee, teeCategory: tc.category, rating: tc.rating, slope: tc.slope,
      layout: layoutFinal, holes: slice.length,
      lat: detail.lat, lng: detail.lng, teeTotal: yards.every((y) => typeof y === "number") ? yards.reduce((a: number, y) => a + (y || 0), 0) : null,
      catalogTees: detail.raw?.tees || null, qa: qaSummary(),
    };
    return {
      id: detail.id, version: detail.version, name: detail.name, where: detail.where,
      holeNums, pars: anyPar ? pars : null, parsComplete, si: anySi ? si : null, yards: anyYd ? yards : null,
      teeName: teeInfo?.name, rating: ratingValid ? (teeInfo?.rating ?? null) : null, slope: ratingValid ? (teeInfo?.slope ?? null) : null,
      layout: layoutFinal, holes: slice.length,
      lat: detail.lat, lng: detail.lng, teeTotal: yards.every((y) => typeof y === "number") ? yards.reduce((a: number, y) => a + (y || 0), 0) : null,
      catalogTees: detail.raw?.tees || null, qa: qaSummary(),
    };
    };
    const chosen = make(layout);
    sheet.onPick(is18 && sheet.part ? { ...chosen, sides: { "18": make("18"), front9: make("front9"), back9: make("back9") } } : chosen);
    sheet.onClose();
  }

  function useManual() {
    if (!sheet) return;
    const name = q.trim();
    const n = sheet.defaultHoles === 9 ? 9 : 18;               // honor the golfer's chosen hole count
    sheet.onPick({
      id: null, version: null, name, holeNums: Array.from({ length: n }, (_, i) => i + 1),
      pars: null, parsComplete: false, si: null, yards: null, layout: n === 9 ? "9" : "18", holes: n,
    });
    sheet.onClose();
  }

  // ---------------- inline (everyday Home → Start) ----------------
  if (inl) {
    void favTick;
    // P11 — one compact "Recently searched" list (Favorites removed from the picker; stored stars are kept).
    const recents = searchOpen && !q.trim() && !results.length ? recentlySearched(6) : [];
    const cand = searchOpen && !q.trim() && !results.length && inl.signedIn ? guestCourseCandidates() : [];
    return (
      <div className="cpi">
        <div className="searchbox">
          <Search size={16} className="si" />
          <input value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => { setSearchOpen(true); if (nearState === "idle") findNearby(); }} placeholder="Search for a course…" aria-label="Search for a course" />
        </div>
        {(searchState === "loading" || loadingDetail) && <div className="srow muted" role="status">Searching…</div>}
        {results.map((c) => (
          <button className="srow" key={c.id} onClick={() => choose(c)}>
            <MapPin size={14} />
            <span className="sr-name">{c.name}<em>{c.where}</em></span>
            {c.saved && <span className="badge"><Bookmark size={10} /> Saved</span>}
          </button>
        ))}
        {short && !err && <p className="cpi-osm" role="status">{SEARCH_SHORT}</p>}
        {results.length > 0 && (mapAsk || mapped)}
        {err && (
          <div className="srow muted cpi-msg" role="status">
            <span>{err}</span>
            {!results.length && mapAsk}
            {inl.msgAction}
          </div>
        )}
        {searchOpen && !q.trim() && !results.length && (
          <div className="nearby">
            {cand.length > 0 && (
              // B3 — EXPLICIT guest→account course migration consent (never automatic): ask once before
              // folding courses saved before sign-in into this account.
              <div className="migbanner">
                <span className="migbanner-t">Add {cand.length} course{cand.length > 1 ? "s" : ""} you saved before signing in to your account?</span>
                <div className="migbanner-b">
                  <button className="migyes" onClick={() => { confirmGuestCourseMigration(); setFavTick((n) => n + 1); }}>Add them</button>
                  <button className="migno" onClick={() => { dismissGuestCourseMigration(); setFavTick((n) => n + 1); }}>No thanks</button>
                </div>
              </div>
            )}
            {recents.length > 0 && (
              <>
                <div className="nearby-h">Recently searched</div>
                {recents.map((c) => (
                  <div className="srowx" key={"r" + c.id}>
                    <button className="srow srow-main" onClick={() => choose(hitFromSaved(c))}>
                      <RotateCcw size={14} />
                      <span className="sr-name">{c.name}<em>{c.where || ""}</em></span>
                    </button>
                  </div>
                ))}
              </>
            )}
            {nearState === "locating" && <div className="srow muted"><span className="spin sm" /> Finding courses near you…</div>}
            {nearState === "ok" && nearby.length > 0 && (
              <>
                <div className="nearby-h">Near you</div>
                {nearby.map((c) => (
                  <div className="srowx" key={c.id}>
                    <button className="srow srow-main" onClick={() => choose(c)}>
                      <MapPin size={14} />
                      <span className="sr-name">{c.name}<em>{c.where}{c.distance ? ` · ${miTxt(c.distance)} mi` : ""}</em></span>
                    </button>
                  </div>
                ))}
              </>
            )}
            {nearState === "ok" && nearby.length === 0 && (
              <div className="srow muted">No saved courses near you yet — search by name above, or scan a card to add one.</div>
            )}
            {nearState === "off" && inl.getPosition && <button className="srow muted nearby-on" onClick={findNearby}><MapPin size={14} /> Turn on location to see courses near you</button>}
          </div>
        )}
        {inl.children}
      </div>
    );
  }

  // ---------------- sheet (historical import) ----------------
  const recentHits: CourseHit[] = (() => { try { return recentlySearched(8).map(hitFromSaved); } catch { return []; } })();
  const quick = q.trim().length < 2 ? recentHits.map((h) => ({ h, fav: false })) : []; // P11 — Recently searched only
  const nineTees = detail?.nines && ninePick.length ? composeNineTees(detail.nines, ninePick).tees : null;
  const teeList: { name: string; rating: number | null; slope: number | null }[] = nineTees ? nineTees.map((t) => ({ name: t.name, rating: null, slope: null })) : (detail?.tees || []);


  return (
    /* MODAL9 — shared Sheet: X / backdrop close the picker without choosing; Escape / Back step from the course
       detail to the list first (nothing is picked until "Use this course"). */
    <Sheet title={detail ? (sheet!.title ? "Confirm course & tees" : "Confirm course") : (sheet!.title || "Select course")}
      className="sheet cp-sheet" bodyClassName="m9-flex m9-agbody" headClassName="ag-head" closeClassName="ag-x"
      onClose={(r) => { if (detail && (r === "escape" || r === "back")) { setDetail(null); return false; } sheet!.onClose(); }}>

        {!detail ? (
          <>
            <div className="ag-search">
              <Search size={17} />
              <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value.slice(0, 60))} placeholder="Search by course name or town" autoCorrect="off" aria-label="Search by course name or town" />
              {q && <button className="ag-clr" onClick={() => setQ("")} aria-label="clear"><X size={15} /></button>}
            </div>
            {err && <div className="ag-hint">{err}</div>}
            {loadingDetail && <div className="ag-hint"><span className="spin xs" /> Loading course…</div>}
            <div className="ag-scroll">
              {quick.length > 0 && (
                <div className="ag-sec">
                  <div className="ag-lbl">Recently searched</div>
                  {quick.map(({ h, fav }) => (
                    <button key={(fav ? "f" : "r") + (h.id || h.name)} className="ag-row" onClick={() => choose(h)}>
                      <span className="ag-av"><RotateCcw size={15} /></span>
                      <span className="ag-nm">{h.name}{h.where ? <em>{h.where}</em> : null}</span>
                      <ChevronRight size={16} className="ag-pl" />
                    </button>
                  ))}
                </div>
              )}
              {q.trim().length >= 2 && (
                <div className="ag-sec">
                  <div className="ag-lbl">{searchState === "loading" ? "Searching…" : "Results"}</div>
                  {results.map((h) => (
                    <button key={h.id} className="ag-row" onClick={() => choose(h)}>
                      <span className="ag-av"><MapPin size={15} /></span>
                      <span className="ag-nm">{h.name}{(h as any).sandbox ? <em className="ag-test">Test course · rounds here never count in your stats</em> : h.where ? <em>{h.where}</em> : null}</span>
                      <ChevronRight size={16} className="ag-pl" />
                    </button>
                  ))}
                  {searchState === "ok" && !results.length && !err && onMap !== "loading" && <div className="ag-hint">No courses found by that name.</div>}
                  {short && !err && <div className="ag-hint" role="status">{SEARCH_SHORT}</div>}
                  {mapAsk}{mapped}
                </div>
              )}
              {q.trim().length >= 2 && !competition && (
                <button className="ag-guest" onClick={useManual}>Use “{q.trim()}” as an unmatched course</button>
              )}
            </div>
          </>
        ) : (
          <div className="ag-scroll">
            <div className="cp-picked">
              <div className="cp-picked-nm">{detail.name}</div>
              {detail.where && <div className="cp-picked-wh">{detail.where}</div>}
            </div>
            {detail.nines && detail.nines.length >= 2 && (
              <div className="cp-group">
                <NineChips nines={detail.nines} pick={ninePick} onToggle={(i) => {
                  const next = toggledPick(ninePick, i); setNinePick(next);
                  const names = composeNineTees(detail.nines!, next).tees.map((t) => t.name);
                  if (!names.includes(tee)) setTee(names[0] || "");
                }} />
              </div>
            )}
            {!detail.nines && baseHoles().length === 18 && (
              <div className="cp-group">
                <div className="ag-lbl">Layout</div>
                <div className="cp-seg">
                  {([["18", "Full 18"], ["front9", "Front 9"], ["back9", "Back 9"]] as const).map(([v, lab]) => (
                    <button key={v} className={layout === v ? "on" : ""} aria-pressed={layout === v} onClick={() => setLayout(v)}>{lab}</button>
                  ))}
                </div>
              </div>
            )}
            {!detail.nines && baseHoles().length === 9 && <div className="cp-group"><div className="ag-lbl">Layout</div><div className="cp-note">9-hole course</div></div>}
            {(teeList.length > 1 || (competition && teeList.length === 1)) && (
              <div className="cp-group">
                <div className="ag-lbl">Tees</div>
                <div className="cp-tees">
                  {teeList.map((t) => { const f = teeFacts(t); const meta = [f.yds ? `${f.yds.toLocaleString()} yds` : null, f.par ? `Par ${f.par}` : null, f.rs].filter(Boolean).join(" · "); return (
                    <button key={t.name} className={tee === t.name ? "on" : ""} aria-pressed={tee === t.name} onClick={() => { setTee(t.name); setCatPick(null); }}>
                      {tee === t.name ? <Check size={14} /> : null}{t.name}{meta ? <em className="cp-tee-meta">{meta}</em> : null}
                    </button>
                  ); })}
                </div>
              </div>
            )}
            {catOpts.length > 0 && (
              <div className="cp-group">
                <div className="ag-lbl">Scorecard for</div>
                <div className="cp-seg" role="group" aria-label="Scorecard category" data-testid="cp-cat">
                  {catOpts.map((o) => <button key={o.value || "base"} className={cat === o.value ? "on" : ""} aria-pressed={cat === o.value} onClick={() => setCatPick(o.value)}>{o.label}</button>)}
                </div>
                <div className="cp-note">This tee's card prints a separate row. Par, stroke index and rating follow the one you choose.</div>
              </div>
            )}
            {/* P3 — data checks. Import: a quiet note on structural problems. Competition: the same plus the
                card-vs-map check for the selected tee, and a block when the card can't be scored. */}
            {detail.qa.issues.some((i) => i.severity === "error") && !competition && (
              <div className="cp-qa warn" role="note">Course data check: {detail.qa.issues.find((i) => i.severity === "error")!.msg}</div>
            )}
            {competition && compBlock() && <div className="cp-qa err" role="alert">{compBlock()}</div>}
            {competition && !compBlock() && (
              <div className={`cp-qa${geoReport && geoReport.flagged ? " warn" : ""}`} role="status">
                {geoState === "loading" && <span><span className="spin xs" /> Checking the card against the course map…</span>}
                {geoState === "none" && <span>No course map to check against — the card will be used as printed.</span>}
                {geoReport && (
                  <>
                    <span className={geoReport.flagged ? "cp-qa-h warn" : "cp-qa-h"}>Map check · {geoReport.summary}</span>
                    {geoReport.holes.filter((h) => h.status === "flag").slice(0, 4).map((h) => (
                      <span key={h.num} className="cp-qa-row">Hole {h.num}: card {h.cardYds} vs map ≈{h.mapYds} — {h.causes[0]}</span>
                    ))}
                    {geoReport.facility.filter((f) => f.severity !== "info" || f.code === "systematic-tee").map((f) => <span key={f.code} className="cp-qa-row">{f.msg}</span>)}
                  </>
                )}
              </div>
            )}
            <div className="cp-foot">
              <button className="ag-cancel" onClick={() => setDetail(null)}>Back</button>
              <button className="ag-done" onClick={confirm} disabled={!!compBlock()}>Use this course</button>
            </div>
          </div>
        )}
    </Sheet>
  );
}

