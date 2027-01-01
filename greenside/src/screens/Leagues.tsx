import { useEffect, useMemo, useRef, useState } from "react";
import { useRefresh } from "../lib/refresh"; // [P15-REFRESH]
import TestClubOnly from "../components/TestClubOnly"; // GAP-4a
import { Sheet as M9Sheet } from "../components/ui/Sheet"; // MODAL9
import GsLoading from "../components/GsLoading"; // LOAD9
import { ChevronLeft, ChevronRight, Trophy, Plus, LogIn, Calendar, Users, Settings2, MapPin, UserPlus, Trash2, X, RefreshCw, Share2, Lock, MoreHorizontal, Link2, Check, Swords, ShieldCheck } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import QrShare from "../components/qr/QrShare"; // Workstream G
import { InvitePanel, InviteActions } from "../components/invite/InvitePanel"; // P13-H
import { getAccount, syncDown, signInThenReturn } from "../lib/account";
import { AccountRequired } from "../components/AccountRequired";
import { useHandicap } from "../lib/handicap";
import { fmtIndex } from "../lib/golf";
import { useMediaQuery } from "../lib/useScrollLock";
import {
  leagueHeaders, rememberLeague, attachLeague, leagueTestOnly, syncAccountLeagues, getLeagues, saveLeagues, createLeague, joinLeagueByCode, joinLeague, forgetLeague, leagueState, leagueAdmin, localDateOf, claimInfo, joinByClaim, inviteUrl, linkAccount, confirmCard, adminFileRound, fetchReadiness, refusalMessage, submitMessage, type MyLeague, type FileOverride,
} from "../lib/leagues";
import { backToCourseMgmt } from "../lib/facilityComp"; // COURSE-COMP
import { cmOrgOf, eventHash } from "../lib/navRoutes"; import { CmStrip, CmReopen } from "../components/facility/CmContext"; // P13-NAV
import { mgmtGrant, staffRec, leaveMgmt, syncMgmt, dropStaffGrant } from "../lib/compContext"; // CTX9
import { migrateStaffLeagues, migrateLegacyClubLeagues } from "../lib/leagues"; // CTX9
import { useAccountKey } from "../lib/cupSeatBinding"; // CTX9: re-resolve on an account switch (this or another tab)
import { SCORING_FORMATS, hcpBasisOf, flightBasisOf, eventRulesOf, everFinal, type Season, type LeagueEvent, type EventResult, type PendingResult } from "../lib/leagueCore";
import { DEFAULT_MATCH_POINTS, defaultAllowance, type Pairing } from "../lib/leagueMatch";
import Scorecard from "../components/Scorecard";
import LeagueReadiness from "../components/LeagueReadiness"; // LGCID
import { LeagueJoinCard, LeagueJoinRule, LeagueWaiting } from "../components/league/LeagueJoin"; // P18 M6
import AddGolfers, { nameKey, type PickedGolfer } from "../components/AddGolfers";
import CommishPanel from "../components/CommishPanel"; // [COMMISH]
import { leagueCommish, leagueCommishUrl } from "../lib/commish"; // [COMMISH]
import LeagueOverview from "../components/league/dash/LeagueOverview"; // LGDASH9
import WeekCard from "../components/league/dash/WeekCard"; // LGDASH9
import { cachedSeats, openRound } from "../lib/leagueStart"; // LGDASH9
import SeasonSetup from "../components/league/SeasonSetup"; // LGSCHED9
import EventEditor from "../components/league/EventEditor"; // LGSCHED9
import { EventPlayLine, TimingTag, eventWhen, eventBadges } from "../components/league/EventMeta"; // LGSCHED9
import { askConfirm, askText, askNotice } from "../components/ui/ask9"; import DeleteComp from "../components/ui/DeleteComp"; import { forgetDeleted } from "../lib/compDelete"; import { isArchived } from "../lib/archive"; import ArchivedFold from "../components/ui/ArchivedFold"; // P15-E

// P4 leagues — one screen for the whole league journey: list/create/join, then a league home with season
// standings, the weekly schedule (event leaderboards per flight + each member's read-only card), and the roster.
// Members view; the league admin (the device holding the admin secret) edits through sheets. All numbers come
// from the server's authoritative computation (state.computed) — nothing is re-ranked on the device.

function myName(): string {
  const a = getAccount(); if (a?.name) return a.name;
  try { const self = localStorage.getItem("gs:selfName"); if (self) return self; } catch { /* */ } // a guest's own name (Home remembers it)
  return "Me";
}
const fmtDay = (d: string, long = false) => { const t = new Date(d + "T12:00:00"); return t.toLocaleDateString("en-US", long ? { weekday: "long", month: "long", day: "numeric" } : { weekday: "short", month: "short", day: "numeric" }); };
const fmtRange = (a: string, b: string) => `${new Date(a + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${new Date(b + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
const fmtPts = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ""));
const fmtHcp = (h: number | null | undefined) => (h == null ? "–" : fmtIndex(h));
const fmtLabel = (f: string) => SCORING_FORMATS.find((x) => x.id === f)?.label || f;
const flightName = (f: string) => (f ? `Flight ${f}` : "");
// H: a handicap that isn't a league-entered index is always labelled.
const hcpTag = (r?: { hcpStatus?: string } | null) => (r?.hcpStatus === "estimated" ? " · Est." : r?.hcpStatus === "provisional" ? " · Prov." : "");
const hcpNote = (r: EventResult) => r.hcpStatus === "provisional" ? " — provisional: no league index, the round card's handicap was used" : r.hcpStatus === "estimated" ? " — estimated index (not entered by the league)" : "";
const PENDING_WHY: Record<string, string> = { teammate: "Filed by a playing partner", substitute: "Substitute's card", name_differs: "Scorecard name differs from the roster", suggested: "Matched by name only", unverified: "Not verified on this round — the league admin confirms", offdate: "Played off the scheduled date — the commissioner approves", assisted: "Club suggestions were available in this round, and the league doesn't allow them. The commissioner decides" }; // LGSCHED9 offdate
const joinError = (e: string, name: string) => e === "claim_required" ? `${name} is already on this league's roster. Ask the league admin for your invite link to take that spot.`
  : e === "name_taken" ? `Someone named ${name} already joined this league. Ask the league admin for an invite link.`
  : e === "claim_invalid" ? "That invite link has expired or was already used. Ask the league admin for a new one."
  : e === "removed" ? "You were removed from this league. Ask the league admin to restore you."
  : e === "deleted" ? "This league was deleted."
  : e === "archived" ? "This league has finished and takes no new golfers."
  : e === "staff-context" ? "Course Management runs this league but doesn't play in it. Join from your own Leagues page."
  : e === "account_in_use" ? "Your account is already linked to another spot in this league." : e === "closed" ? "This league is not taking new golfers." : e === "asked" ? "You asked to join. The league will answer." : e === "waiting" ? "You are on the league's waiting list." : "Couldn't join. Try again.";
function seasonSummary(s: Season): string {
  const parts = [fmtLabel(s.format), fmtRange(s.start, s.end)];
  if (s.format === "match") parts.push(`${fmtPts(s.matchPoints?.hole ?? DEFAULT_MATCH_POINTS.hole)} per hole + ${fmtPts(s.matchPoints?.match ?? DEFAULT_MATCH_POINTS.match)} per match`);
  if (s.format === "match" && s.matchFormat === "fourball") parts.push("Better ball");
  if (s.format === "match" && (s.matchAllowance ?? defaultAllowance(s.matchFormat)) !== 100) parts.push(`${s.matchAllowance ?? defaultAllowance(s.matchFormat)}% allowance`);
  if (s.flightMode !== "none") parts.push(`Flights ${s.bands.map((b) => b.name).join(" / ")}`);
  if (s.dropWorst) parts.push(`Drop worst ${s.dropWorst}`);
  if (hcpBasisOf(s) === "season") parts.push("Season-start index");
  if (flightBasisOf(s) === "weekly") parts.push("Weekly flights");
  return parts.join(" · ");
}

// MODAL9 — league sheets are the shared <Sheet> (visible 44px X, Escape, Back, focus restore).
function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return <M9Sheet title={title} onClose={() => onClose()} className={`sheet lgx-sheet${wide ? " wide" : ""}`}>{children}</M9Sheet>;
}

// [COMMISH] commissioner link landing: #/leagues/commish/CODE/TOKEN — a signed-in account accepts and the league is
// added to this device's list (it may not hold a roster spot: commissioners don't have to play).
function CommishAcceptView({ code, invite, onDone, onCancel }: { code: string; invite: string; onDone: (l: MyLeague) => void; onCancel: () => void }) {
  const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const signedIn = !!getAccount();
  const accept = async () => {
    setBusy(true); setMsg("");
    const r = await leagueCommish(code, "accept", { invite });
    setBusy(false);
    if (!r.ok) { setMsg(r.message || "That didn't work — try again."); return; }
    const prev = getLeagues().find((x) => x.code === code);
    const l: MyLeague = prev || { code, name: r.league || code, memberId: "" };
    rememberLeague(l); onDone(l);
  };
  return (
    <div className="gs"><div className="frame home lgx">
      <header className="dash-head"><button className="backbtn" onClick={onCancel} aria-label="Back"><ChevronLeft size={20} /></button><h2>Leagues</h2><span /></header>
      <div className="panel"><div className="lgx-card cmx-accept" data-testid="commish-accept">
        <h3 className="lgx-h"><ShieldCheck size={18} /> Help run this league</h3>
        <p className="lgx-help">{signedIn ? "You've been invited to be a commissioner." : "You've been invited to be a commissioner. Sign in to your GS2 account to accept."}</p>
        {msg && <div className="cmx-err" role="alert">{msg}</div>}
        {signedIn ? <button className="lgx-btn primary-ish lgx-full" disabled={busy} onClick={accept}>{busy ? "Accepting…" : "Accept"}</button> : <button className="lgx-btn primary-ish lgx-full" onClick={() => signInThenReturn()}>Sign in</button>}
        <button className="lgx-link" onClick={onCancel}>Not now</button>
      </div></div>
    </div></div>
  );
}

// FACSEC8 — server answers that mean "your Course Management access to this club league must be re-established".
const FACSEC8_ERRS = new Set(["staff-reauth", "revoked", "auth-unavailable"]);
// CTX9 / P13-NAV — which league the address opens, and in which context. #/leagues/CODE?cm=<club> is Course Management:
// it carries this account's staff grant, or nothing (CmReopen asks the server for one). #/leagues/CODE is always the
// golfer's personal entry (participation / a league they organize privately), or nothing.
function resolveLeague(code: string): MyLeague | null {
  const p = getLeagues().find((l) => l.code === code) || null;
  const cm = cmOrgOf(location.hash); syncMgmt("league", code, cm);
  const g = mgmtGrant("league", code);
  if (cm && !g) return null;
  if (g) return { ...(p || { code, name: staffRec("league", code)?.name || code, memberId: "" }), adminSecret: g, _mgmt: true };
  return p;
}
const hashCode = () => { const m = location.hash.match(/^#\/leagues\/([A-Z0-9]+)/); return m ? m[1] : ""; };
export default function Leagues() {
  useState(() => { migrateStaffLeagues(); return 0; }); // CTX9: before the first read of the personal list
  const acctKey = useAccountKey(); // CTX9
  const [leagues, setLeagues] = useState<MyLeague[]>(getLeagues());
  const [sel, setSel] = useState<MyLeague | null>(() => { const c = hashCode(); return c ? resolveLeague(c) : null; });
  useEffect(() => { migrateStaffLeagues(); setLeagues(getLeagues()); const c = hashCode(); setSel(c ? resolveLeague(c) : null); migrateLegacyClubLeagues().then((n) => { if (n) setLeagues(getLeagues()); }); }, [acctKey]); // CTX9
  // WSF — #/leagues/CODE on a device that doesn't hold this league yet: re-attach the signed-in account to its own
  // roster spot / commissioner role (never creates one). Tried once per code and account.
  const [attaching, setAttaching] = useState("");
  const tried = useRef<Set<string>>(new Set());
  const [hcode, setHcode] = useState(hashCode);
  useEffect(() => { const on = () => setHcode(hashCode()); window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on); }, []);
  useEffect(() => {
    const c = hashCode(); if (!c || sel || cmOrgOf(location.hash) || !getAccount() || tried.current.has(acctKey + c)) return;
    tried.current.add(acctKey + c); setAttaching(c); let live = true;
    attachLeague(c).then((l) => { if (!live) return; setAttaching(""); if (l && hashCode() === c) { setLeagues(getLeagues()); setSel(resolveLeague(c)); } else if (!l) setJoinCode((j) => j || c.slice(0, 5)); });
    return () => { live = false; };
  }, [sel, acctKey, hcode]); // eslint-disable-line react-hooks/exhaustive-deps
  // GAP-4b — the account's league list: a new device fills "My leagues" by itself (each league re-checks the account).
  useEffect(() => { if (!getAccount()) return; let live = true; syncAccountLeagues().then((ch) => { if (live && ch) setLeagues(getLeagues()); }); return () => { live = false; }; }, [acctKey]);
  // GAP-4a — a code that belongs to a GS2 Test Golf Club league this caller may not open: say so plainly.
  const [testOnly, setTestOnly] = useState("");
  useEffect(() => { const c = hashCode(); if (!c || sel || cmOrgOf(location.hash)) { setTestOnly(""); return; } let live = true; leagueTestOnly(c).then((y) => { if (live) setTestOnly(y ? c : ""); }); return () => { live = false; }; }, [sel, acctKey, hcode]);
  // Invite link: #/leagues/claim/CODE/KEY (admin-issued; opens one roster spot on this device).
  const claimM = location.hash.match(/^#\/leagues\/claim\/([A-Za-z0-9]+)\/([A-Za-z0-9-]+)/);
  const [newName, setNewName] = useState("");
  const [joinCode, setJoinCode] = useState(""), [joinCard, setJoinCard] = useState(""); // P18 M6: the league whose own join card is shown
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const { hcp, seed } = useHandicap();
  const myIndex = hcp?.index ?? seed?.index ?? null;

  // The open league lives in the URL (#/leagues/CODE) so browser Back returns to the list.
  useEffect(() => {
    const on = () => { const c = hashCode(); setLeagues(getLeagues()); setSel(c ? resolveLeague(c) : null); }; // CTX9
    window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on);
  }, []);
  const open = (l: MyLeague) => { leaveMgmt("league", l.code); setSel(l); if (location.hash !== eventHash("league", l.code)) location.hash = eventHash("league", l.code); }; // CTX9: the personal list opens the golfer context
  const close = () => { if (backToCourseMgmt()) return; setSel(null); setLeagues(getLeagues()); location.hash = "#/leagues"; }; // P13-NAV: run from Course Management -> back there
  const doCreate = async () => { if (!newName.trim()) return; setBusy(true); setMsg(""); const l = await createLeague(newName.trim(), myName(), myIndex); setBusy(false); if (l) { setLeagues(getLeagues()); setNewName(""); open(l); } else setMsg("Couldn't create the league. Check your connection and try again."); };
  const doJoin = async () => {
    const c = joinCode.trim().toUpperCase(); if (c.length < 4) return; setBusy(true); setMsg("");
    const l = await joinLeagueByCode(c, myName(), myIndex); setBusy(false);
    if (l && "code" in l) { setLeagues(getLeagues()); setJoinCode(""); open(l); }
    else if (l && "error" in l && ["asked", "waiting", "closed"].includes(l.error)) location.hash = `#/leagues/${c}`; // P18 M6: the league's card says how it stands
    else if (l && "error" in l) setMsg(joinError(l.error, myName()));
    else if (await leagueTestOnly(c)) setMsg("That code belongs to a GS2 Test Golf Club league. It is open to the club's testers only.");
    else setMsg("No league found for that code.");
  };

  const cmM = location.hash.match(/^#\/leagues\/commish\/([A-Za-z0-9]+)\/([0-9a-f]{32})/); // [COMMISH]
  if (cmM) return <CommishAcceptView code={cmM[1].toUpperCase()} invite={cmM[2]} onDone={(l) => { setLeagues(getLeagues()); open(l); }} onCancel={() => { location.hash = "#/leagues"; }} />;
  if (claimM) return <ClaimView code={claimM[1].toUpperCase()} claim={claimM[2]} hcp={myIndex} onDone={(l) => { setLeagues(getLeagues()); open(l); }} onCancel={() => { location.hash = "#/leagues"; }} />;
  { const c = hashCode(), cm = cmOrgOf(location.hash); if (!sel && c && cm) return <CmReopen key={acctKey + c} orgId={cm} kind="league" code={c} onReady={() => setSel(resolveLeague(c))} />; } // P13-NAV
  if (!sel && testOnly && testOnly === hashCode()) return <TestClubOnly what="league" />;
  if (!sel && attaching && attaching === hashCode()) return <div className="gs"><div className="frame home lgx"><header className="dash-head"><button className="backbtn" onClick={() => { location.hash = "#/leagues"; }} aria-label="Back"><ChevronLeft size={20} /></button><h2>Leagues</h2><span /></header><div className="panel"><GsLoading label="Opening league" home /></div></div></div>;
  if (sel) return <LeagueView key={sel.code + "|" + acctKey + "|" + (sel._mgmt ? "m" : "g")} l={sel} onBack={close} onLeave={() => { if (sel._mgmt) { dropStaffGrant("league", sel.code); leaveMgmt("league", sel.code); } else forgetLeague(sel.code); close(); }} />;

  return (
    <div className="gs"><div className="frame home lgx">
      <header className="dash-head"><button className="backbtn" onClick={() => { location.hash = ""; }} aria-label="Back"><ChevronLeft size={20} /></button><h2>Leagues</h2><span /></header>
      <div className="panel">
        {leagues.length > 0 && (
          <section className="lgx-sec">
            <div className="lgx-lbl">My leagues</div>
            <div className="lg-list">
              {leagues.filter((l) => !isArchived("league", l.code)).map((l) => (
                <button className="lg-item" key={l.code} onClick={() => open(l)}>
                  <Trophy size={16} /><span className="lg-item-nm">{l.name}<em>{l.code}{l.adminSecret ? " · Admin" : ""}</em></span><ChevronRight size={16} />
                </button>
              ))}
              <ArchivedFold n={leagues.filter((l) => isArchived("league", l.code)).length}>{leagues.filter((l) => isArchived("league", l.code)).map((l) => (
                <button className="lg-item" key={l.code} onClick={() => open(l)}><Trophy size={16} /><span className="lg-item-nm">{l.name}<em>{l.code}</em></span><ChevronRight size={16} /></button>
              ))}</ArchivedFold>
            </div>
          </section>
        )}
        {!getAccount() ? (
          <AccountRequired title="Sign in to start or join a league" returnTo={hashCode() ? `#/leagues/${hashCode()}` : "#/leagues"} testId="league-account-required" />
        ) : (<>
        {hcode && !attaching && <LeagueJoinCard key={acctKey + hcode} code={hcode} name={myName()} hcp={myIndex} say={(e) => joinError(e, myName())} onState={(there) => setJoinCard(there ? hcode : "no " + hcode)} onJoined={(l) => { setLeagues(getLeagues()); setJoinCode(""); open(l); }} />}
        {hcode && !attaching && joinCard !== hcode && joinCard !== "no " + hcode && <GsLoading label="Opening league" inline />}
        {!hcode || attaching || joinCard === "no " + hcode ? <>
        <section className="lgx-sec">
          <label className="lgx-lbl" htmlFor="lgx-new">Start a league</label>
          <div className="lgx-inrow">
            <input id="lgx-new" className="lgx-in" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Thursday Night Men's" maxLength={60} />
            <button className="lgx-go" disabled={busy || !newName.trim()} onClick={doCreate} aria-label="Create league"><Plus size={18} /></button>
          </div>
        </section>
        <section className="lgx-sec">
          <label className="lgx-lbl" htmlFor="lgx-join">Join with a code</label>
          <div className="lgx-inrow">
            <input id="lgx-join" className="lgx-in code" value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="League code" maxLength={5} autoCapitalize="characters" />
            <button className="lgx-go" disabled={busy || joinCode.length < 4} onClick={doJoin} aria-label="Join league"><LogIn size={18} /></button>
          </div>
          <p className="lgx-help">You join as <b>{myName()}</b>{myIndex != null ? <> with {hcp ? "your GS2 handicap estimate" : "the index you entered"}, <b>{fmtIndex(myIndex)}</b></> : null}. Have an invite link? Open it instead.</p>
        </section>
        </> : null}
        </>)}
        {msg && <p className="err" role="alert">{msg}</p>}
      </div>
    </div></div>
  );
}

// Invite link landing: shows only the league and the roster spot the admin's invite opens, then claims it.
function ClaimView({ code, claim, hcp, onDone, onCancel }: { code: string; claim: string; hcp: number | null; onDone: (l: MyLeague) => void; onCancel: () => void }) {
  const [info, setInfo] = useState<{ ok: boolean; league?: string; name?: string; error?: string } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState("");
  useEffect(() => { claimInfo(code, claim).then(setInfo); }, [code, claim]);
  const take = async () => { setBusy(true); setMsg(""); const r = await joinByClaim(code, claim, hcp); setBusy(false); if ("code" in r) onDone(r); else setMsg(joinError(r.error, info?.name || "")); };
  return (
    <div className="gs"><div className="frame home lgx">
      <header className="dash-head"><button className="backbtn" onClick={onCancel} aria-label="Back to leagues"><ChevronLeft size={20} /></button><h2>League invite</h2><span /></header>
      <div className="panel">
        <div className="lgx-card lgx-claim">
          {info === undefined && <p className="lgx-empty">Checking your invite…</p>}
          {info === null && <p className="lgx-empty">Couldn't reach the league. Check your connection.</p>}
          {info && !info.ok && <p className="lgx-empty">{joinError(info.error || "claim_invalid", "")}</p>}
          {info?.ok && !getAccount() && <AccountRequired title={`Sign in to join ${info.league}`} body={`You're invited to take the roster spot for ${info.name}. Leagues use your GS2 account, so your scores and standings follow you to any device.`} testId="league-claim-account-required" />}
          {info?.ok && getAccount() && (
            <>
              <Trophy size={22} aria-hidden="true" />
              <h3 className="lgx-claim-h">{info.league}</h3>
              <p className="lgx-help">You're invited to take the roster spot for <b>{info.name}</b>. This link works once, on this device.</p>
              <button className="lgx-btn primary-ish" disabled={busy} onClick={take}><Check size={15} /> Join as {info.name}</button>
              {getAccount() && <p className="lgx-help">Your GS2 account will be linked to this spot.</p>}
            </>
          )}
          {msg && <p className="err" role="alert">{msg}</p>}
        </div>
      </div>
    </div></div>
  );
}

type Tab = "overview" | "standings" | "schedule" | "roster"; // LGDASH9: + overview (the landing view)

function LeagueView({ l, onBack, onLeave }: { l: MyLeague; onBack: () => void; onLeave: () => void }) {
  const [data, setData] = useState<any>(null);
  const [loadErr, setLoadErr] = useState<string>(""); // FACSEC8: + "staff:<reason>"
  const [tab, setTab] = useState<Tab>("overview"); // LGDASH9
  const [seasonId, setSeasonId] = useState<string>("");
  const [eventId, setEventId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | { kind: "season"; season?: Season; template?: Season } | { kind: "event"; ev?: LeagueEvent } | { kind: "subs"; ev: LeagueEvent } | { kind: "member"; id: string } | { kind: "add" } | { kind: "share" } | { kind: "pairings"; ev: LeagueEvent } | { kind: "file"; ev: LeagueEvent }>(null);
  const [copied, setCopied] = useState(false);
  const wide = useMediaQuery("(min-width: 900px)");
  const [me, setMe] = useState(l);
  const [staffMsg, setStaffMsg] = useState(""); // FACSEC8

  const load = async (cred = me) => {
    const d = await leagueState(cred);
    if (d === null) { setLoadErr("offline"); return; }
    if (!d.ok && FACSEC8_ERRS.has(d.error)) { setLoadErr("staff:" + d.error); setStaffMsg(d.message || ""); return; } // FACSEC8
    if (!d.ok && d.error === "sandbox-auth") { setLoadErr("testonly"); return; } // GAP-4a
    if (!d.ok && d.error === "account_mismatch") { setLoadErr("account"); return; } // P10-D
    if (!d.ok && d.error === "deleted") { setData(null); setLoadErr("deleted"); forgetDeleted({ kind: "league", code: l.code }); return; } // P15-E
    if (!d.ok) { setLoadErr("denied"); return; }
    setLoadErr(""); setData(d);
    // A: associate this device's signed-in account with the spot it holds (once; server-verified).
    if (d.me && !d.meAccount && !l._mgmt && getAccount()) linkAccount(cred).catch(() => {});
    // E: leagues created before time zones existed get the admin device's zone (dates are checked in it).
    if (d.role === "admin" && !d.league?.tz) { try { const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; if (tz) leagueAdmin(cred, "league.settings", { tz }).then((r) => { if (r?.ok) setData(r); }); } catch { /* */ } }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [l.code]);
  useRefresh(async () => { const d = await leagueState(me); if (d === null) return false; if (d.ok) { setLoadErr(""); setData(d); } else await load(); return !!d.ok; });
  useEffect(() => {
    if (!data) return;
    const ss: Season[] = data.seasons || [];
    if (!ss.find((s) => s.id === seasonId)) {
      const today = localDateOf(Date.now());
      const cur = ss.find((s) => s.start <= today && today <= s.end) || [...ss].sort((a, b) => b.start.localeCompare(a.start))[0];
      setSeasonId(cur?.id || "");
    }
  }, [data, seasonId]);

  const admin = data?.role === "admin";
  const act = async (op: string, body: Record<string, any>): Promise<string> => {
    const r = await leagueAdmin(me, op, body);
    if (r && r.ok) { setData(r); return ""; }
    if (r?.code === "stale") load(); // G: someone else changed this week — show the current state
    if (r && FACSEC8_ERRS.has(r.error)) { if (r.error !== "auth-unavailable") load(); return r.message || "Reopen this league from Course Management."; } // FACSEC8
    return r?.error === "forbidden" ? "Only the league admin can change this." : (r?.error || "Something went wrong");
  };
  const actFull = async (op: string, body: Record<string, any>): Promise<any> => { const r = await leagueAdmin(me, op, body); if (r?.ok) setData(r); return r; };
  const relink = async () => {
    const j = await joinLeague(l.code, myName());
    if (!j.ok) { setLoadErr("denied"); void askNotice(j.error === "name_taken" || j.error === "claim_required" ? `${myName()} is already on this league's roster. Ask the league admin for your invite link.` : joinError(j.error, myName())); return; }
    const next = { ...me, memberId: j.memberId, memberToken: j.memberToken };
    rememberLeague(next); setMe(next); load(next); // CTX9: remember() keeps participation only (a grant is never written to the personal list)
  };
  const copyCode = () => { navigator.clipboard?.writeText(l.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); }).catch(() => {}); };

  const season: Season | undefined = data?.seasons?.find((s: Season) => s.id === seasonId);
  const comp = season ? data.computed[season.id] : null;
  const events: LeagueEvent[] = useMemo(() => (data?.events || []).filter((e: LeagueEvent) => e.seasonId === seasonId), [data, seasonId]);
  const ev = eventId ? events.find((e) => e.id === eventId) || null : null;

  const head = (
    <header className="dash-head">
      <button className="backbtn" onClick={() => (ev ? setEventId(null) : onBack())} aria-label={ev ? "Back to season" : "Back to leagues"}><ChevronLeft size={20} /></button>
      <h2>{data?.league?.name || l.name}</h2>
      <button className="lgx-iconbtn" onClick={() => setSheet({ kind: "share" })} aria-label="Share league code"><Share2 size={18} /></button>
    </header>
  );

  if (!data) {
    return (
      <div className="gs"><div className="frame home lgx">{head}
        <div className="panel">
          {loadErr === "" && <GsLoading label="Opening league" home onRetry={() => load()} />}{/* LOAD9 */}
          {loadErr === "testonly" && <TestClubOnly what="league" bare />}
          {loadErr === "offline" && <div className="lgx-card"><p className="lgx-empty">Couldn't reach the league. Check your connection.</p>
            {cachedSeats(me).slice(0, 1).map((c) => <button key={c.roundCode} className="lg9-cta" onClick={() => openRound(c.roundCode)} data-testid="lg9-offline-resume">Resume My Round</button>)/* LGDASH9: the round works offline */}
            <button className="lgx-btn" onClick={() => load()}><RefreshCw size={15} /> Try again</button></div>}
          {loadErr.startsWith("staff:") && ( /* FACSEC8 — a club league's staff access needs re-checking: say so, offer the way back */
            <div className="lgx-card" role="alert">
              <p className="lgx-empty">{staffMsg || "Reopen this league from Course Management."}</p>
              {loadErr === "staff:auth-unavailable"
                ? <button className="lgx-btn" onClick={() => load()}><RefreshCw size={15} /> Try again</button>
                : <button className="lgx-btn primary-ish" onClick={() => { if (!backToCourseMgmt()) location.hash = "#/org/leagues"; }}>Open Course Management</button>}
              <button className="lgx-link" onClick={onLeave}>{l._mgmt ? "Close" : "Remove this league from my list"}</button>
            </div>
          )}
          {loadErr === "deleted" && <div className="lgx-card" role="status"><p className="lgx-empty">This league was deleted.</p><button className="lgx-btn" onClick={onBack}>{l._mgmt ? "Back to Course Management" : "Back to leagues"}</button></div>}
          {loadErr === "account" && <AccountRequired title="This spot belongs to another GS2 account" body={`Your spot in ${l.name} is linked to a different GS2 account than the one on this device. Sign in to that account to open it.`} testId="league-account-mismatch" action="Switch account" />}
          {loadErr === "denied" && (
            <div className="lgx-card">
              <p className="lgx-empty">This device isn't linked to your membership in <b>{l.name}</b> yet.</p>
              <button className="lgx-btn primary-ish" onClick={relink}>Link as {myName()}</button>
              <button className="lgx-link" onClick={onLeave}>Remove this league from my list</button>
            </div>
          )}
        </div>
      </div></div>
    );
  }

  // P15-E — Course Management runs the league; it never plays in it. A manager's own roster spot, if they have one, is
  // used from My leagues only.
  const mine = l._mgmt ? { ...data, me: null, myStarts: {}, managing: true } : data;
  const delLeague = admin ? <DeleteComp final={data.events.some(everFinal)} name={data.league.name} onDeleted={onBack} comp={l._mgmt ? { kind: "league", code: l.code, orgId: cmOrgOf(location.hash) || staffRec("league", l.code)?.orgId } : { kind: "league", code: l.code, token: me.adminSecret }} /> : null;
  const seasons: Season[] = data.seasons || [];
  const allMembers: any[] = data.members || [];
  const members: any[] = allMembers.filter((m) => !m.removedAt);
  const formers: any[] = allMembers.filter((m) => m.removedAt && !m.former);
  const nameOf = (id: string) => allMembers.find((m) => m.id === id)?.name || "Former member";
  // C: cards filed for ME by a playing partner, waiting for my confirmation.
  const myPending = mine.me ? events.filter((e) => e.pending?.[mine.me] && !e.pending[mine.me].isSub && !["offdate", "assisted", "unverified", "name_differs"].includes(e.pending[mine.me].reason)) : []; // only cards the golfer can confirm; the rest wait for the commissioner

  const seasonBar = seasons.length > 0 && season ? (
    <div className="lgx-season">
      {seasons.length > 1 && (
        <div className="lgx-chips" role="tablist" aria-label="Season">
          {seasons.map((s) => <button key={s.id} role="tab" aria-selected={s.id === seasonId} className={`lgx-chip${s.id === seasonId ? " on" : ""}`} onClick={() => { setSeasonId(s.id); setEventId(null); }}>{s.name}</button>)}
        </div>
      )}
      <div className="lgx-season-row">
        <div>
          <div className="lgx-season-nm">{season.name}</div>
          <div className="lgx-season-meta">{seasonSummary(season)}</div>
        </div>
        {admin && <button className="lgx-iconbtn" onClick={() => setSheet({ kind: "season", season })} aria-label="Edit season"><Settings2 size={18} /></button>}
      </div>
    </div>
  ) : null;

  const noSeason = (
    <div className="lgx-card">
      <p className="lgx-empty">{admin ? "No season yet." : "The league admin hasn't set up a season yet."}</p>
      {admin && <button className="lgx-btn primary-ish" onClick={() => setSheet({ kind: "season" })}><Plus size={15} /> Set up season</button>}
      {delLeague}
    </div>
  );

  const confirmMine = async (e: LeagueEvent, accept: boolean) => {
    const p = data.me ? e.pending?.[data.me] : null;
    const r = await confirmCard(me, e.id, accept, e.rev ?? 0, p ? { roundCode: p.roundCode, playerId: p.playerId } : undefined);
    if (!r.ok) void askNotice(r.message || "Couldn't update your card. Try again.");
    load();
  };
  const pendingBanner = myPending.length > 0 ? (
    <div className="lgx-pendbar" role="status">
      <span>{myPending.length === 1 ? "A playing partner filed your card" : `${myPending.length} cards were filed for you`} — confirm it's yours.</span>
      <button className="lgx-btn sm" onClick={() => setEventId(myPending[0].id)}>Review</button>
    </div>
  ) : null;
  const standingsCol = season && comp ? <StandingsPanel season={season} comp={comp} events={events} meId={mine.me} /> : null;
  const scheduleCol = season ? <SchedulePanel season={season} events={events} comp={comp} admin={admin} onOpen={(id) => setEventId(id)} onAdd={() => setSheet({ kind: "event" })} /> : null;
  // [COMMISH] who runs the league (everyone sees it; commissioners manage it) + roster badges.
  const cmList: any[] = data.commissioners || [];
  const cmIds = new Set(cmList.map((c) => c.memberId).filter(Boolean));
  const commishCol = (
    <div className="lgx-card cmx-card">
      <h3 className="lgx-h"><ShieldCheck size={16} /> Commissioners</h3>
      <CommishPanel kind="league" eventName={data.league.name} list={cmList} meIs={(c) => !!c.you}
        canManage={admin} signedIn={!!getAccount()} legacy={data.commishMode === "legacy"} club={data.commishMode === "club"}
        candidates={admin ? members.filter((m: any) => m.account && !cmIds.has(m.id)).map((m: any) => ({ id: m.id, name: m.name })) : []}
        guestCount={members.filter((m: any) => !m.account).length} audit={admin ? (data.roleAudit || []).filter((e: any) => e.op !== "commish.invite") : undefined}
        run={async (action, body) => { const r = await leagueCommish(l.code, action, body, leagueHeaders(me)); if (r.ok) await load(); return r; }} linkFor={(t) => leagueCommishUrl(l.code, t)} />
    </div>
  );
  // [CLEAN8] "Remove from my leagues" moved here, into the league's membership settings, from under every tab.
  const leaveNote = admin ? (data.commishMode === "accounts" ? "You stay a commissioner on your GS2 account." : "This device holds the league's admin key — removing it here loses admin access on this device.") : "Your results stay in the league. You can rejoin with the league code.";
  const membershipCol = l._mgmt ? null : <LeagueMembership name={data.league.name} note={leaveNote} warn={admin && data.commishMode !== "accounts" && data.commishMode !== "club"} onLeave={onLeave} />;
  // LGDASH9 — the landing view: this week + the one next action, my season, nearby standings, results, what's next.
  const overviewCol = season && comp ? <LeagueOverview l={me} data={mine} season={season} comp={comp} events={events} wide={wide}
    onOpenWeek={(id) => setEventId(id)} onTab={(t) => setTab(t === "schedule" && wide ? "standings" : t)} onReload={() => load()} onJoin={l._mgmt ? undefined : relink}
    admin={admin ? { addEvent: () => setSheet({ kind: "event" }), editEvent: (e) => setSheet({ kind: "event", ev: e }), season: () => setSheet({ kind: "season", season }), invite: () => setSheet({ kind: "share" }), file: (e) => setSheet({ kind: "file", ev: e }) } : null} /> : null;
  const rosterCol = <>{admin && data.join && <LeagueWaiting join={data.join} members={members.length} act={act} />}<RosterPanel members={members} formers={formers} season={season} comp={comp} admin={admin} meId={mine.me} cmIds={cmIds} onEdit={(id) => setSheet({ kind: "member", id })} onAdd={() => setSheet({ kind: "add" })}
    onRestore={async (id) => { const e = await act("member.restore", { memberId: id }); if (e) void askNotice(e); }} />{commishCol}{membershipCol}{delLeague}</>;

  return (
    <div className="gs"><div className="frame home lgx">{head}
      <div className="panel lgx-panel">
        {ev && season ? (
          <EventPanel ev={ev} season={season} comp={comp} admin={admin} meId={mine.me} nameOf={nameOf}
            head={<WeekCard compact l={me} ev={ev} season={season} data={mine} board={(comp?.boards?.[ev.id] || []).flatMap((b: any) => b.rows)} onReload={() => load()} onJoin={l._mgmt ? undefined : relink} onEditWeek={admin ? () => setSheet({ kind: "event", ev }) : undefined} />}
            onEdit={() => setSheet({ kind: "event", ev })} onSubs={() => setSheet({ kind: "subs", ev })} onPairings={() => setSheet({ kind: "pairings", ev })} onFile={() => setSheet({ kind: "file", ev })}
            onDelete={async () => { const cards = Object.keys(ev.results || {}).length + Object.keys(ev.pending || {}).length; if (!(await askConfirm(`${cards ? `Its ${cards} card${cards === 1 ? " is" : "s are"} deleted too and the season standings change.` : "It has no cards."} Golfers' own rounds are kept.`, { danger: true, title: `Delete ${ev.name || `the ${fmtDay(ev.date)} event`}?`, confirmLabel: "Delete" }))) return; const e = await act("event.delete", { eventId: ev.id, ifRev: ev.rev ?? 0 }); if (e) void askNotice(e); else setEventId(null); }}
            onRemoveResult={async (mid) => { const reason = ((await askText("Give the reason (kept in the week's history).", { required: true, danger: true, title: `Remove ${nameOf(mid)}'s result?`, confirmLabel: "Remove result" })) || "").trim(); if (!reason) return; const e = await act("result.remove", { eventId: ev.id, memberId: mid, ifRev: ev.rev ?? 0, reason }); if (e) void askNotice(e); }}
            onRelock={async () => { const msg = "Re-lock this week from the current roster? Every member's index and flight for this week will be replaced with today's roster values and the week re-scored."; let reason = ""; if (Object.keys(ev.results || {}).length + Object.keys(ev.pending || {}).length) { reason = ((await askText(msg + " Give the reason (kept in the week's history).", { required: true, title: "Re-lock this week?", confirmLabel: "Re-lock" })) || "").trim(); if (!reason) return; } else if (!(await askConfirm(msg, { title: "Re-lock this week?", confirmLabel: "Re-lock" }))) return; const e = await act("event.relock", { eventId: ev.id, ifRev: ev.rev ?? 0, reason }); if (e) void askNotice(e); }}
            onFinalize={async (fin) => {
              if (fin) { if (!(await askConfirm("Results, handicaps, flights and scoring rules are frozen. Changes after this need the week reopened.", { title: "Finalize this week?", confirmLabel: "Finalize week" }))) return; const e = await act("event.finalize", { eventId: ev.id, ifRev: ev.rev ?? 0 }); if (e) void askNotice(e); return; }
              const reason = ((await askText("Why are you reopening this week? (kept in the week's history)", { required: true, title: "Reopen this week?", confirmLabel: "Reopen week" })) || "").trim(); if (!reason) return;
              const e = await act("event.reopen", { eventId: ev.id, reason, ifRev: ev.rev ?? 0 }); if (e) void askNotice(e);
            }}
            onPending={async (mid, accept) => { const e = await act(accept ? "result.confirm" : "result.reject", mid === "*" ? { eventId: ev.id, all: true, ifRev: ev.rev ?? 0 } : { eventId: ev.id, memberId: mid, ifRev: ev.rev ?? 0 }); if (e) void askNotice(e); }}
            onMine={(accept) => confirmMine(ev, accept)}
            onAutoPair={async () => { const e = await act("pairings.auto", { eventId: ev.id, ifRev: ev.rev ?? 0 }); if (e) void askNotice(e); }} />
        ) : (
          <>
            {seasonBar}
            {pendingBanner}
            {l._mgmt && ( /* CTX9 — say which context this is */
              <CmStrip>
                {data.me && <span className="ctx9-note">You also play: it's in My leagues</span>}
              </CmStrip>
            )}
            <div className="seg lgx-tabs" role="tablist">
              {(wide ? [["overview", "Overview"], ["standings", "Season"], ["roster", "Roster"]] : [["overview", "Overview"], ["standings", "Standings"], ["schedule", "Schedule"], ["roster", "Roster"]]).map(([k, lab]) => ( /* LGDASH9: + Overview */
                <button key={k} role="tab" aria-selected={tab === k || (wide && k === "standings" && tab === "schedule")} className={`seg-btn${tab === k || (wide && k === "standings" && tab === "schedule") ? " on" : ""}`} onClick={() => setTab(k as Tab)}>{lab}</button>
              ))}
            </div>
            {tab === "roster" ? rosterCol : !season ? noSeason : tab === "overview" ? overviewCol : wide ? (
              <div className="lgx-cols">{standingsCol}{scheduleCol}</div>
            ) : tab === "schedule" ? scheduleCol : standingsCol}
            {admin && seasons.length > 0 && tab !== "roster" && tab !== "overview" && <button className="lgx-link" onClick={() => setSheet({ kind: "season" })}><Plus size={14} /> New season</button>}
          </>
        )}
      </div>

      {sheet?.kind === "share" && (
        <Sheet title="Invite golfers" onClose={() => setSheet(null)}>
          <p className="lgx-help">For new golfers. A golfer already on the roster gets their own invite from the Roster.</p>
          {admin && data.join && <LeagueJoinRule key={`${data.join.how}${data.join.cap}`} join={data.join} act={act} />}
          {data.join?.how !== "closed" && <>
          <div className="lgx-code" aria-label={`League code ${l.code}`}>{l.code}</div>
          <button className="ag-cancel lgx-full" onClick={copyCode}>{copied ? "Copied" : "Copy code"}</button>
          <InvitePanel to={`#/leagues/${l.code}`} code={false} title={`Join ${l.name}`} text={`You're invited to join ${l.name} on GS2.`} />{/* P13-H */}
          </>}
        </Sheet>
      )}
      {/* LGSCHED9: progressive season setup + schedule; event editor with windows, per-event rules, exceptions */}
      {sheet?.kind === "season" && <SeasonSetup wholeLeague={delLeague} key={(sheet.season?.id || "new") + (sheet.template?.id || "")} season={sheet.season} template={sheet.template} seasons={seasons} events={data.events || []} today={data.league?.today || localDateOf(Date.now())} hasLocked={!!sheet.season && (data.events || []).some((e: LeagueEvent) => e.seasonId === sheet.season!.id && e.lock)} onClose={() => setSheet(null)} actFull={actFull} onSaved={(id) => { setSheet(null); if (id) setSeasonId(id); }} onDuplicate={(s) => setSheet({ kind: "season", template: s })} />}
      {sheet?.kind === "event" && season && <EventEditor season={season} ev={sheet.ev ? events.find((e) => e.id === sheet.ev!.id) || sheet.ev : undefined} members={members} today={data.league?.today || localDateOf(Date.now())} eventIds={(data.events || []).map((e: LeagueEvent) => e.id)} onClose={() => setSheet(null)} actFull={actFull} />}
      {sheet?.kind === "subs" && season && <SubsSheet ev={events.find((e) => e.id === sheet.ev.id) || sheet.ev} members={members} onClose={() => setSheet(null)} act={act} nameOf={nameOf} />}
      {sheet?.kind === "member" && <MemberSheet m={members.find((x) => x.id === sheet.id)} code={l.code} season={season} curFlight={comp?.flights?.[sheet.id]} onClose={() => setSheet(null)} act={act} actFull={actFull} />}
      {sheet?.kind === "pairings" && season && <PairingsSheet ev={events.find((e) => e.id === sheet.ev.id) || sheet.ev} members={members} team={season.matchFormat === "fourball"} onClose={() => setSheet(null)} act={act} />}
      {sheet?.kind === "add" && <AddMembers members={members} onClose={() => setSheet(null)} act={act} />}
      {sheet?.kind === "file" && <FileRoundSheet l={me} events={events.filter((e) => !e.finalizedAt)} initial={sheet.ev.id} onClose={() => setSheet(null)} onFiled={() => load()} />}
    </div></div>
  );
}

// ---------------- panels ----------------
function StandingsPanel({ season, comp, events, meId }: { season: Season; comp: any; events: LeagueEvent[]; meId: string | null }) {
  const [openRow, setOpenRow] = useState<string | null>(null);
  const st = comp.standings;
  const dayOf = (id: string) => { const e = events.find((x) => x.id === id); return e ? fmtDay(e.date) : ""; };
  const ptsLine = `${season.points.join("-")}${season.participation ? `, ${fmtPts(season.participation)} for other finishes` : ""}`;
  return (
    <section className="lgx-col" aria-labelledby="lgx-st-h">
      <h3 className="lgx-h" id="lgx-st-h"><Trophy size={16} /> Season standings</h3>
      {st.scoredEvents.length === 0 && <p className="lgx-empty sm">No weeks scored yet.</p>}
      {st.flights.map((f: any) => (
        <div className="lgx-board" key={f.flight || "all"} data-flight={f.flight}>
          {f.flight && <div className="lgx-flight">{flightName(f.flight)}</div>}
          <div className="lgx-tr lgx-th st" aria-hidden="true"><span>#</span><span>Member</span><span>Pts</span><span>Wks</span></div>
          {f.rows.map((r: any) => (
            <div key={r.memberId} className="lgx-rowwrap">
              <button className={`lgx-tr st${r.memberId === meId ? " me" : ""}${r.place === 1 && st.scoredEvents.length ? " lead" : ""}`} aria-expanded={openRow === r.memberId} onClick={() => setOpenRow(openRow === r.memberId ? null : r.memberId)}>
                <span className="lgx-pos">{st.scoredEvents.length ? r.pos : "–"}</span>
                <span className="lgx-nm">{r.name}<em>{r.former ? "Former member" : `HCP ${fmtHcp(r.hcp)}`}</em></span>
                <span className="lgx-pts">{fmtPts(r.total)}</span>
                <span className="lgx-wk">{r.played}</span>
              </button>
              {openRow === r.memberId && (
                <div className="lgx-break">
                  {r.perEvent.length === 0 ? <span className="lgx-help">No scored weeks yet.</span> : r.perEvent.map((p: any) => (
                    <span key={p.eventId} className={`lgx-wkchip${p.dropped ? " dropped" : ""}`}>{dayOf(p.eventId)}: {p.played ? fmtPts(p.points) : "DNP"}{p.dropped ? " (dropped)" : ""}</span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
      {season.format === "match" ? (
        <p className="lgx-note">Match play: {fmtPts(season.matchPoints?.hole ?? DEFAULT_MATCH_POINTS.hole)} point{(season.matchPoints?.hole ?? 1) === 1 ? "" : "s"} for each hole won (halved holes split), plus {fmtPts(season.matchPoints?.match ?? DEFAULT_MATCH_POINTS.match)} for winning the match.{season.matchFormat === "fourball" ? " Two-man better ball: each side's lower net score wins the hole; strokes are given off the lowest handicap in the match" : " The higher handicap receives the difference in strokes"}{(season.matchAllowance ?? defaultAllowance(season.matchFormat)) === 100 ? "." : ` at ${season.matchAllowance ?? defaultAllowance(season.matchFormat)}% allowance.`}{season.dropWorst ? ` Each member's worst ${season.dropWorst} week${season.dropWorst === 1 ? "" : "s"} ${season.dropWorst === 1 ? "is" : "are"} dropped.` : ""} Former members keep the points they earned.</p>
      ) : <p className="lgx-note">Finish points {ptsLine}. Tied finishers share the points for the places they occupy.{season.dropWorst ? ` Each member's worst ${season.dropWorst} week${season.dropWorst === 1 ? "" : "s"} (a missed week counts 0) ${season.dropWorst === 1 ? "is" : "are"} dropped.` : ""} {season.subsCount ? "A substitute's finish earns points for the member they replace." : "Substitute rounds are shown but earn no points."}</p>}
    </section>
  );
}

function SchedulePanel({ season, events, comp, admin, onOpen, onAdd }: { season: Season; events: LeagueEvent[]; comp: any; admin: boolean; onOpen: (id: string) => void; onAdd: () => void }) {
  const today = localDateOf(Date.now());
  return (
    <section className="lgx-col" aria-labelledby="lgx-sc-h">
      <h3 className="lgx-h" id="lgx-sc-h"><Calendar size={16} /> Schedule</h3>
      {events.length === 0 && <p className="lgx-empty sm">{admin ? "No events yet. Add the first week." : "No events scheduled yet."}</p>}
      <div className="lgx-evlist">
        {events.map((e) => {
          const n = Object.keys(e.results || {}).length;
          const winner = (comp?.boards?.[e.id] || []).map((b: any) => b.rows.find((r: any) => r.place === 1)).filter(Boolean);
          const np = Object.keys(e.pending || {}).length;
          // LGSCHED9: windows ("this week"), cancelled events, special events and per-event games
          const wEnd = e.windowEnd || e.date, wStart = e.windowStart || e.date, live = wStart <= today && today <= wEnd;
          const status = e.status === "cancelled" ? "Cancelled" : e.finalizedAt ? "Final" : np ? `${np} to confirm` : n ? `${n} result${n === 1 ? "" : "s"}` : live ? (wStart === wEnd ? "Today" : "Open now") : wEnd < today ? "No results" : "Upcoming";
          const badges = eventBadges(e, season);
          return (
            <button key={e.id} className={`lgx-ev${e.status === "cancelled" ? " lgs-cancelled" : ""}`} onClick={() => onOpen(e.id)}>
              <span className="lgx-ev-date"><b>{new Date(e.date + "T12:00:00").toLocaleDateString("en-US", { day: "numeric" })}</b>{new Date(e.date + "T12:00:00").toLocaleDateString("en-US", { month: "short" })}</span>
              <span className="lgx-ev-main">
                <span className="lgx-ev-nm">{e.name || fmtDay(e.date)}{e.name && <i className="lgs-when"> · {eventWhen(e)}</i>}</span>
                {badges.length > 0 && <span className="lgs-badges">{badges.map((b) => <span key={b} className="lgs-badge">{b}</span>)}</span>}
                <span className="lgx-ev-meta">{e.course ? `${e.course.name}${e.course.teeName ? ` · ${e.course.teeName}` : ""}` : "Course to be set"} · {e.holes} holes</span>
                {winner.length > 0 && <span className="lgx-ev-win">{(comp?.boards?.[e.id] || []).length > 1 ? "Flight winners" : winner.length > 1 ? "Winners" : "Winner"}: {winner.map((w: any) => w.name).join(", ")}</span>}
              </span>
              <span className={`lgx-ev-st${n ? " has" : live ? " today" : ""}`}>{status}</span>
              <ChevronRight size={16} className="lgx-chev" />
            </button>
          );
        })}
      </div>
      {admin && <button className="lgx-btn" onClick={onAdd}><Plus size={15} /> Add event</button>}
    </section>
  );
}

function RosterPanel({ members, formers, season, comp, admin, meId, cmIds, onEdit, onAdd, onRestore }: { members: any[]; formers: any[]; season?: Season; comp: any; admin: boolean; meId: string | null; cmIds?: Set<string>; onEdit: (id: string) => void; onAdd: () => void; onRestore: (id: string) => void }) {
  const flights = comp?.flights || {};
  const showFlight = season && season.flightMode !== "none";
  const sorted = [...members].sort((a, b) => (showFlight ? String(flights[a.id]).localeCompare(String(flights[b.id])) : 0) || (a.hcp ?? 99) - (b.hcp ?? 99) || a.name.localeCompare(b.name));
  return (
    <section className="lgx-col" aria-labelledby="lgx-ro-h">
      <h3 className="lgx-h" id="lgx-ro-h"><Users size={16} /> Roster <span className="lgx-count">{members.length}</span></h3>
      {members.length > 0 && <div className="lgx-tr lgx-th ro" aria-hidden="true"><span>Member</span><span>Index</span>{showFlight ? <span>Flight</span> : <span />}</div>}
      {sorted.map((m) => {
        const Row: any = admin ? "button" : "div";
        return (
          <Row key={m.id} className={`lgx-tr ro${m.id === meId ? " me" : ""}`} {...(admin ? { onClick: () => onEdit(m.id), "aria-label": `Edit ${m.name}` } : {})}>
            <span className="lgx-nm">{cmIds?.has(m.id) ? <span className="cmx-nmrow">{m.name}<ShieldCheck size={13} className="cmx-badge" aria-label="Commissioner" /></span> : m.name}<em>{m.linked ? "On GS2" : admin && m.claimOpen ? "Invite sent" : "Not linked yet"}</em></span>
            <span className="lgx-idx">{fmtHcp(m.hcp)}<em>{m.hcpSource === "gs2" ? "GS2 est." : m.hcpSource === "league" ? "League" : ""}</em></span>
            {showFlight ? <span className="lgx-fl">{flights[m.id]}</span> : <span />}
          </Row>
        );
      })}
      {admin && <button className="lgx-btn" onClick={onAdd}><UserPlus size={15} /> Add members</button>}
      {admin && formers.length > 0 && (
        <details className="lgx-formers">
          <summary>Former members ({formers.length})</summary>
          {formers.map((m) => (
            <div className="lgx-subrow" key={m.id}><span><b>{m.name}</b><em>Results stay in the standings</em></span><button className="lgx-btn sm" onClick={() => onRestore(m.id)}>Restore</button></div>
          ))}
        </details>
      )}
      {members.length > 0 && <p className="lgx-note">Index "GS2 est." is the golfer's own GS2 estimate when they joined (marked Est. on results); "League" is set by the admin. {showFlight ? (flightBasisOf(season!) === "weekly" ? "Flights follow each member's index week to week." : "Flights are set for the season.") : ""}{season && hcpBasisOf(season) === "season" ? " Each golfer plays the season off the index they had at their first week." : ""} Past weeks keep the index and flight locked when their results were recorded.</p>}{/* [CLEAN8] the index legend explains rows; no rows, no legend */}
    </section>
  );
}

// Week history labels (the server's audit op names).
const AUDIT_LABEL: Record<string, string> = {
  "event.create": "Week created", "event.save": "Week edited", "result.record": "Card recorded", "result.correct": "Card corrected", "result.propose": "Card awaiting confirmation",
  "result.confirm": "Card confirmed", "result.reject": "Card rejected", "result.remove": "Card removed", "result.replace": "Card replaced", "result.replace.apply": "Replacement recorded",
  "eligibility.override": "Filed despite eligibility", "readiness.override": "Filed a card that wasn't ready", "readiness.unverified": "Filed while a phone hadn't checked in", "sub.set": "Substitute set", "sub.clear": "Substitute removed", "event.relock": "Re-locked from roster",
  "event.finalize": "Finalized", "event.reopen": "Reopened", "pairings.set": "Pairings set", "start.round": "Round started", "start.release": "Round released", // LGDASH9
  // LGSCHED9
  "event.cancel": "Cancelled", "event.restore": "Restored", "event.rules": "Event rules set", "rules.lock": "Rules locked", "rules.correct": "Rules corrected", "play.exception": "Other dates allowed", "play.exception.clear": "Other dates removed",
  "join.set": "Joining set", "join.accept": "Accepted", "join.decline": "Declined", "join.opened": "Place opened", // P18 M6
};

function EventPanel({ head, ev, season, comp, admin, meId, nameOf, onEdit, onSubs, onPairings, onFile, onDelete, onRemoveResult, onRelock, onFinalize, onPending, onMine, onAutoPair }: {
  head?: React.ReactNode; // LGDASH9 — the golfer's action for this week (Start / Resume My Round, card status)
  ev: LeagueEvent; season: Season; comp: any; admin: boolean; meId: string | null; nameOf: (id: string) => string;
  onEdit: () => void; onSubs: () => void; onPairings: () => void; onFile: () => void; onDelete: () => void; onRemoveResult: (memberId: string) => void;
  onRelock: () => void; onFinalize: (finalize: boolean) => void; onPending: (memberId: string, accept: boolean) => void; onMine: (accept: boolean) => void; onAutoPair: () => void;
}) {
  const [openCard, setOpenCard] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const boards = comp?.boards?.[ev.id] || [];
  const started = !!ev.lock || Object.keys(ev.results || {}).length > 0;
  const pending: [string, PendingResult][] = Object.entries(ev.pending || {});
  const fmt = eventRulesOf(ev, season).format; // LGSCHED9: the event's own (locked) game
  const isMatch = fmt === "match";
  const matches: any[] = comp?.matches?.[ev.id] || [];
  const final = !!ev.finalizedAt;
  return (
    <section className="lgx-event" aria-labelledby="lgx-ev-h">
      <div className="lgx-evhead">
        <div className="lgx-season-meta">{season.name} · {fmtLabel(fmt)}{(() => { const m = eventRulesOf(ev, season).multiplier || 1; return m > 1 ? ` · ${ev.special?.label || "Special event"} x${m}` : ""; })()}</div>
        <h3 className="lgx-evtitle" id="lgx-ev-h">{ev.name || fmtDay(ev.date, true)}</h3>
        {ev.name && ev.playMode !== "window" && <div className="lgx-ev-meta">{fmtDay(ev.date, true)}</div>}{/* LGSCHED9: a window event's dates are in the play line */}
        <div className="lgx-ev-meta"><MapPin size={13} /> {ev.course ? `${ev.course.name}${ev.course.teeName ? ` · ${ev.course.teeName} tees` : ""}` : "Course to be set"} · {ev.holes} holes</div>
        <EventPlayLine ev={ev} season={season} />{/* LGSCHED9 */}
        {(ev as any).withheld > 0 && <p className="lgs-playline">{(ev as any).withheld} card{(ev as any).withheld === 1 ? "" : "s"} played ahead. Results show when the event opens.{(ev as any).mineWithheld ? ` Yours is filed${(ev as any).mineWithheld.pending ? " and waiting for the commissioner" : ""}.` : ""}</p>}
        {ev.subs.length > 0 && <div className="lgx-subs">{ev.subs.map((s) => <span key={s.memberId} className="lgx-subchip">{s.name} subs for {nameOf(s.memberId)}</span>)}</div>}
        {head}
        {ev.lock && (
          <div className="lgx-lock" data-final={ev.finalizedAt ? "1" : "0"}><Lock size={13} /> {ev.finalizedAt ? "Final" : "Locked"} — handicaps and flights as of {new Date(ev.lock.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</div>
        )}
        {admin && (
          <div className="lgx-adminrow">
            <button className="lgx-btn sm" onClick={onEdit}>Edit event</button>
            {!final && <button className="lgx-btn sm" onClick={onFile}>File a round</button>}
            {!final && <button className="lgx-btn sm" onClick={onSubs}>Substitutes</button>}
            {!final && isMatch && <button className="lgx-btn sm" onClick={onPairings}>Pairings</button>}
            {started && <button className="lgx-btn sm" onClick={() => onFinalize(!ev.finalizedAt)}>{ev.finalizedAt ? "Reopen week" : "Finalize week"}</button>}
            <button className="lgx-btn sm more" onClick={() => setMore(!more)} aria-expanded={more} aria-label="More event actions"><MoreHorizontal size={16} /></button>
          </div>
        )}
        {admin && more && (
          <div className="lgx-more">
            {started && !ev.finalizedAt && (
              <button className="lgx-link" onClick={onRelock}><RefreshCw size={14} /> Re-lock from current roster</button>
            )}
            {started && !ev.finalizedAt && <em className="lgx-fhelp">Re-takes this week's handicaps and flights from the roster and re-scores it.</em>}
            {!final && !everFinal(ev) && <button className="lgx-link danger" onClick={onDelete} aria-label="Delete event"><Trash2 size={14} /> Delete event</button>}
            {final && <em className="lgx-fhelp">A final week can't be changed or deleted. Reopen it (with a reason) to make a correction.</em>}
            {!final && everFinal(ev) && <em className="lgx-fhelp">This week has had final results, so it can be corrected but not deleted.</em>}
            {(ev.audit?.length || 0) > 0 && (
              <details className="lgx-hist">
                <summary>Week history ({ev.audit!.length})</summary>
                <ol>{[...ev.audit!].reverse().slice(0, 60).map((a, i) => (
                  <li key={i}><time>{new Date(a.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>
                    <b>{AUDIT_LABEL[a.op] || a.op}</b>{a.memberId ? ` · ${nameOf(a.memberId)}` : ""}{a.by && a.by !== "admin" && a.by !== a.memberId ? ` · by ${nameOf(a.by)}` : a.by === "admin" ? " · admin" : ""}
                    {a.reason ? <em>Reason: {a.reason}</em> : null}{a.detail ? <small>{a.detail}</small> : null}</li>
                ))}</ol>
              </details>
            )}
          </div>
        )}
      </div>
      {pending.length > 0 && (
        <div className="lgx-pending" aria-labelledby="lgx-pend-h">
          <div className="lgx-flight" id="lgx-pend-h">Awaiting confirmation</div>
          {pending.map(([mid, p]) => {
            const mine = mid === meId && !p.isSub;
            // C: a self-filed card that had no round credential waits for the admin; "It's mine" is offered only
            // for cards filed by someone else (the server still verifies this device's round credential).
            const canClaim = mine && p.reason !== "unverified" && p.reason !== "name_differs" && p.reason !== "offdate" && p.reason !== "assisted"; // LGSCHED9: off-date cards need the commissioner
            return (
              <div className="lgx-pendrow" key={mid}>
                <span className="lgx-nm">{p.isSub ? `${p.playedBy} for ${nameOf(mid)}` : nameOf(mid)}<TimingTag timing={p.timing} playedOn={p.playedOn} /><em>{PENDING_WHY[p.reason] || "Needs confirmation"}{p.isSub || p.playedBy === nameOf(mid) ? "" : ` · card name "${p.playedBy}"`} · Gross {p.gross}, thru {p.thru}</em></span>
                {canClaim && !final && <span className="lgx-pendact"><button className="lgx-btn sm primary-ish" onClick={() => onMine(true)}>It's mine</button><button className="lgx-btn sm" onClick={() => onMine(false)}>Not mine</button></span>}
                {admin && !mine && !final && <span className="lgx-pendact"><button className="lgx-btn sm" onClick={() => onPending(mid, true)} aria-label={`Confirm ${nameOf(mid)}'s card`}>Confirm</button><button className="lgx-iconbtn" onClick={() => onPending(mid, false)} aria-label={`Reject ${nameOf(mid)}'s card`}><X size={16} /></button></span>}
              </div>
            );
          })}
          {admin && !final && pending.length > 1 && <button className="lgx-link" onClick={() => onPending("*", true)}><Check size={14} /> Confirm all</button>}
          <p className="lgx-note">These count once confirmed.</p>
        </div>
      )}
      {isMatch && (
        <div className="lgx-board lgx-matches" aria-labelledby="lgx-m-h">
          <div className="lgx-flight" id="lgx-m-h"><Swords size={13} /> Matches</div>
          {matches.length === 0 && <p className="lgx-empty sm">{admin ? "No pairings yet." : "Pairings haven't been set yet."}</p>}
          {matches.map((m: any) => {
            const o = m.outcome; const done = o.status === "final" || o.status === "forfeit";
            const sideName = (x: string, y?: string) => (y ? `${nameOf(x)} & ${nameOf(y)}` : nameOf(x));
            const nA = sideName(m.a, m.a2), nB = sideName(m.b, m.b2);
            const lead = o.winner === "A" ? nA : o.winner === "B" ? nB : o.up > 0 ? nA : o.up < 0 ? nB : null;
            return (
              <div className="lgx-match" key={m.a + m.b}>
                <span className="lgx-match-nm"><b className={o.winner === "A" ? "won" : ""}>{nA}</b> vs <b className={o.winner === "B" ? "won" : ""}>{nB}</b></span>
                <span className="lgx-match-st">{o.status === "pending" || o.status === "mismatch" ? o.text : o.winner === "H" ? "Halved" : lead ? `${lead} ${o.text}` : o.text}{done ? ` · ${fmtPts(o.pointsA)}–${fmtPts(o.pointsB)}` : ""}</span>
              </div>
            );
          })}
          {admin && !final && <button className="lgx-link" onClick={onAutoPair}><RefreshCw size={14} /> Pair automatically (by standings)</button>}
        </div>
      )}
      {boards.length === 0 ? (
        <p className="lgx-empty">{pending.length > 0 ? "No cards count yet. The ones above are waiting to be confirmed." : "No cards in yet."}</p>
      ) : boards.map((b: any) => (
        <div className="lgx-board" key={b.flight || "all"} data-flight={b.flight}>
          <div className="lgx-flight">{b.flight ? `${flightName(b.flight)} — weekly leaderboard` : "Weekly leaderboard"}</div>
          <div className="lgx-tr lgx-th wk" aria-hidden="true"><span>#</span><span>Golfer</span><span>{isMatch ? "Match" : fmt === "stableford" ? "Pts" : fmt === "gross" ? "Gross" : "Net"}</span><span>Gross</span><span>Pts</span></div>
          {b.rows.map((r: any) => {
            const res: EventResult | undefined = ev.results[r.memberId];
            return (
              <div key={r.memberId} className="lgx-rowwrap">
                <button className={`lgx-tr wk${r.memberId === meId ? " me" : ""}${r.place === 1 ? " lead" : ""}${r.counted ? "" : " nc"}`} aria-expanded={openCard === r.memberId} onClick={() => setOpenCard(openCard === r.memberId ? null : r.memberId)}>
                  <span className="lgx-pos">{r.pos}</span>
                  <span className="lgx-nm">{r.isSub ? r.playedBy : r.name}<TimingTag timing={res?.timing} playedOn={res?.playedOn} />{res?.assisted && <span className="lgs-tag" data-testid="lg-assisted">Club suggestions on</span>}<em>{r.isSub ? `Sub for ${r.name}` : r.note || `HCP ${res?.courseHcp ?? "–"}${hcpTag(res)}`}{r.isSub && r.note ? ` · ${r.note}` : ""}</em></span>
                  <span className="lgx-sc">{r.display}</span>
                  <span className="lgx-gr">{r.thru ? r.gross : "–"}</span>
                  <span className="lgx-pts">{r.counted ? fmtPts(r.points) : "–"}</span>
                </button>
                {openCard === r.memberId && res && (
                  <div className="lgx-card-wrap">
                    <Scorecard holeNums={res.holeNums} pars={res.pars} yards={res.yards} sis={res.sis} showNet
                      players={[{ key: r.memberId, name: res.playedBy, scores: res.scores, pops: res.pops, sub: `CH ${res.courseHcp}` }]}
                      caption={<>{res.courseName || ev.course?.name || "Course"}{res.teeName ? ` · ${res.teeName} tees` : ""} · Course handicap {res.courseHcp}{res.chMethod === "whs18" || res.chMethod === "whs9" ? ` (index ${fmtHcp(res.hcpIndex)}, rating ${ev.course?.rating} / slope ${ev.course?.slope})` : ""}{res.hcpStatus ? hcpNote(res) : res.provisionalHcp ? " (from the round card)" : ""}</>} />
                    {admin && !final && <button className="lgx-link danger" onClick={() => onRemoveResult(r.memberId)}><Trash2 size={14} /> Remove this result</button>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}

// ---------------- admin sheets ----------------
// LGSCHED9: SeasonSheet / Choice / EventSheet moved to components/league (SeasonSetup, EventEditor).

// Admin: file a round into a week by its round code. Same server path as every submission (authoritative round,
// eligibility, identity rules, audit): unverified cards land in "Awaiting confirmation" for the admin to confirm.
// A date or tee mismatch can be knowingly overridden (recorded in the week's history); nothing else can.
function FileRoundSheet({ l, events, initial, onClose, onFiled }: { l: MyLeague; events: LeagueEvent[]; initial: string; onClose: () => void; onFiled: () => void }) {
  const [code, setCode] = useState(""); const [eventId, setEventId] = useState(initial);
  const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  // WS-LG: the admin may knowingly file anyway for a date/tee mismatch, an unfinished card ("incomplete") or another
  // phone's unsynced report ("unsynced"). Overrides accumulate across attempts; each needs a reason (week history).
  const [canOverride, setCanOverride] = useState<FileOverride[] | null>(null);
  const [used, setUsed] = useState<FileOverride[]>([]);
  const ev = events.find((e) => e.id === eventId);
  const ovLabel = (o: FileOverride) => (o === "date" ? "played on another date" : o === "tee" ? "different tees" : o === "incomplete" ? "unfinished card" : o === "unverified" ? "a phone hasn't checked in" : "scores still on another phone");
  // LGCID — readiness preview of the round as soon as a code is entered (files nothing), refreshed after each attempt.
  const [ready, setReady] = useState<any>(null);
  useEffect(() => {
    setReady(null);
    const c = code.trim(); if (c.length < 4) return;
    let alive = true; const t = setTimeout(() => { fetchReadiness(l, c).then((r) => { if (alive) setReady(r); }); }, 350);
    return () => { alive = false; clearTimeout(t); };
  }, [code, l]);
  const file = async (add?: FileOverride[]) => {
    if (!ev) return;
    setBusy(true); setErr(""); setMsg("");
    const ovr = [...new Set([...(add ? used : []), ...(add || [])])];
    let reason = "";
    if (add?.length) { reason = ((await askText(`${add.map(ovLabel).join(", ")}. Give the reason (kept in the week's history).`, { required: true, title: "File this card anyway?", confirmLabel: "File card" })) || "").trim(); if (!reason) { setBusy(false); return; } }
    const r = await adminFileRound(l, code, ev.id, ev.rev ?? 0, ovr.length ? ovr : undefined, reason || undefined);
    setBusy(false);
    setUsed(ovr);
    if (r?.readiness) setReady(r.readiness); // LGCID
    if (r?.ok) { setMsg(submitMessage(r)); setCanOverride(r.canOverride?.length ? r.canOverride : null); if (!r.canOverride?.length) { setCode(""); setUsed([]); } onFiled(); return; }
    setErr(refusalMessage(r) || r?.error || "Couldn't file that round.");
    setCanOverride(r?.error === "date_mismatch" ? ["date"] : r?.error === "wrong_tee" ? ["tee"] : r?.error === "card_not_ready" && r.canOverride?.length ? r.canOverride : null);
    if (r?.error === "stale") onFiled();
  };
  return (
    <Sheet title="File a round" onClose={onClose}>
      <p className="lgx-help">Use the code on the round's share screen.</p>
      <div className="lgx-form">
        <label className="lgx-f"><span>Round code</span><input className="lgx-in" value={code} maxLength={12} autoCapitalize="characters" autoComplete="off" placeholder="e.g. K7Q2M" onChange={(e) => { setCode(e.target.value.toUpperCase()); setCanOverride(null); setUsed([]); }} /></label>
        <label className="lgx-f"><span>League week</span>
          <select className="lgx-in" value={eventId} onChange={(e) => { setEventId(e.target.value); setCanOverride(null); setUsed([]); }}>{events.map((e) => <option key={e.id} value={e.id}>{e.name ? `${e.name} · ` : ""}{fmtDay(e.date)}</option>)}</select>
        </label>
        <LeagueReadiness r={ready} compact={!!err} />
        {err && <p className="err" role="alert">{err}</p>}
        {msg && <p className="lgx-note" role="status">{msg}</p>}
        {canOverride && <button className="lgx-link" disabled={busy} onClick={() => file(canOverride)}>File anyway — {canOverride.map(ovLabel).join(", ")} (kept in the week's history)</button>}
        <div className="cp-foot"><button className="ag-cancel" onClick={onClose}>Done</button><button className="ag-done" disabled={busy || code.trim().length < 3 || !ev} onClick={() => file()}>File round</button></div>
      </div>
    </Sheet>
  );
}

function SubsSheet({ ev, members, onClose, act, nameOf }: { ev: LeagueEvent; members: any[]; onClose: () => void; act: (op: string, b: any) => Promise<string>; nameOf: (id: string) => string }) {
  const free = members.filter((m) => !ev.subs.some((s) => s.memberId === m.id));
  const [mid, setMid] = useState(free[0]?.id || "");
  const [name, setName] = useState(""); const [hcp, setHcp] = useState("");
  const [err, setErr] = useState("");
  const add = async () => { setErr(""); const e = await act("sub.set", { eventId: ev.id, memberId: mid, name, hcp: hcp === "" ? null : Number(hcp), ifRev: ev.rev ?? 0 }); if (e) setErr(e); else { setName(""); setHcp(""); } };
  return (
    <Sheet title="Substitutes" onClose={onClose}>
      <p className="lgx-help">Plays for one member this week.</p>
      {ev.subs.length > 0 && (
        <div className="lgx-sublist">
          {ev.subs.map((s) => (
            <div className="lgx-subrow" key={s.memberId}>
              <span><b>{s.name}</b> for {nameOf(s.memberId)}<em>Index {fmtHcp(s.hcp)}</em></span>
              <button className="lgx-iconbtn" aria-label={`Remove substitute ${s.name}`} onClick={async () => { let reason = ""; if (ev.results?.[s.memberId]?.isSub || (ev as any).pending?.[s.memberId]?.isSub) { reason = ((await askText(`${s.name} already has a card this week. Give the reason for removing them (kept in the week's history).`, { required: true, danger: true, title: `Remove ${s.name}?`, confirmLabel: "Remove substitute" })) || "").trim(); if (!reason) return; } const e = await act("sub.clear", { eventId: ev.id, memberId: s.memberId, ifRev: ev.rev ?? 0, reason }); if (e) setErr(e); }}><X size={16} /></button>
            </div>
          ))}
        </div>
      )}
      <div className="lgx-form">
        <label className="lgx-f"><span>Member who is out</span>
          <select className="lgx-in" value={mid} onChange={(e) => setMid(e.target.value)}>{free.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        </label>
        <div className="lgx-2">
          <label className="lgx-f"><span>Substitute's name</span><input className="lgx-in" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="As on the scorecard" /></label>
          <label className="lgx-f"><span>Index</span><input className="lgx-in" inputMode="decimal" value={hcp} onChange={(e) => setHcp(e.target.value)} placeholder="e.g. 12.4" /></label>
        </div>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cp-foot"><button className="ag-cancel" onClick={onClose}>Done</button><button className="ag-done" disabled={!mid || !name.trim()} onClick={add}>Add substitute</button></div>
      </div>
    </Sheet>
  );
}

function MemberSheet({ m, code, season, curFlight, onClose, act, actFull }: { m: any; code: string; season?: Season; curFlight?: string; onClose: () => void; act: (op: string, b: any) => Promise<string>; actFull: (op: string, b: any) => Promise<any> }) {
  const [name, setName] = useState(m?.name || ""); const [hcp, setHcp] = useState(m?.hcp == null ? "" : String(m.hcp));
  const [invite, setInvite] = useState<{ code: string; expires: number } | null>(null); const [copied, setCopied] = useState(false);
  const [flight, setFlight] = useState(curFlight || m?.flight || season?.bands?.[0]?.name || "");
  const [err, setErr] = useState("");
  if (!m) return null;
  const manual = season?.flightMode === "manual";
  const fixedBands = season?.flightMode === "bands" && flightBasisOf(season) === "fixed";
  const pick = manual || fixedBands;
  const save = async () => { const body: any = { id: m.id, name, hcp: hcp === "" ? null : Number(hcp) }; if (manual || (fixedBands && flight !== curFlight)) { body.flight = flight; body.seasonId = season!.id; } const e = await act("member.save", { member: body }); if (e) setErr(e); else onClose(); };
  return (
    <Sheet title="Edit member" onClose={onClose}>
      <div className="lgx-form">
        <label className="lgx-f"><span>Name</span><input className="lgx-in" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
        <label className="lgx-f"><span>League handicap index</span><input className="lgx-in" inputMode="decimal" value={hcp} onChange={(e) => setHcp(e.target.value)} placeholder="e.g. 12.4" /></label>
        {m.hcpSource === "gs2" && <p className="lgx-help left">From their GS2 handicap. Saving a new value makes it a league index.</p>}
        {pick && (
          <label className="lgx-f"><span>Flight</span>
            <select className="lgx-in" value={flight} onChange={(e) => setFlight(e.target.value)}>{season!.bands.map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}</select>
            <em className="lgx-fhelp">Applies from the next week that isn't locked.</em>
          </label>
        )}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cp-foot"><button className="ag-cancel" onClick={onClose}>Cancel</button><button className="ag-done" onClick={save}>Save</button></div>
        <div className="lgx-invite">
          <div className="lgx-f"><span>{m.linked ? "On GS2" : "Invite to this spot"}</span></div>
          {invite ? (
            <div className="lgx-invite-box">
              <div className="qrwrap lgx-qr" role="img" aria-label="Invite QR code"><QRCodeSVG title="Invite QR code" value={inviteUrl(code, invite.code)} size={152} bgColor="#ffffff" fgColor="#142640" level="M" marginSize={2} /></div>
              <QrShare value={inviteUrl(code, invite.code)} title={`${m.name} league invite`} />
              <div className="lgx-invite-code" aria-label={`Invite code ${invite.code}`}>{invite.code.replace(/(.{4})(?=.)/g, "$1 ")}</div>
              <InviteActions url={inviteUrl(code, invite.code)} title="League invite" text={`${m.name}, this is your spot in our league on GS2.`} />{/* P13-H */}
              <p className="lgx-help left">Works once, for {m.name} only, until {new Date(invite.expires).toLocaleDateString("en-US", { month: "short", day: "numeric" })}.{m.linked ? " Using it signs out the device currently linked." : ""}</p>
            </div>
          ) : (
            <>
              <p className="lgx-help left">{m.linked ? `${m.name} is linked${m.account ? " to a GS2 account" : " on a device"}. A new invite moves the spot to another phone.` : `${m.name} hasn't linked a phone yet. `}</p>
              <button className="lgx-btn" onClick={async () => { const r = await actFull("member.invite", { memberId: m.id }); if (r?.ok && r.claim) setInvite(r.claim); else setErr(r?.error || "Couldn't create the invite."); }}><Link2 size={15} /> {m.linked ? "New invite link" : "Create invite link"}</button>
            </>
          )}
          {m.linked && <button className="lgx-link" onClick={async () => { if (!(await askConfirm("They can rejoin with a new invite link.", { title: `Sign ${m.name}'s device out of this league?`, confirmLabel: "Sign out device" }))) return; const e = await act("member.unlink", { memberId: m.id }); if (e) setErr(e); }}>Sign out their device</button>}
        </div>
        <button className="lgx-link danger" onClick={async () => { if (!(await askConfirm("Their past results stay in the standings.", { danger: true, title: `Remove ${m.name} from the roster?`, confirmLabel: "Remove from roster" }))) return; const e = await act("member.remove", { memberId: m.id }); if (e) setErr(e); else onClose(); }}><Trash2 size={14} /> Remove from roster</button>
      </div>
    </Sheet>
  );
}

// Match play: this week's one-on-one pairings (admin).
function PairingsSheet({ ev, members, team, onClose, act }: { ev: LeagueEvent; members: any[]; team: boolean; onClose: () => void; act: (op: string, b: any) => Promise<string> }) {
  const blank: Pairing = team ? { a: "", a2: "", b: "", b2: "" } : { a: "", b: "" };
  const [pairs, setPairs] = useState<Pairing[]>(ev.pairings?.length ? ev.pairings.map((p) => ({ ...blank, ...p })) : []);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const keys = (team ? ["a", "a2", "b", "b2"] : ["a", "b"]) as (keyof Pairing)[];
  const used = (i: number, k: keyof Pairing) => new Set(pairs.flatMap((p, j) => keys.filter((x) => !(j === i && x === k)).map((x) => p[x] || "")).filter(Boolean));
  const sel = (i: number, k: keyof Pairing, label: string) => (
    <select className="lgx-in" aria-label={`Match ${i + 1} ${label}`} value={pairs[i][k] || ""} onChange={(e) => setPairs(pairs.map((p, j) => (j === i ? { ...p, [k]: e.target.value } : p)))}>
      <option value="">Choose…</option>
      {members.filter((m) => !used(i, k).has(m.id)).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
    </select>
  );
  const full = (p: Pairing) => keys.every((k) => p[k]);
  const save = async () => { setBusy(true); setErr(""); const e = await act("pairings.set", { eventId: ev.id, pairings: pairs.filter(full).map((p) => (team ? p : { a: p.a, b: p.b })), ifRev: ev.rev ?? 0 }); setBusy(false); if (e) setErr(e); else onClose(); };
  const per = team ? 4 : 2;
  return (
    <Sheet title="Pairings" onClose={onClose}>
      <p className="lgx-help">{team ? "Two-man better ball: each side's better net score on a hole counts. Strokes follow the season's handicap allowance, off the lowest golfer in the match." : "Each golfer plays one net match this week. The higher handicap receives the difference in strokes (at the season's allowance)."}</p>
      <div className="lgx-form">
        {pairs.map((_, i) => (
          <div className="lgx-pair" key={i}>
            {team ? <span className="lgx-pairside">{sel(i, "a", "side 1 golfer 1")}{sel(i, "a2", "side 1 golfer 2")}</span> : sel(i, "a", "golfer 1")}
            <span className="lgx-vs">vs</span>
            {team ? <span className="lgx-pairside">{sel(i, "b", "side 2 golfer 1")}{sel(i, "b2", "side 2 golfer 2")}</span> : sel(i, "b", "golfer 2")}
            <button className="lgx-iconbtn" aria-label={`Remove match ${i + 1}`} onClick={() => setPairs(pairs.filter((__, j) => j !== i))}><X size={16} /></button>
          </div>
        ))}
        {(pairs.length + 1) * per <= members.length && <button className="lgx-link" onClick={() => setPairs([...pairs, { ...blank }])}><Plus size={14} /> Add match</button>}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cp-foot"><button className="ag-cancel" onClick={onClose}>Cancel</button><button className="ag-done" disabled={busy} onClick={save}>Save pairings</button></div>
      </div>
    </Sheet>
  );
}

// Roster additions reuse the shared AddGolfers sheet (friends, recent partners, @username lookup, guests).
function AddMembers({ members, onClose, act }: { members: any[]; onClose: () => void; act: (op: string, b: any) => Promise<string> }) {
  const [friends, setFriends] = useState<{ id: string; name: string; hcp?: any }[]>([]);
  const recent = useMemo(() => { try { const a = getAccount(); const p = JSON.parse(localStorage.getItem(a ? `gs:profile:${a.id}` : "gs:profile") || "{}"); return Array.isArray(p.recent) ? p.recent : []; } catch { return []; } }, []);
  useEffect(() => { if (getAccount()) syncDown().then((d) => { if (d && Array.isArray(d.friends)) setFriends(d.friends); }).catch(() => {}); }, []);
  const existing = useMemo(() => new Set(members.map((m) => nameKey(m.name))), [members]);
  const onConfirm = async (picks: PickedGolfer[]) => {
    const errs: string[] = [];
    for (const p of picks) { const h = p.hcp != null && String(p.hcp).trim() !== "" ? Number(p.hcp) : null; const e = await act("member.save", { member: { name: p.name, hcp: Number.isFinite(h as number) ? h : null } }); if (e) errs.push(e); }
    if (errs.length) void askNotice(errs.join("\n"));
    onClose();
  };
  return <AddGolfers open onClose={onClose} onConfirm={onConfirm} friends={friends} recent={recent} existingKeys={existing} maxAdd={60} signedIn={!!getAccount()} />;
}

// [CLEAN8] The league's membership settings: removing the league from this device's list, with an inline confirmation
// that says what happens (results stay; admin-key holders are warned). Replaces the link that sat under every tab.
function LeagueMembership({ name, note, warn, onLeave }: { name: string; note: string; warn: boolean; onLeave: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="lgx-card lgx-membership" data-testid="league-membership">
      <h3 className="lgx-h">Your membership</h3>
      {!confirming ? (
        <button className="lgx-link muted lgx-leave" onClick={() => setConfirming(true)}>Remove from my leagues</button>
      ) : (
        <div className="lgx-leave-confirm" role="group" aria-label={`Remove ${name} from my leagues`}>
          <p className={warn ? "lgx-leave-warn" : ""}>Remove <b>{name}</b> from this device's league list? {note}</p>
          <div className="lgx-leave-acts">
            <button className="lgx-btn lgx-leave-go" onClick={onLeave}>Remove</button>
            <button className="lgx-btn lgx-leave-keep" onClick={() => setConfirming(false)} autoFocus>Keep</button>
          </div>
        </div>
      )}
    </div>
  );
}
