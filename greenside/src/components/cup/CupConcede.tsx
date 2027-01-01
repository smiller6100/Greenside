// CUP9 — concede a hole or the match from the match's Scorecard tab (Rules of Golf 3.2a). One quiet link opens a
// sheet (MODAL9: the shared <Sheet> contract — visible 44x44 X labelled Close, Escape, Back, focus moves into the
// sheet on open and back to the link on close; closing does nothing). The golfer concedes for THEIR side only;
// the commissioner chooses the side. The hole offered is the one in play (the first hole without a result), which is
// what the Rules allow a player to concede. Existing concessions are listed with Withdraw while it is allowed
// (the golfer: 10 minutes after a match concession / until the match is decided; the commissioner: always, audited).
import { useRef, useState } from "react";
import { Flag } from "lucide-react";
import { Sheet } from "../ui/Sheet";
import type { MatchResult } from "../../lib/cup";

type Side = "A" | "B";
export function CupConcede({ state, mt, result, meId, isAdmin, course, send }: { state: any; mt: any; result: MatchResult; meId: string; isAdmin: boolean; course: any; send: (o: any) => boolean }) {
  const [open, setOpen] = useState(false);
  const [pickSide, setPickSide] = useState<Side>("A");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const opener = useRef<HTMLButtonElement | null>(null);
  const mySide: Side | null = mt.sideA.includes(meId) ? "A" : mt.sideB.includes(meId) ? "B" : null;
  const finalized = !!state.finalizedAt;
  if (!mySide && !isAdmin) return null;
  if (finalized && !isAdmin) return null;
  const side: Side = isAdmin ? pickSide : (mySide as Side);
  const team = (s: Side) => state.teams[s].name;
  const conc: Record<string, Side> = mt.conc || {};
  const concList = Object.entries(conc).map(([h, s]) => ({ hole: Number(h), side: s })).sort((a, b) => a.hole - b.hole);
  const mc = mt.concede && (mt.concede.side === "A" || mt.concede.side === "B") ? mt.concede : null;
  const decided = result.final && !result.how;
  const nextIdx = result.waiting ? Math.min(result.holesPlayed, result.holesTotal - 1) : result.holeResults.findIndex((r) => r == null);
  const canWithdrawMatch = !!mc && (isAdmin || (mc.by === meId && Date.now() <= Number(mc.undoUntil || 0)));
  const canWithdrawHole = (s: Side) => isAdmin || (s === mySide && !result.final);
  if (decided && !concList.length && !mc && !isAdmin) return null;
  const go = (o: any) => {
    if (finalized && !reason.trim()) { setErr("The Cup is final: add a reason for the correction."); return; }
    setErr("");
    const reqId = "cc:" + Math.random().toString(36).slice(2, 10); // request correlation only (never an id or secret)
    if (!send({ ...o, matchId: mt.id, reqId, ...(reason.trim() ? { reason: reason.trim() } : {}) })) { setErr("Not sent: you're offline. Try again when connected."); return; }
    setOpen(false);
  };
  const holeNum = nextIdx >= 0 ? course.holes[nextIdx]?.num ?? nextIdx + 1 : null;
  return (
    <div className="cup9-conc" data-testid="cup9-concede">
      {(concList.length > 0 || mc) && (
        <ul className="cup9-conc-list">
          {mc && <li><span>{team(mc.side)} conceded the match</span>{canWithdrawMatch && <button className="linkbtn" onClick={() => go({ type: "concedeMatch", side: mc.side, undo: true })}>Withdraw</button>}</li>}
          {concList.map((c) => <li key={c.hole}><span>{team(c.side)} conceded hole {course.holes[c.hole]?.num ?? c.hole + 1}</span>{canWithdrawHole(c.side) && <button className="linkbtn" onClick={() => go({ type: "concedeHole", side: c.side, hole: c.hole, undo: true })}>Withdraw</button>}</li>)}
        </ul>
      )}
      {!result.final && (
        <button ref={opener} className="linkbtn cup9-conc-open" onClick={() => { setOpen(true); setErr(""); if (mySide) setPickSide(mySide); }}><Flag size={14} aria-hidden="true" /> Concede a hole or the match</button>
      )}
      {open && (
        <Sheet title="Concede" onClose={() => { setOpen(false); }} testId="cup9-concede-sheet"
          backdropClassName="modal ag-modal" className="sheet ag-sheet cup9-sheet" headClassName="ag-head" closeClassName="ag-x cup9-x">
          {isAdmin && (
            <div className="cup9-pol" role="radiogroup" aria-label="Side that concedes">
              {(["A", "B"] as Side[]).map((s) => <button key={s} type="button" role="radio" aria-checked={side === s} className={`cup9-pol-opt ${side === s ? "on" : ""}`} onClick={() => setPickSide(s)}><b>{team(s)}</b><em>concedes</em></button>)}
            </div>
          )}
          <p className="cup9-conc-intro">{mt.format === "fourball" ? "Both partners picked up? Concede the hole. " : ""}A conceded hole goes to {team(side === "A" ? "B" : "A")} whatever was entered. Recorded in the Cup's audit trail.</p>
          {finalized && <input className="dash-pw" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (the Cup is final)" maxLength={140} aria-label="Reason" />}
          {err && <p className="hint" role="alert">{err}</p>}
          <div className="cup9-conc-acts">
            {holeNum != null && <button className="primary" onClick={() => go({ type: "concedeHole", side, hole: nextIdx })}>Concede hole {holeNum}</button>}
            <button className="tn-btn danger" onClick={() => go({ type: "concedeMatch", side })}>Concede the match</button>
          </div>
          <p className="cup9-conc-foot">{isAdmin ? "You can withdraw a concession at any time; it is audited." : "Tapped by mistake? You can withdraw a match concession for 10 minutes."}</p>
        </Sheet>
      )}
    </div>
  );
}
