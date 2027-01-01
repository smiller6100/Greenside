import { validDate } from "../src/lib/playPlan";
import { courseGate } from "./compGate.ts"; // P11 (review 3)
import { SANDBOX_ORG_ID } from "./sandboxCourse.ts"; // P13
import { sandboxEligibleId } from "./sandboxAccess.ts"; // GAP-4a
// A Ryder Cup event: two teams, a roster, sessions, and matches with live hole-by-hole scores.
// Live-synced to every phone over a hibernatable WebSocket, mirroring GolfRound. The match-play
// math lives client-side in src/lib/cup.ts; this object just holds and broadcasts the shared state.
//
// Three permission tiers, all enforced here (the client only hides controls — the DO is the gate):
//   • Commissioner — holds the admin token (the creator's device/account). Can change every setting:
//     course, teams, handicap method, sessions, pairings, and who the captains are. Also decides how
//     teams are chosen (assign-himself vs captain draft).
//   • Captain — a roster member the commissioner promotes (one per team). Can only draft players onto
//     their OWN team, and only when it's their turn. Cannot touch settings or the other team.
//   • Player — a golfer the commissioner put on the roster: added directly from the Add Golfers picker,
//     or self-joined with the commissioner's invite link (text / email / QR). Enters their own
//     name/handicap, scores their own matches, and chats. Can never assign teams or change settings.
//
// Roster entry is commissioner-only (owner decision, R-SHARED-2): the Cup code alone lets anyone WATCH
// the board, never join it. A brand-new roster seat needs either the commissioner's admin token or the
// Cup's current invite token. The invite is ONE reusable secret per Cup, kept in its own storage key
// ("invite", never in the broadcast state) and only handed to the commissioner's socket. Resetting it
// revokes every link/QR already sent. Existing roster members are unaffected (they reclaim via "claim").
import { applyFirWire, validFirWire } from "../src/lib/fairway.ts";
import {
  isCommissioner, resolveActor, canScoreMatch, shouldIssueToken, mintToken,
  holesSig, snapshotToLegacy, newCourseId, makeSnapshot, snapshotInputProblems,
  type CourseSnapshot,
} from "./competition";
import { cupHistoryExport } from "./cupExport"; // [WS-CUPSTATS]
import { accountsGovern, tokenOwner, seedLead, entryOf, listOf as commishOf } from "./commissioners"; // [COMMISH]
import { TOMB, alarmIn, bury, clubOnly, crashAt, deletionAlarm, finalRes, finishComp, goneRes, keepResult, mayAgain, notFinalRes, notYours, organizerBy, reasonOf, repeatDelete, staffMayDelete, type Tomb } from "./compDelete"; // P15-E
import { cupCommishAction, cupCommishRecover } from "./cupCommish"; // [COMMISH]
import { normOwner, ownerOf, organizerAuthorized } from "./facilityAuth.ts"; // COURSE-COMP ([COMMISH] organizerAuthorized)
import { useGrant, issueGrant, dropGrants, staffAudit, verifyStaff, staffMsg, isGrantToken, type StaffActor, type StaffCheck, type GrantPresenter } from "./facsec8"; // FACSEC8 (+ CTX9 presenter)
import { cupBoardSummary } from "./facilitySummary.ts"; // COURSE-COMP
import { lockMatchHcps, lockDecided, hcpWaiting } from "../src/lib/cupWhs.ts";
import { hcpUnset } from "../src/lib/hcp.ts";
import { matchResultFor } from "../src/lib/cupState.ts"; // CUP9 — versioned WHS handicaps, locked per match
import { cupConcede, cupStopPolicy, noHcp, setIndex } from "./cup9.ts"; // CUP9 — concessions, stopped-match policy, exact index
import { publicCup } from "./publicSchemas.ts"; // CUP9 — PRIV8-style allowlist for every non-staff Cup payload
import { cupCourseCorrect } from "./courseCorrect"; // PAR9

interface Env { CUP_EVENT: DurableObjectNamespace; USER_PROFILE?: DurableObjectNamespace; CUP_SEAT_TTL_MS?: string; }

type Side = "A" | "B";
// An immutable scorecard snapshot. A Cup keeps a small registry of these so different sessions can
// be played on different courses (a resort weekend), and so a later catalog edit can never change
// the pars / stroke index / hole count a finished match was scored against. (Type + snapshot helpers
// now live in competition.ts, shared with other competition types; aliased here for readability.)
type CupCourseSnapshot = CourseSnapshot;
type CupState = {
  code: string;
  name: string;
  method: "low" | "full" | "gross";
  scoring: "match" | "nassau"; // 1 point per match, or 3 (front 9 / back 9 / total 18)
  createdAt: number;
  date?: string | null;                        // P14-C: the day it is played, when the organizer sets one
  schemaVersion?: number;
  course: any | null;                          // legacy mirror of the default course (old clients read this)
  courses?: Record<string, CupCourseSnapshot>; // per-Cup course registry (immutable snapshots)
  defaultCourseId?: string | null;             // the course a session uses unless it sets its own
  statsOn?: boolean;                           // commissioner opt-in: track putts & fairways
  statEntryMode?: "personal" | "group";        // who may record a player's stats (default personal)
  teams: { A: { name: string; color: string }; B: { name: string; color: string } };
  roster: { id: string; name: string; hcp: number; hcpSet?: false; hcp0?: true; hx?: number; team: Side | null }[]; // hcp0: not set, and the commissioner decided they play at 0. hcpSet false: nobody has given one (hcp is then 0)
  captains: { A: string | null; B: string | null }; // roster ids
  teamMode: "assign" | "draft"; // how players reach a team
  draft: { first: Side; turn: Side | null; started: boolean };
  sessions: { id: string; name: string; format: string; order: number; startedAt?: number; courseId?: string | null; courseLockedAt?: number; lockedMethod?: "low" | "full" | "gross"; lockedScoring?: "match" | "nassau"; frozenLegacy?: boolean }[];
  // P0-CUP — `rev`: the match's score/stat revision counter (bumped on every accepted write; clients send the one
  // they saw as `basis`). The authoritative per-cell {r, a, q} lives in the never-evicted key "crev:<matchId>".
  matches: { id: string; sessionId: string; format: string; sideA: string[]; sideB: string[]; rev?: number; scores: Record<string, (number | null)[]>; stats?: Record<string, Record<number, { fir?: boolean | null; fwMiss?: "L" | "R"; putts?: number | null }>>; statBy?: Record<string, Record<number, { putts?: string; fir?: string }>>; lockedHcps?: Record<string, number>; frozenLegacy?: boolean }[];
  chat?: { id: string; name: string; by?: string; text: string; ts: number }[];
  // ---- Additive (no migration): Cup lifecycle + transparency ----
  holder?: "A" | "B" | null;      // defending team — retains the Cup on a tie (optional)
  officialAt?: number;             // first finalized: stays when the Cup is reopened, so it is never deleted
  finalizedAt?: number | null;    // commissioner finalized the Cup: results locked (corrections audited)
  // A1 — `key` is present for a STATISTIC correction ("putts" | "fir"); absent for a score.
  audit?: { ts: number; matchId: string; slot: string; hole: number; from: any; to: any; reason: string; key?: "putts" | "fir" }[];
  courseCorrections?: any[];      // PAR9 — append-only audited corrections overlaid on immutable snapshots (src/lib/courseRecon.ts)
  // [COMMISH] account commissioners (public: cid/acct/name/role) + the permission-change audit. Credentials never here.
  commissioners?: import("./commissioners").Commissioner[];
  roleAudit?: import("./commissioners").RoleAuditEntry[];
};

// WS-B: every server-minted id comes from the CSPRNG (ids are public and prove nothing, but they must not be
// guessable either). Guest seat ids are 14 base-36 chars; session/match/chat ids 7.
const rid = (n = 7) => { const b = crypto.getRandomValues(new Uint8Array(n)); let o = ""; for (const x of b) o += (x % 36).toString(36); return o; };
// A1 — score-operation integrity. Clients send each score/stat change from the SHARED durable outbox with a
// globally-unique `opId`, the device `scorer` tag and a per-cell monotonic `seq`. The DO records every APPLIED
// op (bounded ledger) so a replay after a lost ack / reconnect / reload is acknowledged again WITHOUT applying
// twice. Ordering is the client's: the outbox replays a device's ops strictly in the order they were made, and
// the DO handles one socket message at a time, so the last write per field wins with no reordering. Rejections are not recorded: a replayed rejected op is simply
// re-evaluated (and still rejected), never silently accepted.
type OpLedger = Record<string, { ck: string; a: string; ts: number }>;
// P0-CUP — DURABLE per-cell revision (the ledger above is bounded, so it is not permanent idempotence). Key
// "crev:<matchId>" -> { <cellKey>: { r: match revision of the last accepted write, a: its author (verified
// actor + device tag), q: that author's per-cell seq } } — never pruned (bounded by the match's cells). An op that
// carries `basis` (the match revision its client saw) is accepted when it saw the cell's last write
// (basis >= r) or is the SAME author's strictly newer edit (seq > q); otherwise it is STALE: a stale op whose value
// equals the stored one is acknowledged (`same`), any other is refused "superseded" with the stored value, so a
// late/out-of-order/replayed-after-eviction op can never overwrite a newer accepted write. Ops without `basis`
// (older clients) are accepted only as the FIRST write to a cell (CUP3: any later one is refused "upgrade-required").
type CellRev = Record<string, { r: number; a: string; q: number }>;
const OPS_MAX = 2500;
function pruneOps(l: OpLedger) {
  const ks = Object.keys(l); if (ks.length <= OPS_MAX) return;
  ks.sort((x, y) => l[x].ts - l[y].ts); for (const k of ks.slice(0, ks.length - OPS_MAX)) delete l[k];
}

// R-SHARED-2 invites — clear, user-facing refusals (the client shows these verbatim).
const INVITE_ONLY_MSG = "Joining this Cup is by invitation only. Ask the commissioner for an invite link.";
const STAFF_NO_SEAT = "Course Management runs this Cup. To play in it, join with an invite from your own golfer account."; // P15-E
const INVITE_BAD_MSG = "This invite link is no longer valid. Ask the commissioner for a new one.";
const COMMISH_ONLY_MSG = "Only the commissioner can add or invite golfers.";
type CupInvite = { token: string; createdAt: number };
// Length-independent compare so the invite check doesn't leak how many leading characters matched.
function sameSecret(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string" || !a || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const newInvite = (): CupInvite => ({ token: mintToken().replace(/-/g, ""), createdAt: Date.now() });

// ---- Roster security (workstream B) ------------------------------------------------------------
// Roster ids come in two kinds and they prove nothing by themselves (both are public in the broadcast):
//   • "acct_<accountId>" — an account golfer. The seat can be bound ONLY through the authenticated
//     HTTP route (POST /api/cup/<code>/account — the Worker verifies x-account-id + x-account-secret and
//     forwards the verified id to /acct here). The same verified account may re-bind on a new device
//     (it receives the seat's existing credential); nobody else can, whatever id they send.
//   • guest ids — random, client-chosen at join. Bound at join (invite-gated) with a private retry
//     nonce so a dropped "youare" can be safely retried; recovered ONLY with a one-time seat code the
//     commissioner issues (which rotates the credential, cutting off the lost device). A bare id claim
//     is never enough.
const ACCT_RE = /^[A-Za-z0-9_]{1,19}$/;
const GUEST_ID_RE = /^[A-Za-z0-9_-]{1,24}$/;
const isAcctId = (id: string) => id.startsWith("acct_");
const ACCOUNT_SEAT_MSG = "This seat belongs to a GS2 account. Sign in to that account to play from this device.";
const SEAT_TAKEN_MSG = "This seat is already in use on another device. Ask the commissioner for a recovery link.";
// Integrity 2: a guest recovery code is single-use AND short-lived (a forwarded link can't be redeemed weeks later).
const SEAT_CODE_TTL = 72 * 3600000;
const FINAL_MSG = "The Cup is final — results are locked. The commissioner can still make audited corrections.";
// WS-B: once a Cup is finalized NOTHING changes except (a) the commissioner's audited score corrections (the
// "score" path, reason required) and (b) reopening it (itself audited). Every other mutation, every seat claim
// and every recovery-code / rotation request is refused. Chat (social, not event data) stays open.
const FINAL_LOCKED = new Set(["meta", "course", "addCourse", "setDefaultCourse", "setSessionCourse", "rosterUpdate", "rosterRemove", "rosterAdd",
  "setCaptain", "teamMode", "draftFirst", "draftStart", "draftReset", "draftPick", "sessionAdd", "sessionStart", "sessionRemove", "matchAdd",
  "matchRemove", "inviteReset", "seatCode", "seatRotate", "join", "claim"]);
function playerInScoredMatch(state: CupState, id: string): boolean {
  return (state.matches || []).some((mt) => (mt.sideA.includes(id) || mt.sideB.includes(id)) && matchHasScore(mt));
}

// ---- Course-registry helpers (multi-course support) --------------------------------------------
// holesSig / snapshotToLegacy / newCourseId / makeSnapshot now live in competition.ts (shared,
// unit-tested). makeSnapshot/newCourseId take the courses map rather than full state; call sites
// pass state.courses. The remaining helpers below read CupState directly and stay here.
function matchHasScore(mt: any): boolean { return Object.values(mt.scores || {}).some((arr: any) => Array.isArray(arr) && arr.some((v) => v != null)); }
function sessionHasScore(state: CupState, sessionId: string): boolean { return (state.matches || []).some((mt) => mt.sessionId === sessionId && matchHasScore(mt)); }
function sessionCourse(state: CupState, sessionId: string): CupCourseSnapshot | null {
  const sess = (state.sessions || []).find((s) => s.id === sessionId);
  const id = sess && sess.courseId ? sess.courseId : state.defaultCourseId;
  if (id && state.courses && state.courses[id]) return state.courses[id];
  return null;
}
function holeCountForSession(state: CupState, sessionId: string): number {
  const snap = sessionCourse(state, sessionId);
  return snap?.holes?.length || state.course?.holes?.length || 18;
}

// Fill in fields that predate a given version so older saved Cups keep working.
/** Final now, or final once and reopened (a Cup reopened before `officialAt` existed is known by its own record). */
const everFinalCup = (s: any): boolean => !!s?.finalizedAt || !!s?.officialAt || (s?.audit || []).some((a: any) => a?.slot === "finalize");
function normalize(s: any): CupState {
  if (!s.captains) s.captains = { A: null, B: null };
  if (s.scoring !== "match" && s.scoring !== "nassau") s.scoring = "match";
  if (s.teamMode !== "assign" && s.teamMode !== "draft") s.teamMode = "assign";
  if (!s.draft) s.draft = { first: "A", turn: null, started: false };
  if (s.draft.first !== "A" && s.draft.first !== "B") s.draft.first = "A";
  if (typeof s.draft.started !== "boolean") s.draft.started = false;

  // ---- Multi-course migration (schemaVersion 2) ----
  if (!s.courses || typeof s.courses !== "object") s.courses = {};
  if ((s.schemaVersion || 0) < 2) {
    // Mint a deterministic snapshot of the single course every existing session was played on.
    if (s.course && !s.courses["legacy"]) {
      s.courses["legacy"] = {
        id: "legacy",
        catalogCourseId: s.course.catalogCourseId ?? null,
        name: String(s.course.name || "Course").slice(0, 80),
        where: s.course.where ? String(s.course.where).slice(0, 80) : "",
        lat: s.course.lat ?? null, lng: s.course.lng ?? null,
        holes: (s.course.holes || []).map((h: any) => ({ num: h.num, par: h.par, si: h.si, yards: h.yards })),
        addedAt: s.createdAt || Date.now(),
      };
    }
    if (!s.defaultCourseId) s.defaultCourseId = s.course ? "legacy" : null;
    for (const sess of s.sessions || []) {
      if (sess.courseId === undefined) sess.courseId = null;
      // A session that already has scores is pinned + locked to the course it was played on, so a
      // later default change can never move its scoring inputs.
      if (!sess.courseLockedAt && s.defaultCourseId && sessionHasScore(s as CupState, sess.id)) {
        if (!sess.courseId) sess.courseId = s.defaultCourseId;
        sess.courseLockedAt = s.createdAt || Date.now();
      }
    }
    s.schemaVersion = 2;
  }
  // ---- Historical-input freeze migration (schemaVersion 3) ----
  // Reconstruct frozen scoring inputs for sessions/matches that were played before freezing existed.
  // The original handicaps were never stored, so this is the best-available snapshot — marked legacy.
  if ((s.schemaVersion || 0) < 3) {
    for (const sess of s.sessions || []) {
      if (!sess.lockedMethod && sessionHasScore(s as CupState, sess.id)) {
        sess.lockedMethod = s.method; sess.lockedScoring = s.scoring; sess.frozenLegacy = true;
      }
    }
    for (const mt of s.matches || []) {
      if (!mt.lockedHcps && matchHasScore(mt)) {
        mt.lockedHcps = {};
        for (const pid of [...mt.sideA, ...mt.sideB]) { const p = (s.roster || []).find((r: any) => r.id === pid); mt.lockedHcps[pid] = p ? p.hcp : 0; }
        mt.frozenLegacy = true;
      }
    }
    s.schemaVersion = 3;
  }
  // Keep the legacy mirror pointed at the current default so old clients still read a course.
  if (s.defaultCourseId && s.courses[s.defaultCourseId]) s.course = snapshotToLegacy(s.courses[s.defaultCourseId]);
  return s as CupState;
}

// FACSEC8 — the organizer message types recorded in the actor-specific staff audit (score/chat traffic is not).
const CUP_STAFF_AUDIT = new Set(["meta", "rosterAdd", "rosterRemove", "team", "captain", "session", "sessionRemove", "match", "matchRemove", "draft", "cupFinalize", "seatCode", "seatRotate", "course", "courseAdd", "score", "stat"]);
const SBX_RECHECK_MS = 60_000; // GAP-4a
export class CupEvent implements DurableObject {
  ctx: DurableObjectState;
  env: Env;
  constructor(ctx: DurableObjectState, env: Env) { this.ctx = ctx; this.env = env; void ctx.blockConcurrencyWhile(async () => { this.gone = !!(await ctx.storage.get(TOMB)); }); } // P15-E: a restart in the middle of a deletion

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // P15-E — a deleted Cup: its code answers "deleted" for good, whatever arrives late.
    const tomb = await this.ctx.storage.get<Tomb>(TOMB);
    if (tomb) {
      this.gone = true; const p = url.hostname === "do" ? url.pathname : "";
      if (p === "/__delete") return repeatDelete(this.env, tomb, await request.json<any>().catch(() => ({})), () => { this.closeAll(); return finishComp(this.ctx, this.env); });
      if (p === "/__staff-revoke" || p === "/__sbx-purge") return Response.json({ ok: true, gone: true, dropped: 0 });
      return goneRes("cup", request.method === "GET" ? 404 : 410); // 404 on a read: every app version already stops there
    }
    if (url.hostname === "do" && url.pathname === "/__delete" && request.method === "POST") { const b = await request.json<any>().catch(() => ({})), run = this.delTurn.then(() => this.deleteCup(b)); this.delTurn = run.then(() => null, () => null); return run; }
    // P14-C — Worker-internal: the day of this Cup, for an account that is on its roster or runs it.
    if (url.hostname === "do" && url.pathname === "/sched" && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({})), st = await this.ctx.storage.get<any>("state"), id = String(b.accountId || "");
      if (!st || !id) return Response.json({ ok: false }, { status: 404 });
      const on = st.roster.some((r: any) => r.id === "acct_" + id) || (!st.clubRun && (st.commissioners || []).some((c: any) => c.acct === id)); // P15-E: running a club's Cup is not taking part
      const club = !!st.clubRun;
      return Response.json(on ? { ok: true, on, club, name: st.name, date: st.finalizedAt ? null : st.date || null, course: st.course?.name || null } : { ok: true, on, club });
    }
    // Only the worker's own internal call (https://do/init from /api/cup/create) may initialise a Cup;
    // a forwarded public request (e.g. POST /api/cup/init) must not create one with a preset roster.
    if (url.pathname.endsWith("/init") && request.method === "POST" && url.hostname === "do") {
      const cfg = await request.json<any>();
      const existing = await this.ctx.storage.get("state");
      if (!existing) {
        // [COMMISH] a signed-in creator (verified by the Worker) is the Cup's lead commissioner from the start: the
        // returned credential is THEIR account's commissioner credential, never a shared admin secret.
        // A club Cup (facility owner marker, Worker-set) is never seeded with a commissioner account: its staff run it.
        const cm = cfg.commish && typeof cfg.commish.acct === "string" && normOwner(cfg.owner).kind !== "facility" ? seedLead(cfg.commish.acct, String(cfg.commish.name || ""), Date.now(), "create") : null;
        if (cm && cm.ok && cfg.adminToken) await this.ctx.storage.put("commishTok", { [cfg.commish.acct]: cfg.adminToken });
        else if (cfg.adminToken) await this.ctx.storage.put("adminToken", cfg.adminToken);
        await this.ctx.storage.put({ owner: normOwner(cfg.owner), cupEnv: cfg.env === "test" ? "test" : "prod" }); // COURSE-COMP: set by the Worker only
        const state: CupState = {
          code: cfg.code,
          name: String(cfg.name || "Ryder Cup").slice(0, 60),
          method: ["low", "full", "gross"].includes(cfg.method) ? cfg.method : "low",
          scoring: cfg.scoring === "nassau" ? "nassau" : "match",
          statsOn: cfg.statsOn === true, // commissioner's setup choice; existing Cups keep their own value
          createdAt: Date.now(),
          schemaVersion: 3,
          course: cfg.course || null,
          courses: {},
          defaultCourseId: null,
          teams: {
            A: { name: String(cfg.teams?.A?.name || "Team A").slice(0, 40), color: cfg.teams?.A?.color || "#15392a" },
            B: { name: String(cfg.teams?.B?.name || "Team B").slice(0, 40), color: cfg.teams?.B?.color || "#9a2b2b" },
          },
          roster: Array.isArray(cfg.roster) ? cfg.roster : [],
          captains: { A: null, B: null },
          teamMode: "assign",
          draft: { first: "A", turn: null, started: false },
          sessions: [],
          matches: [],
          ...(cm && cm.ok ? { commissioners: cm.list, roleAudit: [cm.audit] } : {}), // [COMMISH]
          ...(normOwner(cfg.owner).kind === "facility" ? { clubRun: true } : {}), // [COMMISH x COURSE-COMP] display only; authority reads the "owner" key
        };
        // Seed the course registry with the starting course as the Cup default.
        if (cfg.course && Array.isArray(cfg.course.holes) && cfg.course.holes.length && (snapshotInputProblems(cfg.course).length || await this.courseFlagged(cfg.course))) state.course = null; // PAR9 + P11-4: same card gate as addCourse
        else if (cfg.course && Array.isArray(cfg.course.holes) && cfg.course.holes.length) {
          const snap = makeSnapshot(state.courses,cfg.course);
          state.courses![snap.id] = snap;
          state.defaultCourseId = snap.id;
          state.course = snapshotToLegacy(snap);
        }
        await this.ctx.storage.put("state", state);
      }
      return Response.json({ ok: true, ...(existing ? { taken: true } : {}) });
    }

    // GAP-4a — a Cup of the GS2 Test Golf Club (test environment, owned by the test club) is tester-only. Golfer-facing
    // requests (anything the Worker forwards from the public route, and its /commish, /acct and /history-export hops)
    // are refused unless the Worker confirmed the caller as an eligible tester on THIS request (x-sbx-internal, which
    // the Worker strips from client requests). A socket may open, but it is told nothing until it proves an eligible
    // account (see webSocketMessage "sbxHello"). Ordinary Cups never enter here.
    if ((url.hostname !== "do" || /\/(commish|acct|history-export)$/.test(url.pathname)) && request.headers.get("Upgrade")?.toLowerCase() !== "websocket"
      && request.headers.get("x-sbx-internal") !== "1" && (await this.sbxCup()))
      return Response.json({ ok: false, error: "sandbox-auth", env: "test", sandbox: true }, { status: 403, headers: { "cache-control": "no-store" } });
    // COURSE-COMP — Worker-internal (hostname "do"; a forwarded public request never matches): owner marker + env +
    // a status summary for Course Management, the commissioner credential for AUTHORIZED facility staff, and its
    // rotation when a staff member loses access. A private Cup's credential is never returned or rotated here.
    // P13 (workstream D) — Worker-internal: the audited reset of the GS2 Test Golf Club removes its own TEST Cups. The
    // object checks for itself that it is a test-environment Cup owned by the test club; anything else is refused.
    if (url.hostname === "do" && url.pathname.endsWith("/__sbx-purge") && request.method === "POST") {
      const st: any = await this.ctx.storage.get("state");
      if (!st) return Response.json({ ok: true, gone: true });
      const owner = ownerOf("cup", { owner: await this.ctx.storage.get("owner") });
      if ((await this.ctx.storage.get("cupEnv")) !== "test" || owner.kind !== "facility" || owner.facilityId !== SANDBOX_ORG_ID) return Response.json({ ok: false, error: "not-sandbox" }, { status: 403 });
      for (const ws of this.ctx.getWebSockets()) { try { ws.close(4410, "retired"); } catch { /* */ } }
      await this.ctx.storage.deleteAll(); this._sbx = null;
      return Response.json({ ok: true, purged: true, name: String(st.name || "") });
    }
    // P16-B — Worker-internal: is this match one of this Cup's, and is the Cup a real one? (tracked shots, worker/shots.ts)
    if (url.hostname === "do" && url.pathname === "/__match-env" && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({})), st: any = await this.ctx.storage.get("state"), e = await this.ctx.storage.get("cupEnv");
      return Response.json({ ok: true, has: !!st && (st.matches || []).some((m: any) => String(m.id) === String(b.match || "")), env: e === "test" ? "test" : e === "prod" ? "prod" : null });
    }
    if (url.hostname === "do" && url.pathname.endsWith("/__owner") && request.method === "POST") {
      const st: any = await this.ctx.storage.get("state");
      if (!st) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      const owner = ownerOf("cup", { owner: await this.ctx.storage.get("owner") });
      await this.retireLegacy(); // FACSEC8: any Course Management list view retires a club Cup's P7 shared token
      const n = normalize(st); const board = cupBoardSummary(n);
      return Response.json({ ok: true, owner, env: (await this.ctx.storage.get("cupEnv")) === "test" ? "test" : "prod", name: n.name, code: n.code,
        adminToken: "", summary: board }); // FACSEC8: the shared credential never leaves
    }
    // FACSEC8 — Worker-internal: per-staff grant issue, revoked-account clean-up (drop grants + close that account's
    // open sockets; idempotent), TEST_MODE failure seams.
    if (url.hostname === "do" && url.pathname.endsWith("/__staff-grant") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const owner = ownerOf("cup", { owner: await this.ctx.storage.get("owner") });
      if (owner.kind !== "facility") return Response.json({ ok: false, error: "private-event" }, { status: 403 });
      if (!b?.acct) return Response.json({ ok: false, error: "bad" }, { status: 400 });
      await this.retireLegacy();
      const token = await issueGrant(this.ctx.storage, String(b.acct), String(b.role || ""), Number(b.gen) || 0, Date.now(), !!b.bind); // CTX9 bind
      const v = await verifyStaff(this.env, owner, (await this.ctx.storage.get("cupEnv")) === "test" ? "test" : "prod", String(b.acct), null);
      if (v.ok) await staffAudit(this.ctx.storage, { op: String(b.op || "console.open"), ref: v.actor.ref, role: v.actor.role });
      return Response.json({ ok: true, token, audit: ((await this.ctx.storage.get<any[]>("staffAudit")) || []).slice(-40) });
    }
    if (url.hostname === "do" && url.pathname.endsWith("/__staff-revoke") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const fail = (this.env as any)?.TEST_MODE === "1" ? await this.ctx.storage.get<any>("__fs8fail") : null;
      if (fail && fail.n > 0 && fail.mode === "down") { await this.ctx.storage.put("__fs8fail", { ...fail, n: fail.n - 1 }); return Response.json({ ok: false, error: "test-down" }, { status: 500 }); }
      const acct = String(b?.acct || ""), gen = Number(b?.gen) || 0;
      const n = await dropGrants(this.ctx.storage, acct, gen);
      await this.retireLegacy();
      let closed = 0;
      for (const ws of this.ctx.getWebSockets()) {
        let att: any = null; try { att = ws.deserializeAttachment(); } catch { /* */ }
        if (att && att.staff === acct && (Number(att.gen) || 0) < gen) {
          try { ws.send(JSON.stringify({ type: "denied", status: 403, action: "staff", reason: "revoked", error: staffMsg("revoked") })); ws.close(4403, "staff-revoked"); } catch { /* */ }
          closed++;
        }
      }
      if (n || closed) await staffAudit(this.ctx.storage, { op: "staff.revoked", ref: "", detail: `${n} credential(s) dropped, ${closed} socket(s) closed` });
      if (fail && fail.n > 0 && fail.mode === "ackloss") { await this.ctx.storage.put("__fs8fail", { ...fail, n: fail.n - 1 }); return Response.json({ ok: false, error: "test-ack-lost" }, { status: 500 }); }
      return Response.json({ ok: true, dropped: n, closed });
    }
    // CAPACITY bench seam (TEST_MODE only): kill THIS object mid-request (simulated individual object failure).
    if (url.hostname === "do" && url.pathname.endsWith("/__abort") && request.method === "POST" && (this.env as any)?.TEST_MODE === "1") { (this.ctx as any).abort("capacity bench: simulated object failure"); return new Response("aborted"); }
    if (url.hostname === "do" && url.pathname.endsWith("/__test_fs8") && request.method === "POST" && (this.env as any)?.TEST_MODE === "1") {
      const b = await request.json<any>().catch(() => ({}));
      if (b.peek) return Response.json({ ok: true, retired: !!(await this.ctx.storage.get("fs8Retired")), legacyIs: b.legacy ? String(b.legacy) === String((await this.ctx.storage.get("adminToken")) || "") : undefined, grants: Object.values((await this.ctx.storage.get<any>("staffGrants")) || {}), audit: (await this.ctx.storage.get<any[]>("staffAudit")) || [], sockets: this.ctx.getWebSockets().map((w) => { try { return w.deserializeAttachment(); } catch { return null; } }) });
      await this.ctx.storage.put("__fs8fail", { mode: String(b.mode || "down"), n: Number(b.n) || 0 }); return Response.json({ ok: true });
    }
    // CUP9 — TEST_MODE-only seam: plant extra (never-public) fields in the stored Cup and broadcast, so raw-wire tests can
    // prove the public allowlist (worker/publicSchemas.ts CUP_PUBLIC) drops them on every non-staff path.
    if (url.hostname === "do" && url.pathname.endsWith("/__test_cup9") && request.method === "POST" && (this.env as any)?.TEST_MODE === "1") {
      const b = await request.json<any>().catch(() => ({}));
      const st: any = await this.ctx.storage.get<any>("state"); if (!st) return Response.json({ ok: false }, { status: 404 });
      Object.assign(st, b.top || {}); if (st.roster?.[0]) Object.assign(st.roster[0], b.roster0 || {}); if (st.matches?.[0]) Object.assign(st.matches[0], b.match0 || {});
      await this.save(st); return Response.json({ ok: true });
    }
    if (url.hostname === "do" && url.pathname.endsWith("/__owner-rotate") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const t = String(b?.adminToken || ""); if (t.length < 12) return Response.json({ ok: false, error: "bad" }, { status: 400 });
      if (ownerOf("cup", { owner: await this.ctx.storage.get("owner") }).kind !== "facility") return Response.json({ ok: false, error: "private-event" }, { status: 403 });
      await this.ctx.storage.put("adminToken", t);
      return Response.json({ ok: true });
    }

    // ---- [F2 cup-pace] BEGIN — progression recording only (worker-internal: hostname "do") ----
    // The commissioner (admin token) attaches this Cup to ONE club so its matches feed that club's pace
    // board and reports. While attached, the server receipt time of each match's first score on a hole (s)
    // and the moment every slot of the match holds a score for it (c) are recorded in `cprog:<matchId>`.
    // No GPS, names or scores are recorded here. Detaching deletes the attachment and every stamp.
    if (url.hostname === "do" && url.pathname.endsWith("/pace-attach") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      if (!(await this.ctx.storage.get("state"))) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      // P10-G: a staff grant is honoured only for its own account — the Worker forwards the VERIFIED account (internal hop).
      const paPre = isGrantToken(b?.token) ? await this.preStaff(b?.token, { acct: request.headers.get("x-cup-acct") || null }) : undefined;
      if (!(await this.commishAuth(normalize(await this.ctx.storage.get<any>("state")), b?.token, undefined, paPre))) return Response.json({ ok: false, error: "commissioner-only" }, { status: 403 });
      if (b?.on === false) {
        const ep = await this.paceWithdraw(); // [WS-CID consent] durable epoch + idempotent purge
        return Response.json({ ok: true, attached: false, epoch: ep });
      }
      const orgId = String(b?.orgId || "");
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(orgId)) return Response.json({ ok: false, error: "bad-org" }, { status: 400 });
      await this.paceFinishPending(); // [WS-CID consent]
      let prev = await this.ctx.storage.get<any>("paceAttach");
      if (prev && prev.orgId !== orgId) { await this.paceWithdraw(); prev = null; }
      const att = { orgId, at: prev && prev.orgId === orgId ? prev.at : Date.now() };
      await this.progChain(async () => { await this.ctx.storage.put("paceAttach", att); this._paceAttach = att; });
      return Response.json({ ok: true, attached: true, epoch: await this.paceEpoch() }); // LGCID: consent period for the club link
    }
    // [WS-CID consent] TEST_MODE-only seams: crash the next purge after N deletions; replay a stale stamp at an old epoch.
    if (url.hostname === "do" && url.pathname.endsWith("/__test_purge_crash") && request.method === "POST" && (this.env as any)?.TEST_MODE === "1") {
      const b = await request.json<any>().catch(() => ({})); this._purgeCrashAfter = Number(b?.after) || 0; return Response.json({ ok: true });
    }
    if (url.hostname === "do" && url.pathname.endsWith("/__test_stale_stamp") && request.method === "POST" && (this.env as any)?.TEST_MODE === "1") {
      const b = await request.json<any>().catch(() => ({}));
      const state = await this.ctx.storage.get<any>("state");
      const mt = state?.matches?.find((m: any) => m.id === b?.match);
      if (mt) await this.cupProg(mt, Number(b?.hole) || 0, Number(b?.epoch));
      return Response.json({ ok: !!mt });
    }
    // [WS-F cup-pace] the club removed this Cup from its board (staff; Worker-internal only): drop the
    // attachment and every stamp, but only when attached to THAT club.
    if (url.hostname === "do" && url.pathname.endsWith("/pace-detach-org") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const att = await this.ctx.storage.get<any>("paceAttach");
      if (!att || att.orgId !== String(b?.orgId || "")) { await this.paceFinishPending(); return Response.json({ ok: true, detached: false }); }
      await this.paceWithdraw(); // [WS-CID consent]
      return Response.json({ ok: true, detached: true });
    }
    if (url.hostname === "do" && url.pathname.endsWith("/pace-progress") && request.method === "GET") {
      const state = await this.ctx.storage.get<any>("state");
      if (!state) return Response.json({ ok: false }, { status: 404 });
      await this.paceFinishPending(); // [WS-CID consent] an interrupted purge completes before anything is read
      const progress: Record<string, any> = {};
      for (const [k, v] of await this.ctx.storage.list<any>({ prefix: "cprog:" })) progress[k.slice(6)] = v;
      const wd = await this.ctx.storage.get<any>("paceWd");
      return Response.json({ ok: true, attach: (await this.ctx.storage.get<any>("paceAttach")) || null, state: normalize(state), progress, epoch: wd ? Number(wd.epoch) || 0 : 0 });
    }
    // ---- [F2 cup-pace] END ----

    // [WS-CUPSTATS] per-golfer played-match export (Worker-internal only; the Worker authenticates). Read-only.
    if (url.hostname === "do" && url.pathname.endsWith("/history-export") && request.method === "POST") {
      return cupHistoryExport(this.ctx.storage, await request.json<any>().catch(() => ({})), normalize);
    }

    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const state = await this.ctx.storage.get("state");
      if (!state) return new Response("Cup not found", { status: 404 });
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      if (await this.sbxCup()) pair[1].send(JSON.stringify({ type: "sbxAuth" })); // GAP-4a: nothing about a test-club Cup before an eligible account is proved
      else pair[1].send(JSON.stringify({ type: "state", state: publicCup(normalize(state)) })); // CUP9: unidentified socket = public shape
      return new Response(null, { status: 101, webSocket: pair[0] });
    }

    // R-SHARED-2 — validate an invite link before the golfer fills in their name (GET ?i=<token>).
    // 200 for the current invite, 403 with a clear message otherwise (missing, reset or never issued).
    if (url.pathname.endsWith("/invite") && request.method === "GET") {
      const state = await this.ctx.storage.get<CupState>("state");
      if (!state) return Response.json({ ok: false, error: "Cup not found" }, { status: 404 });
      const inv = await this.ctx.storage.get<CupInvite>("invite");
      const given = url.searchParams.get("i") || "";
      if (!given) return Response.json({ ok: false, error: INVITE_ONLY_MSG }, { status: 403 });
      if (!inv || !sameSecret(given, inv.token)) return Response.json({ ok: false, error: INVITE_BAD_MSG }, { status: 403 });
      return Response.json({ ok: true, name: state.name });
    }

    // Account seat bind/join — reached ONLY from the Worker's POST /api/cup/<code>/account after it has
    // verified the account's id + secret (internal https://do host; a forwarded public request never has
    // hostname "do"). `acctId` here is the VERIFIED account, never a client-chosen roster id.
    if (url.pathname.endsWith("/acct") && request.method === "POST" && url.hostname === "do") {
      const b = await request.json<any>().catch(() => ({}));
      const acctId = String(b.acctId || "");
      if (!ACCT_RE.test(acctId)) return Response.json({ ok: false, error: "bad-account" }, { status: 400 });
      const fs8pre = await this.preStaff(b.token, { acct: acctId }); // FACSEC8: cross-DO check before the state read (see preStaff); CTX9: presented by the verified account
      const raw = await this.ctx.storage.get<CupState>("state");
      if (!raw) return Response.json({ ok: false, error: "Cup not found" }, { status: 404 });
      const state = normalize(raw);
      const id = "acct_" + acctId;
      const tokens = (await this.ctx.storage.get<Record<string, string>>("playerTokens")) || {};
      const action = b.action === "join" ? "join" : "claim";
      const existing = state.roster.find((r) => r.id === id);
      // WS-B: a finalized Cup binds no seats (no claims) — the board stays readable without one.
      if (state.finalizedAt) return Response.json({ ok: false, error: FINAL_MSG, reason: "finalized" }, { status: 409 });
      let changed = false;
      if (!existing) {
        // P15-E — club staff access runs a Cup; it never seats its holder. They join from personal golf with an invite.
        if (action === "join" && isGrantToken(b.token)) return Response.json({ ok: false, error: STAFF_NO_SEAT, reason: "staff-context" }, { status: 403 });
        if (action !== "join") return Response.json({ ok: false, error: "not-on-roster", message: "You're not on this Cup's roster yet. Ask the commissioner for an invite." }, { status: 404 });
        // A new account seat needs the Cup invite — or the commissioner's own admin token (the signed-in
        // commissioner adding themselves to play).
        const commish = !!(await this.commishAuth(state, b.token, undefined, fs8pre)); // [COMMISH] (FACSEC8 pre-verified)
        if (!commish) {
          const inv = await this.ctx.storage.get<CupInvite>("invite");
          if (!b.invite) return Response.json({ ok: false, error: INVITE_ONLY_MSG }, { status: 403 });
          if (!inv || !sameSecret(String(b.invite), inv.token)) return Response.json({ ok: false, error: INVITE_BAD_MSG }, { status: 403 });
        }
        if (state.roster.length >= 64) return Response.json({ ok: false, error: "This Cup's roster is full." }, { status: 409 });
        const name = String(b.name || "").trim().slice(0, 40);
        if (!name) return Response.json({ ok: false, error: "Add your name to join." }, { status: 400 });
        const h = Number(b.hcp);
        state.roster.push({ id, name, hcp: Number.isFinite(h) ? Math.max(-10, Math.min(54, Math.round(h))) : 0, ...noHcp(b.hcp), team: null });
        setIndex(state.roster[state.roster.length - 1], b.hcp); // CUP9
        changed = true;
      } else if (action === "join") {
        // The verified owner may refresh their own display name / handicap (played matches keep their
        // frozen handicaps, so this never rewrites a result).
        const name = String(b.name || "").trim().slice(0, 40);
        if (name && name !== existing.name) { existing.name = name; changed = true; }
        const h = Number(b.hcp);
        if (b.hcp != null && Number.isFinite(h)) { const v = Math.max(-10, Math.min(54, Math.round(h))); if (v !== existing.hcp) { existing.hcp = v; changed = true; } if (setIndex(existing, b.hcp)) changed = true; } // CUP9 exact index
      }
      const minted = !tokens[id];
      if (minted) tokens[id] = mintToken();
      // Persist roster + credential together (one atomic multi-key put) BEFORE acknowledging.
      if (changed || minted) await this.keep(changed ? { state, playerTokens: tokens } : { playerTokens: tokens });
      if (changed) this.broadcast({ type: "state", state });
      else if (minted) this.broadcast({ type: "seatsChanged" });
      return Response.json({ ok: true, id, token: tokens[id], joined: !existing });
    }

    // [COMMISH] commissioner management — reached ONLY from the Worker after it verified the account (internal host).
    if (url.hostname === "do" && url.pathname.endsWith("/commish") && request.method === "POST") return cupCommishAction(this, await request.json<any>().catch(() => ({})));
    if (url.hostname === "do" && url.pathname.endsWith("/commish-recover") && request.method === "POST") return cupCommishRecover(this, await request.json<any>().catch(() => ({})));

    if (request.method === "GET") {
      const state = await this.ctx.storage.get("state");
      return state ? Response.json(publicCup(normalize(state))) : new Response("Not found", { status: 404 }); // CUP9
    }
    return new Response("Bad request", { status: 400 });
  }

  // [COMMISH] Who holds commissioner rights for this message/request? Once accounts govern, ONLY a live per-account
  // credential (commishTok, removed the moment that account loses the role) counts; the legacy shared admin token
  // counts only while no commissioner account exists yet. Re-read from storage on EVERY message, so a revocation
  // applies to already-open sockets and queued requests immediately.
  //
  // [COMMISH x COURSE-COMP] A CLUB Cup (facility owner marker, written only by the Worker's facility route) is also run
  // by the club's staff through the facility credential (storage "adminToken"), which the console hands only to a live
  // manageEvents role and rotates the moment one loses it. That lane is independent of the commissioner list, so no
  // claim or appointment can retire it, and it never exists for a private (golfer-owned) Cup.
  //
  // FACSEC8 — the club lane no longer uses the shared "adminToken": only a per-staff grant ("fsg_…", issued by the
  // console to a verified account) counts, and every use re-verifies that account's live role at the Organization DO
  // (fail closed). `out` receives the refusal reason / the verified staff actor for the caller.
  // The live check calls ANOTHER Durable Object, which opens this object's input gate: callers that read-modify-write
  // the Cup state must run preStaff() BEFORE reading the state (and pass its result), so no other message can interleave
  // between their read and their write (otherwise a concurrent update could be lost).
  async preStaff(token: unknown, presenter?: GrantPresenter): Promise<StaffCheck | null> {
    if (!isGrantToken(token)) return null;
    const ownerRec = ownerOf("cup", { owner: await this.ctx.storage.get("owner") });
    if (ownerRec.kind !== "facility") return null;
    return useGrant(this.ctx.storage, this.env, ownerRec, (await this.ctx.storage.get("cupEnv")) === "test" ? "test" : "prod", token, presenter); // CTX9 presenter
  }
  // CTX9 — verify an account id + secret at its UserProfile (the Worker's accountAuth check). Fail closed.
  async acctProof(id: string, secret: string): Promise<boolean> {
    const ns = this.env.USER_PROFILE; if (!ns) return false;
    try { const r = await ns.get(ns.idFromName(id)).fetch("https://do/auth", { headers: { "x-secret": secret } }); return r.ok; } catch { return false; }
  }
  async commishAuth(state: any, token: unknown, out?: { err?: string; staff?: StaffActor }, pre?: StaffCheck | null): Promise<{ acct: string; facility?: true; staff?: StaffActor } | null> {
    if (!token || !state) return null;
    const ownerRec = ownerOf("cup", { owner: await this.ctx.storage.get("owner") });
    const facility = ownerRec.kind === "facility";
    const adminToken = await this.ctx.storage.get("adminToken");
    let acct: string | null = null;
    if (accountsGovern(state)) acct = tokenOwner(state, await this.ctx.storage.get<Record<string, string>>("commishTok"), token);
    else if (!facility && isCommissioner(adminToken, token)) return { acct: "" };
    if (acct) return { acct };
    if (!facility) return null;
    const v = pre !== undefined ? pre : await this.preStaff(token);
    if (v && v.ok) { if (out) out.staff = v.actor; return organizerAuthorized(false, { ok: true }) ? { acct: "", facility: true, staff: v.actor } : null; }
    if (out) out.err = v ? v.reason : "staff-reauth"; // a pre-FACSEC8 shared credential: reopen from Course Management
    return null;
  }
  // FACSEC8 — retire a club Cup's Package 7 shared credential once (replaced by a value never disclosed).
  async retireLegacy(): Promise<void> {
    if (ownerOf("cup", { owner: await this.ctx.storage.get("owner") }).kind !== "facility" || (await this.ctx.storage.get("fs8Retired"))) return;
    const b = crypto.getRandomValues(new Uint8Array(24));
    await this.ctx.storage.put({ adminToken: "x" + [...b].map((x) => x.toString(16).padStart(2, "0")).join(""), fs8Retired: Date.now() });
  }

  // P15-E — delete the whole Cup: teams, sessions, matches, scores, chat, invitations and staff access. The tombstone and
  // the removal of `state` are one write, so an older release finds no Cup here either.
  delTurn: Promise<unknown> = Promise.resolve(); // one deletion or archive at a time
  async deleteCup(b: any): Promise<Response> {
    const again = (t: Tomb) => { this.gone = true; return repeatDelete(this.env, t, b, () => { this.closeAll(); return finishComp(this.ctx, this.env); }); };
    { const t = await this.ctx.storage.get<Tomb>(TOMB); if (t) return again(t); }
    const owner = ownerOf("cup", { owner: await this.ctx.storage.get("owner") }), env = (await this.ctx.storage.get("cupEnv")) === "test" ? "test" : "prod";
    const club = b.staff ? await staffMayDelete(this.env, owner, env, b.staff) : null; // asks another object: before the state is read
    if (club && !club.ok) return club.res;
    const by = club ? club.by : await organizerBy(String(b.acct || ""));
    const raw = await this.ctx.storage.get<any>("state");
    if (!raw) return Response.json({ ok: false, error: "not-found", message: "No Ryder Cup uses this code." }, { status: 404 });
    const st: any = normalize(raw), acct = String(b.acct || "");
    const mayNow = async (x: any) => (accountsGovern(x) ? !!acct && commishOf(x).some((c) => c.acct === acct) : isCommissioner(await this.ctx.storage.get("adminToken"), b.token));
    if (!club) {
      if (owner.kind === "facility") return clubOnly("cup");
      if (!(await mayNow(st))) return notYours("cup");
    }
    if ("archive" in b) { // out of the lists, nothing lost; only what has final results
      if (b.archive === true && !everFinalCup(st)) return notFinalRes("cup");
      if (b.archive === true) await this.ctx.storage.put("archivedAt", Date.now()); else await this.ctx.storage.delete("archivedAt");
      if (["ack", "lost"].includes(crashAt(this.env, b))) throw new Error("test crash");
      return Response.json({ ok: true, archived: b.archive === true, name: st.name, env, facilityId: owner.kind === "facility" ? owner.facilityId : null });
    }
    const countsOf = (x: any) => ({ golfers: x.roster.length, sessions: x.sessions.length, matches: x.matches.length, live: cupBoardSummary(x).live, final: !!x.finalizedAt }), counts = countsOf(st);
    if (b.confirm !== true) return Response.json({ ok: true, preview: true, name: st.name, counts, official: everFinalCup(st), archived: !!(await this.ctx.storage.get("archivedAt")) });
    if (everFinalCup(st)) return finalRes("cup", st.name);
    const repeat = club ? {} : await mayAgain(accountsGovern(st) ? commishOf(st).map((c) => c.acct) : [acct], accountsGovern(st) ? "" : b.token);
    // Scores and finalizing do not wait for a deletion, so the Cup is judged again inside the write itself.
    let r: Awaited<ReturnType<typeof bury>>;
    try {
      r = await bury(this.ctx.storage, alarmIn(this.env, b), async (t) => {
        const x: any = normalize((await t.get<any>("state")) || raw);
        if (everFinalCup(x)) return finalRes("cup", x.name);
        if (!club && !(await mayNow(x))) return notYours("cup");
        this.gone = true;
        const accts = [...new Set([...x.roster.map((g: any) => (String(g.id).startsWith("acct_") ? String(g.id).slice(5) : "")), ...commishOf(x).map((c) => c.acct)].filter(Boolean) as string[])];
        return { at: Date.now(), kind: "cup", code: String(x.code || b.code || "").toUpperCase(), name: x.name, env, facilityId: owner.kind === "facility" ? owner.facilityId : null, by, counts: countsOf(x), ...reasonOf(b), ...repeat, purge: 1, ...(accts.length ? { accts } : {}) };
      }, async (t) => { await t.delete("state"); if (crashAt(this.env, b) === "before") throw new Error("test crash"); });
    } catch (e) { this.gone = false; throw e; } // not deleted: the Cup goes on
    if ("no" in r) return r.no;
    if ("had" in r) return again(r.had);
    const tomb = r.tomb;
    if (crashAt(this.env, b) === "tomb") throw new Error("test crash");
    this.closeAll();
    await finishComp(this.ctx, this.env, { crash: crashAt(this.env, b) }); this._sbx = null;
    return Response.json({ ok: true, deleted: true, name: tomb.name, env, facilityId: tomb.facilityId, counts: tomb.counts });
  }
  closeAll(): void { for (const ws of this.ctx.getWebSockets()) { try { ws.send(JSON.stringify({ type: "deleted" })); ws.close(4410, "deleted"); } catch { /* */ } } }
  /** Only a deletion that was interrupted sets one. */
  async alarm(): Promise<void> { this.closeAll(); await deletionAlarm(this.ctx, this.env); }

  async save(state: CupState) { if (!state.finalizedAt) lockDecided(state, (sid) => sessionCourse(state, sid)); await this.keep({ state }); this.broadcast({ type: "state", state }); }
  // P15-E — a change that was already running when the Cup was deleted must not write it back.
  gone = false;
  async keep(w: Record<string, unknown>): Promise<void> { if (!this.gone) await this.ctx.storage.put(w); }

  // [F2 cup-pace] record a match's hole progression (server receipt time) when this Cup is attached to a club.
  _paceAttach: any = undefined;
  // [WS-CID consent] the epoch is captured when the score op starts; the stamp is written on the progression lock only
  // if the Cup is still attached and no withdrawal happened since (a stale op can never recreate purged stamps).
  async cupProg(mt: CupState["matches"][number], hole: number, epochIn?: number): Promise<void> {
    const epoch = Number.isFinite(epochIn) ? Number(epochIn) : await this.paceEpoch();
    if (this._paceAttach === undefined) this._paceAttach = (await this.ctx.storage.get<any>("paceAttach")) || null;
    // P18A — a Ryder Cup the club itself runs is timed as its leagues are: when a hole was scored, never by whom or what.
    const club = ownerOf("cup", { owner: await this.ctx.storage.get("owner") }).kind === "facility"; if (!this._paceAttach && !club && !Number.isFinite(epochIn)) return;
    const teamBall = mt.format === "foursomes" || mt.format === "scramble";
    const slots = teamBall ? ["A", "B"] : [...mt.sideA, ...mt.sideB];
    const complete = slots.length > 0 && slots.every((sl) => mt.scores[sl]?.[hole] != null);
    const k = "cprog:" + mt.id, key = String(hole + 1), now = Date.now();
    await this.progChain(async () => {
      const att = await this.ctx.storage.get<any>("paceAttach"), wd = await this.ctx.storage.get<any>("paceWd");
      if ((!att && !club) || (wd ? Number(wd.epoch) || 0 : 0) !== epoch || (wd && wd.pending)) return;
      const rec = (await this.ctx.storage.get<any>(k)) || { h: {} };
      const h = (rec.h[key] ||= {}); let ch = false;
      if (!h.s) { h.s = now; ch = true; }
      if (complete && !h.c) { h.c = now; ch = true; }
      if (!rec.first) { rec.first = now; ch = true; }
      if (ch) { rec.upd = now; await this.ctx.storage.put(k, rec); }
    });
  }
  // ---- [WS-CID consent] durable withdrawal epoch, same design as GolfRound (`paceWd` = { epoch, at, pending }) ----
  _plock: Promise<any> = Promise.resolve();
  _purgeCrashAfter: number | null = null;
  progChain<T>(fn: () => Promise<T>): Promise<T> { const run = this._plock.then(fn); this._plock = run.catch(() => {}); return run; }
  async paceEpoch(): Promise<number> { const wd = await this.ctx.storage.get<any>("paceWd"); return wd ? Number(wd.epoch) || 0 : 0; }
  paceWithdraw(): Promise<number> {
    return this.progChain(async () => {
      const wd = (await this.ctx.storage.get<any>("paceWd")) || { epoch: 0 };
      const next = { epoch: (Number(wd.epoch) || 0) + 1, at: Date.now(), pending: true };
      this._paceAttach = null;
      const w1 = this.ctx.storage.put("paceWd", next), w2 = this.ctx.storage.delete("paceAttach"); // one atomic batch
      await Promise.all([w1, w2]);
      await this.pacePurge(next);
      return next.epoch;
    });
  }
  async pacePurge(wd: any): Promise<void> {
    const keys = [...(await this.ctx.storage.list({ prefix: "cprog:" })).keys()];
    let done = 0;
    for (const k of keys) {
      if (this._purgeCrashAfter != null && done >= this._purgeCrashAfter) { this._purgeCrashAfter = null; throw new Error("test-crash-mid-purge"); }
      await this.ctx.storage.delete(k); done++;
    }
    await this.ctx.storage.put("paceWd", { ...wd, pending: false });
  }
  paceFinishPending(): Promise<void> {
    return this.progChain(async () => { const wd = await this.ctx.storage.get<any>("paceWd"); if (wd && wd.pending) await this.pacePurge(wd); });
  }

  // P11-4 — a course snapshot may not use a catalog card flagged for course-data review (resolved by catalog id, or by
  // name + town so omitting the id is not a bypass). A Cup that brings its own complete card is judged on that card.
  // P11 (review 3) — the shared competition gate: catalog authority (needsReview refuses ANY card for the course, the
  // named tee's server card must match), explicit custom path, and fail CLOSED when the catalog can't be checked.
  async courseFlagged(c: any): Promise<boolean> {
    if (!c || !Array.isArray(c.holes) || !c.holes.length) return false; // structural checks run separately
    const env = (await this.ctx.storage.get("cupEnv").catch(() => null)) === "test" ? "test" : "prod";
    const g = await courseGate(this.env, { roundType: "tournament", course: c.holes, teeName: c.teeName || null, courseName: c.name || "", courseWhere: c.where || "",
      courseId: c.catalogCourseId || null, customCard: c.customCard, formats: { net: true, gross: true }, env,
      // Tee categories: the snapshot's par / SI rows and its rating / slope must be the catalog's for that tee and category.
      ...(typeof c.teeCategory === "string" && c.teeCategory ? { teeCategory: c.teeCategory.slice(0, 12), rating: c.rating ?? null, slope: c.slope ?? null } : {}) });
    return !!g;
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string") return;
    let data: any;
    try { data = JSON.parse(message); } catch { return; }
    // CTX9 — actor binding for staff grants: a CTX9 client proves its signed-in account once per connection (and again
    // after an account switch) with "staffHello" {acctId, acctSecret}; "" = signed out. The proof is verified at the
    // account's UserProfile (same check as the Worker's accountAuth) and kept on the socket. A grant is then honoured only
    // when presented by ITS account (facsec8.presenterMatches). Runs before the state read, like preStaff.
    let att9: any = null; try { att9 = ws.deserializeAttachment(); } catch { /* */ }
    // GAP-4a — test-club Cup: the socket proves an ELIGIBLE tester account before anything else is processed or sent.
    // The proof is the account's own id + secret (as staffHello), checked at the account's object, then eligibility is
    // asked fresh (fail closed) and re-asked at least once a minute while the socket lives.
    if (await this.sbxCup()) {
      if (data?.type === "sbxHello") {
        const id = typeof data.acctId === "string" ? data.acctId : "", sec = typeof data.acctSecret === "string" ? data.acctSecret : "";
        const okNow = !!id && ACCT_RE.test(id) && !!sec && (await this.acctProof(id, sec)) && (await sandboxEligibleId(this.env as any, id));
        if (!okNow) { try { ws.send(JSON.stringify({ type: "sbxDenied" })); ws.close(4403, "sandbox-auth"); } catch { /* */ } return; }
        att9 = { ...(att9 || {}), sbxA: id, sbxAt: Date.now() };
        try { ws.serializeAttachment(att9); } catch { /* */ }
        const st0 = await this.ctx.storage.get<CupState>("state");
        if (st0) { try { ws.send(JSON.stringify({ type: "state", state: att9.cupStaff ? normalize(st0) : publicCup(normalize(st0)) })); } catch { /* */ } }
        return;
      }
      if (!(att9 && typeof att9.sbxA === "string" && att9.sbxA)) { try { ws.send(JSON.stringify({ type: "sbxAuth" })); } catch { /* */ } return; }
      if (Date.now() - (Number(att9.sbxAt) || 0) > SBX_RECHECK_MS) {
        if (!(await sandboxEligibleId(this.env as any, att9.sbxA))) { try { ws.send(JSON.stringify({ type: "sbxDenied" })); ws.close(4403, "sandbox-auth"); } catch { /* */ } return; }
        att9 = { ...att9, sbxAt: Date.now() }; try { ws.serializeAttachment(att9); } catch { /* */ }
      }
    }
    if (data?.type === "staffHello" && typeof data.acctId === "string") {
      const id = data.acctId, sec = typeof data.acctSecret === "string" ? data.acctSecret : "";
      const verified = !!id && ACCT_RE.test(id) && !!sec && (await this.acctProof(id, sec));
      att9 = { ...(att9 || {}), acctV: verified ? id : "" };
      try { ws.serializeAttachment(att9); } catch { /* */ }
      delete data.acctSecret;
    }
    const presenter = att9 && typeof att9.acctV === "string" ? { acct: att9.acctV as string } : { acct: null };
    const fs8pre = await this.preStaff(data?.token, presenter); // FACSEC8: the cross-DO role check runs BEFORE the state is read
    const raw = await this.ctx.storage.get<CupState>("state");
    if (!raw) return;
    const state = normalize(raw);

    // Identity. Commissioner holds the admin token. Each player is bound a private token on join
    // (kept out of broadcast state); `actorId` is the roster id proven by that token — NOT a
    // client-supplied id. Ownership checks derive from this, so a public roster id grants nothing.
    // Fail closed: a missing admin token must not make every sender a commissioner.
    // [COMMISH] account-bound commissioner credential (or the legacy token before migration) — see commishAuth.
    const fs8: { err?: string; staff?: StaffActor } = {}; // FACSEC8
    const isAdmin = !!(await this.commishAuth(state, data.token, fs8, fs8pre));
    { // CUP9 — a socket that proved commissioner / club-staff authority receives the unshaped state; any other socket the
      // CUP_PUBLIC allowlist. Re-evaluated on every message (a removed commissioner drops back to the public shape).
      let a9: any = null; try { a9 = ws.deserializeAttachment(); } catch { /* */ }
      if (isAdmin && !(a9 && a9.cupStaff)) { try { ws.serializeAttachment({ ...(a9 || {}), cupStaff: 1 }); ws.send(JSON.stringify({ type: "state", state })); } catch { /* */ } }
      else if (!isAdmin && a9 && a9.cupStaff) { try { const { cupStaff: _c, ...rest } = a9; ws.serializeAttachment(rest); ws.send(JSON.stringify({ type: "state", state: publicCup(state) })); } catch { /* */ } }
    }
    if (fs8.staff) { // FACSEC8: tag this socket with the verified staff account (closed on revocation) + actor-specific audit
      let att: any = null; try { att = ws.deserializeAttachment(); } catch { /* */ }
      const gr: any = Object.values((await this.ctx.storage.get<any>("staffGrants")) || {}).find((g: any) => g.ref === fs8.staff!.ref);
      if (!att || att.staff !== fs8.staff.acct) { try { ws.serializeAttachment({ ...(att || {}), staff: fs8.staff.acct, gen: gr ? gr.gen : 0 }); } catch { /* */ } }
      if (CUP_STAFF_AUDIT.has(String(data.type))) await staffAudit(this.ctx.storage, { op: "cup." + String(data.type), ref: fs8.staff.ref, role: fs8.staff.role, detail: data.matchId || data.id ? String(data.matchId || data.id).slice(0, 40) : undefined });
    } else if (fs8.err) { // never silent: the holder of a refused staff credential is told to reopen from Course Management
      try { ws.send(JSON.stringify({ type: "denied", status: fs8.err === "auth-unavailable" ? 503 : 403, action: String(data.type || ""), reason: fs8.err === "auth-unavailable" ? "auth-unavailable" : "staff-reauth", error: staffMsg(fs8.err), reqId: data.reqId || null })); } catch { /* */ }
      if (fs8.err !== "auth-unavailable") { const { token: _t, ...rest } = data; data = rest; } // continue as a non-admin (their seat, if any, still works)
    }
    const tokens = (await this.ctx.storage.get<Record<string, string>>("playerTokens")) || {};
    const actorId = resolveActor(tokens, data.ptoken);
    const captainOf = (side: Side) => !!actorId && state.captains[side] === actorId;
    // Whoever is in a given match (its players) may enter/edit any score in it — "the foursome keeps
    // each other honest." The commissioner can correct any match. Everyone else is read-only.
    const canScore = (mt: any) => canScoreMatch(isAdmin, actorId, mt);
    // Trust-on-first-use: bind a private token the first time a roster id is seen, and NEVER re-issue
    // an existing one to anyone (a public roster id — account ids included — is not proof of identity).
    // Lost-token recovery is commissioner-driven (remove + rejoin). Persist before confirming.
    // Account seats ("acct_…") are NEVER bound over the socket — only via the authenticated HTTP route.
    const issueToken = async (id: string): Promise<boolean> => {
      if (isAcctId(id) || !shouldIssueToken(tokens, id)) return false;
      tokens[id] = mintToken();
      await this.ctx.storage.put("playerTokens", tokens);
      try { ws.send(JSON.stringify({ type: "youare", id, token: tokens[id] })); } catch { /* */ }
      return true;
    };
    const youare = (id: string) => { try { ws.send(JSON.stringify({ type: "youare", id, token: tokens[id] })); } catch { /* */ } };
    const seatCodes = async () => (await this.ctx.storage.get<Record<string, { code: string; createdAt: number }>>("seatCodes")) || {};
    const joinNonces = async () => (await this.ctx.storage.get<Record<string, string>>("joinNonces")) || {};

    // Players still in the pool (no team yet), used by the draft.
    const pool = () => state.roster.filter((p) => !p.team);
    // A private 403-style refusal to this socket only (WebSocket has no status line, so it rides the frame).
    const deny = (action: string, error: string) => { try { ws.send(JSON.stringify({ type: "denied", status: 403, action, error, reqId: data.reqId || null })); } catch { /* */ } };

    // An outside call (catalog, account) lets other messages in while it waits. Whoever makes one reads the Cup again
    // before changing it, or the copy it saves would erase what arrived meanwhile (golfers just added, a score).
    const reread = async () => { const fresh = await this.ctx.storage.get<CupState>("state"); if (fresh) { for (const k of Object.keys(state)) delete (state as any)[k]; Object.assign(state, normalize(fresh)); } return !(state.finalizedAt && FINAL_LOCKED.has(data.type)); };

    if (state.finalizedAt && FINAL_LOCKED.has(data.type)) {
      if (data.type === "join") { try { ws.send(JSON.stringify({ type: "joindenied", status: 409, error: FINAL_MSG, reason: "finalized" })); } catch { /* */ } return; }
      if (data.type === "claim") { try { ws.send(JSON.stringify({ type: "claimdenied", id: String(data.id || ""), reason: "finalized", error: FINAL_MSG })); } catch { /* */ } return; }
      return deny(data.type, FINAL_MSG);
    }

    switch (data.type) {
      case "meta": {
        if (!isAdmin) return;
        if (typeof data.name === "string") state.name = data.name.slice(0, 60);
        if ("date" in data) { const d = validDate(data.date); if (d) state.date = d; else delete state.date; }
        if (["low", "full", "gross"].includes(data.method)) state.method = data.method;
        if (data.scoring === "match" || data.scoring === "nassau") state.scoring = data.scoring;
        if (typeof data.statsOn === "boolean") state.statsOn = data.statsOn;
        if (data.statEntryMode === "personal" || data.statEntryMode === "group") state.statEntryMode = data.statEntryMode;
        if (data.holder === "A" || data.holder === "B" || data.holder === null) state.holder = data.holder;
        if (data.teams) {
          for (const side of ["A", "B"] as const) {
            if (data.teams[side]?.name != null) state.teams[side].name = String(data.teams[side].name).slice(0, 40);
            if (data.teams[side]?.color) state.teams[side].color = String(data.teams[side].color).slice(0, 16);
          }
        }
        return this.save(state);
      }
      case "course": {
        // Legacy single-course message (older clients): set the Cup default from the given course.
        if (!isAdmin) return;
        if (!data.course || !Array.isArray(data.course.holes) || !data.course.holes.length) return;
        if (snapshotInputProblems(data.course).length) return; // PAR9 — the legacy path had NO card gate
        if (await this.courseFlagged(data.course)) return deny("course", "This course's scorecard is waiting for a course-data review, so it can't be used for a match yet.");
        if (!(await reread())) return deny("course", FINAL_MSG);
        const snap = makeSnapshot(state.courses,data.course);
        state.courses![snap.id] = snap;
        state.defaultCourseId = snap.id;
        state.course = snapshotToLegacy(snap);
        return this.save(state);
      }
      case "addCourse": {
        // Add a snapshot to the registry; optionally make it the Cup default and/or assign it to a
        // session. A session that is already locked by scores cannot be reassigned.
        if (!isAdmin) return;
        const c = data.course;
        if (!c || !Array.isArray(c.holes) || !c.holes.length) return;
        if (snapshotInputProblems(c).length) return; // P3 — structural card QA gate (par / SI / hole identity)
        if (await this.courseFlagged(c)) return deny("addCourse", "This course's scorecard is waiting for a course-data review, so it can't be used for a match yet."); // P11-4
        if (!(await reread())) return deny("addCourse", FINAL_MSG);
        const snap = makeSnapshot(state.courses,c);
        state.courses![snap.id] = snap;
        if (data.setDefault || !state.defaultCourseId) { state.defaultCourseId = snap.id; state.course = snapshotToLegacy(snap); }
        if (data.sessionId) {
          const sess = state.sessions.find((s) => s.id === data.sessionId);
          if (sess && !sess.courseLockedAt) sess.courseId = snap.id;
        }
        return this.save(state);
      }
      case "courseCorrect": { // PAR9 — audited par / SI correction overlaid on an immutable snapshot (worker/courseCorrect.ts)
        if (!isAdmin) return deny("courseCorrect", "Only the commissioner can correct the course card.");
        const r = cupCourseCorrect(state, data, fs8.staff ? fs8.staff.acct : "commissioner");
        try { ws.send(JSON.stringify({ type: "courseCorrected", ok: r.ok, error: r.ok ? null : r.error, correction: r.ok ? r.correction : null, reqId: data.reqId || null })); } catch { /* */ }
        return r.ok ? this.save(state) : undefined;
      }
      case "setDefaultCourse": {
        if (!isAdmin) return;
        const id = String(data.courseId || "");
        if (!state.courses![id]) return;
        // Before switching the default, pin any already-scored session that was still inheriting, so
        // it stays on the course it was actually played on.
        for (const sess of state.sessions) {
          if (!sess.courseLockedAt && sessionHasScore(state, sess.id)) {
            if (!sess.courseId) sess.courseId = state.defaultCourseId || null;
            sess.courseLockedAt = Date.now();
          }
        }
        state.defaultCourseId = id;
        state.course = snapshotToLegacy(state.courses![id]);
        return this.save(state);
      }
      case "setSessionCourse": {
        if (!isAdmin) return;
        const sess = state.sessions.find((s) => s.id === data.sessionId);
        if (!sess || sess.courseLockedAt) return; // a locked (scored) session can't change course
        const id = data.courseId == null ? null : String(data.courseId);
        if (id != null && !state.courses![id]) return;
        sess.courseId = id; // null = inherit the Cup default
        return this.save(state);
      }
      case "rosterUpdate": {
        // Commissioner edit (name/hcp/team). The manual team assignment path. Locks: no team moves while
        // a captains' draft is on the clock, and a golfer who has already played can't switch sides.
        if (!isAdmin) return;
        const p = state.roster.find((r) => r.id === data.id); if (!p) return;
        if (typeof data.name === "string") p.name = data.name.slice(0, 40);
        if (Number.isFinite(data.hcp)) { p.hcp = Math.round(data.hcp); setIndex(p, data.hcp); } // CUP9 exact index
        else if (data.hcp === null) { p.hcp = 0; p.hcpSet = false; delete p.hx; delete p.hcp0; }
        // The one way a golfer without a handicap plays at 0: the commissioner says so, and it is on record. It stays
        // "not set" (never a scratch handicap) and can be taken back until their match has locked.
        else if (typeof data.play0 === "boolean" && hcpUnset(p) && data.play0 !== (p.hcp0 === true)) {
          if (data.play0) p.hcp0 = true; else delete p.hcp0;
          state.audit = [...(state.audit || []), { ts: Date.now(), matchId: "", slot: "hcp0:" + p.id, hole: -1, from: null, to: data.play0 ? 0 : null, reason: "" }].slice(-60);
        }
        if (data.team === "A" || data.team === "B" || data.team === null) {
          if (data.team !== p.team) {
            if (state.teamMode === "draft" && state.draft.turn) return deny("rosterUpdate", "The draft is on the clock — captains are picking teams.");
            if (playerInScoredMatch(state, p.id)) return deny("rosterUpdate", "This golfer has already played for their team.");
          }
          p.team = data.team;
        }
        return this.save(state);
      }
      case "rosterRemove": {
        if (!isAdmin) return;
        // Removing a golfer who has played would orphan a scored match — refuse (roster lock).
        if (playerInScoredMatch(state, String(data.id))) return deny("rosterRemove", "This golfer has scores in a match and can't be removed.");
        state.roster = state.roster.filter((r) => r.id !== data.id);
        if (state.captains.A === data.id) state.captains.A = null;
        if (state.captains.B === data.id) state.captains.B = null;
        // Revoke the removed player's credential so that identity can't keep scoring, and so the seat
        // can be re-bound cleanly if they rejoin (the lost-token recovery path).
        if (tokens[String(data.id)]) delete tokens[String(data.id)];
        const sc = await seatCodes(); delete sc[String(data.id)];
        const nn = await joinNonces(); delete nn[String(data.id)];
        await this.keep({ state, playerTokens: tokens, seatCodes: sc, joinNonces: nn });
        this.broadcast({ type: "state", state });
        return;
      }
      case "rosterAdd": {
        // R-SHARED-2 — the commissioner adds golfers from the shared Add Golfers picker. An account golfer
        // is keyed "acct_<id>" — the same id that golfer's own signed-in device uses — so when they open the
        // Cup and their device proves the account (authenticated HTTP bind) they ARE this roster entry.
        // NO token is issued here: the commissioner's socket must never hold a player's scoring credential.
        // Account references are validated (the account must exist). Guests get a fresh random id.
        // Duplicates (same account, or same guest name) are skipped; a live draft forces the pool.
        // Each row gets its own outcome; the reply is sent only AFTER the roster is persisted, and a retry
        // with the same reqId returns the original outcome without adding anyone twice.
        if (!isAdmin) return deny("rosterAdd", COMMISH_ONLY_MSG);
        const reqId = typeof data.reqId === "string" ? data.reqId.slice(0, 64) : "";
        const reqLog = (await this.ctx.storage.get<Record<string, any>>("rosterReqs")) || {};
        if (reqId && reqLog[reqId]) { try { ws.send(JSON.stringify({ type: "rosterAdded", reqId, ...reqLog[reqId], duplicate: true })); } catch { /* */ } return; }
        if (state.finalizedAt) return deny("rosterAdd", FINAL_MSG);
        const all = Array.isArray(data.players) ? data.players : [];
        const list = all.slice(0, 24);
        const draftLive = state.teamMode === "draft" && !!state.draft.turn;
        // Validate every account reference up front (in parallel). Unverifiable (no profile binding) = refused.
        const acctOf = (raw: any) => (typeof raw?.acctId === "string" && ACCT_RE.test(raw.acctId) ? raw.acctId : null);
        const exists: Record<string, boolean> = {};
        await Promise.all(list.map(async (raw: any) => {
          const a = acctOf(raw); if (!a || a in exists) return;
          exists[a] = false;
          try {
            const ns = this.env.USER_PROFILE;
            if (!ns) return;
            const r = await ns.get(ns.idFromName(a)).fetch("https://do/ident");
            const j: any = await r.json().catch(() => ({}));
            exists[a] = !!j.exists;
          } catch { exists[a] = false; }
        }));
        // WS-B: the profile lookups above leave the DO's input gate open, so another message may have changed
        // the Cup meanwhile — re-read before mutating so this batch can never overwrite that change (lost update).
        await reread();
        if (state.finalizedAt) return deny("rosterAdd", FINAL_MSG);
        const results: { name: string; id: string | null; status: string }[] = [];
        let added = 0, skipped = 0;
        for (const raw of list) {
          const name = String(raw?.name || "").trim().slice(0, 40);
          const res = (status: string, id: string | null = null) => { results.push({ name, id, status }); if (status === "added") added++; else skipped++; };
          if (!name) { res("invalid"); continue; }
          if (raw?.acctId != null && !acctOf(raw)) { res("invalid-account"); continue; }
          if (state.roster.length >= 64) { res("full"); continue; }
          const acct = acctOf(raw);
          if (acct && !exists[acct]) { res("unknown-account"); continue; }
          if (acct && fs8.staff?.acct === acct) { res("staff-self"); continue; } // P15-E: staff access never seats its holder
          const id = acct ? "acct_" + acct : rid(14);
          const dupName = !acct && state.roster.some((r) => !r.id.startsWith("acct_") && r.name.trim().toLowerCase() === name.toLowerCase());
          if (state.roster.some((r) => r.id === id) || dupName) { res("duplicate", state.roster.find((r) => r.id === id)?.id || null); continue; }
          const h = raw.hcp == null || raw.hcp === "" ? NaN : Number(raw.hcp);
          const hcp = Number.isFinite(h) ? Math.max(0, Math.min(54, Math.round(h))) : 0;
          const team: Side | null = draftLive ? null : raw.team === "A" || raw.team === "B" ? raw.team : null;
          state.roster.push({ id, name, hcp, ...noHcp(raw.hcp), team });
          if (Number.isFinite(h) && h >= 0) setIndex(state.roster[state.roster.length - 1], h); // CUP9
          res("added", id);
        }
        for (let i = list.length; i < all.length; i++) { results.push({ name: String(all[i]?.name || "").slice(0, 40), id: null, status: "over-limit" }); skipped++; }
        const outcome = { added, skipped, results };
        const writes: Record<string, unknown> = {};
        if (added) writes.state = state;
        if (reqId) {
          reqLog[reqId] = { added, skipped, results, ts: Date.now() };
          const keys = Object.keys(reqLog); if (keys.length > 40) for (const k of keys.sort((x, y) => reqLog[x].ts - reqLog[y].ts).slice(0, keys.length - 40)) delete reqLog[k];
          writes.rosterReqs = reqLog;
        }
        if (Object.keys(writes).length) await this.keep(writes);
        try { ws.send(JSON.stringify({ type: "rosterAdded", reqId: reqId || null, ...outcome })); } catch { /* */ }
        if (added) this.broadcast({ type: "state", state });
        return;
      }
      case "setCaptain": {
        // Commissioner promotes/demotes a captain. A captain plays for their own team, so promoting
        // one puts them on that team; the same person can't captain both teams.
        if (!isAdmin) return;
        const side: Side | null = data.team === "A" || data.team === "B" ? data.team : null;
        if (!side) return;
        const id = data.id ? String(data.id) : null;
        if (id === null) { state.captains[side] = null; return this.save(state); }
        const p = state.roster.find((r) => r.id === id); if (!p) return;
        const other: Side = side === "A" ? "B" : "A";
        if (state.captains[other] === id) state.captains[other] = null;
        state.captains[side] = id;
        p.team = side;
        return this.save(state);
      }
      case "teamMode": {
        if (!isAdmin) return;
        if (data.mode !== "assign" && data.mode !== "draft") return;
        state.teamMode = data.mode;
        if (data.mode === "assign") { state.draft.turn = null; state.draft.started = false; }
        return this.save(state);
      }
      case "draftFirst": {
        if (!isAdmin) return;
        if (data.team !== "A" && data.team !== "B") return;
        state.draft.first = data.team;
        return this.save(state);
      }
      case "draftStart": {
        // Commissioner begins the draft: everyone except the two captains goes back into the pool,
        // and the first team is on the clock.
        if (!isAdmin) return;
        if (state.teamMode !== "draft") return;
        if (!state.captains.A || !state.captains.B) return;
        for (const p of state.roster) { if (p.id !== state.captains.A && p.id !== state.captains.B) p.team = null; }
        state.draft.started = true;
        state.draft.turn = state.draft.first;
        return this.save(state);
      }
      case "draftReset": {
        if (!isAdmin) return;
        for (const p of state.roster) { if (p.id !== state.captains.A && p.id !== state.captains.B) p.team = null; }
        state.draft.started = false;
        state.draft.turn = null;
        return this.save(state);
      }
      case "draftPick": {
        // The heart of the three-tier rule: a pick lands only if it's a live draft, it's that team's
        // turn, and the sender is either the commissioner or THAT team's captain.
        if (state.teamMode !== "draft" || !state.draft.turn) return;
        const side = state.draft.turn;
        if (!isAdmin && !captainOf(side)) return;
        const p = state.roster.find((r) => r.id === String(data.playerId));
        if (!p || p.team) return; // must be an unassigned player
        p.team = side;
        const remaining = pool();
        state.draft.turn = remaining.length ? (side === "A" ? "B" : "A") : null; // straight alternating
        return this.save(state);
      }
      case "sessionAdd": {
        if (!isAdmin) return;
        if (state.finalizedAt) return deny("sessionAdd", FINAL_MSG);
        state.sessions.push({ id: rid(), name: String(data.name || "Session").slice(0, 40), format: String(data.format || "fourball"), order: state.sessions.length });
        return this.save(state);
      }
      case "sessionStart": {
        // Commissioner starts (publishes) a session: its pairings are announced as live on every board.
        if (!isAdmin) return;
        const sess = state.sessions.find((x) => x.id === data.id); if (!sess) return;
        if (data.undo === true) { if (!sessionHasScore(state, sess.id)) delete sess.startedAt; }
        else if (!sess.startedAt) sess.startedAt = Date.now();
        return this.save(state);
      }
      case "cupFinalize": {
        // Lock results. Allowed once every match is scored to a result OR when the commissioner gives a
        // reason (e.g. rain-shortened). Reopen clears it (both audited).
        if (!isAdmin) return deny("cupFinalize", COMMISH_ONLY_MSG);
        const reason = String(data.reason || "").trim().slice(0, 140);
        if (data.reopen === true) { if (state.finalizedAt) { state.officialAt ||= state.finalizedAt; const { audit: _a, ...was } = state as any; if (!this.gone) await keepResult(this.ctx.storage, "cup", state.finalizedAt, was, actorId || "commissioner", reason); } state.finalizedAt = null; delete (state as any).unfinished; } // CUP9: the stopped-match decision is re-made at the next finalize
        else { if (!state.matches.length) return deny("cupFinalize", "There are no matches to finalize."); if (state.matches.some((m: any) => hcpWaiting(state, m).length && matchResultFor(state, m).holesPlayed > 0 && !m.concede)) return deny("cupFinalize", "A match is waiting for a golfer's handicap. Set it, or choose Play at 0, under Players & teams."); state.finalizedAt = Date.now(); state.officialAt ||= state.finalizedAt; const pol = cupStopPolicy(state, data.unfinished); if (pol) (state as any).unfinished = pol; } // CUP9
        state.audit = [...(state.audit || []), { ts: Date.now(), matchId: "", slot: data.reopen ? "reopen" : "finalize", hole: -1, from: null, to: null, reason }].slice(-60);
        return this.save(state);
      }
      case "sessionRemove": {
        if (!isAdmin) return;
        if (sessionHasScore(state, data.id)) return; // don't delete a session that's been played
        state.sessions = state.sessions.filter((s) => s.id !== data.id);
        state.matches = state.matches.filter((mt) => mt.sessionId !== data.id);
        return this.save(state);
      }
      case "matchAdd": {
        if (!isAdmin) return;
        if (state.finalizedAt) return deny("matchAdd", FINAL_MSG);
        const sess = state.sessions.find((s) => s.id === data.sessionId); if (!sess) return;
        // Pairing validation: real roster ids, nobody on both sides, no blanks.
        const clean = (arr: any) => (Array.isArray(arr) ? arr.slice(0, 2).map(String).filter((id: string) => state.roster.some((r) => r.id === id)) : []);
        const sideA = clean(data.sideA), sideB = clean(data.sideB);
        if (!sideA.length || !sideB.length || sideA.some((id: string) => sideB.includes(id)) || new Set(sideA).size !== sideA.length || new Set(sideB).size !== sideB.length) return deny("matchAdd", "Pick a golfer for each side (nobody on both sides).");
        // WS-B: a golfer plays one match per session.
        const booked = new Set(state.matches.filter((m) => m.sessionId === sess.id).flatMap((m) => [...m.sideA, ...m.sideB]));
        if ([...sideA, ...sideB].some((id: string) => booked.has(id))) return deny("matchAdd", "That golfer already has a match in this session.");
        state.matches.push({ id: rid(), sessionId: data.sessionId, format: sess.format, sideA, sideB, scores: {} });
        return this.save(state);
      }
      case "matchRemove": { if (!isAdmin) return; const target = state.matches.find((x) => x.id === data.id); if (target && matchHasScore(target)) return; state.matches = state.matches.filter((mt) => mt.id !== data.id); return this.save(state); }
      case "inviteGet":
      case "inviteReset": {
        // R-SHARED-2 — the commissioner's reusable invite (link / text / email / QR all carry it).
        // inviteGet returns the current one, minting it on first use; inviteReset replaces it, which
        // revokes every link and QR already sent. Delivered ONLY to the commissioner's own socket.
        if (!isAdmin) return deny(data.type, COMMISH_ONLY_MSG);
        let inv = await this.ctx.storage.get<CupInvite>("invite");
        if (!inv || data.type === "inviteReset") { inv = newInvite(); await this.ctx.storage.put("invite", inv); }
        try { ws.send(JSON.stringify({ type: "invite", token: inv.token, createdAt: inv.createdAt, reqId: data.reqId || null })); } catch { /* */ }
        return;
      }
      case "join": {
        // A golfer registers themselves (team unset) and is bound a private token on first bind,
        // delivered only to this socket. A NEW roster seat requires the commissioner's invite (or the
        // commissioner's own token — e.g. the commissioner playing). The Cup code alone is view-only.
        // Account seats join through the authenticated HTTP route; here an "acct_…" id is refused
        // unless the sender already holds that seat's credential (a profile edit) or is the commissioner.
        const id = String(data.id || "").slice(0, 24);
        const name = String(data.name || "").trim().slice(0, 40);
        if (!id || !name) return;
        const existing = state.roster.find((r) => r.id === id);
        const jdeny = (status: number, error: string, reason?: string) => { try { ws.send(JSON.stringify({ type: "joindenied", status, error, reason: reason || null })); } catch { /* */ } };
        if (isAcctId(id) && !(existing && (actorId === id || isAdmin))) return jdeny(401, ACCOUNT_SEAT_MSG, "account-auth");
        if (!isAcctId(id) && !GUEST_ID_RE.test(id)) return jdeny(400, "That join request wasn't valid.", "bad-id");
        // Integrity 2: an id that still appears in a match or as a captain belonged to a golfer who was removed from
        // the roster. The shared invite must never let someone re-create that seat and inherit its match slot.
        if (!existing && !isAdmin && ((state.matches || []).some((mt) => mt.sideA.includes(id) || mt.sideB.includes(id)) || state.captains.A === id || state.captains.B === id)) return jdeny(409, "That join request wasn't valid.", "seat-retired");
        // P10-A2: a golfer adds THEMSELVES only with a GS2 account (the authenticated /account route). The shared invite
        // no longer mints guest seats; the commissioner can still seat a golfer, and existing seats are untouched.
        if (!existing && fs8.staff) return jdeny(403, STAFF_NO_SEAT, "staff-context"); // P15-E
        if (!existing && !isAdmin && !isAcctId(id)) return jdeny(401, "Sign in to your GS2 account to join this Cup.", "account-required");
        if (!existing && !isAdmin) {
          const inv = await this.ctx.storage.get<CupInvite>("invite");
          if (!data.invite) return jdeny(403, INVITE_ONLY_MSG);
          if (!inv || !sameSecret(String(data.invite), inv.token)) return jdeny(403, INVITE_BAD_MSG);
          if (state.roster.length >= 64) return jdeny(409, "This Cup's roster is full.");
        }
        if (!existing && state.finalizedAt) return jdeny(409, FINAL_MSG, "finalized");
        const nonce = typeof data.nonce === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(data.nonce) ? data.nonce : "";
        if (existing) {
          // An existing player's name/handicap may only be changed by that verified player or the
          // commissioner — a handicap edit alters match results, so a spoofed join must not apply it.
          const owner = actorId === id;
          if (owner || isAdmin) { existing.name = name; if (Number.isFinite(data.hcp)) { existing.hcp = Math.round(data.hcp); setIndex(existing, data.hcp); } await this.save(state); } // CUP9 exact index
          // Idempotent retry: the device that joined (proven by its private join nonce) gets its credential
          // again if the first "youare" was lost. Anyone else gets nothing.
          if (!owner && tokens[id] && nonce) {
            const nn = await joinNonces();
            if (nn[id] && sameSecret(nonce, nn[id])) return youare(id);
          }
          return;
        }
        state.roster.push({ id, name, hcp: Number.isFinite(data.hcp) ? Math.round(data.hcp) : 0, ...noHcp(data.hcp), team: null });
        setIndex(state.roster[state.roster.length - 1], data.hcp); // CUP9
        // Persist the seat, its credential and the retry nonce together, THEN acknowledge (youare).
        let bound = false;
        if (!isAcctId(id) && shouldIssueToken(tokens, id)) { tokens[id] = mintToken(); bound = true; }
        const writes: Record<string, unknown> = { state, playerTokens: tokens };
        if (bound && nonce) { const nn = await joinNonces(); nn[id] = nonce; writes.joinNonces = nn; }
        await this.keep(writes);
        if (bound) youare(id);
        this.broadcast({ type: "state", state });
        return;
      }
      case "claim": {
        // A returning device reclaims its credential. A bare roster id proves nothing, so a claim needs
        // one of: the private join nonce this device was given at join (idempotent retry), or a one-time
        // seat code from the commissioner (recovery — rotates the credential, cutting off the lost device).
        // Account seats re-bind only through the authenticated HTTP route.
        const id = String(data.id || "");
        if (!id || !state.roster.find((r) => r.id === id)) return;
        const cdeny = (reason: string) => { try { ws.send(JSON.stringify({ type: "claimdenied", id, reason, error: reason === "account-auth" ? ACCOUNT_SEAT_MSG : reason === "seat-code-expired" ? "This recovery link has expired. Ask the commissioner for a new one." : SEAT_TAKEN_MSG })); } catch { /* */ } };
        if (isAcctId(id)) return cdeny("account-auth");
        if (actorId === id) return youare(id); // already proven by its own token
        if (typeof data.seatCode === "string" && data.seatCode) {
          const sc = await seatCodes();
          if (!sc[id] || !sameSecret(data.seatCode, sc[id].code)) return cdeny("bad-seat-code");
          // (CUP_SEAT_TTL_MS: test seam that may only SHORTEN the lifetime; never set in production.)
          const ttl = Math.min(SEAT_CODE_TTL, Number(this.env?.CUP_SEAT_TTL_MS) || SEAT_CODE_TTL);
          if (Date.now() - (sc[id].createdAt || 0) > ttl) { delete sc[id]; await this.ctx.storage.put("seatCodes", sc); return cdeny("seat-code-expired"); }
          delete sc[id];
          tokens[id] = mintToken(); // rotate: the lost device's credential stops working
          const nn = await joinNonces(); delete nn[id];
          await this.ctx.storage.put({ playerTokens: tokens, seatCodes: sc, joinNonces: nn });
          youare(id);
          this.broadcast({ type: "seatsChanged" }); // no data — an open commissioner seat list re-asks
          return;
        }
        if (typeof data.nonce === "string" && data.nonce && tokens[id]) {
          const nn = await joinNonces();
          if (nn[id] && sameSecret(data.nonce, nn[id])) return youare(id);
        }
        return cdeny(tokens[id] ? "seat-bound" : "seat-code-required");
      }
      case "seatCode": {
        // Commissioner issues a one-time recovery code for a GUEST seat (account golfers recover by
        // signing in). Delivered only to the commissioner's socket; never in broadcast state.
        if (!isAdmin) return deny("seatCode", COMMISH_ONLY_MSG);
        const id = String(data.id || "");
        if (!state.roster.find((r) => r.id === id)) return deny("seatCode", "That golfer isn't on the roster.");
        if (isAcctId(id)) return deny("seatCode", "Account golfers recover by signing in to their account on the new device.");
        const sc = await seatCodes();
        sc[id] = { code: mintToken().replace(/-/g, ""), createdAt: Date.now() };
        await this.ctx.storage.put("seatCodes", sc);
        try { ws.send(JSON.stringify({ type: "seatCode", id, code: sc[id].code, reqId: data.reqId || null })); } catch { /* */ }
        return;
      }
      case "seatRotate": {
        // WS-B — the commissioner's ONE recovery action for a seat (lost / stolen / new phone, or a guest who
        // was added from the app and has never opened the Cup):
        //   • guest seat — mints a NEW one-time recovery code (72 h, single use) that REPLACES any earlier code
        //     (the old link is dead at once) and rotates the seat's credential NOW, so a lost device is cut off
        //     immediately rather than at redemption. The code goes to this commissioner socket only, once; it is
        //     never in state and never re-readable (seatList reports only whether one is pending + its expiry).
        //   • account seat — rotates the credential (lost device cut off); the golfer signs in on the new device
        //     (authenticated /acct bind) and receives the new one. No code: the account IS the recovery path.
        // The commissioner never receives a scoring credential.
        if (!isAdmin) return deny("seatRotate", COMMISH_ONLY_MSG);
        const id = String(data.id || "");
        if (!state.roster.find((r) => r.id === id)) return deny("seatRotate", "That golfer isn't on the roster.");
        const wasLinked = !!tokens[id];
        if (isAcctId(id)) {
          if (wasLinked) { tokens[id] = mintToken(); await this.ctx.storage.put("playerTokens", tokens); }
          try { ws.send(JSON.stringify({ type: "seatRotated", id, kind: "account", wasLinked, reqId: data.reqId || null })); } catch { /* */ }
          this.broadcast({ type: "seatsChanged" });
          return;
        }
        const sc = await seatCodes(); const nn = await joinNonces();
        const createdAt = Date.now();
        sc[id] = { code: mintToken().replace(/-/g, ""), createdAt };
        delete nn[id]; // the old device's retry nonce can't re-fetch anything either
        if (wasLinked) tokens[id] = mintToken();
        await this.ctx.storage.put({ playerTokens: tokens, seatCodes: sc, joinNonces: nn });
        const ttl = Math.min(SEAT_CODE_TTL, Number(this.env?.CUP_SEAT_TTL_MS) || SEAT_CODE_TTL);
        try { ws.send(JSON.stringify({ type: "seatRotated", id, kind: "guest", wasLinked, code: sc[id].code, expiresAt: createdAt + ttl, reqId: data.reqId || null })); } catch { /* */ }
        this.broadcast({ type: "seatsChanged" });
        return;
      }
      case "seatList": {
        // WS-B — commissioner-only seat overview: is each seat linked to a device, and is a recovery code
        // outstanding (with its expiry)? Never a credential, nonce or code.
        if (!isAdmin) return deny("seatList", COMMISH_ONLY_MSG);
        const sc = await seatCodes();
        const ttl = Math.min(SEAT_CODE_TTL, Number(this.env?.CUP_SEAT_TTL_MS) || SEAT_CODE_TTL);
        const now = Date.now();
        const seats: Record<string, { linked: boolean; account: boolean; codeExpiresAt: number | null }> = {};
        for (const p of state.roster) {
          const c = sc[p.id]; const exp = c ? (c.createdAt || 0) + ttl : 0;
          seats[p.id] = { linked: !!tokens[p.id], account: isAcctId(p.id), codeExpiresAt: c && exp > now ? exp : null };
        }
        try { ws.send(JSON.stringify({ type: "seats", seats, reqId: data.reqId || null })); } catch { /* */ }
        return;
      }
      case "chat": {
        // WS-B: the sender is proven (seat credential or commissioner token) and the name is taken from the
        // roster — a client-supplied name proves nothing, so nobody can post as someone else.
        const text = String(data.text || "").trim().slice(0, 280);
        if (!text) return;
        const who = actorId ? state.roster.find((r) => r.id === actorId) : null;
        if (!who && !isAdmin) return deny("chat", "Join the Cup to chat.");
        const name = who ? who.name.slice(0, 24) : "Commissioner";
        state.chat = [...(state.chat || []), { id: rid(), name, by: who ? who.id : "commissioner", text, ts: Date.now() }].slice(-100);
        return this.save(state);
      }
      case "concedeHole":
      case "concedeMatch": { // CUP9 — Rules of Golf 3.2a: a side concedes a hole or the match (audited; see worker/cup9.ts)
        const out = cupConcede(state, data, { isAdmin, actorId, now: Date.now(), snapOf: (sid: string) => sessionCourse(state, sid) });
        if (!out.ok) { try { ws.send(JSON.stringify({ type: "ack", reqId: data.reqId || null, ok: false, reason: out.reason, error: out.error })); } catch { /* */ } return; }
        await this.save(state);
        try { ws.send(JSON.stringify({ type: "ack", reqId: data.reqId || null, ok: true })); } catch { /* */ }
        return;
      }
      case "score":
      case "stat": {
        // Private accept/reject acknowledgment (separate from broadcast state) so the client can show
        // a real pending/saved/failed state and retry safely by request id (== opId for outbox ops).
        const reqId = data.reqId ?? data.opId;
        const isStat = data.type === "stat";
        const nack = (reason: string, detail?: Record<string, unknown>) => { if (reqId) { try { ws.send(JSON.stringify({ type: "ack", reqId, opId: data.opId || undefined, ok: false, reason, ...(detail ? { detail } : {}) })); } catch { /* */ } } };
        const okAck = (extra: Record<string, unknown> = {}) => { if (reqId) { try { ws.send(JSON.stringify({ type: "ack", reqId, opId: data.opId || undefined, ok: true, ...extra })); } catch { /* */ } } };
        const opId = typeof data.opId === "string" && data.opId.length <= 240 ? data.opId : "";
        const scorer = typeof data.scorer === "string" ? data.scorer.slice(0, 80) : "";
        const author = `${isAdmin ? "adm" : actorId || "-"}:${scorer}`;
        if (isStat && !state.statsOn) return nack("stats-off");
        if (isStat && state.finalizedAt && !isAdmin) return nack("finalized");
        const mt = state.matches.find((x) => x.id === data.matchId); if (!mt) return nack("no-match");
        const sess = state.sessions.find((s) => s.id === mt.sessionId);
        const n = holeCountForSession(state, mt.sessionId);
        const hole = Number(data.hole);
        const participant = !!actorId && (mt.sideA.includes(actorId) || mt.sideB.includes(actorId));
        const reason = String(data.reason || "").trim().slice(0, 140);
        // P0-CUP — a clearer refusal for a pending op whose seat was retired or whose credential was rotated (the
        // client keeps it, recoverable). `data.seat` only picks the message; authorization is unchanged.
        const authFail = (): string => {
          if (isAdmin) return "not-authorized";
          const seat = typeof data.seat === "string" ? data.seat.slice(0, 40) : "";
          if (actorId) return state.roster.some((r) => r.id === actorId) ? "not-authorized" : "seat-retired";
          if (data.ptoken) return seat && !state.roster.some((r) => r.id === seat) ? "seat-retired" : "credential-revoked";
          return "not-authorized";
        };
        let ck: string;
        if (!isStat) {
          // Only a player in this match (or the commissioner) may enter/edit its scores.
          if (!canScore(mt)) return nack(authFail());
          const slot = String(data.slot || "");
          if (!slot) return nack("bad-slot");
          // Slot legality (the DO is the gate): team-ball formats score by side (A/B); per-player
          // formats by a player id that actually plays in this match. Anything else is rejected.
          const teamBall = mt.format === "foursomes" || mt.format === "scramble";
          const legalSlot = teamBall ? (slot === "A" || slot === "B") : (mt.sideA.includes(slot) || mt.sideB.includes(slot));
          if (!legalSlot) return nack("bad-slot");
          ck = `s|${mt.id}|${slot}|${hole}`;
        } else {
          // Individual stats apply only to per-player formats (a team ball is never attributed to one golfer).
          if (mt.format !== "singles" && mt.format !== "fourball") return nack("format-na");
          const playerId = String(data.playerId || "");
          if (!(mt.sideA.includes(playerId) || mt.sideB.includes(playerId))) return nack("bad-player");
          if (data.key !== "fir" && data.key !== "putts") return nack("bad-key");
          // A1 — permission to enter another golfer's SCORE never grants permission to change their individual
          // STATISTICS. Personal mode (default): only the golfer (or the commissioner). Group mode (an explicit
          // commissioner opt-in): a match participant may record a teammate/opponent's stat only while it is
          // unrecorded or was recorded by that same participant — never change or clear a value the golfer (or
          // the commissioner) recorded.
          const group = state.statEntryMode === "group";
          const own = !!actorId && actorId === playerId;
          // [COMMISH] O5-04: organizing the event is not authority over a golfer's statistics. Commissioner rights cover
          // another golfer's stat ONLY as an audited correction of a finalized Cup; during play a commissioner is held
          // to the same rule as any golfer (own stats; group mode: a participant's unrecorded/own entries).
          const statAdmin = isAdmin && !!state.finalizedAt;
          if (!statAdmin && !own) {
            if (!group || !participant) return nack(authFail());
            const cur = mt.stats?.[playerId]?.[hole] as any;
            const has = data.key === "fir" ? cur?.fir != null : cur?.putts != null;
            const by = mt.statBy?.[playerId]?.[hole]?.[data.key as "putts" | "fir"];
            if (has && by !== actorId) return nack("stat-owner");
          }
          ck = `t|${mt.id}|${playerId}|${hole}|${data.key}`;
        }
        if (!Number.isInteger(hole) || hole < 0 || hole >= n) return nack("bad-hole");
        // Idempotent replay: an op already applied is acknowledged again, never applied twice.
        const ops = opId ? ((await this.ctx.storage.get<OpLedger>("cupOps")) || {}) : null;
        if (ops && opId && ops[opId]) {
          if (ops[opId].ck !== ck || ops[opId].a !== author) return nack("opid-mismatch");
          return okAck({ dup: true });
        }
        // Stale-scorecard guard: an updated client sends the course snapshot id it is scoring
        // against. If the commissioner swapped the course underneath them, reject the write.
        if (data.expectedCourseId != null) {
          const effId = sess && sess.courseId ? sess.courseId : state.defaultCourseId;
          if (String(data.expectedCourseId) !== String(effId || "")) return nack("stale-course");
        }
        // Finalized Cup: players are locked out; the commissioner may correct with a stated reason (scores AND stats).
        if (state.finalizedAt && !isAdmin) return nack("finalized");
        if (state.finalizedAt && !reason) return nack("reason-required");
        const recordOp = (writes: Record<string, unknown>) => {
          if (ops && opId) { ops[opId] = { ck, a: author, ts: Date.now() }; pruneOps(ops); writes.cupOps = ops; }
        };
        // P0-CUP — durable per-cell revision gate (see CellRev).
        const rk = "crev:" + mt.id;
        const rshard = (await this.ctx.storage.get<CellRev>(rk)) || {};
        const cmeta = rshard[ck] || { r: 0, a: "", q: -1 };
        const hasBasis = Number.isInteger(data.basis) && data.basis >= 0 && data.basis <= 1e9;
        const seqN = Number.isInteger(data.seq) && data.seq >= 0 && data.seq <= 1e7 ? (data.seq as number) : null;
        // CUP3 — protocol upgrade: once a cell has a protected revision (a crev entry), a write WITHOUT `basis` (an
        // older client) can't prove it saw that revision, so it is refused "upgrade-required" (nothing written; the
        // client keeps its op and the updated app replays it WITH a basis through the gate below). A first write to
        // a cell (no crev yet) from an older client is still accepted.
        if (!hasBasis && rshard[ck]) return nack("upgrade-required", { rev: rshard[ck].r });
        const stale = hasBasis && !(data.basis >= cmeta.r || (author === cmeta.a && seqN != null && seqN > cmeta.q));
        const bumpRev = (writes: Record<string, unknown>) => {
          mt.rev = (mt.rev || 0) + 1;
          rshard[ck] = { r: mt.rev, a: author, q: seqN ?? -1 };
          writes[rk] = rshard;
        };
        // A stale op: equal value -> acknowledged without a write; otherwise refused with the stored value.
        const staleOutcome = async (same: boolean, cur: unknown) => {
          if (same) {
            const w: Record<string, unknown> = {}; recordOp(w); if (Object.keys(w).length) await this.ctx.storage.put(w);
            return okAck({ same: true, rev: cmeta.r });
          }
          if (reqId) { try { ws.send(JSON.stringify({ type: "ack", reqId, opId: data.opId || undefined, ok: false, reason: "superseded", cur: cur ?? null, rev: cmeta.r })); } catch { /* */ } }
        };

        if (!isStat) {
          const slot = String(data.slot || "");
          // A score is either an explicit clear (null) or a finite integer in range — reject anything
          // malformed rather than coercing it (which could store NaN or an unintended value).
          const v = data.value;
          if (v != null && !Number.isFinite(v)) return nack("bad-value");
          const val = v == null ? null : Math.max(1, Math.min(20, Math.round(v)));
          const prev = mt.scores[slot]?.[hole] ?? null;
          if (stale) return staleOutcome(prev === val, prev);
          // WS-SV — strokes may not go below the golfer's recorded putts (commissioner corrections included):
          // refused with both values so the editor offers the fix; the putts are never erased to make it fit.
          const svP = (mt.stats as any)?.[slot]?.[hole]?.putts;
          if (val != null && svP != null && val < Number(svP)) return nack("strokes-below-putts", { strokes: val, putts: Number(svP) });
          if (!mt.scores[slot]) mt.scores[slot] = new Array(n).fill(null);
          mt.scores[slot][hole] = val;
          // Audit trail: any commissioner change to a score someone else entered (not their own match),
          // and every change after finalize, is recorded in the public Cup state.
          if (prev !== val && (state.finalizedAt || (isAdmin && !participant && prev != null))) {
            state.audit = [...(state.audit || []), { ts: Date.now(), matchId: mt.id, slot, hole, from: prev, to: val, reason: reason || "Commissioner correction" }].slice(-60);
          }
          // The first accepted non-null score freezes every result-affecting input so later edits can't
          // rewrite history. Session-level: course + handicap method + scoring type. Match-level: the
          // effective playing handicaps. All resolved from these frozen values thereafter.
          if (val != null && sess && !sess.courseLockedAt) {
            if (!sess.courseId) sess.courseId = state.defaultCourseId || null;
            sess.courseLockedAt = Date.now();
            sess.lockedMethod = state.method;
            sess.lockedScoring = state.scoring;
          }
          if (val != null && !mt.lockedHcps) lockMatchHcps(state, mt, sessionCourse(state, mt.sessionId)); // CUP9: versioned WHS calc, frozen per match
          const writes: Record<string, unknown> = { state };
          recordOp(writes); bumpRev(writes);
          await this.keep(writes);
          this.broadcast({ type: "state", state });
          okAck({ rev: mt.rev });
          if (val != null) await this.cupProg(mt, hole).catch(() => {}); // [F2 cup-pace]
          return;
        }

        // ---- statistic (optional putts/fairway — never affects match results or marks a hole complete) ----
        const playerId = String(data.playerId || "");
        // Stats attach to a locked course only — a gross score must establish the hole first, so a
        // pre-score course change can't strand stats on the wrong course.
        if (!sess || !sess.courseLockedAt) return nack("score-first");
        const snap = sessionCourse(state, mt.sessionId);
        const par = snap?.holes?.[hole]?.par;
        if (!mt.stats) mt.stats = {};
        if (!mt.stats[playerId]) mt.stats[playerId] = {};
        const before = { ...(mt.stats[playerId][hole] || {}) } as any;
        const cell = { ...before } as any;
        if (data.key === "fir") {
          if (par != null && par <= 3) return nack("par3-fir-na"); // fairway not applicable on a par 3
          // OWNER-3 — true | false | "L" | "R" | null; the miss side is stored additively as fwMiss.
          if (validFirWire(data.value)) applyFirWire(cell, data.value);
          else return nack("bad-value");
        } else {
          if (data.value === null) delete cell.putts;
          else {
            const p = Number(data.value); if (!Number.isInteger(p) || p < 0 || p > 20) return nack("bad-value");
            // A1 — putts can never exceed the hole's recorded strokes (unknown strokes: no constraint).
            const strokes = mt.scores[playerId]?.[hole];
            if (strokes != null && p > strokes) return nack("putts-exceed", { strokes, putts: p });
            cell.putts = p;
          }
        }
        if (stale) {
          const fv = (c: any) => data.key === "fir" ? (c.fir == null ? null : c.fir === true ? "hit" : c.fwMiss ? "miss " + c.fwMiss : "miss") : (c.putts ?? null);
          return staleOutcome(fv(before) === fv(cell), data.key === "fir" ? (before.fir == null ? null : before.fir === true ? true : before.fwMiss || false) : (before.putts ?? null));
        }
        if (Object.keys(cell).length) mt.stats[playerId][hole] = cell; else delete mt.stats[playerId][hole];
        // Provenance (who recorded this field) — backs the group-mode rule above.
        const k = data.key as "putts" | "fir";
        const cleared = k === "fir" ? cell.fir == null : cell.putts == null;
        if (!mt.statBy) mt.statBy = {};
        if (!mt.statBy[playerId]) mt.statBy[playerId] = {};
        const byCell = { ...(mt.statBy[playerId][hole] || {}) };
        if (cleared) delete byCell[k]; else byCell[k] = isAdmin && !(actorId && actorId === playerId) && state.finalizedAt ? "commissioner" : actorId; // [COMMISH]
        if (Object.keys(byCell).length) mt.statBy[playerId][hole] = byCell; else delete mt.statBy[playerId][hole];
        // Audit: every statistic change after finalize (reason required above), and any commissioner change
        // to a statistic someone else recorded.
        const fromV = k === "fir" ? (before.fir == null ? null : before.fir === true ? "hit" : before.fwMiss ? "miss " + before.fwMiss : "miss") : (before.putts ?? null);
        const toV = k === "fir" ? (cell.fir == null ? null : cell.fir === true ? "hit" : cell.fwMiss ? "miss " + cell.fwMiss : "miss") : (cell.putts ?? null);
        if (fromV !== toV && (state.finalizedAt || (isAdmin && !participant && fromV != null))) {
          state.audit = [...(state.audit || []), { ts: Date.now(), matchId: mt.id, slot: playerId, hole, from: fromV, to: toV, reason: reason || "Commissioner correction", key: k }].slice(-60);
        }
        const writes: Record<string, unknown> = { state };
        recordOp(writes); bumpRev(writes);
        await this.keep(writes);
        this.broadcast({ type: "state", state });
        okAck({ rev: mt.rev });
        return;
      }
    }
  }

  // GAP-4a — is this a test-club Cup? Owner marker and environment are written once at creation (Worker-set).
  _sbx: boolean | null = null;
  async sbxCup(): Promise<boolean> {
    if (this._sbx !== null) return this._sbx;
    const env = await this.ctx.storage.get("cupEnv"); if (env === undefined && !(await this.ctx.storage.get("state"))) return false; // not created yet: decide later
    const o = normOwner(await this.ctx.storage.get("owner"));
    return (this._sbx = env === "test" && o.kind === "facility" && o.facilityId === SANDBOX_ORG_ID);
  }
  async sbxResend(ws: WebSocket, att: any, obj: any) {
    let okNow = false; try { okNow = await sandboxEligibleId(this.env as any, att.sbxA); } catch { okNow = false; }
    if (!okNow) { try { ws.send(JSON.stringify({ type: "sbxDenied" })); ws.close(4403, "sandbox-auth"); } catch { /* */ } return; }
    try { ws.serializeAttachment({ ...att, sbxAt: Date.now() }); } catch { /* */ }
    try { ws.send(JSON.stringify(obj && obj.type === "state" && obj.state && !att.cupStaff ? { ...obj, state: publicCup(obj.state) } : obj)); } catch { /* */ }
  }

  broadcast(obj: any) {
    const msg = JSON.stringify(obj);
    // CUP9 — state frames: the allowlisted public shape for every socket that has not proved commissioner/staff authority.
    let pub: string | null = null;
    for (const ws of this.ctx.getWebSockets()) {
      let out = msg;
      if (this._sbx) { // GAP-4a: a test-club Cup tells only proved testers; a proof older than a minute is re-asked first
        let sa: any = null; try { sa = ws.deserializeAttachment(); } catch { /* */ }
        if (!(sa && typeof sa.sbxA === "string" && sa.sbxA)) continue;
        if (Date.now() - (Number(sa.sbxAt) || 0) > SBX_RECHECK_MS) { void this.sbxResend(ws, sa, obj); continue; }
      }
      if (obj && obj.type === "state" && obj.state) {
        let att: any = null; try { att = ws.deserializeAttachment(); } catch { /* */ }
        if (!(att && att.cupStaff)) out = pub ??= JSON.stringify({ ...obj, state: publicCup(obj.state) });
      }
      try { ws.send(out); } catch { /* dropped */ }
    }
  }
}
