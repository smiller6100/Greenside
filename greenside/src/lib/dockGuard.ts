// SV2 — the putts/strokes rule (lib/statValidity) applied to the QUICK hole-view controls: the map dock (HoleMapGL)
// and the no-map steppers. OWNER-4: the dock never opens the editor, so a change the rule would refuse is never
// sent from there. The control is capped and the reason is shown inline, next to the control. The full fix
// (set putts / clear putts / keep strokes) stays in the shared ScoreEditor, opened from a Scorecard cell.
import { strokesBelowPutts, puttsAboveStrokes } from "./statValidity";

const pl = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

// The highest putts value the quick controls may record for a hole with these strokes (unknown strokes: no cap).
export const puttsCap = (strokes: number | null | undefined): number =>
  typeof strokes === "number" && strokes > 0 ? Math.min(10, strokes) : 10;

// Why a strokes target can't be recorded from the quick controls (null = fine). `canFixPutts`: the putts are
// this device's to change right here (the dock's putts control), so the note points at it; otherwise at the card.
export function strokesBlock(target: number | null, putts: number | null | undefined, canFixPutts: boolean): string | null {
  if (target == null || putts == null || !strokesBelowPutts(target, putts)) return null;
  return `${pl(putts, "putt")} recorded — ${pl(target, "stroke")} would be fewer. ${canFixPutts ? "Lower the putts first." : "Correct it from the Scorecard."}`;
}

// Why a putts target can't be recorded (null = fine).
export function puttsBlock(target: number | null, strokes: number | null | undefined): string | null {
  if (target == null || strokes == null || !puttsAboveStrokes(target, strokes)) return null;
  return `Putts can't be more than strokes (${strokes}). Raise the score first.`;
}
