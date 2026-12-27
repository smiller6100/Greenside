import { useState, useMemo, useEffect, useRef, lazy, Suspense } from "react";
import { eligibleForHandicapInput } from "../lib/history"; // the same rounds My stats counts
import { adviceRestricted } from "../lib/adviceRule";
import { askConfirm } from "../components/ui/ask9"; // GAP-4c
import DeleteComp from "../components/ui/DeleteComp"; // P15-E
import { HeldRoundScores } from "../components/HeldScores"; // changes a closed round could not take
import { SEAT_UNCONFIRMED } from "../lib/heldScores";
import TestClubOnly from "../components/TestClubOnly"; // GAP-4a
import { Minus, Plus, Crown, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, Trophy, ClipboardList, Copy, Check, X, Home, Settings, MapPin, Users, Share2, MessageCircle, Send, Wallet, Target, Camera, RefreshCw, QrCode, Lock } from "lucide-react";
import { Flag as R8Flag, LogOut as R8LogOut } from "lucide-react"; // ROUND8 (#11) tab icons
import { QRCodeSVG } from "qrcode.react";
import { InvitePanel } from "../components/invite/InvitePanel"; // P13-H
import { LogoMark } from "../components/Logo";
import GsLoading from "../components/GsLoading"; // LOAD9
import { warmHoleMap, preconnectImagery, preloadHoleMap } from "../lib/mapWarm"; // LOAD9
import { pushRoundIfChanged } from "../lib/pushDurable"; // LOAD9
import { whenIdle } from "../lib/lazyScreen"; // LOAD9
import ScorePad from "../components/ScorePad";
import ScoreEditor, { type OpState, type EditorIssue } from "../components/ScoreEditor";
import FairwayPick from "../components/FairwayPick";   // STATS9
import { fairwayOf, firWire, fairwayLabel } from "../lib/fairway";
import type { OutboxEntry } from "../lib/outbox";
import { validHoleStat, statIssueOf } from "../lib/statValidity";   // WS-SV
import { fixActionsFor, integrityWhy, statLockReason } from "../lib/statFix";    // WS-SV
import { puttsCap, strokesBlock } from "../lib/dockGuard";    // SV2

// A1 — plain-language labels for an outbox op shown in the editor's issue list and the review bar.
const opWhat = (e: OutboxEntry) => e.kind === "stat" ? (e.key === "putts" ? "Putts" : "Fairway") : e.kind === "teamScore" ? "Team score" : "Strokes";
const opVal = (e: { kind: string; key?: string; value: any }) => e.kind === "clear" || e.value == null ? "—" : e.kind === "stat" && e.key === "fir" ? fairwayLabel(e.value === true ? "hit" : e.value === "L" ? "left" : e.value === "R" ? "right" : "miss") : String(e.value);
const roundRejectWhy = (r?: string) => r === "forbidden" ? "you can't change this golfer's card" : r === "bad-strokes" ? "invalid score" : r === "no-player" ? "player not in round" : r === "putts-exceed" ? "putts can't be more than strokes" : r === "strokes-below-putts" ? "strokes can't be fewer than the putts recorded" : r === "stat-owner" ? "only the golfer (or an organizer) can change a stat they recorded" : "the round didn't accept it";
// MapLibre is heavy, so the satellite view is split into its own chunk and only
// downloaded when a player actually opens a hole map.
import { useRound } from "../lib/useRound";
import { intentOfEntry, pickWhat, pickWhy, pickRetryable } from "../lib/pickQueue";
import { outingGroupLimit, outingGroupOpen } from "../lib/outingGroups";
import { pushRoundNow, getAccount } from "../lib/account"; // LOAD9: routine pushes go through lib/pushDurable; STATS9: End round pushes now
import { validateFixForShot } from "../lib/useShotTracking";
import HoleExperience from "../components/hole/HoleExperience";
import { useFocusReturn } from "../components/hole/useHoleViewport";
import { useHoleGeometry } from "../components/hole/useHoleGeometry";
import { useHoleNav } from "../components/hole/useHoleNav";
import { useHoleGps } from "../components/hole/useHoleGps";
import type { HoleFormatAdapter } from "../components/hole/types";
import Scorecard, { ScorecardStats } from "../components/Scorecard";
import { dispDist, dispUnit } from "../lib/prefs";
import { getLeagues, submitRoundToLeague, fetchReadiness } from "../lib/leagues";
import LeagueReadiness from "../components/LeagueReadiness"; // LGCID
import { useTourMatchHead } from "../components/tournament/useTourMatchHead"; // T6 — live match line in the totals card
import { resumeHoleIdx } from "../lib/resumeHole"; // OWNER5B (PREMIUM #10)
import TourJoinSheet from "../components/tournament/TourJoinSheet"; // OWNER5B (TOUR7)
import { Sheet } from "../components/ui/Sheet"; // MODAL9
import { useOverlay } from "../lib/overlay9"; // MODAL9
import { markLeagueFiled } from "../lib/homeResume"; // ROUND8 (#27)
import LeagueRoundLink from "../components/league/dash/LeagueRoundLink"; // LGDASH9
import TourEventLink from "../components/tournament/TourEventLink"; // ROUND8 — the one return path to the event
import GameBoard from "../components/games/GameBoard"; // GAMES9
import GamesField from "../components/games/GamesField"; // GAMES9
import { roundBoards, gamesFromRound, payloadFromGames, type RoundGames } from "../lib/games/round"; // GAMES9
import { estimateHandicap, roundDiffs, computeStandings, computeGames, computeTeams, computeFieldSkins, popsOn, playerHole, toParClass, fmtToPar, holesUp, sixesSegs, scoreTone, FORMAT_DEFS, HCP_DEFS, GAME_DEFS, computeMoney, netFromGames, settleUp } from "../lib/golf";
import { playerCardLabel } from "../lib/teeCat";
import RoundHandicaps, { HcpRows, hcpChanges, hcpDraft } from "../components/RoundHandicaps";
import { hcpFields, hcpUnset } from "../lib/hcp";

const FORMAT_LABELS: Record<string, string> = { net: "Net", gross: "Gross", stableford: "Stableford", chicago: "Chicago", skins: "Skins", card: "Full card", games: "Games", teams: "Teams" };

const GROUP_COLORS = ["#e8833a", "#1f9d6b", "#d24b6a", "#8b5cf6", "#0ea5a4", "#d4a017", "#2563eb", "#db2777", "#65a30d", "#c2410c"];

// Resize an uploaded logo to a small PNG data URL (keeps transparency, stays out of the live state).
// Workstream G — only PNG, JPEG and WebP photos are taken (an SVG can carry script and is refused here and by the
// server), the source file is capped, and the result is re-encoded on a canvas (which drops any metadata) and stepped
// down in size until it fits the server's per-logo limit.
import { fileToPngDataUrl, SPONSOR_ERR } from "../lib/logoFile"; // GAP3: shared with the staff branding sheet

export default function Round({ code, joinGroup: joinGroupIn }: { code: string; joinGroup?: string | null }) {
  // Identity is read first so it can be handed to the live hook for server-side scoping.
  const [me, setMe] = useState<string | null>(() => localStorage.getItem(`gs:me:${code}`));
  const [claimed, setClaimed] = useState(() => localStorage.getItem(`gs:claimed:${code}`) === "1");
  const isCreator = localStorage.getItem(`gs:creator:${code}`) === "1";
  const adminToken = localStorage.getItem(`gs:admin:${code}`) || "";
  const isAdmin = !!adminToken || isCreator;
  const { state, connected, missing, testOnly, dismissNotStored, discardHeld, joinRefused, positions, syncInfo, sendScore, sendClear, sendWolfPick, sendBbb, sendPress, sendSixesMode, sendAddPlayer, sendTeamScore, sendTeamMode, sendDeleteGroup, sendRemovePlayer, sendSetRules, sendSetHcps, sendShareStart, sendPos, sendPosClear, sendEndPositions, shareStatus, sendChat, sendStat, sendContest, keepMine, useServer, discardRejected, retryRejected, dismissPick, retryPick, dismissPickStoreError, liveBlocked, clearLiveBlocked, cellStatus, sendTeamClear, cellBasis, cellAckedRev, sendUndo } = useRound(code, me, adminToken);
  // A refused self-join: the seat taken on this screen is given back and the join sheet returns with the reason.
  const [joinErr, setJoinErr] = useState("");
  useEffect(() => {
    if (!joinRefused) return;
    try { localStorage.removeItem(`gs:me:${code}`); localStorage.removeItem(`gs:claimed:${code}`); } catch { /* */ }
    setMe(null); setClaimed(false);
    setJoinErr(joinRefused.reason === "no-such-group" ? "That foursome is not part of this outing. Pick another." : "This outing's groups are set by the club, so you were not added. Find your name to check in with your group.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinRefused]);
  // Tournament one-tap start/resume (#/t/CODE) opens straight onto MY scorecard (one-shot flag, set by playTournament).
  // The flag is only READ while rendering and is cleared once this screen is on the page. Clearing it inside the
  // initializer lost it whenever React started this render twice (a first pass interrupted on a busy device is thrown
  // away and run again): the second pass found no flag and the golfer landed on the Leaderboard instead of the scorecard.
  const [tab, setTab] = useState<"board" | "score">(() => { try { if (sessionStorage.getItem(`gs:openScore:${code}`)) return "score"; } catch { /* */ } return "board"; });
  useEffect(() => { try { sessionStorage.removeItem(`gs:openScore:${code}`); } catch { /* */ } }, [code]);
  // LOAD9 — the hole map's code and the imagery connection start now (after this first render), overlapping the socket
  // connect, rather than only once the hole view renders. Opening on the Leaderboard only DOWNLOADS the map code at idle
  // time (no evaluation: that cost the leaderboard up to 0.5 s of main thread on a mid-range phone).
  useEffect(() => { preconnectImagery(); if (tab === "score") warmHoleMap(); else return whenIdle(preloadHoleMap); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [view, setView] = useState("net"); // a scoring format (leaderboard side)
  const [scView, setScView] = useState<"hole" | "card" | "games">("hole"); // scorecard side
  const [playKept, setPlayKept] = useState(false); // LOAD9 — Play has been opened: its hole view stays mounted (parked) under the Leaderboard
  useEffect(() => { if (tab === "score") setPlayKept(true); }, [tab]);
  const [holeIdx, setHoleIdx] = useState(0);
  // OWNER-3 — the shared ScoreEditor target. `seq` = sequential personal entry (own ball, hole not yet scored
  // when opened) → "Save & next hole"; otherwise an isolated correction → "Done". `from` keeps the hole view in
  // step when advancing from the hole view.
  const [editCell, setEditCell] = useState<{ pid: string; hole: number; seq?: boolean; from?: "hole" | "card" } | null>(null);
  const editOpenerRef = useRef<HTMLElement | null>(null); // 2C — element to restore focus to when the edit dialog closes
  const openEditCell = (pid: string, hole: number, from: "hole" | "card" = "card") => { try { editOpenerRef.current = (document.activeElement as HTMLElement) || null; } catch { editOpenerRef.current = null; } const has = state?.scores?.[pid]?.[hole] != null; setEditCell({ pid, hole, seq: pid === me && !has, from }); };
  // WS-H — the card cell that opened the editor can be re-rendered while the editor is open (the scorecard
  // re-keys on a score change), leaving the remembered node detached and focus on <body>. Fall back to the SAME
  // cell by its stable data-cell key, so keyboard/screen-reader users always land back where they were.
  const closeEditCell = () => { setEditCell(null); const el = editOpenerRef.current; editOpenerRef.current = null; const key = el?.getAttribute?.("data-cell"); setTimeout(() => { try { const target = el && document.contains(el) ? el : key ? document.querySelector<HTMLElement>(`.scard-tap[data-cell="${key}"]`) : null; target?.focus(); } catch { /* */ } }, 0); };
  const [svNote, setSvNote] = useState<{ pid: string; hole: number; text: string } | null>(null);   // SV2 — no-map stepper refusal, inline
  const [trackStats, setTrackStats] = useState(() => { try { return localStorage.getItem("gs:trackStats") !== "0"; } catch { return true; } });
  const toggleStats = () => setTrackStats((v) => { const n = !v; try { localStorage.setItem("gs:trackStats", n ? "1" : "0"); } catch { /* */ } return n; });
  // Shot tracking lives in the shared hole experience (useHoleShots); the storage key stays identity-scoped
  // (account if signed in, else this round's player) + round, exactly as before.
  const shotIdentity = getAccount()?.id || me || "guest";
  const [contestVal, setContestVal] = useState("");
  // OWNER-3: the outing Long drive / Closest-to-pin entry lives behind the hole's gear menu (a compact sheet), never
  // as a card under the map — the hole surface stays identical to everyday play.
  const [contestOpen, setContestOpen] = useState(false);
  useEffect(() => { setContestOpen(false); }, [holeIdx]);
  const lastCloudPush = useRef(0);
  const [leagueSheet, setLeagueSheet] = useState(false);
  const [leagueDone, setLeagueDone] = useState<string[]>([]); // leagues this card was filed with while the sheet is open
  const [leagueMsg, setLeagueMsg] = useState("");
  const [leagueReady, setLeagueReady] = useState<any>(null); const [leagueAck, setLeagueAck] = useState(""); // LGCID
  // Sponsor logos (outing, admin-managed). Kept in a separate store, not the live round state.
  const [sponsors, setSponsors] = useState<any>({ title: "", banner: null, holes: {} });
  const [sponsorsOpen, setSponsorsOpen] = useState(false);
  const [spHole, setSpHole] = useState(1);
  const [spName, setSpName] = useState("");
  const [spImg, setSpImg] = useState("");
  const spFileIn = useRef<HTMLInputElement>(null);
  const spTarget = useRef<"banner" | "hole">("hole");
  // PERF8 — sponsors exist only on outings (the only place they can be managed), so an everyday round no longer
  // spends a request on them: fetched once the round state says it is an outing.
  const isOuting = !!state?.outing;
  useEffect(() => { if (!isOuting) return; fetch(`/api/round/${code}/sponsors`).then((r) => r.json()).then((d: any) => { if (d && (d.holes || d.banner !== undefined)) setSponsors({ title: typeof d.title === "string" ? d.title : "", banner: d.banner || null, holes: d.holes || {} }); }).catch(() => {}); }, [code, isOuting]);

  // ---- Desktop keyboard map (C): fast, mouse-free score entry on the Hole view. It mirrors the on-screen
  // ScorePad exactly — it never does anything the buttons can't, and it defers to the SAME durable send path
  // (sendScore / sendTeamScore / clear), so conflict-gating, undo and offline behaviour are identical. Ignored
  // while typing in a field or when an edit popover/dialog is open. 1–9/0 enter a score (two-digit within a
  // brief window for 10+), + / = / ↑ and − / ↓ adjust by one, Backspace/Delete/C clear, [ ] (or , .) change
  // holes. Installed ONCE at mount — before any early return — so hook order is stable regardless of loading
  // state; it reads the live hole/round through kbRef (refreshed every full render). The visible hint below
  // the cards documents the map for desktop users.
  const kbRef = useRef<any>(null);
  // The digit buffer captures its full target (round, subject, hole) at the FIRST keystroke (Correction 2),
  // so a delayed multi-digit commit always lands on the hole/golfer it was typed for — never redirected by a
  // hole change, player switch or view change during the commit window.
  const kbBufRef = useRef<{ digits: string; t: ReturnType<typeof setTimeout> | null; ctx: any }>({ digits: "", t: null, ctx: null });
  useEffect(() => {
    const commit = () => {
      const b = kbBufRef.current;
      if (b.t) { clearTimeout(b.t); b.t = null; }
      const n = parseInt(b.digits, 10); const ctx = b.ctx; b.digits = ""; b.ctx = null;
      if (!ctx || !Number.isFinite(n) || n < 1) return;
      const v = Math.max(1, Math.min(30, n));            // keyboard entry stays in the 1–30 scoring range
      if (ctx.scramble) sendTeamScore(ctx.g, ctx.holeNum, v); else if (ctx.me) sendScore(ctx.me, ctx.holeNum, v);
    };
    const cancelBuffer = () => { const b = kbBufRef.current; if (b.t) { clearTimeout(b.t); b.t = null; } b.digits = ""; b.ctx = null; };
    const onKey = (e: KeyboardEvent) => {
      const s = kbRef.current;
      // Only on the scoring Hole view of this round, with a scoring subject; never on the Leaderboard tab,
      // the Full Card / Games sub-views, or any other screen.
      if (!s || s.tab !== "score" || s.scView !== "hole" || (!s.scramble && !s.me)) { cancelBuffer(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null; const tag = el?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable) return;
      if (document.querySelector(".cellcard, [role=dialog]")) { cancelBuffer(); return; }   // a dialog owns the keyboard
      const k = e.key;
      // Never intercept activation keys (Enter / Space) when a real control is focused — let the button, link
      // or tab the golfer tabbed to activate normally. Flush any pending score first so it isn't lost.
      const interactive = !!el && (tag === "BUTTON" || tag === "A" || el.getAttribute?.("role") === "button" || el.hasAttribute?.("tabindex"));
      if (interactive && (k === "Enter" || k === " " || k === "Spacebar")) { commit(); return; }
      const adj = (d: number) => {   // adjust acts immediately on the CURRENT hole/subject, clamped to 1–30
        if (s.scramble) { const cur = (s.teamScores?.[s.g] || {})[s.holeNum]; sendTeamScore(s.g, s.holeNum, Math.max(1, Math.min(30, (cur ?? s.par) + d))); }
        else { const cur = (s.scores?.[s.me] || {})[s.holeNum]; sendScore(s.me, s.holeNum, Math.max(1, Math.min(30, (cur ?? s.par) + d))); }
      };
      const clear = () => { if (s.scramble) sendTeamClear(s.g, s.holeNum); else sendClear(s.me, s.holeNum); };
      if (/^[0-9]$/.test(k)) {
        const b = kbBufRef.current;
        if (!b.ctx) b.ctx = { scramble: s.scramble, g: s.g, me: s.me, holeNum: s.holeNum, par: s.par };   // bind to THIS hole/subject
        b.digits = (b.digits + k).slice(-2);
        if (b.t) clearTimeout(b.t);
        const ext = b.digits.length === 1 && (b.digits === "1" || b.digits === "2" || b.digits === "3");
        b.t = setTimeout(commit, ext ? 650 : 240);
        e.preventDefault(); return;
      }
      if (k === "Enter") { commit(); e.preventDefault(); return; }
      if (k === "+" || k === "=" || k === "ArrowUp") { commit(); adj(1); e.preventDefault(); return; }
      if (k === "-" || k === "_" || k === "ArrowDown") { commit(); adj(-1); e.preventDefault(); return; }
      if (k === "Backspace" || k === "Delete" || k === "c" || k === "C") { cancelBuffer(); clear(); e.preventDefault(); return; }
      // Hole navigation flushes the buffer to its captured hole FIRST, then moves — the score can never bleed
      // onto the hole navigated to.
      if (k === "[" || k === "," || k === "p" || k === "P") { commit(); hnavRef.current.prev(); e.preventDefault(); return; } // WS-T5 play order
      if (k === "]" || k === "." || k === "n" || k === "N") { commit(); hnavRef.current.next(); e.preventDefault(); return; }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); const b = kbBufRef.current; if (b.t) clearTimeout(b.t); };
  }, []);  // eslint-disable-line react-hooks/exhaustive-deps

  const [spErr, setSpErr] = useState("");
  const spSeq = useRef(0);
  const saveSponsors = async (next: any) => {
    const prev = sponsors, seq = ++spSeq.current;
    setSponsors(next); setSpErr("");
    // Workstream G — the server validates the branding; a refusal is shown and the screen goes back to what is stored.
    try {
      const r = await fetch(`/api/round/${code}/sponsors`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: adminToken, sponsors: next }) });
      if (seq !== spSeq.current) return;                       // a newer edit is already on its way
      if (r.ok) return;
      const d: any = await r.json().catch(() => null);
      setSponsors(prev); setSpErr(SPONSOR_ERR[r.status === 401 ? "denied" : (d && d.error) || "bad-shape"] || SPONSOR_ERR["bad-shape"]);
    } catch { if (seq === spSeq.current) setSpErr(SPONSOR_ERR.offline); }
  };
  const pickSpImg = (target: "banner" | "hole") => { spTarget.current = target; spFileIn.current?.click(); };
  const onSpFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (!f) return;
    try { setSpErr(""); const url = await fileToPngDataUrl(f); if (spTarget.current === "banner") saveSponsors({ ...sponsors, banner: { name: sponsors.banner?.name || "", img: url } }); else setSpImg(url); } catch (er: any) { setSpErr(SPONSOR_ERR[er?.message] || SPONSOR_ERR["logo-type"]); }
    if (spFileIn.current) spFileIn.current.value = "";
  };
  const addHoleSponsor = () => { if (!spName && !spImg) return; saveSponsors({ ...sponsors, holes: { ...sponsors.holes, [spHole]: { name: spName, img: spImg } } }); setSpName(""); setSpImg(""); };
  const removeHoleSponsor = (h: number) => { const holes = { ...sponsors.holes }; delete holes[h]; saveSponsors({ ...sponsors, holes }); };
  const submitLeague = async (leagueCode: string, ack = false) => {
    if (!computeStandings(state, "net").some((s: any) => s.thru > 0)) { setLeagueMsg("No scores to submit yet."); return; }
    // Integrity 3: the league files the round's AUTHORITATIVE card, so never submit while this phone still holds
    // scores the round hasn't accepted (the card would be filed without them) or unresolved conflicts/rejections.
    const unsynced = syncInfo?.pending || 0, unresolved = (syncInfo?.conflicts?.length || 0) + (syncInfo?.rejections?.length || 0);
    if (unsynced > 0) { setLeagueMsg(`${unsynced} score${unsynced === 1 ? " hasn't" : "s haven't"} reached the round yet. Submit once they sync${connected ? "" : " (you're offline)"}.`); return; }
    if (unresolved > 0) { setLeagueMsg("Resolve the scores marked Review or Fix on the card first."); return; }
    setLeagueMsg("Submitting…");
    const res = await submitRoundToLeague(leagueCode, code, state?.createdAt || Date.now(), { ack, eventId: lgStart?.code === leagueCode ? lgStart.eventId : null }); // the server reads this round's own scores (LGDASH9: + its league week)
    setLeagueMsg(res.message);
    if (res.readiness) setLeagueReady(res.readiness); setLeagueAck(res.canAck ? leagueCode : ""); // LGCID
    if (res.ok && !res.partial) { setLeagueDone((d) => (d.includes(leagueCode) ? d : [...d, leagueCode])); setLgFiled(true); }
    if (res.ok && !res.partial) markLeagueFiled(code); // ROUND8 (#27) — Home stops offering a filed card
    // A card filed with the league is a finished round in the golfer's own history: it shows its score, not
    // "In progress / Discard round". (The day it was played is kept; the round can still be opened and corrected.)
    if (res.ok && !res.partial) { try { const list = JSON.parse(localStorage.getItem("gs:rounds") || "[]"); const i = list.findIndex((r: any) => r.code === code); if (i >= 0 && !list[i].endedAt) { list[i].endedAt = Date.now(); list[i].savedAt = Math.max(Date.now(), Number(list[i].savedAt) || 0); localStorage.setItem("gs:rounds", JSON.stringify(list)); pushRoundNow(list[i]); } } catch { /* the record is written again on the next state */ } }
    if (res.ok && !res.partial) setTimeout(() => { setLeagueSheet(false); setLeagueMsg(""); }, 2600); // WS-LG: keep "Not filed yet" reasons on screen
  };
  // LGDASH9 — a round started from a league week files to THAT league and week only; the dashboard's "Submit my card"
  // opens this sheet directly (gs:lgSubmit:<code>), so filing keeps this phone's outbox check and LGCID readiness.
  const lgStart: { code: string; eventId: string } | null = (state as any)?.lgStart?.code ? (state as any).lgStart : null;
  const lgList = () => getLeagues().filter((l) => !lgStart || l.code === lgStart.code);
  const [lgFiled, setLgFiled] = useState(() => { try { return localStorage.getItem(`gs:leagueFiled:${code}`) === "1"; } catch { return false; } });
  const openLeagueSheet = () => { setLeagueSheet(true); setLeagueDone([]); setLeagueReady(null); setLeagueAck(""); const l0 = lgList()[0]; if (l0) fetchReadiness(l0.code, code).then(setLeagueReady); };
  useEffect(() => { if (!state) return; try { if (sessionStorage.getItem(`gs:lgSubmit:${code}`)) { sessionStorage.removeItem(`gs:lgSubmit:${code}`); openLeagueSheet(); } } catch { /* */ } /* eslint-disable-next-line */ }, [!!state, code]);
  const [grp, setGrp] = useState<string | null>(null);
  const [showInvite, setShowInvite] = useState(false);
  // A.3 Phase 3 — the group check-in locator (orgId~pub), stashed when a golfer entered via the check-in
  // QR. Lets the scorecard show a "share with your group" QR that routes others through check-in + access.
  const gciLoc = useMemo(() => { try { const [orgId, pub] = (localStorage.getItem(`gs:gci:${code}`) || "").split("~"); return orgId && pub ? { orgId, pub } : null; } catch { return null; } }, [code]);
  const [editing, setEditing] = useState(false);
  const [edFormats, setEdFormats] = useState<Record<string, boolean>>({});
  const [edGames, setEdGames] = useState<Record<string, boolean>>({});
  const [edHcp, setEdHcp] = useState("perHole");
  const [edPh, setEdPh] = useState<Record<string, string>>({}); // each golfer's handicap in Edit round
  const [hcpOpen, setHcpOpen] = useState(false);
  const [edStakes, setEdStakes] = useState<Record<string, string>>({});
  const [edTeams, setEdTeams] = useState<string[]>([]);
  const [edG, setEdG] = useState<RoundGames | null>(null); // GAMES9 — Edit round's format + side games
  const openEdit = () => {
    if (!state) return;
    setEdFormats({ ...(state.formats as any) });
    setEdGames({ ...((state.games as any) || {}) });
    setEdHcp(state.handicapMode || "perHole"); setEdPh(hcpDraft(state.players));
    const st = (state.stakes as any) || {};
    setEdStakes(Object.fromEntries(Object.entries(st).map(([k, v]) => [k, String(v)])));
    const t = (state.teams as string[]) || [];
    setEdTeams(t.length === 2 ? t : (state.players.slice(0, 2).map((p) => p.id)));
    const g0 = state.outing ? null : gamesFromRound(state);
    edBase.current = JSON.stringify([{ ...(state.formats as any) }, { ...((state.games as any) || {}) }, state.handicapMode || "perHole", Object.fromEntries(Object.entries(st).map(([k, v]) => [k, String(v)])), t.length === 2 ? t : (state.players.slice(0, 2).map((p) => p.id)), g0]); // MODAL9 (+ GAMES9 picker state)
    setEdG(g0); // GAMES9
    setEditing(true);
  };
  const edBase = useRef(""); // MODAL9 — honest unsaved-changes check for the Edit round sheet
  const toggleEdTeam = (id: string) => setEdTeams((cur) => {
    if (cur.includes(id)) return cur.filter((x) => x !== id);
    if (cur.length >= 2) return [cur[1], id]; // keep last picked + new, drop oldest
    return [...cur, id];
  });
  const saveEdit = () => {
    if (!Object.values(edFormats).some(Boolean)) return; // keep at least one format
    const stakes: Record<string, number> = {};
    for (const [k, v] of Object.entries(edStakes)) { const num = parseFloat(v); if (isFinite(num) && num > 0) stakes[k] = num; }
    const g9 = edG && !state?.outing ? payloadFromGames(edG, (state as any) || {}) : null; // GAMES9
    // No connection: nothing is sent and the sheet stays open with the golfer's changes (the notice says why).
    if (!sendSetRules(adminToken, { handicapMode: edHcp, formats: g9 ? g9.formats : edFormats, games: state?.outing ? undefined : (g9 ? g9.games : edGames), stakes, teams: edTeams.length === 2 ? edTeams : [],
      ...(g9 ? { gameId: g9.gameId, gameConfig: g9.gameConfig, sideGames: g9.sideGames } : {}) } as any)) return;
    if (state && !state.outing) { const c = hcpChanges(state.players, edPh).filter(([, h]) => h == null || (h >= 0 && h <= 54)); if (c.length) sendSetHcps(adminToken, c); }
    setEditing(false);
  };
  const editFlag = useRef(false);
  useEffect(() => {
    if (state && !editFlag.current && sessionStorage.getItem("gs:editOnOpen") === code) {
      editFlag.current = true; sessionStorage.removeItem("gs:editOnOpen");
      if (!state.outing || isAdmin) openEdit();
    }
  }, [state]);
  const [copied, setCopied] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // B3 — invite-at-setup: when a round is started from the setup form with "invite others", open the invite
  // sheet (QR + code + link) first thing, so inviting is part of starting the round.
  const [inviteOpen, setInviteOpen] = useState(false);
  const inviteFlag = useRef(false);
  useEffect(() => {
    if (state && !inviteFlag.current && sessionStorage.getItem("gs:inviteOnOpen") === code) {
      inviteFlag.current = true; sessionStorage.removeItem("gs:inviteOnOpen");
      if (!state.outing) setInviteOpen(true);
    }
  }, [state]);
  // MODAL9 — explicit exits shared by the invite sheet and the leave sheet (never triggered by a plain close).
  const [inviteCancel, setInviteCancel] = useState(false);
  const leaveKeep = () => { location.replace(location.pathname + location.search); };
  const endRoundAndExit = () => { try { sendEndPositions(); } catch { /* */ } try { const raw = localStorage.getItem("gs:rounds"); const list = raw ? JSON.parse(raw) : []; const i = list.findIndex((r: any) => r.code === code); if (i >= 0) { list[i].endedAt = list[i].endedAt || Date.now(); /* P12 §5: re-ending a round opened to correct a score keeps the day it was played */ list[i].savedAt = Math.max(Date.now(), Number(list[i].savedAt) || 0); localStorage.setItem("gs:rounds", JSON.stringify(list)); pushRoundNow(list[i]); /* STATS9 */ } } catch { /* */ } localStorage.setItem(`gs:ended:${code}`, "1"); localStorage.removeItem("gs:lastRound"); localStorage.removeItem("gs:lastRoundName"); location.replace(location.pathname + location.search); };
  // self-join (outings)
  // The join sheet starts from what is known about THIS golfer and invents nothing: the signed-in name (a guest's
  // remembered name), and their own handicap (history estimate, else the index they entered). No handicap known =
  // blank, which is stored as not set: never a made-up figure that would decide a Net result unnoticed.
  const [joinSeed] = useState(() => {
    let name = "", hcp = "";
    try { name = String(getAccount()?.name || localStorage.getItem("gs:selfName") || "").trim().slice(0, 24); } catch { /* */ }
    try { const h = estimateHandicap(roundDiffs(eligibleForHandicapInput(JSON.parse(localStorage.getItem("gs:rounds") || "[]")))); if (h) hcp = String(Math.max(0, Math.round(h.index))); } catch { /* */ }
    if (!hcp) { try { const sd = JSON.parse(localStorage.getItem("gs:hcpSeed") || "null"); if (sd && Number(sd.index) >= 0) hcp = String(Math.round(Number(sd.index))); } catch { /* */ } }
    return { name, hcp };
  });
  const [joinName, setJoinName] = useState(joinSeed.name);
  const [joinHcp, setJoinHcp] = useState(joinSeed.hcp);
  const [pickGroup, setPickGroup] = useState<string>(joinGroupIn || "1");
  const [shareGrp, setShareGrp] = useState(1);
  const [gCopied, setGCopied] = useState(false);
  // satellite map vs. the vector diagram. Defaults to satellite (the premium production experience). A
  // `nomap` flag (query or hash) forces the diagram + ScorePad entry layer — a deterministic, testable
  // presentation of the SAME scoring controls that does NOT replace the satellite experience for real users.
  const [satView, setSatView] = useState(() => { try { return !(location.search + location.hash).includes("nomap"); } catch { return true; } });
  const [share, setShare] = useState(false);
  const shareRef = useRef(false);
  const lastSent = useRef(0);
  const holeNumRef = useRef(1); // current hole #, read by the GPS ping (kept fresh each render)
  // R-SHARED-1 — ONE shared GPS lifecycle (see useGps): battery-aware watch (ambient when the map isn't the
  // focus, paused when backgrounded), validated fixes, original-fix-time freshness, teleport guard, and
  // time-based stale expiry. Everyday golf additionally BROADCASTS the golfer's position to playing partners
  // — that stays here via onFix, because who shares a position is a format concern, not the hole experience.
  const geo = useHoleGps({
    mapVisible: tab === "score" && scView === "hole" && satView,
    sharing: share,
    // Freshness at point of use: only broadcast a CURRENT-quality fix to partners (same rule as shot
    // recording), so a stale/weak fix is never shared as the golfer's live position.
    onFix: (c) => { if (shareRef.current && me && validateFixForShot(c).ok && c.ts - lastSent.current > 4000) { lastSent.current = c.ts; sendPos(me, c.lat, c.lng, c.acc, holeNumRef.current, c.ts); } },
  });
  const gps = geo.gps;
  const toggleGps = () => {
    const wasActive = geo.gpsOn || !!geo.gps;
    geo.toggle();
    if (wasActive) { if (shareRef.current && me) sendPosClear(me); shareRef.current = false; setShare(false); }
  };
  const toggleShare = () => {
    if (share) { shareRef.current = false; setShare(false); if (me) sendPosClear(me); return; }
    shareRef.current = true; setShare(true); lastSent.current = 0;
    if (me) sendShareStart(me); // authorize sharing — server bumps the generation; positions flow once acked
  };
  useEffect(() => () => { if (shareRef.current && me) sendPosClear(me); }, []);
  // Permission revocation or a GPS shutdown (useGps drops gpsOn) must not leave location sharing active —
  // otherwise the UI would still read "sharing" with no live fix behind it. Leaving the round unmounts and
  // clears sharing (above); sharing is scoped to this round's player, so it ends when the round view ends.
  useEffect(() => {
    if (!geo.gpsOn && (share || shareRef.current)) { shareRef.current = false; setShare(false); if (me) sendPosClear(me); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo.gpsOn]);

  // B-4 — Course Intelligence seam (device-local, privacy-safe: hole number + timestamp only, no position,
  // no identity). A lightweight log of when the golfer moved to each hole, capped, so future Course
  // Intelligence can learn pace/timing without any new backend or data collection now. Placed in the top
  // hook block (before any early return) so hook order is stable; reads the current hole from state.
  const curHoleNum = state?.course?.[holeIdx]?.num ?? null;
  useEffect(() => {
    if (curHoleNum == null) return;
    try {
      const key = `gs:holetimes:${code}`;
      const log = JSON.parse(localStorage.getItem(key) || "[]");
      if (log.length && log[log.length - 1].num === curHoleNum) return; // same hole, no new transition
      log.push({ num: curHoleNum, ts: Date.now() });
      localStorage.setItem(key, JSON.stringify(log.slice(-60)));
    } catch { /* storage unavailable */ }
  }, [curHoleNum, code]);

  // Keep a device-local log of this round (no account) so it shows up under "My rounds".
  useEffect(() => {
    if (!state || !state.players?.length) return;
    try {
      const raw = localStorage.getItem("gs:rounds");
      const list = raw ? JSON.parse(raw) : [];
      const prev = list.find((r: any) => r.code === code);
      const snap = {
        // P12E — a device that already knows which golfer this record belongs to (a round synced from the account and
        // reopened from History on a second device, where no seat was ever claimed) keeps that identity. Writing ""
        // here turned the round into a second, scoreless history record on the next sync.
        code, savedAt: Date.now(), me: me || prev?.me || "",
        name: state.name, courseName: (state as any).courseName || "",
        course: state.course, players: state.players, scores: (state as any).scores || {},
        stats: (state as any).stats || {},
        formats: state.formats, handicapMode: state.handicapMode,
        // P12E — the round AS PLAYED travels with the history record: the tee and its rating / slope, the course
        // identity and layout, and the game settings (format, side games, stakes, teams, presses). History keeps
        // showing what was played even if the course's catalog card or the golfer's defaults change later.
        teeName: (state as any).teeName || "", rating: (state as any).rating ?? null, slope: (state as any).slope ?? null,
        courseId: (state as any).courseId ?? null, courseLayout: (state as any).courseLayout ?? null,
        ...((state as any).cardFix ? { cardFix: (state as any).cardFix } : {}),
        ...((state as any).playerCards ? { playerCards: (state as any).playerCards } : {}), ...((state as any).teeCategory ? { teeCategory: (state as any).teeCategory } : {}), // tee categories
        played: { games: (state as any).games ?? null, gameId: (state as any).gameId ?? null, gameConfig: (state as any).gameConfig ?? null, sideGames: (state as any).sideGames ?? null,
          stakes: (state as any).stakes ?? null, teams: (state as any).teams ?? null, presses: (state as any).presses ?? null, sixesMode: (state as any).sixesMode ?? null },
        endedAt: prev?.endedAt || 0, // preserved across live updates; set when the round is ended
        ...(prev?.playedAt != null ? { playedAt: prev.playedAt } : {}), // P12 §5: a corrected play date survives live updates
        // Package A — provenance + eligibility for the unified history projection (see
        // docs/GSS_HISTORY_ARCHITECTURE.md). Casual rounds default to source=casual, env=prod, no event.
        source: (state as any).tournament ? "tournament" : state.outing ? "outing" : "casual",
        // A round started from a league week: listed as a League round (history.playedAsOf). Label only.
        ...((state as any).lgStart?.code ? { league: { code: String((state as any).lgStart.code), eventId: (state as any).lgStart.eventId ?? null, name: (state as any).lgStart.league ?? null } } : {}),
        outing: !!state.outing,
        teamMode: (state as any).teamMode ?? null,          // scramble -> participation only (no individual gross)
        env: (state as any).env === "test" ? "test" : "prod",
        eventId: (state as any).orgId || "-",
        acct: getAccount()?.id,                             // a round played while signed in is account-owned from the start
      };
      const i = list.findIndex((r: any) => r.code === code);
      if (i >= 0) list[i] = snap; else list.unshift(snap);
      // A-08 — retain a full playing history (2000), consistent with the sync merge cap. The old 60-round
      // cap silently discarded an active golfer's older rounds; a season of golf must never be truncated.
      localStorage.setItem("gs:rounds", JSON.stringify(list.slice(0, 2000)));
      const now = Date.now(); // if signed in, sync to the cloud at most every 20s
      // LOAD9 — skipped when the server already CONFIRMED this exact content for this account (lib/pushDurable.ts);
      // the 20 s window starts only when a push is actually sent.
      if (now - lastCloudPush.current > 20000 && pushRoundIfChanged(snap)) lastCloudPush.current = now;
    } catch { /* storage full or unavailable */ }
  }, [state]);

  const [chatOpen, setChatOpen] = useState(false);
  const [chatUnread, setChatUnread] = useState(0);
  const [chatText, setChatText] = useState("");
  const chatLen = useRef<number | null>(null);
  const chatEnd = useRef<HTMLDivElement | null>(null);
  const chatMsgs = (state?.chat as any[]) || [];
  useEffect(() => {
    const n = chatMsgs.length;
    if (chatLen.current === null) { chatLen.current = n; return; } // ignore initial history load
    if (n > chatLen.current) { if (!chatOpen) setChatUnread((u) => u + (n - chatLen.current!)); }
    chatLen.current = n;
  }, [chatMsgs.length]);
  useEffect(() => { if (chatOpen) chatEnd.current?.scrollIntoView({ block: "nearest" }); }, [chatOpen, chatMsgs.length]);
  // WS-A2 — closing chat or the contest sheet (opened from the hole view's gear menu) returns focus to the control
  // that opened it; the gear button when the menu item is gone.
  useFocusReturn(chatOpen, () => document.querySelector(".chatbtn"));
  useFocusReturn(contestOpen, () => document.querySelector(".hx .glmap-gearbtn"));
  // MODAL9 — the floating contest card is non-modal (the hole stays usable) but follows the same close contract:
  // 44px X, Escape and Back close it, nothing is posted on close.
  const contestRef = useRef<HTMLDivElement>(null);
  useOverlay({ open: contestOpen, onClose: () => setContestOpen(false), panel: contestRef, lockScroll: false, trapFocus: false });
  const myName = () => { const p = state?.players.find((x) => x.id === me); return p ? p.name : "Guest"; };
  const sendChatMsg = () => {
    const t = chatText.trim();
    if (!t) return;
    if (!sendChat(myName(), t)) return;   // no connection: the text stays in the box
    setChatText("");
  };

  const [settleOpen, setSettleOpen] = useState(false);
  const [paid, setPaid] = useState<Record<string, boolean>>({});

  // Fetch the OSM hole-map data when the round loads. Keyed on the (stable) course
  // coordinates — not the whole live state — so a score update doesn't refetch it.
  // Capped at 24s with an abort so the client can never sit on "Loading…" forever;
  // "Try again" bumps hmReload to retry on demand.
  const [hmReload, setHmReload] = useState(0);
  const rawLat = (state as any)?.lat, rawLng = (state as any)?.lng;
  const courseName = (state as any)?.courseName || (state as any)?.course_name || "";
  const courseWhere = (state as any)?.courseWhere || (state as any)?.course_where || (state as any)?.where || "";
  // Self-heal a missing course location: a round can know the course by NAME (picked from search or
  // scanned) without coordinates. Geocode from the name/town so the satellite hole map still works —
  // this also rescues rounds that were created before any location was resolved.
  const [geoLoc, setGeoLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  useEffect(() => {
    if (!state) return;
    if (rawLat != null && rawLng != null) { setGeoLoc(null); setGeoLoading(false); return; }
    if (!courseName) { setGeoLoading(false); return; }
    let alive = true; setGeoLoading(true);
    fetch(`/api/geocode?name=${encodeURIComponent(courseName)}&where=${encodeURIComponent(courseWhere)}`)
      .then((r) => r.json())
      .then((d) => { if (!alive) return; if (d && d.lat != null && d.lng != null) setGeoLoc({ lat: d.lat, lng: d.lng }); setGeoLoading(false); })
      .catch(() => { if (alive) setGeoLoading(false); });
    return () => { alive = false; };
  }, [rawLat, rawLng, courseName, courseWhere, hmReload]);
  const hmLat = rawLat ?? geoLoc?.lat ?? null;
  const hmLng = rawLng ?? geoLoc?.lng ?? null;
  const hmN = Array.isArray((state as any)?.course) ? (state as any).course.length : 0;
  // R-SHARED-1 — the shared hole-geometry lifecycle (fetch + timeout + offline cache + two-point mapping) and
  // hole navigation (prev/next + confirmed GPS hole suggestion), consumed by the shared <HoleExperience>.
  const hcard = useMemo(() => (Array.isArray((state as any)?.course) ? (state as any).course : []), [state?.course]);
  const hgeoRaw = useHoleGeometry({ lat: hmLat, lng: hmLng, card: hcard, enabled: !!state, courseName: courseName || "crowd", /* WS-CID */ courseId: (state as any)?.courseId ?? null, courseLayout: (state as any)?.courseLayout ?? null, nines: (state as any)?.nines ?? null, saveExtra: { code: (state as any)?.code }, gpsReliable: geo.reliable, reloadKey: hmReload });
  // "Try again" also retries the course-location geocode (hmReload drives both), as before.
  const hgeo = { ...hgeoRaw, reload: () => setHmReload((n) => n + 1) };
  const holeMap = hgeo.holeMap;
  // LOAD9 — round-open layout stability. While the hole map is on its way (holeMap null) the satellite view used to
  // render the diagram header and the below-map player cards, then remove them when the map arrived: PERF8's CLS
  // ~0.08 on every round open. Now the map's frame is reserved instead (HoleExperience shows the branded loader in it).
  // Scoring is never held hostage: if the hole map is still not here after 2.5 s (a dead course network), the
  // fallback header + scoring cards appear exactly as before.
  const [hmLong, setHmLong] = useState(false);
  useEffect(() => { if (holeMap != null) { setHmLong(false); return; } const t = setTimeout(() => setHmLong(true), 2500); return () => clearTimeout(t); }, [holeMap == null]);
  // P12R3 — once the map HAS arrived, a hole it holds back (no on-map selector / scoring) or has no distances for shows
  // the same header + below-map scoring. Both are false while the map is on its way (hgeo.held is empty and
  // hgeo.unmapped answers false without a map), so the reserved frame above is untouched: nothing appears and vanishes.
  const holeFallbackFor = (num: number | undefined) => (holeMap == null ? hmLong : !holeMap.available || (num != null && (hgeo.held.has(num) || hgeo.unmapped(num))));   // LOAD9 — show the diagram header / below-map scoring
  const tourMatchHead = useTourMatchHead(code, state, me); // T6
  // WS-T5 — a tournament group that starts on another hole (shotgun / two tees) navigates in its own play order:
  // next after the last card hole wraps to the first, and the round ends on the hole before the start.
  const tourStartIdx = useMemo(() => {
    const st: any = state; if (!st?.tournament || !me) return 0;
    const myG = st.players?.find((p: any) => p.id === me)?.group;
    const sh = Number((String(myG != null ? st.groupStarts?.[myG] || "" : "").match(/^(\d+)/) || [])[1]);
    const i = sh ? hcard.findIndex((h: any) => h.num === sh) : -1;
    return i > 0 ? i : 0;
  }, [state, me, hcard]);
  // P12 §4 — TEST ROUNDS ONLY (a round on the GS2 Test Golf Club's synthetic course; the server sets env=test).
  // An optional, clearly labeled simulated position so distances and the hole view can be exercised away from a
  // course. It feeds the hole view only: it is never broadcast to partners and never exists in a real round.
  const isSandboxRound = (state as any)?.env === "test";
  const [simAt, setSimAt] = useState<"" | "tee" | "mid" | "green">("");
  const simFix = useMemo(() => {
    if (!isSandboxRound || !simAt) return null;
    const num = hcard[holeIdx]?.num; const h: any = (holeMap?.holes || []).find((x: any) => Number(x.ref) === Number(num)); if (!h) return null;
    const line: number[][] = Array.isArray(h.line) && h.line.length >= 2 ? h.line : h.tee && h.greenC ? [h.tee, h.greenC] : [];
    if (line.length < 2) return null;
    const a = line[line.length - 2], g = line[line.length - 1];
    const p = simAt === "tee" ? line[0] : simAt === "mid" ? (line.length > 2 ? line[Math.floor(line.length / 2)] : [(line[0][0] + g[0]) / 2, (line[0][1] + g[1]) / 2]) : [g[0] + (a[0] - g[0]) * 0.12, g[1] + (a[1] - g[1]) * 0.12];
    return { lat: p[0], lng: p[1], acc: 4, ts: Date.now() };
  }, [isSandboxRound, simAt, holeIdx, holeMap, hcard]);
  const geoView: typeof geo = simFix ? { ...geo, gps: simFix, gpsErr: "", gpsOn: true, mode: "current", modeLabel: "Simulated position", reliable: true, accState: "good", ctl: "on" } as typeof geo : geo;
  const hnav = useHoleNav({ card: hcard, idx: holeIdx, setIdx: setHoleIdx, holeMap, gps: geoView.gps, reliable: geoView.reliable, startIdx: tourStartIdx });
  const hnavRef = useRef(hnav); hnavRef.current = hnav; // WS-T5 — keyboard shortcuts follow the same play order


  const boards = useMemo(() => (state && !(state as any).tournament ? roundBoards(state) : []), [state]); // GAMES9 — catalog game boards
  const enabledFormats = useMemo(
    () => (state ? Object.keys(state.formats || {}).filter((k) => (state.formats as any)[k]) : []),
    [state]
  );

  const didInit = useRef(false);
  useEffect(() => {
    if (state && !didInit.current) {
      didInit.current = true; if (state.outing && !(state as any).tournament) setView("teams");
      else if ((state as any).gameId && !(state as any).tournament) setView(`g:${(state as any).gameId}`); // GAMES9 — open on the round's own format
      // WS-C T3 — a tournament golfer in a split-tee / shotgun group opens on their group's starting hole (first visit).
      const st: any = state; const myG = me ? st.players?.find((p: any) => p.id === me)?.group : null;
      const lbl = st.tournament && myG != null ? String(st.groupStarts?.[myG] || "") : "";
      const sh = Number((lbl.match(/^(\d+)/) || [])[1]);
      if (sh && !Object.keys(st.scores?.[me as string] || {}).length) { const i = (st.course || []).findIndex((h: any) => h.num === sh); if (i > 0) setHoleIdx(i); }
      // OWNER5B (PREMIUM #10) — a golfer reopening a round they have scored on resumes on the Scorecard tab, on their
      // next unscored hole in play order. Spectators, fresh rounds and complete cards (P7) keep the default (Leaderboard).
      const ri = me ? resumeHoleIdx(st.course, st.scores?.[me], tourStartIdx) : null;
      if (ri != null) { setHoleIdx(ri); setScView("hole"); setTab("score"); }
    }
  }, [state]);
  // OWNER5B (TOUR7) — "I'm playing in this event" from the tournament sheet on THIS round's code: once the entrant
  // flow has stored the identity, open my card on my next hole (same landing as a resume / a shotgun first visit).
  const resumeAfterClaim = useRef(false);
  useEffect(() => {
    if (!resumeAfterClaim.current || !state || !me) return;
    resumeAfterClaim.current = false;
    const ri = resumeHoleIdx((state as any).course, (state as any).scores?.[me], tourStartIdx);
    setHoleIdx(ri ?? tourStartIdx); setScView("hole"); setTab("score");
  }, [me, tourStartIdx, state]);

  useEffect(() => {
    if (view.startsWith("g:") && boards.some((b) => b.key === view)) return; // GAMES9 — a catalog board tab
    if (view.startsWith("g:") && boards.length) { setView(boards[0].key); return; } // GAMES9 — a removed / changed board falls back to the round's first board
    if (enabledFormats.length && view !== "teams" && !enabledFormats.includes(view)) setView(enabledFormats[0]);
  }, [enabledFormats, view, boards]);

  // remember this round so Home can offer to resume it
  useEffect(() => {
    if (state) { localStorage.setItem("gs:lastRound", code); localStorage.setItem("gs:lastRoundName", state.name || code); }
  }, [state, code]);

  const standings = useMemo(() => (state && !["card", "teams", "fieldskins", "contests", "flights", "results"].includes(view) ? computeStandings(state, view.startsWith("g:") ? "net" : view) : []), [state, view]); // GAMES9: a catalog view never reaches computeStandings as a format
  const games = useMemo(() => (state ? computeGames(state) : null), [state]);
  const settle = useMemo(() => {
    if (!state) return null;
    const stakes = (state.stakes as any) || {};
    if (!Object.values(stakes).some((v: any) => v > 0)) return null;
    const byGame = computeMoney(state, stakes);
    if (!Object.keys(byGame).length) return null;
    const net = netFromGames(byGame);
    const tx = settleUp(net);
    return { byGame, net, tx };
  }, [state]);

  // Changes the round has not taken. When it cannot be shown at all, everything this sign-in holds for it is listed here,
  // whatever its seat or state: Home sends the golfer to this screen for it.
  const heldName = (id: string) => state?.players?.find((p) => p.id === id)?.name || "A golfer";
  const closedOps = (syncInfo?.pendingList || []).filter((e) => e.unavailable && e.unavailable !== SEAT_UNCONFIRMED), otherSeatOps = syncInfo?.otherSeat || [];
  const ended = syncInfo?.ended || null;   // the round takes nothing any more: changes under another seat belong in the same list
  const heldClosed = <HeldRoundScores list={ended ? [...closedOps, ...otherSeatOps.filter((e) => e.kind !== "pick" || e.acked)] : closedOps} why={ended || closedOps[0]?.unavailable} nameOf={heldName} onDiscard={discardHeld} />;
  const heldAll = [...(syncInfo?.pendingList || []), ...(syncInfo?.conflicts || []), ...(syncInfo?.rejections || []), ...otherSeatOps];
  const heldNoRound = <HeldRoundScores list={heldAll} why={testOnly ? "no-access" : ended || closedOps[0]?.unavailable || "round-gone"} nameOf={heldName} onDiscard={discardHeld} />;
  if (missing && testOnly) return <><TestClubOnly what="round" />{heldNoRound}</>; // GAP-4a
  if (missing) {
    return (
      <Shell>
        <div className="empty"><LogoMark size={40} /><h2>Round not found</h2><p>Double-check the code, or start a new round.</p>
          {heldNoRound}
          {(syncInfo?.pickRefused?.length || 0) > 0 && (
            <div className="conflictbar" data-testid="pickbar" role="status">
              <div className="conflictbar-h">{syncInfo.pickRefused!.length} side-game {syncInfo.pickRefused!.length === 1 ? "pick" : "picks"} made on this phone could not be saved: {pickWhy(syncInfo.pickRefused![0].rejected)}.</div>
              <div className="conflictrow"><span className="conflict-acts"><button className="cf-use" onClick={() => { for (const r of syncInfo.pickRefused || []) void dismissPick(r); }}>Dismiss</button></span></div>
            </div>
          )}
          <button className="primary" onClick={() => { location.replace(location.pathname + location.search); }}>Back to start</button></div>
      </Shell>
    );
  }
  if (!state) {
    return <Shell>{(ended || closedOps.length > 0) && heldNoRound}<GsLoading label="Opening round" home /></Shell>;   // LOAD9 — branded loader (only with nothing cached for this round)
  }

  const course = state.course;
  const hole = course[holeIdx];
  const holeFallback = holeFallbackFor(hole?.num);
  holeNumRef.current = hole?.num || holeIdx + 1;
  const useHcp = state.handicapMode !== "gross";
  const flightHcp = (p: any) => (hcpUnset(p) ? 99 : p.hcp || 0); // no handicap: the last flight, not the first
  const hcpMine = (state as any).tournament ? [] : isAdmin ? state.players : (state as any).orgId || (state as any).regManaged ? [] : state.players.filter((p) => p.id === me); // whose handicap this phone may set
  // OWNER-3 — client mirror of the server's canEditWho (GolfRound): casual rounds = anyone; managed/outing/
  // tournament = the coordinator, or a golfer in the SAME group. The server stays authoritative.
  const groupOfP = (pid: string | null) => (pid ? (state.players.find((p) => p.id === pid)?.group || "1") : null);
  const canEditPid = (pid: string) => !state.outing || isAdmin || (!!me && groupOfP(me) === groupOfP(pid));
  const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name || "?";
  const enabledGames = state.games ? Object.keys(state.games).filter((k) => (state.games as any)[k]) : [];
  const myGroup = state.players.find((p) => p.id === me)?.group;
  const groups = state.outing ? Array.from(new Set(state.players.map((p) => p.group || "1"))).sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0) || a.localeCompare(b)) : [];
  // The foursomes on offer at sign-up are the organizer's (outingGroupLimit); a link to a group beyond them is treated
  // as a plain join link, so the golfer picks one that exists.
  const maxGroups = outingGroupLimit(state as any);
  const joinGroup = joinGroupIn && outingGroupOpen(state as any, joinGroupIn) ? joinGroupIn : null;
  const pickG = outingGroupOpen(state as any, pickGroup) ? pickGroup : "1";
  const effGrp = grp ?? myGroup ?? joinGroup ?? groups[0] ?? null;
  const viewOnlyGroup = !!state.outing && !isAdmin && !(!!me && (effGrp || "1") === groupOfP(me));

  const FieldSkinsPanel = () => {
    const useNet = state.handicapMode !== "gross";
    const fs = computeFieldSkins(state, useNet);
    const rows = state.players.map((p) => ({ id: p.id, name: p.name, group: p.group, skins: fs.skins[p.id] || 0 })).sort((a, b) => b.skins - a.skins);
    return (
      <>
        <div className="board">
          {rows.map((r, i) => (
            <div key={r.id} className={`row ${r.skins > 0 && i === 0 ? "lead" : ""} ${r.id === me ? "self" : ""}`} style={{ animationDelay: `${i * 50}ms` }}>
              <div className="pos">{r.skins > 0 && i === 0 ? <Crown size={16} strokeWidth={2.2} /> : i + 1}</div>
              <div className="who"><div className="nm">{r.name}{r.id === me && <em>You</em>}</div><div className="mt">{r.group ? `Group ${r.group}` : "—"}</div></div>
              <div className="val">{r.skins}<span className="unit">skin{r.skins === 1 ? "" : "s"}</span></div>
            </div>
          ))}
        </div>
        <p className="foot">{fs.settled === 0 ? "Skins settle as the whole field finishes each hole." : `${fs.settled} hole${fs.settled === 1 ? "" : "s"} settled${fs.carry > 0 ? ` · ${fs.carry} carrying` : ""} · ${useNet ? "net" : "gross"}`}</p>
      </>
    );
  };

  const FlightsPanel = () => {
    const field = state.players.length;
    if (field < 6) return <p className="foot" style={{ marginTop: 24 }}>Flights kick in with 6+ players — you have {field}. They split the field into divisions by handicap.</p>;
    const fmt = (["net", "gross", "stableford", "chicago"].find((f) => (state.formats as any)?.[f]) || "net") as string;
    const fstand = computeStandings(state, fmt);
    const valOf = (r: any) => {
      if (fmt === "stableford") return { txt: `${r.points}`, unit: "pts", cls: "" };
      if (fmt === "chicago") return { txt: `${r.chicago}`, unit: "pts", cls: "" };
      const tp = fmt === "gross" ? r.toParGross : r.toParNet;
      return { txt: fmtToPar(tp), unit: "", cls: toParClass(tp) };
    };
    const nF = Math.max(2, Math.min(4, Math.ceil(field / 8)));
    const byHcp = [...state.players].sort((a, b) => flightHcp(a) - flightHcp(b));
    const size = Math.ceil(field / nF);
    const flights: any[][] = [];
    for (let i = 0; i < nF; i++) { const m = byHcp.slice(i * size, (i + 1) * size); if (m.length) flights.push(m); }
    const label = (i: number) => String.fromCharCode(65 + i);
    return (
      <div className="flights">
        {flights.map((members, fi) => {
          const ids = new Set(members.map((p) => p.id));
          const rows = fstand.filter((s: any) => ids.has(s.id));
          const hcps = members.filter((p) => !hcpUnset(p)).map((p) => p.hcp || 0);
          return (
            <div className="flight" key={fi}>
              <div className="flight-h">{label(fi)} Flight <span>{hcps.length ? `hcp ${Math.min(...hcps)}–${Math.max(...hcps)}` : "no handicaps"}</span></div>
              <div className="board">
                {rows.map((r: any, i: number) => { const v = valOf(r); return (
                  <div key={r.id} className={`row ${i === 0 && r.thru > 0 ? "lead" : ""} ${r.id === me ? "self" : ""}`}>
                    <div className="pos">{i === 0 && r.thru > 0 ? <Crown size={16} strokeWidth={2.2} /> : i + 1}</div>
                    <div className="who"><div className="nm">{r.name}{r.id === me && <em>You</em>}</div><div className="mt">Hcp {r.hcpSet ? r.hcp : "—"} · Thru {r.thru === 18 ? "F" : r.thru}</div></div>
                    <div className={`val ${v.cls}`}>{r.thru === 0 ? "–" : v.txt}{r.thru > 0 && v.unit && <span className="unit">{v.unit}</span>}</div>
                  </div>
                ); })}
              </div>
            </div>
          );
        })}
        <p className="foot">Auto-flighted by handicap · ranked on {FORMAT_LABELS[fmt] || fmt}</p>
      </div>
    );
  };

  const ResultsPanel = () => {
    const primary = (["net", "gross", "stableford", "chicago"].find((f) => (state.formats as any)?.[f]) || "net") as string;
    const stand = computeStandings(state, primary);
    const thru = Math.max(0, ...stand.map((s: any) => s.thru));
    const valOf = (r: any) => primary === "stableford" ? `${r.points} pts` : primary === "chicago" ? `${r.chicago} pts` : fmtToPar(primary === "gross" ? r.toParGross : r.toParNet);
    const top = stand.filter((s: any) => s.thru > 0).slice(0, 3);
    const grossW = (state.formats as any)?.gross && primary !== "gross" ? computeStandings(state, "gross").filter((s: any) => s.thru > 0)[0] : null;
    const field = state.players.length;
    const flightWinners: { label: string; name: string; val: string }[] = [];
    if (field >= 6) {
      const nF = Math.max(2, Math.min(4, Math.ceil(field / 8)));
      const byHcp = [...state.players].sort((a, b) => flightHcp(a) - flightHcp(b));
      const size = Math.ceil(field / nF);
      for (let i = 0; i < nF; i++) { const m = byHcp.slice(i * size, (i + 1) * size); if (!m.length) continue; const ids = new Set(m.map((p) => p.id)); const w = stand.filter((s: any) => ids.has(s.id) && s.thru > 0)[0]; if (w) flightWinners.push({ label: String.fromCharCode(65 + i), name: w.name, val: valOf(w) }); }
    }
    const fs = computeFieldSkins(state, state.handicapMode !== "gross");
    const skinRows = state.players.map((p) => ({ name: p.name, skins: fs.skins[p.id] || 0 })).filter((r) => r.skins > 0).sort((a, b) => b.skins - a.skins);
    const c: any = (state as any).contests || { ctp: {}, long: {} };
    const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name || "—";
    const ctpRows = Object.keys(c.ctp || {}).map(Number).sort((a, b) => a - b).map((h) => ({ hole: h, name: nameOf(c.ctp[h].id), dist: c.ctp[h].dist }));
    const longRows = Object.keys(c.long || {}).map(Number).sort((a, b) => a - b).map((h) => ({ hole: h, name: nameOf(c.long[h].id), dist: c.long[h].dist }));
    if (thru === 0) return <p className="foot" style={{ marginTop: 24 }}>Results appear here as scores come in.</p>;
    const holes = state.course?.length || 18;
    return (
      <div className="results">
        <div className="res-title">{(state as any).name || "Outing"} — Results</div>
        <div className="res-sec">
          <div className="res-h">Overall{primary !== "gross" ? " (net)" : ""}</div>
          {top.map((r: any, i: number) => (<div className="res-row" key={r.id}><span className="res-rank">{i + 1}</span><span className="res-name">{r.name}</span><span className="res-val">{valOf(r)}</span></div>))}
          {grossW && <div className="res-row"><span className="res-rank">★</span><span className="res-name">{grossW.name}</span><span className="res-val">low gross · {fmtToPar(grossW.toParGross)}</span></div>}
        </div>
        {flightWinners.length > 0 && <div className="res-sec"><div className="res-h">Flight winners</div>{flightWinners.map((f, i) => (<div className="res-row" key={i}><span className="res-rank">{f.label}</span><span className="res-name">{f.name}</span><span className="res-val">{f.val}</span></div>))}</div>}
        {skinRows.length > 0 && <div className="res-sec"><div className="res-h">Skins</div>{skinRows.map((r, i) => (<div className="res-row" key={i}><span className="res-name">{r.name}</span><span className="res-val">{r.skins} skin{r.skins === 1 ? "" : "s"}</span></div>))}</div>}
        {ctpRows.length > 0 && <div className="res-sec"><div className="res-h">Closest to the pin</div>{ctpRows.map((r, i) => (<div className="res-row" key={i}><span className="res-name">Hole {r.hole} — {r.name}</span><span className="res-val">{r.dist} ft</span></div>))}</div>}
        {longRows.length > 0 && <div className="res-sec"><div className="res-h">Long drive</div>{longRows.map((r, i) => (<div className="res-row" key={i}><span className="res-name">Hole {r.hole} — {r.name}</span><span className="res-val">{r.dist} yds</span></div>))}</div>}
        <p className="foot">{thru >= holes ? "Final" : `Live — field thru ${thru}`} · screenshot or share this for the board</p>
      </div>
    );
  };

  const ContestCard = () => {
    if (!state.outing || !me || !contestOpen) return null;
    const kind: "ctp" | "long" = hole.par === 3 ? "ctp" : "long";
    const label = kind === "ctp" ? "Closest to the pin" : "Long drive";
    const unit = kind === "ctp" ? "ft" : "yds";
    const cur = (state as any).contests?.[kind]?.[hole.num] || null;
    const leaderName = cur ? (state.players.find((p) => p.id === cur.id)?.name || "—") : null;
    return (
      <div className="contest contest-sheet" ref={contestRef} role="dialog" aria-label={`${label} — hole ${hole.num}`}>
        <div className="contest-h"><Target size={14} /> {label} <span className="contest-hole">Hole {hole.num} · Par {hole.par}</span>
          <button className="contest-x" onClick={() => setContestOpen(false)} aria-label="Close"><X size={18} /></button></div>
        {cur ? <div className="contest-lead"><b>{leaderName}{cur.id === me ? " (you)" : ""}</b><span>{cur.dist} {unit}</span></div> : <div className="contest-lead none">No entry yet — post the first</div>}
        <div className="contest-entry">
          <input className="contest-in" inputMode="numeric" placeholder={`Your ${unit}`} value={contestVal} onChange={(e) => setContestVal(e.target.value.replace(/[^0-9]/g, ""))} />
          <button className="contest-post" disabled={!contestVal} onClick={() => { const d = parseInt(contestVal); if (d > 0 && sendContest(kind, hole.num, me, d)) { setContestVal(""); setContestOpen(false); } }}>Post mine</button>
        </div>
      </div>
    );
  };

  const ContestsPanel = () => {
    const c = (state as any).contests || { ctp: {}, long: {} };
    const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name || "—";
    const ctpRows = Object.keys(c.ctp || {}).map(Number).sort((a, b) => a - b).map((h) => ({ hole: h, ...c.ctp[h] }));
    const longRows = Object.keys(c.long || {}).map(Number).sort((a, b) => a - b).map((h) => ({ hole: h, ...c.long[h] }));
    if (!ctpRows.length && !longRows.length) return <p className="foot" style={{ marginTop: 24 }}>No contest entries yet. On a par 3, post Closest to the Pin; on a par 4 or 5, post your Long Drive.</p>;
    return (
      <div className="contests-board">
        {ctpRows.length > 0 && <div className="contest-sec"><div className="contest-sec-h">Closest to the pin</div>{ctpRows.map((r) => (<div className="contest-row" key={"c" + r.hole}><span className="cr-hole">Hole {r.hole}</span><span className="cr-name">{nameOf(r.id)}</span><span className="cr-dist">{r.dist} ft</span></div>))}</div>}
        {longRows.length > 0 && <div className="contest-sec"><div className="contest-sec-h">Long drive</div>{longRows.map((r) => (<div className="contest-row" key={"l" + r.hole}><span className="cr-hole">Hole {r.hole}</span><span className="cr-name">{nameOf(r.id)}</span><span className="cr-dist">{r.dist} yds</span></div>))}</div>}
      </div>
    );
  };

  const TeamsPanel = () => {
    const rows = computeTeams(state);
    const tm = state.teamMode || "best2";
    const foot = tm === "bestball" ? "Each foursome scored on its low ball per hole"
      : tm === "scramble" ? "Each foursome plays one ball — enter the team score on the Play tab"
      : "Each foursome’s 2 best net scores per hole";
    return (
      <>
        {isAdmin ? (
          <div className="modetoggle teamtoggle">
            <button className={tm === "bestball" ? "on" : ""} onClick={() => sendTeamMode(adminToken, "bestball")}>Best Ball</button>
            <button className={tm === "best2" ? "on" : ""} onClick={() => sendTeamMode(adminToken, "best2")}>Best 2</button>
            <button className={tm === "scramble" ? "on" : ""} onClick={() => sendTeamMode(adminToken, "scramble")}>Scramble</button>
          </div>
        ) : (
          <p className="modelabel">{tm === "bestball" ? "Best Ball" : tm === "scramble" ? "Scramble" : "Best 2"}</p>
        )}
        <div className="board">
          {rows.map((t, i) => (
            <div key={t.group} className={`row ${i === 0 && t.thru > 0 ? "lead" : ""} ${t.group === myGroup ? "self" : ""}`}>
              <div className="pos">{i === 0 && t.thru > 0 ? <Crown size={16} strokeWidth={2.2} /> : i + 1}</div>
              <div className="who"><div className="nm">Group {t.group}{t.group === myGroup && <em>You</em>}</div><div className="mt">{t.names.join(", ")}{t.thru ? ` · Thru ${t.thru === 18 ? "F" : t.thru}` : ""}</div></div>
              <div className={`val ${t.thru ? toParClass(t.toPar) : ""}`}>{t.thru ? fmtToPar(t.toPar) : "–"}</div>
            </div>
          ))}
        </div>
        <p className="foot">{foot}</p>
      </>
    );
  };

  const vegasLead = (v: any) => {
    const d = v.pts[0] - v.pts[1];
    if (d === 0) return "All even";
    return d > 0 ? `${v.teams[0].map(nameOf).join(" & ")} lead by ${d}` : `${v.teams[1].map(nameOf).join(" & ")} lead by ${-d}`;
  };

  const bestBallLead = (v: any) => {
    if (v.a.thru === 0 && v.b.thru === 0) return "No scores yet.";
    const d = v.a.toPar - v.b.toPar; // lower is better
    if (d === 0) return "All even.";
    return d < 0 ? `${v.teams[0].map(nameOf).join(" & ")} lead by ${-d}` : `${v.teams[1].map(nameOf).join(" & ")} lead by ${d}`;
  };

  const GamesPanel = () => {
    if (!games?.anyOn) return <p className="foot">No games picked for this round.</p>;
    const ranked = (pts: Record<string, number>) => [...state.players].sort((a, b) => pts[b.id] - pts[a.id]);
    const fmtPts = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
    const need = (label: string, want: string) => <div className="gnote">{label} needs {want} players — this round has {games.n}.</div>;
    return (
      <div className="gamewrap">
        {state.games?.wolf && (games.wolf ? (
          <div className="gcard">
            <h3>Wolf</h3>
            {ranked(games.wolf.points).map((p) => (
              <div className="grow" key={p.id}><span className={p.id === me ? "me" : ""}>{p.name}</span><b>{games.wolf.points[p.id]} pts</b></div>
            ))}
            <p className="ghint">Wolf rotates each hole — set the pick on the Play tab.</p>
          </div>
        ) : need("Wolf", "3 or 4"))}
        {state.games?.nines && (games.nines ? (
          <div className="gcard">
            <h3>Nines</h3>
            {ranked(games.nines.points).map((p) => (
              <div className="grow" key={p.id}><span className={p.id === me ? "me" : ""}>{p.name}</span><b>{fmtPts(games.nines.points[p.id])} pts</b></div>
            ))}
            <p className="ghint">5 / 3 / 1 points each hole for low / middle / high — ties split.</p>
          </div>
        ) : need("Nines", "exactly 3"))}
        {state.games?.sixes && (games.sixes ? (
          <div className="gcard">
            <div className="gcard-head">
              <h3>Sixes</h3>
              <div className="modetoggle">
                <button className={games.sixes.mode === "points" ? "on" : ""} onClick={() => sendSixesMode("points")}>Points</button>
                <button className={games.sixes.mode === "skins" ? "on" : ""} onClick={() => sendSixesMode("skins")}>Skins</button>
              </div>
            </div>
            {games.sixes.mode === "points" && ranked(games.sixes.points).map((p) => (
              <div className="grow" key={p.id}><span className={p.id === me ? "me" : ""}>{p.name}</span><b>{games.sixes.points[p.id]} pts</b></div>
            ))}
            <div className="gsegs">{games.sixes.segments.map((s: any, i: number) => (
              <div className="gseg" key={i}>
                <em>{s.label}</em>
                <span>{s.a.map(nameOf).join(" & ")} <i>vs</i> {s.b.map(nameOf).join(" & ")}</span>
                <b className="segstatus">{s.status}</b>
                {s.presses.map((pr: any, j: number) => (<span className="presrow" key={j}>Press from {pr.start}: {pr.status}</span>))}
              </div>
            ))}</div>
            <p className="ghint">{games.sixes.mode === "skins" ? "Skins: win a hole to go 1 up, ties push, a lost hole cancels one. Down? Press to start a fresh bet (one at a time)." : "Points: 1 point per hole your side wins, across all three pairings."}</p>
          </div>
        ) : need("Sixes", "exactly 4"))}
        {state.games?.vegas && (games.vegas ? (
          <div className="gcard">
            <h3>Vegas</h3>
            <div className="grow"><span>{games.vegas.teams[0].map(nameOf).join(" & ")}</span><b>{games.vegas.pts[0]}</b></div>
            <div className="grow"><span>{games.vegas.teams[1].map(nameOf).join(" & ")}</span><b>{games.vegas.pts[1]}</b></div>
            <p className="ghint">{vegasLead(games.vegas)}</p>
          </div>
        ) : need("Vegas", "exactly 4"))}
        {state.games?.nassau && (games.nassau ? (
          <div className="gcard">
            <h3>Nassau</h3>
            <p className="gteams">{games.nassau.teams[0].map(nameOf).join(" & ")} <i>vs</i> {games.nassau.teams[1].map(nameOf).join(" & ")}</p>
            {games.nassau.lines.map((l: any, i: number) => (<div className="grow" key={i}><span>{l.label}</span><b>{l.status}</b></div>))}
            {games.nassau.presses?.map((l: any, i: number) => (<div className="grow presrowline" key={`p${i}`}><span>{l.label}</span><b>{l.status}</b></div>))}
          </div>
        ) : need("Nassau", "exactly 4"))}
        {state.games?.bestball && (games.bestball ? (
          <div className="gcard">
            <h3>Best Ball</h3>
            <div className="grow"><span>{games.bestball.teams[0].map(nameOf).join(" & ")}</span><b>{fmtToPar(games.bestball.a.toPar)}</b></div>
            <div className="grow"><span>{games.bestball.teams[1].map(nameOf).join(" & ")}</span><b>{fmtToPar(games.bestball.b.toPar)}</b></div>
            <p className="ghint">{bestBallLead(games.bestball)}</p>
          </div>
        ) : need("Best Ball", "exactly 4"))}
        {state.games?.bbb && games.bbb && (
          <div className="gcard">
            <h3>Bingo Bango Bongo</h3>
            {ranked(games.bbb.points).map((p) => (
              <div className="grow" key={p.id}><span className={p.id === me ? "me" : ""}>{p.name}</span><b>{games.bbb.points[p.id]} pts</b></div>
            ))}
            <p className="ghint">3 points per hole — Bingo (first on green), Bango (closest once all are on), Bongo (first in the hole). Award them on the Play tab.</p>
          </div>
        )}
      </div>
    );
  };

  const claim = (id: string | null) => {
    if (id) localStorage.setItem(`gs:me:${code}`, id); else localStorage.removeItem(`gs:me:${code}`);
    localStorage.setItem(`gs:claimed:${code}`, "1");
    setMe(id); setClaimed(true);
  };
  const doJoin = () => {
    const nm = joinName.trim();
    if (!nm) return;
    // B3 — duplicate-player prevention: if a player with this name already exists (e.g. the host pre-entered
    // the foursome), CLAIM that slot instead of adding a second "Dana" — so scoring ownership stays correct.
    const dup = state.players.find((p) => (p.name || "").trim().toLowerCase() === nm.toLowerCase());
    if (dup) { if (state.outing && joinGroup) setGrp(String(joinGroup)); claim(dup.id); return; }
    const id = "u" + Math.random().toString(36).slice(2, 9);
    const g = state.outing ? String(joinGroup || pickG) : undefined;
    if (!sendAddPlayer({ id, name: nm, ...hcpFields(joinHcp), group: g })) return;   // no connection: not joined, nothing claimed
    if (g) setGrp(g);
    claim(id);
  };
  const copyGroupLink = (n: number) => {
    navigator.clipboard?.writeText(`${location.origin}/#/r/${code}-${n}`).then(() => { setGCopied(true); setTimeout(() => setGCopied(false), 1600); }).catch(() => {});
  };
  const copyCode = () => {
    navigator.clipboard?.writeText(`${location.origin}/#/r/${code}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => {});
  };
  const shareRound = async () => {
    const url = `${location.origin}/#/r/${code}`;
    const title = state?.name ? `${state.name} — live scorecard` : "Greenside scorecard";
    const text = `Follow our live scorecard on Greenside. Join with code ${code}.`;
    if (navigator.share) {
      try { await navigator.share({ title, text, url }); return; } catch { /* cancelled or unsupported */ }
    }
    copyCode();
  };
  const adjust = (pid: string, delta: number) => {
    const cur = (state.scores[pid] || {})[hole.num];
    sendScore(pid, hole.num, Math.max(1, (cur ?? hole.par) + delta));
  };
  const setPar = (pid: string) => { if ((state.scores[pid] || {})[hole.num] == null) sendScore(pid, hole.num, hole.par); };

  // Keep the desktop keyboard map (installed once at mount, before any early return — see kbRef effect near
  // the top) pointed at the live hole + round state. A plain assignment, not a hook, so it never affects hook
  // order; it refreshes on every full render so the key handler always acts on the current hole/scores.
  kbRef.current = { tab, scView, me, holeNum: hole.num, par: hole.par, g: effGrp || "1", scramble: !!state.outing && state.teamMode === "scramble", nHoles: course.length, scores: state.scores, teamScores: state.teamScores };
  const totalThru = Math.max(0, ...standings.map((r) => r.thru));
  // A tournament's round is that tournament's card: it is never offered for filing as a league week as well.
  const canFileLeague = lgList().length > 0 && !((state as any).tournament && !lgStart);
  const myCardDone = !!me && course.length > 0 && course.every((h: any) => { const v: any = (state.scores as any)?.[me]?.[h.num]; return v != null && v !== ""; });
  const valueFor = (r: any) => {
    if (view === "net") return { txt: fmtToPar(r.toParNet), cls: toParClass(r.toParNet), unit: "" };
    if (view === "gross") return { txt: fmtToPar(r.toParGross), cls: toParClass(r.toParGross), unit: "" };
    if (view === "stableford") return { txt: `${r.points}`, cls: "pts", unit: "pts" };
    if (view === "chicago") return { txt: `${r.chicago > 0 ? "+" : ""}${r.chicago}`, cls: "pts", unit: "pts" };
    return { txt: `${r.skins}`, cls: "pts", unit: "skins" };
  };

  // ---- full scorecard: the ONE shared <Scorecard> (R-SHARED-1 P2) ----
  // Grouping into nines: by nine name when present (27-hole / mix-and-match courses), otherwise blocks of 9.
  const nineChunks = (() => {
    const labeled = course.some((h) => (h as any).nine);
    const fallback = (i: number, len: number) => (len <= 9 ? "Out" : ["Out", "In", "Third"][i] || `Holes ${i * 9 + 1}-${i * 9 + 9}`);
    if (labeled) {
      const order: string[] = []; const map = new Map<string, number[]>();
      course.forEach((h, i) => { const k = (h as any).nine || ""; if (!map.has(k)) { map.set(k, []); order.push(k); } map.get(k)!.push(i); });
      return order.map((k, i) => ({ label: k || fallback(i, course.length), idx: map.get(k)! }));
    }
    const out: { label: string; idx: number[] }[] = [];
    for (let i = 0; i < course.length; i += 9) out.push({ label: fallback(i / 9, course.length), idx: course.slice(i, i + 9).map((_, k) => i + k) });
    return out;
  })();
  const shortLabel = (s: string) => (s === "Out" || s === "In" || s === "Third" ? s : s.replace(/^the\s+/i, "").slice(0, 6));
  // Contiguous chunks map straight to <Scorecard> nines (course order is preserved; labeled nines are contiguous).
  const cardNines = nineChunks.map((c) => ({ label: shortLabel(c.label), start: c.idx[0], len: c.idx.length }));
  const sp = (pid: string, n: number) => (state.scores[pid] || {})[n];
  const sumPar = (arr: typeof course) => arr.reduce((s, h) => s + h.par, 0);
  const sumYards = (arr: typeof course) => arr.reduce((s, h) => s + (h.yards || 0), 0);
  const holeNumsAll = course.map((h) => h.num);
  const parsAll = course.map((h) => h.par);
  const yardsAll = course.map((h) => h.yards || null);
  const sisAll = course.map((h) => h.si || null);
  const cardCaption = (
    <>
      {courseName ? <b>{courseName}</b> : <b>{(state.name || "Scorecard").split(" — ")[0]}</b>}
      {(state as any).teeName ? ` · ${(state as any).teeName} tees` : ""}
      {sumYards(course) > 0 ? ` · ${sumYards(course).toLocaleString()} yds` : ""}
      {` · Par ${sumPar(course)}`}
    </>
  );

  const FullCard = () => {
    const stats = (state as any).stats || {};
    const anyStats = state.players.some((p) => Object.keys(stats[p.id] || {}).length);
    const ps = (pid: string) => {
      const st = stats[pid] || {};
      let fwHit = 0, fwAtt = 0, girC = 0, girElig = 0, puttsTot = 0, puttsHoles = 0;
      for (const h of course) {
        const sc = sp(pid, h.num);
        const vh = validHoleStat(sc, st[h.num]); if (vh.excluded) continue; const cell = vh.cell || {}; // WS-SV — unresolved hole: no stats
        const hp = playerHole(state, pid, h).par;
        if (hp >= 4 && (cell.fir === true || cell.fir === false)) { fwAtt++; if (cell.fir === true) fwHit++; }
        if (sc != null && cell.putts != null) { girElig++; if (sc - cell.putts <= hp - 2) girC++; }
        if (cell.putts != null) { puttsTot += cell.putts; puttsHoles++; }
      }
      return { fwHit, fwAtt, girC, girElig, puttsTot, puttsHoles };
    };
    return (
      <div className="cardstack">
        <Scorecard
          caption={cardCaption}
          holeNums={holeNumsAll} pars={parsAll} yards={yardsAll} sis={sisAll} nines={cardNines}
          showNet={useHcp}
          players={state.players.map((p) => ({
            key: p.id, name: p.name, isMe: p.id === me,
            sub: [useHcp ? (hcpUnset(p) ? "No handicap" : `Handicap ${p.hcp}`) : null, playerCardLabel(state, p.id)].filter(Boolean).join(" \u00b7 ") || undefined,
            scores: course.map((h) => sp(p.id, h.num) ?? null),
            pops: course.map((h) => popsOn(state, p, h)),
            cardLabel: playerCardLabel(state, p.id) || undefined,
            pars: (state as any).playerCards?.[p.id] ? course.map((h) => playerHole(state, p.id, h).par) : undefined,
            // 2C — editing ONLY for an authorized scoring subject (casual: anyone; managed: own card or a
            // coordinator). Other golfers' scores stay readable, never editable.
            canEdit: !state.outing || p.id === me || isAdmin,
            // A1 — the cell badge covers the hole's strokes AND its stats: an unresolved stat refusal stays visible
            // on the card after the editor closes.
            cellStatus: (hi: number) => { const h = course[hi]; const cs = [cellStatus("score", p.id, h.num, sp(p.id, h.num) != null), cellStatus("stat", p.id, h.num, false, "putts"), cellStatus("stat", p.id, h.num, false, "fir")]; return cs.some((c) => c === "conflict" || c === "rejected") ? "attn" : statIssueOf(sp(p.id, h.num), stats[p.id]?.[h.num]) ? "fix" : cs.includes("pending") ? "pending" : undefined; },   // WS-SV — "fix": putts exceed strokes
          }))}
          onCellActivate={(pi, hi) => openEditCell(state.players[pi].id, course[hi].num, "card")}
          notes={nineChunks.length > 1 && nineChunks.some((c) => c.label !== "Out" && c.label !== "In") ? <p className="scard-note">{nineChunks.map((c) => c.label).join(" · ")}</p> : null}
        />
        {anyStats && (
          <ScorecardStats rows={state.players.map((p) => { const s = ps(p.id); return {
            key: p.id, name: p.name, isMe: p.id === me,
            fw: s.fwAtt ? `${s.fwHit}/${s.fwAtt}` : "–", gir: s.girElig ? `${s.girC}/${s.girElig}` : "–", putts: s.puttsHoles ? String(s.puttsTot) : "–",
          }; })} />
        )}
      </div>
    );
  };

  // Scramble: one row per foursome (team ball) — read-only here; team balls are entered on the hole view.
  const tsp = (g: string, n: number) => (state.teamScores?.[g] || {})[n];
  const ScrambleCard = () => (
    <div className="cardstack">
      {groups.length === 0 ? <p className="foot">No foursomes have joined yet.</p> : (
        <Scorecard
          caption={<>{courseName ? <b>{courseName}</b> : <b>Scramble</b>}{` · one team ball per hole · Par ${sumPar(course)}`}</>}
          holeNums={holeNumsAll} pars={parsAll} yards={yardsAll} sis={sisAll} nines={cardNines} rowLabel="team"
          players={groups.map((g) => ({ key: g, name: `Group ${g}`, isMe: g === myGroup, canEdit: false, scores: course.map((h) => tsp(g, h.num) ?? null) }))}
        />
      )}
    </div>
  );

  const _np = (state.name || "Round").split(" — ");
  const roundTitle = _np.length === 2 && _np[0].trim() === _np[1].trim() ? _np[0].trim() : (state.name || "Round");

  return (
    <div className="gs">
      <div className="frame">
        <div className="topbar">
          <div className="mark"><LogoMark size={22} /><span>GS2</span></div>
          <div className="topbar-right">
            <button className="gearbtn" onClick={shareRound} aria-label="Share scorecard"><Share2 size={18} /></button>
            {/* TOUR7b: a tournament round sends chat only to its golfers, so a visitor gets no chat button */}
            {!((state as any).tournament && !isAdmin && !(me && state.players.some((p) => p.id === me))) && <button className="gearbtn chatbtn" onClick={() => { setChatOpen(true); setChatUnread(0); }} aria-label="Group chat">
              <MessageCircle size={18} />{chatUnread > 0 && <span className="chatbadge">{chatUnread > 9 ? "9+" : chatUnread}</span>}
            </button>}
            {(!state.outing || isAdmin) && <button className="gearbtn" onClick={openEdit} aria-label="Edit round"><Settings size={18} /></button>}
            {(() => {
              // Package B B-1 — subtle, honest sync state: conflict/failure > saved-on-device (offline) >
              // waiting-to-sync (online) > confirmed. Never alarming during normal play.
              const conflictN = syncInfo?.conflicts?.length || 0;
              const rejectN = syncInfo?.rejections?.length || 0;
              const pend = (syncInfo?.pending || 0) + (syncInfo?.picks || 0);   // score changes + side-game picks not yet shown back by the round
              if (syncInfo?.storageError || syncInfo?.notStored?.length) return <div className="live sync err" title="Couldn't save on this device"><span className="dot" />Save error</div>;
              const closedN = closedOps.length;   // the round is closed: never "Saving", never LIVE
              if (closedN > 0) return <div className="live sync err" title="The round could not take these changes"><span className="dot" />{closedN} not sent</div>;
              // Obligation 3 — a terminal rejection is unresolved work; never show LIVE while one is outstanding.
              if (rejectN > 0) return <div className="live sync err" title="Some scores were rejected by the server and need attention"><span className="dot" />Fix {rejectN}</div>;
              if (conflictN > 0) return <div className="live sync warn" title="A newer score exists on the server"><span className="dot" />Review {conflictN}</div>;
              // A side-game pick the round refused is unresolved work too: never LIVE while one is waiting for the golfer.
              if ((syncInfo?.pickRefused?.length || 0) > 0) return <div className="live sync warn" title="A side-game pick was not saved"><span className="dot" />Review {syncInfo.pickRefused!.length}</div>;
              // Honest durability: on the in-memory fallback (no IndexedDB) an offline score is NOT durable
              // across a reload, so never show a "saved" indication for it.
              if (pend > 0 && !connected && syncInfo?.durable === false) return <div className="live sync warn" title="Scores can't be stored durably on this device while offline"><span className="dot" />{pend} unsynced</div>;
              if (pend > 0 && !connected) return <div className="live sync dev" title="Saved on this device; will sync when back online"><span className="dot" />Saved · {pend} offline</div>;
              if (pend > 0 && syncInfo?.seatUnconfirmed) return <div className="live sync err" title="This phone is not confirmed for this seat"><span className="dot" />{pend} not sent</div>;
              if (pend > 0) return <div className="live sync wait on"><span className="dot" />Saving {pend}…</div>;
              return <div className={`live ${connected ? "on" : ""}`}><span className="dot" />{connected ? "LIVE" : "···"}</div>;
            })()}
          </div>
        </div>

        {(syncInfo?.conflicts?.length || 0) > 0 && (
          <div className="conflictbar">
            <div className="conflictbar-h">Review {syncInfo.conflicts.length} score{syncInfo.conflicts.length === 1 ? "" : "s"} changed elsewhere</div>
            {syncInfo.conflicts.slice(0, 4).map((c) => {
              const nm = state.players.find((p) => p.id === c.player)?.name?.split(" ")[0] || (c.kind === "teamScore" ? `Team ${c.group}` : "Player");
              const label = c.kind === "stat" ? `${nm} H${c.hole} ${c.key}` : `${nm} · Hole ${c.hole}`;
              return (
                <div className="conflictrow" key={c.opId}>
                  <span className="conflict-what">{label}</span>
                  <span className="conflict-vals">yours <b>{String(c.value ?? "—")}</b> · theirs <b>{String(c.serverValue ?? "—")}</b></span>
                  <span className="conflict-acts">
                    <button className="cf-keep" onClick={() => keepMine(c)}>Keep mine</button>
                    <button className="cf-use" onClick={() => useServer(c)}>Use theirs</button>
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {(syncInfo?.rejections?.length || 0) > 0 && (
          <div className="conflictbar">
            <div className="conflictbar-h">Fix {syncInfo.rejections.length} score{syncInfo.rejections.length === 1 ? "" : "s"} the server couldn't accept</div>
            {syncInfo.rejections.slice(0, 4).map((r) => {
              const nm = state.players.find((p) => p.id === r.player)?.name?.split(" ")[0] || (r.kind === "teamScore" ? `Team ${r.group}` : "Player");
              const label = r.kind === "stat" ? `${nm} H${r.hole} ${r.key}` : `${nm} · Hole ${r.hole}`;
              const why = roundRejectWhy(r.rejected);
              return (
                <div className="conflictrow" key={r.opId}>
                  <span className="conflict-what">{label}</span>
                  <span className="conflict-vals">tried <b>{String(r.value ?? "—")}</b> · {why}</span>
                  <span className="conflict-acts">
                    <button className="cf-keep" onClick={() => retryRejected(r)}>Try again</button>
                    <button className="cf-use" onClick={() => discardRejected(r)}>Discard</button>
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {heldClosed}
        <HeldRoundScores list={ended ? [] : otherSeatOps.filter((e) => e.kind !== "pick" || e.acked)} otherSeat nameOf={heldName} onDiscard={discardHeld} />
        {syncInfo?.seatUnconfirmed && (syncInfo?.pending || 0) + (syncInfo?.picks || 0) > 0 && (
          <div className="conflictbar" data-testid="seat-unconfirmed" role="alert">
            <div className="conflictbar-h">Not sent: this phone is not confirmed for this seat</div>
            <div className="conflictrow">
              <span className="conflict-vals">{(syncInfo?.pending || 0) + (syncInfo?.picks || 0)} {(syncInfo?.pending || 0) + (syncInfo?.picks || 0) === 1 ? "change is" : "changes are"} kept on this phone. Check in again to send {(syncInfo?.pending || 0) + (syncInfo?.picks || 0) === 1 ? "it" : "them"}, or ask the organizer to enter {(syncInfo?.pending || 0) + (syncInfo?.picks || 0) === 1 ? "it" : "them"}.</span>
              {(state as any).regManaged && <span className="conflict-acts"><button className="cf-keep" onClick={() => { location.hash = `#/join/${code}`; }}>Find my name</button></span>}
            </div>
          </div>
        )}
        {(syncInfo?.notStored?.length || 0) > 0 && (
          <div className="conflictbar" data-testid="score-not-stored" role="alert">
            <div className="conflictbar-h">{syncInfo.notStored!.length === 1 ? "A score was" : `${syncInfo.notStored!.length} scores were`} not saved: this phone could not store {syncInfo.notStored!.length === 1 ? "it" : "them"}</div>
            {syncInfo.notStored!.slice(0, 6).map((n) => (
              <div className="conflictrow" key={n.cell}><span className="conflict-what">{n.kind === "teamScore" ? `Team ${n.group}` : state.players.find((p) => p.id === n.player)?.name || "A golfer"} · Hole {n.hole}{n.kind === "stat" ? ` ${n.key === "fir" ? "fairway" : n.key}` : ""}</span><span className="conflict-vals">tried <b>{n.kind === "clear" || n.value == null ? "clear" : String(n.value)}</b></span></div>
            ))}
            <div className="conflictrow"><span className="conflict-vals">Free some storage on the phone, then enter it again.</span><span className="conflict-acts"><button className="cf-use" onClick={dismissNotStored}>Dismiss</button></span></div>
          </div>
        )}
        {(syncInfo?.scoresElsewhere || 0) > 0 && (
          <div className="conflictbar" data-testid="scores-held-elsewhere" role="status"><div className="conflict-vals">{syncInfo.scoresElsewhere} score {syncInfo.scoresElsewhere === 1 ? "change" : "changes"} for this round {syncInfo.scoresElsewhere === 1 ? "was" : "were"} made on this phone under a different sign-in. {syncInfo.scoresElsewhere === 1 ? "It is" : "They are"} kept, and sent only when that golfer signs in here again.</div></div>
        )}
        {((syncInfo?.pickRefused?.length || 0) > 0 || syncInfo?.pickStoreError || (syncInfo?.picksElsewhere || 0) > 0) && (() => {
          // Side-game picks (wolf partner, Bingo Bango Bongo, presses) that did not reach the round as tapped. Nothing
          // is dropped quietly: each refused pick stays here, with the reason, until the golfer dismisses or retries it.
          const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name || "a golfer";
          const refused = syncInfo.pickRefused || [], held = syncInfo.picksElsewhere || 0;
          return (
            <div className="conflictbar" data-testid="pickbar" role="status">
              {(refused.length > 0 || syncInfo.pickStoreError) && <div className="conflictbar-h">Side-game {refused.length + (syncInfo.pickStoreError ? 1 : 0) === 1 ? "pick" : "picks"} not saved</div>}
              {syncInfo.pickStoreError && (
                <div className="conflictrow" data-testid="pick-store-error">
                  <span className="conflict-what">This phone could not store your last pick, so it was not kept.</span>
                  <span className="conflict-vals">Check the phone's storage, then tap it again.</span>
                  <span className="conflict-acts"><button className="cf-use" onClick={dismissPickStoreError}>Dismiss</button></span>
                </div>
              )}
              {refused.slice(0, 6).map((r) => {
                const p = intentOfEntry(r);
                return (
                  <div className="conflictrow" key={r.opId} data-testid="pick-refused">
                    <span className="conflict-what">{p ? pickWhat(p, nameOf) : `Side-game pick on hole ${r.hole}`}</span>
                    <span className="conflict-vals">Not saved: {pickWhy(r.rejected)}.</span>
                    <span className="conflict-acts">
                      {p && pickRetryable(r.rejected) && <button className="cf-keep" onClick={() => retryPick(r)}>Try again</button>}
                      <button className="cf-use" onClick={() => dismissPick(r)}>Dismiss</button>
                    </span>
                  </div>
                );
              })}
              {refused.length > 6 && <div className="conflictrow"><span className="conflict-vals">and {refused.length - 6} more</span></div>}
              {held > 0 && (
                <div className="conflictrow" data-testid="pick-held-elsewhere">
                  <span className="conflict-vals">{held} side-game {held === 1 ? "pick" : "picks"} made on this phone under a different sign-in or seat {held === 1 ? "is" : "are"} kept, and will be sent only when that golfer opens this round here again.</span>
                </div>
              )}
            </div>
          );
        })()}

        {editCell && (() => {
          // OWNER-3 — the ONE shared score-and-statistics editor (strokes + putts + fairway), opened from the
          // hole view dock and from any editable Full Card cell. Every change goes through the durable outbox.
          const ep = state.players.find((p) => p.id === editCell.pid);
          const eIdx = course.findIndex((h) => h.num === editCell.hole);
          const eh = course[eIdx] || { num: editCell.hole, par: 4, yards: 0, si: 0 } as any;
          const ev = (state.scores[editCell.pid] || {})[editCell.hole];
          const est = ((state as any).stats?.[editCell.pid] || {})[editCell.hole] || {};
          const allowed = canEditPid(editCell.pid);
          const scSt = cellStatus("score", editCell.pid, editCell.hole, ev != null);
          const next = eIdx >= 0 && eIdx < course.length - 1 ? course[eIdx + 1] : null;
          // A1 — honest per-field operation state + this cell's unresolved refusals/conflicts with recovery.
          const opOf = (st: string, has: boolean): OpState => st === "rejected" || st === "conflict" ? "rejected" : st === "pending" ? (!connected ? (syncInfo?.durable === false ? "local" : "offline") : "saving") : has ? "saved" : "none";
          const ops = allowed ? { score: opOf(scSt, ev != null), putts: opOf(cellStatus("stat", editCell.pid, editCell.hole, est.putts != null, "putts"), est.putts != null), fairway: opOf(cellStatus("stat", editCell.pid, editCell.hole, est.fir != null, "fir"), est.fir != null) } : undefined;
          const mine = (e: OutboxEntry) => e.player === editCell.pid && e.hole === editCell.hole && (e.kind === "score" || e.kind === "clear" || e.kind === "stat");
          // WS-SV — who may change this golfer's recorded putts (score permission != stat permission).
          const svLock = statLockReason({ recorded: est.putts != null, isSelf: editCell.pid === me, isAdmin, by: (state as any).statBy?.[editCell.pid]?.[editCell.hole]?.putts, myTag: "g:" + (me || "-"), golferName: ep?.name });
          const svSetPutts = (v: number | null) => sendStat(editCell.pid, editCell.hole, "putts", v);
          const issues: EditorIssue[] = !allowed ? [] : [
            ...(syncInfo?.rejections || []).filter(mine).map((r) => ({ id: r.opId, what: opWhat(r),
              why: `tried ${opVal(r)} · ${integrityWhy(r.rejected, { strokes: ev ?? null, putts: est.putts ?? null, value: r.value }) || roundRejectWhy(r.rejected)}`,
              actions: fixActionsFor(r, { strokes: ev ?? null, putts: est.putts ?? null, locked: svLock, setPutts: svSetPutts, retry: () => retryRejected(r), discard: () => discardRejected(r) })
                || [{ label: "Try again", onClick: () => retryRejected(r), primary: true }, { label: "Discard", onClick: () => discardRejected(r) }] })),
            ...(syncInfo?.conflicts || []).filter(mine).map((c) => ({ id: c.opId, what: opWhat(c), why: `changed elsewhere — yours ${opVal(c)}, theirs ${opVal({ ...c, value: c.serverValue })}`,
              actions: [{ label: "Keep mine", onClick: () => keepMine(c), primary: true }, { label: "Use theirs", onClick: () => useServer(c) }] })),
          ];
          const saveNote = !allowed ? null : syncInfo?.storageError ? { tone: "err" as const, text: "Couldn't store this on the device — check storage, then try again." } : undefined;
          return (
            <ScoreEditor
              hole={(() => { const ph = ep ? playerHole(state, ep.id, eh) : eh; return { num: eh.num, par: ph.par, yards: ph.yards || eh.yards, si: ph.si }; })()}
              entity={{ name: ep?.name || "Player", kind: "golfer", isMe: editCell.pid === me, sub: state.outing && ep?.group ? `Group ${ep.group}` : undefined }}
              pops={ep ? popsOn(state, ep, eh) : 0}
              cellId={`${code}:${editCell.pid}:${editCell.hole}:score`}
              value={ev ?? null}
              status={scSt}
              rev={cellBasis("score", editCell.pid, editCell.hole)}
              ackRev={cellAckedRev("score", editCell.pid, editCell.hole)}
              onAdjust={(d) => sendScore(editCell.pid, editCell.hole, Math.max(1, (ev ?? eh.par) + d))}
              onSet={(val) => sendScore(editCell.pid, editCell.hole, val)}
              onClear={() => sendClear(editCell.pid, editCell.hole)}
              onUndo={(val, exp) => val == null ? sendUndo("clear", editCell.pid, editCell.hole, null, exp) : sendUndo("score", editCell.pid, editCell.hole, val, exp)}
              scoreTone={scoreTone}
              stats={{
                putts: (est.putts ?? null) as number | null,
                fairway: fairwayOf(est),
                onPutts: (v) => sendStat(editCell.pid, editCell.hole, "putts", v),
                onFairway: (v) => sendStat(editCell.pid, editCell.hole, "fir", firWire(v)),
              }}
              ops={ops}
              issues={issues}
              puttsLocked={svLock}
              readOnly={!allowed}
              readOnlyNote={state.outing ? "View only — you can score your own group's card." : undefined}
              saveNote={saveNote}
              onClose={closeEditCell}
              onNext={editCell.seq && next ? () => { setEditCell({ ...editCell, hole: next.num, seq: (state.scores[editCell.pid] || {})[next.num] == null }); if (editCell.from === "hole") setHoleIdx(eIdx + 1); } : undefined}
              nextLabel={next ? `Save & next · Hole ${next.num}` : undefined}
            />
          );
        })()}

        {settleOpen && settle && (() => {
          const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name || "Player";
          const money = (v: number) => (v < 0 ? "−$" : "$") + Math.abs(v).toFixed(Number.isInteger(v) ? 0 : 2);
          const venmo = (to: string, amt: number) => {
            const url = `https://venmo.com/?txn=pay&amount=${amt.toFixed(2)}&note=${encodeURIComponent((state.name || "Golf") + " — settle up")}`;
            window.open(url, "_blank");
          };
          const netSorted = Object.entries(settle.net).sort((a, b) => b[1] - a[1]);
          return (
            <Sheet title="Settle up" subtitle={`${Object.keys(settle.byGame).length} game${Object.keys(settle.byGame).length === 1 ? "" : "s"} · live as scores come in`} backdropClassName="chatwrap" className="settlecard" bodyClassName="m9-flex" headClassName="chathead" closeClassName="xbtn" onClose={() => setSettleOpen(false)}>
                <div className="settlebody">
                  <div className="set-h">Who pays whom <span>{settle.tx.length} payment{settle.tx.length === 1 ? "" : "s"}</span></div>
                  {settle.tx.length === 0 ? <div className="set-allsquare">All square — nobody owes anything yet.</div> : settle.tx.map((t, i) => {
                    const key = `${t.from}-${t.to}-${i}`;
                    const done = paid[key];
                    return (
                      <div className={`payrow ${done ? "paid" : ""}`} key={key}>
                        <div className="paywho"><b>{nameOf(t.from)}</b> <span className="payarr">→</span> <b>{nameOf(t.to)}</b></div>
                        <span className="payamt">${t.amount.toFixed(Number.isInteger(t.amount) ? 0 : 2)}</span>
                        {done ? <span className="paiddone"><Check size={15} /> Paid</span> : (
                          <span className="payacts">
                            <button className="vbtn" onClick={() => venmo(t.to, t.amount)}>Venmo</button>
                            <button className="mbtn" onClick={() => setPaid({ ...paid, [key]: true })}>Mark paid</button>
                          </span>
                        )}
                      </div>
                    );
                  })}

                  <div className="set-h">Net for the round</div>
                  {netSorted.map(([id, v]) => (
                    <div className="netrow" key={id}><span className="netnm">{nameOf(id)}{id === me ? <small> · you</small> : ""}</span><span className={`netv ${v >= 0 ? "up" : "down"}`}>{money(v)}</span></div>
                  ))}

                  <div className="set-h">By game</div>
                  {Object.entries(settle.byGame).map(([label, m]) => (
                    <div className="setgame" key={label}>
                      <div className="setgame-h">{label}</div>
                      <div className="setgame-chips">
                        {Object.entries(m).sort((a, b) => b[1] - a[1]).map(([id, v]) => (
                          <span className="setchip" key={id}>{nameOf(id).split(" ")[0]} <b className={v >= 0 ? "up" : "down"}>{money(v)}</b></span>
                        ))}
                      </div>
                    </div>
                  ))}
                  <div className="set-note">Venmo opens prefilled with the amount — pick the person there — or use Mark paid for cash. Updates live; settle once the round's done.</div>
                </div>
            </Sheet>
          );
        })()}

        {liveBlocked && (
          <div className="livenote" role="alert" data-testid="live-blocked">
            <span><b>No connection.</b> {liveBlocked.what} was not sent, and nothing was changed. Do it again when this phone is back online.</span>
            <button onClick={clearLiveBlocked}>Dismiss</button>
          </div>
        )}
        {chatOpen && (
          <Sheet title="Group chat" subtitle={`Everyone in ${code} · keep it quick`} backdropClassName="chatwrap" className="chatcard" bodyClassName="m9-flex" headClassName="chathead" closeClassName="xbtn" onClose={() => setChatOpen(false)}>{/* an unsent message stays as a draft */}
              <div className="chatlog">
                {chatMsgs.length === 0 && <div className="chatempty">No messages yet. Say hi to the group, share where you are, or wave the foursome behind through.</div>}
                {chatMsgs.map((m: any) => {
                  const mine = m.name === myName() && myName() !== "Guest";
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
                <input value={chatText} maxLength={280} placeholder={me ? "Message your group…" : "Claim your name to chat"} disabled={!me}
                  onChange={(e) => setChatText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") sendChatMsg(); }} />
                <button onClick={sendChatMsg} disabled={!me || !chatText.trim()} aria-label="Send"><Send size={18} /></button>
              </div>
              {!me && <div className="chatclaim">Pick your name on the scorecard to join the chat.</div>}
          </Sheet>
        )}

        {editing && (
          <Sheet title="Edit round" backdropClassName="editwrap" className="editcard" onClose={() => setEditing(false)} dirty={JSON.stringify([edFormats, edGames, edHcp, edStakes, edTeams, edG]) !== edBase.current || (!state.outing && hcpChanges(state.players, edPh).length > 0)} dirtyMessage="Discard your changes to this round?">
              <p className="hint left">Changes apply to everyone in this round, live. The course can't be changed here.</p>

              {edG && !state.outing ? (
                /* GAMES9 — the same Format + Side games fields as round setup (searchable picker, rules & settings). */
                <GamesField value={edG} players={state.players.map((p) => ({ id: p.id, name: p.name }))}
                  onChange={(v) => { setEdG(v); const gp = payloadFromGames(v, state as any); setEdFormats(gp.formats); setEdGames(gp.games); }} />
              ) : (
                <>
                  <label className="edlabel">Scoring</label>
                  <div className="chiprow">
                    {FORMAT_DEFS.map((f) => (
                      <button key={f.id} className={`chip ${edFormats[f.id] ? "on" : ""}`} onClick={() => setEdFormats({ ...edFormats, [f.id]: !edFormats[f.id] })}>{f.label}</button>
                    ))}
                  </div>
                </>
              )}

              <label className="edlabel">Handicaps</label>
              <div className="segmented">
                {HCP_DEFS.map((h) => (
                  <button key={h.id} className={`seg-btn ${edHcp === h.id ? "on" : ""}`} onClick={() => setEdHcp(h.id)}>{h.label}</button>
                ))}
              </div>
              {!state.outing && edHcp !== "gross" && <HcpRows players={state.players} value={edPh} onChange={setEdPh} />}
              {state.outing && hcpMine.length > 0 && <button className="linkbtn rhcp-open" data-testid="set-hcps-edit" onClick={() => setHcpOpen(true)}>Golfers’ handicaps</button>}

              {!state.outing && state.players.length === 4 && (edGames.nassau || edGames.vegas || edGames.bestball) && (
                <>
                  <label className="edlabel">Teams <span className="edlabel-opt">— for Nassau, Vegas, Best Ball</span></label>
                  <div className="teampick">
                    {state.players.map((p) => {
                      const on = edTeams.includes(p.id);
                      return (
                        <button key={p.id} className={`teamchip ${on ? "t1" : "t2"}`} onClick={() => toggleEdTeam(p.id)}>
                          <span className="teamchip-side">{on ? "Team 1" : "Team 2"}</span>{p.name}
                        </button>
                      );
                    })}
                  </div>
                  <p className="hint left">{edTeams.length === 2
                    ? `${state.players.filter((p) => edTeams.includes(p.id)).map((p) => p.name).join(" & ")} vs ${state.players.filter((p) => !edTeams.includes(p.id)).map((p) => p.name).join(" & ")}`
                    : "Tap two players to make Team 1 — the other two are Team 2."}</p>
                </>
              )}

              {(() => {
                const money: { id: string; label: string; unit: string }[] = [];
                if (edFormats.skins) money.push({ id: "skins", label: "Skins", unit: "/ skin" });
                if (!state.outing) {
                  if (edGames.nassau) money.push({ id: "nassau", label: "Nassau", unit: "/ segment" });
                  if (edGames.wolf) money.push({ id: "wolf", label: "Wolf", unit: "/ point" });
                  if (edGames.nines) money.push({ id: "nines", label: "Nines", unit: "/ point" });
                  if (edGames.vegas) money.push({ id: "vegas", label: "Vegas", unit: "/ point" });
                  if (edGames.sixes) money.push({ id: "sixes", label: "Sixes", unit: "/ point" });
                  if (edGames.bestball) money.push({ id: "bestball", label: "Best Ball", unit: "/ match" });
                }
                if (!money.length) return null;
                return (
                  <>
                    <label className="edlabel">Stakes <span className="edlabel-opt">— for settle-up, optional</span></label>
                    <div className="stakerows">
                      {money.map((m) => (
                        <div className="stakerow" key={m.id}>
                          <span className="stake-nm">{m.label}</span>
                          <span className="stake-dollar">$</span>
                          <input className="stake-in" inputMode="decimal" placeholder="0" value={edStakes[m.id] || ""}
                            onChange={(e) => setEdStakes({ ...edStakes, [m.id]: e.target.value.replace(/[^0-9.]/g, "") })} />
                          <span className="stake-unit">{m.unit}</span>
                        </div>
                      ))}
                    </div>
                  </>
                );
              })()}

              <div className="editbtns">
                <button className="ghostbtn" onClick={() => setEditing(false)}>Cancel</button>
                <button className="primary" onClick={saveEdit} disabled={!Object.values(edFormats).some(Boolean)}>Save changes</button>
              </div>
          </Sheet>
        )}

        {/* LOAD9 — Leaderboard <-> Play keeps the hole map (PERF8 kept it only across Hole <-> Scorecard): once Play has
            been opened, its view stays mounted but hidden under the Leaderboard, so going back to Play doesn't rebuild
            the satellite map (2.6 s on a slow phone) and the golfer's pan and selected golfer survive. */}
        {tab === "board" && (
          <main className="body">
            <TourEventLink code={code} state={state} />{/* ROUND8 — the one way back to the tournament event */}
            <LeagueRoundLink state={state} />{/* LGDASH9 — the way back to the league week */}
            {sponsors.title && <div className="event-title-banner" data-testid="event-title">{sponsors.title}</div>}{/* Workstream G */}
            {sponsors.banner && (sponsors.banner.img || sponsors.banner.name) && (
              <div className="sponsor-banner" data-testid="sponsor-banner">{sponsors.banner.img && <img src={sponsors.banner.img} alt="" />}{sponsors.banner.name && <span>{sponsors.banner.name}</span>}</div>
            )}
            {settle && (
              <button className="settlebtn" onClick={() => setSettleOpen(true)}>
                <Wallet size={16} /> Settle up<span className="settlebtn-sub">{settle.tx.length} payment{settle.tx.length === 1 ? "" : "s"}</span>
              </button>
            )}
            <div className="seg wrap">
              {boards.filter((b) => b.gameId === (state as any).gameId).map((b) => <button key={b.key} className={`seg-btn ${view === b.key ? "on" : ""}`} onClick={() => setView(b.key)}>{b.name}</button>)}{/* GAMES9 */}
              {enabledFormats.map((f) => (
                <button key={f} className={`seg-btn ${view === f ? "on" : ""}`} onClick={() => setView(f)}>{FORMAT_LABELS[f]}</button>
              ))}
              {state.outing && !(state as any).tournament && <button className={`seg-btn ${view === "teams" ? "on" : ""}`} onClick={() => setView("teams")}>Teams</button>}
              {state.outing && !(state as any).tournament && <button className={`seg-btn ${view === "fieldskins" ? "on" : ""}`} onClick={() => setView("fieldskins")}>Skins</button>}
              {state.outing && !(state as any).tournament && <button className={`seg-btn ${view === "contests" ? "on" : ""}`} onClick={() => setView("contests")}>Contests</button>}
              {state.outing && !(state as any).tournament && <button className={`seg-btn ${view === "flights" ? "on" : ""}`} onClick={() => setView("flights")}>Flights</button>}
              {state.outing && !(state as any).tournament && <button className={`seg-btn ${view === "results" ? "on" : ""}`} onClick={() => setView("results")}>Results</button>}
              {boards.filter((b) => b.gameId !== (state as any).gameId).map((b) => <button key={b.key} className={`seg-btn ${view === b.key ? "on" : ""}`} onClick={() => setView(b.key)}>{b.name}</button>)}{/* GAMES9 side games */}
            </div>

            {canFileLeague && totalThru > 0 && (
              <button className="leaguesubmit" onClick={openLeagueSheet}><Trophy size={15} /> Submit to league</button>
            )}

            {/* PERF8 — panels are CALLED, not mounted as <Panel />: a component defined inside render is a new type on
                every render, so each score/socket update tore the whole panel down and rebuilt it. */}
            {view.startsWith("g:") && boards.some((b) => b.key === view) ? <GameBoard board={boards.find((b) => b.key === view)!} me={me} /> /* GAMES9 */ : view === "teams" ? TeamsPanel() : view === "fieldskins" ? FieldSkinsPanel() : view === "contests" ? ContestsPanel() : view === "flights" ? FlightsPanel() : view === "results" ? ResultsPanel() : (
              <>
                <div className="board">
                  {/* R2-F7 — a net-based view with an UNSET handicap shows the net as PROVISIONAL. */}
                  {standings.map((r, i) => {
                    const v = valueFor(r);
                    const netView = view !== "gross" && state.handicapMode !== "gross";
                    const prov = netView && !r.hcpSet; // handicap not set → this net value is provisional
                    return (
                      <div key={r.id} className={`row ${i === 0 && r.thru > 0 ? "lead" : ""} ${r.id === me ? "self" : ""}`} style={{ animationDelay: `${i * 60}ms` }}>
                        <div className="pos">{i === 0 && r.thru > 0 ? <Crown size={16} strokeWidth={2.2} /> : i + 1}</div>
                        <div className="who"><div className="nm">{r.name}{r.id === me && <em>You</em>}{prov && <span className="prov-tag" title="Handicap not set — net is provisional">PROVISIONAL</span>}</div><div className="mt">Hcp {r.hcpSet ? r.hcp : "—"} · Thru {r.thru === 18 ? "F" : r.thru}</div></div>
                        <div className={`val ${v.cls} ${prov ? "prov" : ""}`}>{r.thru === 0 ? "–" : v.txt}{r.thru > 0 && v.unit && <span className="unit">{v.unit}</span>}</div>
                      </div>
                    );
                  })}
                </div>
                <p className="foot">{totalThru === 0 ? (me ? "No scores yet. Tap Play to start scoring." : "No scores yet.") : standings.length > 0 && standings.every((r) => r.thru >= (state.course?.length || 18)) ? "Final: every hole is scored" : "Updates the instant anyone logs a score"}</p>
                {view !== "gross" && state.handicapMode !== "gross" && standings.some((r) => !r.hcpSet) && (
                  <p className="foot prov-note">Net is provisional without a handicap.
                    {hcpMine.some(hcpUnset) && <button className="linkbtn" data-testid="set-hcps" onClick={() => setHcpOpen(true)}>Set {hcpMine.length > 1 ? "handicaps" : "my handicap"}</button>}</p>
                )}
              </>
            )}
          </main>
        )}
        {(tab === "score" || playKept) && (
          <main className="body" style={tab === "score" ? undefined : { display: "none" }} aria-hidden={tab === "score" ? undefined : true}>
            {/* A league week's card with every hole scored says so where the golfer is scoring, with the way to file it
                (it used to be offered only on the Leaderboard tab, and nothing followed the last hole). */}
            {lgStart && canFileLeague && myCardDone && !lgFiled && (
              <button className="leaguesubmit lg-cardready" data-testid="lg-card-ready" onClick={openLeagueSheet}><Trophy size={15} /> All holes scored. Submit your card to {(state as any).lgStart.league || "the league"}</button>
            )}
            <div className="seg wrap">
              <button className={`seg-btn ${scView === "hole" ? "on" : ""}`} onClick={() => setScView("hole")}>Hole</button>
              <button className={`seg-btn ${scView === "card" ? "on" : ""}`} onClick={() => setScView("card")}>Scorecard</button>{/* ROUND8 (#11): was "Full Card" */}
              {enabledGames.length > 0 && <button className={`seg-btn ${scView === "games" ? "on" : ""}`} onClick={() => setScView("games")}>Games</button>}
            </div>
            {/* PERF8 — (1) the Full Card / Games are CALLED, not mounted (see the leaderboard note): opening the score
                editor or any live update used to remount the whole card. (2) The hole view stays MOUNTED while the Full
                Card or Games show (parked, display:none): switching back no longer rebuilds the satellite map, and
                its camera (a golfer's pan) and the selected golfer survive the switch. */}
            {tab !== "score" ? null /* LOAD9 — parked under the Leaderboard: only the hole view stays */ : scView === "card" ? (state.outing && state.teamMode === "scramble" ? ScrambleCard() : FullCard()) : scView === "games" ? GamesPanel() : null}
            {(
              <div className="perf8-holekeep" style={scView === "hole" ? undefined : { display: "none" }}>
            {/* When the satellite map is up it carries the hole selector itself; show this header
                only for the diagram view or while the map is still loading. */}
            {(!satView || holeFallback /* LOAD9 */) && (<>
            <div className="holehead">
              <button className="nav" aria-label="Previous hole" disabled={!hnav.canPrev} onClick={hnav.prev}><ChevronLeft size={20} /></button>
              <div className="holemid"><div className="hnum">Hole {hole.num}</div><div className="hmeta">Par {hole.par}{hole.yards ? <> · {dispDist(hole.yards)} {dispUnit()}</> : null} · SI {hole.si}</div></div>
              <button className="nav" aria-label="Next hole" disabled={!hnav.canNext} onClick={hnav.next}><ChevronRight size={20} /></button>
            </div>
            <div className="prog"><span style={{ width: `${(hnav.pos / course.length) * 100}%` }} /></div>
            </>)}
            {state.outing && groups.length > 1 && (
              <div className="grpswitch">
                {groups.map((gname) => (
                  <button key={gname} className={effGrp === gname ? "on" : ""} onClick={() => setGrp(gname)}>Group {gname}{me && gname === groupOfP(me) ? " · You" : ""}</button>
                ))}
              </div>
            )}
            {viewOnlyGroup && (
              <div className="rd-viewonly" role="status"><Lock size={14} /> <b>Group {effGrp} — view only.</b>{me && groupOfP(me) ? <button onClick={() => setGrp(groupOfP(me) as string)}>Back to Group {groupOfP(me)}</button> : null}</div>
            )}
            {state.outing && gciLoc && (
              <div className="rd-invite">
                <button className="rd-invite-btn" onClick={() => setShowInvite((v) => !v)} aria-expanded={showInvite}><QrCode size={14} /> {showInvite ? "Hide group QR" : "Invite your group"}</button>
                {showInvite && (
                  <div className="rd-invite-panel">
                    <QRCodeSVG value={`${location.origin}${location.pathname}#/gci/${gciLoc.orgId}/${gciLoc.pub}/${effGrp || "1"}`} size={150} level="M" title="Scan to join this group" />
                    <div className="rd-invite-cap">Others scan to check in and open this same scorecard.</div>
                  </div>
                )}
              </div>
            )}
            <div className="hole-body">
            {/* §3 — ONE authoritative scoring surface. The below-map player scorecards render only in the
                diagram/card view or while the map is still loading; in the satellite view the on-map controls
                (score, fairway, putts, par entry, group chips) are the single scoring interface — no duplicate
                scoring cards underneath, no long page scroll. */}
            {(!satView || holeFallback /* LOAD9 */) && (<>
            {state.outing && state.teamMode === "scramble" ? (
              <div className="cards">
                {(() => {
                  const g = effGrp || "1";
                  const tsMap = state.teamScores?.[g] || {};
                  const ts = tsMap[hole.num];
                  const rel = ts != null ? ts - hole.par : null;
                  const played = course.filter((h) => tsMap[h.num] != null);
                  const toPar = played.reduce((s, h) => s + (tsMap[h.num] - h.par), 0);
                  const adjustTeam = (delta: number) => sendTeamScore(g, hole.num, Math.max(1, (ts ?? hole.par) + delta));
                  const setTeamPar = () => { if (ts == null) sendTeamScore(g, hole.num, hole.par); };
                  return (
                    <div className="pcard self">
                      <div className="pinfo"><div className="pn">Group {g} — team score
                        {played.length > 0 && (
                          <span className={`tpar ${toParClass(toPar)}`}>
                            {toPar > 0 ? <ChevronUp size={13} strokeWidth={2.8} /> : toPar < 0 ? <ChevronDown size={13} strokeWidth={2.8} /> : null}
                            {fmtToPar(toPar)}
                          </span>
                        )}</div>
                        <div className="dots"><span className="ph">one ball · scramble</span></div></div>
                      <ScorePad
                        cellId={`${code}:team:${g}:${hole.num}`}
                        label={`Group ${g} team`}
                        value={ts ?? null}
                        par={hole.par}
                        rel={rel as number | null}
                        status={cellStatus("teamScore", "", hole.num, ts != null, undefined, g)}
                        rev={cellBasis("teamScore", "", hole.num, undefined, g)}
                        ackRev={cellAckedRev("teamScore", "", hole.num, undefined, g)}
                        onAdjust={(d) => adjustTeam(d)}
                        onSet={(v) => sendTeamScore(g, hole.num, v)}
                        onClear={() => sendTeamClear(g, hole.num)}
                        onUndo={(v, exp) => sendUndo("teamScore", "", hole.num, v, exp, undefined, g)}
                        scoreTone={scoreTone}
                      />
                    </div>
                  );
                })()}
              </div>
            ) : (
            <>
            <div className="statline">
              {/* OWNER5B (PREMIUM #38) — a real switch: the control reads as one, its state is the switch, the label never changes */}
              <button type="button" role="switch" aria-checked={!!trackStats} className={`statstoggle ${trackStats ? "on" : ""}`} onClick={toggleStats}><span className="st-sw" aria-hidden="true"><i /></span>Track fairways &amp; putts</button>
            </div>
            <div className="cards">
              {state.players.filter((p) => !state.outing || (p.group || "1") === effGrp).map((p) => {
                const rec = popsOn(state, p, hole);
                const val = (state.scores[p.id] || {})[hole.num];
                const rel = val != null ? val - playerHole(state, p.id, hole).par : null; // this golfer's own par (tee / category)
                const sc = state.scores[p.id] || {};
                const ppPlayed = course.filter((h) => sc[h.num] != null);
                const toPar = ppPlayed.reduce((s, h) => s + (sc[h.num] - playerHole(state, p.id, h).par), 0);
                return (
                  <div key={p.id} className={`pcard ${p.id === me ? "self" : ""}`}>
                    <div className="pinfo"><div className="pn">{p.name}{p.id === me && <em>You</em>}
                      {ppPlayed.length > 0 && (
                        <span className={`tpar ${toParClass(toPar)}`}>
                          {toPar > 0 ? <ChevronUp size={13} strokeWidth={2.8} /> : toPar < 0 ? <ChevronDown size={13} strokeWidth={2.8} /> : null}
                          {fmtToPar(toPar)}
                        </span>
                      )}</div>
                      <div className="dots">{Array.from({ length: rec }).map((_, k) => <i key={k} />)}<span className="ph">{rec ? `${rec} stroke${rec > 1 ? "s" : ""}` : (useHcp ? (hcpUnset(p) ? "no handicap" : p.hcp ? "no stroke here" : "scratch") : "gross") /* OWNER5B (PREMIUM #38) — "scratch" only for a 0 handicap */}</span>
                        {(() => { const oh = playerHole(state, p.id, hole); if (oh === hole || (oh.par === hole.par && oh.si === hole.si)) return null; // tee categories: say why this golfer's par / strokes differ here
                          return <span className="ph" data-testid={`own-row-${p.id}`}>{` \u00b7 ${playerCardLabel(state, p.id) || "Own card"}: par ${oh.par}, SI ${oh.si}`}</span>; })()}</div></div>
                    <ScorePad
                      cellId={`${code}:${p.id}:${hole.num}:score`}
                      label={p.name}
                      value={val ?? null}
                      par={playerHole(state, p.id, hole).par}
                      rel={rel as number | null}
                      status={cellStatus("score", p.id, hole.num, val != null)}
                      rev={cellBasis("score", p.id, hole.num)}
                      ackRev={cellAckedRev("score", p.id, hole.num)}
                      onAdjust={(d) => { const t = Math.max(1, (val ?? hole.par) + d); const m = strokesBlock(t, (state as any).stats?.[p.id]?.[hole.num]?.putts ?? null, p.id === me && trackStats); if (m) { setSvNote({ pid: p.id, hole: hole.num, text: m }); return; } setSvNote(null); adjust(p.id, d); }}
                      onSet={(v) => { const m = strokesBlock(v, (state as any).stats?.[p.id]?.[hole.num]?.putts ?? null, p.id === me && trackStats); if (m) { setSvNote({ pid: p.id, hole: hole.num, text: m }); return; } setSvNote(null); sendScore(p.id, hole.num, v); }}
                      onClear={() => sendClear(p.id, hole.num)}
                      onUndo={(v, exp) => v == null ? sendUndo("clear", p.id, hole.num, null, exp) : sendUndo("score", p.id, hole.num, v, exp)}
                      scoreTone={scoreTone}
                    />
                    {svNote && svNote.pid === p.id && svNote.hole === hole.num && <p className="sv2-step-note" role="alert">{svNote.text}</p>}
                    {trackStats && (() => {
                      const stc = (state.stats?.[p.id] || {})[hole.num] || {};
                      const puttsV = stc.putts as number | undefined;
                      const gir = val != null && puttsV != null ? val - puttsV <= hole.par - 2 : null;
                      return (
                        <div className="statstrip">
                          {hole.par >= 4 && (
                            <div className="statgrp">
                              <span className="stat-lbl">FW</span>
                              {/* STATS9 — Left · Hit · Right, the same choices + wire value as the map dock and the score editor (was hit / miss only: the direction was lost at the source) */}
                              <FairwayPick value={fairwayOf(stc)} onChange={(v) => sendStat(p.id, hole.num, "fir", firWire(v))} />
                            </div>
                          )}
                          <div className="statgrp">
                            <span className="stat-lbl">Putts</span>
                            <button className="pbtn" onClick={() => { if (puttsV == null) return; const n = puttsV - 1; sendStat(p.id, hole.num, "putts", n < 0 ? null : n); }} aria-label="putts minus"><Minus size={13} strokeWidth={2.6} /></button>
                            <span className="pnum">{puttsV ?? "–"}</span>
                            <button className={`pbtn${val != null && (puttsV ?? 0) >= puttsCap(val) ? " sv2-capped" : ""}`} aria-disabled={(val != null && (puttsV ?? 0) >= puttsCap(val)) || undefined} title={val != null && (puttsV ?? 0) >= puttsCap(val) ? "Putts can't be more than strokes" : undefined} onClick={() => { if (val != null && (puttsV ?? 0) >= puttsCap(val)) return; sendStat(p.id, hole.num, "putts", Math.min(puttsCap(val), (puttsV ?? 0) + 1)); }} aria-label="putts plus"><Plus size={13} strokeWidth={2.6} /></button>
                          </div>
                          {gir != null && <span className={`girb ${gir ? "on" : ""}`}>GIR</span>}
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
            </>
            )}
            </>)}
            {sponsors.holes?.[hole.num] && (
              <div className="sponsor-hole" data-testid="sponsor-hole">
                {sponsors.holes[hole.num].img && <img src={sponsors.holes[hole.num].img} alt="" />}
                <span>Hole {hole.num} sponsored by <b>{sponsors.holes[hole.num].name || "our partner"}</b></span>
              </div>
            )}
            <div className="kbd-hint" aria-hidden="true">
              <span className="kbd-hint-lbl">Keyboard</span>
              <span><kbd>1</kbd>–<kbd>9</kbd> score</span>
              <span><kbd>+</kbd> <kbd>−</kbd> adjust</span>
              <span><kbd>⌫</kbd> clear</span>
              <span><kbd>[</kbd> <kbd>]</kbd> hole</span>
            </div>
            {/* WS-A2 — called, not mounted as <ContestCard />: a component defined inside render is a NEW type on every
                render, so each keystroke remounted the input and dropped focus (and the phone keyboard). */}
            {ContestCard()}
            <div className="hole-map-col">
            {(() => {
              // R-SHARED-1 — the everyday (stroke-play / outing / league / tournament) HoleFormatAdapter. Rules and
              // permissions only; the whole personal hole experience is the shared <HoleExperience>.
              const fresh = Date.now() - 30000;
              const groupOthers = Object.entries(positions)
                .filter(([id, p]) => id !== me && (p as any).ts >= fresh)
                .map(([id, p]) => {
                  const pi = state.players.findIndex((x: any) => x.id === id);
                  if (pi < 0) return null;
                  return { lat: (p as any).lat, lng: (p as any).lng, name: state.players[pi].name.split(" ")[0], color: GROUP_COLORS[pi % GROUP_COLORS.length] };
                })
                .filter(Boolean) as { lat: number; lng: number; name: string; color: string }[];
              // Group scores for the on-map totals (you first, then the rest of your group).
              const glPlayers = state.players
                .filter((p) => !state.outing || (p.group || "1") === effGrp)
                .map((p) => {
                  const sc = state.scores[p.id] || {};
                  const ppPlayed = course.filter((h) => sc[h.num] != null);
                  const toPar = ppPlayed.reduce((s, h) => s + (sc[h.num] - h.par), 0);
                  return { id: p.id, name: p.name, isMe: p.id === me, val: sc[hole.num] ?? null, putts: ((state as any).stats?.[p.id]?.[hole.num]?.putts ?? null) as number | null /* SV2 */, toParTxt: ppPlayed.length > 0 ? fmtToPar(toPar) : "", toParCls: toParClass(toPar) };
                })
                .sort((a, b) => (a.isMe ? -1 : 0) - (b.isMe ? -1 : 0));
              const myHcp = state.players.find((p: any) => p.id === me)?.hcp ?? 0;
              const myStats = me ? (state.stats?.[me]?.[hole.num] || {}) : {};
              const myPops = me ? popsOn(state, { id: me, hcp: myHcp }, hole) : 0;
              // Tournament / outing: another group's hole is view-only (the server refuses those writes).
              const scoreHere = !viewOnlyGroup;
              // A scramble outing plays ONE ball per group: the on-map dock is that group's team score (the same
              // cell the diagram view's team card writes), never a golfer's individual score, and it carries no
              // per-golfer handicap strokes, putts or fairway.
              const scr = !!state.outing && state.teamMode === "scramble";
              const scrG = effGrp || "1", scrMap: Record<number, number> = (scr && state.teamScores?.[scrG]) || {}, scrTs = scrMap[hole.num];
              const scrPlayed = course.filter((h) => scrMap[h.num] != null), scrToPar = scrPlayed.reduce((t, h) => t + (scrMap[h.num] - h.par), 0);
              const scrPlayers = [{ id: `team:${scrG}`, name: `Group ${scrG}`, isMe: !!me, val: scrTs ?? null, toParTxt: scrPlayed.length > 0 ? fmtToPar(scrToPar) : "", toParCls: toParClass(scrToPar) }];
              const adapter: HoleFormatAdapter = scr ? {
                kind: "outing",
                label: "Scramble",
                ballMode: "team",
                players: scrPlayers,
                canScore: scoreHere && !!me,
                selectableScoreTarget: false,
                onAdjust: (_id, d) => sendTeamScore(scrG, hole.num, Math.max(1, (scrTs ?? hole.par) + d)),
                onScorePar: () => { if (scrTs == null) sendTeamScore(scrG, hole.num, hole.par); },
                pops: { [`team:${scrG}`]: 0 },
                readOnlyNote: `Group ${effGrp} — view only. You can score your own group.`,
                adviceRestricted: adviceRestricted(state),
                menuExtras: <>
                  {me && <button onClick={() => { setContestVal(""); setContestOpen(true); }}><Trophy size={16} />{hole.par === 3 ? "Closest to the pin" : "Long drive"}</button>}
                  {geo.gps && me ? <button className={share ? "on" : ""} onClick={toggleShare}><Users size={16} />{share ? "Stop sharing my spot" : "Share my spot"}</button> : null}
                </>,
              } : {
                kind: (state as any).tournament ? "tournament" : state.outing ? "outing" : "everyday",
                label: "Stroke play",
                ballMode: "individual",
                players: glPlayers,
                totalsHead: tourMatchHead || undefined, // T6 — "2 UP · thru 7" for a tournament match
                canScore: scoreHere,
                selectableScoreTarget: false,
                onAdjust: (id, d) => adjust(id, d),
                onScorePar: (id) => setPar(id),
                // Pops are shown in the dock caption only alongside stat tracking, exactly as before.
                pops: me && trackStats ? { [me]: myPops } : {},
                track: me ? { on: trackStats, strokes: myPops, fir: (myStats.fir ?? null) as boolean | null, onFir: (v) => sendStat(me, hole.num, "fir", v), fairway: fairwayOf(myStats), onFairway: (v) => sendStat(me, hole.num, "fir", firWire(v)), putts: (myStats.putts ?? null) as number | null, onPutts: (v) => sendStat(me, hole.num, "putts", v) } : undefined,
                readOnlyNote: `Group ${effGrp} — view only. You can score your own group.`,
                adviceRestricted: adviceRestricted(state),
                menuExtras: <>
                  {me && <button className={trackStats ? "on" : ""} onClick={toggleStats}><Target size={16} />{trackStats ? "Hide putts & fairway" : "Track putts & fairway"}</button>}
                  {state.outing && me && <button onClick={() => { setContestVal(""); setContestOpen(true); }}><Trophy size={16} />{hole.par === 3 ? "Closest to the pin" : "Long drive"}</button>}
                  {geo.gps && me ? <button className={share ? "on" : ""} onClick={toggleShare}><Users size={16} />{share ? "Stop sharing my spot" : "Share my spot"}</button> : null}
                </>,
                diagramExtras: <>
                  {geo.gps && me && (
                    <button className={`sharebtn ${share ? "on" : ""}`} onClick={toggleShare}>
                      <Users size={14} />{!share ? "Share my spot with the group" : shareStatus === "active" ? "Sharing my spot — tap to stop" : shareStatus === "pending" ? "Starting to share… — tap to stop" : "Sharing (reconnecting…) — tap to stop"}
                    </button>
                  )}
                  {geo.gps && !me && <div className="loc-err" style={{ color: "var(--mut)" }}>Claim your name on the scorecard to share your spot with the group.</div>}
                </>,
              };
              return (<>
                {isSandboxRound && (
                  <div className="sim-bar" data-testid="sim-bar" role="group" aria-label="Test round: simulated position">
                    <span className="sim-bar-l"><b>Test round</b>{simAt ? " · simulated position" : " · not counted in your stats"}</span>
                    <span className="sim-bar-b">{([["", "Off"], ["tee", "Tee"], ["mid", "Mid-hole"], ["green", "Green"]] as const).map(([k, l]) => <button key={k || "off"} className={simAt === k ? "on" : ""} aria-pressed={simAt === k} onClick={() => setSimAt(k)}>{l}</button>)}</span>
                  </div>
                )}
                <HoleExperience adapter={adapter} hole={hole} nav={hnav} geometry={hgeo} gps={geoView}
                  shotsKey={`gs:shots:${code}:${shotIdentity}`} satView={satView} gpsToggle={toggleGps}
                  locating={geoLoading} courseName={courseName} teeName={(state as any).teeName || null}
                  others={groupOthers} parked={scView !== "hole" || tab !== "score" /* PERF8, LOAD9 */} />
              </>);
            })()}
            </div>
            </div>
            {(state.games?.sixes || state.games?.nassau) && state.players.length === 4 && (() => {
              const blocks: any[] = [];
              const teamNames = (t: any[]) => t.map((p) => p.name).join("/");
              const statusOf = (a: any[], b: any[], lo: number, hi: number) => {
                const u = holesUp(state, a, b, lo, hi);
                return u === 0 ? "all square" : `${teamNames(u > 0 ? a : b)} ${Math.abs(u)} up`;
              };
              const render = (key: string, label: string, a: any[], b: any[], lo: number, hi: number, game: "sixes" | "nassau") => {
                const up = holesUp(state, a, b, lo, hi);
                const all = ((state.presses as any)?.[game] || []) as number[];
                const pressList = all.filter((h) => h >= lo && h <= hi).sort((x, y) => x - y)
                  .map((start) => ({ start, status: statusOf(a, b, start, hi) }));
                if (up === 0 && pressList.length === 0) return; // hide until a team is down
                const down = up > 0 ? b : up < 0 ? a : null;
                const onDown = !!me && !!down && down.some((p: any) => p.id === me);
                const activePress = pressList.length ? pressList[0].start : null; // one at a time
                const canStart = onDown && activePress == null && hole.num < hi;
                const canUndo = onDown && activePress != null;
                blocks.push(
                  <div className="pressbar" key={key}>
                    <div className="wolf-head">{label}: <b>{up === 0 ? "all square" : `${teamNames(up > 0 ? a : b)} ${Math.abs(up)} up`}</b></div>
                    {pressList.map((pr, i) => (<div className="presrow light" key={i}>Press from {pr.start}: {pr.status}</div>))}
                    {canStart && (
                      <button className="pressbtn" onClick={() => sendPress(game, hole.num)}>Press — start a new bet from here</button>
                    )}
                    {canUndo && (
                      <button className="pressbtn on" onClick={() => sendPress(game, activePress as number)}>Undo press (from {activePress})</button>
                    )}
                  </div>
                );
              };
              if (state.games?.sixes) {
                const seg = sixesSegs(state.players).find((s) => hole.num >= s.lo && hole.num <= s.hi);
                if (seg) render("sixes", `Sixes · Holes ${seg.lo}\u2013${seg.hi}`, seg.a, seg.b, seg.lo, seg.hi, "sixes");
              }
              if (state.games?.nassau) {
                const t1 = [state.players[0], state.players[1]], t2 = [state.players[2], state.players[3]];
                const lo = hole.num <= 9 ? 1 : 10, hi = hole.num <= 9 ? 9 : 18, label = hole.num <= 9 ? "Front 9" : "Back 9";
                render("nassau", `Nassau · ${label}`, t1, t2, lo, hi, "nassau");
              }
              return blocks;
            })()}
            {state.games?.wolf && (state.players.length === 3 || state.players.length === 4) && (() => {
              const wolf = state.players[(hole.num - 1) % state.players.length];
              const others = state.players.filter((p) => p.id !== wolf.id);
              const pick = (state.wolf || {})[hole.num];
              return (
                <div className="wolfbar">
                  <div className="wolf-head">Wolf this hole: <b>{wolf.name}</b> — pick a partner or go lone</div>
                  <div className="wolf-picks">
                    {others.map((p) => (
                      <button key={p.id} className={pick === p.id ? "on" : ""} onClick={() => sendWolfPick(hole.num, pick === p.id ? null : p.id)}>{p.name}</button>
                    ))}
                    <button className={`lone ${pick === "lone" ? "on" : ""}`} onClick={() => sendWolfPick(hole.num, pick === "lone" ? null : "lone")}>Lone Wolf</button>
                  </div>
                </div>
              );
            })()}
            {state.games?.bbb && (() => {
              const cur = (state.bbb || {})[hole.num] || {};
              const rows: { key: "bingo" | "bango" | "bongo"; label: string; note: string }[] = [
                { key: "bingo", label: "Bingo", note: "first on green" },
                { key: "bango", label: "Bango", note: "closest once all on" },
                { key: "bongo", label: "Bongo", note: "first in the hole" },
              ];
              return (
                <div className="bbbbar">
                  <div className="wolf-head">Bingo Bango Bongo — tap who won each on hole {hole.num}</div>
                  {rows.map((r) => (
                    <div className="bbbrow" key={r.key}>
                      <div className="bbblabel">{r.label} <em>{r.note}</em></div>
                      <div className="wolf-picks">
                        {state.players.map((p) => (
                          <button key={p.id} className={cur[r.key] === p.id ? "on" : ""}
                            onClick={() => sendBbb(hole.num, r.key, cur[r.key] === p.id ? null : p.id)}>{p.name}</button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
            {!satView && <p className="foot">Tap the number to log par · everyone sees it immediately</p>}
              </div>
            )}
          </main>
        )}

        <nav className="tabs">
          {/* ROUND8 (#11, PREMIUM §2.6) — "Play" is the scoring destination (Hole | Scorecard inside); "Leave" says what the
              first tab does (it opens the leave / end sheet, it never went straight Home). */}
          <button onClick={() => setLeaving(true)} aria-label="Leave round"><R8LogOut size={17} /><span>Leave</span></button>
          <button className={tab === "board" ? "on" : ""} onClick={() => setTab("board")}><Trophy size={17} /><span>Leaderboard</span></button>
          <button className={tab === "score" ? "on" : ""} onClick={() => setTab("score")}><R8Flag size={17} /><span>Play</span></button>
        </nav>

        {hcpOpen && <RoundHandicaps players={hcpMine} onSave={(c) => sendSetHcps(adminToken, c)} onClose={() => setHcpOpen(false)} />}

        {!claimed && (state as any).tournament && (
          <TourJoinSheet code={code} state={state} onWatch={() => claim(null)} onEntered={() => { // OWNER5B (TOUR7)
            const pid = localStorage.getItem(`gs:me:${code}`);
            if (pid && localStorage.getItem(`gs:claimed:${code}`) === "1") { try { sessionStorage.removeItem(`gs:openScore:${code}`); } catch { /* */ } resumeAfterClaim.current = true; setMe(pid); setClaimed(true); }
          }} />
        )}
        {!claimed && !(state as any).tournament && (
          /* MODAL9 — a required step: closing never joins or claims a seat ("Just watching" stays an explicit
             choice). X / Escape / Back leave to Home with nothing changed; a typed name asks before it is discarded. */
          <Sheet title={state.outing ? (joinGroup ? `Join Group ${joinGroup}` : "Join the outing") : "Join this round"} subtitle={[state.outing && state.name !== state.courseName ? state.name : "", state.courseName].filter(Boolean).join(" · ") || undefined} onClose={() => { location.hash = "#/"; }} backdropClose={false} dirty={!!joinName.trim() && joinName.trim() !== joinSeed.name} dirtyMessage="Leave without joining? Your name isn't saved yet." testId="join-sheet">
            {state.outing && (state as any).regManaged && !isCreator ? (
              /* A club-run outing with registration: groups come from the club's list, so nobody adds themselves here
                 (the server refuses it). The golfer finds their name and checks in with their group instead. */
              <div data-testid="join-managed">
                <p>The club sets the groups for this outing. Find your name to check in with your group and open its scorecard.</p>
                {joinErr && <p className="err" role="alert">{joinErr}</p>}
                <button className="primary" onClick={() => { location.hash = `#/join/${code}`; }}>Find my name</button>
                <button className="ghostbtn" onClick={() => claim(null)}>Just watching</button>
              </div>
            ) : state.outing ? (
              <>
                <p>{joinGroup ? "Add yourself to this foursome." : "Pick your foursome and add yourself."}</p>
                {joinErr && <p className="err" role="alert" data-testid="join-err">{joinErr}</p>}
                {!joinGroup && (
                  <label className="joinrow">Foursome
                    <select className="hcpin" value={pickG} onChange={(e) => setPickGroup(e.target.value)} data-testid="join-group">
                      {Array.from({ length: maxGroups }, (_, i) => String(i + 1)).map((n) => <option key={n} value={n}>Group {n}</option>)}
                    </select>
                  </label>
                )}
                <input className="admin-pw" placeholder="Your name" value={joinName} onChange={(e) => setJoinName(e.target.value)} />
                <label className="joinrow">Handicap
                  <input className="hcpin" type="number" inputMode="numeric" min={0} max={54} placeholder="None" aria-label="Handicap" data-testid="join-hcp" value={joinHcp} onChange={(e) => setJoinHcp(e.target.value)} />
                </label>
                <button className="primary" disabled={!joinName.trim()} onClick={doJoin}>Join{joinGroup ? ` Group ${joinGroup}` : ` Group ${pickG}`}</button>
                <button className="ghostbtn" onClick={() => claim(null)}>{isCreator ? "Just organizing" : "Just watching"}</button>
              </>
            ) : (
              <>
                <p>Pick your name, or add yourself.</p>
                {state.players.length > 0 && (
                  <div className="claimlist">{state.players.map((p) => (<button key={p.id} onClick={() => claim(p.id)}>{p.name}<span>{hcpUnset(p) ? "No handicap" : `Hcp ${p.hcp}`}</span></button>))}</div>
                )}
                <div className="joinadd">
                  <input className="admin-pw" placeholder="Your name" value={joinName} onChange={(e) => setJoinName(e.target.value)} />
                  <label className="joinrow">Handicap
                    <input className="hcpin" type="number" inputMode="numeric" min={0} max={54} placeholder="None" aria-label="Handicap" data-testid="join-hcp" value={joinHcp} onChange={(e) => setJoinHcp(e.target.value)} />
                  </label>
                  <button className="primary" disabled={!joinName.trim()} onClick={doJoin}>Add me</button>
                </div>
                <button className="ghostbtn" onClick={() => claim(null)}>Just watching</button>
              </>
            )}
          </Sheet>
        )}

        <input ref={spFileIn} type="file" accept="image/png,image/jpeg,image/webp" onChange={onSpFile} style={{ display: "none" }} data-testid="spm-file" />
        {sponsorsOpen && (
          <Sheet title="Event branding" className="sheet sponsor-sheet" onClose={() => setSponsorsOpen(false)} testId="sponsor-sheet">
            <p className="spm-err" role="alert" data-testid="spm-err">{spErr}</p>
            <div className="spm-sec">
              <label className="spm-lbl" htmlFor="spm-title">Event title banner</label>
              <input id="spm-title" className="admin-pw" style={{ margin: "0 0 8px" }} placeholder="e.g. Members Charity Classic" maxLength={60} defaultValue={sponsors.title || ""} onBlur={(e) => { if (e.target.value.trim() !== (sponsors.title || "")) saveSponsors({ ...sponsors, title: e.target.value.trim() }); }} data-testid="spm-title" />
            </div>
            <div className="spm-sec">
              <label className="spm-lbl">Leaderboard banner</label>
              <input className="admin-pw" style={{ margin: "0 0 8px" }} placeholder="Sponsor name" maxLength={60} aria-label="Leaderboard sponsor name" key={"bn" + (sponsors.banner ? 1 : 0)} defaultValue={sponsors.banner?.name || ""} onBlur={(e) => { if (e.target.value.trim() !== (sponsors.banner?.name || "")) saveSponsors({ ...sponsors, banner: { ...(sponsors.banner || {}), name: e.target.value.trim() } }); }} data-testid="spm-banner-name" />
              <div className="spm-row">
                <button className="addp" onClick={() => pickSpImg("banner")}><Camera size={14} /> {sponsors.banner?.img ? "Change logo" : "Add logo"}</button>
                {sponsors.banner?.img && <img className="spm-prev" src={sponsors.banner.img} alt="" />}
                {sponsors.banner && <button className="linkbtn" onClick={() => saveSponsors({ ...sponsors, banner: null })}>Remove</button>}
              </div>
            </div>
            <div className="spm-sec">
              <label className="spm-lbl">Hole sponsors</label>
              <div className="spm-row">
                <select className="admin-pw" style={{ margin: 0, flex: 1 }} value={spHole} onChange={(e) => setSpHole(Number(e.target.value))}>{course.map((h) => <option key={h.num} value={h.num}>Hole {h.num}</option>)}</select>
                <button className="addp" onClick={() => pickSpImg("hole")}><Camera size={14} /> {spImg ? "Logo added" : "Logo"}</button>
              </div>
              <input className="admin-pw" style={{ margin: "8px 0" }} placeholder={`Sponsor name for hole ${spHole}`} maxLength={60} aria-label={`Sponsor name for hole ${spHole}`} value={spName} onChange={(e) => setSpName(e.target.value)} data-testid="spm-hole-name" />
              <button className="primary" disabled={!spName && !spImg} onClick={addHoleSponsor}>Add to hole {spHole}</button>
              {Object.keys(sponsors.holes || {}).length > 0 && (
                <div className="spm-list">
                  {Object.keys(sponsors.holes).map(Number).sort((a, b) => a - b).map((h) => (
                    <div className="spm-item" key={h}>{sponsors.holes[h].img && <img src={sponsors.holes[h].img} alt="" />}<b>Hole {h}</b><span>{sponsors.holes[h].name}</span><button onClick={() => removeHoleSponsor(h)} aria-label={`Remove the hole ${h} sponsor`}><X size={16} /></button></div>
                  ))}
                </div>
              )}
            </div>
            <button className="ghostbtn" onClick={() => setSponsorsOpen(false)}>Done</button>
          </Sheet>
        )}

        {leagueSheet && (
          <Sheet title={lgStart ? `Submit to ${(state as any).lgStart.league || "the league"}` : "Submit to a league"} onClose={() => { setLeagueSheet(false); setLeagueMsg(""); }} testId="league-submit-sheet">{/* LGDASH9 + MODAL9: shared Sheet — X / Escape / Back close; closing files nothing */}
            <p style={{ fontSize: 13.5, color: "var(--mut)", margin: "0 0 10px" }}>{lgStart ? `Files your card for ${(state as any).lgStart.eventName || "this league week"}. ` : "Files this round as the league result for its date. "} Your card is recorded; playing partners and substitutes confirm theirs in Leagues. A card is filed once every hole is scored and synced.</p>{/* WS-LG: names never attribute a card */}
            {lgList().map((l) => (
              <button className="sharebig" key={l.code} disabled={leagueDone.includes(l.code) || leagueMsg === "Submitting…"} onClick={() => submitLeague(l.code)} style={{ marginBottom: 8 }}>{leagueDone.includes(l.code) ? <Check size={16} /> : <Trophy size={16} />} {l.name}{leagueDone.includes(l.code) ? " · submitted" : ""}</button>
            ))}
            <LeagueReadiness r={leagueReady} compact />{/* LGCID */}
            {leagueMsg && <p className="hint" style={{ textAlign: "center" }}>{leagueMsg}</p>}
            {leagueAck && <button className="lgr-ack" onClick={() => submitLeague(leagueAck, true)}>File anyway: a phone hasn't checked in (noted in the week's history)</button>}
            <button className="ghostbtn" onClick={() => { setLeagueSheet(false); setLeagueMsg(""); }}>{leagueDone.length ? "Done" : "Cancel"}</button>
          </Sheet>
        )}

        {inviteOpen && !state.outing && (
          /* MODAL9 (owner A5) — "Invite your group" had no way out but "Start scoring"; the owner had to force-close
             the app. Now: the shared Sheet's X / Escape / Back close it and show the round (nothing is scored or
             started by closing), plus explicit "Back to Home" (round kept, resumable) and "Cancel round" exits. */
          <Sheet title="Invite your group" className="sheet m9-invite" onClose={() => setInviteOpen(false)} testId="invite-sheet">
            {inviteCancel ? (
              <>
                <p className="m9-msg">Cancel this round? {Object.values((state as any).scores || {}).some((m: any) => m && Object.keys(m).length > 0) ? "Scores already entered stay in your history as an ended round." : "Nobody has scored yet."} Partners who joined will see it ended.</p>
                <button className="dangerbtn" onClick={endRoundAndExit}>Cancel round</button>
                <button className="ghostbtn" onClick={() => setInviteCancel(false)}>Keep the round</button>
              </>
            ) : (
              <>
                <p>Partners scan this (or use the code) to join and score on the same card — no sign-in needed.</p>
                <div className="rd-qr" data-join-url={`${location.origin}/#/r/${code}`}>
                  <QRCodeSVG value={`${location.origin}/#/r/${code}`} size={150} level="M" title="Scan to join this round" />
                </div>
                <button className="codepill sheetcode" onClick={copyCode}>{copied ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Code {code}</>}</button>
                <InvitePanel to={`#/r/${code}`} qr={false} code={false} title={state?.name || "Round"} text={`Join my round${(state as any).courseName ? ` at ${(state as any).courseName}` : ""} on GS2.`} />{/* P13-H; the QR above stays the round's own code, so it works with no signal */}
                <button className="primary" onClick={() => setInviteOpen(false)} style={{ marginTop: 10 }}>Start scoring</button>
                <div className="m9-invite-row">
                  <button className="ghostbtn m9-invite-home" onClick={leaveKeep}>Back to Home</button>
                  <button className="ghostbtn m9-invite-cancel" onClick={() => setInviteCancel(true)}>Cancel round</button>
                </div>
                <p className="m9-invite-note">The round is saved — resume it any time from Home.</p>
              </>
            )}
          </Sheet>
        )}
        {leaving && (
          <Sheet title={roundTitle} onClose={() => setLeaving(false)} testId="leave-sheet">{/* MODAL9 — X / Escape / Back = Stay */}
            {/* ROUND8 (PREMIUM §2.6) — the leave choices come first, so they are never scrolled below the share / outing tools. */}
            <p>Leave keeps the round so you can resume it from Home. End it when you’re done for the day.</p>
            <button className="primary" onClick={leaveKeep}>Leave — keep it</button>
            <button className="dangerbtn" onClick={endRoundAndExit}>End round</button>
            <button className="ghostbtn" onClick={() => setLeaving(false)}>Stay</button>
            <div className="r8-leave-sep" aria-hidden="true" />
            <button className="codepill sheetcode" onClick={copyCode}>{copied ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Code {code}</>}</button>
            <button className="sharebig" onClick={shareRound}><Share2 size={16} /> Share live scorecard</button>
            {!state.outing && (
              <div className="rd-qr" data-join-url={`${location.origin}/#/r/${code}`}>
                <QRCodeSVG value={`${location.origin}/#/r/${code}`} size={148} level="M" title="Scan to join this round" />
                <span className="rd-qr-cap">Playing partners scan this to join and score on the same card — no sign-in needed.</span>
              </div>
            )}
            {state.outing && isAdmin && (
              <button className="sharebig" onClick={() => { setLeaving(false); setSponsorsOpen(true); }} style={{ marginTop: 8 }}><Camera size={16} /> Event branding and sponsors</button>
            )}
            {state.outing && (
              <div className="grouplink">
                <span className="gl-label">Send a foursome their join link</span>
                <div className="gl-row">
                  <button onClick={() => setShareGrp((g) => Math.max(1, g - 1))} aria-label="fewer"><Minus size={16} /></button>
                  <b>Group {shareGrp}</b>
                  <button onClick={() => setShareGrp((g) => Math.min(36, g + 1))} aria-label="more"><Plus size={16} /></button>
                  <button className="glcopy" onClick={() => copyGroupLink(shareGrp)}>{gCopied ? "Copied" : "Copy link"}</button>
                </div>
                <p className="gl-hint">They open it, type their name, and land on Group {shareGrp}.</p>
              </div>
            )}
            {state.outing && isAdmin && (
              <div className="adminpanel">
                <span className="gl-label">Outing admin</span>
                <div className="adminrules">
                  <span>Handicaps</span>
                  <div className="modetoggle">
                    <button className={state.handicapMode === "perHole" ? "on" : ""} onClick={() => sendSetRules(adminToken, { handicapMode: "perHole" })}>Per-hole</button>
                    <button className={state.handicapMode === "course" ? "on" : ""} onClick={() => sendSetRules(adminToken, { handicapMode: "course" })}>Course</button>
                    <button className={state.handicapMode === "gross" ? "on" : ""} onClick={() => sendSetRules(adminToken, { handicapMode: "gross" })}>Off</button>
                  </div>
                </div>
                {groups.length === 0 ? <p className="gl-hint">No foursomes have joined yet.</p> : (
                  <div className="admingroups">
                    {groups.map((g) => {
                      const members = state.players.filter((p) => (p.group || "1") === g);
                      return (
                        <div className="admingroup" key={g}>
                          <div className="ag-head"><b>Group {g}</b>
                            <button className="ag-del" onClick={async () => { if (await askConfirm(`Group ${g} and every score entered for it will be removed for everyone.`, { title: `Delete Group ${g}?`, confirmLabel: "Delete group", danger: true })) sendDeleteGroup(adminToken, g); }}>Delete</button>
                          </div>
                          <div className="ag-members">
                            {members.map((p) => (
                              <span className="ag-chip" key={p.id}>{p.name}
                                <button onClick={async () => { if (await askConfirm(`${p.name} and their scores will be removed from this round.`, { title: `Remove ${p.name}?`, confirmLabel: "Remove", danger: true })) sendRemovePlayer(adminToken, p.id); }} aria-label={`Remove ${p.name}`}>×</button>
                              </span>
                            ))}
                            {members.length === 0 && <em className="gl-hint">empty</em>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {!(state as any).orgId && !(state as any).tournament && adminToken && <DeleteComp comp={{ kind: "outing", code, token: adminToken }} name={state.name || "Outing"} onDeleted={() => { location.hash = ""; }} />}
              </div>
            )}
          </Sheet>
        )}
      </div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="gs"><div className="frame">
      <div className="topbar"><div className="mark"><LogoMark size={22} /><span>GS2</span></div></div>
      {children}
    </div></div>
  );
}
