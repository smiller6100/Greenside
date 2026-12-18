import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Trophy, Plus, LogIn, Calendar, Users, Settings2, MapPin, UserPlus, Trash2, X, RefreshCw, Share2, Lock, MoreHorizontal, Link2, Check, Swords, ShieldCheck } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { getAccount, syncDown } from "../lib/account";
import { useHandicap } from "../lib/handicap";
import { fmtIndex } from "../lib/golf";
import { useMediaQuery } from "../lib/useScrollLock";
import {
  leagueHeaders, rememberLeague, getLeagues, saveLeagues, createLeague, joinLeagueByCode, joinLeague, forgetLeague, leagueState, leagueAdmin, localDateOf, claimInfo, joinByClaim, inviteUrl, linkAccount, confirmCard, adminFileRound, fetchReadiness, refusalMessage, submitMessage, type MyLeague, type FileOverride,
} from "../lib/leagues";
import { backToCourseMgmt, clearCourseMgmtOrigin } from "../lib/facilityComp"; // COURSE-COMP
import { mgmtGrant, staffRec, leaveMgmt, dropStaffGrant } from "../lib/compContext"; // CTX9
import { migrateStaffLeagues, migrateLegacyClubLeagues } from "../lib/leagues"; // CTX9
import { useAccountKey } from "../lib/cupSeatBinding"; // CTX9: re-resolve on an account switch (this or another tab)
import { SCORING_FORMATS, DEFAULT_POINTS, DEFAULT_BANDS, hcpBasisOf, flightBasisOf, type Season, type LeagueEvent, type FlightBand, type EventResult, type PendingResult } from "../lib/leagueCore";
import { DEFAULT_MATCH_POINTS, MATCH_ALLOWANCES, defaultAllowance, type Pairing } from "../lib/leagueMatch";
import Scorecard from "../components/Scorecard";
import LeagueReadiness from "../components/LeagueReadiness"; // LGCID
import CoursePicker, { type CoursePick } from "../components/CoursePicker";
import AddGolfers, { nameKey, type PickedGolfer } from "../components/AddGolfers";
import CommishPanel from "../components/CommishPanel"; // [COMMISH]
import { leagueCommish, leagueCommishUrl } from "../lib/commish"; // [COMMISH]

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
const PENDING_WHY: Record<string, string> = { teammate: "Filed by a playing partner", substitute: "Substitute's card", name_differs: "Scorecard name differs from the roster", suggested: "Matched by name only", unverified: "Not verified on this round — the league admin confirms" };
const joinError = (e: string, name: string) => e === "claim_required" ? `${name} is already on this league's roster. Ask the league admin for your invite link to take that spot.`
  : e === "name_taken" ? `Someone named ${name} already joined this league. Ask the league admin for an invite link.`
  : e === "claim_invalid" ? "That invite link has expired or was already used. Ask the league admin for a new one."
  : e === "removed" ? "You were removed from this league. Ask the league admin to restore you."
  : e === "account_in_use" ? "Your account is already linked to another spot in this league." : "Couldn't join. Try again.";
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

function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="modal" onClick={onClose}>
      <div className={`sheet lgx-sheet${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="lgx-sheet-head"><h3>{title}</h3><button className="ag-x" onClick={onClose} aria-label="Close"><X size={20} /></button></div>
        {children}
      </div>
    </div>
  );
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
        <p className="lgx-help">{signedIn ? "You've been invited to be a commissioner. Commissioners set up seasons and weeks, manage the roster and file results." : "You've been invited to be a commissioner. Sign in to your GS2 account to accept."}</p>
        {msg && <div className="cmx-err" role="alert">{msg}</div>}
        {signedIn ? <button className="lgx-btn primary-ish lgx-full" disabled={busy} onClick={accept}>{busy ? "Accepting…" : "Accept"}</button> : <a className="lgx-btn primary-ish lgx-full" href="#/signup">Sign in</a>}
        <button className="lgx-link" onClick={onCancel}>Not now</button>
      </div></div>
    </div></div>
  );
}

// FACSEC8 — server answers that mean "your Course Management access to this club league must be re-established".
const FACSEC8_ERRS = new Set(["staff-reauth", "revoked", "auth-unavailable"]);
// CTX9 — which league #/leagues/CODE opens, and in which context. Inside the Course Management context (entered by
// opening the league from Course Management, this tab, this account) it carries the account's staff grant; otherwise it
// is the golfer's personal entry (participation / a league they organize privately), or nothing.
function resolveLeague(code: string): MyLeague | null {
  const p = getLeagues().find((l) => l.code === code) || null;
  const g = mgmtGrant("league", code);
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
  // Invite link: #/leagues/claim/CODE/KEY (admin-issued; opens one roster spot on this device).
  const claimM = location.hash.match(/^#\/leagues\/claim\/([A-Za-z0-9]+)\/([A-Za-z0-9-]+)/);
  const [newName, setNewName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const { hcp, seed } = useHandicap();
  const myIndex = hcp?.index ?? seed?.index ?? null;

  // The open league lives in the URL (#/leagues/CODE) so browser Back returns to the list.
  useEffect(() => {
    const on = () => { const c = hashCode(); setLeagues(getLeagues()); setSel(c ? resolveLeague(c) : null); }; // CTX9
    window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on);
  }, []);
  const open = (l: MyLeague) => { leaveMgmt("league", l.code); setSel(l); if (location.hash !== `#/leagues/${l.code}`) location.hash = `#/leagues/${l.code}`; }; // CTX9: the personal list opens the golfer context
  useEffect(() => { if (!sel) clearCourseMgmtOrigin(); }, [sel]); // COURSE-COMP: the Leagues list is its own journey
  const close = () => { setSel(null); setLeagues(getLeagues()); if (backToCourseMgmt()) return; location.hash = "#/leagues"; }; // COURSE-COMP: opened from Course management -> back there
  const doCreate = async () => { if (!newName.trim()) return; setBusy(true); setMsg(""); const l = await createLeague(newName.trim(), myName(), myIndex); setBusy(false); if (l) { setLeagues(getLeagues()); setNewName(""); open(l); } else setMsg("Couldn't create the league. Check your connection and try again."); };
  const doJoin = async () => {
    const c = joinCode.trim().toUpperCase(); if (c.length < 4) return; setBusy(true); setMsg("");
    const l = await joinLeagueByCode(c, myName(), myIndex); setBusy(false);
    if (l && "code" in l) { setLeagues(getLeagues()); setJoinCode(""); open(l); }
    else if (l && "error" in l) setMsg(joinError(l.error, myName()));
    else setMsg("No league found for that code.");
  };

  const cmM = location.hash.match(/^#\/leagues\/commish\/([A-Za-z0-9]+)\/([0-9a-f]{32})/); // [COMMISH]
  if (cmM) return <CommishAcceptView code={cmM[1].toUpperCase()} invite={cmM[2]} onDone={(l) => { setLeagues(getLeagues()); open(l); }} onCancel={() => { location.hash = "#/leagues"; }} />;
  if (claimM) return <ClaimView code={claimM[1].toUpperCase()} claim={claimM[2]} hcp={myIndex} onDone={(l) => { setLeagues(getLeagues()); open(l); }} onCancel={() => { location.hash = "#/leagues"; }} />;
  if (sel) return <LeagueView key={sel.code + "|" + acctKey + "|" + (sel._mgmt ? "m" : "g")} l={sel} onBack={close} onLeave={() => { if (sel._mgmt) { dropStaffGrant("league", sel.code); leaveMgmt("league", sel.code); } else forgetLeague(sel.code); close(); }} />;

  return (
    <div className="gs"><div className="frame home lgx">
      <header className="dash-head"><button className="backbtn" onClick={() => { location.hash = ""; }} aria-label="Back"><ChevronLeft size={20} /></button><h2>Leagues</h2><span /></header>
      <div className="panel">
        {leagues.length > 0 && (
          <section className="lgx-sec">
            <div className="lgx-lbl">My leagues</div>
            <div className="lg-list">
              {leagues.map((l) => (
                <button className="lg-item" key={l.code} onClick={() => open(l)}>
                  <Trophy size={16} /><span className="lg-item-nm">{l.name}<em>{l.code}{l.adminSecret ? " · Admin" : ""}</em></span><ChevronRight size={16} />
                </button>
              ))}
            </div>
          </section>
        )}
        <section className="lgx-sec">
          <label className="lgx-lbl" htmlFor="lgx-new">Start a league</label>
          <div className="lgx-inrow">
            <input id="lgx-new" className="lgx-in" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Thursday Night Men's" maxLength={60} />
            <button className="lgx-go" disabled={busy || !newName.trim()} onClick={doCreate} aria-label="Create league"><Plus size={18} /></button>
          </div>
          <p className="lgx-help">You become the league admin: set up the season, schedule weekly events and manage the roster.</p>
        </section>
        <section className="lgx-sec">
          <label className="lgx-lbl" htmlFor="lgx-join">Join with a code</label>
          <div className="lgx-inrow">
            <input id="lgx-join" className="lgx-in code" value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="League code" maxLength={5} autoCapitalize="characters" />
            <button className="lgx-go" disabled={busy || joinCode.length < 4} onClick={doJoin} aria-label="Join league"><LogIn size={18} /></button>
          </div>
          <p className="lgx-help">You join as <b>{myName()}</b>{myIndex != null ? <> with your GS2 index <b>{fmtIndex(myIndex)}</b></> : null}. Have an invite link from the league admin? Open it to take your roster spot.</p>
        </section>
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
          {info?.ok && (
            <>
              <Trophy size={22} aria-hidden="true" />
              <h3 className="lgx-claim-h">{info.league}</h3>
              <p className="lgx-help">You're invited to take the roster spot for <b>{info.name}</b>. This link works once, on this device.</p>
              <button className="lgx-btn primary-ish" disabled={busy} onClick={take}><Check size={15} /> Join as {info.name}</button>
              {getAccount() && <p className="lgx-help">Your GS2 account will be linked to this spot, so your other devices can open it too.</p>}
            </>
          )}
          {msg && <p className="err" role="alert">{msg}</p>}
        </div>
      </div>
    </div></div>
  );
}

type Tab = "standings" | "schedule" | "roster";

function LeagueView({ l, onBack, onLeave }: { l: MyLeague; onBack: () => void; onLeave: () => void }) {
  const [data, setData] = useState<any>(null);
  const [loadErr, setLoadErr] = useState<string>(""); // FACSEC8: + "staff:<reason>"
  const [tab, setTab] = useState<Tab>("standings");
  const [seasonId, setSeasonId] = useState<string>("");
  const [eventId, setEventId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | { kind: "season"; season?: Season } | { kind: "event"; ev?: LeagueEvent } | { kind: "subs"; ev: LeagueEvent } | { kind: "member"; id: string } | { kind: "add" } | { kind: "share" } | { kind: "pairings"; ev: LeagueEvent } | { kind: "file"; ev: LeagueEvent }>(null);
  const [copied, setCopied] = useState(false);
  const wide = useMediaQuery("(min-width: 900px)");
  const [me, setMe] = useState(l);
  const [staffMsg, setStaffMsg] = useState(""); // FACSEC8

  const load = async (cred = me) => {
    const d = await leagueState(cred);
    if (d === null) { setLoadErr("offline"); return; }
    if (!d.ok && FACSEC8_ERRS.has(d.error)) { setLoadErr("staff:" + d.error); setStaffMsg(d.message || ""); return; } // FACSEC8
    if (!d.ok) { setLoadErr("denied"); return; }
    setLoadErr(""); setData(d);
    // A: associate this device's signed-in account with the spot it holds (once; server-verified).
    if (d.me && !d.meAccount && getAccount()) linkAccount(cred).catch(() => {});
    // E: leagues created before time zones existed get the admin device's zone (dates are checked in it).
    if (d.role === "admin" && !d.league?.tz) { try { const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; if (tz) leagueAdmin(cred, "league.settings", { tz }).then((r) => { if (r?.ok) setData(r); }); } catch { /* */ } }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [l.code]);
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
    if (!j.ok) { setLoadErr("denied"); alert(j.error === "name_taken" || j.error === "claim_required" ? `${myName()} is already on this league's roster. Ask the league admin for your invite link.` : joinError(j.error, myName())); return; }
    const next = { ...me, memberId: j.memberId, memberToken: j.memberToken };
    rememberLeague(next); setMe(next); load(next); // CTX9: remember() keeps participation only (a grant is never written to the personal list)
  };
  // CTX9 — staff running a club league from Course Management take a roster spot explicitly (server join, linked to their
  // account). The league then also appears in their personal list, as a golfer, without admin power there.
  const [joining, setJoining] = useState(false);
  const playToo = async () => {
    setJoining(true);
    const j = await joinLeague(l.code, myName());
    setJoining(false);
    if (!j.ok) { alert(joinError(j.error, myName())); return; }
    const next = { ...me, memberId: j.memberId, memberToken: j.memberToken };
    rememberLeague({ code: l.code, name: data?.league?.name || l.name, memberId: j.memberId, memberToken: j.memberToken }); setMe(next); load(next);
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
          {loadErr === "" && <p className="lgx-empty">Loading league…</p>}
          {loadErr === "offline" && <div className="lgx-card"><p className="lgx-empty">Couldn't reach the league. Check your connection.</p><button className="lgx-btn" onClick={() => load()}><RefreshCw size={15} /> Try again</button></div>}
          {loadErr.startsWith("staff:") && ( /* FACSEC8 — a club league's staff access needs re-checking: say so, offer the way back */
            <div className="lgx-card" role="alert">
              <p className="lgx-empty">{staffMsg || "Reopen this league from Course Management."}</p>
              {loadErr === "staff:auth-unavailable"
                ? <button className="lgx-btn" onClick={() => load()}><RefreshCw size={15} /> Try again</button>
                : <button className="lgx-btn primary-ish" onClick={() => { location.hash = "#/org"; }}>Open Course Management</button>}
              <button className="lgx-link" onClick={onLeave}>{l._mgmt ? "Close" : "Remove this league from my list"}</button>
            </div>
          )}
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

  const seasons: Season[] = data.seasons || [];
  const allMembers: any[] = data.members || [];
  const members: any[] = allMembers.filter((m) => !m.removedAt);
  const formers: any[] = allMembers.filter((m) => m.removedAt && !m.former);
  const nameOf = (id: string) => allMembers.find((m) => m.id === id)?.name || "Former member";
  // C: cards filed for ME by a playing partner, waiting for my confirmation.
  const myPending = data.me ? events.filter((e) => e.pending?.[data.me] && !e.pending[data.me].isSub) : [];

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
      <p className="lgx-empty">{admin ? "Set up the season: dates, scoring format, flights and points." : "The league admin hasn't set up a season yet."}</p>
      {admin && <button className="lgx-btn primary-ish" onClick={() => setSheet({ kind: "season" })}><Plus size={15} /> Set up season</button>}
    </div>
  );

  const confirmMine = async (e: LeagueEvent, accept: boolean) => {
    const p = data.me ? e.pending?.[data.me] : null;
    const r = await confirmCard(me, e.id, accept, e.rev ?? 0, p ? { roundCode: p.roundCode, playerId: p.playerId } : undefined);
    if (!r.ok) alert(r.message || "Couldn't update your card. Try again.");
    load();
  };
  const pendingBanner = myPending.length > 0 ? (
    <div className="lgx-pendbar" role="status">
      <span>{myPending.length === 1 ? "A playing partner filed your card" : `${myPending.length} cards were filed for you`} — confirm it's yours.</span>
      <button className="lgx-btn sm" onClick={() => setEventId(myPending[0].id)}>Review</button>
    </div>
  ) : null;
  const standingsCol = season && comp ? <StandingsPanel season={season} comp={comp} events={events} meId={data.me} /> : null;
  const scheduleCol = season ? <SchedulePanel events={events} comp={comp} admin={admin} onOpen={(id) => setEventId(id)} onAdd={() => setSheet({ kind: "event" })} /> : null;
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
  const leaveNote = admin ? (data.commishMode === "accounts" ? "You stay a commissioner on your GS2 account." : data.commishMode === "club" ? "You can reopen it from Course management." : "This device holds the league's admin key — removing it here loses admin access on this device.") : "Your results stay in the league. You can rejoin with the league code.";
  const membershipCol = <LeagueMembership name={data.league.name} note={leaveNote} warn={admin && data.commishMode !== "accounts" && data.commishMode !== "club"} onLeave={onLeave} />;
  const rosterCol = <><RosterPanel members={members} formers={formers} season={season} comp={comp} admin={admin} meId={data.me} cmIds={cmIds} onEdit={(id) => setSheet({ kind: "member", id })} onAdd={() => setSheet({ kind: "add" })}
    onRestore={async (id) => { const e = await act("member.restore", { memberId: id }); if (e) alert(e); }} />{commishCol}{membershipCol}</>;

  return (
    <div className="gs"><div className="frame home lgx">{head}
      <div className="panel lgx-panel">
        {ev && season ? (
          <EventPanel ev={ev} season={season} comp={comp} admin={admin} meId={data.me} nameOf={nameOf}
            onEdit={() => setSheet({ kind: "event", ev })} onSubs={() => setSheet({ kind: "subs", ev })} onPairings={() => setSheet({ kind: "pairings", ev })} onFile={() => setSheet({ kind: "file", ev })}
            onDelete={async () => { const cards = Object.keys(ev.results || {}).length + Object.keys(ev.pending || {}).length; let reason = ""; if (cards) { reason = (prompt(`Delete the ${fmtDay(ev.date)} event and its ${cards} card${cards === 1 ? "" : "s"}? Give the reason (kept in the league's history).`) || "").trim(); if (!reason) return; } else if (!confirm(`Delete the ${fmtDay(ev.date)} event?`)) return; const e = await act("event.delete", { eventId: ev.id, ifRev: ev.rev ?? 0, reason }); if (!e) setEventId(null); else alert(e); }}
            onRemoveResult={async (mid) => { const reason = (prompt(`Remove ${nameOf(mid)}'s result for this week? Give the reason (kept in the week's history).`) || "").trim(); if (!reason) return; const e = await act("result.remove", { eventId: ev.id, memberId: mid, ifRev: ev.rev ?? 0, reason }); if (e) alert(e); }}
            onRelock={async () => { const msg = "Re-lock this week from the current roster? Every member's index and flight for this week will be replaced with today's roster values and the week re-scored."; let reason = ""; if (Object.keys(ev.results || {}).length + Object.keys(ev.pending || {}).length) { reason = (prompt(msg + " Give the reason (kept in the week's history).") || "").trim(); if (!reason) return; } else if (!confirm(msg)) return; const e = await act("event.relock", { eventId: ev.id, ifRev: ev.rev ?? 0, reason }); if (e) alert(e); }}
            onFinalize={async (fin) => {
              if (fin) { if (!confirm("Finalize this week? Results, handicaps, flights and scoring rules are frozen. Changes after this need the week reopened.")) return; const e = await act("event.finalize", { eventId: ev.id, ifRev: ev.rev ?? 0 }); if (e) alert(e); return; }
              const reason = prompt("Why are you reopening this week? (kept in the week's history)"); if (!reason) return;
              const e = await act("event.reopen", { eventId: ev.id, reason, ifRev: ev.rev ?? 0 }); if (e) alert(e);
            }}
            onPending={async (mid, accept) => { const e = await act(accept ? "result.confirm" : "result.reject", mid === "*" ? { eventId: ev.id, all: true, ifRev: ev.rev ?? 0 } : { eventId: ev.id, memberId: mid, ifRev: ev.rev ?? 0 }); if (e) alert(e); }}
            onMine={(accept) => confirmMine(ev, accept)}
            onAutoPair={async () => { const e = await act("pairings.auto", { eventId: ev.id, ifRev: ev.rev ?? 0 }); if (e) alert(e); }} />
        ) : (
          <>
            {seasonBar}
            {pendingBanner}
            {l._mgmt && ( /* CTX9 — say which context this is; staff who also play join as a golfer explicitly */
              <div className="ctx9-bar" data-testid="ctx9-mgmt">
                <span className="ctx9-chip"><ShieldCheck size={14} aria-hidden="true" /> Course Management</span>
                {!data.me && <button className="lgx-link ctx9-play" disabled={joining} onClick={playToo}>{joining ? "Joining…" : "I'm playing too"}</button>}
                {data.me && <span className="ctx9-note">You also play: it's in My leagues</span>}
              </div>
            )}
            <div className="seg lgx-tabs" role="tablist">
              {(wide ? [["standings", "Season"], ["roster", "Roster"]] : [["standings", "Standings"], ["schedule", "Schedule"], ["roster", "Roster"]]).map(([k, lab]) => (
                <button key={k} role="tab" aria-selected={tab === k || (wide && k === "standings" && tab === "schedule")} className={`seg-btn${tab === k || (wide && k === "standings" && tab === "schedule") ? " on" : ""}`} onClick={() => setTab(k as Tab)}>{lab}</button>
              ))}
            </div>
            {tab === "roster" ? rosterCol : !season ? noSeason : wide ? (
              <div className="lgx-cols">{standingsCol}{scheduleCol}</div>
            ) : tab === "schedule" ? scheduleCol : standingsCol}
            {admin && seasons.length > 0 && tab !== "roster" && <button className="lgx-link" onClick={() => setSheet({ kind: "season" })}><Plus size={14} /> New season</button>}
          </>
        )}
      </div>

      {sheet?.kind === "share" && (
        <Sheet title="Invite golfers" onClose={() => setSheet(null)}>
          <p className="lgx-help">New golfers open Leagues in GS2 and join with this code. To give a golfer a spot already on the roster, open them in the Roster and create an invite link.</p>
          <div className="lgx-code" aria-label={`League code ${l.code}`}>{l.code}</div>
          <button className="ag-done lgx-full" onClick={copyCode}>{copied ? "Copied" : "Copy code"}</button>
        </Sheet>
      )}
      {sheet?.kind === "season" && <SeasonSheet season={sheet.season} hasLocked={!!sheet.season && (data.events || []).some((e: LeagueEvent) => e.seasonId === sheet.season!.id && e.lock)} onClose={() => setSheet(null)} act={act} onSaved={(id) => { setSheet(null); if (id) setSeasonId(id); }} seasonsBefore={seasons.map((s) => s.id)} />}
      {sheet?.kind === "event" && season && <EventSheet season={season} ev={sheet.ev} onClose={() => setSheet(null)} act={act} />}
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
      {st.scoredEvents.length === 0 && <p className="lgx-empty sm">No weeks scored yet — standings appear after the first results.</p>}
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

function SchedulePanel({ events, comp, admin, onOpen, onAdd }: { events: LeagueEvent[]; comp: any; admin: boolean; onOpen: (id: string) => void; onAdd: () => void }) {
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
          const status = e.finalizedAt ? "Final" : np ? `${np} to confirm` : n ? `${n} result${n === 1 ? "" : "s"}` : e.date === today ? "Today" : e.date < today ? "No results" : "Upcoming";
          return (
            <button key={e.id} className="lgx-ev" onClick={() => onOpen(e.id)}>
              <span className="lgx-ev-date"><b>{new Date(e.date + "T12:00:00").toLocaleDateString("en-US", { day: "numeric" })}</b>{new Date(e.date + "T12:00:00").toLocaleDateString("en-US", { month: "short" })}</span>
              <span className="lgx-ev-main">
                <span className="lgx-ev-nm">{e.name || fmtDay(e.date)}</span>
                <span className="lgx-ev-meta">{e.course ? `${e.course.name}${e.course.teeName ? ` · ${e.course.teeName}` : ""}` : "Course to be set"} · {e.holes} holes</span>
                {winner.length > 0 && <span className="lgx-ev-win">{(comp?.boards?.[e.id] || []).length > 1 ? "Flight winners" : winner.length > 1 ? "Winners" : "Winner"}: {winner.map((w: any) => w.name).join(", ")}</span>}
              </span>
              <span className={`lgx-ev-st${n ? " has" : e.date === today ? " today" : ""}`}>{status}</span>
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
  "event.finalize": "Finalized", "event.reopen": "Reopened", "pairings.set": "Pairings set",
};

function EventPanel({ ev, season, comp, admin, meId, nameOf, onEdit, onSubs, onPairings, onFile, onDelete, onRemoveResult, onRelock, onFinalize, onPending, onMine, onAutoPair }: {
  ev: LeagueEvent; season: Season; comp: any; admin: boolean; meId: string | null; nameOf: (id: string) => string;
  onEdit: () => void; onSubs: () => void; onPairings: () => void; onFile: () => void; onDelete: () => void; onRemoveResult: (memberId: string) => void;
  onRelock: () => void; onFinalize: (finalize: boolean) => void; onPending: (memberId: string, accept: boolean) => void; onMine: (accept: boolean) => void; onAutoPair: () => void;
}) {
  const [openCard, setOpenCard] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const boards = comp?.boards?.[ev.id] || [];
  const started = !!ev.lock || Object.keys(ev.results || {}).length > 0;
  const pending: [string, PendingResult][] = Object.entries(ev.pending || {});
  const fmt = ev.final?.rules?.format || season.format;
  const isMatch = fmt === "match";
  const matches: any[] = comp?.matches?.[ev.id] || [];
  const final = !!ev.finalizedAt;
  return (
    <section className="lgx-event" aria-labelledby="lgx-ev-h">
      <div className="lgx-evhead">
        <div className="lgx-season-meta">{season.name} · {fmtLabel(fmt)}</div>
        <h3 className="lgx-evtitle" id="lgx-ev-h">{ev.name || fmtDay(ev.date, true)}</h3>
        {ev.name && <div className="lgx-ev-meta">{fmtDay(ev.date, true)}</div>}
        <div className="lgx-ev-meta"><MapPin size={13} /> {ev.course ? `${ev.course.name}${ev.course.teeName ? ` · ${ev.course.teeName} tees` : ""}` : "Course to be set"} · {ev.holes} holes</div>
        {ev.subs.length > 0 && <div className="lgx-subs">{ev.subs.map((s) => <span key={s.memberId} className="lgx-subchip">{s.name} subs for {nameOf(s.memberId)}</span>)}</div>}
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
            {!final && <button className="lgx-link danger" onClick={onDelete} aria-label="Delete event"><Trash2 size={14} /> Delete event</button>}
            {final && <em className="lgx-fhelp">A final week can't be changed or deleted. Reopen it (with a reason) to make a correction.</em>}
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
            const canClaim = mine && p.reason !== "unverified" && p.reason !== "name_differs";
            return (
              <div className="lgx-pendrow" key={mid}>
                <span className="lgx-nm">{p.isSub ? `${p.playedBy} for ${nameOf(mid)}` : nameOf(mid)}<em>{PENDING_WHY[p.reason] || "Needs confirmation"}{p.isSub || p.playedBy === nameOf(mid) ? "" : ` · card name "${p.playedBy}"`} · Gross {p.gross}, thru {p.thru}</em></span>
                {canClaim && !final && <span className="lgx-pendact"><button className="lgx-btn sm primary-ish" onClick={() => onMine(true)}>It's mine</button><button className="lgx-btn sm" onClick={() => onMine(false)}>Not mine</button></span>}
                {admin && !mine && !final && <span className="lgx-pendact"><button className="lgx-btn sm" onClick={() => onPending(mid, true)} aria-label={`Confirm ${nameOf(mid)}'s card`}>Confirm</button><button className="lgx-iconbtn" onClick={() => onPending(mid, false)} aria-label={`Reject ${nameOf(mid)}'s card`}><X size={16} /></button></span>}
              </div>
            );
          })}
          {admin && !final && pending.length > 1 && <button className="lgx-link" onClick={() => onPending("*", true)}><Check size={14} /> Confirm all</button>}
          <p className="lgx-note">Cards filed by someone else count only once that golfer confirms them here (or the league admin does). Substitute cards are confirmed by the admin.</p>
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
        <p className="lgx-empty">No results yet. After the round, open it in GS2 and tap <b>Submit to league</b> on its leaderboard — your card is filed here, and your playing partners confirm theirs.</p>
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
                  <span className="lgx-nm">{r.isSub ? r.playedBy : r.name}<em>{r.isSub ? `Sub for ${r.name}` : r.note || `HCP ${res?.courseHcp ?? "–"}${hcpTag(res)}`}{r.isSub && r.note ? ` · ${r.note}` : ""}</em></span>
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
function SeasonSheet({ season, hasLocked, onClose, act, onSaved, seasonsBefore }: { season?: Season; hasLocked?: boolean; onClose: () => void; act: (op: string, b: any) => Promise<string>; onSaved: (id?: string) => void; seasonsBefore: string[] }) {
  const y = new Date().getFullYear();
  const [f, setF] = useState(() => ({
    name: season?.name || `${y} Season`, start: season?.start || localDateOf(Date.now()), end: season?.end || `${y}-09-30`,
    format: season?.format || "net", points: (season?.points || DEFAULT_POINTS).join(", "), participation: String(season?.participation ?? 1),
    dropWorst: String(season?.dropWorst ?? 0), flightMode: season?.flightMode || "none",
    bands: (season?.bands?.length ? season.bands : DEFAULT_BANDS).map((b) => ({ name: b.name, max: b.max == null ? "" : String(b.max) })),
    subsCount: season?.subsCount ?? true,
    hcpBasis: season ? hcpBasisOf(season) : "day", flightBasis: season?.flightBasis === "weekly" ? "weekly" : "fixed",
    mpHole: String(season?.matchPoints?.hole ?? DEFAULT_MATCH_POINTS.hole), mpMatch: String(season?.matchPoints?.match ?? DEFAULT_MATCH_POINTS.match),
    mFormat: season?.matchFormat === "fourball" ? "fourball" : "singles", mAllow: String(season?.matchAllowance ?? defaultAllowance(season?.matchFormat)),
  }));
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setF((p) => ({ ...p, [k]: v }));
  const save = async () => {
    setBusy(true); setErr("");
    const bands: FlightBand[] = f.bands.map((b, i) => ({ name: b.name.trim(), max: f.flightMode === "manual" || i === f.bands.length - 1 && b.max === "" ? null : b.max === "" ? null : Number(b.max) }));
    const e = await act("season.save", { season: { id: season?.id, name: f.name, start: f.start, end: f.end, format: f.format, points: f.points.split(/[,\s-]+/).filter(Boolean).map(Number), participation: Number(f.participation), dropWorst: Number(f.dropWorst), flightMode: f.flightMode, bands, subsCount: f.subsCount, hcpBasis: f.hcpBasis, flightBasis: f.flightBasis, matchPoints: { hole: Number(f.mpHole), match: Number(f.mpMatch) }, matchFormat: f.mFormat, matchAllowance: Number(f.mAllow) } });
    setBusy(false);
    if (e) setErr(e); else onSaved(season?.id);
  };
  void seasonsBefore;
  return (
    <Sheet title={season ? "Edit season" : "New season"} onClose={onClose} wide>
      <div className="lgx-form">
        <label className="lgx-f"><span>Season name</span><input className="lgx-in" value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={60} /></label>
        <div className="lgx-2">
          <label className="lgx-f"><span>Starts</span><input className="lgx-in" type="date" value={f.start} onChange={(e) => set("start", e.target.value)} /></label>
          <label className="lgx-f"><span>Ends</span><input className="lgx-in" type="date" value={f.end} onChange={(e) => set("end", e.target.value)} /></label>
        </div>
        <div className="lgx-f"><span id="lgx-fmt">Scoring format</span>
          <div className="lgx-seg" role="radiogroup" aria-labelledby="lgx-fmt">
            {SCORING_FORMATS.map((x) => <button key={x.id} role="radio" aria-checked={f.format === x.id} className={f.format === x.id ? "on" : ""} onClick={() => set("format", x.id)}>{x.label}</button>)}
          </div>
          <em className="lgx-fhelp">{f.format === "match" && f.mFormat === "fourball" ? "Weekly net matches: points for each hole won plus a bonus for winning the match" : SCORING_FORMATS.find((x) => x.id === f.format)?.help}.</em>
        </div>
        {f.format === "match" ? (
          <>
            <div className="lgx-2">
              <label className="lgx-f"><span>Points per hole won</span><input className="lgx-in" type="number" min={0} max={10} step="0.5" value={f.mpHole} onChange={(e) => set("mpHole", e.target.value)} /></label>
              <label className="lgx-f"><span>Points for winning the match</span><input className="lgx-in" type="number" min={0} max={20} step="0.5" value={f.mpMatch} onChange={(e) => set("mpMatch", e.target.value)} /></label>
            </div>
            <div className="lgx-2">
              <label className="lgx-f"><span>Matches</span>
                <select className="lgx-in" value={f.mFormat} onChange={(e) => setF((p) => ({ ...p, mFormat: e.target.value, mAllow: String(defaultAllowance(e.target.value as any)) }))}>
                  <option value="singles">Singles</option><option value="fourball">Better ball</option>
                </select>
              </label>
              <label className="lgx-f"><span>Handicap allowance</span>
                <select className="lgx-in" value={f.mAllow} onChange={(e) => set("mAllow", e.target.value)}>{MATCH_ALLOWANCES.map((a) => <option key={a} value={String(a)}>{a}%</option>)}</select>
              </label>
            </div>
            <em className="lgx-fhelp">{f.mFormat === "fourball" ? "Better ball: two-man sides; each side's lower net score counts on every hole. Recommended allowance 90%." : "Singles: one golfer against one. Recommended allowance 100%."}</em>
          </>
        ) : (
          <>
            <label className="lgx-f"><span>Weekly finish points (1st, 2nd, …)</span><input className="lgx-in" value={f.points} onChange={(e) => set("points", e.target.value)} inputMode="numeric" /></label>
            <label className="lgx-f"><span>Points for other finishes</span><input className="lgx-in" type="number" min={0} step="0.5" value={f.participation} onChange={(e) => set("participation", e.target.value)} /></label>
          </>
        )}
        <label className="lgx-f"><span>Drop worst weeks</span><input className="lgx-in" type="number" min={0} max={20} value={f.dropWorst} onChange={(e) => set("dropWorst", e.target.value)} /></label>
        <div className="lgx-f"><span id="lgx-flm">Flights</span>
          <div className="lgx-seg" role="radiogroup" aria-labelledby="lgx-flm">
            {([["none", "None"], ["bands", "By handicap"], ["manual", "Manual"]] as const).map(([k, lab]) => <button key={k} role="radio" aria-checked={f.flightMode === k} className={f.flightMode === k ? "on" : ""} onClick={() => set("flightMode", k)}>{lab}</button>)}
          </div>
        </div>
        {f.flightMode !== "none" && (
          <div className="lgx-bands">
            {f.bands.map((b, i) => (
              <div className="lgx-band" key={i}>
                <input className="lgx-in sm" aria-label={`Flight ${i + 1} name`} value={b.name} maxLength={12} onChange={(e) => set("bands", f.bands.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                {f.flightMode === "bands" && (i < f.bands.length - 1
                  ? <label className="lgx-band-max"><span>up to index</span><input className="lgx-in sm" aria-label={`Flight ${b.name} maximum index`} inputMode="decimal" value={b.max} onChange={(e) => set("bands", f.bands.map((x, j) => (j === i ? { ...x, max: e.target.value } : x)))} /></label>
                  : <span className="lgx-band-max">everyone above</span>)}
                {f.bands.length > 1 && <button className="lgx-iconbtn" aria-label={`Remove flight ${b.name}`} onClick={() => set("bands", f.bands.filter((_, j) => j !== i))}><X size={16} /></button>}
              </div>
            ))}
            {f.bands.length < 8 && <button className="lgx-link" onClick={() => set("bands", [...f.bands, { name: String.fromCharCode(65 + f.bands.length), max: "" }])}><Plus size={14} /> Add flight</button>}
          </div>
        )}
        <fieldset className="lgx-group">
          <legend>Handicaps &amp; flights</legend>
          <Choice id="lgx-hb" label="Handicap used each week" value={f.hcpBasis} onChange={(v) => set("hcpBasis", v)} options={[
            { id: "day", title: "Index on the day of play", desc: "Each week uses the golfer's index on the day the week is played.", def: true },
            { id: "season", title: "Locked at season start", desc: "Each golfer plays the whole season off the index they had at their first week." },
          ]} />
          {f.flightMode === "bands" && (
            <Choice id="lgx-fb" label="Flights" value={f.flightBasis} onChange={(v) => set("flightBasis", v)} options={[
              { id: "fixed", title: "Fixed for the season", desc: "Set from each golfer's index when the first week is played, then they stay put. Move a golfer from the roster.", def: true },
              { id: "weekly", title: "Re-flight each week", desc: "Flights are redrawn every week from the handicap used that week." },
            ]} />
          )}
          {f.flightMode === "manual" && <em className="lgx-fhelp">Manual flights stay where you put them for the season. Move a golfer from the roster.</em>}
          {season && hasLocked && season.flightMode === "bands" && flightBasisOf(season) === "fixed" && f.flightMode === "bands" && f.flightBasis === "fixed" && (
            <button className="lgx-link" onClick={async () => { if (!confirm("Re-flight everyone from their current handicap? Weeks already played keep their flights.")) return; const e = await act("season.reflight", { seasonId: season.id }); if (e) setErr(e); else onSaved(season.id); }}><RefreshCw size={14} /> Re-flight everyone now</button>
          )}
          <em className="lgx-fhelp">Weeks already played never change, and a finalized week keeps the scoring rules it was finalized with.</em>
        </fieldset>
        <div className="lgx-f"><span id="lgx-subc">Substitute results</span>
          <div className="lgx-seg" role="radiogroup" aria-labelledby="lgx-subc">
            <button role="radio" aria-checked={f.subsCount} className={f.subsCount ? "on" : ""} onClick={() => set("subsCount", true)}>Count for the member</button>
            <button role="radio" aria-checked={!f.subsCount} className={!f.subsCount ? "on" : ""} onClick={() => set("subsCount", false)}>Don't count</button>
          </div>
        </div>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cp-foot"><button className="ag-cancel" onClick={onClose}>Cancel</button><button className="ag-done" disabled={busy} onClick={save}>{season ? "Save season" : "Create season"}</button></div>
        {season && <button className="lgx-link danger" onClick={async () => { const reason = (prompt(`Delete ${season.name} with all its events and results? Give the reason (kept in the league's history).`) || "").trim(); if (!reason) return; const e = await act("season.delete", { seasonId: season.id, reason }); if (e) setErr(e); else onSaved(); }}><Trash2 size={14} /> Delete season</button>}
      </div>
    </Sheet>
  );
}

// A compact radio list for settings whose choices need a sentence of explanation.
function Choice({ id, label, value, options, onChange }: { id: string; label: string; value: string; options: { id: string; title: string; desc: string; def?: boolean }[]; onChange: (v: string) => void }) {
  return (
    <div className="lgx-f"><span id={id}>{label}</span>
      <div className="lgx-opts" role="radiogroup" aria-labelledby={id}>
        {options.map((o) => (
          <button key={o.id} role="radio" aria-checked={value === o.id} className={`lgx-opt${value === o.id ? " on" : ""}`} onClick={() => onChange(o.id)} aria-describedby={`${id}-${o.id}`}>
            <span className="lgx-opt-dot" aria-hidden="true" />
            <span className="lgx-opt-body"><b>{o.title}{o.def && <i> · Default</i>}</b><em id={`${id}-${o.id}`}>{o.desc}</em></span>
          </button>
        ))}
      </div>
    </div>
  );
}

function EventSheet({ season, ev, onClose, act }: { season: Season; ev?: LeagueEvent; onClose: () => void; act: (op: string, b: any) => Promise<string> }) {
  const today = localDateOf(Date.now());
  const [date, setDate] = useState(ev?.date || (today >= season.start && today <= season.end ? today : season.start));
  const [holes, setHoles] = useState<9 | 18>(ev?.holes || 18);
  const [name, setName] = useState(ev?.name || "");
  const [course, setCourse] = useState<any>(ev?.course || null);
  const [picker, setPicker] = useState(false);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const onPick = (p: CoursePick) => { setCourse({ id: p.id, name: p.name, where: p.where, teeName: p.teeName || null, layout: p.layout, holeNums: p.holeNums, pars: p.pars, si: p.si, yards: p.yards, rating: p.rating ?? null, slope: p.slope ?? null }); setHoles(p.holes === 9 ? 9 : 18); };
  const save = async () => { setBusy(true); setErr(""); const e = await act("event.save", { event: { id: ev?.id, seasonId: season.id, date, holes, name, course }, ...(ev ? { ifRev: ev.rev ?? 0 } : {}) }); setBusy(false); if (e) setErr(e); else onClose(); };
  return (
    <>
      <Sheet title={ev ? "Edit event" : "Add event"} onClose={onClose}>
        <div className="lgx-form">
          <label className="lgx-f"><span>Date</span><input className="lgx-in" type="date" min={season.start} max={season.end} value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <div className="lgx-f"><span>Course and tees</span>
            <button className="lgx-pick" onClick={() => setPicker(true)}>
              <MapPin size={16} />
              <span>{course ? <>{course.name}<em>{[course.teeName && `${course.teeName} tees`, course.layout === "front9" ? "Front 9" : course.layout === "back9" ? "Back 9" : null, course.holeNums?.length ? `${course.holeNums.length} holes` : null].filter(Boolean).join(" · ") || "Unmatched course"}</em></> : "Choose course"}</span>
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="lgx-f"><span id="lgx-hl">Holes</span>
            <div className="lgx-seg" role="radiogroup" aria-labelledby="lgx-hl">
              {([18, 9] as const).map((h) => <button key={h} role="radio" aria-checked={holes === h} className={holes === h ? "on" : ""} onClick={() => setHoles(h)}>{h} holes</button>)}
            </div>
          </div>
          <label className="lgx-f"><span>Name (optional)</span><input className="lgx-in" value={name} maxLength={60} placeholder="e.g. Week 4" onChange={(e) => setName(e.target.value)} /></label>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="cp-foot"><button className="ag-cancel" onClick={onClose}>Cancel</button><button className="ag-done" disabled={busy} onClick={save}>{ev ? "Save event" : "Add event"}</button></div>
        </div>
      </Sheet>
      <CoursePicker open={picker} onClose={() => setPicker(false)} onPick={onPick} defaultHoles={holes} initialQuery={course?.name || ""} />
    </>
  );
}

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
    if (add?.length) { reason = (prompt(`File this card anyway (${add.map(ovLabel).join(", ")})? Give the reason (kept in the week's history).`) || "").trim(); if (!reason) { setBusy(false); return; } }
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
      <p className="lgx-help">Enter the round code from the round's share screen. Cards are checked against this week (course, holes, date); cards GS2 can't verify come back for you to confirm.</p>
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
      <p className="lgx-help">A substitute plays for one member this week. Their card is filed under that member; whether it earns points follows the season setting.</p>
      {ev.subs.length > 0 && (
        <div className="lgx-sublist">
          {ev.subs.map((s) => (
            <div className="lgx-subrow" key={s.memberId}>
              <span><b>{s.name}</b> for {nameOf(s.memberId)}<em>Index {fmtHcp(s.hcp)}</em></span>
              <button className="lgx-iconbtn" aria-label={`Remove substitute ${s.name}`} onClick={async () => { let reason = ""; if (ev.results?.[s.memberId]?.isSub || (ev as any).pending?.[s.memberId]?.isSub) { reason = (prompt(`${s.name} already has a card this week. Give the reason for removing them (kept in the week's history).`) || "").trim(); if (!reason) return; } const e = await act("sub.clear", { eventId: ev.id, memberId: s.memberId, ifRev: ev.rev ?? 0, reason }); if (e) setErr(e); }}><X size={16} /></button>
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
        {m.hcpSource === "gs2" && <p className="lgx-help left">Current index came from the golfer's GS2 handicap when they joined. Saving a new value makes it a league index.</p>}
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
              <div className="qrwrap lgx-qr" role="img" aria-label="Invite QR code"><QRCodeSVG value={inviteUrl(code, invite.code)} size={152} bgColor="#ffffff" fgColor="#0f5a37" level="M" marginSize={2} /></div>
              <div className="lgx-invite-code" aria-label={`Invite code ${invite.code}`}>{invite.code.replace(/(.{4})(?=.)/g, "$1 ")}</div>
              <button className="ag-done lgx-full" onClick={() => { navigator.clipboard?.writeText(inviteUrl(code, invite.code)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); }).catch(() => {}); }}><Link2 size={15} /> {copied ? "Copied" : "Copy invite link"}</button>
              <p className="lgx-help left">Works once, for {m.name} only, until {new Date(invite.expires).toLocaleDateString("en-US", { month: "short", day: "numeric" })}.{m.linked ? " Using it signs out the device currently linked." : ""}</p>
            </div>
          ) : (
            <>
              <p className="lgx-help left">{m.linked ? `${m.name} is linked${m.account ? " to a GS2 account" : " on a device"}. A new invite moves the spot to another phone.` : `${m.name} hasn't linked a phone yet. Send an invite link or let them scan the QR code — no account needed.`}</p>
              <button className="lgx-btn" onClick={async () => { const r = await actFull("member.invite", { memberId: m.id }); if (r?.ok && r.claim) setInvite(r.claim); else setErr(r?.error || "Couldn't create the invite."); }}><Link2 size={15} /> {m.linked ? "New invite link" : "Create invite link"}</button>
            </>
          )}
          {m.linked && <button className="lgx-link" onClick={async () => { if (!confirm(`Sign ${m.name}'s device out of this league? They can rejoin with a new invite link.`)) return; const e = await act("member.unlink", { memberId: m.id }); if (e) setErr(e); }}>Sign out their device</button>}
        </div>
        <button className="lgx-link danger" onClick={async () => { if (!confirm(`Remove ${m.name} from the roster? Their past results stay in the standings.`)) return; const e = await act("member.remove", { memberId: m.id }); if (e) setErr(e); else onClose(); }}><Trash2 size={14} /> Remove from roster</button>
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
    if (errs.length) alert(errs.join("\n"));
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
