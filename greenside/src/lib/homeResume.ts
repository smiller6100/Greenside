// ROUND8 (PREMIUM #27) — which rounds Home offers to resume.
// Home used to read only `gs:lastRound` (the round last opened on this device). History already knows every round
// the golfer has in progress: the device's own rounds AND the account's synced history (syncDown merges both into
// `gs:rounds`). This is the shared, pure projection Home uses so it never disagrees with History:
//   - an unfinished round (not ended here, not finalized by its competition, not hidden or cancelled) is offered;
//   - a finished / finalized / ended round is never offered;
//   - a card that is complete but not yet filed to a league is offered as "Submit to league" (it opens on the
//     Leaderboard, where the results and the Submit to league flow live);
//   - abandoned rounds do not haunt Home forever: a round with no activity for RESUME_WINDOW_MS is only offered if it
//     is the round last opened on this device (the previous behaviour, kept);
//   - one entry per round code (never two doors into the same round; resuming opens the existing code, never a new
//     round).
// Pure: no DOM, no storage. The caller passes the storage reads (see readResumeInputs) so it is unit-testable.
import { dedupeRecords, isActive, isFinalized, isProvisional, sourceOf, playedAtOf, fmtPlayedDate, type RoundRecord } from "./history";
import { isSimOpen, isSimulator, openSim } from "./simRecord";

export const RESUME_WINDOW_MS = 3 * 24 * 3600 * 1000;      // an unfinished round untouched for 3 days is not "in progress"
export const SUBMIT_WINDOW_MS = 7 * 24 * 3600 * 1000;      // a complete league card can still be filed for a week

export type ResumeKind = "resume" | "submit";
export interface ResumeItem {
  code: string;
  kind: ResumeKind;
  title: string;          // course (or event) name
  format: string;         // Casual / Outing / League / Tournament
  date: string;           // short play date
  thru: number;           // holes the golfer has scored
  holes: number;          // holes on the card
  at: number;             // last activity (ordering)
  openScore: boolean;     // open on the Play tab (next hole / assigned start), not the Leaderboard
  sim?: true;             // a simulator round being played: it has its own screen
}

export interface ResumeInputs {
  rounds: RoundRecord[];
  now: number;
  lastCode: string;                       // gs:lastRound
  lastName?: string;                      // gs:lastRoundName
  ended: (code: string) => boolean;       // gs:ended:<code> === "1"
  filed: (code: string) => boolean;       // gs:leagueFiled:<code> === "1" (set when Submit to league succeeds)
  inLeague: boolean;                      // this device/account belongs to a league (getLeagues().length > 0)
}

const FORMAT: Record<string, string> = { casual: "Casual", outing: "Outing", league: "League", tournament: "Tournament", import: "Imported", cup: "Ryder Cup" };

function titleOf(r: RoundRecord): string {
  const tn = (r as any).tournament;
  if (tn?.name) return tn.rounds > 1 ? `${tn.name} · Round ${tn.round}` : String(tn.name);
  if (r.courseName) return String(r.courseName);
  if (r.name) return String(r.name).split(" · ")[0].split(" — ")[0];
  return "Round";
}
function thruOf(r: RoundRecord): number {
  const sc = ((r.scores || {}) as any)[String(r.me)] || {};
  const course: any[] = Array.isArray(r.course) ? r.course : [];
  let n = 0;
  for (const h of course) { const v = sc[h.num] ?? sc[String(h.num)]; if (v != null && v !== "" && Number(v) > 0) n++; }
  return n;
}
function activityOf(r: RoundRecord): number {
  return Math.max(Number(r.savedAt) || 0, Number((r as any).updatedAt) || 0, playedAtOf(r) || 0, typeof r.rev === "number" && r.rev > 1e12 ? r.rev : 0);
}

export function resumableRounds(inp: ResumeInputs): ResumeItem[] {
  const byCode = new Map<string, ResumeItem>();
  const seen = new Set<string>();
  for (const rec of dedupeRecords(inp.rounds || [])) {
    if (!rec || !rec.code) continue;
    const sim = isSimOpen(rec), r = sim ? openSim(rec) : rec;
    const code = String(r.code);
    seen.add(code.toUpperCase());
    const src = sourceOf(r);
    if (src === "cup" || (src === "import" && !sim) || (isSimulator(r) && !sim)) continue;   // Cup has its own indicator; imports are past rounds
    if (r.hidden || !isActive(r) || isProvisional(r) || isFinalized(r)) continue;
    if (inp.ended(code)) continue;                               // ended on this device
    const isLast = !!inp.lastCode && code.toUpperCase() === inp.lastCode;
    if (!r.me && !isLast) continue;                              // not a player in it (a spectator's copy)
    const holes = Array.isArray(r.course) ? r.course.length : 0;
    const thru = thruOf(r);
    const at = activityOf(r);
    const complete = holes > 0 && thru >= holes;
    let kind: ResumeKind = "resume";
    if (complete && !sim) {                                      // a simulator round is finished by the golfer, not by its last hole
      // A finished card. Only a league card that has not been filed is still an open task.
      const leagueCard = inp.inLeague && (src === "casual" || src === "league");
      if (!leagueCard || inp.filed(code)) continue;
      if (!isLast && inp.now - at > SUBMIT_WINDOW_MS) continue;
      kind = "submit";
    } else if (!isLast && inp.now - at > RESUME_WINDOW_MS) continue;
    const item: ResumeItem = {
      code, kind, title: titleOf(r), format: kind === "submit" ? "League" : sim ? "Simulator" : (FORMAT[src] || "Casual"),
      date: fmtPlayedDate(r, "short"), thru, holes, at, openScore: kind === "resume", ...(sim ? { sim: true as const } : {}),
    };
    const prev = byCode.get(code);
    if (!prev || item.at > prev.at || (item.at === prev.at && item.thru > prev.thru)) byCode.set(code, item);
  }
  // The round last opened here but not yet saved to the device history (its first state never arrived, e.g. opened
  // offline): keep offering it, as Home always did. A record that IS in the history and was filtered (finished,
  // ended, filed) is never re-added.
  if (inp.lastCode && !seen.has(inp.lastCode) && !inp.ended(inp.lastCode)) {
    byCode.set(inp.lastCode, { code: inp.lastCode, kind: "resume", title: String(inp.lastName || "").split(" · ")[0] || "Your round", format: "", date: "", thru: 0, holes: 0, at: inp.now, openScore: false });
  }
  // The round last opened on this device first (it is usually the one being played), then the most recent.
  return Array.from(byCode.values()).sort((a, b) => (Number(b.code.toUpperCase() === inp.lastCode) - Number(a.code.toUpperCase() === inp.lastCode)) || (b.at - a.at));
}

/** Plain-language progress line: "Thru 6", "Not started", "Card complete". */
export function progressText(it: ResumeItem): string {
  if (it.kind === "submit") return "Card complete";
  if (!it.holes) return "";
  if (it.thru === 0) return "Not started";
  return `Thru ${it.thru}`;
}

/** Storage reads for resumableRounds (kept here so Home stays a one-line call). */
export function readResumeInputs(inLeague: boolean): ResumeInputs {
  let rounds: RoundRecord[] = [];
  try { rounds = JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { rounds = []; }
  const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
  return {
    rounds, now: Date.now(), lastCode: (get("gs:lastRound") || "").toUpperCase(), lastName: get("gs:lastRoundName") || "",
    ended: (c) => get(`gs:ended:${c}`) === "1",
    filed: (c) => get(`gs:leagueFiled:${c}`) === "1",
    inLeague,
  };
}

/** Called when Submit to league files the card, so Home stops offering it. */
export function markLeagueFiled(code: string) { try { localStorage.setItem(`gs:leagueFiled:${code}`, "1"); } catch { /* */ } }

/** Open a round from Home: the existing code (never a new round). `openScore` lands on the Play tab, where the
 *  round itself picks the next unscored hole or the group's assigned starting hole (src/lib/resumeHole.ts). */
export function openResume(it: ResumeItem) {
  try {
    localStorage.removeItem(`gs:ended:${it.code}`);
    if (it.openScore) sessionStorage.setItem(`gs:openScore:${it.code}`, "1");
  } catch { /* */ }
  location.hash = it.sim ? `#/import/sim/${it.code}` : `#/r/${it.code}`;
}
