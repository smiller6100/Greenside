// STATS9 — test entry: fairway direction integrity + Stats scoring semantics, through the modules the app uses.
export * from "../src/lib/personalStats";
export { mergeRecords, dedupeRecords, eligibleForIndividualStats, isFinalized } from "../src/lib/history";
export { fairwayOf, firWire, applyFirWire } from "../src/lib/fairway";
export { applyDelta } from "../src/lib/roundDelta";
export { shape, shapeOps, ROUND_PUBLIC, CUP_PUBLIC } from "./publicSchemas";   // CUP_PUBLIC: CUP9 Cup allowlist
