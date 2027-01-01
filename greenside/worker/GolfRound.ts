/// <reference types="@cloudflare/workers-types" />

import { sanitizeSponsors } from "./sponsorSanitize.ts"; // Workstream G
import { RegStore, sha256Hex, normalizePayload, genToken, validateSubmission, deriveClaimSecret } from "./registration.ts";
import { can, type OrgAction } from "./org.ts";
import { deleteEventRound, eventAlarm, noteFinal, TOMB, type Tomb } from "./compDelete.ts"; // P15-E
import { tourScoreGate, tourGateDetail, tourLeaseMs } from "./tourGate.ts";
import { shotgunSlots } from "../src/lib/shotgun.ts"; // P11
import { outingGroupLimit } from "../src/lib/outingGroups.ts";
import { adviceAtStart } from "../src/lib/adviceRule.ts";
import { applyFirWire, validFirWire } from "../src/lib/fairway.ts";
import { cleanRoundGames } from "../src/lib/games/round.ts"; // GAMES9 — catalog format + side games
import { svScoreCheck, svPuttsCheck, svStatRole, svStatPermit, svStampStat } from "./scoreRules.ts"; // WS-SV
import { applySyncReport, readDevicePending, noteJoin, noteScore, deviceStatuses, cleanDevId, type DevSync } from "./roundSync.ts"; // WS-LG / LGCID
import { RoundBroadcaster } from "./roundDelta.ts"; // WS-DELTA
import { pickRefOf, pickKey, pickRead, pickValueOk, pickRefusal, pickSet, pickDecide, pickStale, pickNote, flipUnseen, type PickRef, type PickTouch } from "./roundPicks.ts"; // side-game picks as desired-state operations
import { RoundStore } from "./roundStore.ts"; // STORE
import { SpectHub, spectCtx } from "./spectHub.ts"; // SPECT — spectator board sockets
import { storeRegister, journalEnabled } from "./storeRelease.ts"; // STORE2
import { TourLive } from "./tourLive.ts"; // TOUR7 — tournament live-round privacy

import { accountVerified, sandboxEligibleId, sbxScopedNs } from "./sandboxAccess.ts"; // P12R3
import { cardCorrect } from "./cardCorrect.ts"; // P12E
import { SANDBOX_ORG_ID, SANDBOX_ORIGIN } from "./sandboxCourse.ts"; import { namesSandbox } from "./compGate.ts"; // P12R3 (review, SB5)
const SBX_TAG = "sbxa:", SBX_PASS_MS = 10 * 60_000, SBX_TICKET_MS = 60_000, SBX_RECHECK_MS = 5_000; // P12R3

export interface Env {
  GOLF_ROUND: DurableObjectNamespace;
  COURSE_CATALOG: DurableObjectNamespace;
  USER_PROFILE: DurableObjectNamespace;
  LEAGUE: DurableObjectNamespace;
  CUP_EVENT: DurableObjectNamespace;
  ACCOUNT_CRED: DurableObjectNamespace;
  RATE_LIMIT?: DurableObjectNamespace;
  ORG?: DurableObjectNamespace;
  COURSE_MGMT?: string;      // access mode: "pilot" | "ga" enables org routes; anything else = dark
  PLATFORM_OWNERS?: string;  // comma-separated account ids allowed to provision the test club
  GOLFCORE_KEY?: string;
  ASSETS: Fetcher;
  GOLF_API_KEY?: string;
  ADMIN_KEY?: string;
  CONTAINMENT?: string;      // "1" closes new registration intake (A.2f-F3)
  AI: any;
}

// The group a player belongs to in an outing (null when ungrouped, e.g. a casual round).
function groupOf(state: any, pid: string): string | null {
  if (!pid || !state || !Array.isArray(state.players)) return null;
  const p = state.players.find((x: any) => x.id === pid);
  return p ? (p.group != null ? String(p.group) : null) : null;
}

// Live-position freshness (server-authoritative). A fix with no update within POS_STALE_MS is
// treated as stale and purged by the DO alarm, so it expires even when no dashboard is open.
// A.3 — normalize a starting-hole label: hole 1..18 with an optional wave letter A..D (shotgun / double-tee,
// e.g. "1", "1B", "10A"). Returns the canonical uppercase form, or "" to clear / for anything invalid.
function normStart(raw: any): string {
  const s = String(raw ?? "").trim().toUpperCase();
  if (!s) return "";
  const m = s.match(/^(\d{1,2})\s*([A-D]?)$/);
  if (!m) return "";
  const hole = parseInt(m[1]); if (hole < 1 || hole > 18) return "";
  return `${hole}${m[2] || ""}`;
}

const MAX_PLAYERS = 200;         // scoring-roster ceiling (36 foursomes + headroom)
const MAX_GROUPS = 200;          // A2e-1 — supported playing-group count (≤ one per player)
const POS_STALE_MS = 120000;     // 2 min: a stored fix older than this is stale and removed
const POS_SWEEP_MS = 60000;      // alarm cadence while any fix is stored
const POS_CLEAR_GUARD_MS = 5000; // after a clear, drop delayed/replayed fixes for this long

// One instance of this object exists per round code. Every phone in the
// round connects to it over a WebSocket; it is the single source of truth.
const TOUR_BLOCKED_WS = new Set(["contest", "wolfPick", "bbbPick", "press", "teamScore", "setTeamMode", "setRules", "setHcp", "deleteGroup", "removePlayer", "setMode"]);

export class GolfRound implements DurableObject {
  ctx: DurableObjectState;
  env: Env;
  lastStore: Record<string, number> = {}; // in-memory throttle for persisting positions
  clearedAt: Record<string, number> = {}; // F2: short guard so a delayed/replayed fix can't restore a position after a clear
  retiredNow = false; // A.2f-F1 (preflight #2): set synchronously the instant retirement begins, so an
  // ALREADY-RUNNING WebSocket mutation (suspended at an await since before the retired flag was persisted)
  // aborts at its write instead of clobbering retirement with a stale state copy.
  _pruneCapTest = 0; // D04 test seam (TEST_MODE only): overrides the 1000-op dedup cap; 0 = default
  // WS-DELTA — versioned, coalesced state broadcasts (delta frames for capable clients, full state for legacy).
  tour7: TourLive = new TourLive(this as any); // TOUR7 — per-socket projection of tournament rounds (worker/tourLive.ts)
  delta = new RoundBroadcaster({ getWebSockets: (t?: string) => this.ctx.getWebSockets(t), getTags: (ws: WebSocket) => (this.ctx as any).getTags(ws) }, () => this.retiredNow, 15, this.tour7); // TOUR7: projector

  // STORE — bounded-write storage layer (journaled `state`, per-op ledger keys); `this.ctx.storage` is its facade.
  rstore!: RoundStore;
  // SPECT — spectator board sockets (tag "spect"), created on first use; invisible to every round broadcast.
  _spect: SpectHub | null = null;
  _rawCtx: DurableObjectState | null = null; // unwrapped state, for the TEST_MODE /__abort seam only
  get spect(): SpectHub { return this._spect || (this._spect = new SpectHub(this)); }

  constructor(ctx: DurableObjectState, env: Env) {
    const test = (env as any)?.TEST_MODE === "1";   // STORE
    this._rawCtx = ctx;
    // STORE2 — journal layout only when STORE_JOURNAL="on" AND the round is in the release registry; default = legacy layout.
    this.rstore = new RoundStore(ctx.storage, { ledgerCap: () => this._pruneCapTest || 1000, journal: journalEnabled(env as any), register: (code: string) => storeRegister(env as any, code), idleMs: test ? Number((env as any)?.STORE_IDLE_MS) || undefined : undefined, crashAfter: test && (env as any)?.STORE_CRASH_AFTER != null ? Number((env as any).STORE_CRASH_AFTER) : undefined, bytes: test && (env as any)?.STORE_STATS === "1", passthrough: test && (env as any)?.STORE_PASSTHROUGH === "1", test });
    this.ctx = spectCtx(this.rstore.wrapCtx(ctx));   // STORE; SPECT: untagged getWebSockets() excludes spectator sockets
    // P12R3 (review, SB5) — a test-course round's own calls to its sibling rounds (a tournament's parent and children,
    // the spectator hub) are internal reads of test-course rounds made on behalf of callers this round already admitted.
    this.env = env && env.GOLF_ROUND ? { ...env, GOLF_ROUND: sbxScopedNs(env.GOLF_ROUND, () => this.sbxOn()) } : env;
    // Obligation 1 — pre-warm the revision shards BEFORE any request is processed (blockConcurrencyWhile runs
    // with no request concurrency), so the scoring write path reads them SYNCHRONOUSLY and adds no storage
    // await between loading `state` and persisting it — matching the original single-put path's narrow
    // read-modify-write window, so a 144-golfer burst cannot lose updates. One batched read.
    if (typeof (ctx as any).blockConcurrencyWhile === "function") {
      (ctx as any).blockConcurrencyWhile(async () => {
        const keys = Array.from({ length: 32 }, (_, i) => "cmv:" + i);
        // Fix C — FAIL SAFE: only mark a shard resolved when it was actually read. A read failure leaves the
        // shard UNRESOLVED (not an empty authoritative map), so the write path re-reads it on demand and, if
        // it still cannot be read, DEFERS the write (transient) rather than treating absent revision history
        // as "never written" — which would let a stale op win.
        try { const map: Map<string, any> = await ctx.storage.get([...keys, "sconf"] as any) as any; if (map) { for (const k of keys) this._cmResolved[k] = map.get(k) || {}; this._sconf = map.get("sconf") || {}; } }
        catch { /* leave unresolved; cmShard will read lazily, and a genuine failure defers the write */ }
        try { await this.rstore.init(); } catch { /* STORE — loaded lazily by the first storage call instead */ }
      });
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    // CAPACITY bench seam (TEST_MODE only; production never binds it): kill THIS object mid-request, the way the platform
    // does when it evicts or resets one object, so benches can prove recovery from an individual object failure.
    if (url.hostname === "do" && url.pathname.endsWith("/__abort") && (this.env as any).TEST_MODE === "1") { (this._rawCtx as any).abort("capacity bench: simulated object failure"); return new Response("aborted"); }
    if (url.hostname === "do" && url.pathname.endsWith("/__store") && (this.env as any).TEST_MODE === "1") return this.rstore.testRoute(await request.json<any>().catch(() => ({}))); // STORE
    if (url.hostname === "do" && url.pathname.endsWith("/__store-release") && request.method === "POST") { const b = await request.json<any>().catch(() => ({})); return Response.json(b?.action === "fold" ? await this.rstore.drainFold() : { ok: true, status: await this.rstore.layoutStatus() }); } // STORE2 — worker-internal (admin drain)

    // CUP9 — one Worker-internal read for the clubhouse/pace boards: the round state, positions (when asked) and pace
    // progress in a single request instead of three. Each part is produced by the existing route, unchanged.
    // GAP1(d) — Worker-internal (no public route reaches the "do" host): the scorecard revision and map geometry
    // signature the catalog held for this round's course when the round was created. Hashes only. Written once; a
    // later call never replaces it, and a round whose course id differs (corrected since) ignores it.
    if (url.hostname === "do" && url.pathname === "/mapref" && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      const txt = (v: any) => (typeof v === "string" && /^[A-Za-z0-9~_.:+-]{1,64}$/.test(v) ? v : null);
      if (!b || typeof b.cid !== "string") return Response.json({ ok: false, error: "bad-request" }, { status: 400 });
      const r = await this.mutateState((s) => {
        if (s.mapRef || (s.courseId && s.courseId !== b.cid)) return false;
        s.mapRef = { cid: String(b.cid).slice(0, 80), layout: typeof b.layout === "string" ? b.layout.slice(0, 60) : null, cardRev: txt(b.cardRev), geoSig: txt(b.geoSig), source: ["saved", "live", "fallback", "earlier", "none"].includes(b.source) ? b.source : "none", verified: b.verified === true, at: Date.now() };
        return true;
      });
      return Response.json({ ok: !!r, recorded: !!(r && r.result && r.persisted) });
    }
    if (url.hostname === "do" && url.pathname === "/pace-read" && request.method === "GET") {
      // P13 (workstream D) — a tester-only round refuses the inner reads exactly like any other internal read: that
      // refusal is passed on unchanged (so the Worker's one eligibility check decides), and the Worker's internal marker
      // is carried to the inner reads. Before this, the test club's own board could never show its tester-only events.
      const ih: Record<string, string> = request.headers.get("x-sbx-internal") === "1" ? { "x-sbx-internal": "1" } : {};
      const rr = await this.fetch(new Request("https://do/", { headers: ih }));
      if (rr.status === 403) return rr;
      if (!rr.ok) return Response.json({ ok: false, status: rr.status }, { status: rr.status });
      const state = await rr.json();
      const pos: any = url.searchParams.get("pos") === "1" ? await (await this.fetch(new Request("https://do/positions", { headers: ih }))).json().catch(() => ({})) : null;
      const prog: any = url.searchParams.get("prog") === "0" ? null : await (await this.fetch(new Request("https://do/progress", { headers: ih }))).json().catch(() => ({}));
      return Response.json({ ok: true, state, positions: pos?.positions || {}, progress: prog, ...((await this.ctx.storage.get<boolean>("posEnded")) ? { ended: true } : {}) }); // [P15-LIVE] the coordinator ended the event
    }

    // Create / initialise the round (called once by the Worker on create).
    // P12R §3 — a round on the synthetic test course is readable and joinable only with a pass the Worker mints for an
    // account it has just confirmed as a platform owner or test-club staff member. Every request that reaches this
    // object from outside (plain read, socket upgrade) is refused without one; the flag is set once, at creation, by
    // the Worker from the catalog (never from the client). Passes expire, so revoked staff lose access.
    // P12R3 — the pass is bound to the ACCOUNT it was minted for and is never enough by itself:
    //   * a plain read must also carry that account's own credentials (x-account-id / x-account-secret), which this
    //     object verifies with the account's object, and the account must STILL be eligible (asked fresh, every request);
    //   * a socket cannot carry headers from a browser, so it opens with a single-use, 60-second connect ticket that
    //     only the authenticated mint route hands out; the socket is tagged with the account for its whole life;
    //   * before any message is processed (and on every request that reaches this object) every open socket's account
    //     is re-checked; one that is no longer eligible is closed first (4403). The Worker also pushes /sbx-revoke the
    //     moment a member is removed, so an idle socket closes at once.
    // Every lookup fails closed. Worker-internal reads are refused too unless the call site is one audited for the
    // test course (x-sbx-internal) or a route that reveals no round data.
    if (await this.sbxOn()) {
      if (url.hostname === "do" && url.pathname === "/sbx-mint" && request.method === "POST") {
        const b = await request.json<any>().catch(() => null); const acct = b && typeof b.accountId === "string" ? b.accountId : "";
        if (!acct || !(await sandboxEligibleId(this.env as any, acct))) return Response.json({ ok: false, error: "sandbox-auth" }, { status: 403 });
        return Response.json({ ok: true, ...(await this.sbxMint(acct)) });
      }
      if (url.hostname === "do" && url.pathname === "/sbx-revoke" && request.method === "POST") {
        const b = await request.json<any>().catch(() => null); const acct = b && typeof b.accountId === "string" ? b.accountId : "";
        if (!acct) return Response.json({ ok: false, error: "bad-request" }, { status: 400 });
        return Response.json({ ok: true, closed: await this.sbxDrop(acct) });
      }
      // TEST seam (TEST_MODE only): reproduce what an EARLIER build left behind — a bearer pass bound to no account, and
      // an open socket that carries no account — so the tests can prove neither is honoured any more.
      if (url.hostname === "do" && url.pathname === "/__test_sbx_legacy" && (this.env as any).TEST_MODE === "1") {
        if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") { const pr = new WebSocketPair(); this.ctx.acceptWebSocket(pr[1], []); return new Response(null, { status: 101, webSocket: pr[0] }); }
        const raw = ((await this.ctx.storage.get<Record<string, any>>("sbxpass")) || {}); raw[String(url.searchParams.get("pass") || "")] = Date.now() + 6 * 3600_000;
        await this.ctx.storage.put("sbxpass", raw); return Response.json({ ok: true });
      }
      await this.sbxSweep();
      if (url.hostname === "do") {
        const open = url.pathname === "/init" || url.pathname === "/acct-resolve" || url.pathname.endsWith("/__store") || url.pathname.endsWith("/__store-release");
        if (!open && request.headers.get("x-sbx-internal") !== "1") return Response.json({ ok: false, error: "sandbox-auth", env: "test", sandbox: true }, { status: 403 });
      } else {
        const refuse = () => Response.json({ error: "sandbox-auth" }, { status: 403, headers: { "cache-control": "no-store" } });
        if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
          const acct = await this.sbxTakeTicket(url.searchParams.get("sbt") || "");
          if (!acct || !(await sandboxEligibleId(this.env as any, acct))) return refuse();
          this._sbxTag.set(request, [SBX_TAG + acct]); this._sbxSeen.set(acct, Date.now());
        } else {
          const id = request.headers.get("x-account-id") || "", pass = request.headers.get("x-sbx-pass") || url.searchParams.get("sbx") || "";
          const rec = pass ? (await this.sbxPasses())[pass] : null;
          if (!rec || !(rec.exp > Date.now()) || rec.a !== id) return refuse();
          if (!(await accountVerified(this.env as any, id, request.headers.get("x-account-secret"))) || !(await sandboxEligibleId(this.env as any, id))) return refuse();
        }
      }
    } else if (url.hostname === "do" && (url.pathname === "/sbx-mint" || url.pathname === "/sbx-revoke")) return Response.json({ ok: false, error: "not-sandbox" }, { status: 404 });
    if (url.pathname.endsWith("/init") && request.method === "POST") {
      const cfg = await request.json<any>();
      const existing = await this.ctx.storage.get("state");
      if (!existing && cfg && cfg.sbxRound === true) { await this.ctx.storage.put("sbx", 1); this._sbx = true; }
      if (cfg) delete cfg.sbxRound;
      if (!existing) {
        const { adminToken, seatKeys, lgTag, creatorAcct, ...rest } = cfg;
        if (adminToken) await this.ctx.storage.put("adminToken", adminToken);
        if (typeof creatorAcct === "string" && creatorAcct) await this.ctx.storage.put("creatorAcct", creatorAcct.slice(0, 64)); // P12E (private; Worker-verified)
        if (typeof lgTag === "string" && lgTag) await this.ctx.storage.put("lgTag", lgTag.slice(0, 64)); // P10-C (private)
        // LGDASH9 — a league start pre-mints each golfer's per-player key (the League DO hands each one only to that
        // golfer). Only the Worker's league start sends these (the public /api/round strips them); never in `state`.
        if (seatKeys && typeof seatKeys === "object") for (const [pid, sk] of Object.entries(seatKeys)) if (/^p\d{1,2}$/.test(pid) && typeof sk === "string" && sk.length >= 16 && Array.isArray(rest.players) && rest.players.some((p: any) => p?.id === pid)) await this.ctx.storage.put("sk:" + pid, sk);
        // Every round carries at least one scoring format so the leaderboard has a key and the scorecard
        // never renders without one (org outings are created without formats; default them to net + gross).
        const formats = rest.formats && typeof rest.formats === "object" && Object.values(rest.formats).some(Boolean) ? rest.formats : { net: true, gross: true };
        // A.3 — handicap collection defaults OFF for new outings (staff opt in per outing). Pre-existing
        // outings have no stored value and are treated as ON on read, preserving their current behavior.
        // A.3 Phase 3 — new OUTINGS default to a scramble (team) format; staff can switch to best ball or
        // individual. Casual/cup rounds are never defaulted to a team mode.
        const teamMode = rest.outing ? (rest.teamMode ?? "scramble") : (rest.teamMode ?? null);
        // WS-SV — a round starts with no statistics: a creation payload can't inject stats or their provenance.
        // GAMES9 — the catalog selection is cleaned (unknown / unplayable ids and unknown settings dropped); an
        // outing or tournament never carries one (their formats live in teamMode / the tournament config).
        delete rest.gameId; delete rest.gameConfig; delete rest.sideGames;
        { const na = adviceAtStart(rest); if (na === undefined) delete rest.noClubAssist; else rest.noClubAssist = na; } // P13 — fixed here for the life of the round
        const g9c = rest.outing || rest.tournament ? null : cleanRoundGames(cfg);
        const g9 = g9c && (g9c.gameId || g9c.sideGames.length) ? g9c : {};
        await this.ctx.storage.put("state", { ...rest, ...g9, players: Array.isArray(rest.players) ? rest.players : [], formats, collectHcp: rest.collectHcp ?? false, teamMode, scores: {}, stats: {}, statBy: {}, wolf: {}, createdAt: Date.now() });
      }
      return Response.json({ ok: true, existed: !!existing, lgTag: existing ? ((await this.ctx.storage.get<string>("lgTag")) || null) : null }); // P10-C
    }

    // Package A (B-02/B-03/C-1/C-2) — worker-internal account/round resolver. Top-level (NOT under /reg/) so
    // the common CASUAL case resolves from KV `state` alone and never constructs the SQL registration store;
    // the store is touched ONLY for a managed (outing) round, guarded. Returns the authoritative env, whether
    // the round is managed, and — for a managed round — the VERIFIED participant slot this account owns (so
    // the Worker can bind the stored snapshot to the real slot, never a client-claimed participant). A
    // retired round returns 410 so the Worker refuses to resurrect it.
    if (url.pathname.endsWith("/acct-resolve") && request.method === "GET") {
      const st: any = await this.ctx.storage.get("state");
      if (st?.retired) {
        // P15-E — the event was deleted, but the round a golfer played in it is still theirs: a phone that had not sent
        // its copy yet may file it in that golfer's own history, bound to the place they held.
        const t = await this.ctx.storage.get<Tomb>(TOMB), slot = t?.owners?.[String(request.headers.get("x-account") || "")];
        if (t && slot) return Response.json({ ok: true, env: t.env, managed: true, owns: true, owner: slot, eventId: null, tournament: t.kind === "tournament", exists: true, sbx: await this.sbxOn() }, { headers: { "cache-control": "no-store" } });
        return Response.json({ ok: false, error: "retired" }, { status: 410, headers: { "cache-control": "no-store" } });
      }
      const env = String(st?.env || "prod");
      const managed = !!st?.outing;
      const account = String(request.headers.get("x-account") || "");
      let owns = false; let owner: string | null = null;
      if (managed && account && st?.tourParent) {
        // T2 — a LATER round of a tournament: ownership comes from the parent's projection (account -> golfer id),
        // so the Round screen's copy binds to the same participant as the official record (no duplicate).
        const c: any = await this.ctx.storage.get("tourChild");
        const gid = c?.owners?.[account];
        if (gid) { owns = true; owner = String(gid); }
      } else if (managed && account) {
        try { const store = new RegStore(this.ctx.storage); store.init(); const slot = store.accountSlot(account); if (slot != null) { owns = true; owner = String(slot); } } catch { owns = false; owner = null; }
      }
      // WS-SV — `exists`: false = no live round behind this code (a client-authored historical/imported record), so
      // the account store validates its scores/stats itself.
      return Response.json({ ok: true, env, managed, owns, owner, eventId: (st?.eventId ?? null), tournament: !!st?.tournament, exists: !!st, envSet: !!st?.env, sbx: await this.sbxOn() }, { headers: { "cache-control": "no-store" } });
    }

    if (url.hostname === "do" && url.pathname === "/__delete" && request.method === "POST") return deleteEventRound(this, await request.json<any>().catch(() => ({}))); // P15-E
    // Tournaments (T0/T1) — worker-internal tournament record + operations (worker/tournament.ts). Never reached by
    // the public round forward. Lives in THIS object so lifecycle/entry checks are atomic with scoring.
    if (url.pathname.includes("/tour/")) {
      const seg = url.pathname.slice(url.pathname.indexOf("/tour/") + 6);
      const { handleTour } = await import("./tournament.ts"); // loaded only for tournament requests
      const tr = await handleTour(this, seg, request);
      if (!/^(view|series-rows|history|gate|__test|x\/spectate|x\/display|child\/)/.test(seg)) this.spect.changed(seg === "admin"); // SPECT — record changes reach spectators (share changes at once)
      return tr;
    }
    if (url.pathname.startsWith("/spect/")) return this.spect.fetch(request); // SPECT — spectator sockets (Worker-internal)

    // ---- A.2 registration (worker-internal). These paths are reached ONLY via the Worker's
    // account/org-authenticated or rate-limited public endpoints. The public round forward
    // (/api/round/:code) only ever forwards the bare path and /connect, so none of these /reg/* paths
    // are reachable from the open internet. The engine (RegStore) holds all the transactional and
    // credential logic; this block is a thin dispatcher. It never touches `state`, `sk:*` or positions.
    if (url.pathname.includes("/reg/")) {
      const store = new RegStore(this.ctx.storage);
      store.init();
      const seg = url.pathname.slice(url.pathname.indexOf("/reg/") + 5);

      const st: any = await this.ctx.storage.get("state");
      // F2/F3 — authoritative identity of THIS round object, verified on every reg request. The caller
      // (Worker) also carries an `orgId`/`env` expectation on scoped requests; here we expose the DO's
      // OWN orgId/env/outing so the Worker can verify against the authoritative GolfRound, not merely the
      // Organization routing copy. Staff mutations additionally require a matching orgId at this boundary.
      const selfOrgId = String(st?.orgId || "");
      const selfEnv = String(st?.env || "prod");
      const isOuting = !!st?.outing;
      const ownsMatch = (b: any) => isOuting && selfOrgId !== "" && String(b?.orgId || "") === selfOrgId;

      // A.2f-F1 (preflight #1) — a RETIRED outing fails CLOSED to EVERY /reg/* endpoint at the authoritative
      // DO boundary: registration config/open (public-config, verify-signup, config-get/set, rotate,
      // show-link, disable), roster/contact (staff-list, staff-export, staff-mutate, staff-import, counts,
      // manage-view, recover, manage-cancel), walk-in create, and all scoring/claim ops (assign, unassign,
      // set-hcp, set-group-size, autofill, claim-cards, assignments, reissue, claim-redeem). Only
      // `reset-outing` is allowed (it performs/repeats the retirement and is idempotent). This does not rely
      // on the org index being cleared.
      if (st?.retired && seg !== "reset-outing") {
        return Response.json({ ok: false, error: "retired" }, { status: 410, headers: { "cache-control": "no-store" } });
      }

      // F1 — authoritative, LIVE staff authorization at the mutation boundary. The Worker carries the
      // authenticated actor id (proven via accountAuth, never a client-supplied role/permission). Here
      // GolfRound independently re-queries the Organization DO for the actor's CURRENT role, then checks
      // action permission, authoritative orgId ownership, env match AND event-index membership — all
      // against live state, so a revocation (or org/env/index change) that happens between the Worker's
      // entry check and this write is caught. Returns a denial Response, or null when authorized.
      const requireStaff = async (b: any, action: OrgAction): Promise<Response | null> => {
        const H = { "cache-control": "no-store" } as const;
        if (!isOuting || !selfOrgId) return Response.json({ ok: false, error: "not-an-outing" }, { status: 403, headers: H });
        if (String(b?.orgId || "") !== selfOrgId) return Response.json({ ok: false, error: "ownership" }, { status: 403, headers: H });
        const actorId = String(b?.actorId || "");
        if (!actorId) return Response.json({ ok: false, error: "no-actor" }, { status: 401, headers: H });
        if (!this.env.ORG) return Response.json({ ok: false, error: "org-unavailable" }, { status: 503, headers: H });
        let view: any;
        try { view = await (await this.env.ORG.get(this.env.ORG.idFromName(selfOrgId)).fetch("https://do/get", { headers: { "x-actor": actorId } })).json(); }
        catch { return Response.json({ ok: false, error: "org-unreachable" }, { status: 503, headers: H }); }
        if (!view.ok || !view.role) return Response.json({ ok: false, error: "not-a-member" }, { status: 403, headers: H }); // revoked / never a member
        if (!can(view.role, action)) return Response.json({ ok: false, error: "forbidden" }, { status: 403, headers: H });
        if (String(view.org?.env || "prod") !== selfEnv) return Response.json({ ok: false, error: "env" }, { status: 403, headers: H });
        const code = String(b?.code || "");
        // Tournaments (T0) — a test-org sandbox reset may retire a TOURNAMENT round through reset-outing; no other
        // outing staff route applies to a tournament (its own rules live in /tour/*).
        const typeOk = (e: any) => e.type === "outing" || (seg === "reset-outing" && st?.tournament && e.type === "tournament");
        if (!code || !(view.events || []).some((e: any) => e.code === code && typeOk(e))) return Response.json({ ok: false, error: "not-in-index" }, { status: 403, headers: H });
        return null;
      };

      // Public, PII-free snapshot for the signup page: no secret, no registrant data. Includes the
      // authoritative orgId/env/outing + scoring format + schedule inputs so the Worker can verify
      // isolation and show approved event info.
      // P18 M6: a place that opens before the first score goes to the first in line; once golfers are out, staff decide
      const fillUp = (): number => (st?.retired || Object.values(st?.scores || {}).some((x: any) => x && Object.keys(x).length) ? 0 : store.fillOpenings());
      if (seg === "public-config" && request.method === "GET") {
        const cfg = store.getConfig();
        const c = store.counts();
        const spotsRemaining = cfg.capacity == null ? null : Math.max(0, cfg.capacity - c.registered);
        const fmtOn = st?.formats && typeof st.formats === "object" ? Object.keys(st.formats).filter((k) => st.formats[k]) : [];
        return Response.json({
          enabled: cfg.enabled, mode: cfg.mode, teamSize: cfg.teamSize,
          collectEmail: cfg.collectEmail, collectPhone: cfg.collectPhone, deadline: cfg.deadline,
          waitlist: cfg.waitlist, autoFill: cfg.autoFill, capacity: cfg.capacity, walkupMode: cfg.walkupMode,
          counts: { registered: c.registered, waitlisted: c.waitlisted }, spotsRemaining,
          courseName: st?.courseName || null, outingName: st?.name || null,
          formats: fmtOn, teamMode: st?.teamMode || null,
          orgId: selfOrgId || null, env: selfEnv, outing: isOuting,
        }, { headers: { "cache-control": "no-store" } });
      }
      // Authoritative signup-secret verification (F2): the presented secret must match the CURRENT
      // stored hash AND enabled — not merely "enabled". Returns the current generation too.
      if (seg === "verify-signup" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const ok = b?.signupSecret != null ? await store.verifySignupSecret(String(b.signupSecret)) : false;
        return Response.json({ ok, nonce: store.signupNonce(), orgId: selfOrgId || null, env: selfEnv, outing: isOuting }, { headers: { "cache-control": "no-store" } });
      }
      // A.3 Phase 2 — PUBLIC group check-in. A golfer scans the group's QR, sees their foursome, and taps a
      // name to check that golfer in (self-serve; one person can check in several). NO auth, NO secrets, NO
      // scoring access: this only flips the registration check-in flag, and only for golfers who are members
      // of the named playing group. It is reached exclusively through the Worker's public, pub-resolved,
      // env-gated, rate-limited /api/reg/group-checkin route. Behind the blanket retired gate (410 above).
      if (seg === "group-checkin" && request.method === "POST") {
        const ncs = { "cache-control": "no-store" } as const;
        const b = await request.json<any>().catch(() => ({}));
        const g = /^\d{1,3}$/.test(String(b.group ?? "")) ? String(parseInt(String(b.group))) : "";
        if (!g) return Response.json({ ok: false, error: "bad-group" }, { status: 400, headers: ncs });
        const state = await this.ctx.storage.get<any>("state");
        if (!state || !state.outing) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: ncs });
        const memberIds = new Set((state.players || []).filter((p: any) => String(p.group ?? "") === g && p.gid).map((p: any) => String(p.gid)));
        if (b.action === "checkin") {
          const golferId = String(b.golferId || "");
          if (!golferId || !memberIds.has(golferId)) return Response.json({ ok: false, error: "not-in-group" }, { status: 404, headers: ncs });
          if (!store.setCheckin(golferId, b.checkedIn === true)) return Response.json({ ok: false, error: "not-eligible" }, { status: 409, headers: ncs });
        }
        // A.3 Phase 3 — "enter": the OUTING group-scoring handoff. A golfer who reached this group (via its
        // check-in QR) opens the group's shared scorecard. We mint the SAME per-pid scoring credential (sk)
        // the pass flow mints — mint-once — but keyed off GROUP MEMBERSHIP instead of a pass secret. This is
        // deliberately scoped to OUTINGS only; the per-player pass path other round types rely on is
        // untouched. A verified member can score the whole group (scramble team ball or any member's ball),
        // so the device may enter as any member of the group.
        // A.3 Phase A — Contract E: the check-in "enter"-to-credential bypass is REMOVED. Check-in NEVER
        // grants scoring. Scoring access now requires a separate secure claim (a slot-specific personal
        // invitation, a legacy pass, or a staff-assisted claim). Older clients that still call "enter" fail
        // safe: they receive an explicit refusal, no credential and no scoring code.
        if (b.action === "enter") {
          return Response.json({ ok: false, error: "scoring-requires-claim" }, { status: 403, headers: ncs });
        }
        const reg = new Map<string, { name: string; checkedIn: boolean }>();
        for (const r of store.listRegistrations({ all: true, status: "registered" }).registrations)
          for (const gg of r.golfers) reg.set(String(gg.id), { name: String(gg.name), checkedIn: String(gg.checkin || "none") === "checkedin" });
        // A.3 Phase A — account-aware view. "taken" = the slot is claimed or a guest (so a golfer sees which
        // spots are free); it leaks no account identity. "mine" is set only for the slot owned by the
        // Worker-verified viewer account (b.viewerAccountId), so a returning golfer resumes directly.
        const viewer = String(b.viewerAccountId || "");
        const golfers = (state.players || []).filter((p: any) => String(p.group ?? "") === g && p.gid)
          .map((p: any) => {
            const own = store.ownershipOf(String(p.gid));
            const mine = !!(viewer && own && own.accountId === viewer);
            return { golferId: String(p.gid), name: reg.get(String(p.gid))?.name || String(p.name), checkedIn: !!reg.get(String(p.gid))?.checkedIn, taken: !!own && (own.state === "claimed" || own.state === "guest"), mine, pending: mine && own!.state === "pending", resumable: false };
          });
        // D4 — for the viewer's OWN slot only, mark it resumable when a scoring credential already exists to
        // re-home to this device (so a returning owner can recover scoring without staff). Never exposed for
        // other golfers' slots, so no scoring-state of anyone else leaks.
        if (viewer) for (const gg of golfers) {
          if (!gg.mine) continue;
          const ci = store.claimInfo(gg.golferId);
          gg.resumable = !!(ci?.pid && (await this.ctx.storage.get<string>("sk:" + ci.pid)));
        }
        if (!golfers.length) return Response.json({ ok: false, error: "empty-group" }, { status: 404, headers: ncs });
        return Response.json({ ok: true, outingName: state?.name || null, courseName: state?.courseName || null, groupLabel: (state?.groupNames && state.groupNames[g]) || `Group ${g}`, groupNum: g, start: (state?.groupStarts && state.groupStarts[g]) || null, golfers }, { headers: ncs });
      }

      // D-entry — unified Join flow identify step. A golfer who entered the outing CODE (not a group QR)
      // searches for their own name across the field (candidate identification only — no presence, no
      // scoring). Returns PII-minimal matches (name + their group), account-aware (mine/taken) when signed
      // in, so the golfer is routed to their group's account-aware check-in. Requires a search term (never
      // dumps the roster), caps results, and leaks no account identity. Public: reached through the Worker's
      // pub-resolved, env-gated, rate-limited /api/reg/find route.
      if (seg === "find-candidate" && request.method === "POST") {
        const ncs = { "cache-control": "no-store" } as const;
        const b = await request.json<any>().catch(() => ({}));
        const q = String(b.name || "").trim().toLowerCase();
        if (q.length < 2) return Response.json({ ok: false, error: "need-name" }, { status: 400, headers: ncs });
        const state = await this.ctx.storage.get<any>("state");
        const viewer = String(b.viewerAccountId || "");
        const groupOf = new Map<string, any>();
        for (const p of (state?.players || [])) if (p.gid) groupOf.set(String(p.gid), p.group ?? null);
        const matches: any[] = [];
        for (const r of store.listRegistrations({ all: true, status: "registered" }).registrations) {
          for (const gg of r.golfers) {
            const gid = String(gg.id);
            if (!String(gg.name).toLowerCase().includes(q)) continue;
            const own = store.ownershipOf(gid);
            const placed = groupOf.has(gid);
            // Include a registered-but-unplaced golfer (e.g. a just-added walk-up awaiting group placement) so
            // they are never a dead end — the client shows "see the starter for your group" rather than nothing.
            matches.push({ golferId: gid, name: String(gg.name), group: placed ? groupOf.get(gid) : null, placed, taken: !!own && (own.state === "claimed" || own.state === "guest"), mine: !!(viewer && own && own.accountId === viewer) });
            if (matches.length >= 12) break;
          }
          if (matches.length >= 12) break;
        }
        return Response.json({ ok: true, outingName: state?.name || null, courseName: state?.courseName || null, matches }, { headers: ncs });
      }

      // D5 — public walk-up self-add from the Join flow, when no candidate slot fit. Behavior follows the
      // staff-configured walkupMode. 'staff': refused (ask the pro shop). 'pending': a self-request queued
      // for staff approval. 'open': immediate self-registration. Both self paths enforce capacity, waitlist
      // and duplicate prevention. No scoring is granted — the golfer still identifies + claims as usual.
      if (seg === "walkup" && request.method === "POST") {
        const ncs = { "cache-control": "no-store" } as const;
        const b = await request.json<any>().catch(() => ({}));
        const name = String(b.name || "").trim();
        const accountId = String(b.accountId || "") || null;
        const force = b.confirm === true; // the golfer confirmed they are a distinct person (same-name warning)
        const now = Date.now();
        const mode = store.getConfig().walkupMode;
        if (mode === "staff") return Response.json({ ok: false, error: "staff-only" }, { status: 403, headers: ncs });
        if (mode === "pending") {
          const r = store.addWalkupRequest(name, accountId, now, force);
          if (!r.ok) return Response.json({ ok: false, error: r.error, needsConfirm: r.error === "duplicate" }, { status: r.error === "duplicate" ? 409 : 400, headers: ncs });
          return Response.json({ ok: true, pending: true, id: r.id }, { headers: ncs });
        }
        // Idempotency — derive stable hashes from a client opId so a retry / lost-response replays the same
        // registration instead of duplicating it.
        const opId = String(b.opId || "").slice(0, 80);
        const hashes = opId ? { idemKeyHash: await sha256Hex("walkup:idem:" + opId), payloadHash: await sha256Hex("walkup:pl:" + opId + ":" + name.toLowerCase()), mgmtHash: await sha256Hex("walkup:mg:" + opId) } : undefined;
        const r = store.walkupRegister(name, accountId, now, force, hashes);
        if (!r.ok) { const code = r.error === "duplicate" ? 409 : r.error === "capacity" ? 409 : 400; return Response.json({ ok: false, error: r.error, needsConfirm: r.error === "duplicate" }, { status: code, headers: ncs }); }
        // Seat a registered walk-up immediately so they aren't stranded (waitlisted golfers are not placed).
        const pl = r.status === "registered" ? await this.autoPlaceGolfer(store, r.golferId) : { group: null, placed: false };
        return Response.json({ ok: true, pending: false, status: r.status, golferId: r.golferId, group: pl.group, placed: pl.placed }, { headers: ncs });
      }

      // A.3 Phase A — account candidate selection / claim. Reached ONLY through the Worker's
      // account-authenticated, pub-resolved /api/reg/claim route, so accountId here is already verified.
      // "select" marks a candidate (pending) — candidate identification only, with NO ownership and NO
      // scoring credential. "confirm-invite" finalizes a claim after the Worker verified a valid personal
      // invitation. Behind the blanket retired gate above.
      if (seg === "claim" && request.method === "POST") {
        const ncs = { "cache-control": "no-store" } as const;
        const b = await request.json<any>().catch(() => ({}));
        const golferId = String(b.golferId || "");
        if (!golferId) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: ncs });
        const now = Date.now();
        // "guest": mark the slot as a recoverable guest with a HASHED token (no account). Reached only after
        // a valid anonymous invitation redeem, so slot access is already proven.
        if (b.action === "guest") {
          const token = String(b.guestToken || "");
          if (token.length < 16) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: ncs });
          const r = await store.setGuest(golferId, token, now);
          return Response.json(r.ok ? { ok: true, state: "guest", golferId } : { ok: false, error: r.error }, { status: r.ok ? 200 : 409, headers: ncs });
        }
        const accountId = String(b.accountId || "");
        if (!accountId) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: ncs });
        if (b.action === "select") {
          const r = store.candidateSelect(golferId, accountId, now);
          if (!r.ok) return Response.json({ ok: false, error: r.error }, { status: 409, headers: ncs });
          return Response.json({ ok: true, state: "pending", golferId }, { headers: ncs });
        }
        // Candidate cancellation / wrong-selection recovery — release the caller's own pending reservation.
        if (b.action === "cancel") {
          const r = store.cancelCandidate(golferId, accountId);
          if (!r.ok) return Response.json({ ok: false, error: r.error }, { status: 409, headers: ncs });
          return Response.json({ ok: true, state: "open", golferId }, { headers: ncs });
        }
        if (b.action === "confirm-invite" && b.inviteOk === true) {
          const r = store.claimSlot(golferId, accountId, "invite", false, now);
          if (!r.ok) return Response.json({ ok: false, error: r.error }, { status: 409, headers: ncs });
          return Response.json({ ok: true, state: "claimed", golferId }, { headers: ncs });
        }
        // "attach": a guest attaches their account — requires PROOF of guest ownership (the recovery token)
        // AND an authenticated destination account. Converts guest -> claimed, linking the account.
        if (b.action === "attach") {
          const token = String(b.guestToken || "");
          if (token.length < 16) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: ncs });
          if (!(await store.verifyGuest(golferId, token))) return Response.json({ ok: false, error: "guest-proof-failed" }, { status: 403, headers: ncs });
          const r = store.attachGuest(golferId, accountId, now);
          if (!r.ok) return Response.json({ ok: false, error: r.error }, { status: 409, headers: ncs });
          return Response.json({ ok: true, state: "claimed", golferId }, { headers: ncs });
        }
        return Response.json({ ok: false, error: "bad-action" }, { status: 400, headers: ncs });
      }

      // D4 — account-based scoring recovery. Reached ONLY through the Worker's account-authenticated,
      // pub-resolved /api/reg/resume route, so accountId here is already verified. The signed-in account must
      // OWN this claimed slot (resumeEligibility). Contract-preserving: ownership alone NEVER mints scoring —
      // recovery only RE-HOMES an already-minted credential to a new device. A slot that was claimed but never
      // scored returns scoring:false (the owner is recognized but must open their personal invitation to begin
      // scoring). When a credential exists, it is rotated (fresh sk) and the old device is invalidated
      // (last-writer-wins), and the claim is re-bound to this device so a later reload here recovers.
      // P14-C — Worker-internal: does this account still have a place here (its own slot, or the group it signed up)?
      if (seg === "mine" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({})), st = await this.ctx.storage.get<any>("state"), own = store.holds(String(b.accountId || ""), null);
        return Response.json({ ok: true, own, on: own || (!!b.regId && store.holds("", String(b.regId))), course: st?.courseName || null, ...(store.standing(String(b.accountId || ""), b.regId ? String(b.regId) : null) || {}) });
      }
      if (seg === "account-resume" && request.method === "POST") {
        const ncs = { "cache-control": "no-store" } as const;
        const b = await request.json<any>().catch(() => ({}));
        const golferId = String(b.golferId || ""), accountId = String(b.accountId || ""), recovery = String(b.recovery || "");
        if (!golferId || !accountId) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: ncs });
        const el = store.resumeEligibility(golferId, accountId);
        if (!el.ok) { const code = el.error === "not_owner" ? 403 : 409; return Response.json({ ok: false, error: el.error }, { status: code, headers: ncs }); }
        const state = await this.ctx.storage.get<any>("state");
        const player = (state?.players || []).find((p: any) => p.id === el.pid);
        if (!player) return Response.json({ ok: false, error: "not-on-roster" }, { status: 409, headers: ncs });
        const hadSk = !!(await this.ctx.storage.get<string>("sk:" + el.pid));
        if (!hadSk) return Response.json({ ok: true, scoring: false, pid: el.pid, name: player.name, group: player.group ?? null, outingName: state?.name || null, courseName: state?.courseName || null }, { headers: ncs });
        // Re-home the device binding CONDITIONALLY — bindDevice writes only if the account still owns the
        // slot, so a failed recovery never alters a legitimate binding. If it couldn't bind, ownership changed
        // under us (staff reopen/revoke/cancel or another recovery) — abort without minting.
        if (recovery.length >= 16) {
          const bound = await store.bindDevice(golferId, accountId, recovery, Date.now());
          if (!bound) return Response.json({ ok: false, error: "slot-changed" }, { status: 409, headers: ncs });
        }
        // Final synchronous ownership re-check immediately before the credential write, with no await between
        // this check and the put — closes the remaining async window so a credential is never minted onto a
        // slot the account no longer owns.
        const el2 = store.resumeEligibility(golferId, accountId);
        if (!el2.ok || el2.pid !== el.pid) return Response.json({ ok: false, error: el2.ok === true ? "slot-changed" : el2.error }, { status: 409, headers: ncs });
        const sk = crypto.randomUUID().replace(/-/g, "");
        await this.ctx.storage.put("sk:" + el.pid, sk);      // rotate the credential value
        this.invalidateCred(el.pid);                          // kick the prior device's live sockets
        return Response.json({ ok: true, scoring: true, sk, pid: el.pid, name: player.name, group: player.group ?? null, outingName: state?.name || null, courseName: state?.courseName || null }, { headers: ncs });
      }

      // Full config (internal; may include the signup hash) — only the Worker reads this.
      if (seg === "config-get" && request.method === "GET") return Response.json(store.getConfig());

      // ---- staff mutations: LIVE staff authorization revalidated at THIS boundary (F1) ----
      // TEST-ONLY (env-gated, inert in production): arm a one-shot "lost KV write" fault for the next
      // state mutation, so tests can inject a real interrupted-write failure (R2-F2). 404 unless TEST_MODE.
      if (seg === "__fault" && request.method === "POST") {
        if ((this.env as any).TEST_MODE !== "1") return new Response("Not found", { status: 404 });
        await this.ctx.storage.put("__skipput", true);
        return Response.json({ ok: true, armed: true }, { headers: { "cache-control": "no-store" } });
      }
      if (seg === "config-set" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const set = store.setConfig(b?.patch || {}); if (set.ok) fillUp();
        return Response.json(set);
      }
      if (seg === "rotate" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        // F6 — the secret is DETERMINISTICALLY DERIVED from an env key + orgId + code + generation, so it
        // can be redisplayed later WITHOUT rotation, yet only its hash + the generation are stored (never
        // a secret at rest). Rotation bumps the generation (a new secret), invalidating old links.
        const rot = await store.rotateSignupSecret(this.env.ADMIN_KEY, selfOrgId, String(b.code || ""));
        await this.markManaged(); // F5 — opening signup makes this outing registration-managed (sticky)
        return Response.json(rot);
      }
      // F6 — authorized REDISPLAY of the current signup link's secret, without rotating it. Re-derives
      // from the env key + current generation; returns nothing if signup is closed or not derivable.
      if (seg === "show-link" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        return Response.json(await store.deriveCurrentSecret(this.env.ADMIN_KEY, selfOrgId, String(b.code || "")), { headers: { "cache-control": "no-store" } });
      }
      if (seg === "disable" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        return Response.json(store.disableSignup());
      }
      // F2 — atomic per-outing reset step: disable signup (clears the hash + bumps the generation) AND
      // purge all registration data in ONE request turn, so a concurrent signup/staff create cannot slip
      // between disable and purge. A.2f-F1 — this now performs a COMPLETE, idempotent RETIREMENT of the
      // sandbox outing at the authoritative Durable Object boundary (not just the registration purge):
      //   1. set the sticky `retired` flag FIRST — the gate that blocks every live/reconnecting scoring,
      //      self-join, coordinator claim, GPS and public-redeem path for this outing from here on;
      //   2. disable signup + purge ALL registration (contact, claims, idem) and bump the signup generation;
      //   3. REVOKE every issued scoring credential (sk:*) and CLEAR all precise GPS + sharing consent
      //      (pos:*, share:*), plus in-memory GPS caches;
      //   4. drop the coordinator token so no coordinator path survives;
      //   5. TERMINATE every live socket (tell it `retired`, then close).
      // Historical scores (state.scores) are RETAINED but are now inaccessible through the retired link.
      // Idempotent: re-running is safe (already-deleted keys are no-ops; the flag stays set).
      if (seg === "reset-outing" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        if (selfEnv !== "test") return Response.json({ ok: false, error: "reset-only-on-test" }, { status: 403, headers: { "cache-control": "no-store" } });
        this.retiredNow = true;                                 // (0) synchronous in-memory gate — set BEFORE any await
        const state = (await this.ctx.storage.get<any>("state")) || {};
        state.retired = true;                                   // (1) authoritative, sticky gate — persisted next
        await this.ctx.storage.put("state", state);
        store.disableSignup();                                  // (2) registration containment
        store.purgeAll();
        for (const prefix of ["sk:", "pos:", "share:", "prog:"]) { // (3) revoke credentials + clear GPS/consent/progression
          const keys = await this.ctx.storage.list({ prefix });
          for (const k of keys.keys()) await this.ctx.storage.delete(k);
        }
        this.lastStore = {}; this.clearedAt = {};               // in-memory GPS caches
        await this.ctx.storage.delete("adminToken");            // (4) no coordinator path survives
        for (const ws of this.ctx.getWebSockets()) {            // (5) terminate live sockets
          try { ws.send(JSON.stringify({ type: "retired" })); } catch { /* */ }
          try { ws.close(1000, "retired"); } catch { /* */ }
        }
        this.spect.endAll("ended"); // SPECT
        const c = store.counts();
        const skLeft = (await this.ctx.storage.list({ prefix: "sk:" })).size;
        const posLeft = (await this.ctx.storage.list({ prefix: "pos:" })).size;
        const contained = c.total === 0 && skLeft === 0 && posLeft === 0;
        return Response.json({ ok: contained, retired: true, remaining: c.total, skLeft, posLeft }, { headers: { "cache-control": "no-store" } });
      }
      if (seg === "counts" && request.method === "GET") return Response.json(store.counts());

      // Public create — hashing done here (server-side) from raw client inputs; the authoritative
      // signup/deadline/capacity checks run inside RegStore's transaction (F3).
      if (seg === "create" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const idemKeyHash = await sha256Hex(String(b.idemKey || ""));
        const payloadHash = await sha256Hex(normalizePayload({ teamName: b.teamName ?? null, golfers: b.golfers, kind: b.kind ?? null }));
        const mgmtHash = await sha256Hex(String(b.mgmtSecret || ""));
        const presentedSignupHash = b.signupSecret != null ? await sha256Hex(String(b.signupSecret)) : undefined;
        const r = store.createRegistration({
          idemKeyHash, payloadHash, mgmtHash, teamName: b.teamName ?? null, golfers: b.golfers, kind: b.kind, now: Date.now(),
          isStaff: !!b.isStaff, presentedSignupHash, forceWaitlist: !!b.forceWaitlist,
        });
        return Response.json(r, { headers: { "cache-control": "no-store" } });
      }

      // Self-management (registrant holds the management secret). Survives signup rotation/closure.
      if (seg === "manage-view" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const mgmtHash = await sha256Hex(String(b.mgmtSecret || ""));
        if (!b.regId || !store.authRegistration(String(b.regId), mgmtHash)) return Response.json({ ok: false, error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
        const reg = store.getRegistration(String(b.regId));
        return Response.json({ ok: !!reg, registration: reg }, { headers: { "cache-control": "no-store" } });
      }
      // F1 — independent recovery: locate the registration by the client-held secret alone (no regId,
      // no signup link). Read-only; never creates. A purged registration simply isn't found.
      if (seg === "recover" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const mgmtHash = await sha256Hex(String(b.mgmtSecret || ""));
        const regId = store.findByMgmt(mgmtHash);
        if (!regId) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: { "cache-control": "no-store" } });
        return Response.json({ ok: true, regId, registration: store.getRegistration(regId) }, { headers: { "cache-control": "no-store" } });
      }
      if (seg === "manage-cancel" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const mgmtHash = await sha256Hex(String(b.mgmtSecret || ""));
        if (!b.regId || !store.authRegistration(String(b.regId), mgmtHash)) return Response.json({ ok: false, error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
        const changed = store.cancelRegistration(String(b.regId)); if (changed) fillUp();
        return Response.json({ ok: true, changed }, { headers: { "cache-control": "no-store" } });
      }

      // ---- A.2c/A.2d staff operations: LIVE action-specific authorization at THIS boundary (F1) ----
      const nos = { "cache-control": "no-store" } as const;
      if (seg === "staff-list" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "view"); if (deny) return deny;
        const page = store.listRegistrations({ limit: b.limit, offset: b.offset, search: b.search, status: b.status, includeContact: !!b.includeContact });
        return Response.json({ ok: true, ...page, counts: store.counts(), audit: b.includeAudit ? store.auditLog(20) : undefined }, { headers: nos });
      }
      if (seg === "staff-mutate" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const act = String(b.action || "");
        const perm: OrgAction = act === "checkin" ? "checkIn" : "manageEvents"; // everything else = manageEvents
        const deny = await requireStaff(b, perm); if (deny) return deny;
        const now = Date.now();
        switch (act) {
          case "updateTeam": return Response.json({ ok: store.updateTeamName(String(b.regId), b.teamName ?? null) }, { headers: nos });
          case "updateGolfer": return Response.json({ ok: store.updateGolfer(String(b.golferId), b.patch || {}) }, { headers: nos });
          case "addGolfer": return Response.json(store.addGolfer(String(b.regId), { name: String(b.name || ""), email: b.email ?? null, phone: b.phone ?? null }, now), { headers: nos });
          case "removeGolfer": { const r = store.removeGolfer(String(b.golferId)); return Response.json({ ...r, filled: r.ok ? fillUp() : 0 }, { headers: nos }); }
          case "cancel": { const changed = store.cancelRegistration(String(b.regId)); return Response.json({ ok: true, changed, filled: changed ? fillUp() : 0 }, { headers: nos }); }
          case "delete": { const ok = store.deleteRegistration(String(b.regId)); return Response.json({ ok, filled: ok ? fillUp() : 0 }, { headers: nos }); }
          case "promote": return Response.json(store.promoteRegistration(String(b.regId), { override: !!b.override, actor: String(b.actorId || "") }), { headers: nos });
          case "promoteNext": return Response.json(store.promoteNext({ actor: String(b.actorId || "") }), { headers: nos });
          case "checkin": return Response.json({ ok: store.setCheckin(String(b.golferId), !!b.checkedIn) }, { headers: nos });
          case "purgeContact": return Response.json({ ok: true, n: store.purgeContact() }, { headers: nos });
          // Retry-safe staff walk-in: the Worker supplies a stable opId → idempotency key, so a retried
          // create does not duplicate. Never silently oversells (no overrideCapacity).
          case "create": {
            const idemKeyHash = await sha256Hex("staff:" + (b.opId || crypto.randomUUID()));
            const r = store.createRegistration({
              idemKeyHash, payloadHash: await sha256Hex(normalizePayload({ teamName: b.teamName ?? null, golfers: b.golfers, kind: b.kind ?? null })),
              mgmtHash: await sha256Hex(genToken(32)), teamName: b.teamName ?? null, golfers: b.golfers, kind: b.kind, now, isStaff: true, forceWaitlist: !!b.forceWaitlist,
            });
            return Response.json(r, { headers: nos });
          }
          default: return Response.json({ ok: false, error: "bad-action" }, { status: 400, headers: nos });
        }
      }
      // F5 — CSV import. Rows group into TEAM registrations by an explicit team column (never by name).
      // Duplicate NAMES are warnings only (same-name golfers are allowed when staff choose to include
      // them). Preview validates; commit RE-VALIDATES against current config/roster, is retry-safe via a
      // per-group idempotency key (client importId + group key), and reports created/waitlisted/skipped/
      // failed per group with reasons — never silently discarding invalid rows or capacity failures.
      if (seg === "staff-import" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const rows: any[] = Array.isArray(b.rows) ? b.rows.slice(0, 500) : [];
        if (Array.isArray(b.rows) && b.rows.length > 500) return Response.json({ ok: false, error: "too-many-rows" }, { status: 400, headers: nos });
        // group by explicit team column
        type Grp = { key: string; kind: "individual" | "team"; teamName: string | null; members: { name: string; email: string | null; phone: string | null }[]; rows: number[] };
        const groups: Grp[] = []; const byTeam = new Map<string, Grp>();
        rows.forEach((row, i) => {
          const name = String(row?.name ?? "").trim();
          const team = String(row?.teamName ?? "").trim();
          const m = { name, email: (row?.email != null ? String(row.email).trim() || null : null), phone: (row?.phone != null ? String(row.phone).trim() || null : null) };
          if (team) { let g = byTeam.get(team.toLowerCase()); if (!g) { g = { key: "team:" + team.toLowerCase(), kind: "team", teamName: team, members: [], rows: [] }; byTeam.set(team.toLowerCase(), g); groups.push(g); } g.members.push(m); g.rows.push(i); }
          else groups.push({ key: "row:" + i, kind: "individual", teamName: null, members: [m], rows: [i] });
        });
        const cfg0 = store.getConfig();
        const existing = store.activeNamesLower();
        const validateGrp = (g: Grp, cfg: any) => validateSubmission(cfg, g.teamName, g.members, g.kind);
        if (!b.commit) {
          const preview = rows.map((row, i) => {
            const g = groups.find((x) => x.rows.includes(i))!;
            const v = validateGrp(g, cfg0);
            const nameL = String(row?.name || "").trim().toLowerCase();
            const dup = nameL ? existing.has(nameL) : false;
            return { row: i, name: row?.name ?? "", team: g.teamName, group: g.key, ok: v.ok, error: v.ok ? null : (v as any).reason, duplicate: dup, duplicateOf: dup ? "roster" : null };
          });
          return Response.json({ ok: true, preview, groups: groups.length, valid: preview.filter((p) => p.ok).length, duplicates: preview.filter((p) => p.duplicate).length }, { headers: nos });
        }
        // commit — staff explicitly choose which GROUPS to include (by key); default = all valid groups.
        const include: Set<string> | null = Array.isArray(b.includeGroups) ? new Set(b.includeGroups) : null;
        const results: any[] = []; let created = 0, waitlisted = 0, skipped = 0, failed = 0;
        const now = Date.now();
        for (const g of groups) {
          if (include && !include.has(g.key)) { skipped++; results.push({ group: g.key, team: g.teamName, rows: g.rows, status: "skipped" }); continue; }
          const v = validateGrp(g, store.getConfig()); // RE-VALIDATE at commit (roster/config may have changed)
          if (!v.ok) { failed++; results.push({ group: g.key, team: g.teamName, rows: g.rows, status: "failed", reason: (v as any).reason }); continue; }
          const idemKeyHash = await sha256Hex("imp:" + String(b.importId || "") + ":" + g.key);
          const r = store.createRegistration({ idemKeyHash, payloadHash: await sha256Hex(normalizePayload({ teamName: g.teamName, golfers: g.members, kind: g.kind })), mgmtHash: await sha256Hex(genToken(32)), teamName: g.teamName, golfers: g.members, kind: g.kind, now, isStaff: true });
          if (r.ok) { created++; if (r.status === "waitlisted") waitlisted++; results.push({ group: g.key, team: g.teamName, rows: g.rows, status: r.status, replay: r.replay }); }
          else { failed++; results.push({ group: g.key, team: g.teamName, rows: g.rows, status: "failed", reason: (r as any).error }); }
        }
        return Response.json({ ok: true, created, waitlisted, skipped, failed, results }, { headers: nos });
      }
      if (seg === "staff-export" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return new Response("forbidden", { status: 403 });
        return new Response(store.exportRows(!!b.includeContact), { headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "no-store" } });
      }

      // ============================ A.2d — scoring integration ============================
      // The registration roster (SQLite) and the live scoring roster (KV `state.players` + `sk:*`) live in
      // THIS same GolfRound object, so assignment is a local, consistent operation. A registered golfer is
      // bound to a STABLE scoring pid (one-to-one). Assignment creates the scoring-roster slot but mints NO
      // sk — a golfer only gets a GPS/scoring credential by redeeming their derived claim (`claim-redeem`),
      // and that sk is minted ONCE and never overwritten (Stage A security preserved). Check-in (A.2c)
      // grants nothing here. Playing GROUP is a scoring-roster attribute, independent of registration teams.

      // Stable one-to-one assignment of a registered golfer to a scoring slot + playing group. Reuses the
      // golfer's existing pid if already assigned (idempotent; a re-assign after unassign re-attaches the
      // SAME pid, so scores/history are never detached from an unchanged valid assignment). Issues/refreshes
      // the derived claim bound to that pid. Returns the (re-derivable) claim secret for a single card.
      if (seg === "assign" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const golferId = String(b.golferId || "");
        const g = store.getGolfer(golferId);
        if (!g) return Response.json({ ok: false, error: "no-golfer" }, { status: 404, headers: nos });
        if (g.status !== "registered") return Response.json({ ok: false, error: "not-eligible" }, { status: 409, headers: nos });
        // A2e-1 — validate the group identifier: a playing group is a positive integer 1..MAX_GROUPS (no
        // free-form labels), so it can never address an unbounded/absurd group. override is a STRICT boolean.
        let group: string | undefined;
        if (b.group != null && String(b.group) !== "") {
          if (!/^\d{1,3}$/.test(String(b.group))) return Response.json({ ok: false, error: "bad-group" }, { status: 400, headers: nos });
          const n = parseInt(String(b.group));
          if (n < 1 || n > MAX_GROUPS) return Response.json({ ok: false, error: "bad-group", max: MAX_GROUPS }, { status: 400, headers: nos });
          group = String(n);
        }
        const override = b.override === true; // strict boolean — a truthy string cannot override the cap
        // F3 — DETERMINISTIC pid derived from the (stable, unique) golferId. Two concurrent assigns of the
        // same golfer converge on the SAME pid (no duplicate/orphan); a re-assign after a crash/unassign
        // re-attaches the same pid (scores preserved). R2-F2: claim issuance + player upsert both run inside
        // the serialized state block, so a concurrent score can't be clobbered and two assigns can't
        // interleave; the SQL+KV pair is recoverable by re-running assign (idempotent find-or-insert).
        const pid = store.claimInfo(golferId)?.pid || ("gp_" + (await sha256Hex("pid:" + golferId)).slice(0, 18));
        let outcome: any = null;
        const res = await this.mutateState(async (state) => {
          state.regManaged = true; // F5 — sticky
          // A2e-1 — enforce the event group-size cap for a NEW placement OR a MOVE into a DIFFERENT group
          // (excluding the player themselves), unless staff explicitly override. A move within the same
          // group never trips the cap.
          if (group != null) {
            const cur = state.players.find((p: any) => p.id === pid);
            const movingIntoDifferent = !cur || String(cur.group ?? "") !== group;
            if (movingIntoDifferent) {
              const cap = Math.max(1, Math.min(8, parseInt(state.groupSize) || 4));
              const inGroup = state.players.filter((p: any) => p.id !== pid && String(p.group ?? "") === group).length;
              if (inGroup >= cap && !override) { outcome = { ok: false, error: "group-full", cap }; return; }
            }
          }
          // A.2f-F2 — enforce the managed-roster ceiling on EVERY insertion path, not only autofill. A NEW
          // placement (this pid is not already on the roster) past MAX_PLAYERS is refused before a claim is
          // issued; a re-assign/move of an existing player never trips it.
          const isNewPlacement = !state.players.some((p: any) => p.id === pid);
          if (isNewPlacement && state.players.length >= MAX_PLAYERS) { outcome = { ok: false, error: "roster-full", cap: MAX_PLAYERS }; return; }
          const issued = await store.issueClaim(golferId, pid, Date.now(), { adminKey: this.env.ADMIN_KEY, code: String(b.code || "") });
          if (!issued.ok) { outcome = { ok: false, error: issued.error }; return; }
          const i = state.players.findIndex((p: any) => p.id === pid);
          // F4 — handicap UNSET on a new slot (never a silent 0); a re-assign keeps an already-set handicap.
          if (i >= 0) state.players[i] = { ...state.players[i], gid: golferId, name: g.name.slice(0, 24), ...(group != null ? { group } : {}) };
          else state.players.push({ id: pid, gid: golferId, name: g.name.slice(0, 24), hcp: 0, hcpSet: false, src: "staff", ...(group ? { group } : {}) });
          outcome = { ok: true, pid, gen: issued.gen, group: group ?? null, secret: issued.secret, deterministic: issued.deterministic };
        });
        if (!res) return Response.json({ ok: false, error: "no-state" }, { status: 409, headers: nos });
        if (!outcome.ok) return Response.json(outcome, { status: 409, headers: nos });
        // A2e-3 — if the roster write did not persist, do NOT report a completed assignment (the claim may
        // have committed; a retry reconciles via fullyAssignedGolferIds).
        if (!res.persisted) return Response.json({ ok: false, error: "write-failed" }, { status: 500, headers: nos });
        this.broadcast({ type: "state", state: res.state });
        return Response.json(outcome, { headers: nos });
      }

      // Unassign a golfer from scoring. SCORE-SAFE: if the slot has ANY recorded scores, the player and
      // scores are PRESERVED on the roster and only the credential is revoked (sk purged, GPS cleared) —
      // never a silent score deletion. If the slot is unscored, the empty slot is removed. A later
      // re-assign of the same golfer re-attaches the same pid (and its scores, if kept).
      if (seg === "unassign" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const golferId = String(b.golferId || "");
        const info = store.claimInfo(golferId);
        if (!info || !info.pid) return Response.json({ ok: true, changed: false, note: "not-assigned" }, { headers: nos });
        const pid = info.pid;
        // A2e-3 — unassign must be as recoverable as assign. The "done" state is: claim revoked AND no sk AND
        // the player either removed (unscored) or kept (scored). We compute that BEFORE short-circuiting, so
        // a retry after a failed/partial unassign (e.g. the player-removal write was lost) still completes.
        const skBefore = await this.ctx.storage.get<string>("sk:" + pid);
        const stateNow = await this.ctx.storage.get<any>("state");
        const onRoster0 = (stateNow?.players || []).some((p: any) => p.id === pid);
        const scored0 = !!(stateNow?.scores?.[pid] && Object.keys(stateNow.scores[pid]).length);
        if (info.revoked && !skBefore && (onRoster0 === scored0)) {
          return Response.json({ ok: true, changed: false, note: "already-unassigned", scored: scored0 }, { headers: nos });
        }
        if (!info.revoked) store.revokeClaimRotate(golferId); // A2e-2 — revoke + bump generation + clear binding
        await this.purgePlayer(pid); // idempotent: revoke sk + clear GPS/markers
        // Serialized (R2-F2): decide scored-vs-unscored and remove the empty slot against the LIVE state.
        let scored = false;
        const res = await this.mutateState((state) => {
          scored = !!(state.scores?.[pid] && Object.keys(state.scores[pid]).length);
          if (!scored) state.players = (state.players || []).filter((p: any) => p.id !== pid);
        });
        if (res && !res.persisted) return Response.json({ ok: false, error: "write-failed" }, { status: 500, headers: nos }); // A2e-3 — retry reconciles
        if (res) this.broadcast({ type: "state", state: res.state });
        this.broadcast({ type: "posClear", id: pid });
        return Response.json({ ok: true, changed: true, kept: scored, scored }, { headers: nos });
      }

      // A.2h — PLACE a golfer into a playing group (membership only; NO credential issued). Adds a pool
      // golfer or MOVES an existing member. Moving/placing never touches the scoring claim, so a valid pass
      // is never rotated by a group change. Capacity-aware (override to exceed). This is the decoupled
      // counterpart to `assign` (which also issues a claim); the new UI uses `place` + explicit issuance.
      if (seg === "place" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const golferId = String(b.golferId || "");
        const g = store.getGolfer(golferId);
        if (!g) return Response.json({ ok: false, error: "no-golfer" }, { status: 404, headers: nos });
        if (g.status !== "registered") return Response.json({ ok: false, error: "not-eligible" }, { status: 409, headers: nos });
        let group: string | undefined;
        if (b.group != null && String(b.group) !== "") {
          if (!/^\d{1,3}$/.test(String(b.group))) return Response.json({ ok: false, error: "bad-group" }, { status: 400, headers: nos });
          const n = parseInt(String(b.group)); if (n < 1 || n > MAX_GROUPS) return Response.json({ ok: false, error: "bad-group", max: MAX_GROUPS }, { status: 400, headers: nos });
          group = String(n);
        }
        const override = b.override === true;
        const pid = store.claimInfo(golferId)?.pid || ("gp_" + (await sha256Hex("pid:" + golferId)).slice(0, 18));
        let outcome: any = null;
        const res = await this.mutateState((state) => {
          state.regManaged = true;
          if (!state.groupNames) state.groupNames = {};
          if (group != null) {
            const cur = state.players.find((p: any) => p.id === pid);
            const movingIntoDifferent = !cur || String(cur.group ?? "") !== group;
            if (movingIntoDifferent) {
              const cap = Math.max(1, Math.min(8, parseInt(state.groupSize) || 4));
              const inGroup = state.players.filter((p: any) => p.id !== pid && String(p.group ?? "") === group).length;
              if (inGroup >= cap && !override) { outcome = { ok: false, error: "group-full", cap }; return; }
            }
          }
          const isNew = !state.players.some((p: any) => p.id === pid);
          if (isNew && state.players.length >= MAX_PLAYERS) { outcome = { ok: false, error: "roster-full", cap: MAX_PLAYERS }; return; }
          const i = state.players.findIndex((p: any) => p.id === pid);
          if (i >= 0) state.players[i] = { ...state.players[i], gid: golferId, name: g.name.slice(0, 24), ...(group != null ? { group } : {}) };
          else state.players.push({ id: pid, gid: golferId, name: g.name.slice(0, 24), hcp: 0, hcpSet: false, group: group ?? "1", src: "staff" });
          outcome = { ok: true, pid, group: group ?? null };
        });
        if (!res) return Response.json({ ok: false, error: "no-state" }, { status: 409, headers: nos });
        if (!outcome.ok) return Response.json(outcome, { status: 409, headers: nos });
        if (!res.persisted) return Response.json({ ok: false, error: "write-failed" }, { status: 500, headers: nos });
        this.broadcast({ type: "state", state: res.state });
        return Response.json(outcome, { headers: nos });
      }

      // A.2h — REMOVE a golfer from their playing group (back to the pool). Membership only: this does NOT
      // revoke scoring access (that is the explicit `revoke-pass` operation). To keep the two cleanly
      // separate and avoid orphaning an active pass, a member holding an active pass (or recorded scores)
      // must have the pass revoked first; this operation only moves an un-passed, unscored member to the pool.
      if (seg === "remove-member" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const golferId = String(b.golferId || "");
        const pid = store.claimInfo(golferId)?.pid || ("gp_" + (await sha256Hex("pid:" + golferId)).slice(0, 18));
        const info = store.claimInfo(golferId);
        if (info && info.pid === pid && !info.revoked) return Response.json({ ok: false, error: "has-pass", note: "revoke the scoring pass first" }, { status: 409, headers: nos });
        const stateNow = await this.ctx.storage.get<any>("state");
        if (stateNow?.scores?.[pid] && Object.keys(stateNow.scores[pid]).length) return Response.json({ ok: false, error: "scored", note: "this golfer has scores — keep them in a group" }, { status: 409, headers: nos });
        const res = await this.mutateState((state) => { state.players = (state.players || []).filter((p: any) => p.id !== pid); });
        if (res && !res.persisted) return Response.json({ ok: false, error: "write-failed" }, { status: 500, headers: nos });
        if (res) this.broadcast({ type: "state", state: res.state });
        return Response.json({ ok: true, changed: true }, { headers: nos });
      }

      // A.2h — ISSUE scoring passes (credentials) for playing-group members. Explicit staff action, separate
      // from membership. Target a single golfer, a whole group, or all members. Members that already hold an
      // active pass are skipped (idempotent). This is the ONLY way membership turns into scoring access.
      if (seg === "issue-passes" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const code = String(b.code || "");
        // Require EXACTLY ONE explicit, valid scope — never an implicit "all".
        const hasGolfer = typeof b.golferId === "string" && b.golferId.length > 0;
        const hasGroup = b.group != null && String(b.group) !== "";
        const hasAll = b.all === true;
        if ([hasGolfer, hasGroup, hasAll].filter(Boolean).length !== 1) return Response.json({ ok: false, error: "bad-scope", note: "specify exactly one of golferId, group or all:true" }, { status: 400, headers: nos });
        if (hasGroup && !/^\d{1,3}$/.test(String(b.group))) return Response.json({ ok: false, error: "bad-group" }, { status: 400, headers: nos });
        // Serialize the issuance (blockConcurrencyWhile) so concurrent removal/cancellation/revocation/
        // retirement cannot race it; revalidate membership + registration at the credential write boundary.
        let out: any = { ok: true, issued: 0, skipped: 0, failed: 0, failures: [] };
        const res = await this.mutateState(async (state) => {
          if (state.retired) { out = { ok: false, error: "retired" }; return; }
          const players: any[] = state.players || [];
          const claimByPid = new Map<string, any>(); for (const r of store.assignedClaims()) claimByPid.set(r.pid, r);
          const gidOf = (p: any) => p.gid ? String(p.gid) : (claimByPid.get(p.id)?.golferId ?? null);
          const targets = players.filter((p) => { const gid = gidOf(p); if (!gid) return false; if (hasGolfer) return gid === String(b.golferId); if (hasGroup) return String(p.group ?? "") === String(b.group); return true; });
          if (hasGolfer && targets.length === 0) { out = { ok: false, error: "not-a-member" }; return; }
          const now = Date.now();
          for (const p of targets) {
            const gid = gidOf(p); if (!gid) continue;
            if (!players.some((q) => q.id === p.id)) { out.skipped++; continue; }                 // concurrently removed
            const g = store.getGolfer(gid);
            if (!g || g.status !== "registered") { out.failed++; out.failures.push({ golferId: gid, error: "not-registered" }); continue; }
            const info = store.claimInfo(gid);
            if (info && info.pid === p.id && !info.revoked) { out.skipped++; continue; }            // already has an active pass
            const r = await store.issueClaim(gid, p.id, now, { adminKey: this.env.ADMIN_KEY, code });
            if (r.ok) out.issued++; else { out.failed++; out.failures.push({ golferId: gid, error: r.error || "issue-failed" }); }
          }
        });
        if (!res) return Response.json({ ok: false, error: "no-state" }, { status: 409, headers: nos });
        if (!out.ok) return Response.json(out, { status: out.error === "retired" ? 410 : 409, headers: nos });
        this.broadcast({ type: "state", state: res.state });
        return Response.json(out, { headers: nos });
      }

      // A.2h — REVOKE a golfer's scoring pass (kill scoring + GPS access) WITHOUT removing them from the
      // playing group. The explicit, authorized counterpart to membership removal: distinct operations.
      if (seg === "revoke-pass" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const golferId = String(b.golferId || "");
        const info = store.claimInfo(golferId);
        if (!info || !info.pid) return Response.json({ ok: true, changed: false, note: "no-pass" }, { headers: nos });
        if (!info.revoked) store.revokeClaimRotate(golferId);
        await this.purgePlayer(info.pid);
        this.broadcast({ type: "posClear", id: info.pid });
        return Response.json({ ok: true, changed: true }, { headers: nos });
      }

      // A.3 Phase A — staff-assisted claim: link an ACCOUNT to a slot (proof = staff). Ownership only; it does
      // not issue a scoring credential. One account owns at most one slot per outing. manageEvents-gated.
      if (seg === "claim-slot" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const golferId = String(b.golferId || ""), accountId = String(b.accountId || "");
        if (!golferId || !accountId) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: nos });
        const r = store.claimSlot(golferId, accountId, "staff", true, Date.now());
        if (!r.ok) return Response.json({ ok: false, error: r.error }, { status: 409, headers: nos });
        return Response.json({ ok: true, golferId }, { headers: nos });
      }

      // D5 — staff walk-up approval queue. List pending self-requests; approve one (registers the golfer,
      // enforcing capacity/waitlist) or decline it. Only meaningful under walkupMode='pending'.
      if (seg === "walkups" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        return Response.json({ ok: true, requests: store.listWalkupRequests(), mode: store.getConfig().walkupMode }, { headers: nos });
      }
      if (seg === "walkup-approve" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const id = Number(b.id);
        const req = Number.isInteger(id) ? store.getWalkupRequest(id) : null;
        if (!req) return Response.json({ ok: false, error: "not_found" }, { status: 404, headers: nos });
        const r = store.walkupRegister(req.name, req.accountId, Date.now(), true); // staff approval is the decision
        if (!r.ok) return Response.json({ ok: false, error: r.error }, { status: r.error === "capacity" ? 409 : 400, headers: nos });
        store.deleteWalkupRequest(id);
        const pl = r.status === "registered" ? await this.autoPlaceGolfer(store, r.golferId) : { group: null, placed: false };
        return Response.json({ ok: true, status: r.status, golferId: r.golferId, group: pl.group, placed: pl.placed }, { headers: nos });
      }
      if (seg === "walkup-decline" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const id = Number(b.id);
        if (!Number.isInteger(id)) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: nos });
        store.deleteWalkupRequest(id);
        return Response.json({ ok: true }, { headers: nos });
      }

      // A.3 Phase A — staff reversal (wrong-identity / wrong-slot correction): return a slot to Open, clearing
      // account/guest ownership AND invalidating any scoring credential, WITHOUT deleting recorded scores.
      // Wrong-identity reversal is distinct from a plain scoring revocation: this also clears ownership.
      if (seg === "reopen-slot" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const golferId = String(b.golferId || "");
        if (!golferId) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: nos });
        if (!store.reopenSlot(golferId)) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nos });
        const info = store.claimInfo(golferId);
        const pid = info?.pid || ("gp_" + (await sha256Hex("pid:" + golferId)).slice(0, 18));
        if (info && info.pid && !info.revoked) store.revokeClaimRotate(golferId); // invalidate the credential
        await this.purgePlayer(pid); // revoke sk + clear GPS; scores are preserved
        this.broadcast({ type: "posClear", id: pid });
        return Response.json({ ok: true, golferId }, { headers: nos });
      }

      // F4 — set/correct golfers' handicaps (staff), individual or BULK. Marks hcpSet:true so the value is
      // an explicit staff-entered handicap, not a default. Handicaps are entered by staff for THIS outing;
      // nothing is fabricated and no official index is invented. Reuses the existing scoring model: once set,
      // net/gross standings compute exactly as for a legacy round.
      if (seg === "set-hcp" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const updates: any[] = Array.isArray(b.updates) ? b.updates : [];
        if (!updates.length) return Response.json({ ok: false, error: "no-updates" }, { status: 400, headers: nos });
        // Resolve golferId→pid before the block (SQL read); apply inside the serialized block (R2-F2).
        // A golfer seated before their scoring pass was issued has no claim yet; their player id is still the fixed one.
        const resolved = await Promise.all(updates.map(async (u) => ({ pid: u.pid != null ? String(u.pid) : u.golferId ? (store.claimInfo(String(u.golferId))?.pid || "gp_" + (await sha256Hex("pid:" + String(u.golferId))).slice(0, 18)) : "", clear: u.hcp === null, hcp: u.hcp == null || u.hcp === "" ? NaN : Number(u.hcp) }))); // null takes it back to "not set", never to 0
        let set = 0;
        const res = await this.mutateState((state) => {
          for (const u of resolved) {
            if (!u.pid || (!u.clear && (!Number.isFinite(u.hcp) || u.hcp < 0 || u.hcp > 54))) continue; // valid course handicap range
            const i = state.players.findIndex((p: any) => p.id === u.pid);
            if (i < 0) continue;
            state.players[i] = { ...state.players[i], hcp: u.clear ? 0 : Math.round(u.hcp * 10) / 10, hcpSet: !u.clear };
            set++;
          }
        });
        if (!res) return Response.json({ ok: false, error: "no-state" }, { status: 409, headers: nos });
        if (!res.persisted) return Response.json({ ok: false, error: "write-failed" }, { status: 500, headers: nos }); // A2e-3
        this.broadcast({ type: "state", state: res.state });
        return Response.json({ ok: true, set }, { headers: nos });
      }

      // R2-F6 — the playing-group size is an explicit EVENT setting (default foursome), used by auto-fill and
      // enforced by assign. It is distinct from the registration team size. Range 1–8.
      if (seg === "set-group-size" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const size = Math.max(1, Math.min(8, parseInt(b.size) || 0));
        if (!size) return Response.json({ ok: false, error: "bad-size" }, { status: 400, headers: nos });
        const override = b.override === true; // strict boolean
        let out: any = { ok: true, size };
        // A2e-1 — reducing the group size BELOW an already-occupied group would leave that group oversized.
        // Reject it unless staff explicitly record the exception (override), and report the current max.
        const res = await this.mutateState((state) => {
          const counts: Record<string, number> = {};
          for (const p of state.players) { const gkey = String(p.group ?? ""); if (gkey) counts[gkey] = (counts[gkey] || 0) + 1; }
          const maxOcc = Object.values(counts).reduce((m, n) => Math.max(m, n), 0);
          if (size < maxOcc && !override) { out = { ok: false, error: "below-occupancy", maxOccupancy: maxOcc }; return; }
          state.groupSize = size;
        });
        if (!res) return Response.json({ ok: false, error: "no-state" }, { status: 409, headers: nos });
        if (!out.ok) return Response.json(out, { status: 409, headers: nos });
        if (!res.persisted) return Response.json({ ok: false, error: "write-failed" }, { status: 500, headers: nos }); // A2e-3
        this.broadcast({ type: "state", state: res.state });
        return Response.json(out, { headers: nos });
      }

      // A.2g — name (or rename) a playing group. The name is a display label on the group number; an empty
      // name clears it (the group falls back to "Group N"). manageEvents-gated.
      if (seg === "set-group-name" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        if (b.group == null || !/^\d{1,3}$/.test(String(b.group))) return Response.json({ ok: false, error: "bad-group" }, { status: 400, headers: nos });
        const g = String(parseInt(String(b.group)));
        const name = typeof b.name === "string" ? b.name.trim().slice(0, 40) : "";
        const res = await this.mutateState((state) => {
          if (!state.groupNames) state.groupNames = {};
          if (name) state.groupNames[g] = name; else delete state.groupNames[g];
        });
        if (!res) return Response.json({ ok: false, error: "no-state" }, { status: 409, headers: nos });
        if (!res.persisted) return Response.json({ ok: false, error: "write-failed" }, { status: 500, headers: nos });
        this.broadcast({ type: "state", state: res.state });
        return Response.json({ ok: true, group: g, name }, { headers: nos });
      }

      // A.3 — set (or clear) a playing group's starting hole. A short label: hole 1..18 + optional wave
      // letter A..D ("1", "1B", "10A"). Empty clears it. manageEvents-gated.
      if (seg === "set-group-start" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        if (b.group == null || !/^\d{1,3}$/.test(String(b.group))) return Response.json({ ok: false, error: "bad-group" }, { status: 400, headers: nos });
        const g = String(parseInt(String(b.group)));
        const start = normStart(b.start);
        const res = await this.mutateState((state) => {
          if (!state.groupStarts) state.groupStarts = {};
          if (start) state.groupStarts[g] = start; else delete state.groupStarts[g];
        });
        if (!res) return Response.json({ ok: false, error: "no-state" }, { status: 409, headers: nos });
        if (!res.persisted) return Response.json({ ok: false, error: "write-failed" }, { status: 500, headers: nos });
        this.broadcast({ type: "state", state: res.state });
        return Response.json({ ok: true, group: g, start }, { headers: nos });
      }

      // A.3 — shotgun auto-assign: give every OCCUPIED playing group a starting hole, by the owner rule (P11,
      // shotgunSlots). Overwrites existing starts (this is the explicit "assign shotgun"
      // action); each group stays editable afterward. manageEvents-gated.
      if (seg === "shotgun-assign" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        let assigned = 0;
        const res = await this.mutateState((state) => {
          const holes = Math.max(1, Math.min(18, (Array.isArray(state.course) ? state.course.length : 0) || parseInt(state.holeCount) || 18));
          const groups = Array.from(new Set<number>((state.players || []).map((p: any) => parseInt(p.group) || 0).filter((n: number) => n > 0))).sort((a: number, bb: number) => a - bb);
          const starts: Record<string, string> = {};
          // P11 — the shared owner rule (lib/tourFormats shotgunSlots): compress from the back, double from hole 1,
          // A/B only on doubled holes. Past two groups a hole (beyond capacity) the old C/D wrap still applies.
          const slots = shotgunSlots(Math.min(groups.length, holes * 2), Array.from({ length: holes }, (_, i) => i + 1));
          groups.forEach((gnum: number, i: number) => {
            if (i < slots.length) { starts[String(gnum)] = `${slots[i].pos}${slots[i].suffix}`; return; }
            const hole = (i % holes) + 1, waveIdx = Math.floor(i / holes);
            starts[String(gnum)] = `${hole}${String.fromCharCode(65 + waveIdx)}`;
          });
          state.groupStarts = starts;
          assigned = groups.length;
        });
        if (!res) return Response.json({ ok: false, error: "no-state" }, { status: 409, headers: nos });
        if (!res.persisted) return Response.json({ ok: false, error: "write-failed" }, { status: 500, headers: nos });
        this.broadcast({ type: "state", state: res.state });
        return Response.json({ ok: true, assigned, groupStarts: res.state.groupStarts }, { headers: nos });
      }

      // A.3 — per-outing handicap-collection toggle. Default OFF for new outings; when off the staff UI hides
      // handicap entry and the "need handicap" nag. manageEvents-gated.
      if (seg === "set-collect-hcp" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const enabled = b.enabled === true;
        const res = await this.mutateState((state) => { state.collectHcp = enabled; });
        if (!res) return Response.json({ ok: false, error: "no-state" }, { status: 409, headers: nos });
        if (!res.persisted) return Response.json({ ok: false, error: "write-failed" }, { status: 500, headers: nos });
        this.broadcast({ type: "state", state: res.state });
        return Response.json({ ok: true, collectHcp: enabled }, { headers: nos });
      }

      // D5 — set the walk-up policy (staff / pending / open) inline from the groups screen.
      if (seg === "set-walkup-mode" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const mode = String(b.mode || "");
        if (!["staff", "pending", "open"].includes(mode)) return Response.json({ ok: false, error: "bad-mode" }, { status: 400, headers: nos });
        const r = store.setConfig({ walkupMode: mode });
        if (!r.ok) return Response.json({ ok: false, error: r.error }, { status: 400, headers: nos });
        return Response.json({ ok: true, walkupMode: mode }, { headers: nos });
      }

      // A.3 Phase 3 — per-outing scoring format. "scramble" / "bestball" / "best2" are team formats (one
      // group standing); "individual" clears the team mode and scores each golfer on their own. The engine
      // computes all of these; this only records the choice. manageEvents-gated.
      if (seg === "set-team-mode" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const raw = String(b.mode || "");
        const mode = raw === "individual" ? null : (["scramble", "bestball", "best2"].includes(raw) ? raw : undefined);
        if (mode === undefined) return Response.json({ ok: false, error: "bad-mode" }, { status: 400, headers: nos });
        const res = await this.mutateState((state) => { if (mode) state.teamMode = mode; else delete state.teamMode; });
        if (!res) return Response.json({ ok: false, error: "no-state" }, { status: 409, headers: nos });
        if (!res.persisted) return Response.json({ ok: false, error: "write-failed" }, { status: 500, headers: nos });
        this.broadcast({ type: "state", state: res.state });
        return Response.json({ ok: true, teamMode: mode }, { headers: nos });
      }

      // Staff-confirmed Auto-fill: place every registered, as-yet-unassigned golfer into playing groups of
      // `size` (default 4). MEMBERSHIP ONLY — Auto-fill never issues a scoring credential (passes are issued
      // explicitly) and never touches an existing valid credential. "Already placed" is determined from
      // MEMBERSHIP, so staff grouping decisions are preserved. Registered groups are kept intact and are
      // NEVER silently split or overfilled: a group larger than the configured size, or one that won't fit
      // the roster ceiling whole, is left in the pool for explicit staff handling (reported as `skipped`).
      // Individuals gap-fill the lowest group with room, respecting the group-size cap.
      if (seg === "autofill-groups" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        if (!b.confirm) return Response.json({ ok: false, error: "confirm-required" }, { status: 400, headers: nos });
        let cfgSize = 4;
        const res = await this.mutateState(async (state) => {
          state.regManaged = true; // F5 — registration-managed (sticky)
          cfgSize = Math.max(1, Math.min(8, parseInt(state.groupSize) || 4));
          if (!state.groupNames) state.groupNames = {};
          if (!Array.isArray(state.formedRegs)) state.formedRegs = [];
          // placed-by-MEMBERSHIP (not active claims): a golfer already on the roster is never moved.
          const placed = new Set<string>();
          for (const p of state.players) if (p.gid) placed.add(String(p.gid));
          for (const r of store.assignedClaims()) if (state.players.some((p: any) => p.id === r.pid)) placed.add(String(r.golferId));
          const page = store.listRegistrations({ all: true, status: "registered" });
          const teamUnits: { members: { golferId: string; name: string }[]; teamName: string | null; regId: string }[] = [];
          const singles: { golferId: string; name: string }[] = [];
          for (const reg of page.registrations) {
            const members = reg.golfers.filter((gg: any) => !placed.has(String(gg.id))).map((gg: any) => ({ golferId: gg.id, name: String(gg.name) }));
            if (!members.length) continue;
            if (reg.kind === "team") teamUnits.push({ members, teamName: reg.teamName ? String(reg.teamName) : null, regId: String(reg.id) }); else for (const m of members) singles.push(m);
          }
          const fill: Record<number, number> = {};
          for (const pl of state.players) { const n = parseInt(pl.group) || 0; if (n) fill[n] = (fill[n] || 0) + 1; }
          let topGroup = Object.keys(fill).length ? Math.max(...Object.keys(fill).map(Number)) : 0;
          const indivGroups: number[] = [];
          let placedN = 0; let skipped = 0;
          const placeInto = async (t: { golferId: string; name: string }, groupNum: number) => {
            const pid = "gp_" + (await sha256Hex("pid:" + t.golferId)).slice(0, 18); // F3 — deterministic (matches a later claim)
            if (state.players.some((p: any) => p.id === pid)) return;      // already a member (idempotent)
            state.players.push({ id: pid, gid: String(t.golferId), name: t.name.slice(0, 24), hcp: 0, hcpSet: false, group: String(groupNum), src: "staff" }); // membership only — NO credential
            fill[groupNum] = (fill[groupNum] || 0) + 1; placedN++;
          };
          for (const unit of teamUnits) {                 // Pass 1 — registered groups, intact, never split/overfilled
            if (topGroup >= MAX_GROUPS || unit.members.length > cfgSize || state.players.length + unit.members.length > MAX_PLAYERS) { skipped += unit.members.length; continue; }
            const g = ++topGroup;
            if (unit.teamName && !state.groupNames[g]) state.groupNames[g] = unit.teamName.slice(0, 40);
            for (const t of unit.members) await placeInto(t, g);
            if (!state.formedRegs.includes(unit.regId)) state.formedRegs.push(unit.regId); // formation history
          }
          for (const t of singles) {                       // Pass 2 — individuals, gap-fill within the size cap
            let g = indivGroups.find((n) => (fill[n] || 0) < cfgSize);
            if (g == null) { if (topGroup >= MAX_GROUPS || state.players.length >= MAX_PLAYERS) { skipped++; continue; } g = ++topGroup; indivGroups.push(g); }
            else if (state.players.length >= MAX_PLAYERS) { skipped++; continue; }
            await placeInto(t, g);
          }
          const groupCount = new Set(state.players.map((p: any) => parseInt(p.group) || 0).filter(Boolean)).size;
          return { placed: placedN, skipped, groups: groupCount };
        });
        if (!res) return Response.json({ ok: false, error: "no-state" }, { status: 409, headers: nos });
        if (!res.persisted) return Response.json({ ok: false, error: "write-failed" }, { status: 500, headers: nos }); // A2e-3
        this.broadcast({ type: "state", state: res.state });
        return Response.json({ ok: true, placed: res.result.placed, skipped: res.result.skipped, groups: res.result.groups, size: cfgSize, capped: res.result.skipped > 0 }, { headers: nos });
      }

      // Printable claim cards (staff): every current scoring assignment with its re-derived claim secret and
      // playing group, for individual or BULK printing (144 golfers / 36 groups) without per-golfer manual
      // QR distribution. Secrets are re-derived on demand (never stored), so this is always reprintable and
      // reflects reissues. manageEvents-gated (it exposes the private claim secrets).
      if (seg === "claim-cards" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const code = String(b.code || "");
        const state = await this.ctx.storage.get<any>("state");
        const groupOf = new Map<string, string | null>((state?.players || []).map((p: any) => [p.id, p.group != null ? String(p.group) : null]));
        const rows = store.assignedClaims().filter((r) => r.status === "registered");
        const cards = [];
        for (const r of rows) {
          const secret = await deriveClaimSecret(this.env.ADMIN_KEY, code, r.golferId, r.gen);
          cards.push({ golferId: r.golferId, pid: r.pid, name: r.name, group: groupOf.get(r.pid) ?? null, secret });
        }
        cards.sort((a, b2) => (parseInt(a.group || "999") || 999) - (parseInt(b2.group || "999") || 999) || a.name.localeCompare(b2.name));
        return Response.json({ ok: true, cards, outingName: state?.name || null, courseName: state?.courseName || null }, { headers: nos });
      }

      // Scoring-roster snapshot (staff): who is assigned, to which pid + group, with scored/credential
      // status — so the staff UI can show assignment state next to the registration roster. No secrets.
      if (seg === "assignments" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "view"); if (deny) return deny;
        let state = await this.ctx.storage.get<any>("state");
        // A.2h — auto-form playing groups from confirmed GROUP registrations (membership only, no
        // credentials). Cheap pre-check first so we only take the write path when a group actually needs
        // forming; this also reconciles pre-existing outings on read without destructive regrouping.
        if (state) {
          const placedPre = new Set<string>();
          for (const p of (state.players || [])) if (p.gid) placedPre.add(String(p.gid));
          for (const r of store.assignedClaims()) if ((state.players || []).some((p: any) => p.id === r.pid)) placedPre.add(String(r.golferId));
          const sizeCapPre = Math.max(1, Math.min(8, parseInt(state.groupSize) || 4));
          const regsPre = store.listRegistrations({ all: true, status: "registered" });
          const needs = regsPre.registrations.some((reg: any) => this.autoFormEligible(reg, state, placedPre, sizeCapPre).ok);
          if (needs) { const rec = await this.mutateState((s) => this.reconcileAutoGroups(store, s)); if (rec) { state = rec.state; if (rec.result) this.broadcast({ type: "state", state }); } }
        }
        const players: any[] = state?.players || [];
        const scoredOf = (pid: string) => !!(state?.scores?.[pid] && Object.keys(state.scores[pid]).length);
        const claimByPid = new Map<string, any>(); for (const r of store.assignedClaims()) claimByPid.set(r.pid, r);
        // A.3 Phase A — account ownership STATE per golfer for staff visibility (open/pending/claimed/guest).
        // The raw accountId is NEVER sent here (prevents account enumeration); staff see state only.
        const ownByGolfer = new Map<string, string>(); for (const o of store.listOwnership()) ownByGolfer.set(o.golferId, o.state);
        // Membership-centric view: every playing-group MEMBER with its pass status derived separately
        // (issued / bound / revoked). Membership never implies scoring access on its own.
        const members = players.map((p: any) => {
          const claim = claimByPid.get(p.id);
          const gid = p.gid ? String(p.gid) : (claim ? String(claim.golferId) : null);
          const info = gid ? store.claimInfo(gid) : null;
          return {
            pid: p.id, golferId: gid, name: p.name, group: p.group ?? null,
            hcp: p.hcpSet ? p.hcp : null, hcpSet: !!p.hcpSet, scored: scoredOf(p.id),
            src: p.src || (claim ? "staff" : "legacy"),
            pass: { issued: !!info && !info.revoked && info.pid === p.id, bound: !!(info && info.bound), revoked: !!(info && info.revoked) },
            own: (gid && ownByGolfer.get(gid)) || "open",
          };
        });
        // Pool: registered golfers not yet a member of any playing group.
        const placed = new Set(members.map((m) => m.golferId).filter(Boolean) as string[]);
        const regs = store.listRegistrations({ all: true, status: "registered" });
        const pool: any[] = [];
        for (const reg of regs.registrations) for (const gg of reg.golfers) if (!placed.has(String(gg.id))) pool.push({ golferId: String(gg.id), name: gg.name, kind: reg.kind, teamName: reg.teamName || null, regId: reg.id });
        const groupSize = Math.max(1, Math.min(8, parseInt(state?.groupSize) || 4));
        // Backward-compat (claim-based) fields, kept while the UI migrates to members/pool.
        const rows = store.assignedClaims().map((r) => { const pl: any = players.find((p) => p.id === r.pid); return { golferId: r.golferId, pid: r.pid, name: r.name, gen: r.gen, group: pl?.group ?? null, onRoster: !!pl, scored: scoredOf(r.pid), claimed: r.bound, hcp: pl && pl.hcpSet ? pl.hcp : null, hcpSet: !!(pl && pl.hcpSet) }; });
        const linked = new Set(rows.map((r) => r.pid));
        const unlinked = players.filter((p) => !linked.has(p.id)).map((p) => ({ pid: p.id, name: p.name, group: p.group ?? null, scored: scoredOf(p.id) }));
        // A.3 — collectHcp: undefined (pre-existing outing) reads as ON to preserve behavior; new outings
        // store false. groupStarts: per-group starting-hole labels (shotgun).
        const collectHcp = state?.collectHcp === undefined ? true : !!state.collectHcp;
        const teamMode = state?.teamMode || null; // null = individual scoring
        const cfgNow = store.getConfig();
        return Response.json({ ok: true, members, pool, assignments: rows, unlinked, groupSize, groupNames: state?.groupNames || {}, groupStarts: state?.groupStarts || {}, collectHcp, teamMode, walkupMode: cfgNow.walkupMode, walkups: store.listWalkupRequests() }, { headers: nos });
      }

      // Staff reissue of a scoring pass (A.2d / F1+F2): generate a NEW pass secret, CLEAR the device
      // binding, and — if a credential was already minted — ROTATE the sk and invalidate any live sockets
      // holding it, so a lost/compromised device loses scoring + GPS immediately while the golfer's SCORES
      // (keyed by pid) are preserved. Used for lost-device recovery and to re-open an unclaimed pass.
      if (seg === "reissue" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const deny = await requireStaff(b, "manageEvents"); if (deny) return deny;
        const golferId = String(b.golferId || "");
        // R2-F5 — DISTINGUISH re-opening an UNCLAIMED pass from recovering a CLAIMED (active-device) pass.
        // Reissuing a claimed pass revokes the golfer's live scoring device, so it requires explicit
        // confirmation (confirm:true). An unclaimed pass (never opened) reissues freely.
        const info = store.claimInfo(golferId);
        if (!info) return Response.json({ ok: false, error: "not_found" }, { status: 409, headers: nos });
        const pidNow = info.pid;
        const hadSk = pidNow ? !!(await this.ctx.storage.get<string>("sk:" + pidNow)) : false;
        const isClaimed = info.bound || hadSk;
        if (isClaimed && !b.confirm) return Response.json({ ok: false, error: "confirm-required", claimed: true }, { status: 409, headers: nos });
        const r = await store.reissueClaim(golferId, Date.now(), { adminKey: this.env.ADMIN_KEY, code: String(b.code || "") });
        if (!r.ok) return Response.json({ ok: false, error: r.error }, { status: 409, headers: nos });
        let rotated = false;
        if (r.pid) {
          const had = await this.ctx.storage.get<string>("sk:" + r.pid);
          if (had) { // rotate the credential: mint a fresh sk and invalidate the old device's live sockets
            await this.ctx.storage.put("sk:" + r.pid, crypto.randomUUID().replace(/-/g, ""));
            this.invalidateCred(r.pid);
            rotated = true;
          }
        }
        return Response.json({ ok: true, secret: r.secret, gen: r.gen, deterministic: r.deterministic, rotated, wasClaimed: isClaimed }, { headers: nos });
      }

      // Public claim redemption with CLIENT-BOUND single-use recovery (A.2d / F1). The golfer's DEVICE
      // sends the claim secret AND a device-generated recovery secret. First redemption binds the device;
      // the same device recovers the same credential (reload / lost response / interrupted sk issuance);
      // a different device with only a copied QR is refused (`already_claimed`) and no sk is disclosed. The
      // sk is minted ONCE (keyed on existence), covering both first-bind and interrupted-issuance recovery.
      // Check-in is NOT required and grants nothing; this is the sole path to a credential on a managed outing.
      if (seg === "claim-redeem" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const golferId = String(b.golferId || "");
        const secret = String(b.secret || "");
        const recovery = String(b.recovery || "");
        // R2-F2 — do NOT bind the device until we know the claim's scoring PLAYER is on the roster. Binding
        // first (then failing not-on-roster) would consume the one-time binding against a partial/interrupted
        // assignment and strand the golfer. Pre-check the player (claimInfo gives the pid) before redeeming.
        const info = store.claimInfo(golferId);
        const state = await this.ctx.storage.get<any>("state");
        if (!info || !info.pid || !(state?.players || []).some((p: any) => p.id === info.pid)) {
          return Response.json({ ok: false, reason: "not-on-roster" }, { status: 409, headers: nos });
        }
        const res = await store.redeemClaim(golferId, secret, recovery, Date.now());
        if (!res.ok) { const code = res.reason === "already_claimed" ? 409 : 403; return Response.json({ ok: false, reason: res.reason }, { status: code, headers: nos }); }
        const pid = res.pid;
        const player = (state?.players || []).find((p: any) => p.id === pid);
        if (!player) return Response.json({ ok: false, reason: "not-on-roster" }, { status: 409, headers: nos });
        let sk = await this.ctx.storage.get<string>("sk:" + pid);
        if (!sk) { sk = crypto.randomUUID().replace(/-/g, ""); await this.ctx.storage.put("sk:" + pid, sk); } // mint-once (first bind OR interrupted-issuance recovery)
        return Response.json({ ok: true, sk, pid, name: player.name, group: player.group ?? null, courseName: state?.courseName || null, outingName: state?.name || null }, { headers: nos });
      }

      return new Response("Not found", { status: 404 });
    }

    // WebSocket connection from a player's phone.
    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const state = await this.ctx.storage.get("state");
      // LOAD9 — a missing round ACCEPTS the socket and closes it with 4404, the code the client already handles
      // (useRound: "Round not found"). An HTTP 404 on an upgrade reaches the browser only as a failed handshake (close
      // 1006, indistinguishable from a network drop), which is why every round open first paid a separate
      // GET /api/round/:code just to check existence. Not hibernatable and nothing stored: the DO keeps no state.
      // Old clients still do the existence GET first, so they never see this; a reconnect to a vanished round now
      // ends in "Round not found" instead of an endless "Connecting…".
      if (!state) { const gone = new WebSocketPair(); gone[1].accept(); gone[1].close(4404, "round not found"); return new Response(null, { status: 101, webSocket: gone[0] }); }
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      if ((state as any).tournament) await this.tour7.ensure(); // TOUR7 — the viewing context is loaded before any frame
      if (!(state as any).retired) this.delta.resync(state); // WS-DELTA — existing delta clients reach `state` first
      this.ctx.acceptWebSocket(server, [...RoundBroadcaster.tagsFor(request), ...(this._sbxTag.get(request) || [])]); // hibernatable: no idle compute cost; WS-DELTA capability tag
      // A.2f-F1 — a RETIRED (reset) sandbox outing accepts no scoring/GPS. A reconnecting device is told the
      // outing is retired and NO state (scores/roster) is served through the old link. The socket is left
      // accepted but inert — webSocketMessage ignores every message on a retired outing — so the `retired`
      // notice is reliably delivered (an immediate close would race the frame out) and the client disconnects.
      if ((state as any).retired) { try { server.send(JSON.stringify({ type: "retired" })); } catch { /* */ } return new Response(null, { status: 101, webSocket: client }); }
      this.delta.sendInitial(server, state); // WS-DELTA — versioned snapshot (delta client) or the old full state (legacy)
      return new Response(null, { status: 101, webSocket: client });
    }

    // Latest positions, read only by the Worker's admin-gated /api/clubhouse. The public round
    // route never forwards this path to the DO, so these coordinates stay off the open API.
    if (url.pathname.endsWith("/positions")) {
      // A.2f-F1 (preflight #1) — no GPS positions served for a retired outing (they are cleared on
      // retirement; fail closed regardless).
      if ((await this.ctx.storage.get<any>("state"))?.retired) return Response.json({ ok: false, error: "retired", positions: {} }, { status: 410 });
      const map = await this.ctx.storage.list<any>({ prefix: "pos:" });
      const out: Record<string, any> = {};
      for (const [k, v] of map) out[k.slice(4)] = v;
      return Response.json({ positions: out });
    }

    // F-A — recorded pace progression per playing group (server receipt times only), read only by the
    // Worker's org-gated board / reports / public TV routes (the public round route never forwards this
    // path). Contains group ids + hole timestamps — no names, scores or coordinates.
    if (url.pathname.endsWith("/progress") && request.method === "GET") {
      if ((await this.ctx.storage.get<any>("state"))?.retired) return Response.json({ ok: false, error: "retired", groups: {} }, { status: 410 });
      // [WS-CID consent] an interrupted withdrawal purge is completed before anything is read.
      await this.paceFinishPending();
      const map = await this.ctx.storage.list<any>({ prefix: "prog:" });
      const groups: Record<string, any> = {};
      for (const [k, v] of map) groups[k.slice(5)] = v;
      // [F2 pace-attach] the round's own consent record travels with it, so the Worker verifies the org link
      // against THIS object (not only the org's copy) on every read.
      const wd = (await this.ctx.storage.get<any>("paceWd")) || null;
      const idents = await intelIdents(this.ctx.storage); // [INTEL-NAV] de-dup identity (Worker-internal; never sent to a client)
      return Response.json({ ok: true, groups, attach: (await this.ctx.storage.get<any>("paceAttach")) || null, epoch: wd ? Number(wd.epoch) || 0 : 0, idents });
    }

    // ---- [F2 pace-attach] BEGIN — everyday-round consent to share pace with a club (worker-internal only) ----
    // The round's host (host token) attaches a non-outing round to one organization. From then on server
    // receipt times of score submissions are recorded per group (`prog:<group>`), exactly as for outings; no
    // GPS evidence is recorded for an attached round (players consented to share location with their group,
    // not with the club). Detaching is a consent withdrawal: the attachment AND every recorded stamp are
    // deleted. `/pace-tag-league` relabels an attached round as a league round after a verified league
    // submission. Reached only from the Worker's /api/round/:code/pace-share and league-submit routes.
    if (url.pathname.endsWith("/pace-attach") && request.method === "POST") {
      const H = { "cache-control": "no-store" } as const;
      const b = await request.json<any>().catch(() => ({}));
      const st = await this.ctx.storage.get<any>("state");
      if (!st || st.retired) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: H });
      // [INTEL-NAV] a PRIVATE outing (no organizing club, not a tournament) is eligible like any other format: its
      // organizer (host token) consents for it. Club-owned outings and tournaments are already the club's own events.
      // [INTEL-NAV x COURSE-COMP] a golfer-organized (private) tournament is eligible too; `organizer` is set only by the
      // Worker after it verified the signed-in organizer's one-way key (the client never builds this body).
      const privTour = !!st.tournament && !st.orgId && !st.tourParent && !(st.owner && st.owner.kind === "facility");
      if (st.outing && (st.orgId || st.tourParent || (st.tournament && !privTour))) return Response.json({ ok: false, error: "managed-event" }, { status: 409, headers: H });
      const tok = await this.ctx.storage.get<string>("adminToken");
      const given = String(b?.token || "");
      let d = tok && given.length === tok.length ? 0 : 1;
      for (let i = 0; i < given.length && tok && i < tok.length; i++) d |= given.charCodeAt(i) ^ tok.charCodeAt(i);
      if (!(privTour && b?.organizer === true) && (!tok || d !== 0)) return Response.json({ ok: false, error: "host-only" }, { status: 403, headers: H });
      if (b?.on === false) {
        // [WS-CID consent] durable withdrawal: tombstone epoch + attachment removal atomically, then the purge.
        const ep = await this.paceWithdraw();
        return Response.json({ ok: true, attached: false, epoch: ep }, { headers: H });
      }
      const orgId = String(b?.orgId || "");
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(orgId)) return Response.json({ ok: false, error: "bad-org" }, { status: 400, headers: H });
      if (String(b?.env || "") !== String(st.env || "prod")) return Response.json({ ok: false, error: "env" }, { status: 403, headers: H });
      await this.paceFinishPending(); // [WS-CID consent]
      let prev = await this.ctx.storage.get<any>("paceAttach");
      // Moving the share to another club withdraws it from the first one (new epoch, stamps purged).
      if (prev && prev.orgId !== orgId) { await this.paceWithdraw(); prev = null; }
      const att: any = { orgId, src: prev && prev.orgId === orgId ? prev.src : (privTour ? "tournament" : st.outing ? "outing" : "everyday"), ref: prev && prev.orgId === orgId ? prev.ref : undefined, at: prev && prev.orgId === orgId ? prev.at : Date.now() };
      // [INTEL-NAV] the sharer's verified account (the Worker passes `acct` only after the account secret verified) and,
      // when proven with that player's key, their scoring pid: the identity that lets the club count a group once.
      const sAcct = String(b?.acct || ""), sPid = String(b?.pid || "");
      if (sAcct && /^[A-Za-z0-9_-]{1,40}$/.test(sAcct)) {
        att.acct = sAcct;
        const sk = sPid ? await this.ctx.storage.get<string>("sk:" + sPid) : null;
        if (sk && String(b?.sk || "") === sk && (st.players || []).some((p: any) => p?.id === sPid)) att.pid = sPid;
        else if (prev && prev.orgId === orgId && prev.acct === sAcct && prev.pid) att.pid = prev.pid;
      } else if (prev && prev.orgId === orgId) { if (prev.acct) att.acct = prev.acct; if (prev.pid) att.pid = prev.pid; }
      await this.progChain(async () => { await this.ctx.storage.put("paceAttach", att); this._paceAttach = att; });
      return Response.json({ ok: true, attached: true, attach: att, epoch: await this.paceEpoch() }, { headers: H }); // LGCID: consent period for the club link
    }
    // [WS-F pace-attach] the club removed this round from its board (staff; reached only from the Worker's
    // org-authorized pace-links route): drop the attachment and every stamp, only when attached to THAT club.
    if (url.pathname.endsWith("/pace-detach-org") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const att = await this.ctx.storage.get<any>("paceAttach");
      if (!att || att.orgId !== String(b?.orgId || "")) { await this.paceFinishPending(); return Response.json({ ok: true, detached: false }); }
      await this.paceWithdraw(); // [WS-CID consent]
      return Response.json({ ok: true, detached: true });
    }
    if (url.pathname.endsWith("/pace-tag-league") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const att = await this.ctx.storage.get<any>("paceAttach");
      const league = String(b?.league || "").toUpperCase();
      if (!att || !/^[A-Z0-9]{3,12}$/.test(league)) return Response.json({ ok: false });
      const next = { ...att, src: "league", ref: league };
      await this.ctx.storage.put("paceAttach", next); this._paceAttach = next;
      return Response.json({ ok: true });
    }
    // ---- [F2 pace-attach] END ----

    // Sponsor logos — kept out of the broadcast state (they'd bloat every sync). Read publicly,
    // set by the outing admin with the round's admin token.
    // League identity (internal, Worker-only: no public route reaches this path). Verifies — without revealing —
    // whether a caller holds this round's per-player key for `pid` (sk, minted once at player creation/claim) or
    // the round's host token. Answers booleans only; never returns a credential.
    if (url.pathname.endsWith("/league-verify") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const pid = String(b?.pid || ""), sk = String(b?.sk || ""), token = String(b?.token || "");
      const st = await this.ctx.storage.get<any>("state");
      if (!st || st.retired) return Response.json({ ok: false }, { status: 404, headers: { "cache-control": "no-store" } });
      const inRound = !!pid && Array.isArray(st.players) && st.players.some((p: any) => p?.id === pid);
      let player = false, host = false, account = false;
      if (inRound && sk) { const s = await this.ctx.storage.get<string>("sk:" + pid); player = !!s && s.length === sk.length && s === sk; }
      if (inRound && token) { const a = await this.ctx.storage.get<string>("adminToken"); host = !!a && a === token; }
      // Verified account association (managed outings only): `acct` is passed by the Worker ONLY after the
      // account secret verified. True when that account owns a claimed, registered, non-revoked slot whose
      // scoring identity is `pid`.
      const acct = String(b?.acct || "");
      if (inRound && acct && st.outing) {
        try { const store = new RegStore(this.ctx.storage); store.init(); const slot = store.accountSlot(acct); if (slot != null) { const el = store.resumeEligibility(slot, acct); account = !!el.ok && (el as any).pid === pid; } } catch { account = false; }
      }
      // Unresolved authoritative score conflicts (read-only indicator; see applyOp / conflictAck).
      const sc = this._sconf ?? await this.loadSconf();
      const conflicts = Object.values(sc).filter((c: any) => st.players.some((p: any) => p?.id === c.pid)).map((c: any) => ({ playerId: String(c.pid), hole: Number(c.hole) }));
      // WS-LG — other phones' reports of scores that haven't reached the round (worker/roundSync.ts); the submitting
      // phone (b.dev) is excluded because the app checks its own outbox before submitting.
      const devicePending = await readDevicePending(this.ctx.storage, String(b?.dev || "").slice(0, 80));
      // LGCID — every expected device (joined or scored) with its status: clean / pending / unknown (never "clean" by
      // default). Labels only ("Ben Ross's phone"); device ids never leave this DO.
      const devices = deviceStatuses(((await this.ctx.storage.get<DevSync>("devSync")) || {}) as DevSync, st, String(b?.dev || "").slice(0, 80));
      return Response.json({ ok: true, inRound, player, host, account, conflicts, devicePending, devices }, { headers: { "cache-control": "no-store" } });
    }
    if (url.pathname.endsWith("/getsponsors")) {
      // Read through the same validation: a record stored by an earlier build is never served unchecked.
      const s = sanitizeSponsors(await this.ctx.storage.get("sponsors"));
      return Response.json(s.ok ? s.sponsors : { title: "", banner: null, holes: {} });
    }
    if (url.pathname.endsWith("/card-correct")) return cardCorrect(this, request); // P12E (worker/cardCorrect.ts)
    if (url.pathname.endsWith("/setsponsors") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      if (!b) return Response.json({ ok: false });
      const stored = await this.ctx.storage.get("adminToken");
      const st0 = await this.ctx.storage.get<any>("state");
      if (st0?.retired) return Response.json({ ok: false, error: "retired" }, { status: 410 }); // A.2f-F1 — no mutation of a retired outing
      // Org-owned rounds fail CLOSED (a valid coordinator token is required); independent/casual keep
      // legacy behavior (the token gates only when one exists).
      // GAP3 — club staff who may manage this event (checked by the Worker's /api/org/<org>/event-brand route against the
      // club's live roles and this round's owning club) set the title and leaderboard sponsor without the round token.
      // The header is set only by that route: the public sponsors route forwards a body and no headers. Hole sponsors
      // are kept as stored on this path.
      const staffOrg = request.headers.get("x-brand-org") || "";
      const byStaff = !!staffOrg && !!st0 && String(st0.orgId || "") === staffOrg;
      const okCoord = byStaff || (st0 && st0.orgId ? (!!stored && b.token === stored) : (!stored || b.token === stored));
      if (!okCoord) return new Response("Unauthorized", { status: 401 });
      if (byStaff) { const cur = sanitizeSponsors(await this.ctx.storage.get("sponsors")); b.sponsors = { title: b.sponsors?.title, banner: b.sponsors?.banner ?? null, holes: cur.ok ? cur.sponsors.holes : {} }; }
      // Workstream G — branding is validated before it is stored (logo type by content, sizes, plain text, hole range).
      const nHoles = Array.isArray(st0?.course) && st0.course.length ? Math.max(...st0.course.map((h: any) => Number(h?.num) || 0)) : 0;
      const clean = sanitizeSponsors(b.sponsors, nHoles >= 1 ? nHoles : undefined);
      if (!clean.ok) return Response.json({ ok: false, error: clean.error, detail: clean.detail }, { status: 400 });
      await this.ctx.storage.put("sponsors", clean.sponsors);
      return Response.json({ ok: true, sponsors: clean.sponsors });
    }

    // Plain state fetch (used to check a round exists before connecting).
    if (request.method === "GET") {
      const state = await this.ctx.storage.get<any>("state");
      // A.2f-F1 (preflight #1) — a retired outing serves NO ordinary HTTP state (scores/roster/leaderboard)
      // through the old link; only the fact that it is retired, so clients can show an ended state.
      if (state?.retired) return Response.json({ retired: true, ...(state.deleted ? { ok: false, error: "deleted", deleted: true } : {}) }, { status: 410, headers: { "cache-control": "no-store" } });
      return state ? Response.json(state) : new Response("Not found", { status: 404 });
    }

    return new Response("Bad request", { status: 400 });
  }

  // ---- P12R3 — test-course round access (see the gate at the top of fetch) ----
  private _sbx: boolean | null = null;
  private _sbxTag = new WeakMap<Request, string[]>();
  private _sbxSeen = new Map<string, number>();   // account -> last positive eligibility check (open sockets only)
  private _sbxNever = false;
  // P12R3 (review, SB5) — also true for an event of the SANDBOX organisation that is (or has since been put) on the test
  // course: a course chosen after the round was created (a tournament draft) brings the same gate, decided here from
  // the round's own stored organisation, course name and ground. Only the sandbox organisation's rounds are ever
  // looked at twice; every other round answers from the cached "no".
  async sbxOn(): Promise<boolean> {
    if (this._sbx == null) this._sbx = !!(await this.ctx.storage.get("sbx"));
    if (this._sbx || this._sbxNever) return this._sbx;
    const st: any = await this.ctx.storage.get("state");
    if (!st) return false;                                   // not created yet: decided at /init
    if (st.orgId !== SANDBOX_ORG_ID) { this._sbxNever = true; return false; }
    // P13 (workstream D) — every event of the sandbox organisation is test activity, whatever ground it is held on and
    // whenever it was created (an event that predates this build is gated too). Decided from the round's own stored
    // organisation; not written to storage, so the recovery switch SANDBOX_EVENTS_GATE="course" restores the earlier rule.
    if ((this.env as any).SANDBOX_EVENTS_GATE !== "course") { this._sbx = true; return true; }
    const la = Number(st.lat), ln = Number(st.lng);
    if (namesSandbox(st.courseName) || (Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la - SANDBOX_ORIGIN[0]) < 0.004 && Math.abs(ln - SANDBOX_ORIGIN[1]) < 0.005)) { await this.ctx.storage.put("sbx", 1); this._sbx = true; }
    return this._sbx;
  }
  // Records written by an earlier build (a bare expiry number, bound to no account) are not passes any more.
  async sbxPasses(): Promise<Record<string, { a: string; exp: number }>> {
    const raw = ((await this.ctx.storage.get<Record<string, any>>("sbxpass")) || {}); const out: Record<string, { a: string; exp: number }> = {};
    for (const [k, v] of Object.entries(raw)) if (v && typeof v === "object" && typeof v.a === "string" && v.a && typeof v.exp === "number") out[k] = v;
    return out;
  }
  async sbxMint(acct: string): Promise<{ pass: string; exp: number; ticket: string }> {
    const now = Date.now(), rnd = () => [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
    const passes = await this.sbxPasses(); const tix = ((await this.ctx.storage.get<Record<string, { a: string; exp: number }>>("sbxtix")) || {});
    for (const k of Object.keys(passes)) if (!(passes[k].exp > now)) delete passes[k];
    for (const k of Object.keys(tix)) if (!(tix[k].exp > now)) delete tix[k];
    const cap = (m: Record<string, { a: string; exp: number }>, n: number, mine: number) => {
      const own = Object.keys(m).filter((k) => m[k].a === acct).sort((x, y) => m[x].exp - m[y].exp); while (own.length >= mine) delete m[own.shift()!];
      const all = Object.keys(m).sort((x, y) => m[x].exp - m[y].exp); while (all.length >= n) delete m[all.shift()!];
    };
    cap(passes, 60, 4); cap(tix, 60, 4);
    const pass = rnd(), ticket = rnd();
    passes[pass] = { a: acct, exp: now + SBX_PASS_MS }; tix[ticket] = { a: acct, exp: now + SBX_TICKET_MS };
    await this.ctx.storage.put({ sbxpass: passes, sbxtix: tix } as any);
    return { pass, exp: passes[pass].exp, ticket };
  }
  async sbxTakeTicket(t: string): Promise<string | null> {
    if (!t) return null;
    const tix = ((await this.ctx.storage.get<Record<string, { a: string; exp: number }>>("sbxtix")) || {}); const rec = tix[t];
    if (!rec || typeof rec !== "object") return null;
    delete tix[t]; await this.ctx.storage.put("sbxtix", tix);   // single use, spent even when it had expired
    return rec.exp > Date.now() && typeof rec.a === "string" && rec.a ? rec.a : null;
  }
  // Forget an account: its passes and tickets, and every socket it holds on this round. Returns the sockets closed.
  async sbxDrop(acct: string): Promise<number> {
    this._sbxSeen.delete(acct);
    const passes = await this.sbxPasses(); const tix = ((await this.ctx.storage.get<Record<string, { a: string; exp: number }>>("sbxtix")) || {});
    for (const k of Object.keys(passes)) if (passes[k].a === acct) delete passes[k];
    for (const k of Object.keys(tix)) if (!tix[k] || tix[k].a === acct) delete tix[k];
    await this.ctx.storage.put({ sbxpass: passes, sbxtix: tix } as any);
    let n = 0;
    for (const ws of this.ctx.getWebSockets(SBX_TAG + acct)) { try { ws.send(JSON.stringify({ type: "sandboxRevoked" })); } catch { /* */ } try { ws.close(4403, "sandbox-auth"); n++; } catch { /* */ } }
    return n;
  }
  // Every open player socket must belong to an account that is eligible NOW. A positive answer is remembered for a few
  // seconds (sockets only; plain reads always ask); a negative answer, a failed lookup or a socket with no account
  // (opened under an earlier build's bearer pass) closes the socket before anything else happens.
  async sbxSweep(fresh?: WebSocket): Promise<void> {
    const socks = this.ctx.getWebSockets(); if (!socks.length) return;
    // P12R3 (review) — the account whose socket is SENDING is asked fresh (no positive cache): a revoked tester's next
    // frame is never processed. The short cache only spares the other, silent sockets a lookup per message.
    let freshAcct = ""; if (fresh) { try { freshAcct = (((this.ctx as any).getTags(fresh) as string[]) || []).find((t) => t.startsWith(SBX_TAG))?.slice(SBX_TAG.length) || ""; } catch { /* */ } }
    const now = Date.now(); const by = new Map<string, WebSocket[]>();
    for (const ws of socks) {
      let acct = ""; try { acct = (((this.ctx as any).getTags(ws) as string[]) || []).find((t) => t.startsWith(SBX_TAG))?.slice(SBX_TAG.length) || ""; } catch { /* */ }
      if (!acct) { try { ws.close(4403, "sandbox-auth"); } catch { /* */ } continue; }
      (by.get(acct) || by.set(acct, []).get(acct)!).push(ws);
    }
    for (const acct of by.keys()) {
      if (acct !== freshAcct && now - (this._sbxSeen.get(acct) || 0) < SBX_RECHECK_MS) continue;
      if (await sandboxEligibleId(this.env as any, acct)) this._sbxSeen.set(acct, now); else await this.sbxDrop(acct);
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (await this.sbxOn()) { await this.sbxSweep(ws); if (ws.readyState !== 1) return; } // P12R3 — a revoked tester's socket is closed before anything is processed
    if (this.spect.owns(ws)) return this.spect.onMessage(ws, message); // SPECT — spectator sockets never reach the round handlers
    if (typeof message !== "string") return;
    let data: any;
    try { data = JSON.parse(message); } catch { return; }

    // A.2f-F1 — a RETIRED (reset) sandbox outing accepts NO further activity over the old link: identify,
    // self-join (addPlayer), coordinator claim, score/clear/stat, GPS pos/share — all ignored. This is the
    // authoritative Durable Object gate; the org index/UI are not relied upon. Retired is terminal + sticky.
    const peek7: any = await this.rstore.peekState();   // TOUR7 (was an inline peek)
    if (peek7?.retired) { try { ws.send(JSON.stringify({ type: "retired" })); } catch { /* */ } return; } // STORE: read-only peek
    if (peek7?.tournament) await this.tour7.ensure(); // TOUR7 — projected broadcasts from this message use the loaded context
    // WS-DELTA — capability hello and snapshot requests (read-only; no scoring path involved).
    if ((data.type === "hello" || data.type === "snapshot") && await this.delta.onMessage(ws, data, () => this.ctx.storage.get<any>("state"))) return;

    // D04 — test-only seam: force the dedup-record cap small so a replay AFTER actual eviction can be
    // exercised deterministically (production never sets TEST_MODE, so this is inert there).
    if (data.type === "__test_prune_cap" && (this.env as any).TEST_MODE === "1") { this._pruneCapTest = Math.max(1, Number(data.n) || 1000); return; }
    // Fix C test seam — force the revision shard to be unreadable, to exercise the fail-safe (transient) path.
    if (data.type === "__test_fail_shard" && (this.env as any).TEST_MODE === "1") { this._failShard = !!data.on; return; }
    // WS-SV test seam — write a LEGACY cell exactly as a pre-fix build could have stored it (e.g. 3 strokes, 4 putts),
    // to exercise the unresolved-state handling. TEST_MODE only; production never binds it.
    if (data.type === "__test_legacy_cell" && (this.env as any).TEST_MODE === "1") {
      await this.withWriteLock(async () => { const st = await this.ctx.storage.get<any>("state"); if (!st) return; const pid = String(data.pid), h = Number(data.hole);
        st.scores[pid] = st.scores[pid] || {}; st.scores[pid][h] = Number(data.strokes); st.stats = st.stats || {}; st.stats[pid] = st.stats[pid] || {}; st.stats[pid][h] = { ...(st.stats[pid][h] || {}), putts: Number(data.putts) };
        await this.ctx.storage.put("state", st); this.broadcast({ type: "state", state: st }); });
      try { ws.send(JSON.stringify({ type: "__test_legacy_ok" })); } catch { /* */ }
      return;
    }
    // F-E test seam — seed recorded progression with historical timestamps (reports need real hole times that a
    // test cannot wait for). TEST_MODE only; production never binds it.
    // [WS-CID consent] test seams (TEST_MODE only): make the next withdrawal purge crash after N deletions, and replay a
    // score-time stamp captured at an OLD consent epoch (a stale operation that started before a withdrawal).
    if (data.type === "__test_purge_crash" && (this.env as any).TEST_MODE === "1") { this._purgeCrashAfter = Number(data.after) || 0; try { ws.send(JSON.stringify({ type: "__test_ok" })); } catch { /* */ } return; }
    if (data.type === "__test_stale_stamp" && (this.env as any).TEST_MODE === "1") {
      const st = await this.ctx.storage.get<any>("state");
      if (data.gps) await this.progWrite(String(data.group), (rec) => { const h = (rec.h[String(data.hole)] ||= {}); h.gf = h.gf || Date.now(); h.gl = Date.now(); return true; }, this.gpsGuard(String(data.pid), Number(data.gen)));
      else await this.progScore(st, String(data.pid), Number(data.hole), Number(data.epoch));
      try { ws.send(JSON.stringify({ type: "__test_ok" })); } catch { /* */ }
      return;
    }
    if (data.type === "__test_prog" && (this.env as any).TEST_MODE === "1") {
      for (const [g, rec] of Object.entries<any>(data.groups || {})) await this.ctx.storage.put("prog:" + String(g).slice(0, 24), rec);
      try { ws.send(JSON.stringify({ type: "__test_prog_ok" })); } catch { /* */ }
      return;
    }

    // Identity: a connection declares which player it is, and whether it holds the round's admin
    // token (coordinator). Stored on the socket so it survives hibernation. The scoping below uses
    // it; casual rounds ignore it entirely.
    if (data.type === "identify") {
      const pid = String(data.pid || "");
      let coord = false;
      if (data.token) { const stored = await this.ctx.storage.get("adminToken"); coord = !!(stored && data.token === stored); }
      // F1 — verified GPS identity. identify NEVER issues a credential; it only VERIFIES against the
      // session key that was minted when this player was created (see addPlayer). So a connection can
      // never first-claim an existing or roster id here, and GPS fails closed for any identity whose
      // ownership cannot be proven with the key. Scoring identity (pid for canEdit scope) is still set,
      // so ordinary scoring and lightweight QR joining keep working without accounts.
      let verified = false;
      const sk = String(data.sk || "");
      if (pid) {
        const stored = await this.ctx.storage.get<string>("sk:" + pid);
        verified = stored != null && sk !== "" && sk === stored;
      }
      // Store the verified sk (skv) so each later mutating message can re-check it against live storage
      // (F2): a rotated/revoked credential no longer matches, so the socket loses scoring + GPS at once.
      // LGCID — keep the socket's device binding (first device id it presented) and register a joining device.
      const prevDev = this.devOf(ws), newDev = cleanDevId(data.dev), dev = prevDev || newDev;
      try { ws.serializeAttachment({ pid, coord, verified, skv: verified ? sk : "", ...(dev ? { dev } : {}) }); } catch { /* */ }
      if (dev && (!prevDev || !newDev || prevDev === newDev) && (pid || coord)) await this.ctx.storage.put("devSync", noteJoin(((await this.ctx.storage.get<DevSync>("devSync")) || {}) as DevSync, dev, { pid, coord }));
      // D03 — positive authenticated-ready signal AFTER identify is processed. The client gates outbox replay
      // on THIS (not on the pre-auth initial state broadcast), so ops never replay before identity is set.
      // 2D — echo the client's request nonce (rid) so the client can correlate THIS response to the exact
      // identify it sent, rejecting a stale/overlapping one.
      // TOUR7 — a tournament round sends nothing before identify; now send this socket its own view (also on a
      // re-identify: account switch, sign-out, a different golfer), before `identified` so the state is in place.
      { const st7: any = await this.ctx.storage.get("state"); if (st7?.tournament) this.delta.rebind(ws, st7); }
      try { ws.send(JSON.stringify({ type: "identified", pid, verified, coord, rid: data.rid ?? null })); /* coord: this socket holds the round's organizer token, so the app may send scores without a seat of its own */ } catch { /* */ }
      return;
    }

    // F1 — coordinator-gated first-claim for a PRE-CREATED roster player that has no GPS credential
    // yet (the round creator's own seeded identity, or a player the coordinator set up). This is the
    // only way a seeded roster id gets a key, and it requires a valid admin token: a tokenless socket
    // can NEVER claim a roster id, so the first-claim attack stays closed. identify remains strictly
    // verify-only. Mint-once: an id that already holds a key is never re-issued (no silent re-claim).
    if (data.type === "claim") {
      const id = String(data.id || "");
      const stored = await this.ctx.storage.get("adminToken");
      const isCoord = !!(stored && data.token && data.token === stored);
      if (!id || !isCoord) return;
      const st = await this.ctx.storage.get<any>("state");
      if (!st || !Array.isArray(st.players) || !st.players.some((p: any) => p.id === id)) return;
      if (await this.ctx.storage.get<string>("sk:" + id)) return; // already claimed — never re-issue
      const sk = crypto.randomUUID().replace(/-/g, "");
      await this.ctx.storage.put("sk:" + id, sk);
      try { ws.send(JSON.stringify({ type: "session", pid: id, sk })); } catch { /* */ }
      return;
    }

    // WS-LG — a phone reports how many score changes it still holds for each player that the round hasn't accepted
    // (worker/roundSync.ts). Only ever blocks league filing; accepted from an identified player or the host.
    if (data.type === "syncReport") {
      const who = this.ident(ws);
      // LGCID — a socket is bound to the first device id it presents; a report naming another device is ignored.
      // Accepted from an identified player / the host, or from a device that has had a score accepted in this round.
      const dev = cleanDevId(data.dev), bound = this.devOf(ws);
      if (!dev || (bound && bound !== dev)) return;
      const known = ((await this.ctx.storage.get<DevSync>("devSync")) || {}) as DevSync;
      if (!who.pid && !who.coord && !(known[dev]?.opAt)) return;
      if (!bound) { try { ws.serializeAttachment({ ...(ws.deserializeAttachment() as any || {}), dev }); } catch { /* */ } }
      const st = await this.ctx.storage.get<any>("state");
      const ids = Array.isArray(st?.players) ? st.players.map((p: any) => String(p?.id || "")) : [];
      await applySyncReport(this.ctx.storage, dev, data.pend, ids, Date.now(), { pid: who.pid, coord: who.coord });
      return;
    }
    // LGCID test seam (TEST_MODE only): age a device's records so "stale" can be exercised without waiting 10 minutes.
    if (data.type === "__test_age_dev" && (this.env as any).TEST_MODE === "1") {
      const all = ((await this.ctx.storage.get<DevSync>("devSync")) || {}) as DevSync; const e = all[String(data.dev || "")]; const by = Number(data.ms) || 0;
      if (e) { if (e.at) e.at -= by; if (e.seen) e.seen -= by; if (e.opAt) e.opAt -= by; if (e.joined) e.joined -= by; await this.ctx.storage.put("devSync", all); }
      try { ws.send(JSON.stringify({ type: "__test_aged" })); } catch { /* */ }
      return;
    }

    // F2 (hardened) — explicit, authorized "start sharing". Only the verified owner may enable, and
    // each enable bumps a persisted generation. Positions are accepted only while on the CURRENT
    // generation (see pos), so a delayed message from a previous sharing session can never restore a
    // location, even after sharing is re-enabled or the DO storage restarts.
    if (data.type === "shareStart") {
      const who = await this.identLive(ws);
      const id = String(data.id || "");
      if (!id || id !== who.pid || !who.verified) return;
      // Authoritative completion: once a coordinator has ended the event (endPositions), sharing cannot
      // be reactivated by anyone. A golfer's personal withdrawal (posClear) does NOT set this, so an
      // individual who stopped may still re-share while the event is live — only the coordinator's
      // event-end is terminal.
      if (await this.ctx.storage.get<boolean>("posEnded")) return;
      const prev = await this.ctx.storage.get<any>("share:" + id);
      const gen = ((prev && prev.gen) || 0) + 1;
      await this.ctx.storage.put("share:" + id, { gen, on: true });
      delete this.clearedAt[id];
      // Echo the client's operation id so the client can bind this ack to the exact enable it issued for
      // the current player (a stale shareAck for a superseded enable is ignored).
      const op = data.op != null ? String(data.op) : undefined;
      try { ws.send(JSON.stringify({ type: "shareAck", id, gen, op })); } catch { /* */ }
      return;
    }

    // Live group positions — relayed live, never stored. Opt-in per player. In an outing a position
    // reaches only the player's own group (and coordinators); a casual round relays to everyone.
    if (data.type === "pos") {
      // Terminal event completion: once a coordinator has ended the event, reject EVERY position
      // submission — including legacy messages that carry no generation and any player credentialed
      // after completion. shareStart is already refused, so this closes the remaining pos path too.
      if (await this.ctx.storage.get<boolean>("posEnded")) return;
      const lat = Number(data.lat), lng = Number(data.lng), id = String(data.id || "");
      if (!id || !isFinite(lat) || !isFinite(lng)) return;
      // F1 — validate coordinate ranges; reject impossible fixes.
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return;
      // F1 — fail closed: a position may be posted only for the socket's OWN verified identity, and
      // only for a CURRENT roster player. A client can never submit coordinates under another id, an
      // unverified claimant is dropped, and a removed player can no longer post.
      const who = await this.identLive(ws);
      if (id !== who.pid || !who.verified) return;
      const stRoster = await this.ctx.storage.get<any>("state");
      if (!stRoster || !Array.isArray(stRoster.players) || !stRoster.players.some((p: any) => p.id === id)) return;
      const now = Date.now();
      // F2 (hardened) — a position is accepted only while sharing is ON and stamped with the CURRENT
      // generation. This rejects delayed/replayed messages from a previous session (or after a
      // disable) and survives a storage restart because the generation is persisted. Older clients
      // that send no generation fall back to the short in-memory replay guard.
      const sh = await this.ctx.storage.get<any>("share:" + id);
      if (data.gen !== undefined || sh) {
        if (!sh || !sh.on || Number(data.gen) !== sh.gen) return;
      } else {
        if (this.clearedAt[id] && now - this.clearedAt[id] < POS_CLEAR_GUARD_MS) return;
      }
      // F-B — optional fix age (ms, measured on the sending device's own clock: now - fix time). A fix that
      // is stale or from the future is not a current position: it is neither stored nor relayed.
      if (data.age !== undefined && data.age !== null) { const ageN = Number(data.age); if (!isFinite(ageN) || ageN < -5000 || ageN > 60000) return; }
      const accN = Number(data.acc);
      const acc = isFinite(accN) && accN >= 0 && accN <= 10000 ? accN : undefined; // F1 — accuracy range
      const hole = Number.isInteger(data.hole) && data.hole >= 1 && data.hole <= 27 ? Number(data.hole) : undefined;
      // Persist the latest fix with a SERVER receipt timestamp (never a client-supplied time), so
      // freshness is server-authoritative. Throttled, and kept OUT of the broadcast state so the
      // per-group scoping still holds. A DO alarm expires it if updates stop (see alarm()).
      if (now - (this.lastStore[id] || 0) > 9000) {
        this.lastStore[id] = now;
        this.ctx.storage.put("pos:" + id, { lat, lng, ts: now, hole, acc }).catch(() => {});
        this.ensurePosAlarm().catch(() => {});
        // F-A/F-B — progression evidence: only an outing, only an accurate fix (<= 50 m), only a hole number
        // that exists in this round's layout.
        const grp = groupOf(stRoster, id);
        if (stRoster.outing && grp && hole && acc !== undefined && acc <= 50 && Array.isArray(stRoster.course) && stRoster.course.some((h: any, i: number) => (Number(h?.num) || i + 1) === hole)) {
          this.progWrite(grp, (rec) => { const h = (rec.h[String(hole)] ||= {}); if (!h.gf) h.gf = now; h.gl = now; if (!rec.first) rec.first = now; return true; }, sh ? this.gpsGuard(id, sh.gen) : undefined); // [WS-CID consent] re-checked under the lock
        }
      }
      const msg = { type: "pos", id, lat, lng, acc, hole, ts: now };
      // F3 — precise GPS reaches authorized participants only: an outing's own group (+coordinator),
      // or, in a casual round, the verified players — never a spectator or unauthorized socket.
      if (stRoster.outing) await this.relayScoped(ws, msg, groupOf(stRoster, id), stRoster);
      else await this.relayVerified(ws, msg, stRoster);
      return;
    }
    if (data.type === "posClear") {
      const id = String(data.id || "");
      if (!id) return;
      // F1 — only the owner (own verified identity) or a coordinator may clear a position. An
      // unauthorized clear for someone else's id is rejected.
      const who = await this.identLive(ws);
      if (!(who.coord || (id === who.pid && who.verified))) return;
      const prevSh = await this.ctx.storage.get<any>("share:" + id);
      // Rapid stop/start: if a NEWER shareStart (higher generation) has already re-enabled sharing after
      // this withdrawal was issued, the withdrawal is stale — honor the latest user intent and do not
      // turn sharing off. A withdrawal with no (or non-positive) generation is treated as current and
      // always wins (privacy-first), so reconnect-delivered withdrawals still clear. Either way we ack
      // so the client stops retrying.
      const op = data.op != null ? String(data.op) : undefined;
      const reqGen = Number(data.gen);
      if (isFinite(reqGen) && reqGen > 0 && prevSh && prevSh.on && (prevSh.gen || 0) > reqGen) {
        // Superseded: a newer enable replaced this withdrawal. Ack with applied:false (echoing the op) so
        // the client stops retrying this specific operation without treating sharing as turned off.
        try { ws.send(JSON.stringify({ type: "clearAck", id, op, applied: false, gen: prevSh.gen })); } catch { /* */ }
        return;
      }
      // F2 — consent withdrawal: persist sharing OFF (survives restart), delete the stored latest fix,
      // and set a short guard. Re-enabling requires an explicit shareStart (new generation), so no
      // delayed message can restore the marker. This removes precise GPS, not merely recolors it.
      this.clearedAt[id] = Date.now();
      const clearedGen = (prevSh && prevSh.gen) || 0;
      await this.ctx.storage.put("share:" + id, { gen: clearedGen, on: false });
      await this.ctx.storage.delete("pos:" + id);
      delete this.lastStore[id];
      const st = await this.ctx.storage.get<any>("state");
      // [WS-F] GPS consent withdrawal also deletes the GPS-derived progression evidence (gf/gl hole-arrival
      // stamps) of the golfer's group: those stamps are group-level and cannot be attributed to one phone, so
      // all of them go. Score submission times (s/c) stay: they come from scoring, not from location sharing.
      if (st && st.outing) { const gw = groupOf(st, id); if (gw) await this.progWrite(gw, (rec) => { let ch = false; for (const h of Object.values<any>(rec.h || {})) { if (h && (h.gf || h.gl)) { delete h.gf; delete h.gl; ch = true; } } return ch; }); }
      if (st && st.outing) await this.relayScoped(ws, { type: "posClear", id }, groupOf(st, id), st);
      else await this.relayVerified(ws, { type: "posClear", id }, st);
      // Consent acknowledgment: confirm to the withdrawing socket that the server has durably recorded
      // the withdrawal and deleted the stored fix. Bound to the player id AND the client's operation id
      // (applied:true), so the client can retry until acknowledged, match the exact withdrawal it issued,
      // and never let a delayed ack from an earlier withdrawal clear a newer pending one.
      try { ws.send(JSON.stringify({ type: "clearAck", id, op, applied: true, gen: clearedGen })); } catch { /* */ }
      return;
    }

    // F2 — round completion / clear-the-board: a coordinator purges every stored fix and marks all
    // sharing OFF, so no position lingers past the end of play. Complements disconnect cleanup,
    // consent withdrawal and the stale-sweep alarm.
    if (data.type === "endPositions") {
      const who = this.ident(ws);
      if (!who.coord) return;
      const pm = await this.ctx.storage.list<any>({ prefix: "pos:" });
      for (const k of pm.keys()) await this.ctx.storage.delete(k);
      const sm = await this.ctx.storage.list<any>({ prefix: "share:" });
      for (const [k, v] of sm) await this.ctx.storage.put(k, { gen: (v && v.gen) || 0, on: false });
      this.lastStore = {};
      // Authoritative, terminal completion: mark the event ended so no shareStart can reactivate GPS
      // afterwards. This is the coordinator ending the whole event, distinct from a golfer's own clear.
      await this.ctx.storage.put("posEnded", true);
      this.broadcast({ type: "posClearAll" });
      return;
    }

    // STORE — an op only READS this copy before its write lock (the lock reads its own), so it gets a shallow copy of
    // the authoritative state instead of a deep one; every other message type mutates `state` and gets a deep copy.
    const state = data.type === "op" ? await this.rstore.peekState().then((p) => (p ? { ...p } : p)) : await this.ctx.storage.get<any>("state");
    if (!state) return;
    // An org outing created without a roster has no `players` array; normalize so self-join/claim paths work
    // instead of throwing on `state.players.length` (found by the P5 pace test seed).
    if (!Array.isArray(state.players)) state.players = [];
    if (!state.scores || typeof state.scores !== "object") state.scores = {};
    if (state.outing && !this.hadFinal && data.type !== "op" && data.type !== "chat") await noteFinal(this, state); // P15: a result it has now is remembered
    // Coordinator authorization, resolved once. Org-owned rounds fail CLOSED — a valid coordinator
    // token is REQUIRED (and org outings never distribute one to staff, so client coordinator actions
    // on an org outing are refused; management stays on the org-permission layer). Independent/casual
    // rounds keep legacy behavior (the token gates only when one exists).
    const adminStored = await this.ctx.storage.get<string>("adminToken");
    const coordOK = state.orgId ? (!!adminStored && data.token === adminStored) : (!adminStored || data.token === adminStored);

    if (data.type === "chat") {
      const text = String(data.text || "").trim().slice(0, 280);
      const name = String(data.name || "").trim().slice(0, 24) || "Guest";
      if (!text) return;
      const msg = { id: Math.random().toString(36).slice(2, 9), name, text, ts: Date.now() };
      state.chat = [...(state.chat || []), msg].slice(-80); // keep last 80
      await this.ctx.storage.put("state", state);
      if (state.tournament) { const f = JSON.stringify({ type: "chatMsg", msg }); for (const w of this.ctx.getWebSockets()) if (this.tour7.chatTo(w, state)) { try { w.send(f); } catch { /* */ } } } // TOUR7 — entrants and staff only
      else this.broadcast({ type: "chatMsg", msg });
      return;
    }

    if (data.type === "addPlayer") {
      const id = String(data.id || "");
      const name = String(data.name || "").trim().slice(0, 24);
      const grp = data.group != null ? String(data.group) : undefined;
      if (!id || !name) return;
      // A.2d condition 11 (F5) — on a REGISTRATION-MANAGED outing, an ORDINARY (non-coordinator) self-join
      // may NOT mint a scoring slot or sk: that would bypass registration-managed capacity and let anyone
      // claim an assigned roster slot by guessing its pid. Those outings are staff-managed — players enter
      // only via staff `assign` + the derived claim card (`claim-redeem`). The coordinator keeps the legacy
      // manual-add path (coordOK) for last-minute additions. `regManaged` is sticky (set when signup opens
      // or staff assign), so enforcement persists after signup closes or rotates. Legacy org outings that
      // never used registration, and independent/casual rounds, are unchanged.
      // Registration-backed (course-managed) outings refuse anonymous self-join scoring: regManaged is
      // sticky from the moment signup/registration opens, so these always require a secure claim. Casual and
      // unmanaged rounds keep normal self-join. The coordinator (organizer) is unaffected. (The real
      // check-in-to-credential bypass was the group-checkin "enter" action, removed in Contract E above.)
      if (state.regManaged && !coordOK) { try { ws.send(JSON.stringify({ type: "joinRefused", reason: "managed-outing" })); } catch { /* */ } return; }
      if (state.players.length >= MAX_PLAYERS) return; // roster ceiling (36 foursomes + headroom)
      // An outing offers the foursomes its organizer set (groupCount): a golfer cannot put themselves in a numbered
      // group beyond them. The organizer still can (and such a group is then open to join).
      { const gN = grp != null && /^\d+$/.test(grp) ? parseInt(grp, 10) : NaN; if (state.outing && !coordOK && Number.isInteger(gN) && gN > outingGroupLimit(state)) { try { ws.send(JSON.stringify({ type: "joinRefused", reason: "no-such-group", groups: outingGroupLimit(state) })); } catch { /* */ } return; } }
      const hcp = Math.max(0, Math.min(54, parseInt(data.hcp) || 0));
      const unset = data.hcpSet === false || !Number.isFinite(parseInt(data.hcp)); // none given: say so, never a silent 0
      if (!state.players.some((p: any) => p.id === id)) {
        state.players.push({ id, name, hcp: unset ? 0 : hcp, ...(unset ? { hcpSet: false } : {}), ...(grp ? { group: grp } : {}) });
        await this.ctx.storage.put("state", state);
        // F1 — atomic credential issuance bound to player CREATION: mint this player's GPS session key
        // once, here, and hand it ONLY to the connection that created them (self-join device, or the
        // coordinator for a pre-created roster player). identify never issues one, so this is the sole,
        // securely-bound claim; an already-existing id mints nothing (no silent re-claim).
        if (!(await this.ctx.storage.get<string>("sk:" + id))) {
          const sk = crypto.randomUUID().replace(/-/g, "");
          await this.ctx.storage.put("sk:" + id, sk);
          try { ws.send(JSON.stringify({ type: "session", pid: id, sk })); } catch { /* */ }
        }
        this.broadcast({ type: "state", state });
      }
    } else if (state.tournament && TOUR_BLOCKED_WS.has(String(data.type))) {
      // Tournaments — individual stroke play under committee control: no side contests, games, presses, team
      // ball, rule edits or roster edits over the socket (those would bypass the frozen rules / audit trail).
      return;
    } else if (data.type === "op") {
      // Package B B-1 — durable, idempotent, revision-gated scoring op (score/clear/stat/teamScore). The
      // client's outbox drives these so a weak-signal/offline edit is never lost; the DO dedupes by opId,
      // gates by per-cell revision + authorship + sequence (so a stale offline edit can't overwrite a newer
      // acknowledged correction), persists BEFORE acknowledging (durable ack), and broadcasts.
      if (data.op && data.op.kind === "pick") await this.applyPick(ws, data.op);   // a side-game pick: its own rules, the same transport
      else await this.applyOp(ws, state, data.op);
    } else if (data.type === "conflictAck") {
      // League integrity (E) — "Use theirs": an AUTHORIZED editor of the cell's player accepts the stored value for a
      // conflict their op lost. Only clears the record while the cell is still at the conflicted revision.
      const opId = typeof data.opId === "string" ? data.opId.slice(0, 200) : "";
      if (!opId) return;
      await this.withWriteLock(async () => {
        const rec = await this.ctx.storage.get<any>("ao:" + opId); if (!rec || rec.outcome !== "conflict") return; // STORE: per-op ledger key
        const sconf = this._sconf ?? await this.loadSconf();
        const c = sconf[rec.cellKey]; if (!c || c.rev !== rec.rev) return;
        const st = await this.ctx.storage.get<any>("state");
        if (!st || !this.canEditWho(await this.identLive(ws), st, String(c.pid))) return;
        delete sconf[rec.cellKey];
        await this.ctx.storage.put("sconf", sconf);
      });
    } else if (data.type === "score") {
      const hole = Number(data.hole);
      const strokes = Number(data.strokes);
      if (!Number.isInteger(hole) || hole < 1 || hole > 18) return;
      if (!Number.isInteger(strokes) || strokes < 1 || strokes > 30) return;
      if (!state.players.some((p: any) => p.id === data.playerId)) return;
      if (!this.canEditWho(await this.identLive(ws), state, String(data.playerId))) return;
      if (state.tournament && await tourScoreGate(this.ctx.storage, String(data.playerId), hole)) return;
      // WS-SV — strokes below the recorded putts are refused (the op path returns the structured reason).
      // P0-TOUR — `tourAuthz` re-checks the writer against the state reloaded after the tournament gate.
      const s1 = await this.writeLegacyCell(`score:${data.playerId}:${hole}`, (st) => { if (svScoreCheck(st, String(data.playerId), hole, strokes)) return false; st.scores[data.playerId] = st.scores[data.playerId] || {}; st.scores[data.playerId][hole] = strokes; }, this.tourAuthz(ws, String(data.playerId)));
      if (s1) this.broadcast({ type: "state", state: s1 });
      if (s1) await this.progScore(s1, String(data.playerId), hole);
    } else if (data.type === "clear") {
      const hole = Number(data.hole);
      if (!this.canEditWho(await this.identLive(ws), state, String(data.playerId))) return;
      if (state.tournament && await tourScoreGate(this.ctx.storage, String(data.playerId), hole)) return;
      if (state.scores[data.playerId]) {
        const s1 = await this.writeLegacyCell(`score:${data.playerId}:${hole}`, (st) => { if (st.scores[data.playerId]) delete st.scores[data.playerId][hole]; }, this.tourAuthz(ws, String(data.playerId)));
        if (s1) this.broadcast({ type: "state", state: s1 });
      }
    } else if (data.type === "stat") {
      // Per-hole stat capture: fairway hit (fir) and putts. Same edit-scoping as a score.
      const hole = Number(data.hole);
      if (!Number.isInteger(hole) || hole < 1 || hole > 18) return;
      if (!state.players.some((p: any) => p.id === data.playerId)) return;
      const whoS = await this.identLive(ws);
      if (!this.canEditWho(whoS, state, String(data.playerId))) return;
      if (state.tournament && await tourScoreGate(this.ctx.storage, String(data.playerId), hole)) return;
      const key = String(data.key);
      if (key !== "fir" && key !== "putts") return;
      const svRoleL = svStatRole(whoS, state, String(data.playerId));   // WS-SV — stat permission + validity
      const s1 = await this.writeLegacyCell(`stat:${key}:${data.playerId}:${hole}`, (st) => {
        if (svStatPermit(svRoleL, st, String(data.playerId), hole, key)) return false;
        if (key === "putts" && data.val != null && svPuttsCheck(st, String(data.playerId), hole, Number(data.val))) return false;
        st.stats = st.stats || {}; st.stats[data.playerId] = st.stats[data.playerId] || {};
        const cell = { ...(st.stats[data.playerId][hole] || {}) };
        if (key === "fir") applyFirWire(cell, validFirWire(data.val) ? data.val : !!data.val);
        else { const n = Number(data.val); if (data.val === null || !Number.isInteger(n) || n < 0 || n > 10) delete cell.putts; else cell.putts = n; }
        if (Object.keys(cell).length) st.stats[data.playerId][hole] = cell; else delete st.stats[data.playerId][hole];
        svStampStat(st, String(data.playerId), hole, key, svRoleL);
      }, this.tourAuthz(ws, String(data.playerId)));
      if (s1) this.broadcast({ type: "state", state: s1 });
    } else if (data.type === "contest") {
      // Field side-contests: closest-to-pin (ctp, lowest wins) and long drive (long, highest wins).
      const kind = String(data.kind); const hole = Number(data.hole); const pid = String(data.playerId || ""); const dist = Number(data.dist);
      if (kind !== "ctp" && kind !== "long") return;
      if (!Number.isInteger(hole) || hole < 1 || hole > 18) return;
      if (!state.players.some((p: any) => p.id === pid)) return;
      if (!isFinite(dist) || dist <= 0 || dist > 2000) return;
      if (!this.canEditWho(await this.identLive(ws), state, pid)) return;
      if (state.tournament && await tourScoreGate(this.ctx.storage, pid, hole)) return;
      state.contests = state.contests || { ctp: {}, long: {} };
      state.contests[kind] = state.contests[kind] || {};
      const cur = state.contests[kind][hole];
      const better = kind === "ctp" ? (!cur || dist < cur.dist) : (!cur || dist > cur.dist);
      if (better) { state.contests[kind][hole] = { id: pid, dist }; if (this.retiredNow) return; await this.ctx.storage.put("state", state); this.broadcast({ type: "state", state }); }
    } else if (data.type === "wolfPick") {
      // Messages from a phone on an earlier build. They go through the same authorization, validity rules and
      // per-pick revision as the desired-state `pick` operation (worker/roundPicks.ts); they carry no operation id.
      const r = pickRefOf({ t: "wolf", hole: data.hole }); if (r) await this.legacyPick(ws, r, () => data.partner);
    } else if (data.type === "bbbPick") {
      const r = pickRefOf({ t: "bbb", hole: data.hole, which: data.which }); if (r) await this.legacyPick(ws, r, () => data.player);
    } else if (data.type === "press") {
      // The old press message names no value: it flips what that phone was showing. Kept for phones on an earlier build;
      // not applied over another phone's change it cannot have seen yet (worker/roundPicks.ts flipUnseen).
      const r = pickRefOf({ t: "press", hole: data.hole, game: data.game }); if (r) await this.legacyPick(ws, r, (cur) => !cur, true);
    } else if (data.type === "teamScore") {
      const hole = Number(data.hole);
      const strokes = Number(data.strokes);
      const group = data.group != null ? String(data.group) : "";
      if (!group || !Number.isInteger(hole) || hole < 1 || hole > 18) return;
      if (!Number.isInteger(strokes) || strokes < 1 || strokes > 30) return;
      if (!this.canEditGroupWho(await this.identLive(ws), state, group)) return;
      if (state.tournament) return; // individual stroke play — no team ball
      const s1 = await this.writeLegacyCell(`team:${group}:${hole}`, (st) => { st.teamScores = st.teamScores || {}; st.teamScores[group] = st.teamScores[group] || {}; st.teamScores[group][hole] = strokes; });
      if (s1) this.broadcast({ type: "state", state: s1 });
    } else if (data.type === "setTeamMode") {
      if (!coordOK) return; // org-owned: fail closed; independent/casual: legacy
      if (data.mode === "bestball" || data.mode === "best2" || data.mode === "scramble") {
        state.teamMode = data.mode;
        if (this.retiredNow) return; await this.ctx.storage.put("state", state);
        this.broadcast({ type: "state", state });
      }
    } else if (data.type === "setRules") {
      if (!coordOK) return;
      if (data.handicapMode === "perHole" || data.handicapMode === "course" || data.handicapMode === "gross") state.handicapMode = data.handicapMode;
      if (data.formats && typeof data.formats === "object") {
        const f: any = {}; for (const k of ["net", "gross", "stableford", "chicago", "skins"]) f[k] = !!data.formats[k];
        if (Object.values(f).some(Boolean)) state.formats = f; // keep at least one format on
      }
      if (data.games && typeof data.games === "object") {
        const g: any = {}; for (const k of ["wolf", "nines", "sixes", "vegas", "nassau", "bbb", "bestball"]) g[k] = !!data.games[k];
        state.games = g;
      }
      if (data.stakes && typeof data.stakes === "object") {
        const s: any = {}; for (const k of ["skins", "nassau", "wolf", "nines", "vegas", "sixes", "bestball"]) { const v = Number(data.stakes[k]); if (isFinite(v) && v >= 0) s[k] = v; }
        state.stakes = s;
      }
      if (("gameId" in data || "sideGames" in data) && !state.outing) { const g9 = cleanRoundGames(data); state.gameId = g9.gameId; state.gameConfig = g9.gameConfig; state.sideGames = g9.sideGames; } // GAMES9
      if ("teams" in data) {
        const ids = Array.isArray(data.teams) ? data.teams.filter((x: any) => typeof x === "string") : [];
        const valid = ids.length === 2 && ids.every((id: string) => state.players.some((p: any) => p.id === id));
        state.teams = valid ? ids : [];
      }
      if (this.retiredNow) return; await this.ctx.storage.put("state", state);
      this.broadcast({ type: "state", state });
    } else if (data.type === "setHcp") {
      // A handicap set or corrected during the round: the organizer for anyone, a golfer for themselves. null = not set.
      const id = String(data.id || ""), h = data.hcp == null ? null : Number(data.hcp);
      if (h != null && !(h >= 0 && h <= 54)) return;
      if (!coordOK) { const who = await this.identLive(ws); if (who.pid !== id || (state.outing && (!who.verified || state.regManaged || state.orgId))) return; }
      await this.withWriteLock(async () => { // read again under the lock: a score saved meanwhile must not be written over
        const st = await this.ctx.storage.get<any>("state"), i = (st?.players || []).findIndex((p: any) => p.id === id);
        if (i < 0 || this.retiredNow) return;
        st.players[i] = { ...st.players[i], hcp: h == null ? 0 : Math.round(h * 10) / 10, hcpSet: h != null };
        await this.ctx.storage.put("state", st); this.broadcast({ type: "state", state: st });
      });
    } else if (data.type === "deleteGroup") {
      if (!coordOK) return;
      const g = String(data.group || "");
      if (!g) return;
      const removed = state.players.filter((p: any) => (p.group || "1") === g).map((p: any) => p.id);
      state.players = state.players.filter((p: any) => (p.group || "1") !== g);
      removed.forEach((id: string) => { if (state.scores) delete state.scores[id]; if (state.stats) delete state.stats[id]; });
      if (state.teamScores) delete state.teamScores[g];
      if (this.retiredNow) return; await this.ctx.storage.put("state", state);
      // F1 — revoke credentials and purge locations for every removed player; drop their markers.
      for (const id of removed) { await this.purgePlayer(id); this.broadcast({ type: "posClear", id }); }
      this.broadcast({ type: "state", state });
    } else if (data.type === "removePlayer") {
      if (!coordOK) return;
      const id = String(data.id || "");
      if (!id) return;
      state.players = state.players.filter((p: any) => p.id !== id);
      if (state.scores) delete state.scores[id];
      if (state.stats) delete state.stats[id];
      if (this.retiredNow) return; await this.ctx.storage.put("state", state);
      // F1 — revoke credential + purge location on removal so a removed player cannot keep sharing.
      await this.purgePlayer(id);
      this.broadcast({ type: "state", state });
      this.broadcast({ type: "posClear", id });
    } else if (data.type === "setMode") {
      if (data.game === "sixes" && (data.mode === "points" || data.mode === "skins")) {
        state.sixesMode = data.mode;
        if (this.retiredNow) return; await this.ctx.storage.put("state", state);
        this.broadcast({ type: "state", state });
      }
    }
  }

  async webSocketClose(ws: WebSocket) {
    // F2 cleanup — on disconnect, drop this player's stored fix promptly (unless another of their
    // own devices is still connected), so a dropped golfer disappears from the board without waiting
    // for the stale sweep. The alarm still covers abrupt losses where close never fires.
    try {
      const who = this.ident(ws);
      if (who.pid && who.verified) {
        const others = this.ctx.getWebSockets().some((s) => s !== ws && this.ident(s).pid === who.pid && this.ident(s).verified);
        if (!others) await this.ctx.storage.delete("pos:" + who.pid);
      }
    } catch { /* */ }
    try { ws.close(); } catch { /* already closing */ }
  }

  async webSocketError(ws: WebSocket) {
    try { ws.close(); } catch { /* */ }
  }

  // F2 — server-side stale-fix expiry. Scheduled whenever a fix is stored, so a position that
  // stops updating is purged even if no staff dashboard is ever opened. Reschedules while any
  // fix remains, then stops.
  async ensurePosAlarm() {
    const cur = await this.ctx.storage.getAlarm();
    if (cur == null) await this.ctx.storage.setAlarm(Date.now() + POS_SWEEP_MS);
  }

  async alarm() {
    try { await this.rstore.onAlarm(); } catch { /* STORE — idle checkpoint; retried by the next write or alarm */ }
    const now = Date.now();
    const map = await this.ctx.storage.list<any>({ prefix: "pos:" });
    let remaining = 0;
    for (const [k, v] of map) {
      if (!v || now - (Number(v.ts) || 0) > POS_STALE_MS) await this.ctx.storage.delete(k);
      else remaining++;
    }
    let next: number | null = remaining > 0 ? now + POS_SWEEP_MS : null;
    // Integrity 3 — a tournament PARENT re-delivers any projection a child round has not acknowledged (lost push,
    // lost ack, interrupted fan-out). The alarm is shared with the position sweep: the earlier wake-up wins.
    if (await this.ctx.storage.get("tour")) {
      try {
        const { retryTourDeliveries } = await import("./tournament.ts");
        const delay = await retryTourDeliveries(this);
        if (delay != null) next = next == null ? Date.now() + delay : Math.min(next, Date.now() + delay);
      } catch { next = next == null ? Date.now() + 30000 : Math.min(next, Date.now() + 30000); }
    }
    { const d = await eventAlarm(this); if (d != null) next = next == null ? Date.now() + d : Math.min(next, Date.now() + d); } // P15-E: an interrupted deletion finishes by itself
    if (next != null) await this.ctx.storage.setAlarm(next);
  }

  // F2 — a credential change (revoke OR rotate) must take effect on ALREADY-OPEN sockets too: ident()
  // reads the `verified` flag from the socket attachment set at identify time, so a revoked/rotated
  // credential would otherwise stay effective on a live connection. Clearing `verified` here means the
  // very next scoring (canEdit) or GPS (pos/shareStart) message on that socket is rejected — the device
  // must re-identify, which only succeeds against the CURRENT sk. The pos handler's roster + generation
  // checks are additional backstops. Returns the number of live sockets invalidated.
  // D5 — seat a freshly-registered walk-up into a playing group so they are never stranded (registered but
  // unplaced, and therefore unfindable in the Join flow). Fills the lowest-numbered group with space, else
  // opens the next group. Returns the group placed, or null if the roster is full (caller tells the golfer to
  // see staff). No-op if the golfer is already placed.
  async autoPlaceGolfer(store: any, golferId: string): Promise<{ group: string | null; placed: boolean }> {
    const g = store.getGolfer(golferId);
    if (!g || g.status !== "registered") return { group: null, placed: false }; // eligibility re-check at the boundary
    const pid = store.claimInfo(golferId)?.pid || ("gp_" + (await sha256Hex("pid:" + golferId)).slice(0, 18));
    let outcome: { group: string | null; placed: boolean } = { group: null, placed: false };
    const res = await this.mutateState((state: any) => {
      if (state.retired) return;                         // never place into a retired outing
      state.regManaged = true;
      if (!Array.isArray(state.players)) state.players = [];
      const existing = state.players.find((p: any) => p.id === pid);
      if (existing) { outcome = { group: existing.group != null ? String(existing.group) : null, placed: existing.group != null }; return; } // idempotent on retry
      if (state.players.length >= MAX_PLAYERS) return;    // roster full — leave unplaced (recoverable continuation)
      const cap = Math.max(1, Math.min(8, parseInt(state.groupSize) || 4));
      // A group is LOCKED for composition once it has scores — never silently add a golfer to a team/group
      // after scoring has begun (competition integrity). Individual scores or a team-ball score both lock it.
      const grpLocked = (gs: string) => {
        if (state.teamScores && state.teamScores[gs] && Object.keys(state.teamScores[gs] || {}).length) return true;
        return state.players.some((p: any) => String(p.group ?? "") === gs && state.scores && state.scores[p.id] && Object.keys(state.scores[p.id] || {}).length);
      };
      const counts: Record<string, number> = {}; let maxG = 0;
      for (const p of state.players) { const gg = String(p.group ?? ""); if (gg) { counts[gg] = (counts[gg] || 0) + 1; maxG = Math.max(maxG, parseInt(gg) || 0); } }
      let target: string | null = null;
      for (let n = 1; n <= maxG; n++) { const gs = String(n); if ((counts[gs] || 0) < cap && !grpLocked(gs)) { target = gs; break; } }
      if (!target) { if (maxG < MAX_GROUPS) target = String(maxG + 1); else return; } // open a new group, or leave unplaced for staff
      state.players.push({ id: pid, gid: golferId, name: String(g.name || "").slice(0, 24), hcp: 0, hcpSet: false, group: target, src: "walkup" });
      outcome = { group: target, placed: true };
    });
    if (!res || !res.persisted) return { group: null, placed: false }; // only report success on a PERSISTED write
    return outcome;
  }

  invalidateCred(id: string): number {
    let n = 0;
    for (const ws of this.ctx.getWebSockets()) {
      try {
        const a: any = ws.deserializeAttachment();
        if (a && typeof a === "object" && String(a.pid || "") === id && a.verified) {
          ws.serializeAttachment({ ...a, verified: false, skv: "" });
          try { ws.send(JSON.stringify({ type: "credentialRevoked", pid: id })); } catch { /* */ }
          this.tour7Rebind(ws); // TOUR7 — the revoked socket drops to the visitor view at once
          n++;
        }
      } catch { /* */ }
    }
    return n;
  }

  // TOUR7 — re-send a socket its (possibly narrower) view of a tournament round.
  tour7Rebind(ws: WebSocket) { void (async () => { const st: any = await this.ctx.storage.get("state"); if (st?.tournament && !st.retired) this.delta.rebind(ws, st); })().catch(() => {}); }

  // Revoke a player's GPS/scoring credential and clear all of their location state (on removal/unassign).
  async purgePlayer(id: string) {
    await this.ctx.storage.delete("sk:" + id);
    await this.ctx.storage.delete("pos:" + id);
    await this.ctx.storage.delete("share:" + id);
    delete this.lastStore[id];
    delete this.clearedAt[id];
    this.invalidateCred(id);
  }

  broadcast(obj: any) {
    if (obj && obj.type === "state" && obj.state) { this.delta.state(obj.state); this.spect.changed(false, obj.state); return; } // WS-DELTA; SPECT
    const msg = JSON.stringify(obj);
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(msg); } catch { /* dropped socket */ }
    }
  }

  relayExcept(sender: WebSocket, obj: any) {
    const msg = JSON.stringify(obj);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === sender) continue;
      try { ws.send(msg); } catch { /* dropped socket */ }
    }
  }

  // F3 — relay to authorized participants only (casual rounds): a coordinator, or a VERIFIED socket
  // whose identity is an actual player in this round. A spectator or unauthorized socket — even one
  // that verified a made-up id — is not a round player and is excluded, so precise GPS stays with the
  // round's real participants.
  async relayVerified(sender: WebSocket, obj: any, state: any) {
    const msg = JSON.stringify(obj);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === sender) continue;
      const who = this.ident(ws);
      if (who.coord) { try { ws.send(msg); } catch { /* */ } continue; }
      if (!(state && Array.isArray(state.players) && state.players.some((p: any) => p.id === who.pid))) continue;
      // R2-F3 — re-validate the recipient's credential against live storage at delivery (not the cached flag)
      if (!(await this.liveVerifiedRecipient(ws))) continue;
      try { ws.send(msg); } catch { /* dropped socket */ }
    }
  }

  // Relay to the sender's own group (by target group) plus any coordinator connection.
  async relayScoped(sender: WebSocket, obj: any, targetGroup: string | null, state: any) {
    const msg = JSON.stringify(obj);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === sender) continue;
      const who = this.ident(ws);
      // F1 — precise GPS reaches only a coordinator or a VERIFIED member of the target group.
      if (who.coord) { try { ws.send(msg); } catch { /* */ } continue; }
      if (!(targetGroup != null && groupOf(state, who.pid) === targetGroup)) continue;
      // R2-F3 — a recipient whose credential was revoked/rotated is excluded at delivery time, even if it
      // stays passively connected and sends nothing further.
      if (!(await this.liveVerifiedRecipient(ws))) continue;
      try { ws.send(msg); } catch { /* dropped socket */ }
    }
  }

  async markManaged(): Promise<void> {
    await this.mutateState((st) => { st.regManaged = true; });
  }

  // R2-F2 — serialized state read-modify-write. blockConcurrencyWhile guarantees that no other event
  // (another roster op, or a live WebSocket score/GPS write) is delivered while the callback runs, so a
  // roster mutation can NEVER overwrite a concurrent score with a stale snapshot, and two roster ops can
  // never interleave. The callback may be async (autofill awaits SQL + hashing). Returns the fresh state
  // (and the callback's value) for broadcasting AFTER the block. If there is no state, returns null.
  hadFinal = false; // P15: this outing has had a result, so it is kept (compDelete.ts)
  async mutateState<T = void>(fn: (state: any) => Promise<T> | T): Promise<{ state: any; result: T; persisted: boolean } | null> {
    const run = async () => {
      const state = await this.ctx.storage.get<any>("state");
      if (!state) return null;
      state.players = state.players || [];
      if (state.outing && !this.hadFinal) await noteFinal(this, state); // P15
      const result = await fn(state);
      // TEST-ONLY fault injection (R2-F2/A2e-3 evidence): env-gated — never active in production (TEST_MODE
      // unset). Simulates a LOST KV write AFTER the SQL claim(s) committed inside fn, and reports
      // persisted:false so the CALLER returns a non-OK result (A2e-3: never report a completed assignment
      // when the scoring roster was not persisted). The partial state is then fully healed by a retry.
      if ((this.env as any).TEST_MODE === "1" && (await this.ctx.storage.get<boolean>("__skipput"))) {
        await this.ctx.storage.delete("__skipput");
        return { state, result, persisted: false };
      }
      await this.ctx.storage.put("state", state);
      return { state, result, persisted: true };
    };
    const bcw = (this.ctx as any).blockConcurrencyWhile;
    return typeof bcw === "function" ? await bcw.call(this.ctx, run) : await run();
  }
  // Golfers that are FULLY assigned = have a live claim AND a scoring player on the roster (R2-F2). A claim
  // whose scoring player was never persisted (interrupted assignment) is NOT fully assigned, so it is
  // re-placed on the next assign/autofill rather than being mistaken for a completed assignment.
  fullyAssignedGolferIds(store: RegStore, state: any): Set<string> {
    const playerIds = new Set((state.players || []).map((p: any) => p.id));
    return new Set(store.assignedClaims().filter((r) => playerIds.has(r.pid)).map((r) => r.golferId));
  }

  // A.2h — AUTOMATIC playing-group formation, decoupled from credentials. For each confirmed GROUP
  // registration, ensure its golfers exist as playing-group MEMBERS (state.players) — WITHOUT issuing any
  // scoring claim. Individuals are never auto-placed (they stay in the pool). Idempotent and staff-safe:
  //   • a registered group whose members are ALL still unplaced becomes one new playing group, kept intact;
  //   • if ANY of its golfers is already placed (auto earlier, or moved by staff), the group is left alone
  //     — never duplicated, never overwritten;
  //   • waitlisted/cancelled registrations are excluded (only status "registered");
  //   • the registered group name carries onto the playing group.
  // Membership grants NO scoring access on its own — a pass must still be explicitly issued and redeemed.
  // Returns true if it changed state.players/groupNames. Safe to run on every staff read (fast no-op when
  // there is nothing to form), which also reconciles pre-existing outings without destructive regrouping.
  // Is a confirmed group registration eligible for AUTOMATIC formation right now? Shared by the read-time
  // pre-check and the reconciler so they never disagree (no wasted writes, no silent partial placement).
  autoFormEligible(reg: any, state: any, placed: Set<string>, sizeCap: number): { ok: boolean; members: any[] } {
    if (reg.kind !== "team") return { ok: false, members: [] };
    if ((state.formedRegs || []).map(String).includes(String(reg.id))) return { ok: false, members: [] }; // formed once already
    const members = reg.golfers.filter((g: any) => !placed.has(String(g.id)));
    if (!members.length || members.length !== reg.golfers.length) return { ok: false, members: [] };       // partial staff placement
    if (reg.golfers.length > sizeCap) return { ok: false, members: [] };                                   // oversized -> staff resolves
    if (state.players.length + members.length > MAX_PLAYERS) return { ok: false, members: [] };            // whole group must fit
    return { ok: true, members };
  }

  async reconcileAutoGroups(store: RegStore, state: any): Promise<boolean> {
    if (!Array.isArray(state.players)) state.players = [];
    if (!state.groupNames || typeof state.groupNames !== "object") state.groupNames = {};
    if (!Array.isArray(state.formedRegs)) state.formedRegs = []; // registration ids already auto-formed once (persisted)
    const sizeCap = Math.max(1, Math.min(8, parseInt(state.groupSize) || 4));
    const placed = new Set<string>();
    for (const p of state.players) if (p.gid) placed.add(String(p.gid));
    for (const r of store.assignedClaims()) if (state.players.some((p: any) => p.id === r.pid)) placed.add(String(r.golferId));
    const page = store.listRegistrations({ all: true, status: "registered" });
    let topGroup = 0;
    for (const p of state.players) { const n = parseInt(p.group) || 0; if (n > topGroup) topGroup = n; }
    let changed = false;
    for (const reg of page.registrations) {
      if (topGroup >= MAX_GROUPS) break;
      const elig = this.autoFormEligible(reg, state, placed, sizeCap);
      if (!elig.ok) continue;
      const g = ++topGroup;                                               // one new group per registered group, kept intact
      if (reg.teamName && !state.groupNames[g]) state.groupNames[g] = String(reg.teamName).slice(0, 40);
      for (const gg of elig.members) {
        const pid = "gp_" + (await sha256Hex("pid:" + gg.id)).slice(0, 18);  // deterministic — matches a later claim's pid
        if (state.players.some((p: any) => p.id === pid)) continue;
        state.players.push({ id: pid, gid: String(gg.id), name: String(gg.name).slice(0, 24), hcp: 0, hcpSet: false, group: String(g), src: "auto" });
        placed.add(String(gg.id)); changed = true;
      }
      state.formedRegs.push(String(reg.id));                              // record formation — a later staff removal is NOT undone
    }
    return changed;
  }

  // LGCID — the device id this socket is bound to ("" until it presents one).
  devOf(ws: WebSocket): string { try { const a: any = ws.deserializeAttachment(); return a && typeof a === "object" ? cleanDevId(a.dev) : ""; } catch { return ""; } }
  // A connection's declared identity, read from its hibernation-safe attachment (sync; no storage read).
  ident(ws: WebSocket): { pid: string; coord: boolean; verified: boolean; skv: string } {
    try { const a: any = ws.deserializeAttachment(); if (a && typeof a === "object") return { pid: String(a.pid || ""), coord: !!a.coord, verified: !!a.verified, skv: String(a.skv || "") }; } catch { /* */ }
    return { pid: "", coord: false, verified: false, skv: "" };
  }

  // F2 — authoritative identity for a MUTATING message: re-validates the cached `verified` flag against
  // the CURRENT stored credential. Clearing the attachment flag from another request (purge/rotate) is not
  // reliably observed by a hibernatable socket's later message, so every scoring/GPS mutation re-checks the
  // live sk here. A revoked or rotated credential therefore stops working on the very next message, and the
  // stale attachment is corrected so relay loops see the truth too.
  async identLive(ws: WebSocket): Promise<{ pid: string; coord: boolean; verified: boolean; skv: string }> {
    const a = this.ident(ws);
    if (a.pid && a.verified) {
      const cur = await this.ctx.storage.get<string>("sk:" + a.pid);
      if (!cur || a.skv === "" || cur !== a.skv) {
        a.verified = false; a.skv = "";
        try { const d = this.devOf(ws); ws.serializeAttachment({ pid: a.pid, coord: a.coord, verified: false, skv: "", ...(d ? { dev: d } : {}) }); } catch { /* */ } // LGCID keeps the device binding
        this.tour7Rebind(ws); // TOUR7 — a rotated/revoked key drops this socket to the visitor view
      }
    }
    return a;
  }
  // Package B B-1 — apply a durable, idempotent, revision-gated scoring op. Called for a `op` message.
  // Protocol: each op carries { opId, kind, playerId, hole, value, key?, scorer, seq, basis }.
  //  - opId     : globally-unique id -> at-most-once apply (idempotent replay after reconnect/restart).
  //  - scorer   : the authorship identity (verified pid / account) the edit was made under.
  //  - seq      : the client's per-cell monotonic counter -> the SAME author's newer edit supersedes theirs.
  //  - basis    : the server cell revision the client last observed -> a stale edit (basis < current rev)
  //               from a DIFFERENT author loses to the newer acknowledged correction (conflict, not clobber).
  // The DO persists state + the applied-op record BEFORE sending the ack, so an ack means DURABLE storage
  // (not mere receipt). On a loss it still records the opId (so the client stops retrying) and returns the
  // authoritative value for a safe recovery path. Authorization reuses canEditWho (revoked/rotated creds fail).
  async applyOp(ws: WebSocket, state: any, op: any): Promise<void> {
    // B1-C04 — strict input validation (type, size, ranges) before anything else.
    if (!op || typeof op !== "object") return;
    const opId = typeof op.opId === "string" ? op.opId : "";
    if (!opId || opId.length > 200) return;
    const kind = String(op.kind || "");
    const playerId = String(op.player ?? op.playerId ?? "");
    const hole = Number(op.hole);
    const clientScorer = op.scorer == null ? "" : String(op.scorer).slice(0, 80);
    const seq = Number(op.seq);
    const basis = Number(op.basis);
    const ackBad = (error: string) => { try { ws.send(JSON.stringify({ type: "opAck", opId, applied: false, error })); } catch { /* */ } };
    if (!["score", "clear", "stat", "teamScore"].includes(kind)) return ackBad("bad-kind");
    if (!Number.isInteger(hole) || hole < 1 || hole > 18) return ackBad("bad-hole");
    if (!Number.isInteger(seq) || seq < 0 || seq > 1e7) return ackBad("bad-seq");
    if (!Number.isInteger(basis) || basis < 0 || basis > 1e9) return ackBad("bad-basis");

    const emitConflict = (cellKey: string, value: any, rev: number) => { try { ws.send(JSON.stringify({ type: "opConflict", opId, cellKey, server: { value, rev } })); } catch { /* */ } };

    // D04 — round/environment binding: the op's declared code/env (if present) must match THIS round object,
    // so an op can never be mis-applied to a different round or across the sandbox/prod boundary.
    if (op.code != null && String(op.code).toUpperCase() !== String(state.code || "").toUpperCase()) return ackBad("wrong-round");
    if (op.env != null && String(op.env) !== String(state.env || "prod")) return ackBad("wrong-env");

    // D04 — AUTHORIZE BEFORE the dedup lookup, so a replayed op from a now-revoked/rotated credential is
    // rejected (forbidden) and never discloses a prior operation's recorded outcome.
    const who = await this.identLive(ws);
    if (kind === "teamScore") { if (!this.canEditGroupWho(who, state, String(op.group || ""))) return ackBad("forbidden"); }
    else {
      if (!state.players.some((p: any) => p.id === playerId)) return ackBad("no-player");
      if (!this.canEditWho(who, state, playerId)) return ackBad("forbidden");
    }
    // Tournaments — authoritative lifecycle/entry gate (suspended/final/cancelled events and WD/DQ/NC golfers
    // accept no scores; individual stroke play has no team ball). Inert for every non-tournament round.
    // The early check below is a fast refusal only; the AUTHORITATIVE check runs again inside the write lock (the
    // same lock every tournament lifecycle/entry mutation takes), so check + write are one critical section.
    const tourRefuse = (g: { error: string; transient: boolean }) => { try { ws.send(JSON.stringify({ type: "opAck", opId, applied: false, error: g.error, ...(g.transient ? { transient: true } : {}) })); } catch { /* */ } };
    if (state.tournament) {
      if (kind === "teamScore") return ackBad("no-team-ball");
      const g = await tourGateDetail(this.ctx.storage, playerId, hole);
      if (g) return tourRefuse(g);
    }

    // D04 — authorship for conflict resolution namespaces the server-verified identity (p:<pid> on a managed
    // round) WITH the client device tag, so two DEVICES of the SAME participant are DISTINCT authors and
    // basis-gate each other (they conflict rather than one silently superseding the other via sequence). The
    // device tag is NOT an authorization source — authz is enforced above by canEditWho.
    const author = `${(who.verified && who.pid) ? "p:" + who.pid : "c"}:${clientScorer}`;

    const cellKey = kind === "teamScore" ? `team:${String(op.group || "")}:${hole}`
      : kind === "stat" ? `stat:${String(op.key || "")}:${playerId}:${hole}`
      : `score:${playerId}:${hole}`;

    const cellKey2 = cellKey;
    let progHit: any = null; // F-A — progression stamp, recorded after the scoring write lock is released
    await this.withWriteLock(async () => {
      // P0-TOUR — the gate runs BEFORE the state is loaded: a lease refresh inside it may apply a newer parent
      // projection to `state` (players, groups, round status). The state written below is the one read AFTER it,
      // and authorization is re-checked against that state, so the write can never persist a pre-refresh snapshot.
      const st0p = await this.rstore.peekState();   // STORE: read-only peek; the copy that is written is read below
      if (!st0p || st0p.retired || this.retiredNow) return;
      if (st0p.tournament) { const g = await this.tourGateLocked(playerId, hole); if (g) { tourRefuse(g); return; } }
      const st0 = st0p.tournament ? st0p : await this.ctx.storage.get<any>("state");
      const st = st0.tournament ? await this.ctx.storage.get<any>("state") : st0;   // fresh under the lock — no lost update
      if (!st || st.retired || this.retiredNow) return;
      if (st0.tournament && kind !== "teamScore") {
        if (!(st.players || []).some((p: any) => p.id === playerId)) return ackBad("no-player");
        if (!this.canEditWho(await this.identLive(ws), st, playerId)) return ackBad("forbidden");
      }
      // STORE — the dedup ledger is one key per op (`ao:<opId>`, bounded by roundStore; old `appliedOps` read/migrated there).
      const applied: Record<string, any> = {}; { const r = await this.ctx.storage.get<any>("ao:" + opId); if (r) applied[opId] = r; }
      // B1-C04 / Obligation 2 — idempotent replay PRESERVES THE TERMINAL OUTCOME, BOUND to the original
      // operation's TARGET and AUTHOR: a replay with the same opId but a different cellKey/author is NOT the
      // same operation and must not receive another operation's outcome.
      const prev = applied[opId];
      if (prev) {
        if (prev.cellKey !== cellKey2 || (prev.author != null && prev.author !== author)) return ackBad("opid-mismatch");
        if (prev.outcome === "conflict") emitConflict(prev.cellKey, prev.value, prev.rev);
        else { try { ws.send(JSON.stringify({ type: "opAck", opId, applied: false, dup: true, cellKey: prev.cellKey, rev: prev.rev })); } catch { /* */ } }
        return;
      }
      // WS-SV — statistic permission (score permission never implies it): a group scorer may fill an unrecorded
      // stat or change one they recorded, never change/clear one the golfer or an admin recorded. Not recorded in
      // the ledger, so a replay is re-evaluated.
      const svRole = kind === "stat" ? svStatRole(who, st, playerId) : "";
      if (kind === "stat") { const perm = svStatPermit(svRole, st, playerId, hole, String(op.key || "")); if (perm) { ackBad(perm); return; } }
      // Obligation 1 — the AUTHORITATIVE per-cell revision ({rev,scorer,seq}) lives in a PARTITIONED durable
      // store (sharded keys `cmv:<n>`), NEVER evicted; the broadcast `state` carries only a compact {rev}.
      const shardKey = this.cmShardKey(cellKey2);
      let shard: any;
      // Fix C — if the authoritative revision shard cannot be read, DEFER (transient) rather than assuming the
      // cell was never written; the client keeps the op durably queued and retries. Never clobber on unknown.
      try { shard = this.cmShardSync(shardKey) ?? await this.cmShard(shardKey); }
      catch { try { ws.send(JSON.stringify({ type: "opAck", opId, applied: false, error: "unavailable", transient: true })); } catch { /* */ } return; }
      const meta = shard[cellKey2] || { rev: 0, scorer: "", seq: -1 };
      st.cellMeta = st.cellMeta || {};

      // B1-C04 — deterministic win decision with NO trust of a future basis: a fresh edit saw the current rev;
      // otherwise only the same author's strictly-newer sequence wins, and only while they are still the
      // current author. A future basis (> rev) loses (conflict).
      let win: boolean;
      if (basis === meta.rev) win = true;
      else if (basis < meta.rev && author === meta.scorer && seq > meta.seq) win = true;
      else win = false;

      const curValue = this.readCell(st, kind, playerId, hole, op);
      // League integrity (E) — the round's UNRESOLVED score conflicts, kept authoritatively in `sconf`
      // (cellKey -> { rev, pid, hole, at }): a losing score/clear whose value differs from the stored one. Cleared
      // when the cell is next written (any winning edit, "Keep mine" included) or when an authorized editor accepts
      // the stored value ("Use theirs" -> conflictAck). Read only by the Worker-internal /league-verify.
      const isScoreCell = kind === "score" || kind === "clear";
      const sconf = isScoreCell ? (this._sconf ?? await this.loadSconf()) : null;
      if (!win) {
        applied[opId] = { outcome: "conflict", rev: meta.rev, cellKey: cellKey2, author, value: curValue, ts: Date.now() };
        const lost = kind === "clear" ? null : op.value;
        if (sconf && (lost ?? null) !== (curValue ?? null)) {
          sconf[cellKey2] = { rev: meta.rev, pid: playerId, hole, at: Date.now() };
          await this.ctx.storage.put({ ["ao:" + opId]: applied[opId], sconf });   // STORE
        } else await this.ctx.storage.put("ao:" + opId, applied[opId]);         // STORE
        emitConflict(cellKey2, curValue, meta.rev);
        return;
      }

      // WS-SV — putts may never exceed strokes: refuse the edit that would create it, with both values, so the
      // client can offer the fix (correct strokes / set putts / clear putts). Nothing is erased to make it fit.
      const svRej = kind === "score" ? svScoreCheck(st, playerId, hole, Number.isFinite(Number(op.value)) ? Number(op.value) : null)
        : kind === "stat" && String(op.key) === "putts" && op.value != null && Number.isInteger(Number(op.value)) ? svPuttsCheck(st, playerId, hole, Number(op.value)) : null;
      if (svRej) { try { ws.send(JSON.stringify({ type: "opAck", opId, applied: false, error: svRej.error, detail: { strokes: svRej.strokes, putts: svRej.putts } })); } catch { /* */ } return; }
      if (st.outing && (kind === "clear" || op.value === null)) await noteFinal(this, st); // P15
      const err = this.writeCell(st, kind, playerId, hole, op);
      if (err) { ackBad(err); return; }
      if (kind === "stat") svStampStat(st, playerId, hole, String(op.key || ""), svRole);
      const rev = meta.rev + 1;
      shard[cellKey2] = { rev, scorer: author, seq };
      delete st.cellMeta[cellKey2]; st.cellMeta[cellKey2] = { rev };
      this.capMirror(st);
      applied[opId] = { outcome: "applied", rev, cellKey: cellKey2, author, ts: Date.now() };
      if (this.retiredNow) return;
      const writes: Record<string, any> = { state: st, ["ao:" + opId]: applied[opId], [shardKey]: shard };   // STORE: one atomic put
      if (cleanDevId(clientScorer)) writes.devSync = noteScore(((await this.ctx.storage.get<DevSync>("devSync")) || {}) as DevSync, clientScorer, kind === "teamScore" ? "" : playerId); // LGCID — this device scored
      if (sconf && sconf[cellKey2]) { delete sconf[cellKey2]; writes.sconf = sconf; } // a newer authoritative write resolves it
      await this.ctx.storage.put(writes);
      try { ws.send(JSON.stringify({ type: "opAck", opId, applied: true, cellKey: cellKey2, rev })); } catch { /* */ }
      this.broadcast({ type: "state", state: st });
      if ((kind === "score" || kind === "teamScore") && op.value !== null) progHit = st;
    });
    if (progHit) {
      if (kind === "teamScore") await this.progGroupDone(progHit, String(op.group || ""), hole);
      else await this.progScore(progHit, playerId, hole);
    }
  }

  // ---- side-game picks (wolf partner, Bingo Bango Bongo winners, presses) ----
  // Who may change a pick. A casual round keeps its open rule (as for scores), except that a socket identified as a
  // golfer who is NOT in the round (removed, or never joined) may not. On an outing it takes the host, or a golfer
  // seated in a group, holding a valid seat key where the outing is registration-managed: the scoring rule, without
  // a target player. `who` is the live-revalidated identity.
  canPickWho(who: { pid: string; coord: boolean; verified: boolean }, state: any): boolean {
    if (who.coord) return true;
    const inRound = !!who.pid && Array.isArray(state.players) && state.players.some((p: any) => p && p.id === who.pid);
    if (!state.outing) return !who.pid || inRound;
    if (state.regManaged && !who.verified) return false;
    return inRound && !!groupOf(state, who.pid);
  }
  // Which phone last changed each pick, and when. In memory only: it matters for a few seconds, and a restart of this
  // object drops every connection, after which each phone is sent the state afresh.
  _pickTouch = new Map<string, PickTouch>();
  screenOf(ws: WebSocket): string { const pid = this.ident(ws).pid; return this.devOf(ws) || (pid ? "p:" + pid : ""); }
  // A pick from a phone on an earlier build (no operation id, no acknowledgement). `want(current)` gives the value.
  // `flip`: the message named no value. That phone shows its tap at once and is told nothing else, so when the round
  // does not take it, the phone is sent the state that stands (its display would otherwise stay wrong).
  async legacyPick(ws: WebSocket, r: PickRef, want: (current: any) => any, flip = false): Promise<void> {
    const key = pickKey(r), by = this.screenOf(ws); let held = false;
    const s1 = await this.writeLegacyCell(key, (st) => {
      if (st.tournament) return false;
      const cur = pickRead(st, r), value = want(cur);
      if (!pickValueOk(r, value)) return false;
      if ((cur ?? null) === (value ?? null)) { held = true; return false; }
      if (flip && flipUnseen(this._pickTouch.get(key), by, Date.now())) return false;
      if (pickRefusal(st, r, value)) return false;
      pickSet(st, r, value); this._pickTouch.set(key, { by, at: Date.now() });   // inside the lock: the next tap in line sees it
    }, async (st) => this.canPickWho(await this.identLive(ws), st));
    if (s1) { this.broadcast({ type: "state", state: s1 }); return; }
    if (held || this.retiredNow) return;
    const st = await this.ctx.storage.get<any>("state"); if (st && !st.retired) this.delta.rebind(ws, st);
  }
  // The desired-state pick operation: { opId, kind:"pick", t, hole, which?, game?, value, scorer, seq, basis, code?, env? }.
  // Answered with the same `opAck` the scoring op uses, so one client outbox drives both:
  //   applied            the round now holds the value (also when it already did: `same`)
  //   dup                this operation id was already answered that way
  //   error:"superseded" the pick was changed by someone else after this request was made; `serverValue` stands
  //   error:<other>      refused for good (forbidden, not-in-round, no-player, press-live, not-allowed, wrong-round...)
  //   transient          could not be decided now; ask again
  // Decided and persisted inside the round's write lock, before the answer is sent.
  async applyPick(ws: WebSocket, op: any): Promise<void> {
    const opId = typeof op.opId === "string" ? op.opId : "";
    if (!opId || opId.length > 200) return;
    const send = (o: Record<string, unknown>) => { try { ws.send(JSON.stringify({ type: "opAck", opId, ...o })); } catch { /* */ } };
    const bad = (error: string) => send({ applied: false, error });
    const r = pickRefOf(op); if (!r) return bad("bad-pick");
    const value = op.value;
    if (!pickValueOk(r, value)) return bad("bad-value");
    const seq = Number(op.seq), basis = Number(op.basis);
    if (!Number.isInteger(seq) || seq < 0 || seq > 1e7) return bad("bad-seq");
    if (!Number.isInteger(basis) || basis < 0 || basis > 1e9) return bad("bad-basis");
    const clientScorer = op.scorer == null ? "" : String(op.scorer).slice(0, 80);
    const key = pickKey(r);
    await this.withWriteLock(async () => {
      const st = await this.ctx.storage.get<any>("state");
      if (!st || st.retired || this.retiredNow) return bad("round-ended");
      if (op.code != null && String(op.code).toUpperCase() !== String(st.code || "").toUpperCase()) return bad("wrong-round");
      if (op.env != null && String(op.env) !== String(st.env || "prod")) return bad("wrong-env");
      if (st.tournament) return bad("not-allowed");
      // Authorize BEFORE the ledger lookup: a replay from a revoked seat learns nothing about an earlier outcome.
      const who = await this.identLive(ws);
      if (!this.canPickWho(who, st)) return bad(who.pid && !(st.players || []).some((p: any) => p && p.id === who.pid) ? "not-in-round" : "forbidden");
      const author = `${(who.verified && who.pid) ? "p:" + who.pid : "c"}:${clientScorer}`;
      const prev = await this.ctx.storage.get<any>("ao:" + opId);
      if (prev) {
        if (prev.cellKey !== key || (prev.author != null && prev.author !== author)) return bad("opid-mismatch");
        if (prev.outcome === "superseded") return send({ applied: false, error: "superseded", cellKey: key, rev: prev.rev, serverValue: prev.value ?? null });
        return send({ applied: false, dup: true, cellKey: key, rev: prev.rev });
      }
      const shardKey = this.cmShardKey(key);
      let shard: any;
      try { shard = this.cmShardSync(shardKey) ?? await this.cmShard(shardKey); }
      catch { return send({ applied: false, error: "unavailable", transient: true }); }
      const meta = shard[key] || { rev: 0, scorer: "", seq: -1 };
      const cur = pickRead(st, r);
      // The sender: this author on this sign-in (the phone numbers its requests per sign-in, so two accounts on one
      // shared phone are two senders). A request older than one already decided for this sender is stale, whatever
      // order the network delivered them in (worker/roundPicks.ts pickStale).
      const sender = `${author}|${op.authId == null ? "" : String(op.authId).slice(0, 120)}`;
      const what = pickStale(meta, sender, seq) ? "superseded" : pickDecide(cur, value, meta, author, seq, basis);
      const hw = pickNote(meta, sender, seq);
      if (what === "same") {   // nothing to change: answered as held, remembered so a repeat reads as a duplicate
        shard[key] = { ...meta, hw };
        await this.ctx.storage.put({ ["ao:" + opId]: { outcome: "applied", rev: meta.rev, cellKey: key, author, ts: Date.now() }, [shardKey]: shard });
        return send({ applied: true, same: true, cellKey: key, rev: meta.rev });
      }
      if (what === "superseded") {
        shard[key] = { ...meta, hw };
        await this.ctx.storage.put({ ["ao:" + opId]: { outcome: "superseded", rev: meta.rev, cellKey: key, author, value: cur, ts: Date.now() }, [shardKey]: shard });
        return send({ applied: false, error: "superseded", cellKey: key, rev: meta.rev, serverValue: cur });
      }
      const no = pickRefusal(st, r, value);   // not remembered: a repeat is judged again
      if (no) return send({ applied: false, error: no, cellKey: key, rev: meta.rev, serverValue: cur });
      pickSet(st, r, value);
      const rev = meta.rev + 1;
      shard[key] = { rev, scorer: author, seq, hw };
      st.cellMeta = st.cellMeta || {};
      delete st.cellMeta[key]; st.cellMeta[key] = { rev };
      this.capMirror(st);
      if (this.retiredNow) return;
      await this.ctx.storage.put({ state: st, ["ao:" + opId]: { outcome: "applied", rev, cellKey: key, author, ts: Date.now() }, [shardKey]: shard });
      this._pickTouch.set(key, { by: this.screenOf(ws), at: Date.now() });
      send({ applied: true, cellKey: key, rev });
      this.broadcast({ type: "state", state: st });
    });
  }

  // ---- F-A: authoritative pace progression (per playing group, `prog:<group>`) ----
  // Server receipt times only (never client clocks). Recorded for org/managed OUTINGS and [F2] for everyday rounds whose host attached them to a club (score stamps only). A hole's first score
  // stamps `s`; the moment every CURRENT member of the group holds a score for it stamps `c` (complete).
  // Consented, accurate GPS reports stamp `gf`/`gl` (first/last seen on that hole). First stamps are never
  // overwritten, so a later correction cannot rewrite timing history. Serialized on its own small chain so it
  // never widens the scoring write lock.
  _plock: Promise<any> = Promise.resolve();
  // [WS-CID consent] `guard` is re-evaluated UNDER the progression lock, immediately before the write: a stamp whose
  // consent was withdrawn while it waited (score-time: attachment gone or a newer withdrawal epoch; GPS: sharing
  // turned off or a newer sharing generation) is dropped, so a stale operation can never recreate purged stamps.
  _dispWakeAt = 0;
  displayWake(): void {
    try {
      const now = Date.now(); if (now - this._dispWakeAt < 3000) return; this._dispWakeAt = now;
      const env: any = this.env; if (!env || !env.ORG) return;
      void (async () => {
        const st: any = await this.ctx.storage.get("state");
        const org = st && typeof st.orgId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(st.orgId) ? st.orgId : "";
        if (!org) return;
        await env.ORG.get(env.ORG.idFromName(org)).fetch("https://do/display-wake", { method: "POST" });
      })().catch(() => {});
    } catch { /* a display nudge never affects scoring */ }
  }
  progWrite(group: string, fn: (rec: any) => boolean, guard?: () => Promise<boolean>): Promise<void> {
    if (!group || group.length > 24) return Promise.resolve();
    const run = this._plock.then(async () => {
      if (this.retiredNow) return;
      if (guard && !(await guard())) return;
      const k = "prog:" + group;
      const rec = (await this.ctx.storage.get<any>(k)) || { h: {} };
      if (!rec.h || typeof rec.h !== "object") rec.h = {};
      const gpsIn = (r: any) => Object.values<any>(r.h || {}).some((h) => h && h.gf);
      const was = { first: !!rec.first, gps: gpsIn(rec) };
      if (fn(rec)) {
        rec.upd = Date.now(); await this.ctx.storage.put(k, rec);
        // GAP3 — this group just went out (first progress), or its first shared-location fix arrived: tell the club's
        // displays to re-read now. At most twice per group per round; never awaited; nothing about the group is sent.
        if ((!was.first && rec.first) || (!was.gps && gpsIn(rec))) this.displayWake();
      }
    }).catch(() => {});
    this._plock = run;
    return run;
  }
  // ---- [WS-CID consent] durable withdrawal epoch (`paceWd` = { epoch, at, pending }) ----
  // Withdrawal runs on the same lock as every stamp write: the epoch bump and the attachment removal are one atomic
  // batch, then every `prog:` key is deleted in batches, then `pending` is cleared. A crash part-way leaves
  // `pending: true`; the next withdrawal retry, re-attach, detach or progress read completes it (idempotent).
  _purgeCrashAfter: number | null = null;
  progChain<T>(fn: () => Promise<T>): Promise<T> {
    const run = this._plock.then(fn);
    this._plock = run.catch(() => {});
    return run;
  }
  async paceEpoch(): Promise<number> { const wd = await this.ctx.storage.get<any>("paceWd"); return wd ? Number(wd.epoch) || 0 : 0; }
  paceWithdraw(): Promise<number> {
    return this.progChain(async () => {
      const wd = (await this.ctx.storage.get<any>("paceWd")) || { epoch: 0 };
      const next = { epoch: (Number(wd.epoch) || 0) + 1, at: Date.now(), pending: true };
      this._paceAttach = null;
      // No await between the two writes -> they are submitted as one atomic batch.
      const w1 = this.ctx.storage.put("paceWd", next), w2 = this.ctx.storage.delete("paceAttach");
      await Promise.all([w1, w2]);
      await this.pacePurge(next);
      return next.epoch;
    });
  }
  async pacePurge(wd: any): Promise<void> {
    const keys = [...(await this.ctx.storage.list({ prefix: "prog:" })).keys()];
    let done = 0;
    for (let i = 0; i < keys.length; i += 1) {
      if (this._purgeCrashAfter != null && done >= this._purgeCrashAfter) { this._purgeCrashAfter = null; throw new Error("test-crash-mid-purge"); }
      await this.ctx.storage.delete(keys[i]); done++;
    }
    await this.ctx.storage.put("paceWd", { ...wd, pending: false });
  }
  paceFinishPending(): Promise<void> {
    return this.progChain(async () => {
      const wd = await this.ctx.storage.get<any>("paceWd");
      if (wd && wd.pending) await this.pacePurge(wd);
    });
  }
  // Score-time stamps of an attached everyday round: consent must still hold AND no withdrawal may have happened
  // since the operation captured `epoch`. Outings (club-managed) always record.
  scoreGuard(epoch: number): () => Promise<boolean> {
    return async () => {
      const st = await this.ctx.storage.get<any>("state");
      if (st && (st.outing || clubLeagueRound(st))) return true;
      const [att, wd] = [await this.ctx.storage.get<any>("paceAttach"), await this.ctx.storage.get<any>("paceWd")];
      return !!att && (wd ? Number(wd.epoch) || 0 : 0) === epoch && !(wd && wd.pending);
    };
  }
  // GPS arrival stamps: the player's location sharing must still be ON at the generation the fix was sent under.
  gpsGuard(pid: string, gen: number): () => Promise<boolean> {
    return async () => { const sh = await this.ctx.storage.get<any>("share:" + pid); return !!sh && !!sh.on && Number(sh.gen) === Number(gen); };
  }

  // [F2 pace-attach] consent cache: undefined = not loaded yet, null = not attached.
  _paceAttach: any = undefined;
  async paceAttached(): Promise<boolean> {
    if (this._paceAttach === undefined) this._paceAttach = (await this.ctx.storage.get<any>("paceAttach")) || null;
    return !!this._paceAttach;
  }
  // Outings group by their assigned groups; an attached everyday round with no groups is one group ("\u2014",
  // the same key the field adapter uses for ungrouped players).
  async progGroupOf(st: any, playerId: string): Promise<{ g: string; members: any[] } | null> {
    const p = (st.players || []).find((x: any) => x.id === playerId); if (!p) return null;
    if (st.outing) { const g = groupOf(st, playerId); return g ? { g, members: (st.players || []).filter((m: any) => m.group != null && String(m.group) === g) } : null; }
    if (!clubLeagueRound(st) && !(await this.paceAttached())) return null;
    const grouped = p.group != null && p.group !== "";
    const g = grouped ? String(p.group) : "\u2014";
    return { g, members: (st.players || []).filter((m: any) => grouped ? (m.group != null && String(m.group) === g) : (m.group == null || m.group === "")) };
  }
  async progScore(st: any, playerId: string, hole: number, epochIn?: number): Promise<void> {
    if (!st) return;
    const epoch = Number.isFinite(epochIn) ? Number(epochIn) : await this.paceEpoch(); // [WS-CID consent] captured at op start
    const pg = await this.progGroupOf(st, playerId); if (!pg) return;
    const g = pg.g, members = pg.members;
    const complete = members.length > 0 && members.every((m: any) => st.scores?.[m.id]?.[hole] != null);
    const now = Date.now();
    await this.progWrite(g, (rec) => {
      const h = (rec.h[String(hole)] ||= {}); let ch = false;
      if (!h.s) { h.s = now; ch = true; }
      if (complete && !h.c) { h.c = now; ch = true; }
      if (!rec.first) { rec.first = now; ch = true; }
      return ch;
    }, this.scoreGuard(epoch));
  }
  async progGroupDone(st: any, group: string, hole: number): Promise<void> {
    const epoch = await this.paceEpoch(); // [WS-CID consent]
    if (!st || !group || !(st.outing || clubLeagueRound(st) || await this.paceAttached())) return;
    const now = Date.now();
    await this.progWrite(group, (rec) => {
      const h = (rec.h[String(hole)] ||= {}); let ch = false;
      if (!h.s) { h.s = now; ch = true; }
      if (!h.c) { h.c = now; ch = true; }
      if (!rec.first) { rec.first = now; ch = true; }
      return ch;
    }, this.scoreGuard(epoch));
  }

  // Obligation 1 — partition the cell-revision metadata across a fixed set of durable keys so no single stored
  // value approaches the DO per-value limit even for a 144-player / 36-group field, while retaining EVERY
  // cell's revision permanently (no eviction). Deterministic shard from a stable string hash of the cell key.
  cmShardKey(cellKey: string): string {
    let h = 5381; for (let i = 0; i < cellKey.length; i++) h = ((h << 5) + h + cellKey.charCodeAt(i)) | 0;
    return "cmv:" + (Math.abs(h) % 32);
  }
  // Obligation 1 — load a revision shard through a cached promise so it is read once and then shared. Score
  // writes run inside the write mutex (withWriteLock), so there is no concurrent writer to race the shard or
  // `state`; the shards stay durable, authoritative and never evicted.
  // A shard is read from storage at most ONCE and then kept resolved in memory, so after its first touch the
  // write path reads it SYNCHRONOUSLY (cmShardSync) — adding no storage await between loading `state` and
  // persisting it. That keeps the read-modify-write window as narrow as the original single-put path (so a
  // 144-golfer burst does not lose updates) while the shards stay durable, authoritative and never evicted.
  _cmShards: Record<string, Promise<any>> = {};
  _cmResolved: Record<string, any> = {};
  _failShard = false;   // Fix C test seam (TEST_MODE only)
  cmShard(shardKey: string): Promise<any> {
    if (this._failShard) return Promise.reject(new Error("shard-unavailable"));
    if (this._cmResolved[shardKey]) return Promise.resolve(this._cmResolved[shardKey]);
    // Fix C — a read FAILURE is not cached as empty and does not poison the entry: it rejects (so the write
    // path defers) and clears the in-flight promise so a later write retries the read.
    if (!this._cmShards[shardKey]) this._cmShards[shardKey] = this.ctx.storage.get<any>(shardKey)
      .then((v) => (this._cmResolved[shardKey] = v || {}))
      .catch((e) => { delete this._cmShards[shardKey]; throw e; });
    return this._cmShards[shardKey];
  }
  // Unresolved score conflicts (`sconf`): kept in memory once read (pre-warmed with the shards) and mutated only
  // under the write lock, so the scoring path adds no storage await for it.
  _sconf: Record<string, any> | null = null;
  async loadSconf(): Promise<Record<string, any>> { if (!this._sconf) this._sconf = (await this.ctx.storage.get<Record<string, any>>("sconf")) || {}; return this._sconf; }
  cmShardSync(shardKey: string): any | undefined { return this._failShard ? undefined : this._cmResolved[shardKey]; }
  // A single-DO write mutex: serialize the read-modify-write of `state` (+ its revision shard / applied-op
  // record) so concurrent writers — e.g. 144 golfers submitting a hole at once — can never load separate
  // `state` copies and lose each other's updates. Each waiter runs to completion before the next starts.
  // (Scoring is spread over a round in practice, so serialization adds no meaningful latency.)
  _wlock: Promise<any> = Promise.resolve();
  // Integrity 3 — the AUTHORITATIVE tournament gate for a caller that HOLDS the write lock. In a later round's child
  // object a stale permissive lease is re-verified with the parent here, synchronously, before the score is
  // accepted (see tourGate.ts). The parent answers lock-free from its durable record, so a parent that is itself
  // waiting on this child's lock (delivering a projection) can never deadlock with it.
  async tourGateLocked(pid: string, hole: number) {
    return tourGateDetail(this.ctx.storage, pid, hole, { refresh: () => this.tourRefreshLocked(), leaseMs: tourLeaseMs(this.env) });
  }
  // P0-TOUR — re-authorization against the state re-read after the gate (tournament rounds only).
  tourAuthz(ws: WebSocket, pid: string) {
    return async (st: any) => !st.tournament || ((st.players || []).some((p: any) => p.id === pid) && this.canEditWho(await this.identLive(ws), st, pid));
  }
  async tourRefreshLocked(): Promise<any | null> {
    const st: any = await this.ctx.storage.get("state");
    if (!st?.tourParent) return null;
    const { refreshChildFromParent } = await import("./tournament.ts");
    return refreshChildFromParent(this);
  }
  async withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
    const prev = this._wlock; let release: () => void = () => {};
    this._wlock = new Promise<void>((r) => { release = r; });
    await prev;
    try { return await fn(); } finally { release(); }
  }
  // Bound the in-`state` revision mirror (a NON-AUTHORITATIVE client basis hint — the authoritative rev lives
  // in the shards above and is NEVER evicted). Capping the mirror keeps the single `state` value well under the
  // DO per-value limit for a 144-player field; evicting a hint is correctness-safe because the win decision
  // reads the shard, so a stale op on an evicted cell still conflicts. Recency-ordered (just-written keys last).
  capMirror(state: any) {
    const cm = state.cellMeta; if (!cm) return;
    const keys = Object.keys(cm); const CAP = 1200;
    if (keys.length > CAP) for (const k of keys.slice(0, keys.length - CAP)) delete cm[k];
  }

  // Bounded dedupe record (survives DO hibernation/restart) — keep the most recent ~1000 by ts.
  pruneApplied(applied: Record<string, any>) {
    const cap = this._pruneCapTest || 1000;   // D04 — test seam only; 1000 in production
    const keys = Object.keys(applied);
    if (keys.length > cap) { const sorted = keys.sort((a, b) => (applied[a].ts || 0) - (applied[b].ts || 0)); for (const k of sorted.slice(0, keys.length - cap)) delete applied[k]; }
  }
  async commitApplied(applied: Record<string, any>) { this.pruneApplied(applied); await this.ctx.storage.put("appliedOps", applied); }

  // B1-C08/D02/Obligation 1 — a legacy (non-op) scoring write participates in the revision contract for EVERY
  // cell, including one no op has touched: it advances the cell revision (in the PARTITIONED durable store, so
  // it is never forgotten) so a later stale-basis op conflicts instead of silently clobbering the legacy
  // correction. Atomically persists state + the compact mirror + the shard. Caller then broadcasts.
  async writeLegacyCell(cellKey: string, mutate: (state: any) => void | false, authz?: (state: any) => Promise<boolean> | boolean): Promise<any> {
    return this.withWriteLock(() => this.writeLegacyCellLocked(cellKey, mutate, false, undefined, authz));
  }
  // The body of writeLegacyCell for a caller that ALREADY holds the write lock (tournament corrections run inside
  // the lock; the lock is not re-entrant). `bypassTourGate` is only for an audited committee correction.
  // P0-TOUR: `extra` keys are committed in the SAME put as the cell (a correction's idempotency marker); `authz` is
  // re-checked against the state read AFTER the tournament gate (a gate refresh may have changed groups/players).
  // WS-SV: `mutate` may return false to refuse the write (validity/permission) — nothing is persisted.
  async writeLegacyCellLocked(cellKey: string, mutate: (state: any) => void | false, bypassTourGate: boolean, extra?: Record<string, any>, authz?: (state: any) => Promise<boolean> | boolean): Promise<any> {
    {
      const st0 = await this.ctx.storage.get<any>("state");
      if (!st0 || st0.retired || this.retiredNow) return null;
      // Tournaments — the authoritative gate, inside the lock (see tourGate.ts). Cell keys: score:<pid>:<hole>,
      // stat:<key>:<pid>:<hole>, team:<group>:<hole> (no team ball in tournaments).
      if (st0.tournament && !bypassTourGate) {
        const parts = cellKey.split(":");
        if (parts[0] === "team") return null;
        const pid = parts[0] === "stat" ? parts[2] : parts[1]; const hole = Number(parts[parts.length - 1]);
        if (await this.tourGateLocked(pid, hole)) return null;
      }
      // P0-TOUR — reload: the gate above may have written a refreshed projection into `state`.
      const state = st0.tournament ? await this.ctx.storage.get<any>("state") : st0;   // fresh under the lock — no lost update
      if (!state || state.retired || this.retiredNow) return null;
      if (authz && !(await authz(state))) return null;
      if (state.outing && !this.hadFinal) await noteFinal(this, state); // P15
      if (mutate(state) === false) return null;   // WS-SV — the mutation refused the write (validity/permission)
      const shardKey = this.cmShardKey(cellKey);
      let shard: any;
      try { shard = this.cmShardSync(shardKey) ?? await this.cmShard(shardKey); }
      catch { return null; }   // Fix C — revision shard unreadable: do not persist (no clobber); legacy client keeps its optimistic value
      const m = shard[cellKey] || { rev: 0, scorer: "", seq: -1 };
      const rev = m.rev + 1;
      shard[cellKey] = { rev, scorer: "legacy", seq: m.seq + 1 };
      state.cellMeta = state.cellMeta || {};
      delete state.cellMeta[cellKey]; state.cellMeta[cellKey] = { rev };
      this.capMirror(state);
      const sconf = this._sconf ?? await this.loadSconf();
      const writes: Record<string, any> = { ...(extra || {}), state, [shardKey]: shard };
      if (sconf[cellKey]) { delete sconf[cellKey]; writes.sconf = sconf; } // a newer authoritative write resolves a conflict
      await this.ctx.storage.put(writes);
      return state;
    }
  }

  readCell(state: any, kind: string, playerId: string, hole: number, op: any): any {
    if (kind === "teamScore") return state.teamScores?.[String(op?.group || "")]?.[hole] ?? null;
    if (kind === "stat") { const c = state.stats?.[playerId]?.[hole]; const k = String(op?.key || ""); if (k === "fir" && c?.fir === false && (c.fwMiss === "L" || c.fwMiss === "R")) return c.fwMiss; return c?.[k] ?? null; }
    return state.scores?.[playerId]?.[hole] ?? null;
  }
  // Apply a validated value; returns an error string on invalid input, else "".
  writeCell(state: any, kind: string, playerId: string, hole: number, op: any): string {
    if (kind === "score") {
      const strokes = Number(op.value);
      if (!Number.isInteger(strokes) || strokes < 1 || strokes > 30) return "bad-strokes";
      state.scores[playerId] = state.scores[playerId] || {};
      state.scores[playerId][hole] = strokes;
      return "";
    }
    if (kind === "clear") {
      if (state.scores[playerId]) delete state.scores[playerId][hole];
      return "";
    }
    if (kind === "stat") {
      const key = String(op.key || "");
      if (key !== "fir" && key !== "putts") return "bad-stat";
      state.stats = state.stats || {}; state.stats[playerId] = state.stats[playerId] || {};
      const cell = { ...(state.stats[playerId][hole] || {}) };
      // OWNER-3 — fir accepts true | false | "L" | "R" | null (miss side stored additively as fwMiss).
      if (key === "fir") applyFirWire(cell, validFirWire(op.value) ? op.value : !!op.value);
      else {
        const n = Number(op.value);
        if (op.value === null || !Number.isInteger(n) || n < 0 || n > 10) delete cell.putts;
        else {
          // A1 — putts can never exceed the hole's RECORDED strokes (unknown strokes: no constraint). Rejected
          // terminally; the client's ScoreEditor offers the recoverable fix (set putts to strokes / clear).
          const strokes = state.scores?.[playerId]?.[hole];
          if (strokes != null && n > Number(strokes)) return "putts-exceed";
          cell.putts = n;
        }
      }
      if (Object.keys(cell).length) state.stats[playerId][hole] = cell; else delete state.stats[playerId][hole];
      return "";
    }
    if (kind === "teamScore") {
      const group = String(op.group || "");
      const strokes = Number(op.value);
      if (!group) return "bad-group";
      if (op.value !== null && (!Number.isInteger(strokes) || strokes < 1 || strokes > 30)) return "bad-strokes";
      state.teamScores = state.teamScores || {};
      state.teamScores[group] = state.teamScores[group] || {};
      if (op.value === null) delete state.teamScores[group][hole]; else state.teamScores[group][hole] = strokes;
      return "";
    }
    return "bad-kind";
  }

  // R2-F3 — read-only live credential check for a RECIPIENT at GPS delivery time. A revoked or rotated
  // credential (sk deleted or changed) fails here, so a passive socket that stays connected after revocation
  // receives NO further precise positions — without needing it to send another message. (Does not rewrite
  // the attachment; identLive does that on the owner's next action.)
  async liveVerifiedRecipient(ws: WebSocket): Promise<boolean> {
    const a = this.ident(ws);
    if (!a.pid || !a.verified || !a.skv) return false;
    const cur = await this.ctx.storage.get<string>("sk:" + a.pid);
    return cur != null && cur === a.skv;
  }

  // Scoring authorization. Casual rounds and coordinators are unrestricted. On a REGISTRATION-MANAGED
  // outing (F2/F5) a non-coordinator must hold a VALID credential (verified) AND be in the target's group
  // — group membership alone is not enough, so a revoked/rotated device or an unverified QR-opener cannot
  // score. On a legacy (non-managed) outing, the original group-scoped rule is preserved. `who` is the
  // live-revalidated identity (see identLive).
  canEditWho(who: { pid: string; coord: boolean; verified: boolean }, state: any, targetPid: string): boolean {
    if (!state.outing) return true;
    if (who.coord) return true;
    if (state.regManaged && !who.verified) return false;
    const myG = groupOf(state, who.pid);
    return !!myG && myG === groupOf(state, targetPid);
  }
  canEditGroupWho(who: { pid: string; coord: boolean; verified: boolean }, state: any, group: string): boolean {
    if (!state.outing) return true;
    if (who.coord) return true;
    if (state.regManaged && !who.verified) return false;
    const myG = groupOf(state, who.pid);
    return !!myG && myG === group;
  }
  // Legacy sync wrappers (kept for any non-mutating callers). Mutating handlers use the *Who variants with
  // a live-revalidated identity.
  canEdit(ws: WebSocket, state: any, targetPid: string): boolean {
    return this.canEditWho(this.ident(ws), state, targetPid);
  }
  canEditGroup(ws: WebSocket, state: any, group: string): boolean {
    if (!state.outing) return true;
    const who = this.ident(ws);
    if (who.coord) return true;
    return groupOf(state, who.pid) === group;
  }
}

// [P15-LIVE] a round started from a week of a league the CLUB runs is the club's own event, like its Ryder Cup: when each
// hole was scored is recorded (never a location), so its groups have a pace on Live Course. `orgId` and `lgStart` are set
// by the league start itself (worker/leagueStart.ts), never by a client; a golfer's own league never matches.
export const clubLeagueRound = (st: any): boolean => !!st && !st.outing && st.roundType === "league" && !!st.orgId && !!st.lgStart?.code;

// [INTEL-NAV] pid -> accountId for de-duplicating overlapping projections (Worker-internal, via /progress only):
// claimed outing slots (registration), tournament entries, and the verified sharer of a shared round. Best effort.
async function intelIdents(storage: DurableObjectStorage): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    const st: any = await storage.get("state");
    if (!st || !Array.isArray(st.players)) return out;
    const att: any = await storage.get("paceAttach");
    if (att?.acct && att?.pid) out[String(att.pid)] = String(att.acct);
    const tour: any = await storage.get("tour");
    for (const e of Object.values<any>(tour?.entries || {})) if (e?.pid && e?.accountId) out[String(e.pid)] = String(e.accountId);
    if (st.outing && st.players.some((p: any) => p?.gid)) {
      try {
        const store = new RegStore(storage as any); store.init();
        for (const p of st.players) if (p?.gid && !out[p.id]) { const o = store.ownershipOf(String(p.gid)); if (o && o.state === "claimed" && o.accountId) out[String(p.id)] = String(o.accountId); }
      } catch { /* no registration store */ }
    }
    if (!att?.pid && att?.acct) { const gs = new Set(st.players.map((p: any) => (p.group != null && p.group !== "" ? String(p.group) : "-"))); if (gs.size === 1 && st.players.length) out[String(st.players[0].id)] = String(att.acct); } // one group: it is the sharer's
  } catch { /* */ }
  return out;
}
