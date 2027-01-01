// Tournaments — client calls. No authority lives here: the server (worker/tournament.ts inside the round's
// GolfRound object) decides everything; the UI only hides controls the server would refuse anyway.
import { authHeaders, getAccount } from "./account";
import { isCmAddress } from "./navRoutes"; // P13-NAV
import type { TourConfig, TourStatus, Board, EntryStatus, AggBoard, RoundStatus, Playoff, CutRule, HcpSource } from "./tournament";

export interface TourEntryView {
  pid: string; name: string; kind: "account" | "guest" | "staff"; status: EntryStatus; reason: string | null; wait: boolean; checkedIn: boolean;
  hcpIndex: number | null; hcpSource?: HcpSource; courseHcp: number; playingHcp: number; flight: string | null; group: string | null;
  cut?: { after: number; made: boolean } | null;
  penalties: { id: string; strokes: number; hole: number | null; reason: string; at: number; round?: number }[];
  teeTime?: number | null; scores?: Record<string, number>; owner?: string; thru?: number;
  round?: number; roundCode?: string; canScoreNow?: boolean;
  start?: string | null; waitPos?: number;           // T3: my group's starting hole label; my place on the waitlist
  showName?: boolean; seriesLinked?: boolean;         // WS-T5: name consent for public boards; series pass linked
}
export interface TourRoundView {
  n: number; code: string; status: RoundStatus; startsAt: number | null; startedAt: number | null; completedAt: number | null;
  course: { name: string; teeName: string | null; holes: number; par: number } | null;
  count: number | null; shortReason: string | null; suspended: { at: number; reason: string } | null; cancelled: { at: number; reason: string } | null; pending: boolean;
  // Integrity 3 — delivery of the parent's latest change to this round's scoring gate (rounds 2+). Round 1 is atomic.
  gate?: { seq: number; ack: number; pending: boolean; status?: string; since?: number; ackAt?: number | null; lastErr?: string | null; tries?: number; effectiveBy?: number | null; atomic: boolean } | null;
}
// ---- WS-T5 view shapes
export type NamesMode = "full" | "initials" | "consent";
export interface BracketCellView { id: string; round: number; slot: number; a: string | null; b: string | null; winner: string | null; bye: boolean; label: string; needs: "decision" | null; holesPlayed: number; leader: string | null; phase: "upcoming" | "live" | "final" | null;
  decision: { how: "concession" | "extra-holes" | "committee"; holes: number | null; reason: string | null; conceded: string | null; byGolfer?: boolean } | null;
  conflicts?: { side: string; hole: number; cards: TeamBallCardView[] }[] } // WHS8 — foursomes: partners' cards disagree (committee only)
export interface TeamBallCardView { pid: string; name: string; v: number | null } // WHS8
// T6 — the live match a golfer is playing (Round screen totals card) and their own concession window
export interface LiveMatchView { round: number; roundCode: string | null; sides: { A: string[]; B: string[] }; mySide: "A" | "B"; ch: Record<string, number>; count: number | null; decided: { won: boolean; label: string } | null; concede: { pid: string; undoUntil: number } | null;
  calc?: string; calcV?: string; fsRes?: Record<string, Record<string, any>>; conflicts?: { hole: number; cards: TeamBallCardView[] }[] } // WHS8
export interface MatchView {
  rule: { allowance: number; method: "low" | "full" | "gross"; seeding: "handicap" | "entry" | "random" | "manual"; kind?: "singles" | "fourball" | "foursomes"; selfConcede?: boolean };
  mySide?: string;                                   // T6 — four-ball: my pair's bracket side
  pairs?: Record<string, string[]>; pairMode?: string | null;   // T6 — four-ball pairs (side id -> golfers)
  seeded: boolean; stale: boolean; mode: string | null; seeds: string[]; names: Record<string, string>;
  bracket: { rounds: number; names: string[]; champion: string | null; matches: BracketCellView[][] } | null;
  me?: { progress: string; matchId: string | null; opponent: string | null; bye: boolean; label: string; leader: string | null; round: string | null; won?: boolean | null; opp?: string | null; live?: LiveMatchView };
}
export interface TeamRowView { id: string; group: string; pids: string[]; name: string; members: { pid: string; name: string }[]; thru: number; complete: boolean; gross: number; net: number; toPar: number; hcp: number | null; strokes: Record<string, number>; pos: number | null; posLabel: string; out: boolean; conflicts: number[] }
export interface TeamView { rule: { kind: "fourball" | "aggregate" | "scramble"; size: 2 | 4; allowance: number[] }; label: string; ruleText: string; allowanceText: string;
  boards: { competition: "gross" | "net"; rows: TeamRowView[] }[]; teams: { id: string; group: string; pids: string[]; name: string }[]; mine?: string | null;
  // T6 — team events over several rounds: per-round boards (official snapshot once a round closes), teams fixed after round 1
  multi?: boolean; fixed?: boolean; official?: { version: number; at: number } | null;
  rounds?: { n: number; status: string; official: boolean; at: number | null; boards: { competition: "gross" | "net"; rows: TeamRowView[] }[] }[] }

export interface TourView {
  ok: boolean; error?: string; code: string; env: string; status: TourStatus; rev: number; cfg: TourConfig; regOpen: boolean;
  live?: { t: string; exp: number };   // SPECT — ticket for the live board socket
  frozen: { at: number; method: "whs" | "index"; allowance: number; maxHcp: number; format: TourConfig["format"]; tieBreak: TourConfig["tieBreak"]; flights: TourConfig["flights"]; course: TourConfig["course"] } | null;
  suspended: { at: number; reason: string } | null; cancelled: { at: number; reason: string } | null; startedAt: number | null;
  counts: { entered: number; waitlist: number; checkedIn: number };
  groups: { group: string; teeTime: number | null; start: string | null; players: { pid: string; name: string; playingHcp: number; checkedIn: boolean }[]; match?: { id: string; bye: boolean; label: string }; teams?: { id: string; pids: string[] }[] }[];
  boards: Board[]; official: { version: number; at: number; reason?: string; boards: Board[]; agg?: AggBoard[] | null; rule?: string | null } | null;
  field: { pid: string; name: string; playingHcp: number; flight: string | null; group: string | null; status: EntryStatus; cut?: { after: number; made: boolean } | null }[];
  rounds: TourRoundView[]; cur: number; multi: boolean; agg: AggBoard[] | null; playoffs: Playoff[]; shortRule: string[];
  officialLog: { version: number; at: number; kind: string; reason?: string | null }[];
  // P0-TOUR — corrections an interruption left unfinished (staff only); "Retry now" finishes them exactly once.
  pendingCorrections?: { correctionId: string; pid: string; name: string; round: number; hole: number; to: number | null; at: number }[];
  cutRule: CutRule | null; cutText: string | null; hcpSources?: Record<string, number>;
  playoffCandidates?: { competition: "gross" | "net"; flight: string | null; pos?: number; pids: string[] }[];
  // T3/T4
  start?: { type: "tee" | "split" | "shotgun"; waves: 1 | 2; waveGap: number; summary: string };
  firstHole?: number; eligibilityText?: string | null; series?: string | null;
  waitlist?: { pid: string; name: string; pos: number; hcpIndex: number | null }[];
  subs?: { at: number; by: string; out: { pid: string; name: string }; in: { pid: string; name: string }; group: string | null; reason: string }[];
  skins?: { competition: "gross" | "net"; round: number; settled: number; holes: { num: number; settled: boolean; winner: string | null; winnerName: string | null; score: number | null; tie: number }[]; leaders: { pid: string; name: string; skins: number }[] };
  courses?: { n: number; name: string; teeName: string | null }[];
  // WS-T5 — manual pairing locks, match play knockout, team boards, sharing (spectator link / display / privacy)
  locks?: string[]; seats?: Record<string, number>;
  match?: MatchView; team?: TeamView;
  share?: { names: NamesMode; display?: boolean; spectator?: boolean; spectatorAt?: number | null };
  me: TourEntryView | null;
  privacy?: { names: NamesMode; you: "entrant" | "visitor" };   // T6 — present when names were masked for this viewer
  staffOf?: boolean; // P13-NAV — golfer page: this account runs the event for its club (from Course Management, not here)
  role?: string | null; canManage?: boolean; canBoard?: boolean; orgId?: string | null;
  owner?: { kind: "golfer" | "facility"; facilityId?: string }; organizer?: boolean; // COURSE-COMP — who runs it; true for a private event's organizer
  roster?: TourEntryView[]; audit?: { id: number; at: number; actor: string | null; action: string; detail: any }[];
  unsettled?: { pid: string; name: string; missing: number[] }[];
}

const json = { "content-type": "application/json" };
const guestKey = (code: string) => `gs:tour:guest:${code}`;
export function guestPass(code: string): { pid: string; token: string } | null {
  try { const g = JSON.parse(localStorage.getItem(guestKey(code)) || "null"); return g && g.pid && g.token ? g : null; } catch { return null; }
}
function guestHeaders(code: string): Record<string, string> {
  const g = guestPass(code);
  return g ? { "x-tour-guest-pid": g.pid, "x-tour-guest": g.token } : {};
}
const newToken = () => { const b = new Uint8Array(32); crypto.getRandomValues(b); return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""); };

// Tournaments this device has opened (for the hub's "My tournaments").
export type KnownTour = { code: string; name: string; startsAt: number | null; status?: TourStatus };
export function knownTournaments(): KnownTour[] { try { return JSON.parse(localStorage.getItem("gs:tournaments") || "[]"); } catch { return []; } }
// CTX9 — a club tournament viewed by staff who are not entered in it is Course Management work, not "My tournaments".
// (A golfer-organized private event, an entry, or a plain code/link view by a golfer stays personal.)
export const staffOnlyView = (v: { owner?: { kind: string } | null; role?: string | null; staffOf?: boolean; me?: unknown }) => v.owner?.kind !== "golfer" && (!!v.role || !!v.staffOf) && !v.me;
// P13-NAV — outside Course Management a club's staff see their club's event as any golfer does (the address decides,
// lib/navRoutes). The server is asked for the golfer's view; personalView() says the same of an answer from an older
// server that ignores the header. A golfer's own private event keeps its organizer.
const ctxHead = (): Record<string, string> => (isCmAddress(location.hash) ? {} : { "x-gs-ctx": "golfer" });
export function personalView(v: TourView): TourView {
  if (v.owner?.kind === "golfer" || !v.role) return v;
  return { ...v, role: null, canManage: false, canBoard: false, staffOf: true };
}
export function forgetTournament(code: string) { try { localStorage.setItem("gs:tournaments", JSON.stringify(knownTournaments().filter((x) => x.code !== code))); } catch { /* */ } }
export function rememberTournament(t: KnownTour) {
  try { const list = knownTournaments().filter((x) => x.code !== t.code); list.unshift(t); localStorage.setItem("gs:tournaments", JSON.stringify(list.slice(0, 30))); } catch { /* */ }
}

// SPECT — repeat reads send If-None-Match: an unchanged view costs a 304 and no body. `fresh` skips it (a new live
// ticket is wanted).
const viewTags = new Map<string, { etag: string; data: any }>();
export async function getTournament(code: string, opts?: { fresh?: boolean }): Promise<TourView | { ok: false; error: string; status?: number }> {
  try {
    const h: Record<string, string> = { ...authHeaders(), ...guestHeaders(code), ...ctxHead() };
    const key = `${code}|${h["x-gs-ctx"] || ""}|${h["x-account-id"] || ""}|${h["x-tour-guest-pid"] || ""}`;
    const prev = opts?.fresh ? undefined : viewTags.get(key);
    const r = await fetch(`/api/tournament/${encodeURIComponent(code)}`, { headers: prev ? { ...h, "if-none-match": prev.etag } : h, cache: "no-store" });
    if (r.status === 304 && prev) return prev.data;
    const d: any = await r.json().catch(() => ({}));
    const tag = r.headers.get("etag");
    if (d.ok && tag) { viewTags.set(key, { etag: tag, data: d }); if (viewTags.size > 20) viewTags.delete(viewTags.keys().next().value as string); }
    return d.ok ? d : { ok: false, error: d.error || "not-found", status: r.status };
  } catch { return { ok: false, error: "offline" }; }
}
// COURSE-COMP — orgId "private" creates a golfer-organized tournament (no club; the course is only where it's played).
export const PRIVATE_ORG = "private";
export async function createTournament(orgId: string, cfg: Partial<TourConfig>): Promise<{ ok: boolean; code?: string; error?: string }> {
  try { return await (await fetch(orgId === PRIVATE_ORG ? "/api/tournaments/private" : `/api/org/${encodeURIComponent(orgId)}/tournament`, { method: "POST", headers: { ...authHeaders(), ...json }, body: JSON.stringify({ cfg }) })).json(); }
  catch { return { ok: false, error: "offline" }; }
}
// T3 — run an event again: a copy of THIS club's event (course, rules, rounds) on a new date. Server-checked.
export async function duplicateTournament(orgId: string, from: string, cfg: { name?: string; startsAt?: number | null }): Promise<{ ok: boolean; code?: string; error?: string }> {
  try { return await (await fetch(`/api/org/${encodeURIComponent(orgId)}/tournament`, { method: "POST", headers: { ...authHeaders(), ...json }, body: JSON.stringify({ from, cfg }) })).json(); }
  catch { return { ok: false, error: "offline" }; }
}
export interface SeriesView { ok: boolean; error?: string; series: string | null; events: { code: string; name: string; at: number; field: number }[]; upcoming?: { code: string; name: string; at: number }[];
  rows: SeriesRowView[];
  flights?: { name: string; rows: SeriesRowView[] }[] }   // WS-T5: per-flight standings
export interface SeriesRowView { key: string; name: string; points: number; events: number; wins: number; best: number | null; perEvent: Record<string, number | null>; pos: number; posLabel: string }
export async function getSeries(code: string): Promise<SeriesView | { ok: false; error: string }> {
  try { const d: any = await (await fetch(`/api/tournament/${encodeURIComponent(code)}/series`, { headers: { ...authHeaders(), ...ctxHead() }, cache: "no-store" })).json(); return d; }
  catch { return { ok: false, error: "offline" }; }
}
export async function tourAdmin(orgId: string, code: string, body: Record<string, unknown>): Promise<any> {
  try { const r = await fetch(!orgId || orgId === PRIVATE_ORG ? `/api/tournament/${encodeURIComponent(code)}/organize` /* COURSE-COMP: private organizer */ : `/api/org/${encodeURIComponent(orgId)}/tournament/${encodeURIComponent(code)}/admin`, { method: "POST", headers: { ...authHeaders(), ...json }, body: JSON.stringify(body) }); const d: any = await r.json().catch(() => ({})); return { status: r.status, ...d }; }
  catch { return { ok: false, error: "offline" }; }
}
export async function registerTournament(code: string, name: string, hcpIndex: number | null, hcpSource: "gs2" | "self" = "self"): Promise<any> {
  const signedIn = !!getAccount();
  let token = "", opId = "";
  if (!signedIn) {
    const prev = guestPass(code);
    token = prev?.token || newToken();
    opId = "dev:" + token.slice(0, 24);
  }
  try {
    const r = await fetch(`/api/tournament/${encodeURIComponent(code)}/register`, { method: "POST", headers: { ...authHeaders(), ...json, "x-gs-ctx": "golfer" /* P15-E: entering is the golfer's own act */ }, body: JSON.stringify({ name, hcpIndex, hcpSource, guestToken: token || undefined, opId: opId || undefined }) });
    const d: any = await r.json().catch(() => ({}));
    if (d.ok && !signedIn && d.pid) { try { localStorage.setItem(guestKey(code), JSON.stringify({ pid: d.pid, token })); } catch { /* */ } }
    return d;
  } catch { return { ok: false, error: "offline" }; }
}
export async function tourSelf(code: string, action: "checkin" | "withdraw"): Promise<any> {
  try { return await (await fetch(`/api/tournament/${encodeURIComponent(code)}/self`, { method: "POST", headers: { ...authHeaders(), ...guestHeaders(code), ...json }, body: JSON.stringify({ action }) })).json(); }
  catch { return { ok: false, error: "offline" }; }
}
// One tap: fetch MY scoring credential and open the everyday Round screen on this tournament's round.
export async function playTournament(code: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const d: any = await (await fetch(`/api/tournament/${encodeURIComponent(code)}/play`, { method: "POST", headers: { ...authHeaders(), ...guestHeaders(code), ...json }, body: "{}" })).json();
    if (!d.ok) return { ok: false, error: d.error };
    try {
      localStorage.setItem(`gs:me:${d.code}`, d.pid); localStorage.setItem(`gs:claimed:${d.code}`, "1"); localStorage.setItem(`gs:sk:${d.code}:${d.pid}`, d.sk);
      localStorage.removeItem(`gs:ended:${d.code}`);
      sessionStorage.setItem(`gs:openScore:${d.code}`, "1");
    } catch { /* */ }
    location.hash = `#/r/${d.code}`;
    return { ok: true };
  } catch { return { ok: false, error: "offline" }; }
}

// ---- WS-T5 — sharing, consent, series pass
export async function tourShare(orgId: string, code: string, body: Record<string, unknown>): Promise<any> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/tournament/${encodeURIComponent(code)}/share`, { method: "POST", headers: { ...authHeaders(), ...json }, body: JSON.stringify(body) }); const d: any = await r.json().catch(() => ({})); return { status: r.status, ...d }; }
  catch { return { ok: false, error: "offline" }; }
}
export async function tourConsent(code: string, on: boolean): Promise<any> {
  try { return await (await fetch(`/api/tournament/${encodeURIComponent(code)}/x/consent`, { method: "POST", headers: { ...authHeaders(), ...guestHeaders(code), ...json }, body: JSON.stringify({ on }) })).json(); }
  catch { return { ok: false, error: "offline" }; }
}
// A guest's device series pass: one random secret per device, sent (never stored server-side in the clear) so
// a guest's results in a club's series add up across events played on this device.
export function seriesPass(): string {
  try { let p = localStorage.getItem("gs:tour:seriesPass"); if (!p || !/^[0-9a-f]{64}$/.test(p)) { p = newToken(); localStorage.setItem("gs:tour:seriesPass", p); } return p; } catch { return newToken(); }
}
export async function linkSeriesPass(code: string): Promise<any> {
  if (!guestPass(code)) return { ok: false, error: "not-entered" };
  try { return await (await fetch(`/api/tournament/${encodeURIComponent(code)}/x/series-link`, { method: "POST", headers: { ...guestHeaders(code), ...json }, body: JSON.stringify({ proof: seriesPass() }) })).json(); }
  catch { return { ok: false, error: "offline" }; }
}
// T6 — concede MY match (my pair's in four-ball) from the phone; undo inside the window the server sets.
export async function tourConcede(code: string, body: { matchId?: string | null; confirm?: boolean; undo?: boolean }): Promise<any> {
  try { const r = await fetch(`/api/tournament/${encodeURIComponent(code)}/x/concede`, { method: "POST", headers: { ...authHeaders(), ...guestHeaders(code), ...json }, body: JSON.stringify(body) }); const d: any = await r.json().catch(() => ({})); return { status: r.status, ...d }; }
  catch { return { ok: false, error: "offline" }; }
}
// T6 — the round state read with this viewer's identity (names follow the organizer's setting).
export function roundHeaders(code: string): Record<string, string> { return { ...authHeaders(), ...guestHeaders(code) }; }
export async function fetchWatch(orgId: string, key: string): Promise<{ ok: boolean; status: number; data?: any }> {
  try { const r = await fetch(`/api/tournament/watch/${encodeURIComponent(orgId)}`, { headers: { "x-watch-key": key }, cache: "no-store" }); const d: any = await r.json().catch(() => ({})); return { ok: r.ok && d.ok, status: r.status, data: d }; }
  catch { return { ok: false, status: 0 }; }
}
/** GAP3 — the spectator page's extras: event branding and the course drawing (same key as the board). */
export async function fetchWatchExtras(orgId: string, key: string): Promise<{ ok: boolean; status: number; data?: any }> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/watch-extras`, { headers: { "x-watch-key": key }, cache: "no-store" }); const d: any = await r.json().catch(() => ({})); return { ok: r.ok && d.ok, status: r.status, data: d }; }
  catch { return { ok: false, status: 0 }; }
}
/** GAP3 — branding of the tournaments a clubhouse display shows, by board id. */
export async function fetchTvBrand(orgId: string, key: string): Promise<Record<string, any>> {
  try { const d: any = await (await fetch(`/api/org/${encodeURIComponent(orgId)}/tv-brand`, { headers: { "x-tv-key": key }, cache: "no-store" })).json(); return d && d.ok && d.brands ? d.brands : {}; } catch { return {}; }
}
export async function fetchTvTour(orgId: string, key: string | null): Promise<{ ok: boolean; status: number; data?: any }> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/tv-tour`, { headers: key ? { "x-tv-key": key } : authHeaders(), cache: "no-store" }); const d: any = await r.json().catch(() => ({})); return { ok: r.ok && d.ok, status: r.status, data: d }; }
  catch { return { ok: false, status: 0 }; }
}

export const ERR_TEXT: Record<string, string> = {
  "not-organizer": "Only the organizer can do that.", "not-private": "This event is run by its club.", // COURSE-COMP
  offline: "You're offline. Try again when you have signal.", "not-found": "We couldn't find that tournament.", deleted: "This tournament was deleted.", "staff-context": "Enter from your own Tournaments page.",
  "registration-closed": "Registration has closed.", full: "The field is full.", "identity-required": "Sign in or register as a guest.",
  "account-required": "This tournament needs a GS2 account to register.", "bad-name": "Enter your name (at least 2 letters).",
  "reason-required": "Add a short reason — it goes in the event history.", "rules-frozen": "The rules are locked once play has started.",
  "empty-field": "Add golfers before starting.", incomplete: "Finish the setup first.", "bad-transition": "That isn't available right now.",
  forbidden: "You don't have permission for that.", "not-a-member": "You're not on this club's staff.", "capacity-below-field": "The limit can't be below the current field.",
  "has-scores": "This golfer already has scores — use WD/DQ instead of moving them.", "use-wd-dq": "Play has started — withdraw or disqualify instead.",
  waitlisted: "You're on the waitlist — you'll get a tee time if a place opens.", "not-entered": "You're not entered in this tournament.",
  "too-early": "Check-in opens on the day of the event.", "rate-limited": "Too many requests — wait a moment and try again.",
  "rounds-remaining": "Rounds remain. Complete this round and start the next, or finalize as a shortened event.",
  "round-not-live": "That round isn't in play.", "round-not-complete": "Complete the current round first.", "round-unreachable": "That round couldn't be reached. Try again in a moment.", "correction-id-reused": "That correction was already started with different details. Close this and start it again.", "correction-pending": "Another correction isn't finished yet. Finish or discard it first.", "correction-written": "That correction already changed the card, so it can't be discarded. Finish it, then publish a further correction if needed.", "correction-discarded": "That correction was discarded. Start a new one if it's still needed.", "correction-committed": "That correction is already published.", "no-correction": "That correction is no longer pending.", "injected-crash": "The change didn't finish. Try again.",
  "not-tied": "Those golfers aren't tied for first.", "bad-playoff": "Choose at least two golfers.", "late-entry-closed": "Entries are closed after round 1.",
  "checkin-off": "Check-in isn't used for this tournament.",
  "index-too-high": "Your handicap index is above this event's limit.", "index-too-low": "Your handicap index is below this event's limit.",
  "index-required": "This event needs a handicap index to enter.", "full-needs-reason": "The field is full — add a reason to admit them anyway (the limit goes up by one).",
  fifo: "Golfers ahead of them on the waitlist — add a reason to admit them first.", "sub-closed": "Substitutions close once round 1 is complete.",
  "too-many-groups": "Too many groups for a shotgun on this course — use two waves or tee times.", "no-flights": "Set up flights first.",
  "not-waitlisted": "They're not on the waitlist.", "bad-source": "That event couldn't be copied.", "bad-holes": "Choose fewer holes than the full round.", "not-eligible": "You can't check in for this round.",
  // WS-T5
  "group-locked": "That group is locked. Unlock it first.", "same-group": "They're already in the same group.", "not-grouped": "Draw groups first.",
  "use-bracket": "Match play pairs golfers by the bracket — seed it instead.", "bracket-required": "Seed the bracket before starting.",
  "bracket-stale": "The field changed since seeding — seed the bracket again.", "bracket-too-small": "A bracket needs at least two golfers.",
  "bracket-too-large": "A bracket can hold up to 32 golfers (or 32 pairs).", "bracket-started": "The bracket is set once play starts.",
  "matches-undecided": "Some matches aren't decided yet.",
  "teamball-conflicts": "Partners' cards disagree on a foursomes hole. Resolve it (or have the pair correct a card) before closing the round.", // WHS8
  "no-conflict": "Those cards no longer disagree.", "not-foursomes": "Only for foursomes.", "bad-side": "Choose a pair in this match.", "bad-hole": "Choose a hole on this round's card.", "bad-score": "Enter a score from 1 to 20.", // WHS8 "not-halved": "Extra holes are only for a halved match.", "already-decided": "That match was already decided on the course.",
  "round-closed": "That bracket round is closed.", "not-for-match-play": "Not available in match play.", "no-decision": "Nothing to clear.",
  "bad-match": "That match isn't available.", "bad-player": "Choose a golfer in this match.", "rounds-from-bracket": "Rounds follow the bracket size.",
  "no-link": "There's no spectator link to revoke.",
  // T6
  "pairs-required": "Form the pairs first (every golfer in a pair).", "pairs-odd": "An odd number of golfers — add or remove one to make pairs.",
  "not-fourball": "Pairs are only for a better-ball knockout.", "concede-off": "The committee records concessions for this event.",
  "not-your-match": "You can only concede your own match.", "no-match": "You don't have a match to play right now.",
  "confirm-required": "Confirm the concession first.", "no-concession": "There's no concession of yours to withdraw.",
  "undo-window-closed": "The time to withdraw it has passed — ask the committee.", "already-started": "Play has already started.", "org-unreachable": "The club couldn't be reached. Try again.",
};
export const errText = (e?: string) => (e && ERR_TEXT[e]) || (e && e.startsWith("tournament-") ? "Not available at this stage of the event." : "Something went wrong. Try again.");

// TOUR7b: toLocale*String(…, options) builds a new Intl formatter on every call (the hottest function on the event
// page's first render: ~44 ms at 4x CPU for a field's tee times). One cached formatter each gives the same text.
let fmtD: Intl.DateTimeFormat | null = null, fmtT: Intl.DateTimeFormat | null = null;
export function fmtWhen(ms: number | null | undefined, opts: { date?: boolean; time?: boolean } = { date: true, time: true }): string {
  if (!ms) return "";
  const d = new Date(ms);
  const parts: string[] = [];
  if (opts.date !== false) parts.push((fmtD ||= new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" })).format(d));
  if (opts.time !== false) parts.push((fmtT ||= new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })).format(d));
  return parts.join(" · ");
}
