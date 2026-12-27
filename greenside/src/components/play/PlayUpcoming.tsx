// Package 13 (K), 14 (C) — the rows for what is ahead, and Today's Golf on Everyday golf: only what is on today, on the
// golfer's own date, each with the one thing to do next. On any other day there is nothing here at all.
import { CalendarDays, ChevronRight, Flag, Mail, Medal, Play as PlayIcon, Swords, Trophy, X } from "lucide-react";
import { startPlay, isPast, bySoonest, todayIso, type Play, type WaitingInvite } from "../../lib/plays";
import { useEffect, useState } from "react";
import { getAccount } from "../../lib/account";
import { useGolfFeed, refreshGolf, keptFeed, type EventRow } from "../../lib/golfFeed";
import { dismissInvite } from "../../lib/invites";
import { whenText, dateText, timeText } from "../../lib/playPlan";

const KIND: Record<string, string> = { round: "a round", outing: "an outing", league: "a league", cup: "a Ryder Cup", tournament: "a tournament", play: "play golf" };
const EV = { outing: { icon: Flag, label: "Outing" }, tournament: { icon: Medal, label: "Tournament" }, league: { icon: Trophy, label: "League" }, cup: { icon: Swords, label: "Ryder Cup" } };
const dot = (...x: (string | null | undefined | false)[]) => x.filter(Boolean).join(" · ");
export const statusOf = (p: Play): string => {
  if (p.cancelled) return "Cancelled"; if (p.started) return "Started";
  const me = p.people.find((x) => x.pid === p.me); const n = p.people.filter((x) => x.reply === "in").length;
  if (me && !p.organizer && (!me.reply || me.old)) return me.old ? "Changed: answer again" : "Waiting for your answer";
  return `${n} in`;
};
/** `short`: the date is already the heading above the row. */
export function PlayRow({ p, short }: { p: Play; short?: boolean }) {
  return (
    <a className="pl-row" href={`#/play/${p.id}`} data-play={p.id}>
      <CalendarDays size={20} aria-hidden="true" /><span><b>{p.title}</b><small>{dot(short ? (p.time ? timeText(p.time) : "") : whenText(p), p.course?.name)}</small></span><em>{statusOf(p)}</em><ChevronRight size={18} aria-hidden="true" />
    </a>
  );
}
export function EventLine({ e, short }: { e: EventRow; short?: boolean }) {
  const k = EV[e.kind], I = k.icon;
  const inner = <><I size={20} aria-hidden="true" /><span><b>{e.title}</b><small>{dot(short ? "" : dateText(e.date), e.until && `Play by ${dateText(e.until)}`, e.time && timeText(e.time), e.sub, e.course)}</small></span><em>{e.status || k.label}</em></>;
  return e.hash ? <a className="pl-row" href={e.hash} data-event={e.key}>{inner}<ChevronRight size={18} aria-hidden="true" /></a> : <div className="pl-row" data-event={e.key}>{inner}</div>;
}
export function InviteRow({ x, onGone }: { x: WaitingInvite; onGone: () => void }) {
  return (
    <div className="pl-row pl-inv" data-invite={x.token}>
      <a href={`#/i/${x.token}`}><Mail size={20} aria-hidden="true" /><span><b>{x.from} invited you to {KIND[x.kind] || "play"}</b><small>{dot(x.name !== "Golf" && x.name, x.sub)}</small></span></a>
      <button type="button" className="rm" aria-label={`Clear the invitation from ${x.from}`} onClick={() => { onGone(); void dismissInvite(x.token).then(() => refreshGolf(true)); }}><X size={16} /></button>
    </div>
  );
}
/** Start a plan's round in the ordinary setup: its course, holes and everyone who said yes are filled in there. */
export const beginPlay = (p: Play) => startPlay({ id: p.id, title: p.title, named: p.named, course: p.course, holes: p.holes, players: p.people.filter((x) => x.reply === "in" && !x.org).map((x) => x.name) });
const ended = (code: string) => { try { return !!localStorage.getItem(`gs:ended:${code}`); } catch { return false; } };

/** `resuming` = rounds Home already offers to resume, so one round is never offered twice. */
export function TodayGolf({ resuming = [] }: { resuming?: string[] }) {
  const { feed: live, failed } = useGolfFeed(), day = todayIso(), [late, setLate] = useState(false), feed = live || keptFeed();
  useEffect(() => { const t = setTimeout(() => setLate(true), 350); return () => clearTimeout(t); }, []);
  // A phone that never asked before: Home waits for the first answer, at most 350 ms, rather than jump when it lands.
  if (!feed) return getAccount() && !failed && !late ? <i className="td-wait" aria-hidden="true" /> : null;
  const plans = feed.plans.filter((p) => p.date === day && !isPast(p) && p.people.find((x) => x.pid === p.me)?.reply !== "out" && !(p.code && (resuming.includes(p.code) || ended(p.code))));
  const events = feed.events.filter((e) => e.date === day && !e.until && e.status !== "Cancelled");
  // A guest has no Friends screen: the rounds this phone answered stay findable here.
  const later = feed.who ? [] : feed.plans.filter((p) => !isPast(p) && p.date !== day).sort(bySoonest);
  if (!plans.length && !events.length && !later.length) return null;
  return (<>
    {later.length > 0 && <section className="td" data-testid="home-upcoming" aria-label="Upcoming rounds"><h2>Upcoming</h2>{later.slice(0, 2).map((p) => <PlayRow key={p.id} p={p} />)}{later.length > 2 && <a className="td-all" href="#/play">See all</a>}</section>}
    {plans.length + events.length > 0 && <section className="td" data-testid="today-golf" aria-label="Today's Golf"><h2>Today's Golf</h2>
      {plans.map((p) => { const me = p.people.find((x) => x.pid === p.me), n = p.people.filter((x) => x.reply === "in").length, ask = !p.organizer && (!me?.reply || me.old); return (
        <div className="td-card" key={p.id} data-play={p.id}>
          <a className="td-tx" href={`#/play/${p.id}`}><b>{p.title}</b><small>{dot(p.time && timeText(p.time), p.course?.name || "Course to be decided")}</small><small>{ask ? "Waiting for your answer" : p.started ? "Under way" : `${n} in`}</small></a>
          {p.code ? <a className="td-go" href={`#/r/${p.code}`} data-testid="today-resume"><PlayIcon size={17} aria-hidden="true" /> Resume</a>
            : p.organizer && !p.started ? <button className="td-go" onClick={() => beginPlay(p)} data-testid="today-start"><PlayIcon size={17} aria-hidden="true" /> Start</button>
            : <a className="td-go quiet" href={`#/play/${p.id}`}>{ask ? "Answer" : "View"}</a>}
        </div>); })}
      {events.map((e) => (
        <div className="td-card" key={e.key} data-event={e.key}>
          <div className="td-tx"><b>{e.title}</b><small>{dot(e.time && timeText(e.time), e.sub, e.course) || EV[e.kind].label}</small></div>
          {e.hash && <a className="td-go" href={e.hash}>Open</a>}
        </div>))}
    </section>}
  </>);
}
