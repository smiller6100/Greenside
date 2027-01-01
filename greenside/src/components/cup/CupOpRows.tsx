// CUP3 — the actionable list of Ryder Cup score changes the Cup didn't accept, shared by the match view, the hub and
// the commissioner's "Correct a result" panel (one look, one set of choices everywhere):
//   superseded        -> both values: "You entered 5 · Saved on another phone: 4" with Keep mine / Use saved
//   upgrade-required  -> "Update the app to send these scores" with Reload to update (the scores stay queued and the
//                        updated app replays them with a basis); Discard stays available
//   anything else     -> what was tried + why, with Try again / Discard
import { RefreshCw } from "lucide-react";
import type { OutboxEntry } from "../../lib/outbox";
import { cupRejectText } from "../../lib/cupOps";
import { fairwayLabel } from "../../lib/fairway";

export const cupOpWhat = (e: OutboxEntry) => e.kind === "stat" ? (e.key === "putts" ? "Putts" : "Fairway") : "Strokes";
const firText = (v: any) => fairwayLabel(v === true ? "hit" : v === "L" ? "left" : v === "R" ? "right" : "miss");
export const cupOpVal = (e: OutboxEntry) => e.kind === "clear" || e.value == null ? "cleared" : e.kind === "stat" && e.key === "fir" ? firText(e.value) : String(e.value);
// The value stored on the server (a superseded refusal carries it).
export const cupSavedVal = (e: OutboxEntry) => e.serverValue == null ? "blank" : e.kind === "stat" && e.key === "fir" ? firText(e.serverValue) : String(e.serverValue);
export const supersededText = (e: OutboxEntry) => `You entered ${cupOpVal(e)} · Saved on another phone: ${cupSavedVal(e)}`;
export const reloadForUpdate = () => { try { location.reload(); } catch { /* */ } };

// The editor's per-cell issue for a superseded / upgrade-required refusal (null: use the generic one).
export function cupOpChoice(r: OutboxEntry, retry: () => void, discard: () => void): { why: string; actions: { label: string; onClick: () => void; primary?: boolean }[] } | null {
  if (r.rejected === "superseded") return { why: supersededText(r), actions: [{ label: "Keep mine", onClick: retry, primary: true }, { label: "Use saved", onClick: discard }] };
  if (r.rejected === "upgrade-required") return { why: `${cupOpVal(r)} · ${cupRejectText(r.rejected)}`, actions: [{ label: "Reload to update", onClick: reloadForUpdate, primary: true }, { label: "Discard", onClick: discard }] };
  return null;
}

export function CupUpgradeNotice({ n }: { n: number }) {
  if (!n) return null;
  return (
    <div className="cup-upgrade" role="alert">
      <span><b>Update the app to send these scores</b><em>{n} change{n === 1 ? " is" : "s are"} kept on this device and will be sent after the update.</em></span>
      <button className="primary cup-upgrade-go" onClick={reloadForUpdate}><RefreshCw size={14} aria-hidden="true" /> Reload to update</button>
    </div>
  );
}

export function CupOpRows({ rows, retry, discard, who, holeNum, title }: {
  rows: OutboxEntry[]; retry: (e: OutboxEntry) => void; discard: (e: OutboxEntry) => void;
  who?: (e: OutboxEntry) => string; holeNum?: (e: OutboxEntry) => number; title?: string;
}) {
  const upg = rows.filter((r) => r.rejected === "upgrade-required");
  const rest = rows.filter((r) => r.rejected !== "upgrade-required");
  const label = (r: OutboxEntry) => `${who ? who(r) : r.player} · H${holeNum ? holeNum(r) : r.hole + 1} ${cupOpWhat(r)}`;
  return (<>
    <CupUpgradeNotice n={upg.length} />
    {rest.length > 0 && (
      <div className="conflictbar cup-opsbar" role="alert">
        <div className="conflictbar-h">{title || `Fix ${rest.length} change${rest.length === 1 ? "" : "s"} the Cup didn't accept`}</div>
        {rest.slice(0, 6).map((r) => r.rejected === "superseded" ? (
          <div className="conflictrow cup-super" key={r.opId}>
            <span className="conflict-what">{label(r)}</span>
            <span className="conflict-vals">You entered <b>{cupOpVal(r)}</b> · Saved on another phone: <b>{cupSavedVal(r)}</b></span>
            <span className="conflict-acts">
              <button className="cf-keep" onClick={() => retry(r)}>Keep mine</button>
              <button className="cf-use" onClick={() => discard(r)}>Use saved</button>
            </span>
          </div>
        ) : (
          <div className="conflictrow" key={r.opId}>
            <span className="conflict-what">{label(r)}</span>
            <span className="conflict-vals">tried <b>{cupOpVal(r)}</b> · {cupRejectText(r.rejected)}</span>
            <span className="conflict-acts">
              <button className="cf-keep" onClick={() => retry(r)}>Try again</button>
              <button className="cf-use" onClick={() => discard(r)}>Discard</button>
            </span>
          </div>
        ))}
      </div>
    )}
  </>);
}
