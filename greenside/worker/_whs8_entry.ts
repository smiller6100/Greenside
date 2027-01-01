// WHS8 — entry for the independent WHS fixtures bundle (whs8_bundle.mjs). Only the public entry points are exported;
// the fixtures compute every expected value themselves (worker/whs8_fixtures_test.mjs).
export { WHS_ALLOWANCES, HCP_CALC, HCP_CALC_1, HCP_LEGACY, ORGANIZED_STROKE_DEFAULT, CASUAL_DEFAULT, CALC_STAMP, eventCalc } from "../src/lib/whs";
export { playingHandicap, computeBoard, boardHoles, cleanConfig, DEFAULT_CONFIG } from "../src/lib/tournament";
export { matchFromSides, foursomesConflicts } from "../src/lib/tourT6";
export { TEMPLATES } from "../src/lib/tourFormats";
export { recommendedMatchAllowance, cleanMatch } from "../src/lib/tourMatch";
export { recommendedAllowance, teamStrokes, computeTeamBoard } from "../src/lib/tourTeams";
export { teamBallCard, teamBallHole, pairKey } from "../src/lib/teamBall";
