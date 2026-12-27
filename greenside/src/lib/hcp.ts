// A handicap nobody gave is "not set": never a silent 0. In stored data a player keeps a number (hcp 0, so every reader
// still computes) and says hcpSet: false beside it; a real 0 has no such mark.

/** The handicap to carry over with a picked golfer, or undefined when it isn't known. A bare number 0 in the
 *  recent-partner list is what older rounds saved for a golfer with no handicap, so it is "not known"; a scratch
 *  golfer's 0 is saved as the string "0" (keepHcp). */
export function knownHcp(v: unknown): string | undefined {
  if (v == null || v === 0) return undefined;
  const s = String(v).trim(), n = Number(s);
  return s !== "" && Number.isFinite(n) && n >= 0 ? String(Math.min(54, Math.round(n * 10) / 10)) : undefined;
}
/** What the recent-partner list keeps for a golfer: their handicap as text, or null when it was not set. */
export const keepHcp = (p: { hcp?: unknown; hcpSet?: boolean }): string | null => (p.hcp == null || p.hcp === "" || p.hcpSet === false ? null : String(p.hcp));

/** Nobody has set this golfer's handicap. (`hx`: a Ryder Cup golfer's exact index; it is only ever written with a real value.) */
export const hcpUnset = (p: any): boolean => !p || p.hcp == null || (p.hcpSet === false && p.hx == null);

/** Ryder Cup: still not set, and the commissioner has not decided that this golfer plays at 0 (`hcp0`) either. */
export const hcpUndecided = (p: any): boolean => !!p && hcpUnset(p) && p.hcp0 !== true;
/** For a list: the handicap, or `none` when nobody has set it. A decision to play at 0 is said as one, never shown as a scratch golfer. */
export const hcpText = (p: any, none = "No handicap"): string => (hcpUnset(p) ? (p?.hcp0 === true ? "Plays at 0" : none) : showHcp(p.hcp));
/** A plus handicap is stored below zero and written "+2". */
export const showHcp = (n: number): string => (n < 0 ? `+${-n}` : String(n));
/** The number typed ("12.4", "+2"), or null when the field is blank or no number. */
export const readHcp = (s: string): number | null => { const n = Number(s.replace("+", "")); return s.trim() && Number.isFinite(n) ? (s.startsWith("+") ? -n : n) : null; };

/** The players[] fields for a typed handicap: blank is "not set". */
export function hcpFields(typed: unknown): { hcp: number; hcpSet?: false } {
  const s = String(typed ?? "").trim(), n = Math.round(Number(s));
  return s && Number.isFinite(n) ? { hcp: Math.max(0, Math.min(54, n)) } : { hcp: 0, hcpSet: false };
}
