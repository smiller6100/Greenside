// P15 (workstream F) — bundle entry for worker/p15_live_test.mjs: the rule for "out on the course now", the shared field
// and the test club's simulation.
export * from "../src/lib/liveNow";
export * from "../src/lib/paceField";
export { fieldCounts, projectionDedup } from "../src/lib/intelDedup";
export { DEFAULT_PACE, needsAttention } from "../src/lib/pace";
export * from "./sandboxSim";
export { buildLiveBoard, filterBoard, liveCounts, placeGroups, drawingCovers, liveLeaderboards } from "../src/lib/liveBoard";
export { spread } from "../src/lib/spread";
