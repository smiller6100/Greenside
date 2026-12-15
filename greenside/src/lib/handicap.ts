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

import { useState, useEffect, useRef, useMemo } from "react";
import { roundDiffs, estimateHandicap } from "./golf";
import { eligibleForHandicapInput, type Env } from "./history";
import { unsettledRoundCodes } from "./outbox";
import { getAccount, syncDown, getHcpSeed, setHcpSeed, type HcpSeed } from "./account";

export type HcpEstimate = { index: number; n: number; used: number } | null;

function loadRawRounds(): any[] {
  try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; }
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
  const [syncing, setSyncing] = useState(() => !!getAccount());
  const [scanOk, setScanOk] = useState(false);     // a settlement scan has SUCCEEDED (authoritative)
  const [scanTried, setScanTried] = useState(false); // at least one scan attempt has completed (ok or failed)
  const [dataRev, setDataRev] = useState(0);
  const [seed, setSeed] = useState<HcpSeed | null>(getHcpSeed());
  const [unsettled, setUnsettled] = useState<Set<string>>(() => new Set());
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // Re-sync whenever the signed-in account identity changes; reset first so no stale value from the previous
  // account is ever shown (covers switching away from, and back to, the same account), and drop a sync
  // response that lands after the account has changed.
  useEffect(() => {
    setSeed(getHcpSeed()); setUnsettled(new Set()); setScanOk(false); setScanTried(false); setSyncing(!!getAccount());
    if (!getAccount()) { setSyncing(false); return; }
    const forId = acctId; let done = false;
    syncDown().finally(() => {
      if (!mounted.current || done) return; done = true;
      if ((getAccount()?.id || null) !== forId) return;          // account switched mid-flight — discard
      setSyncing(false); setSeed(getHcpSeed()); setDataRev((v) => v + 1);
    });
  }, [acctId]);
  // Live settlement poll; ignore results that arrive after an account switch. A FAILED scan must NOT establish
  // authoritative readiness — only a successful scan sets scanOk. scanTried records that an attempt finished,
  // so the UI can distinguish "loading" from "unavailable, retrying" (the poll keeps retrying).
  useEffect(() => {
    let alive = true; const forId = getAccount()?.id || null;
    const scan = async () => {
      try {
        const codes = await unsettledRoundCodes();
        if (alive && (getAccount()?.id || null) === forId) { setUnsettled(new Set(codes.map((c) => String(c)))); setScanOk(true); setScanTried(true); }
      } catch { if (alive && (getAccount()?.id || null) === forId) setScanTried(true); }
    };
    scan(); const iv = setInterval(scan, 4000);
    return () => { alive = false; clearInterval(iv); };
  }, [acctId, dataRev]);
  const rawRounds = useMemo(() => loadRawRounds(), [dataRev, syncing, acctId]);
  const settled = useMemo(() => settledRounds(rawRounds, unsettled), [rawRounds, unsettled]);
  // READINESS — authoritative ONLY after a SUCCESSFUL settlement scan AND a settled account sync; otherwise
  // the figure could include not-yet-settled rounds. status: loading (still syncing / no scan yet),
  // unavailable (a scan finished but failed — retrying), or ready.
  const ready = scanOk && !syncing;
  const status: HcpStatus = ready ? "ready" : (scanTried && !scanOk && !syncing ? "unavailable" : "loading");
  const hcp = useMemo(() => (ready ? estimatedHandicap(rawRounds, unsettled, env) : null), [ready, rawRounds, unsettled, env]);
  // Guarded seed save — an async save that resolves after an account switch must NOT update the new account's
  // displayed seed. Applies setSeed only if the account is unchanged; always returns the result for UI.
  const saveSeed = async (raw: string) => {
    const forId = getAccount()?.id || null;
    const res = await saveSeedInput(raw);
    if (res.ok && mounted.current && (getAccount()?.id || null) === forId) setSeed(res.seed);
    return res;
  };
  const refresh = () => setDataRev((v) => v + 1);
  return { hcp, ready, status, seed, setSeed, saveSeed, syncing, rawRounds, settled, unsettled, dataRev, refresh };
}
