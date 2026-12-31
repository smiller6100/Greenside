// How far a course is: its place, its scorecard, its map. One answer for the Course Workspace, the search and the lists, from what the server holds.
// "done" is only said when nothing is missing; what is missing is named. Nothing here changes a course.
export type StepState = "done" | "part" | "todo";
export type Step = { id: "place" | "card" | "map"; label: string; state: StepState; say: string };
export type HoleHas = { ref: number; path: boolean; tee: boolean; green: boolean };

const list = (a: number[]) => (a.length === 1 ? `hole ${a[0]}` : `holes ${a.slice(0, 8).join(", ")}${a.length > 8 ? ` and ${a.length - 8} more` : ""}`);
export const holesHave = (holes: any[] | null | undefined): HoleHas[] => (holes || []).map((h) => ({ ref: Number(h?.ref), path: Array.isArray(h?.line) && h.line.length >= 2, tee: !!(h?.tee || (h?.tees || []).length || (h?.teeAreas || []).length), green: !!(h?.greenC || (h?.green || []).length) }));

/** `want`: the hole numbers the scorecard (or, before there is one, the map) says there are. */
export function mapStep(holes: any[] | null | undefined, want: number[], o: { mismatch?: boolean; verified?: boolean; draft?: boolean; live?: boolean } = {}): Step {
  const has = holesHave(holes), at = (n: number) => has.find((h) => h.ref === n), nums = want.length ? want : has.map((h) => h.ref), tail = o.live ? " From OpenStreetMap, not saved yet." : "";
  if (!has.length) return { id: "map", label: "Map", state: "todo", say: "No hole is drawn yet." };
  if (o.mismatch) return { id: "map", label: "Map", state: "part", say: "The map and the scorecard do not match." };
  const none = nums.filter((n) => !at(n)), noTee = nums.filter((n) => at(n) && !at(n)!.tee), noGreen = nums.filter((n) => at(n) && !at(n)!.green);
  const miss = [none.length ? `${none.length === nums.length ? "No hole" : list(none).replace(/^h/, "H")} ${none.length === nums.length ? "is" : none.length === 1 ? "is not" : "are not"} drawn.` : "", noTee.length ? `No tee on ${list(noTee)}.` : "", noGreen.length ? `No green on ${list(noGreen)}.` : ""].filter(Boolean);
  if (miss.length) return { id: "map", label: "Map", state: "part", say: miss.join(" ") + tail };
  return { id: "map", label: "Map", state: o.live ? "part" : "done", say: `All ${nums.length} holes have a tee and a green.${o.verified ? " Verified." : ""}${o.draft ? " Your draft is not published yet." : ""}${tail}` };
}
export function cardStep(level: string, missing: string[], holes: number, draft: boolean): Step {
  const d = draft ? " An unfinished draft is kept." : "";
  if (level === "verified" || level === "complete") return { id: "card", label: "Scorecard", state: "done", say: `${holes} holes, every tee complete.${level === "verified" ? " Verified." : " Not verified yet."}${d}` };
  return { id: "card", label: "Scorecard", state: holes ? "part" : "todo", say: `${missing[0] || "There is no scorecard yet."}${missing.length > 1 ? ` ${missing.length - 1} more to fix.` : ""}${d}` };
}
export const placeStep = (at: { lat?: number | null; lng?: number | null }): Step => (at.lat != null && at.lng != null ? { id: "place", label: "Location", state: "done", say: "On the map." } : { id: "place", label: "Location", state: "todo", say: "Golfers get no map until the course has a place." });
/** The next thing to do, or null when all three are done. */
export const nextStep = (steps: Step[]): Step | null => steps.find((s) => s.state !== "done") || null;

/** How ready a course is, in four words. The map and the scorecard are judged apart: a valid scorecard is playable with no map (scores, no GPS), and a
 *  whole map without a valid scorecard is mapped, never playable.
 *    discovered  GS2 knows the course and its place     mapped    every hole of the scorecard has a usable map
 *    playable    the scorecard is whole and nothing on it is in doubt     verified  a person confirmed both */
export type Stage = "discovered" | "mapped" | "playable" | "verified";
export const STAGE_LABEL: Record<Stage, string> = { discovered: "Discovered", mapped: "Mapped", playable: "Playable", verified: "Verified" };
type Ready = { card: { level?: string | null }; map: { status?: string | null; assoc?: string | null } };
export const isMapped = (c: Ready) => (c.map.status === "complete" || c.map.status === "verified") && c.map.assoc !== "mismatch";
export const isPlayable = (c: Ready) => c.card.level === "complete" || c.card.level === "verified";
export const isVerified = (c: Ready) => c.card.level === "verified" && c.map.status === "verified" && c.map.assoc !== "mismatch";
export const courseStage = (c: Ready): Stage => (isVerified(c) ? "verified" : isPlayable(c) ? "playable" : isMapped(c) ? "mapped" : "discovered");

/** A course of a state's list that still needs work: its scorecard, or holes the map has only in part. A course the map has only as an outline can still be scored. */
export const toFinish = (r: any): boolean => r.st === "done" && !(r.card && (r.map || r.geo === "none"));

/** What is known of a course that is on OpenStreetMap only, in four words. */
export const OSM_SAY: Record<string, [string, string]> = { complete: ["Every hole on the map", "ok"], layouts: ["Several layouts on the map", "ok"], partial: ["Part of the holes on the map", "warn"], none: ["Only the outline on the map", ""] };
export const osmSay = (r: { geo?: string | null; holes?: number; whole?: boolean; nine?: 1; lack?: number[] }): [string, string] | null => (r.nine ? ["All 9 holes on the map", "ok"] : r.lack?.length ? [`${r.lack.length > 1 ? "Holes" : "Hole"} ${r.lack.length > 4 ? `${r.lack.slice(0, 4).join(", ")} and ${r.lack.length - 4} more` : r.lack.join(", ")} left to map`, "warn"] : r.geo && OSM_SAY[r.geo] ? OSM_SAY[r.geo] : r.holes === undefined ? null : r.whole ? OSM_SAY.complete : r.holes ? [`${r.holes} holes on the map`, r.holes >= 9 ? "ok" : "warn"] : OSM_SAY.none);
