// Tournaments T3/T4 — the event screen's additions, kept beside the T0-T2 components:
//   BoardSwitch   Stroke play | Skins | Order of merit, shown only when the event runs a side game or a series
//   SkinsBoard    the tournament skins game (no carry-over) from the same authoritative cards
//   SeriesBoard   order-of-merit standings across the club's events in the series
//   GroupCard     read-only access to ANY group's card (the shared Scorecard component, every golfer in the group)
//   PastEventStart "Start from a past event" on the new-tournament screen (duplicate on the server)
import { useEffect, useState, type ReactNode } from "react";
import { Coins, Medal, Trophy, ClipboardList, Repeat } from "lucide-react";
import Scorecard from "../Scorecard";
import { strokesOn } from "../../lib/golf";
import { fmtHcp, isLive, isOfficial } from "../../lib/tournament";
import { getSeries, duplicateTournament, errText, fmtWhen, getTournament, roundHeaders, type TourView, type SeriesView } from "../../lib/tournamentApi";
import { eventHash } from "../../lib/navRoutes"; // P13-NAV
import { Seg, TnSheet } from "./TourPrimitives";

type BoardKind = "stroke" | "skins" | "series";
export function BoardSwitch({ v, children }: { v: TourView; children: ReactNode }) {
  const opts: { id: BoardKind; label: string }[] = [{ id: "stroke", label: "Stroke play" }];
  if (v.skins) opts.push({ id: "skins", label: "Skins" });
  if (v.series) opts.push({ id: "series", label: "Order of merit" });
  const [k, setK] = useState<BoardKind>("stroke");
  if (opts.length === 1) return <>{children}</>;
  return (
    <>
      <div className="tn-boardsw"><Seg small label="Board" value={k} onChange={setK} options={opts} /></div>
      {k === "stroke" ? children : k === "skins" ? <SkinsBoard v={v} /> : <SeriesBoard v={v} />}
    </>
  );
}

export function SkinsBoard({ v }: { v: TourView }) {
  const s = v.skins;
  if (!s) return <p className="tn-empty">Skins start when play starts.</p>;
  const closed = isOfficial(v.status) || v.rounds?.[s.round - 1]?.status === "complete";
  return (
    <section className="tn-board tn-skins" aria-label="Skins">
      <p className="tn-skins-rule"><Coins size={15} /> <span><b>{s.competition === "net" ? "Net" : "Gross"} skins{v.multi ? ` · round ${s.round}` : ""}</b> — the lowest score on a hole wins a skin; a tie means no skin (no carry-over). {closed ? "Final." : `${s.settled} of ${s.holes.length} holes settled; a hole settles once everyone in the game has played it.`}</span></p>
      {s.leaders.length ? (
        <ol className="tn-skins-lead">{s.leaders.map((l) => <li key={l.pid}><b>{l.name}</b><span>{l.skins} skin{l.skins > 1 ? "s" : ""}</span></li>)}</ol>
      ) : <p className="tn-empty">No skins won yet.</p>}
      <div className="tn-skins-holes" role="table" aria-label="Skins by hole">
        {s.holes.map((h) => (
          <div key={h.num} role="row" className={"tn-skh" + (h.winner ? " won" : h.settled ? " tie" : "")}>
            <span role="cell" className="n">{h.num}</span>
            <span role="cell" className="w">{h.winner ? h.winnerName : h.settled ? (h.tie ? `Tied (${h.tie})` : "No skin") : "Open"}</span>
            <span role="cell" className="sc">{h.score != null ? h.score : "–"}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function SeriesBoard({ v }: { v: TourView }) {
  const [d, setD] = useState<SeriesView | null>(null);
  const [err, setErr] = useState("");
  const [flight, setFlight] = useState<string | null>(null);
  useEffect(() => { let live = true; (async () => { const r = await getSeries(v.code); if (!live) return; if (!r.ok) setErr(errText((r as any).error)); else setD(r as SeriesView); })(); return () => { live = false; }; }, [v.code, v.status]);
  if (err) return <p className="tn-empty">{err}</p>;
  if (!d) return <p className="tn-empty">Loading standings…</p>;
  const meName = v.me?.name;
  // WS-T5: flight-specific standings (points by finishing position within each flight).
  const flights = (d.flights || []).filter((f) => f.rows.length);
  const fl = flight && flights.find((f) => f.name === flight);
  const rows = fl ? fl.rows : d.rows;
  return (
    <section className="tn-board tn-series" aria-label="Order of merit">
      {flights.length > 0 && <div className="tn-board-pick"><Seg small label="Standings" value={fl ? fl.name : ""} onChange={(x) => setFlight(x || null)} options={[{ id: "", label: "Overall" }, ...flights.map((f) => ({ id: f.name, label: f.name }))]} /></div>}
      <p className="tn-skins-rule"><Medal size={15} /> <span><b>{d.series}</b> — {d.events.length} official event{d.events.length === 1 ? "" : "s"}{d.upcoming?.length ? `, ${d.upcoming.length} still to finish` : ""}. Points by finishing position (100, 80, 65 …; ties share). GS2 account golfers, and guests entering from the same phone, add up across events.{fl ? ` Showing the ${fl.name} flight: points by finishing position within the flight.` : ""}</span></p>
      {!rows.length ? <p className="tn-empty">Standings appear once an event in the series is official.</p> : (
        <div className="tn-lb tn-ser" role="table" aria-label={`${d.series} standings`}>
          <div className="tn-lb-row tn-lb-th" role="row"><span role="columnheader">Pos</span><span role="columnheader">Golfer</span><span role="columnheader">Events</span><span role="columnheader">Wins</span><span role="columnheader">Points</span></div>
          {rows.slice(0, 100).map((r) => (
            <div key={r.key} className={"tn-lb-item" + (meName && r.name === meName ? " mine" : "")} role="rowgroup"><div className="tn-lb-row" role="row">
              <span role="cell" className="tn-pos">{r.posLabel}</span>
              <span role="cell" className="tn-who"><b><span className="tn-nm">{r.name}</span></b><small>{r.best ? `Best ${r.best}` : ""}</small></span>
              <span role="cell" className="tn-thru">{r.events}</span>
              <span role="cell" className="tn-thru">{r.wins || ""}</span>
              <span role="cell" className="tn-tot">{r.points}</span>
            </div></div>
          ))}
        </div>
      )}
      {d.events.length > 0 && <p className="tn-foot">Counted: {d.events.map((e) => `${e.name} (${fmtWhen(e.at, { time: false })})`).join(" · ")}</p>}
    </section>
  );
}

// Read-only card of one group (any group): every golfer in the group on the shared Scorecard. Scores come from the
// round's public state; editing stays in the Round screen and the server refuses other groups' scores anyway.
export function GroupCard({ v, group, myPid }: { v: TourView; group: { group: string; players: { pid: string; name: string; playingHcp: number }[] }; myPid: string | null }) {
  const [st, setSt] = useState<any>(null);
  const r = v.rounds?.[v.cur - 1];
  const code = r?.code || v.code;
  useEffect(() => { let live = true; fetch(`/api/round/${code}`, { cache: "no-store", headers: roundHeaders(v.code) /* T6 — names by the organizer's setting */ }).then((x) => x.json()).then((d) => { if (live) setSt(d); }).catch(() => {}); return () => { live = false; }; }, [code, v.rev]);
  const course = (v.multi && r && r.n > 1 ? null : (v.frozen?.course || v.cfg.course));
  const holeNums: number[] = course?.holeNums || (st?.course || []).map((h: any) => h.num);
  const pars = course?.pars || (st?.course || []).map((h: any) => h.par);
  const sis = course?.si || (st?.course || []).map((h: any) => h.si);
  const net = (v.frozen?.format || v.cfg.format) !== "gross";
  if (!st) return <p className="tn-empty">Loading card…</p>;
  return (
    <div className="tn-grp-card">
      <Scorecard holeNums={holeNums} pars={pars || undefined} sis={sis || undefined} showNet={net} rowLabel="golfer"
        caption={<><ClipboardList size={13} /> Group {group.group} · read only{isLive(v.status) ? " · live" : ""}</>}
        players={group.players.map((p) => ({ key: p.pid, name: p.name, isMe: p.pid === myPid, sub: net ? `Plays ${fmtHcp(p.playingHcp)}` : undefined,
          scores: holeNums.map((n) => st?.scores?.[p.pid]?.[n] ?? null),
          pops: net ? holeNums.map((_, i) => strokesOn(p.playingHcp, Number(sis?.[i]) || 18, sis || undefined)) : undefined }))} />
    </div>
  );
}

// "Start from a past event": choose one of the club's tournaments, a name and a date -> a new draft on the server.
export function PastEventStart({ orgId }: { orgId: string }) {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState<{ code: string; name: string; startsAt: number | null }[] | null>(null);
  const [pick, setPick] = useState(""); const [name, setName] = useState(""); const [when, setWhen] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open || events) return;
    (async () => {
      const { authHeaders } = await import("../../lib/account");
      const g: any = await (await fetch(`/api/org/${encodeURIComponent(orgId)}/get`, { headers: authHeaders() })).json().catch(() => ({}));
      const list = (g.events || []).filter((e: any) => e.type === "tournament").slice(0, 30);
      const withCfg = await Promise.all(list.map(async (e: any) => { const v = await getTournament(e.code); return v.ok ? { code: e.code, name: (v as TourView).cfg.name, startsAt: (v as TourView).cfg.startsAt } : null; }));
      setEvents(withCfg.filter(Boolean) as any);
    })();
  }, [open, events, orgId]);
  const choose = (code: string) => { setPick(code); const e = events?.find((x) => x.code === code); if (e) { setName(e.name); const d = new Date(Math.max(Date.now(), e.startsAt || Date.now())); d.setDate(d.getDate() + 7); const p = (n: number) => String(n).padStart(2, "0"); setWhen(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`); } };
  const go = async () => {
    const at = new Date(when).getTime(); if (!pick || !Number.isFinite(at)) { setErr("Choose an event and a date."); return; }
    setBusy(true); setErr("");
    const r = await duplicateTournament(orgId, pick, { name: name.trim(), startsAt: at });
    setBusy(false);
    if (!r.ok || !r.code) { setErr(errText(r.error)); return; }
    // CTX9: a club copy is Course Management work; the event screen lists it personally only for an entrant
    location.hash = eventHash("tournament", r.code, orgId);
  };
  return <>
    <button type="button" className="tn-tpl-chip past" onClick={() => setOpen(true)}><b><Repeat size={13} /> A past event</b><small>Copy one of your club's tournaments</small></button>
    {open && <TnSheet title="Start from a past event" onClose={() => setOpen(false)}>
      {!events ? <p className="tn-empty">Loading your club's events…</p> : !events.length ? <p className="tn-empty"><Trophy size={18} /> No earlier tournaments yet.</p> : <>
        <p className="tn-sheet-intro">The new draft gets the same course, rules, rounds, flights and series. Entries and results don't carry over.</p>
        <label className="tn-field"><span>Event</span><select value={pick} onChange={(e) => choose(e.target.value)}><option value="">Choose…</option>{events.map((e) => <option key={e.code} value={e.code}>{e.name}{e.startsAt ? ` · ${fmtWhen(e.startsAt, { time: false })}` : ""}</option>)}</select></label>
        {pick && <><label className="tn-field"><span>Name</span><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
          <label className="tn-field"><span>Date and first tee time</span><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label></>}
      </>}
      {err && <p className="tn-err" role="alert">{err}</p>}
      <div className="tn-sheet-acts"><button className="tn-btn ghost" onClick={() => setOpen(false)}>Back</button><button className="tn-btn primary" disabled={busy || !pick || !name.trim()} onClick={go}>{busy ? "Creating…" : "Create draft"}</button></div>
    </TnSheet>}
  </>;
}
