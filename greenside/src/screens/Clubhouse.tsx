import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { ChevronLeft, RotateCcw, Shield } from "lucide-react";
import { computeStandings, fmtToPar } from "../lib/golf";
import type { Green, GroupDot } from "../components/CourseMap";
import { getAccount, authHeaders } from "../lib/account";
import { computePace, roundPaceInputs, normPaceSettings, paceLabel, fmtDuration, type PaceSettings } from "../lib/pace";
const CourseMapGL = lazy(() => import("../components/CourseMapGL"));

// Stable palette for group dots on the map (cycled). Chosen to read against the fairway-green board.
const DOT_COLORS = ["#2563eb", "#dc2626", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#4d7c0f", "#b45309"];
const FRESH_MS = 15 * 60 * 1000; // a fix older than this is "stale" (group may have left or lost signal)

// Pro-shop live field board — ORGANIZATION-scoped. A signed-in staff member picks one of their
// organizations and watches that org's OWN outings live (scores, pace, GPS dots). It never shows
// other organizations' events or unrelated private rounds that merely share the geographic course.
export default function Clubhouse() {
  const acct = getAccount();
  const [myOrgs, setMyOrgs] = useState<any[]>([]);
  const [orgId, setOrgId] = useState("");
  const orgRef = useRef("");
  const [orgName, setOrgName] = useState("");

  const [course, setCourse] = useState<{ lat: number; lng: number } | null>(null); // derived map center
  const greensFor = useRef("");

  const [rounds, setRounds] = useState<any[]>([]);
  const [paceCfg, setPaceCfg] = useState<PaceSettings>(normPaceSettings(null)); // P5 — org pace targets
  const [greens, setGreens] = useState<Green[]>([]);
  const [holesGeo, setHolesGeo] = useState<any[]>([]);
  const [holePos, setHolePos] = useState<Record<number, { tee: number[]; green: number[] }>>({});
  const [updated, setUpdated] = useState(0);
  const [loading, setLoading] = useState(false);

  const goHome = () => { location.hash = ""; };

  useEffect(() => {
    if (!acct) return;
    (async () => { try { const r = await fetch("/api/account/me", { headers: authHeaders() }); const d: any = await r.json(); setMyOrgs(d.orgs || []); } catch { /* */ } })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const poll = async () => {
    const id = orgRef.current; if (!id) return;
    setLoading(true);
    try {
      const r = await fetch(`/api/org/${id}/board`, { headers: authHeaders() });
      if (r.ok) {
        const d: any = await r.json();
        setRounds(d.rounds || []); setUpdated(Date.now()); setPaceCfg(normPaceSettings(d.pace));
        // Derive a map center from the first event that carries coordinates; load its hole map once.
        const withCoord = (d.rounds || []).find((x: any) => x.state && isFinite(x.state.lat) && isFinite(x.state.lng));
        if (withCoord) {
          const lat = withCoord.state.lat, lng = withCoord.state.lng;
          setCourse({ lat, lng });
          const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
          if (greensFor.current !== key) { greensFor.current = key; fetchGreens(lat, lng); }
        } else { setCourse(null); }
      }
    } catch { /* */ }
    setLoading(false);
  };

  const pickOrg = (o: any) => { setOrgId(o.orgId); orgRef.current = o.orgId; setOrgName(o.name || o.orgId); setRounds([]); setGreens([]); setHolesGeo([]); setHolePos({}); greensFor.current = ""; poll(); };

  // The saved hole map gives us each hole's tee and green — greens draw as markers, and tees let us
  // place a group at the hole it's on even when no one is sharing GPS (inferred from the scorecard).
  const fetchGreens = async (lat: number, lng: number) => {
    try {
      const r = await fetch(`/api/holemap?lat=${lat}&lng=${lng}`);
      const d = await r.json();
      const holes = (d?.available && Array.isArray(d.holes) ? d.holes : []);
      const gs: Green[] = holes
        .filter((h: any) => h.greenC && isFinite(h.greenC[0]) && isFinite(h.greenC[1]))
        .map((h: any) => ({ num: h.ref || 0, lat: h.greenC[0], lng: h.greenC[1] }));
      const pos: Record<number, { tee: number[]; green: number[] }> = {};
      holes.forEach((h: any) => {
        if (h.ref && Array.isArray(h.tee) && Array.isArray(h.greenC)) pos[h.ref] = { tee: h.tee, green: h.greenC };
      });
      setGreens(gs); setHolePos(pos); setHolesGeo(holes);
    } catch { setGreens([]); setHolePos({}); setHolesGeo([]); }
  };

  useEffect(() => {
    if (!acct || !orgId) return;
    const id = setInterval(poll, 20000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  // P5 — pace comes from the shared pure module (same verdict as Live Course + the ranger list): the hole a
  // group is on vs a par-weighted org target from its tee time. No start time ⇒ "Pace unknown".
  const paceOf = (p: any) => {
    if (!p) return { label: "Pace unknown", cls: "unknown" };
    const cls = p.status === "wellbehind" ? "behind" : p.status;
    return { label: paceLabel(p), cls };
  };

  // ---------- Gate: a signed-in Greenside account (no shared password) ----------
  if (!acct) {
    return (
      <div className="gs"><div className="frame home">
        <header className="dash-head"><button className="backbtn" onClick={goHome}><ChevronLeft size={20} /></button><h2>Clubhouse board</h2><span /></header>
        <div className="panel">
          <div className="dash-lock"><Shield size={22} /></div>
          <p className="hint" style={{ textAlign: "center" }}>Sign in with your Greenside account to open your organization's board. Set up a course organization under Course management first.</p>
          <button className="primary" onClick={() => { location.hash = "#/profile"; }}>Go to your profile</button>
        </div>
      </div></div>
    );
  }

  // ---------- Build the field view ----------
  const now = Date.now();
  const dots: GroupDot[] = [];
  let colorI = 0;
  const views = rounds.map((rnd: any) => {
    const st = rnd.state || {};
    const posById: Record<string, any> = rnd.positions || {};
    const fmt = (["net", "gross", "stableford", "chicago"].find((f: string) => st?.formats?.[f]) || "net") as string;
    const useNet = st?.handicapMode !== "gross" && fmt === "net";
    const standings = computeStandings(st, fmt);
    const byId: Record<string, any> = Object.fromEntries(standings.map((s: any) => [s.id, s]));
    const holes = st?.course?.length || 18;
    const groups: Record<string, any[]> = {};
    (st?.players || []).forEach((p: any) => { const g = p.group || "—"; (groups[g] ||= []).push(p); });
    // Pace for this round's groups (progress first, then the shared pace computation).
    const prog = Object.keys(groups).map((g) => {
      const thru = Math.max(0, ...groups[g].map((p: any) => byId[p.id]?.thru || 0));
      let f: any = null;
      for (const p of groups[g]) { const x = posById[p.id]; if (x && isFinite(x.lat) && (!f || (x.ts || 0) > (f.ts || 0))) f = x; }
      const gpsHole = f && now - (f.ts || 0) < FRESH_MS && f.hole ? Number(f.hole) : 0;
      return { key: rnd.code + g, groupId: g, label: g, thru, gpsHole, done: thru >= holes && thru > 0 };
    });
    const paceBy = new Map(computePace(roundPaceInputs(rnd, prog, paceCfg), now, paceCfg).groups.map((p) => [p.groupId, p]));
    const gs = Object.keys(groups).sort().map((g) => {
      const thru = Math.max(0, ...groups[g].map((p: any) => byId[p.id]?.thru || 0));
      const done = thru >= holes && thru > 0;
      // Latest GPS fix across the group — drives the live current-hole and the map dot.
      let fix: any = null;
      for (const p of groups[g]) { const f = posById[p.id]; if (f && isFinite(f.lat) && (!fix || (f.ts || 0) > (fix.ts || 0))) fix = f; }
      const live = !!fix && now - (fix.ts || 0) < FRESH_MS;
      const gpsHole = live && fix.hole ? Number(fix.hole) : 0;
      // Pace compares the hole they're actually ON (GPS) to where the clock says they should be,
      // falling back to holes scored when there's no live fix.
      const pg = paceBy.get(g);
      const pace = paceOf(pg);
      const mem = groups[g].map((p: any) => {
        const s = byId[p.id];
        return { name: p.name, txt: s && s.thru ? `${s.gross || "–"} (${fmtToPar(useNet ? s.toParNet : s.toParGross)})` : `${p.hcp ?? 0} hcp` };
      });
      // The hole the group is playing now: GPS hole, else the one after their last score.
      const curHole = gpsHole || pg?.curHole || (thru > 0 ? Math.min(holes, thru + 1) : 0);
      // Position the dot: live GPS if we have it, otherwise the tee of the hole they're on.
      let pos: { lat: number; lng: number } | null = null;
      let estimated = false;
      if (fix) { pos = { lat: fix.lat, lng: fix.lng }; estimated = !live; }
      else if (curHole > 0 && holePos[curHole]?.tee) { pos = { lat: holePos[curHole].tee[0], lng: holePos[curHole].tee[1] }; estimated = true; }
      const color = DOT_COLORS[colorI % DOT_COLORS.length];
      if (pos && !done) {
        dots.push({ key: rnd.code + g, label: g === "—" ? "•" : g, lat: pos.lat, lng: pos.lng, hole: curHole || undefined, color, fresh: live, estimated });
        colorI++;
      }
      return { g, thru, done, holes, pace, mem, live, gpsHole, curHole, dotColor: pos && !done ? color : null };
    });
    return { code: rnd.code, name: rnd.name || st?.courseName || rnd.code, outing: !!rnd.outing, gs };
  });
  const allGroups = views.flatMap((v) => v.gs);
  const outCount = allGroups.filter((x) => !x.done).length;
  const behindCount = allGroups.filter((x) => (x.pace.cls === "behind") && !x.done).length;
  const liveCount = allGroups.filter((x) => x.live && !x.done).length;

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head">
        <button className="backbtn" onClick={goHome}><ChevronLeft size={20} /></button>
        <h2>Clubhouse board</h2>
        {orgId ? <button className="backbtn" onClick={poll} aria-label="refresh"><RotateCcw size={17} className={loading ? "spin" : ""} /></button> : <span />}
      </header>

      <div className="panel">
        {!orgId ? (
          <>
            <div className="field"><span>Your organization</span>
              {myOrgs.length === 0 ? (
                <p className="hint">You're not a member of any organization yet. Create or join one under Course management, then your board appears here.</p>
              ) : (
                <div className="cards">{myOrgs.map((o) => (
                  <button key={o.orgId} className="ghostbtn" style={{ display: "flex", justifyContent: "space-between", width: "100%" }} onClick={() => pickOrg(o)}><span>{o.name || o.orgId}</span><span className="badge">{o.role}</span></button>
                ))}</div>
              )}
              <p className="hint" style={{ marginTop: 12 }}>This board shows only your organization's own outings — live scores, pace, and GPS dots.</p>
            </div>
          </>
        ) : (
          <>
            <div className="dash-meta">
              <div className="dm-title">{orgName}</div>
              <div className="dm-sub">Live field board{updated ? ` · updated ${new Date(updated).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}</div>
              <button className="linkbtn" style={{ marginTop: 6 }} onClick={() => { setOrgId(""); orgRef.current = ""; setOrgName(""); setCourse(null); setRounds([]); setGreens([]); setHolesGeo([]); setHolePos({}); greensFor.current = ""; }}>← Change organization</button>
            </div>

            <div className="ch-tiles">
              <div className="ch-tile"><b>{outCount}</b><span>groups out</span></div>
              <div className={`ch-tile ${behindCount ? "warn" : ""}`}><b>{behindCount}</b><span>behind pace</span></div>
              <div className="ch-tile"><b>{liveCount}</b><span>live on GPS</span></div>
            </div>

            {course && (
              <div className="ch-map">
                <Suspense fallback={<div className="cm-gl-load"><span className="spin sm" /> Loading course map…</div>}>
                  <CourseMapGL center={{ lat: course.lat, lng: course.lng }} greens={greens} groups={dots} holes={holesGeo} />
                </Suspense>
                {dots.length === 0 && <p className="hint" style={{ textAlign: "center", marginTop: 6 }}>{greens.length === 0 ? "This course has no saved hole map yet, so groups can't be placed on it. Open a round here once to build it." : "No groups out on the course right now."}</p>}
              </div>
            )}

            {views.length === 0 ? (
              <p className="hint" style={{ textAlign: "center", marginTop: 20 }}>No groups are out on this course right now. Rounds show up here the moment someone starts one.</p>
            ) : (
              views.map((v) => (
                <div className="field" key={v.code}>
                  <span>{v.name}{v.outing ? " · Outing" : ""}</span>
                  <div className="dash-groups">
                    {v.gs.map((grp) => (
                      <div className="grpcard" key={v.code + grp.g}>
                        <div className="grpcard-top">
                          {grp.dotColor && <span className={`livedot ${grp.live ? "" : "stale"}`} style={{ background: grp.dotColor }} />}
                          <b>{grp.g === "—" ? "Group" : `Group ${grp.g}`}</b>
                          {grp.done ? <span className="pacebadge onpace">Done</span> : (grp.thru > 0 || grp.live) && grp.pace.cls !== "unknown" ? <span className={`pacebadge ${grp.pace.cls}`}>{grp.pace.label}</span> : null}
                          <span className="grpthru">{grp.done ? "finished" : grp.curHole ? `hole ${grp.curHole}${grp.live ? " · live" : ""}` : "not started"}</span>
                        </div>
                        <div className="grpmem">{grp.mem.map((m, i) => (<div className="grpm" key={i}><span>{m.name}</span><em>{m.txt}</em></div>))}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
            <p className="hint">Pace compares the hole each group is on (live GPS, or holes scored) with a {fmtDuration(paceCfg.targetMin18)} round spread by par, from the group's tee time. Outings without a start time show no pace. Dots on the map update as phones share location.</p>
          </>
        )}
      </div>
    </div></div>
  );
}
