// The club's report for a day, a week or a month (lib/opsReport): the days it covers, figures only with enough behind them, what is missing said, and the same lines as a spreadsheet.
import { buildPaceReport, normPaceSettings } from "../intel_bundle.mjs";
import { buildOps, logWords, opsCsv, spanOf, step } from "../ops_report_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } }, MIN = 60000, day = (y, m, d) => new Date(y, m - 1, d);

// 1. the days
{ const f = (s, a) => { const x = spanOf(s, a); return [x.from, x.to].map((d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}`).join(" / "); };
  ok(f("day", new Date(2026, 11, 31, 15)) === "2026-12-31 0:0 / 2026-12-31 23:59", f("day", new Date(2026, 11, 31, 15)));
  ok(f("week", day(2026, 12, 31)) === "2026-12-28 0:0 / 2027-1-3 23:59" && f("week", day(2027, 1, 3)) === f("week", day(2026, 12, 28)), "a week is Monday to Sunday, over the end of a year"); ok(f("month", day(2028, 2, 10)) === "2028-2-1 0:0 / 2028-2-29 23:59", "a leap February");
  ok(step("month", day(2026, 1, 31), 1).getMonth() === 1 && step("month", day(2026, 1, 31), 1).getDate() === 1, "from January 31 the next month is February"); ok(f("day", step("day", day(2026, 3, 1), -1)) === "2026-2-28 0:0 / 2026-2-28 23:59", "a day back"); }

// 2. the course's log in words
ok(["closed 5", "closed off 5", "green Red 6", "green off 6", "tee 3", "carts path", "carts anywhere", "frost on", "frost off", "notice: Water is off on 7", "notice off", "pin 4", "task: x"].map(logWords).join("|") === "Hole 5 closed|Hole 5 reopened|Temporary green on Red 6|Temporary green on 6 ended|Temporary tee on 3|Carts on paths only|Cart rule ended|Frost delay|Frost delay ended|Notice: Water is off on 7|Notice ended||", "in plain words");

// 3. the figures
const NOW = Date.UTC(2026, 6, 10, 18), event = (code, groups, slow = 0) => { const startsAt = NOW - 8 * 3600000, course = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4 })), players = [], scores = {}, progress = {};
  for (let g = 0; g < groups; g++) { const h = {}; let t = startsAt + g * 12 * MIN; for (let n = 1; n <= 18; n++) { t += (n === 7 ? 13 + slow : 13) * MIN; h[String(n)] = { f: t - MIN, c: t }; } progress[String(g + 1)] = { h }; for (const k of ["a", "b", "c"]) { const id = `${code}${g}${k}`; players.push({ id, name: "N " + id, group: String(g + 1) }); scores[id] = Object.fromEntries(course.map((c) => [c.num, 4])); } }
  return { code, name: "=Medal, " + code, startsAt, src: "outing", state: { lat: 43, lng: -89, courseName: "Test Links", course, players, scores }, progress }; };
const rep = (l) => buildPaceReport(l, normPaceSettings({}), [], { from: NOW - 86400000, to: NOW }), of = (o, k) => [...o.facts, ...o.pace].find((x) => x.label === k);
{ const o = buildOps(rep([event("A", 3), event("B", 3, 9)]), [{ course: "Test Links", log: [[NOW - 9 * 3600000, "pin 1"], [NOW - 9 * 3600000 + 1, "pin 2"], [NOW - 8 * 3600000, "closed 5"], [NOW - 7 * 3600000, "task done: Rake"]] }]);
  ok(of(o, "Events and rounds").value === "2" && of(o, "Groups").value === "6" && /6 finished/.test(of(o, "Groups").note) && of(o, "Golfers in GS2").value === "18", "counted (" + JSON.stringify(o.facts.map((x) => x.value)) + ")");
  ok(of(o, "Median round").value && /6 rounds, target/.test(of(o, "Median round").note), `six timed rounds carry a figure (${of(o, "Median round").value}, ${of(o, "Median round").note})`); ok(of(o, "Pins set").value === "2" && of(o, "Pins set").note === "On 1 day" && of(o, "Tasks done").value === "1" && o.setup.map((x) => x.text).join() === "Hole 5 closed", "the course's own log");
  ok(o.missing.some((x) => /did not use GS2/.test(x)), "and what it does not cover"); const csv = opsCsv("Quarry Club", "Jul 10", o), rows = csv.split("\r\n"); ok(csv.startsWith("\ufeffClub,Quarry Club") && rows.some((r) => r.startsWith('"\'=Medal, A",Outing') || r.startsWith('"\'=Medal, A",Outings')) && /Median round,\dh/.test(csv) && /Hole 5 closed/.test(csv), "a spreadsheet with the same lines, and no name runs as a formula (" + rows.find((r) => /Medal, A/.test(r)) + ")"); ok(!/N A0a/.test(csv + JSON.stringify(o)), "no golfer is named"); }
{ const o = buildOps(rep([event("A", 4)]), null); ok(of(o, "Median round").value === null && of(o, "Median round").note === "4 of 5 rounds needed" && o.slow.length === 0 && of(o, "Pins set") === undefined && o.setup === null && /Median round,Not enough yet/.test(opsCsv("Q", "d", o)), "four rounds are not enough, and say so; a role that does not keep the course gets nothing about it"); }
{ const o = buildOps(rep([]), []); ok(o.events.length === 0 && of(o, "Median round").value === null && of(o, "Median round").note === "No timed rounds" && o.missing.length === 0, "an empty day claims nothing"); }
{ const q = event("Q", 2); q.progress = {}; const o = buildOps(rep([q, event("A", 5)]), null, { shown: 40, of: 52 }); ok(o.missing.some((x) => x === "2 groups of 7 without hole times.") && o.missing.some((x) => /latest 40 of 52/.test(x)), "groups without times and events left out are said (" + o.missing.join(" ") + ")"); }
console.log(`\nops_report: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
