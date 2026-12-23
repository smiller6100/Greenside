// STORE — the bounded-write layer against the REAL GolfRound DO, across REAL restarts (miniflare with on-disk
// persistence; each phase disposes the runtime and starts a new one on the same files).
//  A. Old-format round trip: a round written by the pre-STORE build (fixture captured from aff8c17: monolithic
//     `state` + `appliedOps`, `cmv:<n>` shards, `sconf`) is read unchanged, old opIds replay as dup acks, a stale
//     op on an old cell still conflicts (revisions never forgotten), new ops continue the revision sequence, the
//     ledger is migrated lazily, and a "Use theirs" on an OLD conflict still resolves it.
//  B. Acknowledged ops survive a restart with the journal not yet checkpointed; dedup and revisions intact;
//     a reconnecting delta client receives a snapshot equal to the server state; a forced checkpoint folds the
//     journal back into `state` (the old layout).
//  C. Crash injection on the real DO: writes stop before an op's atomic put -> no ack, nothing persisted, the
//     client's retry applies exactly once after restart. Writes stop while a
//     checkpoint is in flight -> the journal still replays; stale ring slots are ignored.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/store_round_test.mjs
import mfpkg from "miniflare";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const dir = mkdtempSync(join(tmpdir(), "store-round-"));
const boot = async () => { const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1", STORE_JOURNAL: "on" }, durableObjectsPersist: dir,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } }); await mf.ready; return mf; };
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _t: t.slice(0, 200) }; } };
const fx = JSON.parse(readFileSync(new URL("./fixtures/store_old_round_snapshot.json", import.meta.url)));
let mf = await boot();
const store = async (code, body) => { const ns = await mf.getDurableObjectNamespace("GOLF_ROUND"); return J(await ns.get(ns.idFromName(code)).fetch("https://do/__store", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })); };
const restart = async () => { await mf.dispose(); mf = await boot(); };
async function connect(code, q = "") {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect${q}`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  await sleep(30);
  return { inbox, send: (o) => ws.send(JSON.stringify(o)), close: () => { try { ws.close(); } catch { /* */ } },
    waitFor: async (pred, ms = 1500, from = 0) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const h = inbox.slice(from).find(pred); if (h) return h; await sleep(10); } return null; } };
}
const roundState = async (code) => J(await mf.dispatchFetch(`${base}/api/round/${code}`));
let n = 0; const op = (o) => ({ opId: "new_" + (++n) + "_" + Math.random().toString(36).slice(2, 8), scorer: "devC", seq: 1, basis: 0, ...o });
const send = async (c, o) => { const from = c.inbox.length; c.send({ type: "op", op: o }); return c.waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === o.opId, 1500, from); };

console.log("STORE — real DO, real restarts");
// ---- A. old-format round trip ----------------------------------------------------------------------------
const code = (await J(await mf.dispatchFetch(`${base}/api/round`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Old Layout Round", players: fx.store.state.players }) }))).code;
{
  const seed = { ...fx.store, state: { ...fx.store.state, code }, sjc: null };
  const cur = await store(code, { dumpRaw: true });
  for (const k of Object.keys(cur.raw)) if (k.startsWith("sj:") || k.startsWith("ao:")) seed[k] = null;
  await store(code, { seedRaw: seed });
  const raw = await store(code, { rawKeys: true });
  ok(raw.keys.includes("appliedOps") && !raw.keys.includes("sjc") && !raw.keys.some((k) => k.startsWith("ao:") || k.startsWith("sj:")), "seeded: the physical layout is exactly the old build's (state + appliedOps + cmv shards + sconf)");
}
await restart();
{
  const st = await roundState(code);
  ok(JSON.stringify(st.scores) === JSON.stringify(fx.store.state.scores) && st.stats?.p1?.[1]?.putts === 2, "old round read unchanged after restart (all 28 scores, the stat, the legacy write)");
  const c = await connect(code);
  const old = fx.ops[3];
  const d = await send(c, old.op);
  ok(d && d.dup === true && d.rev === old.ack.rev, "an old opId replays as a dup ack with its original revision (old ledger read)");
  const confl = fx.ops[fx.ops.length - 1];
  const d2 = await send(c, confl.op);
  ok(d2 && d2.type === "opConflict" && d2.server.rev === confl.ack.server.rev, "an old CONFLICT outcome replays as the same conflict");
  const stale = await send(c, op({ kind: "score", player: "p1", hole: 2, value: 9, scorer: "devZ", basis: 0 }));
  ok(stale && stale.type === "opConflict" && stale.server.value === fx.store.state.scores.p1["2"], "a stale op on an old cell conflicts: revisions from the old shards are kept");
  const legacyStale = await send(c, op({ kind: "score", player: "p3", hole: 10, value: 2, scorer: "devZ", basis: 0 }));
  ok(legacyStale && legacyStale.type === "opConflict", "a stale op on the OLD legacy-written cell conflicts too");
  const fresh = await send(c, op({ kind: "score", player: "p1", hole: 2, value: 6, basis: 1 }));
  ok(fresh && fresh.applied === true && fresh.rev === 2, "a fresh op continues the old cell's revision sequence (rev 2)");
  const raw = await store(code, { rawKeys: true });
  // STORE2: corrected. STORE deleted the old `appliedOps` map after copying it to per-op keys, so a pre-STORE build
  // taking the object over lost dedup (independent review P0). The map is now kept as the legacy mirror; new ops get
  // their own small `ao:` key.
  ok(raw.keys.includes("appliedOps") && raw.keys.filter((k) => k.startsWith("ao:")).length >= 3 && raw.keys.includes("sreg"), "the old ledger map is kept (legacy mirror) and new ops get per-op keys; the round is registered (sreg)");
  ok(raw.keys.some((k) => k.startsWith("sj:")) && raw.sizes[raw.keys.find((k) => k.startsWith("sj:"))] < 400, "the new op was journaled (a small record), not a full state rewrite");
  const before = await store(code, { dumpRaw: true, prefix: "sconf" });
  ok(before.raw.sconf?.["score:p2:1"], "the old unresolved conflict is still recorded");
  c.send({ type: "conflictAck", opId: confl.op.opId }); await sleep(150);
  const after = await store(code, { dumpRaw: true, prefix: "sconf" });
  ok(after.raw.sconf && !after.raw.sconf["score:p2:1"], "'Use theirs' on an OLD conflict resolves it (ledger lookup by opId after migration)");
  c.close();
}
// ---- B. restart with an un-checkpointed journal ----------------------------------------------------------
const acked = [];
{
  const c = await connect(code);
  for (let h = 11; h <= 18; h++) for (const p of ["p1", "p2"]) { const o = op({ kind: "score", player: p, hole: h, value: 4 + (h % 2) }); const a = await send(c, o); if (a?.applied) acked.push({ o, rev: a.rev }); }
  ok(acked.length === 16, "16 more ops acknowledged");
  const info = await store(code, { info: true });
  ok(info.info.journalRecords >= 16, `the journal holds the un-checkpointed writes (${info.info.journalRecords} records)`);
  c.close();
}
await restart();   // well inside the idle-checkpoint window: the journal is what carries these ops
{
  const st = await roundState(code);
  ok(acked.every(({ o }) => st.scores[o.player][o.hole] === o.value), "after restart every acknowledged op is in the state (journal replayed)");
  const c = await connect(code, "?caps=delta");
  const snap = await c.waitFor((m) => m.type === "state" && m.snap);
  ok(snap && JSON.stringify(snap.state.scores) === JSON.stringify(st.scores), "a reconnecting delta client's snapshot equals the server state");
  const dup = await send(c, acked[5].o);
  ok(dup && dup.dup === true && dup.rev === acked[5].rev, "after restart an acknowledged op replays as a dup ack (ledger durable)");
  const stale = await send(c, op({ kind: "score", player: acked[5].o.player, hole: acked[5].o.hole, value: 9, scorer: "devZ", basis: 0 }));
  ok(stale && stale.type === "opConflict", "after restart a stale op still conflicts");
  await store(code, { checkpoint: true });
  const raw = await store(code, { rawKeys: true });
  ok((await store(code, { info: true })).info.journalRecords === 0 && raw.keys.includes("sjc"), "a checkpoint folds the journal into `state` (old layout + marker)");
  const plain = await store(code, { dumpRaw: true, prefix: "state" });
  ok(acked.every(({ o }) => plain.raw.state.scores[o.player][o.hole] === o.value), "the checkpointed `state` alone (what an old build would read) holds every acknowledged op");
  c.close();
}
// ---- C. crash injection on the real DO ----------------------------------------------------------------------
{
  const c = await connect(code);
  await store(code, { crashAfter: 0 });                 // the next underlying write throws (process death)
  const o = op({ kind: "score", player: "p3", hole: 12, value: 5 });
  const a = await send(c, o);
  ok(!a || a.applied !== true, "crash before the atomic put: no ack is sent");
  c.close();
  await restart();
  const st = await roundState(code);
  ok(st.scores.p3?.["12"] === undefined, "crash before the put: nothing was persisted");
  const c2 = await connect(code);
  const r = await send(c2, o);
  ok(r && r.applied === true && r.rev === 1, "the client's retry of the same op applies exactly once after restart");
  const r2 = await send(c2, o);
  ok(r2 && r2.dup === true, "and a second retry is a dup ack");
  // crash DURING a checkpoint (its single atomic put fails): the journal still carries every write
  for (let h = 13; h <= 15; h++) await send(c2, op({ kind: "score", player: "p3", hole: h, value: 4 }));
  await store(code, { crashAfter: 0 });
  let threw = false; try { await store(code, { checkpoint: true }); } catch { threw = true; }
  c2.close();
  await restart();
  const st2 = await roundState(code);
  ok(threw, "the checkpoint's put failed (writes stopped)");
  ok([12, 13, 14, 15].every((h) => st2.scores.p3[String(h)] != null), "crash during a checkpoint: nothing lost (journal replayed after restart)");
  // a completed checkpoint leaves stale ring slots behind: they are ignored, never re-applied
  await store(code, { checkpoint: true });
  const c3 = await connect(code);
  const fix = await send(c3, op({ kind: "score", player: "p3", hole: 13, value: 7, basis: 1 }));
  c3.close();
  await restart();
  const raw = await store(code, { dumpRaw: true });
  const sjc = Number(raw.raw.sjc) || 0;
  const staleSlots = Object.entries(raw.raw).filter(([k, v]) => k.startsWith("sj:") && v.s <= sjc).length;
  const st3 = await roundState(code);
  ok(fix?.applied && st3.scores.p3["13"] === 7 && staleSlots > 0, `stale ring slots (${staleSlots}, seq <= sjc ${sjc}) are ignored on load: the newer value stands`);
}
await mf.dispose();
rmSync(dir, { recursive: true, force: true });
console.log(`STORE real DO: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
