/// <reference types="@cloudflare/workers-types" />
import { validateCard } from "../src/lib/courseQA";
import { competitionParGate } from "../src/lib/scorecardTrust"; // PAR9

// Shared competition primitives — the identity/authorization rules and the immutable course-snapshot
// helpers that CupEvent already relied on, lifted out verbatim so they can be unit-tested directly
// and reused by the coming OutingEvent without a second copy. Everything here is pure (no Durable
// Object, no storage, no network); the DO remains the gate and performs all persistence. Extracted
// in Phase 0 with no behavior change: CupEvent imports these and calls them exactly where it used
// to inline the same expressions.

// ---- Identity & authorization ------------------------------------------------------------------

// Commissioner / event-admin check. Fail closed: a missing or empty admin token must NEVER make
// every sender an admin. (Mirrors CupEvent's `!!adminToken && data.token === adminToken`.)
export function isCommissioner(adminToken: unknown, token: unknown): boolean {
  return !!adminToken && token === adminToken;
}

// Resolve the acting participant id from a PRIVATE token only. A public roster/account id proves
// nothing — identity comes from the per-player token bound on first join (TOFU). Returns "" when
// the token matches no one.
export function resolveActor(tokens: Record<string, string>, ptoken: unknown): string {
  if (!ptoken) return "";
  for (const pid in tokens) { if (tokens[pid] === ptoken) return pid; }
  return "";
}

// Is this verified actor actually playing in the match?
export function isParticipant(actorId: string, sideA: string[], sideB: string[]): boolean {
  return !!actorId && (sideA.includes(actorId) || sideB.includes(actorId));
}

// Who may enter/edit a match's scores: the commissioner, or a verified player in that match
// ("the foursome keeps each other honest"). Everyone else is read-only.
export function canScoreMatch(isAdmin: boolean, actorId: string, match: { sideA: string[]; sideB: string[] }): boolean {
  return isAdmin || isParticipant(actorId, match.sideA, match.sideB);
}

// Trust-on-first-use decision: a token is issued only if this id has none yet. An existing token is
// NEVER re-issued to anyone (a public id — account ids included — is not proof of identity); lost
// tokens recover by commissioner remove + rejoin. The DO performs the persist + socket delivery.
export function shouldIssueToken(tokens: Record<string, string>, id: string): boolean {
  return !tokens[id];
}

// The one place a private participant token is minted. 122 bits of CSPRNG.
export function mintToken(): string {
  return crypto.randomUUID();
}

// ---- Immutable course snapshots ----------------------------------------------------------------
// A competition keeps a registry of these so different sessions can be played on different courses,
// and so a later catalog edit can never change the pars / stroke index / hole count a finished match
// was scored against.
export type CourseSnapshot = {
  id: string;                       // stable, unique within this competition
  catalogCourseId?: string | null;  // the GSS catalog id this came from, when known
  name: string;
  where?: string;
  lat?: number | null;
  lng?: number | null;
  holes: { num: number; par: number; si: number; yards?: number }[];
  teeName?: string | null;          // the tee set the card yardage belongs to (when the picker chose one)
  // P3 — explicit commissioner selection (all optional + additive; older snapshots simply lack them).
  layout?: "18" | "front9" | "back9" | "9" | "nines" | null;   // which part of the course was chosen
  nines?: string[] | null;          // multi-nine course: the nines, in play order
  rating?: number | null;           // course rating of the chosen tee for THIS layout (null when not rated for it)
  slope?: number | null;
  teeTotal?: number | null;         // total scorecard yardage of the chosen tee for this layout
  catalogVersion?: string | null;   // catalog record version at pick time
  qa?: { ok: boolean; errors: string[]; warnings: number; geometry?: string | null } | null; // validation at pick time
  addedAt: number;
};

export const holesSig = (holes: any[]): string =>
  (holes || []).map((h) => `${h.num}:${h.par}:${h.si}:${h.yards ?? ""}`).join("|");

export function snapshotToLegacy(s: CourseSnapshot) {
  return { name: s.name, where: s.where || "", lat: s.lat ?? null, lng: s.lng ?? null, holes: s.holes, teeName: s.teeName ?? null, layout: s.layout ?? null, rating: s.rating ?? null, slope: s.slope ?? null };
}

export function newCourseId(courses: Record<string, CourseSnapshot> | undefined): string {
  let id = "";
  do { id = "cs_" + Math.random().toString(36).slice(2, 9); } while (courses && courses[id]);
  return id;
}

// P3 — server-side gate for a NEW snapshot: the card must pass structural QA (hole identity, par, stroke
// index, tee yardage, rating/slope ranges). Error-severity issues reject the course; warnings are recorded.
export function snapshotInputProblems(c: any): string[] {
  if (!c || !Array.isArray(c.holes) || !c.holes.length) return ["no holes"];
  if (c.holes.length > 36) return ["too many holes"];
  const holes = c.holes.map((h: any) => ({ num: Number(h.num), par: h.par, si: h.si }));
  const rep = validateCard({ holes, tees: [{ name: String(c.teeName || "Card"), rating: c.rating ?? null, slope: c.slope ?? null, holes: c.holes.map((h: any) => ({ num: Number(h.num), yards: h.yards })) }] });
  // Hole numbers of a carved-out back nine (10..18) are legitimate identities — only uniqueness matters there.
  const out = rep.issues.filter((i) => i.severity === "error" && !(i.code === "hole-numbering" && c.layout === "back9")).map((i) => i.msg);
  // PAR9-GATE-START (par9_routes_test strips this block to reproduce the pre-PAR9 production gate)
  // PAR9 — par integrity on the chosen tee (judged only when it is a full-length tee, so family/forward tees that
  // legitimately play a par 5 at 180 yds are never refused): "par 5 at 170 yds" can no longer become a snapshot.
  const g = competitionParGate(c.holes.map((h: any) => ({ num: Number(h.num), par: h.par, si: h.si, yards: h.yards })));
  if (!g.parOk) out.push(`Par is in doubt on hole${g.suspectHoles.length > 1 ? "s" : ""} ${g.suspectHoles.join(", ")}: ${g.reasons[0] || "par conflicts with the card yardage"}`);
  // PAR9-GATE-END
  return out;
}

// Build (or reuse) an immutable snapshot for a course. Never deduped by name or coordinates alone —
// only an exact scorecard match (with the same catalog id when one is present) reuses an entry.
export function makeSnapshot(courses: Record<string, CourseSnapshot> | undefined, c: any): CourseSnapshot {
  const holes = (c.holes || []).map((h: any) => ({ num: h.num, par: h.par, si: h.si, yards: h.yards }));
  const sig = holesSig(holes);
  const cat = c.catalogCourseId != null ? String(c.catalogCourseId) : null;
  const teeName = c.teeName ? String(c.teeName).slice(0, 40) : null;
  const layout = ["18", "front9", "back9", "9", "nines"].includes(c.layout) ? c.layout : null;
  const teeCategory = teeName && typeof c.teeCategory === "string" && c.teeCategory.trim() ? c.teeCategory.trim().slice(0, 12) : null; // tee categories
  const rating = Number.isFinite(Number(c.rating)) && c.rating != null && Number(c.rating) >= 25 && Number(c.rating) <= 82 ? Math.round(Number(c.rating) * 10) / 10 : null;
  const slope = Number.isInteger(Number(c.slope)) && c.slope != null && Number(c.slope) >= 55 && Number(c.slope) <= 155 ? Number(c.slope) : null;
  for (const k in (courses || {})) {
    const e = courses![k];
    // Reuse only an IDENTICAL selection (same catalog course, card, tee, layout and rating/slope) — an existing
    // snapshot is immutable, so a different tee or layout always gets its own entry.
    const sameSel = (e.teeName ?? null) === teeName && (e.layout ?? null) === layout && (e.rating ?? null) === rating && (e.slope ?? null) === slope && ((e as any).teeCategory ?? null) === teeCategory;
    if (cat && e.catalogCourseId === cat && holesSig(e.holes) === sig && sameSel) return e;
    if (!cat && !e.catalogCourseId && holesSig(e.holes) === sig && e.name === c.name && sameSel) return e;
  }
  const qa = c.qa && typeof c.qa === "object" ? {
    ok: !!c.qa.ok,
    errors: (Array.isArray(c.qa.errors) ? c.qa.errors : []).slice(0, 8).map((x: any) => String(x).slice(0, 160)),
    warnings: Math.max(0, Math.min(99, Number(c.qa.warnings) || 0)),
    geometry: c.qa.geometry ? String(c.qa.geometry).slice(0, 200) : null,
  } : null;
  const teeTotal = holes.every((h: any) => Number(h.yards) > 0) ? holes.reduce((s: number, h: any) => s + Number(h.yards), 0) : null;
  return {
    id: newCourseId(courses),
    catalogCourseId: cat,
    name: String(c.name || "Course").slice(0, 80),
    where: c.where ? String(c.where).slice(0, 80) : "",
    lat: c.lat ?? null,
    lng: c.lng ?? null,
    holes,
    teeName,
    layout, nines: Array.isArray(c.nines) ? c.nines.slice(0, 4).map((x: any) => String(x).slice(0, 30)) : null,
    rating, slope, teeTotal, ...(teeCategory ? { teeCategory } : {}),
    catalogVersion: c.catalogVersion != null ? String(c.catalogVersion).slice(0, 20) : null,
    qa,
    addedAt: Date.now(),
  };
}
