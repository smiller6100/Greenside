import { getAccount, authHeaders } from "./account";

// Standing leagues (P4). A league lives server-side in its League Durable Object (keyed by a short code); the
// device keeps the list of leagues it belongs to plus its private credentials for each:
//   memberToken  — proves this device is a member (view standings, submit rounds)
//   adminSecret  — the league admin's credential (edit seasons, events, roster, subs, results)
// All computation (results, flights, weekly leaderboards, season standings) is done by the server through the
// pure leagueCore module, so every screen shows the same authoritative numbers.

export type MyLeague = { code: string; name: string; memberId: string; memberToken?: string; adminSecret?: string };

export function getLeagues(): MyLeague[] { try { return JSON.parse(localStorage.getItem("gs:leagues") || "[]"); } catch { return []; } }
export function saveLeagues(ls: MyLeague[]) { try { localStorage.setItem("gs:leagues", JSON.stringify(ls)); } catch { /* */ } }
function remember(l: MyLeague) { const prev = getLeagues().find((x) => x.code === l.code); const ls = getLeagues().filter((x) => x.code !== l.code); ls.unshift({ ...prev, ...l }); saveLeagues(ls); }
export function forgetLeague(code: string) { saveLeagues(getLeagues().filter((l) => l.code !== code)); }

const lhead = (l: Partial<MyLeague> | null | undefined): Record<string, string> => ({
  "content-type": "application/json",
  ...(l?.memberToken ? { "x-league-token": l.memberToken } : {}),
  ...(l?.adminSecret ? { "x-league-admin": l.adminSecret } : {}),
});

export type JoinResult = { ok: true; memberId: string; memberToken: string; name: string } | { ok: false; error: string };
export async function joinLeague(code: string, name: string, hcp?: number | null): Promise<JoinResult> {
  try {
    const r = await fetch(`/api/league/${code}/join`, { method: "POST", headers: { "content-type": "application/json", ...(getAccount() ? authHeaders() : {}) }, body: JSON.stringify({ name, hcp: hcp ?? null }) });
    const d: any = await r.json().catch(() => ({}));
    return d.ok ? d : { ok: false, error: d.error || "failed" };
  } catch { return { ok: false, error: "offline" }; }
}

export async function joinLeagueByCode(code: string, name: string, hcp?: number | null): Promise<MyLeague | { error: string } | null> {
  const info = await leagueInfo(code);
  if (!info || !info.ok) return null;
  const j = await joinLeague(code, name, hcp);
  if (!j.ok) return { error: j.error };
  const l: MyLeague = { code, name: info.name, memberId: j.memberId, memberToken: j.memberToken };
  remember(l);
  return l;
}

export async function createLeague(leagueName: string, playerName: string, hcp?: number | null): Promise<MyLeague | null> {
  try {
    const r = await fetch("/api/league/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: leagueName }) });
    const d: any = await r.json();
    if (!d.ok) return null;
    const j = await joinLeague(d.code, playerName, hcp);
    const l: MyLeague = { code: d.code, name: leagueName, memberId: j.ok ? j.memberId : "", memberToken: j.ok ? j.memberToken : undefined, adminSecret: d.adminSecret };
    remember(l);
    return l;
  } catch { return null; }
}

export async function leagueInfo(code: string): Promise<any> {
  try { const r = await fetch(`/api/league/${code}/info`); return r.ok ? await r.json() : null; } catch { return null; }
}
export async function leagueStandings(code: string): Promise<any> {
  try { const r = await fetch(`/api/league/${code}/standings`); return r.ok ? await r.json() : null; } catch { return null; }
}
// Full league state (members, seasons, events, computed standings). `null` = network failure; `{ok:false}` = denied.
export async function leagueState(l: MyLeague): Promise<any> {
  try { const r = await fetch(`/api/league/${l.code}/state`, { headers: lhead(l) }); return await r.json().catch(() => ({ ok: false })); } catch { return null; }
}
export async function leagueAdmin(l: MyLeague, op: string, body: Record<string, any>): Promise<any> {
  try { const r = await fetch(`/api/league/${l.code}/admin`, { method: "POST", headers: lhead(l), body: JSON.stringify({ op, ...body }) }); return await r.json().catch(() => ({ ok: false, error: "Something went wrong" })); }
  catch { return { ok: false, error: "You're offline — try again." }; }
}

export const localDateOf = (ts: number) => { const d = new Date(ts); const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

// Submit a round to a league. The server reads the round's authoritative scores from its GolfRound and files
// each matched member's card under the league event scheduled for the round's date.
export async function submitRoundToLeague(code: string, roundCode: string, date: number = Date.now()): Promise<{ ok: boolean; matched: number; message: string }> {
  const l = getLeagues().find((x) => x.code === code);
  try {
    const r = await fetch(`/api/league/${code}/submit`, { method: "POST", headers: lhead(l), body: JSON.stringify({ roundCode, localDate: localDateOf(date) }) });
    const d: any = await r.json().catch(() => ({}));
    if (!d.ok) return { ok: false, matched: 0, message: d.message || (r.status === 403 ? "Rejoin this league to submit rounds." : "Couldn't submit. Try again.") };
    const parts = [`Submitted — ${d.matched} member${d.matched === 1 ? "" : "s"} recorded for ${d.eventDate}.`];
    if (d.incomplete?.length) parts.push(`${d.incomplete.length} card${d.incomplete.length === 1 ? " is" : "s are"} not finished yet.`);
    if (d.kept?.length) parts.push(`${d.kept.join(", ")} already ha${d.kept.length === 1 ? "s" : "ve"} a result this week.`);
    return { ok: true, matched: d.matched, message: parts.join(" ") };
  } catch { return { ok: false, matched: 0, message: "Couldn't submit. Try again." }; }
}
// Back-compat shape for older call sites: returns matched count, or -1 on failure. Client totals are ignored.
export async function submitToLeague(code: string, roundCode: string, date: number, _entries?: unknown): Promise<number> {
  const r = await submitRoundToLeague(code, roundCode, date);
  return r.ok ? r.matched : -1;
}
