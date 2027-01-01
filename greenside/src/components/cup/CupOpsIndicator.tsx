// P0-CUP — app-level visibility + delivery of Ryder Cup score changes that aren't saved yet.
//
// CupOpsIndicator: lists every unresolved Cup op on this device, across ALL Cups, grouped by Cup + match —
// waiting to send, refused (needs the golfer) or held (seat link changed) — and one tap opens that exact match's
// Scorecard (#/cup/<CODE>?match=<id>). Ops made under ANOTHER sign-in on this device are only counted (never
// detailed, never sent as the current golfer). Renders nothing when everything is saved.
// CupOpsFlusher: mounted once at app level; sends queued Cup ops from anywhere in the app whenever the identity
// that made them is the identity held now (the open Cup screen sends its own).
import { eventHash } from "../../lib/navRoutes"; import { inMgmt, staffRec } from "../../lib/compContext"; // P13-NAV
import { useEffect, useState } from "react";
import { CloudUpload, AlertTriangle, ChevronRight, RefreshCw } from "lucide-react";
import { cupOpsOverview, flushAllCups, onCupOps, type CupOpsRow } from "../../lib/cupOpsCore";

export function useCupOpsOverview(): { rows: CupOpsRow[]; other: number } {
  const [v, setV] = useState<{ rows: CupOpsRow[]; other: number }>({ rows: [], other: 0 });
  useEffect(() => {
    let alive = true;
    const load = () => { cupOpsOverview().then((r) => { if (alive) setV(r); }).catch(() => {}); };
    load();
    const off = onCupOps(load);
    const iv = setInterval(load, 5000);
    const vis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", vis); window.addEventListener("storage", load);
    return () => { alive = false; off(); clearInterval(iv); document.removeEventListener("visibilitychange", vis); window.removeEventListener("storage", load); };
  }, []);
  return v;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function CupOpsIndicator({ exceptCode }: { exceptCode?: string }) {
  const { rows, other } = useCupOpsOverview();
  const list = rows.filter((r) => r.code !== exceptCode);
  if (!list.length && !other) return null;
  const attn = list.some((r) => r.rejected || r.held || r.upgrade);
  return (
    <section className={`cupops-ind ${attn ? "attn" : ""}`} aria-label="Ryder Cup changes not saved yet" role={attn ? "alert" : "status"}>
      <div className="cupops-h">{attn ? <AlertTriangle size={15} aria-hidden /> : <CloudUpload size={15} aria-hidden />}<span>Ryder Cup changes not saved yet</span></div>
      {list.map((r) => {
        const parts = [
          r.pending ? `${plural(r.pending, "change")} waiting to send` : "",
          r.rejected ? `${plural(r.rejected, "change")} not accepted` : "",
          r.held ? `${plural(r.held, "change")} held (seat link changed)` : "",
          r.upgrade ? `${plural(r.upgrade, "change")} need the app update — reload to send` : "",   // CUP3
        ].filter(Boolean).join(" · ");
        return (
          <button key={r.code + "|" + r.matchId} className="cupops-row" onClick={() => { const to = eventHash("cup", r.code, inMgmt("cup", r.code) ? staffRec("cup", r.code)?.orgId || "" : ""); /* P13-NAV: staff changes reopen where they were made */ location.hash = to + (r.matchId ? (to.includes("?") ? "&" : "?") + "match=" + encodeURIComponent(r.matchId) : ""); }}
            aria-label={`Open ${r.name}${r.match ? ", " + r.match : ""}: ${parts}`}>
            <span className="cupops-txt"><b>{r.name}{r.match ? <> · {r.match}</> : null}</b><em>{parts}</em></span>
            <ChevronRight size={16} aria-hidden />
          </button>
        );
      })}
      {list.some((r) => r.upgrade) && <button className="cupops-row cupops-reload" onClick={() => { try { location.reload(); } catch { /* */ } }}><span className="cupops-txt"><b>Update the app to send these scores</b><em>Reload to update — your scores are kept on this device.</em></span><RefreshCw size={16} aria-hidden /></button>}{/* CUP3 */}
      {other > 0 && <p className="cupops-other">{plural(other, "change")} made under another sign-in on this device. They're kept and sent only when that golfer signs in here again.</p>}
    </section>
  );
}

export function CupOpsFlusher() {
  useEffect(() => {
    let busy = false;
    const run = () => { if (busy) return; busy = true; flushAllCups().finally(() => { busy = false; }); };
    run();
    const iv = setInterval(run, 20000);
    const vis = () => { if (document.visibilityState === "visible") run(); };
    window.addEventListener("online", run); window.addEventListener("storage", run); document.addEventListener("visibilitychange", vis);
    const off = onCupOps(() => setTimeout(run, 300));
    return () => { clearInterval(iv); window.removeEventListener("online", run); window.removeEventListener("storage", run); document.removeEventListener("visibilitychange", vis); off(); };
  }, []);
  return null;
}
