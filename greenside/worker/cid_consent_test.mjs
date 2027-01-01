// WS-CID consent — pure withdrawal-tombstone helpers (src/lib/paceConsent.ts): pruning keeps pending purges, stale
// tracking-number keys of withdrawn codes are dropped, and the in-flight re-check lists codes withdrawn after an epoch.
// Run: node worker/cid_consent_test.mjs
import { build } from "esbuild";
import { unlinkSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const cwd = process.cwd(), out = cwd + "/_cid_consent_bundle.mjs";
await build({ stdin: { contents: `export * from "${cwd}/src/lib/paceConsent.ts";`, resolveDir: cwd, loader: "ts" }, bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const M = await import(out + "?t=" + Date.now());
try { unlinkSync(out); } catch {}
console.log("WS-CID consent tombstones (pure)");
const now = Date.UTC(2026, 11, 16);
const t = { OLD: { epoch: 1, at: now - 8 * 86400000, pending: false }, OLDP: { epoch: 2, at: now - 30 * 86400000, pending: true }, NEW: { epoch: 3, at: now - 1000, pending: false } };
const p = M.pruneTombs(t, now);
ok(!p.OLD && p.OLDP && p.NEW, "completed tombstones expire after 7 days; a pending purge is never dropped");
const many = {}; for (let i = 0; i < 1200; i++) many["C" + i] = { epoch: i, at: now - i, pending: false };
ok(Object.keys(M.pruneTombs(many, now)).length === M.WD_CAP, "bounded to WD_CAP");
ok(M.pruneTombs(null, now) && Object.keys(M.pruneTombs(undefined, now)).length === 0, "empty input");
ok(M.keyCode("abc123:—") === "ABC123", "key -> code");
const keys = ["NEW:1", { k: "NEW:2", act: 1 }, "LIVE:1", { k: "LIVE:—", act: 2 }];
const c = M.consentedKeys(keys, t);
ok(c.length === 2 && c.every((x) => (typeof x === "string" ? x : x.k).startsWith("LIVE")), "withdrawn codes' keys dropped (string and {k} forms)");
ok(M.consentedKeys(keys, null).length === 4, "no tombstones: all keys kept");
ok(JSON.stringify(M.withdrawnSince(t, 1).sort()) === JSON.stringify(["NEW", "OLDP"]), "codes withdrawn after epoch 1");
ok(M.withdrawnSince(t, 3).length === 0, "nothing withdrawn after the latest epoch");
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
