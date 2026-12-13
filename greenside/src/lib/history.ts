// Package A — the shared per-account history/attribution contract (client projection side). Pure
// functions, no DOM, so they are unit-testable and reused by Stats, History and the sync layer. This is
// the projection over the authoritative stores (GolfRound/CupEvent); it never asserts a competition
// result — it only identifies, de-duplicates, orders and classifies records for personal history.
//
// See docs/GSS_HISTORY_ARCHITECTURE.md for the full contract.

export type Source = "casual" | "outing" | "league" | "cup";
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
export function envOf(r: RoundRecord): Env {
  return r.env === "test" ? "test" : "prod";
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

// Authoritative ordering: a managed revision wins; otherwise the client save time. An OLDER snapshot can
// never overwrite a NEWER (corrected) record.
export function revisionOf(r: RoundRecord): number {
  return typeof r.rev === "number" ? r.rev : (typeof r.savedAt === "number" ? r.savedAt : 0);
}

// Format eligibility for INDIVIDUAL statistics + handicap differentials:
//  - scramble  = one team ball, NO individual gross -> participation only (not eligible).
//  - bestball/best2 = each golfer plays their own ball -> eligible (actual individual ball).
//  - individual (no teamMode) -> eligible.
// Participation (that the account played) is always recorded; only individual-stat contribution is gated.
export function isIndividualEligible(r: RoundRecord): boolean {
  return String(r.teamMode || "") !== "scramble";
}

// Finalization. A MANAGED round (outing/league/cup) is finalized ONLY by its authoritative lifecycle
// (e.g. staff finalize) — device "all holes complete" is never sufficient. A CASUAL self-scored round
// finalizes when the golfer ends it (endedAt). Provisional/partial/reopened are shown in history but
// excluded from completed-round stats/handicap.
export function isFinalized(r: RoundRecord): boolean {
  const managed = sourceOf(r) !== "casual";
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
export function mergeRecords(a: RoundRecord[], b: RoundRecord[], cap = 200): RoundRecord[] {
  const map = new Map<string, RoundRecord>();
  for (const r of [...(a || []), ...(b || [])]) {
    if (!r || !r.code) continue;
    const id = recordId(r);
    const cur = map.get(id);
    if (!cur) { map.set(id, r); continue; }
    const rv = revisionOf(r), cv = revisionOf(cur);
    if (rv > cv) { map.set(id, r); continue; }               // a higher authoritative revision wins
    if (rv === cv) {
      // Equal authoritative revision is IDEMPOTENT — do not silently overwrite. A client savedAt never
      // reorders authoritative results. Only for two CLIENT (casual, no managed rev) copies does a
      // finalized copy beat an in-progress one; otherwise the existing record is kept and any genuine
      // managed conflict is reconciled at the authoritative source, not here.
      const bothManaged = typeof r.rev === "number" && typeof cur.rev === "number";
      if (!bothManaged && (r.endedAt || 0) > (cur.endedAt || 0)) map.set(id, r);
    }
  }
  return Array.from(map.values()).sort((x, y) => revisionOf(y) - revisionOf(x)).slice(0, cap);
}

// The eligible record set for INDIVIDUAL stats + handicap: visible (not hidden), in the requested env,
// individually eligible, and finalized. Participation-only (scramble) records are excluded here but remain
// in the full history for display.
export function eligibleForIndividualStats(rounds: RoundRecord[], env: Env = "prod"): RoundRecord[] {
  return (rounds || []).filter((r) => !r.hidden && isActive(r) && envOf(r) === env && isIndividualEligible(r) && isFinalized(r));
}

// Full personal history for display in an env: visible records, newest first. Scramble participation is
// included here (shown as participation), unlike the individual-stats set above.
export function historyForDisplay(rounds: RoundRecord[], env: Env = "prod"): RoundRecord[] {
  return (rounds || []).filter((r) => !r.hidden && isActive(r) && envOf(r) === env).sort((x, y) => revisionOf(y) - revisionOf(x));
}

// ---- guest migration & account-switch isolation (ownership-safe) --------------------------------
// A record is "owned" when it carries the account id that it belongs to (`acct`). A legacy guest round
// played before sign-in has no `acct`.
export function isCasual(r: RoundRecord): boolean { return sourceOf(r) === "casual"; }

// Candidates a signed-in golfer may CHOOSE to associate: untagged (true guest) CASUAL rounds only. Rounds
// tagged to another account are never offered (no shared-device contamination). MANAGED rounds are NOT
// here — managed participation associates through the Phase A account↔slot proof, not device possession
// (possessing a cached scorecard is not managed ownership proof).
export function unassociatedGuestCasual(rounds: RoundRecord[]): RoundRecord[] {
  return (rounds || []).filter((r) => r && r.code && !r.acct && isCasual(r));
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
