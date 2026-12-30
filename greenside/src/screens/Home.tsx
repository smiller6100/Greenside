import { HeldScoresIndicator } from "../components/HeldScores";
import { useRefresh } from "../lib/refresh"; // [P15-REFRESH]
import { CupOpsIndicator } from "../components/cup/CupOpsIndicator"; // P0-CUP
import { categoryOptions, defaultCategory, resolveTeeCard } from "../lib/teeCat"; // tee categories
import { useState, useEffect, useRef, useMemo } from "react";
import { eligibleForHandicapInput } from "../lib/history"; // the same rounds My stats counts
import { NavDrawer } from "../components/NavDrawer";
import { GolferNavItems } from "../components/intelnav/GolferNav"; // [INTEL-NAV]
import { Plus, X, Search, Camera, MapPin, ChevronDown, RotateCcw, Trash2, ChevronLeft, ChevronRight, Menu, BarChart3, Flag, Building2, Settings, ListChecks, User, Trophy, Lock, Check, AlertTriangle, Shield, Medal, CalendarPlus } from "lucide-react";

// Stroke index must be a complete 1..N set (1..18 for 18 holes, 1..9 per nine). Report any gaps or
// repeats so a bad scan is obvious and quick to correct.
function siReport(course: any[]): { label: string; missing: number[]; dups: number[] }[] {
  const labeled = course.some((h: any) => h.nine);
  const groups: any[][] = [];
  if (labeled) { let s = 0; for (let i = 1; i <= course.length; i++) { if (i === course.length || course[i].nine !== course[s].nine) { groups.push(course.slice(s, i)); s = i; } } }
  else groups.push(course);
  const out: { label: string; missing: number[]; dups: number[] }[] = [];
  for (const g of groups) {
    const len = g.length;
    const vals = g.map((h: any) => Number(h.si) || 0);
    const counts: Record<number, number> = {};
    vals.forEach((v) => { if (v >= 1) counts[v] = (counts[v] || 0) + 1; });
    const dups = Object.keys(counts).map(Number).filter((k) => counts[k] > 1 || k > len).sort((a, b) => a - b);
    const missing: number[] = []; for (let n = 1; n <= len; n++) if (!vals.includes(n)) missing.push(n);
    if (dups.length || missing.length) out.push({ label: labeled ? (g[0].nine || "") : "", missing, dups });
  }
  return out;
}
import { getAccount, rereadAccount, syncDown, deleteRound, pushPrefs, golfName, authHeaders } from "../lib/account";
import { sbxStore } from "../lib/sandboxPass";
import AddGolfers, { acctKey, nameKey, type PickedGolfer, type SourcePartner } from "../components/AddGolfers";
import { hcpFields, keepHcp, knownHcp } from "../lib/hcp";
import { computeStandings, fmtToPar, roundDiffs, estimateHandicap, courseIntegrityReport } from "../lib/golf";
import HomeResume from "../components/home/HomeResume"; // ROUND8 (#27)
import { resumableRounds, readResumeInputs } from "../lib/homeResume"; // ROUND8 (#27)
import { getLeagues } from "../lib/leagues"; // ROUND8 (#27)
import RoundSnapshot from "../components/RoundSnapshot";
import { DEFAULT_COURSE, type Hole, HCP_DEFS, } from "../lib/golf";
import { askConfirm } from "../components/ui/ask9";
import { cardFor, cleanNine, guessSi, onlyMap, printedTotalNotes } from "../lib/courseSetup";
import GamesField from "../components/games/GamesField"; // GAMES9 — format picker
import { payloadFromGames, gamesFromRound, type RoundGames } from "../lib/games/round"; // GAMES9
import { gameDef } from "../lib/games/catalog"; // GAMES9
import { recordCourse } from "../lib/courses";
import { parseGs2Link } from "../lib/gs2Link";
import { TodayGolf } from "../components/play/PlayUpcoming"; // P13-K, P14-C
import LateGolf from "../components/home/LateGolf"; // P15
import { useHomeArrivals } from "../lib/homeArrivals"; // P15
import GolfBell from "../components/play/GolfBell"; // P14-D
import { takeStart } from "../lib/plays";
import { fetchCourse } from "../components/CoursePicker";
import CoursePicker, { ninesRawFromCatalog, composeNineTees, NineChips, type CourseHit, type NineRaw } from "../components/CoursePicker";
import { QrCode, Briefcase, Users } from "lucide-react";
import { Sheet } from "../components/ui/Sheet"; // MODAL9
import { lazy, Suspense } from "react";
const QrScannerLazy = lazy(() => import("../components/qr/QrScanner")); // Workstream G — loaded only when opened
const QrScanner = (p: { onClose: () => void }) => <Suspense fallback={null}><QrScannerLazy {...p} /></Suspense>;
import { Dialog } from "../components/ui/Dialog"; // MODAL9
import { fileToJpeg } from "../lib/imageFile";
import { PHOTO_TRIAL } from "../lib/scorecardImport";

// [CLEAN8] app version lives in lib/appVersion (shown only in Settings › About)




export default function Home({ endedLink = null, onEndedLinkDone }: { endedLink?: { code: string; group: string | null } | null; onEndedLinkDone?: () => void } = {}) {
  const signedIn = !!getAccount(); // account features (stats, leagues, rounds, cup, organizer tabs) require this
  const [mode, setMode] = useState<"create" | "quick" | "join">("create");
  const [menuOpen, setMenuOpen] = useState(false);
  const [roundName, setRoundName] = useState("Saturday Round");
  const [nameTouched, setNameTouched] = useState(false);
  // `players` now holds ONLY the ADDED partners — the signed-in golfer is included implicitly from their
  // account identity at round creation, so they never type their own name (and a solo round needs no entry).
  const [players, setPlayers] = useState<{ name: string; hcp: string; group: string; acctId?: string; cat?: string }[]>([]);
  // Tee categories — asked only when the chosen tee's card prints rows that differ. null = the tee's own default.
  const [selfCat, setSelfCat] = useState<string | null>(null);
  const [roundCat, setRoundCat] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selfHcp, setSelfHcp] = useState("");        // self round handicap; blank = none (never fabricated)
  const [selfNameGuest, setSelfNameGuest] = useState(""); // guests only (no account): their own name
  const [roundType, setRoundType] = useState<"casual" | "league" | "outing">("casual");
  const outing = roundType === "outing";
  const [advOpen, setAdvOpen] = useState(false);
  const [gamesOpen, setGamesOpen] = useState(false);
  const [groupCount, setGroupCount] = useState(4);
  // B3 (J3) — a single unambiguous default: Net on, Gross a one-tap add. (Was Net+Gross both pre-selected,
  // which read as an ambiguous default.) A returning golfer's saved formats still override this below.
  const [formats, setFormats] = useState<Record<string, boolean>>({ net: true, gross: false, stableford: false, chicago: false, skins: false });
  const [games, setGames] = useState<Record<string, boolean>>({ wolf: false, nines: false, sixes: false, vegas: false, nassau: false, bbb: false, bestball: false });
  const [hcpMode, setHcpMode] = useState<"perHole" | "course" | "gross">("perHole");
  // GAMES9 — the catalog selection (format + side games). null = not chosen yet: Net / Gross follow `formats` (the
  // intelligent default and saved preference above). A remembered selection (profile.games9) restores it.
  const [gsel, setGsel] = useState<RoundGames | null>(null);
  const [joinCode, setJoinCode] = useState((location.hash.match(/#\/r\/([A-Za-z0-9-]+)/) || [])[1] || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [last] = useState(() => ({ code: localStorage.getItem("gs:lastRound") || "", name: localStorage.getItem("gs:lastRoundName") || "" }));
  const [confirmNew, setConfirmNew] = useState(false);
  const [roundsOpen, setRoundsOpen] = useState(false);
  const readMyRounds = (): any[] => { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } };
  const [myRounds, setMyRounds] = useState<any[]>(readMyRounds);
  const [viewRound, setViewRound] = useState<any | null>(null);
  const [delCode, setDelCode] = useState<string>("");
  const loadMyRounds = () => setMyRounds(readMyRounds());
  // ROUND8 (#27) — every round in progress (this device's AND the account's synced history), not only gs:lastRound.
  const resumeItems = useMemo(() => resumableRounds(readResumeInputs(getLeagues().length > 0)), [myRounds]);
  const simWaiting = resumeItems.some((x) => x.sim);
  useEffect(() => { if (simWaiting) import("./SimRound").catch(() => { /* fetched again when it opens */ }); }, [simWaiting]); // here before the signal goes
  const [synced, setSynced] = useState(() => !getAccount()), top = useHomeArrivals(resumeItems, synced); // P15

  // --- Device profile ("remember me") + GPS course awareness (Quick round + Start suggestions) ---
  const pendingPayload = useRef<any>(null); // a built Quick payload waiting on the "replace old round?" prompt
  const inviteOnStartRef = useRef(false);   // B3 — set when the host starts via "Start & invite" (opens the invite sheet on the round)
  const [recent, setRecent] = useState<SourcePartner[]>([]);
  type QState = "idle" | "locating" | "found" | "none" | "denied" | "error";
  const [qState, setQState] = useState<QState>("idle");
  const [qHit, setQHit] = useState<any>(null); // nearest course the GPS fix resolved to (Quick)
  const [qDist, setQDist] = useState(0);
  const posRef = useRef<{ lat: number; lng: number; ts: number } | null>(null);
  // B3 (1A) — the device profile (recent partners, default formats, last course) is scoped PER ACCOUNT when
  // signed in, so one golfer's recent players / preferences never leak to another account on a shared device.
  // Guests use the shared key; a returning golfer's synced prefs land in their scoped profile via syncDown.
  const profileKey = (): string => { try { const a = JSON.parse(localStorage.getItem("gs:account") || "null"); return a && a.id ? `gs:profile:${a.id}` : "gs:profile"; } catch { return "gs:profile"; } };
  const loadProfile = (): any => { try { return JSON.parse(localStorage.getItem(profileKey()) || "{}"); } catch { return {}; } };
  // One shared location fix, cached briefly, so Quick and the Start suggestions share a single prompt.
  function getPos(): Promise<{ lat: number; lng: number }> {
    return new Promise((resolve, reject) => {
      const c = posRef.current;
      if (c && Date.now() - c.ts < 120000) return resolve(c);
      if (!navigator.geolocation) return reject({ code: 2 });
      navigator.geolocation.getCurrentPosition(
        (p) => { const v = { lat: p.coords.latitude, lng: p.coords.longitude, ts: Date.now() }; posRef.current = v; resolve(v); },
        (e) => reject(e),
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
      );
    });
  }
  useEffect(() => {
    const prof = loadProfile();
    let auto: number | null = null;
    try { const raw = JSON.parse(localStorage.getItem("gs:rounds") || "[]"); const h = estimateHandicap(roundDiffs(eligibleForHandicapInput(raw))); if (h) auto = Math.max(0, Math.round(h.index)); } catch { /* */ }

    if (Array.isArray(prof.recent)) setRecent(prof.recent);
    // §2 — the signed-in golfer is automatically included as player 1 from their ACCOUNT (name + saved
    // handicap), so they never type their own name. A guest falls back to their last-used name. Their saved
    // handicap is the history estimate or the entered index (hcpSeed). Non-playing scorekeeper stays a choice.
    let seedTop: any = null; try { seedTop = JSON.parse(localStorage.getItem("gs:hcpSeed") || "null"); } catch { /* */ }
    // Self handicap default from history estimate → entered seed → last remembered — but NEVER fabricated:
    // a golfer with no handicap starts blank, and a blank handicap is stored as not set (lib/hcp.ts).
    // ONLY the golfer's OWN handicap: the account/history estimate or their explicitly entered seed. Never
    // prof.recent (those are now playing partners — using them could assign a partner's handicap to the
    // golfer). Unknown stays blank — distinct from an explicitly entered 0, and never a fabricated scratch.
    const selfHcpDefault = auto != null ? String(auto)
      : (seedTop && Number(seedTop.index) >= 0 ? String(Math.round(Number(seedTop.index))) : "");
    setSelfHcp(selfHcpDefault);
    // A guest (no account) still needs a name for themselves. Pre-fill from a DEDICATED remembered key —
    // not from recent partners (which no longer include the golfer themselves), so a partner's name is
    // never mistaken for the golfer's own.
    if (!getAccount()) { try { setSelfNameGuest(localStorage.getItem("gs:selfName") || ""); } catch { /* */ } }
    if (prof.formats && Object.values(prof.formats).some(Boolean)) setFormats((f) => ({ ...f, ...prof.formats }));
    else {
      // B3 (J3) — intelligent default: Net needs a usable handicap. A golfer with an estimated handicap (from
      // history), an entered handicap seed, or a remembered handicap defaults to Net; a golfer with none
      // defaults to Gross (which needs no handicap). An explicit saved preference (above) always wins, and
      // every other format/side game stays one tap away under Advanced.
      let seed: any = null; try { seed = JSON.parse(localStorage.getItem("gs:hcpSeed") || "null"); } catch { /* */ }
      // The net/gross default keys off the GOLFER'S OWN handicap only — never prof.recent (playing partners).
      const hasHcp = (auto != null && auto > 0) || (seed && Number(seed.index) > 0);
      setFormats((f) => (hasHcp ? { ...f, net: true, gross: false } : { ...f, net: false, gross: true }));
    }
    if (prof.hcpMode) setHcpMode(prof.hcpMode);
    if (prof.games9 && prof.games9.main && prof.games9.main.gameId) { try { setGsel(gamesFromRound(payloadFromGames(prof.games9))); } catch { /* GAMES9: ignore a stale selection */ } }
    if (getAccount()) syncDown().then((d) => { if (d) { loadMyRounds(); setFriends(Array.isArray(d.friends) ? d.friends : []); } }).catch(() => { /* offline */ }).finally(() => setSynced(true)); // pull cloud rounds + friends if signed in
  }, []);
  const [friends, setFriends] = useState<{ id: string; name: string; hcp?: any }[]>([]); // B3 — account friends for one-tap adds
  useRefresh(async () => { const d = await rereadAccount(); if (d) { loadMyRounds(); setFriends(Array.isArray(d.friends) ? d.friends : []); } return !!d; }, !!getAccount()); // golfers and settings already chosen for a round stay
  const deleteMyRound = (code: string) => {
    deleteRound(code); // removes locally, tombstones it so sync can't resurrect it, deletes in cloud
    setMyRounds((rs) => rs.filter((r) => r.code !== code)); setDelCode(""); if (viewRound?.code === code) setViewRound(null);
  };
  const roundResult = (snap: any) => {
    const fmt = ["net", "gross", "stableford", "chicago", "skins"].find((f) => snap.formats?.[f]) || "net";
    try {
      const st = computeStandings(snap, fmt);
      if (!st.length) return null;
      const winner = st[0];
      const wname = snap.players.find((p: any) => p.id === winner.id)?.name || "—";
      return { fmt, winner: wname, st };
    } catch { return null; }
  };

  // course
  const [courseId, setCourseId] = useState<string | null>(null); // R-SHARED-3 — stable catalog id of the picked course
  const [scanning, setScanning] = useState(false);
  const onRecord = useRef<{ id: string | null; pars: number[]; holes: number | null } | null>(null); // the picked course as GS2 has it, for the card that is scanned
  const [cardDoubt, setCardDoubt] = useState<{ read: string; by: string } | null>(null); // the golfer kept a card that names another course, or whose holes are not this course's
  const [msg, setMsg] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [scanRead, setScanRead] = useState(false); // the photo was read (not: the scan failed and the card is typed)
  const [course, setCourse] = useState<Hole[]>(DEFAULT_COURSE);
  const [tees, setTees] = useState<{ name: string; total: number; holes: Hole[]; rating?: number | null; slope?: number | null; printed?: { out?: number; in?: number; tot?: number } }[]>([]);
  const [teeName, setTeeName] = useState("");
  const [playNine, setPlayNine] = useState<"18" | "front" | "back">("18"); // B3 — front/back/full-18 play
  useEffect(() => { if (course.length !== 18) setPlayNine("18"); }, [course.length]); // reset when a new course loads/clears
  const [courseName, setCourseName] = useState("");
  const [courseWhere, setCourseWhere] = useState("");
  const [courseSrc, setCourseSrc] = useState<{ source: string; url: string | null } | null>(null);
  const [nines3, setNines3] = useState(false);
  const nines3Ref = useRef(false);
  const scanModeRef = useRef<"9" | "18" | "27">("18");
  const [scanChoose, setScanChoose] = useState(false);
  const [scanErr, setScanErr] = useState(""); // said where the photo was asked for
  const [printedPar, setPrintedPar] = useState<{ out?: number; in?: number; tot: number } | null>(null); // the par totals the scanned card prints
  const chooseScan = (mode: "9" | "18" | "27") => {
    scanModeRef.current = mode; nines3Ref.current = mode === "27"; setNines3(mode === "27"); setScanChoose(false);
    setTimeout(() => fileIn.current?.click(), 0);
  };
  const [ninesRaw, setNinesRaw] = useState<NineRaw[] | null>(null);
  const [ninePick, setNinePick] = useState<number[]>([]);
  // Shared multi-nine composition (CoursePicker.composeNineTees): chosen nines → per-tee round course.
  const composeFromPick = (raw: typeof ninesRaw, pick: number[]) => {
    if (!raw || !pick.length) return;
    const c = composeNineTees(raw, pick);
    setTees(c.tees);
    setTeeName(c.teeName);
  };
  const pickNines = (next: number[]) => { setNinePick(next); composeFromPick(ninesRaw, next); };
  const toggleNine = (i: number) => {
    const has = ninePick.includes(i);
    const next = has ? ninePick.filter((x) => x !== i) : [...ninePick, i];
    if (next.length) pickNines(next);
  };
  const [loc, setLoc] = useState<{ lat: number | null; lng: number | null }>({ lat: null, lng: null });
  const [siGuess, setSiGuess] = useState<number[]>([]);          // holes whose stroke index was worked out for this round, not read or typed
  const [fromMap, setFromMap] = useState(false);                  // par and stroke index are the map's: no scorecard has been seen for this course
  const siEstimated = siGuess.length > 0 || !!(ninesRaw && ninePick.some((i) => ninesRaw[i] && !cleanNine(ninesRaw[i].si)));
  const mapCard = onlyMap(fromMap, scanned, course);
  const [editing, setEditing] = useState(false);
  const [rowsOpen, setRowsOpen] = useState(false);                // the card prints several handicap rows and the photo does not say which tees each is for
  const debounce = useRef<ReturnType<typeof setTimeout>>();
  const fileIn = useRef<HTMLInputElement>(null);

  // R-SHARED-3 — course search / favorites / recents / nearby live in the shared CoursePicker (inline variant).
  // It hands back the catalog scorecard; Home applies it to its course card exactly as before.
  function applyCatalogCourse(data: any, hit: CourseHit) {
    setMsg(""); setCardDoubt(null);
    const rawHoles: any[] = (data.holes || []).map((h: any) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si, nine: h.nine }));
    const cid = data.id != null && String(data.id) ? String(data.id) : (hit.id ? String(hit.id) : null);
    // A saved 27-hole / three-nines course: rebuild the nine picker instead of a flat load.
    const raw = ninesRawFromCatalog(data);
    onRecord.current = { id: cid, pars: raw ? [] : rawHoles.map((h) => Number(h.par) || 0), holes: raw || (data.provenance === "osm" && !data.verified) ? null : rawHoles.length || null };
    if (raw) {
      const pick = raw.length >= 2 ? [0, 1] : raw.map((_, i) => i);
      setNinesRaw(raw); setNinePick(pick); composeFromPick(raw, pick);
      setCourseName(data.name || hit.name); setCourseWhere(data.where || hit.where || ""); setCourseId(cid);
      setLoc({ lat: data.lat ?? hit.lat, lng: data.lng ?? hit.lng });
      setSiGuess([]); setFromMap(false); setScanned(false); setLoaded(true); setEditing(false);
      setCourseSrc(data.source ? { source: data.source, url: data.sourceUrl || null } : null);
      if (!nameTouched) setRoundName(data.name || hit.name);
      return;
    }
    const holes: Hole[] = rawHoles.map((h) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si }));
    // P11-A — the catalog keeps a missing stroke index UNKNOWN. So net play still works, THIS round estimates one from
    // hole length and says so ("Stroke index was estimated"); the estimate is never written back as card data.
    const estSi = guessSi(holes); holes.forEach((h) => { if (estSi[h.num]) h.si = estSi[h.num]; });
    // Tee categories — a tee's printed category rows (women's par / stroke index, per-category rating) travel with it.
    const tlist = (data.tees || []).map((t: any) => ({ name: t.name, total: t.total, rating: t.rating ?? null, slope: t.slope ?? null, ...(t.gender ? { gender: t.gender } : {}), ...(t.ratings && typeof t.ratings === "object" ? { ratings: t.ratings } : {}),
      holes: (t.holes || []).map((h: any) => ({ num: h.num, par: h.par, yards: h.yards, si: Number(h.si) >= 1 ? h.si : (estSi[h.num] || 0), ...(h.byCat && typeof h.byCat === "object" ? { byCat: h.byCat } : {}), ...(h.alt ? { alt: h.alt } : {}) })) }));
    const tfinal = tlist.length ? tlist : [{ name: "Tees", total: holes.reduce((s: number, h: Hole) => s + (h.yards || 0), 0), holes }];
    setTees(tfinal); setTeeName(data.defaultTee || tfinal[0]?.name || "");
    setCourse(holes); setCourseName(data.name || hit.name); setCourseWhere(data.where || hit.where || ""); setCourseId(cid);
    setCourseSrc(data.source ? { source: data.source, url: data.sourceUrl || null } : null);
    setLoc({ lat: data.lat ?? hit.lat, lng: data.lng ?? hit.lng });
    setSiGuess(data.siEstimated ? holes.map((h) => h.num) : Object.keys(estSi).map(Number)); setFromMap(data.provenance === "osm" && !data.verified); setScanned(false); setLoaded(true);
    if (!nameTouched) setRoundName(data.name || hit.name);
  }
  // P13-K — "Start this round" on a plan: its course, holes and golfers are filled in here, in the ordinary setup. The
  // plan's id travels with the round, and the server gives a plan one round however often it is started.
  const [plan, setPlan] = useState<{ id: string; title: string; named: boolean } | null>(null);
  useEffect(() => {
    const begin = () => { const s = takeStart(); if (!s) return;
    setMode("create"); requestAnimationFrame(() => document.querySelector(".gs2home .seg-btn")?.scrollIntoView({ block: "start", behavior: "smooth" }));
    setPlan({ id: s.id, title: s.title, named: !!s.named }); setPlayers(s.players.slice(0, 7).map((name) => ({ name, hcp: "", group: "A" })));
    const c = s.course; if (!c) return;
    const hit = { id: c.id || "", name: c.name, where: c.where || "", lat: c.lat ?? null, lng: c.lng ?? null };
    if (!c.id) { keepCourseIdentity(hit); setMsg("no-card"); return; }
    void fetchCourse(c.id).then((r) => { if (!r.ok || !r.data?.holes?.length) { keepCourseIdentity(hit); setMsg("no-card"); return; } applyCatalogCourse(r.data, hit); if (s.holes === 9 && r.data.holes.length === 18) setPlayNine("front"); });
    }; begin(); window.addEventListener("gs-playstart", begin); return () => window.removeEventListener("gs-playstart", begin);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // No scorecard on file: keep the course identity + location, so a scan (or starting anyway) still gets a
  // satellite hole map instead of a dead end.
  function keepCourseIdentity(hit: CourseHit) {
    setCourseName(hit.name); setCourseWhere(hit.where || ""); setCourseId(/^(c|osm)_/.test(String(hit.id || "")) ? String(hit.id) : null);
    if (hit.lat != null && hit.lng != null) setLoc({ lat: hit.lat, lng: hit.lng });
  }

  async function onScan(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    setScanning(true); setMsg(""); setScanErr("");
    // The scorecard completes the course that was picked: its name, place and record stay, whatever the photo makes of the name.
    const rec = onRecord.current?.id === courseId ? onRecord.current : null, picked = courseName.trim() && (courseId || loc.lat != null) ? { name: courseName.trim(), where: courseWhere, pars: rec?.pars, holes: rec?.holes } : null;
    const place = async (read: string, holes: { par?: number | null }[]) => {
      const fit = picked && cardFor(read, holes, picked), byHoles = fit?.by === "holes";
      const mine = !!picked && (fit!.is === "same" || await askConfirm(byHoles ? `The holes on this card do not match ${picked.name}.` : read ? `The card reads "${read}". You picked "${picked.name}".` : `The card's name could not be read. You picked "${picked.name}".`, { title: "Which course is this?", confirmLabel: `Keep ${picked.name}`, cancelLabel: read && !byHoles ? `Use ${read}` : "Another course" }));
      setCardDoubt(mine && fit!.is === "differs" ? { read, by: fit!.by! } : null);
      if (!mine) { setCourseName(read); setCourseWhere(""); setCourseId(null); setLoc({ lat: null, lng: null }); }
      if (!nameTouched && (mine ? picked!.name : read)) setRoundName(mine ? picked!.name : read);
    };
    // Whatever goes wrong (bad photo, slow read, timeout), drop into the editable blank card so the
    // round can still happen — the person just types the holes in.
    const toManual = (why: string) => {
      setScanErr(why);
      if (loaded) return; // the course is open already: what is known of it stays, and the rest can be typed
      const blank = DEFAULT_COURSE.map((h) => ({ ...h, yards: 0, si: 0 })).slice(0, scanModeRef.current === "9" ? 9 : 18);
      setTees([{ name: "Tees", total: 0, holes: blank }]); setTeeName("Tees");
      setScanRead(false); setCourse(blank); if (!picked) { setCourseName(""); setCourseWhere(""); setCourseId(null); setLoc({ lat: null, lng: null }); }
      setSiGuess([]); setScanned(true); setLoaded(true); setEditing(true);
    };
    try {
      const blob = await fileToJpeg(file);
      const q = scanModeRef.current === "27" ? "?nines=3" : scanModeRef.current === "9" ? "?holes=9" : "";
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 90000);
      const r = await fetch(`/api/courses/scan${q}`, { method: "POST", headers: { "content-type": "image/jpeg" }, body: blob, signal: ctrl.signal });
      clearTimeout(timer);
      if (!r.ok) {
        toManual("Couldn't read that photo clearly — enter the holes by hand below, or try a flatter, brighter shot.");
      } else {
        const data: any = await r.json();
        if (data.multiNine && Array.isArray(data.nines) && data.nines.length) {
          const raw = data.nines.map((n: any) => ({ name: String(n.name || "Nine"), par: n.par || [], si: n.si || [], tees: (n.tees || []).map((t: any) => ({ name: t.name, yards: t.yards || [], ...((data.pairs || []).some((p: any) => p.tee === t.name) ? { pairs: data.pairs.filter((p: any) => p.tee === t.name).map(({ tee: _t, ...p }: any) => p) } : {}) })) }));
          const pick = raw.length >= 2 ? [0, 1] : raw.map((_: any, i: number) => i);
          setNinesRaw(raw); setNinePick(pick); composeFromPick(raw, pick);
          setSiGuess([]); setScanned(true); setScanRead(true); setLoaded(true); setEditing(raw.some((n: NineRaw) => n.par.some((p) => !p)));
          await place(String(data.name || "").trim(), []);
        } else {
        const holes: Hole[] = (data.holes || []).map((h: any) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si })), est = guessSi(holes); // a stroke index that was not read: worked out for this round, and marked
        holes.forEach((h) => { if (est[h.num]) h.si = est[h.num]; });
        const tlist = (data.tees || []).map((t: any) => ({ name: t.name, total: t.total, rating: t.rating ?? null, slope: t.slope ?? null, ...(t.ratings ? { ratings: t.ratings } : {}), ...(t.printed ? { printed: t.printed } : {}),
          holes: (t.holes || []).map((h: any) => ({ num: h.num, par: h.par, yards: h.yards, si: est[h.num] || h.si, ...(h.byCat ? { byCat: h.byCat } : {}), ...(h.alt ? { alt: h.alt } : {}) })) }));
        const base = holes.length ? holes : DEFAULT_COURSE;
        const tfinal = tlist.length ? tlist : [{ name: "Tees", total: base.reduce((s: number, h: Hole) => s + (h.yards || 0), 0), holes: base }];
        setTees(tfinal); setTeeName(data.defaultTee || tfinal[0]?.name || "");
        setNinesRaw(null); setNinePick([]); setCourse(base); setPrintedPar(data.printedPar || null); setRowsOpen(!!data.rowsOpen?.includes("handicap")); setSiGuess(Object.keys(est).map(Number)); setScanned(true); setScanRead(true); setLoaded(true); setEditing(true);
        await place(String(data.name || "").trim(), holes);
        }
      }
    } catch (err: any) {
      toManual(err?.name === "AbortError" ? "That scan took too long — enter the holes by hand below, or try again." : "Couldn't read that photo — enter the holes by hand below, or try a clearer, flatter shot.");
    }
    setScanning(false);
    if (fileIn.current) fileIn.current.value = "";
  }

  function clearCourse() {
    setLoaded(false); setScanned(false); setScanRead(false); setScanErr(""); setCourse(DEFAULT_COURSE); setCourseName(""); setCourseWhere(""); setCourseSrc(null); setCourseId(null); setCardDoubt(null); onRecord.current = null;
    setTees([]); setTeeName(""); setNinesRaw(null); setNinePick([]); setFromMap(false); setPrintedPar(null); setScanChoose(false);
    setLoc({ lat: null, lng: null }); setSiGuess([]); setEditing(false); setMsg("");
  }
  // The selected tee always feeds the round's course (par/SI are shared across tees).
  useEffect(() => {
    if (!tees.length) return;
    const t = tees.find((x) => x.name === teeName) || tees[0];
    if (t) setCourse(t.holes.map((h) => ({ ...h })));
  }, [tees, teeName]);

  const selectTee = (name: string) => setTeeName(name);

  // Par and S.I. are usually shared by every tee; yards belong to one tee. P11-3: an edit changes the SELECTED tee and
  // every tee that shared its old value on that hole — a tee with its own par/SI (a women's tee, another layout) keeps it.
  const editShared = (i: number, key: "par" | "si", n: number) => setTees((ts) => {
    const sel = ts.find((t) => t.name === teeName) || ts[0];
    const old = sel?.holes[i]?.[key];
    return ts.map((t) => (t === sel || t.holes[i]?.[key] === old ? { ...t, holes: t.holes.map((h, k) => (k === i ? { ...h, [key]: n } : h)) } : t));
  });
  const editPar = (i: number, v: string) => editShared(i, "par", Math.max(0, Math.min(7, parseInt(v) || 0)));
  const editSI = (i: number, v: string) => { const num = course[i]?.num; setSiGuess((g) => g.filter((n) => n !== num)); editShared(i, "si", Math.max(0, Math.min(18, parseInt(v) || 0))); };
  const clearSI = () => { setSiGuess([]); setTees((ts) => ts.map((t) => ({ ...t, holes: t.holes.map((h) => ({ ...h, si: 0 })) }))); };
  // The map has nine holes of this course so far. The golfer knows whether that is all of it.
  const allEighteen = () => { setTees((ts) => ts.map((t) => ({ ...t, holes: [...t.holes, ...Array.from({ length: 18 - t.holes.length }, (_, i) => ({ num: t.holes.length + i + 1, par: 0, yards: 0, si: 0 }))] }))); setEditing(true); };
  const editYards = (teeIdx: number, i: number, v: string) => {
    const n = Math.max(0, Math.min(999, parseInt(v) || 0));
    setTees((ts) => ts.map((t, ti) => {
      if (ti !== teeIdx) return t;
      const holes = t.holes.map((h, k) => (k === i ? { ...h, yards: n } : h));
      return { ...t, holes, total: holes.reduce((s, h) => s + (h.yards || 0), 0) };
    }));
  };

  const GL = (n: number) => String.fromCharCode(65 + n);
  const cap = outing ? 32 : 8;
  // The signed-in golfer's identity for this round: stable account id + golf display name. A guest has no
  // account, so they use the name they typed (falling back to "You"). This is who gets added implicitly.
  const acct = getAccount();
  const selfDisplay = (signedIn ? golfName() : selfNameGuest.trim() || "You");
  const selfKey = acct ? acctKey(acct.id) : nameKey(selfDisplay);
  // Keys already in the round (self + added partners) so the picker never adds a duplicate or the self.
  const existingKeys = new Set<string>([selfKey, ...players.map((p) => (p.acctId ? acctKey(p.acctId) : nameKey(p.name)))]);
  const maxAdd = Math.max(0, cap - 1 - players.length); // one slot is the implicit self
  // The final roster for creation: self first (account identity), then the added partners. For an outing the
  // creator is still p1, with partners coming from registration rather than this screen.
  const buildRoster = () => [{ name: selfDisplay, hcp: selfHcp, group: "A" as string }, ...players];
  const onPickGolfers = (picks: PickedGolfer[]) => {
    setPlayers((ps) => {
      const room = Math.max(0, cap - 1 - ps.length);
      const add = picks.slice(0, room).map((p) => ({ name: p.name, hcp: p.hcp ? String(Math.round(Number(p.hcp))) : "", group: "A", acctId: p.acctId }));
      return [...ps, ...add];
    });
  };
  const rmP = (i: number) => setPlayers(players.filter((_, k) => k !== i));
  const setP = (i: number, key: "name" | "hcp", v: string) => setPlayers(players.map((p, k) => (k === i ? { ...p, [key]: v } : p)));
  const cycleGroup = (i: number) => setPlayers(players.map((p, k) => (k === i ? { ...p, group: GL((p.group.charCodeAt(0) - 65 + 1) % Math.max(1, groupCount)) } : p)));
  const chooseType = (t: "casual" | "league" | "outing") => {
    setRoundType(t);
    if (t === "outing") setPlayers((ps) => ps.map((p, i) => ({ ...p, group: GL(Math.floor(i / 4)) })));
  };
  const setGroups = (n: number) => {
    const gc = Math.max(2, Math.min(8, n)); setGroupCount(gc);
    setPlayers((ps) => ps.map((p) => ({ ...p, group: p.group.charCodeAt(0) - 65 >= gc ? GL(gc - 1) : p.group })));
  };
  const parTotal = course.reduce((s, h) => s + h.par, 0);
  const selTee = tees.find((t) => t.name === teeName) || tees[0];
  const catOpts = loaded && selTee ? categoryOptions(selTee) : [];
  const wrongRating = selTee?.rating != null && (course.length !== 18 && selTee.rating >= 50); // an 18-hole rating is never a nine's
  const catDef = catOpts.length ? (defaultCategory(selTee) || "") : "";
  const catOf = (v: string | null | undefined) => (catOpts.length ? (v != null && catOpts.some((o) => o.value === v) ? v : catDef) : "");

  // One way to scan a course's card, before a course is open and on one whose card is not known yet.
  const scanAsk = !scanChoose ? (<>
    <button className="scanbtn" disabled={scanning} onClick={() => setScanChoose(true)}>
      <Camera size={16} /> {scanning ? "Reading scorecard…" : loaded ? "Scan its scorecard" : "Scan course scorecard"}
    </button>
    {scanErr && !scanning && <p className="err" role="alert" data-testid="scan-err">{scanErr}</p>}
  </>) : (
    <div className="scanchoose">
      <div className="scanchoose-h">How many holes on the card?</div>
      <p className="imp-note" data-testid="photo-trial">{PHOTO_TRIAL}</p>
      <button className="scanopt" onClick={() => chooseScan("9")}><b>9-hole course</b><small>holes 1–9 only</small></button>
      <button className="scanopt" onClick={() => chooseScan("18")}><b>18-hole course</b><small>standard front & back nine</small></button>
      <button className="scanopt" onClick={() => chooseScan("27")}><b>27-hole course</b><small>three nines on one card</small></button>
      <button className="scanchoose-x" onClick={() => setScanChoose(false)}>Cancel</button>
    </div>
  );

  function onCreatePress() {
    setErr("");
    // The signed-in golfer (or the guest's own entry) is always in the roster, so a solo round is valid with
    // no players added — the golfer never has to enter their own name to start.
    const named = buildRoster().map((p) => p.name.trim()).filter(Boolean);
    if (!named.length) { setErr("Add a name for your round first."); return; }
    if (!Object.values(formats).some(Boolean)) { setErr("Pick at least one format."); return; }
    // P11-A — a card's unknown par stays unknown (never assumed 4). Scoring needs it, so name the holes and open the card.
    { const part = course.length === 18 && !ninesRaw?.length && playNine !== "18" ? (playNine === "front" ? course.slice(0, 9) : course.slice(9)) : course, miss = (part || []).filter((h: any) => !(Number(h.par) >= 3 && Number(h.par) <= 6)).map((h: any) => h.num);
      const two = part.find((h: any) => miss.includes(h.num) && h.alt?.par?.length > 1) as any;
      if (two && miss.length === 1) { setEditing(true); setErr(`Hole ${two.num} is printed par ${two.alt.par.join(" or ")}. Choose the one you are playing below to start.`); return; }
      if (course?.length && miss.length) { setEditing(true); setErr(`The scorecard has no par for hole${miss.length > 1 ? "s" : ""} ${miss.join(", ")}. Enter it below to start.`); return; } }
    pendingPayload.current = null;
    if (last.code) { setConfirmNew(true); return; }
    doCreate();
  }
  function deleteOldAndCreate() {
    // ROUND8 (#27) — "End it & start new" ends the old round on this device exactly like the round's own End round
    // (it was never deleted: the copy said "Delete" but only forgot gs:lastRound). Ended, it is not offered by Resume;
    // History still has it and can reopen it.
    if (last.code) { try { localStorage.setItem(`gs:ended:${last.code}`, "1"); const list = JSON.parse(localStorage.getItem("gs:rounds") || "[]"); const i = list.findIndex((r: any) => r.code === last.code); if (i >= 0 && !list[i].endedAt) { list[i].endedAt = Date.now(); localStorage.setItem("gs:rounds", JSON.stringify(list)); } } catch { /* */ } }
    localStorage.removeItem("gs:lastRound"); localStorage.removeItem("gs:lastRoundName");
    setConfirmNew(false);
    if (pendingPayload.current) { const p = pendingPayload.current; pendingPayload.current = null; submitPayload(p); } else doCreate();
  }
  async function doCreate() {
    setConfirmNew(false); setBusy(true);
    const named = buildRoster().map((p, i) => ({ name: p.name.trim(), hcp: p.hcp, group: p.group, cat: catOf(i === 0 ? selfCat : (p as any).cat), acctId: (p as any).acctId as string | undefined })).filter((p) => p.name);
    partnerAccts.current = named.map((p) => p.acctId);
    // For a three-nines course, save ALL nines to the catalog (raw, per-nine SI) so it stays a
    // 27-hole course on future searches — the round itself still uses the composed selection.
    let catalogHoles: any = null, catalogTees: any = null;
    if (ninesRaw && ninesRaw.length) {
      const typed = (i: number, k: number) => { const at = ninePick.indexOf(i); return at < 0 ? 0 : Number(course[at * 9 + k]?.par) || 0; }; // a par the photo did not give and the golfer entered
      catalogHoles = ninesRaw.flatMap((n, i) => n.par.map((p, k) => ({ num: k + 1, par: Number(p) || typed(i, k), yards: 0, si: Number(n.si[k]) || 0, nine: n.name })));
      const lists = ninesRaw.map((n) => n.tees.map((t) => t.name));
      let names = lists[0] || []; for (const a of lists.slice(1)) names = names.filter((nm) => a.includes(nm));
      if (!names.length) names = lists[0] || [];
      catalogTees = names.map((tn) => {
        const holes = ninesRaw.flatMap((n) => { const tee = n.tees.find((t) => t.name === tn), w = tee?.women; return n.par.map((p, k) => ({ num: k + 1, par: Number(tee?.par?.[k]) || Number(p) || typed(ninesRaw.indexOf(n), k), yards: tee ? Number(tee.yards[k]) || 0 : 0, si: Number(tee?.si?.[k]) || Number(n.si[k]) || 0, nine: n.name, ...(tee?.alt?.[k] ? { alt: tee.alt[k] } : {}), ...(w && (w.par[k] || w.si) ? { byCat: { F: { ...(w.par[k] ? { par: Number(w.par[k]) } : {}), ...(w.si ? { si: w.si[k] } : {}) } } } : {}) })); });
        const pairs = ninesRaw[0].tees.find((t) => t.name === tn)?.pairs; // the ratings printed for two nines stay with the course
        return { name: tn, total: holes.reduce((s, h) => s + h.yards, 0), holes, ...(pairs ? { pairs } : {}) };
      });
    }
    // B3 — front-nine / back-nine play on a standard 18-hole course. The round uses the chosen 9 holes
    // (keeping their real hole numbers, e.g. 10–18 for the back); multi-nine courses use the nine picker
    // instead, and the saved catalog is never sliced (above).
    const canSplit = loaded && course.length === 18 && !(ninesRaw && ninesRaw.length);
    const range = canSplit && playNine === "front" ? [0, 9] : canSplit && playNine === "back" ? [9, 18] : null;
    const playedCourse = range ? course.slice(range[0], range[1]) : course;
    const playedTees = range && tees.length ? tees.map((t) => { const h = t.holes.slice(range[0], range[1]); return { ...t, holes: h, total: h.reduce((s, x) => s + (x.yards || 0), 0) }; }) : (loaded && tees.length ? tees : null);
    if (range && scanned) { catalogHoles = course; catalogTees = tees; } // nine holes of a scanned eighteen are played: the course is still the whole card
    const typeLabel = roundType === "outing" ? "Outing" : roundType === "league" ? "League" : "Casual";
    const dateStr = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const nineLabel = range ? (playNine === "front" ? " · Front 9" : " · Back 9") : "";
    const autoName = `${loaded && courseName.trim() ? courseName.trim() : "Round"}${nineLabel} · ${dateStr} · ${typeLabel}`;
    const g9 = gsel ? payloadFromGames(outing ? { main: gsel.main, sides: [] } : gsel) : null; // GAMES9
    // Tee categories. An OUTING is scored on one category's row for the whole round (the server checks it against the
    // course database); an everyday round sends each golfer's choice and the server resolves their rows.
    const rc = outing && catOpts.length ? catOf(roundCat) : "";
    const rcCard = rc ? resolveTeeCard(playedTees || [], teeName, rc, playedCourse) : null;
    const payload = {
      name: plan?.named ? plan.title : autoName, /* P14-E: a plan's own name stays with the round */ formats: g9 ? g9.formats : formats, games: outing ? { wolf: false, nines: false, sixes: false, vegas: false, nassau: false, bbb: false, bestball: false } : (g9 ? g9.games : games),
      ...(g9 && !outing ? { gameId: g9.gameId, gameConfig: g9.gameConfig, sideGames: g9.sideGames } : {}), // GAMES9
      outing, roundType, groupCount, handicapMode: hcpMode,
      course: rcCard ? playedCourse.map((h, i) => ({ ...h, par: rcCard.holes[i].par, si: rcCard.holes[i].si })) : playedCourse, lat: loc.lat, lng: loc.lng,
      courseName: loaded ? courseName.trim() : "", courseWhere, teeName: loaded ? teeName : "", ...(rcCard ? { teeCategory: rc } : {}),
      // R-SHARED-3 — the stable catalog id of the course picked through the shared CoursePicker (null for a
      // typed/custom card or the demo course), plus the played layout, so the round snapshot is traceable. A scanned card
      // belongs to the course that was picked: the server keeps it on that course's one record.
      courseId: loaded ? courseId : null, ...(loaded && scanned && scanRead ? { cardScanned: true, ...(cardDoubt ? { cardDoubt } : {}) } : {}), ...(loaded && mapCard ? { cardFrom: "map" } : {}),
      courseLayout: range ? (playNine === "front" ? "front9" : "back9") : (ninesRaw && ninesRaw.length ? "nines" : (loaded ? (playedCourse.length === 9 ? "9" : "18") : null)),
      ...(ninesRaw && ninesRaw.length && ninePick.length ? { nines: ninePick.map((i) => ninesRaw[i]?.name).filter(Boolean) } : {}),
      tees: playedTees, defaultTee: loaded ? teeName : "",
      // B3 — the selected tee's published COURSE RATING / SLOPE travel with the round (for a future
      // rating-based handicap). NEVER attach the full-18 rating/slope to a front/back-9 round — a 9-hole
      // course rating is a separate published value we don't have, so a 9-hole round carries none.
      rating: range || wrongRating ? null : rcCard ? rcCard.rating : (selTee?.rating ?? null), slope: range || wrongRating ? null : rcCard ? rcCard.slope : (selTee?.slope ?? null), holesPlayed: playedCourse.length,
      catalogHoles, catalogTees,
      // P11-A — an estimated stroke index is for THIS round only: the worker banks it as unknown in the shared catalog.
      siEstimated: !!siEstimated, ...(siGuess.length && !ninesRaw ? { siGuessed: siGuess } : {}),
      players: named.map((p, i) => ({ id: `p${i + 1}`, name: p.name.trim(), ...hcpFields(p.hcp), ...(outing ? { group: p.group } : {}), ...(!outing && catOpts.length ? { cat: p.cat } : {}) })),
    };
    return submitPayload(payload);
  }

  // Shared POST + local bookkeeping for both the full form and Quick round.
  const partnerAccts = useRef<(string | undefined)[]>([]); // the account behind each player of the payload: kept on this phone only, never sent with the round
  function saveProfileFromPayload(payload: any) {
    try {
      const prof = loadProfile();
      // Remember a guest's OWN name for next time in a dedicated key (not in recent partners).
      if (!getAccount()) { try { const self = String((payload.players || [])[0]?.name || "").trim(); if (self) localStorage.setItem("gs:selfName", self); } catch { /* */ } }
      // Recent PARTNERS only — the roster's first entry is the golfer themselves, so skip it (you're not your
      // own recent partner).
      const incoming = (payload.players || []).map((p: any, i: number): SourcePartner => ({ name: String(p.name || "").trim(), hcp: keepHcp(p), acctId: partnerAccts.current[i] })).slice(1);
      const old = ((prof.recent as SourcePartner[]) || []).filter((p) => p?.name), recentNext: SourcePartner[] = [];
      const key = (p: SourcePartner) => (p.acctId ? acctKey(p.acctId) : nameKey(p.name)), seen = new Set<string>();
      for (const p of [...incoming, ...old]) {
        const k = key(p); if (!p.name || seen.has(k)) continue; seen.add(k);
        // no handicap this time: keep the one saved before
        recentNext.push({ name: p.name, hcp: p.hcp ?? old.find((o) => key(o) === k && knownHcp(o.hcp))?.hcp ?? null, ...(p.acctId ? { acctId: p.acctId } : {}) }); if (recentNext.length >= 12) break;
      }
      const next: any = { recent: recentNext, formats: payload.formats, hcpMode: payload.handicapMode };
      if (payload.gameId !== undefined || payload.sideGames) next.games9 = gamesFromRound(payload); // GAMES9 — remember the format + side games
      if (payload.courseName) next.course = { id: payload.courseId || null, ...(payload.cardFrom ? { cardFrom: payload.cardFrom } : {}), name: payload.courseName, where: payload.courseWhere || "", lat: payload.lat ?? null, lng: payload.lng ?? null, holes: payload.course, tees: payload.tees || null, teeName: payload.defaultTee || "" };
      else if (prof.course) next.course = prof.course; // keep the last real course, don't overwrite with the demo
      localStorage.setItem(profileKey(), JSON.stringify(next));
      // B3 — a signed-in golfer's defaults (format, handicap mode, recent partners) follow them across devices.
      if (getAccount()) pushPrefs({ formats: payload.formats, hcpMode: payload.handicapMode, recentPlayers: recentNext });
    } catch { /* */ }
  }
  async function submitPayload(payload: any) {
    setBusy(true);
    try {
      const r = await fetch("/api/round", { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, body: JSON.stringify(plan ? { ...payload, playId: plan.id } : payload) });
      const made: any = await r.json().catch(() => ({}));
      // A refused round (a course that cannot host it, or the test course for a non-tester) says why; nothing is opened.
      if (!r.ok || !made || !made.code) { setErr(String(made?.message || "Couldn't create the round. Try again.")); setBusy(false); return; }
      const { code, adminToken, sbx } = made;
      if (sbx) sbxStore(code, { pass: sbx, exp: made.sbxExp, ticket: made.sbt }); // P12R §3 / P12R3 — the test-course round's pass, kept under this account
      // B3 — invite-at-setup: if the host chose to invite, the round opens its invite sheet (QR + code + link)
      // first thing, so partners can join (via the tested QR/code journey) as part of starting the round.
      if (inviteOnStartRef.current && !payload.outing) { try { sessionStorage.setItem("gs:inviteOnOpen", code); } catch { /* */ } }
      inviteOnStartRef.current = false;
      saveProfileFromPayload(payload);
      // B3 — a real course the golfer actually started gets bumped as most-recently-played (one-tap re-pick).
      if (payload.courseName) recordCourse({ id: payload.courseId || null, name: payload.courseName, where: payload.courseWhere, lat: payload.lat, lng: payload.lng }, { played: true });
      localStorage.removeItem(`gs:ended:${code}`);
      if (adminToken) localStorage.setItem(`gs:admin:${code}`, adminToken);
      if (payload.outing) {
        localStorage.setItem(`gs:creator:${code}`, "1");
        localStorage.setItem(`gs:claimed:${code}`, "1"); // organizer view; can join a foursome later
      } else {
        localStorage.setItem(`gs:me:${code}`, "p1"); localStorage.setItem(`gs:claimed:${code}`, "1");
      }
      localStorage.setItem("gs:lastRound", code); localStorage.setItem("gs:lastRoundName", payload.name);
      location.hash = `#/r/${code}`;
    } catch { setErr("Couldn't create the round. Try again."); setBusy(false); }
  }

  // GAMES9 — a solo Quick round keeps the golfer's remembered INDIVIDUAL format; team / match formats and side
  // games need partners, so a solo round falls back to the classic tabs.
  function quickGames9(prof: any): any {
    const m = prof?.games9?.main;
    if (!m || !m.gameId || gameDef(m.gameId)?.family !== "individual") return {};
    const gp = payloadFromGames({ main: m, sides: [] });
    return gp.gameId ? { formats: gp.formats, gameId: gp.gameId, gameConfig: gp.gameConfig, sideGames: [] } : {};
  }
  // Build a solo casual Quick-round payload. Pass the course to play (GPS-detected, last-played, or
  // null for the demo Par 72); your OWN name and handicap (never a recent partner's) and remembered scoring fill in the rest.
  function quickPayload(c: any) {
    const prof = loadProfile();
    const fmts = prof.formats && Object.values(prof.formats).some(Boolean) ? prof.formats : { net: true, gross: true, stableford: false, chicago: false, skins: false };
    const dateStr = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return {
      name: `${c?.name || "Round"} · ${dateStr} · Casual`,
      formats: fmts, games: { wolf: false, nines: false, sixes: false, vegas: false, nassau: false, bbb: false, bestball: false },
      ...quickGames9(prof), // GAMES9 — a remembered individual format (Stableford, Quota...) carries into a solo Quick round
      outing: false, roundType: "casual", groupCount: 4, handicapMode: prof.hcpMode || "perHole",
      course: c?.holes && c.holes.length ? c.holes : DEFAULT_COURSE,
      lat: c?.lat ?? null, lng: c?.lng ?? null,
      courseId: c?.id || null, ...(c?.cardFrom ? { cardFrom: c.cardFrom } : {}), courseName: c?.name || "", courseWhere: c?.where || "", teeName: c?.teeName || "",
      tees: c?.tees && c.tees.length ? c.tees : null, defaultTee: c?.teeName || "",
      catalogHoles: null, catalogTees: null,
      players: [{ id: "p1", name: selfDisplay.trim() || "You", ...hcpFields(selfHcp) }],
    };
  }
  function startQuick(c: any) {
    setErr(""); partnerAccts.current = [];
    const payload = quickPayload(c);
    if (last.code) { pendingPayload.current = payload; setConfirmNew(true); return; }
    submitPayload(payload);
  }
  // Start on a specific tee at the GPS-detected course: the two-click path (slide to Quick → tap a tee).
  function startQuickTee(hit: any, tee: any) {
    startQuick({ id: hit.id, name: hit.name, where: hit.where, lat: hit.lat, lng: hit.lng, holes: tee?.holes?.length ? tee.holes : hit.holes, tees: hit.tees, teeName: tee?.name || hit.defaultTee || "" });
  }
  // Find the course the golfer is standing on. One-time browser location prompt, then nearest match.
  async function locateQuick() {
    setErr(""); setQHit(null); setQState("locating");
    try {
      const p = await getPos();
      const r = await fetch(`/api/courses/near?lat=${p.lat}&lng=${p.lng}`);
      const d = await r.json();
      if (d.found && d.course) { setQHit(d.course); setQDist(d.distance || 0); setQState("found"); }
      else setQState("none");
    } catch (e: any) { setQState(e && e.code === 1 ? "denied" : "error"); }
  }
  const [scanOpen, setScanOpen] = useState(false); // Workstream G — in-app QR scanner (opened from the Join panel)
  function join() {
    const c = joinCode.trim().toUpperCase();
    { const l = parseGs2Link(c, location.origin); if (l.ok && l.kind === "invite") { location.hash = l.hash; return; } } // P13-H
    if (c.length < 3) { setErr("Enter the round code."); return; }
    localStorage.removeItem(`gs:ended:${c.split("-")[0]}`); // explicit re-entry clears the ended block
    // D-entry — one front door. A bare outing code goes through the unified Join flow (which routes a
    // managed outing to the account-aware identify step, or redirects a plain round to its scorecard). A
    // group-specific link (CODE-1) is a direct scorecard link and opens straight away.
    location.hash = c.includes("-") ? `#/r/${c}` : `#/join/${c}`;
  }

  return (
    <div className="gs">
      {scanOpen && <QrScanner onClose={() => setScanOpen(false)} />}{/* Workstream G */}
      <div className="frame home gs2home">
        {/* GS2 top bar — forest-green brand band with safe-area handling; menu no longer floats over the tabs. */}
        <header className="gs-topbar">
          <button className="gs-topbar-btn" onClick={() => setMenuOpen(true)} aria-label="Menu"><Menu size={22} /></button>
          <div className="gs-brand" role="img" aria-label="GS2 — Green Side Strokes">
            <img className="gs2mark gs2mark-coastal" src="/gs2-logo-coastal.png" width="720" height="257" alt="" aria-hidden="true" decoding="async" /><img className="gs2mark gs2mark-apex" src="/gs2-logo-apex.png" width="720" height="257" alt="" aria-hidden="true" decoding="async" />{/* DESIGN9: palette-matched wordmarks; CSS shows the one for the appearance */}
          </div>
          <div className="gs-topbar-end"><GolfBell />
          <button className="gs-topbar-acct" onClick={() => { location.hash = "#/profile"; }} aria-label="Account">{signedIn ? (getAccount()!.name || "G").slice(0, 1).toUpperCase() : <User size={18} />}</button></div>
        </header>

        {menuOpen && (
          <NavDrawer open={menuOpen} onClose={() => setMenuOpen(false)} label="Menu">
              <div className="drawer-head"><span className="drawer-title">Menu</span><button className="xbtn" aria-label="Close" onClick={() => setMenuOpen(false)}><X size={20} /></button></div>
              {/* [INTEL-NAV] golfer menu: golf only; Course Management (facility dashboards) only for club members. */}
              <GolferNavItems signedIn={signedIn} roundsCount={myRounds.length} onClose={() => setMenuOpen(false)} onAdmin={() => { location.hash = "#/admin"; }} /* P12 §3: the full-screen Course Data Admin workspace */ />
              {/* [CLEAN8] version moved to Settings › About (shown once) */}
          </NavDrawer>
        )}

        {/* ROUND8 (#27) — Resume round: one prominent action, plus a chooser when several rounds are in progress. */}
        {top.hold && <i className="td-wait" aria-hidden="true" />}
        {!plan && <LateGolf rounds={top.lateRounds} plans={top.latePlans} events={top.lateEvents} onShow={top.reveal} />}
        <HomeResume items={top.resume} editCode={last.code} />
        <TodayGolf rows={top.today} />{/* P14-C: only on the day itself; everything else ahead is in Friends, Schedule */}

        {/* A link or QR for a round ended on this phone does not reopen it silently, and does not fail silently either. */}
        {endedLink && (
          <div className="migbanner endedlink" role="status" data-testid="ended-link">
            <div className="endedlink-h"><span className="migbanner-t">You ended round {endedLink.code} on this phone, so its link did not reopen it.</span><button className="xbtn" aria-label="Close" onClick={() => onEndedLinkDone?.()}><X size={20} /></button></div>
            <div className="migbanner-b"><button className="primary" onClick={() => { localStorage.removeItem(`gs:ended:${endedLink.code}`); onEndedLinkDone?.(); location.hash = `#/r/${endedLink.code}${endedLink.group ? "-" + endedLink.group : ""}`; }}>Open round {endedLink.code}</button></div>
          </div>
        )}

        <HeldScoresIndicator />{/* everyday rounds: changes waiting, refused, undeliverable, or held for another sign-in */}
        <CupOpsIndicator />{/* P0-CUP — unsaved Ryder Cup changes across every Cup, one tap to the match */}

        <div className="seg big">
          <button className={`seg-btn ${mode === "create" ? "on" : ""}`} onClick={() => { setMode("create"); setErr(""); }}>Start</button>
          <button className={`seg-btn ${mode === "quick" ? "on" : ""}`} onClick={() => { setMode("quick"); setErr(""); if (qState === "idle" || qState === "denied" || qState === "error") locateQuick(); }}>Quick</button>
          <button className={`seg-btn ${mode === "join" ? "on" : ""}`} onClick={() => { setMode("join"); setErr(""); }}>Join</button>
        </div>

        {mode === "create" ? (
          <div className="panel">
            {plan && <p className="pl-from" data-testid="plan-start"><span>Starting <b>{plan.title}</b>{msg === "no-card" && !loaded ? `. We couldn't load the scorecard for ${courseName || "the course"}. Search for it below, or start without it.` : ""}</span><button type="button" className="rm" aria-label="Not this planned round" onClick={() => setPlan(null)}><X size={15} /></button></p>}
            <div className="field">
              <span>Course</span>
              {!loaded ? (
                <>
                  <CoursePicker
                    variant="inline"
                    onLoaded={applyCatalogCourse}
                    onLoadError={keepCourseIdentity}
                    getPosition={getPos}
                    signedIn={signedIn}
                    msgAction={!scanning && !scanChoose ? (
                      <button className="cpi-scannow" onClick={() => setScanChoose(true)}>
                        <Camera size={14} /> Scan the course scorecard
                      </button>
                    ) : null}
                  >
                    {scanAsk}
                    {/* ROUND8 — reads a COURSE (not a past round: that is History > Add a past round). No "demo Par 72" for signed-in golfers. */}
                  </CoursePicker>
                </>
              ) : (
                <>
                  <div className="coursecard">
                    <div className="cc-info">
                      <textarea className="cc-nameinput" rows={1} aria-label="Course name" value={courseName} onChange={(e) => setCourseName(e.target.value.replace(/[\r\n]+/g, " "))} placeholder="Course name"
                        ref={(el) => { if (el) { el.style.height = "auto"; el.style.height = el.scrollHeight + "px"; } }} />{/* PREM — a long course name wraps; it was cut off in a one-line field */}
                      <div className="cc-meta">{course.length} holes{parTotal ? ` · Par ${parTotal}` : ""}{teeName && teeName !== "Tees" && (parTotal || courseId) ? ` · ${teeName}` : ""}{selTee?.total ? ` · ${selTee.total.toLocaleString()} yds` : ""}</div>
                      {(selTee?.rating != null || selTee?.slope != null) && !wrongRating && (
                        // B3 — surface the published COURSE RATING / SLOPE for the selected tee. These are the
                        // full-18 figures; for a front/back-9 round we say so rather than halving them (a 9-hole
                        // course rating is a separate published value we don't fabricate).
                        <div className="cc-meta cc-rs">
                          {selTee?.rating != null ? `CR ${selTee.rating}` : ""}{selTee?.rating != null && selTee?.slope != null ? " · " : ""}{selTee?.slope != null ? `Slope ${selTee.slope}` : ""}
                          {playNine !== "18" && course.length === 18 ? <em> · 18-hole rating (playing 9)</em> : null}
                        </div>
                      )}
                      {!scanned && courseSrc?.source === "golfcore" && (
                        <div className="cc-meta" style={{ fontSize: 11, opacity: 0.7, marginTop: 2 }}>
                          Scorecard from {courseSrc.url ? <a href={courseSrc.url} target="_blank" rel="noreferrer" style={{ color: "inherit" }}>GolfCore</a> : "GolfCore"}
                        </div>
                      )}
                    </div>
                    <button className="rm" onClick={clearCourse} aria-label="clear course"><X size={15} /></button>
                  </div>
                  {loc.lat == null && (
                    <div className="cc-where">
                      <label className="cc-where-l">Course location <span>— so the hole map loads automatically</span></label>
                      <input className="cc-where-in" value={courseWhere} onChange={(e) => setCourseWhere(e.target.value)} placeholder="City, State (e.g. Pewaukee, WI)" />
                    </div>
                  )}
                  {ninesRaw && ninesRaw.length >= 2 && <NineChips nines={ninesRaw} pick={ninePick} onToggle={toggleNine} />}
                  {scanned && scanRead && !scanning && <p className="hint left warn">Scanned. Tap a tee name to use it, and check the numbers against the card.</p>}
                  {scanned && rowsOpen && !ninesRaw && hcpMode !== "gross" && <p className="hint left warn" data-testid="si-rows">This card prints more than one handicap row. Check the stroke index for the {teeName} tees.</p>}
                  {siEstimated && <p className="hint left warn" data-testid="si-guess">{siGuess.length && siGuess.length < course.length ? `The stroke index of hole${siGuess.length > 1 ? "s" : ""} ${siGuess.join(", ")} was estimated for this round.` : "The stroke index was estimated for this round."}</p>}
                  {!siEstimated && hcpMode !== "gross" && Object.entries(formats).some(([k, on]) => on && k !== "gross") && course.some((h) => !h.si) && <p className="hint left warn" data-testid="si-unknown">{course.some((h) => h.si) ? `The stroke index of hole${course.filter((h) => !h.si).length > 1 ? "s" : ""} ${course.filter((h) => !h.si).map((h) => h.num).join(", ")} is not known: no extra handicap stroke there.` : "The stroke index is not known: no extra handicap strokes are given."}</p>}
                  {mapCard && <p className="hint left" data-testid="map-card">Par is from the map{course.some((h) => !h.par) ? ", where known" : ""}. Scan the scorecard to confirm the course and count the round in your handicap.</p>}
                  {(mapCard || (scanned && !scanRead)) && scanAsk}
                  {mapCard && course.length === 9 && !courseId?.startsWith("c_") && <button className="addp" data-testid="map-18" onClick={allEighteen}><Plus size={15} /> It has 18 holes</button>}
                  {course.length === 18 && !(ninesRaw && ninesRaw.length) && (
                    <div className="holesel">
                      <span className="holesel-l">Holes</span>
                      <div className="seg holeseg">
                        <button className={`seg-btn ${playNine === "18" ? "on" : ""}`} onClick={() => setPlayNine("18")}>Full 18</button>
                        <button className={`seg-btn ${playNine === "front" ? "on" : ""}`} onClick={() => setPlayNine("front")}>Front 9</button>
                        <button className={`seg-btn ${playNine === "back" ? "on" : ""}`} onClick={() => setPlayNine("back")}>Back 9</button>
                      </div>
                    </div>
                  )}
                  <button className="addp" onClick={() => setEditing(!editing)}>
                    <ChevronDown size={15} style={{ transform: editing ? "rotate(180deg)" : "none", transition: ".2s" }} /> {editing ? "Hide scorecard" : "Select Tee / Edit Scorecard"}
                  </button>
                  {editing && (
                    <div className="cardgrid">
                      {(() => {
                        const pr = courseIntegrityReport(course);
                        if (!pr.issues.length && !pr.totalNote) return null;
                        return (
                          <div className="si-check bad">
                            <div className="si-check-h"><AlertTriangle size={14} /> Par looks off — please verify</div>
                            {pr.issues.map((h, i) => (
                              <div key={i} className="si-check-line">{course.find((x) => x.num === h.num)?.par ? `Hole ${h.num}: ${h.reason} — fix it below if the card differs.` : `Hole ${h.num}: no par. Enter it below.`}</div>
                            ))}
                            {pr.totalNote && <div className="si-check-line">{pr.totalNote}</div>}
                          </div>
                        );
                      })()}
                      {scanned && scanRead && !ninesRaw && (() => {
                        const open = tees.map((t) => ({ name: t.name, at: t.holes.filter((h) => !(h.yards > 0)).map((h) => h.num), n: t.holes.length })).filter((t) => t.at.length);
                        return open.length > 0 && <div className="si-check bad" data-testid="cells-unread"><div className="si-check-h"><AlertTriangle size={14} /> Some yardages could not be read</div>{open.map((t) => <div key={t.name} className="si-check-line">{t.name}: {t.at.length === t.n ? "every hole" : `hole${t.at.length > 1 ? "s" : ""} ${t.at.join(", ")}`}.</div>)}</div>;
                      })()}
                      {(() => {
                        const off = printedTotalNotes({ holes: course, tees: selTee ? [selTee] : [] }), pn = (p: number, a: number, b: number) => course.slice(a, b).reduce((s, h) => s + (h.par || 0), 0) !== p, half = course.length === 18;
                        const par = printedPar && !ninesRaw && course.every((h) => h.par > 0) ? [half && printedPar.out && pn(printedPar.out, 0, 9) ? `the front nine's par adds up to ${course.slice(0, 9).reduce((s, h) => s + h.par, 0)}; the card says ${printedPar.out}` : "", half && printedPar.in && pn(printedPar.in, 9, 18) ? `the back nine's par adds up to ${course.slice(9).reduce((s, h) => s + h.par, 0)}; the card says ${printedPar.in}` : "", !half && pn(printedPar.tot, 0, course.length) ? `par adds up to ${parTotal}; the card says ${printedPar.tot}` : ""].filter(Boolean) : [];
                        const halves = off.some((x) => x.field !== "tot") ? off.filter((x) => x.field !== "tot") : off, lines = [...par, ...halves.map((x) => `${x.tee} ${x.field === "out" ? "front nine" : x.field === "in" ? "back nine" : "total"} adds up to ${x.holeSum.toLocaleString()} yards; the card says ${x.printed.toLocaleString()}`)];
                        return lines.length > 0 && <div className="si-check bad" data-testid="totals-off"><div className="si-check-h"><AlertTriangle size={14} /> A number may be misread</div>{lines.map((l) => <div key={l} className="si-check-line">{l[0].toUpperCase() + l.slice(1)}.</div>)}</div>;
                      })()}
                      {(() => {
                        const issues = siReport(course);
                        if (!issues.length) return siEstimated ? null : <div className="si-check ok"><Check size={14} /> Stroke index complete — every rank is there once.</div>;
                        return (
                          <div className="si-check bad">
                            <div className="si-check-h"><AlertTriangle size={14} /> Stroke index needs a fix</div>
                            {issues.map((is, i) => (
                              <div key={i} className="si-check-line">{is.label ? <b>{is.label}: </b> : null}{is.missing.length ? `missing ${is.missing.join(", ")}` : ""}{is.missing.length && is.dups.length ? " · " : ""}{is.dups.length ? `repeated ${is.dups.join(", ")}` : ""}</div>
                            ))}
                            <button className="si-clear" onClick={clearSI}>Clear S.I. &amp; re-enter</button>
                          </div>
                        );
                      })()}
                      {(() => {
                        const labeled = course.some((h) => (h as any).nine);
                        let segs: { label: string; from: number; to: number }[];
                        if (labeled) {
                          segs = []; let start = 0;
                          for (let i = 1; i <= course.length; i++) {
                            if (i === course.length || (course[i] as any).nine !== (course[start] as any).nine) { segs.push({ label: (course[start] as any).nine || "", from: start, to: i }); start = i; }
                          }
                        } else if (course.length > 9) { segs = []; for (let i = 0; i < course.length; i += 9) segs.push({ label: "", from: i, to: Math.min(i + 9, course.length) }); }
                        else segs = [{ label: "", from: 0, to: course.length }];
                        return segs.map((sg, seg) => {
                          const [from, to] = [sg.from, sg.to];
                          return (
                        <div className="cg-wrap" key={seg}>
                          {sg.label && <div className="cg-ninelabel">{sg.label}</div>}
                          <table className="cg">
                            <thead>
                              <tr>
                                <th className="cg-rl">Hole</th>
                                {course.slice(from, to).map((h) => (<th key={h.num}>{h.num}</th>))}
                              </tr>
                            </thead>
                            <tbody>
                              <tr>
                                <th className="cg-rl">Par</th>
                                {course.slice(from, to).map((h, k) => (
                                  <td key={h.num}><input inputMode="numeric" value={h.par || ""} onChange={(e) => editPar(from + k, e.target.value)} /></td>
                                ))}
                              </tr>
                              <tr>
                                <th className="cg-rl">S.I.</th>
                                {course.slice(from, to).map((h, k) => (
                                  <td key={h.num}><input inputMode="numeric" value={h.si || ""} className={siGuess.includes(h.num) ? "guess" : undefined} onChange={(e) => editSI(from + k, e.target.value)} /></td>
                                ))}
                              </tr>
                              {tees.map((t, ti) => (
                                <tr key={t.name + ti} className={teeName === t.name ? "cg-tee on" : "cg-tee"}>
                                  <th className="cg-rl tee" onClick={() => selectTee(t.name)} title="Use this tee for the round">
                                    <span className="dot" />{t.name}
                                  </th>
                                  {Array.from({ length: to - from }).map((_, k) => (
                                    <td key={k}><input className="dim" inputMode="numeric" value={t.holes[from + k]?.yards || ""} onChange={(e) => editYards(ti, from + k, e.target.value)} /></td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                          );
                        });
                      })()}
                      <p className="hint left">Tap any number to fix it. Par and S.I. apply to every tee.</p>
                    </div>
                  )}
                </>
              )}
              <input ref={fileIn} type="file" accept="image/*" onChange={onScan} style={{ display: "none" }} />
            </div>

            {outing && catOpts.length > 0 && (
              <div className="field" data-testid="round-cat-row">
                <span>Scorecard for</span>
                <div className="cp-seg" role="group" aria-label="Scorecard category">
                  {catOpts.map((o) => <button type="button" key={o.value || "base"} className={catOf(roundCat) === o.value ? "on" : ""} aria-pressed={catOf(roundCat) === o.value} onClick={() => setRoundCat(o.value)}>{o.label}</button>)}
                </div>
                <p className="hint left">The {teeName} tees print more than one row. The whole outing is scored on the one you choose.</p>
              </div>
            )}
            {!outing && (
            <div className="field">
              <span>Playing partners</span>
              {/* The signed-in golfer is in the round IMPLICITLY — no self card, chip, row, label or name
                  confirmation on this screen (their handicap adjusts under Advanced). A guest has no account
                  identity, so they still type their own name here. */}
              {!signedIn && (
                <div className="self-chip guest">
                  <span className="ag-av">{(selfNameGuest.trim() || "Y").slice(0, 1).toUpperCase()}</span>
                  <input className="sc-inp" value={selfNameGuest} onChange={(e) => setSelfNameGuest(e.target.value.slice(0, 40))} placeholder="Your name" aria-label="your name" />
                </div>
              )}
              {catOpts.length > 0 && (
                <label className="selp selp-cat" data-testid="self-cat-row">
                  <span className="selp-nm">Your scorecard<em>{teeName} tees print more than one row</em></span>
                  <select className="catsel" data-testid="self-cat" aria-label="Your scorecard category" value={catOf(selfCat)} onChange={(e) => setSelfCat(e.target.value)}>{catOpts.map((o) => <option key={o.value || "base"} value={o.value}>{o.label}</option>)}</select>
                </label>
              )}
              {players.map((p, i) => (
                <div className="selp" key={i}>
                  <span className="ag-av sm">{(p.name || "?").slice(0, 1).toUpperCase()}</span>
                  <span className="selp-nm">{p.name}{!p.hcp && <em className="hcp-none">No handicap</em>}</span>
                  {catOpts.length > 0 && <select className="catsel" data-testid={`p-cat-${i}`} aria-label={`${p.name} scorecard category`} value={catOf(p.cat)} onChange={(e) => setPlayers(players.map((x, k) => (k === i ? { ...x, cat: e.target.value } : x)))}>{catOpts.map((o) => <option key={o.value || "base"} value={o.value}>{o.label}</option>)}</select>}
                  <div className="hcpbox"><input className="phcp" inputMode="numeric" value={p.hcp} onChange={(e) => setP(i, "hcp", e.target.value.replace(/[^0-9]/g, "").slice(0, 2))} placeholder="Set" aria-label={`${p.name} handicap`} /><em>hcp</em></div>
                  <button className="rm" onClick={() => rmP(i)} aria-label={`remove ${p.name}`}><X size={15} /></button>
                </div>
              ))}
              {maxAdd > 0 && (
                <button className="addgolfers" onClick={() => setPickerOpen(true)}><Search size={16} strokeWidth={2.2} /> Add golfers</button>
              )}
              <button className="invitebtn" onClick={() => { inviteOnStartRef.current = true; onCreatePress(); }}>
                <QrCode size={15} /> Start &amp; invite others by QR / code
              </button>
            </div>
            )}
            {!outing && (
              <AddGolfers open={pickerOpen} onClose={() => setPickerOpen(false)} onConfirm={onPickGolfers}
                friends={friends} recent={recent} existingKeys={existingKeys} maxAdd={maxAdd} signedIn={signedIn} />
            )}

            {/* GAMES9 — Format (Net / Gross one tap, every other format through the searchable picker) and Side games
                replace the Scoring chips, the Advanced format chips and the seven-chip Games list. */}
            <GamesField
              value={gsel || { main: { gameId: formats.gross && !formats.net ? "stroke-gross" : "stroke-net", gameConfig: {} }, sides: [] }}
              onChange={(v) => { setGsel(v); setFormats((f) => ({ ...f, net: v.main.gameId !== "stroke-gross", gross: v.main.gameId === "stroke-gross" })); }}
              players={buildRoster().filter((p) => p.name.trim()).map((p, i) => ({ id: `p${i + 1}`, name: p.name.trim() }))}
              sides={!outing} allowed={outing ? ["stroke-net", "stroke-gross"] : undefined} />
            <div className="field">
              <button className={`disclose ${advOpen ? "open" : ""}`} onClick={() => setAdvOpen((o) => !o)} aria-expanded={advOpen}>
                <span>Your handicap</span><span className="dl-r">{selfHcp ? selfHcp : "Not set"}<ChevronDown size={16} /></span>
              </button>
              {advOpen && (
                <div className="discl-body">
                  {/* §1 — the golfer's own round handicap lives here, out of the main setup. Optional:
                      left blank it is stored as not set (no fabricated number). */}
                  <div className="adv-self-hcp">
                    <label>For this round</label>
                    <div className="hcpbox"><input className="phcp" inputMode="numeric" value={selfHcp} onChange={(e) => setSelfHcp(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))} placeholder="Set" aria-label="your handicap" /><em>hcp</em></div>
                  </div>
                </div>
              )}
            </div>

            <div className="field">
              <span>Handicaps</span>
              <div className="seg sub">
                {HCP_DEFS.map((h) => (
                  <button key={h.id} className={`seg-btn ${hcpMode === h.id ? "on" : ""}`} onClick={() => setHcpMode(h.id)}>{h.label}</button>
                ))}
              </div>
            </div>

            {err && <p className="err">{err}</p>}
            <button className="primary" disabled={busy} onClick={onCreatePress}>{busy ? "Creating…" : "Create round"}</button>
          </div>
        ) : mode === "quick" ? (
          <div className="panel">
            {qState === "locating" && (
              <div className="qloading"><div className="spin" /><p className="hint" style={{ textAlign: "center" }}>Finding the course you're on…</p></div>
            )}

            {qState === "found" && qHit && (
              <>
                <div className="qfound">
                  <MapPin size={16} />
                  <div className="qf-txt"><b>You're at {qHit.name}</b><em>{qHit.where || (qDist ? `about ${Math.max(0.1, Math.round(qDist / 160.9) / 10)} mi away` : "")}</em></div>
                </div>
                <div className="field">
                  <span>Which tees?</span>
                  <div className="tees">
                    {(qHit.tees && qHit.tees.length ? qHit.tees : [null]).map((t: any, i: number) => (
                      <button key={i} className="teebtn" disabled={busy} onClick={() => startQuickTee(qHit, t)}>
                        <span className="tb-name">{t ? t.name : "Start round"}</span>
                        {t && t.total ? <span className="tb-yds">{t.total.toLocaleString()} yds</span> : <span className="tb-yds">{busy ? "Starting…" : "tap to start"}</span>}
                        <ChevronRight size={18} />
                      </button>
                    ))}
                  </div>
                </div>
                <button className="linkbtn" onClick={() => setMode("create")}>Not this course? Set it up manually →</button>
              </>
            )}

            {(qState === "none" || qState === "denied" || qState === "error") && (
              <div className="qfallback">
                <p className="hint left">
                  {qState === "denied" ? "Location is off. Turn it on to find your course, or start one of these:"
                    : qState === "none" ? "No saved course near you. Start one of these, or search:"
                    : "Couldn't check your location. Try again, or start one of these:"}
                </p>
                <div className="tees">
                  {(() => { const c = loadProfile().course; return c?.name ? (
                    <button className="teebtn" disabled={busy} onClick={() => startQuick(c)}><span className="tb-name">{c.name}</span><span className="tb-yds">last played</span><ChevronRight size={18} /></button>
                  ) : null; })()}
                  <button className="teebtn" disabled={busy} onClick={() => startQuick(null)}><span className="tb-name">Blank round</span><span className="tb-yds">Par 72</span><ChevronRight size={18} /></button>
                </div>
                <div className="qactions">
                  <button className="addp" onClick={locateQuick}><RotateCcw size={15} /> Try location again</button>
                  <button className="addp" onClick={() => setMode("create")}><Search size={15} /> Search a course</button>
                </div>
              </div>
            )}

            {err && <p className="err">{err}</p>}
          </div>
        ) : (
          <div className="panel">
            <label className="field">
              <span>Round or invitation code</span>
              <input className="code-in" value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9 -]/g, ""))} placeholder="ABCD or ABCD-1" maxLength={14} />
            </label>
            {err && <p className="err">{err}</p>}
            <button className="primary" onClick={join}>Join round</button>
            <button className="ghostbtn hm-scan" onClick={() => setScanOpen(true)} data-testid="home-scan"><QrCode size={17} aria-hidden="true" /> Scan a QR code</button>
          </div>
        )}

        {confirmNew && (
          /* MODAL9 — closing = Cancel: the old round is kept and no new round is created */
          <Dialog title="Start a new round?" onClose={() => { pendingPayload.current = null; setConfirmNew(false); }}>
            <p>You've still got <strong>{(last.name || last.code).split(" · ")[0]}</strong> going. End it and start a new round, or go back to it? {/* ROUND8 */}</p>
            <button className="primary" onClick={deleteOldAndCreate}>End it &amp; start new</button>
            <button className="ghostbtn" onClick={() => { pendingPayload.current = null; setConfirmNew(false); location.hash = `#/r/${last.code}`; }}>Go back to that round</button>
            <button className="ghostbtn" onClick={() => { pendingPayload.current = null; setConfirmNew(false); }}>Cancel</button>
          </Dialog>
        )}


        {roundsOpen && (
          /* MODAL9 — one sheet, one X; the in-sheet round view has a Back arrow to the list */
          <Sheet title={viewRound ? (viewRound.name || viewRound.code) : "My rounds"} backdropClassName="roundswrap" className="roundscard"
            headLeading={viewRound ? <button className="backbtn" aria-label="Back to my rounds" onClick={() => setViewRound(null)}><ChevronLeft size={18} /></button> : undefined}
            onClose={() => { setRoundsOpen(false); setViewRound(null); setDelCode(""); }}>
              {!viewRound ? (
                <>
                  <p className="hint left">Saved on this device — no account. Clearing your browser data removes them.</p>
                  <div className="rounds-list">
                    {myRounds.length === 0 && <p className="hint left">No rounds yet.</p>}
                    {myRounds.map((r) => {
                      const res = roundResult(r);
                      const thru = res ? Math.max(0, ...res.st.map((s: any) => s.thru)) : 0;
                      return (
                        <div className="roundrow" key={r.code}>
                          {delCode === r.code ? (
                            <div className="roundrow-del">
                              <span>Delete {r.name || r.code}?</span>
                              <button className="delbtn" onClick={() => deleteMyRound(r.code)}>Delete</button>
                              <button className="ghostbtn sm" onClick={() => setDelCode("")}>Cancel</button>
                            </div>
                          ) : (
                            <>
                              <button className="roundrow-main" onClick={() => setViewRound(r)}>
                                <div className="rr-top"><b>{r.name || r.code}</b>{r.endedAt ? <span className="rr-final">Final</span> : null}<span className="rr-date">{new Date(r.savedAt).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}</span></div>
                                <div className="rr-sub">{r.courseName || "Course"}{res ? ` · Won: ${res.winner}` : ""}{thru ? ` · thru ${thru}` : ""}</div>
                              </button>
                              <button className="rr-trash" onClick={() => setDelCode(r.code)} aria-label="delete"><Trash2 size={16} /></button>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <button className="ghostbtn" onClick={() => setRoundsOpen(false)}>Done</button>
                </>
              ) : (() => {
                const snap = viewRound;
                return (
                  <>
                    <p className="hint left">{snap.courseName || "Course"} · {new Date(snap.savedAt).toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" })}</p>

                    {/* One authoritative read-only history card (shared with History) — no duplicate grid here. */}
                    <RoundSnapshot snap={snap} />

                    <button className="ghostbtn" onClick={() => { localStorage.removeItem(`gs:ended:${snap.code}`); location.hash = `#/r/${snap.code}`; }}>Open round</button>
                  </>
                );
              })()}
          </Sheet>
        )}

      </div>
    </div>
  );
}
