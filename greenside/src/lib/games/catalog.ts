// GAMES9 — the GS2 golf game catalog: one typed definition per game (memo §9), its rule variants, handicap
// allowance, required input, tie handling, where it is genuinely playable, and the pure scoring entry point
//
//   scoreGame(gameId, config, cards, handicaps) -> GameResult
//
// that everyday rounds (src/lib/games/round.ts), league events (LGSCHED9: per-event rules) and tests call.
//
// `playable` is DERIVED, never typed: a game is playable only when every pillar — engine, required input, handicap
// calculation, results, UX and automated tests — names where it exists. A game with any pillar missing is in the
// register (docs/review/games9/GAME_CATALOG.md) but is never offered by the format picker. `availableIn` lists the
// contexts in which all pillars exist; the picker filters by context.
//
// Handicap allowances: USGA Rules of Handicapping, Appendix C. `source`:
//   "appendix-c"          the format is listed in Appendix C and this is its recommended allowance
//   "appendix-c-applied"  a GS2 game whose scoring IS a listed format (Nassau = match play; 6-6-6 = four-ball match)
//   "custom"              not covered by Appendix C: a GS2 default, labelled "GS2 custom" wherever it is shown
// The usga.org page could not be fetched from this environment (proxy: host not allowed, 2026-12-17 and again
// 2026-12-18). Values marked `confirmed: true` are the ones the owner's reviewer confirmed against Appendix C (memo
// §3 of Package 8: individual stroke 95, singles 100, four-ball stroke 85, four-ball match 90, foursomes 50, scramble
// 35/15 and 25/20/15/10, all four 100). The rest (Stableford / Par-Bogey / Maximum Score 95, best 1 of 4 75%, best
// 2 of 4 85%, best 3 of 4 100%, greensomes and Chapman 60/40) are from Appendix C as published in 2024 but were not
// re-verified here: `confirmed: false`, listed for the reviewer in GAME_CATALOG.md.
import { type GameCards, type Handicaps, type GameResult, type Family, type Context, failed } from "./core.ts";
import { scoreIndividual, MOD_TABLE_DEFAULT, QUOTA_TABLE_DEFAULT } from "./individual.ts";
import { scoreMatch, scoreNassau, scoreRoundRobin, scoreSixes, scoreNinePoints, scoreVegas } from "./match.ts";
import { scoreBestN, scoreScramble } from "./team.ts";
import { scoreSkins, scoreLegacyGame, scoreContest } from "./side.ts";

export type { GameCards, Handicaps, GameResult, Family, Context } from "./core.ts";

export type VariantDef =
  | { key: string; label: string; kind: "choice"; options: { value: string; label: string }[]; default: string; help?: string }
  | { key: string; label: string; kind: "table"; rows: { key: string; label: string }[]; default: Record<string, number>; presets?: { label: string; value: Record<string, number> }[]; help?: string }
  | { key: "allowance"; label: string; kind: "allowance"; options: number[]; help?: string }
  | { key: "teams"; label: string; kind: "teams"; size: number; help?: string };

export type AllowanceSource = "appendix-c" | "appendix-c-applied" | "custom" | "none";
export interface AllowanceDef { pct: number[]; source: AllowanceSource; confirmed: boolean; label: string; casualPct?: number;
  auto?: string }             // the allowance follows the team size unless the organizer sets one ("100% singles, 90% four-ball")
export type Input = "strokes" | "team-ball" | "wolf-pick" | "bbb-awards" | "distance" | "drive-count" | "mystery-draw" | "putt-length";
export interface Pillars { engine: string | null; input: string | null; handicap: string | null; results: string | null; ux: string | null; tests: string | null }
export interface GameDef {
  id: string; family: Family; name: string; short: string; rules: string[];
  players: { min: number; max: number; exact?: number[]; label: string };
  teamSize?: number;            // golfers per team / side, when the game is played in teams
  holes?: 18;                   // needs an 18-hole round
  inputs: Input[];
  allowance: AllowanceDef;
  variants: VariantDef[];
  better: "low" | "high";
  tie: string;
  pillars: Partial<Record<Context, Pillars>>;
  keywords?: string;
  legacy?: { games?: "wolf" | "bbb" };   // everyday: scored + entered through the existing Round engine/UI
}

const NET_GROSS: VariantDef = { key: "competition", label: "Scoring", kind: "choice", options: [{ value: "net", label: "Net" }, { value: "gross", label: "Gross" }], default: "net" };
const TIE: VariantDef = { key: "tieBreak", label: "Ties", kind: "choice", options: [{ value: "share", label: "Share the position" }, { value: "cardoff", label: "Card-off (last 9, 6, 3, 1)" }], default: "share" };
const ALLOW = (options: number[]): VariantDef => ({ key: "allowance", label: "Handicap allowance", kind: "allowance", options });
const TEAMS = (size: number): VariantDef => ({ key: "teams", label: "Teams", kind: "teams", size });

// Where the existing GS2 surfaces already deliver each pillar (file / test names; see GAME_CATALOG.md).
const EVERYDAY = (engine: string, tests = "worker/games9_test.mjs; ux/games9_app_test.mjs"): Pillars => ({
  engine, input: "Everyday Round scorecard (stroke scores only)", handicap: "src/lib/games/core.ts playingHcp + allocateStrokes",
  results: "GameBoard (Round leaderboard)", ux: "FormatPicker (round setup + Edit round)", tests,
});

export const GAMES: GameDef[] = [
  // ---------------------------------------------------------------- individual
  { id: "stroke-net", family: "individual", name: "Net stroke play", short: "Lowest net total wins.", rules: ["Every stroke counts.", "Handicap strokes come off by stroke index."],
    players: { min: 1, max: 99, label: "Any number" }, inputs: ["strokes"], better: "low", tie: "Shared, or card-off",
    allowance: { pct: [95], source: "appendix-c", confirmed: true, label: "Individual stroke play", casualPct: 100 }, variants: [ALLOW([100, 95, 90, 85, 80]), TIE],
    keywords: "medal net stroke", pillars: {
      everyday: { ...EVERYDAY("golf.ts computeStandings (Net tab) + games/individual.ts"), tests: "worker/stage_a2e_formats_test.mjs; worker/games9_test.mjs" },
      league: { engine: "leagueCore.ts eventResult", input: "Round card", handicap: "leagueCore course handicap", results: "League standings", ux: "Leagues season setup", tests: "worker/p4_league_core_test.mjs" },
      tournament: { engine: "tournament.ts computeBoard", input: "Round card", handicap: "whs.ts (95% default, WHS8)", results: "Tournament board", ux: "Tournament setup", tests: "worker/whs8_fixtures_test.mjs; worker/t0_tournament_test.mjs" },
      outing: { engine: "golf.ts computeStandings", input: "Outing card", handicap: "full Course Handicap", results: "Outing leaderboard", ux: "Outing dashboard", tests: "worker/b2_scoring_correctness_test.mjs" } } },
  { id: "stroke-gross", family: "individual", name: "Gross stroke play", short: "Lowest total strokes wins. No handicaps.", rules: ["Every stroke counts.", "No handicap strokes."],
    players: { min: 1, max: 99, label: "Any number" }, inputs: ["strokes"], better: "low", tie: "Shared, or card-off",
    allowance: { pct: [], source: "none", confirmed: true, label: "No handicap" }, variants: [TIE], keywords: "medal scratch",
    pillars: {
      everyday: { ...EVERYDAY("golf.ts computeStandings (Gross tab) + games/individual.ts"), tests: "worker/stage_a2e_formats_test.mjs; worker/games9_test.mjs" },
      league: { engine: "leagueCore.ts", input: "Round card", handicap: "none", results: "League standings", ux: "Leagues season setup", tests: "worker/p4_league_core_test.mjs" },
      tournament: { engine: "tournament.ts computeBoard", input: "Round card", handicap: "none", results: "Tournament board", ux: "Tournament setup", tests: "worker/t0_tournament_test.mjs" },
      outing: { engine: "golf.ts computeStandings", input: "Outing card", handicap: "none", results: "Outing leaderboard", ux: "Outing dashboard", tests: "worker/b2_scoring_correctness_test.mjs" } } },
  { id: "stableford", family: "individual", name: "Stableford", short: "Points per hole against par. Most points wins.", rules: ["Net double bogey or worse 0, bogey 1, par 2, birdie 3, eagle 4, albatross 5.", "A bad hole costs no more than zero points."],
    players: { min: 1, max: 99, label: "Any number" }, inputs: ["strokes"], better: "high", tie: "Shared, or card-off",
    allowance: { pct: [95], source: "appendix-c", confirmed: false, label: "Individual Stableford", casualPct: 100 }, variants: [NET_GROSS, ALLOW([100, 95, 90, 85, 80]), TIE], keywords: "points",
    pillars: { everyday: EVERYDAY("games/individual.ts"),
      league: { engine: "leagueCore.ts (golf.ts points)", input: "Round card", handicap: "leagueCore course handicap", results: "League standings", ux: "Leagues season setup", tests: "worker/p4_league_core_test.mjs" } } },
  { id: "stableford-modified", family: "individual", name: "Modified Stableford", short: "Points reward birdies and punish big numbers.", rules: ["Default: albatross +8, eagle +5, birdie +2, par 0, bogey −1, double bogey or worse −3.", "The point table is editable."],
    players: { min: 1, max: 99, label: "Any number" }, inputs: ["strokes"], better: "high", tie: "Shared, or card-off",
    allowance: { pct: [95], source: "appendix-c", confirmed: false, label: "Individual Stableford", casualPct: 100 },
    variants: [NET_GROSS, { key: "table", label: "Points", kind: "table", rows: [{ key: "albatross", label: "Albatross or better" }, { key: "eagle", label: "Eagle" }, { key: "birdie", label: "Birdie" }, { key: "par", label: "Par" }, { key: "bogey", label: "Bogey" }, { key: "double", label: "Double bogey or worse" }], default: MOD_TABLE_DEFAULT,
      presets: [{ label: "Tour (8/5/2/0/−1/−3)", value: MOD_TABLE_DEFAULT }, { label: "Simple (5/4/2/0/−1/−2)", value: { albatross: 5, eagle: 4, birdie: 2, par: 0, bogey: -1, double: -2 } }] }, ALLOW([100, 95, 90, 85, 80]), TIE],
    keywords: "points barracuda", pillars: { everyday: EVERYDAY("games/individual.ts") } },
  { id: "quota", family: "individual", name: "Quota", short: "Score points per hole and beat your quota.", rules: ["Gross points: bogey 1, par 2, birdie 4, eagle 8.", "Quota = 36 (or 39) − Playing Handicap; 9 holes use half.", "Result is points above or below quota."],
    players: { min: 1, max: 99, label: "Any number" }, inputs: ["strokes"], better: "high", tie: "Shared, or card-off",
    allowance: { pct: [100], source: "custom", confirmed: true, label: "GS2 custom: full Course Handicap sets the quota" },
    variants: [{ key: "base", label: "Quota base", kind: "choice", options: [{ value: "36", label: "36" }, { value: "39", label: "39" }], default: "36" },
      { key: "table", label: "Points", kind: "table", rows: [{ key: "eagle", label: "Eagle or better" }, { key: "birdie", label: "Birdie" }, { key: "par", label: "Par" }, { key: "bogey", label: "Bogey" }, { key: "double", label: "Double bogey or worse" }], default: QUOTA_TABLE_DEFAULT }, TIE],
    keywords: "points plus minus", pillars: { everyday: EVERYDAY("games/individual.ts") } },
  { id: "chicago", family: "individual", name: "Chicago", short: "Quota points against 39 minus your handicap.", rules: ["Gross points: bogey 1, par 2, birdie 4, eagle 8.", "Quota = 39 − Playing Handicap; most points over quota wins."],
    players: { min: 1, max: 99, label: "Any number" }, inputs: ["strokes"], better: "high", tie: "Shared, or card-off",
    allowance: { pct: [100], source: "custom", confirmed: true, label: "GS2 custom: full Course Handicap sets the quota" }, variants: [TIE],
    keywords: "quota points", pillars: { everyday: EVERYDAY("games/individual.ts (same table as golf.ts chicagoPts)") } },
  { id: "par-bogey", family: "individual", name: "Par / Bogey", short: "Play each hole against par: win, halve or lose.", rules: ["Net better than par: +1. Net par: 0. Worse: −1.", "Finish \u201c2 up\u201d, \u201call square\u201d or \u201c3 down\u201d."],
    players: { min: 1, max: 99, label: "Any number" }, inputs: ["strokes"], better: "high", tie: "Shared, or card-off",
    allowance: { pct: [95], source: "appendix-c", confirmed: false, label: "Individual Par/Bogey", casualPct: 100 }, variants: [NET_GROSS, ALLOW([100, 95, 90, 85, 80]), TIE],
    keywords: "bogey competition against par", pillars: { everyday: EVERYDAY("games/individual.ts") } },
  { id: "max-score", family: "individual", name: "Maximum Score", short: "Stroke play with a cap on every hole.", rules: ["A hole scores no more than the maximum.", "Default maximum: net double bogey."],
    players: { min: 1, max: 99, label: "Any number" }, inputs: ["strokes"], better: "low", tie: "Shared, or card-off",
    allowance: { pct: [95], source: "appendix-c", confirmed: false, label: "Individual Maximum Score", casualPct: 100 },
    variants: [{ key: "cap", label: "Maximum", kind: "choice", options: [{ value: "ndb", label: "Net double bogey" }, { value: "par3", label: "Par + 3" }, { value: "dpar", label: "Double par" }, { value: "f8", label: "8" }, { value: "f10", label: "10" }], default: "ndb" }, NET_GROSS, ALLOW([100, 95, 90, 85, 80]), TIE],
    keywords: "max cap", pillars: { everyday: EVERYDAY("games/individual.ts") } },

  // ---------------------------------------------------------------- match
  { id: "match-singles", family: "match", name: "Singles match play", short: "One against one, hole by hole.", rules: ["Lower net score wins the hole.", "Ends when one golfer leads by more holes than remain."],
    players: { min: 2, max: 2, exact: [2], label: "2 golfers" }, teamSize: 1, inputs: ["strokes"], better: "high", tie: "Halved match: ½ each",
    allowance: { pct: [100], source: "appendix-c", confirmed: true, label: "Singles match play" }, variants: [NET_GROSS, ALLOW([100, 95, 90, 85, 80])], keywords: "head to head",
    pillars: { everyday: EVERYDAY("games/match.ts (cup.ts computeMatch)"),
      league: { engine: "leagueMatch.ts (cup.ts computeMatch)", input: "Round card", handicap: "leagueMatch playOff", results: "League match standings", ux: "Leagues season setup", tests: "worker/p4_league_core_test.mjs" },
      tournament: { engine: "tourMatch.ts bracket", input: "Round card", handicap: "whs.ts singles", results: "Bracket", ux: "Tournament setup", tests: "worker/whs8_fixtures_test.mjs; worker/t5_formats_test.mjs" },
      cup: { engine: "cup.ts computeMatch", input: "Cup scoring", handicap: "cup.ts", results: "Cup board", ux: "Ryder Cup", tests: "worker/cup_matchstatus_test.mjs" } } },
  { id: "match-fourball", family: "match", name: "Four-ball match play", short: "Two against two, better ball of each side.", rules: ["Each golfer plays their own ball.", "The better net score of each side counts on the hole."],
    players: { min: 4, max: 4, exact: [4], label: "4 golfers" }, teamSize: 2, inputs: ["strokes"], better: "high", tie: "Halved match: ½ each",
    allowance: { pct: [90], source: "appendix-c", confirmed: true, label: "Four-ball match play" }, variants: [TEAMS(2), NET_GROSS, ALLOW([100, 95, 90, 85, 80])], keywords: "better ball best ball 2v2",
    pillars: { everyday: EVERYDAY("games/match.ts (cup.ts computeMatch)"),
      league: { engine: "leagueMatch.ts", input: "Round card", handicap: "leagueMatch 90%", results: "League match standings", ux: "Leagues season setup", tests: "worker/p4_league_core_test.mjs" },
      tournament: { engine: "tourT6.ts matchFromSides", input: "Round cards", handicap: "whs.ts 90% off low", results: "Bracket", ux: "Tournament setup", tests: "worker/whs8_fixtures_test.mjs" },
      cup: { engine: "cup.ts computeMatch", input: "Cup scoring", handicap: "cup.ts", results: "Cup board", ux: "Ryder Cup", tests: "worker/cup_matchstatus_test.mjs" } } },
  { id: "match-foursomes", family: "match", name: "Foursomes match play", short: "Two against two, alternate shot.", rules: ["Partners hit one ball, alternating shots.", "One team score per hole."],
    players: { min: 4, max: 4, exact: [4], label: "4 golfers" }, teamSize: 2, inputs: ["team-ball"], better: "high", tie: "Halved match: ½ each",
    allowance: { pct: [50], source: "appendix-c", confirmed: true, label: "Foursomes: 50% of the combined team handicap" }, variants: [], keywords: "alternate shot",
    pillars: {
      tournament: { engine: "tourT6.ts + teamBall.ts", input: "Partners' cards (conflict resolution)", handicap: "whs.ts 50% combined", results: "Bracket", ux: "Tournament setup", tests: "worker/whs8_fixtures_test.mjs; worker/whs8_formats_test.mjs" },
      cup: { engine: "cup.ts computeMatch foursomes", input: "Cup team ball", handicap: "cup.ts foursomesTeamHcp", results: "Cup board", ux: "Ryder Cup", tests: "worker/cup_matchstatus_test.mjs" } } },
  { id: "nassau", family: "match", name: "Nassau", short: "Three matches: front nine, back nine, overall.", rules: ["Singles (2 golfers) or four-ball (4 golfers).", "1 point for each nine and 1 (or 2) for the overall.", "Points only. No presses."],
    players: { min: 2, max: 4, exact: [2, 4], label: "2 or 4 golfers" }, teamSize: 2, holes: 18, inputs: ["strokes"], better: "high", tie: "Halved segment: half points (or hardest hole)",
    allowance: { pct: [100], source: "appendix-c-applied", confirmed: true, label: "Match play: singles 100%, four-ball 90%", auto: "Automatic: 100% singles, 90% four-ball" },
    variants: [TEAMS(2), { key: "overallPoints", label: "Overall match", kind: "choice", options: [{ value: "1", label: "1 point" }, { value: "2", label: "2 points" }], default: "1" },
      { key: "tie", label: "Level segment", kind: "choice", options: [{ value: "halve", label: "Halved" }, { value: "hardest", label: "Hardest hole won" }], default: "halve" }, NET_GROSS, ALLOW([100, 95, 90, 85, 80])],
    keywords: "front back overall", pillars: { everyday: EVERYDAY("games/match.ts (cup.ts computeMatch)") } },
  { id: "round-robin", family: "match", name: "Round robin", short: "Everyone plays a match against everyone.", rules: ["Each pair plays a singles match over the round.", "1 point per match won, ½ per halved match."],
    players: { min: 3, max: 4, exact: [3, 4], label: "3 or 4 golfers" }, inputs: ["strokes"], better: "high", tie: "Shared",
    allowance: { pct: [100], source: "appendix-c-applied", confirmed: true, label: "Singles match play in every pairing" }, variants: [NET_GROSS, ALLOW([100, 95, 90, 85, 80])],
    keywords: "everyone matches", pillars: { everyday: EVERYDAY("games/match.ts (cup.ts computeMatch)") } },
  { id: "nine-points", family: "match", name: "Nine Points", short: "9 points a hole for three golfers: 5, 3, 1.", rules: ["Low net 5, middle 3, high 1.", "Ties split the points they cover."],
    players: { min: 3, max: 3, exact: [3], label: "3 golfers" }, inputs: ["strokes"], better: "high", tie: "Split per hole; shared overall",
    allowance: { pct: [100], source: "custom", confirmed: true, label: "GS2 custom: full Course Handicap" }, variants: [NET_GROSS, ALLOW([100, 95, 90, 85, 80])],
    keywords: "nines 5-3-1 split sixes", pillars: { everyday: EVERYDAY("games/match.ts") } },
  { id: "six-six-six", family: "match", name: "6-6-6", short: "Partners rotate every six holes.", rules: ["Three four-ball matches: 1–6, 7–12, 13–18.", "Every golfer partners every other golfer once."],
    players: { min: 4, max: 4, exact: [4], label: "4 golfers" }, holes: 18, inputs: ["strokes"], better: "high", tie: "Shared",
    allowance: { pct: [90], source: "appendix-c-applied", confirmed: true, label: "Four-ball match play, strokes off the lowest" },
    variants: [{ key: "scoring", label: "Points for", kind: "choice", options: [{ value: "holes", label: "Each hole won" }, { value: "segments", label: "Each six-hole match won" }], default: "holes" }, NET_GROSS, ALLOW([100, 95, 90, 85, 80])],
    keywords: "sixes round robin rotating partners", pillars: { everyday: EVERYDAY("games/match.ts") } },

  // ---------------------------------------------------------------- team
  { id: "scramble-2", family: "team", name: "2-person scramble", short: "Both hit, play the best shot, one team score.", rules: ["Pick the best shot each time; both play from there.", "One team score per hole."],
    players: { min: 2, max: 99, label: "Teams of 2" }, teamSize: 2, inputs: ["team-ball"], better: "low", tie: "Shared",
    allowance: { pct: [35, 15], source: "appendix-c", confirmed: true, label: "Scramble (2): 35% low / 15% high" }, variants: [], keywords: "best shot",
    pillars: {
      tournament: { engine: "tourTeams.ts computeTeamBoard", input: "Team ball on any teammate's card", handicap: "whs.ts 35/15", results: "Team board", ux: "Tournament setup", tests: "worker/whs8_fixtures_test.mjs; worker/t5_formats_test.mjs" },
      outing: { engine: "golf.ts computeTeams (gross)", input: "Outing team card", handicap: "none (gross)", results: "Outing Teams tab", ux: "Outing scoring assignment", tests: "worker/b2_scoring_correctness_test.mjs" } } },
  { id: "scramble-3", family: "team", name: "3-person scramble", short: "Three hit, play the best shot.", rules: ["One team score per hole."],
    players: { min: 3, max: 99, label: "Teams of 3" }, teamSize: 3, inputs: ["team-ball"], better: "low", tie: "Shared",
    allowance: { pct: [], source: "custom", confirmed: false, label: "Not in Appendix C: needs a committee allowance" }, variants: [],
    pillars: { outing: { engine: "golf.ts computeTeams (gross)", input: "Outing team card", handicap: null, results: "Outing Teams tab", ux: "Outing scoring assignment", tests: "worker/b2_scoring_correctness_test.mjs" } } },
  { id: "scramble-4", family: "team", name: "4-person scramble", short: "Four hit, play the best shot, one team score.", rules: ["Pick the best shot each time; all play from there.", "One team score per hole."],
    players: { min: 4, max: 99, label: "Teams of 4" }, teamSize: 4, inputs: ["team-ball"], better: "low", tie: "Shared",
    allowance: { pct: [25, 20, 15, 10], source: "appendix-c", confirmed: true, label: "Scramble (4): 25 / 20 / 15 / 10%" }, variants: [], keywords: "best shot",
    pillars: {
      tournament: { engine: "tourTeams.ts computeTeamBoard", input: "Team ball on any teammate's card", handicap: "whs.ts 25/20/15/10", results: "Team board", ux: "Tournament setup", tests: "worker/whs8_fixtures_test.mjs; worker/t5_formats_test.mjs" },
      outing: { engine: "golf.ts computeTeams (gross)", input: "Outing team card", handicap: "none (gross)", results: "Outing Teams tab", ux: "Outing scoring assignment", tests: "worker/b2_scoring_correctness_test.mjs" } } },
  { id: "texas-scramble", family: "team", name: "Texas scramble", short: "Scramble with a minimum number of each golfer's drives.", rules: ["Each golfer's drive must be used a set number of times."],
    players: { min: 4, max: 99, label: "Teams of 4" }, teamSize: 4, inputs: ["team-ball", "drive-count"], better: "low", tie: "Shared",
    allowance: { pct: [], source: "custom", confirmed: false, label: "Not in Appendix C" }, variants: [], pillars: {} },
  { id: "shamble", family: "team", name: "Shamble", short: "Pick the best drive, then everyone plays their own ball.", rules: ["The team picks one drive; each golfer plays their own ball in from there.", "Best 1 or 2 net scores count."],
    players: { min: 2, max: 4, label: "Teams of 2 to 4" }, teamSize: 4, inputs: ["strokes"], better: "low", tie: "Shared",
    allowance: { pct: [], source: "custom", confirmed: false, label: "Not in Appendix C" }, variants: [], pillars: {} },
  { id: "better-ball", family: "team", name: "Better ball (four-ball)", short: "Teams of two: the better net score counts.", rules: ["Each golfer plays their own ball.", "The team's better net score counts on each hole."],
    players: { min: 2, max: 99, label: "Teams of 2" }, teamSize: 2, inputs: ["strokes"], better: "low", tie: "Shared",
    allowance: { pct: [85], source: "appendix-c", confirmed: true, label: "Four-ball stroke play" }, variants: [TEAMS(2), NET_GROSS, ALLOW([100, 90, 85, 80, 75])], keywords: "best ball four ball 2 man",
    pillars: { everyday: EVERYDAY("games/team.ts best N"),
      tournament: { engine: "tourTeams.ts fourball", input: "Round cards", handicap: "whs.ts 85%", results: "Team board", ux: "Tournament setup", tests: "worker/whs8_fixtures_test.mjs; worker/t5_formats_test.mjs" } } },
  { id: "best-1-of-4", family: "team", name: "Best 1 of 4", short: "Team of four: the best net score counts.", rules: ["Each golfer plays their own ball.", "The lowest net score of the four counts."],
    players: { min: 4, max: 99, label: "Teams of 4" }, teamSize: 4, inputs: ["strokes"], better: "low", tie: "Shared",
    allowance: { pct: [75], source: "appendix-c", confirmed: false, label: "Best 1 of 4" }, variants: [NET_GROSS, ALLOW([100, 90, 85, 80, 75])], keywords: "best ball low ball",
    pillars: { everyday: EVERYDAY("games/team.ts best N"),
      outing: { engine: "golf.ts computeTeams (bestball)", input: "Outing cards", handicap: "full Course Handicap (not 75%)", results: "Outing Teams tab", ux: "Outing scoring assignment", tests: "worker/b2_scoring_correctness_test.mjs" } } },
  { id: "best-2-of-4", family: "team", name: "Best 2 of 4", short: "Team of four: the best two net scores count.", rules: ["Each golfer plays their own ball.", "The two lowest net scores count on each hole."],
    players: { min: 4, max: 99, label: "Teams of 4" }, teamSize: 4, inputs: ["strokes"], better: "low", tie: "Shared",
    allowance: { pct: [85], source: "appendix-c", confirmed: false, label: "Best 2 of 4" }, variants: [NET_GROSS, ALLOW([100, 90, 85, 80, 75])], keywords: "two best balls",
    pillars: { everyday: EVERYDAY("games/team.ts best N"),
      outing: { engine: "golf.ts computeTeams (best2)", input: "Outing cards", handicap: "full Course Handicap (not 85%)", results: "Outing Teams tab", ux: "Outing scoring assignment", tests: "worker/b2_scoring_correctness_test.mjs" } } },
  { id: "best-3-of-4", family: "team", name: "Best 3 of 4", short: "Team of four: the best three net scores count.", rules: ["Each golfer plays their own ball.", "The three lowest net scores count on each hole."],
    players: { min: 4, max: 99, label: "Teams of 4" }, teamSize: 4, inputs: ["strokes"], better: "low", tie: "Shared",
    allowance: { pct: [100], source: "appendix-c", confirmed: false, label: "Best 3 of 4" }, variants: [NET_GROSS, ALLOW([100, 90, 85, 80, 75])],
    pillars: { everyday: EVERYDAY("games/team.ts best N") } },
  { id: "aggregate", family: "team", name: "Team aggregate", short: "Every teammate's net score counts.", rules: ["Teams of two or four.", "Every score counts on every hole."],
    players: { min: 2, max: 99, label: "Teams of 2 or 4" }, teamSize: 2, inputs: ["strokes"], better: "low", tie: "Shared",
    allowance: { pct: [95], source: "custom", confirmed: true, label: "GS2 committee default 95% for pairs (all four of four: 100%, Appendix C)", auto: "Automatic: 95% pairs, 100% fours" },
    variants: [{ key: "size", label: "Team size", kind: "choice", options: [{ value: "2", label: "2" }, { value: "4", label: "4" }], default: "2" }, TEAMS(2), NET_GROSS, ALLOW([100, 95, 90, 85])], keywords: "combined total all four",
    pillars: { everyday: EVERYDAY("games/team.ts best N (all count)"),
      tournament: { engine: "tourTeams.ts aggregate", input: "Round cards", handicap: "whs.ts", results: "Team board", ux: "Tournament setup", tests: "worker/t5_formats_test.mjs; worker/t6_formats_test.mjs" } } },
  { id: "alternate-shot", family: "team", name: "Alternate shot (foursomes stroke play)", short: "Partners alternate shots with one ball.", rules: ["One team score per hole."],
    players: { min: 2, max: 99, label: "Teams of 2" }, teamSize: 2, inputs: ["team-ball"], better: "low", tie: "Shared",
    allowance: { pct: [50], source: "appendix-c", confirmed: true, label: "Foursomes: 50% of the combined team handicap" }, variants: [], pillars: {} },
  { id: "greensomes", family: "team", name: "Greensomes", short: "Both drive, pick one, then alternate shots.", rules: ["One team score per hole."],
    players: { min: 2, max: 99, label: "Teams of 2" }, teamSize: 2, inputs: ["team-ball"], better: "low", tie: "Shared",
    allowance: { pct: [60, 40], source: "appendix-c", confirmed: false, label: "Greensomes: 60% low / 40% high" }, variants: [], pillars: {} },
  { id: "chapman", family: "team", name: "Chapman / Pinehurst", short: "Both drive, swap balls for the second shot, pick one, alternate.", rules: ["One team score per hole."],
    players: { min: 2, max: 99, label: "Teams of 2" }, teamSize: 2, inputs: ["team-ball"], better: "low", tie: "Shared",
    allowance: { pct: [60, 40], source: "appendix-c", confirmed: false, label: "Pinehurst/Chapman: 60% low / 40% high" }, variants: [], pillars: {} },
  { id: "irish-fourball", family: "team", name: "Irish four-ball", short: "Team of four: the best two Stableford scores count.", rules: ["Each golfer plays their own ball.", "The two best net Stableford scores count on each hole."],
    players: { min: 4, max: 99, label: "Teams of 4" }, teamSize: 4, inputs: ["strokes"], better: "high", tie: "Shared",
    allowance: { pct: [85], source: "appendix-c-applied", confirmed: false, label: "Best 2 of 4 allowance" }, variants: [ALLOW([100, 90, 85, 80, 75])], keywords: "stableford team",
    pillars: { everyday: EVERYDAY("games/team.ts best N (Stableford)") } },

  // ---------------------------------------------------------------- social / side
  { id: "skins-gross", family: "side", name: "Skins (gross)", short: "Win a hole outright to win its skin.", rules: ["Lowest score alone wins the skin.", "Ties carry over (optional)."],
    players: { min: 2, max: 99, label: "2 or more" }, inputs: ["strokes"], better: "high", tie: "Carry-over or no skin; optional validation",
    allowance: { pct: [], source: "none", confirmed: true, label: "No handicap" },
    variants: [{ key: "carryover", label: "Tied holes", kind: "choice", options: [{ value: "on", label: "Carry over" }, { value: "off", label: "No skin" }], default: "on" },
      { key: "validate", label: "Validation", kind: "choice", options: [{ value: "off", label: "Off" }, { value: "on", label: "Back it up next hole" }], default: "off" }],
    keywords: "skins carryover", pillars: { everyday: EVERYDAY("games/side.ts"),
      tournament: { engine: "tourFormats.ts computeTourSkins (no carry-over)", input: "Round cards", handicap: "none", results: "Tournament skins", ux: "Tournament setup", tests: "worker/t5_formats_test.mjs" } } },
  { id: "skins-net", family: "side", name: "Skins (net)", short: "Win a hole outright on net score to win its skin.", rules: ["Lowest net score alone wins the skin.", "Ties carry over (optional)."],
    players: { min: 2, max: 99, label: "2 or more" }, inputs: ["strokes"], better: "high", tie: "Carry-over or no skin; optional validation",
    allowance: { pct: [100], source: "custom", confirmed: true, label: "GS2 custom: full Course Handicap" },
    variants: [{ key: "carryover", label: "Tied holes", kind: "choice", options: [{ value: "on", label: "Carry over" }, { value: "off", label: "No skin" }], default: "on" },
      { key: "validate", label: "Validation", kind: "choice", options: [{ value: "off", label: "Off" }, { value: "on", label: "Back it up next hole" }], default: "off" }, ALLOW([100, 90, 85, 80])],
    keywords: "skins carryover", pillars: { everyday: EVERYDAY("games/side.ts"),
      tournament: { engine: "tourFormats.ts computeTourSkins (no carry-over)", input: "Round cards", handicap: "tournament playing handicap", results: "Tournament skins", ux: "Tournament setup", tests: "worker/t5_formats_test.mjs" },
      outing: { engine: "golf.ts computeFieldSkins", input: "Outing cards", handicap: "full Course Handicap", results: "Outing Skins tab", ux: "Outing leaderboard", tests: "worker/b2_scoring_correctness_test.mjs" } } },
  { id: "wolf", family: "side", name: "Wolf", short: "A rotating wolf picks a partner, or goes alone.", rules: ["Wolf rotates each hole.", "Team win: 1 point each. Lone wolf win: 3 points.", "Pick on the Hole view after the tee shots."],
    players: { min: 3, max: 4, exact: [3, 4], label: "3 or 4 golfers" }, inputs: ["strokes", "wolf-pick"], better: "high", tie: "Halved hole: no points",
    allowance: { pct: [100], source: "custom", confirmed: true, label: "GS2 custom: the round's handicap setting" }, variants: [], legacy: { games: "wolf" },
    keywords: "lone wolf", pillars: { everyday: { engine: "golf.ts computeGames wolf", input: "Round Hole view wolf picks", handicap: "round handicap setting", results: "Round Games panel", ux: "FormatPicker + Hole view", tests: "worker/games9_test.mjs; ux/games9_app_test.mjs" } } },
  { id: "vegas", family: "side", name: "Vegas", short: "Team scores become two-digit numbers.", rules: ["Two teams of two; low score first: 4 and 5 make 45.", "A score of 10 or more goes first.", "Birdie flip: a birdie reverses the other team's number."],
    players: { min: 4, max: 4, exact: [4], label: "4 golfers" }, teamSize: 2, inputs: ["strokes"], better: "high", tie: "Equal numbers halve the hole",
    allowance: { pct: [100], source: "custom", confirmed: true, label: "GS2 custom: full Course Handicap" },
    variants: [TEAMS(2), { key: "birdieFlip", label: "Birdie flip", kind: "choice", options: [{ value: "on", label: "On" }, { value: "off", label: "Off" }], default: "on" }, NET_GROSS, ALLOW([100, 90, 80])],
    keywords: "las vegas numbers", pillars: { everyday: EVERYDAY("games/match.ts") } },
  { id: "bbb", family: "side", name: "Bingo Bango Bongo", short: "Three points a hole: first on, closest, first in.", rules: ["Bingo: first on the green. Bango: closest once all are on. Bongo: first in the hole.", "Award them on the Hole view."],
    players: { min: 2, max: 99, label: "2 or more" }, inputs: ["bbb-awards"], better: "high", tie: "Level points share",
    allowance: { pct: [], source: "none", confirmed: true, label: "No handicap" }, variants: [], legacy: { games: "bbb" },
    keywords: "bingo bango bongo", pillars: { everyday: { engine: "golf.ts computeGames bbb", input: "Round Hole view awards", handicap: "none", results: "Round Games panel", ux: "FormatPicker + Hole view", tests: "worker/games9_test.mjs" } } },
  { id: "ctp", family: "side", name: "Closest to the pin", short: "Closest tee shot on a par 3.", rules: ["Post your distance on the hole; the shortest stands."],
    players: { min: 2, max: 999, label: "Field" }, inputs: ["distance"], better: "high", tie: "The first entry at the distance stands",
    allowance: { pct: [], source: "none", confirmed: true, label: "No handicap" }, variants: [],
    keywords: "ctp proximity", pillars: { outing: { engine: "GolfRound contest (ctp)", input: "Hole view gear menu sheet", handicap: "none", results: "Outing Contests tab", ux: "Outing round", tests: "ux/hole_parity_test.mjs; worker/games9_test.mjs" } } },
  { id: "longest-drive", family: "side", name: "Longest drive", short: "Longest drive on a chosen hole.", rules: ["Post your distance on the hole; the longest stands."],
    players: { min: 2, max: 999, label: "Field" }, inputs: ["distance"], better: "high", tie: "The first entry at the distance stands",
    allowance: { pct: [], source: "none", confirmed: true, label: "No handicap" }, variants: [],
    keywords: "long drive", pillars: { outing: { engine: "GolfRound contest (long)", input: "Hole view gear menu sheet", handicap: "none", results: "Outing Contests tab", ux: "Outing round", tests: "ux/hole_parity_test.mjs; worker/games9_test.mjs" } } },
  { id: "longest-putt", family: "side", name: "Longest putt", short: "Longest putt holed on a chosen hole.", rules: ["Needs a holed-putt length entry."],
    players: { min: 2, max: 999, label: "Field" }, inputs: ["putt-length"], better: "high", tie: "—",
    allowance: { pct: [], source: "none", confirmed: true, label: "No handicap" }, variants: [], pillars: {} },
  { id: "mystery-hole", family: "side", name: "Mystery hole", short: "A hidden hole decides the prize after the round.", rules: ["Needs a committee draw revealed after play."],
    players: { min: 2, max: 999, label: "Field" }, inputs: ["strokes", "mystery-draw"], better: "low", tie: "—",
    allowance: { pct: [], source: "none", confirmed: true, label: "No handicap" }, variants: [], pillars: {} },
];

export const FAMILY_LABEL: Record<Family, string> = { individual: "Individual", match: "Match play", team: "Team", side: "Side games" };
export const gameDef = (id: string | null | undefined): GameDef | null => GAMES.find((g) => g.id === id) || null;
const allPillars = (p?: Pillars) => !!p && !!(p.engine && p.input && p.handicap && p.results && p.ux && p.tests);
export const availableIn = (g: GameDef): Context[] => (Object.keys(g.pillars) as Context[]).filter((c) => allPillars(g.pillars[c]));
export const isPlayable = (g: GameDef | null, ctx?: Context): boolean => !!g && (ctx ? allPillars(g.pillars[ctx]) : availableIn(g).length > 0);
export const gamesFor = (ctx: Context): GameDef[] => GAMES.filter((g) => isPlayable(g, ctx));
export function playersProblem(g: GameDef, n: number): string | null {
  if (g.players.exact && !g.players.exact.includes(n)) return `Needs ${g.players.label.toLowerCase()} — this round has ${n}.`;
  if (n < g.players.min) return `Needs at least ${g.players.min} golfers — this round has ${n}.`;
  if (n > g.players.max) return `Needs at most ${g.players.max} golfers — this round has ${n}.`;
  return null;
}

// ---------------------------------------------------------------- configuration
export type GameConfig = Record<string, any>;
export function defaultConfig(id: string, ctx: Context = "everyday"): GameConfig {
  const g = gameDef(id); if (!g) return {};
  const c: GameConfig = {};
  for (const v of g.variants) {
    if (v.kind === "choice") c[v.key] = v.default;
    else if (v.kind === "table") c[v.key] = { ...v.default };
    else if (v.kind === "allowance" && !g.allowance.auto) c.allowance = [ctx === "everyday" && g.allowance.casualPct ? g.allowance.casualPct : (g.allowance.pct[0] ?? 100)];
  }
  return c;
}
const clampInt = (v: any, lo: number, hi: number, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
// Clean an untrusted config (client, storage) against the game's variants: unknown keys dropped, values coerced.
export function cleanConfig(id: string, raw: any, ctx: Context = "everyday"): GameConfig {
  const g = gameDef(id); if (!g) return {};
  const r = raw && typeof raw === "object" ? raw : {};
  const c = defaultConfig(id, ctx);
  for (const v of g.variants) {
    if (v.kind === "choice") { const val = String(r[v.key] ?? ""); if (v.options.some((o) => o.value === val)) c[v.key] = val; }
    else if (v.kind === "table") { const t = r[v.key] && typeof r[v.key] === "object" ? r[v.key] : {}; for (const row of v.rows) c[v.key][row.key] = clampInt(t[row.key], -20, 20, v.default[row.key]); }
    else if (v.kind === "allowance") { const a = Array.isArray(r.allowance) ? r.allowance[0] : r.allowance; if (a != null && a !== "" && a !== "auto") c.allowance = [clampInt(a, 0, 100, c.allowance?.[0] ?? 100)]; }
    else if (v.kind === "teams") {
      const t = Array.isArray(r.teams) ? r.teams.slice(0, 8).map((x: any) => (Array.isArray(x) ? x.slice(0, 4).map((p: any) => String(p).slice(0, 40)) : [])).filter((x: string[]) => x.length) : [];
      if (t.length) c.teams = t;
    }
  }
  return c;
}
// Human summary of a configuration for setup rows and the board ("Net · 95% · ties card-off").
export function configSummary(id: string, cfg: GameConfig): string {
  const g = gameDef(id); if (!g) return "";
  const parts: string[] = [];
  for (const v of g.variants) {
    if (v.kind === "choice") { const o = v.options.find((x) => x.value === cfg[v.key]); if (o && o.value !== v.default) parts.push(`${v.label}: ${o.label}`); else if (v.key === "competition" && o) parts.push(o.label); }
    else if (v.kind === "allowance" && Array.isArray(cfg.allowance) && cfg.competition !== "gross") parts.push(`${cfg.allowance[0]}% handicap`);
    else if (v.kind === "table") { const t = cfg[v.key] || v.default; if (v.rows.some((r) => t[r.key] !== v.default[r.key])) parts.push("Custom points"); }
  }
  return parts.join(" · ");
}
// The allowance label shown next to a choice: "WHS recommended", "GS2 everyday default", "GS2 custom", "Custom".
export function allowanceBadge(id: string, pct: number, ctx: Context = "everyday"): string {
  const g = gameDef(id); if (!g) return "";
  if (g.allowance.source === "custom") return "GS2 custom (not in Appendix C)";
  if (g.allowance.source === "none") return "";
  if (pct === g.allowance.pct[0]) return g.allowance.source === "appendix-c" ? "WHS recommended" : "WHS match-play allowance";
  if (ctx === "everyday" && pct === g.allowance.casualPct) return "GS2 everyday default";
  return `Custom · WHS ${g.allowance.pct[0]}%`;
}

// ---------------------------------------------------------------- scoring
export function scoreGame(gameId: string, config: GameConfig | null | undefined, cards: GameCards, handicaps: Handicaps): GameResult {
  const g = gameDef(gameId);
  if (!g) return failed(gameId, "low", "Unknown game.");
  const cfg = cleanConfig(gameId, config || {});
  const c: GameCards = { ...cards, holes: cards.holes || [], players: cards.players || [], scores: cards.scores || {}, teams: (cfg.teams as string[][]) || cards.teams || null };
  const h = handicaps || {};
  if (g.holes === 18 && c.holes.length !== 18 && gameId !== "nassau" && gameId !== "six-six-six") return failed(gameId, g.better, `${g.name} needs an 18-hole round.`);
  switch (gameId) {
    case "stroke-net": return scoreIndividual(gameId, "stroke", { ...cfg, competition: "net" }, c, h);
    case "stroke-gross": return scoreIndividual(gameId, "stroke", { ...cfg, competition: "gross" }, c, h);
    case "stableford": return scoreIndividual(gameId, "stableford", cfg, c, h);
    case "stableford-modified": return scoreIndividual(gameId, "modified", cfg, c, h);
    case "quota": return scoreIndividual(gameId, "quota", { ...cfg, allowance: [100] }, c, h);
    case "chicago": return scoreIndividual(gameId, "chicago", { ...cfg, allowance: [100] }, c, h);
    case "par-bogey": return scoreIndividual(gameId, "par-bogey", cfg, c, h);
    case "max-score": return scoreIndividual(gameId, "max-score", cfg, c, h);
    case "match-singles": return scoreMatch(gameId, cfg, c, h, 1);
    case "match-fourball": return scoreMatch(gameId, cfg, c, h, 2);
    case "nassau": return scoreNassau(gameId, cfg, c, h);
    case "round-robin": return scoreRoundRobin(gameId, cfg, c, h);
    case "nine-points": return scoreNinePoints(gameId, cfg, c, h);
    case "six-six-six": return scoreSixes(gameId, cfg, c, h);
    case "vegas": return scoreVegas(gameId, cfg, c, h);
    case "better-ball": return scoreBestN(gameId, cfg, c, h, 2, 1, "strokes");
    case "best-1-of-4": return scoreBestN(gameId, cfg, c, h, 4, 1, "strokes");
    case "best-2-of-4": return scoreBestN(gameId, cfg, c, h, 4, 2, "strokes");
    case "best-3-of-4": return scoreBestN(gameId, cfg, c, h, 4, 3, "strokes");
    case "aggregate": { const size = cfg.size === "4" ? 4 : 2; return scoreBestN(gameId, { ...cfg, allowance: cfg.allowance || [size === 4 ? 100 : 95] }, c, h, size, size, "strokes"); }
    case "irish-fourball": return scoreBestN(gameId, { ...cfg, competition: "net" }, c, h, 4, 2, "stableford");
    case "scramble-2": return scoreScramble(gameId, { competition: "net" }, c, h, 2);
    case "scramble-4": return scoreScramble(gameId, { competition: "net" }, c, h, 4);
    case "skins-gross": return scoreSkins(gameId, { ...cfg, carryover: cfg.carryover !== "off", validate: cfg.validate === "on" }, c, h, false);
    case "skins-net": return scoreSkins(gameId, { ...cfg, carryover: cfg.carryover !== "off", validate: cfg.validate === "on" }, c, h, true);
    case "wolf": return scoreLegacyGame(gameId, "wolf", cfg, c, h);
    case "bbb": return scoreLegacyGame(gameId, "bbb", cfg, c, h);
    case "ctp": return scoreContest(gameId, "ctp", c);
    case "longest-drive": return scoreContest(gameId, "long", c);
    default: return failed(gameId, g.better, `${g.name} is not playable in GS2 yet.`);
  }
}
