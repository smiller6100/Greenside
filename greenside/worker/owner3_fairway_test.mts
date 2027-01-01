// OWNER-3 — fairway stat schema (backward-compatible fir + optional fwMiss) and the shared apply rule used by
// GolfRound, CupEvent and the optimistic client. Pure; run with `npx tsx worker/owner3_fairway_test.mts`.
import { fairwayOf, firWire, validFirWire, applyFirWire, fairwayLabel } from "../src/lib/fairway.ts";
let pass = 0, fail = 0;
const ok = (c: unknown, m: string) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };

// legacy cells read unchanged
ok(fairwayOf({ fir: true }) === "hit", "legacy fir:true reads as hit");
ok(fairwayOf({ fir: false }) === "miss", "legacy fir:false reads as miss (side unknown)");
ok(fairwayOf({}) === null && fairwayOf(null) === null && fairwayOf({ putts: 2 }) === null, "missing fir is unknown");
ok(fairwayOf({ fir: false, fwMiss: "L" }) === "left" && fairwayOf({ fir: false, fwMiss: "R" }) === "right", "fwMiss gives the side");
ok(fairwayOf({ fir: true, fwMiss: "L" }) === "hit", "a stray fwMiss never overrides a hit");

// wire round trip
for (const v of ["hit", "left", "right", "miss", null] as const) {
  const c: any = { putts: 2 }; applyFirWire(c, firWire(v));
  ok(fairwayOf(c) === v, `round trip ${v}`);
  ok(c.putts === 2, `applying fairway ${v} keeps putts`);
}
// transitions never leave a contradictory cell
const c: any = {}; applyFirWire(c, "L"); ok(c.fir === false && c.fwMiss === "L", "L → fir false + fwMiss L");
applyFirWire(c, true); ok(c.fir === true && !("fwMiss" in c), "hit clears fwMiss");
applyFirWire(c, "R"); applyFirWire(c, false); ok(c.fir === false && !("fwMiss" in c), "plain miss clears the side");
applyFirWire(c, "R"); applyFirWire(c, null); ok(!("fir" in c) && !("fwMiss" in c), "null clears both (unknown)");

// validation (server rejects anything else)
ok([true, false, "L", "R", null].every(validFirWire), "valid wire values accepted");
ok(![0, 1, "l", "left", "hit", undefined, {}, []].some(validFirWire), "invalid wire values rejected");

// stats aggregation compatibility: counting fir === true / fir === false is unchanged by fwMiss
const holes = [{ fir: true }, { fir: false, fwMiss: "L" }, { fir: false }, {}];
ok(holes.filter((h: any) => h.fir === true).length === 1 && holes.filter((h: any) => h.fir === false).length === 2, "FW% counts unchanged");
ok(fairwayLabel("left") === "Missed left" && fairwayLabel(null) === "Not recorded", "labels");

console.log(`owner3 fairway schema: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
