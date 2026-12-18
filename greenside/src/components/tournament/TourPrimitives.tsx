// Tournament UI primitives (small, local). Candidates to unify with the shared competition primitives
// (src/components/competition/: CompetitionHeader, LiveStatus, TeamBadge, MatchCard) once those land — see
// docs/review/tournament/NOTES.md "Unification".
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X, Radio, PauseCircle, CheckCircle2, CircleSlash, FileEdit, CalendarClock, ClipboardList } from "lucide-react";
import { STATUS_LABEL, type TourStatus } from "../../lib/tournament";
import { LiveDot } from "./LiveDot"; import type { LiveStatus } from "../../lib/useSpectLive"; // SPECT
import { tourSpectStatus } from "../../lib/spectStatus"; // [DESK8] #23

const STATUS_ICON: Record<TourStatus, ReactNode> = {
  draft: <FileEdit size={13} />, published: <CalendarClock size={13} />, registration: <ClipboardList size={13} />,
  in_progress: <Radio size={13} />, resumed: <Radio size={13} />, suspended: <PauseCircle size={13} />,
  cancelled: <CircleSlash size={13} />, finalized: <CheckCircle2 size={13} />, corrected: <CheckCircle2 size={13} />,
};
// SPECT — `conn`: the live board's connection state, folded into the same chip (one live indicator).
// [DESK8] #23 — label + tone come from the shared public status (src/lib/spectStatus.ts), so the event page, the
// spectator link, the clubhouse display and Course Management say the same thing. `round` (when known) lets
// "Play complete" / "Round n complete" show here exactly as on the public board.
export function StatusChip({ status, conn, round }: { status: TourStatus; conn?: LiveStatus; round?: { n: number; of: number; status: string | null } | null }) {
  const ss = tourSpectStatus(status, round);
  const tone = ss.key === "completed" ? "final" : ss.tone;
  return <span className={"tn-chip tn-chip-" + tone} data-status={ss.key}>{STATUS_ICON[status]}{ss.label || STATUS_LABEL[status]}{conn && (ss.key === "live" || ss.key === "suspended") && <LiveDot status={conn} inline />}</span>;
}

// Segmented single choice (radiogroup), keyboard accessible.
export function Seg<T extends string>({ label, value, options, onChange, small }: { label: string; value: T; options: { id: T; label: string; hint?: string }[]; onChange: (v: T) => void; small?: boolean }) {
  return (
    <div className={"tn-seg" + (small ? " sm" : "")} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className={value === o.id ? "on" : ""} onClick={() => onChange(o.id)}>
          {o.label}{o.hint ? <em>{o.hint}</em> : null}
        </button>
      ))}
    </div>
  );
}

// Bottom sheet / dialog with focus handling + Escape.
export function TnSheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("input, textarea, select, button:not(.tn-x)");
    first?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="tn-modal" onClick={onClose}>
      <div className={"tn-sheet" + (wide ? " wide" : "")} role="dialog" aria-modal="true" aria-labelledby={id} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="tn-sheet-head"><h3 id={id}>{title}</h3><button className="tn-x" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        {children}
      </div>
    </div>
  );
}

// A reasoned action (suspend, DQ, cancel, correction ...): the reason is required and lands in the audit history.
export function ReasonSheet({ title, intro, confirm, danger, onClose, onSubmit, children }: { title: string; intro?: ReactNode; confirm: string; danger?: boolean; onClose: () => void; onSubmit: (reason: string) => Promise<string | null>; children?: ReactNode }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const go = async () => {
    if (!reason.trim()) { setErr("Add a short reason — it is recorded in the event history."); return; }
    setBusy(true); setErr("");
    const e = await onSubmit(reason.trim());
    setBusy(false);
    if (e) setErr(e); else onClose();
  };
  return (
    <TnSheet title={title} onClose={onClose}>
      {intro ? <p className="tn-sheet-intro">{intro}</p> : null}
      {children}
      <label className="tn-field"><span>Reason</span>
        <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Recorded in the event history" />
      </label>
      {err && <p className="tn-err" role="alert">{err}</p>}
      <div className="tn-sheet-acts">
        <button className="tn-btn ghost" onClick={onClose}>Back</button>
        <button className={"tn-btn " + (danger ? "danger" : "primary")} disabled={busy} onClick={go}>{busy ? "Saving…" : confirm}</button>
      </div>
    </TnSheet>
  );
}

export function Fact({ label, value }: { label: string; value: ReactNode }) {
  return <div className="tn-fact"><span>{label}</span><b>{value}</b></div>;
}
