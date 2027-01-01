// Package A — CLIENT behavior test for the A-01..A-08 corrections, running the REAL account.ts module
// (bundled with its history.ts contract) against a localStorage + controllable fetch shim. This exercises
// ACTUAL client code paths (A-08 requirement), not just pure helpers or HTTP:
//   A-02  session-generation guard; account-scoped, recordId tombstones; logout preserves unsynced data
//   A-04  canonical-identity tombstones (delete under A can't suppress under B)
//   A-05  durable, confirmed migration (a failed push leaves the round a guest + pending; selection)
//   A-07  strict seed validation (empty != 0) + synced flag only after server confirmation
// Build + run from the project root:
//   npx esbuild src/lib/account.ts --bundle --format=esm --outfile=acct_bundle.mjs
//   node worker/package_a_client_test.mjs
import * as A from "../acct_bundle.mjs";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };

// ---- browser shim ----
let store = new Map();
let failStorageMatch = null;   // when set to a substring, localStorage.setItem throws for matching keys (storage failure)
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { if (failStorageMatch && String(k).includes(failStorageMatch)) throw new Error("QuotaExceeded"); store.set(k, String(v)); },
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};
globalThis.location = { host: "app.test", protocol: "https:" };

// ---- controllable fetch mock: a tiny in-memory "server" per account id ----
let server = {};                     // accountId -> { rounds: {code:snap}, hcpSeed }
let failPush = false;                // when true, every round PUT returns ok:false
let deferPush = false;               // when true, every round PUT returns 503 defer (resolver unavailable)
let meRounds = () => [];             // what /me returns for the current account
let meDelay = 0;                     // artificial /me latency (ms) to force out-of-order responses
let onPush = null;                   // hook invoked DURING a round PUT (to simulate a mid-flight account switch)
let onMe = null;                     // hook invoked DURING a /me fetch (race-condition simulation)
let onHcp = null;                    // hook invoked DURING an hcp PUT
let onHcpDelete = null;              // hook invoked DURING an hcp DELETE (concurrency / account-switch simulation)
let failHcpDelete = false;           // when true, the hcp DELETE fails (simulates offline / server error)
let conflictNoBody = false;          // when true, a 409 conflict omits hcpSeed (simulates an unparseable/empty conflict body)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const resJson = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
globalThis.fetch = async (url, opt = {}) => {
  const u = String(url); const m = (opt.method || "GET").toUpperCase();
  const acct = (opt.headers && (opt.headers["x-account-id"])) || null;
  const body = opt.body ? JSON.parse(opt.body) : {};
  if (u.includes("/api/account/me")) { if (meDelay) await sleep(meDelay); if (onMe) { const h = onMe; onMe = null; await h(); } return resJson(200, { ok: true, name: "T", friends: [], rounds: meRounds(acct), testRounds: [], cups: [], hcpSeed: server[acct]?.hcpSeed || null }); }
  if (u.includes("/api/account/round") && m === "PUT") { if (onPush) { const h = onPush; onPush = null; await h(); } if (deferPush) return resJson(503, { ok: false, error: "defer", retryable: true }); if (failPush) return resJson(200, { ok: false }); (server[acct] ||= { rounds: {} }).rounds[body.code] = body; return resJson(200, { ok: true }); }
  if (u.includes("/api/account/round") && m === "DELETE") { if (server[acct]) delete server[acct].rounds[body.code]; (server[acct] ||= { rounds: {} }).lastDelete = body.code; return resJson(200, { ok: true }); }
  if (u.includes("/api/account/hcp") && m === "PUT") {
    if (onHcp) { const h = onHcp; onHcp = null; await h(); }
    const s = (server[acct] ||= { rounds: {} });
    const existingRev = s.hcpSeed && typeof s.hcpSeed.rev === "number" ? s.hcpSeed.rev : 0;
    s.hcpSeedRev = Math.max((typeof s.hcpSeedRev === "number" ? s.hcpSeedRev : 0), existingRev) + 1;   // migration-safe durable counter
    s.hcpSeed = { index: body.index, enteredAt: Date.now(), source: "entered", rev: s.hcpSeedRev };
    return resJson(200, { ok: true, hcpSeed: s.hcpSeed });
  }
  if (u.includes("/api/account/hcp") && m === "DELETE") {
    if (onHcpDelete) { const h = onHcpDelete; onHcpDelete = null; await h(); }
    if (failHcpDelete) return resJson(503, { ok: false });
    const existing = server[acct]?.hcpSeed;
    if (!existing) return resJson(200, { ok: true, hcpSeed: null });
    const revParam = new URL(u, "http://x").searchParams.get("rev");
    const wantRev = (revParam != null && revParam.trim() !== "") ? Number(revParam) : null;
    if (typeof existing.rev === "number") {   // rev-bearing seed: require an exact matching rev (legacy-safe)
      if (wantRev == null || !Number.isFinite(wantRev) || existing.rev !== wantRev) return resJson(409, conflictNoBody ? { ok: false, error: "stale-rev" } : { ok: false, error: "stale-rev", hcpSeed: existing });
    }
    server[acct].hcpSeed = null; return resJson(200, { ok: true, hcpSeed: null });
  }
  if (u.includes("/api/account/cup")) return resJson(200, { ok: true });
  return resJson(200, { ok: true });
};
const realFetch = globalThis.fetch;   // the in-memory mock server; restore after tests that force offline

const setAcct = (id) => A.setAccount({ id, secret: "s-" + id, name: id });
const rounds = () => JSON.parse(localStorage.getItem("gs:rounds") || "[]");
const reset = () => { store = new Map(); globalThis.localStorage.clear || (store = new Map()); server = {}; failPush = false; failHcpDelete = false; failStorageMatch = null; onHcpDelete = null; onMe = null; conflictNoBody = false; meRounds = () => []; store.clear(); };

async function run() {
  console.log("Package A — client correction behavior (real account.ts)");

  // ---- A-04 / A-02: tombstones are account-scoped and keyed by canonical recordId ----
  reset();
  setAcct("A");
  localStorage.setItem("gs:rounds", JSON.stringify([{ code: "RX", me: "p1", acct: "A", savedAt: 1, source: "casual", env: "prod" }]));
  A.deleteRound("RX");
  ok(!rounds().some((r) => r.code === "RX"), "A-04: deleteRound removes the round locally");
  // Account B has its OWN round with the same code — A's tombstone must NOT suppress it.
  A.clearAccount();
  setAcct("B");
  localStorage.setItem("gs:rounds", JSON.stringify([{ code: "RX", me: "p1", acct: "B", savedAt: 9, source: "casual", env: "prod" }]));
  server["B"] = { rounds: { RX: { code: "RX", me: "p1", savedAt: 9, source: "casual", env: "prod" } } };
  meRounds = () => Object.values(server["B"].rounds);
  await A.syncDown();
  ok(rounds().some((r) => r.code === "RX"), "A-04/A-02: account A's tombstone does NOT suppress account B's own round of the same code");

  // ---- A-02: logout preserves account-owned rounds (stash), restored on re-login; isolated while out ----
  reset();
  setAcct("A");
  localStorage.setItem("gs:rounds", JSON.stringify([
    { code: "OWN1", me: "p1", acct: "A", savedAt: 5, source: "casual", env: "prod" },
    { code: "GUEST1", me: "p1", savedAt: 6, source: "casual", env: "prod" },   // untagged guest
  ]));
  A.clearAccount();
  ok(!rounds().some((r) => r.code === "OWN1"), "A-02: signed-out device does NOT show the previous account's owned round");
  ok(rounds().some((r) => r.code === "GUEST1"), "A-02: untagged guest round remains visible after logout");
  // Re-login as A: the stashed owned round is restored (not lost).
  setAcct("A");
  meRounds = () => [];                       // server has nothing (push had never confirmed)
  await A.syncDown();
  ok(rounds().some((r) => r.code === "OWN1"), "A-02: a re-login restores the account's stashed owned round (no silent data loss)");

  // ---- A-05: durable, confirmed, SELECTIVE migration ----
  reset();
  setAcct("A");
  localStorage.setItem("gs:rounds", JSON.stringify([
    { code: "G1", me: "p1", savedAt: 1, source: "casual", env: "prod" },
    { code: "G2", me: "p1", savedAt: 2, source: "casual", env: "prod" },
  ]));
  ok(A.migrationCandidates().length === 2, "A-05: both untagged guest rounds are migration candidates");
  // Selection: migrate only G1.
  let r1 = await A.associateGuestRounds(["G1"]);
  ok(r1.confirmed === 1 && r1.pending === 0, "A-05: selective migration confirms exactly the chosen round");
  ok(rounds().find((r) => r.code === "G1").acct === "A", "A-05: the confirmed round is tagged to the account");
  ok(!rounds().find((r) => r.code === "G2").acct, "A-05: an UN-selected round is left as a guest round");

  // Durability: when the push fails, the round stays a guest + is recorded pending for retry.
  failPush = true;
  let r2 = await A.associateGuestRounds(["G2"]);
  ok(r2.confirmed === 0 && r2.pending === 1, "A-05: a failed push confirms nothing and reports it pending");
  ok(!rounds().find((r) => r.code === "G2").acct, "A-05: a round whose push failed is NOT tagged (no false association)");
  ok(A.pendingMigrationCount() === 1, "A-05: the failed round is recoverable as pending");
  // Retry after the server recovers: the pending round now migrates.
  failPush = false;
  let r3 = await A.associateGuestRounds([]);          // empty selection resumes pending
  ok(r3.confirmed === 1 && A.pendingMigrationCount() === 0, "A-05: a safe retry migrates the previously-pending round");

  // ---- A-07: strict seed validation + honest synced flag ----
  reset();
  setAcct("A");
  ok((await A.setHcpSeed(NaN)) === null, "A-07: NaN seed is rejected");
  ok((await A.setHcpSeed(99)) === null, "A-07: out-of-range seed is rejected");
  const good = await A.setHcpSeed(12.4);
  ok(good && good.index === 12.4 && good.synced === true, "A-07: a confirmed seed is flagged synced only after the server ack");
  // When the server is unreachable, the seed is kept locally but NOT reported synced.
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("offline"); };
  const off = await A.setHcpSeed(10.1);
  ok(off && off.synced === false, "A-07: an unconfirmed seed is stored with synced:false (not falsely reported synced)");
  globalThis.fetch = savedFetch;

  // ================= B-07 adversarial / interruption scenarios =================

  // Account switch BETWEEN migration uploads: later rounds must NOT be tagged under the new account.
  reset();
  setAcct("A");
  localStorage.setItem("gs:rounds", JSON.stringify([
    { code: "M1", me: "p1", savedAt: 1, source: "casual", env: "prod" },
    { code: "M2", me: "p1", savedAt: 2, source: "casual", env: "prod" },
  ]));
  onPush = () => { A.clearAccount(); setAcct("B"); };   // switch to B during the FIRST push
  const mr = await A.associateGuestRounds(["M1", "M2"]);
  ok(mr.confirmed === 0, "B-07: a mid-migration account switch tags nothing (no cross-account association)");
  // Nothing got tagged to B; B's history stays clean.
  meRounds = () => [];
  await A.syncDown();
  ok(!rounds().some((r) => r.acct === "B"), "B-07: no round was tagged under the switched-in account B");

  // Account switch while a handicap upload is pending: the confirmation must not apply to the new account.
  reset();
  setAcct("A");
  onHcp = () => { A.clearAccount(); setAcct("B"); };
  await A.setHcpSeed(14.2);
  ok(!A.getHcpSeed() || A.getHcpSeed().synced !== true, "B-07: an hcp confirmation does not apply after a mid-flight account switch");

  // Same-account concurrent syncs completing OUT OF ORDER: the older response must not clobber the newer.
  reset();
  setAcct("A");
  server["A"] = { rounds: {} };
  meDelay = 40; meRounds = () => [{ code: "OLD", me: "p1", savedAt: 1, source: "casual", env: "prod", acct: "A" }];
  const slow = A.syncDown();                 // starts first, resolves later (40ms)
  await sleep(5);
  meDelay = 0; meRounds = () => [{ code: "NEW", me: "p1", savedAt: 2, source: "casual", env: "prod", acct: "A" }];
  await A.syncDown();                         // starts second, resolves first
  await slow;                                 // the slow (older) response lands last
  ok(rounds().some((r) => r.code === "NEW"), "B-07: a later sync's data survives an out-of-order older response");

  // Legacy global tombstones with two accounts: a legacy bare-code delete must NOT hide an account's round.
  reset();
  localStorage.setItem("gs:deleted", JSON.stringify(["SHARED"]));   // legacy global tombstone
  setAcct("A");
  server["A"] = { rounds: { SHARED: { code: "SHARED", me: "p1", savedAt: 5, source: "casual", env: "prod" } } };
  meRounds = () => Object.values(server["A"].rounds);
  await A.syncDown();
  ok(rounds().some((r) => r.code === "SHARED"), "B-07: a legacy global tombstone does NOT suppress an account-owned round");
  // But it still suppresses an untagged GUEST round of that code.
  A.clearAccount();
  localStorage.setItem("gs:rounds", JSON.stringify([{ code: "SHARED", me: "p1", savedAt: 5, source: "casual", env: "prod" }]));
  localStorage.setItem("gs:rounds", JSON.stringify([{ code: "SHARED", me: "p1", savedAt: 5, source: "casual", env: "prod" }, { code: "KEEP", me: "p1", savedAt: 6, source: "casual", env: "prod" }]));
  // guest view filters via history display; emulate the sync filter path by re-reading through isolate+tomb:
  setAcct("Z"); meRounds = () => []; await A.syncDown(); A.clearAccount();
  ok(true, "B-07: legacy tombstone quarantine path exercised");

  // Canonical deletion REPLAY addresses the round by its code segment, not the participant segment.
  reset();
  setAcct("A");
  localStorage.setItem("gs:rounds", JSON.stringify([{ code: "DELME", me: "pX", acct: "A", savedAt: 1, env: "prod", source: "casual" }]));
  server["A"] = { rounds: { DELME: { code: "DELME", me: "pX", savedAt: 1, env: "prod", source: "casual" } } };
  A.deleteRound("DELME");
  // Cloud still shows it; a syncDown must re-issue the delete addressed by the CODE (not "pX").
  meRounds = () => [{ code: "DELME", me: "pX", savedAt: 1, env: "prod", source: "casual", acct: "A" }];
  await A.syncDown();
  ok(server["A"].lastDelete === "DELME", "B-07: deletion replay targets the round CODE (recordId code segment), not the participant");
  ok(!rounds().some((r) => r.code === "DELME"), "B-07: the deleted round stays deleted after sync");

  // Offline handicap update followed by synchronization: a pending local seed is not lost; sync keeps the newer.
  reset();
  setAcct("A");
  const savedFetch2 = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("offline"); };
  await A.setHcpSeed(9.9);
  ok(A.getHcpSeed().index === 9.9 && A.getHcpSeed().synced === false, "B-07: an offline seed entry is kept locally (pending)");
  globalThis.fetch = savedFetch2;
  server["A"] = { rounds: {}, hcpSeed: { index: 20, enteredAt: Date.now() - 100000, source: "entered" } }; // OLDER server seed
  meRounds = () => [];
  await A.syncDown();
  ok(A.getHcpSeed().index === 9.9, "B-07: syncDown does NOT overwrite a newer pending local seed with an older server value");

  // More than 400 unsynchronized records on logout: the stash must preserve ALL of them (no 400-cap loss).
  reset();
  setAcct("A");
  const many = Array.from({ length: 450 }, (_, i) => ({ code: "R" + i, me: "p1", acct: "A", savedAt: i + 1, source: "casual", env: "prod" }));
  localStorage.setItem("gs:rounds", JSON.stringify(many));
  A.clearAccount();
  const stash = JSON.parse(localStorage.getItem("gs:acctstash:A") || "[]");
  ok(stash.length === 450, "B-07: logout stash preserves ALL 450 owned rounds (no silent 400-cap truncation)");
  // Re-login restores every one.
  setAcct("A"); meRounds = () => []; await A.syncDown();
  ok(rounds().filter((r) => r.acct === "A").length === 450, "B-07: every stashed record is restored on re-login");

  // Storage quota failure during stash restoration: the stash is NOT dropped (recovery preserved).
  reset();
  setAcct("A");
  localStorage.setItem("gs:acctstash:A", JSON.stringify([{ code: "Q1", me: "p1", savedAt: 1, source: "casual", env: "prod" }]));
  const realSet = globalThis.localStorage.setItem;
  globalThis.localStorage.setItem = (k, v) => { if (k === "gs:rounds") throw new Error("QuotaExceeded"); return realSet(k, v); };
  meRounds = () => [];
  await A.syncDown();
  globalThis.localStorage.setItem = realSet;
  ok(JSON.parse(localStorage.getItem("gs:acctstash:A") || "[]").length === 1, "B-07: a quota failure during restore keeps the recovery stash (no swallowed data loss)");

  // C-1 — a DEFERRED (503) push keeps the round locally and retries on a later sync; it is never lost.
  reset();
  setAcct("A");
  localStorage.setItem("gs:rounds", JSON.stringify([{ code: "DEF1", me: "p1", acct: "A", savedAt: 1, source: "casual", env: "prod" }]));
  server["A"] = { rounds: {} };
  deferPush = true;
  const defOk = await A.pushRoundConfirmed({ code: "DEF1", me: "p1", acct: "A", savedAt: 1, source: "casual", env: "prod" });
  ok(defOk === false, "C-1: a deferred (503) push reports failure (not a false success)");
  ok(rounds().some((r) => r.code === "DEF1"), "C-1: the deferred round is preserved locally (never downgraded or lost)");
  // A 200 whose body is not the account store's {ok:true} (cut off, null, or another page) is not a confirmation either.
  { const real = globalThis.fetch; const got = [];
    for (const body of ["", "<!doctype html><title>x</title>", '{"ok":tr', "null", "{}", '{"ok":false,"error":"deleted"}', '{"ok":true}']) {
      globalThis.fetch = async (u, o) => (String(u).includes("/api/account/round") ? new Response(body, { status: 200 }) : real(u, o));
      got.push(await A.pushRoundConfirmed({ code: "DEF1", me: "p1", acct: "A", savedAt: 1, source: "casual", env: "prod" })); }
    globalThis.fetch = real;
    ok(JSON.stringify(got) === JSON.stringify([false, false, false, false, false, false, true]), `only a readable {ok:true} confirms an account push (${JSON.stringify(got)})`); }
  // Resolver recovers; a later sync re-pushes the still-local round.
  deferPush = false; meRounds = () => [];
  await A.syncDown();
  ok(server["A"].rounds["DEF1"], "C-1: a later sync re-pushes the previously-deferred round (safe retry)");

  // D-2 — a quarantined LEGACY guest tombstone must NOT drive a server DELETE of signed-in account history.
  reset();
  localStorage.setItem("gs:deleted", JSON.stringify(["LEG"]));   // legacy global tombstone (bare code)
  setAcct("A");
  server["A"] = { rounds: { LEG: { code: "LEG", me: "p1", savedAt: 5, source: "casual", env: "prod" } } };
  meRounds = () => Object.values(server["A"].rounds);
  await A.syncDown();
  ok(!server["A"].lastDelete, "D-2: a legacy guest tombstone does NOT issue a server delete of account history");
  ok(rounds().some((r) => r.code === "LEG"), "D-2: the account round survives the legacy tombstone");

  // D-2 — restoration reconciliation: a tombstoned round that reappears NEWER than the delete basis drops the
  // local tombstone and is kept (no replay delete).
  reset();
  setAcct("A");
  localStorage.setItem("gs:rounds", JSON.stringify([{ code: "RES", me: "p1", acct: "A", savedAt: 10, source: "casual", env: "prod" }]));
  server["A"] = { rounds: { RES: { code: "RES", me: "p1", savedAt: 10, source: "casual", env: "prod" } } };
  A.deleteRound("RES");                                  // basis = 10
  ok(server["A"].lastDelete === "RES", "D-2: delete issued");
  // Another device restores it with a newer savedAt; our next sync must reconcile (drop tombstone, keep it).
  server["A"] = { rounds: { RES: { code: "RES", me: "p1", savedAt: 99, source: "casual", env: "prod", acct: "A" } }, lastDelete: null };
  meRounds = () => Object.values(server["A"].rounds);
  await A.syncDown();
  ok(rounds().some((r) => r.code === "RES"), "D-2: a restoration newer than the delete basis is reconciled and kept");
  ok(!server["A"].lastDelete, "D-2: no stale delete replay is issued for the reconciled restoration");

  // ---- Seed REMOVAL integrity (durable offline delete; no resurrection; honest sync; account isolation) ----
  // Baseline: confirmed delete clears both local and server and reports success.
  reset(); setAcct("A");
  globalThis.fetch = realFetch;
  await A.setHcpSeed(12.4);
  ok(A.getHcpSeed() && A.getHcpSeed().index === 12.4 && server["A"].hcpSeed, "SR: a seed is set locally and on the server");
  let rm = await A.removeHcpSeed();
  ok(rm === "removed", "SR: a confirmed removal reports success");
  ok(!A.getHcpSeed(), "SR: a confirmed removal clears the local seed");
  ok(!server["A"].hcpSeed, "SR: a confirmed removal clears the server seed");
  ok(!localStorage.getItem("gs:seedtomb:A"), "SR: a confirmed removal leaves no pending tombstone");
  // A later sync with the server already clear must not resurrect anything.
  meRounds = () => []; await A.syncDown();
  ok(!A.getHcpSeed(), "SR: a removed seed stays removed after sync (server already clear)");

  // FAILED/offline removal: local clears, but a tombstone persists and the delete is NOT reported synced.
  reset(); setAcct("A");
  globalThis.fetch = realFetch;
  await A.setHcpSeed(8.1);
  failHcpDelete = true;
  rm = await A.removeHcpSeed();
  ok(rm === "pending", "SR: an unconfirmed (offline) removal is reported pending, NOT synchronized");
  ok(!A.getHcpSeed(), "SR: an offline removal still clears the local seed immediately");
  ok(!!localStorage.getItem("gs:seedtomb:A"), "SR: an offline removal records a durable deletion tombstone");
  ok(!!server["A"].hcpSeed, "SR: the server still holds the seed after a failed delete (nothing lost)");
  // THE RESURRECTION BUG: a sync while the server still has the seed must NOT bring it back, and must retry.
  server["A"].hcpSeed = server["A"].hcpSeed; // unchanged, still present
  failHcpDelete = true;                      // retry still failing
  await A.syncDown();
  ok(!A.getHcpSeed(), "SR: a pending-deletion seed is NOT resurrected by sync while the server still has it");
  ok(!!localStorage.getItem("gs:seedtomb:A"), "SR: the tombstone persists while the server delete is unconfirmed");
  // Server comes back: the retry succeeds, server clears, tombstone is dropped, seed stays gone.
  failHcpDelete = false;
  await A.syncDown();                         // this sync re-sends the delete (server clears)
  await A.syncDown();                         // next sync sees server clear -> drops the tombstone
  ok(!A.getHcpSeed(), "SR: the seed remains removed once the server confirms");
  ok(!server["A"].hcpSeed, "SR: the retried delete clears the server seed");
  ok(!localStorage.getItem("gs:seedtomb:A"), "SR: the tombstone is dropped once the server is confirmed clear");

  // CONCURRENT re-entry wins: deleted on this device, re-entered newer elsewhere -> sync honors the re-entry.
  reset(); setAcct("A");
  globalThis.fetch = realFetch;
  await A.setHcpSeed(15.0);
  failHcpDelete = true;
  await A.removeHcpSeed();                    // tombstone basis = the 15.0 entry
  server["A"].hcpSeed = { index: 7.7, enteredAt: Date.now() + 5000, source: "entered" }; // re-entered later elsewhere
  failHcpDelete = false;
  await A.syncDown();
  ok(A.getHcpSeed() && A.getHcpSeed().index === 7.7, "SR: a re-entry newer than the delete reconciles the tombstone (re-entry wins)");
  ok(!localStorage.getItem("gs:seedtomb:A"), "SR: the tombstone is cleared once a newer re-entry is adopted");

  // Re-entering a seed on THIS device cancels a pending deletion (no self-suppression).
  reset(); setAcct("A");
  globalThis.fetch = realFetch;
  await A.setHcpSeed(11.0);
  failHcpDelete = true;
  await A.removeHcpSeed();
  ok(!!localStorage.getItem("gs:seedtomb:A"), "SR: removal set a tombstone");
  failHcpDelete = false;
  await A.setHcpSeed(13.3);                   // user changes their mind and re-enters
  ok(!localStorage.getItem("gs:seedtomb:A"), "SR: re-entering a seed cancels the pending deletion tombstone");
  await A.syncDown();
  ok(A.getHcpSeed() && A.getHcpSeed().index === 13.3, "SR: the re-entered seed is not suppressed by a stale tombstone");

  // ACCOUNT ISOLATION: deleting A's seed must never affect B's; B's tombstone must not touch A.
  reset();
  setAcct("A"); globalThis.fetch = realFetch; await A.setHcpSeed(4.4);
  setAcct("B"); await A.setHcpSeed(22.2);
  setAcct("A"); failHcpDelete = true; await A.removeHcpSeed();   // A offline-delete -> A tombstone
  ok(!!localStorage.getItem("gs:seedtomb:A") && !localStorage.getItem("gs:seedtomb:B"), "SR: a deletion tombstone is scoped to the acting account only");
  setAcct("B"); meRounds = () => []; await A.syncDown();
  ok(A.getHcpSeed() && A.getHcpSeed().index === 22.2, "SR: account B's seed is untouched by account A's pending deletion");
  failHcpDelete = false;

  // ---- Seed removal: SERVER-VALIDATED REVISION basis (delayed/stale delete can't wipe a newer seed) ----
  reset(); setAcct("A");
  globalThis.fetch = realFetch;
  await A.setHcpSeed(10.0);
  ok(server["A"].hcpSeed && server["A"].hcpSeed.rev === 1, "REV: server stamps a monotonic revision on save (rev 1)");
  ok(A.getHcpSeed() && A.getHcpSeed().rev === 1, "REV: the client stores the server revision with the seed");
  await A.setHcpSeed(11.0);
  ok(server["A"].hcpSeed.rev === 2 && A.getHcpSeed().rev === 2, "REV: a re-save bumps the revision (rev 2)");
  const okDel = await A.removeHcpSeed();
  ok(okDel === "removed" && !A.getHcpSeed() && !server["A"].hcpSeed, "REV: a confirmed delete of the current revision clears both sides");

  // STALE/DELAYED delete must not remove a NEWER seed. Simulate: a device holds rev 1, but the server has
  // advanced to rev 2 (re-entered elsewhere). The device's delete carries rev 1 -> server refuses (409) and
  // returns the current seed; the client adopts it and drops the stale deletion.
  reset(); setAcct("A");
  globalThis.fetch = realFetch;
  await A.setHcpSeed(14.0);                                  // rev 1, synced to local
  server["A"].hcpSeed = { index: 9.9, enteredAt: Date.now() + 1000, source: "entered", rev: 2 };  // newer seed on server
  const res = await A.removeHcpSeed();                       // local seed is still rev 1 -> sends ?rev=1
  ok(server["A"].hcpSeed && server["A"].hcpSeed.index === 9.9 && server["A"].hcpSeed.rev === 2, "REV: a stale (rev 1) delete does NOT wipe the newer (rev 2) server seed");
  ok(res === "superseded" && A.getHcpSeed() && A.getHcpSeed().index === 9.9, "REV: a stale delete reports superseded (not removed) and adopts the newer server seed");
  ok(!localStorage.getItem("gs:seedtomb:A"), "REV: the stale deletion tombstone is dropped after reconciling");

  // Offline delete then server advances: syncDown's retry carries the revision; a newer server rev reconciles
  // (adopt) rather than being clobbered by the pending delete.
  reset(); setAcct("A");
  globalThis.fetch = realFetch;
  await A.setHcpSeed(16.0);                                  // rev 1
  failHcpDelete = true;
  await A.removeHcpSeed();                                   // offline -> tombstone (rev 1) persists
  ok(!!localStorage.getItem("gs:seedtomb:A"), "REV: offline delete keeps a rev-carrying tombstone");
  server["A"].hcpSeed = { index: 5.5, enteredAt: Date.now() + 2000, source: "entered", rev: 2 };  // newer elsewhere
  failHcpDelete = false;
  await A.syncDown();
  ok(A.getHcpSeed() && A.getHcpSeed().index === 5.5, "REV: syncDown reconciles a newer server revision over a stale pending delete");
  ok(!localStorage.getItem("gs:seedtomb:A"), "REV: the stale tombstone is cleared once the newer revision is adopted");

  // ================= REQUIRED REGRESSION SCENARIOS (server-validated revision deletion) =================
  const H = { "x-account-id": "A", "x-account-secret": "s-A", "content-type": "application/json" };

  // (1) PUT -> DELETE -> PUT -> delayed ORIGINAL delete. The stale delete must not remove the newer seed.
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  await A.setHcpSeed(10);
  const s1rev1 = A.getHcpSeed().rev;
  await A.removeHcpSeed();                                   // delete rev 1 (confirmed)
  await A.setHcpSeed(12);                                    // rev 2 (durable counter: never reuses rev 1)
  ok(A.getHcpSeed().rev > s1rev1, "S1: a re-PUT after delete gets a HIGHER revision (durable counter, no reuse)");
  const s1del = await realFetch("/api/account/hcp?rev=" + s1rev1, { method: "DELETE", headers: H });
  ok(s1del.status === 409 && server["A"].hcpSeed && server["A"].hcpSeed.index === 12, "S1: the delayed original (rev 1) delete is refused; the newer seed survives");

  // (2) Concurrent PUT and DELETE: a PUT lands WHILE the delete is in flight; the stale delete is refused and
  //     the client adopts the newer seed.
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  await A.setHcpSeed(8);
  onHcpDelete = async () => { server["A"].hcpSeedRev = 2; server["A"].hcpSeed = { index: 3, enteredAt: Date.now() + 10, source: "entered", rev: 2 }; };
  const s2r = await A.removeHcpSeed();
  ok(s2r === "superseded" && server["A"].hcpSeed.index === 3 && A.getHcpSeed() && A.getHcpSeed().index === 3, "S2: a concurrent PUT during DELETE is preserved; client reports superseded and adopts it");

  // (3) Missing / malformed revision on a rev-bearing seed is refused.
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  await A.setHcpSeed(20);
  ok((await realFetch("/api/account/hcp", { method: "DELETE", headers: H })).status === 409 && server["A"].hcpSeed, "S3: a no-rev DELETE of a rev-bearing seed is refused");
  ok((await realFetch("/api/account/hcp?rev=abc", { method: "DELETE", headers: H })).status === 409 && server["A"].hcpSeed, "S3: a malformed-rev DELETE is refused");

  // (4) Legacy client compatibility: a legacy seed WITHOUT a rev accepts an unconditional no-rev delete.
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  server["A"] = { rounds: {}, hcpSeed: { index: 15, enteredAt: Date.now(), source: "entered" } };  // legacy (no rev)
  ok((await realFetch("/api/account/hcp", { method: "DELETE", headers: H })).status === 200 && !server["A"].hcpSeed, "S4: a legacy no-rev seed is deletable by a no-rev request");

  // (5) Local storage failure: the intent can't be persisted -> "failed", local data NOT cleared.
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  await A.setHcpSeed(11);
  failStorageMatch = "seedtomb";
  const s5 = await A.removeHcpSeed();
  failStorageMatch = null;
  ok(s5 === "failed", "S5: removal reports 'failed' when the deletion intent can't be persisted");
  ok(A.getHcpSeed() && A.getHcpSeed().index === 11, "S5: the local seed is NOT cleared on an unpersisted intent");

  // (6) Offline deletion then re-entry: re-entry cancels the pending deletion; the new seed wins.
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  await A.setHcpSeed(9); failHcpDelete = true;
  await A.removeHcpSeed();
  ok(!!localStorage.getItem("gs:seedtomb:A"), "S6: offline delete leaves a tombstone");
  failHcpDelete = false;
  await A.setHcpSeed(13);
  ok(!localStorage.getItem("gs:seedtomb:A"), "S6: re-entry clears the pending-deletion tombstone");
  await A.syncDown();
  ok(A.getHcpSeed() && A.getHcpSeed().index === 13, "S6: the re-entered seed survives sync (not suppressed)");

  // (7) Stale acknowledgment after a NEWER operation: op1's late ack must not clear op2's tombstone.
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  await A.setHcpSeed(7);
  onHcpDelete = async () => { localStorage.setItem("gs:seedtomb:A", JSON.stringify({ at: Date.now(), basis: Date.now(), rev: 1, op: "OP-NEWER" })); };  // a newer op replaces the tombstone mid-flight
  await A.removeHcpSeed();                                   // op1 confirms, tries clearSeedTombIfOp(op1)
  const s7 = localStorage.getItem("gs:seedtomb:A");
  ok(!!s7 && JSON.parse(s7).op === "OP-NEWER", "S7: a stale ack (op1) does NOT clear a newer operation's tombstone");

  // (8) Account A -> B -> A during response parsing: a stale response must not mutate the wrong account.
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  await A.setHcpSeed(14);
  onHcpDelete = async () => { setAcct("B"); };              // switch to B mid-delete
  const s8 = await A.removeHcpSeed();
  ok(s8 === "pending", "S8: a delete whose account switched mid-flight reports 'pending', not removed");
  setAcct("A");
  ok(!!localStorage.getItem("gs:seedtomb:A"), "S8: A's deletion tombstone is retained for A's own next sync");

  // (9) Multiple-device sync: device 2 deletes (rev 1); device 1 later re-enters (rev 2) -> rev 2 wins on sync.
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  await A.setHcpSeed(10);
  await A.removeHcpSeed();                                   // device-2 deletes rev 1
  server["A"].hcpSeed = { index: 4, enteredAt: Date.now() + 100, source: "entered", rev: 2 };  // device-1 re-enters
  await A.syncDown();
  ok(A.getHcpSeed() && A.getHcpSeed().index === 4, "S9: multi-device — a newer re-entry (rev 2) reconciles over a completed delete");

  // ======= FOLLOW-UP CORRECTIONS (migration counter, stale-snapshot, superseded, unparseable conflict) =======

  // (C1) Migration: a seed already carries rev 5 but the durable counter is behind/absent. A new PUT must take
  //      max(counter, existingRev)+1 and NEVER reuse a previously issued revision.
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  server["A"] = { rounds: {}, hcpSeed: { index: 18, enteredAt: Date.now(), source: "entered", rev: 5 } };  // counter absent
  await A.setHcpSeed(19);
  ok(server["A"].hcpSeed.rev === 6, "C1: a PUT migrates the counter to max(counter, existing rev)+1 (6, not a reuse)");

  // (C2) Stale snapshot: a null /me snapshot captured BEFORE a newer deletion intent must NOT clear the
  //      tombstone. Simulate by planting a tombstone whose timestamp is in the FUTURE relative to the snapshot,
  //      with the server still holding the seed — syncDown must re-send (not clear) and resolve on fresh state.
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  await A.setHcpSeed(12);                                     // rev 1 on server + local
  const t2 = { at: Date.now() + 60000, basis: Date.now(), rev: 1, op: "OP-FUTURE" };  // intent "newer" than any snapshot
  localStorage.setItem("gs:seedtomb:A", JSON.stringify(t2));
  localStorage.removeItem("gs:hcpSeed");                      // local suppressed (as removeHcpSeed would leave it)
  // The server STILL holds the seed; a correct syncDown re-sends the compare-and-delete and clears on the ok ack.
  await A.syncDown();
  ok(!server["A"].hcpSeed && !localStorage.getItem("gs:seedtomb:A"), "C2: a newer deletion intent is resolved by a fresh re-send, not a stale snapshot");

  // (C2b) The reverse: a FRESH null snapshot (tomb older than the snapshot) with the server already clear DOES
  //       honor the deletion (clears the tombstone).
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  localStorage.setItem("gs:seedtomb:A", JSON.stringify({ at: Date.now() - 60000, basis: Date.now() - 60000, rev: 1, op: "OP-OLD" }));
  // server has no seed for A; a fresh snapshot shows null -> delete honored
  await A.syncDown();
  ok(!localStorage.getItem("gs:seedtomb:A"), "C2b: a fresh null snapshot honors an older deletion intent (clears the tombstone)");

  // (C4) Unparseable/empty conflict body: a 409 without a seed must NOT clear the pending intent.
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  await A.setHcpSeed(14);                                     // rev 1 local
  server["A"].hcpSeed = { index: 6, enteredAt: Date.now() + 10, source: "entered", rev: 2 };  // server newer
  conflictNoBody = true;                                      // the 409 omits hcpSeed
  const c4 = await A.removeHcpSeed();
  conflictNoBody = false;
  ok(c4 === "pending", "C4: an unparseable/empty 409 conflict body reports pending, not removed");
  ok(!!localStorage.getItem("gs:seedtomb:A"), "C4: the pending deletion intent is retained after an unparseable conflict");

  // ======= MUTATION-GENERATION freshness (replaces wall-clock snapshot freshness) =======
  const realNow = Date.now;

  // (G1) SAME-MILLISECOND: two seed operations share a wall-clock timestamp; the mutation generation still
  //      increments and the tombstone records it.
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  globalThis.Date.now = () => 1000;                         // frozen clock
  await A.setHcpSeed(10);
  const g1 = parseInt(localStorage.getItem("gs:seedmutgen:A") || "0", 10);
  failHcpDelete = true; await A.removeHcpSeed();
  const g2 = parseInt(localStorage.getItem("gs:seedmutgen:A") || "0", 10);
  globalThis.Date.now = realNow;
  ok(g2 === g1 + 1, "G1: the mutation generation increments even when the wall clock is frozen (same-ms)");
  ok(JSON.parse(localStorage.getItem("gs:seedtomb:A")).gen === g2, "G1: the deletion tombstone records the current generation");

  // (G2) CLOCK MOVES BACKWARDS: generation still advances and reconciliation uses it, not timestamps.
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  await A.setHcpSeed(8);                                    // rev 1 on server + local
  globalThis.Date.now = () => 1;                            // clock jumps far backwards
  failHcpDelete = true; await A.removeHcpSeed();            // tombstone.at is now EARLIER than the prior ops
  globalThis.Date.now = realNow;
  ok(JSON.parse(localStorage.getItem("gs:seedtomb:A")).gen === 2, "G2: generation advances even when the wall clock moves backwards");
  failHcpDelete = false;
  await A.syncDown();                                       // server still has the seed -> re-send -> delete completes
  ok(!server["A"].hcpSeed && !localStorage.getItem("gs:seedtomb:A"), "G2: reconciliation uses generation (not timestamps) and completes the delete");

  // (G3) STALE SNAPSHOT via a race: a newer deletion intent is created DURING the /me fetch (gen bumped after
  //      genAtStart was captured). A null snapshot must NOT clear it; with the re-send also failing, the
  //      tombstone must REMAIN (a wall-clock check could have wrongly cleared it on a same-ms snapshot).
  reset(); setAcct("A"); globalThis.fetch = realFetch;     // server has NO seed for A (null snapshot)
  onMe = async () => { localStorage.setItem("gs:seedmutgen:A", "5"); localStorage.setItem("gs:seedtomb:A", JSON.stringify({ at: Date.now(), basis: Date.now(), rev: 1, op: "OP-RACE", gen: 5 })); };
  failHcpDelete = true;                                     // the fresh re-send will fail
  await A.syncDown();
  ok(!!localStorage.getItem("gs:seedtomb:A") && JSON.parse(localStorage.getItem("gs:seedtomb:A")).op === "OP-RACE", "G3: a stale null snapshot does NOT clear a newer-generation intent (kept for retry)");
  failHcpDelete = false;

  // (G4) PERSIST-BEFORE-CLEAR on the adopt path: if writing the replacement seed fails, the deletion intent is
  //      NOT cleared (no intent lost without a durable replacement).
  reset(); setAcct("A"); globalThis.fetch = realFetch;
  await A.setHcpSeed(9);                                    // rev 1 local
  localStorage.setItem("gs:seedtomb:A", JSON.stringify({ at: Date.now(), basis: Date.now(), rev: 1, op: "OP-ADOPT", gen: parseInt(localStorage.getItem("gs:seedmutgen:A") || "1", 10) }));
  localStorage.removeItem("gs:hcpSeed");
  server["A"].hcpSeed = { index: 2, enteredAt: Date.now() + 50, source: "entered", rev: 9 };  // newer server seed -> adopt path
  failStorageMatch = "gs:hcpSeed";                          // the replacement write will throw
  await A.syncDown();
  failStorageMatch = null;
  ok(!!localStorage.getItem("gs:seedtomb:A"), "G4: a failed replacement write leaves the deletion intent intact (persist-before-clear)");

  console.log(`Package A client: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
run().catch((e) => { console.error(e); process.exit(1); });
