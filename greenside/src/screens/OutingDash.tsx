import { useState, useEffect, useRef } from "react";
import { categoryOptions, defaultCategory, resolveTeeCard } from "../lib/teeCat"; // tee categories
import { ChevronLeft, RotateCcw, Shield, Search, Copy, Check, Send } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import InviteSheet from "../components/invite/InvitePanel"; // P13-H
import { computeStandings, fmtToPar } from "../lib/golf";
import { getAccount, authHeaders } from "../lib/account";
import { EventGroup, useOpenGroups } from "../components/ui/EventGroup"; // P14-J
import { hcpText, hcpUnset } from "../lib/hcp";
import DeleteComp from "../components/ui/DeleteComp"; import { askDelete, type CompRef } from "../lib/compDelete"; // P15-E

type Hole = { num: number; par: number; yards: number; si: number };
type Tee = { name: string; total: number; holes: Hole[] };
type PickedCourse = { id?: string | null; name: string; where: string; lat: number | null; lng: number | null; holes: Hole[]; tees: Tee[]; defaultTee: string };

// Password-gated organizer cockpit. The coordinator creates and runs the outing here — they never
// play. Attendees join their own foursome by QR/code (built below). v1 pace is a thru-vs-elapsed
// estimate; live GPS comes later.
// [INTEL-NAV] `embedded`: rendered inside Course Management for one club (no golfer-app frame or header, owner fixed
// to that club, no "open by code"). The standalone route is gone from the golfer menu; #/outing redirects there.
export default function OutingDash({ embedded }: { embedded?: { orgId: string; onBack: () => void } } = {}) {
  const acct = getAccount();
  const [mode, setMode] = useState<"new" | "watch">("new");
  const [myOrgs, setMyOrgs] = useState<any[]>([]);
  const [orgId, setOrgId] = useState(embedded?.orgId || ""); // "" = independent / one-off outing (no organization)

  // Watch / load existing
  const [code, setCode] = useState("");
  const [state, setState] = useState<any>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [updated, setUpdated] = useState(0);
  const openGroups = useOpenGroups();
  const codeRef = useRef("");
  const [mine, setMine] = useState<CompRef | null>(null); // P15-E

  // New outing builder
  const [cQuery, setCQuery] = useState("");
  const [cResults, setCResults] = useState<any[]>([]);
  const [cCourse, setCCourse] = useState<PickedCourse | null>(null);
  const [cCatPick, setCCatPick] = useState<string | null>(null);
  const [cTitle, setCTitle] = useState("");
  const [cDate, setCDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [cGroups, setCGroups] = useState(4);
  const [cFormats, setCFormats] = useState<Record<string, boolean>>({ net: true, gross: true });
  const [showPairings, setShowPairings] = useState(false);
  const [creating, setCreating] = useState(false);
  const [cMsg, setCMsg] = useState("");
  const [copied, setCopied] = useState("");

  const goHome = () => { if (embedded) embedded.onBack(); else location.hash = ""; };

  const load = async (c: string) => {
    const cc = c.trim().toUpperCase();
    if (!cc) return;
    setLoading(true); setErr("");
    try {
      const r = await fetch(`/api/round/${cc}`);
      const d: any = await r.json().catch(() => null);
      if (!r.ok || !d || d.deleted || d.retired) { setErr(d?.deleted ? "This outing was deleted." : "No outing found for that code."); setState(null); }
      else {
        setState(d); setUpdated(Date.now()); setMine(null);
        // P15-E — a golfer's own outing: only whoever made it is offered "Delete" (the server says who that is).
        if (d.outing && !d.orgId && !d.tournament) { const c: CompRef = { kind: "outing", code: cc, token: localStorage.getItem("gs:admin:" + cc) || undefined }; askDelete(c, false).then((x) => { if (x.preview && codeRef.current === cc) setMine(c); }); }
      }
    } catch { setErr("Couldn't load that outing."); }
    setLoading(false);
  };
  const start = () => { codeRef.current = code.trim().toUpperCase(); load(codeRef.current); };

  useEffect(() => {
    if (!acct) return;
    (async () => { try { const r = await fetch("/api/account/me", { headers: authHeaders() }); const d: any = await r.json(); setMyOrgs(d.orgs || []);
      // [DESK8] #28 — GS2 knows the club: a golfer who runs events for a club defaults to it (never "Just me"). A golfer
      // without a club keeps the private, one-off default.
      const runs = (d.orgs || []).find((o: any) => o.role === "owner" || o.role === "admin" || o.role === "manager");
      if (!embedded && runs) setOrgId((cur) => cur || runs.orgId);
    } catch { /* */ } })();
    const id = setInterval(() => { if (codeRef.current) load(codeRef.current); }, 15000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Course search for the builder (mirrors Home).
  useEffect(() => {
    if (cCourse || cQuery.trim().length < 2) { setCResults([]); return; }
    const t = setTimeout(async () => {
      try { const r = await fetch(`/api/courses/search?q=${encodeURIComponent(cQuery.trim())}`, { headers: authHeaders() }); /* GAP-4a: a tester finds the test course here too (the server lists it for testers only) */ const d = await r.json(); setCResults(d.courses || []); } catch { /* */ }
    }, 250);
    return () => clearTimeout(t);
  }, [cQuery, cCourse]);

  const pickCourse = async (hit: any) => {
    setCMsg(""); setCResults([]);
    try {
      const r = await fetch(`/api/courses/${hit.id}`, { headers: authHeaders() }); // GAP-4a
      const data = await r.json();
      const holes: Hole[] = (data.holes || []).filter((h: any) => h.num >= 1 && h.num <= 18).map((h: any) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si }));
      if (!holes.length) { setCMsg("That course has no scorecard data — scan it from the main screen first."); return; }
      // Tee categories — a tee's printed category rows (women's par / stroke index, per-category rating) travel with it.
      const tees: Tee[] = (data.tees || []).map((t: any) => ({ name: t.name, total: t.total, ...(t.rating != null ? { rating: t.rating, slope: t.slope } : {}), ...(t.gender ? { gender: t.gender } : {}), ...(t.ratings && typeof t.ratings === "object" ? { ratings: t.ratings } : {}),
        holes: (t.holes || []).filter((h: any) => h.num <= 18).map((h: any) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si, ...(h.byCat && typeof h.byCat === "object" ? { byCat: h.byCat } : {}) })) }));
      const tfinal = tees.length ? tees : [{ name: "Tees", total: holes.reduce((s, h) => s + (h.yards || 0), 0), holes }];
      setCCourse({ id: (data as any).id || hit.id || null, name: data.name || hit.name, where: data.where || hit.where || "", lat: data.lat ?? hit.lat ?? null, lng: data.lng ?? hit.lng ?? null, holes, tees: tfinal, defaultTee: data.defaultTee || tfinal[0]?.name || "" });
      setCQuery(data.name || hit.name);
    } catch { setCMsg("Couldn't load that course."); }
  };

  // Tee categories — asked only when the outing tee's card prints rows that differ; one category for the whole outing.
  const cTee = cCourse ? (cCourse.tees as any[]).find((t) => t.name === cCourse.defaultTee) : null;
  const catOpts = cTee ? categoryOptions(cTee) : [];
  const cCat = catOpts.length ? (cCatPick != null && catOpts.some((o) => o.value === cCatPick) ? cCatPick : (defaultCategory(cTee) || "")) : "";
  const createOuting = async () => {
    if (!cCourse) { setCMsg("Pick a course first."); return; }
    setCreating(true); setCMsg("");
    const tc = cCat ? resolveTeeCard(cCourse.tees as any[], cCourse.defaultTee, cCat, cCourse.holes) : null;
    const payload = {
      name: cTitle.trim() || `${cCourse.name} Outing`,
      date: cDate,
      formats: cFormats,
      games: { wolf: false, nines: false, sixes: false, vegas: false, nassau: false, bbb: false, bestball: false },
      outing: true, roundType: "outing", groupCount: cGroups, handicapMode: "perhole",
      course: tc ? cCourse.holes.map((h, i) => ({ ...h, par: tc.holes[i].par, si: tc.holes[i].si })) : cCourse.holes, lat: cCourse.lat, lng: cCourse.lng,
      ...(tc ? { teeCategory: tc.category, rating: tc.rating, slope: tc.slope } : {}),
      courseName: cCourse.name, courseWhere: cCourse.where, teeName: cCourse.defaultTee, courseId: cCourse.id || null, // P11: the course the organizer picked, by id
      tees: cCourse.tees, defaultTee: cCourse.defaultTee,
      catalogHoles: cCourse.holes, catalogTees: cCourse.tees, players: [],
    };
    try {
      const url = orgId ? `/api/org/${orgId}/outing` : "/api/round";
      const headers = { ...authHeaders(), "content-type": "application/json" }; // P15-E: a one-off outing belongs to whoever made it
      const r = await fetch(url, { method: "POST", headers, body: JSON.stringify(payload) });
      const d: any = await r.json();
      // [DESK8] one outing management dashboard: inside Course Management the new outing opens straight in its CM Outings
      // detail (registration, groups + check-in QRs, leaderboard, Live Course) instead of this older cockpit.
      if (d.code && embedded && orgId) { setCreating(false); location.hash = `#/org/outing/${orgId}/${d.code}`; return; }
      if (d.code && !orgId && d.adminToken) try { localStorage.setItem("gs:admin:" + d.code, d.adminToken); } catch { /* */ }
      if (d.code) { codeRef.current = d.code; await load(d.code); setMode("watch"); }
      else setCMsg(d.error === "forbidden" ? "Your role can't create events for this organization." : d.message || "Couldn't create the outing.");
    } catch { setCMsg("Couldn't create the outing."); }
    setCreating(false);
  };

  const copy = async (key: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(""), 1400); } catch { /* */ }
  };

  // ---------- Gate: a signed-in Greenside account (no shared password) ----------
  if (!acct) {
    return (
      <div className="gs"><div className="frame home">
        <header className="dash-head"><button className="backbtn" aria-label="Back" onClick={goHome}><ChevronLeft size={20} /></button><h2>Outing dashboard</h2><span /></header>
        <div className="panel">
          <div className="dash-lock"><Shield size={22} /></div>
          <p className="hint" style={{ textAlign: "center" }}>Sign in with your GS2 account to run an outing. Organizing for a course? Create or join its organization under Course management.</p>
          <button className="primary" onClick={() => { location.hash = "#/profile"; }}>Go to your profile</button>
        </div>
      </div></div>
    );
  }

  // ---------- Cockpit ----------
  const fmt = (["net", "gross", "stableford", "chicago"].find((f) => state?.formats?.[f]) || "net") as string;
  const useNet = state?.handicapMode !== "gross" && fmt === "net";
  const standings = state ? computeStandings(state, fmt) : [];
  const byId: Record<string, any> = Object.fromEntries(standings.map((s: any) => [s.id, s]));
  const holes = state?.course?.length || 18;
  const elapsedMin = state?.createdAt ? (Date.now() - state.createdAt) / 60000 : 0;
  const expected = Math.max(0, Math.min(holes, Math.floor(elapsedMin / 13)));
  const groups: Record<string, any[]> = {};
  (state?.players || []).forEach((p: any) => { const g = p.group || "A"; (groups[g] ||= []).push(p); });
  const groupKeys = Object.keys(groups).sort();
  const groupThru = (g: string) => Math.max(0, ...groups[g].map((p) => byId[p.id]?.thru || 0));
  const paceOf = (thru: number) => { const b = expected - thru; if (b >= 2) return { label: "Behind", cls: "behind" }; if (b <= -1) return { label: "Ahead", cls: "ahead" }; return { label: "On pace", cls: "onpace" }; };
  const val = (s: any) => (s ? `${s.gross || "–"} (${fmtToPar(useNet ? s.toParNet : s.toParGross)})` : "—");
  const gc = state?.groupCount || groupKeys.length || 1;
  const [inviting, setInviting] = useState(false);
  const joinBase = `${location.origin}${location.pathname}#/r/${codeRef.current}`;
  const dateLabel = state?.date ? new Date(state.date + "T00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
  const registered = state?.players?.length || 0;
  const anyScores = standings.some((s: any) => s.thru > 0);

  const refreshBtn = state ? <button className="backbtn" onClick={() => codeRef.current && load(codeRef.current)} aria-label="refresh"><RotateCcw size={17} /></button> : null;
  const wrap = (panel: any) => embedded
    ? <div className="gs inav-embed">{refreshBtn && <div className="inav-embed-bar">{refreshBtn}</div>}{panel}</div>
    : (
    <div className="gs"><div className="frame home">
      <header className="dash-head">
        <button className="backbtn" aria-label="Back" onClick={goHome}><ChevronLeft size={20} /></button>
        <h2>Outing dashboard</h2>
        {refreshBtn || <span />}
      </header>
      {panel}
    </div></div>);
  return wrap(
      <div className="panel">
        {!state && (
          <>
            {!embedded && <div className="seg" style={{ marginBottom: 18 }}>
              <button className={`seg-btn ${mode === "new" ? "on" : ""}`} onClick={() => setMode("new")}>New outing</button>
              <button className={`seg-btn ${mode === "watch" ? "on" : ""}`} onClick={() => setMode("watch")}>Open by code</button>
            </div>}

            {mode === "watch" && (
              <div className="dash-load">
                <input className="dash-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Outing code" maxLength={6} onKeyDown={(e) => e.key === "Enter" && start()} />
                <button className="ghostbtn" onClick={start} disabled={loading}>{loading ? "Loading…" : "Open"}</button>
              </div>
            )}
            {mode === "watch" && err && <p className="err">{err}</p>}

            {mode === "new" && (
              <>
                <div className="field"><span>Outing name</span>
                  <input className="dash-pw" style={{ margin: 0 }} value={cTitle} onChange={(e) => setCTitle(e.target.value)} placeholder="e.g. Riverside Charity Scramble" />
                </div>

                {!embedded && <div className="field"><span>Organizer</span>
                  <select className="dash-pw" style={{ margin: 0 }} value={orgId} onChange={(e) => setOrgId(e.target.value)}>
                    <option value="">Private outing (no club)</option>
                    {myOrgs.map((o) => <option key={o.orgId} value={o.orgId}>{o.name || o.orgId}</option>)}
                  </select>
                  <p className="hint" style={{ margin: "6px 0 0" }}>{orgId ? "This outing is owned by the organization and appears on its board." : "A one-off outing you run yourself — no organization needed."}</p>
                </div>}

                <div className="field"><span>Course</span>
                  {!cCourse ? (
                    <>
                      <div className="searchbox"><Search size={16} className="si" /><input value={cQuery} onChange={(e) => setCQuery(e.target.value)} placeholder="Search courses" /></div>
                      {cResults.length > 0 && (
                        <div className="hitlist">{cResults.slice(0, 6).map((h) => (
                          <button key={h.id} className="hit" onClick={() => pickCourse(h)}><b>{h.name}</b>{h.where ? <em>{h.where}</em> : null}</button>
                        ))}</div>
                      )}
                    </>
                  ) : (
                    <div className="picked"><div><b>{cCourse.name}</b>{cCourse.where ? <em>{cCourse.where}</em> : null}</div><button className="linkbtn" onClick={() => { setCCourse(null); setCQuery(""); }}>Change</button></div>
                  )}
                  {catOpts.length > 0 && (
                    <div data-testid="od-cat">
                      <div className="cp-seg" role="group" aria-label="Scorecard category">
                        {catOpts.map((o) => <button type="button" key={o.value || "base"} className={cCat === o.value ? "on" : ""} aria-pressed={cCat === o.value} onClick={() => setCCatPick(o.value)}>{o.label}</button>)}
                      </div>
                      <p className="hint left">The {cCourse!.defaultTee} tees print more than one row. The whole outing is scored on the one you choose.</p>
                    </div>
                  )}
                  {cMsg && <p className="err">{cMsg}</p>}
                </div>

                <div className="field"><span>Date</span>
                  <input className="dash-pw" style={{ margin: 0 }} type="date" value={cDate} onChange={(e) => setCDate(e.target.value)} />
                </div>

                <div className="field"><span>Foursomes</span>
                  <div className="stepper">
                    <button type="button" aria-label="Fewer foursomes" onClick={() => setCGroups((n) => Math.max(2, n - 1))}>−</button>
                    <b>{cGroups}</b>
                    <button type="button" aria-label="More foursomes" onClick={() => setCGroups((n) => Math.min(16, n + 1))}>+</button>
                    <span className="stepnote">players pick theirs at sign-up · up to {cGroups * 4}</span>
                  </div>
                </div>

                <div className="field"><span>Scoring</span>
                  <div className="chips">
                    {[["net", "Net"], ["gross", "Gross"], ["stableford", "Stableford"]].map(([id, lab]) => (
                      <button key={id} className={`chip ${cFormats[id] ? "on" : ""}`} onClick={() => setCFormats({ ...cFormats, [id]: !cFormats[id] })}>{lab}</button>
                    ))}
                  </div>
                </div>

                {/* [DESK8] #28 — a clearly disabled button plus one short reason (it used to read as a broken olive block) */}
                <button className="primary d8-cta" onClick={createOuting} disabled={creating || !cCourse} aria-describedby={!cCourse && !creating ? "d8-why" : undefined}>{creating ? "Creating…" : "Create outing"}</button>
                {!cCourse && !creating && <p className="d8-why" id="d8-why">Pick a course to create the outing.</p>}
              </>
            )}
          </>
        )}

        {state && (
          <>
            <div className="dash-meta">
              <div className="dm-title">{state.name || codeRef.current}</div>
              <div className="dm-sub">{[state.courseName, dateLabel].filter(Boolean).join(" · ")}{updated ? ` · updated ${new Date(updated).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}</div>
              <button className="linkbtn" style={{ marginTop: 6 }} onClick={() => { setState(null); codeRef.current = ""; setMode("new"); }}>{embedded ? "Create another outing" : "← New / open another"}</button>
            </div>

            <div className="field"><span>Registration</span>
              <div className="regcard">
                <div className="qrwrap"><QRCodeSVG title="Scan to join this outing" value={joinBase} size={132} bgColor="#ffffff" fgColor="#142640" level="M" /></div>
                <div className="regmeta">
                  <b>{registered} registered</b><span>of {gc * 4} spots</span>
                  <button className="copybtn" onClick={() => copy("reg", joinBase)}>{copied === "reg" ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy sign-up link</>}</button>
                  <button className="copybtn" data-testid="od-invite" onClick={() => setInviting(true)}><Send size={13} /> Invite</button>
                  {inviting && <InviteSheet to={`#/r/${codeRef.current}`} code={false} title={state.name || "Outing"} text={`You're invited to ${state.name || "our golf outing"}. Pick your foursome here:`} onClose={() => setInviting(false)} />}{/* P13-H */}
                </div>
              </div>
              <p className="hint" style={{ margin: "10px 0 0" }}>Share this one link or QR. Players scan it, pick their foursome, add their name — and they're on the live scorecard.</p>
              <button className="linkbtn" style={{ marginTop: 9 }} onClick={() => setShowPairings((s) => !s)}>{showPairings ? "Hide" : "Pre-assigning pairings? Per-foursome codes"}</button>
              {showPairings && (
                <div className="joingrid" style={{ marginTop: 11 }}>
                  {Array.from({ length: gc }).map((_, i) => {
                    const n = i + 1; const url = `${joinBase}-${n}`; const k = `g${n}`;
                    return (
                      <div className="joincard" key={n}>
                        <div className="qrwrap"><QRCodeSVG title="Scan to join this group" value={url} size={92} bgColor="#ffffff" fgColor="#142640" level="M" /></div>
                        <div className="joinmeta"><b>Group {n}</b><span className="joincode">{codeRef.current}-{n}</span>
                          <button className="copybtn" onClick={() => copy(k, url)}>{copied === k ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy</>}</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="field"><span>Roster</span>
              {registered === 0 ? (
                <p className="hint" style={{ margin: 0 }}>No one's registered yet. Share the sign-up link above to fill the field.</p>
              ) : (
                <div className="dash-groups">
                  {groupKeys.map((g) => {
                    const thru = groupThru(g); const pace = paceOf(thru);
                    return (
                      <EventGroup key={g} id={g} name={state.groupNames?.[g] || `Group ${g}`} note={anyScores ? `Thru ${thru}` : undefined} start={state.groupStarts?.[g]} count={groups[g].length} of={4}
                        tags={anyScores ? <span className={`pacebadge ${pace.cls}`}>{pace.label}</span> : undefined} open={openGroups.isOpen(g)} onToggle={() => openGroups.toggle(g)}>
                        <div className="grpmem">{groups[g].map((p) => { const s = byId[p.id]; return (<div className="grpm" key={p.id}><span>{p.name}</span><em>{s && s.thru ? val(s) : hcpUnset(p) ? hcpText(p) : `${p.hcp} hcp`}</em></div>); })}</div>
                      </EventGroup>
                    );
                  })}
                </div>
              )}
            </div>

            {standings.length > 0 && (
              <div className="field"><span>Live scoring</span>
                <div className="dash-board">
                  {standings.map((s: any, i: number) => {
                    const p = (state.players || []).find((x: any) => x.id === s.id);
                    return (
                      <div className="db-row" key={s.id}>
                        <span className="db-rank">{i + 1}</span>
                        <span className="db-name">{s.name}{p?.group ? <em className="db-grp">{p.group}</em> : null}</span>
                        <span className="db-thru">thru {s.thru}</span>
                        <span className="db-score">{val(s)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {!standings.length && <p className="hint">No players have joined yet. Share the foursome QRs above to fill the field.</p>}
            {mine && <DeleteComp comp={mine} name={state.name || "Outing"} onDeleted={() => { setMine(null); setState(null); codeRef.current = ""; setMode("new"); }} />}
          </>
        )}
      </div>
  );
}
