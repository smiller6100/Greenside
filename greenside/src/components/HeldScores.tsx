// What this phone still holds and the round has not taken, said plainly wherever the golfer is.
//   HeldScoresIndicator  Home: one line per round that is waiting, needs a decision, or can no longer be reached, and one
//                        count for changes made under another sign-in (no round, name or value of those is shown).
//   HeldRoundScores      the round's own screen, when the round is gone or closed: exactly what was not sent, with
//                        "Try again" and "Discard". Nothing is removed unless the golfer says so.
import { useEffect, useState } from "react";
import { AlertTriangle, ChevronRight, CloudUpload } from "lucide-react";
import type { OutboxEntry } from "../lib/outbox";
import { closedWhy, heldOverview, type HeldRow } from "../lib/heldScores";
import { askConfirm } from "./ui/ask9";

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function HeldScoresIndicator() {
  const [v, setV] = useState<{ rows: HeldRow[]; other: number; unreadable?: boolean }>({ rows: [], other: 0 });
  useEffect(() => {
    let alive = true;
    const load = () => { heldOverview().then((r) => { if (alive) setV(r); }).catch(() => { if (alive) setV((p) => ({ ...p, unreadable: true })); }); };
    load(); const iv = setInterval(load, 5000);
    window.addEventListener("storage", load); window.addEventListener("gs-account", load);
    return () => { alive = false; clearInterval(iv); window.removeEventListener("storage", load); window.removeEventListener("gs-account", load); };
  }, []);
  if (!v.rows.length && !v.other && !v.unreadable) return null;
  const attn = !!v.unreadable || v.rows.some((r) => r.closed || r.review);
  return (
    <section className={`cupops-ind ${attn ? "attn" : ""}`} aria-label="Round changes not saved yet" role={attn ? "alert" : "status"} data-testid="held-scores">
      <div className="cupops-h">{attn ? <AlertTriangle size={15} aria-hidden /> : <CloudUpload size={15} aria-hidden />}<span>Round changes not saved yet</span></div>
      {v.rows.map((r) => {
        const parts = [
          r.closed ? `${plural(r.closed, "change")} not sent: ${closedWhy(r.why)}` : "",
          r.review ? `${plural(r.review, "change")} to review` : "",
          r.waiting ? `${plural(r.waiting, "change")} waiting to send` : "",
        ].filter(Boolean).join(" · ");
        const name = r.name ? `${r.name} · ${r.code}` : `Round ${r.code}`;
        return (
          <button key={r.code} className="cupops-row" data-testid="held-row" onClick={() => { location.hash = `#/r/${r.code}`; }} aria-label={`Open ${name}: ${parts}`}>
            <span className="cupops-txt"><b>{name}</b><em>{parts}</em></span><ChevronRight size={16} aria-hidden />
          </button>
        );
      })}
      {v.unreadable && <p className="cupops-other" data-testid="held-unreadable">This phone's storage can't be read right now, so scores can't be kept or checked. Close the app and open it again.</p>}
      {v.other > 0 && <p className="cupops-other" data-testid="held-other">{plural(v.other, "change")} on this phone {v.other === 1 ? "was" : "were"} made under a different sign-in, or while signed out. {v.other === 1 ? "It is" : "They are"} kept, and sent only when that sign-in is used here again.</p>}
    </section>
  );
}

const what = (e: OutboxEntry, nameOf: (id: string) => string) => e.kind === "pick" ? `Side-game pick · Hole ${e.hole}` : e.kind === "teamScore" ? `Team ${e.group || ""} · Hole ${e.hole}` : `${nameOf(e.player)} · Hole ${e.hole}`;
const val = (e: OutboxEntry) => e.kind === "pick" ? "" : e.kind === "clear" || e.value == null ? "cleared" : e.kind === "stat" ? (e.key === "putts" ? `${e.value} putts` : "fairway") : String(e.value);

/** `why`: the round takes nothing, for this reason. `otherSeat`: the round is open, and these were made on this phone
 *  under another seat of the same sign-in; they are sent once the round is closed here (PendingReconciler). */
export function HeldRoundScores({ list: closed, why, otherSeat, nameOf, onDiscard }: { list: OutboxEntry[]; why?: string | null; otherSeat?: boolean; nameOf: (id: string) => string; onDiscard: (l: OutboxEntry[]) => Promise<boolean> }) {
  const [err, setErr] = useState(false);
  if (!closed.length) return null;
  const discard = async () => {
    if (!(await askConfirm(`${plural(closed.length, "change")} on this phone will be removed. They were never saved to the round.`, { title: "Discard these changes?", confirmLabel: "Discard", danger: true }))) return;
    setErr(!(await onDiscard(closed)));
  };
  return (
    <div className="conflictbar" data-testid={otherSeat ? "held-other-seat" : "held-closed"} role={otherSeat ? "status" : "alert"}>
      <div className="conflictbar-h">{otherSeat ? <>{plural(closed.length, "change")} made on this phone under another seat {closed.length === 1 ? "is" : "are"} not saved to the round</> : <>{plural(closed.length, "score change")} not saved to the round: {closedWhy(why)}.</>}</div>
      {closed.slice(0, 40).map((e) => <div className="conflictrow" key={e.opId}><span className="conflict-what">{what(e, nameOf)}</span><span className="conflict-vals"><b>{val(e)}</b></span></div>)}
      {closed.length > 40 && <div className="conflictrow"><span className="conflict-vals">and {closed.length - 40} more</span></div>}
      <div className="conflictrow">
        <span className="conflict-vals">{err ? "This phone could not remove them. Try again." : otherSeat ? (closed.some((e) => !e.acked) ? "What is still waiting is sent after you leave this round." : "The round did not accept this. It is kept until you discard it.") : "They are kept on this phone until you discard them."}</span>
        <span className="conflict-acts">
          {!otherSeat && <button className="cf-keep" onClick={() => { try { location.reload(); } catch { /* */ } }}>Try again</button>}
          <button className="cf-use" onClick={() => void discard()}>Discard</button>
        </span>
      </div>
    </div>
  );
}
