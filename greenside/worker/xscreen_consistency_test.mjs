// Permanent QA/QC — CROSS-SCREEN CONSISTENCY (owner/ChatGPT directive).
// The estimated handicap shown on Account, Stats, everyday golf and competition setup MUST come from the
// ONE shared service (src/lib/handicap.ts), so the same golfer + the same eligible history yields an
// IDENTICAL value on every screen. Regression guard: Account once computed estimateHandicap() on raw
// loadRounds() records (which have no `.diff` field) and produced a NaN/garbage index. Never again.
import { estimatedHandicap, settledRounds, parseSeedInput } from "../hcp_bundle.mjs";
import { eligibleForHandicapInput } from "../hist_bundle.mjs";
import { roundDiffs, estimateHandicap, fmtIndex } from "../golf_bundle.mjs";

let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };

// a real card has par 3s and par 5s (every hole par 4 is a provider's placeholder, which the estimate leaves out: P15)
const PARS = [4, 5, 3, 4, 4, 3, 4, 5, 4, 4, 5, 3, 4, 4, 3, 4, 5, 4];
const holes = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ num: from + i, par: PARS[from + i - 1] }));
const scoresFor = (from, to, s) => { const o = {}; for (let n = from; n <= to; n++) o[n] = s; return o; };
const round = (code, s, date) => ({ code, me: "p1", endedAt: date, savedAt: date, course: holes(1, 18), scores: { p1: scoresFor(1, 18, s) } });

const now = Date.now();
const rounds = [round("a", 5, now - 5e3), round("b", 4, now - 4e3), round("c", 6, now - 3e3), round("d", 5, now - 2e3), round("e", 4, now - 1e3)];
const none = new Set();

// 1) The eligible rounds actually reach the pipeline (fixture sanity).
ok(eligibleForHandicapInput(rounds, "prod").length === rounds.length, `fixture: all ${rounds.length} rounds are handicap-eligible`);

// 2) The shared estimate is a FINITE index, never NaN.
const est = estimatedHandicap(rounds, none, "prod");
ok(est && Number.isFinite(est.index), `shared estimate is a finite index (got ${est && est.index})`);

// 3) The shared service == the explicit pipeline (the single source of truth that Stats/Account both call).
const manual = estimateHandicap(roundDiffs(eligibleForHandicapInput(settledRounds(rounds, none), "prod")));
ok(est && manual && est.index === manual.index && est.n === manual.n && est.used === manual.used,
  `shared service equals explicit pipeline (${JSON.stringify(est)} vs ${JSON.stringify(manual)})`);

// 4) Same inputs => identical value on every screen (no per-screen recompute drift).
ok(JSON.stringify(estimatedHandicap(rounds, none, "prod")) === JSON.stringify(estimatedHandicap(rounds, none, "prod")),
  "same inputs yield an identical estimate on every screen");

// 5) REGRESSION: document the old bug and prove the service avoids it. estimateHandicap() on RAW records
//    (no .diff) is NaN; the shared service never returns NaN for the same raw history.
const naive = estimateHandicap(rounds); // the OLD buggy call shape (raw records, not diffs)
ok(!naive || !Number.isFinite(naive.index), `old shape estimateHandicap(raw) is non-finite (got ${naive && naive.index})`);
ok(est && !Number.isNaN(est.index), "shared service never returns NaN for raw history");

// 6) Settled gate: an unsettled (un-synced/conflicted) round is excluded until it settles.
const withPending = [...rounds, round("pending", 10, now)];
const estAll = estimatedHandicap(withPending, new Set(), "prod");
const estGated = estimatedHandicap(withPending, new Set(["pending"]), "prod");
ok(estAll.n === estGated.n + 1, `unsettled round excluded until it settles (all n=${estAll.n}, gated n=${estGated.n})`);

// 7) Shared SEED validation — identical rules everywhere (Account + Stats both call parseSeedInput via
//    saveSeedInput): decimals, plus handicaps, WHS range; empty/malformed rejected (never a silent 0).
ok(parseSeedInput("12.4").ok && parseSeedInput("12.4").value === 12.4, "seed accepts 12.4");
ok(parseSeedInput("+2.1").ok && parseSeedInput("+2.1").value === -2.1, "seed treats +2.1 as a plus handicap (-2.1 index)");
ok(fmtIndex(parseSeedInput("+2.1").value) === "+2.1", "a +2.1 entry renders back as +2.1");
ok(parseSeedInput("-3").ok && parseSeedInput("-3").value === -3, "seed accepts a negative (plus) index");
ok(parseSeedInput("0").ok && parseSeedInput("0").value === 0, "seed accepts scratch (0) when explicitly entered");
ok(!parseSeedInput("").ok, "empty seed rejected (never coerced to 0)");
ok(!parseSeedInput("   ").ok, "blank seed rejected");
ok(!parseSeedInput("abc").ok, "malformed seed rejected");
ok(!parseSeedInput("99").ok, "out-of-range (too high) seed rejected");
ok(!parseSeedInput("-20").ok, "out-of-range (too low) seed rejected");

console.log(`cross-screen consistency: ${PASS} passed, ${FAIL} failed`);
if (FAIL) process.exit(1);
