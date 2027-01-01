// P11-A — scorecard provider conversions (GolfCourseAPI, GolfCore), kept pure so they can be unit-tested with
// realistic provider fixtures. Never estimates or defaults authoritative scoring attributes.
import { validLatLng } from "./geoValid";
import { sameForDisplay, tidyCourseName, townKey, kmApart, CORROBORATE_KM } from "../src/lib/courseAlias";

export function courseName(club: any, course: any): string {
  const a = String(club || "").trim();
  const b = String(course || "").trim();
  if (!a) return b || "Course";
  if (!b) return a;
  const na = a.toLowerCase().replace(/\s+/g, " ");
  const nb = b.toLowerCase().replace(/\s+/g, " ");
  if (na === nb) return a;
  if (nb.includes(na)) return b; // course label already carries the club name
  if (na.includes(nb)) return a; // club label already carries the course name
  return `${a} — ${b}`;
}

// P11-A — GolfCourseAPI course -> GS2 card. Unknown stays unknown: a missing/implausible par is 0, a missing or
// invalid stroke index is 0 (never estimated here, never copied from another tee), yards 0 = unknown. Men's AND
// women's tees are kept (women's renamed "<name> (W)" only when the name collides), each with its own par, SI,
// course rating and slope. The provider gives holes without numbers, so hole N = the N-th entry (documented).
/** Sets total (printed when present, else the known-hole sum), knownTotal, and totalMismatch when every hole yardage is
 *  known and disagrees with the printed total, or yardages are missing. */
export function reconcileTotal(t: any) {
  const ys = (t.holes || []).map((h: any) => Number(h.yards) || 0);
  t.knownTotal = ys.reduce((a: number, y: number) => a + y, 0);
  const complete = ys.length > 0 && ys.every((y: number) => y > 0);
  t.total = t.printedTotal ?? t.knownTotal;
  t.totalMismatch = t.printedTotal != null && complete ? t.printedTotal !== t.knownTotal : false;
  t.yardsComplete = complete;
}
/** A stroke-index row is valid only as a permutation of 1..N; otherwise every SI of that row is unknown (0). */
export function validateSiRow(holes: any[]) {
  const sis = holes.map((h: any) => Number(h.si) || 0); const n = holes.length;
  const ok = n > 0 && sis.every((v: number) => Number.isInteger(v) && v >= 1 && v <= n) && new Set(sis).size === n;
  if (!ok) holes.forEach((h: any) => { h.si = 0; });
  return ok;
}

export function courseToHoles(course: any) {
  const loc = course?.location || {};
  const tees = course?.tees || {};
  const num = (v: any) => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };
  const parOk = (v: any) => { const n = num(v); return Number.isInteger(n) && n >= 3 && n <= 6 ? n : 0; };
  const ydOk = (v: any) => { const n = num(v); return n > 0 && n <= 800 ? Math.round(n) : 0; };
  const mkHoles = (t: any) => {
    const hs = Array.isArray(t?.holes) ? t.holes : [];
    const out = hs.map((h: any, i: number) => ({ num: i + 1, par: parOk(h?.par), yards: ydOk(h?.yardage), si: Number(h?.handicap) || 0 }));
    // A stroke-index row is valid only as a permutation of 1..N (N = 9 or 18); otherwise every SI is unknown.
    validateSiRow(out);
    return out;
  };
  const rating = (v: any) => { const n = num(v); return n >= 25 && n <= 85 ? n : null; };
  const slope = (v: any) => { const n = num(v); return n >= 55 && n <= 155 ? Math.round(n) : null; };
  // P11-6 — the provider's printed course total is a COURSE value (not a hole value): kept as printedTotal and
  // reconciled with the sum of known hole yardages, never silently replaced.
  const totOk = (v: any) => { const n = num(v); return n >= 300 && n <= 9500 ? Math.round(n) : null; };
  const mk = (t: any, gender: "M" | "F") => ({ name: String(t?.tee_name || "Tee").slice(0, 40), gender, total: 0, printedTotal: totOk(t?.total_yards),
    rating: rating(t?.course_rating), slope: slope(t?.slope_rating), holes: mkHoles(t) });
  const male = (Array.isArray(tees.male) ? tees.male : []).map((t: any) => mk(t, "M"));
  const female = (Array.isArray(tees.female) ? tees.female : []).map((t: any) => mk(t, "F"));
  const names = new Set(male.map((t: any) => t.name));
  for (const t of female) if (names.has(t.name)) t.name = `${t.name} (W)`;
  const teeData = [...male, ...female].filter((t: any) => t.holes.length);
  for (const t of teeData) reconcileTotal(t);
  // Default tee: the middle men's tee by length (else the middle tee overall). Unknown values stay unknown.
  const pool = male.filter((t: any) => t.holes.length).length ? teeData.filter((t: any) => t.gender === "M") : teeData;
  const sorted = [...pool].sort((a: any, b: any) => b.total - a.total);
  const def = sorted[Math.floor(sorted.length / 2)] || teeData[0] || null;
  const holes = def ? def.holes.map((h: any) => ({ ...h })) : [];
  return {
    name: courseName(course?.club_name, course?.course_name),
    where: [loc.city, loc.state].filter(Boolean).join(", "),
    lat: validLatLng(loc.latitude, loc.longitude)?.lat ?? null, lng: validLatLng(loc.latitude, loc.longitude)?.lng ?? null,
    holes, tees: teeData, defaultTee: def ? def.name : "", rating: def?.rating ?? null, slope: def?.slope ?? null,
    siEstimated: false, siMissing: holes.length > 0 && holes.every((h: any) => !h.si), parMissing: holes.filter((h: any) => !h.par).map((h: any) => h.num),
  };
}

// Map a GolfCore course detail into the GSS course shape (same as courseToHoles). GolfCore gives the
// stroke index from its own database, so SI is authoritative here — no OCR, no estimate. No geometry.
// P11-A — every layout is kept: with more than one layout each tee is labelled "<layout> · <tee>" and carries its
// layout's own per-hole par/SI, so distinct layouts stay selectable (previously layouts[0] silently won).
export function gcToHoles(gc: any) {
  const where = [gc?.city, gc?.region].filter(Boolean).join(", ");
  const ll = validLatLng(gc?.lat, gc?.lng);
  const base = { name: gc?.name || "Course", where, lat: ll?.lat ?? null, lng: ll?.lng ?? null, holes: [] as any[], tees: [] as any[], defaultTee: "", siEstimated: false, rating: null as number | null, slope: null as number | null, source: "golfcore", sourceUrl: gc?.url || gc?.app_url || null, layouts: [] as string[] };
  const layouts: any[] = Array.isArray(gc?.layouts) ? gc.layouts.filter((l: any) => l && typeof l === "object") : [];
  if (!layouts.length) return base;
  const parOk = (v: any) => { const n = Number(v); return Number.isInteger(n) && n >= 3 && n <= 6 ? n : 0; };
  const ydOk = (v: any) => { const n = Number(v); return n > 0 && n <= 800 ? Math.round(n) : 0; };
  const multi = layouts.length > 1;
  const allTees: any[] = []; const firstRef: { ref: Record<number, { par: number; si: number }> } = { ref: {} };
  layouts.forEach((layout: any, li: number) => {
    const lname = String(layout.name || `Layout ${li + 1}`).slice(0, 40);
    const ref: Record<number, { par: number; si: number }> = {};
    (layout.holes || []).forEach((h: any) => { const pos = Number(h.position); if (Number.isInteger(pos) && pos >= 1 && pos <= 27) ref[pos] = { par: parOk(h.par), si: Number(h.stroke_index) || 0 }; });
    if (li === 0) firstRef.ref = ref;
    const mkHoles = (t: any) => (Array.isArray(t.holes) ? t.holes : []).map((h: any) => { const pos = Number(h.position) || 0; const r = ref[pos] || ({} as any); return { num: pos, par: parOk(h.par) || r.par || 0, yards: ydOk(h.yards), si: Number(h.stroke_index) || r.si || 0 }; }).filter((h: any) => h.num >= 1);
    for (const t of (Array.isArray(layout.tees) ? layout.tees : [])) {
      const holes = mkHoles(t); if (!holes.length) continue;
      // P11-6 — duplicate / non-positive hole positions make the tee unusable; SI validated like GolfCourseAPI.
      const nums = holes.map((h: any) => h.num); if (new Set(nums).size !== nums.length) continue;
      validateSiRow(holes);
      const pt = Number(t.yards); const tee: any = { name: (multi ? `${lname} · ` : "") + String(t.name || "Tee").slice(0, 40), layout: lname, printedTotal: pt >= 300 && pt <= 9500 ? Math.round(pt) : null,
        rating: Number(t.rating) >= 25 && Number(t.rating) <= 85 ? Number(t.rating) : null, slope: Number(t.slope) >= 55 && Number(t.slope) <= 155 ? Math.round(Number(t.slope)) : null, gender: t.gender || null, holes };
      reconcileTotal(tee); allTees.push(tee);
    }
  });
  const firstLayout = String(layouts[0].name || "Layout 1").slice(0, 40);
  const pool = allTees.filter((t) => t.layout === firstLayout);
  const sorted = [...(pool.length ? pool : allTees)].sort((a, b) => b.total - a.total);
  const def = sorted[Math.floor(sorted.length / 2)] || allTees[0] || null;
  let holes = def ? def.holes.map((h: any) => ({ ...h })) : [];
  const ref = firstRef.ref;
  if (!holes.length && Object.keys(ref).length) holes = Object.keys(ref).map(Number).sort((a, b) => a - b).map((pos) => ({ num: pos, par: ref[pos].par, yards: 0, si: ref[pos].si }));
  if (holes.length && !holes.every((h: any) => Number(h.si) >= 1)) validateSiRow(holes);
  return { ...base, holes, tees: allTees, defaultTee: def ? def.name : "", rating: def?.rating ?? null, slope: def?.slope ?? null, layouts: layouts.map((l: any, i: number) => String(l.name || `Layout ${i + 1}`).slice(0, 40)) };
}


// P11-B — merge search results from the catalog (saved), GolfCore and GolfCourseAPI into one list.
/** The listing names a facility GS2 holds with all its nines, and after it nothing but names of those nines. */
function nineOf(p: any, c: any): boolean {
  if (!Array.isArray(p.nines) || p.nines.length < 2) return false; const cut = String(c.name).split(/\s+[\u2014\u2013-]\s+/); if (cut.length !== 2) return false;
  const has = new Set(p.nines.map((x: string) => x.toLowerCase())), said = cut[1].toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && !["course", "nine", "nines", "and"].includes(w));
  return said.length > 0 && said.length <= 3 && said.every((w) => has.has(w)) && sameForDisplay(p, { ...c, name: cut[0] });
}
export function poolListings(saved: any[], gc: any[], online: any[]): any[] {
  const norm = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  // Pool all sources (saved first, then GolfCore, then GolfCourseAPI, so a banked card wins a tie).
  // P11-B — an exact duplicate is the same NAME in the same TOWN (a name alone never hides a course in another
  // town/state/country). Alias spellings collapse only with corroborating evidence (sameForDisplay: same known
  // town without conflicting coordinates, or coordinates within 3 km); the hidden listing is kept in `aliases`.
  const pool: any[] = [];
  const qual = (x: any) => (x.verified ? 2 : x.saved ? (typeof x.confidence === "number" ? x.confidence : 0.5) : 0.5);
  // Two listings from the SAME source with different ids are distinct in that source (e.g. two layouts, or two
  // same-named courses): never collapsed. Collapsing is only across sources.
  const tagged = [...saved.map((c: any) => ({ c, src: "saved" })), ...gc.map((c: any) => ({ c, src: "gc" })), ...online.map((c: any) => ({ c, src: "gca" }))];
  const srcOf = new Map<any, string>();
  for (const { c: c0, src } of tagged) {
    if (!norm(c0.name)) continue;
    const nm = tidyCourseName(c0.name), c = nm === c0.name ? c0 : { ...c0, name: nm };
    // Same PROVIDER, different ids = distinct there (layouts / namesakes). Two saved catalog records may be shown as one
    // (display only, both kept as aliases) when the alias evidence below holds; they stay separate records.
    const other = (p: any) => !(src !== "saved" && srcOf.get(p) === src && String(p.id) !== String(c.id));
    const exact = pool.findIndex((p) => other(p) && norm(p.name) === norm(c.name) && townKey(p.where) === townKey(c.where) && (kmApart(p, c) == null || (kmApart(p, c) as number) <= CORROBORATE_KM));
    // GS2 holds this very listing already, or the listing is one or two of the nines of a course GS2 holds whole ("Mascoutin — Blue/Red")
    const PV: Record<string, string> = { gc: "golfcore", gca: "gca" }, held = src === "saved" ? -1 : pool.findIndex((p) => srcOf.get(p) === "saved" && ((p.ext?.[PV[src]] != null && p.ext[PV[src]] === String(c.id).replace(/^gc_/, "")) || nineOf(p, c)));
    const dup = held >= 0 ? held : exact >= 0 ? exact : pool.findIndex((p) => other(p) && sameForDisplay(p, c));
    if (dup >= 0) {
      const p = pool[dup];
      if (held < 0 && qual(c) > qual(p)) { const n = { ...c, aliases: [...(p.aliases || []), { id: p.id, name: p.name }] }; srcOf.set(n, src); pool[dup] = n; }
      else p.aliases = [...(p.aliases || []), { id: c.id, name: c.name }];
      continue;
    }
    srcOf.set(c, src); pool.push(c);
  }
  return pool.map(({ ext: _e, nines: _n, ...c }: any) => c);
}
