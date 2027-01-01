// [P15-LIVE] Which groups are out on the course RIGHT NOW. One rule, used by the staff board, the counts, the filters,
// the attention list, the leaderboard, the clubhouse display and the overview, so they can never disagree.
//
//   live     has started, has not finished, and something was heard from it in the last LIVE_IDLE_MS
//   waiting  has not started, and is due about now (its tee time, or a round just set up), or its tee time has passed
//            while others in its event are out. Never an alert. The starter's "sent off" ends it, whatever is scored.
//   (absent) everything else: later today, next week, finished, cancelled, ended, deleted, abandoned
//
// A live group nothing was heard from for QUIET_MS stays on the board as "no update for N min": its pace is not known,
// so it is never called slow and never blamed for a queue. PURE: no clock, no fetch, no React.
import { computePace, type PaceGroupIn, type PaceGroupOut, type PaceSettings, type Bottleneck } from "./pace";

const MIN = 60_000;
export const LIVE_IDLE_MS = 3 * 60 * MIN;      // a turn plus a long delay; after this the group is no longer "out now"
export const STAFF_OUT_MS = 6 * 60 * MIN;      // a group staff sent off stays until they see it finish, or this long
export const QUIET_MS = 60 * MIN;              // no score, no location, no sighting for this long: position and pace unknown
export const WAIT_BEFORE_MS = 30 * MIN, WAIT_AFTER_MS = 90 * MIN; // due window around the tee time / set-up time
export const FUTURE_MS = 6 * 60 * MIN;         // a scheduled event this far ahead is not under way, whatever was typed into it
export const NO_STAMP_MS = 8 * 60 * MIN;       // a scored round with no recorded times at all: its own start decides

const last = (s: any) => Math.max(0, ...[s?.hole ? s.at : 0, s?.out, s?.in].map((x) => num(x)));
const num = (x: any) => { const n = Number(x); return Number.isFinite(n) && n > 0 ? n : 0; };
const groupOf = (p: any) => (p?.group != null && p.group !== "" ? String(p.group) : "\u2014");
const OVER_ROUND = new Set(["complete", "cancelled"]), OVER_TOUR = new Set(["cancelled", "finalized", "corrected"]);

/** The event itself is over (or gone): nothing in it is on the course, whatever its cards say. */
export function roundOver(rnd: any): boolean {
  const st = rnd?.state || {};
  if (rnd?.ended || st.retired || st.cancelled || st.ended) return true;
  return OVER_ROUND.has(String(st.tourRoundStatus || "")) || OVER_TOUR.has(String(st.tourStatus || ""));
}
/** Last thing heard from one group: a score, a location, a staff sighting. 0: nothing with a time. */
export function heardAt(rnd: any, group: string, now: number, seenAt = 0): number {
  let a = 0; const see = (t: any) => { const n = num(t); if (n && n <= now + 5000) a = Math.max(a, n); };
  const p = rnd?.progress?.[group];
  if (p) { see(p.first); see(p.upd); for (const h of Object.values<any>(p.h || {})) { see(h?.s); see(h?.c); see(h?.gf); see(h?.gl); } }
  for (const m of rnd?.state?.players || []) if (groupOf(m) === group) see(rnd?.positions?.[m.id]?.ts);
  see(seenAt);
  return a;
}
export type LiveState = "live" | "waiting" | "off";
export function liveState(rnd: any, g: PaceGroupOut, now: number, seenAt = 0): { state: LiveState; quietMin: number | null } {
  const off = { state: "off" as const, quietMin: null };
  if (!rnd || g.status === "done" || roundOver(rnd)) return off;
  const start = num(rnd.startsAt), made = num(rnd.createdAt ?? rnd.state?.createdAt);
  if (start && start - now > FUTURE_MS) return off;
  if (g.status === "notstarted") {
    const h0 = heardAt(rnd, g.groupId, now, seenAt); // a score entered and taken back, a location on the first tee
    if (h0) return now - h0 <= LIVE_IDLE_MS ? { state: "waiting", quietMin: null } : off;
    const due = num(g.teeAt) || start || made;
    return due && now >= due - WAIT_BEFORE_MS && now - due <= WAIT_AFTER_MS ? { state: "waiting", quietMin: null } : off;
  }
  const h = heardAt(rnd, g.groupId, now, seenAt);
  if (!h) { const from = Math.max(start && start <= now ? start : 0, made); return from && now - from <= NO_STAMP_MS ? { state: "live", quietMin: null } : off; }
  if (now - h > LIVE_IDLE_MS && !(g.sentOff && now - g.sentOff <= STAFF_OUT_MS)) return off;
  return { state: "live", quietMin: now - h > QUIET_MS ? Math.round((now - h) / MIN) : null };
}

export type LiveField = { groups: PaceGroupOut[]; bottlenecks: Bottleneck[]; waiting: PaceGroupOut[]; quiet: Record<string, number> };
/** Pace, spacing and queues worked out among the groups that are out, and only them. `roundOf` finds a group's round. */
export function livePace(ins: PaceGroupIn[], roundOf: (key: string) => any, now: number, settings: PaceSettings, seen?: Record<string, any> | null): LiveField {
  const all = computePace(ins, now, settings).groups;
  const quiet: Record<string, number> = {}, live = new Set<string>(), waiting: PaceGroupOut[] = [];
  for (const g of all) {
    const s = liveState(roundOf(g.key), g, now, last(seen?.[g.key]));
    if (s.state === "waiting") waiting.push(g);
    if (s.state !== "live") continue;
    live.add(g.key); if (s.quietMin != null) quiet[g.key] = s.quietMin;
  }
  // No score from a group whose tee time has passed, while the rest of its event is out: it is still listed as not
  // started (nobody knows yet whether it is playing), never dropped and never called slow.
  const outRounds = new Set(all.filter((g) => live.has(g.key)).map((g) => roundOf(g.key)));
  for (const g of all) if (g.status === "notstarted" && !waiting.includes(g) && outRounds.has(roundOf(g.key)) && !roundOver(roundOf(g.key))) {
    const due = num(g.teeAt) || num(roundOf(g.key)?.startsAt); if (due && due <= now && !heardAt(roundOf(g.key), g.groupId, now, last(seen?.[g.key]))) waiting.push(g);
  }
  const heard = computePace(ins.filter((g) => live.has(g.key) && quiet[g.key] == null), now, settings);
  const by = new Map(heard.groups.map((g) => [g.key, g]));
  const groups = all.filter((g) => live.has(g.key)).map((g) => by.get(g.key) || { ...g, status: "unknown" as const, deltaMin: null, finishAt: null, basis: null, ahead: null, blockedByKey: null, rootKey: null, waitingBehind: 0, isCause: false, causeConfidence: "none" as const });
  return { groups, bottlenecks: heard.bottlenecks, waiting, quiet };
}
