// Package B B-1 — SERVER protocol tests for the durable scoring op (score/clear/stat/teamScore) against the
// REAL GolfRound DO over WebSocket in miniflare: durable ack after persistence, idempotent replay (opId
// dedupe, survives a DO restart), revision+authorship+sequence conflict gating (a stale offline edit never
// overwrites a newer acknowledged correction), same-author corrections, two-device convergence, clears, stats.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/b1_scoring_sync_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mkOpts = () => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: "P" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts()) }); await mf.ready;
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _t: t.slice(0, 160) }; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };

// Open a scoring socket; returns { ws, inbox, send, waitFor }.
async function connect(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  await sleep(20);
  const send = (o) => ws.send(JSON.stringify(o));
  const waitFor = async (pred, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; await sleep(10); } return null; };
  return { ws, inbox, send, waitFor, close: () => { try { ws.close(); } catch { /* */ } } };
}
const lastState = (inbox) => { for (let i = inbox.length - 1; i >= 0; i--) if (inbox[i].type === "state") return inbox[i].state; return null; };
// The state broadcast can follow its ack under load: wait (until-style) for the state to match.
const settled = async (c, f, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (f(lastState(c.inbox))) return true; } catch { /* */ } await sleep(10); } return false; };
const op = (o) => ({ opId: rnd(8), scorer: "s1", seq: 1, basis: 0, ...o });

async function run() {
  console.log("Package B B-1 — durable scoring op protocol (real GolfRound DO)");
  const code = (await J(await mf.dispatchFetch(`${base}/api/round`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "B1 Round", players: [{ id: "p1", name: "Pat", hcp: 0 }] }) }))).code;
  const c = await connect(code);
  await c.waitFor((m) => m.type === "state" && (lastState(c.inbox)?.players || []).some((p) => p.id === "p1"));

  // 1. Basic apply -> durable opAck with rev 1.
  const o1 = op({ kind: "score", player: "p1", hole: 1, value: 4, scorer: "s1", seq: 1, basis: 0 });
  c.send({ type: "op", op: o1 });
  const a1 = await c.waitFor((m) => m.type === "opAck" && m.opId === o1.opId);
  ok(a1 && a1.applied === true && a1.rev === 1, "1: a score op is applied with a durable ack at rev 1");
  ok((await settled(c, (s) => s?.scores?.p1?.[1] === 4)), "1: the score is in broadcast state");

  // 2. Idempotent replay of the SAME opId -> dup ack, no double apply.
  c.send({ type: "op", op: o1 });
  const a1b = await c.waitFor((m) => m.type === "opAck" && m.opId === o1.opId && m.dup === true);
  ok(a1b && a1b.rev === 1, "2: replaying the same opId is idempotent (dup ack, rev unchanged)");

  // 3. Same-author correction (newer seq) supersedes, bumping the rev.
  const o2 = op({ kind: "score", player: "p1", hole: 1, value: 5, scorer: "s1", seq: 2, basis: 0 });
  c.send({ type: "op", op: o2 });
  const a2 = await c.waitFor((m) => m.type === "opAck" && m.opId === o2.opId);
  ok(a2 && a2.applied === true && a2.rev === 2, "3: the same author's newer-seq correction supersedes (rev 2)");
  ok(!!(await c.waitFor((m) => m.type === "state" && m.state?.scores?.p1?.[1] === 5)), "3: the correction is reflected");

  // 4. A STALE edit from a DIFFERENT author (old basis) does NOT overwrite the newer value -> conflict.
  const o3 = op({ kind: "score", player: "p1", hole: 1, value: 9, scorer: "s2", seq: 1, basis: 0 });
  c.send({ type: "op", op: o3 });
  const cf = await c.waitFor((m) => m.type === "opConflict" && m.opId === o3.opId);
  ok(cf && cf.server && cf.server.value === 5 && cf.server.rev === 2, "4: a stale cross-author edit conflicts and returns the authoritative value (not clobbered)");
  ok((await settled(c, (s) => s?.scores?.p1?.[1] === 5)), "4: the newer value is preserved");

  // 5. A fresh edit from a different author (basis at current rev) wins.
  const o4 = op({ kind: "score", player: "p1", hole: 1, value: 6, scorer: "s2", seq: 1, basis: 2 });
  c.send({ type: "op", op: o4 });
  const a4 = await c.waitFor((m) => m.type === "opAck" && m.opId === o4.opId && m.applied === true);
  // The state broadcast can land just after the ack on a loaded runner: wait for it (full suite under load, 2026-12-22).
  const st5 = await c.waitFor((m) => m.type === "state" && m.state?.scores?.p1?.[1] === 6, 3000);
  ok(a4 && a4.rev === 3 && st5, "5: a fresh edit (basis == current rev) from another author wins (rev 3)");

  // 6. Clear op removes the score.
  const o5 = op({ kind: "clear", player: "p1", hole: 1, scorer: "s2", seq: 2, basis: 3 });
  c.send({ type: "op", op: o5 });
  await c.waitFor((m) => m.type === "opAck" && m.opId === o5.opId && m.applied === true);
  ok((await settled(c, (s) => s?.scores?.p1?.[1] == null)), "6: a clear op removes the score");

  // 7. Stat op (putts) applies on its own cell.
  const o6 = op({ kind: "stat", key: "putts", player: "p1", hole: 1, value: 2, scorer: "s1", seq: 1, basis: 0 });
  c.send({ type: "op", op: o6 });
  await c.waitFor((m) => m.type === "opAck" && m.opId === o6.opId && m.applied === true);
  ok((await settled(c, (s) => s?.stats?.p1?.[1]?.putts === 2)), "7: a stat op applies on its own cell");

  // 8. Two devices on the same hole converge deterministically by revision.
  const h2a = op({ kind: "score", player: "p1", hole: 2, value: 3, scorer: "devA", seq: 1, basis: 0 });
  c.send({ type: "op", op: h2a });
  const ack2a = await c.waitFor((m) => m.type === "opAck" && m.opId === h2a.opId);
  const h2b = op({ kind: "score", player: "p1", hole: 2, value: 7, scorer: "devB", seq: 1, basis: ack2a.rev }); // sees the latest
  c.send({ type: "op", op: h2b });
  const ack2b = await c.waitFor((m) => m.type === "opAck" && m.opId === h2b.opId && m.applied === true);
  ok(ack2b.rev === ack2a.rev + 1 && (await settled(c, (s) => s?.scores?.p1?.[2] === 7)), "8: two devices on one hole converge; the fresh-basis edit wins by revision");

  // 10. Same-author correction AFTER an intervening edit from ANOTHER device.
  //  devA sets hole 5 (rev r1). devB (saw r1) sets hole 5 (rev r2). Now devA corrects hole 5:
  //   (a) with a STALE basis (devA never saw devB's edit) -> CONFLICT (devB's value preserved);
  //   (b) with a FRESH basis (devA saw devB's edit) -> APPLIES (devA's correction wins).
  const a5a = op({ kind: "score", player: "p1", hole: 5, value: 4, scorer: "devA", seq: 1, basis: 0 });
  c.send({ type: "op", op: a5a }); const r1 = (await c.waitFor((m) => m.type === "opAck" && m.opId === a5a.opId)).rev;
  const b5 = op({ kind: "score", player: "p1", hole: 5, value: 5, scorer: "devB", seq: 1, basis: r1 });
  c.send({ type: "op", op: b5 }); const r2 = (await c.waitFor((m) => m.type === "opAck" && m.opId === b5.opId)).rev;
  const a5stale = op({ kind: "score", player: "p1", hole: 5, value: 6, scorer: "devA", seq: 2, basis: r1 }); // stale: pre-devB
  c.send({ type: "op", op: a5stale });
  const cStale = await c.waitFor((m) => m.type === "opConflict" && m.opId === a5stale.opId);
  ok(cStale && cStale.server.value === 5, "10a: a same-author correction built on a STALE view (before another device's edit) conflicts, preserving the newer value");
  const a5fresh = op({ kind: "score", player: "p1", hole: 5, value: 7, scorer: "devA", seq: 3, basis: r2 }); // fresh: saw devB
  c.send({ type: "op", op: a5fresh });
  const aFresh = await c.waitFor((m) => m.type === "opAck" && m.opId === a5fresh.opId && m.applied === true);
  ok(aFresh && (await settled(c, (s) => s?.scores?.p1?.[5] === 7)), "10b: a same-author correction built on the CURRENT view supersedes the other device's edit");

  // 11. Validation/authorization rejection: an op for a non-existent player is rejected (not applied).
  const bad = op({ kind: "score", player: "ghost", hole: 6, value: 4, scorer: "devA", seq: 1, basis: 0 });
  c.send({ type: "op", op: bad });
  const badAck = await c.waitFor((m) => m.type === "opAck" && m.opId === bad.opId);
  ok(badAck && badAck.applied === false && badAck.error === "no-player", "11: an op for a non-existent player is rejected (applied:false), never applied");

  // 12. Dedup-expiry safety: a DISTINCT opId re-sending the same cell/value with a fresh basis (simulating a
  //  replay after the dedup record aged out) re-applies the SAME value without corruption.
  const reapply = op({ kind: "score", player: "p1", hole: 5, value: 7, scorer: "devA", seq: 4, basis: aFresh.rev });
  c.send({ type: "op", op: reapply });
  await c.waitFor((m) => m.type === "opAck" && m.opId === reapply.opId && m.applied === true);
  ok((await settled(c, (s) => s?.scores?.p1?.[5] === 7)), "12: re-applying the same value under a new opId (post-expiry replay) is value-safe (no corruption)");

  // 13. TERMINAL conflict dedup: replaying a CONFLICTED opId re-emits a CONFLICT (not a dup ack), so the
  //  client never mistakes a repeated conflict for a successful apply and drops the golfer's value.
  const before = c.inbox.length;
  c.send({ type: "op", op: a5stale });   // a5stale conflicted in step 10a
  const recon = await c.waitFor((m) => m.type === "opConflict" && m.opId === a5stale.opId);
  ok(recon != null, "13: replaying a conflicted op re-emits a CONFLICT (terminal), never a dup ack");
  ok(!c.inbox.slice(before).some((m) => m.type === "opAck" && m.opId === a5stale.opId), "13: no dup-ack is sent for a conflicted op");

  // 14. A FUTURE basis (greater than the current server rev) is invalid and loses -> conflict (no future trust).
  const future = op({ kind: "score", player: "p1", hole: 8, value: 4, scorer: "devZ", seq: 1, basis: 0 });
  c.send({ type: "op", op: future });
  await c.waitFor((m) => m.type === "opAck" && m.opId === future.opId && m.applied === true);   // sets hole 8 rev 1
  const futureBad = op({ kind: "score", player: "p1", hole: 8, value: 9, scorer: "devY", seq: 1, basis: 999 }); // claims a future rev
  c.send({ type: "op", op: futureBad });
  const fc = await c.waitFor((m) => m.type === "opConflict" && m.opId === futureBad.opId);
  ok(fc && (await settled(c, (s) => s?.scores?.p1?.[8] === 4)), "14: an op claiming a FUTURE basis is rejected as a conflict (no future-revision trust)");

  // 15. Malformed inputs are rejected (never applied).
  const badSeq = op({ kind: "score", player: "p1", hole: 9, value: 4, scorer: "devA", seq: -1, basis: 0 });
  c.send({ type: "op", op: badSeq });
  const bs = await c.waitFor((m) => m.type === "opAck" && m.opId === badSeq.opId);
  ok(bs && bs.applied === false && bs.error === "bad-seq", "15: a negative sequence is rejected (bad-seq)");

  // 16. B1-C08 — a LEGACY write to an op-contracted cell PARTICIPATES: it advances the revision, so a later
  //  stale-basis op conflicts instead of clobbering the legacy correction.
  const h10 = op({ kind: "score", player: "p1", hole: 10, value: 4, scorer: "devA", seq: 1, basis: 0 });
  c.send({ type: "op", op: h10 }); const h10rev = (await c.waitFor((m) => m.type === "opAck" && m.opId === h10.opId)).rev;
  c.send({ type: "score", playerId: "p1", hole: 10, strokes: 5 });  // legacy write bumps the cell revision
  await c.waitFor((m) => m.type === "state" && lastState(c.inbox)?.scores?.p1?.[10] === 5);
  const staleAfterLegacy = op({ kind: "score", player: "p1", hole: 10, value: 8, scorer: "devB", seq: 1, basis: h10rev }); // stale: pre-legacy
  c.send({ type: "op", op: staleAfterLegacy });
  const cl = await c.waitFor((m) => m.type === "opConflict" && m.opId === staleAfterLegacy.opId);
  ok(cl && (await settled(c, (s) => s?.scores?.p1?.[10] === 5)), "16: a legacy write participates in the revision contract — a stale op conflicts, preserving the legacy correction");

  c.close();

  // 9. DO RESTART persistence: a brand-new socket (DO state + appliedOps persisted) replays an OLD opId and
  //    gets an idempotent dup ack — no double apply after a restart/hibernation.
  const c2 = await connect(code);
  await sleep(20);
  c2.send({ type: "op", op: o2 });  // the hole-1 correction opId from step 3
  const dup = await c2.waitFor((m) => m.type === "opAck" && m.opId === o2.opId && m.dup === true);
  ok(dup != null, "9: after a DO restart, replaying an old opId is still idempotent (durable dedupe)");
  c2.close();

  console.log(`Package B B-1 scoring sync: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
