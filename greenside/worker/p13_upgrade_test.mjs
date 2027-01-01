// Package 13 — UPGRADE from the build that is live (b9729a6), ROLLBACK to it over Package 13 data, and forward again, on
// one storage. Nothing private may open, nothing may be lost, and a simulator round may never reach an outdoor figure.
//   A. live -> new: accounts, history, friendship and a course card made under the live build are all there
//   B. Package 13 data is written (privacy, a simulator round, a planned round, estimated clubs, a corrected card)
//   C. new -> live: sign-in, history, scoring and privacy still work; the live build serves the corrected card
//   D. live -> new again: every Package 13 record is still there
// The live build is built from git history. If that cannot be done the test prints SKIPPED and "0 passed" and exits 1.
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/p13_upgrade_test.mjs
import { mkdtempSync, existsSync, symlinkSync, mkdirSync, rmSync } from "node:fs"; import { execSync } from "node:child_process"; import { tmpdir } from "node:os"; import { join } from "node:path";
import { kit, holes } from "./p13_kit.mjs"; import * as M from "../sim_bundle.mjs"; import { PAR, AVA } from "./fixtures/sim_cards.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("P13 upgrade and rollback against the live build");
const ROOT = process.cwd(), LIVE = process.env.P13_UP_LIVE || "b9729a67344b7780b4a414a8039c4c68d24ce306", OLD = join(ROOT, "p13up_live_bundle.mjs");
const buildOld = () => { const W = mkdtempSync(join(tmpdir(), "p13-up-")); rmSync(OLD, { force: true });
  try { try { execSync(`git cat-file -e ${LIVE}^{commit}`, { stdio: "ignore" }); } catch { try { execSync(`git fetch --quiet --depth=1 origin ${LIVE}`, { stdio: "ignore", timeout: 90000 }); } catch { /* reported as skipped below */ } }
    mkdirSync(join(W, "src")); execSync(`git archive ${LIVE} worker src | tar -x -C "${join(W, "src")}"`, { cwd: ROOT, stdio: "ignore", shell: "/bin/bash" }); symlinkSync(join(ROOT, "node_modules"), join(W, "src", "node_modules"));
    execSync(`npx esbuild "${join(W, "src", "worker", "index.ts")}" --bundle --format=esm --outfile="${OLD}" --log-level=error`, { cwd: ROOT, stdio: "inherit" }); } catch { /* reported below */ } finally { rmSync(W, { recursive: true, force: true }); }
  return existsSync(OLD); };
if (!buildOld()) { console.log(`  SKIPPED: the live build (${LIVE}) could not be built here, so nothing was exercised`); console.log("0 passed, 0 failed"); process.exit(1); }

const K = await kit({ bundle: OLD }), { get, post, put } = K, ADM = { "x-admin-key": "K" };
const by = (a) => Object.fromEntries(a.map((v, i) => [i + 1, v])), HS = holes().map((h, i) => ({ ...h, par: PAR[i] }));
const play = (code, id, acct, at) => ({ code, me: "p1", players: [{ id: "p1", name: "Ana" }], course: HS, scores: { p1: by(AVA) }, stats: { p1: {} }, name: "Oak", courseName: "Oak", courseId: id, endedAt: at, playedAt: at, savedAt: at, parKnown: true, source: "casual", teamMode: "individual", env: "prod", eventId: "-", acct, formats: { gross: true } });
const rounds = async (a) => (await get("/api/account/me", a)).rounds || [];
const NEW = "worker_bundle.mjs";

// ---- under the LIVE build ----
const ANA = await K.signup("ana_up", "Ana Ruiz"), BEN = await K.signup("ben_up", "Ben Ross"), EVE = await K.signup("eve_up", "Eve Stone");
await K.befriend(BEN, ANA);
const T0 = Date.now() - 5 * 864e5; const s0 = await put("/api/account/round", ANA, play("OUT111", null, ANA.id, T0));
await put("/api/friends/privacy", ANA, { rounds: true, stats: false });
const R = await post("/api/round", ANA, { name: "Live", courseName: "Oak Hollow", courseWhere: "Testville WI", lat: 43.1, lng: -88.1, course: HS, players: [{ id: "p1", name: "Ana", hcp: 9 }], formats: { gross: true } });
const cid = ((await get("/api/courses/search?q=oak")).courses || []).find((c) => c.saved)?.id;
ok(s0.ok && !!R.code && !!cid, `(setup, live build) accounts, a friendship, a past round, a live round and its course (${cid})`);
const friendRounds = async () => { const v = await get(`/api/friends/view/${ANA.id}`, BEN); return { s: v.s, n: Array.isArray(v.rounds) ? v.rounds.length : null, stats: v.stats !== undefined, t: v._text }; };
const f0 = await friendRounds(); ok(f0.s === 200 && f0.n === 1 && !f0.stats, `(setup) Ben sees the one round Ana shares, and no statistics (${f0.s}, ${f0.n})`);

console.log("A. upgrade");
await K.start(NEW);
{ const f = await get("/api/friends", ANA), v = await friendRounds(); ok((f.friends || []).some((x) => x.id === BEN.id), "A: still friends"); ok(f.privacy.rounds === true && f.privacy.stats === false && Object.entries(f.privacy).every(([k, on]) => k === "rounds" || k === "find" || !on), `A: her choices are kept and every new switch starts private (${JSON.stringify(f.privacy)})`);
  ok(v.n === 1 && !v.stats, "A: Ben sees exactly what he saw"); ok((await rounds(ANA)).some((r) => r.code === "OUT111"), "A: her history is there"); ok((await get(`/api/round/${R.code}`)).players?.length === 1, "A: the round in play is there");
  ok((await get(`/api/friends/view/${ANA.id}`, EVE)).s === 403, "A: a stranger is still refused"); }

console.log("B. Package 13 data");
const sim = M.recordFromDraft({ ...M.emptyDraft("18"), course: "Harbor Links (Virtual)", par: by(PAR), scores: by(AVA.map((x) => x - 1)) }, { whenTs: T0 + 864e5, name: "Ana Ruiz", acct: ANA.id });
const now = Date.now(), open = M.recordFromDraft({ ...M.emptyDraft("18"), course: "Glacier Hall (Virtual)", par: by(PAR), scores: { 1: 5, 2: 4 } }, { whenTs: now, name: "Ana Ruiz", acct: ANA.id, open: true }, now); // P14: one still being played
const day = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
const P = await post("/api/play", ANA, { holes: 18, date: day, time: "08:30", people: [{ friend: BEN.id }] }), PID = P.plan?.id;
const BAG = [{ id: "i7", type: "iron", name: "7 iron", carry: 150, loft: 32, order: 0, updatedAt: 5 }, { id: "i8", type: "iron", name: "8 iron", carry: 139, loft: 36, carryEst: true, order: 1, updatedAt: 5 }];
const raw = await get(`/api/admin/courses/record?id=${cid}`, null, ADM); const ver = raw.course?.version ?? raw.version ?? 1;
const fixed = await post("/api/admin/courses/correct", null, { id: cid, baseVersion: ver, holes: [{ num: 3, par: HS[2].par === 3 ? 4 : 3 }] }, ADM);
ok((await put("/api/account/round", ANA, sim)).ok && (await put("/api/account/round", ANA, open)).ok && P.ok && (await put("/api/account/prefs", ANA, { bag: BAG })).ok, "B: a simulator round, one still being played, a planned round and estimated clubs are stored");
ok(fixed.ok === true, `B: an administrator corrects hole 3 with no written reason (${fixed._text.slice(0, 160)})`);
await put("/api/friends/privacy", ANA, { rounds: false, stats: false }); ok((await friendRounds()).n === null, "B: Ana turns sharing off");
const bagOf = async (a) => { const m = await get("/api/account/me", a); return m.prefs?.bag || m.profile?.bag || m.bag || []; };
ok((await bagOf(ANA)).find((c) => c.id === "i8")?.carryEst === true, "B: the estimate is marked as one on the account");

console.log("C. rollback to the live build");
await K.start(OLD);
{ const v = await friendRounds(); ok(v.s === 200 && v.n === null && !v.stats && !/Harbor/.test(v.t), "C: what Ana made private stays private"); ok((await get(`/api/friends/view/${ANA.id}`, EVE)).s === 403, "C: a stranger is refused");
  const rs = await rounds(ANA), s = rs.find((r) => r.code === sim.code); ok(rs.some((r) => r.code === "OUT111") && !!s, "C: her history opens"); ok(!!s && Object.keys(s.scores || {}).length === 0 && (s.course || []).length === 0, "C: the simulator round carries nothing the live build could count in a handicap or a record");
  const u = rs.find((r) => r.code === open.code); ok(!!u && Object.keys(u.scores || {}).length === 0 && (u.course || []).length === 0, "C: nor does the one still being played");
  const d2 = M.draftFromRecord(open); d2.scores[3] = 6; ok((await put("/api/account/round", ANA, M.recordFromDraft(d2, { whenTs: now, name: "", orig: open, open: true }, now + 1000))).ok === true, "C: a phone still playing it can go on saving to the live build");
  const w = await K.ws(`/api/round/${R.code}`); await w.until((m) => m.state); w.send({ type: "score", token: R.adminToken, playerId: "p1", hole: 1, val: 4, player: "p1", value: 4 }); ok((await get(`/api/round/${R.code}`)).players?.length === 1, "C: the round in play opens");
  const c = await get(`/api/courses/${cid}`); const h3 = (c.course?.holes || c.holes || []).find((h) => h.num === 3); ok(h3 && h3.par !== HS[2].par, `C: the live build serves the corrected par (${h3?.par})`);
  ok((await get(`/api/play/${PID}`)).s !== 500, "C: a planned-round address does not break the live build"); await put("/api/account/round", ANA, play("OUT222", null, ANA.id, T0 + 2 * 864e5)); }

console.log("D. forward again");
await K.start(NEW);
{ const rs = await rounds(ANA); ok(["OUT111", "OUT222", sim.code].every((c) => rs.some((r) => r.code === c)), "D: rounds from both builds and the simulator round are all there"); const s = rs.find((r) => r.code === sim.code); ok(JSON.stringify(s?.sim) === JSON.stringify(sim.sim), "D: the simulator card is whole");
  const u = rs.find((r) => r.code === open.code); ok(JSON.stringify(u?.sim?.scores) === JSON.stringify({ 1: 5, 2: 4, 3: 6 }) && Object.keys(u.scores || {}).length === 0, `D: the one being played has every hole, still sealed (${JSON.stringify(u?.sim?.scores)})`);
  const p = await get(`/api/play/${PID}`, ANA); ok(p.ok && p.plan.date === day && p.plan.people.length === 2, "D: the planned round is there"); ok((await friendRounds()).n === null, "D: sharing is still off");
  ok((await bagOf(ANA)).length === 2, "D: the bag is there"); }
await K.stop(); rmSync(OLD, { force: true }); console.log(`P13 upgrade: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
