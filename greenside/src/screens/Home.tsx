import { useState, useEffect, useRef } from "react";
import { Plus, X, Search, Camera, MapPin, ChevronDown, Bookmark, RotateCcw, Trash2, ChevronLeft, ChevronRight, Menu, BarChart3, Flag, Building2, Settings, ListChecks, User, Trophy, Lock, Check, AlertTriangle, Shield } from "lucide-react";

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
import { getAccount, syncDown, deleteRound, pushPrefs, golfName } from "../lib/account";
import AddGolfers, { acctKey, nameKey, type PickedGolfer } from "../components/AddGolfers";
import { computeStandings, fmtToPar, roundDiffs, estimateHandicap, courseIntegrityReport } from "../lib/golf";
import { FullLogo } from "../components/Logo";
import { DEFAULT_COURSE, type Hole, FORMAT_DEFS, HCP_DEFS, GAME_DEFS, GAME_HELP, composeNines, ninesFromHoles } from "../lib/golf";
import { recordCourse, toggleFavorite, isFavorite, favorites as favCourses, recentsNonFav, guestCourseCandidates, confirmGuestCourseMigration, dismissGuestCourseMigration } from "../lib/courses";
import { Star, QrCode, Briefcase, Users, Play } from "lucide-react";

const VERSION = "v168";



interface CourseHit { id: string; name: string; where: string; lat: number | null; lng: number | null; saved?: boolean; }

async function fileToJpeg(file: File, max = 2200, q = 0.85): Promise<Blob> {
  // Decode to something drawable. createImageBitmap is fastest but throws on some iPhone HEIC photos,
  // so fall back to an <img> element (Safari can render HEIC that way).
  let src: CanvasImageSource; let iw: number; let ih: number;
  try {
    const bmp = await createImageBitmap(file);
    src = bmp; iw = bmp.width; ih = bmp.height;
  } catch {
    const el = await new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image(); const url = URL.createObjectURL(file);
      im.onload = () => { URL.revokeObjectURL(url); res(im); };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error("decode")); };
      im.src = url;
    });
    src = el; iw = el.naturalWidth; ih = el.naturalHeight;
  }
  if (!iw || !ih) throw new Error("empty");
  const scale = Math.min(1, max / Math.max(iw, ih));
  const w = Math.round(iw * scale), h = Math.round(ih * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  canvas.getContext("2d")!.drawImage(src, 0, 0, w, h);
  return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", q));
}

export default function Home() {
  const signedIn = !!getAccount(); // account features (stats, leagues, rounds, cup, organizer tabs) require this
  const [mode, setMode] = useState<"create" | "quick" | "join">("create");
  // GS2 Home: a launcher of elevated cards (the approved standard) is the landing; "New Round" / "Join Round"
  // open the existing round-setup flow. A pasted/linked join code jumps straight to setup.
  const [view, setView] = useState<"launch" | "setup">(() => (location.hash.match(/#\/r\//) ? "setup" : "launch"));
  const [menuOpen, setMenuOpen] = useState(false);
  const [roundName, setRoundName] = useState("Saturday Round");
  const [nameTouched, setNameTouched] = useState(false);
  // `players` now holds ONLY the ADDED partners — the signed-in golfer is included implicitly from their
  // account identity at round creation, so they never type their own name (and a solo round needs no entry).
  const [players, setPlayers] = useState<{ name: string; hcp: string; group: string; acctId?: string }[]>([]);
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
  const [joinCode, setJoinCode] = useState((location.hash.match(/#\/r\/([A-Za-z0-9-]+)/) || [])[1] || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [last] = useState(() => ({ code: localStorage.getItem("gs:lastRound") || "", name: localStorage.getItem("gs:lastRoundName") || "" }));
  const [confirmNew, setConfirmNew] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [roundsOpen, setRoundsOpen] = useState(false);
  const [myRounds, setMyRounds] = useState<any[]>([]);
  const [viewRound, setViewRound] = useState<any | null>(null);
  const [delCode, setDelCode] = useState<string>("");
  const loadMyRounds = () => { try { setMyRounds(JSON.parse(localStorage.getItem("gs:rounds") || "[]")); } catch { setMyRounds([]); } };
  useEffect(() => { loadMyRounds(); }, []);

  // --- Device profile ("remember me") + GPS course awareness (Quick round + Start suggestions) ---
  const pendingPayload = useRef<any>(null); // a built Quick payload waiting on the "replace old round?" prompt
  const inviteOnStartRef = useRef(false);   // B3 — set when the host starts via "Start & invite" (opens the invite sheet on the round)
  const [recent, setRecent] = useState<{ name: string; hcp: any }[]>([]);
  type QState = "idle" | "locating" | "found" | "none" | "denied" | "error";
  const [qState, setQState] = useState<QState>("idle");
  const [qHit, setQHit] = useState<any>(null); // nearest course the GPS fix resolved to (Quick)
  const [qDist, setQDist] = useState(0);
  const [nearby, setNearby] = useState<CourseHit[]>([]); // closest courses for the Start tab
  const [nearState, setNearState] = useState<"idle" | "locating" | "ok" | "off">("idle");
  const [searchOpen, setSearchOpen] = useState(false); // only surface nearby courses after tapping search
  const [favTick, setFavTick] = useState(0); // bumps when a course is starred/unstarred so the picker re-renders
  const toggleFav = (c: { id?: string | null; name?: string; where?: string; lat?: number | null; lng?: number | null }) => { toggleFavorite(c); setFavTick((n) => n + 1); };
  const [autoHcp, setAutoHcp] = useState<number | null>(null); // estimated handicap from round history
  const posRef = useRef<{ lat: number; lng: number; ts: number } | null>(null);
  // B3 (1A) — the device profile (recent partners, default formats, last course) is scoped PER ACCOUNT when
  // signed in, so one golfer's recent players / preferences never leak to another account on a shared device.
  // Guests use the shared key; a returning golfer's synced prefs land in their scoped profile via syncDown.
  const profileKey = (): string => { try { const a = JSON.parse(localStorage.getItem("gs:account") || "null"); return a && a.id ? `gs:profile:${a.id}` : "gs:profile"; } catch { return "gs:profile"; } };
  const loadProfile = (): any => { try { return JSON.parse(localStorage.getItem(profileKey()) || "{}"); } catch { return {}; } };
  const miTxt = (m: number) => Math.max(0.1, Math.round(m / 160.9) / 10);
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
  async function findNearby() {
    if (nearState === "locating") return;
    setNearState("locating");
    try {
      const p = await getPos();
      const r = await fetch(`/api/courses/nearby?lat=${p.lat}&lng=${p.lng}`);
      const d = await r.json();
      setNearby(d.courses || []); setNearState("ok");
    } catch { setNearby([]); setNearState("off"); }
  }
  useEffect(() => {
    const prof = loadProfile();
    let auto: number | null = null;
    try { const raw = JSON.parse(localStorage.getItem("gs:rounds") || "[]"); const h = estimateHandicap(roundDiffs(raw)); if (h) auto = Math.max(0, Math.round(h.index)); } catch { /* */ }
    setAutoHcp(auto);
    if (Array.isArray(prof.recent)) setRecent(prof.recent);
    // §2 — the signed-in golfer is automatically included as player 1 from their ACCOUNT (name + saved
    // handicap), so they never type their own name. A guest falls back to their last-used name. Their saved
    // handicap is the history estimate or the entered index (hcpSeed). Non-playing scorekeeper stays a choice.
    let seedTop: any = null; try { seedTop = JSON.parse(localStorage.getItem("gs:hcpSeed") || "null"); } catch { /* */ }
    // Self handicap default from history estimate → entered seed → last remembered — but NEVER fabricated:
    // a golfer with no handicap starts blank, and a blank handicap plays as scratch rather than a made-up 12.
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
    if (getAccount()) syncDown().then((d) => { if (d) { loadMyRounds(); setFriends(Array.isArray(d.friends) ? d.friends : []); } }); // pull cloud rounds + friends if signed in
  }, []);
  const [friends, setFriends] = useState<{ id: string; name: string; hcp?: any }[]>([]); // B3 — account friends for one-tap adds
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
  const [adminKey, setAdminKey] = useState("");
  const [adminAuthed, setAdminAuthed] = useState(false);
  const [adminCourses, setAdminCourses] = useState<{ id: string; name: string; where: string; plays: number }[]>([]);
  const [adminMsg, setAdminMsg] = useState("");
  const [osmJob, setOsmJob] = useState<any>(null);
  const [osmDry, setOsmDry] = useState(true);
  const [engineBuild, setEngineBuild] = useState("");
  const osmRun = useRef(false);
  const [coverage, setCoverage] = useState<any[] | null>(null);
  const [covRunning, setCovRunning] = useState(false);
  const [covTotal, setCovTotal] = useState(0);
  const [editId, setEditId] = useState("");
  const [editName, setEditName] = useState("");
  const [editWhere, setEditWhere] = useState("");

  // course
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CourseHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [msg, setMsg] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [course, setCourse] = useState<Hole[]>(DEFAULT_COURSE);
  const [tees, setTees] = useState<{ name: string; total: number; holes: Hole[]; rating?: number | null; slope?: number | null }[]>([]);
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
  const chooseScan = (mode: "9" | "18" | "27") => {
    scanModeRef.current = mode; nines3Ref.current = mode === "27"; setNines3(mode === "27"); setScanChoose(false);
    setTimeout(() => fileIn.current?.click(), 0);
  };
  const [ninesRaw, setNinesRaw] = useState<{ name: string; par: number[]; si: number[]; tees: { name: string; yards: number[] }[] }[] | null>(null);
  const [ninePick, setNinePick] = useState<number[]>([]);
  const composeFromPick = (raw: typeof ninesRaw, pick: number[]) => {
    if (!raw || !pick.length) return;
    const structNines = pick.map((i) => ({ name: raw[i].name, holes: raw[i].par.map((p, k) => ({ num: k + 1, par: Number(p) || 4, yards: 0, si: Number(raw[i].si[k]) || 0 })) }));
    const composed = composeNines(structNines);
    const lists = pick.map((i) => raw[i].tees.map((t) => t.name));
    let names = lists[0] || [];
    for (const a of lists.slice(1)) names = names.filter((nm) => a.includes(nm));
    if (!names.length) names = lists[0] || ["Tees"];
    const composedTees = names.map((tn) => {
      const holes = composed.map((h, k) => {
        const ni = Math.floor(k / 9), hi = k % 9;
        const tee = raw[pick[ni]].tees.find((t) => t.name === tn);
        return { ...h, yards: tee ? (Number(tee.yards[hi]) || 0) : 0 };
      });
      return { name: tn, total: holes.reduce((s, h) => s + h.yards, 0), holes };
    });
    setTees(composedTees.length ? composedTees : [{ name: "Tees", total: 0, holes: composed }]);
    setTeeName(composedTees[0]?.name || "Tees");
  };
  const pickNines = (next: number[]) => { setNinePick(next); composeFromPick(ninesRaw, next); };
  const toggleNine = (i: number) => {
    const has = ninePick.includes(i);
    const next = has ? ninePick.filter((x) => x !== i) : [...ninePick, i];
    if (next.length) pickNines(next);
  };
  const [loc, setLoc] = useState<{ lat: number | null; lng: number | null }>({ lat: null, lng: null });
  const [siEstimated, setSiEstimated] = useState(false);
  const [editing, setEditing] = useState(false);
  const debounce = useRef<ReturnType<typeof setTimeout>>();
  const fileIn = useRef<HTMLInputElement>(null);

  useEffect(() => {
    clearTimeout(debounce.current);
    const q = query.trim();
    if (q.length < 2 || loaded) { setResults([]); setMsg(""); return; }
    debounce.current = setTimeout(async () => {
      setSearching(true); setMsg("");
      try {
        const r = await fetch(`/api/courses/search?q=${encodeURIComponent(q)}`);
        const data = await r.json();
        if (data.unconfigured && !data.courses?.length) setMsg("Not finding it? Scan the scorecard instead.");
        else if (!data.courses?.length) setMsg("No match yet — scan the scorecard to add it.");
        setResults(data.courses || []);
      } catch { setMsg("Search unavailable. Scan the scorecard or use the demo course."); }
      setSearching(false);
    }, 350);
  }, [query, loaded]);

  async function pickCourse(hit: CourseHit) {
    setSearching(true); setMsg(""); setResults([]); setQuery("");
    try { recordCourse(hit); } catch { /* remembering a course must never block loading it */ }   // B3 — one-tap re-selection
    try {
      let r = await fetch(`/api/courses/${hit.id}`);
      if (!r.ok && (r.status === 429 || r.status >= 500)) { await new Promise((res) => setTimeout(res, 700)); r = await fetch(`/api/courses/${hit.id}`); }
      if (!r.ok) {
        let status = r.status; try { const e = await r.json(); if (e && e.status) status = e.status; } catch { /* */ }
        if (status === 429) setMsg(`"${hit.name}" couldn't load — the course database is at its daily limit. Scan the scorecard and it'll save permanently for everyone.`);
        else if (status === 404) setMsg(`No scorecard on file for "${hit.name}" yet. Scan it once and it saves for everyone.`);
        else setMsg("Couldn't load that course. Try again in a moment, or scan it.");
        // Keep the course identity + location even without a scorecard, so a scan (or starting anyway)
        // still gets a satellite hole map instead of a dead end.
        setCourseName(hit.name); setCourseWhere(hit.where || "");
        if (hit.lat != null && hit.lng != null) setLoc({ lat: hit.lat, lng: hit.lng });
        setSearching(false); return;
      }
      const data = await r.json();
      const rawHoles: any[] = (data.holes || []).map((h: any) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si, nine: h.nine }));
      if (!rawHoles.length) { setMsg("That course had no scorecard data. Try another or scan it."); setSearching(false); return; }
      // A saved 27-hole / three-nines course: rebuild the nine picker instead of a flat load.
      const labels = new Set(rawHoles.map((h) => h.nine).filter(Boolean));
      if (labels.size >= 2) {
        const grouped = ninesFromHoles(rawHoles as any);
        const teesIn = (data.tees || []).map((t: any) => ({ name: t.name, holes: (t.holes || []).map((h: any) => ({ ...h })) }));
        const raw = grouped.map((g) => ({
          name: g.name,
          par: g.holes.map((h) => h.par),
          si: g.holes.map((h) => (h as any).si),
          tees: teesIn.map((t: any) => ({ name: t.name, yards: t.holes.filter((h: any) => h.nine === g.name).map((h: any) => h.yards) })).filter((t: any) => t.yards.length === g.holes.length),
        }));
        const pick = raw.length >= 2 ? [0, 1] : raw.map((_, i) => i);
        setNinesRaw(raw); setNinePick(pick); composeFromPick(raw, pick);
        setCourseName(data.name || hit.name); setCourseWhere(data.where || hit.where || "");
        setLoc({ lat: data.lat ?? hit.lat, lng: data.lng ?? hit.lng });
        setSiEstimated(false); setScanned(false); setLoaded(true); setEditing(false);
        setCourseSrc(data.source ? { source: data.source, url: data.sourceUrl || null } : null);
        if (!nameTouched) setRoundName(data.name || hit.name);
        setSearching(false);
        return;
      }
      const holes: Hole[] = rawHoles.map((h) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si }));
      const tlist = (data.tees || []).map((t: any) => ({ name: t.name, total: t.total, rating: t.rating ?? null, slope: t.slope ?? null, holes: (t.holes || []).map((h: any) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si })) }));
      const tfinal = tlist.length ? tlist : [{ name: "Tees", total: holes.reduce((s: number, h: Hole) => s + (h.yards || 0), 0), holes }];
      setTees(tfinal); setTeeName(data.defaultTee || tfinal[0]?.name || "");
      setCourse(holes); setCourseName(data.name || hit.name); setCourseWhere(data.where || hit.where || "");
      setCourseSrc(data.source ? { source: data.source, url: data.sourceUrl || null } : null);
      setLoc({ lat: data.lat ?? hit.lat, lng: data.lng ?? hit.lng });
      setSiEstimated(!!data.siEstimated); setScanned(false); setLoaded(true);
      if (!nameTouched) setRoundName(data.name || hit.name);
    } catch { setMsg("Couldn't load that course. Try another or scan it."); }
    setSearching(false);
  }

  async function onScan(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    setScanning(true); setMsg("");
    // Whatever goes wrong (bad photo, slow read, timeout), drop into the editable blank card so the
    // round can still happen — the person just types the holes in.
    const toManual = (why: string) => {
      setMsg(why);
      const blank = DEFAULT_COURSE.map((h) => ({ ...h, yards: 0, si: 0 }));
      setTees([{ name: "Tees", total: 0, holes: blank }]); setTeeName("Tees");
      setCourse(blank); setCourseName(""); setCourseWhere("");
      setLoc({ lat: null, lng: null }); setSiEstimated(false); setScanned(true); setLoaded(true); setEditing(true);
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
          const raw = data.nines.map((n: any) => ({ name: String(n.name || "Nine"), par: n.par || [], si: n.si || [], tees: (n.tees || []).map((t: any) => ({ name: t.name, yards: t.yards || [] })) }));
          const pick = raw.length >= 2 ? [0, 1] : raw.map((_: any, i: number) => i);
          setNinesRaw(raw); setNinePick(pick); composeFromPick(raw, pick);
          setCourseName(data.name || ""); setCourseWhere("");
          setLoc({ lat: null, lng: null }); setSiEstimated(false); setScanned(true); setLoaded(true); setEditing(false);
          if (!nameTouched && data.name) setRoundName(data.name);
        } else {
        const holes: Hole[] = (data.holes || []).map((h: any) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si }));
        const tlist = (data.tees || []).map((t: any) => ({ name: t.name, total: t.total, rating: t.rating ?? null, slope: t.slope ?? null, holes: (t.holes || []).map((h: any) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si })) }));
        const base = holes.length ? holes : DEFAULT_COURSE;
        const tfinal = tlist.length ? tlist : [{ name: "Tees", total: base.reduce((s: number, h: Hole) => s + (h.yards || 0), 0), holes: base }];
        setTees(tfinal); setTeeName(data.defaultTee || tfinal[0]?.name || "");
        setCourse(base); setCourseName(data.name || ""); setCourseWhere("");
        setLoc({ lat: null, lng: null }); setSiEstimated(!!data.siEstimated); setScanned(true); setLoaded(true); setEditing(true);
        if (!nameTouched && data.name) setRoundName(data.name);
        }
      }
    } catch (err: any) {
      toManual(err?.name === "AbortError" ? "That scan took too long — enter the holes by hand below, or try again." : "Couldn't read that photo — enter the holes by hand below, or try a clearer, flatter shot.");
    }
    setScanning(false);
    if (fileIn.current) fileIn.current.value = "";
  }

  function clearCourse() {
    setLoaded(false); setScanned(false); setCourse(DEFAULT_COURSE); setCourseName(""); setCourseWhere(""); setCourseSrc(null);
    setTees([]); setTeeName(""); setNinesRaw(null); setNinePick([]);
    setLoc({ lat: null, lng: null }); setSiEstimated(false); setEditing(false); setMsg("");
  }
  // The selected tee always feeds the round's course (par/SI are shared across tees).
  useEffect(() => {
    if (!tees.length) return;
    const t = tees.find((x) => x.name === teeName) || tees[0];
    if (t) setCourse(t.holes.map((h) => ({ ...h })));
  }, [tees, teeName]);

  const selectTee = (name: string) => setTeeName(name);

  // Par and S.I. are shared by every tee; yards belong to one tee.
  const editPar = (i: number, v: string) => {
    const n = Math.max(0, Math.min(7, parseInt(v) || 0));
    setTees((ts) => ts.map((t) => ({ ...t, holes: t.holes.map((h, k) => (k === i ? { ...h, par: n } : h)) })));
  };
  const editSI = (i: number, v: string) => {
    const n = Math.max(0, Math.min(18, parseInt(v) || 0));
    setTees((ts) => ts.map((t) => ({ ...t, holes: t.holes.map((h, k) => (k === i ? { ...h, si: n } : h)) })));
  };
  const clearSI = () => setTees((ts) => ts.map((t) => ({ ...t, holes: t.holes.map((h) => ({ ...h, si: 0 })) })));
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
      const add = picks.slice(0, room).map((p) => ({ name: p.name, hcp: p.hcp ?? "", group: "A", acctId: p.acctId }));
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
  const adminLogin = async () => {
    setAdminMsg("");
    try {
      const r = await fetch("/api/admin/check", { method: "POST", headers: { "x-admin-key": adminKey } });
      const d: any = await r.json();
      if (d.ok) { setAdminAuthed(true); loadAdminCourses(); loadStats(); loadImport(); }
      else setAdminMsg(d.configured === false ? "Admin isn't set up yet — add the ADMIN_KEY secret in Cloudflare." : "Wrong password.");
    } catch { setAdminMsg("Couldn't reach the server."); }
  };
  const [stats, setStats] = useState<any>(null);
  const [statsReset, setStatsReset] = useState(false);
  const loadStats = async () => {
    try { const r = await fetch("/api/admin/stats", { headers: { "x-admin-key": adminKey } }); setStats(await r.json()); } catch { /* */ }
  };
  const resetStats = async () => {
    setStatsReset(false);
    try { await fetch("/api/admin/stats/reset", { method: "POST", headers: { "x-admin-key": adminKey } }); loadStats(); } catch { /* */ }
  };
  const loadAdminCourses = async () => {
    try {
      const r = await fetch("/api/admin/courses", { headers: { "x-admin-key": adminKey } });
      const d: any = await r.json();
      setAdminCourses(d.courses || []);
    } catch { setAdminMsg("Couldn't load courses."); }
  };

  // OSM bulk import (admin). Starts a dry-run or real import, then paces through cells politely.
  const osmHdr = () => ({ "x-admin-key": adminKey });
  const loadImport = async () => { try { const r = await fetch("/api/admin/osm-import", { headers: osmHdr() }); const d = await r.json(); setOsmJob(d); if (d.build) setEngineBuild(d.build); } catch { /* */ } };
  const startImport = async () => {
    osmRun.current = true;
    try {
      const r = await fetch("/api/admin/osm-import?action=start", { method: "POST", headers: { ...osmHdr(), "content-type": "application/json" }, body: JSON.stringify({ region: "wi-pilot", dryRun: osmDry }) });
      let j = await r.json(); setOsmJob(j);
      while (osmRun.current && j && j.status === "running") {
        await new Promise((res) => setTimeout(res, 2500)); // pace the public OSM servers
        if (!osmRun.current) break;
        try { const sr = await fetch("/api/admin/osm-import?action=step", { method: "POST", headers: osmHdr() }); j = await sr.json(); setOsmJob(j); } catch { break; }
      }
    } catch { /* */ }
    osmRun.current = false;
  };
  const stopImport = async () => { osmRun.current = false; try { const r = await fetch("/api/admin/osm-import?action=cancel", { headers: osmHdr() }); setOsmJob(await r.json()); } catch { /* */ } };
  const deleteAdminCourse = async (id: string) => {
    try {
      const r = await fetch("/api/admin/courses/delete", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify({ id }) });
      const d: any = await r.json();
      if (d.ok) setAdminCourses((cs) => cs.filter((c) => c.id !== id));
    } catch { setAdminMsg("Delete failed."); }
  };
  const startEdit = (c: { id: string; name: string; where: string }) => { setEditId(c.id); setEditName(c.name); setEditWhere(c.where || ""); };
  const saveEdit = async () => {
    if (!editName.trim()) return;
    try {
      const r = await fetch("/api/admin/courses/rename", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify({ id: editId, name: editName.trim(), where: editWhere.trim() }) });
      const d: any = await r.json();
      if (d.ok) { setAdminCourses((cs) => cs.map((c) => c.id === editId ? { ...c, name: editName.trim(), where: editWhere.trim() } : c)); setEditId(""); setCoverage(null); }
      else setAdminMsg("Rename failed.");
    } catch { setAdminMsg("Rename failed."); }
  };
  const [covSel, setCovSel] = useState<string[]>([]);
  const toggleCovSel = (id: string) => setCovSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const runCoverage = async () => {
    setCovRunning(true); setCoverage([]); setAdminMsg(""); setCovTotal(0);
    try {
      if (covSel.length) {
        const r = await fetch(`/api/admin/coverage?ids=${covSel.join(",")}`, { headers: { "x-admin-key": adminKey } });
        const d: any = await r.json();
        setCovTotal(d.total || 0); setCoverage(d.courses || []);
      } else {
        let offset = 0; const acc: any[] = [];
        for (let page = 0; page < 40; page++) {
          const r = await fetch(`/api/admin/coverage?offset=${offset}&limit=4`, { headers: { "x-admin-key": adminKey } });
          const d: any = await r.json();
          if (d.total != null) setCovTotal(d.total);
          acc.push(...(d.courses || []));
          setCoverage([...acc]);
          if (d.nextOffset == null) break;
          offset = d.nextOffset;
        }
      }
    } catch { setAdminMsg("Coverage check failed — try again."); }
    setCovRunning(false);
  };
  const closeAdmin = () => { setAdminOpen(false); setAdminAuthed(false); setAdminKey(""); setAdminCourses([]); setAdminMsg(""); setCoverage(null); setCovRunning(false); setCovTotal(0); setCovSel([]); };

  const parTotal = course.reduce((s, h) => s + h.par, 0);
  const selTee = tees.find((t) => t.name === teeName) || tees[0];

  function onCreatePress() {
    setErr("");
    // The signed-in golfer (or the guest's own entry) is always in the roster, so a solo round is valid with
    // no players added — the golfer never has to enter their own name to start.
    const named = buildRoster().map((p) => p.name.trim()).filter(Boolean);
    if (!named.length) { setErr("Add a name for your round first."); return; }
    if (!Object.values(formats).some(Boolean)) { setErr("Pick at least one format."); return; }
    pendingPayload.current = null;
    if (last.code) { setConfirmNew(true); return; }
    doCreate();
  }
  function deleteOldAndCreate() {
    localStorage.removeItem("gs:lastRound"); localStorage.removeItem("gs:lastRoundName");
    setConfirmNew(false);
    if (pendingPayload.current) { const p = pendingPayload.current; pendingPayload.current = null; submitPayload(p); } else doCreate();
  }
  async function doCreate() {
    setConfirmNew(false); setBusy(true);
    const named = buildRoster().map((p) => ({ name: p.name.trim(), hcp: p.hcp, group: p.group })).filter((p) => p.name);
    // For a three-nines course, save ALL nines to the catalog (raw, per-nine SI) so it stays a
    // 27-hole course on future searches — the round itself still uses the composed selection.
    let catalogHoles: any = null, catalogTees: any = null;
    if (ninesRaw && ninesRaw.length) {
      catalogHoles = ninesRaw.flatMap((n) => n.par.map((p, k) => ({ num: k + 1, par: Number(p) || 4, yards: 0, si: Number(n.si[k]) || 0, nine: n.name })));
      const lists = ninesRaw.map((n) => n.tees.map((t) => t.name));
      let names = lists[0] || []; for (const a of lists.slice(1)) names = names.filter((nm) => a.includes(nm));
      if (!names.length) names = lists[0] || [];
      catalogTees = names.map((tn) => {
        const holes = ninesRaw.flatMap((n) => { const tee = n.tees.find((t) => t.name === tn); return n.par.map((p, k) => ({ num: k + 1, par: Number(p) || 4, yards: tee ? Number(tee.yards[k]) || 0 : 0, si: Number(n.si[k]) || 0, nine: n.name })); });
        return { name: tn, total: holes.reduce((s, h) => s + h.yards, 0), holes };
      });
    }
    // B3 — front-nine / back-nine play on a standard 18-hole course. The round uses the chosen 9 holes
    // (keeping their real hole numbers, e.g. 10–18 for the back); multi-nine courses use the nine picker
    // instead, and the saved catalog is never sliced (above).
    const canSplit = loaded && course.length === 18 && !(ninesRaw && ninesRaw.length);
    const range = canSplit && playNine === "front" ? [0, 9] : canSplit && playNine === "back" ? [9, 18] : null;
    const playedCourse = range ? course.slice(range[0], range[1]) : course;
    const playedTees = range && tees.length ? tees.map((t) => { const h = t.holes.slice(range[0], range[1]); return { ...t, holes: h, total: h.reduce((s, x) => s + (x.yards || 0), 0) }; }) : (loaded && tees.length ? tees : null);
    const typeLabel = roundType === "outing" ? "Outing" : roundType === "league" ? "League" : "Casual";
    const dateStr = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const nineLabel = range ? (playNine === "front" ? " · Front 9" : " · Back 9") : "";
    const autoName = `${loaded && courseName.trim() ? courseName.trim() : "Round"}${nineLabel} · ${dateStr} · ${typeLabel}`;
    const payload = {
      name: autoName, formats, games: outing ? { wolf: false, nines: false, sixes: false, vegas: false, nassau: false, bbb: false, bestball: false } : games,
      outing, roundType, groupCount, handicapMode: hcpMode,
      course: playedCourse, lat: loc.lat, lng: loc.lng,
      courseName: loaded ? courseName.trim() : "", courseWhere, teeName: loaded ? teeName : "",
      tees: playedTees, defaultTee: loaded ? teeName : "",
      // B3 — the selected tee's published COURSE RATING / SLOPE travel with the round (for a future
      // rating-based handicap). NEVER attach the full-18 rating/slope to a front/back-9 round — a 9-hole
      // course rating is a separate published value we don't have, so a 9-hole round carries none.
      rating: range ? null : (selTee?.rating ?? null), slope: range ? null : (selTee?.slope ?? null), holesPlayed: playedCourse.length,
      catalogHoles, catalogTees,
      players: named.map((p, i) => ({ id: `p${i + 1}`, name: p.name.trim(), hcp: Math.max(0, Math.min(54, parseInt(p.hcp) || 0)), ...(outing ? { group: p.group } : {}) })),
    };
    return submitPayload(payload);
  }

  // Shared POST + local bookkeeping for both the full form and Quick round.
  function saveProfileFromPayload(payload: any) {
    try {
      const prof = loadProfile();
      // Remember a guest's OWN name for next time in a dedicated key (not in recent partners).
      if (!getAccount()) { try { const self = String((payload.players || [])[0]?.name || "").trim(); if (self) localStorage.setItem("gs:selfName", self); } catch { /* */ } }
      // Recent PARTNERS only — the roster's first entry is the golfer themselves, so skip it (you're not your
      // own recent partner).
      const incoming = (payload.players || []).slice(1).map((p: any) => ({ name: String(p.name || "").trim(), hcp: p.hcp })).filter((p: any) => p.name);
      const seen = new Set<string>(); const recentNext: { name: string; hcp: any }[] = [];
      for (const p of [...incoming, ...((prof.recent as any[]) || [])]) {
        const k = p.name.toLowerCase(); if (!p.name || seen.has(k)) continue; seen.add(k);
        recentNext.push({ name: p.name, hcp: p.hcp }); if (recentNext.length >= 12) break;
      }
      const next: any = { recent: recentNext, formats: payload.formats, hcpMode: payload.handicapMode };
      if (payload.courseName) next.course = { name: payload.courseName, where: payload.courseWhere || "", lat: payload.lat ?? null, lng: payload.lng ?? null, holes: payload.course, tees: payload.tees || null, teeName: payload.defaultTee || "" };
      else if (prof.course) next.course = prof.course; // keep the last real course, don't overwrite with the demo
      localStorage.setItem(profileKey(), JSON.stringify(next));
      // B3 — a signed-in golfer's defaults (format, handicap mode, recent partners) follow them across devices.
      if (getAccount()) pushPrefs({ formats: payload.formats, hcpMode: payload.handicapMode, recentPlayers: recentNext });
    } catch { /* */ }
  }
  async function submitPayload(payload: any) {
    setBusy(true);
    try {
      const r = await fetch("/api/round", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const { code, adminToken } = await r.json();
      // B3 — invite-at-setup: if the host chose to invite, the round opens its invite sheet (QR + code + link)
      // first thing, so partners can join (via the tested QR/code journey) as part of starting the round.
      if (inviteOnStartRef.current && !payload.outing) { try { sessionStorage.setItem("gs:inviteOnOpen", code); } catch { /* */ } }
      inviteOnStartRef.current = false;
      saveProfileFromPayload(payload);
      // B3 — a real course the golfer actually started gets bumped as most-recently-played (one-tap re-pick).
      if (payload.courseName) recordCourse({ name: payload.courseName, where: payload.courseWhere, lat: payload.lat, lng: payload.lng }, { played: true });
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

  // Build a solo casual Quick-round payload. Pass the course to play (GPS-detected, last-played, or
  // null for the demo Par 72); your remembered name / handicap / scoring fill in the rest.
  function quickPayload(c: any) {
    const prof = loadProfile();
    const me = (prof.recent && prof.recent[0]) || { name: "You", hcp: 0 };
    const fmts = prof.formats && Object.values(prof.formats).some(Boolean) ? prof.formats : { net: true, gross: true, stableford: false, chicago: false, skins: false };
    const dateStr = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return {
      name: `${c?.name || "Round"} · ${dateStr} · Casual`,
      formats: fmts, games: { wolf: false, nines: false, sixes: false, vegas: false, nassau: false, bbb: false, bestball: false },
      outing: false, roundType: "casual", groupCount: 4, handicapMode: prof.hcpMode || "perHole",
      course: c?.holes && c.holes.length ? c.holes : DEFAULT_COURSE,
      lat: c?.lat ?? null, lng: c?.lng ?? null,
      courseName: c?.name || "", courseWhere: c?.where || "", teeName: c?.teeName || "",
      tees: c?.tees && c.tees.length ? c.tees : null, defaultTee: c?.teeName || "",
      catalogHoles: null, catalogTees: null,
      players: [{ id: "p1", name: String(me.name || "You").trim() || "You", hcp: autoHcp != null ? autoHcp : Math.max(0, Math.min(54, parseInt(me.hcp) || 0)) }],
    };
  }
  function startQuick(c: any) {
    setErr("");
    const payload = quickPayload(c);
    if (last.code) { pendingPayload.current = payload; setConfirmNew(true); return; }
    submitPayload(payload);
  }
  // Start on a specific tee at the GPS-detected course: the two-click path (slide to Quick → tap a tee).
  function startQuickTee(hit: any, tee: any) {
    startQuick({ name: hit.name, where: hit.where, lat: hit.lat, lng: hit.lng, holes: tee?.holes?.length ? tee.holes : hit.holes, tees: hit.tees, teeName: tee?.name || hit.defaultTee || "" });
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
  function join() {
    const c = joinCode.trim().toUpperCase();
    if (c.length < 3) { setErr("Enter the round code."); return; }
    localStorage.removeItem(`gs:ended:${c.split("-")[0]}`); // explicit re-entry clears the ended block
    // D-entry — one front door. A bare outing code goes through the unified Join flow (which routes a
    // managed outing to the account-aware identify step, or redirects a plain round to its scorecard). A
    // group-specific link (CODE-1) is a direct scorecard link and opens straight away.
    location.hash = c.includes("-") ? `#/r/${c}` : `#/join/${c}`;
  }

  // Shared GS2 top bar + slide-in menu, reused by both the launcher and the setup view.
  const gsTopBar = (
    <header className="gs-topbar">
      <button className="gs-topbar-btn" onClick={() => setMenuOpen(true)} aria-label="Menu"><Menu size={22} /></button>
      <div className="gs-brand" aria-label="Green Side Strokes"><span className="gs-brand-mark"><Flag size={16} /></span><span className="gs-brand-gs">GS</span><span className="gs-brand-2">2</span></div>
      <button className="gs-topbar-acct" onClick={() => { location.hash = "#/profile"; }} aria-label="Account">{signedIn ? (getAccount()!.name || "G").slice(0, 1).toUpperCase() : <User size={18} />}</button>
    </header>
  );
  const gsDrawer = menuOpen && (
    <div className="drawer-wrap" onClick={() => setMenuOpen(false)}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head"><span className="drawer-title">Menu</span><button className="xbtn" onClick={() => setMenuOpen(false)}><X size={18} /></button></div>
        <nav className="drawer-nav">
          <button className="dn-acct" onClick={() => { setMenuOpen(false); location.hash = "#/profile"; }}><User size={18} /> {signedIn ? (getAccount()!.name || "Account") : "Sign in / Account"}</button>
          <div className="drawer-sep">My golf</div>
          <button onClick={() => { setMenuOpen(false); location.hash = "#/history"; }}><ListChecks size={18} /> History{myRounds.length ? <span className="dn-n">{myRounds.length}</span> : null}</button>
          <button className={signedIn ? "" : "locked"} onClick={() => { setMenuOpen(false); if (!signedIn) { location.hash = "#/profile"; return; } location.hash = "#/stats"; }}><BarChart3 size={18} /> My stats{!signedIn && <Lock size={14} className="dn-lock" />}</button>
          <button onClick={() => { setMenuOpen(false); location.hash = "#/bag"; }}><Briefcase size={18} /> My Bag</button>
          <button className={signedIn ? "" : "locked"} onClick={() => { setMenuOpen(false); location.hash = signedIn ? "#/friends" : "#/profile"; }}><Users size={18} /> Friends{!signedIn && <Lock size={14} className="dn-lock" />}</button>
          <button onClick={() => { setMenuOpen(false); location.hash = "#/import"; }}><Camera size={18} /> Import a scorecard</button>
          <div className="drawer-sep">Competitions</div>
          <button className={signedIn ? "" : "locked"} onClick={() => { setMenuOpen(false); if (!signedIn) { location.hash = "#/profile"; return; } location.hash = "#/leagues"; }}><Trophy size={18} /> Leagues{!signedIn && <Lock size={14} className="dn-lock" />}</button>
          <button className={signedIn ? "" : "locked"} onClick={() => { setMenuOpen(false); if (!signedIn) { location.hash = "#/profile"; return; } location.hash = "#/cup"; }}><Flag size={18} /> Ryder Cup{!signedIn && <Lock size={14} className="dn-lock" />}</button>
          <div className="drawer-sep">Management</div>
          <button className={signedIn ? "" : "locked"} onClick={() => { setMenuOpen(false); if (!signedIn) { location.hash = "#/profile"; return; } location.hash = "#/outing"; }}><Flag size={18} /> Outing dashboard{!signedIn && <Lock size={14} className="dn-lock" />}</button>
          <button className={signedIn ? "" : "locked"} onClick={() => { setMenuOpen(false); if (!signedIn) { location.hash = "#/profile"; return; } location.hash = "#/clubhouse"; }}><Building2 size={18} /> Clubhouse board{!signedIn && <Lock size={14} className="dn-lock" />}</button>
          <button className={signedIn ? "" : "locked"} onClick={() => { setMenuOpen(false); if (!signedIn) { location.hash = "#/profile"; return; } location.hash = "#/org"; }}><Shield size={18} /> Course management{!signedIn && <Lock size={14} className="dn-lock" />}</button>
          <button className={signedIn ? "" : "locked"} onClick={() => { setMenuOpen(false); if (!signedIn) { location.hash = "#/profile"; return; } setAdminOpen(true); }}><Settings size={18} /> Admin{!signedIn && <Lock size={14} className="dn-lock" />}</button>
        </nav>
        <div className="drawer-ver">GS2 · Green Side Strokes {VERSION}</div>
      </div>
    </div>
  );

  // GS2 LAUNCHER — the approved standard's Home: big brand, elevated tappable cards, lime primary action.
  if (view === "launch") {
    return (
      <div className="gs">
        <div className="frame home gs2home gs2launch-frame">
          {gsTopBar}
          {gsDrawer}
          <div className="gs2launch">
            <div className="gs2wave gs2wave-top" aria-hidden="true" />
            <div className="gs2logo" aria-label="GS2 — Green Side Strokes">
              <span className="gs2logo-flag"><Flag size={30} /></span><span className="gs2logo-gs">GS</span><span className="gs2logo-2">2</span>
            </div>
            <div className="gs2cards">
              {last.code && (
                <button className="gs2card gs2card-resume" onClick={() => { location.hash = `#/r/${last.code}`; }}>
                  <span className="gs2card-ic"><RotateCcw size={20} /></span><span className="gs2card-lbl">Resume round<em>{last.name || last.code}</em></span><ChevronRight size={20} className="gs2card-chev" />
                </button>
              )}
              <button className="gs2card gs2card-primary" onClick={() => { setMode("create"); setView("setup"); }}>
                <span className="gs2card-ic"><Play size={20} /></span><span className="gs2card-lbl">New Round</span><ChevronRight size={20} className="gs2card-chev" />
              </button>
              <button className="gs2card" onClick={() => { setMode("join"); setView("setup"); }}>
                <span className="gs2card-ic"><Users size={20} /></span><span className="gs2card-lbl">Join Round</span><ChevronRight size={20} className="gs2card-chev" />
              </button>
              <button className="gs2card" onClick={() => { if (!signedIn) { location.hash = "#/profile"; return; } location.hash = "#/leagues"; }}>
                <span className="gs2card-ic"><Trophy size={20} /></span><span className="gs2card-lbl">Events / League</span><ChevronRight size={20} className="gs2card-chev" />
              </button>
              <button className="gs2card" onClick={() => { if (!signedIn) { location.hash = "#/profile"; return; } location.hash = "#/cup"; }}>
                <span className="gs2card-ic"><Flag size={20} /></span><span className="gs2card-lbl">Ryder Cup</span><ChevronRight size={20} className="gs2card-chev" />
              </button>
              <button className="gs2card" onClick={() => { location.hash = "#/import"; }}>
                <span className="gs2card-ic"><MapPin size={20} /></span><span className="gs2card-lbl">Courses</span><ChevronRight size={20} className="gs2card-chev" />
              </button>
              <button className="gs2card" onClick={() => { location.hash = "#/profile"; }}>
                <span className="gs2card-ic"><User size={20} /></span><span className="gs2card-lbl">Account</span><ChevronRight size={20} className="gs2card-chev" />
              </button>
            </div>
            <div className="gs2wave gs2wave-bottom" aria-hidden="true" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="gs">
      <div className="frame home gs2home">
        {gsTopBar}
        {gsDrawer}
        <button className="gs2back" onClick={() => setView("launch")} aria-label="Back to home"><ChevronLeft size={18} /> Home</button>

        {last.code && (
          <div className="resume-wrap">
            <button className="resume" onClick={() => { location.hash = `#/r/${last.code}`; }}>
              <RotateCcw size={16} />
              <span className="rs-txt">Resume your round<em>{last.name || last.code}</em></span>
              <span className="rs-code">{last.code}</span>
            </button>
            <button className="resume-edit" onClick={() => { sessionStorage.setItem("gs:editOnOpen", last.code); location.hash = `#/r/${last.code}`; }}>Edit round settings</button>
          </div>
        )}

        <div className="seg big">
          <button className={`seg-btn ${mode === "create" ? "on" : ""}`} onClick={() => { setMode("create"); setErr(""); }}>Start</button>
          <button className={`seg-btn ${mode === "quick" ? "on" : ""}`} onClick={() => { setMode("quick"); setErr(""); if (qState === "idle" || qState === "denied" || qState === "error") locateQuick(); }}>Quick</button>
          <button className={`seg-btn ${mode === "join" ? "on" : ""}`} onClick={() => { setMode("join"); setErr(""); }}>Join</button>
        </div>

        {mode === "create" ? (
          <div className="panel">
            <div className="field">
              <span>Course</span>
              {!loaded ? (
                <>
                  <div className="searchbox">
                    <Search size={16} className="si" />
                    <input value={query} onChange={(e) => setQuery(e.target.value)} onFocus={() => { setSearchOpen(true); if (nearState === "idle") findNearby(); }} placeholder="Search for a course…" />
                  </div>
                  {searching && <div className="srow muted">Searching…</div>}
                  {results.map((c) => (
                    <button className="srow" key={c.id} onClick={() => pickCourse(c)}>
                      <MapPin size={14} />
                      <span className="sr-name">{c.name}<em>{c.where}</em></span>
                      {c.saved && <span className="badge"><Bookmark size={10} /> Saved</span>}
                    </button>
                  ))}
                  {msg && (
                    <div className="srow muted" style={{ flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
                      <span>{msg}</span>
                      {!scanning && !scanChoose && (
                        <button onClick={() => setScanChoose(true)} style={{ display: "inline-flex", alignItems: "center", gap: 5, background: "#1f7a3d", color: "#fff", border: "none", borderRadius: 8, padding: "6px 12px", fontSize: 13, fontWeight: 700 }}>
                          <Camera size={14} /> Scan the scorecard now
                        </button>
                      )}
                    </div>
                  )}
                  {searchOpen && !query.trim() && !results.length && (
                    <div className="nearby">
                      {(() => {
                        // B3 — EXPLICIT guest→account course migration consent (never automatic): ask once
                        // before folding courses saved before sign-in into this account.
                        void favTick; if (!signedIn) return null;
                        const cand = guestCourseCandidates();
                        return cand.length > 0 ? (
                          <div className="migbanner">
                            <span className="migbanner-t">Add {cand.length} course{cand.length > 1 ? "s" : ""} you saved before signing in to your account?</span>
                            <div className="migbanner-b">
                              <button className="migyes" onClick={() => { confirmGuestCourseMigration(); setFavTick((n) => n + 1); }}>Add them</button>
                              <button className="migno" onClick={() => { dismissGuestCourseMigration(); setFavTick((n) => n + 1); }}>No thanks</button>
                            </div>
                          </div>
                        ) : null;
                      })()}
                      {(() => { void favTick; const favs = favCourses(); return favs.length > 0 && (
                        <>
                          <div className="nearby-h">Favorites</div>
                          {favs.map((c) => (
                            <div className="srowx" key={"f" + c.id}>
                              <button className="srow srow-main" onClick={() => pickCourse({ id: /::/.test(c.id) ? "" : c.id, name: c.name, where: c.where || "", lat: c.lat ?? null, lng: c.lng ?? null } as any)}>
                                <Star size={14} className="sr-fav-ic" fill="currentColor" />
                                <span className="sr-name">{c.name}<em>{c.where || ""}</em></span>
                              </button>
                              <button className="srow-star on" aria-label="Unstar course" onClick={() => toggleFav(c)}><Star size={15} fill="currentColor" /></button>
                            </div>
                          ))}
                        </>
                      ); })()}
                      {(() => { void favTick; const recents = recentsNonFav(5); return recents.length > 0 && (
                        <>
                          <div className="nearby-h">Recent</div>
                          {recents.map((c) => (
                            <div className="srowx" key={"r" + c.id}>
                              <button className="srow srow-main" onClick={() => pickCourse({ id: /::/.test(c.id) ? "" : c.id, name: c.name, where: c.where || "", lat: c.lat ?? null, lng: c.lng ?? null } as any)}>
                                <RotateCcw size={14} />
                                <span className="sr-name">{c.name}<em>{c.where || ""}</em></span>
                              </button>
                              <button className="srow-star" aria-label="Star course" onClick={() => toggleFav(c)}><Star size={15} /></button>
                            </div>
                          ))}
                        </>
                      ); })()}
                      {nearState === "locating" && <div className="srow muted"><span className="spin sm" /> Finding courses near you…</div>}
                      {nearState === "ok" && nearby.length > 0 && (
                        <>
                          <div className="nearby-h">Near you</div>
                          {nearby.map((c) => { void favTick; const fav = isFavorite(c); return (
                            <div className="srowx" key={c.id}>
                              <button className="srow srow-main" onClick={() => pickCourse(c)}>
                                <MapPin size={14} />
                                <span className="sr-name">{c.name}<em>{c.where}{(c as any).distance ? ` · ${miTxt((c as any).distance)} mi` : ""}</em></span>
                              </button>
                              <button className={`srow-star ${fav ? "on" : ""}`} aria-label={fav ? "Unstar course" : "Star course"} onClick={() => toggleFav(c)}><Star size={15} fill={fav ? "currentColor" : "none"} /></button>
                            </div>
                          ); })}
                        </>
                      )}
                      {nearState === "ok" && nearby.length === 0 && (
                        <div className="srow muted">No saved courses near you yet — search by name above, or scan a card to add one.</div>
                      )}
                      {nearState === "off" && <button className="srow muted nearby-on" onClick={findNearby}><MapPin size={14} /> Turn on location to see courses near you</button>}
                    </div>
                  )}
                  <input ref={fileIn} type="file" accept="image/*" onChange={onScan} style={{ display: "none" }} />
                  {!scanChoose ? (
                    <button className="scanbtn" disabled={scanning} onClick={() => setScanChoose(true)}>
                      <Camera size={16} /> {scanning ? "Reading scorecard…" : "Scan a scorecard"}
                    </button>
                  ) : (
                    <div className="scanchoose">
                      <div className="scanchoose-h">How many holes on the card?</div>
                      <button className="scanopt" onClick={() => chooseScan("9")}><b>9-hole course</b><small>holes 1–9 only</small></button>
                      <button className="scanopt" onClick={() => chooseScan("18")}><b>18-hole course</b><small>standard front & back nine</small></button>
                      <button className="scanopt" onClick={() => chooseScan("27")}><b>27-hole course</b><small>three nines on one card</small></button>
                      <button className="scanchoose-x" onClick={() => setScanChoose(false)}>Cancel</button>
                    </div>
                  )}
                  <p className="hint left">No course? Snap the scorecard and we'll read it — and save it for everyone. Or leave blank for the demo Par 72.</p>
                </>
              ) : (
                <>
                  <div className="coursecard">
                    <div className="cc-info">
                      <input className="cc-nameinput" value={courseName} onChange={(e) => setCourseName(e.target.value)} placeholder="Course name" />
                      <div className="cc-meta">{course.length} holes · Par {parTotal}{teeName ? ` · ${teeName}` : ""}{selTee?.total ? ` · ${selTee.total.toLocaleString()} yds` : ""}</div>
                      {(selTee?.rating != null || selTee?.slope != null) && (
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
                  {ninesRaw && ninesRaw.length >= 2 && (
                    <div className="ninepick">
                      <div className="ninepick-h">Which nines are you playing? <span>tap in the order you'll play</span></div>
                      <div className="ninechips">
                        {ninesRaw.map((nine, i) => {
                          const pos = ninePick.indexOf(i);
                          return (
                            <button key={i} className={`ninechip ${pos >= 0 ? "on" : ""}`} onClick={() => toggleNine(i)}>
                              {pos >= 0 && <span className="ninechip-n">{pos + 1}</span>}{nine.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {scanned && <p className="hint left warn">Scanned — tap a tee name to use it, and double-check the numbers (especially the S.I. row).</p>}
                  {siEstimated && !scanned && <p className="hint left warn">Stroke index was estimated — fine-tune below if needed.</p>}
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
                              <div key={i} className="si-check-line">Hole {h.num}: {h.reason} — fix it below if the card differs.</div>
                            ))}
                            {pr.totalNote && <div className="si-check-line">{pr.totalNote}</div>}
                          </div>
                        );
                      })()}
                      {(() => {
                        const issues = siReport(course);
                        if (!issues.length) return <div className="si-check ok"><Check size={14} /> Stroke index complete — every rank is there once.</div>;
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
                                  <td key={h.num}><input inputMode="numeric" value={h.si || ""} onChange={(e) => editSI(from + k, e.target.value)} /></td>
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
                      <p className="hint left">Tap a tee name to use it for this round. Tap any number to fix it — Par and S.I. apply to every tee.</p>
                    </div>
                  )}
                </>
              )}
            </div>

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
              {players.map((p, i) => (
                <div className="selp" key={i}>
                  <span className="ag-av sm">{(p.name || "?").slice(0, 1).toUpperCase()}</span>
                  <span className="selp-nm">{p.name}</span>
                  <div className="hcpbox"><input className="phcp" inputMode="numeric" value={p.hcp} onChange={(e) => setP(i, "hcp", e.target.value.replace(/[^0-9]/g, "").slice(0, 2))} placeholder="—" aria-label={`${p.name} handicap`} /><em>hcp</em></div>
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

            <div className="field">
              <span>Scoring</span>
              <div className="chips">
                {FORMAT_DEFS.filter((f) => f.id === "net" || f.id === "gross").map((f) => (
                  <button key={f.id} className={`chip ${formats[f.id] ? "on" : ""}`} onClick={() => setFormats({ ...formats, [f.id]: !formats[f.id] })}>{f.label}</button>
                ))}
              </div>
              {(() => {
                const adv = FORMAT_DEFS.filter((f) => !(f.id === "net" || f.id === "gross"));
                const n = adv.filter((f) => formats[f.id]).length;
                return (
                  <>
                    <button className={`disclose ${advOpen ? "open" : ""}`} onClick={() => setAdvOpen((o) => !o)}>
                      <span>Advanced</span><span className="dl-r">{n ? `${n} on` : ""}<ChevronDown size={16} /></span>
                    </button>
                    {advOpen && (
                      <div className="discl-body">
                        {/* §1 — the golfer's own round handicap lives here, out of the main setup. Optional:
                            left blank, the golfer plays scratch (no fabricated number). */}
                        <div className="adv-self-hcp">
                          <label>Your handicap <em className="opt">optional</em></label>
                          <div className="hcpbox"><input className="phcp" inputMode="numeric" value={selfHcp} onChange={(e) => setSelfHcp(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))} placeholder="—" aria-label="your handicap" /><em>hcp</em></div>
                        </div>
                        <div className="chips">
                          {adv.map((f) => (
                            <button key={f.id} className={`chip ${formats[f.id] ? "on" : ""}`} onClick={() => setFormats({ ...formats, [f.id]: !formats[f.id] })}>{f.label}</button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            {!outing && (
            <div className="field">
              <span>Games <em className="opt">optional</em></span>
              {(() => {
                const n = GAME_DEFS.filter((f) => games[f.id]).length;
                return (
                  <button className={`disclose ${gamesOpen ? "open" : ""}`} onClick={() => setGamesOpen((o) => !o)}>
                    <span>{n ? `${n} selected` : "Choose games"}</span><ChevronDown size={16} />
                  </button>
                );
              })()}
              {gamesOpen && (
                <div className="chips discl-body">
                  {GAME_DEFS.map((f) => (
                    <button key={f.id} className={`chip ${games[f.id] ? "on" : ""}`} onClick={() => setGames({ ...games, [f.id]: !games[f.id] })}>{f.label}</button>
                  ))}
                </div>
              )}
              {GAME_DEFS.some((f) => games[f.id]) && (
                <div className="gamehelp">
                  {GAME_DEFS.filter((f) => games[f.id]).map((f) => (
                    <div className="gh" key={f.id}><b>{f.label}</b><span>{GAME_HELP[f.id]}</span></div>
                  ))}
                </div>
              )}
            </div>
            )}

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
            <p className="hint">You'll get a short code to share with the group.</p>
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
                  {qState === "denied" ? "Location is off, so we can't spot your course. Turn it on and try again — or start one of these now:"
                    : qState === "none" ? "No saved course near you yet. Scan its scorecard once from Start and it'll be here next time. For now:"
                    : "Couldn't check your location just now. Try again, or start one of these:"}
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
              <span>Round code</span>
              <input className="code-in" value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ""))} placeholder="ABCD or ABCD-1" maxLength={8} />
            </label>
            {err && <p className="err">{err}</p>}
            <button className="primary" onClick={join}>Join round</button>
            <p className="hint">Ask whoever started the round for the code.</p>
          </div>
        )}

        {confirmNew && (
          <div className="modal"><div className="sheet">
            <h3>Start a new round?</h3>
            <p>You've still got <strong>{last.name || last.code}</strong> ({last.code}) going. Delete it and start fresh, or keep it?</p>
            <button className="primary" onClick={deleteOldAndCreate}>Delete old round &amp; start new</button>
            <button className="ghostbtn" onClick={() => { pendingPayload.current = null; setConfirmNew(false); location.hash = `#/r/${last.code}`; }}>Go back to that round</button>
            <button className="ghostbtn" onClick={() => { pendingPayload.current = null; setConfirmNew(false); }}>Cancel</button>
          </div></div>
        )}


        {roundsOpen && (
          <div className="roundswrap" onClick={() => { setRoundsOpen(false); setViewRound(null); setDelCode(""); }}>
            <div className="roundscard" onClick={(e) => e.stopPropagation()}>
              {!viewRound ? (
                <>
                  <div className="rounds-head"><h3>My rounds</h3><button className="xbtn" onClick={() => setRoundsOpen(false)}>✕</button></div>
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
                              <span>Delete this round?</span>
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
                const res = roundResult(snap);
                const useHcp = snap.handicapMode !== "gross";
                const course = snap.course || [];
                const labeled = course.some((h: any) => h.nine);
                let chunks: { label: string; holes: any[] }[] = [];
                if (labeled) {
                  let s = 0; for (let i = 1; i <= course.length; i++) { if (i === course.length || course[i].nine !== course[s].nine) { chunks.push({ label: course[s].nine || "", holes: course.slice(s, i) }); s = i; } }
                } else { for (let i = 0; i < course.length; i += 9) chunks.push({ label: course.length <= 9 ? "Out" : ["Out", "In", "Third"][i / 9] || "", holes: course.slice(i, i + 9) }); }
                const sumSc = (pid: string, hs: any[]) => hs.reduce((t, h) => t + ((snap.scores[pid] || {})[h.num] || 0), 0);
                const rstats = snap.stats || {};
                const anyStats = snap.players.some((p: any) => Object.keys(rstats[p.id] || {}).length);
                const pStat = (pid: string) => {
                  const st = rstats[pid] || {}; let fwHit = 0, fwAtt = 0, girC = 0, girElig = 0, pt = 0, ph = 0;
                  for (const h of course) { const cl = st[h.num] || {}; const sc = (snap.scores[pid] || {})[h.num];
                    if (h.par >= 4 && (cl.fir === true || cl.fir === false)) { fwAtt++; if (cl.fir === true) fwHit++; }
                    if (sc != null && cl.putts != null) { girElig++; if (sc - cl.putts <= h.par - 2) girC++; }
                    if (cl.putts != null) { pt += cl.putts; ph++; } }
                  return { fwHit, fwAtt, girC, girElig, pt, ph };
                };
                return (
                  <>
                    <div className="rounds-head">
                      <button className="backbtn" onClick={() => setViewRound(null)}><ChevronLeft size={18} /></button>
                      <h3 className="rd-title">{snap.name || snap.code}</h3>
                      <button className="xbtn" onClick={() => { setRoundsOpen(false); setViewRound(null); }}>✕</button>
                    </div>
                    <p className="hint left">{snap.courseName || "Course"} · {new Date(snap.savedAt).toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" })}</p>

                    {res && (
                      <div className="rd-board">
                        {res.st.map((s: any, i: number) => (
                          <div className={`rd-brow ${snap.me && s.id === snap.me ? "me" : ""}`} key={s.id}>
                            <span className="rd-rank">{i + 1}</span>
                            <span className="rd-name">{s.name}</span>
                            <span className="rd-score">{s.gross || "–"}{useHcp ? <em> ({fmtToPar(s.toParNet)})</em> : <em> ({fmtToPar(s.toParGross)})</em>}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="rd-cards">
                      {chunks.map((c, ci) => (
                        <div className="rd-chunk" key={ci}>
                          {c.label && <div className="rd-ninelabel">{c.label}</div>}
                          <div className="rd-scroll">
                            <table className="rd-grid">
                              <thead>
                                <tr><th>Hole</th>{c.holes.map((h) => <th key={h.num}>{h.num}</th>)}<th className="tot">Tot</th></tr>
                                <tr className="rd-par"><th>Par</th>{c.holes.map((h) => <th key={h.num}>{h.par}</th>)}<th className="tot">{c.holes.reduce((t, h) => t + h.par, 0)}</th></tr>
                              </thead>
                              <tbody>
                                {snap.players.map((p: any) => (
                                  <tr key={p.id} className={snap.me && p.id === snap.me ? "me" : ""}>
                                    <th>{p.name.split(" ")[0]}</th>
                                    {c.holes.map((h) => <td key={h.num}>{(snap.scores[p.id] || {})[h.num] || "·"}</td>)}
                                    <td className="tot">{sumSc(p.id, c.holes) || "–"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                    </div>

                    {anyStats && (
                      <div className="rd-cards">
                        <div className="rd-chunk">
                          <div className="rd-ninelabel">Stats</div>
                          <div className="rd-scroll">
                            <table className="rd-grid">
                              <thead><tr><th>Player</th><th>Fairways</th><th>GIR</th><th className="tot">Putts</th></tr></thead>
                              <tbody>
                                {snap.players.map((p: any) => { const s = pStat(p.id); return (
                                  <tr key={p.id} className={snap.me && p.id === snap.me ? "me" : ""}>
                                    <th>{p.name.split(" ")[0]}</th>
                                    <td>{s.fwAtt ? `${s.fwHit}/${s.fwAtt}` : "–"}</td>
                                    <td>{s.girElig ? `${s.girC}/${s.girElig}` : "–"}</td>
                                    <td className="tot">{s.ph ? s.pt : "–"}</td>
                                  </tr>
                                ); })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </div>
                    )}

                    <button className="ghostbtn" onClick={() => { localStorage.removeItem(`gs:ended:${snap.code}`); location.hash = `#/r/${snap.code}`; }}>Open round</button>
                  </>
                );
              })()}
            </div>
          </div>
        )}

        {adminOpen && (
          <div className="modal"><div className="sheet">
            {!adminAuthed ? (
              <>
                <h3>Admin</h3>
                <p>Enter the admin password to manage saved courses.</p>
                <input className="admin-pw" type="password" placeholder="Password" value={adminKey}
                  onChange={(e) => setAdminKey(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") adminLogin(); }} />
                {adminMsg && <p className="err">{adminMsg}</p>}
                <button className="primary" onClick={adminLogin}>Log in</button>
                <button className="ghostbtn" onClick={closeAdmin}>Cancel</button>
              </>
            ) : (
              <>
                {stats && (
                  <div className="usage">
                    <div className="usage-h"><h3>Usage</h3><button className="ghostbtn sm" onClick={loadStats}>Refresh</button></div>
                    <div className="usage-grid">
                      <div className="ustat"><b>{stats.totals?.round || 0}</b><span>rounds all-time</span></div>
                      <div className="ustat"><b>{stats.today?.round || 0}</b><span>rounds today</span></div>
                      <div className="ustat"><b>{stats.d7?.round || 0}</b><span>rounds · 7d</span></div>
                      <div className="ustat"><b>{stats.d30?.round || 0}</b><span>rounds · 30d</span></div>
                      <div className="ustat"><b>{stats.totals?.scan || 0}</b><span>cards scanned</span></div>
                      <div className="ustat"><b>{stats.totals?.players || 0}</b><span>player slots</span></div>
                      <div className="ustat"><b>{stats.courses || 0}</b><span>courses saved</span></div>
                    </div>
                    {Array.isArray(stats.daily) && (() => {
                      const last = stats.daily.slice(-14);
                      const max = Math.max(1, ...last.map((d: any) => d.round));
                      return (
                        <div className="usage-chart">
                          <div className="uchart-label">Rounds · last 14 days</div>
                          <div className="uchart-bars">
                            {last.map((d: any) => (
                              <div key={d.day} className="uchart-col" title={`${d.day}: ${d.round}`}>
                                <div className="uchart-bar" style={{ height: `${Math.round((d.round / max) * 100)}%` }} />
                                <span className="uchart-d">{d.day.slice(8)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                    {!statsReset ? (
                      <button className="ghostbtn sm" onClick={() => setStatsReset(true)}>Reset usage stats</button>
                    ) : (
                      <div className="roundrow-del"><span>Reset all usage counts? (Use before launch to clear test data.)</span><button className="delbtn" onClick={resetStats}>Reset</button><button className="ghostbtn sm" onClick={() => setStatsReset(false)}>Cancel</button></div>
                    )}
                  </div>
                )}
                <div className="usage" style={{ marginTop: 14 }}>
                  <div className="usage-h"><h3>OSM course import</h3>{osmJob && osmJob.status !== "running" && <button className="ghostbtn sm" onClick={loadImport}>Refresh</button>}</div>
                  {engineBuild && <p className="hint left" style={{ marginTop: -4, opacity: 0.7 }}>Import engine: backend build {engineBuild}</p>}
                  <p className="hint left">Imports Wisconsin course maps from OpenStreetMap, saved for everyone. Start with a dry run to see what it would import without saving anything.</p>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, margin: "8px 0" }}>
                    <input type="checkbox" checked={osmDry} onChange={(e) => setOsmDry(e.target.checked)} disabled={osmJob?.status === "running"} /> Dry run (don't save)
                  </label>
                  {osmJob?.counts && (
                    <div className="usage-grid">
                      <div className="ustat"><b>{osmJob.counts.discovered || 0}</b><span>found</span></div>
                      <div className="ustat"><b>{osmJob.counts.complete || 0}</b><span>complete</span></div>
                      <div className="ustat"><b>{osmJob.counts.partial || 0}</b><span>partial</span></div>
                      <div className="ustat"><b>{osmJob.counts.boundary || 0}</b><span>boundary only</span></div>
                      <div className="ustat"><b>{osmJob.counts.saved || 0}</b><span>saved</span></div>
                      <div className="ustat"><b>{(osmJob.counts.failed || 0) + (osmJob.counts.skipped || 0)}</b><span>failed/skipped</span></div>
                    </div>
                  )}
                  {osmJob?.cells && <p className="hint left">{osmJob.status}{osmJob.dryRun ? " · DRY RUN" : ""} · cell {Math.min(osmJob.cursor || 0, osmJob.cells.length)}/{osmJob.cells.length}{osmJob.lastMessage ? ` · ${osmJob.lastMessage}` : ""}</p>}
                  {osmJob?.status === "running"
                    ? <button className="delbtn" onClick={stopImport}>Stop import</button>
                    : <button className="primary" onClick={startImport}>{osmDry ? "Start dry run (Wisconsin)" : "Import Wisconsin — save for everyone"}</button>}
                </div>
                <h3>Manage courses</h3>
                <p className="hint left">Tap Delete to remove a bad saved card. This can't be undone.</p>
                {adminMsg && <p className="err">{adminMsg}</p>}
                <div className="adminlist">
                  {adminCourses.length === 0 && <p className="hint left">No saved courses.</p>}
                  {adminCourses.map((c) => (
                    <div className="adminrow" key={c.id}>
                      {editId === c.id ? (
                        <div className="adminedit">
                          <input className="admin-pw" value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="Course name" />
                          <input className="admin-pw" value={editWhere} onChange={(e) => setEditWhere(e.target.value)} placeholder="City, State" />
                          <div className="adminedit-btns">
                            <button className="primary" onClick={saveEdit}>Save</button>
                            <button className="ghostbtn" onClick={() => setEditId("")}>Cancel</button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <input type="checkbox" className="covpick" checked={covSel.includes(c.id)} onChange={() => toggleCovSel(c.id)} aria-label="select for coverage" />
                          <div className="adminrow-info"><b>{c.name}</b>{c.where ? <span> · {c.where}</span> : null}<span className="dim"> · {c.plays}×</span></div>
                          <button className="editbtn" onClick={() => startEdit(c)}>Edit</button>
                          <button className="delbtn" onClick={() => deleteAdminCourse(c.id)}>Delete</button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
                {covSel.length > 0 && <p className="hint left">{covSel.length} selected — coverage will check just these.</p>}
                <button className="ghostbtn" onClick={runCoverage} disabled={covRunning}>{covRunning ? `Checking… ${coverage ? coverage.length : 0}${covTotal ? "/" + covTotal : ""}` : covSel.length ? `Check map for ${covSel.length} selected` : "Check hole-map coverage (all)"}</button>
                {coverage && (
                  <div className="adminlist">
                    {coverage.length === 0 && !covRunning && <p className="hint left">No courses.</p>}
                    {coverage.map((c) => {
                      const ok = c.holesMapped > 0;
                      const partial = ok && c.holesMapped < c.holesExpected;
                      const status = ok ? `✓ ${c.holesMapped}/${c.holesExpected} holes mapped${c.foundRaw != null && c.foundRaw !== c.holesMapped ? ` · ${c.foundRaw} in OSM` : ""}${partial && (c.greens != null || c.tees != null) ? ` · ${c.greens ?? 0} greens, ${c.tees ?? 0} tees` : ""}`
                        : c.source === "no-coords" ? "no location found"
                        : c.mapErr ? `map error: ${c.mapErr}`
                        : "not in OpenStreetMap";
                      return (
                        <div className="adminrow" key={c.id}>
                          <div className="adminrow-info"><b>{c.name}</b>{c.where ? <span> · {c.where}</span> : null}
                            <span className={ok ? "cov-ok" : "cov-no"}> · {status}</span>
                            {c.source === "geocoded" && <span className="dim"> · geocoded</span>}
                            {!ok && c.geo && (c.geo.tried || c.geo.overpass) && (
                              <span className="dim cov-dbg">
                                {(c.geo.tried || []).map((t: any) => `"${t.q}" → ${t.status != null ? t.status : (t.n + " hits" + (t.types && t.types.length ? " [" + t.types.join(", ") + "]" : ""))}`).join("  ·  ")}
                                {c.geo.overpass && `  ·  town ${typeof c.geo.overpass.town === "string" ? c.geo.overpass.town : "ok"}${c.geo.overpass.pick ? `, matched "${c.geo.overpass.pick}"` : `, nearby: ${(c.geo.overpass.nearby || []).join("; ") || "none"}`}`}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                <button className="ghostbtn" onClick={closeAdmin}>Done</button>
              </>
            )}
          </div></div>
        )}
      </div>
    </div>
  );
}
