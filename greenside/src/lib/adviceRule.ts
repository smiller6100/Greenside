// P13 I — where a golfer may be given advice. Rule 4.3a of the Rules of Golf allows a device to give distances, and does
// not allow it to suggest a club or a line, or to adjust a distance for slope. So in a tournament round and a league
// round the caddie, plays-like numbers and club suggestions are off, and the plain distances stay. Everyday golf,
// friendly outings and the Ryder Cup are casual. `noClubAssist` is decided once, when the round is created, and never
// changes: true for a league round (unless the league's own setting allows club suggestions), false for the rest. Until
// Package 15 a golfer could also start an everyday round as competitive: those rounds keep their true. Rounds from before this was recorded have no value.
export function adviceRestricted(state: any): boolean {
  if (!state) return false; if (state.tournament) return true; if (typeof state.noClubAssist === "boolean") return state.noClubAssist;
  return !!state.lgStart?.code;
}
/** Stored at creation. Nothing in the round's own setup can loosen a tournament round. */
export function adviceAtStart(cfg: any): boolean | undefined {
  if (cfg?.tournament) return undefined; // a tournament round is restricted by what it is
  if (typeof cfg?.noClubAssist === "boolean") return cfg.noClubAssist;
  return !!cfg?.lgStart?.code || cfg?.roundType === "league" || cfg?.roundType === "tournament";
}
/** The round is on record as one where club suggestions were available. Unknown (an older round) is not a yes. */
export const playedWithAdvice = (state: any): boolean => !!state && !state.tournament && state.noClubAssist === false;
export const ADVICE_OFF_NOTE = "Club suggestions are off in this competition. Distances still work.";
