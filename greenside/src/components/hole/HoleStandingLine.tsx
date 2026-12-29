// P15-A — the side game or match standing, on one line inside the hole selector (the map's, the diagram's and the Cup's
// no-map one). Where there is more than the line can say, the selector itself opens the full list: every match and game of
// this round, the presses, and the way to its Games page. Adds one line of text to the card and nothing else to the screen.
import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import GameSheet from "../games/GameSheet";
import { LIST, type Standing } from "../../lib/holeStanding";

export type HoleStandingProps = { list: Standing[]; onPress?: (game: "sixes" | "nassau", hole: number) => void; onAll?: () => void; allLabel?: string };
/** `children` = the hole number, par and yards the line belongs under. */
export default function HoleStandingLine({ list, onPress, onAll, allLabel, children }: HoleStandingProps & { children: ReactNode }) {
  const [open, setOpen] = useState(false), s = list[0];
  if (!s || s.rank >= LIST) return <>{children}</>;
  const canPress = !!onPress && list.some((x) => x.press?.start != null), more = list.length > 1 || canPress || list.some((x) => x.press?.list.length) || !!onAll;
  const body = <>{children}
    <div className={`hstd t-${s.tone}`} data-testid="hole-standing" data-key={s.key}><span className="hstd-l">
      <span className="hstd-g">{s.game + " · "}</span>{s.scope && <span className="hstd-s">{s.scope + " · "}</span>}
      {s.who && <span className="hstd-w">{s.who + (s.text ? " " : "")}</span>}{s.text && <b className="hstd-v">{s.text}</b>}{s.detail && <span className="hstd-d">{" · " + s.detail}</span>}
      {more && canPress && <em className="hstd-p">Press</em>}{more && <ChevronRight size={14} strokeWidth={2.6} aria-hidden="true" />}{/* one or the other, by width */}
    </span></div></>;
  return (<>
    {/* The whole middle of the card is the finger target, so the line itself can stay one line high. Its name is what it shows (a label of its own
        would hide the hole and the par from a screen reader, or say something else than the eye sees), and what it opens. */}
    {more ? <button type="button" className="hstd-mid hstd-tap" aria-haspopup="dialog" onClick={() => setOpen(true)}>{body}<span className="sr-only"> All standings{canPress ? " and press" : ""}</span></button> : <div className="hstd-mid">{body}</div>}
    {open && <GameSheet open title="Standings" onClose={() => setOpen(false)}>
      <div className="hstd-list" data-testid="standings-sheet">
        {[...list].sort((x, y) => (x.n || 0) - (y.n || 0)).map((x) => (
          <div className="hstd-row" key={x.key} data-key={x.key}>
            <div className="hstd-r"><span>{[x.game, x.scope].filter(Boolean).join(" · ")}</span><b>{[x.who, x.text].filter(Boolean).join(" ")}{x.detail && <small>{x.detail}</small>}</b></div>
            {x.press?.list.map((p) => <div className="hstd-r pressed" key={p.start}><span>Press from {p.start}</span><b>{p.text}</b></div>)}
            {onPress && x.press?.start != null && <button type="button" className="pressbtn" onClick={() => onPress(x.press!.game, x.press!.start!)}>Press from hole {x.press.start}</button>}
            {onPress && x.press?.undo != null && <button type="button" className="pressbtn on" onClick={() => onPress(x.press!.game, x.press!.undo!)}>Undo press</button>}
          </div>))}
        {onAll && <button type="button" className="ghostbtn" onClick={() => { setOpen(false); onAll(); }}>{allLabel}</button>}
      </div>
    </GameSheet>}
  </>);
}
