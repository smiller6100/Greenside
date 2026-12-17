// R-SHARED-1 (S3) — the ONE contract a competition format supplies to the shared personal hole experience.
//
// <HoleExperience> owns everything PERSONAL and identical across formats: the satellite map + framing, hole
// navigation + GPS hole suggestion, the GPS lifecycle readout, front/center/back distances, the dragged
// target, the club recommendation from My Bag, shot tracking, the score/stat dock, map tools (gear menu),
// units, map attribution and offline geometry. A format differs ONLY in the rules and permissions below — it
// never re-implements the hole view. Everyday golf, outings and leagues (Round.tsx), the Ryder Cup
// (Cup.tsx MatchView) and tournaments (which reuse Round.tsx) all render through the same component.
import type { ReactNode } from "react";
import type { FairwayVal } from "../../lib/fairway";

export type HoleFormatKind = "everyday" | "outing" | "league" | "tournament" | "cup";

// One score entity on this hole: a golfer (individual ball) or a side (team ball, e.g. foursomes).
export interface HolePlayer {
  id: string;
  name: string;
  isMe: boolean;            // the viewer's own ball (or the viewer's side's team ball)
  val: number | null;       // gross on THIS hole
  toParTxt: string;         // running to-par ("E", "+2", "" when nothing scored)
  toParCls: string;         // under | over | even
  color?: string;           // team colour swatch (match play); omitted for stroke play
  putts?: number | null;    // SV2 — this ball's recorded putts on THIS hole (the dock never sends strokes below them)
}

export interface HoleStatTrack {
  on: boolean;
  strokes: number;
  fir?: boolean | null; onFir: (v: boolean | null) => void;
  fairway?: FairwayVal; onFairway?: (v: FairwayVal) => void;   // OWNER-3: hit / missed left / missed right
  putts?: number | null; onPutts: (v: number | null) => void;
  puttsLocked?: string | null;   // SV2 — why this device can't change the recorded putts (golfer/organizer recorded them)
}

export interface HoleFormatAdapter {
  kind: HoleFormatKind;
  label: string;                         // e.g. "Stroke play", "Singles", "Four-Ball", "Foursomes"
  // --- Score ownership + ball eligibility ---------------------------------------------------------------
  ballMode: "individual" | "team";       // individual ball (stroke play, singles, four-ball) | team ball (foursomes)
  players: HolePlayer[];                 // the score entities shown on this hole, viewer first
  canScore: boolean;                     // permission: may this viewer enter scores here at all
  selectableScoreTarget: boolean;        // group scoring: rows of the top-right totals card pick whose score the dock edits
  onAdjust?: (id: string, delta: number) => void;
  onScorePar?: (id: string) => void;
  // WS-A2 — a score/stat write is still in flight: the score target can't change on a single accidental tap.
  scorePending?: boolean;
  // --- Handicap stroke allocation ("pops") on THIS hole, per score entity (adapter computes with its own
  // rules: stroke-play course handicap, match-play low-man / full / gross, foursomes team allowance). -------
  pops: Record<string, number>;
  // --- Personal stats (putts / fairway) for the viewer, when the format allows them -------------------
  track?: HoleStatTrack;
  // OWNER-3 — per-entity stats for the dock when the format lets one phone score several balls (group / match
  // scoring). Returns undefined for an entity whose stats can't be recorded here (team ball, not authorized).
  trackFor?: (id: string) => HoleStatTrack | undefined;
  // --- Advice restrictions ------------------------------------------------------------------------------
  adviceRestricted: boolean;             // a competition rule disables club advice (distances stay)
  // --- Format chrome -------------------------------------------------------------------------------------
  // T6 — a format's live line at the top of the OWNER-4 top-right totals card (tournament match play: "2 UP" · "thru 7")
  totalsHead?: { label: string; value: string; detail?: string; tone?: "up" | "down" | "even" | "won" | "lost" };
  statusSlot?: ReactNode;                // compact competition header (Cup: match status + Cup standing) — never below the map
  menuExtras?: ReactNode;                // extra gear-menu items (e.g. everyday "Share my spot")
  diagramExtras?: ReactNode;             // extra controls under the vector diagram (nomap view)
  noMapScoring?: ReactNode;              // the format's score surface when there is no map for this hole
  readOnlyNote?: string;                 // shown under the map when the viewer can't score (one line)
  shotsNote?: string;                    // a format note under shot tracking
}

// A scorecard hole (selected tee set).
export interface CardHole { num: number; par: number; yards: number; si: number; }
