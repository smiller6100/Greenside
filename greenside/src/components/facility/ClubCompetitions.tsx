// COURSE-COMP — Course Management > Tournaments / Leagues / Ryder Cup: the club's OWN competitions, run by its staff on
// the same engines golfers use (League, CupEvent, tournament). One console: a shared switch across the three, one row
// pattern, one create pattern, one boundary note. Lists come from the server, which lists only events whose record
// carries this club's facility owner marker — a golfer's private event at this course never appears here.
import { useRefresh } from "../../lib/refresh"; // [P15-REFRESH]
import { useEffect, useState, type ReactNode } from "react";
import { Trophy, Swords, Medal, Flag, Plus, Lock, AlertTriangle } from "lucide-react";
import { listClubCompetitions, clubCompsVersion, createClubLeague, openClubConsole, consoleErr, type ClubComp, type CompSummaryLeague, type CompSummaryCup } from "../../lib/facilityComp";
import { eventHash } from "../../lib/navRoutes"; // P13-NAV
import type { EventSection } from "./CmNav";
import { EventRow, type EventChipTone } from "../desk8/EventRow"; // [DESK8] one event row

export type CompSection = "tournaments" | "leagues" | "cups";

// Cached per club so the console re-renders (it re-creates sections on every poll) keep rows steady.
const CACHE = new Map<string, { at: number; ver: number; v: ClubComp[]; canManage: boolean }>();
export function useClubComps(orgId: string, tick = 0) {
  const c = CACHE.get(orgId);
  const [state, setState] = useState<{ list: ClubComp[] | null; canManage: boolean; err: string; known: boolean }>({ list: c ? c.v : null, canManage: c?.canManage ?? false, err: "", known: !!c }); // known: the server answered (an empty list is then a real zero)
  useEffect(() => {
    if (!orgId) return;
    let live = true;
    const hit = CACHE.get(orgId);
    if (hit && hit.ver === clubCompsVersion() && Date.now() - hit.at < 15000 && !tick) { setState({ list: hit.v, canManage: hit.canManage, err: "", known: true }); return; }
    const ver = clubCompsVersion();
    listClubCompetitions(orgId).then((d) => {
      if (!live) return;
      if (d.ok) { CACHE.set(orgId, { at: Date.now(), ver, v: d.competitions || [], canManage: !!d.canManage }); setState({ list: d.competitions || [], canManage: !!d.canManage, err: "", known: true }); }
      else setState((s) => ({ ...s, list: s.list || [], err: d.error === "offline" ? "You're offline. Showing the last list." : "Couldn't load the club's competitions." }));
    });
    return () => { live = false; };
  }, [orgId, tick]);
  useRefresh(async () => {
    const ver = clubCompsVersion(), d = await rereadComps(orgId);
    if (d.ok) { CACHE.set(orgId, { at: Date.now(), ver, v: d.competitions || [], canManage: !!d.canManage }); setState({ list: d.competitions || [], canManage: !!d.canManage, err: "", known: true }); } return !!d.ok;
  }, !!orgId);
  return state;
}
let asking: { id: string; p: ReturnType<typeof listClubCompetitions> } | null = null; // two parts of one screen share the read
const rereadComps = (id: string) => { if (asking?.id !== id) { const p = listClubCompetitions(id).finally(() => { asking = null; }); asking = { id, p }; } return asking!.p; };
export function forgetClubComps(orgId: string) { CACHE.delete(orgId); }

// The switch shared by the event sections (same place, same look in each).
export function CompSwitch({ cur, go, counts }: { cur: EventSection; go: (s: EventSection) => void; counts: Partial<Record<EventSection, number>> }) {
  const items: { id: EventSection; label: string; Icon: any }[] = [
    { id: "outings", label: "Outings", Icon: Flag }, // P13-NAV: the four formats side by side
    { id: "tournaments", label: "Tournaments", Icon: Medal }, { id: "leagues", label: "Leagues", Icon: Trophy }, { id: "cups", label: "Ryder Cup", Icon: Swords },
  ];
  return (
    <div className="cc-wrap-q">{/* [DESK8] container for the switch's width-based layout */}<div className="cc-switch" role="tablist" aria-label="Events">
      {items.map(({ id, label, Icon }) => (
        <button key={id} role="tab" aria-selected={cur === id} className={cur === id ? "on" : ""} onClick={() => go(id)}>
          <Icon size={15} /><span>{label}</span>{counts[id] ? <em>{counts[id]}</em> : null}
        </button>
      ))}
    </div></div>
  );
}

// Said once per competition section: what belongs here and what never does.
export function ScopeNote() {
  return <p className="cc-scope"><Lock size={13} /> Only competitions your club creates appear here. A golfer's private league, tournament or Ryder Cup played at your course stays private: choosing your course gives the club no access.</p>;
}

const fmtDay = (d: string) => { try { return new Date(d + "T12:00:00").toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }); } catch { return d; } };
const FORMAT: Record<string, string> = { net: "Net", gross: "Gross", stableford: "Stableford", match: "Match play" };

function leagueLine(s: CompSummaryLeague | null): { line: string; next: string | null; chip: { t: string; k: string } } {
  if (!s) return { line: "Status unavailable", next: null, chip: { t: "—", k: "off" } };
  const today = new Date().toISOString().slice(0, 10);
  if (!s.seasons) return { line: `${s.members} member${s.members === 1 ? "" : "s"}`, next: "Next: set up the first season", chip: { t: "Setup", k: "setup" } };
  const sea = s.season;
  const inSeason = !!sea && sea.start <= today && sea.end >= today;
  const ended = !!sea && sea.end < today;
  const line = [sea?.name, sea ? FORMAT[sea.format] || sea.format : null, `${s.members} member${s.members === 1 ? "" : "s"}`, `${s.events} week${s.events === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
  const next = s.next ? `Next: ${s.next.name ? s.next.name + " · " : ""}${fmtDay(s.next.date)}` : !s.events ? "Next: schedule the weekly events" : !s.members ? "Next: add the roster" : null;
  return { line, next, chip: ended ? { t: "Season over", k: "final" } : inSeason ? { t: "In season", k: "live" } : { t: "Upcoming", k: "ready" } };
}
function cupLine(s: CompSummaryCup | null): { line: ReactNode; next: string | null; chip: { t: string; k: string } } {
  if (!s) return { line: "Status unavailable", next: null, chip: { t: "—", k: "off" } };
  const pts = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.5$/, "½").replace(/^0½/, "½"));
  const teams = <span className="cc-teams"><i style={{ background: s.teams.A.color || "var(--pine)" }} />{s.teams.A.name} {pts(s.points.A)}<span aria-hidden> – </span>{pts(s.points.B)} {s.teams.B.name}<i style={{ background: s.teams.B.color || "var(--over)" }} /></span>;
  const next = s.phase === "setup" ? "Next: add golfers to the roster" : s.phase === "roster" ? "Next: build sessions and pairings" : s.phase === "ready" ? `${s.matches} match${s.matches === 1 ? "" : "es"} ready to play` : s.phase === "live" ? `${s.live} match${s.live === 1 ? "" : "es"} on the course` : null;
  const chip = s.phase === "final" ? { t: s.winner === "tie" ? "Tied" : s.winner ? `${s.teams[s.winner].name} win` : "Final", k: "final" } : s.phase === "live" ? { t: "Live", k: "live" } : s.phase === "ready" ? { t: "Ready", k: "ready" } : { t: "Setup", k: "setup" };
  return { line: s.matches ? teams : `${s.teams.A.name} v ${s.teams.B.name} · ${s.roster} golfer${s.roster === 1 ? "" : "s"}`, next, chip };
}

function CompRow({ c, orgId, canManage, onErr }: { c: ClubComp; orgId: string; canManage: boolean; onErr: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const d = c.type === "league" ? leagueLine(c.summary as CompSummaryLeague | null) : cupLine(c.summary as CompSummaryCup | null);
  const open = async () => {
    if (!canManage || busy) return;
    setBusy(true); onErr("");
    const r = await openClubConsole(orgId, c.type, c.code);
    setBusy(false);
    if (!r.ok) onErr(consoleErr(r.error));
  };
  const Icon = c.type === "league" ? Trophy : Swords;
  // [DESK8] the shared Course Management event row (same component as club tournaments and outings)
  return <EventRow icon={<Icon size={15} />} name={c.name || c.code} line={d.line} next={d.next} chip={{ t: d.chip.t, k: d.chip.k as EventChipTone }}
    readOnly={!canManage} busy={busy} onOpen={open} />;
}

function CompList({ orgId, kind, list, canManage, empty }: { orgId: string; kind: "league" | "cup"; list: ClubComp[] | null; canManage: boolean; empty: { title: string; sub: string } }) {
  const [err, setErr] = useState("");
  const rows = (list || []).filter((c) => c.type === kind);
  if (list === null) return <div className="cc-skel" aria-busy="true"><div /><div /></div>;
  return (
    <>
      {err && <p className="cc-err" role="alert"><AlertTriangle size={14} /> {err}</p>}
      {rows.length === 0
        ? <div className="cm-empty cc-empty"><div className="eic">{kind === "league" ? <Trophy size={22} /> : <Swords size={22} />}</div><p>{empty.title}</p><p className="s">{empty.sub}</p></div>
        : rows.map((c) => <CompRow key={c.code} c={c} orgId={orgId} canManage={canManage} onErr={setErr} />)}
      {!canManage && rows.length > 0 && <p className="cm-help">Event managers, administrators and the owner run club competitions. Your role can see their status.</p>}
    </>
  );
}

export function ClubLeagues({ orgId, canEvents }: { orgId: string; canEvents: boolean }) {
  const { list, canManage, err } = useClubComps(orgId);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [cerr, setCerr] = useState("");
  const create = async () => {
    const n = name.trim(); if (!n) { setCerr("Give the league a name."); return; }
    setBusy(true); setCerr("");
    const r = await createClubLeague(orgId, n);
    setBusy(false);
    if (!r.ok || !r.code) { setCerr(consoleErr(r.error)); return; }
    forgetClubComps(orgId);
    location.hash = eventHash("league", r.code, orgId);
  };
  return (
    <div className="cm-panel cc-panel">
      <div className="cc-head"><h3><Trophy size={15} /> Club leagues</h3>
        {canEvents && !creating && <button className="cm-btn primary sm" onClick={() => { setCreating(true); setCerr(""); }}><Plus size={15} /> New league</button>}</div>
      <p className="cc-lede">Season-long play: seasons, weekly events, flights, substitutes, weekly leaderboards and season standings. Golfers join with the league code or your invite link.</p>
      {creating && (
        <div className="cc-create" role="group" aria-label="New league">
          <label className="cm-field"><span className="cc-lab">League name</span>
            <input className="cm-input" value={name} autoFocus maxLength={60} placeholder="e.g. Tuesday Men's League" onChange={(e) => { setName(e.target.value); setCerr(""); }} onKeyDown={(e) => e.key === "Enter" && create()} /></label>
          <p className="cm-help">Next you set up the season (dates, scoring, flights), the weekly events and the roster.</p>
          {cerr && <p className="cc-err" role="alert"><AlertTriangle size={14} /> {cerr}</p>}
          <div className="cc-acts"><button className="cm-btn ghost sm" onClick={() => { setCreating(false); setName(""); setCerr(""); }} disabled={busy}>Cancel</button>
            <button className="cm-btn primary sm" onClick={create} disabled={busy}>{busy ? "Creating…" : "Create and set up"}</button></div>
        </div>
      )}
      {err && <p className="cc-err">{err}</p>}
      <CompList orgId={orgId} kind="league" list={list} canManage={canManage && canEvents}
        empty={{ title: "No club leagues yet.", sub: canEvents ? "Create one to run a season with weekly events and standings." : "Your event managers create club leagues here." }} />
    </div>
  );
}

export function ClubCups({ orgId, canEvents }: { orgId: string; canEvents: boolean }) {
  const { list, canManage, err } = useClubComps(orgId);
  return (
    <div className="cm-panel cc-panel">
      <div className="cc-head"><h3><Swords size={15} /> Club Ryder Cups</h3>
        {canEvents && <a className="cm-btn primary sm" href={`#/cup-club/${orgId}`} style={{ textDecoration: "none" }}><Plus size={15} /> New Ryder Cup</a>}</div>
      <p className="cc-lede">Two teams, match play sessions (four-ball, foursomes, singles), live match status and a running Cup score. Your staff run teams, pairings, scoring corrections and the final result.</p>
      {err && <p className="cc-err">{err}</p>}
      <CompList orgId={orgId} kind="cup" list={list} canManage={canManage && canEvents}
        empty={{ title: "No club Ryder Cups yet.", sub: canEvents ? "Create one for a member-guest, a club match or a junior vs senior day." : "Your event managers create club Ryder Cups here." }} />
    </div>
  );
}

// The counts for the switch + overview, from the same list.
export function compCounts(list: ClubComp[] | null, tournaments: number): Partial<Record<CompSection, number>> {
  const l = list || [];
  return { tournaments, leagues: l.filter((c) => c.type === "league").length, cups: l.filter((c) => c.type === "cup").length };
}
