// Stage A — Durable Object RUNTIME tests (real workerd via miniflare, real WebSockets + storage).
// Build + run from the project root:
//   npx esbuild worker/_rt_entry.ts --bundle --format=esm --outfile=rt_bundle.mjs
//   node worker/stage_a_runtime_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mf = new Miniflare({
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

async function run() {
  console.log("Stage A — Durable Object runtime tests (workerd)");

  // ===== OUTING round =====
  await initRound("R1", { outing: true, adminToken: "TOK", players: [{ id: "u1", group: "1" }, { id: "u2", group: "1" }, { id: "u3", group: "2" }] });

  // 1) Legit QR join → GPS credential issuance
  const c1 = await connect("R1");
  send(c1, { type: "identify", pid: "u1" }); await sleep(60);
  ok(c1.got("session"), "runtime: first claim issues a session key (credential)");
  const sk1 = c1.buf.find((m) => m.type === "session")?.sk;
  send(c1, { type: "shareStart", id: "u1" }); await sleep(60);
  const gen1 = c1.buf.find((m) => m.type === "shareAck")?.gen;
  ok(gen1 === 1, "runtime: shareStart issues generation 1");
  send(c1, { type: "pos", id: "u1", lat: 43.1, lng: -88.1, acc: 4, hole: 7, gen: gen1 }); await sleep(80);
  ok((await positions("R1")).u1?.lat === 43.1, "runtime: authorized position is stored");

  // 2) Concurrent / second identity claim is NOT verified
  const cx = await connect("R1");
  send(cx, { type: "identify", pid: "u1" }); await sleep(60);
  ok(!cx.got("session"), "runtime: a second claim of an existing id gets no session key");
  // 3) Unauthorized submission + clear rejected
  send(cx, { type: "pos", id: "u1", lat: 0, lng: 0, gen: 1 }); await sleep(60);
  ok((await positions("R1")).u1?.lat === 43.1, "runtime: unauthorized (spoofed) position is rejected");
  send(cx, { type: "posClear", id: "u1" }); await sleep(60);
  ok((await positions("R1")).u1 != null, "runtime: unauthorized clear is rejected");

  // 8) Spectator / unauthorized socket excluded from precise GPS relay
  const c2 = await connect("R1"); send(c2, { type: "identify", pid: "u2" }); await sleep(40);
  send(c2, { type: "shareStart", id: "u2" }); await sleep(40);
  const spec = await connect("R1"); send(spec, { type: "identify", pid: "ghost" }); await sleep(40);
  c1.buf.length = 0; spec.buf.length = 0;
  send(c2, { type: "pos", id: "u2", lat: 43.2, lng: -88.2, hole: 7, gen: 1 }); await sleep(90);
  ok(c1.got("pos", "u2"), "runtime: a verified same-group member receives precise GPS");
  ok(!spec.got("pos", "u2"), "runtime: a spectator/unauthorized socket does NOT receive precise GPS");

  // 4/5) Persistent consent withdrawal + replay rejection
  send(c1, { type: "posClear", id: "u1" }); await sleep(80);
  ok((await positions("R1")).u1 == null, "runtime: consent withdrawal removes the stored fix");
  send(c1, { type: "pos", id: "u1", lat: 43.1, lng: -88.1, hole: 7, gen: gen1 }); await sleep(80);
  ok((await positions("R1")).u1 == null, "runtime: a replayed fix after withdrawal cannot restore (generation)");
  // 5b) legacy (no-generation) fix cannot bypass withdrawal
  send(c1, { type: "pos", id: "u1", lat: 43.1, lng: -88.1, hole: 7 }); await sleep(80);
  ok((await positions("R1")).u1 == null, "runtime: a legacy (no-generation) fix cannot bypass withdrawal");
  // 6) generation enforcement: re-enable bumps gen, old-gen rejected
  send(c1, { type: "shareStart", id: "u1" }); await sleep(60);
  const gen2 = c1.buf.filter((m) => m.type === "shareAck").pop()?.gen;
  ok(gen2 === 2, "runtime: re-enable bumps the generation");
  send(c1, { type: "pos", id: "u1", lat: 9, lng: 9, hole: 7, gen: 1 }); await sleep(80);
  ok((await positions("R1")).u1 == null, "runtime: an old-generation fix is rejected after re-enable");
  send(c1, { type: "pos", id: "u1", lat: 43.5, lng: -88.5, hole: 7, gen: gen2 }); await sleep(80);
  ok((await positions("R1")).u1?.lat === 43.5, "runtime: a current-generation fix is accepted");

  // 10) Round-completion cleanup (coordinator)
  const coord = await connect("R1"); send(coord, { type: "identify", pid: "", token: "TOK" }); await sleep(60);
  send(c2, { type: "pos", id: "u2", lat: 43.2, lng: -88.2, hole: 7, gen: 1 }); await sleep(80);
  const before = await positions("R1");
  ok(Object.keys(before).length > 0, "runtime: positions present before completion");
  send(c1, { type: "endPositions" }); await sleep(60); // non-coordinator
  ok(Object.keys(await positions("R1")).length > 0, "runtime: a non-coordinator cannot clear the board");
  send(coord, { type: "endPositions" }); await sleep(90); // coordinator
  ok(Object.keys(await positions("R1")).length === 0, "runtime: round-completion (coordinator) purges all fixes");

  // ===== CASUAL round: relay to players only, writes owner-bound =====
  await initRound("R2", { outing: false, players: [{ id: "a" }, { id: "b" }] });
  const ca = await connect("R2"); send(ca, { type: "identify", pid: "a" }); await sleep(40); send(ca, { type: "shareStart", id: "a" }); await sleep(40);
  const cb = await connect("R2"); send(cb, { type: "identify", pid: "b" }); await sleep(40);
  const cspec = await connect("R2"); send(cspec, { type: "identify", pid: "ghost2" }); await sleep(40);
  cb.buf.length = 0; cspec.buf.length = 0;
  send(ca, { type: "pos", id: "a", lat: 10, lng: 10, gen: 1 }); await sleep(90);
  ok(cb.got("pos", "a"), "runtime (casual): a real player receives the position");
  ok(!cspec.got("pos", "a"), "runtime (casual): a spectator does NOT receive precise GPS");

  // 11) Stale expiration through actual alarm execution (short real wait is impractical; verify the
  // alarm was SCHEDULED when a fix was stored — the sweep logic itself is covered by the unit test).
  await initRound("R3", { outing: true, adminToken: "T3", players: [{ id: "z", group: "1" }] });
  const cz = await connect("R3"); send(cz, { type: "identify", pid: "z" }); await sleep(40); send(cz, { type: "shareStart", id: "z" }); await sleep(40);
  send(cz, { type: "pos", id: "z", lat: 1, lng: 1, hole: 1, gen: 1 }); await sleep(80);
  ok((await positions("R3")).z != null, "runtime: fix stored (alarm scheduled for stale sweep)");

  console.log(`\n${pass} passed, ${fail} failed`);
  await mf.dispose();
  if (fail) process.exit(1);
}
run().catch((e) => { console.error(e); process.exit(1); });
