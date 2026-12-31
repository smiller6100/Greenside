// P13 — ROLLBACK SAFETY FOR PRIVACY, proven with the real earlier release on ONE storage:
//   the current build writes every new choice; the earlier release with the prepared patch (tools/rollback) runs on that
//   data; then the current build again. Bare b9729a6 is run once as well, to show why the patch exists.
//   A. upgrade: accounts made on the earlier release keep their two switches; everything new that shows golf is off
//   B. rolled back (patched): "find me" off still holds, for the picker and for requests; nothing switched off is shown;
//      handicap, scorecards and friends lists, which that release does not know, are not shown at all; plans and
//      invitations open nothing; a simulator round is in no outdoor figure; a competitive round still has no club
//      suggestions; a league card waiting for the commissioner cannot be approved by its own golfer
//   C. a choice changed during the rollback counts, both ways
//   D. forward again: every choice is what it was, plus what was changed meanwhile; plans are back; a scorecard edited
//      during the rollback does not claim somebody compared it
// Needs the b9729a6 commit (fetched alone when the checkout is shallow). It never reports a pass it did not earn.
import { execSync } from "node:child_process"; import { existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
import { kit, holes } from "./p13_kit.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL: " + m); } };
console.log("P13 privacy across upgrade, rollback and forward recovery");
const NEW = "worker_bundle.mjs", BARE = "p13rb_bare_worker_bundle.mjs", SAFE = "p13rb_safe_worker_bundle.mjs", W = mkdtempSync(join(tmpdir(), "p13rb-")), sh = (c) => execSync(c, { stdio: ["ignore", "pipe", "pipe"], shell: "/bin/bash" }).toString();
const bundle = (dir, out) => { if (!existsSync(join(dir, "node_modules"))) symlinkSync(join(process.cwd(), "node_modules"), join(dir, "node_modules")); sh(`npx esbuild "${dir}/worker/index.ts" --bundle --format=esm --outfile="${process.cwd()}/${out}" --log-level=error`); };
let built = ""; try { rmSync(BARE, { force: true }); rmSync(SAFE, { force: true });
  built = sh(`ONLY=greenside bash tools/rollback/build.sh "${W}/safe"`); bundle(join(W, "safe", "greenside"), SAFE);
  sh(`mkdir -p "${W}/bare" && git -C "$(git rev-parse --show-toplevel)" archive b9729a67344b7780b4a414a8039c4c68d24ce306 greenside/worker greenside/src | tar -x -C "${W}/bare"`); bundle(join(W, "bare", "greenside"), BARE);
} catch (e) { console.log("  " + String(e.stderr || e).slice(0, 400)); }
ok(existsSync(SAFE) && existsSync(BARE) && /PRIVACY GUARD OK/.test(built), "the prepared rollback applies to b9729a6, builds, and passes the privacy guard"); if (FAIL) { console.log(`\nP13 rollback: ${PASS} passed, ${FAIL} failed`); process.exit(1); }

const K = await kit({ bundle: BARE }); const { get, post, put } = K; const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ANA = await K.signup("ana_golf", "Ana Ruiz"), BEN = await K.signup("ben_golf", "Ben Ross"), EVE = await K.signup("eve_golf", "Eve Stone"), CAL = await K.signup("cal_golf", "Cal Dunn");
const snap = (code, at, s, x = {}) => ({ code, me: "p1", savedAt: at, endedAt: at, name: "Round " + code, courseName: "Zqx " + code, course: holes(), players: [{ id: "p1", name: "A", hcp: 10 }], scores: { p1: Object.fromEntries(holes().map((h) => [h.num, s])) }, formats: { gross: true }, ...x }), T0 = Date.parse("2026-06-01T12:00:00Z");
await K.befriend(BEN, ANA); await put("/api/account/round", ANA, snap("RBK1", T0, 5)); await put("/api/friends/privacy", ANA, { stats: true });
const priv = async (a) => (await get("/api/friends", a)).privacy, view = (v, o) => get(`/api/friends/view/${o.id}`, v), find = (u, a) => get(`/api/account/find?u=${u}`, a), ask = (u, a) => post("/api/friends/request", a, { username: u });

// ---- A ----
await K.start(NEW);
{ const p = await priv(ANA); ok(p.stats === true && p.rounds === false && p.find === true && !p.hcp && !p.cards && !p.friends, `A: after the upgrade her two switches are as she left them and everything new that shows golf is off (${JSON.stringify(p)})`); const v = await view(BEN, ANA); ok(v.stats && !v.rounds && !v.hcp, "A: and Ben sees exactly what he saw"); }
const SET = { find: false, friends: true, hcp: true, stats: true, rounds: false, cards: true }; await put("/api/friends/privacy", ANA, SET); await put("/api/friends/privacy", CAL, { find: false });
const sim = await put("/api/account/round", ANA, snap("SIMRB", T0 + 864e5, 3, { sim: { v: 1, holes: 18, course: holes(), scores: Object.fromEntries(holes().map((h) => [h.num, 3])), stats: {} } }));
const plan = (await post("/api/play", ANA, { holes: 18, date: day(3), people: [{ friend: BEN.id }] })).plan, inv = await post("/api/invite", ANA, { to: `#/play/${plan.id}`, key: "K".repeat(20) });
const comp = await post("/api/round", ANA, { name: "C", courseName: "Pine", players: [{ id: "p1", name: "Ana", hcp: 0 }], course: holes(), noClubAssist: true });
const adminH = { "x-admin-key": "K" }; const seed = await post("/api/round", BEN, { name: "S", courseName: "Rollback Card Club", courseWhere: "Testville, WI", lat: 43.2, lng: -88.2, course: holes(), tees: [{ name: "White", total: 6300, holes: holes() }], teeName: "White", defaultTee: "White", players: [] });
await K.catalog("upsert", { source: "scan-user", name: "Rollback Card Club", where: "Testville, WI", lat: 43.2, lng: -88.2, holes: holes(), tees: [{ name: "White", total: 6300, holes: holes() }], defaultTee: "White" });
let cid = null; for (let i = 0; i < 100 && !cid; i++) { cid = ((await get("/api/courses/search?q=rollback", BEN)).courses || []).find((c) => /Rollback Card/.test(c.name))?.id; if (!cid) await new Promise((r) => setTimeout(r, 20)); }
const qa = () => get(`/api/admin/courses/qa?id=${cid}`, null, adminH), fix = async (b) => post("/api/admin/courses/correct", null, { id: cid, baseVersion: (await qa()).version, ...b }, adminH), y1 = (y) => [{ num: 1, yards: [{ tee: "White", yards: y }] }];
const ver = await fix({ verify: true, checked: "card", holes: y1(351) }), q0 = await qa(); ok(ver.ok && q0.checked?.checked === "card", `(setup) a scorecard somebody compared (${ver.error || JSON.stringify(q0.checked)})`);
const lg = await post("/api/league/create", BEN, { name: "L", tz: "UTC", creatorName: "Ben" }), LH = { "x-league-admin": lg.adminSecret || "", "x-league-client": "2" }, adm = (op, b) => post(`/api/league/${lg.code}/admin`, BEN, { op, ...b }, LH);
const sid = (await adm("season.save", { season: { name: "S", start: day(-20), end: day(40), format: "net", points: [10], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } })).seasons[0].id; const H = holes(), ev = (await adm("event.save", { event: { seasonId: sid, date: day(0), holes: 18, course: { id: null, name: "Pine", where: "", teeName: "White", layout: "18", holeNums: H.map((h) => h.num), pars: H.map((h) => h.par), si: H.map((h) => h.si), yards: H.map((h) => h.yards), rating: 70, slope: 113 } } })).events[0];
const mem = await post(`/api/league/${lg.code}/join`, EVE, { name: "Eve Stone" }), MH = { "x-league-token": mem.memberToken, "x-league-client": "2" }; const rd = await post("/api/round", EVE, { name: "R", courseName: "Pine", players: [], course: H, formats: { net: true } }), w = await K.ws(`/api/round/${rd.code}/connect`); w.send({ type: "addPlayer", id: "p1", name: "Eve Stone", hcp: 0 }); const sk = (await w.until((m) => m.type === "session" && m.pid === "p1")).sk; for (const h of H) w.send({ type: "score", playerId: "p1", hole: h.num, strokes: 4 });
for (let i = 0; i < 200 && Object.keys((await get(`/api/round/${rd.code}`)).scores?.p1 || {}).length < 18; i++) await new Promise((r) => setTimeout(r, 15)); w.close(); const sub = await post(`/api/league/${lg.code}/submit`, EVE, { roundCode: rd.code, eventId: ev.id, asPlayerId: "p1", playerKey: sk, localDate: day(0) }, MH); ok(sim.ok && inv.ok && comp.code && sub.assisted?.length === 1, `(setup) a simulator round, a plan, an invitation, a competitive round, a league card waiting (${JSON.stringify({ sim: sim._text.slice(0, 80), inv: inv.ok, comp: !!comp.code, sub: sub.assisted })})`);

// ---- why the patch exists ----
await K.start(BARE); ok((await find("ana_golf", EVE)).found === true, "bare b9729a6 WOULD make a hidden golfer findable again: it must not be used on its own");
// ---- B ----
await K.start(SAFE);
{ const none = await find("nobody_here", EVE), f = await find("ana_golf", EVE); ok(f.found === false && f._text === none._text, "B: rolled back, a hidden golfer is still not found"); const r0 = await ask("nobody_here", EVE), r1 = await ask("ana_golf", EVE); ok(r1.s === 404 && r1._text === r0._text && (await ask("cal_golf", EVE)).s === 404, "B: nor by a friend request"); ok((await find("ana_golf", BEN)).found === true && (await find("eve_golf", BEN)).found === true, "B: her friend still finds her, and everybody else is found as before");
  const v = await view(BEN, ANA); ok(v.stats && !v.rounds && !("hcp" in v) && !("friends" in v) && !/Zqx|key/.test(v._text), `B: Ben sees her statistics, and nothing she did not share (${v._text.slice(0, 150)})`); ok(v.stats.rounds === 1, `B: the simulator round is in no outdoor figure (${v.stats.rounds})`); ok((await view(EVE, ANA)).s === 403 && (await get(`/api/account/card/${ANA.id}`, EVE)).s === 403, "B: a stranger sees nothing");
  const p = await get(`/api/play/${plan.id}`), t = await get(`/api/invite/${inv.token}`); ok(!p.ok && !t.ok && !/Ana|Ruiz|Ben|Ross/.test(p._text + t._text), `B: plans and invitations open nothing and name nobody (${p.s}/${t.s})`); ok((await get(`/api/round/${comp.code}`)).noClubAssist === true, "B: a competitive round is still marked, and that release obeys the mark");
  const st = async () => (await get(`/api/league/${lg.code}/state`, BEN, LH)).events.find((e) => e.id === ev.id), e = await st(); const c = await post(`/api/league/${lg.code}/confirm`, EVE, { eventId: ev.id, accept: true, ifRev: e.rev, roundCode: rd.code, playerKey: sk }, MH); ok(c.s === 403 && !(await st()).results[mem.memberId], `B: the waiting league card cannot be approved by its own golfer (${c.error})`); }
// ---- C ----
{ await put("/api/friends/privacy", ANA, { stats: false }); ok(!(await view(BEN, ANA)).stats, "C: she switches statistics off during the rollback, and they are gone"); await put("/api/friends/privacy", EVE, { rounds: true }); const e = await fix({ reason: "typo on hole one", evidence: "club card 2026", holes: y1(352) }); ok(e.ok && e.verified, `C: (an administrator corrects a scorecard on the older build: ${e.error || "ok"})`); }
// ---- D ----
await K.start(NEW);
{ const p = await priv(ANA); ok(JSON.stringify(p, Object.keys(p).sort()) === JSON.stringify({ ...SET, stats: false, name: false, list: false, chosen: false }, Object.keys(p).sort()), `D: forward again: every choice is what she set, and what she changed meanwhile (${JSON.stringify(p)})`); ok((await priv(EVE)).rounds === true && (await priv(EVE)).find === true && (await priv(CAL)).find === false, "D: the others' too");
  ok((await find("ana_golf", EVE)).found === false && (await ask("ana_golf", EVE)).s === 404, "D: still not found"); const v = await view(BEN, ANA); ok(!v.stats && !v.rounds && "hcp" in v, "D: Ben sees what she shares now"); ok((await get(`/api/play/${plan.id}`, BEN)).ok && (await get(`/api/invite/${inv.token}`)).ok, "D: plans and invitations are back"); const q = await qa(); ok(q.checked === null && ver.version + 1 === q.version, "D: a scorecard changed on the older build is not shown as compared by anyone"); }
await K.stop(); for (const f of [BARE, SAFE]) rmSync(f, { force: true }); rmSync(W, { recursive: true, force: true });
console.log(`\nP13 rollback: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
