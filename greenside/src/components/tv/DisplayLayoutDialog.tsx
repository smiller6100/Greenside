import { useState } from "react";
import { Dialog } from "../ui/Dialog";
import { TV_LAYOUTS, type TvLayout } from "../../lib/courseDisplay";

// DISPLAY-B — the one question asked before a display goes full screen: what should it show? The choice is
// remembered on this device by the caller. Shared by Course management (TV mode) and the standalone display.
export default function DisplayLayoutDialog({ value, onClose, onStart, startLabel, mapped }: {
  value: TvLayout; onClose: () => void; onStart: (l: TvLayout) => void; startLabel: string;
  /** false: the course cannot be drawn right now (the choice is still kept for when it can) */
  mapped: boolean;
}) {
  const [l, setL] = useState<TvLayout>(value);
  return (
    <Dialog title="Display layout" onClose={onClose} testId="dsp-layout-dialog" className="sheet m9-dialog dsp-dialog" backdropClassName="modal dsp-modal"
      foot={<button className="cm-btn primary dsp-start" data-testid="dsp-start" onClick={() => onStart(l)}>{startLabel}</button>}>
      <div className="dsp-choices" role="radiogroup" aria-label="Display layout">
        {TV_LAYOUTS.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={l === o.id} className={"dsp-choice" + (l === o.id ? " on" : "")} data-layout={o.id} onClick={() => setL(o.id)}>
            <span className={`dsp-pic dsp-pic-${o.id}`} aria-hidden="true"><i className="m" /><i className="b" /></span>
            <span className="dsp-choice-t"><b>{o.label}</b><small>{o.hint}</small></span>
          </button>
        ))}
      </div>
      {!mapped && <p className="dsp-dialog-note">The course map is not available right now, so the leaderboard fills the screen until it is. Your choice is kept.</p>}
    </Dialog>
  );
}
