// P14 — ROLLBACK SAFETY, proven with the real live release (6aa6d73, the version before Package 14) on ONE storage:
// it writes, Package 14 upgrades and writes everything new, the live release runs on that data, then Package 14 again.
// Needs the 6aa6d73 commit (fetched alone when the checkout is shallow). It never reports a pass it did not earn.
import { execSync } from "node:child_process"; import { existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
import { kit, holes } from "./p13_kit.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL: " + m); } };
console.log("P14 upgrade, rollback to the live release and forward recovery");
const BASE = "6aa6d73c3d9536ee119cfde572a54ebc96062929", NEW = "worker_bundle.mjs", OLD = "p14rb_worker_bundle.mjs", W = mkdtempSync(join(tmpdir(), "p14rb-")), sh = (c) => execSync(c, { stdio: ["ignore", "pipe", "pipe"], shell: "/bin/bash" }).toString();
try { rmSync(OLD, { force: true }); const top = sh("git rev-parse --show-toplevel").trim(); try { sh(`git -C "${top}" cat-file -e ${BASE}^{commit}`); } catch { sh(`git -C "${top}" fetch --quiet --depth=1 origin ${BASE}`); }
  sh(`git -C "${top}" archive ${BASE} greenside/worker greenside/src | tar -x -C "${W}"`); symlinkSync(join(process.cwd(), "node_modules"), join(W, "greenside", "node_modules")); sh(`npx esbuild "${W}/greenside/worker/index.ts" --bundle --format=esm --outfile="${process.cwd()}/${OLD}" --log-level=error`); } catch (e) { console.log("  " + String(e.stderr || e).slice(0, 400)); }
ok(existsSync(OLD), "the live release (6aa6d73) builds from its own source"); if (FAIL) { console.log(`P14 rollback: ${PASS} passed, ${FAIL} failed`); process.exit(1); }

const K = await kit({ bundle: OLD }); const { get, post, put } = K; const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), T0 = Date.parse("2026-06-01T12:00:00Z");
const ANA = await K.signup("ana_golf", "Ana Ruiz"), BEN = await K.signup("ben_golf", "Ben Ross"), CAL = await K.signup("cal_golf", "Cal Dunn"), EVE = await K.signup("eve_golf", "Eve Stone");
const priv = async (a) => (await get("/api/friends", a)).privacy, find = async (q, a) => (await get("/api/friends/find?q=" + encodeURIComponent(q), a)).golfers || [], view = (v, o) => get(`/api/friends/view/${o.id}?v=2`, v);
await K.befriend(BEN, ANA); await put("/api/friends/privacy", ANA, { stats: true, hcp: true }); await put("/api/friends/privacy", CAL, { find: false });
await put("/api/account/round", ANA, { code: "RBA1", me: "p1", savedAt: T0, endedAt: T0, courseName: "Zqx", course: holes(), players: [{ id: "p1", name: "A", hcp: 10 }], scores: { p1: Object.fromEntries(holes().map((h) => [h.num, 5])) }, formats: { gross: true } });
const p1 = (await post("/api/play", ANA, { date: day(5), people: [{ friend: BEN.id }] })).plan.id, before = await priv(ANA);

// ---- upgrade ----
await K.start(NEW);
{ const p = await priv(ANA); ok(Object.keys(before).every((k) => p[k] === before[k]) && !p.name && !p.list, "A: after the upgrade every choice is as it was, and nobody is findable by name"); ok((await find("ana r", EVE)).length === 0 && (await find("cal_golf", EVE)).length === 0, "A: neither by part of a name nor against a switch that was off"); ok((await view(BEN, ANA)).stats?.rounds === 1, "A: what she shared is still shared"); }
await put("/api/friends/privacy", ANA, { name: true, list: true }); await put("/api/friends/privacy", BEN, { find: false }); await post("/api/golf/seen", ANA, { ids: ["day:x"], gone: ["ok:x"] }); ok((await find("ana r", EVE))[0]?.id === ANA.id, "(setup) Ana chose to be found by name");
await post("/api/friends/request", EVE, { username: "ana_golf" }); await post("/api/friends/respond", ANA, { id: EVE.id, accept: true });
const p2 = (await post("/api/play", ANA, { title: "Skins", date: day(2), people: [{ friend: EVE.id }] })).plan.id; await post(`/api/play/${p2}/reply`, EVE, { reply: "in" });
const cup = await post("/api/cup/create", ANA, { name: "Spring Cup" }); { const w = await K.ws(`/api/cup/${cup.code}/connect`); w.send({ type: "meta", date: day(9), token: cup.adminToken }); await w.until((m) => JSON.stringify(m).includes(day(9))); w.close(); }

// ---- rolled back to the live release ----
await K.start(OLD);
{ const g = async (u) => (await get("/api/account/find?u=" + u, EVE)).found; ok((await g("ben_golf")) === false && (await g("cal_golf")) === false && (await g("ana_golf")) === true, "B: 'find me' switched off under Package 14 still holds"); ok((await get("/api/friends/find?q=ana", CAL)).s >= 400, "B: there is no name search at all");
  const l = await get("/api/friends", ANA); ok(l.friends.length === 2 && l.privacy.stats && !l.privacy.rounds, "B: friends made under Package 14 are friends, and nothing more is shared"); ok((await view(EVE, ANA)).stats?.rounds === 1 && !(await view(EVE, ANA)).rounds && (await view(CAL, ANA)).s === 403, "B: a friend sees exactly what she shares; a stranger nothing");
  const a = await get(`/api/play/${p1}`, BEN), b = await get(`/api/play/${p2}`, EVE); ok(a.ok && b.ok && b.plan.title === "Skins" && b.plan.people.some((x) => x.reply === "in" && /Eve/.test(x.name)), "B: planned rounds, their names and answers are intact"); ok((await get("/api/play", ANA)).plans.length === 2, "B: and listed"); const w = await K.ws(`/api/cup/${cup.code}/connect`); await w.until((m) => JSON.stringify(m).includes("Spring Cup")); w.close(); ok(true, "B: a dated Cup opens"); }
await put("/api/friends/privacy", ANA, { stats: false }); await post("/api/account/name", ANA, { name: "Anna Ruiz" }); await post(`/api/play/${p2}/edit`, ANA, { time: "10:00" });

// ---- forward again ----
await K.start(NEW);
{ const p = await priv(ANA); ok(p.name && p.list && p.find && p.hcp && !p.stats, `D: forward again: every choice stands, with what she changed meanwhile (${JSON.stringify(p)})`); ok((await priv(BEN)).find === false && (await find("ben_golf", CAL)).length === 0, "D: a hidden golfer is still hidden"); ok((await find("anna", CAL))[0]?.name === "Anna Ruiz", "D: a name changed during the rollback is found once she opens Friends");
  const f = await get("/api/golf?day=" + day(0), EVE); ok(f.notices.some((n) => n.kind === "changed" && n.time === "10:00"), "D: a time moved during the rollback asks Eve again"); }
await K.stop(); rmSync(OLD, { force: true }); rmSync(W, { recursive: true, force: true }); console.log(`P14 rollback: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
