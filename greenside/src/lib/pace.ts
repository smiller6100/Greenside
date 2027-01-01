// P5 — live course intelligence: pace of play, group spacing and bottleneck detection.
//
// PURE module (no React, no fetch, no Date.now() inside the math — `now` is always passed in) so the same
// logic serves the staff Live Course view, the ranger list, the clubhouse pace board, the public TV endpoint,
// historical reports and the worker's settings validation, and is unit-tested directly
// (worker/p5_pace_test.mjs, worker/p5_intel_test.mjs). It never scores anything: it consumes the hole a group
// is on (validated live GPS), how many holes it has scored, the outing's scheduled start, and — when the
// server has recorded them — authoritative per-hole progression timestamps (GolfRound `prog:<group>`).
// Unknown is never zero — a group with no usable start time reports status "unknown", never "on pace".
//
// Hole identity (F-B): a round's holes are an ordered layout. Scores and GPS reports are keyed by the hole's
// NUMBER (`course[i].num`, e.g. 10..18 for a back-nine round); pace math walks POSITIONS (1..N, play order);
// cross-event spacing compares PHYSICAL hole ids (`<nine>:<pos in nine>` for named nines, else `#<num>`), so
// two 27-hole combinations that share a nine are spaced against each other on that nine and never confused
// on the nines they do not share.

export type PaceSettings = {
  targetMin18: number;    // expected minutes for 18 holes (par-weighted per hole); 9 holes = half
  behindMin: number;      // minutes behind expected position that count as "behind"; 2x = "well behind"
  stackGroups: number;    // this many groups on one hole = stacking (bottleneck)
  tightGapMin: number;    // gap to the group ahead below this = the group is held up (queue link)
  teeIntervalMin: number; // minutes between consecutive tee times for non-shotgun starts
};

export const DEFAULT_PACE: PaceSettings = { targetMin18: 255, behindMin: 10, stackGroups: 2, tightGapMin: 10, teeIntervalMin: 10 };

// GPS evidence rules (server + client agree): a fix counts as the group's CURRENT position only while fresh
// and reasonably accurate. Older or vaguer fixes are never used as the current hole.
export const GPS_FRESH_MS = 45000;
export const GPS_MAX_ACC_M = 50;
// A GPS-reported hole may run ahead of the scorecard (a group that has not entered scores yet) by at most
// this many holes; behind the scorecard it is stale (the golfer is looking back at an earlier hole).
export const GPS_MAX_AHEAD = 4;
// Two hole completions closer together than this are a batch entry (scores typed in later), not timing.
export const BATCH_MS = 90000;

// ---------------------------------------------------------------- provenance (F2) ----
// Every figure staff or the public see carries WHERE it came from. The vocabulary is deliberately narrow:
//   gps         a measured GPS observation: server-received, fresh (<= 45 s), accurate (<= 50 m) fix. It
//               proves where the DEVICE was and when; it does not by itself say which hole that is.
//   app-hole    the hole the golfer has open in the app, reported by the device alongside a fresh, accurate
//               fix and validated (in layout, on route, not behind / far ahead of the scorecard). Not geofenced.
//   score-time  the server receipt time of a score submission (first score / last member's score on a hole).
//   est-position a position inferred from holes scored (the next hole on the route), not observed.
//   est-wait    waiting time inferred from completion order (held up behind the group in front).
//   scheduled   the outing's scheduled tee time (an input, not an observation).
//   observed    WS-F: a physical observation: a staff member (ranger / marshal) saw the group on a hole and
//               recorded it. Trusted for identity, but it ages: used as the position only for OBS_FRESH_MS.
// Rule: nothing estimated is ever labelled gps / app-hole / score-time / observed, and score-time is never
// called "measured" playing or waiting time (it is when a score reached the server, not when a shot was hit).
export type Prov = "gps" | "app-hole" | "score-time" | "est-position" | "est-wait" | "scheduled" | "observed" | "none";
export const PROV_LABEL: Record<Prov, string> = {
  observed: "Seen on the course by staff (recorded sighting)",
  gps: "Measured GPS fix",
  "app-hole": "Hole open in the golfer's app (device-reported, with a fresh GPS fix)",
  "score-time": "Score submission times",
  "est-position": "Estimated from holes scored",
  "est-wait": "Estimated waiting (from completion order)",
  scheduled: "Scheduled tee time",
  none: "No data",
};
// WS-F — short provenance tags for staff surfaces (the full PROV_LABEL is the tag's tooltip and the legend).
export const PROV_TAG: Record<Prov, string> = {
  observed: "Staff sighting", gps: "GPS fix", "app-hole": "App hole", "score-time": "Score times",
  "est-position": "Estimated", "est-wait": "Est. wait", scheduled: "Tee sheet", none: "No data",
};
// Legend order: strongest evidence first.
export const PROV_ORDER: Prov[] = ["observed", "gps", "app-hole", "score-time", "scheduled", "est-position", "est-wait"];
// A staff sighting is the group's position for this long, unless the scorecard has moved past it.
export const OBS_FRESH_MS = 15 * 60000;
export type Sighting = { hole: number; at: number; out?: number; in?: number }; // out / in: when staff sent the group off, and saw it finish

// Where a group's round comes from. Every live and report surface labels its rows with this.
export type PaceSource = "outing" | "tournament" | "league" | "cup" | "everyday";
export const PACE_SOURCES: PaceSource[] = ["outing", "tournament", "league", "cup", "everyday"];
export const SOURCE_LABEL: Record<PaceSource, string> = { outing: "Outing", tournament: "Tournament", league: "League", cup: "Ryder Cup", everyday: "Everyday group" };
export const normSource = (x: unknown): PaceSource => (PACE_SOURCES as string[]).includes(String(x)) ? (x as PaceSource) : "outing";

// GPS fix age (ms) — null when the fix carries no usable time. A missing, zero or non-numeric timestamp is
// NEVER fresh (it must not fall through to age 0). Every consumer (staff map, roster chips, clubhouse,
// pace adapter) goes through these two helpers.
export function fixAgeMs(fix: { ts?: unknown } | null | undefined, now: number): number | null {
  const ts = Number(fix?.ts);
  return Number.isFinite(ts) && ts > 0 ? now - ts : null;
}
// Fresh = has a time, not more than 5 s in the future (clock skew) and not older than the window.
export function isFreshFix(fix: { ts?: unknown } | null | undefined, now: number, windowMs = GPS_FRESH_MS): boolean {
  const a = fixAgeMs(fix, now);
  return a != null && a >= -5000 && a <= windowMs;
}

const clampInt = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};

// Shared validation (client form + Organization DO). Out-of-range values clamp; garbage falls back to default.
export function normPaceSettings(x: any): PaceSettings {
  const s = x && typeof x === "object" ? x : {};
  return {
    targetMin18: clampInt(s.targetMin18, 150, 360, DEFAULT_PACE.targetMin18),
    behindMin: clampInt(s.behindMin, 3, 45, DEFAULT_PACE.behindMin),
    stackGroups: clampInt(s.stackGroups, 2, 6, DEFAULT_PACE.stackGroups),
    tightGapMin: clampInt(s.tightGapMin, 0, 30, DEFAULT_PACE.tightGapMin),
    teeIntervalMin: clampInt(s.teeIntervalMin, 0, 20, DEFAULT_PACE.teeIntervalMin),
  };
}

export const fmtDuration = (min: number) => {
  const m = Math.round(min); const h = Math.floor(m / 60);
  return h ? `${h}h ${String(m % 60).padStart(2, "0")}m` : `${m} min`;
};

// Expected minutes per hole position (index 0 = first hole of the layout), distributed by par so a par 5
// gets more time than a par 3. Missing pars read as 4. The round target scales with the layout length.
export function holeMinutes(pars: number[], targetMin18: number): number[] {
  const p = pars.map((x) => (Number.isFinite(x) && x >= 3 && x <= 6 ? x : 4));
  const total = p.reduce((a, b) => a + b, 0) || 1;
  const target = targetMin18 * (p.length / 18);
  return p.map((x) => (target * x) / total);
}

// ---------------------------------------------------------------- layout identity ----

export type LayoutHole = { pos: number; num: number; nine: string; pid: string; par: number };
export type Layout = { holes: LayoutHole[]; key: string };

// A round's layout from its course array. `num` is the scoring/GPS key; `pid` is the physical identity.
export function layoutOf(course: any): Layout {
  const arr: any[] = Array.isArray(course) ? course : [];
  const inNine: Record<string, number> = {};
  const holes = arr.map((h: any, i: number) => {
    const n = Number(h?.num);
    const num = Number.isInteger(n) && n >= 1 && n <= 36 ? n : i + 1;
    const nine = typeof h?.nine === "string" ? h.nine.trim().slice(0, 30) : "";
    const pid = nine ? `${nine}:${(inNine[nine] = (inNine[nine] || 0) + 1)}` : `#${num}`;
    return { pos: i + 1, num, nine, pid, par: Number(h?.par) };
  });
  const nines = [...new Set(holes.map((h) => h.nine).filter(Boolean))];
  const key = holes.length === 0 ? "none"
    : nines.length ? `${nines.join("+")}`
    : `${holes.length}h:${holes[0].num}-${holes[holes.length - 1].num}`;
  return { holes, key };
}

// Hole NUMBER → layout POSITION (1..N); 0 when the number is not in this layout. A layout whose holes carry
// no numbers falls back to position = number.
export function posOfNum(layout: Layout | null | undefined, num: number): number {
  if (!Number.isFinite(num) || num < 1) return 0;
  if (!layout || !layout.holes.length) return Math.round(num);
  const h = layout.holes.find((x) => x.num === num);
  return h ? h.pos : 0;
}

// "10" | "10A" | "1B" → starting hole POSITION + wave (A=0, B=1 …). The label names a hole NUMBER when the
// layout carries numbers (a back-nine round starting "10" starts at position 1); else a position.
export function parseStartHole(label: unknown, holes: number, nums?: number[]): { hole: number; wave: number } | null {
  const m = String(label ?? "").trim().toUpperCase().match(/^(\d{1,2})([A-D])?$/);
  if (!m) return null;
  const n = Number(m[1]);
  let hole = 0;
  if (nums && nums.length) { const i = nums.indexOf(n); hole = i >= 0 ? i + 1 : 0; }
  else hole = n >= 1 && n <= holes ? n : 0;
  if (!hole) return null;
  return { hole, wave: m[2] ? m[2].charCodeAt(0) - 65 : 0 };
}

// The order a group plays the hole POSITIONS: start → last → wrap to 1 (shotgun / split tees / back-nine starts).
export function routeFrom(startHole: number, holes: number): number[] {
  const r: number[] = [];
  for (let i = 0; i < holes; i++) r.push(((startHole - 1 + i) % holes) + 1);
  return r;
}

// Scheduled tee time for each group of one outing. Every (start hole, wave) is its own tee queue: groups that
// share a tee + wave go off one interval apart in group order; different tees go off together (shotgun); a
// later wave starts one interval per wave later. Unlabelled groups queue on the first tee. This one rule
// covers sequential tee times, split tees (1 and 10), shotgun and double-shotgun starts.
export function teeTimes(groupIds: string[], groupStarts: Record<string, string> | undefined, startAt: number | null, holes: number, s: PaceSettings, nums?: number[]): Record<string, { teeAt: number | null; startHole: number }> {
  const out: Record<string, { teeAt: number | null; startHole: number }> = {};
  const sorted = [...groupIds].sort((a, b) => (Number(a) - Number(b)) || a.localeCompare(b));
  const queue: Record<string, number> = {};
  const labelled = sorted.filter((g) => parseStartHole(groupStarts?.[g], holes, nums));
  const plain = sorted.filter((g) => !parseStartHole(groupStarts?.[g], holes, nums));
  for (const g of [...labelled, ...plain]) {
    const sh = parseStartHole(groupStarts?.[g], holes, nums) || { hole: 1, wave: 0 };
    if (startAt == null || !Number.isFinite(startAt)) { out[g] = { teeAt: null, startHole: sh.hole }; continue; }
    const q = `${sh.hole}|${sh.wave}`;
    const rank = queue[q] || 0; queue[q] = rank + 1;
    out[g] = { teeAt: startAt + (sh.wave + rank) * s.teeIntervalMin * 60000, startHole: sh.hole };
  }
  return out;
}

// ---------------------------------------------------------------- recorded progression ----

// Server-recorded per-group progression (GolfRound `prog:<group>`), keyed by hole NUMBER. All times are
// server receipt times (ms). s = first score for the hole by any member; c = the moment every current member
// had a score (hole complete); gf/gl = first/last accurate, fresh, consented GPS report on that hole.
export type HoleProg = { s?: number; c?: number; gf?: number; gl?: number };
export type GroupProg = { h: Record<string, HoleProg>; first?: number; upd?: number };

export type HoleTiming = {
  num: number; pid: string;
  arriveAt: number | null; arriveSrc: "score" | "gps" | "start" | null;
  completeAt: number | null; batch: boolean;
  durMin: number | null;          // measured playing+waiting time on the hole (null = not measurable)
};
export type Timeline = {
  holes: HoleTiming[];            // in route (play) order
  startAt: number | null; startSrc: "gps" | null;
  finishAt: number | null;
  measured: number;               // holes with a measurable duration
};

// Derive a group's timeline from its recorded progression along its route. Nothing is invented: a hole with
// no completion stamp, or one entered in a batch, has no duration.
export function groupTimeline(prog: GroupProg | null | undefined, routeNums: number[], routePids: string[], teeAt: number | null): Timeline {
  const h = (prog && prog.h) || {};
  const c = routeNums.map((n) => { const v = Number(h[String(n)]?.c); return Number.isFinite(v) && v > 0 ? v : null; });
  const batch = c.map((t, i) => t != null && ((i > 0 && c[i - 1] != null && Math.abs(t - c[i - 1]!) < BATCH_MS) || (i + 1 < c.length && c[i + 1] != null && Math.abs(c[i + 1]! - t) < BATCH_MS)));
  // Actual start: the first accurate GPS report on the starting hole, if it precedes that hole's completion
  // and is not implausibly early (practice green / car park reports before the tee window are ignored).
  const g0 = Number(h[String(routeNums[0])]?.gf);
  let startAt: number | null = null;
  if (Number.isFinite(g0) && g0 > 0 && (c[0] == null || g0 < c[0]!) && (teeAt == null || g0 >= teeAt - 30 * 60000)) startAt = g0;
  const holes: HoleTiming[] = routeNums.map((num, i) => {
    let arriveAt: number | null = null, arriveSrc: HoleTiming["arriveSrc"] = null;
    if (i === 0) { if (startAt != null) { arriveAt = startAt; arriveSrc = "start"; } }
    else if (c[i - 1] != null && !batch[i - 1]) { arriveAt = c[i - 1]; arriveSrc = "score"; }
    else { const gf = Number(h[String(num)]?.gf); if (Number.isFinite(gf) && gf > 0) { arriveAt = gf; arriveSrc = "gps"; } }
    let durMin: number | null = null;
    if (arriveAt != null && c[i] != null && !batch[i]) { const d = (c[i]! - arriveAt) / 60000; if (d > 0.5 && d < 90) durMin = d; }
    return { num, pid: routePids[i] || `#${num}`, arriveAt, arriveSrc, completeAt: c[i], batch: batch[i], durMin };
  });
  const last = c[c.length - 1];
  return { holes, startAt, startSrc: startAt != null ? "gps" : null, finishAt: last ?? null, measured: holes.filter((x) => x.durMin != null).length };
}

// ---------------------------------------------------------------- live pace ----

export type GpsEvidence = { hole: number; ts: number; acc?: number | null } | null;

export type PaceGroupIn = {
  key: string;            // unique (eventCode + groupId)
  eventCode: string;
  groupId: string;
  label: string;
  courseKey: string;      // physical facility; spacing/bottlenecks are only compared within one facility
  pars: number[];         // per hole POSITION
  thru: number;           // holes scored
  gpsHole: number;        // validated live GPS hole NUMBER (0 = none)
  done: boolean;
  teeAt: number | null;   // ms; scheduled tee time (null = unknown)
  startHole: number;      // starting POSITION (1 for standard starts)
  nums?: number[];        // hole number per position (absent = 1..N)
  pids?: string[];        // physical hole id per position (absent = "#<num>")
  layoutKey?: string;
  prog?: GroupProg | null;   // recorded progression (absent = estimate only)
  gpsNote?: string;          // why a GPS report was not used (stale / inaccurate / unknown hole)
  src?: PaceSource;          // F2 — where the round comes from (outing, tournament, league, Cup, everyday)
  seen?: Sighting | null;    // WS-F — latest staff sighting (hole NUMBER + server time), if any
  startSrc?: "tee-sheet" | "progression" | "default"; // [INTEL8] how the starting hole is known
  maybeSame?: string[];      // [INTEL8] keys of groups that may be this same group (unproven): never spaced against it
};

export type PaceStatus = "ahead" | "onpace" | "behind" | "wellbehind" | "notstarted" | "done" | "unknown";
export type Confidence = "confirmed" | "suspected" | "none";

export type PaceGroupOut = PaceGroupIn & {
  curHole: number;        // hole NUMBER being played (0 = not started)
  curPid: string;         // physical id of that hole
  progress: number;       // holes completed along the route
  status: PaceStatus;
  deltaMin: number | null;     // + behind / - ahead of expected
  elapsedMin: number | null;
  expectedMin: number | null;  // expected elapsed at the current position
  finishAt: number | null;     // projected finish (ms)
  basis: "measured" | "estimated" | null;   // measured = from recorded completion times; estimated = mid-hole assumption
  posSource: "gps" | "observed" | "score" | null; // where the current hole came from (app hole, staff sighting, holes scored)
  anchor: "actual" | "scheduled" | "first-hole" | null; // pace clock: GPS start, scheduled tee, or (no tee time) first hole's completion
  prov: { position: Prov; pace: Prov; start: Prov }; // F2 — provenance of the hole shown, the pace verdict and the pace clock
  startDelayMin: number | null;             // measured start minus scheduled tee (late start), when known
  timeline: Timeline | null;
  ahead: { key: string; label: string; holes: number; minutes: number } | null;  // gap to the group ahead
  blockedByKey: string | null; // the group ahead is within the tight gap: this group is held up, not free-running
  rootKey: string | null;      // front of the queue this group is in (the first group with open space ahead)
  waitingBehind: number;       // groups queued behind this group (when it is the cause)
  isCause: boolean;
  causeConfidence: Confidence;
  sentOff?: number;            // staff sent the group off at this time (ms)
};

export type Bottleneck = {
  courseKey: string;
  hole: number;           // hole NUMBER at the front of the queue (in the front group's layout)
  pid: string;
  groups: string[];       // every group in the queue (front first, then downstream in order)
  queue: string[];        // same as groups — explicit propagation order upstream → downstream
  causeKey: string | null;
  causeLabel: string | null;
  causeDeltaMin: number | null;
  confidence: Confidence;               // cause confidence: confirmed (measured) / suspected (estimated) / none
  evidence: "observed" | "estimated";   // congestion itself: positions from GPS / recorded times, or estimated
  causeBasis?: "measured" | "estimated" | null;   // WS-F — the cause's pace basis (score times vs estimate)
  causeSeen?: "gps" | "observed" | "score" | null; // WS-F — how the cause's position is known
  reason: "stacked" | "tight-gap";
};

const isActive = (g: { status: PaceStatus; curHole: number }) => g.curHole > 0 && g.status !== "done" && g.status !== "notstarted";
export const isBehind = (s: PaceStatus) => s === "behind" || s === "wellbehind";

export type Geo = { route: number[]; nums: number[]; pids: string[]; mins: number[]; cum: number[]; holes: number };
// Route geometry for one group: play-order positions, hole numbers, physical ids and expected minutes.
export function geoOf(g: PaceGroupIn, s: PaceSettings): Geo {
  const holes = g.pars.length || 18;
  const nums = g.nums && g.nums.length === holes ? g.nums : Array.from({ length: holes }, (_, i) => i + 1);
  const route = routeFrom(g.startHole >= 1 && g.startHole <= holes ? g.startHole : 1, holes);
  const mins = holeMinutes(g.pars.length ? g.pars : new Array(18).fill(4), s.targetMin18);
  const cum: number[] = [0];
  route.forEach((p, i) => cum.push(cum[i] + mins[p - 1]));
  const pids = route.map((p) => (g.pids && g.pids[p - 1]) || `#${nums[p - 1]}`);
  return { route, nums: route.map((p) => nums[p - 1]), pids, mins: route.map((p) => mins[p - 1]), cum, holes };
}

// A sighting recorded before the group's tee window (a previous round's mark) is not about this round.
const teeOk = (g: PaceGroupIn, at: number) => g.teeAt == null || at >= g.teeAt - 30 * 60000;

/** A starter's word is a fact, not a plan: the group's clock runs from when it was sent off. A mark from another day is not about this round. */
type WithStart = PaceGroupIn & { sentOff?: number };
function byStaff(g: PaceGroupIn, now: number): WithStart {
  const x = g.seen, ok = (t: any) => Number.isFinite(t) && t > 0 && t <= now + 5000; if (!x || !(ok(x.out) || ok(x.in))) return g;
  const out = ok(x.out) && Math.abs(x.out! - (g.teeAt ?? x.out!)) < 6 * 3600_000 ? x.out! : 0, fin = ok(x.in) && x.in! >= (out || (g.teeAt ?? 0)) ? x.in! : 0;
  return { ...g, ...(out ? { sentOff: out } : {}), ...(fin ? { done: true } : {}) };
}
export function computePace(groupsIn: PaceGroupIn[], now: number, settings: PaceSettings = DEFAULT_PACE) {
  const s = normPaceSettings(settings), groups = groupsIn.map((g) => byStaff(g, now));
  const geo = new Map<string, Geo>();
  const out: PaceGroupOut[] = groups.map((g) => {
    const G = geoOf(g, s); geo.set(g.key, G);
    const holes = G.holes;
    const timeline = g.prog ? groupTimeline(g.prog, G.nums, G.pids, g.teeAt) : null;
    const base: PaceGroupOut = { ...g, curHole: 0, curPid: "", progress: 0, status: "unknown", deltaMin: null, elapsedMin: null, expectedMin: null, finishAt: null, basis: null, posSource: null, anchor: null, prov: { position: "none", pace: "none", start: g.teeAt != null ? "scheduled" : "none" }, startDelayMin: null, timeline, ahead: null, blockedByKey: null, rootKey: null, waitingBehind: 0, isCause: false, causeConfidence: "none" };
    if (g.done) return { ...base, status: "done" as PaceStatus, progress: holes, finishAt: timeline?.finishAt ?? null, prov: { ...base.prov, pace: (timeline?.finishAt != null ? "score-time" : "none") as Prov } };
    const scored = Math.min(holes - 1, Math.max(0, g.thru));
    // GPS is used as the current hole only when it is on this group's route, not behind its scorecard
    // (stale / looking back) and not implausibly far ahead of it.
    let gpsIdx = g.gpsHole > 0 ? G.nums.indexOf(g.gpsHole) : -1;
    let gpsNote = g.gpsNote;
    if (gpsIdx >= 0 && g.thru > 0 && gpsIdx < scored) { gpsIdx = -1; gpsNote = "behind-scores"; }
    else if (gpsIdx >= 0 && gpsIdx > scored + GPS_MAX_AHEAD) { gpsIdx = -1; gpsNote = "far-ahead"; }
    else if (g.gpsHole > 0 && gpsIdx < 0 && !gpsNote) gpsNote = "not-on-route";
    // WS-F — a fresh staff sighting is the position when there is no usable app hole. Same plausibility rules
    // as GPS: on the route, not behind the scorecard, not far ahead of it, not from the future.
    let obsIdx = -1;
    const sg = g.seen;
    if (gpsIdx < 0 && sg && Number.isFinite(sg.at) && sg.at <= now + 5000 && now - sg.at <= OBS_FRESH_MS && (teeOk(g, sg.at))) {
      const i = G.nums.indexOf(Number(sg.hole));
      if (i >= 0 && !(g.thru > 0 && i < scored) && i <= scored + GPS_MAX_AHEAD) obsIdx = i;
    }
    const started = gpsIdx >= 0 || obsIdx >= 0 || g.thru > 0;
    if (!started && !g.sentOff) return { ...base, gpsNote, status: "notstarted" as PaceStatus };
    // sent off, and nothing heard since: on its first hole for a while, then somewhere; how fast it plays is not known
    if (!started) { const near = now - g.sentOff! <= OBS_FRESH_MS; return { ...base, gpsNote, ...(near ? { curHole: G.nums[0], curPid: G.pids[0], posSource: "observed" as const } : {}), elapsedMin: Math.max(0, now - g.sentOff!) / 60000, anchor: "actual" as const, startDelayMin: g.teeAt != null ? (g.sentOff! - g.teeAt) / 60000 : null, prov: { position: (near ? "observed" : "none") as Prov, pace: "none" as Prov, start: "observed" as Prov } }; }
    const progress = gpsIdx >= 0 ? gpsIdx : obsIdx >= 0 ? obsIdx : scored;
    const curHole = G.nums[progress], curPid = G.pids[progress];
    const posSource = gpsIdx >= 0 ? "gps" as const : obsIdx >= 0 ? "observed" as const : "score" as const;
    const pos = { ...base, gpsNote, curHole, curPid, progress, posSource, prov: { ...base.prov, position: (posSource === "gps" ? "app-hole" : posSource === "observed" ? "observed" : "est-position") as Prov } };
    // Pace clock: a measured start that is LATER than the scheduled tee (a late start) anchors pace; the
    // late start itself is reported separately so a starter delay is not charged to the group's play.
    // F2 — with no tee time at all (everyday rounds, leagues, Cup matches) the clock starts from the first
    // hole's recorded completion (score-time) less that hole's allowance; without that stamp pace stays unknown.
    const ts = timeline?.startAt ?? null;
    const h0 = timeline?.holes[0];
    if (g.teeAt == null && !g.sentOff && !(h0 && h0.completeAt != null && !h0.batch)) return { ...pos, status: "unknown" as PaceStatus };
    const teeAt = g.sentOff ?? g.teeAt ?? (h0!.completeAt! - G.mins[0] * 60000);
    const off = g.sentOff ?? ts, startDelayMin = off != null && g.teeAt != null ? (off - g.teeAt) / 60000 : null;
    const anchorAt = g.sentOff ?? (ts != null && ts > teeAt ? ts : teeAt);
    const anchor = g.sentOff ? "actual" as const : g.teeAt == null ? "first-hole" as const : ts != null && ts > teeAt ? "actual" as const : "scheduled" as const;
    const startProv: Prov = g.sentOff ? "observed" : anchor === "first-hole" ? "score-time" : anchor === "actual" ? "app-hole" : "scheduled";
    const elapsedMin = (now - anchorAt) / 60000;
    // An implausible elapsed time (e.g. a start time far in the past) is unknown, never "3000 min behind".
    if (elapsedMin < -5 || elapsedMin > G.cum[holes] * 2.5 + 60) return { ...pos, status: "unknown" as PaceStatus, prov: { ...pos.prov, start: startProv } };
    let expectedMin = G.cum[progress] + G.mins[progress] / 2;
    let deltaMin = elapsedMin - expectedMin;
    let basis: "measured" | "estimated" = "estimated";
    // Measured: when the last completed hole carries a real (non-batch) completion stamp, pace at that moment
    // is exact; time on the current hole only counts once it exceeds the hole's allowance.
    const last = progress - 1 >= 0 ? timeline?.holes[progress - 1] : null;
    if (last && last.completeAt != null && !last.batch && last.completeAt <= now) {
      const atLast = (last.completeAt - anchorAt) / 60000 - G.cum[progress];
      const on = (now - last.completeAt) / 60000;
      deltaMin = atLast + Math.max(0, on - G.mins[progress]);
      expectedMin = elapsedMin - deltaMin;
      basis = "measured";
    }
    const status: PaceStatus = deltaMin >= 2 * s.behindMin ? "wellbehind" : deltaMin >= s.behindMin ? "behind" : deltaMin <= -s.behindMin ? "ahead" : "onpace";
    const finishAt = now + Math.max(0, G.cum[holes] - G.cum[progress] - G.mins[progress] / 2) * 60000;
    const prov = { position: pos.prov.position, pace: (basis === "measured" ? "score-time" : "est-position") as Prov, start: startProv };
    return { ...pos, status, deltaMin, elapsedMin, expectedMin, finishAt, basis, anchor, startDelayMin, prov };
  });

  // ---- spacing: the nearest group ahead on this group's remaining route (same facility, physical holes) ----
  const active = out.filter(isActive);
  for (const b of active) {
    const G = geo.get(b.key)!;
    const bi = b.progress;
    let best: { g: PaceGroupOut; d: number } | null = null;
    for (const a of active) {
      if (a === b || a.courseKey !== b.courseKey) continue;
      if (a.maybeSame?.includes(b.key) || b.maybeSame?.includes(a.key)) continue; // [INTEL8] possibly the same group
      const ai = G.pids.indexOf(a.curPid);
      if (ai < 0) continue;
      const d = ai - bi;
      if (d < 0) continue;
      // Same hole: the earlier tee time is the group in front (ties fall back to key order).
      if (d === 0 && !((a.teeAt ?? Infinity) < (b.teeAt ?? Infinity) || ((a.teeAt ?? 0) === (b.teeAt ?? 0) && a.key < b.key))) continue;
      if (!best || d < best.d || (d === best.d && (a.teeAt ?? 0) > (best.g.teeAt ?? 0))) best = { g: a, d };
    }
    if (best) {
      const minutes = best.d === 0 ? 0 : (G.cum[bi + best.d] + G.mins[bi + best.d] / 2) - (G.cum[bi] + G.mins[bi] / 2);
      b.ahead = { key: best.g.key, label: best.g.label, holes: best.d, minutes: Math.max(0, minutes) };
      // Held up: on the same hole as the group ahead, or within the tight gap behind it.
      if (best.d === 0 || minutes < s.tightGapMin) b.blockedByKey = best.g.key;
    }
  }

  // ---- queues: follow "held up by" links to the front group (the first with open space ahead) ----
  const byKey = new Map(out.map((g) => [g.key, g]));
  for (const g of active) {
    const seen = new Set<string>([g.key]);
    let cur = g;
    while (cur.blockedByKey) {
      const nx = byKey.get(cur.blockedByKey)!;
      if (seen.has(nx.key)) { cur = null as any; break; } // a closed loop (full shotgun field): no front group
      seen.add(nx.key); cur = nx;
    }
    g.rootKey = cur ? cur.key : null;
  }
  const queues = new Map<string, PaceGroupOut[]>();
  for (const g of active) if (g.rootKey && (g.blockedByKey || active.some((x) => x.blockedByKey && x.rootKey === g.key))) (queues.get(g.rootKey) || queues.set(g.rootKey, []).get(g.rootKey)!).push(g);
  // Closed loops (every group held by the next): congestion around the whole loop, no front, no cause.
  const loopGroups = active.filter((g) => g.blockedByKey && !g.rootKey);

  const bottlenecks: Bottleneck[] = [];
  // Evidence for the congestion itself: each group's position is backed by something recorded (an app hole,
  // a staff sighting or score submission times), not inferred from the mid-hole assumption.
  const observed = (g: PaceGroupOut) => g.posSource === "gps" || g.posSource === "observed" || g.basis === "measured";
  // WS-F — "confirmed" needs BOTH score submission times behind the pace figure AND a position seen on the
  // course (app hole or staff sighting). Score timing alone is a likely cause, to be confirmed on course.
  const seenOnCourse = (g: PaceGroupOut) => g.posSource === "gps" || g.posSource === "observed";
  const mkBn = (front: PaceGroupOut, members: PaceGroupOut[], rootIsFront: boolean) => {
    const ordered = [...members].sort((x, y) => (x.key === front.key ? -1 : y.key === front.key ? 1 : 0) || ((y.progress - x.progress) || ((x.teeAt ?? 0) - (y.teeAt ?? 0))));
    // Flag only meaningful congestion: enough groups stacked on one hole, or a hole-gap link behind a
    // group that is itself behind pace (the original tight-gap rule).
    const perHole = new Map<string, number>();
    for (const m of ordered) perHole.set(m.curPid, (perHole.get(m.curPid) || 0) + 1);
    const stacked = Math.max(...perHole.values()) >= s.stackGroups;
    const tightLink = ordered.some((m) => m.blockedByKey && m.ahead && m.ahead.holes > 0 && isBehind(byKey.get(m.blockedByKey)!.status));
    if (!stacked && !tightLink) return;
    const evidence = ordered.every(observed) ? "observed" as const : "estimated" as const;
    // Cause: only the FRONT group can be the cause (everyone behind it is held up). It must itself be
    // behind pace; a front group on pace means the field is simply full — congestion without a cause.
    const cause = rootIsFront && isBehind(front.status) ? front : null;
    const confidence: Confidence = !cause ? "none" : (cause.basis === "measured" && seenOnCourse(cause) ? "confirmed" : "suspected");
    if (cause) {
      cause.isCause = true; cause.causeConfidence = confidence;
      cause.waitingBehind = Math.max(cause.waitingBehind, ordered.length - 1);
    }
    const keys = ordered.map((m) => m.key);
    bottlenecks.push({ courseKey: front.courseKey, hole: front.curHole, pid: front.curPid, groups: keys, queue: keys, causeKey: cause?.key ?? null, causeLabel: cause?.label ?? null, causeDeltaMin: cause?.deltaMin ?? null, causeBasis: cause?.basis ?? null, causeSeen: cause?.posSource ?? null, confidence, evidence, reason: stacked ? "stacked" : "tight-gap" });
  };
  for (const [rk, members] of queues) mkBn(byKey.get(rk)!, members, true);
  if (loopGroups.length >= 2) mkBn(loopGroups.slice().sort((x, y) => (x.teeAt ?? 0) - (y.teeAt ?? 0))[0], loopGroups, false);
  bottlenecks.sort((x, y) => (y.groups.length - x.groups.length) || ((y.causeDeltaMin ?? 0) - (x.causeDeltaMin ?? 0)));
  return { groups: out, bottlenecks };
}

export type RangerMark = { at: number; by: string };
// WS-F — a ranger's recorded sighting of a group on a hole (Organization DO `rangerSeen`, keyed code:group).
export type RangerSeen = { hole: number; at: number; by?: string; out?: number; in?: number; note?: { text: string; at: number; by: string } };
export const RANGER_RECENT_MS = 30 * 60000;

// Ranger "Needs attention": groups behind pace or causing a backup. Groups not yet contacted (in the last
// 30 min) come first; within that, bottleneck causes first, then free-running slow groups, and only then
// groups that are behind but are themselves held up by the group ahead (contacting them will not help).
export function needsAttention(groups: PaceGroupOut[], ranger: Record<string, RangerMark>, now: number) {
  const rows = groups.filter((g) => isActive(g) && (g.isCause || isBehind(g.status))).map((g) => {
    const mark = ranger[`${g.eventCode}:${g.groupId}`] || null;
    const recent = !!mark && now - mark.at < RANGER_RECENT_MS && mark.at >= (g.teeAt ?? 0);
    const blocked = !g.isCause && !!g.blockedByKey;
    return { g, mark, recent, blocked };
  });
  rows.sort((x, y) => (Number(x.recent) - Number(y.recent)) || (Number(y.g.isCause) - Number(x.g.isCause)) || (Number(x.blocked) - Number(y.blocked)) || ((y.g.deltaMin ?? 0) - (x.g.deltaMin ?? 0)));
  return rows;
}

export const paceLabel = (g: Pick<PaceGroupOut, "status" | "deltaMin">) => {
  const d = g.deltaMin == null ? 0 : Math.round(Math.abs(g.deltaMin));
  switch (g.status) {
    case "wellbehind": case "behind": return `${d} min behind`;
    case "ahead": return `${d} min ahead`;
    case "onpace": return "On pace";
    case "done": return "Finished";
    case "notstarted": return "Not started";
    default: return "Pace unknown";
  }
};

// Staff wording for a bottleneck — the words carry the confidence (F-C). `name` maps a group key to the
// label staff should read (real group names are fine here: this is never used on the public board).
export function bottleneckText(b: Bottleneck, name: (key: string) => string): string {
  const held = b.queue.filter((k) => k !== b.causeKey).map(name);
  const heldTxt = held.length ? held.join(", ") : "the groups behind";
  const mins = Math.round(b.causeDeltaMin || 0);
  // F2 — "Confirmed" names its evidence: score submission times (and the app hole when GPS backed it).
  if (b.causeKey && b.confidence === "confirmed") return `Confirmed: ${name(b.causeKey)} is ${mins} min behind with open space ahead (from score submission times and ${b.causeSeen === "observed" ? "a staff sighting" : "the hole open in the app"}), holding up ${heldTxt}.`;
  if (b.causeKey) return `Likely cause: ${name(b.causeKey)} is about ${mins} min behind with open space ahead, holding up ${heldTxt}. ${b.causeBasis === "measured" ? "From score submission times, position not seen on course" : `Estimated from ${b.evidence === "observed" ? "app-reported holes" : "holes scored"}`}; confirm on course.`;
  return `${b.queue.length} groups queued at hole ${b.hole}${b.evidence === "estimated" ? " (estimated from holes scored)" : ""}. The front group is not behind pace, so no single group is the cause; the course is full here.`;
}

// Validate one GPS report against the layout and the evidence rules. Returns the hole NUMBER to use, or 0
// with the reason it was rejected.
export function gpsHoleOf(fix: GpsEvidence, now: number, layout: Layout | null): { hole: number; note?: string } {
  if (!fix) return { hole: 0 };
  const ts = Number(fix.ts);
  if (!Number.isFinite(ts) || ts <= 0) return { hole: 0, note: "no-time" };
  if (ts - now > 5000) return { hole: 0, note: "future" };
  if (now - ts > GPS_FRESH_MS) return { hole: 0, note: "stale" };
  const acc = fix.acc == null ? NaN : Number(fix.acc);
  if (!Number.isFinite(acc) || acc < 0 || acc > GPS_MAX_ACC_M) return { hole: 0, note: "inaccurate" };
  const n = Number(fix.hole);
  if (!Number.isInteger(n) || n < 1) return { hole: 0, note: "no-hole" };
  if (layout && layout.holes.length && !posOfNum(layout, n)) return { hole: 0, note: "not-in-layout" };
  return { hole: n };
}

// [INTEL8] Starting POSITION implied by a group's recorded progression, or 0 when it is not clear. The earliest
// recorded hole is taken as the start only when it is at least the 3rd position (one unscored opening hole is common and
// is not a different tee) and the recorded order fits a route from there at least as well as a route from the 1st.
// When the group's scored holes are known (`scored`, hole numbers) they must form an unbroken run from the inferred tee
// and NOT from the 1st: progression stamps can be partial (a shared round passes on only stamps recorded since the
// share), so a lone stamp on hole 3 of a group that scored 1-3 is not a 3rd-tee start.
export function inferStartPos(prog: GroupProg | null | undefined, layout: Layout, scored?: number[]): number {
  const h: Record<string, any> = (prog && prog.h) || {};
  const n = layout.holes.length || 18;
  const pts: { pos: number; t: number }[] = [];
  for (const [k, v] of Object.entries(h)) {
    const ts = [v?.s, v?.c, v?.gf].map(Number).filter((x) => Number.isFinite(x) && x > 0);
    const pos = posOfNum(layout, Number(k));
    if (ts.length && pos) pts.push({ pos, t: Math.min(...ts) });
  }
  if (!pts.length) return 0;
  pts.sort((a, b) => a.t - b.t);
  const p = pts[0].pos;
  if (p < 3) return 0;
  const fit = (start: number) => { const idx = (q: number) => (q - start + n) % n; let ok = 0; for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (idx(pts[i].pos) < idx(pts[j].pos)) ok++; return ok; };
  // Implausibly fast play along the route from p (e.g. holes 1-4 entered a minute after hole 6 = a back-fill on a
  // 1st-tee start, not 13 holes in a minute after a 5th-tee start): not a different tee.
  const fast = pts.some((a, i) => pts.slice(i + 1).some((b) => { const k = ((b.pos - p + n) % n) - ((a.pos - p + n) % n); return k >= 3 && b.t - a.t < k * 4 * 60000; }));
  if (fast || fit(p) < fit(1)) return 0;
  if (scored && scored.length) {
    const have = new Set(scored.map((x) => posOfNum(layout, Number(x))).filter(Boolean));
    const runFrom = (start: number) => { let k = 0; while (k < n && have.has(((start - 1 + k) % n) + 1)) k++; return k; };
    if (runFrom(p) < have.size || runFrom(1) === have.size) return 0;
  }
  return p;
}

// Stable physical-facility key from a round's coordinates (or its code when it has none).
export const facilityKey = (st: any, code: string) => Number.isFinite(st?.lat) && Number.isFinite(st?.lng) ? `${Number(st.lat).toFixed(4)},${Number(st.lng).toFixed(4)}` : `code:${code}`;

// Adapter used by every live view (Live Course, ranger list, clubhouse boards, public TV): turns one org-board
// round (state + scheduled start + recorded progression) plus its per-group progress into pace inputs.
// When a group row carries `gps` (the raw latest fix) it is validated here (fresh, accurate, in the layout);
// a row with only a numeric `gpsHole` is trusted as already validated (unit tests / legacy callers).
export function roundPaceInputs(
  rnd: { code: string; startsAt?: number | null; state?: any; progress?: Record<string, GroupProg> | null; src?: PaceSource; facility?: string },
  groups: { key: string; groupId: string; label: string; thru: number; gpsHole?: number; gps?: GpsEvidence; done: boolean; seen?: Sighting | null }[],
  settings: PaceSettings,
  now?: number,
): PaceGroupIn[] {
  const st = rnd.state || {};
  const layout = layoutOf(st.course);
  const pars: number[] = layout.holes.map((h) => h.par);
  const holes = pars.length || 18;
  const nums = layout.holes.length ? layout.holes.map((h) => h.num) : undefined;
  const start = rnd.startsAt != null && Number.isFinite(Number(rnd.startsAt)) ? Number(rnd.startsAt) : null;
  const tees = teeTimes(groups.map((g) => g.groupId), st.groupStarts, start, holes, settings, nums);
  const courseKey = rnd.facility || facilityKey(st, rnd.code);
  return groups.map((g) => {
    // [INTEL8] split start / shotgun attribution: an explicit start (tee sheet `groupStarts`) wins; otherwise a group
    // whose recorded progression clearly began on another tee (Cup matches, shared everyday / league rounds and
    // unlabelled outing groups carry no start label) starts there, so its hole is not read as if it began on 1.
    const labelled = !!parseStartHole(st.groupStarts?.[g.groupId], holes, nums);
    const scoredNums = (): number[] => { const set = new Set<number>(); for (const p of (st.players || [])) if ((p?.group != null && p.group !== "" ? String(p.group) : "\u2014") === g.groupId) for (const [k, v] of Object.entries<any>(st.scores?.[p.id] || {})) if (v != null) set.add(Number(k)); for (const [k, v] of Object.entries<any>(st.teamScores?.[g.groupId] || {})) if (v != null) set.add(Number(k)); return [...set]; };
    const inferred = labelled || !rnd.progress ? 0 : inferStartPos(rnd.progress[g.groupId], layout, scoredNums());
    const startHole = labelled ? (tees[g.groupId]?.startHole || 1) : inferred || 1;
    const startSrc = labelled ? "tee-sheet" as const : inferred ? "progression" as const : "default" as const;
    let gpsHole = Number(g.gpsHole) || 0, gpsNote: string | undefined;
    if ("gps" in g) { const r = gpsHoleOf(g.gps ?? null, now ?? Date.now(), layout); gpsHole = r.hole; gpsNote = r.note; }
    const { gps: _omit, ...rest } = g as any;
    return {
      ...rest, gpsHole, gpsNote, eventCode: rnd.code, courseKey, src: rnd.src ? normSource(rnd.src) : (rest.src ?? undefined), pars, nums, pids: layout.holes.length ? layout.holes.map((h) => h.pid) : undefined, layoutKey: layout.key,
      prog: rnd.progress ? (rnd.progress[g.groupId] || null) : undefined,
      teeAt: tees[g.groupId]?.teeAt ?? null, startHole, startSrc, ...((rnd as any)._maybeKeys?.[g.groupId]?.length ? { maybeSame: (rnd as any)._maybeKeys[g.groupId] } : {}),
    };
  });
}

// ---------------------------------------------------------------- clubhouse TV privacy ----
//
// Owner decision 2026-12-16: the public board shows no names and no group numbers. Each group gets an
// anonymous three-digit tracking number, assigned SERVER-SIDE (Organization DO, `tvreg`) the first time it
// appears and never reused while the assignment is live, so numbers stay stable as groups enter and leave
// the board and every screen shows the same number. Numbers are drawn at random from the free pool so they
// carry no tee order.
//
// F2 — lifetime follows ACTIVITY, not board polling: each request names the group's latest activity (a score
// stamp, a GPS fix, the scheduled start, creation). An entry is released only after TV_KEEP_MS (36 h) with no
// activity, so a group in a multi-day event that keeps playing never loses its number, however long the event
// runs and whether or not any screen polled overnight; a group idle for 36 h is released and stops appearing.
// Requested activity is merged BEFORE expiry is applied, so an active group is never pruned and renumbered.
export type TvEntry = { n: number; at: number; seen: number; act?: number };
export type TvRegistry = Record<string, TvEntry>;
export type TvKeyIn = string | { k: string; act: number };
export const TV_KEEP_MS = 36 * 3600 * 1000;
export const TV_MIN = 101, TV_MAX = 998;
const lastLive = (e: TvEntry) => Math.max(Number(e.act) || 0, Number(e.seen) || 0, Number(e.at) || 0);

export function assignTracking(reg: TvRegistry, keysIn: TvKeyIn[], now: number, rand: () => number = Math.random): { reg: TvRegistry; map: Record<string, number>; changed: boolean } {
  // Latest activity per requested key (a bare string = active now: legacy callers / tests).
  const want = new Map<string, number>();
  for (const x of keysIn || []) {
    const k = typeof x === "string" ? x : String(x?.k || "");
    const act = typeof x === "string" ? now : Math.min(now, Number(x?.act) || 0);
    if (!k) continue;
    want.set(k, Math.max(want.get(k) ?? 0, act));
  }
  const next: TvRegistry = {};
  let changed = false;
  for (const [k, e0] of Object.entries(reg || {})) {
    if (!e0 || !Number.isInteger(e0.n)) { changed = true; continue; }
    let e = e0;
    const a = want.get(k);
    if (a != null && a > (Number(e.act) || 0) + 60000) { e = { ...e, act: a }; changed = true; } // merge activity first
    if (now - lastLive(e) <= TV_KEEP_MS) next[k] = e; else changed = true;
  }
  const used = new Set(Object.values(next).map((e) => e.n));
  const map: Record<string, number> = {};
  for (const [k, act] of want) {
    const cur = next[k];
    if (cur) { map[k] = cur.n; continue; }
    if (now - act > TV_KEEP_MS) continue; // idle for 36 h: not on the board, no number
    // Random free number; when the 3-digit pool is exhausted, continue into 4 digits rather than reuse.
    const span = TV_MAX - TV_MIN + 1;
    let n = 0;
    if (used.size < span) {
      let pick = Math.floor(rand() * (span - used.size));
      for (let x = TV_MIN; x <= TV_MAX; x++) { if (used.has(x)) continue; if (pick-- === 0) { n = x; break; } }
    }
    if (!n) { n = 1000; while (used.has(n)) n++; }
    used.add(n); next[k] = { n, at: now, seen: now, act }; map[k] = n; changed = true;
  }
  return { reg: next, map, changed };
}

// The ONLY shape the public TV endpoint may return (F-D). Built server-side from the computed field; carries
// no names, group ids, round codes, coordinates, scores or event names. Rows are ordered by tracking number
// (easy to find your number; reveals no tee order).
// F2 — `kind` is the generic event type (Outing / League / ...; never an event name) and `est` says the pace
// figure is estimated (no score submission times behind it), so the board never shows an estimate as fact.
export type TvRow = { no: number; hole: number | null; thru: number; status: PaceStatus; pace: string; kind: string; est: boolean };
export type TvPayload = { ok: true; club: string; updatedAt: number; targetMin18: number; onPace: number; behind: number; rows: TvRow[]; notes: string[] };

export function tvPayload(paceGroups: PaceGroupOut[], bottlenecks: Bottleneck[], tv: Record<string, number>, club: string, settings: PaceSettings, now: number): TvPayload {
  const rows: TvRow[] = paceGroups.filter((g) => tv[g.key] != null).map((g) => ({
    no: tv[g.key], hole: g.status === "done" || !g.curHole ? null : g.curHole, thru: Math.max(0, Math.min(36, Math.round(g.thru))),
    status: g.status, pace: paceLabel(g), kind: SOURCE_LABEL[normSource(g.src)],
    est: (g.status === "behind" || g.status === "wellbehind" || g.status === "ahead" || g.status === "onpace") && g.basis !== "measured",
  })).sort((a, b) => a.no - b.no);
  const notes = [...new Set(bottlenecks.map((b) => b.hole))].filter((h) => h > 0).map((h) => `Groups are waiting around hole ${h}. Thank you for keeping up with the group ahead.`);
  return {
    ok: true, club: String(club || "").slice(0, 80), updatedAt: now, targetMin18: settings.targetMin18,
    onPace: paceGroups.filter((p) => p.status === "onpace" || p.status === "ahead").length,
    behind: paceGroups.filter((p) => isBehind(p.status)).length,
    rows, notes,
  };
}
