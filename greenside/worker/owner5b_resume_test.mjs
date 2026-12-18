// OWNER5B (PREMIUM #10) — where a reopened round lands: src/lib/resumeHole.ts resumeHoleIdx(), bundled on the fly.
import { buildSync } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const dir = mkdtempSync(join(tmpdir(), "o5b-resume-")); const out = join(dir, "resumeHole.mjs");
buildSync({ entryPoints: ["src/lib/resumeHole.ts"], bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const { resumeHoleIdx } = await import(pathToFileURL(out).href);
rmSync(dir, { recursive: true, force: true });
const c18 = Array.from({ length: 18 }, (_, i) => ({ num: i + 1 }));
const sc = (nums) => Object.fromEntries(nums.map((n) => [n, 4]));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
ok(resumeHoleIdx(c18, undefined) === null, "no score map -> default landing (null)");
ok(resumeHoleIdx(c18, {}) === null, "no holes scored -> default landing (null)");
ok(resumeHoleIdx([], sc([1])) === null, "empty card -> null");
ok(resumeHoleIdx(c18, sc(range(1, 6))) === 6, "holes 1-6 scored -> Hole 7 (index 6)");
ok(resumeHoleIdx(c18, sc([1, 2, 3, 4, 5, 6, 8, 9])) === 6, "gap at 7 -> Hole 7 (first unscored in play order)");
ok(resumeHoleIdx(c18, sc(range(1, 18))) === null, "all 18 scored -> default landing (Leaderboard: results, Submit to league)");
ok(resumeHoleIdx(c18, sc([1])) === 1, "hole 1 scored -> Hole 2");
// shotgun / two-tee: the group started on Hole 10 (index 9); play order 10..18, 1..9
ok(resumeHoleIdx(c18, sc(range(10, 14)), 9) === 14, "shotgun start 10, 10-14 scored -> Hole 15");
ok(resumeHoleIdx(c18, sc(range(10, 18)), 9) === 0, "shotgun start 10, 10-18 scored -> wraps to Hole 1");
ok(resumeHoleIdx(c18, sc([...range(10, 18), ...range(1, 9)]), 9) === null, "shotgun start 10, all scored -> default landing");
// a 9-hole back-nine card (numbers 10..18)
const back9 = range(10, 18).map((num) => ({ num }));
ok(resumeHoleIdx(back9, sc([10, 11, 12])) === 3, "back-nine card, 10-12 scored -> Hole 13 (index 3)");
ok(resumeHoleIdx(back9, sc([1, 2])) === null, "scores on holes not in the card -> default landing");
ok(resumeHoleIdx(c18, { 3: null, 4: undefined }) === null, "null / undefined cells are not scores");
console.log(`\nOWNER5B resume landing: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
