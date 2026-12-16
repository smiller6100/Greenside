import { useEffect, useRef, useState } from "react";
import { Minus, Plus, X, RotateCcw, Check, CloudOff, AlertTriangle } from "lucide-react";
import type { CellStatus } from "../lib/useRound";

// B2 — the unified ScorePad: one reusable score-entry control used by the personal hole view, group rows,
// team-ball entry and the editable scorecard. It makes the per-cell state unmistakable (empty / entered /
// pending / confirmed / needs-attention), keeps one-thumb entry fast WITHOUT ever silently overwriting an
// entered score to par, exposes a DISCOVERABLE quick-pick (visible number row — no hidden long-press), and
// offers an explicit clear plus a durable undo. Keyboard + assistive-tech accessible (labeled controls).
export type ScorePadProps = {
  cellId: string;                         // immutable identity of THIS cell (round:golfer-or-team:hole:kind).
                                          // Undo is bound to it: any change of cellId resets undo so it can
                                          // never apply to the wrong cell after hole nav / player switch.
  label?: string;                         // for the aria-label / screen readers (e.g. the golfer's name)
  value: number | null | undefined;       // current score, or null/undefined when empty
  par: number;
  rel: number | null;                     // to-par delta for the entered value, or null
  status: CellStatus;
  rev?: number;                           // authoritative cell revision last OBSERVED (drifts up with remote edits)
  ackRev?: number;                        // Correction 3 — the authoritative rev THIS device's own op produced
                                          // for this cell (from its ack). Undo binds to this once known, instead
                                          // of the predicted rev+1, so it reverts exactly the op it came from.
  onAdjust: (delta: number) => void;      // +/- by one (par when empty, per the parent)
  onSet: (value: number) => void;         // set an explicit value (quick-pick / tap-empty-for-par)
  onClear: () => void;                    // explicit clear
  onUndo?: (value: number | null, expectedRev: number) => void;  // Correction 3 — revert carrying the explicit
                                          // expected revision (acked rev) so the server conflict-gates the undo;
                                          // falls back to onSet/onClear when not provided.
  scoreTone?: (rel: number) => string;    // optional tone class for the number
  compact?: boolean;                      // scorecard popover variant
  min?: number; max?: number;             // supported scoring range (default 1..30, matching the server)
  allowType?: boolean;                    // OWNER-3 — "Other" opens direct numeric entry (the shared ScoreEditor)
  hideStatus?: boolean;                   // local-only entry (historical) has no sync state to show
};

const STATUS: Record<CellStatus, { cls: string; label: string }> = {
  empty: { cls: "sp-empty", label: "not entered" },
  pending: { cls: "sp-pending", label: "saved on this device, syncing" },
  confirmed: { cls: "sp-confirmed", label: "confirmed" },
  conflict: { cls: "sp-conflict", label: "needs review" },
  rejected: { cls: "sp-rejected", label: "rejected — needs attention" },
};

export default function ScorePad({ cellId, label, value, par, rel, status, rev, ackRev, onAdjust, onSet, onClear, onUndo, scoreTone, compact, min = 1, max = 30, allowType, hideStatus }: ScorePadProps) {
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  useEffect(() => { setTyping(false); setTyped(""); }, [cellId]);
  const [undoTo, setUndoTo] = useState<number | null | undefined>(undefined);   // value BEFORE the last change (undefined = nothing to undo)
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const expectedAfterRef = useRef<number | null>(null);   // 2B — the value this device's last change should leave on the cell
  const expectedRevRef = useRef<number>(-1);              // B — the authoritative revision this device's change should produce
  const armBaseRevRef = useRef<number>(-1);              // Correction 3 — the observed rev at arm time (pre-op baseline)
  const armUndo = (prev: number | null | undefined, expectedAfter: number | null) => {
    setUndoTo(prev ?? null);
    expectedAfterRef.current = expectedAfter;
    // Until the originating op is acked, PREDICT the revision it will produce (observed rev + 1). Once the ack
    // arrives, the prediction is REPLACED by the true acknowledged revision (adoptAckedRev effect below). Undo
    // is bound to that revision: if the cell's rev later exceeds it, an intervening authoritative correction
    // occurred (even one that returns the cell to the same VALUE), and the undo is invalidated — it never uses
    // the latest observed basis to overwrite a newer correction.
    armBaseRevRef.current = (typeof rev === "number" ? rev : 0);
    expectedRevRef.current = armBaseRevRef.current + 1;
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndoTo(undefined), 4000);
  };
  // Correction 3 — when THIS device's originating op is acknowledged, adopt the server's true resulting
  // revision in place of the rev+1 prediction, so both the undo's invalidation check and the undo op's own
  // expected-revision (basis) are the exact revision that op produced — not a guess.
  useEffect(() => {
    if (undoTo === undefined) return;
    if (typeof ackRev === "number" && ackRev > armBaseRevRef.current) expectedRevRef.current = ackRev;
  }, [ackRev, undoTo]);
  // 2B — a remote correction to the SAME cell does not change cellId, so also invalidate undo the moment the
  // cell's value diverges from what this device's own change left (another device/scorer corrected it). This
  // prevents an old undo from silently overwriting an intervening authoritative correction.
  useEffect(() => {
    // Invalidate undo if the value diverges from what this device's change left (a remote correction), OR if
    // the cell enters a conflict/rejected state (an authoritative revision divergence was observed). Combined
    // with the server's basis/revision gate on the undo op itself, an old undo can never silently overwrite an
    // intervening authoritative correction — it is discarded here, or conflicts at the server.
    const revAdvanced = typeof rev === "number" && rev > expectedRevRef.current;   // B — an intervening authoritative correction
    if (undoTo !== undefined && ((value ?? null) !== expectedAfterRef.current || status === "conflict" || status === "rejected" || revAdvanced)) {
      setUndoTo(undefined);
      if (undoTimer.current) { clearTimeout(undoTimer.current); undoTimer.current = null; }
    }
  }, [value, status, rev]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Fix A — undo is bound to the exact cell: whenever cellId changes (hole navigation, player/team switch,
  // a remote correction that re-identifies the cell, or an account change that reloads the round) the
  // pending undo is discarded, so it can never overwrite a DIFFERENT cell. Undo itself goes through the
  // durable outbox at the cell's current basis, so it is a deliberate correction that conflict-gates against
  // another device's newer edit rather than silently clobbering it.
  useEffect(() => { setUndoTo(undefined); if (undoTimer.current) { clearTimeout(undoTimer.current); undoTimer.current = null; } }, [cellId]);
  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current); }, []);

  const has = value != null;
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  const doAdjust = (d: number) => { armUndo(value, clamp((value ?? par) + d)); onAdjust(d); };
  const doSet = (v: number) => { const cv = clamp(v); armUndo(value, cv); onSet(cv); };
  const doClear = () => { armUndo(value, null); onClear(); };
  const doUndo = () => {
    const t = undoTo; setUndoTo(undefined); if (undoTimer.current) clearTimeout(undoTimer.current);
    // Correction 3 — revert through the explicit expected-revision path (the acked rev of the op being undone)
    // so the server conflict-gates it. Fall back to plain set/clear where the parent doesn't wire onUndo.
    if (onUndo) { onUndo(t ?? null, expectedRevRef.current); return; }
    if (t == null) onClear(); else onSet(t);
  };

  const st = STATUS[status];
  // A discoverable quick-pick: a visible row of the common scores for this hole (par-2 … par+3), no gesture needed.
  const quick: number[] = [];
  for (let v = clamp(par - 2); v <= clamp(par + 3); v++) if (!quick.includes(v)) quick.push(v);

  return (
    <div className={`scorepad ${compact ? "sp-compact" : ""} ${hideStatus ? "sp-nostatus" : ""} ${st.cls}`}>
      <div className="sp-main">
        {!hideStatus && <span className="sp-dot" role="img" title={st.label} aria-label={`Score ${st.label}`}>
          {status === "pending" && <CloudOff size={11} strokeWidth={2.6} />}
          {status === "confirmed" && <Check size={11} strokeWidth={3} />}
          {(status === "conflict" || status === "rejected") && <AlertTriangle size={11} strokeWidth={2.6} />}
        </span>}
        <button className="sp-step" onClick={() => doAdjust(-1)} aria-label={`${label ? label + ": " : ""}one stroke fewer`} disabled={has && (value as number) <= min}><Minus size={18} strokeWidth={2.4} /></button>
        <button
          className={`sp-num ${has && scoreTone && rel != null ? scoreTone(rel) : ""} ${has ? "" : "sp-ghost"}`}
          // Tapping an EMPTY cell logs par (1-tap). Tapping an ENTERED cell never silently changes it — it
          // just re-announces the value; corrections use +/- , the quick-pick, or clear.
          onClick={() => { if (!has) doSet(par); }}
          aria-label={has ? `${label ? label + " " : ""}score ${value}${rel != null ? `, ${rel === 0 ? "even" : rel > 0 ? rel + " over" : -rel + " under"}` : ""}` : `${par}, ${label ? label + ": " : ""}tap to log par`}
        >
          <span className="sp-val">{has ? value : par}</span>
          {has && rel != null && <small className="sp-rel">{rel === 0 ? "E" : rel > 0 ? `+${rel}` : rel}</small>}
        </button>
        <button className="sp-step" onClick={() => doAdjust(1)} aria-label={`${label ? label + ": " : ""}one stroke more`} disabled={has && (value as number) >= max}><Plus size={18} strokeWidth={2.4} /></button>
        {undoTo !== undefined ? (
          <button className="sp-undo" onClick={doUndo} aria-label="undo last change"><RotateCcw size={13} strokeWidth={2.6} />Undo</button>
        ) : has ? (
          <button className="sp-clear" onClick={doClear} aria-label={`${label ? label + ": " : ""}clear score`}><X size={13} strokeWidth={2.6} /></button>
        ) : <span className="sp-clear-spacer" />}
      </div>
      {typing ? (
        <form className="sp-quick sp-typeform" onSubmit={(e) => { e.preventDefault(); const n = parseInt(typed, 10); if (Number.isFinite(n) && n >= min && n <= max) { doSet(n); setTyping(false); setTyped(""); } }}>
          <input className="sp-type" autoFocus type="text" inputMode="numeric" pattern="[0-9]*" maxLength={2} value={typed}
            onChange={(e) => setTyped(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))} aria-label={`${label ? label + ": " : ""}type a score`} placeholder={String(par)} />
          <button type="submit" className="sp-q on" disabled={!typed}>Set</button>
          <button type="button" className="sp-q" onClick={() => { setTyping(false); setTyped(""); }}>Cancel</button>
        </form>
      ) : (
      <div className="sp-quick" role="group" aria-label="quick score">
        {quick.map((v) => (
          <button key={v} className={`sp-q ${value === v ? "on" : ""}`} onClick={() => doSet(v)} aria-label={`set score ${v}`}>{v}</button>
        ))}
        {allowType && <button className="sp-q sp-other" onClick={() => setTyping(true)} aria-label="type another score">Other</button>}
      </div>
      )}
    </div>
  );
}
