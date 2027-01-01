// WSF — Ryder Cup: team points and match results, end to end on the real worker (CupEvent over HTTP + WebSocket).
// One Cup, gross match play (so every expected result is plain arithmetic), five matches that between them cover every
// way a match ends:
//   M1 singles    A wins the first three holes, the rest halved          -> "A 3&2", over after 16 holes; A 1 point
//   M2 singles    every hole halved over 18                              -> "AS", final; half a point each
//   M3 singles    all square through 17, B wins the last                 -> "B 1 UP" (never "1&0"); B 1 point
//   M4 four-ball  B's side concedes the match after 5 holes              -> "A wins · conceded"; A 1 point, counted once
//   M5 singles    conceded hole counts as won by the other side; stopped by the Cup's finalize while A is 1 UP
//                 -> policy "halve": half each; policy "asis": the leader's point
//   + scores sent after a match is decided do not change its result
//   + the team standing is exact at each step (banked, projected, clinch), and after finalize it is the stored result
//   + account required: a guest cannot seat themselves even with the valid invite; an account can
//   + finalize is commissioner-only; a finalized Cup refuses further scores; reopen restores live scoring
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//        npx esbuild worker/_cup9_entry.ts --bundle --format=esm --outfile=cup9_bundle.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import * as E from "../cup9_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn(); if (v) return v; await sleep(20); } return v; };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: new URL("../worker_bundle.mjs", import.meta.url).pathname, compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const B = "http://127.0.0.1:8787"; let ipn = 10;
const H = () => ({ "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ipn++ % 250}` });
const get = (p) => mf.dispatchFetch(B + p, { headers: H() });
const post = (p, b, h = {}) => mf.dispatchFetch(B + p, { method: "POST", headers: { ...H(), ...h }, body: JSON.stringify(b) });
const account = async (name) => { const d = await (await post("/api/account/create", { name })).json(); return { id: d.accountId, h: { "x-account-id": d.accountId, "x-account-secret": d.secret } }; };
async function sock(code) {
  const r = await mf.dispatchFetch(`${B}/api/cup/${code}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { msgs, waitFor: (pred, ms = 4000) => until(() => msgs.find(pred), ms), send: (o) => ws.send(JSON.stringify(o)), last: (t) => msgs.filter((m) => m.type === t).pop() };
}
const state = async (code) => (await get(`/api/cup/${code}`)).json();
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 5, 4, 4, 3, 4, 5, 4];

console.log("WSF Cup: team points, halves, concessions, early finishes (real CupEvent)");
const boss = await account("Cup Boss");
const cup = await (await post("/api/cup/create", { name: "Points Cup", course: { customCard: { reason: "test scorecard" }, name: "Oak Hollow", holes: PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 })) } }, boss.h)).json();
const C = cup.code, ADM = cup.adminToken;
ok(/^[A-Z0-9]{4,8}$/.test(C || "") && !!ADM, "setup: a signed-in account creates the Cup");
ok((await post("/api/cup/create", { name: "No account", course: { customCard: { reason: "x" }, name: "Oak Hollow", holes: PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 })) } })).status === 401, "A1 creating a Cup without an account is refused (401)");
const admin = await sock(C); let rq = 0;
const A = (o) => admin.send({ ...o, token: ADM });
const ackA = async (o) => { const reqId = "r" + rq++; A({ ...o, reqId }); return admin.waitFor((m) => m.type === "ack" && m.reqId === reqId); };
A({ type: "meta", method: "gross" }); A({ type: "inviteGet" });
const INV = (await admin.waitFor((m) => m.type === "invite"))?.token;

// ---- account-required participation ----
{
  const g = await sock(C); g.send({ type: "join", id: "guest_wsf_01", name: "Walk Up", hcp: 12, invite: INV });
  const d = await g.waitFor((m) => m.type === "joindenied");
  ok(d?.status === 401 && d.reason === "account-required" && !(await state(C)).roster.some((p) => p.name === "Walk Up"), `A2 a guest cannot join, even with the valid invite (${d?.status} ${d?.reason})`);
  const pat = await account("Pat Player");
  const j = await mf.dispatchFetch(`${B}/api/cup/${C}/account`, { method: "POST", headers: { ...H(), ...pat.h }, body: JSON.stringify({ action: "join", name: "Pat Player", hcp: 8, invite: INV }) });
  const jj = await j.json().catch(() => ({}));
  ok(j.status === 200 && (await state(C)).roster.filter((p) => p.name === "Pat Player").length === 1, `A3 a signed-in account joins with the invite and is on the roster once (${j.status} ${jj.error || ""})`);
  const j2 = await mf.dispatchFetch(`${B}/api/cup/${C}/account`, { method: "POST", headers: { ...H(), ...pat.h }, body: JSON.stringify({ action: "join", name: "Pat Player", hcp: 8 }) });
  const stranger = await account("No Invite");
  const j3 = await mf.dispatchFetch(`${B}/api/cup/${C}/account`, { method: "POST", headers: { ...H(), ...stranger.h }, body: JSON.stringify({ action: "join", name: "No Invite", hcp: 8 }) });
  ok(j3.status === 403 && j2.status === 200 && (await state(C)).roster.filter((p) => p.name === "Pat Player").length === 1, `A4 an account without the invite is refused; a returning member is not duplicated (${j3.status}/${j2.status})`);
}

// ---- setup: 3 a side from the commissioner's roster, one session of each kind ----
A({ type: "rosterAdd", players: ["A1", "A2", "A3", "A4"].map((n) => ({ name: "Red " + n, hcp: 0, team: "A" })).concat(["B1", "B2", "B3", "B4"].map((n) => ({ name: "Blue " + n, hcp: 0, team: "B" }))) });
A({ type: "sessionAdd", name: "Singles", format: "singles" }); A({ type: "sessionAdd", name: "Four-Ball", format: "fourball" });
let st = await until(async () => { const s = await state(C); return s.roster.filter((p) => /^(Red|Blue) /.test(p.name)).length === 8 && s.sessions.length === 2 ? s : null; });
const id = (n) => st.roster.find((p) => p.name === n).id;
const S1 = st.sessions.find((s) => s.name === "Singles").id, S4 = st.sessions.find((s) => s.name === "Four-Ball").id;
A({ type: "matchAdd", sessionId: S1, sideA: [id("Red A1")], sideB: [id("Blue B1")] });
A({ type: "matchAdd", sessionId: S1, sideA: [id("Red A2")], sideB: [id("Blue B2")] });
A({ type: "matchAdd", sessionId: S1, sideA: [id("Red A3")], sideB: [id("Blue B3")] });
A({ type: "matchAdd", sessionId: S4, sideA: [id("Red A1"), id("Red A2")], sideB: [id("Blue B1"), id("Blue B2")] });
A({ type: "matchAdd", sessionId: S1, sideA: [id("Red A4")], sideB: [id("Blue B4")] });
st = await until(async () => { const s = await state(C); return s.matches.length === 5 ? s : null; });
const mOf = (a) => st.matches.find((m) => m.sideA.length === (a === "four" ? 2 : 1) && (a === "four" || m.sideA[0] === id(a))).id;
const M1 = mOf("Red A1"), M2 = mOf("Red A2"), M3 = mOf("Red A3"), M4 = mOf("four"), M5 = mOf("Red A4");
let sent = 0;
const score = async (matchId, slot, hole, value) => { const reqId = "s" + rq++; A({ type: "score", matchId, slot, hole, value, reqId }); sent++; return admin.waitFor((m) => m.type === "ack" && m.reqId === reqId); };
const play = async (m, a, b, holes, fa, fb) => { let last; for (const h of holes) { await score(m, a, h, fa(h)); last = await score(m, b, h, fb(h)); } return last; };
const res = async (m) => { st = await state(C); return E.matchResultFor(st, st.matches.find((x) => x.id === m)); };
const stand = () => E.cupStanding(st);
const H18 = [...Array(18).keys()];
{ const s0 = E.cupStanding(st); ok(s0.banked.A === 0 && s0.banked.B === 0 && s0.totalPoints === 5 && s0.toWin === 3 && s0.toRetain === 2.5, `P0 five matches: 5 points in play, 3 wins the Cup, 2.5 would retain it (${s0.totalPoints}/${s0.toWin}/${s0.toRetain})`); }

// ---- M1: early finish 3&2 ----
await play(M1, id("Red A1"), id("Blue B1"), H18.slice(0, 15), (h) => PARS[h] - (h < 3 ? 1 : 0), (h) => PARS[h]);
let r = await res(M1);
ok(!r.final && r.label === "A 3 UP" && r.holesPlayed === 15 && r.points.A === 0 && r.projected.A === 1, `E1 through 15: "A 3 UP", dormie, nothing banked yet (${r.label} final=${r.final})`);
await play(M1, id("Red A1"), id("Blue B1"), [15], (h) => PARS[h], (h) => PARS[h]);
r = await res(M1);
ok(r.final && r.label === "A 3&2" && r.leader === "A" && r.points.A === 1 && r.points.B === 0 && r.holesPlayed === 16, `E2 3 up with 2 to play: final "A 3&2", A 1 point (${r.label} ${JSON.stringify(r.points)})`);
ok(stand().banked.A === 1 && stand().banked.B === 0, `E3 team: 1 - 0 (${stand().banked.A}-${stand().banked.B})`);
// B "wins" 17 and 18 after the match is over: the result must not move
await play(M1, id("Red A1"), id("Blue B1"), [16, 17], (h) => PARS[h] + 2, (h) => PARS[h]);
r = await res(M1);
ok(r.final && r.label === "A 3&2" && r.points.A === 1 && r.points.B === 0, `E4 holes played out after the match was decided never change its result (${r.label})`);

// ---- M2: halved ----
await play(M2, id("Red A2"), id("Blue B2"), H18.slice(0, 17), (h) => PARS[h], (h) => PARS[h]);
r = await res(M2);
ok(!r.final && r.label === "AS" && r.points.A === 0 && r.points.B === 0, `H1 all square through 17 is still live (${r.label})`);
await play(M2, id("Red A2"), id("Blue B2"), [17], (h) => PARS[h] + 1, (h) => PARS[h] + 1);
r = await res(M2);
ok(r.final && r.label === "AS" && r.leader === null && r.points.A === 0.5 && r.points.B === 0.5, `H2 halved after 18: half a point each (${r.label} ${JSON.stringify(r.points)})`);
ok(stand().banked.A === 1.5 && stand().banked.B === 0.5, `H3 team: 1.5 - 0.5 (${stand().banked.A}-${stand().banked.B})`);

// ---- M3: decided on the last hole ----
await play(M3, id("Red A3"), id("Blue B3"), H18, (h) => PARS[h], (h) => PARS[h] - (h === 17 ? 1 : 0));
r = await res(M3);
ok(r.final && r.label === "B 1 UP" && r.leader === "B" && r.points.B === 1 && r.points.A === 0, `L1 won on the 18th is "B 1 UP" (never "1&0"): B 1 point (${r.label})`);
ok(stand().banked.A === 1.5 && stand().banked.B === 1.5 && stand().winner == null, `L2 team: 1.5 - 1.5, nobody has clinched (${stand().banked.A}-${stand().banked.B})`);

// ---- M4: four-ball, better ball, then conceded ----
for (const h of [0, 1, 2, 3, 4]) { await score(M4, id("Red A1"), h, PARS[h] + 1); await score(M4, id("Red A2"), h, PARS[h]); await score(M4, id("Blue B1"), h, PARS[h] - (h === 0 ? 1 : 0)); await score(M4, id("Blue B2"), h, PARS[h] + 2); }
r = await res(M4);
ok(!r.final && r.label === "B 1 UP" && r.holesPlayed === 5, `C1 four-ball counts the better ball of each side: B 1 UP thru 5 (${r.label})`);
let a = await ackA({ type: "concedeMatch", matchId: M4, side: "B" });
r = await res(M4);
ok(a?.ok && r.final && r.how === "conceded" && r.label === "A wins · conceded" && r.points.A === 1 && r.points.B === 0, `C2 B concedes the match while 1 UP: A takes the full point (${r.label})`);
ok(stand().banked.A === 2.5 && stand().banked.B === 1.5, `C3 the pairs point is counted once for the team: 2.5 - 1.5 (${stand().banked.A}-${stand().banked.B})`);
const recs = E.playerRecords(st, new Map(st.matches.map((m) => [m.id, E.matchResultFor(st, m)])));
const rec = (n) => recs.find((l) => l.id === id(n));
ok(rec("Red A1").pts === 2 && rec("Red A2").pts === 1.5 && rec("Blue B1").pts === 0 && rec("Blue B2").pts === 0.5 && rec("Blue B3").pts === 1, `C4 personal records: Red A1 2, Red A2 1.5, Blue B2 0.5, Blue B3 1 (${["Red A1", "Red A2", "Blue B1", "Blue B2", "Blue B3"].map((n) => rec(n).pts)})`);

// ---- M5: a conceded hole, then stopped by finalize ----
await play(M5, id("Red A4"), id("Blue B4"), [0, 1], (h) => PARS[h], (h) => PARS[h]);
a = await ackA({ type: "concedeHole", matchId: M5, side: "B", hole: 2 });
r = await res(M5);
ok(a?.ok && r.holesPlayed === 3 && r.holeResults[2] === "A" && r.label === "A 1 UP" && !r.final, `K1 a conceded hole is played and won by the other side: A 1 UP thru 3 (${r.label})`);
ok(stand().banked.A === 2.5 && stand().projected.A === 3.5 && stand().projected.B === 1.5, `K2 live: banked 2.5 - 1.5, projected 3.5 - 1.5 (${stand().projected.A}-${stand().projected.B})`);

// ---- finalisation ----
{
  const pl = await sock(C); pl.send({ type: "cupFinalize", unfinished: "halve", reqId: "nope" }); await sleep(250);
  ok(!(await state(C)).finalizedAt, "F1 finalize without the commissioner credential does nothing");
}
A({ type: "cupFinalize", unfinished: "halve" });
st = await until(async () => { const s = await state(C); return s.finalizedAt ? s : null; });
r = E.matchResultFor(st, st.matches.find((x) => x.id === M5));
ok(st.finalizedAt > 0 && st.unfinished === "halve" && r.final && r.how === "stopped-halved" && r.label === "Halved · stopped" && r.points.A === 0.5 && r.points.B === 0.5, `F2 finalize, unfinished matches halved: M5 is "Halved · stopped", half each (${r.label})`);
let fs = E.cupStanding(st);
ok(fs.banked.A === 3 && fs.banked.B === 2 && fs.banked.A + fs.banked.B === 5 && fs.winner === "A", `F3 final: A 3 - 2 B, every point awarded, A wins (${fs.banked.A}-${fs.banked.B} ${fs.winner})`);
const before = JSON.stringify(st.matches.find((x) => x.id === M5).scores);
const late = await score(M5, id("Blue B4"), 3, 2);
st = await state(C);
ok(late && late.ok === false && JSON.stringify(st.matches.find((x) => x.id === M5).scores) === before, `F4 a finalized Cup refuses further scores (${late?.reason})`);
A({ type: "cupFinalize", reopen: true });
st = await until(async () => { const s = await state(C); return !s.finalizedAt ? s : null; });
r = E.matchResultFor(st, st.matches.find((x) => x.id === M5));
ok(!st.finalizedAt && !st.unfinished && !r.final && r.label === "A 1 UP" && E.cupStanding(st).banked.A === 2.5, `F5 reopen restores live scoring exactly as it was: M5 "A 1 UP", banked 2.5 (${r.label})`);
A({ type: "cupFinalize", unfinished: "asis" });
st = await until(async () => { const s = await state(C); return s.finalizedAt ? s : null; });
r = E.matchResultFor(st, st.matches.find((x) => x.id === M5)); fs = E.cupStanding(st);
ok(r.final && r.how === "stopped-asis" && r.label === "A 1 UP · stopped" && r.points.A === 1 && fs.banked.A === 3.5 && fs.banked.B === 1.5 && fs.winner === "A", `F6 the other policy, leader wins: "A 1 UP · stopped", final 3.5 - 1.5 (${r.label} ${fs.banked.A}-${fs.banked.B})`);
const pub = await state(C);
ok(E.cupStanding(pub).banked.A === 3.5 && E.cupStanding(pub).banked.B === 1.5 && !("adminToken" in pub), "F7 every viewer computes the same final from the public Cup");

console.log(`WSF Cup points: ${pass} passed, ${fail} failed`);
await mf.dispose(); process.exit(fail ? 1 : 0);
