// Package B B-4 — GPS power & signal policy (pure logic). Verifies the battery/weak-signal decisions that
// Round.tsx applies to its single watch.
import { watchOptions, chooseMode, accuracyState, accuracyLabel, adoptFix } from "../gpspolicy_bundle.mjs";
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

console.log(`Package B B-4 gps policy: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
