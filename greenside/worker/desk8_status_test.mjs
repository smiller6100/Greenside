// [DESK8] #23 — one public competition status (src/lib/spectStatus.ts) + the desktop shell's route map
// (src/lib/deskNav.ts navIdOf). Pure unit tests.
//   * every tournament lifecycle state maps to exactly one public state (scheduled / upcoming / live / suspended /
//     completed / finalized / cancelled), and the pill label and footer sentence never contradict each other
//     (regression: the public board said "Not started" above "Live, provisional scores.");
//   * the Ryder Cup status from its matches and the commissioner's final lock;
//   * one "no value" glyph; pluralization ("1 tournament", never "1 tournaments");
//   * the desktop rail marks the right golfer-menu item for every golfer route.
// Run: node worker/desk8_status_test.mjs
import { build } from "esbuild";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { tmpdir } from "os";
const here = dirname(fileURLToPath(import.meta.url));
const out = join(tmpdir(), `desk8_${process.pid}.mjs`);
await build({ stdin: { contents: `export * from "./src/lib/spectStatus.ts"; export { navIdOf } from "./src/lib/deskNav.ts";`, resolveDir: join(here, ".."), loader: "ts" }, bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const { tourSpectStatus, cupSpectStatus, cell, NO_VALUE, plural, navIdOf } = await import(out);
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log("  FAIL:", m)); };

// --- tournaments: every lifecycle state -> one public state
const T = (st, round) => tourSpectStatus(st, round);
const cases = [
  ["draft", null, "draft", "Draft"], ["published", null, "scheduled", "Scheduled"], ["registration", null, "upcoming", "Registration open"],
  ["in_progress", { n: 1, of: 1, status: "live" }, "live", "Live"], ["resumed", { n: 1, of: 1, status: "live" }, "live", "Live"],
  ["suspended", { n: 1, of: 1, status: "suspended" }, "suspended", "Suspended"], ["in_progress", { n: 1, of: 1, status: "suspended" }, "suspended", "Suspended"],
  ["in_progress", { n: 2, of: 2, status: "complete" }, "completed", "Play complete"], ["in_progress", { n: 1, of: 3, status: "complete" }, "live", "Round 1 complete"],
  ["finalized", { n: 1, of: 1, status: "complete" }, "finalized", "Final"], ["corrected", null, "finalized", "Final (corrected)"], ["cancelled", null, "cancelled", "Cancelled"],
  ["in_progress", null, "live", "Live"], ["weird-future-state", null, "scheduled", "Scheduled"],
];
for (const [st, rd, key, label] of cases) { const s = T(st, rd); ok(s.key === key && s.label === label, `${st} ${JSON.stringify(rd)} -> ${key}/${label} (got ${s.key}/${s.label})`); }
// pill and footer never contradict: only live/suspended say "Live"; nothing before the start claims scores; provisional flag matches
for (const [st, rd] of cases) {
  const s = T(st, rd);
  if (s.key !== "live") ok(!/\blive\b/i.test(s.foot), `${st}: footer does not say live when the pill says ${s.label} (${s.foot})`);
  if (["draft", "scheduled", "upcoming"].includes(s.key)) ok(!s.provisional && /once play starts|Not published/.test(s.foot), `${st}: pre-start footer says scores appear once play starts`);
  if (["live", "suspended", "completed"].includes(s.key)) ok(s.provisional && /provisional/i.test(s.foot), `${st}: in-play footer says provisional`);
  if (s.key === "finalized") ok(!s.provisional && /Official/.test(s.foot), `${st}: final footer says official`);
}
ok(T("published").label !== "Not started" && T("registration").label !== "Not started", "the old 'Not started' pill is gone (it sat above 'Live, provisional scores.')");
ok(T("in_progress", { n: 1, of: 1, status: "live" }).tone === "live" && T("suspended").tone === "warn" && T("finalized").tone === "final" && T("cancelled").tone === "off" && T("published").tone === "pre", "tones: live / warn / final / off / pre");

// --- Ryder Cup
ok(cupSpectStatus(["upcoming", "upcoming"], false).key === "upcoming", "Cup: nothing played -> upcoming");
ok(cupSpectStatus(["live", "upcoming"], false).key === "live", "Cup: a match on the course -> live");
ok(cupSpectStatus(["final", "upcoming"], false).key === "live", "Cup: some matches final, more to play -> live (in progress)");
ok(cupSpectStatus(["final", "final"], false).key === "completed" && /final lock/.test(cupSpectStatus(["final", "final"], false).foot), "Cup: every match final, not locked -> completed, awaiting the lock");
ok(cupSpectStatus(["upcoming", "live"], true).key === "finalized" && cupSpectStatus([], true).label === "Final", "Cup: the commissioner's lock -> Final, whatever is left");
ok(cupSpectStatus(["empty"], false).key === "upcoming", "Cup: sessions without pairings -> upcoming");

// --- glyphs and words
ok(NO_VALUE === "–" && cell("") === "–" && cell("-") === "–" && cell("—") === "–" && cell(null) === "–" && cell("E") === "E" && cell("+2") === "+2" && cell(" 7 ") === "7", "one empty-cell glyph (en dash), real values untouched");
ok(plural(1, "tournament") === "1 tournament" && plural(2, "tournament") === "2 tournaments" && plural(0, "league") === "0 leagues" && plural(1, "Cup") === "1 Cup" && plural(3, "match", "matches") === "3 matches", "pluralization");

// --- desktop rail: route -> golfer-menu item
const R = { "": "everyday", "#/": "everyday", "#/cup": "cup", "#/cup/ABC123": "cup", "#/tournaments": "tournaments", "#/t/T1": "tournaments", "#/leagues/L1": "leagues", "#/history": "history", "#/import": "history", "#/stats": "stats", "#/bag": "bag", "#/profile": "settings", "#/friends": "settings", "#/org": null, "#/watch/a/b": null };
for (const [h, want] of Object.entries(R)) ok(navIdOf(h) === want, `rail: ${h || "(home)"} -> ${want} (got ${navIdOf(h)})`);

console.log(`\nDESK8 status + shell routing: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
