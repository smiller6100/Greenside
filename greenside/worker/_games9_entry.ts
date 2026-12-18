// GAMES9 — test entry: the pure game catalog, its engines and the everyday-round adapter.
export * from "../src/lib/games/catalog";
export * from "../src/lib/games/round";
export { vegasNumber, matchStrokes } from "../src/lib/games/match";
export { WHS_ALLOWANCES } from "../src/lib/whs";
export { CATALOG_TO_LEAGUE, leagueIdFor, unmappedLeagueGames } from "../src/lib/games/league";
export { leagueGames, gameFormat } from "../src/lib/leagueCore";
