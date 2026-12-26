// [P13-NAV] Course Management > Overview. Three questions, in order: what is happening now, what is there to run (one
// equal card per area), what is coming up and what needs a person. Every figure comes from a read the console already
// makes; "—" means not known and is never written as 0 (rules in lib/cmNow.ts).
import { useState, type ReactNode } from "react";
import { Flag, Medal, Trophy, Swords, Activity, Users, BarChart3, MapPin, CalendarDays, ClipboardList, RotateCcw, AlertTriangle, ChevronRight } from "lucide-react";
import { EventRow } from "../desk8/EventRow";
import { openClubConsole, consoleErr } from "../../lib/facilityComp";
import { eventHash } from "../../lib/navRoutes";
import { SOURCE_LABEL, fmtDuration } from "../../lib/pace";
import { plural } from "../../lib/spectStatus";
import { nextOf, whenText, type Coming, type CourseNow, type EventType, type Todo } from "../../lib/cmNow";
import type { CmSection } from "./CmNav";

const ICON: Record<EventType, any> = { outing: Flag, tournament: Medal, league: Trophy, cup: Swords };
const KIND: Record<EventType, string> = { outing: "Outing", tournament: "Tournament", league: "League", cup: "Ryder Cup" };
const FEW = 5;

export interface CmOverviewProps {
  orgId: string; go: (s: CmSection) => void; openOuting: (code: string) => void;
  now: CourseNow; live: "loading" | "ok" | "stale" | "unavailable"; updatedAt: number; retry: () => void;
  counts: Record<EventType, number | null>; coming: Coming[]; compsKnown: boolean; compsLoading: boolean; todo: Todo[];
  staff: number | null; canStaff: boolean; canEvents: boolean;
}

export function CmOverview(p: CmOverviewProps) {
  const [err, setErr] = useState(""), [busy, setBusy] = useState(""), [all, setAll] = useState(false);
  const t = Date.now(), n = p.now, wait = p.live === "loading";
  const open = async (type: EventType, code: string) => {
    if (type === "outing") return p.openOuting(code);
    if (type === "tournament") { location.hash = eventHash("tournament", code, p.orgId); return; }
    if (!p.canEvents) return p.go(type === "league" ? "leagues" : "cups");
    if (busy) return;
    setBusy(code); setErr("");
    const r = await openClubConsole(p.orgId, type, code); setBusy("");
    if (!r.ok) setErr(consoleErr(r.error));
  };
  const num = (id: string, label: string, v: ReactNode, sub = "") => (
    <button className="cmd-num d8-stat" data-testid={"cmd-" + id} onClick={() => p.go("live")}>
      <span className="lab">{label}</span>
      {wait ? <span className="cmd-v wait" aria-label="Loading"><i /></span> : <span className={"cmd-v" + (v == null ? " none" : "")}>{v ?? <><span aria-hidden="true">—</span><span className="sr-only">Not available</span></>}</span>}
      {!wait && sub ? <span className="h">{sub}</span> : null}
    </button>
  );
  const nextLine = (type: EventType, none: string) => { const x = nextOf(p.coming, type); return x ? `Next: ${whenText({ ...x, dayOnly: true }, t)}` : none; };
  const cardEvent = (type: EventType, section: CmSection, title: string): CardIn => {
    const c = p.counts[type], loading = c == null && (type === "outing" || type === "tournament" || p.compsLoading);
    return { id: section, title, Icon: ICON[type], n: loading ? "wait" : c, line: loading ? "" : c == null ? "Not available" : c === 0 ? "None yet" : nextLine(type, type === "cup" && p.coming.some((x) => x.type === "cup") ? "Ready to play" : "No date coming up") };
  };
  const cards: CardIn[] = [
    cardEvent("outing", "outings", "Outings"), cardEvent("tournament", "tournaments", "Tournaments"), cardEvent("league", "leagues", "Leagues"), cardEvent("cup", "cups", "Ryder Cup"),
    { id: "live", title: "Live Course", Icon: Activity, n: wait ? "wait" : n.groups, line: wait ? "" : n.groups == null ? "Not available" : n.groups === 0 ? "No groups out" : n.groups === 1 ? "group out now" : "groups out now" },
    p.canStaff ? { id: "staff", title: "Staff", Icon: Users, n: p.staff, line: p.staff == null ? "Not available" : p.staff === 1 ? "person runs this club" : "people run this club" }
      : { id: "reports", title: "Reports", Icon: BarChart3, n: undefined, line: "Pace of play history" },
  ];
  const list = all ? p.coming : p.coming.slice(0, FEW);
  return (
    <div className="cmd">
      <section className="cmd-now" aria-label="On the course now">
        <div className="cmd-h"><h3><MapPin size={16} aria-hidden="true" /> On the course now</h3><button className="cmd-link" onClick={() => p.go("live")}>Live Course <ChevronRight size={16} aria-hidden="true" /></button></div>
        <div className="cmd-nums">
          {num("groups", "Groups", n.groups)}
          {num("golfers", "Golfers", n.golfers)}
          {num("sharing", "Sharing GPS", n.sharing ? n.sharing.n : n.groups === 0 ? 0 : null, n.sharing ? `of ${plural(n.sharing.of, "event group")}` : n.groups ? "No event groups out" : "")}
          {num("pace", "Average pace", n.paceMin == null ? null : fmtDuration(n.paceMin), n.paceMin != null ? `per 18, ${plural(n.paceGroups, "group")}` : n.groups ? "Too early to tell" : "")}
        </div>
        {(p.live === "stale" || p.live === "unavailable") && (
          <p className="cmd-warn" role="status"><AlertTriangle size={15} aria-hidden="true" /> <span>{p.live === "stale" ? `Not updating. Last read ${new Date(p.updatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.` : "Live numbers are not available right now."}</span> <button className="cmd-link" onClick={p.retry}><RotateCcw size={14} aria-hidden="true" /> Try again</button></p>)}
        {p.live !== "loading" && n.running.length > 0 && <ul className="cmd-run" aria-label="Playing now">{n.running.map((r) => <li key={r.src}>{r.src === "everyday" ? "Everyday golf" : SOURCE_LABEL[r.src] || r.src} <b>{plural(r.groups, "group")}</b></li>)}</ul>}
      </section>

      <section className="cmd-cards" aria-label="Manage">
        {cards.map(({ id, title, Icon, n: v, line }) => (
          <button key={id} className="cmd-card" data-testid={"cmd-card-" + id} onClick={() => p.go(id)}>
            <span className="ic"><Icon size={20} aria-hidden="true" /></span>
            <span className="t">{title}</span>
            <span className="s">{v === "wait" ? <i className="cmd-wait" aria-label="Loading" /> : <>{v == null ? null : <b>{v}</b>} {line}</>}</span>
          </button>
        ))}
      </section>

      {err && <p className="cc-err" role="alert"><AlertTriangle size={14} /> {err}</p>}
      <div className={"cmd-two" + (p.todo.length ? "" : " one")}>
        {p.todo.length > 0 && (
          <section className="cm-panel" data-testid="cmd-todo"><h3><ClipboardList size={15} aria-hidden="true" /> Needs you</h3>
            {p.todo.slice(0, FEW).map((x) => { const Ic = x.type === "live" ? Activity : ICON[x.type]; return <EventRow key={x.key} icon={<Ic size={15} />} name={x.text} line={x.sub} busy={!!x.code && busy === x.code} onOpen={() => (x.type === "live" ? p.go("live") : open(x.type, x.code!))} />; })}
          </section>)}
        <section className="cm-panel" data-testid="cmd-coming"><h3><CalendarDays size={15} aria-hidden="true" /> Coming up</h3>
          {p.compsLoading ? <div className="cc-skel" aria-busy="true"><div /><div /></div> : <>
            {!p.compsKnown && <p className="cmd-warn" role="status"><AlertTriangle size={15} aria-hidden="true" /> <span>Leagues and Ryder Cups could not be loaded.</span></p>}
            {list.map((x) => { const Ic = ICON[x.type]; const w = whenText(x, t); return <EventRow key={x.type + x.code} icon={<Ic size={15} />} name={x.name} line={[KIND[x.type], w, x.note].filter(Boolean).join(" · ")} busy={busy === x.code} onOpen={() => open(x.type, x.code)} />; })}
            {p.coming.length > FEW && <button className="cmd-link more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${p.coming.length}`}</button>}
            {!p.coming.length && p.compsKnown && <p className="cmd-none">Nothing scheduled.</p>}
          </>}
        </section>
      </div>
    </div>
  );
}
type CardIn = { id: CmSection; title: string; Icon: any; n: number | null | undefined | "wait"; line: string };
