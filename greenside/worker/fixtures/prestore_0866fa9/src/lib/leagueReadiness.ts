// WS-LG — server-side card readiness for league filing.
//
// The league files a golfer's card from the round's AUTHORITATIVE record (GolfRound), never from the submitting
// phone. The submitting phone's own outbox is checked in the app, but that says nothing about the OTHER phones in
// the group. So before a card is filed the League DO checks, per golfer being filed:
//   missing_holes   every hole of the round has a recorded score for that golfer on the authoritative card
//   score_conflict  no unresolved cross-device score conflict for that golfer (GolfRound `sconf`)
//   device_pending  no other phone in the round has reported scores for that golfer that haven't reached the
//                   round yet (unsent, refused or in conflict on that phone; see worker/roundSync.ts)
// A golfer whose card isn't ready is NOT filed and gets a plain reason. Only a league admin may knowingly file an
// unfinished card ("incomplete") or file despite another phone's report ("unsynced"), with a reason that is kept in
// the week's history. A conflict is never overridable: it is resolved on the scorecard.
//
// Pure: shared by worker/League.ts and the unit test.

export type NotReadyReason = "missing_holes" | "score_conflict" | "device_pending";
export type ReadinessOverride = "incomplete" | "unsynced";
export interface DevicePending { playerId: string; count: number; at: number }
export interface GolferNotReady { playerId: string; name: string; reason: NotReadyReason; holes?: number[]; count?: number; message: string }

const isStroke = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 30;

// Compact hole list: "17 and 18", "7, 9 and 12", "1-9" for a long run.
export function holeList(holes: number[]): string {
  const h = [...holes].sort((a, b) => a - b);
  if (h.length > 3 && h[h.length - 1] - h[0] === h.length - 1) return `${h[0]}-${h[h.length - 1]}`;
  return h.length <= 1 ? String(h[0] ?? "") : `${h.slice(0, -1).join(", ")} and ${h[h.length - 1]}`;
}

export function cardReadiness(st: any, golfers: { playerId: string; name: string }[], devicePending: DevicePending[] = []): GolferNotReady[] {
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
    if (n > 0) out.push({ playerId: g.playerId, name: g.name, reason: "device_pending", count: n, message: `${g.name}: ${n} score${n === 1 ? "" : "s"} on another phone ${n === 1 ? "hasn't" : "haven't"} reached the round yet. Open the round on that phone so ${n === 1 ? "it syncs" : "they sync"}.` });
  }
  return out;
}

// Which admin override would let a not-ready golfer be filed (null = never: a conflict).
export const overrideFor = (r: NotReadyReason): ReadinessOverride | null => (r === "missing_holes" ? "incomplete" : r === "device_pending" ? "unsynced" : null);

export function notReadyMessage(list: GolferNotReady[]): string {
  if (!list.length) return "";
  return `Not filed yet: ${list.map((g) => g.message).join(" ")}`;
}
