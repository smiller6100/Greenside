// R-SHARED-1 / P2 — shared shot-tracking logic (appendShot). One implementation used by every format's hole
// view (everyday Round + Ryder Cup). Asserts: only a CURRENT fix records; distance is measured from the
// previous shot (else the tee); the map is immutable-updated per hole; shots are independent per hole.
import { build } from "/opt/npm-tools/node_modules/esbuild/lib/main.js";
import { unlinkSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const cwd = process.cwd();
const out = cwd + "/_shot_bundle.mjs";
await build({ entryPoints: [cwd + "/src/lib/useShotTracking.ts"], bundle: true, format: "esm", outfile: out, logLevel: "silent", external: ["react"] });
const { appendShot } = await import(out + "?t=" + Date.now());

console.log("R-SHARED-1 shot tracking (appendShot)");
const TEE = [43.1780, -88.1450];
const fix = (lat, lng) => ({ lat, lng });

// Freshness: no fix, or a non-current fix -> no-op (null).
ok(appendShot({}, 1, "7i", null, true, TEE) === null, "no fix -> no shot recorded");
ok(appendShot({}, 1, "7i", fix(TEE[0], TEE[1]), false, TEE) === null, "stale (not reliable) fix -> no shot recorded");

// First shot: distance measured from the tee.
const s1 = appendShot({}, 1, "Dr", fix(TEE[0] + 0.0025, TEE[1]), true, TEE, 1000);
ok(s1 && s1[1].length === 1, "first shot recorded on hole 1");
ok(s1[1][0].club === "Dr" && s1[1][0].dist > 250 && s1[1][0].dist < 320, `first shot distance from tee is sensible (${s1[1][0].dist} yds)`);

// Second shot: distance measured from the PREVIOUS shot, not the tee.
const s2 = appendShot(s1, 1, "7i", fix(TEE[0] + 0.0040, TEE[1]), true, TEE, 2000);
ok(s2[1].length === 2, "second shot appended");
ok(s2[1][1].dist > 0 && s2[1][1].dist < s1[1][0].dist, `second shot measured from previous shot, not tee (${s2[1][1].dist} yds)`);

// First shot with no tee reference -> null distance (nothing to measure from).
const nt = appendShot({}, 3, "PW", fix(TEE[0], TEE[1]), true, null, 1000);
ok(nt[3][0].dist === null, "first shot with no tee reference -> null distance");

// Immutability + per-hole independence.
const before = {};
const after = appendShot(before, 5, "9i", fix(TEE[0], TEE[1]), true, TEE);
ok(before[5] === undefined && after[5].length === 1, "appendShot does not mutate the input map");
const twoHoles = appendShot(s2, 2, "Dr", fix(TEE[0], TEE[1]), true, TEE);
ok(twoHoles[1].length === 2 && twoHoles[2].length === 1, "shots are independent per hole");

try { unlinkSync(out); } catch {}
console.log(`Shot tracking: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
