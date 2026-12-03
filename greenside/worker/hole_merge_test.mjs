// Tests for the shared crowd-hole geometry + endpoint-aware merge (worker/holeMerge.ts):
// partial saves, the no-erase invariant (a tee save keeps the stored green and vice versa),
// verified-downgrade protection, nearby corroboration, and stronger-vs-weaker replacement.
// Run: node worker/hole_merge_test.mjs
import { build } from "esbuild";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { tmpdir } from "os";
const here = dirname(fileURLToPath(import.meta.url));
const out = join(tmpdir(), `holemerge_${process.pid}.mjs`);
await build({ entryPoints: [join(here, "holeMerge.ts")], bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const { mergeHole, deriveGeom, metersBetween } = await import(out);

let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log("FAIL:", m)); };

const T = 100; // epoch-ish timestamp for merges
const G = [43.00000, -88.00000];           // a green center
const TEE = [43.00248, -88.00000];         // ~274 m (≈300 yd) due north of the green
const G_NEAR = [43.00004, -88.00000];      // ~4.4 m from G (corroborates)
const G_FAR = [43.00050, -88.00000];       // ~55 m from G (disagrees)

// --- partial / both construction ---
{
  const { hole } = mergeHole(null, { ref: 1, par: 4, greenC: G }, { hasTee: false, hasGreen: true, teeConf: 0.7, greenConf: 0.7, now: T });
  ok(Array.isArray(hole.greenC) && hole.tee === null, "green-only: green set, tee null");
  ok(hole.endpoints.green === true && hole.endpoints.tee === false, "green-only: endpoints flagged");
  ok(hole.teeToGreenYds === 0 && Array.isArray(hole.green), "green-only: no yardage, has synthetic patch");
}
{
  const { hole } = mergeHole(null, { ref: 2, par: 4, tee: TEE }, { hasTee: true, hasGreen: false, teeConf: 0.7, greenConf: 0.7, now: T });
  ok(Array.isArray(hole.tee) && hole.greenC === null, "tee-only: tee set, green null");
  ok(hole.green === null && hole.teeToGreenYds === 0, "tee-only: no green patch, no yardage");
}
{
  const { hole } = mergeHole(null, { ref: 3, par: 4, tee: TEE, greenC: G }, { hasTee: true, hasGreen: true, teeConf: 0.75, greenConf: 0.7, now: T });
  ok(hole.teeToGreenYds > 290 && hole.teeToGreenYds < 310, "both: straight-line yardage ~300");
  ok(hole.line.length === 2 && hole.line[0] === TEE && hole.line[1] === G, "both: line is tee->green");
}

// --- the no-erase invariant ---
{
  // Start green-only, then a golfer standing on the tee contributes the tee.
  const g = mergeHole(null, { ref: 5, par: 4, greenC: G }, { hasTee: false, hasGreen: true, teeConf: 0.7, greenConf: 0.7, now: T }).hole;
  const { hole } = mergeHole(g, { ref: 5, tee: TEE }, { hasTee: true, hasGreen: false, teeConf: 0.79, greenConf: 0.7, now: T + 1 });
  ok(hole.greenC && hole.greenC[0] === G[0] && hole.greenC[1] === G[1], "no-erase: tee save keeps the stored green");
  ok(hole.tee && hole.tee[0] === TEE[0], "no-erase: tee added");
  ok(hole.teeToGreenYds > 290, "no-erase: layout now has both endpoints -> yardage");
  ok(hole._greenConf === 0.7 && hole._teeConf === 0.79, "no-erase: per-endpoint confidence independent");
}
{
  // Start tee-only, then contribute the green.
  const t = mergeHole(null, { ref: 6, par: 4, tee: TEE }, { hasTee: true, hasGreen: false, teeConf: 0.7, greenConf: 0.7, now: T }).hole;
  const { hole } = mergeHole(t, { ref: 6, greenC: G }, { hasTee: false, hasGreen: true, teeConf: 0.7, greenConf: 0.7, now: T + 1 });
  ok(hole.tee && hole.tee[0] === TEE[0], "no-erase: green save keeps the stored tee");
  ok(hole.greenC && hole.greenC[0] === G[0], "no-erase: green added to a tee-only hole");
}

// --- verified protection ---
{
  const ex = deriveGeom({ ref: 7, par: 4, tee: TEE, greenC: G, _greenProv: "verified", _greenConf: 0.95, _teeConf: 0.7 });
  const { hole } = mergeHole(ex, { ref: 7, greenC: G_FAR }, { hasTee: false, hasGreen: true, teeConf: 0.7, greenConf: 0.99, now: T + 1 });
  ok(hole.greenC[0] === G[0], "verified green is never moved, even by a higher-confidence contribution");
}

// --- corroboration vs replacement vs ignore ---
{
  const ex = deriveGeom({ ref: 8, par: 4, greenC: G, _greenConf: 0.7, _greenCorr: 1 });
  const { hole } = mergeHole(ex, { ref: 8, greenC: G_NEAR }, { hasTee: false, hasGreen: true, teeConf: 0.7, greenConf: 0.7, now: T + 1 });
  ok(hole.greenC[0] === G[0] && hole._greenConf > 0.7, "near contribution corroborates (conf up), keeps existing coord");
  ok(hole._greenCorr === 2, "corroboration count increments");
}
{
  const ex = deriveGeom({ ref: 9, par: 4, greenC: G, _greenConf: 0.8 });
  const { hole } = mergeHole(ex, { ref: 9, greenC: G_FAR }, { hasTee: false, hasGreen: true, teeConf: 0.7, greenConf: 0.7, now: T + 1 });
  ok(hole.greenC[0] === G[0], "weaker non-agreeing contribution is ignored");
}
{
  const ex = deriveGeom({ ref: 10, par: 4, greenC: G, _greenConf: 0.7 });
  const { hole } = mergeHole(ex, { ref: 10, greenC: G_FAR }, { hasTee: false, hasGreen: true, teeConf: 0.7, greenConf: 0.79, now: T + 1 });
  ok(hole.greenC[0] === G_FAR[0], "stronger non-agreeing contribution replaces that endpoint");
  ok(hole._greenConf === 0.79, "replacement adopts the new confidence");
}
{
  // Saving the tee leaves the green's confidence untouched.
  const ex = deriveGeom({ ref: 11, par: 4, greenC: G, tee: TEE, _greenConf: 0.82, _teeConf: 0.7 });
  const { hole } = mergeHole(ex, { ref: 11, tee: [43.00249, -88.00001] }, { hasTee: true, hasGreen: false, teeConf: 0.9, greenConf: 0.7, now: T + 1 });
  ok(hole._greenConf === 0.82, "a tee update does not touch green confidence");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
