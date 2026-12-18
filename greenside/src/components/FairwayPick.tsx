// STATS9 — the compact fairway control for the hole view's card/no-map strip (shown while the hole map loads, when a
// course has no map, and in the diagram view). Before STATS9 this strip offered only "hit" and "miss": a miss tapped
// here was stored as fir:false with NO direction ("missed, side unknown"), while the map dock and the score editor
// offered Left · Hit · Right. A golfer recording a left or right miss while the map was still loading lost the
// direction at the source. Now every quick fairway control records the same three choices through the same wire
// value (lib/fairway firWire: "L" | true | "R"; tap the selected choice again to clear).
// A legacy recorded miss without a direction (fir:false, no fwMiss) is shown honestly — both miss buttons carry a
// "miss" outline and the group's name says "missed, direction not tracked" — and tapping Left or Right adds the side.
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import type { FairwayVal } from "../lib/fairway";

export default function FairwayPick({ value, onChange, size = 15 }: { value: FairwayVal; onChange: (v: FairwayVal) => void; size?: number }) {
  const pick = (v: "left" | "hit" | "right") => onChange(value === v ? null : v);
  const unk = value === "miss";
  return (
    <div className={`s9-fwpick${unk ? " is-miss" : ""}`} role="group" aria-label={unk ? "fairway — missed, direction not tracked" : "fairway"}>
      <button type="button" className={value === "left" ? "on miss" : ""} onClick={() => pick("left")} aria-pressed={value === "left"} aria-label="fairway missed left"><ArrowLeft size={size} strokeWidth={2.8} /></button>
      <button type="button" className={value === "hit" ? "on hit" : ""} onClick={() => pick("hit")} aria-pressed={value === "hit"} aria-label="fairway hit"><Check size={size} strokeWidth={3} /></button>
      <button type="button" className={value === "right" ? "on miss" : ""} onClick={() => pick("right")} aria-pressed={value === "right"} aria-label="fairway missed right"><ArrowRight size={size} strokeWidth={2.8} /></button>
    </div>
  );
}
