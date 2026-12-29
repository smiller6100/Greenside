// Track Shot on the hole: a small section directly under the distances, the same width and the same surface, in every format. One club, one button.
// The club opens a wheel beside it (the hole and the Mark button stay in reach); the club under the middle line is the club, so there is nothing to
// confirm. What a shot is, when GPS allows one and where it is kept is all in useShotTracking: this file only shows it.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronsUpDown, MapPin, Undo2, X } from "lucide-react";
import { useOverlay } from "../../lib/overlay9";
import { dispDist, dispUnit } from "../../lib/prefs";
import { measuredStart } from "../../lib/shotRules";
import { useFocusReturn } from "./useHoleViewport";
import { sameClub } from "./useHoleShots";
import type { ClubRef, Shot, ShotResult } from "../../lib/useShotTracking";

const ROW = 44, DONE_MS = 2200;
const calm = () => { try { return document.documentElement.getAttribute("data-appearance") === "apex-low" || matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return true; } };
const about = (s: Shot) => !!s.from && !measuredStart(s.from);
const long = (s: Shot) => (s.dist == null ? "no distance" : `${about(s) ? "about " : ""}${dispDist(s.dist)} ${dispUnit()}${s.aim && s.side != null ? `, ${s.side ? `${dispDist(Math.abs(s.side))} ${s.side > 0 ? "right" : "left"}` : "on line"}` : ""}`);

/** The clubs on a drum: the one in the middle is chosen as it arrives there. */
function ClubWheel({ clubs, selected, onSelect, onClose }: { clubs: ClubRef[]; selected: ClubRef; onSelect: (c: ClubRef) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null), raf = useRef(0), at = useRef(Math.max(0, clubs.findIndex((c) => sameClub(c, selected))));
  useOverlay({ open: true, onClose, panel: box, lockScroll: false, trapFocus: false });
  const turn = useCallback(() => {
    const el = box.current; if (!el) return; const still = calm();
    [...el.children].forEach((c, i) => { const d = (i * ROW - el.scrollTop) / ROW, n = Math.min(3, Math.abs(d)), s = (c as HTMLElement).style; s.opacity = String(1 - n * 0.27); s.transform = still ? "" : `perspective(420px) rotateX(${(-d * 21).toFixed(1)}deg) scale(${(1 - n * 0.045).toFixed(3)})`; });
  }, []);
  useLayoutEffect(() => { const el = box.current; if (!el) return; el.scrollTop = at.current * ROW; turn(); el.focus({ preventScroll: true }); return () => cancelAnimationFrame(raf.current); }, [turn]);
  const scrolled = () => {
    const el = box.current; if (!el) return; cancelAnimationFrame(raf.current); raf.current = requestAnimationFrame(turn);
    const i = Math.max(0, Math.min(clubs.length - 1, Math.round(el.scrollTop / ROW))); if (i !== at.current) { at.current = i; onSelect(clubs[i]); }
  };
  const to = (i: number) => box.current?.scrollTo({ top: Math.max(0, Math.min(clubs.length - 1, i)) * ROW, behavior: calm() ? "auto" : "smooth" });
  const key = (e: React.KeyboardEvent) => {
    const step = ({ ArrowDown: 1, ArrowUp: -1, Home: -99, End: 99 } as Record<string, number>)[e.key];
    if (step) { e.preventDefault(); to(at.current + step); } else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClose(); }
  };
  return (
    <div className="tks-wheel" data-testid="club-wheel">
      <i className="tks-mid" aria-hidden />
      <div className="tks-drum" role="listbox" aria-label="Club" tabIndex={0} ref={box} onScroll={scrolled} onKeyDown={key} aria-activedescendant={`tks-c${clubs.findIndex((c) => sameClub(c, selected))}`}>
        {clubs.map((c, i) => <div key={c.id || c.name} id={`tks-c${i}`} role="option" aria-selected={sameClub(c, selected)} className="tks-opt" onClick={() => { at.current = i; onSelect(c); onClose(); }}><span>{c.name}</span></div>)}
      </div>
    </div>
  );
}

export interface TrackShotProps { hole: number; clubs: ClubRef[]; selected: ClubRef; onSelect: (c: ClubRef) => void; shots: Shot[]; onMark: () => ShotResult; onUndo: () => void; onClose: () => void }
export default function TrackShot({ hole, clubs, selected, onSelect, shots, onMark, onUndo, onClose }: TrackShotProps) {
  const [open, setOpen] = useState<"" | "club" | "list">(""), [done, setDone] = useState(0), last = shots[shots.length - 1];
  const field = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null), row = useRef<HTMLButtonElement>(null), shut = useCallback(() => setOpen(""), []);
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(0), DONE_MS); return () => clearTimeout(t); }, [done]);
  useEffect(() => { setOpen(""); setDone(0); }, [hole]);
  useEffect(() => { if (!last) setOpen((o) => (o === "list" ? "" : o)); }, [!last]); // eslint-disable-line react-hooks/exhaustive-deps
  useFocusReturn(open === "club", () => field.current); useFocusReturn(open === "list", () => row.current);
  useOverlay({ open: open === "list", onClose: shut, panel: list, lockScroll: false, trapFocus: false });
  const mark = () => { shut(); setDone(onMark().ok ? Date.now() : 0); };
  return (
    <>
      {/* the map underneath must not take the tap that puts the wheel away: there a tap sets the target */}
      {open && <div className="tks-back" onClick={shut} aria-hidden />}
      <section className="glmap-shot" data-testid="track-shot" aria-label="Track shot">
        <div className="tks-hd"><span>Track Shot</span><button onClick={onClose} aria-label="Close Track Shot"><X size={16} /></button></div>
        <button ref={field} className="tks-club" data-testid="shot-club" aria-haspopup="listbox" aria-expanded={open === "club"} aria-label={`Club: ${selected.name}`} onClick={() => setOpen((o) => (o === "club" ? "" : "club"))}><span>{selected.name}</span><ChevronsUpDown size={14} aria-hidden /></button>
        <button className={"tks-mark" + (done ? " done" : "")} data-testid="shot-mark" onClick={mark}>{done ? <Check size={16} strokeWidth={3} aria-hidden /> : <MapPin size={15} aria-hidden />}{done ? "Marked" : "Mark"}</button>
        {last && (
          <div className="tks-last">
            <button ref={row} data-testid="shot-last" aria-expanded={open === "list"} aria-label={`Shot ${shots.length}, ${last.club}, ${long(last)}. Show the shots on this hole`} onClick={() => setOpen((o) => (o === "list" ? "" : "list"))}><span>Shot {shots.length}</span><b>{last.dist == null ? "\u2013" : `${about(last) ? "\u2248" : ""}${dispDist(last.dist)}`}{last.dist == null ? null : <em>{dispUnit()}</em>}</b></button>
            <button data-testid="shot-undo" aria-label="Undo last shot" onClick={onUndo}><Undo2 size={16} /></button>
          </div>
        )}
        <span className="sr-only" role="status">{done && last ? `Shot ${shots.length} marked: ${last.club}, ${long(last)}` : ""}</span>
        {open === "club" && <ClubWheel clubs={clubs} selected={selected} onSelect={onSelect} onClose={shut} />}
        {open === "list" && (
          <div className="tks-list" role="dialog" aria-label={`Shots on hole ${hole}`} data-testid="shot-list" ref={list}>
            <div className="tks-hd"><span>Hole {hole} shots</span><button onClick={shut} aria-label="Close"><X size={16} /></button></div>
            <ol>{shots.map((s, i) => <li key={s.id || i}><span>{i + 1}</span><b>{s.club}</b><em>{long(s)}</em></li>)}</ol>
          </div>
        )}
      </section>
    </>
  );
}
