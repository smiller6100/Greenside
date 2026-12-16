/// <reference types="@cloudflare/workers-types" />
import {
  cleanSeason, cleanHcp, cleanCourse, normName, DATE_RE, resultFromRound, matchPlayers, assignFlights,
  eventLeaderboard, seasonStandings, takeLock, lockedMember, rescoreResult, seedFlights, reflightAll, weekBasis, seasonIndexes, flightBasisOf, type Season, type Member, type LeagueEvent, type EventSub,
} from "../src/lib/leagueCore.ts";

// One Durable Object per league (keyed by a league code). P4 phase 1: seasons -> weekly events -> results,
// roster with handicaps + flights, event substitutes, weekly leaderboards and season standings.
//
// Storage (DO key-value storage only — no schema, no migration):
//   meta                { name, code, env, created, adminSecret }
//   members             Member[] (+ private `token` per member; never returned)
//   seasons             Season[]
//   ev:<eventId>        LeagueEvent (incl. results)
//   lr:<roundCode>      legacy pre-season round submissions (kept readable via /standings)
//
// Permissions (validated HERE, the authoritative object):
//   admin  = x-league-admin header equals meta.adminSecret          -> may edit anything
//   member = x-league-token header equals a member's private token  -> may view; may submit a round only when
//            they are a PLAYER in it (their roster name / account matches a player in the round's own state)
//   public = league code only                                       -> /info (name + member count) and /join
// Results are never client-supplied: the Worker fetches the round's authoritative state from its GolfRound DO
// and this object computes the result through the shared golf.ts engine (leagueCore.resultFromRound).
//
// Event locks (leagueCore EventLock): the first recorded result snapshots every member's index + flight onto the
// event; that week is computed from the snapshot from then on. Admin ops: event.relock (re-snapshot from the
// current roster and re-score the week; refused once finalized), event.finalize (freeze), event.reopen.
//
// Handicaps & flights (season options, leagueCore): hcpBasis "day" (default) | "season"; flightBasis "fixed"
// (default) | "weekly". Fixed flights by handicap live on the season as `flightOf` (additive field): set from each
// member's flight from the season's first locked week (seasons saved before this option existed included), or
// for a later joiner from their index — see readySeasons; re-drawn by season.reflight or a flight set-up change
// (season.save). The admin moves one golfer with member.save { seasonId, flight }.

const LEGACY_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
const rid = (p: string) => p + Math.random().toString(36).slice(2, 10);
const tok = () => crypto.randomUUID().replace(/-/g, "");
const eq = (a: string, b: string) => { if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const J = (d: any, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });

export class League implements DurableObject {
  ctx: DurableObjectState;
  env: any;
  constructor(ctx: DurableObjectState, env: any) { this.ctx = ctx; this.env = env; }

  async members(): Promise<any[]> { return (await this.ctx.storage.get<any[]>("members")) || []; }
  async seasons(): Promise<Season[]> { return (await this.ctx.storage.get<Season[]>("seasons")) || []; }
  async events(): Promise<LeagueEvent[]> { const m = await this.ctx.storage.list<LeagueEvent>({ prefix: "ev:" }); return [...m.values()]; }

  async role(request: Request, meta: any): Promise<{ admin: boolean; member: any | null }> {
    const a = request.headers.get("x-league-admin") || "", t = request.headers.get("x-league-token") || "";
    const admin = !!meta.adminSecret && eq(a, meta.adminSecret);
    let member = null;
    if (t) member = (await this.members()).find((m) => m.token && eq(t, m.token)) || null;
    return { admin, member };
  }

  publicMember(m: any) { return { id: m.id, name: m.name, hcp: m.hcp ?? null, hcpSource: m.hcpSource ?? null, flight: m.flight ?? null, joined: m.joined, linked: !!m.token }; }

  // Seasons with every member holding a fixed flight (persisted when a member was newly flighted).
  async readySeasons(pub: Member[], events: LeagueEvent[]): Promise<Season[]> {
    const seasons = await this.seasons(); let changed = false;
    for (const s of seasons) { const f = seedFlights(s, pub, events); if (f) { s.flightOf = f; changed = true; } }
    if (changed) await this.ctx.storage.put("seasons", seasons);
    return seasons;
  }

  async fullState(meta: any, admin: boolean, member: any | null) {
    const members = await this.members(); const pub: Member[] = members.map((m) => this.publicMember(m));
    const events = (await this.events()).sort((a, b) => a.date.localeCompare(b.date));
    const seasons = await this.readySeasons(pub, events);
    const computed: Record<string, any> = {};
    for (const s of seasons) {
      const flights = assignFlights(pub, s, seasonIndexes(s, events, pub));
      const evs = events.filter((e) => e.seasonId === s.id);
      const boards: Record<string, any> = {};
      evs.forEach((e) => (boards[e.id] = eventLeaderboard(e, s, pub, flights)));
      computed[s.id] = { flights, standings: seasonStandings(s, evs, pub, flights), boards };
    }
    return { ok: true, role: admin ? "admin" : "member", me: member?.id || null, league: { name: meta.name, code: meta.code, env: meta.env || "prod" }, members: pub, seasons, events, computed };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url); const path = url.pathname;

    if (path.endsWith("/create") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const meta = await this.ctx.storage.get<any>("meta");
      if (!meta) await this.ctx.storage.put("meta", { name: String(b.name || "League").slice(0, 60), code: b.code, env: b.env === "test" ? "test" : "prod", created: Date.now(), adminSecret: String(b.adminSecret || "") });
      return J({ ok: true });
    }

    const meta = await this.ctx.storage.get<any>("meta");
    if (!meta) return new Response("No league", { status: 404 });

    if (path.endsWith("/info")) {
      const members = await this.members();
      const map = await this.ctx.storage.list<any>({ prefix: "lr:" });
      return J({ ok: true, name: meta.name, memberCount: members.length, members: members.map((m) => ({ id: m.id, name: m.name })), rounds: [...map].length });
    }

    // Join by code. A verified account (the Worker passes `accountId` only after checking the account's secret)
    // re-attaches to its member. A roster entry the admin created (no device yet) is claimed by name, once.
    if (path.endsWith("/join") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 40); if (!name) return J({ ok: false, error: "name_required" }, 400);
      const members = await this.members();
      const hcp = cleanHcp(b.hcp);
      if (b.accountId) {
        const ex = members.find((m) => m.accountId && m.accountId === b.accountId);
        if (ex) { if (!ex.token) ex.token = tok(); await this.ctx.storage.put("members", members); return J({ ok: true, memberId: ex.id, memberToken: ex.token, name: ex.name }); }
      }
      const same = members.find((m) => normName(m.name) === normName(name));
      if (same) {
        if (same.token) return J({ ok: false, error: "name_taken" }, 409);
        same.token = tok(); if (b.accountId) same.accountId = b.accountId;
        if (same.hcp == null && hcp != null) { same.hcp = hcp; same.hcpSource = "gs2"; }
        await this.ctx.storage.put("members", members);
        return J({ ok: true, memberId: same.id, memberToken: same.token, name: same.name });
      }
      const m = { id: rid("m_"), name, accountId: b.accountId || null, hcp, hcpSource: hcp != null ? "gs2" : null, flight: null, joined: Date.now(), token: tok() };
      members.push(m); await this.ctx.storage.put("members", members);
      return J({ ok: true, memberId: m.id, memberToken: m.token, name: m.name });
    }

    const { admin, member } = await this.role(request, meta);

    if (path.endsWith("/state") && request.method === "GET") {
      if (!admin && !member) return J({ ok: false, error: "forbidden" }, 403);
      return J(await this.fullState(meta, admin, member));
    }

    // ---- admin edits ----
    if (path.endsWith("/admin") && request.method === "POST") {
      if (!admin) return J({ ok: false, error: "forbidden" }, 403);
      const b = await request.json<any>().catch(() => ({}));
      const err = (m: string) => J({ ok: false, error: m }, 400);
      const op = String(b.op || "");
      const members = await this.members();
      if (op === "season.save") {
        const seasons = await this.seasons();
        const id = b.season?.id && seasons.some((s) => s.id === b.season.id) ? b.season.id : rid("s_");
        const s = cleanSeason(b.season, id); if ("error" in s) return err(s.error);
        const i = seasons.findIndex((x) => x.id === id); const prev = i >= 0 ? seasons[i] : null;
        // Fixed flights by handicap: the season keeps the flights it has unless the flight set-up changes. A change
        // re-flights everyone from current indexes once a week is locked (before that, flights follow each index).
        const sameFlights = prev && prev.flightMode === s.flightMode && flightBasisOf(prev) === flightBasisOf(s) && JSON.stringify(prev.bands) === JSON.stringify(s.bands);
        if (s.flightMode === "bands" && flightBasisOf(s) === "fixed") {
          const evs = await this.events();
          if (sameFlights) { if (prev!.flightOf) s.flightOf = prev!.flightOf; }
          else if (evs.some((e) => e.seasonId === id && e.lock)) s.flightOf = reflightAll(s, members.map((m) => this.publicMember(m)), evs);
        }
        if (prev) seasons[i] = { ...s, createdAt: prev.createdAt }; else seasons.push(s);
        await this.ctx.storage.put("seasons", seasons);
      } else if (op === "season.reflight") {
        const seasons = await this.seasons(); const s = seasons.find((x) => x.id === b.seasonId); if (!s) return err("No such season");
        if (s.flightMode !== "bands" || flightBasisOf(s) !== "fixed") return err("Only fixed flights by handicap can be re-flighted");
        s.flightOf = reflightAll(s, members.map((m) => this.publicMember(m)), await this.events());
        await this.ctx.storage.put("seasons", seasons);
      } else if (op === "season.delete") {
        const seasons = (await this.seasons()).filter((s) => s.id !== b.seasonId);
        for (const e of await this.events()) if (e.seasonId === b.seasonId) await this.ctx.storage.delete("ev:" + e.id);
        await this.ctx.storage.put("seasons", seasons);
      } else if (op === "event.save") {
        const e = b.event || {}; const seasons = await this.seasons();
        const season = seasons.find((s) => s.id === e.seasonId); if (!season) return err("Choose a season");
        const date = String(e.date || ""); if (!DATE_RE.test(date)) return err("Event date is required");
        if (date < season.start || date > season.end) return err("The event date must fall within the season");
        const holes = Number(e.holes) === 9 ? 9 : 18;
        const course = cleanCourse(e.course);
        if (course && course.holeNums.length && course.holeNums.length !== holes) return err(`That layout has ${course.holeNums.length} holes; the event is ${holes} holes`);
        const prev = e.id ? await this.ctx.storage.get<LeagueEvent>("ev:" + e.id) : null;
        const ev: LeagueEvent = { id: prev?.id || rid("e_"), seasonId: season.id, date, name: String(e.name || "").slice(0, 60) || undefined, holes, course, subs: prev?.subs || [], results: prev?.results || {}, lock: prev?.lock || null, finalizedAt: prev?.finalizedAt || null };
        await this.ctx.storage.put("ev:" + ev.id, ev);
      } else if (op === "event.delete") {
        await this.ctx.storage.delete("ev:" + String(b.eventId || ""));
      } else if (op === "member.save") {
        const mm = b.member || {}; const name = String(mm.name || "").trim().replace(/\s+/g, " ").slice(0, 40); if (!name) return err("Member name is required");
        const ex = mm.id ? members.find((m) => m.id === mm.id) : null;
        if (members.some((m) => m !== ex && normName(m.name) === normName(name))) return err(`${name} is already on the roster`);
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
        await this.ctx.storage.put("members", members.filter((m) => m.id !== b.memberId));
      } else if (op === "event.relock" || op === "event.finalize" || op === "event.reopen") {
        const ev = await this.ctx.storage.get<LeagueEvent>("ev:" + String(b.eventId || "")); if (!ev) return err("No such event");
        const pub: Member[] = members.map((m) => this.publicMember(m)); const events = await this.events();
        const season = (await this.readySeasons(pub, events)).find((s) => s.id === ev.seasonId); if (!season) return err("No such event");
        if (op === "event.relock") {
          if (ev.finalizedAt) return err("This week is finalized. Reopen it before re-locking.");
          const prevLock = ev.lock?.members || {};
          const lock = takeLock(pub, season, "admin", Date.now(), events, ev);
          // A member removed from the roster keeps their locked entry while they still hold a result this week.
          for (const id of Object.keys(ev.results)) if (!lock.members[id] && prevLock[id]) lock.members[id] = prevLock[id];
          ev.lock = lock;
          for (const [id, r] of Object.entries(ev.results)) {
            if (r.isSub || !lock.members[id]) continue;   // a substitute plays off the event's own sub index
            const nr = rescoreResult(r, lock.members[id].hcp, ev); if (nr) ev.results[id] = nr;
          }
        } else if (op === "event.finalize") {
          if (!ev.lock) ev.lock = takeLock(pub, season, "admin", Date.now(), events, ev);
          ev.finalizedAt = Date.now();
        } else ev.finalizedAt = null;
        await this.ctx.storage.put("ev:" + ev.id, ev);
      } else if (op === "sub.set" || op === "sub.clear" || op === "result.remove") {
        const ev = await this.ctx.storage.get<LeagueEvent>("ev:" + String(b.eventId || "")); if (!ev) return err("No such event");
        if (op === "sub.set") {
          const m = members.find((x) => x.id === b.memberId); if (!m) return err("Choose the member being replaced");
          const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 40); if (!name) return err("Substitute name is required");
          if (members.some((x) => normName(x.name) === normName(name))) return err(`${name} is a league member — a substitute must be someone outside the roster`);
          if (ev.subs.some((s) => s.memberId !== m.id && normName(s.name) === normName(name))) return err(`${name} is already substituting this week`);
          const sub: EventSub = { memberId: m.id, name, hcp: cleanHcp(b.hcp) };
          ev.subs = [...ev.subs.filter((s) => s.memberId !== m.id), sub];
        } else if (op === "sub.clear") {
          ev.subs = ev.subs.filter((s) => s.memberId !== b.memberId);
          if (ev.results[b.memberId]?.isSub) delete ev.results[b.memberId];
        } else delete ev.results[String(b.memberId || "")];
        await this.ctx.storage.put("ev:" + ev.id, ev);
      } else if (op === "league.rename") {
        const name = String(b.name || "").trim().slice(0, 60); if (!name) return err("League name is required");
        meta.name = name; await this.ctx.storage.put("meta", meta);
      } else return err("Unknown action");
      return J(await this.fullState(meta, true, member));
    }

    // ---- submit a round as event results (member or admin; the Worker attaches the authoritative round) ----
    if (path.endsWith("/submit-round") && request.method === "POST") {
      if (!admin && !member) return J({ ok: false, error: "forbidden" }, 403);
      const b = await request.json<any>().catch(() => ({}));
      const st = b.roundState; const roundCode = String(b.roundCode || "");
      if (!st || !roundCode) return J({ ok: false, error: "no_round", message: "That round could not be found." }, 404);
      if ((st.env === "test" ? "test" : "prod") !== (meta.env || "prod")) return J({ ok: false, error: "env_mismatch", message: "Test rounds can't be submitted to this league." }, 409);
      // Only a golfer IN this round (verified from the round's own players) or the league admin may submit it.
      if (!admin) {
        const inRound = (st.players || []).some((p: any) => normName(p?.name) === normName(member.name) || (!!member.accountId && !!p?.accountId && p.accountId === member.accountId));
        if (!inRound) return J({ ok: false, error: "not_in_round", message: "Only a golfer in this round or a league admin can submit it." }, 403);
      }
      const events = await this.events();
      let ev: LeagueEvent | undefined;
      if (b.eventId) ev = events.find((e) => e.id === b.eventId);
      else {
        const day = String(b.localDate || "");
        ev = events.filter((e) => e.date === day).sort((a, c) => a.id.localeCompare(c.id))[0];
      }
      if (!ev) return J({ ok: false, error: "no_event", message: "No league event is scheduled for this round's date." }, 404);
      const pubMembers: Member[] = (await this.members()).map((m) => this.publicMember(m));
      const season = (await this.readySeasons(pubMembers, events)).find((s) => s.id === ev!.seasonId); if (!season) return J({ ok: false, error: "no_event" }, 404);
      if (ev.finalizedAt && !admin) return J({ ok: false, error: "finalized", message: "This week has been finalized. Ask the league admin to make changes." }, 409);
      // The round must have been played around the event day (a stale or future round can't fill a week).
      const evNoon = Date.parse(ev.date + "T12:00:00Z");
      if (!admin && Number.isFinite(st.createdAt) && Math.abs(st.createdAt - evNoon) > 36 * 3600000) return J({ ok: false, error: "date_mismatch", message: "This round wasn't played on the event date." }, 409);
      const matches = matchPlayers(st.players || [], pubMembers, ev.subs || []);
      // Lock this week's indexes + flights at its first recorded result (persisted only if a result is recorded).
      const cur = weekBasis(season, events, pubMembers, ev);
      if (!ev.lock) ev.lock = takeLock(pubMembers, season, "auto", Date.now(), events, ev);
      const results: string[] = []; const kept: string[] = []; const incomplete: string[] = [];
      for (const mt of matches) {
        const prev = ev.results[mt.memberId];
        // A member's result is replaced only by the same round (re-submission after a correction) or by an admin.
        if (prev && prev.roundCode !== roundCode && !admin) { kept.push(mt.playedBy); continue; }
        const m = pubMembers.find((x) => x.id === mt.memberId)!;
        const sub = mt.isSub ? ev.subs.find((s) => s.memberId === mt.memberId) : null;
        if (!ev.lock.members[m.id]) ev.lock.members[m.id] = lockedMember(m, cur.flights, cur.hcps); // joined after the lock
        const r = resultFromRound(st, mt.playerId, { memberId: mt.memberId, playedBy: mt.playedBy, isSub: mt.isSub, hcpIndex: mt.isSub ? (sub?.hcp ?? null) : ev.lock.members[m.id].hcp, eventHoles: ev.holes, event: ev, submittedBy: admin ? "admin" : member?.id });
        if (!r) continue;
        ev.results[mt.memberId] = r; results.push(mt.playedBy); if (!r.complete) incomplete.push(mt.playedBy);
      }
      if (results.length) await this.ctx.storage.put("ev:" + ev.id, ev);
      const unmatched = (st.players || []).filter((p: any) => !matches.some((x) => x.playerId === p.id)).map((p: any) => p.name);
      return J({ ok: true, eventId: ev.id, eventDate: ev.date, matched: results.length, names: results, kept, incomplete, unmatched });
    }

    // Legacy (pre-season) standings over `lr:` submissions — unchanged shape for older clients.
    if (path.endsWith("/standings")) {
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
      return J({ ok: true, name: meta.name, standings, rounds: roundList, memberCount: members.length });
    }

    return new Response("Not found", { status: 404 });
  }
}
