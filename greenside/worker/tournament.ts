/// <reference types="@cloudflare/workers-types" />
// Tournaments (T0 + T1 + T2) — the AUTHORITATIVE tournament record and its operations. NO new Durable Object
// class and NO Wrangler migration.
//
// PARENT / CHILD MODEL (docs/GSS_TOURNAMENT_DESIGN.md §12):
//   * The PARENT tournament (identity, tournament-wide registration, eligibility, flights, frozen rules, cuts,
//     playoffs, aggregate standings, official versions, audit) lives in the existing GolfRound instance keyed by
//     the tournament code (idFromName(code)) — the object T0/T1 already used. Its id is stable: the code.
//   * Each ROUND is a CHILD scoring object. Round 1 is hosted in the SAME object as the parent (so every T0/T1
//     single-round event is transparently "a parent with one child" — no data migration). Rounds 2..N each get
//     their own GolfRound (idFromName(`${code}R${n}`)) holding that round's authoritative cards and a projection
//     ("tourChild") of what its scoring gate needs: round status, counted holes, eligible golfers, check-in.
//   * Coordination is RECOVERABLE: the parent pushes projections with a monotonic `seq` (child applies only a
//     newer seq — idempotent, retryable); the parent records the acknowledged seq and re-pushes any
//     unacknowledged projection at the start of every later organizer action (and on "sync"). Scores are PULLED
//     from children on read/finalize (bounded fan-out: at most 3 children). A child that has no projection yet
//     fails CLOSED. A child is closed (status complete) by the same projection that returns its final cards, in
//     one locked section inside the child, so no score can land between "read for the official result" and
//     "closed".
//   * Every mutation of the record runs under GolfRound's single write lock (withWriteLock) — the same lock the
//     scoring write path holds while it checks the gate and writes (worker/tourGate.ts). That is the real
//     serialization between scoring and lifecycle/entry changes.
//
// Storage (all additive): KV "tour" (parent record) / "tourChild" (child projection); SQL tour_audit
// (CREATE TABLE IF NOT EXISTS — in-DO DDL). Audit rows are buffered during an action and written in the same
// synchronous block as the record (one implicit SQLite transaction), so an official version and its audit
// entry can never disagree.

import { RegStore, sha256Hex } from "./registration.ts";
import { can, type OrgAction } from "./org.ts";
import { ownerOf, golferOrganizer, organizerKey } from "./facilityAuth.ts"; // COURSE-COMP
import { privOfTour } from "./tourLive.ts"; // TOUR7
import { HCP_CALC, calcOf, CALC_STAMP } from "../src/lib/whs.ts"; // TOUR7 — versioned handicap calculation
import {
  type TourStatus, type TourConfig, type TourAction, type EntryStatus, type Board, type TourCourse, type RoundStatus,
  type AggBoard, type AggRoundInput, type Playoff, type HcpSource,
  DEFAULT_CONFIG, cleanConfig, canTransition, TRANSITIONS, publishProblems, isOfficial, isPreStart,
  playingHandicap, flightFor, computeBoards, boardHoles, teeTimeFor, roundStart, competitionsOf,
  computeAggregateBoards, computeAggregateBoard, applyCut, applyPlayoffs, playoffCandidates, cutText, courseHandicapWHS,
} from "../src/lib/tournament.ts";
// WS-C T3/T4 — administration + formats beside this engine (pairings, starts, substitutions, eligibility, skins, series)
import { adminT3, viewT3, holesByFor, countedNumsFor, startHoleOf, groupStart, retime, applyRoundStarts, cutResult, seriesRowsOf } from "./tourPairings.ts";
import { eligibilityProblem } from "../src/lib/tourFormats.ts";
import { matchRoundGroups } from "./tourMatch.ts"; // WS-T5
import { teamRoundSnap, teamOfficial } from "./tourT6.ts"; // T6 — multi-round team events
import { handleTourX } from "./tourShare.ts";     // WS-T5
import { publicEvent } from "./publicSchemas.ts"; // PRIV8

export interface Penalty { id: string; strokes: number; hole: number | null; reason: string; at: number; by: string; round?: number }
export interface TourEntry {
  pid: string; gid: string; name: string;
  accountId: string | null;            // owner account (server-only; never in a public view)
  kind: "account" | "guest" | "staff"; // how the entry was made (guest = device-held pass; staff = organizer-added)
  hcpIndex: number | null;
  hcpSource?: HcpSource;               // where the index came from (labelled everywhere it is shown)
  status: EntryStatus; reason?: string;
  penalties: Penalty[];
  checkedIn: boolean;                  // for the CURRENT round (reset when a new round starts)
  wait: boolean;                       // waitlisted (no scoring slot until promoted)
  openedAt?: number;                   // P18 M6: when a waiting golfer got the place (told in their own notices)
  createdAt: number;
  cut?: { after: number; made: boolean } | null;
}
export interface Frozen {
  at: number; by: string;
  course: TourConfig["course"]; format: TourConfig["format"]; allowance: number; maxHcp: number;
  tieBreak: TourConfig["tieBreak"]; flights: TourConfig["flights"];
  method: "whs" | "index";
  calc?: string;   // TOUR7 — the handicap calculation version these values were locked under (absent: legacy)
  calcRev?: number; // WHS8 — 2 with calc "whs-2024.1" = whs-2024.2 (src/lib/whs.ts eventCalc)
  players: Record<string, { hcpIndex: number | null; courseHcp: number; playingHcp: number; flight: string | null; chu?: number }>;
  rounds?: number; cut?: TourConfig["cut"]; laterCourses?: (TourCourse | null)[];
}
export interface Official { version: number; at: number; by: string; reason?: string; boards: Board[]; agg?: AggBoard[] | null; rule?: string | null }
export interface TourRound {
  n: number; code: string; status: RoundStatus;
  startsAt: number | null; startedAt: number | null; completedAt: number | null;
  course: TourCourse | null;           // snapshot at the round's start (per-round course/tee)
  count: number | null;                // shortened: only the first `count` holes (play order) count
  shortReason?: string | null;
  suspended: { at: number; by: string; reason: string } | null;
  cancelled?: { at: number; by: string; reason: string } | null;
  hcp: Record<string, { courseHcp: number; playingHcp: number }> | null;   // rounds >= 2 (round 1 uses frozen.players)
  groups: Record<string, string> | null;                                     // rounds >= 2: pid -> group
  teeTimes: Record<string, number | null> | null;                            // rounds >= 2
  seq: number; ack: number; lastErr?: string | null;                         // projection delivery (rounds >= 2)
  posAfter?: Record<string, number | null> | null;                           // positions when the round closed
}
export interface Tour {
  v: 1 | 2; code: string; orgId: string; env: string;
  status: TourStatus; cfg: TourConfig;
  createdAt: number; createdBy: string; rev: number;
  entries: Record<string, TourEntry>;
  teeTimes: Record<string, number | null>;
  frozen: Frozen | null;
  suspended: { at: number; by: string; reason: string } | null;
  official: Official | null;
  cancelled: { at: number; by: string; reason: string } | null;
  startedAt: number | null;
  rounds: TourRound[]; cur: number;
  playoffs: Playoff[];
  officialLog: { version: number; at: number; by: string; kind: string; reason?: string | null }[];
  shortRule: string[];
  corrIds?: Record<string, { version: number; at: number; discarded?: boolean }>;   // P0-TOUR: committed correction ids (idempotent replay); TOUR4: discarded ids
}

const H = { "cache-control": "no-store" } as const;
const J = (d: any, status = 200) => Response.json(d, { status, headers: H });
const MAX_ENTRIES = 200;
const rid = (p: string) => p + crypto.randomUUID().replace(/-/g, "").slice(0, 14);
const cleanIndex = (v: any): number | null => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) && n >= -10 && n <= 54 ? Math.round(n * 10) / 10 : null; };
const cleanName = (v: any) => String(v || "").trim().replace(/\s+/g, " ").slice(0, 40);
const cleanReason = (v: any) => String(v || "").trim().slice(0, 200);
export const childCode = (code: string, n: number) => `${code}R${n}`;

// The scoring gate lives in ./tourGate.ts (dependency-free, statically imported by GolfRound).
export { tourScoreGate } from "./tourGate.ts";
import { tourLeaseMs } from "./tourGate.ts";
import { courseGate } from "./compGate.ts"; // P11 (review 3): activation re-checks the course against the catalog
// A draft may be saved without a finished course; a round may not START until its course passes the shared gate
// (catalog authority, server tee card, needsReview, fail-closed on catalog outage).
const tourCourseGate = (env: any, t: any, c: any) => courseGate(env, { roundType: "tournament", course: toStateCourse(c) || [], tees: c?.tees, teeName: c?.teeName,
  courseName: c?.name, courseWhere: c?.where, courseId: c?.id || null, customCard: c?.customCard || t.cfg?.customCard,
  ...(c?.teeCategory ? { teeCategory: c.teeCategory, rating: c.rating ?? null, slope: c.slope ?? null } : {}),
  formats: t.cfg?.format === "gross" ? { gross: true } : { net: true, gross: true }, env: t.env }, { requireCourse: true });
import { svCorrection, svApplyCorrection } from "./scoreRules.ts"; // WS-SV

// ---------------------------------------------------------------- Integrity 3: gate revocation protocol
// A later round's scoring gate lives in ANOTHER object (its child GolfRound), so a parent change cannot be atomic
// with it. The protocol (docs/review/integrity3/NOTES.md):
//   1. INTENT FIRST. Every change to what a child may accept is staged as a projection with a strictly increasing
//      version (`seq`, per round) and written to the parent's storage (`tourProj:<n>`) in the SAME atomic put as the
//      tournament record and its audit rows — BEFORE any fan-out. An interrupted parent therefore either never
//      made the change, or made it AND holds the undelivered intent.
//   2. FAN-OUT + VERIFIED ACK. The parent pushes the exact stored projection. The child applies it only if its
//      version is newer, and echoes the version it now holds; the parent records the ack only when the echo equals
//      the version it sent. Until then the change is PENDING (shown to the organizer), not complete.
//   3. RECOVERY. An undelivered intent is re-pushed at the start of every organizer action, on "sync", and by a
//      backoff alarm in the parent object (no queues, no paid services).
//   4. LEASES. A child's permissive projection is valid for at most TOUR_LEASE_MS after the parent issued it; a
//      stale lease is re-verified with the parent (lock-free read of the durable intent) inside the child's write
//      lock before a score is accepted. A missed revocation governs the child within one lease of the parent's
//      commit — immediately once acknowledged.
//   5. MONOTONIC, RESTRICTIVE-WINS. Older versions are ignored; a closed (complete/cancelled) child round reopens
//      only on an explicit, audited parent rollback (`reopen`), never through a replay.
const TERMINAL_ROUND = new Set(["complete", "cancelled"]);
export interface ProjRecord { seq: number; p: any; reopen: boolean; at: number; ack: number; lastErr: string | null; tries: number; floor?: number; ackAt?: number | null }
const projKey = (n: number) => `tourProj:${n}`;
const MAX_RETRIES = 120;
function retryBase(env: any): number { const v = Number(env?.TOUR_RETRY_MS); return env?.TEST_MODE === "1" && Number.isFinite(v) && v > 0 ? v : 2000; }
// P0-TOUR — named crash points (TEST_MODE only): `__tourCrashAt` = "<point>" makes the action stop dead at that point
// (between two durable writes), exactly as a process death there would. Consumed on use.
export class InjectedCrash extends Error { constructor(public at: string) { super("injected-crash:" + at); } }
export async function crashPoint(gr: any, at: string): Promise<void> {
  if ((gr.env as any).TEST_MODE !== "1") return;
  const v = await gr.ctx.storage.get("__tourCrashAt");
  if (v === at) { await gr.ctx.storage.delete("__tourCrashAt"); throw new InjectedCrash(at); }
  if (v === at + "!evict") { await gr.ctx.storage.delete("__tourCrashAt"); await evictPoint(gr); }   // TOUR4
}
// TOUR4 — eviction (TEST_MODE only): `__tourCrashAt` = "<point>!evict" resets the WHOLE object at that point
// (ctx.abort(): every in-memory field, cache and lock is dropped; the next request or alarm constructs a fresh
// instance from storage), after flushing what was durable up to the point, as a real isolate eviction would.
export async function evictPoint(gr: any): Promise<never> {
  const st: any = gr.ctx.storage;
  if (typeof st.sync === "function") await st.sync();
  (gr.ctx as any).abort("injected-evict");
  throw new InjectedCrash("evict");
}
// TOUR4 — a cross-object call (parent -> child fan-out / card reads / corrections; child -> parent verification)
// never waits forever while holding a write lock: past TOUR_CALL_MS it counts as unreachable (the request may still
// land later; every receiver is idempotent and monotonic, so a late arrival is harmless). TEST_MODE may shorten it.
export const TOUR_CALL_MS = 8000;
export function tourCallMs(env: any): number { const v = Number(env?.TOUR_CALL_MS); return env?.TEST_MODE === "1" && Number.isFinite(v) && v > 0 && v < TOUR_CALL_MS ? v : TOUR_CALL_MS; }
export async function timed<T>(p: Promise<T>, ms: number): Promise<T> {
  let to: any;
  try { return await Promise.race([p, new Promise<never>((_, rej) => { to = setTimeout(() => rej(new Error("tour-call-timeout")), ms); })]); }
  finally { clearTimeout(to); }
}
async function testFlag(gr: any, k: string): Promise<any> {
  if ((gr.env as any).TEST_MODE !== "1") return null;
  const v = await gr.ctx.storage.get(k); if (v) await gr.ctx.storage.delete(k); return v ?? null;
}

type GR = any; // the GolfRound instance
export class RoundUnreachable extends Error { n: number; constructor(n: number) { super("round-unreachable"); this.n = n; } }
// TOUR4 — a new official version may not be published while another correction is unfinished: its card may already
// hold the corrected value, so the new version would contain a change that has no version and no audit row yet.
export class CorrectionPending extends Error { cid: string; constructor(cid: string) { super("correction-pending"); this.cid = cid; } }

function auditInit(sql: SqlStorage) {
  sql.exec(`CREATE TABLE IF NOT EXISTS tour_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT, action TEXT NOT NULL, detail TEXT
  )`);
}
function auditList(sql: SqlStorage, limit = 200): any[] {
  return (sql.exec("SELECT id, at, actor, action, detail FROM tour_audit ORDER BY id DESC LIMIT ?1", Math.min(500, limit)).toArray() as any[])
    .map((r) => ({ id: Number(r.id), at: Number(r.at), actor: r.actor ?? null, action: String(r.action), detail: (() => { try { return JSON.parse(String(r.detail)); } catch { return null; } })() }));
}

const toStateCourse = (c: TourConfig["course"]) => (c ? c.holeNums.map((num, i) => ({ num, par: Number(c.pars?.[i]) || 0, si: Number(c.si?.[i]) || 0, yards: Number(c.yards?.[i]) || 0 })) : null);
const legacyRoundStatus = (s: TourStatus): RoundStatus => (s === "in_progress" || s === "resumed" ? "live" : s === "suspended" ? "suspended" : s === "finalized" || s === "corrected" ? "complete" : s === "cancelled" ? "cancelled" : "scheduled");

// Bring any stored record (T0/T1 v1, or v2) to the current shape. Pure + idempotent: a single-round event becomes
// a parent with one child round hosted here; nothing about its data changes.
export function normalize(t: Tour): Tour {
  t.cfg = cleanConfig({}, t.cfg);
  if (!Array.isArray(t.playoffs)) t.playoffs = [];
  if (!Array.isArray(t.shortRule)) t.shortRule = [];
  if (!Array.isArray(t.officialLog)) t.officialLog = t.official ? [{ version: t.official.version, at: t.official.at, by: t.official.by, kind: t.official.version > 1 ? "correction" : "finalized", reason: t.official.reason || null }] : [];
  if (!Array.isArray(t.rounds) || !t.rounds.length) {
    t.rounds = [{ n: 1, code: t.code, status: legacyRoundStatus(t.status), startsAt: t.cfg.startsAt, startedAt: t.startedAt, completedAt: t.official?.at ?? null,
      course: t.frozen?.course ?? null, count: null, suspended: t.suspended, hcp: null, groups: null, teeTimes: null, seq: 0, ack: 0 }];
  }
  if (!t.cur) t.cur = 1;
  for (const e of Object.values(t.entries)) {
    if (!e.hcpSource) e.hcpSource = e.kind === "staff" ? "committee" : e.hcpIndex == null ? "none" : "self";
    if (e.cut === undefined) e.cut = null;
    for (const p of e.penalties) if (!p.round) p.round = 1;
  }
  t.v = 2;
  return t;
}
// Before the start the round list simply mirrors the configuration.
function roundsFromCfg(t: Tour) {
  const out: TourRound[] = [];
  for (let n = 1; n <= t.cfg.rounds; n++) {
    const prev = t.rounds.find((r) => r.n === n);
    out.push({ ...(prev || { status: "scheduled", startedAt: null, completedAt: null, course: null, count: null, suspended: null, hcp: null, groups: null, teeTimes: null, seq: 0, ack: 0 }), n, code: n === 1 ? t.code : childCode(t.code, n), startsAt: roundStart(t.cfg, n) } as TourRound);
  }
  t.rounds = out;
}

const multi = (t: Tour) => t.rounds.length > 1;
const curRound = (t: Tour) => t.rounds[t.cur - 1];
const roundHoleNums = (r: TourRound, t: Tour): number[] => { const c = r.course || (r.n === 1 ? (t.frozen?.course || t.cfg.course) : null); const nums = c?.holeNums || []; return r.count ? nums.slice(0, r.count) : nums; };
const isEligible = (e: TourEntry) => !e.wait && e.status === "active" && !(e.cut && e.cut.made === false);
const penaltyIn = (e: TourEntry, n: number) => e.penalties.filter((p) => (p.round || 1) === n).reduce((a, p) => a + p.strokes, 0);
const penaltyTotal = (e: TourEntry) => e.penalties.reduce((a, p) => a + p.strokes, 0);

export function hcpFor(t: Tour, e: TourEntry): { courseHcp: number; playingHcp: number; flight: string | null } {
  const fr = t.frozen?.players[e.pid];
  if (fr) return { courseHcp: fr.courseHcp, playingHcp: fr.playingHcp, flight: fr.flight };
  const cfg = t.cfg;
  const { courseHcp, playingHcp } = playingHandicap(e.hcpIndex, cfg.course, cfg.allowance, cfg.maxHcp);
  return { courseHcp, playingHcp, flight: flightFor(cfg.flights, playingHcp) };
}
function roundHcp(t: Tour, r: TourRound, e: TourEntry): { courseHcp: number; playingHcp: number } {
  if (r.n === 1 || !r.hcp) return hcpFor(t, e);
  return r.hcp[e.pid] || hcpFor(t, e);
}

// Single-round boards (T0/T1 — unchanged), honouring a shortened round 1 and any recorded playoff.
export function boardsOf(t: Tour, state: any, breakTies: boolean): Board[] {
  const r1 = t.rounds?.[0];
  const course = t.frozen?.course || t.cfg.course;
  const holes = boardHoles(course).slice(0, r1?.count || undefined);
  const groupOf: Record<string, string | null> = {};
  for (const p of state?.players || []) groupOf[p.id] = p.group != null ? String(p.group) : null;
  const hb = r1 ? holesByFor(t, r1, groupOf, state) : undefined;
  const entries = Object.values(t.entries).filter((e) => !e.wait).map((e) => {
    const h = hcpFor(t, e);
    return { pid: e.pid, name: e.name, status: e.status, playingHcp: h.playingHcp, flight: h.flight, penalty: penaltyTotal(e), group: groupOf[e.pid] ?? null, holes: hb?.[e.pid], start: r1 ? startHoleOf(t, r1, e.pid, groupOf, state) : null };
  });
  const src = t.frozen || t.cfg;
  const boards = computeBoards({ holes, entries, scores: state?.scores || {}, format: src.format, flights: src.flights, tieBreak: src.tieBreak, breakTies });
  if (breakTies) for (const b of boards) for (const po of (t.playoffs || []).filter((p) => p.competition === b.competition && (p.flight ?? null) === b.flight).sort((x, y) => (x.pos || 1) - (y.pos || 1))) b.rows = applyPlayoffs(b.rows, po);
  return boards;
}

export class TourEngine {
  gr: GR; storage: DurableObjectStorage; sql: SqlStorage; store: RegStore;
  pending: { at: number; actor: string | null; action: string; detail: string }[] = [];
  projs = new Map<number, ProjRecord | null>(); dirty = new Set<number>(); staged = new Set<number>();
  finishing = new Set<string>();   // TOUR4: unfinished corrections this action is itself rolling forward
  constructor(gr: GR) {
    this.gr = gr; this.storage = gr.ctx.storage; this.sql = (this.storage as any).sql;
    this.store = new RegStore(this.storage); this.store.init(); auditInit(this.sql);
  }
  audit(actor: string, action: string, detail: any) {
    this.pending.push({ at: Date.now(), actor: actor || null, action, detail: JSON.stringify(detail ?? null).slice(0, 2000) });
  }
  async load(): Promise<Tour | null> { const t = await this.storage.get<Tour>("tour"); return t ? normalize(t) : null; }
  // Audit rows + the record in ONE synchronous block (no await between them) -> one implicit SQLite transaction.
  // Staged projections (intent) are part of the SAME put, so a committed change always carries its intent.
  async save(t: Tour) {
    t.rev = (t.rev || 0) + 1;
    if (isPreStart(t.status)) roundsFromCfg(t);
    // A pending intent arms the retry alarm in the SAME commit, so even a parent that dies right after this put
    // (before any fan-out) re-delivers it.
    const intents = [...this.dirty].some((n) => this.isPending(this.projs.get(n) || null));
    const at = Date.now() + retryBase(this.gr.env);
    const alarm = intents ? await this.storage.getAlarm() : null;
    for (const a of this.pending.splice(0)) this.sql.exec("INSERT INTO tour_audit (at, actor, action, detail) VALUES (?1,?2,?3,?4)", a.at, a.actor, a.action, a.detail);
    const w = this.storage.put({ tour: t, ...this.takeDirty() });
    if (intents && (alarm == null || alarm > at)) this.storage.setAlarm(at);
    await w;
    await (this.gr as any).tour7?.changed?.().catch?.(() => {}); // TOUR7 — round-1 sockets follow name/consent/circle changes
  }
  takeDirty(): Record<string, ProjRecord> {
    const out: Record<string, ProjRecord> = {};
    for (const n of this.dirty) { const pr = this.projs.get(n); if (pr) out[projKey(n)] = pr; }
    this.dirty.clear(); return out;
  }
  // Projection-only durable write (no record change): ack bookkeeping, or a close intent staged before the record
  // commits (settleCurrent).
  async persistProjs() {
    const intents = [...this.dirty].some((n) => this.isPending(this.projs.get(n) || null));
    const w = this.takeDirty(); if (!Object.keys(w).length) return;
    await this.storage.put(w);
    if (intents) await scheduleTourRetry(this.gr, retryBase(this.gr.env));
  }
  async getProj(n: number): Promise<ProjRecord | null> {
    if (!this.projs.has(n)) this.projs.set(n, (await this.storage.get<ProjRecord>(projKey(n))) || null);
    return this.projs.get(n) || null;
  }
  isPending(pr: ProjRecord | null) { return !!pr && pr.ack < pr.seq; }

  // Mirror config/lifecycle/handicaps into the everyday round state (round 1) so the Round screen shows exactly
  // what the tournament computes. Handicaps follow the frozen basis once started.
  async syncState(t: Tour) {
    const r1 = t.rounds[0];
    const res = await this.gr.mutateState((state: any) => {
      state.tournament = true; state.tourStatus = t.status; state.regManaged = true; state.teamMode = null;
      state.name = (t.cfg.name || state.name) + (multi(t) ? " · Round 1" : "");
      state.tourName = t.cfg.name; state.tourRound = 1; state.tourRounds = t.rounds.length; state.tourRoundStatus = r1?.status;
      const course = toStateCourse(t.frozen?.course || t.cfg.course);
      if (course) state.course = course;
      if (t.cfg.course) { state.courseName = t.cfg.course.name; state.teeName = t.cfg.course.teeName; }
      const comps = (t.frozen?.format || t.cfg.format);
      state.formats = { net: comps !== "gross", gross: comps !== "net", stableford: false, chicago: false, skins: false };
      state.handicapMode = comps === "gross" ? "gross" : "perHole";
      for (const p of state.players || []) {
        const e = t.entries[p.id]; if (!e) continue;
        const h = hcpFor(t, e);
        p.hcp = h.playingHcp; p.hcpSet = e.hcpIndex != null; p.name = e.name.slice(0, 24);
      }
      state.groupTimes = { ...t.teeTimes };
    });
    if (res) this.gr.broadcast({ type: "state", state: res.state });
    return res?.state;
  }

  async addPlayer(t: Tour, e: TourEntry) {
    await this.gr.mutateState((state: any) => {
      state.players = state.players || [];
      if (state.players.some((p: any) => p.id === e.pid)) return;
      const h = hcpFor(t, e);
      state.players.push({ id: e.pid, gid: e.gid, name: e.name.slice(0, 24), hcp: h.playingHcp, hcpSet: e.hcpIndex != null });
    });
  }
  async removePlayer(pid: string) {
    await this.gr.mutateState((state: any) => { state.players = (state.players || []).filter((p: any) => p.id !== pid); if (state.scores) delete state.scores[pid]; });
    await this.gr.purgePlayer(pid);
  }
  async mintSk(pid: string): Promise<string> {
    let sk = await this.storage.get<string>("sk:" + pid);
    if (!sk) { sk = crypto.randomUUID().replace(/-/g, ""); await this.storage.put("sk:" + pid, sk); }
    return sk;
  }
  regOpen(t: Tour, now = Date.now()): boolean {
    if (t.status !== "registration") return false;
    const closes = t.cfg.regClosesAt ?? t.cfg.startsAt;
    return !(closes && now >= closes);
  }
  entryByGid(t: Tour, gid: string) { return Object.values(t.entries).find((e) => e.gid === gid) || null; }
  entryByAccount(t: Tour, accountId: string) { return Object.values(t.entries).find((e) => e.accountId === accountId && !(e.status === "wd" && isPreStart(t.status))) || null; }

  async promoteWaitlist(t: Tour, actor: string) {
    for (let i = 0; i < 20; i++) {
      const pr = this.store.promoteNext({ actor });
      if (!pr.promoted) break;
      const reg = this.store.getRegistration(pr.promoted); const gid = reg?.golfers?.[0]?.id; if (!gid) continue;
      const e = this.entryByGid(t, gid); if (!e) continue;
      e.wait = false; e.openedAt = Date.now();
      if (e.accountId) this.store.claimSlot(gid, e.accountId, "invite", false, Date.now());
      await this.addPlayer(t, e);
      this.audit(actor, "promoted", { pid: e.pid, name: e.name });
    }
  }

  async register(t: Tour, o: { name: string; hcpIndex: number | null; hcpSource: HcpSource; accountId: string | null; kind: TourEntry["kind"]; opKey: string; guestToken?: string; actor: string }): Promise<{ ok: true; entry: TourEntry; replay: boolean } | { ok: false; error: string }> {
    if (Object.keys(t.entries).length >= MAX_ENTRIES) return { ok: false, error: "field-full" };
    const name = cleanName(o.name); if (name.length < 2) return { ok: false, error: "bad-name" };
    const hashes = { idemKeyHash: await sha256Hex("tour:idem:" + o.opKey), payloadHash: await sha256Hex("tour:pl:" + o.opKey), mgmtHash: await sha256Hex("tour:mg:" + o.opKey) };
    const r = this.store.walkupRegister(name, o.accountId, Date.now(), true, hashes);
    if (!r.ok) return { ok: false, error: r.error === "capacity" ? "full" : r.error };
    const existing = this.entryByGid(t, r.golferId);
    if (existing) return { ok: true, entry: existing, replay: true };
    const e: TourEntry = { pid: rid("tp_"), gid: r.golferId, name, accountId: o.accountId, kind: o.kind, hcpIndex: o.hcpIndex, hcpSource: o.hcpIndex == null ? "none" : o.hcpSource, status: "active", penalties: [], checkedIn: false, wait: r.status !== "registered", createdAt: Date.now(), cut: null };
    if (!e.wait && o.accountId) {
      const c = this.store.claimSlot(r.golferId, o.accountId, "invite", o.kind === "staff", Date.now());
      if (!c.ok) { this.store.cancelRegistration(r.regId); return { ok: false, error: c.error }; }
    }
    if (o.guestToken) await this.store.setGuest(r.golferId, o.guestToken, Date.now());
    t.entries[e.pid] = e;
    if (t.frozen) { const h = playingHandicap(e.hcpIndex, t.frozen.course, t.frozen.allowance, t.frozen.maxHcp, calcOf(t.frozen.calc)); t.frozen.players[e.pid] = { hcpIndex: e.hcpIndex, ...h, flight: flightFor(t.frozen.flights, h.playingHcp) }; }
    if (!e.wait) await this.addPlayer(t, e);
    this.audit(o.actor, t.frozen ? "late-entry" : "registered", { pid: e.pid, name, kind: o.kind, wait: e.wait, hcpIndex: e.hcpIndex, hcpSource: e.hcpSource });
    return { ok: true, entry: e, replay: false };
  }

  async drawGroups(t: Tour, order: "registration" | "handicap") {
    const active = Object.values(t.entries).filter((e) => !e.wait && e.status === "active");
    if (order === "handicap") active.sort((a, b) => (hcpFor(t, a).playingHcp - hcpFor(t, b).playingHcp) || a.createdAt - b.createdAt);
    else active.sort((a, b) => a.createdAt - b.createdAt);
    const assign = balancedGroups(active.map((e) => e.pid), t.cfg.groupSize);
    const n = Object.values(assign).reduce((m, g) => Math.max(m, Number(g)), 0);
    t.teeTimes = {};
    for (let g = 1; g <= n; g++) t.teeTimes[String(g)] = teeTimeFor(t.cfg.startsAt, t.cfg.teeInterval, g);
    await this.gr.mutateState((state: any) => {
      for (const p of state.players || []) { if (assign[p.id]) p.group = assign[p.id]; else delete p.group; }
      state.groupStarts = {}; for (let g = 1; g <= n; g++) state.groupStarts[String(g)] = String(t.frozen?.course?.holeNums?.[0] || t.cfg.course?.holeNums?.[0] || 1);
    });
    return n;
  }
  async placeUngrouped(t: Tour) {
    await this.gr.mutateState((state: any) => {
      const counts: Record<string, number> = {}; let maxG = 0;
      for (const p of state.players || []) { const g = String(p.group ?? ""); if (g) { counts[g] = (counts[g] || 0) + 1; maxG = Math.max(maxG, parseInt(g) || 0); } }
      for (const p of state.players || []) {
        if (p.group != null) continue;
        const e = t.entries[p.id]; if (!e || e.status !== "active") continue;
        let target: string | null = null;
        for (let g = 1; g <= maxG; g++) if ((counts[String(g)] || 0) < t.cfg.groupSize) { target = String(g); break; }
        if (!target) { maxG++; target = String(maxG); const gs = groupStart(t, maxG, maxG, t.frozen?.course || t.cfg.course); t.teeTimes[target] = gs?.teeTime ?? teeTimeFor(t.cfg.startsAt, t.cfg.teeInterval, maxG); if (gs) { state.groupStarts = state.groupStarts || {}; state.groupStarts[target] = gs.label; } }
        p.group = target; counts[target] = (counts[target] || 0) + 1;
      }
    });
  }

  freeze(t: Tour, actor: string) {
    const c = t.cfg;
    const players: Frozen["players"] = {};
    for (const e of Object.values(t.entries)) {
      if (e.wait) continue;
      const h = playingHandicap(e.hcpIndex, c.course, c.allowance, c.maxHcp);
      players[e.pid] = { hcpIndex: e.hcpIndex, ...h, flight: flightFor(c.flights, h.playingHcp) };
    }
    const method = courseHandicapWHS(0, c.course).method === "index" ? "index" : "whs";
    t.frozen = {
      at: Date.now(), by: actor, course: c.course ? JSON.parse(JSON.stringify(c.course)) : null, format: c.format, allowance: c.allowance, maxHcp: c.maxHcp,
      tieBreak: c.tieBreak, flights: c.flights.map((f) => ({ ...f })), method, players, ...CALC_STAMP, // TOUR7 (WHS8: whs-2024.1 + calcRev 2 = whs-2024.2, rollback-readable)
      rounds: c.rounds, cut: c.cut ? { ...c.cut } : null, laterCourses: c.laterRounds.map((r) => (r.course ? JSON.parse(JSON.stringify(r.course)) : null)),
    };
  }

  // ---------------------------------------------------------------- rounds (children)
  childStub(r: TourRound) { return this.gr.env.GOLF_ROUND.get(this.gr.env.GOLF_ROUND.idFromName(r.code)); }
  async childCall(r: TourRound, seg: string, body: any): Promise<any> {
    try {
      // TOUR4 — bounded: a hung child is unreachable after tourCallMs (the caller holds the parent's write lock).
      return await timed((async () => {
        const res = await this.childStub(r).fetch("https://do/tour/child/" + seg, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        const d: any = await res.json().catch(() => ({}));
        return res.ok ? d : { ...d, ok: false, error: d.error || "child-" + res.status };   // WS-SV — keep structured detail
      })(), tourCallMs(this.gr.env));
    } catch (e: any) { return { ok: false, error: String(e?.message) === "tour-call-timeout" ? "child-timeout" : "child-unreachable" }; }
  }
  // What a child's gate + Round screen need. `status` may override the round's status (closing before the
  // parent commits the change).
  projection(t: Tour, r: TourRound, status?: RoundStatus) {
    const entries: Record<string, { ok: boolean; why?: string; checkedIn: boolean }> = {};
    const players: any[] = []; const owners: Record<string, string> = {};
    for (const e of Object.values(t.entries)) {
      if (!r.groups || !(e.pid in r.groups)) continue;
      const why = e.wait ? "not-entered" : e.status !== "active" ? `entry-${e.status}` : e.cut && e.cut.made === false ? "missed-cut" : undefined;
      entries[e.pid] = { ok: !why, ...(why ? { why } : {}), checkedIn: !!e.checkedIn };
      const h = roundHcp(t, r, e);
      players.push({ id: e.pid, gid: e.gid, name: e.name.slice(0, 24), hcp: h.playingHcp, hcpSet: e.hcpIndex != null, group: r.groups[e.pid] });
      if (e.accountId) owners[e.accountId] = e.gid;
    }
    return { parent: t.code, n: r.n, rounds: t.rounds.length, name: t.cfg.name, status: status || r.status, tourStatus: t.status,
      holes: roundHoleNums(r, t), course: toStateCourse(r.course), courseName: r.course?.name || "", teeName: r.course?.teeName || null,
      format: t.frozen?.format || t.cfg.format, checkin: t.cfg.checkin, entries, players, owners, teeTimes: r.teeTimes || {}, groupStarts: (r as any).starts || {},
      priv: privOfTour(t) };   // TOUR7 — the later round's sockets apply the same name policy (worker/tourLive.ts)
  }
  // Stage a new version of round r's projection (intent). Not durable until save()/persistProjs().
  async stage(t: Tour, r: TourRound, status?: RoundStatus, reopen = false): Promise<ProjRecord> {
    const cur = await this.getProj(r.n);
    const seq = Math.max(cur?.seq || 0, cur?.floor || 0, r.seq || 0) + 1;
    const p = this.projection(t, r, status);
    // An earlier CLOSE intent that the record never committed (interrupted completion/finalize) is rolled back
    // explicitly: the record is the authority, and the rollback is audited.
    if (!reopen && cur && TERMINAL_ROUND.has(String(cur.p?.status)) && !TERMINAL_ROUND.has(String(p.status))) {
      reopen = true; this.audit("system", "round-close-rolled-back", { round: r.n, version: cur.seq });
    }
    const pr: ProjRecord = { seq, p, reopen, at: Date.now(), ack: cur?.ack ?? (r.ack || 0), lastErr: null, tries: 0, ...(cur?.floor ? { floor: cur.floor } : {}), ackAt: cur?.ackAt ?? null };
    this.projs.set(r.n, pr); this.dirty.add(r.n); this.staged.add(r.n);
    r.seq = seq;
    return pr;
  }
  // Push the STORED intent for round n and verify the echoed version. Never pushes an unpersisted projection.
  async deliver(t: Tour, r: TourRound): Promise<{ ok: boolean; scores?: any; error?: string }> {
    const pr = await this.getProj(r.n);
    if (!pr) return { ok: true };
    if (!this.isPending(pr)) return { ok: true };
    const lost = await testFlag(this.gr, "__tourLoseAck");
    const d = await this.childCall(r, "project", { seq: pr.seq, p: pr.p, reopen: pr.reopen, issuedAt: Date.now() });
    pr.tries = (pr.tries || 0) + 1;
    const echo = Number(d?.seq);
    if (d.ok && echo === pr.seq && !lost) {
      pr.ack = pr.seq; pr.ackAt = Date.now(); pr.lastErr = null; r.ack = pr.seq;
      this.dirty.add(r.n);
      return { ok: true, scores: d.scores || {} };
    }
    if (Number.isFinite(echo) && echo > pr.seq) {
      // The child holds a NEWER version than our intent (only possible for a pre-protocol record). Re-version the
      // same intent above it so it is applied; the record stays the authority.
      pr.floor = echo; pr.seq = echo + 1; r.seq = pr.seq; pr.lastErr = "child-ahead";
    } else pr.lastErr = lost ? "ack-lost" : (d.error || "failed");
    this.dirty.add(r.n);
    await scheduleTourRetry(this.gr, retryBase(this.gr.env));
    return { ok: false, error: pr.lastErr || "failed" };
  }
  // Stage + persist + deliver one round (used where the CALLER is not about to save the record).
  async project(t: Tour, r: TourRound, status?: RoundStatus, reopen = false): Promise<{ ok: boolean; scores?: any; error?: string }> {
    if (r.n === 1) return { ok: true };
    await this.stage(t, r, status, reopen);
    await this.persistProjs();
    await crashPoint(this.gr, "project-afterIntent");
    const d = await this.deliver(t, r);
    await crashPoint(this.gr, "project-afterDeliver");
    await this.persistProjs();
    return d;
  }
  async ensureProjections(t: Tour) {
    if (await this.reconcileOrphans(t)) await this.save(t);
    for (const r of t.rounds) if (r.n > 1 && this.isPending(await this.getProj(r.n))) await this.deliver(t, r);
    await this.persistProjs();
  }
  // P0-TOUR — an interrupted completion/finalize can leave a CLOSE intent (delivered or not) for a round the record
  // still says is live. Callers run this only under the write lock and never inside a settle, so such an intent is
  // always an orphan: stage the record's own projection over it (stage() marks it an audited reopen rollback). Run
  // by the retry alarm too, so the round does not stay closed until the organizer's next action.
  async reconcileOrphans(t: Tour): Promise<boolean> {
    let changed = false;
    for (const r of t.rounds) {
      if (r.n === 1 || TERMINAL_ROUND.has(r.status) || r.status === "scheduled") continue;
      const pr = await this.getProj(r.n);
      if (pr && TERMINAL_ROUND.has(String(pr.p?.status))) { await this.stage(t, r); changed = true; }
    }
    return changed;
  }
  async pendingRounds(t: Tour): Promise<number[]> {
    const out: number[] = [];
    for (const r of t.rounds) if (r.n > 1 && this.isPending(await this.getProj(r.n))) out.push(r.n);
    return out;
  }
  async gateView(t: Tour, r: TourRound) {
    if (r.n === 1) return { seq: 0, ack: 0, pending: false, status: r.status, atomic: true };
    const pr = await this.getProj(r.n);
    if (!pr) return r.status === "scheduled" ? null : { seq: r.seq, ack: r.ack, pending: r.ack < r.seq, status: r.status, atomic: false };
    const pending = this.isPending(pr);
    return { seq: pr.seq, ack: pr.ack, pending, status: pr.p?.status, since: pr.at, ackAt: pr.ackAt ?? null, lastErr: pending ? pr.lastErr : null, tries: pr.tries || 0,
      effectiveBy: pending ? pr.at + tourLeaseMs(this.gr.env) : null, atomic: false };
  }
  async roundScores(t: Tour, r: TourRound, ownState?: any): Promise<Record<string, Record<string, number>> | null> {
    if (r.n === 1) return (ownState || (await this.storage.get<any>("state")))?.scores || {};
    if (r.status === "scheduled") return {};
    const d = await this.childCall(r, "scores", {});
    return d.ok ? (d.scores || {}) : null;
  }
  // Every round's authoritative cards. Anything AUTHORITATIVE (an official version, the cut, next-round pairings, a
  // playoff check) reads them STRICTLY: an unreachable round throws (-> 503, nothing committed) instead of silently
  // counting as an empty card. Read-only views degrade and say which rounds they could not read.
  async allScores(t: Tour, ownState?: any, strict = true, missing?: number[]): Promise<Record<number, Record<string, Record<string, number>>>> {
    const out: Record<number, any> = {};
    for (const r of t.rounds) {
      const sc = await this.roundScores(t, r, ownState);
      if (sc == null) { if (strict) throw new RoundUnreachable(r.n); missing?.push(r.n); }
      out[r.n] = sc || {};
    }
    return out;
  }
  aggInput(t: Tour, scores: Record<number, any>, upTo?: number, groupOf1?: Record<string, string | null>, state?: any): AggRoundInput[] {
    return t.rounds.filter((r) => r.status !== "scheduled" && (upTo == null || r.n <= upTo)).map((r) => {
      const c = r.course || (r.n === 1 ? (t.frozen?.course || t.cfg.course) : null);
      const hcp: Record<string, number> = {}, penalty: Record<string, number> = {};
      for (const e of Object.values(t.entries)) { if (e.wait) continue; hcp[e.pid] = roundHcp(t, r, e).playingHcp; penalty[e.pid] = penaltyIn(e, r.n); }
      return { n: r.n, status: r.status, holes: boardHoles(c).slice(0, r.count || undefined), scores: scores[r.n] || {}, hcp, penalty, holesBy: r.count ? holesByFor(t, r, r.n === 1 ? (groupOf1 || {}) : {}, state) : undefined };
    });
  }
  aggEntries(t: Tour, groupOf: Record<string, string | null>) {
    return Object.values(t.entries).filter((e) => !e.wait).map((e) => { const h = hcpFor(t, e); return { pid: e.pid, name: e.name, status: e.status, flight: h.flight, missedCut: !!(e.cut && e.cut.made === false), group: groupOf[e.pid] ?? null, playingHcp: h.playingHcp }; });
  }
  aggBoards(t: Tour, scores: Record<number, any>, groupOf: Record<string, string | null>, breakTies: boolean, upTo?: number): AggBoard[] {
    const src = t.frozen || t.cfg;
    const boards = computeAggregateBoards({ rounds: this.aggInput(t, scores, upTo, groupOf), entries: this.aggEntries(t, groupOf), format: src.format, flights: src.flights, tieBreak: src.tieBreak, breakTies });
    if (breakTies) for (const b of boards) for (const po of t.playoffs.filter((p) => p.competition === b.competition && (p.flight ?? null) === b.flight).sort((x, y) => (x.pos || 1) - (y.pos || 1))) b.rows = applyPlayoffs(b.rows, po);
    return boards;
  }
  // Field-wide board on the cut competition through round `upTo` (no card-off: ties at the line make it).
  cutBoard(t: Tour, scores: Record<number, any>, upTo: number, comp: "gross" | "net"): AggBoard {
    return computeAggregateBoard({ rounds: this.aggInput(t, scores, upTo), entries: this.aggEntries(t, {}), competition: comp, breakTies: false });
  }

  // Unsettled = an eligible golfer whose authoritative card for round r is not complete (counted holes).
  unsettledIn(t: Tour, r: TourRound, scores: Record<string, Record<string, number>>, groupOf?: Record<string, string | null>, state?: any): { pid: string; name: string; missing: number[] }[] {
    const nums = roundHoleNums(r, t);
    const out: { pid: string; name: string; missing: number[] }[] = [];
    for (const e of Object.values(t.entries)) {
      if (!isEligible(e)) continue;
      if (r.n > 1 && !(r.groups && e.pid in r.groups)) continue;
      const sc = scores?.[e.pid] || {};
      const missing = countedNumsFor(t, r, e.pid, groupOf, state, nums).filter((n) => !(Number(sc[n]) >= 1));
      if (missing.length) out.push({ pid: e.pid, name: e.name, missing });
    }
    return out;
  }
  async unsettled(t: Tour): Promise<{ pid: string; name: string; missing: number[] }[]> {
    const r = curRound(t); const sc = await this.roundScores(t, r); const st = await this.storage.get<any>("state");
    return this.unsettledIn(t, r, sc || {}, await this.groupMap(t, st), st);
  }

  async officialize(t: Tour, actor: string, kind: string, reason?: string) {
    { const open = (await pendingCorrections(this.gr, t)).filter((x) => !this.finishing.has(x.cid)); if (open.length) throw new CorrectionPending(open[0].cid); }   // TOUR4
    const state = await this.storage.get<any>("state");
    const version = (t.official?.version || 0) + 1;
    const rule = t.shortRule.length ? t.shortRule.join(" ") : null;
    if (multi(t)) {
      const scores = await this.allScores(t, state);
      t.official = { version, at: Date.now(), by: actor, reason, boards: [], agg: this.aggBoards(t, scores, await this.groupMap(t, state), true), rule };
    } else t.official = { version, at: Date.now(), by: actor, reason, boards: boardsOf(t, state, true), agg: null, rule };
    { const tm = await teamOfficial(this, t, state); if (tm) (t.official as any).teams = tm; } // T6 — official team standings
    t.officialLog.push({ version, at: t.official.at, by: actor, kind, reason: reason || null });
  }

  // Settle the CURRENT round for completion/finalization: read its authoritative cards and close it atomically
  // (round 1: we hold this object's write lock; a child: the closing projection returns the final cards from
  // inside the child's lock). Refuses (without closing) while cards are open, unless NC is requested.
  async settleCurrent(t: Tour, actor: string, nc: boolean, closeAs: RoundStatus): Promise<{ ok: true } | { ok: false; res: Response }> {
    const r = curRound(t);
    if (r.status !== "live" && r.status !== "suspended") return { ok: true };
    let scores = await this.roundScores(t, r);
    if (scores == null) return { ok: false, res: J({ ok: false, error: "round-unreachable", round: r.n }, 503) };
    const st0 = r.count ? await this.storage.get<any>("state") : null; const gm0 = r.count ? await this.groupMap(t, st0) : undefined;
    let open = this.unsettledIn(t, r, scores, gm0, st0);
    if (open.length && !nc) return { ok: false, res: J({ ok: false, error: "unsettled", round: r.n, unsettled: open }, 409) };
    if (r.n > 1) {
      // The close intent is durable before the push; the child closes and returns its final cards in ONE locked
      // section. If the close is not acknowledged (unreachable, lost ack) or cards turn out open, the close is
      // rolled back by a NEWER explicit reopen intent (the alarm delivers whichever is latest), so a failed
      // completion can never leave the child closed while the record says the round is live.
      const p = await this.project(t, r, closeAs);
      const rollback = async (why: string) => { this.audit(actor, "round-close-rolled-back", { round: r.n, why }); await this.project(t, r, undefined, true); await this.save(t); };
      if (!p.ok) { await rollback("unacknowledged"); return { ok: false, res: J({ ok: false, error: "round-unreachable", round: r.n }, 503) }; }
      scores = p.scores || {};
      open = this.unsettledIn(t, r, scores, gm0, st0);
      if (open.length && !nc) { await rollback("unsettled"); return { ok: false, res: J({ ok: false, error: "unsettled", round: r.n, unsettled: open }, 409) }; }
      // TEST_MODE: the parent dies after the child closed but before the record commits (interrupted completion).
      if (await testFlag(this.gr, "__tourCrashSettle")) return { ok: false, res: J({ ok: false, error: "injected-crash" }, 500) };
    }
    for (const u of open) { const e = t.entries[u.pid]; e.status = "nc"; e.reason = `Incomplete card at the close of round ${r.n}`; this.audit(actor, "no-card", { pid: u.pid, name: u.name, missing: u.missing, round: r.n }); }
    r.status = closeAs; r.completedAt = Date.now(); r.suspended = null;
    return { ok: true };
  }

  async groupMap(t: Tour, state?: any): Promise<Record<string, string | null>> {
    const r = curRound(t);
    if (r.n > 1 && r.groups) return { ...r.groups };
    const st = state || (await this.storage.get<any>("state"));
    const out: Record<string, string | null> = {};
    for (const p of st?.players || []) out[p.id] = p.group != null ? String(p.group) : null;
    return out;
  }

  // One history record per account-owned golfer per PLAYED round (official result). The Worker writes each to the
  // golfer's own UserProfile; identity env:<round code>:participant matches the Round screen's copy, so a round
  // appears ONCE, labelled with the tournament name and "Round n of N".
  async historyRecords(t: Tour): Promise<{ accountId: string; record: any }[]> {
    if (!t.official) return [];
    const own = await this.storage.get<any>("state");
    const out: { accountId: string; record: any }[] = [];
    const resultsFor = (pid: string) => multi(t)
      ? (t.official!.agg || []).flatMap((b) => b.rows.filter((r) => r.pid === pid).map((r) => ({ competition: b.competition, flight: b.flight, pos: r.posLabel, toPar: r.toPar, strokes: r.strokes })))
      : t.official!.boards.flatMap((b) => b.rows.filter((r) => r.pid === pid).map((r) => ({ competition: b.competition, flight: b.flight, pos: r.posLabel, toPar: r.toPar, gross: r.gross, net: r.net })));
    for (const r of t.rounds) {
      if (r.status === "scheduled") continue;
      let st: any;
      if (r.n === 1) st = own;
      else { const d = await this.childCall(r, "state", {}); if (!d.ok) continue; st = d.state; }
      const course = toStateCourse(r.course || (r.n === 1 ? (t.frozen?.course || t.cfg.course) : null)) || [];
      for (const e of Object.values(t.entries)) {
        if (!e.accountId || e.wait) continue;
        const me = (st?.players || []).find((p: any) => p.id === e.pid); if (!me) continue;
        if (r.n > 1 && !Object.keys(st?.scores?.[e.pid] || {}).length) continue; // no card in this round (e.g. missed the cut)
        const grp = me?.group != null ? String(me.group) : null;
        const players = (st?.players || []).filter((p: any) => p.id === e.pid || (grp && String(p.group ?? "") === grp)).map((p: any) => ({ id: p.id, name: p.name, hcp: p.hcp, hcpSet: p.hcpSet, group: p.group }));
        const scores: any = {}, stats: any = {};
        for (const p of players) { if (st?.scores?.[p.id]) scores[p.id] = st.scores[p.id]; }
        if (st?.stats?.[e.pid]) stats[e.pid] = st.stats[e.pid];
        out.push({ accountId: e.accountId, record: {
          code: r.code, me: e.pid, participant: e.gid, source: "tournament", env: t.env === "test" ? "test" : "prod", eventId: t.code,
          rev: t.official.at, lifecycle: t.status === "corrected" ? "corrected" : "finalized", authoritative: true,
          name: t.cfg.name + (multi(t) ? ` · Round ${r.n}` : ""), courseName: r.course?.name || t.cfg.course?.name || "", teeName: r.course?.teeName || t.cfg.course?.teeName || null, course, players, scores, stats,
          formats: st?.formats, handicapMode: st?.handicapMode, teamMode: null, outing: true,
          playedAt: r.startedAt || r.startsAt || undefined, endedAt: r.completedAt || t.official.at, savedAt: t.official.at,
          entryStatus: e.status,
          tournament: { name: t.cfg.name, code: t.code, round: r.n, rounds: t.rounds.length, official: true, version: t.official.version, results: resultsFor(e.pid), roundCancelled: r.status === "cancelled" },
          acct: e.accountId,
        } });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- views
  publicEntry(t: Tour, e: TourEntry, groupOf: Record<string, string | null>) {
    const h = hcpFor(t, e); const r = curRound(t); const rh = roundHcp(t, r, e);
    return { pid: e.pid, name: e.name, kind: e.kind, status: e.status, reason: e.status !== "active" ? (e.reason || null) : null, wait: e.wait, checkedIn: e.checkedIn,
      hcpIndex: e.hcpIndex, hcpSource: e.hcpSource || "self", courseHcp: rh.courseHcp, playingHcp: rh.playingHcp, flight: h.flight, group: groupOf[e.pid] ?? null,
      cut: e.cut || null, penalties: e.penalties.map((x) => ({ id: x.id, strokes: x.strokes, hole: x.hole, reason: x.reason, at: x.at, round: x.round || 1 })) };
  }
  async view(t: Tour, o: { me?: TourEntry | null; staff?: boolean }) {
    const state = await this.storage.get<any>("state");
    const r = curRound(t);
    const groupOf = await this.groupMap(t, state);
    const teeTimes = r.n > 1 ? (r.teeTimes || {}) : t.teeTimes;
    const entries = Object.values(t.entries).sort((a, b) => a.createdAt - b.createdAt);
    const pubEntries = entries.map((e) => this.publicEntry(t, e, groupOf));
    const groups: Record<string, { group: string; teeTime: number | null; start: string | null; players: { pid: string; name: string; playingHcp: number; checkedIn: boolean }[] }> = {};
    for (const e of pubEntries) {
      if (!e.group || e.wait || e.status === "wd") continue;
      if (r.n > 1 && !isEligible(t.entries[e.pid])) continue;
      const g = groups[e.group] || (groups[e.group] = { group: e.group, teeTime: teeTimes[e.group] ?? null, start: r.n === 1 ? (state?.groupStarts?.[e.group] || null) : ((r as any).starts?.[e.group] || String(r.course?.holeNums?.[0] || 1)), players: [] });
      g.players.push({ pid: e.pid, name: e.name, playingHcp: e.playingHcp, checkedIn: e.checkedIn });
    }
    const isMulti = multi(t);
    const unreadable: number[] = [];
    const scores = isMulti ? await this.allScores(t, state, false, unreadable) : { 1: state?.scores || {} };
    const live = boardsOf(t, state, false);
    let agg: AggBoard[] | null = null;
    if (isMulti) {
      agg = this.aggBoards(t, scores, groupOf, false);
      // Position movement since the end of the previous round — only when every earlier round is closed.
      const prev = t.rounds.filter((x) => x.n < r.n);
      if (r.n > 1 && prev.every((x) => x.status === "complete" || x.status === "cancelled") && (r.status === "live" || r.status === "suspended")) {
        for (const b of agg) for (const row of b.rows) {
          const before = prev[prev.length - 1]?.posAfter?.[`${b.competition}|${b.flight ?? ""}|${row.pid}`];
          row.move = before != null && row.pos != null ? before - row.pos : null;
        }
      }
      // Cut line: actual once applied, projected while the cut round is in play.
      const cut = t.frozen?.cut || t.cfg.cut;
      if (cut) {
        const applied = Object.values(t.entries).some((e) => e.cut && e.cut.after === cut.after);
        const cutR = t.rounds[cut.after - 1];
        if (applied || (cutR && cutR.status !== "scheduled")) {
          const cb = this.cutBoard(t, scores, cut.after, cut.competition);
          const res = applied ? { made: new Set(Object.values(t.entries).filter((e) => e.cut?.made).map((e) => e.pid)), line: null as number | null } : applyCut(cb, cut);
          const line = applied ? Math.max(...cb.rows.filter((x) => res.made.has(x.pid)).map((x) => x.toPar), -999) : res.line;
          for (const b of agg) if (b.competition === cut.competition && line != null && line > -999) b.cutLine = { after: cut.after, toPar: line, projected: !applied, made: res.made.size };
        }
      }
    }
    const counts = { entered: entries.filter((e) => !e.wait && !(e.status === "wd" && isPreStart(t.status))).length, waitlist: entries.filter((e) => e.wait).length, checkedIn: entries.filter((e) => e.checkedIn && isEligible(e)).length };
    const gates: Record<number, any> = {}; for (const x of t.rounds) gates[x.n] = await this.gateView(t, x);
    const rounds = t.rounds.map((x) => ({ n: x.n, code: x.code, status: x.status, startsAt: x.startsAt, startedAt: x.startedAt, completedAt: x.completedAt,
      course: x.course ? { name: x.course.name, teeName: x.course.teeName, holes: x.course.holeNums.length, par: (x.course.pars || []).reduce((a: number, b) => a + (Number(b) || 0), 0) } : null,
      count: x.count, shortReason: x.shortReason || null, suspended: x.suspended, cancelled: x.cancelled || null, pending: !!gates[x.n]?.pending, gate: gates[x.n] || null }));
    const meEntry = o.me || null;
    const view: any = {
      ok: true, code: t.code, env: t.env, status: t.status, rev: t.rev, cfg: t.cfg, regOpen: this.regOpen(t),
      frozen: t.frozen ? { at: t.frozen.at, method: t.frozen.method, allowance: t.frozen.allowance, maxHcp: t.frozen.maxHcp, format: t.frozen.format, tieBreak: t.frozen.tieBreak, flights: t.frozen.flights, course: t.frozen.course, rounds: t.frozen.rounds ?? t.rounds.length, cut: t.frozen.cut ?? null } : null,
      suspended: t.suspended, cancelled: t.cancelled, startedAt: t.startedAt,
      rounds, cur: t.cur, multi: isMulti, agg, unreadable, playoffs: t.playoffs, shortRule: t.shortRule, officialLog: t.officialLog,
      cutRule: t.frozen?.cut ?? t.cfg.cut ?? null, cutText: (t.frozen?.cut ?? t.cfg.cut) ? cutText((t.frozen?.cut ?? t.cfg.cut)!) : null,
      counts, groups: Object.values(groups).sort((a, b) => Number(a.group) - Number(b.group)),
      boards: live, official: t.official,
      hcpSources: (() => { const c: Record<string, number> = {}; for (const e of entries) if (!e.wait) c[e.hcpSource || "self"] = (c[e.hcpSource || "self"] || 0) + 1; return c; })(),
      field: pubEntries.filter((e) => !e.wait && !(e.status === "wd" && isPreStart(t.status))).map((e) => ({ pid: e.pid, name: e.name, playingHcp: e.playingHcp, flight: e.flight, group: e.group, status: e.status, cut: e.cut })),
      me: meEntry ? { ...this.publicEntry(t, meEntry, groupOf), teeTime: groupOf[meEntry.pid] ? (teeTimes[String(groupOf[meEntry.pid])] ?? null) : null, scores: scores[r.n]?.[meEntry.pid] || {}, round: r.n, roundCode: r.code,
        canScoreNow: r.status === "live" && isEligible(meEntry) && (r.n === 1 || !!(r.groups && meEntry.pid in r.groups)) } : null,
    };
    if (o.staff) {
      const own = new Map(this.store.listOwnership().map((x) => [x.golferId, x]));
      view.roster = pubEntries.map((e) => ({ ...e, owner: own.get(t.entries[e.pid].gid)?.state || "open", thru: Object.keys(scores[r.n]?.[e.pid] || {}).length }));
      view.audit = auditList(this.sql, 200);
      view.pendingCorrections = (await pendingCorrections(this.gr, t)).map((x) => ({ correctionId: x.cid, pid: x.pid, name: t.entries[x.pid]?.name || "", round: x.round, hole: x.hole, to: x.to, at: x.at }));
      view.unsettled = isOfficial(t.status) || isPreStart(t.status) || !(r.status === "live" || r.status === "suspended") ? [] : this.unsettledIn(t, r, scores[r.n] || {}, groupOf, state);
      // Playoff candidates on each board (tied for first on score, complete cards).
      const src = isMulti ? (t.official?.agg || agg || []) : (t.official?.boards || live);
      view.playoffCandidates = (src as any[]).map((b) => ({ competition: b.competition, flight: b.flight, pids: playoffCandidates(b.rows) })).filter((x) => x.pids.length > 1);
    }
    viewT3(t, view, { state, scores, groupOf, staff: !!o.staff, boards: isMulti ? ((t.official?.agg || agg || []) as any[]) : (t.official?.boards || live) });
    return o.staff ? view : publicEvent(view); // PRIV8 — non-staff views are rebuilt from the EVENT_PUBLIC allowlist
  }
}

// Groups that differ by at most one golfer (no lonely final single).
function balancedGroups(pids: string[], size: number): Record<string, string> {
  const n = Math.ceil(pids.length / Math.max(1, size));
  const base = Math.floor(pids.length / Math.max(1, n)), extra = pids.length % Math.max(1, n);
  const assign: Record<string, string> = {}; let k = 0;
  for (let g = 1; g <= n; g++) { const cnt = base + (g <= extra ? 1 : 0); for (let j = 0; j < cnt; j++) assign[pids[k++]] = String(g); }
  return assign;
}

// ---------------------------------------------------------------- Integrity 3: child side of the protocol
// Apply a parent projection inside the child's write lock. Monotonic: only a strictly newer version is applied; the
// reply always ECHOES the version the child now holds (the parent acks only an exact echo). A closed round
// (complete/cancelled) reopens only with the parent's explicit `reopen` (audited rollback), never via a replay.
// The lease starts when the parent ISSUED the message (never later than now), so a delayed delivery cannot extend it.
//
// P0-TOUR — ATOMIC APPLY + APPLIED-VERSION MARKER. The projection ("tourChild", which now carries its full payload
// `p`) and the round state it mirrors into (players, course, round status; marker `state.tourProjSeq`) are written in
// ONE storage.put, so there is no point at which one is durable without the other. A child whose state still lags
// its projection (a record written by the earlier two-step apply, interrupted between the two writes) is healed
// before anything is acknowledged: a same-version redelivery re-applies the payload, and any delivery or
// verification rebuilds the state from the stored payload. The reply is only ever sent after the put resolved.
async function testOnce(storage: DurableObjectStorage, env: any, k: string): Promise<any> {
  if (env?.TEST_MODE !== "1") return null;
  const v = await storage.get(k); if (v) await storage.delete(k); return v ?? null;
}
function mirrorProjection(s: any, p: any, seq: number) {
  s.tournament = true; s.outing = true; s.regManaged = true; s.teamMode = null;
  s.tourStatus = p.tourStatus; s.tourRoundStatus = p.status; s.tourName = p.name; s.tourRound = p.n; s.tourRounds = p.rounds;
  s.name = `${p.name} · Round ${p.n}`;
  if (p.course) s.course = p.course; s.courseName = p.courseName; s.teeName = p.teeName;
  s.formats = { net: p.format !== "gross", gross: p.format !== "net", stableford: false, chicago: false, skins: false };
  s.handicapMode = p.format === "gross" ? "gross" : "perHole";
  s.players = s.players || [];
  for (const q of p.players || []) {
    const ex = s.players.find((x: any) => x.id === q.id);
    if (ex) Object.assign(ex, q); else s.players.push({ ...q });
  }
  s.groupTimes = { ...(p.teeTimes || {}) };
  if (p.groupStarts) s.groupStarts = { ...p.groupStarts };
  s.tourProjSeq = seq;
}
// One atomic write of projection + mirrored state. Runs under blockConcurrencyWhile (like mutateState) so no other
// state writer interleaves between the read and the put.
async function commitChildProjection(gr: GR, rec: any): Promise<any | null> {
  const storage: DurableObjectStorage = gr.ctx.storage;
  const run = async () => {
    const s: any = await storage.get("state"); if (!s) return null;
    mirrorProjection(s, rec.p, rec.seq);
    const crash = await testOnce(storage, gr.env, "__tourCrashApply");
    if (crash === "beforePut") return { crashed: true };
    if (crash === "evictBeforePut") await evictPoint(gr);   // TOUR4 — the child object is evicted mid-apply
    // TEST_MODE: reproduce the interruption the earlier two-step apply allowed (projection durable, state not).
    if (crash === "legacyPartial") { await storage.put("tourChild", rec); return { crashed: true }; }
    await storage.put({ tourChild: rec, state: s });
    return { state: s };
  };
  const bcw = (gr.ctx as any).blockConcurrencyWhile;
  return typeof bcw === "function" ? await bcw.call(gr.ctx, run) : await run();
}
export async function applyChildProjectionLocked(gr: GR, seq: number, p: any, reopen: boolean, issuedAt: number): Promise<any> {
  const storage: DurableObjectStorage = gr.ctx.storage;
  const st: any = await storage.get("state");
  if (!st || !p || st.tourParent !== p.parent) return { ok: false, error: "not-a-child" };
  const cur: any = await storage.get("tourChild");
  const leaseAt = Math.min(Date.now(), Number(issuedAt) || Date.now());
  const applied = Number(st.tourProjSeq);
  const lags = (v: number) => !(Number.isFinite(applied) && applied >= v);
  const apply = async (v: number, payload: any, lease: number, appliedAt: number) => {
    const rec = { seq: v, parent: payload.parent, n: payload.n, status: payload.status, holes: payload.holes, checkin: payload.checkin, entries: payload.entries, owners: payload.owners, p: payload, leaseAt: lease, appliedAt };
    const out = await commitChildProjection(gr, rec);
    if (!out) return { ok: false, error: "not-a-child" };
    if (out.crashed) return { ok: false, error: "injected-crash" };
    await (gr as any).tour7?.changed?.().catch?.(() => {}); // TOUR7 — a new name policy reaches this round's sockets
    gr.broadcast({ type: "state", state: out.state });
    return { ok: true, seq: v, scores: out.state?.scores || {} };
  };
  if (cur && cur.seq > seq) {
    // Older version: ignored. If our state lags the projection we hold, heal it from the stored payload first.
    if (cur.p && lags(cur.seq)) { const h = await apply(cur.seq, cur.p, Number(cur.leaseAt) || 0, Date.now()); if (!h.ok) return h; return { ...h, dup: true }; }
    return { ok: true, seq: cur.seq, dup: true, scores: st.scores || {} };
  }
  if (cur && cur.seq === seq) {
    const lease = Math.max(leaseAt, Number(cur.leaseAt) || 0);
    // Same version, state lags (interrupted earlier apply): re-apply before acknowledging.
    if (lags(seq)) { const h = await apply(seq, cur.p || p, lease, Date.now()); return h.ok ? { ...h, dup: true, healed: true } : h; }
    // Same version again (a retry, or the parent confirming it is still current): renew the lease.
    if (lease > (Number(cur.leaseAt) || 0)) await storage.put("tourChild", { ...cur, leaseAt: lease });
    return { ok: true, seq: cur.seq, dup: true, scores: st.scores || {} };
  }
  if (cur && TERMINAL_ROUND.has(String(cur.status)) && !TERMINAL_ROUND.has(String(p.status)) && !reopen) return { ok: false, error: "round-closed", seq: cur.seq };
  return apply(seq, p, leaseAt, Date.now());
}

// Lease verification: called by the child's scoring gate WHILE IT HOLDS THE CHILD'S WRITE LOCK. Reads the parent's
// durable intent (the parent answers lock-free), applies it if newer, and returns the child's current projection
// with a renewed lease — or null when the parent cannot be reached (the gate then fails closed, transiently).
// P0-TOUR: the renewed lease starts at the EARLIER of the moment this request was issued and the parent's issue
// time, never at arrival; the gate refuses to grant on an answer that arrived after that lease ran out.
export async function refreshChildFromParent(gr: GR): Promise<any | null> {
  const storage: DurableObjectStorage = gr.ctx.storage;
  const st: any = await storage.get("state");
  if (!st?.tourParent) return null;
  if ((gr.env as any).TEST_MODE === "1" && (await storage.get("__tourFailGate"))) return null;
  const asked = Date.now();
  let d: any;
  try {
    // TOUR4 — bounded: the caller holds this child's write lock; a hung parent counts as unreachable.
    d = await timed((async () => {
      const res = await gr.env.GOLF_ROUND.get(gr.env.GOLF_ROUND.idFromName(String(st.tourParent))).fetch("https://do/tour/gate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ n: Number(st.tourRound) || 0, child: String(st.code || "") }) });
      return res.json();
    })(), tourCallMs(gr.env));
  } catch { return null; }
  // TEST_MODE: the verification answer is delayed in transit (arrives this many ms after it was asked).
  const delay = Number(await testOnce(storage, gr.env, "__tourGateDelay")) || 0;
  if (delay > 0) await new Promise((r) => setTimeout(r, delay));
  if (!d?.ok || !d.p) return null;
  const issued = Math.min(asked, Number(d.issuedAt) || asked);
  const out = await applyChildProjectionLocked(gr, Number(d.seq) || 0, d.p, !!d.reopen, issued);
  if (!out.ok) return null;
  const c: any = await storage.get("tourChild");
  // The child holds a NEWER version than the parent's intent (not possible under this protocol): don't trust it.
  if (!c || c.seq !== Number(d.seq)) return null;
  return c;
}

// Parent: arm the shared alarm no later than `delay` from now (the position sweep may already have one).
export async function scheduleTourRetry(gr: GR, delay: number) {
  try {
    const storage: DurableObjectStorage = gr.ctx.storage;
    const at = Date.now() + delay; const cur = await storage.getAlarm();
    if (cur == null || cur > at) await storage.setAlarm(at);
  } catch { /* the next organizer action / sync retries */ }
}
// Parent alarm: re-deliver every unacknowledged intent under the write lock. Returns the next retry delay (ms), or
// null when nothing is pending (or retries are exhausted: the organizer's next action or "Retry now" resumes them).
export async function retryTourDeliveries(gr: GR): Promise<number | null> {
  // P0-TOUR — TEST_MODE: an integrity test holds the WHOLE retry alarm while it inspects an interrupted state, then
  // releases it (set and cleared by the test; inert in production). Without the hold the alarm legitimately
  // re-delivers TOUR_RETRY_MS after the interruption, so what the test reads depends on how fast the test host is.
  // A held alarm does nothing and re-arms itself, so the retry still happens once the hold is released.
  if ((gr.env as any).TEST_MODE === "1" && (await gr.ctx.storage.get("__tourHoldAlarm"))) return retryBase(gr.env);
  return gr.withWriteLock(async () => {
    const eng = new TourEngine(gr);
    const t = await eng.load(); if (!t) return null;
    if (await eng.reconcileOrphans(t)) await eng.save(t);
    let maxTries = 0, any = false;
    for (const r of t.rounds) {
      if (r.n === 1) continue;
      const pr = await eng.getProj(r.n); if (!eng.isPending(pr)) continue;
      if ((pr!.tries || 0) >= MAX_RETRIES) continue;
      const d = await eng.deliver(t, r);
      if (!d.ok) { any = true; maxTries = Math.max(maxTries, pr!.tries || 0); }
    }
    await eng.persistProjs();
    // TOUR4 — unfinished corrections, with no organizer present. Finished here ONLY when the card already holds the
    // corrected value (marker present): the card and the official result disagree, and the organizer's request
    // (who, what, reason) is fully recorded, so publishing it exactly once is the only consistent outcome. An
    // intent whose card was never written is NOT finished here: nothing is inconsistent, the organizer saw the
    // action fail, and publishing a new official version on the system's initiative is a committee decision —
    // it stays pending (Finish now / Discard). A round that cannot be read is retried (bounded, like deliveries).
    const corrNext = await finishCorrectionsByAlarm(gr, eng, t);
    if (!any) return corrNext;
    const next = Math.min(60000, retryBase(gr.env) * 2 ** Math.min(5, Math.max(0, maxTries - 1)));
    return corrNext == null ? next : Math.min(next, corrNext);
  });
}
async function finishCorrectionsByAlarm(gr: GR, eng: TourEngine, t: Tour): Promise<number | null> {
  if (!isOfficial(t.status)) return null;
  const corr = await pendingCorrections(gr, t);
  if (!corr.length) return null;
  // TOUR4b — TEST_MODE: an integrity test holds the alarm's correction healing while it inspects the interrupted state
  // (set and cleared by the test; inert in production).
  if ((gr.env as any).TEST_MODE === "1" && (await gr.ctx.storage.get("__tourHoldCorrAlarm"))) return null;
  let retry = 0;
  for (const it of corr) eng.finishing.add(it.cid);
  for (const it of corr) {
    const tries = Number((it as any).alarmTries) || 0;
    if (tries >= MAX_RETRIES) continue;
    const m = await cardMarker(gr, eng, t, it);
    if (m.ok && (!m.mark || m.mark.discarded)) continue;   // nothing written: the organizer decides
    let done = false;
    if (m.ok) {
      try { done = !(await rollForwardCorrection(gr, eng, t, it, "system")); }
      catch (e) { if (!(e instanceof RoundUnreachable || e instanceof CorrectionPending)) throw e; }
    }
    if (!done) {
      // Nothing of this attempt is kept: the record is re-read by the next run.
      eng.pending.length = 0;
      await gr.ctx.storage.put(corrKey(it.cid), { ...it, alarmTries: tries + 1 });
      retry = Math.max(retry, tries + 1);
      break;
    }
    await eng.save(t);
    await gr.ctx.storage.delete(corrKey(it.cid));
    await eng.syncState(t);
  }
  return retry ? Math.min(60000, retryBase(gr.env) * 2 ** Math.min(5, retry - 1)) : null;
}

// ---------------------------------------------------------------- P0-TOUR: recoverable commissioner corrections
// A finalized score correction touches up to two objects (the round's card, the parent's record + audit), so it is
// made recoverable with an idempotent CORRECTION ID chosen by the organizer's device and reused on every retry:
//   1. INTENT. The parent stores `tourCorr:<id>` (who, what, reason) before touching any card. Shown to the
//      organizer as pending ("Finish correction") until step 3 commits.
//   2. CARD. The card cell and a marker `tourCorrCard:<id>` holding the value it replaced are written in ONE put
//      (in this object for round 1, in the child for later rounds). A repeat with the same id finds the marker and
//      returns the ORIGINAL before-value without writing again, so the audit's "from" survives any number of retries.
//   3. RECORD. The new official version, the audit row (same synchronous block = one transaction) and
//      `corrIds[id]` are committed by one save(). A repeat after this point is answered as a replay: no second
//      version, no second audit row.
// An interruption anywhere leaves either nothing, or an intent (+ maybe the card) that the same id, or "Retry now"
// (sync), rolls forward to exactly one audited version.
const cleanCid = (v: any) => { const x = String(v ?? "").trim(); return /^[A-Za-z0-9_-]{6,64}$/.test(x) ? x : ""; };
const corrKey = (cid: string) => `tourCorr:${cid}`;
const MAX_CORR_IDS = 300;
export interface CorrIntent { cid: string; pid: string; round: number; hole: number; to: number | null; putts?: number | null /* WS-SV: undefined = keep */; reason: string; actor: string; at: number }
async function correctCardLocked(gr: GR, pid: string, hole: number, strokes: number | null, cid: string, putts?: number | null): Promise<{ ok: boolean; prev?: any; prevPutts?: any; dup?: boolean; error?: string; strokes?: any; putts?: any }> {
  const storage: DurableObjectStorage = gr.ctx.storage;
  const mk = cid ? `tourCorrCard:${cid}` : "";
  if (mk) {
    const m: any = await storage.get(mk);
    if (m) {
      if (m.discarded) return { ok: false, error: "correction-discarded" };   // TOUR4 — a late request for a discarded id writes nothing
      if (m.pid !== pid || m.hole !== hole || (m.to ?? null) !== strokes || m.putts !== putts) return { ok: false, error: "correction-id-reused" };
      return { ok: true, prev: m.prev ?? null, prevPutts: m.prevPutts ?? null, dup: true };
    }
  }
  const st0 = await storage.get<any>("state");
  const prev = st0?.scores?.[pid]?.[hole] ?? null;
  const prevPutts = st0?.stats?.[pid]?.[hole]?.putts ?? null;
  const bad = svCorrection(st0, pid, hole, strokes, putts);   // WS-SV — strokes below putts refused (structured), nothing written
  if (bad) return { ok: false, ...bad };
  const extra = mk ? { [mk]: { pid, hole, prev, prevPutts, to: strokes, ...(putts !== undefined ? { putts } : {}), at: Date.now() } } : undefined;
  const s1 = await gr.writeLegacyCellLocked(`score:${pid}:${hole}`, (st: any) => { st.scores[pid] = st.scores[pid] || {}; if (strokes == null) delete st.scores[pid][hole]; else st.scores[pid][hole] = strokes; svApplyCorrection(st, pid, hole, putts); }, true, extra);
  if (!s1) return { ok: false, error: "write-failed" };
  gr.broadcast({ type: "state", state: s1 });
  return { ok: true, prev, prevPutts };
}
// TOUR4 — Discard: under the write lock of the object holding the card, either find the card already written (the
// correction can only be finished) or leave a tombstone marker, so a request for this id that is still in flight
// (timed out, delayed) can never write the card afterwards.
async function discardCardLocked(gr: GR, cid: string): Promise<{ ok: boolean; error?: string }> {
  const mk = `tourCorrCard:${cid}`;
  const m: any = await gr.ctx.storage.get(mk);
  if (m && !m.discarded) return { ok: false, error: "correction-written" };
  if (!m) await gr.ctx.storage.put(mk, { discarded: true, at: Date.now() });
  return { ok: true };
}
// TOUR4 — was this correction's card written? { ok:false } = the round could not be read (unknown).
async function cardMarker(gr: GR, eng: TourEngine, t: Tour, it: CorrIntent): Promise<{ ok: boolean; mark?: any }> {
  if (it.round === 1) return { ok: true, mark: (await gr.ctx.storage.get(`tourCorrCard:${it.cid}`)) ?? null };
  const x = t.rounds[it.round - 1]; if (!x) return { ok: false };
  const d = await eng.childCall(x, "corrmark", { cid: it.cid });
  return d.ok ? { ok: true, mark: d.mark ?? null } : { ok: false };
}
async function pendingCorrections(gr: GR, t: Tour): Promise<CorrIntent[]> {
  const done = (t as any).corrIds || {};
  const out: CorrIntent[] = [];
  const m = await gr.ctx.storage.list({ prefix: "tourCorr:" }) as Map<string, CorrIntent>;
  for (const [k, it] of m) { if (done[it?.cid]) await gr.ctx.storage.delete(k); else if (it) out.push(it); }
  return out.sort((a, b) => a.at - b.at);
}
// Steps 2 + (in memory) 3 for one intent. The caller's save() commits the record. Returns a refusal or null.
async function rollForwardCorrection(gr: GR, eng: TourEngine, t: Tour, it: CorrIntent, by: string): Promise<Response | null> {
  if (!isOfficial(t.status)) return J({ ok: false, error: "not-final" }, 409);
  const e = t.entries[it.pid]; const x = t.rounds[it.round - 1];
  if (!e || !x) return J({ ok: false, error: "no-entry" }, 404);
  if (multi(t)) await eng.allScores(t); // the new official version reads every round: check BEFORE writing the card
  let prev: any = null; let prevPutts: any = null;
  const svRefuse = async (r: any) => { await gr.ctx.storage.delete(corrKey(it.cid)); return J({ ok: false, error: r.error, strokes: r.strokes, putts: r.putts, round: x.n }, 409); };   // WS-SV — nothing written: drop the intent
  if (x.n === 1) {
    const c = await correctCardLocked(gr, it.pid, it.hole, it.to, it.cid, it.putts);
    if (!c.ok && c.error === "strokes-below-putts") return svRefuse(c);
    if (!c.ok) return J({ ok: false, error: c.error || "write-failed" }, c.error === "correction-id-reused" || c.error === "correction-discarded" ? 409 : 503);
    prev = c.prev ?? null; prevPutts = c.prevPutts ?? null;
  } else {
    const d = await eng.childCall(x, "correct", { pid: it.pid, hole: it.hole, strokes: it.to, cid: it.cid, ...(it.putts !== undefined ? { putts: it.putts } : {}) });
    if (!d.ok && d.error === "strokes-below-putts") return svRefuse(d);
    if (!d.ok) return J({ ok: false, error: d.error || "round-unreachable", round: x.n }, d.error === "correction-id-reused" || d.error === "correction-discarded" ? 409 : 503);
    prev = d.prev ?? null; prevPutts = d.prevPutts ?? null;
  }
  await crashPoint(gr, "corr-afterCard");
  t.status = "corrected";
  await eng.officialize(t, it.actor, "correction", it.reason);
  const version = t.official!.version;
  eng.audit(it.actor, "correction", { what: "score", reason: it.reason, version, pid: it.pid, name: e.name, round: x.n, hole: it.hole, from: prev, to: it.to, ...(it.putts !== undefined ? { puttsFrom: prevPutts, puttsTo: it.putts } : {}), correctionId: it.cid, ...(by && by !== it.actor ? { completedBy: by } : {}) });
  const ids: Record<string, { version: number; at: number }> = (t as any).corrIds || ((t as any).corrIds = {});
  ids[it.cid] = { version, at: Date.now() };
  const keys = Object.keys(ids); if (keys.length > MAX_CORR_IDS) for (const k of keys.sort((a, b) => ids[a].at - ids[b].at).slice(0, keys.length - MAX_CORR_IDS)) delete ids[k];
  return null;
}

// ---------------------------------------------------------------- CHILD round object (/tour/child/*)
// Reached only from the parent tournament's object (the Worker never routes here). The child keeps that round's
// authoritative cards + the projection its gate reads.
// TOUR4 — TEST_MODE fault on the next child request for `seg` (consumed on use): "throw" (the caller's fetch rejects,
// nothing done), "before" (refused, nothing done), "after" (done, the answer is lost), "hang" (done, the answer
// arrives `ms` late), "delay" (the REQUEST arrives `ms` late, then is done: an old message landing after newer ones).
// `n` repeats it for the next n requests to that segment.
async function handleChild(gr: GR, seg: string, b: any): Promise<Response> {
  const f: any = (gr.env as any).TEST_MODE === "1" ? await gr.ctx.storage.get("__tourChildFault") : null;
  if (!f || f.seg !== seg) return handleChildInner(gr, seg, b);
  if (Number(f.n) > 1) await gr.ctx.storage.put("__tourChildFault", { ...f, n: Number(f.n) - 1 }); else await gr.ctx.storage.delete("__tourChildFault");
  const wait = () => new Promise((r) => setTimeout(r, Number(f.ms) || 0));
  if (f.mode === "throw") throw new Error("injected-child-throw");
  if (f.mode === "before") return J({ ok: false, error: "injected" }, 503);
  if (f.mode === "delay") await wait();
  const res = await handleChildInner(gr, seg, b);
  if (f.mode === "after") return J({ ok: false, error: "injected-after" }, 503);
  if (f.mode === "hang") await wait();
  return res;
}
async function handleChildInner(gr: GR, seg: string, b: any): Promise<Response> {
  const storage: DurableObjectStorage = gr.ctx.storage;
  if (seg === "scores") {
    if ((gr.env as any).TEST_MODE === "1" && (await storage.get("__tourFailScores"))) return J({ ok: false, error: "injected" }, 503);
    const st: any = await storage.get("state"); return J({ ok: true, scores: st?.scores || {} });
  }
  if (seg === "state") { const st: any = await storage.get("state"); return J({ ok: true, state: st ? { players: st.players, scores: st.scores, stats: st.stats, formats: st.formats, handicapMode: st.handicapMode } : null }); }
  if (seg === "__fail" && (gr.env as any).TEST_MODE === "1") {
    // mode "before": refuse the push (network failure on fan-out); "after": apply it, then fail the response (lost
    // ack). gate: the parent cannot be reached for lease verification.
    await storage.put("__tourFailProject", b.on ? (b.mode === "after" ? "after" : "before") : false);
    if (b.gate !== undefined) await storage.put("__tourFailGate", !!b.gate);
    return J({ ok: true });
  }
  if (seg === "project") {
    const fail = (gr.env as any).TEST_MODE === "1" ? await storage.get("__tourFailProject") : false;
    if (fail === "before" || fail === true) return J({ ok: false, error: "injected" }, 503);
    return gr.withWriteLock(async () => {
      const out = await applyChildProjectionLocked(gr, Number(b.seq) || 0, b.p || {}, !!b.reopen, Number(b.issuedAt) || Date.now());
      if (fail === "after") return J({ ok: false, error: "injected-after-apply" }, 503);
      return J(out, out.ok ? 200 : 409);
    });
  }
  if (seg === "play") {
    const c: any = await storage.get("tourChild"); const pid = String(b.pid || "");
    if (!c || !c.entries?.[pid]) return J({ ok: false, error: "not-entered" }, 403);
    let sk = await storage.get<string>("sk:" + pid);
    if (!sk) { sk = crypto.randomUUID().replace(/-/g, ""); await storage.put("sk:" + pid, sk); }
    return J({ ok: true, sk });
  }
  if (seg === "corrmark") return J({ ok: true, mark: (await storage.get(`tourCorrCard:${cleanCid(b.cid)}`)) ?? null });   // TOUR4
  if (seg === "corrdiscard") return gr.withWriteLock(async () => { const out = await discardCardLocked(gr, cleanCid(b.cid)); return J(out, out.ok ? 200 : 409); });   // TOUR4
  if (seg === "correct") {
    const pid = String(b.pid || ""), hole = Number(b.hole), strokes = b.strokes == null ? null : Number(b.strokes);
    const putts = b.putts === undefined ? undefined : b.putts === null ? null : Number(b.putts);   // WS-SV — optional
    return gr.withWriteLock(async () => {
      const out: any = await correctCardLocked(gr, pid, hole, strokes, cleanCid(b.cid), putts);
      return J(out, out.ok ? 200 : (out.error === "correction-id-reused" || out.error === "strokes-below-putts") ? 409 : 503);
    });
  }
  return J({ ok: false, error: "bad-request" }, 400);
}

// ---------------------------------------------------------------- dispatcher (from GolfRound.fetch for /tour/*)
export async function handleTour(gr: GR, seg: string, request: Request): Promise<Response> {
  const state = await gr.ctx.storage.get("state");
  const b: any = request.method === "POST" ? await request.json<any>().catch(() => ({})) : {};
  if (seg.startsWith("child/")) return handleChild(gr, seg.slice(6), b);
  // Integrity 3 — lease verification for a child round. LOCK-FREE on purpose (the caller holds the child's lock and
  // this parent may be waiting on that lock): it reads only the durable intent, which is written before any fan-out.
  if (seg === "gate" && request.method === "POST") {
    const n = Number(b.n) || 0;
    const t0: any = await gr.ctx.storage.get("tour");
    if (!t0 || n < 2) return J({ ok: false, error: "not-a-tournament" }, 404);
    const t = normalize(t0); const r = t.rounds[n - 1];
    if (!r || String(b.child || "") !== r.code) return J({ ok: false, error: "not-a-child" }, 403);
    // TOUR4 — TEST_MODE: the parent is unavailable for verification ("throw") or answers `ms` late ({ hang }).
    if ((gr.env as any).TEST_MODE === "1") { const gf: any = await testFlag(gr, "__tourGateFault"); if (gf === "throw") throw new Error("injected-parent-throw"); if (gf?.hang) await new Promise((x) => setTimeout(x, Number(gf.hang))); }
    const pr = await gr.ctx.storage.get<ProjRecord>(projKey(n));
    if (pr) return J({ ok: true, seq: pr.seq, p: pr.p, reopen: pr.reopen, issuedAt: Date.now() });
    if (r.status === "scheduled") return J({ ok: false, error: "not-started" }, 409);
    // A record from before this protocol: answer with the record's own projection at its recorded version.
    return J({ ok: true, seq: r.seq, p: new TourEngine(gr).projection(t, r), reopen: false, issuedAt: Date.now() });
  }
  if (seg === "__test" && (gr.env as any).TEST_MODE === "1") {
    // Failure injection + raw reads for the integrity suites only (TEST_MODE; 404 otherwise).
    if (b.set) for (const [k, v] of Object.entries(b.set)) { if (v === null) await gr.ctx.storage.delete(k); else await gr.ctx.storage.put(k, v); }
    const out: any = {};
    for (const k of (Array.isArray(b.get) ? b.get : [])) out[k] = (await gr.ctx.storage.get(String(k))) ?? null;
    if (b.alarm) out.alarm = await gr.ctx.storage.getAlarm();
    if (b.list) out.list = Object.fromEntries(await gr.ctx.storage.list({ prefix: String(b.list) }));   // TOUR4
    if (b.audit) out.audit = ((() => { try { return (gr.ctx.storage as any).sql.exec("SELECT action, detail FROM tour_audit ORDER BY id").toArray(); } catch { return []; } })() as any[]).map((x) => ({ action: String(x.action), detail: (() => { try { return JSON.parse(String(x.detail)); } catch { return null; } })() }));   // TOUR4: every row (the view keeps 200)
    out.inst = (gr as any).__tour4Inst || ((gr as any).__tour4Inst = crypto.randomUUID());   // TOUR4: changes only when the instance is replaced
    if (b.evict) await evictPoint(gr);   // TOUR4 — drop this instance (memory, caches, locks); storage is all that survives
    return J({ ok: true, ...out });
  }
  if (!state) return J({ ok: false, error: "not-found" }, 404);
  if (state.retired) return J({ ok: false, error: "retired" }, 410);
  const eng = new TourEngine(gr);
  const selfOrgId = String(state.orgId || ""), selfEnv = String(state.env || "prod");

  // Live staff authorization at THIS boundary. Runs BEFORE the write lock (it awaits another object).
  const requireStaff = async (action: OrgAction): Promise<Response | null> => {
    // COURSE-COMP — a golfer-organized (private) tournament: its organizer is the creating account, never a club's
    // staff (whatever course it is played on). The same engine runs it; only this gate differs.
    const own = ownerOf("tournament", state);
    if (own.kind === "golfer") return golferOrganizer(own, await organizerKey(String(b?.actorId || ""))) ? null : J({ ok: false, error: "not-organizer" }, 403);
    if (!selfOrgId || String(b?.orgId || "") !== selfOrgId) return J({ ok: false, error: "ownership" }, 403);
    const actorId = String(b?.actorId || ""); if (!actorId) return J({ ok: false, error: "no-actor" }, 401);
    if (!gr.env.ORG) return J({ ok: false, error: "org-unavailable" }, 503);
    let view: any;
    try { view = await (await gr.env.ORG.get(gr.env.ORG.idFromName(selfOrgId)).fetch("https://do/get", { headers: { "x-actor": actorId } })).json(); }
    catch { return J({ ok: false, error: "org-unreachable" }, 503); }
    if (!view.ok || !view.role) return J({ ok: false, error: "not-a-member" }, 403);
    if (!can(view.role, action)) return J({ ok: false, error: "forbidden" }, 403);
    if (String(view.org?.env || "prod") !== selfEnv) return J({ ok: false, error: "env" }, 403);
    const code = String(state.code || "").toUpperCase();
    if (!(view.events || []).some((e: any) => String(e.code).toUpperCase() === code && e.type === "tournament")) return J({ ok: false, error: "not-in-index" }, 403);
    return null;
  };
  const locked = (fn: () => Promise<Response>): Promise<Response> => gr.withWriteLock(fn);

  if (seg === "create" && request.method === "POST") {
    const deny = await requireStaff("manageEvents"); if (deny) return deny;
    return locked(async () => {
      const existing = await eng.load();
      if (existing) return J({ ok: true, already: true, status: existing.status });
      const cfg = cleanConfig(b.cfg || {}, DEFAULT_CONFIG);
      const t: Tour = normalize({ v: 2, code: String(state.code || "").toUpperCase(), orgId: selfOrgId, env: selfEnv, status: "draft", cfg, createdAt: Date.now(), createdBy: String(b.actorId), rev: 0, entries: {}, teeTimes: {}, frozen: null, suspended: null, official: null, cancelled: null, startedAt: null } as any);
      eng.store.setConfig({ mode: "individual", capacity: cfg.capacity, waitlist: cfg.waitlist } as any);
      eng.audit(String(b.actorId), "created", { name: cfg.name, rounds: cfg.rounds, ...(b.from ? { from: String(b.from).slice(0, 12) } : {}) });
      await eng.save(t); await eng.syncState(t);
      return J({ ok: true, status: t.status });
    });
  }

  const resolveMe = async (t: Tour): Promise<TourEntry | null> => {
    const acct = String(b.accountId || "");
    if (acct) return eng.entryByAccount(t, acct);
    const gpid = String(b.guestPid || ""), tok = String(b.guestToken || "");
    if (gpid && tok) { const e = t.entries[gpid]; if (e && e.kind === "guest" && await eng.store.verifyGuest(e.gid, tok)) return e; }
    return null;
  };

  if (seg === "view") {
    const t = await eng.load();
    if (!t) return J({ ok: false, error: "not-a-tournament" }, 404);
    return J(await eng.view(t, { me: await resolveMe(t), staff: !!b.staff }));
  }
  if (seg === "sched") { // P14-C: is this account entered, and when does it play?
    const t = await eng.load(); if (!t) return J({ ok: false, error: "not-a-tournament" }, 404);
    const e = b.accountId ? eng.entryByAccount(t, String(b.accountId)) : null;
    return J({ ok: true, on: !!e && e.status !== "wd" && t.status !== "draft", wait: !!e?.wait, ...(e?.openedAt && !e.wait ? { openedAt: e.openedAt } : {}), name: t.cfg.name, status: t.status, tz: t.cfg.tz || null,
      rounds: t.rounds.filter((r) => r.status !== "complete" && r.status !== "cancelled").map((r) => ({ n: r.n, startsAt: r.startsAt, course: (r.course || (r.n === 1 ? t.cfg.course : t.cfg.laterRounds?.[r.n - 2]?.course) as any)?.name || null })) });
  }
  if (seg === "series-rows") { const t = await eng.load(); if (!t) return J({ ok: false, error: "not-a-tournament" }, 404); return J(await seriesRowsOf(t)); }
  if (seg === "history" && request.method === "POST") {
    const t = await eng.load(); if (!t) return J({ ok: false, error: "not-a-tournament" }, 404);
    return J({ ok: true, records: await eng.historyRecords(t) });
  }

  // Finish a mutation: project the live child round (entries/check-in/handicaps may have changed), save, mirror.
  // Integrity 3: the record, its audit rows and the staged child intent are committed in ONE put BEFORE any
  // fan-out; then every round with an undelivered intent is pushed and the verified acks recorded. The response
  // says which rounds confirmed and which are still pending (the UI shows the difference).
  const finish = async (t: Tour, extra: any = {}) => {
    const r = curRound(t);
    if (r.n > 1 && r.status !== "scheduled") {
      const cur = await eng.getProj(r.n);
      if (JSON.stringify(cur?.p) !== JSON.stringify(eng.projection(t, r))) await eng.stage(t, r);
    }
    const crash = await testFlag(gr, "__tourCrash");
    if (crash === "beforeIntent") return J({ ok: false, error: "injected-crash" }, 500);
    await eng.save(t);
    if (crash === "afterIntent") return J({ ok: false, error: "injected-crash" }, 500);
    return J({ ok: true, status: t.status, rev: t.rev, gate: await fanOut(t), ...extra });
  };
  const fanOut = async (t: Tour) => {
    const confirmed: number[] = [];
    for (const x of t.rounds) {
      if (x.n === 1 || !eng.isPending(await eng.getProj(x.n))) continue;
      const d = await eng.deliver(t, x); if (d.ok) confirmed.push(x.n);
    }
    await crashPoint(gr, "fanout-afterDeliver");
    await eng.persistProjs();
    await crashPoint(gr, "fanout-beforeMirror");
    await eng.syncState(t);
    return { confirmed, pending: await eng.pendingRounds(t) };
  };

  if (seg.startsWith("x/")) return handleTourX(gr, eng, seg.slice(2), b, { locked, finish, resolveMe }); // WS-T5 — spectator, display, consent, series pass

  if (seg === "register" && request.method === "POST") {
    return locked(async () => {
      const t = await eng.load(); if (!t) return J({ ok: false, error: "not-a-tournament" }, 404);
      const acct = String(b.accountId || "");
      const guestToken = String(b.guestToken || "");
      if (!acct && !(guestToken.length >= 32 && guestToken.length <= 128)) return J({ ok: false, error: "identity-required" }, 401);
      if (!acct && !t.cfg.guests) return J({ ok: false, error: "account-required" }, 403);
      if (acct) { const mine = eng.entryByAccount(t, acct); if (mine) return J({ ok: true, already: true, pid: mine.pid, wait: mine.wait }); }
      if (!eng.regOpen(t)) return J({ ok: false, error: t.status === "registration" ? "registration-closed" : `tournament-${t.status}` }, 409);
      const elig = eligibilityProblem(t.cfg.eligibility, cleanIndex(b.hcpIndex)); if (elig) return J({ ok: false, error: elig }, 403);
      const opKey = acct ? "acct:" + acct : "guest:" + String(b.opId || guestToken).slice(0, 80);
      const src: HcpSource = acct && b.hcpSource === "gs2" ? "gs2" : "self";
      const r = await eng.register(t, { name: b.name, hcpIndex: cleanIndex(b.hcpIndex), hcpSource: src, accountId: acct || null, kind: acct ? "account" : "guest", opKey, guestToken: acct ? undefined : guestToken, actor: acct || "guest" });
      if (!r.ok) return J({ ok: false, error: r.error }, r.error === "full" ? 409 : 400);
      await eng.save(t); await eng.syncState(t);
      return J({ ok: true, pid: r.entry.pid, wait: r.entry.wait, replay: r.replay });
    });
  }

  if (seg === "play" && request.method === "POST") {
    return locked(async () => {
      const t = await eng.load(); if (!t) return J({ ok: false, error: "not-a-tournament" }, 404);
      const me = await resolveMe(t);
      if (!me) return J({ ok: false, error: "not-entered" }, 403);
      if (me.wait) return J({ ok: false, error: "waitlisted" }, 409);
      if (t.status === "cancelled" || t.status === "draft") return J({ ok: false, error: `tournament-${t.status}` }, 409);
      // The current round, or the last round this golfer played in (missed cut / between rounds -> their card).
      let r = curRound(t);
      if (r.n > 1 && !(r.groups && me.pid in r.groups)) r = [...t.rounds].reverse().find((x) => x.n === 1 || (x.groups && me.pid in x.groups)) || t.rounds[0];
      const warn = t.cfg.checkin !== "off" && !me.checkedIn && r.status === "live" ? (t.cfg.checkin === "require" ? "checkin-required" : "not-checked-in") : null;
      if (r.n === 1) { const sk = await eng.mintSk(me.pid); return J({ ok: true, code: t.code, pid: me.pid, sk, round: 1, warn }); }
      const d = await eng.childCall(r, "play", { pid: me.pid });
      if (!d.ok) return J({ ok: false, error: d.error || "round-unreachable" }, 503);
      return J({ ok: true, code: r.code, pid: me.pid, sk: d.sk, round: r.n, warn });
    });
  }

  if (seg === "self" && request.method === "POST") {
    return locked(async () => {
      const t = await eng.load(); if (!t) return J({ ok: false, error: "not-a-tournament" }, 404);
      const me = await resolveMe(t);
      if (!me) return J({ ok: false, error: "not-entered" }, 403);
      const act = String(b.action || "");
      const r = curRound(t);
      if (act === "checkin") {
        if (t.cfg.checkin === "off") return J({ ok: false, error: "checkin-off" }, 409);
        if (!(t.status === "registration" || t.status === "published" || t.status === "in_progress" || t.status === "resumed")) return J({ ok: false, error: `tournament-${t.status}` }, 409);
        const start = r.n === 1 ? t.cfg.startsAt : r.startsAt;
        if (start && Date.now() < start - 12 * 3600000) return J({ ok: false, error: "too-early" }, 409);
        if (!isEligible(me)) return J({ ok: false, error: "not-eligible" }, 409);
        eng.store.setCheckin(me.gid, true); me.checkedIn = true;
        eng.audit(me.accountId || "guest", "self-checkin", { pid: me.pid, round: r.n });
        return finish(t);
      }
      if (act === "withdraw") {
        if (isOfficial(t.status) || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
        if (isPreStart(t.status)) {
          const g = eng.store.getGolfer(me.gid); if (g) eng.store.cancelRegistration(g.regId);
          delete t.entries[me.pid]; await eng.removePlayer(me.pid);
          eng.audit(me.accountId || "guest", "withdrew", { pid: me.pid, name: me.name, before: "start" });
          await eng.promoteWaitlist(t, "system");
        } else {
          me.status = "wd"; me.reason = "Withdrew";
          eng.audit(me.accountId || "guest", "withdrew", { pid: me.pid, name: me.name, before: "finish", round: r.n });
        }
        return finish(t);
      }
      return J({ ok: false, error: "bad-action" }, 400);
    });
  }

  if (seg === "admin" && request.method === "POST") {
    const action = String(b.action || "");
    const deny = await requireStaff(action === "checkin" ? "checkIn" : "manageEvents"); if (deny) return deny;
    return locked(async () => {
      const t = await eng.load(); if (!t) return J({ ok: false, error: "not-a-tournament" }, 404);
      try { return await adminAction(gr, eng, t, b, action, finish); }
      catch (e) {
        // Nothing was committed: the record is only written by save(), which an unreachable read precedes.
        if (e instanceof RoundUnreachable) { eng.pending.length = 0; return J({ ok: false, error: "round-unreachable", round: e.n }, 503); }
        if (e instanceof InjectedCrash) { eng.pending.length = 0; return J({ ok: false, error: "injected-crash", at: e.at }, 500); }
        if (e instanceof CorrectionPending) { eng.pending.length = 0; return J({ ok: false, error: "correction-pending", correctionId: e.cid }, 409); }   // TOUR4
        throw e;
      }
    });
  }

  return J({ ok: false, error: "bad-request" }, 400);
}

async function adminAction(gr: GR, eng: TourEngine, t: Tour, b: any, action: string, finish: (t: Tour, extra?: any) => Promise<Response>): Promise<Response> {
  const actor = String(b.actorId);
  const reason = cleanReason(b.reason);
  const official = isOfficial(t.status);
  const needReason = () => J({ ok: false, error: "reason-required" }, 400);
  const correction = async (what: string, detail: any) => {
    t.status = "corrected";
    await eng.officialize(t, actor, "correction", reason);
    eng.audit(actor, "correction", { what, reason, version: t.official!.version, ...detail });
  };
  const done = (extra: any = {}) => finish(t, extra);
  const entry = () => t.entries[String(b.pid || "")] || null;
  const r = curRound(t);
  // Recoverable coordination: re-deliver any projection a child has not acknowledged yet.
  await eng.ensureProjections(t);

  { const t3 = await adminT3(gr, eng, t, b, action, finish); if (t3) return t3; }
  // "Retry now": re-deliver (done above), reconcile the live round's projection with the record (e.g. a close that an
  // interrupted completion left behind is rolled back, audited), and report what is still pending.
  if (action === "sync") {
    // P0-TOUR — "Retry now" also finishes any correction an interruption left half-done (same id, so exactly once).
    const corr = await pendingCorrections(gr, t);
    for (const it of corr) eng.finishing.add(it.cid);   // TOUR4
    for (const it of corr) { const refused = await rollForwardCorrection(gr, eng, t, it, actor); if (refused) return refused; }
    const res = await finish(t); const d: any = await res.json();
    if (res.ok) for (const it of corr) await gr.ctx.storage.delete(corrKey(it.cid));
    return J({ ...d, pending: d.gate?.pending || [], ...(corr.length ? { corrected: corr.map((x) => x.cid) } : {}) }, res.status);
  }
  if (action === "__failChild" && (gr.env as any).TEST_MODE === "1") {
    const x = t.rounds[Number(b.n) - 1]; if (!x || x.n < 2) return J({ ok: false, error: "bad-round" }, 400);
    await eng.childCall(x, "__fail", { on: !!b.on, mode: b.mode, gate: b.gate }); return J({ ok: true });
  }

  if (action === "config") {
    const patch = b.patch && typeof b.patch === "object" ? b.patch : {};
    if (official || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
    const INTEGRITY = ["course", "format", "allowance", "maxHcp", "flights", "tieBreak", "rounds", "cut", "start", "skins", "prizePlaces"];
    if (!isPreStart(t.status)) {
      if (Object.keys(patch).some((k) => INTEGRITY.includes(k))) return J({ ok: false, error: "rules-frozen" }, 409);
      // Later rounds: dates of rounds not yet started may move; their course/tee is frozen at the start.
      if ("laterRounds" in patch) {
        const next = cleanConfig({ laterRounds: patch.laterRounds }, t.cfg).laterRounds;
        const bad = next.some((x, i) => JSON.stringify(x.course) !== JSON.stringify(t.cfg.laterRounds[i]?.course) || (t.rounds[i + 1] && t.rounds[i + 1].status !== "scheduled" && x.startsAt !== t.cfg.laterRounds[i]?.startsAt));
        if (bad) return J({ ok: false, error: "rules-frozen" }, 409);
      }
    }
    const before = t.cfg;
    t.cfg = cleanConfig(patch, t.cfg);
    if ("capacity" in patch || "waitlist" in patch) {
      const rr = eng.store.setConfig({ capacity: t.cfg.capacity, waitlist: t.cfg.waitlist } as any);
      if (!rr.ok) { t.cfg = before; return J({ ok: false, error: "capacity-below-field" }, 409); }
      await eng.promoteWaitlist(t, actor);
    }
    if (("startsAt" in patch || "teeInterval" in patch || "start" in patch || "course" in patch) && isPreStart(t.status)) await retime(eng, t);
    if ("laterRounds" in patch) for (const x of t.rounds) if (x.n > 1 && x.status === "scheduled") x.startsAt = roundStart(t.cfg, x.n);
    eng.audit(actor, "config", { fields: Object.keys(patch) });
    return done();
  }

  if (["publish", "unpublish", "openRegistration", "closeRegistration", "start", "suspend", "resume", "finalize", "cancel"].includes(action)) {
    const a = action as TourAction;
    if (!canTransition(t.status, a)) return J({ ok: false, error: "bad-transition", status: t.status }, 409);
    if (a === "publish") {
      const probs = publishProblems(t.cfg); if (probs.length) return J({ ok: false, error: "incomplete", problems: probs }, 400);
      t.status = b.openRegistration === false ? "published" : "registration";
      eng.audit(actor, "published", { registration: t.status === "registration", rounds: t.cfg.rounds });
      return done();
    }
    if (a === "start") {
      const probs = publishProblems(t.cfg); if (probs.length) return J({ ok: false, error: "incomplete", problems: probs }, 400);
      const active = Object.values(t.entries).filter((e) => !e.wait && e.status === "active");
      if (!active.length) return J({ ok: false, error: "empty-field" }, 409);
      { const g = await tourCourseGate(gr.env, t, t.cfg.course); if (g) return J({ ok: false, ...g }, g.status || 422); }
      eng.freeze(t, actor);
      roundsFromCfg(t);
      t.status = "in_progress"; t.startedAt = Date.now(); t.cur = 1;
      const r1 = t.rounds[0];
      r1.status = "live"; r1.startedAt = t.startedAt; r1.course = t.frozen!.course;
      await eng.placeUngrouped(t);
      eng.audit(actor, "started", { field: active.length, method: t.frozen!.method, allowance: t.frozen!.allowance, course: t.frozen!.course?.name, tee: t.frozen!.course?.teeName, rounds: t.rounds.length, cut: t.frozen!.cut || null });
      return done();
    }
    if (a === "suspend") {
      if (!reason) return needReason();
      if (r.status !== "live") return J({ ok: false, error: "round-not-live", round: r.n }, 409);
      t.status = "suspended"; t.suspended = { at: Date.now(), by: actor, reason };
      r.status = "suspended"; r.suspended = t.suspended;
      eng.audit(actor, "suspended", { reason, round: r.n });
      return done();
    }
    if (a === "resume") {
      if (r.status !== "suspended") return J({ ok: false, error: "round-not-suspended", round: r.n }, 409);
      t.status = "resumed"; r.status = "live"; r.suspended = null;
      eng.audit(actor, "resumed", { after: t.suspended, round: r.n }); t.suspended = null;
      return done();
    }
    if (a === "cancel") {
      if (!reason) return needReason();
      t.status = "cancelled"; t.cancelled = { at: Date.now(), by: actor, reason };
      for (const x of t.rounds) if (x.status === "live" || x.status === "suspended") { x.status = "cancelled"; x.cancelled = t.cancelled; if (x.n > 1) await eng.stage(t, x); }
      eng.audit(actor, "cancelled", { reason });
      return done();
    }
    if (a === "finalize") {
      // Multi-round: only from the final round, unless the committee declares a SHORTENED event (a reason, and the
      // remaining rounds are cancelled — "result over N rounds", stated on the official result).
      const last = t.rounds.length;
      const shorten = b.shorten === true;
      if (multi(t) && t.cur < last && !shorten) return J({ ok: false, error: "rounds-remaining", round: t.cur, rounds: last }, 409);
      if (shorten && !reason) return needReason();
      if (multi(t)) await eng.allScores(t); // every round readable BEFORE anything closes (strict: throws -> 503)
      const s = await eng.settleCurrent(t, actor, b.ncIncomplete === true, "complete");
      if (!s.ok) return s.res;
      if (shorten && multi(t)) {
        for (const x of t.rounds) if (x.status === "scheduled") { x.status = "cancelled"; x.cancelled = { at: Date.now(), by: actor, reason }; }
        const counted = t.rounds.filter((x) => x.status === "complete").length;
        t.shortRule.push(`Shortened: result over ${counted} round${counted === 1 ? "" : "s"} (${reason}).`);
        eng.audit(actor, "event-shortened", { rounds: counted, reason });
      }
      t.status = "finalized"; t.suspended = null;
      await eng.officialize(t, actor, "finalized", shorten ? reason : undefined);
      const nc = Object.values(t.entries).filter((e) => e.status === "nc").length;
      eng.audit(actor, "finalized", { version: t.official!.version, nc, rounds: t.rounds.filter((x) => x.status === "complete").length });
      return done({ version: t.official!.version });
    }
    t.status = TRANSITIONS[a].to!;
    eng.audit(actor, a, {});
    return done();
  }

  // ---- T2 round lifecycle ----
  if (action === "completeRound") {
    if (!multi(t) || t.cur >= t.rounds.length) return J({ ok: false, error: "use-finalize" }, 409);
    if (!(r.status === "live" || r.status === "suspended")) return J({ ok: false, error: "round-not-live", round: r.n }, 409);
    if (!(t.status === "in_progress" || t.status === "resumed" || t.status === "suspended")) return J({ ok: false, error: `tournament-${t.status}` }, 409);
    await eng.allScores(t); // strict pre-read: the cut and the positions need every round's cards
    const s = await eng.settleCurrent(t, actor, b.ncIncomplete === true, "complete");
    if (!s.ok) return s.res;
    if (t.status === "suspended") { t.status = "in_progress"; t.suspended = null; }
    const state = await eng.storage.get<any>("state");
    const scores = await eng.allScores(t, state);
    // positions at the close of this round (movement next round)
    const boards = eng.aggBoards(t, scores, {}, false, r.n);
    r.posAfter = {};
    for (const bd of boards) for (const row of bd.rows) r.posAfter[`${bd.competition}|${bd.flight ?? ""}|${row.pid}`] = row.pos;
    eng.audit(actor, "round-complete", { round: r.n });
    const cut = t.frozen?.cut;
    if (cut && cut.after === r.n) {
      const res = cutResult(eng, t, scores, r.n, cut);
      let made = 0, missed = 0;
      for (const e of Object.values(t.entries)) { if (!isEligible(e)) continue; const ok = res.made.has(e.pid); e.cut = { after: r.n, made: ok }; if (ok) made++; else missed++; }
      eng.audit(actor, "cut", { round: r.n, rule: cutText(cut), line: res.line, made, missed, ...(cut.perFlight ? { lines: res.lines } : {}) });
    }
    await teamRoundSnap(eng, t, r.n, actor); // T6 — official team result of the round; teams fixed from here
    return done({ round: r.n });
  }

  if (action === "startRound") {
    if (!multi(t) || t.cur >= t.rounds.length) return J({ ok: false, error: "no-next-round" }, 409);
    if (!(r.status === "complete" || r.status === "cancelled")) return J({ ok: false, error: "round-not-complete", round: r.n }, 409);
    if (!(t.status === "in_progress" || t.status === "resumed")) return J({ ok: false, error: `tournament-${t.status}` }, 409);
    const nx = t.rounds[t.cur];
    const course = t.frozen?.laterCourses?.[nx.n - 2] || t.frozen?.course || null;
    { const g = await tourCourseGate(gr.env, t, course); if (g) return J({ ok: false, ...g }, g.status || 422); } // P11: each round's course, at activation
    const eligible = Object.values(t.entries).filter(isEligible);
    if (!eligible.length) return J({ ok: false, error: "empty-field" }, 409);
    // Pairings for the round: by standings, leaders out LAST (the usual championship order).
    const state = await eng.storage.get<any>("state");
    const scores = await eng.allScores(t, state);
    const comp = competitionsOf((t.frozen || t.cfg).format)[0];
    const order = computeAggregateBoard({ rounds: eng.aggInput(t, scores), entries: eng.aggEntries(t, {}), competition: comp, breakTies: false }).rows.filter((x) => eligible.some((e) => e.pid === x.pid)).map((x) => x.pid).reverse();
    const groups = matchRoundGroups(t, nx.n, scores) || balancedGroups(order, t.cfg.groupSize); // WS-T5: bracket pairings for match play
    const ng = Object.values(groups).reduce((m, g) => Math.max(m, Number(g)), 0);
    const first = nx.startsAt || roundStart(t.cfg, nx.n) || Date.now();
    nx.groups = groups;
    nx.course = course ? JSON.parse(JSON.stringify(course)) : null;
    applyRoundStarts(t, nx, ng, first);
    nx.hcp = {};
    for (const e of eligible) { const idx = t.frozen?.players[e.pid]?.hcpIndex ?? e.hcpIndex; nx.hcp[e.pid] = playingHandicap(idx, nx.course, t.frozen!.allowance, t.frozen!.maxHcp, calcOf(t.frozen!.calc)); } // TOUR7: the event's locked calculation version
    // Create (idempotently) the child round object; refuse a code already used by something else.
    const stub = eng.childStub(nx);
    const existing: any = await stub.fetch("https://do/").then((x: Response) => (x.ok ? x.json() : null)).catch(() => null);
    if (existing && existing.tourParent !== t.code) return J({ ok: false, error: "code-collision" }, 409);
    if (!existing) {
      const ini = await stub.fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
        code: nx.code, name: `${t.cfg.name} · Round ${nx.n}`, outing: true, tournament: true, regManaged: true, teamMode: null, orgId: t.orgId, env: t.env,
        tourParent: t.code, tourRound: nx.n, courseName: nx.course?.name, teeName: nx.course?.teeName, course: toStateCourse(nx.course) || undefined,
        formats: { net: true, gross: true }, players: [] }) }).catch(() => null);
      if (!ini || !ini.ok) return J({ ok: false, error: "round-unreachable", round: nx.n }, 503);
    }
    for (const e of Object.values(t.entries)) e.checkedIn = false; // check-in is per round
    nx.status = "live"; nx.startedAt = Date.now(); t.cur = nx.n;
    const pr = await eng.stage(t, nx);
    eng.audit(actor, "round-started", { round: nx.n, field: eligible.length, groups: ng, course: nx.course?.name, tee: nx.course?.teeName, version: pr.seq });
    return finish(t, { round: nx.n, code: nx.code }).then(async (res) => {
      const d: any = await res.clone().json().catch(() => ({}));
      return d.ok ? J({ ...d, projection: (d.gate?.pending || []).includes(nx.n) ? "pending" : "delivered" }) : res;
    });
  }

  if (action === "cancelRound") {
    if (!multi(t)) return J({ ok: false, error: "use-cancel" }, 409);
    if (!reason) return needReason();
    if (!(r.status === "live" || r.status === "suspended")) return J({ ok: false, error: "round-not-live", round: r.n }, 409);
    r.status = "cancelled"; r.cancelled = { at: Date.now(), by: actor, reason }; r.completedAt = Date.now(); r.suspended = null;
    if (r.n > 1) await eng.stage(t, r);
    if (t.status === "suspended") { t.status = "in_progress"; t.suspended = null; }
    t.shortRule.push(`Round ${r.n} cancelled (${reason}); its scores do not count.`);
    const cut = t.frozen?.cut;
    if (cut && cut.after === r.n) { t.frozen!.cut = null; t.shortRule.push("No cut was made."); }
    eng.audit(actor, "round-cancelled", { round: r.n, reason, cutDropped: !!(cut && cut.after === r.n) });
    return done({ round: r.n });
  }

  if (action === "shortenRound") {
    if (official || t.status === "cancelled" || isPreStart(t.status)) return J({ ok: false, error: `tournament-${t.status}` }, 409);
    if (!reason) return needReason();
    const x = t.rounds[(Number(b.round) || t.cur) - 1]; if (!x || x.status === "scheduled" || x.status === "cancelled") return J({ ok: false, error: "bad-round" }, 400);
    const total = (x.course || t.frozen?.course)?.holeNums.length || 18;
    const holes = Number(b.holes); if (!Number.isInteger(holes) || holes < 1 || holes >= total) return J({ ok: false, error: "bad-holes" }, 400);
    x.count = holes; x.shortReason = reason;
    t.shortRule.push(`Round ${x.n} counted over holes 1-${holes} of play (${reason}).`);
    eng.audit(actor, "round-shortened", { round: x.n, holes, reason });
    return done();
  }

  if (action === "playoff") {
    // Recorded committee result of a playoff for first place (sudden death, aggregate holes, card-off decided by
    // the committee). After results are official it is a CORRECTION (new official version).
    if (!(official || r.status === "complete" || (t.cur === t.rounds.length && (r.status === "live" || r.status === "suspended")))) return J({ ok: false, error: "not-ready" }, 409);
    if (!reason && official) return needReason();
    const comp = b.competition === "gross" ? "gross" : "net";
    const flight = b.flight == null || b.flight === "" ? null : String(b.flight);
    const pos = Math.max(1, Math.min(t.cfg.prizePlaces || 1, Number(b.pos) || 1));
    const order: string[] = Array.isArray(b.order) ? b.order.map(String).slice(0, 10) : [];
    const method = ["sudden-death", "aggregate", "card-off", "committee"].includes(b.method) ? b.method : "sudden-death";
    if (order.length < 2 || new Set(order).size !== order.length) return J({ ok: false, error: "bad-playoff" }, 400);
    // Validate against the ranking BEFORE any playoff (score only): the golfers must be exactly those tied for first.
    const state = await eng.storage.get<any>("state");
    const prev = t.playoffs; t.playoffs = t.playoffs.filter((p) => !(p.competition === comp && (p.flight ?? null) === flight && (p.pos || 1) === pos));
    const rows: any[] = multi(t)
      ? (eng.aggBoards(t, await eng.allScores(t, state), {}, false).find((x) => x.competition === comp && x.flight === flight)?.rows || [])
      : (boardsOf(t, state, false).find((x) => x.competition === comp && x.flight === flight)?.rows || []);
    const cands = playoffCandidates(rows, pos);
    if (!(cands.length === order.length && order.every((p) => cands.includes(p)))) { t.playoffs = prev; return J({ ok: false, error: "not-tied", candidates: cands }, 409); }
    const po: Playoff = { id: rid("po_"), competition: comp, flight, ...(pos > 1 ? { pos } : {}), order, method, detail: String(b.detail || "").slice(0, 200), at: Date.now(), by: actor };
    t.playoffs.push(po);
    const names = order.map((p) => t.entries[p]?.name || p);
    if (official) await correction("playoff", { competition: comp, flight, pos, winner: names[0], order: names, method });
    else eng.audit(actor, "playoff", { competition: comp, flight, pos, winner: names[0], order: names, method, detail: po.detail });
    return done(official ? { version: t.official!.version } : {});
  }

  if (action === "correct") {
    // P0-TOUR — idempotent: the organizer's device sends the same correctionId on every retry of one correction.
    const cid = cleanCid(b.correctionId) || rid("cor_");
    const prior = (t as any).corrIds?.[cid];
    if (prior?.discarded) return J({ ok: false, error: "correction-discarded", correctionId: cid }, 409);   // TOUR4
    if (prior) return J({ ok: true, replay: true, status: t.status, rev: t.rev, version: prior.version, correctionId: cid });
    if (!official) return J({ ok: false, error: "not-final" }, 409);
    if (!reason) return needReason();
    const e = entry(); if (!e || e.wait) return J({ ok: false, error: "no-entry" }, 404);
    const x = t.rounds[(Number(b.round) || 1) - 1]; if (!x || x.status === "scheduled") return J({ ok: false, error: "bad-round" }, 400);
    const hole = Number(b.hole); const nums = (x.course || t.frozen?.course || t.cfg.course)?.holeNums || [];
    if (!nums.includes(hole)) return J({ ok: false, error: "bad-hole" }, 400);
    const strokes = b.strokes == null ? null : Number(b.strokes);
    if (strokes != null && !(Number.isInteger(strokes) && strokes >= 1 && strokes <= 30)) return J({ ok: false, error: "bad-strokes" }, 400);
    // WS-SV — the committee may correct putts in the same audited correction (undefined = keep, null = clear).
    const putts = b.putts === undefined ? undefined : b.putts === null ? null : Number(b.putts);
    if (putts != null && !(Number.isInteger(putts) && putts >= 0 && putts <= 10)) return J({ ok: false, error: "bad-putts" }, 400);
    // TOUR4 — one unfinished correction at a time: finish or discard it first (see CorrectionPending).
    { const other = (await pendingCorrections(gr, t)).find((x) => x.cid !== cid); if (other) return J({ ok: false, error: "correction-pending", correctionId: other.cid }, 409); }
    let it = await gr.ctx.storage.get<CorrIntent>(corrKey(cid));
    if (it && (it.pid !== e.pid || it.round !== x.n || it.hole !== hole || (it.to ?? null) !== strokes || it.putts !== putts)) return J({ ok: false, error: "correction-id-reused" }, 409);
    if (!it) {
      if (x.n === 1) {   // WS-SV — round 1 is hosted here: refuse strokes below putts BEFORE recording any intent
        const bad = svCorrection(await gr.ctx.storage.get<any>("state"), e.pid, hole, strokes, putts);
        if (bad) return J({ ok: false, ...bad }, 409);
      }
      if (multi(t)) await eng.allScores(t); // refuse up front (nothing recorded) when a round can't be read
      it = { cid, pid: e.pid, round: x.n, hole, to: strokes, ...(putts !== undefined ? { putts } : {}), reason, actor, at: Date.now() };
      await gr.ctx.storage.put(corrKey(cid), it);
      await scheduleTourRetry(gr, retryBase(gr.env));   // TOUR4 — the alarm finishes it if the card gets written and we stop
      await crashPoint(gr, "corr-afterIntent");
    }
    eng.finishing.add(cid);   // TOUR4
    const refused = await rollForwardCorrection(gr, eng, t, it, actor);
    if (refused) return refused;
    const res = await done({ version: t.official!.version, correctionId: cid });
    if (res.ok) await gr.ctx.storage.delete(corrKey(cid));
    return res;
  }

  if (action === "discardCorrection") {
    // TOUR4 — an unfinished correction whose card was never written is dropped (audited). Once the card holds the
    // corrected value it can only be finished (or undone by a further correction).
    const cid = cleanCid(b.correctionId); if (!cid) return J({ ok: false, error: "bad-request" }, 400);
    const ids: Record<string, any> = (t as any).corrIds || ((t as any).corrIds = {});
    if (ids[cid]?.discarded) return J({ ok: true, replay: true, discarded: true, correctionId: cid });
    if (ids[cid]) return J({ ok: false, error: "correction-committed", version: ids[cid].version }, 409);
    const it = await gr.ctx.storage.get<CorrIntent>(corrKey(cid)); if (!it) return J({ ok: false, error: "no-correction" }, 404);
    const x = t.rounds[it.round - 1]; if (!x) return J({ ok: false, error: "bad-round" }, 400);
    const d = x.n === 1 ? await discardCardLocked(gr, cid) : await eng.childCall(x, "corrdiscard", { cid });
    if (!d.ok) return d.error === "correction-written" ? J({ ok: false, error: "correction-written", correctionId: cid }, 409) : J({ ok: false, error: "round-unreachable", round: x.n }, 503);
    ids[cid] = { version: 0, at: Date.now(), discarded: true };
    eng.audit(actor, "correction-discarded", { correctionId: cid, pid: it.pid, name: t.entries[it.pid]?.name || "", round: it.round, hole: it.hole, to: it.to, requestedBy: it.actor, reason: it.reason, ...(reason ? { why: reason } : {}) });
    const res = await done({ discarded: true, correctionId: cid });
    if (res.ok) await gr.ctx.storage.delete(corrKey(cid));
    return res;
  }

  if (action === "status") {
    const e = entry(); if (!e) return J({ ok: false, error: "no-entry" }, 404);
    const st = String(b.status || "") as EntryStatus;
    if (!["active", "wd", "dq", "nc"].includes(st)) return J({ ok: false, error: "bad-status" }, 400);
    if (t.status === "cancelled") return J({ ok: false, error: "tournament-cancelled" }, 409);
    if ((st === "dq" || official) && !reason) return needReason();
    const from = e.status; e.status = st; e.reason = st === "active" ? undefined : (reason || (st === "wd" ? "Withdrew" : st === "nc" ? "No card" : "Disqualified"));
    if (official) await correction("status", { pid: e.pid, name: e.name, from, to: st });
    else eng.audit(actor, "entry-status", { pid: e.pid, name: e.name, from, to: st, reason, round: r.n });
    return done();
  }

  if (action === "penalty" || action === "removePenalty") {
    const e = entry(); if (!e) return J({ ok: false, error: "no-entry" }, 404);
    if (isPreStart(t.status) || t.status === "cancelled") return J({ ok: false, error: "not-started" }, 409);
    if (!reason) return needReason();
    if (action === "penalty") {
      const strokes = Number(b.strokes); if (!Number.isInteger(strokes) || strokes < 1 || strokes > 10) return J({ ok: false, error: "bad-strokes" }, 400);
      const rn = b.round == null ? t.cur : Number(b.round);
      if (!t.rounds[rn - 1] || t.rounds[rn - 1].status === "scheduled") return J({ ok: false, error: "bad-round" }, 400);
      const hole = b.hole == null || b.hole === "" ? null : Number(b.hole);
      const p: Penalty = { id: rid("pen_"), strokes, hole: hole != null && Number.isInteger(hole) ? hole : null, reason, at: Date.now(), by: actor, round: rn };
      e.penalties.push(p);
      if (official) await correction("penalty", { pid: e.pid, name: e.name, strokes, hole: p.hole, round: rn });
      else eng.audit(actor, "penalty", { pid: e.pid, name: e.name, strokes, hole: p.hole, reason, round: rn });
    } else {
      const i = e.penalties.findIndex((p) => p.id === String(b.penaltyId || "")); if (i < 0) return J({ ok: false, error: "no-penalty" }, 404);
      const [p] = e.penalties.splice(i, 1);
      if (official) await correction("penalty-removed", { pid: e.pid, name: e.name, strokes: p.strokes });
      else eng.audit(actor, "penalty-removed", { pid: e.pid, name: e.name, strokes: p.strokes, reason });
    }
    return done();
  }

  if (action === "addPlayer") {
    if (official || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
    if (r.n > 1 || (t.rounds.length > 1 && (r.status === "complete" || r.status === "cancelled"))) return J({ ok: false, error: "late-entry-closed" }, 409);
    const rr = await eng.register(t, { name: b.name, hcpIndex: cleanIndex(b.hcpIndex), hcpSource: "committee", accountId: null, kind: "staff", opKey: "staff:" + String(b.opId || crypto.randomUUID()).slice(0, 80), actor });
    if (!rr.ok) return J({ ok: false, error: rr.error }, 400);
    if (!isPreStart(t.status)) await eng.placeUngrouped(t);
    return done({ pid: rr.entry.pid, wait: rr.entry.wait });
  }

  if (action === "remove") {
    const e = entry(); if (!e) return J({ ok: false, error: "no-entry" }, 404);
    if (!isPreStart(t.status)) return J({ ok: false, error: "use-wd-dq" }, 409);
    const g = eng.store.getGolfer(e.gid); if (g) eng.store.cancelRegistration(g.regId);
    delete t.entries[e.pid]; await eng.removePlayer(e.pid);
    eng.audit(actor, "removed", { pid: e.pid, name: e.name });
    await eng.promoteWaitlist(t, actor);
    return done();
  }

  if (action === "setHcp") {
    const e = entry(); if (!e) return J({ ok: false, error: "no-entry" }, 404);
    if (official || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
    const idx = cleanIndex(b.hcpIndex);
    if (!isPreStart(t.status)) {
      if (!reason) return needReason();
      const from = t.frozen!.players[e.pid];
      if (r.n === 1) {
        const h = playingHandicap(idx, t.frozen!.course, t.frozen!.allowance, t.frozen!.maxHcp, calcOf(t.frozen!.calc));
        t.frozen!.players[e.pid] = { hcpIndex: idx, ...h, flight: from?.flight ?? flightFor(t.frozen!.flights, h.playingHcp) };
      } else {
        // later round: the round's own playing handicap changes; the flight (set at the start) does not.
        if (t.frozen!.players[e.pid]) t.frozen!.players[e.pid].hcpIndex = idx;
        if (r.hcp) r.hcp[e.pid] = playingHandicap(idx, r.course, t.frozen!.allowance, t.frozen!.maxHcp, calcOf(t.frozen!.calc));
      }
      eng.audit(actor, "handicap-adjusted", { pid: e.pid, name: e.name, from, to: idx, round: r.n, reason });
    } else eng.audit(actor, "handicap", { pid: e.pid, name: e.name, from: e.hcpIndex, to: idx });
    e.hcpIndex = idx; e.hcpSource = idx == null ? "none" : "committee";
    return done();
  }

  if (action === "checkin") {
    const e = entry(); if (!e || e.wait) return J({ ok: false, error: "no-entry" }, 404);
    const on = b.on !== false;
    eng.store.setCheckin(e.gid, on); e.checkedIn = on;
    eng.audit(actor, on ? "checked-in" : "check-in-cleared", { pid: e.pid, name: e.name, round: r.n });
    return done();
  }

  if (action === "drawGroups") {
    if (!isPreStart(t.status)) return J({ ok: false, error: "already-started" }, 409);
    const n = await eng.drawGroups(t, b.order === "handicap" ? "handicap" : "registration");
    eng.audit(actor, "groups-drawn", { groups: n, order: b.order === "handicap" ? "handicap" : "registration" });
    return done({ groups: n });
  }

  if (action === "move") {
    const e = entry(); if (!e || e.wait) return J({ ok: false, error: "no-entry" }, 404);
    if (official || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
    const g = String(b.group || ""); if (!/^\d{1,3}$/.test(g) || Number(g) < 1) return J({ ok: false, error: "bad-group" }, 400);
    if (r.n > 1) {
      if (!r.groups || !(e.pid in r.groups)) return J({ ok: false, error: "no-entry" }, 404);
      const sc = await eng.roundScores(t, r);
      if (Object.keys(sc?.[e.pid] || {}).length) return J({ ok: false, error: "has-scores" }, 409);
      r.groups[e.pid] = g; r.teeTimes = r.teeTimes || {};
      if (!(g in r.teeTimes)) r.teeTimes[g] = teeTimeFor(r.startsAt, t.cfg.teeInterval, Number(g));
      eng.audit(actor, "moved", { pid: e.pid, name: e.name, group: g, round: r.n });
      return done();
    }
    const st: any = await gr.ctx.storage.get("state");
    if (!isPreStart(t.status) && Object.keys(st?.scores?.[e.pid] || {}).length) return J({ ok: false, error: "has-scores" }, 409);
    await gr.mutateState((s: any) => { const p = (s.players || []).find((x: any) => x.id === e.pid); if (p) p.group = g; });
    if (!(g in t.teeTimes)) { const gs = groupStart(t, Number(g), Number(g), t.frozen?.course || t.cfg.course); t.teeTimes[g] = gs?.teeTime ?? teeTimeFor(t.cfg.startsAt, t.cfg.teeInterval, Number(g)); if (gs) await gr.mutateState((s: any) => { s.groupStarts = s.groupStarts || {}; if (!s.groupStarts[g]) s.groupStarts[g] = gs.label; }); }
    eng.audit(actor, "moved", { pid: e.pid, name: e.name, group: g });
    return done();
  }

  if (action === "teeTime") {
    if (official || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
    const g = String(b.group || "");
    const tt = r.n > 1 ? (r.teeTimes || {}) : t.teeTimes;
    if (!(g in tt)) return J({ ok: false, error: "bad-group" }, 400);
    const at = b.at == null ? null : Number(b.at); if (at != null && !(Number.isFinite(at) && at > 0)) return J({ ok: false, error: "bad-time" }, 400);
    tt[g] = at; eng.audit(actor, "tee-time", { group: g, at, round: r.n });
    return done();
  }

  return J({ ok: false, error: "bad-action" }, 400);
}
