// R-SHARED-1 / P2 — THE authoritative shared scorecard. One component for every format (everyday golf, live
// managed/outing rounds, scramble team balls, Ryder Cup matches, historical entry); formats differ only in the
// values they pass + which cells are editable, never in styling or totals.
//
// Familiar golf layout: one table per nine (Out/In/…), each with Hole / Yds / Par / S.I. header rows, a row per
// golfer, and a nine total; then a Totals table (per-nine, Gross, Net when handicaps apply, ±Par, Thru).
//
// Two editing modes, chosen by the caller:
//   • editable + onScore  → direct cell entry (historical entry): numeric keyboard, auto-advance, Enter = next,
//                            final cell dismisses the keyboard, blank = unknown (never 0 / assumed par).
//   • onCellActivate      → tap a cell to open the caller's existing correction editor (live rounds keep their
//                            authoritative edit sheet, sync/ack status and conflict handling).
// Per-player `canEdit` gates both modes (score ownership / managed-round permissions).
//
// Totals honesty: a nine or gross total that is still accumulating is a RUNNING total — rendered in italics and
// explained in words under the card (no unexplained glyphs, no hover-only tooltips). ±Par is shown only over the
// holes actually played and only when every one of those holes has a reliable par.
import { useId, useRef, useState, type ReactNode } from "react";

export interface ScorecardPlayer {
  key?: string;
  name: string;
  isMe?: boolean;
  scores: (number | null | undefined)[];   // aligned to holeNums; null/undefined = unknown
  uncertain?: boolean[];                   // OCR-uncertain cells (historical import)
  pops?: number[];                         // handicap strokes received per hole (dots)
  pars?: (number | null | undefined)[];    // tee categories: this golfer's own par row when it differs from the card's
  cardLabel?: string;                      // tee categories: what that own card is ("Women", "Blue tees"), named under the card
  canEdit?: boolean;                       // default true when the card is editable/activatable
  cellStatus?: (holeIdx: number) => "pending" | "attn" | "fix" | undefined; // live sync state; WS-SV "fix" = putts exceed strokes
  emphasis?: boolean[];                    // e.g. four-ball: this ball counted for the side
  accent?: string;                         // side/team colour (shown as a swatch, never as text colour)
  sub?: string;                            // short secondary label (e.g. "HCP 12")
}
export interface ScorecardNine { label: string; start: number; len: number; }
export interface ScorecardExtraRow { label: string; cell: (holeIdx: number) => ReactNode; }
export interface ScorecardProps {
  holeNums: number[];                      // actual hole numbers, in order (preserves 10..18 etc.)
  pars?: (number | null | undefined)[];
  yards?: (number | null | undefined)[];
  sis?: (number | null | undefined)[];
  players: ScorecardPlayer[];
  nines?: ScorecardNine[];
  editable?: boolean;
  onScore?: (playerIdx: number, holeIdx: number, value: number | null) => void;
  onCellActivate?: (playerIdx: number, holeIdx: number) => void;
  caption?: ReactNode;                     // course · tee · yardage line
  extraRows?: ScorecardExtraRow[];         // format-specific rows per nine (e.g. Ryder Cup "Match")
  showNet?: boolean;                       // Net column (gross − strokes received on played holes)
  rowLabel?: string;                       // what a row is ("golfer", "team") for a11y text
  notes?: ReactNode;                       // format-specific footnotes
  maxScore?: number;                       // entry clamp (historical 20)
  // OWNER-3 — editable cards keep fast inline typing (keyboard / desktop), but a TOUCH tap on a cell opens the
  // shared ScoreEditor instead of a 23px input + keyboard (strokes, putts, fairway in a full-size sheet).
  onCellExpand?: (playerIdx: number, holeIdx: number) => void;
  partialNote?: ReactNode;                 // CUPSTATS2 — replaces the "still in progress" note (a finished record with no-score holes)
}

// ---- validation (pure; also exported for tests) ----
export const validScore = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 30;
export const validPar = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 2 && v <= 7;
const validYards = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1000;
const validSi = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 36;

const scoreClass = (score: number | null, par: number | null): string => {
  if (score == null || par == null) return "";
  const d = score - par;
  if (d <= -2) return "sc-eagle";
  if (d === -1) return "sc-bird";
  if (d === 0) return "sc-par";
  if (d === 1) return "sc-bog";
  return "sc-dbl";
};
export const fmtToParShort = (d: number | null) => (d == null ? "–" : d === 0 ? "E" : d > 0 ? `+${d}` : `${d}`);

// Label each nine by its ACTUAL hole numbers: a back-nine-only round (10–18) is "In", never "Out".
export function defaultNines(holeNums: number[]): ScorecardNine[] {
  const out: ScorecardNine[] = [];
  for (let i = 0; i * 9 < holeNums.length; i++) {
    const start = i * 9, len = Math.min(9, holeNums.length - start); const first = holeNums[start], last = holeNums[start + len - 1];
    const label = first <= 9 && last <= 9 ? "Out" : first >= 10 && last <= 18 ? "In" : `${first}–${last}`;
    out.push({ label, start, len });
  }
  return out;
}

// Pure totals model — one place for every number the card shows (exported so tests assert the same math).
export function scorecardTotals(holeNums: number[], parsIn: ScorecardProps["pars"], scoresIn: ScorecardPlayer["scores"], groups: ScorecardNine[], popsIn?: number[]) {
  const n = holeNums.length;
  const pars = Array.from({ length: n }, (_, i) => (validPar(parsIn?.[i]) ? (parsIn![i] as number) : null));
  const scores = Array.from({ length: n }, (_, i) => (validScore(scoresIn[i]) ? (scoresIn[i] as number) : null));
  const sumRange = (lo: number, len: number) => { let t = 0, c = 0; for (let i = lo; i < lo + len; i++) if (scores[i] != null) { t += scores[i] as number; c++; } return { t: c ? t : null, c, full: c === len }; };
  const parRange = (lo: number, len: number) => { let t = 0; for (let i = lo; i < lo + len; i++) { if (pars[i] == null) return null; t += pars[i] as number; } return t; };
  const nines = groups.map((g) => ({ ...sumRange(g.start, g.len), par: parRange(g.start, g.len) }));
  const all = sumRange(0, n);
  // ±par over PLAYED holes, only when every played hole has a reliable par.
  let toPar: number | null = null;
  if (all.c > 0) { let d = 0, ok = true; for (let i = 0; i < n; i++) if (scores[i] != null) { if (pars[i] == null) { ok = false; break; } d += (scores[i] as number) - (pars[i] as number); } toPar = ok ? d : null; }
  let net: number | null = null;
  if (all.t != null && popsIn) { let p = 0; for (let i = 0; i < n; i++) if (scores[i] != null) p += Math.max(0, popsIn[i] || 0); net = all.t - p; }
  return { pars, scores, nines, gross: all.t, thru: all.c, complete: all.full, toPar, net, parTotal: parRange(0, n) };
}

export default function Scorecard(props: ScorecardProps) {
  const { holeNums, pars, yards, sis, players, nines, editable, onScore, onCellActivate, caption, extraRows, showNet, rowLabel = "golfer", notes, maxScore = 20, onCellExpand } = props;
  const groups = nines && nines.length ? nines : defaultNines(holeNums);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const [reveal, setReveal] = useState<number | null>(null);
  const revealId = useId();
  const n = holeNums.length;
  const flat = (pi: number, hi: number) => pi * n + hi;
  const model = players.map((p) => scorecardTotals(holeNums, p.pars && p.pars.length === n ? p.pars : pars, p.scores, groups, p.pops));
  const parRow = Array.from({ length: n }, (_, i) => (validPar(pars?.[i]) ? (pars![i] as number) : null));
  const hasPar = parRow.some((p) => p != null);
  const hasYards = !!yards && yards.some(validYards);
  const hasSi = !!sis && sis.some(validSi);
  const anyPops = players.some((p) => p.pops?.some((x) => x > 0));
  const anyPartial = model.some((m) => m.thru > 0 && !m.complete);
  // WS-SV — explain the "putts exceed strokes — fix" flag only when a card actually has one.
  const anyFix = players.some((p) => !!p.cellStatus && holeNums.some((_, hi) => p.cellStatus!(hi) === "fix"));
  const anyIndicator = model.some((m) => m.scores.some((s, i) => s != null && m.pars[i] != null && s !== m.pars[i]));
  const showToPar = model.some((m) => m.toPar != null);
  const canEditP = (p: ScorecardPlayer) => p.canEdit !== false;
  const inputMode = !!editable && !!onScore;

  // Next editable input after (pi, hi), player-major (a golfer's card left→right, then the next golfer).
  const nextInput = (pi: number, hi: number) => { for (let k = flat(pi, hi) + 1; k < players.length * n; k++) { const el = inputs.current[k]; if (el) return el; } return null; };
  const advance = (pi: number, hi: number) => { const nx = nextInput(pi, hi); if (nx) { nx.focus(); nx.select(); } else inputs.current[flat(pi, hi)]?.blur(); };

  const commit = (pi: number, hi: number, raw: string) => {
    const digits = raw.replace(/[^0-9]/g, "").slice(0, 2);
    const v: number | null = digits === "" ? null : Math.max(1, Math.min(maxScore, parseInt(digits, 10)));
    onScore?.(pi, hi, v);
    // Auto-advance: two digits complete the cell; a single digit completes it unless it is "1" (10–19 are real
    // scores). "2" advances immediately — otherwise typing 2 then the next hole's 4 would become 24 → clamped 20.
    if (digits.length >= 2 || (digits.length === 1 && digits !== "1")) advance(pi, hi);
  };

  const nameCell = (p: ScorecardPlayer, pi: number) => {
    const nm = p.name || `Player ${pi + 1}`;
    return (
      <th className="scard-pl" scope="row" style={p.accent ? { boxShadow: `inset 4px 0 0 ${p.accent}` } : undefined}>
        <button type="button" className="scard-nm" aria-expanded={reveal === pi} aria-controls={revealId}
          aria-label={`${nm}${p.isMe ? " (you)" : ""} — show full name`} onClick={() => setReveal((r) => (r === pi ? null : pi))}>
          {nm}
        </button>
      </th>
    );
  };

  const cellFor = (p: ScorecardPlayer, pi: number, hi: number) => {
    const m = model[pi]; const s = m.scores[hi]; const par = m.pars[hi];
    const cls = scoreClass(s, par);
    const pops = Math.max(0, Math.min(3, p.pops?.[hi] || 0));
    const st = p.cellStatus?.(hi);
    const unc = p.uncertain?.[hi];
    const emph = p.emphasis?.[hi];
    const editableCell = canEditP(p);
    const dots = pops > 0 ? <span className="scard-pops" aria-hidden="true">{Array.from({ length: pops }, (_, k) => <i key={k} />)}</span> : null;
    const tdCls = `scard-cell ${cls} ${unc ? "unc" : ""} ${st === "pending" ? "pend" : st === "attn" ? "attn" : st === "fix" ? "sv-fix" : ""} ${emph ? "emph" : ""}`;
    const label = `Hole ${holeNums[hi]}${players.length > 1 || p.isMe === false ? `, ${p.name}` : ""}${s != null ? `, ${s}` : ", no score"}${pops ? `, ${pops} handicap stroke${pops > 1 ? "s" : ""}` : ""}${unc ? ", check this score" : ""}${st === "fix" ? ", putts exceed strokes — fix" : ""}`;
    if (inputMode && editableCell) {
      const raw = p.scores[hi];
      return (
        <td key={hi} className={tdCls}>
          {dots}
          <input ref={(el) => { inputs.current[flat(pi, hi)] = el; }} type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off"
            enterKeyHint={nextInput(pi, hi) ? "next" : "done"} maxLength={2}
            value={validScore(raw) ? String(raw) : ""} onChange={(e) => commit(pi, hi, e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onPointerDown={onCellExpand ? (e) => { if (e.pointerType === "touch" || e.pointerType === "pen") { e.preventDefault(); onCellExpand(pi, hi); } } : undefined}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); advance(pi, hi); }
              else if ((e.key === "Backspace" || e.key === "Delete") && !e.currentTarget.value) { e.preventDefault(); onScore?.(pi, hi, null); }
            }}
            aria-label={label} placeholder="–" />
        </td>
      );
    }
    const inner = <span className="scard-v">{s ?? ""}</span>;
    if (onCellActivate && editableCell) {
      return (
        <td key={hi} className={`${tdCls} tap`}>
          <button type="button" className="scard-tap" data-cell={`${pi}:${hi}`} aria-label={`Edit ${label}`} onClick={() => onCellActivate(pi, hi)}>{dots}{inner}</button>
        </td>
      );
    }
    return <td key={hi} className={tdCls} aria-label={label}>{dots}{inner}</td>;
  };

  const totalCell = (v: number | null, partial: boolean, extra = "") => (
    <td className={`scard-cell scard-tot ${extra}`}><span className={`scard-v ${partial ? "partial" : ""}`}>{v ?? "–"}</span></td>
  );

  return (
    <div className="scard" data-editable={inputMode ? "1" : undefined} data-tap={onCellActivate ? "1" : undefined}>
      {caption && <div className="scard-cap">{caption}</div>}
      <div id={revealId} className="scard-reveal" role="status" aria-live="polite" hidden={reveal == null}>
        {reveal != null && players[reveal] && (<>
          <span className="scard-reveal-nm">{players[reveal].name || `Player ${reveal + 1}`}{players[reveal].isMe ? " (you)" : ""}</span>
          {players[reveal].sub && <span className="scard-reveal-sub">{players[reveal].sub}</span>}
          <button type="button" className="scard-reveal-x" onClick={() => setReveal(null)} aria-label="Hide full name">Done</button>
        </>)}
      </div>
      {groups.map((g, gi) => (
        <div className="scard-nine" key={`${g.label}-${gi}`}>
          <table className="scard-grid">
            <caption className="sr-only">{`${g.label}: holes ${holeNums[g.start]} to ${holeNums[g.start + g.len - 1]}`}</caption>
            <thead>
              <tr className="scard-hrow">
                <th className="scard-pl-h" scope="col">Hole</th>
                {Array.from({ length: g.len }, (_, k) => <th key={k} className="scard-hole" scope="col">{holeNums[g.start + k]}</th>)}
                <th className="scard-tot-h" scope="col">{g.label}</th>
              </tr>
              {hasYards && (
                <tr className="scard-yrow">
                  <th className="scard-pl-h" scope="row">Yds</th>
                  {Array.from({ length: g.len }, (_, k) => { const y = yards![g.start + k]; return <td key={k}>{validYards(y) ? Math.round(y) : "–"}</td>; })}
                  <td className="scard-tot">{(() => { let t = 0; for (let i = g.start; i < g.start + g.len; i++) { const y = yards![i]; if (!validYards(y)) return "–"; t += Math.round(y); } return t; })()}</td>
                </tr>
              )}
              {hasPar && (
                <tr className="scard-parrow">
                  <th className="scard-pl-h" scope="row">Par</th>
                  {Array.from({ length: g.len }, (_, k) => <td key={k} className="scard-par">{parRow[g.start + k] ?? "–"}</td>)}
                  <td className="scard-par scard-tot">{(() => { let t = 0; for (let i = g.start; i < g.start + g.len; i++) { if (parRow[i] == null) return "–"; t += parRow[i] as number; } return t; })()}</td>
                </tr>
              )}
              {hasSi && (
                <tr className="scard-sirow">
                  <th className="scard-pl-h" scope="row">S.I.</th>
                  {Array.from({ length: g.len }, (_, k) => { const s = sis![g.start + k]; return <td key={k}>{validSi(s) ? s : "–"}</td>; })}
                  <td className="scard-tot" />
                </tr>
              )}
            </thead>
            <tbody>
              {players.map((p, pi) => {
                const nm = model[pi].nines[gi];
                return (
                  <tr className={`scard-prow ${p.isMe ? "me" : ""}`} key={p.key ?? pi}>
                    {nameCell(p, pi)}
                    {Array.from({ length: g.len }, (_, k) => cellFor(p, pi, g.start + k))}
                    {totalCell(nm.t, nm.t != null && !nm.full)}
                  </tr>
                );
              })}
              {extraRows?.map((r) => (
                <tr className="scard-xrow" key={r.label}>
                  <th className="scard-pl-h" scope="row">{r.label}</th>
                  {Array.from({ length: g.len }, (_, k) => <td key={k}>{r.cell(g.start + k)}</td>)}
                  <td className="scard-tot" />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <div className="scard-nine scard-totals">
        <table className="scard-grid">
          <caption className="sr-only">Totals</caption>
          <thead>
            <tr className="scard-hrow">
              <th className="scard-pl-h" scope="col">Totals</th>
              {groups.length > 1 && groups.map((g, gi) => <th key={`${g.label}-${gi}`} className="scard-tot-h" scope="col">{g.label}</th>)}
              <th className="scard-tot-h scard-gross" scope="col">Gross</th>
              {showNet && <th className="scard-tot-h" scope="col">Net</th>}
              {showToPar && <th className="scard-tot-h" scope="col"><abbr title="relative to par">±Par</abbr></th>}
              <th className="scard-tot-h" scope="col">Thru</th>
            </tr>
          </thead>
          <tbody>
            {players.map((p, pi) => {
              const m = model[pi];
              return (
                <tr className={`scard-prow ${p.isMe ? "me" : ""}`} key={p.key ?? pi}>
                  {nameCell(p, pi)}
                  {groups.length > 1 && m.nines.map((nm, gi) => <td key={gi} className="scard-cell"><span className={`scard-v ${nm.t != null && !nm.full ? "partial" : ""}`}>{nm.t ?? "–"}</span></td>)}
                  {totalCell(m.gross, m.gross != null && !m.complete, "scard-gross")}
                  {showNet && <td className="scard-cell"><span className={`scard-v ${m.net != null && !m.complete ? "partial" : ""}`}>{m.net ?? "–"}</span></td>}
                  {showToPar && <td className="scard-cell"><span className={`scard-v topar ${m.toPar != null && m.toPar < 0 ? "u" : m.toPar != null && m.toPar > 0 ? "o" : ""}`}>{fmtToParShort(m.toPar)}</span></td>}
                  <td className="scard-cell"><span className="scard-v">{m.complete ? "F" : m.thru || "–"}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="scard-notes">
        {(anyIndicator || anyPops) && (
          <div className="scard-legend" aria-label="Scorecard key">
            {anyIndicator && (<>
              <span className="scl"><i className="scm ring2" />Eagle or better</span>
              <span className="scl"><i className="scm ring1" />Birdie</span>
              <span className="scl"><i className="scm box1" />Bogey</span>
              <span className="scl"><i className="scm box2" />Double bogey+</span>
            </>)}
            {anyPops && <span className="scl"><i className="scm popdot" />Handicap stroke</span>}
          </div>
        )}
        {anyFix && <p className="scard-note sv-fix-note"><i className="sv-fix-dot" aria-hidden="true" /> Putts are more than strokes on a marked hole. Tap it to fix the strokes or the putts — that hole is left out of the stats until then.</p>}
        {anyPartial && <p className="scard-note">{props.partialNote ?? <>Totals in <em>italics</em> are running totals — the round is still in progress. Thru shows holes played; F means finished.</>}</p>}
        {showToPar && model.some((m) => m.thru > 0 && m.toPar == null) && <p className="scard-note">±Par is left blank when a played hole has no par on record.</p>}
        {players.some((p) => p.cardLabel) && <p className="scard-note" data-testid="scard-owncards">{players.filter((p) => p.cardLabel).map((p) => `${p.name}: ${p.cardLabel}`).join(" \u00b7 ")}. Par and handicap strokes for these golfers follow their own row of the card, which can differ from the rows shown above.</p>}
        {notes}
      </div>
    </div>
  );
}

// Shared stat summary (fairways / GIR / putts) in the same visual language as the scorecard.
export function ScorecardStats({ rows }: { rows: { key: string; name: string; isMe?: boolean; fw: string; gir: string; putts: string }[] }) {
  return (
    <div className="scard"><div className="scard-nine scard-totals">
      <table className="scard-grid">
        <caption className="sr-only">Round statistics</caption>
        <thead><tr className="scard-hrow"><th className="scard-pl-h" scope="col">Stats</th><th className="scard-tot-h" scope="col">Fairways</th><th className="scard-tot-h" scope="col">GIR</th><th className="scard-tot-h" scope="col">Putts</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.key} className={`scard-prow ${r.isMe ? "me" : ""}`}>
            <th className="scard-pl" scope="row"><span className="scard-nm static">{r.name}</span></th>
            <td className="scard-cell"><span className="scard-v">{r.fw}</span></td>
            <td className="scard-cell"><span className="scard-v">{r.gir}</span></td>
            <td className="scard-cell"><span className="scard-v">{r.putts}</span></td>
          </tr>
        ))}</tbody>
      </table>
    </div></div>
  );
}
