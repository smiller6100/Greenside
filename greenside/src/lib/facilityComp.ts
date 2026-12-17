// COURSE-COMP — client side of course-organized competitions (Course Management > Tournaments / Leagues / Ryder Cup)
// and the "came from Course Management" journey. The server decides everything (worker/facilityRoutes.ts): this only
// calls it, keeps the organizer credential the console returns on THIS device, and opens the shared screens.
import { authHeaders } from "./account";
import { getLeagues, saveLeagues } from "./leagues";

export type CompSummaryLeague = { members: number; seasons: number; season: { name: string; start: string; end: string; format: string } | null; events: number; finalized: number; next: { date: string; name: string | null } | null };
export type CompSummaryCup = { teams: { A: { name: string; color: string | null }; B: { name: string; color: string | null } }; roster: number; sessions: number; matches: number; live: number; points: { A: number; B: number; total: number }; winner: "A" | "B" | "tie" | null; phase: "setup" | "roster" | "ready" | "live" | "final" };
export type ClubComp = { type: "league"; code: string; name: string; env: string; createdAt: number; summary: CompSummaryLeague | null }
  | { type: "cup"; code: string; name: string; env: string; createdAt: number; summary: CompSummaryCup | null };

const json = { "content-type": "application/json" };

export async function listClubCompetitions(orgId: string): Promise<{ ok: boolean; canManage?: boolean; competitions?: ClubComp[]; error?: string }> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/competitions`, { headers: authHeaders(), cache: "no-store" }); const d: any = await r.json().catch(() => ({})); return r.ok ? d : { ok: false, error: d.error || "unavailable" }; }
  catch { return { ok: false, error: "offline" }; }
}

export async function createClubLeague(orgId: string, name: string): Promise<{ ok: boolean; code?: string; error?: string }> {
  let tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { /* */ }
  try {
    const d: any = await (await fetch(`/api/org/${encodeURIComponent(orgId)}/league`, { method: "POST", headers: { ...authHeaders(), ...json }, body: JSON.stringify({ name, tz }) })).json();
    if (!d.ok) return { ok: false, error: d.error };
    keepLeague(d.code, d.name || name, d.adminSecret);
    return { ok: true, code: d.code };
  } catch { return { ok: false, error: "offline" }; }
}

export async function createClubCup(orgId: string, cfg: Record<string, unknown>): Promise<{ ok: boolean; code?: string; adminToken?: string; error?: string }> {
  try {
    const d: any = await (await fetch(`/api/org/${encodeURIComponent(orgId)}/cup`, { method: "POST", headers: { ...authHeaders(), ...json }, body: JSON.stringify({ cfg }) })).json();
    return d.ok ? { ok: true, code: d.code, adminToken: d.adminToken } : { ok: false, error: d.error };
  } catch { return { ok: false, error: "offline" }; }
}

// The organizer credential lives where each competition's own screen already looks for it, so the SAME screens run a
// club event and a private one (no second implementation).
function keepLeague(code: string, name: string, adminSecret: string) {
  const ls = getLeagues(); const i = ls.findIndex((l) => l.code === code);
  if (i >= 0) ls[i] = { ...ls[i], name, adminSecret }; else ls.unshift({ code, name, memberId: "", adminSecret });
  saveLeagues(ls);
}
function keepCup(code: string, name: string, token: string) {
  try {
    localStorage.setItem("gs:cup:" + code + ":token", token);
    const list = JSON.parse(localStorage.getItem("gs:cups") || "[]").filter((c: any) => c.code !== code);
    list.unshift({ code, name, ts: Date.now() }); localStorage.setItem("gs:cups", JSON.stringify(list.slice(0, 40)));
  } catch { /* */ }
}

// Open a club competition's console: the server re-checks the live role, the facility owner marker, the club's event
// index and the environment on every open, and returns THIS staff member's own grant (FACSEC8: account-bound, re-verified
// by the event on every use; never a shared event credential).
export async function openClubConsole(orgId: string, kind: "league" | "cup", code: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/${kind}/${encodeURIComponent(code)}/console`, { method: "POST", headers: { ...authHeaders(), ...json }, body: "{}" });
    const d: any = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) return { ok: false, error: d.error || "unavailable" };
    if (kind === "league") keepLeague(code, d.name || code, d.adminSecret); else keepCup(code, d.name || code, d.adminToken);
    markFromCourseMgmt(kind === "league" ? "leagues" : "cups");
    location.hash = kind === "league" ? `#/leagues/${code}` : `#/cup/${code}`;
    return { ok: true };
  } catch { return { ok: false, error: "offline" }; }
}

export const CONSOLE_ERR: Record<string, string> = {
  "private-event": "This is a golfer's private event. Only its organizer runs it.",
  "other-facility": "This event belongs to another club.",
  "not-a-member": "Your access to this club has changed. Reopen Course management.",
  forbidden: "Your role can view club events but not run them. Ask an administrator.",
  env: "Sandbox events stay in the test club.",
  "not-in-index": "This event isn't in your club's list.",
  offline: "You're offline. Try again when you're connected.",
  "auth-unavailable": "Couldn't confirm your club role right now. Try again in a moment.", // FACSEC8 (fail closed)
  unavailable: "This event is unavailable right now. Try again in a moment.", // FACSEC8
};
export const consoleErr = (e?: string) => (e && CONSOLE_ERR[e]) || "Couldn't open this event. Try again.";

// ---- "came from Course Management": Back on the shared screens returns to the section the organizer left ----
const FROM = "gs:cm:from";
export type CmSection = "tournaments" | "leagues" | "cups" | "outings";
export function markFromCourseMgmt(section: CmSection) { try { sessionStorage.setItem(FROM, section); } catch { /* */ } }
export function fromCourseMgmt(): CmSection | null { try { return (sessionStorage.getItem(FROM) as CmSection) || null; } catch { return null; } }
// Returns true when it navigated back to Course Management.
export function backToCourseMgmt(): boolean {
  const s = fromCourseMgmt(); if (!s) return false;
  try { sessionStorage.removeItem(FROM); sessionStorage.setItem("gs:cm:return", s); } catch { /* */ }
  location.hash = "#/org"; return true;
}
export function clearCourseMgmtOrigin() { try { sessionStorage.removeItem(FROM); } catch { /* */ } }

// ---- golfer-organized tournaments ----
export async function privateToursAvailable(): Promise<boolean> {
  try { const d: any = await (await fetch("/api/tournaments/private", { headers: authHeaders(), cache: "no-store" })).json(); return !!d.enabled; } catch { return false; }
}
