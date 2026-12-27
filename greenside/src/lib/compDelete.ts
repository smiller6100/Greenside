// P15-E — client side of deleting a whole competition (worker/compDelete.ts decides everything). A deleted competition
// answers "deleted" for good, so any screen or list that hears it drops what this device kept.
import { authHeaders, removeAccountCup } from "./account";
import { dropStaffGrant, leaveMgmt } from "./compContext";
import { staleClubComps } from "./facilityComp";
import { dropLeagueHere } from "./leagues";
import { forgetTournament } from "./tournamentApi";
import * as outbox from "./outbox";

export type CompKind = "league" | "cup" | "outing" | "tournament";
export type CompRef = { kind: CompKind; code: string; /** the club that runs it; absent = a golfer's own */ orgId?: string; /** the device's own organizer key, where one exists */ token?: string };
export type DeleteAnswer = { ok: boolean; preview?: boolean; deleted?: boolean; name?: string; counts?: Record<string, any>; error?: string; message?: string };

const NO_ANSWER = "Couldn't reach GS2. Nothing was deleted. Check your connection and try again.";
export async function askDelete(c: CompRef, confirm: boolean): Promise<DeleteAnswer> {
  const path = c.orgId ? `/api/org/${encodeURIComponent(c.orgId)}/${c.kind}/${encodeURIComponent(c.code)}/delete` : `/api/comp/${c.kind}/${encodeURIComponent(c.code)}/delete`;
  for (let i = 0; ; i++) {
    let r: Response, d: any;
    try { r = await fetch(path, { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ ...(confirm ? { confirm: true } : {}), ...(c.token ? { token: c.token } : {}) }) }); d = await r.json().catch(() => null); }
    catch { return { ok: false, error: "offline", message: NO_ANSWER }; }
    if (d?.ok) return d;
    if (d?.deleted && d.retryable && i < 2) continue; // it is gone; a list or a later round still has to follow
    if (!d || !d.message) return { ok: false, error: d?.error || "unsupported", message: d?.error === "rate-limited" ? "Too many requests. Try again in a few minutes." : "GS2 can't delete this right now. Try again in a few minutes." }; // an older server has no such route
    return d;
  }
}

/** Scores queued on this phone for a Cup that no longer exists have nowhere to go: stop retrying them. */
export async function dropCupQueue(code: string): Promise<void> {
  try { for (const e of await outbox.entriesFor(outbox.CUP_PREFIX + code.toUpperCase())) await outbox.deleteOp(e.opId); } catch { /* the flusher asks again */ }
}
export function dropCupHere(code: string): void {
  const C = code.toUpperCase();
  try { localStorage.setItem("gs:cups", JSON.stringify(JSON.parse(localStorage.getItem("gs:cups") || "[]").filter((c: any) => String(c.code).toUpperCase() !== C))); } catch { /* */ }
  for (const k of ["me", "ptoken", "nonce", "token", "tokacct", "seatacct", "invite"]) try { localStorage.removeItem(`gs:cup:${C}:${k}`); } catch { /* */ }
  removeAccountCup(C); void dropCupQueue(C);
}
export function forgetDeleted(c: CompRef): void {
  const C = c.code.toUpperCase();
  if (c.kind === "league" || c.kind === "cup") { dropStaffGrant(c.kind, C); leaveMgmt(c.kind, C); }
  if (c.kind === "league") dropLeagueHere(C); else if (c.kind === "cup") dropCupHere(C); else if (c.kind === "tournament") forgetTournament(C);
  else try { localStorage.removeItem("gs:admin:" + C); } catch { /* */ }
  staleClubComps();
}

const n = (x: any, one: string, many = one + "s") => (Number(x) > 0 ? `${Number(x)} ${Number(x) === 1 ? one : many}` : "");
const and = (l: string[]) => l.filter(Boolean).join(", ").replace(/, ([^,]*)$/, " and $1");
/** One short paragraph: what goes, what stops working, what stays. */
export function deleteText(kind: CompKind, c: Record<string, any> = {}): string {
  const holds = kind === "league" ? and([n(c.members, "golfer"), n(c.seasons, "season"), n(c.weeks, "week")]) + (c.finalized ? ` (${Number(c.finalized)} final)` : "")
    : kind === "cup" ? and([n(c.golfers, "golfer"), n(c.sessions, "session"), n(c.matches, "match", "matches")])
    : and([n(c.golfers, "golfer"), kind === "tournament" && c.rounds > 1 ? n(c.rounds, "round") : "", n(c.cards, "scorecard")]);
  const what = { league: "the whole league", cup: "the whole Cup", outing: "the outing", tournament: "the tournament" }[kind];
  return `Deletes ${what}${holds ? `: ${holds}` : ""}. Its invite links, QR codes and join code stop working. Rounds golfers have saved stay in their own history. This can't be undone.`;
}
