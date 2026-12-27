// LGSCHED9 — season setup as progressive sections with strong defaults (replaces the long admin form):
//   Season (name + dates) · Schedule (frequency, how golfers play, default course, live preview with skips)
//   Scoring (format + points editor) · Playing rules (makeup, playing ahead, club suggestions) · Flights, handicaps & substitutes
// One section is open at a time; each closed section shows a one-line summary of what it is set to. The schedule
// preview is computed with the SAME pure module the server applies (src/lib/leagueSchedule.ts), and for a season
// that already has events it shows what regeneration will do (played / locked / past / edited events are kept).
import { seasonSpan, seasonDefaultName } from "../../lib/seasonText";
import { useMemo, useState } from "react";
import { catLabel } from "../../lib/teeCat";
import { CalendarDays, ChevronDown, ChevronRight, Copy, MapPin, Plus, RefreshCw, Trash2, X } from "lucide-react";
import LgSheet from "./LgSheet";
import PointsEditor, { fmtP, type PointsValue } from "./PointsEditor";
import CoursePicker, { type CoursePick } from "../CoursePicker";
import { SCORING_FORMATS, DEFAULT_POINTS, DEFAULT_BANDS, hcpBasisOf, flightBasisOf, type Season, type LeagueEvent, type FlightBand } from "../../lib/leagueCore";
import { DEFAULT_MATCH_POINTS, MATCH_ALLOWANCES, defaultAllowance } from "../../lib/leagueMatch";
import { cleanSchedule, generateSlots, planRegeneration, describeSchedule, addDays, daysBetween, weekdayOf, mondayOf, isDate, WD_SHORT, WEEKDAYS, DEFAULT_SCHEDULE, DEFAULT_POLICY, type ScheduleConfig, type PlayPolicy, type Frequency, type PlayMode } from "../../lib/leagueSchedule";
import { askConfirm } from "../ui/ask9";

const fmtD = (d: string, y = false) => (isDate(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(y ? { year: "numeric" } : {}), timeZone: "UTC" }) : "—");
const fmtShort = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const span = (a: string, b: string) => (a === b ? fmtD(a) : a.slice(0, 7) === b.slice(0, 7) ? `${fmtShort(a)} – ${+b.slice(8)}` : `${fmtShort(a)} – ${fmtShort(b)}`);
type Sec = "season" | "schedule" | "scoring" | "play" | "flights";

/** Default dates for a new season: today's season if we're in it, else next spring (Monday-aligned). */
export function defaultRange(today: string): { start: string; end: string } {
  const y = +today.slice(0, 4), m = +today.slice(5, 7);
  if (m >= 4 && m <= 8) return { start: today, end: `${y}-09-30` };
  const yy = m >= 9 ? y + 1 : y; const s = mondayOf(`${yy}-05-01`) < `${yy}-05-01` ? addDays(mondayOf(`${yy}-05-01`), 7) : `${yy}-05-01`;
  return { start: s, end: `${yy}-09-30` };
}
const shiftYear = (d: string, n: number) => { const y = +d.slice(0, 4) + n; const md = d.slice(5); return isDate(`${y}-${md}`) ? `${y}-${md}` : `${y}-02-28`; };

function DateRow({ id, label, value, min, max, onChange, invalid }: { id: string; label: string; value: string; min?: string; max?: string; onChange: (v: string) => void; invalid?: boolean }) {
  // One date per full-width row: label left, the native date control right. Never two date controls side by side
  // (iOS WebKit renders a date input at its own intrinsic width, which overlapped its neighbour in the old 2-column grid).
  return (
    <label className={`lgs-date${invalid ? " bad" : ""}`} htmlFor={id}>
      <span>{label}</span>
      <input id={id} className="lgs-date-in" type="date" value={value} min={min} max={max} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined} />
    </label>
  );
}
function Toggle({ id, label, desc, on, onChange }: { id: string; label: string; desc?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" id={id} role="switch" aria-checked={on} className={`lgs-toggle${on ? " on" : ""}`} onClick={() => onChange(!on)}>
      <span className="lgs-toggle-t"><b>{label}</b>{desc && <em>{desc}</em>}</span>
      <span className="lgs-switch" aria-hidden="true"><i /></span>
    </button>
  );
}
function Stepper({ label, value, min, max, fmt, onChange }: { label: string; value: number; min: number; max: number; fmt: (n: number) => string; onChange: (n: number) => void }) {
  return (
    <div className="lgs-row">
      <span className="lgs-rowlab"><b>{label}</b></span>
      <div className="lgs-step" role="group" aria-label={label}>
        <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={`Less: ${label}`}>−</button>
        <output aria-live="polite">{fmt(value)}</output>
        <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`More: ${label}`}>+</button>
      </div>
    </div>
  );
}
function Opts<T extends string>({ id, label, value, options, onChange }: { id: string; label: string; value: T; options: { id: T; title: string; desc?: string; def?: boolean }[]; onChange: (v: T) => void }) {
  return (
    <div className="lgx-f"><span id={id} className="lgs-lab">{label}</span>
      <div className="lgx-opts" role="radiogroup" aria-labelledby={id}>
        {options.map((o) => (
          <button type="button" key={o.id} role="radio" aria-checked={value === o.id} className={`lgx-opt${value === o.id ? " on" : ""}`} onClick={() => onChange(o.id)}>
            <span className="lgx-opt-dot" aria-hidden="true" />
            <span className="lgx-opt-body"><b>{o.title}{o.def && <i> · Default</i>}</b>{o.desc && value === o.id && <em>{o.desc}</em>}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export default function SeasonSetup({ season, seasons, events, today, hasLocked, onClose, actFull, onSaved, onDuplicate, template, wholeLeague }: {
  /** P15-E: "Delete league", next to "Delete season" so the two are told apart */ wholeLeague?: React.ReactNode;
  season?: Season; seasons: Season[]; events: LeagueEvent[]; today: string; hasLocked?: boolean; onClose: () => void;
  actFull: (op: string, b: any) => Promise<any>; onSaved: (id?: string) => void; onDuplicate?: (s: Season) => void; template?: Season | null;
}) {
  // A new season starts from the template (duplicate) or the latest season's setup, with new dates.
  const base: Season | undefined = season || template || [...seasons].sort((a, b) => b.start.localeCompare(a.start))[0];
  const init = () => {
    const rng = season ? { start: season.start, end: season.end } : template ? { start: shiftYear(template.start, 1), end: shiftYear(template.end, 1) } : defaultRange(today);
    const sch: ScheduleConfig = { ...DEFAULT_SCHEDULE, ...(base?.schedule || {}), skip: season ? (season.schedule?.skip || []) : [], customDates: season ? season.schedule?.customDates : [], anchor: season ? season.schedule?.anchor ?? null : null };
    return {
      name: season?.name || seasonDefaultName(rng.start, rng.end), start: rng.start, end: rng.end,
      useSchedule: !season || !!season.schedule || !events.some((e) => e.seasonId === season.id),
      sch, format: base?.format || "net",
      pts: { points: [...(base?.points || DEFAULT_POINTS)], participation: base?.participation ?? 1, tieRule: base?.tieRule === "high" ? "high" : "split", dropWorst: base?.dropWorst ?? 0 } as PointsValue,
      play: { ...DEFAULT_POLICY, ...(base?.play || {}) } as PlayPolicy,
      flightMode: base?.flightMode || "none", bands: (base?.bands?.length ? base.bands : DEFAULT_BANDS).map((b) => ({ name: b.name, max: b.max == null ? "" : String(b.max) })),
      subsCount: base?.subsCount ?? true, hcpBasis: base ? hcpBasisOf(base) : "day", flightBasis: base?.flightBasis === "weekly" ? "weekly" : "fixed",
      mpHole: String(base?.matchPoints?.hole ?? DEFAULT_MATCH_POINTS.hole), mpMatch: String(base?.matchPoints?.match ?? DEFAULT_MATCH_POINTS.match),
      mFormat: base?.matchFormat === "fourball" ? "fourball" : "singles", mAllow: String(base?.matchAllowance ?? defaultAllowance(base?.matchFormat)),
    };
  };
  const [f, setF] = useState(init);
  const [open, setOpen] = useState<Sec | null>(season ? null : "season");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(false); const [addDate, setAddDate] = useState("");
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const setS = (p: Partial<ScheduleConfig>) => setF((x) => ({ ...x, sch: { ...x.sch, ...p } }));
  const setP = (p: Partial<PlayPolicy>) => setF((x) => ({ ...x, play: { ...x.play, ...p } }));

  const datesOk = isDate(f.start) && isDate(f.end) && f.end >= f.start;
  const cfg = useMemo(() => (datesOk ? cleanSchedule(f.sch, { start: f.start, end: f.end }) : { error: "Choose the season dates first" }), [f.sch, f.start, f.end, datesOk]);
  const slots = useMemo(() => ("error" in cfg || !f.useSchedule ? [] : generateSlots({ start: f.start, end: f.end }, cfg)), [cfg, f.start, f.end, f.useSchedule]);
  const live = slots.filter((s) => !s.skipped);
  const mine = season ? events.filter((e) => e.seasonId === season.id) : [];
  const plan = useMemo(() => (season && f.useSchedule && !("error" in cfg) ? planRegeneration(mine, slots, today) : null), [season, f.useSchedule, cfg, slots, today, mine]);
  const weeks = f.useSchedule ? live.length : mine.length || Math.max(1, Math.round(daysBetween(f.start, f.end) / 7));
  const schedChanged = !season || !f.useSchedule ? f.useSchedule : JSON.stringify(cfg) !== JSON.stringify(season.schedule ? cleanSchedule(season.schedule, season) : null) || season.start !== f.start || season.end !== f.end;

  const toggleSkip = (key: string) => setS({ skip: (f.sch.skip || []).includes(key) ? (f.sch.skip || []).filter((k) => k !== key) : [...(f.sch.skip || []), key] });
  const onPick = (p: CoursePick) => setS({ course: { id: p.id, name: p.name, where: p.where, teeName: p.teeName || null, layout: p.layout, holeNums: p.holeNums, pars: p.pars, si: p.si, yards: p.yards, rating: p.rating ?? null, slope: p.slope ?? null, ...(p.teeCategory ? { teeCategory: p.teeCategory } : {}) }, holes: p.holes === 9 ? 9 : 18 });

  const save = async () => {
    setErr("");
    if (!f.name.trim()) { setOpen("season"); setErr("Give the season a name."); return; }
    if (!datesOk) { setOpen("season"); setErr("The season must end on or after its start date."); return; }
    if (f.useSchedule && "error" in cfg) { setOpen("schedule"); setErr(cfg.error); return; }
    setBusy(true);
    const bands: FlightBand[] = f.bands.map((b, i) => ({ name: b.name.trim(), max: f.flightMode === "manual" || (i === f.bands.length - 1 && b.max === "") ? null : b.max === "" ? null : Number(b.max) }));
    const body = { id: season?.id, name: f.name.trim(), start: f.start, end: f.end, format: f.format, points: f.pts.points, participation: f.pts.participation, tieRule: f.pts.tieRule, dropWorst: f.pts.dropWorst,
      flightMode: f.flightMode, bands, subsCount: f.subsCount, hcpBasis: f.hcpBasis, flightBasis: f.flightBasis,
      matchPoints: { hole: Number(f.mpHole), match: Number(f.mpMatch) }, matchFormat: f.mFormat, matchAllowance: Number(f.mAllow), play: f.play,
      ...(f.useSchedule && !("error" in cfg) ? { schedule: cfg } : {}) };
    const r = await actFull("season.save", { season: body });
    if (!r?.ok) { setBusy(false); setErr(r?.error || "Couldn't save the season. Check your connection and try again."); return; }
    const id = season?.id || (r.seasons as Season[]).find((s) => !seasons.some((x) => x.id === s.id))?.id;
    if (f.useSchedule && schedChanged && id && !("error" in cfg)) {
      const a = await actFull("schedule.apply", { seasonId: id, schedule: cfg });
      if (!a?.ok) { setBusy(false); setErr(`Season saved, but the schedule wasn't: ${a?.error || "try again"}`); return; }
    }
    setBusy(false); onSaved(id);
  };

  const fmtLabel = SCORING_FORMATS.find((x) => x.id === f.format)?.label || f.format;
  const playSum = !f.play.makeup && !f.play.advance ? "Only on the scheduled dates" : [f.play.advance && `ahead up to ${f.play.maxAdvanceDays || "any"} days`, f.play.makeup && `makeup within ${f.play.makeupDays || "the season"}${f.play.makeupDays ? " days" : ""}`].filter(Boolean).join(" · ") + (f.play.approval ? " · approval" : "") + (f.play.clubAssist ? " · club suggestions allowed" : "");
  const flightSum = [f.flightMode === "none" ? "No flights" : f.flightMode === "bands" ? `Flights by handicap (${f.bands.map((b) => b.name).join("/")})` : `Manual flights (${f.bands.map((b) => b.name).join("/")})`, f.hcpBasis === "season" ? "season-start index" : "index on the day", f.subsCount ? "subs count" : "subs don't count"].join(" · ");
  const sections: { id: Sec; n: number; title: string; sum: string }[] = [
    { id: "season", n: 1, title: "Season", sum: datesOk ? `${f.name || "Unnamed"} · ${seasonSpan(f.start, f.end)}` : "Choose the dates" },
    { id: "schedule", n: 2, title: "Schedule", sum: !f.useSchedule ? `${mine.length} event${mine.length === 1 ? "" : "s"} added one by one` : "error" in cfg ? cfg.error : `${describeSchedule(cfg)} · ${live.length} event${live.length === 1 ? "" : "s"}` },
    { id: "scoring", n: 3, title: "Scoring", sum: f.format === "match" ? `Match play · ${fmtP(Number(f.mpHole))} per hole + ${fmtP(Number(f.mpMatch))} per match` : `${fmtLabel} · ${f.pts.points.slice(0, 4).map(fmtP).join("-")}${f.pts.points.length > 4 ? "…" : ""}${f.pts.dropWorst ? ` · drop ${f.pts.dropWorst}` : ""}` },
    { id: "play", n: 4, title: "Playing rules", sum: playSum },
    { id: "flights", n: 5, title: "Flights, handicaps & subs", sum: flightSum },
  ];
  const freqs: [Frequency, string][] = [["weekly", "Weekly"], ["biweekly", "Every 2 weeks"], ["monthly", "Monthly"], ["custom", "Custom"]];
  const playModes: { id: PlayMode; title: string; desc: string; def?: boolean }[] = [
    { id: "window", title: f.sch.frequency === "monthly" ? "Any day that month" : f.sch.frequency === "biweekly" ? "Any day in the two weeks" : "Any day that week", desc: f.sch.frequency === "weekly" ? "Monday to Sunday. Golfers play when it suits them." : "Golfers play any day in the period.", def: true },
    { id: "day", title: "On a set day", desc: "Everyone plays the same day." },
    { id: "dayFlex", title: "Set day, flexible with approval", desc: "Other days in the same period count once you approve them." },
  ];

  const body = (id: Sec) => {
    if (id === "season") return (
      <>
        <label className="lgx-f"><span className="lgs-lab">Season name</span><input className="lgx-in" value={f.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} /></label>
        <div className="lgs-dates" role="group" aria-label="Season dates">
          <DateRow id="lgs-start" label="Starts" value={f.start} onChange={(v) => set({ start: v })} invalid={!isDate(f.start)} />
          <DateRow id="lgs-end" label="Ends" value={f.end} min={f.start} onChange={(v) => set({ end: v })} invalid={!isDate(f.end) || f.end < f.start} />
        </div>
        {datesOk ? <p className="lgs-hint">{Math.floor(daysBetween(f.start, f.end) / 7) + 1} weeks · starts on a {WEEKDAYS[weekdayOf(f.start)]}</p>
          : <p className="lgs-warn" role="alert">{isDate(f.start) && isDate(f.end) ? "The season ends before it starts." : "Choose both dates."}</p>}
      </>
    );
    if (id === "schedule") return (
      <>
        {(!season || !season.schedule) && ( /* LGSCHED9: new seasons may also add events one by one */
          <Toggle id="lgs-use" label="Generate the schedule" desc={season && mine.length ? "Events you added by hand and weeks already played are kept." : "Off: add each event yourself."} on={f.useSchedule} onChange={(v) => set({ useSchedule: v })} />
        )}
        {f.useSchedule && (<>
          <div className="lgx-f"><span className="lgs-lab" id="lgs-freq">How often</span>
            <div className="lgx-seg lgs-seg4" role="radiogroup" aria-labelledby="lgs-freq">
              {freqs.map(([k, lab]) => <button type="button" key={k} role="radio" aria-checked={f.sch.frequency === k} className={f.sch.frequency === k ? "on" : ""} onClick={() => setS({ frequency: k, ...(k === "monthly" && !f.sch.monthly ? { monthly: { kind: "nth", nth: 1, weekday: f.sch.weekday } } : {}) })}>{lab}</button>)}
            </div>
          </div>
          {f.sch.frequency !== "custom" && <Opts id="lgs-pm" label="When golfers play" value={f.sch.playMode} options={playModes} onChange={(v) => setS({ playMode: v })} />}
          {f.sch.frequency !== "custom" && f.sch.frequency !== "monthly" && f.sch.playMode !== "window" && (
            <div className="lgx-f"><span className="lgs-lab" id="lgs-wd">Day</span>
              <div className="lgs-days" role="radiogroup" aria-labelledby="lgs-wd">
                {[1, 2, 3, 4, 5, 6, 0].map((d) => <button type="button" key={d} role="radio" aria-checked={f.sch.weekday === d} aria-label={WEEKDAYS[d]} className={f.sch.weekday === d ? "on" : ""} onClick={() => setS({ weekday: d })}>{WD_SHORT[d]}</button>)}
              </div>
            </div>
          )}
          {f.sch.frequency === "biweekly" && datesOk && (
            <DateRow id="lgs-anchor" label="First playing week" value={f.sch.anchor || f.start} min={f.start} max={f.end} onChange={(v) => setS({ anchor: v })} />
          )}
          {f.sch.frequency === "monthly" && f.sch.playMode !== "window" && (() => {
            const m = f.sch.monthly || { kind: "day", day: 1 };
            return (
              <div className="lgx-f"><span className="lgs-lab">Day of the month</span>
                <div className="lgs-month">
                  <select className="lgx-in sm" aria-label="Which week" value={m.kind === "day" ? "day" : String(m.nth)} onChange={(e) => { const v = e.target.value; setS({ monthly: v === "day" ? { kind: "day", day: 1 } : { kind: "nth", nth: Number(v) as 1, weekday: m.kind === "nth" ? m.weekday : f.sch.weekday } }); }}>
                    <option value="1">First</option><option value="2">Second</option><option value="3">Third</option><option value="4">Fourth</option><option value="-1">Last</option><option value="day">Date</option>
                  </select>
                  {m.kind === "nth"
                    ? <select className="lgx-in sm" aria-label="Weekday" value={m.weekday} onChange={(e) => setS({ monthly: { ...m, weekday: Number(e.target.value) } })}>{[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{WEEKDAYS[d]}</option>)}</select>
                    : <select className="lgx-in sm" aria-label="Date of the month" value={m.day} onChange={(e) => setS({ monthly: { kind: "day", day: Number(e.target.value) } })}>{Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}{d > 28 ? " (or month end)" : ""}</option>)}</select>}
                </div>
              </div>
            );
          })()}
          {f.sch.frequency === "custom" && (
            <div className="lgx-f"><span className="lgs-lab">Dates</span>
              <div className="lgs-addrow">
                <input className="lgs-date-in boxed" type="date" aria-label="Add a date" value={addDate} min={f.start} max={f.end} onChange={(e) => setAddDate(e.target.value)} />
                <button type="button" className="lgx-btn sm" disabled={!isDate(addDate) || addDate < f.start || addDate > f.end} onClick={() => { setS({ customDates: [...new Set([...(f.sch.customDates || []), addDate])].sort() }); setAddDate(""); }}><Plus size={15} /> Add</button>
              </div>
              <div className="lgs-chips">{(f.sch.customDates || []).map((d) => <span key={d} className="lgs-chip static">{fmtD(d)}<button type="button" className="lgs-x sm" aria-label={`Remove ${fmtD(d)}`} onClick={() => setS({ customDates: (f.sch.customDates || []).filter((x) => x !== d) })}><X size={14} /></button></span>)}</div>
            </div>
          )}
          {f.sch.playMode === "window" && f.sch.frequency !== "custom" && slots.some((s) => s.partial) && (
            <Toggle id="lgs-partial" label="Include short first and last periods" desc="When the season starts or ends mid-period." on={f.sch.partial !== "skip"} onChange={(v) => setS({ partial: v ? "include" : "skip" })} />
          )}
          <div className="lgx-f"><span className="lgs-lab">Default course and tees</span>
            <button type="button" className="lgx-pick" onClick={() => setPicker(true)}>
              <MapPin size={16} />
              <span>{f.sch.course ? <>{f.sch.course.name}<em>{[f.sch.course.teeName && `${f.sch.course.teeName} tees${f.sch.course.teeCategory ? ` (${catLabel(f.sch.course.teeCategory)} card)` : ""}`, `${f.sch.holes || 18} holes`].filter(Boolean).join(" · ")}</em></> : <>Choose course<em>{f.sch.holes || 18} holes · each event can differ</em></>}</span>
              <ChevronRight size={16} />
            </button>
          </div>
          {!("error" in cfg) ? (
            <div className="lgs-prev" aria-label="Schedule preview">
              <div className="lgs-prev-h"><CalendarDays size={15} /> <b>{live.length} event{live.length === 1 ? "" : "s"}</b>{slots.length > live.length && <span> · {slots.length - live.length} skipped</span>}</div>
              {plan && (plan.keep.length + plan.remove.length + plan.update.length + plan.create.length > 0) && (
                <p className="lgs-hint">{[plan.create.length && `${plan.create.length} new`, plan.update.length && `${plan.update.length} moved`, plan.remove.length && `${plan.remove.length} removed`, plan.keep.length && `${plan.keep.length} kept as they are (played, past or edited)`].filter(Boolean).join(" · ") || "No changes"}</p>
              )}
              <ul className="lgs-slots">
                {slots.map((s) => {
                  const kept = plan?.keep.find((k) => mine.find((e) => e.id === k.id)?.seriesKey === s.key);
                  return (
                    <li key={s.key} className={`lgs-slot${s.skipped ? " skip" : ""}`}>
                      <span className="lgs-slot-l"><b>{s.label}</b><em>{span(s.windowStart, s.windowEnd)}{s.windowStart !== s.windowEnd && s.date !== s.windowStart ? ` · ${WD_SHORT[weekdayOf(s.date)]} ${fmtShort(s.date)}` : ""}{s.partial ? " · short" : ""}{kept ? " · kept" : ""}</em></span>
                      {!kept && <button type="button" className="lgs-skip" aria-pressed={s.skipped} onClick={() => toggleSkip(s.key)} aria-label={`${s.skipped ? "Restore" : "Skip"} ${s.label}, ${span(s.windowStart, s.windowEnd)}`}>{s.skipped ? "Restore" : "Skip"}</button>}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : <p className="lgs-warn" role="alert">{cfg.error}</p>}
        </>)}
      </>
    );
    if (id === "scoring") return (
      <>
        <Opts id="lgs-fmt" label="Season default game" value={f.format as any} onChange={(v) => set({ format: v })} options={SCORING_FORMATS.map((x) => ({ id: x.id, title: x.label, desc: x.help, def: x.id === "net" }))} />
        <p className="lgs-hint">Any event can use a different game or count as a special event. Set that on the event.</p>
        {f.format === "match" ? (
          <div className="lgs-grid2">
            <label className="lgx-f"><span className="lgs-lab">Points per hole won</span><input className="lgx-in sm" type="number" min={0} max={10} step="0.5" value={f.mpHole} onChange={(e) => set({ mpHole: e.target.value })} /></label>
            <label className="lgx-f"><span className="lgs-lab">Points for winning the match</span><input className="lgx-in sm" type="number" min={0} max={20} step="0.5" value={f.mpMatch} onChange={(e) => set({ mpMatch: e.target.value })} /></label>
            <label className="lgx-f"><span className="lgs-lab">Matches</span><select className="lgx-in sm" value={f.mFormat} onChange={(e) => set({ mFormat: e.target.value, mAllow: String(defaultAllowance(e.target.value as any)) })}><option value="singles">Singles</option><option value="fourball">Better ball</option></select></label>
            <label className="lgx-f"><span className="lgs-lab">Handicap allowance</span><select className="lgx-in sm" value={f.mAllow} onChange={(e) => set({ mAllow: e.target.value })}>{MATCH_ALLOWANCES.map((a) => <option key={a} value={String(a)}>{a}%</option>)}</select></label>
          </div>
        ) : <PointsEditor value={f.pts} onChange={(v) => set({ pts: v })} weeks={weeks} />}
      </>
    );
    if (id === "play") return (
      <>
        <Toggle id="lgs-adv" label="Playing ahead" desc="A golfer who'll miss an event plays it earlier." on={f.play.advance} onChange={(v) => setP({ advance: v })} />
        {f.play.advance && <Stepper label="How far ahead" value={f.play.maxAdvanceDays} min={0} max={60} fmt={(n) => (n ? `${n} day${n === 1 ? "" : "s"}` : "Any time")} onChange={(n) => setP({ maxAdvanceDays: n })} />}
        {f.play.advance && <Toggle id="lgs-wh" label="Hide early results until the event opens" on={f.play.withholdAdvance} onChange={(v) => setP({ withholdAdvance: v })} />}
        <Toggle id="lgs-mk" label="Makeup rounds" desc="A golfer who missed an event plays it later." on={f.play.makeup} onChange={(v) => setP({ makeup: v })} />
        {f.play.makeup && <Stepper label="Makeup deadline" value={f.play.makeupDays} min={0} max={60} fmt={(n) => (n ? `${n} day${n === 1 ? "" : "s"} after` : "Season end")} onChange={(n) => setP({ makeupDays: n })} />}
        {(f.play.advance || f.play.makeup) && <Toggle id="lgs-ap" label="Commissioner approves each one" on={f.play.approval} onChange={(v) => setP({ approval: v })} />}
        <Toggle id="lgs-ca" label="Allow club suggestions" desc="Off: league rounds show distances only, and a card from a round that had club suggestions waits for your decision." on={!!f.play.clubAssist} onChange={(v) => setP({ clubAssist: v })} />
        <p className="lgs-hint">An off-date round counts only for the event the golfer names, with that event's course, tees, game and points. One round counts once; the first card filed for an event stands. You can also allow one golfer other dates from the event.</p>
      </>
    );
    return (
      <>
        <div className="lgx-f"><span className="lgs-lab" id="lgs-flm">Flights</span>
          <div className="lgx-seg" role="radiogroup" aria-labelledby="lgs-flm">
            {([["none", "None"], ["bands", "By handicap"], ["manual", "Manual"]] as const).map(([k, lab]) => <button type="button" key={k} role="radio" aria-checked={f.flightMode === k} className={f.flightMode === k ? "on" : ""} onClick={() => set({ flightMode: k })}>{lab}</button>)}
          </div>
        </div>
        {f.flightMode !== "none" && (
          <div className="lgx-bands">
            {f.bands.map((b, i) => (
              <div className="lgx-band" key={i}>
                <input className="lgx-in sm" aria-label={`Flight ${i + 1} name`} value={b.name} maxLength={12} onChange={(e) => set({ bands: f.bands.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                {f.flightMode === "bands" && (i < f.bands.length - 1
                  ? <label className="lgx-band-max"><span>up to index</span><input className="lgx-in sm" aria-label={`Flight ${b.name} maximum index`} inputMode="decimal" value={b.max} onChange={(e) => set({ bands: f.bands.map((x, j) => (j === i ? { ...x, max: e.target.value } : x)) })} /></label>
                  : <span className="lgx-band-max">everyone above</span>)}
                {f.bands.length > 1 && <button type="button" className="lgs-x sm" aria-label={`Remove flight ${b.name}`} onClick={() => set({ bands: f.bands.filter((_, j) => j !== i) })}><X size={16} /></button>}
              </div>
            ))}
            {f.bands.length < 8 && <button type="button" className="lgx-link" onClick={() => set({ bands: [...f.bands, { name: String.fromCharCode(65 + f.bands.length), max: "" }] })}><Plus size={14} /> Add flight</button>}
          </div>
        )}
        <Opts id="lgs-hb" label="Handicap used each week" value={f.hcpBasis as any} onChange={(v) => set({ hcpBasis: v })} options={[
          { id: "day", title: "Index on the day of play", def: true }, { id: "season", title: "Locked at season start", desc: "Each golfer plays the season off the index of their first event." }]} />
        {f.flightMode === "bands" && <Opts id="lgs-fb" label="Flight changes" value={f.flightBasis as any} onChange={(v) => set({ flightBasis: v })} options={[
          { id: "fixed", title: "Fixed for the season", def: true }, { id: "weekly", title: "Re-flight each week" }]} />}
        {season && hasLocked && season.flightMode === "bands" && flightBasisOf(season) === "fixed" && f.flightMode === "bands" && f.flightBasis === "fixed" && (
          <button type="button" className="lgx-link" onClick={async () => { if (!(await askConfirm("Events already played keep their flights.", { title: "Re-flight everyone from their current handicap?", confirmLabel: "Re-flight everyone" }))) return; const r = await actFull("season.reflight", { seasonId: season.id }); if (!r?.ok) setErr(r?.error || "Try again"); else onSaved(season.id); }}><RefreshCw size={14} /> Re-flight everyone now</button>
        )}
        <Toggle id="lgs-subs" label="Substitutes earn points for the member" on={f.subsCount} onChange={(v) => set({ subsCount: v })} />
      </>
    );
  };

  const primary = season ? (schedChanged && f.useSchedule ? "Save and update schedule" : "Save changes") : f.useSchedule ? `Create · ${live.length} event${live.length === 1 ? "" : "s"}` : "Create season";
  return (
    <>
      <LgSheet title={season ? "Edit season" : template ? "Duplicate season" : "New season"} sub={season ? undefined : "Strong defaults are set. Change only what's different."} onClose={onClose} wide
        foot={<>{err && <p className="err lgs-err" role="alert">{err}</p>}<div className="cp-foot"><button type="button" className="ag-cancel" onClick={onClose}>Cancel</button><button type="button" className="ag-done" disabled={busy || !datesOk} onClick={save}>{busy ? "Saving…" : primary}</button></div></>}>
        <div className="lgs-secs">
          {sections.map((s) => (
            <section key={s.id} className={`lgs-sec${open === s.id ? " open" : ""}`} aria-labelledby={`lgs-sec-${s.id}`}>
              <button type="button" id={`lgs-sec-${s.id}`} className="lgs-sec-h" aria-expanded={open === s.id} aria-controls={`lgs-secb-${s.id}`} onClick={() => setOpen(open === s.id ? null : s.id)}>
                <span className="lgs-n" aria-hidden="true">{s.n}</span>
                <span className="lgs-sec-t"><b>{s.title}</b>{open !== s.id && <em>{s.sum}</em>}</span>
                <ChevronDown size={18} className="lgs-chev" aria-hidden="true" />
              </button>
              {open === s.id && <div className="lgs-sec-b" id={`lgs-secb-${s.id}`}>{body(s.id)}</div>}
            </section>
          ))}
        </div>
        {season && (
          <div className="lgs-more">
            {onDuplicate && <button type="button" className="lgx-link" onClick={() => onDuplicate(season)}><Copy size={14} /> Duplicate for next season</button>}
            <button type="button" className="lgx-link danger" onClick={async () => { const w = mine.length; if (!(await askConfirm(`Deletes this season${w ? ` with its ${w} week${w === 1 ? "" : "s"}, cards and standings` : ""}. The league and its golfers stay. This can't be undone.`, { danger: true, title: `Delete ${season.name}?`, confirmLabel: "Delete" }))) return; const r = await actFull("season.delete", { seasonId: season.id }); if (!r?.ok) setErr(r?.error || "Try again"); else onSaved(); }}><Trash2 size={14} /> Delete season</button>
            {wholeLeague}
          </div>
        )}
      </LgSheet>
      <CoursePicker open={picker} onClose={() => setPicker(false)} onPick={onPick} defaultHoles={f.sch.holes === 9 ? 9 : 18} initialQuery={f.sch.course?.name || ""} />
    </>
  );
}
