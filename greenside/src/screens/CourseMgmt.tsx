import { useState, useEffect, useRef, lazy, Suspense } from "react";
import {
  LayoutGrid, Flag, Trophy, Activity, Building2, BarChart3, Users, Settings as SettingsIcon,
  ChevronLeft, Menu, Plus, MapPin, Copy, Check, KeyRound, LogOut, Maximize2, Crosshair, RotateCcw,
  Calendar, QrCode,
} from "lucide-react";
import { getAccount, authHeaders, generateRecoveryCodes, rotateSecret } from "../lib/account";
import {
  createOrg, getOrg, inviteStaff, acceptInvite, setRole, revokeStaff, setBranding,
  transferInitiate, transferApply, resetTestOrg, ensureTestClub, getOutingDetail, setOutingSchedule,
  type OrgView, type OrgRole,
} from "../lib/org";
import { computeStandings, fmtToPar } from "../lib/golf";
import { QRCodeSVG } from "qrcode.react";

// Deep link for an outing detail page: #/org/outing/<orgId>/<code> — identifies both org and outing,
// so a refresh or a shared link reopens exactly this outing (re-authorized server-side on every load).
function parseDetailHash(): { orgId: string; code: string } | null {
  const m = location.hash.match(/^#\/org\/outing\/([A-Za-z0-9_-]+)\/([A-Za-z0-9]+)/);
  return m ? { orgId: m[1], code: m[2].toUpperCase() } : null;
}
import type { Green, GroupDot } from "../components/CourseMap";
const CourseMapGL = lazy(() => import("../components/CourseMapGL"));

const DOT_COLORS = ["#2563eb", "#dc2626", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#4d7c0f", "#b45309"];
const FRESH_MS = 45000;   // a fix older than this reads as stale (derived client-side from the timestamp)
const DROP_MS = 120000;   // after this long with no successful poll, sensitive precise state is cleared
const ROLES: OrgRole[] = ["admin", "manager", "proshop", "viewer"];
const roleLabel: Record<OrgRole, string> = { owner: "Owner", admin: "Administrator", manager: "Event manager", proshop: "Pro-shop", viewer: "Viewer" };

type Section = "overview" | "outings" | "leagues" | "live" | "clubhouse" | "reports" | "staff" | "settings";
const NAV: { id: Section; label: string; icon: any; planned?: boolean; admin?: boolean }[] = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "outings", label: "Outings", icon: Flag },
  { id: "leagues", label: "Leagues", icon: Trophy, planned: true },
  { id: "live", label: "Live Course", icon: Activity },
  { id: "clubhouse", label: "Clubhouse", icon: Building2, planned: true },
  { id: "reports", label: "Reports", icon: BarChart3, planned: true },
  { id: "staff", label: "Staff", icon: Users, admin: true },
  { id: "settings", label: "Settings", icon: SettingsIcon, admin: true },
];
const titleOf: Record<Section, [string, string]> = {
  overview: ["Overview", "Your club at a glance"],
  outings: ["Outings", "Create and manage events"],
  leagues: ["Leagues", "Season-long play"],
  live: ["Live Course", "Live GPS, groups & pace across the course"],
  clubhouse: ["Clubhouse", "Branded field-board page (planned)"],
  reports: ["Reports", "Results & paperwork"],
  staff: ["Staff", "Who can run this club"],
  settings: ["Settings", "Branding, ownership & security"],
};
const fmtAge = (ms?: number) => {
  if (ms == null || !isFinite(ms)) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60); return `${m} min ago`;
};

// Build the operational Live Course view from the real org board + saved hole map. Freshness comes
// from the server (position.fresh / ageMs); nothing here is fabricated.
function buildBoard(rounds: any[], holePos: Record<number, { tee: number[]; green: number[] }>) {
  const dots: GroupDot[] = [];
  let colorI = 0;
  const groups: any[] = [];
  const events: { code: string; name: string }[] = [];
  rounds.forEach((rnd: any) => {
    const st = rnd.state || {};
    const posById: Record<string, any> = rnd.positions || {};
    const fmt = (["net", "gross", "stableford", "chicago"].find((f: string) => st?.formats?.[f]) || "net") as string;
    const useNet = st?.handicapMode !== "gross" && fmt === "net";
    const standings = computeStandings(st, fmt);
    const byId: Record<string, any> = Object.fromEntries(standings.map((s: any) => [s.id, s]));
    const holes = st?.course?.length || 18;
    const byGroup: Record<string, any[]> = {};
    (st?.players || []).forEach((p: any) => { const g = p.group || "—"; (byGroup[g] ||= []).push(p); });
    events.push({ code: rnd.code, name: rnd.name || st?.courseName || rnd.code });
    Object.keys(byGroup).sort().forEach((g) => {
      const mem = byGroup[g];
      const thru = Math.max(0, ...mem.map((p: any) => byId[p.id]?.thru || 0));
      const done = thru >= holes && thru > 0;
      // latest fix across the group; prefer a fresh one
      const nowT = Date.now();
      let fix: any = null;
      for (const p of mem) { const f = posById[p.id]; if (f && isFinite(f.lat) && (!fix || (f.ts || 0) > (fix.ts || 0))) fix = f; }
      // Freshness derived from the server timestamp client-side, so a marker ages (and greys out) even
      // when polling stalls — never shown as "live" past the window.
      const live = !!fix && (nowT - (fix.ts || 0)) <= FRESH_MS;
      const gpsHole = live && fix.hole ? Number(fix.hole) : 0;
      const curHole = gpsHole || (thru > 0 ? Math.min(holes, thru + 1) : 0);
      let pos: { lat: number; lng: number } | null = null;
      let estimated = false;
      if (fix) { pos = { lat: fix.lat, lng: fix.lng }; estimated = !live; }
      else if (curHole > 0 && holePos[curHole]?.tee) { pos = { lat: holePos[curHole].tee[0], lng: holePos[curHole].tee[1] }; estimated = true; }
      const color = DOT_COLORS[colorI % DOT_COLORS.length];
      if (pos && !done) { dots.push({ key: rnd.code + g, label: g === "—" ? "•" : g, lat: pos.lat, lng: pos.lng, hole: curHole || undefined, color, fresh: live, estimated }); colorI++; }
      const freshFix = (f: any) => f && (nowT - (f.ts || 0)) <= FRESH_MS;
      const sharingCount = mem.filter((p: any) => freshFix(posById[p.id])).length;
      const roster = mem.map((p: any) => {
        const s = byId[p.id]; const f = posById[p.id];
        const share = freshFix(f) ? "sharing" : f ? "stale" : "off";
        return { name: p.name, share, score: s && s.thru ? `${s.gross || "–"} (${fmtToPar(useNet ? s.toParNet : s.toParGross)})` : `${p.hcp ?? 0} hcp` };
      });
      const source = live ? "Measured GPS" : fix ? "Stale (last GPS fix)" : (pos ? "Estimated from scoring hole" : "No location");
      groups.push({
        key: rnd.code + g, eventCode: rnd.code, eventName: rnd.name || st?.courseName || rnd.code,
        label: g === "—" ? "Group" : `Group ${g}`, groupId: g, color: pos && !done ? color : null,
        thru, holes, done, curHole, gpsHole, live, estimated, source,
        ageMs: fix ? (nowT - (fix.ts || 0)) : null, acc: fix && isFinite(fix.acc) ? fix.acc : null,
        lat: pos?.lat, lng: pos?.lng, sharingCount, total: mem.length, roster,
      });
    });
  });
  return { dots, groups, events };
}

export default function CourseMgmt() {
  const acct = getAccount();
  const [section, setSection] = useState<Section>("overview");
  const [drawer, setDrawer] = useState(false);
  const [myOrgs, setMyOrgs] = useState<any[]>([]);
  const [orgId, setOrgId] = useState<string>("");
  const orgRef = useRef("");
  const [view, setView] = useState<OrgView | null>(null);
  const [msg, setMsg] = useState("");

  // board / live-course state
  const [rounds, setRounds] = useState<any[]>([]);
  const [greens, setGreens] = useState<Green[]>([]);
  const [holesGeo, setHolesGeo] = useState<any[]>([]);
  const [holePos, setHolePos] = useState<Record<number, { tee: number[]; green: number[] }>>({});
  const [course, setCourse] = useState<{ lat: number; lng: number } | null>(null);
  const greensFor = useRef("");
  const [updated, setUpdated] = useState(0);
  const [connErr, setConnErr] = useState<"" | "network" | "denied">("");
  const lastOkRef = useRef(0);
  const reqSeqRef = useRef(0);      // monotonic poll sequence
  const appliedSeqRef = useRef(0);  // highest sequence whose result has been applied (ordering guard)
  const [, setTick] = useState(0); // forces re-render so client-side freshness/age advances between polls

  // live-course UI
  const [lcTab, setLcTab] = useState<"map" | "pace" | "lb">("map");
  const [fEvent, setFEvent] = useState("all");
  const [fGroup, setFGroup] = useState("all");
  const [fShare, setFShare] = useState("all");
  const [sel, setSel] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ lat: number; lng: number; key?: string } | null>(null);
  const [fs, setFs] = useState(false);
  const [selCourse, setSelCourse] = useState<string>(""); // selected physical course (when events span several)
  const [markerMode, setMarkerMode] = useState<"group" | "individual">("group");

  // forms
  const [newName, setNewName] = useState("");
  const [joinStr, setJoinStr] = useState("");
  const [inviteRole, setInviteRole] = useState<OrgRole>("manager");
  const [inviteOut, setInviteOut] = useState("");
  const [brandName, setBrandName] = useState("");
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [copied, setCopied] = useState("");

  // Outing detail deep-link (A.1): which outing code (if any) is open as a detail page.
  const [detailCode, setDetailCode] = useState<string>(() => parseDetailHash()?.code || "");

  const goGolf = () => { location.hash = ""; };
  const openOutingDetail = (code: string) => { location.hash = `#/org/outing/${orgRef.current}/${code}`; };
  const backToOutings = () => { location.hash = "#/org"; setDetailCode(""); setSection("outings"); };
  // Event-specific Live Course: pre-select this outing's event + physical course, then show Live Course.
  const openOutingLive = (code: string, courseKey?: string | null) => {
    let ck = courseKey || null;
    if (!ck) { const rnd = rounds.find((r: any) => r.code === code); const st = rnd?.state; if (st && isFinite(st.lat) && isFinite(st.lng)) ck = `${Number(st.lat).toFixed(4)},${Number(st.lng).toFixed(4)}`; }
    if (ck) setSelCourse(ck);
    setFEvent(code); setSel(null); setFocus(null); setDetailCode(""); setSection("live");
    if (parseDetailHash()) location.hash = "#/org";
  };
  const copy = async (t: string, k: string) => { try { await navigator.clipboard.writeText(t); setCopied(k); setTimeout(() => setCopied(""), 1400); } catch { /* */ } };

  const loadOrgs = async () => {
    try {
      const r = await fetch("/api/account/me", { headers: authHeaders() }); const d: any = await r.json(); setMyOrgs(d.orgs || []);
      // If the page was opened on an outing deep link, open THAT org; otherwise the first one.
      const want = parseDetailHash()?.orgId;
      if (!orgRef.current) {
        if (want && (d.orgs || []).some((o: any) => o.orgId === want)) openOrg(want);
        else if ((d.orgs || []).length) openOrg(d.orgs[0].orgId);
      }
    } catch { /* */ }
  };
  // Clear all sensitive/derived GPS state (on org/account change, auth failure, or a prolonged outage).
  const clearSensitive = () => {
    setRounds([]); setGreens([]); setHolesGeo([]); setHolePos({}); setCourse(null);
    setSel(null); setFocus(null); greensFor.current = ""; lastOkRef.current = 0;
  };
  const openOrg = async (id: string) => {
    setOrgId(id); orgRef.current = id; clearSensitive(); setConnErr("");
    const v = await getOrg(id); if (orgRef.current !== id) return; // discard if the org changed meanwhile
    setView(v); if (v) setBrandName(v.org.branding?.displayName || "");
    poll();
  };
  const poll = async () => {
    const forOrg = orgRef.current; if (!forOrg) return;
    // Request ordering: each poll takes a monotonic sequence number. A result is applied only if no
    // newer-STARTED poll has already applied (seq >= appliedSeq). This guarantees an older successful
    // response can NEVER restore sensitive state after a newer authorization failure or org change —
    // last-started-wins — complementing the org-identity guard below.
    const seq = ++reqSeqRef.current;
    const fresh = () => orgRef.current === forOrg && seq >= appliedSeqRef.current;
    try {
      const r = await fetch(`/api/org/${forOrg}/board`, { headers: authHeaders() });
      if (!fresh()) return; // superseded by a newer poll or an org change — discard
      if (r.status === 401 || r.status === 403) {
        // revoked / permission change: drop sensitive state immediately and revalidate membership
        appliedSeqRef.current = seq;
        clearSensitive(); setConnErr("denied");
        const v = await getOrg(forOrg).catch(() => null); if (orgRef.current === forOrg) setView(v);
        return;
      }
      if (!r.ok) { setConnErr("network"); return; }
      const d: any = await r.json(); if (!fresh()) return;
      appliedSeqRef.current = seq;
      setRounds(d.rounds || []); setUpdated(Date.now()); lastOkRef.current = Date.now(); setConnErr("");
      // Geometry is loaded per SELECTED course by the effect below — not from the first round — so one
      // course's layout is never used for another.
    } catch {
      if (orgRef.current !== forOrg) return;
      setConnErr("network");
      // after a prolonged outage, don't keep showing precise coordinates that may be stale
      if (lastOkRef.current && Date.now() - lastOkRef.current > DROP_MS) clearSensitive();
    }
  };
  const fetchGreens = async (lat: number, lng: number, forOrg: string) => {
    const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    try {
      const r = await fetch(`/api/holemap?lat=${lat}&lng=${lng}`); const d: any = await r.json();
      // P1 — discard a late geometry response if the org or the selected course changed meanwhile, so
      // one course's geometry is never applied to another.
      if (orgRef.current !== forOrg || greensFor.current !== key) return;
      const holes = (d?.available && Array.isArray(d.holes) ? d.holes : []);
      setGreens(holes.filter((h: any) => h.greenC && isFinite(h.greenC[0])).map((h: any) => ({ num: h.ref || 0, lat: h.greenC[0], lng: h.greenC[1] })));
      const pos: Record<number, { tee: number[]; green: number[] }> = {};
      holes.forEach((h: any) => { if (h.ref && Array.isArray(h.tee) && Array.isArray(h.greenC)) pos[h.ref] = { tee: h.tee, green: h.greenC }; });
      setHolePos(pos); setHolesGeo(holes);
    } catch { if (orgRef.current === forOrg && greensFor.current === key) { setGreens([]); setHolePos({}); setHolesGeo([]); } }
  };

  useEffect(() => { if (acct) loadOrgs(); /* eslint-disable-next-line */ }, []);
  useEffect(() => { if (!orgId) return; const t = setInterval(poll, 20000); return () => clearInterval(t); /* eslint-disable-next-line */ }, [orgId]);
  // Keep the outing-detail deep link in sync with the URL (navigation, back/forward, refresh).
  useEffect(() => {
    const sync = () => {
      const d = parseDetailHash();
      setDetailCode(d?.code || "");
      if (d && orgRef.current && orgRef.current !== d.orgId) openOrg(d.orgId);
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
    /* eslint-disable-next-line */
  }, []);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 10000); return () => clearInterval(t); }, []); // advance client-side freshness between polls
  // P1 — load geometry for the SELECTED physical course only (never the first round's), re-running when
  // the course set or selection changes; late responses are discarded by fetchGreens.
  useEffect(() => {
    const cs = Array.from(new Map(rounds.filter((r: any) => r.state && isFinite(r.state.lat) && isFinite(r.state.lng)).map((r: any) => { const k = `${r.state.lat.toFixed(4)},${r.state.lng.toFixed(4)}`; return [k, { lat: r.state.lat, lng: r.state.lng }]; })).entries());
    const eff = cs.find(([k]) => k === selCourse) || cs[0];
    if (!eff) { if (greensFor.current) { setCourse(null); setGreens([]); setHolePos({}); setHolesGeo([]); greensFor.current = ""; } return; }
    const [key, c] = eff;
    setCourse({ lat: c.lat, lng: c.lng });
    if (greensFor.current !== key) { greensFor.current = key; fetchGreens(c.lat, c.lng, orgRef.current); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selCourse, rounds]);

  if (!acct) {
    return (
      <div className="gs"><div className="frame home">
        <header className="dash-head"><button className="backbtn" onClick={goGolf}><ChevronLeft size={20} /></button><h2>Course management</h2><span /></header>
        <div className="panel"><p className="hint" style={{ textAlign: "center" }}>Course accounts are tied to your Greenside account. Sign in or create one first.</p>
          <button className="primary" onClick={() => { location.hash = "#/profile"; }}>Go to your profile</button></div>
      </div></div>
    );
  }

  const role = view?.role;
  const isTest = view?.org.env === "test";
  const canStaff = role === "owner" || role === "admin";
  const canEvents = role === "owner" || role === "admin" || role === "manager";
  // P1 — physical courses present on the board; everything below is scoped to the selected one so a
  // group is never estimated or drawn using another course's geometry.
  const courses = Array.from(new Map(rounds.filter((r: any) => r.state && isFinite(r.state.lat) && isFinite(r.state.lng)).map((r: any) => { const k = `${r.state.lat.toFixed(4)},${r.state.lng.toFixed(4)}`; return [k, { key: k, name: r.state.courseName || r.name || "Course", lat: r.state.lat, lng: r.state.lng }]; })).values());
  const effCourseKey = (courses.find((c) => c.key === selCourse) || courses[0])?.key || "";
  const courseRounds = effCourseKey ? rounds.filter((r: any) => r.state && isFinite(r.state.lat) && `${r.state.lat.toFixed(4)},${r.state.lng.toFixed(4)}` === effCourseKey) : rounds;
  const board = buildBoard(courseRounds, holePos);
  // apply filters
  const fGroups = board.groups.filter((g) =>
    (fEvent === "all" || g.eventCode === fEvent) &&
    (fGroup === "all" || g.groupId === fGroup) &&
    (fShare === "all" || (fShare === "sharing" ? g.sharingCount > 0 : g.sharingCount === 0))
  );
  const fKeys = new Set(fGroups.map((g) => g.key));
  const groupDots = board.dots.filter((d) => fKeys.has(d.key));
  // P1 — individual mode: a measured marker per consenting golfer (fresh fixes only; never estimates,
  // so a non-sharing golfer is never implied to be at a measured spot).
  const nowI = Date.now(); const indivDots: GroupDot[] = []; let ci = 0;
  courseRounds.forEach((rnd: any) => {
    if (fEvent !== "all" && rnd.code !== fEvent) return;
    const posById = rnd.positions || {};
    (rnd.state?.players || []).forEach((p: any) => {
      if (fGroup !== "all" && (p.group || "—") !== fGroup) return;
      if (fShare === "off") return;
      const f = posById[p.id];
      if (f && isFinite(f.lat) && (nowI - (f.ts || 0)) <= FRESH_MS) indivDots.push({ key: rnd.code + ":" + p.id, label: (p.name || "?").slice(0, 1).toUpperCase(), lat: f.lat, lng: f.lng, hole: f.hole, color: DOT_COLORS[ci++ % DOT_COLORS.length], fresh: true, estimated: false });
    });
  });
  const fDots = markerMode === "individual" ? indivDots : groupDots;
  const groupsOut = board.groups.filter((g) => !g.done).length;
  const liveOnGps = board.groups.filter((g) => g.live && !g.done).length;
  const sharingGroups = board.groups.filter((g) => g.sharingCount > 0).length;
  const selG = fGroups.find((g) => g.key === sel) || board.groups.find((g) => g.key === sel) || null;

  const doCreate = async () => { setMsg(""); if (!newName.trim()) return; const r = await createOrg(newName.trim()); if (r.ok && r.orgId) { setNewName(""); await loadOrgs(); openOrg(r.orgId); } else setMsg(r.error || "Couldn't create that organization."); };
  const doJoin = async () => { setMsg(""); const [id, code] = joinStr.split("~"); if (!id || !code) { setMsg("Paste the full invite (organization~code)."); return; } const r = await acceptInvite(id.trim(), code.trim()); if (r.ok) { setJoinStr(""); await loadOrgs(); openOrg(id.trim()); } else setMsg(r.error || "That invite didn't work."); };
  const doTestClub = async () => { const r = await ensureTestClub(); if (r.ok && r.orgId) { await loadOrgs(); openOrg(r.orgId); } else setMsg(r.error || "Only a platform owner can set up the test club."); };
  const doInvite = async () => { if (!orgId) return; const r = await inviteStaff(orgId, inviteRole); if (r.ok && r.code) setInviteOut(`${orgId}~${r.code}`); else setMsg(r.error || "Couldn't create an invite."); };
  const doRole = async (id: string, r: OrgRole) => { if (!orgId) return; await setRole(orgId, id, r); openOrg(orgId); };
  const doRevoke = async (id: string) => { if (!orgId) return; await revokeStaff(orgId, id); openOrg(orgId); };
  const doBrand = async () => { if (!orgId) return; await setBranding(orgId, { displayName: brandName.trim() }); openOrg(orgId); setMsg("Branding saved."); };
  const doTransferStart = async (id: string) => { if (!orgId) return; await transferInitiate(orgId, id); setMsg("Transfer offered — it applies once they accept and you confirm."); };
  const doTransferApply = async () => { if (!orgId) return; const r = await transferApply(orgId); setMsg(r.ok ? "Ownership transferred." : (r.error || "They haven't accepted yet.")); openOrg(orgId); };
  const doReset = async () => { if (!orgId) return; const r = await resetTestOrg(orgId); setMsg(r.ok ? "Event list cleared (join codes still work)." : "Reset is only available on the test club."); openOrg(orgId); };
  const doRecovery = async () => { const r = await generateRecoveryCodes(); if (r.ok && r.codes) setRecovery(r.codes); else setMsg(r.error || "Set a username + password in your profile first."); };
  const doSignout = async () => { const r = await rotateSecret(); setMsg(r.ok ? "Signed out of all other devices." : (r.error || "Couldn't sign out other devices.")); };

  const go = (s: Section) => { setSection(s); setDrawer(false); setMsg(""); };
  const [t, sub] = detailCode ? ["Outing", "Event detail & management"] : titleOf[section];

  // ---------- section renderers ----------
  const Empty = ({ icon: Ic, title, sub2 }: any) => (
    <div className="cm-empty"><div className="eic"><Ic size={22} /></div><p>{title}</p><p className="s">{sub2}</p></div>
  );

  const noOrg = !orgId;

  const Overview = () => (
    <>
      {noOrg ? (
        <>
          <Empty icon={Building2} title="You're not in a course organization yet." sub2="Create one, join with an invite, or (platform owner) open the test club." />
          <div className="cm-panel"><h3>Create an organization</h3>
            <input className="cm-input" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Riverside Golf Club" onKeyDown={(e) => e.key === "Enter" && doCreate()} />
            <button className="cm-btn primary sm" style={{ marginTop: 9 }} onClick={doCreate}>Create</button></div>
          <div className="cm-panel"><h3>Join with an invite</h3>
            <input className="cm-input" value={joinStr} onChange={(e) => setJoinStr(e.target.value)} placeholder="Paste the invite (organization~code)" onKeyDown={(e) => e.key === "Enter" && doJoin()} />
            <button className="cm-btn ghost sm" style={{ marginTop: 9 }} onClick={doJoin}>Join</button></div>
          <div className="cm-panel"><h3>Platform owner</h3>
            <p className="cm-help" style={{ marginTop: 0, marginBottom: 9 }}>Open the permanent GSS Test Golf Club — a sandbox that uses the real system but never live data.</p>
            <button className="cm-btn ghost sm" onClick={doTestClub}>Set up / open the test club</button></div>
        </>
      ) : (
        <>
          <div className="cm-hero">
            <div className="crest"><Flag size={24} /></div>
            <div><h2>{view?.org.name || orgId}</h2>
              <div className="cm-tags"><span className="cm-tag role">{role ? roleLabel[role] : ""}</span>{isTest && <span className="cm-tag env">Sandbox (test)</span>}</div></div>
            <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
              {canStaff && <button className="cm-btn ghost sm" onClick={() => go("staff")}>Invite staff</button>}
              <button className="cm-btn ghost sm" onClick={() => go("live")}>View Live Course</button></div>
          </div>
          <div className="cm-qa">
            {canEvents && <button className="cm-qacard feature" onClick={() => go("outings")}><div className="ic"><Plus size={20} /></div><div className="t" style={{ color: "#fff" }}>Create an outing</div><div className="d">Set up a live-scored event.</div></button>}
            <button className="cm-qacard accent" onClick={() => go("live")}><div className="ic"><MapPin size={19} /></div><div className="t">View Live Course</div><div className="d">Golfers' live GPS, groups &amp; pace.</div></button>
            {canStaff && <button className="cm-qacard" onClick={() => go("staff")}><div className="ic"><Users size={19} /></div><div className="t">Invite staff</div><div className="d">Add pro-shop &amp; managers.</div></button>}
          </div>
          <div className="cm-stats">
            <div className="cm-stat"><div className="lab">Groups out</div><div className="num">{groupsOut}</div><div className="h">On the course now</div></div>
            <div className="cm-stat"><div className="lab">Live on GPS</div><div className="num">{liveOnGps}</div><div className="h">{sharingGroups} of {board.groups.length || 0} groups sharing</div></div>
            <div className="cm-stat"><div className="lab">Events</div><div className="num">{(view?.events || []).length}</div><div className="h">In this club</div></div>
            <div className="cm-stat planned"><div className="lab">Active leagues</div><div className="num">—</div><div className="h">Season play (planned)</div></div>
          </div>
          <div className="cm-grid2">
            <div className="cm-panel"><h3><Activity size={15} className="ph-ic" style={{ color: "var(--brass)" }} /> Live activity <button className="r" onClick={() => go("live")}>Open Live Course →</button></h3>
              {liveOnGps === 0 ? <Empty icon={Activity} title="No groups are live on GPS right now." sub2="When a group shares location during an outing, you'll see it here and on the Live Course map." />
                : board.groups.filter((g) => g.live && !g.done).slice(0, 6).map((g) => (
                  <div className="cm-roster" key={g.key}><span style={{ width: 10, height: 10, borderRadius: 3, background: g.color || "#999" }} /><div style={{ flex: 1 }}><div className="nm">{g.label} · {g.eventName}</div><div className="sub">Hole {g.curHole || "—"} · updated {fmtAge(g.ageMs)}</div></div><span className="cm-chip ok">{g.sharingCount}/{g.total} sharing</span></div>
                ))}
            </div>
            <div className="cm-panel"><h3>Get started</h3>
              <div className="cm-roster"><span className="av" style={{ background: "var(--under)", color: "#fff" }}><Check size={15} /></span><div style={{ flex: 1 }}><div className="nm">Open your club</div><div className="sub">Done</div></div></div>
              <div className="cm-roster"><span className="av">2</span><div style={{ flex: 1 }}><div className="nm">Create your first outing</div><div className="sub">Pick a course &amp; format</div></div><button className="cm-btn ghost sm" onClick={() => go("outings")}>Go</button></div>
              {canStaff && <div className="cm-roster"><span className="av">3</span><div style={{ flex: 1 }}><div className="nm">Invite your staff</div><div className="sub">Pro-shop &amp; managers</div></div><button className="cm-btn ghost sm" onClick={() => go("staff")}>Go</button></div>}
              {canStaff && <div className="cm-roster"><span className="av">4</span><div style={{ flex: 1 }}><div className="nm">Set club branding</div><div className="sub">Name golfers see</div></div><button className="cm-btn ghost sm" onClick={() => go("settings")}>Go</button></div>}
            </div>
          </div>
        </>
      )}
    </>
  );

  const Outings = () => (
    <>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 14 }}>
        <div className="cm-help" style={{ marginTop: 0 }}>Events owned by this club</div>
        {canEvents && <a className="cm-btn primary sm" href="#/outing" style={{ marginLeft: "auto", textDecoration: "none" }}><Plus size={15} /> Create outing</a>}
      </div>
      <div className="cm-panel"><h3>Outings</h3>
        {(view?.events || []).filter((e) => e.type === "outing").length === 0
          ? <Empty icon={Flag} title="No outings yet." sub2="Create one to generate a live scorecard and a public leaderboard your golfers can follow." />
          : (view?.events || []).filter((e) => e.type === "outing").map((e) => {
            const b = board.groups.filter((g) => g.eventCode === e.code);
            const liveN = b.filter((g) => g.live && !g.done).length;
            return <div className="cm-roster od-row" key={e.code} role="button" tabIndex={0} onClick={() => openOutingDetail(e.code)} onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); openOutingDetail(e.code); } }}><span className="av"><Flag size={15} /></span><div style={{ flex: 1, minWidth: 0 }}><div className="nm">{e.name || e.code}</div><div className="sub">Code {e.code}{e.env === "test" ? " · test" : ""}{liveN ? ` · ${liveN} live` : ""}</div></div><button className="cm-btn ghost sm" onClick={(ev) => { ev.stopPropagation(); openOutingLive(e.code); }}>Live Course</button><ChevronLeft size={16} style={{ transform: "rotate(180deg)", opacity: 0.4, flexShrink: 0 }} /></div>;
          })}
      </div>
    </>
  );

  const Planned = ({ icon: Ic, title, lines }: any) => (
    <div className="cm-planned"><div className="pic"><Ic size={28} /></div><h2>{title}</h2><div className="tg">Planned — later phase</div>
      <p>{lines}</p></div>
  );

  // Stage A.1 — deep-linkable outing detail page. Reads ONE scoped, re-authorized response; reuses the
  // authoritative scoring engine; shows only truthful, data-backed figures; surfaces only real actions.
  const OutingDetail = ({ code }: { code: string }) => {
    const [d, setD] = useState<any>(null);
    const [status, setStatus] = useState<"loading" | "ok" | "denied" | "notfound" | "error">("loading");
    const [editing, setEditing] = useState(false);
    const [schedLocal, setSchedLocal] = useState("");
    const [schedTz, setSchedTz] = useState("");
    const [saving, setSaving] = useState(false);
    const seqRef = useRef(0);

    const load = async () => {
      const my = ++seqRef.current;
      const res = await getOutingDetail(orgRef.current, code);
      if (my !== seqRef.current) return;               // late-response guard
      if (res.status === 401 || res.status === 403) { setD(null); setStatus("denied"); return; }
      if (res.status === 404) { setD(null); setStatus("notfound"); return; }
      if (!res.ok) { setStatus("error"); return; }
      setD(res); setStatus("ok");
    };
    useEffect(() => {
      setStatus("loading"); setD(null); load();
      const t = setInterval(load, 20000);
      return () => clearInterval(t);
      /* eslint-disable-next-line */
    }, [code, orgId]);

    const o = d?.outing;
    useEffect(() => {
      if (!o) return;
      setSchedTz(o.schedule?.tz || Intl.DateTimeFormat().resolvedOptions().timeZone || "");
      if (o.schedule?.startsAt) {
        const dt = new Date(o.schedule.startsAt); const pad = (n: number) => String(n).padStart(2, "0");
        setSchedLocal(`${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`);
      } else setSchedLocal("");
      /* eslint-disable-next-line */
    }, [o?.code, o?.schedule?.startsAt, o?.schedule?.tz]);

    const back = <button className="cm-btn ghost sm" onClick={backToOutings}><ChevronLeft size={15} /> Outings</button>;
    if (status === "loading") return <div className="cm-panel">{back}<p className="cm-help" style={{ marginTop: 10 }}>Loading outing…</p></div>;
    if (status === "denied") return <div className="cm-panel">{back}<Empty icon={Flag} title="You don't have access to this outing." sub2="It may belong to another club, or your access changed." /></div>;
    if (status === "notfound") return <div className="cm-panel">{back}<Empty icon={Flag} title="Outing not found." sub2="It may have been removed, or the link is for a different club." /></div>;
    if (status === "error" || !o) return <div className="cm-panel">{back}<p className="cm-help" style={{ marginTop: 10 }}>Couldn't load this outing. <button className="cm-btn ghost sm" onClick={load}>Retry</button></p></div>;

    // authoritative scoring via the existing engine
    const st: any = { players: o.players, scores: o.scores, course: (o.holes || []).map((h: any) => ({ num: h.num, par: h.par, si: h.si })), handicapMode: o.handicapMode, formats: o.formats, teamMode: o.teamMode, teamScores: o.teamScores, teams: o.teams, sixesMode: o.sixesMode, wolf: o.wolf };
    const fmt = (["net", "gross", "stableford", "chicago"].find((f: string) => o.formats?.[f]) || "net") as string;
    const useNet = o.handicapMode !== "gross" && fmt === "net";
    const standings = computeStandings(st, fmt);
    const byId: Record<string, any> = Object.fromEntries(standings.map((s: any) => [s.id, s]));
    const holeCount = o.holeCount || 18;
    const byGroup: Record<string, any[]> = {};
    (o.players || []).forEach((p: any) => { const g = (p.group == null || p.group === "") ? "—" : String(p.group); (byGroup[g] ||= []).push(p); });
    const groupKeys = Object.keys(byGroup).sort();
    // per-group "thru": team-ball formats use the team's entered holes (NOT a per-golfer score), so a
    // team event is never implied to need an individual score for every golfer. Denominator = holeCount.
    const groupThru = (g: string) => {
      if (o.teamMode && o.teamScores && o.teamScores[g]) return Math.min(holeCount, Object.keys(o.teamScores[g]).length);
      return Math.min(holeCount, Math.max(0, ...byGroup[g].map((p: any) => byId[p.id]?.thru || 0)));
    };
    const rosterSize = (o.players || []).length;
    const scoringGroups = groupKeys.filter((g) => groupThru(g) > 0).length;
    const anyScores = groupKeys.some((g) => groupThru(g) > 0);
    const allEntered = groupKeys.length > 0 && groupKeys.every((g) => groupThru(g) >= holeCount);
    const scoringLabel = !anyScores ? "No scores entered yet" : allEntered ? "All holes entered" : "Scoring in progress";
    const gpsLabel = d.gps.golfers > 0 ? `${d.gps.golfers} sharing GPS now${d.gps.groups ? ` · ${d.gps.groups} group${d.gps.groups > 1 ? "s" : ""}` : ""}` : "No one sharing GPS now";
    const joinLink = `${location.origin}${location.pathname}#/r/${o.code}`;
    const fmtNames = Object.entries(o.formats || {}).filter(([, v]) => v).map(([k]) => k[0].toUpperCase() + k.slice(1)).join(" · ") || "Net";
    const schedText = o.schedule?.startsAt
      ? new Date(o.schedule.startsAt).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + (o.schedule.tz ? ` (${o.schedule.tz})` : "")
      : "Not scheduled";

    const saveSchedule = async (clear?: boolean) => {
      setSaving(true);
      let startsAt: number | null = null;
      if (!clear && schedLocal) { const t = new Date(schedLocal).getTime(); if (isFinite(t)) startsAt = t; }
      const r = await setOutingSchedule(orgRef.current, o.code, startsAt, clear ? "" : schedTz);
      setSaving(false);
      if (r && r.ok) { setEditing(false); load(); }
    };

    return (
      <>
        <div className="od-head">{back}{o.env === "test" && <span className="cm-chip">Sandbox · test</span>}
          <button className="cm-btn ghost sm" style={{ marginLeft: "auto" }} onClick={() => copy(joinLink, "join")}>{copied === "join" ? <Check size={14} /> : <Copy size={14} />} Join link</button></div>

        <div className="cm-panel"><div className="od-top">
          <div className="od-flag"><Flag size={22} /></div>
          <div style={{ minWidth: 0, flex: 1 }}><h2 style={{ margin: 0 }}>{o.name}</h2>
            <div className="cm-help" style={{ marginTop: 2 }}>{o.courseName || "Course not set"} · {fmtNames} · Code {o.code}</div></div>
          <div className="od-qr"><QRCodeSVG value={joinLink} size={84} bgColor="#ffffff" fgColor="#0f5a37" level="M" /><div className="cm-help" style={{ textAlign: "center", marginTop: 4, fontSize: 11 }}><QrCode size={11} /> Scan to join</div></div>
        </div></div>

        <div className="od-grid">
          <div className="cm-panel"><div className="sh">Schedule</div>
            {!editing ? (
              <div className="cm-roster"><span className="av"><Calendar size={15} /></span><div style={{ flex: 1 }}><div className="nm">{schedText}</div><div className="sub">{o.schedule?.startsAt ? "Event start time" : "No start time set"}</div></div>
                {d.canManageEvents && <button className="cm-btn ghost sm" onClick={() => setEditing(true)}>{o.schedule?.startsAt ? "Edit" : "Set"}</button>}</div>
            ) : (
              <div className="cm-field"><label>Start date &amp; time</label>
                <input className="cm-input" type="datetime-local" value={schedLocal} onChange={(e) => setSchedLocal(e.target.value)} />
                <label style={{ marginTop: 8 }}>Time zone</label>
                <input className="cm-input" value={schedTz} onChange={(e) => setSchedTz(e.target.value)} placeholder="e.g. America/Chicago" />
                <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                  <button className="cm-btn primary sm" disabled={saving} onClick={() => saveSchedule(false)}>{saving ? "Saving…" : "Save schedule"}</button>
                  <button className="cm-btn ghost sm" onClick={() => setEditing(false)}>Cancel</button>
                  {o.schedule?.startsAt && <button className="cm-btn ghost sm" style={{ marginLeft: "auto" }} onClick={() => saveSchedule(true)}>Clear</button>}
                </div></div>
            )}
          </div>

          <div className="cm-panel"><div className="sh">At a glance</div>
            <div className="od-stats">
              <div className="od-stat"><div className="n">{rosterSize}</div><div className="l">Roster</div></div>
              <div className="od-stat"><div className="n">{scoringGroups}</div><div className="l">Scoring groups</div></div>
              <div className="od-stat"><div className="n">{d.gps.golfers}</div><div className="l">Sharing GPS</div></div>
              <div className="od-stat plan"><div className="n">—</div><div className="l">Registered <span className="pl">Planned</span></div></div>
              <div className="od-stat plan"><div className="n">—</div><div className="l">Checked-in <span className="pl">Planned</span></div></div>
            </div>
            <div className="od-status"><span className="cm-chip">{scoringLabel}</span> <span className="cm-chip">{gpsLabel}</span></div>
            <button className="cm-btn primary sm" style={{ marginTop: 12 }} onClick={() => openOutingLive(o.code, o.courseKey)}><MapPin size={14} /> Open Live Course for this outing</button>
          </div>
        </div>

        <div className="od-grid">
          <div className="cm-panel"><div className="sh">Roster &amp; groups</div>
            {groupKeys.length === 0 ? <p className="cm-help">No players on the roster yet.</p> : groupKeys.map((g) => (
              <div key={g} style={{ marginBottom: 10 }}>
                <div className="nm" style={{ fontSize: 13 }}>{g === "—" ? "Ungrouped" : `Group ${g}`} <span className="cm-help" style={{ fontSize: 11, fontWeight: 400 }}>· thru {groupThru(g)} of {holeCount}</span></div>
                {byGroup[g].map((p: any) => <div className="cm-help" key={p.id} style={{ marginTop: 2 }}>{p.name}{isFinite(p.hcp) ? ` · ${p.hcp} hcp` : ""}</div>)}
              </div>
            ))}
          </div>

          <div className="cm-panel"><div className="sh">Leaderboard · {fmtNames.split(" · ")[0]}</div>
            {standings.filter((s: any) => s.thru > 0).length === 0 ? <p className="cm-help">No scores yet — the leaderboard fills in as groups score.</p> : (
              <table className="od-lb"><tbody>
                {standings.filter((s: any) => s.thru > 0).map((s: any, i: number) => (
                  <tr key={s.id}><td className="pos">{i + 1}</td><td className="nm">{s.name}</td><td className="sc">{useNet ? fmtToPar(s.toParNet) : fmt === "stableford" ? `${s.points} pts` : fmtToPar(s.toParGross)}</td><td className="th">thru {s.thru}</td></tr>
                ))}
              </tbody></table>
            )}
          </div>
        </div>

        <div className="od-grid">
          <Planned icon={Users} title="Registration" lines="Public signup links, team registration, capacity, waitlist and check-in. Designed and approved; not built in this phase." />
          <Planned icon={Building2} title="Sponsors" lines="An organization sponsor library with per-outing title, presenting and hole-sponsor assignments. Designed and approved; not built in this phase." />
        </div>

        <div className="cm-panel"><div className="sh">Management</div>
          <p className="cm-help" style={{ marginTop: 0 }}>Editing the schedule is available above. Editing other event details, cancelling, and ending an outing aren't yet wired to a server action, so they're marked <strong>Planned</strong> rather than shown as buttons that don't work.</p>
        </div>
      </>
    );
  };

  const Live = () => (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
        <div className="cm-help" style={{ marginTop: 0 }}>Where every group is and who's leading — across your events{updated ? ` · updated ${new Date(updated).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}</div>
        {connErr && <span className="cm-chip off" style={{ color: connErr === "denied" ? "var(--over)" : "var(--brass)" }}>{connErr === "denied" ? "Access revoked — cleared" : "Disconnected — not updating"}</span>}
        <button className="cm-btn ghost sm" style={{ marginLeft: connErr ? 0 : "auto" }} onClick={poll}><RotateCcw size={14} /> Refresh</button>
      </div>
      <div className="cm-lctabs">
        <button className={lcTab === "map" ? "on" : ""} onClick={() => setLcTab("map")}><MapPin size={14} /> Course map</button>
        <button className={lcTab === "pace" ? "on" : ""} onClick={() => setLcTab("pace")}><Users size={14} /> Groups &amp; pace</button>
        <button className={lcTab === "lb" ? "on" : ""} onClick={() => setLcTab("lb")}><BarChart3 size={14} /> Live leaderboard</button>
      </div>
      <div className="cm-filters">
        {courses.length > 1 && <div className="fl"><label>Course</label><select value={effCourseKey} onChange={(e) => { setSelCourse(e.target.value); setSel(null); setFocus(null); }}>{courses.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></div>}
        <div className="fl"><label>Event</label><select value={fEvent} onChange={(e) => setFEvent(e.target.value)}><option value="all">All events</option>{board.events.map((e) => <option key={e.code} value={e.code}>{e.name}</option>)}</select></div>
        <div className="fl"><label>Group</label><select value={fGroup} onChange={(e) => setFGroup(e.target.value)}><option value="all">All groups</option>{[...new Set(board.groups.map((g) => g.groupId))].map((g) => <option key={g} value={g}>{g === "—" ? "Ungrouped" : `Group ${g}`}</option>)}</select></div>
        <div className="fl"><label>Location sharing</label><select value={fShare} onChange={(e) => setFShare(e.target.value)}><option value="all">All</option><option value="sharing">Sharing GPS</option><option value="off">Not sharing</option></select></div>
        <div className="fl"><label>Markers</label><select value={markerMode} onChange={(e) => setMarkerMode(e.target.value as any)}><option value="group">By group</option><option value="individual">Individual golfers</option></select></div>
        <div className="cm-share"><MapPin size={13} /> <b>{sharingGroups}</b>&nbsp;of&nbsp;{board.groups.length} groups sharing GPS</div>
      </div>

      {lcTab === "map" && (
        <div className="cm-lcgrid">
          <div>
            <div className={"cm-mapwrap" + (fs ? " fsmap" : "")} style={fs ? { position: "fixed", inset: 12, zIndex: 80, minHeight: 0 } : {}}>
              <div className="cm-maptools">
                <button title="Full screen" onClick={() => setFs(!fs)}><Maximize2 size={16} /></button>
                {selG && selG.lat != null && <button title="Center on selected group" onClick={() => setFocus({ lat: selG.lat, lng: selG.lng, key: selG.key })}><Crosshair size={16} /></button>}
              </div>
              {course ? (
                <Suspense fallback={<div className="cm-gl-load"><span className="spin sm" /> Loading course map…</div>}>
                  <CourseMapGL center={course} greens={greens} groups={fDots} holes={holesGeo} focus={focus} />
                </Suspense>
              ) : <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", minHeight: 300, color: "#dceae1", textAlign: "center", padding: 20 }}>No live event with coordinates yet. The map appears once a group is out and sharing, or an outing's course has a saved hole map.</div>}
            </div>
            <div className="cm-legend">
              <span><span className="cm-lg1" /> Measured GPS (sharing)</span>
              <span><span className="cm-lg2" /> Estimated from scoring hole</span>
              <span><span className="cm-lg3" /> Stale / stopped sharing</span>
            </div>
            {course && fDots.length === 0 && <p className="cm-help" style={{ textAlign: "center" }}>{greens.length === 0 ? "This course has no saved hole map yet, so groups can't be placed. Open a round here once to build it." : "No groups match the current filters."}</p>}
          </div>
          <div className="cm-detail">
            {selG ? (
              <>
                <div className="dh"><div className="av" style={{ background: selG.color || "#5a6b62" }}>{selG.groupId === "—" ? "•" : selG.groupId}</div><div><div className="nm">{selG.label}</div><div className="ev">{selG.eventName}</div></div></div>
                <div className="cm-dl"><span className="k">Position source</span><span className={"v " + (selG.live ? "meas" : selG.estimated ? "est" : "stale")}>{selG.source}</span></div>
                <div className="cm-dl"><span className="k">Sharing</span><span className="v">{selG.sharingCount} of {selG.total} golfers</span></div>
                <div className="cm-dl"><span className="k">Scoring progress</span><span className="v">{selG.thru} of {selG.holes} holes</span></div>
                <div className="cm-dl"><span className="k">On hole</span><span className="v">{selG.live && selG.gpsHole ? `~${selG.gpsHole} (from GPS)` : selG.thru > 0 ? `${Math.min(selG.holes, selG.thru + 1)} (from scorecard)` : "—"}</span></div>
                <div className="cm-dl"><span className="k">GPS freshness</span><span className="v">{selG.live ? `Fresh · ${fmtAge(selG.ageMs)}` : selG.ageMs != null ? `Stale · ${fmtAge(selG.ageMs)}` : "No live fix"}</span></div>
                <div className="cm-dl"><span className="k">Accuracy</span><span className="v">{selG.acc != null ? `±${Math.round(selG.acc)} m` : "—"}</span></div>
                <div className="cm-dl"><span className="k">Pace <span className="cm-chip off">Planned</span></span><span className="v">Not available yet</span></div>
                <div className="cm-dl" style={{ gap: 8 }}><span className="k" /><span className="v">
                  {selG.lat != null && <button className="cm-btn ghost sm" onClick={() => { setFocus({ lat: selG.lat, lng: selG.lng, key: selG.key }); setLcTab("map"); }}><Crosshair size={13} /> Center on map</button>}
                </span></div>
                <div style={{ marginTop: 12 }}>
                  {selG.roster.map((m: any, i: number) => (
                    <div className="cm-roster" key={i} style={{ padding: "8px 11px" }}><div style={{ flex: 1 }}><div className="nm" style={{ fontSize: 12.5 }}>{m.name}</div><div className="sub">{m.score}</div></div><span className={"cm-chip " + (m.share === "sharing" ? "ok" : "off")}>{m.share === "sharing" ? "GPS" : m.share === "stale" ? "stale" : "no GPS"}</span></div>
                  ))}
                </div>
              </>
            ) : <div className="cm-empty" style={{ padding: "20px 8px" }}><div className="eic"><Users size={20} /></div><p>Select a group</p><p className="s">Pick a group from the map markers' list in Groups &amp; pace to see its details. Precise coordinates are staff-only.</p></div>}
          </div>
        </div>
      )}

      {lcTab === "pace" && (
        <div className="cm-panel" style={{ padding: 0 }}>
          {fGroups.length === 0 ? <div style={{ padding: 20 }}><Empty icon={Users} title="No groups out right now." sub2="Groups appear here the moment someone starts a round in one of your events." /></div> : (
            <div style={{ overflowX: "auto" }}>
              <table className="cm-gtable"><thead><tr><th>Group</th><th>Event</th><th>Hole</th><th>Progress</th><th>Location</th><th>Pace</th></tr></thead>
                <tbody>{fGroups.map((g) => (
                  <tr key={g.key} style={{ cursor: "pointer", background: sel === g.key ? "rgba(15,90,55,.05)" : "" }} onClick={() => setSel(g.key)}>
                    <td><span style={{ display: "inline-block", width: 9, height: 9, borderRadius: "50%", marginRight: 7, verticalAlign: "middle", background: g.color || "#bbb" }} />{g.label}</td>
                    <td>{g.eventName}</td><td>{g.done ? "Done" : g.curHole || "—"}</td><td>{g.thru} of {g.holes}</td>
                    <td className={g.live ? "share-on" : "share-off"} style={{ color: g.live ? "var(--under)" : "var(--mut)" }}>{g.live ? `Sharing · ${g.acc != null ? "±" + Math.round(g.acc) + " m" : fmtAge(g.ageMs)}` : g.ageMs != null ? `Stale · ${fmtAge(g.ageMs)}` : "Estimated"}</td>
                    <td><span className="cm-chip off">Planned</span></td>
                  </tr>
                ))}</tbody></table>
            </div>
          )}
          <p className="cm-help" style={{ padding: "0 14px 14px" }}>Tap a group to inspect it on the map. Pace calculations arrive in a later phase and are not shown as live until they can be computed reliably.</p>
        </div>
      )}

      {lcTab === "lb" && (
        <div className="cm-panel"><h3>Live leaderboard</h3>
          {rounds.length === 0 ? <Empty icon={BarChart3} title="No live events right now." sub2="A leaderboard appears here as scores come in from your outings." />
            : rounds.map((rnd: any) => {
              const st = rnd.state || {}; const fmt = (["net", "gross", "stableford", "chicago"].find((f: string) => st?.formats?.[f]) || "net") as string;
              const useNet = st?.handicapMode !== "gross" && fmt === "net";
              const standings = computeStandings(st, fmt).filter((s: any) => s.thru > 0).slice(0, 8);
              return <div key={rnd.code} style={{ marginBottom: 14 }}><div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>{rnd.name || rnd.code}</div>
                {standings.length === 0 ? <p className="cm-help" style={{ marginTop: 0 }}>No scores posted yet.</p> : standings.map((s: any, i: number) => (
                  <div className="cm-roster" key={s.id} style={{ padding: "8px 11px" }}><span style={{ width: 20, fontWeight: 700, color: "var(--pine)" }}>{i + 1}</span><div style={{ flex: 1 }}><div className="nm">{s.name}</div></div><b style={{ color: "var(--under)" }}>{fmtToPar(useNet ? s.toParNet : s.toParGross)}</b><span className="sub" style={{ marginLeft: 8 }}>thru {s.thru}</span></div>
                ))}</div>;
            })}
          <p className="cm-help"><KeyRound size={12} style={{ verticalAlign: -2 }} /> The field board shows standings and scoring hole — never precise coordinates. Precise GPS stays in Live Course for authorized staff.</p>
        </div>
      )}
    </>
  );

  const Staff = () => (
    <>
      {!canStaff ? <Empty icon={Users} title="Staff management is limited to owners and admins." sub2="Your current role can view events but not change staff." /> : (
        <>
          <div className="cm-panel"><h3><Users size={15} /> Staff roster</h3>
            {Object.entries(view?.members || {}).map(([id, r]) => (
              <div className="cm-roster" key={id}><span className="av">{id === acct.id ? "You"[0] : (id[0] || "?").toUpperCase()}</span>
                <div style={{ flex: 1 }}><div className="nm">{id === acct.id ? "You" : id.slice(0, 10) + "…"}</div><div className="sub">{roleLabel[r]}</div></div>
                {canStaff && id !== acct.id && r !== "owner" && (<div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <select className="cm-input" style={{ width: "auto", padding: "6px 8px" }} value={r} onChange={(e) => doRole(id, e.target.value as OrgRole)}>{(role === "owner" ? (["owner", ...ROLES] as OrgRole[]) : ROLES).map((x) => <option key={x} value={x}>{roleLabel[x]}</option>)}</select>
                  <button className="cm-btn ghost sm" onClick={() => doRevoke(id)}>Remove</button>
                  {role === "owner" && <button className="cm-btn ghost sm" onClick={() => doTransferStart(id)}>Make owner…</button>}
                </div>)}
              </div>
            ))}
            {role === "owner" && <button className="cm-btn ghost sm" style={{ marginTop: 6 }} onClick={doTransferApply}>Apply a pending ownership transfer</button>}
          </div>
          <div className="cm-panel"><h3>Invite a staff member</h3>
            <div style={{ display: "flex", gap: 9, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div style={{ flex: 1, minWidth: 150 }}><label style={{ fontSize: 12, fontWeight: 700, display: "block", marginBottom: 6 }}>Role</label>
                <select className="cm-input" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as OrgRole)}>{ROLES.map((x) => <option key={x} value={x}>{roleLabel[x]}</option>)}</select></div>
              <button className="cm-btn primary" onClick={doInvite}>Create invite link</button></div>
            {inviteOut && <div style={{ marginTop: 10 }}><p className="cm-help" style={{ marginTop: 0 }}>Share this one-time invite (expires in 7 days).</p>
              <code style={{ wordBreak: "break-all", fontSize: 12 }}>{inviteOut}</code>
              <button className="cm-btn ghost sm" style={{ marginTop: 6 }} onClick={() => copy(inviteOut, "inv")}>{copied === "inv" ? <Check size={13} /> : <Copy size={13} />} Copy invite</button></div>}
            <p className="cm-help">Revoking a member instantly removes their access.</p>
          </div>
        </>
      )}
    </>
  );

  const SettingsSec = () => (
    <>
      <div className="cm-sec"><div className="sh">GSS Golf</div>
        <div className="cm-roster"><span className="av"><ChevronLeft size={15} /></span><div style={{ flex: 1 }}><div className="nm">Back to GSS Golf</div><div className="sub">Return to the main app and your rounds</div></div><button className="cm-btn primary sm" onClick={goGolf}>Go</button></div></div>
      {canStaff && <div className="cm-sec"><div className="sh">Branding</div>
        <div className="cm-field"><label>Display name shown to golfers</label>
          <input className="cm-input" value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder="Display name shown to golfers" />
          <p className="cm-help">This is the name on your clubhouse page and leaderboards.</p></div>
        <button className="cm-btn primary sm" onClick={doBrand}>Save branding</button></div>}
      {role === "owner" && <div className="cm-sec"><div className="sh">Ownership</div>
        <p className="cm-help" style={{ marginTop: 0 }}>Transfer ownership from the Staff section — it only applies after the other person accepts and you confirm (a two-step handoff).</p></div>}
      <div className="cm-sec"><div className="sh">Account security</div>
        <div className="cm-roster"><span className="av"><KeyRound size={15} /></span><div style={{ flex: 1 }}><div className="nm">Recovery codes</div><div className="sub">One-time codes to recover your account</div></div><button className="cm-btn ghost sm" onClick={doRecovery}>Generate</button></div>
        {recovery && <div style={{ margin: "8px 0" }}><p className="cm-help" style={{ marginTop: 0 }}>Save these — shown once. Each works a single time; generating a new set replaces them.</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>{recovery.map((c) => <code key={c} style={{ fontSize: 12 }}>{c}</code>)}</div>
          <button className="cm-btn ghost sm" style={{ marginTop: 6 }} onClick={() => copy(recovery.join("\n"), "rec")}>{copied === "rec" ? <Check size={13} /> : <Copy size={13} />} Copy all</button></div>}
        <div className="cm-roster"><span className="av"><LogOut size={15} /></span><div style={{ flex: 1 }}><div className="nm">Sign out other devices</div><div className="sub">Keeps this device signed in</div></div><button className="cm-btn ghost sm" onClick={doSignout}>Sign out others</button></div>
      </div>
      {isTest && canEvents && <div className="cm-sec"><div className="sh">Sandbox</div>
        <div style={{ border: "1px solid rgba(216,63,47,.3)", background: "rgba(216,63,47,.04)", borderRadius: 12, padding: 14 }}>
          <div style={{ fontWeight: 700, color: "var(--over)", fontSize: 13, marginBottom: 5 }}>Clear event list</div>
          <p className="cm-help" style={{ marginTop: 0 }}>Removes this club's outings from its <strong>event list</strong>. It does <strong>not</strong> delete the outings or invalidate their join codes — existing outings keep working and keep their codes; they're just no longer listed here. Test club only.</p>
          <button className="cm-btn ghost sm" style={{ marginTop: 10, color: "var(--over)", borderColor: "rgba(216,63,47,.35)" }} onClick={doReset}>Clear event list</button>
        </div></div>}
    </>
  );


  return (
    <div className={"cm" + (drawer ? " drawer" : "")}>
      <div className="cm-drawer-back" onClick={() => setDrawer(false)} />
      <div className="cm-shell">
        <aside className="cm-side">
          <div className="cm-brand"><div className="mk"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2 4 6v6c0 5 3.5 8 8 10 4.5-2 8-5 8-10V6l-8-4Z" /></svg></div>
            <div style={{ minWidth: 0 }}><div className="bn">{view?.org.name || "Course management"}</div><div className="bm">Course Mgmt</div></div></div>
          <div className="cm-nav">
            {NAV.map((n) => (n.admin && !canStaff && orgId) ? null : (
              <button key={n.id} className={section === n.id ? "on" : ""} onClick={() => go(n.id)}><n.icon size={18} /><span>{n.label}</span>{n.planned && <span className="pl">Planned</span>}</button>
            ))}
          </div>
          <div className="cm-side-foot">
            <div className="cm-whoami"><div className="av">{(acct.name || "You")[0].toUpperCase()}</div><div><div className="nm">{acct.name || "You"}</div><div className="rl">{role ? roleLabel[role] : "—"}</div></div></div>
            <button className="cm-backgolf" onClick={goGolf}><ChevronLeft size={16} /> Back to GSS Golf</button>
          </div>
        </aside>

        <div className="cm-main">
          <div className="cm-top">
            <button className="cm-hamb" onClick={() => setDrawer(true)}><Menu size={22} /></button>
            <div><h1>{t}</h1><div className="sub">{sub}</div></div>
            <div className="right">{myOrgs.length > 1 && <select className="cm-input" style={{ width: "auto", padding: "7px 9px" }} value={orgId} onChange={(e) => openOrg(e.target.value)}>{myOrgs.map((o) => <option key={o.orgId} value={o.orgId}>{o.name || o.orgId}</option>)}</select>}
              <button className="cm-btn ghost sm" onClick={goGolf} style={{ whiteSpace: "nowrap" }}><ChevronLeft size={14} /> GSS Golf</button></div>
          </div>
          {isTest && <div className="cm-ribbon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></svg> Sandbox · owner-only pilot — events here are flagged test and kept out of the public and near-course boards. Not open to other courses yet.</div>}
          <div className="cm-content">
            {msg && <div className="cm-msg">{msg}</div>}
            {detailCode ? (noOrg ? <Empty icon={Flag} title="Select or create a club first." sub2="Head to Overview." /> : <OutingDetail code={detailCode} />) : <>
            {section === "overview" && <Overview />}
            {section === "outings" && (noOrg ? <Empty icon={Flag} title="Select or create a club first." sub2="Head to Overview to create or open a club." /> : <Outings />)}
            {section === "leagues" && <Planned icon={Trophy} title="Leagues" lines="Season-long play with recurring events, standings, flights and substitutes. The shell already holds it; this is a preview of what's coming." />}
            {section === "live" && (noOrg ? <Empty icon={Activity} title="Select or create a club first." sub2="Head to Overview to create or open a club." /> : <Live />)}
            {section === "clubhouse" && <Planned icon={Building2} title="Clubhouse" lines="A branded, sharable field-board page for your organization. The live board you use today is Live Course (staff sign-in); a separate Clubhouse surface is not wired up for the pilot yet, so this marks where it will live." />}
            {section === "reports" && <Planned icon={BarChart3} title="Reports" lines="Printable results, prize sheets, tee sheets and participation summaries. Not built yet; this marks where it will live." />}
            {section === "staff" && (noOrg ? <Empty icon={Users} title="Select or create a club first." sub2="Head to Overview." /> : <Staff />)}
            {section === "settings" && (noOrg ? <Empty icon={SettingsIcon} title="Select or create a club first." sub2="Head to Overview." /> : <SettingsSec />)}
            </>}
          </div>
          <nav className="cm-botnav">
            <button className={section === "overview" ? "on" : ""} onClick={() => go("overview")}><LayoutGrid size={19} />Overview</button>
            <button className={section === "outings" ? "on" : ""} onClick={() => go("outings")}><Flag size={19} />Outings</button>
            <button className={section === "live" ? "on" : ""} onClick={() => go("live")}><Activity size={19} />Live</button>
            <button className={section === "staff" ? "on" : ""} onClick={() => go("staff")}><Users size={19} />Staff</button>
            <button className={section === "settings" ? "on" : ""} onClick={() => go("settings")}><SettingsIcon size={19} />Settings</button>
          </nav>
        </div>
      </div>
    </div>
  );
}
