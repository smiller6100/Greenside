// Side-game picks that survive a lost connection (wolf partner, Bingo Bango Bongo winners, presses).
// These used to be sent straight down the live socket with an optimistic echo: with no signal the tap looked
// saved, nothing was sent, and the next state from the server silently erased it. A pick is now an INTENT kept
// on the device (localStorage, so it survives the tab being closed) until the round's own state shows it:
//   - it is laid over every state the server sends, so the golfer keeps seeing what they tapped;
//   - it is (re)sent on every new connection, and dropped as soon as the server's state agrees with it;
//   - an intent the server has had time to answer on the same connection and still disagrees with is dropped
//     (another golfer changed the pick afterwards, or the round does not accept it): the server's value wins.
// Wolf and BBB picks are plain "set this value" messages, safe to send twice. A press is a toggle on the server,
// so it is sent only when the server's state differs from what the golfer wants.
// Pure: no DOM. Storage is passed in so it is unit-testable.

export type PickIntent =
  | { k: string; t: "wolf"; hole: number; v: string | null; at: number }
  | { k: string; t: "bbb"; hole: number; which: "bingo" | "bango" | "bongo"; v: string | null; at: number }
  | { k: string; t: "press"; hole: number; game: "sixes" | "nassau"; v: boolean; at: number };

export type PickMap = Record<string, PickIntent>;
type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };

/** How long the server gets to answer an intent sent on a live connection before its own value is taken as final. */
export const PICK_SETTLE_MS = 4000;
const KEY = (code: string) => `gs:picks:${code}`;

export const wolfIntent = (hole: number, partner: string | null, at = Date.now()): PickIntent => ({ k: `w:${hole}`, t: "wolf", hole, v: partner, at });
export const bbbIntent = (hole: number, which: "bingo" | "bango" | "bongo", player: string | null, at = Date.now()): PickIntent => ({ k: `b:${hole}:${which}`, t: "bbb", hole, which, v: player, at });
export const pressIntent = (game: "sixes" | "nassau", hole: number, on: boolean, at = Date.now()): PickIntent => ({ k: `p:${game}:${hole}`, t: "press", hole, game, v: on, at });

export function loadPicks(store: Store | null | undefined, code: string): PickMap {
  try {
    const raw = JSON.parse(store?.getItem(KEY(code)) || "null");
    if (!raw || typeof raw !== "object") return {};
    const out: PickMap = {};
    for (const [k, v] of Object.entries(raw as Record<string, any>)) if (v && typeof v === "object" && v.k === k && (v.t === "wolf" || v.t === "bbb" || v.t === "press") && Number.isInteger(v.hole)) out[k] = v as PickIntent;
    return out;
  } catch { return {}; }
}
export function savePicks(store: Store | null | undefined, code: string, picks: PickMap): void {
  try { if (Object.keys(picks).length) store?.setItem(KEY(code), JSON.stringify(picks)); else store?.removeItem(KEY(code)); } catch { /* */ }
}

/** Does the round's state already show this intent? */
export function pickSatisfied(state: any, p: PickIntent): boolean {
  if (!state) return false;
  if (p.t === "wolf") { const cur = (state.wolf || {})[p.hole] ?? null; return cur === p.v; }
  if (p.t === "bbb") { const cur = ((state.bbb || {})[p.hole] || {})[p.which] ?? null; return cur === p.v; }
  const arr: number[] = ((state.presses || {})[p.game] || []) as number[];
  return arr.includes(p.hole) === p.v;
}

/** The state the golfer should see: the server's, with every pending intent laid over it. Never mutates `state`. */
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

/** The socket message that carries an intent, or null when nothing needs sending (a press the server already has). */
export function pickMessage(p: PickIntent, serverState: any): Record<string, unknown> | null {
  if (p.t === "wolf") return { type: "wolfPick", hole: p.hole, partner: p.v };
  if (p.t === "bbb") return { type: "bbbPick", hole: p.hole, which: p.which, player: p.v };
  if (!serverState) return null;                       // a toggle is only safe against a known state
  return pickSatisfied(serverState, p) ? null : { type: "press", game: p.game, hole: p.hole };
}

/**
 * Settle the intents against a state the server just sent on the current connection.
 * `sentAt[k]` is when intent k was last sent ON THIS connection (absent: not sent on it yet).
 * Returns the intents still pending. An intent the state agrees with is done; one that was sent on this connection
 * more than PICK_SETTLE_MS ago and is still not in the state is given up (the server's value stands).
 */
export function settlePicks(picks: PickMap, serverState: any, sentAt: Record<string, number>, now: number): PickMap {
  const out: PickMap = {};
  for (const p of Object.values(picks)) {
    if (pickSatisfied(serverState, p)) continue;
    const t = sentAt[p.k];
    if (t != null && now - t > PICK_SETTLE_MS) continue;
    out[p.k] = p;
  }
  return out;
}
