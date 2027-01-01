// WS-CUPSTATS — test entry: Cup records through the personal record pipeline (history / personalStats / highlights).
export * from "../src/lib/history";
export { roundMetrics, fairwayTally, filterRounds, filterOptions, KIND_LABEL } from "../src/lib/personalStats";
export { personalBests } from "../src/lib/highlights";
export { cupRecordsFor, cupRecordCode, isCupRecord } from "../src/lib/cupRecords";
export { roundDiffs, estimateHandicap } from "../src/lib/golf";
// CUPSTATS2 — the client refresh (device store) for the multi-device / withdrawal / separation tests.
export { refreshCupRecords, loadCupRecords, withCupRecords, hideCupRecord } from "../src/lib/cupHistory";
export { decidingHoleIndex, contentRev } from "../src/lib/cupRecords";
export { matchResultFor } from "../src/lib/cupState";
export { playerRecords } from "../src/components/cup/CupFinal";
