// P13 I — where a golfer may be given advice. Rule 4.3a of the Rules of Golf allows a device to give distances, and does
// not allow it to suggest a club or a line, or to adjust a distance for slope. So in a tournament round and a league
// round the caddie, plays-like numbers and club suggestions are off, and the plain distances stay. Everyday golf,
// friendly outings and the Ryder Cup are casual. `noClubAssist` on the round (true or false) is the organizer's own word.
export function adviceRestricted(state: any): boolean {
  if (!state) return false; if (typeof state.noClubAssist === "boolean") return state.noClubAssist;
  return !!state.tournament || !!state.lgStart?.code;
}
export const ADVICE_OFF_NOTE = "Club suggestions are off in this competition. Distances still work.";
