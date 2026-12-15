import { useState, useMemo, useEffect, useRef, lazy, Suspense } from "react";
import { Minus, Plus, Crown, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, Trophy, ClipboardList, Copy, Check, X, Home, Settings, MapPin, Users, Share2, MessageCircle, Send, Wallet, Target, Camera, RefreshCw, QrCode } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { LogoMark } from "../components/Logo";
import HoleMap from "../components/HoleMap";
import ScorePad from "../components/ScorePad";
// MapLibre is heavy, so the satellite view is split into its own chunk and only
// downloaded when a player actually opens a hole map.
const HoleMapGL = lazy(() => import("../components/HoleMapGL"));
import { useRound } from "../lib/useRound";
import { suggestAdvance, confirmRepeat, geometryIntegrity } from "../lib/holeNav";
import { chooseMode, watchOptions, accuracyState, adoptFix, isValidFix, distanceMode, distanceModeLabel, type WatchMode } from "../lib/gpsPolicy";
import { pushRound, getAccount } from "../lib/account";
import { getBag } from "../lib/bag";
import { dispDist, dispUnit } from "../lib/prefs";
import { getLeagues, submitToLeague } from "../lib/leagues";
import { computeStandings, computeGames, computeTeams, computeFieldSkins, strokesOn, toParClass, fmtToPar, holesUp, sixesSegs, scoreTone, FORMAT_DEFS, HCP_DEFS, GAME_DEFS, computeMoney, netFromGames, settleUp } from "../lib/golf";

const FORMAT_LABELS: Record<string, string> = { net: "Net", gross: "Gross", stableford: "Stableford", chicago: "Chicago", skins: "Skins", card: "Full card", games: "Games", teams: "Teams" };

const GROUP_COLORS = ["#e8833a", "#1f9d6b", "#d24b6a", "#8b5cf6", "#0ea5a4", "#d4a017", "#2563eb", "#db2777", "#65a30d", "#c2410c"];

// Shot tracking: distance between two lat/lng points in yards, and the club list.
const havM = (a: number[], b: number[]) => { const R = 6371000, d = Math.PI / 180; const dLa = (b[0] - a[0]) * d, dLn = (b[1] - a[1]) * d; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * d) * Math.cos(b[0] * d) * Math.sin(dLn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const toYds = (m: number) => Math.round(m * 1.09361);

// B-4 — bounded offline hole-map cache. Stores a loaded map under its stable key and keeps an LRU index so
// at most CACHE_MAX courses are retained (a season of courses never fills storage). Prunes the oldest when
// over the cap, and self-heals if storage is full by dropping the index.
const HOLEMAP_CACHE_MAX = 8;
function cacheHoleMap(key: string, data: any) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
    const idxKey = "gs:holemap:index";
    let idx: string[] = [];
    try { idx = JSON.parse(localStorage.getItem(idxKey) || "[]"); } catch { idx = []; }
    idx = idx.filter((k) => k !== key); idx.push(key); // move-to-most-recent
    while (idx.length > HOLEMAP_CACHE_MAX) { const old = idx.shift(); if (old) { try { localStorage.removeItem(old); } catch { /* */ } } }
    localStorage.setItem(idxKey, JSON.stringify(idx));
  } catch {
    // Storage full — drop this map rather than throwing; the course just won't be available offline.
    try { localStorage.removeItem(key); } catch { /* */ }
  }
}
const CLUBS = ["Dr", "3w", "5w", "Hyb", "3i", "4i", "5i", "6i", "7i", "8i", "9i", "PW", "GW", "SW", "LW"];

// Resize an uploaded logo to a small PNG data URL (keeps transparency, stays out of the live state).
async function fileToPngDataUrl(file: File, max = 240): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
  const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
  canvas.getContext("2d")!.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL("image/png");
}

export default function Round({ code, joinGroup }: { code: string; joinGroup?: string | null }) {
  // Identity is read first so it can be handed to the live hook for server-side scoping.
  const [me, setMe] = useState<string | null>(() => localStorage.getItem(`gs:me:${code}`));
  const [claimed, setClaimed] = useState(() => localStorage.getItem(`gs:claimed:${code}`) === "1");
  const isCreator = localStorage.getItem(`gs:creator:${code}`) === "1";
  const adminToken = localStorage.getItem(`gs:admin:${code}`) || "";
  const isAdmin = !!adminToken || isCreator;
  const { state, connected, missing, positions, syncInfo, sendScore, sendClear, sendWolfPick, sendBbb, sendPress, sendSixesMode, sendAddPlayer, sendTeamScore, sendTeamMode, sendDeleteGroup, sendRemovePlayer, sendSetRules, sendShareStart, sendPos, sendPosClear, sendEndPositions, shareStatus, sendChat, sendStat, sendContest, keepMine, useServer, discardRejected, cellStatus, sendTeamClear, cellBasis, cellAckedRev, sendUndo } = useRound(code, me, adminToken);
  const [tab, setTab] = useState<"board" | "score">("board");
  const [view, setView] = useState("net"); // a scoring format (leaderboard side)
  const [scView, setScView] = useState<"hole" | "card" | "games">("hole"); // scorecard side
  const [holeIdx, setHoleIdx] = useState(0);
  const [editCell, setEditCell] = useState<{ pid: string; hole: number } | null>(null); // Full-Card inline edit target
  const editOpenerRef = useRef<HTMLElement | null>(null); // 2C — element to restore focus to when the edit dialog closes
  const openEditCell = (pid: string, hole: number) => { try { editOpenerRef.current = (document.activeElement as HTMLElement) || null; } catch { editOpenerRef.current = null; } setEditCell({ pid, hole }); };
  const closeEditCell = () => { setEditCell(null); const el = editOpenerRef.current; editOpenerRef.current = null; setTimeout(() => { try { el?.focus(); } catch { /* */ } }, 0); };
  const [trackStats, setTrackStats] = useState(() => { try { return localStorage.getItem("gs:trackStats") !== "0"; } catch { return true; } });
  const toggleStats = () => setTrackStats((v) => { const n = !v; try { localStorage.setItem("gs:trackStats", n ? "1" : "0"); } catch { /* */ } return n; });
  // Shot tracking (device-local, personal): { holeNum: [{club, lat, lng, ts, dist}] }
  const [shots, setShots] = useState<Record<number, any[]>>(() => { try { return JSON.parse(localStorage.getItem(`gs:shots:${code}`) || "{}"); } catch { return {}; } });
  const [club, setClub] = useState("Dr");
  const [shotsOpen, setShotsOpen] = useState(false);
  const [contestVal, setContestVal] = useState("");
  const lastCloudPush = useRef(0);
  const [leagueSheet, setLeagueSheet] = useState(false);
  const [leagueMsg, setLeagueMsg] = useState("");
  // Sponsor logos (outing, admin-managed). Kept in a separate store, not the live round state.
  const [sponsors, setSponsors] = useState<any>({ banner: null, holes: {} });
  const [sponsorsOpen, setSponsorsOpen] = useState(false);
  const [spHole, setSpHole] = useState(1);
  const [spName, setSpName] = useState("");
  const [spImg, setSpImg] = useState("");
  const spFileIn = useRef<HTMLInputElement>(null);
  const spTarget = useRef<"banner" | "hole">("hole");
  useEffect(() => { fetch(`/api/round/${code}/sponsors`).then((r) => r.json()).then((d) => { if (d && (d.holes || d.banner !== undefined)) setSponsors({ banner: d.banner || null, holes: d.holes || {} }); }).catch(() => {}); }, [code]);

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
      if (k === "[" || k === "," || k === "p" || k === "P") { commit(); setHoleIdx((i) => Math.max(0, i - 1)); e.preventDefault(); return; }
      if (k === "]" || k === "." || k === "n" || k === "N") { commit(); setHoleIdx((i) => Math.min((kbRef.current?.nHoles || 1) - 1, i + 1)); e.preventDefault(); return; }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); const b = kbBufRef.current; if (b.t) clearTimeout(b.t); };
  }, []);  // eslint-disable-line react-hooks/exhaustive-deps

  const saveSponsors = async (next: any) => {
    setSponsors(next);
    try { await fetch(`/api/round/${code}/sponsors`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: adminToken, sponsors: next }) }); } catch { /* */ }
  };
  const pickSpImg = (target: "banner" | "hole") => { spTarget.current = target; spFileIn.current?.click(); };
  const onSpFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (!f) return;
    try { const url = await fileToPngDataUrl(f); if (spTarget.current === "banner") saveSponsors({ ...sponsors, banner: { name: sponsors.banner?.name || "", img: url } }); else setSpImg(url); } catch { /* */ }
    if (spFileIn.current) spFileIn.current.value = "";
  };
  const addHoleSponsor = () => { if (!spName && !spImg) return; saveSponsors({ ...sponsors, holes: { ...sponsors.holes, [spHole]: { name: spName, img: spImg } } }); setSpName(""); setSpImg(""); };
  const removeHoleSponsor = (h: number) => { const holes = { ...sponsors.holes }; delete holes[h]; saveSponsors({ ...sponsors, holes }); };
  const submitLeague = async (code: string) => {
    const net = computeStandings(state, "net").filter((s: any) => s.thru > 0);
    const entries = net.map((s: any) => ({ name: s.name, netToPar: s.toParNet, gross: s.gross }));
    if (!entries.length) { setLeagueMsg("No scores to submit yet."); return; }
    setLeagueMsg("Submitting…");
    const matched = await submitToLeague(code, code, Date.now(), entries);
    setLeagueMsg(matched >= 0 ? `Submitted — ${matched} member${matched === 1 ? "" : "s"} matched by name.` : "Couldn't submit. Try again.");
    setTimeout(() => { setLeagueSheet(false); setLeagueMsg(""); }, 1800);
  };
  const saveShots = (s: Record<number, any[]>) => { try { localStorage.setItem(`gs:shots:${code}`, JSON.stringify(s)); } catch { /* */ } };
  const markShot = (teePos: number[] | null) => {
    if (!gps) return;
    const list = shots[holeNumRef.current] || [];
    const prev = list.length ? [list[list.length - 1].lat, list[list.length - 1].lng] : teePos;
    const dist = prev ? toYds(havM(prev, [gps.lat, gps.lng])) : null;
    const next = { ...shots, [holeNumRef.current]: [...list, { club, lat: gps.lat, lng: gps.lng, ts: Date.now(), dist }] };
    setShots(next); saveShots(next);
  };
  const undoShot = (h: number) => {
    const list = shots[h] || []; if (!list.length) return;
    const next = { ...shots, [h]: list.slice(0, -1) };
    setShots(next); saveShots(next);
  };
  const [grp, setGrp] = useState<string | null>(null);
  const [showInvite, setShowInvite] = useState(false);
  // A.3 Phase 3 — the group check-in locator (orgId~pub), stashed when a golfer entered via the check-in
  // QR. Lets the scorecard show a "share with your group" QR that routes others through check-in + access.
  const gciLoc = useMemo(() => { try { const [orgId, pub] = (localStorage.getItem(`gs:gci:${code}`) || "").split("~"); return orgId && pub ? { orgId, pub } : null; } catch { return null; } }, [code]);
  const [editing, setEditing] = useState(false);
  const [edFormats, setEdFormats] = useState<Record<string, boolean>>({});
  const [edGames, setEdGames] = useState<Record<string, boolean>>({});
  const [edHcp, setEdHcp] = useState("perHole");
  const [edStakes, setEdStakes] = useState<Record<string, string>>({});
  const [edTeams, setEdTeams] = useState<string[]>([]);
  const openEdit = () => {
    if (!state) return;
    setEdFormats({ ...(state.formats as any) });
    setEdGames({ ...((state.games as any) || {}) });
    setEdHcp(state.handicapMode || "perHole");
    const st = (state.stakes as any) || {};
    setEdStakes(Object.fromEntries(Object.entries(st).map(([k, v]) => [k, String(v)])));
    const t = (state.teams as string[]) || [];
    setEdTeams(t.length === 2 ? t : (state.players.slice(0, 2).map((p) => p.id)));
    setEditing(true);
  };
  const toggleEdTeam = (id: string) => setEdTeams((cur) => {
    if (cur.includes(id)) return cur.filter((x) => x !== id);
    if (cur.length >= 2) return [cur[1], id]; // keep last picked + new, drop oldest
    return [...cur, id];
  });
  const saveEdit = () => {
    if (!Object.values(edFormats).some(Boolean)) return; // keep at least one format
    const stakes: Record<string, number> = {};
    for (const [k, v] of Object.entries(edStakes)) { const num = parseFloat(v); if (isFinite(num) && num > 0) stakes[k] = num; }
    sendSetRules(adminToken, { handicapMode: edHcp, formats: edFormats, games: state?.outing ? undefined : edGames, stakes, teams: edTeams.length === 2 ? edTeams : [] });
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
  // self-join (outings)
  const [joinName, setJoinName] = useState("");
  const [joinHcp, setJoinHcp] = useState("12");
  const [pickGroup, setPickGroup] = useState<string>(joinGroup || "1");
  const [shareGrp, setShareGrp] = useState(1);
  const [gCopied, setGCopied] = useState(false);
  const [holeMap, setHoleMap] = useState<any>(null);
  // satellite map vs. the vector diagram. Defaults to satellite (the premium production experience). A
  // `nomap` flag (query or hash) forces the diagram + ScorePad entry layer — a deterministic, testable
  // presentation of the SAME scoring controls that does NOT replace the satellite experience for real users.
  const [satView, setSatView] = useState(() => { try { return !(location.search + location.hash).includes("nomap"); } catch { return true; } });
  const [gps, setGps] = useState<{ lat: number; lng: number; acc?: number; ts?: number } | null>(null);
  const [gpsErr, setGpsErr] = useState("");
  const [share, setShare] = useState(false);
  const watchId = useRef<number | null>(null);
  const shareRef = useRef(false);
  const lastSent = useRef(0);
  const holeNumRef = useRef(1); // current hole #, read by the GPS ping (kept fresh each render)
  // B-4 — the golfer's intent to see distances (separate from the latest fix in `gps`), so the watch can
  // run in low-power "ambient" mode when the map isn't the focus, or pause when the app is backgrounded.
  const [gpsOn, setGpsOn] = useState(false);
  const [appVisible, setAppVisible] = useState(() => { try { return document.visibilityState !== "hidden"; } catch { return true; } });
  const curMode = useRef<WatchMode>("paused");       // the mode the live watch is running in
  const lastFix = useRef<{ lat: number; lng: number; accM: number; ts: number } | null>(null); // weak-signal guard + freshness
  useEffect(() => {
    const onVis = () => setAppVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  const stopWatch = () => {
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null; curMode.current = "paused";
  };
  // Run a single watch in `mode`, restarting it only when the accuracy tier actually changes (so we don't
  // thrash the sensor). The success handler applies the weak-signal guard before adopting a fix, so
  // distances don't jump under tree cover; errors are shown but keep the last good fix.
  const runWatch = (mode: WatchMode) => {
    if (mode === "paused") { stopWatch(); return; }
    if (!("geolocation" in navigator)) { setGpsErr("Location isn't available on this device."); return; }
    const tierChanged = curMode.current === "paused" ||
      watchOptions(curMode.current).enableHighAccuracy !== watchOptions(mode).enableHighAccuracy;
    if (watchId.current != null && !tierChanged) { curMode.current = mode; return; }
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    if (curMode.current === "paused") setGpsErr("locating");
    curMode.current = mode;
    watchId.current = navigator.geolocation.watchPosition(
      (p) => {
        const accM = p.coords.accuracy;
        if (!isValidFix(p.coords.latitude, p.coords.longitude, accM)) return; // reject NaN/out-of-range/null-island
        // Use the actual GPS fix time (GeolocationPosition.timestamp) for the fix, not wall-clock — a cached
        // fix can be older than "now", and freshness must reflect when the satellite fix was actually taken.
        const nowTs = Number.isFinite(p.timestamp) ? p.timestamp : Date.now();
        const movedM = lastFix.current ? havM([lastFix.current.lat, lastFix.current.lng], [p.coords.latitude, p.coords.longitude]) : 0;
        const ageMs = lastFix.current ? Date.now() - lastFix.current.ts : 0;
        if (!adoptFix(lastFix.current ? { accM: lastFix.current.accM } : null, { accM }, movedM, ageMs)) return; // reject teleport, but recover after staleness
        const c = { lat: p.coords.latitude, lng: p.coords.longitude, acc: accM, ts: nowTs };
        lastFix.current = { lat: c.lat, lng: c.lng, accM, ts: nowTs };
        setGpsErr(""); setGps(c);
        if (shareRef.current && me) { if (nowTs - lastSent.current > 4000) { lastSent.current = nowTs; sendPos(me, c.lat, c.lng, c.acc, holeNumRef.current); } }
      },
      (e) => { setGpsErr(e.code === 1 ? "Location permission denied." : "Couldn't get your location."); if (e.code === 1) { stopWatch(); setGpsOn(false); } },
      watchOptions(mode)
    );
  };
  // Pick the right mode from app state and apply it. High accuracy only while actively measuring (map tab
  // visible, foregrounded, GPS on); ambient while only sharing; paused otherwise — the core battery win.
  useEffect(() => {
    const mapVisible = tab === "score" && scView === "hole" && satView;
    const mode = chooseMode({ gpsOn, mapVisible, appVisible, sharing: share });
    if (mode === "paused") { if (!share) { /* keep last fix shown, stop updating */ } stopWatch(); }
    else runWatch(mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gpsOn, share, appVisible, tab, scView, satView]);
  // Stale-distance tick: re-render periodically while locating so the readout flips to "last-known" when no
  // fresh fix has arrived (distanceMode is time-based), even though no new GPS callback fired.
  const [, setGpsTick] = useState(0);
  useEffect(() => {
    if (!gpsOn && !share) return;
    const id = setInterval(() => setGpsTick((t) => t + 1), 10000);
    return () => clearInterval(id);
  }, [gpsOn, share]);
  const toggleGps = () => {
    if (gpsOn || gps || watchId.current != null) {
      stopWatch(); setGps(null); setGpsErr(""); setGpsOn(false); lastFix.current = null;
      if (shareRef.current && me) sendPosClear(me);
      shareRef.current = false; setShare(false);
      return;
    }
    setGpsOn(true);
  };
  const toggleShare = () => {
    if (share) { shareRef.current = false; setShare(false); if (me) sendPosClear(me); return; }
    shareRef.current = true; setShare(true); lastSent.current = 0;
    if (me) sendShareStart(me); // authorize sharing — server bumps the generation; positions flow once acked
  };
  useEffect(() => () => { stopWatch(); if (shareRef.current && me) sendPosClear(me); }, []);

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

  // B-4 — holes the golfer dismissed from the GPS "you're on Hole N" suggestion (manual override wins:
  // a dismissed hole is never re-suggested this round).
  const [dismissedHoles, setDismissedHoles] = useState<number[]>([]);
  // B5 My Bag — the viewer's own clubs + their on/off preference for the hole-view suggestion. Re-read on
  // foreground so edits made in Profile during the round take effect. A competition can disable it via a
  // round rule (noClubAssist); managed-event rule plumbing is NOT built here (that's an authorized phase).
  const [myBag, setMyBag] = useState(() => getBag());
  const [clubRecOn, setClubRecOn] = useState(() => { try { return localStorage.getItem("gs:clubrec") !== "off"; } catch { return true; } });
  useEffect(() => { const on = () => { if (document.visibilityState !== "hidden") setMyBag(getBag()); }; document.addEventListener("visibilitychange", on); return () => document.removeEventListener("visibilitychange", on); }, []);
  const toggleClubRec = () => setClubRecOn((v) => { const nv = !v; try { localStorage.setItem("gs:clubrec", nv ? "on" : "off"); } catch { /* */ } return nv; });
  // Default the shot-tracking club to one in the golfer's bag (when configured) rather than the generic "Dr".
  useEffect(() => { const list = myBag.filter((c) => c.type !== "putter").map((c) => c.name); if (list.length && !list.includes(club)) setClub(list[0]); }, [myBag]);
  // B-4 correction — intelligent hole progression with repeated-observation confirmation: a candidate hole
  // must be confident on TWO consecutive GPS reads before the suggestion shows, and only within the actual
  // selected layout. Prevents one noisy fix near an adjacent tee from firing a suggestion.
  const [confirmedSuggestion, setConfirmedSuggestion] = useState<number | null>(null);
  const suggestObs = useRef<{ candidate: number | null; count: number }>({ candidate: null, count: 0 });
  useEffect(() => {
    const holes = holeMap?.available && Array.isArray(holeMap.holes) ? holeMap.holes : [];
    const layoutNums = Array.isArray(state?.course) ? state!.course.map((h: any) => h.num) : undefined;
    const cand = (gps && holes.length && curHoleNum != null)
      ? suggestAdvance({ pos: [gps.lat, gps.lng], holes, currentNum: curHoleNum, dismissed: dismissedHoles, layoutNums })
      : null;
    const r = confirmRepeat(suggestObs.current, cand);
    suggestObs.current = { candidate: r.candidate, count: r.count };
    setConfirmedSuggestion(r.confirmed ? r.candidate : null);
  }, [gps, holeMap, curHoleNum, dismissedHoles]);

  // Keep a device-local log of this round (no account) so it shows up under "My rounds".
  useEffect(() => {
    if (!state || !state.players?.length) return;
    try {
      const raw = localStorage.getItem("gs:rounds");
      const list = raw ? JSON.parse(raw) : [];
      const prev = list.find((r: any) => r.code === code);
      const snap = {
        code, savedAt: Date.now(), me: me || "",
        name: state.name, courseName: (state as any).courseName || "",
        course: state.course, players: state.players, scores: (state as any).scores || {},
        stats: (state as any).stats || {},
        formats: state.formats, handicapMode: state.handicapMode,
        endedAt: prev?.endedAt || 0, // preserved across live updates; set when the round is ended
        // Package A — provenance + eligibility for the unified history projection (see
        // docs/GSS_HISTORY_ARCHITECTURE.md). Casual rounds default to source=casual, env=prod, no event.
        source: state.outing ? "outing" : "casual",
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
      if (now - lastCloudPush.current > 20000) { lastCloudPush.current = now; pushRound(snap); }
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
  useEffect(() => { if (chatOpen) chatEnd.current?.scrollIntoView({ block: "end" }); }, [chatOpen, chatMsgs.length]);
  const myName = () => { const p = state?.players.find((x) => x.id === me); return p ? p.name : "Guest"; };
  const sendChatMsg = () => {
    const t = chatText.trim();
    if (!t) return;
    sendChat(myName(), t);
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
  useEffect(() => {
    if (!state) return;
    if (hmLat == null || hmLng == null) { setHoleMap({ available: false, counts: null }); return; }
    setHoleMap(null);
    let alive = true; // guard: a superseded (aborted/slow) fetch must never overwrite a newer map
    let done = false;
    const ctrl = new AbortController();
    const timer = setTimeout(() => { if (!done) ctrl.abort(); }, 60000);
    // Send the scorecard so the worker can number any unlabeled OSM holes from it.
    const card = Array.isArray((state as any).course) ? (state as any).course.map((h: any) => ({ num: h.num, par: h.par, yards: h.yards })) : [];
    // B-4 — offline cache with STABLE identity: keyed by course coords AND the hole count (layout), so a
    // front-nine and an 18-hole map at the same course don't collide. A signal drop or reload mid-round
    // shows the saved course (marked offline) instead of a blank map. Retention is bounded (see cacheHoleMap).
    const cacheKey = `gs:holemap:${hmLat.toFixed(4)},${hmLng.toFixed(4)}:${hmN}`;
    fetch(`/api/holemap`, { method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", signal: ctrl.signal, body: JSON.stringify({ lat: hmLat, lng: hmLng, holes: hmN, card }) })
      .then((r) => r.json())
      .then((d: any) => { if (!alive) return; done = true; setHoleMap(d); if (d && d.available) cacheHoleMap(cacheKey, d); })
      .catch(() => {
        if (!alive) return; // aborted because a newer fetch started — do NOT clobber it with cache/offline
        done = true;
        let cached: any = null;
        try { const raw = localStorage.getItem(cacheKey); if (raw) cached = JSON.parse(raw); } catch { /* */ }
        if (cached && cached.available) setHoleMap({ ...cached, offline: true });
        else setHoleMap({ available: false, error: "timeout", retry: true });
      })
      .finally(() => clearTimeout(timer));
    return () => { alive = false; clearTimeout(timer); ctrl.abort(); };
  }, [hmLat, hmLng, hmN, hmReload]);

  // Progressive assisted mapping: save one hole's green center (tap or GPS), banked for everyone.
  const [savingHole, setSavingHole] = useState(false);
  // Holes the golfer chose to skip mapping on (per hole number) — scoring is never blocked by mapping.
  const [skipMap, setSkipMap] = useState<Set<number>>(() => new Set());
  // Save one or both confirmed endpoints for a hole (two-point mapping). Each endpoint already carries
  // its lat/lng, how it was placed (tap/gps) and GPS accuracy; the worker gates accuracy and separation.
  const saveHole = async (holeNum: number, par: number | null, ends: { tee?: { lat: number; lng: number; src: "tap" | "gps"; acc?: number }; green?: { lat: number; lng: number; src: "tap" | "gps"; acc?: number } }) => {
    if (hmLat == null || hmLng == null) return;
    if (!ends.tee && !ends.green) return;
    setSavingHole(true);
    try {
      const body = { code: (state as any)?.code, lat: hmLat, lng: hmLng, holeNum, par, courseName: (state as any)?.courseName || (state as any)?.course_name || "crowd", tee: ends.tee, green: ends.green };
      const r = await fetch("/api/savehole", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (d && d.ok) setHmReload((n) => n + 1);
      else if (d && d.reason === "low-accuracy") setGpsErr("That GPS fix is too rough to save — stand on the spot, or tap it on the map instead.");
      else if (d && d.reason === "bad-separation") setGpsErr("Those tee and green pins look too far apart (or too close) — double-check them.");
    } catch { /* */ }
    setSavingHole(false);
  };

  // Current weather at the course, refreshed every 10 min, for the rangefinder "plays like".
  const [weather, setWeather] = useState<any>(null);
  useEffect(() => {
    const lat = (state as any)?.lat, lng = (state as any)?.lng;
    if (lat == null || lng == null) return;
    let alive = true;
    const load = async () => { try { const r = await fetch(`/api/weather?lat=${lat}&lng=${lng}`); const d = await r.json(); if (alive && d && d.ok) setWeather(d); } catch { /* */ } };
    load();
    const id = setInterval(load, 600000);
    return () => { alive = false; clearInterval(id); };
  }, [(state as any)?.lat, (state as any)?.lng]);

  const enabledFormats = useMemo(
    () => (state ? Object.keys(state.formats || {}).filter((k) => (state.formats as any)[k]) : []),
    [state]
  );

  const didInit = useRef(false);
  useEffect(() => {
    if (state && !didInit.current) { didInit.current = true; if (state.outing) setView("teams"); }
  }, [state]);

  useEffect(() => {
    if (enabledFormats.length && view !== "teams" && !enabledFormats.includes(view)) setView(enabledFormats[0]);
  }, [enabledFormats, view]);

  // remember this round so Home can offer to resume it
  useEffect(() => {
    if (state) { localStorage.setItem("gs:lastRound", code); localStorage.setItem("gs:lastRoundName", state.name || code); }
  }, [state, code]);

  const standings = useMemo(() => (state && !["card", "teams", "fieldskins", "contests", "flights", "results"].includes(view) ? computeStandings(state, view) : []), [state, view]);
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

  if (missing) {
    return (
      <Shell>
        <div className="empty"><LogoMark size={40} /><h2>Round not found</h2><p>Double-check the code, or start a new round.</p>
          <button className="primary" onClick={() => { location.replace(location.pathname + location.search); }}>Back to start</button></div>
      </Shell>
    );
  }
  if (!state) {
    return <Shell><div className="empty loadwrap"><LogoMark size={88} className="loadmark" /><p>Connecting to {code}…</p></div></Shell>;
  }

  const course = state.course;
  const hole = course[holeIdx];
  holeNumRef.current = hole?.num || holeIdx + 1;
  const useHcp = state.handicapMode !== "gross";
  const nameOf = (id: string) => state.players.find((p) => p.id === id)?.name || "?";
  const enabledGames = state.games ? Object.keys(state.games).filter((k) => (state.games as any)[k]) : [];
  const myGroup = state.players.find((p) => p.id === me)?.group;
  const groups = state.outing ? Array.from(new Set(state.players.map((p) => p.group || "1"))).sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0) || a.localeCompare(b)) : [];
  const effGrp = grp ?? myGroup ?? joinGroup ?? groups[0] ?? null;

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
    const byHcp = [...state.players].sort((a, b) => (a.hcp || 0) - (b.hcp || 0));
    const size = Math.ceil(field / nF);
    const flights: any[][] = [];
    for (let i = 0; i < nF; i++) { const m = byHcp.slice(i * size, (i + 1) * size); if (m.length) flights.push(m); }
    const label = (i: number) => String.fromCharCode(65 + i);
    return (
      <div className="flights">
        {flights.map((members, fi) => {
          const ids = new Set(members.map((p) => p.id));
          const rows = fstand.filter((s: any) => ids.has(s.id));
          const hcps = members.map((p) => p.hcp || 0);
          return (
            <div className="flight" key={fi}>
              <div className="flight-h">{label(fi)} Flight <span>hcp {Math.min(...hcps)}–{Math.max(...hcps)}</span></div>
              <div className="board">
                {rows.map((r: any, i: number) => { const v = valOf(r); return (
                  <div key={r.id} className={`row ${i === 0 && r.thru > 0 ? "lead" : ""} ${r.id === me ? "self" : ""}`}>
                    <div className="pos">{i === 0 && r.thru > 0 ? <Crown size={16} strokeWidth={2.2} /> : i + 1}</div>
                    <div className="who"><div className="nm">{r.name}{r.id === me && <em>You</em>}</div><div className="mt">Hcp {r.hcp} · Thru {r.thru === 18 ? "F" : r.thru}</div></div>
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
      const byHcp = [...state.players].sort((a, b) => (a.hcp || 0) - (b.hcp || 0));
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
    if (!state.outing || !me) return null;
    const kind: "ctp" | "long" = hole.par === 3 ? "ctp" : "long";
    const label = kind === "ctp" ? "Closest to the pin" : "Long drive";
    const unit = kind === "ctp" ? "ft" : "yds";
    const cur = (state as any).contests?.[kind]?.[hole.num] || null;
    const leaderName = cur ? (state.players.find((p) => p.id === cur.id)?.name || "—") : null;
    return (
      <div className="contest">
        <div className="contest-h"><Target size={14} /> {label} <span className="contest-hole">Par {hole.par}</span></div>
        {cur ? <div className="contest-lead"><b>{leaderName}{cur.id === me ? " (you)" : ""}</b><span>{cur.dist} {unit}</span></div> : <div className="contest-lead none">No entry yet — post the first</div>}
        <div className="contest-entry">
          <input className="contest-in" inputMode="numeric" placeholder={`Your ${unit}`} value={contestVal} onChange={(e) => setContestVal(e.target.value.replace(/[^0-9]/g, ""))} />
          <button className="contest-post" disabled={!contestVal} onClick={() => { const d = parseInt(contestVal); if (d > 0) { sendContest(kind, hole.num, me, d); setContestVal(""); } }}>Post mine</button>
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
      : tm === "scramble" ? "Each foursome plays one ball — enter the team score on the Scorecard tab"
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
            <p className="ghint">Wolf rotates each hole — set the pick on the Scorecard tab.</p>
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
            <p className="ghint">3 points per hole — Bingo (first on green), Bango (closest once all are on), Bongo (first in the hole). Award them on the Scorecard tab.</p>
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
    const g = state.outing ? String(pickGroup || joinGroup || "1") : undefined;
    sendAddPlayer({ id, name: nm, hcp: Math.max(0, Math.min(54, parseInt(joinHcp) || 0)), group: g });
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
  const valueFor = (r: any) => {
    if (view === "net") return { txt: fmtToPar(r.toParNet), cls: toParClass(r.toParNet), unit: "" };
    if (view === "gross") return { txt: fmtToPar(r.toParGross), cls: toParClass(r.toParGross), unit: "" };
    if (view === "stableford") return { txt: `${r.points}`, cls: "pts", unit: "pts" };
    if (view === "chicago") return { txt: `${r.chicago > 0 ? "+" : ""}${r.chicago}`, cls: "pts", unit: "pts" };
    return { txt: `${r.skins}`, cls: "pts", unit: "skins" };
  };

  // ---- full scorecard grid ----
  const front = course.filter((h) => h.num <= 9);
  const back = course.filter((h) => h.num > 9);
  // Group holes into nines for the scorecard: by nine name when present (27-hole / mix-and-match
  // courses), otherwise in plain blocks of 9. Supports 9, 18 and 27 hole rounds.
  const nineChunks = (() => {
    const labeled = course.some((h) => (h as any).nine);
    const fallback = (i: number, len: number) => (len <= 9 ? "Out" : ["Out", "In", "Third"][i] || `Holes ${i * 9 + 1}-${i * 9 + 9}`);
    if (labeled) {
      const order: string[] = []; const map = new Map<string, typeof course>();
      course.forEach((h) => { const k = (h as any).nine || ""; if (!map.has(k)) { map.set(k, []); order.push(k); } map.get(k)!.push(h); });
      return order.map((k, i) => ({ label: k || fallback(i, course.length), holes: map.get(k)! }));
    }
    const out: { label: string; holes: typeof course }[] = [];
    for (let i = 0; i < course.length; i += 9) out.push({ label: fallback(i / 9, course.length), holes: course.slice(i, i + 9) });
    return out;
  })();
  const shortLabel = (s: string) => (s === "Out" || s === "In" || s === "Third" ? s : s.replace(/^the\s+/i, "").slice(0, 6));
  const sp = (pid: string, n: number) => (state.scores[pid] || {})[n];
  const sumPar = (arr: typeof course) => arr.reduce((s, h) => s + h.par, 0);
  const sumYards = (arr: typeof course) => arr.reduce((s, h) => s + (h.yards || 0), 0);
  const sumSc = (pid: string, arr: typeof course) => arr.reduce((s, h) => s + (sp(pid, h.num) || 0), 0);

  const nineTable = (holes: typeof course, label: string) => (
    <table className="nine">
      <thead>
        <tr><th className="stik">Hole</th>{holes.map((h) => <th key={h.num}>{h.num}</th>)}<th className="tot">{label}</th></tr>
        <tr className="yardrow"><th className="stik">Yds</th>{holes.map((h) => <th key={h.num}>{h.yards || "–"}</th>)}<th className="tot">{sumYards(holes) || "–"}</th></tr>
        <tr className="parrow"><th className="stik">Par</th>{holes.map((h) => <th key={h.num}>{h.par}</th>)}<th className="tot">{sumPar(holes)}</th></tr>
        <tr className="sirow"><th className="stik">S.I.</th>{holes.map((h) => <th key={h.num}>{h.si || "–"}</th>)}<th className="tot" /></tr>
      </thead>
      <tbody>
        {state.players.map((p) => (
          <tr key={p.id} className={p.id === me ? "meRow" : ""}>
            <th className="stik">{p.name}</th>
            {holes.map((h) => {
              const v = sp(p.id, h.num);
              const pops = useHcp ? strokesOn(p.hcp, h.si) : 0;
              const cst = cellStatus("score", p.id, h.num, v != null);
              // 2C — editing is exposed ONLY for an authorized scoring subject (casual: anyone; managed: the
              // golfer's own cell or a coordinator). Other golfers' scores stay readable, not editable.
              const canEdit = !state.outing || p.id === me || isAdmin;
              const attn = cst === "pending" ? "cell-pending" : cst === "conflict" || cst === "rejected" ? "cell-attn" : "";
              if (!canEdit) return (<td key={h.num} className={`popcell ${v != null ? scoreTone(v - h.par) : ""} ${attn}`}>{pops > 0 && <span className="pops">{Array.from({ length: pops }).map((_, i) => <i key={i} />)}</span>}{v ?? ""}</td>);
              return (
                <td key={h.num} className={`popcell editable ${v != null ? scoreTone(v - h.par) : ""} ${attn}`}
                  role="button" tabIndex={0} aria-label={`Edit ${p.name} hole ${h.num}${v != null ? `, score ${v}` : ", not entered"}`}
                  onClick={() => openEditCell(p.id, h.num)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openEditCell(p.id, h.num); } }}>
                  {pops > 0 && <span className="pops">{Array.from({ length: pops }).map((_, i) => <i key={i} />)}</span>}
                  {v ?? ""}
                </td>
              );
            })}
            <td className="tot">{sumSc(p.id, holes) || ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  const FullCard = () => (
    <div className="cardstack">
      {((state as any).teeName || sumYards(course) > 0) && (
        <div className="cardtee">{(state as any).teeName ? `${(state as any).teeName} tees` : "Scorecard"}{sumYards(course) > 0 ? ` · ${sumYards(course).toLocaleString()} yds · Par ${sumPar(course)}` : ""}</div>
      )}
      {nineChunks.map((c, i) => <div key={i}>{nineTable(c.holes, shortLabel(c.label))}</div>)}
      <table className="nine totals">
        <thead><tr><th className="stik">Totals</th>{nineChunks.map((c, i) => <th key={i}>{shortLabel(c.label)}</th>)}<th className="tot">Gross</th></tr></thead>
        <tbody>
          {state.players.map((p) => (
            <tr key={p.id} className={p.id === me ? "meRow" : ""}>
              <th className="stik">{p.name}</th>
              {nineChunks.map((c, i) => <td key={i}>{sumSc(p.id, c.holes) || "–"}</td>)}
              <td className="tot grand">{sumSc(p.id, course) || "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {(() => {
        const stats = (state as any).stats || {};
        const anyStats = state.players.some((p) => Object.keys(stats[p.id] || {}).length);
        if (!anyStats) return null;
        const ps = (pid: string) => {
          const st = stats[pid] || {};
          let fwHit = 0, fwAtt = 0, girC = 0, girElig = 0, puttsTot = 0, puttsHoles = 0;
          for (const h of course) {
            const cell = st[h.num] || {}; const sc = sp(pid, h.num);
            if (h.par >= 4 && (cell.fir === true || cell.fir === false)) { fwAtt++; if (cell.fir === true) fwHit++; }
            if (sc != null && cell.putts != null) { girElig++; if (sc - cell.putts <= h.par - 2) girC++; }
            if (cell.putts != null) { puttsTot += cell.putts; puttsHoles++; }
          }
          return { fwHit, fwAtt, girC, girElig, puttsTot, puttsHoles };
        };
        return (
          <table className="nine statsum">
            <thead><tr><th className="stik">Stats</th><th>Fairways</th><th>GIR</th><th className="tot">Putts</th></tr></thead>
            <tbody>
              {state.players.map((p) => { const s = ps(p.id); return (
                <tr key={p.id} className={p.id === me ? "meRow" : ""}>
                  <th className="stik">{p.name}</th>
                  <td>{s.fwAtt ? `${s.fwHit}/${s.fwAtt}` : "–"}</td>
                  <td>{s.girElig ? `${s.girC}/${s.girElig}` : "–"}</td>
                  <td className="tot">{s.puttsHoles ? s.puttsTot : "–"}</td>
                </tr>
              ); })}
            </tbody>
          </table>
        );
      })()}
      {nineChunks.length > 1 && nineChunks.some((c) => c.label !== "Out" && c.label !== "In") && (
        <p className="foot">{nineChunks.map((c) => c.label).join(" · ")}</p>
      )}
      {useHcp && <p className="foot dotlegend"><span className="popdemo"><i /></span> a dot marks a hole where that player gets a handicap stroke</p>}
    </div>
  );

  // Scramble: one row per foursome (team ball)
  const tsp = (g: string, n: number) => (state.teamScores?.[g] || {})[n];
  const sumTs = (g: string, arr: typeof course) => arr.reduce((s, h) => s + (tsp(g, h.num) || 0), 0);
  const nineTeam = (holes: typeof course, label: string) => (
    <table className="nine">
      <thead>
        <tr><th className="stik">Hole</th>{holes.map((h) => <th key={h.num}>{h.num}</th>)}<th className="tot">{label}</th></tr>
        <tr className="parrow"><th className="stik">Par</th>{holes.map((h) => <th key={h.num}>{h.par}</th>)}<th className="tot">{sumPar(holes)}</th></tr>
      </thead>
      <tbody>
        {groups.map((g) => (
          <tr key={g} className={g === myGroup ? "meRow" : ""}>
            <th className="stik">Group {g}</th>
            {holes.map((h) => { const v = tsp(g, h.num); return <td key={h.num} className={`popcell ${v != null ? scoreTone(v - h.par) : ""}`}>{v ?? ""}</td>; })}
            <td className="tot">{sumTs(g, holes) || ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  const ScrambleCard = () => (
    <div className="cardstack">
      {sumYards(course) > 0 && <div className="cardtee">Scramble · Par {sumPar(course)} · one team ball per hole</div>}
      {groups.length === 0 ? <p className="foot">No foursomes have joined yet.</p> : (<>
        {nineTeam(front, "Out")}
        {back.length > 0 && nineTeam(back, "In")}
        <table className="nine totals">
          <thead><tr><th className="stik">Totals</th><th>Out</th>{back.length > 0 && <th>In</th>}<th className="tot">Gross</th></tr></thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g} className={g === myGroup ? "meRow" : ""}>
                <th className="stik">Group {g}</th>
                <td>{sumTs(g, front) || "–"}</td>
                {back.length > 0 && <td>{sumTs(g, back) || "–"}</td>}
                <td className="tot grand">{sumTs(g, course) || "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>)}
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
            <button className="gearbtn chatbtn" onClick={() => { setChatOpen(true); setChatUnread(0); }} aria-label="Group chat">
              <MessageCircle size={18} />{chatUnread > 0 && <span className="chatbadge">{chatUnread > 9 ? "9+" : chatUnread}</span>}
            </button>
            {(!state.outing || isAdmin) && <button className="gearbtn" onClick={openEdit} aria-label="Edit round"><Settings size={18} /></button>}
            {(() => {
              // Package B B-1 — subtle, honest sync state: conflict/failure > saved-on-device (offline) >
              // waiting-to-sync (online) > confirmed. Never alarming during normal play.
              const conflictN = syncInfo?.conflicts?.length || 0;
              const rejectN = syncInfo?.rejections?.length || 0;
              const pend = syncInfo?.pending || 0;
              if (syncInfo?.storageError) return <div className="live sync err" title="Couldn't save on this device"><span className="dot" />Save error</div>;
              // Obligation 3 — a terminal rejection is unresolved work; never show LIVE while one is outstanding.
              if (rejectN > 0) return <div className="live sync err" title="Some scores were rejected by the server and need attention"><span className="dot" />Fix {rejectN}</div>;
              if (conflictN > 0) return <div className="live sync warn" title="A newer score exists on the server"><span className="dot" />Review {conflictN}</div>;
              // Honest durability: on the in-memory fallback (no IndexedDB) an offline score is NOT durable
              // across a reload, so never show a "saved" indication for it.
              if (pend > 0 && !connected && syncInfo?.durable === false) return <div className="live sync warn" title="Scores can't be stored durably on this device while offline"><span className="dot" />{pend} unsynced</div>;
              if (pend > 0 && !connected) return <div className="live sync dev" title="Saved on this device; will sync when back online"><span className="dot" />Saved · {pend} offline</div>;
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
              const why = r.rejected === "forbidden" ? "not allowed" : r.rejected === "bad-strokes" ? "invalid score" : r.rejected === "no-player" ? "player not in round" : "rejected";
              return (
                <div className="conflictrow" key={r.opId}>
                  <span className="conflict-what">{label}</span>
                  <span className="conflict-vals">tried <b>{String(r.value ?? "—")}</b> · {why}</span>
                  <span className="conflict-acts">
                    <button className="cf-use" onClick={() => discardRejected(r)}>Discard</button>
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {editCell && (() => {
          const ep = state.players.find((p) => p.id === editCell.pid);
          const eh = course.find((h) => h.num === editCell.hole) || { num: editCell.hole, par: 4 };
          const ev = (state.scores[editCell.pid] || {})[editCell.hole];
          const erel = ev != null ? ev - eh.par : null;
          return (
            <div className="editwrap" onClick={closeEditCell}>
              <div className="cellcard" role="dialog" aria-modal="true" aria-label={`Edit ${ep?.name || "player"} hole ${eh.num}`}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === "Escape") { e.preventDefault(); closeEditCell(); return; }
                  // 2C — focus containment: Tab cycles only within the dialog's focusable controls.
                  if (e.key === "Tab") {
                    const root = e.currentTarget as HTMLElement;
                    const f = Array.from(root.querySelectorAll<HTMLElement>('button, [tabindex]:not([tabindex="-1"])')).filter((x) => !x.hasAttribute("disabled"));
                    if (f.length) { const first = f[0], last = f[f.length - 1], act = document.activeElement as HTMLElement;
                      if (e.shiftKey && act === first) { e.preventDefault(); last.focus(); }
                      else if (!e.shiftKey && act === last) { e.preventDefault(); first.focus(); } }
                  }
                }}
                ref={(el) => { if (el) { const b = el.querySelector("button"); (b as HTMLElement | null)?.focus(); } }}>
                <div className="cellhead"><div><b>{ep?.name || "Player"}</b><span> · Hole {eh.num} · Par {eh.par}</span></div><button className="xbtn" onClick={closeEditCell} aria-label="Close"><X size={18} /></button></div>
                <ScorePad
                  cellId={`${code}:${editCell.pid}:${editCell.hole}:score`}
                  label={ep?.name}
                  value={ev ?? null}
                  par={eh.par}
                  rel={erel}
                  status={cellStatus("score", editCell.pid, editCell.hole, ev != null)}
                  rev={cellBasis("score", editCell.pid, editCell.hole)}
                  ackRev={cellAckedRev("score", editCell.pid, editCell.hole)}
                  onAdjust={(d) => sendScore(editCell.pid, editCell.hole, Math.max(1, (ev ?? eh.par) + d))}
                  onSet={(val) => sendScore(editCell.pid, editCell.hole, val)}
                  onClear={() => sendClear(editCell.pid, editCell.hole)}
                  onUndo={(val, exp) => val == null ? sendUndo("clear", editCell.pid, editCell.hole, null, exp) : sendUndo("score", editCell.pid, editCell.hole, val, exp)}
                  scoreTone={scoreTone}
                />
                <button className="primary cell-done" onClick={closeEditCell}>Done</button>
              </div>
            </div>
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
            <div className="chatwrap" onClick={() => setSettleOpen(false)}>
              <div className="settlecard" onClick={(e) => e.stopPropagation()}>
                <div className="chathead">
                  <div><h3>Settle up</h3><span className="chatsub">{Object.keys(settle.byGame).length} game{Object.keys(settle.byGame).length === 1 ? "" : "s"} · live as scores come in</span></div>
                  <button className="xbtn" onClick={() => setSettleOpen(false)}>✕</button>
                </div>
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
              </div>
            </div>
          );
        })()}

        {chatOpen && (
          <div className="chatwrap" onClick={() => setChatOpen(false)}>
            <div className="chatcard" onClick={(e) => e.stopPropagation()}>
              <div className="chathead">
                <div><h3>Group chat</h3><span className="chatsub">Everyone in {code} · keep it quick</span></div>
                <button className="xbtn" onClick={() => setChatOpen(false)}>✕</button>
              </div>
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
            </div>
          </div>
        )}

        {editing && (
          <div className="editwrap" onClick={() => setEditing(false)}>
            <div className="editcard" onClick={(e) => e.stopPropagation()}>
              <div className="edithead"><h3>Edit round</h3><button className="xbtn" onClick={() => setEditing(false)}>✕</button></div>
              <p className="hint left">Changes apply to everyone in this round, live. The course can't be changed here.</p>

              <label className="edlabel">Scoring</label>
              <div className="chiprow">
                {FORMAT_DEFS.map((f) => (
                  <button key={f.id} className={`chip ${edFormats[f.id] ? "on" : ""}`} onClick={() => setEdFormats({ ...edFormats, [f.id]: !edFormats[f.id] })}>{f.label}</button>
                ))}
              </div>

              {!state.outing && (
                <>
                  <label className="edlabel">Side games</label>
                  <div className="chiprow">
                    {GAME_DEFS.map((f) => (
                      <button key={f.id} className={`chip ${edGames[f.id] ? "on" : ""}`} onClick={() => setEdGames({ ...edGames, [f.id]: !edGames[f.id] })}>{f.label}</button>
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
            </div>
          </div>
        )}

        {tab === "board" ? (
          <main className="body">
            {sponsors.banner && (sponsors.banner.img || sponsors.banner.name) && (
              <div className="sponsor-banner">{sponsors.banner.img && <img src={sponsors.banner.img} alt="" />}{sponsors.banner.name && <span>{sponsors.banner.name}</span>}</div>
            )}
            {settle && (
              <button className="settlebtn" onClick={() => setSettleOpen(true)}>
                <Wallet size={16} /> Settle up<span className="settlebtn-sub">{settle.tx.length} payment{settle.tx.length === 1 ? "" : "s"}</span>
              </button>
            )}
            <div className="seg wrap">
              {enabledFormats.map((f) => (
                <button key={f} className={`seg-btn ${view === f ? "on" : ""}`} onClick={() => setView(f)}>{FORMAT_LABELS[f]}</button>
              ))}
              {state.outing && <button className={`seg-btn ${view === "teams" ? "on" : ""}`} onClick={() => setView("teams")}>Teams</button>}
              {state.outing && <button className={`seg-btn ${view === "fieldskins" ? "on" : ""}`} onClick={() => setView("fieldskins")}>Skins</button>}
              {state.outing && <button className={`seg-btn ${view === "contests" ? "on" : ""}`} onClick={() => setView("contests")}>Contests</button>}
              {state.outing && <button className={`seg-btn ${view === "flights" ? "on" : ""}`} onClick={() => setView("flights")}>Flights</button>}
              {state.outing && <button className={`seg-btn ${view === "results" ? "on" : ""}`} onClick={() => setView("results")}>Results</button>}
            </div>

            {getLeagues().length > 0 && totalThru > 0 && (
              <button className="leaguesubmit" onClick={() => setLeagueSheet(true)}><Trophy size={15} /> Submit to league</button>
            )}

            {view === "teams" ? <TeamsPanel /> : view === "fieldskins" ? <FieldSkinsPanel /> : view === "contests" ? <ContestsPanel /> : view === "flights" ? <FlightsPanel /> : view === "results" ? <ResultsPanel /> : (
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
                <p className="foot">{totalThru === 0 ? "No scores yet — head to the scorecard" : "Updates the instant anyone logs a score"}</p>
                {view !== "gross" && state.handicapMode !== "gross" && standings.some((r) => !r.hcpSet) && (
                  <p className="foot prov-note">Net is provisional for players marked PROVISIONAL — their handicap isn't set yet.</p>
                )}
              </>
            )}
          </main>
        ) : (
          <main className="body">
            <div className="seg wrap">
              <button className={`seg-btn ${scView === "hole" ? "on" : ""}`} onClick={() => setScView("hole")}>Hole</button>
              <button className={`seg-btn ${scView === "card" ? "on" : ""}`} onClick={() => setScView("card")}>Full Card</button>
              {enabledGames.length > 0 && <button className={`seg-btn ${scView === "games" ? "on" : ""}`} onClick={() => setScView("games")}>Games</button>}
            </div>
            {scView === "card" ? (state.outing && state.teamMode === "scramble" ? <ScrambleCard /> : <FullCard />) : scView === "games" ? <GamesPanel /> : (
              <>
            {/* When the satellite map is up it carries the hole selector itself; show this header
                only for the diagram view or while the map is still loading. */}
            {(!satView || !holeMap?.available) && (<>
            <div className="holehead">
              <button className="nav" disabled={holeIdx === 0} onClick={() => setHoleIdx((i) => Math.max(0, i - 1))}><ChevronLeft size={20} /></button>
              <div className="holemid"><div className="hnum">Hole {hole.num}</div><div className="hmeta">Par {hole.par} · {dispDist(hole.yards)} {dispUnit()} · SI {hole.si}</div></div>
              <button className="nav" disabled={holeIdx === course.length - 1} onClick={() => setHoleIdx((i) => Math.min(course.length - 1, i + 1))}><ChevronRight size={20} /></button>
            </div>
            <div className="prog"><span style={{ width: `${((holeIdx + 1) / course.length) * 100}%` }} /></div>
            </>)}
            {state.outing && groups.length > 1 && (
              <div className="grpswitch">
                {groups.map((gname) => (
                  <button key={gname} className={effGrp === gname ? "on" : ""} onClick={() => setGrp(gname)}>Group {gname}</button>
                ))}
              </div>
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
            {(!satView || !holeMap?.available) && (<>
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
              <button className={`statstoggle ${trackStats ? "on" : ""}`} onClick={toggleStats}>{trackStats ? "Tracking fairways & putts" : "Track fairways & putts"}</button>
            </div>
            <div className="cards">
              {state.players.filter((p) => !state.outing || (p.group || "1") === effGrp).map((p) => {
                const rec = useHcp ? strokesOn(p.hcp, hole.si) : 0;
                const val = (state.scores[p.id] || {})[hole.num];
                const rel = val != null ? val - hole.par : null;
                const sc = state.scores[p.id] || {};
                const ppPlayed = course.filter((h) => sc[h.num] != null);
                const toPar = ppPlayed.reduce((s, h) => s + (sc[h.num] - h.par), 0);
                return (
                  <div key={p.id} className={`pcard ${p.id === me ? "self" : ""}`}>
                    <div className="pinfo"><div className="pn">{p.name}{p.id === me && <em>You</em>}
                      {ppPlayed.length > 0 && (
                        <span className={`tpar ${toParClass(toPar)}`}>
                          {toPar > 0 ? <ChevronUp size={13} strokeWidth={2.8} /> : toPar < 0 ? <ChevronDown size={13} strokeWidth={2.8} /> : null}
                          {fmtToPar(toPar)}
                        </span>
                      )}</div>
                      <div className="dots">{Array.from({ length: rec }).map((_, k) => <i key={k} />)}<span className="ph">{rec ? `${rec} stroke${rec > 1 ? "s" : ""}` : (useHcp ? "scratch here" : "gross")}</span></div></div>
                    <ScorePad
                      cellId={`${code}:${p.id}:${hole.num}:score`}
                      label={p.name}
                      value={val ?? null}
                      par={hole.par}
                      rel={rel as number | null}
                      status={cellStatus("score", p.id, hole.num, val != null)}
                      rev={cellBasis("score", p.id, hole.num)}
                      ackRev={cellAckedRev("score", p.id, hole.num)}
                      onAdjust={(d) => adjust(p.id, d)}
                      onSet={(v) => sendScore(p.id, hole.num, v)}
                      onClear={() => sendClear(p.id, hole.num)}
                      onUndo={(v, exp) => v == null ? sendUndo("clear", p.id, hole.num, null, exp) : sendUndo("score", p.id, hole.num, v, exp)}
                      scoreTone={scoreTone}
                    />
                    {trackStats && (() => {
                      const stc = (state.stats?.[p.id] || {})[hole.num] || {};
                      const firV = stc.fir as boolean | undefined;
                      const puttsV = stc.putts as number | undefined;
                      const gir = val != null && puttsV != null ? val - puttsV <= hole.par - 2 : null;
                      return (
                        <div className="statstrip">
                          {hole.par >= 4 && (
                            <div className="statgrp">
                              <span className="stat-lbl">FW</span>
                              <button className={`fwb ${firV === true ? "hit" : ""}`} onClick={() => sendStat(p.id, hole.num, "fir", firV === true ? null : true)} aria-label="fairway hit"><Check size={13} strokeWidth={3} /></button>
                              <button className={`fwb ${firV === false ? "miss" : ""}`} onClick={() => sendStat(p.id, hole.num, "fir", firV === false ? null : false)} aria-label="fairway miss"><X size={13} strokeWidth={3} /></button>
                            </div>
                          )}
                          <div className="statgrp">
                            <span className="stat-lbl">Putts</span>
                            <button className="pbtn" onClick={() => { if (puttsV == null) return; const n = puttsV - 1; sendStat(p.id, hole.num, "putts", n < 0 ? null : n); }} aria-label="putts minus"><Minus size={13} strokeWidth={2.6} /></button>
                            <span className="pnum">{puttsV ?? "–"}</span>
                            <button className="pbtn" onClick={() => sendStat(p.id, hole.num, "putts", Math.min(10, (puttsV ?? 0) + 1))} aria-label="putts plus"><Plus size={13} strokeWidth={2.6} /></button>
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
              <div className="sponsor-hole">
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
            <ContestCard />
            <div className="hole-map-col">
            {(() => {
              if (geoLoading && (hmLat == null || hmLng == null)) return <div className="holemap-empty"><span className="spin sm" /> Finding {courseName || "this course"} on the map…</div>;
              if (holeMap == null) return <div className="holemap-empty"><span className="spin sm" /> Loading the hole map…</div>;
              if (holeMap.retry) return (
                <div className="holemap-empty">
                  Couldn't load the hole map — the map service is slow right now.
                  <button className="hm-maplink" onClick={() => setHmReload((n) => n + 1)}><RefreshCw size={13} /> Try again</button>
                </div>
              );
              let hm = holeMap.available && Array.isArray(holeMap.holes) ? holeMap.holes.find((h: any) => h.ref === hole.num) : null;
              const canCapture = !hm && hmLat != null && hmLng != null && Number.isFinite(hmLat) && Number.isFinite(hmLng);
              if (!hm && !canCapture) {
                return (
                  <div className="holemap-empty">
                    {courseName ? `Couldn't find ${courseName} on the map automatically.` : "No course location to map from."} You can still enter scores on the Full Card.
                    <button className="hm-maplink" onClick={() => setHmReload((n) => n + 1)}><RefreshCw size={13} /> Try again</button>
                  </div>
                );
              }
              // A hole is "playable" once it has a green; until then we offer two-point mapping (seeding
              // the tee pin from any stored tee). Skip dismisses mapping for this hole without blocking play.
              const needsGreen = !hm || !Array.isArray(hm.greenC);
              const capture = needsGreen && !skipMap.has(hole.num);
              if (!hm) {
                hm = { ref: hole.num, par: hole.par, line: [], tee: null, green: null, greenC: null, fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: 0, endpoints: { tee: false, green: false } };
              }
              const hasHole = hm && Array.isArray(hm.greenC);
              const fresh = Date.now() - 30000;
              const groupOthers = Object.entries(positions)
                .filter(([id, p]) => id !== me && (p as any).ts >= fresh)
                .map(([id, p]) => {
                  const pi = state.players.findIndex((x: any) => x.id === id);
                  if (pi < 0) return null;
                  return { lat: (p as any).lat, lng: (p as any).lng, name: state.players[pi].name.split(" ")[0], color: GROUP_COLORS[pi % GROUP_COLORS.length] };
                })
                .filter(Boolean) as { lat: number; lng: number; name: string; color: string }[];
              // Group scores for the on-map right rail (you first, then the rest of your group).
              const glPlayers = state.players
                .filter((p) => !state.outing || (p.group || "1") === effGrp)
                .map((p) => {
                  const sc = state.scores[p.id] || {};
                  const ppPlayed = course.filter((h) => sc[h.num] != null);
                  const toPar = ppPlayed.reduce((s, h) => s + (sc[h.num] - h.par), 0);
                  return { id: p.id, name: p.name, isMe: p.id === me, val: sc[hole.num] ?? null, toParTxt: ppPlayed.length > 0 ? fmtToPar(toPar) : "", toParCls: toParClass(toPar) };
                })
                .sort((a, b) => (a.isMe ? -1 : 0) - (b.isMe ? -1 : 0));
              const myHcp = state.players.find((p: any) => p.id === me)?.hcp ?? 0;
              const myStats = me ? (state.stats?.[me]?.[hole.num] || {}) : {};
              // B-4 — intelligent hole progression (confirmed over two reads, suggest-only; manual nav always
              // wins). The confirmation + layout restriction happen in the top-level effect; here we just show.
              const suggestedHole = confirmedSuggestion;
              const goToHole = (num: number) => { const i = course.findIndex((h: any) => h.num === num); if (i >= 0) setHoleIdx(i); };
              const accSt = accuracyState(gps?.acc);
              const dmode = distanceMode({ hasGps: !!gps, accM: gps?.acc ?? null, ageMs: gps?.ts ? Date.now() - gps.ts : null });
              // B-4 correction — golfer-facing QA/QC: flag (never auto-correct) when THIS hole's mapped
              // geometry conflicts with the scorecard yardage, so a bad par/yardage or bad map is visible.
              const geoRow = holeMap?.available && Array.isArray(holeMap.holes)
                ? geometryIntegrity([{ num: hole.num, par: hole.par, yards: hole.yards, si: hole.si }], holeMap.holes)[0]
                : null;
              // §4 — gear-menu items for the satellite view: all secondary controls live here so NOTHING
              // scrolls below the map. The gear + recenter are provided by HoleMapGL; these are the extras.
              const holeToolsMenu = (
                <>
                  <button className={gps ? "on" : ""} onClick={toggleGps}><MapPin size={16} />{gps ? "Stop GPS tracking" : gpsErr === "locating" ? "Locating…" : "Show my distance"}</button>
                  {gps && me && <button className={share ? "on" : ""} onClick={toggleShare}><Users size={16} />{share ? "Stop sharing my spot" : "Share my spot"}</button>}
                  {!(state as any)?.noClubAssist && (myBag.length === 0
                    ? <a href="#/profile"><Target size={16} />Set up My Bag for club tips</a>
                    : <button className={clubRecOn ? "on" : ""} onClick={toggleClubRec}><Target size={16} />{clubRecOn ? "Hide club tips" : "Show club tips"}</button>)}
                  {gps && <button className={shotsOpen ? "on" : ""} onClick={() => setShotsOpen((o) => !o)}><Target size={16} />{shotsOpen ? "Hide shot tracking" : "Track my shots"}{(shots[hole.num]?.length || 0) > 0 ? ` · ${shots[hole.num].length}` : ""}</button>}
                </>
              );
              return (
                <div className="holemap-wrap">
                  {capture
                    ? <Suspense fallback={<div className="holemap-empty"><span className="spin sm" /> Loading satellite…</div>}><HoleMapGL key={`h${hole.num}-c`} hole={hm} me={gps}
                        capture center={[hmLat, hmLng]} saving={savingHole} expectedYards={hole.yards}
                        onSaveHole={(ends) => saveHole(hole.num, hole.par, ends)}
                        onSkip={() => setSkipMap((s) => new Set(s).add(hole.num))}
                        nav={{ num: hole.num, par: hole.par, yards: hole.yards, si: hole.si, onPrev: () => setHoleIdx((i) => Math.max(0, i - 1)), onNext: () => setHoleIdx((i) => Math.min(course.length - 1, i + 1)), canPrev: holeIdx > 0, canNext: holeIdx < course.length - 1 }} /></Suspense>
                    : hasHole
                      ? (satView
                          ? <Suspense fallback={<div className="holemap-empty"><span className="spin sm" /> Loading satellite…</div>}><HoleMapGL key="holemap-sat" hole={hm} me={gps} saving={savingHole}
                              nav={{ num: hole.num, par: hole.par, yards: hole.yards, si: hole.si, onPrev: () => setHoleIdx((i) => Math.max(0, i - 1)), onNext: () => setHoleIdx((i) => Math.min(course.length - 1, i + 1)), canPrev: holeIdx > 0, canNext: holeIdx < course.length - 1 }}
                              track={me ? { on: trackStats, strokes: useHcp ? strokesOn(myHcp, hole.si) : 0, fir: (myStats.fir ?? null) as boolean | null, onFir: (v) => sendStat(me, hole.num, "fir", v), putts: (myStats.putts ?? null) as number | null, onPutts: (v) => sendStat(me, hole.num, "putts", v) } : undefined}
                              players={glPlayers}
                              bag={myBag} clubRecOn={clubRecOn && !(state as any)?.noClubAssist && myBag.length > 0}
                              distLabel={distanceModeLabel(dmode)} distReliable={dmode === "current"}
                              menu={holeToolsMenu}
                              onAdjust={(id, d) => adjust(id, d)}
                              onScorePar={(id) => setPar(id)}
                              onOpenPad={(id) => openEditCell(id, hole.num)} /></Suspense>
                          : <HoleMap hole={hm} me={gps} others={groupOthers} weather={weather} shots={shots[hole.num] || []} />)
                      : <div className="holemap-empty">This hole isn't mapped yet.<button className="hm-maplink" onClick={() => setSkipMap((s) => { const n = new Set(s); n.delete(hole.num); return n; })}><MapPin size={13} /> Map this hole</button>You can still enter scores on the Full Card.</div>}
                  {/* B-4 — GPS hole suggestion. Advisory only; the golfer taps to jump or dismisses (and it
                      won't be offered again this round). Manual prev/next always remain available. */}
                  {suggestedHole != null && !capture && (
                    <div className={`holenav-suggest ${satView ? "sat" : ""}`} role="status">
                      <MapPin size={15} />
                      <span>You're on <b>Hole {suggestedHole}</b></span>
                      <button className="hns-go" onClick={() => { goToHole(suggestedHole); }}>Go</button>
                      <button className="hns-x" aria-label="dismiss" onClick={() => setDismissedHoles((d) => d.includes(suggestedHole) ? d : [...d, suggestedHole])}><X size={14} /></button>
                    </div>
                  )}
                  {/* §4 — in the satellite view EVERYTHING below lives in the on-map gear menu + the shots
                      sheet, so the hole screen never scrolls. The diagram (nomap) view keeps the stacked
                      controls below. */}
                  {satView && gps && shotsOpen && (
                    <div className="shots-sheet" role="dialog" aria-label="shot tracking">
                      <div className="shots-sheet-hd"><span>Shot tracking</span><button onClick={() => setShotsOpen(false)} aria-label="close"><X size={16} /></button></div>
                      <div className="clubrow">
                        {(myBag.filter((c) => c.type !== "putter").length ? myBag.filter((c) => c.type !== "putter").map((c) => c.name) : CLUBS).map((c) => <button key={c} className={`clubchip ${club === c ? "on" : ""}`} onClick={() => setClub(c)}>{c}</button>)}
                      </div>
                      <button className="markbtn" onClick={() => markShot(hm.tee)}><MapPin size={15} /> Mark {club} at my spot</button>
                      {(shots[hole.num]?.length || 0) > 0 && (
                        <div className="shotlist">
                          {shots[hole.num].map((s: any, i: number) => (
                            <div className="shotrow" key={i}><span className="sr-n">{i + 1}</span><span className="sr-club">{s.club}</span><span className="sr-dist">{s.dist != null ? `${dispDist(s.dist)} ${dispUnit()}` : "–"}</span></div>
                          ))}
                          <button className="shotundo" onClick={() => undoShot(hole.num)}>Undo last shot</button>
                        </div>
                      )}
                    </div>
                  )}
                  {hasHole && !capture && !satView && (<>
                  {holeMap?.offline && <div className="hm-note hm-offline"><MapPin size={12} /> Offline — showing this course's saved map. Distances still work from GPS.</div>}
                  {geoRow?.status === "conflicting" && <div className="hm-note hm-conflict">Mapped ≈{dispDist(geoRow.mappedYds)} {dispUnit()} vs card {dispDist(geoRow.cardYds)} {dispUnit()}. The map uses an approximate tee point, so some gap is normal; if it looks wrong, check the par/yardage on the Full Card.</div>}
                  <div className="holemap-legend">
                    <span className="lg lg-t">Tee</span><span className="lg lg-f">Fairway</span>
                    <span className="lg lg-r">Rough</span><span className="lg lg-g">Green</span>
                    <span className="lg lg-b">Bunker</span><span className="lg lg-w">Water</span>
                  </div>
                  <button className={`locbtn ${gps ? "on" : ""}`} onClick={toggleGps}>
                    <MapPin size={15} />{gps ? "Stop tracking" : gpsErr === "locating" ? "Locating…" : "Show my distance"}
                  </button>
                  {gps && <div className={`gps-acc ${accSt}`}>{distanceModeLabel(dmode)}{gps.acc != null && dmode !== "last-known" ? ` · ±${Math.round(gps.acc)}m` : ""}</div>}
                  {/* B5 — club suggestions: a one-tap set-up link when the bag is empty, or a show/hide toggle. */}
                  {!(state as any)?.noClubAssist && (
                    myBag.length === 0
                      ? <a className="hm-baglink" href="#/profile">Set up My Bag for club tips</a>
                      : <button className="clubrec-toggle" onClick={toggleClubRec}>{clubRecOn ? "Hide club tips" : "Show club tips"}</button>
                  )}
                  {gps && me && (
                    <button className={`sharebtn ${share ? "on" : ""}`} onClick={toggleShare}>
                      <Users size={14} />{!share ? "Share my spot with the group" : shareStatus === "active" ? "Sharing my spot — tap to stop" : shareStatus === "pending" ? "Starting to share… — tap to stop" : "Sharing (reconnecting…) — tap to stop"}
                    </button>
                  )}
                  {gps && !me && <div className="loc-err" style={{ color: "var(--mut)" }}>Claim your name on the scorecard to share your spot with the group.</div>}
                  {gpsErr && gpsErr !== "locating" && <div className="loc-err">{gpsErr}</div>}
                  {groupOthers.length > 0 && <div className="hm-note">{groupOthers.length} other{groupOthers.length > 1 ? "s" : ""} sharing position live</div>}
                  {gps && (
                    <div className="shots">
                      <button className="shots-toggle" onClick={() => setShotsOpen((o) => !o)}>
                        <Target size={15} /> {shotsOpen ? "Hide shot tracking" : "Track my shots"}{(shots[hole.num]?.length || 0) > 0 ? ` · ${shots[hole.num].length}` : ""}
                      </button>
                      {shotsOpen && (
                        <div className="shots-body">
                          {/* B5 — shot tracking uses the golfer's own My Bag clubs when configured (so a marked
                              shot ties to a real club), falling back to the generic list otherwise. The marked
                              distance is a MEASURED displacement, kept separate from the bag's entered carry. */}
                          <div className="clubrow">
                            {(myBag.filter((c) => c.type !== "putter").length ? myBag.filter((c) => c.type !== "putter").map((c) => c.name) : CLUBS).map((c) => <button key={c} className={`clubchip ${club === c ? "on" : ""}`} onClick={() => setClub(c)}>{c}</button>)}
                          </div>
                          <button className="markbtn" onClick={() => markShot(hm.tee)}><MapPin size={15} /> Mark {club} at my spot</button>
                          {(shots[hole.num]?.length || 0) > 0 && (
                            <div className="shotlist">
                              {shots[hole.num].map((s: any, i: number) => (
                                <div className="shotrow" key={i}><span className="sr-n">{i + 1}</span><span className="sr-club">{s.club}</span><span className="sr-dist">{s.dist != null ? `${dispDist(s.dist)} ${dispUnit()}` : "–"}</span></div>
                              ))}
                              <button className="shotundo" onClick={() => undoShot(hole.num)}>Undo last shot</button>
                            </div>
                          )}
                          <div className="hm-note">Mark your ball after each shot, picking the club you hit — it builds your club distances over time.</div>
                        </div>
                      )}
                    </div>
                  )}
                  </>)}
                  {!satView && (capture || hasHole) && <div className="hm-note">{capture ? "Satellite © Esri · course features © OpenStreetMap" : `Diagram from OpenStreetMap · straight-line yards${gps ? " · live GPS, ±accuracy varies" : ""}`}</div>}
                </div>
              );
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
              </>
            )}
          </main>
        )}

        <nav className="tabs">
          <button onClick={() => setLeaving(true)}><Home size={17} /><span>Home</span></button>
          <button className={tab === "board" ? "on" : ""} onClick={() => setTab("board")}><Trophy size={17} /><span>Leaderboard</span></button>
          <button className={tab === "score" ? "on" : ""} onClick={() => setTab("score")}><ClipboardList size={17} /><span>Scorecard</span></button>
        </nav>

        {!claimed && (
          <div className="modal"><div className="sheet">
            {state.outing ? (
              <>
                <h3>{joinGroup ? `Join Group ${joinGroup}` : "Join the outing"}</h3>
                <p>{joinGroup ? "Add yourself to this foursome." : "Pick your foursome and add yourself."}</p>
                {!joinGroup && (
                  <label className="joinrow">Foursome
                    <select className="hcpin" value={pickGroup} onChange={(e) => setPickGroup(e.target.value)}>
                      {Array.from({ length: 36 }, (_, i) => String(i + 1)).map((n) => <option key={n} value={n}>Group {n}</option>)}
                    </select>
                  </label>
                )}
                <input className="admin-pw" placeholder="Your name" value={joinName} onChange={(e) => setJoinName(e.target.value)} />
                <label className="joinrow">Handicap
                  <input className="hcpin" type="number" inputMode="numeric" value={joinHcp} onChange={(e) => setJoinHcp(e.target.value)} />
                </label>
                <button className="primary" disabled={!joinName.trim()} onClick={doJoin}>Join{joinGroup ? ` Group ${joinGroup}` : ` Group ${pickGroup}`}</button>
                <button className="ghostbtn" onClick={() => claim(null)}>{isCreator ? "Just organizing" : "Just watching"}</button>
              </>
            ) : (
              <>
                <h3>Join this round</h3><p>Pick your name, or add yourself.</p>
                {state.players.length > 0 && (
                  <div className="claimlist">{state.players.map((p) => (<button key={p.id} onClick={() => claim(p.id)}>{p.name}<span>Hcp {p.hcp}</span></button>))}</div>
                )}
                <div className="joinadd">
                  <input className="admin-pw" placeholder="Your name" value={joinName} onChange={(e) => setJoinName(e.target.value)} />
                  <label className="joinrow">Handicap
                    <input className="hcpin" type="number" inputMode="numeric" value={joinHcp} onChange={(e) => setJoinHcp(e.target.value)} />
                  </label>
                  <button className="primary" disabled={!joinName.trim()} onClick={doJoin}>Add me</button>
                </div>
                <button className="ghostbtn" onClick={() => claim(null)}>Just watching</button>
              </>
            )}
          </div></div>
        )}

        <input ref={spFileIn} type="file" accept="image/*" onChange={onSpFile} style={{ display: "none" }} />
        {sponsorsOpen && (
          <div className="modal" onClick={() => setSponsorsOpen(false)}><div className="sheet sponsor-sheet" onClick={(e) => e.stopPropagation()}>
            <h3>Sponsors</h3>
            <div className="spm-sec">
              <label className="spm-lbl">Leaderboard banner</label>
              <input className="admin-pw" style={{ margin: "0 0 8px" }} placeholder="Sponsor name" value={sponsors.banner?.name || ""} onChange={(e) => saveSponsors({ ...sponsors, banner: { ...(sponsors.banner || {}), name: e.target.value } })} />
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
                <button className="addp" onClick={() => pickSpImg("hole")}><Camera size={14} /> {spImg ? "Logo ✓" : "Logo"}</button>
              </div>
              <input className="admin-pw" style={{ margin: "8px 0" }} placeholder={`Sponsor name for hole ${spHole}`} value={spName} onChange={(e) => setSpName(e.target.value)} />
              <button className="primary" disabled={!spName && !spImg} onClick={addHoleSponsor}>Add to hole {spHole}</button>
              {Object.keys(sponsors.holes || {}).length > 0 && (
                <div className="spm-list">
                  {Object.keys(sponsors.holes).map(Number).sort((a, b) => a - b).map((h) => (
                    <div className="spm-item" key={h}>{sponsors.holes[h].img && <img src={sponsors.holes[h].img} alt="" />}<b>Hole {h}</b><span>{sponsors.holes[h].name}</span><button onClick={() => removeHoleSponsor(h)} aria-label="remove"><X size={14} /></button></div>
                  ))}
                </div>
              )}
            </div>
            <button className="ghostbtn" onClick={() => setSponsorsOpen(false)}>Done</button>
          </div></div>
        )}

        {leagueSheet && (
          <div className="modal" onClick={() => { setLeagueSheet(false); setLeagueMsg(""); }}><div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h3>Submit to a league</h3>
            <p style={{ fontSize: 13.5, color: "var(--mut)", margin: "0 0 10px" }}>Credits this round's net scores to the league. Members are matched by the names on the scorecard.</p>
            {getLeagues().map((l) => (
              <button className="sharebig" key={l.code} onClick={() => submitLeague(l.code)} style={{ marginBottom: 8 }}><Trophy size={16} /> {l.name}</button>
            ))}
            {leagueMsg && <p className="hint" style={{ textAlign: "center" }}>{leagueMsg}</p>}
            <button className="ghostbtn" onClick={() => { setLeagueSheet(false); setLeagueMsg(""); }}>Cancel</button>
          </div></div>
        )}

        {inviteOpen && !state.outing && (
          <div className="modal"><div className="sheet">
            <h3>Invite your group</h3>
            <p>Partners scan this (or use the code) to join and score on the same card — no sign-in needed.</p>
            <div className="rd-qr" data-join-url={`${location.origin}/#/r/${code}`}>
              <QRCodeSVG value={`${location.origin}/#/r/${code}`} size={150} level="M" title="Scan to join this round" />
            </div>
            <button className="codepill sheetcode" onClick={copyCode}>{copied ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Code {code}</>}</button>
            <button className="sharebig" onClick={shareRound}><Share2 size={16} /> Share join link</button>
            <button className="primary" onClick={() => setInviteOpen(false)} style={{ marginTop: 10 }}>Start scoring</button>
          </div></div>
        )}
        {leaving && (
          <div className="modal"><div className="sheet">
            <h3>{roundTitle}</h3>
            <button className="codepill sheetcode" onClick={copyCode}>{copied ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Code {code}</>}</button>
            <button className="sharebig" onClick={shareRound}><Share2 size={16} /> Share live scorecard</button>
            {!state.outing && (
              <div className="rd-qr" data-join-url={`${location.origin}/#/r/${code}`}>
                <QRCodeSVG value={`${location.origin}/#/r/${code}`} size={148} level="M" title="Scan to join this round" />
                <span className="rd-qr-cap">Playing partners scan this to join and score on the same card — no sign-in needed.</span>
              </div>
            )}
            {state.outing && isAdmin && (
              <button className="sharebig" onClick={() => { setLeaving(false); setSponsorsOpen(true); }} style={{ marginTop: 8 }}><Camera size={16} /> Manage sponsors</button>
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
                            <button className="ag-del" onClick={() => { if (window.confirm(`Delete Group ${g} and its scores?`)) sendDeleteGroup(adminToken, g); }}>Delete</button>
                          </div>
                          <div className="ag-members">
                            {members.map((p) => (
                              <span className="ag-chip" key={p.id}>{p.name}
                                <button onClick={() => { if (window.confirm(`Remove ${p.name}?`)) sendRemovePlayer(adminToken, p.id); }} aria-label="remove">×</button>
                              </span>
                            ))}
                            {members.length === 0 && <em className="gl-hint">empty</em>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            <p>Leaving keeps this round on your phone so you can jump back in. Ending it removes it from your Resume when you’re done for the day.</p>
            <button className="primary" onClick={() => { location.replace(location.pathname + location.search); }}>Leave — keep it</button>
            <button className="dangerbtn" onClick={() => { try { sendEndPositions(); } catch { /* */ } try { const raw = localStorage.getItem("gs:rounds"); const list = raw ? JSON.parse(raw) : []; const i = list.findIndex((r: any) => r.code === code); if (i >= 0) { list[i].endedAt = Date.now(); localStorage.setItem("gs:rounds", JSON.stringify(list)); } } catch { /* */ } localStorage.setItem(`gs:ended:${code}`, "1"); localStorage.removeItem("gs:lastRound"); localStorage.removeItem("gs:lastRoundName"); location.replace(location.pathname + location.search); }}>End round</button>
            <button className="ghostbtn" onClick={() => setLeaving(false)}>Stay</button>
          </div></div>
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
