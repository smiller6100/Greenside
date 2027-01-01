// Ryder Cup HUB — the one screen a golfer, captain, commissioner or spectator lands on.
//   1. Headline board (CupScoreboard): confirmed score big, projection labelled, need-to-win line.
//   2. ONE personal next action: "Resume your match vs Cal & Dee — 2 DOWN thru 7" (one tap into the
//      existing live match view), or tee off / awaiting team / awaiting pairing / setup progress.
//   3. Session strip: every session with its phase and result; tap to switch.
//   4. Matches for that session as side-vs-side cards with prominent status; Teams; and You (record).
// Desktop/tablet: board + action on the left, matches on the right (no long scroll).
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Play, Users, Trophy, List, Crown, Settings, Smartphone, MapPin, Flag, Target, ShieldCheck } from "lucide-react";
import { MatchCard, StatusChip, TeamBadge, LiveStatus, markColor } from "../competition";
import CupScoreboard from "./CupScoreboard";
import Celebration, { alreadyCelebrated } from "./Celebration";
import { CupFinalSummary } from "./CupFinal"; // WS-CUPSTATS
import { matchStatus, fromSide, formatInfo, formatPoints as fp } from "../../lib/matchStatus";
import { cupStanding, sessionSummaries, currentSessionId, nextAction, setupSteps, matchResultFor, rosterIndex, namesOf, courseForSession, type SessionSummary } from "../../lib/cupState";
import { holeStats, addTally, emptyTally, missSideLine, type StatTally } from "../../lib/golfStats";
import type { MatchResult } from "../../lib/cup";
import { hcpText } from "../../lib/hcp";

type Props = {
  code: string; state: any; meId: string; isAdmin: boolean; captainTeam: "A" | "B" | null;
  onOpenMatch: (id: string) => void; onOpenCard: (id: string) => void; onSetup?: () => void;
  onManageSeat?: (id: string | null) => void; // WS-B: commissioner opens "Seats & devices" (focused on a golfer)
};

export default function CupHub({ code, state, meId, isAdmin, captainTeam, onOpenMatch, onOpenCard, onSetup, onManageSeat }: Props) {
  const byId = useMemo(() => rosterIndex(state), [state]);
  const results: MatchResult[] = useMemo(() => (state.matches || []).map((mt: any) => matchResultFor(state, mt, byId)), [state, byId]);
  const resOf = useMemo(() => new Map<string, MatchResult>((state.matches || []).map((mt: any, i: number) => [mt.id, results[i]])), [state, results]);
  const st = useMemo(() => cupStanding(state, results), [state, results]);
  const sums = useMemo(() => sessionSummaries(state, results), [state, results]);
  const curId = currentSessionId(sums);
  const [selSess, setSelSess] = useState<string | null>(null);
  const sessId = selSess && sums.some((s) => s.id === selSess) ? selSess : curId;
  const current = sums.find((s) => s.id === curId) || null;
  const me = byId[meId] || null;
  const [tab, setTabRaw] = useState<"matches" | "teams" | "you">("matches");
  // On a phone the tab content sits below the board: bring it into view when the golfer asks for it.
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const reveal = () => requestAnimationFrame(() => { const el = tabsRef.current; if (!el) return; const r = el.getBoundingClientRect(); if (r.top > window.innerHeight * 0.55) el.scrollIntoView({ block: "start", behavior: "auto" }); });
  const setTab = (t: "matches" | "teams" | "you") => { setTabRaw(t); reveal(); };
  const na = nextAction(state, meId, results);

  // One-shot celebrations: the Cup result, then the golfer's own latest won match.
  const [cel, setCel] = useState<{ key: string; title: string; sub?: string; color: string } | null>(null);
  useEffect(() => {
    if (cel) return;
    if (st.winner && st.winner !== "tie" && (st.complete || state.finalizedAt || st.clinchedBy)) {
      const key = `cup-${st.winner}-${st.retained ? "r" : "w"}`;
      if (!alreadyCelebrated(code, key)) { setCel({ key, title: `${state.teams[st.winner].name} ${st.retained ? "retain" : st.complete || state.finalizedAt ? "win" : "clinch"} the Cup`, sub: `${fp(st.banked.A)}–${fp(st.banked.B)}`, color: state.teams[st.winner].color }); return; }
    }
    if (me && me.team) {
      for (const mt of state.matches || []) {
        if (!(mt.sideA.includes(meId) || mt.sideB.includes(meId))) continue;
        const ms = matchStatus(resOf.get(mt.id)!);
        const side = mt.sideA.includes(meId) ? "A" : "B";
        if (ms.phase === "final" && ms.outcome === side && !alreadyCelebrated(code, `m-${mt.id}`)) {
          setCel({ key: `m-${mt.id}`, title: "Match won", sub: `${fromSide(ms, side).text} vs ${namesOf(side === "A" ? mt.sideB : mt.sideA, byId).join(" & ")}`, color: state.teams[side].color });
          return;
        }
      }
    }
  }, [st.winner, st.complete, results]); // eslint-disable-line react-hooks/exhaustive-deps

  const steps = isAdmin ? setupSteps(state) : [];
  const ready = steps.filter((s) => s.done).length;
  const nextStep = steps.find((s) => !s.done);

  const action = (() => {
    if (na.kind === "resume" || na.kind === "start") {
      const view = fromSide(na.status, na.side);
      const team = state.teams[na.side];
      return (
        <button className={`cuph-next is-${na.kind}`} onClick={() => onOpenMatch(na.matchId)} data-testid="cup-next">
          <span className="cuph-next-eyebrow">{na.kind === "resume" ? <><LiveStatus phase="live" label="Your match · live" /></> : <><Flag size={13} aria-hidden="true" /> Your match · up next</>}</span>
          <span className="cuph-next-h">{na.headline}</span>
          <span className="cuph-next-row">
            {na.kind === "resume" ? <StatusChip text={view.text} tone={view.tone} /> : <TeamBadge name={team.name} color={team.color} />}
            <span className="cuph-next-sub">{na.kind === "resume" ? `${na.status.detail}${na.partners.length ? ` · with ${na.partners.join(" & ")}` : ""}` : na.sub}</span>
          </span>
          <span className="cuph-next-cta">{na.kind === "resume" ? <><Play size={16} aria-hidden="true" /> Resume match</> : <><Play size={16} aria-hidden="true" /> Start match</>}<ChevronRight size={18} aria-hidden="true" /></span>
        </button>
      );
    }
    const setupLeft = steps.some((s) => !s.done && s.key !== "live" && s.key !== "finalize");
    if (isAdmin && nextStep && !state.finalizedAt && !setupLeft && st.started) {
      return (
        <button className="cuph-next is-setup" onClick={onSetup} data-testid="cup-next">
          <span className="cuph-next-eyebrow">{st.liveMatches ? <LiveStatus phase="live" label="Commissioner · live" /> : <><Settings size={13} aria-hidden="true" /> Commissioner</>}</span>
          <span className="cuph-next-h">{st.complete ? "Every match is final" : st.liveMatches ? `${st.liveMatches} match${st.liveMatches === 1 ? "" : "es"} in play` : "Between sessions"}</span>
          <span className="cuph-next-sub">{st.complete ? "Lock the results and crown the winner." : "Start sessions, correct a result, or finalize — all in setup."}</span>
          <span className="cuph-next-cta">{st.complete ? "Finalize the Cup" : "Manage the Cup"}<ChevronRight size={18} aria-hidden="true" /></span>
        </button>
      );
    }
    if (isAdmin && nextStep && !state.finalizedAt) {
      return (
        <button className="cuph-next is-setup" onClick={onSetup} data-testid="cup-next">
          <span className="cuph-next-eyebrow"><Settings size={13} aria-hidden="true" /> Commissioner · {ready} of {steps.length} ready</span>
          <span className="cuph-next-h">{nextStep.label}</span>
          <span className="cuph-progress" aria-hidden="true">{steps.map((s) => <i key={s.key} className={s.done ? "on" : ""} />)}</span>
          <span className="cuph-next-sub">{nextStep.status}</span>
          <span className="cuph-next-cta">Continue setup<ChevronRight size={18} aria-hidden="true" /></span>
        </button>
      );
    }
    if (na.kind === "spectator") return null;
    return (
      <div className="cuph-next is-quiet" data-testid="cup-next">
        <span className="cuph-next-eyebrow">{me?.team ? <TeamBadge name={state.teams[me.team].name} color={state.teams[me.team].color} /> : <><Users size={13} aria-hidden="true" /> {me ? me.name : "Following"}</>}</span>
        <span className="cuph-next-h">{na.headline}</span>
        <span className="cuph-next-sub">{na.kind === "all-done" ? recordLine(state, meId, resOf) : na.sub}</span>
      </div>
    );
  })();

  const sess = sums.find((s) => s.id === sessId) || null;
  const mine = (mt: any) => mt.sideA.includes(meId) || mt.sideB.includes(meId);
  const card = (mt: any) => <CupMatchCard key={mt.id} state={state} mt={mt} r={resOf.get(mt.id)!} byId={byId} mine={mine(mt)} onClick={() => onOpenMatch(mt.id)} />;

  return (
    <div className="cuph">
      {cel && <Celebration code={code} eventKey={cel.key} title={cel.title} sub={cel.sub} color={cel.color} onDone={() => setCel(null)} />}
      <div className="cuph-main">
        <CupScoreboard state={state} st={st} current={current} />
        {action}
        {(st.complete || state.finalizedAt) && (state.matches || []).length > 0 && <CupFinalSummary code={code} state={state} st={st} resOf={resOf} meId={meId} />}
        {sums.length > 1 && ( /* [CLEAN8] one session: the strip repeated the Matches session head (and left an empty half column) */
          <nav className="cuph-sessions" aria-label="Sessions">
            {sums.map((s) => <SessionChip key={s.id} s={s} state={state} on={s.id === sessId} onClick={() => { setSelSess(s.id); setTab("matches"); }} />)}
          </nav>
        )}
      </div>
      <div className="cuph-side">
        <div className="cuph-tabs" role="tablist" ref={tabsRef}>
          <button role="tab" aria-selected={tab === "matches"} className={tab === "matches" ? "is-on" : ""} onClick={() => setTab("matches")}><List size={15} aria-hidden="true" /> Matches</button>
          <button role="tab" aria-selected={tab === "teams"} className={tab === "teams" ? "is-on" : ""} onClick={() => setTab("teams")}><Users size={15} aria-hidden="true" /> Teams</button>
          {me && <button role="tab" aria-selected={tab === "you"} className={tab === "you" ? "is-on" : ""} onClick={() => setTab("you")}><Trophy size={15} aria-hidden="true" /> You</button>}
        </div>
        {tab === "matches" && (
          <div className="cuph-panel" role="tabpanel">
            {!sess ? (
              <p className="cuph-empty">{isAdmin ? "No sessions yet — add them in setup to build the weekend." : "The commissioner hasn't set the schedule yet."}</p>
            ) : (
              <>
                <SessionHead s={sess} state={state} />
                {(() => {
                  const ms = (state.matches || []).filter((m: any) => m.sessionId === sess.id);
                  if (!ms.length) return <p className="cuph-empty">No pairings yet for this session.</p>;
                  const order = (m: any) => { const r = resOf.get(m.id)!; return mine(m) ? 0 : r.holesPlayed > 0 && !r.final ? 1 : !r.final ? 2 : 3; };
                  return <div className="cuph-matches">{[...ms].sort((x, y) => order(x) - order(y)).map(card)}</div>;
                })()}
              </>
            )}
          </div>
        )}
        {tab === "teams" && <TeamsPanel state={state} byId={byId} meId={meId} isAdmin={isAdmin} captainTeam={captainTeam} onManageSeat={onManageSeat} />}
        {tab === "you" && me && <YouPanel state={state} meId={meId} me={me} resOf={resOf} byId={byId} onCard={onOpenCard} />}
      </div>
    </div>
  );
}

// "You went 2–0–1 · 2½ points for Eagles" — the personal result once a golfer's matches are done.
function recordLine(state: any, meId: string, resOf: Map<string, MatchResult>): string {
  let W = 0, L = 0, H = 0, pts = 0; let side: "A" | "B" | null = null;
  for (const mt of state.matches || []) {
    if (!(mt.sideA.includes(meId) || mt.sideB.includes(meId))) continue;
    const s: "A" | "B" = mt.sideA.includes(meId) ? "A" : "B"; side = s;
    const r = resOf.get(mt.id)!; const ms = matchStatus(r); pts += r.points[s] || 0;
    if (ms.phase === "final") { if (ms.outcome === "halved") H++; else if (ms.outcome === s) W++; else L++; }
  }
  return `You went ${W}–${L}–${H} · ${fp(pts)} point${pts === 1 ? "" : "s"} for ${side ? state.teams[side].name : "your team"}`;
}

function SessionChip({ s, state, on, onClick }: { s: SessionSummary; state: any; on: boolean; onClick: () => void }) {
  const res = s.phase === "complete" || s.phase === "live";
  return (
    <button className={`cuph-sc is-${s.phase} ${on ? "is-on" : ""}`} onClick={onClick} aria-pressed={on}>
      <span className="cuph-sc-top">{state.finalizedAt && s.phase !== "complete" ? <LiveStatus phase="final" label="Closed" /> : s.phase === "live" ? <LiveStatus phase="live" /> : s.phase === "complete" ? <LiveStatus phase="final" /> : <span className="cuph-sc-ph">{s.phase === "empty" ? "No pairings" : "Upcoming"}</span>}</span>
      <b className="cuph-sc-nm">{s.name}</b>
      <span className="cuph-sc-res">
        {res ? (
          <><i style={{ background: markColor(state.teams.A.color) }} />{fp(s.banked.A)}<em>–</em>{fp(s.banked.B)}<i style={{ background: markColor(state.teams.B.color) }} /></>
        ) : <>{s.formatLabel}{s.matches ? ` · ${s.matches}` : ""}</>}
      </span>
      {s.matches > 0 && <span className="cuph-sc-prog" aria-hidden="true"><span style={{ width: `${(s.final / s.matches) * 100}%` }} /></span>}
    </button>
  );
}

function SessionHead({ s, state }: { s: SessionSummary; state: any }) {
  const f = formatInfo(s.format);
  const tee = s.course?.tee || s.course?.teeName || null;
  const sessRaw = (state.sessions || []).find((x: any) => x.id === s.id);
  return (
    <div className="cuph-shead">
      <div className="cuph-shead-l">
        <b>{s.name}</b>
        <span>{s.name.toLowerCase().includes(f.label.toLowerCase()) ? f.rule : `${f.label} · ${f.rule}`}</span>{/* [CLEAN8] don't repeat a format the session name already says */}
      </div>
      <div className="cuph-shead-r">
        <span><MapPin size={12} aria-hidden="true" /> {s.courseName}{tee ? ` · ${tee} tees` : ""} · {s.holes} holes</span>
        <span>{s.final}/{s.matches} final{s.live ? ` · ${s.live} live` : ""}{sessRaw?.lockedScoring === "nassau" || (!sessRaw?.lockedScoring && state.scoring === "nassau" && s.holes > 9) ? " · Nassau (3 pts/match)" : ""}</span>
      </div>
    </div>
  );
}

export function CupMatchCard({ state, mt, r, byId, mine, onClick }: { state: any; mt: any; r: MatchResult; byId: Record<string, any>; mine?: boolean; onClick?: () => void }) {
  const ms = matchStatus(r);
  const short = (s: "A" | "B") => { const n = String(state.teams[s].name || ""); const w = n.trim().split(/\s+/); return w[0]?.toLowerCase() === "team" && w.length > 1 ? w.slice(1).join(" ") : n; };
  let text = ms.score, detail = ms.detail;
  if (ms.phase === "upcoming") { text = "vs"; detail = state.finalizedAt ? "Not played" : "Not started"; }
  else if (ms.phase === "live" && state.finalizedAt) detail = `Stopped · ${ms.detail}`;
  else if (ms.phase === "final") detail = ms.outcome === "halved" ? "Halved · ½ each" : `${short(ms.outcome as "A" | "B")} win${ms.nassau ? "" : ""}`;
  else if (ms.leader) detail = `${short(ms.leader)} · ${ms.detail}`;
  // WSF — a match that ended off the course says so (the same words on every board): stopped by the Cup's finalize, or conceded.
  if (ms.phase === "final" && (r.how === "stopped-halved" || r.how === "stopped-asis")) detail = `Stopped thru ${r.holesPlayed} · ${ms.outcome === "halved" ? "halved, ½ each" : `point to ${short(ms.outcome as "A" | "B")}`}`;
  if (ms.phase === "final" && r.how === "conceded" && ms.outcome !== "halved") detail = `${short(ms.outcome as "A" | "B")} win · conceded`;
  return (
    <MatchCard
      sides={[{ name: state.teams.A.name, color: state.teams.A.color, players: namesOf(mt.sideA, byId) }, { name: state.teams.B.name, color: state.teams.B.color, players: namesOf(mt.sideB, byId) }]}
      status={{ text, detail, leader: ms.leader === "A" ? 0 : ms.leader === "B" ? 1 : null, phase: ms.phase }}
      format={`${formatInfo(mt.format).label}${ms.nassau && ms.phase !== "upcoming" ? ` · F ${seg(ms, 0, short)} · B ${seg(ms, 1, short)} · O ${seg(ms, 2, short)}` : ""}`}
      mine={mine} onClick={onClick} testId={`cupmatch-${mt.id}`} />
  );
}
function seg(ms: any, i: number, short: (s: "A" | "B") => string) {
  const s = ms.nassau?.[i]?.status; if (!s || !s.started) return "—";
  if (!s.leader) return s.complete ? "½" : "AS";
  return `${short(s.leader)}${s.complete ? "" : ` ${s.margin} UP`}`;
}

function TeamsPanel({ state, byId, meId, isAdmin, captainTeam, onManageSeat }: any) {
  const pool = (state.roster || []).filter((p: any) => !p.team);
  const commish: any[] = state.commissioners || []; // [COMMISH] who runs this Cup (public)
  const isCm = (id: string) => commish.some((c) => "acct_" + c.acct === id);
  return (
    <div className="cuph-panel" role="tabpanel">
      <div className="cuph-teams">
        {(["A", "B"] as const).map((side) => {
          const t = state.teams[side];
          const members = (state.roster || []).filter((p: any) => p.team === side);
          return (
            <div key={side} className="cuph-team">
              <div className="cuph-team-h"><TeamBadge name={t.name} color={t.color} solid size="md" /><span>{members.length} golfer{members.length === 1 ? "" : "s"}{captainTeam === side ? " · you captain" : ""}</span></div>
              <ul>
                {members.map((p: any) => (
                  <li key={p.id} className={p.id === meId ? "is-me" : ""}>
                    <span className="cuph-pn">{state.captains?.[side] === p.id && <Crown size={12} aria-label="Captain" />}<span className="cuph-pnm">{byId[p.id]?.name}</span>{isCm(p.id) && <ShieldCheck size={12} className="cmx-badge" aria-label="Commissioner" />}{p.id === meId && <em>you</em>}</span>
                    <span className="cuph-ph">{hcpText(p)}</span>
                    {isAdmin && onManageSeat && (
                      <button className="cuph-rec" onClick={() => onManageSeat(p.id)} aria-label={`Seat and device for ${p.name}`}><Smartphone size={13} aria-hidden="true" /></button>
                    )}
                  </li>
                ))}
                {!members.length && <li className="cuph-none">No golfers yet</li>}
              </ul>
            </div>
          );
        })}
      </div>
      {commish.length > 0 && <p className="cuph-pool cmx-runby" data-testid="cup-runby"><ShieldCheck size={13} aria-hidden="true" /> Run by {commish.map((c) => c.name + (c.role === "lead" ? " (lead)" : "")).join(", ")}</p>}
      {pool.length > 0 && <p className="cuph-pool"><Users size={13} aria-hidden="true" /> {pool.length} waiting for a team: {pool.map((p: any) => p.name).join(", ")}</p>}
      {/* [CLEAN8] lost-device help lives in Seats & devices (its lead says what to do); one entry here instead of a hint */}
      {isAdmin && onManageSeat && <button className="cuph-seats" onClick={() => onManageSeat(null)}><Smartphone size={15} aria-hidden="true" /> Seats &amp; devices<span className="cuph-seats-sub">lost or new phone</span></button>}
    </div>
  );
}

function YouPanel({ state, meId, me, resOf, byId, onCard }: any) {
  const mineMs = (state.matches || []).filter((mt: any) => mt.sideA.includes(meId) || mt.sideB.includes(meId));
  let W = 0, L = 0, H = 0, pts = 0; let agg: StatTally = emptyTally();
  for (const mt of mineMs) {
    const side = mt.sideA.includes(meId) ? "A" : "B";
    const ms = matchStatus(resOf.get(mt.id));
    pts += resOf.get(mt.id).points[side] || 0;
    if (ms.phase === "final") { if (ms.outcome === "halved") H++; else if (ms.outcome === side) W++; else L++; }
    if (mt.format === "singles" || mt.format === "fourball") agg = addTally(agg, holeStats(courseForSession(state, mt.sessionId).holes, mt.scores?.[meId] || [], (mt.stats && mt.stats[meId]) || {}));
  }
  const hasStats = agg.fwAtt > 0 || agg.girElig > 0 || agg.puttsN > 0;
  return (
    <div className="cuph-panel" role="tabpanel">
      <div className="cuph-you">
        <div><b>{W}–{L}–{H}</b><span>Won–Lost–Halved</span></div>
        <div><b>{fp(pts)}</b><span>Points for {me.team ? state.teams[me.team].name : "your team"}</span></div>
        {hasStats && <div><b>{agg.puttsN ? agg.putts : "—"}</b><span><Target size={11} aria-hidden="true" /> Putts</span></div>}
      </div>
      {/* STATS-CI — fairway miss direction for the golfer's own-ball (singles / four-ball) Cup holes */}
      {agg.fwAtt > 0 && <p className="cuph-fw" data-testid="cup-fw-line"><b>Fairways {agg.fwHit} of {agg.fwAtt} ({Math.round((agg.fwHit / agg.fwAtt) * 100)}%)</b>{missSideLine(agg) ? <> · {missSideLine(agg)}</> : " · no misses"}<span> · own ball, par 4s &amp; 5s</span></p>}
      {mineMs.length ? <div className="cuph-matches">{mineMs.map((mt: any) => <CupMatchCard key={mt.id} state={state} mt={mt} r={resOf.get(mt.id)} byId={byId} mine onClick={() => onCard(mt.id)} />)}</div>
        : <p className="cuph-empty">No matches for you yet.</p>}
    </div>
  );
}
