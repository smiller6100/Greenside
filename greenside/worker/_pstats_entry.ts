// WS-H — test entry: the personal-stats pipeline (identity, eligibility, fairway rule, filters, handicap inputs).
export * from "../src/lib/personalStats";
export * from "../src/lib/history";
export { holeStats, addTally } from "../src/lib/golfStats";
export { fairwayOf, applyFirWire } from "../src/lib/fairway";
export { roundDiffs, estimateHandicap } from "../src/lib/golf";
export * from "../src/lib/statValidity"; // WS-SV
