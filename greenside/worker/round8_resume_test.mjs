// ROUND8 (PREMIUM #27) — which rounds Home offers to resume: src/lib/homeResume.ts resumableRounds(), bundled on the fly.
import { buildSync } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const dir = mkdtempSync(join(tmpdir(), "r8-resume-")); const out = join(dir, "homeResume.mjs");
buildSync({ entryPoints: ["src/lib/homeResume.ts"], bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const { resumableRounds, progressText, RESUME_WINDOW_MS, SUBMIT_WINDOW_MS } = await import(pathToFileURL(out).href);
rmSync(dir, { recursive: true, force: true });

const NOW = Date.parse("2026-12-17T18:00:00Z"), H = 3600e3;
const c18 = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4 }));
const sc = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, 4]));
const rec = (code, o = {}) => ({ code, me: "p1", courseName: `Course ${code}`, course: c18, scores: { p1: sc(o.thru ?? 6) }, savedAt: NOW - (o.ago ?? H), endedAt: 0, source: "casual", ...o.extra });
const run = (rounds, o = {}) => resumableRounds({ rounds, now: NOW, lastCode: o.last || "", lastName: o.lastName || "", ended: (c) => (o.ended || []).includes(c), filed: (c) => (o.filed || []).includes(c), inLeague: !!o.inLeague });
const codes = (xs) => xs.map((x) => x.code).join(",");

// 1. basic: an unfinished round is offered with course, format, date, thru
let r = run([rec("AAA")]);
ok(r.length === 1 && r[0].code === "AAA" && r[0].kind === "resume" && r[0].thru === 6 && r[0].holes === 18 && r[0].title === "Course AAA" && r[0].format === "Casual" && r[0].openScore === true, "unfinished casual round offered (thru 6 of 18, opens on Play)");
ok(progressText(r[0]) === "Thru 6", "progress reads 'Thru 6'");
ok(progressText(run([rec("Z", { thru: 0 })])[0]) === "Not started", "zero holes reads 'Not started'");
// 2. finished / finalized / ended / hidden / cancelled are never offered
ok(run([rec("E", { extra: { endedAt: NOW - H } })]).length === 0, "ended casual round (endedAt) not offered");
ok(run([rec("E2")], { ended: ["E2"] }).length === 0, "round ended on this device (gs:ended) not offered");
ok(run([rec("F", { extra: { source: "outing", lifecycle: "finalized" } })]).length === 0, "finalized managed round not offered");
ok(run([rec("C", { extra: { source: "outing", lifecycle: "corrected" } })]).length === 0, "corrected managed round not offered");
ok(run([rec("X", { extra: { hidden: true } })]).length === 0, "hidden round not offered");
ok(run([rec("Y", { extra: { cancelled: true } })]).length === 0, "cancelled round not offered");
ok(run([rec("Q", { extra: { lifecycle: "superseded" } })]).length === 0, "superseded round not offered");
ok(run([rec("P", { extra: { provisional: true } })]).length === 0, "provisional managed copy not offered");
ok(run([rec("I", { extra: { source: "import" } })]).length === 0, "imported past round not offered");
ok(run([rec("K", { extra: { source: "cup" } })]).length === 0, "Ryder Cup record not offered (CupOpsIndicator owns Cup)");
// 3. complete card: finished (not offered) unless an unfiled league card
ok(run([rec("FULL", { thru: 18 })]).length === 0, "complete casual card, no league -> finished, not offered");
r = run([rec("LG", { thru: 18 })], { inLeague: true });
ok(r.length === 1 && r[0].kind === "submit" && r[0].openScore === false && r[0].format === "League" && progressText(r[0]) === "Card complete", "complete card of a league member -> 'Submit to league', opens on results (Leaderboard)");
ok(run([rec("LG", { thru: 18 })], { inLeague: true, filed: ["LG"] }).length === 0, "filed league card no longer offered");
ok(run([rec("LG", { thru: 18, ago: SUBMIT_WINDOW_MS + H })], { inLeague: true }).length === 0, "league card older than the filing window not offered");
ok(run([rec("TC", { thru: 18, extra: { source: "tournament" } })], { inLeague: true }).length === 0, "complete tournament card is never a league submission");
// 4. abandoned rounds
ok(run([rec("OLD", { ago: RESUME_WINDOW_MS + H })]).length === 0, "unfinished round idle > 3 days not offered");
ok(run([rec("OLD", { ago: RESUME_WINDOW_MS + H })], { last: "OLD" }).length === 1, "...unless it is the round last opened here (previous behaviour kept)");
// 5. spectator copies
ok(run([rec("SP", { extra: { me: "" } })]).length === 0, "a copy with no player identity (spectator) not offered");
ok(run([rec("SP", { extra: { me: "" } })], { last: "SP" }).length === 1, "organizer's last-opened round (no player slot) still offered");
// 6. several rounds: last-opened first, then newest; one entry per code (no duplicate doors)
r = run([rec("A1", { ago: 5 * H }), rec("B2", { ago: 1 * H }), rec("C3", { ago: 3 * H })], { last: "A1" });
ok(codes(r) === "A1,B2,C3", `chooser order: last opened, then most recent (${codes(r)})`);
r = run([rec("DUP", { ago: 2 * H, thru: 4 }), { ...rec("DUP", { ago: 1 * H }), me: "p2", scores: { p2: sc(7) } }]);
ok(r.length === 1 && r[0].thru === 7, "two records for one round code (local + synced, different slots) -> ONE entry, the most recent");
r = run([rec("SYNC", { extra: { rev: 5, acct: "u1" } })]);
ok(r.length === 1, "synced account record (server revision) offered like a local one");
// 7. last-opened round not yet in the device history: still offered (never lost); a filtered one is never re-added
r = run([], { last: "NEW1", lastName: "Pinecrest · Dec 17 · Casual" });
ok(r.length === 1 && r[0].code === "NEW1" && r[0].title === "Pinecrest" && progressText(r[0]) === "", "last-opened round missing from history still offered, titled by course");
ok(run([rec("FIN", { extra: { endedAt: NOW } })], { last: "FIN" }).length === 0, "last-opened round that is finished is NOT re-added");
ok(run([], { last: "GONE", ended: ["GONE"] }).length === 0, "last-opened round ended on this device not offered");
ok(run([rec("lower")], { last: "LOWER" }).length === 1 && run([rec("lower")], { last: "LOWER" })[0].code === "lower", "lastCode matching is case-insensitive (no duplicate entry)");
// 8. tournament titles use the event
r = run([rec("T1", { extra: { source: "tournament", tournament: { name: "Club Champ", rounds: 2, round: 1 } } })]);
ok(r[0].title === "Club Champ · Round 1" && r[0].format === "Tournament", "tournament round titled by the event and round");
// 9. a team (scramble) round with team scores only: offered as Not started rather than fabricated
ok(run([rec("SCR", { thru: 0, extra: { teamMode: "scramble" } })]).length === 1, "scramble round in progress offered");

console.log(`ROUND8 home resume: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
