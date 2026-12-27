// The handicaps of a roster, set after it was made: an everyday round (Edit round, or one tap from the leaderboard note
// when somebody has none) and a Ryder Cup (Players & teams). A blank field is "No handicap", never 0. The server decides
// who may change what: the organizer anyone's, a golfer their own.
import { useState } from "react";
import { Sheet } from "./ui/Sheet";
import { hcpUnset, readHcp, showHcp } from "../lib/hcp";

type Player = { id: string; name: string; hcp: number; hcpSet?: boolean; hx?: number };

export const hcpDraft = (ps: Player[]): Record<string, string> => Object.fromEntries(ps.map((p) => [p.id, hcpUnset(p) ? "" : showHcp(p.hx ?? p.hcp)]));
/** Only what was changed, as [player id, handicap or null (not set)]. */
export const hcpChanges = (ps: Player[], d: Record<string, string>): [string, number | null][] => {
  const was = hcpDraft(ps);
  return ps.filter((p) => d[p.id] !== undefined && d[p.id] !== was[p.id]).map((p) => [p.id, readHcp(d[p.id])]);
};

export function HcpRows({ players, value, onChange }: { players: Player[]; value: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  return (
    <div className="rhcp" data-testid="round-hcps">
      {players.map((p) => (
        <label className="rhcp-row" key={p.id}>
          <span className="rhcp-nm">{p.name}{!value[p.id] && <em className="hcp-none">No handicap</em>}</span>
          <input className="phcp" inputMode="decimal" placeholder="Set" aria-label={`${p.name} handicap`} value={value[p.id] ?? ""}
            onChange={(e) => onChange({ ...value, [p.id]: e.target.value.replace(/[^0-9.+]/g, "").slice(0, 4) })} />
        </label>
      ))}
    </div>
  );
}

/** plus: the best plus handicap the event accepts (0 = none). */
export default function RoundHandicaps({ players, plus = 0, onSave, onClose }: { players: Player[]; plus?: number; onSave: (c: [string, number | null][]) => boolean; onClose: () => void }) {
  const [list] = useState(() => [...players].sort((a, b) => +hcpUnset(b) - +hcpUnset(a))); // who has none comes first, and rows stay put while typing
  const [v, setV] = useState(() => hcpDraft(list));
  const changes = hcpChanges(list, v), bad = changes.some(([id, h]) => (h == null ? v[id] !== "" : h > 54 || h < -plus));
  return (
    <Sheet title="Handicaps" className="sheet p14s" onClose={onClose} dirty={changes.length > 0} testId="round-hcp-sheet" focusFirst
      foot={<button className="primary" disabled={!changes.length || bad} onClick={() => { if (onSave(changes)) onClose(); }}>Save</button>}>
      <HcpRows players={list} value={v} onChange={setV} />
    </Sheet>
  );
}
