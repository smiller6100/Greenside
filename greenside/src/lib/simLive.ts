// Simulator golf — a round being played (screens/SimRound.tsx, started from Home with the Simulator round switch on).
// From its first moment it is a sealed simulator record in the golfer's own history, marked `open` (lib/simRecord.ts).
// There is no live round on the server behind it, so no list, handicap, statistic, course figure or pace can see an
// outdoor round in between. Every tap is written to this phone at once and then to the account, like any other round:
// a reload, no signal or another phone carries on from there.
import { getAccount, pushRoundNow } from "./account";
import { pushRoundIfChanged } from "./pushDurable";
import { recordFromDraft, type SimDraft } from "./simDraft";
import { isSimOpen, isSimulator, mergeSim } from "./simRecord";

const load = (): any[] => { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } };
const store = (rec: any): boolean => { try { localStorage.setItem("gs:rounds", JSON.stringify([rec, ...load().filter((r) => r.code !== rec.code)])); return true; } catch { return false; } };
export const findSim = (code: string): any | null => load().find((r) => r.code === code && isSimulator(r)) || null;
export const simHash = (code: string) => `#/import/sim/${code}`;

/** Start a round. null = this phone could not store it, so nothing was started. */
export function startSim(d: SimDraft, name: string): any | null {
  const rec = recordFromDraft(d, { whenTs: Date.now(), name, acct: getAccount()?.id, open: true });
  if (!rec || !store(rec)) return null;
  pushRoundIfChanged(rec);
  try { sessionStorage.setItem(`gs:openScore:${rec.code}`, "1"); } catch { /* opens on the card instead */ }
  return rec;
}
/** Save what is on the screen. `seen` = the copy the screen was working from: holes another phone entered since then are
 *  kept (`mixed`: show the result). "gone" = deleted or no longer this golfer's; it is not brought back. "full" = not saved. */
export function saveSim(d: SimDraft, seen: any, open: boolean): { rec: any; mixed: boolean } | "gone" | "full" {
  const cur = findSim(seen.code); if (!cur || cur.acct !== seen.acct) return "gone";
  const mine = recordFromDraft(d, { whenTs: seen.playedAt, name: "", orig: seen, open }); if (!mine) return { rec: seen, mixed: false };
  const mixed = cur.savedAt !== seen.savedAt, rec = !mixed ? mine : mergeSim({ ...mine, savedAt: Math.max(mine.savedAt, cur.savedAt + 1) }, cur);
  return store(rec) ? { rec, mixed } : "full";
}

/** Only to the account the round belongs to: someone else may have signed in while it waited. */
const owned = (r: any): boolean => !!r.acct && r.acct === getAccount()?.id;
let due: ReturnType<typeof setTimeout> | null = null, dueCode = "";
/** To the account, once the golfer pauses. Without signal it stays here and goes with the next sync. */
export function pushSimSoon(code: string) {
  if (due) clearTimeout(due);
  dueCode = code; due = setTimeout(() => { due = null; const r = findSim(code); if (r && owned(r)) pushRoundIfChanged(r); }, 1200);
}
/** Leaving the screen or the app: what is waiting goes now (or is dropped with a discarded round). */
export function flushSim(send = true) { if (!due) return; clearTimeout(due); due = null; const r = send ? findSim(dueCode) : null; if (r && owned(r)) pushRoundNow(r); }
export { isSimOpen };
