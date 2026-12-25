// Side-game picks on a round: the wolf's partner, the three Bingo Bango Bongo winners, and presses (Sixes, Nassau).
// One pick is one KEY holding one VALUE:
//   wolf   pick:w:<hole>            the partner's player id, "lone", or null (no pick)
//   bbb    pick:b:<hole>:<award>    the winner's player id, or null
//   press  pick:p:<game>:<hole>     true (a press starts on this hole) or false
// A client states the value it WANTS for a key ("press on Nassau hole 5 = on"). Saying it twice changes nothing, so a
// duplicate delivery, a replay after a lost acknowledgement and two golfers asking for the same thing all end in the
// same state. The old messages (wolfPick / bbbPick with a value, and `press`, which flips whatever is stored) are
// still accepted from phones running an earlier build and go through the same rules.
// Stored shape is unchanged (state.wolf, state.bbb, state.presses), so rounds already stored read as before.
// Pure: no storage, no sockets.

export type PickRef = { t: "wolf"; hole: number } | { t: "bbb"; hole: number; which: "bingo" | "bango" | "bongo" } | { t: "press"; hole: number; game: "sixes" | "nassau" };

const BBB = new Set(["bingo", "bango", "bongo"]);
const holeOk = (h: any) => Number.isInteger(h) && h >= 1 && h <= 18;

/** The pick a message names, or null when it names none. */
export function pickRefOf(o: any): PickRef | null {
  if (!o || typeof o !== "object") return null;
  const hole = Number(o.hole); if (!holeOk(hole)) return null;
  const t = String(o.t ?? o.pick ?? "");
  if (t === "wolf") return { t: "wolf", hole };
  if (t === "bbb") return BBB.has(String(o.which)) ? { t: "bbb", hole, which: o.which } : null;
  if (t === "press") return o.game === "sixes" || o.game === "nassau" ? { t: "press", hole, game: o.game } : null;
  return null;
}

export function pickKey(r: PickRef): string {
  return r.t === "wolf" ? `pick:w:${r.hole}` : r.t === "bbb" ? `pick:b:${r.hole}:${r.which}` : `pick:p:${r.game}:${r.hole}`;
}

/** The value the round holds for a pick (null / false when it holds none). */
export function pickRead(state: any, r: PickRef): string | boolean | null {
  if (r.t === "wolf") return (state?.wolf || {})[r.hole] ?? null;
  if (r.t === "bbb") return ((state?.bbb || {})[r.hole] || {})[r.which] ?? null;
  const arr = (state?.presses || {})[r.game];
  return Array.isArray(arr) && arr.includes(r.hole);
}

/** The holes one press bet covers: a Sixes press lives inside its six-hole match, a Nassau press inside its nine. */
export function pressSegment(game: "sixes" | "nassau", hole: number): [number, number] {
  if (game === "sixes") { const lo = Math.floor((hole - 1) / 6) * 6 + 1; return [lo, lo + 5]; }
  return hole <= 9 ? [1, 9] : [10, 18];
}

/** Is `value` a value this pick can take at all (type and shape)? */
export function pickValueOk(r: PickRef, value: any): boolean {
  if (r.t === "press") return typeof value === "boolean";
  return value === null || (typeof value === "string" && value.length > 0 && value.length <= 64);
}

/** Why the round cannot take this value now ("" when it can). The value's type is already checked. */
export function pickRefusal(state: any, r: PickRef, value: any): string {
  const has = (id: string) => Array.isArray(state?.players) && state.players.some((p: any) => p && p.id === id);
  if (r.t === "wolf") return value === null || value === "lone" || has(value) ? "" : "no-player";
  if (r.t === "bbb") return value === null || has(value) ? "" : "no-player";
  if (value === true) {
    const arr: number[] = ((state?.presses || {})[r.game] || []) as number[];
    const [lo, hi] = pressSegment(r.game, r.hole);
    if (arr.some((h) => h !== r.hole && h >= lo && h <= hi)) return "press-live";   // one press at a time in a match
  }
  return "";
}

/** Write the value into the state (mutates `state`). */
export function pickSet(state: any, r: PickRef, value: any): void {
  if (r.t === "wolf") { state.wolf = state.wolf || {}; if (value === null) delete state.wolf[r.hole]; else state.wolf[r.hole] = value; return; }
  if (r.t === "bbb") { state.bbb = state.bbb || {}; const cur = state.bbb[r.hole] = state.bbb[r.hole] || {}; if (value === null) delete cur[r.which]; else cur[r.which] = value; return; }
  state.presses = state.presses || {};
  const arr: number[] = (Array.isArray(state.presses[r.game]) ? state.presses[r.game] : []).filter((h: number) => h !== r.hole);
  if (value) arr.push(r.hole);
  state.presses[r.game] = arr;
}

export type PickMeta = { rev: number; scorer: string; seq: number; hw?: Record<string, number> };

// One phone's requests for one pick carry a rising sequence number. They normally arrive in that order, but a request
// still in flight on a dropped connection can arrive AFTER a newer one sent on the next connection. The round
// therefore remembers, per pick and per sender, the highest sequence it has decided (`hw`), and a request below it is
// stale: the golfer has already asked for something newer, which is what must stand. (Without this, "off" answered as
// "already off" left no trace, and the older "on" arriving late was applied.) Kept for the last few senders only.
const HW_MAX = 12;
export function pickStale(meta: PickMeta, sender: string, seq: number): boolean {
  const hw = meta.hw ? meta.hw[sender] : undefined;
  return typeof hw === "number" && seq < hw;
}
export function pickNote(meta: PickMeta, sender: string, seq: number): Record<string, number> {
  const hw: Record<string, number> = { ...(meta.hw || {}) };
  const prev = hw[sender]; delete hw[sender];
  hw[sender] = typeof prev === "number" ? Math.max(prev, seq) : seq;   // re-inserted last: most recent sender
  const keys = Object.keys(hw);
  for (let i = 0; i < keys.length - HW_MAX; i++) delete hw[keys[i]];
  return hw;
}
export type PickDecision = "same" | "apply" | "superseded";
/**
 * What to do with "set this pick to `value`", decided by the round alone:
 *  - the round already holds that value: nothing to change (a repeat, or two golfers who asked for the same thing);
 *  - the request was made against the pick as it stands now (basis = its revision): apply;
 *  - the pick has changed since, but the last change was this same author's and this request is their newer one: apply
 *    (rapid on / off / on from one phone, or a replay whose acknowledgement was lost);
 *  - otherwise someone else changed it after this request was made: superseded, the stored value stands.
 * `basis` null means an old client that carries none: it is taken as made against the current pick.
 */
export function pickDecide(current: any, value: any, meta: PickMeta, author: string, seq: number, basis: number | null): PickDecision {
  if ((current ?? null) === (value ?? null)) return "same";
  if (basis === null || basis === meta.rev) return "apply";
  if (basis < meta.rev && author === meta.scorer && seq > meta.seq) return "apply";
  return "superseded";
}

// ---- the old `press` message (phones on an earlier build) ----
// It names no value: it asks for the opposite of what that phone was SHOWING when it was tapped, and the phone sends it
// once, straight away (it never stored or replayed one). So it can only be applied when the phone can have seen the
// press as it stands now. If ANOTHER phone changed the press less than FLIP_UNSEEN_MS ago (time for that change to
// cross a weak connection and for a golfer to notice it), the tap is taken as made before it: the press stays as it is
// and the phone is sent the round's state. When two golfers press at once that is also what both asked for: on.
// A phone's own changes never hold up its next tap, so on and then off from one phone always works.
// Not decidable from this message: a tap that travelled longer than this, against a change made in between.
export const FLIP_UNSEEN_MS = 5000;
export type PickTouch = { by: string; at: number };
export function flipUnseen(last: PickTouch | undefined, by: string, now: number): boolean {
  return !!last && last.by !== by && now - last.at < FLIP_UNSEEN_MS;
}
