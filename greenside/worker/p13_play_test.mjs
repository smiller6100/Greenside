// Package 13 (K) — planned rounds.
//   A. propose with undecided details; what each viewer sees      B. replies: account, guest, listed name, change of mind
//   C. changes mark earlier replies; suggestions; cancelling      D. one round however often it is started
//   E. calendar file and links                                    F. forecast only when the source covers the day
//   G. the same group again; friends; index; expiry               H. words (pure)
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs &&
//   npx esbuild src/lib/playPlan.ts --bundle --format=esm --outfile=playplan_bundle.mjs && node worker/p13_play_test.mjs
import { kit, holes } from "./p13_kit.mjs";
import { nwsFake, isNws } from "./fixtures/nws_fake.mjs";
import { inviteText, whenText, titleOf, icsFor, googleCalendarUrl, validDate, validTime } from "../playplan_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("P13-K: planned rounds");
let wx = 0;
const asked = [];
const K = await kit({ outbound: (req) => { const h = new URL(req.url).hostname; asked.push(h); if (!isNws(req.url)) return new Response("no network in test", { status: 599 }); if (/hourly$/.test(req.url)) wx++;
  return nwsFake(req.url, { temp: (h2) => 50 + h2, rain: (h2) => h2, wind: () => "5 to 8 mph" }); } });
const { get, post } = K; const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ANA = await K.signup("ana_golf", "Ana Ruiz"), BEN = await K.signup("ben_golf", "Ben Ross"), EVE = await K.signup("eve_golf", "Eve Stone");
await K.befriend(BEN, ANA);
const G1 = { "x-play-guest": "g".repeat(24) }, G2 = { "x-play-guest": "h".repeat(24) };
const PINE = { id: "c_pine", name: "Pine Hollow", where: "Testville", lat: 43.1, lng: -88.1 };
const see = (id, a, h) => get("/api/play/" + id, a, h), rep = (id, a, b, h) => post(`/api/play/${id}/reply`, a, b, h), edit = (id, a, b) => post(`/api/play/${id}/edit`, a, b);
const who = (p, n) => p.people.find((x) => x.name === n);

// ---- A ----
ok((await post("/api/play", null, { holes: 18 })).s === 401, "A: proposing a round needs an account");
const c = await post("/api/play", ANA, { holes: 18, people: [{ friend: BEN.id }, { name: "Cal" }, { friend: EVE.id, name: "Eve Stone" }] });
const ID = c.plan?.id;
ok(c.ok && /^[A-Z0-9]{10}$/.test(ID) && c.plan.date === null && c.plan.course === null && c.plan.title === "Golf", `A: a plan with nothing decided yet (${c._text.slice(0, 160)})`);
ok(c.friends.length === 1 && c.friends[0] === BEN.id, "A: only an accepted friend is attached; a stranger's id is just a name");
ok(who(c.plan, "Ana Ruiz").reply === "in" && who(c.plan, "Ben Ross").reply === null && who(c.plan, "Cal").open === true, "A: the organizer is in; the others have not answered");
{ const s = await see(ID, null); ok(s.ok && s.plan.organizer === false && s.plan.me === null && ![ANA.id, BEN.id, EVE.id, "acct", '"gk"', "adminToken"].some((x) => s._text.includes(x)), "A: a guest with the link sees names and replies, no account ids or keys");
  ok((await see("ABCDEFGHJK", null)).s === 404, "A: an unknown plan is not found"); }

// ---- B ----
{ const r = await rep(ID, BEN, { reply: "in" }); ok(r.ok && r.plan.me === who(r.plan, "Ben Ross").pid && r.plan.people.length === 4, "B: Ben, signed in, answers for himself, not as a second Ben");
  const g = await rep(ID, null, { reply: "maybe", name: "cal" }, G1); ok(g.ok && who(g.plan, "Cal").reply === "maybe" && g.plan.people.length === 4, "B: a guest answers under the name the organizer listed");
  const g2 = await rep(ID, null, { reply: "in" }, G1); ok(who(g2.plan, "Cal").reply === "in" && g2.plan.people.length === 4, "B: the same phone changes its answer, no second Cal");
  const h = await rep(ID, null, { reply: "in", name: "Cal" }, G2); ok(h.plan.people.length === 5 && who(g2.plan, "Cal").pid !== h.plan.me, "B: another phone cannot take over Cal's answer");
  ok((await rep(ID, null, { reply: "in" }, { "x-play-guest": "i".repeat(24) })).error === "name", "B: a new guest gives a name");
  ok((await rep(ID, null, { reply: "in", name: "No Key" })).s === 400, "B: a reply without account or phone key is refused");
  ok((await rep(ID, BEN, { reply: "yes" })).s === 400, "B: only the three answers exist");
  const out = await rep(ID, BEN, { reply: "out" }); ok(who(out.plan, "Ben Ross").reply === "out", "B: Ben can change to can't make it"); await rep(ID, BEN, { reply: "in" });
  const again = await rep(ID, EVE, { reply: "maybe" }, G2); ok(again.ok, "B: a guest who signs in later keeps one entry"); ok(again.plan.people.length === 5, `B: no duplicate after signing in (${again.plan.people.length})`); }

// ---- C ----
ok((await edit(ID, BEN, { time: "09:00" })).s === 403 && (await edit(ID, null, { time: "09:00" })).s === 403, "C: only the organizer changes the plan");
{ const r = await rep(ID, BEN, { reply: "maybe", sug: { date: day(5), time: "10:30", course: { name: "Oak Ridge" } } });
  ok(who(r.plan, "Ben Ross").sug.time === "10:30" && r.plan.time === null, "C: a suggestion is shown, and changes nothing by itself");
  const e = await edit(ID, ANA, { course: PINE, date: day(5), time: "08:30" });
  ok(e.ok && e.plan.rev === 1 && who(e.plan, "Ben Ross").old === true && !who(e.plan, "Ana Ruiz").old && !who(e.plan, "Ben Ross").sug, "C: after a change earlier answers are marked as from before it");
  ok(e.plan.exp > Date.parse(day(6)) , "C: the link works until after the round");
  await rep(ID, BEN, { reply: "in" }); const f = await edit(ID, ANA, { final: true, booked: true }); ok(f.plan.final && f.plan.booked && f.plan.rev === 1 && !who(f.plan, "Ben Ross").old, "C: finalizing and marking the time as booked keeps the answers");
  const m = await edit(ID, ANA, { time: "08:40" }); ok(m.plan.booked === false && m.plan.final === false, "C: moving the time drops 'booked' and 'final': they belonged to the old time"); await edit(ID, ANA, { time: "08:30" });
  ok((await edit(ID, ANA, { date: "2027-02-31", time: "25:00" })).plan.date === null, "C: an impossible date is not stored"); await edit(ID, ANA, { date: day(5), time: "08:30" }); await rep(ID, BEN, { reply: "in" }); }
{ const p = (await see(ID, ANA)).plan; const r = await post(`/api/play/${ID}/people`, ANA, { remove: p.people.find((x) => x.name === "Eve Stone" && x.open)?.pid, add: [{ name: "Dee" }] }); ok(r.ok && who(r.plan, "Dee"), "C: the organizer adds and removes people");
  const me = await post(`/api/play/${ID}/people`, ANA, { remove: p.me }); ok(who(me.plan, "Ana Ruiz"), "C: the organizer cannot remove themselves"); }

// ---- D ----
const cfg = { playId: ID, name: "Pine Hollow · Casual", courseName: "Pine Hollow", players: [{ id: "p1", name: "Ana Ruiz", hcp: 9 }, { id: "p2", name: "Ben Ross", hcp: 0 }], course: holes() };
ok((await post("/api/round", BEN, cfg)).s === 403 && (await post("/api/round", null, cfg)).s === 403, "D: only the organizer starts the round");
{ const rs = await Promise.all([1, 2, 3, 4].map(() => post("/api/round", ANA, cfg))); const codes = new Set(rs.map((r) => r.code));
  ok(codes.size === 1 && rs.every((r) => r.code && r.adminToken === rs[0].adminToken), `D: four taps at once make one round (${[...codes]})`);
  const later = await post("/api/round", ANA, { ...cfg, players: [] }); ok(later.code === rs[0].code && later.existed === true, "D: starting again later opens the same round");
  const st = await get("/api/round/" + rs[0].code); ok(st.players?.length === 2 && !/pl:|lgTag|playId/.test(st._text), "D: with its golfers, and no trace of the reservation in its public state");
  ok((await see(ID, ANA)).plan.code === rs[0].code && (await see(ID, BEN)).plan.code === rs[0].code, "D: golfers who are in get the way into the round");
  await rep(ID, BEN, { reply: "maybe" }); ok(!("code" in (await see(ID, BEN)).plan), "D: a maybe does not open scoring"); await rep(ID, BEN, { reply: "in" });
  const s = (await see(ID, null)).plan; ok(s.started === true && !("code" in s), "D: someone who only holds the link does not get the scoring code");
  await rep(ID, BEN, { reply: "out" }); ok(!("code" in (await see(ID, BEN)).plan), "D: nor does someone who can't make it"); await rep(ID, BEN, { reply: "in" });
  const corr = await post(`/api/round/${rs[0].code}/card-correction`, ANA, { probe: true }); ok(corr.reason !== "competition" && corr.error !== "competition", `D: it is an ordinary everyday round for the course-correction tool (${corr._text.slice(0, 90)})`); }

// ---- E ----
{ const i = await get(`/api/play/${ID}?format=ics`); const t = i._text;
  ok(i._h.get("content-type").startsWith("text/calendar") && /attachment; filename="golf-/.test(i._h.get("content-disposition")), "E: a calendar file is downloaded");
  ok(t.includes(`UID:play-${ID}@gs2\r\n`) && t.includes(`DTSTART:${day(5).replace(/-/g, "")}T083000\r\n`) && /DTEND:\d{8}T130000\r\n/.test(t) && /SEQUENCE:[1-9]/.test(t) && t.includes("BEGIN:VALARM"), "E: the course's own wall-clock time, 4 h 30 for 18 holes, with a reminder and a rising sequence");
  ok(/No tee time has been booked/.test(t.replace(/\r\n /g, "")) && t.includes("STATUS:TENTATIVE") && t.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75), "E: it says no tee time is booked, and every line is within the format's length");
  const u = await post("/api/play", ANA, { holes: 9 }); ok((await get(`/api/play/${u.plan.id}?format=ics`)).s === 409, "E: no date, no calendar file"); }

// ---- P. privacy, cancelling, forwarded links, removed golfers, a shared phone ----
{ const G = (c2) => ({ "x-play-guest": c2.repeat(24) }), mk = async (b) => (await post("/api/play", ANA, { holes: 18, course: PINE, date: day(4), time: "09:00", ...b })).plan, names = (r) => r.plan.people.map((x) => x.name).join();
  const p = await mk({ people: [{ friend: BEN.id }, { name: "Ben Adams" }, { name: "Cal Stone" }] });
  const g = await see(p.id, null); ok(names(g) === "Ana,Ben R.,Ben A.,Cal" && g.plan.by === "Ana" && !/Ruiz|Ross|Adams|Stone/.test(g._text), `P: a link shows first names, with an initial only where two are the same (${names(g)})`);
  const o = await see(p.id, ANA); ok(names(o) === "Ana Ruiz,Ben Ross,Ben Adams,Cal Stone", "P: the organizer sees the names as they wrote them"); const own = await see(p.id, BEN); ok(names(own) === "Ana,Ben Ross,Ben A.,Cal", `P: a golfer reads their own name whole and the others short (${names(own)})`);
  const cal = p.people.find((x) => x.name === "Cal Stone").pid, r1 = await rep(p.id, null, { reply: "in", pid: cal }, G("c")); ok(r1.ok && r1.plan.people.length === 4 && r1.plan.me === cal, "P: a guest picks their name and answers, with no account");
  // two people on one phone
  const s1 = await rep(p.id, EVE, { reply: "in" }, G("d")); ok(s1.ok && s1.plan.people.length === 5, "P: Eve answers, signed in"); const s2 = await see(p.id, BEN, G("d")); ok(s2.plan.people.find((x) => x.pid === s2.plan.me)?.name === "Ben Ross", "P: Ben signs in on the same phone and is Ben"); const s3 = await see(p.id, null, G("d")); ok(s3.plan.me === null, "P: signed out on that phone, nobody is taken for Eve");
  const g3 = await rep(p.id, null, { reply: "maybe", name: "Fay" }, G("e")), g4 = await rep(p.id, EVE, { reply: "in" }, G("e")); ok(g4.plan.people.length === 6 && g4.plan.people.find((x) => x.pid === g3.plan.me)?.name === "Fay" && g4.plan.me !== g3.plan.me, "P: signing in does not turn a guest's answer on that phone into the account's");
  // taken off the plan
  const off = await post(`/api/play/${p.id}/people`, ANA, { remove: s1.plan.me }); ok(off.ok && off.plan.people.length === 5, "P: the organizer takes Eve off"); ok((await see(p.id, EVE)).s === 404 && (await rep(p.id, EVE, { reply: "in" })).error === "gone" && !(await get("/api/play", EVE)).plans.some((x) => x.id === p.id), "P: the same link does not let her back in, and it leaves her list");
  await post(`/api/play/${p.id}/people`, ANA, { remove: cal }); ok((await see(p.id, null, G("c"))).s === 404 && (await rep(p.id, null, { reply: "in", name: "Cal" }, G("c"))).error === "gone", "P: nor a guest, from the phone that answered");
  // the plan changes, then begins
  const rd = await post("/api/round", ANA, { ...cfg, playId: p.id }); await rep(p.id, BEN, { reply: "in" }); ok((await see(p.id, BEN)).plan.code === rd.code, "P: Ben is in and gets the round"); await edit(p.id, ANA, { time: "10:00" }); const old = (await see(p.id, BEN)).plan; ok(!("code" in old) && old.people.find((x) => x.pid === old.me).old === true, "P: after a change his earlier yes no longer opens scoring"); await rep(p.id, BEN, { reply: "in" }); ok((await see(p.id, BEN)).plan.code === rd.code, "P: saying it again does");
  const fw = await rep(p.id, null, { reply: "in", name: "Gus" }, G("f")); ok(fw.ok && fw.plan.late === true && !("code" in fw.plan) && !fw._text.includes(rd.code), "P: a forwarded link opened after the start can answer, and gets no scoring code"); const cl = await rep(p.id, null, { reply: "in", pid: p.people.find((x) => x.name === "Ben Adams").pid }, G("h")); ok(cl.ok && !("code" in cl.plan), "P: nor by picking a listed name then");
  // cancelled
  const v = await post("/api/invite", ANA, { to: `#/play/${p.id}`, key: "K".repeat(20) }), tok = v.token || v.invite?.token || v.code; ok(!!tok, `P: (setup) an invitation to it (${v._text.slice(0, 80)})`);
  await post(`/api/play/${p.id}/cancel`, ANA, {}); const n = await see(p.id, null), n2 = await see(p.id, EVE, G("z")); ok(n.s === 410 && n.error === "cancelled" && !/Pine|Ana|Ben|plan/.test(n._text) && !n2.ok, `P: cancelled: someone new with the link learns only that (${n._text})`);
  ok((await get(`/api/play/${p.id}?format=ics`)).s === 410 && (await get(`/api/play/${p.id}/outlook`)).s === 410, "P: nor does the calendar file or the forecast tell more"); const b2 = await see(p.id, BEN); ok(b2.ok && b2.plan.cancelled && !("code" in b2.plan), "P: Ben still sees what was cancelled, without the code"); ok((await rep(p.id, null, { reply: "in", name: "Hal" }, G("k"))).error === "cancelled", "P: and nobody can answer it");
  const iv = await get(`/api/invite/${tok}`); ok(!iv.ok && !/Pine|Ana/.test(iv._text), `P: its invitation no longer opens either (${iv._text.slice(0, 80)})`);
  const q = await mk({ people: [{ friend: BEN.id }] }); await post(`/api/play/${q.id}/people`, ANA, { remove: q.people.find((x) => x.name === "Ben Ross").pid }); ok((await see(q.id, BEN)).s === 404, "P: (removed)"); await post(`/api/play/${q.id}/people`, ANA, { add: [{ friend: BEN.id }] }); ok((await see(q.id, BEN)).ok, "P: invited again by the organizer, he is back"); }

// ---- F ----
{ const o = await get(`/api/play/${ID}/outlook`); ok(o.ok && o.lowF === 58 && o.highF === 62 && o.rainPct === 12 && o.windMph === 8, `F: the forecast covers the hours of the round (${o._text})`);
  await get(`/api/play/${ID}/outlook`); ok(wx === 1, `F: asked again it comes from the cache (${wx} request)`);
  const far = await post("/api/play", ANA, { holes: 18, course: PINE, date: day(40), time: "08:30" }); ok((await get(`/api/play/${far.plan.id}/outlook`)).ok === false && wx === 1, "F: a day beyond the forecast is not asked for and nothing is invented"); ok(o.by === "nws" && !asked.includes("api.open-meteo.com"), "F: it is the National Weather Service's; the service that is free only for non-commercial use is never asked"); }

// ---- G ----
{ const l = await get("/api/play", BEN); const open = l.plans.filter((x) => !x.cancelled); ok(l.ok && open.length === 1 && open[0].id === ID, "G: Ben's answered plan is in his list");
  ok((await get("/api/play", null)).s === 401, "G: the list needs an account");
  const n = await post("/api/play", ANA, { again: ID, holes: 18, course: PINE }); ok(n.plan.id !== ID && who(n.plan, "Ben Ross").reply === null && who(n.plan, "Cal") && !n._text.includes(EVE.id) && n.friends.length === 1, `G: the same group again: a new plan, everyone to answer afresh, no stranger's id handed out (${n.plan.people.map((x) => x.name)})`);
  const theirs = await post("/api/play", BEN, { again: ID, holes: 18 }); ok(theirs.plan.people.length === 1, "G: someone else's group cannot be copied");
  const t = await post("/api/invite", ANA, { to: `#/play/${n.plan.id}`, key: "K".repeat(20) }); ok(t.ok && t.name === "Golf", "G: a plan is shared through the same invitation");
  await post(`/api/invite/${t.token}/send`, ANA, { friends: n.friends }); const b = await get("/api/play", BEN); ok(b.invites.length === 1 && b.invites[0].kind === "play", "G: Ben sees it waiting");
  await rep(n.plan.id, BEN, { reply: "in" }); const b2 = await get("/api/play", BEN); ok(b2.invites.length === 0 && b2.plans.some((p) => p.id === n.plan.id), "G: once answered it is one of his rounds, not also an invitation");
  await post(`/api/play/${n.plan.id}/cancel`, ANA); ok((await rep(n.plan.id, BEN, { reply: "in" })).error === "cancelled" && (await see(n.plan.id, BEN)).plan.cancelled && (await get("/api/invite/" + t.token)).error === "ended", "G: cancelled: everyone can see it, nobody can answer, the invitation says it is over");
  ok((await post("/api/round", ANA, { ...cfg, playId: n.plan.id })).s === 403, "G: a cancelled plan starts nothing"); }
{ const old = { id: "PASTPLANXX", title: "", course: PINE, date: day(-10), time: "08:30", holes: 18, note: "", booked: false, final: false, rev: 0, by: { acct: ANA.id, name: "Ana Ruiz" }, at: 1, upd: 1, people: [{ pid: "p1", name: "Ana Ruiz", acct: ANA.id, reply: "in", rev: 0, at: 1 }] };
  await (await K.stub("pln_PASTPLANXX")).fetch("https://do/pln/make", { method: "POST", body: JSON.stringify({ plan: old }) });
  ok((await see("PASTPLANXX", null)).s === 404 && (await see("PASTPLANXX", ANA)).ok, "G: after its day the link closes; the people in it keep the plan");
  await (await K.stub("pln_ANCIENTXXX")).fetch("https://do/pln/make", { method: "POST", body: JSON.stringify({ plan: { ...old, id: "ANCIENTXXX", date: day(-80) } }) }); ok((await see("ANCIENTXXX", ANA)).s === 404, "G: two months on it is gone"); }

// ---- H ----
{ const p = { id: "X", course: { name: "Pine Hollow", where: "Testville" }, date: "2027-05-08", time: "08:30", holes: 18 };
  ok(inviteText(p) === "Golf?\nPine Hollow\nSaturday, May 8 at 8:30 AM\n18 holes\nLet me know if you're in.", `H: the message reads as the owner wrote it (${JSON.stringify(inviteText(p))})`);
  ok(whenText({ date: null, time: null }) === "Date to be decided" && whenText({ date: "2027-05-08", time: null }) === "Sat, May 8, time to be decided" && whenText(p) === "Sat, May 8 at 8:30 AM", "H: what is undecided is said plainly");
  ok(titleOf({ ...p, title: "Birthday golf" }) === "Birthday golf" && validDate("2027-02-29") === null && validDate("2028-02-29") === "2028-02-29" && validTime("24:00") === null, "H: titles, leap days and times");
  const g = new URL(googleCalendarUrl(p, "https://x.test/#/play/X")); ok(g.hostname === "calendar.google.com" && g.searchParams.get("dates") === "20270508T083000/20270508T130000" && /No tee time has been booked/.test(g.searchParams.get("details")), "H: the Google Calendar link");
  const i = icsFor({ ...p, time: null, title: "A, b; c\\d" }, "https://x.test/", 0); ok(i.includes("DTSTART;VALUE=DATE:20270508") && i.includes("DTEND;VALUE=DATE:20270509") && i.includes("SUMMARY:A\\, b\\; c\\\\d"), "H: no time yet: an all-day entry; special characters are escaped"); }
await K.stop();
console.log(`\nP13-K planned rounds: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
