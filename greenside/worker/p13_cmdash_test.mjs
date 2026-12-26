// P13 (workstreams G and L) — pure rules: which address is personal golf and which is Course Management, and what the
// Course Management dashboard may say (0 is never shown for "not known"; pace only from enough play; sharing counted
// only among groups whose location the club may see; upcoming events of all four formats in one order).
//   npx esbuild worker/_p13nav_entry.ts --bundle --format=esm --outfile=p13nav_bundle.mjs && node worker/p13_cmdash_test.mjs
import { cmOrgOf, cmBackOf, eventHash, isCmAddress, navIdOf, courseNow, comingUp, nextOf, whenText, toDo, localDay } from "../p13nav_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)}`);
console.log("P13: addresses and dashboard figures");
// ---- addresses
for (const [k, id] of [["tournament", "tournaments"], ["league", "leagues"], ["cup", "cup"]]) {
  const g = eventHash(k, "AB12"), m = eventHash(k, "AB12", "org_1-x");
  ok(cmOrgOf(g) === "" && cmBackOf(g) === null && navIdOf(g) === id && !isCmAddress(g), `${k}: the plain address is personal golf (${g})`);
  ok(cmOrgOf(m) === "org_1-x" && navIdOf(m) === null && isCmAddress(m), `${k}: with the club it is Course Management (${m})`);
}
eq([cmBackOf("#/t/A1?cm=o"), cmBackOf("#/leagues/A1?cm=o"), cmBackOf("#/cup/A1?cm=o"), cmBackOf("#/cup-club/o"), cmBackOf("#/tournaments/new/o")], ["#/org/tournaments", "#/org/leagues", "#/org/cups", "#/org/cups", "#/org/tournaments"], "Back goes to the event's own section");
ok(cmOrgOf("#/tournaments/new/private") === "" && navIdOf("#/tournaments/new/private") === "tournaments", "a private tournament is personal golf");
ok(cmOrgOf("#/tournaments/new/org1") === "org1" && navIdOf("#/cup-club/org1") === null, "creating a club event is Course Management");
for (const h of ["#/tournaments", "#/leagues", "#/cup", "#/tournaments?cm=o", "#/r/AB12?cm=o", "#/leagues/claim/AB12/key?cm=o", "#/t/AB12?cm=", "#/t/AB12?cm=<x>", "#/cup/AB12?invite=abcdef12", "", null]) ok(cmOrgOf(h) === "", `not Course Management: ${h}`);
ok(cmOrgOf("#/cup/AB12?cm=o&match=m1") === "o" && cmOrgOf("#/cup/AB12?match=m1&cm=o") === "o", "a match link keeps the club");
ok(isCmAddress("#/org") && isCmAddress("#/org/live") && !isCmAddress("#/orgs"), "Course Management's own screens");
// ---- on the course now
const C = (o = {}) => ({ groups: 0, golfers: 0, events: 0, bySource: {}, ...o });
const none = courseNow(null, [], [], 255); eq([none.groups, none.golfers, none.sharing, none.paceMin], [null, null, null, null], "no answer from the board: nothing is claimed");
const zero = courseNow({ counts: C() }, [], [], 255); eq([zero.groups, zero.golfers, zero.sharing, zero.paceMin, zero.running], [0, 0, null, null, []], "an answer with nobody out: real zeros");
const P = (key, status, progress, elapsedMin, expectedMin) => ({ key, status, progress, elapsedMin, expectedMin });
const G = (key, sharingCount, paceOnly = false) => ({ key, sharingCount, paceOnly });
const f = courseNow({ counts: C({ groups: 4, golfers: 9, bySource: { everyday: { groups: 1 }, outing: { groups: 3 }, league: { groups: 0 } } }) },
  [G("a", 1), G("b", 0), G("c", 2), G("d", 3), G("e", 0, true), G("f", 1)], [P("a", "onpace", 5, 70, 70), P("b", "behind", 6, 110, 88), P("c", "unknown", 4, null, null), P("d", "done", 18, 300, 255), P("e", "onpace", 2, 30, 28), P("f", "notstarted", 0, null, null)], 255);
eq(f.sharing, { n: 2, of: 3 }, "sharing: finished and not-started groups, and rounds shared for pace only, are not counted");
eq([f.paceMin, f.paceGroups], [Math.round((255 + 255 * 110 / 88) / 2), 2], "average pace: groups past three holes with a real start");
eq(f.running, [{ src: "outing", groups: 3 }, { src: "everyday", groups: 1 }], "formats out now, busiest first, none with zero");
eq(courseNow({ counts: C({ groups: 1 }) }, [G("a", 0)], [P("a", "onpace", 9, 130, 128)], 255).paceMin, null, "one group is not an average");
eq(courseNow({ counts: C({ groups: 1 }) }, [G("e", 0, true)], [P("e", "onpace", 9, 130, 128)], 255).sharing, null, "only pace-shared rounds out: location is not known, never 'nobody shares'");
// ---- coming up
const now = new Date(2026, 5, 10, 13, 0).getTime(), D = 86400000, day = (n) => localDay(now + n * D);
const evs = [{ type: "outing", code: "O1", name: "Charity Day", startsAt: now + 5 * D }, { type: "tournament", code: "T1", name: "Medal", startsAt: now + 2 * D }, { type: "outing", code: "O0", name: "Last week", startsAt: now - 7 * D }, { type: "outing", code: "O2", name: "This morning", startsAt: now - 4 * 3600000 }, { type: "outing", code: "O3", name: "No date" }, { type: "league", code: "L1", name: "dup" }];
const comps = [{ type: "league", code: "L1", name: "Tuesday Nine", summary: { seasons: 1, members: 8, events: 4, next: { date: day(3), name: "Week 5" } } }, { type: "league", code: "L2", name: "Over", summary: { seasons: 1, members: 8, events: 4, next: null } }, { type: "cup", code: "C1", name: "Member Guest", summary: { phase: "ready" } }, { type: "cup", code: "C2", name: "Played", summary: { phase: "final" } }, { type: "league", code: "L3", name: "New", summary: { seasons: 0, members: 0, events: 0, next: null } }, { type: "cup", code: "C3", name: "Juniors", summary: { phase: "setup" } }, { type: "league", code: "L4", name: "Unread", summary: null }];
const up = comingUp(evs, comps, now); eq(up.map((x) => x.code), ["O2", "T1", "L1", "O1", "C1"], "all four formats, soonest first; the past and the undated are left out; a Cup ready to play comes last without a date");
ok(up.every((x) => x.type !== "cup" || (x.at === null && x.day === null)), "a Cup is never given a date");
eq([nextOf(up, "outing")?.code, nextOf(up, "league")?.code, nextOf(up, "cup")], ["O2", "L1", null], "the next date for each format's card");
ok(/^Today, /.test(whenText(up[0], now)) && !/Today/.test(whenText(up[1], now)) && whenText(up[4], now) === "", `dates read simply (${up.map((x) => whenText(x, now)).join(" | ")})`);
ok(/8:00/.test(whenText({ at: Date.UTC(2026, 5, 20, 13, 0), day: null, tz: "America/Chicago" }, now)), "a tee time is shown in the event's own time zone");
ok(whenText({ at: now, day: null, tz: "Not/AZone" }, now).length > 0, "a bad zone never breaks the list");
eq(comingUp([], [], now), [], "nothing scheduled");
// ---- what needs a person
eq(toDo(2, comps, true).map((x) => x.key), ["pace", "leagueL3", "cupC3"], "groups behind first, then events that cannot be played yet; an unread one is not accused");
eq(toDo(0, comps, false), [], "someone who cannot run events is not told to set them up");
ok(toDo(1, [], true)[0].text === "1 group needs attention", "one group");
console.log(`P13 addresses and dashboard figures: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
