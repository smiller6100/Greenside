// The scorecard already read for one course, by hand or by the reader (src/courses/<state>.json, src/courses/auto/<state>.json): what "Build Course" starts its
// unfinished scorecard from. Found by the course's own outline on OpenStreetMap, never by its name.
import { clubCard, clubCourses, type ClubCard } from "../../lib/clubCard";
import { stateOfAddress } from "../../lib/usStates";
const FILES = import.meta.glob<{ default: unknown }>("../../courses/*.json"), AUTO = import.meta.glob<{ default: unknown }>("../../courses/auto/*.json");
export async function preparedCard(sources: any, where: string): Promise<{ from: string; ask?: ClubCard["ask"]; holes: any[]; tees: any[]; defaultTee: string } | null> {
  const st = (stateOfAddress(where) || "").toLowerCase(), ids = new Set((JSON.stringify(sources?.osm ?? "").match(/[wr]\d+/g) || [])); if (!st || !ids.size) return null;
  for (const f of [FILES[`../../courses/${st}.json`], AUTO[`../../courses/auto/${st}.json`]]) { if (!f) continue; const mine = ((await f()).default as ClubCard[]).filter((c) => ids.has(c.id)).flatMap(clubCourses); if (!mine.length) continue;
    if (mine.length > 1 || mine[0].hold) return null; /* several courses under one outline, or a card somebody set aside: Statewide Imports says which is which */ const c = clubCard(mine[0]).card; return { from: mine[0].url, ...(mine[0].ask ? { ask: mine[0].ask } : {}), ...c }; }
  return null;
}
