/// <reference types="@cloudflare/workers-types" />
import { joinHeld, joinLook, joinLeave, joinView, cleanRule, fillFromList, answerWaiting, waiting } from "./leagueReg";
import {
  cleanSeason, cleanHcp, cleanCourse, normName, DATE_RE, resultFromRound, assignFlights,
  eventLeaderboard, eventMatches, seasonStandings, takeLock, lockedMember, rescoreResult, seedFlights, reflightAll, weekBasis, seasonIndexes, flightBasisOf,
  lifecycleCheck, everFinal, revCheck, checkEligibility, associate, rulesOf, eventRulesOf, seasonForEvent, validTz, proofEstablishes, storedCardEligible, isCorrection,
  type Season, type Member, type LeagueEvent, type EventSub, type EventResult, type PendingResult, type EventOp, type EligOverride, type AuditEntry,
} from "../src/lib/leagueCore.ts";
import { cleanPairings, autoPairs, type Pairing } from "../src/lib/leagueMatch.ts";
import { SANDBOX_ORG_ID } from "./sandboxCourse.ts"; // P13
import { svCardIssues } from "./svRecord.ts"; // WS-SV
import { accountsGovern, isCommissioner as isCommishAcct, listOf, seedLead } from "./commissioners"; // [COMMISH]
import { leagueCommishAction, leagueCommishRecover, leagueCommishView } from "./leagueCommish"; // [COMMISH]
import { normOwner, ownerOf, publicOwner, organizerAuthorized } from "./facilityAuth.ts"; // COURSE-COMP ([COMMISH] organizerAuthorized)
import { useGrant, verifyStaff, issueGrant, dropGrants, staffAudit, staffMsg, staffStatus, isGrantToken, type StaffActor } from "./facsec8"; // FACSEC8
import { TOMB, alarmIn, bury, clubOnly, crashAt, deletionAlarm, finalRes, finishComp, goneRes, keepResult, mayAgain, notFinalRes, notYours, organizerBy, reasonOf, repeatDelete, staffMayDelete, type Tomb } from "./compDelete"; // P15-E
import { leagueStartDO, leagueStartView } from "./leagueStart"; // LGDASH9 — Start My Round (league week <-> round)
import { leagueSchedOp, carrySeasonFields, freezePlayedRules, lockRules, applyEventSched, withholdView, creditedElsewhere, leagueToday } from "./leagueSched"; // LGSCHED9
import { playedWithAdvice } from "../src/lib/adviceRule.ts";
import { eventsOnDate } from "../src/lib/leagueSchedule.ts"; // LGSCHED9
import { cardReadiness, overrideFor, overridesAllowed, notReadyMessage, roundReadiness, type ReadinessOverride, type GolferNotReady } from "../src/lib/leagueReadiness.ts";

// One Durable Object per league (keyed by a league code). Seasons -> weekly events -> results, roster with
// handicaps + flights, event substitutes, weekly leaderboards (stroke formats or match play) and season standings.
//
// Storage (DO key-value storage only — no schema, no migration; every integrity field is ADDITIVE):
//   meta                { name, code, env, created, adminSecret, tz? }
//   members             Member[] (+ private `token`, `accountId`, `claimHash`/`claimExp`; never returned)
//   seasons             Season[]
//   ev:<eventId>        LeagueEvent (results, pending, rev, audit, final, pairings)
//   lr:<roundCode>      legacy pre-season round submissions (kept readable via /standings, members only)
//   audit               league-level audit (roster identity changes), capped
//   idem                idempotency replies for submit/confirm retries (24 h, capped)
//
// Identity (A):
//   admin  = x-league-admin equals meta.adminSecret
//   member = x-league-token equals an ACTIVE member's private token
//   A roster position is owned ONLY through: an admin-issued claim credential (link / QR / code, single use,
//   expiring, stored hashed), a verified GS2 account already associated with it, or creating a NEW position by
//   joining with the league code. A matching name never takes over an existing position.
//   Public (league code only): /info returns the league name and member count — no roster.
// Results (B, C): never client-supplied — the Worker attaches the round's authoritative GolfRound state and a
// verified round proof (per-player key or host token). leagueCore.associate decides which cards are official;
// name matches are only suggestions that the member or the admin confirms. Substitutes keep their own identity.
// Lifecycle (D): leagueCore.lifecycleCheck is applied to EVERY endpoint that touches a week; a finalized week only
// changes through event.reopen (admin, reason required). Every change bumps ev.rev and appends to ev.audit.
// Concurrency (G): optional ifRev (If-Match) on every week change; idempotency keys on submit/confirm; an official
// card from a different round is never replaced silently (admin `replace` only, audited with the previous card).

const LEGACY_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
const CLAIM_TTL = 14 * 86400000;
const rid = (p: string) => p + Math.random().toString(36).slice(2, 10);
const tok = () => crypto.randomUUID().replace(/-/g, "");
const eq = (a: string, b: string) => { if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const J = (d: any, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
const B32 = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
function claimCode(): string { const b = crypto.getRandomValues(new Uint8Array(12)); return [...b].map((x) => B32[x % 32]).join(""); }
const normClaim = (s: unknown) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32);
async function sha256(s: string): Promise<string> { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
const stripPending = (p: PendingResult): EventResult => { const { reason: _r, proposedBy: _b, proposedAt: _a, ...r } = p; return r as EventResult; };
const sameCard = (a: EventResult, b: EventResult) => a.roundCode === b.roundCode && a.playerId === b.playerId && JSON.stringify(a.scores) === JSON.stringify(b.scores) && a.courseHcp === b.courseHcp && a.isSub === b.isSub;
const summary = (r: EventResult) => `${r.playedBy} ${r.roundCode} gross ${r.gross} net ${r.net} thru ${r.thru}`;

export class League implements DurableObject {
  ctx: DurableObjectState;
  env: any;
  constructor(ctx: DurableObjectState, env: any) { this.ctx = ctx; this.env = env; }

  async members(): Promise<any[]> { return (await this.ctx.storage.get<any[]>("members")) || []; }
  async seasons(): Promise<Season[]> { return (await this.ctx.storage.get<Season[]>("seasons")) || []; }
  async events(): Promise<LeagueEvent[]> { const m = await this.ctx.storage.list<LeagueEvent>({ prefix: "ev:" }); return [...m.values()]; }

  async role(request: Request, meta: any): Promise<{ admin: boolean; member: any | null; strict: boolean; staffErr?: string; staff?: StaffActor; acctMismatch?: boolean }> {
    const a = request.headers.get("x-league-admin") || "", t = request.headers.get("x-league-token") || "";
    // [COMMISH] once commissioner ACCOUNTS govern this league, admin = the verified account (x-league-acct, set by the
    // Worker only after the account secret verified) is a commissioner NOW; the shared secret then grants nothing.
    // Before that (legacy league) the secret is the admin until its holder signs in and claims the league.
    const cm = await this.ctx.storage.get<any>("commish");
    const vAcct = request.headers.get("x-league-acct") || "";
    // [COMMISH x COURSE-COMP] a CLUB league (facility owner marker, set by the Worker only) is run by the club's staff
    // with the facility credential (meta.adminSecret, issued by the re-authorizing console and rotated the moment a
    // staff member loses the role); it never becomes account-governed, so no claim can retire it. A private league
    // never grants the facility lane.
    const facility = ownerOf("league", meta).kind === "facility";
    const secretOk = !!meta.adminSecret && eq(a, meta.adminSecret);
    // FACSEC8 — a CLUB league is run ONLY by verified staff acting as themselves: a per-staff grant (x-league-admin =
    // "fsg_…", issued by the console) or the Worker-verified account (x-league-acct), each re-verified against the
    // Organization DO on THIS request (fail closed). The league's shared secret grants nothing on a club league.
    let staff: StaffActor | undefined, staffErr: string | undefined;
    // CTX9 — explicit context. A golfer-context request (x-gs-ctx: golfer, sent by the CTX9 SPA from My Leagues) never
    // takes the club staff lane: a staff member who also plays sees the golfer view there and manages the league only
    // from Course Management. Absent header (older SPA) = unchanged behaviour.
    const golferCtx = request.headers.get("x-gs-ctx") === "golfer";
    if (facility && !golferCtx) {
      const owner = ownerOf("league", meta), envL = meta.env === "test" ? "test" : "prod";
      // CTX9 — the grant must be presented by its OWN account (the Worker-verified x-league-acct; "" = signed out).
      // Evaluating the stored grant first let a different signed-in account (or a signed-out device) act as its owner.
      let v = await useGrant(this.ctx.storage, this.env, owner, envL, a, { acct: vAcct });
      if (!v && vAcct) v = await verifyStaff(this.env, owner, envL, vAcct, null);
      if (v && v.ok) staff = v.actor;
      else if (v && !v.ok && (a || v.reason === "auth-unavailable")) staffErr = v.reason;
      else if (a) staffErr = "staff-reauth"; // a pre-FACSEC8 shared credential (or anything else): reopen from Course Management
      if (staffErr && !a && staffErr !== "auth-unavailable") staffErr = undefined; // an account that is simply not staff: plain refusal
    }
    const commish = accountsGovern(cm) ? (!!vAcct && isCommishAcct(cm, vAcct)) : (!facility && secretOk);
    const admin = organizerAuthorized(commish, facility ? { ok: !!staff } : null);
    let member = null, acctMismatch = false;
    if (t) member = (await this.members()).find((m) => m.token && !m.removedAt && eq(t, m.token)) || null;
    // P10-D — a spot bound to a GS2 account acts ONLY for that account (Worker-verified x-league-acct). A signed-out
    // device, a different account, a copied member token or an old app version that sends no account gets no member
    // authority on ANY operation (state, start, resume, release, submit, confirm, link). One check, every path.
    if (member && member.accountId && member.accountId !== vAcct) { member = null; acctMismatch = true; }
    // G: the current Leagues client declares itself; for it every week change MUST carry the revision it showed.
    const strict = request.headers.get("x-league-client") === "2";
    return { admin, member, strict, staffErr, staff, acctMismatch };
  }

  publicMember(m: any, admin = false) {
    const o: any = { id: m.id, name: m.name, hcp: m.hcp ?? null, hcpSource: m.hcpSource ?? null, flight: m.flight ?? null, joined: m.joined, linked: !!m.token, account: !!m.accountId };
    if (m.removedAt) o.removedAt = m.removedAt;
    if (m.former) o.former = true;
    if (admin && m.claimHash && (m.claimExp || 0) > Date.now()) o.claimOpen = m.claimExp;
    return o;
  }

  // FACSEC8 — a club league's Package 7 shared secret was handed to staff: replace it once with a value never disclosed,
  // so even a rollback to the shared-credential code would not revive a copy a revoked staff member kept.
  async retireLegacy(meta: any) {
    if (ownerOf("league", meta).kind !== "facility" || meta.fs8Retired) return;
    const b = crypto.getRandomValues(new Uint8Array(24));
    meta.adminSecret = "x" + [...b].map((x) => x.toString(16).padStart(2, "0")).join(""); meta.fs8Retired = Date.now();
    await this.ctx.storage.put("meta", meta);
  }
  async leagueAudit(e: Omit<AuditEntry, "rev">) {
    const a = (await this.ctx.storage.get<any[]>("audit")) || []; a.push({ ...e, rev: 0 }); await this.ctx.storage.put("audit", a.slice(-300));
  }
  // Every change to a week: bump its revision and append an audit entry (capped at the newest 200).
  touch(ev: LeagueEvent, e: Omit<AuditEntry, "rev" | "at"> & { at?: number }) {
    ev.rev = (ev.rev || 0) + 1;
    ev.audit = [...(ev.audit || []), { at: e.at ?? Date.now(), ...e, rev: ev.rev } as AuditEntry].slice(-200);
  }

  async idemGet(key: string): Promise<any | null> {
    if (!key) return null; const m = (await this.ctx.storage.get<Record<string, any>>("idem")) || {};
    const v = m[key]; return v && Date.now() - v.at < 86400000 ? v : null;
  }
  async idemPut(key: string, status: number, body: any) {
    if (!key) return; const m = (await this.ctx.storage.get<Record<string, any>>("idem")) || {};
    m[key] = { at: Date.now(), status, body };
    const keep = Object.entries(m).filter(([, v]) => Date.now() - v.at < 86400000).sort((a, b) => b[1].at - a[1].at).slice(0, 300);
    await this.ctx.storage.put("idem", Object.fromEntries(keep));
  }

  // All members for computation: the roster (active + soft-removed) plus "former" entries reconstructed for
  // members hard-deleted before soft removal existed but who still hold results (from the week's lock / card).
  computeMembers(members: any[], events: LeagueEvent[]): Member[] {
    const pub: any[] = members.map((m) => this.publicMember(m));
    const known = new Set(pub.map((m) => m.id));
    for (const e of events) for (const [id, r] of Object.entries(e.results || {})) {
      if (known.has(id)) continue; known.add(id);
      pub.push({ id, name: e.lock?.members?.[id]?.name || r.playedBy || "Former member", hcp: null, hcpSource: null, flight: null, removedAt: 1, former: true, linked: false, account: false });
    }
    return pub;
  }
  activePub(members: any[]): Member[] { return members.filter((m) => !m.removedAt).map((m) => this.publicMember(m)); }

  // Seasons with every member holding a fixed flight (persisted when a member was newly flighted).
  async readySeasons(pub: Member[], events: LeagueEvent[]): Promise<Season[]> {
    const seasons = await this.seasons(); let changed = false;
    for (const s of seasons) { const f = seedFlights(s, pub, events); if (f) { s.flightOf = f; changed = true; } }
    if (changed) await this.ctx.storage.put("seasons", seasons);
    return seasons;
  }
  // Weeks finalized before frozen rules existed get the season's rules as they stand at upgrade time (once).
  async backfillFinal() {
    const seasons = await this.seasons();
    for (const e of await this.events()) {
      if (!e.finalizedAt || e.final) continue;
      const s = seasons.find((x) => x.id === e.seasonId); if (!s) continue;
      e.final = { at: e.finalizedAt, by: "admin", rules: rulesOf(s), reason: "backfilled" };
      await this.ctx.storage.put("ev:" + e.id, e);
    }
  }

  async fullState(meta: any, admin: boolean, member: any | null, acct = "") {
    const members = await this.members();
    const events0 = (await this.events()).sort((a, b) => a.date.localeCompare(b.date));
    const all = this.computeMembers(members, events0);
    const seasons = await this.readySeasons(all.filter((m) => !m.removedAt), events0);
    const events = admin ? events0 : withholdView(events0, seasons, leagueToday(meta.tz), member?.id || null); // LGSCHED9
    const computed: Record<string, any> = {};
    for (const s of seasons) {
      const flights = assignFlights(all, s, seasonIndexes(s, events, all));
      const evs = events.filter((e) => e.seasonId === s.id);
      const boards: Record<string, any> = {}; const matches: Record<string, any> = {};
      evs.forEach((e) => { boards[e.id] = eventLeaderboard(e, s, all, flights); if (seasonForEvent(e, s).format === "match") matches[e.id] = eventMatches(e, s); }); // LGSCHED9: per-event game
      computed[s.id] = { flights, standings: seasonStandings(s, evs, all, flights), boards, matches };
    }
    const outEvents = admin ? events : events.map(({ audit: _a, ...e }) => e);
    return {
      ok: true, role: admin ? "admin" : "member", me: member?.id || null, meAccount: !!member?.accountId,
      league: { name: meta.name, code: meta.code, env: meta.env || "prod", tz: meta.tz || null, today: leagueToday(meta.tz) }, // LGSCHED9 today
      members: all.map((m: any) => ({ ...m, ...(admin ? this.publicMember(members.find((x) => x.id === m.id) || m, true) : {}) })),
      seasons, events: outEvents, computed,
      // Integrity 3: the league-level history (identity events, deleted weeks/seasons with what they held) — admin only.
      ...(admin ? await joinView(this.ctx.storage, meta) : {}), // P18 M6
      ...(admin ? { leagueHistory: ((await this.ctx.storage.get<any[]>("audit")) || []).slice(-100) } : {}),
      ...leagueCommishView(await this.ctx.storage.get<any>("commish"), members, acct, admin, meta), // [COMMISH] (+ club mode)
      ...(await leagueStartView(this, member, admin, events, acct)), // LGDASH9 — my started rounds (no keys), who has started
    };
  }

  // P15-E — delete the whole league: seasons, weeks, roster, invitations and staff access. Golfers' own rounds are not
  // here and are not touched. `meta` goes with the tombstone's write, so an older release finds no league either.
  async deleteLeague(request: Request, meta: any): Promise<Response> {
    const b = await request.json<any>().catch(() => ({})), owner = ownerOf("league", meta), env = meta.env === "test" ? "test" : "prod";
    let by: Tomb["by"], repeat: Pick<Tomb, "may" | "key"> = {};
    if (b.staff) { const s = await staffMayDelete(this.env, owner, env, b.staff); if (!s.ok) return s.res; by = s.by; }
    else {
      if (owner.kind === "facility") return clubOnly("league");
      if (!(await this.role(request, meta)).admin) return notYours("league");
      by = await organizerBy(String(b.acct || ""));
    }
    const members = await this.members(), evs = await this.events(), commish = listOf(await this.ctx.storage.get<any>("commish")), official = evs.some(everFinal);
    if (!b.staff) repeat = await mayAgain(commish.length ? commish.map((c) => c.acct) : [b.acct], commish.length ? "" : b.token);
    if ("archive" in b) { // out of the lists, nothing lost; only what has final results
      if (b.archive === true && !official) return notFinalRes("league");
      const { archivedAt: _a, ...m } = meta; await this.ctx.storage.put("meta", b.archive === true ? { ...m, archivedAt: Date.now() } : m);
      await this.leagueAudit({ at: Date.now(), by: by.ref, op: b.archive === true ? "league.archive" : "league.restore", detail: String(meta.name || "") });
      if (["ack", "lost"].includes(crashAt(this.env, b))) throw new Error("test crash");
      return J({ ok: true, archived: b.archive === true, name: meta.name, env, facilityId: owner.kind === "facility" ? owner.facilityId : null });
    }
    const counts = { members: members.filter((m) => !m.removedAt).length, seasons: (await this.seasons()).length, weeks: evs.length, finalized: evs.filter((e) => !!e.finalizedAt).length, cards: evs.reduce((n, e) => n + Object.keys(e.results || {}).length + Object.keys(e.pending || {}).length, 0) };
    if (b.confirm !== true) return J({ ok: true, preview: true, name: meta.name, counts, official, archived: !!meta.archivedAt });
    if (official) return finalRes("league", String(meta.name || ""));
    const tomb: Tomb = { at: Date.now(), kind: "league", code: String(meta.code || b.code || "").toUpperCase(), name: String(meta.name || ""), env, facilityId: owner.kind === "facility" ? owner.facilityId : null, by, counts, ...reasonOf(b), ...repeat, purge: 1, accts: [...new Set([...members.map((m) => m.accountId), ...commish.map((c) => c.acct)].filter(Boolean) as string[])] };
    const was = await bury(this.ctx.storage, alarmIn(this.env, b), async () => tomb, async (t) => { await t.delete("meta"); if (crashAt(this.env, b) === "before") throw new Error("test crash"); });
    if ("had" in was) return repeatDelete(this.env, was.had, b, () => finishComp(this.ctx, this.env)); // `serial` already rules it out
    if (crashAt(this.env, b) === "tomb") throw new Error("test crash");
    await finishComp(this.ctx, this.env, { crash: crashAt(this.env, b) });
    return J({ ok: true, deleted: true, name: tomb.name, env, facilityId: tomb.facilityId, counts });
  }
  /** Only a deletion that was interrupted sets one. */
  async alarm(): Promise<void> { await this.serial(() => deletionAlarm(this.ctx, this.env)); }

  // G: every state-changing request runs strictly one at a time. DO input gates alone don't serialise two requests
  // whose bodies arrive together (each awaits its body read before touching storage), which let two official
  // mutations read the same week revision and both apply. A single in-object mutex closes that window; reads
  // (GET) stay concurrent.
  _lock: Promise<unknown> = Promise.resolve();
  serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this._lock.then(fn, fn);
    this._lock = run.catch(() => {});
    return run;
  }
  async fetch(request: Request): Promise<Response> {
    if (request.method === "POST") return this.serial(() => this.handle(request));
    return this.handle(request);
  }

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url); const path = url.pathname;

    // P15-E — a deleted league: its code answers "deleted" for good, whatever arrives late.
    const tomb = await this.ctx.storage.get<Tomb>(TOMB);
    if (tomb) {
      if (url.hostname === "do" && path === "/__delete") return repeatDelete(this.env, tomb, await request.json<any>().catch(() => ({})), () => finishComp(this.ctx, this.env));
      if (url.hostname === "do" && (path === "/__staff-revoke" || path === "/__sbx-purge")) return J({ ok: true, gone: true, dropped: 0 });
      return goneRes("league");
    }

    if (path.endsWith("/create") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const meta = await this.ctx.storage.get<any>("meta");
      if (!meta) await this.ctx.storage.put("meta", { name: String(b.name || "League").slice(0, 60), code: b.code, env: b.env === "test" ? "test" : "prod", created: Date.now(), adminSecret: String(b.adminSecret || ""), tz: validTz(b.tz), owner: normOwner(b.owner) }); // COURSE-COMP: owner marker (set by the Worker only)
      // [COMMISH] signed-in creator (verified by the Worker) → lead commissioner account. Club leagues are run by staff.
      if (!meta && b.commish && typeof b.commish.acct === "string" && normOwner(b.owner).kind !== "facility") { const sd = seedLead(b.commish.acct, String(b.commish.name || ""), Date.now(), "create"); if (sd.ok) await this.ctx.storage.put("commish", { commissioners: sd.list, audit: [sd.audit] }); }
      return J({ ok: true, ...(meta ? { taken: true } : {}) });
    }

    const meta = await this.ctx.storage.get<any>("meta");
    if (!meta) return new Response("No league", { status: 404 });

    // GAP-4a — a league of the GS2 Test Golf Club (test environment, owned by the test club) is tester-only. Every
    // golfer-facing route is refused unless the Worker has confirmed the caller as an eligible tester on THIS request
    // (x-sbx-internal, which the Worker strips from anything a client sends). Worker-internal maintenance routes
    // (/__*, /create, /commish-recover) are not golfer-facing and stay reachable. Ordinary leagues never enter here.
    if (meta.env === "test" && request.headers.get("x-sbx-internal") !== "1" && !/\/(__[A-Za-z0-9_-]+|create|commish-recover)$/.test(path)) {
      const so = normOwner(meta.owner);
      if (so.kind === "facility" && so.facilityId === SANDBOX_ORG_ID) return J({ ok: false, error: "sandbox-auth", env: "test", sandbox: true }, 403);
    }
    // P14-C — Worker-internal: this account's own dates in this league (the account id was verified by the Worker).
    if (url.hostname === "do" && path === "/__sched" && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({})), id = String(b.accountId || "");
      if (!id || !(await this.members()).some((m) => m.accountId === id && !m.removedAt)) return J({ ok: false }, 403);
      const opened = Number((await this.members()).find((m) => m.accountId === id && !m.removedAt)?.openedAt) || 0; // P18 M6: a place opened for this golfer, who had asked or waited
      const evs = (await this.events()).filter((e) => !e.finalizedAt && (e.windowEnd || e.date) >= String(b.from) && (e.windowStart || e.date) <= String(b.to)).sort((x, y) => x.date.localeCompare(y.date)).slice(0, 16);
      return J({ ok: true, name: meta.name, ...(opened > Date.now() - 14 * 86400000 ? { opened } : {}), events: evs.map((e) => ({ id: e.id, name: e.name || "", date: e.playMode === "day" ? e.date : e.windowStart || e.date, until: e.playMode === "day" ? null : e.windowEnd || null, course: (e.course as any)?.name || null, cancelled: e.status === "cancelled" })) });
    }
    // P15-E — Worker-internal: does this account belong here (its own list may name this league)?
    if (url.hostname === "do" && path === "/__who" && request.method === "POST") {
      const id = String((await request.json<any>().catch(() => ({}))).accountId || "");
      return J({ ok: true, club: ownerOf("league", meta).kind === "facility", on: !!id && ((await this.members()).some((m) => m.accountId === id && !m.removedAt) || (await waiting(this.ctx.storage)).some((w) => w.accountId === id) || isCommishAcct(await this.ctx.storage.get<any>("commish"), id)) });
    }
    if (url.hostname === "do" && path === "/__delete" && request.method === "POST") return this.deleteLeague(request, meta);
    // Public: league name + member count only (no roster names — minimal disclosure).
    if (path.endsWith("/info")) {
      const members = await this.members();
      return J({ ok: true, name: meta.name, memberCount: members.filter((m) => !m.removedAt).length, owner: publicOwner(ownerOf("league", meta)) }); // COURSE-COMP
    }
    // COURSE-COMP — Worker-internal (only worker/facilityRoutes.ts builds these URLs; no public route reaches them).
    // /owner: the owner marker, env and a short status summary for Course Management, plus the admin credential the
    // Worker hands to AUTHORIZED facility staff. /owner-rotate: replace that credential (staff revoked/demoted).
    // P13 (workstream D) — Worker-internal: the audited reset of the GS2 Test Golf Club removes its own TEST leagues.
    // The object checks for itself that it is a test-environment league owned by the test club.
    if (url.hostname === "do" && path.endsWith("/__sbx-purge") && request.method === "POST") {
      const o = normOwner(meta.owner);
      if (meta.env !== "test" || o.kind !== "facility" || o.facilityId !== SANDBOX_ORG_ID) return J({ ok: false, error: "not-sandbox" }, 403);
      for (const ws of this.ctx.getWebSockets()) { try { ws.close(4410, "retired"); } catch { /* */ } }
      await this.ctx.storage.deleteAll();
      return J({ ok: true, purged: true, name: String(meta.name || "") });
    }
    if (path.endsWith("/__owner") && request.method === "POST") {
      await this.retireLegacy(meta); // FACSEC8: any Course Management list view retires a club league's P7 shared secret
      const members = (await this.members()).filter((m) => !m.removedAt);
      const seasons = await this.seasons(); const evs = await this.events();
      const today = new Date().toISOString().slice(0, 10);
      const cur = seasons.slice().sort((a, b) => b.start.localeCompare(a.start)).find((s) => s.start <= today && s.end >= today) || seasons.slice().sort((a, b) => b.start.localeCompare(a.start))[0] || null;
      const next = evs.filter((e) => !e.finalizedAt && e.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0] || null;
      const summary = { members: members.length, seasons: seasons.length, season: cur ? { name: cur.name, start: cur.start, end: cur.end, format: cur.format } : null,
        ...(meta.archivedAt ? { archived: true } : {}), events: evs.length, finalized: evs.filter((e) => !!e.finalizedAt).length, next: next ? { date: next.date, name: next.name || null } : null };
      return J({ ok: true, owner: ownerOf("league", meta), env: meta.env === "test" ? "test" : "prod", name: meta.name, code: meta.code, adminSecret: "", summary }); // FACSEC8: the shared secret never leaves
    }
    // [P15-LIVE] Worker-internal: the rounds started from this league's weeks since `since` (codes only, for the club that
    // owns the league; the Worker checks owner and environment, and each round names this league itself).
    if (url.hostname === "do" && path.endsWith("/__live") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({})), since = Number(b?.since) || 0, until = Number(b?.until) || Infinity; const acct = new Map<string, string>((await this.members()).map((m: any) => [m.id, m.accountId || ""])); // who a seat is, for the Worker alone: the same golfer in two weeks is one golfer (P18A)
      const seen = new Map<string, any>();
      for (const [k, recs] of await this.ctx.storage.list<Record<string, any>>({ prefix: "lgs:" })) {
        for (const [mid, r] of Object.entries<any>(recs || {})) if (r && r.roundCode && Number(r.at) >= since && Number(r.at) <= until) { const x = seen.get(r.roundCode) || seen.set(String(r.roundCode), { code: String(r.roundCode), eventId: k.slice(4), at: Number(r.at), ids: {} }).get(String(r.roundCode)); if (r.playerId) x.ids[String(r.playerId)] = acct.get(mid) ? `a:${acct.get(mid)}` : `m:${meta.code}:${mid}`; }
      }
      return J({ ok: true, owner: ownerOf("league", meta), env: meta.env === "test" ? "test" : "prod", name: meta.name || "", code: meta.code, rounds: [...seen.values()].sort((a, b) => a.at - b.at || a.code.localeCompare(b.code)).slice(until < Infinity ? -200 : -60) });
    }
    // P16 — Worker-internal: the cards of this league's FINAL weeks, for the owning club's course totals (lib/courseIntel). The
    // Worker checks owner and environment, and only totals leave it. Pending cards, substitutes awaiting approval and
    // weeks still open are never included.
    if (url.hostname === "do" && path.endsWith("/__cards") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({})), since = String(b?.since || ""), until = String(b?.until || "9999");
      const acct = new Map((await this.members()).map((m: any) => [m.id, m.accountId || ""]));
      const weeks = (await this.events()).filter((e) => e.finalizedAt && e.date >= since && e.date <= until).sort((x, y) => y.date.localeCompare(x.date)).slice(0, 60).map((e) => ({
        event: `${meta.code}:${e.id}`, name: [meta.name || "League", e.name || e.date].filter(Boolean).join(" \u00b7 "), date: e.date, field: Object.keys(e.lock?.members || {}).length || acct.size, courseId: e.course?.id || null, courseName: e.course?.name || "", courseWhere: e.course?.where || "", layout: e.course?.layout || null, nines: e.course?.nines || null,
        cards: Object.values(e.results || {}).map((r) => ({ ref: `${r.roundCode}:${r.playerId || r.memberId}`, who: !r.isSub && acct.get(r.memberId) ? "a:" + acct.get(r.memberId) : "", nm: r.playedBy || r.memberId, tee: r.teeName || e.course?.teeName || "", hcp: r.hcpIndex ?? null, nums: r.holeNums, pars: r.pars, scores: r.scores, courseName: r.courseName, played: r.played || null })) }));
      return J({ ok: true, owner: ownerOf("league", meta), env: meta.env === "test" ? "test" : "prod", code: meta.code, weeks });
    }
    // FACSEC8 — Worker-internal: issue a per-staff grant (the Worker has just verified the live role + index), drop a
    // revoked account's grants (Org DO clean-up delivery; idempotent), read the actor-specific staff audit.
    if (path.endsWith("/__staff-grant") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      if (ownerOf("league", meta).kind !== "facility") return J({ ok: false, error: "private-event" }, 403);
      if (!b.acct) return J({ ok: false, error: "bad" }, 400);
      await this.retireLegacy(meta);
      const token = await issueGrant(this.ctx.storage, String(b.acct), String(b.role || ""), Number(b.gen) || 0, Date.now(), !!b.bind); // CTX9 bind
      const v = await verifyStaff(this.env, ownerOf("league", meta), meta.env === "test" ? "test" : "prod", String(b.acct), null);
      if (v.ok) await staffAudit(this.ctx.storage, { op: String(b.op || "console.open"), ref: v.actor.ref, role: v.actor.role });
      return J({ ok: true, token, audit: ((await this.ctx.storage.get<any[]>("staffAudit")) || []).slice(-40) });
    }
    if (path.endsWith("/__staff-revoke") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const fail = await this.ctx.storage.get<any>("__fs8fail");
      if (this.env?.TEST_MODE === "1" && fail && fail.n > 0 && fail.mode === "down") { await this.ctx.storage.put("__fs8fail", { ...fail, n: fail.n - 1 }); return J({ ok: false, error: "test-down" }, 500); }
      const n = await dropGrants(this.ctx.storage, String(b.acct || ""), Number(b.gen) || 0);
      await this.retireLegacy(meta);
      if (n) await staffAudit(this.ctx.storage, { op: "staff.revoked", ref: "", detail: `${n} session(s) closed` });
      if (this.env?.TEST_MODE === "1" && fail && fail.n > 0 && fail.mode === "ackloss") { await this.ctx.storage.put("__fs8fail", { ...fail, n: fail.n - 1 }); return J({ ok: false, error: "test-ack-lost" }, 500); }
      return J({ ok: true, dropped: n });
    }
    if (path.endsWith("/__test_fs8") && request.method === "POST" && this.env?.TEST_MODE === "1") {
      const b = await request.json<any>().catch(() => ({}));
      if (b.peek) return J({ ok: true, retired: !!meta.fs8Retired, legacyIs: b.legacy ? eq(String(b.legacy), meta.adminSecret || "") : undefined, grants: Object.values((await this.ctx.storage.get<any>("staffGrants")) || {}), audit: (await this.ctx.storage.get<any[]>("staffAudit")) || [], leagueAudit: (await this.ctx.storage.get<any[]>("audit")) || [] });
      await this.ctx.storage.put("__fs8fail", { mode: String(b.mode || "down"), n: Number(b.n) || 0 }); return J({ ok: true });
    }
    if (path.endsWith("/__owner-rotate") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const s = String(b.adminSecret || ""); if (s.length < 12) return J({ ok: false, error: "bad" }, 400);
      if (ownerOf("league", meta).kind !== "facility") return J({ ok: false, error: "private-event" }, 403); // a private league's key is never touched
      meta.adminSecret = s; await this.ctx.storage.put("meta", meta);
      return J({ ok: true });
    }

    // Peek at an admin-issued claim credential (league + the position it opens, nothing else).
    if (path.endsWith("/claim-info") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const c = normClaim(b.claim); if (c.length < 10) return J({ ok: false, error: "claim_invalid" }, 403);
      const h = await sha256(c);
      const m = (await this.members()).find((x) => x.claimHash && eq(x.claimHash, h) && !x.removedAt);
      if (!m || (m.claimExp || 0) < Date.now()) return J({ ok: false, error: "claim_invalid" }, 403);
      return J({ ok: true, league: meta.name, name: m.name, hasHcp: m.hcp != null });
    }

    if (path.endsWith("/join") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      // Hash BEFORE reading the roster: no non-storage await may sit between the read and the write, so two
      // concurrent redemptions of one code can't both succeed (DO input gates serialise storage-only sections).
      const claimC = b.claim ? normClaim(b.claim) : ""; const claimH = claimC.length >= 10 ? await sha256(claimC) : "";
      const members = await this.members();
      const hcp = cleanHcp(b.hcp);
      const accountId: string | null = b.accountId || null; // set by the Worker only after the account secret verified
      // P15-E — club staff access runs a league; it never makes its holder one of the golfers. A person who already has a
      // spot keeps it; a new one is taken from personal golf, by the golfer's own account.
      const asStaff = ownerOf("league", meta).kind === "facility" && (isGrantToken(request.headers.get("x-league-admin")) || request.headers.get("x-gs-ctx") === "mgmt");
      const staffNo = () => J({ ok: false, error: "staff-context", message: "Course Management runs this league. To play in it, join from Leagues with your own golfer account." }, 403);
      const active = members.filter((m) => !m.removedAt);
      // P18 M6: how joining stands for this account (the page behind the league's link), and taking a request back.
      if (b.look === true) return J(await joinLook(this.ctx.storage, meta, members, accountId));
      if (b.leave === true) return J({ ok: !!accountId && await joinLeave(this.ctx.storage, accountId) });
      // 1) Admin-issued claim credential: the ONLY way to take an existing roster position on a new device.
      if (b.claim && b.attachOnly !== true) {
        if (asStaff) return staffNo();
        const m = claimH ? active.find((x) => x.claimHash && eq(x.claimHash, claimH)) : null;
        if (!m || (m.claimExp || 0) < Date.now()) return J({ ok: false, error: "claim_invalid" }, 403);
        if (accountId && active.some((o) => o !== m && o.accountId === accountId)) return J({ ok: false, error: "account_in_use" }, 409);
        m.token = tok(); m.claimHash = null; m.claimExp = null; // single use; any earlier device for this position is signed out
        if (accountId && !m.accountId) m.accountId = accountId;
        if (m.hcp == null && hcp != null) { m.hcp = hcp; m.hcpSource = "gs2"; }
        await this.ctx.storage.put("members", members);
        await this.leagueAudit({ at: Date.now(), by: m.id, op: "member.claim", memberId: m.id, detail: accountId ? "with account" : "guest device" });
        return J({ ok: true, memberId: m.id, memberToken: m.token, name: m.name });
      }
      // 2) A verified account re-attaches to the position it is associated with.
      if (accountId) {
        const ex = members.find((m) => m.accountId && m.accountId === accountId);
        if (ex && ex.removedAt) return J({ ok: false, error: "removed" }, 403);
        if (ex) { if (!ex.token) ex.token = tok(); await this.ctx.storage.put("members", members); return J({ ok: true, memberId: ex.id, memberToken: ex.token, name: ex.name }); }
      }
      // WSF — "attach only" (a signed-in account opening its league on another device): it never creates a position.
      if (b.attachOnly === true) { const l = await joinLook(this.ctx.storage, meta, members, accountId); return J({ ok: false, error: "not_member", ...(l.mine ? { mine: l.mine, place: l.place, name: l.name } : {}) }, 404); }
      if (asStaff) return staffNo();
      if (meta.archivedAt) return J({ ok: false, error: "archived" }, 409); // P15: finished and put away; its golfers still open it
      // 3) Otherwise joining creates a NEW position. A name already on the roster is never taken over by name.
      const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 40); if (!name) return J({ ok: false, error: "name_required" }, 400);
      const same = active.find((m) => normName(m.name) === normName(name));
      if (same) return J({ ok: false, error: same.token ? "name_taken" : "claim_required" }, 409);
      const held = await joinHeld(this.ctx.storage, meta, members, { accountId, name, hcp }, () => rid("w_")); if (held) return J({ ok: false, ...held }, 409); // P18 M6: ask first, full or closed
      const m = { id: rid("m_"), name, accountId, hcp, hcpSource: hcp != null ? "gs2" : null, flight: null, joined: Date.now(), token: tok() };
      members.push(m); await this.ctx.storage.put("members", members);
      return J({ ok: true, memberId: m.id, memberToken: m.token, name: m.name });
    }

    // [COMMISH] commissioner management (Worker-verified account in x-league-acct) and the site-operator recovery.
    if (path.endsWith("/commish-recover") && request.method === "POST") return leagueCommishRecover(this, await request.json<any>().catch(() => ({})), meta);
    if (path.endsWith("/commish") && request.method === "POST") return leagueCommishAction(this, request, meta);

    const { admin, member, strict, staffErr, staff, acctMismatch } = await this.role(request, meta);
    // P10-D — say why (the app offers "switch account"), never silently act or fall back to a weaker identity.
    if (acctMismatch && !admin && !/\/(info|claim-info)$/.test(path)) return J({ ok: false, error: "account_mismatch", recover: "sign_in", message: "This league spot belongs to a different GS2 account. Sign in to that account to use it." }, 403);
    // FACSEC8 — a refused staff credential gets a clear answer (never silent success, never a member fallback).
    if (staffErr && !admin && !member && /\/(state|admin|readiness|submit-round|submit)$/.test(path)) return J({ ok: false, error: staffErr === "staff-account" ? "staff-reauth" : staffErr, ...(staffErr === "staff-account" ? { why: "staff-account" } : {}), message: staffMsg(staffErr) }, staffStatus(staffErr)); // CTX9: wire code stays one an older SPA knows
    const ADM = staff ? `staff:${staff.ref}` : "admin"; // FACSEC8 actor-specific audit (which staff account did it)
    if (path.endsWith("/start") && request.method === "POST") return leagueStartDO(this, request, meta, { admin, member }); // LGDASH9
    if (staff && request.method === "POST" && path.endsWith("/admin")) { const pb = await request.clone().json<any>().catch(() => ({})); await staffAudit(this.ctx.storage, { op: "league." + String(pb.op || "admin").slice(0, 40), ref: staff.ref, role: staff.role }); }

    // Associate the caller's verified GS2 account with their own (already owned) position.
    if (path.endsWith("/link") && request.method === "POST") {
      if (!member) return J({ ok: false, error: "forbidden" }, 403);
      const b = await request.json<any>().catch(() => ({}));
      const accountId = String(b.accountId || ""); if (!accountId) return J({ ok: false, error: "account_required" }, 401);
      const members = await this.members(); const me = members.find((m) => m.id === member.id)!;
      if (me.accountId === accountId) return J({ ok: true, linked: true });
      if (me.accountId) return J({ ok: false, error: "account_mismatch" }, 409);
      if (members.some((m) => m.id !== me.id && m.accountId === accountId && !m.removedAt)) return J({ ok: false, error: "account_in_use" }, 409);
      me.accountId = accountId; await this.ctx.storage.put("members", members);
      await this.leagueAudit({ at: Date.now(), by: me.id, op: "member.link_account", memberId: me.id });
      return J({ ok: true, linked: true });
    }

    if (path.endsWith("/state") && request.method === "GET") {
      if (!admin && !member) return J({ ok: false, error: "forbidden" }, 403);
      await this.backfillFinal();
      return J(await this.fullState(meta, admin, member, request.headers.get("x-league-acct") || ""));
    }

    // ---- a member confirms (or rejects) the card filed for them ----
    if (path.endsWith("/confirm") && request.method === "POST") {
      if (!member) return J({ ok: false, error: "forbidden" }, 403);
      const b = await request.json<any>().catch(() => ({}));
      const idem = b.idem ? `c:${member.id}:${String(b.idem).slice(0, 64)}` : "";
      const hit = await this.idemGet(idem); if (hit) return J({ ...hit.body, replayed: true }, hit.status);
      const ev = await this.ctx.storage.get<LeagueEvent>("ev:" + String(b.eventId || "")); if (!ev) return J({ ok: false, error: "no_event" }, 404);
      const accept = b.accept !== false;
      const lc = lifecycleCheck(ev, accept ? "confirm" : "reject"); if (lc) return J({ ok: false, ...lc }, 409);
      const rc = revCheck(ev, b.ifRev, strict); if (rc) return J({ ok: false, ...rc }, 409);
      const p = ev.pending?.[member.id]; if (!p) return J({ ok: false, error: "nothing_pending", message: "There's no card waiting for you this week." }, 404);
      if (p.isSub) return J({ ok: false, error: "admin_only", message: "A substitute's card is confirmed by the league admin." }, 403);
      if (accept && p.reason === "offdate") return J({ ok: false, error: "admin_only", message: "This card was played off the scheduled date. The commissioner approves it." }, 403); // LGSCHED9
      if (accept && p.reason === "assisted") return J({ ok: false, error: "admin_only", message: "Club suggestions were available in this round. The commissioner decides if it counts." }, 403);
      let method: "player-key" | "round-host" | "account" = "player-key";
      if (accept) {
        // C: "It's mine" counts only with a Worker-verified round credential for THIS card's round player (the
        // per-player key on the golfer's device, or their verified account on a managed outing). A name match is
        // never enough: otherwise any member could adopt an unrelated golfer's card that happens to share a name.
        const pr = b.proof && typeof b.proof === "object" ? b.proof : null;
        const fresh = (await this.members()).find((m) => m.id === member.id) || member;
        const usable = !!pr && !!p.playerId && pr.roundCode === p.roundCode && pr.playerId === p.playerId
          && (pr.method !== "account" || (!!fresh.accountId && pr.accountId === fresh.accountId));
        const others = [...this.activePub(await this.members()).filter((m) => m.id !== member.id), ...(ev.subs || [])];
        if (!usable || !proofEstablishes({ playerId: pr!.playerId, method: pr!.method }, { id: p.playerId!, name: p.playedBy }, this.publicMember(fresh), others)) {
          return J({ ok: false, error: "verify_required", message: "This device can't prove that card is yours (it was scored on another phone). Ask the league admin to confirm it." }, 403);
        }
        method = pr!.method;
        const prev = ev.results[member.id];
        if (prev && prev.roundCode !== p.roundCode) return J({ ok: false, error: "conflict", message: "You already have a card this week from another round. Ask the league admin to replace it." }, 409);
        ev.results[member.id] = { ...stripPending(p), assoc: { method, by: member.id, at: Date.now(), playerId: p.playerId || "" } };
      }
      delete ev.pending![member.id];
      this.touch(ev, { by: member.id, op: accept ? "result.confirm" : "result.reject", memberId: member.id, roundCode: p.roundCode });
      await this.ctx.storage.put("ev:" + ev.id, ev);
      const body = { ok: true, eventId: ev.id, rev: ev.rev, confirmed: accept };
      await this.idemPut(idem, 200, body);
      return J(body);
    }

    // ---- admin edits ----
    if (path.endsWith("/admin") && request.method === "POST") {
      if (!admin) return J({ ok: false, error: "forbidden" }, 403);
      await this.backfillFinal();
      const b = await request.json<any>().catch(() => ({}));
      const err = (m: string, extra: any = {}) => J({ ok: false, error: m, ...extra }, 400);
      const op = String(b.op || "");
      // Integrity 3: an admin RECOVERY action (removing, replacing or re-scoring a recorded card, detaching a verified
      // account) is never silent — it needs a reason, which is audited. P15-E: deleting a week or a season the
      // commissioner runs asks for none; who, when and what it held are recorded by themselves.
      const why = String(b.reason || "").trim().slice(0, 200);
      const needWhy = (what: string) => J({ ok: false, error: `Give a reason for ${what} (it is kept in the league's history).`, code: "reason_required" }, 400);
      const cardsOf = (e: LeagueEvent) => [...Object.values(e.results || {}), ...Object.values(e.pending || {})] as EventResult[];
      const members = await this.members();
      const active = members.filter((m) => !m.removedAt);
      let extra: any = {};
      // Load + gate a week through the ONE lifecycle policy and the revision check.
      const loadEv = async (lop: EventOp): Promise<LeagueEvent | Response> => {
        const ev = await this.ctx.storage.get<LeagueEvent>("ev:" + String(b.eventId || "")); if (!ev) return err("No such event");
        const lc = lifecycleCheck(ev, lop); if (lc) return J({ ok: false, error: lc.message, code: lc.error }, 409);
        const rc = revCheck(ev, b.ifRev, strict); if (rc) return J({ ok: false, error: rc.message, code: rc.error, rev: rc.rev }, 409);
        return ev;
      };
      if (op === "season.save") {
        const seasons = await this.seasons();
        const id = b.season?.id && seasons.some((s) => s.id === b.season.id) ? b.season.id : rid("s_");
        const s = cleanSeason(b.season, id); if ("error" in s) return err(s.error);
        const i = seasons.findIndex((x) => x.id === id); const prev = i >= 0 ? seasons[i] : null;
        carrySeasonFields(s, prev, b.season); await freezePlayedRules(this, prev, ADM); // LGSCHED9
        // Fixed flights by handicap: the season keeps the flights it has unless the flight set-up changes. A change
        // re-flights everyone from current indexes once a week is locked (before that, flights follow each index).
        // Finalized weeks are unaffected either way: they are scored by their frozen rules + lock.
        const sameFlights = prev && prev.flightMode === s.flightMode && flightBasisOf(prev) === flightBasisOf(s) && JSON.stringify(prev.bands) === JSON.stringify(s.bands);
        if (s.flightMode === "bands" && flightBasisOf(s) === "fixed") {
          const evs = await this.events();
          if (sameFlights) { if (prev!.flightOf) s.flightOf = prev!.flightOf; }
          else if (evs.some((e) => e.seasonId === id && e.lock)) s.flightOf = reflightAll(s, this.activePub(members), evs);
        }
        if (prev) seasons[i] = { ...s, createdAt: prev.createdAt }; else seasons.push(s);
        await this.ctx.storage.put("seasons", seasons);
      } else if (op === "season.reflight") {
        const seasons = await this.seasons(); const s = seasons.find((x) => x.id === b.seasonId); if (!s) return err("No such season");
        if (s.flightMode !== "bands" || flightBasisOf(s) !== "fixed") return err("Only fixed flights by handicap can be re-flighted");
        s.flightOf = reflightAll(s, this.activePub(members), await this.events());
        await this.ctx.storage.put("seasons", seasons);
      } else if (op === "season.delete") {
        const evs = (await this.events()).filter((e) => e.seasonId === b.seasonId);
        if (evs.some(everFinal)) return J({ ok: false, error: "This season has had final results, so it is kept.", code: "finalized" }, 409);
        const cards = evs.flatMap(cardsOf);
        const all = await this.seasons(), was = all.find((s) => s.id === b.seasonId);
        const seasons = all.filter((s) => s.id !== b.seasonId);
        for (const e of evs) await this.ctx.storage.delete("ev:" + e.id);
        await this.ctx.storage.put("seasons", seasons);
        if (was || evs.length) await this.leagueAudit({ at: Date.now(), by: ADM, op: "season.delete", reason: why || undefined, detail: `${was?.name || "Season"} · ${evs.length} week(s), ${cards.length} card(s): ${cards.slice(0, 12).map((r) => `${r.playedBy} ${summary(r)}`).join("; ")}` });
      } else if (op === "event.save") {
        const e = b.event || {}; const seasons = await this.seasons();
        const season = seasons.find((s) => s.id === e.seasonId); if (!season) return err("Choose a season");
        const date = String(e.date || ""); if (!DATE_RE.test(date)) return err("Event date is required");
        if (date < season.start || date > season.end) return err("The event date must fall within the season");
        const holes = Number(e.holes) === 9 ? 9 : 18;
        const course = cleanCourse(e.course);
        if (course && course.holeNums.length && course.holeNums.length !== holes) return err(`That layout has ${course.holeNums.length} holes; the event is ${holes} holes`);
        const prev = e.id ? await this.ctx.storage.get<LeagueEvent>("ev:" + e.id) : null;
        if (prev) {
          const rc = revCheck(prev, b.ifRev, strict); if (rc) return J({ ok: false, error: rc.message, code: rc.error, rev: rc.rev }, 409);
          // A finalized week may only be renamed; its date, holes and course are part of the official record.
          const material = prev.date !== date || prev.holes !== holes || prev.seasonId !== season.id || JSON.stringify(prev.course || null) !== JSON.stringify(course || null);
          if (material) { const lc = lifecycleCheck(prev, "event.save"); if (lc) return J({ ok: false, error: lc.message, code: lc.error }, 409); }
          // E on every path: an open week that already holds cards (official or pending) can't be redefined under
          // them. Date, season and catalog course can't be re-verified from a stored card, so they are locked; the
          // hole set, pars and tee are re-checked against every stored card.
          const cards = [...Object.values(prev.results || {}), ...Object.values(prev.pending || {})] as EventResult[];
          if (material && cards.length) {
            if (prev.date !== date || prev.seasonId !== season.id) return J({ ok: false, error: "This week already has cards. Remove them before moving it to another date or season.", code: "has_results" }, 409);
            if (prev.course?.id && course?.id !== prev.course.id) return J({ ok: false, error: "This week already has cards played at the current course. Remove them before changing the course.", code: "has_results" }, 409);
            for (const r of cards) { const bad = storedCardEligible(r, { holes, course }); if (bad) return J({ ok: false, error: `${bad}, so this change would make it ineligible. Remove that card first.`, code: "has_results" }, 409); }
          }
        }
        const ev: LeagueEvent = { ...(prev || {}), id: prev?.id || rid("e_"), seasonId: season.id, date, name: String(e.name || "").slice(0, 60) || undefined, holes, course, subs: prev?.subs || [], results: prev?.results || {}, lock: prev?.lock || null, finalizedAt: prev?.finalizedAt || null } as LeagueEvent;
        { const se = applyEventSched(ev, e, prev || null, season, !!prev && (Object.keys(prev.results || {}).length + Object.keys(prev.pending || {}).length) > 0); if (se) return J({ ok: false, error: se, code: "window" }, se.includes("already has cards") ? 409 : 400); } // LGSCHED9
        this.touch(ev, { by: ADM, op: prev ? "event.save" : "event.create" });
        await this.ctx.storage.put("ev:" + ev.id, ev);
      } else if (op === "event.delete") {
        const ev = await loadEv("event.delete"); if (ev instanceof Response) return ev;
        if (everFinal(ev)) return J({ ok: false, error: "This week has had final results, so it is kept.", code: "finalized" }, 409);
        const cards = cardsOf(ev);
        await this.ctx.storage.delete("ev:" + ev.id);
        // The week's own history goes with it, so the deletion (and what it held) is kept in the league's history.
        await this.leagueAudit({ at: Date.now(), by: ADM, op: "event.delete", reason: why || undefined, detail: `${ev.date}${ev.name ? " " + ev.name : ""} · rev ${ev.rev || 0} · ${cards.map((r) => `${r.playedBy} ${summary(r)}`).join("; ").slice(0, 600)}` });
      } else if (op === "member.save") {
        const mm = b.member || {}; const name = String(mm.name || "").trim().replace(/\s+/g, " ").slice(0, 40); if (!name) return err("Member name is required");
        const ex = mm.id ? members.find((m) => m.id === mm.id) : null;
        if (active.some((m) => m !== ex && normName(m.name) === normName(name))) return err(`${name} is already on the roster`);
        const hcp = cleanHcp(mm.hcp); const flight = mm.flight ? String(mm.flight).slice(0, 12) : null;
        // Moving a golfer between fixed flights by handicap is stored on that season (manual flights stay on the member).
        const seasons = mm.seasonId ? await this.seasons() : []; const fs = seasons.find((x) => x.id === mm.seasonId);
        const toSeason = !!fs && fs.flightMode === "bands" && flightBasisOf(fs) === "fixed" && "flight" in mm;
        if (toSeason && !fs!.bands.some((x) => x.name === flight)) return err("Choose one of the season's flights");
        if (ex) { ex.name = name; if ("hcp" in mm) { ex.hcp = hcp; ex.hcpSource = hcp != null ? "league" : null; } if ("flight" in mm && !toSeason) ex.flight = flight; }
        else members.push({ id: rid("m_"), name, accountId: null, hcp, hcpSource: hcp != null ? "league" : null, flight: toSeason ? null : flight, joined: Date.now(), token: null });
        if (toSeason && ex) { fs!.flightOf = { ...(fs!.flightOf || {}), [ex.id]: flight! }; await this.ctx.storage.put("seasons", seasons); }
        await this.ctx.storage.put("members", members);
      } else if (op === "member.remove") {
        // Soft removal: the member leaves the active roster (device credential + open claim revoked) but every result
        // they earned stays on its week and in the season standings (F).
        const m = members.find((x) => x.id === b.memberId); if (!m) return err("No such member");
        m.removedAt = Date.now(); m.token = null; m.claimHash = null; m.claimExp = null;
        await this.ctx.storage.put("members", members);
        await this.leagueAudit({ at: Date.now(), by: ADM, op: "member.remove", memberId: m.id });
        for (const g of await fillFromList(this.ctx.storage, meta, members, () => rid("m_"))) await this.leagueAudit({ at: Date.now(), by: "system", op: "join.opened", memberId: g.id });
      } else if (op === "member.restore") {
        const m = members.find((x) => x.id === b.memberId && x.removedAt); if (!m) return err("No such former member");
        if (active.some((x) => normName(x.name) === normName(m.name))) return err(`${m.name} is already on the roster`);
        m.removedAt = null; await this.ctx.storage.put("members", members);
        await this.leagueAudit({ at: Date.now(), by: ADM, op: "member.restore", memberId: m.id });
      } else if (op === "member.invite") {
        // Admin-issued claim credential (link / QR / code) for one roster position: single use, 14 days, stored hashed.
        const code = claimCode(); const h = await sha256(code);
        const fresh = await this.members(); // re-read after the hash (see /join): never write a stale roster
        const m = fresh.find((x) => x.id === b.memberId && !x.removedAt); if (!m) return err("No such member");
        m.claimHash = h; m.claimExp = Date.now() + CLAIM_TTL;
        await this.ctx.storage.put("members", fresh);
        await this.leagueAudit({ at: Date.now(), by: ADM, op: "member.invite", memberId: m.id });
        extra = { claim: { memberId: m.id, code, expires: m.claimExp } };
      } else if (op === "member.unlink") {
        const m = active.find((x) => x.id === b.memberId); if (!m) return err("No such member");
        if (b.account && m.accountId && why.length < 3) return needWhy("detaching this member's verified GS2 account");
        m.token = null; m.claimHash = null; m.claimExp = null; if (b.account) m.accountId = null;
        await this.ctx.storage.put("members", members);
        await this.leagueAudit({ at: Date.now(), by: ADM, op: "member.unlink", memberId: m.id, reason: why || undefined, detail: b.account ? "device + account" : "device" });
      } else if (op === "event.relock" || op === "event.finalize" || op === "event.reopen") {
        const ev = await loadEv(op); if (ev instanceof Response) return ev;
        const pub = this.activePub(members); const events = await this.events();
        const season = (await this.readySeasons(pub, events)).find((s) => s.id === ev.seasonId); if (!season) return err("No such event");
        if (op === "event.relock") {
          if (cardsOf(ev).length && why.length < 3) return needWhy("re-scoring this week's recorded cards from today's roster");
          const prevLock = ev.lock?.members || {};
          const lock = takeLock(pub, season, "admin", Date.now(), events, ev);
          // A member removed from the roster keeps their locked entry while they still hold a result this week.
          for (const id of [...Object.keys(ev.results), ...Object.keys(ev.pending || {})]) if (!lock.members[id] && prevLock[id]) lock.members[id] = prevLock[id];
          ev.lock = lock;
          const src = (id: string) => members.find((m) => m.id === id)?.hcpSource;
          for (const bag of [ev.results, ev.pending || {}] as Record<string, EventResult>[]) for (const [id, r] of Object.entries(bag)) {
            if (r.isSub || !lock.members[id]) continue;   // a substitute plays off the event's own sub index
            const nr = rescoreResult(r, lock.members[id].hcp, ev);
            if (nr) bag[id] = { ...(bag[id] as any), ...nr, hcpStatus: lock.members[id].hcp == null ? "provisional" : src(id) === "league" ? "league" : "estimated" };
          }
          this.touch(ev, { by: ADM, op, reason: why || undefined });
        } else if (op === "event.finalize") {
          const n = Object.keys(ev.pending || {}).length;
          if (n) return J({ ok: false, error: `Confirm or reject the ${n} card${n === 1 ? "" : "s"} awaiting confirmation before finalizing.`, code: "pending" }, 409);
          if (!ev.lock) ev.lock = takeLock(pub, season, "admin", Date.now(), events, ev);
          ev.finalizedAt = Date.now(); if (cardsOf(ev).length) ev.officialAt ||= ev.finalizedAt; // stays when the week is reopened
          ev.final = { at: ev.finalizedAt, by: ADM, rules: eventRulesOf(ev, season) }; // LGSCHED9: the event's own (locked) rules
          this.touch(ev, { by: ADM, op });
        } else {
          const reason = String(b.reason || "").trim().slice(0, 200);
          if (reason.length < 3) return err("Give a reason for reopening this week (it is kept in the week's history).");
          if (cardsOf(ev).length) { ev.officialAt ||= ev.finalizedAt!; const { audit: _a, ...was } = ev; await keepResult(this.ctx.storage, ev.id, ev.finalizedAt!, was, ADM, reason); }
          ev.finalizedAt = null; ev.final = null;
          this.touch(ev, { by: ADM, op, reason });
        }
        await this.ctx.storage.put("ev:" + ev.id, ev);
      } else if (op === "sub.set" || op === "sub.clear" || op === "result.remove" || op === "result.confirm" || op === "result.reject" || op === "pairings.set" || op === "pairings.auto") {
        const lop: EventOp = op === "pairings.auto" ? "pairings.set" : op as EventOp;
        const ev = await loadEv(lop); if (ev instanceof Response) return ev;
        ev.pending = ev.pending || {};
        if (op === "sub.set") {
          const m = active.find((x) => x.id === b.memberId); if (!m) return err("Choose the member being replaced");
          const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 40); if (!name) return err("Substitute name is required");
          if (active.some((x) => normName(x.name) === normName(name))) return err(`${name} is a league member — a substitute must be someone outside the roster`);
          if (ev.subs.some((s) => s.memberId !== m.id && normName(s.name) === normName(name))) return err(`${name} is already substituting this week`);
          const prevSub = ev.subs.find((s) => s.memberId === m.id);
          if (ev.results[m.id] && !ev.results[m.id].isSub) return err(`${m.name} already has their own card this week. Remove it before adding a substitute.`);
          const sub: EventSub = { memberId: m.id, name, hcp: cleanHcp(b.hcp), id: prevSub && normName(prevSub.name) === normName(name) && prevSub.id ? prevSub.id : rid("g_") };
          ev.subs = [...ev.subs.filter((s) => s.memberId !== m.id), sub];
          this.touch(ev, { by: ADM, op, memberId: m.id, detail: name });
        } else if (op === "sub.clear") {
          const r = ev.results[b.memberId];
          if ((r?.isSub || ev.pending[b.memberId]?.isSub) && why.length < 3) return needWhy("removing a substitute who already has a card this week");
          ev.subs = ev.subs.filter((s) => s.memberId !== b.memberId);
          if (r?.isSub) delete ev.results[b.memberId];
          if (ev.pending[b.memberId]?.isSub) delete ev.pending[b.memberId];
          this.touch(ev, { by: ADM, op, memberId: b.memberId, reason: why || undefined, detail: r?.isSub ? "removed " + summary(r) : undefined });
        } else if (op === "result.remove") {
          const id = String(b.memberId || ""); const r = ev.results[id];
          if (!r) return err("No result to remove");
          if (why.length < 3) return needWhy("removing a recorded card");
          delete ev.results[id];
          this.touch(ev, { by: ADM, op, memberId: id, roundCode: r.roundCode, reason: why, detail: "removed " + summary(r) });
        } else if (op === "result.confirm") {
          const ids = b.all ? Object.keys(ev.pending) : [String(b.memberId || "")];
          let n = 0; const blocked: string[] = [];
          for (const id of ids) {
            const p = ev.pending[id]; if (!p) continue;
            const prev = ev.results[id];
            if (prev && prev.roundCode !== p.roundCode) {
              if (!(b.replace === true && !b.all)) { blocked.push(p.playedBy); continue; }
              if (why.length < 3) return needWhy("replacing a recorded card with a card from another round");
              this.touch(ev, { by: ADM, op: "result.replace", memberId: id, roundCode: p.roundCode, reason: why, detail: "replaced " + summary(prev) });
            }
            ev.results[id] = { ...stripPending(p), assoc: { method: "admin", by: ADM, at: Date.now(), playerId: p.playerId || "" } };
            delete ev.pending[id]; n++;
            this.touch(ev, { by: ADM, op, memberId: id, roundCode: p.roundCode });
          }
          if (!n && blocked.length) return J({ ok: false, error: `${blocked.join(", ")} already ${blocked.length === 1 ? "has" : "have"} a card from another round this week. Replace it explicitly.`, code: "conflict" }, 409);
          extra = { confirmed: n, blocked };
        } else if (op === "result.reject") {
          const id = String(b.memberId || ""); const p = ev.pending[id]; if (!p) return err("Nothing awaiting confirmation");
          delete ev.pending[id];
          this.touch(ev, { by: ADM, op, memberId: id, roundCode: p.roundCode });
        } else {
          const seasons = await this.seasons(); const s = seasons.find((x) => x.id === ev.seasonId);
          if (!s || s.format !== "match") return err("Pairings are for match-play seasons");
          const allowed = new Set(active.map((m) => m.id));
          let pairs: Pairing[]; const mf = s.matchFormat === "fourball" ? "fourball" : "singles";
          if (op === "pairings.auto") {
            // Within each flight, in season-standings order (then handicap): 1v2, 3v4, ...
            const st = await this.fullState(meta, true, null); const comp = st.computed[s.id];
            pairs = (comp.standings.flights as any[]).flatMap((f) => autoPairs(f.rows.map((r: any) => r.memberId).filter((id: string) => allowed.has(id)), mf));
          } else { const c = cleanPairings(b.pairings, allowed, mf); if ("error" in c) return err(c.error); pairs = c; }
          ev.pairings = pairs;
          this.touch(ev, { by: ADM, op: "pairings.set", detail: `${pairs.length} matches` });
        }
        await this.ctx.storage.put("ev:" + ev.id, ev);
      } else if (op.startsWith("schedule.") || op === "event.cancel" || op === "event.rules" || op === "play.exception") { // LGSCHED9
        const r = await leagueSchedOp(this, op, b, { meta, members, why, strict, ADM });
        if (r instanceof Response) return r; if (!r) return err("Unknown action");
        if (op === "schedule.preview") return r as any;
        extra = r.extra;
      } else if (op === "join.set") { // P18 M6 — who may join by the code, and how many places
        const rule = cleanRule(b); if (!rule) return err("Places: a whole number from 2 to 500, or none");
        meta.join = rule; await this.ctx.storage.put("meta", meta);
        await this.leagueAudit({ at: Date.now(), by: ADM, op: "join.set", detail: rule.how + (rule.cap ? `, ${rule.cap} places` : "") });
        for (const g of await fillFromList(this.ctx.storage, meta, members, () => rid("m_"))) await this.leagueAudit({ at: Date.now(), by: "system", op: "join.opened", memberId: g.id });
      } else if (op === "join.answer") {
        const a = await answerWaiting(this.ctx.storage, members, String(b.id || ""), b.yes === true, () => rid("m_")); if (!a) return err("That golfer is no longer waiting");
        await this.leagueAudit({ at: Date.now(), by: ADM, op: b.yes === true ? "join.accept" : "join.decline", memberId: a.member?.id, detail: b.yes === true ? undefined : a.name });
      } else if (op === "league.rename") {
        const name = String(b.name || "").trim().slice(0, 60); if (!name) return err("League name is required");
        meta.name = name; await this.ctx.storage.put("meta", meta);
      } else if (op === "league.settings") {
        const tz = validTz(b.tz); if (!tz) return err("Choose a valid time zone");
        meta.tz = tz; await this.ctx.storage.put("meta", meta);
        await this.leagueAudit({ at: Date.now(), by: ADM, op: "league.tz", detail: tz });
      } else return err("Unknown action");
      return J({ ...(await this.fullState(meta, true, member, request.headers.get("x-league-acct") || "")), ...extra });
    }

    // ---- LGCID: readiness preview for a round (member or admin; the Worker attaches the authoritative round + device
    // statuses). Read-only: files nothing. Same model as submit-round, over every golfer in the round.
    if (path.endsWith("/readiness") && request.method === "POST") {
      if (!admin && !member) return J({ ok: false, error: "forbidden" }, 403);
      const b = await request.json<any>().catch(() => ({}));
      const st = b.roundState; if (!st || !Array.isArray(st.players)) return J({ ok: false, error: "no_round", message: "That round could not be found." }, 404);
      const golfers = st.players.filter((p: any) => p && p.id).map((p: any) => ({ playerId: String(p.id), name: String(p.name || "A golfer") }));
      const readiness = roundReadiness(st, golfers, Array.isArray(st.devicePending) ? st.devicePending : [], Array.isArray(st.devices) ? st.devices : [], { tz: meta.tz || null });
      return J({ ok: true, readiness });
    }

    // ---- submit a round as event results (member or admin; the Worker attaches the authoritative round + proof) ----
    if (path.endsWith("/submit-round") && request.method === "POST") {
      if (!admin && !member) return J({ ok: false, error: "forbidden" }, 403);
      const b = await request.json<any>().catch(() => ({}));
      const st = b.roundState; const roundCode = String(b.roundCode || "");
      if (!st || !roundCode) return J({ ok: false, error: "no_round", message: "That round could not be found." }, 404);
      const actor = admin ? ADM : member.id; // FACSEC8
      const idem = b.idem ? `s:${actor}:${String(b.idem).slice(0, 64)}` : "";
      const hit = await this.idemGet(idem); if (hit) return J({ ...hit.body, replayed: true }, hit.status);
      const fail = async (status: number, body: any) => J({ ok: false, ...body }, status); // refusals are not cached: a retry re-evaluates

      // E: event identity. An explicit event must exist in a season; a date alone must name exactly one week.
      const events = await this.events();
      let ev: LeagueEvent | undefined;
      if (b.eventId) ev = events.find((e) => e.id === b.eventId);
      else {
        const day = String(b.localDate || "");
        const same = eventsOnDate(events, day); // LGSCHED9: an event whose on-time window holds that date (makeup/advance: named explicitly)
        if (same.length > 1) return fail(409, { error: "choose_event", message: "More than one league week is on this date. Submit it from the league's event page.", events: same.map((e) => ({ id: e.id, name: e.name || null, date: e.date })) });
        ev = same[0];
      }
      if (!ev) return fail(404, { error: "no_event", message: "No league event is scheduled for this round's date." });
      const allMembers = await this.members();
      const activePub = this.activePub(allMembers);
      const season = (await this.readySeasons(activePub, events)).find((s) => s.id === ev!.seasonId); if (!season) return fail(404, { error: "no_event", message: "That league week no longer exists." });
      // D + G: one lifecycle policy (admins included) and the optional revision check.
      const lc = lifecycleCheck(ev, "submit"); if (lc) return fail(409, { ...lc, message: admin ? "This week is final. Reopen it before filing results." : "This week has been finalized. Ask the league admin to make changes." });
      // WSF — a commissioner who PLAYS files their own card from the round screen like any golfer (their seat in the
      // round, no week revision to send): the revision is required only for the commissioner's "File a round", which
      // names no seat. A revision that IS sent is always checked.
      const rc = revCheck(ev, b.ifRev, strict && admin && !!b.eventId && !b.asPlayerId); if (rc) return fail(409, rc);
      // E: eligibility (only the admin may knowingly override the date or tee check; recorded in the audit).
      const overrides: EligOverride[] = admin && Array.isArray(b.override) ? b.override.filter((x: any) => x === "date" || x === "tee") : [];
      const why = String(b.reason || "").trim().slice(0, 200);
      const el = checkEligibility(st, ev, meta, overrides, { policy: season.play || null, season, exception: member ? ev.exceptions?.[member.id] || null : null }); // LGSCHED9
      if (!el.ok) return fail(409, { error: el.error, message: el.message });
      // Integrity 3: knowingly filing an ineligible card (date/tee override) or replacing a recorded card is an admin
      // recovery action: it needs a reason, kept in the week's history.
      const wantsReplace = admin && (b.replace === true || (Array.isArray(b.replace) && b.replace.length > 0));
      // WS-LG: the admin may knowingly file an unfinished card or file over another phone's unsynced report (audited).
      // LGCID: any filer may acknowledge a phone whose sync status is unknown ("unverified"); only the admin may use the others.
      const allowedOv = overridesAllowed(!!admin);
      const readyOv: ReadinessOverride[] = Array.isArray(b.override) ? b.override.filter((x: any) => allowedOv.includes(x)) : [];
      if ((el.overridden?.length || wantsReplace) && why.length < 3) return fail(400, { error: "reason_required", message: el.overridden?.length ? "Give a reason for filing this card anyway (it is kept in the week's history)." : "Give a reason for replacing a recorded card (it is kept in the week's history)." });

      // B + C: who is who. Players already associated for THIS round in this week keep their association.
      const taken: Record<string, string> = {};
      for (const bag of [ev.results, ev.pending || {}]) for (const [mid, r] of Object.entries(bag)) if (r.roundCode === roundCode && r.playerId) taken[r.playerId] = mid;
      // The proof is built by the Worker (never the client). An account proof counts only for the member whose
      // verified GS2 account it names.
      let proof = b.proof && b.proof.playerId && (b.proof.method === "player-key" || b.proof.method === "round-host" || b.proof.method === "account") ? { playerId: String(b.proof.playerId), method: b.proof.method } : null;
      if (proof?.method === "account") { const mine = member ? allMembers.find((m) => m.id === member.id) : null; if (!mine?.accountId || b.proof.accountId !== mine.accountId) proof = null; }
      const as = associate({ players: st.players || [], members: activePub, subs: ev.subs || [], me: { admin, memberId: member?.id || null }, asPlayerId: b.asPlayerId ? String(b.asPlayerId) : null, proof, assign: admin && b.assign && typeof b.assign === "object" ? b.assign : null, taken });
      if (!admin && as.selfError) {
        const msg = as.selfError === "ambiguous_self" ? "Two golfers in this round have your name. Open the round, mark which one is you, and submit again."
          : as.selfError === "has_substitute" ? "A substitute is playing for you this week. Ask the league admin to clear the substitute first."
          : as.selfError === "player_taken" ? "That golfer's card in this round already belongs to another league member. Ask the league admin if it's wrong."
          : "Only a golfer in this round or a league admin can submit it.";
        return fail(as.selfError === "not_in_round" ? 403 : 409, { error: as.selfError, message: msg });
      }

      // WS-SV — a card with putts above strokes (unresolved statistics) is not filed: the golfer fixes it on the
      // scorecard first. Structured: the client lists each hole to fix. Strokes alone never block it.
      {
        const bad = svCardIssues(st, as.assocs.map((x) => x.playerId));
        if (bad.length) {
          const nm = (pid: string) => (st.players || []).find((p: any) => p?.id === pid)?.name || "A golfer";
          const first = bad[0];
          return fail(409, { error: "stats_unresolved", cells: bad.map((c) => ({ ...c, name: nm(c.pid) })),
            message: `${nm(first.pid)}: ${first.putts} putts is more than ${first.strokes} strokes on hole ${first.hole}${bad.length > 1 ? ` (and ${bad.length - 1} more)` : ""}. Fix the putts or strokes on the scorecard, then file again.` });
        }
      }
      // WS-LG: server-side readiness of every card being filed (official or awaiting confirmation), read from the
      // round's authoritative record: all holes scored, no unresolved cross-device conflict, and no other phone
      // reporting scores for that golfer that haven't reached the round. The submitting phone's own outbox is only
      // a client-side check; it is never taken as evidence for anyone else. A golfer who isn't ready is not filed.
      // LGCID: plus every phone that joined or scored in the round (st.devices, from GolfRound): a phone that hasn't
      // checked in recently is "unknown", never assumed synced.
      const golfersAll = as.assocs.map((a) => ({ playerId: a.playerId, name: a.playedBy }));
      const devPend = Array.isArray(st.devicePending) ? st.devicePending : [], devs = Array.isArray(st.devices) ? st.devices : [];
      const notReadyAll = cardReadiness(st, golfersAll, devPend, devs, { tz: meta.tz || null });
      const readiness = roundReadiness(st, golfersAll, devPend, devs, { tz: meta.tz || null });
      const overriddenReady: GolferNotReady[] = [], notReady: GolferNotReady[] = [];
      for (const g of notReadyAll) { const o = overrideFor(g.reason); (o && readyOv.includes(o) ? overriddenReady : notReady).push(g); }
      // A reason is required for the admin's overrides; a member's acknowledgement of an unknown phone is recorded as such.
      if (overriddenReady.some((g) => g.reason !== "device_unknown" || admin) && why.length < 3) return fail(400, { error: "reason_required", message: "Give a reason for filing a card that isn't ready (it is kept in the week's history)." });
      const notReadyIds = new Set(notReady.map((g) => g.playerId));
      const offerOv = () => { const can = [...new Set(notReady.map((g) => overrideFor(g.reason)).filter(Boolean))] as ReadinessOverride[]; return can.length && notReady.every((g) => { const o = overrideFor(g.reason); return o && allowedOv.includes(o); }) ? can : null; };
      if (as.assocs.length && as.assocs.every((a) => notReadyIds.has(a.playerId))) {
        const can = offerOv();
        return fail(409, { error: "card_not_ready", message: notReadyMessage(notReady), golfers: notReady.map(({ playerId, name, reason, holes, count, message, lastSeen }) => ({ playerId, name, reason, holes, count, message, lastSeen })),
          readiness, ...(can ? { canOverride: can } : {}) });
      }

      // Lock this week's indexes + flights at its first recorded card (persisted only if something is recorded).
      const cur = weekBasis(season, events, activePub, ev);
      const hadLock = !!ev.lock;
      if (!ev.lock) ev.lock = takeLock(activePub, season, "auto", Date.now(), events, ev);
      const rulesLocked = lockRules(ev, season, actor); // LGSCHED9: the event's rules lock with its first card (advance play included)
      const doubled: string[] = []; // LGSCHED9: round players already counting for another event
      ev.pending = ev.pending || {};
      const recorded: string[] = [], updated: string[] = [], unchanged: string[] = [], pending: string[] = [], kept: string[] = [], incomplete: string[] = [], offdate: string[] = [], assistedCards: string[] = [];
      const aided = playedWithAdvice(st) && season.play?.clubAssist !== true;
      const replace = admin ? (b.replace === true ? true : Array.isArray(b.replace) ? new Set(b.replace.map(String)) : null) : null;
      const now = Date.now(); const auditLater: Omit<AuditEntry, "rev">[] = [];
      for (const a of as.assocs) {
        if (notReadyIds.has(a.playerId)) continue; // WS-LG: reported in notReady, nothing filed for this golfer
        { const other = creditedElsewhere(events, ev.id, roundCode, a.playerId); if (other) { doubled.push(`${a.playedBy} (${other.name || other.date})`); continue; } } // LGSCHED9: never double credit
        const m = activePub.find((x) => x.id === a.memberId)!;
        const sub = a.isSub ? ev.subs.find((s) => s.memberId === a.memberId) : null;
        if (!ev.lock.members[m.id]) ev.lock.members[m.id] = lockedMember(m, cur.flights, cur.hcps); // joined after the lock
        const r = resultFromRound(st, a.playerId, { memberId: a.memberId, playedBy: a.playedBy, isSub: a.isSub, hcpIndex: a.isSub ? (sub?.hcp ?? null) : ev.lock.members[m.id].hcp, eventHoles: ev.holes, event: ev, submittedBy: actor, now,
          hcpSource: m.hcpSource ?? null, subId: a.subId, assoc: a.official ? { method: a.method!, by: actor, at: now, playerId: a.playerId } : undefined });
        if (!r) continue;
        if (el.playedOn) r.playedOn = el.playedOn; if (el.timing) r.timing = el.timing; // LGSCHED9: real play date kept
        // LGSCHED9: an advance / makeup / flexible-day card waits for the commissioner when the league requires approval
        // (the commissioner filing it IS the approval). A correction of an already-official card stays a correction.
        if (el.needsApproval && !admin && !isCorrection(ev.results[a.memberId], roundCode, a)) { a.official = false; a.reason = "offdate"; delete (r as any).assoc; }
        // P13 — a round with club suggestions available never becomes this league's card by itself, not even when the
        // commissioner files it (it may be their own): it waits, marked, for the commissioner's explicit yes.
        if (aided) { r.assisted = true; if (!isCorrection(ev.results[a.memberId], roundCode, a)) { a.official = false; a.reason = "assisted"; delete (r as any).assoc; } }
        const prev = ev.results[a.memberId];
        // An official card already holds this player from THIS round: any later submission of the round is a score
        // correction to that card (association unchanged).
        const correction = isCorrection(prev, roundCode, a);
        if (a.official || correction) {
          const nr: EventResult = correction ? { ...r, assoc: prev!.assoc, submittedAt: prev!.submittedAt } : r;
          if (el.overridden?.length) nr.elig = [...el.overridden];
          { const ov = overriddenReady.find((g) => g.playerId === a.playerId); nr.sync = ov ? (ov.reason === "device_unknown" ? "unverified" : "override") : "confirmed"; } // LGCID
          if (prev && !correction) {
            // G: never silently replace an official card from another round.
            const ok = replace === true || (replace instanceof Set && replace.has(a.memberId));
            if (!ok) { kept.push(a.playedBy); continue; }
            auditLater.push({ at: now, by: actor, op: "result.replace", memberId: a.memberId, roundCode, reason: why, detail: "replaced " + summary(prev) });
          }
          if (prev && correction && sameCard(prev, nr)) { unchanged.push(a.playedBy); if (ev.pending[a.memberId]?.roundCode === roundCode) delete ev.pending[a.memberId]; continue; }
          ev.results[a.memberId] = nr;
          if (ev.pending[a.memberId]) delete ev.pending[a.memberId];
          (prev ? updated : recorded).push(a.playedBy);
          auditLater.push({ at: now, by: actor, op: prev ? (correction ? "result.correct" : "result.replace.apply") : "result.record", memberId: a.memberId, roundCode, detail: `${r.assoc?.method || "correction"} · ${summary(nr)}` });
          if (!r.complete) incomplete.push(a.playedBy);
        } else {
          if (prev) { kept.push(a.playedBy); continue; } // an official card from another round stays; nothing to confirm
          const pp: PendingResult = { ...r, reason: a.reason || "suggested", proposedBy: actor, proposedAt: now };
          { const ov = overriddenReady.find((g) => g.playerId === a.playerId); pp.sync = ov ? (ov.reason === "device_unknown" ? "unverified" : "override") : "confirmed"; } // LGCID
          const old = ev.pending[a.memberId];
          if (pp.reason === "assisted") assistedCards.push(a.playedBy); if (pp.reason === "offdate") offdate.push(a.playedBy); // WSF: waits for the commissioner (not for the golfer)
          if (old && old.roundCode === roundCode && JSON.stringify(old.scores) === JSON.stringify(pp.scores)) { pending.push(a.playedBy); continue; }
          ev.pending[a.memberId] = pp; pending.push(a.playedBy);
          auditLater.push({ at: now, by: actor, op: "result.propose", memberId: a.memberId, roundCode, detail: `${pp.reason} · ${summary(pp)}` });
        }
      }
      const conflicts = as.conflicts.map((c) => c.name);
      if (auditLater.length) {
        if (el.overridden?.length) auditLater.unshift({ at: now, by: actor, op: "eligibility.override", roundCode, reason: why, detail: el.overridden.join(",") });
        const usedReady = overriddenReady.filter((g) => as.assocs.some((a) => a.playerId === g.playerId));
        const usedHard = usedReady.filter((g) => g.reason !== "device_unknown"), usedUnk = usedReady.filter((g) => g.reason === "device_unknown");
        if (usedHard.length) auditLater.unshift({ at: now, by: actor, op: "readiness.override", roundCode, reason: why, detail: usedHard.map((g) => g.message).join(" ").slice(0, 300) });
        // LGCID — filing although a phone's sync status is unknown is recorded (who acknowledged it, which phones, when last seen).
        if (usedUnk.length) auditLater.unshift({ at: now, by: actor, op: "readiness.unverified", roundCode, ...(why ? { reason: why } : {}), detail: (readiness.unknownPhones.length ? readiness.summary + ". " : "") + usedUnk.map((g) => g.name).join(", ").slice(0, 300) });
        for (const e of auditLater) this.touch(ev, e);
        await this.ctx.storage.put("ev:" + ev.id, ev);
      } else { if (!hadLock) ev.lock = null; if (rulesLocked) ev.rulesLock = null; } // LGSCHED9
      const matched = recorded.length + updated.length + unchanged.length;
      const notReadyOut = notReady.map(({ playerId, name, reason, holes, count, message, lastSeen }) => ({ playerId, name, reason, holes, count, message, lastSeen }));
      const canOv = offerOv();
      const unverified = overriddenReady.filter((g) => g.reason === "device_unknown" && as.assocs.some((a) => a.playerId === g.playerId)).map((g) => g.name);
      if (doubled.length && !auditLater.length && !kept.length && !pending.length && !unchanged.length) return fail(409, { error: "double_credit", message: `This round already counts for another event: ${doubled.join(", ")}. A round counts for one event only.`, doubled });
      const body = { ok: true, eventId: ev.id, eventDate: ev.date, eventName: ev.name || null, windowStart: ev.windowStart || ev.date, windowEnd: ev.windowEnd || ev.date, offdate, assisted: assistedCards, rev: ev.rev || 0, matched, doubled, timing: el.timing || null, playedOn: el.playedOn || null, names: [...recorded, ...updated, ...unchanged], recorded, updated, unchanged, pending, kept, conflicts, incomplete, unmatched: as.unmatched,
        notReady: notReadyOut, readiness, unverified, ...(canOv ? { canOverride: canOv } : {}) };
      await this.idemPut(idem, 200, body);
      return J(body);
    }

    // Legacy (pre-season) standings over `lr:` submissions — unchanged shape, but members/admin only (no public roster).
    if (path.endsWith("/standings")) {
      if (!admin && !member) return J({ ok: false, error: "forbidden" }, 403);
      const members = await this.members();
      const agg: Record<string, { id: string; name: string; points: number; rounds: number; sumNet: number }> = {};
      members.forEach((m) => (agg[m.id] = { id: m.id, name: m.name, points: 0, rounds: 0, sumNet: 0 }));
      const map = await this.ctx.storage.list<any>({ prefix: "lr:" });
      const roundList: any[] = [];
      for (const [, lr] of map) {
        roundList.push({ code: lr.code, date: lr.date, n: lr.results.length });
        const ranked = [...lr.results].sort((a, b) => a.netToPar - b.netToPar);
        ranked.forEach((r, i) => { const a = agg[r.memberId]; if (!a) return; a.points += i < LEGACY_POINTS.length ? LEGACY_POINTS[i] : 1; a.rounds += 1; a.sumNet += r.netToPar; });
      }
      const standings = Object.values(agg).filter((a) => a.rounds > 0).map((a) => ({ ...a, avgNet: a.sumNet / a.rounds }))
        .sort((x, y) => y.points - x.points || y.rounds - x.rounds || x.avgNet - y.avgNet);
      roundList.sort((a, b) => b.date - a.date);
      return J({ ok: true, name: meta.name, standings, rounds: roundList, memberCount: members.filter((m) => !m.removedAt).length });
    }

    return new Response("Not found", { status: 404 });
  }
}
