// COURSE-COMP — client side of course-organized competitions (Course Management > Tournaments / Leagues / Ryder Cup)
// and the "came from Course Management" journey. The server decides everything (worker/facilityRoutes.ts): this only
// calls it, keeps the organizer credential the console returns on THIS device, and opens the shared screens.
import { authHeaders } from "./account";
import { keepStaffGrant, enterMgmt, currentAcct } from "./compContext"; // CTX9
import { cmBackOf, cmOrgOf, eventHash } from "./navRoutes"; // P13-NAV

export type CompSummaryLeague = { members: number; seasons: number; season: { name: string; start: string; end: string; format: string } | null; events: number; finalized: number; next: { date: string; name: string | null } | null };
export type CompSummaryCup = { teams: { A: { name: string; color: string | null }; B: { name: string; color: string | null } }; roster: number; sessions: number; matches: number; live: number; points: { A: number; B: number; total: number }; winner: "A" | "B" | "tie" | null; phase: "setup" | "roster" | "ready" | "live" | "final" };
export type ClubComp = { type: "league"; code: string; name: string; env: string; createdAt: number; archivedAt?: number; summary: CompSummaryLeague | null }
  | { type: "cup"; code: string; name: string; env: string; createdAt: number; archivedAt?: number; summary: CompSummaryCup | null };

const json = { "content-type": "application/json", "x-gs-ctx": "9" }; // CTX9: this client proves its account on every grant use

// P13-NAV — the club's list is kept for a few seconds; creating an event, or coming back from running one, makes it stale.
let compsVer = 0;
export const clubCompsVersion = () => compsVer;
export const staleClubComps = () => { compsVer++; }; // P15-E: one was deleted
export async function listClubCompetitions(orgId: string): Promise<{ ok: boolean; canManage?: boolean; competitions?: ClubComp[]; error?: string }> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/competitions`, { headers: authHeaders(), cache: "no-store" }); const d: any = await r.json().catch(() => ({})); return r.ok ? d : { ok: false, error: d.error || "unavailable" }; }
  catch { return { ok: false, error: "offline" }; }
}

export async function createClubLeague(orgId: string, name: string): Promise<{ ok: boolean; code?: string; error?: string }> {
  let tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { /* */ }
  try {
    const d: any = await (await fetch(`/api/org/${encodeURIComponent(orgId)}/league`, { method: "POST", headers: { ...authHeaders(), ...json }, body: JSON.stringify({ name, tz }) })).json();
    if (!d.ok) return { ok: false, error: d.error };
    keepStaffGrant("league", d.code, d.name || name, d.adminSecret, orgId); enterMgmt("league", d.code); compsVer++; // CTX9: staff authority, not membership
    return { ok: true, code: d.code };
  } catch { return { ok: false, error: "offline" }; }
}

export async function createClubCup(orgId: string, cfg: Record<string, unknown>): Promise<{ ok: boolean; code?: string; adminToken?: string; error?: string }> {
  try {
    const d: any = await (await fetch(`/api/org/${encodeURIComponent(orgId)}/cup`, { method: "POST", headers: { ...authHeaders(), ...json }, body: JSON.stringify({ cfg }) })).json();
    if (d.ok) { keepStaffGrant("cup", d.code, String(cfg?.name || ""), d.adminToken, orgId); enterMgmt("cup", d.code); compsVer++; } // CTX9
    return d.ok ? { ok: true, code: d.code, adminToken: d.adminToken } : { ok: false, error: d.error };
  } catch { return { ok: false, error: "offline" }; }
}

// CTX9 — the organizer credential is STAFF AUTHORITY for the signed-in account (lib/compContext), never an entry in the
// golfer's personal lists (gs:leagues / gs:cups). The SAME screens still run a club event and a private one: they read
// the grant only inside the Course Management context.
// Get this account's grant for a club competition: the server re-checks the live role, the facility owner marker, the club's event
// index and the environment on every open, and returns THIS staff member's own grant (FACSEC8: account-bound, re-verified
// by the event on every use; never a shared event credential).
export async function getClubConsole(orgId: string, kind: "league" | "cup", code: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/${kind}/${encodeURIComponent(code)}/console`, { method: "POST", headers: { ...authHeaders(), ...json }, body: "{}" });
    const d: any = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) return { ok: false, error: d.error || "unavailable" };
    if (!keepStaffGrant(kind, code, d.name || code, kind === "league" ? d.adminSecret : d.adminToken, orgId)) return { ok: false, error: "sign-in-required" };
    enterMgmt(kind, code); // CTX9
    return { ok: true };
  } catch { return { ok: false, error: "offline" }; }
}

/** The same, then open the event's screen run from Course Management. */
export async function openClubConsole(orgId: string, kind: "league" | "cup", code: string): Promise<{ ok: boolean; error?: string }> {
  const r = await getClubConsole(orgId, kind, code);
  if (r.ok) location.hash = eventHash(kind, code, orgId); else if (r.error === "deleted") compsVer++;
  return r;
}

export const CONSOLE_ERR: Record<string, string> = {
  "private-event": "This is a golfer's private event. Only its organizer runs it.",
  deleted: "This event was deleted.",
  "other-facility": "This event belongs to another club.",
  "not-a-member": "Your access to this club has changed. Reopen Course management.",
  forbidden: "Your role can view club events but not run them. Ask an administrator.",
  env: "Sandbox events stay in the test club.",
  "not-in-index": "This event isn't in your club's list.",
  "sign-in-required": "Sign in to the GS2 account that runs this club.",
  offline: "You're offline. Try again when you're connected.",
  "auth-unavailable": "Couldn't confirm your club role right now. Try again in a moment.", // FACSEC8 (fail closed)
  unavailable: "This event is unavailable right now. Try again in a moment.", // FACSEC8
};
export const consoleErr = (e?: string) => (e && CONSOLE_ERR[e]) || "Couldn't open this event. Try again.";

// ---- Back from a club event ----
// [P13-NAV] From the address (?cm=<club>), not from a remembered marker: a golfer's page never goes back into Course
// Management, and a club event always returns to its own section and club. Returns true when it navigated there.
export function backToCourseMgmt(): boolean {
  const to = cmBackOf(location.hash); if (!to) return false;
  rememberClub(cmOrgOf(location.hash)); compsVer++; location.hash = to; return true;
}
/** The club Course Management opens next for this account (it re-checks membership). */
export function rememberClub(orgId: string) { const a = currentAcct(); try { if (a && orgId) localStorage.setItem(`gs:cm:lastOrg:${a}`, orgId); } catch { /* */ } }

// ---- golfer-organized tournaments ----
export async function privateToursAvailable(): Promise<boolean> {
  try { const d: any = await (await fetch("/api/tournaments/private", { headers: authHeaders(), cache: "no-store" })).json(); return !!d.enabled; } catch { return false; }
}
