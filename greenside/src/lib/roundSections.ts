// Package 16 B-2: which Scorecard sections a round has, and what stands in Games. PURE. Nothing is calculated here: the
// standings come from computeStandings, the catalog's boards and computeGames, as before.
import type { Section } from "../components/hole/OnCourse";
import type { RoundState } from "./golf";
import { gameDef } from "./games/catalog";
import type { Board } from "./games/round";

export type GameTab = { key: string; label: string };
const NET = "stroke-net", GROSS = "stroke-gross";

/** Net and Gross stand on every golfer's own strokes, so they are offered where those count: classic stroke play and the
 *  individual formats. In a match, a team format or a scramble the round carries a net tab only so that an older app has
 *  one to show; there the standing is the game itself. */
export function roundSections(st: RoundState, boards: Board[], gamesOn: boolean): { has: Section[]; tabs: GameTab[]; board: { net?: Board; gross?: Board } } {
  const s = st as any, f = s.formats || {}, off = s.handicapMode === "gross", tour = !!s.tournament, outing = !!s.outing && !tour;
  const main = s.gameId && !tour ? gameDef(s.gameId) : null, own = (!main || main.family === "individual") && !(s.outing && s.teamMode === "scramble");
  const net = boards.find((b) => b.gameId === NET && !b.hcpOff), gross = boards.find((b) => b.gameId === GROSS || (b.gameId === NET && b.hcpOff));
  const inGames = boards.filter((b) => b !== net && b !== gross), tab = (b: Board) => ({ key: b.key, label: b.name });
  const tabs: GameTab[] = [
    ...inGames.filter((b) => b.gameId === s.gameId).map(tab),
    ...(outing ? [{ key: "teams", label: "Teams" }] : []),
    ...([["stableford", "Stableford"], ["chicago", "Chicago"], ["skins", "Skins"]] as const).filter(([k]) => f[k]).map(([key, label]) => ({ key, label })),
    ...(gamesOn ? [{ key: "play", label: "Side games" }] : []),
    ...inGames.filter((b) => b.gameId !== s.gameId).map(tab),
    ...(outing ? [{ key: "fieldskins", label: "Skins" }, { key: "contests", label: "Contests" }, { key: "flights", label: "Flights" }, { key: "results", label: "Results" }] : []),
  ];
  const has: Section[] = ["card"];
  if (own && !off && (f.net || net)) has.push("net");
  if (own && (f.gross || gross || (off && f.net))) has.push("gross");
  if (tabs.length) has.push("games");
  return { has, tabs, board: { net, gross } };
}
/** Where the Scorecard opens: a golfer's own card; for someone watching, what the round is played for. */
export function openSection(st: RoundState, has: Section[], playing: boolean): Section {
  const s = st as any; if (playing) return "card";
  if (has.includes("games") && !s.tournament && (s.outing || s.gameId)) return "games";
  return has.find((x) => x !== "card") || "card";
}
