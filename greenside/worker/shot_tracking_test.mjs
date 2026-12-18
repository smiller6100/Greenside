// R-SHARED-1 / P2 — shared shot-tracking logic + integrity (appendShot + validateFixForShot). One
// implementation for every format. Asserts point-of-record validation (coords/accuracy/timestamp), stable
// club id + display-name snapshot, measured displacement from previous shot (else tee), per-hole independence.
import { build } from "esbuild"; // STATS-CI: pinned devDependency (was /opt/npm-tools, absent on CI)
import { unlinkSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const cwd = process.cwd();
const out = cwd + "/_shot_bundle.mjs";
await build({ entryPoints: [cwd + "/src/lib/useShotTracking.ts"], bundle: true, format: "esm", outfile: out, logLevel: "silent", external: ["react"] });
const { appendShot, validateFixForShot } = await import(out + "?t=" + Date.now());

console.log("R-SHARED-1 shot tracking (integrity)");
const NOW = 1_000_000_000_000;
const TEE = [43.1780, -88.1450];
const fix = (lat, lng, acc, ts) => ({ lat, lng, acc, ts });
const DR = { id: "c1", name: "Dr" };
const I7 = { id: "c2", name: "7i" };

// --- point-of-record validation (not a cached flag) ---
ok(validateFixForShot(null, NOW).ok === false, "no fix -> cannot record (with reason)");
ok(validateFixForShot(fix(999, 999, 6, NOW), NOW).ok === false, "invalid coords -> cannot record");
ok(validateFixForShot(fix(TEE[0], TEE[1], 60, NOW), NOW).ok === false, "weak accuracy -> cannot record");
ok(validateFixForShot(fix(TEE[0], TEE[1], 6, NOW - 40000), NOW).ok === false, "stale fix (>30s) -> cannot record");
ok(validateFixForShot(fix(TEE[0], TEE[1], 6, undefined), NOW).ok === false, "missing timestamp -> cannot record");
ok(validateFixForShot(fix(TEE[0], TEE[1], 6, NaN), NOW).ok === false, "non-finite timestamp -> cannot record");
ok(validateFixForShot(fix(TEE[0], TEE[1], 6, NOW + 5000), NOW).ok === false, "future-dated (negative age) -> cannot record");
ok(validateFixForShot(fix(TEE[0], TEE[1], 6, NOW), NOW).ok === true, "valid current fix -> can record");
{ const r = validateFixForShot(fix(TEE[0], TEE[1], 60, NOW), NOW); ok(!r.ok && typeof r.reason === "string" && r.reason.length > 0, "failure carries an understandable reason"); }

// --- appendShot: stable club id + name snapshot + measured distance ---
const r1 = appendShot({}, 1, DR, fix(TEE[0] + 0.0025, TEE[1], 6, NOW), TEE, NOW);
ok(r1.next && r1.next[1].length === 1, "first shot recorded on hole 1");
const s = r1.next[1][0];
ok(s.clubId === "c1" && s.club === "Dr", "shot stores STABLE club id + display-name snapshot");
ok(s.dist > 250 && s.dist < 320, `first shot distance measured from the tee (${s.dist} yds)`);
ok(s.acc === 6, "shot records the fix accuracy for provenance");
ok(s.fixTs === NOW && s.recordedAt === NOW, "shot stores the ORIGINAL fix time separate from the recording time");
// Duplicate display names select correctly by stable id: two "Dr" clubs with different ids are distinct shots.
const dupA = appendShot({}, 7, { id: "cx", name: "Dr" }, fix(TEE[0], TEE[1], 6, NOW), TEE, NOW).next[7][0];
const dupB = appendShot({}, 7, { id: "cy", name: "Dr" }, fix(TEE[0], TEE[1], 6, NOW), TEE, NOW).next[7][0];
ok(dupA.clubId === "cx" && dupB.clubId === "cy", "duplicate display names keep distinct stable club ids");

const r2 = appendShot(r1.next, 1, I7, fix(TEE[0] + 0.0040, TEE[1], 6, NOW + 2000), TEE, NOW + 2000);
ok(r2.next[1].length === 2 && r2.next[1][1].dist < s.dist, "second shot measured from the previous shot, not the tee");

// A weak/stale fix does not append (returns a reason, not a mutation).
const bad = appendShot(r1.next, 1, I7, fix(TEE[0], TEE[1], 80, NOW), TEE, NOW);
ok("ok" in bad && bad.ok === false, "weak fix -> no append, returns reason");

// First shot with no tee reference -> null measured distance.
ok(appendShot({}, 3, DR, fix(TEE[0], TEE[1], 6, NOW), null, NOW).next[3][0].dist === null, "no tee reference -> null distance");

// Immutability + per-hole independence.
const before = {};
appendShot(before, 5, DR, fix(TEE[0], TEE[1], 6, NOW), TEE, NOW);
ok(before[5] === undefined, "appendShot does not mutate the input map");
const two = appendShot(r2.next, 2, DR, fix(TEE[0], TEE[1], 6, NOW), TEE, NOW);
ok(two.next[1].length === 2 && two.next[2].length === 1, "shots are independent per hole");

// Rapid consecutive marks chain (each append feeds the next) — the hook updates its ref synchronously so a
// fast 2nd mark cannot overwrite the 1st. Here we verify the pure chaining the hook relies on.
let chain = {};
for (const c of [DR, I7, DR]) { const rr = appendShot(chain, 9, c, fix(TEE[0] + 0.001 * Math.random(), TEE[1], 6, NOW), TEE, NOW); chain = rr.next; }
ok(chain[9].length === 3, "three rapid marks accumulate (no stale-ref overwrite)");

// Structural: the hook no longer auto-attributes legacy shots to whichever identity opens first, and it
// updates its shots ref synchronously for rapid mark/undo safety.
import { readFileSync } from "node:fs";
const src = readFileSync(cwd + "/src/lib/useShotTracking.ts", "utf8");
ok(!/removeItem\(legacyKey\)/.test(src) && !/loadWithMigration/.test(src), "no auto-migration/auto-claim of legacy shot records (retained for recovery)");
ok(/shotsRef\.current = r\.next/.test(src) && /shotsRef\.current = next/.test(src), "hook updates its shots ref synchronously (rapid mark/undo safe)");
ok(/useShotTracking\(storageKey: string\)/.test(src), "useShotTracking takes only an identity-scoped key (no legacy key)");

try { unlinkSync(out); } catch {}
console.log(`Shot tracking: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
