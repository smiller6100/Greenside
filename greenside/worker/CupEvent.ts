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
import {
  isCommissioner, resolveActor, canScoreMatch, shouldIssueToken, mintToken,
  holesSig, snapshotToLegacy, newCourseId, makeSnapshot,
  type CourseSnapshot,
} from "./competition";

interface Env { CUP_EVENT: DurableObjectNamespace; }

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
  schemaVersion?: number;
  course: any | null;                          // legacy mirror of the default course (old clients read this)
  courses?: Record<string, CupCourseSnapshot>; // per-Cup course registry (immutable snapshots)
  defaultCourseId?: string | null;             // the course a session uses unless it sets its own
  statsOn?: boolean;                           // commissioner opt-in: track putts & fairways
  statEntryMode?: "personal" | "group";        // who may record a player's stats (default personal)
  teams: { A: { name: string; color: string }; B: { name: string; color: string } };
  roster: { id: string; name: string; hcp: number; team: Side | null }[];
  captains: { A: string | null; B: string | null }; // roster ids
  teamMode: "assign" | "draft"; // how players reach a team
  draft: { first: Side; turn: Side | null; started: boolean };
  sessions: { id: string; name: string; format: string; order: number; courseId?: string | null; courseLockedAt?: number; lockedMethod?: "low" | "full" | "gross"; lockedScoring?: "match" | "nassau"; frozenLegacy?: boolean }[];
  matches: { id: string; sessionId: string; format: string; sideA: string[]; sideB: string[]; scores: Record<string, (number | null)[]>; stats?: Record<string, Record<number, { fir?: boolean | null; putts?: number | null }>>; lockedHcps?: Record<string, number>; frozenLegacy?: boolean }[];
  chat?: { id: string; name: string; text: string; ts: number }[];
};

const rid = () => Math.random().toString(36).slice(2, 9);
// R-SHARED-2 invites — clear, user-facing refusals (the client shows these verbatim).
const INVITE_ONLY_MSG = "Joining this Cup is by invitation only. Ask the commissioner for an invite link.";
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

export class CupEvent implements DurableObject {
  ctx: DurableObjectState;
  env: Env;
  constructor(ctx: DurableObjectState, env: Env) { this.ctx = ctx; this.env = env; }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Only the worker's own internal call (https://do/init from /api/cup/create) may initialise a Cup;
    // a forwarded public request (e.g. POST /api/cup/init) must not create one with a preset roster.
    if (url.pathname.endsWith("/init") && request.method === "POST" && url.hostname === "do") {
      const cfg = await request.json<any>();
      const existing = await this.ctx.storage.get("state");
      if (!existing) {
        if (cfg.adminToken) await this.ctx.storage.put("adminToken", cfg.adminToken);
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
        };
        // Seed the course registry with the starting course as the Cup default.
        if (cfg.course && Array.isArray(cfg.course.holes) && cfg.course.holes.length) {
          const snap = makeSnapshot(state.courses,cfg.course);
          state.courses![snap.id] = snap;
          state.defaultCourseId = snap.id;
          state.course = snapshotToLegacy(snap);
        }
        await this.ctx.storage.put("state", state);
      }
      return Response.json({ ok: true });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const state = await this.ctx.storage.get("state");
      if (!state) return new Response("Cup not found", { status: 404 });
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      pair[1].send(JSON.stringify({ type: "state", state: normalize(state) }));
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

    if (request.method === "GET") {
      const state = await this.ctx.storage.get("state");
      return state ? Response.json(normalize(state)) : new Response("Not found", { status: 404 });
    }
    return new Response("Bad request", { status: 400 });
  }

  async save(state: CupState) { await this.ctx.storage.put("state", state); this.broadcast({ type: "state", state }); }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string") return;
    let data: any;
    try { data = JSON.parse(message); } catch { return; }
    const raw = await this.ctx.storage.get<CupState>("state");
    if (!raw) return;
    const state = normalize(raw);

    // Identity. Commissioner holds the admin token. Each player is bound a private token on join
    // (kept out of broadcast state); `actorId` is the roster id proven by that token — NOT a
    // client-supplied id. Ownership checks derive from this, so a public roster id grants nothing.
    const adminToken = await this.ctx.storage.get("adminToken");
    // Fail closed: a missing admin token must not make every sender a commissioner.
    const isAdmin = isCommissioner(adminToken, data.token);
    const tokens = (await this.ctx.storage.get<Record<string, string>>("playerTokens")) || {};
    const actorId = resolveActor(tokens, data.ptoken);
    const captainOf = (side: Side) => !!actorId && state.captains[side] === actorId;
    // Whoever is in a given match (its players) may enter/edit any score in it — "the foursome keeps
    // each other honest." The commissioner can correct any match. Everyone else is read-only.
    const canScore = (mt: any) => canScoreMatch(isAdmin, actorId, mt);
    // Trust-on-first-use: bind a private token the first time a roster id is seen, and NEVER re-issue
    // an existing one to anyone (a public roster id — account ids included — is not proof of identity).
    // Lost-token recovery is commissioner-driven (remove + rejoin). Persist before confirming.
    const issueToken = async (id: string): Promise<boolean> => {
      if (!shouldIssueToken(tokens, id)) return false;
      tokens[id] = mintToken();
      await this.ctx.storage.put("playerTokens", tokens);
      try { ws.send(JSON.stringify({ type: "youare", id, token: tokens[id] })); } catch { /* */ }
      return true;
    };

    // Players still in the pool (no team yet), used by the draft.
    const pool = () => state.roster.filter((p) => !p.team);
    // A private 403-style refusal to this socket only (WebSocket has no status line, so it rides the frame).
    const deny = (action: string, error: string) => { try { ws.send(JSON.stringify({ type: "denied", status: 403, action, error, reqId: data.reqId || null })); } catch { /* */ } };

    switch (data.type) {
      case "meta": {
        if (!isAdmin) return;
        if (typeof data.name === "string") state.name = data.name.slice(0, 60);
        if (["low", "full", "gross"].includes(data.method)) state.method = data.method;
        if (data.scoring === "match" || data.scoring === "nassau") state.scoring = data.scoring;
        if (typeof data.statsOn === "boolean") state.statsOn = data.statsOn;
        if (data.statEntryMode === "personal" || data.statEntryMode === "group") state.statEntryMode = data.statEntryMode;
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
        const snap = makeSnapshot(state.courses,c);
        state.courses![snap.id] = snap;
        if (data.setDefault || !state.defaultCourseId) { state.defaultCourseId = snap.id; state.course = snapshotToLegacy(snap); }
        if (data.sessionId) {
          const sess = state.sessions.find((s) => s.id === data.sessionId);
          if (sess && !sess.courseLockedAt) sess.courseId = snap.id;
        }
        return this.save(state);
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
        // Commissioner edit (name/hcp/team). The manual team assignment path.
        if (!isAdmin) return;
        const p = state.roster.find((r) => r.id === data.id); if (!p) return;
        if (typeof data.name === "string") p.name = data.name.slice(0, 40);
        if (Number.isFinite(data.hcp)) p.hcp = Math.round(data.hcp);
        if (data.team === "A" || data.team === "B" || data.team === null) p.team = data.team;
        return this.save(state);
      }
      case "rosterRemove": {
        if (!isAdmin) return;
        state.roster = state.roster.filter((r) => r.id !== data.id);
        if (state.captains.A === data.id) state.captains.A = null;
        if (state.captains.B === data.id) state.captains.B = null;
        // Revoke the removed player's credential so that identity can't keep scoring, and so the seat
        // can be re-bound cleanly if they rejoin (the lost-token recovery path).
        if (tokens[String(data.id)]) { delete tokens[String(data.id)]; await this.ctx.storage.put("playerTokens", tokens); }
        return this.save(state);
      }
      case "rosterAdd": {
        // R-SHARED-2 — the commissioner adds golfers from the shared Add Golfers picker. An account golfer
        // is keyed "acct_<id>" — the same id that golfer's own signed-in device uses — so when they open the
        // Cup they ARE this roster entry and claim their private token then (TOFU). NO token is issued here:
        // the commissioner's socket must never hold a player's scoring credential. Guests get a fresh id.
        // Duplicates (same account, or same guest name) are skipped; a live draft forces the pool.
        if (!isAdmin) return deny("rosterAdd", COMMISH_ONLY_MSG);
        const list = Array.isArray(data.players) ? data.players.slice(0, 24) : [];
        const draftLive = state.teamMode === "draft" && !!state.draft.turn;
        let added = 0, skipped = 0;
        for (const raw of list) {
          const name = String(raw?.name || "").trim().slice(0, 40);
          if (!name) { skipped++; continue; }
          if (state.roster.length >= 64) { skipped++; continue; }
          const acct = typeof raw.acctId === "string" && /^[A-Za-z0-9_]{1,19}$/.test(raw.acctId) ? raw.acctId : null;
          const id = acct ? "acct_" + acct : rid() + rid();
          const dupName = !acct && state.roster.some((r) => !r.id.startsWith("acct_") && r.name.trim().toLowerCase() === name.toLowerCase());
          if (state.roster.some((r) => r.id === id) || dupName) { skipped++; continue; }
          const h = Number(raw.hcp);
          const hcp = Number.isFinite(h) ? Math.max(0, Math.min(54, Math.round(h))) : 0;
          const team: Side | null = draftLive ? null : raw.team === "A" || raw.team === "B" ? raw.team : null;
          state.roster.push({ id, name, hcp, team });
          added++;
        }
        try { ws.send(JSON.stringify({ type: "rosterAdded", reqId: data.reqId || null, added, skipped })); } catch { /* */ }
        if (!added) return;
        return this.save(state);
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
        state.sessions.push({ id: rid(), name: String(data.name || "Session").slice(0, 40), format: String(data.format || "fourball"), order: state.sessions.length });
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
        const sess = state.sessions.find((s) => s.id === data.sessionId); if (!sess) return;
        state.matches.push({ id: rid(), sessionId: data.sessionId, format: sess.format, sideA: Array.isArray(data.sideA) ? data.sideA.slice(0, 2) : [], sideB: Array.isArray(data.sideB) ? data.sideB.slice(0, 2) : [], scores: {} });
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
        const id = String(data.id || "").slice(0, 24);
        const name = String(data.name || "").trim().slice(0, 40);
        if (!id || !name) return;
        const existing = state.roster.find((r) => r.id === id);
        if (!existing && !isAdmin) {
          const inv = await this.ctx.storage.get<CupInvite>("invite");
          if (!data.invite) { try { ws.send(JSON.stringify({ type: "joindenied", status: 403, error: INVITE_ONLY_MSG })); } catch { /* */ } return; }
          if (!inv || !sameSecret(String(data.invite), inv.token)) { try { ws.send(JSON.stringify({ type: "joindenied", status: 403, error: INVITE_BAD_MSG })); } catch { /* */ } return; }
          if (state.roster.length >= 64) { try { ws.send(JSON.stringify({ type: "joindenied", status: 409, error: "This Cup's roster is full." })); } catch { /* */ } return; }
        }
        if (existing) {
          // An existing player's name/handicap may only be changed by that verified player or the
          // commissioner — a handicap edit alters match results, so a spoofed join must not apply it.
          if (actorId === id || isAdmin) { existing.name = name; if (Number.isFinite(data.hcp)) existing.hcp = Math.round(data.hcp); }
        } else {
          state.roster.push({ id, name, hcp: Number.isFinite(data.hcp) ? Math.round(data.hcp) : 0, team: null });
        }
        await issueToken(id);
        return this.save(state);
      }
      case "claim": {
        // A returning device reclaims its token. First binder wins (TOFU); if already bound, it's
        // denied and the client surfaces a recovery notice (commissioner can remove + re-add).
        const id = String(data.id || "");
        if (!id || !state.roster.find((r) => r.id === id)) return;
        const issued = await issueToken(id);
        if (!issued) { try { ws.send(JSON.stringify({ type: "claimdenied", id })); } catch { /* */ } }
        return;
      }
      case "chat": {
        const text = String(data.text || "").trim().slice(0, 280);
        const name = String(data.name || "").trim().slice(0, 24) || "Guest";
        if (!text) return;
        state.chat = [...(state.chat || []), { id: rid(), name, text, ts: Date.now() }].slice(-100);
        return this.save(state);
      }
      case "score": {
        // Private accept/reject acknowledgment (separate from broadcast state) so the client can show
        // a real pending/saved/failed state and retry safely by request id.
        const reqId = data.reqId;
        const nack = (reason: string) => { if (reqId) { try { ws.send(JSON.stringify({ type: "ack", reqId, ok: false, reason })); } catch { /* */ } } };
        const mt = state.matches.find((x) => x.id === data.matchId); if (!mt) return nack("no-match");
        // Only a player in this match (or the commissioner) may enter/edit its scores.
        if (!canScore(mt)) return nack("not-authorized");
        const slot = String(data.slot || "");
        if (!slot) return nack("bad-slot");
        // Slot legality (the DO is the gate): team-ball formats score by side (A/B); per-player
        // formats by a player id that actually plays in this match. Anything else is rejected.
        const teamBall = mt.format === "foursomes" || mt.format === "scramble";
        const legalSlot = teamBall ? (slot === "A" || slot === "B") : (mt.sideA.includes(slot) || mt.sideB.includes(slot));
        if (!legalSlot) return nack("bad-slot");
        const sess = state.sessions.find((s) => s.id === mt.sessionId);
        const n = holeCountForSession(state, mt.sessionId);
        const hole = Number(data.hole);
        if (!Number.isInteger(hole) || hole < 0 || hole >= n) return nack("bad-hole");
        // Stale-scorecard guard: an updated client sends the course snapshot id it is scoring
        // against. If the commissioner swapped the course underneath them, reject the write.
        if (data.expectedCourseId != null) {
          const effId = sess && sess.courseId ? sess.courseId : state.defaultCourseId;
          if (String(data.expectedCourseId) !== String(effId || "")) return nack("stale-course");
        }
        // A score is either an explicit clear (null) or a finite integer in range — reject anything
        // malformed rather than coercing it (which could store NaN or an unintended value).
        const v = data.value;
        if (v != null && !Number.isFinite(v)) return nack("bad-value");
        const val = v == null ? null : Math.max(1, Math.min(20, Math.round(v)));
        if (!mt.scores[slot]) mt.scores[slot] = new Array(n).fill(null);
        mt.scores[slot][hole] = val;
        // The first accepted non-null score freezes every result-affecting input so later edits can't
        // rewrite history. Session-level: course + handicap method + scoring type. Match-level: the
        // effective playing handicaps. All resolved from these frozen values thereafter.
        if (val != null && sess && !sess.courseLockedAt) {
          if (!sess.courseId) sess.courseId = state.defaultCourseId || null;
          sess.courseLockedAt = Date.now();
          sess.lockedMethod = state.method;
          sess.lockedScoring = state.scoring;
        }
        if (val != null && !mt.lockedHcps) {
          mt.lockedHcps = {};
          for (const pid of [...mt.sideA, ...mt.sideB]) { const p = state.roster.find((r) => r.id === pid); mt.lockedHcps[pid] = p ? p.hcp : 0; }
        }
        await this.save(state);
        if (reqId) { try { ws.send(JSON.stringify({ type: "ack", reqId, ok: true })); } catch { /* */ } }
        return;
      }
      case "stat": {
        // Optional putts/fairway capture — never affects match results or marks a hole complete.
        const reqId = data.reqId;
        const nack = (reason: string) => { if (reqId) { try { ws.send(JSON.stringify({ type: "ack", reqId, ok: false, reason })); } catch { /* */ } } };
        if (!state.statsOn) return nack("stats-off");
        const mt = state.matches.find((x) => x.id === data.matchId); if (!mt) return nack("no-match");
        // Individual stats apply only to per-player formats.
        if (mt.format !== "singles" && mt.format !== "fourball") return nack("format-na");
        const playerId = String(data.playerId || "");
        if (!(mt.sideA.includes(playerId) || mt.sideB.includes(playerId))) return nack("bad-player");
        // Personal: only the subject may record their own stats. Group: any match participant may.
        const group = state.statEntryMode === "group";
        const allowed = isAdmin || (group ? (!!actorId && (mt.sideA.includes(actorId) || mt.sideB.includes(actorId))) : actorId === playerId);
        if (!allowed) return nack("not-authorized");
        const sess = state.sessions.find((s) => s.id === mt.sessionId);
        // Stats attach to a locked course only — a gross score must establish the hole first, so a
        // pre-score course change can't strand stats on the wrong course.
        if (!sess || !sess.courseLockedAt) return nack("score-first");
        const n = holeCountForSession(state, mt.sessionId);
        const hole = Number(data.hole);
        if (!Number.isInteger(hole) || hole < 0 || hole >= n) return nack("bad-hole");
        if (data.expectedCourseId != null) {
          const effId = sess.courseId ? sess.courseId : state.defaultCourseId;
          if (String(data.expectedCourseId) !== String(effId || "")) return nack("stale-course");
        }
        const snap = sessionCourse(state, mt.sessionId);
        const par = snap?.holes?.[hole]?.par;
        if (!mt.stats) mt.stats = {};
        if (!mt.stats[playerId]) mt.stats[playerId] = {};
        const cell = mt.stats[playerId][hole] || {};
        if (data.key === "fir") {
          if (par != null && par <= 3) return nack("par3-fir-na"); // fairway not applicable on a par 3
          if (data.value === null) delete cell.fir;
          else if (data.value === true || data.value === false) cell.fir = data.value;
          else return nack("bad-value");
        } else if (data.key === "putts") {
          if (data.value === null) delete cell.putts;
          else { const p = Number(data.value); if (!Number.isInteger(p) || p < 0 || p > 20) return nack("bad-value"); cell.putts = p; }
        } else return nack("bad-key");
        mt.stats[playerId][hole] = cell;
        await this.save(state);
        if (reqId) { try { ws.send(JSON.stringify({ type: "ack", reqId, ok: true })); } catch { /* */ } }
        return;
      }
    }
  }

  broadcast(obj: any) {
    const msg = JSON.stringify(obj);
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch { /* dropped */ } }
  }
}
