// P13 (workstream D) — the GS2 Test Golf Club experience: simulated course activity, audited reset, and isolation of
// EVERY test-club event (including one held on a real course's ground).
//   A. the simulation is a pure, deterministic function of its settings and the clock (exact values at fixed times)
//   B. who may start / stop it (test-club staff who run the board); never another club; every change is audited
//   C. it appears on the test club's own board and clubhouse display, clearly labelled, and nowhere else: no round
//      object, no other club's board, no public field, no usage counter, no account history
//   D. a test-club event on a real course's ground, played end to end by a tester, reaches none of: the account's
//      history (what statistics and the handicap estimate are computed from), a friend's view, usage counters, the
//      public field at that real course, the real club's own board. A real round at the same course is the control.
//   E. the test club can run an outing, a tournament, a league and a Ryder Cup; the audited reset removes all four,
//      records who / when / what, and touches nothing of an ordinary club
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   npx esbuild worker/sandboxSim.ts --bundle --format=esm --outfile=sandboxsim_bundle.mjs
//   node worker/p13_sandbox_test.mjs
import { seedCourse } from "./_seed.mjs";
import mfpkg from "miniflare";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { simRounds, simGroups, simStrokes, simHoleMin, normSim, simRunning, SIM_CODE, SIM_MAX_MS, sandboxCard } from "../sandboxsim_bundle.mjs";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const PERSIST = mkdtempSync(join(tmpdir(), "p13sbx-"));
const mk = (extra = {}) => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1", ...extra }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const J = async (r) => { const t = await r.text(); try { const d = JSON.parse(t); return { s: r.status, _text: t, ...(d && typeof d === "object" && !Array.isArray(d) ? d : { _v: d }) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const put = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "PUT", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const adm = (p) => mf.dispatchFetch(`${base}${p}`, { headers: { "x-admin-key": "K", "cf-connecting-ip": fip() } }).then(J);
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 40)); } };

// ---------------------------------------------------------------- A. the simulation is deterministic
// P15: the simulation covers every format a club has out at once, starts with the course already busy, makes groups wait
// behind a slow one, and stamps times back from NOW (at 10x / 60x the old stamps made every group look far ahead, so no
// slow group ever showed). The checks below are the same ones as before with the new exact values.
{ const MIN = 60000, T0 = 1_800_000_000_000;
  const cfg = { on: true, startedAt: T0, by: "x", groups: 4, speed: 1 }; const NOW = T0 + 30 * MIN; // simulated minute 120 (the course has been open 90)
  const a = simRounds(cfg, NOW), b = simRounds(cfg, NOW); const O = a.find((r) => r.code === SIM_CODE), E = a.find((r) => r.src === "everyday"), LW = a.find((r) => r.src === "league");
  ok(JSON.stringify(a) === JSON.stringify(b) && SIM_CODE === "GS2SIM" && a.map((r) => r.code).join() === "GS2SIME1,GS2SIM,GS2SIML", `A: the same settings and time always give the same simulated field (${a.map((r) => r.code)})`);
  // group 1: pars 4 5 4 3 4 4 5 4 ... = 14 17 14 11 14 14 17 min -> 101 min for seven holes, so at 120 it is on hole 8 or 9 by the card
  const g = simGroups(cfg, NOW); const card = sandboxCard().holes; const by = (min, n) => { let t = 0, k = 0; while (k < 18 && t + simHoleMin(n, card[k].par) <= min) t += simHoleMin(n, card[k++].par); return { thru: k, frac: (min - t) / simHoleMin(n, card[k].par) }; };
  const g1 = by(120, 1), g2 = by(110, 2), g3 = by(100, 3);
  ok(g.length === 4 && g[0].thru === g1.thru && g[0].hole === g1.thru + 1 && Math.abs(g[0].frac - g1.frac) < 1e-9 && g[1].thru === g2.thru && Math.abs(g[1].frac - g2.frac) < 1e-9, `A: groups 1 and 2 (10 minutes behind) are exactly where their pace puts them after 120 and 110 minutes (${g[0].thru}/${g[0].frac.toFixed(3)}, ${g[1].thru}/${g[1].frac.toFixed(3)})`);
  ok(Math.abs(simHoleMin(3, 4) - 18.2) < 1e-9 && simHoleMin(1, 3) === 11 && g[2].thru === g3.thru && Math.abs(g[2].frac - g3.frac) < 1e-9, "A: group 3 is the slow group (18.2 minutes on a par 4)");
  ok(g[3].thru < by(90, 4).thru && g[3].thru <= g[2].thru && g[3].holeStartMs.every((t, i) => t >= g[2].holeStartMs[i] + (g[2].holeEndMs[i] - g[2].holeStartMs[i]) * 0.55 - 1), "A: group 4 waits behind it: it never starts a hole before group 3 is clear, and is behind its own pace");
  ok(a.every((r) => r.simulated === true && r.state.simulated === true && /^Simulated (outing|everyday group|league week)$/.test(r.name) && r.state.env === "test" && r.state.orgId === "gss-test-club" && r.state.courseName === "GS2 Test Golf Club" && r.state.players.every((p) => /^Sim /.test(p.name) && p.simulated === true)) && a.reduce((n, r) => n + r.state.players.length, 0) === 16 && Object.values(O.state.groupNames).join() === "Group 1,Group 2",
    "A: every golfer is named \"Sim ...\", every event \"Simulated ...\", on the test course, in the test environment");
  ok(E.state.scores.sim1a[1] === simStrokes(1, 0, 1, 4) && Object.keys(E.state.scores.sim1a).length === g1.thru && Object.keys(O.state.scores.sim3a).length === g3.thru && [3, 4, 5, 6].includes(E.state.scores.sim1a[1]), `A: scores exist only for completed holes and are the deterministic strokes for that golfer and hole (${E.state.scores.sim1a[1]})`);
  const p2 = O.positions.sim2a, h2 = g[1].hole; ok(p2.hole === h2 && p2.simulated === true && Math.abs(p2.lat - 43.2204) < 0.02 && Math.abs(p2.lng + 89.7012) < 0.02 && O.progress["2"].h["1"].c === T0 + 30 * MIN - 110 * MIN + 14 * MIN && O.progress["2"].h["2"].gf === O.progress["2"].h["1"].c && !Object.keys(E.positions).length && !Object.keys(LW.positions).length,
    "A: an event group's position is on the test course, on its current hole, and its hole times are the simulated ones; everyday and league groups carry no position, as with real golfers");
  const fast = { ...cfg, speed: 60 }; const gf = simGroups(fast, T0 + 30 * 1000); // 30 real seconds at 60x = 30 simulated minutes
  ok(JSON.stringify(gf.map((x) => [x.thru, x.hole])) === JSON.stringify(g.map((x) => [x.thru, x.hole])), "A: at 60x, 30 seconds show what 30 minutes show at 1x");
  { const f = simRounds(fast, T0 + 30 * 1000).find((r) => r.code === SIM_CODE); ok(T0 + 30 * 1000 - f.progress["2"].h["1"].c === 96 * MIN && NOW - O.progress["2"].h["1"].c === 96 * MIN, "A: a hole finished 96 simulated minutes ago is stamped 96 minutes ago at every speed"); }
  const end = simGroups(cfg, T0 + 7 * 3600_000);
  ok(end.every((x) => x.done && x.thru === 18) && simRunning(cfg, NOW) === true && simRunning(cfg, T0 + 7 * 3600_000) === false && simRounds(cfg, T0 + 7 * 3600_000).length === 0 && simRunning(cfg, T0 + SIM_MAX_MS + 1) === false, "A: every group finishes 18 holes, and the simulation is over when the last one has (never later than eight hours)");
  ok(simRounds({ ...cfg, on: false }, NOW).length === 0 && simRounds(null, T0).length === 0 && normSim({ startedAt: T0, on: true, groups: 99, speed: 7 }).groups === 12 && normSim({ startedAt: T0, on: true, groups: 99, speed: 7 }).speed === 1 && normSim({ on: true }) === null, "A: switched off, or with no record, there is nothing; out-of-range stored settings are clamped"); }

// ---------------------------------------------------------------- setup
const OWN = await acct("Owner"), GOLF = await acct("Golfer"), FRIEND = await acct("Friend");
await mf.dispose(); mf = mk({ PLATFORM_OWNERS: OWN.id }); await mf.ready;
const SBO = "gss-test-club";
const tc = await J(await post("/api/org/test-club", OWN, {}));
const cid = tc.course.id, NAME = "GS2 Test Golf Club";
const card = await J(await get(`/api/courses/${cid}`, OWN)); const white = card.tees.find((t) => t.name === "White").holes;
const joinAs = async (name, role) => { const a = await acct(name); const inv = await J(await post(`/api/org/${SBO}/invite`, OWN, { role })); const r = await J(await post(`/api/org/${SBO}/accept`, a, { code: inv.code })); if (!r.ok) throw new Error("join failed " + r._text); return a; };
const STAFF = await joinAs("Staff", "manager"), SHOP = await joinAs("Pro shop", "proshop"), VIEWER = await joinAs("Viewer", "viewer");
const ORD = (await J(await post("/api/org/create", GOLF, { name: "Ordinary Golf Club" }))).orgId;
const oc = await seedCourse(mf, { name: "Ordinary Park Golf Club", where: "Anytown, WI", lat: 44.2, lng: -88.3, holes: white, tees: [{ name: "White", holes: white }] });
ok(tc.ok && cid && ORD && oc.id, "setup: the test club with its course, and an ordinary club with a real catalog course");
const sim = (org, a, b) => post(`/api/org/${org}/sim`, a, b).then(J);
const board = (org, a) => get(`/api/org/${org}/board`, a).then(J);
const orgView = (org, a) => get(`/api/org/${org}/get`, a).then(J);
const stats0 = await adm("/api/admin/stats");

// ---------------------------------------------------------------- B. who may run it
{ const none = await sim(SBO, null, { action: "start", groups: 4, speed: 60 }), golfer = await sim(SBO, GOLF, { action: "start", groups: 4, speed: 60 }), viewer = await sim(SBO, VIEWER, { action: "start", groups: 4, speed: 60 });
  ok(none.s === 401 && golfer.s === 403 && viewer.s === 403, `B: signed out, a golfer who is not in the test club, and a view-only member cannot start the simulation (${none.s}/${golfer.s}/${viewer.s})`);
  const other = await sim(ORD, GOLF, { action: "start", groups: 4, speed: 60 });
  ok(other.s === 403 && other.error === "test-club-only", `B: an ordinary club's owner cannot start a simulation on their own club (${other.s} ${other.error})`);
  const bad1 = await sim(SBO, STAFF, { action: "start", groups: 0, speed: 60 }), bad2 = await sim(SBO, STAFF, { action: "start", groups: 4, speed: 1000 }), bad3 = await sim(SBO, STAFF, { action: "start", groups: 13, speed: 1 }), bad4 = await sim(SBO, STAFF, { action: "explode" });
  ok(bad1.s === 400 && bad2.s === 400 && bad3.s === 400 && bad4.s === 400, "B: settings outside 1-12 groups and the 1x / 10x / 60x speeds are refused, as is an unknown action");
  const b0 = await board(SBO, STAFF);
  ok(b0.s === 200 && !b0._text.includes("GS2SIM") && !b0._text.includes("Simulated"), "B: after all those refusals nothing simulated is on the board"); }

// ---------------------------------------------------------------- C. on the test club's views only
const t0 = Date.now();
const started = await sim(SBO, SHOP, { action: "start", groups: 5, speed: 60 });
ok(started.s === 200 && started.ok === true && started.sim.on === true && started.sim.running === true && started.sim.groups === 5 && started.sim.speed === 60 && started.sim.by === SHOP.id && started.sim.startedAt >= t0, "C: pro-shop staff of the test club start 5 simulated groups at 60x");
{ const rp = await J(await get(`/api/org/${SBO}/reports?days=7`, STAFF)); ok(rp.s === 200 && !/GS2SIM|Simulated/.test(JSON.stringify(rp)) && rp.report.people.visits === 0, "C: and never in a report (P18A): a report is what was played"); }
{ const b = await board(SBO, STAFF); const r = (b.rounds || []).find((x) => x.code === "GS2SIM");
  ok(!!r && r.name === "Simulated outing" && r.simulated === true && r.state.simulated === true && ["everyday", "league", "outing"].every((x) => b.rounds.some((y) => y.src === x && y.simulated === true && /^Simulated /.test(y.name))) && r.state.players.length >= 4 && r.state.players.every((p) => /^Sim /.test(p.name)) && r.state.courseName === NAME, `C: the test club's board carries the simulated field, labelled as simulated (${r && r.state.players.length} golfers)`);
  ok(!!r && Object.keys(r).every((k) => !k.startsWith("_")) && Object.values(r.positions).every((p) => p.simulated === true && Math.abs(p.lat - 43.2204) < 0.02), "C: its positions are on the test course and marked simulated; no server-only field leaves");
  ok(b.rounds.filter((x) => x.simulated).reduce((n, x) => n + x.state.players.length, 0) === 20 && b.intel.counts.groups === 5 && b.intel.counts.golfers === 20 && b.intel.live.keys.length === 5, `C: the board shows the five foursomes that were started, and the counts agree (${b.intel.counts.groups}/${b.intel.counts.golfers})`);
  { const mk1 = await J(await post(`/api/org/${SBO}/ranger`, SHOP, { code: "GS2SIM", group: "3", action: "contacted" })), bad = await J(await post(`/api/org/${SBO}/ranger`, SHOP, { code: "GS2SIME9", group: "\u2014", action: "contacted" })); const b2 = await board(SBO, STAFF);
    ok(mk1.ok && JSON.stringify(b2.ranger || {}).includes("GS2SIM:3"), `C: staff can mark a simulated group as contacted, to test alerts (${mk1.s} ${mk1.error || ""})`); void bad; }
  const v = await board(SBO, VIEWER); ok(v.s === 200 && v._text.includes("GS2SIM"), "C: a view-only member of the test club sees it too");
  ok(b.intel && typeof b.intel === "object", "C: the board's operational summary is computed with it"); }
// the clubhouse display (public key route): anonymous groups only
const key = await J(await post(`/api/org/${SBO}/tv-key`, STAFF, {}));
{ const tv = await J(await get(`/api/org/${SBO}/tv`, null, { "x-tv-key": key.key })); const n = Array.isArray(tv.rows) ? tv.rows.length : -1;
  ok(key.ok && typeof key.key === "string" && tv.s === 200 && n === 5, `C: the test club's clubhouse display shows the same five simulated groups (${n})`);
  ok(!/Sim [A-Z]/.test(tv._text) && !tv._text.includes("GS2SIM") && !/"lat"|"lng"/.test(tv._text), "C: the display payload stays anonymous (no names, codes or coordinates)");
  ok(tv.simulated === true && tv.notes[0] === "Simulated groups are shown for testing. They are not real golfers.", "C: the display itself says the groups are simulated");
  const wrong = await J(await get(`/api/org/${SBO}/tv`, null, { "x-tv-key": "nope" })); ok(wrong.s === 403, "C: a wrong display key shows nothing"); }
// nowhere else
{ const ob = await board(ORD, GOLF), gb = await board(SBO, GOLF);
  ok(ob.s === 200 && !ob._text.includes("GS2SIM") && !ob._text.includes("Simulated") && gb.s === 403, `C: an ordinary club's board has nothing simulated, and a non-member cannot read the test club's board (${ob.s}/${gb.s})`);
  const rr = await J(await get("/api/round/GS2SIM", OWN)), rg = await J(await get("/api/round/GS2SIM", null)), jn = await J(await get("/api/outing/GS2SIM/join-info", null));
  ok(rr.s === 404 && rg.s === 404 && jn.managed === false, `C: there is no round behind the simulation: nothing to open, join or score (${rr.s}/${rg.s})`);
  const f = await adm(`/api/clubhouse?lat=43.2204&lng=-89.7012`), f2 = await adm(`/api/clubhouse?lat=44.2&lng=-88.3`);
  ok(Array.isArray(f.rounds) && !f._text.includes("GS2SIM") && !f._text.includes("Sim ") && !f2._text.includes("GS2SIM"), "C: the public field at the test course's location, and at a real course, shows nothing simulated");
  const s1 = await adm("/api/admin/stats"); const tot = (x, k) => Number((x.totals || {})[k] || 0);
  ok(tot(s1, "round") === tot(stats0, "round") && tot(s1, "players") === tot(stats0, "players"), "C: usage counters did not move");
  const me = await J(await get("/api/account/me", SHOP)); ok(!(me.rounds || []).length && !(me.testRounds || []).length, "C: nothing was added to the account that started it"); }
// stop
{ const viewer = await sim(SBO, VIEWER, { action: "stop" }), golfer = await sim(SBO, GOLF, { action: "stop" });
  ok(viewer.s === 403 && golfer.s === 403 && (await board(SBO, STAFF))._text.includes("GS2SIM"), "C: a view-only member and a non-member cannot stop it");
  const st = await sim(SBO, STAFF, { action: "stop" });
  ok(st.ok === true && st.sim.on === false && st.sim.running === false && st.sim.stoppedBy === STAFF.id, "C: staff stop it");
  const b = await board(SBO, STAFF), tv = await J(await get(`/api/org/${SBO}/tv`, null, { "x-tv-key": key.key }));
  ok(!b._text.includes("GS2SIM") && Array.isArray(tv.rows) && tv.rows.length === 0 && !("simulated" in tv) && !tv.notes.some((n) => /Simulated/.test(n)), `C: once stopped it is gone from the board and the display (${tv.rows && tv.rows.length})`);
  ok(!JSON.stringify(b.ranger || {}).includes("GS2SIM") && b.intel.counts.groups === 0 && !b.intel.live.keys.length, "C: its contact marks and its counts went with it");
  const again = await sim(SBO, STAFF, { action: "stop" }); ok(again.ok === true && again.already === true, "C: stopping twice is harmless");
  const v = await orgView(SBO, STAFF); const au = v.testAudit || [];
  ok(au.length === 2 && au[0].action === "sim-stop" && au[0].by === STAFF.id && au[1].action === "sim-start" && au[1].by === SHOP.id && au[1].detail.groups === 5 && au[1].detail.speed === 60 && au[0].at >= au[1].at && au[1].at >= t0, `C: the audit trail records who started and who stopped it, and when (${au.map((x) => x.action).join(",")})`);
  const ov = await orgView(ORD, GOLF); ok(ov.s === 200 && !("testAudit" in ov) && !("sim" in ov), "C: an ordinary club's view carries neither a simulation nor a test audit trail"); }

// ---------------------------------------------------------------- D. a test-club event on a REAL course's ground
const REAL = { courseId: oc.id, courseName: "Ordinary Park Golf Club", lat: 44.2, lng: -88.3, course: white, teeName: "White" };
const mint = async (code, a) => J(await post(`/api/round/${code}/sandbox-pass`, a, {}));
const openSock = async (code, q) => { const r = await mf.dispatchFetch(`${base}/api/round/${code}/connect?caps=delta${q || ""}`, { headers: { Upgrade: "websocket" } }); const o = { status: r.status, ws: r.webSocket || null, inbox: [] }; if (o.ws) { o.ws.accept(); o.ws.send(JSON.stringify({ type: "identify", pid: "", rid: 1 })); o.ws.addEventListener("message", (e) => { try { o.inbox.push(JSON.parse(e.data)); } catch { /* */ } }); } return o; };
const scoresP = Object.fromEntries(white.map((h) => [h.num, h.par + 1]));
const EV = await J(await post(`/api/org/${SBO}/outing`, STAFF, { name: "Zqx Test Day", ...REAL }));
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
// the tester registers through the event's own link, is assigned a group and redeems a scoring credential (the real journey)
const link = (await J(await post(`/api/org/${SBO}/outing/${EV.code}/registration`, STAFF, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }))).regLinkId;
const pubG = await J(await post("/api/reg/resolve", GOLF, { regLinkId: link })), pubN = await J(await post("/api/reg/resolve", null, { regLinkId: link })), sgG = await J(await post("/api/reg/signup", GOLF, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "Outsider" }] }));
ok(pubG.ok !== true && !pubG.event && pubN.ok !== true && !pubN.event && sgG.ok !== true, "D: the test event's registration link does not resolve, and takes no sign-up, for a guest or a golfer who is not a tester");
const pub = (await J(await post("/api/reg/resolve", STAFF, { regLinkId: link }))).event.pub;
await post("/api/reg/signup", STAFF, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "Zqxtester" }] });
const regs = await J(await get(`/api/org/${SBO}/outing/${EV.code}/registrations?status=registered&limit=5`, STAFF)); const gid = regs.registrations[0].golfers[0].id;
const asg = await J(await post(`/api/org/${SBO}/outing/${EV.code}/scoring/assign`, STAFF, { golferId: gid, group: "1" }));
const red = await J(await post("/api/reg/claim", STAFF, { orgId: SBO, pub, golferId: gid, secret: asg.secret, recovery: "dev-p13-aaaaaaaaaaaa" }));
ok(regs.counts.registered === 1 && asg.pid && red.ok && red.sk, "D: (setup) exactly the tester is registered, assigned to a group and holds a scoring credential");
const PID = asg.pid;
ok(EV.ok && EV.env === "test" && EV.code, `D: (setup) the test club creates an outing on a real course's ground (${EV.s} ${EV.error || EV.env})`);
{ const g = await J(await get(`/api/round/${EV.code}`, null)), g2 = await J(await get(`/api/round/${EV.code}`, GOLF)), sock = await openSock(EV.code), mg = await mint(EV.code, GOLF);
  ok(g.s === 403 && g.error === "sandbox-auth" && !g.players && g2.s === 403 && sock.status === 403 && mg.s === 403, `D: it is closed to a guest and to a signed-in golfer who is not a tester: state, socket and pass (${g.s}/${g2.s}/${sock.status}/${mg.s})`);
  const m = await mint(EV.code, STAFF); const s = await openSock(EV.code, `&sbt=${m.ticket}`);
  ok(m.ok && s.status === 101, `D: a tester opens it with an account-bound pass and a connect ticket (${m.s}/${s.status})`);
  s.ws.send(JSON.stringify({ type: "identify", pid: PID, sk: red.sk }));
  await until(() => s.inbox.some((m) => m.type === "session" || m.type === "state" || m.state));
  for (const h of white) s.ws.send(JSON.stringify({ type: "score", playerId: PID, hole: h.num, strokes: h.par + 1 }));
  const pm = await mint(EV.code, STAFF);
  const done = await until(async () => { const st = await J(await get(`/api/round/${EV.code}?sbx=${pm.pass}`, STAFF)); return st.scores && st.scores[PID] && Object.keys(st.scores[PID]).length === 18 ? st : null; });
  ok(!!done && done.env === "test", "D: the tester plays all 18 holes of the test event");
  try { s.ws.close(); } catch { /* */ } }
// control: the same tester plays a REAL everyday round at the same real course
const Q = await J(await post("/api/round", STAFF, { name: "Real round", courseName: REAL.courseName, courseId: oc.id, lat: 44.2, lng: -88.3, players: [{ id: "p1", name: "Staff", hcp: 10 }], course: white, teeName: "White" }));
const upT = await J(await put("/api/account/round", STAFF, { code: EV.code, me: PID, savedAt: Date.now(), endedAt: Date.now(), name: "Zqx Test Day", courseName: REAL.courseName, courseId: oc.id, course: white, players: [{ id: PID, name: "Zqxtester", hcp: 10 }], scores: { [PID]: scoresP }, env: "prod", source: "casual" }));
const upQ = await J(await put("/api/account/round", STAFF, { code: Q.code, me: "p1", savedAt: Date.now(), endedAt: Date.now(), name: "Real round", courseName: REAL.courseName, courseId: oc.id, course: white, players: [{ id: "p1", name: "Staff", hcp: 10 }], scores: { p1: scoresP }, env: "prod", source: "casual" }));
{ const me = await J(await get("/api/account/me", STAFF));
  ok(Q.code && upQ.ok !== false && (me.rounds || []).some((r) => r.code === Q.code), `D: (control) the tester's real round at that course is in their history (${upQ.s})`);
  ok(!(me.rounds || []).some((r) => r.code === EV.code) && !JSON.stringify(me.rounds || []).includes("Zqx"), `D: the test event is NOT in the tester's history, which statistics and the handicap estimate are computed from, even when the device claims it is a real round (upload ${upT.s} ${upT.error || ""})`);
  const prodKeys = Object.keys(me).filter((k) => !["testRounds", "_text", "s"].includes(k)); const blob = JSON.stringify(Object.fromEntries(prodKeys.map((k) => [k, me[k]])));
  ok(!blob.includes(EV.code) && blob.includes(Q.code), "D: nothing else in the account record (handicap, statistics, preferences) refers to the test event");
  const outsider = await J(await put("/api/account/round", GOLF, { code: EV.code, me: "p1", savedAt: Date.now(), endedAt: Date.now(), name: "Mine", courseName: REAL.courseName, course: white, players: [{ id: "p1", name: "G", hcp: 10 }], scores: { p1: scoresP }, env: "prod", source: "casual" })); const gm = await J(await get("/api/account/me", GOLF));
  ok(outsider.s === 403 && !(gm.rounds || []).some((r) => r.code === EV.code), `D: a golfer who is not a tester cannot put the test event into their own history (${outsider.s})`);
  // GAP-4d — an ACCEPTED friend with rounds and statistics shared (a one-sided partner add answers 403 and proves nothing)
  const fr = await J(await post("/api/friends/request", FRIEND, { code: STAFF.id })), acc = await J(await post("/api/friends/respond", STAFF, { id: FRIEND.id, accept: true })), pv = await J(await put("/api/friends/privacy", STAFF, { rounds: true, stats: true }));
  const fv = await J(await get(`/api/friends/view/${STAFF.id}`, FRIEND)), fc = await J(await get(`/api/account/card/${STAFF.id}`, FRIEND));
  ok(fr.ok === true && acc.ok === true && pv.ok === true && fv.s === 200 && fc.s === 200 && Array.isArray(fv.rounds) && fv.rounds.length === 1 && fv.rounds[0].courseName === REAL.courseName && fv.stats.rounds === 1, `D: (control) an accepted friend with sharing on sees the tester's one real round (${fr.s}/${acc.s}/${fv.s}/${fc.s}; ${JSON.stringify(fv.rounds || fv._text).slice(0, 120)})`);
  ok(!fv._text.includes(EV.code) && !fv._text.includes("Zqx") && !fc._text.includes(EV.code) && !fc._text.includes("Zqx") && fc._text.includes(REAL.courseName), "D: that friend's view and card show nothing of the test event");
  let s1 = null; const tot = (x, k) => Number((x.totals || {})[k] || 0);
  await until(async () => { s1 = await adm("/api/admin/stats"); return tot(s1, "round") > tot(stats0, "round"); });
  ok(tot(s1, "round") - tot(stats0, "round") === 1 && tot(s1, "players") - tot(stats0, "players") === 1, `D: usage counters moved by the real round only (rounds +${tot(s1, "round") - tot(stats0, "round")}, players +${tot(s1, "players") - tot(stats0, "players")})`);
  const f = await adm(`/api/clubhouse?lat=44.2&lng=-88.3`);
  ok(Array.isArray(f.rounds) && f._text.includes(Q.code) && !f._text.includes(EV.code) && !f._text.includes("Zqx"), "D: the public field at the real course lists the real round and not the test event");
  const ob = await board(ORD, GOLF); ok(ob.s === 200 && !ob._text.includes(EV.code) && !ob._text.includes("Zqx"), "D: the real club's own board (its course-management view) shows nothing of the test event");
  const cs = await J(await get(`/api/courses/${oc.id}`, GOLF)), list = await adm("/api/admin/courses");
  ok(cs.s === 200 && cs.name === "Ordinary Park Golf Club" && JSON.stringify(cs.tees) === JSON.stringify((await J(await get(`/api/courses/${oc.id}`, STAFF))).tees) && !list._text.includes("Zqx"), "D: the real course's catalog record is unchanged by the test event");
  const tb = await board(SBO, STAFF); ok(tb._text.includes(EV.code) && (tb.rounds || []).some((r) => r.code === EV.code && r.state.players.some((p) => p.name === "Zqxtester")), "D: (control) the test club's own board does show its tester-only event");
  const tv = await J(await get(`/api/org/${SBO}/tv`, null, { "x-tv-key": key.key }));
  // P15: finished groups leave the live views (before: a finished group stayed on the display). The same display showing a
  // PLAYING group of a tester-only event anonymously is checked in worker/p12f_integration_test.mjs.
  ok(tv.s === 200 && Array.isArray(tv.rows) && tv.rows.length === 0 && !tv._text.includes("Zqx") && !tv._text.includes(EV.code), `D: the test club's clubhouse display, names nobody, and a group that has finished its 18 holes is no longer on it (${tv.rows && tv.rows.length} rows)`);
  const otv = await J(await get(`/api/org/${ORD}/tv`, null, { "x-tv-key": key.key })); ok(otv.s === 403, "D: the test club's display key opens no other club's display"); }

// ---------------------------------------------------------------- E. four kinds of test competition, and the audited reset
const tcourse = { name: NAME, id: cid, where: card.where, teeName: "White", holeNums: white.map((h) => h.num), pars: white.map((h) => h.par), si: white.map((h) => h.si), yards: white.map((h) => h.yards), tees: card.tees };
const TT = await J(await post(`/api/org/${SBO}/tournament`, STAFF, { cfg: { name: "Zqx Test Open", course: tcourse }, lat: tc.course.lat, lng: tc.course.lng }));
const LG = await J(await post(`/api/org/${SBO}/league`, STAFF, { name: "Zqx Test League", tz: "America/Chicago" }));
const CP = await J(await post(`/api/org/${SBO}/cup`, STAFF, { cfg: { name: "Zqx Test Cup" } }));
ok(TT.ok && TT.env === "test" && LG.ok && LG.env === "test" && CP.ok && CP.env === "test", `E: the test club creates a tournament, a league and a Ryder Cup, all in the test environment (${TT.env}/${LG.env}/${CP.env})`);
{ const comps = await J(await get(`/api/org/${SBO}/competitions`, STAFF));
  ok(comps.ok && comps.competitions.some((c) => c.type === "league" && c.code === LG.code && c.env === "test") && comps.competitions.some((c) => c.type === "cup" && c.code === CP.code && c.env === "test"), "E: the league and the Cup are listed in the test club's Course Management");
  const tg = await J(await get(`/api/tournament/${TT.code}`, null)); ok(tg.s === 404, `E: the test tournament is not found by the public (${tg.s})`);
  const con = await J(await post(`/api/org/${SBO}/cup/${CP.code}/console`, VIEWER, {})), conG = await J(await post(`/api/org/${SBO}/cup/${CP.code}/console`, GOLF, {}));
  ok(con.s === 403 && conG.s === 403, "E: a view-only member and a non-member cannot open the test Cup's organizer console"); }
// an ordinary club's competitions: the controls the reset must not touch
const OL = await J(await post(`/api/org/${ORD}/league`, GOLF, { name: "Ordinary League", tz: "America/Chicago" }));
const OC = await J(await post(`/api/org/${ORD}/cup`, GOLF, { cfg: { name: "Ordinary Cup" } }));
const OO = await J(await post(`/api/org/${ORD}/outing`, GOLF, { name: "Club Day", ...REAL, players: [{ id: "p1", name: "Pat", hcp: 10 }] }));
ok(OL.ok && OL.env === "prod" && OC.ok && OO.code, "E: (control) an ordinary club has a league, a Cup and an outing of its own");
const lgBefore = await J(await get(`/api/league/${LG.code}/info`, STAFF)), cupBefore = await J(await get(`/api/cup/${CP.code}`, STAFF));
ok(lgBefore.s === 200 && cupBefore.s === 200, `E: (control) before the reset the test league and Cup exist (${lgBefore.s}/${cupBefore.s})`);
await sim(SBO, STAFF, { action: "start", groups: 2, speed: 10 });
{ const rv = await J(await post(`/api/org/${SBO}/reset`, VIEWER, {})), rg = await J(await post(`/api/org/${SBO}/reset`, GOLF, {})), ro = await J(await post(`/api/org/${ORD}/reset`, GOLF, {}));
  const v = await orgView(SBO, STAFF);
  ok(rv.s === 403 && rg.s === 403 && ro.s === 403 && ro.error === "reset-only-on-test-org" && (v.events || []).length === 4 && !(v.testAudit || []).some((x) => x.action === "reset"), `E: a view-only member and a non-member cannot reset the test club, an ordinary club cannot be reset at all, and nothing was removed or logged (${rv.s}/${rg.s}/${ro.s})`); }
const tR = Date.now();
const rs = await J(await post(`/api/org/${SBO}/reset`, STAFF, {}));
ok(rs.ok === true && [EV.code, TT.code, LG.code, CP.code].every((c) => rs.retired.includes(c)) && rs.retired.length === 4, `E: staff reset the test club: the outing, tournament, league and Cup are all removed (${rs.s} ${rs.error || ""} ${JSON.stringify(rs.retired)})`);
{ const v = await orgView(SBO, STAFF); const e = (v.testAudit || [])[0];
  ok(!!e && e.action === "reset" && e.by === STAFF.id && e.at >= tR && e.at <= Date.now(), `E: the reset is audited: who (${e && e.by === STAFF.id}) and when`);
  const types = (e ? e.detail.events : []).map((x) => `${x.type}:${x.code}`).sort();
  ok(!!e && JSON.stringify(types) === JSON.stringify([`cup:${CP.code}`, `league:${LG.code}`, `outing:${EV.code}`, `tournament:${TT.code}`].sort()) && e.detail.events.find((x) => x.code === EV.code).name === "Zqx Test Day" && e.detail.retired.length === 4 && e.detail.simulationStopped === true,
    `E: ...and exactly what was removed: the four events by type, code and name, and the running simulation (${types.join(" ")})`);
  ok(JSON.stringify(rs.audit) === JSON.stringify(e) && (v.events || []).length === 0 && v.sim && v.sim.on === false, "E: the reset's own answer carries the same audit entry; the event list is empty and the simulation is off");
  const lg = await J(await get(`/api/league/${LG.code}/info`, STAFF)), cp = await J(await get(`/api/cup/${CP.code}`, STAFF)), ev = await J(await get(`/api/round/${EV.code}?sbx=${(await mint(EV.code, STAFF)).pass}`, STAFF)), tt = await J(await get(`/api/tournament/${TT.code}`, STAFF));
  ok(lg.s === 404 && cp.s === 404 && ev.s === 410 && tt.s === 404, `E: afterwards the test league, Cup, outing and tournament are gone (${lg.s}/${cp.s}/${ev.s}/${tt.s})`);
  const ol = await J(await get(`/api/league/${OL.code}/info`, GOLF)), ocp = await J(await get(`/api/cup/${OC.code}`, GOLF)), oo = await J(await get(`/api/round/${OO.code}`, null)), q = await J(await get(`/api/round/${Q.code}`, null)), ov = await orgView(ORD, GOLF);
  ok(ol.s === 200 && ocp.s === 200 && oo.s === 200 && q.s === 200 && (ov.events || []).length === 3, `E: the ordinary club's league, Cup and outing, and the tester's real round, are untouched (${ol.s}/${ocp.s}/${oo.s}/${q.s}; ${(ov.events || []).length} events)`);
  const me = await J(await get("/api/account/me", STAFF)); ok((me.rounds || []).some((r) => r.code === Q.code), "E: the tester's real history is untouched");
  const again = await J(await post(`/api/org/${SBO}/reset`, STAFF, {})); const v2 = await orgView(SBO, STAFF);
  ok(again.ok === true && again.retired.length === 0 && v2.testAudit[0].action === "reset" && v2.testAudit[0].detail.events.length === 0 && v2.testAudit.filter((x) => x.action === "reset").length === 2, "E: a second reset removes nothing and is logged as removing nothing"); }

await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`P13 sandbox experience (simulation, audited reset, isolation): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
