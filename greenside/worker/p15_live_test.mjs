// P15 (workstream F) — Live Course shows the groups that are out NOW, whatever they play, and only them.
//   U  the rule itself (pure): everyday only, events only, both, inactive events, simulation, nobody out; quiet groups
//   R  the real worker: a club's board, clubhouse display and counts agree; a league the club runs is on it without
//      names, scores or location; ended, cancelled, future and abandoned events are not; consent given and withdrawn
import * as L from "../p15live_bundle.mjs";
import { kit, holes } from "./p13_kit.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const MIN = 60000, NOW = 1_800_000_000_000, HR = 60 * MIN;
const course = holes(18), P = L.DEFAULT_PACE;
/** One round with groups: { id: [holes finished, minutes per hole, minutes since the last score] }. */
const rnd = (code, src, groups, o = {}) => {
  const players = [], scores = {}, progress = {}, positions = {};
  for (const [g, [thru, per, ago]] of Object.entries(groups)) {
    const last = NOW - ago * MIN, h = {};
    for (let k = 1; k <= thru; k++) { const c = last - (thru - k) * per * MIN; h[k] = { s: c - MIN, c }; }
    if (thru) progress[g] = { h, first: h[1].s, upd: last };
    for (const s of "ab") { const id = `${code}${g}${s}`; players.push({ id, name: "N" + id, ...(g === "\u2014" ? {} : { group: g }) }); scores[id] = Object.fromEntries(Array.from({ length: thru }, (_, i) => [i + 1, 4])); }
  }
  return { code, name: o.name || code, src, startsAt: o.startsAt ?? null, createdAt: o.createdAt ?? NOW - 3 * HR, ended: o.ended, paceOnly: src === "everyday", positions: o.positions || positions, progress, _ref: code,
    state: { course, players, scores, courseName: "Meadow", lat: 43, lng: -89, ...(o.state || {}) } };
};
const field = (rounds, seen) => L.computeLiveField(rounds, P, NOW, seen);
const keys = (f) => f.groups.map((g) => g.key).sort().join(" ");
const everyday = rnd("DAYA", "everyday", { "\u2014": [5, 14, 3] });
const outing = rnd("OUTA", "outing", { 1: [7, 14, 2], 2: [18, 13, 5], 3: [3, 24, 4], 4: [0, 0, 0] }, { startsAt: NOW - 100 * MIN });

// ---- U. the rule
{ const f = field([everyday]); ok(keys(f) === "DAYA:\u2014" && f.groups[0].curHole === 6 && f.groups[0].status === "onpace", `U1 everyday golf only: the group is out, on hole 6, on pace (${keys(f)} ${f.groups[0]?.curHole} ${f.groups[0]?.status})`);
  const c = L.fieldCounts([everyday], f.groups); ok(c.groups === 1 && c.golfers === 2 && c.events === 0, `U1 counts: 1 group, 2 golfers, no event (${JSON.stringify(c)})`); }
{ const f = field([outing]); ok(keys(f) === "OUTA:1 OUTA:3", `U2 event only: the finished group and the one not out yet are not on the course (${keys(f)})`);
  ok(f.waiting.map((g) => g.key).join() === "OUTA:4", "U2 the group whose tee time is about now is waiting, not out");
  const slow = L.needsAttention(f.groups, {}, NOW).map((a) => a.g.key).join(); ok(slow === "OUTA:3", `U2 only the slow group needs attention (${slow})`); }
{ const f = field([everyday, outing]); const c = L.fieldCounts([everyday, outing], f.groups); ok(f.groups.length === 3 && c.events === 1 && c.groups === 3 && c.golfers === 6 && c.bySource.everyday.groups === 1 && c.bySource.outing.groups === 2, `U3 mixed: everyday and event groups together, counted the same way (${JSON.stringify(c)})`); }
{ const G = { 1: [6, 14, 5] };
  const cases = { cancelled: rnd("CANC", "tournament", G, { state: { tournament: true, tourStatus: "cancelled" } }), "round finished": rnd("RDONE", "tournament", G, { state: { tournament: true, tourStatus: "in_progress", tourRoundStatus: "complete" } }),
    final: rnd("FINL", "tournament", G, { state: { tournament: true, tourStatus: "finalized" } }), deleted: rnd("GONE", "outing", G, { state: { retired: true } }), "ended by its organizer": rnd("ENDD", "outing", G, { ended: true }),
    "next week": rnd("NEXT", "outing", G, { startsAt: NOW + 7 * 24 * HR }), "abandoned yesterday": rnd("YEST", "outing", { 1: [6, 14, 20 * 60] }, { startsAt: NOW - 24 * HR, createdAt: NOW - 30 * HR }), "all finished": rnd("DONE", "outing", { 1: [18, 14, 5] }) };
  for (const [why, r] of Object.entries(cases)) { const f = field([r]); ok(!f.groups.length && !f.waiting.length && !f.bottlenecks.length, `U4 ${why}: not on the course, no alert (${keys(f)})`); }
  const later = field([rnd("LATE", "outing", { 1: [0, 0, 0], 2: [0, 0, 0] }, { startsAt: NOW + 3 * HR })]); ok(!later.groups.length && !later.waiting.length, "U4 later today: not on the course and not waiting");
  const all = field([...Object.values(cases), everyday]); ok(keys(all) === "DAYA:\u2014" && L.fieldCounts([...Object.values(cases), everyday], all.groups).groups === 1, "U4 among all of those, only the everyday group is out"); }
{ // a group nothing was heard from: still out, pace honestly unknown, never blamed for a queue
  const f = field([rnd("QUIE", "outing", { 1: [6, 14, 80], 2: [6, 14, 3] }, { startsAt: NOW - 175 * MIN })]);
  const q = f.groups.find((g) => g.groupId === "1"); ok(q && q.status === "unknown" && q.curHole === 7 && f.quiet["QUIE:1"] === 80 && !q.isCause && !f.bottlenecks.length && !L.needsAttention(f.groups, {}, NOW).some((a) => a.g.key === "QUIE:1"), `U5 no score for 80 minutes: shown as no update, pace unknown, no slow alert (${JSON.stringify({ s: q?.status, q: f.quiet })})`);
  const seen = field([rnd("QUIE", "outing", { 1: [6, 14, 80] }, { startsAt: NOW - 175 * MIN })], { "QUIE:1": { hole: 8, at: NOW - 4 * MIN } }); ok(!Object.keys(seen.quiet).length && seen.groups[0].curHole === 8 && seen.groups[0].posSource === "observed", "U5 a staff sighting is news: the group is no longer quiet"); }
{ const f = field([]); ok(!f.groups.length && !f.waiting.length && !f.bottlenecks.length && L.fieldCounts([], f.groups).groups === 0, "U6 nobody out: an empty course, no error"); }
{ // a no-show or a group not keeping score: listed as not started while its event is out, never slow; gone when the event is over
  const late = (o = {}) => rnd("LATG", "outing", { 1: [9, 14, 3], 2: [0, 0, 0] }, { startsAt: NOW - 130 * MIN, ...o });
  const f = field([late()]); ok(keys(f) === "LATG:1" && f.waiting.map((g) => g.key).join() === "LATG:2" && !L.needsAttention(f.groups, {}, NOW).length, `U7 no score two hours after the start while others play: not started, no alert (${f.waiting.map((g) => g.key)})`);
  const over = field([late({ ended: true })]); ok(!over.groups.length && !over.waiting.length, "U7 and gone when the event ends"); }

// ---- V. what every view is drawn from
{ const at = (m) => ({ lat: 43.001, lng: -89.001, ts: NOW - m * MIN, hole: 8, acc: 6 });
  const gps = rnd("GPSO", "outing", { 1: [7, 14, 2], 2: [7, 14, 2], 3: [5, 14, 2] }, { startsAt: NOW - 100 * MIN, positions: { GPSO1a: { ...at(0), ts: NOW - 10000 }, GPSO2a: at(5) } });
  const all = L.buildLiveBoard([everyday, gps, rnd("NEXT", "outing", { 1: [6, 14, 5] }, { startsAt: NOW + 7 * 24 * HR })], P, NOW), c = L.liveCounts(all);
  ok(c.groups === 4 && c.golfers === 8 && c.events === 1 && all.events.map((e) => e.code).join() === "GPSO" && all.rounds.length === 2, `V1 one board: four groups, eight golfers, one event; next week's event is not even a filter choice (${JSON.stringify(c)})`);
  const ev = L.filterBoard(all, { event: "everyday" }), on = L.filterBoard(all, { location: "on" }); ok(L.liveCounts(ev).groups === 1 && L.liveCounts(ev).events === 0 && !ev.events.length && ev.rounds.every((r) => r.code === "DAYA") && L.liveCounts(on).groups === 1, "V2 a filter changes the groups, counts, events and leaderboards together");
  const line = [[43, -89], [43.004, -89]], pl = Object.fromEntries(L.placeGroups(all.groups, () => ({ line })).map((x) => [x.key, x]));
  ok(pl["GPSO:1"].how === "live" && pl["GPSO:1"].lat === 43.001 && pl["GPSO:2"].how === "last" && pl["GPSO:3"].how === "hole" && pl["GPSO:3"].hole === 6 && pl["DAYA:\u2014"].how === "hole", `V3 a shared location is drawn as GPS, one five minutes old as last known, the rest on their scoring hole (${Object.values(pl).map((x) => x.how)})`);
  ok(L.placeGroups(all.groups, () => null).length === 2, "V3 with no hole map nothing is estimated: only real locations are placed");
  ok(L.placeGroups(all.groups, () => ({ line }), () => false).every((x) => x.how === "hole"), "V3 a location off this course is not drawn on it");
  const day = all.groups.find((g) => g.src === "everyday"); ok(!day.roster.length && !JSON.stringify(day).includes("NDAYA"), "V4 an everyday group carries no golfer's name or score to the screen");
  const lb = L.liveLeaderboards(all); ok(lb.length === 1 && lb[0].code === "GPSO" && lb[0].rows.length === 6, `V5 leaderboards only for events whose scores the club may see (${lb.map((x) => x.code)})`); }
{ const sc = { ...outing.state, format: "stableford" }; const two = L.liveLeaderboards(L.buildLiveBoard([{ ...outing, state: sc }, rnd("SCRA", "outing", { 1: [6, 14, 2], 2: [6, 14, 2] }, { startsAt: NOW - 90 * MIN, state: { teamMode: "scramble" } })], P, NOW));
  ok(two.length === 2 && two[0].format !== two[1].format && /scramble/i.test(two[1].format) && two[1].rows.every((r) => /^Team/.test(r.name)), `V6 different formats are never ranked together, and a scramble lists its teams (${two.map((x) => x.format)})`); }
{ const mk = (l) => l.map(([x, y], i) => ({ i, p: { x, y } })), apart = (l) => l.every((a, i) => l.every((b, j) => j <= i || Math.abs(a.p.x - b.p.x) >= 44 || Math.abs(a.p.y - b.p.y) >= 44));
  const far = L.spread(mk([[60, 200], [200, 200]]), 360, 400); ok(far[0].p.x === 60 && far[1].p.x === 200, "V7 markers with room stay exactly where the groups are");
  const near = L.spread(mk([[100, 200], [104, 203], [98, 199], [110, 210]]), 360, 400); ok(apart(near) && near.every((a, i) => Math.hypot(a.p.x - [100, 104, 98, 110][i], a.p.y - [200, 203, 199, 210][i]) < 90), `V7 four groups on one tee are each separately tappable, and stay close by (${near.map((a) => a.p.x.toFixed(0) + "," + a.p.y.toFixed(0)).join(" ")})`);
  const edge = L.spread(mk([[358, 5], [350, 8], [2, 398]]), 360, 400); ok(apart(edge) && edge.every((a) => a.p.x >= 22 && a.p.x <= 338 && a.p.y >= 22 && a.p.y <= 378 && !(a.p.x + 22 > 301 && a.p.y - 22 < 59)), "V7 inside the map, and clear of its button"); }

// ---- S. the simulation: every format, one state, consistent counts, movement, slow groups, completion, stop
{ const sim = { on: true, startedAt: NOW, by: "x", groups: 8, speed: 10 }; const at = (m) => NOW + m * MIN; const see = (t) => { const r = L.projectionDedup(L.resolveFacilities(L.simRounds(sim, t))).rounds; return { r, f: L.computeLiveField(r, P, t, null) }; };
  const a = see(NOW); const srcs = [...new Set(a.r.map((x) => x.src))].sort().join();
  ok(srcs === "cup,everyday,league,outing,tournament" && a.f.groups.length === 8, `S1 the moment it starts, 8 groups in every format are out (${srcs}, ${a.f.groups.length})`);
  const c = L.fieldCounts(a.r, a.f.groups); ok(c.groups === 8 && c.golfers === 32 && c.events === 4 && c.bySource.everyday.groups === 2, `S1 counts agree with the groups (${JSON.stringify(c)})`);
  ok(a.r.every((x) => x.simulated === true && x.state.simulated === true && /^Simulated /.test(x.name) && x.code.startsWith("GS2SIM") && x.state.players.every((p) => /^Sim /.test(p.name))), "S1 every entry says it is simulated");
  ok(a.r.filter((x) => x.paceOnly).every((x) => !Object.keys(x.positions).length && !JSON.stringify(x.progress).includes("gf")) && a.r.some((x) => Object.keys(x.positions).length), "S1 shared formats carry no location, as with real golfers; events do");
  const slow = L.needsAttention(a.f.groups, {}, NOW); ok(slow.length >= 1 && slow[0].g.groupId === "3" && slow.every((x) => x.g.status !== "unknown"), `S2 the slow group needs attention from the start (${slow.map((x) => x.g.groupId + " " + Math.round(x.g.deltaMin))})`);
  const b = see(at(3)); // 30 simulated minutes later
  const pos = (s, id) => Object.assign({}, ...s.r.map((x) => x.positions))[id]; ok(b.f.groups.every((g) => g.progress >= a.f.groups.find((x) => x.key === g.key).progress) && b.f.groups.some((g) => g.progress > a.f.groups.find((x) => x.key === g.key).progress) && pos(a, "sim2a").lat !== pos(b, "sim2a").lat, "S3 three minutes later the groups have moved and scored");
  ok(b.f.bottlenecks.length >= 1 && b.f.bottlenecks.some((x) => x.causeKey === "GS2SIM:3") && b.f.groups.find((g) => g.key === "GS2SIM:3").waitingBehind >= 1, `S3 groups queue behind the slow one, which is named as the cause (${JSON.stringify(b.f.bottlenecks.map((x) => x.causeKey))})`);
  const e1 = b.f.groups.find((g) => g.key === "GS2SIME1:\u2014"); ok(Math.abs(e1.elapsedMin - 125) < 3 && e1.status === "onpace", `S3 elapsed time is simulated time at every speed (${e1?.elapsedMin} min, ${e1?.status})`);
  let end = 0; for (let m = 1; m <= 90 && !end; m++) if (!L.simRunning(sim, at(m))) end = m; const near = see(at(end - 1));
  ok(end > 15 && end < 45 && near.f.groups.length >= 1 && near.f.groups.length < 8 && !L.simRounds(sim, at(end)).length, `S4 groups finish and leave; when the last one is in, the simulation is over (${end} real minutes at 10x, ${near.f.groups.length} left a minute before)`);
  ok(!L.simRounds({ ...sim, on: false }, NOW).length && !L.simRounds(null, NOW).length, "S5 stopped: nothing simulated is left"); }

// ---- R. the real worker
const k = await kit(); const T = Date.now();
const [OWN, MGR, GOLF, LEE, OUT] = await Promise.all([["ownr", "Olive Owner"], ["mngr", "Mo Manager"], ["glfr", "Gale Golfer"], ["leea", "Lee Leaguer"], ["outs", "Otto Outsider"]].map(([u, n]) => k.signup(u + "p15", n)));
const org = (await k.post("/api/org/create", OWN, { name: "Lakeside GC" })).orgId;
{ const i = await k.post(`/api/org/${org}/invite`, OWN, { role: "manager" }); await k.post(`/api/org/${org}/accept`, MGR, { code: i.code }); }
const board = (a = MGR) => k.get(`/api/org/${org}/board`, a);
const key = (await k.post(`/api/org/${org}/tv-key`, OWN, {})).key; const tv = () => k.get(`/api/org/${org}/tv`, null, { "x-tv-key": key });
const LOC = { lat: 43.2, lng: -89.1, courseName: "Lakeside", course };
const score = async (code, pid, name, group, n) => { const s = await k.ws(`/api/round/${code}/connect`); s.send({ type: "addPlayer", id: pid, name, hcp: 9, ...(group ? { group } : {}) }); const ses = await s.until((m) => m.type === "session" && m.pid === pid); s.send({ type: "identify", pid, sk: ses?.sk, rid: 1 }); await s.until((m) => m.type === "identified"); for (let h = 1; h <= n; h++) s.send({ type: "score", playerId: pid, hole: h, strokes: 5 }); await new Promise((r) => setTimeout(r, 250)); return s; };
{ const b = await board(); ok(b.s === 200 && b.intel.counts.groups === 0 && b.intel.counts.golfers === 0 && !b.intel.live.keys.length && (await tv()).rows.length === 0, "R1 nobody out: zero groups everywhere"); }

// an everyday round: unseen until its host shares it, then seen as a group, never as people
const ev = await k.post("/api/round", GOLF, { name: "Morning four", ...LOC, players: [] }); await score(ev.code, "e1", "Zara Everyday", null, 3);
{ const b = await board(); ok(!b.rounds.length && b.intel.counts.groups === 0, "R2 choosing this club's course shares nothing: an unshared everyday round is not on the board"); }
await k.post(`/api/org/${org}/pace-settings`, OWN, { acceptShared: true }); let r = await k.post(`/api/round/${ev.code}/pace-share`, GOLF, { orgId: org, token: ev.adminToken });
ok(r.ok && r.shared, `R2 the host shares it (${r.s} ${r.error || ""})`); { const s = await score(ev.code, "e2", "Yuri Everyday", null, 4); s.close(); }
{ const b = await board(), t = await tv(); const g = b.intel.live.keys; ok(g.length === 1 && b.intel.counts.groups === 1 && b.intel.counts.golfers === 2 && b.intel.counts.events === 0 && t.rows.length === 1, `R3 everyday golf only: one group, two golfers, no event, and the clubhouse shows the same one (${JSON.stringify(b.intel.counts)}, ${t.rows.length})`);
  ok(!/Zara|Yuri|Morning four/.test(b._text) && !b._text.includes(ev.code) && !/"lat":43\.2[0-9]*,"lng":-89\.1[0-9]*,"hole"/.test(b._text) && Object.values(b.rounds[0].state.scores).every((x) => Object.values(x).every((v) => v === 0)), "R3 no name, no score, no location and no round code of an everyday group reaches staff"); }

// a club outing, one group out, one finished
const oc = (await k.post(`/api/org/${org}/outing`, MGR, { name: "Member Guest", customCard: { reason: "test scorecard" }, ...LOC, players: [] })).code; await k.post(`/api/org/${org}/outing/${oc}/schedule`, MGR, { startsAt: T - 60 * MIN, tz: "America/Chicago" });
const o1 = await score(oc, "o1", "Ona Outing", "1", 4); await score(oc, "o2", "Pip Outing", "2", 18);
{ const b = await board(); ok(b.intel.live.keys.length === 2 && b.intel.live.keys.includes(`${oc}:1`) && !b.intel.live.keys.includes(`${oc}:2`) && b.intel.counts.events === 1 && b.intel.counts.groups === 2, `R4 mixed: the outing's playing group and the everyday group are out, the finished group is not (${b.intel.live.keys.length}, events ${b.intel.counts.events})`); }
// an outing of next week, and one of yesterday nobody finished
const nx = (await k.post(`/api/org/${org}/outing`, MGR, { name: "Next Week Open", customCard: { reason: "test scorecard" }, ...LOC, players: [{ id: "n1", name: "Nia Next", hcp: 5, group: "1" }] })).code; await k.post(`/api/org/${org}/outing/${nx}/schedule`, MGR, { startsAt: T + 7 * 24 * HR, tz: "America/Chicago" });
{ const b = await board(), t = await tv(); ok(b.intel.counts.groups === 2 && ![...b.intel.live.keys, ...b.intel.live.waiting].some((x) => x.startsWith(nx)) && t.rows.length === 2, `R5 next week's event is not on the live course or the display (${b.intel.counts.groups}, ${t.rows.length})`); }

// a league the club runs
const day = (n) => new Date(T + n * 86400000).toISOString().slice(0, 10);
const lg = await k.post(`/api/org/${org}/league`, MGR, { name: "Tuesday League", tz: "UTC" }); const LH = { "x-league-admin": lg.adminSecret, "x-league-client": "2" };
const adm = (op, b) => k.post(`/api/league/${lg.code}/admin`, MGR, { op, ...b }, LH);
const sid = (await adm("season.save", { season: { name: "2026", start: day(-30), end: day(60), format: "net", points: [10, 8], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } })).seasons?.[0]?.id;
const wk = (await adm("event.save", { event: { seasonId: sid, date: day(0), holes: 18, name: "Week 4", course: { id: null, name: "Lakeside", where: "WI", teeName: "White", layout: "18", holeNums: course.map((h) => h.num), pars: course.map((h) => h.par), si: course.map((h) => h.si), yards: course.map((h) => h.yards), rating: 70, slope: 120 } } })).events?.[0];
const lj = await k.post(`/api/league/${lg.code}/join`, LEE, { name: "Lee Leaguer", hcp: 10 }); const st = await k.post(`/api/league/${lg.code}/start`, LEE, { eventId: wk?.id }, { "x-league-token": lj.memberToken, "x-league-client": "2" });
ok(st.ok && st.roundCode, `R6 (setup) a golfer starts the club league's week (${st.s} ${st.error || ""} ${st.message || ""})`);
{ const s = await k.ws(`/api/round/${st.roundCode}/connect`); s.send({ type: "identify", pid: st.playerId, sk: st.sk, rid: 1 }); await s.until((m) => m.type === "identified"); for (let h = 1; h <= 2; h++) s.send({ type: "score", playerId: st.playerId, hole: h, strokes: 5 }); await new Promise((x) => setTimeout(x, 300)); s.close(); }
let lk = "";
{ const b = await board(); const g = b.rounds.find((x) => x.src === "league"); lk = b.intel.live.keys.find((x) => x.startsWith(lg.code + ":")) || ""; const og = b.intel.groups.find((x) => x.key === lk);
  ok(g && g.code === lg.code && g.paceOnly && g.name === "Tuesday League · Week 4" && lk && og.hole === 3 && b.intel.counts.bySource.league?.groups === 1 && b.intel.counts.events === 2, `R6 the club league's group is out, on hole 3, and its week is one event (${g?.name}, ${og?.hole}, ${JSON.stringify(b.intel.counts)})`);
  ok(!b._text.includes(st.roundCode) && !/Lee Leaguer/.test(JSON.stringify(b.rounds)) && !Object.keys(g?.positions || {}).length && Object.keys(g?.progress?.[lk.split(":")[1]]?.h || {}).join() === "1,2", `R6 without its round code, names or location; when its holes were scored is recorded`);
  ok((await tv()).rows.length === 3, "R6 and the clubhouse display shows it too"); }
{ const [code, group] = lk.split(":"); r = await k.post(`/api/org/${org}/ranger`, MGR, { code, group, action: "seen", hole: 4 }); const b = await board(); ok(r.ok && b.intel.groups.find((x) => x.key === lk)?.hole === 4 && b.intel.groups.find((x) => x.key === lk)?.holeEvidence === "measured", `R7 staff can record where they saw that group (${r.s} ${r.error || ""})`); }
{ const mine = await k.post("/api/league/create", LEE, { name: "Lee's own league", tz: "UTC", creatorName: "Lee" }); const b = await board(); ok(mine.ok && !b._text.includes("Lee's own league") && (await k.get(`/api/org/${org}/board`, OUT)).s === 403, "R7 a golfer's own league never reaches the club, and an outsider cannot read the board"); }

// consent withdrawn; event ended
r = await k.post(`/api/round/${ev.code}/pace-share`, GOLF, { orgId: org, token: ev.adminToken, on: false });
{ const b = await board(), t = await tv(); ok(r.ok && !b.rounds.some((x) => x.src === "everyday") && b.intel.counts.groups === 2 && !b.intel.counts.bySource.everyday && t.rows.length === 2, `R8 the host stops sharing: the group leaves the board, the counts and the display at once (${b.intel.counts.groups}, ${t.rows.length})`); }
{ const s = await k.get(`/api/org/${org}/board`, null); ok(s.s === 401, "R9 signed out: refused"); }
o1.close(); await k.stop();
console.log(`p15_live: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
