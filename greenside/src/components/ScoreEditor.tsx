// OWNER-3 — THE shared score-and-statistics editor. Every scorecard cell tap and every hole-view "open the pad"
// action, in every format (everyday Full Card, outing, league, tournament, Ryder Cup Scorecard tab + hole view,
// historical entry/import, authorized corrections), opens this one sheet.
//
// What it shows, top to bottom:
//   • hole identity, prominent: big hole number, par, card yardage, stroke index, handicap strokes on the hole
//   • who is being edited (golfer, or a team ball with its colour)
//   • strokes: the shared <ScorePad> (large −/+, quick-score row par−2…par+3, "Other" direct numeric entry,
//     clear + bound undo, per-cell sync state). An unscored hole shows par as a GHOST suggestion — nothing is
//     recorded until the golfer taps.
//   • putts: large −/+ and a 0–3 quick row. Blank = unknown; 0 is a valid recorded value.
//   • fairway (par 4+ only): Left · Hit · Right. Tap the selected choice again to return to "not recorded".
//     Hidden on a par 3 (putts stay).
//   • stats are optional and only offered when they are TRULY attributable to the entity (a team ball never
//     records individual stats; the caller passes `statsNote` instead of `stats`).
//   • footer: "Done" for an isolated correction; "Save & next hole" only for sequential personal entry.
//
// The editor never writes anything itself: every change goes through the caller's AUTHORITATIVE send path
// (the shared durable outbox — useRound for rounds, lib/cupOps for the Ryder Cup — or local historical state),
// and shows the caller's honest per-operation state — it never claims "saved" on its own.
//
// A1 — honest completion:
//   • `ops` gives each field (strokes / putts / fairway) its own state chip: Saved · Saving… · On this device
//     (durably queued offline) · Not stored offline (queued in memory only) · Not saved (refused/conflict).
//   • `issues` lists every unresolved refusal/conflict for THIS cell with its recovery actions (Retry, Discard,
//     Keep mine / Use theirs). While any is open, or putts exceed strokes, "Save & next" is disabled and "Done"
//     becomes a plain "Close" — closing never implies success; the card cell keeps its badge and the screen
//     keeps its banner. Durably queued offline changes do NOT block advancing (their chip stays explicit).
//   • putts can never be recorded above the recorded strokes; lowering strokes below recorded putts keeps both
//     values and prompts a one-tap fix (set putts to strokes / clear putts) — never silent data loss.
//   • fairway: Left · Hit · Right · Missed (side unknown) — the existing wire format (fir + optional fwMiss).
import { useEffect, useRef, type ReactNode } from "react";
import { X, Check, ArrowLeft, ArrowRight, Minus, Plus, ChevronRight, Lock, CloudOff, AlertTriangle, RefreshCw } from "lucide-react";
import ScorePad from "./ScorePad";
import type { CellStatus } from "../lib/useRound";
import type { FairwayVal } from "../lib/fairway";
import { dispDist, dispUnit } from "../lib/prefs";

export interface ScoreEditorStats {
  putts: number | null;
  fairway: FairwayVal;
  onPutts: (v: number | null) => void;
  onFairway: (v: FairwayVal) => void;
  status?: "pending" | "error";          // caller's honest state for the stat writes
}

// none = nothing recorded · saved = server confirmed · saving = queued + connected, awaiting the ack ·
// offline = durably queued on this device · local = queued but this device can't store it durably ·
// rejected = refused by the server or in conflict (needs the golfer).
export type OpState = "none" | "saved" | "saving" | "offline" | "local" | "rejected";
export interface EditorIssue { id: string; what: string; why: string; actions: { label: string; onClick: () => void; primary?: boolean }[] }

const OP_CHIP: Record<Exclude<OpState, "none">, { cls: string; text: string }> = {
  saved: { cls: "ok", text: "Saved" },
  saving: { cls: "wait", text: "Saving…" },
  offline: { cls: "dev", text: "On this device" },
  local: { cls: "warn", text: "Not stored offline" },
  rejected: { cls: "err", text: "Not saved" },
};
function OpChip({ s, what }: { s?: OpState; what: string }) {
  if (!s || s === "none") return null;
  const c = OP_CHIP[s];
  return (
    <span className={`se-op ${c.cls}`} role="status" aria-label={`${what}: ${c.text}`} data-op={s}>
      {s === "saved" ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : s === "saving" ? <RefreshCw size={12} aria-hidden="true" /> : s === "offline" || s === "local" ? <CloudOff size={12} aria-hidden="true" /> : <AlertTriangle size={12} aria-hidden="true" />}
      {c.text}
    </span>
  );
}

export interface ScoreEditorProps {
  hole: { num: number; par: number | null; yards?: number | null; si?: number | null };   // par null = unknown (historical, no course)
  entity: { name: string; kind?: "golfer" | "team"; color?: string; sub?: string; isMe?: boolean };
  pops?: number;                         // handicap strokes this entity receives on this hole
  value: number | null;
  status: CellStatus;
  cellId: string;
  rev?: number; ackRev?: number;
  onAdjust: (d: number) => void;
  onSet: (v: number) => void;
  onClear: () => void;
  onUndo?: (v: number | null, expectedRev: number) => void;
  scoreTone?: (rel: number) => string;
  maxScore?: number;
  stats?: ScoreEditorStats | null;       // omitted/null → no stat controls
  statsNote?: string;                    // why stats aren't offered (team ball, stats off …)
  readOnly?: boolean;
  readOnlyNote?: string;
  saveNote?: { tone: "info" | "warn" | "err"; text: string } | null;
  onClose: () => void;
  onNext?: () => void;                   // sequential personal entry: "Save & next hole"
  nextLabel?: string;
  hideSyncDot?: boolean;                 // local (historical) entry has no server sync state
  extra?: ReactNode;                     // format-specific field above strokes (e.g. finalized-Cup correction reason)
  ops?: { score?: OpState; putts?: OpState; fairway?: OpState };   // A1 — per-field operation state
  issues?: EditorIssue[];                // A1 — unresolved refusals/conflicts for this cell, with recovery actions
}

export default function ScoreEditor(p: ScoreEditorProps) {
  const { hole, entity, stats } = p;
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = rootRef.current; if (!el) return;
    const first = el.querySelector<HTMLElement>(".sp-num, .se-done");
    first?.focus();
  }, [p.cellId]);
  const parKnown = hole.par != null;
  const par = hole.par ?? 4;               // stepping base only when par is unknown — never displayed or recorded as par
  const isPar3 = parKnown && par <= 3;
  const rel = p.value != null && parKnown ? p.value - par : null;
  const pops = p.pops || 0;
  const U = dispUnit();
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.preventDefault(); p.onClose(); return; }
    if (e.key === "Tab") {
      const root = e.currentTarget as HTMLElement;
      const f = Array.from(root.querySelectorAll<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')).filter((x) => !x.hasAttribute("disabled"));
      if (f.length) { const first = f[0], last = f[f.length - 1], act = document.activeElement as HTMLElement;
        if (e.shiftKey && act === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && act === last) { e.preventDefault(); first.focus(); } }
    }
  };
  const putts = stats?.putts ?? null;
  const fw = stats?.fairway ?? null;
  const setFw = (v: FairwayVal) => stats?.onFairway(fw === v ? null : v);
  // A1 — putts can't exceed the recorded strokes. Lowering strokes below recorded putts keeps both and asks.
  const puttsCap = p.value != null ? Math.min(10, p.value) : 10;
  const puttsExceed = !!stats && putts != null && p.value != null && putts > p.value;
  const issues = p.issues || [];
  const blocked = issues.length > 0 || (!p.readOnly && puttsExceed);   // a read-only view can still hold this device's refused change
  const states = [p.ops?.score, p.ops?.putts, p.ops?.fairway];
  const derivedNote = !p.ops || p.saveNote !== undefined ? null
    : states.includes("rejected") ? { tone: "err" as const, text: "Not saved — fix it below, or close and fix it from the card." }
    : states.includes("local") ? { tone: "warn" as const, text: "Offline, and this device can't store scores — keep this screen open until it reconnects." }
    : states.includes("offline") ? { tone: "warn" as const, text: "Saved on this device — it sends automatically when you're back online. You can keep going." }
    : states.includes("saving") ? { tone: "info" as const, text: "Saving…" } : null;
  const note = p.saveNote ?? derivedNote;

  return (
    <div className="editwrap se-wrap" onClick={p.onClose}>
      <div ref={rootRef} className={`cellcard score-editor ${p.readOnly ? "ro" : ""}`} role="dialog" aria-modal="true"
        aria-label={`${p.readOnly ? "View" : "Edit"} ${entity.name} hole ${hole.num}`}
        onClick={(e) => e.stopPropagation()} onKeyDown={onKey}>
        <div className="se-head">
          <div className="se-hole" aria-label={`Hole ${hole.num}`}><span>Hole</span><b>{hole.num}</b></div>
          <div className="se-meta">
            <div className="se-facts">
              <span><em>Par</em> {parKnown ? par : "–"}</span>
              {hole.yards ? <span>{dispDist(hole.yards)} {U}</span> : null}
              {hole.si ? <span><em>SI</em> {hole.si}</span> : null}
              {pops > 0 && <span className="se-pops" aria-label={`${pops} handicap stroke${pops > 1 ? "s" : ""}`}><i aria-hidden="true">{"•".repeat(Math.min(3, pops))}</i>+{pops} stroke{pops > 1 ? "s" : ""}</span>}
            </div>
            <div className="se-who">
              {entity.color && <span className="se-sw" style={{ background: entity.color }} aria-hidden="true" />}
              <b>{entity.name}</b>{entity.isMe && <em className="se-you">You</em>}
              {entity.sub && <span className="se-sub">{entity.sub}</span>}
            </div>
          </div>
          <button className="xbtn se-x" onClick={p.onClose} aria-label="Close"><X size={20} /></button>
        </div>

        {p.readOnly ? (
          <div className="se-ro">
            <div className="se-ro-row"><span>Strokes</span><b>{p.value ?? "–"}</b></div>
            {stats && <div className="se-ro-row"><span>Putts</span><b>{putts ?? "–"}</b></div>}
            {stats && !isPar3 && <div className="se-ro-row"><span>Fairway</span><b>{fw === "hit" ? "Hit" : fw === "left" ? "Missed left" : fw === "right" ? "Missed right" : fw === "miss" ? "Missed" : "–"}</b></div>}
            <p className="se-note"><Lock size={13} /> {p.readOnlyNote || "Read only — you can't change this score."}</p>
          </div>
        ) : (<>
          {p.extra}
          <section className="se-sec" aria-label="Strokes">
            <div className="se-lbl">Strokes{p.value == null && parKnown && <span className="se-hint">Par shown as a suggestion — tap it to record</span>}<OpChip s={p.ops?.score} what="Strokes" /></div>
            <ScorePad cellId={p.cellId} label={entity.name} value={p.value} par={par} rel={rel} status={p.status}
              rev={p.rev} ackRev={p.ackRev} onAdjust={p.onAdjust} onSet={p.onSet} onClear={p.onClear} onUndo={p.onUndo}
              scoreTone={p.scoreTone} max={p.maxScore} allowType hideStatus={p.hideSyncDot || p.value == null} />
          </section>

          {stats ? (
            <section className="se-sec se-stats" aria-label="Statistics">
              <div className="se-lbl">Putts <span className="se-opt">optional</span><OpChip s={p.ops?.putts} what="Putts" /></div>
              <div className="se-putts">
                <button className="se-step" onClick={() => { if (putts == null) return; stats.onPutts(putts - 1 < 0 ? null : putts - 1); }} disabled={putts == null} aria-label="putts minus"><Minus size={20} strokeWidth={2.6} /></button>
                <span className={`se-pn ${putts == null ? "unk" : ""}`} aria-live="polite" aria-label={putts == null ? "putts not recorded" : `${putts} putts`}>{putts ?? "–"}</span>
                <button className="se-step" onClick={() => stats.onPutts(Math.min(puttsCap, (putts ?? 0) + 1))} disabled={putts != null && putts >= puttsCap} aria-label="putts plus"><Plus size={20} strokeWidth={2.6} /></button>
                <div className="se-pq" role="group" aria-label="quick putts">
                  {[0, 1, 2, 3].map((n) => <button key={n} className={putts === n ? "on" : ""} onClick={() => stats.onPutts(putts === n ? null : n)} disabled={n > puttsCap && putts !== n} aria-label={`${n} putts`} aria-pressed={putts === n}>{n}</button>)}
                </div>
              </div>
              {puttsExceed && (
                <div className="se-fix" role="alert">
                  <p><AlertTriangle size={14} aria-hidden="true" /> {putts} putts is more than {p.value} stroke{p.value === 1 ? "" : "s"}. Both are kept until you fix one.</p>
                  <div className="se-fix-acts">
                    <button className="primary" onClick={() => stats.onPutts(p.value)}>Set putts to {p.value}</button>
                    <button className="ghostbtn" onClick={() => stats.onPutts(null)}>Clear putts</button>
                  </div>
                </div>
              )}
              {!isPar3 && (<>
                <div className="se-lbl">Fairway <span className="se-opt">optional</span><OpChip s={p.ops?.fairway} what="Fairway" /></div>
                <div className="se-fw" role="group" aria-label="fairway">
                  <button className={fw === "left" ? "on miss" : ""} onClick={() => setFw("left")} aria-pressed={fw === "left"} aria-label="missed left"><ArrowLeft size={18} strokeWidth={2.6} /><span>Left</span></button>
                  <button className={fw === "hit" ? "on hit" : ""} onClick={() => setFw("hit")} aria-pressed={fw === "hit"} aria-label="fairway hit"><Check size={18} strokeWidth={3} /><span>Hit</span></button>
                  <button className={fw === "right" ? "on miss" : ""} onClick={() => setFw("right")} aria-pressed={fw === "right"} aria-label="missed right"><span>Right</span><ArrowRight size={18} strokeWidth={2.6} /></button>
                  <button className={fw === "miss" ? "on miss" : ""} onClick={() => setFw("miss")} aria-pressed={fw === "miss"} aria-label="missed, side unknown"><X size={16} strokeWidth={2.8} /><span>Missed</span></button>
                </div>
              </>)}
              {stats.status === "error" && <p className="se-note err">A stat didn't save — try again.</p>}
            </section>
          ) : p.statsNote ? <p className="se-note">{p.statsNote}</p> : null}
        </>)}

        {issues.length > 0 && (
          <div className="se-issues" role="alert" aria-label="Changes that didn't save">
            {issues.map((it) => (
              <div className="se-issue" key={it.id}>
                <div className="se-issue-t"><AlertTriangle size={14} aria-hidden="true" /><span><b>{it.what}</b> — {it.why}</span></div>
                <div className="se-issue-a">{it.actions.map((a) => <button key={a.label} className={a.primary ? "primary" : "ghostbtn"} onClick={a.onClick}>{a.label}</button>)}</div>
              </div>
            ))}
          </div>
        )}

        {note && <p className={`se-save ${note.tone}`} role="status">{note.text}</p>}

        <div className="se-foot">
          {p.onNext && !p.readOnly
            ? (<>
                <button className="ghostbtn se-done cell-done" onClick={p.onClose}>{blocked ? "Close" : "Done"}</button>
                <button className="primary se-next" onClick={p.onNext} disabled={blocked} aria-disabled={blocked}>{p.nextLabel || "Save & next hole"}<ChevronRight size={18} /></button>
              </>)
            : blocked
              ? <button className="ghostbtn se-done cell-done se-close-unsaved" onClick={p.onClose}>Close — not everything is saved</button>
              : <button className="primary se-done cell-done" onClick={p.onClose}>{p.readOnly ? "Close" : <><Check size={17} /> Done</>}</button>}
        </div>
      </div>
    </div>
  );
}
