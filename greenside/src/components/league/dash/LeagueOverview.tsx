// LGDASH9 — the league's landing view (Overview tab). Hierarchy, top to bottom:
//   1 this week (or the next one) with the ONE action that matters: Start / Resume My Round, Submit my card, ...
//   2 my season at a glance: position, points, weeks played, gap to the leader
//   3 the standings around me (leader + my neighbours), one tap to the full table
//   4 recent results and the next weeks
//   5 commissioner tools, last and compact, only for commissioners
import { ChevronRight, Trophy, Calendar, Plus, Settings2, UserPlus, FileUp, Clock } from "lucide-react";
import type { LeagueEvent, Season } from "../../../lib/leagueCore";
import type { MyLeague } from "../../../lib/leagues";
import { dashModel, ordinal } from "../../../lib/leagueDash";
import WeekCard from "./WeekCard";

const dayShort = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const pts = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export interface OverviewProps {
  l: MyLeague; data: any; season: Season; comp: any; events: LeagueEvent[]; wide?: boolean;
  onOpenWeek: (id: string) => void; onTab: (t: "standings" | "schedule" | "roster") => void; onReload: () => void; onJoin?: () => void;
  admin?: { addEvent: () => void; editEvent: (ev: LeagueEvent) => void; season: () => void; invite: () => void; file: (ev: LeagueEvent) => void } | null;
}

export default function LeagueOverview({ l, data, season, comp, events, wide, onOpenWeek, onTab, onReload, onJoin, admin }: OverviewProps) {
  const m = dashModel(events, comp, data.me || null, data.league?.tz || null, Date.now(), data.myStarts || {}, { season }); // LGSCHED9 windows + makeup / advance
  const cur = m.current;
  const nameOf = (id: string) => (data.members || []).find((x: any) => x.id === id)?.name || "Former member";
  const hero = cur ? (
    <WeekCard l={l} ev={cur} season={season} data={data} board={(comp?.boards?.[cur.id] || []).flatMap((b: any) => b.rows)}
      onReload={onReload} onOpenWeek={() => onOpenWeek(cur.id)} onJoin={onJoin} onConfirm={() => onOpenWeek(cur.id)}
      onEditWeek={admin ? () => admin.editEvent(cur) : undefined} />
  ) : (
    <section className="lg9-week" data-testid="lg9-week-none">
      <div className="lg9-eyebrow"><span className="lg9-when">{season.name}</span></div>
      <p className="lg9-empty">{events.length ? "No more weeks scheduled this season." : admin ? "No weeks scheduled yet. Add the first one and golfers can start their round from here." : "No weeks scheduled yet. Your commissioner adds them."}</p>
      {admin && <button className="lg9-cta" onClick={admin.addEvent}><Plus size={20} aria-hidden="true" /><span>Add a week</span></button>}
    </section>
  );

  // WSF — a commissioner sees at once which weeks hold cards waiting for them (makeup / ahead / unverified), one tap
  // from the week. Shown only when there is something to do.
  const waiting = admin ? events.filter((e) => !e.finalizedAt && e.status !== "cancelled" && Object.keys(e.pending || {}).length > 0) : [];
  const todo = waiting.length ? (
    <section className="lg9-block" aria-labelledby="lg9-todo-h" data-testid="lg9-todo">
      <div className="lg9-blockhead static" id="lg9-todo-h"><Clock size={16} aria-hidden="true" /><span>Waiting for you</span></div>
      {waiting.map((e) => {
        const ps = Object.entries(e.pending || {}) as [string, any][]; const off = ps.filter(([, p]) => p.reason === "offdate");
        const who = ps.map(([id, p]) => (p.isSub ? p.playedBy : nameOf(id))).join(", ");
        const kind = off.length === ps.length ? (off.every(([, p]) => p.timing === "makeup") ? "makeup" : off.every(([, p]) => p.timing === "advance") ? "played ahead" : "off-date") : "";
        return (
          <button key={e.id} className="lg9-evrow lg9-todorow" onClick={() => onOpenWeek(e.id)} data-testid="lg9-todo-row">
            <span className="lg9-evd">{dayShort(e.date)}</span>
            <span className="lg9-evm"><b>{e.name || "League week"}</b><em>{ps.length} {kind ? `${kind} ` : ""}card{ps.length === 1 ? "" : "s"} to approve · {who}</em></span>
            <span className="lg9-evr" />
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        );
      })}
    </section>
  ) : null;

  const tied = !!m.me && /^T/.test(m.me.pos);
  const mine = m.me && m.me.played === 0 ? <p className="lg9-quiet" data-testid="lg9-season">You haven't played a week yet this season{m.me.of ? ` · ${m.me.of} ${m.me.of === 1 ? "golfer" : "golfers"} in the standings` : ""}.</p> : m.me ? (
    <section className="lg9-season" aria-label="Your season" data-testid="lg9-season">
      <div className="lg9-stat big"><b>{tied || !m.me.place ? m.me.pos : ordinal(m.me.place)}</b><span>of {m.me.of}{m.me.flight ? ` · Flight ${m.me.flight}` : ""}</span></div>
      <div className="lg9-stat"><b>{pts(m.me.total)}</b><span>points</span></div>
      <div className="lg9-stat"><b>{m.me.played}</b><span>{m.me.played === 1 ? "week" : "weeks"}</span></div>
      <div className="lg9-stat"><b>{m.me.behind == null ? (tied ? "Tied" : "Lead") : pts(m.me.behind)}</b><span>{m.me.behind == null ? (tied ? "for first" : "you're first") : "behind 1st"}</span></div>
    </section>
  ) : null;

  const standings = m.near ? (
    <section className="lg9-block" aria-labelledby="lg9-st-h">
      <button className="lg9-blockhead" onClick={() => onTab("standings")} id="lg9-st-h"><Trophy size={16} aria-hidden="true" /><span>Standings{m.near.flight ? ` · Flight ${m.near.flight}` : ""}</span><em>All</em><ChevronRight size={16} aria-hidden="true" /></button>
      {m.near.rows.map((r: any) => (
        <div key={r.memberId} className={`lg9-strow${r.memberId === data.me ? " me" : ""}`}><span className="lg9-pos">{r.pos}</span><span className="lg9-nm">{r.name}</span><span className="lg9-pts">{pts(r.total)}</span></div>
      ))}
    </section>
  ) : m.scored === 0 && events.length ? <p className="lg9-quiet">Standings start after the first week's cards are in.</p> : null;

  const recent = m.recent.length ? (
    <section className="lg9-block" aria-labelledby="lg9-rc-h">
      <div className="lg9-blockhead static" id="lg9-rc-h"><Trophy size={16} aria-hidden="true" /><span>Recent results</span></div>
      {m.recent.map((r) => (
        <button key={r.ev.id} className="lg9-evrow" onClick={() => onOpenWeek(r.ev.id)}>
          <span className="lg9-evd">{dayShort(r.ev.date)}</span>
          <span className="lg9-evm"><b>{r.ev.name || "League week"}</b><em>{r.winners.length ? `Won by ${r.winners.join(", ")}` : "Results in"}</em></span>
          <span className="lg9-evr">{r.mine ? <><b>{r.mine.pos}</b><em>{pts(r.mine.points)} {Number(r.mine.points) === 1 ? "pt" : "pts"}</em></> : <em>DNP</em>}</span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      ))}
    </section>
  ) : null;

  const upcoming = m.upcoming.length ? (
    <section className="lg9-block" aria-labelledby="lg9-up-h">
      <button className="lg9-blockhead" onClick={() => onTab("schedule")} id="lg9-up-h"><Calendar size={16} aria-hidden="true" /><span>Coming up</span><em>Schedule</em><ChevronRight size={16} aria-hidden="true" /></button>
      {m.upcoming.map((e) => (
        <button key={e.id} className="lg9-evrow" onClick={() => onOpenWeek(e.id)}>
          <span className="lg9-evd">{dayShort(e.date)}</span>
          <span className="lg9-evm"><b>{e.name || "League week"}</b><em>{e.course ? `${e.course.name}${e.course.teeName ? ` · ${e.course.teeName}` : ""}` : "Course to be set"} · {e.holes} holes</em></span>
          <span className="lg9-evr" />
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      ))}
    </section>
  ) : null;

  const tools = admin ? (
    <section className="lg9-tools" aria-label="Commissioner tools" data-testid="lg9-tools">
      <div className="lg9-toolslbl">Commissioner</div>
      <div className="lg9-toolrow">
        <button className="lgx-btn sm" onClick={admin.addEvent}><Plus size={15} aria-hidden="true" /> Add week</button>
        {cur && <button className="lgx-btn sm" onClick={() => admin.file(cur)}><FileUp size={15} aria-hidden="true" /> File a round</button>}
        <button className="lgx-btn sm" onClick={admin.invite}><UserPlus size={15} aria-hidden="true" /> Invite</button>
        <button className="lgx-btn sm" onClick={admin.season}><Settings2 size={15} aria-hidden="true" /> Season</button>
      </div>
      {(() => { // WSF: a golfer whose card is already in (or waiting for approval) is no longer "on the course"
        const out = cur ? Object.keys(data.starts?.[cur.id] || {}).filter((id) => !cur.results?.[id] && !cur.pending?.[id]) : [];
        return out.length > 0 ? <p className="lg9-quiet">On the course this week: {out.map(nameOf).join(", ")}</p> : null;
      })()}
    </section>
  ) : null;

  return wide ? (
    <div className="lg9-grid" data-testid="lg9-overview">
      <div>{hero}{todo}{mine}{tools}</div>
      <div>{standings}{recent}{upcoming}</div>
    </div>
  ) : (
    <div data-testid="lg9-overview">{hero}{todo}{mine}{standings}{recent}{upcoming}{tools}</div>
  );
}
