// Distance-unit DISPLAY propagation (R-PREF-1): the on-course GPS/club-rec readouts (HoleMapGL + Round) and
// My Bag all format distances through the ONE shared store in src/lib/prefs.ts. This bundles the real prefs
// module against a localStorage mock and verifies the shared display helpers honor the stored unit, convert
// correctly, and never rewrite the stored (yard) value. Cross-screen consistency: because every screen calls
// these helpers, a unit change is reflected identically everywhere.
import { build } from "esbuild"; // STATS-CI: pinned devDependency (was /opt/npm-tools, absent on CI)
import { writeFileSync, unlinkSync } from "node:fs";

let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };

// localStorage mock
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear() };

const out = process.cwd() + "/_prefs_bundle.mjs";
await build({ entryPoints: [process.cwd() + "/src/lib/prefs.ts"], bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const P = await import(out + "?t=" + Date.now());

console.log("Distance-unit display propagation (shared prefs store)");

// Default = yards.
store.clear();
ok(P.getDistUnit() === "yd", "default unit is yards");
ok(P.dispUnit() === "yds", "dispUnit() shows 'yds' by default");
ok(P.dispDist(137) === 137, "dispDist keeps yards unchanged by default");

// Switch to metres: the SAME store drives every display helper.
P.setDistUnit("m");
ok(P.getDistUnit() === "m", "setDistUnit('m') persists to the shared store");
ok(P.dispUnit() === "m", "dispUnit() switches to 'm'");
ok(P.dispDist(137) === 125, "dispDist converts 137 yds -> 125 m");
ok(P.dispDist(100) === 91, "dispDist converts 100 yds -> 91 m");
ok(P.dispDist(0) === 0 && P.dispDist(null) === 0 && P.dispDist(undefined) === 0, "dispDist is safe for 0/null/undefined");

// dispDist is exactly fromYards(x, currentUnit) — one conversion path, no per-screen divergence.
ok(P.dispDist(250) === P.fromYards(250, P.getDistUnit()), "dispDist == fromYards(x, current unit) — single source");

// The stored value is never rewritten by display (still yards in the store concept): switching back shows yards.
P.setDistUnit("yd");
ok(P.dispDist(137) === 137 && P.dispUnit() === "yds", "switching back to yards shows the original yard value (display-only conversion)");

try { unlinkSync(out); } catch {}
console.log(`Unit display: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
