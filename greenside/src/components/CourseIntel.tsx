import { useState, type ReactNode } from "react";
import { ChevronDown, Eye } from "lucide-react";
import { deviceTz, toDatetimeLocalInTz } from "../lib/tz";
import { fetchCourseIntel, type IntelAsk } from "../lib/org";
import type { By, CourseIntel as Intel, Fig } from "../lib/courseIntel";
import { fmtDuration } from "../lib/pace";
import { toParText } from "../lib/roundReport";
import { useStaffReport } from "../lib/staffReport";
import { holeLabel } from "../lib/playedLayout";
import { useMediaQuery } from "../lib/useScrollLock";

// Package 16 — Course Management > Reports > Course intelligence. Every figure comes from lib/courseIntel on the server, with
// how many rounds it rests on; one with too few says so and shows none. Who may still see it, and what stays on screen when
// a reading fails, is lib/staffReport's.
const PERIODS: [string, string][] = [["30", "Last 30 days"], ["90", "Last 90 days"], ["180", "Last 6 months"], ["365", "Last 12 months"], ["dates", "Choose dates"]];
const BYS: [By, string][] = [["day", "Day"], ["week", "Week"], ["month", "Month"], ["season", "Season"]];
const plural = (n: number, w: string) => `${n.toLocaleString()} ${w}${n === 1 ? "" : "s"}`, pc = (x: number) => `${Math.round(x * 100)}%`;
const signed = (x: number) => (x > 0 ? "+" : "") + x.toFixed(2), holeName = holeLabel;
/** Why there is no figure: always in rounds and golfers, never in holes. */
const need = (min: Intel["min"], rounds: number, g: number) => (!rounds ? "Not recorded" : rounds < min.cards ? `${rounds} of ${min.cards} rounds needed` : `By ${plural(g, "golfer")}; needs ${min.golfers}`);

type Hole = Intel["holes"][number];
type Slice = Intel["tees"][number];

function Tile({ id, label, f, show, unit, min, sub }: { id: string; label: string; f: Fig; show: (v: number) => ReactNode; unit: string; min: Intel["min"]; sub?: string }) {
  return <div className="cm-stat" data-testid={"coi-" + id}><div className="lab">{label}</div><div className="num">{f.value == null ? <><span aria-hidden="true">—</span><span className="sr-only">Not enough yet</span></> : show(f.value)}</div>
    <div className="h">{f.value == null ? need(min, f.rounds, f.golfers) : sub || `${plural(f.n, unit)} in ${plural(f.rounds, "round")}`}</div></div>;
}
/** One line: a name, a bar, the figure, how many rounds. A group with too few rounds keeps its line and shows no figure. */
function Bars({ rows, min, id }: { rows: (Slice & { key?: string })[]; min: Intel["min"]; id: string }) {
  const top = Math.max(1, ...rows.map((r) => Math.abs(r.avgToPar.value ?? 0)));
  return <ul className="coi-bars" data-testid={id}>{rows.map((r) => { const v = r.avgToPar.value;
    return <li key={r.key || r.label}><span className="coi-n">{r.label}</span><span className="coi-track" aria-hidden="true">{v != null && <i className={v < 0 ? "under" : ""} style={{ width: `${Math.max(2, (Math.abs(v) / top) * 100)}%` }} />}</span>
      <b>{v == null ? "" : toParText(v, 1)}</b><em>{v == null ? r.cards && !r.avgToPar.rounds ? "No complete round" : need(min, r.avgToPar.rounds, r.avgToPar.golfers) : plural(r.avgToPar.rounds, "round")}</em></li>; })}</ul>;
}
const Mix = ({ d }: { d: NonNullable<Hole["dist"]> }) => {
  const parts = [["birdie", d.birdie, "Birdie or better"], ["par", d.par, "Par"], ["bogey", d.bogey, "Bogey"], ["double", d.double, "Double or worse"]] as [string, number, string][];
  return <span className="coi-mix" role="img" aria-label={parts.map(([, v, l]) => `${l} ${pc(v)}`).join(", ")} title={parts.map(([, v, l]) => `${l} ${pc(v)}`).join(" · ")}>{parts.filter(([, v]) => v > 0).map(([k, v]) => <i key={k} className={k} style={{ flexGrow: v }} />)}</span>;
};
const share = (f: Fig) => (f.value == null ? "—" : pc(f.value)), paceOf = (h: Hole) => (h.pace?.min == null ? "—" : `${h.pace.min.toFixed(1)} min`);

const Key = () => <div className="coi-key" aria-hidden="true"><span className="birdie">Birdie or better</span><span className="par">Par</span><span className="bogey">Bogey</span><span className="double">Double or worse</span></div>;

function Holes({ d }: { d: Intel }) {
  const wide = useMediaQuery("(min-width: 900px)"), [hard, setHard] = useState(false), [open, setOpen] = useState(""), [all, setAll] = useState(false);
  const list = hard ? [...d.holes].sort((a, b) => (b.vsPar ?? -99) - (a.vsPar ?? -99) || a.num - b.num) : d.holes, top = Math.max(0.1, ...d.holes.map((h) => Math.abs(h.vsPar ?? 0)));
  const bar = (h: Hole) => <span className="coi-track" aria-hidden="true">{h.vsPar != null && <i className={h.vsPar < 0 ? "under" : ""} style={{ width: `${Math.max(2, (Math.abs(h.vsPar) / top) * 100)}%` }} />}</span>;
  const few = (h: Hole) => need(d.min, h.cards, h.golfers);
  return <section className="cm-panel" data-testid="coi-holes">
    <div className="coi-h"><h3>Hole by hole</h3><div className="coi-seg" role="group" aria-label="Order"><button aria-pressed={!hard} className={hard ? "" : "on"} onClick={() => setHard(false)}>Course order</button><button aria-pressed={hard} className={hard ? "on" : ""} onClick={() => setHard(true)}>Hardest first</button></div></div>
    {d.hardest.length > 0 && <dl className="coi-ends" data-testid="coi-extremes">{([["Hardest", d.hardest], ["Easiest", d.easiest]] as const).map(([t, l]) => <div key={t}><dt>{t}</dt>{l.map((h) => <dd key={h.pid}><b>{holeName(h)}</b> {signed(h.vsPar!)}</dd>)}</div>)}</dl>}
    {wide && <Key />}
    {wide ? <table className="cm-gtable coi-table"><caption className="sr-only">Scoring, statistics and pace of each hole</caption>
      <thead><tr><th>Hole</th><th>Par</th><th>Average</th><th colSpan={2}>Over par</th><th>Scores</th><th>Fairways</th><th>Greens</th><th>Putts</th><th>Time</th><th>Rounds</th></tr></thead>
      <tbody>{list.map((h) => <tr key={h.pid} data-hole={h.num}><th scope="row">{holeName(h)}</th><td>{h.par}</td>
        {h.enough ? <><td>{h.avg!.toFixed(2)}</td><td className="coi-num">{signed(h.vsPar!)}</td><td className="coi-wbar">{bar(h)}</td><td><Mix d={h.dist!} /></td></> : <td colSpan={4} className="coi-few">{few(h)}</td>}
        <td>{h.par === "3" ? "" : share(h.fairways)}</td><td>{share(h.greens)}</td><td>{h.putts.value == null ? "—" : h.putts.value.toFixed(1)}</td><td>{paceOf(h)}</td><td>{h.cards}</td></tr>)}</tbody></table>
    : <><ul className="coi-holes">{(all || list.length <= 9 ? list : list.slice(0, 6)).map((h) => { const on = open === h.pid; return <li key={h.pid} data-hole={h.num}>
      <button aria-expanded={on} onClick={() => setOpen(on ? "" : h.pid)}><span className="coi-no">{holeName(h)}</span><span className="coi-par">Par {h.par}</span>{h.enough ? <>{bar(h)}<b>{signed(h.vsPar!)}</b></> : <span className="coi-few">{few(h)}</span>}<ChevronDown size={16} aria-hidden="true" /></button>
      {on && <div className="coi-more">{h.dist && <><Key /><Mix d={h.dist} /></>}<dl>
        {([["Average", h.avg == null ? "—" : h.avg.toFixed(2)], ["Birdie or better", h.dist ? pc(h.dist.birdie) : "—"], ["Double or worse", h.dist ? pc(h.dist.double) : "—"], ...(h.par === "3" ? [] : [["Fairways", share(h.fairways)]]), ["Greens", share(h.greens)], ["Putts", h.putts.value == null ? "—" : h.putts.value.toFixed(1)], ["Three-putts", share(h.threePutts)], ["Time to play", paceOf(h)], ["Rounds", String(h.cards)]] as [string, string][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>}</li>; })}</ul>{!all && list.length > 9 && <button className="cm-btn ghost coi-all" onClick={() => setAll(true)}>All {list.length} holes</button>}</>}
  </section>;
}

export default function CourseIntel({ orgId, tz }: { orgId: string; tz?: string | null }) {
  const [ask, setAsk] = useState<IntelAsk>({ days: 90, by: "week" }), [dates, setDates] = useState(false);
  const { res, stale, busy, again } = useStaffReport(orgId, JSON.stringify([ask, tz]), () => fetchCourseIntel(orgId, ask, tz));
  const d = res?.intel, set = (x: IntelAsk) => setAsk((c) => ({ ...c, ...x })), isoOf = (t: number) => toDatetimeLocalInTz(t, tz || deviceTz()).slice(0, 10);
  const pick = (v: string) => { if (v !== "dates") { setDates(false); setAsk(({ from: _f, to: _t, ...c }) => ({ ...c, days: Number(v) })); return; } setDates(true); setAsk(({ days: _d, ...c }) => ({ ...c, from: isoOf(res?.from || Date.now() - 90 * 86400000), to: isoOf(Date.now()) })); };
  const Pick = ({ id, label, value, list, on }: { id: string; label: string; value: string; list: { key: string; label: string }[]; on: (v: string) => void }) => (list.length < 2 ? null
    : <label>{label}<select className="cm-input" data-testid={"coi-f-" + id} value={value} onChange={(e) => on(e.target.value)}>{list.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>);
  const s = d?.summary, ev = d?.events, none = !!d && !s!.cards, few = !!d && !none && (s!.cards < d.min.cards || s!.golfers < d.min.golfers), w = d?.without, old = busy && !!d;
  return (
    <div className="coi" aria-busy={busy} data-testid="course-intel">
      <div className="coi-filters">
        <label>Period<select className="cm-input" data-testid="coi-f-period" value={dates ? "dates" : String(ask.days || 90)} onChange={(e) => pick(e.target.value)}>{PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        {dates && <><label>From<input type="date" className="cm-input" value={ask.from || ""} max={ask.to} onChange={(e) => e.target.value && set({ from: e.target.value })} /></label><label>To<input type="date" className="cm-input" value={ask.to || ""} min={ask.from} onChange={(e) => e.target.value && set({ to: e.target.value })} /></label></>}
        {d && Pick({ id: "course", label: "Course", value: d.chosen.course, list: d.options.courses, on: (v) => set({ course: v, layout: "", event: "" }) })}
        {d && Pick({ id: "layout", label: "Layout", value: d.chosen.layout, list: d.options.layouts, on: (v) => set({ layout: v, event: "" }) })}
        {/* One choice for "which rounds": everything, one kind of event, or one event. */}
        {d && d.options.events.length > 1 && <label className="wide">Events<select className="cm-input" data-testid="coi-f-event" value={d.chosen.event || (d.chosen.src ? "src:" + d.chosen.src : "")} onChange={(e) => { const v = e.target.value; set(v.startsWith("src:") ? { src: v.slice(4), event: "" } : { src: "", event: v }); }}>
          <option value="">All events</option>{d.options.sources.length > 1 && <optgroup label="One format">{d.options.sources.map((o) => <option key={o.key} value={"src:" + o.key}>{o.label}</option>)}</optgroup>}
          <optgroup label="One event">{d.options.events.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</optgroup></select></label>}
      </div>
      {!res && <p className="cm-help">Loading</p>}
      {res && !res.ok && <div className="cm-panel" role="alert" data-testid="coi-refused"><p className="cm-help">{res.status === 403 ? "Your role cannot view reports for this club." : res.status === 401 ? "Sign in again to view this club’s reports." : "Course intelligence is not available right now."}</p>{res.status !== 403 && res.status !== 401 && <button className="cm-btn ghost sm" onClick={again}>Try again</button>}</div>}
      {stale && <p className="cm-help" role="status">Not updated: the last reading is shown.</p>}
      {res?.capped && <p className="cm-help" role="status">The latest {res.capped.shown} of {res.capped.of} events are read. Choose a shorter period for the rest.</p>}
      {d && s && ev && w && <div className={old ? "coi-old" : undefined}>
        {none && <div className="cm-panel" data-testid="coi-none"><h3>{w.team || w.cup ? "No golfers’ own scorecards here" : "No scorecards in this period"}</h3><p className="cm-help">{w.team || w.cup ? <>{[w.team && plural(w.team, "team event"), w.cup && plural(w.cup, "Ryder Cup")].filter(Boolean).join(" and ")} played here. Shared balls and matches are not counted as a golfer’s score.</> : "Scores appear once golfers finish a round in one of your events."}</p></div>}
        {!none && !!(w.team || w.cup) && <p className="cm-help" data-testid="coi-without">Not in the scoring: {[w.team && plural(w.team, "team event"), w.cup && plural(w.cup, "Ryder Cup")].filter(Boolean).join(" and ")}.</p>}
        <div className="cm-stats coi-stats">
          {!none && <><div className="cm-stat" data-testid="coi-rounds"><div className="lab">Rounds</div><div className="num">{s.cards.toLocaleString()}</div><div className="h">{plural(s.holes, "hole")} by {plural(s.golfers, "golfer")}</div></div>
          {!few && <><Tile id="score" label="Average score" f={s.avgToPar} show={(v) => toParText(v, 1)} unit="round" min={d.min} sub={s.avgGross.value != null ? `${s.avgGross.value.toFixed(1)} strokes, ${plural(s.avgToPar.n, "complete round")}` : undefined} />
          <Tile id="fairways" label="Fairways hit" f={s.fairways} show={pc} unit="tee shot" min={d.min} /><Tile id="greens" label="Greens in regulation" f={s.greens} show={pc} unit="hole" min={d.min} />
          <Tile id="putts" label="Putts a hole" f={s.putts} show={(v) => v.toFixed(2)} unit="hole" min={d.min} sub={s.threePutts.value != null ? `${pc(s.threePutts.value)} three-putts, ${plural(s.putts.n, "hole")} in ${plural(s.putts.rounds, "round")}` : undefined} /></>}</>}
          <div className="cm-stat" data-testid="coi-pace"><div className="lab">Round time</div><div className="num">{d.pace.medianMin != null && d.pace.n >= 3 ? fmtDuration(d.pace.medianMin) : <><span aria-hidden="true">—</span><span className="sr-only">Not enough yet</span></>}</div><div className="h">{d.pace.n >= 3 ? `median of ${plural(d.pace.n, "group")}` : d.pace.n ? `${d.pace.n} of 3 groups needed` : d.pace.byWeek ? "No timed rounds" : "Not kept by league week"}</div></div>
        </div>
        {few && <p className="cm-help" data-testid="coi-few">Averages start at {d.min.cards} rounds by {d.min.golfers} golfers.</p>}
        {d.attention.length > 0 && <section className="cm-panel" data-testid="coi-attention"><h3><Eye size={16} aria-hidden="true" /> Holes to look at</h3><ul className="coi-look">{d.attention.map((a) => <li key={a.pid}><b>Hole {holeName(a)}</b><span>{a.why.join(". ")}</span></li>)}</ul></section>}
        {!none && !few && <>
          <Holes d={d} />
          <div className="coi-two">
            {d.tees.length > 1 && <section className="cm-panel"><h3>By tee</h3><Bars rows={d.tees} min={d.min} id="coi-tees" /></section>}
            {d.bands.length > 1 && <section className="cm-panel"><h3>By handicap</h3><Bars rows={d.bands} min={d.min} id="coi-bands" /></section>}
          </div>
          <section className="cm-panel"><div className="coi-h"><h3>Over time</h3><div className="coi-seg" role="group" aria-label="Group by">{BYS.map(([v, l]) => <button key={v} aria-pressed={d.by === v} className={d.by === v ? "on" : ""} onClick={() => set({ by: v })}>{l}</button>)}</div></div><Bars rows={d.trend} min={d.min} id="coi-trend" /></section>
        </>}
        {(ev.total > 0 || ev.shared > 0) && <section className="cm-panel" data-testid="coi-activity"><h3>All club activity</h3><p className="coi-note" data-testid="coi-activity-scope">Every course and format in this period. The filters above only change the period here.</p>
          <p className="coi-types" data-testid="coi-events">{ev.entered ? `${plural(ev.entered, "entry").replace("entrys", "entries")}, ${ev.played.toLocaleString()} with scores · ` : ""}{ev.byType.map((t) => plural(t.n, t.key === "league" ? "league week" : t.label.toLowerCase().replace("ryder cup", "Ryder Cup"))).join(" · ")}{ev.shared ? `${ev.byType.length ? " · " : ""}${plural(ev.shared, "round")} shared for pace` : ""}</p>
          <ul className="coi-evs">{ev.list.slice(0, 8).map((e, i) => <li key={i}><div><b>{e.name}</b><span>{new Date(e.at).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}{e.rounds > 1 && e.type === "tournament" ? ` · ${e.rounds} rounds` : ""}</span></div><em>{!e.field ? "" : e.played ? `${e.played} of ${e.field} with scores` : "No scores recorded"}</em></li>)}</ul></section>}
        <details className="coi-how" data-testid="coi-how"><summary>How these are worked out</summary><dl>
          <dt>Whose rounds</dt><dd>Golfers playing their own ball in this club’s outings, tournaments and final league weeks, with at least half the holes scored. Scrambles, team balls, Ryder Cup matches and private rounds are left out of every score. A round shared for pace adds pace only.</dd>
          <dt>What is compared</dt><dd>One course and one set of holes at a time. A round that does not say which course or which nines it was played on is listed on its own. Over par is against the par of the tee each golfer played.</dd>
          <dt>Average score</dt><dd>Complete rounds only: strokes minus par.</dd>
          <dt>Fairways, greens and putts</dt><dd>Only holes where the golfer recorded them. A green counts when it is reached with two putts left for par.</dd>
          <dt>Handicap</dt><dd>The handicap the golfer played off in that event.</dd>
          <dt>Time</dt><dd>From when scores were entered: the median of at least three groups.</dd>
          <dt>How many are needed</dt><dd>{d.min.cards} different rounds by {d.min.golfers} different golfers for every figure, each hole, tee and period included. Below that no figure is shown.</dd></dl></details>
      </div>}
    </div>
  );
}
