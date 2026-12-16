/// <reference types="@cloudflare/workers-types" />
// Tournaments (T0 + T1) — the AUTHORITATIVE tournament record and its operations. NO new Durable Object class
// and NO Wrangler migration: a tournament lives in the GolfRound instance of its round (idFromName(code)) — the
// same object that already holds that round's authoritative, durable, offline-safe scoring (Package B). Keeping
// the record beside the scores is what makes integrity enforceable: the scoring write path reads the tournament
// lifecycle + entry status in the SAME object, so a suspended/finalized/cancelled event or a WD/DQ golfer can
// never get a score accepted, without any cross-object race. The Organization DO holds only the index entry
// (type "tournament") + staff roles; registration reuses RegStore (capacity, waitlist, account<->slot
// ownership, hashed guest passes, check-in) in this same object.
//
// Storage (all additive):
//   KV  "tour"         Tour — config, lifecycle, entries (statuses/penalties/handicaps), tee times, frozen rules,
//                      official result snapshot. Bounded: <= 200 entries (the GolfRound roster ceiling).
//   SQL tour_audit     append-only audit trail (CREATE TABLE IF NOT EXISTS — in-DO DDL, not a migration).
//   state.tournament / state.tourStatus / state.course / state.players — the everyday round state the golfer's
//                      Round screen already renders (one scoring surface for every format).
//
// Every /tour/* path is worker-internal: the public /api/round/:code forward never reaches it. Staff mutations
// re-verify the actor's LIVE org role + index membership + env here (defence in depth beyond the Worker).

import { RegStore, sha256Hex } from "./registration.ts";
import { can, type OrgAction } from "./org.ts";
import {
  type TourStatus, type TourConfig, type TourAction, type EntryStatus, type Board,
  DEFAULT_CONFIG, cleanConfig, canTransition, TRANSITIONS, publishProblems, isScoringOpen, isOfficial, isPreStart,
  playingHandicap, flightFor, computeBoards, boardHoles, teeTimeFor,
} from "../src/lib/tournament.ts";

export interface Penalty { id: string; strokes: number; hole: number | null; reason: string; at: number; by: string }
export interface TourEntry {
  pid: string; gid: string; name: string;
  accountId: string | null;            // owner account (server-only; never in a public view)
  kind: "account" | "guest" | "staff"; // how the entry was made (guest = device-held pass; staff = organizer-added)
  hcpIndex: number | null;
  status: EntryStatus; reason?: string;
  penalties: Penalty[];
  checkedIn: boolean;
  wait: boolean;                       // waitlisted (no scoring slot until promoted)
  createdAt: number;
}
export interface Frozen {
  at: number; by: string;
  course: TourConfig["course"]; format: TourConfig["format"]; allowance: number; maxHcp: number;
  tieBreak: TourConfig["tieBreak"]; flights: TourConfig["flights"];
  method: "whs" | "index";
  players: Record<string, { hcpIndex: number | null; courseHcp: number; playingHcp: number; flight: string | null }>;
}
export interface Official { version: number; at: number; by: string; reason?: string; boards: Board[] }
export interface Tour {
  v: 1; code: string; orgId: string; env: string;
  status: TourStatus; cfg: TourConfig;
  createdAt: number; createdBy: string; rev: number;
  entries: Record<string, TourEntry>;
  teeTimes: Record<string, number | null>;
  frozen: Frozen | null;
  suspended: { at: number; by: string; reason: string } | null;
  official: Official | null;
  cancelled: { at: number; by: string; reason: string } | null;
  startedAt: number | null;
}

const H = { "cache-control": "no-store" } as const;
const J = (d: any, status = 200) => Response.json(d, { status, headers: H });
const MAX_ENTRIES = 200;
const rid = (p: string) => p + crypto.randomUUID().replace(/-/g, "").slice(0, 14);
const cleanIndex = (v: any): number | null => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) && n >= -10 && n <= 54 ? Math.round(n * 10) / 10 : null; };
const cleanName = (v: any) => String(v || "").trim().replace(/\s+/g, " ").slice(0, 40);
const cleanReason = (v: any) => String(v || "").trim().slice(0, 200);

// The scoring gate lives in ./tourGate.ts (dependency-free, statically imported by GolfRound).
export { tourScoreGate } from "./tourGate.ts";

// ---------------------------------------------------------------- engine
type GR = any; // the GolfRound instance (ctx, env, mutateState, broadcast, purgePlayer, invalidateCred, writeLegacyCell)

function auditInit(sql: SqlStorage) {
  sql.exec(`CREATE TABLE IF NOT EXISTS tour_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT, action TEXT NOT NULL, detail TEXT
  )`);
}
function audit(sql: SqlStorage, actor: string, action: string, detail: any) {
  sql.exec("INSERT INTO tour_audit (at, actor, action, detail) VALUES (?1,?2,?3,?4)", Date.now(), actor || null, action, JSON.stringify(detail ?? null).slice(0, 2000));
}
function auditList(sql: SqlStorage, limit = 200): any[] {
  return (sql.exec("SELECT id, at, actor, action, detail FROM tour_audit ORDER BY id DESC LIMIT ?1", Math.min(500, limit)).toArray() as any[])
    .map((r) => ({ id: Number(r.id), at: Number(r.at), actor: r.actor ?? null, action: String(r.action), detail: (() => { try { return JSON.parse(String(r.detail)); } catch { return null; } })() }));
}

const toStateCourse = (c: TourConfig["course"]) => (c ? c.holeNums.map((num, i) => ({ num, par: Number(c.pars?.[i]) || 4, si: Number(c.si?.[i]) || 18, yards: Number(c.yards?.[i]) || 0 })) : null);
const penaltyTotal = (e: TourEntry) => e.penalties.reduce((a, p) => a + p.strokes, 0);

function hcpFor(t: Tour, e: TourEntry): { courseHcp: number; playingHcp: number; flight: string | null } {
  const fr = t.frozen?.players[e.pid];
  if (fr) return { courseHcp: fr.courseHcp, playingHcp: fr.playingHcp, flight: fr.flight };
  const cfg = t.cfg;
  const { courseHcp, playingHcp } = playingHandicap(e.hcpIndex, cfg.course, cfg.allowance, cfg.maxHcp);
  return { courseHcp, playingHcp, flight: flightFor(cfg.flights, playingHcp) };
}

export function boardsOf(t: Tour, state: any, breakTies: boolean): Board[] {
  const course = t.frozen?.course || t.cfg.course;
  const groupOf: Record<string, string | null> = {};
  for (const p of state?.players || []) groupOf[p.id] = p.group != null ? String(p.group) : null;
  const entries = Object.values(t.entries).filter((e) => !e.wait).map((e) => {
    const h = hcpFor(t, e);
    return { pid: e.pid, name: e.name, status: e.status, playingHcp: h.playingHcp, flight: h.flight, penalty: penaltyTotal(e), group: groupOf[e.pid] ?? null };
  });
  const src = t.frozen || t.cfg;
  return computeBoards({ holes: boardHoles(course), entries, scores: state?.scores || {}, format: src.format, flights: src.flights, tieBreak: src.tieBreak, breakTies });
}

export class TourEngine {
  gr: GR; storage: DurableObjectStorage; sql: SqlStorage; store: RegStore;
  constructor(gr: GR) {
    this.gr = gr; this.storage = gr.ctx.storage; this.sql = (this.storage as any).sql;
    this.store = new RegStore(this.storage); this.store.init(); auditInit(this.sql);
  }
  async load(): Promise<Tour | null> { return (await this.storage.get<Tour>("tour")) || null; }
  async save(t: Tour) { t.rev = (t.rev || 0) + 1; await this.storage.put("tour", t); }

  // Mirror config/lifecycle/handicaps into the everyday round state so the Round screen (scorecard, live net,
  // course) shows exactly what the tournament computes. Handicaps follow the frozen basis once started.
  async syncState(t: Tour) {
    const res = await this.gr.mutateState((state: any) => {
      state.tournament = true; state.tourStatus = t.status; state.regManaged = true; state.teamMode = null;
      state.name = t.cfg.name || state.name;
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

  // Add the scoring player for an entry (idempotent). group null until pairings are drawn.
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

  // Promote waitlisted entries into freed places (strict FIFO, reusing RegStore's promotion rules).
  async promoteWaitlist(t: Tour, actor: string) {
    for (let i = 0; i < 20; i++) {
      const pr = this.store.promoteNext({ actor });
      if (!pr.promoted) break;
      const reg = this.store.getRegistration(pr.promoted); const gid = reg?.golfers?.[0]?.id; if (!gid) continue;
      const e = this.entryByGid(t, gid); if (!e) continue;
      e.wait = false;
      if (e.accountId) this.store.claimSlot(gid, e.accountId, "invite", false, Date.now());
      await this.addPlayer(t, e);
      audit(this.sql, actor, "promoted", { pid: e.pid, name: e.name });
    }
  }

  // Register one golfer through RegStore (capacity/waitlist/idempotency) and create the tournament entry.
  async register(t: Tour, o: { name: string; hcpIndex: number | null; accountId: string | null; kind: TourEntry["kind"]; opKey: string; guestToken?: string; actor: string }): Promise<{ ok: true; entry: TourEntry; replay: boolean } | { ok: false; error: string }> {
    if (Object.keys(t.entries).length >= MAX_ENTRIES) return { ok: false, error: "field-full" };
    const name = cleanName(o.name); if (name.length < 2) return { ok: false, error: "bad-name" };
    const hashes = { idemKeyHash: await sha256Hex("tour:idem:" + o.opKey), payloadHash: await sha256Hex("tour:pl:" + o.opKey), mgmtHash: await sha256Hex("tour:mg:" + o.opKey) };
    const r = this.store.walkupRegister(name, o.accountId, Date.now(), true, hashes);
    if (!r.ok) return { ok: false, error: r.error === "capacity" ? "full" : r.error };
    const existing = this.entryByGid(t, r.golferId);
    if (existing) return { ok: true, entry: existing, replay: true };
    const e: TourEntry = { pid: rid("tp_"), gid: r.golferId, name, accountId: o.accountId, kind: o.kind, hcpIndex: o.hcpIndex, status: "active", penalties: [], checkedIn: false, wait: r.status !== "registered", createdAt: Date.now() };
    if (!e.wait && o.accountId) {
      const c = this.store.claimSlot(r.golferId, o.accountId, "invite", o.kind === "staff", Date.now());
      if (!c.ok) { this.store.cancelRegistration(r.regId); return { ok: false, error: c.error }; }
    }
    if (o.guestToken) await this.store.setGuest(r.golferId, o.guestToken, Date.now());
    t.entries[e.pid] = e;
    if (t.frozen) { const h = playingHandicap(e.hcpIndex, t.frozen.course, t.frozen.allowance, t.frozen.maxHcp); t.frozen.players[e.pid] = { hcpIndex: e.hcpIndex, ...h, flight: flightFor(t.frozen.flights, h.playingHcp) }; }
    if (!e.wait) await this.addPlayer(t, e);
    audit(this.sql, o.actor, t.frozen ? "late-entry" : "registered", { pid: e.pid, name, kind: o.kind, wait: e.wait, hcpIndex: e.hcpIndex });
    return { ok: true, entry: e, replay: false };
  }

  // Draw / redraw groups from the active field (pre-start). Order: registration or handicap (low to high).
  async drawGroups(t: Tour, order: "registration" | "handicap") {
    const active = Object.values(t.entries).filter((e) => !e.wait && e.status === "active");
    if (order === "handicap") active.sort((a, b) => (hcpFor(t, a).playingHcp - hcpFor(t, b).playingHcp) || a.createdAt - b.createdAt);
    else active.sort((a, b) => a.createdAt - b.createdAt);
    const size = t.cfg.groupSize;
    const n = Math.ceil(active.length / size);
    // Balance: groups differ by at most one (no lonely final single).
    const base = Math.floor(active.length / Math.max(1, n)), extra = active.length % Math.max(1, n);
    const assign: Record<string, string> = {}; let k = 0;
    for (let g = 1; g <= n; g++) { const cnt = base + (g <= extra ? 1 : 0); for (let j = 0; j < cnt; j++) assign[active[k++].pid] = String(g); }
    t.teeTimes = {};
    for (let g = 1; g <= n; g++) t.teeTimes[String(g)] = teeTimeFor(t.cfg.startsAt, t.cfg.teeInterval, g);
    await this.gr.mutateState((state: any) => {
      for (const p of state.players || []) { if (assign[p.id]) p.group = assign[p.id]; else delete p.group; }
      state.groupStarts = {}; for (let g = 1; g <= n; g++) state.groupStarts[String(g)] = String(t.frozen?.course?.holeNums?.[0] || t.cfg.course?.holeNums?.[0] || 1);
    });
    return n;
  }
  // Any active, unplaced golfer gets a seat at start (so every golfer can score).
  async placeUngrouped(t: Tour) {
    await this.gr.mutateState((state: any) => {
      const counts: Record<string, number> = {}; let maxG = 0;
      for (const p of state.players || []) { const g = String(p.group ?? ""); if (g) { counts[g] = (counts[g] || 0) + 1; maxG = Math.max(maxG, parseInt(g) || 0); } }
      for (const p of state.players || []) {
        if (p.group != null) continue;
        const e = t.entries[p.id]; if (!e || e.status !== "active") continue;
        let target: string | null = null;
        for (let g = 1; g <= maxG; g++) if ((counts[String(g)] || 0) < t.cfg.groupSize) { target = String(g); break; }
        if (!target) { maxG++; target = String(maxG); t.teeTimes[target] = teeTimeFor(t.cfg.startsAt, t.cfg.teeInterval, maxG); }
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
    t.frozen = {
      at: Date.now(), by: actor, course: c.course ? JSON.parse(JSON.stringify(c.course)) : null, format: c.format, allowance: c.allowance, maxHcp: c.maxHcp,
      tieBreak: c.tieBreak, flights: c.flights.map((f) => ({ ...f })), method: c.course?.rating != null && c.course?.slope != null && c.course.holeNums.length === 18 ? "whs" : "index", players,
    };
  }

  async officialize(t: Tour, actor: string, reason?: string) {
    const state = await this.storage.get<any>("state");
    const version = (t.official?.version || 0) + 1;
    t.official = { version, at: Date.now(), by: actor, reason, boards: boardsOf(t, state, true) };
  }

  // Unsettled = an ACTIVE golfer whose authoritative card is not complete. Scores still queued on a device
  // (B1 outbox, not yet acknowledged) are not in the authoritative state, so they surface here as missing holes.
  async unsettled(t: Tour): Promise<{ pid: string; name: string; missing: number[] }[]> {
    const state = await this.storage.get<any>("state");
    const nums = (t.frozen?.course || t.cfg.course)?.holeNums || [];
    const out: { pid: string; name: string; missing: number[] }[] = [];
    for (const e of Object.values(t.entries)) {
      if (e.wait || e.status !== "active") continue;
      const sc = state?.scores?.[e.pid] || {};
      const missing = nums.filter((n) => !(Number(sc[n]) >= 1));
      if (missing.length) out.push({ pid: e.pid, name: e.name, missing });
    }
    return out;
  }

  // One history record per account-owned golfer (official result). The Worker writes it to the golfer's own
  // UserProfile; identity env:code:participant matches the Round screen's local record, so it appears ONCE.
  async historyRecords(t: Tour): Promise<{ accountId: string; record: any }[]> {
    if (!t.official) return [];
    const state = await this.storage.get<any>("state");
    const course = toStateCourse(t.frozen?.course || t.cfg.course) || [];
    const out: { accountId: string; record: any }[] = [];
    for (const e of Object.values(t.entries)) {
      if (!e.accountId || e.wait) continue;
      const me = (state?.players || []).find((p: any) => p.id === e.pid);
      const grp = me?.group != null ? String(me.group) : null;
      const players = (state?.players || []).filter((p: any) => p.id === e.pid || (grp && String(p.group ?? "") === grp)).map((p: any) => ({ id: p.id, name: p.name, hcp: p.hcp, hcpSet: p.hcpSet, group: p.group }));
      const scores: any = {}, stats: any = {};
      for (const p of players) { if (state?.scores?.[p.id]) scores[p.id] = state.scores[p.id]; }
      if (state?.stats?.[e.pid]) stats[e.pid] = state.stats[e.pid];
      const rows = t.official.boards.flatMap((b) => b.rows.filter((r) => r.pid === e.pid).map((r) => ({ competition: b.competition, flight: b.flight, pos: r.posLabel, toPar: r.toPar, gross: r.gross, net: r.net })));
      out.push({ accountId: e.accountId, record: {
        code: t.code, me: e.pid, participant: e.gid, source: "tournament", env: t.env === "test" ? "test" : "prod", eventId: t.code,
        rev: t.official.at, lifecycle: t.status === "corrected" ? "corrected" : "finalized", authoritative: true,
        name: t.cfg.name, courseName: t.cfg.course?.name || "", teeName: t.cfg.course?.teeName || null, course, players, scores, stats,
        formats: state?.formats, handicapMode: state?.handicapMode, teamMode: null, outing: true,
        playedAt: t.startedAt || t.cfg.startsAt || undefined, endedAt: t.official.at, savedAt: t.official.at,
        entryStatus: e.status, tournament: { name: t.cfg.name, official: true, version: t.official.version, results: rows },
        acct: e.accountId,
      } });
    }
    return out;
  }

  // ---------------------------------------------------------------- views
  publicEntry(t: Tour, e: TourEntry, state: any) {
    const p = (state?.players || []).find((x: any) => x.id === e.pid);
    const h = hcpFor(t, e);
    return { pid: e.pid, name: e.name, kind: e.kind, status: e.status, reason: e.status !== "active" ? (e.reason || null) : null, wait: e.wait, checkedIn: e.checkedIn, hcpIndex: e.hcpIndex, courseHcp: h.courseHcp, playingHcp: h.playingHcp, flight: h.flight, group: p?.group != null ? String(p.group) : null, penalties: e.penalties.map((x) => ({ id: x.id, strokes: x.strokes, hole: x.hole, reason: x.reason, at: x.at })) };
  }
  async view(t: Tour, o: { me?: TourEntry | null; staff?: boolean }) {
    const state = await this.storage.get<any>("state");
    const entries = Object.values(t.entries).sort((a, b) => a.createdAt - b.createdAt);
    const pubEntries = entries.map((e) => this.publicEntry(t, e, state));
    const groups: Record<string, { group: string; teeTime: number | null; start: string | null; players: { pid: string; name: string; playingHcp: number; checkedIn: boolean }[] }> = {};
    for (const e of pubEntries) {
      if (!e.group || e.wait || e.status === "wd") continue;
      const g = groups[e.group] || (groups[e.group] = { group: e.group, teeTime: t.teeTimes[e.group] ?? null, start: state?.groupStarts?.[e.group] || null, players: [] });
      g.players.push({ pid: e.pid, name: e.name, playingHcp: e.playingHcp, checkedIn: e.checkedIn });
    }
    const live = boardsOf(t, state, false);
    const counts = { entered: entries.filter((e) => !e.wait && !(e.status === "wd" && isPreStart(t.status))).length, waitlist: entries.filter((e) => e.wait).length, checkedIn: entries.filter((e) => e.checkedIn).length };
    const view: any = {
      ok: true, code: t.code, env: t.env, status: t.status, rev: t.rev, cfg: t.cfg, regOpen: this.regOpen(t),
      frozen: t.frozen ? { at: t.frozen.at, method: t.frozen.method, allowance: t.frozen.allowance, maxHcp: t.frozen.maxHcp, format: t.frozen.format, tieBreak: t.frozen.tieBreak, flights: t.frozen.flights, course: t.frozen.course } : null,
      suspended: t.suspended, cancelled: t.cancelled, startedAt: t.startedAt,
      counts, groups: Object.values(groups).sort((a, b) => Number(a.group) - Number(b.group)),
      boards: live, official: t.official,
      field: pubEntries.filter((e) => !e.wait && !(e.status === "wd" && isPreStart(t.status))).map((e) => ({ pid: e.pid, name: e.name, playingHcp: e.playingHcp, flight: e.flight, group: e.group, status: e.status })),
      me: o.me ? { ...this.publicEntry(t, o.me, state), teeTime: (() => { const p = (state?.players || []).find((x: any) => x.id === o.me!.pid); return p?.group != null ? (t.teeTimes[String(p.group)] ?? null) : null; })(), scores: state?.scores?.[o.me.pid] || {} } : null,
    };
    if (o.staff) {
      const own = new Map(this.store.listOwnership().map((x) => [x.golferId, x]));
      view.roster = pubEntries.map((e) => ({ ...e, owner: own.get(t.entries[e.pid].gid)?.state || "open", thru: Object.keys(state?.scores?.[e.pid] || {}).length }));
      view.audit = auditList(this.sql, 200);
      view.unsettled = isOfficial(t.status) || isPreStart(t.status) ? [] : await this.unsettled(t);
    }
    return view;
  }
}

// ---------------------------------------------------------------- dispatcher (from GolfRound.fetch for /tour/*)
export async function handleTour(gr: GR, seg: string, request: Request): Promise<Response> {
  const state = await gr.ctx.storage.get("state");
  if (!state) return J({ ok: false, error: "not-found" }, 404);
  if (state.retired) return J({ ok: false, error: "retired" }, 410);
  const eng = new TourEngine(gr);
  const b: any = request.method === "POST" ? await request.json<any>().catch(() => ({})) : {};
  const selfOrgId = String(state.orgId || ""), selfEnv = String(state.env || "prod");

  // Live staff authorization at THIS boundary (mirrors the outing requireStaff, but for type "tournament").
  const requireStaff = async (action: OrgAction): Promise<Response | null> => {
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

  // ---- create the record (once) ----
  if (seg === "create" && request.method === "POST") {
    const deny = await requireStaff("manageEvents"); if (deny) return deny;
    const existing = await eng.load();
    if (existing) return J({ ok: true, already: true, status: existing.status });
    const cfg = cleanConfig(b.cfg || {}, DEFAULT_CONFIG);
    const t: Tour = { v: 1, code: String(state.code || "").toUpperCase(), orgId: selfOrgId, env: selfEnv, status: "draft", cfg, createdAt: Date.now(), createdBy: String(b.actorId), rev: 0, entries: {}, teeTimes: {}, frozen: null, suspended: null, official: null, cancelled: null, startedAt: null };
    eng.store.setConfig({ mode: "individual", capacity: cfg.capacity, waitlist: cfg.waitlist } as any);
    audit(eng.sql, String(b.actorId), "created", { name: cfg.name });
    await eng.save(t); await eng.syncState(t);
    return J({ ok: true, status: t.status });
  }

  const t = await eng.load();
  if (!t) return J({ ok: false, error: "not-a-tournament" }, 404);

  // Resolve the viewer's OWN entry: an account (Worker-verified id) or a guest pass (hashed token check).
  const resolveMe = async (): Promise<TourEntry | null> => {
    const acct = String(b.accountId || "");
    if (acct) return eng.entryByAccount(t, acct);
    const gpid = String(b.guestPid || ""), tok = String(b.guestToken || "");
    if (gpid && tok) { const e = t.entries[gpid]; if (e && e.kind === "guest" && await eng.store.verifyGuest(e.gid, tok)) return e; }
    return null;
  };

  if (seg === "view") {
    const me = await resolveMe();
    return J(await eng.view(t, { me, staff: !!b.staff }));
  }

  // Official records for the Worker to write into each owner's personal history.
  if (seg === "history" && request.method === "POST") return J({ ok: true, records: await eng.historyRecords(t) });

  // ---- golfer self-service ----
  if (seg === "register" && request.method === "POST") {
    const acct = String(b.accountId || "");
    const guestToken = String(b.guestToken || "");
    if (!acct && !(guestToken.length >= 32 && guestToken.length <= 128)) return J({ ok: false, error: "identity-required" }, 401);
    if (!acct && !t.cfg.guests) return J({ ok: false, error: "account-required" }, 403);
    if (acct) { const mine = eng.entryByAccount(t, acct); if (mine) return J({ ok: true, already: true, pid: mine.pid, wait: mine.wait }); }
    if (!eng.regOpen(t)) return J({ ok: false, error: t.status === "registration" ? "registration-closed" : `tournament-${t.status}` }, 409);
    const opKey = acct ? "acct:" + acct : "guest:" + String(b.opId || guestToken).slice(0, 80);
    const r = await eng.register(t, { name: b.name, hcpIndex: cleanIndex(b.hcpIndex), accountId: acct || null, kind: acct ? "account" : "guest", opKey, guestToken: acct ? undefined : guestToken, actor: acct || "guest" });
    if (!r.ok) return J({ ok: false, error: r.error }, r.error === "full" ? 409 : 400);
    await eng.save(t); await eng.syncState(t);
    return J({ ok: true, pid: r.entry.pid, wait: r.entry.wait, replay: r.replay });
  }

  if (seg === "play" && request.method === "POST") {
    const me = await resolveMe();
    if (!me) return J({ ok: false, error: "not-entered" }, 403);
    if (me.wait) return J({ ok: false, error: "waitlisted" }, 409);
    if (t.status === "cancelled" || t.status === "draft") return J({ ok: false, error: `tournament-${t.status}` }, 409);
    // A guest's pass binds to the device that registered; an account may resume from any of its devices.
    const sk = await eng.mintSk(me.pid);
    return J({ ok: true, code: t.code, pid: me.pid, sk });
  }

  if (seg === "self" && request.method === "POST") {
    const me = await resolveMe();
    if (!me) return J({ ok: false, error: "not-entered" }, 403);
    const act = String(b.action || "");
    if (act === "checkin") {
      if (!(t.status === "registration" || t.status === "published" || t.status === "in_progress" || t.status === "resumed")) return J({ ok: false, error: `tournament-${t.status}` }, 409);
      if (t.cfg.startsAt && Date.now() < t.cfg.startsAt - 12 * 3600000) return J({ ok: false, error: "too-early" }, 409);
      if (me.wait || me.status !== "active") return J({ ok: false, error: "not-eligible" }, 409);
      eng.store.setCheckin(me.gid, true); me.checkedIn = true;
      audit(eng.sql, me.accountId || "guest", "self-checkin", { pid: me.pid });
      await eng.save(t); return J({ ok: true });
    }
    if (act === "withdraw") {
      if (isOfficial(t.status) || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
      if (isPreStart(t.status)) {
        const g = eng.store.getGolfer(me.gid); if (g) eng.store.cancelRegistration(g.regId);
        delete t.entries[me.pid]; await eng.removePlayer(me.pid);
        audit(eng.sql, me.accountId || "guest", "withdrew", { pid: me.pid, name: me.name, before: "start" });
        await eng.promoteWaitlist(t, "system");
      } else {
        me.status = "wd"; me.reason = "Withdrew";
        audit(eng.sql, me.accountId || "guest", "withdrew", { pid: me.pid, name: me.name, before: "finish" });
      }
      await eng.save(t); await eng.syncState(t);
      return J({ ok: true });
    }
    return J({ ok: false, error: "bad-action" }, 400);
  }

  // ---- organizer actions ----
  if (seg === "admin" && request.method === "POST") {
    const action = String(b.action || "");
    const deny = await requireStaff(action === "checkin" ? "runBoard" : "manageEvents"); if (deny) return deny;
    const actor = String(b.actorId);
    const reason = cleanReason(b.reason);
    const official = isOfficial(t.status);
    const needReason = () => J({ ok: false, error: "reason-required" }, 400);
    // After results are official, any integrity change is a CORRECTION: reason required, new official version.
    const correction = async (what: string, detail: any) => {
      t.status = "corrected";
      await eng.officialize(t, actor, reason);
      audit(eng.sql, actor, "correction", { what, reason, version: t.official!.version, ...detail });
    };
    const done = async (extra: any = {}) => { await eng.save(t); await eng.syncState(t); return J({ ok: true, status: t.status, rev: t.rev, ...extra }); };
    const entry = () => t.entries[String(b.pid || "")] || null;

    if (action === "config") {
      const patch = b.patch && typeof b.patch === "object" ? b.patch : {};
      if (official || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
      // Integrity freeze: once started, the rules (course, format, allowances, flights, tie-break) are locked.
      const INTEGRITY = ["course", "format", "allowance", "maxHcp", "flights", "tieBreak"];
      if (!isPreStart(t.status) && Object.keys(patch).some((k) => INTEGRITY.includes(k))) return J({ ok: false, error: "rules-frozen" }, 409);
      const before = t.cfg;
      t.cfg = cleanConfig(patch, t.cfg);
      if ("capacity" in patch || "waitlist" in patch) {
        const r = eng.store.setConfig({ capacity: t.cfg.capacity, waitlist: t.cfg.waitlist } as any);
        if (!r.ok) { t.cfg = before; return J({ ok: false, error: "capacity-below-field" }, 409); }
        await eng.promoteWaitlist(t, actor); // a raised limit seats the waitlist in FIFO order
      }
      if (("startsAt" in patch || "teeInterval" in patch) && isPreStart(t.status)) for (const g of Object.keys(t.teeTimes)) t.teeTimes[g] = teeTimeFor(t.cfg.startsAt, t.cfg.teeInterval, Number(g));
      audit(eng.sql, actor, "config", { fields: Object.keys(patch) });
      return done();
    }

    if (["publish", "unpublish", "openRegistration", "closeRegistration", "start", "suspend", "resume", "finalize", "cancel"].includes(action)) {
      const a = action as TourAction;
      if (!canTransition(t.status, a)) return J({ ok: false, error: "bad-transition", status: t.status }, 409);
      if (a === "publish") {
        const probs = publishProblems(t.cfg); if (probs.length) return J({ ok: false, error: "incomplete", problems: probs }, 400);
        t.status = b.openRegistration === false ? "published" : "registration";
        audit(eng.sql, actor, "published", { registration: t.status === "registration" });
        return done();
      }
      if (a === "start") {
        const probs = publishProblems(t.cfg); if (probs.length) return J({ ok: false, error: "incomplete", problems: probs }, 400);
        const active = Object.values(t.entries).filter((e) => !e.wait && e.status === "active");
        if (!active.length) return J({ ok: false, error: "empty-field" }, 409);
        eng.freeze(t, actor);
        t.status = "in_progress"; t.startedAt = Date.now();
        await eng.placeUngrouped(t);
        audit(eng.sql, actor, "started", { field: active.length, method: t.frozen!.method, allowance: t.frozen!.allowance, course: t.frozen!.course?.name, tee: t.frozen!.course?.teeName });
        return done();
      }
      if (a === "suspend") {
        if (!reason) return needReason();
        t.status = "suspended"; t.suspended = { at: Date.now(), by: actor, reason };
        audit(eng.sql, actor, "suspended", { reason });
        return done();
      }
      if (a === "resume") { t.status = "resumed"; audit(eng.sql, actor, "resumed", { after: t.suspended }); t.suspended = null; return done(); }
      if (a === "cancel") {
        if (!reason) return needReason();
        t.status = "cancelled"; t.cancelled = { at: Date.now(), by: actor, reason };
        audit(eng.sql, actor, "cancelled", { reason });
        return done();
      }
      if (a === "finalize") {
        const open = await eng.unsettled(t);
        if (open.length && b.ncIncomplete !== true) return J({ ok: false, error: "unsettled", unsettled: open }, 409);
        for (const u of open) { const e = t.entries[u.pid]; e.status = "nc"; e.reason = "Incomplete card at finalization"; audit(eng.sql, actor, "no-card", { pid: u.pid, name: u.name, missing: u.missing }); }
        t.status = "finalized"; t.suspended = null;
        await eng.officialize(t, actor);
        audit(eng.sql, actor, "finalized", { version: t.official!.version, nc: open.length });
        return done();
      }
      // publish/unpublish/open/close registration
      t.status = TRANSITIONS[a].to!;
      audit(eng.sql, actor, a, {});
      return done();
    }

    if (action === "correct") {
      // Score correction after finalization (explicit, audited). Live rounds use the ordinary scorecard.
      if (!official) return J({ ok: false, error: "not-final" }, 409);
      if (!reason) return needReason();
      const e = entry(); if (!e || e.wait) return J({ ok: false, error: "no-entry" }, 404);
      const hole = Number(b.hole); const nums = (t.frozen?.course || t.cfg.course)?.holeNums || [];
      if (!nums.includes(hole)) return J({ ok: false, error: "bad-hole" }, 400);
      const strokes = b.strokes == null ? null : Number(b.strokes);
      if (strokes != null && !(Number.isInteger(strokes) && strokes >= 1 && strokes <= 30)) return J({ ok: false, error: "bad-strokes" }, 400);
      const prev = (await gr.ctx.storage.get("state"))?.scores?.[e.pid]?.[hole] ?? null;
      const s1 = await gr.writeLegacyCell(`score:${e.pid}:${hole}`, (st: any) => { st.scores[e.pid] = st.scores[e.pid] || {}; if (strokes == null) delete st.scores[e.pid][hole]; else st.scores[e.pid][hole] = strokes; });
      if (!s1) return J({ ok: false, error: "write-failed" }, 503);
      await correction("score", { pid: e.pid, name: e.name, hole, from: prev, to: strokes });
      return done({ version: t.official!.version });
    }

    if (action === "status") {
      const e = entry(); if (!e) return J({ ok: false, error: "no-entry" }, 404);
      const st = String(b.status || "") as EntryStatus;
      if (!["active", "wd", "dq", "nc"].includes(st)) return J({ ok: false, error: "bad-status" }, 400);
      if (t.status === "cancelled") return J({ ok: false, error: "tournament-cancelled" }, 409);
      if ((st === "dq" || official) && !reason) return needReason();
      const from = e.status; e.status = st; e.reason = st === "active" ? undefined : (reason || (st === "wd" ? "Withdrew" : st === "nc" ? "No card" : "Disqualified"));
      if (official) await correction("status", { pid: e.pid, name: e.name, from, to: st });
      else audit(eng.sql, actor, "entry-status", { pid: e.pid, name: e.name, from, to: st, reason });
      return done();
    }

    if (action === "penalty" || action === "removePenalty") {
      const e = entry(); if (!e) return J({ ok: false, error: "no-entry" }, 404);
      if (isPreStart(t.status) || t.status === "cancelled") return J({ ok: false, error: "not-started" }, 409);
      if (!reason) return needReason();
      if (action === "penalty") {
        const strokes = Number(b.strokes); if (!Number.isInteger(strokes) || strokes < 1 || strokes > 10) return J({ ok: false, error: "bad-strokes" }, 400);
        const hole = b.hole == null || b.hole === "" ? null : Number(b.hole);
        const p: Penalty = { id: rid("pen_"), strokes, hole: hole != null && Number.isInteger(hole) ? hole : null, reason, at: Date.now(), by: actor };
        e.penalties.push(p);
        if (official) await correction("penalty", { pid: e.pid, name: e.name, strokes, hole: p.hole });
        else audit(eng.sql, actor, "penalty", { pid: e.pid, name: e.name, strokes, hole: p.hole, reason });
      } else {
        const i = e.penalties.findIndex((p) => p.id === String(b.penaltyId || "")); if (i < 0) return J({ ok: false, error: "no-penalty" }, 404);
        const [p] = e.penalties.splice(i, 1);
        if (official) await correction("penalty-removed", { pid: e.pid, name: e.name, strokes: p.strokes });
        else audit(eng.sql, actor, "penalty-removed", { pid: e.pid, name: e.name, strokes: p.strokes, reason });
      }
      return done();
    }

    if (action === "addPlayer") {
      if (official || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
      const r = await eng.register(t, { name: b.name, hcpIndex: cleanIndex(b.hcpIndex), accountId: null, kind: "staff", opKey: "staff:" + String(b.opId || crypto.randomUUID()).slice(0, 80), actor });
      if (!r.ok) return J({ ok: false, error: r.error }, 400);
      if (!isPreStart(t.status)) await eng.placeUngrouped(t);
      return done({ pid: r.entry.pid, wait: r.entry.wait });
    }

    if (action === "remove") {
      // Remove a registration entirely — only before the start (afterwards use WD/DQ so scores are never lost).
      const e = entry(); if (!e) return J({ ok: false, error: "no-entry" }, 404);
      if (!isPreStart(t.status)) return J({ ok: false, error: "use-wd-dq" }, 409);
      const g = eng.store.getGolfer(e.gid); if (g) eng.store.cancelRegistration(g.regId);
      delete t.entries[e.pid]; await eng.removePlayer(e.pid);
      audit(eng.sql, actor, "removed", { pid: e.pid, name: e.name });
      await eng.promoteWaitlist(t, actor);
      return done();
    }

    if (action === "setHcp") {
      const e = entry(); if (!e) return J({ ok: false, error: "no-entry" }, 404);
      if (official || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
      const idx = cleanIndex(b.hcpIndex);
      if (!isPreStart(t.status)) {
        // Frozen handicap change during play: an explicit, reasoned, audited adjustment.
        if (!reason) return needReason();
        const h = playingHandicap(idx, t.frozen!.course, t.frozen!.allowance, t.frozen!.maxHcp);
        const from = t.frozen!.players[e.pid];
        t.frozen!.players[e.pid] = { hcpIndex: idx, ...h, flight: flightFor(t.frozen!.flights, h.playingHcp) };
        audit(eng.sql, actor, "handicap-adjusted", { pid: e.pid, name: e.name, from, to: t.frozen!.players[e.pid], reason });
      } else audit(eng.sql, actor, "handicap", { pid: e.pid, name: e.name, from: e.hcpIndex, to: idx });
      e.hcpIndex = idx;
      return done();
    }

    if (action === "checkin") {
      const e = entry(); if (!e || e.wait) return J({ ok: false, error: "no-entry" }, 404);
      const on = b.on !== false;
      eng.store.setCheckin(e.gid, on); e.checkedIn = on;
      audit(eng.sql, actor, on ? "checked-in" : "check-in-cleared", { pid: e.pid, name: e.name });
      await eng.save(t); return J({ ok: true });
    }

    if (action === "drawGroups") {
      if (!isPreStart(t.status)) return J({ ok: false, error: "already-started" }, 409);
      const n = await eng.drawGroups(t, b.order === "handicap" ? "handicap" : "registration");
      audit(eng.sql, actor, "groups-drawn", { groups: n, order: b.order === "handicap" ? "handicap" : "registration" });
      return done({ groups: n });
    }

    if (action === "move") {
      const e = entry(); if (!e || e.wait) return J({ ok: false, error: "no-entry" }, 404);
      if (official || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
      const g = String(b.group || ""); if (!/^\d{1,3}$/.test(g) || Number(g) < 1) return J({ ok: false, error: "bad-group" }, 400);
      const st: any = await gr.ctx.storage.get("state");
      if (!isPreStart(t.status) && Object.keys(st?.scores?.[e.pid] || {}).length) return J({ ok: false, error: "has-scores" }, 409);
      await gr.mutateState((s: any) => { const p = (s.players || []).find((x: any) => x.id === e.pid); if (p) p.group = g; });
      if (!(g in t.teeTimes)) t.teeTimes[g] = teeTimeFor(t.cfg.startsAt, t.cfg.teeInterval, Number(g));
      audit(eng.sql, actor, "moved", { pid: e.pid, name: e.name, group: g });
      return done();
    }

    if (action === "teeTime") {
      const g = String(b.group || ""); if (!(g in t.teeTimes)) return J({ ok: false, error: "bad-group" }, 400);
      if (official || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
      const at = b.at == null ? null : Number(b.at); if (at != null && !(Number.isFinite(at) && at > 0)) return J({ ok: false, error: "bad-time" }, 400);
      t.teeTimes[g] = at; audit(eng.sql, actor, "tee-time", { group: g, at });
      return done();
    }

    return J({ ok: false, error: "bad-action" }, 400);
  }

  return J({ ok: false, error: "bad-request" }, 400);
}
