// Tournaments — golfer + organizer screens (T0/T1/T2).
//   #/tournaments                 hub: join with a code, my tournaments, organize (clubs where I'm staff)
//   #/tournaments/new/<orgId>     setup (three decisions; everything else under More options)
//   #/t/<CODE>                    the event: identity, my entry (register → group/tee time → ONE-tap start/resume),
//                                 leaderboard (live provisional / official), groups, and Manage for staff.
// Play happens in the everyday Round screen (#/r/<CODE>) — the tournament round IS a GolfRound round.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import GsLoading from "../components/GsLoading"; // LOAD9
import { ChevronLeft, Trophy, Plus, ChevronRight, Flag, Clock, Users, MapPin, Play, RotateCcw, CheckCircle2, AlertTriangle, LogIn, Hash, Building2, PauseCircle, CircleSlash, ShieldCheck, UserCheck, Lock } from "lucide-react";
import { getAccount, authHeaders, golfName } from "../lib/account";
import { useHandicap } from "../lib/handicap";
import { isPreStart, isOfficial, isLive, fmtRelPar, fmtHcp, parseIndex, HCP_SOURCE_LABEL, ROUND_STATUS_LABEL, type TourConfig } from "../lib/tournament";
import { fmtToPar } from "../lib/golf";
import { CompetitionHeader } from "../components/competition";
import { getTournament, registerTournament, playTournament, tourSelf, createTournament, tourAdmin, rememberTournament, knownTournaments, errText, fmtWhen, staffOnlyView, forgetTournament, type TourView, type KnownTour } from "../lib/tournamentApi";
import { StatusChip, TnSheet, Seg } from "../components/tournament/TourPrimitives";
import TourLeaderboard, { useMyRow } from "../components/tournament/TourLeaderboard";
// TOUR7b — the organizer's tools (setup form, Manage console and its pairing/share/bracket-setup sheets) load as their
// own chunk: golfers and code holders never parse them. Staff fetch it as soon as the event says they are staff.
const loadManage = () => import("../components/tournament/TourManage");
const TourManage = lazy(loadManage);
const TourSetup = lazy(() => import("../components/tournament/TourSetup"));
import { BoardSwitch, GroupCard, PastEventStart } from "../components/tournament/TourExtras";
// WS-T5: match play knockout, team boards, name consent and the guest series pass
import Bracket, { MyMatch } from "../components/tournament/Bracket";
import TeamBoard from "../components/tournament/TeamBoard";
import { tourConsent, linkSeriesPass } from "../lib/tournamentApi";
import { goTourBack, tourBackTarget } from "../components/tournament/OrgTournaments"; // T6 — Back returns to Course management when opened from there
import { useSpectLive } from "../lib/useSpectLive"; // SPECT — live board socket
import { PRIVATE_ORG } from "../lib/tournamentApi"; import { privateToursAvailable } from "../lib/facilityComp"; // COURSE-COMP

function route(): { kind: "hub" } | { kind: "new"; orgId: string } | { kind: "event"; code: string } {
  const h = location.hash;
  let m = h.match(/^#\/t\/([A-Za-z0-9]{3,12})/); if (m) return { kind: "event", code: m[1].toUpperCase() };
  m = h.match(/^#\/tournaments\/new\/([A-Za-z0-9_-]+)/); if (m) return { kind: "new", orgId: m[1] };
  return { kind: "hub" };
}

export default function Tournament() {
  const [r, setR] = useState(route);
  useEffect(() => { const on = () => setR(route()); window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on); }, []);
  return (
    <div className="gs"><div className="frame home tn-frame">
      {r.kind === "event" ? <EventScreen key={r.code} code={r.code} /> : r.kind === "new" ? <NewScreen orgId={r.orgId} /> : <Hub />}
    </div></div>
  );
}

// WSF — a golfer (anyone who is not staff or the organizer of THIS event) always goes back to Tournaments. The
// "opened from Course management" marker is a staff convenience; on a shared device it can outlive the staff
// session, and it must never send an ordinary golfer into Course management.
const goHubBack = () => { try { sessionStorage.removeItem("gs:tour:from"); } catch { /* */ } location.hash = "#/tournaments"; };
function Head({ title, back, right }: { title: string; back: () => void; right?: React.ReactNode }) {
  return <header className="dash-head tn-head"><button className="backbtn" onClick={back} aria-label={back === goTourBack ? `Back to ${tourBackTarget().label}` : back === goHubBack ? "Back to Tournaments" : "Back"}><ChevronLeft size={20} /></button><h2>{title}</h2>{right || <span />}</header>;
}

// ---------------------------------------------------------------- hub
function Hub() {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [mine, setMine] = useState<KnownTour[]>(knownTournaments);
  const [orgs, setOrgs] = useState<{ orgId: string; name: string; role: string; events: { code: string; name: string; startsAt?: number; status?: string }[] }[]>([]);
  const signedIn = !!getAccount();
  const [privOk, setPrivOk] = useState(false); // COURSE-COMP — private tournaments only where tournaments are open
  useEffect(() => { if (signedIn) privateToursAvailable().then(setPrivOk); }, [signedIn]);
  useEffect(() => { try { sessionStorage.removeItem("gs:tour:from"); } catch { /* */ } }, []); // T6 — opened from the hub: Back goes to the hub
  useEffect(() => {
    let live = true;
    (async () => {
      // refresh status of remembered tournaments
      const list = knownTournaments().slice(0, 12);
      const upd = await Promise.all(list.map(async (k) => { const v = await getTournament(k.code); if (v.ok && staffOnlyView(v as TourView)) { forgetTournament(k.code); return null; } /* CTX9: staff-only club view leaves My tournaments */ return v.ok ? { ...k, name: (v as TourView).cfg.name, startsAt: (v as TourView).cfg.startsAt, status: (v as TourView).status } : k; }));
      if (live) setMine(upd.filter(Boolean) as KnownTour[]);
      if (!signedIn) return;
      try {
        const me: any = await (await fetch("/api/account/me", { headers: authHeaders() })).json();
        const os = await Promise.all((me.orgs || []).map(async (o: any) => {
          const g: any = await (await fetch(`/api/org/${encodeURIComponent(o.orgId)}/get`, { headers: authHeaders() })).json().catch(() => ({}));
          if (!g.ok) return null;
          const evs = (g.events || []).filter((e: any) => e.type === "tournament").slice(0, 12);
          const withStatus = evs.map((e: any) => ({ code: e.code, name: e.name, startsAt: e.startsAt })); // CTX9: counted only; listed in Course Management
          return { orgId: o.orgId, name: g.org?.name || o.name, role: g.role, events: withStatus };
        }));
        if (live) setOrgs(os.filter(Boolean).filter((o: any) => ["owner", "admin", "manager", "proshop", "viewer"].includes(o.role)) as any);
      } catch { /* offline */ }
    })();
    return () => { live = false; };
  }, [signedIn]);
  const join = () => { const c = code.trim().toUpperCase(); if (!/^[A-Z0-9]{3,12}$/.test(c)) { setErr("Enter the tournament code from your organizer."); return; } location.hash = `#/t/${c}`; };
  return (
    <>
      <Head title="Tournaments" back={() => { location.hash = ""; }} />
      <div className="panel tn-hub">
        <section className="tn-card tn-join">
          <h3><Hash size={17} /> Join a tournament</h3>
          <div className="tn-join-row">
            <input aria-label="Tournament code" value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setErr(""); }} onKeyDown={(e) => e.key === "Enter" && join()} placeholder="Code" maxLength={12} autoCapitalize="characters" autoComplete="off" />
            <button className="tn-btn primary" onClick={join}>Open</button>
          </div>
          {err && <p className="tn-err" role="alert">{err}</p>}
        </section>
        {mine.length > 0 && (
          <section className="tn-card"><h3>My tournaments</h3>
            <ul className="tn-list">{mine.map((t) => <TourLink key={t.code} code={t.code} name={t.name} startsAt={t.startsAt} status={t.status} />)}</ul>
          </section>
        )}
        {signedIn && privOk && (
          <section className="tn-card cc-priv-card">{/* COURSE-COMP — golfer-organized */}
            <div className="tn-card-head"><h3><Lock size={17} /> Organize for friends</h3>
              <button className="tn-btn primary sm" onClick={() => { location.hash = `#/tournaments/new/${PRIVATE_ORG}`; }}><Plus size={15} /> Private tournament</button></div>
            <p className="tn-empty">A private event you run for your group. The course you play doesn't get access to it.</p>
          </section>
        )}
        {orgs.map((o) => (
          <section key={o.orgId} className="tn-card">
            <div className="tn-card-head"><h3><Building2 size={17} /> {o.name}</h3>
              {["owner", "admin", "manager"].includes(o.role) && <button className="tn-btn primary sm" onClick={() => { location.hash = `#/tournaments/new/${o.orgId}`; }}><Plus size={15} /> New tournament</button>}
            </div>
            {/* CTX9 — club events are run (and listed) in Course Management, not in this personal hub */}
            <button className="tn-li ctx9-cmlink" onClick={() => { try { sessionStorage.setItem("gs:cm:return", "tournaments"); } catch { /* */ } location.hash = "#/org"; }}>
              <span><b>Club tournaments</b><small>{o.events.length ? `${o.events.length} in Course Management` : "Run in Course Management"}</small></span><ChevronRight size={18} />
            </button>
          </section>
        ))}
        {!mine.length && !orgs.length && <p className="tn-empty center"><Trophy size={22} /><br />Your organizer shares a code or link. {signedIn ? "" : "Sign in to keep results in your history."}</p>}
      </div>
    </>
  );
}
function TourLink({ code, name, startsAt, status }: { code: string; name: string; startsAt: number | null; status?: any }) {
  return (
    <li><button className="tn-li" onClick={() => { location.hash = `#/t/${code}`; }}>
      <span><b>{name || code}</b><small>{startsAt ? fmtWhen(startsAt) : "Date to be set"}</small></span>
      {status ? <StatusChip status={status} /> : null}<ChevronRight size={18} />
    </button></li>
  );
}

// COURSE-COMP — who runs this event, said once on the hero: a golfer's private event or a club event.
function OwnerChip({ v }: { v: TourView }) {
  if (v.owner?.kind === "golfer") return <span className="tn-chip cc-own-chip" title="Organized by a golfer. The course it is played at has no access to it."><Lock size={12} /> {v.organizer ? "Private · you organize" : "Private event"}</span>;
  return null;
}

// ---------------------------------------------------------------- create
function NewScreen({ orgId }: { orgId: string }) {
  const priv = orgId === PRIVATE_ORG; // COURSE-COMP — golfer-organized
  return (
    <>
      <Head title={priv ? "New private tournament" : "New tournament"} back={goTourBack} />
      <div className="panel">
        <p className="tn-lede">{priv ? "For your group: name it, pick the date and the course. You run it — choosing a course doesn't give that course any access to your event." : "Name it, pick the date and the course — the rest has sensible defaults. Start from a format or one of your past events to reuse its setup."}</p>
        <Suspense fallback={<p className="tn-empty">Loading…</p>}><TourSetup templates extraStart={priv ? undefined : <PastEventStart orgId={orgId} />} submitLabel="Publish and open registration" draftLabel="Save draft" onCancel={goTourBack}
          onSubmit={async (cfg: TourConfig, publish: boolean) => {
            const r = await createTournament(orgId, cfg);
            if (!r.ok || !r.code) return errText(r.error);
            if (publish) { const p = await tourAdmin(orgId, r.code, { action: "publish" }); if (!p.ok) { location.hash = `#/t/${r.code}`; return null; } }
            if (priv) rememberTournament({ code: r.code, name: cfg.name, startsAt: cfg.startsAt }); // CTX9: a club event is listed in Course Management
            location.hash = `#/t/${r.code}`; return null;
          }} /></Suspense>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- event
type Tab = "board" | "groups" | "manage";
function EventScreen({ code }: { code: string }) {
  const [v, setV] = useState<TourView | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab | null>(null);
  const seq = useRef(0);
  const load = useCallback(async (fresh?: boolean) => {
    const my = ++seq.current;
    const d = await getTournament(code, { fresh: !!fresh }); // SPECT: repeat reads are conditional (304)
    if (my !== seq.current) return;
    if (!d.ok) { setErr(errText((d as any).error)); return; }
    const tv = d as TourView;
    // A round code (e.g. CODER2 from the Round screen) resolves server-side to its parent: show the parent's URL.
    if (tv.code && tv.code !== code) { location.replace(`#/t/${tv.code}`); return; }
    setErr(""); setV(tv);
    if (staffOnlyView(tv)) forgetTournament(code); else rememberTournament({ code, name: tv.cfg.name, startsAt: tv.cfg.startsAt, status: tv.status }); // CTX9
  }, [code]);
  useEffect(() => { load(); }, [load]);
  // SPECT — live refresh while play is on or registration is open: one socket pushes the board when it changes
  // (paused while the page is hidden; nothing at all for finished or not-yet-open events). Without a ticket (an older
  // server) it falls back to the previous light polling, now conditional (304 when unchanged).
  const ticket = useRef<{ t: string; exp: number } | null>(null); ticket.current = v?.live || ticket.current;
  const liveOn = !!v && (isLive(v.status) || v.status === "registration");
  const live = useSpectLive<TourView>({
    path: liveOn && v?.live ? `/api/tournament/${encodeURIComponent(v.code)}/live` : null,
    protocols: () => (ticket.current && ticket.current.exp > Date.now() + 5000 ? ["gs2-spect.1", "t." + ticket.current.t] : null),
    onData: (d) => { if (d && (d as any).ok) { seq.current++; setV((prev) => ({ ...d, live: prev?.live, role: prev?.role ?? d.role, canManage: prev?.canManage ?? d.canManage, canBoard: prev?.canBoard ?? d.canBoard, owner: (prev as any)?.owner, organizer: (prev as any)?.organizer } as TourView)); } },
    refresh: () => load(true), pollMs: !liveOn ? 0 : v && isLive(v.status) ? 15000 : 45000, stop: !liveOn,
  });
  const defaultTab: Tab = v && (isLive(v.status) || isOfficial(v.status)) ? "board" : v && v.canManage && isPreStart(v.status) ? "manage" : "groups";
  const cur = tab || defaultTab;
  const myPid = v?.me?.pid || null;

  if (!v) return (<><Head title="Tournament" back={goTourBack} /><div className="panel">{err ? <p className="tn-empty center"><AlertTriangle size={22} /><br />{err}</p> : <GsLoading label="Opening tournament" home onRetry={() => load()} />}</div></>); /* LOAD9 */
  const course = v.frozen?.course || v.cfg.course;
  const fmt = v.frozen?.format || v.cfg.format;
  const allowance = v.frozen?.allowance ?? v.cfg.allowance;
  const staffView = !!v.role || !!v.organizer; // COURSE-COMP — a private event's organizer runs it like staff
  if (staffView) void loadManage(); // TOUR7b: staff prefetch the Manage chunk (idempotent: the module loads once)
  const curR = v.rounds?.[v.cur - 1];
  // WS-T5: the committee records match results straight from the bracket on the leaderboard tab.
  const staffAct = async (body: Record<string, unknown>): Promise<string | null> => { const r = await tourAdmin(v.orgId || "", v.code, body); if (!r.ok) return errText(r.error); await load(); return null; };
  return (
    <>
      <Head title="Tournament" back={staffView ? goTourBack : goHubBack} />
      <div className="panel tn-event">
        <section className="tn-hero" aria-label="Tournament">
          <CompetitionHeader
            eyebrow={<span className="tn-hero-top"><StatusChip status={v.status} conn={isLive(v.status) ? live.status : undefined} round={curR ? { n: v.cur, of: v.rounds.length, status: curR.status } : null} /* [DESK8] #23 */ />{v.multi && (isOfficial(v.status) || isPreStart(v.status) ? <span className="tn-chip tn-chip-pre">{((n) => `${n} round${n === 1 ? "" : "s"}`)(v.rounds.filter((r) => r.status !== "cancelled" || !isOfficial(v.status)).length) /* [P8-INTEG] redundancy 20: never "1 rounds" */}</span> : <span className="tn-chip tn-chip-pre">Round {v.cur} of {v.rounds.length}{curR && curR.status !== "live" && !isPreStart(v.status) && !isOfficial(v.status) ? ` · ${ROUND_STATUS_LABEL[curR.status]}` : ""}</span>)}{v.env === "test" && <span className="tn-sandbox">Sandbox</span>}<OwnerChip v={v} /></span>}
            title={v.cfg.name}
            meta={<span className="tn-hero-meta">
              <span><Clock size={14} /> {v.cfg.startsAt ? fmtWhen(v.cfg.startsAt) : "Date to be set"}{v.multi && v.rounds[v.rounds.length - 1]?.startsAt ? ` – ${fmtWhen(v.rounds[v.rounds.length - 1].startsAt, { time: false })}` : ""}</span>
              {course && (multiCourse(v) && (isOfficial(v.status) || isPreStart(v.status))
                ? <span><MapPin size={14} /> {multiCourse(v)}</span>
                : <span><MapPin size={14} /> {curR?.course && v.multi ? `${curR.course.name}${curR.course.teeName ? ` · ${curR.course.teeName}` : ""}` : `${course.name}${course.teeName ? ` · ${course.teeName}` : ""}`} · {course.holeNums.length} holes</span>)}
            </span>} />
          <p className="tn-hero-facts">
            {v.match ? <span>Match play knockout · {v.match.rule.method === "gross" ? "gross" : `${v.match.rule.allowance}% handicap`}</span>
              : v.team ? <span>{v.team.label} · {fmt === "both" ? "Gross + Net" : fmt === "net" ? "Net" : "Gross"}</span>
              : <span>{v.multi ? `${v.rounds.length}-round ` : ""}{fmt === "both" ? "Gross + Net" : fmt === "net" ? "Net" : "Gross"} stroke play{fmt !== "gross" ? ` · ${allowance}% handicap${v.frozen ? ", locked" : ""}` /* WHS8: the allowance is locked once play starts */ : ""}</span>}
            <span><Users size={14} /> {v.counts.entered}{v.cfg.capacity ? ` / ${v.cfg.capacity}` : ""} golfers{v.counts.waitlist && isPreStart(v.status) ? ` · ${v.counts.waitlist} waiting` : ""}</span>
            {(v.frozen?.flights || v.cfg.flights).length > 0 && <span>{(v.frozen?.flights || v.cfg.flights).length} flights</span>}
            {v.start && v.start.type !== "tee" && <span>{v.start.type === "shotgun" ? "Shotgun start" : "Two-tee start"}{v.start.waves === 2 ? " · two waves" : ""}</span>}
            {v.skins && <span>{v.skins.competition === "net" ? "Net" : "Gross"} skins</span>}
            {v.series && <span>{v.series}</span>}
            {v.cutText && <span>{v.cutText}</span>}
          </p>
        </section>
        {v.status === "suspended" && <div className="tn-banner warn" role="status"><PauseCircle size={18} /><span><b>Play suspended</b> — {v.suspended?.reason}. Scoring resumes when the committee restarts play.</span></div>}
        {v.status === "cancelled" && <div className="tn-banner off" role="status"><CircleSlash size={18} /><span><b>Cancelled</b> — {v.cancelled?.reason}</span></div>}
        {v.multi && !isOfficial(v.status) && v.status !== "cancelled" && !isPreStart(v.status) && curR && curR.status === "complete" && <div className="tn-banner warn" role="status"><Flag size={18} /><span><b>Round {curR.n} complete</b>{v.cur < v.rounds.length ? ` — round ${v.cur + 1}${v.rounds[v.cur]?.startsAt ? ` starts ${fmtWhen(v.rounds[v.cur].startsAt)}` : " is next"}.` : "."}{v.cutRule && v.cutRule.after === curR.n ? " The cut has been made." : ""}</span></div>}
        {v.shortRule?.length > 0 && !isOfficial(v.status) && <div className="tn-banner warn" role="status"><AlertTriangle size={18} /><span>{v.shortRule.join(" ")}</span></div>}

        <div className={"tn-cols" + (v.me || !(v.status === "cancelled" || isOfficial(v.status) || (staffView && !v.regOpen)) ? "" : " solo")}>
          <aside className="tn-aside">
            <MyEntry v={v} reload={load} />
          </aside>
          <main className="tn-main">
            <div className="tn-tabs" role="tablist" aria-label="Tournament sections">
              <button role="tab" aria-selected={cur === "board"} className={cur === "board" ? "on" : ""} onClick={() => setTab("board")}><Trophy size={15} /> Leaderboard</button>
              <button role="tab" aria-selected={cur === "groups"} className={cur === "groups" ? "on" : ""} onClick={() => setTab("groups")}><Flag size={15} /> {isPreStart(v.status) ? "Tee times" : "Groups"}</button>
              {staffView && <button role="tab" aria-selected={cur === "manage"} className={cur === "manage" ? "on" : ""} onClick={() => setTab("manage")}><ShieldCheck size={15} /> Manage</button>}
            </div>
            {cur === "board" && v.match && <Bracket v={v} myPid={myPid} act={v.canManage ? staffAct : undefined} />}
            {cur === "board" && !v.match && v.team && !isPreStart(v.status) && <TeamOrSolo v={v} myPid={myPid} />}
            {cur === "board" && !v.match && !(v.team && !isPreStart(v.status)) && (isPreStart(v.status) && !v.boards.some((b) => b.rows.some((r) => r.thru)) ? <p className="tn-empty">The leaderboard goes live when play starts{v.cfg.startsAt ? ` (${fmtWhen(v.cfg.startsAt)})` : ""}.</p> : <BoardSwitch v={v}><TourLeaderboard v={v} myPid={myPid} /></BoardSwitch>)}
            {cur === "groups" && <>{v.multi && <Rounds v={v} />}<Groups v={v} myPid={myPid} /></>}
            {cur === "manage" && staffView && <Suspense fallback={<p className="tn-empty">Loading…</p>}><TourManage v={v} reload={load} /></Suspense>}
          </main>
        </div>
      </div>
    </>
  );
}

function Groups({ v, myPid }: { v: TourView; myPid: string | null }) {
  const [openG, setOpenG] = useState<string | null>(null);
  const ungrouped = v.field.filter((f) => !f.group && f.status === "active");
  if (!v.groups.length) return (
    <section className="tn-card">
      <p className="tn-empty">{isPreStart(v.status) ? "Groups and tee times are published before the event." : "No groups."}</p>
      {v.field.length > 0 && <><h4 className="tn-sub">Entered ({v.field.length})</h4><ul className="tn-names">{v.field.map((f) => <li key={f.pid} className={f.pid === myPid ? "mine" : ""}>{f.name}{f.pid === myPid ? <i className="tn-you">You</i> : null}</li>)}</ul></>}
    </section>
  );
  const canView = !isPreStart(v.status) && v.status !== "cancelled";
  return (
    <>
    {/* P11 — the start note is a full-width line ABOVE the group grid (it used to sit in a grid cell and push the
        cards out of order). The A/B sentence appears only when some hole actually has two groups. */}
    {v.start && v.start.type !== "tee" && <p className="tn-muted small tn-start-note">{v.start.summary}.{v.start.type === "shotgun" && v.groups.some((g) => /[AB]$/.test(String(g.start || ""))) ? " Where two groups share a hole, A tees off first and B follows once A has cleared it." : ""}</p>}
    <div className="tn-groups">
      {v.groups.map((g) => (
        <section key={g.group} className={"tn-grp" + (g.players.some((p) => p.pid === myPid) ? " mine" : "")} aria-label={`Group ${g.group}`}>
          <header><b>{g.match ? (g.match.bye ? "Bye" : `Match ${g.group}`) : `Group ${g.group}`}</b><span><Clock size={13} /> {g.teeTime ? fmtWhen(g.teeTime, { date: false }) : "Time to be set"}{g.start ? ` · ${startText(g.start, v)}` : ""}</span></header>
          {g.teams && g.teams.length > 0 && v.team && <p className="tn-muted small t5-grp-teams">{g.teams.map((tm) => v.team!.teams.find((x) => x.id === tm.id)?.name || tm.id).join(" v ")}</p>}
          <ul>{g.players.map((p) => <li key={p.pid}><span>{p.name}{p.pid === myPid ? <i className="tn-you">You</i> : null}</span><small>{p.checkedIn ? <span className="tn-in"><UserCheck size={13} /> In</span> : null}{(v.frozen?.format || v.cfg.format) !== "gross" ? <span>HCP {fmtHcp(p.playingHcp)}</span> : null}</small></li>)}</ul>
          {canView && <button className="tn-link tn-grp-open" aria-expanded={openG === g.group} onClick={() => setOpenG(openG === g.group ? null : g.group)}>{openG === g.group ? "Hide card" : "View card"}</button>}
          {canView && openG === g.group && <GroupCard v={v} group={g} myPid={myPid} />}
        </section>
      ))}
    </div>
    {ungrouped.length > 0 && <p className="tn-wait">Not yet placed: {ungrouped.map((u) => u.name).join(", ")}</p>}
    </>
  );
}
// "Hole 10", "Hole 4 (A)" for a shotgun start; nothing for an ordinary first-tee start.
function startText(label: string, v: TourView): string {
  const m = String(label).match(/^(\d+)([A-D])?$/); if (!m) return "";
  if (!m[2] && Number(m[1]) === (v.firstHole ?? 1) && v.start?.type === "tee") return `Hole ${m[1]}`;
  return m[2] ? `Hole ${m[1]} (${m[2]})` : `Hole ${m[1]}`;
}
// One line for an event played on more than one course: "Wanaki (R1) · Cedar Ridge (R2)".
function multiCourse(v: TourView): string | null {
  const cs = v.courses || []; if (cs.length < 2) return null;
  const names = Array.from(new Set(cs.map((c) => c.name)));
  if (names.length < 2) return null;
  return names.map((n) => `${n} (${cs.filter((c) => c.name === n).map((c) => `R${c.n}`).join(", ")})`).join(" · ");
}

// ---------------------------------------------------------------- my entry (the golfer journey)
function MyEntry({ v, reload }: { v: TourView; reload: () => Promise<void> }) {
  const acct = getAccount();
  const [myIndex, setMyIndex] = useState<number | null>(null);
  const [name, setName] = useState(() => (acct ? golfName() || acct.name || "" : ""));
  const [idx, setIdx] = useState<string>("");
  useEffect(() => { if (idx === "" && myIndex != null) setIdx(String(myIndex)); }, [myIndex]); // eslint-disable-line react-hooks/exhaustive-deps
  const prefill = acct && v.cfg.format !== "gross" ? <HcpPrefill onIndex={setMyIndex} /> : null;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [confirmWd, setConfirmWd] = useState(false);
  const [asGuest, setAsGuest] = useState(false);
  const [staffOpen, setStaffOpen] = useState(false);
  const [more, setMore] = useState(false); // TOUR7b: live entry card: details one tap away
  const me = v.me;
  const { row, board } = useMyRow(v, me?.pid || null);
  const curR = v.rounds?.[v.cur - 1];
  const holes = (curR?.count || curR?.course?.holes || (v.frozen?.course || v.cfg.course)?.holeNums.length || 18);
  const thru = me?.scores ? Object.keys(me.scores).length : 0;
  const run = async (fn: () => Promise<any>) => { setBusy(true); setMsg(""); const r = await fn(); setBusy(false); if (r && r.ok === false) setMsg(errText(r.error)); else await reload(); return r; };
  const roundStartAt = v.rounds?.[v.cur - 1]?.startsAt ?? v.cfg.startsAt;
  const startOfDay = roundStartAt ? Date.now() >= roundStartAt - 12 * 3600000 : false;
  const group = me?.group ? v.groups.find((g) => g.group === me.group) : null;
  const partners = group ? group.players.filter((p) => p.pid !== me!.pid) : [];
  // WS-T5: in a team event the entry card leads with the team's place; a knockout shows the match instead.
  const teamRow = v.team?.mine ? (v.team.boards.find((b) => b.competition === "net") || v.team.boards[0])?.rows.find((x) => x.id === v.team!.mine) || null : null;
  // WS-T5: a guest in a series event links this phone's series pass once, so their results add up across events.
  const linking = useRef(false);
  useEffect(() => {
    if (!v.series || !me || me.kind !== "guest" || me.seriesLinked || linking.current) return;
    linking.current = true; linkSeriesPass(v.code).then((r) => { if (r && r.ok) reload(); });
  }, [v.series, v.code, me?.kind, me?.seriesLinked]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!me) {
    if (v.status === "cancelled" || isOfficial(v.status)) return null;
    if (!v.regOpen && v.role) return null; // the committee isn't on the tee sheet: Manage is their view
    if (!v.regOpen && isLive(v.status)) return null; // SPECT — a visitor during play gets the board, not a closed-registration card
    if (!v.regOpen) return <section className="tn-card tn-me"><h3>Registration</h3><p className="tn-muted">{v.status === "draft" ? "Not open yet." : isLive(v.status) ? "Play is under way — ask the committee if you should be on the tee sheet." : "Registration is closed."}</p></section>;
    const guestOk = !acct && v.cfg.guests;
    // Staff manage the event; most don't play in it. Keep their own entry one quiet tap away.
    if (v.role && !staffOpen) return <section className="tn-card tn-me tn-me-staff"><span>Playing in this one too?</span><button className="tn-btn ghost sm" onClick={() => setStaffOpen(true)}>Enter yourself</button></section>;
    return (
      <section className="tn-card tn-me">
        <h3>Enter this tournament</h3>
        {(v.cfg.regClosesAt || v.eligibilityText) && <p className="tn-muted">{[v.eligibilityText ? `Open to: ${v.eligibilityText.charAt(0).toLowerCase()}${v.eligibilityText.slice(1)}.` : null, v.cfg.regClosesAt ? `Registration closes ${fmtWhen(v.cfg.regClosesAt)}.` : null].filter(Boolean).join(" ")}</p>}
        {!acct && !asGuest ? (
          <>
            <button className="tn-btn primary block" onClick={() => { location.hash = "#/profile"; }}><LogIn size={16} /> Sign in to enter</button>
            <p className="tn-muted small">Your result goes into your GS2 history and stats.</p>
            {guestOk && <button className="tn-btn ghost block" onClick={() => setAsGuest(true)}>Enter as a guest on this phone</button>}
          </>
        ) : (
          <>
            {prefill}
            {acct ? <p className="tn-who-line">Entering as <b>{name || acct.name}</b></p> : <label className="tn-field"><span>Your name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="name" /></label>}
            {v.cfg.format !== "gross" && <label className="tn-field"><span>Handicap index</span><input inputMode="decimal" value={idx} onChange={(e) => setIdx(e.target.value)} placeholder="e.g. 12.4, or +1.2" /><small className="tn-help">{myIndex != null ? "From your GS2 handicap estimate — change it to your official index if you have one. It's shown to the committee as GS2 estimate or self-reported." : "Self-reported — leave blank to play off scratch. Plus handicaps: type +2.1. The committee can adjust it."}</small></label>}
            <button className="tn-btn primary block" disabled={busy || (!acct && name.trim().length < 2)} onClick={() => run(() => registerTournament(v.code, (name || acct?.name || "").trim(), parseIndex(idx), myIndex != null && parseIndex(idx) === myIndex ? "gs2" : "self"))}>{busy ? "Entering…" : v.cfg.capacity && v.counts.entered >= v.cfg.capacity ? "Join the waitlist" : "Enter"}</button>
            {!acct && <p className="tn-muted small">Guest entries live on this phone only. Sign in instead to keep the result in your history.</p>}
          </>
        )}
        {msg && <p className="tn-err" role="alert">{msg}</p>}
      </section>
    );
  }

  const missedCut = !!(me.cut && me.cut.made === false);
  const canPlay = !me.wait && me.status === "active" && isLive(v.status) && (v.multi ? !!me.canScoreNow || (curR?.status === "suspended" && !missedCut) : true);
  const between = v.multi && isLive(v.status) && curR && (curR.status === "complete" || curR.status === "cancelled");
  const done = thru >= holes;
  // TOUR7b — while the golfer can play, the card leads with one summary line + the round button; the fact tiles,
  // partners, name consent and Withdraw sit behind "Details" so the board stays above the fold on a phone.
  const compact = canPlay && !me.wait && !isOfficial(v.status);
  const full = !compact || more;
  const posRow = teamRow && teamRow.thru > 0 ? teamRow : row && row.thru > 0 && !v.match ? row : null;
  const sum = compact ? [me.group ? `Group ${me.group}` : null, me.start && v.start && v.start.type !== "tee" ? startText(me.start, v) : null, v.multi ? `Round ${me.round || v.cur} of ${v.rounds.length}` : null, v.cfg.format !== "gross" ? `Hcp ${fmtHcp(me.playingHcp)}` : null].filter(Boolean).join(" · ") : "";
  return (
    <section className={"tn-card tn-me" + (canPlay ? " is-live" : "")} aria-label="My entry">
      <div className="tn-me-head"><h3>{me.wait ? "You're on the waitlist" : me.status !== "active" ? `Entry: ${STATUS_LABEL_ENTRY[me.status]}` : isOfficial(v.status) ? "Your result" : missedCut ? "Missed the cut" : "You're in"}</h3>{me.checkedIn && !isOfficial(v.status) && v.cfg.checkin !== "off" && <span className="tn-tag ok"><CheckCircle2 size={13} /> Checked in</span>}{me.cut?.made && !isOfficial(v.status) && <span className="tn-tag cut-made">Made the cut</span>}</div>
      {missedCut && !isOfficial(v.status) && <p className="tn-muted">You missed the cut after round {me.cut!.after}. Your round{me.cut!.after > 1 ? "s stay" : " stays"} in your history.</p>}
      {v.cfg.checkin === "require" && !me.checkedIn && !me.wait && me.status === "active" && !missedCut && (isLive(v.status) || isPreStart(v.status)) && <div className="tn-banner warn" role="status"><UserCheck size={16} /><span><b>Check in before you play.</b> Scores you enter are held on your phone until you're checked in for {v.multi ? `round ${v.cur}` : "the round"}.</span></div>}
      {me.status !== "active" && me.reason && <p className="tn-muted">{me.reason}</p>}
      {compact && <p className="tn-me-sum">{posRow && <b className="tn-me-pos">{teamRow && posRow === teamRow ? "Team " : ""}{posRow.posLabel || "–"} <small>{fmtRelPar(posRow)}</small></b>}<span>{sum}</span></p>}
      {!full ? null : me.wait ? <p className="tn-muted">{me.waitPos ? <><b>You're {me.waitPos === 1 ? "next" : `number ${me.waitPos}`} in line.</b> </> : null}If a place opens you're moved into the field automatically, in the order golfers joined.</p> : (
        <div className="tn-me-facts">
          {isOfficial(v.status) && row && row.thru > 0 ? <>
            <div className="hl"><span>Position</span><b>{row.posLabel || "–"}</b></div>
            <div><span>To par</span><b>{fmtRelPar(row)}</b></div>
            <div><span>{board?.competition === "gross" ? "Gross" : "Net"}</span><b>{v.multi ? row.strokes : board?.competition === "gross" ? row.gross : row.net}</b></div>
            {board?.flight && <div><span>Flight</span><b>{board.flight}</b></div>}
          </> : <>
            <div><span>Tee time</span><b>{me.teeTime ? fmtWhen(me.teeTime, { date: false }) : "To be published"}</b></div>
            <div><span>Group</span><b>{me.group ? `Group ${me.group}` : "—"}</b></div>
            {me.start && v.start && v.start.type !== "tee" && <div><span>Starting hole</span><b>{startText(me.start, v)}</b></div>}
            {v.multi && <div><span>Round</span><b>{me.round || v.cur} of {v.rounds.length}</b></div>}
            {v.cfg.format !== "gross" && <div><span>Handicap</span><b>{fmtHcp(me.playingHcp)}</b></div>}
            {teamRow && teamRow.thru > 0 ? <div className="hl"><span>Team</span><b>{teamRow.posLabel || "–"} <small>{fmtRelPar(teamRow)}</small></b></div>
              : row && row.thru > 0 && !v.match && <div className="hl"><span>Position</span><b>{row.posLabel || "–"} <small>{fmtRelPar(row)}</small></b></div>}
          </>}
        </div>
      )}
      {v.match && <MyMatch v={v} reload={reload} />}
      {v.team?.mine && <p className="tn-muted">Team: <b>{v.team.teams.find((x) => x.id === v.team!.mine)?.name || v.team.mine}</b></p>}
      {full && partners.length > 0 && !isOfficial(v.status) && <p className="tn-muted">Playing with {partners.map((p) => p.name).join(", ")}</p>}
      {canPlay && <button className="tn-btn primary block big" disabled={busy} onClick={() => run(() => playTournament(v.code))}>{thru > 0 ? <><RotateCcw size={18} /> {done ? "Open my scorecard" : `Resume round · thru ${thru}`}</> : <><Play size={18} /> Start round</>}</button>}
      {v.status === "suspended" && !me.wait && me.status === "active" && <button className="tn-btn ghost block" disabled={busy} onClick={() => run(() => playTournament(v.code))}><Play size={16} /> Open my scorecard</button>}
      {isPreStart(v.status) && !me.wait && <p className="tn-muted small">Your scorecard opens here when the committee starts the tournament.</p>}
      {isOfficial(v.status) && <p className="tn-muted small"><ShieldCheck size={13} /> Official result{acct ? " — saved to your History." : "."}</p>}
      {done && isLive(v.status) && !between && <p className="tn-muted small"><CheckCircle2 size={13} /> Card complete. {v.multi && v.cur < v.rounds.length ? "The committee closes the round, then the next round's tee times are published." : "Results become official when the committee finalizes."}</p>}
      {between && !missedCut && me.status === "active" && <p className="tn-muted small">Round {v.cur + 1} tee times are published when the committee starts the round{v.rounds[v.cur]?.startsAt ? ` (${fmtWhen(v.rounds[v.cur].startsAt)})` : ""}.</p>}
      {v.cfg.checkin !== "off" && !missedCut && !me.checkedIn && !me.wait && me.status === "active" && startOfDay && (isPreStart(v.status) || isLive(v.status)) && <button className="tn-btn ghost block" disabled={busy} onClick={() => run(() => tourSelf(v.code, "checkin"))}><UserCheck size={16} /> Check in</button>}
      {full && v.share?.names === "consent" && me.status === "active" && !me.wait && (
        <label className="t5-consent"><input type="checkbox" checked={!!me.showName} disabled={busy} onChange={(e) => run(() => tourConsent(v.code, e.target.checked))} /><span>Show my full name to everyone following the event <small>Otherwise others see your initials — on this page, the spectator board and the clubhouse screen. The golfers you play with always see your name.</small></span></label>
      )}
      {msg && <p className="tn-err" role="alert">{msg}</p>}
      {compact && <button className="tn-link subtle tn-me-more" aria-expanded={more} onClick={() => setMore((x) => !x)}>{more ? "Fewer details" : "Details"}</button>}
      {full && (isPreStart(v.status) || isLive(v.status)) && me.status === "active" && <button className="tn-link subtle" onClick={() => setConfirmWd(true)}>Withdraw</button>}
      {confirmWd && (
        <TnSheet title="Withdraw from the tournament?" onClose={() => setConfirmWd(false)}>
          <p className="tn-sheet-intro">{isPreStart(v.status) ? "Your place is released to the next golfer on the waitlist." : "You'll be listed as WD. Holes you've played stay on record."}</p>
          <div className="tn-sheet-acts"><button className="tn-btn ghost" onClick={() => setConfirmWd(false)}>Stay in</button><button className="tn-btn danger" onClick={async () => { setConfirmWd(false); await run(() => tourSelf(v.code, "withdraw")); }}>Withdraw</button></div>
        </TnSheet>
      )}
    </section>
  );
}
// WS-T5: team events lead with the team board; the individual boards stay one tap away.
function TeamOrSolo({ v, myPid }: { v: TourView; myPid: string | null }) {
  const [solo, setSolo] = useState(false);
  return (<>
    <div className="tn-board-pick"><Seg small label="Board" value={solo ? "solo" : "teams"} onChange={(x) => setSolo(x === "solo")} options={[{ id: "teams", label: "Teams" }, { id: "solo", label: "Individuals" }]} /></div>
    {solo ? <BoardSwitch v={v}><TourLeaderboard v={v} myPid={myPid} /></BoardSwitch> : <TeamBoard v={v} staff={!!v.role} />}
  </>);
}
// Mounted only while a signed-in golfer is looking at the entry form: reuses the shared GS2 handicap (estimate,
// else the index they entered) so we never ask for what GS2 already knows.
function HcpPrefill({ onIndex }: { onIndex: (n: number | null) => void }) {
  const { hcp, seed } = useHandicap();
  const n = hcp?.index ?? seed?.index ?? null;
  useEffect(() => { onIndex(n); }, [n, onIndex]);
  return null;
}
const STATUS_LABEL_ENTRY = { active: "Playing", wd: "Withdrawn", dq: "Disqualified", nc: "No card" } as const;

// T2 — the event's rounds at a glance (date, course/tee, status; the current one highlighted).
function Rounds({ v }: { v: TourView }) {
  return (
    <section className="tn-rounds" aria-label="Rounds">
      {v.rounds.map((r) => (
        <div key={r.n} className={"tn-round is-" + r.status + (r.n === v.cur && !isPreStart(v.status) ? " is-cur" : "")}>
          <span className="tn-rn">{r.n}</span>
          <span><b>Round {r.n}{r.startsAt ? ` · ${fmtWhen(r.startsAt)}` : ""}</b><small>{r.course ? `${r.course.name}${r.course.teeName ? ` · ${r.course.teeName} tees` : ""} · par ${r.course.par}` : (r.n === 1 ? (v.frozen?.course || v.cfg.course)?.name : (v.cfg.laterRounds[r.n - 2]?.course?.name || (v.frozen?.course || v.cfg.course)?.name)) || ""}{r.count ? ` · counted over ${r.count} holes` : ""}{v.cutRule && v.cutRule.after === r.n ? ` · cut after this round` : ""}</small></span>
          <span className={"tn-chip tn-chip-" + (r.status === "live" ? "live" : r.status === "suspended" ? "warn" : r.status === "complete" ? "final" : r.status === "cancelled" ? "off" : "pre")}>{ROUND_STATUS_LABEL[r.status]}</span>
        </div>
      ))}
    </section>
  );
}
void fmtToPar; void HCP_SOURCE_LABEL;
