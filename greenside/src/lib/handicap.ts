// THE one authoritative estimated-handicap service for GSS.
//
// Cross-screen consistency requirement (permanent QA/QC): every destination that shows a golfer's
// estimated handicap — Account, Stats, everyday golf, competition setup — MUST derive it through this
// module, never recompute it from raw history inline. The same golfer + the same eligible history must
// always yield an identical value. (Regression history: Account once called estimateHandicap() on raw
// loadRounds() records, which have no `.diff` field, producing NaN/garbage. Never again.)
//
// The pipeline is fixed and shared:
//   rawRounds (gs:rounds)
//     -> settled-only gate (drop un-sent/offline-finished + unresolved-conflict/rejected rounds)
//     -> eligibleForHandicapInput (format-eligible, finalized, prod-env, complete, usable par)
//     -> roundDiffs  -> estimateHandicap  => { index, n, used } | null
// The entered SEED (golfer-reported GHIN/index) stays DISTINCT from the evolving estimate and is read/
// written only through the account helpers getHcpSeed/setHcpSeed (synced, validated) — never raw storage.

import { useRefresh } from "./refresh"; // [P15-REFRESH]
import { useState, useEffect, useRef, useMemo } from "react";
import { roundDiffs, estimateHandicap } from "./golf";
import { eligibleForHandicapInput, type Env } from "./history";
import { unsettledRoundCodes } from "./outbox";
import { withCupRecords, refreshCupRecords } from "./cupHistory";
import { getAccount, rereadAccount, syncDown, getHcpSeed, setHcpSeed, removeHcpSeed, type HcpSeed } from "./account";

export type HcpEstimate = { index: number; n: number; used: number } | null;

function loadRawRounds(): any[] {
  // WS-CUPSTATS: + the golfer's Ryder Cup match records (lib/cupHistory). They go through the SAME eligibility
  // gates; history.eligibleForHandicap excludes them from the estimate (match play never posts a differential).
  let rs: any[] = []; try { rs = JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { rs = []; }
  return withCupRecords(rs);
}

// The settled-only gate, shared with Stats: a round that is not yet authoritative — un-sent/finished
// offline, or carrying an unresolved conflict / rejected score — is excluded until it settles.
export function settledRounds(rounds: any[], unsettled: Set<string>): any[] {
  return (rounds || []).filter((r) => !unsettled.has(String(r && r.code)));
}

// THE authoritative estimate. Given raw rounds + the unsettled-code set + env, returns the same value
// everywhere. Never throws; returns null when there isn't enough eligible history. Enforces FINITE output at
// the service boundary — a non-finite index is never surfaced (it becomes null).
export function estimatedHandicap(rounds: any[], unsettled: Set<string>, env: Env = "prod"): HcpEstimate {
  try {
    const r = estimateHandicap(roundDiffs(eligibleForHandicapInput(settledRounds(rounds, unsettled), env)));
    if (!r || typeof r.index !== "number" || !Number.isFinite(r.index)) return null;
    return r;
  } catch { return null; }
}

// Shared SEED input validation — identical rules in every screen (Account, Stats). Supports plus handicaps
// (negative index), one decimal, the WHS range, and rejects malformed / non-finite input. Empty is NOT a
// silent 0 — callers decide whether empty means "leave as-is" (it never persists a 0).
export type SeedParse = { ok: true; value: number } | { ok: false; error: string };
export function parseSeedInput(raw: string): SeedParse {
  const t = (raw || "").trim();
  if (t === "" || t === "-" || t === "." || t === "-." || t === "+" || t === "+.") return { ok: false, error: "Enter your index, e.g. 12.4" };
  // A "+N" entry is a PLUS handicap (better than scratch) — stored as a NEGATIVE index, matching fmtIndex
  // (which renders a negative index as "+N"). A plain negative also reads as a plus handicap.
  let v = Number(t);
  if (t[0] === "+") v = -Math.abs(Number(t.slice(1)));
  if (!isFinite(v)) return { ok: false, error: "Enter a number, e.g. 12.4" };
  if (v < -10 || v > 54) return { ok: false, error: "Index must be between -10 and 54" };
  return { ok: true, value: Math.round(v * 10) / 10 };
}

// Shared SEED save — validates, persists through the account helper (synced, honest), and reports the
// real outcome. Never reports success without persistence. Return shape lets a screen show an accurate
// message: ok + seed, or an error, or ok-but-not-yet-synced.
export type SeedSave = { ok: true; seed: HcpSeed; synced: boolean } | { ok: false; error: string };
export async function saveSeedInput(raw: string): Promise<SeedSave> {
  const p = parseSeedInput(raw);
  if (!p.ok) return { ok: false, error: p.error };
  const s = await setHcpSeed(p.value);
  if (!s) return { ok: false, error: "Couldn't save that index." };
  return { ok: true, seed: s, synced: s.synced !== false };
}

// Shared hook: owns the account sync-on-mount, the live unsettled-code poll, and the raw-rounds load that
// Stats and Account both depend on — so both screens observe the SAME inputs and therefore the SAME
// estimate. Exposes the settled set too, for the other individual-stats derivations in Stats.
export type HcpStatus = "loading" | "ready" | "unavailable";
export function useHandicap(env: Env = "prod") {
  const acctId = getAccount()?.id || null;
  // Session GENERATION — bumps on every identity change. Comparing account ids alone can't protect an
  // A → B → A transition (the id is equal again, so a stale A-response would be wrongly accepted); the
  // generation is unique per transition, so any sync/scan/seed-save response from an older generation is
  // discarded even when the id matches again.
  const gen = useRef(0);
  const [syncing, setSyncing] = useState(() => !!getAccount());
  const [syncOk, setSyncOk] = useState<boolean | null>(null); // [CLEAN8] did the last account sync succeed? (null = not tried / guest)
  const [scanOk, setScanOk] = useState(false);      // the MOST RECENT settlement scan SUCCEEDED
  const [scanTried, setScanTried] = useState(false); // at least one scan attempt has completed (ok or failed)
  const [dataRev, setDataRev] = useState(0);
  const [seed, setSeedState] = useState<HcpSeed | null>(getHcpSeed());
  const [unsettled, setUnsettled] = useState<Set<string>>(() => new Set());
  const [loadedFor, setLoadedFor] = useState<string | null>(acctId); // which account the current state is for
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // Reset + re-sync on identity change. Reset is synchronous-in-effect; the render-time guard below prevents
  // any stale value from showing before this runs.
  useEffect(() => {
    const myGen = ++gen.current;
    setSeedState(getHcpSeed()); setUnsettled(new Set()); setScanOk(false); setScanTried(false); setSyncing(!!getAccount()); setLoadedFor(acctId);
    if (!getAccount()) { setSyncing(false); return; }
    let done = false;
    setSyncOk(null);
    syncDown().then((r) => { if (mounted.current && gen.current === myGen) setSyncOk(r !== null); }, () => { if (mounted.current && gen.current === myGen) setSyncOk(false); }).finally(() => { // [CLEAN8] syncOk
      if (!mounted.current || done || gen.current !== myGen) return;   // stale generation — discard
      done = true; setSyncing(false); setSeedState(getHcpSeed()); setDataRev((v) => v + 1);
    });
  }, [acctId]);
  useRefresh(async () => { const myGen = gen.current, r = await rereadAccount(); if (r && mounted.current && gen.current === myGen) { setSyncOk(true); setSeedState(getHcpSeed()); setDataRev((v) => v + 1); } return r !== null; }, !!acctId);
  // WS-CUPSTATS — refresh this golfer's Ryder Cup match records (guest seats too); re-derive when they change.
  useEffect(() => {
    const myGen = gen.current;
    refreshCupRecords().then((changed) => { if (changed && mounted.current && gen.current === myGen) setDataRev((v) => v + 1); }).catch(() => {});
  }, [acctId]);
  // Live settlement poll. A FAILED scan — including one that follows a successful scan — must NOT retain
  // authoritative readiness: scanOk reflects the MOST RECENT result. Generation-guarded against stale results.
  useEffect(() => {
    const myGen = gen.current; let alive = true;
    const scan = async () => {
      try {
        const codes = await unsettledRoundCodes();
        if (alive && gen.current === myGen) { setUnsettled(new Set(codes.map((c) => String(c)))); setScanOk(true); setScanTried(true); }
      } catch { if (alive && gen.current === myGen) { setScanOk(false); setScanTried(true); } }
    };
    scan(); const iv = setInterval(scan, 4000);
    return () => { alive = false; clearInterval(iv); };
  }, [acctId, dataRev]);
  // RENDER-TIME staleness guard: if the state belongs to a different account than the one now signed in, treat
  // everything as loading until the reset effect runs — the previous account's seed/estimate never flashes.
  const idMatches = loadedFor === acctId;
  const rawRounds = useMemo(() => loadRawRounds(), [dataRev, syncing, acctId]);
  const settled = useMemo(() => settledRounds(rawRounds, unsettled), [rawRounds, unsettled]);
  // READINESS — authoritative ONLY when the account matches, the MOST RECENT scan succeeded, and the account
  // sync has settled. status: loading (syncing / no scan yet / identity transitioning), unavailable (a scan
  // finished but failed — retrying), or ready.
  const ready = idMatches && scanOk && !syncing;
  const status: HcpStatus = ready ? "ready" : (idMatches && scanTried && !scanOk && !syncing ? "unavailable" : "loading");
  const hcp = useMemo(() => (ready ? estimatedHandicap(rawRounds, unsettled, env) : null), [ready, rawRounds, unsettled, env]);
  const seedShown = idMatches ? seed : null;   // never show the previous account's seed during a transition
  const setSeed = (s: HcpSeed | null) => setSeedState(s);
  // Guarded seed save — generation-checked so a save that resolves after an identity transition can neither
  // update the new account's displayed seed nor be mistaken for it. setHcpSeed itself captures the account
  // context at call time, so the PUT persists to the account the value was entered for.
  const saveSeed = async (raw: string) => {
    const myGen = gen.current;
    const res = await saveSeedInput(raw);
    if (res.ok && mounted.current && gen.current === myGen) setSeedState(res.seed);
    return res;
  };
  // Guarded seed removal — generation-checked so a removal that resolves after an identity switch can't
  // clear the new account's displayed seed.
  const removeSeed = async () => {
    const myGen = gen.current;
    const result = await removeHcpSeed();   // "removed" | "pending" | "failed"
    if (mounted.current && gen.current === myGen) setSeedState(getHcpSeed());
    return result;
  };
  const refresh = () => setDataRev((v) => v + 1);
  return { hcp, ready, status, seed: seedShown, setSeed, saveSeed, removeSeed, syncing, syncOk: idMatches ? syncOk : null, rawRounds, settled, unsettled, dataRev, refresh };
}
