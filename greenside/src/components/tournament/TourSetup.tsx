// Tournament setup — progressive disclosure. A simple one-day event is THREE decisions (name, date + first tee,
// course + tee through the shared CoursePicker); scoring defaults to net stroke play at full handicap with card-off
// tie-breaks, foursomes 10 minutes apart, registration open until the first tee. Everything else sits under
// "More options". The same form edits a draft/registration event; once play starts the rules are locked.
import { useState, type ReactNode } from "react";
import { MapPin, ChevronDown, Plus, Trash2, Flag, Users, Scale, CalendarDays, UserCheck, Coins, LayoutTemplate } from "lucide-react";
import CoursePicker, { type CoursePick } from "../CoursePicker";
import { DEFAULT_CONFIG, publishProblems, cleanConfig, cutText, type TourConfig, type FlightBand, type CutRule } from "../../lib/tournament";
import { Seg } from "./TourPrimitives";
import { TEMPLATES, applyTemplate, startSummary, START_LABEL, type StartType } from "../../lib/tourFormats";
import { SEED_LABEL, DEFAULT_MATCH, MAX_BRACKET, recommendedMatchAllowance, type SeedMode } from "../../lib/tourMatch";          // WS-T5
import { TEAM_LABEL, TEAM_RULE_TEXT, recommendedAllowance, cleanTeam, type TeamKind } from "../../lib/tourTeams"; // WS-T5
import { ORGANIZED_STROKE_DEFAULT } from "../../lib/whs"; // WHS8
import { ShieldCheck, PencilRuler, Lock } from "lucide-react"; // WHS8

// WHS8 — says whether an allowance is the WHS Appendix C recommendation, a committee's change to it, or a GS2 format
// that Appendix C does not cover; and that it locks when scoring begins.
function AllowanceTag({ whs, pct, rec, locked }: { whs: boolean; pct: number[]; rec: number[]; locked?: boolean }) {
  const same = pct.join() === rec.join();
  const kind = !whs ? "custom" : same ? "whs" : "changed";
  return (
    <span className="whs8-tags">
      <span className={"whs8-tag " + kind} data-allowance={kind}>
        {kind === "whs" ? <><ShieldCheck size={13} aria-hidden="true" /> WHS recommended</> : kind === "changed" ? <><PencilRuler size={13} aria-hidden="true" /> Custom allowance · WHS {rec.map((x) => `${x}%`).join(" / ")}</> : <><PencilRuler size={13} aria-hidden="true" /> GS2 custom format · not in WHS Appendix C</>}
      </span>
      {locked && <span className="whs8-tag locked"><Lock size={12} aria-hidden="true" /> Locked once scoring began</span>}
    </span>
  );
}

const toLocal = (ms: number | null) => { if (!ms) return ""; const d = new Date(ms); const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const fromLocal = (s: string) => { if (!s) return null; const t = new Date(s).getTime(); return Number.isFinite(t) ? t : null; };
function defaultStart(): number { const d = new Date(Date.now() + 7 * 86400000); d.setHours(8, 0, 0, 0); return d.getTime(); }

export function pickToCourse(p: CoursePick): TourConfig["course"] {
  return { id: p.id, name: p.name, where: p.where, teeName: p.teeName || null, layout: p.layout, holeNums: p.holeNums, pars: p.pars, si: p.si, yards: p.yards, rating: p.rating ?? null, slope: p.slope ?? null };
}

export default function TourSetup({ initial, locked, submitLabel, draftLabel, onSubmit, onCancel, templates, extraStart }: {
  initial?: TourConfig; locked?: boolean; submitLabel: string; draftLabel?: string; templates?: boolean; extraStart?: ReactNode;
  onSubmit: (cfg: TourConfig, publish: boolean) => Promise<string | null>; onCancel: () => void;
}) {
  const [c, setC] = useState<TourConfig>(() => initial ? { ...initial } : { ...DEFAULT_CONFIG, startsAt: defaultStart(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone || null });
  const [picker, setPicker] = useState<false | number>(false); // 1 = round 1 course, n = round n course
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string[]>([]);
  const set = (p: Partial<TourConfig>) => setC((x) => ({ ...x, ...p }));
  const problems = publishProblems(c);
  const course = c.course;
  const flightsOn = c.flights.length > 0;
  const [tpl, setTpl] = useState<string | null>(null);
  const idxStr = (n: number | null) => (n == null ? "" : n < 0 ? `+${-n}` : String(n));
  const idxNum = (s: string) => { const t = s.trim(); if (!t) return null; const n = Number(t.replace(/^\+/, "")); return Number.isFinite(n) ? (t.startsWith("+") ? -n : n) : null; };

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
      {templates && (
        <div className="tn-tpl" role="group" aria-label="Start from">
          <span className="tn-tpl-l"><LayoutTemplate size={15} /> Start from</span>
          <div className="tn-tpl-row">
            {TEMPLATES.map((t) => (
              <button key={t.id} type="button" className={"tn-tpl-chip" + (tpl === t.id ? " on" : "")} aria-pressed={tpl === t.id} onClick={() => { setTpl(t.id); setC((x) => cleanConfig(applyTemplate(x, t.id), x)); }}>
                <b>{t.name}</b><small>{t.blurb}</small>
              </button>
            ))}
            {extraStart}
          </div>
        </div>
      )}
      <div className="tn-step">
        <label className="tn-field"><span>Tournament name</span>
          <input value={c.name} onChange={(e) => set({ name: e.target.value })} placeholder="Club Championship" maxLength={80} autoComplete="off" />
        </label>
        <label className="tn-field"><span>Date and first tee time</span>
          <input type="datetime-local" value={toLocal(c.startsAt)} onChange={(e) => set({ startsAt: fromLocal(e.target.value) })} />
        </label>
        <div className="tn-field"><span id="tn-course-l">Course and tee</span>
          <button type="button" className={"tn-course" + (course ? " set" : "")} aria-describedby="tn-course-l" disabled={locked} onClick={() => setPicker(1)}>
            <MapPin size={18} />
            {course ? (
              <span><b>{course.name}</b><small>{[course.teeName ? `${course.teeName} tees` : null, `${course.holeNums.length} holes`, course.pars?.every((x) => x != null) ? `Par ${course.pars!.reduce((a, b) => a + (b || 0), 0)}` : null, course.rating && course.slope ? `${course.rating} / ${course.slope}` : null].filter(Boolean).join(" · ")}</small></span>
            ) : <span><b>Choose course</b><small>Search, favorites or nearby</small></span>}
            <ChevronDown size={16} className="tn-course-chev" />
          </button>
        </div>
        {/* WS-T5 — event format: individual stroke play, match play knockout or a team format */}
        <div className="tn-field"><span>Format</span>
          <Seg label="Format" value={(c.match ? "match" : c.team ? "team" : "stroke") as "stroke" | "match" | "team"} onChange={(f) => !locked && setC((x) => cleanConfig(f === "match" ? { match: { ...DEFAULT_MATCH }, team: null } : f === "team" ? { team: { kind: "fourball" }, match: null } : { match: null, team: null, ...(x.match || x.team ? { allowance: ORGANIZED_STROKE_DEFAULT } : {}) }, x))} /* WHS8: back to individual stroke play starts at the organized default (before the start only) */
            options={[{ id: "stroke", label: "Stroke play" }, { id: "match", label: "Match play", hint: "knockout" }, { id: "team", label: "Team" }]} />
        </div>
        {c.match ? (
          <div className="tn-field"><span>Handicaps and seeding</span>
            {/* T6 — singles or better-ball pairs (four-ball match play); each starts at its WHS recommended allowance */}
            <Seg label="Match format" value={c.match.kind === "fourball" || c.match.kind === "foursomes" ? c.match.kind : "singles"} onChange={(k) => !locked && set({ match: { ...c.match!, kind: k, allowance: recommendedMatchAllowance(k) } })} options={[{ id: "singles", label: "Singles" }, { id: "fourball", label: "Better ball" }, { id: "foursomes", label: "Foursomes", hint: "alternate shot" }]} /> {/* TOUR7: foursomes */}
            <Seg label="Match handicaps" value={c.match.method === "gross" ? "gross" : "net"} onChange={(m) => !locked && set({ match: { ...c.match!, method: m === "gross" ? "gross" : "low" } })} options={[{ id: "net", label: "Net", hint: c.match.kind === "foursomes" ? `${c.match.allowance}% of combined` : `${c.match.allowance}% of the difference` }, { id: "gross", label: "Gross" }]} />
            <select aria-label="Seeding" disabled={locked} value={c.match.seeding} onChange={(e) => set({ match: { ...c.match!, seeding: e.target.value as SeedMode } })}>{(Object.keys(SEED_LABEL) as SeedMode[]).map((m) => <option key={m} value={m}>{SEED_LABEL[m]}</option>)}</select>
            <small className="tn-help">{c.match.kind === "fourball" ? `Pairs knockout, up to ${MAX_BRACKET} pairs: each pair's better net score wins the hole. You form the pairs before seeding.` : c.match.kind === "foursomes" ? `Pairs knockout, up to ${MAX_BRACKET} pairs: partners play one ball by alternate shots; either partner records the pair's score. Strokes: ${c.match.allowance}% of each pair's combined course handicap, the difference to the higher pair. You form the pairs before seeding.` : `Singles knockout, up to ${MAX_BRACKET} golfers.`} Each bracket round is a tournament round; byes go to the top seeds. Matches are decided hole by hole from the golfers' cards; a halved match goes to extra holes. {c.match.allowance === recommendedMatchAllowance(c.match.kind) ? `${c.match.allowance}% is the WHS recommendation.` : `WHS recommends ${recommendedMatchAllowance(c.match.kind)}%.`}</small>
            {c.match.method !== "gross" && <AllowanceTag whs pct={[c.match.allowance]} rec={[recommendedMatchAllowance(c.match.kind)]} locked={locked} />}
          </div>
        ) : c.team ? (
          <div className="tn-field"><span>Team format</span>
            <Seg label="Team format" value={c.team.kind} onChange={(k: TeamKind) => !locked && set({ team: cleanTeam({ kind: k, size: c.team!.size })! })} options={(Object.keys(TEAM_LABEL) as TeamKind[]).map((k) => ({ id: k, label: k === "fourball" ? "Better ball" : k === "aggregate" ? "Aggregate" : "Scramble" }))} />
            {c.team.kind === "scramble" && <Seg small label="Team size" value={String(c.team.size) as "2" | "4"} onChange={(n) => !locked && set({ team: cleanTeam({ kind: "scramble", size: Number(n) })! })} options={[{ id: "2", label: "Twosomes" }, { id: "4", label: "Foursomes" }]} />}
            <div className="tn-allow" role="group" aria-label="Handicap allowance">
              {c.team.allowance.map((a, i) => (
                <label key={i}><span>{c.team!.kind === "scramble" ? ["Lowest", "2nd", "3rd", "Highest"][c.team!.allowance.length === 2 && i === 1 ? 3 : i] : "Each player"}</span>
                  <input type="number" inputMode="numeric" min={0} max={100} disabled={locked} aria-label={`Allowance ${i + 1} percent`} value={a} onChange={(e) => set({ team: { ...c.team!, allowance: c.team!.allowance.map((x, k) => (k === i ? Math.max(0, Math.min(100, Number(e.target.value) || 0)) : x)) } })} /><i>%</i></label>
              ))}
              {c.team.allowance.join() !== recommendedAllowance(c.team.kind, c.team.size).join() && <button type="button" className="tn-link" onClick={() => set({ team: { ...c.team!, allowance: recommendedAllowance(c.team!.kind, c.team!.size) } })}>Use recommended</button>}
            </div>
            <small className="tn-help">{TEAM_RULE_TEXT[c.team.kind]} Teams are formed from the pairings ({c.team.size} per team). {c.team.kind === "aggregate" && c.team.size === 2 ? "Two-person aggregate is not a WHS Appendix C format: 95% is a GS2 default the committee may change." : "Recommended allowances follow WHS Appendix C."}</small>
            <AllowanceTag whs={!(c.team.kind === "aggregate" && c.team.size === 2)} pct={c.team.allowance} rec={recommendedAllowance(c.team.kind, c.team.size)} locked={locked} />
          </div>
        ) : null}
        <div className="tn-field"><span>Scoring</span>
          <Seg label="Scoring" value={c.format} onChange={(f) => !locked && set({ format: f })} options={[{ id: "net", label: "Net" }, { id: "gross", label: "Gross" }, { id: "both", label: "Gross + Net", hint: "two boards" }]} />
          <small className="tn-help">{c.format === "gross" ? "Lowest total strokes wins." : c.format === "both" ? "One scorecard, two leaderboards — gross and net." : `Net stroke play at ${c.allowance}% of course handicap.`} {c.match ? "The stroke boards are kept as a record; the bracket decides the event." : c.team ? "Team boards lead; individual boards are kept too." : "Individual stroke play; card-off breaks ties."}</small>
          {/* WHS8 — individual net stroke play: 95% (WHS Appendix C) is the default for new organized events */}
          {!c.match && !c.team && c.format !== "gross" && <>
            <AllowanceTag whs pct={[c.allowance]} rec={[ORGANIZED_STROKE_DEFAULT]} locked={locked} />
            <small className="tn-help whs8-why">95% is the WHS allowance for an organized net stroke-play event; everyday rounds and casual games stay at 100%. Change it in More options before play starts.</small>
          </>}
        </div>
      </div>

      <button type="button" className="tn-more" aria-expanded={more} onClick={() => setMore(!more)}>
        <ChevronDown size={16} className={more ? "up" : ""} /> More options <small>rounds and cut, handicaps, entry rules, check-in, starts, side games</small>
      </button>
      {more && (
        <div className="tn-step tn-adv">
          <fieldset className="tn-group" disabled={locked}><legend><CalendarDays size={15} /> Rounds and cut</legend>
            <div className="tn-field"><span>Rounds</span>
              <Seg small label="Rounds" value={String(c.rounds) as any} onChange={(n) => setC((x) => cleanConfig({ rounds: Number(n) }, x))} options={["1", "2", "3", "4"].map((n) => ({ id: n as any, label: n === "1" ? "One round" : `${n} rounds` }))} />
              <small className="tn-help">{c.rounds > 1 ? `Standings add up every round. Each round can be on its own day, course and tee.${c.team ? " Teams are fixed after round 1 and play together; each round closes with an official team result." : ""}` : "A one-day event."}</small>
            </div>
            {c.rounds > 1 && (
              <div className="tn-later">
                {c.laterRounds.map((r, i) => (
                  <div key={i} className="tn-later-row">
                    <b>Round {i + 2}</b>
                    <div className="tn-row2">
                      <label className="tn-field"><span>First tee</span><input type="datetime-local" aria-label={`Round ${i + 2} first tee`} value={toLocal(r.startsAt)} onChange={(e) => set({ laterRounds: c.laterRounds.map((x, k) => (k === i ? { ...x, startsAt: fromLocal(e.target.value) } : x)) })} /></label>
                      <div className="tn-field"><span>Course</span>
                        <button type="button" className={"tn-course sm" + (r.course ? " set" : "")} onClick={() => setPicker(i + 2)}><MapPin size={15} /><span><b>{r.course ? r.course.name : "Same as round 1"}</b><small>{r.course ? [r.course.teeName ? `${r.course.teeName} tees` : null, `${r.course.holeNums.length} holes`].filter(Boolean).join(" · ") : "Tap to choose another course or tee"}</small></span></button>
                        {r.course && <button type="button" className="tn-link" onClick={() => set({ laterRounds: c.laterRounds.map((x, k) => (k === i ? { ...x, course: null } : x)) })}>Use the round 1 course</button>}
                      </div>
                    </div>
                  </div>
                ))}
                {!c.team && /* T6 — no cut on team standings */ (
                <div className="tn-field"><span>Cut</span>
                  <Seg small label="Cut" value={c.cut ? "on" : "off"} onChange={(o) => set({ cut: o === "on" ? { after: 1, mode: "top", value: 10, competition: c.format === "gross" ? "gross" : "net" } : null })} options={[{ id: "off", label: "No cut" }, { id: "on", label: "Cut" }]} />
                  {c.cut && <CutFields cut={c.cut} rounds={c.rounds} format={c.format} flights={c.flights.length > 0} onChange={(cut) => set({ cut })} />}
                </div>
                )}
              </div>
            )}
          </fieldset>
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
            <div className="tn-row2">
              <label className="tn-field"><span>Lowest index</span><input inputMode="decimal" placeholder="No limit" aria-label="Lowest handicap index allowed" value={idxStr(c.eligibility.minIndex)} onChange={(e) => set({ eligibility: { ...c.eligibility, minIndex: idxNum(e.target.value) } })} /></label>
              <label className="tn-field"><span>Highest index</span><input inputMode="decimal" placeholder="No limit" aria-label="Highest handicap index allowed" value={idxStr(c.eligibility.maxIndex)} onChange={(e) => set({ eligibility: { ...c.eligibility, maxIndex: idxNum(e.target.value) } })} /></label>
            </div>
            <label className="tn-check"><input type="checkbox" checked={c.eligibility.requireIndex || c.eligibility.maxIndex != null || c.eligibility.minIndex != null} disabled={c.eligibility.maxIndex != null || c.eligibility.minIndex != null} onChange={(e) => set({ eligibility: { ...c.eligibility, requireIndex: e.target.checked } })} /> A handicap index is required to enter</label>
            <label className="tn-check"><input type="checkbox" checked={c.guests} onChange={(e) => set({ guests: e.target.checked })} /> Golfers without a GS2 account can register as guests</label>
            <small className="tn-help">Closes at the first tee unless you set a time.</small>
          </fieldset>
          <fieldset className="tn-group"><legend><UserCheck size={15} /> Check-in</legend>
            <Seg small label="Check-in" value={c.checkin} onChange={(m) => set({ checkin: m })} options={[{ id: "off", label: "Not used" }, { id: "warn", label: "Remind" }, { id: "require", label: "Required" }]} />
            <small className="tn-help">{c.checkin === "require" ? "A golfer's scores are held on their phone until they're checked in for the round (by the pro shop, or themselves on the day)." : c.checkin === "warn" ? "Golfers are reminded to check in; scoring is never blocked." : "No check-in step."}</small>
          </fieldset>
          <fieldset className="tn-group"><legend><Flag size={15} /> Starts and groups</legend>
            <div className="tn-field"><span>Start</span>
              <Seg small label="Start" value={c.start.type} onChange={(t: StartType) => !locked && set({ start: { ...c.start, type: t } })} options={(["tee", "split", "shotgun"] as StartType[]).map((t) => ({ id: t, label: t === "split" ? "Two tees" : START_LABEL[t] }))} />
            </div>
            <div className="tn-row2">
              <label className="tn-field"><span>Group size</span><select value={c.groupSize} onChange={(e) => set({ groupSize: Number(e.target.value) })}>{[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
              {c.start.type !== "shotgun" ? <label className="tn-field"><span>Minutes apart</span><select value={c.teeInterval} onChange={(e) => set({ teeInterval: Number(e.target.value) })}>{[7, 8, 9, 10, 12, 15].map((n) => <option key={n} value={n}>{n}</option>)}</select></label> : <span />}
            </div>
            <label className="tn-check"><input type="checkbox" disabled={locked} checked={c.start.waves === 2} onChange={(e) => set({ start: { ...c.start, waves: e.target.checked ? 2 : 1 } })} /> Two waves (morning and afternoon)</label>
            {c.start.waves === 2 && <label className="tn-field"><span>Second wave starts</span><select disabled={locked} value={c.start.waveGap} onChange={(e) => set({ start: { ...c.start, waveGap: Number(e.target.value) } })}>{[180, 240, 270, 300, 330, 360].map((m) => <option key={m} value={m}>{m / 60} hours after the first</option>)}</select></label>}
            <small className="tn-help">{startSummary(c.start, c.groupSize, c.teeInterval)}. Pairings are drawn on the Manage screen (entry order, handicap, random or by flight).</small>
          </fieldset>
          <fieldset className="tn-group"><legend><Coins size={15} /> Side games and series</legend>
            <div className="tn-field"><span>Skins</span>
              <Seg small label="Skins" value={(c.skins ? c.skins.competition : "off") as any} onChange={(v: any) => !locked && set({ skins: v === "off" ? null : { competition: v } })} options={[{ id: "off", label: "Off" }, { id: "gross", label: "Gross" }, { id: "net", label: "Net" }] as any} />
              <small className="tn-help">{c.skins ? `Lowest ${c.skins.competition} score on a hole wins a skin; a tie means no skin (no carry-over).` : "A field-wide skins game from the same scorecards."}</small>
            </div>
            <div className="tn-row2">
              <label className="tn-field"><span>Order of merit</span><input value={c.series || ""} maxLength={60} placeholder="Not part of a series" onChange={(e) => set({ series: e.target.value || null })} /></label>
              <label className="tn-field"><span>Playoffs for</span><select disabled={locked} value={c.prizePlaces} onChange={(e) => set({ prizePlaces: Number(e.target.value) })}>{[1, 2, 3, 5].map((n) => <option key={n} value={n}>{n === 1 ? "First place" : `Top ${n} places`}</option>)}</select></label>
            </div>
            <small className="tn-help">Events with the same series name add up into season standings (points by finishing position).</small>
          </fieldset>
        </div>
      )}

      {err.length > 0 && <div className="tn-err" role="alert">{err.map((e) => <div key={e}>{e}</div>)}</div>}
      <div className="tn-setup-acts">
        <button className="tn-btn ghost" onClick={onCancel} disabled={busy}>Cancel</button>
        {draftLabel && <button className="tn-btn ghost" onClick={() => go(false)} disabled={busy}>{draftLabel}</button>}
        <button className="tn-btn primary" onClick={() => go(true)} disabled={busy}>{busy ? "Saving…" : submitLabel}</button>
      </div>
      <CoursePicker open={picker !== false} onClose={() => setPicker(false)} onPick={(p) => { if (picker === 1 || picker === false) set({ course: pickToCourse(p) }); else { const i = picker - 2; set({ laterRounds: c.laterRounds.map((x, k) => (k === i ? { ...x, course: pickToCourse(p) } : x)) }); } setPicker(false); }} defaultHoles={course?.holeNums.length || 18} initialQuery={course?.name || ""} />
    </div>
  );
}

function CutFields({ cut, rounds, format, flights, onChange }: { cut: CutRule; rounds: number; format: TourConfig["format"]; flights: boolean; onChange: (c: CutRule) => void }) {
  const set = (p: Partial<CutRule>) => onChange({ ...cut, ...p });
  return (
    <div className="tn-bands">
      <div className="tn-row2">
        <label className="tn-field"><span>After round</span><select value={cut.after} onChange={(e) => set({ after: Number(e.target.value) })}>{Array.from({ length: rounds - 1 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        <label className="tn-field"><span>Rule</span><select value={cut.mode} onChange={(e) => set({ mode: e.target.value as CutRule["mode"], value: e.target.value === "top" ? 10 : 10 })}><option value="top">Top N and ties</option><option value="within">Within X strokes of the lead</option></select></label>
      </div>
      <div className="tn-row2">
        <label className="tn-field"><span>{cut.mode === "top" ? "Top" : "Strokes"}</span><input type="number" inputMode="numeric" min={cut.mode === "top" ? 1 : 0} max={cut.mode === "top" ? 200 : 30} value={cut.value} onChange={(e) => set({ value: Number(e.target.value) })} /></label>
        {format === "both" ? <label className="tn-field"><span>On</span><select value={cut.competition} onChange={(e) => set({ competition: e.target.value as CutRule["competition"] })}><option value="gross">Gross</option><option value="net">Net</option></select></label> : <span />}
      </div>
      {flights && <label className="tn-check"><input type="checkbox" checked={!!cut.perFlight} onChange={(e) => set({ perFlight: e.target.checked })} /> Cut each flight separately</label>}
      <small className="tn-help">{cutText({ ...cut, competition: format === "both" ? cut.competition : format === "gross" ? "gross" : "net" })}. Golfers who miss the cut keep their round in their history.</small>
    </div>
  );
}
