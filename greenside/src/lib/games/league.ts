// GAMES9 — catalog <-> league bridge (LGSCHED9 hook: leagueCore registerLeagueGame / leagueGames / gameFormat).
// Every catalog game playable in a league today is scored by one of the league's OWN ranking engines
// (net | gross | stableford | match) which already exist as league game ids. Registering catalog aliases
// ("stroke-net" next to "net") would only duplicate options in the event editor and suggest catalog variants
// (allowance %, tie rules) that the league engine does not apply — decorative, which GAMES9 rules out.
// So this bridge only translates ids; new league games get registered here once a catalog engine is wired
// into league standings (Phase 2 in GAME_CATALOG.md).
import { gamesFor } from "./catalog.ts";

export const CATALOG_TO_LEAGUE: Record<string, string> = {
  "stroke-net": "net", "stroke-gross": "gross", "stableford": "stableford", "match-singles": "match", "match-fourball": "match",
};
export const leagueIdFor = (catalogId: string): string | null => CATALOG_TO_LEAGUE[catalogId] ?? null;
// Catalog games playable in the league context that have NO league engine yet (must be empty for honesty).
export const unmappedLeagueGames = (): string[] => gamesFor("league").map((g) => g.id).filter((id) => !CATALOG_TO_LEAGUE[id]);
