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
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};
globalThis.location = { host: "app.test", protocol: "https:" };

// ---- controllable fetch mock: a tiny in-memory "server" per account id ----
let server = {};                     // accountId -> { rounds: {code:snap}, hcpSeed }
let failPush = false;                // when true, every round PUT returns ok:false
let meRounds = () => [];             // what /me returns for the current account
const resJson = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
globalThis.fetch = async (url, opt = {}) => {
  const u = String(url); const m = (opt.method || "GET").toUpperCase();
  const acct = (opt.headers && (opt.headers["x-account-id"])) || null;
  const body = opt.body ? JSON.parse(opt.body) : {};
  if (u.includes("/api/account/me")) return resJson(200, { ok: true, name: "T", friends: [], rounds: meRounds(), testRounds: [], cups: [], hcpSeed: server[acct]?.hcpSeed || null });
  if (u.includes("/api/account/round") && m === "PUT") { if (failPush) return resJson(200, { ok: false }); (server[acct] ||= { rounds: {} }).rounds[body.code] = body; return resJson(200, { ok: true }); }
  if (u.includes("/api/account/round") && m === "DELETE") { if (server[acct]) delete server[acct].rounds[body.code]; return resJson(200, { ok: true }); }
  if (u.includes("/api/account/hcp") && m === "PUT") { (server[acct] ||= { rounds: {} }).hcpSeed = { index: body.index, enteredAt: Date.now(), source: "entered" }; return resJson(200, { ok: true, hcpSeed: server[acct].hcpSeed }); }
  if (u.includes("/api/account/cup")) return resJson(200, { ok: true });
  return resJson(200, { ok: true });
};

const setAcct = (id) => A.setAccount({ id, secret: "s-" + id, name: id });
const rounds = () => JSON.parse(localStorage.getItem("gs:rounds") || "[]");
const reset = () => { store = new Map(); globalThis.localStorage.clear || (store = new Map()); server = {}; failPush = false; meRounds = () => []; store.clear(); };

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

  console.log(`Package A client: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
run().catch((e) => { console.error(e); process.exit(1); });
