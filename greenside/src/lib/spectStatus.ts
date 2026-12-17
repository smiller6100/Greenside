// [DESK8] #23 — ONE competition status for every audience (spectator link, clubhouse display, public board, event
// page, Cup board). PURE (no React), unit-tested in worker/desk8_status_test.mjs.
//
// The six public states the owner asked for, plus cancelled:
//   scheduled  — published, entries not open yet
//   upcoming   — entries open / ready to start (no scores yet)
//   live       — play under way (scores provisional)
//   suspended  — play paused by the organizer (scores provisional)
//   completed  — every round played, results not yet published (provisional)
//   finalized  — official results published (locked; corrections create a new official version)
//   cancelled  — the event will not be played
// Every surface takes its pill label, tone and footer sentence from here, so the pill and the footer can never
// contradict each other (the old public board could say "Not started" above "Live, provisional scores.").

export type SpectKey = "draft" | "scheduled" | "upcoming" | "live" | "suspended" | "completed" | "finalized" | "cancelled";
export interface SpectStatus { key: SpectKey; label: string; tone: "pre" | "live" | "warn" | "final" | "off"; foot: string; provisional: boolean }

const S = (key: SpectKey, label: string, tone: SpectStatus["tone"], foot: string, provisional: boolean): SpectStatus => ({ key, label, tone, foot, provisional });

/** Tournament lifecycle status (+ the current round, when known) -> the one public status. */
export function tourSpectStatus(status: string, round?: { n: number; of: number; status: string | null } | null, corrected?: boolean): SpectStatus {
  const st = String(status || "");
  if (st === "finalized" || st === "corrected") return S("finalized", st === "corrected" || corrected ? "Final (corrected)" : "Final", "final", "Official results.", false);
  if (st === "cancelled") return S("cancelled", "Cancelled", "off", "This event was cancelled.", false);
  if (st === "suspended" || round?.status === "suspended") return S("suspended", "Suspended", "warn", "Play is suspended. Scores are provisional.", true);
  if (st === "in_progress" || st === "resumed") {
    if (round && round.status === "complete" && round.n >= round.of) return S("completed", "Play complete", "final", "Play is complete. Scores are provisional until the organizer publishes official results.", true);
    if (round && round.status === "complete") return S("live", `Round ${round.n} complete`, "live", "Scores are provisional until the final round is played.", true);
    return S("live", "Live", "live", "Live, provisional scores.", true);
  }
  if (st === "registration") return S("upcoming", "Registration open", "pre", "Scores appear here once play starts.", false);
  if (st === "published") return S("scheduled", "Scheduled", "pre", "Scores appear here once play starts.", false);
  if (st === "draft") return S("draft", "Draft", "pre", "Not published yet.", false);
  return S("scheduled", "Scheduled", "pre", "Scores appear here once play starts.", false);
}

/** Ryder Cup: from its matches' phases and the commissioner's final lock. */
export function cupSpectStatus(phases: string[], finalized: boolean): SpectStatus {
  if (finalized) return S("finalized", "Final", "final", "Final results.", false);
  const real = phases.filter((p) => p && p !== "empty");
  if (real.length && real.every((p) => p === "final" || p === "complete")) return S("completed", "Play complete", "final", "Every match is final. Awaiting the commissioner's final lock.", true);
  if (real.some((p) => p === "live" || p === "final" || p === "complete")) return S("live", "Live", "live", "Live scores.", true);
  return S("upcoming", "Upcoming", "pre", "Scores appear here once the first match starts.", false);
}

/** The one "no value" glyph on tournament boards: the en dash the server payload, the event-page leaderboard and
 *  lib/tournament (fmtThru / fmtRelPar) already use. Older payloads can send "-", "—" or "" — all render as this. */
export const NO_VALUE = "–";
export const cell = (v: unknown): string => { const s = v == null ? "" : String(v).trim(); return s === "" || s === "-" || s === "–" || s === "—" ? NO_VALUE : s; };

/** "1 tournament", "2 tournaments" — and "Ryder Cup" / "Ryder Cups". */
export const plural = (n: number, one: string, many?: string) => `${n} ${n === 1 ? one : (many || one + "s")}`;
