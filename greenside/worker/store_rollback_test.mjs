// STORE2 — upgrade -> downgrade -> re-upgrade against the SAME persisted Durable Object storage, with the ACTUAL
// pre-STORE production implementation (worker/fixtures/prestore_0866fa9, bundled as prestore_bundle.mjs) and the
// current build (worker_bundle.mjs). Each phase disposes the runtime and boots one of the two builds on the same
// miniflare persistence directory, as a deploy or rollback would.
//  A. The independent reviewer's 5-step scenario, literally (rollback WITHOUT the drain): pre-STORE checkpoint 4,
//     new build journals 5 (rev 2), old build takes over and writes 6 at rev 3, re-promotion -> 6 / rev 3, never 5;
//     the refused record is quarantined, scoring continues.
//  B. The runbook path: journal on -> legacy mode deployed -> admin drain (fold + verify + deregister) -> status says
//     safe -> old build: every acknowledged score visible with matching revision metadata, dropped-ack retries dedup,
//     unresolved conflicts replay and resolve ("Use theirs"), old build keeps scoring -> re-upgrade: everything kept.
//  C. Dormant round: a journal left by an object nobody touches again is folded by the object's own alarm (state +
//     legacy ledger mirror); the old build can then take over even without a drain.
//  D. Kill after each write on the real DO: during the idle checkpoint (journal mode) and during the legacy fold.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   npx esbuild worker/fixtures/prestore_0866fa9/worker/index.ts --bundle --format=esm --outfile=prestore_bundle.mjs
//   node worker/store_rollback_test.mjs
import mfpkg from "miniflare";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; if (process.env.VERBOSE) console.log("  ok  ", m); } else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const NEW = process.cwd() + "/worker_bundle.mjs", OLD = process.cwd() + "/prestore_bundle.mjs";
if (!existsSync(OLD)) { console.log("missing prestore_bundle.mjs (see header)"); console.log("STORE2 rollback: 0 passed, 1 failed"); process.exit(1); }
const dir = mkdtempSync(join(tmpdir(), "store-rollback-"));
let mf = null, build = "";
async function boot(which, env = {}) {
  if (mf) await mf.dispose();
  build = which;
  mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: which === "old" ? OLD : NEW, compatibilityDate: "2026-05-21",
    bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1", ...env }, durableObjectsPersist: dir,
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
  await mf.ready;
}
const JOURNAL = (idle = 60000) => ({ STORE_JOURNAL: "on", STORE_IDLE_MS: String(idle) });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _t: t.slice(0, 200) }; } };
const store = async (code, body) => { if (build !== "new") throw new Error("raw store route is a new-build test seam"); const ns = await mf.getDurableObjectNamespace("GOLF_ROUND"); return J(await ns.get(ns.idFromName(code)).fetch("https://do/__store", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })); };
const admin = async (path, body) => J(await mf.dispatchFetch(base + path, body ? { method: "POST", headers: { "x-admin-key": "k", "content-type": "application/json" }, body: JSON.stringify(body) } : { headers: { "x-admin-key": "k" } }));
const roundState = async (code) => J(await mf.dispatchFetch(`${base}/api/round/${code}`));
const newRound = async (name) => (await J(await mf.dispatchFetch(`${base}/api/round`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, players: [1, 2, 3, 4].map((i) => ({ id: "p" + i, name: "Player " + i })) }) }))).code;
async function connect(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  await sleep(40);
  return { inbox, send: (o) => ws.send(JSON.stringify(o)), close: () => { try { ws.close(); } catch { /* */ } },
    waitFor: async (pred, ms = 2000, from = 0) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const h = inbox.slice(from).find(pred); if (h) return h; await sleep(10); } return null; } };
}
let n = 0;
const op = (o) => ({ opId: "op_" + (++n) + "_" + Math.random().toString(36).slice(2, 7), scorer: "devA", seq: n, basis: 0, kind: "score", ...o });
const send = async (c, o) => { const from = c.inbox.length; c.send({ type: "op", op: o }); return c.waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === o.opId, 2000, from); };
// Non-mutating probe of a cell's AUTHORITATIVE revision (the cmv shard): a basis-0 op from another device with the
// current value loses and reports {value, rev}; equal values record no unresolved conflict.
const probe = async (c, player, hole, value) => send(c, op({ player, hole, value, scorer: "probe", basis: 0, seq: 1 }));
// A tiny client "ledger" of acknowledged writes: cell -> {value, rev}
const acked = new Map();
const keep = (code, o, a) => { if (a && a.type === "opAck" && a.applied) acked.set(`${code}|${o.player}|${o.hole}`, { value: o.value, rev: a.rev }); };
async function verifyAll(code, label) {
  const st = await roundState(code); const c = await connect(code);
  let bad = 0, cnt = 0; const misses = [];
  for (const [k, v] of acked) {
    const [cd, p, h] = k.split("|"); if (cd !== code) continue; cnt++;
    const val = st.scores?.[p]?.[h]; const mirror = st.cellMeta?.[`score:${p}:${h}`]?.rev;
    const pr = await probe(c, p, Number(h), v.value);
    if (val !== v.value || (mirror != null && mirror !== v.rev) || !pr || pr.type !== "opConflict" || pr.server.rev !== v.rev || pr.server.value !== v.value) { bad++; misses.push(`${p}h${h}: want ${v.value}/r${v.rev} got ${val}/mirror ${mirror}/shard ${pr?.server?.rev}`); }
  }
  c.close();
  ok(bad === 0 && cnt > 0, `${label}: all ${cnt} acknowledged scores present with matching revision metadata (value, state mirror, authoritative shard) ${misses.slice(0, 3).join("; ")}`);
}

console.log("STORE2 — real old build vs new build on the same storage");

// ===== A. the literal 5-step scenario (rollback WITHOUT the drain) ===================================================
await boot("old");
const A = await newRound("Scenario A");
{ const c = await connect(A); const a = await send(c, op({ player: "p1", hole: 1, value: 4 })); ok(a?.applied && a.rev === 1, "A1 old build: score 4 at rev 1 (pre-STORE checkpoint)"); c.close(); }
await boot("new", JOURNAL());
{
  const c = await connect(A); await sleep(150);
  ok((await store(A, { info: true })).info.mode === "journal", "A2 new build (journal on): the round registered and uses the journal layout");
  const a = await send(c, op({ player: "p1", hole: 1, value: 5, basis: 1 }));
  ok(a?.applied && a.rev === 2, "A2 new build accepts 5 at rev 2");
  const raw = await store(A, { dumpRaw: true });
  ok(raw.raw.state.scores.p1["1"] === 4 && Object.keys(raw.raw).some((k) => k.startsWith("sj:")), "A2 5 is in the journal; the checkpoint still holds 4 (no idle checkpoint yet)");
  c.close();
}
await boot("old");   // premature rollback: no legacy deployment, no drain
{
  const c = await connect(A);
  const st = await roundState(A);
  ok(st.scores.p1["1"] === 4, "A3 premature rollback: the old build reads the old checkpoint (4) — what the drain exists to prevent");
  const a = await send(c, op({ player: "p1", hole: 1, value: 6, basis: 2 }));
  ok(a?.applied && a.rev === 3, "A4 old build writes 6 at rev 3 (the shard already said rev 2)");
  c.close();
}
await boot("new", JOURNAL());
{
  const st = await roundState(A);
  ok(st.scores.p1["1"] === 6 && st.cellMeta["score:p1:1"].rev === 3, `A5 re-promotion: 6 / rev 3, never 5 (got ${st.scores.p1["1"]} / rev ${st.cellMeta["score:p1:1"]?.rev})`);
  const c = await connect(A); const pr = await probe(c, "p1", 1, 6);
  ok(pr?.server?.rev === 3 && pr.server.value === 6, "A5 the authoritative shard agrees (rev 3, value 6)");
  const raw = await store(A, { dumpRaw: true });
  ok(raw.raw.sjq?.records?.length === 1 && JSON.stringify(raw.raw.sjq.records[0].o).includes("5"), "A5 the stale journal record was refused and quarantined (sjq), not replayed");
  const a = await send(c, op({ player: "p1", hole: 1, value: 7, basis: 3 }));
  ok(a?.applied && a.rev === 4, "A5 scoring continues from rev 3 (7 at rev 4)");
  c.close();
}
await boot("new", JOURNAL());
{ const st = await roundState(A); ok(st.scores.p1["1"] === 7 && st.cellMeta["score:p1:1"].rev === 4, "A5 and survives a restart"); }

// ===== B. the runbook path ==========================================================================================
await boot("old");
const B = await newRound("Scenario B");
const retries = [];   // ops whose ack the client never saw (dropped): retried after the next deploy
let conflictOp = null;
{
  const c = await connect(B);
  for (let h = 1; h <= 6; h++) for (const p of ["p1", "p2"]) { const o = op({ player: p, hole: h, value: 3 + (h % 3) }); keep(B, o, await send(c, o)); }
  const oc = op({ player: "p1", hole: 2, value: 9, scorer: "devB", basis: 0 });            // unresolved conflict (old build)
  const r = await send(c, oc); ok(r?.type === "opConflict", "B0 old build: an unresolved conflict is recorded");
  conflictOp = oc;
  c.close();
}
await boot("new", JOURNAL());
{
  const c = await connect(B); await sleep(150);
  const st = await roundState(B);
  ok([...acked].filter(([k]) => k.startsWith(B)).every(([k, v]) => { const [, p, h] = k.split("|"); return st.scores[p][h] === v.value; }), "B1 upgrade: every old score read unchanged");
  const firstOld = [...acked].find(([k]) => k.startsWith(B));
  for (let h = 7; h <= 12; h++) for (const p of ["p1", "p2", "p3"]) { const o = op({ player: p, hole: h, value: 2 + (h % 4) }); keep(B, o, await send(c, o)); }
  for (let h = 3; h <= 5; h++) { const k = `${B}|p2|${h}`; const prev = acked.get(k); const o = op({ player: "p2", hole: h, value: prev.value + 1, basis: prev.rev }); keep(B, o, await send(c, o)); }   // corrections: rev 2
  const d = op({ player: "p4", hole: 1, value: 5 }); const da = await send(c, d); keep(B, d, da); retries.push({ o: d, rev: da?.rev });   // ack "dropped"
  const nc = op({ player: "p3", hole: 7, value: 8, scorer: "devB", basis: 0 }); const ncr = await send(c, nc);
  ok(ncr?.type === "opConflict", "B1 new build: a second unresolved conflict is recorded (journal-mode ledger key)");
  const info = (await store(B, { info: true })).info;
  ok(info.mode === "journal" && info.journalRecords >= 20, `B1 the new writes are outstanding in the journal (${info.journalRecords} records), as in an active round`);
  const sconf = (await store(B, { dumpRaw: true, prefix: "sconf" })).raw.sconf || {};
  ok(sconf["score:p1:2"] && sconf["score:p3:7"], "B1 both unresolved conflicts are recorded (sconf)");
  globalThis.__nc = nc;
  c.close();
}
// Step 1: deploy the same build in LEGACY mode (STORE_JOURNAL removed). Step 2: drain. Step 3: verify.
await boot("new", {});
{
  const s0 = await admin("/api/admin/store-status");
  ok(s0.mode === "legacy" && s0.registered >= 2 && s0.safeToRollback === false, `B2 status before the drain: legacy mode, ${s0.registered} rounds registered, not yet safe`);
  const refused = await J(await mf.dispatchFetch(base + "/api/admin/store-drain", { method: "POST", headers: { "x-admin-key": "nope" } }));
  ok(refused.ok === false, "B2 the drain needs the admin key");
  const dr = await admin("/api/admin/store-drain", { limit: 100 });
  ok(dr.ok === true && dr.cleaned >= 2 && dr.remaining === 0 && dr.failures.length === 0 && dr.safeToRollback === true, `B2 drain: folded + verified + deregistered ${dr.cleaned} rounds, ${dr.remaining} remaining`);
  const s1 = await admin("/api/admin/store-status");
  ok(s1.registered === 0 && s1.safeToRollback === true, "B2 status after the drain: registry empty, safe to roll back");
  const lay = (await store(B, { layout: true })).layout;
  ok(lay.clean && lay.mode === "legacy" && lay.appliedOps && lay.journalKeys === 0 && lay.ledgerKeys === 0 && lay.sjc === null && !lay.sreg, "B2 the round's physical layout is exactly pre-STORE (state + appliedOps; no sj:/ao:/sjc/sreg)");
  const one = await admin("/api/admin/store-round?code=" + B);
  ok(one.round?.status?.clean === true, "B2 per-round status route reports clean");
}
await boot("old");   // Step 4: roll back to the real pre-STORE build
{
  await verifyAll(B, "B3 old build after the drain");
  const c = await connect(B);
  const r = await send(c, retries[0].o);
  ok(r?.type === "opAck" && r.dup === true && r.rev === retries[0].rev, "B3 old build: the client's retry of an op whose ack was dropped (journal era) is a dup ack with its revision (ledger kept)");
  const rc = await send(c, conflictOp);
  ok(rc?.type === "opConflict", "B3 old build: the old unresolved conflict replays as the same conflict");
  const rn = await send(c, globalThis.__nc);
  ok(rn?.type === "opConflict", "B3 old build: the journal-era conflict replays as the same conflict (dedup kept)");
  c.send({ type: "conflictAck", opId: globalThis.__nc.opId }); await sleep(200);
  for (let h = 13; h <= 18; h++) for (const p of ["p1", "p2", "p4"]) { const o = op({ player: p, hole: h, value: 4 }); keep(B, o, await send(c, o)); }
  const k = `${B}|p2|7`; const prev = acked.get(k); const o = op({ player: "p2", hole: 7, value: prev.value + 2, basis: prev.rev }); keep(B, o, await send(c, o));
  const d3 = op({ player: "p4", hole: 2, value: 6 }); const d3a = await send(c, d3); keep(B, d3, d3a); retries.push({ o: d3, rev: d3a?.rev });
  ok(d3a?.applied, "B3 old build keeps scoring (new holes, a correction, an op whose ack is dropped)");
  c.close();
}
await boot("new", JOURNAL());   // Step 5: re-upgrade
{
  await verifyAll(B, "B4 re-upgrade");
  const c = await connect(B);
  const r = await send(c, retries[1].o);
  ok(r?.dup === true && r.rev === retries[1].rev, "B4 re-upgrade: the retry of the old build's dropped-ack op is a dup ack");
  const r0 = await send(c, retries[0].o);
  ok(r0?.dup === true && r0.rev === retries[0].rev, "B4 and the journal-era one too");
  const sconf = (await store(B, { dumpRaw: true, prefix: "sconf" })).raw.sconf || {};
  ok(sconf["score:p1:2"] && !sconf["score:p3:7"], "B4 the conflict resolved by 'Use theirs' on the old build stays resolved; the other stays open");
  for (let h = 1; h <= 4; h++) { const kk = `${B}|p3|${h}`; const o = op({ player: "p3", hole: h, value: 5 }); keep(B, o, await send(c, o)); }
  c.close();
}
await boot("new", JOURNAL());
await verifyAll(B, "B5 restart after re-upgrade");

// ===== C. dormant round: the object's own alarm folds the journal =====================================================
await boot("new", JOURNAL(2500));
const C = await newRound("Scenario C");
{
  const c = await connect(C); await sleep(150);
  for (let h = 1; h <= 9; h++) { const o = op({ player: "p1", hole: h, value: 4 }); keep(C, o, await send(c, o)); }
  const d = op({ player: "p2", hole: 1, value: 3 }); const da = await send(c, d); keep(C, d, da); retries.push({ o: d, rev: da?.rev });
  const info = (await store(C, { info: true })).info;
  ok(info.journalRecords === 10 && info.ledgerDirty === true, `C0 the runtime goes away with the journal outstanding (${info.journalRecords} records, ledger mirror behind)`);
  c.close();
}
await boot("new", JOURNAL(2500));   // a fresh runtime; nobody touches the round again
await sleep(5000);
{
  const raw = (await store(C, { dumpRaw: true })).raw;
  const want = [...acked].filter(([k]) => k.startsWith(C));
  const inState = want.every(([k, v]) => { const [, p, h] = k.split("|"); return raw.state.scores[p]?.[h] === v.value; });
  const inMirror = raw.appliedOps && raw.appliedOps[retries[2].o.opId]?.rev === retries[2].rev;
  ok(inState && inMirror, "C1 dormant round: its alarm folded the journal into `state` and refreshed the legacy `appliedOps` mirror, untouched");
}
await boot("old");   // even WITHOUT the drain, the at-rest image is complete for the old build
{
  await verifyAll(C, "C2 old build on a dormant round (no drain)");
  const c = await connect(C); const r = await send(c, retries[2].o);
  ok(r?.dup === true && r.rev === retries[2].rev, "C2 old build dedups a dropped-ack retry from the journal era (mirror)");
  c.close();
}

// ===== D. kill after each write on the real DO ======================================================================
await boot("new", JOURNAL());
const D = await newRound("Scenario D");
{
  const c = await connect(D); await sleep(150);
  for (let h = 1; h <= 6; h++) { const o = op({ player: "p1", hole: h, value: 5 }); keep(D, o, await send(c, o)); }
  c.close();
  // idle checkpoint (one atomic put): crash before it, then retry
  await store(D, { crashAfter: 0 });
  let threw = false; try { await store(D, { checkpoint: true }); } catch { threw = true; }
  ok(threw, "D1 the idle checkpoint's put failed (writes stopped)");
  await boot("new", JOURNAL());
  const info = (await store(D, { info: true })).info;
  ok(info.journalRecords === 6, `D1 crash during the idle checkpoint: the journal still carries every write (${info.journalRecords})`);
  await verifyAll(D, "D1 after the crashed checkpoint");
}
// legacy fold: crash after each of its write steps, restart in legacy mode, repeat; then the old build
{
  const c = await connect(D);
  for (let h = 7; h <= 12; h++) { const o = op({ player: "p2", hole: h, value: 4 }); keep(D, o, await send(c, o)); }
  c.close();
}
let steps = 0;
for (let k = 0; k < 12; k++) {
  await boot("new", { STORE_CRASH_AFTER: String(k) });   // legacy deployment; its load-time fold dies after k writes
  const lay = (await store(D, { layout: true })).layout;
  if (lay.clean) break;
  steps++;
}
await boot("new", {});
{
  const lay = (await store(D, { layout: true })).layout;
  ok(lay.clean, `D2 legacy fold interrupted after each write step (${steps} interrupted attempts) still ends in the clean pre-STORE layout`);
  await verifyAll(D, "D2 after interrupted folds");
}
await boot("old");
await verifyAll(D, "D3 old build after interrupted folds");

await mf.dispose();
rmSync(dir, { recursive: true, force: true });
console.log(`STORE2 rollback: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
