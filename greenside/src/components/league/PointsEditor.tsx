// LGSCHED9 — finish-points editor (replaces the comma-separated field). Labelled places with numeric fields, add /
// remove, presets, participation points, tie handling, dropped weeks, and a live preview of one week and of what it
// means over the season. All numbers stay plain numbers: the server (leagueCore.cleanSeason) is the authority.
import { Minus, Plus, X } from "lucide-react";
import { splitPoints } from "../../lib/leagueCore";

export interface PointsValue { points: number[]; participation: number; tieRule: "split" | "high"; dropWorst: number }
export const POINT_PRESETS: { id: string; label: string; points: number[]; participation: number }[] = [
  { id: "std", label: "Standard", points: [10, 8, 6, 5, 4, 3, 2, 1], participation: 1 },
  { id: "top5", label: "Top 5", points: [10, 7, 5, 3, 1], participation: 0 },
  { id: "top3", label: "Top 3", points: [5, 3, 1], participation: 1 },
  { id: "wide", label: "Big field", points: [25, 20, 16, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1], participation: 1 },
];
export const ord = (n: number) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
export const fmtP = (n: number) => (Number.isInteger(n) ? String(n) : (Math.round(n * 100) / 100).toString());
const presetOf = (v: PointsValue) => POINT_PRESETS.find((p) => p.points.join() === v.points.join() && p.participation === v.participation)?.id || "custom";

/** Points for each finisher of an example week (6 golfers, two tied for 2nd), through the server's own function. */
export function exampleWeek(v: PointsValue, mult = 1): { pos: string; pts: number }[] {
  const s = { points: v.points, participation: v.participation, tieRule: v.tieRule };
  const out = [{ pos: "1", pts: splitPoints(s, 0, 1) }, { pos: "T2", pts: splitPoints(s, 1, 2) }, { pos: "T2", pts: splitPoints(s, 1, 2) }];
  for (let i = 3; i < 6; i++) out.push({ pos: String(i + 1), pts: splitPoints(s, i, 1) });
  return out.map((r) => ({ ...r, pts: Math.round(r.pts * mult * 100) / 100 }));
}
/** "Wins twice, finishes 3rd every other week" over the season, after dropped weeks. */
export function seasonExample(v: PointsValue, weeks: number): { total: number; counted: number } {
  if (weeks < 1) return { total: 0, counted: 0 };
  const at = (i: number) => (i < v.points.length ? v.points[i] : v.participation);
  const wk = Array.from({ length: weeks }, (_, i) => (i < 2 ? at(0) : at(2))).sort((a, b) => b - a);
  const keep = Math.max(1, weeks - Math.min(v.dropWorst, weeks - 1));
  return { total: Math.round(wk.slice(0, keep).reduce((a, b) => a + b, 0) * 100) / 100, counted: keep };
}

export default function PointsEditor({ value, onChange, weeks }: { value: PointsValue; onChange: (v: PointsValue) => void; weeks: number }) {
  const v = value; const set = (p: Partial<PointsValue>) => onChange({ ...v, ...p });
  const preset = presetOf(v);
  const setPt = (i: number, s: string) => { const n = s === "" ? NaN : Number(s); set({ points: v.points.map((x, j) => (j === i ? (Number.isFinite(n) ? Math.max(0, Math.min(1000, n)) : 0) : x)) }); };
  const warn = v.points.findIndex((p, i) => i > 0 && p > v.points[i - 1]);
  const ex = exampleWeek(v); const se = seasonExample(v, weeks);
  return (
    <div className="lgs-pts">
      <div className="lgs-chips" role="radiogroup" aria-label="Points presets">
        {POINT_PRESETS.map((p) => (
          <button type="button" key={p.id} role="radio" aria-checked={preset === p.id} className={`lgs-chip${preset === p.id ? " on" : ""}`} onClick={() => set({ points: [...p.points], participation: p.participation })}>
            {p.label}<em>{p.points.slice(0, 3).join("-")}{p.points.length > 3 ? "…" : ""}</em>
          </button>
        ))}
        {preset === "custom" && <span className="lgs-chip static on">Custom</span>}
      </div>
      <ol className="lgs-places" aria-label="Points for each finishing place">
        {v.points.map((p, i) => (
          <li key={i} className="lgs-place">
            <label htmlFor={`lgs-pt-${i}`}>{ord(i + 1)}</label>
            <input id={`lgs-pt-${i}`} className="lgx-in sm lgs-num" type="number" inputMode="decimal" min={0} max={1000} step="0.5" value={Number.isFinite(p) ? p : 0} onChange={(e) => setPt(i, e.target.value)} aria-label={`Points for ${ord(i + 1)} place`} />
            {v.points.length > 1 && <button type="button" className="lgs-x sm" onClick={() => set({ points: v.points.filter((_, j) => j !== i) })} aria-label={`Remove ${ord(i + 1)} place`}><X size={16} /></button>}
          </li>
        ))}
      </ol>
      {v.points.length < 40 && <button type="button" className="lgx-link" onClick={() => set({ points: [...v.points, Math.max(0, (v.points[v.points.length - 1] ?? 1) - 1)] })}><Plus size={14} /> Add {ord(v.points.length + 1)} place</button>}
      {warn > 0 && <p className="lgs-warn" role="status">{ord(warn + 1)} earns more than {ord(warn)}. Check the order.</p>}
      <div className="lgs-row">
        <label htmlFor="lgs-part"><b>Everyone else who finishes</b><em>Points for a counted card below the table</em></label>
        <input id="lgs-part" className="lgx-in sm lgs-num" type="number" inputMode="decimal" min={0} step="0.5" value={v.participation} onChange={(e) => set({ participation: Math.max(0, Number(e.target.value) || 0) })} />
      </div>
      <div className="lgs-row col">
        <span className="lgs-rowlab" id="lgs-ties"><b>Ties</b></span>
        <div className="lgx-seg" role="radiogroup" aria-labelledby="lgs-ties">
          <button type="button" role="radio" aria-checked={v.tieRule === "split"} className={v.tieRule === "split" ? "on" : ""} onClick={() => set({ tieRule: "split" })}>Share the places</button>
          <button type="button" role="radio" aria-checked={v.tieRule === "high"} className={v.tieRule === "high" ? "on" : ""} onClick={() => set({ tieRule: "high" })}>Each gets the higher</button>
        </div>
      </div>
      <div className="lgs-row">
        <span className="lgs-rowlab"><b>Weeks that count</b><em>{v.dropWorst ? `Each golfer's worst ${v.dropWorst} week${v.dropWorst === 1 ? " is" : "s are"} dropped (a missed week counts 0)` : "Every week counts"}</em></span>
        <div className="lgs-step" role="group" aria-label="Dropped weeks">
          <button type="button" onClick={() => set({ dropWorst: Math.max(0, v.dropWorst - 1) })} disabled={v.dropWorst === 0} aria-label="Drop one fewer week"><Minus size={16} /></button>
          <output aria-live="polite">{v.dropWorst ? `Drop ${v.dropWorst}` : "All"}</output>
          <button type="button" onClick={() => set({ dropWorst: Math.min(20, v.dropWorst + 1) })} aria-label="Drop one more week"><Plus size={16} /></button>
        </div>
      </div>
      <div className="lgs-preview" aria-label="Points preview">
        <div className="lgs-preview-h">Example week</div>
        <div className="lgs-ex">{ex.map((r, i) => <span key={i}><i>{r.pos}</i><b>{fmtP(r.pts)}</b></span>)}</div>
        {weeks > 0 && <p>Over {weeks} week{weeks === 1 ? "" : "s"}, a golfer who wins twice and finishes 3rd otherwise scores <b>{fmtP(se.total)}</b>{se.counted < weeks ? ` (best ${se.counted} weeks)` : ""}. Special events multiply a week's points.</p>}
      </div>
    </div>
  );
}
