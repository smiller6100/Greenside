import HomeLink from "../components/ui/HomeLink";
import { useCallback, useEffect, useRef, useState } from "react";
import PaceTvBoard from "../components/PaceTvBoard";
import PublicBoard, { type PublicPayload } from "../components/tournament/PublicBoard";
import TvTourLive from "../components/tv/TvTourLive";
import DisplayLayoutDialog from "../components/tv/DisplayLayoutDialog";
import { fetchTv } from "../lib/org";
import { fetchTvTour, fetchTvBrand } from "../lib/tournamentApi";
import { DEFAULT_LAYOUT, fetchDisplay, parseTvHash, rememberCourse, rememberLayout, storedCourse, storedLayout, useCourseDisplay, type TvLayout } from "../lib/courseDisplay";
import { useSpectLive } from "../lib/useSpectLive";

// F-D — standalone clubhouse display (#/tv/<orgId>/<displayKey>). No staff sign-in: the display key only
// unlocks the public, minimal pace payload (tracking numbers, hole, thru, pace, delay notes). A rotated or
// disabled key stops working on the next refresh.
// WS-T5 — the same key also shows the club's live tournaments that an organizer put on the display (minimal
// public boards, names per the event's privacy setting). The screen rotates: pace board, then each tournament.
// CUP9 — tournament boards stay live over one socket each (no polling); the list of boards is re-read every
// 5 minutes to pick up boards an organizer adds or removes. The pace board is read every 60 s while groups are
// on the course and every 5 minutes when the course is quiet (it was every 30 s). Nothing is read while hidden.
// DISPLAY-B — the COURSE is loaded by itself (useCourseDisplay), independent of every live read above: it is on
// screen with zero groups, stays when the last group finishes, and survives a failed refresh or a dropped socket.
// In the two map layouts the leaderboard column rotates (pace list, then each tournament) beside the course; in
// "leaderboard only" the whole screen rotates as before. The layout is remembered on this device; a link may carry
// one (?v=) for a display that has never chosen.
// GAP3 — PUSH, NOT A FASTER POLL. The display holds one hibernating socket on the club's own object
// (/api/org/<org>/display-live, the display key as a subprotocol). The club is told when a group first goes out (or its
// first shared-location fix arrives) and the socket says "re-read now": the first group of the day appears within
// seconds while the quiet timer stays at 5 minutes. A push on a displayed tournament's socket does the same. Re-reads
// caused by pushes are at least WAKE_GAP_MS apart. Hidden: the socket is closed and nothing is read (useSpectLive).
// The display may also be pointed at one of the club's listed courses (?c= in the link, or chosen on the screen).
const ROTATE_MS = 20000, PACE_ACTIVE_MS = 60000, IDLE_MS = 300000, WAKE_GAP_MS = 5000;
const timing = () => ({ rotate: ROTATE_MS, active: PACE_ACTIVE_MS, idle: IDLE_MS, wakeGap: WAKE_GAP_MS, ...((typeof window !== "undefined" && (window as any).__GS2_TV_TIMING__) || {}) }); // running-app tests only
type Board = PublicPayload & { sid?: string };
export default function ClubTv() {
  const { orgId, key, layout: linkLayout, course: linkCourse } = parseTvHash(location.hash);
  const [courseKey, setCourseKey] = useState<string | null>(() => storedCourse(orgId) || linkCourse);
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");
  const [tours, setTours] = useState<Board[]>([]);
  const [slide, setSlide] = useState(0);
  const [dead, setDead] = useState(false);
  const [layout, setLayout] = useState<TvLayout>(() => storedLayout(orgId) || linkLayout || DEFAULT_LAYOUT);
  const [opts, setOpts] = useState(false);
  const busy = useRef(false);
  const lastRead = useRef(0);
  const wake = useRef<() => void>(() => {});
  const course = useCourseDisplay(orgId, key, !!orgId && !!key && !dead, courseKey);
  const legacy = useRef(false); // an older server without /display: the pace payload alone (no markers)
  const loadPace = useCallback(async () => {
    let r = legacy.current ? await fetchTv(orgId, key) : await fetchDisplay(orgId, key, courseKey);
    if (!r.ok && r.status === 404 && !legacy.current) { legacy.current = true; r = await fetchTv(orgId, key); }
    if (r.ok) { setData(r.data); setErr(""); }
    else if (r.status === 403) { setData(null); setDead(true); setErr("This display link is no longer active. Ask the pro shop for a new one."); }
    else setErr("Can't reach the server right now. The board will refresh automatically.");
    return r;
  }, [orgId, key, courseKey]);
  const loadTours = useCallback(async () => {
    const t = await fetchTvTour(orgId, key);
    if (t.ok) setTours(t.data?.boards || []); else if (t.status === 403) { setTours([]); setDead(true); } // other errors keep the last boards
  }, [orgId, key]);
  const activeRef = useRef(false); activeRef.current = !!data?.rows?.length;
  useEffect(() => {
    if (!orgId || !key) { setErr("This display link is incomplete. Create a new one in Course management, Clubhouse."); return; }
    let live = true, pT: any = null, tT: any = null; const T = timing();
    const vis = () => document.visibilityState !== "hidden";
    const pace = async () => { if (!live) return; clearTimeout(pT); if (vis() && !busy.current) { busy.current = true; try { await loadPace(); lastRead.current = Date.now(); } finally { busy.current = false; } } if (live) pT = setTimeout(pace, activeRef.current ? T.active : T.idle); };
    const list = async () => { if (!live) return; if (vis()) await loadTours(); if (live) tT = setTimeout(list, T.idle); };
    // no reads while the display tab is hidden; catch up at once when it is shown again
    const onVis = () => { if (vis()) { clearTimeout(pT); clearTimeout(tT); void pace(); void list(); } };
    // GAP3 — a push: re-read the overlay now (never while hidden, never more often than the gap; a push that lands
    // inside the gap is served by one trailing read).
    let wT: any = null;
    wake.current = () => {
      if (!live || !vis()) return;
      const wait = Math.max(0, T.wakeGap - (Date.now() - lastRead.current));
      clearTimeout(wT); wT = setTimeout(() => { if (live && vis()) void pace(); }, wait);
    };
    void pace(); void list();
    document.addEventListener("visibilitychange", onVis);
    return () => { live = false; wake.current = () => {}; clearTimeout(pT); clearTimeout(tT); clearTimeout(wT); document.removeEventListener("visibilitychange", onVis); };
  }, [orgId, key, loadPace, loadTours]);
  // the club's push socket: the first frame after (re)connecting is only a greeting, every later one is a nudge
  const seenN = useRef<number | null>(null);
  const push = useSpectLive<{ n: number }>({
    path: orgId && key && !dead ? `/api/org/${encodeURIComponent(orgId)}/display-live` : null,
    protocols: () => ["gs2-spect.1", "k." + key],
    onData: (d) => { const n = Number(d?.n) || 0; if (seenN.current != null && n > seenN.current) wake.current(); else if (n === 0 && seenN.current != null) wake.current(); /* reconnected: catch up once */ seenN.current = n; },
    refresh: async () => {}, pollMs: 0, stop: dead || !orgId || !key,
    onBye: (why) => { if (why === "revoked") { setDead(true); setTours([]); void loadPace(); } },
  });
  const onBoard = useCallback((sid: string, d: PublicPayload) => { setTours((ts) => ts.map((b) => (b.sid === sid ? { ...d, sid } : b))); if (!activeRef.current) wake.current(); /* GAP3: a tournament board moved while the pace list is quiet */ }, []);
  const onGone = useCallback((sid: string, why: string) => {
    if (why === "revoked") { setDead(true); setTours([]); void loadPace(); return; }
    setTours((ts) => ts.filter((b) => b.sid !== sid)); // display turned off for that event, or it ended
  }, [loadPace]);
  const shown = dead ? [] : tours;
  // GAP3 — branding of the displayed tournaments: read when the SET of boards changes (not on every board update)
  const [brands, setBrands] = useState<Record<string, any>>({});
  const sids = shown.map((b) => b.sid || "").filter(Boolean).sort().join(",");
  useEffect(() => { if (!sids || !orgId || !key) { setBrands({}); return; } let live = true; void fetchTvBrand(orgId, key).then((b) => { if (live) setBrands(b); }); return () => { live = false; }; }, [sids, orgId, key]);
  const brandOf = (b: Board | null) => (b && b.sid ? brands[b.sid] || null : null);
  const mapped = !dead && course.data?.state === "mapped";
  // "Course only" shows the course and nothing else: nothing rotates.
  const slides = err && !data ? 1 : mapped && layout === "map" ? 1 : 1 + shown.length;
  useEffect(() => { if (slides < 2) { setSlide(0); return; } const id = setInterval(() => setSlide((s) => (s + 1) % slides), timing().rotate); return () => clearInterval(id); }, [slides]);
  const tour = slide > 0 ? shown[slide - 1] : null;
  const beside = mapped && layout !== "board"; // the course stays; only the leaderboard column changes
  const applyChoice = (l: TvLayout, c?: string | null) => { setLayout(l); rememberLayout(orgId, l); if (c !== undefined) { setCourseKey(c); rememberCourse(orgId, c); } };
  const goFull = () => { try { const el: any = document.documentElement; if (!document.fullscreenElement && el.requestFullscreen) void el.requestFullscreen().catch(() => { /* a TV browser may refuse: the page already fills the window */ }); } catch { /* */ } };
  return (
    <div className="cm pz-tvscreen" data-push={push.status}>
      {shown.map((b) => b.sid ? <TvTourLive key={b.sid} orgId={orgId} dkey={key} sid={b.sid} stop={dead || !!(b as any).official} onData={onBoard} onGone={onGone} refresh={loadTours} /> : null)}
      {tour && !beside ? <div className="t5-tvslide"><PublicBoard d={tour} tv max={14} brand={brandOf(tour)} /></div>
        : <PaceTvBoard data={data} error={err} errorAction={dead ? <HomeLink /> : undefined} full course={dead ? null : course.data} layout={layout} onOptions={dead ? undefined : () => setOpts(true)}
            slide={tour ? <div className="t5-tvslide dsp-slide"><PublicBoard d={tour} tv max={12} brand={brandOf(tour)} /></div> : undefined} />}
      {slides > 1 && <div className="t5-tvdots" aria-hidden="true">{Array.from({ length: slides }, (_, i) => <span key={i} className={i === slide ? "on" : ""} />)}</div>}
      {opts && <DisplayLayoutDialog value={layout} mapped={!!mapped} startLabel="Show full screen" onClose={() => setOpts(false)}
        courses={course.data?.courses} course={course.data?.course?.id || null}
        onChange={applyChoice} /* this display is already showing: a choice takes effect, and is kept, as it is made */
        onStart={(l, c) => { applyChoice(l, c); setOpts(false); goFull(); }} />}
    </div>
  );
}
