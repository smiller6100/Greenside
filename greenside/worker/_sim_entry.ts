// Simulator golf — test entry: the record, the card reader, the statistics and the shared pipeline they sit beside.
export * from "../src/lib/simRecord";
export * from "../src/lib/simCard";
export * from "../src/lib/simStats";
export * from "../src/lib/simDraft";
export * as H from "../src/lib/history";
export { roundMetrics } from "../src/lib/personalStats";
export { personalBests } from "../src/lib/highlights";
export { roundDiffs, estimateHandicap } from "../src/lib/golf";
export { intakeSim } from "./simIntake";
export { scanSimCard, readSimReply, SIM_PROMPT } from "./simScan";
export { resumableRounds } from "../src/lib/homeResume";
