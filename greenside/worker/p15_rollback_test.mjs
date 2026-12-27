// P15 — ROLLBACK SAFETY, proven with the real live release (0e5f7df = Package 14) on ONE storage: it writes, Package 15
// upgrades, deletes competitions and saves rounds, the live release runs on that data, then Package 15 again.
// Needs the 0e5f7df commit (fetched alone when the checkout is shallow). It never reports a pass it did not earn.
import { execSync } from "node:child_process"; import { existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
import { kit, holes } from "./p13_kit.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL: " + m); } };
console.log("P15 upgrade, rollback to the live release and forward recovery");
const BASE = "0e5f7df31c133eed068351c2c24c0b3e3d61c150", NEW = "worker_bundle.mjs", OLD = "p15rb_worker_bundle.mjs", W = mkdtempSync(join(tmpdir(), "p15rb-")), sh = (c) => execSync(c, { stdio: ["ignore", "pipe", "pipe"], shell: "/bin/bash" }).toString();
try {
  rmSync(OLD, { force: true }); const top = sh("git rev-parse --show-toplevel").trim(); try { sh(`git -C "${top}" cat-file -e ${BASE}^{commit}`); } catch { sh(`git -C "${top}" fetch --quiet --depth=1 origin ${BASE}`); }
  sh(`git -C "${top}" archive ${BASE} greenside/worker greenside/src | tar -x -C "${W}"`); symlinkSync(join(process.cwd(), "node_modules"), join(W, "greenside", "node_modules"));
  sh(`npx esbuild "${W}/greenside/worker/index.ts" --bundle --format=esm --outfile="${join(process.cwd(), OLD)}"`);
} catch (e) { console.log("  " + String(e.stderr || e.message || e).slice(0, 400)); }
ok(existsSync(OLD), "the live release (0e5f7df) builds from its own source"); if (FAIL) { console.log(`P15 rollback: ${PASS} passed, ${FAIL} failed`); process.exit(1); }

const K = await kit({ bundle: OLD }); const { get, post, put } = K, wait = (n) => new Promise((r) => setTimeout(r, n));
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await wait(40); } };
const ANN = await K.signup("ann_golf", "Ann Archer"), BEN = await K.signup("ben_golf", "Ben Baker"), T0 = Date.parse("2026-06-01T12:00:00Z");
const H = holes(), CLUB = "Lakeside GC", TC = { name: CLUB, holeNums: H.map((h) => h.num), pars: H.map(() => 4), si: H.map((h) => h.si), yards: H.map(() => 350), teeName: "White", customCard: { reason: "test scorecard" } };
const V = (key) => ({ "x-league-client": "2", "x-league-admin": key || "" }), SEASON = { name: "2026", start: "2026-04-01", end: "2027-03-30", format: "net" };
const org = (await post("/api/org/create", ANN, { name: CLUB })).orgId;
const comps = async () => ((await get(`/api/org/${org}/competitions`, ANN)).competitions || []).map((x) => x.code), index = async () => ((await get(`/api/org/${org}/get`, ANN)).events || []).map((x) => x.code);
const mine = async (a) => ((await get("/api/account/leagues", a)).leagues || []).map((x) => x.code), sync = async (a) => (await get("/api/account/me", a)).rounds || [];

// ---- the live release: everything a club and a golfer may have today ----
const mk = async (name) => { const l = await post(`/api/org/${org}/league`, ANN, { name }); return l; };
const LEFT = await mk("Leftover"), KEEP = await mk("Keep"), LATER = await mk("Later");
{ const sid = (await post(`/api/league/${LEFT.code}/admin`, ANN, { op: "season.save", season: SEASON }, V(LEFT.adminSecret))).seasons[0].id;
  ok((await post(`/api/league/${LEFT.code}/admin`, ANN, { op: "season.delete", seasonId: sid }, V(LEFT.adminSecret))).ok && (await comps()).includes(LEFT.code), "on the live release a league whose season was deleted stays in Course Management (the owner's report)");
  ok(!(await post(`/api/org/${org}/league/${LEFT.code}/delete`, ANN, { confirm: true })).ok, "and the live release has no way to delete it"); }
await post(`/api/league/${KEEP.code}/admin`, ANN, { op: "season.save", season: SEASON }, V(KEEP.adminSecret));
const PL = await post("/api/league/create", BEN, { name: "Ben's league" }); await put("/api/account/league", BEN, { code: PL.code, name: "Ben's league" });
const CUP = await post("/api/cup/create", BEN, { name: "Spring Cup" }), CUP2 = await post("/api/cup/create", BEN, { name: "Autumn Cup" });
const TOUR = await post(`/api/org/${org}/tournament`, ANN, { cfg: { name: "Medal", startsAt: Date.now() + 9e6, course: TC, format: "gross" } }), OUT = await post(`/api/org/${org}/outing`, ANN, { name: "Outing", courseName: CLUB, lat: 43.1, lng: -88.1, course: H, teeName: "White" });
ok([LEFT, KEEP, LATER, PL, CUP, CUP2, TOUR, OUT].every((x) => x.code), "(setup) leagues, Cups, a tournament and an outing exist");
const round = (code, extra = {}) => ({ code, me: "p1", savedAt: T0, endedAt: T0, courseName: "Alder", course: H, players: [{ id: "p1", name: "Ann", hcp: 10 }], scores: { p1: Object.fromEntries(H.map((h) => [h.num, 5])) }, formats: { gross: true }, ...extra });
await put("/api/account/round", ANN, round("RBA1")); const live = await post("/api/round", BEN, { formats: { net: true }, players: [{ id: "p1", name: "Ben", hcp: 9 }], course: H, courseName: "Alder" });
await K.befriend(BEN, ANN); await put("/api/friends/privacy", ANN, { stats: true }); const plan = (await post("/api/play", ANN, { date: new Date(Date.now() + 4 * 864e5).toISOString().slice(0, 10), people: [{ friend: BEN.id }] })).plan.id;
const shared = async () => JSON.stringify([(await get(`/api/friends/view/${ANN.id}?v=2`, BEN)).stats, (await get("/api/friends", ANN)).privacy]), shared0 = await shared();
const del = (kind, code) => post(`/api/org/${org}/${kind}/${code}/delete`, ANN, { confirm: true }), delOwn = (kind, code, tok) => post(`/api/comp/${kind}/${code}/delete`, BEN, { confirm: true, token: tok });

// a golfer shared a round with the club, then the club switched sharing off: the live release keeps showing that round
const SH = await post("/api/round", BEN, { name: "Shared", players: [{ id: "p1", name: "Ben", hcp: 9 }], course: H, courseName: CLUB, lat: 43.1, lng: -88.1 }), accept = (on) => post(`/api/org/${org}/pace-settings`, ANN, { acceptShared: on });
const onBoard = async () => ((await get(`/api/org/${org}/board`, ANN)).rounds || []).filter((x) => x.paceOnly).length, kept = async () => ((await get(`/api/org/${org}/get`, ANN)).paceLinks || []).length;
{ const a = await accept(true), b = await post(`/api/round/${SH.code}/pace-share`, BEN, { orgId: org, token: SH.adminToken, on: true }); ok(a.ok && b.ok && (await kept()) === 1 && (await onBoard()) === 1, `(setup) one round is shared with the club (${a.s}, ${b.s})`);
  await accept(false); ok((await kept()) === 1 && (await onBoard()) === 1, "on the live release switching sharing off leaves that round on the club's board"); }

// ---- upgrade ----
await K.start(NEW);
{ const n = await onBoard(); ok(n === 0 && (await kept()) === 0, `upgrade: a club that had switched sharing off no longer holds the shared round (${n} on the board, ${await kept()} linked)`); }
{ const ix = await index(); ok([LEFT, KEEP, LATER, TOUR, OUT].every((x) => ix.includes(x.code)) && (await mine(BEN)).includes(PL.code) && (await get(`/api/cup/${CUP.code}`)).s === 200 && (await get(`/api/round/${live.code}`)).s === 200 && (await sync(ANN)).some((r) => r.code === "RBA1"), `upgrade: every event, league and round is there (${ix.length} at the club)`); }
ok((await shared()) === shared0, "upgrade: friends see exactly what they saw, and every privacy choice is unchanged");
{ const d = await del("league", LEFT.code); ok(d.ok && d.deleted, "upgrade: the leftover league from the live release can be deleted, with no reason asked"); }
ok((await del("tournament", TOUR.code)).ok && (await del("outing", OUT.code)).ok && (await delOwn("league", PL.code, PL.adminSecret)).ok && (await delOwn("cup", CUP.code, CUP.adminToken)).ok, "upgrade: a tournament, an outing, a golfer's own league and Cup made on the live release can be deleted");
ok(JSON.stringify((await comps()).sort()) === JSON.stringify([KEEP.code, LATER.code].sort()), "upgrade: only the two other leagues are left at the club");
const arc = await post(`/api/org/${org}/outing`, ANN, { name: "Final outing", courseName: CLUB, lat: 43.1, lng: -88.1, course: H, teeName: "White" }), arcCards = async () => { const g = await get(`/api/round/${arc.code}`); return Object.keys(Object.values(g.scores || {})[0] || {}).length; };
{ const w = await K.ws(`/api/round/${arc.code}/connect`), send = w.send, see = w.until;
  send({ type: "addPlayer", id: "o1", name: "Ona Outing", hcp: 9, group: "1" }); const k = await see((m) => m.type === "session"); send({ type: "identify", pid: "o1", sk: k?.sk, rid: 1 }); await see((m) => m.type === "identified"); for (let h = 1; h <= 18; h++) send({ type: "score", playerId: "o1", hole: h, strokes: 5 }); await until(async () => (await arcCards()) === 18); w.close();
  const d = await del("outing", arc.code), x = await post(`/api/org/${org}/outing/${arc.code}/delete`, ANN, { archive: true }); ok(!d.deleted && x.ok && x.archived && (await arcCards()) === 18, `upgrade: an outing with final results is archived, not deleted (${d.s} ${d.error}, ${x.s} ${x.error || ""})`); }
const arcAt = async () => ((await get(`/api/org/${org}/get`, ANN)).events || []).find((x) => x.code === arc.code);
await put("/api/account/round", ANN, round("RBA2", { savedAt: T0 + 1e6, endedAt: T0 + 1e6 }));

// ---- rolled back to the live release ----
await K.start(OLD);
const gone = [LEFT.code, TOUR.code, OUT.code];
ok(!(await comps()).some((c) => gone.includes(c)) && !(await index()).some((c) => gone.includes(c)), "rolled back: nothing that was deleted is listed at the club again");
{ const li = await get(`/api/league/${LEFT.code}/info`, ANN), cu = await get(`/api/cup/${CUP.code}`), to = await get(`/api/tournament/${TOUR.code}`), ou = await get(`/api/round/${OUT.code}`);
    ok(!li.ok && !li.name && !(cu.state || cu.cup || cu.name) && !(to.name || to.cfg) && !(ou.players || ou.state), `rolled back: a deleted league, Cup, tournament and outing open as nothing (${[li.s, cu.s, to.s, ou.s]})`); }
ok(!!(await arcAt()) && (await arcCards()) === 18, "rolled back: an archived outing is an ordinary outing, with every score");
ok((await kept()) === 0, "rolled back: the ended share stays ended");
await put("/api/account/league", BEN, { code: PL.code, name: "Ben's league" }); // an old phone sends its list again
ok((await get(`/api/league/${KEEP.code}/info`)).ok && (await get(`/api/cup/${CUP2.code}`)).s === 200 && (await get(`/api/round/${live.code}`)).s === 200, "rolled back: the league and Cup that were kept, and the round in progress, still run");
{ const r = await sync(ANN); ok(["RBA1", "RBA2"].every((c) => Object.keys(r.find((x) => x.code === c)?.scores?.p1 || {}).length === 18), "rolled back: rounds from before and after the upgrade have every score"); }
ok((await shared()).includes('"stats":true') && (await get(`/api/play/${plan}`, BEN)).ok, "rolled back: privacy choices and the planned round stand");
ok((await post(`/api/league/${LATER.code}/admin`, ANN, { op: "season.save", season: SEASON }, V(LATER.adminSecret))).ok, "rolled back: a league can still be changed");
const during = await mk("Made during the rollback");

// ---- forward again ----
await K.start(NEW);
ok(JSON.stringify((await comps()).sort()) === JSON.stringify([KEEP.code, LATER.code, during.code].sort()), "forward again: nothing deleted came back, and what was made during the rollback is there");
{ const li = await get(`/api/league/${LEFT.code}/info`), cu = await get(`/api/cup/${CUP.code}`); ok(li.s === 410 && li.error === "deleted" && cu.error === "deleted" && cu.s >= 400, `forward again: a deleted code still answers "deleted" (${li.s}, ${cu.s} ${cu.error})`); }
await get(`/api/golf?day=${new Date().toISOString().slice(0, 10)}`, BEN); ok(!!(await until(async () => !(await mine(BEN)).includes(PL.code))), "forward again: an entry an old phone put back in a golfer's list is cleared");
ok(!!(await arcAt())?.archivedAt, "forward again: it is still archived");
ok((await del("league", LATER.code)).ok && !(await comps()).includes(LATER.code), "forward again: a league changed during the rollback can be deleted");
{ const r = await sync(ANN); ok(r.filter((x) => /^RBA/.test(x.code)).length === 2, "forward again: both rounds are there once"); }
{ const now = JSON.parse(await shared()), then = JSON.parse(shared0); ok(JSON.stringify(now[1]) === JSON.stringify(then[1]) && now[0]?.rounds !== undefined === (then[0]?.rounds !== undefined), "forward again: every privacy choice is as it was"); }
await K.stop(); rmSync(OLD, { force: true }); rmSync(W, { recursive: true, force: true }); console.log(`P15 rollback: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
