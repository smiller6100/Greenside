import { useEffect, useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, ChevronDown, ListOrdered, Target, Trophy } from "lucide-react";
import type { RoundRecord } from "../lib/history";
import { catalogIdsOf, roundMetrics, type RM } from "../lib/personalStats";
import { buildRoundReport, toParText, type Compared, type Insight, type RoundReport as Report } from "../lib/roundReport";

// Package 16 — the round report, above the scorecard of a finished round (History, and where End round lands). All of its
// figures and wording come from lib/roundReport; a part with nothing recorded is simply not there.
const tone = (n: number) => (n < 0 ? "under" : n > 0 ? "over" : "");
const Rows = ({ list, icon }: { list: Insight[]; icon: "up" | "work" }) => (
  <ul className="rr-list">{list.map((i) => <li key={i.key} data-key={i.key}>{icon === "up" ? <ArrowUpRight size={18} aria-hidden="true" /> : <Target size={17} aria-hidden="true" />}<div><b>{i.title}</b><span>{i.detail}</span></div></li>)}</ul>
);
const Stat = ({ label, c, of }: { label: string; c: Compared; of: string }) => (
  <div className="rr-stat" data-stat={label}><b>{c.pct}%</b><span>{label}</span><em>{c.n} of {c.d} {of}</em>{c.usual != null && <em>usually {c.usual}%</em>}</div>
);

export default function RoundReport({ round, all, onCard }: { round: RoundRecord; all: RoundRecord[]; onCard?: () => void }) {
  const [canon, setCanon] = useState<{ ids?: Record<string, string>; nines?: Record<string, number> }>({});
  // A course merged in the catalog is one course here too, as in My Stats, and which courses have named nines. Offline, rounds keep their own course id.
  useEffect(() => {
    const ids = catalogIdsOf([round, ...all].map((r) => { try { return roundMetrics(r); } catch { return null; } }).filter(Boolean) as RM[]).slice(0, 200);
    if (!ids.length) return; let live = true;
    fetch(`/api/courses/canonical?ids=${encodeURIComponent(ids.join(","))}`).then((r) => r.json()).then((j: any) => { if (live && j?.ok) setCanon({ ids: j.ids, nines: j.nines }); }).catch(() => {});
    return () => { live = false; };
  }, [round.code]); // eslint-disable-line react-hooks/exhaustive-deps
  const rep = useMemo<Report | null>(() => { try { return buildRoundReport(round, all, canon.ids || {}, canon.nines || {}); } catch { return null; } }, [round, all, canon]);
  if (!rep) return null;
  const { recent, course, putts, fairways } = rep, fw = fairways?.summary, bestHere = course && course.n > 1 && course.place === 1;
  // Said once, under the score: which rounds "usual" means everywhere below.
  const count = ["", "", "", "", "", "five", "six", "seven", "eight", "nine", "ten"], len = `${rep.kind === "full18" ? "18-hole" : "nine-hole"} ${rep.place === "simulator" ? "simulator " : ""}rounds`;
  // With an insight to read, the figures it rests on wait until asked for; without one, they are the report.
  const said = rep.better.length + rep.work.length > 0, any = !!(fairways || rep.greens || rep.scrambling || putts) || rep.byPar.length > 1;
  const figures = <>
      {(fairways || rep.greens || rep.scrambling || putts) && <div className="s9-card" data-testid="rr-stats">
        <h3 className="st-h">This round</h3>
        <div className="rr-stats">
          {fairways && <Stat label="Fairways" c={fairways} of="hit" />}
          {rep.greens && <Stat label="Greens" c={rep.greens} of="hit" />}
          {putts && <div className="rr-stat" data-stat="Putts"><b>{putts.total}</b><span>Putts</span><em>on {putts.holes} holes</em>{putts.usual != null && <em>usually {putts.usual.toFixed(1)}</em>}</div>}
          {rep.scrambling && <Stat label="Scrambling" c={rep.scrambling} of="saved" />}
        </div>
        {fw && fw.sideKnown > 0 && <div className="rr-dir" data-testid="rr-dir" role="img" aria-label={fw.rows.filter((x) => x.n).map((x) => `${x.label} ${x.n}`).join(", ")}>
          {fw.rows.slice(0, 3).map((x) => <span key={x.k} className={`rr-d-${x.k}`} style={{ flexGrow: x.n + 0.001 }} hidden={!x.n}><b>{x.n}</b>{x.k === "hit" ? "Hit" : x.k === "left" ? "Left" : "Right"}</span>)}
        </div>}
      </div>}
      {rep.byPar.length > 1 && <div className="s9-card" data-testid="rr-par"><h3 className="st-h">Scoring by par <span className="st-h-sub">a hole</span></h3>
        <div className="st-pars">{rep.byPar.map((b) => <div className="st-par" key={b.par}><div className="st-par-n">Par {b.par}</div><div className={`st-par-v ${tone(b.avg)}`}>{toParText(b.avg, 1)}</div><div className="st-par-sub">{b.usual != null ? `usually ${toParText(b.usual, 1)}` : `${b.n} played`}</div></div>)}</div>
      </div>}
  </>;
  return (
    <section className="rr" data-testid="round-report" aria-label="Round report">
      <div className="rr-hero">
        <div className="rr-score"><b>{rep.gross}</b><span className={tone(rep.toPar)}>{toParText(rep.toPar)}</span></div>
        <div className="rr-side">
          {rep.net && <p data-testid="rr-net">Net {rep.net.score} <span>({toParText(rep.net.toPar)})</span></p>}
          <p>{rep.holes === rep.onCard ? `${rep.holes} holes` : `${rep.holes} of ${rep.onCard} holes`}{rep.match ? " of match play" : ""}</p>
          {recent && <p data-testid="rr-recent" className="rr-trend">{Math.abs(recent.diff) < 0.5 ? "Level with" : <>{recent.diff < 0 ? <ArrowDownRight size={15} aria-hidden="true" /> : <ArrowUpRight size={15} aria-hidden="true" />}{Math.abs(recent.diff).toFixed(1)} {recent.diff < 0 ? "better than" : "more than"}</>} your last {count[recent.n] || recent.n} {len}</p>}
        </div>
        {onCard && <button className="rr-tocard" data-testid="rr-tocard" onClick={onCard}><ListOrdered size={17} aria-hidden="true" />Scorecard</button>}
      </div>
      {rep.waiting && <p className="hint left" data-testid="rr-waiting">Waiting for the official result.</p>}
      {rep.records.length > 0 && <ul className="rr-records" data-testid="rr-records">{rep.records.map((x) => <li key={x.key}><Trophy size={17} aria-hidden="true" /><b>{x.title}</b><span>{x.detail}</span></li>)}</ul>}
      {rep.better.length > 0 && <div className="s9-card" data-testid="rr-better"><h3 className="st-h">Better than usual</h3><Rows list={rep.better} icon="up" /></div>}
      {rep.work.length > 0 && <div className="s9-card" data-testid="rr-work"><h3 className="st-h">Shots to save</h3><Rows list={rep.work} icon="work" /></div>}
      {course && course.n > 1 && <div className="s9-card" data-testid="rr-course"><h3 className="st-h">At this course</h3>
        <p className="rr-course">{bestHere ? "Your best of " : course.place === 2 ? "Your second best of " : ""}{course.n} rounds on {/^(18 holes|Front nine|Back nine)$/.test(course.layout) ? "these holes" : course.layout}. Best {toParText(course.best)}{course.avg != null ? `, average ${toParText(course.avg, 1)}` : ""}.</p>
      </div>}
      {any && (said ? <details className="rr-details" data-testid="rr-details"><summary>Round statistics<ChevronDown size={18} aria-hidden="true" /></summary>{figures}</details> : figures)}
      {rep.missing.length > 0 && <p className="hint left rr-missing" data-testid="rr-missing">Not recorded: {rep.missing.map((x) => x[0].toLowerCase() + x.slice(1)).join(", ")}.</p>}
    </section>
  );
}
