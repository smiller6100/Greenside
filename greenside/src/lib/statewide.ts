// How far each course of a state is, step by step, each step counted for itself. PURE: the server's counts and the list an administrator taps are the same
// questions, so a number and the courses behind it cannot disagree. Nothing here is worked out from another step: a scorecard found is not one that was read,
// one that was read is not ready, and ready is not verified.
export type SiteSaid = "card" | "none" | "closed" | "unsure" | "env" | "down" | "nosite";
type R = any;
const live = (r: R) => !!r.cid && !r.draft && !r.off;

/** What a person has to settle about a course before it can go on: where it is, in the order it is asked. `hole`: the hole to open. */
export function toSettle(r: R): { what: "shape" | "changed" | "twice" | "name" | "site" | "read"; say: string; hole?: number } | null {
  if (r.held) return { what: "shape", say: `${r.held} shape${r.held > 1 ? "s" : ""} to check${r.at?.length ? ` on hole ${r.at.slice(0, 4).join(", ")}` : ""}`, ...(r.at?.length ? { hole: r.at[0] } : {}) };
  if (r.moved && r.map) return { what: "changed", say: "OpenStreetMap changed it since the last list" };
  if (r.twice) return { what: "twice", say: "Drawn twice, or inside another of the same name" };
  if (!r.name) return { what: "name", say: "It has no name on the map" };
  if (r.site === "unsure") return { what: "site", say: `${host(r.url)} may be another course's site` };
  if (r.asks && !live(r)) return { what: "read", say: `${r.asks} question${r.asks > 1 ? "s" : ""} about its scorecard` };
  return null;
}
export const host = (u?: string) => String(u || "Its website").replace(/^https?:\/\/(www\.)?/, "").split("/")[0];
/** Why there is no scorecard from the club's website, in the words an administrator reads. */
export const SITE_SAY: Partial<Record<SiteSaid, (u?: string) => string>> = { closed: (u) => `${host(u)} does not allow automated reading`, none: (u) => `No scorecard on ${host(u)}`, env: (u) => `${host(u)} has not been opened yet`, down: (u) => `${host(u)} did not answer`, nosite: () => "No website found" };

/** The steps, in the order the work goes. */
export const STEPS: { k: string; label: string; is: (r: R) => boolean; warn?: true }[] = [
  { k: "all", label: "Discovered", is: () => true },
  { k: "site", label: "Website found", is: (r) => !!r.url && r.site !== "unsure" },
  { k: "found", label: "Scorecard found", is: (r) => r.site === "card" },
  { k: "read", label: "Extraction completed", is: (r) => !!r.read },
  { k: "score", label: "Ready for scoring", is: (r) => !!r.card },
  { k: "gps", label: "Ready for GPS", is: (r) => !!(r.card && r.map && live(r)) },
  { k: "confirm", label: "Awaiting verification", is: (r) => !!(r.cid && !r.off && (r.card || r.map) && !(r.conf && r.mapConf)) },
  { k: "live", label: "Published", is: live },
  { k: "review", label: "Needs review", is: (r) => !!toSettle(r), warn: true },
  { k: "shut", label: "Source unavailable or restricted", is: (r) => r.site === "closed" || r.site === "down" || r.site === "env", warn: true },
];
export const stepCounts = (rows: R[]): Record<string, number> => Object.fromEntries(STEPS.map((s) => [s.k, rows.filter(s.is).length]));
