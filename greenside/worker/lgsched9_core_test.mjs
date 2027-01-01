// LGSCHED9 — pure fixtures for league scheduling (src/lib/leagueSchedule.ts) and event-specific rules / season
// points (src/lib/leagueCore.ts): weekly Monday–Sunday periods, partial first/last periods, every other week with an
// anchor, monthly (calendar day incl. Feb in leap / non-leap years, nth and last weekday incl. 5-weekday months),
// custom dates, nothing outside the season, DST weeks in America/Toronto (played-date mapping through the league
// zone), regeneration that never touches played / locked / finalized / past / edited events, makeup / advance /
// flexible-day classification, unambiguous event assignment, rules lock precedence, multipliers, tie rules,
// cancelled events.
// Run: node worker/lgsched9_core_test.mjs
import { build } from "esbuild";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { tmpdir } from "os";
const here = dirname(fileURLToPath(import.meta.url));
const load = async (f, n) => { const out = join(tmpdir(), `${n}_${process.pid}.mjs`); await build({ entryPoints: [join(here, f)], bundle: true, format: "esm", outfile: out, logLevel: "silent" }); return import(out); };
const S = await load("../src/lib/leagueSchedule.ts", "lgsched");
const L = await load("../src/lib/leagueCore.ts", "lgcore9");

let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log("FAIL:", m)); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const cfg = (o = {}) => { const c = S.cleanSchedule({ ...S.DEFAULT_SCHEDULE, ...o }, o.__season || { start: "2026-01-01", end: "2026-12-31" }); if (c.error) throw new Error(c.error); return c; };
const inSeason = (slots, s) => slots.every((x) => x.date >= s.start && x.date <= s.end && x.windowStart >= s.start && x.windowEnd <= s.end && x.windowStart <= x.date && x.date <= x.windowEnd);

// ---- calendar primitives ----
ok(S.weekdayOf("2026-05-04") === 1 && S.mondayOf("2026-05-10") === "2026-05-04" && S.mondayOf("2026-05-04") === "2026-05-04", "Monday–Sunday weeks (May 10 2026 is a Sunday)");
ok(S.daysInMonth(2028, 2) === 29 && S.daysInMonth(2027, 2) === 28 && S.daysInMonth(2026, 4) === 30 && S.daysInMonth(2000, 2) === 29 && S.daysInMonth(2100, 2) === 28, "month lengths incl. leap years (2000 leap, 2100 not)");
ok(S.toDay("2026-02-30") === null && !S.isDate("2026-13-01") && S.isDate("2028-02-29") && !S.isDate("2027-02-29"), "impossible dates are rejected");
ok(S.nthWeekday(2026, 7, 3, -1) === "2026-07-29" && S.nthWeekday(2026, 7, 3, 4) === "2026-07-22" && S.nthWeekday(2026, 7, 3, 1) === "2026-07-01", "July 2026 has five Wednesdays: last = 29th, fourth = 22nd");
ok(S.nthWeekday(2026, 9, 2, -1) === "2026-09-29" && S.nthWeekday(2026, 2, 0, -1) === "2026-02-22", "last Tuesday of Sep 2026 (5 Tuesdays) / last Sunday of Feb 2026");

// ---- weekly (default: one event per Monday–Sunday week, flexible window) ----
{
  const season = { start: "2026-05-06", end: "2026-06-30" }; // Wed .. Tue
  const sl = S.generateSlots(season, cfg({ __season: season }));
  ok(sl.length === 9 && sl[0].key === "w:2026-05-04" && sl[0].windowStart === "2026-05-06" && sl[0].windowEnd === "2026-05-10" && sl[0].partial, `partial first week Wed–Sun (got ${sl.length}, ${sl[0]?.windowStart}..${sl[0]?.windowEnd})`);
  ok(sl[8].windowStart === "2026-06-29" && sl[8].windowEnd === "2026-06-30" && sl[8].partial, "partial last week Mon–Tue");
  ok(sl.slice(1, 8).every((x) => S.daysBetween(x.windowStart, x.windowEnd) === 6 && S.weekdayOf(x.windowStart) === 1 && !x.partial), "full weeks run Monday to Sunday");
  ok(inSeason(sl, season), "nothing outside the season range");
  ok(sl.map((x) => x.label).join(",") === "Week 1,Week 2,Week 3,Week 4,Week 5,Week 6,Week 7,Week 8,Week 9", "labels Week 1..9");
  const skipP = S.generateSlots(season, cfg({ __season: season, partial: "skip" }));
  ok(skipP.length === 7 && skipP[0].windowStart === "2026-05-11", "partial periods can be left out");
  const day = S.generateSlots(season, cfg({ __season: season, playMode: "day", weekday: 2 })); // Tuesdays
  ok(day.length === 8 && day[0].date === "2026-05-12" && day.every((x) => S.weekdayOf(x.date) === 2 && x.windowStart === x.date), `set-day weekly: Tuesdays only, the Tue before the season start isn't generated (got ${day.length}, first ${day[0]?.date})`);
  ok(day[day.length - 1].date === "2026-06-30", "the last Tuesday (season end) is included");
  const flex = S.generateSlots(season, cfg({ __season: season, playMode: "dayFlex", weekday: 4 }));
  ok(flex[0].date === "2026-05-07" && flex[0].windowStart === "2026-05-06" && flex[0].windowEnd === "2026-05-10", "set day with authorized flexibility: Thursday, window = that week");
  const skipped = S.generateSlots(season, cfg({ __season: season, skip: ["w:2026-05-18"] }));
  ok(skipped.find((x) => x.key === "w:2026-05-18").skipped && skipped.find((x) => x.key === "w:2026-05-25").label === "Week 3", "a skipped holiday week isn't numbered");
}
// ---- DST weeks (America/Toronto): civil weeks stay 7 days; the played date follows the league zone ----
{
  const season = { start: "2026-03-02", end: "2026-11-08" };
  const sl = S.generateSlots(season, cfg({ __season: season }));
  const w1 = sl.find((x) => x.key === "w:2026-03-02"), wNov = sl.find((x) => x.key === "w:2026-10-26");
  ok(w1.windowEnd === "2026-03-08" && wNov.windowEnd === "2026-11-01", "the spring-forward and fall-back weeks are ordinary Monday–Sunday weeks");
  ok(sl.every((x, i) => i === 0 || S.daysBetween(sl[i - 1].windowStart, x.windowStart) === 7), "every week starts exactly 7 civil days after the previous one across both DST changes");
  const mk = (ws, we) => ({ id: "e", seasonId: "s", date: ws, windowStart: ws, windowEnd: we, playMode: "window", holes: 18, course: null, subs: [], results: {} });
  const st = (iso) => ({ env: "prod", course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), scores: {}, createdAt: Date.parse(iso) });
  const tz = { env: "prod", tz: "America/Toronto" };
  ok(L.checkEligibility(st("2026-03-09T03:30:00Z"), mk("2026-03-02", "2026-03-08"), tz).ok, "23:30 EDT Sunday Mar 8 (03:30Z Mar 9) still counts for the week of Mar 2");
  ok(L.checkEligibility(st("2026-03-09T04:30:00Z"), mk("2026-03-09", "2026-03-15"), tz).ok && !L.checkEligibility(st("2026-03-09T04:30:00Z"), mk("2026-03-02", "2026-03-08"), tz).ok, "00:30 Monday Mar 9 belongs to the next week");
  ok(L.checkEligibility(st("2026-11-02T04:30:00Z"), mk("2026-10-26", "2026-11-01"), tz).ok, "23:30 EST Sunday Nov 1 (04:30Z Nov 2) counts for the fall-back week");
  ok(!L.checkEligibility(st("2026-11-02T05:30:00Z"), mk("2026-10-26", "2026-11-01"), tz).ok, "00:30 EST Monday Nov 2 doesn't");
  const e = L.checkEligibility(st("2026-03-09T03:30:00Z"), mk("2026-03-02", "2026-03-08"), tz);
  ok(e.playedOn === "2026-03-08" && e.timing === "ontime", "the real local play date is reported (playedOn)");
}
// ---- every other week ----
{
  const season = { start: "2026-04-01", end: "2026-06-30" };
  const sl = S.generateSlots(season, cfg({ __season: season, frequency: "biweekly", anchor: "2026-04-08" }));
  ok(sl[0].key === "b:2026-04-06" && sl[0].windowStart === "2026-04-06" && sl[0].windowEnd === "2026-04-19", "every other week: 14-day windows anchored on the first playing week");
  ok(sl.every((x, i) => i === 0 || S.daysBetween(sl[i - 1].windowStart, x.windowStart) === 14) && inSeason(sl, season), "consecutive periods are 14 days apart and inside the season");
  ok(sl[sl.length - 1].windowEnd === "2026-06-30" && sl[sl.length - 1].partial, "the last period is cut at the season end");
  const day = S.generateSlots(season, cfg({ __season: season, frequency: "biweekly", playMode: "day", weekday: 6 }));
  ok(day.every((x) => S.weekdayOf(x.date) === 6) && day.every((x, i) => i === 0 || S.daysBetween(day[i - 1].date, x.date) === 14) && day[0].date === "2026-04-04", "every other Saturday from the first one in the season");
}
// ---- monthly ----
{
  const s28 = { start: "2028-01-01", end: "2028-12-31" }, s27 = { start: "2027-01-01", end: "2027-12-31" };
  const d31 = (s) => S.generateSlots(s, cfg({ __season: s, frequency: "monthly", playMode: "day", monthly: { kind: "day", day: 31 } }));
  ok(d31(s28).find((x) => x.key === "m:2028-02").date === "2028-02-29" && d31(s27).find((x) => x.key === "m:2027-02").date === "2027-02-28", "day 31 falls on Feb 29 in a leap year, Feb 28 otherwise");
  ok(d31(s27).find((x) => x.key === "m:2027-04").date === "2027-04-30" && d31(s27).length === 12, "day 31 in April = April 30; one event per month");
  const last = S.generateSlots(s27, cfg({ __season: s27, frequency: "monthly", playMode: "day", monthly: { kind: "nth", nth: -1, weekday: 3 } }));
  ok(last.every((x) => S.weekdayOf(x.date) === 3 && S.addDays(x.date, 7).slice(0, 7) !== x.date.slice(0, 7)), "last Wednesday of every month (5-Wednesday months included)");
  const second = S.generateSlots(s27, cfg({ __season: s27, frequency: "monthly", playMode: "day", monthly: { kind: "nth", nth: 2, weekday: 1 } }));
  ok(second.every((x) => S.weekdayOf(x.date) === 1 && +x.date.slice(8) >= 8 && +x.date.slice(8) <= 14), "second Monday of every month");
  const part = { start: "2026-05-15", end: "2026-08-10" };
  const win = S.generateSlots(part, cfg({ __season: part, frequency: "monthly" }));
  ok(win.length === 4 && win[0].windowStart === "2026-05-15" && win[0].windowEnd === "2026-05-31" && win[0].partial && win[3].windowEnd === "2026-08-10" && win[3].partial, "monthly windows: partial first and last months are clipped to the season");
  const first = S.generateSlots(part, cfg({ __season: part, frequency: "monthly", playMode: "day", monthly: { kind: "day", day: 1 } }));
  ok(first.length === 3 && first[0].date === "2026-06-01", "May 1 is before the season start: not generated (never outside the range)");
  ok(win.map((x) => x.label).join(",") === "May,June,July,August", "monthly labels are month names");
}
// ---- custom + validation ----
{
  const s = { start: "2026-06-01", end: "2026-06-30" };
  ok(S.cleanSchedule({ frequency: "custom", customDates: ["2026-07-02"] }, s).error, "a custom date outside the season is refused");
  ok(S.cleanSchedule({ frequency: "custom", customDates: [] }, s).error, "custom needs at least one date");
  const c = S.cleanSchedule({ frequency: "custom", customDates: ["2026-06-20", "2026-06-03", "2026-06-03", "bad"] }, s);
  ok(eq(S.generateSlots(s, c).map((x) => x.date), ["2026-06-03", "2026-06-20"]), "custom dates are sorted, de-duplicated, invalid ones ignored");
  ok(S.cleanSchedule({ frequency: "monthly", playMode: "day", monthly: { kind: "day", day: 32 } }, s).error, "day of month 32 refused");
  ok(S.cleanSchedule({ frequency: "biweekly", anchor: "2027-01-01" }, s).error, "anchor outside the season refused");
  ok(S.generateSlots({ start: "2026-06-10", end: "2026-06-01" }, S.DEFAULT_SCHEDULE).length === 0, "an inverted season generates nothing");
  ok(S.generateSlots({ start: "2026-01-01", end: "2030-12-31" }, cfg()).length === S.MAX_SLOTS, "generation is capped");
  ok(S.describeSchedule(cfg()) === "Weekly · any day Mon–Sun" && S.describeSchedule(cfg({ playMode: "day", weekday: 2 })) === "Weekly · Tuesday", "plain-language schedule summary");
}
// ---- regeneration never overwrites played history ----
{
  const season = { start: "2026-05-04", end: "2026-06-28" };
  const today = "2026-05-20";
  const sl = S.generateSlots(season, cfg({ __season: season }));
  const ev = (key, o = {}) => { const x = sl.find((s) => s.key === key); return { id: "e" + key.slice(2), seasonId: "s", date: x.date, windowStart: x.windowStart, windowEnd: x.windowEnd, playMode: "window", seriesKey: key, holes: 18, course: null, subs: [], results: {}, ...o }; };
  const existing = [
    ev("w:2026-05-04"),                                                  // past (window closed) -> kept
    ev("w:2026-05-11", { results: { m1: {} } }),                          // has a card -> kept
    ev("w:2026-05-18", { finalizedAt: 1 }),                               // finalized -> kept
    ev("w:2026-05-25", { rulesLock: { at: 1, by: "a", rules: {} } }),     // rules locked (advance card) -> kept
    ev("w:2026-06-01", { edited: true }),                                 // hand-edited -> kept
    ev("w:2026-06-08"),                                                   // plain future -> may change
    { id: "manual", seasonId: "s", date: "2026-06-17", holes: 18, course: null, subs: [], results: {} }, // hand-made -> kept
  ];
  const tue = S.generateSlots(season, cfg({ __season: season, playMode: "day", weekday: 2 }));
  const p = S.planRegeneration(existing, tue, today);
  ok(eq(p.keep.map((k) => k.why).sort(), ["edited", "finalized", "has_cards", "locked", "manual", "past"].sort()), `protected reasons (got ${p.keep.map((k) => k.why)})`);
  ok(p.update.length === 1 && p.update[0].id === "e2026-06-08" && p.update[0].slot.date === "2026-06-09", "the only unprotected generated event is moved to the new Tuesday");
  ok(!p.remove.length && p.create.length === 1 && p.create[0].date === "2026-06-23", `new weeks created only where nothing covers them (got ${p.create.map((s) => s.date)})`);
  ok(p.covered.some((s) => s.date === "2026-06-16"), "the hand-made Jun 17 event covers the week of Jun 15: no second event is created beside it");
  const bi = S.planRegeneration(existing, S.generateSlots(season, cfg({ __season: season, frequency: "biweekly" })), today);
  ok(bi.remove.some((r) => r.id === "e2026-06-08") && bi.keep.length === 6, "switching to every other week removes only the unprotected weekly event");
  const full = sl.map((x) => existing.find((e) => e.seriesKey === x.key) || ev(x.key));
  const again = S.planRegeneration(full, sl, today);
  ok(!again.create.length && !again.update.length && !again.remove.length, "re-applying the same schedule is a no-op (idempotent)");
  const skipH = S.planRegeneration(existing.slice(0, 6), S.generateSlots(season, cfg({ __season: season, skip: ["w:2026-06-08", "w:2026-05-11"] })), today);
  ok(skipH.remove.length === 1 && skipH.remove[0].id === "e2026-06-08" && skipH.keep.some((k) => k.id === "e2026-05-11"), "skipping a holiday removes an empty future week but never a played one");
}
// ---- makeup / advance / flexible-day classification ----
{
  const season = { start: "2026-05-04", end: "2026-08-30" };
  const evW = { id: "w", seasonId: "s", date: "2026-06-08", windowStart: "2026-06-08", windowEnd: "2026-06-14", playMode: "window", holes: 18, course: null, subs: [], results: {} };
  const evD = { ...evW, id: "d", date: "2026-06-09", windowStart: "2026-06-09", windowEnd: "2026-06-09", playMode: "day" };
  const evF = { ...evW, id: "f", date: "2026-06-11", playMode: "dayFlex" };
  const off = { ...S.DEFAULT_POLICY, makeup: false, advance: false };
  const on = { makeup: true, advance: true, approval: false, maxAdvanceDays: 7, makeupDays: 10, withholdAdvance: true };
  ok(S.classifyPlay("2026-06-10", evW, off, season).timing === "ontime" && S.classifyPlay("2026-06-14", evW, off, season).ok, "any day in the weekly window is on time");
  ok(S.classifyPlay("2026-06-15", evW, off, season).error === "makeup_off" && S.classifyPlay("2026-06-07", evW, off, season).error === "advance_off", "makeup / advance refused when the league doesn't allow them (with the reason)");
  ok(/doesn't allow playing ahead/.test(S.classifyPlay("2026-06-07", evW, off, season).message), "the refusal says why");
  const a = S.classifyPlay("2026-06-02", evW, on, season), a2 = S.classifyPlay("2026-05-31", evW, on, season);
  ok(a.ok && a.timing === "advance" && !a.needsApproval && a2.error === "advance_too_early" && /from Mon, Jun 1/.test(a2.message), "advance play: up to 7 days ahead, earlier refused with the first allowed date");
  const m = S.classifyPlay("2026-06-24", evW, on, season), m2 = S.classifyPlay("2026-06-25", evW, on, season);
  ok(m.ok && m.timing === "makeup" && m2.error === "makeup_late" && /Wed, Jun 24/.test(m2.message), "makeup: 10 days after the window closes, later refused with the deadline");
  ok(S.classifyPlay("2026-06-02", evW, { ...on, approval: true }, season).needsApproval === true, "approval required -> needsApproval");
  ok(S.classifyPlay("2026-06-08", evD, off, season).error === "advance_off" && S.classifyPlay("2026-06-10", evD, off, season).error === "makeup_off" && S.classifyPlay("2026-06-09", evD, off, season).timing === "ontime", "a set-day event: only that day is on time");
  const f = S.classifyPlay("2026-06-09", evF, off, season);
  ok(f.ok && f.timing === "flex" && f.needsApproval && S.classifyPlay("2026-06-11", evF, off, season).timing === "ontime", "set day with authorized flexibility: other days that week need the commissioner");
  const ex = { from: "2026-06-01", to: "2026-06-03", by: "admin", at: 1, reason: "travelling" };
  const e1 = S.classifyPlay("2026-06-02", evD, off, season, ex);
  ok(e1.ok && e1.timing === "advance" && !e1.needsApproval && !S.classifyPlay("2026-06-04", evD, off, season, ex).ok, "a per-golfer exception covers exactly its dates, without further approval");
  ok(S.classifyPlay("2026-06-10", { ...evW, status: "cancelled" }, on, season).error === "cancelled", "a cancelled event accepts nothing");
  ok(S.makeupDeadline(evW, { ...on, makeupDays: 0 }, season.end) === "2026-08-30" && S.makeupDeadline(evW, { ...on, makeupDays: 200 }, season.end) === "2026-08-30", "makeup deadline never extends beyond the season");
  ok(S.advanceFrom(evW, { ...on, maxAdvanceDays: 90 }, season.start) === "2026-05-04", "advance play never starts before the season");
  // eligibility wiring (leagueCore): window + policy through checkEligibility, refusals stay date_mismatch (overridable, audited)
  const st = (iso) => ({ env: "prod", course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), scores: {}, createdAt: Date.parse(iso) });
  const z = { env: "prod", tz: "UTC" };
  ok(L.checkEligibility(st("2026-06-02T15:00:00Z"), evW, z).error === "date_mismatch", "no policy: an off-date card is date_mismatch");
  const pe = L.checkEligibility(st("2026-06-02T15:00:00Z"), evW, z, [], { policy: on, season });
  ok(pe.ok && pe.timing === "advance" && pe.playedOn === "2026-06-02", "with advance play allowed the same card counts, flagged advance with its real date");
  const ov = L.checkEligibility(st("2026-05-20T15:00:00Z"), evW, z, ["date"], { policy: on, season });
  ok(ov.ok && ov.overridden.includes("date"), "the commissioner's audited date override still applies");
  ok(L.checkEligibility(st("2026-06-02T15:00:00Z"), evD, z, [], { policy: off, season }).message === "This round wasn't played on the event date.", "a plain single-date event keeps its exact message");
  ok(L.checkEligibility(st("2026-06-10T15:00:00Z"), { ...evW, status: "cancelled" }, z).error === "cancelled", "a cancelled event refuses every card");
  // unambiguous assignment
  const evs = [evW, { ...evW, id: "w2", date: "2026-06-15", windowStart: "2026-06-15", windowEnd: "2026-06-21" }, { ...evD, id: "d2", date: "2026-06-16", windowStart: "2026-06-16", windowEnd: "2026-06-16" }];
  ok(eq(S.eventsOnDate(evs, "2026-06-10").map((e) => e.id), ["w"]), "a round on Jun 10 belongs to the week of Jun 8 only");
  ok(eq(S.eventsOnDate(evs, "2026-06-16").map((e) => e.id).sort(), ["d2", "w2"]), "two events on time on one date: both are listed (the server asks which one)");
  ok(S.eventsOnDate(evs, "2026-06-03").length === 0, "makeup / advance play is never assigned implicitly");
  ok(S.eventsOnDate([{ id: "old", date: "2026-06-03", results: {} }], "2026-06-03").length === 1, "legacy single-date events still match their date");
  ok(!S.eventOpen(evW, "2026-06-07") && S.eventOpen(evW, "2026-06-08"), "an event opens on its window's first day");
}
// ---- event-specific rules, lock precedence, multipliers, ties, cancelled events ----
{
  const season = L.cleanSeason({ name: "S", start: "2026-05-01", end: "2026-09-30", format: "net", points: [10, 8, 6], participation: 1, schedule: { frequency: "weekly" }, play: { makeup: true, advance: true, maxAdvanceDays: 3 } }, "s1");
  ok(season.schedule?.frequency === "weekly" && season.play.makeup && season.play.maxAdvanceDays === 3 && season.tieRule === "split", "season keeps its schedule, makeup/advance policy and tie rule");
  ok(L.cleanSeason({ name: "S", start: "2026-05-01", end: "2026-09-30", schedule: { frequency: "custom", customDates: ["2027-01-01"] } }, "x").error, "a season with an invalid schedule is refused");
  const res = (memberId, toParNet) => ({ memberId, playedBy: memberId, isSub: false, hcpIndex: 0, courseHcp: 0, provisionalHcp: false, holeNums: [], pars: [], sis: [], yards: [], scores: [], pops: [], thru: 18, holes: 18, complete: true, gross: 72 + toParNet, net: 72 + toParNet, toParGross: toParNet + 2, toParNet, stableford: 36 - toParNet, roundCode: "R" + memberId, courseName: "", submittedAt: 0 });
  const mem = ["a", "b", "c", "d"].map((id) => ({ id, name: id.toUpperCase(), hcp: 5 }));
  const mk = (id, o = {}) => ({ id, seasonId: "s1", date: "2026-06-0" + id.slice(-1), holes: 18, course: null, subs: [], results: Object.fromEntries([res("a", 1), res("b", 2), res("c", 2), res("d", 5)].map((r) => [r.memberId, r])), ...o });
  const pts = (b) => Object.fromEntries(b[0].rows.map((r) => [r.memberId, r.points]));
  ok(eq(pts(L.eventLeaderboard(mk("e1"), season, mem, {})), { a: 10, b: 7, c: 7, d: 1 }), "ties split the places' points (8+6)/2 = 7; participation 1 below the table");
  ok(eq(pts(L.eventLeaderboard(mk("e1"), { ...season, tieRule: "high" }, mem, {})), { a: 10, b: 8, c: 8, d: 1 }), "tie rule 'high': each tied golfer gets the higher place's points");
  ok(eq(pts(L.eventLeaderboard(mk("e2", { special: { label: "Major", multiplier: 2 } }), season, mem, {})), { a: 20, b: 14, c: 14, d: 2 }), "special event x2 doubles that week's points (participation too)");
  const stbl = L.eventLeaderboard(mk("e3", { gameId: "stableford" }), season, mem, {});
  ok(stbl[0].rows[0].display === "35 pts" && L.eventRulesOf(mk("e3", { gameId: "stableford" }), season).format === "stableford", "per-event game override: this week is Stableford while the season default is net");
  ok(L.eventRulesOf(mk("e4", { gameId: "gross" }), season).format === "gross" && L.eventRulesOf(mk("e5", { gameId: "nonesuch" }), season).format === "net", "unknown game ids never change scoring (refused by the server)");
  const locked = mk("e6", { rulesLock: { at: 1, by: "auto", rules: { ...L.rulesOf(season), format: "gross", points: [5, 3, 1], multiplier: 1 } } });
  const edited = { ...season, format: "stableford", points: [50, 40, 30] };
  ok(eq(pts(L.eventLeaderboard(locked, edited, mem, {})), { a: 5, b: 2, c: 2, d: 1 }), "a played week keeps its LOCKED rules when the season defaults change (gross, 5-3-1; b and c tie on gross: (3+1)/2)");
  ok(L.eventRulesOf({ ...locked, final: { at: 2, by: "a", rules: { ...L.rulesOf(season), format: "net" } } }, edited).format === "net", "a finalized week's frozen rules outrank its lock");
  ok(L.eventRulesOf(mk("e7"), edited).format === "stableford", "an unplayed week follows the edited season default");
  const st = L.seasonStandings(season, [mk("e1"), mk("e2", { special: { label: "Major", multiplier: 2 } }), mk("e8", { status: "cancelled" })], mem, {});
  const row = (id) => st.flights[0].rows.find((r) => r.memberId === id);
  ok(st.scoredEvents.length === 2 && row("a").total === 30 && row("b").total === 21 && row("d").total === 3, `season points: weekly points incl. the x2 special event; the cancelled week doesn't count (a ${row("a").total}, b ${row("b").total})`);
  const st2 = L.seasonStandings({ ...season, dropWorst: 1 }, [mk("e1"), mk("e2", { special: { label: "Major", multiplier: 2 } })], mem, {});
  ok(st2.flights[0].rows.find((r) => r.memberId === "a").total === 20, "drop worst 1: the lower (1x) week is dropped");
  ok(L.gameFormat("net") === "net" && L.leagueGames().length >= 4, "league game registry: the four league engines");
  L.registerLeagueGame({ id: "medal_net", label: "Net medal", format: "net" });
  ok(L.gameFormat("medal_net") === "net" && L.registerLeagueGame({ id: "x", label: "x", format: "bogus" }) === undefined && L.gameFormat("x") === null, "GAMES9 plug-in: a game maps to a league engine; a game without an engine is not playable");
}

console.log(`LGSCHED9 schedule + event rules (pure): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
