// P0-CUP — Cup operation recovery, SERVER side, against the REAL CupEvent DO (miniflare, WebSocket).
// Durable per-cell revision gate ("crev:<matchId>", never evicted) + per-device seq high-water mark:
//   1 basis gate basics; mt.rev is in the authoritative/broadcast state; legacy ops (no basis/seq/opId) still apply
//   2 out-of-order delivery from one device (two tabs share the device tag + IndexedDB seq): the older op is
//     refused "superseded" with the stored value; never overwrites the newer one
//   3 ledger EVICTION then stale replay: after >2,500 later ops evict the applied-op ledger, a replay of an older
//     applied op is NOT re-applied (superseded); a replay of the latest op is acknowledged `same`
//   4 two devices on the same cell: the device that didn't see the other's write is superseded; "keep mine" (fresh
//     basis) wins; an equal value is acknowledged `same`; a match partner's stale edit is superseded too
//   5 statistics use the same gate
//   7 CUP3 protocol upgrade: a simulated older client (no basis) can't overwrite a newer protected score
//     (upgrade-required, nothing written); its first-time writes still apply; the updated client's replay WITH a
//     basis goes through the gate (superseded / same-author apply); validity checks + stale-first ordering kept
//   6 retired seat -> "seat-retired"; rotated credential -> "credential-revoked"; finalized Cup -> "finalized"
//     (and reason-required for the commissioner) — nothing stored in each case
// Run: node worker/p0cup_ops_test.mjs   (needs worker_bundle.mjs)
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
  const waitFor = async (pred, ms = 2000, from = msgs.length) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = msgs.slice(from).find(pred); if (hit) return hit; await sleep(5); } return null; };
  return { ws, msgs, waitFor, send: (o) => ws.send(JSON.stringify(o)), close: () => { try { ws.close(); } catch {} } };
}
let n = 0; const oid = (tag) => `cup:P0:${tag}:${++n}:${Math.random().toString(36).slice(2, 8)}`;

console.log("P0-CUP — Cup operation recovery (real CupEvent)");
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: i === 2 ? 3 : 4, si: i + 1 }));
const cup = await post("/api/cup/create", { name: "Recovery Cup", course: { name: "C", holes } }, await creatorH());
const C = cup.code, ADM = cup.adminToken;
const admin = await sock(`/api/cup/${C}`);
admin.send({ type: "inviteGet", token: ADM }); const INV = (await admin.waitFor((m) => m.type === "invite", 1500, 0))?.token;
// P10-A2: a guest can no longer seat themselves with the invite (account required); the commissioner seats each guest on the guest's own device.
const join = async (id, name) => { const s = await sock(`/api/cup/${C}`); s.send({ type: "join", id, name, hcp: 10, token: ADM, nonce: "nonce_" + id + "_0123456789abcdef" }); const y = await s.waitFor((m) => m.type === "youare", 1500, 0); return { s, tok: y?.token, id }; };
const P1 = await join("gst_p1", "Pat"), P2 = await join("gst_p2", "Quinn"), P5 = await join("gst_p5", "Uma"), P6 = await join("gst_p6", "Val");
ok(P1.tok && P2.tok && P5.tok && P6.tok, "setup: guest seats bound");
const A = (o) => admin.send({ ...o, token: ADM });
A({ type: "meta", statsOn: true, statEntryMode: "personal" });
for (const [id, t] of [["gst_p1", "A"], ["gst_p2", "B"], ["gst_p5", "A"], ["gst_p6", "B"]]) A({ type: "rosterUpdate", id, team: t });
A({ type: "sessionAdd", name: "Singles", format: "singles" }); await sleep(200);
let st = await cupState(C); const S1 = st.sessions[0].id;
A({ type: "matchAdd", sessionId: S1, sideA: ["gst_p1"], sideB: ["gst_p2"] }); await sleep(150);
A({ type: "matchAdd", sessionId: S1, sideA: ["gst_p5"], sideB: ["gst_p6"] }); await sleep(250);
st = await cupState(C);
const M = st.matches.find((m) => m.sideA.includes("gst_p1")).id, M2 = st.matches.find((m) => m.sideA.includes("gst_p5")).id;
const mrev = async (mid = M) => (await cupState(C)).matches.find((m) => m.id === mid).rev || 0;
const sc = async (mid, slot, h) => (await cupState(C)).matches.find((m) => m.id === mid).scores?.[slot]?.[h] ?? null;
const ack = (s, id, from) => s.waitFor((m) => m.type === "ack" && m.reqId === id, 2500, from);
const op = async (who, o) => { const opId = o.opId || oid("s"); const from = who.s.msgs.length; who.s.send({ type: o.type || "score", ptoken: who.tok, matchId: M, scorer: "dev1", ...o, opId, reqId: opId }); return ack(who.s, opId, from); };

// ---- 1. basics + legacy ----
{
  ok((await mrev()) === 0, "1: a fresh match starts at revision 0");
  const a = await op(P1, { slot: "gst_p1", hole: 0, value: 5, seq: 1, basis: 0 });
  ok(a?.ok === true && a.rev === 1, `1: an op that saw the current revision is applied (rev ${a?.rev})`);
  ok((await mrev()) === 1, "1: mt.rev is in the authoritative state (broadcast to every client)");
  // CUP3 — CORRECTED: this used to assert that an older client's op WITHOUT basis overwrote the protected cell
  // (last-write-wins) and advanced the revision, and that a pre-outbox op (no opId) overwrote it too. That is the
  // defect the review found (a delayed op from an older client could overwrite a newer protected score). Now: a
  // basis-less write to a cell that has a protected revision is refused "upgrade-required" and nothing changes;
  // an older client's FIRST write to an unscored cell still applies (section 7 covers the upgrade path).
  const leg = await op(P1, { slot: "gst_p1", hole: 0, value: 6, seq: undefined, basis: undefined });
  ok(leg?.ok === false && leg.reason === "upgrade-required" && (await sc(M, "gst_p1", 0)) === 5, `1: an older client's op without basis can't overwrite the protected cell (upgrade-required; 5 kept) (${JSON.stringify(leg)})`);
  ok((await mrev()) === 1, "1: ... and the revision does not advance");
  const legNew = await op(P1, { slot: "gst_p1", hole: 8, value: 6, seq: undefined, basis: undefined });
  ok(legNew?.ok === true && (await sc(M, "gst_p1", 8)) === 6 && (await mrev()) === 2, "1: an older client's FIRST write to an unscored cell still applies and advances the revision");
  const from = P1.s.msgs.length; P1.s.send({ type: "score", ptoken: P1.tok, matchId: M, slot: "gst_p1", hole: 0, value: 7 }); await sleep(300);
  ok((await sc(M, "gst_p1", 0)) === 5 && !P1.s.msgs.slice(from).some((m) => m.type === "ack"), "1: a pre-outbox client (no opId/reqId) can't overwrite a protected cell either");
  P1.s.send({ type: "score", ptoken: P1.tok, matchId: M, slot: "gst_p1", hole: 9, value: 4 }); await sleep(300);
  ok((await sc(M, "gst_p1", 9)) === 4, "1: ... but its first write to an unscored cell still scores");
}
// ---- 2. out-of-order delivery from one device (two tabs: shared device tag + IndexedDB seq) ----
{
  const r = await mrev();
  const newer = await op(P1, { slot: "gst_p1", hole: 1, value: 4, seq: 4, basis: r, scorer: "devT" });   // tab 2's later edit lands first
  const older = await op(P1, { slot: "gst_p1", hole: 1, value: 6, seq: 3, basis: r, scorer: "devT" });  // tab 1's earlier edit arrives late
  ok(newer?.ok === true, "2: the newer op (seq 4) applies");
  ok(older?.ok === false && older.reason === "superseded" && older.cur === 4, `2: the older op (seq 3, same basis) is refused superseded with the stored value (${JSON.stringify(older)})`);
  ok((await sc(M, "gst_p1", 1)) === 4, "2: the stored value stays the newer 4");
  // same device, ops made offline in order (both basis r2) delivered in order: the second wins via its higher seq
  const r2 = await mrev();
  const o1 = await op(P1, { slot: "gst_p1", hole: 2, value: 3, seq: 5, basis: r2, scorer: "devT" });
  const o2 = await op(P1, { slot: "gst_p1", hole: 2, value: 4, seq: 6, basis: r2, scorer: "devT" });
  ok(o1?.ok && o2?.ok && (await sc(M, "gst_p1", 2)) === 4, "2: a device's queued ops replayed in order all apply (own newer seq wins over its own earlier write)");
}
// ---- 3. ledger eviction then stale replay ----
{
  const r = await mrev();
  const X = oid("X"), Y = oid("Y");
  const ax = await op(P1, { slot: "gst_p1", hole: 3, value: 7, seq: 10, basis: r, opId: X, scorer: "devE" });
  const ay = await op(P1, { slot: "gst_p1", hole: 3, value: 3, seq: 11, basis: r, opId: Y, scorer: "devE" });
  ok(ax?.ok && ay?.ok && (await sc(M, "gst_p1", 3)) === 3, "3: X (7) then Y (3) applied");
  const dupBefore = await op(P1, { slot: "gst_p1", hole: 3, value: 7, seq: 10, basis: r, opId: X, scorer: "devE" });
  ok(dupBefore?.ok === true && dupBefore.dup === true, "3: before eviction a replay of X is a ledger duplicate");
  // Flood the bounded ledger (2,500) with later applied ops on the OTHER golfer's cells (commissioner corrections).
  const t0 = Date.now(); const FLOOD = 2520; let last = "";
  for (let i = 0; i < FLOOD; i++) { last = oid("f"); admin.send({ type: "score", token: ADM, matchId: M, slot: "gst_p2", hole: 10 + (i % 8), value: 1 + (i % 9), opId: last, reqId: last, scorer: "admdev", seq: i + 1, basis: 0 }); }   // CUP3: a current client sends basis (one author, rising seq)
  const lastAck = await admin.waitFor((m) => m.type === "ack" && m.reqId === last, 180000, 0);
  ok(lastAck?.ok === true, `3: ${FLOOD} later ops applied (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  const rx = await op(P1, { slot: "gst_p1", hole: 3, value: 7, seq: 10, basis: r, opId: X, scorer: "devE" });
  ok(rx && rx.dup !== true, "3: after eviction the ledger no longer knows X (not a duplicate)");
  ok(rx?.ok === false && rx.reason === "superseded" && rx.cur === 3, `3: the stale replay of X is refused superseded (${JSON.stringify(rx)})`);
  ok((await sc(M, "gst_p1", 3)) === 3, "3: X did NOT overwrite the newer accepted value");
  const ry = await op(P1, { slot: "gst_p1", hole: 3, value: 3, seq: 11, basis: r, opId: Y, scorer: "devE" });
  ok(ry?.ok === true && ry.same === true, "3: a replay of the latest op after eviction is acknowledged (same value, no write)");
  // the same stale replay from a pre-P0 client (no basis) would have clobbered — the durable gate is what protects
}
// ---- 4. two devices on the same cell ----
{
  const r = await mrev();
  const d1 = await op(P1, { slot: "gst_p1", hole: 5, value: 4, seq: 1, basis: r, scorer: "phone" });
  const d2 = await op(P1, { slot: "gst_p1", hole: 5, value: 6, seq: 1, basis: r, scorer: "tablet" });
  ok(d1?.ok === true, "4: device 1 applies");
  ok(d2?.ok === false && d2.reason === "superseded" && d2.cur === 4, "4: device 2 (didn't see device 1's write) is superseded with the stored 4");
  const keep = await op(P1, { slot: "gst_p1", hole: 5, value: 6, seq: 2, basis: await mrev(), scorer: "tablet" });
  ok(keep?.ok === true && (await sc(M, "gst_p1", 5)) === 6, "4: 'Try again' with a fresh basis (keep mine) applies 6");
  const same = await op(P1, { slot: "gst_p1", hole: 5, value: 6, seq: 2, basis: r, scorer: "phone" });
  ok(same?.ok === true && same.same === true, "4: a stale op with the SAME value is acknowledged, not a false conflict");
  const partner = await op(P2, { slot: "gst_p1", hole: 5, value: 9, seq: 1, basis: r, scorer: "p2phone" });
  ok(partner?.ok === false && partner.reason === "superseded" && (await sc(M, "gst_p1", 5)) === 6, "4: the opponent's stale edit of the same cell is superseded too");
}
// ---- 5. statistics ----
{
  const r = await mrev();
  const a = await op(P1, { type: "stat", playerId: "gst_p1", key: "putts", hole: 5, value: 2, seq: 1, basis: r, scorer: "phone" });
  const b = await op(P1, { type: "stat", playerId: "gst_p1", key: "putts", hole: 5, value: 3, seq: 1, basis: r, scorer: "tablet" });
  st = await cupState(C);
  ok(a?.ok === true && b?.ok === false && b.reason === "superseded" && b.cur === 2, `5: a stale putts edit from another device is superseded (${JSON.stringify(b)})`);
  ok(st.matches.find((m) => m.id === M).stats.gst_p1[5].putts === 2, "5: stored putts stay 2");
  const f1 = await op(P1, { type: "stat", playerId: "gst_p1", key: "fir", hole: 5, value: "L", seq: 1, basis: await mrev(), scorer: "phone" });
  const f2 = await op(P1, { type: "stat", playerId: "gst_p1", key: "fir", hole: 5, value: true, seq: 1, basis: r, scorer: "tablet" });
  ok(f1?.ok === true && f2?.reason === "superseded" && f2.cur === "L", "5: fairway uses the same gate (stored miss-left returned)");
}
// ---- 7. CUP3 protocol upgrade: a simulated OLDER client (no basis) vs protected cells ----
{
  const OLD = { s: P1.s, tok: P1.tok };
  // (a) first-time writes from the old client still work, for a score and a stat
  const f1 = await op(OLD, { slot: "gst_p1", hole: 11, value: 5, scorer: "oldphone" });
  ok(f1?.ok === true && (await sc(M, "gst_p1", 11)) === 5, "7: an old client's first write to an unscored cell applies");
  const fs = await op(OLD, { type: "stat", playerId: "gst_p1", key: "putts", hole: 11, value: 2, scorer: "oldphone" });
  ok(fs?.ok === true, "7: ... and its first stat write applies");
  // (b) a NEWER protected score (another device, with basis), then the old client's delayed op arrives
  const r0 = await mrev();
  const nw = await op(P2, { slot: "gst_p1", hole: 11, value: 4, seq: 1, basis: r0, scorer: "newphone" });
  ok(nw?.ok === true && (await sc(M, "gst_p1", 11)) === 4, "7: the newer protected score (4) is stored");
  const r1 = await mrev();
  const late = await op(OLD, { slot: "gst_p1", hole: 11, value: 6, scorer: "oldphone" });
  ok(late?.ok === false && late.reason === "upgrade-required" && late.detail?.rev === r1, `7: the old client's delayed op is refused upgrade-required (${JSON.stringify(late)})`);
  ok((await sc(M, "gst_p1", 11)) === 4 && (await mrev()) === r1, "7: it did NOT overwrite the newer protected score, and no revision was consumed");
  const lateStat = await op(OLD, { type: "stat", playerId: "gst_p1", key: "putts", hole: 11, value: 3, scorer: "oldphone" });
  st = await cupState(C);
  ok(lateStat?.reason === "upgrade-required" && st.matches.find((m) => m.id === M).stats.gst_p1[11].putts === 2, "7: an old client's basis-less stat edit of a protected cell is refused too");
  // (c) after the update, the new client replays the SAME queued op WITH its recorded basis (0: the old client
  // never saw a revision) -> the revision gate decides: another device wrote since -> superseded with the stored value
  const rep = await op(OLD, { slot: "gst_p1", hole: 11, value: 6, seq: 1, basis: 0, scorer: "oldphone" });
  ok(rep?.ok === false && rep.reason === "superseded" && rep.cur === 4 && (await sc(M, "gst_p1", 11)) === 4, `7: replayed with a basis, the queued op is superseded (both values offered), never a silent overwrite (${JSON.stringify(rep)})`);
  const keep = await op(OLD, { slot: "gst_p1", hole: 11, value: 6, seq: 2, basis: await mrev(), scorer: "oldphone" });
  ok(keep?.ok === true && (await sc(M, "gst_p1", 11)) === 6, "7: 'Keep mine' with a fresh basis applies 6");
  // (d) the old client's own later edit of a cell it wrote last: replayed by the updated client (same device tag,
  // outbox seq) it applies through the same-author rule
  const own0 = await op(OLD, { slot: "gst_p1", hole: 12, value: 5, scorer: "olddev2" });
  const ownLate = await op(OLD, { slot: "gst_p1", hole: 12, value: 3, scorer: "olddev2" });
  ok(own0?.ok === true && ownLate?.reason === "upgrade-required" && (await sc(M, "gst_p1", 12)) === 5, "7: even the old client's own second edit waits for the update (upgrade-required)");
  const ownRep = await op(OLD, { slot: "gst_p1", hole: 12, value: 3, seq: 2, basis: 0, scorer: "olddev2" });
  ok(ownRep?.ok === true && (await sc(M, "gst_p1", 12)) === 3, "7: replayed by the updated client with a basis + seq, the device's own newer edit applies");
  // (e) WS-SV validity still applies to the updated replay (stale-first ordering kept): strokes below putts refused
  const rv = await mrev();
  await op(P1, { type: "stat", playerId: "gst_p1", key: "putts", hole: 12, value: 3, seq: 1, basis: rv, scorer: "phone" });
  const below = await op(P1, { slot: "gst_p1", hole: 12, value: 2, seq: 3, basis: await mrev(), scorer: "olddev2" });
  ok(below?.ok === false && below.reason === "strokes-below-putts", "7: the score/stat validity checks still apply (strokes-below-putts)");
  const staleBelow = await op(P1, { slot: "gst_p1", hole: 12, value: 2, seq: 1, basis: 0, scorer: "other" });
  ok(staleBelow?.reason === "superseded", "7: ... and a stale op is answered superseded first (P0-CUP stale-first ordering)");
}
// ---- 6. retired seat, rotated credential, finalized ----
{
  // retired seat: Uma is in an UNSCORED match; the commissioner removes her (her credential is revoked)
  const UMA = { s: P5.s, tok: P5.tok };
  A({ type: "rosterRemove", id: "gst_p5" }); await sleep(250);
  const rr = await op(UMA, { matchId: M2, slot: "gst_p5", hole: 0, value: 4, seq: 1, basis: 0, seat: "gst_p5" });
  ok(rr?.ok === false && rr.reason === "seat-retired", `6: a pending op from a retired seat is refused seat-retired (${rr?.reason})`);
  ok((await sc(M2, "gst_p5", 0)) == null, "6: nothing stored for the retired seat");
  // rotated credential: the commissioner issues Pat a new device link (old credential cut off)
  A({ type: "seatRotate", id: "gst_p1" }); await admin.waitFor((m) => m.type === "seatRotated", 1500);
  const rc = await op(P1, { slot: "gst_p1", hole: 6, value: 4, seq: 1, basis: await mrev(), seat: "gst_p1" });
  ok(rc?.ok === false && rc.reason === "credential-revoked", `6: an op sent with the rotated-out credential is refused credential-revoked (${rc?.reason})`);
  ok((await sc(M, "gst_p1", 6)) == null, "6: nothing stored under the old credential");
  // finalized Cup: the opponent's queued op is refused; the commissioner needs a reason
  A({ type: "cupFinalize", reason: "Weather" }); await sleep(250);
  const rf = await op(P2, { slot: "gst_p2", hole: 7, value: 5, seq: 1, basis: await mrev() });
  ok(rf?.ok === false && rf.reason === "finalized", "6: finalized Cup refuses a player op (finalized)");
  const ra = await op({ s: admin, tok: undefined }, { token: ADM, slot: "gst_p2", hole: 7, value: 5, seq: 1, basis: await mrev(), scorer: "admdev" });
  ok(ra?.ok === false && ra.reason === "reason-required", "6: commissioner correction without a reason is refused");
  ok((await sc(M, "gst_p2", 7)) == null, "6: nothing stored after finalize");
  const rok = await op({ s: admin, tok: undefined }, { token: ADM, slot: "gst_p2", hole: 7, value: 5, seq: 2, basis: await mrev(), scorer: "admdev", reason: "Card check" });
  ok(rok?.ok === true && (await sc(M, "gst_p2", 7)) === 5, "6: an audited commissioner correction with a reason applies");
}

admin.close(); P1.s.close(); P2.s.close(); P5.s.close(); P6.s.close();
await mf.dispose();
console.log(`\nP0-CUP ops recovery (worker): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
