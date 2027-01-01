// R-SHARED-1 — useGps LIFECYCLE behavior (not just gpsPolicy helpers). Exercises the pure per-fix decision
// the hook's watch callback runs (adoptDecision) + the timestamp normalizer, over realistic fix sequences:
// first fix, out-of-order, future-dated, missing timestamp (never fresh), teleport rejection + staleness
// recovery, and weak/invalid coords. (The watch-generation guard and watch start/stop are React-stateful and
// are covered by the running-app harness + code review; this test pins the deterministic decision logic.)
import { build } from "esbuild"; // STATS-CI: pinned devDependency (was /opt/npm-tools, absent on CI)
import { unlinkSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const cwd = process.cwd();
const out = cwd + "/_gpslc_bundle.mjs";
await build({ entryPoints: [cwd + "/src/lib/useGps.ts"], bundle: true, format: "esm", outfile: out, logLevel: "silent", external: ["react"] });
const { adoptDecision, normalizeFixTs } = await import(out + "?t=" + Date.now());

console.log("R-SHARED-1 useGps lifecycle (adoptDecision + timestamp)");
const NOW = 1_000_000_000_000;
const fix = (lat, lng, acc, ts) => ({ coords: { latitude: lat, longitude: lng, accuracy: acc }, timestamp: ts });
const TEE = [43.1780, -88.1450];

// --- normalizeFixTs ---
ok(normalizeFixTs(NOW - 1000, NOW) === NOW - 1000, "valid past timestamp passes through");
ok(normalizeFixTs(NOW + 120000, NOW) === null, "future-dated (beyond skew) -> null (reject)");
ok(normalizeFixTs(NOW + 5000, NOW) === NOW + 5000, "slightly-ahead clock within skew is accepted");
{ const t = normalizeFixTs(undefined, NOW); ok(t != null && NOW - t > 30000, "missing timestamp -> aged past staleness (never fresh)"); }
{ const t = normalizeFixTs(NaN, NOW); ok(t != null && NOW - t > 30000, "NaN timestamp -> aged past staleness"); }

// --- adoptDecision lifecycle ---
// First good fix adopts.
const d1 = adoptDecision(null, fix(TEE[0], TEE[1], 6, NOW - 1000), NOW);
ok(d1.accept && d1.fix && d1.last && d1.last.ts === NOW - 1000, "first good fix adopts (keeps original fix time)");

// Out-of-order: a fix older than the last adopted one is rejected.
const prev = d1.last;
ok(adoptDecision(prev, fix(TEE[0], TEE[1], 6, NOW - 5000), NOW).accept === false, "out-of-order fix (older ts) rejected");

// Future-dated fix rejected.
ok(adoptDecision(prev, fix(TEE[0], TEE[1], 6, NOW + 120000), NOW).accept === false, "future-dated fix rejected");

// Invalid coords rejected.
ok(adoptDecision(prev, fix(999, 999, 6, NOW), NOW).accept === false, "out-of-range coords rejected");
ok(adoptDecision(prev, fix(0, 0, 6, NOW), NOW).accept === false, "null-island (0,0) rejected");

// A newer, nearby good fix adopts.
const d2 = adoptDecision(prev, fix(TEE[0] + 0.0002, TEE[1], 6, NOW + 2000), NOW + 2000);
ok(d2.accept, "newer nearby fix adopts");

// Teleport: a large jump on a WEAK fix with a FRESH prior fix is rejected (weak-signal/teleport guard).
// (A good-accuracy jump is trusted by design — the golfer moved.)
const near = { lat: TEE[0], lng: TEE[1], accM: 6, ts: NOW };
const teleport = adoptDecision(near, fix(TEE[0] + 0.5, TEE[1] + 0.5, 60, NOW + 1000), NOW + 1000);
ok(teleport.accept === false, "weak-fix teleport from a fresh fix rejected");
ok(adoptDecision(near, fix(TEE[0] + 0.5, TEE[1] + 0.5, 6, NOW + 1000), NOW + 1000).accept === true, "good-accuracy jump is trusted (not treated as teleport)");

// Staleness recovery: the same weak far jump is accepted once the prior fix is old (don't stay stuck).
const stalePrev = { lat: TEE[0], lng: TEE[1], accM: 6, ts: NOW - 60000 };
const recovered = adoptDecision(stalePrev, fix(TEE[0] + 0.5, TEE[1] + 0.5, 60, NOW), NOW);
ok(recovered.accept, "after staleness, a far weak fix is accepted (recovery, not stuck)");

// Missing-timestamp fix adopts but is aged stale (so it can never read as a current/live fix).
const mt = adoptDecision(null, { coords: { latitude: TEE[0], longitude: TEE[1], accuracy: 6 }, timestamp: undefined }, NOW);
ok(mt.accept && mt.last && NOW - mt.last.ts > 30000, "missing-timestamp fix adopts as stale, never fresh");

try { unlinkSync(out); } catch {}
console.log(`useGps lifecycle: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
