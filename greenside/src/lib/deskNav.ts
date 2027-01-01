// [DESK8] #24 desktop shell routing (pure; unit-tested in worker/desk8_status_test.mjs).
import { cmOrgOf, type GolferNavId } from "./navRoutes";

/** The desktop layout breakpoint: the persistent golfer rail and the wide screen layouts start here. */
export const DESK_QUERY = "(min-width: 1024px)";

/** Which golfer-menu item a hash belongs to (null = not a golfer-menu screen). */
export function navIdOf(hash: string): GolferNavId | null {
  const h = String(hash || "");
  if (cmOrgOf(h)) return null; // [P13-NAV] a club event being run is Course Management, never "Tournaments" etc.
  if (h === "" || h === "#" || h === "#/" || h.startsWith("#/play")) return "everyday";
  if (h.startsWith("#/cup")) return "cup";
  if (h.startsWith("#/tournaments") || h.startsWith("#/t/")) return "tournaments";
  if (h.startsWith("#/leagues")) return "leagues";
  if (h.startsWith("#/history") || h.startsWith("#/import")) return "history";
  if (h.startsWith("#/stats")) return "stats";
  if (h.startsWith("#/bag")) return "bag";
  if (h.startsWith("#/friends")) return "friends";
  if (h.startsWith("#/profile")) return "settings";
  return null;
}
