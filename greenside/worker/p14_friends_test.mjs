// Package 14 — finding golfers (A), one golfer's schedule and notifications (C, D), plan titles (E). Server rules.
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/p14_friends_test.mjs
import { kit, holes } from "./p13_kit.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("P14: golfer search, schedule, notifications, titles");
const K = await kit(); const { get, post, put } = K;
const local = (n = 0) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), TODAY = local();
const ANA = await K.signup("ana_golf", "Ana Ruiz"), BEN = await K.signup("ben_golf", "Ben Ross"), ZOE = await K.signup("birdie_zoe", "Zoë O'Neil-Smith"), EVE = await K.signup("eve_stone", "Eve Stone"), BEN2 = await K.signup("other_ben", "Ben Ross");
const find = async (a, q) => { const r = await get("/api/friends/find?q=" + encodeURIComponent(q), a); return { ...r, names: (r.golfers || []).map((g) => g.name), ids: (r.golfers || []).map((g) => g.id) }; };

// ---- A. search ----
ok((await get("/api/friends/find?q=ben", null)).s === 401, "A: searching needs an account");
for (const q of ["ben", "ross", "ben ross", "ben_g", "other"]) ok((await find(ANA, q)).ids.length === 0, `A: nobody is listed until they choose to be ("${q}")`);
{ const r = await find(ANA, "@ben_golf"); ok(r.ids[0] === BEN.id && r.golfers[0].username === "ben_golf" && r.golfers[0].state === "none", "A: the complete username still finds someone, as before"); }
{ const p = (await get("/api/friends", BEN)).privacy; ok(p.find === true && p.name === false && p.list === false && p.chosen === false, "A: an existing golfer's settings are exactly what they were, and say nothing was chosen yet"); }
let r = await put("/api/friends/privacy", BEN, { name: true }); ok(r.privacy.name && !r.privacy.list && r.privacy.chosen && r.privacy.find, "A: name on, username listing still off");
for (const q of ["ben", "ros", "ben ross", "ross be"]) { const f = await find(ANA, q); ok(f.ids.length === 1 && f.ids[0] === BEN.id && f.golfers[0].username === null, `A: found by "${q}", and the username is not shown`); }
ok((await find(ANA, "ben_g")).ids.length === 0, "A: name on does not make a part of the username work");
await put("/api/friends/privacy", BEN, { name: false, list: true });
{ const a = await find(ANA, "n_go"), b = await find(ANA, "ross"); ok(a.ids[0] === BEN.id && a.golfers[0].username === "ben_golf" && b.ids.length === 0, "A: username on, name off: a middle part of the username finds him, his name does not"); }
await put("/api/friends/privacy", ZOE, { name: true }); ok((await find(ANA, "zoe oneil")).ids[0] === ZOE.id && (await find(ANA, "smith")).ids[0] === ZOE.id, "A: accents, apostrophes and hyphens do not get in the way");
await put("/api/friends/privacy", BEN, { name: true }); await put("/api/friends/privacy", BEN2, { name: true });
ok((await find(ANA, "ben ross")).ids.length === 2, "A: two golfers with one name are two golfers");
ok((await find(ANA, "be")).ids.length === 0 && (await find(ANA, "")).ids.length === 0, "A: two letters are not a search");
ok(!(await find(BEN, "ben")).ids.includes(BEN.id), "A: nobody finds themselves");
{ const f = await find(ANA, EVE.id), g = await find(ANA, EVE.id.slice(0, -2)); ok(f.ids[0] === EVE.id && f.golfers[0].name === "Eve Stone" && g.ids.length === 0, "A: a whole friend code finds its golfer, a part of one does not"); }
await post("/api/friends/block", BEN2, { id: ANA.id, on: true }); ok(!(await find(ANA, "ben ross")).ids.includes(BEN2.id), "A: someone who blocked me does not appear"); await post("/api/friends/block", ANA, { id: ZOE.id, on: true }); ok((await find(ANA, "zoe")).ids.length === 0, "A: nor does someone I blocked");
await post("/api/account/name", BEN, { name: "Benedict Ross" }); ok((await find(ANA, "benedict")).ids[0] === BEN.id, "A: a new name is found at once");
await put("/api/friends/privacy", BEN, { find: false }); { const p = (await get("/api/friends", BEN)).privacy; ok(!p.find && !p.list && (await find(ANA, "ben_golf")).ids.length === 0 && (await find(ANA, "ben_go")).ids.length === 0 && (await find(ANA, "benedict")).ids[0] === BEN.id, "A: 'find me by username' off closes both username ways and leaves the name choice alone"); }
await put("/api/friends/privacy", BEN, { name: false }); ok((await find(ANA, "benedict")).ids.length === 0, "A: switched off, gone on the next search");
{ const d = await K.stub("dir_golfers"); await d.fetch("https://do/dir/put", { method: "POST", body: JSON.stringify({ id: EVE.id, name: "Eve Stone", username: "eve_stone" }) }); ok((await find(ANA, "eve stone")).ids.length === 0, "A: a list that is wrong shows nobody: the golfer's own account decides"); }
ok((await get("/api/account/find?u=ana_golf", EVE)).found === true, "A: the older exact lookup still works");
{ let lim = 0; for (let i = 0; i < 160 && !lim; i++) if ((await find(EVE, "xyz" + (i % 7))).s === 429) lim = i; ok(lim > 100, `A: searching is limited per golfer (${lim})`); }

// ---- A2. a block closes every way of looking, both ways, and is never told apart from "nobody" ----
{ const PIA = await K.signup("pia_hart", "Pia Hart"), RAY = await K.signup("ray_moss", "Ray Moss"), UMA = await K.signup("uma_west", "Uma West");
  for (const g of [PIA, RAY]) await put("/api/friends/privacy", g, { name: true, list: true });
  // each way of looking for `g` (username u), beside the same question about somebody who does not exist
  const ways = (g, u, name) => [["exact username", "GET", "/api/friends/find?q=" + u, "/api/friends/find?q=nobody_here"], ["part of the username", "GET", "/api/friends/find?q=" + u.slice(0, 5), "/api/friends/find?q=nobod"], ["name", "GET", "/api/friends/find?q=" + encodeURIComponent(name), "/api/friends/find?q=nobody%20here"],
    ["friend code", "GET", "/api/friends/find?q=" + g.id, "/api/friends/find?q=a_NOSUCHACCOUNT00"], ["the older lookup", "GET", "/api/account/find?u=" + u, "/api/account/find?u=nobody_here"],
    ["request by username", "POST", { username: u }, { username: "nobody_here" }], ["request by code", "POST", { code: g.id }, { code: "a_NOSUCHACCOUNT00" }]];
  const ask = (a, m, x) => (m === "GET" ? get(x, a) : post("/api/friends/request", a, x));
  const closed = async (a, g, u, name, who) => { for (const [n, m, x, y] of ways(g, u, name)) { const r = await ask(a, m, x), z = await ask(a, m, y); ok(r.s === z.s && r._text === z._text && !r._text.includes(g.id) && !r._text.includes(name), `A2: ${who}: ${n} answers exactly like nobody (${r.s} ${r._text.slice(0, 90)})`); } };
  const open = async (a, g, u, name, who, skip = []) => { for (const [n, m, x] of ways(g, u, name)) { if (skip.includes(n)) continue; const r = await ask(a, m, x); ok(r.s === 200 && r._text.includes(g.id), `A2: ${who}: ${n} finds the golfer (${r.s} ${r._text.slice(0, 90)})`); if (m === "POST") await post("/api/friends/cancel", a, { id: g.id }); } };
  await open(RAY, PIA, "pia_hart", "Pia Hart", "before any block");
  await post("/api/friends/request", RAY, { username: "pia_hart" }); await post("/api/friends/block", PIA, { id: RAY.id, on: true });
  await closed(RAY, PIA, "pia_hart", "Pia Hart", "she blocked him");
  { const l = await get("/api/friends", RAY); ok(l.outgoing.length === 0 && l.blocked.length === 0 && (await get("/api/friends", PIA)).incoming.length === 0, "A2: nothing is waiting on either side, and nothing in his lists says he is blocked"); }
  await open(UMA, PIA, "pia_hart", "Pia Hart", "everyone else, code included");
  // the other way round: the golfer she blocked is not offered to her
  for (const [n, m, x] of ways(RAY, "ray_moss", "Ray Moss")) { const r = await ask(PIA, m, x); ok(!r._text.includes(RAY.id) && (m === "GET" ? r.s === 200 : r.s === 409 && r.error === "blocked-by-you"), `A2: she blocked him, she looks: ${n} (${r.s} ${r._text.slice(0, 90)})`); }
  // he blocks her too: her answers do not change by a byte, so she cannot learn of it
  const seen = async () => { const o = []; for (const [, m, x] of ways(RAY, "ray_moss", "Ray Moss")) { const r = await ask(PIA, m, x); o.push(r.s + r._text); } return o.join("\n"); };
  const b4 = await seen(); await post("/api/friends/block", RAY, { id: PIA.id, on: true }); ok((await seen()) === b4, "A2: blocked by both: she is told what she was told before");
  await post("/api/friends/block", RAY, { id: PIA.id, on: false }); await post("/api/friends/block", PIA, { id: RAY.id, on: false });
  await open(RAY, PIA, "pia_hart", "Pia Hart", "unblocked");
  // the name and username choices stay independent of each other, and of the code
  await put("/api/friends/privacy", PIA, { find: false }); await open(UMA, PIA, "pia_hart", "Pia Hart", "username off", ["exact username", "part of the username", "the older lookup", "request by username"]);
  ok((await get("/api/account/find?u=pia_hart", UMA)).found === false && (await find(UMA, "pia_hart")).golfers.every((g) => g.username === null) && !(await find(UMA, "ia_har")).ids.length, "A2: username off: the username ways are closed; her name, still on, finds her without showing the username");
  await put("/api/friends/privacy", PIA, { find: true, name: false, list: true }); await open(UMA, PIA, "pia_hart", "Pia Hart", "name off", ["name"]); ok(!(await find(UMA, "pia hart")).ids.length, "A2: name off closes the name way only"); }

// ---- C / D. feed ----
const feed = (a, day = TODAY) => get("/api/golf?day=" + day, a), kinds = (f) => f.notices.map((n) => n.kind).join();
ok((await get("/api/golf", null)).s === 401, "D: the feed needs an account");
{ const f = await feed(ANA); ok(f.ok && f.count === 0 && f.events.length === 0 && f.plans.length === 0, "D: nothing yet, nothing counted"); }
await post("/api/friends/request", BEN, { username: "ana_golf" });
{ const f = await feed(ANA); ok(kinds(f) === "request" && f.count === 1 && f.notices[0].who === "Benedict Ross", "D: a friend request is counted");
  await post("/api/golf/seen", ANA, { ids: [f.notices[0].id], gone: [f.notices[0].id] }); ok((await feed(ANA)).count === 1, "D: a request counts until it is answered, looked at or not"); }
await post("/api/friends/respond", ANA, { id: BEN.id, accept: true });
{ const a = await feed(ANA), b = await feed(BEN); ok(a.count === 0, "D: answered: gone for Ana"); ok(kinds(b) === "accepted" && b.count === 1 && b.notices[0].who === "Ana Ruiz", "D: the golfer who asked hears it was accepted; nobody else does");
  await post("/api/golf/seen", BEN, { ids: [b.notices[0].id] }); const c = await feed(BEN); ok(c.count === 0 && c.notices.length === 1 && c.notices[0].seen, "D: looked at on one device: not counted on any"); await post("/api/golf/seen", BEN, { gone: [b.notices[0].id] }); ok((await feed(BEN)).notices.length === 0, "D: cleared: gone"); }
const made = await post("/api/play", ANA, { date: TODAY, time: "08:30", course: { name: "Pine Hollow" }, people: [{ friend: BEN.id }] }), ID = made.plan.id;
ok(made.plan.title === "Golf" && !made.plan.named, "E: a plan is called Golf, with no weekday added");
const inv = await post("/api/invite", ANA, { to: "#/play/" + ID, key: "k".repeat(24) }); await post(`/api/invite/${inv.token}/send`, ANA, { friends: [BEN.id] });
{ const f = await feed(BEN); const n = f.notices.find((x) => x.kind === "invite"); ok(f.count === 1 && n?.play === ID && n.who === "Ana Ruiz" && !f._text.includes(ANA.id), "D: the invitation can be answered where it is read, and names no account"); }
await post(`/api/play/${ID}/reply`, BEN, { reply: "in" });
{ const b = await feed(BEN), a = await feed(ANA); ok(kinds(b) === "today" && b.notices[0].mine === false && !b.notices[0].started, "D: answered: the invitation is gone, and today's round is a reminder"); ok(a.notices.some((n) => n.kind === "today" && n.mine === true), "D: the organizer is reminded and may start it");
  ok(!(await feed(BEN, local(1))).notices.some((n) => n.kind === "today") , "D: tomorrow (the golfer's own date) it is no longer today's"); }
{ const e = await post(`/api/play/${ID}/edit`, ANA, { title: "Skins at Pine" }), ben = e.plan.people.find((p) => p.name === "Benedict Ross" || p.name === "Ben Ross"); ok(e.plan.title === "Skins at Pine" && e.plan.rev === 0 && ben.reply === "in" && !ben.old, "E: renaming keeps every answer"); ok(!(await feed(BEN)).notices.some((n) => n.kind === "changed") && (await feed(BEN)).notices[0].title === "Skins at Pine", "E: and is not announced as a change; the new title is everywhere");
  const ics = await get(`/api/play/${ID}?format=ics`, BEN); ok(/SUMMARY:Skins at Pine/.test(ics._text), "E: the calendar file carries the title"); const i = await get("/api/invite/" + inv.token, null); ok(i.name === "Skins at Pine", "E: so does the invitation"); }
await post(`/api/play/${ID}/edit`, ANA, { time: "09:10" });
{ const f = await feed(BEN), n = f.notices.find((x) => x.kind === "changed"); ok(n?.needs && f.count >= 1 && n.time === "09:10", "D: a moved time asks again"); await post("/api/golf/seen", BEN, { ids: [n.id], gone: [n.id] }); ok((await feed(BEN)).notices.some((x) => x.kind === "changed"), "D: and keeps asking until answered"); await post(`/api/play/${ID}/reply`, BEN, { reply: "maybe" }); ok(!(await feed(BEN)).notices.some((x) => x.kind === "changed"), "D: answered: gone"); }
await post(`/api/play/${ID}/cancel`, ANA, {}); { const f = await feed(BEN); ok(kinds(f) === "cancelled" && f.count === 1 && (await feed(ANA)).notices.length === 0, "D: cancelled: the golfers are told, the organizer is not, and today's reminder is gone"); }
await post("/api/friends/remove", ANA, { id: BEN.id }); ok(!(await feed(BEN)).notices.some((n) => n.kind === "accepted"), "D: no stale acceptance after a friendship ends");

// ---- C. events ----
const lg = await post("/api/league/create", ANA, { name: "Tuesday League", creatorName: "Ana Ruiz" }); ok(!!lg.code, `C: a league (${lg._text.slice(0, 120)})`);
const adm = (b) => post(`/api/league/${lg.code}/admin`, ANA, b, { "x-league-admin": lg.adminSecret });
await post(`/api/league/${lg.code}/join`, ANA, { name: "Ana Ruiz" }); for (const a of [ANA, EVE]) await put("/api/account/league", a, { code: lg.code, name: "Tuesday League" });
const sea = await adm({ op: "season.save", season: { name: "Season", start: local(-20), end: local(40) } }), sid = sea.season?.id || sea.seasons?.[0]?.id || sea.state?.seasons?.[0]?.id || sea.id;
const wk = await adm({ op: "event.save", event: { seasonId: sid, date: local(2), name: "Week 1", holes: 9 } }); ok(wk.ok !== false && wk.s === 200, `C: a league week (${sea._text.slice(0, 150)} / ${wk._text.slice(0, 150)})`);
{ const f = await feed(ANA); ok(f.events.length === 1 && f.events[0].title === "Tuesday League" && f.events[0].date === local(2) && f.events[0].hash === "#/leagues/" + lg.code, `C: a member sees the week (${JSON.stringify(f.events)})`); }
{ const f = await feed(EVE, TODAY); ok(f.ok && f.events.length === 0, "C: holding a league's code shows a stranger none of its dates"); }
const cup = await post("/api/cup/create", ANA, { name: "Spring Cup", teams: {}, course: null }); ok(!!cup.code, `C: a Cup (${cup._text.slice(0, 120)})`);
if (cup.code) { await put("/api/account/cup", ANA, { code: cup.code, name: "Spring Cup" }); await put("/api/account/cup", EVE, { code: cup.code, name: "Spring Cup" }); ok(!(await feed(ANA)).events.some((e) => e.kind === "cup"), "C: a Cup without a date is not in the schedule");
  const w = await K.ws(`/api/cup/${cup.code}/connect`); w.send({ type: "meta", date: "2027-02-31", token: cup.adminToken }); w.send({ type: "meta", date: local(3), token: cup.adminToken }); await w.until((m) => JSON.stringify(m).includes(local(3)));
  const f = await feed(ANA); ok(f.events.some((e) => e.kind === "cup" && e.date === local(3) && e.title === "Spring Cup"), `C: with a date it is (${JSON.stringify(f.events)})`); ok(!(await feed(EVE)).events.some((e) => e.kind === "cup"), "C: and not for a golfer who is not in it"); }
const LAKE = { customCard: { reason: "club card" }, id: "lake1", name: "Lakeside", where: "Lakeside, WI", lat: 43.1, lng: -88.1, teeName: "Blue", layout: "18", holeNums: holes().map((h) => h.num), pars: holes().map((h) => h.par), si: holes().map((h) => h.si), yards: holes().map(() => 380), rating: 72.3, slope: 131 };
const TB = await K.signup("tom_golf", "Tom Byrd"), tee = Date.parse(local(4) + "T14:20:00Z");
const tr = await post("/api/tournaments/private", ANA, { cfg: { name: "Buddies Open", startsAt: tee, tz: "America/Chicago", checkin: "off", course: LAKE } }); ok(!!tr.code, `C: a tournament (${tr._text.slice(0, 160)})`);
if (tr.code) { const o = (b) => post(`/api/tournament/${tr.code}/organize`, ANA, b); const p = await o({ action: "publish" }); const g = await post(`/api/tournament/${tr.code}/register`, TB, { name: "Tom Byrd", opId: "op1" });
  ok(g.ok, `C: Tom enters (${p._text.slice(0, 120)} / ${g._text.slice(0, 120)})`); const f = await feed(TB); ok(f.events.length === 1 && f.events[0].title === "Buddies Open" && f.events[0].time === "08:20" && f.events[0].hash === "#/t/" + tr.code, `C: it is in his schedule at the event's own time (${JSON.stringify(f.events)})`);
  const x = await post("/api/golf/tours", EVE, { codes: [tr.code] }); ok(x.added === 0 && (await feed(EVE)).events.length === 0, "C: a phone that only looked at a tournament does not put it in the schedule"); }
// The date lookups are for the Worker only: no public address reaches them.
for (const [m, p] of [["POST", `/api/tournament/${tr.code}/sched`], ["POST", `/api/league/${lg.code}/__sched`], ["POST", `/api/cup/${cup.code}/sched`], ["POST", `/api/round/${tr.code}/reg/mine`], ["POST", `/api/round/${tr.code}/tour/sched`]]) { const r = await post(p, EVE, { accountId: TB.id, from: TODAY, to: local(90) }); ok(!(r.ok && ("on" in r || r.events)), `C: ${m} ${p.replace(/[A-Z0-9]{4,}/, "CODE")} does not tell a stranger whether someone is entered (${r.s} ${r._text.slice(0, 80)})`); }
await K.stop(); console.log(`${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
