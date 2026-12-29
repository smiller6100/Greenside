// P16 — ROLLBACK SAFETY and the clean-up timer, with the real live release (fab7f60 = Package 15 and the privacy fix) on ONE
// storage: it writes, Package 16 runs on that data, the live release runs again with Package 16's timer still set, then
// Package 16 once more. Needs the fab7f60 commit (fetched alone when the checkout is shallow). Never a pass it did not earn.
import { execSync } from "node:child_process"; import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { DatabaseSync } from "node:sqlite";
import { kit, holes } from "./p13_kit.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL: " + m); } }, wait = (n) => new Promise((r) => setTimeout(r, n));
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await wait(60); } };
console.log("P16 upgrade, rollback to the live release, forward recovery, clean-up timer");
const BASE = "fab7f60a5fcf4f91e90db3aacfec4f4cab8f89e9", OLD = "p16rb_old_bundle.mjs", NEW = "p16rb_new_bundle.mjs", W = mkdtempSync(join(tmpdir(), "p16rb-")), sh = (c) => execSync(c, { stdio: ["ignore", "pipe", "pipe"], shell: "/bin/bash" }).toString();
try {
  rmSync(OLD, { force: true }); const top = sh("git rev-parse --show-toplevel").trim(); try { sh(`git -C "${top}" cat-file -e ${BASE}^{commit}`); } catch { sh(`git -C "${top}" fetch --quiet --depth=1 origin ${BASE}`); }
  sh(`git -C "${top}" archive ${BASE} greenside/worker greenside/src | tar -x -C "${W}"`); symlinkSync(join(process.cwd(), "node_modules"), join(W, "greenside", "node_modules"));
  sh(`npx esbuild "${W}/greenside/worker/index.ts" --bundle --format=esm --outfile="${join(process.cwd(), OLD)}"`);
} catch (e) { console.log("  " + String(e.stderr || e.message || e).slice(0, 400)); }
ok(existsSync(OLD), "the live release (fab7f60) builds from its own source");
// This version as built, with two numbers changed: the timer may fire after a moment, not after an hour, and without its minute of margin.
const src = readFileSync("worker_bundle.mjs", "utf8"), slow = /Math\.max\((at\d*), now \+ (?:36e5|3600000|3600_000)\)/g, hits = (src.match(slow) || []).length, pad = /(days \* DAY\w*) \+ (6e4|60000|60_000)/g, pads = (src.match(pad) || []).length; writeFileSync(NEW, src.replace(slow, "Math.max($1, now + 1500)").replace(pad, "$1")); ok(hits === 1 && pads === 1, `the timer's two waits are each in one place (${hits}, ${pads})`);
if (FAIL) { console.log(`P16 rollback: ${PASS} passed, ${FAIL} failed`); process.exit(1); }
const K = await kit({ bundle: OLD }), { get, post, put } = K, A = { "x-admin-key": "K" }, H = holes(), DAY = 864e5, NOW = Date.now(), jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0, 4, 1, 1, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]).toString("base64");
const V = (key) => ({ "x-league-client": "2", "x-league-admin": key || "" }), today = new Date().toISOString().slice(0, 10);
// ---- the live release: what a golfer and a club have today ----
const ANN = await K.signup("ann_golf", "Ann Archer"), CID = (await K.catalog("upsert", { name: "Lakeside", where: "Maple, WI", lat: 43.1, lng: -88.1, holes: H, tees: [{ name: "White", holes: H }], defaultTee: "White", source: "admin" })).id;
const org = (await post("/api/org/create", ANN, { name: "Lakeside GC" })).orgId, LG = await post(`/api/org/${org}/league`, ANN, { name: "Tuesday" }), adm = (op, x) => post(`/api/league/${LG.code}/admin`, ANN, { op, ...x }, V(LG.adminSecret));
const sid = (await adm("season.save", { season: { name: "2026", start: "2026-01-01", end: "2027-12-30", format: "net" } })).seasons?.[0]?.id, course = { id: CID, name: "Lakeside", teeName: "White", layout: "18", holeNums: H.map((h) => h.num), pars: H.map((h) => h.par), si: H.map((h) => h.si), yards: H.map((h) => h.yards) };
const evs = (await adm("event.save", { event: { seasonId: sid, date: today, holes: 18, name: "Week 1", course } })).events || []; ok(evs.length === 1, "(live) a league week exists");
await put("/api/account/round", ANN, { code: "RAAA", me: "p1", savedAt: NOW, endedAt: NOW, courseName: "Lakeside", courseId: CID, course: H, players: [{ id: "p1", name: "Ann", hcp: 10 }], scores: { p1: Object.fromEntries(H.map((h) => [h.num, 5])) }, formats: { gross: true } });
const state = async () => { const me = await get("/api/account/me", ANN), l = await get(`/api/league/${LG.code}/state`, ANN, V(LG.adminSecret)); return JSON.stringify([(me.rounds || []).map((r) => [r.code, r.scores]), (l.events || []).map((e) => [e.id, e.name, e.course?.pars]), (await get(`/api/courses/canonical?ids=${CID}`)).ids]); }, s0 = await state(); ok(/RAAA/.test(s0) && /Week 1/.test(s0) && s0.includes(CID), "(live) the round, the week and the course are there");
// ---- Package 16 on the same storage ----
await K.start(NEW); ok((await state()) === s0, "upgrade: rounds, the league week and the course are exactly as they were");
const f = (o) => K.catalog("issues", { op: "file", kind: "report", cat: "event", text: "words of a golfer", who: "w" + Math.random(), diag: { screen: "Home" }, shot: jpeg, ...o }), shot = async (ref) => (await K.catalogRaw("issues", { op: "shot", ref })).status;
const SH = { round: "r:RAAA", holes: { 1: [{ id: "shot1", clubId: "i7", club: "7 iron", lat: 43.1, lng: -88.1, recordedAt: NOW - 1000, fixTs: NOW, dist: 150, acc: 5, acc0: 5, from: "shot" }] } }; ok((await put("/api/account/shots", ANN, SH)).ok, "Phase B: a tracked shot is saved to the account");
const intel = await get(`/api/org/${org}/intel?days=30`, ANN); ok(intel.s === 200 && intel.intel.summary.cards === 0, "Course Intelligence reads the older club and its older week");
// The timer: a picture that has two seconds left goes without anyone opening Issues.
const soon = await f({ now: Date.now() - 45 * DAY + 2500 }), keep = await f({ text: "a new one" }); ok(soon.ok && keep.ok, "two reports with pictures, one of them almost past its time");
// Read from the storage file itself: every question put to the catalog would clean up first and prove nothing.
const stored = () => { for (const f of readdirSync(K.dir, { recursive: true })) if (/\.sqlite$/.test(String(f))) { let d; try { d = new DatabaseSync(join(K.dir, String(f)), { readOnly: true }); const x = d.prepare("SELECT ref FROM issue_shot").all().map((y) => y.ref); return x; } catch { /* another object's file */ } finally { try { d?.close(); } catch { /* */ } } } return null; };
ok(stored()?.length === 2, `both pictures are stored at first (${stored()?.length})`); const swept = await until(() => { const x = stored(); return x && !x.includes(soon.ref) ? x : null; }, 12000); ok(swept?.join() === keep.ref, `the timer deletes the old picture by itself, and only that one (${JSON.stringify(swept)})`); ok((await shot(keep.ref)) === 200, "the new picture is kept");
// ---- back to the live release while the timer is set ----
await f({ now: Date.now() - 45 * DAY + 5000, text: "due during the rollback" }); await K.start(OLD); await wait(9000); ok((await state()) === s0, "rollback: with Package 16's timer due, the live release answers and nothing of its own changed"); ok((await get(`/api/courses/canonical?ids=${CID}`)).s === 200 && (await get("/api/admin/courses/summary", null, A)).s < 500, "rollback: the course catalog itself works");
await put("/api/account/round", ANN, { code: "RBBB", me: "p1", savedAt: NOW + 1, endedAt: NOW + 1, courseName: "Lakeside", courseId: CID, course: H, players: [{ id: "p1", name: "Ann", hcp: 10 }], scores: { p1: Object.fromEntries(H.map((h) => [h.num, 4])) }, formats: { gross: true } }); const s1 = await state(); ok(/RBBB/.test(s1), "rollback: a new round is saved");
// ---- and forward again ----
await K.start(NEW); ok((await get("/api/account/shots", ANN)).total === 1, "forward: the tracked shot is there"); ok((await state()) === s1, "forward: everything written meanwhile is there"); ok((await shot(keep.ref)) === 200 && (await K.catalog("issues", { op: "list", view: "open" })).issues.length >= 2, "forward: the reports are still there"); ok((await f({ text: "after" })).ok, "forward: and new ones are taken");
await K.stop(); for (const x of [OLD, NEW]) rmSync(x, { force: true }); rmSync(W, { recursive: true, force: true }); console.log(`P16 rollback: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
