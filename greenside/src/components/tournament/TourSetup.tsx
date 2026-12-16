// Tournament setup — progressive disclosure. A simple one-day event is THREE decisions (name, date + first tee,
// course + tee through the shared CoursePicker); scoring defaults to net stroke play at full handicap with card-off
// tie-breaks, foursomes 10 minutes apart, registration open until the first tee. Everything else sits under
// "More options". The same form edits a draft/registration event; once play starts the rules are locked.
import { useState } from "react";
import { MapPin, ChevronDown, Plus, Trash2, Flag, Users, Scale } from "lucide-react";
import CoursePicker, { type CoursePick } from "../CoursePicker";
import { DEFAULT_CONFIG, publishProblems, cleanConfig, type TourConfig, type FlightBand } from "../../lib/tournament";
import { Seg } from "./TourPrimitives";

const toLocal = (ms: number | null) => { if (!ms) return ""; const d = new Date(ms); const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const fromLocal = (s: string) => { if (!s) return null; const t = new Date(s).getTime(); return Number.isFinite(t) ? t : null; };
function defaultStart(): number { const d = new Date(Date.now() + 7 * 86400000); d.setHours(8, 0, 0, 0); return d.getTime(); }

export function pickToCourse(p: CoursePick): TourConfig["course"] {
  return { id: p.id, name: p.name, where: p.where, teeName: p.teeName || null, layout: p.layout, holeNums: p.holeNums, pars: p.pars, si: p.si, yards: p.yards, rating: p.rating ?? null, slope: p.slope ?? null };
}

export default function TourSetup({ initial, locked, submitLabel, draftLabel, onSubmit, onCancel }: {
  initial?: TourConfig; locked?: boolean; submitLabel: string; draftLabel?: string;
  onSubmit: (cfg: TourConfig, publish: boolean) => Promise<string | null>; onCancel: () => void;
}) {
  const [c, setC] = useState<TourConfig>(() => initial ? { ...initial } : { ...DEFAULT_CONFIG, startsAt: defaultStart(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone || null });
  const [picker, setPicker] = useState(false);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string[]>([]);
  const set = (p: Partial<TourConfig>) => setC((x) => ({ ...x, ...p }));
  const problems = publishProblems(c);
  const course = c.course;
  const flightsOn = c.flights.length > 0;

  const go = async (publish: boolean) => {
    const cfg = cleanConfig(c, DEFAULT_CONFIG);
    if (publish && problems.length) { setErr(problems); return; }
    if (!cfg.name) { setErr(["Name the tournament"]); return; }
    setBusy(true); setErr([]);
    const e = await onSubmit(cfg, publish);
    setBusy(false);
    if (e) setErr([e]);
  };
  const setBand = (i: number, p: Partial<FlightBand>) => set({ flights: c.flights.map((f, k) => (k === i ? { ...f, ...p } : f)) });

  return (
    <div className="tn-setup">
      <div className="tn-step">
        <label className="tn-field"><span>Tournament name</span>
          <input value={c.name} onChange={(e) => set({ name: e.target.value })} placeholder="Club Championship" maxLength={80} autoComplete="off" />
        </label>
        <label className="tn-field"><span>Date and first tee time</span>
          <input type="datetime-local" value={toLocal(c.startsAt)} onChange={(e) => set({ startsAt: fromLocal(e.target.value) })} />
        </label>
        <div className="tn-field"><span id="tn-course-l">Course and tee</span>
          <button type="button" className={"tn-course" + (course ? " set" : "")} aria-describedby="tn-course-l" disabled={locked} onClick={() => setPicker(true)}>
            <MapPin size={18} />
            {course ? (
              <span><b>{course.name}</b><small>{[course.teeName ? `${course.teeName} tees` : null, `${course.holeNums.length} holes`, course.pars?.every((x) => x != null) ? `Par ${course.pars!.reduce((a, b) => a + (b || 0), 0)}` : null, course.rating && course.slope ? `${course.rating} / ${course.slope}` : null].filter(Boolean).join(" · ")}</small></span>
            ) : <span><b>Choose course</b><small>Search, favorites or nearby</small></span>}
            <ChevronDown size={16} className="tn-course-chev" />
          </button>
        </div>
        <div className="tn-field"><span>Scoring</span>
          <Seg label="Scoring" value={c.format} onChange={(f) => !locked && set({ format: f })} options={[{ id: "net", label: "Net" }, { id: "gross", label: "Gross" }, { id: "both", label: "Gross + Net", hint: "two boards" }]} />
          <small className="tn-help">{c.format === "gross" ? "Lowest total strokes wins." : c.format === "both" ? "One scorecard, two leaderboards — gross and net." : `Net stroke play at ${c.allowance}% of course handicap.`} Individual stroke play; card-off breaks ties.</small>
        </div>
      </div>

      <button type="button" className="tn-more" aria-expanded={more} onClick={() => setMore(!more)}>
        <ChevronDown size={16} className={more ? "up" : ""} /> More options <small>handicaps, registration, groups, flights</small>
      </button>
      {more && (
        <div className="tn-step tn-adv">
          <fieldset className="tn-group" disabled={locked}><legend><Scale size={15} /> Handicaps</legend>
            <div className="tn-row2">
              <label className="tn-field"><span>Allowance</span><select value={c.allowance} onChange={(e) => set({ allowance: Number(e.target.value) })}>{[100, 95, 90, 85, 80, 75].map((n) => <option key={n} value={n}>{n}%</option>)}</select></label>
              <label className="tn-field"><span>Max handicap</span><input type="number" inputMode="numeric" min={0} max={54} value={c.maxHcp} onChange={(e) => set({ maxHcp: Number(e.target.value) })} /></label>
            </div>
            <small className="tn-help">Course handicap uses the tee's rating and slope when the course has them; otherwise the index. Handicaps lock when play starts.</small>
            <div className="tn-field"><span>Ties</span>
              <Seg small label="Ties" value={c.tieBreak} onChange={(t) => set({ tieBreak: t })} options={[{ id: "cardoff", label: "Card-off", hint: "last 9 / 6 / 3 / 1" }, { id: "shared", label: "Shared" }]} />
            </div>
            <div className="tn-field"><span>Flights</span>
              <Seg small label="Flights" value={flightsOn ? "on" : "off"} onChange={(v) => set({ flights: v === "on" ? [{ name: "Championship", max: 9 }, { name: "First", max: 18 }, { name: "Second", max: null }] : [] })} options={[{ id: "off", label: "One field" }, { id: "on", label: "By handicap" }]} />
              {flightsOn && (
                <div className="tn-bands">
                  {c.flights.map((f, i) => (
                    <div key={i} className="tn-band">
                      <input aria-label={`Flight ${i + 1} name`} value={f.name} onChange={(e) => setBand(i, { name: e.target.value })} />
                      {i < c.flights.length - 1
                        ? <label><span>up to</span><input aria-label={`${f.name} maximum playing handicap`} type="number" inputMode="numeric" value={f.max ?? ""} onChange={(e) => setBand(i, { max: e.target.value === "" ? null : Number(e.target.value) })} /></label>
                        : <span className="tn-band-rest">everyone else</span>}
                      {c.flights.length > 2 && <button type="button" className="tn-icon" aria-label={`Remove ${f.name}`} onClick={() => set({ flights: c.flights.filter((_, k) => k !== i) })}><Trash2 size={15} /></button>}
                    </div>
                  ))}
                  {c.flights.length < 5 && <button type="button" className="tn-link" onClick={() => set({ flights: [...c.flights.slice(0, -1), { name: `Flight ${c.flights.length}`, max: (c.flights[c.flights.length - 2]?.max ?? 9) + 9 }, c.flights[c.flights.length - 1]] })}><Plus size={14} /> Add flight</button>}
                </div>
              )}
            </div>
          </fieldset>
          <fieldset className="tn-group"><legend><Users size={15} /> Registration</legend>
            <div className="tn-row2">
              <label className="tn-field"><span>Field limit</span><input type="number" inputMode="numeric" min={2} max={200} placeholder="No limit" value={c.capacity ?? ""} onChange={(e) => set({ capacity: e.target.value === "" ? null : Number(e.target.value) })} /></label>
              <label className="tn-field"><span>Entries close</span><input type="datetime-local" value={toLocal(c.regClosesAt)} onChange={(e) => set({ regClosesAt: fromLocal(e.target.value) })} /></label>
            </div>
            <label className="tn-check"><input type="checkbox" checked={c.waitlist} onChange={(e) => set({ waitlist: e.target.checked })} /> Waitlist when the field is full</label>
            <label className="tn-check"><input type="checkbox" checked={c.guests} onChange={(e) => set({ guests: e.target.checked })} /> Golfers without a GS2 account can register as guests</label>
            <small className="tn-help">Closes at the first tee unless you set a time.</small>
          </fieldset>
          <fieldset className="tn-group"><legend><Flag size={15} /> Groups and tee times</legend>
            <div className="tn-row2">
              <label className="tn-field"><span>Group size</span><select value={c.groupSize} onChange={(e) => set({ groupSize: Number(e.target.value) })}>{[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
              <label className="tn-field"><span>Minutes apart</span><select value={c.teeInterval} onChange={(e) => set({ teeInterval: Number(e.target.value) })}>{[7, 8, 9, 10, 12, 15].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
            </div>
          </fieldset>
        </div>
      )}

      {err.length > 0 && <div className="tn-err" role="alert">{err.map((e) => <div key={e}>{e}</div>)}</div>}
      <div className="tn-setup-acts">
        <button className="tn-btn ghost" onClick={onCancel} disabled={busy}>Cancel</button>
        {draftLabel && <button className="tn-btn ghost" onClick={() => go(false)} disabled={busy}>{draftLabel}</button>}
        <button className="tn-btn primary" onClick={() => go(true)} disabled={busy}>{busy ? "Saving…" : submitLabel}</button>
      </div>
      <CoursePicker open={picker} onClose={() => setPicker(false)} onPick={(p) => { set({ course: pickToCourse(p) }); setPicker(false); }} defaultHoles={course?.holeNums.length || 18} initialQuery={course?.name || ""} />
    </div>
  );
}
