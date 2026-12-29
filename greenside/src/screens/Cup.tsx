import { teamPairLabels } from "../lib/teamLabels";
import { useRefresh } from "../lib/refresh"; // [P15-REFRESH]
import { useState, useEffect, useRef, useMemo } from "react";
import { catLabel } from "../lib/teeCat";
import { useOverlay } from "../lib/overlay9"; // MODAL9
import { Sheet } from "../components/ui/Sheet"; // MODAL9
import DeleteComp from "../components/ui/DeleteComp"; import { forgetDeleted } from "../lib/compDelete"; import { isArchived } from "../lib/archive"; import ArchivedFold from "../components/ui/ArchivedFold"; // P15-E
import { askConfirm } from "../components/ui/ask9"; // WSF: removing a golfer asks first
import GsLoading from "../components/GsLoading"; // LOAD9
import { ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Plus, Minus, Trophy, Users, Flag, Settings, X, Share2, Check, MessageCircle, Send, Crown, Search, MapPin, Map as MapIcon, List, RefreshCw, Target, ClipboardList, UserPlus, MessageSquare, Mail, Copy, QrCode, Play, Lock, Shield, Smartphone } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { InviteActions, InviteQr, InviteCode } from "../components/invite/InvitePanel"; // P13-H
import { cupTotals, type Format, type HcpMethod, type MatchResult } from "../lib/cup";
import { holeStats, addTally, emptyTally, pctLabel, type StatTally } from "../lib/golfStats";

const fmtToPar = (n: number) => (n === 0 ? "E" : n > 0 ? `+${n}` : `${n}`);
const toParClass = (n: number) => (n < 0 ? "under" : n > 0 ? "over" : "even");
import { getAccount, syncDown, addAccountCup, removeAccountCup, authHeaders, getHcpSeed } from "../lib/account";
import { compFetch, sbxCompKnown, sbxCompMark } from "../lib/sandboxPass"; import { shotEnv } from "../lib/shotStore"; // GAP-4a, P16-B
import TestClubOnly from "../components/TestClubOnly"; // GAP-4a
import { AccountRequired } from "../components/AccountRequired";
import { mgmtGrant, isGrant, dropStaffGrant, keepStaffGrant, staffGrant, syncMgmt } from "../lib/compContext"; // CTX9
import HoleExperience from "../components/hole/HoleExperience";
import HoleStandingLine from "../components/hole/HoleStandingLine"; // P15-A
import { cupStandings, LIST } from "../lib/holeStanding";
import { OnCourseHead, OnCourseNav, SectionBar, useAway, type Dest, type HeadStatus, type Section } from "../components/hole/OnCourse"; // P16 B-2
import { useHoleGeometry } from "../components/hole/useHoleGeometry";
import { noteDiag, forgetDiag } from "../lib/diag"; // P16
import { useHoleNav } from "../components/hole/useHoleNav";
import { useHoleGps } from "../components/hole/useHoleGps";
import { cupMatchStatus, CupMatchStatus } from "../components/hole/cupAdapter";
import { CupConcede } from "../components/cup/CupConcede"; // CUP9
import type { HoleFormatAdapter } from "../components/hole/types";
import SharedCoursePicker, { type CoursePick } from "../components/CoursePicker";
import Scorecard, { ScorecardStats } from "../components/Scorecard";
import ScoreEditor, { type OpState, type EditorIssue } from "../components/ScoreEditor";
import { useCupOps, cupRejectText, cupCellKey } from "../lib/cupOps";
import { statIssueOf } from "../lib/statValidity";                          // WS-SV
import { fixActionsFor, integrityWhy, statLockReason } from "../lib/statFix";  // WS-SV
import { strokesBlock } from "../lib/dockGuard";                               // SV2
import { CupOpsIndicator } from "../components/cup/CupOpsIndicator"; // P0-CUP
import { CupOpRows, CupUpgradeNotice, cupOpChoice, cupOpWhat, cupOpVal } from "../components/cup/CupOpRows"; // CUP3
import { rebindCupSeat, markCupBinding, useAccountKey } from "../lib/cupSeatBinding"; // CUP3
import type { OutboxEntry } from "../lib/outbox";
import { fairwayOf, firWire, fairwayLabel, type FairwayVal } from "../lib/fairway";
import { hcpText, hcpUndecided, hcpUnset, readHcp } from "../lib/hcp";
import { CupHandicaps, HcpWait } from "../components/cup/HcpWait";
import AddGolfers, { acctKey, nameKey, useGolferSources, type PickedGolfer } from "../components/AddGolfers";
// Workstream B — Cup hub + shared board model (pure helpers consolidated in lib/cupState).
import { MatchComplete } from "../components/cup/CupFinal"; // WS-CUPSTATS
import { PairingRow, SessionPairingLine } from "../components/cup/PairingRow"; // WS-CUPSTATS
import CupHub from "../components/cup/CupHub";
import CommishPanel from "../components/CommishPanel"; // [COMMISH]
import { CupShareSheet, BoardShare } from "../components/cup/CupShare"; // [CLEAN8] one share/invite entry
import { useCupCommishSync, cupIsCommish, cupCommish, cupCommishUrl, parseCupCommishInvite, claimLegacyCup } from "../lib/commish"; // [COMMISH]
import { SetupProgress, StartMonitor, FinalizeCup, HolderPicker } from "../components/cup/CupLifecycle";
import SeatManager, { type SeatInfo, type SeatRotated } from "../components/cup/SeatManager";
import CourseCardCheck from "../components/cup/CourseCardCheck"; // PAR9
import { DEMO_COURSE, isTeamBall, courseForSession, effCourseId, matchInputs, cupStanding, matchResultFor, setupSteps, matchStrokes } from "../lib/cupState"; // CUP9 matchStrokes
import { backToCourseMgmt, createClubCup, consoleErr } from "../lib/facilityComp"; // COURSE-COMP
import { cmOrgOf, eventHash } from "../lib/navRoutes"; import { CmStrip, CmReopen } from "../components/facility/CmContext"; // P13-NAV

const FORMATS: { id: Format; label: string; sub: string; team: boolean }[] = [
  { id: "fourball", label: "Four-Ball", sub: "2v2 · each plays own ball, best counts", team: false },
  { id: "foursomes", label: "Foursomes", sub: "2v2 · one ball, alternate shot", team: true },
  { id: "singles", label: "Singles", sub: "1v1 match", team: false },
  { id: "scramble", label: "Scramble", sub: "2v2 · one ball, team scramble", team: true },
];
const fmtLabel = (f: string) => FORMATS.find((x) => x.id === f)?.label || f;

const METHODS: { id: HcpMethod; label: string; sub: string }[] = [
  { id: "low", label: "Net off low", sub: "Low handicap plays scratch; others get the difference" },
  { id: "full", label: "Full net", sub: "Everyone gets their full course-handicap strokes" },
  { id: "gross", label: "Gross", sub: "No handicaps — pure low score wins" },
];

const SCORINGS: { id: "match" | "nassau"; label: string; sub: string }[] = [
  { id: "match", label: "Match play", sub: "1 point per match — win the 18-hole match, win the point" },
  { id: "nassau", label: "Nassau (3 points)", sub: "Front 9, back 9 and total 18 each a point; a tied nine goes to the hardest-hole winner" },
];

const COLORS = ["#15392a", "#9a2b2b", "#1e5fa8", "#b8860b", "#6b21a8", "#0f766e", "#c2410c", "#334155"];

function wsUrl(code: string) { return (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/cup/" + code; }
function parseCup(): string | null { const m = location.hash.match(/#\/cup\/([A-Za-z0-9]+)/); return m ? m[1].toUpperCase() : null; }
// R-SHARED-2 — an invite link is the Cup route plus the commissioner's invite token:
//   <origin>/#/cup/<CODE>?invite=<token>
// The token is remembered per Cup on this device (so a reload or sign-in mid-join keeps it) and the
// address bar is cleaned so a screenshot of the board doesn't leak it.
function parseInvite(): string | null { const m = location.hash.match(/[?&]invite=([A-Za-z0-9]{8,64})/); return m ? m[1] : null; }
export function cupInviteUrl(code: string, token: string) { return `${location.origin}${location.pathname}#/cup/${code}?invite=${token}`; }
// Roster security — a guest's one-time recovery link (commissioner-issued): <origin>/#/cup/<CODE>?seat=<id>.<code>
export function cupSeatUrl(code: string, id: string, seat: string) { return `${location.origin}${location.pathname}#/cup/${code}?seat=${id}.${seat}`; }
function parseSeat(): { id: string; code: string } | null { const m = location.hash.match(/[?&]seat=([A-Za-z0-9_-]{1,24})\.([A-Za-z0-9]{16,64})/); return m ? { id: m[1], code: m[2] } : null; }
// WS-B: a guest seat id is public and proves nothing (the credential does) — but it is never guessable either.
const newGuestId = () => Array.from(crypto.getRandomValues(new Uint8Array(14)), (b) => (b % 36).toString(36)).join("");
const newNonce = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, "0")).join("");

type MyCup = { code: string; name: string; ts?: number; acct?: string };
function getMyCups(): MyCup[] { try { return JSON.parse(localStorage.getItem("gs:cups") || "[]"); } catch { return []; } }
function addMyCup(code: string, name: string) {
  // B-01 — tag the cup with the current account so it isolates correctly on account switch / sign-out
  // (an untagged cup is guest participation). Mirrored to the account so it follows the login across devices.
  const acct = getAccount()?.id;
  try { const list = getMyCups().filter((c) => c.code !== code); list.unshift({ code, name, ts: Date.now(), ...(acct ? { acct } : {}) }); localStorage.setItem("gs:cups", JSON.stringify(list.slice(0, 40))); } catch { /* */ }
  addAccountCup(code, name); // mirror to the account so it follows the login across devices
}
// CTX9 — one-time clean-up of a club Cup that Package 7/8 put in "My cups" for staff who run it: unless this account /
// device holds a SEAT in it, it leaves the personal list (here and in the account's synced list) and any staff grant in
// the commissioner slot moves to the signed-in account's staff store. Course Management still lists it from the server.
// Idempotent; a seat (real participation, history, scores) always keeps it. Returns true when it was removed.
function migrateClubCup(code: string, s: any): boolean {
  if (!s || !s.clubRun) return false;
  const C = String(code).toUpperCase(); const a = getAccount();
  let seatId = ""; try { seatId = localStorage.getItem("gs:cup:" + C + ":me") || ""; } catch { /* */ }
  const ids = new Set((s.roster || []).map((r: any) => r.id));
  if ((seatId && ids.has(seatId)) || (a && ids.has("acct_" + a.id))) return false;
  try {
    const tok = localStorage.getItem("gs:cup:" + C + ":token") || "";
    if (isGrant(tok)) { if (a) keepStaffGrant("cup", C, s.name || C, tok); localStorage.removeItem("gs:cup:" + C + ":token"); localStorage.removeItem("gs:cup:" + C + ":tokacct"); }
  } catch { /* */ }
  // only this account's / the device's entry: another account's own listing of the Cup on this device is not ours to judge
  try { localStorage.setItem("gs:cups", JSON.stringify(getMyCups().filter((c) => !(String(c.code).toUpperCase() === C && (!c.acct || c.acct === a?.id))))); } catch { /* */ }
  if (a) removeAccountCup(C);
  return true;
}
function forgetMyCup(code: string) {
  try { localStorage.setItem("gs:cups", JSON.stringify(getMyCups().filter((c) => c.code !== code))); } catch { /* */ }
  removeAccountCup(code);
}

// A short, distinctive team label — "Team USA" -> "USA", "Europe" -> "Europe".
function shortTeam(n: string): string {
  const w = String(n || "").trim().split(/\s+/);
  return w[0]?.toLowerCase() === "team" && w.length > 1 ? w.slice(1).join(" ") : (w[0] || "");
}
// Swap the engine's leading "A"/"B" token for the real team name (short form) in status text.
function teamify(text: string, teams: any): string {
  if (!text) return text;
  return text.replace(/^A\b/, shortTeam(teams.A.name)).replace(/^B\b/, shortTeam(teams.B.name));
}
// First hole still missing a score for any player/side in this match (so "continue" lands there,
// not on a count-based index that breaks when holes are scored out of order).
function firstOpenHole(mt: any, n: number): number {
  const slots = isTeamBall(mt.format) ? ["A", "B"] : [...mt.sideA, ...mt.sideB];
  for (let i = 0; i < n; i++) if (slots.some((s) => mt.scores[s]?.[i] == null)) return i;
  return Math.max(0, n - 1);
}
// One match's per-player stat summary, via the shared pure helper (so the single-match scorecard and
// the aggregated My Cup Stats compute identically).
function matchStatSummary(mt: any, playerId: string, holes: any[]): StatTally {
  return holeStats(holes, (mt.scores && mt.scores[playerId]) || [], (mt.stats && mt.stats[playerId]) || {});
}

// Home-list summary for a Cup (banked points + whether it's over), from the shared board model.
function scoreCup(state: any): { a: number; b: number; matches: number; allDone: boolean } {
  const st = cupStanding(state);
  return { a: st.banked.A, b: st.banked.B, matches: (state.matches || []).length, allDone: st.complete || !!state.finalizedAt };
}

export default function Cup() {
  const [code, setCode] = useState<string | null>(parseCup());
  const [club, setClub] = useState<string | null>(parseClubCup()); // COURSE-COMP
  // P13-NAV — #/cup/CODE?cm=<club> is the Cup run from Course Management; #/cup/CODE is the golfer page for everyone.
  const [cm, setCm] = useState(() => cmOrgOf(location.hash));
  const acctKey = useAccountKey();
  const [, setGen] = useState(0);
  useEffect(() => { const on = () => { setCode(parseCup()); setClub(parseClubCup()); setCm(cmOrgOf(location.hash)); }; window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on); }, []);
  if (club) return <CupCreate club={club} onBack={() => { if (!backToCourseMgmt()) location.hash = "#/org"; }} />; // COURSE-COMP — Course management > Ryder Cup > New
  if (!code) return <CupHome />;
  syncMgmt("cup", code, cm);
  if (cm && !staffGrant("cup", code)) return <CmReopen key={acctKey + code} orgId={cm} kind="cup" code={code} onReady={() => setGen((n) => n + 1)} />;
  return <CupBoard key={code + "|" + (cm ? "m" : "g")} code={code} cm={cm} />;
}
// COURSE-COMP — #/cup-club/<orgId>: a club Ryder Cup, created by the club's staff with the SAME create screen + engine.
function parseClubCup(): string | null { const m = location.hash.match(/^#\/cup-club\/([A-Za-z0-9_-]+)/); return m ? m[1] : null; }

/* ------------------------------------------------------------------ Home list */
function CupHome() {
  const [cups, setCups] = useState<any[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [turn, setTurn] = useState(0), told = useRef<() => void>(() => {});
  useRefresh(() => new Promise<void>((z) => { told.current(); told.current = z; setTurn((n) => n + 1); }));
  useEffect(() => {
    let alive = true;
    (async () => {
      if (getAccount()) { try { await syncDown(); } catch { /* */ } } // pull cups saved to the account on other devices
      const mine = getMyCups();
      if (!alive) return;
      if (!mine.length) { setCups([]); told.current(); return; }
      const loaded = await Promise.all(mine.map(async (c) => {
        try { const r = await compFetch("/api/cup/" + c.code); if (!r.ok && ((await r.clone().json().catch(() => null)) as any)?.error === "deleted") { forgetDeleted({ kind: "cup", code: c.code }); return null; } /* P15-E */ if (!r.ok) return { code: c.code, name: c.name, gone: true }; const s = await r.json(); if (migrateClubCup(c.code, s)) return null; return { code: c.code, name: s.name, teams: s.teams, score: scoreCup(s) }; }
        catch { return { code: c.code, name: c.name, offline: true }; }
      }));
      if (alive) { setCups(loaded.filter(Boolean)); told.current(); }
    })();
    return () => { alive = false; };
  }, [turn]);

  if (creating) return <CupCreate onBack={() => setCreating(false)} />;

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head"><button className="backbtn" aria-label="Back" onClick={() => { location.hash = ""; }}><ChevronLeft size={20} /></button><h2>Ryder Cup</h2><span /></header>
      <CupOpsIndicator />{/* P0-CUP */}
      <div className="panel">
        <button className="primary" onClick={() => setCreating(true)}><Trophy size={16} style={{ marginRight: 6, verticalAlign: "-3px" }} /> Create a new Cup</button>
        <div className="pf-coderow" style={{ marginTop: 10 }}>
          <input className="dash-pw" style={{ margin: 0 }} value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="Join with a Cup code" aria-label="Cup code" maxLength={6} enterKeyHint="go" onKeyDown={(e) => { if (e.key === "Enter" && joinCode.length >= 4) { location.hash = "#/cup/" + joinCode; } }} />
          <button className="primary pf-codebtn" aria-label="Join the Cup" disabled={joinCode.length < 4} onClick={() => { location.hash = "#/cup/" + joinCode; }}><ChevronRight size={16} aria-hidden="true" /></button>
        </div>

        {cups === null ? <p className="hint" style={{ textAlign: "center", marginTop: 18 }}><span className="spin sm" /> Loading your cups…</p> : cups.length === 0 ? (
          <p className="hint" style={{ textAlign: "center", marginTop: 18 }}>No cups yet.</p>
        ) : (
          <div className="cuphome-list">
            <div className="cup-sub" style={{ marginTop: 18 }}><Trophy size={14} /> My cups</div>
            {(() => { const Row = (c: any) => (
              <button key={c.code} className="cuphome-item" onClick={() => { location.hash = "#/cup/" + c.code; }}>
                <div className="chi-main">
                  <b>{c.name}</b>
                  {c.gone ? <span className="chi-sub">no longer available</span>
                    : c.offline ? <span className="chi-sub">offline — tap to open</span>
                    : c.score.matches === 0 ? <span className="chi-sub">setup · {c.code}</span>
                    : <span className="chi-sub chi-score"><span>{c.teams.A.name}</span><b>{fmtPts(c.score.a)} – {fmtPts(c.score.b)}</b><span>{c.teams.B.name}</span>{c.score.allDone ? <em>final</em> : null}</span>}
                </div>
                {!c.gone && !c.offline && c.score.matches > 0 && (
                  <span className="chi-badge" style={{ background: c.score.allDone ? (c.score.a > c.score.b ? c.teams.A.color : c.score.b > c.score.a ? c.teams.B.color : "#6b7280") : "#fff4d6", color: c.score.allDone ? "#fff" : "#7a5a00" }}>
                    {c.score.allDone ? (c.score.a > c.score.b ? `${c.teams.A.name} win` : c.score.b > c.score.a ? `${c.teams.B.name} win` : "Tied") : "Live"}
                  </span>
                )}
                {c.gone && <span className="chi-x" onClick={(e) => { e.stopPropagation(); forgetMyCup(c.code); setCups((cs) => (cs || []).filter((x) => x.code !== c.code)); }}><X size={14} /></span>}
              </button>
            ); return <>{cups.filter((c) => !isArchived("cup", c.code)).map(Row)}<ArchivedFold n={cups.filter((c) => isArchived("cup", c.code)).length}>{cups.filter((c) => isArchived("cup", c.code)).map(Row)}</ArchivedFold></>; })()}
          </div>
        )}
      </div>
    </div></div>
  );
}

/* ------------------------------------------------------------------ Create */
// WS-B — one short screen. Asks only what GS2 can't know (event + team names), offers the course & tees up front
// (the shared picker; optional), seats a signed-in commissioner who's playing straight away (name + handicap
// come from the account), and keeps the rules behind one "Change" (sensible defaults; all editable in setup).
function CupCreate({ onBack, club }: { onBack?: () => void; club?: string }) { // COURSE-COMP: club = the organizing facility
  const acct = getAccount();
  const seed = acct ? getHcpSeed() : null;
  const [name, setName] = useState("");
  const [teamA, setTeamA] = useState("Team USA");
  const [teamB, setTeamB] = useState("Team Europe");
  const [colorA, setColorA] = useState(COLORS[0]);
  const [colorB, setColorB] = useState(COLORS[1]);
  const [method, setMethod] = useState<HcpMethod>("low");
  const [scoring, setScoring] = useState<"match" | "nassau">("match");
  const [trackStats, setTrackStats] = useState(true); // putts & fairways on by default; commissioner can switch off
  const [rulesOpen, setRulesOpen] = useState(false);
  const [course, setCourse] = useState<any>(null);
  const [picking, setPicking] = useState(false);
  const [playing, setPlaying] = useState(!!acct && !club); // P15-E: a club Cup is run by its staff, never played in as staff
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const create = async () => {
    setBusy(true); setErr("");
    try {
      const cfg = { name: name.trim() || "Ryder Cup", method, scoring, statsOn: trackStats, teams: { A: { name: teamA.trim() || "Team A", color: colorA }, B: { name: teamB.trim() || "Team B", color: colorB } }, course: course || DEMO_COURSE };
      // COURSE-COMP — a club Cup is created through the club route (server-checked staff role + facility owner marker).
      // [COMMISH] a private Cup created signed in makes my account its lead commissioner; a club Cup is run by the club's staff.
      const d: any = club ? await createClubCup(club, cfg) : await (await fetch("/api/cup/create", { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, body: JSON.stringify({ ...cfg, creatorName: acct ? acct.name || acct.username || "" : "" }) })).json();
      if (!d.code) { setErr(club && d.error && d.error !== "offline" ? consoleErr(d.error) : "Couldn't create the Cup — check your connection and try again."); return; }
      if (!club) { try { localStorage.setItem("gs:cup:" + d.code + ":token", d.adminToken); markCupBinding(d.code, "token"); } catch { /* */ } }   // CUP3 tag; CTX9: a club grant is staff authority (createClubCup keeps it), never this commissioner slot
      if (playing && acct) {
        // The commissioner's own account seat, bound through the authenticated route (their admin token
        // stands in for the invite). If this fails (offline) the hub's join card still offers it.
        try {
          const jr = await compFetch(`/api/cup/${d.code}/account`, { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ action: "join", name: acct.name || acct.username || "Commissioner", hcp: seed && Number.isFinite(seed.index) ? Math.max(0, Math.round(seed.index * 10) / 10) : 0, token: d.adminToken }) });
          const jd: any = await jr.json().catch(() => ({}));
          if (jr.ok && jd.token) { localStorage.setItem("gs:cup:" + d.code + ":ptoken", jd.token); localStorage.setItem("gs:cup:" + d.code + ":me", jd.id); markCupBinding(d.code, "seat"); }   // CUP3 tag
        } catch { /* */ }
      }
      if (!club) addMyCup(d.code, name.trim() || "Ryder Cup"); // CTX9: a club Cup is listed in Course Management
      location.hash = eventHash("cup", d.code, club || "");
    } catch { setErr("Couldn't create the Cup — check your connection and try again."); } finally { setBusy(false); }
  };
  const rulesLine = `${SCORINGS.find((x) => x.id === scoring)!.label} · ${METHODS.find((m) => m.id === method)!.label} · ${trackStats ? "putts & fairways" : "scores only"}`;

  // P10-A: a private Ryder Cup needs a GS2 account (the server refuses signed-out creation too).
  if (!club && !acct) return (
    <div className="gs"><div className="frame home">
      <header className="dash-head"><button className="backbtn" onClick={() => { onBack ? onBack() : (location.hash = ""); }} aria-label="Back"><ChevronLeft size={20} /></button><h2>New Cup</h2><span /></header>
      <div className="panel"><AccountRequired title="Sign in to create a Ryder Cup" returnTo="#/cup" testId="cup-account-required" /></div>
    </div></div>
  );
  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head"><button className="backbtn" onClick={() => { onBack ? onBack() : (location.hash = ""); }} aria-label="Back"><ChevronLeft size={20} /></button><h2>{club ? "New club Ryder Cup" : "New Cup"}</h2><span /></header>
      <div className="panel wsb-create">

        <div className="field"><span>Event name</span><input className="dash-pw" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Fall Classic 2026" /></div>

        <div className="field"><span>Teams</span>
          <div className="cup-team-row">
            <input className="dash-pw cup-tname" style={{ borderLeft: `5px solid ${colorA}` }} value={teamA} onChange={(e) => setTeamA(e.target.value)} aria-label="First team name" />
            <div className="cup-swatches">{COLORS.map((c) => <button type="button" key={c} className={`cup-sw ${colorA === c ? "on" : ""}`} onClick={() => setColorA(c)} aria-pressed={colorA === c} aria-label={`First team colour ${c}`}><i style={{ background: c }} /></button>)}</div>
          </div>
          <div className="cup-team-row">
            <input className="dash-pw cup-tname" style={{ borderLeft: `5px solid ${colorB}` }} value={teamB} onChange={(e) => setTeamB(e.target.value)} aria-label="Second team name" />
            <div className="cup-swatches">{COLORS.map((c) => <button type="button" key={c} className={`cup-sw ${colorB === c ? "on" : ""}`} onClick={() => setColorB(c)} aria-pressed={colorB === c} aria-label={`Second team colour ${c}`}><i style={{ background: c }} /></button>)}</div>
          </div>
        </div>

        <div className="field"><span>Course &amp; tees</span>
          {picking && <CourseSearchBox title="Cup course & tees" onCancel={() => setPicking(false)} onPicked={(c: any) => { setCourse(c); setPicking(false); }} />}
          <button className="wsb-row" onClick={() => setPicking(true)}>
            <MapPin size={16} aria-hidden="true" />
            <span className="wsb-row-tx">{course ? <><b>{course.name}</b><em>{cupCourseLine(course)}</em></> : <><b>Choose course &amp; tees</b><em>Optional now — each session can use its own course later</em></>}</span>
            <span className="wsb-row-cta">{course ? "Change" : "Choose"}</span>
          </button>
        </div>

        {acct && !club && (
          <div className="field"><span>You</span>
            <button className={`wsb-row wsb-toggle ${playing ? "on" : ""}`} role="switch" aria-checked={playing} onClick={() => setPlaying(!playing)}>
              <span className={`wsb-check ${playing ? "on" : ""}`} aria-hidden="true">{playing && <Check size={13} />}</span>
              <span className="wsb-row-tx"><b>I'm playing too</b><em>{playing ? `Adds ${acct.name || "you"}${seed ? ` (${Math.max(0, Math.round(seed.index))})` : ""} to the roster` : "You'll run the Cup without a seat"}</em></span>
            </button>
          </div>
        )}

        <div className="field"><span>Rules</span>
          {!rulesOpen ? (
            <button className="wsb-row" onClick={() => setRulesOpen(true)}>
              <Settings size={16} aria-hidden="true" />
              <span className="wsb-row-tx"><b>{rulesLine}</b><em>Recommended for most trips</em></span>
              <span className="wsb-row-cta">Change</span>
            </button>
          ) : (
            <>
              <div className="cup-methods">
                {SCORINGS.map((x) => <button key={x.id} className={`cup-method ${scoring === x.id ? "on" : ""}`} onClick={() => setScoring(x.id)}><b>{x.label}</b><em>{x.sub}</em></button>)}
              </div>
              <div className="cup-methods" style={{ marginTop: 8 }}>
                {METHODS.map((m) => <button key={m.id} className={`cup-method ${method === m.id ? "on" : ""}`} onClick={() => setMethod(m.id)}><b>{m.label}</b><em>{m.sub}</em></button>)}
              </div>
              <div className="cup-methods" style={{ marginTop: 8 }}>
                <button className={`cup-method ${trackStats ? "on" : ""}`} onClick={() => setTrackStats(true)}><b>Track player stats</b><em>Putts &amp; fairways in Singles and Four-Ball</em></button>
                <button className={`cup-method ${!trackStats ? "on" : ""}`} onClick={() => setTrackStats(false)}><b>Scores only</b><em>Just match results</em></button>
              </div>
            </>
          )}
        </div>

        {err && <div className="cup-saveerr" role="alert">{err}</div>}
        <button className="primary" disabled={busy} onClick={create}>{busy ? "Creating…" : "Create the Cup"}</button>
      </div>
    </div></div>
  );
}

/* ------------------------------------------------------------------ Board + management */
function CupBoard({ code, cm }: { code: string; cm: string }) { // cm: the club running it from Course Management ("" = golfer page)
  // CUP3 — the seat, credentials and commissioner token read below are the SIGNED-IN account's: another account's
  // binding is stashed (and restored when it signs back in). `acctKey` re-renders this screen on an account switch.
  const acctKey = useAccountKey();
  rebindCupSeat(code);
  const [state, setState] = useState<any>(null);
  const [view, setView] = useState<"board" | "setup">("board"); // the hub IS the landing view for everyone
  // P0-CUP — the app-level "unsaved Cup changes" indicator deep-links to a match: #/cup/<CODE>?match=<id>.
  const [deepMatch] = useState<string | null>(() => { const m = location.hash.match(/[?&]match=([A-Za-z0-9_-]{1,40})/); return m ? m[1] : null; });
  const [matchId, setMatchId] = useState<string | null>(deepMatch);
  const [conn, setConn] = useState<"connecting" | "online" | "offline">("connecting");
  // OWNER5-HOLE — before the first state arrives, a closed socket is either an unknown code (the Cup answers 404:
  // stop retrying, say so, offer a way out) or no connection (keep retrying, say so after a few tries).
  const [missing, setMissing] = useState<"" | "notfound" | "unreachable" | "testonly" | "deleted">("");
  const [retryKey, setRetryKey] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);
  const token = useRef<string>("");
  // CTX9 — the organizer credential: a club staff grant only inside the Course Management context (and only the signed-in
  // account's); otherwise this device's private-Cup commissioner token. A stray grant in the commissioner slot (stored by
  // Package 7/8 builds) is never presented from it.
  try { const own = localStorage.getItem("gs:cup:" + code + ":token") || ""; token.current = mgmtGrant("cup", code) || (isGrant(own) ? "" : own); } catch { /* */ }
  // [COMMISH] commissioner = this account's live credential (server-authoritative; revocations drop it at once).
  const [, setTokGen] = useState(0);
  useCupCommishSync(code, state, acctKey, () => { setTokGen((n) => n + 1); setTimeout(() => { void opsRef.current?.refresh(); }, 0); });
  const isAdmin = cupIsCommish(state, !!token.current);
  const [cinv, setCinv] = useState<string | null>(() => parseCupCommishInvite());
  const [cinvMsg, setCinvMsg] = useState("");
  // Private per-player token proving who I am to the server (so only my match can edit my scores).
  const ptoken = useRef<string>("");
  try { ptoken.current = localStorage.getItem("gs:cup:" + code + ":ptoken") || ""; } catch { /* */ }
  const meIdRef = useRef<string>("");
  // A one-time recovery link (?seat=<id>.<code>) moves a guest seat to this device: adopt the seat id,
  // drop any stale credential, and claim with the code on connect.
  const seatClaim = useRef<{ id: string; code: string } | null>(null);
  useState(() => {
    const sc = parseSeat();
    if (sc) {
      seatClaim.current = sc; ptoken.current = "";
      try { localStorage.setItem("gs:cup:" + code + ":me", sc.id); localStorage.removeItem("gs:cup:" + code + ":ptoken"); history.replaceState(null, "", location.pathname + location.search + "#/cup/" + code); } catch { /* */ }
    }
    return 0;
  });
  // WS-B — commissioner "Seats & devices": status from seatList, and the one-time result of a seatRotate
  // (kept only in memory, only until the commissioner taps Done / closes the sheet).
  const [seats, setSeats] = useState<Record<string, SeatInfo> | null>(null);
  const [rotated, setRotated] = useState<SeatRotated | null>(null);
  const [seatsOpen, setSeatsOpen] = useState(false);
  const [seatFocus, setSeatFocus] = useState<string | null>(null);
  const [seatErr, setSeatErr] = useState("");
  const seatsOpenRef = useRef(false); seatsOpenRef.current = seatsOpen;
  const [idDenied, setIdDenied] = useState(false); // this device's roster id is already bound elsewhere
  const [lastAck, setLastAck] = useState<{ reqId: string; ok: boolean; reason?: string; ts: number } | null>(null);
  // R-SHARED-2 — invite-only roster. `invite` is the token this golfer arrived with (from the link /
  // QR); `inviteState` is its server check. `adminInvite` is the commissioner's own current invite.
  const [invite, setInvite] = useState<string>(() => {
    const fromUrl = parseInvite();
    try {
      if (fromUrl) { localStorage.setItem("gs:cup:" + code + ":invite", fromUrl); history.replaceState(null, "", location.pathname + location.search + "#/cup/" + code); return fromUrl; }
      return localStorage.getItem("gs:cup:" + code + ":invite") || "";
    } catch { return fromUrl || ""; }
  });
  const [inviteState, setInviteState] = useState<"none" | "checking" | "valid" | "invalid">(invite ? "checking" : "none");
  const [inviteErr, setInviteErr] = useState<string>("");
  const [adminInvite, setAdminInvite] = useState<string>("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false); // [CLEAN8] non-commissioner share sheet
  const [denied, setDenied] = useState<string>("");
  const [staffNote, setStaffNote] = useState<string>(""); // FACSEC8
  useEffect(() => {
    if (!invite) { setInviteState("none"); return; }
    let alive = true; setInviteState("checking");
    compFetch(`/api/cup/${code}/invite?i=${encodeURIComponent(invite)}`).then(async (r) => {
      if (!alive) return;
      if (r.ok) { setInviteState("valid"); setInviteErr(""); return; }
      const d: any = await r.json().catch(() => ({}));
      if (r.status === 403) { setInviteState("invalid"); setInviteErr(d.error || "This invite link is no longer valid. Ask the commissioner for a new one."); }
      else setInviteState("valid"); // can't check right now (offline) — the join itself is the real gate
    }).catch(() => { if (alive) setInviteState("valid"); });
    return () => { alive = false; };
  }, [code, invite]);
  const [openTab, setOpenTab] = useState<"map" | "scorecard" | null>(deepMatch ? "scorecard" : null);
  useEffect(() => { if (deepMatch) { try { history.replaceState(null, "", location.pathname + location.search + eventHash("cup", code, cm)); } catch { /* */ } } }, []);
  const openMatch = (id: string) => { setOpenTab(null); setMatchId(id); };
  const openCard = (id: string) => { setOpenTab("scorecard"); setMatchId(id); };

  // Roster security — an ACCOUNT seat ("acct_<id>") is bound only through the authenticated route
  // (account id + secret checked by the Worker). The credential is stored only after the server has
  // persisted the seat. Guests bind over the socket at join, with a private retry nonce.
  const opsRef = useRef<any>(null);   // A1 — the Cup's durable score-op queue (set below; read from socket callbacks)
  const storePtoken = (t: string) => { ptoken.current = t; setIdDenied(false); try { localStorage.setItem("gs:cup:" + code + ":ptoken", t); markCupBinding(code, "seat"); } catch { /* */ } setTimeout(() => opsRef.current?.replay(), 0); };   // CUP3 tag
  const bindAccount = async (action: "claim" | "join", extra: Record<string, unknown> = {}): Promise<{ ok: boolean; status: number; error?: string }> => {
    try {
      const r = await compFetch(`/api/cup/${code}/account`, { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ action, ...extra, token: token.current || undefined }) });
      const d: any = await r.json().catch(() => ({}));
      if (r.ok && d.token) { storePtoken(d.token); return { ok: true, status: r.status }; }
      if (r.status === 401) setIdDenied(true);
      return { ok: false, status: r.status, error: d.error };
    } catch { return { ok: false, status: 0 }; }
  };
  const reclaim = (ws: WebSocket) => {
    const id = meIdRef.current;
    if (!id || ptoken.current) return;
    if (id.startsWith("acct_")) { const a = getAccount(); if (a && id === "acct_" + a.id) void bindAccount("claim"); return; }
    let nonce = ""; try { nonce = localStorage.getItem("gs:cup:" + code + ":nonce") || ""; } catch { /* */ }
    const seat = seatClaim.current && seatClaim.current.id === id ? seatClaim.current.code : undefined;
    try { ws.send(JSON.stringify({ type: "claim", id, nonce: nonce || undefined, seatCode: seat })); } catch { /* */ }
  };

  // CTX9 — a staff socket proves WHICH account presents the grant (the server honours a grant only from its own account).
  // Sent on connect and again after an account switch in this or another tab; signed out = an empty proof.
  // Pull to refresh: the board is pushed over the socket, so a dropped socket is opened again and the server is asked once.
  useRefresh(async () => { if (wsRef.current?.readyState !== WebSocket.OPEN) setRetryKey((k) => k + 1); return (await compFetch("/api/cup/" + code)).ok; }, !!state);
  const staffHello = (ws: WebSocket) => { const a = getAccount(); try { ws.send(JSON.stringify({ type: "staffHello", token: token.current || undefined, acctId: a?.id || "", acctSecret: a?.secret || "" })); } catch { /* */ } };
  useEffect(() => { const ws = wsRef.current; if (ws && ws.readyState === WebSocket.OPEN && (isGrant(token.current) || stateRef.current?.clubRun)) staffHello(ws); /* eslint-disable-next-line */ }, [acctKey]);
  useEffect(() => {
    let alive = true; let ws: WebSocket; let gotState = false, misses = 0;   // OWNER5-HOLE
    let refused = false; // GAP-4a: a test-club Cup this account may not open — stop, explain, never retry
    setMissing("");
    const connect = () => {
      setConn((c) => (c === "online" ? c : "connecting"));
      ws = new WebSocket(wsUrl(code)); wsRef.current = ws;
      // GAP-4a — a test-club Cup tells a socket nothing until it proves an eligible tester account. A Cup this device
      // already knows as one proves it first thing; otherwise the server asks ("sbxAuth") and the proof follows.
      // The identity steps (seat reclaim, staff proof, queued-score replay) follow the Cup's first state after the proof:
      // the server handles messages concurrently, so anything sent alongside the proof could be dropped.
      let helloSent = false, identifyOnState = false;
      const sbxHello = (): boolean => { const a = getAccount(); if (!a) return false; helloSent = true; identifyOnState = true; try { ws.send(JSON.stringify({ type: "sbxHello", acctId: a.id, acctSecret: a.secret })); } catch { /* */ } return true; };
      const cupGone = () => { refused = true; forgetDeleted({ kind: "cup", code }); setState(null); setMissing("deleted"); try { ws.close(); } catch { /* */ } }; // P15-E
      const sbxStop = () => { refused = true; setMissing("testonly"); sbxCompMark(code, false); try { ws.close(); } catch { /* */ } };
      ws.onopen = () => {
        if (!alive) return;
        setConn("online");
        if (sbxCompKnown(code) && sbxHello()) return;
        identify();
      };
      const identify = () => {
        // Reclaim my identity token on (re)connect if I'm a known player but don't hold one yet.
        reclaim(ws);
        // FACSEC8 — a club Cup organizer's socket is bound to their verified staff account at once (so a revocation closes it
        // and the screen drops organizer controls even before they act); a stale credential is told to reopen.
        if (token.current && (token.current.startsWith("fsg_") || stateRef.current?.clubRun)) staffHello(ws); // CTX9: + account proof
        // A1 — replay this device's durably queued score/stat ops (in order) once it can prove who it is.
        setTimeout(() => opsRef.current?.replay(), 0);
      };
      ws.onmessage = (e) => {
        try {
          const d = JSON.parse(e.data);
          if (d.type === "sbxAuth") { if (helloSent) return; if (sbxHello()) sbxCompMark(code, true); else sbxStop(); return; }
          if (d.type === "sbxDenied") { sbxStop(); return; }
          if (d.type === "deleted") { cupGone(); return; }
          if (d.type === "state" && identifyOnState) { identifyOnState = false; identify(); }
          if (d.type === "state") { gotState = true; setMissing(""); setState(d.state); if (seatsOpenRef.current && token.current) try { ws.send(JSON.stringify({ type: "seatList", token: token.current })); } catch { /* */ } }
          else if (d.type === "ack") { setLastAck({ reqId: d.reqId, ok: !!d.ok, reason: d.reason, ts: Date.now() }); void opsRef.current?.onAck(d); }
          else if (d.type === "youare" && d.token) { storePtoken(d.token); seatClaim.current = null; }
          else if (d.type === "seats" && d.seats) setSeats(d.seats);
          else if (d.type === "seatRotated" && d.id) { setSeatErr(""); setRotated({ id: d.id, kind: d.kind === "account" ? "account" : "guest", wasLinked: !!d.wasLinked, code: d.code, expiresAt: d.expiresAt }); try { ws.send(JSON.stringify({ type: "seatList", token: token.current })); } catch { /* */ } }
          else if (d.type === "commishChanged") setTokGen((n) => n + 1); // [COMMISH] re-check my standing
          else if (d.type === "seatsChanged") { if (seatsOpenRef.current && token.current) try { ws.send(JSON.stringify({ type: "seatList", token: token.current })); } catch { /* */ } }
          else if (d.type === "claimdenied") { if (!ptoken.current && d.reason !== "finalized") setIdDenied(true); }
          else if (d.type === "invite" && d.token) setAdminInvite(d.token);
          else if (d.type === "denied" && (d.reason === "staff-reauth" || d.reason === "revoked" || d.reason === "auth-unavailable")) { // FACSEC8: club Cup staff access
            if (d.reason !== "auth-unavailable") { if (isGrant(token.current)) dropStaffGrant("cup", code); else { try { localStorage.removeItem("gs:cup:" + code + ":token"); } catch { /* */ } } token.current = ""; setTokGen((n) => n + 1); } // CTX9: a refused grant leaves the staff store only
            setStaffNote(d.error || "Reopen this Cup from Course Management.");
          }
          else if (d.type === "denied") { if (d.action === "seatRotate" || d.action === "seatList") setSeatErr(d.error || ""); else setDenied(d.error || "Only the commissioner can do that."); }
          else if (d.type === "joindenied") {
            setInviteState("invalid"); setInviteErr(d.error || "Joining this Cup is by invitation only.");
            try { localStorage.removeItem("gs:cup:" + code + ":invite"); localStorage.removeItem("gs:cup:" + code + ":me"); } catch { /* */ }
          }
        } catch { /* */ }
      };
      ws.onclose = () => {
        if (!alive || refused) return;
        setConn("offline");
        if (gotState) { gotState = false; setTimeout(connect, 1500); return; } // P15-E: if the next attempt fails too, ask whether the Cup still exists
        // OWNER5-HOLE — never had the Cup: ask whether it exists before retrying forever.
        misses++;
        compFetch("/api/cup/" + encodeURIComponent(code)).then((r) => {
          if (!alive) return;
          if (r.status === 404) { void r.json().catch(() => null).then((x: any) => { if (!alive) return; if (x?.error === "deleted") cupGone(); else setMissing("notfound"); }); return; }   // unknown code: stop
          if (misses >= 3) setMissing("unreachable");
          setTimeout(connect, 1500);
        }).catch(() => { if (!alive) return; if (misses >= 3) setMissing("unreachable"); setTimeout(connect, 1500); });
      };
    };
    connect();
    return () => { alive = false; try { ws.close(); } catch { /* */ } };
  }, [code, retryKey]);

  // Returns whether the message was actually sent on an open socket — the caller surfaces a clear
  // "not saved" state instead of a score silently vanishing on a flaky course connection.
  const send = (obj: any): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try { ws.send(JSON.stringify({ ...obj, token: token.current || undefined, ptoken: ptoken.current || undefined })); return true; } catch { return false; }
  };

  // Remember any Cup I open so it lists on the Ryder Cup home. CTX9: a CLUB Cup is personal only when I hold a seat in it
  // (staff who run it from Course Management, or anyone merely viewing it, don't get it in "My cups").
  const seatHeld = !!state && (state.roster || []).some((r: any) => r.id === (localStorage.getItem("gs:cup:" + code + ":me") || (getAccount() ? "acct_" + getAccount()!.id : "")));
  useEffect(() => { if (state?.name && (!state.clubRun || seatHeld)) addMyCup(code, state.name); }, [code, state?.name, !!state?.clubRun, seatHeld]);

  // Who am I in this Cup — a roster entry I registered by joining with the code. When signed in we
  // key identity to the account id so the same person is recognized on any device they log into;
  // otherwise a per-device random id is stored.
  const acct = getAccount();
  const meId = useRef<string>("");
  try { meId.current = localStorage.getItem("gs:cup:" + code + ":me") || (acct ? "acct_" + acct.id : ""); } catch { /* */ }
  meIdRef.current = meId.current; // mirror for the socket onopen claim
  // A1 — Cup score/stat changes go through the SHARED durable outbox (lib/cupOps): persisted first, replayed in
  // order on every reconnect once this device holds its seat credential (or the commissioner token).
  // P0-CUP — ops go out VERBATIM (the core transport adds the credentials it has just re-verified against the op's
  // own context); `basis` is the match revision this device is looking at.
  const sendRaw = (obj: any): boolean => { const ws = wsRef.current; if (!ws || ws.readyState !== WebSocket.OPEN) return false; try { ws.send(JSON.stringify(obj)); return true; } catch { return false; } };
  const stateRef = useRef<any>(null); stateRef.current = state;
  const ops = useCupOps(code, meId.current, sendRaw, () => { const ws = wsRef.current; return !!ws && ws.readyState === WebSocket.OPEN; }, {
    rev: (mid) => Number(stateRef.current?.matches?.find((m: any) => m.id === mid)?.rev) || 0,
    cupName: () => stateRef.current?.name || "",
    label: (mid) => { const s = stateRef.current; const m = s?.matches?.find((x: any) => x.id === mid); if (!m) return ""; const nm = (ids: string[]) => ids.map((i) => (s.roster.find((r: any) => r.id === i)?.name || "").split(" ")[0]).filter(Boolean).join(" & "); return `${nm(m.sideA)} v ${nm(m.sideB)}`; },
  });
  opsRef.current = ops;
  // CUP3 — account switch: drop everything that belonged to the previous identity's view (seat manager, rotation
  // result, commissioner invite/denials, "already bound" flag, setup view), re-claim this account's seat (if it has
  // one in this Cup) and replay ITS queued ops. The match view remounts (keyed by acctKey) so no editor stays open.
  const acctSeen = useRef(acctKey);
  useEffect(() => {
    if (acctSeen.current === acctKey) return;
    acctSeen.current = acctKey;
    setSeats(null); setRotated(null); setSeatsOpen(false); setSeatFocus(null); setSeatErr(""); setIdDenied(false);
    setAdminInvite(""); setInviteOpen(false); setDenied(""); setLastAck(null); setView("board");
    const ws = wsRef.current; if (ws && ws.readyState === WebSocket.OPEN) reclaim(ws);
    setTimeout(() => { void opsRef.current?.refresh(); void opsRef.current?.replay(); }, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acctKey]);
  // P15-E — Course Management runs the Cup; it never plays in it. A manager's own seat, if they have one, is used from My cups.
  const seatPlayer = state?.roster?.find((p: any) => p.id === meId.current) || null;
  const mePlayer = cm ? null : seatPlayer;
  useEffect(() => { if (mePlayer && invite) { try { localStorage.removeItem("gs:cup:" + code + ":invite"); } catch { /* */ } } }, [!!mePlayer, invite, code]);
  // My role: commissioner (holds the token), captain of a team, or ordinary player.
  const myCaptainTeam: "A" | "B" | null = state?.captains?.A === meId.current ? "A" : state?.captains?.B === meId.current ? "B" : null;
  const canSetup = isAdmin || !!myCaptainTeam;
  // Never re-ask what GS2 knows: a signed-in golfer's name and handicap index prefill the join card.
  const [joinName, setJoinName] = useState(acct?.name || ""); const [joinHcp, setJoinHcp] = useState(() => { const sd = acct ? getHcpSeed() : null; return sd && Number.isFinite(sd.index) ? String(Math.max(0, Math.round(sd.index * 10) / 10)) : ""; }); // CUP9: the exact index (one decimal)
  const doJoin = () => {
    const n = joinName.trim(); if (!n) return;
    let id = meId.current;
    if (!id) { id = newGuestId(); meId.current = id; }
    try { localStorage.setItem("gs:cup:" + code + ":me", id); markCupBinding(code, "seat"); } catch { /* */ }   // CUP3 tag
    if (id.startsWith("acct_") && acct && id === "acct_" + acct.id) {
      void bindAccount("join", { name: n, hcp: readHcp(joinHcp), invite: invite || undefined }).then((res) => {
        if (!res.ok && (res.status === 403 || res.status === 409)) { setInviteState("invalid"); setInviteErr(res.error || "Joining this Cup is by invitation only."); }
      });
    } else {
      let nonce = ""; try { nonce = localStorage.getItem("gs:cup:" + code + ":nonce") || ""; if (!nonce) { nonce = newNonce(); localStorage.setItem("gs:cup:" + code + ":nonce", nonce); } } catch { nonce = newNonce(); }
      send({ type: "join", id, name: n, hcp: readHcp(joinHcp), invite: invite || undefined, nonce });
    }
    setJoinHcp("");
  };

  // Group chat (same as a round).
  const [chatOpen, setChatOpen] = useState(false);
  const [chatText, setChatText] = useState("");
  const [chatUnread, setChatUnread] = useState(0);
  const chatLen = useRef<number | null>(null);
  const chatEnd = useRef<HTMLDivElement | null>(null);
  const chatMsgs = (state?.chat as any[]) || [];
  useEffect(() => {
    const nn = chatMsgs.length;
    if (chatLen.current === null) { chatLen.current = nn; return; }
    if (nn > chatLen.current && !chatOpen) setChatUnread((u) => u + (nn - chatLen.current!));
    chatLen.current = nn;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatMsgs.length]);
  useEffect(() => { if (chatOpen) chatEnd.current?.scrollIntoView({ block: "end" }); }, [chatOpen, chatMsgs.length]);
  // WS-B: the server names the sender from the proven seat (or "Commissioner"); "mine" is keyed by seat id.
  const canChat = !!mePlayer || isAdmin;
  const chatMeKey = mePlayer ? mePlayer.id : isAdmin ? "commissioner" : "";
  const sendChatMsg = () => { const t = chatText.trim(); if (!t || !canChat) return; send({ type: "chat", text: t }); setChatText(""); };

  const rosterById: Record<string, any> = useMemo(() => Object.fromEntries((state?.roster || []).map((p: any) => [p.id, p])), [state]);

  const resultFor = (mt: any): MatchResult => matchResultFor(state, mt, rosterById);

  if (!state) {
    // OWNER5-HOLE — honest not-found / unreachable states with a way back (was an endless "Loading the Cup…").
    if (missing === "testonly") return <TestClubOnly what="Ryder Cup" />;
    if (missing) return (
      <div className="gs"><div className="frame home cupx">
        <header className="dash-head">
          <button className="backbtn" onClick={() => { if (!backToCourseMgmt()) location.hash = ""; }} aria-label="Back"><ChevronLeft size={20} /></button>
          <h2>Ryder Cup</h2>
        </header>
        <div className="cup-missing" role="alert">
          <Trophy size={22} aria-hidden="true" />
          <b>{missing === "deleted" ? "This Ryder Cup was deleted" : missing === "notfound" ? "We couldn't find that Cup" : "Can't reach the Cup right now"}</b>
          <span>{missing === "deleted" ? "Rounds you saved stay in your History." : missing === "notfound" ? <>No Cup uses the code <code>{code}</code>. Check the code or the link you were sent, or ask the commissioner for a new invite.</> : "Check your connection. GS2 keeps trying in the background."}</span>
          <div className="cup-missing-acts">
            {missing === "unreachable" && <button className="primary" onClick={() => setRetryKey((k) => k + 1)}><RefreshCw size={16} style={{ marginRight: 6, verticalAlign: "-3px" }} /> Try again</button>}
            <button className={missing === "unreachable" ? "ghostbtn" : "primary"} onClick={() => { location.hash = ""; }}>Back to Home</button>
          </div>
        </div>
      </div></div>
    );
    return <div className="gs"><div className="frame home"><GsLoading label="Opening Ryder Cup" home onRetry={() => setRetryKey((k) => k + 1)} /></div></div>;   // LOAD9
  }

  const openChat = () => { setChatOpen(true); setChatUnread(0); }, openShare = () => (isAdmin ? setInviteOpen(true) : setShareOpen(true));
  // Share and chat open the same sheets on the hub and in a match.
  const sheets = (<>
      {isAdmin && <CupInvite open={inviteOpen} onClose={() => { setInviteOpen(false); setDenied(""); }} state={state} send={send} code={code} token={adminInvite} conn={conn} denied={denied} />}
      {!isAdmin && <CupShareSheet open={shareOpen} onClose={() => setShareOpen(false)} code={code} name={state.name} member={!!mePlayer} />}{/* [CLEAN8] code + board link live in the share sheet (was a footer line) */}

      {chatOpen && (
        <Sheet title="Cup chat" subtitle={`Everyone in ${code}`} backdropClassName="chatwrap" className="chatcard" bodyClassName="m9-flex" headClassName="chathead" closeClassName="xbtn" onClose={() => setChatOpen(false)}>{/* MODAL9 */}
            <div className="chatlog">
              {chatMsgs.length === 0 && <div className="chatempty">No messages yet. Trash talk, pairings, tee times — go.</div>}
              {chatMsgs.map((m: any) => {
                const mine = !!chatMeKey && m.by === chatMeKey;
                return (
                  <div key={m.id} className={`chatmsg ${mine ? "mine" : ""}`}>
                    {!mine && <span className="chatname">{m.name}</span>}
                    <span className="chatbubble">{m.text}</span>
                    <span className="chatts">{new Date(m.ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
                  </div>
                );
              })}
              <div ref={chatEnd} />
            </div>
            <div className="chatinput">
              <input value={chatText} maxLength={280} placeholder={canChat ? "Message the group…" : "Join the Cup to chat"} disabled={!canChat}
                onChange={(e) => setChatText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") sendChatMsg(); }} />
              <button onClick={sendChatMsg} disabled={!canChat || !chatText.trim()} aria-label="Send"><Send size={18} /></button>
            </div>
            {!canChat && <div className="chatclaim">Join the Cup above to chat.</div>}
        </Sheet>
      )}
  </>);

  if (matchId) {
    const mt = state.matches.find((x: any) => x.id === matchId);
    if (!mt) { setMatchId(null); return null; }
    const standings = cupTotals(state.matches.map(resultFor)).banked;
    return <MatchView key={mt.id + "|" + acctKey} state={state} mt={mt} course={courseForSession(state, mt.sessionId)} rosterById={rosterById} result={resultFor(mt)} resultFor={resultFor} onBack={() => setMatchId(null)} send={send} meId={meId.current} conn={conn} isAdmin={isAdmin} standings={standings} idDenied={idDenied} ops={ops} initialTab={openTab} sheets={sheets} chat={{ open: openChat, unread: chatUnread }} onShare={openShare} onSetup={canSetup ? () => { setMatchId(null); setView("setup"); } : null} />;
  }

  const myId = cm ? "" : meId.current;
  const goSetup = () => setView("setup");
  const openSeats = (id: string | null) => { setRotated(null); setSeatErr(""); setSeatFocus(id); setSeatsOpen(true); };

  return (
    <div className="gs"><div className={`frame home cupx ${view === "setup" ? "setup" : ""}`}>
      <header className="dash-head">
        <button className="backbtn" onClick={() => { if (view === "setup") setView("board"); else if (!backToCourseMgmt()) location.hash = ""; /* COURSE-COMP */ }} aria-label={view === "setup" ? "Back to the Cup" : "Back"}><ChevronLeft size={20} /></button>
        <h2>{view === "setup" ? (isAdmin ? "Cup setup" : "My team") : state.name}</h2>
        <div className="cup-head-btns">
          {canSetup && <button className={`backbtn ${view === "setup" ? "on" : ""}`} onClick={() => setView(view === "setup" ? "board" : "setup")} aria-label={isAdmin ? "Setup" : "My team"}><Settings size={18} /></button>}
          <button className="backbtn chatbtn" onClick={openChat} aria-label="Group chat"><MessageCircle size={18} />{chatUnread > 0 && <span className="chatbadge">{chatUnread > 9 ? "9+" : chatUnread}</span>}</button>
          {/* [CLEAN8] one Share entry for every role: commissioners get invite + board sharing; others the board link + code */}
          <button className="backbtn cup-sharebtn" onClick={openShare} aria-label="Share"><Share2 size={18} /></button>
        </div>
      </header>

      {conn !== "online" && (
        <div className="cup-conn">{conn === "connecting" ? <><span className="spin sm" /> Connecting…</> : <><RefreshCw size={13} /> {offlineCopy(ops)}</>}</div>
      )}
      {cm && <CmStrip>{seatPlayer && <span className="ctx9-note">You also play: it's in My cups</span>}</CmStrip>}{/* P13-NAV */}
      <CupOpsSummary ops={ops} conn={conn} hub />
      {cinv && ( /* [COMMISH] commissioner invite landing */
        <div className="cup-join cmx-accept" data-testid="commish-accept">
          <div className="cj-h"><Shield size={15} /> Help run this Cup</div>
          <p>{cinvMsg || (getAccount() ? `You've been invited to be a commissioner of ${state.name}. Commissioners can change settings, teams and pairings.` : "You've been invited to be a commissioner. Sign in to your GS2 account to accept.")}</p>
          <div className="cmx-accept-acts">
            {getAccount()
              ? <button className="primary" onClick={async () => { const r = await cupCommish(code, "accept", { invite: cinv, name: getAccount()?.name || "" }); if (r.ok && r.token) { try { localStorage.setItem("gs:cup:" + code + ":token", r.token); markCupBinding(code, "token"); history.replaceState(null, "", location.pathname + location.search + "#/cup/" + code); } catch { /* */ } setCinv(null); setTokGen((n) => n + 1); } else setCinvMsg(r.message || "That didn't work — try again."); }}>Accept</button>
              : <a className="primary" href="#/signup">Sign in</a>}
            <button className="linkbtn" onClick={() => { setCinv(null); try { history.replaceState(null, "", location.pathname + location.search + "#/cup/" + code); } catch { /* */ } }}>Not now</button>
          </div>
        </div>
      )}
      {staffNote && <div className="cup-saveerr" role="alert">{staffNote}<div style={{ display: "flex", gap: 18, justifyContent: "center", marginTop: 6 }}><button className="linkbtn" style={{ minHeight: 44 }} onClick={() => { setStaffNote(""); if (!backToCourseMgmt()) location.hash = "#/org/cups"; }}>Open Course Management</button><button className="linkbtn" style={{ minHeight: 44 }} onClick={() => setStaffNote("")} aria-label="Dismiss">Dismiss</button></div></div>}{/* FACSEC8 */}
      {idDenied && !isAdmin && <div className="cup-saveerr" role="alert">This device isn't linked to your seat yet. {myId.startsWith("acct_") ? "Sign in to your GS2 account on this device." : "Ask the commissioner for a recovery link."}</div>}

      {!mePlayer && !isAdmin && inviteState === "invalid" && (
        <div className="cup-invite-bad" role="alert"><b>Invite not valid</b><span>{inviteErr}</span></div>
      )}
      {!mePlayer && !isAdmin && inviteState === "none" && (
        <div className="cup-invite-note">You're following this Cup. Golfers join by invitation from the commissioner.</div>
      )}
      {!mePlayer && !isAdmin && !acct && (inviteState === "valid" || inviteState === "checking") && view !== "setup" && (
        <AccountRequired title="Sign in to join this Cup" body="You're invited. Ryder Cups use your GS2 account, so your matches, scores and history stay with you on every device." testId="cup-join-account-required" />
      )}
      {!cm && !mePlayer && (isAdmin || (!!acct && (inviteState === "valid" || inviteState === "checking"))) && view !== "setup" && (
        <div className="cup-join">
          <div className="cj-h"><Users size={15} /> Join this Cup</div>
          <p>{isAdmin ? "Playing too? Add yourself so you can be put on a team." : "You're invited. Add your name and handicap to join."}</p>
          <div className="pf-coderow">
            <input className="dash-pw" style={{ margin: 0, flex: 2 }} value={joinName} onChange={(e) => setJoinName(e.target.value)} placeholder="Your name" />
            <input className="dash-pw" style={{ margin: 0, width: 56, flex: "none", textAlign: "center" }} value={joinHcp} onChange={(e) => setJoinHcp(e.target.value.replace(/[^0-9.]/g, "").replace(/^(\d*\.?\d?).*$/, "$1"))} placeholder="hcp" inputMode="decimal" aria-label="Handicap index" />
            <button className="primary pf-codebtn" disabled={!joinName.trim() || inviteState === "checking"} onClick={doJoin} aria-label="Join"><Check size={16} /></button>
          </div>
        </div>
      )}
      {mePlayer && !mePlayer.team && view !== "setup" && <div className="cup-waiting">You're in as <b>{mePlayer.name}</b> — waiting to be assigned a team.</div>}

      {view === "setup" && isAdmin && denied && !inviteOpen && <div className="cup-saveerr wsb-denied" role="alert">{denied}<button className="linkbtn" onClick={() => setDenied("")} aria-label="Dismiss">Dismiss</button></div>}
      {view === "setup" && canSetup ? (
        <CupSetup code={code} state={state} send={send} isAdmin={isAdmin} captainTeam={myCaptainTeam} meId={meId.current} onInvite={() => setInviteOpen(true)} lastAck={lastAck} onOpenMatch={openMatch} onSeats={() => openSeats(null)} ops={ops} del={isAdmin ? { kind: "cup", code, orgId: cm || undefined, token: cm ? undefined : token.current } : undefined} />
      ) : (
        <CupHub code={code} state={state} meId={myId} isAdmin={isAdmin} captainTeam={myCaptainTeam}
          onOpenMatch={openMatch} onOpenCard={openCard} onSetup={canSetup ? goSetup : undefined}
          onManageSeat={isAdmin ? openSeats : undefined} />
      )}
      {isAdmin && <SeatManager open={seatsOpen} onClose={() => { setSeatsOpen(false); setSeatFocus(null); setSeatErr(""); }} state={state} code={code} conn={conn} send={send}
        seats={seats} rotated={rotated} clearRotated={() => setRotated(null)} focusId={seatFocus} seatUrl={(id, c) => cupSeatUrl(code, id, c)} error={seatErr} />}
      {sheets}
    </div></div>
  );
}

function fmtPts(n: number) { const whole = Math.floor(n); const half = n - whole >= 0.5; return half ? (whole ? whole : "") + "½" : String(whole); }

function teamNames(ids: string[], rosterById: Record<string, any>) {
  return ids.map((id) => rosterById[id]?.name?.split(" ")[0] || "—").join(" / ") || "—";
}

function MatchRow({ mt, state, result, rosterById, onOpen, mine }: any) {
  const a = teamNames(mt.sideA, rosterById), b = teamNames(mt.sideB, rosterById);
  const lead = result.leader;
  const statusCls = result.final ? "fin" : result.holesPlayed ? "live" : "idle";
  return (
    <button className={`cup-match ${statusCls} ${mine ? "mine" : ""}`} onClick={onOpen}>
      <span className="cm-accent" style={{ background: lead ? state.teams[lead].color : "var(--line)" }} />
      <div className="cm-sides">
        <span className={`mrow-side ${lead === "A" ? "win" : result.final && lead !== "A" ? "lose" : ""}`} style={{ color: lead === "A" ? state.teams.A.color : undefined }}>{a}</span>
        <span className="cm-v">v</span>
        <span className={`mrow-side ${lead === "B" ? "win" : result.final && lead !== "B" ? "lose" : ""}`} style={{ color: lead === "B" ? state.teams.B.color : undefined }}>{b}</span>
      </div>
      <div className={`cm-status ${statusCls}`}>{statusCls === "live" && <span className="cm-pulse" />}{result.label === "—" ? "—" : teamify(result.label, state.teams)}</div>
    </button>
  );
}

/* ------------------------------------------------------------------ Match scorecard (horizontal, matches a regular round) */
function MatchScorecard({ state, mt, result, rosterById, meId, canEditKey, onEdit, readOnlyNote, cellStatus }: any) {
  const snap = courseForSession(state, mt.sessionId);
  const holes = snap.holes;
  const sis: number[] = holes.map((h: any) => h.si);
  const { method, hcpOf } = matchInputs(state, mt, rosterById);
  const teamBall = isTeamBall(mt.format);
  const mySide: "A" | "B" = mt.sideA.includes(meId) ? "A" : mt.sideB.includes(meId) ? "B" : "A";

  // Rows: team sides for a team ball, else every player grouped by side. The engine's frozen inputs
  // drive handicap strokes and net — no separate scoring math here.
  type Row = { key: string; name: string; side: "A" | "B"; strokes: number[]; gross: (number | null)[]; isMe: boolean; playerId?: string };
  let rows: Row[] = [];
  const stk = matchStrokes(state, mt, rosterById); // CUP9: the engine's own allocation (versioned calc)
  void hcpOf; void sis;
  if (teamBall) {
    rows = [
      { key: "A", name: shortTeam(state.teams.A.name), side: "A", strokes: stk.A || [], gross: mt.scores["A"] || [], isMe: mySide === "A" },
      { key: "B", name: shortTeam(state.teams.B.name), side: "B", strokes: stk.B || [], gross: mt.scores["B"] || [], isMe: mySide === "B" },
    ];
  } else {
    const everyone = [...mt.sideA, ...mt.sideB];
    rows = everyone.map((id: string): Row => ({ key: id, playerId: id, name: rosterById[id]?.name?.split(" ")[0] || "—", side: mt.sideA.includes(id) ? "A" : "B", strokes: stk[id] || [], gross: mt.scores[id] || [], isMe: id === meId }));
  }
  // The viewer's side first, and the viewer's own row first within it.
  rows.sort((a, b) => (a.side === mySide ? 0 : 1) - (b.side === mySide ? 0 : 1) || (b.isMe ? 1 : 0) - (a.isMe ? 1 : 0));

  const net = (r: Row, i: number) => { const g = r.gross[i]; return g == null ? null : g - (r.strokes[i] || 0); };
  // Four-Ball: which net(s) were the side's counting score on each hole (both, on a tie).
  const countAt = (i: number) => {
    const set = new Set<string>();
    (["A", "B"] as const).forEach((side) => {
      const rs = rows.filter((r) => r.side === side);
      if (rs.length <= 1) return;
      let best = Infinity; rs.forEach((r) => { const nv = net(r, i); if (nv != null && nv < best) best = nv; });
      if (best < Infinity) rs.forEach((r) => { if (net(r, i) === best) set.add(r.key); });
    });
    return set;
  };
  const anyStats = !teamBall && rows.some((r) => r.playerId && mt.stats && Object.keys(mt.stats[r.playerId] || {}).length);
  const showStats = !teamBall && (!!state.statsOn || anyStats);

  return (
    <div className="panel cup-panel">
      {readOnlyNote && <p className="mv-cardnote">{readOnlyNote}</p>}
      <Scorecard
        caption={<><b>{snap.name}</b>{` · ${holes.length} holes · `}{result.statusShort === "Not started" ? "not started" : teamify(result.statusShort, state.teams)}</>}
        holeNums={holes.map((h: any) => h.num)} pars={holes.map((h: any) => h.par)} yards={holes.map((h: any) => h.yards ?? null)} sis={sis}
        showNet={method !== "gross"} rowLabel={teamBall ? "team" : "golfer"}
        players={rows.map((r) => ({
          key: r.key, name: r.name, isMe: r.isMe, canEdit: !!onEdit && !!canEditKey?.(r.key), accent: state.teams[r.side].color,
          sub: teamBall ? undefined : state.teams[r.side].name,
          scores: holes.map((_: any, i: number) => r.gross[i] ?? null),
          pops: method !== "gross" ? holes.map((_: any, i: number) => r.strokes[i] || 0) : undefined,
          emphasis: !teamBall && mt.format === "fourball" ? holes.map((_: any, i: number) => countAt(i).has(r.key)) : undefined,
          cellStatus: cellStatus ? (hi: number) => cellStatus(r.key, hi) : undefined,
        }))}
        onCellActivate={onEdit ? (pi: number, hi: number) => onEdit(rows[pi].key, hi) : undefined}
        extraRows={[{ label: "Match", cell: (i: number) => { const res = result.holeResults[i]; return res === "A" || res === "B" ? <span className="sc-win" style={{ background: state.teams[res].color }}>{shortTeam(state.teams[res].name)}</span> : res === "halve" ? "H" : "–"; } }]}
      />
      {!teamBall && mt.format === "fourball" && <p className="foot">Underlined score = the ball that counted for the side (net).</p>}
      {mt.frozenLegacy && <p className="foot">Handicaps here were reconstructed (not stored when this was played).</p>}

      {showStats && (
        <ScorecardStats rows={rows.map((r) => { const s = matchStatSummary(mt, r.playerId!, holes); return {
          key: r.key, name: r.name, isMe: r.isMe,
          fw: s.fwAtt ? `${s.fwHit}/${s.fwAtt}` : "–", gir: s.girElig ? `${s.girC}/${s.girElig}` : "–", putts: s.puttsN ? String(s.putts) : "–",
        }; })} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Player "My Cup" landing */
/* ------------------------------------------------------------------ Setup (role-aware) */
function CupSetup(props: any) {
  // Commissioner gets the full console; a captain gets only their draft/team view; nobody else
  // reaches this (the Setup tab is hidden for ordinary players).
  return props.isAdmin ? <CommissionerSetup {...props} /> : <CaptainSetup {...props} />;
}

// What a captain sees: their squad, and — when the commissioner has chosen a draft — the board to
// pick their team when it's their turn. No course, sessions, or settings.
function CaptainSetup({ state, send, captainTeam, meId }: any) {
  const team = state.teams[captainTeam];
  return (
    <div className="panel cup-panel">
      <div className="cup-sub"><Crown size={14} /> You're captain of <b style={{ color: team.color, marginLeft: 4 }}>{team.name}</b></div>
      {state.teamMode === "draft" ? (
        <DraftPanel state={state} send={send} isAdmin={false} captainTeam={captainTeam} meId={meId} />
      ) : (
        <p className="hint" style={{ textAlign: "center" }}>The commissioner is setting the teams.</p>
      )}
      <TeamColumns state={state} />
    </div>
  );
}

// What the commissioner sees: a readiness checklist — each item shows done / still-to-do and opens
// its editor inline. Starts expanded on the first incomplete step.
function CommissionerSetup({ code, state, send, meId, onInvite, lastAck, onOpenMatch, onSeats, ops, del }: any) {
  const unassigned = state.roster.filter((p: any) => !p.team);
  const draftMode = state.teamMode === "draft";
  // Manual A/B buttons are available except while a draft is actively on the clock — so the
  // commissioner can still place a late joiner before the draft starts or after it finishes.
  const canManualAssign = !draftMode || !state.draft.turn;
  const final = !!state.finalizedAt;
  const rosterCount = state.roster.length;
  const noHcps = state.roster.filter(hcpUndecided).length;
  const [hcpOpen, setHcpOpen] = useState(false);

  // WS-B: one model for the checklist (lib/cupState setupSteps — the same one the hub's next-action card uses);
  // only "Event settings" (always valid: it has defaults) is added here.
  const defCourse = state.defaultCourseId && state.courses?.[state.defaultCourseId] ? state.courses[state.defaultCourseId] : state.course;
  const ICON: Record<string, any> = { course: <MapPin size={14} />, teams: <Users size={14} />, schedule: <Flag size={14} />, live: <Play size={14} />, finalize: <Lock size={14} /> };
  const items = [
    { key: "event", icon: <Trophy size={14} />, label: "Event settings", done: true, status: `${SCORINGS.find((s) => s.id === (state.scoring || "match"))!.label} · ${METHODS.find((m) => m.id === state.method)?.label || "handicaps"}` },
    { key: "commish", icon: <Shield size={14} />, label: "Commissioners", done: true, status: commishStatus(state) }, // [COMMISH]
    ...setupSteps(state).map((x) => ({ key: x.key, icon: ICON[x.key], label: x.label, done: x.done,
      status: x.key === "course" && x.done ? `${defCourse.name} · ${defCourse.teeName ? defCourse.teeName + " tees · " : ""}${defCourse.holes.length} holes` : x.status })),
  ];
  const [open, setOpen] = useState<string>(final ? "finalize" : items.find((i) => !i.done)?.key || "event");
  // Balance by handicap: place each waiting golfer (best first) on the side with fewer players, else on the
  // side whose total handicap is higher (the weaker side gets the better player).
  const balance = () => {
    const known = state.roster.filter((p: any) => !hcpUnset(p)), avg = known.length ? known.reduce((n: number, p: any) => n + (Number(p.hcp) || 0), 0) / known.length : 0;
    const hOf = (p: any) => (hcpUnset(p) ? avg : Number(p.hcp) || 0); // a golfer with no handicap counts as the field's average, not as scratch
    const tally = { A: { n: 0, h: 0 }, B: { n: 0, h: 0 } } as Record<"A" | "B", { n: number; h: number }>;
    for (const p of state.roster) if (p.team === "A" || p.team === "B") { tally[p.team as "A" | "B"].n++; tally[p.team as "A" | "B"].h += hOf(p); }
    for (const p of [...unassigned].sort((a: any, b: any) => hOf(a) - hOf(b))) {
      const side: "A" | "B" = tally.A.n !== tally.B.n ? (tally.A.n < tally.B.n ? "A" : "B") : tally.A.h >= tally.B.h ? "A" : "B";
      tally[side].n++; tally[side].h += hOf(p);
      send({ type: "rosterUpdate", id: p.id, team: side });
    }
  };

  const section = (key: string) => {
    if (key === "event") return (
      <>
        <label className="field"><span>Date</span><input type="date" className="pl-in" value={state.date || ""} onChange={(e) => send({ type: "meta", date: e.target.value || null })} data-testid="cup-date" /></label>{/* P14-C: golfers in this Cup see it in Schedule */}
        <div className="cup-sub"><Trophy size={14} /> Scoring</div>
        <div className="cup-modeseg">
          {SCORINGS.map((s) => <button key={s.id} className={(state.scoring || "match") === s.id ? "on" : ""} onClick={() => send({ type: "meta", scoring: s.id })}>{s.label}</button>)}
        </div>
        <p className="hint" style={{ margin: "6px 2px 0" }}>{SCORINGS.find((s) => s.id === (state.scoring || "match"))!.sub}.</p>
        <div className="cup-sub" style={{ marginTop: 16 }}><Shield size={14} /> Holders</div>
        <HolderPicker state={state} send={send} />
        <div className="cup-sub" style={{ marginTop: 16 }}><Users size={14} /> Handicaps</div>
        <div className="cup-methods">
          {METHODS.map((m) => <button key={m.id} className={`cup-method ${state.method === m.id ? "on" : ""}`} onClick={() => send({ type: "meta", method: m.id })}><b>{m.label}</b><em>{m.sub}</em></button>)}
        </div>
        {state.method !== "gross" && <p className="hint cup9-whs" style={{ margin: "6px 2px 0" }} data-testid="cup9-whs">WHS Appendix C: singles 100%, four-ball 90%, foursomes 50%, scramble 35/15, from each golfer's course handicap. Strokes lock at a match's first score.</p>}{/* CUP9 */}
        <div className="cup-sub" style={{ marginTop: 16 }}><Target size={14} /> Player stats</div>
        <div className="cup-modeseg">
          <button className={!state.statsOn ? "on" : ""} onClick={() => send({ type: "meta", statsOn: false })}>Off</button>
          <button className={state.statsOn ? "on" : ""} onClick={() => send({ type: "meta", statsOn: true })}>Track putts &amp; fairways</button>
        </div>
        {state.statsOn && (
          <>
            <div className="cup-modeseg" style={{ marginTop: 8 }}>
              <button className={(state.statEntryMode || "personal") === "personal" ? "on" : ""} onClick={() => send({ type: "meta", statEntryMode: "personal" })}>Each logs their own</button>
              <button className={state.statEntryMode === "group" ? "on" : ""} onClick={() => send({ type: "meta", statEntryMode: "group" })}>Anyone in the match</button>
            </div>
          </>
        )}
      </>
    );
    if (key === "commish") return <CupCommish code={code} state={state} />; // [COMMISH]
    if (key === "live") return (<>
      {noHcps > 0 && state.method !== "gross" && <p className="hint hcp-warn">{noHcps} {noHcps === 1 ? "golfer has" : "golfers have"} no handicap. Their matches have no result until you decide. <button className="linkbtn" onClick={() => setHcpOpen(true)}>Set {noHcps === 1 ? "it" : "them"}</button></p>}
      <StartMonitor state={state} send={send} onOpenMatch={onOpenMatch} />
    </>);
    if (key === "finalize") return <FinalizeCup state={state} send={send} lastAck={lastAck} ops={ops} />;   // CUP3 ops: corrections go through the durable queue
    if (key === "course") return (
      <>
        <CoursePicker state={state} send={send} />
        <p className="hint" style={{ margin: "6px 2px 0" }}>Used by every session unless you set another course on it.</p>
      </>
    );
    if (key === "teams") return (
      <>
        <div className="cup-sub"><Crown size={14} /> Captains</div>
        <CaptainPicker state={state} send={send} />
        <div className="cup-sub" style={{ marginTop: 16 }}><Users size={14} /> How teams are picked</div>
        <div className="cup-modeseg">
          <button className={!draftMode ? "on" : ""} onClick={() => send({ type: "teamMode", mode: "assign" })}>I assign teams</button>
          <button className={draftMode ? "on" : ""} onClick={() => send({ type: "teamMode", mode: "draft" })}>Captains draft</button>
        </div>
        {draftMode && <DraftPanel state={state} send={send} isAdmin={true} captainTeam={null} meId={meId} />}
        <div className="cup-sub" style={{ marginTop: 16 }}><Flag size={14} /> Players &amp; teams</div>
        <div className="wsb-teamacts">
          {(state.roster || []).length < CUP_ROSTER_MAX && <button className="addgolfers cup-invite" onClick={onInvite}><UserPlus size={16} strokeWidth={2.2} /> Invite golfers</button>}
          {rosterCount > 0 && <button className="wsb-seatsbtn" onClick={onSeats}><Smartphone size={15} aria-hidden="true" /> Seats &amp; devices</button>}
          {rosterCount > 0 && <button className="cup-hcps" data-testid="cup-hcps" onClick={() => setHcpOpen(true)}>Handicaps{noHcps > 0 && <em className="hcp-none">{noHcps} not set</em>}</button>}
        </div>
        {state.teamMode === "draft" && !!state.draft?.turn && <p className="hint" style={{ margin: "6px 2px 0" }}>Golfers you add go into the draft pool.</p>}
        <TeamColumns state={state} send={send} />
        {unassigned.length > 0 && (
          <div className="cup-unassigned">
            {draftMode && state.draft.turn ? (
              <span className="cu-lbl">Still in the draft pool — captains are picking above.</span>
            ) : draftMode && state.draft.started ? (
              <span className="cu-lbl">Joined after the draft — drop them on a team:</span>
            ) : draftMode ? (
              <span className="cu-lbl">Waiting in the pool — start the draft above, or drop them on a team:</span>
            ) : (
              <span className="cu-lbl">Tap to assign a team:</span>
            )}
            {canManualAssign && unassigned.length > 1 && <button className="linkbtn wsb-balance" onClick={balance}>Balance by handicap</button>}
            {unassigned.map((p: any) => (
              <div key={p.id} className="cu-p">
                <span>{p.name} <em>{hcpText(p)}</em></span>
                <div className="cu-btns">
                  {canManualAssign && <button style={{ background: state.teams.A.color }} aria-label={`Assign ${p.name} to ${state.teams.A.name}`} onClick={() => send({ type: "rosterUpdate", id: p.id, team: "A" })}>{teamPairLabels(state.teams.A.name, state.teams.B.name).A}</button>}
                  {canManualAssign && <button style={{ background: state.teams.B.color }} aria-label={`Assign ${p.name} to ${state.teams.B.name}`} onClick={() => send({ type: "rosterUpdate", id: p.id, team: "B" })}>{teamPairLabels(state.teams.A.name, state.teams.B.name).B}</button>}
                  <button className="cu-x" aria-label={`Remove ${p.name} from the Cup`} onClick={async () => { if (await askConfirm(`Remove ${p.name} from this Cup? They can be invited again later.`, { title: "Remove golfer", confirmLabel: "Remove", danger: true })) send({ type: "rosterRemove", id: p.id }); }}><X size={16} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
        {rosterCount === 0 && <p className="hint" style={{ marginTop: 8 }}>No golfers yet. Only golfers you invite can join.</p>}
      </>
    );
    return (
      <>
        {state.sessions.map((s: any) => <SessionEditor key={s.id} s={s} state={state} send={send} />)}
        <AddSession send={send} state={state} />
      </>
    );
  };

  return (
    <div className="panel cup-panel">
      {hcpOpen && <CupHandicaps players={state.roster} send={send} onClose={() => setHcpOpen(false)} />}
      <SetupProgress state={state} />
      {final && <div className="wsb-final" role="note"><Lock size={15} aria-hidden="true" /><span>The Cup is final. Settings, roster, seats and pairings are locked. You can still correct a result (with a reason, shown in the audit trail) or reopen the Cup.</span></div>}
      {items.map((it) => (
        <div key={it.key} className={`cup-check ${open === it.key ? "open" : ""} ${final && it.key !== "finalize" && it.key !== "commish" ? "wsb-locked" : ""}`}>
          <button className="cuc-head" aria-disabled={final && it.key !== "finalize" && it.key !== "commish"} onClick={() => { if (final && it.key !== "finalize" && it.key !== "commish") return; setOpen(open === it.key ? "" : it.key); }}>
            <span className={`cuc-mark ${it.done ? "done" : "todo"}`}>{it.done ? <Check size={13} /> : null}</span>
            <span className="cuc-label">{it.icon} {it.label}</span>
            <span className="cuc-status">{it.status}</span>
            <ChevronRight size={16} className="cuc-chev" />
          </button>
          {open === it.key && <div className="cuc-body">{section(it.key)}</div>}
        </div>
      ))}
      {del && <DeleteComp comp={del} final={final || !!(state as any).officialAt} name={state.name} onDeleted={() => { if (!backToCourseMgmt()) location.hash = "#/cup"; }} />}
    </div>
  );
}

// R-SHARED-2 — roster entry is commissioner-only, by invite (owner decision). ONE "Invite golfers" sheet
// carries every route:
//   • In the app — the SAME shared Add Golfers picker everyday Home uses (friends, recent partners, exact
//     @username, guests) plus the Cup's rules (handicap, side). The commissioner adding them IS the
//     in-app invite: account golfers keep their account id ("acct_<id>"), so they are recognized the
//     moment they open the Cup on their own phone. No scoring credential is created here (see rosterAdd).
//   • Text (sms:, plus the native share sheet where the device has one), Email (mailto:, the golfer's
//     own mail app — no server email), QR code (scan on the first tee) and Copy link — all carry the
//     Cup's reusable invite link. "Reset link" revokes every link/QR already sent.
const CUP_ROSTER_MAX = 64;
function CupInvite({ open, onClose, state, send, code, token, conn, denied }: any) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const src = useGolferSources(pickerOpen);
  const sheetRef = useRef<HTMLDivElement>(null);
  // Fetch (or mint) the invite whenever the sheet opens on a live connection.
  useEffect(() => { if (open && conn === "online") send({ type: "inviteGet" }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open, conn]);
  // WS-H — focus restoration: remember the opener (header "Invite" / setup step button) and return focus to it
  // when the sheet closes, instead of dropping keyboard/screen-reader users at the top of the document.
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) {
      setConfirmReset(false);
      const el = openerRef.current; openerRef.current = null;
      if (el) setTimeout(() => { if (document.contains(el)) el.focus(); }, 0);
    } else {
      const a = document.activeElement as HTMLElement | null; openerRef.current = a && a !== document.body ? a : null;
      setTimeout(() => sheetRef.current?.querySelector<HTMLElement>(".ci-app")?.focus(), 60);
    }
  }, [open]);
  // MODAL9 — shared overlay contract (Back closes, Escape for the topmost overlay only).
  useOverlay({ open: open && !pickerOpen, onClose: () => onClose(), panel: sheetRef, trapFocus: false });

  const draftLive = state.teamMode === "draft" && !!state.draft?.turn;
  const existingKeys = useMemo(() => {
    const k = new Set<string>();
    for (const p of state.roster || []) k.add(String(p.id).startsWith("acct_") ? acctKey(String(p.id).slice(5)) : nameKey(p.name || ""));
    return k;
  }, [state.roster]);
  const sides = useMemo(() => draftLive ? undefined : [
    { id: "none", label: "Unassigned" },
    { id: "A", label: state.teams.A.name, color: state.teams.A.color },
    { id: "B", label: state.teams.B.name, color: state.teams.B.color },
  ], [draftLive, state.teams.A.name, state.teams.A.color, state.teams.B.name, state.teams.B.color]);
  const room = Math.max(0, Math.min(24, CUP_ROSTER_MAX - (state.roster || []).length));
  const onConfirm = (picks: PickedGolfer[], side?: string) => {
    const team = side === "A" || side === "B" ? side : null;
    const ok = send({ type: "rosterAdd", players: picks.map((p) => ({ name: p.name, acctId: p.acctId, hcp: p.hcp ? Number(p.hcp) : null, team })) });
    return ok ? true : "Not saved — you're offline. Reconnect and try again.";
  };

  const url = token ? cupInviteUrl(code, token) : "";

  return (
    <>
      {open && !pickerOpen && (
        <div className="modal ag-modal" onClick={onClose} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
          <div className="sheet ag-sheet ci-sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-label="Invite and share" onClick={(e) => e.stopPropagation()}>
            <div className="ag-head">
              <h3>Invite &amp; share</h3>
              <button className="ag-x" onClick={onClose} aria-label="Close"><X size={20} /></button>
            </div>
            <p className="ci-lead">Only golfers you invite can join this Cup.</p>

            <button className="ci-app cup-addgolfers" onClick={() => setPickerOpen(true)} disabled={room === 0}>
              <span className="ci-ico"><Users size={18} /></span>
              <span className="ci-tx"><b>Add from the app</b><em>{room === 0 ? "The roster is full" : "Friends, recent partners or @username — added right away"}</em></span>
              <ChevronRight size={18} className="ci-chev" />
            </button>

            <div className="ag-lbl ci-lbl">Or send your invite link</div>
            {denied ? <div className="ag-err" role="alert">{denied}</div>
              : !url ? <div className="ci-wait">{conn === "online" ? <><span className="spin xs" /> Getting your invite link…</> : "Connect to the internet to get your invite link."}</div>
              : (
                <>
                  <InviteQr value={url} title={`Join ${state.name}`} caption="Scan to join — great on the first tee" />
                  <InviteActions url={url} title={`Join ${state.name}`} text={`You're invited to play in ${state.name} on GS2. Tap to join:`} />{/* P13-H: the shared invitation controls */}
                  <InviteCode to={`#/cup/${code}?invite=${token}`} />
                  <div className="ci-foot">
                    {!confirmReset
                      ? <><span>Anyone with this link can join until you reset it.</span><button className="linkbtn ci-reset" onClick={() => setConfirmReset(true)}>Reset link</button></>
                      : <><span>Links and QR codes already sent will stop working.</span><button className="linkbtn ci-reset-go" onClick={() => { send({ type: "inviteReset" }); setConfirmReset(false); }}>Reset now</button><button className="linkbtn ci-reset-no" onClick={() => setConfirmReset(false)}>Keep</button></>}
                  </div>
                </>
              )}
            <BoardShare code={code} name={state.name} />{/* [CLEAN8] watch-only board link + Cup code, in the same sheet */}
          </div>
        </div>
      )}
      <AddGolfers open={open && pickerOpen} onClose={() => { setPickerOpen(false); onClose(); }} onConfirm={onConfirm}
        friends={src.friends} recent={src.recent} signedIn={src.signedIn} existingKeys={existingKeys} maxAdd={room}
        sides={sides} defaultSide="none" fullNote="That's the most you can add to this Cup at once." />
    </>
  );
}

// Read-only (or commissioner-editable) team columns, with a crown on each captain.
function TeamColumns({ state, send }: any) {
  return (
    <>
      {(["A", "B"] as const).map((side) => {
        const members = state.roster.filter((p: any) => p.team === side);
        return (
          <div key={side} className="cup-roster-team">
            <div className="crt-h" style={{ color: state.teams[side].color }}>{state.teams[side].name}</div>
            <div className="crt-list">
              {members.map((p: any) => {
                const isCap = state.captains?.[side] === p.id;
                return (
                  <div key={p.id} className="crt-p">
                    <span>{isCap && <Crown size={12} className="crt-crown" />}{p.name}<em>{hcpText(p)}</em></span>
                    {send && !isCap && <button onClick={() => send({ type: "rosterUpdate", id: p.id, team: null })} aria-label="unassign"><X size={13} /></button>}
                  </div>
                );
              })}
              {members.length === 0 && <span className="crt-empty">—</span>}
            </div>
          </div>
        );
      })}
    </>
  );
}

// P3 — the commissioner chooses each course EXPLICITLY through the ONE shared course picker (sheet variant,
// competition purpose): course, layout (Full 18 / Front 9 / Back 9 / nines) and tee, with per-tee yardage, par
// and rating/slope, a structural card check and a card-vs-map check. Replaces the Cup-only search box that
// silently took the catalog's default card (whichever tee the latest everyday round had saved — Hole 8).
// The snapshot records catalog id + version, layout, tee, hole ids, par, SI, yardages, rating/slope and the
// validation result; CupEvent keeps snapshots immutable (a locked session is never re-pointed).
function cupCourseFromPick(p: CoursePick): any {
  const holes = p.holeNums.map((num, i) => ({ num, par: p.pars ? p.pars[i] : null, si: p.si ? p.si[i] : null, yards: p.yards && typeof p.yards[i] === "number" ? p.yards[i] : undefined }));
  return {
    catalogCourseId: p.id, catalogVersion: p.version, name: p.name, where: p.where || "", lat: p.lat ?? null, lng: p.lng ?? null,
    holes, teeName: p.teeName || null, layout: p.layout, nines: p.nines || null, rating: p.rating ?? null, slope: p.slope ?? null, qa: p.qa || null, ...(p.teeCategory ? { teeCategory: p.teeCategory } : {}),
  };
}
// One line describing a snapshot's selection: "Blue tees · 6,486 yds · Par 72 · 71.2/129 · 18 holes".
function cupCourseLine(c: any): string {
  if (!c) return "";
  const hs = c.holes || [];
  const par = hs.length && hs.every((h: any) => Number.isInteger(h.par)) ? hs.reduce((a: number, h: any) => a + h.par, 0) : null;
  const yds = c.teeTotal || (hs.length && hs.every((h: any) => Number(h.yards) > 0) ? hs.reduce((a: number, h: any) => a + Number(h.yards), 0) : null);
  const lay = c.layout === "front9" ? "Front 9" : c.layout === "back9" ? "Back 9" : c.layout === "nines" && Array.isArray(c.nines) ? c.nines.join(" + ") : `${hs.length} holes`;
  return [c.teeName ? `${c.teeName} tees${c.teeCategory ? ` (${catLabel(c.teeCategory)} card)` : ""}` : "tee not recorded", yds ? `${Number(yds).toLocaleString()} yds` : null, par ? `Par ${par}` : null, c.rating != null && c.slope != null ? `${c.rating}/${c.slope}` : null, lay].filter(Boolean).join(" · ");
}
function CourseSearchBox({ onPicked, onCancel, title }: any) {
  return <SharedCoursePicker open purpose="competition" title={title || "Choose course & tees"} onClose={onCancel} onPick={(p: CoursePick) => onPicked(cupCourseFromPick(p))} />;
}

// Commissioner sets the Cup's default course.
function CoursePicker({ state, send }: any) {
  const [editing, setEditing] = useState(false);
  const cur = state.defaultCourseId && state.courses?.[state.defaultCourseId] ? state.courses[state.defaultCourseId] : state.course;
  const isDemo = !cur || cur.name === "Demo Course";
  return (
    <div className="cup-course">
      {editing && <CourseSearchBox title="Cup default course & tees" onCancel={() => setEditing(false)} onPicked={(c: any) => { send({ type: "addCourse", setDefault: true, course: c }); setEditing(false); }} />}
      <div className="cc-cur">
        <div>
          <b>{cur?.name || "No course set"}</b>{cur?.where ? <em>{cur.where}</em> : null}
          {cur?.holes && !isDemo ? <span className="cc-holes">{cupCourseLine(cur)}</span> : null}
          {isDemo && <span className="cc-demo">placeholder par-72 — set the real course</span>}
        </div>
        <button className="linkbtn" onClick={() => setEditing(true)}>{isDemo ? "Choose" : "Change"}</button>
      </div>
      {!isDemo && <CourseCardCheck state={state} snapshotId={state.defaultCourseId || null} send={send} isAdmin /> /* PAR9 */}
    </div>
  );
}

// Per-session course: inherit the Cup default, or override with a different course. Locked once the
// session has scores (so the scoring inputs can't shift under a finished match).
function SessionCourseRow({ s, state, send }: any) {
  const [editing, setEditing] = useState(false);
  const snap = courseForSession(state, s.id);
  const inherited = !s.courseId;
  const locked = !!s.courseLockedAt;
  return (
    <div className="cup-sesscourse">
      {editing && <CourseSearchBox title={`${s.name}: course & tees`} onCancel={() => setEditing(false)} onPicked={(c: any) => { send({ type: "addCourse", sessionId: s.id, course: c }); setEditing(false); }} />}
      <div className="csc-info">
        <MapPin size={12} /> <b>{snap.name}</b> <span className="csc-line">· {cupCourseLine(snap)}</span>
        {inherited ? <em className="csc-tag">default</em> : <em className="csc-tag override">override</em>}
        {locked && <em className="csc-tag locked">locked · scores in</em>}
      </div>
      {!inherited && <CourseCardCheck state={state} snapshotId={s.courseId} send={send} isAdmin />} {/* PAR9 — inherited sessions show it on the Cup default */}
      {!locked && (
        <div className="csc-btns">
          <button className="linkbtn" onClick={() => setEditing(true)}>Change course &amp; tees</button>
          {!inherited && <button className="linkbtn" onClick={() => send({ type: "setSessionCourse", sessionId: s.id, courseId: null })}>Use default</button>}
        </div>
      )}
    </div>
  );
}

// Commissioner sets each team's captain from the people who've joined.
function CaptainPicker({ state, send }: any) {
  return (
    <div className="cup-caps">
      {(["A", "B"] as const).map((side) => (
        <div key={side} className="cap-row">
          <span className="cap-team" style={{ color: state.teams[side].color }}><Crown size={13} /> {state.teams[side].name}</span>
          <select className="cup-sel" value={state.captains?.[side] || ""} onChange={(e) => send({ type: "setCaptain", team: side, id: e.target.value || null })}>
            <option value="">— pick captain —</option>
            {state.roster.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      ))}
      {state.roster.length === 0 && <p className="hint">No golfers yet.</p>}
    </div>
  );
}

// The draft board. Straight alternating A,B,A,B; the DO enforces who may pick and when.
function DraftPanel({ state, send, isAdmin, captainTeam, meId }: any) {
  const { teams, captains, draft } = state;
  const pool = state.roster.filter((p: any) => !p.team);
  const turn = draft.turn as ("A" | "B" | null);
  const bothCaps = captains?.A && captains?.B;
  const myTurn = !!turn && (isAdmin || captainTeam === turn);
  const nameOf = (id: string) => state.roster.find((p: any) => p.id === id)?.name?.split(" ")[0] || "—";

  return (
    <div className="cup-draft">
      {isAdmin && !draft.started && (
        <div className="cd-setup">
          <div className="cd-first"><span>First pick</span>
            {(["A", "B"] as const).map((s) => (
              <button key={s} className={`cd-firstbtn ${draft.first === s ? "on" : ""}`} style={draft.first === s ? { background: teams[s].color, borderColor: teams[s].color, color: "#fff" } : { borderColor: teams[s].color, color: teams[s].color }} onClick={() => send({ type: "draftFirst", team: s })}>{teams[s].name.split(" ")[0]}</button>
            ))}
          </div>
          <button className="primary" disabled={!bothCaps} onClick={() => send({ type: "draftStart" })}>{bothCaps ? "Start the draft" : "Set both captains first"}</button>
        </div>
      )}

      {draft.started && turn && (
        <div className="cd-turn" style={{ borderColor: teams[turn].color }}>
          <span className="cd-dot" style={{ background: teams[turn].color }} />
          <span><b style={{ color: teams[turn].color }}>{teams[turn].name}</b> on the clock — {nameOf(captains[turn])} picks{myTurn ? " · your pick" : ""}</span>
        </div>
      )}
      {draft.started && !turn && <div className="cd-done"><Check size={15} /> Draft complete — every player is on a team.</div>}

      {pool.length > 0 && (
        <div className="cd-pool">
          <span className="cd-poollbl">In the pool ({pool.length})</span>
          <div className="cd-chips">
            {pool.map((p: any) => (
              <button key={p.id} className={`cd-chip ${myTurn ? "pick" : ""}`} disabled={!myTurn} onClick={() => myTurn && send({ type: "draftPick", playerId: p.id })}>
                {p.name}<em>{hcpText(p)}</em>
              </button>
            ))}
          </div>
          {draft.started && turn && !myTurn && <p className="hint" style={{ marginTop: 6 }}>Waiting for {teams[turn].name} to pick.</p>}
          {!draft.started && !isAdmin && <p className="hint" style={{ marginTop: 6 }}>Waiting for the commissioner to start the draft.</p>}
        </div>
      )}

      {isAdmin && draft.started && <button className="linkbtn" style={{ marginTop: 8 }} onClick={() => send({ type: "draftReset" })}>Reset draft</button>}
    </div>
  );
}

function AddSession({ send, state }: any) {
  const [name, setName] = useState(""); const [format, setFormat] = useState<Format>("fourball"); const [open, setOpen] = useState(!state.sessions.length);
  // WS-B: the name is optional — GS2 names it from the format ("Four-Ball", "Four-Ball 2", …).
  const same = state.sessions.filter((x: any) => x.format === format).length;
  const auto = fmtLabel(format) + (same ? ` ${same + 1}` : "");
  if (!open) return <button className="linkbtn" style={{ marginTop: 6 }} onClick={() => setOpen(true)}>+ Add a session</button>;
  return (
    <div className="cup-addsess">
      <div className="cup-fmt-grid">
        {FORMATS.map((f) => <button key={f.id} className={`cup-fmt ${format === f.id ? "on" : ""}`} onClick={() => setFormat(f.id)}><b>{f.label}</b><em>{f.sub}</em></button>)}
      </div>
      <input className="dash-pw" style={{ margin: "8px 0" }} value={name} onChange={(e) => setName(e.target.value)} placeholder={`Name (optional) — "${auto}"`} aria-label="Session name" />
      <div className="pf-coderow">
        <button className="primary" style={{ flex: 1 }} onClick={() => { send({ type: "sessionAdd", name: name.trim() || auto, format }); setName(""); setOpen(false); }}>Add {name.trim() || auto}</button>
        {state.sessions.length > 0 && <button className="linkbtn" onClick={() => setOpen(false)}>Cancel</button>}
      </div>
    </div>
  );
}

function SessionEditor({ s, state, send }: any) {
  const ms = state.matches.filter((m: any) => m.sessionId === s.id);
  const [adding, setAdding] = useState(false);
  const twoPer = s.format !== "singles";
  const per = twoPer ? 2 : 1;
  const [a1, setA1] = useState(""); const [a2, setA2] = useState(""); const [b1, setB1] = useState(""); const [b2, setB2] = useState("");
  // WS-B: a golfer plays one match per session (the server enforces it) — only unpaired golfers are offered.
  const booked = new Set<string>(ms.flatMap((m: any) => [...m.sideA, ...m.sideB]));
  const byHcp = (a: any, b: any) => +hcpUnset(a) - +hcpUnset(b) || (a.hcp ?? 0) - (b.hcp ?? 0);
  const teamA = state.roster.filter((p: any) => p.team === "A" && !booked.has(p.id)).sort(byHcp);
  const teamB = state.roster.filter((p: any) => p.team === "B" && !booked.has(p.id)).sort(byHcp);
  const byId = Object.fromEntries(state.roster.map((p: any) => [p.id, p]));
  const scored = ms.some((m: any) => Object.values(m.scores || {}).some((a: any) => Array.isArray(a) && a.some((v) => v != null)));
  const sideA = [a1, twoPer ? a2 : ""].filter(Boolean);
  const sideB = [b1, twoPer ? b2 : ""].filter(Boolean);
  const valid = sideA.length === per && sideB.length === per && new Set(sideA).size === per && new Set(sideB).size === per;
  const addMatch = () => {
    if (!valid) return;
    send({ type: "matchAdd", sessionId: s.id, sideA, sideB });
    setA1(""); setA2(""); setB1(""); setB2(""); setAdding(false);
  };
  // Pair the rest by handicap order (best v best …). The commissioner can remove any pairing and redo it.
  const autoCount = Math.min(Math.floor(teamA.length / per), Math.floor(teamB.length / per));
  const autoPair = () => { for (let k = 0; k < autoCount; k++) send({ type: "matchAdd", sessionId: s.id, sideA: teamA.slice(k * per, k * per + per).map((p: any) => p.id), sideB: teamB.slice(k * per, k * per + per).map((p: any) => p.id) }); };
  const sel = (val: string, set: (v: string) => void, team: any[], other: string, label: string) => (
    <select className="cup-sel" value={val} onChange={(e) => set(e.target.value)} aria-label={label}>
      <option value="">—</option>
      {team.filter((p: any) => p.id !== other).map((p: any) => <option key={p.id} value={p.id}>{p.name} ({hcpText(p, "no handicap")})</option>)}
    </select>
  );
  const hasScore = (m: any) => Object.values(m.scores || {}).some((a: any) => Array.isArray(a) && a.some((v) => v != null));
  return (
    <div className="cup-sess-ed">
      <div className="cup-sess-h"><b>{s.name}</b><span>{fmtLabel(s.format)}{!scored && <button className="cse-del" onClick={() => send({ type: "sessionRemove", id: s.id })} aria-label={`Remove ${s.name}`}><X size={13} /></button>}</span></div>
      <SessionCourseRow s={s} state={state} send={send} />
      {/* WS-CUPSTATS: pairing rows show colours, handicaps and live status; a per-session pairing line. */}
      {ms.map((m: any) => <PairingRow key={m.id} state={state} m={m} byId={byId} onRemove={!hasScore(m) ? () => send({ type: "matchRemove", id: m.id }) : undefined} />)}
      <SessionPairingLine state={state} sessionId={s.id} />
      {adding ? (
        <div className="cse-add">
          <div className="cse-pick"><span style={{ color: state.teams.A.color }}>{state.teams.A.name}</span>{sel(a1, setA1, teamA, a2, `${state.teams.A.name} golfer 1`)}{twoPer && sel(a2, setA2, teamA, a1, `${state.teams.A.name} golfer 2`)}</div>
          <div className="cse-pick"><span style={{ color: state.teams.B.color }}>{state.teams.B.name}</span>{sel(b1, setB1, teamB, b2, `${state.teams.B.name} golfer 1`)}{twoPer && sel(b2, setB2, teamB, b1, `${state.teams.B.name} golfer 2`)}</div>
          <div className="pf-coderow"><button className="primary" style={{ flex: 1 }} disabled={!valid} onClick={addMatch}>Add match</button><button className="linkbtn" onClick={() => setAdding(false)}>Cancel</button></div>
        </div>
      ) : (teamA.length >= per && teamB.length >= per) ? (
        <div className="wsb-pairacts">
          <button className="linkbtn" onClick={() => setAdding(true)}>+ Add a pairing</button>
          {autoCount > 0 && <button className="linkbtn wsb-autopair" onClick={autoPair}>Pair the rest by handicap ({autoCount})</button>}
        </div>
      ) : ms.length ? <p className="wsb-paired">{teamA.length + teamB.length ? `${teamA.length + teamB.length} golfer${teamA.length + teamB.length === 1 ? "" : "s"} left without a full pairing` : "Everyone is paired"}</p>
        : <p className="wsb-paired">Put golfers on both teams to pair them.</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ Match scoring (personal hole view) */
// A1 — honest offline copy: only promise "sent when you reconnect" because the durable outbox really replays.
function offlineCopy(ops: any): string {
  return ops?.durable === false
    ? "Offline — reconnecting. This device can't store scores offline: keep this screen open until it reconnects."
    : "Offline — reconnecting. Scores you enter are kept on this device and sent when you're back.";
}
// CUP3 — cupOpWhat / cupOpVal moved to components/cup/CupOpRows (shared with the correction panel).
// A1 — the Cup's pending/rejected score operations, visible wherever the golfer is: a one-line summary on the
// hub; the full actionable list (Try again / Discard) in the match. Never hidden just because an editor closed.
function CupOpsSummary({ ops, conn, hub, who, holeNum, onRetry }: { ops: any; conn: string; hub?: boolean; who?: (e: OutboxEntry) => string; holeNum?: (e: OutboxEntry) => number; onRetry?: (e: OutboxEntry) => void }) {
  const pend = ops.pendingList.length, rej: OutboxEntry[] = ops.rejections;
  return (<>
    {/* CUP3 — superseded shows both values (Keep mine / Use saved); upgrade-required asks for the app update */}
    {hub && <CupUpgradeNotice n={rej.filter((r) => r.rejected === "upgrade-required").length} />}
    {rej.some((r) => r.rejected !== "upgrade-required") && hub
      && <div className="cup-saveerr" role="alert">{rej.filter((r) => r.rejected !== "upgrade-required").length} score change{rej.length === 1 ? "" : "s"} the Cup didn't accept — open the match to fix {rej.length === 1 ? "it" : "them"}.</div>}
    {rej.length > 0 && !hub && <CupOpRows rows={rej} retry={(r) => (onRetry ? onRetry(r) : ops.retry(r))} discard={(r) => ops.discard(r)} who={who} holeNum={holeNum} />}
    {pend > 0 && <div className={conn === "online" ? "cup-saving" : "cup-conn cup-pendnote"} role="status">{conn === "online" ? <><span className="spin sm" /> Saving {pend} change{pend === 1 ? "" : "s"}…</> : <>{pend} change{pend === 1 ? "" : "s"} {ops.durable === false ? "waiting — not stored on this device" : "saved on this device"} · sent when you reconnect</>}</div>}
    {ops.storageError && <div className="cup-saveerr" role="alert">This device couldn't store a score offline — keep the app open until it reconnects.</div>}
  </>);
}

function MatchView({ state, mt, course, rosterById, result, resultFor, onBack, send, meId, conn, isAdmin, standings, idDenied, ops, initialTab, sheets, chat, onShare, onSetup }: any) {
  const testCup = sbxCompKnown(state.code) || shotEnv("c:" + mt.id) === "test"; // P16-B: tracked shots of a test-club Cup never count
  const sess = state.sessions.find((s: any) => s.id === mt.sessionId);
  const expCourseId = effCourseId(state, mt.sessionId);
  const iAmIn = mt.sideA.includes(meId) || mt.sideB.includes(meId);
  const finalized = !!state.finalizedAt;
  // The foursome (plus the commissioner) can enter/edit; others watch. A finalized Cup locks players out; the
  // commissioner corrects through the existing audited path (reason required, server-enforced).
  const canEdit = (iAmIn && !finalized) || isAdmin;
  const [h, setH] = useState(() => firstOpenHole(mt, course.holes.length));
  const [saveErr, setSaveErr] = useState("");
  const [reason, setReason] = useState("");   // finalized-Cup correction reason (commissioner)
  const hole = course.holes[h];
  const teamBall = isTeamBall(mt.format);
  // A1 — displayed values = authoritative state + this device's durably queued (or just-made) ops.
  // WS-A2 × A1: a score/stat op for THIS match is still in flight (durably queued, not yet acknowledged).
  const saving = ops.pendingList.some((e) => String(e.group) === mt.id);
  const valAt = (slot: string, hh: number): number | null => ops.scoreAt(mt.id, slot, hh, mt.scores[slot]?.[hh] ?? null);
  const dispVal = (slot: string): number | null => valAt(slot, h);
  const scoreOf = (slot: string) => dispVal(slot);
  const setScoreAt = (slot: string, hh: number, v: number | null) => {
    if (!canEdit) return;
    if (finalized && isAdmin && !reason.trim()) { setSaveErr("This Cup is finalized — enter a reason for the correction first."); return; }
    setSaveErr("");
    void ops.submit({ kind: v == null ? "clear" : "score", matchId: mt.id, slot, hole: hh, value: v, expectedCourseId: expCourseId, reason: finalized ? reason.trim() : undefined });
  };
  const setScore = (slot: string, v: number | null) => setScoreAt(slot, h, v);
  const mySide: "A" | "B" | null = mt.sideA.includes(meId) ? "A" : mt.sideB.includes(meId) ? "B" : null;

  // Optional putts/fairway capture — individual balls only (Singles & Four-Ball): a team ball's putts/fairway
  // can't be attributed to one golfer, so they are never recorded as individual stats.
  const statFormat = mt.format === "singles" || mt.format === "fourball";
  const statsEnabled = !!state.statsOn && statFormat && canEdit;
  const group = state.statEntryMode === "group";
  const canStatFor = (pid: string) => statsEnabled && ((isAdmin && finalized) || (group ? iAmIn : pid === meId)); // [COMMISH] O5-04: commissioners correct stats only on a finalized Cup
  const sendStatAt = (playerId: string, hh: number, key: "fir" | "putts", value: boolean | number | string | null) => {
    if (!canStatFor(playerId)) return;
    if (finalized && isAdmin && !reason.trim()) { setSaveErr("This Cup is finalized — enter a reason for the correction first."); return; }
    setSaveErr("");
    void ops.submit({ kind: "stat", matchId: mt.id, slot: playerId, hole: hh, key, value, expectedCourseId: expCourseId, reason: finalized ? reason.trim() : undefined });
  };
  const statCell = (pid: string, hh: number) => ops.statCellAt(mt.id, pid, hh, (mt.stats && mt.stats[pid] && mt.stats[pid][hh]) || {});
  const [at, setAt] = useState<Dest>(initialTab === "scorecard" ? "card" : "hole");
  const [sec, setSec] = useState<Section>("card");
  const [holeKept, setHoleKept] = useState(false); useEffect(() => { if (at === "hole") setHoleKept(true); }, [at]);   // as in every round: the hole stays mounted under the Scorecard
  // Games opens a read-only peek at any group's card without disturbing your own live match.
  const [inspectId, setInspect] = useState<string | null>(null);
  const inspectMt = inspectId ? state.matches.find((m: any) => m.id === inspectId) : null;
  const inspectSess = inspectMt ? state.sessions.find((s: any) => s.id === inspectMt.sessionId) : null;
  // OWNER-3 — the ONE shared score-and-statistics editor, opened from the hole view dock and from any editable
  // Scorecard cell. `seq` (own ball, hole not yet scored) offers "Save & next hole".
  const [edit, setEdit] = useState<{ slot: string; hole: number; seq: boolean; from: "hole" | "card" } | null>(null);
  // Try again with the CURRENT course snapshot and (finalized Cup) the current correction reason.
  const retryOp = (r: OutboxEntry) => { if (finalized && isAdmin && !reason.trim() && r.rejected === "reason-required") { setSaveErr("Enter a correction reason in the editor, then try again."); return; } void ops.retry(r, { expectedCourseId: r.group === mt.id ? expCourseId : undefined, ...(finalized && reason.trim() ? { reason: reason.trim() } : {}) }); };
  const openEditor = (slot: string, hh: number, from: "hole" | "card") => {
    const own = teamBall ? slot === mySide : slot === meId;
    setEdit({ slot, hole: hh, seq: own && valAt(slot, hh) == null, from });
  };

  // Hole geometry from the resolved session course, same source and behaviour as a regular round.
  // Older Cups may have a course saved without coordinates (the scorecard is locked, but coords are
  // map-only and safe to resolve): look them up by catalog id or name so the hole view still works.
  const [resolvedCoords, setResolvedCoords] = useState<{ lat: number; lng: number; trusted: boolean } | null>(null);
  const [locLooked, setLocLooked] = useState(false); // the lookup below has finished, with or without an answer
  useEffect(() => {
    if (course?.lat != null && course?.lng != null) { setResolvedCoords(null); return; }
    let alive = true; setLocLooked(false);
    const norm = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    (async () => {
      try {
        let clat: number | null = null, clng: number | null = null, trusted = false;
        if (course?.catalogCourseId) {
          const r = await fetch(`/api/courses/${course.catalogCourseId}`); const d: any = await r.json();
          if (Number.isFinite(d?.lat) && Number.isFinite(d?.lng)) { clat = d.lat; clng = d.lng; trusted = true; }
        }
        if ((clat == null || clng == null) && course?.name) {
          const r = await fetch(`/api/courses/search?q=${encodeURIComponent(course.name)}`); const d: any = await r.json();
          // Only an exact normalized-name match positions the map — and even then it isn't id-verified,
          // so it shows the image read-only (no geometry capture to the wrong course).
          const hit = (d?.courses || []).find((c: any) => Number.isFinite(c.lat) && Number.isFinite(c.lng) && norm(c.name) === norm(course.name));
          if (hit) { clat = hit.lat; clng = hit.lng; trusted = false; }
        }
        if (alive && Number.isFinite(clat) && Number.isFinite(clng)) setResolvedCoords({ lat: clat as number, lng: clng as number, trusted });
      } catch { /* */ }
      if (alive) setLocLooked(true);
    })();
    return () => { alive = false; };
  }, [course?.lat, course?.lng, course?.catalogCourseId, course?.name]);
  const lat = course?.lat ?? resolvedCoords?.lat ?? null;
  const lng = course?.lng ?? resolvedCoords?.lng ?? null;
  const coordsTrusted = (course?.lat != null && course?.lng != null) || (resolvedCoords?.trusted ?? false);
  // R-SHARED-1 — the personal hole experience is the SHARED <HoleExperience> (the same component everyday golf
  // renders). The Cup supplies only its HoleFormatAdapter below: match status, score ownership, team-ball vs
  // individual-ball entities, pops and permissions.
  const geo = useHoleGps({ mapVisible: at === "hole" });
  const hgeo = useHoleGeometry({ lat, lng, card: course.holes, courseName: course.name || "crowd", /* WS-CID */ courseId: (course as any).catalogCourseId ?? null, courseLayout: (course as any).layout ?? null, nines: (course as any).nines ?? null, gpsReliable: geo.reliable });
  const [slow, setSlow] = useState(false), noMapYet = hgeo.holeMap == null;   // scoring is never held up by a slow course network: the score rows appear after 2.5 s
  useEffect(() => { if (!noMapYet) { setSlow(false); return; } const t = setTimeout(() => setSlow(true), 2500); return () => clearTimeout(t); }, [noMapYet]);
  useEffect(() => { noteDiag({ hole: (course.holes as any)?.[h]?.num ?? null }); return () => forgetDiag("hole"); }, [h, course]); // P16: which hole a report is about
  const hnav = useHoleNav({ card: course.holes, idx: h, setIdx: setH, holeMap: hgeo.holeMap, gps: geo.gps, reliable: geo.reliable });

  const baseValAt = (slot: string, hh: number): number | null => valAt(slot, hh);
  const curVal = (slot: string) => dispVal(slot);
  const adjustAt = (slot: string, hh: number, d: number) => { const b = baseValAt(slot, hh); const par = course.holes[hh]?.par ?? 4; /* P11 — minus on an unrecorded hole records par-1 (par 3: minus 2, plus 4), as on every other surface */ setScoreAt(slot, hh, Math.max(1, Math.min(20, (b ?? par) + d))); };
  const adjust = (slot: string, d: number) => adjustAt(slot, h, d);
  const slotToPar = (slot: string) => { const arr = mt.scores[slot] || []; let tp = 0, n = 0; course.holes.forEach((hh: any, i: number) => { const v = arr[i]; if (v != null) { tp += v - hh.par; n++; } }); return { txt: n ? fmtToPar(tp) : "", cls: toParClass(tp) }; };
  const sideOf = (id: string): "A" | "B" => (mt.sideA.includes(id) ? "A" : "B");
  const slotName = (slot: string) => teamBall ? `${shortTeam(state.teams[slot].name)} — ${teamNames(slot === "A" ? mt.sideA : mt.sideB, rosterById)}` : (rosterById[slot]?.name || "—");
  const slotColor = (slot: string) => state.teams[teamBall ? slot : sideOf(slot)].color;
  // Score entities: foursomes/scramble play ONE team ball per side (keyed "A"/"B"); singles and four-ball
  // play individual balls (keyed by roster id). Team colour rides on each entity's swatch.
  // WS-A2 — order: the viewer's ball, then the viewer's partner(s), then the other side, so the compact 2-column
  // totals card reads as "my side" on top and "their side" below (spectators: side A, then side B).
  const rank = (p: { id: string; isMe: boolean }) => p.isMe ? 0 : (teamBall ? p.id : sideOf(p.id)) === (mySide || "A") ? 1 : 2;
  const glPlayers = (teamBall
    ? (["A", "B"] as const).map((side) => { const s = slotToPar(side); return { id: side, name: shortTeam(state.teams[side].name), isMe: mySide === side, val: curVal(side), toParTxt: s.txt, toParCls: s.cls, color: state.teams[side].color }; })
    : [...mt.sideA, ...mt.sideB].map((id: string) => { const s = slotToPar(id); return { id, name: rosterById[id]?.name || "—", isMe: id === meId, val: curVal(id), putts: (statCell(id, h).putts ?? null) as number | null /* SV2 */, toParTxt: s.txt, toParCls: s.cls, color: state.teams[sideOf(id)].color }; })
  ).sort((a, b) => rank(a) - rank(b));

  // No-map fallback: one row per ball; tapping the number opens the SAME editor.
  const stepper = (slot: string, label: string, color?: string) => {
    const v = scoreOf(slot);
    return (
      <div className="mv-row" key={slot}>
        <span className="mv-name">{color && <span className="hx-ms-sw" style={{ background: color }} />}{label}</span>
        <div className="mv-step">
          <button disabled={!canEdit} onClick={() => { const m = v != null && !teamBall ? strokesBlock(v - 1, statCell(slot, h).putts ?? null, false) : null; if (m) { setSaveErr(m); return; } adjust(slot, -1); }} aria-label={`${label} score down`}><Minus size={17} /></button>
          <button className={`mv-num ${v == null ? "empty" : ""}`} disabled={!canEdit} onClick={() => openEditor(slot, h, "hole")} >{v == null ? "–" : v}{v == null && canEdit && <em>tap</em>}<span className="sr-only">{` ${label} — open score editor`}</span>{/* STATS-CI a11y: visible text is part of the name */}</button>
          <button disabled={!canEdit} onClick={() => adjust(slot, 1)} aria-label={`${label} score up`}><Plus size={17} /></button>
        </div>
      </div>
    );
  };

  // Handicap strokes for every score entity — the exact allocation computeMatch uses.
  const siStk = matchStrokes(state, mt, rosterById); // CUP9: versioned calc, one allocation
  const popsAt = (hh: number): Record<string, number> => Object.fromEntries(Object.entries(siStk).map(([k, arr]) => [k, arr[hh] || 0]));
  const pops = popsAt(h);
  const trackAt = (pid: string, hh: number) => {
    if (!canStatFor(pid)) return undefined;
    const c = statCell(pid, hh);
    return { on: true, strokes: pops[pid] || 0, fir: c.fir ?? null, onFir: (v: boolean | null) => sendStatAt(pid, hh, "fir", v),
      fairway: fairwayOf(c), onFairway: (v: FairwayVal) => sendStatAt(pid, hh, "fir", firWire(v)),
      putts: c.putts ?? null, onPutts: (v: number | null) => sendStatAt(pid, hh, "putts", v),
      puttsLocked: statLockReason({ recorded: c.putts != null, isSelf: pid === meId, isAdmin: isAdmin && finalized, by: (mt.statBy as any)?.[pid]?.[hh]?.putts, myTag: meId, golferName: rosterById[pid]?.name }) };   // SV2
  };

  const statusView = cupMatchStatus(result, mySide, state.teams);
  const statusBar = (
    <CupMatchStatus view={statusView} teams={state.teams} mySide={mySide} standings={standings}
      segments={result.scoring === "nassau" ? result.segments : null}
      sideANames={teamNames(mt.sideA, rosterById)} sideBNames={teamNames(mt.sideB, rosterById)}
      sub={`${fmtLabel(mt.format)}${teamBall ? " (team ball)" : ""}${sess ? " · " + sess.name : ""} · ${course.name}${course.teeName ? ` · ${course.teeName} tees` : ""}`} />
  );

  const people = (ids: string[]) => ids.map((id) => ({ id, name: rosterById[id]?.name || "Golfer" }));
  const standing = { list: cupStandings(result, { format: fmtLabel(mt.format), a: people(mt.sideA), b: people(mt.sideB), meId, h }).concat(standings ? [{ key: "cup", game: "Cup", text: `${shortTeam(state.teams.A.name)} ${fmtPts(standings.A)}, ${shortTeam(state.teams.B.name)} ${fmtPts(standings.B)}`, tone: "even", rank: LIST, n: 9 }] : []),
    onAll: () => { setInspect(null); setSec("games"); setAt("card"); }, allLabel: "All matches" }; // P15-A
  const adapter: HoleFormatAdapter = {
    kind: "cup",
    standing,
    label: fmtLabel(mt.format),
    ballMode: teamBall ? "team" : "individual",
    players: glPlayers,
    canScore: canEdit,
    selectableScoreTarget: true,          // one phone can score the whole match (group honesty), viewer first
    onAdjust: (id, d) => adjust(id, d),
    // OWNER-4: tapping the dock number records par ONLY when this ball has no score yet (never overwrites).
    onScorePar: (id) => { if (scoreOf(id) == null) setScore(id, hole.par); },
    scorePending: saving,
    pops,
    trackFor: (id) => (teamBall ? undefined : trackAt(id, h)),
    adviceRestricted: (state as any)?.noClubAssist === true, // casual match play: allowed unless the event says no
    readOnlyNote: finalized ? "This Cup is finalized. Scores are locked." : "Watching live",
    menuExtras: onSetup ? <button onClick={onSetup}><Settings size={16} />{isAdmin ? "Cup setup" : "My team"}</button> : undefined,
    shotsNote: "Your shots are personal to you — they don't change the match score.",
    noMapScoring: (
      <div className="panel cup-panel">
        <div className="mv-teamlbl"><span className="hx-ms-sw" style={{ background: state.teams.A.color }} />{state.teams.A.name}</div>
        {teamBall ? stepper("A", teamNames(mt.sideA, rosterById) + " (team ball)", state.teams.A.color) : mt.sideA.map((id: string) => stepper(id, rosterById[id]?.name || "—", state.teams.A.color))}
        <div className="mv-teamlbl" style={{ marginTop: 10 }}><span className="hx-ms-sw" style={{ background: state.teams.B.color }} />{state.teams.B.name}</div>
        {teamBall ? stepper("B", teamNames(mt.sideB, rosterById) + " (team ball)", state.teams.B.color) : mt.sideB.map((id: string) => stepper(id, rosterById[id]?.name || "—", state.teams.B.color))}
        <div className="mv-holebar hx-nomap-nav">
          <button className="backbtn" disabled={!hnav.canPrev} onClick={hnav.prev} aria-label="previous hole"><ChevronLeft size={20} /></button>
          <HoleStandingLine {...standing} hole={`Hole ${hole.num}, par ${hole.par}, stroke index ${hole.si}`}><div className="mv-holemid"><b>Hole {hole.num}</b><span>Par {hole.par} · SI {hole.si}</span></div></HoleStandingLine>
          <button className="backbtn" disabled={!hnav.canNext} onClick={hnav.next} aria-label="next hole"><ChevronRight size={20} /></button>
        </div>
      </div>
    ),
  };

  // ---- the shared editor for the current target ----
  const editor = edit && (() => {
    const eh = course.holes[edit.hole] || hole;
    const v = valAt(edit.slot, edit.hole);
    // A1 — per-field operation state and this cell's unresolved refusals (with Try again / Discard).
    const opOf = (st: string, has: boolean): OpState => st === "rejected" ? "rejected" : st === "unsaved" ? (conn !== "online" ? "local" : "saving") /* CUP3: live-only, never "saved" */ : st === "pending" ? (conn !== "online" ? (ops.durable === false ? "local" : "offline") : "saving") : has ? "saved" : "none";
    const sc = statCell(edit.slot, edit.hole);
    const opState = canEdit ? {
      score: opOf(ops.cellState("score", mt.id, edit.slot, edit.hole, undefined, v != null), v != null),
      putts: opOf(ops.cellState("stat", mt.id, edit.slot, edit.hole, "putts", sc.putts != null), sc.putts != null),
      fairway: opOf(ops.cellState("stat", mt.id, edit.slot, edit.hole, "fir", sc.fir != null), sc.fir != null),
    } : undefined;
    const cellKeys = [cupCellKey("score", mt.id, edit.slot, edit.hole), cupCellKey("stat", mt.id, edit.slot, edit.hole, "putts"), cupCellKey("stat", mt.id, edit.slot, edit.hole, "fir")];
    const tr = teamBall ? undefined : trackAt(edit.slot, edit.hole);
    // WS-SV — the golfer's recorded putts, and whether this scorer may change them (score permission != stat permission).
    const svPutts = teamBall ? null : (sc.putts ?? null);
    const svLock = teamBall ? null : !tr ? (svPutts != null ? statLockReason({ recorded: true, isSelf: false, isAdmin: false, by: null, myTag: "-", golferName: rosterById[edit.slot]?.name }) : null)
      : statLockReason({ recorded: svPutts != null, isSelf: edit.slot === meId, isAdmin: isAdmin && finalized, by: (mt.statBy as any)?.[edit.slot]?.[edit.hole]?.putts, myTag: meId, golferName: rosterById[edit.slot]?.name });
    const issues: EditorIssue[] = (ops.rejections as OutboxEntry[]).filter((r) => cellKeys.includes(cupCellKey(r.kind as any, String(r.group), r.player, r.hole, r.key))).map((r) => ({
      id: r.opId, what: cupOpWhat(r), why: `tried ${cupOpVal(r)} · ${integrityWhy(r.rejected, { strokes: v ?? null, putts: svPutts, value: r.value }) || cupRejectText(r.rejected)}`,
      ...(cupOpChoice(r, () => retryOp(r), () => ops.discard(r)) || {}),   // CUP3 — superseded: both values; upgrade-required: reload
      actions: cupOpChoice(r, () => retryOp(r), () => ops.discard(r))?.actions || fixActionsFor(r, { strokes: v ?? null, putts: svPutts, locked: svLock, setPutts: tr ? tr.onPutts : undefined, retry: () => retryOp(r), discard: () => ops.discard(r) })
        || [{ label: "Try again", onClick: () => retryOp(r), primary: true }, { label: "Discard", onClick: () => ops.discard(r) }],
    }));
    const nextIdx = edit.hole + 1 < course.holes.length ? edit.hole + 1 : null;
    const ownSlot = teamBall ? edit.slot === mySide : edit.slot === meId;
    const statsNote = teamBall ? "Team ball — putts and fairways aren't recorded as individual stats."
      : !statFormat ? undefined
      : !state.statsOn ? `Putts & fairways aren't tracked in this Cup${isAdmin ? " — turn them on in setup." : "."}`
      : !canStatFor(edit.slot) ? (group ? "Only this match's players can add stats." : `Only ${rosterById[edit.slot]?.name?.split(" ")[0] || "the golfer"} can add their own putts & fairway.`) : undefined;
    return (
      <ScoreEditor
        hole={{ num: eh.num, par: eh.par, yards: eh.yards, si: eh.si }}
        entity={{ name: slotName(edit.slot), kind: teamBall ? "team" : "golfer", color: slotColor(edit.slot), isMe: ownSlot }}
        pops={popsAt(edit.hole)[edit.slot] || 0}
        cellId={`cup:${mt.id}:${edit.slot}:${edit.hole}`}
        value={v}
        status={((st) => (st === "unsaved" ? "pending" : st))(ops.cellState("score", mt.id, edit.slot, edit.hole, undefined, v != null))}   /* CUP3: unsaved (live-only) shows as pending */
        onAdjust={(d) => adjustAt(edit.slot, edit.hole, d)}
        onSet={(val) => setScoreAt(edit.slot, edit.hole, val)}
        onClear={() => setScoreAt(edit.slot, edit.hole, null)}
        maxScore={20}
        stats={tr ? { putts: tr.putts, fairway: tr.fairway, onPutts: tr.onPutts, onFairway: tr.onFairway } : null}
        ops={opState}
        issues={issues}
        puttsLocked={svLock}
        recordedPutts={svPutts}
        statsNote={statsNote}
        readOnly={!canEdit}
        readOnlyNote={finalized ? "This Cup is finalized — scores are locked." : "Watching live — only this match's players and the commissioner can score."}
        extra={finalized && isAdmin ? (
          <label className="se-reason">Correction reason (required — goes in the audit trail)
            <input value={reason} onChange={(e) => setReason(e.target.value.slice(0, 140))} placeholder="e.g. card signed with 5 on 7" />
          </label>
        ) : null}
        saveNote={saveErr ? { tone: "err", text: saveErr } : undefined}
        onClose={() => setEdit(null)}
        onNext={edit.seq && nextIdx != null ? () => { setEdit({ ...edit, hole: nextIdx, seq: valAt(edit.slot, nextIdx) == null }); if (edit.from === "hole") setH(nextIdx); } : undefined}
        nextLabel={nextIdx != null ? `Save & next · Hole ${course.holes[nextIdx].num}` : undefined}
      />
    );
  })();

  const cardEditable = (key: string) => canEdit && (teamBall ? (key === "A" || key === "B") : (mt.sideA.includes(key) || mt.sideB.includes(key)));

  // The connection and what is on its way, said only when it matters (the same words as in any round).
  const pend = ops.pendingList.length, away = useAway(conn === "online"), slowSave = useAway(pend === 0, 1200);
  const headStatus: HeadStatus = ops.storageError ? { tone: "err", text: "Save error", title: "This device couldn't store a score offline" }
    : ops.rejections.length ? { tone: "err", text: `Fix ${ops.rejections.length}`, title: "Some scores were not accepted" }
    : conn !== "online" ? (pend && ops.durable === false ? { tone: "warn", text: `${pend} unsynced`, title: offlineCopy(ops) } : pend ? { tone: "dev", text: `Saved \u00b7 ${pend} offline`, title: offlineCopy(ops) } : away ? { tone: "dev", text: "Offline", title: offlineCopy(ops) } : null)
    : pend && slowSave ? { tone: "wait", text: `Saving ${pend}\u2026` } : null;
  const goCard = () => { setInspect(null); setAt("card"); };

  return (
    <div className="gs"><div className="frame hx-cup">
      <OnCourseHead onShare={onShare} chat={chat} onSettings={onSetup} settingsLabel={isAdmin ? "Cup setup" : "My team"} status={headStatus}
        sync={ops.storageError ? "save-error" : ops.rejections.length ? "rejected" : conn !== "online" ? (pend ? "saved-offline" : "away") : pend ? "saving" : "live"}>
        {conn !== "online" && ops.durable === false && <div className="cup-conn" role="status">{offlineCopy(ops)}</div>}
        {ops.storageError && <div className="cup-saveerr" role="alert">This device couldn't store a score offline. Keep the app open until it reconnects.</div>}
        {idDenied && <div className="cup-saveerr">This device isn't recognized as a player here. Ask the commissioner to re-add you to score.</div>}
        {saveErr && !edit && <div className="cup-saveerr" role="alert">{saveErr}<button className="linkbtn" onClick={() => setSaveErr("")}>Dismiss</button></div>}
        {ops.rejections.length > 0 && <CupOpRows rows={ops.rejections} retry={retryOp} discard={(r: OutboxEntry) => ops.discard(r)}
          who={(e) => { const m = state.matches.find((x: any) => x.id === e.group); return e.player === "A" || e.player === "B" ? shortTeam(state.teams[e.player].name) : (rosterById[e.player]?.name?.split(" ")[0] || "Golfer") + (m && m.id !== mt.id ? " (other match)" : ""); }}
          holeNum={(e) => { const m = state.matches.find((x: any) => x.id === e.group); return (m ? courseForSession(state, m.sessionId).holes[e.hole]?.num : null) ?? e.hole + 1; }} />}
        <HcpWait state={state} mt={mt} isAdmin={isAdmin} send={send} />
      </OnCourseHead>

      {at === "card" && <main className="body">
      {statusBar}
      <SectionBar has={["card", "games"]} at={sec} onPick={(x) => { setInspect(null); setSec(x); }} />
      {sec === "card" ? (
        <MatchScorecard state={state} mt={mt} result={result} rosterById={rosterById} meId={meId}
          canEditKey={cardEditable} onEdit={canEdit ? (key: string, hi: number) => openEditor(key, hi, "card") : undefined}
          cellStatus={(key: string, hi: number) => { const cs = [ops.cellState("score", mt.id, key, hi, undefined, false), ops.cellState("stat", mt.id, key, hi, "putts", false), ops.cellState("stat", mt.id, key, hi, "fir", false)]; return cs.includes("rejected") ? "attn" : statIssueOf(valAt(key, hi), statCell(key, hi)) ? "fix" : cs.includes("pending") || cs.includes("unsaved") ? "pending" : undefined; }}   /* WS-SV — "fix": putts exceed strokes */
          readOnlyNote={!canEdit ? (finalized ? "Finalized — this card is locked." : "Watching live — read only.") : finalized ? "Finalized — corrections need a reason and are audited." : "Tap any score to edit strokes, putts and fairway."} />
      ) : null}
      {sec === "card" && <CupConcede state={state} mt={mt} result={result} meId={meId} isAdmin={isAdmin} course={course} send={send} />}{/* CUP9 */}
      {sec === "card" ? null : (
        (inspectId && inspectMt) ? (
          <>
            <button className="mv-backcard" onClick={() => setInspect(null)}><ChevronLeft size={16} /> All matches</button>
            <div className="mv-inspecthd">{inspectSess ? inspectSess.name + " · " : ""}{courseForSession(state, inspectMt.sessionId).name} · watching live, read-only</div>
            <MatchScorecard state={state} mt={inspectMt} result={resultFor(inspectMt)} rosterById={rosterById} meId={meId} />
          </>
        ) : (
          <div className="mv-matches">
            {state.sessions.map((s: any) => {
              const ms = state.matches.filter((m: any) => m.sessionId === s.id);
              if (!ms.length) return null;
              return (
                <div key={s.id} className="mvm-sess">
                  <div className="mvm-sesshd">{s.name}</div>
                  {ms.map((m: any) => <MatchRow key={m.id} mt={m} state={state} result={resultFor(m)} rosterById={rosterById} mine={m.id === mt.id} onOpen={() => setInspect(m.id)} />)}
                </div>
              );
            })}
            {state.matches.length === 0 && <p className="hint" style={{ margin: "6px 2px" }}>No matches yet.</p>}
          </div>
        )
      )}
      </main>}
      {(at === "hole" || holeKept) && <main className="body" style={at === "hole" ? undefined : { display: "none" }} aria-hidden={at === "hole" ? undefined : true}>
      <div className="hole-map-col">
        <HoleExperience locating={!locLooked} adapter={adapter} hole={hole} nav={hnav} geometry={hgeo} gps={geo}
          shotsKey={`gs:${testCup ? "t" : ""}cupshots:${mt.id}:${getAccount()?.id || meId || "guest"}`} shotsEnv={testCup ? "test" : null} shotsCup={state.code}
          captureAllowed={coordsTrusted} courseName={course.name} teeName={course.teeName || null} parked={at !== "hole"} pageBelow={noMapYet && slow} />
      </div>
      </main>}
      <OnCourseNav at={at} onLeave={onBack} leaveLabel="Leave the match, back to the Cup" onCard={goCard} onHole={() => { setInspect(null); setAt("hole"); }} />
      {sheets}
      {editor}
      {/* WS-CUPSTATS: one-time "match complete" summary when the golfer's own match ends. */}
      <MatchComplete code={state.code} state={state} mt={mt} result={result} meId={meId} hold={!!edit} onBack={onBack} onScorecard={() => { setSec("card"); goCard(); }} />
    </div></div>
  );
}

/* ------------------------------------------------------------------ [COMMISH] Commissioners (setup) */
function commishStatus(state: any): string {
  if (state.clubRun) return "Club staff"; // [COMMISH x COURSE-COMP]
  const l = state.commissioners || [];
  if (!l.length) return "Just you";
  const first = (n: string) => String(n || "").split(" ")[0];
  return l.length === 1 ? first(l[0].name) : l.length === 2 ? `${first(l[0].name)} & ${first(l[1].name)}` : `${first(l[0].name)} + ${l.length - 1} more`;
}
function CupCommish({ code, state }: { code: string; state: any }) {
  const a = getAccount();
  const list = state.commissioners || [];
  const taken = new Set(list.map((c: any) => "acct_" + c.acct));
  const candidates = (state.roster || []).filter((p: any) => String(p.id).startsWith("acct_") && !taken.has(p.id)).map((p: any) => ({ id: p.id, name: p.name }));
  const guests = (state.roster || []).filter((p: any) => !String(p.id).startsWith("acct_")).length;
  return (
    <CommishPanel kind="cup" eventName={state.name} list={list} meIs={(c) => !!a && c.acct === a.id}
      canManage={list.length ? !!a && list.some((c: any) => c.acct === a.id) : true} signedIn={!!a} legacy={!list.length} finalized={!!state.finalizedAt} club={!!state.clubRun}
      candidates={candidates} guestCount={guests} audit={(state.roleAudit || []).filter((e: any) => e.op !== "commish.invite")}
      run={(action, body) => (action === "claim" ? claimLegacyCup(code) : cupCommish(code, action, body))} linkFor={(t) => cupCommishUrl(code, t)} />
  );
}
