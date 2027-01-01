import { clubTz } from "../lib/tz";
import { openReport } from "../lib/diag"; // P16
import { testRoundState } from "../lib/testRound";
import ArchivedFold from "../components/ui/ArchivedFold"; import { listsVersion, sinceRead } from "../lib/archive"; // P15
import { useRefresh } from "../lib/refresh"; // [P15-REFRESH]
import { useState, useEffect, useMemo, useRef } from "react";
import { useMediaQuery } from "../lib/useScrollLock";
import { NavDrawer } from "../components/NavDrawer";
import { MessageSquareWarning,
  LayoutGrid, Flag, Activity, Building2, BarChart3, Users, Settings as SettingsIcon,
  ChevronLeft, Menu, Plus, MapPin, Copy, Check, KeyRound, LogOut, RotateCcw,
  Tv, Medal, CalendarDays,
} from "lucide-react";
import { askConfirm } from "../components/ui/ask9"; // P12 §4
import { getAccount, authHeaders, generateRecoveryCodes, rotateSecret, deleteRound } from "../lib/account";
import {
  createOrg, getOrg, inviteStaff, acceptInvite, setRole, revokeStaff, setBranding,
  transferInitiate, transferAccept, transferApply, resetTestOrg, ensureTestClub, resetTestCourse, testClubActivity, testSim, type TestSim, type TestAudit, markRanger, type FieldAct, savePaceSettings, fetchTv, setTvKey, removePaceLink,
  type OrgView, type OrgRole,
} from "../lib/org";
import { QRCodeSVG } from "qrcode.react";
import OutingDetailView from "./OutingDetailView";
import LiveCourse, { type LiveTab } from "../components/live/LiveCourse"; import { buildLiveBoard } from "../lib/liveBoard"; // [P15-LIVE]
import {
  DEFAULT_PACE, normPaceSettings, needsAttention, fmtDuration,
  type PaceSettings, type RangerMark,
} from "../lib/pace";
import PaceTvBoard from "../components/PaceTvBoard";
import DisplayLayoutDialog from "../components/tv/DisplayLayoutDialog";
import DisplayCourseDialog from "../components/tv/DisplayCourseDialog";
import { DEFAULT_LAYOUT, fetchDisplay, rememberCourse, rememberLayout, setDisplayCourse, storedCourse, storedLayout, tvLink as buildTvLink, useCourseDisplay, type TvLayout } from "../lib/courseDisplay";
import OrgTournaments from "../components/tournament/OrgTournaments"; // WS-T5 — the club's tournaments for staff
import { ClubLeagues, ClubCups, CompSwitch, ScopeNote, useClubComps, compCounts } from "../components/facility/ClubCompetitions"; // COURSE-COMP
import { privateToursAvailable } from "../lib/facilityComp"; // COURSE-COMP
import { CM_PLACES, CmNavItems, EVENT_SECTIONS, noteClub, openingOf, SectionSwitch, sets, type CmSection, type EventSection } from "../components/facility/CmNav"; import { CmOverview } from "../components/facility/CmOverview"; // P13-NAV
import { comingUp, courseNow, toDo, whenText } from "../lib/cmNow"; import { cmSectionOf } from "../lib/navRoutes"; // P13-NAV
import Reports from "../components/facility/CmReports"; import CmCourse from "../components/facility/CmCourse";
import { useCmDeepLink, CmOutingBuilder } from "../components/intelnav/CmDashboards"; // [INTEL-NAV] facility dashboards

// Deep link for an outing detail page: #/org/outing/<orgId>/<code> — identifies both org and outing,
// so a refresh or a shared link reopens exactly this outing (re-authorized server-side on every load).
function parseDetailHash(): { orgId: string; code: string } | null {
  const m = location.hash.match(/^#\/org\/outing\/([A-Za-z0-9_-]+)\/([A-Za-z0-9]+)/);
  return m ? { orgId: m[1], code: m[2].toUpperCase() } : null;
}
import { EventRow } from "../components/desk8/EventRow"; // [DESK8] one event row for every CM list
import ClaimCourse, { myClaims, CLAIM_STATUS, type MyClaim } from "../components/ClaimCourse"; // GAP-4i
import { nextFirst } from "../lib/repeat";
import GsLoading from "../components/GsLoading"; // LOAD9 — the shared branded loader

const DROP_MS = 120000;   // after this long with no successful poll, sensitive precise state is cleared
/** Why an action for a group on the course was not recorded. */
const FIELD_NO: Record<string, string> = { "no-group": "That group is no longer in this event.", "not-found": "That event is no longer on your course.", "bad-hole": "That hole is not part of this round.", over: "This event is over.", withdrawn: "That round is no longer shared with your club.", finished: "Already recorded as finished.", "not-started": "This group has not started yet.", changed: "A colleague changed this since. Nothing was taken back." };
const ROLES: OrgRole[] = ["admin", "manager", "proshop", "superintendent", "starter", "ranger", "viewer"];
const roleLabel: Record<OrgRole, string> = { owner: "Owner", admin: "Administrator", manager: "Event manager", proshop: "Pro shop", starter: "Starter", ranger: "Ranger", superintendent: "Superintendent", viewer: "Viewer" };

// COURSE-COMP / P13-NAV — the sections and their menu live in components/facility/CmNav (shared with the desktop rail).
type Section = CmSection;
const COMP_SECTIONS: Section[] = ["tournaments", "leagues", "cups"];
const titleOf: Record<Section, string> = {
  overview: "Overview", outings: "Outings", tournaments: "Tournaments", leagues: "Leagues", cups: "Ryder Cup", live: "Live Course",
  clubhouse: "Clubhouse screens", reports: "Intelligence", course: "Course Setup", staff: "Staff", settings: "Settings",
};
const fmtAge = (ms?: number) => {
  if (ms == null || !isFinite(ms)) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60); return `${m} min ago`;
};

// P12R §3 — what the sandbox has been used for: the test rounds played on the test course, and this account's own test
// rounds with their totals. None of it is in real History, Stats, handicap estimates or any course's live board.
function TestActivity() {
  const [rounds, setRounds] = useState<any[] | null>(null);
  const [mine, setMine] = useState<any[] | null>(null);
  useEffect(() => {
    let live = true;
    testClubActivity().then((d) => { if (live) setRounds(d.ok ? d.rounds || [] : []); });
    fetch("/api/account/me", { headers: authHeaders() }).then((r) => r.json()).then((d: any) => { if (live) setMine(Array.isArray(d?.testRounds) ? d.testRounds : []); }).catch(() => { if (live) setMine([]); });
    return () => { live = false; };
  }, []);
  // P13 — a tester's own test rounds can be opened (to correct a score) and deleted. Deleting removes only that test
  // round from this account (same recoverable delete as History); real rounds are never listed here.
  const delMine = async (r: any) => {
    if (!(await askConfirm(`Delete the test round "${r.name || r.courseName || r.code}" from your account? Your real rounds are not affected.`, { title: "Delete test round", confirmLabel: "Delete test round", danger: true }))) return;
    deleteRound(String(r.code)); setMine((m) => (m || []).filter((x) => x.code !== r.code));
  };
  const tot = (r: any) => { const sc = (r.scores && r.me && r.scores[r.me]) || {}; const v = Object.values(sc).map((x: any) => Number(x && typeof x === "object" ? x.s ?? x.strokes : x)).filter((n) => Number.isFinite(n) && n > 0); return { holes: v.length, total: v.reduce((a, b) => a + b, 0) }; };
  const done = (mine || []).map(tot).filter((t) => t.holes >= 18);
  return (
    <div className="cm-panel" data-testid="cm-testactivity" style={{ marginBottom: 12 }}>
      <h3>Test activity</h3>
      <p className="cm-help" style={{ marginTop: 0 }}>Kept apart from real golf.</p>
      {!rounds ? <p className="cm-help"><span className="spin xs" /> Loading…</p> : !rounds.length ? <p className="cm-help">No test rounds yet. Search "GS2 Test" when starting a round.</p> : (
        <div data-testid="cm-testrounds">{rounds.map((r) => (
          <div className="cm-roster" key={r.code}><div style={{ flex: 1, minWidth: 0 }}>
            <div className="nm">{r.players.map((p: any) => p.name).join(", ") || "Round"} <span className="cm-help" data-testid="cm-testround-state">· {testRoundState(r)}</span></div>
            <div className="sub">{[new Date(r.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }), r.tee ? `${r.tee} tees` : "", r.players.map((p: any) => `${p.name.split(" ")[0]} ${p.total || 0} thru ${p.thru}`).join(" · ")].filter(Boolean).join(" · ")}</div>
          </div></div>
        ))}</div>
      )}
      <div className="cm-dl" data-testid="cm-teststats" style={{ marginTop: 10 }}><span className="k">Your test rounds</span><span className="v">{mine == null ? "…" : `${mine.length} saved${done.length ? ` · ${done.length} complete · average ${(done.reduce((a, b) => a + b.total, 0) / done.length).toFixed(1)}` : ""}`}</span></div>
      {!!(mine && mine.length) && <div data-testid="cm-mytestrounds">{[...mine].sort((a, b) => (Number(b.savedAt) || 0) - (Number(a.savedAt) || 0)).slice(0, 20).map((r: any) => { const t = tot(r); return (
        <div className="cm-roster" key={r.code} data-testid="cm-mytestround"><div style={{ flex: 1, minWidth: 0 }}>
          <div className="nm">{r.name || r.courseName || "Test round"}</div>
          <div className="sub">{[r.savedAt ? new Date(Number(r.endedAt || r.savedAt)).toLocaleDateString([], { month: "short", day: "numeric" }) : "", t.holes ? `${t.total} thru ${t.holes}` : "no scores yet"].filter(Boolean).join(" · ")}</div></div>
          <button className="cm-btn ghost sm" style={{ minHeight: 44 }} onClick={() => { location.hash = `#/r/${r.code}`; }} aria-label={`Open test round ${r.name || r.code}`}>Open</button>
          <button className="cm-btn ghost sm" style={{ minHeight: 44, color: "var(--over)" }} onClick={() => delMine(r)} aria-label={`Delete test round ${r.name || r.code}`}>Delete</button>
        </div>); })}</div>}
    </div>
  );
}
export default function CourseMgmt() {
  const acct = getAccount();
  // P13-NAV — the address names the section (#/org/<section>), so a refresh, Back and a link all open the same one.
  const [section, setSection] = useState<Section>(() => cmSectionOf(location.hash) || "overview");
  const [compsTick] = useState(0);
  const [toursOpen, setToursOpen] = useState(false); // COURSE-COMP — tournaments open beyond the test club (GA)
  useEffect(() => { privateToursAvailable().then(setToursOpen); }, []);
  const [drawer, setDrawer] = useState(false);
  const [builder, closeBuilder] = useCmDeepLink((s) => setSection(s)); // [INTEL-NAV] #/org/<section>, #/org/new-outing
  const [intel, setIntel] = useState<any>(null);                          // [INTEL-NAV] unified board summary
  // At >=720px the nav is a persistent sidebar; below, it's the shared NavDrawer overlay. Reacting to this
  // live also handles responsive transitions while the drawer is open (rotate/resize swaps the presentation).
  const isDesktop = useMediaQuery("(min-width: 720px) and (min-height: 500px)"); // PREMIUM: a phone on its side keeps the phone layout
  const [myOrgs, setMyOrgs] = useState<any[]>([]);
  const [sbxTick, setSbxTick] = useState(0); // bumped by a reset, so the test-activity panel reads the list again
  const [platformOwner, setPlatformOwner] = useState(false); // told by the server about this account only; the test-club route re-checks it
  const [orgId, setOrgId] = useState<string>("");
  const orgRef = useRef("");
  const [viewRead, setView] = useState<OrgView | null>(null), listsVer = listsVersion();
  const homeTz = useMemo(() => clubTz(viewRead?.events), [viewRead]);
  const view = useMemo(() => (viewRead ? { ...viewRead, events: sinceRead(viewRead.events || [], viewRead.readAt ?? listsVer) } : null), [viewRead, listsVer]); // what was just archived or deleted is gone from the lists at once
  const [msg, setMsg] = useState("");
  // P13 (workstream D) — simulated course activity controls (test club only)
  const [simGroups, setSimGroups] = useState(8);
  const [simSpeed, setSimSpeed] = useState(10);
  const [simBusy, setSimBusy] = useState(false);

  // board / live-course state
  const [rounds, setRounds] = useState<any[]>([]);
  const [updated, setUpdated] = useState(0);
  const [connErr, setConnErr] = useState<"" | "network" | "denied">("");
  const lastOkRef = useRef(0);
  const reqSeqRef = useRef(0);      // monotonic poll sequence
  const appliedSeqRef = useRef(0);  // highest sequence whose result has been applied (ordering guard)
  const [paceCfg, setPaceCfg] = useState<PaceSettings>(DEFAULT_PACE);           // P5 — org pace targets
  const [ranger, setRanger] = useState<Record<string, RangerMark>>({});         // P5 — ranger contact marks
  const [rangerBusy, setRangerBusy] = useState("");
  const [seenMap, setSeenMap] = useState<Record<string, { hole: number; at: number; by?: string }>>({}); // WS-F — staff sightings
  const [paceForm, setPaceForm] = useState<PaceSettings | null>(null);
  const [tvFull, setTvFull] = useState(false);
  // DISPLAY-B — the club's course is loaded by itself (never through a round) for Live Course and the clubhouse board
  const [tvLayout, setTvLayout] = useState<TvLayout>(DEFAULT_LAYOUT);
  const [tvOpts, setTvOpts] = useState(false);
  const [dcOpen, setDcOpen] = useState<null | "default" | "add">(null);
  const [tvCourse, setTvCourse] = useState<string | null>(null); // GAP3: which listed course this console previews / sends to a display
  const [tvMap, setTvMap] = useState<Record<string, number>>({});              // F-D — server tracking numbers (staff "TV #")
  const [tvData, setTvData] = useState<any>(null);                              // F-D — public TV payload (staff preview)
  const [tvErr, setTvErr] = useState("");
  const [tvDisplay, setTvDisplay] = useState<{ enabled: boolean; at?: number }>({ enabled: false });
  const [tvLink, setTvLink] = useState("");                                     // shown ONCE after create/rotate
  const [paceOpen, setPaceOpen] = useState(false);                              // F2 — club accepts shared rounds
  const [paceLinks, setPaceLinks] = useState<{ type: string; code: string; at: number }[]>([]);
  const [, setTick] = useState(0); // forces re-render so client-side freshness/age advances between polls

  // live-course UI
  const [lcTab, setLcTab] = useState<LiveTab>("map");
  const [fEvent, setFEvent] = useState("all");

  // forms
  const [newName, setNewName] = useState("");
  const [joinStr, setJoinStr] = useState("");
  // GAP-4i — "Claim this course" (onboarding): the form lives in a shared Sheet; this account's own claims and their status.
  const [claimOpen, setClaimOpen] = useState(false);
  const [claims, setClaims] = useState<MyClaim[]>([]);
  const loadClaims = () => { void myClaims().then(setClaims); };
  const [inviteRole, setInviteRole] = useState<OrgRole>("manager");
  const [inviteOut, setInviteOut] = useState("");
  const [brandName, setBrandName] = useState("");
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [copied, setCopied] = useState("");

  // Outing detail deep-link (A.1): the exact {orgId, code} from the URL. Requests bind to THIS orgId, so
  // a foreign/unavailable org in a deep link can never silently fall back to a different organization.
  const [detail, setDetail] = useState<{ orgId: string; code: string } | null>(() => parseDetailHash());

  const goGolf = () => { location.hash = ""; };
  const openOutingDetail = (code: string) => { location.hash = `#/org/outing/${orgRef.current}/${code}`; };
  const backToOutings = () => { location.hash = "#/org/outings"; setDetail(null); setSection("outings"); const o = orgRef.current; if (o) void getOrg(o).then((v) => { if (v && orgRef.current === o) setView(v); }).catch(() => {}); }; // P15-E: a deleted outing is gone from the list at once
  // Event-specific Live Course: pre-select this outing's event + physical course, then show Live Course.
  const openOutingLive = (code: string, courseKey?: string | null) => {
    void courseKey; setFEvent(code); setDetail(null); setSection("live");
    location.hash = "#/org/live";
  };
  const copy = async (t: string, k: string) => { try { await navigator.clipboard.writeText(t); setCopied(k); setTimeout(() => setCopied(""), 1400); } catch { /* */ } };

  // LOAD9 — Course Management used to open in four serial steps (/api/account/me, then the org, then its board).
  // The club last opened by THIS account (a new account-scoped key) or the deep-linked one is now opened AT ONCE, in
  // parallel with the membership read, and the org and its board are read in parallel. The membership answer still
  // decides: a club this account no longer belongs to is dropped (and its data cleared) before anything else opens.
  // The server checks every read (FACSEC8 live grants), so a speculative open can never show more than it allows.
  const [orgsErr, setOrgsErr] = useState(false);       // PREMIUM — the membership read failed (never shown as "you are not in a club")
  const [orgsReady, setOrgsReady] = useState(false);   // LOAD9 — membership known (until then: the branded loader, never the "no club" forms)
  useEffect(() => { if (orgsReady && !orgId) loadClaims(); /* eslint-disable-next-line */ }, [orgsReady, orgId]); // GAP-4i: only the onboarding screen shows them
  const [viewFor, setViewFor] = useState("");          // LOAD9 — the org whose read has answered
  const viewForRef = useRef(""); viewForRef.current = viewFor;
  const lastOrgKey = acct ? `gs:cm:lastOrg:${acct.id}` : "";
  const recheckRef = useRef(false); const loadOrgsRef = useRef<() => Promise<void>>(async () => {});
  const loadOrgs = async () => {
    try {
      const r = await fetch("/api/account/me", { headers: authHeaders() }); if (!r.ok && r.status !== 401 && r.status !== 403) throw new Error("unreachable"); const d: any = await r.json(); setMyOrgs(d.orgs || []); setPlatformOwner(d.platformOwner === true); setOrgsErr(false);
      // LOAD9 — the speculatively opened club must be one this account belongs to; otherwise drop it and its data.
      if (orgRef.current && !(d.orgs || []).some((o: any) => o.orgId === orgRef.current)) { { let last = ""; try { last = lastOrgKey ? localStorage.getItem(lastOrgKey) || "" : ""; } catch { /* */ } if (last === orgRef.current || viewForRef.current === orgRef.current) setMsg("You no longer have access to that club. Ask its owner for a new invite if that is a mistake."); } orgRef.current = ""; setOrgId(""); setView(null); setViewFor(""); clearSensitive(); try { if (lastOrgKey) localStorage.removeItem(lastOrgKey); } catch { /* */ } }
      // If the page was opened on an outing deep link, open THAT org; otherwise the first one.
      const want = parseDetailHash()?.orgId;
      if (!orgRef.current) {
        if (want && (d.orgs || []).some((o: any) => o.orgId === want)) openOrg(want);
        else if ((d.orgs || []).length) openOrg(d.orgs[0].orgId);
      }
    } catch { setOrgsErr(true); }
    setOrgsReady(true);   // LOAD9
  };
  loadOrgsRef.current = loadOrgs;
  // Clear all sensitive/derived GPS state (on org/account change, auth failure, or a prolonged outage).
  const clearSensitive = () => {
    setRounds([]); setRanger({}); setSeenMap({}); setIntel(null); // [INTEL-NAV]
    lastOkRef.current = 0;
  };
  const openOrg = async (id: string) => {
    setOrgId(id); orgRef.current = id; clearSensitive(); setConnErr("");
    try { if (lastOrgKey) localStorage.setItem(lastOrgKey, id); } catch { /* */ }   // LOAD9
    poll();   // LOAD9 — the board in parallel with the org read (it was started only after the org answered)
    const v = await getOrg(id); if (orgRef.current !== id) return; // discard if the org changed meanwhile
    // The club refused this account (removed from its staff): the server has taken the club off the account's list,
    // so read the list again. It then opens another club of theirs, or the create / join forms. A club that merely
    // could not be reached stays on the list and keeps the "could not be loaded" retry.
    if (!v && !recheckRef.current) { recheckRef.current = true; void loadOrgsRef.current().finally(() => { recheckRef.current = false; }); }
    setViewFor(id);   // LOAD9
    setView(v); if (v) { noteClub(id, v.org.name || "", v.role || ""); setBrandName(v.org.branding?.displayName || ""); setPaceForm(normPaceSettings(v.pace)); setPaceCfg(normPaceSettings(v.pace)); setPaceOpen(!!v.paceOpen); setPaceLinks(v.paceLinks || []); }
  };
  // Pull to refresh: the live board (or the poll already on its way) and the club record, never a form being filled in.
  const polling = useRef<Promise<unknown> | null>(null);
  const poll = () => (polling.current = readBoard().finally(() => { polling.current = null; }));
  useRefresh(async () => {
    const id = orgRef.current, [, v] = await Promise.all([polling.current || poll(), getOrg(id).catch(() => null)]);
    if (orgRef.current !== id) return true; if (v) { setView(v); setPaceLinks(v.paceLinks || []); } return !!v;
  }, !!orgId && !builder);
  const readBoard = async () => {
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
        if (!v && orgRef.current === forOrg && !recheckRef.current) { recheckRef.current = true; void loadOrgsRef.current().finally(() => { recheckRef.current = false; }); } // removed from the club: see openOrg
        return;
      }
      if (!r.ok) { setConnErr("network"); return; }
      const d: any = await r.json(); if (!fresh()) return;
      appliedSeqRef.current = seq;
      setRounds(d.rounds || []); setUpdated(Date.now()); setIntel(d.intel || null); // [INTEL-NAV]
      setPaceCfg(normPaceSettings(d.pace)); setRanger(d.ranger || {}); setSeenMap(d.seen || {}); setTvMap(d.tv || {}); setTvDisplay(d.tvDisplay || { enabled: false }); setPaceLinks(d.paceLinks || []); lastOkRef.current = Date.now(); setConnErr("");
      // Geometry is loaded per SELECTED course by the effect below — not from the first round — so one
      // course's layout is never used for another.
    } catch {
      if (orgRef.current !== forOrg) return;
      setConnErr("network");
      // after a prolonged outage, don't keep showing precise coordinates that may be stale
      if (lastOkRef.current && Date.now() - lastOkRef.current > DROP_MS) clearSensitive();
    }
  };
  useEffect(() => {
    if (!acct) return;
    // LOAD9 — open the deep-linked or last-opened club now, in parallel with the membership read (verified in loadOrgs).
    let pre = parseDetailHash()?.orgId || ""; if (!pre) { try { pre = localStorage.getItem(lastOrgKey) || ""; } catch { /* */ } }
    if (pre && !orgRef.current) openOrg(pre);
    loadOrgs();
    /* eslint-disable-next-line */ }, []);
  // FINAL §J — poll only while the page can be seen. A console left open in a background tab or on a locked tablet used
  // to re-read the board every 20 s all day for nobody; now it waits, and re-reads at once when it is shown again (so a
  // revoked role or a changed board is applied before anyone can act on the old one).
  useEffect(() => {
    if (!orgId) return;
    const seen = () => document.visibilityState !== "hidden";
    const t = setInterval(() => { if (seen()) poll(); }, 20000);
    const onVis = () => { if (seen()) poll(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
    /* eslint-disable-next-line */ }, [orgId]);
  // F-D — the clubhouse board reads the PUBLIC minimal TV endpoint (the same payload a clubhouse display
  // gets), so the staff preview can never show more than the TV does.
  useEffect(() => {
    if (!orgId || section !== "clubhouse") return;
    let live = true; const forOrg = orgId;
    const load = async () => { let r = await fetchDisplay(forOrg, undefined, tvCourse); if (!r.ok && r.status === 404) r = await fetchTv(forOrg); /* an older server: the pace payload alone */ if (!live || orgRef.current !== forOrg) return; if (r.ok) { setTvData(r.data); setTvErr(""); } else setTvErr(r.status === 403 ? "Your role cannot view this board." : "Couldn't refresh the board. Retrying."); };
    const seen = () => document.visibilityState !== "hidden";   // FINAL §J — as above: no preview polling while hidden
    const onVis = () => { if (seen()) load(); };
    setTvData(null); load(); const t = setInterval(() => { if (seen()) load(); }, 20000);
    document.addEventListener("visibilitychange", onVis);
    return () => { live = false; clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [orgId, section, tvCourse]);
  // Keep the outing-detail deep link in sync with the URL (navigation, back/forward, refresh).
  useEffect(() => {
    const sync = () => {
      // Only track the deep link; the detail view binds to its own orgId. Never switch the parent org to
      // a foreign one here (that was the silent-fallback risk) — chrome org is set once in loadOrgs.
      setDetail(parseDetailHash());
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
    /* eslint-disable-next-line */
  }, []);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 10000); return () => clearInterval(t); }, []); // advance client-side freshness between polls
  const courseDisp = useCourseDisplay(orgId, undefined, !!orgId && !!acct, tvCourse);
  useEffect(() => { setTvLayout(storedLayout(orgId) || DEFAULT_LAYOUT); setTvCourse(storedCourse(orgId)); setTvFull(false); setTvOpts(false); setDcOpen(null); }, [orgId]);
  const comps = useClubComps(orgId, compsTick); // COURSE-COMP — the club's leagues + Ryder Cups (status lines)
  if (!acct) {
    return (
      <div className="gs"><div className="frame home">
        <header className="dash-head dash-head-top"><button className="backbtn" aria-label="Back" onClick={goGolf}><ChevronLeft size={20} /></button><h2>Course management</h2><span /></header>
        <div className="panel"><p className="hint" style={{ textAlign: "center" }}>Course accounts are tied to your GS2 account. Sign in or create one first.</p>
          <button className="primary" onClick={() => { location.hash = "#/profile"; }}>Go to your profile</button></div>
      </div></div>
    );
  }

  const role = view?.role;
  const isTest = view?.org.env === "test";
  const canStaff = role === "owner" || role === "admin";
  const canEvents = role === "owner" || role === "admin" || role === "manager";
  // [P15-LIVE] one board for every view of what is happening now (Live Course, the dashboard, the outings list).
  const nowB = Date.now();
  const board = buildLiveBoard(rounds, paceCfg, nowB, tvMap, seenMap);
  const canBoard = role === "owner" || role === "admin" || role === "manager" || role === "proshop", canField = canBoard || role === "starter" || role === "ranger";

  const doCreate = async () => { setMsg(""); if (!newName.trim()) return; const r = await createOrg(newName.trim()); if (r.ok && r.orgId) { setNewName(""); await loadOrgs(); openOrg(r.orgId); } else setMsg(r.error || "Couldn't create that organization."); };
  const doJoin = async () => { setMsg(""); const [id, code] = joinStr.split("~"); if (!id || !code) { setMsg("Paste the full invite (organization~code)."); return; } const r = await acceptInvite(id.trim(), code.trim()); if (r.ok) { setJoinStr(""); await loadOrgs(); openOrg(id.trim()); } else setMsg(r.error || "That invite didn't work."); };
  const doTestClub = async () => { const r = await ensureTestClub(); if (r.ok && r.orgId) { await loadOrgs(); openOrg(r.orgId); } else setMsg(r.error || "Only a platform owner can set up the test club."); };
  const doInvite = async () => { if (!orgId) return; const r = await inviteStaff(orgId, inviteRole); if (r.ok && r.code) setInviteOut(`${orgId}~${r.code}`); else setMsg(r.error || "Couldn't create an invite."); };
  // FACSEC8 — say what a revocation actually did: admin access ends at once; open event sessions close per event.
  const revNote = (d: any) => { const rv = d?.revocation; if (!d?.ok || !rv) return; const n = (rv.pending || []).length; setMsg(rv.cleanup === "complete" ? "Access removed. Their club event access ended immediately and their open event sessions are closed." : `Access removed. Their club event access ended immediately; closing their open sessions in ${n} event${n === 1 ? "" : "s"} is still in progress and retries automatically.`); };
  // A role change is not a removal: say the role changed (the removal sentence used to follow every change of role).
  const doRole = async (id: string, r: OrgRole) => { if (!orgId) return; const d: any = await setRole(orgId, id, r); await openOrg(orgId); const rv = d?.revocation, n = (rv?.pending || []).length; setMsg(d?.ok ? `${staffName(id)} is now ${roleLabel[r]}. What they can open in this club changed straight away.` + (rv && rv.cleanup !== "complete" ? ` Closing their open event sessions in ${n} event${n === 1 ? "" : "s"} is still in progress and retries automatically.` : "") : (d?.message || "That role could not be changed.")); };
  // PREMIUM — a staff member is shown by name (the server adds it for owners and administrators); never by account id.
  const staffName = (id: string) => { const n = (view as any)?.memberNames?.[id]; return typeof n === "string" && n.trim() ? n.trim() : "Staff member"; };
  const doRevoke = async (id: string) => {
    if (!orgId) return;
    // PREMIUM — removing someone's access is immediate, so it is confirmed first (one tap used to do it).
    if (!(await askConfirm(`Remove ${staffName(id)} from this club? They lose access to its events, Live Course and settings straight away. You can invite them again later.`, { title: "Remove staff member", confirmLabel: "Remove", danger: true }))) return;
    const d = await revokeStaff(orgId, id); await openOrg(orgId); revNote(d);
  };
  const doBrand = async () => { if (!orgId) return; await setBranding(orgId, { displayName: brandName.trim() }); openOrg(orgId); setMsg("Branding saved."); };
  // Ownership moves in three steps: the owner offers it, that person accepts (they see it on every section of the club), the owner confirms.
  const offer = view?.offer, moved = (r: any, done: string) => { setMsg(r?.ok ? done : "That didn't go through. Try again."); if (orgId) openOrg(orgId); };
  const doOffer = async (id: string | null) => { if (!orgId) return; moved(await transferInitiate(orgId, id), id ? `${staffName(id)} can accept the ownership in Course Management.` : "The offer is taken back."); };
  const doOfferAnswer = async (decline: boolean) => { if (!orgId) return; moved(await transferAccept(orgId, decline), decline ? "You declined the ownership." : "Accepted. The owner confirms it, and then the club is yours."); };
  const doTransferApply = async (id: string) => { if (!orgId || !(await askConfirm(`${staffName(id)} becomes the owner of this club, and you become an administrator.`, { title: "Hand over the club?", confirmLabel: "Hand over" }))) return; moved(await transferApply(orgId), "Ownership transferred."); };
  // P12 §4 — the sandbox club's own synthetic course: what it is, and an owner-only audited reset.
  const doResetCourse = async () => {
    if (!(await askConfirm("The test course's scorecard and hole map return to the original layout. Rounds and events are not touched.", { title: "Reset the test course?", confirmLabel: "Reset test course", danger: true }))) return;
    const r = await resetTestCourse("Reset to the original layout"); setMsg(r.ok ? "Test course reset to its original layout." : (r.error || "Only a platform owner can reset the test course."));
  };
  // P13 (workstream D) — reset test activity: confirmed first, audited on the server (who, when, what was removed).
  const doReset = async () => {
    if (!orgId) return;
    const n = (view?.events || []).length;
    if (!(await askConfirm(`This removes the test club's ${n === 1 ? "1 test event" : `${n} test events`} (outings, tournaments, leagues and Ryder Cups), clears the test activity list and stops the simulation. Their join codes stop working. Only test data is removed: no real course, round or golfer is touched. The reset is recorded in the log below.`, { title: "Reset test activity", confirmLabel: "Reset test activity", danger: true }))) return;
    const r = await resetTestOrg(orgId);
    setMsg(r.ok ? `Test activity reset: ${(r.retired || []).length} ${(r.retired || []).length === 1 ? "event" : "events"} removed.` : r.error === "partial" ? "Some test events could not be removed. Nothing was dropped from the list; try again." : "Reset is only available to the test club's managers.");
    setSbxTick((n) => n + 1); // the removed rounds leave the Test activity panel now, not on the next visit
    openOrg(orgId);
  };
  const doSim = async (start: boolean) => {
    if (!orgId || simBusy) return; setSimBusy(true);
    const r = await testSim(orgId, start ? { action: "start", groups: simGroups, speed: simSpeed } : { action: "stop" });
    setSimBusy(false);
    setMsg(r.ok ? "" : r.error === "forbidden" ? "Only staff who run the board can start or stop the simulation." : "The simulation could not be changed. Try again.");
    openOrg(orgId);
  };
  const whoTest = (id: string) => (id === acct?.id ? "you" : view?.members?.[id] ? roleLabel[view.members[id]].toLowerCase() : "former staff");
  const whenTest = (at: number) => new Date(at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const SimPanel = () => {
    const sim: TestSim | null = view?.sim || null; const on = !!(sim && sim.running);
    const speedLabel = (x: number) => (x === 1 ? "real time" : `${x}x speed`);
    return (
      <div className="cm-panel" data-testid="cm-sim" style={{ marginBottom: 12 }}>
        <h3>Simulated course activity</h3>
        <p className="cm-help" style={{ marginTop: 0 }}>Made-up groups, always labelled "Simulated". Nothing is saved.</p>
        <div className="cm-dl" data-testid="cm-sim-status"><span className="k">Status</span><span className="v">{on ? `Running · ${sim!.groups} simulated groups · ${speedLabel(sim!.speed)} · started ${whenTest(sim!.startedAt)} by ${whoTest(sim!.by)}` : sim && sim.stoppedAt ? `Off · last stopped ${whenTest(sim.stoppedAt)} by ${whoTest(sim.stoppedBy || "")}` : "Off"}</span></div>
        {canBoard && !on && <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginTop: 10 }}>
          <label className="cm-help" style={{ display: "grid", gap: 4 }}>Groups
            <select data-testid="cm-sim-groups" value={simGroups} onChange={(e) => setSimGroups(Number(e.target.value))} style={{ minHeight: 44, minWidth: 84 }}>{[4, 6, 8, 12].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <label className="cm-help" style={{ display: "grid", gap: 4 }}>Speed
            <select data-testid="cm-sim-speed" value={simSpeed} onChange={(e) => setSimSpeed(Number(e.target.value))} style={{ minHeight: 44, minWidth: 132 }}><option value={1}>Real time</option><option value={10}>10x faster</option><option value={60}>60x faster</option></select></label>
          <button className="cm-btn primary sm" data-testid="cm-sim-start" style={{ minHeight: 44 }} disabled={simBusy} onClick={() => doSim(true)}>Start simulation</button>
        </div>}
        {canBoard && on && <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
          <button className="cm-btn ghost sm" data-testid="cm-sim-stop" style={{ minHeight: 44 }} disabled={simBusy} onClick={() => doSim(false)}>Stop simulation</button>
          <button className="cm-btn ghost sm" style={{ minHeight: 44 }} onClick={() => go("live")}>View on Live</button>
        </div>}
      </div>
    );
  };
  const TestLog = () => {
    const log: TestAudit[] = view?.testAudit || [];
    const what = (e: TestAudit) => {
      if (e.action === "sim-start") return `Started the simulation (${e.detail?.groups} groups, ${e.detail?.speed === 1 ? "real time" : `${e.detail?.speed}x`})`;
      if (e.action === "sim-stop") return "Stopped the simulation";
      const ev: any[] = Array.isArray(e.detail?.events) ? e.detail.events : [];
      const kinds = ["outing", "tournament", "league", "cup"].map((k) => { const n = ev.filter((x) => x.type === k).length; return n ? `${n} ${k === "cup" ? (n === 1 ? "Ryder Cup" : "Ryder Cups") : n === 1 ? k : k + "s"}` : ""; }).filter(Boolean);
      const extra = [e.detail?.testRounds ? `${e.detail.testRounds} listed test ${e.detail.testRounds === 1 ? "round" : "rounds"}` : "", e.detail?.simulationStopped ? "the running simulation" : ""].filter(Boolean);
      const all = [...kinds, ...extra];
      return all.length ? `Reset test activity: removed ${all.join(", ")}${ev.length ? ` (${ev.map((x) => x.name || x.code).slice(0, 6).join(", ")}${ev.length > 6 ? ", ..." : ""})` : ""}` : "Reset test activity: nothing to remove";
    };
    return (
      <div className="cm-panel" data-testid="cm-testlog">
        <h3>Reset and simulation log</h3>
        {!log.length ? <p className="cm-help" style={{ marginTop: 0 }}>Nothing yet.</p> : log.slice(0, 12).map((e, i) => (
          <div className="cm-roster" key={`${e.at}-${i}`} data-testid="cm-testlog-row"><div style={{ flex: 1, minWidth: 0 }}>
            <div className="nm" style={{ whiteSpace: "normal" }}>{what(e)}</div>
            <div className="sub">{whenTest(e.at)} · by {whoTest(e.by)}</div></div></div>
        ))}
      </div>
    );
  };
  const doRecovery = async () => { const r = await generateRecoveryCodes(); if (r.ok && r.codes) setRecovery(r.codes); else setMsg(r.error || "Set a username + password in your profile first."); };
  const doSignout = async () => { const r = await rotateSecret(); setMsg(r.ok ? "Signed out of all other devices." : (r.error || "Couldn't sign out other devices.")); };

  // What staff do for a group on the course. Shown only once the server has it.
  const doField = async (eventCode: string, groupId: string, action: FieldAct, more?: { hole?: number; text?: string; groups?: string[]; was?: number }) => {
    if (!orgId) return null; const k = `${eventCode}:${groupId}`; setRangerBusy(k);
    const r = await markRanger(orgId, eventCode, groupId, action, more);
    setRangerBusy("");
    if (!r.ok) setMsg(r.status === 403 ? "Your role can see the course but not change this." : (FIELD_NO[r.error || ""] || r.error || "Couldn't save that.")), ["no-group", "not-found", "over", "withdrawn"].includes(r.error || "") && poll();
    else if (action === "contacted" || action === "clear") setRanger((m) => { const n = { ...m }; if (r.mark) n[k] = r.mark; else delete n[k]; return n; });
    if (action !== "contacted" && action !== "clear" && (r.all || r.seen)) setSeenMap((m) => ({ ...m, ...(r.all || { [k]: r.seen! }) }));
    return r;
  };
  const doPaceSave = async () => {
    if (!orgId || !paceForm) return;
    if (!paceOpen && paceLinks.length > 0 && !(await askConfirm(`${paceLinks.length === 1 ? "1 shared round leaves" : `${paceLinks.length} shared rounds leave`} your board, displays and reports now. Golfers can share again if you turn this back on.`, { title: "Stop accepting shared rounds?", confirmLabel: "Stop accepting" }))) return;
    const r: any = await savePaceSettings(orgId, { ...paceForm, acceptShared: paceOpen });
    if (r.ok && r.pace) { setPaceCfg(normPaceSettings(r.pace)); setPaceForm(normPaceSettings(r.pace)); setPaceOpen(!!r.paceOpen); if (!r.paceOpen) { setPaceLinks([]); poll(); } setMsg("Pace settings saved."); }
    else setMsg(r.error === "forbidden" ? "Only owners, admins and event managers can change pace targets." : (r.error || "Couldn't save pace targets."));
  };
  const doUnlink = async (code: string) => {
    if (!orgId) return;
    const r = await removePaceLink(orgId, code);
    if (r.ok) { setPaceLinks(r.paceLinks || []); poll(); } else setMsg(r.status === 403 ? "Only pro-shop staff and above can remove shared rounds." : (r.error || "Couldn't remove that round."));
  };
  const byWho = (m?: RangerMark | null) => !m ? "" : m.by === acct.id ? "you" : (view?.members?.[m.by] ? roleLabel[view.members[m.by]].toLowerCase() : "staff");

  const go = (s: Section) => { setSection(s); setDrawer(false); setMsg(""); if (EVENT_SECTIONS.includes(s)) { try { sessionStorage.setItem("gs:cm:comp", s); } catch { /* */ } } closeBuilder(); location.hash = "#/org/" + s; }; // [INTEL-NAV] closeBuilder · P13-NAV: the address follows
  // COURSE-COMP — counts for the competition switch, the nav and the overview.
  const counts = compCounts(comps.list, (view?.events || []).filter((e) => e.type === "tournament" && !e.archivedAt).length);
  const navCounts = { ...counts, outings: (view?.events || []).filter((e) => e.type === "outing" && !e.archivedAt).length };
  const place = (id: string) => { const x = CM_PLACES.find((q) => q.id === id)!, on = x.sections.includes(section); return { on, cls: on ? "on" : "", open: () => go(on && id === "events" ? section : openingOf(x, role || "", navCounts)) }; };
  const t = detail ? "Outing" : builder ? "New outing" : titleOf[section]; // [INTEL-NAV]

  // The sandbox tools of the test club. Administrators find them in Settings; test-club staff below administrator
  // have no Settings entry, so the same block is on their Overview (their own test rounds and the shared test
  // activity; the simulation and its log for staff who run the board; the reset for managers).
  const SandboxBlock = () => (
    <div className="cm-sec" data-testid="cm-sandbox"><div className="sh">Sandbox</div>
        <div className="cm-panel" data-testid="cm-testcourse" style={{ marginBottom: 12 }}>
          <h3>Test course</h3>
          <p className="cm-help" style={{ marginTop: 0 }}><strong>GS2 Test Golf Club</strong> · 18 holes · par 72 · Blue, White and Red tees. Staff of this club find it by searching "GS2 Test" when choosing a course; other golfers never see it. Rounds played on it are test rounds and never count in anyone's stats or handicap estimate.</p>
          {role === "owner" && <button className="cm-btn ghost sm" style={{ marginTop: 10 }} onClick={doResetCourse}>Reset test course</button>}
        </div>
        {canBoard && SimPanel()}
        <TestActivity key={sbxTick} />
        {canEvents && <div className="cm-panel" data-testid="cm-testreset" style={{ marginBottom: 12, borderColor: "rgba(216,63,47,.3)" }}>
          <h3>Reset test activity</h3>
          <p className="cm-help" style={{ marginTop: 0 }}>Removes this test club's events (outings, tournaments, leagues and Ryder Cups), clears the activity list and stops the simulation. Only test data is removed.</p>
          <button className="cm-btn ghost sm" data-testid="cm-testreset-btn" style={{ marginTop: 10, minHeight: 44, color: "var(--over)", borderColor: "rgba(216,63,47,.35)" }} onClick={doReset}>Reset test activity</button>
        </div>}
        {canBoard && TestLog()}
      </div>
  );
  // ---------- section renderers ----------
  const Empty = ({ icon: Ic, title, sub2 }: any) => (
    <div className="cm-empty"><div className="eic"><Ic size={22} /></div><p>{title}</p>{sub2 && <p className="s">{sub2}</p>}</div>
  );

  const noOrg = !orgId;

  // P13-NAV — the dashboard: every course on the board, not only the one Live Course is showing.
  const Dashboard = () => {
    const evs = (view?.events || []).filter((e) => !e.archivedAt), list = (comps.list || []).filter((c) => !c.archivedAt), known = comps.list !== null && comps.known;
    const live = updated && intel ? (connErr ? "stale" : "ok") : connErr || updated ? "unavailable" : "loading";
    return <CmOverview orgId={orgId} go={go} openOuting={openOutingDetail}
      now={courseNow(intel, board.groups, board.paceGroups, paceCfg.targetMin18)} live={live} updatedAt={updated} retry={poll}
      coming={comingUp(evs, list, nowB)} compsKnown={known} compsLoading={comps.list === null}
      todo={toDo(needsAttention(board.paceGroups, ranger, nowB).filter((a) => !a.recent).length, list, canEvents)}
      canEvents={canEvents} newEvent={() => place("events").open()} />;
  };
  const Overview = () => (
    <>
      {noOrg ? (
        <>
          <Empty icon={Building2} title="You're not in a course organization yet." sub2={platformOwner ? "Create one, join with an invite, or open the test club." : "Create one, or join with an invite from a club."} />
          <div className="cm-panel"><h3>Create an organization</h3>
            <input className="cm-input" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Riverside Golf Club" onKeyDown={(e) => e.key === "Enter" && doCreate()} />
            <button className="cm-btn primary sm" style={{ marginTop: 9 }} onClick={doCreate}>Create</button></div>
          <div className="cm-panel"><h3>Join with an invite</h3>
            <input className="cm-input" value={joinStr} onChange={(e) => setJoinStr(e.target.value)} placeholder="Paste the invite (organization~code)" onKeyDown={(e) => e.key === "Enter" && doJoin()} />
            <button className="cm-btn ghost sm" style={{ marginTop: 9 }} onClick={doJoin}>Join</button></div>
          {/* GAP-4i — a representative of a real course asks GS2 to confirm them. Recorded for review; grants nothing. */}
          <div className="cm-panel" data-testid="cm-claim"><h3>Represent a course?</h3>
            {claims.length > 0 && <ul className="clm-mine" data-testid="cm-claim-list">{claims.map((c) => <li key={c.id} data-status={c.status}><b>{c.course}</b><span>{CLAIM_STATUS[c.status] || c.status}</span></li>)}</ul>}
            <button className="cm-btn ghost sm" data-testid="cm-claim-open" onClick={() => setClaimOpen(true)}>Claim this course</button></div>
          {/* Offered to the platform owner only: everyone else was shown a button whose only answer was a refusal. */}
          {platformOwner && <div className="cm-panel" data-testid="cm-open-testclub-first"><h3>Platform owner</h3>
            <p className="cm-help" style={{ marginTop: 0, marginBottom: 9 }}>GS2 Test Golf Club: never live data.</p>
            <button className="cm-btn ghost sm" onClick={doTestClub}>Set up / open the test club</button></div>}
        </>
      ) : (
        <>
          {/* on a wide screen the side menu already says which club this is */}
          {!isDesktop && <div className="cm-hero cmd-hero">
            <div className="crest"><Flag size={22} /></div>
            <div><h2>{view?.org.name || "Your club"}</h2>{role && <span className="cm-tag role">{roleLabel[role]}</span>}</div>
          </div>}
          {Dashboard()}
          {isTest && !canStaff && SandboxBlock()}
          {/* A platform owner who already belongs to a club had no way to reach the test club for the first time. */}
          {platformOwner && !myOrgs.some((o) => o.orgId === "gss-test-club") && <div className="cm-panel" data-testid="cm-open-testclub" style={{ marginTop: 14 }}><h3>Platform owner</h3>
            <p className="cm-help" style={{ marginTop: 0, marginBottom: 9 }}>Never uses live data.</p>
            <button className="cm-btn ghost sm" onClick={doTestClub}>Set up / open the test club</button></div>}
        </>
      )}
    </>
  );

  const Outings = () => (
    <>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 14 }}>
        {canEvents && <a className="cm-btn primary sm" href="#/org/new-outing" style={{ marginLeft: "auto", textDecoration: "none" }}><Plus size={15} /> Create outing</a>}{/* [INTEL-NAV] builder inside Course Management */}
      </div>
      <div className="cm-panel"><h3>Outings</h3>
        {(view?.events || []).filter((e) => e.type === "outing").length === 0
          ? <Empty icon={Flag} title="No outings yet." />
          : (() => { const row = (e: NonNullable<typeof view>["events"][number]) => {
            const b = board.groups.filter((g) => g.eventCode === e.code);
            const liveN = b.length; // groups on the course now
            // [DESK8] the shared event row (same component as tournaments, leagues and Cups); Live Course is a separate button
            return <EventRow key={e.code} rowClass="od-row" icon={<Flag size={15} />} name={e.name || e.code} onOpen={() => openOutingDetail(e.code)}
              line={[(e as any).startsAt ? whenText({ at: (e as any).startsAt, day: null, tz: (e as any).tz }, nowB) : "Date to be set", `Code ${e.code}`].join(" · ")} chip={liveN ? { t: `${liveN} live`, k: "live" } : null}
              secondary={e.archivedAt || !liveN ? null : { label: "Live Course", onClick: () => openOutingLive(e.code) }} />;
          }; const l = nextFirst((view?.events || []).filter((e) => e.type === "outing"), nowB), old = l.filter((e) => e.archivedAt); return <>{l.filter((e) => !e.archivedAt).map(row)}<ArchivedFold n={old.length}>{old.map(row)}</ArchivedFold></>; })()}
      </div>
    </>
  );

  const live = () => (
    <LiveCourse key={orgId} orgId={orgId} board={board} intel={intel} ranger={ranger as any} seen={seenMap} tab={lcTab} setTab={setLcTab} event={fEvent} setEvent={setFEvent}
      canBoard={canField} canCheck={canBoard || role === "starter"} busy={rangerBusy} act={doField} byWho={byWho} updated={updated} connErr={connErr} refresh={poll} now={nowB}
      sim={isTest ? { on: !!view?.sim?.running, can: canBoard, busy: simBusy, start: () => doSim(true) } : null} />
  );

  const Staff = () => (
    <div className="cm-measure">
      {!canStaff ? <Empty icon={Users} title="Staff management is limited to owners and admins." sub2="Your current role can view events but not change staff." /> : (
        <>
          <div className="cm-panel"><h3><Users size={15} /> Staff roster</h3>
            {Object.entries(view?.members || {}).map(([id, r]) => { const nm = id === acct.id ? (acct.name || "You") : staffName(id); return (
              <div className="cm-roster cm-staffrow" key={id} data-testid="cm-staffrow"><span className="av" aria-hidden="true">{(nm[0] || "?").toUpperCase()}</span>
                <div className="who"><div className="nm">{nm}{id === acct.id ? " (you)" : ""}</div><div className="sub">{roleLabel[r]}{offer?.to === id ? (offer.accepted ? " · accepted the ownership" : " · ownership offered") : ""}</div></div>
                {/* Owner is not a choice in the role list: ownership moves only through "Make owner" (they accept, the owner
                    confirms). A second owner left by an earlier build can still be given another role or removed by an owner. */}
                {canStaff && id !== acct.id && (r !== "owner" || role === "owner") && (<div className="acts">
                  <select className="cm-input" aria-label={`Role for ${nm}`} value={r} onChange={(e) => doRole(id, e.target.value as OrgRole)}>{(r === "owner" ? (["owner", ...ROLES] as OrgRole[]) : ROLES).map((x) => <option key={x} value={x}>{roleLabel[x]}</option>)}</select>
                  <button className="cm-btn ghost sm" aria-label={`Remove ${nm}`} onClick={() => doRevoke(id)}>Remove</button>
                  {role === "owner" && r !== "owner" && (offer?.to !== id ? <button className="cm-btn ghost sm" aria-label={`Make ${nm} the owner`} onClick={() => doOffer(id)}>Make owner…</button> : <>
                    {offer.accepted && <button className="cm-btn primary sm" onClick={() => doTransferApply(id)}>Hand over the club</button>}
                    <button className="cm-btn ghost sm" onClick={() => doOffer(null)}>Take back the offer</button></>)}
                </div>)}
              </div>
            ); })}
            {view?.staffRev?.status === "pending" && <p className="cm-help" role="status" data-fs8="pending">Removed staff can no longer run club events. Closing their open sessions in {view.staffRev.pending.length} event{view.staffRev.pending.length === 1 ? "" : "s"} is in progress and retries automatically.</p>}{/* FACSEC8 */}
          </div>
          <div className="cm-panel"><h3>Invite a staff member</h3>
            <div style={{ display: "flex", gap: 9, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div style={{ flex: 1, minWidth: 150 }}><label style={{ fontSize: 12, fontWeight: 700, display: "block", marginBottom: 6 }}>Role</label>
                <select className="cm-input" aria-label="Role" /* STATS-CI a11y */ value={inviteRole} onChange={(e) => setInviteRole(e.target.value as OrgRole)}>{ROLES.map((x) => <option key={x} value={x}>{roleLabel[x]}</option>)}</select></div>
              <button className="cm-btn primary" onClick={doInvite}>Create invite code</button></div>
            {inviteOut && <div style={{ marginTop: 10 }}><p className="cm-help" style={{ marginTop: 0 }}>Share this one-time invite code (expires in 7 days). They paste it under Course management, "Join with an invite".</p>
              <code style={{ wordBreak: "break-all", fontSize: 12 }}>{inviteOut}</code>
              <button className="cm-btn ghost sm" style={{ marginTop: 6 }} onClick={() => copy(inviteOut, "inv")}>{copied === "inv" ? <Check size={13} /> : <Copy size={13} />} Copy invite code</button></div>}
          </div>
        </>
      )}
    </div>
  );

  // F-D — clubhouse pace board. Renders the server-built public payload only (tracking number, hole, thru,
  // pace, delay-hole notes). Staff who run the board can create a display link for a clubhouse TV that needs
  // no staff sign-in; the key is shown once and only its hash is stored.
  const doTvKey = async (action: "create" | "disable") => {
    if (!orgId) return;
    const r = await setTvKey(orgId, action);
    if (!r.ok) { setMsg(r.status === 403 ? "Only pro-shop staff and above can manage the display link." : (r.error || "Couldn't update the display link.")); return; }
    if (action === "create" && r.key) { setTvLink(buildTvLink(`${location.origin}${location.pathname}`, orgId, r.key, tvLayout, tvCourse)); setTvDisplay({ enabled: true, at: Date.now() }); }
    else { setTvLink(""); setTvDisplay({ enabled: false }); }
  };
  const PaceBoard = () => (
    <>
      <button className="cm-btn ghost sm cm-up" onClick={() => go("live")}><ChevronLeft size={15} aria-hidden="true" /> Live Course</button>
      <PaceTvBoard data={tvData} error={tvErr} full={tvFull} course={courseDisp.data} layout={tvLayout} onChooseCourse={canBoard ? () => setDcOpen("default") : undefined}
        onToggleFull={() => { if (tvFull) { setTvFull(false); try { if (document.fullscreenElement) void document.exitFullscreen().catch(() => { /* */ }); } catch { /* */ } } else setTvOpts(true); }} />
      {tvOpts && <DisplayLayoutDialog value={tvLayout} mapped={courseDisp.data?.state === "mapped"} startLabel="Start TV mode" onClose={() => setTvOpts(false)}
        courses={courseDisp.data?.courses} course={courseDisp.data?.course?.id || null}
        onStart={(l, c) => { setTvLayout(l); rememberLayout(orgId, l); if (c !== undefined) { setTvCourse(c); rememberCourse(orgId, c); } setTvOpts(false); setTvFull(true); try { const el: any = document.documentElement; if (el.requestFullscreen) void el.requestFullscreen().catch(() => { /* the board still fills the window */ }); } catch { /* */ } }} />}
      {dcOpen && <DisplayCourseDialog orgId={orgId} add={dcOpen === "add"} onClose={() => setDcOpen(null)} onSaved={() => { setDcOpen(null); courseDisp.reload(); }} />}
      {!tvFull && courseDisp.data && <div className="cm-panel dsp-coursepanel" data-testid="dsp-coursepanel">
        <h3><MapPin size={15} /> Course on your displays</h3>
        <p className="cm-help" style={{ marginTop: 0 }}>{courseDisp.data.course
          ? <><b>{courseDisp.data.course.name}{courseDisp.data.course.layout ? ` (${courseDisp.data.course.layout})` : ""}</b>{courseDisp.data.course.test ? " (made-up test course)" : courseDisp.data.course.auto ? " (taken from your latest event)" : ""}. {courseDisp.data.state === "mapped" ? "" : "No map yet: screens show the leaderboard and pace list."}</>
          : "No course is set yet."}</p>
        {/* GAP3 — more than one course, or a facility played as two of its nines: each display shows the one chosen for it */}
        {(courseDisp.data.courses || []).length > 1 && <ul className="dsp-courselist" data-testid="dsp-courselist" aria-label="Courses your displays can show">
          {(courseDisp.data.courses || []).map((c, i) => (
            <li key={c.id} data-course={c.id} className={courseDisp.data!.course?.id === c.id ? "on" : ""}>
              <button className="dsp-courserow" aria-pressed={courseDisp.data!.course?.id === c.id} onClick={() => { const v = i === 0 ? null : c.id; setTvCourse(v); rememberCourse(orgId, v); }}>
                <b>{c.name}{c.layout ? ` (${c.layout})` : ""}</b><small>{i === 0 ? "Default for every display" : "Shown on displays set to it"}{courseDisp.data!.course?.id === c.id ? " · previewed here" : ""}</small>
              </button>
              {canBoard && <button className="cm-btn ghost sm dsp-courserm" aria-label={`Remove ${c.name}${c.layout ? ` (${c.layout})` : ""}`} onClick={async () => { const [cid, lay] = c.id.split("/"); const r = await setDisplayCourse(orgId, { action: "remove", courseId: cid, layout: lay || null }); if (!r.ok) { setMsg(r.error || "Couldn't remove the course."); return; } if (tvCourse === c.id) { setTvCourse(null); rememberCourse(orgId, null); } courseDisp.reload(); }}>Remove</button>}
            </li>
          ))}
        </ul>}
        {canBoard && !courseDisp.data.course?.test && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="cm-btn ghost sm" onClick={() => setDcOpen("default")}>{courseDisp.data.course ? "Change course" : "Choose course"}</button>
          {courseDisp.data.course && <button className="cm-btn ghost sm" data-testid="dsp-addcourse" onClick={() => setDcOpen("add")}>Add another course or nines</button>}
        </div>}
      </div>}
      {canBoard && !tvFull && <div className="cm-panel pz-tvlink">
        <h3><Tv size={15} /> Clubhouse display link</h3>
        <p className="cm-help" style={{ marginTop: 0 }}>Opens on a clubhouse TV without signing in. It shows only this board.{tvDisplay.enabled ? ` A link is active${tvDisplay.at ? ` (created ${new Date(tvDisplay.at).toLocaleDateString([], { month: "short", day: "numeric" })})` : ""}.` : " No link is active."}</p>
        {tvLink && <div className="pz-tvlink-out"><code>{tvLink}</code><button className="cm-btn ghost sm" onClick={() => copy(tvLink, "tv")}>{copied === "tv" ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy</>}</button></div>}
        {tvLink && <p className="cm-help">Copy it now; for security it is not shown again. Creating a new link turns off the old one.</p>}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="cm-btn primary sm" onClick={() => doTvKey("create")}>{tvDisplay.enabled ? "Create new link" : "Create display link"}</button>
          {tvDisplay.enabled && <button className="cm-btn ghost sm" onClick={() => doTvKey("disable")}>Turn off link</button>}
        </div>
      </div>}
    </>
  );

  const SettingsSec = () => (
    <div className="cm-measure">
      {/* [DESK8] the "Back to GS2 Golf" row that lived here was a third exit; the shell has exactly one per layout */}
      {canStaff && <div className="cm-sec"><div className="sh">Branding</div>
        <div className="cm-field"><label>Display name shown to golfers</label>
          <input className="cm-input" value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder="Display name shown to golfers" />
          </div>
        <button className="cm-btn primary sm" onClick={doBrand}>Save branding</button></div>}
      {canEvents && paceForm && <div className="cm-sec pz-settings"><div className="sh">Pace of play</div>
        <div className="pz-form">
          {([
            ["targetMin18", "Target round time, 18 holes (minutes)", 150, 360],
            ["behindMin", "Behind pace after (minutes over)", 3, 45],
            ["teeIntervalMin", "Tee-time interval (minutes)", 0, 20],
            ["stackGroups", "Bottleneck when groups on one hole reach", 2, 6],
            ["tightGapMin", "Tight gap behind a slow group (minutes)", 0, 30],
          ] as [keyof PaceSettings, string, number, number][]).map(([k, label, lo, hi]) => (
            <div className="cm-field" key={k}><label htmlFor={"pz-" + k}>{label}</label>
              <input id={"pz-" + k} className="cm-input" type="number" inputMode="numeric" min={lo} max={hi} value={paceForm[k]} onChange={(e) => setPaceForm({ ...paceForm, [k]: Number(e.target.value) })} /></div>
          ))}
        </div>
        <p className="cm-help">Currently {fmtDuration(normPaceSettings(paceForm).targetMin18)} per 18 holes.</p>
        <label className="pz-accept"><input type="checkbox" checked={paceOpen} onChange={(e) => setPaceOpen(e.target.checked)} /> <span><b>Accept shared rounds.</b> Golfers can share an everyday or league round, and a Ryder Cup commissioner can share a Cup, with this club from the share link below. You see their pace from score submission times only: no names, scores or locations.</span></label>
        {paceOpen && orgId && (() => { const link = `${location.origin}${location.pathname}#/pace-share/${orgId}`; return <div className="lc-sharelink" data-testid="cm-sharelink"><span className="lc-qr"><QRCodeSVG value={link} size={132} marginSize={2} title="Golfers scan this to share their group's pace" /></span><div><b>For golfers</b><code>{link}</code><button type="button" className="cm-btn ghost sm" onClick={() => { navigator.clipboard?.writeText(link).then(() => setMsg("Link copied."), () => setMsg("Copy the link shown.")); }}><Copy size={14} /> Copy link</button></div></div>; })()}
        <button className="cm-btn primary sm" onClick={doPaceSave}>Save pace settings</button>
      </div>}
      {canBoard && paceLinks.length > 0 && <div className="cm-sec pz-links"><div className="sh">Shared with this club ({paceLinks.length})</div>
        {paceLinks.slice().reverse().slice(0, 30).map((l) => (
          <div className="cm-roster" key={l.code}><div style={{ flex: 1, minWidth: 0 }}><div className="nm">{l.type === "cup" ? "Ryder Cup" : "Everyday or league round"} · {l.code}</div><div className="sub">Shared {new Date(l.at).toLocaleDateString([], { month: "short", day: "numeric" })}</div></div>
            <button className="cm-btn ghost sm" onClick={() => doUnlink(l.code)}>Remove</button></div>
        ))}</div>}
      <div className="cm-sec"><div className="sh">Account security</div>
        <div className="cm-roster"><span className="av"><KeyRound size={15} /></span><div style={{ flex: 1 }}><div className="nm">Recovery codes</div><div className="sub">One-time codes to recover your account</div></div><button className="cm-btn ghost sm" onClick={doRecovery}>Generate</button></div>
        {recovery && <div style={{ margin: "8px 0" }}><p className="cm-help" style={{ marginTop: 0 }}>Shown once. Each works one time. A new set replaces these.</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>{recovery.map((c) => <code key={c} style={{ fontSize: 12 }}>{c}</code>)}</div>
          <button className="cm-btn ghost sm" style={{ marginTop: 6 }} onClick={() => copy(recovery.join("\n"), "rec")}>{copied === "rec" ? <Check size={13} /> : <Copy size={13} />} Copy all</button></div>}
        <div className="cm-roster"><span className="av"><LogOut size={15} /></span><div style={{ flex: 1 }}><div className="nm">Sign out other devices</div><div className="sub">Keeps this device signed in</div></div><button className="cm-btn ghost sm" onClick={doSignout}>Sign out others</button></div>
      </div>
      {isTest && canStaff && SandboxBlock()}
    </div>
  );


  // The navigation contents — identical whether shown as the persistent desktop sidebar or the mobile
  // NavDrawer overlay. Only the container differs.
  const navContent = (
    <>
      <div className="cm-brand"><div className="mk"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2 4 6v6c0 5 3.5 8 8 10 4.5-2 8-5 8-10V6l-8-4Z" /></svg></div>
        <div style={{ minWidth: 0 }}><div className="bn">{view?.org.name || "Course management"}</div><div className="bm">Course Mgmt</div></div></div>
      {/* PREMIUM — on a phone the club switcher lives in the menu (in the top bar it pushed the title and the exit off the screen) */}
      {!isDesktop && myOrgs.length > 1 && <label className="cm-clubpick"><span>Club</span><select aria-label="Club" value={orgId} onChange={(e) => { setDrawer(false); openOrg(e.target.value); }}>{myOrgs.map((o) => <option key={o.orgId} value={o.orgId}>{o.name || o.orgId}</option>)}</select></label>}
      <CmNavItems section={section} role={role || ""} counts={navCounts} go={go} />
      <div className="cm-side-foot">
        <div className="cm-whoami"><div className="av">{(acct.name || "You")[0].toUpperCase()}</div><div className="who"><div className="nm">{acct.name || "You"}</div><div className="rl">{role ? roleLabel[role] : "—"}</div></div></div>
        <button className="cm-report" data-testid="cm-report" onClick={() => { setDrawer(false); openReport(); }}><MessageSquareWarning size={16} aria-hidden /> Report an issue</button>
        {isDesktop && <button className="cm-backgolf" onClick={goGolf}><ChevronLeft size={16} /> Back to GS2 Golf</button>}{/* [DESK8] one exit per layout: desktop sidebar */}
      </div>
    </>
  );

  return (
    <div className="cm">
      <div className="cm-shell">
        {isDesktop
          ? <aside className="cm-side" role="navigation" aria-label="Course management menu">{navContent}</aside>
          : <NavDrawer open={drawer} onClose={() => setDrawer(false)} label="Course management menu" panelClassName="cm-drawer-panel" showClose /* MODAL9 */>{navContent}</NavDrawer>}

        <div className="cm-main">
          <div className="cm-top">
            <button className="cm-hamb" onClick={() => setDrawer(true)} aria-label="Open course management menu" /* STATS-CI a11y */><Menu size={22} aria-hidden="true" /></button>
            <div><div className="cm-titlerow"><h1>{t}</h1>{isTest && <span className="cm-testchip" data-testid="cm-testclub">Test Club</span>}</div></div>{/* P13-NAV: said once, on every section; what the test club is and its tools are in Settings */}
            <div className="right">{isDesktop && myOrgs.length > 1 && <select className="cm-input" aria-label="Club" /* STATS-CI a11y */ style={{ width: "auto", padding: "7px 9px" }} value={orgId} onChange={(e) => openOrg(e.target.value)}>{myOrgs.map((o) => <option key={o.orgId} value={o.orgId}>{o.name || o.orgId}</option>)}</select>}
              {!isDesktop && <button className="cm-btn ghost sm cm-exit" onClick={goGolf} aria-label="Back to GS2 Golf" style={{ whiteSpace: "nowrap" }}><ChevronLeft size={14} /> GS2 Golf</button>}</div>{/* [DESK8] one exit per layout: mobile top bar (the desktop sidebar has its own) */}
          </div>
          <div className="cm-content">
            {msg && <div className="cm-msg">{msg}</div>}
            {offer?.mine && !offer.accepted && !detail && !builder && (
              <div className="cm-panel cm-offer" role="status" data-testid="cm-offer"><h3><Users size={15} aria-hidden="true" /> You are offered the ownership of {view?.org?.branding?.displayName || view?.org?.name || "this club"}</h3>
                <div className="acts"><button className="cm-btn primary" onClick={() => doOfferAnswer(false)}>Accept</button><button className="cm-btn ghost" onClick={() => doOfferAnswer(true)}>Decline</button></div></div>)}
            {/* P13 (workstream D) — simulated groups are never mistaken for golfers: labelled wherever the field shows. */}
            {isTest && (section === "live" || section === "reports" || section === "overview") && rounds.some((r: any) => r && r.simulated) && (
              <div className="cm-simnote" data-testid="cm-sim-ribbon" role="status"><span>Simulation · not real golfers</span>{canBoard && <button className="cm-btn ghost sm" style={{ minHeight: 44 }} onClick={() => doSim(false)} disabled={simBusy}>Stop</button>}</div>)}
            {/* LOAD9 — the branded loader while the club (essential) is read: never the "you're not in a club" forms
                before membership is known, never an empty hero. Course Management's shell and nav stay put. */}
            {!detail && !builder && ((!orgsReady && !orgId) || (!!orgId && (viewFor !== orgId || (!view && !orgsReady)))) ? <GsLoading label="Opening Course Management" onRetry={() => { loadOrgs(); if (orgRef.current) openOrg(orgRef.current); }} /> :
            /* PREMIUM — the club (or the membership list) could not be read: say so and offer the retry. Never a dashboard of
               zeros under the club's internal id, and never the "you are not in a club" forms. */
            (!!orgId && viewFor === orgId && !view) || (!orgId && orgsErr) ? (
              <div className="cm-fail" role="alert" data-testid="cm-fail"><div className="ic"><Building2 size={24} aria-hidden="true" /></div>
                <h2>Course Management could not be loaded</h2>
                <p>GS2 could not reach your club just now. Nothing has been lost, and scoring on the course is not affected.</p>
                <div className="acts"><button className="cm-btn primary" onClick={() => { setOrgsErr(false); setOrgsReady(false); loadOrgs(); if (orgRef.current) openOrg(orgRef.current); }}><RotateCcw size={15} aria-hidden="true" /> Try again</button></div>
              </div>) :
            detail ? <OutingDetailView orgId={detail.orgId} code={detail.code} onBack={backToOutings} onOpenLive={openOutingLive} /> : builder ? <CmOutingBuilder orgId={orgId} canEvents={canEvents} onBack={() => { go("outings"); if (orgId) openOrg(orgId); }} /> /* [INTEL-NAV] */ : <>
            {section === "overview" && Overview()}
            {claimOpen && <ClaimCourse onClose={() => setClaimOpen(false)} onSent={loadClaims} />}
            {section === "outings" && (noOrg ? <Empty icon={Flag} title="Select or create a club first." sub2="Head to Overview to create or open a club." /> : <><CompSwitch cur="outings" go={(x) => go(x)} counts={navCounts} />{Outings()}</>)}
            {/* COURSE-COMP — the three competition sections share one switch, one boundary note and one row/create pattern */}
            {COMP_SECTIONS.includes(section) && (noOrg ? <Empty icon={Medal} title="Select or create a club first." sub2="Head to Overview to create or open a club." /> : <>
              <CompSwitch cur={section as EventSection} go={(x) => go(x)} counts={navCounts} />
              {section === "tournaments" && <OrgTournaments orgId={orgRef.current || orgId} events={view?.events || []} canEvents={canEvents} isTest={isTest} open={toursOpen} />}
              {section === "leagues" && <ClubLeagues orgId={orgId} canEvents={canEvents} />}
              {section === "cups" && <ClubCups orgId={orgId} canEvents={canEvents} />}
              <ScopeNote />
            </>)}
            {section === "live" && (noOrg ? <Empty icon={Activity} title="Select or create a club first." sub2="Head to Overview to create or open a club." /> : live())}
            {section === "clubhouse" && (noOrg ? <Empty icon={Building2} title="Select or create a club first." sub2="Head to Overview." /> : PaceBoard())}
            {section === "reports" && (noOrg ? <Empty icon={BarChart3} title="Select or create a club first." sub2="Head to Overview." /> : <Reports orgId={orgId} club={view?.org?.branding?.displayName || view?.org?.name || ""} tz={homeTz} />)}
            {section === "course" && (noOrg ? <Empty icon={Building2} title="Select or create a club first." sub2="Head to Overview." /> : sets(role || "") ? <CmCourse key={orgId} orgId={orgId} canCard={canStaff} /> : <Empty icon={Building2} title="Your role does not set up the course." />)}
            {(section === "staff" || section === "settings") && canStaff && <SectionSwitch label="Management" items={[{ id: "staff", label: "Staff", Icon: Users }, { id: "settings", label: "Settings", Icon: SettingsIcon }]} cur={section} go={(x) => go(x)} />}
            {section === "staff" && (noOrg ? <Empty icon={Users} title="Select or create a club first." sub2="Head to Overview." /> : <Staff />)}
            {section === "settings" && (noOrg ? <Empty icon={SettingsIcon} title="Select or create a club first." sub2="Head to Overview." /> : SettingsSec())}
            </>}
          </div>
          <nav className="cm-botnav">
            {([["overview", "Overview", LayoutGrid], ["live", "Live Course", Activity], ["events", "Events", CalendarDays], ["reports", "Intelligence", BarChart3]] as const).map(([id, l, Icon]) => { const x = place(id); return <button key={id} className={x.cls} aria-current={x.on ? "page" : undefined} onClick={x.open}><Icon size={19} />{l}</button>; })}
          </nav>
        </div>
      </div>
    </div>
  );
}
