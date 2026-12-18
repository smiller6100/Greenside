// Stage A.1 — event time-zone correctness (DST + device-independence).
//   npx esbuild src/lib/tz.ts --bundle --format=esm --outfile=tz_bundle.mjs
//   TZ=Asia/Tokyo node worker/stage_a1_tz_test.mjs     (device zone must not affect results)
import { zonedWallClockToUtc, toDatetimeLocalInTz, formatInTz, validTz, datetimeLocalToUtc, wallClockExists } from "../tz_bundle.mjs";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
console.log(`Stage A.1 — time zone (process TZ = ${process.env.TZ || "unset"})`);

// 9 AM America/Chicago in SUMMER = CDT (UTC-5) → 14:00 UTC, regardless of the device zone.
ok(zonedWallClockToUtc(2027, 7, 1, 9, 0, "America/Chicago") === Date.UTC(2027, 6, 1, 14, 0), "9am Chicago (CDT) → 14:00 UTC");
// 9 AM America/Chicago in WINTER = CST (UTC-6) → 15:00 UTC.
ok(zonedWallClockToUtc(2027, 1, 15, 9, 0, "America/Chicago") === Date.UTC(2027, 0, 15, 15, 0), "9am Chicago (CST) → 15:00 UTC");
// Same wall clock, different zone — New York 9am (EST, UTC-5) in winter → 14:00 UTC.
ok(zonedWallClockToUtc(2027, 1, 15, 9, 0, "America/New_York") === Date.UTC(2027, 0, 15, 14, 0), "9am New York (EST) → 14:00 UTC");

// DST transition days handled explicitly: 9am after spring-forward (CDT) and after fall-back (CST).
ok(zonedWallClockToUtc(2027, 3, 14, 9, 0, "America/Chicago") === Date.UTC(2027, 2, 14, 14, 0), "9am on spring-forward day → CDT (14:00 UTC)");
ok(zonedWallClockToUtc(2027, 11, 7, 9, 0, "America/Chicago") === Date.UTC(2027, 10, 7, 15, 0), "9am on fall-back day → CST (15:00 UTC)");

// Display + input round-trip stay in the EVENT zone (independent of device zone).
const utc = zonedWallClockToUtc(2027, 7, 1, 9, 0, "America/Chicago");
ok(toDatetimeLocalInTz(utc, "America/Chicago") === "2027-07-01T09:00", "editor shows 09:00 in the event zone");
ok(/\b2027\b/.test(formatInTz(utc, "America/Chicago")), "display includes the year");
ok(/9:00/.test(formatInTz(utc, "America/Chicago")) || /09:00/.test(formatInTz(utc, "America/Chicago")), "display shows 9:00 in the event zone");
// The same instant shown in a DIFFERENT device zone is a different wall clock (proves it's stored as an instant).
ok(toDatetimeLocalInTz(utc, "America/New_York") === "2027-07-01T10:00", "same instant is 10:00 Eastern (instant preserved)");
// Round trip: parse the editor value back in the same zone → same instant.
ok(datetimeLocalToUtc("2027-07-01T09:00", "America/Chicago") === utc, "datetime-local round-trips to the same instant");

// tz validation
ok(validTz("America/Chicago") === true, "valid IANA zone accepted");
ok(validTz("Not/AZone") === false && validTz("") === false, "invalid/empty zone rejected");

// DST wall-clock existence: the spring-forward GAP time does not exist; a normal time does; the
// fall-back AMBIGUOUS time exists and resolves deterministically.
ok(wallClockExists("2027-07-01T09:00", "America/Chicago") === true, "a normal wall-clock exists");
ok(wallClockExists("2027-03-14T02:30", "America/Chicago") === false, "the spring-forward gap time (02:30) is rejected as nonexistent");
ok(wallClockExists("2027-11-07T01:30", "America/Chicago") === true, "the fall-back ambiguous time is accepted (deterministic)");
// deterministic: the ambiguous time round-trips to a single instant
const amb = datetimeLocalToUtc("2027-11-07T01:30", "America/Chicago");
ok(toDatetimeLocalInTz(amb, "America/Chicago") === "2027-11-07T01:30", "ambiguous fall-back time maps to one deterministic instant");

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
