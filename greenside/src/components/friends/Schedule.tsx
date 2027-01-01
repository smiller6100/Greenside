// Package 14 (C) — everything ahead of this golfer, soonest first: invitations to answer, planned rounds, league dates,
// outings, tournaments and Ryder Cups. A list first; the month is one tap away. Only the golfer's own is ever here.
import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, List } from "lucide-react";
import { useGolfFeed, refreshGolf, type EventRow } from "../../lib/golfFeed";
import { isPast, bySoonest, todayIso, type Play } from "../../lib/plays";
import { dateText } from "../../lib/playPlan";
import { PlayRow, EventLine, InviteRow } from "../play/PlayUpcoming";

type Item = { date: string; time: string; p?: Play; e?: EventRow };
const shift = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const Line = ({ x }: { x: Item }) => (x.p ? <PlayRow p={x.p} short /> : <EventLine e={x.e!} short />);
const monthName = (m: string) => new Date(m + "-15T12:00:00Z").toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
const stepMonth = (m: string, n: number) => { const [y, k] = m.split("-").map(Number); const d = new Date(Date.UTC(y, k - 1 + n, 15)); return d.toISOString().slice(0, 7); };

function Month({ items, today }: { items: Item[]; today: string }) {
  const [m, setM] = useState((items[0]?.date || today).slice(0, 7)), [day, setDay] = useState(items[0]?.date || today);
  const n = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate(), lead = new Date(m + "-01T12:00:00Z").getUTCDay();
  const on = (d: string) => items.filter((x) => x.date === d), rows = on(day);
  const week = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2023, 0, 1 + i, 12)).toLocaleDateString(undefined, { weekday: "narrow", timeZone: "UTC" }));
  return (<div data-testid="sch-month">
    <div className="cal-h"><button className="cal-nav" aria-label="Earlier month" onClick={() => setM(stepMonth(m, -1))}><ChevronLeft size={20} /></button><b aria-live="polite">{monthName(m)}</b><button className="cal-nav" aria-label="Later month" onClick={() => setM(stepMonth(m, 1))}><ChevronRight size={20} /></button></div>
    <div className="cal"><div className="cal-w" aria-hidden="true">{week.map((w, i) => <span key={i}>{w}</span>)}</div>
      <div className="cal-g">{Array.from({ length: lead }, (_, i) => <span key={"b" + i} />)}{Array.from({ length: n }, (_, i) => { const d = `${m}-${String(i + 1).padStart(2, "0")}`, k = on(d).length; return (
        <button key={d} className={(d === day ? "on " : "") + (d === today ? "today " : "") + (k ? "has" : "")} aria-pressed={d === day} aria-label={`${dateText(d)}${k ? `, ${k} planned` : ""}`} data-day={d} onClick={() => setDay(d)}>{i + 1}{k > 0 && <i aria-hidden="true" />}</button>); })}</div></div>
    <h3 className="pl-h">{dateText(day)}</h3>
    {rows.length ? rows.map((x, i) => <Line key={i} x={x} />) : <p className="fr-empty">Nothing planned.</p>}
  </div>);
}

export default function Schedule() {
  const { feed, failed } = useGolfFeed(), [cal, setCal] = useState(false), [old, setOld] = useState(false), today = todayIso();
  if (!feed) return failed ? <div className="fr-fail" role="alert"><p>Couldn't load your schedule.</p><button className="fr-btn" onClick={() => void refreshGolf(true)}>Try again</button></div> : <p className="fr-empty" role="status">Loading…</p>;
  const ahead = feed.plans.filter((p) => !isPast(p)).sort(bySoonest), past = feed.plans.filter(isPast).sort((a, b) => bySoonest(b, a)), mine = new Set(feed.plans.map((p) => p.id));
  const items: Item[] = [...ahead.filter((p) => p.date).map((p) => ({ date: p.date!, time: p.time || "99", p })), ...feed.events.map((e) => ({ date: e.date < today ? today : e.date, time: e.time || "99", e }))].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const open = ahead.filter((p) => !p.date), days = [...new Set(items.map((x) => x.date))], invites = feed.invites.filter((x) => !((x as any).play && mine.has((x as any).play)));
  const head = (d: string) => (d === today ? "Today" : d === shift(today, 1) ? "Tomorrow" : dateText(d));
  return (
    <div data-testid="schedule">
      <div className="sch-top"><div className="sch-seg" role="group" aria-label="View"><button aria-pressed={!cal} className={cal ? "" : "on"} onClick={() => setCal(false)}><List size={16} aria-hidden="true" /> List</button><button aria-pressed={cal} className={cal ? "on" : ""} onClick={() => setCal(true)} data-testid="sch-cal"><CalendarDays size={16} aria-hidden="true" /> Calendar</button></div></div>
      {invites.length > 0 && <section aria-label="Invitations"><h3 className="pl-h">Invitations</h3>{invites.map((x) => <InviteRow key={x.token} x={x} onGone={() => { /* the feed answers */ }} />)}</section>}
      {cal ? <Month items={items} today={today} /> : (<>
        {days.map((d) => <section key={d} aria-label={head(d)}><h3 className="pl-h">{head(d)}</h3>{items.filter((x) => x.date === d).map((x, i) => <Line key={i} x={x} />)}</section>)}
        {open.length > 0 && <section aria-label="Date to be decided"><h3 className="pl-h">Date to be decided</h3>{open.map((p) => <PlayRow key={p.id} p={p} short />)}</section>}
        {!days.length && !open.length && !invites.length && <div className="fr-blank" data-testid="sch-none"><CalendarDays size={26} aria-hidden="true" /><p>Nothing planned yet.</p></div>}
        {past.length > 0 && <><button className={`disclose ${old ? "open" : ""}`} aria-expanded={old} onClick={() => setOld(!old)}><span>Earlier</span><span className="dl-r">{past.length}</span></button>{old && past.map((p) => <PlayRow key={p.id} p={p} />)}</>}
      </>)}
    </div>
  );
}
