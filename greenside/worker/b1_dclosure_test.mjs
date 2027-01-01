// Package B B-1 — D-closure targeted tests (D02 legacy-revision protection, D04 revision/replay closure).
// Runs against the REAL GolfRound Durable Object over a real WebSocket in miniflare/workerd.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;

let PASS = 0, FAIL = 0;
const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };

const DO = (name) => ({ className: name });
const mkOpts = () => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  // TEST_MODE enables the dedup-cap seam (inert in production, which never sets it).
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: "P", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts()) }); await mf.ready;

const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _t: t.slice(0, 160) }; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };

async function connect(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  await sleep(20);
  const send = (o) => ws.send(JSON.stringify(o));
  const waitFor = async (pred, ms = 500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; await sleep(10); } return null; };
  return { ws, inbox, send, waitFor, close: () => { try { ws.close(); } catch { /* */ } } };
}
const lastState = (inbox) => { for (let i = inbox.length - 1; i >= 0; i--) if (inbox[i].type === "state") return inbox[i].state; return null; };
const op = (o) => ({ opId: rnd(8), scorer: "s1", seq: 1, basis: 0, ...o });
const mkRound = async (players) => (await J(await mf.dispatchFetch(`${base}/api/round`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "D-closure", players }) }))).code;

async function run() {
  console.log("Package B B-1 — D-closure (D02 legacy protection, D04 revision/replay)");

  // ---- D04-1: an intervening authoritative correction from a DIFFERENT author is never bypassed by the
  // original author's later STALE correction. (The win rule only lets the CURRENT meta.scorer self-correct.)
  {
    const code = await mkRound([{ id: "p1", name: "Pat", hcp: 0 }]);
    const c = await connect(code);
    await c.waitFor((m) => m.type === "state" && (lastState(c.inbox)?.players || []).some((p) => p.id === "p1"));
    const a = op({ kind: "score", player: "p1", hole: 1, value: 4, scorer: "A", seq: 1, basis: 0 });  // A -> rev1
    c.send({ type: "op", op: a }); await c.waitFor((m) => m.opId === a.opId && m.type === "opAck");
    const b = op({ kind: "score", player: "p1", hole: 1, value: 5, scorer: "B", seq: 1, basis: 1 });  // B saw rev1 -> rev2
    c.send({ type: "op", op: b }); const ab = await c.waitFor((m) => m.opId === b.opId && m.type === "opAck");
    ok(ab && ab.applied && ab.rev === 2, "D04-1: B's fresh correction (basis=rev) wins at rev 2");
    // A now sends a stale correction (still thinks rev1), newer seq. Must NOT bypass B.
    const a2 = op({ kind: "score", player: "p1", hole: 1, value: 7, scorer: "A", seq: 9, basis: 1 });
    c.send({ type: "op", op: a2 }); const cf = await c.waitFor((m) => m.opId === a2.opId && m.type === "opConflict");
    ok(cf && cf.server.value === 5 && cf.server.rev === 2, "D04-1: A's stale correction conflicts; B's value preserved");
    ok(lastState(c.inbox)?.scores?.p1?.[1] === 5, "D04-1: authoritative value is still 5");
    c.close();
  }

  // ---- D04-2: two DEVICES of the same scorer are distinct authors, so one cannot silently supersede the
  // other by sequence — a stale basis loses (conflict) instead of clobbering.
  {
    const code = await mkRound([{ id: "p1", name: "Pat", hcp: 0 }]);
    const c = await connect(code);
    await c.waitFor((m) => m.type === "state" && (lastState(c.inbox)?.players || []).some((p) => p.id === "p1"));
    const d1 = op({ kind: "score", player: "p1", hole: 2, value: 3, scorer: "devA", seq: 1, basis: 0 });
    c.send({ type: "op", op: d1 }); const r1 = await c.waitFor((m) => m.opId === d1.opId && m.type === "opAck");
    ok(r1 && r1.applied && r1.rev === 1, "D04-2: device A applies at rev 1");
    const d2 = op({ kind: "score", player: "p1", hole: 2, value: 8, scorer: "devB", seq: 5, basis: 0 });  // stale basis, higher seq, other device
    c.send({ type: "op", op: d2 }); const r2 = await c.waitFor((m) => m.opId === d2.opId && m.type === "opConflict");
    ok(r2 && r2.server.value === 3, "D04-2: device B's stale higher-seq op conflicts (no cross-device supersede)");
    c.close();
  }

  // ---- D04-3: original-op replay AFTER the dedup record was actually evicted does not corrupt the cell
  // (no double-apply, no rev inflation). Forces the cap to 2 via the test seam, then evicts.
  {
    const code = await mkRound([{ id: "p1", name: "Pat", hcp: 0 }]);
    const c = await connect(code);
    await c.waitFor((m) => m.type === "state" && (lastState(c.inbox)?.players || []).some((p) => p.id === "p1"));
    c.send({ type: "__test_prune_cap", n: 2 }); await sleep(20);
    const first = op({ kind: "score", player: "p1", hole: 3, value: 4, scorer: "A", seq: 1, basis: 0 });  // rev1 on its own cell
    c.send({ type: "op", op: first }); const fa = await c.waitFor((m) => m.opId === first.opId && m.type === "opAck");
    ok(fa && fa.applied && fa.rev === 1, "D04-3: first op applied at rev 1");
    // Two more ops on OTHER cells push the dedup record over cap 2 -> `first` is evicted from appliedOps.
    const e1 = op({ kind: "score", player: "p1", hole: 4, value: 4, scorer: "A", seq: 1, basis: 0 });
    const e2 = op({ kind: "score", player: "p1", hole: 5, value: 4, scorer: "A", seq: 1, basis: 0 });
    c.send({ type: "op", op: e1 }); await c.waitFor((m) => m.opId === e1.opId);
    c.send({ type: "op", op: e2 }); await c.waitFor((m) => m.opId === e2.opId);
    // Replay the original op: its record is gone, so it's re-evaluated. It must be treated safely as a stale
    // basis (cell already at rev1) and NOT re-applied as a fresh write — the value stays, rev does not inflate.
    const before = lastState(c.inbox)?.scores?.p1?.[3];
    c.send({ type: "op", op: first });
    const re = await c.waitFor((m) => m.opId === first.opId && (m.type === "opConflict" || (m.type === "opAck")));
    ok(re, "D04-3: evicted-then-replayed op gets a deterministic response");
    ok(lastState(c.inbox)?.scores?.p1?.[3] === before && before === 4, "D04-3: replayed op after eviction does not corrupt the value");
    c.send({ type: "__test_prune_cap", n: 1000 }); await sleep(10);
    c.close();
  }

  // ---- D04-4: a TERMINAL conflict outcome is preserved for the op's whole dedup lifetime — every replay
  // re-emits opConflict and never flips to applied.
  {
    const code = await mkRound([{ id: "p1", name: "Pat", hcp: 0 }]);
    const c = await connect(code);
    await c.waitFor((m) => m.type === "state" && (lastState(c.inbox)?.players || []).some((p) => p.id === "p1"));
    const base1 = op({ kind: "score", player: "p1", hole: 6, value: 4, scorer: "A", seq: 1, basis: 0 });
    c.send({ type: "op", op: base1 }); await c.waitFor((m) => m.opId === base1.opId && m.type === "opAck");
    const loser = op({ kind: "score", player: "p1", hole: 6, value: 9, scorer: "B", seq: 1, basis: 0 });  // stale -> conflict
    c.send({ type: "op", op: loser }); const c1 = await c.waitFor((m) => m.opId === loser.opId && m.type === "opConflict");
    ok(c1, "D04-4: loser op conflicts once");
    for (let i = 0; i < 3; i++) {
      const n0 = c.inbox.length;
      c.send({ type: "op", op: loser });
      const again = await c.waitFor((m, idx) => m.opId === loser.opId && m.type === "opConflict", 300) ||
        c.inbox.slice(n0).find((m) => m.opId === loser.opId);
      ok(again && again.type === "opConflict", `D04-4: replay ${i + 1} stays terminal conflict (never applied)`);
    }
    ok(lastState(c.inbox)?.scores?.p1?.[6] === 4, "D04-4: value never changed by the terminal-conflict op");
    c.close();
  }

  // ---- D02-5: a legacy (non-op) correction to a cell an op already wrote advances the revision, so a later
  // STALE op conflicts instead of clobbering the legacy value. Exact sequence.
  {
    const code = await mkRound([{ id: "p1", name: "Pat", hcp: 0 }]);
    const c = await connect(code);
    await c.waitFor((m) => m.type === "state" && (lastState(c.inbox)?.players || []).some((p) => p.id === "p1"));
    const o1 = op({ kind: "score", player: "p1", hole: 7, value: 4, scorer: "A", seq: 1, basis: 0 });  // op -> rev1
    c.send({ type: "op", op: o1 }); await c.waitFor((m) => m.opId === o1.opId && m.type === "opAck");
    c.send({ type: "score", playerId: "p1", hole: 7, strokes: 6 });  // legacy correction -> rev2 (scorer "legacy")
    await c.waitFor((m) => m.type === "state" && lastState(c.inbox)?.scores?.p1?.[7] === 6);
    const stale = op({ kind: "score", player: "p1", hole: 7, value: 4, scorer: "A", seq: 9, basis: 1 });  // saw rev1
    c.send({ type: "op", op: stale }); const cf = await c.waitFor((m) => m.opId === stale.opId && m.type === "opConflict");
    ok(cf && cf.server.value === 6, "D02-5: stale op after a legacy correction conflicts; legacy value preserved");
    ok(lastState(c.inbox)?.scores?.p1?.[7] === 6, "D02-5: legacy value (6) is authoritative");
    c.close();
  }

  // ---- D02-6: a legacy write to a cell NO op ever touched still establishes a revision, so a later
  // stale basis-0 op (which assumes the cell was untouched) conflicts rather than clobbering.
  {
    const code = await mkRound([{ id: "p1", name: "Pat", hcp: 0 }]);
    const c = await connect(code);
    await c.waitFor((m) => m.type === "state" && (lastState(c.inbox)?.players || []).some((p) => p.id === "p1"));
    c.send({ type: "score", playerId: "p1", hole: 8, strokes: 5 });  // legacy-only cell -> rev1
    await c.waitFor((m) => m.type === "state" && lastState(c.inbox)?.scores?.p1?.[8] === 5);
    const stale = op({ kind: "score", player: "p1", hole: 8, value: 2, scorer: "A", seq: 1, basis: 0 });  // assumes untouched
    c.send({ type: "op", op: stale }); const cf = await c.waitFor((m) => m.opId === stale.opId && m.type === "opConflict");
    ok(cf && cf.server.value === 5, "D02-6: stale basis-0 op on a legacy-only cell conflicts (untouched-cell protected)");
    ok(lastState(c.inbox)?.scores?.p1?.[8] === 5, "D02-6: legacy-only value (5) preserved");
    c.close();
  }

  // ---- OBLIGATION 1: the AUTHORITATIVE cell revision is PARTITIONED and never evicted, so even after the
  // in-state client-hint mirror is bounded away (> cap distinct cells), a stale basis-0 op on an early cell
  // still CONFLICTS (the win decision reads the durable shard, not the evicted mirror). >1200 cells forces
  // real mirror eviction. Keeps 144/36 compatibility (verified separately by the full-field e2e).
  {
    const players = Array.from({ length: 80 }, (_, i) => ({ id: "q" + (i + 1), name: "G" + (i + 1), hcp: 0 }));
    const code = await mkRound(players);                 // 80 players × 18 holes = 1440 score cells > 1200 cap
    const c = await connect(code);
    await c.waitFor((m) => m.type === "state" && (lastState(c.inbox)?.players || []).length === 80, 1500);
    // Establish the early cell q1/h1 at rev 1 (authoritative shard), then flood 1440 distinct cells so the
    // in-state mirror evicts the early ones.
    const first = op({ kind: "score", player: "q1", hole: 1, value: 4, scorer: "A", seq: 1, basis: 0 });
    c.send({ type: "op", op: first }); await c.waitFor((m) => m.opId === first.opId && m.type === "opAck");
    let sent = 0;
    for (const p of players) for (let h = 1; h <= 18; h++) { if (p.id === "q1" && h === 1) continue; c.send({ type: "op", op: op({ kind: "score", player: p.id, hole: h, value: 4, scorer: "A", seq: 1, basis: 0 }) }); sent++; }
    // Wait until the flood has been applied (poll server score coverage).
    const t0 = Date.now();
    while (Date.now() - t0 < 8000) { const st = lastState(c.inbox); const filled = st ? Object.values(st.scores || {}).reduce((n, byHole) => n + Object.keys(byHole).length, 0) : 0; if (filled >= 1440) break; await sleep(50); }
    const mirrorKeys = Object.keys(lastState(c.inbox)?.cellMeta || {}).length;
    ok(mirrorKeys <= 1200, `OBL1: in-state revision mirror is bounded (${mirrorKeys} ≤ 1200) — state stays under the DO value limit`);
    ok(!lastState(c.inbox)?.cellMeta?.["score:q1:1"], "OBL1: the early cell's hint was evicted from the in-state mirror");
    // A stale, DIFFERENT-author basis-0 op on the evicted early cell must still conflict (shard retained rev).
    const stale = op({ kind: "score", player: "q1", hole: 1, value: 9, scorer: "STALE", seq: 1, basis: 0 });
    c.send({ type: "op", op: stale });
    const cf = await c.waitFor((m) => m.opId === stale.opId && m.type === "opConflict", 1500);
    ok(cf && cf.server.value === 4, "OBL1: stale op on an evicted-from-mirror cell still CONFLICTS (authoritative revision never forgotten)");
    ok(lastState(c.inbox)?.scores?.q1?.[1] === 4, "OBL1: the early cell's value (4) is not clobbered after mirror eviction");
    c.close();
  }

  // ---- OBLIGATION 2: a dedup outcome is BOUND to the original operation's target/author — a replay that
  // reuses an opId but carries a DIFFERENT target does NOT receive the original's recorded outcome.
  {
    const code = await mkRound([{ id: "p1", name: "Pat", hcp: 0 }]);
    const c = await connect(code);
    await c.waitFor((m) => m.type === "state" && (lastState(c.inbox)?.players || []).some((p) => p.id === "p1"));
    const o = op({ kind: "score", player: "p1", hole: 1, value: 4, scorer: "A", seq: 1, basis: 0 });
    c.send({ type: "op", op: o }); await c.waitFor((m) => m.opId === o.opId && m.type === "opAck" && m.applied);
    // Same opId, different target (hole 2) — must be rejected, not dup-acked as hole 1.
    const forged = { ...o, hole: 2 };
    c.send({ type: "op", op: forged });
    const bad = await c.waitFor((m) => m.opId === o.opId && m.type === "opAck" && m.applied === false && m.error === "opid-mismatch", 800);
    ok(bad, "OBL2: replaying an opId with a different target is rejected (dedup bound to target), not echoed");
    ok(!lastState(c.inbox)?.scores?.p1?.[2], "OBL2: the forged-target replay wrote nothing");
    c.close();
  }

  // ---- FIX C: when the authoritative revision shard is UNREADABLE, the op is DEFERRED (transient) — not
  // applied, not rejected, not clobbering — so the client keeps it queued to retry. Fail-safe, never assumes
  // a cell was never written.
  {
    const code = await mkRound([{ id: "p1", name: "Pat", hcp: 0 }]);
    const c = await connect(code);
    await c.waitFor((m) => m.type === "state" && (lastState(c.inbox)?.players || []).some((p) => p.id === "p1"));
    c.send({ type: "__test_fail_shard", on: true }); await sleep(20);
    const o = op({ kind: "score", player: "p1", hole: 3, value: 4, scorer: "A", seq: 1, basis: 0 });
    c.send({ type: "op", op: o });
    const ack = await c.waitFor((m) => m.opId === o.opId && m.type === "opAck", 800);
    ok(ack && ack.applied === false && ack.transient === true && ack.error === "unavailable", "FIXC: an unreadable revision shard DEFERS the op (transient), never applies or rejects it");
    ok(!lastState(c.inbox)?.scores?.p1?.[3], "FIXC: nothing is written while the revision store is unavailable (no clobber)");
    // Recover: shard readable again -> the same op now applies cleanly.
    c.send({ type: "__test_fail_shard", on: false }); await sleep(20);
    c.send({ type: "op", op: o });
    const ok2 = await c.waitFor((m) => m.opId === o.opId && m.type === "opAck" && m.applied === true, 800);
    ok(ok2 && lastState(c.inbox)?.scores?.p1?.[3] === 4, "FIXC: once the store recovers, the retried op applies normally");
    c.close();
  }

  // ---- 2A: a team-score CLEAR (teamScore op, value null) truly REMOVES the cell — never records par.
  {
    const code = await mkRound([{ id: "p1", name: "Pat", hcp: 0, group: "1" }, { id: "p2", name: "Lee", hcp: 0, group: "1" }]);
    const c = await connect(code);
    await c.waitFor((m) => m.type === "state" && (lastState(c.inbox)?.players || []).length === 2);
    const set = op({ kind: "teamScore", player: "", hole: 1, value: 5, group: "1", scorer: "A", seq: 1, basis: 0 });
    c.send({ type: "op", op: set }); await c.waitFor((m) => m.opId === set.opId && m.type === "opAck" && m.applied);
    await c.waitFor(() => lastState(c.inbox)?.teamScores?.["1"]?.[1] === 5, 800); // the state follows the acknowledgement (broadcasts are gathered)
    ok(lastState(c.inbox)?.teamScores?.["1"]?.[1] === 5, "2A: a team score is recorded");
    const clr = op({ kind: "teamScore", player: "", hole: 1, value: null, group: "1", scorer: "A", seq: 2, basis: 1 });
    c.send({ type: "op", op: clr }); await c.waitFor((m) => m.opId === clr.opId && m.type === "opAck" && m.applied);
    await c.waitFor(() => lastState(c.inbox)?.teamScores?.["1"]?.[1] == null, 800);
    const tv = lastState(c.inbox)?.teamScores?.["1"]?.[1];
    ok(tv == null, `2A: a team CLEAR removes the cell entirely (got ${tv}) — never silently records par`);
    c.close();
  }

  // ---- 2D: the `identified` response echoes the client's correlation nonce (rid) so a stale/overlapping
  // identify can be rejected client-side.
  {
    const code = await mkRound([{ id: "p1", name: "Pat", hcp: 0 }]);
    const c = await connect(code);
    await c.waitFor((m) => m.type === "state");
    c.send({ type: "identify", pid: "p1", sk: "", rid: 4242 });
    const idr = await c.waitFor((m) => m.type === "identified", 800);
    ok(idr && idr.rid === 4242, "2D: identified echoes the request nonce (rid) for correlation");
    c.close();
  }

  // ---- Correction 3: an undo bound to the ORIGINATING op's ACKED revision (not the drifted current rev)
  // conflicts after an intervening authoritative correction — even one to the SAME value — so a stale undo can
  // never silently overwrite a newer authoritative edit. (The undo op's value is immaterial here; basis is.)
  {
    const code = await mkRound([{ id: "p1", name: "Pat", hcp: 0 }]);
    const c = await connect(code);
    await c.waitFor((m) => m.type === "state" && (lastState(c.inbox)?.players || []).some((p) => p.id === "p1"));
    // A enters 5 on hole 4; the applied ack carries the resulting authoritative revision — the one the client
    // binds its undo to.
    const a = op({ kind: "score", player: "p1", hole: 4, value: 5, scorer: "A", seq: 1, basis: 0 });
    c.send({ type: "op", op: a }); const aAck = await c.waitFor((m) => m.opId === a.opId && m.type === "opAck");
    ok(aAck && aAck.applied && aAck.rev === 1, "C3: A's score acks with its authoritative revision (1) — the undo's expected rev");
    const ackedRev = aAck.rev;
    // An intervening authoritative correction from another device sets the SAME value (5); the rev still advances.
    const b = op({ kind: "score", player: "p1", hole: 4, value: 5, scorer: "B", seq: 1, basis: ackedRev });
    c.send({ type: "op", op: b }); const bAck = await c.waitFor((m) => m.opId === b.opId && m.type === "opAck");
    ok(bAck && bAck.applied && bAck.rev === 2, "C3: a same-value correction from another device still advances the revision (2)");
    // A's undo carries A's ACKED rev (1) as its explicit expected revision -> CONFLICTS, never overwrites.
    const undo = op({ kind: "score", player: "p1", hole: 4, value: 2, scorer: "A", seq: 2, basis: ackedRev });
    c.send({ type: "op", op: undo }); const uConf = await c.waitFor((m) => m.opId === undo.opId && m.type === "opConflict");
    ok(uConf && uConf.server.rev === 2 && uConf.server.value === 5, "C3: an undo bound to the originating acked rev CONFLICTS after an intervening correction (no silent overwrite)");
    ok(lastState(c.inbox)?.scores?.p1?.[4] === 5, "C3: the authoritative value is preserved (the stale undo did not clobber the newer edit)");
    // Contrast — an undo that used the DRIFTED CURRENT rev (2) as basis WOULD win: exactly the unsafe behaviour
    // the acked-rev binding prevents.
    const unsafe = op({ kind: "score", player: "p1", hole: 4, value: 2, scorer: "A", seq: 3, basis: 2 });
    c.send({ type: "op", op: unsafe }); const unsafeAck = await c.waitFor((m) => m.opId === unsafe.opId && m.type === "opAck");
    ok(unsafeAck && unsafeAck.applied, "C3: (contrast) an undo on the drifted current rev WOULD overwrite — why binding to the acked rev matters");
    c.close();
  }

  console.log(`Package B B-1 D-closure: ${PASS} passed, ${FAIL} failed`);
  if (FAIL) process.exit(1);
}
run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
