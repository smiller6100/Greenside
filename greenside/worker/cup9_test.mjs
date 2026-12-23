// CUP9 — Ryder Cup completion (pure engine + real worker bundle: CupEvent over HTTP and WebSocket).
//   W  WHS, versioned per match: Appendix C allowances from the exact index with ONE rounding; a match locks its
//      calculation version and unrounded Course Handicaps at its first score; a later handicap edit never moves a
//      locked match; matches locked before CUP9 (no version) keep the legacy arithmetic exactly; a session never mixes
//   K  concessions (Rules of Golf 3.2a): hole and match, by the conceding side's golfer or the commissioner; the
//      opponent cannot concede for you; 10-minute undo for the golfer's own tap; finalized Cup -> commissioner + reason;
//      picked-up holes stay "no score" (not a loss) unless conceded
//   S  stopped matches at finalize: halve / leader-wins policy recorded on the Cup; a scheduled 9-hole match finishes
//      normally (not "stopped"); a Cup finalized before CUP9 keeps its stored outcome
//   P  points: a pairs result counts in full for each partner's personal record; team standing counted once
//   V  privacy: every non-staff Cup payload (GET, socket first frame, broadcast) is the CUP_PUBLIC allowlist; planted
//      fields reach staff only
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//        npx esbuild worker/_cup9_entry.ts --bundle --format=esm --outfile=cup9_bundle.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import * as E from "../cup9_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sum = (a) => a.reduce((x, y) => x + y, 0);
const SIS18 = Array.from({ length: 18 }, (_, i) => i + 1);

console.log("W pure: Appendix C, one rounding");
{
  const P = (id, ch) => ({ id, hcp: Math.round(ch), ch });
  // singles: CHu 11.96 v 4.14 -> 12 v 4 -> 8 strokes to the higher
  let s = E.entityStrokes({ format: "singles", method: "low", calc: E.CUP_CALC, sideA: [P("a", 11.964)], sideB: [P("b", 4.1416)] }, SIS18);
  ok(sum(s.a) === 8 && sum(s.b) === 0, `W1 singles 100%: 12 - 4 = 8 strokes (${sum(s.a)}/${sum(s.b)})`);
  // four-ball 90%: 10, 20, 0, 5 -> 9, 18, 0, 4.5 -> off the lowest: 9, 18, 0, 5 (0.5 rounds up, once)
  s = E.entityStrokes({ format: "fourball", method: "low", calc: E.CUP_CALC, sideA: [P("a1", 10), P("a2", 20)], sideB: [P("b1", 0), P("b2", 5)] }, SIS18);
  ok(sum(s.a1) === 9 && sum(s.a2) === 18 && sum(s.b1) === 0 && sum(s.b2) === 5, `W2 four-ball 90% off the lowest (${[s.a1, s.a2, s.b1, s.b2].map(sum)})`);
  // foursomes 50%: (5.4 + 6.4)/2 = 5.9 v (2.4 + 2.8)/2 = 2.6 -> round(3.3) = 3 (double rounding of 5.9->6 and 2.6->3 also 3)
  s = E.entityStrokes({ format: "foursomes", method: "low", calc: E.CUP_CALC, sideA: [P("a1", 5.4), P("a2", 6.4)], sideB: [P("b1", 2.4), P("b2", 2.8)] }, SIS18);
  ok(sum(s.A) === 3 && sum(s.B) === 0, `W3 foursomes 50% of combined, rounded once (${sum(s.A)})`);
  // the double-rounding defect: (4.5 + 0)/2 = 2.25 v 0 -> 2; legacy rounded each player first (5 + 0)/2 = 2.5 -> 3
  s = E.entityStrokes({ format: "foursomes", method: "low", calc: E.CUP_CALC, sideA: [P("a1", 4.5), P("a2", 0)], sideB: [P("b1", 0), P("b2", 0)] }, SIS18);
  const leg = E.entityStrokes({ format: "foursomes", method: "low", sideA: [{ id: "a1", hcp: 5 }, { id: "a2", hcp: 0 }], sideB: [{ id: "b1", hcp: 0 }, { id: "b2", hcp: 0 }] }, SIS18);
  ok(sum(s.A) === 2 && sum(leg.A) === 3, `W4 single rounding: 2 strokes (legacy arithmetic, kept for old matches: ${sum(leg.A)})`);
  // gross: nobody gets strokes
  s = E.entityStrokes({ format: "singles", method: "gross", calc: E.CUP_CALC, sideA: [P("a", 20)], sideB: [P("b", 0)] }, SIS18);
  ok(sum(s.a) === 0 && sum(s.b) === 0, "W5 gross: no strokes");
  // 9-hole unrated: half the index
  ok(E.cupCourseHcp({ hx: 10.4 }, { holes: Array.from({ length: 9 }, () => ({ par: 4 })) }) === 5.2 && E.cupCourseHcp({ hx: 10.4, hcp: 10 }, { holes: Array.from({ length: 18 }, () => ({ par: 4 })) }) === 10.4, "W6 unrated course: the exact index over 18 holes, half of it for a scheduled 9-hole match");
  ok(E.cupCourseHcp({ hx: 10.4 }, { holes: Array.from({ length: 18 }, () => ({ par: 4 })), rating: 74.1, slope: 131 }) === Math.round((10.4 * 131 / 113 + (74.1 - 72)) * 1e4) / 1e4, "W7 rated course: index x slope/113 + (CR - par), unrounded");
}

// ---------------- real worker ----------------
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: new URL("../worker_bundle.mjs", import.meta.url).pathname, compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const CUPNS = await mf.getDurableObjectNamespace("CUP_EVENT");
const B = "http://127.0.0.1:8787";
let ipn = 10;
const H = () => ({ "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ipn++ % 250}` });
const get = (p) => mf.dispatchFetch(B + p, { headers: H() });
const post = (p, b, h = {}) => mf.dispatchFetch(B + p, { method: "POST", headers: { ...H(), ...h }, body: JSON.stringify(b) });
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(B + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
async function sock(code) {
  const r = await mf.dispatchFetch(`${B}/api/cup/${code}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [], raw = [];
  ws.addEventListener("message", (e) => { raw.push(String(e.data)); try { msgs.push(JSON.parse(e.data)); } catch {} });
  const waitFor = async (pred, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { const m = msgs.find(pred); if (m) return m; await sleep(10); } return null; };
  return { ws, msgs, raw, waitFor, send: (o) => ws.send(JSON.stringify(o)), last: (t) => msgs.filter((m) => m.type === t).pop(), close: () => { try { ws.close(); } catch {} } };
}
const state = async (code) => (await get(`/api/cup/${code}`)).json();
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 5, 4, 4, 3, 4, 5, 4];
const cup = await (await post("/api/cup/create", { name: "Coastal Cup", course: { customCard: { reason: "test scorecard" }, name: "Oak Hollow", holes: PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 })) } }, await creatorH())).json();
const C = cup.code, ADM = cup.adminToken;
const admin = await sock(C);
let rq = 0;
const A = (o) => admin.send({ ...o, token: ADM });
const ackA = async (o) => { const reqId = "r" + rq++; A({ ...o, reqId }); return admin.waitFor((m) => m.type === "ack" && m.reqId === reqId); };
A({ type: "meta", method: "low" }); A({ type: "inviteGet" }); await sleep(200);
const INV = admin.last("invite")?.token;
// P10-A2: a guest can no longer seat themselves with the invite (account required); the commissioner seats each guest on the guest's own device.
const seat = async (id, name, hcp) => { const s = await sock(C); s.send({ type: "join", id, name, hcp, token: ADM, nonce: "nonce_" + id + "_abcdefghijklmn" }); await s.waitFor((m) => m.type === "youare"); return { s, tok: s.last("youare")?.token, id }; };
const ann = await seat("g_ann_c9", "Ann Archer", 10.4), bob = await seat("g_bob_c9", "Bob Baker", 3.6);
ok(!!ann.tok && !!bob.tok, "setup: two guest seats");
A({ type: "rosterAdd", players: [{ name: "Ida Iver", hcp: 5, team: "A" }, { name: "Gil Grant", hcp: 10, team: "B" }, { name: "Dee Dunn", hcp: 9, team: "A" }, { name: "Hal Hood", hcp: 6, team: "B" }] }); await sleep(250);
A({ type: "rosterUpdate", id: ann.id, team: "A" }); A({ type: "rosterUpdate", id: bob.id, team: "B" });
for (const [n, f] of [["Singles", "singles"], ["Four-Ball", "fourball"], ["Singles Two", "singles"], ["Stopped", "singles"]]) A({ type: "sessionAdd", name: n, format: f });
await sleep(300);
let st = await state(C);
const idOf = (n) => st.roster.find((p) => p.name === n).id;
const IDA = idOf("Ida Iver"), GIL = idOf("Gil Grant"), DEE = idOf("Dee Dunn"), HAL = idOf("Hal Hood");
const sid = (n) => st.sessions.find((s) => s.name === n).id;
A({ type: "matchAdd", sessionId: sid("Singles"), sideA: [ann.id], sideB: [bob.id] });
A({ type: "matchAdd", sessionId: sid("Four-Ball"), sideA: [ann.id, IDA], sideB: [bob.id, GIL] });
A({ type: "matchAdd", sessionId: sid("Singles Two"), sideA: [DEE], sideB: [HAL] });
A({ type: "matchAdd", sessionId: sid("Stopped"), sideA: [IDA], sideB: [GIL] });
await sleep(300); st = await state(C);
const mIn = (n) => st.matches.find((m) => m.sessionId === sid(n)).id;
const MS = mIn("Singles"), MF = mIn("Four-Ball"), M2 = mIn("Singles Two"), MX = mIn("Stopped");
const score = (matchId, slot, hole, value) => A({ type: "score", matchId, slot, hole, value, reqId: "s" + rq++ });

console.log("W worker: lock + version");
ok(st.roster.find((p) => p.id === ann.id).hx === 10.4, "W8 the exact index (one decimal) is kept next to the whole-number handicap");
score(MS, ann.id, 0, 4); score(MS, bob.id, 0, 4); await sleep(300);
st = await state(C);
let ms = st.matches.find((m) => m.id === MS);
ok(ms.calc === E.CUP_CALC && ms.lockedCh?.[ann.id] === 10.4 && ms.lockedCh?.[bob.id] === 3.6, `W9 first score locks the version and the unrounded Course Handicaps (${ms.calc} ${JSON.stringify(ms.lockedCh)})`);
ok(ms.lockedHcps?.[ann.id] === 10 && ms.lockedHcps?.[bob.id] === 4, "W10 lockedHcps carries the once-rounded values for SPAs released before CUP9");
ok(st.sessions.find((s) => s.id === sid("Singles")).calc === E.CUP_CALC, "W11 the session records its version");
const stk0 = E.matchStrokes(st, ms);
ok(sum(stk0[ann.id]) === 6 && sum(stk0[bob.id]) === 0, `W12 strokes: round(10.4) - round(3.6) = 6 (${sum(stk0[ann.id])})`);
A({ type: "rosterUpdate", id: ann.id, hcp: 18.2 }); await sleep(250);
st = await state(C); ms = st.matches.find((m) => m.id === MS);
ok(ms.lockedCh[ann.id] === 10.4 && sum(E.matchStrokes(st, ms)[ann.id]) === 6, "W13 a handicap edit after the first score never moves the locked match (failure injection: recalculation attempt)");
ok(st.roster.find((p) => p.id === ann.id).hx === 18.2, "W14 the roster itself is updated (applies to matches not yet started)");
// a legacy match (locked before CUP9: lockedHcps, no calc) keeps the legacy arithmetic
await CUPNS.get(CUPNS.idFromName(C)).fetch("https://do/__test_cup9", { method: "POST", body: JSON.stringify({}) });
{
  const legacyMt = { id: "legacy1", sessionId: sid("Singles Two"), sideA: [DEE], sideB: [HAL], scores: {}, lockedHcps: { [DEE]: 9, [HAL]: 6 } };
  const s2 = { ...st, matches: [...st.matches, legacyMt] };
  const r = E.matchStrokes(s2, legacyMt);
  ok(E.matchCalc(s2, legacyMt) === null && sum(r[DEE]) === 3, `W15 a match locked before CUP9 computes with the legacy arithmetic (${sum(r[DEE])} strokes)`);
  ok(E.sessionCalc(s2, sid("Singles Two")) === null, "W16 its session stays legacy for every later match (never mixes two rules)");
}

console.log("K concessions");
const cc = async (s, tok, o) => { const reqId = "c" + rq++; s.send({ ...o, ptoken: tok, reqId }); return s.waitFor((m) => m.type === "ack" && m.reqId === reqId); };
let a = await cc(bob.s, bob.tok, { type: "concedeHole", matchId: MS, side: "A", hole: 1 });
ok(a && !a.ok && a.reason === "not-authorized", `K1 the opponent cannot concede a hole for you (${a?.reason})`);
a = await cc(ann.s, ann.tok, { type: "concedeHole", matchId: MS, side: "A", hole: 1 });
ok(a?.ok, "K2 Ann concedes hole 2 for her side");
await sleep(150); st = await state(C); ms = st.matches.find((m) => m.id === MS);
let r = E.matchResultFor(st, ms);
ok(r.holesPlayed === 2 && r.holeResults[1] === "B", `K3 the conceded hole counts as played and won by the other side (${JSON.stringify(r.holeResults.slice(0, 3))})`);
ok((st.audit || []).some((e) => e.slot === "concede-hole" && e.hole === 1 && e.to === "A"), "K4 the concession is in the public audit trail");
a = await cc(ann.s, ann.tok, { type: "concedeHole", matchId: MS, side: "A", hole: 1, undo: true });
await sleep(150); st = await state(C); ms = st.matches.find((m) => m.id === MS);
ok(a?.ok && !ms.conc && E.matchResultFor(st, ms).holesPlayed === 1, "K5 a mistaken tap is taken back");
// picked-up hole: Ann enters no score on hole 3 in the four-ball while Ida plays it -> Ida's ball decides, no loss
score(MF, ann.id, 0, 4); score(MF, IDA, 0, 4); score(MF, bob.id, 0, 5); score(MF, GIL, 0, 5);
score(MF, IDA, 2, 3); score(MF, bob.id, 2, 3); score(MF, GIL, 2, 4); await sleep(300);
st = await state(C); let mf4 = st.matches.find((m) => m.id === MF);
r = E.matchResultFor(st, mf4);
ok(r.holeResults[2] != null && r.holeResults[2] !== "B", `K6 a pickup is "no score" for that golfer; the partner's ball decides (hole 3: ${r.holeResults[2]})`);
// match concession by Bob's side
a = await cc(bob.s, bob.tok, { type: "concedeMatch", matchId: MF, side: "B" });
await sleep(150); st = await state(C); mf4 = st.matches.find((m) => m.id === MF);
r = E.matchResultFor(st, mf4);
ok(a?.ok && r.final && r.how === "conceded" && r.points.A === 1 && r.points.B === 0, `K7 the match concession is final: the other side wins the point (${r.label})`);
a = await cc(ann.s, ann.tok, { type: "concedeMatch", matchId: MF, side: "B", undo: true });
ok(a && !a.ok, `K8 only the conceding golfer (or the commissioner) can withdraw it (${a?.reason})`);
const ida0 = E.playerRecords(st, new Map(st.matches.map((m) => [m.id, E.matchResultFor(st, m)])));
ok((ida0.find((l) => l.id === IDA)?.pts) === 1 && (ida0.find((l) => l.id === ann.id)?.pts) === 1, "P1 the four-ball point counts in full for both partners' personal records");
const stand = E.cupStanding(st);
ok(stand.banked.A === 1 && stand.banked.B === 0, `P2 the team standing counts the match once (${stand.banked.A}-${stand.banked.B})`);
// out-of-range hole and a bad side
a = await cc(ann.s, ann.tok, { type: "concedeHole", matchId: MS, side: "A", hole: 18 });
ok(a && !a.ok && a.reason === "bad-hole", "K9 a hole outside the match is refused");
a = await cc(ann.s, ann.tok, { type: "concedeHole", matchId: MS, side: "X", hole: 2 });
ok(a && !a.ok && a.reason === "bad-side", "K10 a bad side is refused");

console.log("S stopped matches");
// Singles Two: a scheduled 18 played to the end -> normal result; Stopped: 3 holes, Ida 1 UP, then the Cup is finalized
for (let h = 0; h < 18; h++) { score(M2, DEE, h, PARS[h]); score(M2, HAL, h, PARS[h] + (h === 0 ? 1 : 0)); }
score(MX, IDA, 0, 3); score(MX, GIL, 0, 4); score(MX, IDA, 1, 4); score(MX, GIL, 1, 4); score(MX, IDA, 2, 3); score(MX, GIL, 2, 3);
await sleep(500);
st = await state(C);
ok(E.cupStopPolicy(st, "asis") === "asis", "S1 a started, unfinished match exists: the policy question applies");
a = await ackA({ type: "cupFinalize", unfinished: "asis" });
await sleep(200); st = await state(C);
ok(st.finalizedAt && st.unfinished === "asis", `S2 finalize records the commissioner's choice (${st.unfinished})`);
const probe = { ...st, finalizedAt: null };
const lead = (id) => { const x = E.matchResultFor(probe, probe.matches.find((m) => m.id === id)); return x.holeResults.reduce((a, h) => a + (h === "A" ? 1 : h === "B" ? -1 : 0), 0); };
r = E.matchResultFor(st, st.matches.find((m) => m.id === MX));
const lx = lead(MX);
ok(lx !== 0 && r.final && r.how === "stopped-asis" && r.points[lx > 0 ? "A" : "B"] === 1, `S3 leader wins: the side ahead when play stopped takes the point (${lx} -> ${r.label})`);
const rS = E.matchResultFor(st, ms = st.matches.find((m) => m.id === MS));
const ls = lead(MS);
ok(rS.final && rS.how === "stopped-asis" && (ls === 0 ? rS.points.A === 0.5 : rS.points[ls > 0 ? "A" : "B"] === 1), `S4 Singles stopped after one hole: the leader wins, all square would be halved (${ls} -> ${rS.label})`);
const r2 = E.matchResultFor(st, st.matches.find((m) => m.id === M2));
ok(r2.final && r2.how !== "stopped-asis" && r2.holesPlayed === 18, "S5 a match played to its scheduled end is a normal result, never 'stopped'");
a = await cc(ann.s, ann.tok, { type: "concedeHole", matchId: MS, side: "A", hole: 3 });
ok(a && !a.ok && a.reason === "finalized", "K11 after finalize a golfer cannot concede");
a = await ackA({ type: "concedeHole", matchId: MS, side: "A", hole: 3 });
ok(a && !a.ok && a.reason === "reason-required", "K12 the commissioner needs a reason after finalize");
A({ type: "cupFinalize", reopen: true }); await sleep(150);
A({ type: "cupFinalize", unfinished: "halve" }); await sleep(200);
st = await state(C);
r = E.matchResultFor(st, st.matches.find((m) => m.id === MX));
ok(st.unfinished === "halve" && r.how === "stopped-halved" && r.points.A === 0.5 && r.points.B === 0.5, `S6 halve policy: ½ each (${r.label})`);
A({ type: "cupFinalize", reopen: true }); await sleep(150);
A({ type: "cupFinalize" }); await sleep(200); // an SPA released before CUP9 sends no policy
st = await state(C);
r = E.matchResultFor(st, st.matches.find((m) => m.id === MX));
ok(!st.unfinished && r.points.A + r.points.B === 0, "S7 a finalize without a policy (older SPA) keeps the legacy outcome: an unfinished match scores nothing");
{
  // 9-hole scheduled match: final after 9 holes, not "stopped"
  const nine = { id: "n9", sessionId: "s9", sideA: [DEE], sideB: [HAL], scores: Object.fromEntries([[DEE, Array.from({ length: 9 }, () => 4)], [HAL, Array.from({ length: 9 }, (_, i) => (i === 0 ? 5 : 4))]]) };
  const s9 = { ...st, unfinished: "halve", sessions: [...st.sessions, { id: "s9", name: "Nine", format: "singles", courseId: "c9" }], courses: { ...(st.courses || {}), c9: { id: "c9", name: "Nine", holes: PARS.slice(0, 9).map((par, i) => ({ num: i + 1, par, si: i + 1 })) } }, matches: [...st.matches, nine] };
  const r9 = E.matchResultFor(s9, nine);
  ok(r9.final && r9.how !== "stopped-halved" && r9.points.A === 1, `S8 a scheduled 9-hole match ends after 9 holes as a normal result (${r9.label})`);
}

console.log("V privacy (raw wire)");
A({ type: "cupFinalize", reopen: true }); await sleep(150);
await CUPNS.get(CUPNS.idFromName(C)).fetch("https://do/__test_cup9", { method: "POST", body: JSON.stringify({ top: { secretTop: "PLANT-1" }, roster0: { email: "plant2@example.com", acctSecret: "PLANT-3" }, match0: { privNote: "PLANT-4" } }) });
await sleep(200);
const g = await (await get(`/api/cup/${C}`)).text();
ok(!/PLANT|plant2/.test(g), "V1 GET: planted fields are not in the public Cup");
ok(E.conforms(JSON.parse(g), E.CUP_PUBLIC), "V2 GET conforms to the CUP_PUBLIC allowlist");
const viewer = await sock(C);
const first = await viewer.waitFor((m) => m.type === "state");
ok(first && !/PLANT|plant2/.test(viewer.raw.join("")), "V3 a visitor's first socket frame carries none of them");
ok(first && E.conforms(first.state, E.CUP_PUBLIC), "V4 the visitor's state frame conforms to the allowlist");
const n0 = viewer.msgs.length; const na = admin.raw.length;
A({ type: "rosterUpdate", id: DEE, name: "Dee Dunne" }); await sleep(300);
const bc = viewer.raw.slice(n0).join("");
ok(/Dee Dunne/.test(bc) && !/PLANT|plant2/.test(bc), "V5 broadcasts to a visitor are shaped too");
ok(/PLANT-1/.test(admin.raw.join("")) && /PLANT-4/.test(admin.raw.join("")), "V6 the commissioner's socket receives the unshaped state (the planted fields reached staff only)");
const pb = ann.s.raw.slice(-3).join("");
ok(!/PLANT|plant2/.test(pb), "V7 a player's socket (not staff) receives the public shape");
ok(!/"by":"[^"]*acct/.test(g) && !(JSON.parse(g).commissioners || []).some((c) => "by" in c), "V8 who granted a commissioner role is not public");

admin.close(); ann.s.close(); bob.s.close(); viewer.close();
await mf.dispose();
console.log(`\ncup9: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
