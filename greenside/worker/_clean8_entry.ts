// CLEAN8 — test entry: the data-source note and the §11 fairway / Cup History invariants through the app's own modules.
export { dataSourceNote } from "../src/lib/dataSource";
export { fairwayTally, roundMetrics } from "../src/lib/personalStats";
export { eligibleForIndividualStats, isIndividualEligible, isHandicapExcluded, eligibleForHandicap } from "../src/lib/history";
export { cupRecordsFor } from "../src/lib/cupRecords";
export { holeStats, addTally, emptyTally } from "../src/lib/golfStats";
