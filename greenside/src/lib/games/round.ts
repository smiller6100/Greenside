// GAMES9 — the everyday Round's game selection: what the format picker writes into a round, how a round's state
// becomes catalog cards, and the boards the Round leaderboard shows. PURE.
//
// Stored on the round (new plain keys on the GolfRound state; older SPAs ignore them):
//   gameId       the main format (null = the classic Net / Gross tabs only)
//   gameConfig   its cleaned variant settings (catalog.cleanConfig)
//   sideGames    [{ gameId, gameConfig }] side games scored by the catalog (skins...)
// Legacy compatibility (old SPAs keep working until their service worker updates):
//   formats      always carries net (or gross for a gross format) so an old leaderboard has a tab to show.
//   games        wolf / bbb picked in the picker set games.wolf / games.bbb, so their existing Hole-view input
//                (wolf picks, BBB awards) and Games panel are reused — one engine, one input path.
import { gameDef, gamesFor, cleanConfig, defaultConfig, scoreGame, type GameConfig } from "./catalog.ts";
import type { GameCards, GameResult, Handicaps } from "./core.ts";

export interface GameSel { gameId: string; gameConfig: GameConfig }
export interface RoundGames { main: GameSel; sides: GameSel[] }
export const LEGACY_SIDE: Record<string, string> = { wolf: "wolf", bbb: "bbb" };
const LEGACY_ONLY = ["nines", "sixes", "vegas", "nassau", "bestball"] as const; // pre-GAMES9 side games: kept as they are
export const legacyName: Record<string, string> = { nines: "Nines (classic)", sixes: "Sixes (classic)", vegas: "Vegas (classic)", nassau: "Nassau (classic)", bestball: "Best Ball (classic)" };

export const DEFAULT_GAMES = (): RoundGames => ({ main: { gameId: "stroke-net", gameConfig: defaultConfig("stroke-net") }, sides: [] });

const isDefault = (s: GameSel) => JSON.stringify(cleanConfig(s.gameId, s.gameConfig)) === JSON.stringify(defaultConfig(s.gameId));

// What the round stores for a picker selection (create payload / setRules).
// prev = the round's stored state (Edit round). A classic Net/Gross round keeps the extra legacy tabs it already
// had (Net + Gross together, Stableford, Chicago, field Skins) so an edit never silently drops one. Legacy-only side
// games travel as "legacy:<k>" sides, so removing one in Edit round really removes it.
export function payloadFromGames(sel: RoundGames, prev: { formats?: any } = {}): { formats: Record<string, boolean>; games: Record<string, boolean>; gameId: string | null; gameConfig: GameConfig | null; sideGames: GameSel[] } {
  const main = sel.main;
  const mcfg = cleanConfig(main.gameId, main.gameConfig);
  const gross = main.gameId === "stroke-gross" || mcfg.competition === "gross";
  const formats = { net: !gross, gross, stableford: false, chicago: false, skins: false };
  const classic = (main.gameId === "stroke-net" || main.gameId === "stroke-gross") && isDefault(main);
  const pf = prev?.formats || {};
  if (classic) {
    if (pf.net && pf.gross) { formats.net = true; formats.gross = true; }
    for (const k of ["stableford", "chicago", "skins"] as const) if (pf[k]) formats[k] = true;
  }
  const games: Record<string, boolean> = { wolf: false, nines: false, sixes: false, vegas: false, nassau: false, bbb: false, bestball: false };
  const sideGames: GameSel[] = [];
  for (const s of sel.sides) {
    if (s.gameId.startsWith("legacy:")) { const k = s.gameId.slice(7); if ((LEGACY_ONLY as readonly string[]).includes(k)) games[k] = true; continue; }
    if (LEGACY_SIDE[s.gameId]) { games[LEGACY_SIDE[s.gameId]] = true; continue; }
    sideGames.push({ gameId: s.gameId, gameConfig: cleanConfig(s.gameId, s.gameConfig) });
  }
  return { formats, games, gameId: classic ? null : main.gameId, gameConfig: classic ? null : mcfg, sideGames };
}

// The picker's view of an existing round (Edit round): catalog fields first, else the classic formats.
export function gamesFromRound(st: any): RoundGames {
  const f = st?.formats || {};
  const main: GameSel = st?.gameId && gameDef(st.gameId)
    ? { gameId: st.gameId, gameConfig: cleanConfig(st.gameId, st.gameConfig) }
    : { gameId: f.net || !f.gross ? "stroke-net" : "stroke-gross", gameConfig: defaultConfig(f.net || !f.gross ? "stroke-net" : "stroke-gross") };
  const sides: GameSel[] = [];
  for (const s of Array.isArray(st?.sideGames) ? st.sideGames : []) if (gameDef(s?.gameId)) sides.push({ gameId: s.gameId, gameConfig: cleanConfig(s.gameId, s.gameConfig) });
  const g = st?.games || {};
  if (g.wolf) sides.push({ gameId: "wolf", gameConfig: {} });
  if (g.bbb) sides.push({ gameId: "bbb", gameConfig: {} });
  for (const k of LEGACY_ONLY) if (g[k]) sides.push({ gameId: `legacy:${k}`, gameConfig: {} });
  return { main, sides };
}

// Server-side cleaning of what a client sends (create / setRules). Unknown or unplayable ids are dropped; the main
// format cannot be a pure side game (skins, Wolf, BBB, contests); side games exclude the main format and the classic
// Net / Gross tabs; at most four; no duplicates. Wolf / BBB travel as games.wolf / games.bbb, never here.
export const SIDE_ONLY = ["skins-gross", "skins-net", "wolf", "bbb", "ctp", "longest-drive"];
export function cleanRoundGames(raw: { gameId?: any; gameConfig?: any; sideGames?: any }): { gameId: string | null; gameConfig: GameConfig | null; sideGames: GameSel[] } {
  const ok = new Set(gamesFor("everyday").map((g) => g.id));
  const id = typeof raw?.gameId === "string" && ok.has(raw.gameId) && !SIDE_ONLY.includes(raw.gameId) ? raw.gameId : null;
  const sides: GameSel[] = []; const seen = new Set<string>([id || "", "stroke-net", "stroke-gross"]);
  for (const s of Array.isArray(raw?.sideGames) ? raw.sideGames.slice(0, 8) : []) {
    const sid = typeof s?.gameId === "string" ? s.gameId : "";
    if (!ok.has(sid) || LEGACY_SIDE[sid] || seen.has(sid) || sides.length >= 4) continue;
    seen.add(sid); sides.push({ gameId: sid, gameConfig: cleanConfig(sid, s.gameConfig) });
  }
  return { gameId: id, gameConfig: id ? cleanConfig(id, raw.gameConfig) : null, sideGames: sides };
}

// Round state -> catalog input. Handicaps: the round's entered handicap is an 18-hole Course Handicap; a 9-hole
// round plays off half of it (the WHS 9-hole convention), rounded with the allowance in the engine. A handicap
// marked unset is null (net shown as provisional). Handicaps "Off" for the round: everyone plays off zero.
export function cardsFromRound(st: any, teams?: string[][] | null): { cards: GameCards; handicaps: Handicaps; hcpOff: boolean } {
  const holes = (st?.course || []).map((h: any) => ({ num: Number(h.num), par: Number(h.par) || 4, si: Number(h.si) || Number(h.num) }));
  const players = (st?.players || []).map((p: any) => ({ id: String(p.id), name: String(p.name || "?") }));
  const hcpOff = st?.handicapMode === "gross";
  const nine = holes.length <= 9;
  const handicaps: Handicaps = {};
  for (const p of st?.players || []) handicaps[p.id] = hcpOff ? 0 : p.hcpSet === false ? null : (Number(p.hcp) || 0) / (nine ? 2 : 1);
  // Tee categories — a golfer on another tee / category brings their own rows (state.playerCards, server-resolved).
  const playerHoles: Record<string, { num: number; par: number; si: number }[]> = {};
  for (const [pid, pc] of Object.entries((st?.playerCards || {}) as Record<string, any>)) {
    const hs = Array.isArray(pc?.holes) ? pc.holes : [];
    if (hs.length === holes.length && hs.every((h: any, i: number) => Number(h?.num) === holes[i].num)) playerHoles[pid] = hs.map((h: any, i: number) => ({ num: holes[i].num, par: Number(h.par) || holes[i].par, si: Number(h.si) || holes[i].si }));
  }
  return { cards: { holes, players, ...(Object.keys(playerHoles).length ? { playerHoles } : {}), scores: st?.scores || {}, teams: teams || null, extra: { wolf: st?.wolf || {}, bbb: st?.bbb || {}, contests: st?.contests || {}, teamScores: st?.teamScores || {} } }, handicaps, hcpOff };
}

export interface Board { key: string; gameId: string; name: string; result: GameResult; hcpOff: boolean }
// The catalog boards a round's leaderboard shows (main format when it is not a classic tab, then side games).
export function roundBoards(st: any): Board[] {
  const out: Board[] = [];
  const add = (key: string, s: GameSel) => {
    const def = gameDef(s.gameId); if (!def) return;
    const cfg = cleanConfig(s.gameId, s.gameConfig);
    const { cards, handicaps, hcpOff } = cardsFromRound(st, cfg.teams);
    const result = scoreGame(s.gameId, hcpOff ? { ...cfg, competition: "gross" } : cfg, cards, handicaps);
    out.push({ key, gameId: s.gameId, name: def.name, result, hcpOff });
  };
  if (st?.gameId && gameDef(st.gameId)) add(`g:${st.gameId}`, { gameId: st.gameId, gameConfig: st.gameConfig });
  for (const s of Array.isArray(st?.sideGames) ? st.sideGames : []) if (gameDef(s?.gameId)) add(`g:${s.gameId}`, s);
  return out;
}
