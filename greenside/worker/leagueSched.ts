// LGSCHED9 — League Durable Object: scheduling, event-specific rules, makeup / advance play. Kept out of League.ts
// (a parallel-editing hotspot); League.ts calls in with one line per hook. Storage stays plain DO keys: the new
// fields live on the existing `seasons` and `ev:<id>` records (additive; older records simply lack them).
//
// Admin ops (POST /api/league/:code/admin, commissioner only — League.ts has already authorized the caller):
//   schedule.preview { seasonId, schedule }          what applying would do (nothing changes)
//   schedule.apply   { seasonId, schedule }          store the schedule and create / move / remove UNPROTECTED events
//   event.cancel     { eventId, cancel, reason? }    cancel / restore an event that holds no cards (audited)
//   event.rules      { eventId, gameId?, gameConfig?, special?, reason?, fromSeason? }
//                    an event's own game + special-event multiplier. Before its first card: a plain edit. After
//                    the rules locked: an audited correction that needs a reason. Finalized: refused (reopen first).
//   play.exception   { eventId, memberId, from, to, reason } | { eventId, memberId, clear: true, reason? }
import { cleanSchedule, generateSlots, planRegeneration, isDate, eventOpen, type ScheduleConfig } from "../src/lib/leagueSchedule.ts";
import { cleanCourse, eventRulesOf, gameFormat, lifecycleCheck, revCheck, localDateIn, validTz, type LeagueEvent, type Season, type EventResult } from "../src/lib/leagueCore.ts";

const J = (d: any, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
const rid = (p: string) => p + Math.random().toString(36).slice(2, 10);
const MAX_MULT = 5;

/** The competition-local "today" (league time zone; UTC when the league predates time zones). */
export function leagueToday(tz: string | null | undefined, now = Date.now()): string {
  const z = tz ? validTz(tz) : null; return (z && localDateIn(now, z)) || new Date(now).toISOString().slice(0, 10);
}

/** season.save: fields an older client doesn't send are carried over instead of being reset. */
export function carrySeasonFields(s: Season, prev: Season | null, raw: any) {
  if (!prev || !raw) return;
  if (!("schedule" in raw)) s.schedule = prev.schedule ?? null;
  if (!("play" in raw) && prev.play) s.play = prev.play;
  if (!("tieRule" in raw) && prev.tieRule) s.tieRule = prev.tieRule;
}

/**
 * season.save: before the season defaults change, every event of that season that has been played (a card or a
 * lock) and has no locked rules yet gets the rules it was being scored by — so editing the season defaults never
 * changes a played week (events played before LGSCHED9 existed are protected the same way, at their first edit).
 */
export async function freezePlayedRules(dobj: any, prev: Season | null, by: string): Promise<number> {
  if (!prev) return 0; let n = 0;
  for (const e of (await dobj.events()) as LeagueEvent[]) {
    if (e.seasonId !== prev.id || e.finalizedAt || e.rulesLock) continue;
    const played = !!e.lock || Object.keys(e.results || {}).length > 0 || Object.keys(e.pending || {}).length > 0;
    if (!played) continue;
    e.rulesLock = { at: Date.now(), by, rules: eventRulesOf(e, prev) };
    dobj.touch(e, { by, op: "rules.lock", detail: "season defaults edited: this played event keeps its rules" });
    await dobj.ctx.storage.put("ev:" + e.id, e); n++;
  }
  return n;
}

/** The rules lock taken with an event's first recorded card (on-time, advance or makeup). */
export function lockRules(ev: LeagueEvent, season: Season, by: string) {
  if (ev.rulesLock || ev.finalizedAt) return false;
  ev.rulesLock = { at: Date.now(), by, rules: eventRulesOf(ev, season) };
  return true;
}

/** Event fields on event.save (window, play mode). Returns an error message, or null. */
export function applyEventSched(ev: LeagueEvent, e: any, prev: LeagueEvent | null, season: Season, hasCards: boolean): string | null {
  const hasW = e && ("windowStart" in e || "windowEnd" in e || "playMode" in e);
  if (hasW) {
    const mode = e.playMode === "window" || e.playMode === "dayFlex" || e.playMode === "day" ? e.playMode : "day";
    let ws = mode === "day" ? ev.date : String(e.windowStart || ev.date), we = mode === "day" ? ev.date : String(e.windowEnd || ev.date);
    if (!isDate(ws) || !isDate(we)) return "Choose the first and last day of the playing window";
    if (we < ws) return "The playing window must end on or after it starts";
    if (ws < season.start || we > season.end) return "The playing window must fall within the season";
    if (mode === "window") ev.date = ws; // a window event's date is its first day
    if (ev.date < ws || ev.date > we) return "The event day must be inside its playing window";
    if (mode === "day") { ws = ev.date; we = ev.date; }
    ev.playMode = mode; ev.windowStart = ws; ev.windowEnd = we;
  } else if (prev && prev.windowStart && (ev.date < prev.windowStart || ev.date > (prev.windowEnd || prev.date))) {
    // An older client moved a windowed event's date outside its window: it becomes a single-date event.
    ev.playMode = "day"; ev.windowStart = ev.date; ev.windowEnd = ev.date;
  }
  if (prev && hasCards && ((prev.windowStart || prev.date) !== (ev.windowStart || ev.date) || (prev.windowEnd || prev.date) !== (ev.windowEnd || ev.date) || (prev.playMode || "day") !== (ev.playMode || "day")))
    return "This event already has cards. Remove them before changing its playing window.";
  if (prev?.seriesKey && (prev.date !== ev.date || prev.windowStart !== ev.windowStart || prev.windowEnd !== ev.windowEnd || prev.holes !== ev.holes || JSON.stringify(prev.course || null) !== JSON.stringify(ev.course || null))) ev.edited = true;
  return null;
}

/** Members only see advance-play results once the event opens (season policy withholdAdvance). */
export function withholdView(events: LeagueEvent[], seasons: Season[], today: string, meId: string | null): LeagueEvent[] {
  return events.map((e) => {
    const s = seasons.find((x) => x.id === e.seasonId);
    if (!s?.play?.withholdAdvance || eventOpen(e, today)) return e;
    const n = Object.keys(e.results || {}).length + Object.keys(e.pending || {}).length; if (!n) return e;
    const mine = meId ? (e.results?.[meId] || e.pending?.[meId]) : null;
    return { ...e, results: {}, pending: {}, withheld: n, ...(mine ? { mineWithheld: { timing: mine.timing || "advance", playedOn: mine.playedOn || null, pending: !!e.pending?.[meId!] } } : {}) } as LeagueEvent;
  });
}

/** A round player already counting for ANOTHER event (official or awaiting approval): no double credit. */
export function creditedElsewhere(events: LeagueEvent[], evId: string, roundCode: string, playerId: string): LeagueEvent | null {
  for (const e of events) {
    if (e.id === evId) continue;
    for (const bag of [e.results || {}, e.pending || {}] as Record<string, EventResult>[]) for (const r of Object.values(bag)) if (r.roundCode === roundCode && r.playerId === playerId) return e;
  }
  return null;
}

/** Admin ops owned by LGSCHED9. Returns null when the op isn't one of them. */
export async function leagueSchedOp(dobj: any, op: string, b: any, x: { meta: any; members: any[]; why: string; strict: boolean; ADM: string }): Promise<Response | { extra: any } | null> {
  const err = (m: string, code?: string, status = 400) => J({ ok: false, error: m, ...(code ? { code } : {}) }, status);
  if (op === "schedule.preview" || op === "schedule.apply") {
    const seasons: Season[] = await dobj.seasons(); const s = seasons.find((z) => z.id === b.seasonId); if (!s) return err("No such season");
    const cfg = cleanSchedule(b.schedule, s); if ("error" in cfg) return err(cfg.error);
    if (cfg.course) cfg.course = cleanCourse(cfg.course);
    const today = leagueToday(x.meta.tz);
    const evs = ((await dobj.events()) as LeagueEvent[]).filter((e) => e.seasonId === s.id);
    const slots = generateSlots(s, cfg as ScheduleConfig);
    const plan = planRegeneration(evs, slots, today);
    const summary = { create: plan.create.length, update: plan.update.length, remove: plan.remove.length, keep: plan.keep.length, covered: plan.covered.length };
    if (op === "schedule.preview") return J({ ok: true, plan, summary, slots });
    // Apply: events created / moved / removed by the generator. Protected events (played, locked, finalized, past,
    // hand-made or hand-edited) are never touched.
    for (const sl of plan.create) {
      const ev: LeagueEvent = { id: rid("e_"), seasonId: s.id, date: sl.date, name: sl.label, holes: (cfg as ScheduleConfig).holes === 9 ? 9 : 18,
        course: (cfg as ScheduleConfig).course || null, subs: [], results: {}, lock: null, finalizedAt: null,
        seriesKey: sl.key, windowStart: sl.windowStart, windowEnd: sl.windowEnd, playMode: (cfg as ScheduleConfig).playMode } as LeagueEvent;
      if (ev.course && ev.course.holeNums.length && ev.course.holeNums.length !== ev.holes) ev.course = null;
      dobj.touch(ev, { by: x.ADM, op: "event.create", detail: `schedule ${sl.key}` });
      await dobj.ctx.storage.put("ev:" + ev.id, ev);
    }
    for (const u of plan.update) {
      const ev: LeagueEvent | undefined = await dobj.ctx.storage.get("ev:" + u.id); if (!ev) continue;
      ev.date = u.slot.date; ev.windowStart = u.slot.windowStart; ev.windowEnd = u.slot.windowEnd; ev.playMode = (cfg as ScheduleConfig).playMode;
      if (!ev.name || /^Week \d+$|^Skipped$/.test(ev.name)) ev.name = u.slot.label;
      dobj.touch(ev, { by: x.ADM, op: "event.save", detail: `schedule moved to ${u.slot.date}` });
      await dobj.ctx.storage.put("ev:" + ev.id, ev);
    }
    for (const r of plan.remove) await dobj.ctx.storage.delete("ev:" + r.id);
    // Renumber generated events' default labels in date order so "Week n" stays true after skips/edits.
    const all = ((await dobj.events()) as LeagueEvent[]).filter((e) => e.seasonId === s.id && e.seriesKey).sort((a, z) => a.date.localeCompare(z.date));
    if ((cfg as ScheduleConfig).frequency !== "monthly") { let n = 0; for (const e of all) { if (e.status === "cancelled") continue; n++; if (e.name && /^Week \d+$/.test(e.name) && e.name !== `Week ${n}` && !e.finalizedAt && !Object.keys(e.results || {}).length) { e.name = `Week ${n}`; await dobj.ctx.storage.put("ev:" + e.id, e); } } }
    s.schedule = cfg as ScheduleConfig; await dobj.ctx.storage.put("seasons", seasons);
    await dobj.leagueAudit({ at: Date.now(), by: x.ADM, op: "schedule.apply", detail: `${s.name}: +${summary.create} moved ${summary.update} removed ${summary.remove} kept ${summary.keep}${summary.covered ? ` covered ${summary.covered}` : ""}` });
    return { extra: { schedule: summary, plan: { keep: plan.keep, remove: plan.remove } } };
  }
  if (op === "event.cancel" || op === "event.rules" || op === "play.exception") {
    const ev: LeagueEvent | undefined = await dobj.ctx.storage.get("ev:" + String(b.eventId || "")); if (!ev) return err("No such event");
    const lc = lifecycleCheck(ev, "event.save"); if (lc) return J({ ok: false, error: lc.message, code: lc.error }, 409);
    const rc = revCheck(ev, b.ifRev, x.strict); if (rc) return J({ ok: false, error: rc.message, code: rc.error, rev: rc.rev }, 409);
    const seasons: Season[] = await dobj.seasons(); const season = seasons.find((z) => z.id === ev.seasonId); if (!season) return err("No such season");
    const cards = Object.keys(ev.results || {}).length + Object.keys(ev.pending || {}).length;
    if (op === "event.cancel") {
      const cancel = b.cancel !== false;
      if (cancel && cards) return err("This event already has cards. Remove them before cancelling it.", "has_results", 409);
      ev.status = cancel ? "cancelled" : null; ev.cancelReason = cancel ? (x.why || undefined) : undefined; if (ev.seriesKey) ev.edited = true;
      dobj.touch(ev, { by: x.ADM, op: cancel ? "event.cancel" : "event.restore", reason: x.why || undefined });
    } else if (op === "event.rules") {
      const gameId = b.gameId == null || b.gameId === "" ? null : String(b.gameId).slice(0, 40);
      if (gameId && !gameFormat(gameId)) return err("That game isn't available for league events yet.", "game_unavailable");
      let special: { label: string; multiplier: number } | null = null;
      if (b.special) {
        const m = Math.round(Number(b.special.multiplier) * 100) / 100;
        if (!(m >= 1 && m <= MAX_MULT)) return err(`A special-event multiplier must be between 1 and ${MAX_MULT}`);
        special = { label: String(b.special.label || "Special event").trim().slice(0, 40) || "Special event", multiplier: m };
      }
      const gameConfig = b.gameConfig && typeof b.gameConfig === "object" ? JSON.parse(JSON.stringify(b.gameConfig)) : null;
      if (ev.rulesLock) {
        // Correction to a played event's locked rules: reasoned + audited, and re-derived through the same function.
        if (x.why.length < 3) return J({ ok: false, error: "This event has been played, so its rules are locked. Give a reason for correcting them (it is kept in the event's history).", code: "reason_required" }, 400);
        const before = ev.rulesLock.rules;
        const next = { ...ev, gameId, gameConfig, special, rulesLock: null } as LeagueEvent;
        const fresh = eventRulesOf(next, season);
        ev.rulesLock = { at: Date.now(), by: x.ADM, rules: b.fromSeason ? fresh : { ...before, format: fresh.format, gameId: fresh.gameId, gameConfig: fresh.gameConfig, multiplier: fresh.multiplier } };
        ev.gameId = gameId; ev.gameConfig = gameConfig; ev.special = special;
        dobj.touch(ev, { by: x.ADM, op: "rules.correct", reason: x.why, detail: `${before.gameId || before.format} x${before.multiplier || 1} -> ${ev.rulesLock.rules.gameId || ev.rulesLock.rules.format} x${ev.rulesLock.rules.multiplier || 1}${b.fromSeason ? " (season defaults re-applied)" : ""}` });
      } else {
        ev.gameId = gameId; ev.gameConfig = gameConfig; ev.special = special; if (ev.seriesKey) ev.edited = true;
        dobj.touch(ev, { by: x.ADM, op: "event.rules", detail: `${gameId || "season default"}${special ? ` x${special.multiplier} ${special.label}` : ""}` });
      }
    } else {
      const mid = String(b.memberId || ""); if (!x.members.some((m) => m.id === mid && !m.removedAt)) return err("Choose a golfer on the roster");
      ev.exceptions = { ...(ev.exceptions || {}) };
      if (b.clear) { delete ev.exceptions[mid]; dobj.touch(ev, { by: x.ADM, op: "play.exception.clear", memberId: mid, reason: x.why || undefined }); }
      else {
        const from = String(b.from || ""), to = String(b.to || "");
        if (!isDate(from) || !isDate(to) || to < from) return err("Choose the dates this golfer may play");
        if (from < season.start || to > season.end) return err("Those dates must be inside the season");
        if (x.why.length < 3) return J({ ok: false, error: "Give a reason for this golfer's exception (it is kept in the event's history).", code: "reason_required" }, 400);
        ev.exceptions[mid] = { from, to, by: x.ADM, at: Date.now(), reason: x.why };
        dobj.touch(ev, { by: x.ADM, op: "play.exception", memberId: mid, reason: x.why, detail: `${from}..${to}` });
      }
    }
    await dobj.ctx.storage.put("ev:" + ev.id, ev);
    return { extra: {} };
  }
  return null;
}
