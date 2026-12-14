import { useCallback, useEffect, useRef, useState } from "react";
import { useRound } from "../lib/useRound";
import { pendingRoundCodes } from "../lib/outbox";

// Correction 1 — offline-completion convergence. When a golfer finishes (or just leaves) a round while
// offline, the holes scored offline live in the durable outbox but have not reached the authoritative
// GolfRound DO. This app-level reconciler finds every round that still has UN-SENT ops for the CURRENT
// identity and, for each, mounts a hidden worker that reuses the SAME proven connect → identify → replay
// flow (useRound) to flush them — no manual reopen, no separate re-implementation of the scoring protocol.
// Once a round's outbox is drained (or it's unreachable), the worker reports done and unmounts. Conflicts and
// terminal rejections are never auto-flushed here — they need the golfer and are surfaced in History/Stats.

function guestAuthId(): string {
  try { return (JSON.parse(localStorage.getItem("gs:account") || "null")?.id) || "guest"; } catch { return "guest"; }
}

function RoundFlush({ code, pid, onDone }: { code: string; pid: string; onDone: () => void }) {
  const admin = (() => { try { return localStorage.getItem(`gs:admin:${code}`); } catch { return null; } })();
  const { syncInfo, connected, missing } = useRound(code, pid, admin);
  const doneRef = useRef(false);
  const finish = useCallback(() => { if (!doneRef.current) { doneRef.current = true; onDone(); } }, [onDone]);
  useEffect(() => {
    // Drained once connected and nothing REPLAYABLE is left (conflicts/rejections are excluded — they stay for
    // the golfer, surfaced elsewhere, never silently promoted). A missing round (4404) also ends the worker.
    const unsent = (syncInfo.pendingList || []).filter((e) => !e.conflict && !e.rejected).length;
    if (missing) { finish(); return; }
    if (connected && unsent === 0) finish();
  }, [connected, missing, syncInfo.pendingList, finish]);
  // Safety cap: never keep a hidden worker (and its socket/retries) alive indefinitely if a round can't be
  // reached; the periodic sweep re-attempts later while anything stays pending.
  useEffect(() => { const t = setTimeout(finish, 45000); return () => clearTimeout(t); }, [finish]);
  return null;
}

export default function PendingReconciler({ currentCode }: { currentCode?: string | null }) {
  const [targets, setTargets] = useState<{ code: string; pid: string }[]>([]);
  const refresh = useCallback(async () => {
    try {
      const prefix = guestAuthId() + ":";
      const rows = await pendingRoundCodes();
      const seen = new Set<string>(); const out: { code: string; pid: string }[] = [];
      for (const r of rows) {
        if (!r.authId.startsWith(prefix)) continue;           // only this account/guest can replay its own ops
        const code = r.code; const pid = r.authId.slice(prefix.length);
        if (!code || !pid || code === currentCode) continue;  // the open round flushes itself; skip it here
        if (seen.has(code)) continue; seen.add(code); out.push({ code, pid });
      }
      setTargets((prev) => (prev.length === out.length && prev.every((p, i) => p.code === out[i]?.code) ? prev : out));
    } catch { /* best-effort */ }
  }, [currentCode]);
  useEffect(() => {
    refresh();
    const onOnline = () => refresh();
    window.addEventListener("online", onOnline);
    const iv = setInterval(refresh, 20000);   // sweep while anything stays pending (e.g. a round was unreachable)
    return () => { window.removeEventListener("online", onOnline); clearInterval(iv); };
  }, [refresh]);
  return (
    <>
      {targets.map((t) => (
        <RoundFlush key={t.code} code={t.code} pid={t.pid} onDone={() => setTargets((ts) => ts.filter((x) => x.code !== t.code))} />
      ))}
    </>
  );
}
