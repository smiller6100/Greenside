// PAR9 — scorecard-first course data against the REAL worker + Durable Objects (miniflare), including an upgrade over
// persisted storage:
//   Phase A (pre-PAR9 production gate): the worker bundled with competition.ts's PAR9-GATE block stripped — exactly the
//     gate production runs today (structural errors only; a par/yardage conflict was a warning). A commissioner picks
//     The Legends at Merrill Hills, White tees, with hole 9 carrying par 5 (170 yds): ACCEPTED, scored, locked. This
//     reproduces the owner's Ryder Cup.
//   Phase B (this build, same storage): the snapshot is never silently rewritten; the same card is refused by addCourse,
//     the legacy "course" message and /api/cup/create; the commissioner's audited correction overlays par 3 (reason,
//     impact, audit trail); non-commissioners are refused; a finalized Cup still accepts the audited correction.
//   Catalog precedence: a worse provider card never replaces a better one; geometry (savehole / holemap numbering / an
//     "osm" upsert) never changes par or card yardage; admin whole-catalog audit + review queue; admin correction with
//     reason -> version bump, provenance admin, verified (then write-protected).
// Run: node worker/par9_routes_test.mjs   (needs worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { build } from "esbuild";
import { join } from "node:path";
import { readFileSync, mkdtempSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DOC = (c) => ({ className: c, useSQLite: true });
const OLD = join(ROOT, "_par9_prodgate_bundle.mjs");
// Pre-PAR9 production gate: strip the PAR9-GATE block from competition.ts at bundle time (nothing else differs for
// the paths exercised in phase A).
await build({ entryPoints: [join(ROOT, "worker/index.ts")], bundle: true, format: "esm", outfile: OLD, logLevel: "silent",
  plugins: [{ name: "prodgate", setup(b) { b.onLoad({ filter: /worker[\\/]competition\.ts$/ }, (a) => ({ contents: readFileSync(a.path, "utf8").replace(/\/\/ PAR9-GATE-START[\s\S]*?\/\/ PAR9-GATE-END/, ""), loader: "ts" })); } }] });
const PERSIST = mkdtempSync(join(tmpdir(), "par9-"));
let mf = null;
const boot = async (script) => { if (mf) await mf.dispose(); mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: script, compatibilityDate: "2026-05-21", durableObjectsPersist: PERSIST,
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DOC("GolfRound"), COURSE_CATALOG: DOC("CourseCatalog"), USER_PROFILE: DOC("UserProfile"), LEAGUE: DOC("League"), CUP_EVENT: DOC("CupEvent"), ACCOUNT_CRED: DOC("AccountCred"), RATE_LIMIT: DOC("RateLimit"), ORG: DOC("Organization") } }); await mf.ready; };
console.log("PAR9 scorecard-first routes (real worker + DOs, pre-PAR9 -> PAR9 on persisted storage)");
const base = "http://127.0.0.1:8787";
let ip = 10;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _raw: t, _status: r.status }; } };
const api = async (p, b, h = {}) => { const r = await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(ip++ % 200) + 1}`, ...h }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await J(r) }; };
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ADM = { "x-admin-key": "K" };
const fx = (f) => JSON.parse(readFileSync(join(ROOT, "worker/fixtures/par9", f), "utf8"));
const merrill = fx("catalog/c_d33c5b93.json");
const white = merrill.tees.find((t) => t.name === "White");
const badHoles = white.holes.map((h) => ({ num: h.num, par: h.num === 9 ? 5 : h.par, si: h.si, yards: h.yards }));
const goodHoles = white.holes.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: h.yards }));
const cupCourse = (holes) => ({ catalogCourseId: null, customCard: { reason: "organizer card" }, name: "The Legends At  Merrill Hills", where: "Waukesha WI", lat: merrill.lat, lng: merrill.lng, holes, teeName: "White", layout: "18", qa: { ok: true, errors: [], warnings: 1 } });
const sock = async (code, token) => {
  const r = await mf.dispatchFetch(`${base}/api/cup/${code}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const inbox = []; ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  return { ws, inbox, send: (o) => ws.send(JSON.stringify(token ? { ...o, token } : o)) };
};
const cupState = async (code) => (await api(`/api/cup/${code}`)).body;

// ================= Phase A: production gate (pre-PAR9) =================
await boot(OLD);
const cup = (await api("/api/cup/create", { name: "Owner Cup", method: "gross", teams: { A: { name: "USA", color: "#15392a" }, B: { name: "Europe", color: "#9a2b2b" } } }, await creatorH())).body;
let A = await sock(cup.code, cup.adminToken);
A.send({ type: "addCourse", setDefault: true, course: cupCourse(badHoles) }); await sleep(250);
let st = await cupState(cup.code);
const snapId = st.defaultCourseId;
ok(snapId && st.courses[snapId].holes[8].par === 5 && st.courses[snapId].holes[8].yards === 170, "pre-PAR9 gate ACCEPTS White hole 9 'par 5, 170 yds' (the owner's Cup)");
A.send({ type: "sessionAdd", name: "Day 1 Singles", format: "singles" }); await sleep(150);
A.send({ type: "rosterAdd", players: [{ name: "Sam", hcp: 0, team: "A" }, { name: "Lee", hcp: 0, team: "B" }] }); await sleep(200);
st = await cupState(cup.code);
A.send({ type: "matchAdd", sessionId: st.sessions[0].id, sideA: [st.roster[0].id], sideB: [st.roster[1].id] }); await sleep(200);
st = await cupState(cup.code);
const mt = st.matches[0], sam = st.roster[0].id, lee = st.roster[1].id;
// Sam taps "par" on hole 9 (records the snapshot's par 5); Lee enters a real 3.
A.send({ type: "score", matchId: mt.id, slot: sam, hole: 8, value: 5, expectedCourseId: snapId }); await sleep(150);
A.send({ type: "score", matchId: mt.id, slot: lee, hole: 8, value: 3, expectedCourseId: snapId }); await sleep(250);
st = await cupState(cup.code);
ok(st.sessions[0].courseLockedAt && st.matches[0].scores[sam][8] === 5, "scored + locked on the bad snapshot");
const frozen = JSON.stringify(st.courses[snapId]);
try { A.ws.close(); } catch { /* */ }

// ================= Phase B: this build on the same storage =================
await boot(join(ROOT, "worker_bundle.mjs"));
st = await cupState(cup.code);
ok(JSON.stringify(st.courses[snapId]) === frozen, "upgrade never rewrites the stored snapshot");
A = await sock(cup.code, cup.adminToken);
const nCourses = Object.keys(st.courses).length;
A.send({ type: "addCourse", setDefault: false, course: cupCourse(badHoles) }); await sleep(200);
A.send({ type: "course", course: cupCourse(badHoles) }); await sleep(200);
st = await cupState(cup.code);
ok(Object.keys(st.courses).length === nCourses && st.defaultCourseId === snapId, "PAR9 gate refuses the par-5/170 card on addCourse AND the legacy 'course' message");
const c2 = (await api("/api/cup/create", { name: "Bad seed", course: cupCourse(badHoles), teams: { A: { name: "A" }, B: { name: "B" } } }, await creatorH())).body;
const s2 = await cupState(c2.code);
ok(c2.code && !Object.keys(s2.courses || {}).length && !s2.course, "create with the bad card: no snapshot seeded (and no legacy course to migrate)");
const c3 = (await api("/api/cup/create", { name: "Good seed", course: cupCourse(goodHoles), teams: { A: { name: "A" }, B: { name: "B" } } }, await creatorH())).body;
ok(Object.keys((await cupState(c3.code)).courses).length === 1, "create with the correct card seeds the snapshot");
// Non-commissioner refused.
const P = await sock(cup.code, null);
P.send({ type: "courseCorrect", snapshotId: snapId, holes: [{ num: 9, field: "par", to: 3 }], reason: "I think it's a 3" }); await sleep(200);
ok(P.inbox.some((m) => m.type === "denied" && m.action === "courseCorrect"), "a non-commissioner cannot correct the course card");
// Finalize first: the audited correction is still allowed on a final Cup.
A.send({ type: "cupFinalize", reason: "rain" }); await sleep(200);
A.send({ type: "courseCorrect", snapshotId: snapId, holes: [{ num: 9, field: "par", to: 3 }], reason: "" }); await sleep(200);
ok(A.inbox.some((m) => m.type === "courseCorrected" && m.ok === false && m.error === "reason-required") && !((await cupState(cup.code)).courseCorrections || []).length, "a correction to a FINAL Cup still needs a stated reason (an official result)");
A.send({ type: "courseCorrect", snapshotId: snapId, holes: [{ num: 9, field: "par", to: 3 }], reason: "Published scorecard: hole 9 is a par 3", evidence: "GolfAdvisor/GolfLink cards, OSM par=3, legacy seed" }); await sleep(300);
st = await cupState(cup.code);
// [P9-INTEG] GET /api/cup is a visitor read and, since CUP9, allowlisted (CUP_PUBLIC): it carries the correction (so every
// golfer's screen shows the corrected par) but not who made it or the commissioner-only impact analysis. Read those from
// the commissioner's own reply.
const pub = (st.courseCorrections || [])[0];
ok(pub && pub.holes[0].to === 3 && !("by" in pub) && !("impact" in pub), "visitors/players get the correction (par 3) without who made it or the impact analysis");
const corr = { ...pub, ...(A.inbox.filter((m) => m.type === "courseCorrected" && m.ok).pop()?.correction || {}) };
ok(corr && corr.holes[0].from === 5 && corr.holes[0].to === 3 && corr.reason && corr.evidence, "correction stored append-only with from/to, reason and evidence");
ok(JSON.stringify(st.courses[snapId]) === frozen, "the snapshot itself is still byte-identical (immutable)");
ok(corr.impact.parTapSuspects.some((s) => s.slot === sam && s.value === 5) && corr.impact.resultChanges.length === 0, "impact: Sam's 5 flagged as a likely par-tap; match result unchanged (par-only)");
ok(st.matches[0].scores[sam][8] === 5, "recorded scores are never changed by the correction");
ok((st.audit || []).some((a) => a.slot === "course:par" && a.hole === 9 && a.from === 5 && a.to === 3), "Cup audit trail shows the course correction");
ok(st.finalizedAt, "Cup remains finalized");
try { A.ws.close(); P.ws.close(); } catch { /* */ }

// ================= Catalog precedence + geometry + admin audit/correction =================
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG");
const cat = ns.get(ns.idFromName("global"));
const upsert = async (body) => (await cat.fetch("https://do/upsert", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
const card = { name: merrill.name, where: merrill.where, lat: merrill.lat, lng: merrill.lng, holes: merrill.holes, tees: merrill.tees, defaultTee: "White" };
const u1 = await upsert({ ...card, source: "provider" });
const cid = u1.id;
const badTees = merrill.tees.map((t) => ({ ...t, holes: t.holes.map((h) => (h.num === 9 ? { ...h, par: 5 } : h)) }));
const u2 = await upsert({ ...card, holes: merrill.holes.map((h) => (h.num === 9 ? { ...h, par: 5 } : h)), tees: badTees, source: "provider" });
let g = await api(`/api/courses/${cid}`);
ok(u2.kept && /more holes in doubt/.test(u2.reason || "") && g.body.holes[8].par === 3, `a provider refresh with hole 9 par 5 is refused (${u2.reason}); card keeps par 3`);
let raw = await api(`/api/admin/courses/qa?id=${cid}&tee=White`, null, ADM);
// P13: a par 5 of 170 yards cannot be right, so that copy is kept and listed, and it does not put a possible par in doubt
ok(raw.body.candidates.length === 1 && raw.body.trust && raw.body.trust.status === "consistent" && (raw.body.trust.notes || []).some((n) => /disagrees on par for hole 9\./.test(n)), `a refused impossible card is kept and listed; the possible par is not doubted (${raw.body.trust?.status} ${JSON.stringify(raw.body.trust?.notes)})`);
{ // a copy whose par IS possible for the length (hole 17, 463 yards: par 5 on another copy) still asks for a person
  const T = (hs) => hs.map((h) => (h.num === 17 ? { ...h, par: 5 } : h)), W = { ...card, name: `${merrill.name} Review` }, w1 = await upsert({ ...W, source: "provider" }); await upsert({ ...W, courseId: w1.id, holes: T(merrill.holes), tees: merrill.tees.map((t) => ({ ...t, holes: T(t.holes) })), source: "scan" });
  const q = await api(`/api/admin/courses/qa?id=${w1.id}&tee=White`, null, ADM); ok(q.body.candidates.length === 1 && q.body.trust?.status === "review", `a possible disagreement still goes to review (${q.body.candidates?.length} kept, ${q.body.trust?.status})`); }
const u3 = await upsert({ ...card, source: "osm" });
ok(u3.kept && /geometry/.test(u3.reason || ""), "an 'osm' (geometry) source never writes the card");
// Crowd geometry for hole 9 tagged par 5, and holemap numbering with a card: card unchanged.
const green = [merrill.lat + 0.002, merrill.lng];
const sh = await api("/api/savehole", { lat: merrill.lat, lng: merrill.lng, holeNum: 9, par: 5, courseName: merrill.name, mapCourse: merrill.name, holes: 18, courseId: cid, green: { lat: green[0], lng: green[1], src: "tap" }, tee: { lat: green[0] - 175 / 110540, lng: green[1], src: "tap" } }, { "x-admin-key": "K" });
await api("/api/holemap", { lat: merrill.lat, lng: merrill.lng, holes: 18, card: badHoles, course: merrill.name, courseId: cid });
g = await api(`/api/courses/${cid}`);
ok(sh.body.ok && g.body.holes[8].par === 3 && g.body.tees.find((t) => t.name === "White").holes[8].yards === 170, "map geometry (crowd hole 9 'par 5', holemap numbering) never changes par or card yardage");
raw = await api(`/api/admin/courses/qa?id=${cid}&tee=White`, null, ADM);
ok((raw.body.yardageAlerts || []).some((a) => a.num === 9 && a.cardYds === 170), `mapped-vs-card discrepancy raises an admin yardage alert (${JSON.stringify((raw.body.yardageAlerts || []).find((a) => a.num === 9))})`);
// Wanaki (production record): review with transposed holes.
const wan = fx("catalog/c_2c27eec4.json");
const wid = (await upsert({ name: wan.name, where: "Menomonee Falls, WI", lat: wan.lat, lng: wan.lng, holes: wan.holes, tees: wan.tees, defaultTee: wan.defaultTee, source: "provider" })).id;
ok((await api("/api/admin/courses/audit")).status === 401, "whole-catalog audit is admin-only");
const au = await api("/api/admin/courses/audit", null, ADM);
const wrow = (au.body.courses || []).find((c) => c.id === wid);
ok(au.body.ok && au.body.counts.courses >= 2 && wrow && wrow.status === "review" && wrow.issues.some((i) => i.code === "par-swap"), `audit lists every course; Wanaki in the review queue (${wrow?.status}, ${wrow?.parErrors} holes)`);
// Admin correction: no written reason is asked for (P13); preview writes nothing; then par fixed, verified, logged.
let cr = await api("/api/admin/courses/correct", { id: wid, baseVersion: 1, holes: [{ num: 2, yards: [{ tee: "Blue", yards: 401 }] }], preview: true }, ADM);
ok(cr.body.ok === true && cr.body.preview === true, `an admin correction asks for no written reason (${cr.body.error || "ok"})`);
ok((await api("/api/admin/courses/correct", { id: wid, reason: "x x x", holes: [] })).status === 401, "admin correction is admin-only");
const fix = wan.tees.filter((t) => t.name !== "Red").map((t) => { const y = (n) => t.holes.find((h) => h.num === n).yards; return { tee: t.name, sw: [[2, y(3)], [3, y(2)], [5, y(6)], [6, y(5)]] }; });
const holesFix = [2, 3, 5, 6].map((n) => ({ num: n, yards: fix.map((f) => ({ tee: f.tee, yards: f.sw.find((x) => x[0] === n)[1] })) }));
cr = await api("/api/admin/courses/correct", { id: wid, baseVersion: 1, holes: holesFix, reason: "Gold/White/Blue yardage columns 2/3 and 5/6 transposed; par row and OSM agree", evidence: "OSM par tags 2=4,3=3,5=4,6=3; Red row consistent", verify: true }, ADM);
g = await api(`/api/courses/${wid}`);
ok(cr.body.ok && cr.body.changes.length === 12 && cr.body.status === "verified" && g.body.verified && g.body.provenance === "admin" && g.body.version === 2, `admin correction applied, logged, verified (changes ${cr.body.changes?.length}, ${cr.body.status}, v${g.body.version})`);
raw = await api(`/api/admin/courses/qa?id=${wid}`, null, ADM);
ok(raw.body.corrections.length === 1 && raw.body.corrections[0].reason && raw.body.corrections[0].changes.some((c) => c.hole === 3 && c.tee === "Blue" && c.from === 396 && c.to === 224), "correction log records who/why/evidence and every from -> to");
const u4 = await upsert({ name: wan.name, where: "Menomonee Falls, WI", lat: wan.lat, lng: wan.lng, holes: wan.holes, tees: wan.tees, defaultTee: wan.defaultTee, source: "provider" });
g = await api(`/api/courses/${wid}`);
ok(u4.kept && u4.verified && g.body.tees.find((t) => t.name === "Blue").holes[2].yards === 224, "a later provider re-bank never overwrites the verified, corrected card");

await mf.dispose();
try { unlinkSync(OLD); } catch { /* */ }
try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
