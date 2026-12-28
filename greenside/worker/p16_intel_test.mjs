// Package 16 — Course Intelligence.
//   U  the calculations (pure): eligibility, layouts kept apart, the golfer's own tee, denominators, minimum samples
//   R  the real worker: a club's outings and final league weeks; a round shared for pace never gives a score; roles and
//      other clubs; nothing that names or singles out a golfer
import * as I from "../p16_bundle.mjs";
import { kit, holes } from "./p13_kit.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DAY = 86400000, NOW = Date.UTC(2026, 6, 15, 18), C18 = holes(18), PAR = C18.reduce((t, h) => t + h.par, 0);
/** One event round: golfers = [name, strokes over par on every hole, extra]. */
const rnd = (code, golfers, o = {}) => {
  const course = o.course || C18, st = { course, courseId: o.id === undefined ? "c_lake01" : o.id, courseName: o.name || "Lakeside", teeName: "White", players: [], scores: {}, stats: {}, ...(o.state || {}) };
  golfers.forEach(([name, over, x = {}], i) => { const id = "p" + i; st.players.push({ id, name, hcp: x.hcp ?? 12, group: "1", ...(x.p || {}) });
    st.scores[id] = Object.fromEntries(course.slice(0, x.thru ?? course.length).map((h, k) => [h.num, h.par + (typeof over === "function" ? over(h, k) : over)])); if (x.stats) st.stats[id] = Object.fromEntries(course.map((h, k) => [h.num, x.stats(h, k)])); });
  return { code, name: o.title || code, src: o.src || "outing", startsAt: o.at ?? NOW - 3 * DAY, state: st, progress: {}, ...(o.r || {}) };
};
const five = [["Ann", 1], ["Bo", 1], ["Cy", 0], ["Di", 2], ["Ed", 1]];
const run = (rounds, q = {}, weeks = [], canon = {}) => I.buildCourseIntel({ rounds, weeks, canon, pace: I.DEFAULT_PACE, now: NOW }, { from: NOW - 90 * DAY, to: NOW, ...q });

// ---- U
{ const r = run([rnd("AAAA", five)]), s = r.summary;
  ok(s.cards === 5 && s.golfers === 5 && s.complete === 5 && s.holes === 90, `U1 five cards, 90 holes (${s.cards}/${s.golfers}/${s.holes})`);
  ok(s.avgToPar.value === 18 && s.avgGross.value === PAR + 18 && s.perHole.value === 1, `U1 average +18, one over a hole (${s.avgToPar.value} ${s.avgGross.value} ${s.perHole.value})`);
  ok(s.fairways.n === 0 && s.fairways.value === null && s.putts.value === null && s.greens.value === null, "U1 fairways, greens and putts nobody recorded: no figure, not 0%"); }
{ const r = run([rnd("AAAA", five.slice(0, 4))]); ok(r.summary.cards === 4 && r.summary.avgToPar.value === null && r.summary.avgToPar.n === 4 && r.holes.every((h) => h.avg === null && h.dist === null) && !r.hardest.length, "U2 four cards: how many there are, and no figure"); }
{ const r = run([rnd("AAAA", [["Ann", 1], ["Bo", 0]]), rnd("BBBB", [["Ann", 1], ["Bo", 0]]), rnd("CCCC", [["Ann", 1], ["Bo", 0]])]); ok(r.summary.cards === 6 && r.summary.golfers === 2 && r.summary.avgToPar.value === null && r.tees.every((t) => t.avgToPar.value === null) && r.bands.every((t) => t.avgToPar.value === null) && r.trend.every((t) => t.avgToPar.value === null), "U2 six cards by two people: withheld everywhere"); }
{ const x = { hcp: 12 }, r = run([rnd("AAAA", [["Ann", 1, x], ["Ann ", 0, x], ["Bo", 1, x], ["bo", 1, x], ["Bo", 1, x]], { r: { _ids: { p0: "a:1", p1: "a:2", p2: "a:3", p3: "a:4", p4: "a:5" } } })]); ok(r.summary.golfers === 2 && r.summary.avgToPar.value === null, "U2 the same names count as the same people, whatever they signed in with"); }
{ const shared = rnd("SHAR", five.map(([n]) => [n + "x", 5]), { src: "everyday", r: { paceOnly: true } }), cup = rnd("CUPX", five.map(([n]) => [n + "y", 5]), { src: "cup", r: { paceOnly: true, _club: true } }), lg = rnd("LGLV", five.map(([n]) => [n + "z", 5]), { src: "league", r: { paceOnly: true, _club: true } }), sim = rnd("GS2S", five.map(([n]) => [n + "s", 5]), { r: { simulated: true } });
  const only = run([shared, cup, lg, sim]), all = run([rnd("AAAA", five), shared, cup, lg, sim]);
  ok(only.summary.cards === 0 && only.summary.avgToPar.value === null && only.holes.every((h) => h.cards === 0), "U3 a shared round, a Ryder Cup, a league round in play and simulated golf give no score");
  ok(all.summary.cards === 5 && all.summary.avgToPar.value === 18 && all.events.shared === 1 && !JSON.stringify(all).includes("GS2S"), "U3 and beside the club's own event they change nothing; the shared round is counted as one"); }
{ const scr = rnd("SCRM", five, { state: { teamMode: "scramble" } }), team = rnd("TEAM", five, { state: { teamScores: { 1: { 1: 4 } } } }); const r = run([scr, team]); ok(r.summary.cards === 0 && r.events.teamBall === 2, "U4 a scramble and a team card are not a golfer's own ball"); }
{ const half = rnd("HALF", [...five, ["Flo", 9, { thru: 8 }], ["Gus", 3, { thru: 10 }]]), r = run([half]); ok(r.summary.cards === 6 && r.summary.complete === 5 && r.summary.avgToPar.value === 18 && r.holes[0].cards === 6 && r.holes[17].cards === 5, `U5 8 holes: not counted; 10 holes: counted hole by hole, never in the round average (${r.summary.cards}, ${r.summary.avgToPar.value})`);
  const live = run([rnd("LIVE", five.map(([n, o]) => [n, o, { thru: 10 }]), { at: NOW - 3 * 3600000 })]); ok(live.summary.cards === 0, "U5 cards still being played today wait until they are complete or the day is over"); }
{ const back = C18.slice(9).map((h) => ({ ...h })), r0 = [rnd("AAAA", five), rnd("BACK", five.map(([n]) => [n, 3]), { course: back }), rnd("OTHR", five.map(([n]) => [n, 4]), { id: "c_other1", name: "Hilltop" })];
  const r = run(r0); ok(r.options.layouts.length === 2 && r.options.courses.length === 2 && r.summary.cards === 5, `U6 another layout and another course are choices, never mixed in (${r.options.layouts.map((x) => x.label)}; ${r.options.courses.map((x) => x.label)})`);
  const b = run(r0, { layout: "9h:10-18" }); ok(b.chosen.layout === "9h:10-18" && b.holes.length === 9 && b.holes[0].num === 10 && b.summary.avgToPar.value === 27, "U6 the back nine alone");
  const h = run(r0, { course: "c:c_other1" }); ok(h.summary.avgToPar.value === 72 && h.options.layouts.length === 1, "U6 the other course alone"); }
{ const merged = run([rnd("AAAA", five.slice(0, 3)), rnd("BBBB", five.slice(3), { id: "c_old001" }), rnd("CCCC", [["Flo", 1]], { id: null })], {}, [], { c_old001: "c_lake01" }); ok(merged.options.courses.length === 1 && merged.summary.cards === 6, "U7 a merged duplicate and an entry without an id are the same course");
  const two = run([rnd("AAAA", five), rnd("BBBB", five, { id: "c_lake02" }), rnd("CCCC", [["Flo", 1]], { id: null })]); ok(two.options.courses.length === 3, "U7 two courses of one name: an entry without an id is not guessed onto either"); }
{ const red = C18.map((h) => ({ ...h, par: h.par === 4 && h.num === C18.find((x) => x.par === 4).num ? 5 : h.par })), r = run([rnd("AAAA", [...five.slice(0, 4), ["Flo", 0]], { state: { playerCards: { p4: { tee: "Red", category: "women", holes: red } } } })]);
  ok(r.summary.avgToPar.value === Math.round(((18 + 18 + 0 + 36 - 1) / 5) * 10) / 10 && r.tees.some((t) => t.label === "Red" && t.cards === 1 && t.avgToPar.value === null) && r.holes.some((h) => h.par === "4 / 5"), `U8 a golfer on her own tee is measured against her own par (${r.summary.avgToPar.value}, ${r.holes.map((h) => h.par).find((x) => x.includes("/"))})`); }
{ const st = (h, k) => ({ putts: 2, ...(h.par >= 4 ? { fir: k % 2 === 0 } : {}) }), some = five.map(([n, o], i) => [n, o, i < 4 ? { stats: st } : {}]); let s = run([rnd("AAAA", some)]).summary;
  ok(s.putts.n === 72 && s.putts.golfers === 4 && s.putts.value === 2 && s.greens.value !== null && s.fairways.n === 4 * C18.filter((h) => h.par >= 4).length && s.fairways.value > 0 && s.fairways.value < 1, `U9 recorded holes are the denominator: ${s.putts.n} putted holes by 4 golfers (${JSON.stringify(s.fairways)})`);
  s = run([rnd("AAAA", five.map(([n, o], i) => [n, o, i < 2 ? { stats: st } : {}]))]).summary; ok(s.putts.n === 36 && s.putts.value === null, "U9 putts recorded by two golfers only: withheld"); }
{ const hard = five.map(([n]) => [n, (h) => (h.num === 7 ? 3 : h.num === 3 ? -1 : 0)]), r = run([rnd("AAAA", hard)]); ok(r.hardest[0].num === 7 && r.easiest[0].num === 3 && r.holes[6].vsPar === 3 && r.holes[6].dist.double === 1 && r.holes[2].dist.birdie === 1 && r.attention[0].num === 7 && /100% make double/.test(r.attention[0].why.join()), "U10 hardest, easiest and the hole worth a look");
  const e = run([rnd("AAAA", five), rnd("BBBB", hard)], { event: "BBBB" }); ok(e.summary.cards === 5 && e.chosen.event === "BBBB" && e.summary.avgToPar.value === 2 && e.options.events.length === 2, "U10 one event alone");
  const h = run([rnd("AAAA", five.map(([n, o], i) => [n, o, { hcp: 4 + i * 7 }]))]); ok(h.bands.map((b) => `${b.label}:${b.cards}`).join() === "Under 10:1,10 to 18:2,19 to 28:1,29 and over:1", `U10 handicap ranges hold every card once (${h.bands.map((b) => b.label + ":" + b.cards)})`); }
{ const t = (by) => run([rnd("AAAA", five, { at: Date.UTC(2026, 6, 5, 3) }), rnd("BBBB", five, { at: Date.UTC(2026, 6, 6, 18) }), rnd("CCCC", five, { at: Date.UTC(2026, 5, 2, 18) })], { by, tz: "America/Chicago" }).trend;
  ok(t("day").map((x) => x.label).join() === "Jun 2,Jul 4,Jul 6" && t("day")[1].avgToPar.value === 18, `U11 days on the club's calendar (${t("day").map((x) => x.label)})`);
  ok(t("week").map((x) => x.label).join() === "Jun 1,Jun 29,Jul 6" && t("month").map((x) => x.key).join() === "2026-06,2026-07" && t("month")[1].cards === 10 && t("season").length === 1 && t("season")[0].label === "Jun to Aug 2026", `U11 weeks, months and seasons (${t("week").map((x) => x.label)}; ${t("season").map((x) => x.label)})`);
  ok(I.bucketOf(Date.UTC(2026, 0, 10, 18), "season").label === "Dec to Feb 2026" && I.bucketOf(Date.UTC(2025, 11, 10, 18), "season").key === "2025-12", "U11 winter runs over the new year"); }
{ const wk = (cards, o = {}) => ({ league: "LG1", name: "League · Week 1", event: "LG1:w1", at: NOW - 5 * DAY, field: 8, courseId: "c_lake01", courseName: "Lakeside", cards, ...o }), card = (ref, nm, over) => ({ ref, who: "", nm, tee: "White", hcp: 9, nums: C18.map((h) => h.num), pars: C18.map((h) => h.par), scores: C18.map((h) => h.par + over) });
  const r = run([rnd("AAAA", five)], {}, [wk([card("AAAA:p0", "Ann", 1), card("LGR1:x", "Flo", 1), card("LGR1:y", "Gus", 1)])]);
  ok(r.summary.cards === 7 && r.events.byType.length === 2 && r.events.entered === 13 && r.events.played === 8, `U12 a league week adds its cards, and a card already in an outing is counted once (${r.summary.cards}; ${r.events.entered}/${r.events.played})`);
  ok(run([rnd("AAAA", five)], { src: "league" }, [wk([card("LGR1:x", "Flo", 1)])]).summary.cards === 1, "U12 by format"); }
{ const t1 = rnd("TOUR", five, { src: "tournament", title: "Medal" }), t2 = rnd("TOURR2", five.slice(0, 4), { src: "tournament", title: "Medal · Round 2", state: { tourParent: "TOUR" } }), e = run([t2, t1]).events; ok(e.total === 1 && e.list[0].name === "Medal" && e.list[0].rounds === 2 && e.entered === 5, `U13 a two-round tournament is one event with one field (${JSON.stringify(e.list)})`); }
ok(run([]).options.courses.length === 0 && run([]).holes.length === 0 && run([]).summary.avgToPar.value === null, "U14 nothing yet: empty, no error");

// ---- R
const k = await kit(), T = Date.now();
const [OWN, VIEW, GOLF, LEE, OUT] = await Promise.all([["ownr", "Olive Owner"], ["view", "Vera Viewer"], ["glfr", "Gale Golfer"], ["leea", "Lee Leaguer"], ["outs", "Otto Outsider"]].map(([u, n]) => k.signup(u + "p16", n)));
const org = (await k.post("/api/org/create", OWN, { name: "Lakeside GC" })).orgId, other = (await k.post("/api/org/create", OUT, { name: "Hilltop GC" })).orgId;
{ const i = await k.post(`/api/org/${org}/invite`, OWN, { role: "viewer" }); await k.post(`/api/org/${org}/accept`, VIEW, { code: i.code }); }
await k.post(`/api/org/${org}/pace-settings`, OWN, { acceptShared: true });
const LOC = { lat: 43.2, lng: -89.1, courseName: "Lakeside", course: C18 }, CARD = { reason: "test scorecard" };
const score = async (code, pid, name, over, n = 18) => { const s = await k.ws(`/api/round/${code}/connect`); s.send({ type: "addPlayer", id: pid, name, hcp: 9, group: "1" }); const ses = await s.until((m) => m.type === "session" && m.pid === pid); s.send({ type: "identify", pid, sk: ses.sk, rid: 1 }); await s.until((m) => m.type === "identified");
  for (let h = 1; h <= n; h++) s.send({ type: "op", op: { opId: `${pid}-${h}`, kind: "score", player: pid, hole: h, value: C18[h - 1].par + over, seq: h, basis: 0 } }); await s.until((m) => m.type === "opAck" && m.opId === `${pid}-${n}`); s.close(); };
const intel = (a = OWN, q = "", o = org) => k.get(`/api/org/${o}/intel?days=30${q}`, a);
const oc = (await k.post(`/api/org/${org}/outing`, OWN, { name: "Member Guest", teamMode: "bestball", customCard: CARD, ...LOC, players: [] })).code; await k.post(`/api/org/${org}/outing/${oc}/schedule`, OWN, { startsAt: T - 5 * 3600000, tz: "America/Chicago" });
await Promise.all([["o1", "Ona", 1], ["o2", "Pip", 1], ["o3", "Quin", 1], ["o4", "Ray", 1]].map(([p, n, o]) => score(oc, p, n + " Outing", o)));
const ev = await k.post("/api/round", GOLF, { name: "Morning four", ...LOC, players: [] }); await Promise.all(["Zara", "Yuri", "Xena", "Will", "Vic"].map((n, i) => score(ev.code, "e" + i, n + " Everyday", 4)));
{ const r = await intel(); ok(r.s === 200 && r.intel.summary.cards === 4 && r.intel.summary.avgToPar.value === null, `R1 four cards in the club's outing: withheld (${r.s} ${r.intel?.summary.cards})`); ok(r.intel.events.shared === 0 && !/Everyday|Morning/.test(r._text), "R1 a private round at this course is not known to the club"); }
await k.post(`/api/round/${ev.code}/pace-share`, GOLF, { orgId: org, token: ev.adminToken });
{ const r = await intel(); ok(r.intel.events.shared === 1 && r.intel.summary.cards === 4 && r.intel.summary.avgToPar.value === null && r.intel.holes.every((h) => h.cards <= 4), "R2 shared for pace: counted as a shared round, its five cards never reach the averages");
  const p = await k.get(`/api/org/${org}/reports?days=30`, OWN); ok(p.s === 200 && p.report.events.some((e) => e.src === "everyday") && p.scoring.facilities.every((f) => f.cards === 4) && !p.scoring.facilities.some((f) => f.bySource?.everyday), `R2 nor the pace report's scoring (it used to: ${p.scoring.facilities.map((f) => f.cards)})`);
  ok(!/Zara|Yuri|Xena|Will|Vic|Morning four/.test(r._text + JSON.stringify(p.scoring)) && !r._text.includes(ev.code), "R2 no name and no round code"); }
await score(oc, "o5", "Sue Outing", 1);
{ const r = await intel(VIEW), s = r.intel.summary; ok(r.s === 200 && s.cards === 5 && s.avgToPar.value === 18 && r.intel.holes.length === 18 && r.intel.holes[0].vsPar === 1 && r.intel.events.list[0].name === "Member Guest" && r.intel.events.entered === 5, `R3 the fifth card: the averages appear, for any staff role (${JSON.stringify(s.avgToPar)})`);
  ok(!/Ona|Pip|Quin|Ray |Sue|"p\d"|a:|"lat"|"lng"/.test(JSON.stringify(r.intel)), "R3 totals only: no name, identity or location in the answer");
  ok((await intel(OUT)).s === 403 && (await intel(null)).s === 401 && (await intel(OUT, "", other)).intel.summary.cards === 0, "R3 another club's staff and a signed-out visitor are refused; the other club sees nothing of this one"); }
// a league of the club: only once the week is final
const day = (n) => new Date(T + n * DAY).toISOString().slice(0, 10), lg = await k.post(`/api/org/${org}/league`, OWN, { name: "Tuesday League", tz: "UTC" }), LH = { "x-league-admin": lg.adminSecret, "x-league-client": "2" }, adm = (op, b) => k.post(`/api/league/${lg.code}/admin`, OWN, { op, ...b }, LH);
const sid = (await adm("season.save", { season: { name: "2026", start: day(-30), end: day(60), format: "net", points: [10, 8], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } })).seasons?.[0]?.id;
const wk = (await adm("event.save", { event: { seasonId: sid, date: day(0), holes: 18, name: "Week 4", course: { id: null, name: "Lakeside", where: "WI", teeName: "White", layout: "18", holeNums: C18.map((h) => h.num), pars: C18.map((h) => h.par), si: C18.map((h) => h.si), yards: C18.map((h) => h.yards), rating: 70, slope: 120 } } })).events?.[0];
const lj = await k.post(`/api/league/${lg.code}/join`, LEE, { name: "Lee Leaguer", hcp: 10 }), MT = { "x-league-token": lj.memberToken, "x-league-client": "2" }, st = await k.post(`/api/league/${lg.code}/start`, LEE, { eventId: wk?.id }, MT);
{ const s = await k.ws(`/api/round/${st.roundCode}/connect`); s.send({ type: "identify", pid: st.playerId, sk: st.sk, rid: 1 }); await s.until((m) => m.type === "identified"); for (let h = 1; h <= 18; h++) s.send({ type: "op", op: { opId: `l-${h}`, kind: "score", player: st.playerId, hole: h, value: C18[h - 1].par + 2, seq: h, basis: 0 } }); await s.until((m) => m.type === "opAck" && m.opId === "l-18"); s.close(); }
const cards = () => intel(OWN).then((r) => r.intel.summary.cards);
const sub = await k.post(`/api/league/${lg.code}/submit`, LEE, { eventId: wk.id, roundCode: st.roundCode, playerId: st.playerId, sk: st.sk }, MT);
ok(sub.ok && (await cards()) === 5, `R4 a league card in a week still open is not used (${sub.s} ${sub.error || ""} ${sub.message || ""})`);
const wkNow = async () => ((await k.get(`/api/league/${lg.code}/state`, OWN, LH)).events || []).find((e) => e.id === wk.id) || {};
{ const e = await wkNow(); for (const m of Object.keys(e.pending || {})) await adm("result.confirm", { eventId: wk.id, memberId: m, ifRev: (await wkNow()).rev }); } // the club confirms the card
const fin = await adm("event.finalize", { eventId: wk.id, ifRev: (await wkNow()).rev }); { const r = await intel(); ok(fin.ok && r.intel.summary.cards === 6 && r.intel.summary.avgToPar.value === 21 && r.intel.events.byType.some((x) => x.key === "league") && !/Leaguer/.test(r._text) && !r._text.includes(st.roundCode), `R4 once the week is final its card counts (${fin.s} ${fin.error || ""}; ${r.intel.summary.cards}, ${r.intel.summary.avgToPar.value})`);
  ok((await intel(OWN, "&src=league")).intel.summary.avgToPar.value === null, "R4 the league alone has one card: withheld"); }
{ const before = await k.get(`/api/org/${org}/intel?from=${day(-20)}&to=${day(-10)}`, OWN); ok(before.intel.summary.cards === 0 && before.intel.events.total === 0, "R5 other dates: nothing"); const h = await k.get(`/api/org/${org}/intel?from=junk&days=99999&by=x&course=%3Cscript%3E`, OWN); ok(h.s === 200 && h.to - h.from <= 401 * DAY && !h._text.includes("script"), "R5 nonsense in the address: bounded, never repeated back"); }
await k.stop(); console.log(`P16 course intelligence: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
