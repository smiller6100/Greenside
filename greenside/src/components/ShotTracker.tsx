// R-SHARED-1 / P2 — the shared shot-tracking UI used by EVERY format's hole view (everyday Round, Ryder Cup,
// and future formats), so the control looks and behaves identically everywhere. Pairs with useShotTracking
// (the one logic implementation). Clubs are selected by STABLE id (duplicate display names work); the caller
// resolves the club list (real bag clubs carry ids, the generic fallback carries names only).
import { MapPin } from "lucide-react";
import { dispDist, dispUnit } from "../lib/prefs";
import { shotTotal, signedIn } from "../lib/shotStore"; import { measuredStart } from "../lib/shotRules"; // P16-B1
import type { Shot, ClubRef } from "../lib/useShotTracking";

const sameClub = (a: ClubRef, b: ClubRef) => (a.id && b.id ? a.id === b.id : !a.id && !b.id && a.name === b.name);

export default function ShotTracker({ clubs, selected, onSelect, shots, onMark, onUndo, note }: {
  clubs: ClubRef[];              // resolved by the caller: bag clubs (with ids) or the generic fallback (names)
  selected: ClubRef;
  onSelect: (c: ClubRef) => void;
  shots: Shot[];
  onMark: () => void;            // record a shot for the current hole (validated against a current fix in the hook)
  onUndo: () => void;            // remove the last shot on the current hole
  note?: string;                 // transient feedback (e.g. why a shot couldn't be recorded)
}) {
  return (
    <>
      <div className="clubrow">
        {clubs.map((c) => <button key={c.id || c.name} className={`clubchip ${sameClub(c, selected) ? "on" : ""}`} onClick={() => onSelect(c)}>{c.name}</button>)}
      </div>
      <button className="markbtn" onClick={onMark}><MapPin size={15} /> Mark {selected.name} at my spot</button>
      {signedIn() && shotTotal() === 0 && <div className="shot-note" data-testid="shots-private">Shots save to your account. Only you see them.</div>}
      {note && <div className="shot-note" role="status">{note}</div>}
      {shots.length > 0 && (
        <div className="shotlist">
          {shots.map((s, i) => (
            <div className="shotrow" key={i}><span className="sr-n">{i + 1}</span><span className="sr-club">{s.club}</span><span className="sr-dist">{s.dist != null ? `${s.from && !measuredStart(s.from) ? "about " : ""}${dispDist(s.dist)} ${dispUnit()}${s.aim && s.side != null ? `, ${s.side ? `${dispDist(Math.abs(s.side))} ${s.side > 0 ? "right" : "left"}` : "on line"}` : ""}` : "–"}</span></div>
          ))}
          <button className="shotundo" onClick={onUndo}>Undo last shot</button>
        </div>
      )}
    </>
  );
}
