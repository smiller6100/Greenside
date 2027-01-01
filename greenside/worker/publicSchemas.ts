// PRIV8 — explicit ALLOWLIST schemas for every payload a visitor or public spectator can receive.
//
// Before PRIV8 the public projections removed the fields known to be private ("field removal"): a new field added to
// a record or a view reached visitors by default. Now every public payload is REBUILT from one of the schemas below:
// a key that is not listed is not sent, at any depth (players, groups, cards, stats, matches, boards), and a value
// whose type does not match (an object where a scalar is expected) is not sent either. Deltas (round socket ops,
// spectator socket ops) are filtered against the same schema as the snapshot, so a delta can never carry a field
// the snapshot schema forbids.
//
// Audiences that get a schema (staff/organizer views are NOT shaped here; their routes are authorized separately):
//   ROUND_PUBLIC   GolfRound state of a TOURNAMENT round for entrants and visitors: the round socket (snapshot, legacy
//                  full frames, deltas) and GET /api/round/:code (worker/tourLive.ts projectState / projectOps)
//   EVENT_PUBLIC   the event view (GET /api/tournament/:code and the event spectator socket) for anyone who is not
//                  staff or the private organizer: entrants (with their own `me`) and visitors
//   WATCH_PUBLIC   the spectator link board (HTTP + socket) and each clubhouse display board (tourShare.publicPayload)
//   TV_TOUR_PUBLIC the clubhouse display response (GET /api/org/:org/tv-tour)
//   SERIES_PUBLIC  series standings for non-staff (GET /api/tournament/:code/series)
//   CUP_PUBLIC     CUP9 — the Ryder Cup state for everyone who is not a verified commissioner / club staff socket:
//                  players, captains and code holders (the Cup socket's first frame and every later state frame,
//                  GET /api/cup/:code). The Cup has no deltas: every frame is a full shaped snapshot.
//
// Adding a field to a public surface is a deliberate act: add it here (and to worker/priv8_test.mjs if it is
// sensitive). A field that is not added simply does not appear publicly.
//
// Pure module (no imports): bundled into the Worker and the GolfRound object, and loadable by tests.

export type Sch =
  | { k: "v" }                                  // a scalar: string | number | boolean | null (objects/arrays dropped)
  | { k: "o"; f: Record<string, Sch> }          // an object with exactly these keys (null passes as null)
  | { k: "a"; e: Sch }                          // an array of e (elements that do not fit are dropped)
  | { k: "m"; e: Sch; re: RegExp };             // a record with data keys (ids, hole numbers) matching re

export const v: Sch = { k: "v" };
export const o = (f: Record<string, Sch>): Sch => ({ k: "o", f });
export const a = (e: Sch): Sch => ({ k: "a", e });
// Data keys: ids (tp_…, p…), hole numbers, group numbers, side ids (P1), cell keys (score:<pid>:<hole>).
const KEY = /^[A-Za-z0-9_|:.\-]{1,80}$/;
export const m = (e: Sch, re: RegExp = KEY): Sch => ({ k: "m", e, re });
const vs = (...keys: string[]): Record<string, Sch> => Object.fromEntries(keys.map((x) => [x, v]));
const has = (x: object, k: string) => Object.prototype.hasOwnProperty.call(x, k);
const isObj = (x: unknown): x is Record<string, any> => x !== null && typeof x === "object" && !Array.isArray(x);

// ---------------------------------------------------------------- shaping
// Returns the allowed part of x, or undefined when nothing of x is allowed (the caller omits the key).
export function shape(x: any, s: Sch, depth = 0): any {
  if (depth > 24) return undefined;
  if (s.k === "v") return x === null || typeof x === "string" || typeof x === "boolean" || (typeof x === "number" && Number.isFinite(x)) ? x : undefined;
  if (x === null) return null;
  if (s.k === "a") {
    if (!Array.isArray(x)) return undefined;
    const out: any[] = [];
    for (const el of x) { const y = shape(el, s.e, depth + 1); if (y !== undefined) out.push(y); }
    return out;
  }
  if (!isObj(x)) return undefined;
  const out: Record<string, any> = {};
  if (s.k === "o") {
    for (const k of Object.keys(s.f)) if (has(x, k)) { const y = shape(x[k], s.f[k], depth + 1); if (y !== undefined) out[k] = y; }
  } else {
    for (const k of Object.keys(x)) if (s.re.test(k)) { const y = shape(x[k], s.e, depth + 1); if (y !== undefined) out[k] = y; }
  }
  return out;
}

// The schema at a path (undefined: the path is not allowed).
export function schemaAt(s: Sch, path: readonly (string | number)[]): Sch | undefined {
  let cur: Sch | undefined = s;
  for (const seg0 of path) {
    const seg = String(seg0);
    if (!cur || cur.k === "v") return undefined;
    if (cur.k === "o") { cur = has(cur.f, seg) ? cur.f[seg] : undefined; continue; }
    if (cur.k === "a") { if (!/^\d{1,6}$/.test(seg)) return undefined; cur = cur.e; continue; }
    if (!cur.re.test(seg)) return undefined;
    cur = cur.e;
  }
  return cur;
}

// Narrow delta ops ([path] delete, [path, value] set; spectator keyed rows [path, {o, c}, "k"]) to a schema.
// An op on a path the schema forbids is dropped (the snapshot never had it either); a set whose value has no allowed
// part becomes a delete (the snapshot would omit it). Returns null when the ops cannot be narrowed faithfully: the
// caller sends a (shaped) snapshot instead.
export function shapeOps<T extends any[]>(ops: T[], s: Sch): T[] | null {
  const out: T[] = [];
  for (const op of ops) {
    if (!Array.isArray(op) || !Array.isArray(op[0])) return null;
    const path = op[0] as string[];
    const sub = schemaAt(s, path);
    if (!sub) continue;
    if (op.length === 1) { out.push(op); continue; }
    if (op.length === 3 && op[2] === "k") {
      if (sub.k !== "a" || !isObj(op[1]) || !Array.isArray(op[1].o) || !isObj(op[1].c)) return null;
      const c: Record<string, any> = {};
      for (const [key, row] of Object.entries<any>(op[1].c)) { const y = shape(row, sub.e); if (y === undefined) return null; c[key] = y; }
      out.push([path, { o: op[1].o, c }, "k"] as any);
      continue;
    }
    const y = shape(op[1], sub);
    out.push((y === undefined ? [path] : [path, y]) as any);
  }
  return out;
}

// Does every path in x appear in the schema (and every value fit)? Used by tests and by the defensive guards.
// (Key order is not significant: JSON objects are compared as sets of keys.)
function same(a: any, b: any): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => has(b, k) && same(a[k], b[k]));
}
export function conforms(x: any, s: Sch): boolean { return same(shape(x, s), x); }
export function opsConform(ops: any[], s: Sch): boolean {
  const n = shapeOps(ops, s); return !!n && same(n, ops);
}

// ---------------------------------------------------------------- shared pieces
const COURSE = o({ ...vs("id", "name", "where", "teeName", "teeCategory", "layout", "rating", "slope"), holeNums: a(v), pars: a(v), si: a(v), yards: a(v) });
const CUT = o(vs("after", "mode", "value", "competition", "perFlight"));
const MATCH_RULE = o(vs("kind", "allowance", "method", "seeding", "selfConcede"));
const TEAM_RULE = o({ ...vs("kind", "size"), allowance: a(v) });
const START = o(vs("type", "waves", "waveGap", "summary"));
// Who-did-it fields (`by`: organizer account ids) are deliberately absent from every public shape below.
const STOP = o(vs("at", "reason"));

// ---------------------------------------------------------------- ROUND_PUBLIC (tournament round state)
const STAT_CELL = o(vs("putts", "fir", "fwMiss"));
export const ROUND_PUBLIC: Sch = o({
  ...vs("code", "name", "outing", "tournament", "regManaged", "teamMode", "orgId", "env", "courseName", "courseWhere", "teeName",
    "handicapMode", "collectHcp", "createdAt", "lat", "lng", "groupCount", "groupSize", "sixesMode", "statsOn", "statEntryMode",
    "teeCategory", "tourName", "tourParent", "tourProjSeq", "tourRound", "tourRoundStatus", "tourRounds", "tourStatus", "retired", "finalizedAt",
    "courseId", "courseLayout"),                                 // WS-CID course-map identity (public course keys; read by the hole map)
  nines: a(v),
  formats: o(vs("net", "gross", "stableford", "chicago", "skins")),
  games: o(vs("sixes", "wolf", "vegas", "nassau", "nines", "bbb", "bestball")),
  players: a(o(vs("id", "name", "hcp", "hcpSet", "group"))),     // never gid (registration id), accounts or contact
  course: a(o(vs("num", "par", "yards", "si", "nine"))),
  scores: m(m(v)),
  teamScores: m(m(v)),
  stats: m(m(STAT_CELL)),                                         // the lens keeps only the entrant's own group
  statBy: m(m(o(vs("putts", "fir")))),
  cellMeta: m(o(vs("rev"))),
  groupStarts: m(v), groupTimes: m(v), groupNames: m(v),
  wolf: m(v),
  chat: a(o(vs("id", "name", "text", "ts"))),                     // the lens drops it for visitors
  owner: o(vs("kind")),                                           // COURSE-COMP owner: kind only, never the organizer's account
});

// ---------------------------------------------------------------- EVENT_PUBLIC (tournament event view, non-staff)
const BOARD_ROW = o(vs("pid", "name", "flight", "status", "thru", "complete", "holes", "gross", "net", "penalty", "playingHcp", "toPar", "pos", "posLabel", "tied", "decidedBy", "group", "start"));
const BOARD = o({ ...vs("competition", "flight"), rows: a(BOARD_ROW) });
const AGG_ROW = o({ ...vs("pid", "name", "flight", "status", "missedCut", "toPar", "strokes", "thru", "complete", "started", "playingHcp", "penalty", "pos", "posLabel", "tied", "decidedBy", "move", "group"),
  rounds: a(o(vs("n", "toPar", "strokes", "thru", "complete", "counted"))) });
const AGG = o({ ...vs("competition", "flight"), rows: a(AGG_ROW), cutLine: o(vs("after", "toPar", "projected", "made")) });
const TEAM_ROW = o({ ...vs("id", "group", "name", "thru", "complete", "gross", "net", "toPar", "hcp", "pos", "posLabel", "out"),
  pids: a(v), conflicts: a(v), strokes: m(v), members: a(o(vs("pid", "name"))),
  rounds: m(o(vs("toPar", "thru", "complete", "out"))) });               // T6 — a multi-round total row: its per-round breakdown
const TEAM_BOARD = o({ competition: v, rows: a(TEAM_ROW) });
const CELL = o({ ...vs("id", "round", "slot", "a", "b", "winner", "bye", "label", "needs", "holesPlayed", "leader", "phase"),
  decision: o(vs("how", "holes", "reason", "conceded", "byGolfer")) });
const ME = o({
  ...vs("pid", "name", "kind", "status", "reason", "wait", "waitPos", "checkedIn", "hcpIndex", "hcpSource", "courseHcp", "playingHcp", "flight", "group",
    "teeTime", "round", "roundCode", "canScoreNow", "start", "showName", "seriesLinked"),
  cut: o(vs("after", "made")),
  penalties: a(o(vs("id", "strokes", "hole", "reason", "at", "round"))),   // the viewer's OWN entry only
  scores: m(v),
});
export const EVENT_PUBLIC: Sch = o({
  ...vs("ok", "code", "env", "status", "rev", "regOpen", "startedAt", "cur", "multi", "cutText", "firstHole", "eligibilityText", "series"),
  cfg: o({
    ...vs("name", "startsAt", "tz", "format", "allowance", "maxHcp", "regClosesAt", "capacity", "waitlist", "guests", "groupSize", "teeInterval",
      "tieBreak", "rounds", "checkin", "series", "prizePlaces"),
    course: COURSE, flights: a(o(vs("name", "max"))), laterRounds: a(o({ startsAt: v, course: COURSE })), cut: CUT,
    start: START, eligibility: o(vs("minIndex", "maxIndex", "requireIndex")), skins: o(vs("competition")), match: MATCH_RULE, team: TEAM_RULE,
  }),
  frozen: o({ ...vs("at", "method", "allowance", "maxHcp", "format", "tieBreak", "rounds"), flights: a(o(vs("name", "max"))), course: COURSE, cut: CUT }),
  suspended: STOP, cancelled: STOP,
  rounds: a(o({ ...vs("n", "code", "status", "startsAt", "startedAt", "completedAt", "count", "shortReason", "pending"),
    course: o(vs("name", "teeName", "holes", "par")), suspended: STOP, cancelled: STOP })),       // never the delivery `gate` internals
  agg: a(AGG), boards: a(BOARD), unreadable: a(v),
  playoffs: a(o({ ...vs("id", "competition", "flight", "pos", "method", "detail", "at"), order: a(v) })),
  shortRule: a(v),
  officialLog: a(o(vs("version", "at", "kind", "reason"))),
  cutRule: CUT,
  counts: o(vs("entered", "waitlist", "checkedIn")),
  groups: a(o({ ...vs("group", "teeTime", "start"), players: a(o(vs("pid", "name", "playingHcp", "checkedIn"))),
    match: o(vs("id", "bye", "label")), teams: a(o({ id: v, pids: a(v) })) })),
  official: o({ ...vs("version", "at", "reason", "rule"), boards: a(BOARD), agg: a(AGG) }),
  hcpSources: m(v),
  field: a(o({ ...vs("pid", "name", "playingHcp", "flight", "group", "status"), cut: o(vs("after", "made")) })),
  me: ME,
  start: START,
  skins: o({ ...vs("competition", "round", "settled"), holes: a(o(vs("num", "settled", "winner", "score", "tie", "winnerName"))), leaders: a(o(vs("pid", "name", "skins"))) }),
  courses: a(o(vs("n", "name", "teeName"))),
  match: o({
    ...vs("seeded", "mode", "stale", "mySide", "pairMode"),
    rule: MATCH_RULE, seeds: a(v), names: m(v), pairs: m(a(v)),
    bracket: o({ ...vs("rounds", "champion"), names: a(v), matches: a(a(CELL)) }),
    me: o({ ...vs("opp", "progress", "matchId", "opponent", "bye", "label", "leader", "round", "won"),
      live: o({ ...vs("round", "roundCode", "mySide", "count", "calc", "calcV" /* WHS8: exact calc version (harmless) */), sides: o({ A: a(v), B: a(v) }), ch: m(v),
        decided: o(vs("won", "label")), concede: o(vs("pid", "undoUntil")),
        // WHS8 — foursomes team ball, the viewer's OWN pair only (me.live exists only for an entrant in that match; the
        // Worker narrows both to the viewer's side): unresolved conflicts with their two cards, and the committee's
        // resolutions as value + the card values they bind to (never who resolved it, when, or the reason).
        conflicts: a(o({ hole: v, cards: a(o(vs("pid", "name", "v"))) })),
        fsRes: m(m(o({ v, cards: m(v) }), /^\d{1,2}$/), /^[A-Za-z0-9_\-]{1,60}\+[A-Za-z0-9_\-]{1,60}$/) }) }),
  }),
  team: o({
    ...vs("label", "ruleText", "allowanceText", "multi", "fixed", "mine"),
    rule: TEAM_RULE, boards: a(TEAM_BOARD), teams: a(o({ ...vs("id", "group", "name"), pids: a(v) })),
    rounds: a(o({ ...vs("n", "status", "official", "at"), boards: a(TEAM_BOARD) })),
    official: o(vs("version", "at")),
  }),
  share: o(vs("names")),
  privacy: o(vs("names", "you")),
  // added by the Worker route / the spectator hub (role fields of THIS viewer, never anyone else's)
  ...vs("role", "canManage", "canBoard", "orgId", "organizer"),
  owner: o(vs("kind", "facilityId")),
  live: o(vs("t", "exp")),
});

// ---------------------------------------------------------------- WATCH_PUBLIC / TV_TOUR_PUBLIC / SERIES_PUBLIC
const PUB_ROW = o(vs("pos", "name", "toPar", "thru"));
export const WATCH_PUBLIC: Sch = o({
  ...vs("ok", "name", "status", "official", "updated", "course", "format", "series"),
  round: o(vs("n", "of", "status")),
  bracket: o({ champion: v, names: a(v), matches: a(a(o(vs("a", "b", "winner", "leader", "bye", "label")))) }),
  team: o({ label: v, boards: a(o({ competition: v, rows: a(PUB_ROW) })) }),
  boards: a(o({ ...vs("competition", "flight"), rows: a(PUB_ROW) })),
  seriesBoard: o({ ...vs("name", "events", "upcoming"), rows: a(o(vs("pos", "name", "points", "events"))) }),
});
export const TV_TOUR_PUBLIC: Sch = o({ ...vs("ok", "club"), boards: a(o({ ...(WATCH_PUBLIC as any).f, sid: v })) }); // CUP9: sid = opaque live-socket id
const SERIES_ROW = o({ ...vs("key", "name", "pos", "posLabel", "points", "events", "best", "wins"), perEvent: m(v) });
export const SERIES_PUBLIC: Sch = o({
  ...vs("ok", "series", "error"),
  events: a(o(vs("code", "name", "at", "field"))), upcoming: a(o(vs("code", "name", "at"))),
  rows: a(SERIES_ROW), flights: a(o({ name: v, rows: a(SERIES_ROW) })),
});

// ---------------------------------------------------------------- CUP_PUBLIC (Ryder Cup state, non-staff) — CUP9
// Roster ids ("acct_<accountId>" for account golfers) and commissioners' `acct` are the Cup's structural identifiers
// (seat binding, "is this me"), so they stay; who appointed whom (`by`, an account id) does not.
const CUP_HOLE = o(vs("num", "par", "si", "yards"));
const CUP_COURSE = o({ ...vs("id", "catalogCourseId", "name", "where", "lat", "lng", "teeName", "teeCategory", "layout", "rating", "slope", "teeTotal", "catalogVersion", "addedAt"), holes: a(CUP_HOLE), nines: a(v), qa: o({ ...vs("ok", "warnings", "geometry"), errors: a(v) }) });
const CUP_STAT = o(vs("putts", "fir", "fwMiss"));
export const CUP_PUBLIC: Sch = o({
  ...vs("code", "name", "method", "scoring", "createdAt", "schemaVersion", "defaultCourseId", "statsOn", "statEntryMode", "teamMode",
    "holder", "finalizedAt", "clubRun", "unfinished"),
  course: CUP_COURSE,
  courses: m(CUP_COURSE),
  teams: o({ A: o(vs("name", "color")), B: o(vs("name", "color")) }),
  roster: a(o(vs("id", "name", "hcp", "hx", "hcpSet", "hcp0", "team"))),
  captains: o(vs("A", "B")),
  draft: o(vs("first", "turn", "started")),
  sessions: a(o(vs("id", "name", "format", "order", "startedAt", "courseId", "courseLockedAt", "lockedMethod", "lockedScoring", "frozenLegacy", "calc"))),
  matches: a(o({
    ...vs("id", "sessionId", "format", "rev", "frozenLegacy", "calc"),
    sideA: a(v), sideB: a(v),
    scores: m(a(v)),
    stats: m(m(CUP_STAT)),
    statBy: m(m(o(vs("putts", "fir")))),
    lockedHcps: m(v), lockedCh: m(v),
    conc: m(v, /^\d{1,2}$/),
    concede: o(vs("side", "by", "at", "undoUntil")),
  })),
  chat: a(o(vs("id", "name", "by", "text", "ts"))),
  audit: a(o(vs("ts", "matchId", "slot", "hole", "from", "to", "reason", "key"))),
  // [P9-INTEG] PAR9 audited course-card corrections: players' screens overlay them on the immutable snapshot
  // (src/lib/courseRecon.ts applyCorrections), so the corrected par/SI must reach non-staff readers. Who corrected it
  // (`by`) and the commissioner-facing impact analysis stay staff-only.
  courseCorrections: a(o({ ...vs("id", "at", "reason", "evidence", "snapshotId"), holes: a(o(vs("num", "field", "from", "to"))) })),
  commissioners: a(o(vs("cid", "acct", "name", "role", "since"))),
  roleAudit: a(o(vs("ts", "op", "byName", "cid", "name", "detail"))),
});

// Convenience wrappers (one name per surface, so call sites read as what they protect).
export const publicRound = (st: any) => shape(st, ROUND_PUBLIC);
export const publicEvent = (view: any) => shape(view, EVENT_PUBLIC);
export const publicWatch = (p: any) => shape(p, WATCH_PUBLIC);
export const publicTvTour = (p: any) => shape(p, TV_TOUR_PUBLIC);
export const publicSeries = (p: any) => shape(p, SERIES_PUBLIC);
export const publicCup = (st: any) => shape(st, CUP_PUBLIC); // CUP9
