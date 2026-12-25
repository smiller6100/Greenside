import { testRoundState } from "../lib/testRound";
import { useState, useEffect, useMemo, useRef, lazy, Suspense } from "react";
import { useMediaQuery } from "../lib/useScrollLock";
import { NavDrawer } from "../components/NavDrawer";
import {
  LayoutGrid, Flag, Trophy, Activity, Building2, BarChart3, Users, Settings as SettingsIcon,
  ChevronLeft, Menu, Plus, MapPin, Copy, Check, KeyRound, LogOut, Maximize2, Crosshair, RotateCcw,
  AlertTriangle, Tv, Timer, Medal, Swords, X as M9X,
} from "lucide-react";
import { askText, askConfirm } from "../components/ui/ask9"; // P12 §4
import { useOverlay } from "../lib/overlay9"; // MODAL9
import { getAccount, authHeaders, generateRecoveryCodes, rotateSecret, deleteRound } from "../lib/account";
import {
  createOrg, getOrg, inviteStaff, acceptInvite, setRole, revokeStaff, setBranding,
  transferInitiate, transferApply, resetTestOrg, ensureTestClub, resetTestCourse, testClubActivity, testSim, type TestSim, type TestAudit, markRanger, savePaceSettings, fetchTv, setTvKey, removePaceLink,
  type OrgView, type OrgRole,
} from "../lib/org";
import { computeStandings, fmtToPar } from "../lib/golf";
import OutingDetailView from "./OutingDetailView";
import {
  DEFAULT_PACE, normPaceSettings, computePace, roundPaceInputs, needsAttention, paceLabel, fmtDuration, bottleneckText,
  isFreshFix, fixAgeMs, SOURCE_LABEL, normSource,
  type PaceSettings, type PaceGroupIn, type RangerMark,
} from "../lib/pace";
import { fieldGroupRows, resolveFacilities } from "../lib/paceField";
import PaceTvBoard from "../components/PaceTvBoard";
import CourseBoardMap from "../components/tv/CourseBoardMap"; // DISPLAY-B
import DisplayLayoutDialog from "../components/tv/DisplayLayoutDialog";
import DisplayCourseDialog from "../components/tv/DisplayCourseDialog";
import { validCourseId } from "../lib/courseMapIdentity";
import { DEFAULT_LAYOUT, fetchDisplay, rememberCourse, rememberLayout, setDisplayCourse, storedCourse, storedLayout, tvLink as buildTvLink, useCourseDisplay, type TvLayout } from "../lib/courseDisplay";
import { courseMapIdent, idMapKey } from "../lib/courseMapIdentity";
import OrgTournaments from "../components/tournament/OrgTournaments"; // WS-T5 — the club's tournaments for staff
import { ClubLeagues, ClubCups, CompSwitch, ScopeNote, useClubComps, compCounts, type CompSection } from "../components/facility/ClubCompetitions"; // COURSE-COMP
import { privateToursAvailable, clearCourseMgmtOrigin } from "../lib/facilityComp"; // COURSE-COMP
import PaceReports from "../components/PaceReports";
import { ProvTag, ProvLegend } from "../components/PaceProv";
import { useCmDeepLink, CmOutingBuilder, CmIntelSummary } from "../components/intelnav/CmDashboards"; // [INTEL-NAV] facility dashboards

// Deep link for an outing detail page: #/org/outing/<orgId>/<code> — identifies both org and outing,
// so a refresh or a shared link reopens exactly this outing (re-authorized server-side on every load).
function parseDetailHash(): { orgId: string; code: string } | null {
  const m = location.hash.match(/^#\/org\/outing\/([A-Za-z0-9_-]+)\/([A-Za-z0-9]+)/);
  return m ? { orgId: m[1], code: m[2].toUpperCase() } : null;
}
import type { Green, GroupDot } from "../components/CourseMap";
import { EventRow } from "../components/desk8/EventRow"; // [DESK8] one event row for every CM list
import { plural } from "../lib/spectStatus"; // [DESK8] pluralization
import ClaimCourse, { myClaims, CLAIM_STATUS, type MyClaim } from "../components/ClaimCourse"; // GAP-4i
import GsLoading from "../components/GsLoading"; // LOAD9 — the shared branded loader
const CourseMapGL = lazy(() => import("../components/CourseMapGL"));

const DOT_COLORS = ["#2563eb", "#dc2626", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#4d7c0f", "#b45309"];
const FRESH_MS = 45000;   // a fix older than this reads as stale (derived client-side from the timestamp)
const DROP_MS = 120000;   // after this long with no successful poll, sensitive precise state is cleared
const ROLES: OrgRole[] = ["admin", "manager", "proshop", "viewer"];
const roleLabel: Record<OrgRole, string> = { owner: "Owner", admin: "Administrator", manager: "Event manager", proshop: "Pro-shop", viewer: "Viewer" };

// COURSE-COMP — Tournaments, Leagues and Ryder Cup are dedicated sections (club-run competitions on the shared engines).
type Section = "overview" | "outings" | "tournaments" | "leagues" | "cups" | "live" | "clubhouse" | "reports" | "staff" | "settings";
const COMP_SECTIONS: Section[] = ["tournaments", "leagues", "cups"];
const NAV: { id: Section; label: string; icon: any; planned?: boolean; admin?: boolean; group?: string }[] = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "outings", label: "Outings", icon: Flag, group: "Events" },
  { id: "tournaments", label: "Tournaments", icon: Medal },
  { id: "leagues", label: "Leagues", icon: Trophy },
  { id: "cups", label: "Ryder Cup", icon: Swords },
  { id: "live", label: "Live Course", icon: Activity, group: "On the course" },
  { id: "clubhouse", label: "Clubhouse", icon: Building2 },
  { id: "reports", label: "Reports", icon: BarChart3 },
  { id: "staff", label: "Staff", icon: Users, admin: true, group: "Club" },
  { id: "settings", label: "Settings", icon: SettingsIcon, admin: true },
];
const titleOf: Record<Section, [string, string]> = {
  overview: ["Overview", "Your club at a glance"],
  outings: ["Outings", "Live-scored club events"],
  tournaments: ["Tournaments", "Club tournaments: entries, groups, live boards, official results"],
  leagues: ["Leagues", "Club leagues: seasons, weekly events and standings"],
  cups: ["Ryder Cup", "Club team match play: teams, sessions, pairings and the Cup score"],
  live: ["Live Course", "Live GPS, groups & pace across the course"],
  clubhouse: ["Clubhouse", "Pace-of-play board for the clubhouse TV"],
  reports: ["Reports", "Pace of play history, bottlenecks and ranger impact"],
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
// from the server (position.fresh / ageMs); nothing here is fabricated. P5: pace, spacing and bottlenecks
// come from the shared pure module (src/lib/pace.ts) — computed once across every event on the board so
// groups from two outings on the same course are spaced against each other.
function buildBoard(rounds: any[], holePos: Record<number, { tee: number[]; green: number[] }>, paceSettings: PaceSettings, nowT: number, tvMap: Record<string, number> = {}, seen: Record<string, { hole: number; at: number }> = {}) {
  const dots: GroupDot[] = [];
  let colorI = 0;
  const raw: any[] = [];
  const paceIn: PaceGroupIn[] = [];
  const events: { code: string; name: string; src: string }[] = [];
  rounds.forEach((rnd: any) => {
    const st = rnd.state || {};
    const posById: Record<string, any> = rnd.positions || {};
    // F2 — a round shared with the club (everyday / league / Cup) arrives as a pace-only view: no names,
    // scores or coordinates, so no standings are computed for it.
    const fmt = (["net", "gross", "stableford", "chicago"].find((f: string) => st?.formats?.[f]) || "net") as string;
    const useNet = st?.handicapMode !== "gross" && fmt === "net";
    const byId: Record<string, any> = rnd.paceOnly ? {} : Object.fromEntries(computeStandings(st, fmt).map((s: any) => [s.id, s]));
    const src = normSource(rnd.src);
    if (!events.some((e) => e.code === rnd.code && e.name === (rnd.name || st?.courseName || rnd.code))) events.push({ code: rnd.code, name: rnd.name || st?.courseName || rnd.code, src });
    // F2 — the SAME group adapter the public TV and reports use (thru, members, latest fix), so every surface
    // agrees on a group's progress.
    const rows: any[] = fieldGroupRows(rnd).map((r) => {
      const mem = r.members;
      // latest fix across the group that carries coordinates and a usable time (a fix without a time is
      // never fresh and never "latest")
      let fix: any = null;
      for (const p of mem) { const f = posById[p.id]; if (f && isFinite(f.lat) && isFinite(f.lng) && fixAgeMs(f, nowT) != null && (!fix || Number(f.ts) > Number(fix.ts))) fix = f; }
      // Freshness derived from the server timestamp client-side, so a marker ages (and greys out) even
      // when polling stalls — never shown as "live" past the window.
      const live = !!fix && isFreshFix(fix, nowT, FRESH_MS);
      // F-B — the raw fix goes to the shared adapter, which validates time, accuracy and layout before it
      // may stand as the group's current hole (a stale or vague fix never does).
      const gps = fix ? { hole: Number(fix.hole) || 0, ts: Number(fix.ts) || 0, acc: fix.acc ?? null } : r.gps;
      const sharingCount = mem.filter((p: any) => isFreshFix(posById[p.id], nowT, FRESH_MS)).length;
      const roster = rnd.paceOnly ? [] : mem.map((p: any) => {
        const s = byId[p.id]; const f = posById[p.id];
        const share = isFreshFix(f, nowT, FRESH_MS) ? "sharing" : f ? "stale" : "off";
        return { name: p.name, share, score: s && s.thru ? `${s.gross || "–"} (${fmtToPar(useNet ? s.toParNet : s.toParGross)})` : `${p.hcp ?? 0} hcp` };
      });
      return { key: r.key, groupId: r.groupId, label: r.label, thru: r.thru, gps, seen: seen[r.key] ? { hole: Number(seen[r.key].hole), at: Number(seen[r.key].at) } : null, done: r.done, holes: r.holes, fix, live, sharingCount, total: mem.length, roster,
        eventCode: rnd.code, eventName: r.eventName, src, srcLabel: SOURCE_LABEL[src], paceOnly: !!rnd.paceOnly };
    });
    paceIn.push(...roundPaceInputs(rnd, rows, paceSettings, nowT));
    raw.push(...rows);
  });
  const pace = computePace(paceIn, nowT, paceSettings);
  const paceByKey = new Map(pace.groups.map((p) => [p.key, p]));
  const groups = raw.map((r) => {
    const pg = paceByKey.get(r.key)!;
    // The hole being played: validated app hole, else the next hole on this group's route (shotgun-aware).
    const curHole = r.done ? 0 : (pg?.curHole || 0);
    let pos: { lat: number; lng: number } | null = null;
    let estimated = false;
    if (r.fix) { pos = { lat: r.fix.lat, lng: r.fix.lng }; estimated = !r.live; }
    else if (curHole > 0 && holePos[curHole]?.tee && !r.paceOnly) { pos = { lat: holePos[curHole].tee[0], lng: holePos[curHole].tee[1] }; estimated = true; }
    const color = DOT_COLORS[colorI % DOT_COLORS.length];
    if (pos && !r.done) { dots.push({ key: r.key, label: r.groupId === "—" ? "•" : r.groupId.slice(0, 3), lat: pos.lat, lng: pos.lng, hole: curHole || undefined, color, fresh: r.live, estimated }); colorI++; }
    // F2 — provenance wording: a fresh fix is a measured GPS observation; an old one is stale; a marker on a
    // tee is an estimate from holes scored. Shared rounds never carry coordinates.
    const source = r.live ? "Measured GPS fix" : pg?.posSource === "observed" ? `Staff sighting on hole ${pg.curHole}` : r.fix ? "Stale (last GPS fix)" : r.paceOnly ? "Score submissions only (shared round)" : (pos ? "Estimated from holes scored" : "No location");
    return {
      ...r, color: pos && !r.done ? color : null, curHole, estimated, source,
      ageMs: r.fix ? fixAgeMs(r.fix, nowT) : null, acc: r.fix && isFinite(r.fix.acc) ? r.fix.acc : null,
      lat: pos?.lat, lng: pos?.lng, pace: pg,
    };
  });
  // F-D — tracking numbers come from the server registry (stable while the group is active).
  groups.forEach((g: any) => { g.tvNo = tvMap[g.key] ?? null; });
  return { dots, groups, events, bottlenecks: pace.bottlenecks, paceGroups: pace.groups };
}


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
      <p className="cm-help" style={{ marginTop: 0 }}>Rounds played on the test course. They are kept apart from real golf: not in History, Stats, handicap estimates or any course's live board.</p>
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
  // T6 / COURSE-COMP — back from a tournament, league or Ryder Cup lands on the section the organizer left.
  const [section, setSection] = useState<Section>(() => { try { const r = sessionStorage.getItem("gs:cm:return"); if (r && ["outings", "tournaments", "leagues", "cups"].includes(r)) { sessionStorage.removeItem("gs:cm:return"); return r as Section; } } catch { /* */ } return "overview"; });
  const [compsTick] = useState(0);
  const [toursOpen, setToursOpen] = useState(false); // COURSE-COMP — tournaments open beyond the test club (GA)
  useEffect(() => { clearCourseMgmtOrigin(); privateToursAvailable().then(setToursOpen); }, []);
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
  const [view, setView] = useState<OrgView | null>(null);
  const [msg, setMsg] = useState("");
  // P13 (workstream D) — simulated course activity controls (test club only)
  const [simGroups, setSimGroups] = useState(4);
  const [simSpeed, setSimSpeed] = useState(10);
  const [simBusy, setSimBusy] = useState(false);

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
  const [paceCfg, setPaceCfg] = useState<PaceSettings>(DEFAULT_PACE);           // P5 — org pace targets
  const [ranger, setRanger] = useState<Record<string, RangerMark>>({});         // P5 — ranger contact marks
  const [rangerBusy, setRangerBusy] = useState("");
  const [seenMap, setSeenMap] = useState<Record<string, { hole: number; at: number; by?: string }>>({}); // WS-F — staff sightings
  const [seenPick, setSeenPick] = useState<Record<string, number>>({});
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
  const [lcTab, setLcTab] = useState<"map" | "pace" | "ranger" | "lb">("map");
  const [fEvent, setFEvent] = useState("all");
  const [fGroup, setFGroup] = useState("all");
  const [fShare, setFShare] = useState("all");
  const [sel, setSel] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ lat: number; lng: number; key?: string } | null>(null);
  const [fs, setFs] = useState(false);
  const fsRef = useRef<HTMLDivElement>(null); // MODAL9 — full-screen map: visible X, Escape and Back exit full screen
  useOverlay({ open: fs, onClose: () => setFs(false), panel: fsRef, lockScroll: false, trapFocus: false });
  const [selCourse, setSelCourse] = useState<string>(""); // selected physical course (when events span several)
  const [markerMode, setMarkerMode] = useState<"group" | "individual">("group");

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
  const backToOutings = () => { location.hash = "#/org"; setDetail(null); setSection("outings"); };
  // Event-specific Live Course: pre-select this outing's event + physical course, then show Live Course.
  const openOutingLive = (code: string, courseKey?: string | null) => {
    let ck = courseKey || null;
    if (!ck) { const rnd: any = resolveFacilities(rounds).find((r: any) => r.code === code); if (rnd?.facility) ck = rnd.facility; }
    if (ck) setSelCourse(ck);
    setFEvent(code); setSel(null); setFocus(null); setDetail(null); setSection("live");
    if (parseDetailHash()) location.hash = "#/org";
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
    setRounds([]); setGreens([]); setHolesGeo([]); setHolePos({}); setCourse(null); setRanger({}); setSeenMap({}); setIntel(null); // [INTEL-NAV]
    setSel(null); setFocus(null); greensFor.current = ""; lastOkRef.current = 0;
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
    setView(v); if (v) { setBrandName(v.org.branding?.displayName || ""); setPaceForm(normPaceSettings(v.pace)); setPaceCfg(normPaceSettings(v.pace)); setPaceOpen(!!v.paceOpen); setPaceLinks(v.paceLinks || []); }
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
  const fetchGreens = async (lat: number, lng: number, forOrg: string, cid?: string | null) => {
    const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    try {
      // DISPLAY-B: by the round's catalog identity when it has one (the same shared map its golfers are served)
      const r = await fetch(`/api/holemap?lat=${lat}&lng=${lng}${cid ? `&cid=${encodeURIComponent(cid)}` : ""}`, cid ? { headers: authHeaders() } : undefined); const d: any = await r.json();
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
  // P1 — load geometry for the SELECTED physical course only (never the first round's), re-running when
  // the course set or selection changes; late responses are discarded by fetchGreens.
  useEffect(() => {
    const cs = Array.from(new Map(resolveFacilities(rounds).filter((r: any) => r.state && isFinite(r.state.lat) && isFinite(r.state.lng)).map((r: any) => [r.facility as string, { lat: r.state.lat, lng: r.state.lng, cid: validCourseId(r.state.courseId) && !r.state.courseLayout && !(Array.isArray(r.state.nines) && r.state.nines.length) ? r.state.courseId as string : null }])).entries());
    const eff = cs.find(([k]) => k === selCourse) || cs[0];
    if (!eff) { if (greensFor.current) { setCourse(null); setGreens([]); setHolePos({}); setHolesGeo([]); greensFor.current = ""; } return; }
    const [, c] = eff; const key = `${c.lat.toFixed(4)},${c.lng.toFixed(4)}`;
    setCourse({ lat: c.lat, lng: c.lng });
    if (greensFor.current !== key) { greensFor.current = key; fetchGreens(c.lat, c.lng, orgRef.current, c.cid); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selCourse, rounds]);

  const courseDisp = useCourseDisplay(orgId, undefined, !!orgId && !!acct, tvCourse);
  // GAP3 — Live Course draws the SAME permanent course drawing with rounds present: the course of the rounds being
  // viewed (its catalog identity, composed nines included), or the club's display course when nobody is out.
  const liveKey = useMemo(() => {
    const fr = resolveFacilities(rounds).filter((r: any) => r.state && isFinite(r.state.lat) && isFinite(r.state.lng));
    const first = fr.find((r: any) => r.facility === selCourse) || fr[0];
    const fac = first ? first.facility : null;
    for (const r of fr as any[]) { if (r.facility !== fac) continue; const id = courseMapIdent({ courseId: r.state.courseId, layout: r.state.courseLayout, nines: r.state.nines }); if (id) return idMapKey(id).slice(4); }
    return null;
  }, [rounds, selCourse]);
  const liveOwn = useCourseDisplay(orgId, undefined, !!orgId && !!acct && !!liveKey, liveKey);
  const liveDisp = liveKey ? liveOwn : courseDisp;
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
  // P1 — physical courses present on the board; everything below is scoped to the selected one so a
  // group is never estimated or drawn using another course's geometry.
  // F2 — physical courses come from the server's stable facility key (coordinates within 800 m or the same
  // course name share one), so a Cup snapshot or a shared round on the same course lands with the outings.
  const facRounds = resolveFacilities(rounds);
  const courses = Array.from(new Map(facRounds.filter((r: any) => r.state && isFinite(r.state.lat) && isFinite(r.state.lng)).map((r: any) => [r.facility, { key: r.facility as string, name: r.state.courseName || r.name || "Course", lat: r.state.lat, lng: r.state.lng }])).values());
  // PREMIUM — with several courses on the board the one opened first is the one with golfers on it (it used to be whichever
  // event the server listed first, so twelve groups could be out while the map said "no groups out").
  const busy = (k: string) => facRounds.filter((r: any) => r.facility === k).reduce((n: number, r: any) => n + (Array.isArray(r.state?.players) ? r.state.players.length : 0), 0);
  const effCourseKey = (courses.find((c) => c.key === selCourse) || [...courses].sort((a, b) => busy(b.key) - busy(a.key))[0])?.key || "";
  const courseRounds = effCourseKey ? facRounds.filter((r: any) => r.facility === effCourseKey) : facRounds;
  const nowB = Date.now();
  const board = buildBoard(courseRounds, holePos, paceCfg, nowB, tvMap, seenMap);
  // P5 — ranger list + bottlenecks (selected physical course).
  const canBoard = role === "owner" || role === "admin" || role === "manager" || role === "proshop";
  const attention = needsAttention(board.paceGroups, ranger, nowB);
  const gByKey = new Map(board.groups.map((g: any) => [g.key, g]));
  const behindN = board.paceGroups.filter((p) => p.status === "behind" || p.status === "wellbehind").length;
  const unknownN = board.paceGroups.filter((p) => p.status === "unknown").length;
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
      if (f && isFinite(f.lat) && isFinite(f.lng) && isFreshFix(f, nowI, FRESH_MS)) indivDots.push({ key: rnd.code + ":" + p.id, label: (p.name || "?").slice(0, 1).toUpperCase(), lat: f.lat, lng: f.lng, hole: f.hole, color: DOT_COLORS[ci++ % DOT_COLORS.length], fresh: true, estimated: false });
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
  const doTransferStart = async (id: string) => { if (!orgId) return; await transferInitiate(orgId, id); setMsg("Transfer offered — it applies once they accept and you confirm."); };
  const doTransferApply = async () => { if (!orgId) return; const r = await transferApply(orgId); setMsg(r.ok ? "Ownership transferred." : (r.error || "They haven't accepted yet.")); openOrg(orgId); };
  // P12 §4 — the sandbox club's own synthetic course: what it is, and an owner-only audited reset.
  const doResetCourse = async () => {
    const reason = await askText("Why are you resetting the test course? Its scorecard and hole map return to the original test layout. Rounds and events are not touched.", { title: "Reset the test course", required: true, confirmLabel: "Reset test course", danger: true });
    if (!reason || !reason.trim()) return;
    const r = await resetTestCourse(reason.trim()); setMsg(r.ok ? "Test course reset to its original layout." : (r.error === "reason-required" ? "A reason is needed." : r.error || "Only a platform owner can reset the test course."));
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
    setMsg(r.ok ? (start ? `Simulation started: ${simGroups} simulated groups. See Live and Clubhouse.` : "Simulation stopped.") : r.error === "forbidden" ? "Only staff who run the board can start or stop the simulation." : "The simulation could not be changed. Try again.");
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
        <p className="cm-help" style={{ marginTop: 0 }}>Puts made-up groups on this test club's Live board, clubhouse display and pace report so they can be tried without golfers on a course. Every group is labelled "Simulated". Nothing is saved as a round, and no real course, golfer or statistic is affected.</p>
        <div className="cm-dl" data-testid="cm-sim-status"><span className="k">Status</span><span className="v">{on ? `Running · ${sim!.groups} simulated groups · ${speedLabel(sim!.speed)} · started ${whenTest(sim!.startedAt)} by ${whoTest(sim!.by)}` : sim && sim.stoppedAt ? `Off · last stopped ${whenTest(sim.stoppedAt)} by ${whoTest(sim.stoppedBy || "")}` : "Off"}</span></div>
        {canBoard && !on && <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginTop: 10 }}>
          <label className="cm-help" style={{ display: "grid", gap: 4 }}>Groups
            <select data-testid="cm-sim-groups" value={simGroups} onChange={(e) => setSimGroups(Number(e.target.value))} style={{ minHeight: 44, minWidth: 84 }}>{[2, 4, 6, 8, 12].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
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
        {!log.length ? <p className="cm-help" style={{ marginTop: 0 }}>Nothing yet. Resets and simulation starts and stops are recorded here.</p> : log.slice(0, 12).map((e, i) => (
          <div className="cm-roster" key={`${e.at}-${i}`} data-testid="cm-testlog-row"><div style={{ flex: 1, minWidth: 0 }}>
            <div className="nm" style={{ whiteSpace: "normal" }}>{what(e)}</div>
            <div className="sub">{whenTest(e.at)} · by {whoTest(e.by)}</div></div></div>
        ))}
      </div>
    );
  };
  const doRecovery = async () => { const r = await generateRecoveryCodes(); if (r.ok && r.codes) setRecovery(r.codes); else setMsg(r.error || "Set a username + password in your profile first."); };
  const doSignout = async () => { const r = await rotateSecret(); setMsg(r.ok ? "Signed out of all other devices." : (r.error || "Couldn't sign out other devices.")); };

  // P5 — ranger "contacted" (runBoard, server-enforced). Optimistic only after the server confirms.
  const doRanger = async (eventCode: string, groupId: string, action: "contacted" | "clear") => {
    if (!orgId) return; const k = `${eventCode}:${groupId}`; setRangerBusy(k);
    const r = await markRanger(orgId, eventCode, groupId, action);
    setRangerBusy("");
    if (r.ok) setRanger((m) => { const n = { ...m }; if (r.mark) n[k] = r.mark; else delete n[k]; return n; });
    else setMsg(r.status === 403 ? "Your role can view the course but not record ranger contacts." : (r.error || "Couldn't save that."));
  };
  const doPaceSave = async () => {
    if (!orgId || !paceForm) return;
    const r: any = await savePaceSettings(orgId, { ...paceForm, acceptShared: paceOpen });
    if (r.ok && r.pace) { setPaceCfg(normPaceSettings(r.pace)); setPaceForm(normPaceSettings(r.pace)); setPaceOpen(!!r.paceOpen); setMsg("Pace targets saved."); }
    else setMsg(r.error === "forbidden" ? "Only owners, admins and event managers can change pace targets." : (r.error || "Couldn't save pace targets."));
  };
  const doUnlink = async (code: string) => {
    if (!orgId) return;
    const r = await removePaceLink(orgId, code);
    if (r.ok) { setPaceLinks(r.paceLinks || []); poll(); } else setMsg(r.status === 403 ? "Only pro-shop staff and above can remove shared rounds." : (r.error || "Couldn't remove that round."));
  };
  // WS-F — record a physical sighting (staff saw this group on a hole): the "observed" source on the board.
  const doSeen = async (eventCode: string, groupId: string, hole: number) => {
    if (!orgId || !hole) return; const k = `${eventCode}:${groupId}`; setRangerBusy(k);
    const r = await markRanger(orgId, eventCode, groupId, "seen", hole);
    setRangerBusy("");
    if (r.ok && r.seen) setSeenMap((m) => ({ ...m, [k]: r.seen! }));
    else setMsg(r.status === 403 ? "Your role can view the course but not record sightings." : (r.error || "Couldn't save that."));
  };
  const markAge = (m?: RangerMark | null) => m ? fmtAge(Date.now() - m.at) : "";
  const byWho = (m?: RangerMark | null) => !m ? "" : m.by === acct.id ? "you" : (view?.members?.[m.by] ? roleLabel[view.members[m.by]].toLowerCase() : "staff");

  const go = (s: Section) => { setSection(s); setDrawer(false); setMsg(""); if (COMP_SECTIONS.includes(s)) { try { sessionStorage.setItem("gs:cm:comp", s); } catch { /* */ } } closeBuilder(); }; // [INTEL-NAV] closeBuilder
  const lastComp: Section = (() => { try { const v = sessionStorage.getItem("gs:cm:comp"); return v && COMP_SECTIONS.includes(v as Section) ? v as Section : "tournaments"; } catch { return "tournaments"; } })();
  // COURSE-COMP — counts for the competition switch, the nav and the overview.
  const counts = compCounts(comps.list, (view?.events || []).filter((e) => e.type === "tournament").length);
  const compTotal = (counts.tournaments || 0) + (counts.leagues || 0) + (counts.cups || 0);
  const [t, sub] = detail ? ["Outing", "Event detail & management"] : builder ? ["New outing", "A live-scored event owned by this club"] : titleOf[section]; // [INTEL-NAV]

  // The sandbox tools of the test club. Administrators find them in Settings; test-club staff below administrator
  // have no Settings entry, so the same block is on their Overview (their own test rounds and the shared test
  // activity; the simulation and its log for staff who run the board; the reset for managers).
  const SandboxBlock = () => (
    <div className="cm-sec" data-testid="cm-sandbox"><div className="sh">Sandbox</div>
        <div className="cm-panel" data-testid="cm-testcourse" style={{ marginBottom: 12 }}>
          <h3>Test course</h3>
          <p className="cm-help" style={{ marginTop: 0 }}><strong>GS2 Test Golf Club</strong> · 18 holes · par 72 · Blue, White and Red tees. A made-up course with a full hole map, so every format, the hole view and distances can be tried without being at a course. Staff of this club find it by searching "GS2 Test" when choosing a course; other golfers never see it. Rounds played on it are test rounds and never count in anyone's stats or handicap estimate.</p>
          {role === "owner" && <button className="cm-btn ghost sm" style={{ marginTop: 10 }} onClick={doResetCourse}>Reset test course</button>}
        </div>
        {canBoard && SimPanel()}
        <TestActivity key={sbxTick} />
        {canEvents && <div className="cm-panel" data-testid="cm-testreset" style={{ marginBottom: 12, borderColor: "rgba(216,63,47,.3)" }}>
          <h3>Reset test activity</h3>
          <p className="cm-help" style={{ marginTop: 0 }}>Removes this test club's events (outings, tournaments, leagues and Ryder Cups), clears the test activity list and stops the simulation. Only test data is removed. Each reset is recorded below with who did it, when, and what was removed.</p>
          <button className="cm-btn ghost sm" data-testid="cm-testreset-btn" style={{ marginTop: 10, minHeight: 44, color: "var(--over)", borderColor: "rgba(216,63,47,.35)" }} onClick={doReset}>Reset test activity</button>
        </div>}
        {canBoard && TestLog()}
      </div>
  );
  // ---------- section renderers ----------
  const Empty = ({ icon: Ic, title, sub2 }: any) => (
    <div className="cm-empty"><div className="eic"><Ic size={22} /></div><p>{title}</p><p className="s">{sub2}</p></div>
  );

  const noOrg = !orgId;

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
            <p className="cm-help" style={{ marginTop: 0, marginBottom: 9 }}>Ask GS2 to confirm you speak for a course. A person reviews every claim; sending one does not change your access.</p>
            {claims.length > 0 && <ul className="clm-mine" data-testid="cm-claim-list">{claims.map((c) => <li key={c.id} data-status={c.status}><b>{c.course}</b><span>{CLAIM_STATUS[c.status] || c.status}</span></li>)}</ul>}
            <button className="cm-btn ghost sm" data-testid="cm-claim-open" onClick={() => setClaimOpen(true)}>Claim this course</button></div>
          {/* Offered to the platform owner only: everyone else was shown a button whose only answer was a refusal. */}
          {platformOwner && <div className="cm-panel" data-testid="cm-open-testclub-first"><h3>Platform owner</h3>
            <p className="cm-help" style={{ marginTop: 0, marginBottom: 9 }}>Open the permanent GS2 Test Golf Club: a sandbox that uses the real system but never live data.</p>
            <button className="cm-btn ghost sm" onClick={doTestClub}>Set up / open the test club</button></div>}
        </>
      ) : (
        <>
          <div className="cm-hero">
            <div className="crest"><Flag size={24} /></div>
            <div><h2>{view?.org.name || "Your club"}</h2>
              <div className="cm-tags"><span className="cm-tag role">{role ? roleLabel[role] : ""}</span>{isTest && <span className="cm-tag env">Sandbox (test)</span>}</div></div>
            {/* [INTEL-NAV] PREMIUM_AUDIT redundancy #2: "Invite staff" / "View Live Course" header buttons removed; the action cards below are the one place */}
          </div>
          <div className="cm-qa">
            {canEvents && <button className="cm-qacard feature" onClick={() => go("outings")}><div className="ic"><Plus size={20} /></div><div className="t" style={{ color: "#fff" }}>Create an outing</div><div className="d">Set up a live-scored event.</div></button>}
            {canEvents && <button className="cm-qacard" onClick={() => go("tournaments")}><div className="ic"><Medal size={19} /></div><div className="t">Run a competition</div><div className="d">Tournaments, leagues &amp; Ryder Cups.</div></button>}{/* COURSE-COMP */}
            <button className="cm-qacard accent" onClick={() => go("live")}><div className="ic"><MapPin size={19} /></div><div className="t">View Live Course</div><div className="d">Golfers' live GPS, groups &amp; pace.</div></button>
            {canStaff && <button className="cm-qacard" onClick={() => go("staff")}><div className="ic"><Users size={19} /></div><div className="t">Invite staff</div><div className="d">Add pro-shop &amp; managers.</div></button>}
          </div>
          <div className="cm-stats">
            {/* [DESK8] every Overview summary opens its detail view (Live Course, Outings, Competitions) */}
            <button className="cm-stat d8-stat" onClick={() => go("live")}><div className="lab">Groups out</div><div className="num">{intel?.counts ? intel.counts.groups : groupsOut}</div><div className="h">{intel?.counts ? "On the course now · every format, counted once" : "On the course now"}</div></button>{/* [INTEL-NAV] same number as Live Course */}
            <button className="cm-stat d8-stat" onClick={() => go("live")}><div className="lab">Live on GPS</div><div className="num">{liveOnGps}</div><div className="h">{sharingGroups} of {plural(board.groups.length || 0, "group")} sharing</div></button>
            <button className="cm-stat d8-stat" onClick={() => go("outings")}><div className="lab">Outings</div><div className="num">{(view?.events || []).filter((e) => e.type === "outing").length}</div><div className="h">In this club</div></button>{/* [INTEL-NAV] outings only: competitions are counted in their own stat, never twice */}
            <button className="cm-stat cc-stat" onClick={() => go("tournaments")}><div className="lab">Competitions</div><div className="num">{compTotal}</div><div className="h">{compTotal ? [plural(counts.tournaments || 0, "tournament"), plural(counts.leagues || 0, "league"), plural(counts.cups || 0, "Cup")].join(" · ") : "Tournaments, leagues, Ryder Cups"}{/* [DESK8] "1 tournament", not "1 tournaments" */}</div></button>{/* COURSE-COMP */}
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
          {isTest && !canStaff && SandboxBlock()}
          {/* A platform owner who already belongs to a club had no way to reach the test club for the first time. */}
          {platformOwner && !myOrgs.some((o) => o.orgId === "gss-test-club") && <div className="cm-panel" data-testid="cm-open-testclub" style={{ marginTop: 14 }}><h3>Platform owner</h3>
            <p className="cm-help" style={{ marginTop: 0, marginBottom: 9 }}>Open the permanent GS2 Test Golf Club: a sandbox that uses the real system but never live data. It is added to your clubs.</p>
            <button className="cm-btn ghost sm" onClick={doTestClub}>Set up / open the test club</button></div>}
        </>
      )}
    </>
  );

  const Outings = () => (
    <>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 14 }}>
        <div className="cm-help" style={{ marginTop: 0 }}>Events owned by this club</div>
        {canEvents && <a className="cm-btn primary sm" href="#/org/new-outing" style={{ marginLeft: "auto", textDecoration: "none" }}><Plus size={15} /> Create outing</a>}{/* [INTEL-NAV] builder inside Course Management */}
      </div>
      <div className="cm-panel"><h3>Outings</h3>
        {(view?.events || []).filter((e) => e.type === "outing").length === 0
          ? <Empty icon={Flag} title="No outings yet." sub2="Create one to generate a live scorecard and a public leaderboard your golfers can follow." />
          : (view?.events || []).filter((e) => e.type === "outing").map((e) => {
            const b = board.groups.filter((g) => g.eventCode === e.code);
            const liveN = b.filter((g) => g.live && !g.done).length;
            // [DESK8] the shared event row (same component as tournaments, leagues and Cups); Live Course is a separate button
            return <EventRow key={e.code} rowClass="od-row" icon={<Flag size={15} />} name={e.name || e.code} onOpen={() => openOutingDetail(e.code)}
              line={`Code ${e.code}${e.env === "test" ? " · test" : ""}`} chip={liveN ? { t: `${liveN} live`, k: "live" } : null}
              secondary={{ label: "Live Course", onClick: () => openOutingLive(e.code) }} />;
          })}
      </div>
    </>
  );

  const gpsNoteText = (n: string) => ({ stale: "Not used: last fix is too old", inaccurate: "Not used: fix accuracy worse than 50 m", "behind-scores": "Not used: behind the scorecard (looking back)", "far-ahead": "Not used: too far ahead of the scorecard", "not-in-layout": "Not used: hole not in this layout", "not-on-route": "Not used: hole not on this group's route", future: "Not used: fix time is in the future", "no-time": "Not used: fix has no time", "no-hole": "No hole reported" } as Record<string, string>)[n] || "Not used";
  const PaceChip = ({ p }: { p: any }) => !p ? null : <span className={`pz-chip pz-${p.status}`} title={p.basis === "estimated" ? "Estimated (no score submission time behind this figure)" : p.basis === "measured" ? "From score submission times" : undefined}>{p.basis === "estimated" && /min (behind|ahead)/.test(paceLabel(p)) ? "~" : ""}{paceLabel(p)}</span>;
  // F-A/B — say where a verdict came from, so staff know how much to trust it.
  // F2 — provenance: score submission times vs estimates; app-reported hole vs estimated position.
  // WS-F — provenance as short tags (tooltip + legend carry the full meaning): pace figure, hole shown, clock.
  const Basis = ({ p }: { p: any }) => !p || p.status === "unknown" || p.status === "notstarted" ? null : (
    <span className="pv-basis">
      <ProvTag lead="Pace " p={p.prov?.pace || (p.basis === "measured" ? "score-time" : "est-position")} />
      <ProvTag lead="Hole " p={p.prov?.position || "est-position"} />
      <ProvTag lead="Clock " p={p.prov?.start || "scheduled"} />
      {p.anchor === "actual" && p.startDelayMin != null ? <span className="pv-note">teed off {Math.round(p.startDelayMin)} min late</span> : null}
      {p.anchor === "first-hole" ? <span className="pv-note">no tee time</span> : null}
    </span>
  );
  const gapText = (p: any) => !p?.ahead ? "—" : p.ahead.holes === 0 ? `same hole as ${p.ahead.label}` : `${p.ahead.holes} hole${p.ahead.holes === 1 ? "" : "s"} · ~${Math.round(p.ahead.minutes)} min`;
  const Bottlenecks = () => board.bottlenecks.length === 0 ? null : (
    <div className="pz-alerts">
      {board.bottlenecks.map((b) => {
        // F-C — the wording carries the confidence: confirmed (measured), likely (estimated), or congestion
        // with no cause. Groups queued behind the front group are named as held up, never as the cause.
        const nm = (k: string) => { const g: any = gByKey.get(k); return g ? g.label + (board.events.length > 1 ? ` (${g.eventName})` : "") : "a group"; };
        const title = b.confidence === "confirmed" ? "Bottleneck (confirmed)" : b.causeKey ? "Bottleneck (likely cause)" : "Congestion";
        return (
          <div className={"pz-alert pz-conf-" + b.confidence} role="status" key={b.courseKey + b.pid} data-hole={b.hole} data-confidence={b.confidence}>
            <AlertTriangle size={18} className="pz-alert-ic" aria-hidden="true" />
            <div className="pz-alert-body">
              <div className="pz-alert-t">{title} at hole {b.hole}</div>
              <div className="pz-alert-s">{bottleneckText(b, nm)}</div>
            </div>
            {lcTab !== "ranger" && <button className="cm-btn ghost sm" onClick={() => setLcTab("ranger")}>Ranger list</button>}
          </div>
        );
      })}
    </div>
  );
  const Ranger = () => (
    <div className="cm-panel pz-ranger">
      <h3><Flag size={15} /> Needs attention <span className="pz-count">{attention.length}</span></h3>
      {attention.length === 0
        ? <Empty icon={Check} title={board.paceGroups.some((p) => p.curHole > 0) ? "Every group on the course is on pace." : "No groups on the course right now."} sub2="Groups that fall behind pace or hold up others appear here, worst first." />
        : attention.map(({ g: p, mark, recent, blocked }) => {
          const g: any = gByKey.get(p.key); const k = `${p.eventCode}:${p.groupId}`;
          return (
            <div className={"pz-row" + (recent ? " done" : "")} key={p.key} data-key={k}>
              <span className="pz-dot" style={{ background: g?.color || "var(--mut)" }} aria-hidden="true" />
              <div className="pz-main">
                <div className="nm">{p.label}{board.events.length > 1 ? ` · ${g?.eventName || p.eventCode}` : ""} <PaceChip p={p} /></div>
                <div className="sub">Hole {p.curHole}{p.isCause ? ` · ${p.causeConfidence === "confirmed" ? "confirmed" : "likely"} cause, holding up ${p.waitingBehind} group${p.waitingBehind === 1 ? "" : "s"}` : ""} · gap ahead {gapText(p)}{p.finishAt ? ` · finish ~${new Date(p.finishAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}</div>
                {blocked && <div className="sub pz-blocked">Held up by {(gByKey.get(p.blockedByKey!) as any)?.label || "the group ahead"}; not the cause. Speak to the front of the queue first.</div>}
                <div className="sub pz-basis"><Basis p={p} /></div>
                {mark && <div className="sub pz-mark">Contacted {markAge(mark)} by {byWho(mark)}</div>}
                {seenMap[k] && <div className="sub pz-mark">Seen on hole {seenMap[k].hole} {markAge(seenMap[k] as any)}</div>}
              </div>
              {canBoard && <div className="pz-acts">
                {recent
                  ? <button className="cm-btn ghost sm" disabled={rangerBusy === k} onClick={() => doRanger(p.eventCode, p.groupId, "clear")}>Undo</button>
                  : <button className="cm-btn primary sm" disabled={rangerBusy === k} onClick={() => doRanger(p.eventCode, p.groupId, "contacted")}>Mark contacted</button>}
                <span className="pz-seen">
                  <select className="cm-input sm" aria-label={`Hole where ${p.label} was seen`} value={seenPick[k] || p.curHole || ""} onChange={(e) => setSeenPick((m) => ({ ...m, [k]: Number(e.target.value) }))}>
                    {(p.nums && p.nums.length ? p.nums : Array.from({ length: p.pars?.length || 18 }, (_: any, i: number) => i + 1)).map((n: number) => <option key={n} value={n}>{n}</option>)}
                  </select>
                  <button className="cm-btn ghost sm" disabled={rangerBusy === k} onClick={() => doSeen(p.eventCode, p.groupId, seenPick[k] || p.curHole)}>Seen here</button>
                </span>
              </div>}
            </div>
          );
        })}
      {attention.length > 0 && <ProvLegend only={[...new Set<any>(attention.flatMap(({ g }) => [g.prov?.pace, g.prov?.position, g.prov?.start]).filter((x) => x && x !== "none"))]} />}
      {unknownN > 0 && <p className="cm-help">{unknownN} group{unknownN === 1 ? " has" : "s have"} no usable start time, so pace can't be worked out. Set the outing's start time in its detail page.</p>}
      <p className="cm-help">Pace compares each group's hole (the hole open in the app with a fresh GPS fix, else estimated from holes scored) with a {fmtDuration(paceCfg.targetMin18)} round spread by par, from its tee time ({paceCfg.teeIntervalMin} min apart on each tee; shotgun and split-tee starts follow each group's starting hole). Where score submission times have been recorded, pace comes from them rather than from the mid-hole estimate, and "Seen here" records where you saw a group (used for 15 minutes); rounds shared without a tee time start their clock at the first hole's completion. A slow group that is held up by the group ahead is listed after the group causing the queue. {canBoard ? "" : "Your role can view this list; recording contacts is for pro-shop staff and above."}</p>
    </div>
  );

  const Live = () => (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
        <div className="cm-help" style={{ marginTop: 0 }}>Where every group is and who's leading — across your events{updated ? ` · updated ${new Date(updated).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}</div>
        {connErr && <span className="cm-chip off" style={{ color: connErr === "denied" ? "var(--over)" : "var(--brass)" }}>{connErr === "denied" ? "Access revoked — cleared" : "Disconnected — not updating"}</span>}
        <button className="cm-btn ghost sm" style={{ marginLeft: connErr ? 0 : "auto" }} onClick={poll}><RotateCcw size={14} /> Refresh</button>
      </div>
      <CmIntelSummary intel={intel} />{/* [INTEL-NAV] every format, counted once */}
      <div className="cm-lctabs">
        <button className={lcTab === "map" ? "on" : ""} onClick={() => setLcTab("map")}><MapPin size={14} /> Course map</button>
        <button className={lcTab === "pace" ? "on" : ""} onClick={() => setLcTab("pace")}><Users size={14} /> Groups &amp; pace</button>
        <button className={lcTab === "ranger" ? "on" : ""} onClick={() => setLcTab("ranger")}><Flag size={14} /> Needs attention{attention.filter((a) => !a.recent).length ? <span className="pz-count">{attention.filter((a) => !a.recent).length}</span> : null}</button>
        <button className={lcTab === "lb" ? "on" : ""} onClick={() => setLcTab("lb")}><BarChart3 size={14} /> Live leaderboard</button>
      </div>
      <Bottlenecks />
      <div className="cm-filters">
        {courses.length > 1 && <div className="fl"><label>Course</label><select aria-label="Course" value={effCourseKey} onChange={(e) => { setSelCourse(e.target.value); setSel(null); setFocus(null); }}>{courses.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></div>}
        <div className="fl"><label>Event</label><select aria-label="Event" value={fEvent} onChange={(e) => setFEvent(e.target.value)}><option value="all">All events</option>{board.events.map((e) => <option key={e.code} value={e.code}>{e.name}</option>)}</select></div>
        <div className="fl"><label>Group</label><select aria-label="Group" value={fGroup} onChange={(e) => setFGroup(e.target.value)}><option value="all">All groups</option>{[...new Set(board.groups.map((g) => g.groupId))].map((g) => <option key={g} value={g}>{g === "—" ? "Ungrouped" : `Group ${g}`}</option>)}</select></div>
        <div className="fl"><label>Location sharing</label><select aria-label="Location sharing" value={fShare} onChange={(e) => setFShare(e.target.value)}><option value="all">All</option><option value="sharing">Sharing GPS</option><option value="off">Not sharing</option></select></div>
        <div className="fl"><label>Markers</label><select aria-label="Markers" value={markerMode} onChange={(e) => setMarkerMode(e.target.value as any)}><option value="group">By group</option><option value="individual">Individual golfers</option></select></div>
        <div className="cm-share"><MapPin size={13} /> <b>{sharingGroups}</b>&nbsp;of&nbsp;{plural(board.groups.length, "group")} sharing GPS</div>
      </div>

      {lcTab === "map" && (
        <div className="cm-lcgrid">
          <div>
            <div ref={fsRef} className={"cm-mapwrap" + (fs ? " fsmap" : "")} style={fs ? { position: "fixed", inset: 12, zIndex: 80, minHeight: 0 } : {}}>
              <div className="cm-maptools">
                <button title={fs ? "Close full screen" : "Full screen"} aria-label={fs ? "Close" : "Full screen"} className={fs ? "m9-x" : undefined} onClick={() => setFs(!fs)}>{fs ? <M9X size={20} /> : <Maximize2 size={16} />}</button>
                {selG && selG.lat != null && <button title="Center on selected group" onClick={() => setFocus({ lat: selG.lat, lng: selG.lng, key: selG.key })}><Crosshair size={16} /></button>}
              </div>
              {liveDisp.data?.state === "mapped" && liveDisp.data.map ? (
                <div className="dsp-staffmap" data-testid="lc-course" data-groups={fDots.length} data-course-id={liveDisp.data.course?.id || ""}>{/* DISPLAY-B / GAP3: one drawing, with or without groups */}
                  <CourseBoardMap holes={liveDisp.data.map.holes} markers={[]} dots={fDots} selected={sel} label={`${liveDisp.data.course?.name || "Course"} map with ${fDots.length} ${fDots.length === 1 ? "marker" : "markers"}`} />
                  <span className="dsp-staffmap-tag">{liveDisp.data.course?.name}{liveDisp.data.course?.layout ? ` · ${liveDisp.data.course.layout}` : ""}{liveDisp.data.course?.test ? " · test geometry, not a real course" : ""}{board.groups.length === 0 ? " · no groups out" : ""}</span>
                </div>
              ) : course ? (
                // Only when this course has no drawing GS2 can serve (unmapped, being checked, or a round on a card typed
                // by hand): the earlier satellite view, so staff still see where consenting groups are.
                <Suspense fallback={<div className="cm-gl-load"><GsLoading inline label="Loading course map" timeoutMs={0} /></div>}>
                  <div data-testid="lc-satellite" style={{ position: "absolute", inset: 0 }}><CourseMapGL center={course} greens={greens} groups={fDots} holes={holesGeo} focus={focus} /></div>
                </Suspense>
              ) : <div data-testid="lc-nocourse" style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", minHeight: 300, color: "#dbe3f0", textAlign: "center", padding: 20 }}>{
                !courseDisp.data ? "Loading the course…"
                : courseDisp.data.state === "unset" ? "No course is set for this club yet. Choose it in Clubhouse and it stays here whether or not groups are out."
                : courseDisp.data.state === "unmapped" ? `${courseDisp.data.course?.name || "This course"} has not been mapped yet. It has been sent to GS2 course data for mapping; nothing is needed from you.`
                : courseDisp.data.state === "checking" ? `The map for ${courseDisp.data.course?.name || "this course"} is being checked, so it is not shown for now.`
                : "The course map could not be loaded just now. It will appear by itself."}</div>}
            </div>
            <div className="cm-legend">
              <span><span className="cm-lg1" /> Measured GPS (sharing)</span>
              <span><span className="cm-lg2" /> Estimated from scoring hole</span>
              <span><span className="cm-lg3" /> Stale / stopped sharing</span>
            </div>
            {course && fDots.length === 0 && <p className="cm-help" style={{ textAlign: "center" }}>{greens.length === 0 ? "This course has no saved hole map yet, so groups can't be placed. It is queued for GS2 course data; nothing is needed from you." : "No groups match the current filters."}</p>}
          </div>
          <div className="cm-detail">
            {selG ? (
              <>
                <div className="dh"><div className="av" style={{ background: selG.color || "#5a6b62" }}>{selG.groupId === "—" ? "•" : selG.groupId}</div><div><div className="nm">{selG.label}</div><div className="ev">{selG.srcLabel} · {selG.eventName} · TV #{selG.tvNo ?? "—"}</div></div></div>
                <div className="cm-dl"><span className="k">Position source</span><span className={"v " + (selG.live ? "meas" : selG.estimated ? "est" : "stale")}>{selG.source}</span></div>
                <div className="cm-dl"><span className="k">Sharing</span><span className="v">{selG.sharingCount} of {selG.total} golfers</span></div>
                <div className="cm-dl"><span className="k">Scoring progress</span><span className="v">{selG.thru} of {selG.holes} holes</span></div>
                <div className="cm-dl"><span className="k">On hole</span><span className="v">{selG.pace?.curHole ? `${selG.pace.curHole} (${selG.pace.posSource === "gps" ? "hole open in the app, device-reported" : "estimated from holes scored"})` : "—"}</span></div>
                {selG.pace?.gpsNote && selG.pace.posSource !== "gps" && <div className="cm-dl"><span className="k">GPS hole</span><span className="v">{gpsNoteText(selG.pace.gpsNote)}</span></div>}
                <div className="cm-dl"><span className="k">GPS freshness</span><span className="v">{selG.live ? `Fresh · ${fmtAge(selG.ageMs)}` : selG.ageMs != null ? `Stale · ${fmtAge(selG.ageMs)}` : "No live fix"}</span></div>
                <div className="cm-dl"><span className="k">Accuracy</span><span className="v">{selG.acc != null ? `±${Math.round(selG.acc)} m` : "—"}</span></div>
                <div className="cm-dl"><span className="k">Pace</span><span className="v"><PaceChip p={selG.pace} /></span></div>
                <div className="cm-dl"><span className="k">Gap to group ahead</span><span className="v">{gapText(selG.pace)}{selG.pace?.blockedByKey && !selG.pace?.isCause ? " (held up)" : ""}</span></div>
                {selG.pace && selG.pace.status !== "unknown" && selG.pace.status !== "notstarted" && <div className="cm-dl"><span className="k">Sources</span><span className="v"><Basis p={selG.pace} /></span></div>}
                {selG.pace?.finishAt && <div className="cm-dl"><span className="k">Projected finish</span><span className="v">{new Date(selG.pace.finishAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span></div>}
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
              <table className="cm-gtable"><thead><tr><th>Group</th><th>Event</th><th>Hole</th><th>Progress</th><th>Location</th><th>Pace</th><th>Gap ahead</th></tr></thead>
                <tbody>{fGroups.map((g) => (
                  <tr key={g.key} style={{ cursor: "pointer", background: sel === g.key ? "rgba(15,90,55,.05)" : "" }} onClick={() => setSel(g.key)}>
                    <td><span style={{ display: "inline-block", width: 9, height: 9, borderRadius: "50%", marginRight: 7, verticalAlign: "middle", background: g.color || "#bbb" }} /><span style={{ whiteSpace: "nowrap" }}>{g.label}</span><span className="pz-tvref">TV #{g.tvNo ?? "—"}</span></td>
                    <td><span className={"pz-src pz-src-" + g.src} data-src={g.src}>{g.srcLabel}</span> {g.eventName}</td><td>{g.done ? "Done" : g.curHole || "—"}</td><td>{g.thru} of {g.holes}</td>
                    <td className={g.live ? "share-on" : "share-off"} style={{ color: g.live ? "var(--under)" : "var(--mut)" }}>{g.live ? `Sharing · ${g.acc != null ? "±" + Math.round(g.acc) + " m" : fmtAge(g.ageMs)}` : g.ageMs != null ? `Stale · ${fmtAge(g.ageMs)}` : g.paceOnly ? "Scores only" : "Estimated"}</td>
                    <td><PaceChip p={g.pace} />{g.pace?.isCause && <span className="pz-cause">holding {g.pace.waitingBehind}</span>}</td>
                    <td className="pz-gap">{gapText(g.pace)}</td>
                  </tr>
                ))}</tbody></table>
            </div>
          )}
          <p className="cm-help" style={{ padding: "0 14px 14px" }}>Tap a group to inspect it on the map. Pace is measured against a {fmtDuration(paceCfg.targetMin18)} round spread by par, from each group's tee time; a group with no start time shows "Pace unknown", never "on pace".</p>
        </div>
      )}

      {lcTab === "ranger" && <Ranger />}

      {lcTab === "lb" && (
        <div className="cm-panel"><h3>Live leaderboard</h3>
          {rounds.length === 0 ? <Empty icon={BarChart3} title="No live events right now." sub2="A leaderboard appears here as scores come in from your outings." />
            : rounds.filter((rnd: any) => !rnd.paceOnly).map((rnd: any) => {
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
    <div className="cm-measure">
      {!canStaff ? <Empty icon={Users} title="Staff management is limited to owners and admins." sub2="Your current role can view events but not change staff." /> : (
        <>
          <div className="cm-panel"><h3><Users size={15} /> Staff roster</h3>
            {Object.entries(view?.members || {}).map(([id, r]) => { const nm = id === acct.id ? (acct.name || "You") : staffName(id); return (
              <div className="cm-roster cm-staffrow" key={id} data-testid="cm-staffrow"><span className="av" aria-hidden="true">{(nm[0] || "?").toUpperCase()}</span>
                <div className="who"><div className="nm">{nm}{id === acct.id ? " (you)" : ""}</div><div className="sub">{roleLabel[r]}</div></div>
                {/* Owner is not a choice in the role list: ownership moves only through "Make owner" (they accept, the owner
                    confirms). A second owner left by an earlier build can still be given another role or removed by an owner. */}
                {canStaff && id !== acct.id && (r !== "owner" || role === "owner") && (<div className="acts">
                  <select className="cm-input" aria-label={`Role for ${nm}`} value={r} onChange={(e) => doRole(id, e.target.value as OrgRole)}>{(r === "owner" ? (["owner", ...ROLES] as OrgRole[]) : ROLES).map((x) => <option key={x} value={x}>{roleLabel[x]}</option>)}</select>
                  <button className="cm-btn ghost sm" aria-label={`Remove ${nm}`} onClick={() => doRevoke(id)}>Remove</button>
                  {role === "owner" && r !== "owner" && <button className="cm-btn ghost sm" aria-label={`Make ${nm} the owner`} onClick={() => doTransferStart(id)}>Make owner…</button>}
                </div>)}
              </div>
            ); })}
            {role === "owner" && <button className="cm-btn ghost sm" style={{ marginTop: 6 }} onClick={doTransferApply}>Apply a pending ownership transfer</button>}
            {view?.staffRev?.status === "pending" && <p className="cm-help" role="status" data-fs8="pending">Removed staff can no longer run club events. Closing their open sessions in {view.staffRev.pending.length} event{view.staffRev.pending.length === 1 ? "" : "s"} is in progress and retries automatically.</p>}{/* FACSEC8 */}
          </div>
          <div className="cm-panel"><h3>Invite a staff member</h3>
            <div style={{ display: "flex", gap: 9, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div style={{ flex: 1, minWidth: 150 }}><label style={{ fontSize: 12, fontWeight: 700, display: "block", marginBottom: 6 }}>Role</label>
                <select className="cm-input" aria-label="Role" /* STATS-CI a11y */ value={inviteRole} onChange={(e) => setInviteRole(e.target.value as OrgRole)}>{ROLES.map((x) => <option key={x} value={x}>{roleLabel[x]}</option>)}</select></div>
              <button className="cm-btn primary" onClick={doInvite}>Create invite code</button></div>
            {inviteOut && <div style={{ marginTop: 10 }}><p className="cm-help" style={{ marginTop: 0 }}>Share this one-time invite code (expires in 7 days). They sign in, open Course management and paste it under "Join with an invite".</p>
              <code style={{ wordBreak: "break-all", fontSize: 12 }}>{inviteOut}</code>
              <button className="cm-btn ghost sm" style={{ marginTop: 6 }} onClick={() => copy(inviteOut, "inv")}>{copied === "inv" ? <Check size={13} /> : <Copy size={13} />} Copy invite code</button></div>}
            <p className="cm-help">Revoking a member instantly removes their access.</p>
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
      <PaceTvBoard data={tvData} error={tvErr} full={tvFull} course={courseDisp.data} layout={tvLayout} onChooseCourse={canBoard ? () => setDcOpen("default") : undefined}
        onToggleFull={() => { if (tvFull) { setTvFull(false); try { if (document.fullscreenElement) void document.exitFullscreen().catch(() => { /* */ }); } catch { /* */ } } else setTvOpts(true); }} />
      {tvOpts && <DisplayLayoutDialog value={tvLayout} mapped={courseDisp.data?.state === "mapped"} startLabel="Start TV mode" onClose={() => setTvOpts(false)}
        courses={courseDisp.data?.courses} course={courseDisp.data?.course?.id || null}
        onStart={(l, c) => { setTvLayout(l); rememberLayout(orgId, l); if (c !== undefined) { setTvCourse(c); rememberCourse(orgId, c); } setTvOpts(false); setTvFull(true); try { const el: any = document.documentElement; if (el.requestFullscreen) void el.requestFullscreen().catch(() => { /* the board still fills the window */ }); } catch { /* */ } }} />}
      {dcOpen && <DisplayCourseDialog orgId={orgId} add={dcOpen === "add"} onClose={() => setDcOpen(null)} onSaved={() => { setDcOpen(null); courseDisp.reload(); }} />}
      {!tvFull && courseDisp.data && <div className="cm-panel dsp-coursepanel" data-testid="dsp-coursepanel">
        <h3><MapPin size={15} /> Course on your displays</h3>
        <p className="cm-help" style={{ marginTop: 0 }}>{courseDisp.data.course
          ? <><b>{courseDisp.data.course.name}{courseDisp.data.course.layout ? ` (${courseDisp.data.course.layout})` : ""}</b>{courseDisp.data.course.test ? " (test geometry: a synthetic course, not a real golf course)" : courseDisp.data.course.auto ? " (taken from your latest event)" : ""}. {courseDisp.data.state === "mapped" ? "It stays on Live Course and your clubhouse screens whether or not groups are out." : "Its map is not available yet, so screens show the leaderboard and pace list."}</>
          : "No course is set yet. Choose it once and it stays on Live Course and your clubhouse screens."}</p>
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
        <p className="cm-help" style={{ marginTop: 0 }}>Open this board on a clubhouse TV without signing in as staff. The link shows exactly what you see above and nothing else, and opens in the layout you last chose in TV mode (the screen can change it).{tvDisplay.enabled ? ` A link is active${tvDisplay.at ? ` (created ${new Date(tvDisplay.at).toLocaleDateString([], { month: "short", day: "numeric" })})` : ""}.` : " No link is active."}</p>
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
          <p className="cm-help">This is the name on your clubhouse page and leaderboards.</p></div>
        <button className="cm-btn primary sm" onClick={doBrand}>Save branding</button></div>}
      {role === "owner" && <div className="cm-sec"><div className="sh">Ownership</div>
        <p className="cm-help" style={{ marginTop: 0 }}>Transfer ownership from the Staff section — it only applies after the other person accepts and you confirm (a two-step handoff).</p></div>}
      {canEvents && paceForm && <div className="cm-sec pz-settings"><div className="sh">Pace of play</div>
        <p className="cm-help" style={{ marginTop: 0 }}>Used by Live Course, the ranger list and the clubhouse board. Expected time per hole is the round target spread by par (9 holes = half).</p>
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
        {paceOpen && orgId && <p className="cm-help">Share link for golfers: <code style={{ wordBreak: "break-all" }}>{`${location.origin}${location.pathname}#/pace-share/${orgId}`}</code></p>}
        <button className="cm-btn primary sm" onClick={doPaceSave}>Save pace settings</button>
        {paceLinks.length > 0 && <div className="pz-links"><div className="sh" style={{ marginTop: 14 }}>Shared with this club ({paceLinks.length})</div>
          {paceLinks.slice().reverse().slice(0, 30).map((l) => (
            <div className="cm-roster" key={l.code}><div style={{ flex: 1, minWidth: 0 }}><div className="nm">{l.type === "cup" ? "Ryder Cup" : "Everyday or league round"} · {l.code}</div><div className="sub">Shared {new Date(l.at).toLocaleDateString([], { month: "short", day: "numeric" })}</div></div>
              {canBoard && <button className="cm-btn ghost sm" onClick={() => doUnlink(l.code)}>Remove</button>}</div>
          ))}</div>}
      </div>}
      <div className="cm-sec"><div className="sh">Account security</div>
        <div className="cm-roster"><span className="av"><KeyRound size={15} /></span><div style={{ flex: 1 }}><div className="nm">Recovery codes</div><div className="sub">One-time codes to recover your account</div></div><button className="cm-btn ghost sm" onClick={doRecovery}>Generate</button></div>
        {recovery && <div style={{ margin: "8px 0" }}><p className="cm-help" style={{ marginTop: 0 }}>Save these — shown once. Each works a single time; generating a new set replaces them.</p>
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
      <div className="cm-nav">
        {NAV.map((n) => (n.admin && !canStaff && orgId) ? null : (
          <div key={n.id} style={{ display: "contents" }}>{n.group && <div className="cm-navlbl">{n.group}</div>}
          <button className={section === n.id ? "on" : ""} onClick={() => go(n.id)}><n.icon size={18} /><span>{n.label}</span>{n.planned && <span className="pl">Planned</span>}{COMP_SECTIONS.includes(n.id) && counts[n.id as CompSection] ? <span className="cc-navct">{counts[n.id as CompSection]}</span> : null}</button></div>
        ))}
      </div>
      <div className="cm-side-foot">
        <div className="cm-whoami"><div className="av">{(acct.name || "You")[0].toUpperCase()}</div><div><div className="nm">{acct.name || "You"}</div><div className="rl">{role ? roleLabel[role] : "—"}</div></div></div>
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
            <div><h1>{t}</h1><div className="sub">{sub}</div></div>
            <div className="right">{isDesktop && myOrgs.length > 1 && <select className="cm-input" aria-label="Club" /* STATS-CI a11y */ style={{ width: "auto", padding: "7px 9px" }} value={orgId} onChange={(e) => openOrg(e.target.value)}>{myOrgs.map((o) => <option key={o.orgId} value={o.orgId}>{o.name || o.orgId}</option>)}</select>}
              {!isDesktop && <button className="cm-btn ghost sm cm-exit" onClick={goGolf} aria-label="Back to GS2 Golf" style={{ whiteSpace: "nowrap" }}><ChevronLeft size={14} /> GS2 Golf</button>}</div>{/* [DESK8] one exit per layout: mobile top bar (the desktop sidebar has its own) */}
          </div>
          {isTest && <div className="cm-ribbon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></svg> Sandbox · owner-only pilot — events here are flagged test and kept out of the public and near-course boards. Not open to other courses yet.</div>}
          <div className="cm-content">
            {msg && <div className="cm-msg">{msg}</div>}
            {/* P13 (workstream D) — simulated groups are never mistaken for golfers: labelled wherever the field shows. */}
            {isTest && (section === "live" || section === "reports" || section === "overview") && rounds.some((r: any) => r && r.simulated) && (
              <div className="cm-simnote" data-testid="cm-sim-ribbon" role="status">Simulated groups are showing. They are made up for testing and are not real golfers.{canBoard && <button className="cm-btn ghost sm" style={{ minHeight: 44 }} onClick={() => doSim(false)} disabled={simBusy}>Stop simulation</button>}</div>)}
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
            {section === "overview" && <Overview />}
            {claimOpen && <ClaimCourse onClose={() => setClaimOpen(false)} onSent={loadClaims} />}
            {section === "outings" && (noOrg ? <Empty icon={Flag} title="Select or create a club first." sub2="Head to Overview to create or open a club." /> : <Outings />)}
            {/* COURSE-COMP — the three competition sections share one switch, one boundary note and one row/create pattern */}
            {COMP_SECTIONS.includes(section) && (noOrg ? <Empty icon={Medal} title="Select or create a club first." sub2="Head to Overview to create or open a club." /> : <>
              <CompSwitch cur={section as CompSection} go={(x) => go(x)} counts={counts} />
              {section === "tournaments" && <OrgTournaments orgId={orgRef.current || orgId} events={view?.events || []} canEvents={canEvents} isTest={isTest} open={toursOpen} />}
              {section === "leagues" && <ClubLeagues orgId={orgId} canEvents={canEvents} />}
              {section === "cups" && <ClubCups orgId={orgId} canEvents={canEvents} />}
              <ScopeNote />
            </>)}
            {section === "live" && (noOrg ? <Empty icon={Activity} title="Select or create a club first." sub2="Head to Overview to create or open a club." /> : Live())}
            {section === "clubhouse" && (noOrg ? <Empty icon={Building2} title="Select or create a club first." sub2="Head to Overview." /> : PaceBoard())}
            {section === "reports" && (noOrg ? <Empty icon={BarChart3} title="Select or create a club first." sub2="Head to Overview." /> : <PaceReports orgId={orgId} />)}
            {section === "staff" && (noOrg ? <Empty icon={Users} title="Select or create a club first." sub2="Head to Overview." /> : <Staff />)}
            {section === "settings" && (noOrg ? <Empty icon={SettingsIcon} title="Select or create a club first." sub2="Head to Overview." /> : SettingsSec())}
            </>}
          </div>
          <nav className="cm-botnav">
            <button className={section === "overview" ? "on" : ""} onClick={() => go("overview")}><LayoutGrid size={19} />Overview</button>
            <button className={section === "outings" ? "on" : ""} onClick={() => go("outings")}><Flag size={19} />Outings</button>
            <button className={COMP_SECTIONS.includes(section) ? "on" : ""} onClick={() => go(COMP_SECTIONS.includes(section) ? section : lastComp)}><Medal size={19} />Compete</button>{/* COURSE-COMP */}
            <button className={section === "live" ? "on" : ""} onClick={() => go("live")}><Activity size={19} />Live</button>
            {canStaff || noOrg ? <button className={section === "staff" ? "on" : ""} onClick={() => go("staff")}><Users size={19} />Staff</button>
              : <button className={section === "reports" ? "on" : ""} onClick={() => go("reports")}><BarChart3 size={19} />Reports</button>}
          </nav>
        </div>
      </div>
    </div>
  );
}
