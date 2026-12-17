// STORE — pure tests for worker/roundStore.ts over an in-memory storage with real clone semantics.
// Covers: faithful diff/apply (values, key order, undefined), journal append vs checkpoint, restart materialization,
// a crash at EVERY write step (journal append, checkpoint put, journal cleanup, ledger eviction, ledger migration),
// old-format (pre-STORE) layouts, the kill switch, and the alarm-driven idle checkpoint.
// Build + run from greenside/:
//   npx esbuild worker/roundStore.ts --bundle --format=esm --outfile=roundstore_bundle.mjs && node worker/store_unit_test.mjs
import { RoundStore, diffFaithful, applyOps, deepCopy, JOURNAL_MAX } from "../roundstore_bundle.mjs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Exact structural equality INCLUDING own-key order and undefined-valued keys.
function same(a, b) {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number") return Number.isNaN(a) && Number.isNaN(b);
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i] || !same(a[ka[i]], b[kb[i]])) return false;
  return true;
}

// In-memory DO storage: values are stored and returned as structured clones; multi-key put is atomic.
class FakeStorage {
  constructor(map) { this.m = map || new Map(); this.writes = 0; }
  async get(k) { if (Array.isArray(k)) { const o = new Map(); for (const x of k) if (this.m.has(x)) o.set(x, structuredClone(this.m.get(x))); return o; } return this.m.has(k) ? structuredClone(this.m.get(k)) : undefined; }
  async put(k, v) { const e = typeof k === "string" ? { [k]: v } : k; const c = structuredClone(e); for (const [x, y] of Object.entries(c)) this.m.set(x, y); this.writes++; }
  async delete(k) { const ks = Array.isArray(k) ? k : [k]; let n = 0; for (const x of ks) if (this.m.delete(x)) n++; this.writes++; return Array.isArray(k) ? n : n > 0; }
  async list(o = {}) { const keys = [...this.m.keys()].filter((x) => !o.prefix || x.startsWith(o.prefix)).sort(); return new Map(keys.map((x) => [x, structuredClone(this.m.get(x))])); }
  sqlMarker = "sql-passthrough";
}
const mk = (map, opts = {}) => { const raw = new FakeStorage(map); const s = new RoundStore(raw, { alarms: false, ...opts }); return { raw, s, f: s.facade }; };

// ---- a realistic round state -------------------------------------------------------------------------------
const rid = () => "p" + Math.random().toString(36).slice(2, 12);
function bigState(n = 144) {
  const st = { code: "ABC123", players: [], scores: {}, stats: {}, cellMeta: {}, chat: [], createdAt: 1 };
  for (let i = 0; i < n; i++) { const p = rid(); st.players.push({ id: p, name: "G" + i, hcp: i % 30, group: String(i >> 2) }); st.scores[p] = {}; }
  return st;
}
const pidsOf = (st) => st.players.map((p) => p.id);
function scoreOp(st, p, h, v) {      // what GolfRound's op path does to `state` (score + mirror + cap)
  st.scores[p] = st.scores[p] || {}; st.scores[p][h] = v;
  const ck = `score:${p}:${h}`; delete st.cellMeta[ck]; st.cellMeta[ck] = { rev: (st.cellMeta[ck]?.rev || 0) + 1 };
  const ks = Object.keys(st.cellMeta); if (ks.length > 1200) for (const k of ks.slice(0, ks.length - 1200)) delete st.cellMeta[k];
}

// ---- 1. faithful diff / apply ------------------------------------------------------------------------------
{
  const a = { x: 1, y: { p: 1, q: 2 }, z: [1, 2], u: undefined, n: NaN };
  const b = { y: { q: 2, p: 1 }, x: 2, z: [1, 2, 3], w: undefined, n: NaN, "7": 1 };
  const r = applyOps(a, diffFaithful(a, b));
  ok(same(r, b), "diff/apply reproduces values, key order, undefined values and integer-like keys");
  ok(same(a, { x: 1, y: { p: 1, q: 2 }, z: [1, 2], u: undefined, n: NaN }), "applyOps never mutates its base (copy-on-write)");
  ok(diffFaithful(b, deepCopy(b)).length === 0, "an unchanged copy diffs to nothing");
  // random mutation fuzz over a realistic state, including the revision mirror's delete+reinsert order
  let st = bigState(40); let good = 0, total = 0, maxOps = 0;
  const rnd = (n) => Math.floor(Math.random() * n);
  for (let i = 0; i < 600; i++) {
    const nx = deepCopy(st); const ps = pidsOf(nx);
    const kind = rnd(8);
    if (kind < 4) scoreOp(nx, ps[rnd(ps.length)], 1 + rnd(18), 1 + rnd(9));
    else if (kind === 4) { const p = ps[rnd(ps.length)]; nx.stats[p] = nx.stats[p] || {}; nx.stats[p][1 + rnd(18)] = rnd(2) ? { putts: rnd(4) } : { fir: false, fwMiss: "L" }; }
    else if (kind === 5) { const p = ps[rnd(ps.length)]; delete nx.scores[p][1 + rnd(18)]; }
    else if (kind === 6) { nx.chat = [...nx.chat, { id: String(i), text: "hi" }].slice(-5); nx.groupNames = { ...(nx.groupNames || {}), [String(rnd(9))]: "G" }; }
    else { const k = Object.keys(nx.cellMeta); if (k.length) { const x = k[rnd(k.length)]; const v = nx.cellMeta[x]; delete nx.cellMeta[x]; nx.cellMeta[x] = v; } nx.retired = rnd(5) === 0 ? undefined : nx.retired; }
    const ops = diffFaithful(st, nx); maxOps = Math.max(maxOps, ops.length);
    const got = applyOps(st, deepCopy(ops)); total++; if (same(got, nx)) good++;
    st = got;
  }
  ok(good === total, `fuzz: 600 random writes reproduced exactly, key order included (${good}/${total}; max ${maxOps} ops/write)`);
}

// ---- 2. journal append, restart, checkpoint ----------------------------------------------------------------
{
  const { raw, s, f } = mk();
  const st0 = bigState(); await f.put("state", st0);
  ok(raw.m.has("state") && raw.m.get("sjc") === 1, "first write of a round is a checkpoint (state + sjc in one put)");
  const ps = pidsOf(st0); let want = st0;
  for (let i = 0; i < 40; i++) { const st = await f.get("state"); scoreOp(st, ps[i % 144], 1 + (i % 18), 4); await f.put({ state: st, ["ao:op" + i]: { outcome: "applied", rev: 1, ts: i }, "cmv:1": { x: i } }); want = st; }
  const jkeys = [...raw.m.keys()].filter((k) => k.startsWith("sj:"));
  ok(jkeys.length === 40 && raw.m.get("sj:041")?.s === 41 && !raw.m.has("sj:001"), `40 scoring writes appended 40 journal records (${jkeys.length})`);
  const sizes = jkeys.map((k) => JSON.stringify(raw.m.get(k)).length);
  ok(Math.max(...sizes) < 400, `each journal record is small (max ${Math.max(...sizes)} bytes; the full state is ${JSON.stringify(want).length})`);
  ok(same(raw.m.get("state"), st0), "the checkpoint was not rewritten by the scoring writes");
  ok(same(await f.get("state"), want), "get(state) = checkpoint + journal");
  const g1 = await f.get("state"); g1.scores.mutated = true;
  ok(!(await f.get("state")).scores.mutated, "get(state) hands out a private copy (caller mutation cannot leak)");
  ok(raw.m.get("ao:op3")?.ts === 3 && raw.m.get("cmv:1")?.x === 39, "other keys of the same put are stored as given");
  // restart: a fresh layer over the same storage
  const r2 = mk(raw.m); ok(same(await r2.f.get("state"), want), "restart: materialized state equals the last written state");
  // continue past JOURNAL_MAX -> forced checkpoint, journal cleaned up
  let last = want;
  for (let i = 0; i < JOURNAL_MAX + 5; i++) { const st = await r2.f.get("state"); scoreOp(st, ps[(i * 7) % 144], 1 + (i % 18), 5); await r2.f.put("state", st); last = st; }
  const after = [...raw.m.keys()].filter((k) => k.startsWith("sj:")).length;
  ok(r2.s.stats.checkpoints >= 1 && after <= JOURNAL_MAX && r2.s.stats.deleteKeys === 0 && r2.s.info().journalRecords < JOURNAL_MAX, `journal bounded: checkpoint written, at most ${JOURNAL_MAX} ring slots exist (${after}), nothing deleted`);
  ok(same(raw.m.get("state") ? applyOps(raw.m.get("state"), []) : null, raw.m.get("state")) && same(await mk(raw.m).f.get("state"), last), "after compaction a restart still materializes the exact last state");
  // a big change (roster replaced) is written as a checkpoint, not a journal record
  const st = await r2.f.get("state"); st.players = st.players.map((p) => ({ ...p, name: p.name + " (renamed with a longer display name)", extra: "x".repeat(150) }));
  const ck0 = r2.s.stats.checkpoints; await r2.f.put("state", st);
  ok(r2.s.stats.checkpoints === ck0 + 1 && same(raw.m.get("state"), st), "an oversized change is written as a full checkpoint");
  const nochange = raw.writes; await r2.f.put("state", await r2.f.get("state"));
  ok(raw.writes === nochange, "writing back an unchanged state writes nothing");
  ok((await r2.f.get(["state", "cmv:1", "nope"])).get("state")?.code === "ABC123", "multi-key get serves state from the layer and other keys from storage");
  ok(f.sqlMarker === "sql-passthrough", "unknown storage members (sql, alarms, ...) pass through");
}

// ---- 3. crash at every write step -------------------------------------------------------------------------
// A scripted round: setup checkpoint, scoring writes (journal + ledger + shard in one put), enough to force a
// checkpoint and its cleanup, ledger evictions (cap 20). For each k, writes stop after k underlying writes (process
// death). Then restart and check: state = the state of the last ACKNOWLEDGED write (no loss, no phantom), every
// acknowledged ledger entry still present unless evicted by an acknowledged later write, journal records <= sjc
// cleaned up on load.
{
  const script = (f, ps) => {
    const steps = [];
    for (let i = 0; i < JOURNAL_MAX + 30; i++) steps.push(async () => { const st = await f.get("state"); scoreOp(st, ps[i % ps.length], 1 + (i % 18), 3 + (i % 4)); globalThis.__inflight = deepCopy(st); await f.put({ state: st, ["ao:o" + i]: { outcome: "applied", rev: 1, ts: i + 1 }, ["cmv:" + (i % 4)]: { i } }); return { st, op: "o" + i }; });
    return steps;
  };
  const base = bigState(36);
  let maxWrites = 0;
  { const { raw, s, f } = mk(undefined, { ledgerCap: () => 20 }); await f.put("state", base); const w0 = raw.writes; for (const step of script(f, pidsOf(base))) await step(); maxWrites = raw.writes - w0; }
  let runs = 0, okRuns = 0, failures = [];
  for (let k = 0; k <= maxWrites; k++) {
    const { raw, s, f } = mk(undefined, { ledgerCap: () => 20 });
    await f.put("state", deepCopy(base));
    s.crashAfter = k;
    let lastAck = deepCopy(base); const acked = []; let inflight = null;
    const steps = script(f, pidsOf(base)); let si = 0;
    // the state the crashing write tried to commit: its atomic put may have landed before a later step of the same
    // write (journal cleanup, ledger eviction) crashed — then it is persisted but was never acknowledged (allowed).
    for (const step of steps) { try { const r = await step(); lastAck = r.st; acked.push(r.op); } catch { inflight = globalThis.__inflight; break; } si++; }
    const r2 = mk(raw.m, { ledgerCap: () => 20 });
    const got = await r2.f.get("state");
    const recent = acked.slice(-20);
    const ledgerOk = (await Promise.all(recent.map((o) => r2.f.get("ao:" + o)))).every((x) => x && x.outcome === "applied");
    const staleOk = r2.s.info().journalRecords === [...raw.m.values()].filter((v) => v && typeof v.s === "number" && v.s > (Number(raw.m.get("sjc")) || 0)).length;
    runs++;
    // A crash INSIDE a write (k landed on it) means the write was not acknowledged: state must equal either the last
    // acknowledged state or — only if the atomic put landed before the crash in a later cleanup step — that write.
    if ((same(got, lastAck) || (inflight && same(got, inflight))) && ledgerOk && staleOk) okRuns++; else { failures.push(k); if (process.env.DBG && failures.length === 1) console.log("k", k, "acked", acked.length, "stateLast", same(got, lastAck), "stateInflight", inflight && same(got, inflight), "ledger", ledgerOk, "stale", staleOk, recent.filter((o) => !raw.m.has("ao:" + o))); }
  }
  ok(okRuns === runs, `crash after each of ${runs} write steps: restart state = last acknowledged write, recent ledger intact, stale ring slots ignored (${okRuns}/${runs}; failing k: ${failures.slice(0, 5)})`);
}

// failed write inside a LIVE instance: the in-memory copy is dropped and reloaded from storage
{
  const { raw, s, f } = mk();
  await f.put("state", { a: 1, n: 0 }); const x = await f.get("state"); x.n = 1; await f.put("state", x);
  s.crashAfter = 0; const y = await f.get("state"); y.n = 2; let threw = false; try { await f.put("state", y); } catch { threw = true; }
  s.crashed = false; s.crashAfter = -1;
  const z = await f.get("state");
  ok(threw && z.n === 1, "a failed write invalidates the in-memory copy: the next read is the durable state (n=1), not the failed one");
  z.n = 3; await f.put("state", z);
  ok((await mk(raw.m).f.get("state")).n === 3, "and later writes continue from the durable state");
}

// ---- 4. ledger: bound, legacy map, lazy migration with crashes ---------------------------------------------
{
  const { raw, s, f } = mk(undefined, { ledgerCap: () => 5 });
  await f.put("state", { players: [], scores: {} });
  for (let i = 0; i < 12; i++) await f.put({ ["ao:x" + i]: { outcome: "applied", rev: i, ts: 100 + i } });
  const left = [...raw.m.keys()].filter((k) => k.startsWith("ao:")).sort();
  ok(left.length === 5 && left.includes("ao:x11") && !left.includes("ao:x6"), `ledger bounded to the newest 5 entries (${left.join(",")})`);
  // old layout: a monolithic appliedOps map + plain state, no sjc / sj: / ao: keys
  const legacy = {}; for (let i = 0; i < 250; i++) legacy["L" + i] = { outcome: i % 3 ? "applied" : "conflict", rev: i, cellKey: "score:p:" + (1 + i % 18), author: "c:dev", ts: 1000 + i };
  const old = new Map([["state", { code: "OLD", players: [{ id: "p" }], scores: { p: { 1: 4 } } }], ["appliedOps", legacy], ["cmv:3", { "score:p:1": { rev: 2, scorer: "c:dev", seq: 1 } }]]);
  const o = mk(old, { ledgerCap: () => 1000 });
  ok(same(await o.f.get("state"), old.get("state")), "old layout: state read unchanged");
  ok((await o.f.get("ao:L7"))?.rev === 7 && (await o.f.get("ao:L0"))?.outcome === "conflict", "old layout: ledger lookups fall back to the old appliedOps map before migration");
  // crash during migration: after 1 chunk (100 keys) has been copied
  o.s.crashAfter = 2;   // write 1 = the new key's put, write 2 = the first migration chunk, write 3 crashes
  let threw = false; try { await o.f.put({ "ao:new1": { outcome: "applied", rev: 1, ts: 5000 } }); } catch { threw = true; }
  ok(threw && old.has("appliedOps") && [...old.keys()].filter((k) => k.startsWith("ao:")).length === 101, "crash mid-migration: 100 entries copied (plus the new key), old map kept (not deleted before the copy completes)");
  const o2 = mk(old, { ledgerCap: () => 1000 });
  ok((await o2.f.get("ao:L249"))?.rev === 249 && (await o2.f.get("ao:L5"))?.rev === 5, "after the crash every old entry is still found (copied or via the old map)");
  await o2.f.put({ "ao:new2": { outcome: "applied", rev: 1, ts: 6000 } });
  ok(!old.has("appliedOps") && [...old.keys()].filter((k) => k.startsWith("ao:")).length === 252, "migration resumed and completed: 250 old + 2 new keys, old map deleted last");
  ok((await mk(old).f.get("ao:L100"))?.ts === 1100, "migrated entries are byte-for-byte the old records");
  // migration then cap: entries beyond the cap are evicted oldest first
  const o3 = mk(new Map([["state", { players: [] }], ["appliedOps", legacy]]), { ledgerCap: () => 100 });
  await o3.f.put({ "ao:n": { outcome: "applied", ts: 99999 } });
  const keep = [...o3.raw.m.keys()].filter((k) => k.startsWith("ao:"));
  ok(keep.length === 100 && keep.includes("ao:n") && keep.includes("ao:L249") && !keep.includes("ao:L0"), "after migration the cap evicts the oldest old entries first");
}

// ---- 5. kill switch, old rollback layout, idle checkpoint, passthrough -------------------------------------
{
  const { raw, f } = mk();
  const st = bigState(8); await f.put("state", st); let cur = st;
  for (let i = 0; i < 6; i++) { cur = await f.get("state"); scoreOp(cur, pidsOf(st)[i], 1, 4); await f.put("state", cur); }
  ok([...raw.m.keys()].some((k) => k.startsWith("sj:")), "journal in use");
  const off = mk(raw.m, { journal: false });
  await off.s.init(); await sleep(5);
  ok(same(raw.m.get("state"), cur) && off.s.info().journalRecords === 0 && raw.m.get("sjc") > Math.max(...[...raw.m.values()].filter((v) => v && typeof v.s === "number").map((v) => v.s)), "kill switch (STORE_JOURNAL=off): load folds the journal into `state` — the plain old layout an old build reads");
  const c2 = await off.f.get("state"); scoreOp(c2, pidsOf(st)[0], 2, 6); await off.f.put("state", c2);
  ok(same(raw.m.get("state"), c2), "kill switch: every later write is a full state write");
  // idle checkpoint on the object's alarm (shared alarm: never postpones an earlier one)
  const t = mk(undefined, { alarms: true });
  t.raw.alarm = null; t.raw.getAlarm = async () => t.raw.alarm; t.raw.setAlarm = async (at) => { t.raw.alarm = at; };
  await t.f.put("state", bigState(4)); const x = await t.f.get("state"); x.flag = 1; await t.f.put("state", x); await sleep(5);
  ok([...t.raw.m.keys()].some((k) => k.startsWith("sj:")) && t.raw.alarm > Date.now(), "idle checkpoint: a journal append arms the object's alarm");
  const armed = t.raw.alarm; const y2 = await t.f.get("state"); y2.flag = 2; await t.f.put("state", y2); await sleep(5);
  ok(t.raw.alarm === armed, "idle checkpoint: further appends in the same period do not re-arm (one setAlarm per period)");
  const t2 = mk(undefined, { alarms: true }); const early = Date.now() + 1000;
  t2.raw.alarm = early; t2.raw.getAlarm = async () => t2.raw.alarm; t2.raw.setAlarm = async (at) => { t2.raw.alarm = at; };
  await t2.f.put("state", { a: 1 }); const z = await t2.f.get("state"); z.a = 2; await t2.f.put("state", z); await sleep(5);
  ok(t2.raw.alarm === early, "idle checkpoint: an earlier alarm (position sweep, tournament retry) is never postponed");
  await t.s.onAlarm();
  ok(t.raw.m.get("state")?.flag === 2 && t.s.info().journalRecords === 0 && same(await mk(t.raw.m).f.get("state"), t.raw.m.get("state")), "alarm: the journal is folded into `state` (a round at rest is in the old layout)");
  // passthrough (benchmark baseline): no layout change
  const p = mk(undefined, { passthrough: true });
  await p.f.put({ state: { a: 1 }, appliedOps: { z: 1 } }); await p.f.put("state", { a: 2 });
  ok(same([...p.raw.m.keys()].sort(), ["appliedOps", "state"]) && p.s.stats.putCalls === 2, "passthrough mode stores exactly what it is given and counts calls");
  // delete(state) removes journal and marker
  const d = mk(); await d.f.put("state", { a: 1 }); const y = await d.f.get("state"); y.b = 2; await d.f.put("state", y); await d.f.delete("state");
  ok(![...d.raw.m.keys()].some((k) => k === "state" || k === "sjc" || k.startsWith("sj:")) && (await d.f.get("state")) === undefined, "delete(state) removes the checkpoint, marker and journal");
}

console.log(`STORE unit: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
