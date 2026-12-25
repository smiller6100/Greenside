// GAMES9 — one leaderboard for every catalog game, built on the Round leaderboard's own row styles (.board .row) so
// a Quota, a Nassau or a skins game reads like the classic Net tab: position, golfer / team, the game's number.
// Match games add their match lines; skins and Vegas a collapsible hole-by-hole list. The allowance and tie rule
// sit in one quiet line at the foot.
import { useState } from "react";
import { Crown, ChevronDown, AlertCircle } from "lucide-react";
import type { Board } from "../../lib/games/round";

export default function GameBoard({ board, me }: { board: Board; me?: string | null }) {
  const [open, setOpen] = useState(false);
  const r = board.result;
  if (!r.ok) return <div className="gb-problem" role="status"><AlertCircle size={18} aria-hidden="true" /><span><b>{board.name}</b> can't be scored yet. {r.problem}</span></div>;
  const anyScore = r.rows.some((x) => x.thru > 0);
  return (
    <div className="gb" data-game={board.gameId}>
      {r.lines && r.lines.length > 0 && (
        <div className="gb-lines">
          {r.lines.map((l, i) => <div className="gb-line" key={i}><span>{l.label}</span><b>{l.status}</b></div>)}
        </div>
      )}
      <div className="board">
        {r.rows.map((x, i) => {
          const mine = !!me && (x.key === me || !!x.members?.includes(me));
          const lead = x.pos === 1 && anyScore;
          return (
            <div key={x.key} className={`row ${lead ? "lead" : ""} ${mine ? "self" : ""}`} style={{ animationDelay: `${i * 50}ms` }}>
              <div className="pos">{lead && r.rows.filter((y) => y.pos === 1).length === 1 ? <Crown size={16} strokeWidth={2.2} /> : x.posLabel}</div>
              <div className="who"><div className="nm">{x.name}{mine && <em>You</em>}{x.provisional && <span className="prov-tag" title="Handicap not set: net is provisional">PROVISIONAL</span>}</div>{x.detail && <div className="mt">{x.detail}</div>}</div>
              <div className="val">{x.display}</div>
            </div>
          );
        })}
      </div>
      {r.holes && r.holes.length > 0 && (
        <>
          <button className={`disclose gb-holes-btn ${open ? "open" : ""}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}><span>Hole by hole</span><ChevronDown size={16} aria-hidden="true" /></button>
          {open && <ol className="gb-holes">{r.holes.map((h) => <li key={h.num}><span>Hole {h.num}</span><b>{h.note}</b></li>)}</ol>}
        </>
      )}
      <p className="foot gb-foot">{board.hcpOff ? "Handicaps are off for this round" : r.allowanceText} · {r.tieText}</p>
    </div>
  );
}
