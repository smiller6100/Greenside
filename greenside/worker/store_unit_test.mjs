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
const mk = (map, opts = {}) => { const raw = new FakeStorage(map); const s = new RoundStore(raw, { alarms: false, journal: true, ...opts }); return { raw, s, f: s.facade }; };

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
  // STORE2: corrected. STORE copied the old map to per-op keys and then DELETED it, so a pre-STORE build lost dedup
  // after a rollback (independent review P0). Now the old map is read in place and kept as the legacy mirror.
  await o.f.put({ "ao:new1": { outcome: "applied", rev: 1, ts: 5000 } });
  ok(old.has("appliedOps") && Object.keys(old.get("appliedOps")).length === 250 && old.has("ao:new1") && [...old.keys()].filter((k) => k.startsWith("ao:")).length === 1, "old layout: the old map is kept as-is (no copy, no delete); a new op gets its own key");
  ok((await mk(old).f.get("ao:L100"))?.ts === 1100 && (await mk(old).f.get("ao:new1"))?.ts === 5000, "after restart both old-map and per-op entries are found");
  await o.s.checkpoint();
  ok(Object.keys(old.get("appliedOps")).length === 251 && old.get("appliedOps").new1?.ts === 5000, "the idle checkpoint refreshes the legacy mirror (old map + new entry): an old build still dedups the new op");
  // cap: entries beyond the cap are evicted oldest first (per-op keys deleted, mirror rewritten without them)
  const o3 = mk(new Map([["state", { players: [] }], ["appliedOps", legacy]]), { ledgerCap: () => 100 });
  await o3.f.put({ "ao:n": { outcome: "applied", ts: 99999 } }); await o3.s.checkpoint();
  const mir = Object.keys(o3.raw.m.get("appliedOps"));
  ok(mir.length === 100 && mir.includes("n") && mir.includes("L249") && !mir.includes("L0"), "the cap evicts the oldest entries first (by ts, like pruneApplied)");
}

// ---- 5. kill switch, old rollback layout, idle checkpoint, passthrough -------------------------------------
{
  const { raw, f } = mk();
  const st = bigState(8); await f.put("state", st); let cur = st;
  for (let i = 0; i < 6; i++) { cur = await f.get("state"); scoreOp(cur, pidsOf(st)[i], 1, 4); await f.put("state", cur); }
  ok([...raw.m.keys()].some((k) => k.startsWith("sj:")), "journal in use");
  const off = mk(raw.m, { journal: false });
  await off.s.init(); await sleep(5);
  ok(same(raw.m.get("state"), cur) && off.s.info().journalRecords === 0 && ![...raw.m.keys()].some((k) => k.startsWith("sj:") || k === "sjc"), "legacy mode (STORE_JOURNAL not \"on\"): load folds the journal into `state` and removes journal keys — the plain old layout");
  const c2 = await off.f.get("state"); scoreOp(c2, pidsOf(st)[0], 2, 6); await off.f.put("state", c2);
  ok(same(raw.m.get("state"), c2) && ![...raw.m.keys()].some((k) => k.startsWith("sj:")), "legacy mode: every later write is a full state write");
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

// ---- 6. STORE2: base-bound replay, legacy layout, fold, mirror, alarm guarantee, registration ----------------
// The pre-STORE build's write rule, reimplemented from 0866fa9 (applyOp + pruneApplied): read the whole map, set the
// op, prune the oldest by ts past the cap, write state + map.
const oldPrune = (applied, cap) => { const keys = Object.keys(applied); if (keys.length > cap) { const sorted = keys.sort((a, b) => (applied[a].ts || 0) - (applied[b].ts || 0)); for (const k of sorted.slice(0, keys.length - cap)) delete applied[k]; } };
const oldBuildScore = (m, cell, value, rev, opId) => {      // an old build writing a score: full state + appliedOps
  const st = structuredClone(m.get("state")); const [p, h] = cell;
  st.scores[p] = st.scores[p] || {}; st.scores[p][h] = value; const ck = `score:${p}:${h}`; delete st.cellMeta[ck]; st.cellMeta[ck] = { rev };
  const ap = structuredClone(m.get("appliedOps") || {}); ap[opId] = { outcome: "applied", rev, cellKey: ck, ts: Date.now() }; oldPrune(ap, 1000);
  m.set("state", st); m.set("appliedOps", ap); m.set("cmv:0", { ...(m.get("cmv:0") || {}), [ck]: { rev } });
};
const newScore = async (f, cell, value, rev, opId) => { const st = await f.get("state"); const [p, h] = cell; st.scores[p] = st.scores[p] || {}; st.scores[p][h] = value; const ck = `score:${p}:${h}`; delete st.cellMeta[ck]; st.cellMeta[ck] = { rev }; await f.put({ state: st, ["ao:" + opId]: { outcome: "applied", rev, cellKey: ck, ts: Date.now() }, "cmv:0": { ...((await f.get("cmv:0")) || {}), [ck]: { rev } } }); };
const cellOf = (m, p, h) => ({ v: m.get("state").scores[p]?.[h], rev: m.get("state").cellMeta[`score:${p}:${h}`]?.rev, shard: m.get("cmv:0")?.[`score:${p}:${h}`]?.rev });
{
  // The independent reviewer's 5-step scenario, with the old build simulated by its own write rule.
  const m = new Map(); const base = { code: "R5", players: [{ id: "p1" }], scores: {}, cellMeta: {} };
  m.set("state", base); oldBuildScore(m, ["p1", 1], 4, 1, "op4");                       // (1) pre-STORE checkpoint holds 4
  const n1 = mk(m); await newScore(n1.f, ["p1", 1], 5, 2, "op5");                        // (2) new build journals 5 (rev 2)
  ok(m.get("state").scores.p1[1] === 4 && [...m.keys()].some((k) => k.startsWith("sj:")), "scenario (2): 5 is in the journal, the checkpoint still says 4");
  oldBuildScore(m, ["p1", 1], 6, 3, "op6");                                              // (3)+(4) premature rollback: old build writes 6 at rev 3
  const n2 = mk(m); const got = await n2.f.get("state");                                // (5) re-promotion replays the journal?
  ok(got.scores.p1[1] === 6 && got.cellMeta["score:p1:1"].rev === 3 && m.get("cmv:0")["score:p1:1"].rev === 3, "scenario (5): re-promotion ends at 6 / rev 3 (state, mirror and shard agree) — never 5");
  ok(n2.s.stats.staleRefused === 1 && m.get("sjq")?.records?.length === 1 && m.get("sjq").records[0].o.some((o) => JSON.stringify(o).includes("5")), "the refused journal record is kept in `sjq` for forensics, never replayed");
  ok(Number(m.get("sjc")) > Math.max(...[...m.entries()].filter(([k]) => k.startsWith("sj:")).map(([, v]) => v.s)), "and a checkpoint moved sjc past every stored record (a refused slot can never become next)");
  await newScore(n2.f, ["p1", 1], 7, 4, "op7"); const r3 = await mk(m).f.get("state");
  ok(r3.scores.p1[1] === 7 && r3.cellMeta["score:p1:1"].rev === 4, "scoring continues after the refusal and survives a restart (7 / rev 4)");
  // A journal whose base is untouched still replays (the normal restart case is not affected by the check).
  const m2 = new Map(); m2.set("state", structuredClone(base)); oldBuildScore(m2, ["p1", 1], 4, 1, "a");
  const j = mk(m2); await newScore(j.f, ["p1", 1], 5, 2, "b"); await newScore(j.f, ["p1", 2], 3, 1, "c");
  const rr = mk(m2); const g2 = await rr.f.get("state");
  ok(g2.scores.p1[1] === 5 && g2.scores.p1[2] === 3 && rr.s.stats.staleRefused === 0, "an untouched base replays normally (acknowledged journal writes survive a restart)");
  // A record without base fields (or with another checkpoint's base) is refused.
  const m3 = new Map(); m3.set("state", { code: "X", n: 1 }); m3.set("sj:001", { s: 1, o: [["s", ["n"], 99]] });
  ok((await mk(m3).f.get("state")).n === 1 && m3.get("sjq"), "a record that does not name its base is refused");
}
{
  // Legacy mode writes EXACTLY the pre-STORE layout: compare key-for-key with the old write rule over a random run.
  const cap = 25; const L = mk(undefined, { journal: false, ledgerCap: () => cap }); const O = new Map();
  const st0 = { code: "L", players: [{ id: "p" }], scores: { p: {} }, cellMeta: {} };
  await L.f.put("state", st0); O.set("state", structuredClone(st0));
  let mism = 0;
  for (let i = 0; i < 120; i++) {
    const h = 1 + (i % 18), v = 3 + (i % 5), id = "o" + i, ts = 1000 + ((i * 7919) % 97);   // ties + non-monotonic ts
    const st = await L.f.get("state"); st.scores.p[h] = v; const rec = { outcome: i % 9 ? "applied" : "conflict", rev: i, ts };
    if (i % 9) await L.f.put({ state: st, ["ao:" + id]: rec, ["cmv:" + (i % 3)]: { i } }); else await L.f.put({ ["ao:" + id]: rec, sconf: { i } });
    const os = structuredClone(O.get("state")); if (i % 9) { os.scores.p[h] = v; O.set("state", os); O.set("cmv:" + (i % 3), { i }); } else O.set("sconf", { i });
    const ap = structuredClone(O.get("appliedOps") || {}); ap[id] = rec; oldPrune(ap, cap); O.set("appliedOps", ap);
    if (!same([...L.raw.m.keys()].sort(), [...O.keys()].sort()) || !same(L.raw.m.get("appliedOps"), O.get("appliedOps")) || !same(L.raw.m.get("state"), O.get("state"))) mism++;
  }
  ok(mism === 0, `legacy mode: after each of 120 writes the stored keys, state and appliedOps (key order included) equal the pre-STORE build's (${mism} mismatches)`);
  ok(![...L.raw.m.keys()].some((k) => k.startsWith("sj:") || k.startsWith("ao:") || k === "sjc" || k === "sreg"), "legacy mode: no journal, per-op or marker keys are ever written");
  const kept = Object.keys(O.get("appliedOps")), gone = Array.from({ length: 120 }, (_, i) => "o" + i).filter((x) => !kept.includes(x));
  ok((await Promise.all(kept.map((x) => L.f.get("ao:" + x)))).every((r, i) => r && r.rev === Number(kept[i].slice(1))) && (await Promise.all(gone.map((x) => L.f.get("ao:" + x)))).every((r) => r === undefined), "legacy mode: ledger lookups are served from the map (evicted ids are gone, like pruneApplied)");
}
{
  // Fold (journal -> legacy) with a crash after every write step: the result is always the full legacy image.
  const build = async () => {
    const m = new Map(); const J = mk(m, { ledgerCap: () => 50 });
    await J.f.put({ state: { code: "F", players: [{ id: "p" }], scores: { p: {} }, cellMeta: {} }, appliedOps: Object.fromEntries(Array.from({ length: 40 }, (_, i) => ["L" + i, { outcome: "applied", rev: i, ts: i + 1 }])) });
    const want = {}; for (let i = 0; i < 30; i++) { const st = await J.f.get("state"); st.scores.p[1 + (i % 18)] = i; await J.f.put({ state: st, ["ao:n" + i]: { outcome: "applied", rev: i, ts: 100 + i } }); want[1 + (i % 18)] = i; }
    return { m, want };
  };
  const { m: m0 } = await build(); const probe = mk(new Map([...m0].map(([k, v]) => [k, structuredClone(v)])), { journal: false, ledgerCap: () => 50 }); await probe.s.init();
  const steps = probe.raw.writes; let good = 0;
  for (let k = 0; k <= steps; k++) {
    const { m, want } = await build();
    const F = mk(m, { journal: false, ledgerCap: () => 50 }); F.s.crashAfter = k; try { await F.s.init(); } catch { /* crashed mid-fold */ }
    const R = mk(m, { journal: false, ledgerCap: () => 50 }); const st = await R.f.get("state");
    const keys = [...m.keys()]; const ap = m.get("appliedOps") || {};
    const clean = !keys.some((x) => x.startsWith("sj:") || x.startsWith("ao:") || x === "sjc" || x === "sreg");
    const ledgerOk = Object.keys(ap).length === 50 && Array.from({ length: 30 }, (_, i) => ap["n" + i]?.rev === i).every(Boolean);
    if (clean && ledgerOk && same(st.scores.p, Object.fromEntries(Object.entries(want).map(([h, v]) => [h, v]))) && same(m.get("state"), st)) good++;
  }
  ok(good === steps + 1, `fold to the legacy layout with a crash after each of its ${steps} write steps: restart always ends in the complete legacy image (state + 50-entry appliedOps, no journal keys) (${good}/${steps + 1})`);
}
{
  // Alarm guarantee: arming on journal AND ledger-only writes; the facade never moves it later while dirty; a failed
  // idle checkpoint re-arms it.
  const mkA = (map, opts = {}) => { const r = mk(map, { alarms: true, idleMs: 1000, ...opts }); r.raw.alarm = null; r.raw.getAlarm = async () => r.raw.alarm; r.raw.setAlarm = async (at) => { r.raw.alarm = at; }; r.raw.deleteAlarm = async () => { r.raw.alarm = null; }; return r; };
  const A = mkA(); await A.f.put("state", { code: "A", n: 0 }); await A.s.init();
  await A.f.put({ "ao:c1": { outcome: "conflict", ts: 1 } }); await sleep(2);
  ok(A.raw.alarm != null && A.raw.alarm <= Date.now() + 1000, "a ledger-only write (a conflict outcome) arms the idle alarm too (the legacy mirror is behind)");
  await A.f.setAlarm(Date.now() + 600000); await sleep(1);
  ok(A.raw.alarm <= Date.now() + 1000, "while dirty, a later setAlarm (position sweep) is clamped to the idle deadline");
  await A.f.deleteAlarm(); await sleep(1);
  ok(A.raw.alarm != null, "while dirty, deleteAlarm keeps the idle deadline");
  A.s.crashAfter = 0; let threw = false; try { await A.s.onAlarm(); } catch { threw = true; }
  ok(threw && A.raw.alarm != null && A.raw.alarm <= Date.now() + 6000, "a failed idle checkpoint re-arms the alarm (a dirty object is never left without a wake-up)");
  A.s.crashAfter = -1; A.s.crashed = false; A.raw.alarm = null; await A.s.onAlarm();
  ok(A.raw.m.get("appliedOps")?.c1?.outcome === "conflict" && A.s.info().ledgerDirty === false, "the retried alarm writes the mirror");
  await A.f.setAlarm(Date.now() + 600000); await sleep(1);
  ok(A.raw.alarm > Date.now() + 500000, "when clean, setAlarm is passed through unchanged");
}
{
  // Registration gates the journal layout: until the registry write succeeds, writes use the legacy layout.
  let allow = false; const calls = [];
  const G = mk(undefined, { register: async (code) => { calls.push(code); return allow; } });
  await G.f.put("state", { code: "RG1", n: 0 }); await sleep(2);
  let x = await G.f.get("state"); x.n = 1; await G.f.put({ state: x, "ao:a": { outcome: "applied", ts: 1 } }); await sleep(2);
  ok(calls[0] === "RG1" && G.s.info().mode === "journal-pending-registration" && !G.raw.m.has("sreg") && ![...G.raw.m.keys()].some((k) => k.startsWith("sj:") || k.startsWith("ao:")) && G.raw.m.get("appliedOps")?.a, "registry unreachable: the round keeps writing the exact legacy layout (no journal, no per-op keys)");
  allow = true; G.s["regRetryAt"] = 0; x = await G.f.get("state"); x.n = 2; await G.f.put("state", x); await sleep(5);
  x = await G.f.get("state"); x.n = 3; await G.f.put({ state: x, "ao:b": { outcome: "applied", ts: 2 } });
  ok(G.raw.m.has("sreg") && G.s.info().mode === "journal" && [...G.raw.m.keys()].some((k) => k.startsWith("sj:")) && G.raw.m.has("ao:b"), "once registered (sreg durable) the journal layout is used");
  const R = mk(G.raw.m); ok((await R.f.get("state")).n === 3 && (await R.f.get("ao:a"))?.ts === 1 && (await R.f.get("ao:b"))?.ts === 2, "restart: legacy-written and journal-written data are both read back");
}

console.log(`STORE unit: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
