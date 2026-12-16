import { useState, useEffect, useRef, useMemo, lazy, Suspense } from "react";
import { ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Plus, Minus, Trophy, Users, Flag, Settings, X, Share2, Check, MessageCircle, Send, Crown, Search, MapPin, Map as MapIcon, List, RefreshCw, Target, ClipboardList, UserPlus, MessageSquare, Mail, Copy, QrCode } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { computeMatch, cupTotals, clinch, allocateStrokes, foursomesTeamHcp, scrambleTeamHcp, type Format, type HcpMethod, type MatchResult } from "../lib/cup";
import { holeStats, addTally, emptyTally, pctLabel, type StatTally } from "../lib/golfStats";

const HoleMapGL = lazy(() => import("../components/HoleMapGL"));
const fmtToPar = (n: number) => (n === 0 ? "E" : n > 0 ? `+${n}` : `${n}`);
const toParClass = (n: number) => (n < 0 ? "under" : n > 0 ? "over" : "even");
import { getAccount, syncDown, addAccountCup, removeAccountCup } from "../lib/account";
import { useHoleExperience, clubRecEligible } from "../lib/useHoleExperience";
import { useGps } from "../lib/useGps";
import { useShotTracking, type ClubRef } from "../lib/useShotTracking";
import ShotTracker from "../components/ShotTracker";
import Scorecard, { ScorecardStats } from "../components/Scorecard";
import AddGolfers, { acctKey, nameKey, useGolferSources, type PickedGolfer } from "../components/AddGolfers";

const FORMATS: { id: Format; label: string; sub: string; team: boolean }[] = [
  { id: "fourball", label: "Four-Ball", sub: "2v2 · each plays own ball, best counts", team: false },
  { id: "foursomes", label: "Foursomes", sub: "2v2 · one ball, alternate shot", team: true },
  { id: "singles", label: "Singles", sub: "1v1 match", team: false },
  { id: "scramble", label: "Scramble", sub: "2v2 · one ball, team scramble", team: true },
];
const fmtLabel = (f: string) => FORMATS.find((x) => x.id === f)?.label || f;
const isTeamBall = (f: string) => f === "foursomes" || f === "scramble";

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

// Demo course (par 72, SI 1–18) so a Cup can be created and tested instantly.
const DEMO_COURSE = {
  name: "Demo Course", where: "",
  holes: [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4].map((par, i) => ({
    num: i + 1, par,
    si: i < 9 ? [7, 3, 11, 1, 15, 5, 17, 13, 9][i] : [8, 4, 12, 2, 16, 6, 18, 14, 10][i - 9],
    yards: par === 3 ? 165 : par === 5 ? 530 : 400,
  })),
};

function wsUrl(code: string) { return (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/cup/" + code; }
function parseCup(): string | null { const m = location.hash.match(/#\/cup\/([A-Za-z0-9]+)/); return m ? m[1].toUpperCase() : null; }
// R-SHARED-2 — an invite link is the Cup route plus the commissioner's invite token:
//   <origin>/#/cup/<CODE>?invite=<token>
// The token is remembered per Cup on this device (so a reload or sign-in mid-join keeps it) and the
// address bar is cleaned so a screenshot of the board doesn't leak it.
function parseInvite(): string | null { const m = location.hash.match(/[?&]invite=([A-Za-z0-9]{8,64})/); return m ? m[1] : null; }
export function cupInviteUrl(code: string, token: string) { return `${location.origin}${location.pathname}#/cup/${code}?invite=${token}`; }

type MyCup = { code: string; name: string; ts?: number; acct?: string };
function getMyCups(): MyCup[] { try { return JSON.parse(localStorage.getItem("gs:cups") || "[]"); } catch { return []; } }
function addMyCup(code: string, name: string) {
  // B-01 — tag the cup with the current account so it isolates correctly on account switch / sign-out
  // (an untagged cup is guest participation). Mirrored to the account so it follows the login across devices.
  const acct = getAccount()?.id;
  try { const list = getMyCups().filter((c) => c.code !== code); list.unshift({ code, name, ts: Date.now(), ...(acct ? { acct } : {}) }); localStorage.setItem("gs:cups", JSON.stringify(list.slice(0, 40))); } catch { /* */ }
  addAccountCup(code, name); // mirror to the account so it follows the login across devices
}
function forgetMyCup(code: string) {
  try { localStorage.setItem("gs:cups", JSON.stringify(getMyCups().filter((c) => c.code !== code))); } catch { /* */ }
  removeAccountCup(code);
}

// Resolve the course a session plays on: its own override, else the Cup default, else the legacy
// single course (mirrors the Durable Object's resolution).
function courseForSession(state: any, sessionId: string): any {
  const sess = (state.sessions || []).find((s: any) => s.id === sessionId);
  const id = sess && sess.courseId ? sess.courseId : state.defaultCourseId;
  const reg = state.courses || {};
  if (id && reg[id]) return reg[id];
  return state.course || DEMO_COURSE;
}
// The effective course snapshot id a session resolves to (for the stale-scorecard guard).
function effCourseId(state: any, sessionId: string): string | null {
  const sess = (state.sessions || []).find((s: any) => s.id === sessionId);
  return (sess && sess.courseId ? sess.courseId : state.defaultCourseId) || null;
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
// Points a single match can award: Nassau on a full 18 is worth 3 (front/back/total), otherwise 1.
function matchPointCapacity(state: any, mt: any): number {
  const n = courseForSession(state, mt.sessionId).holes.length;
  return state.scoring === "nassau" && n > 9 ? 3 : 1;
}

// Current team totals for a Cup state (banked), plus whether every match is final.
// Resolve a match's effective (frozen-when-played) scoring inputs so finished matches never change
// if the commissioner later edits a handicap or the scoring settings.
function matchInputs(state: any, mt: any, byId: Record<string, any>) {
  const sess = (state.sessions || []).find((s: any) => s.id === mt.sessionId);
  const method = sess?.lockedMethod ?? state.method;
  const scoring = sess?.lockedScoring ?? state.scoring ?? "match";
  const hcpOf = (id: string) => (mt.lockedHcps && mt.lockedHcps[id] != null ? mt.lockedHcps[id] : (byId[id]?.hcp ?? 0));
  return { method, scoring, hcpOf };
}

// One match's per-player stat summary, via the shared pure helper (so the single-match scorecard and
// the aggregated My Cup Stats compute identically).
function matchStatSummary(mt: any, playerId: string, holes: any[]): StatTally {
  return holeStats(holes, (mt.scores && mt.scores[playerId]) || [], (mt.stats && mt.stats[playerId]) || {});
}

function scoreCup(state: any): { a: number; b: number; matches: number; allDone: boolean } {
  const byId: Record<string, any> = Object.fromEntries((state.roster || []).map((p: any) => [p.id, p]));
  const results = (state.matches || []).map((mt: any) => {
    const snap = courseForSession(state, mt.sessionId);
    const pars: number[] = snap.holes.map((h: any) => h.par);
    const sis: number[] = snap.holes.map((h: any) => h.si);
    const { method, scoring, hcpOf } = matchInputs(state, mt, byId);
    const sideA = mt.sideA.map((id: string) => ({ id, hcp: hcpOf(id) }));
    const sideB = mt.sideB.map((id: string) => ({ id, hcp: hcpOf(id) }));
    const gross: Record<string, (number | null)[]> = {};
    if (isTeamBall(mt.format)) { gross["A"] = mt.scores["A"] || []; gross["B"] = mt.scores["B"] || []; }
    else for (const id of [...mt.sideA, ...mt.sideB]) gross[id] = mt.scores[id] || [];
    return computeMatch({ format: mt.format, method, scoring, sideA, sideB, gross, course: { pars, sis } });
  });
  const t = cupTotals(results);
  return { a: t.banked.A, b: t.banked.B, matches: results.length, allDone: results.length > 0 && results.every((r) => r.final) };
}

export default function Cup() {
  const [code, setCode] = useState<string | null>(parseCup());
  useEffect(() => { const on = () => setCode(parseCup()); window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on); }, []);
  return code ? <CupBoard code={code} /> : <CupHome />;
}

/* ------------------------------------------------------------------ Home list */
function CupHome() {
  const [cups, setCups] = useState<any[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  useEffect(() => {
    let alive = true;
    (async () => {
      if (getAccount()) { try { await syncDown(); } catch { /* */ } } // pull cups saved to the account on other devices
      const mine = getMyCups();
      if (!alive) return;
      if (!mine.length) { setCups([]); return; }
      const loaded = await Promise.all(mine.map(async (c) => {
        try { const r = await fetch("/api/cup/" + c.code); if (!r.ok) return { code: c.code, name: c.name, gone: true }; const s = await r.json(); return { code: c.code, name: s.name, teams: s.teams, score: scoreCup(s) }; }
        catch { return { code: c.code, name: c.name, offline: true }; }
      }));
      if (alive) setCups(loaded);
    })();
    return () => { alive = false; };
  }, []);

  if (creating) return <CupCreate onBack={() => setCreating(false)} />;

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head"><button className="backbtn" onClick={() => { location.hash = ""; }}><ChevronLeft size={20} /></button><h2>Ryder Cup</h2><span /></header>
      <div className="panel">
        <button className="primary" onClick={() => setCreating(true)}><Trophy size={16} style={{ marginRight: 6, verticalAlign: "-3px" }} /> Create a new Cup</button>
        <div className="pf-coderow" style={{ marginTop: 10 }}>
          <input className="dash-pw" style={{ margin: 0 }} value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="Join with a Cup code" maxLength={6} />
          <button className="primary pf-codebtn" disabled={joinCode.length < 4} onClick={() => { location.hash = "#/cup/" + joinCode; }}><ChevronRight size={16} /></button>
        </div>

        {cups === null ? <p className="hint" style={{ textAlign: "center", marginTop: 18 }}><span className="spin sm" /> Loading your cups…</p> : cups.length === 0 ? (
          <p className="hint" style={{ textAlign: "center", marginTop: 18 }}>No cups yet. Create one for your next guys' trip, or join with a code.</p>
        ) : (
          <div className="cuphome-list">
            <div className="cup-sub" style={{ marginTop: 18 }}><Trophy size={14} /> My cups</div>
            {cups.map((c) => (
              <button key={c.code} className="cuphome-item" onClick={() => { location.hash = "#/cup/" + c.code; }}>
                <div className="chi-main">
                  <b>{c.name}</b>
                  {c.gone ? <span className="chi-sub">no longer available</span>
                    : c.offline ? <span className="chi-sub">offline — tap to open</span>
                    : c.score.matches === 0 ? <span className="chi-sub">setup · {c.code}</span>
                    : <span className="chi-sub">{c.teams.A.name} {fmtPts(c.score.a)} – {fmtPts(c.score.b)} {c.teams.B.name}{c.score.allDone ? " · final" : ""}</span>}
                </div>
                {!c.gone && !c.offline && c.score.matches > 0 && (
                  <span className="chi-badge" style={{ background: c.score.allDone ? (c.score.a > c.score.b ? c.teams.A.color : c.score.b > c.score.a ? c.teams.B.color : "#6b7280") : "#fff4d6", color: c.score.allDone ? "#fff" : "#7a5a00" }}>
                    {c.score.allDone ? (c.score.a > c.score.b ? "A wins" : c.score.b > c.score.a ? "B wins" : "Tied") : "Live"}
                  </span>
                )}
                {c.gone && <span className="chi-x" onClick={(e) => { e.stopPropagation(); forgetMyCup(c.code); setCups((cs) => (cs || []).filter((x) => x.code !== c.code)); }}><X size={14} /></span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div></div>
  );
}

/* ------------------------------------------------------------------ Create / Join */
function CupCreate({ onBack }: { onBack?: () => void }) {
  const [name, setName] = useState("");
  const [teamA, setTeamA] = useState("Team USA");
  const [teamB, setTeamB] = useState("Team Europe");
  const [colorA, setColorA] = useState(COLORS[0]);
  const [colorB, setColorB] = useState(COLORS[1]);
  const [method, setMethod] = useState<HcpMethod>("low");
  const [scoring, setScoring] = useState<"match" | "nassau">("match");
  const [trackStats, setTrackStats] = useState(true); // putts & fairways on by default; commissioner can switch off
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/cup/create", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim() || "Ryder Cup", method, scoring, statsOn: trackStats, teams: { A: { name: teamA.trim() || "Team A", color: colorA }, B: { name: teamB.trim() || "Team B", color: colorB } }, course: DEMO_COURSE }),
      });
      const d = await r.json();
      if (d.code) { try { localStorage.setItem("gs:cup:" + d.code + ":token", d.adminToken); } catch { /* */ } addMyCup(d.code, name.trim() || "Ryder Cup"); location.hash = "#/cup/" + d.code; }
    } finally { setBusy(false); }
  };

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head"><button className="backbtn" onClick={() => { onBack ? onBack() : (location.hash = ""); }}><ChevronLeft size={20} /></button><h2>New Cup</h2><span /></header>
      <div className="panel">
        <p className="cup-intro"><Trophy size={15} /> A team match-play event for a guys' golf weekend — sessions of Four-Ball, Foursomes and Singles, live match status, and a running Cup scoreboard.</p>

        <div className="field"><span>Event name</span><input className="dash-pw" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Fall Classic 2026" /></div>

        <div className="field"><span>Teams</span>
          <div className="cup-team-row">
            <input className="dash-pw cup-tname" style={{ borderLeft: `5px solid ${colorA}` }} value={teamA} onChange={(e) => setTeamA(e.target.value)} />
            <div className="cup-swatches">{COLORS.map((c) => <button key={c} className={`cup-sw ${colorA === c ? "on" : ""}`} style={{ background: c }} onClick={() => setColorA(c)} />)}</div>
          </div>
          <div className="cup-team-row">
            <input className="dash-pw cup-tname" style={{ borderLeft: `5px solid ${colorB}` }} value={teamB} onChange={(e) => setTeamB(e.target.value)} />
            <div className="cup-swatches">{COLORS.map((c) => <button key={c} className={`cup-sw ${colorB === c ? "on" : ""}`} style={{ background: c }} onClick={() => setColorB(c)} />)}</div>
          </div>
        </div>

        <div className="field"><span>Handicaps</span>
          <div className="cup-methods">
            {METHODS.map((m) => (
              <button key={m.id} className={`cup-method ${method === m.id ? "on" : ""}`} onClick={() => setMethod(m.id)}>
                <b>{m.label}</b><em>{m.sub}</em>
              </button>
            ))}
          </div>
        </div>

        <div className="field"><span>Scoring</span>
          <div className="cup-methods">
            {SCORINGS.map((s) => (
              <button key={s.id} className={`cup-method ${scoring === s.id ? "on" : ""}`} onClick={() => setScoring(s.id)}>
                <b>{s.label}</b><em>{s.sub}</em>
              </button>
            ))}
          </div>
        </div>

        <div className="field"><span>Player statistics</span>
          <div className="cup-methods">
            <button className={`cup-method ${trackStats ? "on" : ""}`} onClick={() => setTrackStats(true)}>
              <b>Track player stats</b><em>Putts &amp; fairways in Singles and Four-Ball</em>
            </button>
            <button className={`cup-method ${!trackStats ? "on" : ""}`} onClick={() => setTrackStats(false)}>
              <b>Scores only</b><em>Just match results, no putts or fairways</em>
            </button>
          </div>
        </div>

        <button className="primary" disabled={busy} onClick={create}>{busy ? "Creating…" : "Create the Cup"}</button>
        <p className="hint">Runs on a demo course to start — you can set the real course in setup. You can change stats tracking any time from the setup gear. You'll get a code to share with everyone.</p>

        <div className="field" style={{ marginTop: 18 }}><span>Join an existing Cup</span>
          <div className="pf-coderow">
            <input className="dash-pw" style={{ margin: 0 }} value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="Cup code" maxLength={6} />
            <button className="primary pf-codebtn" disabled={joinCode.length < 4} onClick={() => { location.hash = "#/cup/" + joinCode; }}><ChevronRight size={16} /></button>
          </div>
        </div>
      </div>
    </div></div>
  );
}

/* ------------------------------------------------------------------ Board + management */
function CupBoard({ code }: { code: string }) {
  const [state, setState] = useState<any>(null);
  const [view, setView] = useState<"mine" | "board" | "setup">("board");
  const viewInit = useRef(false);
  const [matchId, setMatchId] = useState<string | null>(null);
  const [boardFilter, setBoardFilter] = useState<"all" | "live" | "mine">("all");
  const [copied, setCopied] = useState(false);
  const [conn, setConn] = useState<"connecting" | "online" | "offline">("connecting");
  const wsRef = useRef<WebSocket | null>(null);
  const token = useRef<string>("");
  try { token.current = localStorage.getItem("gs:cup:" + code + ":token") || ""; } catch { /* */ }
  const isAdmin = !!token.current;
  // Private per-player token proving who I am to the server (so only my match can edit my scores).
  const ptoken = useRef<string>("");
  try { ptoken.current = localStorage.getItem("gs:cup:" + code + ":ptoken") || ""; } catch { /* */ }
  const meIdRef = useRef<string>("");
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
  const [denied, setDenied] = useState<string>("");
  useEffect(() => {
    if (!invite) { setInviteState("none"); return; }
    let alive = true; setInviteState("checking");
    fetch(`/api/cup/${code}/invite?i=${encodeURIComponent(invite)}`).then(async (r) => {
      if (!alive) return;
      if (r.ok) { setInviteState("valid"); setInviteErr(""); return; }
      const d: any = await r.json().catch(() => ({}));
      if (r.status === 403) { setInviteState("invalid"); setInviteErr(d.error || "This invite link is no longer valid. Ask the commissioner for a new one."); }
      else setInviteState("valid"); // can't check right now (offline) — the join itself is the real gate
    }).catch(() => { if (alive) setInviteState("valid"); });
    return () => { alive = false; };
  }, [code, invite]);
  const [openTab, setOpenTab] = useState<"map" | "scorecard" | null>(null);
  const openMatch = (id: string) => { setOpenTab(null); setMatchId(id); };
  const openCard = (id: string) => { setOpenTab("scorecard"); setMatchId(id); };

  useEffect(() => {
    let alive = true; let ws: WebSocket;
    const connect = () => {
      setConn((c) => (c === "online" ? c : "connecting"));
      ws = new WebSocket(wsUrl(code)); wsRef.current = ws;
      ws.onopen = () => {
        if (!alive) return;
        setConn("online");
        // Reclaim my identity token on (re)connect if I'm a known player but don't hold one yet.
        if (meIdRef.current && !ptoken.current) { try { ws.send(JSON.stringify({ type: "claim", id: meIdRef.current })); } catch { /* */ } }
      };
      ws.onmessage = (e) => {
        try {
          const d = JSON.parse(e.data);
          if (d.type === "state") setState(d.state);
          else if (d.type === "ack") setLastAck({ reqId: d.reqId, ok: !!d.ok, reason: d.reason, ts: Date.now() });
          else if (d.type === "youare" && d.token) { ptoken.current = d.token; setIdDenied(false); try { localStorage.setItem("gs:cup:" + code + ":ptoken", d.token); } catch { /* */ } }
          else if (d.type === "claimdenied") { if (!ptoken.current) setIdDenied(true); }
          else if (d.type === "invite" && d.token) setAdminInvite(d.token);
          else if (d.type === "denied") setDenied(d.error || "Only the commissioner can do that.");
          else if (d.type === "joindenied") {
            setInviteState("invalid"); setInviteErr(d.error || "Joining this Cup is by invitation only.");
            try { localStorage.removeItem("gs:cup:" + code + ":invite"); localStorage.removeItem("gs:cup:" + code + ":me"); } catch { /* */ }
          }
        } catch { /* */ }
      };
      ws.onclose = () => { if (alive) { setConn("offline"); setTimeout(connect, 1500); } };
    };
    connect();
    return () => { alive = false; try { ws.close(); } catch { /* */ } };
  }, [code]);

  // Returns whether the message was actually sent on an open socket — the caller surfaces a clear
  // "not saved" state instead of a score silently vanishing on a flaky course connection.
  const send = (obj: any): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try { ws.send(JSON.stringify({ ...obj, token: token.current || undefined, ptoken: ptoken.current || undefined })); return true; } catch { return false; }
  };

  // Remember any Cup I open so it lists on the Ryder Cup home.
  useEffect(() => { if (state?.name) addMyCup(code, state.name); }, [code, state?.name]);

  // Who am I in this Cup — a roster entry I registered by joining with the code. When signed in we
  // key identity to the account id so the same person is recognized on any device they log into;
  // otherwise a per-device random id is stored.
  const acct = getAccount();
  const meId = useRef<string>("");
  try { meId.current = localStorage.getItem("gs:cup:" + code + ":me") || (acct ? "acct_" + acct.id : ""); } catch { /* */ }
  meIdRef.current = meId.current; // mirror for the socket onopen claim
  const mePlayer = state?.roster?.find((p: any) => p.id === meId.current) || null;
  useEffect(() => { if (mePlayer && invite) { try { localStorage.removeItem("gs:cup:" + code + ":invite"); } catch { /* */ } } }, [!!mePlayer, invite, code]);
  // My role: commissioner (holds the token), captain of a team, or ordinary player.
  const myCaptainTeam: "A" | "B" | null = state?.captains?.A === meId.current ? "A" : state?.captains?.B === meId.current ? "B" : null;
  const canSetup = isAdmin || !!myCaptainTeam;
  // A player with matches lands on their own "My Cup" view by default; everyone else on the board.
  useEffect(() => {
    if (viewInit.current || !state) return;
    viewInit.current = true;
    if (mePlayer && state.matches.length) setView("mine");
  }, [state, mePlayer]);
  const [joinName, setJoinName] = useState(acct?.name || ""); const [joinHcp, setJoinHcp] = useState("");
  const doJoin = () => {
    const n = joinName.trim(); if (!n) return;
    let id = meId.current;
    if (!id) { id = Math.random().toString(36).slice(2, 10); meId.current = id; }
    try { localStorage.setItem("gs:cup:" + code + ":me", id); } catch { /* */ }
    send({ type: "join", id, name: n, hcp: parseInt(joinHcp) || 0, invite: invite || undefined });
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
  const sendChatMsg = () => { const t = chatText.trim(); if (!t || !mePlayer) return; send({ type: "chat", name: mePlayer.name, text: t }); setChatText(""); };

  const rosterById: Record<string, any> = useMemo(() => Object.fromEntries((state?.roster || []).map((p: any) => [p.id, p])), [state]);

  const resultFor = (mt: any): MatchResult => {
    const snap = courseForSession(state, mt.sessionId);
    const pars: number[] = snap.holes.map((h: any) => h.par);
    const sis: number[] = snap.holes.map((h: any) => h.si);
    const { method, scoring, hcpOf } = matchInputs(state, mt, rosterById);
    const sideA = mt.sideA.map((id: string) => ({ id, hcp: hcpOf(id) }));
    const sideB = mt.sideB.map((id: string) => ({ id, hcp: hcpOf(id) }));
    const gross: Record<string, (number | null)[]> = {};
    if (isTeamBall(mt.format)) { gross["A"] = mt.scores["A"] || []; gross["B"] = mt.scores["B"] || []; }
    else { for (const id of [...mt.sideA, ...mt.sideB]) gross[id] = mt.scores[id] || []; }
    return computeMatch({ format: mt.format, method, scoring, sideA, sideB, gross, course: { pars, sis } });
  };

  if (!state) return <div className="gs"><div className="frame home"><div className="cup-load"><span className="spin sm" /> Loading the Cup…</div></div></div>;

  if (matchId) {
    const mt = state.matches.find((x: any) => x.id === matchId);
    if (!mt) { setMatchId(null); return null; }
    const standings = cupTotals(state.matches.map(resultFor)).banked;
    return <MatchView key={mt.id} state={state} mt={mt} course={courseForSession(state, mt.sessionId)} rosterById={rosterById} result={resultFor(mt)} resultFor={resultFor} onBack={() => setMatchId(null)} send={send} meId={meId.current} conn={conn} isAdmin={isAdmin} standings={standings} idDenied={idDenied} lastAck={lastAck} initialTab={openTab} />;
  }

  const allResults = state.matches.map(resultFor);
  const totals = cupTotals(allResults);
  // Points in play = sum of each match's capacity (a Nassau match on a 9-hole session is worth 1).
  const totalPts = state.matches.reduce((sum: number, mt: any) => sum + matchPointCapacity(state, mt), 0);
  const need = clinch(totalPts);

  const myId = meId.current;
  const myMatches = mePlayer ? state.matches.filter((mt: any) => mt.sideA.includes(myId) || mt.sideB.includes(myId)) : [];
  // The Cup is "clinched" once a side has the points to win even if matches are still out; it's
  // "complete" when every match is final. Both show the result header; the wording differs.
  const complete = allResults.length > 0 && allResults.every((r: MatchResult) => r.final);
  const clinched = totalPts > 0 && (totals.banked.A >= need.toWin || totals.banked.B >= need.toWin);
  const cupWinner: "A" | "B" | null = (clinched || complete)
    ? (totals.banked.A > totals.banked.B ? "A" : totals.banked.B > totals.banked.A ? "B" : null)
    : null;

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head">
        <button className="backbtn" onClick={() => { location.hash = ""; }}><ChevronLeft size={20} /></button>
        <h2>{state.name}</h2>
        <div className="cup-head-btns">
          {canSetup && <button className={`backbtn ${view === "setup" ? "on" : ""}`} onClick={() => setView(view === "setup" ? (mePlayer ? "mine" : "board") : "setup")} aria-label={isAdmin ? "Setup" : "My team"}><Settings size={18} /></button>}
          <button className="backbtn chatbtn" onClick={() => { setChatOpen(true); setChatUnread(0); }} aria-label="Group chat"><MessageCircle size={18} />{chatUnread > 0 && <span className="chatbadge">{chatUnread > 9 ? "9+" : chatUnread}</span>}</button>
          {isAdmin
            ? <button className="backbtn" onClick={() => setInviteOpen(true)} aria-label="Invite golfers"><UserPlus size={18} /></button>
            : <button className="backbtn" onClick={() => { navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); }).catch(() => {}); }} aria-label="share">{copied ? <Check size={18} /> : <Share2 size={18} />}</button>}
        </div>
      </header>

      {conn !== "online" && (
        <div className="cup-conn">{conn === "connecting" ? <><span className="spin sm" /> Connecting…</> : <><RefreshCw size={13} /> Offline — reconnecting. Scores won't save until you're back on.</>}</div>
      )}

      {!mePlayer && !isAdmin && inviteState === "invalid" && (
        <div className="cup-invite-bad" role="alert"><b>Invite not valid</b><span>{inviteErr}</span></div>
      )}
      {!mePlayer && !isAdmin && inviteState === "none" && (
        <div className="cup-invite-note">You're following this Cup. Golfers join by invitation from the commissioner.</div>
      )}
      {!mePlayer && (isAdmin || inviteState === "valid" || inviteState === "checking") && (
        <div className="cup-join">
          <div className="cj-h"><Users size={15} /> Join this Cup</div>
          <p>{isAdmin ? "Playing too? Add yourself so you can be put on a team." : "You're invited. Add your name and handicap to join."}</p>
          <div className="pf-coderow">
            <input className="dash-pw" style={{ margin: 0, flex: 2 }} value={joinName} onChange={(e) => setJoinName(e.target.value)} placeholder="Your name" />
            <input className="dash-pw" style={{ margin: 0, width: 56, flex: "none", textAlign: "center" }} value={joinHcp} onChange={(e) => setJoinHcp(e.target.value.replace(/[^0-9]/g, ""))} placeholder="hcp" />
            <button className="primary pf-codebtn" disabled={!joinName.trim() || inviteState === "checking"} onClick={doJoin} aria-label="Join"><Check size={16} /></button>
          </div>
        </div>
      )}
      {mePlayer && !mePlayer.team && <div className="cup-waiting">You're in as <b>{mePlayer.name}</b> — waiting to be assigned a team.</div>}

      {/* Headline scoreboard */}
      <div className="cup-score">
        <div className="cup-side" style={{ background: state.teams.A.color }}>
          <span className="cup-sn">{state.teams.A.name}</span>
          <b className="cup-pts">{fmtPts(totals.banked.A)}</b>
        </div>
        <div className="cup-mid"><span>vs</span>{state.matches.length ? <em>{fmtPts(need.toWin)} to win</em> : null}</div>
        <div className="cup-side b" style={{ background: state.teams.B.color }}>
          <b className="cup-pts">{fmtPts(totals.banked.B)}</b>
          <span className="cup-sn">{state.teams.B.name}</span>
        </div>
      </div>
      {state.matches.length > 0 && (() => {
        const total = totalPts;
        const pct = (n: number) => `${Math.max(0, (n / total) * 100)}%`;
        const aB = totals.banked.A, bB = totals.banked.B, aP = totals.projected.A, bP = totals.projected.B;
        return (
          <div className="cup-track">
            <div className="ct-bar">
              <div className="cts" style={{ width: pct(aB), background: state.teams.A.color }} />
              <div className="cts" style={{ width: pct(aP - aB), background: state.teams.A.color, opacity: 0.4 }} />
              <div className="cts ct-gap" />
              <div className="cts" style={{ width: pct(bP - bB), background: state.teams.B.color, opacity: 0.4 }} />
              <div className="cts" style={{ width: pct(bB), background: state.teams.B.color }} />
              <span className="ct-center" />
            </div>
            <div className="ct-cap">
              <b style={{ color: state.teams.A.color }}>{fmtPts(aB)}{aP > aB ? ` → ${fmtPts(aP)}` : ""}</b>
              <span><Trophy size={11} /> {fmtPts(need.toWin)} to win</span>
              <b style={{ color: state.teams.B.color }}>{bP > bB ? `${fmtPts(bP)} ← ` : ""}{fmtPts(bB)}</b>
            </div>
          </div>
        );
      })()}

      {(clinched || complete) && (
        <div className={`cup-final ${cupWinner ? (cupWinner === "A" ? "a" : "b") : "tie"}`} style={cupWinner ? { borderColor: state.teams[cupWinner].color } : undefined}>
          <Trophy size={18} />
          <div className="cf-txt">
            <b>{cupWinner ? `${state.teams[cupWinner].name} ${complete ? "win the Cup" : "have clinched"}` : "Cup tied"}</b>
            <span>{fmtPts(totals.banked.A)}–{fmtPts(totals.banked.B)}{complete ? " · final" : ` · ${fmtPts(need.toWin)} to win`}</span>
          </div>
        </div>
      )}

      <div className="cup-tabs">
        {mePlayer && <button className={view === "mine" ? "on" : ""} onClick={() => setView("mine")}><Trophy size={15} /> My Cup</button>}
        <button className={view === "board" ? "on" : ""} onClick={() => setView("board")}><Flag size={15} /> Matches</button>
      </div>

      {view === "mine" ? (
        <MyCupView state={state} myMatches={myMatches} mePlayer={mePlayer} meId={myId} rosterById={rosterById} resultFor={resultFor} totals={totals} complete={complete} onOpen={openMatch} onCard={openCard} onBoard={() => setView("board")} />
      ) : view === "board" ? (
        <div className="panel cup-panel">
          {state.matches.length > 0 && (
            <div className="cup-filter">
              {(["all", "live", "mine"] as const).map((f) => (
                (f !== "mine" || mePlayer) && <button key={f} className={boardFilter === f ? "on" : ""} onClick={() => setBoardFilter(f)}>{f === "all" ? "All" : f === "live" ? "Live" : "My matches"}</button>
              ))}
            </div>
          )}
          {state.sessions.length === 0 && <p className="hint" style={{ textAlign: "center" }}>{isAdmin ? "No sessions yet — open Setup to build the weekend and set pairings." : "The commissioner hasn't set up any sessions yet."}</p>}
          {(() => {
            let shown = 0;
            const blocks = state.sessions.map((s: any) => {
              const snap = courseForSession(state, s.id);
              let ms = state.matches.filter((m: any) => m.sessionId === s.id);
              if (boardFilter === "mine") ms = ms.filter((m: any) => m.sideA.includes(myId) || m.sideB.includes(myId));
              else if (boardFilter === "live") ms = ms.filter((m: any) => { const r = resultFor(m); return r.holesPlayed > 0 && !r.final; });
              if (boardFilter !== "all" && ms.length === 0) return null;
              shown += ms.length;
              return (
                <div key={s.id} className="cup-sess">
                  <div className="cup-sess-h"><b>{s.name}</b><span>{fmtLabel(s.format)} · {snap.name} · {snap.holes.length} holes</span></div>
                  {ms.length === 0 ? <p className="hint" style={{ margin: "4px 0 10px" }}>No matches yet.</p> : ms.map((mt: any) => <MatchRow key={mt.id} mt={mt} state={state} result={resultFor(mt)} rosterById={rosterById} onOpen={() => openMatch(mt.id)} />)}
                </div>
              );
            });
            return <>{blocks}{state.matches.length > 0 && boardFilter !== "all" && shown === 0 && <p className="hint" style={{ textAlign: "center" }}>{boardFilter === "live" ? "No matches are live right now." : "You're not in any matches yet."}</p>}</>;
          })()}
        </div>
      ) : (
        <CupSetup state={state} send={send} isAdmin={isAdmin} captainTeam={myCaptainTeam} meId={meId.current} onInvite={() => setInviteOpen(true)} />
      )}
      {isAdmin && <CupInvite open={inviteOpen} onClose={() => { setInviteOpen(false); setDenied(""); }} state={state} send={send} code={code} token={adminInvite} conn={conn} denied={denied} />}
      <div className="cup-code-foot">Cup code <b>{code}</b> · share it so everyone sees the same board</div>

      {chatOpen && (
        <div className="chatwrap" onClick={() => setChatOpen(false)}>
          <div className="chatcard" onClick={(e) => e.stopPropagation()}>
            <div className="chathead"><div><h3>Cup chat</h3><span className="chatsub">Everyone in {code}</span></div><button className="xbtn" onClick={() => setChatOpen(false)}>✕</button></div>
            <div className="chatlog">
              {chatMsgs.length === 0 && <div className="chatempty">No messages yet. Trash talk, pairings, tee times — go.</div>}
              {chatMsgs.map((m: any) => {
                const mine = !!mePlayer && m.name === mePlayer.name;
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
              <input value={chatText} maxLength={280} placeholder={mePlayer ? "Message the group…" : "Join the Cup to chat"} disabled={!mePlayer}
                onChange={(e) => setChatText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") sendChatMsg(); }} />
              <button onClick={sendChatMsg} disabled={!mePlayer || !chatText.trim()} aria-label="Send"><Send size={18} /></button>
            </div>
            {!mePlayer && <div className="chatclaim">Join the Cup above to chat.</div>}
          </div>
        </div>
      )}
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
        <span className={`cm-side ${lead === "A" ? "win" : result.final && lead !== "A" ? "lose" : ""}`} style={{ color: lead === "A" ? state.teams.A.color : undefined }}>{a}</span>
        <span className="cm-v">v</span>
        <span className={`cm-side ${lead === "B" ? "win" : result.final && lead !== "B" ? "lose" : ""}`} style={{ color: lead === "B" ? state.teams.B.color : undefined }}>{b}</span>
      </div>
      <div className={`cm-status ${statusCls}`}>{statusCls === "live" && <span className="cm-pulse" />}{result.label === "—" ? "—" : teamify(result.label, state.teams)}</div>
    </button>
  );
}

/* ------------------------------------------------------------------ Match scorecard (horizontal, matches a regular round) */
function MatchScorecard({ state, mt, result, rosterById, meId }: any) {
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
  if (teamBall) {
    const teamHcp = (ids: string[]) => mt.format === "foursomes" ? foursomesTeamHcp(ids.map(hcpOf)) : scrambleTeamHcp(ids.map(hcpOf));
    const hA = teamHcp(mt.sideA), hB = teamHcp(mt.sideB);
    const base = method === "gross" ? 0 : method === "low" ? Math.min(hA, hB) : 0;
    rows = [
      { key: "A", name: shortTeam(state.teams.A.name), side: "A", strokes: allocateStrokes(method === "gross" ? 0 : hA - base, sis), gross: mt.scores["A"] || [], isMe: mySide === "A" },
      { key: "B", name: shortTeam(state.teams.B.name), side: "B", strokes: allocateStrokes(method === "gross" ? 0 : hB - base, sis), gross: mt.scores["B"] || [], isMe: mySide === "B" },
    ];
  } else {
    const everyone = [...mt.sideA, ...mt.sideB];
    const minH = Math.min(...everyone.map(hcpOf));
    rows = everyone.map((id: string): Row => ({ key: id, playerId: id, name: rosterById[id]?.name?.split(" ")[0] || "—", side: mt.sideA.includes(id) ? "A" : "B", strokes: allocateStrokes(method === "gross" ? 0 : method === "low" ? hcpOf(id) - minH : hcpOf(id), sis), gross: mt.scores[id] || [], isMe: id === meId }));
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
      <Scorecard
        caption={<><b>{snap.name}</b>{` · ${holes.length} holes · `}{result.statusShort === "Not started" ? "not started" : teamify(result.statusShort, state.teams)}</>}
        holeNums={holes.map((h: any) => h.num)} pars={holes.map((h: any) => h.par)} yards={holes.map((h: any) => h.yards ?? null)} sis={sis}
        showNet={method !== "gross"} rowLabel={teamBall ? "team" : "golfer"}
        players={rows.map((r) => ({
          key: r.key, name: r.name, isMe: r.isMe, canEdit: false, accent: state.teams[r.side].color,
          sub: teamBall ? undefined : state.teams[r.side].name,
          scores: holes.map((_: any, i: number) => r.gross[i] ?? null),
          pops: method !== "gross" ? holes.map((_: any, i: number) => r.strokes[i] || 0) : undefined,
          emphasis: !teamBall && mt.format === "fourball" ? holes.map((_: any, i: number) => countAt(i).has(r.key)) : undefined,
        }))}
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
function MyCupView({ state, myMatches, mePlayer, meId, rosterById, resultFor, totals, complete, onOpen, onCard, onBoard }: any) {
  const myTeam: "A" | "B" | null = mePlayer?.team || null;
  const withRes = myMatches.map((mt: any) => ({ mt, r: resultFor(mt) }));
  const live = withRes.filter((x: any) => x.r.holesPlayed > 0 && !x.r.final);
  const notStarted = withRes.filter((x: any) => x.r.holesPlayed === 0 && !x.r.final);
  const current = live[0] || notStarted[0] || null;
  const sessOf = (mt: any) => state.sessions.find((s: any) => s.id === mt.sessionId);
  const oppIds = (mt: any) => (mt.sideA.includes(meId) ? mt.sideB : mt.sideA);
  const partnerIds = (mt: any) => (mt.sideA.includes(meId) ? mt.sideA : mt.sideB).filter((id: string) => id !== meId);

  return (
    <div className="panel cup-panel">
      {myTeam ? (
        <div className="mycup-team"><span className="mct-dot" style={{ background: state.teams[myTeam].color }} />You're on <b style={{ color: state.teams[myTeam].color, marginLeft: 4 }}>{state.teams[myTeam].name}</b></div>
      ) : (
        <div className="cup-waiting">You're in as <b>{mePlayer.name}</b> — waiting to be assigned a team.</div>
      )}

      {current ? (() => {
        const { mt, r } = current; const s = sessOf(mt); const snap = courseForSession(state, mt.sessionId);
        const opp = teamNames(oppIds(mt), rosterById); const pIds = partnerIds(mt); const partner = pIds.length ? teamNames(pIds, rosterById) : null;
        return (
          <button className="mycup-cur" onClick={() => onOpen(mt.id)}>
            <div className="mcc-top"><span className="mcc-tag">{r.holesPlayed > 0 ? "Your match · live" : "Your match · up next"}</span><ChevronRight size={18} /></div>
            <div className="mcc-sess">{s ? s.name + " · " : ""}{fmtLabel(mt.format)} · {snap.name} · {snap.holes.length} holes</div>
            <div className="mcc-vs">{partner ? <>with <b>{partner}</b> · </> : null}vs <b>{opp}</b></div>
            <div className="mcc-status">{teamify(r.statusShort, state.teams)}</div>
            <div className="mcc-btn">{r.holesPlayed > 0 ? "Continue match" : "Start match"}</div>
          </button>
        );
      })() : (
        <p className="hint" style={{ textAlign: "center" }}>{myMatches.length ? "All your matches are done — nice work." : "No matches set for you yet. The commissioner sets the pairings."}</p>
      )}

      <div className="mycup-score">
        <div style={{ color: state.teams.A.color }}><b>{fmtPts(totals.banked.A)}</b><span>{state.teams.A.name}</span></div>
        <span className="mcs-v">–</span>
        <div style={{ color: state.teams.B.color }}><b>{fmtPts(totals.banked.B)}</b><span>{state.teams.B.name}</span></div>
      </div>

      {myTeam && withRes.length > 0 && (() => {
        const other = myTeam === "A" ? "B" : "A";
        let W = 0, L = 0, H = 0, pts = 0, inProg = 0; let agg: StatTally = emptyTally();
        for (const { mt, r } of withRes) {
          pts += (r.points?.[myTeam]) || 0;
          if (r.final) { const mp = r.points[myTeam] ?? 0, op = r.points[other] ?? 0; if (mp > op) W++; else if (op > mp) L++; else H++; }
          else if (r.holesPlayed > 0) inProg++;
          if (mt.format === "singles" || mt.format === "fourball") agg = addTally(agg, holeStats(courseForSession(state, mt.sessionId).holes, mt.scores[meId] || [], (mt.stats && mt.stats[meId]) || {}));
        }
        const hasStats = agg.fwAtt > 0 || agg.girElig > 0 || agg.puttsN > 0;
        return (
          <>
            <div className="cup-sub" style={{ marginTop: 16 }}><Trophy size={14} /> Your record{!complete && " · live"}</div>
            <div className="mycup-record">
              <div><b>{W}–{L}–{H}</b><span>Win–Loss–Halve{inProg ? ` · ${inProg} in play` : ""}</span></div>
              <div><b>{fmtPts(pts)}</b><span>points your matches earned</span></div>
            </div>
            {hasStats && (
              <>
                <div className="cup-sub" style={{ marginTop: 16 }}><Target size={14} /> Your stats{!complete && " · live"}</div>
                <div className="mycup-stats">
                  <div className="mcst"><b>{agg.fwAtt ? `${Math.round(agg.fwHit / agg.fwAtt * 100)}%` : "—"}</b><span>Fairways{agg.fwAtt ? ` ${agg.fwHit}/${agg.fwAtt}` : ""}</span></div>
                  <div className="mcst"><b>{agg.girElig ? `${Math.round(agg.girC / agg.girElig * 100)}%` : "—"}</b><span>GIR{agg.girElig ? ` ${agg.girC}/${agg.girElig}` : ""}</span></div>
                  <div className="mcst"><b>{agg.puttsN ? agg.putts : "—"}</b><span>Putts{agg.puttsN ? ` · ${agg.puttsN} holes` : ""}</span></div>
                </div>
                <p className="hint" style={{ margin: "6px 2px 0" }}>Singles &amp; Four-Ball only. Team-ball matches count toward your record, not these stats.</p>
              </>
            )}
          </>
        );
      })()}

      {withRes.length > 0 && (
        <>
          <div className="cup-sub" style={{ marginTop: 16 }}><List size={14} /> Match history</div>
          {withRes.map(({ mt, r }: any) => {
            const s = sessOf(mt); const snap = courseForSession(state, mt.sessionId);
            const opp = teamNames(oppIds(mt), rosterById); const pIds = partnerIds(mt); const partner = pIds.length ? teamNames(pIds, rosterById) : null;
            return (
              <button key={mt.id} className="mycup-hrow" onClick={() => onCard(mt.id)}>
                <div className="mch-main"><b>{s ? s.name + " · " : ""}{fmtLabel(mt.format)}</b><span>{partner ? `with ${partner} · ` : ""}vs {opp} · {snap.name}</span></div>
                <div className="mch-res">{r.label === "—" ? "—" : teamify(r.label, state.teams)}<ClipboardList size={14} /></div>
              </button>
            );
          })}
        </>
      )}

      <button className="linkbtn" style={{ marginTop: 14 }} onClick={onBoard}>See the full scoreboard</button>
    </div>
  );
}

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
        <p className="hint" style={{ textAlign: "center" }}>The commissioner is assigning teams directly. Your squad appears below as it fills in.</p>
      )}
      <TeamColumns state={state} />
    </div>
  );
}

// What the commissioner sees: a readiness checklist — each item shows done / still-to-do and opens
// its editor inline. Starts expanded on the first incomplete step.
function CommissionerSetup({ state, send, meId, onInvite }: any) {
  const unassigned = state.roster.filter((p: any) => !p.team);
  const draftMode = state.teamMode === "draft";
  // Manual A/B buttons are available except while a draft is actively on the clock — so the
  // commissioner can still place a late joiner before the draft starts or after it finishes.
  const canManualAssign = !draftMode || !state.draft.turn;

  const defCourse = state.defaultCourseId && state.courses?.[state.defaultCourseId] ? state.courses[state.defaultCourseId] : state.course;
  const courseDone = !!defCourse && defCourse.name !== "Demo Course";
  const rosterCount = state.roster.length;
  const teamsDone = rosterCount >= 2 && unassigned.length === 0 && (!draftMode || (!!state.captains?.A && !!state.captains?.B));
  const sessWithMatch = state.sessions.filter((s: any) => state.matches.some((m: any) => m.sessionId === s.id));
  const scheduleDone = state.sessions.length > 0 && sessWithMatch.length === state.sessions.length;

  const items = [
    { key: "event", icon: <Trophy size={14} />, label: "Event settings", done: true, status: `${SCORINGS.find((s) => s.id === (state.scoring || "match"))!.label} · ${METHODS.find((m) => m.id === state.method)?.label || "handicaps"}` },
    { key: "course", icon: <MapPin size={14} />, label: "Default course", done: courseDone, status: courseDone ? `${defCourse.name} · ${defCourse.holes.length} holes` : "Set the real course" },
    { key: "teams", icon: <Users size={14} />, label: "Players & teams", done: teamsDone, status: rosterCount === 0 ? "Invite golfers" : teamsDone ? `${rosterCount} players · all on teams` : `${rosterCount} in · ${unassigned.length} to assign` },
    { key: "schedule", icon: <Flag size={14} />, label: "Schedule & pairings", done: scheduleDone, status: state.sessions.length === 0 ? "Add sessions" : scheduleDone ? `${state.sessions.length} sessions · ${state.matches.length} matches` : `${state.sessions.length} sessions · add pairings` },
  ];
  const [open, setOpen] = useState<string>(items.find((i) => !i.done)?.key || "event");

  const section = (key: string) => {
    if (key === "event") return (
      <>
        <div className="cup-sub"><Trophy size={14} /> Scoring</div>
        <div className="cup-modeseg">
          {SCORINGS.map((s) => <button key={s.id} className={(state.scoring || "match") === s.id ? "on" : ""} onClick={() => send({ type: "meta", scoring: s.id })}>{s.label}</button>)}
        </div>
        <p className="hint" style={{ margin: "6px 2px 0" }}>{SCORINGS.find((s) => s.id === (state.scoring || "match"))!.sub}.</p>
        <div className="cup-sub" style={{ marginTop: 16 }}><Users size={14} /> Handicaps</div>
        <div className="cup-methods">
          {METHODS.map((m) => <button key={m.id} className={`cup-method ${state.method === m.id ? "on" : ""}`} onClick={() => send({ type: "meta", method: m.id })}><b>{m.label}</b><em>{m.sub}</em></button>)}
        </div>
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
            <p className="hint" style={{ margin: "6px 2px 0" }}>Optional per-hole putts &amp; fairways for Singles and Four-Ball — doesn't affect match results.</p>
          </>
        )}
      </>
    );
    if (key === "course") return (
      <>
        <CoursePicker state={state} send={send} />
        <p className="hint" style={{ margin: "6px 2px 0" }}>Each session uses this unless you set a different course on the session (for a resort weekend across more than one course). A session locks to its course once scores are entered.</p>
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
        {(state.roster || []).length < CUP_ROSTER_MAX && <button className="addgolfers cup-invite" onClick={onInvite}><UserPlus size={16} strokeWidth={2.2} /> Invite golfers</button>}
        {state.teamMode === "draft" && !!state.draft?.turn && <p className="hint" style={{ margin: "6px 2px 0" }}>The draft is on the clock — golfers you add go into the draft pool.</p>}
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
            {unassigned.map((p: any) => (
              <div key={p.id} className="cu-p">
                <span>{p.name} <em>{p.hcp}</em></span>
                <div className="cu-btns">
                  {canManualAssign && <button style={{ background: state.teams.A.color }} onClick={() => send({ type: "rosterUpdate", id: p.id, team: "A" })}>{state.teams.A.name.split(" ")[0]}</button>}
                  {canManualAssign && <button style={{ background: state.teams.B.color }} onClick={() => send({ type: "rosterUpdate", id: p.id, team: "B" })}>{state.teams.B.name.split(" ")[0]}</button>}
                  <button className="cu-x" onClick={() => send({ type: "rosterRemove", id: p.id })}><X size={13} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
        {rosterCount === 0 && <p className="hint" style={{ marginTop: 8 }}>Only golfers you invite can join. Add them from your friends, or send your invite link by text, email or QR code — names appear here as they join.</p>}
      </>
    );
    return (
      <>
        {state.sessions.map((s: any) => <SessionEditor key={s.id} s={s} state={state} send={send} />)}
        <AddSession send={send} />
      </>
    );
  };

  return (
    <div className="panel cup-panel">
      {items.map((it) => (
        <div key={it.key} className={`cup-check ${open === it.key ? "open" : ""}`}>
          <button className="cuc-head" onClick={() => setOpen(open === it.key ? "" : it.key)}>
            <span className={`cuc-mark ${it.done ? "done" : "todo"}`}>{it.done ? <Check size={13} /> : null}</span>
            <span className="cuc-label">{it.icon} {it.label}</span>
            <span className="cuc-status">{it.status}</span>
            <ChevronRight size={16} className="cuc-chev" />
          </button>
          {open === it.key && <div className="cuc-body">{section(it.key)}</div>}
        </div>
      ))}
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
  const [copied, setCopied] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const src = useGolferSources(pickerOpen);
  const sheetRef = useRef<HTMLDivElement>(null);
  // Fetch (or mint) the invite whenever the sheet opens on a live connection.
  useEffect(() => { if (open && conn === "online") send({ type: "inviteGet" }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open, conn]);
  useEffect(() => { if (!open) { setConfirmReset(false); setCopied(false); } else setTimeout(() => sheetRef.current?.querySelector<HTMLElement>(".ci-app")?.focus(), 60); }, [open]);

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
    const ok = send({ type: "rosterAdd", players: picks.map((p) => ({ name: p.name, acctId: p.acctId, hcp: p.hcp ? Number(p.hcp) : 0, team })) });
    return ok ? true : "Not saved — you're offline. Reconnect and try again.";
  };

  const url = token ? cupInviteUrl(code, token) : "";
  const msg = `You're invited to play in ${state.name} on GS2. Tap to join: ${url}`;
  const smsHref = url ? `sms:?&body=${encodeURIComponent(msg)}` : undefined;
  const mailHref = url ? `mailto:?subject=${encodeURIComponent(`Join ${state.name}`)}&body=${encodeURIComponent(`${msg}\n\nOr scan the QR code on the first tee.`)}` : undefined;
  const canShare = typeof navigator !== "undefined" && typeof (navigator as any).share === "function";
  const copy = () => {
    if (!url) return;
    const done = () => { setCopied(true); setTimeout(() => setCopied(false), 1600); };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(done).catch(() => {});
  };
  const share = async () => { if (!url) return; try { await (navigator as any).share({ title: `Join ${state.name}`, text: `You're invited to play in ${state.name} on GS2.`, url }); } catch { /* cancelled */ } };

  return (
    <>
      {open && !pickerOpen && (
        <div className="modal ag-modal" onClick={onClose} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
          <div className="sheet ag-sheet ci-sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-label="Invite golfers" onClick={(e) => e.stopPropagation()}>
            <div className="ag-head">
              <h3>Invite golfers</h3>
              <button className="ag-x" onClick={onClose} aria-label="close"><X size={20} /></button>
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
                  <div className="ci-qr">
                    <div className="qrwrap ci-qrbox" aria-label="Invite QR code" role="img"><QRCodeSVG value={url} size={168} bgColor="#ffffff" fgColor="#0f5a37" level="M" marginSize={2} /></div>
                    <span className="ci-qrcap"><QrCode size={14} /> Scan to join — great on the first tee</span>
                  </div>
                  <div className={`ci-acts ${canShare ? "four" : ""}`}>
                    <a className="ci-act ci-sms" href={smsHref}><MessageSquare size={18} /><span>Text</span></a>
                    <a className="ci-act ci-mail" href={mailHref}><Mail size={18} /><span>Email</span></a>
                    <button className="ci-act ci-copy" onClick={copy}>{copied ? <Check size={18} /> : <Copy size={18} />}<span>{copied ? "Copied" : "Copy link"}</span></button>
                    {canShare && <button className="ci-act ci-share" onClick={share}><Share2 size={18} /><span>More</span></button>}
                  </div>
                  <div className="ci-foot">
                    {!confirmReset
                      ? <><span>Anyone with this link can join until you reset it.</span><button className="linkbtn ci-reset" onClick={() => setConfirmReset(true)}>Reset link</button></>
                      : <><span>Links and QR codes already sent will stop working.</span><button className="linkbtn ci-reset-go" onClick={() => { send({ type: "inviteReset" }); setConfirmReset(false); }}>Reset now</button><button className="linkbtn ci-reset-no" onClick={() => setConfirmReset(false)}>Keep</button></>}
                  </div>
                </>
              )}
          </div>
        </div>
      )}
      <AddGolfers open={open && pickerOpen} onClose={() => { setPickerOpen(false); onClose(); }} onConfirm={onConfirm}
        friends={src.friends} recent={src.recent} signedIn={src.signedIn} existingKeys={existingKeys} maxAdd={room}
        fields={{ hcp: true }} sides={sides} defaultSide="none" fullNote="That's the most you can add to this Cup at once." />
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
                    <span>{isCap && <Crown size={12} className="crt-crown" />}{p.name}<em>{p.hcp}</em></span>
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

// Shared course search (same catalog search the rest of the app uses). Calls back with a course
// object carrying its catalog id, so the Cup can snapshot it. Used for the default and per session.
function CourseSearchBox({ onPicked, onCancel }: any) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    const t = setTimeout(async () => {
      try { const r = await fetch(`/api/courses/search?q=${encodeURIComponent(q.trim())}`); const d = await r.json(); setResults(d.courses || []); } catch { /* */ }
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const pick = async (hit: any) => {
    setBusy(true); setMsg("");
    try {
      const r = await fetch(`/api/courses/${hit.id}`);
      const d = await r.json();
      const holes = (d.holes || []).filter((h: any) => h.num >= 1 && h.num <= 18).map((h: any) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si }));
      if (!holes.length) { setMsg("That course has no scorecard yet — scan it from the main screen first."); setBusy(false); return; }
      // Keep catalog id + coordinates so the Cup can snapshot it and matches can show the satellite view.
      onPicked({ catalogCourseId: String(hit.id), name: d.name || hit.name, where: d.where || hit.where || "", lat: d.lat ?? hit.lat ?? null, lng: d.lng ?? hit.lng ?? null, holes });
    } catch { setMsg("Couldn't load that course."); } finally { setBusy(false); }
  };
  return (
    <div className="cup-course">
      <div className="cc-search">
        <Search size={15} />
        <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setMsg(""); }} placeholder="Search course name…" />
        <button className="linkbtn" onClick={onCancel}>Cancel</button>
      </div>
      {busy && <p className="hint"><span className="spin sm" /> Loading…</p>}
      {msg && <p className="hint">{msg}</p>}
      {results.map((hit) => (
        <button key={hit.id} className="cc-hit" onClick={() => pick(hit)}>
          <b>{hit.name}</b>{hit.where ? <em>{hit.where}</em> : null}
        </button>
      ))}
    </div>
  );
}

// Commissioner sets the Cup's default course.
function CoursePicker({ state, send }: any) {
  const [editing, setEditing] = useState(false);
  const cur = state.defaultCourseId && state.courses?.[state.defaultCourseId] ? state.courses[state.defaultCourseId] : state.course;
  const isDemo = !cur || cur.name === "Demo Course";
  if (editing) return <CourseSearchBox onCancel={() => setEditing(false)} onPicked={(c: any) => { send({ type: "addCourse", setDefault: true, course: c }); setEditing(false); }} />;
  return (
    <div className="cup-course">
      <div className="cc-cur">
        <div>
          <b>{cur?.name || "No course set"}</b>{cur?.where ? <em>{cur.where}</em> : null}
          {cur?.holes ? <span className="cc-holes">{cur.holes.length} holes</span> : null}
          {isDemo && <span className="cc-demo">placeholder par-72 — set the real course</span>}
        </div>
        <button className="linkbtn" onClick={() => setEditing(true)}>Change</button>
      </div>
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
  if (editing) return <CourseSearchBox onCancel={() => setEditing(false)} onPicked={(c: any) => { send({ type: "addCourse", sessionId: s.id, course: c }); setEditing(false); }} />;
  return (
    <div className="cup-sesscourse">
      <div className="csc-info">
        <MapPin size={12} /> <b>{snap.name}</b> <span>· {snap.holes.length} holes</span>
        {inherited ? <em className="csc-tag">default</em> : <em className="csc-tag override">override</em>}
        {locked && <em className="csc-tag locked">locked · scores in</em>}
      </div>
      {!locked && (
        <div className="csc-btns">
          <button className="linkbtn" onClick={() => setEditing(true)}>Change course</button>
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
      {state.roster.length === 0 && <p className="hint">Nobody's joined yet. Invite golfers below — names show up here as they join, then pick your captains.</p>}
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
              <button key={p.id} className={`cd-chip ${myTurn ? "pick" : ""}`} disabled={!myTurn} onClick={() => myTurn && send({ type: "draftPick", playerId: p.id, me: meId })}>
                {p.name}<em>{p.hcp}</em>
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

function AddSession({ send }: any) {
  const [name, setName] = useState(""); const [format, setFormat] = useState<Format>("fourball"); const [open, setOpen] = useState(false);
  if (!open) return <button className="linkbtn" style={{ marginTop: 6 }} onClick={() => setOpen(true)}>+ Add a session</button>;
  return (
    <div className="cup-addsess">
      <input className="dash-pw" style={{ margin: "0 0 8px" }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Session name (e.g. Saturday AM)" />
      <div className="cup-fmt-grid">
        {FORMATS.map((f) => <button key={f.id} className={`cup-fmt ${format === f.id ? "on" : ""}`} onClick={() => setFormat(f.id)}><b>{f.label}</b><em>{f.sub}</em></button>)}
      </div>
      <div className="pf-coderow">
        <button className="primary" style={{ flex: 1 }} disabled={!name.trim()} onClick={() => { send({ type: "sessionAdd", name: name.trim(), format }); setName(""); setOpen(false); }}>Add session</button>
        <button className="linkbtn" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

function SessionEditor({ s, state, send }: any) {
  const ms = state.matches.filter((m: any) => m.sessionId === s.id);
  const [adding, setAdding] = useState(false);
  const twoPer = s.format !== "singles";
  const [a1, setA1] = useState(""); const [a2, setA2] = useState(""); const [b1, setB1] = useState(""); const [b2, setB2] = useState("");
  const teamA = state.roster.filter((p: any) => p.team === "A");
  const teamB = state.roster.filter((p: any) => p.team === "B");
  const nameOf = (id: string) => state.roster.find((p: any) => p.id === id)?.name || "";
  const addMatch = () => {
    const sideA = [a1, twoPer ? a2 : ""].filter(Boolean);
    const sideB = [b1, twoPer ? b2 : ""].filter(Boolean);
    if (!sideA.length || !sideB.length) return;
    send({ type: "matchAdd", sessionId: s.id, sideA, sideB });
    setA1(""); setA2(""); setB1(""); setB2(""); setAdding(false);
  };
  const sel = (val: string, set: (v: string) => void, team: any[]) => (
    <select className="cup-sel" value={val} onChange={(e) => set(e.target.value)}>
      <option value="">—</option>
      {team.map((p: any) => <option key={p.id} value={p.id}>{p.name} ({p.hcp})</option>)}
    </select>
  );
  return (
    <div className="cup-sess-ed">
      <div className="cup-sess-h"><b>{s.name}</b><span>{fmtLabel(s.format)}<button className="cse-del" onClick={() => send({ type: "sessionRemove", id: s.id })}><X size={13} /></button></span></div>
      <SessionCourseRow s={s} state={state} send={send} />
      {ms.map((m: any) => (
        <div key={m.id} className="cse-match">
          <span>{teamNames(m.sideA, Object.fromEntries(state.roster.map((p: any) => [p.id, p])))} v {teamNames(m.sideB, Object.fromEntries(state.roster.map((p: any) => [p.id, p])))}</span>
          <button onClick={() => send({ type: "matchRemove", id: m.id })}><X size={13} /></button>
        </div>
      ))}
      {adding ? (
        <div className="cse-add">
          <div className="cse-pick"><span style={{ color: state.teams.A.color }}>{state.teams.A.name}</span>{sel(a1, setA1, teamA)}{twoPer && sel(a2, setA2, teamA)}</div>
          <div className="cse-pick"><span style={{ color: state.teams.B.color }}>{state.teams.B.name}</span>{sel(b1, setB1, teamB)}{twoPer && sel(b2, setB2, teamB)}</div>
          <div className="pf-coderow"><button className="primary" style={{ flex: 1 }} onClick={addMatch}>Add match</button><button className="linkbtn" onClick={() => setAdding(false)}>Cancel</button></div>
        </div>
      ) : <button className="linkbtn" onClick={() => setAdding(true)}>+ Add a pairing</button>}
    </div>
  );
}

/* ------------------------------------------------------------------ Match scoring (personal hole view) */
function MatchView({ state, mt, course, rosterById, result, resultFor, onBack, send, meId, conn, isAdmin, standings, idDenied, lastAck, initialTab }: any) {
  const sess = state.sessions.find((s: any) => s.id === mt.sessionId);
  const expCourseId = effCourseId(state, mt.sessionId);
  const iAmIn = mt.sideA.includes(meId) || mt.sideB.includes(meId);
  const canEdit = iAmIn || isAdmin; // the foursome (plus the commissioner) can enter/edit; others watch
  const [h, setH] = useState(() => firstOpenHole(mt, course.holes.length));
  const [saveErr, setSaveErr] = useState("");
  // Optimistic local values let rapid +/- taps accumulate from the last intended value instead of
  // recomputing from a stale server echo; `pend` tracks in-flight writes by request id for the ack.
  const [optimistic, setOptimistic] = useState<Record<string, number | null>>({});
  const [pend, setPend] = useState<Record<string, { key: string; val: number | null }>>({});
  const hole = course.holes[h];
  const teamBall = isTeamBall(mt.format);
  const dispVal = (slot: string): number | null => { const k = `${slot}:${h}`; return k in optimistic ? optimistic[k] : (mt.scores[slot]?.[h] ?? null); };
  const scoreOf = (slot: string) => dispVal(slot);
  const setScore = (slot: string, v: number | null) => {
    if (!canEdit) return;
    const key = `${slot}:${h}`;
    const reqId = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
    setOptimistic((o) => ({ ...o, [key]: v }));
    const ok = send({ type: "score", matchId: mt.id, slot, hole: h, value: v, expectedCourseId: expCourseId, reqId });
    if (!ok) { setOptimistic((o) => { const n = { ...o }; delete n[key]; return n; }); setSaveErr("Couldn't save — you're offline. Try again when you're back on."); return; }
    setSaveErr("");
    setPend((p) => ({ ...p, [reqId]: { key, val: v } }));
  };
  // Server acknowledged a write: on success drop it from pending; on failure roll back the optimistic
  // value and explain. A late ack for an already-cleared request is ignored.
  useEffect(() => {
    if (!lastAck) return;
    setPend((p) => {
      if (!(lastAck.reqId in p)) return p;
      const { key } = p[lastAck.reqId]; const n = { ...p }; delete n[lastAck.reqId];
      if (!lastAck.ok) {
        setOptimistic((o) => { const m = { ...o }; delete m[key]; return m; });
        setSaveErr(lastAck.reason === "stale-course" ? "The course changed — reopen this match." : lastAck.reason === "not-authorized" ? "You can't change that here." : lastAck.reason === "score-first" ? "Enter the hole's score first, then add stats." : "That didn't save — try again.");
      }
      return n;
    });
  }, [lastAck]);
  // Clear optimistic values the authoritative state has caught up to.
  useEffect(() => {
    setOptimistic((o) => {
      const keys = Object.keys(o); if (!keys.length) return o;
      let changed = false; const n: Record<string, number | null> = { ...o };
      for (const k of keys) { const i = k.indexOf(":"); const slot = k.slice(0, i); const hh = Number(k.slice(i + 1)); if ((mt.scores[slot]?.[hh] ?? null) === o[k]) { delete n[k]; changed = true; } }
      return changed ? n : o;
    });
  }, [mt.scores]);
  const saving = Object.keys(pend).length > 0;
  const holeRes = result.holeResults[h];
  const mySide: "A" | "B" | null = mt.sideA.includes(meId) ? "A" : mt.sideB.includes(meId) ? "B" : null;

  // Optional putts/fairway capture — Singles & Four-Ball only, and only for an authorized scorer.
  const statFormat = mt.format === "singles" || mt.format === "fourball";
  const statsEnabled = !!state.statsOn && statFormat && canEdit;
  const matchPlayers = [...mt.sideA, ...mt.sideB];
  const canPickSubject = state.statEntryMode === "group" || (isAdmin && !iAmIn);
  const [statSubject, setStatSubject] = useState<string>(iAmIn ? meId : matchPlayers[0]);
  const statSubj = canPickSubject ? statSubject : meId;
  const sendStat = (playerId: string, key: "fir" | "putts", value: boolean | number | null) => {
    if (!statsEnabled) return;
    const reqId = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
    const ok = send({ type: "stat", matchId: mt.id, playerId, hole: h, key, value, expectedCourseId: expCourseId, reqId });
    if (!ok) { setSaveErr("Couldn't save — you're offline. Try again when you're back on."); return; }
    setSaveErr(""); setPend((p) => ({ ...p, [reqId]: { key: "stat", val: null } }));
  };
  const [tab, setTab] = useState<"map" | "matches" | "scorecard">(initialTab === "scorecard" ? "scorecard" : "map");
  // Matches tab opens a read-only peek at any group's card without disturbing your own live match.
  const [inspectId, setInspect] = useState<string | null>(null);
  const inspectMt = inspectId ? state.matches.find((m: any) => m.id === inspectId) : null;
  const inspectSess = inspectMt ? state.sessions.find((s: any) => s.id === inspectMt.sessionId) : null;
  const [nassauOpen, setNassauOpen] = useState(false); // Nassau segments collapsed by default in the compact header

  // Hole geometry from the resolved session course, same source and behaviour as a regular round.
  // Older Cups may have a course saved without coordinates (the scorecard is locked, but coords are
  // map-only and safe to resolve): look them up by catalog id or name so the hole view still works.
  const [resolvedCoords, setResolvedCoords] = useState<{ lat: number; lng: number; trusted: boolean } | null>(null);
  useEffect(() => {
    if (course?.lat != null && course?.lng != null) { setResolvedCoords(null); return; }
    let alive = true;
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
    })();
    return () => { alive = false; };
  }, [course?.lat, course?.lng, course?.catalogCourseId, course?.name]);
  const lat = course?.lat ?? resolvedCoords?.lat ?? null;
  const lng = course?.lng ?? resolvedCoords?.lng ?? null;
  const coordsTrusted = (course?.lat != null && course?.lng != null) || (resolvedCoords?.trusted ?? false);
  const [holeMap, setHoleMap] = useState<any>(null);
  const [reload, setReload] = useState(0);
  const [savingHole, setSavingHole] = useState(false);
  const [skipMap, setSkipMap] = useState<Set<number>>(() => new Set()); // holes the group skipped mapping
  useEffect(() => {
    if (lat == null || lng == null) { setHoleMap({ available: false }); return; }
    setHoleMap(null);
    const ctrl = new AbortController();
    const card = course.holes.map((hh: any) => ({ num: hh.num, par: hh.par, yards: hh.yards }));
    fetch(`/api/holemap`, { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", signal: ctrl.signal, body: JSON.stringify({ lat, lng, holes: course.holes.length, card }) })
      .then((r) => r.json()).then(setHoleMap).catch(() => setHoleMap({ available: false, retry: true }));
    return () => ctrl.abort();
  }, [lat, lng, course.holes.length, reload]);

  // R-SHARED-1 — the SAME personal hole experience everyday golf uses, from the one shared hook. Casual match
  // play carries no distance-assistance restriction; a restricted format would gate club tips at the call site.
  const { bag: myBag, clubRecOn } = useHoleExperience();
  // Shot tracking — the SAME shared implementation as everyday golf; cup golfers no longer lose this. Keyed
  // by IDENTITY (account if signed in, else this match's roster id) + match, so another golfer on the same
  // device never inherits these shots. Shots are personal and never affect the match score.
  const shotIdentity = getAccount()?.id || meId || "guest";
  const shotTrack = useShotTracking(`gs:cupshots:${mt.id}:${shotIdentity}`);
  const [selShot, setSelShot] = useState<ClubRef>({ name: "Dr" });
  const [shotMsg, setShotMsg] = useState("");
  const shotClubs: ClubRef[] = myBag.filter((c) => c.type !== "putter").length
    ? myBag.filter((c) => c.type !== "putter").map((c) => ({ id: c.id, name: c.name }))
    : ["Dr", "3w", "5w", "Hyb", "3i", "4i", "5i", "6i", "7i", "8i", "9i", "PW", "GW", "SW", "LW"].map((n) => ({ name: n }));
  // Keep the shot-club selection valid + current as the bag changes (rename keeps id, refreshes the name).
  useEffect(() => {
    if (!shotClubs.length) return;
    const cur = shotClubs.find((c) => (selShot.id && c.id ? c.id === selShot.id : c.name === selShot.name));
    if (!cur) setSelShot(shotClubs[0]);
    else if (cur.id !== selShot.id || cur.name !== selShot.name) setSelShot(cur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myBag]);
  // GPS for personal distances — ONE shared lifecycle (identical to everyday golf): validated fixes,
  // original-fix-time freshness, teleport guard, foreground/background handling and stale expiry. This
  // replaced a thinner cup-only watch that stamped cached fixes with Date.now() and never expired them.
  // Casual match play does not broadcast positions, so no onFix. Each phone tracks independently.
  const geo = useGps({ mapVisible: true });
  const gps = geo.gps;
  // Save-hole (capture) messages share the single error channel the GPS control reads, as before — the watch
  // error comes from the shared hook, capture messages from here; combined for display.
  const [saveMsg, setSaveMsg] = useState("");
  const gpsErr = geo.gpsErr || saveMsg;

  // Mapped hole = banked geometry for this hole; otherwise, if we have a course location, drop into
  // progressive capture so the hole view is never a dead-end (and the course gets mapped in play).
  const hmFound = holeMap?.available && Array.isArray(holeMap.holes) ? holeMap.holes.find((x: any) => x.ref === hole.num) : null;
  const hmPlayable = hmFound && Array.isArray(hmFound.greenC) ? hmFound : null; // playable once it has a green
  const mapResolved = holeMap != null; // the holemap fetch has returned — don't offer capture mid-load
  // Capture banks geometry to the SHARED course record, so it's only offered with TRUSTED coordinates;
  // an ambiguous course match can show nothing to bank wrongly. Two-point mapping seeds the tee pin from
  // any stored tee; Skip dismisses it for this hole so scoring falls back to the stepper.
  const capture = mapResolved && !hmPlayable && coordsTrusted && lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng) && !skipMap.has(hole.num);
  const seedTee = hmFound && Array.isArray(hmFound.tee) ? hmFound.tee : null;
  const hm = hmPlayable || (capture ? { ref: hole.num, par: hole.par, line: seedTee ? [seedTee, seedTee] : [], tee: seedTee, green: null, greenC: null, fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: 0, endpoints: { tee: !!seedTee, green: false } } : null);
  const haveMap = !!hm;
  const mapLoading = lat != null && !mapResolved; // still fetching this hole's geometry

  // Bank one hole's tee and/or green (tap or GPS) to the shared course catalog — same path as a round.
  const saveHole = async (holeNum: number, par: number | null, ends: { tee?: { lat: number; lng: number; src: "tap" | "gps"; acc?: number }; green?: { lat: number; lng: number; src: "tap" | "gps"; acc?: number } }) => {
    if (lat == null || lng == null) return;
    if (!ends.tee && !ends.green) return;
    // A GPS-sourced pin may only bank the shared course map from a CURRENT fix (freshness, not just accuracy).
    if ((ends.tee?.src === "gps" || ends.green?.src === "gps") && !geo.reliable) { setSaveMsg("Your GPS fix isn't current — wait for a live fix, or tap the spot on the map instead."); return; }
    setSavingHole(true); setSaveMsg("");
    try {
      const body = { lat, lng, holeNum, par, courseName: course.name || "crowd", tee: ends.tee, green: ends.green };
      const r = await fetch("/api/savehole", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const d: any = await r.json();
      if (d && d.ok) setReload((n) => n + 1);
      else if (d && d.reason === "low-accuracy") setSaveMsg("That GPS fix is too rough to save — stand on the spot, or tap it on the map instead.");
      else if (d && d.reason === "bad-separation") setSaveMsg("Those tee and green pins look too far apart (or too close) — double-check them.");
    } catch { /* */ } finally { setSavingHole(false); }
  };

  const optRef = useRef(optimistic); optRef.current = optimistic;
  const baseVal = (slot: string): number | null => { const k = `${slot}:${h}`; return k in optRef.current ? optRef.current[k] : (mt.scores[slot]?.[h] ?? null); };
  const curVal = (slot: string) => dispVal(slot);
  const adjust = (slot: string, d: number) => { const b = baseVal(slot); if (d < 0 && b == null) return; setScore(slot, Math.max(1, Math.min(20, (b ?? hole.par) + d))); };
  const slotToPar = (slot: string) => { const arr = mt.scores[slot] || []; let tp = 0, n = 0; course.holes.forEach((hh: any, i: number) => { const v = arr[i]; if (v != null) { tp += v - hh.par; n++; } }); return { txt: n ? fmtToPar(tp) : "", cls: toParClass(tp) }; };
  const glPlayers = (teamBall
    ? (["A", "B"] as const).map((side) => { const s = slotToPar(side); return { id: side, name: state.teams[side].name, isMe: mySide === side, val: curVal(side), toParTxt: s.txt, toParCls: s.cls }; })
    : [...mt.sideA, ...mt.sideB].map((id: string) => { const s = slotToPar(id); return { id, name: rosterById[id]?.name || "—", isMe: id === meId, val: curVal(id), toParTxt: s.txt, toParCls: s.cls }; })
  ).sort((a, b) => (a.isMe ? -1 : 0) - (b.isMe ? -1 : 0));

  const stepper = (slot: string, label: string, color?: string) => {
    const v = scoreOf(slot);
    return (
      <div className="mv-row" key={slot}>
        <span className="mv-name" style={{ color }}>{label}</span>
        <div className="mv-step">
          <button disabled={!canEdit} onClick={() => adjust(slot, -1)}><Minus size={17} /></button>
          <button className={`mv-num ${v == null ? "empty" : ""}`} disabled={!canEdit} onClick={() => setScore(slot, hole.par)}>{v == null ? "–" : v}{v == null && canEdit && <em>tap</em>}</button>
          <button disabled={!canEdit} onClick={() => adjust(slot, 1)}><Plus size={17} /></button>
        </div>
      </div>
    );
  };

  // Personal putts/fairways live in the map's caddie panel — the viewer's own, just like a regular
  // round (the map handles par-3 fairway suppression). Group/commissioner entry for other players uses
  // the picker row, which also carries the viewer's own stats whenever the map panel isn't on screen.
  const { method: siMethod, hcpOf: siHcpOf } = matchInputs(state, mt, rosterById);
  const siSis = course.holes.map((hh: any) => hh.si);
  const siAll = [...mt.sideA, ...mt.sideB];
  const siMinH = siAll.length ? Math.min(...siAll.map(siHcpOf)) : 0;
  const myStrokesHole = (statsEnabled && iAmIn && !teamBall)
    ? (allocateStrokes(siMethod === "gross" ? 0 : siMethod === "low" ? siHcpOf(meId) - siMinH : siHcpOf(meId), siSis)[h] || 0) : 0;
  const myHoleStat = (mt.stats && mt.stats[meId] && mt.stats[meId][h]) || {};
  const statTrack = (statsEnabled && iAmIn)
    ? { on: true, strokes: myStrokesHole, fir: myHoleStat.fir ?? null, onFir: (v: boolean | null) => sendStat(meId, "fir", v), putts: myHoleStat.putts ?? null, onPutts: (v: number | null) => sendStat(meId, "putts", v) }
    : undefined;
  // Personal stats now live in the map's on-demand sheet, so the subject-picker row only shows for
  // group/commissioner entry (canPickSubject) or whenever the map panel isn't on screen (fallback).
  const mapPanelOn = tab === "map" && haveMap && !capture; // the satellite caddie panel is on screen
  const showStatRow = statsEnabled && (!mapPanelOn || canPickSubject);
  // GPS control for the in-map icon (the facelift moves it off the full-width button below the map).
  const gpsState: "off" | "locating" | "on" | "error" | "unavailable" =
    gps ? "on" : gpsErr === "locating" ? "locating" : gpsErr ? "error"
    : (typeof navigator !== "undefined" && navigator.geolocation ? "off" : "unavailable");
  const gpsCtl = { state: gpsState, onToggle: geo.toggle };

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head"><button className="backbtn" onClick={onBack}><ChevronLeft size={20} /></button><h2>{fmtLabel(mt.format)}</h2><span /></header>

      {conn !== "online" && (
        <div className="cup-conn">{conn === "connecting" ? <><span className="spin sm" /> Connecting…</> : <><RefreshCw size={13} /> Offline — reconnecting. Your scores won't save until you're back on.</>}</div>
      )}
      {idDenied && <div className="cup-saveerr">This device isn't recognized as a player here — ask the commissioner to re-add you to score.</div>}
      {saveErr && <div className="cup-saveerr">{saveErr}</div>}
      {saving && !saveErr && <div className="cup-saving"><span className="spin sm" /> Saving…</div>}

      {/* Compact sticky header: matchup + live status always visible, a small Cup-tally pill in team
          colors, and (match-play only has none) Nassau segments collapsed behind a tap. */}
      <div className="mv-head2">
        <div className="mv-h2row">
          <div className="mv-h2match">
            <span className="mv-dot" style={{ background: state.teams.A.color }} /><b>{teamNames(mt.sideA, rosterById)}</b>
            <span className="mv-h2vs">v</span>
            <span className="mv-dot" style={{ background: state.teams.B.color }} /><b>{teamNames(mt.sideB, rosterById)}</b>
          </div>
          {standings && (
            <div className="mv-cuppill" aria-label="Cup score">
              <span style={{ color: state.teams.A.color }}>{shortTeam(state.teams.A.name)} {fmtPts(standings.A)}</span>
              <span className="mv-cupsep">·</span>
              <span style={{ color: state.teams.B.color }}>{fmtPts(standings.B)} {shortTeam(state.teams.B.name)}</span>
            </div>
          )}
        </div>
        <div className="mv-h2row2">
          <span className={`mv-statusbadge ${result.final ? "fin" : ""}`}>{teamify(result.statusShort, state.teams)}</span>
          <span className="mv-h2sub">{sess ? sess.name + " · " : ""}{course.name}</span>
          {result.scoring === "nassau" && result.segments && (
            <button className="mv-nassaubtn" onClick={() => setNassauOpen((o) => !o)} aria-expanded={nassauOpen}>Nassau {nassauOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}</button>
          )}
        </div>
        {nassauOpen && result.scoring === "nassau" && result.segments && (
          <div className="mv-nassau">
            {result.segments.map((s: any) => {
              const r = s.result; const lead = r.winner;
              return (
                <div key={s.key} className={`mvn-seg ${r.complete ? "done" : r.played ? "live" : ""}`}>
                  <span className="mvn-lbl">{s.label}</span>
                  <span className="mvn-val" style={{ color: lead ? state.teams[lead].color : undefined }}>
                    {r.played === 0 ? "—" : lead ? state.teams[lead].name : "AS"}{r.tiedBySI && lead ? <em> ·SI</em> : null}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* One control: Map (satellite / progressive capture, with automatic scoring fallback) ·
          Matches (every group's live card, read-only) · Scorecard (this match, full card) */}
      <div className="mv-pane">
        <button className={tab === "map" ? "on" : ""} onClick={() => { setTab("map"); setInspect(null); }}><MapIcon size={14} /> Map</button>
        <button className={tab === "matches" ? "on" : ""} onClick={() => setTab("matches")}><List size={14} /> Matches</button>
        <button className={tab === "scorecard" ? "on" : ""} onClick={() => { setTab("scorecard"); setInspect(null); }}><ClipboardList size={14} /> Scorecard</button>
      </div>

      {tab === "scorecard" ? (
        <MatchScorecard state={state} mt={mt} result={result} rosterById={rosterById} meId={meId} />
      ) : tab === "matches" ? (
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
            <p className="hint" style={{ margin: "10px 2px 0" }}>Tap any match to see its live scorecard. You can only enter scores for your own match.</p>
          </div>
        )
      ) : (<>
      {(mapLoading && !haveMap) ? (
        <div className="holemap-empty"><span className="spin sm" /> Loading the hole…</div>
      ) : haveMap ? (
        <div className="holemap-wrap">
          <Suspense fallback={<div className="holemap-empty"><span className="spin sm" /> Loading satellite…</div>}>
            <HoleMapGL key={`h${hole.num}-${capture ? "c" : "m"}`} hole={hm} me={gps}
              capture={capture} center={capture ? [lat, lng] : undefined} saving={savingHole} expectedYards={hole.yards}
              onSaveHole={capture ? ((ends) => saveHole(hole.num, hole.par, ends)) : undefined}
              onSkip={capture ? (() => setSkipMap((s) => new Set(s).add(hole.num))) : undefined}
              nav={{ num: hole.num, par: hole.par, yards: hole.yards, si: hole.si, onPrev: () => setH((i) => Math.max(0, i - 1)), onNext: () => setH((i) => Math.min(course.holes.length - 1, i + 1)), canPrev: h > 0, canNext: h < course.holes.length - 1 }}
              players={capture ? undefined : glPlayers}
              selectableScoreTarget={!capture && canEdit}
              cupLayout={!capture}
              gps={!capture ? gpsCtl : undefined}
              track={!capture ? statTrack : undefined}
              bag={!capture ? myBag : undefined}
              clubRecOn={clubRecEligible({ clubRecOn, bagSize: myBag.length, restricted: false })}
              distLabel={!capture ? geo.modeLabel : undefined} distReliable={!capture ? geo.reliable : undefined}
              onAdjust={!capture && canEdit ? ((id, d) => adjust(id, d)) : undefined}
              onScorePar={!capture && canEdit ? ((id) => setScore(id, hole.par)) : undefined} />
          </Suspense>
          {gpsErr && gpsErr !== "locating" && <div className="loc-err">{gpsErr}</div>}
          {!capture && gps && (
            <div className="shots">
              <button className="shots-toggle" onClick={() => shotTrack.setOpen((o) => !o)}>
                <Target size={15} /> {shotTrack.open ? "Hide shot tracking" : "Track my shots"}{shotTrack.countFor(hole.num) > 0 ? ` · ${shotTrack.countFor(hole.num)}` : ""}
              </button>
              {shotTrack.open && (
                <div className="shots-body">
                  <ShotTracker clubs={shotClubs} selected={selShot} onSelect={setSelShot} shots={shotTrack.shots[hole.num] || []} onMark={() => { const r = shotTrack.mark(hole.num, selShot, gps, (hm as any)?.tee || null); setShotMsg(r.ok ? "" : r.reason); }} onUndo={() => { const r = shotTrack.undo(hole.num); setShotMsg(r.ok ? "" : r.reason); }} note={shotMsg} />
                  <div className="hm-note">Your shots are personal to you — they don't change the match score.</div>
                </div>
              )}
            </div>
          )}
          {!capture && !canEdit && <p className="hint" style={{ marginTop: 8 }}>Watching live. Only this match's players and the commissioner can score.</p>}
        </div>
      ) : (
        <>
          <div className="mv-holebar">
            <button className="backbtn" disabled={h === 0} onClick={() => setH((i) => Math.max(0, i - 1))}><ChevronLeft size={20} /></button>
            <div className="mv-holemid"><b>Hole {hole.num}</b><span>Par {hole.par} · SI {hole.si}{holeRes && holeRes !== "halve" ? ` · ${state.teams[holeRes].name.split(" ")[0]} won` : holeRes === "halve" ? " · halved" : ""}</span></div>
            <button className="backbtn" disabled={h === course.holes.length - 1} onClick={() => setH((i) => Math.min(course.holes.length - 1, i + 1))}><ChevronRight size={20} /></button>
          </div>

          <div className="panel cup-panel">
            <div className="mv-teamlbl" style={{ color: state.teams.A.color }}>{state.teams.A.name}</div>
            {teamBall ? stepper("A", teamNames(mt.sideA, rosterById) + " (team ball)") : mt.sideA.map((id: string) => stepper(id, rosterById[id]?.name || "—"))}
            <div className="mv-teamlbl" style={{ color: state.teams.B.color, marginTop: 10 }}>{state.teams.B.name}</div>
            {teamBall ? stepper("B", teamNames(mt.sideB, rosterById) + " (team ball)") : mt.sideB.map((id: string) => stepper(id, rosterById[id]?.name || "—"))}
            {holeMap && !holeMap.available && lat == null && <p className="hint" style={{ marginTop: 10 }}>No satellite view for this one yet — scoring still works.</p>}
            <p className="hint" style={{ marginTop: 12 }}>{canEdit ? "Anyone in this match can enter scores — your group keeps each other honest." : "Watching live. Only this match's players and the commissioner can score."}</p>
          </div>
        </>
      )}

      {showStatRow && (() => {
        const sc = mt.stats?.[statSubj]?.[h] || {};
        const fir = sc.fir ?? null; const putts = sc.putts ?? null; const isPar3 = hole.par <= 3;
        return (
          <div className="mv-stat">
            {canPickSubject ? (
              <div className="mvst-head">Stats for <select className="cup-sel" value={statSubject} onChange={(e) => setStatSubject(e.target.value)}>{matchPlayers.map((id: string) => <option key={id} value={id}>{rosterById[id]?.name || "—"}</option>)}</select> · Hole {hole.num}</div>
            ) : <div className="mvst-head">Your stats · Hole {hole.num}</div>}
            <div className="mvst-row">
              <div className="mvst-cell">
                <span className="mvst-lbl">Fairway</span>
                {isPar3 ? <span className="mvst-na">n/a</span> : (
                  <div className="mvst-fir">
                    <button className={fir === true ? "hit" : ""} onClick={() => sendStat(statSubj, "fir", fir === true ? null : true)} aria-label="fairway hit"><Check size={14} strokeWidth={3} /></button>
                    <button className={fir === false ? "miss" : ""} onClick={() => sendStat(statSubj, "fir", fir === false ? null : false)} aria-label="fairway miss"><X size={14} strokeWidth={3} /></button>
                  </div>
                )}
              </div>
              <div className="mvst-cell">
                <span className="mvst-lbl">Putts</span>
                <div className="mvst-putts">
                  <button onClick={() => { if (putts == null) return; const nn = putts - 1; sendStat(statSubj, "putts", nn < 0 ? null : nn); }} aria-label="putts minus"><Minus size={14} /></button>
                  <span className="mvst-num">{putts ?? "–"}</span>
                  <button onClick={() => sendStat(statSubj, "putts", Math.min(10, (putts ?? 0) + 1))} aria-label="putts plus"><Plus size={14} /></button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {statFormat && !state.statsOn && canEdit && (
        <p className="hint mv-statoff">Putts &amp; fairways aren't tracked for this Cup{isAdmin ? " — turn them on in setup." : "."}</p>
      )}
      </>)}
    </div></div>
  );
}
