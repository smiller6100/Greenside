// Stage A — F1/F2/F3 GPS identity, consent & freshness tests, against the real GolfRound DO logic.
//   node worker/stage_a_gps_test.mts
// Model: a GPS credential is minted ONLY at player creation (addPlayer) and returned to the creating
// connection; identify only verifies. So identify can never first-claim an existing/roster id.
import { GolfRound } from "./GolfRound.ts";

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) { pass++; } else { fail++; console.log("  FAIL:", m); } };

function makeStorage() {
  const m = new Map<string, any>();
  let alarm: number | null = null;
  return {
    // STORE: the multi-key forms of the real storage API (the storage layer checkpoints `state` + `sjc` in one put).
    async get(k: any) { if (Array.isArray(k)) { const o = new Map(); for (const x of k) if (m.has(x)) o.set(x, m.get(x)); return o; } return m.get(k); },
    async put(k: any, v?: any) { if (typeof k === "string") m.set(k, v); else for (const [x, y] of Object.entries(k)) m.set(x, y); },
    async delete(k: any) { if (Array.isArray(k)) { let n = 0; for (const x of k) if (m.delete(x)) n++; return n; } return m.delete(k); },
    async list({ prefix }: any = {}) { const out = new Map(); for (const [k, v] of m) if (!prefix || k.startsWith(prefix)) out.set(k, v); return out; },
    async getAlarm() { return alarm; },
    async setAlarm(t: number) { alarm = t; },
    _m: m,
  };
}
function makeSocket(label = "") {
  let att: any = null; const sent: any[] = [];
  return { label, serializeAttachment(a: any) { att = a; }, deserializeAttachment() { return att; }, send(s: any) { sent.push(typeof s === "string" ? JSON.parse(s) : s); }, close() {}, _att: () => att, _sent: sent, _clear() { sent.length = 0; } };
}
function makeRound(opts: any = {}) {
  const sockets: any[] = [];
  const storage = makeStorage();
  storage._m.set("state", { outing: opts.outing !== false, orgId: opts.orgId || "", regManaged: !!opts.regManaged, players: opts.players || [], scores: {} });
  if (opts.adminToken) storage._m.set("adminToken", opts.adminToken);
  const ctx: any = { storage, getWebSockets: () => sockets, acceptWebSocket: () => {} };
  const ro: any = new (GolfRound as any)(ctx, {});
  return { ro, storage, sockets, add: (s: any) => { sockets.push(s); return s; } };
}
const msg = (ro: any, ws: any, o: any) => ro.webSocketMessage(ws, JSON.stringify(o));
const received = (ws: any, type: string, id?: string) => ws._sent.some((x: any) => x.type === type && (id === undefined || x.id === id));
// A device self-joins: creates its player (minting the credential) then identifies with it.
async function join(ctx: any, id: string, group?: string) {
  const s = ctx.add(makeSocket(id));
  await msg(ctx.ro, s, { type: "addPlayer", id, name: id, hcp: 0, group });
  const sess = s._sent.find((m: any) => m.type === "session" && m.pid === id);
  if (sess) await msg(ctx.ro, s, { type: "identify", pid: id, sk: sess.sk });
  s._clear();
  return { s, sk: sess ? sess.sk : "" };
}

async function run() {
  console.log("Stage A — GPS identity / consent / freshness (new credential-at-creation model)");

  // ---- F1: credential issued at creation; identify verifies; authorized pos stored ----
  // (CASUAL round — on a casual/independent round self-join is the Stage A model and is unchanged.)
  {
    const ctx = makeRound();
    const a = await join(ctx, "A", "1");
    ok(a.sk && a.s._att()?.verified === true, "self-join mints a credential at creation and verifies");
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" });
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43.1, lng: -88.1, acc: 4, hole: 7, gen: 1 });
    ok((await ctx.storage.get("pos:A"))?.lat === 43.1, "an authorized position is stored");
  }

  // ---- A.2d condition 11: on a REGISTRATION-MANAGED outing, ordinary (non-coordinator) self-join is
  // REFUSED — it mints no scoring slot and no sk, so no one can bypass the staff-managed roster/capacity
  // or claim an assigned pid by self-joining. The coordinator path and casual rounds are unchanged. ----
  {
    const ctx = makeRound({ orgId: "o1", regManaged: true });
    const a = await join(ctx, "A", "1");
    ok(!a.sk && a.s._att()?.verified !== true, "A.2d: self-join on a managed outing is refused (no credential)");
    ok((await ctx.storage.get("sk:A")) == null, "A.2d: no sk is minted for a refused managed self-join");
    ok(ctx.storage._m.get("state").players.length === 0, "A.2d: refused self-join adds no scoring player");
  }
  // ---- A legacy org outing WITHOUT registration (not managed) keeps the Stage A self-join behavior. ----
  {
    const ctx = makeRound({ orgId: "o-legacy" });
    const a = await join(ctx, "A", "1");
    ok(a.sk && a.s._att()?.verified === true, "A.2d: a non-managed (legacy) org outing still allows self-join");
  }

  // ---- F1: identify NEVER issues a credential (no addPlayer => never verified) ----
  {
    const ctx = makeRound();
    const x = ctx.add(makeSocket("x"));
    await msg(ctx.ro, x, { type: "identify", pid: "A" }); // claim without ever creating/joining
    ok(x._att()?.verified === false, "identify alone never issues a credential (no first-claim)");
    ok((await ctx.storage.get("sk:A")) == null, "no session key is created by identify");
  }

  // ---- F1 (P0): FIRST-CLAIM ATTACK on a coordinator-pre-created roster player ----
  {
    const ctx = makeRound({ adminToken: "TOK" });
    // coordinator connects and pre-creates a roster player; the credential goes to the coordinator.
    const coord = ctx.add(makeSocket("coord"));
    await msg(ctx.ro, coord, { type: "identify", pid: "", token: "TOK" });
    await msg(ctx.ro, coord, { type: "addPlayer", id: "vip", name: "VIP", hcp: 0, group: "1" });
    ok((await ctx.storage.get("sk:vip")) != null, "pre-created roster player has a server-held credential");
    // attacker tries to first-claim the existing unclaimed roster id
    const atk = ctx.add(makeSocket("atk"));
    await msg(ctx.ro, atk, { type: "identify", pid: "vip" }); // no sk
    ok(atk._att()?.verified === false, "first-claim attack on an existing roster id is NOT verified");
    await msg(ctx.ro, atk, { type: "shareStart", id: "vip" });
    await msg(ctx.ro, atk, { type: "pos", id: "vip", lat: 1, lng: 1, gen: 1 });
    ok((await ctx.storage.get("pos:vip")) == null, "attacker cannot post GPS for a roster id it does not own (fails closed)");
    // attacker cannot re-create to grab a credential either
    atk._clear();
    await msg(ctx.ro, atk, { type: "addPlayer", id: "vip", name: "x", hcp: 0 });
    ok(!atk._sent.some((m: any) => m.type === "session"), "re-adding an existing id mints no new credential for the attacker");
  }

  // ---- F1 (P0 completion): coordinator-gated first-claim for a SEEDED roster player ----
  {
    // The round creator is seeded as "p1" at round creation (no credential) and holds the admin token.
    const ctx = makeRound({ adminToken: "TOK", players: [{ id: "p1", name: "You", group: "1" }] });
    const creator = ctx.add(makeSocket("creator"));
    await msg(ctx.ro, creator, { type: "identify", pid: "p1", token: "TOK" });
    ok(creator._att()?.verified === false, "a seeded roster player starts unverified (no credential yet)");
    await msg(ctx.ro, creator, { type: "claim", id: "p1", token: "TOK" });
    const sess = creator._sent.find((m: any) => m.type === "session" && m.pid === "p1");
    ok(!!sess, "the token-holding creator can claim a credential for its seeded identity");
    await msg(ctx.ro, creator, { type: "identify", pid: "p1", token: "TOK", sk: sess.sk });
    ok(creator._att()?.verified === true, "the creator is verified after claiming");
    await msg(ctx.ro, creator, { type: "shareStart", id: "p1" });
    await msg(ctx.ro, creator, { type: "pos", id: "p1", lat: 43, lng: -88, gen: 1 });
    ok((await ctx.storage.get("pos:p1")) != null, "the creator can share GPS after a legitimate claim");
    // mint-once: a second claim issues no new credential
    creator._clear();
    await msg(ctx.ro, creator, { type: "claim", id: "p1", token: "TOK" });
    ok(!creator._sent.some((m: any) => m.type === "session"), "a claim for an already-claimed id is never re-issued");
    // attacker WITHOUT the token cannot claim the same seeded id
    const atk = ctx.add(makeSocket("atk"));
    await msg(ctx.ro, atk, { type: "claim", id: "p1" });
    await msg(ctx.ro, atk, { type: "claim", id: "p1", token: "WRONG" });
    ok(!atk._sent.some((m: any) => m.type === "session"), "a tokenless/wrong-token claim is rejected (attack stays closed)");
    // and a tokenless claim for an as-yet-unclaimed seeded id also fails
    const ctx2 = makeRound({ adminToken: "TOK", players: [{ id: "p2", name: "Bud", group: "1" }] });
    const atk2 = ctx2.add(makeSocket("atk2"));
    await msg(ctx2.ro, atk2, { type: "claim", id: "p2", token: "WRONG" });
    ok((await ctx2.storage.get("sk:p2")) == null, "no credential is minted for a seeded id without the admin token");
  }

  // ---- F1: roster membership + range validation + cross-player rejection ----
  {
    const ctx = makeRound();
    const a = await join(ctx, "A", "1");
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" });
    // out-of-range coordinates rejected
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 999, lng: -88, gen: 1 });
    ok((await ctx.storage.get("pos:A")) == null, "an out-of-range latitude is rejected");
    // valid stored
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 1 });
    ok((await ctx.storage.get("pos:A")) != null, "a valid position is stored");
    // cross-player: A's socket posting for B rejected
    const b = await join(ctx, "B", "1");
    await msg(ctx.ro, a.s, { type: "pos", id: "B", lat: 44, lng: -88, gen: 1 });
    ok((await ctx.storage.get("pos:B")) == null, "a socket cannot post under another player's id");
    // roster requirement: remove A, then A can no longer post
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 1 }); // refresh
    ok((await ctx.storage.get("pos:A")) != null, "A posting while on the roster works");
    // coordinator removePlayer requires token; use an admin round
  }

  // ---- F1: removePlayer revokes credential + purges location ----
  {
    const ctx = makeRound({ adminToken: "TOK" });
    const coord = ctx.add(makeSocket("coord")); await msg(ctx.ro, coord, { type: "identify", pid: "", token: "TOK" });
    const a = await join(ctx, "A", "1");
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" });
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 1 });
    ok((await ctx.storage.get("pos:A")) != null, "A has a stored fix before removal");
    await msg(ctx.ro, coord, { type: "removePlayer", token: "TOK", id: "A" });
    ok((await ctx.storage.get("sk:A")) == null && (await ctx.storage.get("pos:A")) == null, "removePlayer revokes the credential and purges the position");
    // a now-removed A cannot post (not on roster, and credential gone)
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 1 });
    ok((await ctx.storage.get("pos:A")) == null, "a removed player can no longer post GPS");
  }

  // ---- F1: group relay reaches verified members only; spoofer excluded ----
  {
    const ctx = makeRound();
    const a = await join(ctx, "A", "1"); const b = await join(ctx, "B", "1");
    await msg(ctx.ro, b.s, { type: "shareStart", id: "B" });
    const spoof = ctx.add(makeSocket("spoof")); await msg(ctx.ro, spoof, { type: "identify", pid: "A" }); // claim A w/o key
    a.s._clear(); spoof._clear();
    await msg(ctx.ro, b.s, { type: "pos", id: "B", lat: 43.2, lng: -88.2, hole: 7, gen: 1 });
    ok(received(a.s, "pos", "B"), "a verified same-group member receives precise GPS");
    ok(!received(spoof, "pos", "B"), "an unverified claimant does not receive precise GPS");
  }

  // ---- R2-F3: a revoked recipient stops RECEIVING precise GPS immediately, even while passive ----
  {
    const ctx = makeRound();
    const a = await join(ctx, "A", "1"); const b = await join(ctx, "B", "1");
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" });
    // B receives A's position while B's credential is valid
    b.s._clear();
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43.3, lng: -88.3, hole: 3, gen: 1 });
    ok(received(b.s, "pos", "A"), "R2-F3: a valid same-group recipient receives precise GPS");
    // revoke B's credential (rotate the stored sk) — B sends NOTHING further and stays connected
    await ctx.storage.put("sk:B", "rotated-" + (await ctx.storage.get("sk:B")));
    b.s._clear();
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43.4, lng: -88.4, hole: 4, gen: 1 });
    ok(!received(b.s, "pos", "A"), "R2-F3: after revocation a passive recipient receives NO further precise GPS");
    // a still-valid member (A itself is the sender; add C to confirm others still receive)
    const c = await join(ctx, "C", "1"); c.s._clear();
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43.5, lng: -88.5, hole: 5, gen: 1 });
    ok(received(c.s, "pos", "A"), "R2-F3: other valid group members keep receiving precise GPS");
  }

  // ---- A2e-4: credential-read overhead at a FULL FIELD (144 golfers / 36 groups of 4) ----
  // Every mutating relay re-reads each recipient's live credential (R2-F3). Prove that cost stays bounded
  // when a full field is connected and every golfer is actively sharing precise GPS to their group.
  {
    const ctx = makeRound();
    const GROUPS = 36, PER = 4; const ids: string[] = []; const sock = new Map<string, any>();
    for (let g = 1; g <= GROUPS; g++) for (let k = 0; k < PER; k++) { const id = `P${g}_${k}`; ids.push(id); const j = await join(ctx, id, String(g)); sock.set(id, j.s); await msg(ctx.ro, j.s, { type: "shareStart", id }); }
    ok(ids.length === 144, "A2e-4: a full field of 144 golfers is connected and sharing");
    for (const s of sock.values()) s._clear();
    // one sender per group broadcasts a fix; time the whole sweep (36 relays, 3 live-credential reads each)
    const senders = ids.filter((id) => id.endsWith("_0"));
    const t0 = Date.now();
    for (const id of senders) { const g = id.slice(1, id.indexOf("_")); await msg(ctx.ro, sock.get(id), { type: "pos", id, lat: 43 + Number(g) / 1000, lng: -88, hole: 1, gen: 1 }); }
    const elapsed = Date.now() - t0;
    // a group-mate of group 1's sender received the fix (relay still correct at full field)
    ok(received(sock.get("P1_1"), "pos", "P1_0"), "A2e-4: precise GPS still relays correctly at full field");
    ok(elapsed < 8000, `A2e-4: a full-field GPS sweep (36 relays w/ live credential re-reads) stays bounded (${elapsed}ms)`);
    console.log(`  [perf] full-field GPS sweep: 36 relays across 144 connected golfers in ${elapsed}ms (${(elapsed / 36).toFixed(1)}ms/relay)`);
  }

  // ---- F2: sharing generation (accept/reject, withdrawal, legacy bypass, re-enable) ----
  {
    const ctx = makeRound();
    const a = await join(ctx, "A", "1");
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" });
    ok(a.s._sent.find((m: any) => m.type === "shareAck")?.gen === 1, "shareStart issues generation 1");
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 99 });
    ok((await ctx.storage.get("pos:A")) == null, "a wrong-generation fix is rejected");
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 1 });
    ok((await ctx.storage.get("pos:A")) != null, "a current-generation fix is accepted");
    await msg(ctx.ro, a.s, { type: "posClear", id: "A" });
    ok((await ctx.storage.get("share:A"))?.on === false, "withdrawal persists sharing OFF");
    ctx.ro.clearedAt = {}; // simulate the 5s guard elapsed / storage restart
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 1 });
    ok((await ctx.storage.get("pos:A")) == null, "a delayed fix after withdrawal cannot restore (generation)");
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88 }); // legacy, no gen
    ok((await ctx.storage.get("pos:A")) == null, "a legacy (no-gen) fix cannot bypass a withdrawal");
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" });
    ok(a.s._sent.filter((m: any) => m.type === "shareAck").pop()?.gen === 2, "re-enable bumps the generation");
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 5, lng: 5, gen: 1 });
    ok((await ctx.storage.get("pos:A")) == null, "an old-generation fix is rejected after re-enable");
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 2 });
    ok((await ctx.storage.get("pos:A")) != null, "a new-generation fix is accepted");
  }

  // ---- F3: casual privacy — only real verified players receive; spectators excluded ----
  {
    const ctx = makeRound({ outing: false });
    const a = await join(ctx, "A"); const b = await join(ctx, "B");
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" });
    const spec = ctx.add(makeSocket("spec")); await msg(ctx.ro, spec, { type: "identify", pid: "ghost" });
    b.s._clear(); spec._clear();
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 1 });
    ok(received(b.s, "pos", "A"), "casual: a real verified player receives the position");
    ok(!received(spec, "pos", "A"), "casual: a spectator does not receive precise GPS");
  }

  // ---- F2: round completion (coordinator) is authoritative + terminal ----
  {
    const ctx = makeRound({ adminToken: "TOK" });
    const coord = ctx.add(makeSocket("coord")); await msg(ctx.ro, coord, { type: "identify", pid: "", token: "TOK" });
    const a = await join(ctx, "A", "1");
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" }); await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 1 });
    await msg(ctx.ro, a.s, { type: "endPositions" }); // non-coordinator
    ok((await ctx.storage.get("pos:A")) != null, "a non-coordinator cannot clear the board");
    await msg(ctx.ro, coord, { type: "endPositions" });
    ok((await ctx.storage.get("pos:A")) == null, "round completion (coordinator) purges fixes");
    ok((await ctx.storage.get("posEnded")) === true, "round completion marks the event ended");
    // authoritative completion: sharing cannot be reactivated afterwards
    a.s._clear();
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" });
    ok(!a.s._sent.some((m: any) => m.type === "shareAck"), "shareStart is refused after the coordinator ends the event");
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 2 });
    ok((await ctx.storage.get("pos:A")) == null, "GPS cannot be reactivated after authoritative completion");
    // the pos handler itself rejects every fix after completion — including a LEGACY message with no
    // generation, and a player CREDENTIALED after completion
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88 }); // legacy (no gen)
    ok((await ctx.storage.get("pos:A")) == null, "a legacy (no-generation) fix is rejected after completion");
    const late = await join(ctx, "LATE", "1"); // addPlayer still mints a credential
    ok(late.sk, "a player can still be credentialed after completion");
    await msg(ctx.ro, late.s, { type: "pos", id: "LATE", lat: 43, lng: -88, gen: 1 });
    ok((await ctx.storage.get("pos:LATE")) == null, "a newly-credentialed player cannot post after completion");
  }

  // ---- F2: a golfer's personal withdrawal is NOT terminal (can re-share while event is live) ----
  {
    const ctx = makeRound();
    const a = await join(ctx, "A", "1");
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" });
    await msg(ctx.ro, a.s, { type: "posClear", id: "A", gen: 1 });
    ok(a.s._sent.some((m: any) => m.type === "clearAck" && m.id === "A"), "withdrawal is acknowledged (clearAck)");
    a.s._clear();
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" });
    ok(a.s._sent.find((m: any) => m.type === "shareAck")?.gen === 2, "a golfer who personally withdrew can re-share (new generation)");
  }

  // ---- F2: rapid stop/start — a stale withdrawal cannot turn off a newer share ----
  {
    const ctx = makeRound();
    const a = await join(ctx, "A", "1");
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" }); // gen 1
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" }); // gen 2 (rapid re-enable)
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 2 });
    ok((await ctx.storage.get("pos:A")) != null, "a fix on the current generation is stored");
    await msg(ctx.ro, a.s, { type: "posClear", id: "A", gen: 1 }); // stale withdrawal referencing gen 1
    ok((await ctx.storage.get("share:A"))?.on === true, "a stale (older-generation) withdrawal does not turn off a newer share");
    // a current-generation withdrawal still clears
    await msg(ctx.ro, a.s, { type: "posClear", id: "A", gen: 2 });
    ok((await ctx.storage.get("share:A"))?.on === false, "a current-generation withdrawal clears");
    // a withdrawal with no generation always wins (reconnect-delivered)
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" }); // gen 3
    await msg(ctx.ro, a.s, { type: "posClear", id: "A" });
    ok((await ctx.storage.get("share:A"))?.on === false, "a no-generation withdrawal always clears (privacy-first)");
  }

  // ---- F1: revocation takes effect on an ALREADY-OPEN verified socket ----
  {
    const ctx = makeRound({ adminToken: "TOK" });
    const coord = ctx.add(makeSocket("coord")); await msg(ctx.ro, coord, { type: "identify", pid: "", token: "TOK" });
    const a = await join(ctx, "A", "1");
    ok(a.s._att()?.verified === true, "player verified on an open socket");
    await msg(ctx.ro, coord, { type: "removePlayer", token: "TOK", id: "A" });
    ok(a.s._att()?.verified === false, "removePlayer clears the verified flag on the already-open socket");
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" });
    await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 1 });
    ok((await ctx.storage.get("pos:A")) == null, "the revoked open socket can no longer share GPS");
  }

  // ---- F2: alarm stale sweep (fresh round) ----
  {
    const ctx = makeRound();
    const a = await join(ctx, "A", "1");
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" }); await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 1 });
    const p = await ctx.storage.get("pos:A"); p.ts = Date.now() - 200000; await ctx.storage.put("pos:A", p);
    await ctx.ro.alarm();
    ok((await ctx.storage.get("pos:A")) == null, "the alarm purges a fix past the stale window");
  }

  // ---- F2 cleanup — disconnect drops the stored fix when no other device remains ----
  {
    const ctx = makeRound();
    const a = await join(ctx, "A", "1");
    await msg(ctx.ro, a.s, { type: "shareStart", id: "A" }); await msg(ctx.ro, a.s, { type: "pos", id: "A", lat: 43, lng: -88, gen: 1 });
    ok((await ctx.storage.get("pos:A")) != null, "fix stored while connected");
    await ctx.ro.webSocketClose(a.s);
    ok((await ctx.storage.get("pos:A")) == null, "disconnect removes the stored fix when no other device is connected");
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}
run();
