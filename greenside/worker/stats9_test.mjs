// STATS9 — fairway DIRECTION integrity end to end (REAL GolfRound + UserProfile DOs via miniflare) and the Stats
// scoring semantics (pure, the shipped modules). Run: node worker/stats9_test.mjs  (needs worker_bundle.mjs + stats9_bundle.mjs)
//  A  ops: L / R / hit / miss-without-direction / clear, through the durable op path AND the legacy "stat" message;
//     putts edits, score edits, duplicate replay and a stale-basis conflict never lose or invent a direction
//  B  every server frame shape a client can receive: full state (legacy client), versioned deltas (delta client,
//     re-assembled with the shipped applyDelta), a snapshot after reconnect, GET /api/round
//  C  PRIV8 allowlist: the public round shape keeps fwMiss (a stripped field would read as "direction not tracked")
//  D  account sync: the stored record keeps fwMiss; a newer pre-end snapshot (another device) no longer un-finishes
//     a finished round (endedAt is monotonic on the server and in the client merge)
//  E  Stats: the owner's sequence tallies Missed left 1 / right 1; wording; round kinds; an 8-hole round is never a
//     best round and no per-round figure is extrapolated; every left-out entry is named with hole + reason
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import * as S from "../stats9_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
process.on("unhandledRejection", (e) => { fail++; console.log("  FAIL: unhandled", e); });
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: new URL("../worker_bundle.mjs", import.meta.url).pathname, compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const B = "http://127.0.0.1:8787";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ipn = 10;
const H = (x = {}) => ({ "content-type": "application/json", "cf-connecting-ip": `203.0.113.${ipn++ % 250}`, ...x });
const post = async (p, b, h) => (await mf.dispatchFetch(B + p, { method: "POST", headers: H(h), body: JSON.stringify(b) })).json();
const put = async (p, b, h) => (await mf.dispatchFetch(B + p, { method: "PUT", headers: H(h), body: JSON.stringify(b) })).json();
const get = async (p, h) => (await mf.dispatchFetch(B + p, { headers: H(h) })).json();
async function sock(url) {
  const r = await mf.dispatchFetch(B + url, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  const waitFor = async (pred, ms = 2000, from = 0) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = msgs.slice(from).find(pred); if (hit) return hit; await sleep(10); } return null; };
  return { ws, msgs, waitFor, send: (o) => ws.send(JSON.stringify(o)), close: () => { try { ws.close(); } catch {} } };
}
console.log("STATS9 — fairway direction integrity (real GolfRound + UserProfile) and Stats semantics");
// 9 holes: par 4,4,3,5,4,4,3,4,5
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5];
const course = PARS.map((par, i) => ({ num: i + 1, par, yards: 380, si: i + 1 }));
const R = await post("/api/round", { name: "Stats9 Round", courseName: "Wanaki", players: [{ id: "p1", name: "Sam", hcp: 10 }, { id: "p2", name: "Alex", hcp: 14 }], course });
const code = R.code;
const dc = await sock(`/api/round/${code}/connect?caps=delta`);   // delta-capable client
const lc = await sock(`/api/round/${code}/connect`);              // legacy full-state client
await dc.waitFor((m) => m.type === "state"); await lc.waitFor((m) => m.type === "state");
let n = 0; const op = (o) => ({ opId: `stats9:${++n}:${Math.random().toString(36).slice(2, 8)}`, scorer: "dev-s9", seq: n, basis: 0, ...o });
const send = async (c, o) => { const x = op(o); const from = c.msgs.length; c.send({ type: "op", op: x }); return { op: x, ack: await c.waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === x.opId, 2000, from) }; };
const srv = async () => (await get(`/api/round/${code}`)).stats?.p1 || {};

// ---- A. the owner's sequence through the op path ----
const seq = [["score", 1, 4], ["fir", 1, true], ["score", 2, 5], ["fir", 2, "L"], ["score", 3, 3], ["score", 4, 5], ["fir", 4, true], ["score", 5, 5], ["fir", 5, "R"], ["score", 6, 4], ["fir", 6, true]];
for (const [k, h, v] of seq) { const r = k === "score" ? await send(dc, { kind: "score", player: "p1", hole: h, value: v }) : await send(dc, { kind: "stat", player: "p1", hole: h, key: "fir", value: v }); ok(r.ack?.applied === true, `A: ${k} hole ${h} = ${JSON.stringify(v)} applied`); }
let s = await srv();
ok(s[2]?.fir === false && s[2]?.fwMiss === "L", `A: hole 2 stored as missed LEFT (${JSON.stringify(s[2])})`);
ok(s[5]?.fir === false && s[5]?.fwMiss === "R", `A: hole 5 stored as missed RIGHT (${JSON.stringify(s[5])})`);
ok(s[1]?.fir === true && !("fwMiss" in s[1]), "A: hole 1 hit, no side");
// putts edits + score edits on the missed holes never touch the direction
for (const [h, p] of [[2, 2], [5, 3], [2, 1]]) await send(dc, { kind: "stat", player: "p1", hole: h, key: "putts", value: p });
await send(dc, { kind: "score", player: "p1", hole: 2, value: 6 }); await send(dc, { kind: "score", player: "p1", hole: 5, value: 4 });
s = await srv();
ok(s[2].fwMiss === "L" && s[2].putts === 1 && s[5].fwMiss === "R" && s[5].putts === 3, `A: putts + score edits keep both directions (${JSON.stringify([s[2], s[5]])})`);
// duplicate replay of the "L" op: a dup, nothing changes
{ const x = op({ kind: "stat", player: "p1", hole: 8, key: "fir", value: "L" }); dc.send({ type: "op", op: x }); await dc.waitFor((m) => m.type === "opAck" && m.opId === x.opId);
  const from = dc.msgs.length; dc.send({ type: "op", op: x }); const a2 = await dc.waitFor((m) => m.type === "opAck" && m.opId === x.opId, 2000, from);
  ok(a2?.dup === true, "A: replay of the same op is a duplicate"); ok((await srv())[8]?.fwMiss === "L", "A: hole 8 stays left after the replay"); }
// a stale-basis change from another device conflicts and REPORTS the stored direction (never a bare miss)
{ const r = await send(lc, { kind: "stat", player: "p1", hole: 2, key: "fir", value: true, basis: 0, scorer: "other-device" });
  if (r.ack?.type === "opConflict") ok(r.ack.server?.value === "L", `A: a conflicting edit reports the stored side "L" (got ${JSON.stringify(r.ack.server)})`);
  else ok(r.ack?.applied === true, "A: a basis-less replacement applies (unprotected cell)");
  // restore left through the normal op path either way
  await send(dc, { kind: "stat", player: "p1", hole: 2, key: "fir", value: "L", basis: Number(r.ack?.server?.rev) || 99 }); }
s = await srv(); ok(s[2].fwMiss === "L", `A: hole 2 left after the conflict round trip (${JSON.stringify(s[2])})`);
// miss without direction, clear, then right
{ const a = await send(dc, { kind: "stat", player: "p1", hole: 9, key: "fir", value: false }); if (!a.ack?.applied) console.log("   (hole 9 miss ack)", JSON.stringify(a.ack)); }
s = await srv(); ok(s[9]?.fir === false && !("fwMiss" in s[9]), "A: an explicit miss without direction is stored as fir:false, no side (never a guessed side)");
{ const sv = (await get(`/api/round/${code}`)).cellMeta || {}; const rev = Object.entries(sv).find(([k]) => k.includes("fir") && k.endsWith(":9"))?.[1]?.rev || 0;
  const a = await send(dc, { kind: "stat", player: "p1", hole: 9, key: "fir", value: null, basis: rev }); if (!a.ack?.applied) console.log("   (hole 9 clear ack)", JSON.stringify(a.ack)); }
s = await srv(); ok(!s[9] || (s[9].fir === undefined && s[9].fwMiss === undefined), "A: clear removes the result and the side");
// legacy message path (old clients) keeps the side
lc.send({ type: "stat", playerId: "p2", hole: 2, key: "fir", val: "R" }); await sleep(400);
const s2 = (await get(`/api/round/${code}`)).stats?.p2 || {};
ok(s2[2]?.fir === false && s2[2]?.fwMiss === "R", `A: the legacy "stat" message stores the side too (${JSON.stringify(s2[2])})`);

// ---- B. frames ----
await sleep(300);
const lastFull = [...lc.msgs].reverse().find((m) => m.type === "state");
ok(lastFull?.state?.stats?.p1?.[2]?.fwMiss === "L" && lastFull?.state?.stats?.p1?.[5]?.fwMiss === "R", "B: legacy full-state broadcast carries both directions");
{ // reassemble the delta stream exactly like the client
  let base = null, v = null, gaps = 0;
  for (const m of dc.msgs) {
    if (m.type === "state") { base = m.state; v = m.v ?? v; }
    else if (m.type === "delta") { if (base && m.from === v) { base = S.applyDelta(base, m.ops); v = m.v; } else gaps++; }
  }
  ok(!!base && base.stats?.p1?.[2]?.fwMiss === "L" && base.stats?.p1?.[5]?.fwMiss === "R" && base.stats?.p1?.[8]?.fwMiss === "L", `B: the delta stream rebuilds both directions (gaps ${gaps})`);
  ok(dc.msgs.some((m) => m.type === "delta"), "B: deltas were actually used");
}
dc.close(); lc.close();
{ const c = await sock(`/api/round/${code}/connect?caps=delta`); const st = await c.waitFor((m) => m.type === "state");
  ok(st?.state?.stats?.p1?.[2]?.fwMiss === "L" && st?.state?.stats?.p1?.[5]?.fwMiss === "R", "B: a reconnect snapshot carries both directions");
  const from = c.msgs.length; c.send({ type: "snapshot" }); const sn = await c.waitFor((m) => m.type === "state", 2000, from);
  ok(!sn || sn.state?.stats?.p1?.[5]?.fwMiss === "R", "B: an explicit snapshot request carries the side"); c.close(); }

// ---- C. PRIV8 public shape ----
{ const st = await get(`/api/round/${code}`);
  const pub = S.shape(st, S.ROUND_PUBLIC);
  ok(pub.stats?.p1?.[2]?.fwMiss === "L" && pub.stats?.p1?.[5]?.fwMiss === "R", "C: ROUND_PUBLIC keeps fwMiss (a stripped field would read as 'direction not tracked')");
  const ops = S.shapeOps([[["stats", "p1", "2", "fwMiss"], "L"]], S.ROUND_PUBLIC);
  ok(Array.isArray(ops) && ops.length === 1 && ops[0][1] === "L", "C: a public delta op setting fwMiss is allowed through"); }
// CUP9 added a Ryder Cup public allowlist (CUP_PUBLIC): the non-staff Cup view must keep the fairway direction too.
{ const cup = { code: "CUPX", name: "Cup", statsOn: true, matches: [{ id: "m1", sessionId: "s1", format: "singles", sideA: ["a"], sideB: ["b"],
    stats: { a: { 2: { putts: 2, fir: false, fwMiss: "L" }, 5: { fir: false, fwMiss: "R" }, 6: { fir: true } } },
    statBy: { a: { 2: { putts: "acct-x", fir: "acct-x" } } } }] };
  const pub = S.shape(cup, S.CUP_PUBLIC); const st = pub.matches?.[0]?.stats?.a || {};
  ok(st[2]?.fwMiss === "L" && st[5]?.fwMiss === "R" && st[6]?.fir === true && st[2]?.putts === 2, `C: CUP_PUBLIC keeps fwMiss on Cup match stats (${JSON.stringify(st)})`);
  const cops = S.shapeOps([[["matches", 0, "stats", "a", "5", "fwMiss"], "R"]], S.CUP_PUBLIC);
  ok(Array.isArray(cops) && cops.length === 1 && cops[0][1] === "R", "C: a Cup public delta op setting fwMiss is allowed through"); }

// ---- D. account sync ----
const acct = await post("/api/account/signup", { username: "stats9sam", password: "secret123", name: "Sam" });
const AH = { "x-account-id": acct.accountId, "x-account-secret": acct.secret };
const live = await get(`/api/round/${code}`);
const t0 = Date.now();
const snap = { code, me: "p1", name: "Stats9 Round", courseName: "Wanaki", course: live.course, players: live.players, scores: live.scores, stats: live.stats, savedAt: t0, endedAt: t0 };
ok((await put("/api/account/round", snap, AH)).ok === true, "D: the finished record uploads");
let me = await get("/api/account/me", AH); let rec = (me.rounds || []).find((r) => r.code === code);
ok(rec?.stats?.p1?.[2]?.fwMiss === "L" && rec?.stats?.p1?.[5]?.fwMiss === "R", "D: the account copy keeps both directions");
// another device that was viewing the live round uploads a NEWER snapshot taken before End round
await put("/api/account/round", { ...snap, savedAt: t0 + 5000, endedAt: 0, name: "Stats9 Round (viewer copy)" }, AH);
me = await get("/api/account/me", AH); rec = (me.rounds || []).find((r) => r.code === code);
ok(rec?.endedAt === t0, `D: a newer pre-end snapshot keeps the round finished on the server (endedAt ${rec?.endedAt})`);
ok(rec?.name === "Stats9 Round (viewer copy)", "D: ...while its newer content is kept");
{ // the client merge rule (same fix): local finished copy + newer unfinished cloud copy
  const local = { ...snap, acct: "a1" }, cloud = { ...snap, acct: "a1", savedAt: t0 + 9000, endedAt: 0 };
  const m = S.mergeRecords([local], [cloud], 10)[0];
  ok(m.endedAt === t0 && m.savedAt === t0 + 9000, "D: client merge keeps the newer content AND the finished time");
  ok(S.dedupeRecords([cloud, local])[0].endedAt === t0, "D: dedupe applies the same rule");
  const auth = { ...cloud, rev: 5, lifecycle: "finalized" };
  ok(S.mergeRecords([local], [auth], 10)[0].rev === 5, "D: an authoritative record still wins outright"); }

// ---- E. Stats semantics ----
{ const r = { ...snap, env: "prod", source: "casual", teamMode: null };
  const m = S.roundMetrics(r);
  ok(m.fw.left === 1 && m.fw.right === 1 && m.fw.hit === 3 && m.fw.invalid === 1, `E: the synced round tallies left 1 / right 1 / hit 3; hole 8's side on an UNSCORED hole is left out, not counted (${JSON.stringify(m.fw)})`);
  const owner = S.roundMetrics({ ...r, stats: { p1: { 1: { fir: true }, 2: { fir: false, fwMiss: "L" }, 4: { fir: true }, 5: { fir: false, fwMiss: "R" }, 6: { fir: true } } } });
  ok(owner.fw.left === 1 && owner.fw.right === 1 && owner.fw.hit === 3 && owner.fw.miss === 0, "E: the owner's sequence reads Missed left 1, Missed right 1, Hit 3, no direction-less miss");
  const sum = S.fairwaySummary(owner.fw);
  ok(sum.rows.find((x) => x.k === "miss").label === "Miss direction not tracked" && S.NOT_TRACKED === "Not tracked", "E: wording — 'Miss direction not tracked' / 'Not tracked'");
  const nt = S.roundMetrics({ ...r, scores: { p1: { ...r.scores.p1, 8: 4 } }, stats: { p1: { 1: { fir: true } } } });
  ok(nt.fw.unrecorded >= 1 && nt.fw.miss === 0 && nt.fw.opps === 1, "E: a scored par 4/5 with no result is 'Not tracked', never a miss"); }
{ // partial vs complete
  const mk = (code, holes, over, days) => ({ code, me: "p1", course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4 })), scores: { p1: Object.fromEntries(Array.from({ length: holes }, (_, i) => [i + 1, 4 + (i < over ? 1 : 0)])) }, stats: { p1: {} }, source: "casual", env: "prod", endedAt: Date.now() - days * 86400000, savedAt: Date.now() - days * 86400000 });
  const rms = [mk("F18", 18, 9, 5), mk("E8", 8, 1, 1), mk("N9", 9, 3, 9)].map(S.roundMetrics);
  ok(rms.map((x) => x.kind).join() === "full18,partial,full9", "E: round kinds — 18 holes full18, 8 holes partial, 9 holes full9");
  const sc = S.scoringSummary(rms);
  ok(sc.full18.best?.code === "F18" && sc.full18.best.toPar === 9, "E: best 18 is the actual 18-hole round (+9), never the 8-hole round (+1 → +2.25 per 18)");
  ok(sc.full9.best?.code === "N9" && sc.partial.length === 1 && sc.partial[0].code === "E8", "E: the 9-hole round is a best 9; the 8-hole round is listed as partial");
  ok(Math.abs(sc.perHole.toPar - 13 / 35) < 1e-9 && Math.abs(sc.perHole.est18 - (13 / 35) * 18) < 1e-9, "E: per-hole performance uses every scored hole; the per-18 figure is an explicit estimate");
  ok(sc.full18.avgToPar === 9 && sc.full18.n === 1, "E: the 18-hole average comes from complete 18s only"); }
{ // left-out entries are named
  const r = { code: "X1", me: "p1", name: "Wanaki", course: PARS.map((par, i) => ({ num: i + 1, par })), scores: { p1: { 1: 4, 2: 2 } }, stats: { p1: { 2: { putts: 3, fir: true }, 4: { fir: false, fwMiss: "L" }, 5: { fir: "Z" } } }, source: "casual", env: "prod", endedAt: 1, savedAt: 1 };
  const m = S.roundMetrics(r); const why = m.excl.map((e) => `${e.hole}:${e.reason}`).sort().join();
  ok(why === "2:putts-exceed,4:fairway-unscored,5:fairway-unreadable", `E: every left-out entry is named with hole + reason (${why})`);
  ok(m.fw.invalid === 3 - 1 + 1 && m.statExcluded === 1, `E: the tally agrees (${m.fw.invalid} fairway entries left out, ${m.statExcluded} unresolved hole)`); }

console.log(`\nSTATS9: ${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
