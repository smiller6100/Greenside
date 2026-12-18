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

// `x-league-client: 2` declares this client: the server then REQUIRES the week revision (ifRev) on every week
// change it makes, so a stale screen can never overwrite a newer change (older clients keep the optional check).
const lhead = (l: Partial<MyLeague> | null | undefined): Record<string, string> => ({
  "content-type": "application/json",
  "x-league-client": "2",
  ...(l?.memberToken ? { "x-league-token": l.memberToken } : {}),
  ...(l?.adminSecret ? { "x-league-admin": l.adminSecret } : {}),
  ...(getAccount() ? authHeaders() : {}), // [COMMISH] league commissioners are accounts (verified per request)
});
export const leagueHeaders = lhead; // [COMMISH]
export const rememberLeague = (l: MyLeague) => remember(l); // [COMMISH]

export type JoinResult = { ok: true; memberId: string; memberToken: string; name: string } | { ok: false; error: string };
// Joining by code creates a NEW roster position (or re-attaches a signed-in account to its own position). An
// existing roster position is taken only with the admin-issued invite (`claim`).
export async function joinLeague(code: string, name: string, hcp?: number | null, claim?: string): Promise<JoinResult> {
  try {
    const r = await fetch(`/api/league/${code}/join`, { method: "POST", headers: { "content-type": "application/json", ...(getAccount() ? authHeaders() : {}) }, body: JSON.stringify({ name, hcp: hcp ?? null, ...(claim ? { claim } : {}) }) });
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

// Take a roster position with an admin-issued invite (link / QR / code).
export async function claimInfo(code: string, claim: string): Promise<{ ok: boolean; league?: string; name?: string; error?: string } | null> {
  try { const r = await fetch(`/api/league/${code}/claim-info`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ claim }) }); return (await r.json().catch(() => ({ ok: false }))) as any; } catch { return null; }
}
export async function joinByClaim(code: string, claim: string, hcp?: number | null): Promise<MyLeague | { error: string }> {
  const info = await claimInfo(code, claim);
  if (!info) return { error: "offline" };
  if (!info.ok) return { error: info.error || "claim_invalid" };
  const j = await joinLeague(code, "", hcp, claim);
  if (!j.ok) return { error: j.error };
  const l: MyLeague = { code, name: info.league || code, memberId: j.memberId, memberToken: j.memberToken };
  remember(l);
  return l;
}
export const inviteUrl = (code: string, claim: string) => `${location.origin}/#/leagues/claim/${code}/${claim}`;
// Associate this device's signed-in GS2 account with the member position it already holds.
export async function linkAccount(l: MyLeague): Promise<boolean> {
  if (!getAccount()) return false;
  try { const r = await fetch(`/api/league/${l.code}/link`, { method: "POST", headers: { ...lhead(l), ...authHeaders() }, body: "{}" }); const d: any = await r.json().catch(() => ({})); return !!d.ok; } catch { return false; }
}
// A member confirms (or rejects) the card a playing partner filed for them. Confirming needs proof that the card's
// round player is this golfer: the per-player key this device holds for that round player (and the host token if
// this device ran the round), or the signed-in account on a managed outing. The server verifies it with the round.
export async function confirmCard(l: MyLeague, eventId: string, accept: boolean, ifRev?: number, card?: { roundCode: string; playerId?: string | null }): Promise<{ ok: boolean; message?: string; error?: string }> {
  const proof: Record<string, string> = {};
  if (accept && card?.roundCode && card.playerId) {
    proof.roundCode = card.roundCode; proof.playerId = card.playerId;
    try {
      const sk = localStorage.getItem(`gs:sk:${card.roundCode}:${card.playerId}`); if (sk) proof.playerKey = sk;
      const host = localStorage.getItem(`gs:admin:${card.roundCode}`); if (host) proof.roundToken = host;
    } catch { /* */ }
  }
  try { const r = await fetch(`/api/league/${l.code}/confirm`, { method: "POST", headers: { ...lhead(l), ...(getAccount() ? authHeaders() : {}) }, body: JSON.stringify({ eventId, accept, ifRev, idem: idemKey(), ...proof }) }); return (await r.json().catch(() => ({ ok: false }))) as any; }
  catch { return { ok: false, message: "You're offline — try again." }; }
}
// Admin: file a round into a chosen week by its round code (same server path as every submission: authoritative
// round state, eligibility, identity rules, audit). Unverified cards come back as pending suggestions to confirm.
export async function adminFileRound(l: MyLeague, roundCode: string, eventId: string, ifRev: number, override?: FileOverride[], reason?: string): Promise<any> {
  const code = roundCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  try {
    const r = await fetch(`/api/league/${l.code}/submit`, { method: "POST", headers: lhead(l), body: JSON.stringify({ roundCode: code, eventId, ifRev, idem: idemKey(), ...(override?.length ? { override } : {}), ...(reason ? { reason } : {}), ...roundProof(code) }) });
    return await r.json().catch(() => ({ ok: false, message: "Something went wrong" }));
  } catch { return { ok: false, message: "You're offline — try again." }; }
}
const idemKey = () => (crypto?.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2));
const deviceTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; } };

export async function createLeague(leagueName: string, playerName: string, hcp?: number | null): Promise<MyLeague | null> {
  try {
    const r = await fetch("/api/league/create", { method: "POST", headers: { "content-type": "application/json", ...(getAccount() ? authHeaders() : {}) }, body: JSON.stringify({ name: leagueName, tz: deviceTz(), creatorName: playerName }) }); // [COMMISH]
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
  try { const r = await fetch(`/api/league/${code}/standings`, { headers: lhead(getLeagues().find((x) => x.code === code)) }); return r.ok ? await r.json() : null; } catch { return null; }
}
// Full league state (members, seasons, events, computed standings). `null` = network failure; `{ok:false}` = denied.
export async function leagueState(l: MyLeague): Promise<any> {
  try { const r = await fetch(`/api/league/${l.code}/state`, { headers: lhead(l) }); return (await r.json().catch(() => ({ ok: false }))) as any; } catch { return null; }
}
export async function leagueAdmin(l: MyLeague, op: string, body: Record<string, any>): Promise<any> {
  try { const r = await fetch(`/api/league/${l.code}/admin`, { method: "POST", headers: lhead(l), body: JSON.stringify({ op, ...body }) }); return await r.json().catch(() => ({ ok: false, error: "Something went wrong" })); }
  catch { return { ok: false, error: "You're offline — try again." }; }
}

export const localDateOf = (ts: number) => { const d = new Date(ts); const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

// Submit a round to a league. The server reads the round's authoritative scores from its GolfRound and files
// each matched member's card under the league event scheduled for the round's date.
// The device's round identity travels with the submission so the server can VERIFY who the submitter is in the
// round: the player this device marked as "me", that player's per-player key, and the host token if this device
// created the round. The server checks them against the round itself; nothing here is trusted on its own.
function roundProof(roundCode: string): Record<string, string> {
  try {
    const me = localStorage.getItem(`gs:me:${roundCode}`) || "";
    const out: Record<string, string> = {};
    if (me) { out.asPlayerId = me; const sk = localStorage.getItem(`gs:sk:${roundCode}:${me}`); if (sk) out.playerKey = sk; }
    const host = localStorage.getItem(`gs:admin:${roundCode}`); if (host && me) out.roundToken = host;
    return out;
  } catch { return {}; }
}
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
// WS-LG: golfers the league didn't file because their card isn't ready on the round (server's per-golfer reasons).
export const notReadyText = (list: { message: string }[]) => `Not filed yet: ${list.map((g) => g.message).join(" ")}`;
export type FileOverride = "date" | "tee" | "incomplete" | "unsynced" | "unverified";
export function submitMessage(d: any): string {
  const parts: string[] = [];
  const own = d.matched || 0;
  parts.push(own ? `Submitted — ${own} card${own === 1 ? "" : "s"} recorded for ${d.eventDate}.` : `Submitted for ${d.eventDate}.`);
  if (d.pending?.length) parts.push(`${d.pending.join(", ")} ${plural(d.pending.length, "needs", "need")} to confirm ${plural(d.pending.length, "their card", "their cards")} in Leagues (or the admin confirms).`);
  if (d.incomplete?.length) parts.push(`${d.incomplete.length} card${d.incomplete.length === 1 ? " is" : "s are"} not finished yet.`);
  if (d.kept?.length) parts.push(`${d.kept.join(", ")} already ${plural(d.kept.length, "has", "have")} a card from another round this week.`);
  if (d.conflicts?.length) parts.push(`${d.conflicts.join(", ")} ${plural(d.conflicts.length, "is", "are")} already matched to another member.`);
  if (d.notReady?.length) parts.push(notReadyText(d.notReady)); // WS-LG
  if (d.unverified?.length) parts.push(`Filed while a phone in the round hadn't checked in (${d.unverified.join(", ")}); noted in the week's history.`); // LGCID
  return parts.join(" ");
}
const myDev = () => { try { return localStorage.getItem("gs:deviceId") || ""; } catch { return ""; } };
// LGCID — the round's readiness without filing anything: confirmed / unsynced / unknown (plus incomplete, conflict),
// with one honest summary line. This phone is left out (its own outbox is checked in the app).
export async function fetchReadiness(league: string | MyLeague, roundCode: string): Promise<any | null> {
  const l = typeof league === "string" ? getLeagues().find((x) => x.code === league) : league;
  const code = l?.code || "";
  const rc = roundCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!l || rc.length < 3) return null;
  try {
    const dev = myDev();
    const r = await fetch(`/api/league/${code}/readiness`, { method: "POST", headers: lhead(l), body: JSON.stringify({ roundCode: rc, ...(dev ? { dev } : {}) }) });
    const d: any = await r.json().catch(() => null);
    return d && d.ok ? d.readiness : null;
  } catch { return null; }
}
// LGCID — when every golfer is held only because a phone hasn't checked in, one short line instead of a repeated
// per-golfer reason (the readiness line above it already names the phone and when it was last seen).
export function refusalMessage(d: any): string {
  const g: any[] = Array.isArray(d?.golfers) ? d.golfers : [];
  if (d?.error === "card_not_ready" && g.length && g.every((x) => x.reason === "device_unknown"))
    return `Not filed yet: the cards are complete on the server, but a phone in the round hasn't checked in, so scores still on it can't be ruled out. Ask its owner to open the round, or file anyway.`;
  return d?.message || "";
}
export async function submitRoundToLeague(code: string, roundCode: string, date: number = Date.now(), opts: { ack?: boolean; eventId?: string | null } = {}): Promise<{ ok: boolean; matched: number; message: string; partial?: boolean; canAck?: boolean; readiness?: any }> {
  const l = getLeagues().find((x) => x.code === code);
  // WS-LG: this phone's device id, so the league ignores only THIS phone's own unsynced-score report (Round.tsx has
  // just checked this phone's outbox); every other phone's report still blocks filing.
  const dev = myDev();
  // LGCID: `ack` = the golfer chose to file although a phone in the round hasn't checked in (recorded in the history).
  const body = JSON.stringify({ roundCode, localDate: localDateOf(date), idem: idemKey(), ...roundProof(roundCode), ...(dev ? { dev } : {}), ...(opts.ack ? { override: ["unverified"] } : {}), ...(opts.eventId ? { eventId: opts.eventId } : {}) }); // LGDASH9: a league-started round names its week
  const send = () => fetch(`/api/league/${code}/submit`, { method: "POST", headers: lhead(l), body });
  try {
    // One automatic retry on a dropped connection, with the SAME idempotency key (never double-files).
    const r = await send().catch(() => send());
    const d: any = await r.json().catch(() => ({}));
    const canAck = Array.isArray(d.canOverride) && d.canOverride.includes("unverified");
    if (!d.ok) return { ok: false, matched: 0, message: refusalMessage(d) || (r.status === 403 ? "Rejoin this league to submit rounds." : "Couldn't submit. Try again."), canAck, readiness: d.readiness };
    return { ok: true, matched: d.matched, message: submitMessage(d), partial: !!d.notReady?.length, canAck, readiness: d.readiness };
  } catch { return { ok: false, matched: 0, message: "Couldn't submit. Try again." }; }
}
// Back-compat shape for older call sites: returns matched count, or -1 on failure. Client totals are ignored.
export async function submitToLeague(code: string, roundCode: string, date: number, _entries?: unknown): Promise<number> {
  const r = await submitRoundToLeague(code, roundCode, date);
  return r.ok ? r.matched : -1;
}
