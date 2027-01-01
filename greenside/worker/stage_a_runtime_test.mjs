// Stage A — Durable Object RUNTIME tests (real workerd via miniflare, real WebSockets + storage).
// Build + run from the project root:
//   npx esbuild worker/_rt_entry.ts --bundle --format=esm --outfile=rt_bundle.mjs
//   node worker/stage_a_runtime_test.mjs
// Identity model: a GPS credential is minted only at player creation (addPlayer, for a NEW id) or by
// a coordinator-gated claim (for a seeded roster id, admin token required). identify only verifies.
import mfpkg from "miniflare";
import { settle as sleep, soon } from "./_settle.mjs";
const { Miniflare } = mfpkg;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
// [P9-INTEG] wait for a condition (up to 3 s) instead of a fixed 40-90 ms sleep: on a slower CI runner the shareAck /
// stored fix arrived after the fixed sleep (GitHub runs 50163438580 and 50363491381 failed these 4 checks; local runs pass).
const until = async (fn, ms = 3000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t > ms) return v; await sleep(25); } };

const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }),
  modules: true,
  scriptPath: process.cwd() + "/rt_bundle.mjs",
  compatibilityDate: "2026-05-21",
  durableObjects: { GOLF_ROUND: { className: "GolfRound", useSQLite: true } },
});
await mf.ready;

const base = "http://localhost";
const initRound = (code, cfg) => mf.dispatchFetch(`${base}/${code}/init`, { method: "POST", body: JSON.stringify(cfg) });
const positions = async (code) => ((await (await mf.dispatchFetch(`${base}/${code}/positions`)).json()).positions) || {};
async function connect(code) {
  const res = await mf.dispatchFetch(`${base}/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; ws.accept();
  const buf = [];
  ws.addEventListener("message", (e) => { try { buf.push(JSON.parse(e.data)); } catch { /* */ } });
  return { ws, buf, got: (type, id) => buf.some((m) => m.type === type && (id === undefined || m.id === id)) };
}
const send = (c, o) => c.ws.send(JSON.stringify(o));
// A real device self-joins: creates its own (new) player, which mints and returns the credential, then
// identifies with it. Mirrors the production QR/self-join path.
async function join(code, id, group) {
  const c = await connect(code);
  // Wait for the server's actual reply (a fixed 70 ms sleep flaked on slow CI runners: CI run 51030961407).
  send(c, { type: "addPlayer", id, name: id, hcp: 0, group });
  const sk = (await until(() => c.buf.find((m) => m.type === "session" && m.pid === id)))?.sk;
  if (sk) { const n0 = c.buf.length; send(c, { type: "identify", pid: id, sk }); await until(() => c.buf.length > n0, 1500); }
  c.buf.length = 0;
  return { ...c, sk };
}

async function run() {
  console.log("Stage A — Durable Object runtime tests (workerd)");

  // ===== OUTING round (self-join path) =====
  await initRound("R1", { outing: true, adminToken: "TOK", players: [] });

  // 1) Self-join mints a credential at creation; authorized position stored
  const c1 = await join("R1", "u1", "1");
  ok(!!c1.sk, "runtime: self-join mints a session key (credential) at creation");
  send(c1, { type: "shareStart", id: "u1" }); await sleep(60);
  const gen1 = c1.buf.find((m) => m.type === "shareAck")?.gen;
  ok(gen1 === 1, "runtime: shareStart issues generation 1");
  send(c1, { type: "pos", id: "u1", lat: 43.1, lng: -88.1, acc: 4, hole: 7, gen: gen1 }); await sleep(80);
  ok(await soon(async () => (await positions("R1")).u1?.lat === 43.1), "runtime: an authorized position is stored");

  // 2) identify alone never verifies; a spoof socket cannot post or clear
  const cx = await connect("R1");
  send(cx, { type: "identify", pid: "u1" }); await sleep(60);
  ok(!cx.got("session"), "runtime: identify alone never issues a credential");
  send(cx, { type: "pos", id: "u1", lat: 0, lng: 0, gen: 1 }); await sleep(60);
  ok((await positions("R1")).u1?.lat === 43.1, "runtime: an unauthorized (spoofed) position is rejected");
  send(cx, { type: "posClear", id: "u1" }); await sleep(60);
  ok((await positions("R1")).u1 != null, "runtime: an unauthorized clear is rejected");

  // 3) Out-of-range coordinates rejected
  send(c1, { type: "pos", id: "u1", lat: 999, lng: -88, gen: gen1 }); await sleep(60);
  ok((await positions("R1")).u1?.lat === 43.1, "runtime: an out-of-range coordinate is rejected");

  // 4) Group relay: verified same-group member receives; spectator excluded
  const c2 = await join("R1", "u2", "1");
  send(c2, { type: "shareStart", id: "u2" }); await sleep(40);
  const spec = await connect("R1"); send(spec, { type: "identify", pid: "ghost" }); await sleep(40);
  c1.buf.length = 0; spec.buf.length = 0;
  send(c2, { type: "pos", id: "u2", lat: 43.2, lng: -88.2, hole: 7, gen: 1 }); await sleep(90);
  ok(await soon(() => c1.got("pos", "u2")), "runtime: a verified same-group member receives precise GPS");
  ok(!spec.got("pos", "u2"), "runtime: a spectator/unauthorized socket does NOT receive precise GPS");

  // 5) Persistent consent withdrawal + replay/legacy rejection
  send(c1, { type: "posClear", id: "u1" }); await sleep(80);
  ok(await soon(async () => (await positions("R1")).u1 == null), "runtime: consent withdrawal removes the stored fix");
  send(c1, { type: "pos", id: "u1", lat: 43.1, lng: -88.1, hole: 7, gen: gen1 }); await sleep(80);
  ok((await positions("R1")).u1 == null, "runtime: a replayed fix after withdrawal cannot restore (generation)");
  send(c1, { type: "pos", id: "u1", lat: 43.1, lng: -88.1, hole: 7 }); await sleep(80);
  ok((await positions("R1")).u1 == null, "runtime: a legacy (no-generation) fix cannot bypass withdrawal");

  // 6) Generation enforcement on re-enable
  send(c1, { type: "shareStart", id: "u1" }); await sleep(60);
  const gen2 = c1.buf.filter((m) => m.type === "shareAck").pop()?.gen;
  ok(gen2 === 2, "runtime: re-enable bumps the generation");
  send(c1, { type: "pos", id: "u1", lat: 9, lng: 9, hole: 7, gen: 1 }); await sleep(80);
  ok((await positions("R1")).u1 == null, "runtime: an old-generation fix is rejected after re-enable");
  send(c1, { type: "pos", id: "u1", lat: 43.5, lng: -88.5, hole: 7, gen: gen2 }); await sleep(80);
  ok(await soon(async () => (await positions("R1")).u1?.lat === 43.5), "runtime: a current-generation fix is accepted");

  // 7) Staff revocation: coordinator removePlayer purges the credential + position; device locked out
  const coord = await connect("R1"); send(coord, { type: "identify", pid: "", token: "TOK" }); await sleep(60);
  send(coord, { type: "removePlayer", token: "TOK", id: "u1" }); await sleep(90);
  ok(await soon(async () => (await positions("R1")).u1 == null), "runtime: removePlayer purges the removed player's position");
  send(c1, { type: "pos", id: "u1", lat: 43.5, lng: -88.5, hole: 7, gen: gen2 }); await sleep(80);
  ok((await positions("R1")).u1 == null, "runtime: a removed player can no longer post GPS (credential revoked)");

  // 8) Round-completion cleanup (coordinator-only)
  send(c2, { type: "pos", id: "u2", lat: 43.2, lng: -88.2, hole: 7, gen: 1 }); await sleep(80);
  ok(await soon(async () => Object.keys(await positions("R1")).length > 0), "runtime: positions present before completion");
  send(c2, { type: "endPositions" }); await sleep(60);
  ok(Object.keys(await positions("R1")).length > 0, "runtime: a non-coordinator cannot clear the board");
  send(coord, { type: "endPositions" }); await sleep(90);
  ok(await soon(async () => Object.keys(await positions("R1")).length === 0), "runtime: round-completion (coordinator) purges all fixes");
  // authoritative completion: sharing cannot be reactivated after the coordinator ends the event
  c2.buf.length = 0;
  send(c2, { type: "shareStart", id: "u2" }); await sleep(60);
  ok(!c2.got("shareAck"), "runtime: shareStart is refused after authoritative completion");
  send(c2, { type: "pos", id: "u2", lat: 43.2, lng: -88.2, gen: 1 }); await sleep(60);
  ok((await positions("R1")).u2 == null, "runtime: GPS cannot be reactivated after the event is ended");

  // 8b) Consent withdrawal is acknowledged (clearAck) after durable deletion
  await initRound("R6", { outing: true, adminToken: "T6", players: [] });
  const cw = await join("R6", "w", "1");
  send(cw, { type: "shareStart", id: "w" }); await until(() => cw.got("shareAck"));
  const wgen = cw.buf.find((m) => m.type === "shareAck")?.gen;
  send(cw, { type: "pos", id: "w", lat: 43, lng: -88, gen: wgen });
  ok(await until(async () => (await positions("R6")).w != null), "runtime: fix stored before withdrawal");
  cw.buf.length = 0;
  send(cw, { type: "posClear", id: "w", gen: wgen });
  ok(await until(() => cw.got("clearAck", "w")), "runtime: withdrawal is acknowledged (clearAck) after durable deletion");
  ok((await positions("R6")).w == null, "runtime: the stored fix is deleted on withdrawal");

  // ===== SEEDED creator + first-claim attack =====
  await initRound("R4", { outing: true, adminToken: "T4", players: [{ id: "p1", name: "You", group: "1" }] });
  // the creator holds the admin token and claims its seeded identity
  const creator = await connect("R4");
  send(creator, { type: "identify", pid: "p1", token: "T4" }); await until(() => creator.got("state"));
  send(creator, { type: "claim", id: "p1", token: "T4" }); await until(() => creator.buf.some((m) => m.type === "session" && m.pid === "p1"));
  const pk = creator.buf.find((m) => m.type === "session" && m.pid === "p1")?.sk;
  ok(!!pk, "runtime: the token-holding creator can claim its seeded roster identity");
  send(creator, { type: "identify", pid: "p1", token: "T4", sk: pk }); await sleep(40);
  send(creator, { type: "shareStart", id: "p1" }); await until(() => creator.got("shareAck"));
  send(creator, { type: "pos", id: "p1", lat: 44, lng: -89, hole: 1, gen: 1 });
  ok(await until(async () => (await positions("R4")).p1?.lat === 44), "runtime: the creator can share GPS after a legitimate claim");
  // first-claim ATTACK: a tokenless socket cannot claim the seeded id
  await initRound("R5", { outing: true, adminToken: "T5", players: [{ id: "p1", name: "You", group: "1" }] });
  const atk = await connect("R5");
  send(atk, { type: "identify", pid: "p1" }); await sleep(40);
  ok(!atk.got("session"), "runtime: a tokenless first-claim on a seeded roster id gets no credential");
  send(atk, { type: "claim", id: "p1" }); await sleep(40);
  send(atk, { type: "claim", id: "p1", token: "WRONG" }); await sleep(40);
  ok(!atk.got("session"), "runtime: a tokenless/wrong-token claim is rejected (attack stays closed)");
  send(atk, { type: "shareStart", id: "p1" }); await sleep(40);
  send(atk, { type: "pos", id: "p1", lat: 1, lng: 1, gen: 1 }); await sleep(60);
  ok((await positions("R5")).p1 == null, "runtime: the attacker cannot post GPS for the seeded id (fails closed)");

  // ===== CASUAL round: relay to real players only =====
  await initRound("R2", { outing: false, adminToken: "T2", players: [] });
  const ca = await join("R2", "a"); send(ca, { type: "shareStart", id: "a" }); await until(() => ca.got("shareAck"));
  const cb = await join("R2", "b");
  const cspec = await connect("R2"); send(cspec, { type: "identify", pid: "ghost2" }); await sleep(40);
  cb.buf.length = 0; cspec.buf.length = 0;
  send(ca, { type: "pos", id: "a", lat: 10, lng: 10, gen: 1 });
  ok(await until(() => cb.got("pos", "a")), "runtime (casual): a real verified player receives the position");
  ok(!cspec.got("pos", "a"), "runtime (casual): a spectator does NOT receive precise GPS");

  // ===== Alarm scheduled when a fix is stored =====
  await initRound("R3", { outing: true, adminToken: "T3", players: [] });
  const cz = await join("R3", "z", "1"); send(cz, { type: "shareStart", id: "z" }); await until(() => cz.got("shareAck"));
  send(cz, { type: "pos", id: "z", lat: 1, lng: 1, hole: 1, gen: 1 });
  ok(await until(async () => (await positions("R3")).z != null), "runtime: fix stored (alarm scheduled for stale sweep)");

  console.log(`\n${pass} passed, ${fail} failed`);
  await mf.dispose();
  if (fail) process.exit(1);
}
run().catch((e) => { console.error(e); process.exit(1); });
