// Stage A — F1/F2 GPS identity & freshness tests, run against the real GolfRound DO logic.
//   node worker/stage_a_gps_test.mts
// Mocks DurableObjectState storage + hibernatable sockets, then drives webSocketMessage().
import { GolfRound } from "./GolfRound.ts";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) { pass++; } else { fail++; console.log("  FAIL:", m); } };

function makeStorage() {
  const m = new Map<string, any>();
  let alarm: number | null = null;
  return {
    async get(k: string) { return m.get(k); },
    async put(k: string, v: any) { m.set(k, v); },
    async delete(k: string) { return m.delete(k); },
    async list({ prefix }: any = {}) { const out = new Map(); for (const [k, v] of m) if (!prefix || k.startsWith(prefix)) out.set(k, v); return out; },
    async getAlarm() { return alarm; },
    async setAlarm(t: number) { alarm = t; },
    _m: m, _alarm: () => alarm,
  };
}
function makeSocket(label: string) {
  let att: any = null; const sent: any[] = [];
  return { label, serializeAttachment(a: any) { att = a; }, deserializeAttachment() { return att; }, send(s: any) { sent.push(typeof s === "string" ? JSON.parse(s) : s); }, close() {}, _att: () => att, _sent: sent, _clear() { sent.length = 0; } };
}
function makeRound(state: any) {
  const sockets: any[] = [];
  const storage = makeStorage();
  storage._m.set("state", state); // seed the round state the DO reads from storage
  const ctx: any = { storage, getWebSockets: () => sockets, acceptWebSocket: () => {} };
  const ro: any = new (GolfRound as any)(ctx, {});
  return { ro, storage, sockets, add: (s: any) => { sockets.push(s); return s; } };
}
const msg = (ro: any, ws: any, o: any) => ro.webSocketMessage(ws, JSON.stringify(o));
const received = (ws: any, type: string, id?: string) => ws._sent.some((x: any) => x.type === type && (id === undefined || x.id === id));

async function run() {
  console.log("Stage A — F1/F2 GPS identity & freshness");

  // ---- F1: first-claim verification + session issuance ----
  {
    const { ro, storage, add } = makeRound({ outing: true, players: [{ id: "A", group: "1" }, { id: "B", group: "1" }, { id: "C", group: "2" }], scores: {}, orgId: "" });
    const a = add(makeSocket("A"));
    await msg(ro, a, { type: "identify", pid: "A" });
    ok(a._att()?.verified === true, "first claim of a pid is verified");
    ok(received(a, "session"), "server returns a session key to the first claimant");
    ok((await storage.get("sk:A")) != null, "session key stored server-side");
    const skA = a._sent.find((x: any) => x.type === "session").sk;

    // ---- F1: owner posts; same-group verified member receives; stored with server ts ----
    const b = add(makeSocket("B"));
    await msg(ro, b, { type: "identify", pid: "B" });
    a._clear(); b._clear();
    const t0 = Date.now();
    await msg(ro, a, { type: "pos", id: "A", lat: 43.1, lng: -88.1, acc: 4, hole: 7 });
    ok(received(b, "pos", "A"), "a same-group verified member receives the position");
    const storedA = await storage.get("pos:A");
    ok(storedA && storedA.lat === 43.1, "position persisted for the board");
    ok(storedA && storedA.ts >= t0, "stored with a SERVER receipt timestamp (F2)");

    // ---- F1: spoofer claims A without the key → unverified, cannot post, cannot receive ----
    const x = add(makeSocket("X"));
    await msg(ro, x, { type: "identify", pid: "A" }); // session exists, no sk → not verified
    ok(x._att()?.verified === false, "claiming an existing pid without the key is NOT verified");
    x._clear(); b._clear();
    await msg(ro, x, { type: "pos", id: "A", lat: 0, lng: 0 }); // spoofed position
    ok(!received(b, "pos", "A") || b._sent.every((m: any) => m.lat !== 0), "spoofed position is not relayed");
    ok((await storage.get("pos:A")).lat === 43.1, "spoofed position did NOT overwrite the real fix");
    // spoofer does not receive the group's precise GPS
    a._clear(); x._clear();
    await msg(ro, b, { type: "pos", id: "B", lat: 43.2, lng: -88.2, hole: 7 });
    ok(received(a, "pos", "B"), "verified group member A receives B's position");
    ok(!received(x, "pos", "B"), "unverified claimant does NOT receive the group's precise GPS");

    // ---- F1: cross-player post rejected (B posting under A's id) ----
    b._clear();
    const beforeA = await storage.get("pos:A");
    await msg(ro, b, { type: "pos", id: "A", lat: 1, lng: 1 });
    ok((await storage.get("pos:A")).lat === beforeA.lat, "a verified socket cannot post under another player's id");
  }

  // ---- F1: posClear authorization ----
  {
    const { ro, storage, add } = makeRound({ outing: true, players: [{ id: "A", group: "1" }, { id: "B", group: "1" }], scores: {}, orgId: "" });
    const a = add(makeSocket("A")); await msg(ro, a, { type: "identify", pid: "A" });
    const b = add(makeSocket("B")); await msg(ro, b, { type: "identify", pid: "B" });
    await msg(ro, a, { type: "pos", id: "A", lat: 43, lng: -88, hole: 3 });
    // non-owner clear rejected
    await msg(ro, b, { type: "posClear", id: "A" });
    ok((await storage.get("pos:A")) != null, "an unauthorized posClear for another player's id is rejected");
    // owner clear works + relays
    b._clear();
    await msg(ro, a, { type: "posClear", id: "A" });
    ok((await storage.get("pos:A")) == null, "owner clear removes the stored latest fix (consent withdrawal)");
    ok(received(b, "posClear", "A"), "clear is relayed to the group");
    // ---- F2: replayed/delayed pos right after clear does NOT restore ----
    await msg(ro, a, { type: "pos", id: "A", lat: 43, lng: -88, hole: 3 });
    ok((await storage.get("pos:A")) == null, "a delayed/replayed fix right after a clear cannot restore the marker (F2 guard)");
  }

  // ---- F2: alarm expires stale fixes server-side ----
  {
    const { ro, storage, add } = makeRound({ outing: true, players: [{ id: "A", group: "1" }], scores: {}, orgId: "" });
    const a = add(makeSocket("A")); await msg(ro, a, { type: "identify", pid: "A" });
    await msg(ro, a, { type: "pos", id: "A", lat: 43, lng: -88, hole: 1 });
    // backdate the stored fix beyond the stale window, then run the alarm
    const p = await storage.get("pos:A"); p.ts = Date.now() - 200000; await storage.put("pos:A", p);
    await ro.alarm();
    ok((await storage.get("pos:A")) == null, "alarm purges a fix past the stale window (works with no dashboard open)");
    ok((await storage.get("sk:A")) != null, "session key is unaffected by the stale sweep");
  }

  // ---- F3 casual privacy: only real verified players receive; spectators excluded ----
  {
    const { ro, add } = makeRound({ outing: false, players: [{ id: "A" }, { id: "B" }], scores: {} });
    const a = add(makeSocket("A")); await msg(ro, a, { type: "identify", pid: "A" });
    const b = add(makeSocket("B")); await msg(ro, b, { type: "identify", pid: "B" });
    const spec = add(makeSocket("SPEC")); await msg(ro, spec, { type: "identify", pid: "ghost" }); // spectator verifies a non-player id
    b._clear(); spec._clear();
    await msg(ro, a, { type: "pos", id: "A", lat: 43, lng: -88 });
    ok(received(b, "pos", "A"), "casual round: a real verified player receives the position");
    ok(!received(spec, "pos", "A"), "casual round: a spectator (verified a non-player id) does NOT receive precise GPS");
    a._clear();
    await msg(ro, spec, { type: "pos", id: "A", lat: 9, lng: 9 });
    ok(!a._sent.some((m: any) => m.type === "pos" && m.lat === 9), "casual round: cannot post under another player's id");
  }

  // ---- F2 hardened — server-authoritative sharing generation ----
  {
    const { ro, storage, add } = makeRound({ outing: true, players: [{ id: "A", group: "1" }, { id: "B", group: "1" }], scores: {}, orgId: "" });
    const a = add(makeSocket("A")); await msg(ro, a, { type: "identify", pid: "A" });
    add(makeSocket("B"));
    await msg(ro, a, { type: "shareStart", id: "A" });
    ok(a._sent.find((x: any) => x.type === "shareAck")?.gen === 1, "shareStart issues generation 1");
    await msg(ro, a, { type: "pos", id: "A", lat: 43, lng: -88, hole: 1, gen: 1 });
    ok((await storage.get("pos:A")) != null, "position accepted on the current generation");
    await storage.delete("pos:A");
    await msg(ro, a, { type: "pos", id: "A", lat: 1, lng: 1, hole: 1, gen: 99 });
    ok((await storage.get("pos:A")) == null, "a position stamped with a wrong generation is rejected");
    await msg(ro, a, { type: "posClear", id: "A" });
    ok((await storage.get("share:A"))?.on === false, "disable persists sharing OFF (server-authoritative, survives restart)");
    ro.clearedAt = {}; // simulate the 5s guard elapsed / an in-memory restart
    await msg(ro, a, { type: "pos", id: "A", lat: 43, lng: -88, hole: 1, gen: 1 });
    ok((await storage.get("pos:A")) == null, "a delayed fix from the old session cannot restore after disable (beyond 5s / restart)");
    await msg(ro, a, { type: "shareStart", id: "A" });
    ok(a._sent.filter((x: any) => x.type === "shareAck").pop()?.gen === 2, "re-enable bumps the generation");
    await msg(ro, a, { type: "pos", id: "A", lat: 5, lng: 5, hole: 1, gen: 1 });
    ok((await storage.get("pos:A")) == null, "a delayed OLD-generation fix is rejected even after re-enable");
    await msg(ro, a, { type: "pos", id: "A", lat: 43, lng: -88, hole: 1, gen: 2 });
    ok((await storage.get("pos:A")) != null, "a fix on the new generation is accepted");
  }

  // ---- Item 1: legacy fallback cannot bypass a persistent consent withdrawal ----
  {
    const { ro, storage, add } = makeRound({ outing: true, players: [{ id: "A", group: "1" }], scores: {}, orgId: "" });
    const a = add(makeSocket("A")); await msg(ro, a, { type: "identify", pid: "A" });
    await msg(ro, a, { type: "shareStart", id: "A" });
    await msg(ro, a, { type: "pos", id: "A", lat: 43, lng: -88, hole: 1, gen: 1 });
    await msg(ro, a, { type: "posClear", id: "A" }); // consent withdrawn (share:A persisted OFF)
    ro.clearedAt = {}; // the 5s in-memory guard is gone
    // a legacy-style message (no generation field) must NOT restore after withdrawal
    await msg(ro, a, { type: "pos", id: "A", lat: 43, lng: -88, hole: 1 });
    ok((await storage.get("pos:A")) == null, "a legacy (no-generation) fix cannot bypass a persistent consent withdrawal");
  }

  // ---- Item 3: round-completion clears the board (coordinator) ----
  {
    const { ro, storage, add } = makeRound({ outing: true, players: [{ id: "A", group: "1" }, { id: "B", group: "1" }], scores: {}, orgId: "", adminToken: "TOK" });
    await storage._m.set("adminToken", "TOK");
    const a = add(makeSocket("A")); await msg(ro, a, { type: "identify", pid: "A" });
    await msg(ro, a, { type: "shareStart", id: "A" });
    await msg(ro, a, { type: "pos", id: "A", lat: 43, lng: -88, hole: 1, gen: 1 });
    const coord = add(makeSocket("COORD")); await msg(ro, coord, { type: "identify", pid: "", token: "TOK" });
    ok((await storage.get("pos:A")) != null, "fix present before round completion");
    // a non-coordinator cannot clear the board
    await msg(ro, a, { type: "endPositions" });
    ok((await storage.get("pos:A")) != null, "a non-coordinator cannot clear the whole board");
    // coordinator completion purges all fixes and marks sharing off
    await msg(ro, coord, { type: "endPositions" });
    ok((await storage.get("pos:A")) == null, "round completion (coordinator) purges stored fixes");
    ok((await storage.get("share:A"))?.on === false, "round completion marks sharing OFF");
  }

  // ---- F2 cleanup — disconnect drops the stored fix when no other device remains ----
  {
    const { ro, storage, add } = makeRound({ outing: true, players: [{ id: "A", group: "1" }], scores: {}, orgId: "" });
    const a = add(makeSocket("A")); await msg(ro, a, { type: "identify", pid: "A" });
    await msg(ro, a, { type: "shareStart", id: "A" });
    await msg(ro, a, { type: "pos", id: "A", lat: 43, lng: -88, hole: 1, gen: 1 });
    ok((await storage.get("pos:A")) != null, "fix stored while connected");
    await ro.webSocketClose(a);
    ok((await storage.get("pos:A")) == null, "disconnect removes the stored fix when no other device is connected");
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}
run();
