// Side-game picks that survive a lost connection (wolf partner, Bingo Bango Bongo winners, presses).
// A pick is a DESIRED-STATE operation: "this pick = this value" (a press is "on" or "off", never "flip it"), with an
// operation id. It is held in the SAME durable outbox as a score (src/lib/outbox.ts), so it has the same guarantees:
//   - stored on the phone (IndexedDB, committed) before it counts as held; a storage failure is reported, not hidden;
//   - scoped to the round AND the identity it was made under (account or signed-out, plus the seat): it is never
//     sent, shown or counted under another identity after an account switch, a sign-out or a seat change;
//   - sent only after the round has positively identified this socket for that identity, and again on every
//     reconnect until the round answers that operation id;
//   - ended only by the round's answer: held (done), or refused for good, in which case it is KEPT and shown to the
//     golfer with the reason until they dismiss it or try again. Nothing is given up on a timer.
// While it waits, the pick is laid over the round's state so the golfer keeps seeing what they tapped.
// This module is the pure part (no DOM, no storage): the intent, its outbox fields, its overlay and its wording.

export type PickIntent =
  | { k: string; t: "wolf"; hole: number; v: string | null; at: number }
  | { k: string; t: "bbb"; hole: number; which: "bingo" | "bango" | "bongo"; v: string | null; at: number }
  | { k: string; t: "press"; hole: number; game: "sixes" | "nassau"; v: boolean; at: number };

export type PickMap = Record<string, PickIntent>;
/** The outbox fields this module reads (a structural subset of OutboxEntry). */
export type PickEntryLike = { kind?: string; hole?: number; key?: string; value?: any; savedAt?: number; rejected?: string; serverValue?: any; extra?: Record<string, unknown> };

export const wolfIntent = (hole: number, partner: string | null, at = Date.now()): PickIntent => ({ k: `w:${hole}`, t: "wolf", hole, v: partner, at });
export const bbbIntent = (hole: number, which: "bingo" | "bango" | "bongo", player: string | null, at = Date.now()): PickIntent => ({ k: `b:${hole}:${which}`, t: "bbb", hole, which, v: player, at });
export const pressIntent = (game: "sixes" | "nassau", hole: number, on: boolean, at = Date.now()): PickIntent => ({ k: `p:${game}:${hole}`, t: "press", hole, game, v: on, at });

/** The outbox fields of an intent: `key` names the pick, `value` is the value wanted, `extra` its wire fields. */
export function pickOpFields(p: PickIntent): { hole: number; key: string; value: string | boolean | null; extra: Record<string, unknown> } {
  const extra: Record<string, unknown> = p.t === "bbb" ? { t: "bbb", which: p.which } : p.t === "press" ? { t: "press", game: p.game } : { t: "wolf" };
  return { hole: p.hole, key: p.k, value: p.v, extra };
}

/** The intent a stored outbox entry holds, or null when the entry is not a well-formed pick (damaged storage). */
export function intentOfEntry(e: PickEntryLike | null | undefined): PickIntent | null {
  if (!e || e.kind !== "pick" || !Number.isInteger(e.hole) || (e.hole as number) < 1 || (e.hole as number) > 18) return null;
  const x = e.extra || {}, hole = e.hole as number, at = Number(e.savedAt) || 0, v = e.value;
  const idOk = v === null || (typeof v === "string" && v.length > 0);
  let p: PickIntent | null = null;
  if (x.t === "wolf" && idOk) p = wolfIntent(hole, v, at);
  else if (x.t === "bbb" && idOk && (x.which === "bingo" || x.which === "bango" || x.which === "bongo")) p = bbbIntent(hole, x.which, v, at);
  else if (x.t === "press" && typeof v === "boolean" && (x.game === "sixes" || x.game === "nassau")) p = pressIntent(x.game, hole, v, at);
  return p && p.k === e.key ? p : null;
}

/** What goes down the socket for a stored pick: the entry with its wire fields at the top level. */
export function pickWire<T extends PickEntryLike>(e: T): T & Record<string, unknown> {
  return { ...e, ...(e.extra || {}) };
}

/** Does the round's state already show this intent? */
export function pickSatisfied(state: any, p: PickIntent): boolean {
  if (!state) return false;
  if (p.t === "wolf") { const cur = (state.wolf || {})[p.hole] ?? null; return cur === p.v; }
  if (p.t === "bbb") { const cur = ((state.bbb || {})[p.hole] || {})[p.which] ?? null; return cur === p.v; }
  const arr: number[] = ((state.presses || {})[p.game] || []) as number[];
  return arr.includes(p.hole) === p.v;
}

/** The state the golfer should see: the server's, with every waiting intent laid over it. Never mutates `state`. */
export function overlayPicks<T>(state: T, picks: PickMap): T {
  const list = Object.values(picks);
  if (!state || !list.length) return state;
  const s: any = { ...(state as any) };
  for (const p of list) {
    if (p.t === "wolf") { const w = { ...(s.wolf || {}) }; if (p.v === null) delete w[p.hole]; else w[p.hole] = p.v; s.wolf = w; }
    else if (p.t === "bbb") { const b = { ...(s.bbb || {}) }; const cur = { ...(b[p.hole] || {}) }; if (p.v === null) delete cur[p.which]; else cur[p.which] = p.v; b[p.hole] = cur; s.bbb = b; }
    else { const pr = { ...(s.presses || {}) }; const arr = [...(pr[p.game] || [])].filter((h: number) => h !== p.hole); if (p.v) arr.push(p.hole); pr[p.game] = arr; s.presses = pr; }
  }
  return s as T;
}

/** The waiting intents of a list of outbox entries (the newest per pick; refused and damaged entries left out). */
export function pickMapOf(entries: PickEntryLike[]): PickMap {
  const out: PickMap = {};
  for (const e of entries) { if (e.rejected != null) continue; const p = intentOfEntry(e); if (p && (!out[p.k] || out[p.k].at <= p.at)) out[p.k] = p; }
  return out;
}

const AWARD: Record<string, string> = { bingo: "Bingo", bango: "Bango", bongo: "Bongo" };
const GAME: Record<string, string> = { sixes: "Sixes", nassau: "Nassau" };
/** What the golfer tried to do, in words ("Wolf partner on hole 4: Bo", "Nassau press from hole 5: on"). */
export function pickWhat(p: PickIntent, nameOf: (id: string) => string): string {
  if (p.t === "wolf") return `Wolf partner on hole ${p.hole}: ${p.v === null ? "none" : p.v === "lone" ? "Lone Wolf" : nameOf(p.v)}`;
  if (p.t === "bbb") return `${AWARD[p.which]} on hole ${p.hole}: ${p.v === null ? "none" : nameOf(p.v)}`;
  return `${GAME[p.game]} press from hole ${p.hole}: ${p.v ? "on" : "off"}`;
}
/** Why the round did not take it, in words. */
export function pickWhy(reason: string | undefined): string {
  switch (reason) {
    case "superseded": return "someone else changed it after you did, so the round kept theirs";
    case "press-live": return "that match already has a press running";
    case "no-player": return "that golfer is no longer in the round";
    case "not-in-round": return "you are no longer in this round";
    case "forbidden": return "this phone is not allowed to change side games in this round";
    case "not-allowed": return "this round does not take side-game picks";
    case "round-ended": return "the round has ended";
    case "round-gone": return "the round no longer exists";
    default: return "the round did not accept it";
  }
}
/** Can the golfer usefully ask again? (Only when the refusal was about timing, not permission.) */
export const pickRetryable = (reason: string | undefined) => reason === "superseded" || reason === "press-live";
