/// <reference types="@cloudflare/workers-types" />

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
  addedAt: number;
};

export const holesSig = (holes: any[]): string =>
  (holes || []).map((h) => `${h.num}:${h.par}:${h.si}:${h.yards ?? ""}`).join("|");

export function snapshotToLegacy(s: CourseSnapshot) {
  return { name: s.name, where: s.where || "", lat: s.lat ?? null, lng: s.lng ?? null, holes: s.holes, teeName: s.teeName ?? null };
}

export function newCourseId(courses: Record<string, CourseSnapshot> | undefined): string {
  let id = "";
  do { id = "cs_" + Math.random().toString(36).slice(2, 9); } while (courses && courses[id]);
  return id;
}

// Build (or reuse) an immutable snapshot for a course. Never deduped by name or coordinates alone —
// only an exact scorecard match (with the same catalog id when one is present) reuses an entry.
export function makeSnapshot(courses: Record<string, CourseSnapshot> | undefined, c: any): CourseSnapshot {
  const holes = (c.holes || []).map((h: any) => ({ num: h.num, par: h.par, si: h.si, yards: h.yards }));
  const sig = holesSig(holes);
  const cat = c.catalogCourseId != null ? String(c.catalogCourseId) : null;
  for (const k in (courses || {})) {
    const e = courses![k];
    if (cat && e.catalogCourseId === cat && holesSig(e.holes) === sig) return e;
    if (!cat && !e.catalogCourseId && holesSig(e.holes) === sig && e.name === c.name) return e;
  }
  return {
    id: newCourseId(courses),
    catalogCourseId: cat,
    name: String(c.name || "Course").slice(0, 80),
    where: c.where ? String(c.where).slice(0, 80) : "",
    lat: c.lat ?? null,
    lng: c.lng ?? null,
    holes,
    teeName: c.teeName ? String(c.teeName).slice(0, 40) : null,
    addedAt: Date.now(),
  };
}
