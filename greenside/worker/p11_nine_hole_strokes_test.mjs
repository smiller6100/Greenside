// P11 review 4 — 9-hole and 27-hole handicap strokes. GS2 handicaps are 18-hole values (a 9-hole event stores the
// 18-hole equivalent, e.g. PH9 8 -> 16; whs8_fixtures F6). Expected values:
//   - a nine printed with the 18-hole card's indexes: strokes on index <= handicap (half the 18-hole strokes);
//   - a nine printed with its OWN 1..9 indexes: read as the odd 18-hole indexes (2s - 1), so a 16 gets 8 strokes on
//     the eight hardest holes (before: 9 — every hole);
//   - full 18-hole cards and shortened competitions: unchanged (the 18-hole table).
// Run: node worker/p11_nine_hole_strokes_test.mjs
import { execSync } from "node:child_process";
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
execSync(`npx esbuild src/lib/golf.ts --bundle --format=esm --outfile=golf9_bundle.mjs --log-level=error`);
const G = await import(join(ROOT, "golf9_bundle.mjs"));
const SI18 = [8, 6, 4, 18, 12, 14, 16, 2, 10, 17, 3, 15, 9, 1, 5, 11, 13, 7];
const alloc = (h, sis) => sis.map((s) => G.strokesOn(h, s, sis));
const sum = (a) => a.reduce((x, y) => x + y, 0);
let same = true; for (let h = -5; h <= 40; h++) for (const s of SI18) if (G.strokesOn(h, s, SI18) !== G.strokesOn(h, s)) same = false;
ok(same, "an 18-hole card: identical to the 18-hole rule for handicaps +5..40");
const front = SI18.slice(0, 9); let fsame = true; for (let h = 0; h <= 36; h++) for (const s of front) if (G.strokesOn(h, s, front) !== G.strokesOn(h, s)) fsame = false;
ok(fsame, "a nine with the 18-hole card's indexes: unchanged (index <= handicap)");
const own = [5, 9, 1, 7, 3, 2, 8, 6, 4];
for (const [h, want] of [[0, 0], [2, 1], [9, 5], [10, 5], [16, 8], [18, 9], [24, 12], [36, 18]]) ok(sum(alloc(h, own)) === want, `own 1..9 indexes: 18-hole handicap ${h} -> ${want} strokes on the nine (got ${sum(alloc(h, own))})`);
const a16 = alloc(16, own); ok(own.every((s, i) => a16[i] === (s <= 8 ? 1 : 0)), "own indexes, handicap 16: the eight hardest holes, not the easiest (index 9)");
const p2 = alloc(-2, own); ok(sum(p2) === -1 && p2[own.indexOf(9)] === -1, "own indexes, a +2 (18-hole) gives one stroke back, on the easiest hole of the nine");
ok([1, 8, 17].every((h) => G.strokesOn(h, 0) === 0) && G.strokesOn(18, 0) === 1 && G.strokesOn(20, 0) === 1 && G.strokesOn(-3, 0) === 0 && G.strokesOn(8, 8) === 1, "a hole whose stroke index is not known takes no extra stroke: an 8 handicap never gets eighteen");
ok(G.strokesOn(5, 3, [3, 3, 1, 2, 4, 5, 6, 7, 8]) === G.strokesOn(5, 3), "repeated indexes: unchanged rule (the competition gate refuses net play on such a card)");
const course = own.map((si, i) => ({ num: i + 1, par: 4, si }));
const st = { course, players: [{ id: "a", name: "A", hcp: 16 }], scores: { a: Object.fromEntries(course.map((h) => [h.num, 5])) }, handicapMode: "full" };
const row = G.computeStandings(st, "net")[0];
ok(row && row.gross === 45 && row.net === 37, `a 9-hole course round, 18-hole handicap 16: gross 45, net 37 (got ${row?.gross}/${row?.net})`);
const n1 = [1, 3, 5, 7, 9, 11, 13, 15, 17], n2 = [2, 4, 6, 8, 10, 12, 14, 16, 18], combo = [...n1, ...n2];
ok(sum(alloc(14, combo)) === 14, "a 27-hole facility's 18 from two nines with odd/even indexes: the 18-hole rule (14 strokes)");
console.log(`\nP11 nine-hole strokes: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
