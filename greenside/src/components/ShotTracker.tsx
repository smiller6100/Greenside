// R-SHARED-1 / P2 — the shared shot-tracking UI used by EVERY format's hole view (everyday Round, Ryder Cup,
// and future formats), so the control looks and behaves identically everywhere. Pairs with useShotTracking
// (the one logic implementation). The markup here is lifted verbatim from everyday golf (the reference) so
// its appearance is unchanged. Distance display honors the viewer's unit preference (dispDist/dispUnit).
import { MapPin } from "lucide-react";
import { dispDist, dispUnit } from "../lib/prefs";
import type { Club } from "../lib/bag";
import type { Shot } from "../lib/useShotTracking";

const DEFAULT_CLUBS = ["Dr", "3w", "5w", "Hyb", "3i", "4i", "5i", "6i", "7i", "8i", "9i", "PW", "GW", "SW", "LW"];

export default function ShotTracker({ bag, club, setClub, shots, onMark, onUndo, note }: {
  bag: Club[];
  club: string;
  setClub: (c: string) => void;
  shots: Shot[];
  onMark: () => void;   // record a shot for the current hole (validated against a current fix inside the hook)
  onUndo: () => void;   // remove the last shot on the current hole
  note?: string;        // transient feedback (e.g. why a shot couldn't be recorded)
}) {
  const names = bag.filter((c) => c.type !== "putter").map((c) => c.name);
  const clubNames = names.length ? names : DEFAULT_CLUBS;
  return (
    <>
      <div className="clubrow">
        {clubNames.map((c) => <button key={c} className={`clubchip ${club === c ? "on" : ""}`} onClick={() => setClub(c)}>{c}</button>)}
      </div>
      <button className="markbtn" onClick={onMark}><MapPin size={15} /> Mark {club} at my spot</button>
      {note && <div className="shot-note" role="status">{note}</div>}
      {shots.length > 0 && (
        <div className="shotlist">
          {shots.map((s, i) => (
            <div className="shotrow" key={i}><span className="sr-n">{i + 1}</span><span className="sr-club">{s.club}</span><span className="sr-dist">{s.dist != null ? `${dispDist(s.dist)} ${dispUnit()}` : "–"}</span></div>
          ))}
          <button className="shotundo" onClick={onUndo}>Undo last shot</button>
        </div>
      )}
    </>
  );
}
