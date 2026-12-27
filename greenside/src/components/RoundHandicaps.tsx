// The handicaps of a roster, set after it was made: an everyday round (Edit round, or one tap from the leaderboard note
// when somebody has none) and a Ryder Cup (Players & teams). A blank field is "No handicap", never 0. The server decides
// who may change what: the organizer anyone's, a golfer their own.
import { useState } from "react";
import { Sheet } from "./ui/Sheet";
import { hcpUnset, readHcp, showHcp } from "../lib/hcp";

type Player = { id: string; name: string; hcp: number; hcpSet?: boolean; hcp0?: boolean; hx?: number };

export const hcpDraft = (ps: Player[]): Record<string, string> => Object.fromEntries(ps.map((p) => [p.id, hcpUnset(p) ? "" : showHcp(p.hx ?? p.hcp)]));
/** Only what was changed, as [player id, handicap or null (not set)]. */
export const hcpChanges = (ps: Player[], d: Record<string, string>): [string, number | null][] => {
  const was = hcpDraft(ps);
  return ps.filter((p) => d[p.id] !== undefined && d[p.id] !== was[p.id]).map((p) => [p.id, readHcp(d[p.id])]);
};

export function HcpRows({ players, value, onChange, zero, onZero }: { players: Player[]; value: Record<string, string>; onChange: (v: Record<string, string>) => void; zero?: Record<string, boolean>; onZero?: (id: string) => void }) {
  const Row = onZero ? "div" : "label";     // with a second control in the row, only the field's own name labels it
  return (
    <div className="rhcp" data-testid="round-hcps">
      {players.map((p) => (
        <Row className="rhcp-row" key={p.id}>
          <span className="rhcp-nm">{p.name}{!value[p.id] && <em className="hcp-none">No handicap</em>}</span>
          {onZero && !value[p.id] && <button type="button" className={`rhcp-zero ${zero?.[p.id] ? "on" : ""}`} aria-pressed={!!zero?.[p.id]} aria-label={`${p.name}: play at 0`} onClick={() => onZero(p.id)}>Play at 0</button>}
          <input className="phcp" inputMode="decimal" placeholder="Set" aria-label={`${p.name} handicap`} value={value[p.id] ?? ""}
            onChange={(e) => onChange({ ...value, [p.id]: e.target.value.replace(/[^0-9.+]/g, "").slice(0, 4) })} />
        </Row>
      ))}
    </div>
  );
}

/** plus: the best plus handicap the event accepts (0 = none). zero: a golfer without one may be told to play at 0 (Ryder Cup). */
export default function RoundHandicaps({ players, plus = 0, zero, onSave, onClose }: { players: Player[]; plus?: number; zero?: boolean; onSave: (c: [string, number | null][], zeros: [string, boolean][]) => boolean; onClose: () => void }) {
  const [list] = useState(() => [...players].sort((a, b) => +hcpUnset(b) - +hcpUnset(a))); // who has none comes first, and rows stay put while typing
  const [v, setV] = useState(() => hcpDraft(list));
  const [z, setZ] = useState<Record<string, boolean>>(() => Object.fromEntries(list.map((p) => [p.id, p.hcp0 === true])));
  const zeros = list.filter((p) => !v[p.id] && z[p.id] !== (p.hcp0 === true)).map((p): [string, boolean] => [p.id, z[p.id]]);
  const changes = hcpChanges(list, v), n = changes.length + zeros.length, bad = changes.some(([id, h]) => (h == null ? v[id] !== "" : h > 54 || h < -plus));
  return (
    <Sheet title="Handicaps" className="sheet p14s" onClose={onClose} dirty={n > 0} testId="round-hcp-sheet" focusFirst
      foot={<button className="primary" disabled={!n || bad} onClick={() => { if (onSave(changes, zeros)) onClose(); }}>Save</button>}>
      <HcpRows players={list} value={v} onChange={setV} zero={z} onZero={zero ? (id) => setZ((x) => ({ ...x, [id]: !x[id] })) : undefined} />
    </Sheet>
  );
}
