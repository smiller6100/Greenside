// R-SHARED-1 (S3) — the ONE contract a competition format supplies to the shared personal hole experience.
//
// <HoleExperience> owns everything PERSONAL and identical across formats: the satellite map + framing, hole
// navigation + GPS hole suggestion, the GPS lifecycle readout, front/center/back distances, the dragged
// target, the club recommendation from My Bag, shot tracking, the score/stat dock, map tools (gear menu),
// units, map attribution and offline geometry. A format differs ONLY in the rules and permissions below — it
// never re-implements the hole view. Everyday golf, outings and leagues (Round.tsx), the Ryder Cup
// (Cup.tsx MatchView) and tournaments (which reuse Round.tsx) all render through the same component.
import type { ReactNode } from "react";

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
}

export interface HoleStatTrack {
  on: boolean;
  strokes: number;
  fir?: boolean | null; onFir: (v: boolean | null) => void;
  putts?: number | null; onPutts: (v: number | null) => void;
}

export interface HoleFormatAdapter {
  kind: HoleFormatKind;
  label: string;                         // e.g. "Stroke play", "Singles", "Four-Ball", "Foursomes"
  // --- Score ownership + ball eligibility ---------------------------------------------------------------
  ballMode: "individual" | "team";       // individual ball (stroke play, singles, four-ball) | team ball (foursomes)
  players: HolePlayer[];                 // the score entities shown on this hole, viewer first
  canScore: boolean;                     // permission: may this viewer enter scores here at all
  selectableScoreTarget: boolean;        // group scoring: the rail chips pick whose score the dock edits
  onAdjust?: (id: string, delta: number) => void;
  onScorePar?: (id: string) => void;
  onOpenPad?: (id: string) => void;
  // --- Handicap stroke allocation ("pops") on THIS hole, per score entity (adapter computes with its own
  // rules: stroke-play course handicap, match-play low-man / full / gross, foursomes team allowance). -------
  pops: Record<string, number>;
  // --- Personal stats (putts / fairway) for the viewer, when the format allows them -------------------
  track?: HoleStatTrack;
  // --- Advice restrictions ------------------------------------------------------------------------------
  adviceRestricted: boolean;             // a competition rule disables club advice (distances stay)
  // --- Format chrome -------------------------------------------------------------------------------------
  statusSlot?: ReactNode;                // match-status header (Cup: AS / n UP / n DOWN / dormie / result)
  menuExtras?: ReactNode;                // extra gear-menu items (e.g. everyday "Share my spot")
  diagramExtras?: ReactNode;             // extra controls under the vector diagram (nomap view)
  noMapScoring?: ReactNode;              // the format's score surface when there is no map for this hole
  readOnlyNote?: string;                 // shown under the map when the viewer can't score
  shotsNote?: string;                    // a format note under shot tracking
}

// A scorecard hole (selected tee set).
export interface CardHole { num: number; par: number; yards: number; si: number; }
