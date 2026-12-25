import { useCallback, useEffect, useRef, useState } from "react";
import { useRound } from "../lib/useRound";
import { pendingRoundCodes } from "../lib/outbox";

// Correction 1 — offline-completion convergence. When a golfer finishes (or just leaves) a round while
// offline, the holes scored offline live in the durable outbox but have not reached the authoritative
// GolfRound DO. This app-level reconciler finds every round that still has UN-SENT ops for the CURRENT
// identity and, for each, mounts a hidden worker that reuses the SAME proven connect → identify → replay
// flow (useRound) to flush them — no manual reopen, no re-implementation of the scoring protocol. Conflicts
// and terminal rejections are never auto-flushed here (they need the golfer; surfaced in History/Stats).

const MAX_CONCURRENT = 3;   // bound simultaneous background connections
// A round that answered "gone" or "closed" is asked again only this often. It used to be asked on every sweep, and three
// such rounds took all the background connections, so changes for every other round were never sent.
const RECHECK_CLOSED_MS = 10 * 60 * 1000;

function guestAuthId(): string {
  try { return (JSON.parse(localStorage.getItem("gs:account") || "null")?.id) || "guest"; } catch { return "guest"; }
}
function sessionGen(): number { try { return parseInt(localStorage.getItem("gs:sessionGen") || "0", 10) || 0; } catch { return 0; } }
// The complete identity a worker is bound to: account/guest + per-round player + session generation. If any
// changes (sign-in/out, account switch, relogin), the worker is a different identity's and must be torn down.
function identityKey(): string { return guestAuthId() + "#" + sessionGen(); }

function RoundFlush({ code, pid, authId, onDone }: { code: string; pid: string; authId: string; onDone: () => void }) {
  const admin = (() => { try { return localStorage.getItem(`gs:admin:${code}`); } catch { return null; } })();
  const { syncInfo, connected, missing } = useRound(code, pid, admin);
  const doneRef = useRef(false);
  const seenPendingRef = useRef(false);          // confirms the outbox actually loaded with work to do
  const connectedAtRef = useRef<number | null>(null);
  const boundIdentityRef = useRef(identityKey());
  const finish = useCallback(() => { if (!doneRef.current) { doneRef.current = true; onDone(); } }, [onDone]);
  if (connected && connectedAtRef.current == null) connectedAtRef.current = Date.now();
  useEffect(() => {
    // Identity changed under us (account switch / relogin) — this worker is stale; drop it (the sweep remounts
    // under the new identity if that identity still has un-sent ops).
    if (identityKey() !== boundIdentityRef.current) { finish(); return; }
    if (missing) { finish(); return; }            // round gone (4404)
    const unsent = (syncInfo.pendingList || []).filter((e) => !e.conflict && !e.rejected).length + (syncInfo.picks || 0);   // score changes and side-game picks
    if (unsent > 0) seenPendingRef.current = true;  // the outbox loaded and there is/was work
    if (connected && syncInfo.seatUnconfirmed && unsent > 0 && (syncInfo.pendingList || []).every((e) => e.unavailable)) { finish(); return; }   // needs a check-in: marked, asked again later
    // Only declare DRAINED once we've actually confirmed the outbox loaded — either we observed the un-sent
    // ops, or we've been connected long enough for the initial scan + replay to have run. This prevents a
    // premature "done" on the first render, when useRound's pending list is momentarily empty before it loads.
    const confirmedLoaded = seenPendingRef.current || (connectedAtRef.current != null && Date.now() - connectedAtRef.current > 2500);
    if (connected && confirmedLoaded && unsent === 0) finish();
  }, [connected, missing, syncInfo.pendingList, syncInfo.picks, syncInfo.seatUnconfirmed, finish]);
  // Safety cap: never keep a hidden worker (and its socket/retries) alive indefinitely if a round can't be
  // reached; the periodic sweep re-attempts later while anything stays pending.
  useEffect(() => { const t = setTimeout(finish, 45000); return () => clearTimeout(t); }, [finish]);
  return null;
}

export default function PendingReconciler({ currentCode }: { currentCode?: string | null }) {
  const [targets, setTargets] = useState<{ code: string; pid: string; authId: string }[]>([]);
  const refresh = useCallback(async () => {
    try {
      const prefix = guestAuthId() + ":";
      const rows = await pendingRoundCodes();
      const seen = new Set<string>(); const out: { code: string; pid: string; authId: string }[] = [];
      for (const r of rows) {
        if (!r.authId.startsWith(prefix)) continue;           // only this account/guest can replay its own ops
        const code = r.code; const pid = r.authId.slice(prefix.length);
        if (!code || code === currentCode) continue;           // no seat is an identity too: an organizer who is not playing, a watcher
          // the open round flushes itself; skip it here
        if (r.unavailableAt && Date.now() - r.unavailableAt < RECHECK_CLOSED_MS) continue;
        if (seen.has(code)) continue; seen.add(code);
        out.push({ code, pid, authId: r.authId });
        if (out.length >= MAX_CONCURRENT) break;               // bound concurrent background connections
      }
      setTargets((prev) => (prev.length === out.length && prev.every((p, i) => p.code === out[i]?.code && p.authId === out[i]?.authId) ? prev : out));
    } catch { /* best-effort */ }
  }, [currentCode]);
  useEffect(() => {
    refresh();
    const onChange = () => refresh();
    window.addEventListener("online", onChange);
    window.addEventListener("storage", onChange);        // account/session changes write localStorage
    window.addEventListener("visibilitychange", onChange);
    const iv = setInterval(refresh, 20000);              // sweep while anything stays pending (e.g. unreachable)
    return () => { window.removeEventListener("online", onChange); window.removeEventListener("storage", onChange); window.removeEventListener("visibilitychange", onChange); clearInterval(iv); };
  }, [refresh]);
  return (
    <>
      {targets.map((t) => (
        // Keyed by code + the complete bound identity, so an identity change replaces the worker rather than
        // reusing a stale one.
        <RoundFlush key={t.code + "|" + t.authId + "|" + identityKey()} code={t.code} pid={t.pid} authId={t.authId}
          onDone={() => { setTargets((ts) => ts.filter((x) => x.code !== t.code)); setTimeout(refresh, 300); }} />
      ))}
    </>
  );
}
