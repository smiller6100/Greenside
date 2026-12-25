// WS-LG — server-side card readiness for league filing.
//
// The league files a golfer's card from the round's AUTHORITATIVE record (GolfRound), never from the submitting
// phone. The submitting phone's own outbox is checked in the app, but that says nothing about the OTHER phones in
// the group. So before a card is filed the League DO checks, per golfer being filed:
//   missing_holes   every hole of the round has a recorded score for that golfer on the authoritative card
//   score_conflict  no unresolved cross-device score conflict for that golfer (GolfRound `sconf`)
//   device_pending  no other phone in the round has reported scores for that golfer that haven't reached the
//                   round yet (unsent, refused or in conflict on that phone; see worker/roundSync.ts)
//   device_unknown  [LGCID] every phone that joined or scored in the round, and could have scored for that golfer,
//                   has checked in recently with an empty outbox. A phone that never reported, or whose last report is
//                   older than DEVICE_REPORT_FRESH_MS (or older than its last score), is UNKNOWN, never "clean": the
//                   server can't see an offline phone's outbox, so it doesn't claim one is empty.
// A golfer whose card isn't ready is NOT filed and gets a plain reason. Overrides (each audited in the week history):
//   incomplete  (admin only, reason required)  file an unfinished card; stored incomplete and unranked
//   unsynced    (admin only, reason required)  file although a phone REPORTED unsynced scores for that golfer
//   unverified  (any filer; admin needs a reason)  file a complete card although a phone hasn't checked in; the
//               card is stored with sync "unverified" and the acknowledgement is in the week's history
// A conflict is never overridable: it is resolved on the scorecard.
//
// Three readiness states (shared by the API response and the UI):
//   confirmed  every card complete on the server, no conflict, and every expected phone checked in clean
//   unsynced   a phone reported scores that haven't reached the round (known unsynced operations)
//   unknown    the cards are complete on the server but at least one expected phone's sync status is unknown/stale
// plus the two card states that come first: conflict, incomplete.
//
// Pure: shared by worker/League.ts, the app and the unit tests.

export type NotReadyReason = "missing_holes" | "score_conflict" | "device_pending" | "device_unknown";
export type ReadinessOverride = "incomplete" | "unsynced" | "unverified";
export type ReadinessState = "confirmed" | "unsynced" | "unknown" | "incomplete" | "conflict";
export interface DevicePending { playerId: string; count: number; at: number }
/** A phone the round expects to hear from (joined as a player/host, or scored). Never carries the device id. */
export interface DeviceStatus {
  label: string;                              // "Ben Ross's phone", "the host's phone", "a phone"
  state: "clean" | "pending" | "unknown";
  why?: "never" | "stale" | "after_score";    // unknown: never reported / report older than the TTL / older than its last score
  at: number;                                 // last sync report (0 = never)
  seen: number;                               // last contact of any kind (identify, report, score)
  affects: string[];                          // player ids this phone could have scored for
}
export interface GolferNotReady { playerId: string; name: string; reason: NotReadyReason; holes?: number[]; count?: number; message: string; lastSeen?: number }

/** A clean report counts as current for this long (the app re-reports every 4 minutes while connected). */
export const DEVICE_REPORT_FRESH_MS = 10 * 60 * 1000;

const isStroke = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 30;

// Compact hole list: "17 and 18", "7, 9 and 12", "1-9" for a long run.
export function holeList(holes: number[]): string {
  const h = [...holes].sort((a, b) => a - b);
  if (h.length > 3 && h[h.length - 1] - h[0] === h.length - 1) return `${h[0]}-${h[h.length - 1]}`;
  return h.length <= 1 ? String(h[0] ?? "") : `${h.slice(0, -1).join(", ")} and ${h[h.length - 1]}`;
}

/** "2:14 pm" in the given IANA zone (league tz on the server, the phone's own zone in the app). */
export function clockTime(ms: number, tz?: string | null): string {
  if (!ms) return "";
  try { return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", ...(tz ? { timeZone: tz } : {}) }).format(new Date(ms)).replace(/\s?AM$/, " am").replace(/\s?PM$/, " pm"); }
  catch { const d = new Date(ms); return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`; }
}
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** "1 phone hasn't checked in since 2:14 pm" / "2 phones haven't checked in (last 2:14 pm)" / "...has never checked in". */
export function unknownPhrase(devs: Pick<DeviceStatus, "seen" | "at" | "why" | "label">[], tz?: string | null): string {
  const n = devs.length;
  if (!n) return "";
  const last = Math.max(...devs.map((d) => d.seen || d.at || 0));
  if (n === 1) {
    const d = devs[0];
    const who = d.label && d.label !== "a phone" ? d.label : "1 phone";
    return last ? `${who} hasn't checked in since ${clockTime(last, tz)}` : `${who} has never checked in`;
  }
  return `${n} phones haven't checked in${last ? ` (latest contact ${clockTime(last, tz)})` : ""}`;
}

export function cardReadiness(st: any, golfers: { playerId: string; name: string }[], devicePending: DevicePending[] = [], devices: DeviceStatus[] = [], opts: { tz?: string | null } = {}): GolferNotReady[] {
  const out: GolferNotReady[] = [];
  const course = [...(st?.course || [])].sort((a: any, b: any) => a.num - b.num);
  const conflicts: { playerId: string; hole: number }[] = Array.isArray(st?.conflicts) ? st.conflicts : [];
  for (const g of golfers) {
    const row = (st?.scores || {})[g.playerId] || {};
    const conf = conflicts.filter((c) => c && String(c.playerId) === g.playerId).map((c) => Number(c.hole)).filter((n) => Number.isFinite(n));
    if (conf.length) { out.push({ playerId: g.playerId, name: g.name, reason: "score_conflict", holes: conf, message: `${g.name}: two phones disagree on hole${conf.length === 1 ? "" : "s"} ${holeList(conf)}. Resolve it on the scorecard first.` }); continue; }
    const missing = course.filter((h: any) => !isStroke(row[h.num])).map((h: any) => Number(h.num));
    if (missing.length) { out.push({ playerId: g.playerId, name: g.name, reason: "missing_holes", holes: missing, message: `${g.name}: no score on hole${missing.length === 1 ? "" : "s"} ${holeList(missing)}.` }); continue; }
    const dp = devicePending.filter((d) => d && d.playerId === g.playerId && d.count > 0);
    const n = dp.reduce((s, d) => s + d.count, 0);
    if (n > 0) { out.push({ playerId: g.playerId, name: g.name, reason: "device_pending", count: n, message: `${g.name}: ${n} score${n === 1 ? "" : "s"} on another phone ${n === 1 ? "hasn't" : "haven't"} reached the round yet. Open the round on that phone so ${n === 1 ? "it syncs" : "they sync"}.` }); continue; }
    // LGCID — no report is not a clean report: a phone that could have scored for this golfer and hasn't checked in.
    const unk = devices.filter((d) => d && d.state === "unknown" && Array.isArray(d.affects) && d.affects.includes(g.playerId));
    if (unk.length) {
      const lastSeen = Math.max(...unk.map((d) => d.seen || d.at || 0));
      out.push({ playerId: g.playerId, name: g.name, reason: "device_unknown", count: unk.length, lastSeen, message: `${g.name}: card complete on the server, but ${unknownPhrase(unk, opts.tz)}, so scores still on it can't be ruled out.` });
    }
  }
  return out;
}

// Which override would let a not-ready golfer be filed (null = never: a conflict).
export const overrideFor = (r: NotReadyReason): ReadinessOverride | null => (r === "missing_holes" ? "incomplete" : r === "device_pending" ? "unsynced" : r === "device_unknown" ? "unverified" : null);
/** Overrides a filer may use: the admin all three; a member may only acknowledge an unknown phone. */
export const overridesAllowed = (admin: boolean): ReadinessOverride[] => (admin ? ["incomplete", "unsynced", "unverified"] : ["unverified"]);

export function notReadyMessage(list: GolferNotReady[]): string {
  if (!list.length) return "";
  return `Not filed yet: ${list.map((g) => g.message).join(" ")}`;
}

export interface RoundReadiness {
  state: ReadinessState;
  summary: string;                        // one honest line, e.g. "Cards complete on the server · 1 phone hasn't checked in since 2:14 pm"
  cardsComplete: boolean;                 // every card being considered is complete and conflict-free on the server
  phones: { expected: number; clean: number; pending: number; unknown: number; lastSeen: number };
  unknownPhones: { label: string; why?: string; seen: number; at: number }[];
  golfers: { playerId: string; name: string; state: ReadinessState; reason?: NotReadyReason; message?: string }[];
}

const stateOf = (r?: NotReadyReason): ReadinessState => (r === "score_conflict" ? "conflict" : r === "missing_holes" ? "incomplete" : r === "device_pending" ? "unsynced" : r === "device_unknown" ? "unknown" : "confirmed");
const RANK: ReadinessState[] = ["confirmed", "unknown", "unsynced", "incomplete", "conflict"];

/** Round-level readiness for a set of golfers: worst golfer state, the phone tally and one honest summary line. */
export function roundReadiness(st: any, golfers: { playerId: string; name: string }[], devicePending: DevicePending[] = [], devices: DeviceStatus[] = [], opts: { tz?: string | null } = {}): RoundReadiness {
  const nr = cardReadiness(st, golfers, devicePending, devices, opts);
  const by = new Map(nr.map((g) => [g.playerId, g]));
  const gl = golfers.map((g) => { const x = by.get(g.playerId); return { playerId: g.playerId, name: g.name, state: stateOf(x?.reason), ...(x ? { reason: x.reason, message: x.message } : {}) }; });
  const state = gl.reduce<ReadinessState>((w, g) => (RANK.indexOf(g.state) > RANK.indexOf(w) ? g.state : w), "confirmed");
  const ids = new Set(golfers.map((g) => g.playerId));
  const rel = devices.filter((d) => d && (d.affects || []).some((p) => ids.has(p)));
  const unknown = rel.filter((d) => d.state === "unknown"), pending = rel.filter((d) => d.state === "pending");
  const lastSeen = rel.reduce((m, d) => Math.max(m, d.seen || 0, d.at || 0), 0);
  const cardsComplete = !nr.some((g) => g.reason === "missing_holes" || g.reason === "score_conflict");
  let summary: string;
  if (state === "conflict") summary = "Two phones disagree on a score · resolve it on the scorecard before filing";
  else if (state === "incomplete") { const inc = nr.filter((g) => g.reason === "missing_holes"); summary = `Cards not complete on the server · ${inc.length} golfer${inc.length === 1 ? " has" : "s have"} holes with no score`; }
  else {
    const head = "Cards complete on the server";
    const pn = devicePending.filter((d) => ids.has(d.playerId)).reduce((s, d) => s + (d.count || 0), 0);
    const parts: string[] = [];
    if (pn > 0) parts.push(`${pn} score${pn === 1 ? "" : "s"} on another phone ${pn === 1 ? "hasn't" : "haven't"} reached the round`);
    if (unknown.length) parts.push(unknownPhrase(unknown, opts.tz));
    if (!parts.length) parts.push(rel.length ? `${rel.length === 1 ? "the other phone has" : `all ${rel.length} other phones have`} checked in with nothing unsent${lastSeen ? ` (latest ${clockTime(lastSeen, opts.tz)})` : ""}` : "no other phone has scored in this round");
    summary = `${head} · ${parts.join(" · ")}`;
  }
  return { state, summary, cardsComplete, phones: { expected: rel.length, clean: rel.filter((d) => d.state === "clean").length, pending: pending.length, unknown: unknown.length, lastSeen },
    unknownPhones: unknown.map((d) => ({ label: d.label, why: d.why, seen: d.seen, at: d.at })), golfers: gl };
}
