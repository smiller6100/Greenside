// Stage A — CLIENT consent-lifecycle test, running the REAL useRound hook (bundled with a React shim).
// Exercises stop -> start -> stop with DELAYED, out-of-order acknowledgments and asserts that a delayed
// ack from an earlier withdrawal never clears a newer pending withdrawal for the same player.
// Build + run from the project root:
//   npx esbuild src/lib/useRound.ts --bundle --format=esm \
//       --alias:react=./worker/_mock_react.mjs --outfile=uc_bundle.mjs
//   node worker/stage_a_consent_client_test.mjs
import { useRound } from "../uc_bundle.mjs";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };

// ---- Minimal browser environment ----
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.location = { host: "app.test", protocol: "https:" };
if (!globalThis.crypto) globalThis.crypto = {};
if (!globalThis.crypto.randomUUID) { let n = 0; globalThis.crypto.randomUUID = () => `op-${++n}-${Date.now()}`; }
globalThis.fetch = async () => ({ status: 200, json: async () => ({}) });

let sock = null;
class MockWS {
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sock = this; }
  send(s) { this.sent.push(typeof s === "string" ? JSON.parse(s) : s); }
  close() { this.readyState = 3; this.onclose && this.onclose({ code: 1000 }); }
  _open() { this.readyState = 1; this.onopen && this.onopen(); }
  _recv(obj) { this.onmessage && this.onmessage({ data: JSON.stringify(obj) }); }
}
globalThis.WebSocket = MockWS;

const CODE = "RTEST", ME = "p1";
const last = (type) => [...sock.sent].reverse().find((m) => m.type === type);
const stopKey = `gs:stop:${CODE}:${ME}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  console.log("Stage A — client consent lifecycle (real useRound hook)");

  // Mount the hook and open the socket.
  const api = useRound(CODE, ME, "");
  await sleep(0); // let the fetch().then(connect) microtask create the socket
  ok(!!sock, "socket created on mount");
  // credential present so shareStart/withdrawal are meaningful for this device
  store.set(`gs:sk:${CODE}:${ME}`, "sk-xyz");
  sock._open();

  // ---- stop #1 ----
  api.sendPosClear(ME);
  const clear1 = last("posClear");
  const op1 = clear1.op;
  ok(!!op1, "stop #1 sends a posClear carrying a unique op");
  ok(store.get(stopKey) === op1, "stop #1 persists its op as the outstanding withdrawal intent");

  // ---- start (re-enable) cancels the outstanding withdrawal ----
  api.sendShareStart(ME);
  const start1 = last("shareStart");
  ok(start1.op && start1.op !== op1, "start sends a shareStart with its own op");
  ok(store.get(stopKey) === undefined, "starting cancels the persisted withdrawal intent");

  // ---- stop #2 (new op) ----
  api.sendPosClear(ME);
  const op2 = last("posClear").op;
  ok(op2 && op2 !== op1, "stop #2 uses a NEW op distinct from stop #1");
  ok(store.get(stopKey) === op2, "stop #2 persists its own op");

  // ---- DELAYED ack from the earlier withdrawal (op1) arrives now ----
  sock._recv({ type: "clearAck", id: ME, op: op1, applied: true });
  ok(store.get(stopKey) === op2, "a delayed ack for the EARLIER withdrawal does NOT clear the newer pending one");

  // ---- a clearAck for a different player is ignored ----
  sock._recv({ type: "clearAck", id: "someone-else", op: op2, applied: true });
  ok(store.get(stopKey) === op2, "an ack for a different player never clears this player's withdrawal");

  // ---- the matching ack (op2) finally clears it ----
  sock._recv({ type: "clearAck", id: ME, op: op2, applied: true });
  ok(store.get(stopKey) === undefined, "the matching ack (same player + op) clears the pending withdrawal");

  // ---- superseded ack (applied:false) stops retry but does not report 'off' as a withdrawal success ----
  api.sendPosClear(ME);
  const op3 = last("posClear").op;
  sock._recv({ type: "clearAck", id: ME, op: op3, applied: false });
  ok(store.get(stopKey) === undefined, "a superseded ack (applied:false) still clears the pending op (stops retry)");

  // ---- reload restores an unacknowledged withdrawal (privacy-first) ----
  api.sendPosClear(ME);
  const op4 = last("posClear").op;
  ok(store.get(stopKey) === op4, "a fresh withdrawal is persisted");
  // simulate reload: a brand-new hook instance with the same localStorage
  sock = null;
  const api2 = useRound(CODE, ME, "");
  await sleep(0);
  sock._open();
  const reDeliver = last("posClear");
  ok(reDeliver && reDeliver.id === ME && reDeliver.op === op4, "after reload the pending withdrawal is re-delivered with the same op");
  void api2;

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0); // the hook's retry interval keeps the loop alive; exit explicitly
}
run().catch((e) => { console.error(e); process.exit(1); });
