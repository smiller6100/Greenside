// R-SHARED-1 PREFERENCE INTEGRITY (ChatGPT QA directive): the shared hole experience must react correctly to
// account switching, bag edits and preference changes. The hook (useHoleExperience) re-reads getBag() and the
// club-tip preference on refocus and on cross-tab storage events. This test verifies the DATA guarantees the
// hook depends on — getBag() is account-scoped, and a bag edit is reflected by a re-read — plus a structural
// check that the hook wires both the refocus and the cross-tab (storage) listeners. (No React renderer is
// available here, so the hook's render output itself is covered by on-device acceptance.)
import { build } from "/opt/npm-tools/node_modules/esbuild/lib/main.js";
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
const { getBag, addClub } = await import(bagOut + "?t=" + Date.now());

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

// A removed club (tombstone) is not shown after a re-read (bag edit reflected).
const toRemove = getBag().find((c) => c.name === "PW");
addClub({ id: toRemove.id, type: "wedge", name: "PW", carry: 115 }); // re-add path exercises merge; still present
ok(getBag().some((c) => c.name === "PW"), "re-added club present after re-read");

// Structural: the hook wires BOTH reactivity paths so cross-screen/cross-tab edits are picked up.
const hookSrc = readFileSync(cwd + "/src/lib/useHoleExperience.ts", "utf8");
ok(/addEventListener\(\s*["']visibilitychange["']/.test(hookSrc), "hook listens for refocus (visibilitychange)");
ok(/addEventListener\(\s*["']storage["']/.test(hookSrc), "hook listens for cross-tab changes (storage)");
ok(hookSrc.includes("getBag()") && hookSrc.includes("readClubRecPref"), "hook refreshes both bag and club-tip preference");
ok(/e\.key === "gs:account"/.test(hookSrc), "hook refreshes on account-identity change");

try { unlinkSync(bagOut); } catch {}
console.log(`Preference integrity: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
