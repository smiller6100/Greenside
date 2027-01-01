// R-SHARED-1 PREFERENCE INTEGRITY (ChatGPT QA directive): the shared hole experience must react correctly to
// account switching, bag edits and preference changes. The hook (useHoleExperience) re-reads getBag() and the
// club-tip preference on refocus and on cross-tab storage events. This test verifies the DATA guarantees the
// hook depends on — getBag() is account-scoped, and a bag edit is reflected by a re-read — plus a structural
// check that the hook wires both the refocus and the cross-tab (storage) listeners. (No React renderer is
// available here, so the hook's render output itself is covered by on-device acceptance.)
import { build } from "esbuild"; // STATS-CI: pinned devDependency (was /opt/npm-tools, absent on CI)
import { unlinkSync, readFileSync } from "node:fs";

let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const cwd = process.cwd();

// localStorage mock
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

const bagOut = cwd + "/_bag_bundle.mjs";
await build({ entryPoints: [cwd + "/src/lib/bag.ts"], bundle: true, format: "esm", outfile: bagOut, logLevel: "silent" });
const { getBag, addClub, removeClub, subscribeBag } = await import(bagOut + "?t=" + Date.now());

console.log("R-SHARED-1 preference integrity (account switch / bag edit / pref)");

const useAccount = (id) => localStorage.setItem("gs:account", JSON.stringify({ id, secret: "s" }));

// Account A builds a bag; account B is separate.
useAccount("A");
ok(getBag().length === 0, "new account A starts with an empty bag");
addClub({ type: "iron", name: "7i", carry: 160 });
addClub({ type: "wedge", name: "PW", carry: 115 });
ok(getBag().length === 2, "bag edit (addClub) is reflected by a getBag re-read — account A has 2 clubs");

// Switch accounts: getBag must track the ACTIVE account (what the hook re-reads on account switch).
useAccount("B");
ok(getBag().length === 0, "account switch A->B: getBag reflects account B (empty), not A's bag");
addClub({ type: "iron", name: "5i", carry: 185 });
ok(getBag().length === 1 && getBag()[0].name === "5i", "account B has its own independent bag");

// Switch back: account A's bag is intact and isolated from B.
useAccount("A");
const aBag = getBag();
ok(aBag.length === 2 && aBag.some((c) => c.name === "7i") && !aBag.some((c) => c.name === "5i"),
  "account switch B->A: account A's bag is intact and isolated from B");

// A removed club (tombstone) is NOT shown after a re-read — a bag edit (removal) is reflected.
const toRemove = getBag().find((c) => c.name === "7i");
removeClub(toRemove.id);
ok(!getBag().some((c) => c.name === "7i"), "removed club (7i) is gone from account A after re-read");
ok(getBag().length === 1 && getBag()[0].name === "PW", "account A now shows only the remaining club (PW)");
// A genuine re-add after removal wins (updatedAt newer than the tombstone).
addClub({ id: toRemove.id, type: "iron", name: "7i", carry: 160 });
ok(getBag().some((c) => c.name === "7i"), "re-added 7i reappears (re-add beats tombstone)");

// Same-document reactive source: a bag mutation notifies subscribers IMMEDIATELY (no refocus/storage needed).
// This is what makes the shared hook update mounted components the instant the bag changes in this document.
let fires = 0;
const unsub = subscribeBag(() => { fires++; });
useAccount("A");
const before = fires;
addClub({ type: "wood", name: "3w", carry: 225 });
ok(fires > before, "subscribeBag fires immediately on addClub (same-document)");
const afterAdd = fires;
removeClub(getBag().find((c) => c.name === "3w").id);
ok(fires > afterAdd, "subscribeBag fires immediately on removeClub");
unsub();
const afterUnsub = fires;
addClub({ type: "hybrid", name: "4h", carry: 200 });
ok(fires === afterUnsub, "unsubscribe stops notifications (no leak)");

// Structural: the hook is a real reactive store (useSyncExternalStore over the bag subscription) and also
// wires cross-tab (storage) + refocus (visibility) belt-and-suspenders.
const hookSrc = readFileSync(cwd + "/src/lib/useHoleExperience.ts", "utf8");
const bagSrc = readFileSync(cwd + "/src/lib/bag.ts", "utf8");
ok(hookSrc.includes("useSyncExternalStore"), "hook uses useSyncExternalStore (reactive, immediate same-doc sync)");
ok(hookSrc.includes("subscribeBag"), "hook subscribes to the bag store");
ok(/export function subscribeBag/.test(bagSrc) && /export function notifyBagChange/.test(bagSrc), "bag.ts exposes subscribe + notify");
ok(/addEventListener\(\s*["']visibilitychange["']/.test(hookSrc), "hook listens for refocus (visibilitychange)");
ok(/addEventListener\(\s*["']storage["']/.test(hookSrc), "hook listens for cross-tab changes (storage)");
ok(hookSrc.includes("getBag()") && hookSrc.includes("readClubRecPref"), "hook refreshes both bag and club-tip preference");
ok(/e\.key === "gs:account"/.test(hookSrc), "hook refreshes on account-identity change");
ok(/DEVICE-WIDE/.test(hookSrc), "club-tip preference scope documented (device-wide)");

try { unlinkSync(bagOut); } catch {}
console.log(`Preference integrity: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
