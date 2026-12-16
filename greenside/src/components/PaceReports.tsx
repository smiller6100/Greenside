import { useEffect, useState } from "react";
import { BarChart3, Info } from "lucide-react";
import { fetchPaceReport } from "../lib/org";
import { fmtDuration } from "../lib/pace";
import type { PaceReport } from "../lib/paceReport";

// F-E — staff pace reports (Course management → Reports). Every figure comes from server-recorded hole
// times; nothing is estimated here. The coverage block sits at the top so staff read each number with its
// confidence, and empty sections say why they are empty instead of showing zeros.
const confText: Record<string, string> = {
  good: "Good coverage: most groups have recorded hole times.",
  partial: "Partial coverage: treat figures as indicative.",
  low: "Low coverage: too few groups recorded hole times for firm conclusions.",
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
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true; setBusy(true); setErr("");
    fetchPaceReport(orgId, days).then((r) => { if (!live) return; setBusy(false); if (r.ok) setRep(r.report); else { setRep(null); setErr(r.error === "forbidden" ? "Your role cannot view reports for this club." : "Couldn't load the report."); } });
    return () => { live = false; };
  }, [orgId, days]);

  const c = rep?.coverage;
  const maxHole = Math.max(1, ...(rep?.holes || []).map((h) => h.medianMin || 0));
  const maxRb = Math.max(1, ...(rep?.rounds.buckets || []).map((b) => b.count));
  const maxWb = Math.max(1, ...(rep?.playWait.waitBuckets || []).map((b) => b.count));
  return (
    <div className="pr" aria-busy={busy}>
      <div className="pr-top">
        <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 7 }}><BarChart3 size={16} /> Pace of play reports</h3>
        <label className="pr-range">Period <select className="cm-input" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
        </select></label>
      </div>
      {err && <p className="cm-help" role="alert">{err}</p>}
      {!rep && !err && <p className="cm-help">Loading…</p>}
      {rep && c && <>
        <div className={"pr-conf pr-conf-" + c.confidence} data-confidence={c.confidence}>
          <Info size={16} aria-hidden="true" />
          <div><b>{confText[c.confidence]}</b> {c.measuredGroups} of {c.groups} groups across {c.events} outing{c.events === 1 ? "" : "s"} have measurable hole times{c.batchShare != null ? `; ${Math.round(c.batchShare * 100)}% of hole entries were typed in batches and are not timed` : ""}; {c.gpsGroups} group{c.gpsGroups === 1 ? "" : "s"} contributed GPS arrivals.</div>
        </div>

        <div className="cm-stats pr-stats">
          <div className="cm-stat"><div className="lab">Median round</div><div className="num">{rep.rounds.medianMin != null ? fmtDuration(rep.rounds.medianMin) : "—"}</div><div className="h">target {fmtDuration(rep.rounds.targetMin18)} · {rep.rounds.n} measured</div></div>
          <div className="cm-stat"><div className="lab">Playing / waiting</div><div className="num">{rep.playWait.medianWaitMin != null ? m(rep.playWait.medianWaitMin) : "—"}</div><div className="h">median wait per round{rep.playWait.medianPlayMin != null ? ` · ${fmtDuration(rep.playWait.medianPlayMin)} playing` : ""}</div></div>
          <div className="cm-stat"><div className="lab">Group spacing</div><div className="num">{m1(rep.spacing.medianGapMin)}</div><div className="h">median gap between groups · scheduled {rep.spacing.scheduledMin} min</div></div>
          <div className="cm-stat"><div className="lab">Ranger contacts</div><div className="num">{rep.ranger.contacts}</div><div className="h">{rep.ranger.evaluated ? `${rep.ranger.improved} improved · ${rep.ranger.unchanged} unchanged · ${rep.ranger.worsened} worse` : "none with enough hole times to evaluate"}</div></div>
        </div>

        <div className="cm-panel"><h3>Hole by hole</h3>
          {rep.holes.length === 0 ? <p className="cm-help">No measured hole times in this period.</p> : (
            <div style={{ overflowX: "auto" }}><table className="cm-gtable pr-table"><caption className="sr-only">Median time per hole versus target</caption>
              <thead><tr><th>Hole</th><th>Median time</th><th>Target</th><th>Over</th><th>Median wait</th><th>Groups waiting</th><th>Samples</th></tr></thead>
              <tbody>{rep.holes.map((h) => (
                <tr key={h.pid} data-hole={h.num}><td>{h.pid.includes(":") ? `${h.pid.split(":")[0]} ${h.pid.split(":")[1]}` : h.num}</td>
                  <td><span className="pr-val">{m1(h.medianMin)}</span><Bar v={h.medianMin || 0} max={maxHole} label={`Hole ${h.num}: ${m1(h.medianMin)}`} /></td>
                  <td>{m1(h.expectedMin)}</td><td className={(h.overMin || 0) >= 2 ? "pr-over" : ""}>{h.overMin == null ? "—" : `${h.overMin > 0 ? "+" : ""}${h.overMin.toFixed(1)}`}</td>
                  <td>{m1(h.medianWaitMin)}</td><td>{h.waitShare == null ? "—" : `${Math.round(h.waitShare * 100)}%`}</td><td>{h.n}</td></tr>
              ))}</tbody></table></div>
          )}
          <p className="cm-help">A hole's time runs from finishing the previous hole (or arriving on GPS) to the last score for it. Waiting is time over the hole's allowance while the group finished right behind the group in front (held up), so it is a conservative figure.</p>
        </div>

        <div className="pr-grid">
          <div className="cm-panel"><h3>Recurring bottlenecks</h3>
            {rep.bottlenecks.length === 0 ? <p className="cm-help">No hole had groups waiting two minutes or more.</p> : (
              <table className="cm-gtable"><thead><tr><th>Hole</th><th>Outings</th><th>Waits</th><th>Median wait</th></tr></thead>
                <tbody>{rep.bottlenecks.map((b) => <tr key={b.pid}><td>{b.num}{b.recurring && <span className="pr-tag">recurring</span>}</td><td>{b.events}</td><td>{b.waits}</td><td>{m1(b.medianWaitMin)}</td></tr>)}</tbody></table>
            )}</div>
          <div className="cm-panel"><h3>Round times</h3>
            {rep.rounds.n === 0 ? <p className="cm-help">No group has both a known start and a recorded finish yet.</p> : (
              <table className="cm-gtable"><tbody>{rep.rounds.buckets.map((b) => <tr key={b.label}><td>{b.label}</td><td style={{ width: "50%" }}><Bar v={b.count} max={maxRb} label={`${b.label}: ${b.count}`} /></td><td>{b.count}</td></tr>)}</tbody></table>
            )}
            {rep.rounds.p25 != null && <p className="cm-help">Middle half of rounds: {fmtDuration(rep.rounds.p25)} to {fmtDuration(rep.rounds.p75 || 0)}.</p>}</div>
          <div className="cm-panel"><h3>Waiting per round</h3>
            {rep.playWait.n === 0 ? <p className="cm-help">Not enough timed holes per group yet.</p> : (
              <table className="cm-gtable"><tbody>{rep.playWait.waitBuckets.map((b) => <tr key={b.label}><td>{b.label}</td><td style={{ width: "50%" }}><Bar v={b.count} max={maxWb} label={`${b.label}: ${b.count}`} /></td><td>{b.count}</td></tr>)}</tbody></table>
            )}
            <p className="cm-help">Scaled to a full round from each group's timed holes.</p></div>
        </div>

        <div className="cm-panel"><h3>Outings in this period</h3>
          {rep.events.length === 0 ? <p className="cm-help">No outings in this period.</p> : (
            <div style={{ overflowX: "auto" }}><table className="cm-gtable"><thead><tr><th>Outing</th><th>Date</th><th>Groups</th><th>Timed</th><th>Median round</th><th>Finish spread</th></tr></thead>
              <tbody>{rep.events.map((e) => <tr key={e.code}><td>{e.name}</td><td>{e.startsAt ? new Date(e.startsAt).toLocaleDateString([], { month: "short", day: "numeric" }) : "Not scheduled"}</td><td>{e.groups}</td><td>{e.measuredGroups}</td><td>{e.medianRoundMin != null ? fmtDuration(e.medianRoundMin) : "—"}</td><td>{m(e.finishSpreadMin)}</td></tr>)}</tbody></table></div>
          )}
          <p className="cm-help">Outings feed this report today; leagues and tournaments will join through the same recorded hole times. Ranger effectiveness compares pace lost per hole over the three holes before and after each contact.</p>
        </div>
      </>}
    </div>
  );
}
