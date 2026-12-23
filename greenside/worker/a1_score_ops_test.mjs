// A1 — score-operation integrity, SERVER side, against the REAL CupEvent + GolfRound DOs (miniflare, WebSocket).
// Asserts against authoritative storage (GET /api/cup/:code and the GolfRound broadcast state):
//   Cup  1 idempotent replay by opId (lost ack / reconnect): an op is applied once; a replay is a dup ack
//        2 an older replayed op never overwrites a newer one (no reordering); opId bound to its cell
//        3 score permission does NOT grant stat permission (personal mode); group mode only fills unrecorded
//          stats and never changes/clears the golfer's own; commissioner may
//        4 putts can never exceed recorded strokes; lowering strokes below putts is refused (WS-SV; was: accepted)
//        5 score-only edits preserve putts/fairway; "missed, side unknown" stored as fir:false without fwMiss
//        6 team-ball eligibility: no individual stats, no per-player slots
//        7 finalize: a queued player op replayed after finalize is refused; commissioner corrections to scores
//          AND stats require a reason and are audited (stats carry their key)
//   Round 8 putts > strokes refused (putts-exceed); putts <= strokes applied; null vs 0 preserved
// Run: node worker/a1_score_ops_test.mjs   (needs worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: new URL("../worker_bundle.mjs", import.meta.url).pathname, compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const B = "http://127.0.0.1:8787";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ipn = 10;
const H = () => ({ "content-type": "application/json", "cf-connecting-ip": `203.0.113.${ipn++ % 250}` });
const post = async (p, b, h = {}) => (await mf.dispatchFetch(B + p, { method: "POST", headers: { ...H(), ...h }, body: JSON.stringify(b) })).json();
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(B + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const cupState = async (c) => (await mf.dispatchFetch(`${B}/api/cup/${c}`, { headers: H() })).json();
async function sock(url) {
  const r = await mf.dispatchFetch(B + url, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  // only messages that arrive after the call (a replayed reqId must not match its earlier ack)
  const waitFor = async (pred, ms = 1500, from = msgs.length) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = msgs.slice(from).find(pred); if (hit) return hit; await sleep(10); } return null; };
  return { ws, msgs, waitFor, send: (o) => ws.send(JSON.stringify(o)), close: () => { try { ws.close(); } catch {} } };
}
let n = 0; const oid = (tag) => `cup:test:cup:g:${tag}:${++n}:${Math.random().toString(36).slice(2, 8)}`;

console.log("A1 — score-operation integrity (real CupEvent + GolfRound)");
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: i === 2 ? 3 : 4, si: i + 1 }));
const cup = await post("/api/cup/create", { name: "Ops Cup", course: { customCard: { reason: "test scorecard" }, name: "C", holes } }, await creatorH());
const C = cup.code, ADM = cup.adminToken;
const admin = await sock(`/api/cup/${C}`);
admin.send({ type: "inviteGet", token: ADM }); const INV = (await admin.waitFor((m) => m.type === "invite", 1500, 0))?.token;
// P10-A2: a guest can no longer seat themselves with the invite (account required); the commissioner seats each guest on the guest's own device.
const join = async (id, name) => { const s = await sock(`/api/cup/${C}`); s.send({ type: "join", id, name, hcp: 10, token: ADM, nonce: "nonce_" + id + "_0123456789abcdef" }); const y = await s.waitFor((m) => m.type === "youare", 1500, 0); return { s, tok: y?.token }; };
const P1 = await join("gst_p1", "Pat"), P2 = await join("gst_p2", "Quinn"), P3 = await join("gst_p3", "Ray"), P4 = await join("gst_p4", "Sky");
ok(P1.tok && P2.tok && P3.tok && P4.tok, "setup: four guest seats bound");
const A = (o) => admin.send({ ...o, token: ADM });
A({ type: "meta", statsOn: true, statEntryMode: "personal" });
for (const [id, t] of [["gst_p1", "A"], ["gst_p2", "B"], ["gst_p3", "A"], ["gst_p4", "B"]]) A({ type: "rosterUpdate", id, team: t });
A({ type: "sessionAdd", name: "Singles", format: "singles" }); await sleep(200);
let st = await cupState(C); const S1 = st.sessions[0].id;
A({ type: "matchAdd", sessionId: S1, sideA: ["gst_p1"], sideB: ["gst_p2"] });
A({ type: "sessionAdd", name: "Foursomes", format: "foursomes" }); await sleep(200);
st = await cupState(C); const S2 = st.sessions.find((s) => s.format === "foursomes").id;
A({ type: "matchAdd", sessionId: S2, sideA: ["gst_p1", "gst_p3"], sideB: ["gst_p2", "gst_p4"] }); await sleep(250);
st = await cupState(C);
const M = st.matches.find((m) => m.format === "singles").id, MF = st.matches.find((m) => m.format === "foursomes").id;
const ack = (s, id, from) => s.waitFor((m) => m.type === "ack" && m.reqId === id, 1500, from);
// CUP3 — CORRECTED: these helpers used to send ops WITHOUT `basis` (an older client's wire) and relied on
// last-write-wins for repeat writes to a cell. Since CUP3 a basis-less write to a cell that already has a protected
// revision is refused "upgrade-required" (an older client can't prove it saw the newer write). Every current client
// sends `basis` (the match revision it is looking at), so the helpers now do the same: the fresh match revision.
const revOf = async (mid) => (await cupState(C)).matches.find((m) => m.id === mid)?.rev || 0;
const score = async (who, o) => { const opId = o.opId || oid("s"); const basis = o.basis ?? await revOf(o.matchId || M); const from = who.s.msgs.length; who.s.send({ type: "score", ptoken: who.tok, matchId: M, scorer: "dev1", seq: 1, basis, ...o, opId, reqId: opId }); return ack(who.s, opId, from); };
const stat = async (who, o) => { const opId = o.opId || oid("t"); const basis = o.basis ?? await revOf(o.matchId || M); const from = who.s.msgs.length; who.s.send({ type: "stat", ptoken: who.tok, matchId: M, scorer: "dev1", seq: 1, basis, ...o, opId, reqId: opId }); return ack(who.s, opId, from); };

// ---- 1. idempotent replay ----
{
  const id = oid("idem");
  const a1 = await score(P1, { slot: "gst_p1", hole: 0, value: 5, opId: id });
  ok(a1?.ok === true && !a1.dup, "1: first send of an op is applied (ok)");
  // simulate lost ack + reconnect + replay of the SAME op on a fresh socket
  const re = await sock(`/api/cup/${C}`);
  const a2 = await score({ s: re, tok: P1.tok }, { slot: "gst_p1", hole: 0, value: 5, opId: id });
  ok(a2?.ok === true && a2.dup === true, "1: replay of the same opId on a new socket is acknowledged as a duplicate");
  st = await cupState(C);
  ok(st.matches.find((m) => m.id === M).scores.gst_p1[0] === 5, "1: authoritative score is 5 (applied once)");
  re.close();
}
// ---- 2. no reordering; opId bound to its cell ----
{
  const old = oid("old");
  await score(P1, { slot: "gst_p1", hole: 1, value: 6, opId: old });
  await score(P1, { slot: "gst_p1", hole: 1, value: 4 });        // newer correction
  const r = await score(P1, { slot: "gst_p1", hole: 1, value: 6, opId: old });   // delayed replay of the older op
  st = await cupState(C);
  ok(r?.dup === true && st.matches.find((m) => m.id === M).scores.gst_p1[1] === 4, "2: a delayed replay of an older op never overwrites the newer value (4 kept)");
  const mis = await score(P1, { slot: "gst_p1", hole: 2, value: 3, opId: old });
  ok(mis?.ok === false && mis.reason === "opid-mismatch", "2: an opId reused for a different cell is refused (opid-mismatch)");
  // rapid consecutive changes coalesce: last write wins
  // CUP3 — one device's in-order ops carry its basis + per-cell seq (as the outbox sends them).
  { const b0 = await revOf(M); let q = 0; for (const v of [3, 4, 5, 6, 5]) P1.s.send({ type: "score", ptoken: P1.tok, matchId: M, slot: "gst_p1", hole: 3, value: v, opId: oid("r"), reqId: "x" + v, scorer: "dev-rapid", seq: ++q, basis: b0 }); }
  await sleep(500); st = await cupState(C);
  ok(st.matches.find((m) => m.id === M).scores.gst_p1[3] === 5, "2: five rapid changes in order -> last write (5) wins");
}
// ---- 3. score permission != stat permission ----
{
  const sc = await score(P2, { slot: "gst_p1", hole: 4, value: 4 });
  ok(sc?.ok === true, "3: an opponent in the match may enter the golfer's SCORE (group scoring preserved)");
  const t = await stat(P2, { playerId: "gst_p1", hole: 4, key: "putts", value: 2 });
  ok(t?.ok === false && t.reason === "not-authorized", "3: personal mode — the same opponent may NOT record the golfer's putts");
  const t2 = await stat(P2, { playerId: "gst_p1", hole: 4, key: "fir", value: true });
  ok(t2?.ok === false && t2.reason === "not-authorized", "3: personal mode — nor the golfer's fairway");
  const own = await stat(P1, { playerId: "gst_p1", hole: 4, key: "putts", value: 2 });
  ok(own?.ok === true, "3: the golfer records their own putts");
  A({ type: "meta", statEntryMode: "group" }); await sleep(150);
  const ch = await stat(P2, { playerId: "gst_p1", hole: 4, key: "putts", value: 1 });
  ok(ch?.ok === false && ch.reason === "stat-owner", "3: group mode — a participant can't CHANGE a stat the golfer recorded");
  const clr = await stat(P2, { playerId: "gst_p1", hole: 4, key: "putts", value: null });
  ok(clr?.ok === false && clr.reason === "stat-owner", "3: group mode — nor clear it");
  const fill = await stat(P2, { playerId: "gst_p1", hole: 4, key: "fir", value: false });
  ok(fill?.ok === true, "3: group mode — a participant may fill an UNRECORDED stat for a playing partner");
  const own2 = await stat(P1, { playerId: "gst_p1", hole: 4, key: "fir", value: "L" });
  ok(own2?.ok === true, "3: the golfer can always change their own stat");
  const ch2 = await stat(P2, { playerId: "gst_p1", hole: 4, key: "fir", value: true });
  ok(ch2?.ok === false && ch2.reason === "stat-owner", "3: once the golfer set it, the partner can no longer change it");
  const outsider = await sock(`/api/cup/${C}`);
  const o3 = await stat({ s: outsider, tok: P3.tok }, { playerId: "gst_p1", hole: 5, key: "putts", value: 1 });
  ok(o3?.ok === false && o3.reason === "not-authorized", "3: a non-participant is refused in any mode");
  outsider.close();
  const adm = await stat({ s: admin, tok: undefined }, { token: ADM, playerId: "gst_p1", hole: 4, key: "putts", value: 3 });
  // [COMMISH] CORRECTED (O5-04): this asserted that the commissioner may overwrite a golfer's putts DURING PLAY (no
  // reason, no audit). That was the defect: organizing an event is not authority over a golfer's statistics. During
  // play the commissioner is refused (the golfer's own 2 putts stay); after finalize, an audited correction with a
  // reason is still allowed (section 7 below).
  ok(adm?.ok === false && adm.reason === "not-authorized", "3: the commissioner may NOT overwrite a golfer's stat during play");
  st = await cupState(C); const c4 = st.matches.find((m) => m.id === M).stats.gst_p1[4];
  ok(c4.putts === 2 && c4.fir === false && c4.fwMiss === "L", `3: authoritative stat cell after the sequence (${JSON.stringify(c4)})`);
  A({ type: "meta", statEntryMode: "personal" }); await sleep(100);
}
// ---- 4. putts <= strokes ----
{
  await score(P1, { slot: "gst_p1", hole: 6, value: 4 });
  const bad = await stat(P1, { playerId: "gst_p1", hole: 6, key: "putts", value: 5 });
  ok(bad?.ok === false && bad.reason === "putts-exceed", "4: putts above recorded strokes are refused (putts-exceed)");
  const good = await stat(P1, { playerId: "gst_p1", hole: 6, key: "putts", value: 4 });
  ok(good?.ok === true, "4: putts equal to strokes are accepted");
  // WS-SV — CORRECTED: this used to assert that lowering strokes (3) below recorded putts (4) was ACCEPTED and both
  // impossible values stored. That is the defect: the server now REFUSES the edit with a structured reason (both
  // values) and keeps the authoritative 4 / 4; the editor turns it into the fix prompt. Putts are never erased.
  const low = await score(P1, { slot: "gst_p1", hole: 6, value: 3 });
  st = await cupState(C); const mm = st.matches.find((m) => m.id === M);
  ok(low?.ok === false && low.reason === "strokes-below-putts" && low.detail?.strokes === 3 && low.detail?.putts === 4, `4: lowering strokes below recorded putts is refused with both values (${JSON.stringify(low)})`);
  ok(mm.scores.gst_p1[6] === 4 && mm.stats.gst_p1[6].putts === 4, "4: nothing changed — strokes 4 and putts 4 kept (never 3 strokes with 4 putts)");
  const zero = await stat(P1, { playerId: "gst_p1", hole: 6, key: "putts", value: 0 });
  st = await cupState(C);
  ok(zero?.ok === true && st.matches.find((m) => m.id === M).stats.gst_p1[6].putts === 0, "4: 0 putts is stored as 0 (not unknown)");
}
// ---- 5. score-only edit preserves stats; "missed, side unknown" ----
{
  await score(P1, { slot: "gst_p1", hole: 7, value: 5 });
  await stat(P1, { playerId: "gst_p1", hole: 7, key: "putts", value: 2 });
  await stat(P1, { playerId: "gst_p1", hole: 7, key: "fir", value: false });
  await score(P1, { slot: "gst_p1", hole: 7, value: 6 });
  st = await cupState(C); const c7 = st.matches.find((m) => m.id === M).stats.gst_p1[7];
  ok(c7.putts === 2 && c7.fir === false && !("fwMiss" in c7), `5: a score-only edit keeps putts + fairway; missed (side unknown) = fir:false without fwMiss (${JSON.stringify(c7)})`);
  const p3fir = await stat(P1, { playerId: "gst_p1", hole: 2, key: "fir", value: true });
  ok(p3fir?.ok === false && p3fir.reason === "par3-fir-na", "5: no fairway on a par 3");
}
// ---- 6. team-ball eligibility ----
{
  const t = await stat(P1, { matchId: MF, playerId: "gst_p1", hole: 0, key: "putts", value: 2 });
  ok(t?.ok === false && t.reason === "format-na", "6: foursomes (team ball) records no individual stats");
  const slot = await score(P1, { matchId: MF, slot: "gst_p1", hole: 0, value: 4 });
  ok(slot?.ok === false && slot.reason === "bad-slot", "6: a team-ball match can't be scored per player");
  const team = await score(P1, { matchId: MF, slot: "A", hole: 0, value: 4 });
  ok(team?.ok === true, "6: the team ball (side A) is scored by a side member");
}
// ---- 7. finalize ----
{
  A({ type: "cupFinalize", reason: "Weather" }); await sleep(200);
  const queued = await score(P1, { slot: "gst_p1", hole: 10, value: 4 });   // an offline op replayed after finalize
  ok(queued?.ok === false && queued.reason === "finalized", "7: a queued player score replayed after finalize is refused (surfaced, not lost silently)");
  const qs = await stat(P1, { playerId: "gst_p1", hole: 7, key: "putts", value: 1 });
  ok(qs?.ok === false && qs.reason === "finalized", "7: a queued player stat replayed after finalize is refused");
  const nr = await score({ s: admin }, { token: ADM, slot: "gst_p1", hole: 7, value: 5 });
  ok(nr?.ok === false && nr.reason === "reason-required", "7: commissioner score correction without a reason is refused");
  const ns = await stat({ s: admin }, { token: ADM, playerId: "gst_p1", hole: 7, key: "putts", value: 1 });
  ok(ns?.ok === false && ns.reason === "reason-required", "7: commissioner STAT correction without a reason is refused");
  const ws = await score({ s: admin }, { token: ADM, slot: "gst_p1", hole: 7, value: 5, reason: "Card check" });
  const wt = await stat({ s: admin }, { token: ADM, playerId: "gst_p1", hole: 7, key: "putts", value: 1, reason: "Card check putts" });
  const wf = await stat({ s: admin }, { token: ADM, playerId: "gst_p1", hole: 7, key: "fir", value: "R", reason: "Card check fairway" });
  ok(ws?.ok && wt?.ok && wf?.ok, "7: commissioner corrections with a reason are accepted");
  st = await cupState(C);
  const au = st.audit || [];
  ok(au.some((e) => e.slot === "gst_p1" && e.hole === 7 && e.from === 6 && e.to === 5 && !e.key && e.reason === "Card check"), "7: score correction audited");
  ok(au.some((e) => e.key === "putts" && e.hole === 7 && e.from === 2 && e.to === 1 && e.reason === "Card check putts"), "7: putts correction audited with its key");
  ok(au.some((e) => e.key === "fir" && e.from === "miss" && e.to === "miss R"), "7: fairway correction audited with its key");
  const dupA = await stat({ s: admin }, { token: ADM, playerId: "gst_p1", hole: 7, key: "fir", value: "R", reason: "Card check fairway", opId: (st.audit.length, oid("x")) });
  st = await cupState(C);
  ok(dupA?.ok && (st.audit || []).filter((e) => e.key === "fir").length === 1, "7: re-sending the same value adds no audit entry");
  // WS-SV — a commissioner correction can't create putts > strokes either: refused with both values; lowering the
  // putts first (audited) then the strokes is the recoverable path.
  await stat({ s: admin }, { token: ADM, playerId: "gst_p1", hole: 6, key: "putts", value: 3, reason: "Card check six" });
  const cb = await score({ s: admin }, { token: ADM, slot: "gst_p1", hole: 6, value: 1, reason: "Card check six" });
  ok(cb?.ok === false && cb.reason === "strokes-below-putts" && cb.detail?.putts === 3, `WS-SV 7: commissioner strokes below putts refused (${JSON.stringify(cb)})`);
  const cp = await stat({ s: admin }, { token: ADM, playerId: "gst_p1", hole: 6, key: "putts", value: 1, reason: "Card check six" });
  const cs = await score({ s: admin }, { token: ADM, slot: "gst_p1", hole: 6, value: 1, reason: "Card check six" });
  st = await cupState(C); const m6 = st.matches.find((m) => m.id === M);
  ok(cp?.ok && cs?.ok && m6.scores.gst_p1[6] === 1 && m6.stats.gst_p1[6].putts === 1, "WS-SV 7: putts corrected first, then strokes: 1 / 1 stored, both audited");
}
for (const x of [admin, P1.s, P2.s, P3.s, P4.s]) x.close();

// ---- 8. GolfRound: putts <= strokes ----
{
  const code = (await post("/api/round", { name: "A1 Round", players: [{ id: "p1", name: "Pat", hcp: 0 }] })).code;
  const c = await sock(`/api/round/${code}/connect`);
  await c.waitFor((m) => m.type === "state", 1500, 0);
  const op = (o) => ({ opId: oid("r"), scorer: "s1", seq: ++n, basis: 0, ...o });
  const s1 = op({ kind: "score", player: "p1", hole: 1, value: 3 }); c.send({ type: "op", op: s1 }); await c.waitFor((m) => m.type === "opAck" && m.opId === s1.opId, 1500, 0);
  const p4 = op({ kind: "stat", player: "p1", hole: 1, key: "putts", value: 4 }); c.send({ type: "op", op: p4 });
  const a4 = await c.waitFor((m) => m.type === "opAck" && m.opId === p4.opId, 1500, 0);
  ok(a4 && a4.applied === false && a4.error === "putts-exceed", "8: round — putts above strokes refused (putts-exceed)");
  const p3 = op({ kind: "stat", player: "p1", hole: 1, key: "putts", value: 3 }); c.send({ type: "op", op: p3 });
  const a3 = await c.waitFor((m) => m.type === "opAck" && m.opId === p3.opId, 1500, 0);
  ok(a3 && a3.applied === true, "8: round — putts equal to strokes applied");
  const p0 = op({ kind: "stat", player: "p1", hole: 2, key: "putts", value: 0 }); c.send({ type: "op", op: p0 });
  await c.waitFor((m) => m.type === "opAck" && m.opId === p0.opId, 1500, 0);
  const fm = op({ kind: "stat", player: "p1", hole: 2, key: "fir", value: false }); c.send({ type: "op", op: fm });
  await c.waitFor((m) => m.type === "opAck" && m.opId === fm.opId, 1500, 0); await sleep(100);
  const last = [...c.msgs].reverse().find((m) => m.type === "state")?.state;
  ok(last?.stats?.p1?.[2]?.putts === 0 && last?.stats?.p1?.[2]?.fir === false && !("fwMiss" in (last?.stats?.p1?.[2] || {})), "8: round — 0 putts (unknown strokes) and missed/side-unknown stored exactly");
  ok(last?.stats?.p1?.[1]?.putts === 3, "8: round — the refused putts never reached storage");
  c.close();
}

console.log(`A1 score ops: ${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
