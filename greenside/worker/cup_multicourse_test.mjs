// Tests for the Ryder Cup multi-course + scoring changes.
//  - Real cup.ts engine: clinch threshold, 18-hole Nassau completion, 9-hole Nassau fallback.
//  - Faithful mirror of the CupEvent DO: schemaVersion-2 migration, per-session course resolution,
//    lock-on-first-score, persistent lock, default-course change pinning, stale-score rejection,
//    hole-bounds and slot-legality guards.
// Run: node worker/cup_multicourse_test.mjs   (transpiles ../src/lib/cup.ts via esbuild at startup)
import { build } from "esbuild";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { tmpdir } from "os";
const here = dirname(fileURLToPath(import.meta.url));
const engineOut = join(tmpdir(), `cup_engine_${process.pid}.mjs`);
await build({ entryPoints: [join(here, "../src/lib/cup.ts")], bundle: true, format: "esm", outfile: engineOut, logLevel: "silent" });
const { clinch, computeMatch } = await import(engineOut);

let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log("FAIL:", m)); };

// ---------- cup.ts engine ----------
// clinch: 6½ of 12 wins outright (not 7); retain = 6.
ok(clinch(12).toWin === 6.5 && clinch(12).toRetain === 6, "clinch 12 -> win 6.5, retain 6");
ok(clinch(11).toWin === 6 && clinch(11).toRetain === 5.5, "clinch 11 -> win 6, retain 5.5");
ok(clinch(6).toWin === 3.5, "clinch 6 -> win 3.5");

const pars18 = [4,5,4,3,4,4,5,3,4,4,4,5,3,4,4,3,5,4];
const sis18 = [7,3,11,1,15,5,17,13,9,8,4,12,2,16,6,18,14,10];
const pars9 = pars18.slice(0,9), sis9 = sis18.slice(0,9);
const singles = (ga, gb, course, scoring) => computeMatch({
  format: "singles", method: "gross",
  sideA: [{ id: "a", hcp: 0 }], sideB: [{ id: "b", hcp: 0 }],
  gross: { a: ga, b: gb }, course, scoring,
});

// 18-hole Nassau: front all pars (halved), A wins holes 10-14 then halves rest -> back/total to A.
{
  const ga = [...pars18]; const gb = [...pars18];
  for (let i = 9; i <= 13; i++) gb[i] = pars18[i] + 1; // A wins back-9 holes 10-14
  const r = singles(ga, gb, { pars: pars18, sis: sis18 }, "nassau");
  ok(r.scoring === "nassau" && r.segments.length === 3, "18-hole nassau -> 3 segments");
  ok(r.final === true, "18-hole nassau all 18 played -> final");
  // front halved -> 0.5/0.5; back A; total A  => A 2.5, B 0.5
  ok(r.points.A === 2.5 && r.points.B === 0.5, "18-hole nassau points 2.5-0.5");
}

// Nassau must NOT be final while a segment is live: play only the front 9, leave back blank.
{
  const ga = Array(18).fill(null), gb = Array(18).fill(null);
  for (let i = 0; i < 9; i++) { ga[i] = pars18[i]; gb[i] = i < 5 ? pars18[i] + 1 : pars18[i]; } // A wins front
  const r = singles(ga, gb, { pars: pars18, sis: sis18 }, "nassau");
  ok(r.final === false, "nassau with back 9 unplayed is NOT final");
  ok(r.points.A === 1 && r.points.B === 0, "nassau banks the completed front-9 point only");
}

// 9-hole course requested as Nassau -> falls back to one-point match play (no overlapping segments).
{
  const ga = [...pars9]; const gb = [...pars9]; gb[0] = pars9[0] + 1; gb[1] = pars9[1] + 1; // A up 2
  const r = singles(ga, gb, { pars: pars9, sis: sis9 }, "nassau");
  ok(r.scoring === "match", "9-hole nassau -> match-play fallback");
  ok(!r.segments, "9-hole fallback has no nassau segments");
  ok(r.final === true && r.points.A === 1 && r.points.B === 0, "9-hole fallback: 1 point to A");
}

// ---------- DO mirror: migration / resolution / lock ----------
const mkCourse = (id, name, holes) => ({ id, catalogCourseId: null, name, where: "", lat: 43, lng: -88, holes, addedAt: 1 });
const holes18 = pars18.map((p, i) => ({ num: i + 1, par: p, si: sis18[i], yards: 400 }));
const holes9 = pars9.map((p, i) => ({ num: i + 1, par: p, si: sis9[i], yards: 400 }));

function sessionHasScore(st, sid) { return st.matches.some((mt) => mt.sessionId === sid && Object.values(mt.scores || {}).some((a) => Array.isArray(a) && a.some((v) => v != null))); }
const snapToLegacy = (s) => ({ name: s.name, where: s.where || "", lat: s.lat ?? null, lng: s.lng ?? null, holes: s.holes });
function migrate(s) {
  if (!s.courses) s.courses = {};
  if ((s.schemaVersion || 0) < 2) {
    if (s.course && !s.courses["legacy"]) s.courses["legacy"] = mkCourse("legacy", s.course.name, s.course.holes);
    if (!s.defaultCourseId) s.defaultCourseId = s.course ? "legacy" : null;
    for (const sess of s.sessions || []) {
      if (sess.courseId === undefined) sess.courseId = null;
      if (!sess.courseLockedAt && s.defaultCourseId && sessionHasScore(s, sess.id)) {
        if (!sess.courseId) sess.courseId = s.defaultCourseId;
        sess.courseLockedAt = s.createdAt || 1;
      }
    }
    s.schemaVersion = 2;
  }
  if (s.defaultCourseId && s.courses[s.defaultCourseId]) s.course = snapToLegacy(s.courses[s.defaultCourseId]);
  return s;
}
function sessionCourse(st, sid) { const sess = st.sessions.find((s) => s.id === sid); const id = sess && sess.courseId ? sess.courseId : st.defaultCourseId; return id && st.courses[id] ? st.courses[id] : null; }
function holeCount(st, sid) { const sn = sessionCourse(st, sid); return sn?.holes?.length || st.course?.holes?.length || 18; }
function doScore(st, data) {
  const mt = st.matches.find((x) => x.id === data.matchId); if (!mt) return false;
  const slot = String(data.slot || ""); if (!slot) return false;
  const teamBall = mt.format === "foursomes" || mt.format === "scramble";
  const legal = teamBall ? (slot === "A" || slot === "B") : (mt.sideA.includes(slot) || mt.sideB.includes(slot));
  if (!legal) return false;
  const sess = st.sessions.find((s) => s.id === mt.sessionId);
  const n = holeCount(st, mt.sessionId);
  const hole = Number(data.hole); if (!Number.isInteger(hole) || hole < 0 || hole >= n) return false;
  if (data.expectedCourseId != null) { const effId = sess && sess.courseId ? sess.courseId : st.defaultCourseId; if (String(data.expectedCourseId) !== String(effId || "")) return false; }
  const v = data.value; const val = v == null ? null : Math.max(1, Math.min(20, Math.round(v)));
  if (!mt.scores[slot]) mt.scores[slot] = new Array(n).fill(null);
  mt.scores[slot][hole] = val;
  if (val != null && sess && !sess.courseLockedAt) { if (!sess.courseId) sess.courseId = st.defaultCourseId || null; sess.courseLockedAt = 2; }
  return true;
}
function setDefaultCourse(st, id) {
  if (!st.courses[id]) return false;
  for (const sess of st.sessions) { if (!sess.courseLockedAt && sessionHasScore(st, sess.id)) { if (!sess.courseId) sess.courseId = st.defaultCourseId || null; sess.courseLockedAt = 2; } }
  st.defaultCourseId = id; st.course = snapToLegacy(st.courses[id]); return true;
}

// Legacy Cup (pre-migration): one course, one session already scored.
function legacyState() {
  return {
    createdAt: 1, course: { name: "Old Course", holes: holes18 },
    sessions: [{ id: "s1", name: "Day1", format: "singles", order: 0 }],
    matches: [{ id: "m1", sessionId: "s1", format: "singles", sideA: ["a"], sideB: ["b"], scores: { a: (() => { const x = Array(18).fill(null); x[0] = 4; return x; })(), b: Array(18).fill(null) } }],
  };
}

// Scored legacy session survives migration and gets pinned+locked.
{
  const st = migrate(legacyState());
  ok(st.schemaVersion === 2 && st.courses["legacy"], "migration mints legacy snapshot + v2");
  ok(st.sessions[0].courseId === "legacy" && st.sessions[0].courseLockedAt, "scored legacy session pinned + locked");
  // Add a second course and change default -> the scored session must NOT move.
  st.courses["c2"] = mkCourse("c2", "New Course", holes18);
  setDefaultCourse(st, "c2");
  ok(st.sessions[0].courseId === "legacy", "scored legacy session stays on its course after default change");
  ok(st.defaultCourseId === "c2", "default changed to c2");
}

// Unplayed inheriting session follows a new default; explicit override does not.
{
  const st = migrate({
    createdAt: 1, schemaVersion: 2, course: { name: "A", holes: holes18 },
    courses: { legacy: mkCourse("legacy", "A", holes18), c2: mkCourse("c2", "B", holes18) }, defaultCourseId: "legacy",
    sessions: [{ id: "u", name: "U", format: "singles", order: 0, courseId: null }, { id: "o", name: "O", format: "singles", order: 1, courseId: "c2" }],
    matches: [],
  });
  setDefaultCourse(st, "c2");
  ok(sessionCourse(st, "u").id === "c2", "unplayed inheriting session follows new default");
  ok(sessionCourse(st, "o").id === "c2", "explicit override unchanged (was already c2)");
  const st2 = migrate({ createdAt: 1, schemaVersion: 2, course: { name: "A", holes: holes18 }, courses: { legacy: mkCourse("legacy", "A", holes18), c2: mkCourse("c2", "B", holes18) }, defaultCourseId: "legacy", sessions: [{ id: "o", name: "O", format: "singles", order: 0, courseId: "legacy" }], matches: [] });
  setDefaultCourse(st2, "c2");
  ok(sessionCourse(st2, "o").id === "legacy", "explicit override stays put when default changes");
}

// First score permanently pins an inherited course; clearing scores does not unlock.
{
  const st = migrate({
    createdAt: 1, schemaVersion: 2, course: { name: "A", holes: holes18 },
    courses: { legacy: mkCourse("legacy", "A", holes18), c2: mkCourse("c2", "B", holes18) }, defaultCourseId: "legacy",
    sessions: [{ id: "s", name: "S", format: "singles", order: 0, courseId: null }],
    matches: [{ id: "m", sessionId: "s", format: "singles", sideA: ["a"], sideB: ["b"], scores: {} }],
  });
  ok(doScore(st, { matchId: "m", slot: "a", hole: 0, value: 4 }) === true, "first score accepted");
  ok(st.sessions[0].courseId === "legacy" && st.sessions[0].courseLockedAt, "first score pins + locks inherited course");
  // Clear the score, then change default -> session stays locked on legacy.
  st.matches[0].scores.a[0] = null;
  setDefaultCourse(st, "c2");
  ok(st.sessions[0].courseId === "legacy", "clearing scores does NOT unlock the pinned course");
}

// Stale score submission rejected; correct one accepted.
{
  const st = migrate({
    createdAt: 1, schemaVersion: 2, course: { name: "A", holes: holes18 },
    courses: { legacy: mkCourse("legacy", "A", holes18) }, defaultCourseId: "legacy",
    sessions: [{ id: "s", name: "S", format: "singles", order: 0, courseId: null }],
    matches: [{ id: "m", sessionId: "s", format: "singles", sideA: ["a"], sideB: ["b"], scores: {} }],
  });
  ok(doScore(st, { matchId: "m", slot: "a", hole: 0, value: 4, expectedCourseId: "WRONG" }) === false, "stale scorecard id rejected");
  ok(doScore(st, { matchId: "m", slot: "a", hole: 0, value: 4, expectedCourseId: "legacy" }) === true, "matching scorecard id accepted");
}

// Slot legality + hole bounds (18 vs 9).
{
  const st = migrate({
    createdAt: 1, schemaVersion: 2, course: { name: "A", holes: holes18 },
    courses: { legacy: mkCourse("legacy", "A", holes18), nine: mkCourse("nine", "N", holes9) }, defaultCourseId: "legacy",
    sessions: [{ id: "big", name: "18", format: "singles", order: 0, courseId: "legacy" }, { id: "sm", name: "9", format: "singles", order: 1, courseId: "nine" }],
    matches: [{ id: "m18", sessionId: "big", format: "singles", sideA: ["a"], sideB: ["b"], scores: {} }, { id: "m9", sessionId: "sm", format: "singles", sideA: ["a"], sideB: ["b"], scores: {} }],
  });
  ok(doScore(st, { matchId: "m18", slot: "zzz", hole: 0, value: 4 }) === false, "illegal slot (not a player) rejected");
  ok(doScore(st, { matchId: "m18", slot: "a", hole: 17, value: 4 }) === true, "18-hole: hole 17 in bounds");
  ok(doScore(st, { matchId: "m9", slot: "a", hole: 9, value: 4 }) === false, "9-hole: hole 9 out of bounds");
  ok(doScore(st, { matchId: "m9", slot: "a", hole: 8, value: 4 }) === true, "9-hole: hole 8 in bounds");
}

// ---------- historical-input freeze (D3a) ----------
function matchInputs(state, mt, byId) {
  const sess = (state.sessions || []).find((s) => s.id === mt.sessionId);
  const method = sess?.lockedMethod ?? state.method;
  const scoring = sess?.lockedScoring ?? state.scoring ?? "match";
  const hcpOf = (id) => (mt.lockedHcps && mt.lockedHcps[id] != null ? mt.lockedHcps[id] : (byId[id]?.hcp ?? 0));
  return { method, scoring, hcpOf };
}
function freezeOnScore(state, mt, sess) {
  if (!sess.lockedMethod) { sess.lockedMethod = state.method; sess.lockedScoring = state.scoring; }
  if (!mt.lockedHcps) { mt.lockedHcps = {}; for (const pid of [...mt.sideA, ...mt.sideB]) { const p = state.roster.find((r) => r.id === pid); mt.lockedHcps[pid] = p ? p.hcp : 0; } }
}
{
  const state = { method: "low", scoring: "match", roster: [{ id: "p1", hcp: 10 }, { id: "p2", hcp: 4 }], sessions: [{ id: "s1" }], matches: [{ id: "m1", sessionId: "s1", format: "singles", sideA: ["p1"], sideB: ["p2"], scores: {} }] };
  const byId = Object.fromEntries(state.roster.map((p) => [p.id, p]));
  const mt = state.matches[0], sess = state.sessions[0];
  let inp = matchInputs(state, mt, byId);
  ok(inp.hcpOf("p1") === 10 && inp.method === "low", "pre-play inputs are live");
  freezeOnScore(state, mt, sess);
  ok(sess.lockedMethod === "low" && mt.lockedHcps.p1 === 10, "first score freezes method + handicaps");
  byId.p1.hcp = 20; state.method = "full"; // commissioner edits after play
  inp = matchInputs(state, mt, byId);
  ok(inp.hcpOf("p1") === 10 && inp.method === "low", "frozen match ignores later handicap/method edits");
  const mt2 = { id: "m2", sessionId: "s2", format: "singles", sideA: ["p1"], sideB: ["p2"], scores: {} };
  state.sessions.push({ id: "s2" }); state.matches.push(mt2);
  const inp2 = matchInputs(state, mt2, byId);
  ok(inp2.hcpOf("p1") === 20 && inp2.method === "full", "an unplayed match still uses current live inputs");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
