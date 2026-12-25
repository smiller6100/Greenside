// Changes this phone still holds for everyday rounds and has not delivered (src/lib/outbox.ts), seen from OUTSIDE the
// round: the round may be gone, closed for good, or simply not reached yet, or the change may belong to another sign-in.
// Nothing here sends or changes a score. The rules it keeps:
//   - a change is never dropped: only the golfer who made it can discard it, from the list they were shown;
//   - a change made under another sign-in is only counted: no round, name, hole or value of it is given out.
import * as outbox from "./outbox";

export function currentAccountPart(): string {
  try { return String(JSON.parse(localStorage.getItem("gs:account") || "null")?.id || "guest"); } catch { return "guest"; }
}
/** The identity part before the seat: "<account id or guest>:<seat>". */
export const isAccountOp = (e: { authId: string }, acct: string): boolean => e.authId === acct || String(e.authId || "").startsWith(acct + ":");

export type HeldRow = { code: string; waiting: number; review: number; closed: number; why: string | null; name: string };
/** The round is there, but its club assigns the seats and this phone holds no key for this one. */
export const SEAT_UNCONFIRMED = "seat-unconfirmed";
export const WAITING_NOTICE_MS = 60000;   // a change on its way for less than this is not news

function roundName(code: string, authId: string): string {
  try { return String(JSON.parse(localStorage.getItem(`gs:rstate:${code}:${authId}`) || "null")?.courseName || ""); } catch { return ""; }
}

/** Pure: what to tell `acct` about these outbox entries. */
export function heldOverviewOf(all: outbox.OutboxEntry[], acct: string, now: number, nameOf: (code: string, authId: string) => string = () => ""): { rows: HeldRow[]; other: number } {
  const rows = new Map<string, HeldRow>(); let other = 0;
  for (const e of all) {
    if (!e || outbox.isCupCode(e.code)) continue;                       // the Ryder Cup has its own list (cup/CupOpsIndicator)
    const open = !e.acked, review = !open && (!!e.conflict || e.rejected != null);
    if (!open && !review) continue;
    if (!isAccountOp(e, acct)) { if (open) other++; continue; }
    if (open && !e.unavailable && now - e.savedAt < WAITING_NOTICE_MS) continue;
    const r = rows.get(e.code) || { code: e.code, waiting: 0, review: 0, closed: 0, why: null, name: nameOf(e.code, e.authId) };
    if (review) r.review++; else if (e.unavailable) { r.closed++; r.why = e.unavailable; } else r.waiting++;
    rows.set(e.code, r);
  }
  return { rows: [...rows.values()], other };
}
export async function heldOverview(): Promise<{ rows: HeldRow[]; other: number }> {
  return heldOverviewOf(await outbox.allEntries(), currentAccountPart(), Date.now(), roundName);
}
/** Every change `acct` made on this phone that has not been delivered (rounds and Ryder Cups), for the sign-out question. */
export async function undeliveredCount(acct: string): Promise<number> {
  return (await outbox.allEntries()).filter((e) => !e.acked && isAccountOp(e, acct)).length;
}

export const closedWhy = (why: string | null | undefined): string => why === "round-ended" ? "the round was closed by its organizer" : why === "no-access" ? "this sign-in can't open the round" : why === SEAT_UNCONFIRMED ? "this phone is not confirmed for your seat" : "the round can't be found";
