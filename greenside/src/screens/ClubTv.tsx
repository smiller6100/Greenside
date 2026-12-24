import { useCallback, useEffect, useRef, useState } from "react";
import PaceTvBoard from "../components/PaceTvBoard";
import PublicBoard, { type PublicPayload } from "../components/tournament/PublicBoard";
import TvTourLive from "../components/tv/TvTourLive";
import DisplayLayoutDialog from "../components/tv/DisplayLayoutDialog";
import { fetchTv } from "../lib/org";
import { fetchTvTour } from "../lib/tournamentApi";
import { DEFAULT_LAYOUT, fetchDisplay, parseTvHash, rememberLayout, storedLayout, useCourseDisplay, type TvLayout } from "../lib/courseDisplay";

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
const ROTATE_MS = 20000, PACE_ACTIVE_MS = 60000, IDLE_MS = 300000;
type Board = PublicPayload & { sid?: string };
export default function ClubTv() {
  const { orgId, key, layout: linkLayout } = parseTvHash(location.hash);
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");
  const [tours, setTours] = useState<Board[]>([]);
  const [slide, setSlide] = useState(0);
  const [dead, setDead] = useState(false);
  const [layout, setLayout] = useState<TvLayout>(() => storedLayout(orgId) || linkLayout || DEFAULT_LAYOUT);
  const [opts, setOpts] = useState(false);
  const busy = useRef(false);
  const course = useCourseDisplay(orgId, key, !!orgId && !!key && !dead);
  const legacy = useRef(false); // an older server without /display: the pace payload alone (no markers)
  const loadPace = useCallback(async () => {
    let r = legacy.current ? await fetchTv(orgId, key) : await fetchDisplay(orgId, key);
    if (!r.ok && r.status === 404 && !legacy.current) { legacy.current = true; r = await fetchTv(orgId, key); }
    if (r.ok) { setData(r.data); setErr(""); }
    else if (r.status === 403) { setData(null); setDead(true); setErr("This display link is no longer active. Ask the pro shop for a new one."); }
    else setErr("Can't reach the server right now. The board will refresh automatically.");
    return r;
  }, [orgId, key]);
  const loadTours = useCallback(async () => {
    const t = await fetchTvTour(orgId, key);
    if (t.ok) setTours(t.data?.boards || []); else if (t.status === 403) { setTours([]); setDead(true); } // other errors keep the last boards
  }, [orgId, key]);
  const activeRef = useRef(false); activeRef.current = !!data?.rows?.length;
  useEffect(() => {
    if (!orgId || !key) { setErr("This display link is incomplete. Create a new one in Course management, Clubhouse."); return; }
    let live = true, pT: any = null, tT: any = null;
    const vis = () => document.visibilityState !== "hidden";
    const pace = async () => { if (!live) return; if (vis() && !busy.current) { busy.current = true; try { await loadPace(); } finally { busy.current = false; } } if (live) pT = setTimeout(pace, activeRef.current ? PACE_ACTIVE_MS : IDLE_MS); };
    const list = async () => { if (!live) return; if (vis()) await loadTours(); if (live) tT = setTimeout(list, IDLE_MS); };
    // no reads while the display tab is hidden; catch up at once when it is shown again
    const onVis = () => { if (vis()) { clearTimeout(pT); clearTimeout(tT); void pace(); void list(); } };
    void pace(); void list();
    document.addEventListener("visibilitychange", onVis);
    return () => { live = false; clearTimeout(pT); clearTimeout(tT); document.removeEventListener("visibilitychange", onVis); };
  }, [orgId, key, loadPace, loadTours]);
  const onBoard = useCallback((sid: string, d: PublicPayload) => setTours((ts) => ts.map((b) => (b.sid === sid ? { ...d, sid } : b))), []);
  const onGone = useCallback((sid: string, why: string) => {
    if (why === "revoked") { setDead(true); setTours([]); void loadPace(); return; }
    setTours((ts) => ts.filter((b) => b.sid !== sid)); // display turned off for that event, or it ended
  }, [loadPace]);
  const shown = dead ? [] : tours;
  const mapped = !dead && course.data?.state === "mapped";
  // "Course only" shows the course and nothing else: nothing rotates.
  const slides = err && !data ? 1 : mapped && layout === "map" ? 1 : 1 + shown.length;
  useEffect(() => { if (slides < 2) { setSlide(0); return; } const id = setInterval(() => setSlide((s) => (s + 1) % slides), ROTATE_MS); return () => clearInterval(id); }, [slides]);
  const tour = slide > 0 ? shown[slide - 1] : null;
  const beside = mapped && layout !== "board"; // the course stays; only the leaderboard column changes
  const goFull = () => { try { const el: any = document.documentElement; if (!document.fullscreenElement && el.requestFullscreen) void el.requestFullscreen().catch(() => { /* a TV browser may refuse: the page already fills the window */ }); } catch { /* */ } };
  return (
    <div className="cm pz-tvscreen">
      {shown.map((b) => b.sid ? <TvTourLive key={b.sid} orgId={orgId} dkey={key} sid={b.sid} stop={dead || !!(b as any).official} onData={onBoard} onGone={onGone} refresh={loadTours} /> : null)}
      {tour && !beside ? <div className="t5-tvslide"><PublicBoard d={tour} tv max={14} /></div>
        : <PaceTvBoard data={data} error={err} full course={dead ? null : course.data} layout={layout} onOptions={dead ? undefined : () => setOpts(true)}
            slide={tour ? <div className="t5-tvslide dsp-slide"><PublicBoard d={tour} tv max={12} /></div> : undefined} />}
      {slides > 1 && <div className="t5-tvdots" aria-hidden="true">{Array.from({ length: slides }, (_, i) => <span key={i} className={i === slide ? "on" : ""} />)}</div>}
      {opts && <DisplayLayoutDialog value={layout} mapped={!!mapped} startLabel="Show full screen" onClose={() => setOpts(false)}
        onStart={(l) => { setLayout(l); rememberLayout(orgId, l); setOpts(false); goFull(); }} />}
    </div>
  );
}
