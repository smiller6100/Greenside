// LGSCHED9 — add / edit one event: its day or playing window, course + tees + holes, its own game and special-event
// multiplier (rules lock with the first card; later changes are reasoned corrections), cancel / restore, and
// per-golfer off-date exceptions. Replaces the Leagues screen's EventSheet.
import { useState } from "react";
import { catLabel } from "../../lib/teeCat";
import { Ban, ChevronRight, Lock, MapPin, Plus, RotateCcw, X } from "lucide-react";
import LgSheet from "./LgSheet";
import { fmtP } from "./PointsEditor";
import CoursePicker, { type CoursePick } from "../CoursePicker";
import { leagueGames, eventRulesOf, SCORING_FORMATS, type Season, type LeagueEvent } from "../../lib/leagueCore";
import { isDate, WD_SHORT, weekdayOf, type PlayMode } from "../../lib/leagueSchedule";
import { askText } from "../ui/ask9";

const fmtD = (d: string) => (isDate(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : "—");
const MULTS = [1.5, 2, 3];
const gameLabel = (id?: string | null) => leagueGames().find((g) => g.id === id)?.label || SCORING_FORMATS.find((x) => x.id === id)?.label || id || "";

function DateRow({ id, label, value, min, max, onChange }: { id: string; label: string; value: string; min?: string; max?: string; onChange: (v: string) => void }) {
  return <label className="lgs-date" htmlFor={id}><span>{label}</span><input id={id} className="lgs-date-in" type="date" value={value} min={min} max={max} onChange={(e) => onChange(e.target.value)} /></label>;
}

export default function EventEditor({ season, ev, members, today, eventIds, onClose, actFull }: { season: Season; ev?: LeagueEvent; members: { id: string; name: string }[]; today: string; eventIds: string[]; onClose: () => void; actFull: (op: string, b: any) => Promise<any> }) {
  const cards = ev ? Object.keys(ev.results || {}).length + Object.keys(ev.pending || {}).length : 0;
  const defMode: PlayMode = ev?.playMode || (ev ? "day" : season.schedule?.playMode || "day");
  const first = today >= season.start && today <= season.end ? today : season.start;
  const [mode, setMode] = useState<PlayMode>(defMode === "dayFlex" ? "dayFlex" : defMode);
  const [date, setDate] = useState(ev?.date || first);
  const [ws, setWs] = useState(ev?.windowStart || ev?.date || first);
  const [we, setWe] = useState(ev?.windowEnd || ev?.date || first);
  const [holes, setHoles] = useState<9 | 18>(ev?.holes || (season.schedule?.holes === 9 ? 9 : 18));
  const [name, setName] = useState(ev?.name || "");
  const [course, setCourse] = useState<any>(ev ? ev.course : season.schedule?.course || null);
  const [gameId, setGameId] = useState<string>(ev?.gameId || "");
  const [special, setSpecial] = useState<{ label: string; multiplier: number } | null>(ev?.special || null);
  const [picker, setPicker] = useState(false);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [exM, setExM] = useState(""); const [exFrom, setExFrom] = useState(""); const [exTo, setExTo] = useState(""); const [exWhy, setExWhy] = useState("");
  const onPick = (p: CoursePick) => { setCourse({ id: p.id, name: p.name, where: p.where, teeName: p.teeName || null, layout: p.layout, holeNums: p.holeNums, pars: p.pars, si: p.si, yards: p.yards, rating: p.rating ?? null, slope: p.slope ?? null, ...(p.teeCategory ? { teeCategory: p.teeCategory } : {}), ...(p.nines?.length ? { nines: p.nines } : {}) }); setHoles(p.holes === 9 ? 9 : 18); };
  const locked = ev?.rulesLock?.rules; const final = !!ev?.finalizedAt;
  const rules = ev ? eventRulesOf(ev, season) : null;
  const rulesChanged = (gameId || null) !== (ev?.gameId || null) || JSON.stringify(special || null) !== JSON.stringify(ev?.special || null);
  const effDate = mode === "window" ? ws : date;
  const win = mode === "day" ? { s: date, e: date } : { s: ws, e: we };
  const datesBad = !isDate(effDate) || !isDate(win.s) || !isDate(win.e) || win.e < win.s || win.s < season.start || win.e > season.end || (mode === "dayFlex" && (date < ws || date > we));

  const save = async () => {
    setErr(""); if (datesBad) { setErr("Check the dates: they must be inside the season, and the window must hold the event day."); return; }
    setBusy(true);
    let cur = ev; let rev = ev?.rev ?? 0;
    const material = !ev || ev.date !== effDate || (ev.windowStart || ev.date) !== win.s || (ev.windowEnd || ev.date) !== win.e || (ev.playMode || "day") !== mode || ev.holes !== holes || (ev.name || "") !== name || JSON.stringify(ev.course || null) !== JSON.stringify(course || null);
    if (material) {
      const before = new Set<string>(eventIds);
      const r = await actFull("event.save", { event: { id: ev?.id, seasonId: season.id, date: effDate, holes, name, course, playMode: mode, windowStart: win.s, windowEnd: win.e }, ...(ev ? { ifRev: rev } : {}) });
      if (!r?.ok) { setBusy(false); setErr(r?.error || "Couldn't save. Try again."); return; }
      cur = ev ? (r.events as LeagueEvent[]).find((x) => x.id === ev.id) : (r.events as LeagueEvent[]).find((x) => x.seasonId === season.id && !before.has(x.id));
      rev = cur?.rev ?? rev;
    }
    if (rulesChanged && cur) {
      let reason = "";
      if (cur.rulesLock) { reason = ((await askText("This event has been played, so its rules are locked. Give the reason for correcting them (kept in the event's history).", { required: true, title: "Correct locked rules", confirmLabel: "Save correction" })) || "").trim(); if (!reason) { setBusy(false); return; } }
      const r = await actFull("event.rules", { eventId: cur.id, gameId: gameId || null, special, ifRev: rev, ...(reason ? { reason } : {}) });
      if (!r?.ok) { setBusy(false); setErr(r?.error || "Couldn't save the event's rules."); return; }
    }
    setBusy(false); onClose();
  };
  const cancelToggle = async () => {
    if (!ev) return;
    const cancel = ev.status !== "cancelled";
    const reason = cancel ? (await askText(`${ev.name || fmtD(ev.date)} won't count in the standings. Reason (optional, shown to golfers):`, { title: "Cancel this event?", confirmLabel: "Cancel event", danger: true })) : "";
    if (reason === null) return;
    const r = await actFull("event.cancel", { eventId: ev.id, cancel, reason: reason.trim(), ifRev: ev.rev ?? 0 });
    if (!r?.ok) setErr(r?.error || "Try again"); else onClose();
  };
  const addException = async () => {
    if (!ev) return; setErr("");
    const r = await actFull("play.exception", { eventId: ev.id, memberId: exM, from: exFrom, to: exTo || exFrom, reason: exWhy.trim(), ifRev: ev.rev ?? 0 });
    if (!r?.ok) setErr(r?.error || "Try again"); else { setExM(""); setExFrom(""); setExTo(""); setExWhy(""); onClose(); }
  };
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name || "Former member";

  return (
    <>
      <LgSheet title={ev ? "Edit event" : "Add event"} sub={ev?.seriesKey ? "Part of the season schedule. Changes here stay when the schedule is updated." : undefined} onClose={onClose}
        foot={<>{err && <p className="err lgs-err" role="alert">{err}</p>}<div className="cp-foot"><button type="button" className="ag-cancel" onClick={onClose}>Cancel</button><button type="button" className="ag-done" disabled={busy || final || datesBad} onClick={save}>{busy ? "Saving…" : ev ? "Save event" : "Add event"}</button></div></>}>
        <div className="lgx-form">
          {final && <p className="lgs-banner" role="status"><Lock size={15} /> This event is final. Reopen it to change anything.</p>}
          <div className="lgx-f"><span className="lgs-lab" id="lge-mode">When</span>
            <div className="lgx-seg" role="radiogroup" aria-labelledby="lge-mode">
              {([["day", "One day"], ["window", "Window"], ["dayFlex", "Day + flexible"]] as [PlayMode, string][]).map(([k, lab]) => <button type="button" key={k} role="radio" aria-checked={mode === k} disabled={cards > 0} className={mode === k ? "on" : ""} onClick={() => setMode(k)}>{lab}</button>)}
            </div>
          </div>
          <div className="lgs-dates" role="group" aria-label="Event dates">
            {mode !== "window" && <DateRow id="lge-date" label={mode === "dayFlex" ? "Event day" : "Date"} value={date} min={season.start} max={season.end} onChange={setDate} />}
            {mode !== "day" && <DateRow id="lge-ws" label="Window opens" value={ws} min={season.start} max={season.end} onChange={setWs} />}
            {mode !== "day" && <DateRow id="lge-we" label="Window closes" value={we} min={ws} max={season.end} onChange={setWe} />}
          </div>
          <p className={datesBad ? "lgs-warn" : "lgs-hint"} role={datesBad ? "alert" : undefined}>
            {datesBad ? "Dates must be inside the season, and the window must hold the event day." : mode === "day" ? `Played on ${fmtD(date)} only.` : mode === "window" ? `Any day ${fmtD(ws)} – ${fmtD(we)}.` : `${fmtD(date)}; other days ${fmtD(ws)} – ${fmtD(we)} with your approval.`}
            {cards > 0 && !datesBad ? " Dates are fixed: this event has cards." : ""}
          </p>
          <div className="lgx-f"><span className="lgs-lab">Course and tees</span>
            <button type="button" className="lgx-pick" onClick={() => setPicker(true)} disabled={final}>
              <MapPin size={16} />
              <span>{course ? <>{course.name}<em>{[course.teeName && `${course.teeName} tees${course.teeCategory ? ` (${catLabel(course.teeCategory)} card)` : ""}`, course.layout === "front9" ? "Front 9" : course.layout === "back9" ? "Back 9" : null, course.holeNums?.length ? `${course.holeNums.length} holes` : null].filter(Boolean).join(" · ") || "Unmatched course"}</em></> : "Choose course"}</span>
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="lgx-f"><span className="lgs-lab" id="lge-hl">Holes</span>
            <div className="lgx-seg" role="radiogroup" aria-labelledby="lge-hl">
              {([18, 9] as const).map((h) => <button type="button" key={h} role="radio" aria-checked={holes === h} className={holes === h ? "on" : ""} onClick={() => setHoles(h)}>{h} holes</button>)}
            </div>
          </div>
          <label className="lgx-f"><span className="lgs-lab">Name (optional)</span><input className="lgx-in" value={name} maxLength={60} placeholder="e.g. Week 4" onChange={(e) => setName(e.target.value)} /></label>

          <fieldset className="lgs-group"><legend>This event's rules</legend>
            {locked && <p className="lgs-banner"><Lock size={15} /> Locked when the first card was filed: {gameLabel(locked.gameId || locked.format)} · {locked.points.slice(0, 3).map(fmtP).join("-")}{(locked.multiplier || 1) > 1 ? ` · x${fmtP(locked.multiplier!)}` : ""}. Changes are corrections with a reason.</p>}
            <label className="lgx-f"><span className="lgs-lab">Game</span>
              <select className="lgx-in" value={gameId} onChange={(e) => setGameId(e.target.value)} disabled={final}>
                <option value="">Season default · {gameLabel(season.format)}</option>
                {leagueGames().filter((g) => g.id !== season.format).map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
              </select>
            </label>
            {(gameId || season.format) === "match" && !(ev?.pairings?.length) && <p className="lgs-hint">Match play needs pairings: set them on the event after saving.</p>}
            <button type="button" role="switch" aria-checked={!!special} className={`lgs-toggle${special ? " on" : ""}`} disabled={final} onClick={() => setSpecial(special ? null : { label: "Special event", multiplier: 2 })}>
              <span className="lgs-toggle-t"><b>Special event</b><em>Multiplies this event's points</em></span><span className="lgs-switch" aria-hidden="true"><i /></span>
            </button>
            {special && (
              <div className="lgs-special">
                <input className="lgx-in sm" aria-label="Special event name" value={special.label} maxLength={40} onChange={(e) => setSpecial({ ...special, label: e.target.value })} />
                <div className="lgs-chips" role="radiogroup" aria-label="Points multiplier">
                  {MULTS.map((m) => <button type="button" key={m} role="radio" aria-checked={special.multiplier === m} className={`lgs-chip${special.multiplier === m ? " on" : ""}`} onClick={() => setSpecial({ ...special, multiplier: m })}>x{fmtP(m)}</button>)}
                </div>
              </div>
            )}
            {rules && !locked && <p className="lgs-hint">Scored as {gameLabel(gameId || season.format)}{special ? `, points x${fmtP(special.multiplier)}` : ""}. Rules lock when the first card is filed.</p>}
          </fieldset>

          {ev && !final && (
            <fieldset className="lgs-group"><legend>Golfers playing on other dates</legend>
              {Object.entries(ev.exceptions || {}).map(([mid, x]) => (
                <div key={mid} className="lgs-exrow">
                  <span><b>{nameOf(mid)}</b><em>{x.from === x.to ? fmtD(x.from) : `${fmtD(x.from)} – ${fmtD(x.to)}`} · {x.reason}</em></span>
                  <button type="button" className="lgs-x sm" aria-label={`Remove ${nameOf(mid)}'s exception`} onClick={async () => { const r = await actFull("play.exception", { eventId: ev.id, memberId: mid, clear: true, ifRev: ev.rev ?? 0 }); if (!r?.ok) setErr(r?.error || "Try again"); else onClose(); }}><X size={16} /></button>
                </div>
              ))}
              <select className="lgx-in sm" aria-label="Golfer" value={exM} onChange={(e) => setExM(e.target.value)}>
                <option value="">Allow a golfer to play on other dates…</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {exM && (<>
                <div className="lgs-dates">
                  <DateRow id="lge-exf" label="From" value={exFrom} min={season.start} max={season.end} onChange={setExFrom} />
                  <DateRow id="lge-ext" label="To" value={exTo || exFrom} min={exFrom || season.start} max={season.end} onChange={setExTo} />
                </div>
                <input className="lgx-in sm" placeholder="Reason (kept in the event's history)" value={exWhy} maxLength={200} onChange={(e) => setExWhy(e.target.value)} />
                <button type="button" className="lgx-btn sm" disabled={!isDate(exFrom) || exWhy.trim().length < 3} onClick={addException}><Plus size={15} /> Allow these dates</button>
              </>)}
            </fieldset>
          )}
          {ev && !final && (
            <button type="button" className={`lgx-link${ev.status === "cancelled" ? "" : " danger"}`} disabled={cards > 0 && ev.status !== "cancelled"} onClick={cancelToggle}>
              {ev.status === "cancelled" ? <><RotateCcw size={14} /> Restore this event</> : <><Ban size={14} /> {cards ? "Can't cancel: this event has cards" : "Cancel this event"}</>}
            </button>
          )}
        </div>
      </LgSheet>
      <CoursePicker open={picker} onClose={() => setPicker(false)} onPick={onPick} defaultHoles={holes} initialQuery={course?.name || ""} />
    </>
  );
}
