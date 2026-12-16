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

function defaultNines(n: number): ScorecardNine[] {
  const out: ScorecardNine[] = [];
  const labels = ["Out", "In", "Third", "Fourth"];
  for (let i = 0; i * 9 < n; i++) out.push({ label: labels[i] || `H${i * 9 + 1}+`, start: i * 9, len: Math.min(9, n - i * 9) });
  return out;
}

export default function Scorecard({ holeNums, pars, players, nines, editable, onScore }: ScorecardProps) {
  const groups = nines && nines.length ? nines : defaultNines(holeNums.length);
  const inputs = useRef<(HTMLInputElement | null)[]>([]); // flat, player-major, for auto-advance
  const idx = (pi: number, hi: number) => pi * holeNums.length + hi;
  const nineSum = (scores: (number | null)[], g: ScorecardNine) => { let t = 0, any = false; for (let i = g.start; i < g.start + g.len; i++) { if (scores[i] != null) { t += scores[i] as number; any = true; } } return any ? t : null; };
  const gross = (scores: (number | null)[]) => { let t = 0, any = false; for (const s of scores) { if (s != null) { t += s; any = true; } } return any ? t : null; };
  const parTotal = pars ? pars.reduce((a: number, p) => a + (p || 0), 0) : 0;
  const toPar = (scores: (number | null)[]) => { if (!pars) return null; let d = 0, any = false; scores.forEach((s, i) => { if (s != null && pars[i] != null) { d += s - (pars[i] as number); any = true; } }); return any ? d : null; };
  const fmtPar = (d: number | null) => (d == null ? "" : d === 0 ? "E" : d > 0 ? `+${d}` : `${d}`);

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
                  <td className="scard-par scard-tot">{pars.slice(g.start, g.start + g.len).reduce((a: number, p) => a + (p || 0), 0) || "–"}</td>
                </tr>
              )}
            </thead>
            <tbody>
              {players.map((p, pi) => (
                <tr className={`scard-prow ${p.isMe ? "me" : ""}`} key={pi}>
                  <th className="scard-pl" scope="row" title={p.name}>{p.name || `Player ${pi + 1}`}</th>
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
                  <td className="scard-cell scard-tot"><span className="scard-v">{nineSum(p.scores, g) ?? "–"}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <table className="scard-grid scard-totals">
        <thead>
          <tr className="scard-hrow"><th className="scard-pl-h" scope="col">Totals</th>{groups.map((g) => <th key={g.label} className="scard-tot-h" scope="col">{g.label}</th>)}<th className="scard-tot-h scard-gross" scope="col">Gross</th>{pars && <th className="scard-tot-h" scope="col">±Par</th>}</tr>
        </thead>
        <tbody>
          {players.map((p, pi) => (
            <tr className={`scard-prow ${p.isMe ? "me" : ""}`} key={pi}>
              <th className="scard-pl" scope="row" title={p.name}>{p.name || `Player ${pi + 1}`}</th>
              {groups.map((g) => <td key={g.label} className="scard-cell"><span className="scard-v">{nineSum(p.scores, g) ?? "–"}</span></td>)}
              <td className="scard-cell scard-gross"><span className="scard-v">{gross(p.scores) ?? "–"}</span></td>
              {pars && <td className="scard-cell"><span className="scard-v">{fmtPar(toPar(p.scores))}</span></td>}
            </tr>
          ))}
        </tbody>
      </table>
      {pars && (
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
