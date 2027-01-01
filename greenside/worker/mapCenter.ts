// P12 round 3 — the MAPPING CENTER: the server's own queue of course-data problems.
//
// Principle: a golfer is never asked to repair course geometry. Wherever the server already computes what is wrong with
// a course's map (a hole-map load for a golfer, the round-creation warm-up, an administrator's publish / edit / verify /
// scorecard correction / conflict resolution, the geometry check), it files that as a persistent review task for the
// administrators. This module is the whole of it:
//   - buildReport(): PURE. Turns the facts already in hand (the map as served, the catalog's scorecard state, the
//     structural evidence) into a compact report. No request, no storage.
//   - mapCenterDO(): the storage side, run INSIDE the existing global CourseCatalog object (tables created with
//     CREATE TABLE IF NOT EXISTS; no new object class, no migration, no scheduler).
//
// Rules (each has a test in worker/p12r3_mapcenter_test.mjs):
//   1. ONE task per canonical course id + layout + hole + issue code. A repeated detection updates that task: the
//      frequency counter, the last-seen time and the number of distinct days it was seen. Nothing about a golfer is
//      stored: demand is "requests that met a problem at this course, per UTC day", kept 35 days.
//   2. Only catalog courses. A report without a canonical catalog id is never sent here; a report whose id the catalog
//      does not hold, that is merged away, archived, or is the sandbox test course, is refused. An uncatalogued (typed)
//      course therefore creates no task at all: it only moves the existing daily "nothing mapped there" counter.
//   3. A provider outage is not missing geometry. "No source could be reached" files (at most) one `provider-outage`
//      task for the course, retried with backoff a bounded number of times, and it clears itself as soon as any later
//      load of that course gets an answer. It never creates, changes or resolves a geometry task.
//   4. A task resolves by itself only on POSITIVE evidence that the issue is gone (see `gone()`): the facts needed to
//      detect it were available in the later report and it was not detected. If it is detected again the same task
//      re-opens and its history is kept.
//   5. Bounded: a hard cap on active tasks, a cap per course, a cap on tasks created per hour, a retention window and a
//      count cap for resolved tasks, and a bounded history per task. A cap that is hit is recorded and shown.
//   6. Every state change is written to the task's history with actor, time and reason; an administrator's change is
//      also written to the catalog's audit trail (mapaudit).
import { mapIssues, wholeCourseMap, identityFor, structuralEvidence, structSummary, structuralHolds, geoSigOf, type CardHole } from "../src/lib/holeAssoc";

export type McSeverity = "block" | "review" | "info";
export type McIssue = { code: string; severity: McSeverity; hole: number; detail: string };
export type McBasis = {
  /** a map with holes was in hand */ map: boolean;
  /** the map service left out part of a lake or river: what was in doubt may still be */ partial?: boolean;
  /** no geometry source could be reached (says nothing about the course) */ outage: boolean;
  /** the provider answered and has no golf holes here */ none: boolean;
  /** the authoritative scorecard judged the map hole by hole */ card: boolean;
  cardState: string | null; verified: boolean;
  /** WCA — the map in hand is verified by a person or POSITIVELY validated by the authoritative scorecard (optional: a report from an earlier build does not carry it and never closes a `map-unvalidated` task) */ validated?: boolean;
  /** hole numbers present in the map (repeats kept) */ refs: number[];
};
/** GAP1(d) — what a report (and so a task) was judged against: the scorecard revision (`cardRevOf`, every tee's rows) and
 *  the geometry signature (`geoSigOf`) of the map in hand. null = there was none (no scorecard / no map). */
export type McRev = { cardRev: string | null; geoSig: string | null };
export type McReport = { cid: string; layout: string | null; src: "golfer" | "warm" | "admin" | "system" | "display"; basis: McBasis; issues: McIssue[]; rev?: McRev };

/** Issue codes that become a task. Context-only codes (unbanked, validation-stale, layout-unvalidated,
 *  verified-conflict-resolved, card-not-authoritative) do not: none of them is a correction an administrator can make
 *  in the mapping workspace, and the last one would file a task for every golfer-created course. */
export const MC_CODES = new Set(["map-missing", "provider-outage", "card-absent", "card-incomplete", "card-par-doubt", "hole-missing", "hole-unnumbered", "tee-missing", "green-missing", "hole-fails-card", "duplicate-number", "ambiguous-build", "course-mismatch", "map-unvalidated", "numbering-suggestion", "verified-conflict", "routing-break", "hole-outside", "reversed-suspect", "shape-doubt", "swap-suspect", "shift-suspect", "loop-unassigned", "pin-suggestion", "location-missing", "card-conflict", "identity-duplicate", "provider-failing", "edit-check", "location-state", "report-map", "report-card"]);
/** Codes whose tasks are kept from the catalog's own records (mcDirect), not from a map report: a report neither files
 *  nor resolves them. `pin-suggestion`: a golfer's pin waiting for review is an outstanding correction.
 *  `location-missing`: golfers start rounds at a catalog course that has no saved location, so no map can be asked for
 *  (filed from round creation, op `nolocation`; closed when the catalog record has a location). */
export const MC_DIRECT = new Set(["pin-suggestion", "location-missing", "card-conflict", "identity-duplicate", "provider-failing", "edit-check", "location-state", "report-map", "report-card"]); // report-*: golfers and staff said so (worker/issues.ts)
// P12F — three more catalog-held codes (same rule: kept equal to what the catalog holds, closed only when it no longer holds it):
//   card-conflict       the scorecard on record is flagged (a scan / import disagreed with it, or it is structurally
//                       broken): conflicting scorecards. Closed when the record carries no flag.
//   identity-duplicate  the catalog holds an unresolved identity conflict for this course, or another live record with
//                       the same name on the same ground: a duplicate or ambiguous identity. Closed when neither is left.
//   location-state      P15: the saved position is not in the state the address names (a namesake's position). Closed when it is.
//   provider-failing    the map provider stayed unreachable for this course through the whole automatic retry budget:
//                       a persistent failure a person should look at (filed from the outage task; closed with it).
const SEV_W: Record<string, number> = { block: 3, review: 2, info: 1 };

/** PURE: what is wrong with this course's map, from facts already computed. `map` is the hole-map answer (or the saved
 *  map); `card` the catalog's authoritative scorecard rows or null. */
export function buildReport(i: { cid: string; layout: string | null; src: McReport["src"]; map: any | null; card: CardHole[] | null; cardState?: string | null; verified?: boolean; resolved?: number[]; stamp?: any; cardRev?: string | null; idKey?: string | null }): McReport {
  const r = buildReport0(i); const m = i.map;
  let geoSig: string | null = null; try { geoSig = m && m.available && Array.isArray(m.holes) && m.holes.length ? geoSigOf(m.holes) : null; } catch { geoSig = null; }
  r.rev = { cardRev: revTxt(i.cardRev), geoSig: revTxt(geoSig) };
  return r;
}
const revTxt = (v: any): string | null => (typeof v === "string" && /^[A-Za-z0-9~_.:+-]{1,64}$/.test(v) ? v : null);
function buildReport0(i: { cid: string; layout: string | null; src: McReport["src"]; map: any | null; card: CardHole[] | null; cardState?: string | null; verified?: boolean; resolved?: number[]; stamp?: any; cardRev?: string | null; idKey?: string | null }): McReport {
  const m = i.map, avail = !!(m && m.available && Array.isArray(m.holes) && m.holes.length);
  const outage = !avail && !!m && m.reason === "provider-unavailable";
  const none = !avail && !!m && m.reason === "no-geometry";
  const cs = (["authoritative", "not-authoritative", "absent", "layout"] as const).find((x) => x === i.cardState) || null;
  const card = (cs === "authoritative" || cs === "not-authoritative") && Array.isArray(i.card) && i.card.length >= 3 ? i.card : null;
  const refs: number[] = avail ? m.holes.map((h: any) => Number(h?.ref)).filter((n: number) => Number.isInteger(n) && n >= 1 && n <= 99).slice(0, 80) : [];
  const basis: McBasis = { map: avail, outage, none, card: avail && !!card, cardState: cs, verified: !!i.verified, refs, ...(avail && m.partial ? { partial: true } : {}) };
  const out: McIssue[] = []; const seen = new Set<string>();
  const add = (code: string, severity: McSeverity, detail: string, hole?: number | null) => { const h = Number.isInteger(Number(hole)) && Number(hole) >= 1 && Number(hole) <= 99 ? Number(hole) : 0; const k = `${code}|${h}`; if (seen.has(k) || !MC_CODES.has(code) || out.length >= 120) return; seen.add(k); out.push({ code, severity, hole: h, detail: String(detail || "").slice(0, 240) }); };
  if (outage) { add("provider-outage", "info", "no geometry source could be reached; this says nothing about the course"); return { cid: i.cid, layout: i.layout || null, src: i.src, basis, issues: out }; }
  // Scorecard-level and map-level issues: the one description shared with the admin workspace (mapIssues).
  // Several loops are mapped on this ground and nothing says which one this course (or each nine of this layout) plays:
  // ONE task, whose correction is the nine-to-loop assignment in the workspace. It stands for the "blended build" the
  // same unresolved choice produces (the first hole of each number), which would only repeat it.
  const amb = avail && !i.verified && m.ambiguous && typeof m.ambiguous === "object" ? m.ambiguous : null;
  const loopTask = !!(amb && amb.loopChoice === true && Array.isArray(m.loops) && m.loops.length > 1);
  if (loopTask) add("loop-unassigned", "block", `${m.loops.length} loops are mapped on this ground (${m.loops.slice(0, 6).map((l: any) => String(l?.label || l?.key || "?").slice(0, 24)).join(", ")}) and none is assigned to ${i.layout ? "each nine of this selection" : "this course"}${amb.why ? `: ${String(amb.why).slice(0, 110)}` : ""}`);
  const raw = cs ? mapIssues({ map: avail ? m : null, card, cardState: cs, verified: !!i.verified, resolved: i.resolved || [], stamp: i.stamp, banked: true, idKey: i.idKey ?? null, cardRev: i.cardRev ?? null }) : [];
  for (const x of raw) {
    if (x.code === "map-missing") { if (none) add("map-missing", "review", m.detail === "no-holes-mapped" ? `OpenStreetMap has the course${m.osmName ? ` (${String(m.osmName).slice(0, 60)})` : ""} but no holes drawn in it` : "OpenStreetMap has no golf holes mapped here"); continue; } // an unknown "no map" is not evidence of anything
    // On a VERIFIED map a contradicted hole is one task, `verified-conflict` (it closes when an administrator corrects the
    // map or the scorecard, or resolves the conflict); the per-hole comparison codes would only repeat it.
    if (i.verified && (x.code === "hole-fails-card" || x.code === "duplicate-number")) continue;
    if (loopTask && x.code === "ambiguous-build") continue;
    add(x.code, x.severity, x.detail, x.hole);
  }
  basis.validated = avail && (!!i.verified || ((!!card || wholeCourseMap(m, identityFor(m, i.idKey ?? null))) && !loopTask && !raw.some((x) => x.code === "course-mismatch" || x.code === "map-unvalidated" || x.code === "ambiguous-build")));
  // Structural evidence (card or no card). A person verified a verified map: its routing is not second-guessed.
  if (avail && !i.verified) {
    let s: any = null, se: any = null; try { se = structuralEvidence(m); s = m.struct && typeof m.struct === "object" ? m.struct : structSummary(se); } catch { s = null; }
    // Structural HOLDS (structuralHolds: measured well outside the boundary, or reversed with no green of its own fixing
    // the direction): the golfer is shown no distances on that hole, so its task blocks. Same code as the suspicion,
    // so one hole and one problem is still one task.
    try { for (const h of se ? structuralHolds(se) : []) add(h.why === "outside" ? "hole-outside" : "reversed-suspect", "block", `distances are withheld on this hole: ${h.detail}`, h.num); } catch { /* the report below still lists them */ }
    if (s) {
      const arr = (v: any): number[] => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n >= 1) : []);
      for (const h of arr(s.breaks)) add("routing-break", "review", `the green of hole ${h} is far from the tee of hole ${h + 1}: these may not be consecutive holes`, h);
      for (const h of arr(s.outside)) add("hole-outside", "review", "this hole lies outside the course boundary", h);
      for (const h of arr(s.reversed)) add("reversed-suspect", "review", "this hole fits its neighbours better with tee and green exchanged", h);
      for (const p of Array.isArray(s.swapped) ? s.swapped : []) if (Array.isArray(p) && p.length === 2) add("swap-suspect", "review", `holes ${p[0]} and ${p[1]} fit the routing better with their numbers exchanged`, Number(p[0]));
      if (s.shift != null && Number.isFinite(Number(s.shift))) add("shift-suspect", "review", `the numbering looks shifted by ${Number(s.shift)} (hole ${Number(s.shift) + 1} looks like the first hole)`);
      if (!card) { // with a scorecard these two come from the hole-by-hole comparison above
        for (const h of arr(s.dup)) add("duplicate-number", "review", "this hole number is mapped more than once", h);
        for (const h of arr(s.missing)) add("hole-missing", "review", "no mapped hole carries this number", h);
      }
    }
  }
  return { cid: i.cid, layout: i.layout || null, src: i.src, basis, issues: out };
}

/** Positive evidence that an open task's issue is gone, given a later report in which it was NOT detected.
 *  Returns the reason to record, or null (= keep the task open: the report could not have detected it). */
export function gone(code: string, hole: number, b: McBasis): string | null {
  const has = hole > 0 ? b.refs.filter((r) => r === hole).length : 0;
  switch (code) {
    case "provider-outage": return b.outage ? null : "a geometry source answered";
    case "map-missing": return b.map ? "the course now has mapped holes" : null;
    case "card-absent": return b.cardState && b.cardState !== "absent" ? "the course now has a scorecard" : null;
    case "card-incomplete": return b.cardState === "authoritative" && (!b.map || b.card) ? "the scorecard is now complete" : null;
    case "card-par-doubt": return b.card ? "the scorecard's par now agrees with its yardage and with the map" : null;
    case "hole-missing": return b.map && has >= 1 ? "the hole is now mapped" : null;
    case "duplicate-number": return b.map && has === 1 ? "the hole number is now mapped once" : null;
    case "tee-missing": case "green-missing": return b.map && has >= 1 ? "the hole now has it mapped" : null;
    case "hole-fails-card": case "verified-conflict": return b.map && b.card && has >= 1 ? "the hole now agrees with the scorecard (or the conflict was resolved)" : null;
    case "map-unvalidated": return b.map && b.validated === true ? (b.verified ? "the map was verified by a person" : "the map is now positively validated against the scorecard") : null;
    case "course-mismatch": case "numbering-suggestion": return b.map && b.card ? "the map now fits the scorecard" : null;
    case "loop-unassigned": return b.map ? (b.verified ? "the map was verified by a person" : "the loop this course plays is now identified") : null;
    case "ambiguous-build": case "hole-unnumbered": return b.map ? "no longer detected in the map" : null;
    case "shape-doubt": return b.map && has > 0 && !b.partial ? "every shape mapped on the hole can be trusted now" : null;
    case "routing-break": case "hole-outside": case "reversed-suspect": case "swap-suspect": case "shift-suspect": return b.map ? (b.verified ? "the map was verified by a person" : "no longer detected in the map") : null;
    default: return null;
  }
}

// ---- storage (inside the CourseCatalog object) ------------------------------------------------------------------
type Sql = { exec: (q: string, ...a: any[]) => { toArray: () => any[] } };
export type McCourse = { id: string; name: string; where: string; ok: boolean };
export type McHost = {
  /** the catalog record a report may file against: canonical, not merged, not archived, not the sandbox test course */
  course: (cid: string) => McCourse | null;
  /** P16: the holes of its scorecard, in order, with the names of its nines (absent = not asked) */
  card?: (cid: string) => { num: number; nine: string }[];
  /** whether the catalog record has a saved location (absent = not asked) */
  located?: (cid: string) => boolean;
  /** P12F — whether the catalog holds an AUTHORITATIVE scorecard record for this id (absent = not asked) */
  authoritative?: (cid: string) => boolean;
  onRecord?: (name: any, where: any, lat: any, lng: any) => boolean;
  /** GAP1(d) — the scorecard revision and stored-map geometry signature the catalog holds NOW for a course + layout */
  rev?: (cid: string, layout: string) => McRev;
  env: any;
};
const DAY = 86400000;
const lim = (env: any, k: string, d: number, lo: number, hi: number) => { const v = Number(env?.[k]); return Number.isFinite(v) && v >= lo ? Math.min(hi, Math.floor(v)) : d; };
export const mcLimits = (env: any) => ({
  maxActive: lim(env, "MC_MAX_ACTIVE", 5000, 1, 50000),        // every course together
  perCourse: lim(env, "MC_MAX_PER_COURSE", 80, 1, 500),        // one course (all layouts)
  newPerHour: lim(env, "MC_NEW_PER_HOUR", 400, 1, 20000),      // tasks created per hour, every course together
  keepResolved: lim(env, "MC_KEEP_RESOLVED", 2000, 1, 20000),  // resolved / dismissed tasks kept
  resolvedDays: lim(env, "MC_RESOLVED_DAYS", 90, 1, 730),      // ... and for how long
  maxRetry: lim(env, "MC_MAX_RETRY", 6, 0, 20),                // automatic re-asks of an unreachable provider, per outage
  retryBaseS: lim(env, "MC_RETRY_BASE_S", 300, 1, 86400),      // first wait; doubles each time, at most 6 hours
  manualCooldownS: lim(env, "MC_MANUAL_COOLDOWN_S", 20, 0, 3600), // an administrator's "Check again now", per task
});
const HIST_KEEP = 40, DEMAND_DAYS = 35, DEMAND_WINDOW = 14;
export function mcInit(sql: Sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS mc_task (id INTEGER PRIMARY KEY AUTOINCREMENT, cid TEXT NOT NULL, layout TEXT NOT NULL DEFAULT '', hole INTEGER NOT NULL DEFAULT 0, code TEXT NOT NULL,
    severity TEXT, detail TEXT, status TEXT NOT NULL DEFAULT 'open', assignee TEXT, first_at INTEGER, last_at INTEGER, n INTEGER DEFAULT 0, days INTEGER DEFAULT 0, last_day TEXT,
    resolved_at INTEGER, resolved_by TEXT, resolution TEXT, reopened INTEGER DEFAULT 0, retry_n INTEGER DEFAULT 0, retry_at INTEGER, src TEXT, UNIQUE (cid, layout, hole, code))`);
  try { sql.exec("CREATE INDEX IF NOT EXISTS mc_task_status ON mc_task (status, cid)"); } catch { /* */ }
  sql.exec("CREATE TABLE IF NOT EXISTS mc_log (id INTEGER PRIMARY KEY AUTOINCREMENT, task INTEGER NOT NULL, at INTEGER, by_txt TEXT, op TEXT, reason TEXT)");
  // GAP1(d) — identity model: what each task was raised against, last seen against and closed against, and the same
  // pair on every history entry (add-column-if-missing; rows written by an earlier build keep NULL = "not recorded").
  for (const c of ["card_rev TEXT", "geo_sig TEXT", "last_card_rev TEXT", "last_geo_sig TEXT", "resolved_card_rev TEXT", "resolved_geo_sig TEXT", "rev_at INTEGER"]) { try { sql.exec(`ALTER TABLE mc_task ADD COLUMN ${c}`); } catch { /* present */ } }
  for (const c of ["card_rev TEXT", "geo_sig TEXT", "rev INTEGER DEFAULT 0"]) { try { sql.exec(`ALTER TABLE mc_log ADD COLUMN ${c}`); } catch { /* present */ } }
  try { sql.exec("CREATE INDEX IF NOT EXISTS mc_log_task ON mc_log (task, id)"); } catch { /* */ }
  sql.exec("CREATE TABLE IF NOT EXISTS mc_demand (cid TEXT NOT NULL, day TEXT NOT NULL, n INTEGER DEFAULT 0, PRIMARY KEY (cid, day))");
  sql.exec("CREATE TABLE IF NOT EXISTS mc_meta (k TEXT PRIMARY KEY, v TEXT)");
  // P12F — demand for courses golfers play that the catalog has no authoritative record of (typed / golfer-created).
  // One row per course name + place cell; a count, distinct days, first / last seen. No golfer identity. Bounded.
  sql.exec("CREATE TABLE IF NOT EXISTS mc_missing (k TEXT PRIMARY KEY, name TEXT, where_txt TEXT, lat REAL, lng REAL, cid TEXT, first_at INTEGER, last_at INTEGER, n INTEGER DEFAULT 0, days INTEGER DEFAULT 0, last_day TEXT)");
  try { sql.exec("ALTER TABLE mc_missing ADD COLUMN why TEXT"); } catch { /* present */ }
}
// ---- P12F: courses golfers play that are not (authoritatively) in the catalog -------------------------------------
const nameKey = (v: any) => String(v ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").slice(0, 60);
const cleanTxt = (v: any, n: number) => String(v ?? "").normalize("NFKC").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
/** The dedupe key of a missing course: its name (letters and digits, any script) and the ~5 km cell it was played in
 *  (or, with no position, its town as typed). The same course typed with other spacing or case is the same row. */
export function missingKey(name: any, where: any, lat: any, lng: any): string | null {
  const nk = nameKey(name); if (nk.length < 3) return null;
  const la = Number(lat), ln = Number(lng);
  const place = lat != null && lng != null && Number.isFinite(la) && Number.isFinite(ln) && !(la === 0 && ln === 0) ? `${(Math.round(la * 20) / 20).toFixed(2)},${(Math.round(ln * 20) / 20).toFixed(2)}` : `w:${nameKey(where).slice(0, 30)}`;
  return `${nk}@${place}`;
}
/** Count one production round started at a course with no authoritative catalog record. Bounded: at most
 *  MC_MAX_MISSING rows (default 500); when full, rows nobody has met for 35 days leave first, and if it is still full the
 *  new course is not recorded (the cap is recorded and shown). Returns what happened. `seen`: a golfer opened the course from the map and its card
 *  could not be confirmed there (`why`); it is listed and not counted as a round. */
export function mcMissing(sql: Sql, env: any, i: { name: any; where?: any; lat?: any; lng?: any; cid?: any; seen?: any; why?: any }, now = Date.now()): any {
  const name = cleanTxt(i.name, 80), k = missingKey(name, i.where, i.lat, i.lng); if (!k) return { ok: false, error: "no-name" };
  const day = dayOf(now), max = lim(env, "MC_MAX_MISSING", 500, 1, 5000);
  const r = one(sql, "SELECT k,last_day FROM mc_missing WHERE k = ?", k);
  const cid = typeof i.cid === "string" && /^c_[A-Za-z0-9-]{4,40}$/.test(i.cid) ? i.cid : null, why = cleanTxt(i.why, 200) || null, add = i.seen === true ? 0 : 1;
  if (r && !add) { sql.exec("UPDATE mc_missing SET why = COALESCE(?, why), last_at = ? WHERE k = ?", why, now, k); return { ok: true, created: 0, updated: 1 }; }
  if (r) { sql.exec("UPDATE mc_missing SET n = n + 1, days = days + ?, last_day = ?, last_at = ?, cid = COALESCE(?, cid) WHERE k = ?", r.last_day === day ? 0 : 1, day, now, cid, k); return { ok: true, created: 0, updated: 1 }; }
  if (cnt(sql, "SELECT COUNT(*) AS c FROM mc_missing") >= max) sql.exec("DELETE FROM mc_missing WHERE last_at < ?", now - DEMAND_DAYS * DAY);
  if (cnt(sql, "SELECT COUNT(*) AS c FROM mc_missing") >= max) { capHit(sql, "missing", now, cid || ""); return { ok: true, created: 0, updated: 0, capped: 1 }; }
  const la = Number(i.lat), ln = Number(i.lng), pos = i.lat != null && i.lng != null && Number.isFinite(la) && Number.isFinite(ln) && !(la === 0 && ln === 0);
  sql.exec("INSERT INTO mc_missing (k,name,where_txt,lat,lng,cid,first_at,last_at,n,days,last_day,why) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", k, name, cleanTxt(i.where, 80), pos ? Math.round(la * 1000) / 1000 : null, pos ? Math.round(ln * 1000) / 1000 : null, cid, now, now, add, add, add ? day : null, why);
  return { ok: true, created: 1, updated: 0 };
}
/** P12F — a provider outage that outlived its whole automatic retry budget is a persistent failure: one
 *  `provider-failing` task for the course + layout (review severity, so it is in the working queue). It closes when the
 *  outage task does. */
function outageEscalate(sql: Sql, host: McHost, cid: string, layout: string, now: number) {
  const L = mcLimits(host.env);
  const o = one(sql, `SELECT retry_n FROM mc_task WHERE cid = ? AND layout = ? AND hole = 0 AND code = 'provider-outage' AND ${ACTIVE}`, cid, layout);
  const f = one(sql, "SELECT * FROM mc_task WHERE cid = ? AND layout = ? AND hole = 0 AND code = 'provider-failing'", cid, layout);
  const failing = !!o && L.maxRetry > 0 && (Number(o.retry_n) || 0) >= L.maxRetry;
  if (failing) {
    const detail = `the map provider could not be reached for this course on ${Number(o.retry_n)} automatic checks in a row; no further automatic check will be made. Check the course's location and name in the catalog, or ask again by hand.`;
    if (!f) { if (cnt(sql, `SELECT COUNT(*) AS c FROM mc_task WHERE ${ACTIVE}`) >= L.maxActive) { capHit(sql, "total", now, cid); return; }
      sql.exec("INSERT INTO mc_task (cid,layout,hole,code,severity,detail,status,first_at,last_at,n,days,retry_n,src) VALUES (?,?,0,'provider-failing','review',?,'open',?,?,0,0,0,'system')", cid, layout, detail, now, now);
      log(sql, Number(one(sql, "SELECT id FROM mc_task WHERE cid = ? AND layout = ? AND hole = 0 AND code = 'provider-failing'", cid, layout)?.id), now, "system", "detected", detail); }
    else if (f.status === "resolved" || (f.status === "dismissed" && f.resolved_by === "system")) { sql.exec("UPDATE mc_task SET status = 'open', last_at = ?, detail = ?, reopened = reopened + 1, resolved_at = NULL, resolved_by = NULL, resolution = NULL WHERE id = ?", now, detail, f.id); log(sql, f.id, now, "system", "reopened", `detected again: ${detail}`); }
  } else if (!o && f && (f.status === "open" || f.status === "in-progress")) {
    sql.exec("UPDATE mc_task SET status = 'resolved', resolved_at = ?, resolved_by = 'system', resolution = ? WHERE id = ?", now, "Checked again automatically: a geometry source answered.", f.id); log(sql, f.id, now, "system", "auto-resolved", "a geometry source answered");
  }
}
const ACTIVE = "status IN ('open','in-progress')";
const one = (sql: Sql, q: string, ...a: any[]): any => sql.exec(q, ...a).toArray()[0] || null;
const cnt = (sql: Sql, q: string, ...a: any[]): number => Number(one(sql, q, ...a)?.c) || 0;
const metaGet = (sql: Sql, k: string): any => { try { const r = one(sql, "SELECT v FROM mc_meta WHERE k = ?", k); return r ? JSON.parse(r.v) : null; } catch { return null; } };
const metaSet = (sql: Sql, k: string, v: any) => { sql.exec("INSERT INTO mc_meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, JSON.stringify(v)); };
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
// GAP1(d) — the revision context of the operation in progress. Every Mapping Center write is synchronous inside one
// Durable Object call, so the operation sets the lookup once (withRev) and every history entry written under it records
// the pair; the task row itself takes it when it is raised / re-raised (card_rev, geo_sig) or closed (resolved_*).
let REV_OF: ((cid: string, layout: string) => McRev | null) | null = null;
function withRev<T>(of: (cid: string, layout: string) => McRev | null, fn: () => T): T { const prev = REV_OF; REV_OF = of; try { return fn(); } finally { REV_OF = prev; } }
const RAISES = new Set(["detected", "reopened"]), CLOSES = new Set(["auto-resolved", "resolved", "dismissed"]);
function log(sql: Sql, task: number, at: number, by: string, op: string, reason: string) {
  let rev: McRev | null = null;
  if (REV_OF) { try { const t = one(sql, "SELECT cid, layout FROM mc_task WHERE id = ?", task); if (t) { const r = REV_OF(String(t.cid), String(t.layout || "")); if (r) rev = { cardRev: revTxt(r.cardRev), geoSig: revTxt(r.geoSig) }; } } catch { rev = null; } }
  sql.exec("INSERT INTO mc_log (task,at,by_txt,op,reason,card_rev,geo_sig,rev) VALUES (?,?,?,?,?,?,?,?)", task, at, String(by).slice(0, 60), op, String(reason || "").slice(0, 300), rev ? rev.cardRev : null, rev ? rev.geoSig : null, rev ? 1 : 0);
  if (rev && RAISES.has(op)) sql.exec("UPDATE mc_task SET card_rev = ?, geo_sig = ?, last_card_rev = ?, last_geo_sig = ?, resolved_card_rev = NULL, resolved_geo_sig = NULL, rev_at = ? WHERE id = ?", rev.cardRev, rev.geoSig, rev.cardRev, rev.geoSig, at, task);
  else if (rev && CLOSES.has(op)) sql.exec("UPDATE mc_task SET resolved_card_rev = ?, resolved_geo_sig = ? WHERE id = ?", rev.cardRev, rev.geoSig, task);
  if (cnt(sql, "SELECT COUNT(*) AS c FROM mc_log WHERE task = ?", task) > HIST_KEEP + 10) sql.exec("DELETE FROM mc_log WHERE task = ? AND id NOT IN (SELECT id FROM mc_log WHERE task = ? ORDER BY id DESC LIMIT ?) AND op != 'detected'", task, task, HIST_KEEP);
}
function capHit(sql: Sql, kind: string, now: number, cid: string) { const c = metaGet(sql, "cap") || { dropped: 0 }; metaSet(sql, "cap", { kind, at: now, cid, dropped: (Number(c.dropped) || 0) + 1 }); }
function prune(sql: Sql, env: any, now: number, force = false) {
  const last = Number(metaGet(sql, "prune")) || 0; if (!force && now - last < 600000) return;
  metaSet(sql, "prune", now); const L = mcLimits(env);
  const drop = (where: string, ...a: any[]) => { sql.exec(`DELETE FROM mc_log WHERE task IN (SELECT id FROM mc_task WHERE ${where})`, ...a); sql.exec(`DELETE FROM mc_task WHERE ${where}`, ...a); };
  // P12R3 (review 3) — a closed task is kept for the retention window after it was LAST MET, not after it was closed. A
  // task an administrator dismissed that golfers still meet is their standing decision: deleting it 90 days after the
  // dismissal re-filed the same problem as a brand-new open task (history, reason and first-seen gone). It now leaves
  // only once nothing has met it for the whole window. Over the count limit, tasks nobody decided (resolved, or closed
  // by the system) go first, oldest first; a person's dismissal goes last.
  const AGE = "MAX(COALESCE(resolved_at, 0), COALESCE(last_at, 0))";
  drop(`status IN ('resolved','dismissed') AND ${AGE} < ?`, now - L.resolvedDays * DAY);
  const over = cnt(sql, "SELECT COUNT(*) AS c FROM mc_task WHERE status IN ('resolved','dismissed')") - L.keepResolved;
  if (over > 0) drop(`id IN (SELECT id FROM mc_task WHERE status IN ('resolved','dismissed') ORDER BY (CASE WHEN status = 'dismissed' AND COALESCE(resolved_by,'') != 'system' THEN 1 ELSE 0 END) ASC, ${AGE} ASC LIMIT ?)`, over);
  sql.exec("DELETE FROM mc_demand WHERE day < ?", dayOf(now - DEMAND_DAYS * DAY));
}
const backoffMs = (env: any, n: number) => Math.min(6 * 3600000, mcLimits(env).retryBaseS * 1000 * 2 ** Math.max(0, n));

/** File one report. Returns what happened (for tests and for the admin "check again" answer). */
export function mcApply(sql: Sql, host: McHost, rep: McReport, now = Date.now()): any {
  // The pair this report was judged against: its own (the map in hand, which may be a live build the catalog does not
  // hold) for its layout; what the catalog holds for anything else. An outage saw no map: the catalog's stored pair.
  const own: McRev | null = rep && rep.rev && typeof rep.rev === "object" && !(rep.basis && rep.basis.outage) ? { cardRev: revTxt(rep.rev.cardRev), geoSig: revTxt(rep.rev.geoSig) } : null;
  const of = (cid: string, layout: string): McRev | null => (own && layout === (rep.layout || "") ? own : host.rev ? host.rev(cid, layout) : null);
  return withRev(of, () => {
    const res = mcApply0(sql, host, rep, now);
    // every active task of this course + layout was looked at again against this pair
    if (res && res.ok && own) { try { const c = host.course(rep.cid); if (c) sql.exec(`UPDATE mc_task SET last_card_rev = ?, last_geo_sig = ? WHERE cid = ? AND layout = ? AND ${ACTIVE} AND code IN (${[...MC_CODES].filter((x) => !MC_DIRECT.has(x)).map((x) => `'${x}'`).join(",")})`, own.cardRev, own.geoSig, c.id, rep.layout || ""); } catch { /* */ } }
    return res;
  });
}
function mcApply0(sql: Sql, host: McHost, rep: McReport, now = Date.now()): any {
  const c = rep && typeof rep.cid === "string" ? host.course(rep.cid) : null;
  if (!c || !c.ok) return { ok: false, error: "not-a-catalog-course" };
  const cid = c.id, layout = rep.layout || "", b = rep.basis, day = dayOf(now), golfer = rep.src === "golfer";
  const L = mcLimits(host.env); const res: any = { ok: true, created: 0, updated: 0, resolved: 0, reopened: 0, capped: 0 };
  if (golfer && rep.issues.length) sql.exec("INSERT INTO mc_demand (cid,day,n) VALUES (?,?,1) ON CONFLICT(cid,day) DO UPDATE SET n = n + 1", cid, day);
  const rows = sql.exec("SELECT * FROM mc_task WHERE cid = ? AND layout = ?", cid, layout).toArray() as any[];
  const byKey = new Map<string, any>(rows.map((r) => [`${r.code}|${r.hole}`, r]));
  const hourKey = `new:${new Date(now).toISOString().slice(0, 13)}`;
  for (const is of rep.issues) {
    if (!MC_CODES.has(is.code) || MC_DIRECT.has(is.code)) continue;
    const r = byKey.get(`${is.code}|${is.hole}`);
    if (r) {
      // A task an ADMINISTRATOR dismissed stays dismissed (a person decided); it is still counted. One the SYSTEM closed
      // because the course left golfer search (archived / merged / removed) was never a decision about the problem: when
      // the course is back and the problem is met again, it re-opens (P12R3 review).
      const reopen = r.status === "resolved" || (r.status === "dismissed" && r.resolved_by === "system");
      sql.exec("UPDATE mc_task SET last_at = ?, detail = ?, severity = ?, n = n + ?, days = days + ?, last_day = ?, status = ?, reopened = reopened + ?, resolved_at = ?, resolved_by = ?, resolution = ?, retry_at = COALESCE(retry_at, ?) WHERE id = ?",
        now, is.detail, is.severity, golfer ? 1 : 0, golfer && r.last_day !== day ? 1 : 0, golfer ? day : r.last_day, reopen ? "open" : r.status, reopen ? 1 : 0, reopen ? null : r.resolved_at, reopen ? null : r.resolved_by, reopen ? null : r.resolution,
        is.code === "provider-outage" ? now + backoffMs(host.env, 0) : null, r.id);
      if (reopen) { if (is.code === "provider-outage") sql.exec("UPDATE mc_task SET retry_n = 0, retry_at = ? WHERE id = ?", now + backoffMs(host.env, 0), r.id); log(sql, r.id, now, "system", "reopened", `detected again: ${is.detail}`); res.reopened++; } else res.updated++;
      // P12R3 (review) — the bounded automatic re-check also advances on a GOLFER's later encounter of the same course.
      // That request asked the provider anyway (this report is its answer: still unreachable), so no request is added:
      // when the task's next automatic check was due and its budget is not spent, this encounter IS that check
      // (attempt counted, wait doubled). Inside the wait, or with the budget spent, nothing is counted or moved.
      if (!reopen && is.code === "provider-outage" && (r.status === "open" || r.status === "in-progress") && (rep.src === "golfer" || rep.src === "warm")) {
        const k0 = Number(r.retry_n) || 0;
        if (k0 < L.maxRetry && Number(r.retry_at) > 0 && Number(r.retry_at) <= now) {
          sql.exec("UPDATE mc_task SET retry_n = ?, retry_at = ? WHERE id = ?", k0 + 1, now + backoffMs(host.env, k0 + 1), r.id);
          log(sql, r.id, now, "system", "retry", `checked again when a golfer opened the course (attempt ${k0 + 1} of ${L.maxRetry}): still unreachable`); (res as any).advanced = ((res as any).advanced || 0) + 1;
        }
      }
      continue;
    }
    // a new task: the caps
    const hour = Number(metaGet(sql, hourKey)) || 0;
    if (hour >= L.newPerHour) { capHit(sql, "rate", now, cid); res.capped++; continue; }
    if (cnt(sql, `SELECT COUNT(*) AS c FROM mc_task WHERE cid = ? AND ${ACTIVE}`, cid) >= L.perCourse) { capHit(sql, "course", now, cid); res.capped++; continue; }
    if (cnt(sql, `SELECT COUNT(*) AS c FROM mc_task WHERE ${ACTIVE}`) >= L.maxActive) { capHit(sql, "total", now, cid); res.capped++; continue; }
    sql.exec("INSERT INTO mc_task (cid,layout,hole,code,severity,detail,status,first_at,last_at,n,days,last_day,retry_n,retry_at,src) VALUES (?,?,?,?,?,?,'open',?,?,?,?,?,0,?,?)",
      cid, layout, is.hole, is.code, is.severity, is.detail, now, now, golfer ? 1 : 0, golfer ? 1 : 0, golfer ? day : null, is.code === "provider-outage" ? now + backoffMs(host.env, 0) : null, rep.src);
    const id = Number(one(sql, "SELECT id FROM mc_task WHERE cid = ? AND layout = ? AND hole = ? AND code = ?", cid, layout, is.hole, is.code)?.id);
    metaSet(sql, hourKey, hour + 1); log(sql, id, now, "system", "detected", is.detail); res.created++;
  }
  // Tasks not detected this time: resolved only on positive evidence. An outage report is evidence of nothing.
  if (!b.outage) {
    const found = new Set(rep.issues.map((x) => `${x.code}|${x.hole}`));
    for (const r of rows) {
      if ((r.status !== "open" && r.status !== "in-progress") || found.has(`${r.code}|${r.hole}`)) continue;
      const why = gone(String(r.code), Number(r.hole), b); if (!why) continue;
      sql.exec("UPDATE mc_task SET status = 'resolved', resolved_at = ?, resolved_by = 'system', resolution = ? WHERE id = ?", now, `Checked again automatically: ${why}.`, r.id);
      log(sql, r.id, now, "system", "auto-resolved", why); res.resolved++;
    }
  }
  try { sql.exec("DELETE FROM mc_meta WHERE k LIKE 'new:%' AND k != ?", hourKey); } catch { /* */ }
  try { outageEscalate(sql, host, cid, layout, now); } catch { /* the outage task itself is unaffected */ }
  prune(sql, host.env, now);
  return res;
}

/** Keep the tasks of one catalog-held code (MC_DIRECT) equal to what the catalog holds for the course: `want` is every
 *  layout + hole that has it now. A missing task is filed (same caps), a resolved one re-opens, a dismissed one stays
 *  dismissed, and an active one no longer wanted is resolved with `why`. Never counts golfer demand. */
export function mcDirect(sql: Sql, host: McHost, cidIn: string, code: string, want: { layout: string | null; hole: number; severity: McSeverity; detail: string }[], why: string, now = Date.now()): any {
  return withRev((cid, layout) => (host.rev ? host.rev(cid, layout) : null), () => mcDirect0(sql, host, cidIn, code, want, why, now));
}
/** One history entry written by the catalog object itself, with the same revision stamping as every other entry. */
export function mcLog(sql: Sql, host: McHost, task: number, at: number, by: string, op: string, reason: string) { withRev((cid, layout) => (host.rev ? host.rev(cid, layout) : null), () => log(sql, task, at, by, op, reason)); }
function mcDirect0(sql: Sql, host: McHost, cidIn: string, code: string, want: { layout: string | null; hole: number; severity: McSeverity; detail: string }[], why: string, now = Date.now()): any {
  const c = host.course(cidIn); if (!c || !c.ok || !MC_DIRECT.has(code)) return { ok: false, error: "not-a-catalog-course" };
  const cid = c.id, L = mcLimits(host.env), res = { ok: true, created: 0, updated: 0, resolved: 0, reopened: 0, capped: 0 };
  const rows = sql.exec("SELECT * FROM mc_task WHERE cid = ? AND code = ?", cid, code).toArray() as any[];
  const byKey = new Map<string, any>(rows.map((r) => [`${r.layout || ""}|${r.hole}`, r])); const found = new Set<string>();
  const hourKey = `new:${new Date(now).toISOString().slice(0, 13)}`;
  for (const w of want.slice(0, 200)) {
    const layout = w.layout || "", hole = Number.isInteger(w.hole) && w.hole >= 1 && w.hole <= 99 ? w.hole : 0, k = `${layout}|${hole}`, detail = String(w.detail || "").slice(0, 240);
    if (found.has(k)) continue; found.add(k);
    const r = byKey.get(k);
    if (r) {
      const reopen = r.status === "resolved" || (r.status === "dismissed" && r.resolved_by === "system");
      if (reopen) { sql.exec("UPDATE mc_task SET status = 'open', last_at = ?, detail = ?, severity = ?, reopened = reopened + 1, resolved_at = NULL, resolved_by = NULL, resolution = NULL WHERE id = ?", now, detail, w.severity, r.id); log(sql, r.id, now, "system", "reopened", `detected again: ${detail}`); res.reopened++; }
      else if (r.detail !== detail || r.severity !== w.severity) { sql.exec("UPDATE mc_task SET last_at = ?, detail = ?, severity = ? WHERE id = ?", now, detail, w.severity, r.id); res.updated++; }
      else if (r.status === "dismissed" && now - (Number(r.last_at) || 0) > DAY) sql.exec("UPDATE mc_task SET last_at = ? WHERE id = ?", now, r.id); // still there: the dismissal is kept (see prune)
      continue;
    }
    const hour = Number(metaGet(sql, hourKey)) || 0;
    if (hour >= L.newPerHour) { capHit(sql, "rate", now, cid); res.capped++; continue; }
    if (cnt(sql, `SELECT COUNT(*) AS c FROM mc_task WHERE cid = ? AND ${ACTIVE}`, cid) >= L.perCourse) { capHit(sql, "course", now, cid); res.capped++; continue; }
    if (cnt(sql, `SELECT COUNT(*) AS c FROM mc_task WHERE ${ACTIVE}`) >= L.maxActive) { capHit(sql, "total", now, cid); res.capped++; continue; }
    sql.exec("INSERT INTO mc_task (cid,layout,hole,code,severity,detail,status,first_at,last_at,n,days,retry_n,src) VALUES (?,?,?,?,?,?,'open',?,?,0,0,0,'system')", cid, layout, hole, code, w.severity, detail, now, now);
    const id = Number(one(sql, "SELECT id FROM mc_task WHERE cid = ? AND layout = ? AND hole = ? AND code = ?", cid, layout, hole, code)?.id);
    metaSet(sql, hourKey, hour + 1); log(sql, id, now, "system", "detected", detail); res.created++;
  }
  for (const r of rows) {
    if ((r.status !== "open" && r.status !== "in-progress") || found.has(`${r.layout || ""}|${r.hole}`)) continue;
    sql.exec("UPDATE mc_task SET status = 'resolved', resolved_at = ?, resolved_by = 'system', resolution = ? WHERE id = ?", now, `Checked again automatically: ${why}.`, r.id);
    log(sql, r.id, now, "system", "auto-resolved", why); res.resolved++;
  }
  return res;
}

const taskOut = (r: any) => ({ id: Number(r.id), cid: r.cid, layout: r.layout || null, hole: Number(r.hole) || null, code: r.code, severity: r.severity, detail: r.detail || "", status: r.status, assignee: r.assignee || null,
  firstAt: Number(r.first_at) || null, lastAt: Number(r.last_at) || null, n: Number(r.n) || 0, days: Number(r.days) || 0, reopened: Number(r.reopened) || 0,
  resolvedAt: Number(r.resolved_at) || null, resolvedBy: r.resolved_by || null, resolution: r.resolution || null, retryN: Number(r.retry_n) || 0, retryAt: Number(r.retry_at) || null,
  // GAP1(d) — null on a task filed by an earlier build ("not recorded"); `raised` is the pair it was (re-)raised against
  against: r.rev_at == null ? null : { raised: { cardRev: r.card_rev || null, geoSig: r.geo_sig || null }, last: { cardRev: r.last_card_rev || null, geoSig: r.last_geo_sig || null },
    closed: r.status === "resolved" || r.status === "dismissed" ? { cardRev: r.resolved_card_rev || null, geoSig: r.resolved_geo_sig || null } : null } });

/** The storage-side router. `b.op`: report | prune | list | count | get | act | due (and `revalidate`, handled by the catalog object) */
export const mcMetaSet = (sql: Sql, k: string, v: any) => metaSet(sql, k, v);
export function mapCenterDO(sql: Sql, host: McHost, b: any, audit: (op: string, key: string, by: string, detail: any) => void): Response {
  return withRev((cid, layout) => (host.rev ? host.rev(cid, layout) : null), () => mapCenterDO0(sql, host, b, audit));
}
function mapCenterDO0(sql: Sql, host: McHost, b: any, audit: (op: string, key: string, by: string, detail: any) => void): Response {
  const now = Date.now(), L = mcLimits(host.env);
  const op = String(b?.op || "");
  if (op === "report") return Response.json(mcApply(sql, host, b.report as McReport, now));
  if (op === "prune") { prune(sql, host.env, now, true); return Response.json({ ok: true }); }
  if (op === "list") {
    prune(sql, host.env, now);
    const since = dayOf(now - (DEMAND_WINDOW - 1) * DAY);
    const demand = new Map<string, number>((sql.exec("SELECT cid, SUM(n) AS s FROM mc_demand WHERE day >= ? GROUP BY cid", since).toArray() as any[]).map((r) => [String(r.cid), Number(r.s) || 0]));
    const status = ["open", "in-progress", "resolved", "dismissed", "active", "outage"].includes(String(b.status)) ? String(b.status) : "active";
    const where = status === "active" ? `${ACTIVE} AND code != 'provider-outage'` : status === "outage" ? `${ACTIVE} AND code = 'provider-outage'` : `status = '${status}'${status === "open" || status === "in-progress" ? " AND code != 'provider-outage'" : ""}`;
    const cidF = typeof b.cid === "string" && b.cid ? String(b.cid) : null;
    // P12R3 (review) — priority is decided BEFORE the cut: the rows are ordered in SQL by the same key the list shows
    // (severity, golfer demand at the course, how often met, recency), so an old blocking task can never fall out
    // behind newer minor ones, and `total` is the real number of tasks in this view (COUNT), not the page read.
    const limit = Math.max(1, Math.min(400, Number(b.limit) || 200));
    const total = cnt(sql, `SELECT COUNT(*) AS c FROM mc_task WHERE ${where}${cidF ? " AND cid = ?" : ""}`, ...(cidF ? [cidF] : []));
    const rows = (sql.exec(`SELECT t.* FROM mc_task t LEFT JOIN (SELECT cid AS dc, SUM(n) AS ds FROM mc_demand WHERE day >= ? GROUP BY cid) d ON d.dc = t.cid WHERE ${where}${cidF ? " AND t.cid = ?" : ""}
      ORDER BY CASE t.severity WHEN 'block' THEN 3 WHEN 'review' THEN 2 WHEN 'info' THEN 1 ELSE 0 END DESC, COALESCE(d.ds, 0) DESC, t.n DESC, t.last_at DESC, t.id ASC LIMIT ?`, since, ...(cidF ? [cidF] : []), limit).toArray() as any[]);
    const names = new Map<string, McCourse | null>(); const courseOf = (cid: string) => { if (!names.has(cid)) names.set(cid, host.course(cid)); return names.get(cid) || null; };
    // priority: severity first, then golfer demand at the course (requests that met a problem, last 14 days), then how
    // often this very issue was met, then recency
    const tasks = rows.map((r) => ({ ...taskOut(r), demand: demand.get(String(r.cid)) || 0 }))
      .sort((x, y) => (SEV_W[y.severity] || 0) - (SEV_W[x.severity] || 0) || y.demand - x.demand || y.n - x.n || (y.lastAt || 0) - (x.lastAt || 0) || x.id - y.id);
    const shown = tasks.slice(0, limit);
    // grouped: course -> layout -> hole, in priority order of each group's first task
    const courses: any[] = []; const cIdx = new Map<string, any>();
    for (const t of shown) {
      let c = cIdx.get(t.cid); if (!c) { const cc = courseOf(t.cid); c = { cid: t.cid, name: cc?.name || "(course no longer in the catalog)", where: cc?.where || "", demand: t.demand, severity: t.severity, tasks: 0, holes: 0, layouts: [] as any[] }; cIdx.set(t.cid, c); courses.push(c); }
      let l = c.layouts.find((x: any) => x.layout === t.layout); if (!l) { l = { layout: t.layout, holes: [] as any[] }; c.layouts.push(l); }
      let h = l.holes.find((x: any) => x.hole === t.hole); if (!h) { h = { hole: t.hole, tasks: [] as any[] }; l.holes.push(h); if (t.hole) c.holes++; }
      h.tasks.push(t); c.tasks++;
    }
    for (const c of courses) for (const l of c.layouts) l.holes.sort((x: any, y: any) => (x.hole || 0) - (y.hole || 0));
    const act = `${ACTIVE} AND code != 'provider-outage'`;
    const counts = {
      affectedCourses: cnt(sql, `SELECT COUNT(DISTINCT cid) AS c FROM mc_task WHERE ${act}`),
      affectedHoles: cnt(sql, `SELECT COUNT(*) AS c FROM (SELECT DISTINCT cid, layout, hole FROM mc_task WHERE ${act} AND hole > 0)`),
      outstanding: cnt(sql, `SELECT COUNT(*) AS c FROM mc_task WHERE ${act}`),
      inProgress: cnt(sql, "SELECT COUNT(*) AS c FROM mc_task WHERE status = 'in-progress' AND code != 'provider-outage'"),
      unassigned: cnt(sql, `SELECT COUNT(*) AS c FROM mc_task WHERE ${act} AND assignee IS NULL`),
      blocking: cnt(sql, `SELECT COUNT(*) AS c FROM mc_task WHERE ${act} AND severity = 'block'`),
      completed: cnt(sql, "SELECT COUNT(*) AS c FROM mc_task WHERE status = 'resolved' AND code != 'provider-outage'"),
      completed7: cnt(sql, "SELECT COUNT(*) AS c FROM mc_task WHERE status = 'resolved' AND code != 'provider-outage' AND resolved_at >= ?", now - 7 * DAY),
      autoResolved: cnt(sql, "SELECT COUNT(*) AS c FROM mc_task WHERE status = 'resolved' AND code != 'provider-outage' AND resolved_by = 'system'"),
      dismissed: cnt(sql, "SELECT COUNT(*) AS c FROM mc_task WHERE status = 'dismissed'"),
      outages: cnt(sql, `SELECT COUNT(*) AS c FROM mc_task WHERE ${ACTIVE} AND code = 'provider-outage'`),
    };
    const active = cnt(sql, `SELECT COUNT(*) AS c FROM mc_task WHERE ${ACTIVE}`); const cap = metaGet(sql, "cap");
    // P12F — courses golfers play with no authoritative catalog record, by demand. A row leaves by itself once the
    // catalog holds an authoritative record for it (host.authoritative: positive evidence only).
    let missing: any[] = [];
    try {
      const mrows = sql.exec("SELECT * FROM mc_missing ORDER BY n DESC, last_at DESC LIMIT 60").toArray() as any[];
      for (const m of mrows) { if (m.cid ? host.authoritative?.(String(m.cid)) : host.onRecord?.(m.name, m.where_txt, m.lat, m.lng)) { sql.exec("DELETE FROM mc_missing WHERE k = ?", m.k); continue; }
        const cc = m.cid ? host.course(String(m.cid)) : null;
        missing.push({ name: String(m.name || ""), where: String(m.where_txt || ""), n: Number(m.n) || 0, days: Number(m.days) || 0, firstAt: Number(m.first_at) || null, lastAt: Number(m.last_at) || null, cid: cc && cc.ok ? cc.id : null, located: m.lat != null && m.lng != null, why: m.why ? String(m.why) : null }); }
      missing = missing.slice(0, 50);
    } catch { missing = []; }
    (counts as any).missingCourses = cnt(sql, "SELECT COUNT(*) AS c FROM mc_missing");
    return Response.json({ ok: true, at: now, status, counts, courses, total, shown: shown.length, missing, audit: metaGet(sql, "audit"),
      caps: { active, maxRetry: L.maxRetry, maxActive: L.maxActive, perCourse: L.perCourse, newPerHour: L.newPerHour, keepResolved: L.keepResolved, resolvedDays: L.resolvedDays, full: active >= L.maxActive,
        hit: cap && now - Number(cap.at) < 7 * DAY ? { kind: cap.kind, at: Number(cap.at), dropped: Number(cap.dropped) || 0 } : null }, demandDays: DEMAND_WINDOW });
  }
  // A golfer started a round at a catalog course whose record has no saved location: no map can be asked for there.
  // Filed (and counted as golfer demand) only while the CATALOG's own record has none; closed here when it has one.
  if (op === "nolocation") {
    const c = host.course(String(b.cid || "")); if (!c || !c.ok) return Response.json({ ok: false, error: "not-a-catalog-course" });
    const located = host.located ? host.located(c.id) : true;
    if (located) return Response.json({ ...mcDirect(sql, host, c.id, "location-missing", [], "the course now has a saved location", now), located: true });
    const r = mcDirect(sql, host, c.id, "location-missing", [{ layout: null, hole: 0, severity: "block", detail: "golfers start rounds here, but the course has no saved location, so no map can be shown or built" }], "", now);
    const day = dayOf(now);
    sql.exec("INSERT INTO mc_demand (cid,day,n) VALUES (?,?,1) ON CONFLICT(cid,day) DO UPDATE SET n = n + 1", c.id, day);
    sql.exec("UPDATE mc_task SET n = n + 1, days = days + CASE WHEN COALESCE(last_day,'') = ? THEN 0 ELSE 1 END, last_day = ?, last_at = ? WHERE cid = ? AND code = 'location-missing'", day, day, now, c.id);
    return Response.json({ ...r, located: false });
  }
  if (op === "missing") return Response.json(mcMissing(sql, host.env, b, now));
  if (op === "count") return Response.json({ ok: true, n: cnt(sql, `SELECT COUNT(*) AS c FROM mc_task WHERE cid = ? AND layout = ? AND ${ACTIVE}`, String(b.cid || ""), String(b.layout || "")) });
  if (op === "get") {
    const r = one(sql, "SELECT * FROM mc_task WHERE id = ?", Number(b.id)); if (!r) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
    const c = host.course(String(r.cid));
    const history = (sql.exec("SELECT at,by_txt,op,reason,card_rev,geo_sig,rev FROM mc_log WHERE task = ? ORDER BY id DESC LIMIT 60", r.id).toArray() as any[]).map((h) => ({ at: Number(h.at), by: h.by_txt, op: h.op, reason: h.reason || "", against: Number(h.rev) ? { cardRev: h.card_rev || null, geoSig: h.geo_sig || null } : null }));
    return Response.json({ ok: true, task: { ...taskOut(r), course: c?.name || "", where: c?.where || "" }, history });
  }
  if (op === "act") {
    const r = one(sql, "SELECT * FROM mc_task WHERE id = ?", Number(b.id)); if (!r) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
    const by = String(b.by || "admin").slice(0, 60), action = String(b.action || ""), given = String(b.reason || "").trim().slice(0, 300);
    const reason = given || ({ resolve: "Marked as fixed", dismiss: "Dismissed", reopen: "Reopened" } as Record<string, string>)[action] || ""; // P13 — a note is optional; who and when are recorded either way
    const key = `cid:${r.cid}${r.layout ? "/" + r.layout : ""}`;
    const fin = (opName: string, why: string) => { log(sql, r.id, now, by, opName, why); audit(`task-${opName}`, key, by, { reason: why, task: Number(r.id), code: r.code, hole: Number(r.hole) || null }); return Response.json({ ok: true, task: taskOut(one(sql, "SELECT * FROM mc_task WHERE id = ?", r.id)) }); };
    const closed = r.status === "resolved" || r.status === "dismissed";
    if (action === "assign") {
      const to = String(b.assignee || by).trim().slice(0, 60); if (!to) return Response.json({ ok: false, error: "assignee-required" }, { status: 400 });
      if (closed) return Response.json({ ok: false, error: "closed" }, { status: 409 });
      sql.exec("UPDATE mc_task SET assignee = ? WHERE id = ?", to, r.id); return fin("assigned", reason || `assigned to ${to}`);
    }
    if (action === "unassign") { if (closed) return Response.json({ ok: false, error: "closed" }, { status: 409 }); sql.exec("UPDATE mc_task SET assignee = NULL, status = CASE WHEN status = 'in-progress' THEN 'open' ELSE status END WHERE id = ?", r.id); return fin("unassigned", reason || "assignment removed"); }
    if (action === "start") { if (closed) return Response.json({ ok: false, error: "closed" }, { status: 409 }); sql.exec("UPDATE mc_task SET status = 'in-progress', assignee = COALESCE(assignee, ?) WHERE id = ?", by, r.id); return fin("started", reason || "work started"); }
    if (action === "stop") { if (r.status !== "in-progress") return Response.json({ ok: false, error: "not-in-progress" }, { status: 409 }); sql.exec("UPDATE mc_task SET status = 'open' WHERE id = ?", r.id); return fin("stopped", reason || "work paused"); }
    if (action === "resolve" || action === "dismiss") {
      if (closed) return Response.json({ ok: false, error: "closed" }, { status: 409 });
      sql.exec("UPDATE mc_task SET status = ?, resolved_at = ?, resolved_by = ?, resolution = ? WHERE id = ?", action === "resolve" ? "resolved" : "dismissed", now, by, reason, r.id);
      return fin(action === "resolve" ? "resolved" : "dismissed", reason);
    }
    if (action === "reopen") {
      if (!closed) return Response.json({ ok: false, error: "not-closed" }, { status: 409 });
      sql.exec("UPDATE mc_task SET status = 'open', resolved_at = NULL, resolved_by = NULL, resolution = NULL, reopened = reopened + 1 WHERE id = ?", r.id); return fin("reopened", reason);
    }
    return Response.json({ ok: false, error: "bad-action" }, { status: 400 });
  }
  // Provider outages whose next automatic re-ask is due. Each one handed out is pushed back at once (doubling wait),
  // so two callers never re-ask the same course and the number of re-asks per outage is bounded.
  if (op === "due") {
    const n = Math.max(1, Math.min(5, Number(b.limit) || 2));
    const idF = Number(b.id) || 0;
    const rows = (idF ? sql.exec(`SELECT * FROM mc_task WHERE id = ? AND code = 'provider-outage' AND ${ACTIVE}`, idF) : sql.exec(`SELECT * FROM mc_task WHERE code = 'provider-outage' AND ${ACTIVE} AND retry_n < ? AND COALESCE(retry_at, 0) <= ? ORDER BY retry_at ASC LIMIT ?`, L.maxRetry, now, n)).toArray() as any[];
    // P12R3 (review) — an administrator's "Check again now" is NOT one of the bounded automatic re-asks: it leaves the
    // automatic budget (retry_n) and schedule (retry_at) alone, so the row's "next automatic check" stays true. It has
    // its own short cooldown per task so the button cannot hammer the provider.
    if (idF) {
      const last = Number(metaGet(sql, `mr:${idF}`)) || 0;
      if (rows.length && now - last < L.manualCooldownS * 1000) return Response.json({ ok: true, due: [], cooldown: true, waitMs: L.manualCooldownS * 1000 - (now - last) });
      for (const r of rows) { metaSet(sql, `mr:${idF}`, now); log(sql, r.id, now, String(b.by || "admin").slice(0, 60), "retry", "asked the map provider again (by an administrator)"); }
      try { sql.exec("DELETE FROM mc_meta WHERE k LIKE 'mr:%' AND CAST(v AS INTEGER) < ?", now - 3600000); } catch { /* */ }
      return Response.json({ ok: true, due: rows.map((r) => ({ id: Number(r.id), cid: r.cid, layout: r.layout || null })) });
    }
    for (const r of rows) { const k = (Number(r.retry_n) || 0) + 1; sql.exec("UPDATE mc_task SET retry_n = ?, retry_at = ? WHERE id = ?", k, now + backoffMs(host.env, k), r.id); log(sql, r.id, now, "system", "retry", `asked the map provider again (attempt ${k} of ${L.maxRetry})`); }
    return Response.json({ ok: true, due: rows.map((r) => ({ id: Number(r.id), cid: r.cid, layout: r.layout || null })) });
  }
  return Response.json({ ok: false, error: "bad-op" }, { status: 400 });
}
