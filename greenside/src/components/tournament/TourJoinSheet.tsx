// OWNER5B (TOUR7 finding) — a tournament round opened by its code (#/r/CODE) asks "playing or watching?" in the
// tournament's own terms instead of the everyday "Join the outing" sheet (a tournament field is managed by the
// committee: a golfer cannot pick a foursome or add themselves here). "I'm playing in this event" goes through
// the existing entrant flow (playTournament: account or this device's guest entry -> my card); "Watch" is the
// spectator view. Anything the entrant flow can't resolve here (not entered, waitlisted, not checked in, ...)
// points to the event page, which owns registration, sign-in and check-in.
import { useState } from "react";
import { Eye, Flag, Trophy } from "lucide-react";
import { playTournament, errText } from "../../lib/tournamentApi";
import { Sheet } from "../ui/Sheet"; // MODAL9

export default function TourJoinSheet({ code, state, onWatch, onEntered }: {
  code: string;
  state: any;
  onWatch: () => void;
  onEntered: () => void;
}) {
  const parent = String(state?.tourParent || code);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const name = String(state?.name || "This event");
  const play = async () => {
    setBusy(true); setErr(null);
    const r = await playTournament(parent);
    setBusy(false);
    if (!r.ok) { setErr(r.error || "unknown"); return; }
    // playTournament stored the entry and set location.hash to the entrant's round. When that is THIS round the
    // hash doesn't change (no remount), so the screen picks the stored identity up itself.
    onEntered();
  };
  return (
    /* MODAL9 — the X / Escape / Back exit to the event page (or Home) without entering or watching anything:
       "playing or watching" is a choice, never a side effect of closing. */
    <Sheet title={name} className="sheet tjs" backdropClose={false}
      subtitle={<span className="tjs-badge"><Trophy size={14} aria-hidden="true" /> Tournament</span>}
      onClose={() => { location.hash = state?.tourParent ? `#/t/${parent}` : "#/"; }}>
      <p>The field is set by the committee. Open your own card if you're playing, or follow the event.</p>
      {err && (
        <div className="tjs-err" role="alert">
          <span>{errText(err)}{err === "not-entered" ? " If you entered on another device or with an account, open the event page to sign in." : ""}</span>
          <button type="button" className="tjs-link" onClick={() => { location.hash = `#/t/${parent}`; }}>Open the event page</button>
        </div>
      )}
      <button type="button" className="primary tjs-play" disabled={busy} onClick={play}><Flag size={18} aria-hidden="true" /> {busy ? "Opening your card…" : "I'm playing in this event"}</button>
      <button type="button" className="tjs-watch" onClick={onWatch}><Eye size={18} aria-hidden="true" /> Watch</button>
    </Sheet>
  );
}
