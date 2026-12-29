// Package A — the shared per-account history/attribution contract (client projection side). Pure
// functions, no DOM, so they are unit-testable and reused by Stats, History and the sync layer. This is
// the projection over the authoritative stores (GolfRound/CupEvent); it never asserts a competition
// result — it only identifies, de-duplicates, orders and classifies records for personal history.
//
// See docs/GSS_HISTORY_ARCHITECTURE.md for the full contract.

import { holesFor } from "./teeCat";
import { competitionParGate } from "./scorecardTrust";
import { unresolvedCells, validHoleStat, type UnresolvedCell } from "./statValidity";
import { isSimOpen, isSimulator, mergeSim } from "./simRecord"; // simulator rounds: listed, never counted with outdoor golf

export type Source = "casual" | "outing" | "league" | "cup" | "import" | "tournament";
export type Env = "prod" | "test";

export interface RoundRecord {
  code: string;                 // roundId
  savedAt?: number;             // client save time (casual ordering)
  rev?: number;                 // authoritative monotonic revision (managed); >= savedAt when present
  endedAt?: number;             // 0 while in progress; set when finalized
  me?: string;                  // participantId (player slot / golferId)
  source?: Source;              // provenance; defaults from `outing`
  env?: Env;                    // sandbox isolation; defaults prod
  eventId?: string;             // outing/league/cup id; "-" for casual
  outing?: boolean;             // legacy flag
  teamMode?: string | null;     // scramble | bestball | best2 | null(individual)
  lifecycle?: "provisional" | "finalized" | "reopened" | "cancelled" | "corrected";
  hidden?: boolean;             // personal-history tombstone (does NOT delete the authoritative record)
  [k: string]: any;
}

export function sourceOf(r: RoundRecord): Source {
  if (r.source) return r.source;
  return r.outing ? "outing" : "casual";
}
/** What the round was PLAYED as, for labels and filters only. A round started from a league week is a self-scored
 *  round whose card is filed to the league: its authority, statistics and handicap rules stay those of a casual round
 *  (sourceOf, set by the server), but the golfer played a league round and History and Stats list it as one. The
 *  marker is the public league-start note the round itself carries (`league.code`). */
export type PlayedAs = Source | "simulator";
export function playedAsOf(r: RoundRecord): PlayedAs {
  if (isSimulator(r)) return "simulator";
  const s = sourceOf(r);
  return s === "casual" && (r as any).league && typeof (r as any).league.code === "string" && (r as any).league.code ? "league" : s;
}
export function envOf(r: RoundRecord): Env {
  return r.env === "test" ? "test" : "prod";
}

// Authoritative PLAYED date for a round — the single source every screen (History, Friends, Stats detail,
// anywhere a round's date is shown) must use, so the same round reads the same date everywhere. Prefers an
// explicit played time, then start, then the finalized time, then the client save time. NEVER r.rev (a sync
// revision that bumps on every sync — that once made a November round read as its December sync date). No
// stored data is rewritten.
export function playedAtOf(r: RoundRecord): number | undefined {
  const cand = [(r as any).playedAt, (r as any).startedAt, (r as any).datePlayed, (r as any).date, (r as any).endedAt, (r as any).savedAt];
  for (const c of cand) { const n = typeof c === "string" ? Date.parse(c) : Number(c); if (Number.isFinite(n) && n > 0) return n; }
  return undefined;
}
// Shared short/long played-date presentation, so no screen formats dates ad-hoc.
export function fmtPlayedDate(r: RoundRecord, style: "short" | "long" = "short"): string {
  const when = playedAtOf(r);
  if (!when) return "";
  return new Date(when).toLocaleDateString(undefined, style === "long"
    ? { month: "long", day: "numeric", year: "numeric" }
    : { month: "short", day: "numeric" });
}
export function participantOf(r: RoundRecord): string {
  return String(r.me || "-");
}

// Canonical identity — the PLAYED ROUND + PARTICIPANT within its environment is the record. Competition
// associations (eventId / league / cup session) are carried as SEPARATE metadata (`associations`), not in
// the key, so the same played round linked to one or more competitions, or shown through different GSS
// experiences, resolves to exactly ONE personal record (no duplicate statistics). Multi-round events,
// nine-hole rounds and repeated course play each have their own round code, so they remain distinct.
export function recordId(r: RoundRecord): string {
  return `${envOf(r)}:${String(r.code || "-")}:${participantOf(r)}`;
}
// Competition associations for a record (0..n), kept apart from identity (so one round can belong to a
// league AND a cup without becoming two personal records).
export function associationsOf(r: RoundRecord): string[] {
  if (Array.isArray(r.associations)) return r.associations.map(String);
  return r.eventId && r.eventId !== "-" ? [String(r.eventId)] : [];
}

// A-03 — authority is SEPARATE from numeric ordering. A record with a server-assigned revision (`rev`) is
// AUTHORITATIVE (managed); one with only a client `savedAt` is not. An authoritative record always outranks
// a non-authoritative one for the same identity, so a client timestamp can NEVER outrank a server revision.
export function authorityTier(r: RoundRecord): number { return typeof r.rev === "number" ? 1 : 0; }
// Ordering value WITHIN a tier only: server rev for authoritative, savedAt for client. Never compare across
// tiers with this — use authorityTier first (mergeRecords does). Used for display sort (newest-ish first).
export function revisionOf(r: RoundRecord): number {
  return typeof r.rev === "number" ? r.rev : (typeof r.savedAt === "number" ? r.savedAt : 0);
}

// A-06 — explicit, fail-closed format eligibility. Only formats where the golfer plays their OWN ball
// produce individual statistics. Shared-ball and UNKNOWN/unsupported formats are NOT eligible (they never
// default to individual eligibility). Participation is always recorded; only individual-stat contribution
// is gated here.
// WS-CUPSTATS: Ryder Cup "fourball" (better ball: every golfer plays their own ball) is own-ball too.
const OWN_BALL = new Set(["", "individual", "singles", "stroke", "bestball", "best-ball", "best2", "fourball", "four-ball"]);
const SHARED_BALL = new Set(["scramble", "altshot", "alternate", "alternateshot", "foursomes"]);
export function isIndividualEligible(r: RoundRecord): boolean {
  const tm = String(r.teamMode || "").toLowerCase();
  if (SHARED_BALL.has(tm)) return false;        // scramble / alternate-shot / foursomes: one shared ball
  if (OWN_BALL.has(tm)) return true;            // individual / singles / best-ball / best2: own ball
  return false;                                  // unknown/unsupported -> fail closed
}
// B5 — a round can be counted toward par-dependent stats/handicap ONLY if it carries real par for every
// scored hole. A gross-only imported round (unknown par) is shown in History but must never feed to-par or
// a handicap differential (otherwise par is treated as 0 and the differential is garbage). Normal rounds
// have valid par, so this changes nothing for them.
export function hasUsablePar(r: RoundRecord): boolean {
  const course: any[] = holesFor<any>(r as any, r.me); // the golfer's own card (tee / category)
  if (!course.length) return true; // no course detail to judge (legacy/minimal record) — don't block here
  const sc = ((r as any).scores || {})[String((r as any).me)] || {};
  let anyPar = false, anyScored = false;
  for (const h of course) {
    const par = Number(h.par);
    const scored = sc[h.num] != null;
    if (scored) anyScored = true;
    if (par >= 3 && par <= 6) anyPar = true;
    else if (scored) return false; // a scored hole with no real par — cannot compute to-par (gross-only import)
  }
  // Only a course that is present AND has scored holes must have usable par; otherwise don't block.
  return anyScored ? anyPar : true;
}
// A complete round for stats/handicap purposes: finalized AND a full nine or eighteen scored for the golfer.
export function isCompleteRound(r: RoundRecord): boolean {
  if (!isFinalized(r)) return false;
  try {
    const sc = (r.scores || {})[String(r.me)] || {};
    const played = Object.values(sc).filter((v) => v != null && v !== "").length;
    return played >= 9; // 9 or 18; partial rounds are excluded from aggregate stats/handicap
  } catch { return false; }
}
// A-06 — handicap-differential eligibility is STRICTER than individual-stats eligibility: it additionally
// requires a complete, active, non-hidden round. (Course rating/slope capture is a Package D refinement;
// until then the GSS index is an explicitly UNofficial estimate — never presented as a posted differential.)
// WS-CUPSTATS — handicap eligibility is decided SEPARATELY from stats eligibility. Ryder Cup match play never
// posts a differential (conceded holes/putts, no "most likely score" capture): a record marked
// `handicapExcluded`, and every source "cup" record (fail closed), counts toward Stats but never the handicap.
export function isHandicapExcluded(r: RoundRecord): boolean { return r.handicapExcluded === true || sourceOf(r) === "cup" || isSimulator(r); }
/** P15 — the card the golfer was really scored on: the round's, or their own row when they played another tee or category
 *  (state.playerCards, resolved by the server). null when they chose one and its row is missing or is another tee's: the
 *  round's card is then not theirs, and its par must not be used as if it were. */
export function ownCard(r: RoundRecord): any[] | null {
  const me = String(r.me), p: any = ((r.players || []) as any[]).find((x) => String(x?.id) === me), pc = (r as any).playerCards?.[me], course = ((r as any).course || []) as any[];
  if ((r as any).cardFix) return pc ? holesFor<any>(r as any, r.me) : course; // corrected on the round by the server: its card is the golfer's (a phone's label may be the old one)
  if (!pc) return p?.cat || (p?.tee && p.tee !== ((r as any).teeName || "")) ? null : course;
  if ((p?.tee && p.tee !== pc.tee) || (p?.cat && p.cat !== pc.category)) return null;
  const own = holesFor<any>(r as any, r.me); return own === pc.holes ? own : null;
}
/** How many holes were played as WHOLE nines of the card: 9, 18, or 0 for everything else. Nine holes picked from an eighteen
 *  are not a nine-hole round; the front nine, the back nine and each named nine of the card are. The one rule for what a
 *  complete round is: Stats, records, the round report, simulator bests and the handicap. */
export function wholeHoles(nums: number[], played: number[]): 0 | 9 | 18 {
  const card = [...nums].sort((a, b) => a - b), on = new Set(played); if (!card.length || card.length % 9 || new Set(card).size !== card.length) return 0;
  let n = 0; for (let i = 0; i < card.length; i += 9) { const got = card.slice(i, i + 9).filter((x) => on.has(x)).length; if (got === 9) n += 9; else if (got) return 0; }
  return n === 9 || n === 18 ? n : 0;
}
/** P15 — a full nine or a full eighteen: a card of exactly nine or eighteen different holes, every one of them played (or
 *  one whole nine of the eighteen) and nothing scored outside it. A round stopped on 13, a 27-hole day or a card nobody
 *  kept stays in History and Stats; it is not a handicap round. */
export function isWholeRound(r: RoundRecord): boolean {
  const sc: any = (r.scores || {})[String(r.me)] || {}, nums = (ownCard(r) || []).map((h: any) => Number(h?.num)), size = new Set(nums).size;
  if (size !== nums.length || (size !== 9 && size !== 18)) return false;
  const played = Object.keys(sc).filter((k) => sc[k] != null && sc[k] !== "").map(Number);
  return !played.some((n) => !nums.includes(n)) && wholeHoles(nums, played) > 0;
}
/** P15 — the round's own card contradicts itself (a par its yardage rules out): the same rule that keeps a competition
 *  from publishing official results on it (scorecardTrust). The holes in doubt; empty when none. Empty means that nothing
 *  speaks against the card, NOT that it was verified: nothing may present it as verified. */
export function parDoubtHoles(r: RoundRecord): number[] {
  const rows = (ownCard(r) || []).filter((h: any) => Number(h?.num) > 0 && Number(h?.par) >= 3); if (!rows.length) return [];
  try { return competitionParGate(rows).suspectHoles; } catch { return rows.map((h: any) => Number(h.num)); } // a card that cannot be read is not a good one
}
/** Why a finished round is not in the handicap estimate, in the golfer's words; null when it is, or while it is not finished. */
export function whyNotInHandicap(r: RoundRecord): string | null {
  if (!isFinalized(r) || !isActive(r) || eligibleForHandicap(r)) return null;
  if (isSimulator(r)) return "simulator rounds are kept apart";
  if (sourceOf(r) === "cup" || isHandicapExcluded(r)) return "match play is not used";
  if (!isIndividualEligible(r)) return "it was a team score";
  if (isProvisional(r)) return "its result is not confirmed yet";
  if (isMapCard(r)) return "its par came from the map, not from the scorecard";
  const card = ownCard(r); if (!card) return "the scorecard of the tee you played is not known";
  if (!card.length || !hasUsablePar(r)) return "the par of a hole is not known";
  if (![9, 18].includes(card.length)) return "only nine or eighteen holes are used";
  if (!isCompleteRound(r) || !isWholeRound(r)) return "it needs a full nine or eighteen holes";
  const d = parDoubtHoles(r); if (!d.length) return null;
  return d.length > 3 ? "the scorecard's par looks wrong" : d.length === 1 ? `the par of hole ${d[0]} looks wrong` : `the par of holes ${d.slice(0, -1).join(", ")} and ${d[d.length - 1]} looks wrong`;
}
/** The round was scored on par read off the map (the server marks it when the round starts) and nobody has put the scorecard on it since. */
export const isMapCard = (r: RoundRecord): boolean => (r as any).cardFrom === "map" && !((r as any).cardFix && (((r as any).course || []) as any[]).some((h) => Number(h?.yards) > 0));
export function eligibleForHandicap(r: RoundRecord): boolean {
  return !isHandicapExcluded(r) && !isMapCard(r) && !r.hidden && !isProvisional(r) && isActive(r) && isIndividualEligible(r) && isCompleteRound(r) && isWholeRound(r) && hasUsablePar(r) && !parDoubtHoles(r).length;
}

// Finalization. A MANAGED round (outing/league/cup) is finalized ONLY by its authoritative lifecycle
// (e.g. staff finalize) — device "all holes complete" is never sufficient. A CASUAL self-scored round
// finalizes when the golfer ends it (endedAt). Provisional/partial/reopened are shown in history but
// excluded from completed-round stats/handicap. An IMPORTED past round (historical entry / scan) is a
// self-reported completed card: like a casual round it is finalized by being saved (endedAt = played date);
// it is never "managed" (no staff lifecycle exists for it), so it must not wait on one forever.
// Tournaments are managed: only the official (finalized/corrected) result counts, never the device copy.
const MANAGED_SOURCES = new Set<Source>(["outing", "league", "cup", "tournament"]);
export function isFinalized(r: RoundRecord): boolean {
  if (isSimOpen(r)) return false;               // a simulator round still being played
  const managed = MANAGED_SOURCES.has(sourceOf(r));
  if (managed) return r.lifecycle === "finalized" || r.lifecycle === "corrected";
  return !!r.endedAt || r.lifecycle === "finalized" || r.lifecycle === "corrected";
}
// Active = not cancelled/superseded by the authoritative source. This is SEPARATE from `hidden` (a
// personal-history visibility preference): a cancelled authoritative result is never shown or counted,
// whereas a hidden record is the golfer's own choice to hide a still-valid round.
export function isActive(r: RoundRecord): boolean {
  return !r.cancelled && r.lifecycle !== "cancelled" && r.lifecycle !== "superseded";
}

// Revision-safe, identity-keyed merge of two record lists (local + cloud). The higher revision wins;
// endedAt breaks ties (a finalized copy beats a provisional one at the same revision). Hidden records are
// kept (so a hide syncs) but can be filtered for display. Newest first, capped.
// Does candidate `r` replace the current winner `cur` for the same identity? (authority first, then revision)
function supersedes(r: RoundRecord, cur: RoundRecord): boolean {
  // A-03 — authority first: a server-revisioned (authoritative) record outranks a client one regardless
  // of any numeric timestamp. A client savedAt can never outrank a server rev.
  const rt = authorityTier(r), ct = authorityTier(cur);
  if (rt !== ct) return rt > ct;
  // Both authoritative: a higher server revision wins; EQUAL revision is idempotent (no silent overwrite —
  // a genuine same-revision content conflict is reconciled at the authoritative source).
  if (rt === 1) return (r.rev as number) > (cur.rev as number);
  // Both client (casual): newer savedAt wins; a finalized copy breaks a tie over an in-progress one.
  return (r.savedAt || 0) > (cur.savedAt || 0) || ((r.savedAt || 0) === (cur.savedAt || 0) && (r.endedAt || 0) > (cur.endedAt || 0));
}
// STATS9 — ending a self-scored round is MONOTONIC. A client (non-authoritative) copy that wins on a newer savedAt but
// was taken before the golfer pressed End round (e.g. another device viewing the live round, or a throttled earlier
// upload) must not un-finish it: the finished time carries forward. Before this, ending a round and then syncing
// could drop endedAt, so the round never reached Stats ("team or scramble play" on every device).
function carryEnded(win: RoundRecord, lose: RoundRecord): RoundRecord {
  if (win === lose || authorityTier(win) !== 0 || authorityTier(lose) !== 0) return win;
  if (isSimulator(win) && isSimulator(lose)) return mergeSim(win, lose);   // hole by hole, so two phones keep both
  // P12 §5 — a corrected play date carries forward the same way (a snapshot rebuilt by a device that has not seen
  // the correction must not undo it).
  const playedAt = (win as any).playedAt == null && (lose as any).playedAt != null ? { playedAt: (lose as any).playedAt } : null;
  if (win.endedAt || !lose.endedAt) return playedAt ? { ...win, ...playedAt } : win;
  return { ...win, endedAt: lose.endedAt, ...(playedAt || {}) };
}
export function mergeRecords(a: RoundRecord[], b: RoundRecord[], cap = 200): RoundRecord[] {
  const map = new Map<string, RoundRecord>();
  for (const r of [...(a || []), ...(b || [])]) {
    if (!r || !r.code) continue;
    const id = recordId(r);
    const cur = map.get(id);
    if (!cur) map.set(id, r);
    else if (supersedes(r, cur)) map.set(id, carryEnded(r, cur));
    else map.set(id, carryEnded(cur, r));
  }
  return Array.from(map.values()).sort((x, y) => revisionOf(y) - revisionOf(x)).slice(0, cap);
}
// WS-H — ONE personal record per played round + participant, even if a stored list somehow carries the same
// round twice (e.g. an everyday round that was ALSO linked to a league / filed as a league week, arriving once
// as the local casual copy and once as the league-associated server copy). Same winner rule as mergeRecords,
// but order-preserving (the winner takes the first occurrence's slot) and uncapped, so it can sit in front of
// every History / Stats / handicap projection without reordering anything. Records without a code pass through.
export function dedupeRecords(rounds: RoundRecord[]): RoundRecord[] {
  const list = rounds || [];
  const slot = new Map<string, number>(); const out: RoundRecord[] = [];
  for (const r of list) {
    if (!r || !r.code) { if (r) out.push(r); continue; }
    const id = recordId(r); const i = slot.get(id);
    if (i === undefined) { slot.set(id, out.length); out.push(r); continue; }
    out[i] = supersedes(r, out[i]) ? carryEnded(r, out[i]) : carryEnded(out[i], r);
  }
  return out;
}

// WS-SV — the participant's UNRESOLVED holes (putts recorded above strokes). A record that has them stays in
// History and its strokes still count; those holes contribute no statistics until fixed, and History flags them.
export function statIssuesOf(r: RoundRecord): UnresolvedCell[] {
  const me = String((r as any).me);
  return unresolvedCells(((r as any).scores || {})[me] || {}, ((r as any).stats || {})[me] || {});
}
// WS-SV — the participant's statistics with every unresolved hole removed: the ONLY stats view a derivation of
// finalized statistics may read (personalStats.roundMetrics applies the same rule hole by hole).
export function validStatsOf(r: RoundRecord): Record<string, any> {
  const me = String((r as any).me);
  const sc = ((r as any).scores || {})[me] || {}; const st = ((r as any).stats || {})[me] || {};
  const out: Record<string, any> = {};
  for (const k of Object.keys(st)) { const v = validHoleStat(sc[k], st[k]); if (!v.excluded && v.cell) out[k] = v.cell; }
  return out;
}

// D-1 — a PROVISIONAL managed round is a client-submitted participation copy whose scorecard content is NOT
// authoritatively verified (the authoritative managed result is a Phase B projection). Its scores must never
// feed the golfer's VERIFIED stats or handicap — otherwise a client could present another golfer's scores as
// its own verified play. Verified participation is retained (the round still shows in History as an outing);
// only its contribution to stats/handicap is deferred until the authoritative projection exists.
export function isProvisional(r: RoundRecord): boolean { return (r as any).provisional === true; }

// The eligible record set for INDIVIDUAL stats + handicap: visible (not hidden), in the requested env,
// individually eligible, finalized, and NOT provisional. Participation-only (scramble) and provisional
// managed records are excluded here but remain in the full history for display.
export function eligibleForIndividualStats(rounds: RoundRecord[], env: Env = "prod"): RoundRecord[] {
  return dedupeRecords(rounds).filter((r) => !isSimulator(r) && !r.hidden && !isProvisional(r) && isActive(r) && envOf(r) === env && isIndividualEligible(r) && isFinalized(r) && hasUsablePar(r));
}
// B5 §2D — GROSS-score eligibility is BROADER than par-dependent eligibility: a completed gross-only import
// (par unknown) still has a valid total, so it counts toward gross personal bests — but NOT to-par, birdie/
// eagle or handicap metrics (those need par and use eligibleForIndividualStats / eligibleForHandicap). This
// set is the same as individual-stats eligibility WITHOUT the usable-par requirement.
export function eligibleForGrossStats(rounds: RoundRecord[], env: Env = "prod"): RoundRecord[] {
  return dedupeRecords(rounds).filter((r) => !isSimulator(r) && !r.hidden && !isProvisional(r) && isActive(r) && envOf(r) === env && isIndividualEligible(r) && isFinalized(r));
}
// The STRICTER set used to derive the (unofficial) handicap differential — complete rounds only.
export function eligibleForHandicapInput(rounds: RoundRecord[], env: Env = "prod"): RoundRecord[] {
  return dedupeRecords(rounds).filter((r) => envOf(r) === env && eligibleForHandicap(r));
}

// Full personal history for display in an env: visible records, newest first. Scramble participation is
// included here (shown as participation), unlike the individual-stats set above.
export function historyForDisplay(rounds: RoundRecord[], env: Env = "prod"): RoundRecord[] {
  return dedupeRecords(rounds).filter((r) => !r.hidden && isActive(r) && envOf(r) === env).sort((x, y) => revisionOf(y) - revisionOf(x));
}

// ---- guest migration & account-switch isolation (ownership-safe) --------------------------------
// A record is "owned" when it carries the account id that it belongs to (`acct`). A legacy guest round
// played before sign-in has no `acct`.
export function isCasual(r: RoundRecord): boolean { return sourceOf(r) === "casual"; }

// Candidates a signed-in golfer may CHOOSE to associate: untagged (true guest) CASUAL rounds only. Rounds
// tagged to another account are never offered (no shared-device contamination). MANAGED rounds are NOT
// here — managed participation associates through the Phase A account↔slot proof, not device possession
// (possessing a cached scorecard is not managed ownership proof). A simulator round logged before signing in is the
// golfer's own entry like a casual round, so it is offered too.
export function unassociatedGuestCasual(rounds: RoundRecord[]): RoundRecord[] {
  return (rounds || []).filter((r) => r && r.code && !r.acct && (isCasual(r) || isSimulator(r)));
}

// On sign-in / account switch: keep this account's own rounds + untagged guest rounds; DROP any round
// tagged to a DIFFERENT account, so a previous account's history can never appear under the new one.
export function isolateForAccount(rounds: RoundRecord[], acctId: string): RoundRecord[] {
  return (rounds || []).filter((r) => !r.acct || r.acct === acctId);
}

// On logout: keep ONLY untagged guest rounds (preserve local guest play), drop every account-owned round
// so the signed-out device shows no previous-account history.
export function guestRoundsOnly(rounds: RoundRecord[]): RoundRecord[] {
  return (rounds || []).filter((r) => !r.acct);
}
