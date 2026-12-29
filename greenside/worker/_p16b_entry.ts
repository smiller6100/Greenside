// Test entry (Package 16 Phase B): the shipped shot modules, as a phone runs them.
export * from "../src/lib/shotRules";
export * from "../src/lib/shotStore";
export { appendShot } from "../src/lib/useShotTracking";
export { setAccount, clearAccount, syncDown, deleteRound, restoreRound } from "../src/lib/account";
export * as bag from "../src/lib/bag";
export { caddieClubs, bagEnd, rollShare } from "../src/lib/caddie";
export { advise, hazardsOnLine } from "../src/lib/caddie";
export * as srv from "./shots"; // the account's own side, on throwaway storage
export { sandboxMap } from "./sandboxCourse";
