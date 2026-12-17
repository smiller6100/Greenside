// CLEAN8 — (1) the Stats footer describes local vs synchronized data accurately (dataSourceNote), and (2) the §11
// re-check after the golfer-screen cleanup: an unrecorded fairway never becomes a recorded miss, team ball never counts
// as individual performance, Cup records never feed the handicap, and CUP_HISTORY / STORE_JOURNAL stay off in the
// deployed config. Bundle: clean8_bundle.mjs (worker/_clean8_entry.ts), built by run_all_tests.sh.
import { readFileSync } from "node:fs";
import * as S from "../clean8_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };

// ---- 1. dataSourceNote ----
{
  const g = S.dataSourceNote({ signedIn: false, syncing: false, syncOk: null, deviceOnly: 3 });
  ok(g.kind === "guest" && /on this device only/.test(g.text) && /Sign in/.test(g.text) && g.deviceOnly === 0, "guest: device only, invites sign-in");
  const s = S.dataSourceNote({ signedIn: true, syncing: true, syncOk: null, deviceOnly: 0 });
  ok(s.kind === "syncing" && /Syncing/.test(s.text) && !/Saved on this device/.test(s.text), "signed in, sync in flight: 'Syncing', never 'Saved on this device'");
  const n = S.dataSourceNote({ signedIn: true, syncing: false, syncOk: null, deviceOnly: 0 });
  ok(n.kind === "syncing", "signed in, no sync result yet: still syncing (never claims synced)");
  const f = S.dataSourceNote({ signedIn: true, syncing: false, syncOk: false, deviceOnly: 0 });
  ok(f.kind === "offline" && /couldn't be reached/.test(f.text) && !/^Synced/.test(f.text), "signed in, sync failed: says the account couldn't be reached (never 'Synced')");
  const y = S.dataSourceNote({ signedIn: true, syncing: false, syncOk: true, deviceOnly: 0 });
  ok(y.kind === "synced" && y.text === "Synced with your account.", "signed in, synced: 'Synced with your account.'");
  const y1 = S.dataSourceNote({ signedIn: true, syncing: false, syncOk: true, deviceOnly: 1 });
  ok(/1 earlier round is on this device only/.test(y1.text), "synced + 1 guest round: names it (singular)");
  const y2 = S.dataSourceNote({ signedIn: true, syncing: false, syncOk: true, deviceOnly: 4 });
  ok(/4 earlier rounds are on this device only/.test(y2.text), "synced + 4 guest rounds: plural");
  ok(S.dataSourceNote({ signedIn: true, syncing: false, syncOk: true, deviceOnly: -2 }).deviceOnly === 0, "negative count clamps to 0");
}

// ---- 2. §11 fairway invariants ----
const PARS = [4, 4, 3, 5, 4];
const course = PARS.map((par, i) => ({ num: i + 1, par }));
{
  const scores = { 1: 4, 2: 5, 3: 3, 4: 5, 5: 4 };
  // 1 hit · 2 not recorded (no fir) · 3 par 3 · 4 wire "clear" (fir:null) · 5 recorded miss with no side
  const t = S.fairwayTally(course, scores, { 1: { fir: true }, 3: { fir: false }, 4: { fir: null }, 5: { fir: false } });
  ok(t.opps === 2 && t.hit === 1 && t.miss === 1 && t.left === 0 && t.right === 0, `only recorded results count (hit 1, miss 1 / 2) — got ${JSON.stringify(t)}`);
  ok(t.unrecorded === 2, "no fir and fir:null are 'not recorded' — never a recorded miss");
  ok(t.par3 === 1, "par 3 excluded even with a stray fir");
  const none = S.fairwayTally(course, scores, {});
  ok(none.opps === 0 && none.miss === 0 && none.unrecorded === 4, "a round with no fairway entries: zero opportunities, zero misses");
}
{
  const base = { me: "p1", course, scores: { p1: { 1: 4, 2: 4, 3: 3, 4: 5, 5: 4 } }, stats: { p1: { 1: { fir: true }, 2: { fir: true }, 4: { fir: true }, 5: { fir: true } } }, source: "casual", env: "prod", eventId: "-", endedAt: Date.now() - 1000, savedAt: Date.now() - 1000 };
  const rounds = [
    { ...base, code: "IND", teamMode: "individual" },
    { ...base, code: "SCR", teamMode: "scramble" },
    { ...base, code: "FS", teamMode: "foursomes" },
    { ...base, code: "ALT", teamMode: "altshot" },
    { ...base, code: "UNK", teamMode: "mystery" },
  ];
  const el = S.eligibleForIndividualStats(rounds, "prod").map((r) => r.code);
  ok(el.length === 1 && el[0] === "IND", `team ball (scramble / foursomes / alternate shot) and unknown formats never count as individual (${el})`);
  ok(S.isHandicapExcluded({ ...base, code: "CUP1", source: "cup", teamMode: "singles" }), "a Cup singles record is excluded from the handicap");
  ok(!S.eligibleForHandicap({ ...base, code: "CUP2", source: "cup", teamMode: "fourball" }), "a Cup four-ball record never feeds the handicap");
}
{
  // Cup golfStats: foursomes / scramble are not tallied by the hub; a hole with no gross never counts a fairway.
  const h = S.holeStats(course, [4, null, 3, 5, 4], { 0: { fir: true }, 1: { fir: "L" }, 4: { fir: false } }); // 0-indexed; hole 2 has no gross
  ok(h.fwAtt === 2 && h.fwHit === 1, `Cup own-ball tally counts only scored holes (att ${h.fwAtt}, hit ${h.fwHit})`);
}

// ---- 3. deployed config: CUP_HISTORY and STORE_JOURNAL stay off ----
{
  const w = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  ok(!/"CUP_HISTORY"\s*:\s*"(on|1|true)"/.test(w), "wrangler.jsonc does not turn CUP_HISTORY on");
  ok(!/"STORE_JOURNAL"\s*:\s*"(on|1|true)"/.test(w), "wrangler.jsonc does not turn STORE_JOURNAL on");
}

console.log(`CLEAN8 data source + §11 invariants: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
