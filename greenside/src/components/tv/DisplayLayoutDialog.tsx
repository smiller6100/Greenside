import { useState } from "react";
import { Dialog } from "../ui/Dialog";
import { TV_LAYOUTS, type TvLayout } from "../../lib/courseDisplay";

// DISPLAY-B — the one question asked before a display goes full screen: what should it show? The choice is
// remembered on this device by the caller. Shared by Course management (TV mode) and the standalone display.
export default function DisplayLayoutDialog({ value, onClose, onStart, onChange, startLabel, mapped, courses, course }: {
  value: TvLayout; onClose: () => void; onStart: (l: TvLayout, course?: string | null) => void; startLabel: string;
  /** GAP3 — the club's listed courses / layouts (only when there is more than one) and the one shown now */
  courses?: { id: string; name: string; layout: string | null }[]; course?: string | null;
  /** A display that is already showing passes this: each choice is applied and remembered as it is made, so closing
   *  the dialog keeps it. Without it (the question asked before a display starts) only the footer button applies. */
  onChange?: (l: TvLayout, course?: string | null) => void;
  /** false: the course cannot be drawn right now (the choice is still kept for when it can) */
  mapped: boolean;
}) {
  const [l, setL] = useState<TvLayout>(value);
  const many = !!courses && courses.length > 1;
  const [c, setC] = useState<string>(course && courses?.some((x) => x.id === course) ? course : courses?.[0]?.id || "");
  const courseArg = (id: string) => (many ? (id === courses![0].id ? null : id) : undefined);
  return (
    <Dialog title="Display layout" onClose={onClose} testId="dsp-layout-dialog" className="sheet m9-dialog dsp-dialog" backdropClassName="modal dsp-modal"
      foot={<button className="cm-btn primary dsp-start" data-testid="dsp-start" onClick={() => onStart(l, courseArg(c))}>{startLabel}</button>}>
      {many && <label className="dsp-coursepick">Course shown on this screen
        <select className="cm-input" data-testid="dsp-coursepick" value={c} onChange={(e) => { setC(e.target.value); onChange?.(l, courseArg(e.target.value)); }}>{courses!.map((x) => <option key={x.id} value={x.id}>{x.name}{x.layout ? ` (${x.layout})` : ""}</option>)}</select>
      </label>}
      <div className="dsp-choices" role="radiogroup" aria-label="Display layout">
        {TV_LAYOUTS.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={l === o.id} className={"dsp-choice" + (l === o.id ? " on" : "")} data-layout={o.id} onClick={() => { setL(o.id); onChange?.(o.id, courseArg(c)); }}>
            <span className={`dsp-pic dsp-pic-${o.id}`} aria-hidden="true"><i className="m" /><i className="b" /></span>
            <span className="dsp-choice-t"><b>{o.label}</b><small>{o.hint}</small></span>
          </button>
        ))}
      </div>
      {!mapped && <p className="dsp-dialog-note">The course map is not available right now, so the leaderboard fills the screen until it is. Your choice is kept.</p>}
    </Dialog>
  );
}
