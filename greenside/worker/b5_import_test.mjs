// Package B B-5 — completed-scorecard import core (pure logic). Handwriting recognition itself runs on the
// existing Workers AI vision model server-side and is a real-photo acceptance gate; this verifies the
// deterministic flow: normalize + flag uncertain, INDEPENDENT total recalculation, readiness gating,
// duplicate detection, the imported round record, and the manual-entry template. Nothing fabricates a score.
import { normalizeScan, recomputeTotal, readyToImport, findDuplicate, buildImportedRound, manualRoundTemplate } from "../scimport_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };

// 1) Normalize — a clean 18-hole single-player scan.
{
  const scan = { course: "Wanaki", holes: 18, players: [{ name: "Sam", scores: [4,5,3,4,4,5,4,3,4, 4,4,5,3,4,4,4,5,4] }] };
  const r = normalizeScan(scan);
  ok(r.players.length === 1 && r.players[0].cells.length === 18, "normalize: 18 cells for one player");
  ok(!r.anyUncertain, "normalize: all-plausible scan has no uncertain cells");
}
// 2) Unreadable / implausible cells are flagged uncertain (never invented).
{
  const scan = { course: "X", holes: 9, players: [{ name: "A", scores: [4, 0, 5, null, 99, 3, 4, 4, 2] }] };
  const r = normalizeScan(scan);
  const unc = r.players[0].cells.filter((c) => c.uncertain).map((c) => c.hole);
  ok(unc.includes(2) && unc.includes(4) && unc.includes(5), "normalize: 0/null/implausible are flagged uncertain");
  ok(r.players[0].cells[1].value === null, "normalize: an uncertain cell carries no fabricated value");
  ok(r.anyUncertain, "normalize: anyUncertain is true when a cell is flagged");
}
// 3) Independent total — ignores blanks, never trusts a printed total.
{
  const cells = [{ hole: 1, value: 4, uncertain: false }, { hole: 2, value: null, uncertain: false }, { hole: 3, value: 5, uncertain: false }];
  const t = recomputeTotal(cells);
  ok(t.total === 9 && t.played === 2 && t.blanks.length === 1 && t.blanks[0] === 2, "recompute: sums entered holes only, reports blanks");
}
// 4) Readiness — blocked while any cell is uncertain; ready once resolved.
{
  const r = normalizeScan({ course: "X", holes: 3, players: [{ name: "A", scores: [4, 0, 5] }] });
  ok(!readyToImport(r).ready, "ready: blocked while an uncertain cell remains");
  r.players[0].cells[1] = { hole: 2, value: 4, uncertain: false };
  ok(readyToImport(r).ready, "ready: ok once the uncertain cell is resolved");
  const empty = normalizeScan({ course: "X", holes: 3, players: [{ name: "A", scores: [null, null, null] }] });
  ok(!readyToImport(empty).ready, "ready: blocked when no scores were entered");
}
// 5) Duplicate detection — same course + same day + matching scores = duplicate; a different day isn't.
{
  const day = new Date(2026, 5, 10, 14).getTime();
  const existing = [{ code: "abc", courseName: "Wanaki Golf Course", savedAt: day, endedAt: day,
    players: [{ id: "p1", name: "Sam" }], scores: { p1: { 1: 4, 2: 5, 3: 3, 4: 4 } } }];
  const cand = { course: "Wanaki", whenTs: day, meName: "Sam", scores: [4, 5, 3, 4] };
  ok(findDuplicate(cand, existing) === "abc", "dup: same course+day+scores is detected as a duplicate");
  const otherDay = { ...cand, whenTs: new Date(2026, 5, 11, 14).getTime() };
  ok(findDuplicate(otherDay, existing) === null, "dup: a different day is NOT a duplicate");
  const diffScores = { ...cand, scores: [6, 6, 6, 6] };
  ok(findDuplicate(diffScores, existing) === null, "dup: same day but clearly different scores is NOT a duplicate");
}
// 6) Build imported round — History-eligible, independent of the model's arithmetic, stable code.
{
  const r = normalizeScan({ course: "Pine Valley", holes: 18, players: [{ name: "Sam", scores: Array(18).fill(4) }, { name: "Pat", scores: Array(18).fill(5) }] });
  const when = new Date(2026, 5, 10).getTime();
  const round = buildImportedRound(r, { whenTs: when, meName: "Sam" });
  ok(round.source === "import" && round.imported === true, "build: round is tagged source=import");
  ok(round.me === "ip1" && round.players[0].name === "Sam", "build: the viewer is matched by name (legacy fallback)");
  ok(Object.keys(round.scores.ip1).length === 18 && round.scores.ip1[1] === 4, "build: entered scores are written");
  ok(round.code !== buildImportedRound(r, { whenTs: when, meName: "Sam" }).code, "build: each build gets a UNIQUE id (no deterministic same-day collision)");
  ok(buildImportedRound(r, { whenTs: when, meName: "Sam", code: "imp_fixed" }).code === "imp_fixed", "build: an explicit code is reused (for an owned-import update)");
  ok(round.env === "prod" && round.formats.gross === true, "build: eligible prod gross round");
}
// 7) Build writes ONLY entered holes (blanks stay absent — no fabricated scores).
{
  const r = normalizeScan({ course: "X", holes: 9, players: [{ name: "A", scores: [4, null, 5, null, null, 4, 4, 4, 4] }] });
  r.players[0].cells.forEach((c) => (c.uncertain = false)); // user accepted blanks
  const round = buildImportedRound(r, { whenTs: Date.now(), meName: "A" });
  ok(Object.keys(round.scores.ip1).length === 6 && round.scores.ip1[2] === undefined, "build: blank holes are left absent, not zero-filled");
}
// 7b) CRITICAL (data integrity): par is NOT fabricated — holes carry par null until a real course is attached.
{
  const r = normalizeScan({ course: "X", holes: 18, players: [{ name: "Sam", scores: Array(18).fill(4) }] });
  const round = buildImportedRound(r, { whenTs: Date.now(), meName: "Sam" });
  ok(round.course.every((h) => h.par === null) && round.parKnown === false, "build: par is NOT fabricated (null until a real course is attached)");
  const withPar = buildImportedRound(r, { whenTs: Date.now(), meName: "Sam", coursePars: Array(18).fill(4) });
  ok(withPar.course[0].par === 4 && withPar.parKnown === true, "build: a chosen course's pars ARE used when supplied");
}
// 7c) Identity: the viewer's row is NOT assumed — no meName match => me is null (never claims another's scores).
{
  const r = normalizeScan({ course: "X", holes: 9, players: [{ name: "Alice", scores: Array(9).fill(4) }, { name: "Bob", scores: Array(9).fill(5) }] });
  ok(buildImportedRound(r, { whenTs: Date.now() }).me === null, "build: with no golfer-row chosen, me is null (not assumed row 1)");
  ok(buildImportedRound(r, { whenTs: Date.now(), meName: "Bob" }).me === "ip2", "build: the explicitly chosen row becomes the viewer");
}

// 8) Manual template — blank, not uncertain (nothing was misread).
{
  const m = manualRoundTemplate(18, ["You", "Chris"]);
  ok(m.players.length === 2 && m.players[0].cells.length === 18, "manual: template has the right shape");
  ok(!m.anyUncertain && m.players[0].cells.every((c) => c.value === null && !c.uncertain), "manual: cells start blank and NOT uncertain");
}

console.log(`Package B B-5 scorecard import: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
