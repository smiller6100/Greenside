// Tournaments — golfer + organizer screens (T0/T1).
//   #/tournaments                 hub: join with a code, my tournaments, organize (clubs where I'm staff)
//   #/tournaments/new/<orgId>     setup (three decisions; everything else under More options)
//   #/t/<CODE>                    the event: identity, my entry (register → group/tee time → ONE-tap start/resume),
//                                 leaderboard (live provisional / official), groups, and Manage for staff.
// Play happens in the everyday Round screen (#/r/<CODE>) — the tournament round IS a GolfRound round.
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, Trophy, Plus, ChevronRight, Flag, Clock, Users, MapPin, Play, RotateCcw, CheckCircle2, AlertTriangle, LogIn, Hash, Building2, PauseCircle, CircleSlash, ShieldCheck, UserCheck } from "lucide-react";
import { getAccount, authHeaders, golfName } from "../lib/account";
import { useHandicap } from "../lib/handicap";
import { isPreStart, isOfficial, isLive, fmtRelPar, type TourConfig } from "../lib/tournament";
import { getTournament, registerTournament, playTournament, tourSelf, createTournament, tourAdmin, rememberTournament, knownTournaments, errText, fmtWhen, type TourView, type KnownTour } from "../lib/tournamentApi";
import { StatusChip, TnSheet } from "../components/tournament/TourPrimitives";
import TourLeaderboard, { useMyRow } from "../components/tournament/TourLeaderboard";
import TourSetup from "../components/tournament/TourSetup";
import TourManage from "../components/tournament/TourManage";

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

function Head({ title, back, right }: { title: string; back: () => void; right?: React.ReactNode }) {
  return <header className="dash-head tn-head"><button className="backbtn" onClick={back} aria-label="Back"><ChevronLeft size={20} /></button><h2>{title}</h2>{right || <span />}</header>;
}

// ---------------------------------------------------------------- hub
function Hub() {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [mine, setMine] = useState<KnownTour[]>(knownTournaments);
  const [orgs, setOrgs] = useState<{ orgId: string; name: string; role: string; events: { code: string; name: string; startsAt?: number; status?: string }[] }[]>([]);
  const signedIn = !!getAccount();
  useEffect(() => {
    let live = true;
    (async () => {
      // refresh status of remembered tournaments
      const list = knownTournaments().slice(0, 12);
      const upd = await Promise.all(list.map(async (k) => { const v = await getTournament(k.code); return v.ok ? { ...k, name: (v as TourView).cfg.name, startsAt: (v as TourView).cfg.startsAt, status: (v as TourView).status } : k; }));
      if (live) setMine(upd);
      if (!signedIn) return;
      try {
        const me: any = await (await fetch("/api/account/me", { headers: authHeaders() })).json();
        const os = await Promise.all((me.orgs || []).map(async (o: any) => {
          const g: any = await (await fetch(`/api/org/${encodeURIComponent(o.orgId)}/get`, { headers: authHeaders() })).json().catch(() => ({}));
          if (!g.ok) return null;
          const evs = (g.events || []).filter((e: any) => e.type === "tournament").slice(0, 12);
          const withStatus = await Promise.all(evs.map(async (e: any) => { const v = await getTournament(e.code); return { code: e.code, name: e.name, startsAt: e.startsAt, status: v.ok ? (v as TourView).status : undefined }; }));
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
        {orgs.map((o) => (
          <section key={o.orgId} className="tn-card">
            <div className="tn-card-head"><h3><Building2 size={17} /> {o.name}</h3>
              {["owner", "admin", "manager"].includes(o.role) && <button className="tn-btn primary sm" onClick={() => { location.hash = `#/tournaments/new/${o.orgId}`; }}><Plus size={15} /> New tournament</button>}
            </div>
            {o.events.length ? <ul className="tn-list">{o.events.map((e) => <TourLink key={e.code} code={e.code} name={e.name} startsAt={e.startsAt ?? null} status={e.status as any} />)}</ul>
              : <p className="tn-empty">No tournaments yet. A one-day event takes three decisions: name, date and course.</p>}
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

// ---------------------------------------------------------------- create
function NewScreen({ orgId }: { orgId: string }) {
  return (
    <>
      <Head title="New tournament" back={() => { location.hash = "#/tournaments"; }} />
      <div className="panel">
        <p className="tn-lede">Name it, pick the date and the course — the rest has sensible defaults you can change under More options.</p>
        <TourSetup submitLabel="Publish and open registration" draftLabel="Save draft" onCancel={() => { location.hash = "#/tournaments"; }}
          onSubmit={async (cfg: TourConfig, publish: boolean) => {
            const r = await createTournament(orgId, cfg);
            if (!r.ok || !r.code) return errText(r.error);
            if (publish) { const p = await tourAdmin(orgId, r.code, { action: "publish" }); if (!p.ok) { location.hash = `#/t/${r.code}`; return null; } }
            rememberTournament({ code: r.code, name: cfg.name, startsAt: cfg.startsAt });
            location.hash = `#/t/${r.code}`; return null;
          }} />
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
  const load = useCallback(async () => {
    const my = ++seq.current;
    const d = await getTournament(code);
    if (my !== seq.current) return;
    if (!d.ok) { setErr(errText((d as any).error)); return; }
    const tv = d as TourView;
    setErr(""); setV(tv);
    rememberTournament({ code, name: tv.cfg.name, startsAt: tv.cfg.startsAt, status: tv.status });
  }, [code]);
  useEffect(() => { load(); }, [load]);
  // Live refresh while play is on (light polling; the scores themselves stream to golfers in the Round screen).
  useEffect(() => {
    if (!v || !(isLive(v.status) || v.status === "registration")) return;
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, isLive(v.status) ? 15000 : 45000);
    return () => clearInterval(id);
  }, [v?.status, load]);
  const defaultTab: Tab = v && (isLive(v.status) || isOfficial(v.status)) ? "board" : v && v.canManage && isPreStart(v.status) ? "manage" : "groups";
  const cur = tab || defaultTab;
  const myPid = v?.me?.pid || null;

  if (!v) return (<><Head title="Tournament" back={() => { location.hash = "#/tournaments"; }} /><div className="panel">{err ? <p className="tn-empty center"><AlertTriangle size={22} /><br />{err}</p> : <p className="tn-empty center">Loading…</p>}</div></>);
  const course = v.frozen?.course || v.cfg.course;
  const fmt = v.frozen?.format || v.cfg.format;
  const allowance = v.frozen?.allowance ?? v.cfg.allowance;
  const staffView = !!v.role;
  return (
    <>
      <Head title="Tournament" back={() => { location.hash = "#/tournaments"; }} />
      <div className="panel tn-event">
        <section className="tn-hero" aria-label="Tournament">
          <div className="tn-hero-top"><StatusChip status={v.status} />{v.env === "test" && <span className="tn-sandbox">Sandbox</span>}</div>
          <h1>{v.cfg.name}</h1>
          <p className="tn-hero-meta">
            <span><Clock size={14} /> {v.cfg.startsAt ? fmtWhen(v.cfg.startsAt) : "Date to be set"}</span>
            {course && <span><MapPin size={14} /> {course.name}{course.teeName ? ` · ${course.teeName}` : ""} · {course.holeNums.length} holes</span>}
          </p>
          <p className="tn-hero-facts">
            <span>{fmt === "both" ? "Gross + Net" : fmt === "net" ? "Net" : "Gross"} stroke play{fmt !== "gross" ? ` · ${allowance}% handicap` : ""}</span>
            <span><Users size={14} /> {v.counts.entered}{v.cfg.capacity ? ` / ${v.cfg.capacity}` : ""} golfers{v.counts.waitlist && isPreStart(v.status) ? ` · ${v.counts.waitlist} waiting` : ""}</span>
            {(v.frozen?.flights || v.cfg.flights).length > 0 && <span>{(v.frozen?.flights || v.cfg.flights).length} flights</span>}
          </p>
        </section>

        {v.status === "suspended" && <div className="tn-banner warn" role="status"><PauseCircle size={18} /><span><b>Play suspended</b> — {v.suspended?.reason}. Scoring resumes when the committee restarts play.</span></div>}
        {v.status === "cancelled" && <div className="tn-banner off" role="status"><CircleSlash size={18} /><span><b>Cancelled</b> — {v.cancelled?.reason}</span></div>}

        <div className={"tn-cols" + (v.me || !(v.status === "cancelled" || isOfficial(v.status)) ? "" : " solo")}>
          <aside className="tn-aside">
            <MyEntry v={v} reload={load} />
          </aside>
          <main className="tn-main">
            <div className="tn-tabs" role="tablist" aria-label="Tournament sections">
              <button role="tab" aria-selected={cur === "board"} className={cur === "board" ? "on" : ""} onClick={() => setTab("board")}><Trophy size={15} /> Leaderboard</button>
              <button role="tab" aria-selected={cur === "groups"} className={cur === "groups" ? "on" : ""} onClick={() => setTab("groups")}><Flag size={15} /> {isPreStart(v.status) ? "Tee times" : "Groups"}</button>
              {staffView && <button role="tab" aria-selected={cur === "manage"} className={cur === "manage" ? "on" : ""} onClick={() => setTab("manage")}><ShieldCheck size={15} /> Manage</button>}
            </div>
            {cur === "board" && (isPreStart(v.status) && !v.boards.some((b) => b.rows.some((r) => r.thru)) ? <p className="tn-empty">The leaderboard goes live when play starts{v.cfg.startsAt ? ` (${fmtWhen(v.cfg.startsAt)})` : ""}.</p> : <TourLeaderboard v={v} myPid={myPid} />)}
            {cur === "groups" && <Groups v={v} myPid={myPid} />}
            {cur === "manage" && staffView && <TourManage v={v} reload={load} />}
          </main>
        </div>
      </div>
    </>
  );
}

function Groups({ v, myPid }: { v: TourView; myPid: string | null }) {
  const ungrouped = v.field.filter((f) => !f.group && f.status === "active");
  if (!v.groups.length) return (
    <section className="tn-card">
      <p className="tn-empty">{isPreStart(v.status) ? "Groups and tee times are published before the event." : "No groups."}</p>
      {v.field.length > 0 && <><h4 className="tn-sub">Entered ({v.field.length})</h4><ul className="tn-names">{v.field.map((f) => <li key={f.pid} className={f.pid === myPid ? "mine" : ""}>{f.name}{f.pid === myPid ? <i className="tn-you">You</i> : null}</li>)}</ul></>}
    </section>
  );
  return (
    <div className="tn-groups">
      {v.groups.map((g) => (
        <section key={g.group} className={"tn-grp" + (g.players.some((p) => p.pid === myPid) ? " mine" : "")} aria-label={`Group ${g.group}`}>
          <header><b>Group {g.group}</b><span><Clock size={13} /> {g.teeTime ? fmtWhen(g.teeTime, { date: false }) : "Time to be set"}{g.start ? ` · Hole ${g.start}` : ""}</span></header>
          <ul>{g.players.map((p) => <li key={p.pid}><span>{p.name}{p.pid === myPid ? <i className="tn-you">You</i> : null}</span><small>{p.checkedIn ? <span className="tn-in"><UserCheck size={13} /> In</span> : null}{(v.frozen?.format || v.cfg.format) !== "gross" ? <span>HCP {p.playingHcp}</span> : null}</small></li>)}</ul>
        </section>
      ))}
      {ungrouped.length > 0 && <p className="tn-wait">Not yet placed: {ungrouped.map((u) => u.name).join(", ")}</p>}
    </div>
  );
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
  const me = v.me;
  const { row, board } = useMyRow(v, me?.pid || null);
  const holes = (v.frozen?.course || v.cfg.course)?.holeNums.length || 18;
  const thru = me?.scores ? Object.keys(me.scores).length : 0;
  const run = async (fn: () => Promise<any>) => { setBusy(true); setMsg(""); const r = await fn(); setBusy(false); if (r && r.ok === false) setMsg(errText(r.error)); else await reload(); return r; };
  const startOfDay = v.cfg.startsAt ? Date.now() >= v.cfg.startsAt - 12 * 3600000 : false;
  const group = me?.group ? v.groups.find((g) => g.group === me.group) : null;
  const partners = group ? group.players.filter((p) => p.pid !== me!.pid) : [];

  if (!me) {
    if (v.status === "cancelled" || isOfficial(v.status)) return null;
    if (!v.regOpen) return <section className="tn-card tn-me"><h3>Registration</h3><p className="tn-muted">{v.status === "draft" ? "Not open yet." : isLive(v.status) ? "Play is under way — ask the committee if you should be on the tee sheet." : "Registration is closed."}</p></section>;
    const guestOk = !acct && v.cfg.guests;
    // Staff manage the event; most don't play in it. Keep their own entry one quiet tap away.
    if (v.role && !staffOpen) return <section className="tn-card tn-me tn-me-staff"><span>Playing in this one too?</span><button className="tn-btn ghost sm" onClick={() => setStaffOpen(true)}>Enter yourself</button></section>;
    return (
      <section className="tn-card tn-me">
        <h3>Enter this tournament</h3>
        {v.cfg.regClosesAt && <p className="tn-muted">Registration closes {fmtWhen(v.cfg.regClosesAt)}.</p>}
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
            {v.cfg.format !== "gross" && <label className="tn-field"><span>Handicap index</span><input inputMode="decimal" value={idx} onChange={(e) => setIdx(e.target.value)} placeholder="e.g. 12.4" /><small className="tn-help">{myIndex != null ? "From your GS2 handicap — change it if your official index differs." : "Leave blank to play off scratch. The committee can adjust it."}</small></label>}
            <button className="tn-btn primary block" disabled={busy || (!acct && name.trim().length < 2)} onClick={() => run(() => registerTournament(v.code, (name || acct?.name || "").trim(), idx.trim() === "" ? null : Number(idx)))}>{busy ? "Entering…" : v.cfg.capacity && v.counts.entered >= v.cfg.capacity ? "Join the waitlist" : "Enter"}</button>
            {!acct && <p className="tn-muted small">Guest entries live on this phone only. Sign in instead to keep the result in your history.</p>}
          </>
        )}
        {msg && <p className="tn-err" role="alert">{msg}</p>}
      </section>
    );
  }

  const canPlay = !me.wait && me.status === "active" && (isLive(v.status));
  const done = thru >= holes;
  return (
    <section className={"tn-card tn-me" + (canPlay ? " is-live" : "")} aria-label="My entry">
      <div className="tn-me-head"><h3>{me.wait ? "You're on the waitlist" : me.status !== "active" ? `Entry: ${STATUS_LABEL_ENTRY[me.status]}` : isOfficial(v.status) ? "Your result" : "You're in"}</h3>{me.checkedIn && !isOfficial(v.status) && <span className="tn-tag ok"><CheckCircle2 size={13} /> Checked in</span>}</div>
      {me.status !== "active" && me.reason && <p className="tn-muted">{me.reason}</p>}
      {me.wait ? <p className="tn-muted">If a place opens you're moved into the field automatically, in the order golfers joined.</p> : (
        <div className="tn-me-facts">
          {isOfficial(v.status) && row && row.thru > 0 ? <>
            <div className="hl"><span>Position</span><b>{row.posLabel || "–"}</b></div>
            <div><span>To par</span><b>{fmtRelPar(row)}</b></div>
            <div><span>{board?.competition === "gross" ? "Gross" : "Net"}</span><b>{board?.competition === "gross" ? row.gross : row.net}</b></div>
            {board?.flight && <div><span>Flight</span><b>{board.flight}</b></div>}
          </> : <>
            <div><span>Tee time</span><b>{me.teeTime ? fmtWhen(me.teeTime, { date: false }) : "To be published"}</b></div>
            <div><span>Group</span><b>{me.group ? `Group ${me.group}` : "—"}</b></div>
            {v.cfg.format !== "gross" && <div><span>Handicap</span><b>{me.playingHcp}</b></div>}
            {row && row.thru > 0 && <div className="hl"><span>Position</span><b>{row.posLabel || "–"} <small>{fmtRelPar(row)}</small></b></div>}
          </>}
        </div>
      )}
      {partners.length > 0 && !isOfficial(v.status) && <p className="tn-muted">Playing with {partners.map((p) => p.name).join(", ")}</p>}
      {canPlay && <button className="tn-btn primary block big" disabled={busy} onClick={() => run(() => playTournament(v.code))}>{thru > 0 ? <><RotateCcw size={18} /> {done ? "Open my scorecard" : `Resume round · thru ${thru}`}</> : <><Play size={18} /> Start round</>}</button>}
      {v.status === "suspended" && !me.wait && me.status === "active" && <button className="tn-btn ghost block" disabled={busy} onClick={() => run(() => playTournament(v.code))}><Play size={16} /> Open my scorecard</button>}
      {isPreStart(v.status) && !me.wait && <p className="tn-muted small">Your scorecard opens here when the committee starts the tournament.</p>}
      {isOfficial(v.status) && <p className="tn-muted small"><ShieldCheck size={13} /> Official result{acct ? " — saved to your History." : "."}</p>}
      {done && isLive(v.status) && <p className="tn-muted small"><CheckCircle2 size={13} /> Card complete. Results become official when the committee finalizes.</p>}
      {!me.checkedIn && !me.wait && me.status === "active" && startOfDay && (isPreStart(v.status) || isLive(v.status)) && <button className="tn-btn ghost block" disabled={busy} onClick={() => run(() => tourSelf(v.code, "checkin"))}><UserCheck size={16} /> Check in</button>}
      {msg && <p className="tn-err" role="alert">{msg}</p>}
      {(isPreStart(v.status) || isLive(v.status)) && me.status === "active" && <button className="tn-link subtle" onClick={() => setConfirmWd(true)}>Withdraw</button>}
      {confirmWd && (
        <TnSheet title="Withdraw from the tournament?" onClose={() => setConfirmWd(false)}>
          <p className="tn-sheet-intro">{isPreStart(v.status) ? "Your place is released to the next golfer on the waitlist." : "You'll be listed as WD. Holes you've played stay on record."}</p>
          <div className="tn-sheet-acts"><button className="tn-btn ghost" onClick={() => setConfirmWd(false)}>Stay in</button><button className="tn-btn danger" onClick={async () => { setConfirmWd(false); await run(() => tourSelf(v.code, "withdraw")); }}>Withdraw</button></div>
        </TnSheet>
      )}
    </section>
  );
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
