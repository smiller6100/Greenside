// R-SHARED-1 / P2 — THE authoritative shared scorecard. One component for every format (everyday golf,
// historical entry, Ryder Cup, outings, leagues); formats differ only in scoring values + whether cells are
// editable, never in styling or totals. Familiar golf layout: nines (Out/In/…) with per-nine + gross totals
// and, when par is known, ±par and traditional scoring indicators (circle = under, square = over). Editable
// mode supports direct cell entry with numeric auto-advance; blanks stay blank (never 0 or assumed par).
import { useRef } from "react";

export interface ScorecardPlayer { name: string; isMe?: boolean; scores: (number | null)[]; uncertain?: boolean[]; }
export interface ScorecardNine { label: string; start: number; len: number; }
export interface ScorecardProps {
  holeNums: number[];                 // actual hole numbers, in order (preserves original numbering, e.g. 10..18)
  pars?: (number | null)[];           // optional, aligned to holeNums — enables ±par + scoring indicators
  players: ScorecardPlayer[];
  nines?: ScorecardNine[];            // optional grouping; defaults to Out/In… by nine
  editable?: boolean;
  onScore?: (playerIdx: number, holeIdx: number, value: number | null) => void;
}

const scoreClass = (score: number | null, par: number | null | undefined): string => {
  if (score == null || par == null) return "";
  const d = score - par;
  if (d <= -2) return "sc-eagle";
  if (d === -1) return "sc-bird";
  if (d === 0) return "sc-par";
  if (d === 1) return "sc-bog";
  return "sc-dbl";
};

// Label each nine by its ACTUAL hole numbers, not its position: a back-nine-only round (holes 10–18) is "In",
// never "Out". Front nine (first hole ≤9) → Out; back nine (10–18) → In; anything else → its hole range.
function defaultNines(holeNums: number[]): ScorecardNine[] {
  const out: ScorecardNine[] = [];
  for (let i = 0; i * 9 < holeNums.length; i++) {
    const start = i * 9, len = Math.min(9, holeNums.length - start); const first = holeNums[start], last = holeNums[start + len - 1];
    const label = first <= 9 && last <= 9 ? "Out" : first >= 10 && last <= 18 ? "In" : `${first}–${last}`;
    out.push({ label, start, len });
  }
  return out;
}

export default function Scorecard({ holeNums, pars, players, nines, editable, onScore }: ScorecardProps) {
  const groups = nines && nines.length ? nines : defaultNines(holeNums);
  const inputs = useRef<(HTMLInputElement | null)[]>([]); // flat, player-major, for auto-advance
  const idx = (pi: number, hi: number) => pi * holeNums.length + hi;
  // Par is only AUTHORITATIVE for ±par + a par total when EVERY hole has a par; otherwise we don't present a
  // partial par-relative figure as if it were complete.
  const parComplete = !!pars && pars.length === holeNums.length && pars.every((p) => p != null);
  const nineSum = (scores: (number | null)[], g: ScorecardNine) => { let t = 0, any = false; for (let i = g.start; i < g.start + g.len; i++) { if (scores[i] != null) { t += scores[i] as number; any = true; } } return any ? t : null; };
  const nineFull = (scores: (number | null)[], g: ScorecardNine) => { for (let i = g.start; i < g.start + g.len; i++) if (scores[i] == null) return false; return true; };
  const gross = (scores: (number | null)[]) => { let t = 0, any = false; for (const s of scores) { if (s != null) { t += s; any = true; } } return any ? t : null; };
  const allIn = (scores: (number | null)[]) => scores.length === holeNums.length && scores.every((s) => s != null);
  const parTotal = parComplete ? (pars as number[]).reduce((a, p) => a + p, 0) : 0;
  const toPar = (scores: (number | null)[]) => { if (!parComplete || !allIn(scores)) return null; let d = 0; scores.forEach((s, i) => { d += (s as number) - (pars as number[])[i]; }); return d; };
  const fmtPar = (d: number | null) => (d == null ? "" : d === 0 ? "E" : d > 0 ? `+${d}` : `${d}`);
  // A total shown with a leading dot (·) when it is a running partial, so an incomplete round is never read as final.

  const commit = (pi: number, hi: number, raw: string) => {
    const digits = raw.replace(/[^0-9]/g, "").slice(0, 2);
    let v: number | null = digits === "" ? null : Math.max(1, Math.min(20, parseInt(digits, 10)));
    onScore?.(pi, hi, v);
    // Numeric auto-advance: a first digit ≥3 (can't start a ≤20 two-digit) or a full two digits completes.
    if (digits.length >= 2 || (digits.length === 1 && parseInt(digits, 10) >= 3)) {
      const next = inputs.current[idx(pi, hi) + 1];
      if (next) next.focus();
    }
  };

  // Name cell with full-name disclosure: visually truncated (ellipsis) but focusable, so on a touch device a
  // tap reveals the full name (CSS tooltip on :focus) and screen readers get it via aria-label.
  const NameCell = ({ p, pi }: { p: ScorecardPlayer; pi: number }) => {
    const nm = p.name || `Player ${pi + 1}`;
    return <th className="scard-pl" scope="row" tabIndex={0} data-name={nm} aria-label={nm} title={nm}>{nm}</th>;
  };

  return (
    <div className="scard" data-editable={editable ? "1" : undefined}>
      {groups.map((g) => (
        <div className="scard-nine" key={g.label}>
          <table className="scard-grid">
            <thead>
              <tr className="scard-hrow">
                <th className="scard-pl-h" scope="col">{g.label}</th>
                {Array.from({ length: g.len }, (_, k) => <th key={k} className="scard-hole" scope="col">{holeNums[g.start + k]}</th>)}
                <th className="scard-tot-h" scope="col">{g.label}</th>
              </tr>
              {pars && (
                <tr className="scard-parrow">
                  <th className="scard-pl-h" scope="row">Par</th>
                  {Array.from({ length: g.len }, (_, k) => <td key={k} className="scard-par">{pars[g.start + k] ?? "–"}</td>)}
                  <td className="scard-par scard-tot">{pars.slice(g.start, g.start + g.len).every((p) => p != null) ? pars.slice(g.start, g.start + g.len).reduce((a: number, p) => a + (p as number), 0) : "–"}</td>
                </tr>
              )}
            </thead>
            <tbody>
              {players.map((p, pi) => (
                <tr className={`scard-prow ${p.isMe ? "me" : ""}`} key={pi}>
                  <NameCell p={p} pi={pi} />
                  {Array.from({ length: g.len }, (_, k) => {
                    const hi = g.start + k; const s = p.scores[hi] ?? null; const cls = scoreClass(s, pars?.[hi]);
                    const unc = p.uncertain?.[hi];
                    return (
                      <td key={k} className={`scard-cell ${cls} ${unc ? "unc" : ""}`}>
                        {editable
                          ? <input ref={(el) => { inputs.current[idx(pi, hi)] = el; }} inputMode="numeric" enterKeyHint="next" maxLength={2}
                              value={s ?? ""} onChange={(e) => commit(pi, hi, e.target.value)}
                              onKeyDown={(e) => { if (e.key === "Enter") { const n = inputs.current[idx(pi, hi) + 1]; if (n) { e.preventDefault(); n.focus(); } } }}
                              aria-label={`Hole ${holeNums[hi]}${players.length > 1 ? `, ${p.name}` : ""}`} placeholder="–" />
                          : <span className="scard-v">{s ?? "–"}</span>}
                      </td>
                    );
                  })}
                  <td className="scard-cell scard-tot"><span className={`scard-v ${nineSum(p.scores, g) != null && !nineFull(p.scores, g) ? "partial" : ""}`}>{nineSum(p.scores, g) ?? "–"}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <table className="scard-grid scard-totals">
        <thead>
          <tr className="scard-hrow"><th className="scard-pl-h" scope="col">Totals</th>{groups.map((g) => <th key={g.label} className="scard-tot-h" scope="col">{g.label}</th>)}<th className="scard-tot-h scard-gross" scope="col">Gross</th>{parComplete && <th className="scard-tot-h" scope="col">±Par</th>}</tr>
        </thead>
        <tbody>
          {players.map((p, pi) => (
            <tr className={`scard-prow ${p.isMe ? "me" : ""}`} key={pi}>
              <NameCell p={p} pi={pi} />
              {groups.map((g) => <td key={g.label} className="scard-cell"><span className={`scard-v ${nineSum(p.scores, g) != null && !nineFull(p.scores, g) ? "partial" : ""}`}>{nineSum(p.scores, g) ?? "–"}</span></td>)}
              <td className="scard-cell scard-gross"><span className={`scard-v ${gross(p.scores) != null && !allIn(p.scores) ? "partial" : ""}`} title={gross(p.scores) != null && !allIn(p.scores) ? "Running total — round not complete" : undefined}>{gross(p.scores) ?? "–"}</span></td>
              {parComplete && <td className="scard-cell"><span className="scard-v">{fmtPar(toPar(p.scores))}</span></td>}
            </tr>
          ))}
        </tbody>
      </table>
      {parComplete && (
        <div className="scard-legend" aria-label="scoring legend">
          <span className="scl sc-eagle"><i className="scm ring2" />Eagle</span>
          <span className="scl sc-bird"><i className="scm ring1" />Birdie</span>
          <span className="scl sc-bog"><i className="scm box1" />Bogey</span>
          <span className="scl sc-dbl"><i className="scm box2" />Double+</span>
        </div>
      )}
      {parTotal > 0 && <div className="scard-foot">Par {parTotal}</div>}
    </div>
  );
}
