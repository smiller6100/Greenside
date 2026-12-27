// The card a golfer types into, one for every round entered by hand: Add a past round (outdoor or simulator,
// screens/ImportRound.tsx) and a simulator round being played (screens/SimRound.tsx). The callers own the data.
import { useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronRight, MapPin, PenLine, X } from "lucide-react";
import Scorecard from "./Scorecard";
import ScoreEditor from "./ScoreEditor";
import { Sheet } from "./ui/Sheet";
import { applyFirWire, fairwayOf, firWire } from "../lib/fairway";
import type { PastRow, ShownHole } from "../lib/pastCard";
import { simSettings, type Side, type SimDraft } from "../lib/simDraft";
import { statIssueOf } from "../lib/statValidity";

const FIR = { hit: "Hit", left: "Left", right: "Right", miss: "Miss" } as const;
export type At = { row: number; i: number } | null;
type EntryRow = Pick<PastRow, "name" | "scores" | "unsure" | "stats">;

export function CourseField({ name, sub, onOpen }: { name: string; sub?: string; onOpen: () => void }) {
  return (
    <div className="imp-field"><span>Course</span>
      <button className="imp-course" data-testid="sim-course" onClick={onOpen}><MapPin size={16} aria-hidden="true" />
        <span className="imp-course-nm">{name || "Search for the course"}{sub ? <em>{sub}</em> : null}</span><ChevronRight size={16} aria-hidden="true" /></button>
    </div>);
}
const SIDES: [Side, string][] = [["18", "18 holes"], ["front", "Front 9"], ["back", "Back 9"]];
export function SideSeg({ side, onPick, off }: { side: Side | null; onPick: (s: Side) => void; off?: (s: Side) => boolean }) {
  return <div className="seg imp-holes" role="group" aria-label="Holes">{SIDES.map(([k, l]) => <button key={k} className={`seg-btn ${side === k ? "on" : ""}`} aria-pressed={side === k} disabled={off?.(k)} data-testid={`sim-side-${k}`} onClick={() => onPick(k)}>{l}</button>)}</div>;
}
type Settings = Pick<SimDraft, "platform" | "putting" | "gimmies" | "mulligans">;
export function SimSettings({ v, change, startOpen, children }: { v: Settings; change: (p: Partial<Settings>) => void; startOpen?: boolean; children?: ReactNode }) {
  const [open, setOpen] = useState(!!startOpen), set = simSettings({ ...v, putting: v.putting || undefined });
  return (<>
    <button className={`disclose ${open ? "open" : ""}`} data-testid="sim-more" aria-expanded={open} onClick={() => setOpen((o) => !o)}><span>Simulator settings</span><span className="dl-r">{set.length ? set.length === 1 ? set[0] : `${set.length} set` : "optional"}<ChevronDown size={16} aria-hidden="true" /></span></button>
    {open && <div className="sim-more">
      {children}
      <label className="field"><span>Simulator</span><input data-testid="sim-platform" value={v.platform} maxLength={40} placeholder="Name" onChange={(e) => change({ platform: e.target.value })} /></label>
      <div className="field"><span>Putting</span><div className="seg" role="group" aria-label="Putting">{([["played", "Played"], ["auto", "Automatic"]] as const).map(([k, l]) => <button key={k} className={`seg-btn ${v.putting === k ? "on" : ""}`} aria-pressed={v.putting === k} data-testid={`sim-putting-${k}`} onClick={() => change({ putting: v.putting === k ? "" : k })}>{l}</button>)}</div></div>
      <label className="sim-sw"><span>Gimmies</span><input type="checkbox" role="switch" className="gs-switch" data-testid="sim-gimmies" checked={v.gimmies} onChange={(e) => change({ gimmies: e.target.checked })} /></label>
      <label className="sim-sw"><span>Mulligans<em>Never sets a record</em></span><input type="checkbox" role="switch" className="gs-switch" data-testid="sim-mulligans" checked={v.mulligans} onChange={(e) => change({ mulligans: e.target.checked })} /></label>
    </div>}
  </>);
}

export default function CardEntry({ holes, rows, me, greens, live, caption, at, setAt, stats, setStats, onScore, onStat, onPar, saveNote }: {
  holes: ShownHole[]; rows: EntryRow[]; me: number | null;
  greens: boolean;                          // a green can be marked by hand (simulator); otherwise it follows from the putts
  live?: boolean; caption?: ReactNode;
  at: At; setAt: (a: At) => void; stats: boolean; setStats: (v: boolean) => void;
  onScore: (row: number, hole: number, v: number | null) => void; onStat: (row: number, hole: number, fn: (c: any) => void) => void; onPar: (hole: number, v: number | null) => void;
  saveNote: { tone: "info" | "err"; text: string } | null;
}) {
  const [parOpen, setParOpen] = useState(false);
  const solo = rows.length === 1, nums = holes.map((h) => h.num), own = me != null ? rows[me] : null;
  const label = (r: EntryRow, i: number) => (solo ? "You" : r.name || `Player ${i + 1}`);
  // A green counts as hit when the putts say so; only without putts can it be marked by hand.
  const green = (i: number): { v: boolean | null; own: boolean } => { const h = holes[i], c = own!.stats[h.num] || {}, s = own!.scores[h.num]; return c.putts != null && s != null && h.par != null ? { v: s - c.putts <= h.par - 2, own: false } : greens ? { v: c.gir ?? null, own: true } : { v: null, own: false }; };
  const cell = (i: number, said: string, text: ReactNode) => <button type="button" className="sim-cell" aria-label={`Hole ${nums[i]} ${said}`} onClick={() => setAt({ row: me!, i })}>{text}</button>;
  const statRows = own && stats ? [
    { label: "Putt", cell: (i: number) => { const p = own.stats[nums[i]]?.putts; return cell(i, `putts: ${p ?? "not recorded"}`, p ?? "–"); } },
    { label: "Fwy", cell: (i: number) => { if (holes[i].par === 3) return ""; const f = fairwayOf(own.stats[nums[i]]); return cell(i, `fairway: ${f ? FIR[f] : "not recorded"}`, f ? FIR[f] : "–"); } },
    { label: "Grn", cell: (i: number) => { const g = green(i), t = g.v == null ? "–" : g.v ? <Check size={15} aria-hidden="true" /> : <X size={14} aria-hidden="true" />, said = `Hole ${nums[i]} green: ${g.v == null ? "not recorded" : g.v ? "hit" : "missed"}`;
      return g.own ? <button type="button" className="sim-cell" aria-label={said} onClick={() => onStat(me!, nums[i], (c) => { if (c.gir === undefined) c.gir = true; else if (c.gir) c.gir = false; else delete c.gir; })}>{t}</button> : <span className="sim-cell" aria-label={said} role="img">{t}</span>; } },
  ] : undefined;
  return (
    <div className="ihe">
      <Scorecard editable holeNums={nums} pars={holes.map((h) => h.par)} yards={holes.map((h) => h.yards)} sis={holes.map((h) => h.si)} caption={caption}
        players={rows.map((r, ri) => ({ name: label(r, ri), isMe: solo || me === ri, scores: nums.map((n) => r.scores[n] ?? null), uncertain: nums.map((n) => !!r.unsure[n]), cellStatus: (i: number) => (statIssueOf(r.scores[nums[i]] ?? null, r.stats[nums[i]]) ? "fix" as const : undefined) }))}
        extraRows={statRows} onScore={(ri, i, v) => onScore(ri, nums[i], v)} onCellExpand={(ri, i) => setAt({ row: ri, i })}
        notes={live ? undefined : <p className="scard-note">Tap a box to type a score, or a hole number for putts and fairway.</p>}
        partialNote={live ? "" : <>Totals in <em>italics</em> are running totals. Blank holes stay blank.</>} />
      {!live && <button className="ihe-holebyhole" onClick={() => { const row = me ?? 0; setAt({ row, i: Math.max(0, nums.findIndex((n) => rows[row].scores[n] == null)) }); }}>
        <PenLine size={18} aria-hidden="true" /><span className="ihe-hbh-t">Enter hole by hole<small>Strokes, putts &amp; fairway</small></span>
      </button>}
      <div className="sim-acts">
        <button className="ghostbtn" data-testid="sim-par" onClick={() => setParOpen(true)}><PenLine size={15} aria-hidden="true" /> {holes.every((h) => h.par != null) ? "Edit par" : "Add par"}</button>
        <button className="ghostbtn" data-testid="sim-stats" aria-expanded={stats} disabled={!own} onClick={() => setStats(!stats)}>{stats ? "Hide statistics" : "Statistics"}</button>
      </div>
      {parOpen && (
        <Sheet title="Par" onClose={() => setParOpen(false)} testId="sim-par-sheet" foot={<button className="primary" onClick={() => setParOpen(false)}>Done</button>}>
          <Scorecard editable holeNums={nums} players={[{ name: "Par", isMe: true, scores: holes.map((h) => h.par) }]} rowLabel="par" maxScore={6} onScore={(_, i, v) => onPar(nums[i], v == null ? null : Math.max(3, v))} />
        </Sheet>
      )}
      {at && rows[at.row] && holes[at.i] && (() => {
        const h = holes[at.i], r = rows[at.row], v = r.scores[h.num] ?? null, c = r.stats[h.num] || {}, next = at.i + 1 < nums.length ? at.i + 1 : null;
        const stat = (fn: (s: any) => void) => { if (!live && at.row === me) setStats(true); onStat(at.row, h.num, fn); };
        return <ScoreEditor hole={h} entity={{ name: label(r, at.row), kind: "golfer", isMe: !solo && me === at.row }} cellId={`card:${at.row}:${h.num}`} value={v} status={v != null ? "confirmed" : "empty"} hideSyncDot maxScore={20}
          onAdjust={(k) => onScore(at.row, h.num, Math.max(1, Math.min(20, (v ?? h.par ?? 4) + k)))} onSet={(x) => onScore(at.row, h.num, x)} onClear={() => onScore(at.row, h.num, null)}
          stats={{ putts: c.putts ?? null, fairway: fairwayOf(c), onPutts: (p) => stat((s) => { if (p == null) delete s.putts; else s.putts = p; }), onFairway: (f) => stat((s) => applyFirWire(s, firWire(f))) }}
          saveNote={saveNote} onClose={() => setAt(null)} onNext={next != null ? () => setAt({ row: at.row, i: next }) : undefined} nextLabel={next != null ? `Next · Hole ${nums[next]}` : undefined} />;
      })()}
    </div>
  );
}
