import { getAccount, authHeaders } from "./account";
import { learnArchived } from "./archive";
import { compFetch, isSbxRefusal, sbxCompKnown } from "./sandboxPass"; // GAP-4a
import { currentAcct, isGrant, keepStaffGrant } from "./compContext"; // CTX9

// Standing leagues (P4). A league lives server-side in its League Durable Object (keyed by a short code); the
// device keeps the list of leagues it belongs to plus its private credentials for each:
//   memberToken  — proves this device is a member (view standings, submit rounds)
//   adminSecret  — the league admin's credential (edit seasons, events, roster, subs, results)
// All computation (results, flights, weekly leaderboards, season standings) is done by the server through the
// pure leagueCore module, so every screen shows the same authoritative numbers.

// CTX9: `acct` = the account this personal entry belongs to (absent = made while signed out: the device's).
// `_mgmt` is never stored: it marks an in-memory league opened in the Course Management context (lib/compContext).
export type MyLeague = { code: string; name: string; memberId: string; memberToken?: string; adminSecret?: string; acct?: string; _mgmt?: boolean };

// CTX9 — gs:leagues is the PERSONAL list only (participation + leagues the golfer organizes privately). Club staff grants
// ("fsg_…") never belong here (they live in lib/compContext's account-scoped store); one found here is never returned
// or written back. Each account sees its own entries plus the device's signed-out ones; other accounts' entries stay
// stored, untouched, for when they sign back in.
function rawLeagues(): MyLeague[] { try { const v = JSON.parse(localStorage.getItem("gs:leagues") || "[]"); return Array.isArray(v) ? v.filter((x) => x && x.code) : []; } catch { return []; } }
const visibleTo = (l: MyLeague, acct: string) => !l.acct || l.acct === acct;
function clean(l: MyLeague): MyLeague { const { _mgmt, ...o } = l; if (isGrant(o.adminSecret)) delete o.adminSecret; return o; }
export function getLeagues(): MyLeague[] { migrateStaffLeagues(); const a = currentAcct(); return rawLeagues().filter((l) => visibleTo(l, a)).map(clean); } // CTX9: migrate first (idempotent, a no-op once clean)
export function saveLeagues(ls: MyLeague[]) {
  migrateStaffLeagues(); const a = currentAcct();
  const hidden = rawLeagues().filter((l) => !visibleTo(l, a)); // other accounts' entries are kept as they are
  try { localStorage.setItem("gs:leagues", JSON.stringify([...ls.map(clean), ...hidden])); } catch { /* */ }
}
function remember(l: MyLeague) {
  const prev = getLeagues().find((x) => x.code === l.code); const ls = getLeagues().filter((x) => x.code !== l.code);
  const acct = prev ? prev.acct : currentAcct() || undefined; // CTX9: a new entry belongs to the signed-in account
  ls.unshift(clean({ ...prev, ...l, ...(acct ? { acct } : {}) })); saveLeagues(ls);
  // GAP-4b: the account's list follows. A GS2 Test Golf Club league stays on this device only (test data never joins the account record).
  if (acct && acct === currentAcct() && !sbxCompKnown(l.code)) acctLeague("PUT", l.code, l.name || prev?.name || "");
}
export function forgetLeague(code: string) {
  const was = getLeagues().find((l) => l.code === code);
  saveLeagues(getLeagues().filter((l) => l.code !== code));
  if (was && was.acct && was.acct === currentAcct()) acctLeague("DELETE", code, ""); // GAP-4b: leaving on one device leaves on all
}

// GAP-4b — "My leagues" follows the account. The account keeps only { code, name } for each league (never a roster or
// commissioner credential). A device that does not hold a listed league yet re-attaches through the league's OWN
// account check (attachLeague: the roster spot this account already has, or its commissioner role), so the list can
// never give access the league itself would not. Fire-and-forget writes: a failed one is repaired by the next sync.
function acctLeague(method: "PUT" | "DELETE", code: string, name: string) {
  if (!getAccount()) return;
  fetch("/api/account/league", { method, headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ code, name }) })
    .then((r) => { if (method === "PUT" && r.status === 410) dropLeagueHere(code); }).catch(() => {}); // P15-E: the league was deleted
}
/** P15-E — a deleted league leaves this device's list, whoever held it. */
export function dropLeagueHere(code: string): void {
  try { localStorage.setItem("gs:leagues", JSON.stringify(rawLeagues().filter((l) => String(l.code).toUpperCase() !== code.toUpperCase()))); } catch { /* */ }
}
let leagueSyncing: Promise<boolean> | null = null;
/** Reconcile this device's league list with the account's. Resolves true when the device's list changed. */
export function syncAccountLeagues(): Promise<boolean> {
  if (leagueSyncing) return leagueSyncing;
  const run = async (): Promise<boolean> => {
    const a = getAccount(); if (!a) return false;
    let cloud: { code: string; name: string }[] = [];
    try { const r = await fetch("/api/account/leagues", { headers: authHeaders(), cache: "no-store" }); if (!r.ok) return false; cloud = ((await r.json()) as any).leagues || []; } catch { return false; }
    if (getAccount()?.id !== a.id) return false; // the account changed while we asked
    learnArchived("league", cloud);
    const mine = getLeagues();
    for (const l of mine) if (l.acct === a.id && !sbxCompKnown(l.code) && !cloud.some((c) => c.code === l.code)) acctLeague("PUT", l.code, l.name); // leagues joined before this build
    let changed = false;
    for (const c of cloud.slice(0, 30)) {
      if (!/^[A-Z0-9]{4,8}$/.test(String(c.code)) || mine.some((l) => l.code === c.code)) continue;
      const l = await attachLeague(c.code);
      if (getAccount()?.id !== a.id) return changed;
      if (l) changed = true;
    }
    return changed;
  };
  leagueSyncing = run().finally(() => { leagueSyncing = null; });
  return leagueSyncing;
}

// `x-league-client: 2` declares this client: the server then REQUIRES the week revision (ifRev) on every week
// change it makes, so a stale screen can never overwrite a newer change (older clients keep the optional check).
const lhead = (l: Partial<MyLeague> | null | undefined): Record<string, string> => ({
  "content-type": "application/json",
  "x-league-client": "2",
  ...(l?.memberToken ? { "x-league-token": l.memberToken } : {}),
  ...(l?.adminSecret ? { "x-league-admin": l.adminSecret } : {}),
  ...(getAccount() ? authHeaders() : {}), // [COMMISH] league commissioners are accounts (verified per request)
  "x-gs-ctx": l?._mgmt ? "mgmt" : "golfer", // CTX9: outside Course Management a club league never takes the staff lane
});
export const leagueHeaders = lhead; // [COMMISH]
export const rememberLeague = (l: MyLeague) => remember(l); // [COMMISH]

export type JoinResult = { ok: true; memberId: string; memberToken: string; name: string } | { ok: false; error: string };
// Joining by code creates a NEW roster position (or re-attaches a signed-in account to its own position). An
// existing roster position is taken only with the admin-issued invite (`claim`).
export async function joinLeague(code: string, name: string, hcp?: number | null, claim?: string): Promise<JoinResult> {
  try {
    const r = await compFetch(`/api/league/${code}/join`, { method: "POST", headers: { "content-type": "application/json", ...(getAccount() ? authHeaders() : {}), "x-gs-ctx": "golfer" /* P15-E: joining is always the golfer's own act */ }, body: JSON.stringify({ name, hcp: hcp ?? null, ...(claim ? { claim } : {}) }) });
    const d: any = await r.json().catch(() => ({}));
    return d.ok ? d : { ok: false, error: d.error || "failed" };
  } catch { return { ok: false, error: "offline" }; }
}

export async function joinLeagueByCode(code: string, name: string, hcp?: number | null): Promise<MyLeague | { error: string } | null> {
  const info = await leagueInfo(code);
  if (!info || !info.ok) return info?.error === "deleted" ? { error: "deleted" } : null;
  const j = await joinLeague(code, name, hcp);
  if (!j.ok) return { error: j.error };
  const l: MyLeague = { code, name: info.name, memberId: j.memberId, memberToken: j.memberToken };
  remember(l);
  return l;
}

// WSF — leagues follow the account: a signed-in golfer who opens their league on a device that does not have it yet
// (a link, a second phone, a desktop) is re-attached to the roster spot their account already holds, and a
// commissioner account gets its league back. It never creates a roster spot and never takes one by name; an account
// with no place in the league gets nothing (the screen then offers the ordinary join).
export async function attachLeague(code: string): Promise<MyLeague | null> {
  if (!getAccount() || !/^[A-Z0-9]{4,6}$/.test(code)) return null;
  try {
    const info = await leagueInfo(code); if (!info || !info.ok) return null;
    const r = await compFetch(`/api/league/${code}/join`, { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, body: JSON.stringify({ attachOnly: true }) });
    const j: any = await r.json().catch(() => ({}));
    let l: MyLeague | null = j && j.ok && j.memberId ? { code, name: info.name || code, memberId: j.memberId, memberToken: j.memberToken } : null;
    if (!l) { // no roster spot: a commissioner is recognised by the account alone (verified on every request)
      const s: any = await (await compFetch(`/api/league/${code}/state`, { headers: lhead({}) })).json().catch(() => ({}));
      if (s && s.ok && s.role === "admin") l = { code, name: info.name || code, memberId: "" };
    }
    if (l) remember(l);
    return l;
  } catch { return null; }
}

// Take a roster position with an admin-issued invite (link / QR / code).
export async function claimInfo(code: string, claim: string): Promise<{ ok: boolean; league?: string; name?: string; error?: string } | null> {
  try { const r = await compFetch(`/api/league/${code}/claim-info`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ claim }) }); return (await r.json().catch(() => ({ ok: false }))) as any; } catch { return null; }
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
  try { const r = await compFetch(`/api/league/${l.code}/link`, { method: "POST", headers: { ...lhead(l), ...authHeaders() }, body: "{}" }); const d: any = await r.json().catch(() => ({})); return !!d.ok; } catch { return false; }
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
  try { const r = await compFetch(`/api/league/${l.code}/confirm`, { method: "POST", headers: { ...lhead(l), ...(getAccount() ? authHeaders() : {}) }, body: JSON.stringify({ eventId, accept, ifRev, idem: idemKey(), ...proof }) }); return (await r.json().catch(() => ({ ok: false }))) as any; }
  catch { return { ok: false, message: "You're offline — try again." }; }
}
// Admin: file a round into a chosen week by its round code (same server path as every submission: authoritative
// round state, eligibility, identity rules, audit). Unverified cards come back as pending suggestions to confirm.
export async function adminFileRound(l: MyLeague, roundCode: string, eventId: string, ifRev: number, override?: FileOverride[], reason?: string): Promise<any> {
  const code = roundCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  try {
    const r = await compFetch(`/api/league/${l.code}/submit`, { method: "POST", headers: lhead(l), body: JSON.stringify({ roundCode: code, eventId, ifRev, idem: idemKey(), ...(override?.length ? { override } : {}), ...(reason ? { reason } : {}), ...roundProof(code) }) });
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

/** GAP-4a — the server says this code is a GS2 Test Golf Club league that this caller may not open. */
export async function leagueTestOnly(code: string): Promise<boolean> {
  try { const r = await compFetch(`/api/league/${code}/info`); return isSbxRefusal(r.status, await r.json().catch(() => null)); } catch { return false; }
}
export async function leagueInfo(code: string): Promise<any> {
  try { const r = await compFetch(`/api/league/${code}/info`); return r.ok || r.status === 410 /* P15-E: deleted, and it says so */ ? await r.json() : null; } catch { return null; }
}
export async function leagueStandings(code: string): Promise<any> {
  try { const r = await compFetch(`/api/league/${code}/standings`, { headers: lhead(getLeagues().find((x) => x.code === code)) }); return r.ok ? await r.json() : null; } catch { return null; }
}
// Full league state (members, seasons, events, computed standings). `null` = network failure; `{ok:false}` = denied.
export async function leagueState(l: MyLeague): Promise<any> {
  try { const r = await compFetch(`/api/league/${l.code}/state`, { headers: lhead(l) }); return (await r.json().catch(() => ({ ok: false }))) as any; } catch { return null; }
}
export async function leagueAdmin(l: MyLeague, op: string, body: Record<string, any>): Promise<any> {
  try {
    const r = await compFetch(`/api/league/${l.code}/admin`, { method: "POST", headers: lhead(l), body: JSON.stringify({ op, ...body }) });
    const d: any = await r.json().catch(() => ({ ok: false, error: "Something went wrong" }));
    // P15-E — nobody types a reason to delete a week or a season; an older server that still wants one gets a standard line.
    if (d?.code === "reason_required" && !body.reason && (op === "season.delete" || op === "event.delete")) return leagueAdmin(l, op, { ...body, reason: "Deleted by the organizer" });
    return d;
  }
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
// WSF — how a filed card's event reads to the golfer: "Week 2 (Dec 14 – 20)", never a raw ISO date.
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dShort = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8)}` : d);
export function submitWhen(d: any): string {
  const a = String(d.windowStart || d.eventDate || ""), b = String(d.windowEnd || d.eventDate || "");
  const range = !a ? "" : a === b ? dShort(a) : a.slice(0, 7) === b.slice(0, 7) ? `${dShort(a)} – ${+b.slice(8)}` : `${dShort(a)} – ${dShort(b)}`;
  return d.eventName ? (range ? `${d.eventName} (${range})` : String(d.eventName)) : range;
}
export function submitMessage(d: any): string {
  const parts: string[] = [];
  const own = d.matched || 0; const when = submitWhen(d);
  parts.push(own ? `Submitted — ${own} card${own === 1 ? "" : "s"} recorded for ${when}.` : `Submitted for ${when}.`);
  // WSF — an off-date card (makeup / playing ahead / another day) waits for the COMMISSIONER, not for its golfer.
  const off: string[] = Array.isArray(d.offdate) ? d.offdate : [];
  const aid: string[] = Array.isArray(d.assisted) ? d.assisted : [];
  const others: string[] = (d.pending || []).filter((n: string) => !off.includes(n) && !aid.includes(n));
  if (off.length) {
    const kind = d.timing === "makeup" ? "Makeup round" : d.timing === "advance" ? "Played ahead" : "Played on another day";
    parts.push(`${kind}: the commissioner approves ${off.length === 1 ? `${off[0]}'s card` : `the cards of ${off.join(", ")}`} before ${plural(off.length, "it counts", "they count")}.`);
  }
  if (aid.length) parts.push(`Club suggestions were available in this round and the league doesn't allow them: the commissioner decides if ${aid.length === 1 ? `${aid[0]}'s card counts` : `the cards of ${aid.join(", ")} count`}.`);
  if (others.length) parts.push(`${others.join(", ")} ${plural(others.length, "needs", "need")} to confirm ${plural(others.length, "their card", "their cards")} in Leagues (or the admin confirms).`);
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
    const r = await compFetch(`/api/league/${code}/readiness`, { method: "POST", headers: lhead(l), body: JSON.stringify({ roundCode: rc, ...(dev ? { dev } : {}) }) });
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
  const send = () => compFetch(`/api/league/${code}/submit`, { method: "POST", headers: lhead(l), body });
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

// CTX9 — one-time, idempotent clean-up of the personal list on this device. Before CTX9, Course Management wrote club
// staff grants into gs:leagues (lib/facilityComp keepLeague), so club leagues showed in "My leagues".
//   - a grant found here moves to the signed-in account's staff store (signed out: it cannot be used without its
//     account anyway — the server binds it — so only the stray copy is removed);
//   - the entry STAYS in the personal list when it carries real participation (a roster position: memberId/memberToken);
//     otherwise it was a staff-only record and leaves the personal list (Course Management lists the club's leagues
//     from the server, so nothing is lost and the grant is re-issued there after a live role check).
// Never touches another account's entries, a private league's own admin secret, or a commissioner-account entry.
export function migrateStaffLeagues(): { moved: number; removed: number } {
  const all = rawLeagues(); const a = currentAcct(); let moved = 0, removed = 0, changed = false;
  const out: MyLeague[] = [];
  for (const l of all) {
    if (!isGrant(l.adminSecret) || !visibleTo(l, a)) { out.push(l); continue; }
    changed = true;
    if (a && keepStaffGrant("league", l.code, l.name, l.adminSecret!, undefined, a)) moved++;
    const { adminSecret: _g, ...rest } = l;
    if (l.memberId || l.memberToken) out.push(rest); else removed++;
  }
  if (changed) { try { localStorage.setItem("gs:leagues", JSON.stringify(out)); } catch { /* */ } }
  return { moved, removed };
}
// CTX9 — Package 7 stored a CLUB league's shared organizer secret (now retired by FACSEC8: it grants nothing) in the
// personal list. An entry with only an admin secret and no roster position is checked once against the league's public
// owner marker; a club league leaves the personal list (it is in Course Management). Offline / unknown: kept, retried.
export async function migrateLegacyClubLeagues(): Promise<number> {
  const KEY = "gs:ctx9:lgchecked";
  let done: string[] = []; try { done = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { done = []; }
  const cand = getLeagues().filter((l) => l.adminSecret && !l.memberId && !l.memberToken && !done.includes(l.code)).slice(0, 12);
  let removed = 0;
  for (const l of cand) {
    const info = await leagueInfo(l.code);
    if (!info || !info.ok) continue;
    done.push(l.code);
    if (info.owner?.kind === "facility") { saveLeagues(getLeagues().filter((x) => x.code !== l.code)); removed++; }
  }
  try { localStorage.setItem(KEY, JSON.stringify(done.slice(-200))); } catch { /* */ }
  return removed;
}

// P18 M6 — how joining stands: for a golfer with the link, and for those who run the league.
export type JoinLook = { name: string; how: "open" | "ask" | "closed"; full: boolean; mine?: "asked" | "waiting"; place?: number };
export type JoinView = { how: "open" | "ask" | "closed"; cap: number | null; waiting: { id: string; name: string; hcp: number | null; at: number }[] };
const joinAsk = async (code: string, body: any): Promise<any> => { try { const r = await compFetch(`/api/league/${code}/join`, { method: "POST", headers: { "content-type": "application/json", ...(getAccount() ? authHeaders() : {}), "x-gs-ctx": "golfer" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) }); return await r.json(); } catch { return null; } };
export async function joinLook(code: string): Promise<JoinLook | null> { const d = await joinAsk(code, { look: true }); return d?.ok && d.how ? d : null; }
export async function joinLeave(code: string): Promise<boolean> { const d = await joinAsk(code, { leave: true }); if (d?.ok) acctLeague("DELETE", code, ""); return !!d?.ok; }
/** A league this golfer waits for is on the account's list, so that it opens by itself, on any phone, once there is a place. */
export const fileWithAccount = (code: string, name: string): void => { if (!sbxCompKnown(code)) acctLeague("PUT", code, name); };
