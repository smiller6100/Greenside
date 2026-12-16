import { useEffect, useState } from "react";
import { BarChart3, Info } from "lucide-react";
import { fetchPaceReport } from "../lib/org";
import { fmtDuration, PACE_SOURCES, SOURCE_LABEL, type PaceSource, type Prov } from "../lib/pace";
import { ProvTags, ProvLegend, ConfChip } from "./PaceProv";
import type { PaceReport, ScoringStats } from "../lib/paceReport";

// F-E — staff pace reports (Course management → Reports). Hole, round and spacing figures come from
// server-recorded score submission times; waiting is an estimate from completion order and is labelled so.
// The coverage block sits at the top so staff read each number with its confidence, and empty sections say
// why they are empty instead of showing zeros. F2: source filter (outings / tournaments / leagues / Ryder Cup
// / everyday groups) and per-course scoring statistics from eligible individual cards.
const confText: Record<string, string> = {
  good: "Good coverage: most groups have recorded hole times.",
  partial: "Partial coverage: treat figures as indicative.",
  low: "Low coverage: too few groups have hole times for firm conclusions.",
  none: "No recorded hole times in this period yet.",
};
const m = (x: number | null | undefined) => (x == null ? "—" : `${Math.round(x)} min`);
const m1 = (x: number | null | undefined) => (x == null ? "—" : `${x.toFixed(1)} min`);
const Bar = ({ v, max, label }: { v: number; max: number; label: string }) => (
  <span className="pr-bar" title={label} aria-hidden="true"><span style={{ width: `${max > 0 ? Math.max(2, (v / max) * 100) : 0}%` }} /></span>
);

export default function PaceReports({ orgId }: { orgId: string }) {
  const [days, setDays] = useState(30);
  const [rep, setRep] = useState<PaceReport | null>(null);
  const [sc, setSc] = useState<ScoringStats | null>(null);
  const [src, setSrc] = useState<PaceSource[]>([]); // empty = every source
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true; setBusy(true); setErr("");
    fetchPaceReport(orgId, days, src).then((r) => { if (!live) return; setBusy(false); if (r.ok) { setRep(r.report); setSc(r.scoring || null); } else { setRep(null); setSc(null); setErr(r.error === "forbidden" ? "Your role cannot view reports for this club." : "Couldn't load the report."); } });
    return () => { live = false; };
  }, [orgId, days, src.join(",")]);
  const toggleSrc = (x: PaceSource) => setSrc((cur) => cur.includes(x) ? cur.filter((y) => y !== x) : [...cur, x]);
  const multiFac = (rep?.facilities?.length || 0) > 1;
  const facName = (f: string) => sc?.facilities.find((x) => x.facility === f)?.course || rep?.events.find((e: any) => e.facility === f)?.name || f;

  const c = rep?.coverage;
  const maxHole = Math.max(1, ...(rep?.holes || []).map((h) => h.medianMin || 0));
  const maxRb = Math.max(1, ...(rep?.rounds.buckets || []).map((b) => b.count));
  const maxWb = Math.max(1, ...(rep?.playWait.waitBuckets || []).map((b) => b.count));
  return (
    <div className="pr" aria-busy={busy}>
      <div className="pr-top">
        <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 7 }}><BarChart3 size={16} /> Pace of play reports</h3>
        <label className="pr-range">Period <select className="cm-input" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={180}>Last 180 days</option>
        </select></label>
      </div>
      <div className="pr-src" role="group" aria-label="Sources">
        <button className={"pr-srcbtn" + (src.length === 0 ? " on" : "")} aria-pressed={src.length === 0} onClick={() => setSrc([])}>All sources</button>
        {PACE_SOURCES.map((x) => <button key={x} className={"pr-srcbtn" + (src.includes(x) ? " on" : "")} aria-pressed={src.includes(x)} data-src={x} onClick={() => toggleSrc(x)}>{SOURCE_LABEL[x]}</button>)}
      </div>
      {err && <p className="cm-help" role="alert">{err}</p>}
      {!rep && !err && <p className="cm-help">Loading…</p>}
      {rep && c && <>
        <div className={"pr-conf pr-conf-" + c.confidence} data-confidence={c.confidence}>
          <Info size={16} aria-hidden="true" />
          <div><b>{confText[c.confidence]}</b> {c.measuredGroups} of {c.groups} groups across {c.events} event{c.events === 1 ? "" : "s"} have hole times from score entries{c.batchShare != null ? `; ${Math.round(c.batchShare * 100)}% of hole entries were typed in batches and are not timed` : ""}; {c.gpsGroups} group{c.gpsGroups === 1 ? "" : "s"} added arrivals from the hole open in the app.
            {c.bySource?.length > 0 && <span className="pr-bysrc"> {c.bySource.map((b: any) => `${b.label}: ${b.measuredGroups} of ${b.groups} timed`).join(" · ")}.</span>}</div>
        </div>
        <ProvLegend only={[...new Set<Prov>([...(Object.values(rep.provenance || {}) as (Prov | Prov[])[]).flat(), "scheduled"])]} note="Hole and round times are when scores reached the server, not when shots were played." />

        <div className="cm-stats pr-stats">
          <div className="cm-stat" data-sec="rounds"><div className="lab">Median round</div><div className="num">{rep.rounds.medianMin != null ? fmtDuration(rep.rounds.medianMin) : "—"}</div><div className="h">target {fmtDuration(rep.rounds.targetMin18)}</div><div className="pr-meta"><ConfChip n={rep.rounds.n} conf={rep.rounds.conf} unit="rounds" /><ProvTags list={rep.provenance.roundTimes as any} /></div></div>
          <div className="cm-stat" data-sec="wait"><div className="lab">Waiting per round</div><div className="num">{rep.playWait.medianWaitMin != null ? `~${Math.round(rep.playWait.medianWaitMin)} min` : "—"}</div><div className="h">{rep.playWait.medianPlayMin != null ? `${fmtDuration(rep.playWait.medianPlayMin)} between scores, less waiting` : "median, scaled to a full round"}</div><div className="pr-meta"><ConfChip n={rep.playWait.n} conf={rep.playWait.conf} unit="groups" /><ProvTags list={rep.provenance.waiting as any} /></div></div>
          <div className="cm-stat" data-sec="spacing"><div className="lab">Group spacing</div><div className="num">{m1(rep.spacing.medianGapMin)}</div><div className="h">median gap · scheduled {rep.spacing.scheduledMin} min</div><div className="pr-meta"><ConfChip n={rep.spacing.n} conf={rep.spacing.conf} unit="gaps" /><ProvTags list={rep.provenance.spacing as any} /></div></div>
          <div className="cm-stat" data-sec="ranger"><div className="lab">Ranger contacts</div><div className="num">{rep.ranger.contacts}</div><div className="h">{rep.ranger.evaluated ? `${rep.ranger.improved} improved · ${rep.ranger.unchanged} unchanged · ${rep.ranger.worsened} worse` : "none with enough hole times to evaluate"}</div><div className="pr-meta"><ConfChip n={rep.ranger.evaluated} conf={rep.ranger.conf} unit="evaluated contacts" /><ProvTags list={rep.provenance.ranger as any} /></div></div>
        </div>

        <div className="cm-panel"><h3>Hole by hole <span className="pr-h-meta"><ProvTags list={rep.provenance.holeTimes as any} /></span></h3>
          {rep.holes.length === 0 ? <p className="cm-help">No timed holes in this period.</p> : (
            <div style={{ overflowX: "auto" }}><table className="cm-gtable pr-table"><caption className="sr-only">Median time per hole versus target, with spread, waiting and sample confidence</caption>
              <thead><tr><th>Hole</th><th>Median time</th><th>Middle half</th><th>Target</th><th>Over</th><th>Median wait (est.)</th><th>Groups waiting</th><th>Samples</th></tr></thead>
              <tbody>{rep.holes.map((h) => (
                <tr key={h.facility + "|" + h.pid} data-hole={h.num} data-conf={h.conf}><td>{multiFac ? <span className="pr-fac">{facName(h.facility)} · </span> : null}{h.pid.includes(":") ? `${h.pid.split(":")[0]} ${h.pid.split(":")[1]}` : h.num}</td>
                  <td><span className="pr-val">{m1(h.medianMin)}</span><Bar v={h.medianMin || 0} max={maxHole} label={`Hole ${h.num}: ${m1(h.medianMin)}`} /></td>
                  <td>{h.p25 != null && h.p75 != null && h.n >= 3 ? `${h.p25.toFixed(1)} to ${h.p75.toFixed(1)}` : "—"}</td>
                  <td>{m1(h.expectedMin)}</td><td className={(h.overMin || 0) >= 2 ? "pr-over" : ""}>{h.overMin == null ? "—" : `${h.overMin > 0 ? "+" : ""}${h.overMin.toFixed(1)}`}</td>
                  <td>{h.medianWaitMin == null ? "—" : `~${h.medianWaitMin.toFixed(1)} min`}</td><td>{h.waitShare == null ? "—" : `${Math.round(h.waitShare * 100)}%`}</td><td><ConfChip n={h.n} conf={h.conf} unit="groups" /></td></tr>
              ))}</tbody></table></div>
          )}
          <p className="cm-help">A hole's time runs from the previous hole's last score (or the hole opened in the app) to its own last score. Waiting counts time over the allowance only when the group finished right behind the group in front, so it is a conservative estimate.</p>
        </div>

        <div className="pr-grid">
          <div className="cm-panel"><h3>Recurring bottlenecks</h3>
            {rep.bottlenecks.length === 0 ? <p className="cm-help">No hole had groups waiting two minutes or more.</p> : (
              <table className="cm-gtable"><thead><tr><th>Hole</th><th>Events</th><th>Median wait (est.)</th><th>Confidence</th></tr></thead>
                <tbody>{rep.bottlenecks.map((b) => <tr key={b.facility + "|" + b.pid} data-conf={b.conf}><td>{multiFac ? `${facName(b.facility)} · ` : ""}{b.num}{b.recurring && <span className="pr-tag">recurring</span>}</td><td>{b.events}</td><td>{b.medianWaitMin == null ? "—" : `~${b.medianWaitMin.toFixed(1)} min`}</td><td><ConfChip n={b.waits} conf={b.conf} unit="waits" /></td></tr>)}</tbody></table>
            )}
            <p className="cm-help">Confidence grows with the number of held-up waits; a hole seen in one event only stays indicative.</p></div>
          <div className="cm-panel"><h3>Round times <span className="pr-h-meta"><ConfChip n={rep.rounds.n} conf={rep.rounds.conf} unit="rounds" /></span></h3>
            {rep.rounds.n === 0 ? <p className="cm-help">No group has both a known start and a recorded finish yet.</p> : (
              <table className="cm-gtable"><tbody>{rep.rounds.buckets.map((b) => <tr key={b.label}><td>{b.label}</td><td style={{ width: "50%" }}><Bar v={b.count} max={maxRb} label={`${b.label}: ${b.count}`} /></td><td>{b.count}</td></tr>)}</tbody></table>
            )}
            {rep.rounds.p25 != null && <p className="cm-help">Middle half of rounds: {fmtDuration(rep.rounds.p25)} to {fmtDuration(rep.rounds.p75 || 0)}.</p>}</div>
          <div className="cm-panel"><h3>Waiting per round <span className="pr-h-meta"><ConfChip n={rep.playWait.n} conf={rep.playWait.conf} unit="groups" /></span></h3>
            {rep.playWait.n === 0 ? <p className="cm-help">Not enough timed holes per group yet.</p> : (
              <table className="cm-gtable"><tbody>{rep.playWait.waitBuckets.map((b) => <tr key={b.label}><td>{b.label}</td><td style={{ width: "50%" }}><Bar v={b.count} max={maxWb} label={`${b.label}: ${b.count}`} /></td><td>{b.count}</td></tr>)}</tbody></table>
            )}
            <p className="cm-help">Estimated, scaled to a full round from each group's timed holes.</p></div>
          <div className="cm-panel pr-ranger"><h3>Ranger effectiveness <span className="pr-h-meta"><ConfChip n={rep.ranger.evaluated} conf={rep.ranger.conf} unit="evaluated contacts" /></span></h3>
            {rep.ranger.contacts === 0 ? <p className="cm-help">No ranger contacts in this period.</p> : <>
              <table className="cm-gtable"><tbody>
                <tr><td>Contacts</td><td>{rep.ranger.contacts}</td></tr>
                <tr><td>Evaluated (hole times before and after)</td><td>{rep.ranger.evaluated}</td></tr>
                <tr><td>Improved · unchanged · worse</td><td>{rep.ranger.improved} · {rep.ranger.unchanged} · {rep.ranger.worsened}</td></tr>
                <tr><td>Median change in pace lost per hole</td><td>{rep.ranger.medianChangePerHoleMin == null ? "—" : `${rep.ranger.medianChangePerHoleMin > 0 ? "+" : ""}${rep.ranger.medianChangePerHoleMin.toFixed(1)} min`}</td></tr>
                <tr><td>Staff sightings recorded</td><td>{rep.ranger.sightings}</td></tr>
              </tbody></table>
              {rep.ranger.notEvaluable > 0 && <p className="cm-help">{rep.ranger.notEvaluable} contact{rep.ranger.notEvaluable === 1 ? "" : "s"} could not be evaluated (too few timed holes around the contact, or the round is no longer shared).</p>}
            </>}
            <p className="cm-help">Compares pace lost per hole over the three holes before and after each contact, from score times.</p></div>
        </div>

        <div className="cm-panel"><h3>Events in this period</h3>
          {rep.events.length === 0 ? <p className="cm-help">No events from the selected sources in this period.</p> : (
            <div style={{ overflowX: "auto" }}><table className="cm-gtable"><thead><tr><th>Event</th><th>Source</th><th>Date</th><th>Groups</th><th>Timed groups</th><th>Median round</th><th>Finish spread</th></tr></thead>
              <tbody>{rep.events.map((e: any, i: number) => <tr key={e.code + ":" + i} data-src={e.src}><td>{e.name}</td><td><span className={"pz-src pz-src-" + e.src}>{e.srcLabel}</span></td><td>{e.startsAt ? new Date(e.startsAt).toLocaleDateString([], { month: "short", day: "numeric" }) : "Not scheduled"}</td><td>{e.groups}</td><td>{e.measuredGroups}</td><td>{e.medianRoundMin != null ? fmtDuration(e.medianRoundMin) : "—"}</td><td>{m(e.finishSpreadMin)}</td></tr>)}</tbody></table></div>
          )}
          <p className="cm-help">Outings, tournaments, and rounds golfers or Cup commissioners share with the club all feed this report through the same score submission times. Rounds without a tee time have hole times but no round time.</p>
        </div>

        <ScoringPanel sc={sc} multiFac={multiFac} facName={facName} />
      </>}
    </div>
  );
}

// F2 — historical scoring by hole per course, from eligible individual cards only (aggregates; holes with
// fewer than the minimum number of cards are withheld so no single golfer's score can be read back).
function ScoringPanel({ sc, multiFac, facName }: { sc: ScoringStats | null; multiFac: boolean; facName: (f: string) => string }) {
  if (!sc) return null;
  const sgn = (x: number | null) => (x == null ? "—" : `${x > 0 ? "+" : ""}${x.toFixed(2)}`);
  const pctx = (x: number | null | undefined) => (x == null ? "—" : `${Math.round(x * 100)}%`);
  return (
    <div className="cm-panel pr-scoring"><h3>Scoring by hole</h3>
      {sc.facilities.length === 0 ? <p className="cm-help">No eligible individual scorecards in this period.</p> : sc.facilities.map((f) => (
        <div key={f.facility} className="pr-fac-block" data-facility={f.facility}>
          <div className="pr-fac-head"><b>{f.course || facName(f.facility)}</b> <ConfChip n={f.cards} conf={(f as any).conf} unit="eligible cards" /> · {f.cards} card{f.cards === 1 ? "" : "s"}{f.avgVsPar18 != null ? ` · average ${sgn(f.avgVsPar18)} to par per 18` : ""}{f.hardest.length ? ` · hardest: ${f.hardest.map((h) => `hole ${h.num} (${sgn(h.vsPar)})`).join(", ")}` : ""}</div>
          <div style={{ overflowX: "auto" }}><table className="cm-gtable"><caption className="sr-only">Average score versus par by hole</caption>
            <thead><tr><th>Hole</th><th>Par</th><th>Average</th><th>vs par</th><th>Birdie or better</th><th>Par</th><th>Bogey</th><th>Double+</th><th>Cards</th></tr></thead>
            <tbody>{sc.holes.filter((h) => h.facility === f.facility).map((h) => (
              <tr key={h.pid} data-hole={h.num}><td>{h.nine ? `${h.nine} ${h.pid.split(":")[1]}` : h.num}</td><td>{h.par}</td>
                {h.suppressed ? <td colSpan={6} className="pr-supp">Fewer than {sc.minCards} cards</td> : <>
                  <td>{h.avg!.toFixed(2)}</td><td className={(h.vsPar || 0) >= 0.5 ? "pr-over" : ""}>{sgn(h.vsPar)}</td>
                  <td>{pctx(h.dist?.birdieOrBetter)}</td><td>{pctx(h.dist?.par)}</td><td>{pctx(h.dist?.bogey)}</td><td>{pctx(h.dist?.doublePlus)}</td></>}
                <td>{h.n}</td></tr>
            ))}</tbody></table></div>
        </div>
      ))}
      <p className="cm-help">{sc.rule} Holes with fewer than {sc.minCards} cards are withheld.{multiFac ? " Each course is shown separately." : ""}</p>
    </div>
  );
}
