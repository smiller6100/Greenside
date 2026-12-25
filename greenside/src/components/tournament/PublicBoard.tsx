// WS-T5 (T5) — the PUBLIC tournament board: what a spectator link (#/watch/…) and the clubhouse display
// (#/tv/…) show. It renders only the minimal server payload (worker/tourShare.ts publicPayload): event name,
// status, positions, display names (per the organizer's privacy setting and golfer consent), to-par and thru.
// No codes, ids, handicaps, groups or cards ever reach it.
import { useEffect, useState } from "react";
import { EventBrandBar, type EventBrandData } from "../EventBrand";
import { Trophy, Radio, ShieldCheck, Check, Medal } from "lucide-react";
import { Seg } from "./TourPrimitives";
import { LiveDot } from "./LiveDot"; import type { LiveStatus } from "../../lib/useSpectLive"; // SPECT
import { tourSpectStatus, cell } from "../../lib/spectStatus"; // [DESK8] #23 one status for pill + footer

export interface PublicPayload {
  name: string; status: string; official: boolean; updated: number; course: string; format: "stroke" | "match" | "team";
  round: { n: number; of: number; status: string | null };
  boards?: { competition: "gross" | "net"; flight: string | null; rows: { pos: string; name: string; toPar: string; thru: string }[] }[];
  team?: { label: string; boards: { competition: "gross" | "net"; rows: { pos: string; name: string; toPar: string; thru: string }[] }[] };
  series?: string | null;                                                                         // T6
  seriesBoard?: { name: string; events: number; upcoming: number; rows: { pos: string; name: string; points: number; events: number }[] } | null;
  bracket?: { names: string[]; champion: string | null; matches: { a: string | null; b: string | null; winner: "a" | "b" | null; leader: "a" | "b" | null; bye: boolean; label: string }[][] } | null;
}

export default function PublicBoard({ d, tv, max, conn, brand }: { d: PublicPayload; tv?: boolean; max?: number; conn?: LiveStatus; /** GAP3: event title banner + leaderboard sponsor */ brand?: EventBrandData | null }) { // SPECT: conn = live socket state, shown inside the Live pill
  const boards = d.format === "team" ? (d.team?.boards || []).map((b) => ({ ...b, flight: null as string | null })) : (d.boards || []);
  const keys = boards.map((b, i) => ({ id: String(i), label: `${b.competition === "net" ? "Net" : "Gross"}${b.flight ? ` · ${b.flight}` : ""}` }));
  const [k, setK] = useState("0");
  const b = boards[Number(k)] || boards[0];
  // on a clubhouse display several boards (gross / net, flights) take turns
  useEffect(() => { if (!tv || keys.length < 2) return; const id = setInterval(() => setK((x) => String((Number(x) + 1) % keys.length)), 10000); return () => clearInterval(id); }, [tv, keys.length]);
  // [DESK8] #23 — the pill and the footer come from ONE status (they used to disagree: "Not started" above "Live, provisional").
  const ss = tourSpectStatus(d.official ? (d.status === "corrected" ? "corrected" : "finalized") : d.status, d.round);
  const live = ss.key === "live" || ss.key === "suspended";
  return (
    <section className={"t5-pub" + (tv ? " tv" : "")} aria-label={`${d.name} leaderboard`}>
      <EventBrandBar brand={brand} tv={tv} />
      <header className="t5-pub-h">
        <div><h2>{d.name}</h2><p>{[d.course, d.round.of > 1 ? `Round ${d.round.n} of ${d.round.of}` : null, d.format === "match" ? "Match play" : d.format === "team" ? d.team?.label : null].filter(Boolean).join(" · ")}</p></div>
        <span className={"t5-pub-st" + (ss.key === "finalized" ? " off" : live ? " live" : "") + " st-" + ss.key} data-status={ss.key}>{ss.key === "finalized" ? <ShieldCheck size={15} /> : live ? <Radio size={15} /> : null}{ss.label}{live && conn && <LiveDot status={conn} inline />}</span>
      </header>
      {d.format === "match" ? <PublicBracket d={d} tv={tv} /> : !b ? <p className="tn-empty">No scores yet.</p> : (
        <>
          {!tv && keys.length > 1 && <div className="tn-board-pick"><Seg small label="Board" value={k} onChange={setK} options={keys} /></div>}
          {tv && keys.length > 1 && <p className="t5-pub-sub">{keys[Number(k)]?.label || keys[0].label}</p>}
          <div className="t5-pub-lb" role="table" aria-label="Leaderboard">
            <div className="t5-pub-row th" role="row"><span role="columnheader">Pos</span><span role="columnheader">{d.format === "team" ? "Team" : "Golfer"}</span><span role="columnheader">To par</span><span role="columnheader">Thru</span></div>
            {b.rows.slice(0, max || b.rows.length).map((r, i) => (
              <div key={i} className="t5-pub-row" role="row"><span role="cell" className="p">{cell(r.pos)}</span><span role="cell" className="n">{r.name}</span><span role="cell" className={"s" + (/^-\d/.test(r.toPar) ? " under" : "")}>{cell(r.toPar)}</span><span role="cell" className="t">{cell(r.thru)}</span></div>
            ))}
          </div>
        </>
      )}
      {!tv && d.seriesBoard && d.seriesBoard.rows.length > 0 && <SeriesTable s={d.seriesBoard} />}{/* T6 */}
      <p className="t5-pub-foot">{ss.foot} Updated {new Date(d.updated).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.</p>
    </section>
  );
}

// T6 — the order of merit this event belongs to (official events so far), names masked by each golfer's setting.
function SeriesTable({ s }: { s: NonNullable<PublicPayload["seriesBoard"]> }) {
  return (
    <section className="t6-series" aria-label={`${s.name} standings`}>
      <h3><Medal size={16} /> {s.name}</h3>
      <p className="t5-pub-sub">{s.events} official event{s.events === 1 ? "" : "s"}{s.upcoming ? ` · ${s.upcoming} to come` : ""}</p>
      <div className="t5-pub-lb" role="table" aria-label="Series standings">
        <div className="t5-pub-row th" role="row"><span role="columnheader">Pos</span><span role="columnheader">Golfer</span><span role="columnheader">Points</span><span role="columnheader">Events</span></div>
        {s.rows.map((r, i) => <div key={i} className="t5-pub-row" role="row"><span role="cell" className="p">{cell(r.pos)}</span><span role="cell" className="n">{r.name}</span><span role="cell" className="s">{r.points}</span><span role="cell" className="t">{r.events}</span></div>)}
      </div>
    </section>
  );
}

function PublicBracket({ d, tv }: { d: PublicPayload; tv?: boolean }) {
  const br = d.bracket; if (!br) return <p className="tn-empty">The bracket is not set yet.</p>;
  return (
    <div className={"t5-pub-br" + (tv ? " tv" : "")} style={{ ["--t5-rounds" as any]: br.names.length }}>
      {br.champion && <p className="t5-pub-champ"><Trophy size={16} /> Champion: <b>{br.champion}</b></p>}
      <div className="t5-pub-cols">
        {br.matches.map((rs, i) => (
          <div key={i} className="t5-pub-col"><h4>{br.names[i]}</h4>
            {rs.map((m, j) => (
              <div key={j} className={"t5-pub-m" + (m.bye ? " bye" : "")}>
                {(["a", "b"] as const).map((s) => <div key={s} className={"t5-pub-ms" + (m.winner === s ? " won" : m.winner ? " lost" : m.leader === s ? " lead" : "")}><span>{m[s] || (m.bye && s === "b" ? "Bye" : "—")}</span>{m.winner === s ? <Check size={13} /> : null}</div>)}
                {m.label && !m.bye && <small>{m.label}</small>}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
