// A Ryder Cup match that uses handicaps and has a golfer with none: scores are kept, but it has no strokes, no result and
// no points until the commissioner sets the handicap or decides that golfer plays at 0. The server holds the same rule.
import { useState } from "react";
import { hcpWaiting } from "../../lib/cupWhs";
import RoundHandicaps from "../RoundHandicaps";

const names = (ps: any[]): string => { const n = ps.map((p) => String(p.name || "Golfer")); return n.length < 2 ? n[0] : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`; };

/** The commissioner's sheet for a whole roster or one match: a handicap each, or "Play at 0". */
export function CupHandicaps({ players, send, onClose }: { players: any[]; send: (m: any) => boolean; onClose: () => void }) {
  return <RoundHandicaps players={players} plus={10} zero onClose={onClose}
    onSave={(c, z) => [...c.map(([id, hcp]) => ({ type: "rosterUpdate", id, hcp })), ...z.map(([id, play0]) => ({ type: "rosterUpdate", id, play0 }))].every((m) => send(m))} />;
}

export function HcpWait({ state, mt, isAdmin, send }: { state: any; mt: any; isAdmin: boolean; send: (m: any) => boolean }) {
  const [open, setOpen] = useState(false);
  const who = hcpWaiting(state, mt); if (!who.length && !open) return null;
  return (
    <>
      {who.length > 0 && <div className="hcp-wait" role="status" data-testid="hcp-wait">
        <span><b>{names(who)} {who.length === 1 ? "has" : "have"} no handicap.</b> Scores are saved. {isAdmin ? "The match has no result until you decide." : "The commissioner decides before the match has a result."}</span>
        {isAdmin && !state.finalizedAt && <button className="linkbtn" onClick={() => setOpen(true)}>Set handicap</button>}
      </div>}
      {open && <CupHandicaps players={(state.roster || []).filter((p: any) => [...mt.sideA, ...mt.sideB].includes(p.id))} send={send} onClose={() => setOpen(false)} />}
    </>
  );
}
