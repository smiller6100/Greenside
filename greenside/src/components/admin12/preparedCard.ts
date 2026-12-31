// The scorecard already read for one course, by hand or by the reader: what "Build Course" starts its
// unfinished scorecard from. Found by the course's own outline on OpenStreetMap, never by its name.
import { clubCard, clubCourses, type ClubCard } from "../../lib/clubCard";
import { stateOfAddress } from "../../lib/usStates";
import { preparedData } from "./preparedData";
export async function preparedCard(adminKey: string, sources: any, where: string): Promise<{ from: string; ask?: ClubCard["ask"]; holes: any[]; tees: any[]; defaultTee: string } | null> {
  const st = (stateOfAddress(where) || "").toLowerCase(), ids = new Set((JSON.stringify(sources?.osm ?? "").match(/[wr]\d+/g) || [])); if (!st || !ids.size) return null;
  for (const kind of ["cards", "auto"] as const) { const mine = ((await preparedData<ClubCard[]>(adminKey, kind, st)) || []).filter((c) => ids.has(c.id)).flatMap(clubCourses); if (!mine.length) continue;
    if (mine.length > 1 || mine[0].hold) return null; /* several courses under one outline, or a card somebody set aside: Statewide Imports says which is which */ const c = clubCard(mine[0]).card; return { from: mine[0].url, ...(mine[0].ask ? { ask: mine[0].ask } : {}), ...c }; }
  return null;
}
