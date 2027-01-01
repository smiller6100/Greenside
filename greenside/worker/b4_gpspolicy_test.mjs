// Package B B-4 — GPS power & signal policy (pure logic). Verifies the battery/weak-signal decisions that
// Round.tsx applies to its single watch.
import { watchOptions, chooseMode, accuracyState, accuracyLabel, adoptFix, isValidFix, distanceMode, distanceModeLabel, RECOVERY_MS } from "../gpspolicy_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };

// 1) Watch options — measuring is high-accuracy; ambient is low-power with a longer tolerance.
ok(watchOptions("measuring").enableHighAccuracy === true, "opts: measuring -> high accuracy");
ok(watchOptions("ambient").enableHighAccuracy === false, "opts: ambient -> low power");
ok(watchOptions("ambient").maximumAge > watchOptions("measuring").maximumAge, "opts: ambient tolerates a staler fix than measuring");
ok(watchOptions("ambient").timeout >= watchOptions("measuring").timeout, "opts: ambient allows a longer timeout (weak signal)");

// 2) Mode selection — the battery-saving core.
ok(chooseMode({ gpsOn: true, mapVisible: true, appVisible: true, sharing: false }) === "measuring", "mode: looking at the map with GPS on -> measuring");
ok(chooseMode({ gpsOn: true, mapVisible: false, appVisible: true, sharing: false }) === "ambient", "mode: GPS on but not on the map tab -> ambient");
ok(chooseMode({ gpsOn: true, mapVisible: true, appVisible: false, sharing: false }) === "paused", "mode: app backgrounded, only self GPS -> paused (save battery)");
ok(chooseMode({ gpsOn: false, mapVisible: true, appVisible: true, sharing: true }) === "ambient", "mode: sharing to the group but not measuring -> ambient");
ok(chooseMode({ gpsOn: false, mapVisible: false, appVisible: true, sharing: false }) === "paused", "mode: nothing needs location -> paused");
ok(chooseMode({ gpsOn: true, mapVisible: false, appVisible: false, sharing: true }) === "ambient", "mode: backgrounded but still sharing -> ambient (keep the group board alive)");

// 3) Accuracy buckets + labels.
ok(accuracyState(5) === "good" && accuracyState(15) === "fair" && accuracyState(40) === "weak" && accuracyState(null) === "none",
  "accuracy: 5/15/40/null -> good/fair/weak/none");
ok(/approximate/i.test(accuracyLabel("weak")), "accuracy: weak label warns distances are approximate");

// 4) Weak-signal guard — reject a low-accuracy teleport, accept real movement and good fixes.
ok(adoptFix(null, { accM: 50 }, 0) === true, "adopt: first fix is always taken");
ok(adoptFix({ accM: 6 }, { accM: 8 }, 120) === true, "adopt: a good new fix is taken even after a big move");
ok(adoptFix({ accM: 6 }, { accM: 60 }, 300) === false, "adopt: a weak fix implying a 300 yd teleport is rejected (signal noise)");
ok(adoptFix({ accM: 6 }, { accM: 60 }, 20) === true, "adopt: a weak fix with a small plausible move is accepted");
// 4b) Recovery — a weak fix that would normally be rejected IS adopted once the last fix is stale, so weak
// signal can never lock out recovery after real movement.
ok(adoptFix({ accM: 6 }, { accM: 60 }, 300, RECOVERY_MS + 1000) === true, "adopt: weak-signal rejection recovers after staleness (no permanent lockout)");
ok(adoptFix({ accM: 6 }, { accM: 60 }, 300, 2000) === false, "adopt: still rejects a fresh weak teleport (recovery only after staleness)");

// 5) Invalid-coordinate rejection.
ok(isValidFix(43.1, -88.1, 6) === true, "valid: a normal fix passes");
ok(isValidFix(NaN, -88.1) === false && isValidFix(43.1, null) === false, "valid: NaN/null coords rejected");
ok(isValidFix(200, -88.1) === false && isValidFix(43.1, 999) === false, "valid: out-of-range lat/lng rejected");
ok(isValidFix(0, 0) === false, "valid: null-island (0,0) placeholder rejected");
ok(isValidFix(43.1, -88.1, -5) === false, "valid: negative accuracy rejected");

// 6) Distance mode — never present stale/absent as live.
ok(distanceMode({ hasGps: false, accM: null, ageMs: null }) === "tee-reference", "mode: no GPS -> tee-reference");
ok(distanceMode({ hasGps: true, accM: 6, ageMs: 1000 }) === "current", "mode: fresh good fix -> current");
ok(distanceMode({ hasGps: true, accM: 40, ageMs: 1000 }) === "approximate", "mode: weak fresh fix -> approximate");
ok(distanceMode({ hasGps: true, accM: 6, ageMs: 45000 }) === "last-known", "mode: a good but stale fix -> last-known (not presented as live)");
ok(/Last-known/.test(distanceModeLabel("last-known")) && /tee/i.test(distanceModeLabel("tee-reference")), "mode: labels read clearly");

console.log(`Package B B-4 gps policy: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
