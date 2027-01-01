// R-SHARED-1 (S3/S4) — THE personal hole experience. One component renders the hole view for everyday golf,
// outings and leagues (Round.tsx), tournaments (which play through Round.tsx) and the Ryder Cup (Cup.tsx
// MatchView). It owns, identically for every format: the satellite map + framing (HoleMapGL, one layout),
// progressive two-point mapping, hole navigation + GPS hole suggestion, the GPS control + readout, front/
// center/back distances, the dragged target, the club recommendation from My Bag (shared eligibility rule),
// shot tracking, the score + putts/fairway dock, the gear menu, units, offline geometry, map attribution and
// the yardage diagnostics (gear menu "About distances and shots" — never a persistent disclaimer). A format plugs in ONLY through its HoleFormatAdapter (rules + permissions).
import { diagramCredit } from "../../lib/diagramCredit";
import { lazy, Suspense, useState, useEffect, useRef } from "react";
import { useOverlay } from "../../lib/overlay9"; // MODAL9
import { CloudSun, MessageSquareWarning, MapPin, Target, X, RefreshCw, Info, Radius } from "lucide-react";
import HoleMap from "../HoleMap";
import GsLoading from "../GsLoading"; // LOAD9
import ShotTracker from "../ShotTracker";
import { useHoleExperience, clubRecEligible } from "../../lib/useHoleExperience";
import { useCourseWeather } from "../../lib/useCourseWeather";
import { ADVICE_OFF_NOTE } from "../../lib/adviceRule";
import { geometryIntegrity } from "../../lib/holeNav";
import { associateTee, holeForTee } from "../../lib/teeAssoc";
import { dispDist, dispUnit, courseChrome } from "../../lib/prefs";
import { awayFromCourse, awayText } from "../../lib/courseRange"; import TrackShot from "./TrackShot";
import { guessLie } from "../../lib/caddie"; import { GOOD_GPS_M, type Aim } from "../../lib/shotRules"; import { isCurrentFix } from "../../lib/gpsPolicy"; // P16-B
import { noteShotEnv, parseShotKey, signedIn } from "../../lib/shotStore";
import { useHoleShots } from "./useHoleShots";
import { dayOf, holeToday, nextEnd, saidToday } from "../../lib/courseToday"; import TodayNote, { useTodayNote } from "./TodayNote"; // P18
import { useFocusReturn, useFillViewportGuard } from "./useHoleViewport";
import type { HoleFormatAdapter, CardHole } from "./types";
import { cardYards, type HoleGeometry } from "./useHoleGeometry";
import { openReport } from "../../lib/diag"; // P16
import type { HoleNavState } from "./useHoleNav";
import type { HoleGps } from "./useHoleGps";

const HoleMapGL = lazy(() => import("../HoleMapGL"));

const ABOUT = "About distances and shots";
const IOS = (() => { try { return CSS.supports("-webkit-touch-callout", "none"); } catch { return false; } })(); // a property only iOS and iPadOS have

export interface HoleExperienceProps {
  adapter: HoleFormatAdapter;
  hole: CardHole;
  nav: HoleNavState;
  geometry: HoleGeometry;
  gps: HoleGps;
  shotsKey: string;                       // identity-scoped shot storage key (format-supplied; unchanged keys)
  shotsEnv?: "prod" | "test" | null; shotsCup?: string; // what the round says it is (null = it did not say); the Cup a match belongs to
  satView?: boolean;                      // false = the vector diagram ("nomap" testing presentation)
  captureAllowed?: boolean;               // may this viewer bank geometry to the shared course map (trusted coords)
  gpsToggle?: () => void;                 // format wrapper (e.g. everyday also stops location sharing)
  locating?: boolean;                     // the format is still resolving the course location
  courseName?: string;
  teeName?: string | null;                // the scorecard's tee set, when known (yardage semantics)
  allTees?: { name: string; yards: number | null }[] | null; // WS-G: every card tee's yardage for THIS hole, when known
  others?: { lat: number; lng: number; name: string; color: string }[];  // diagram: partners sharing position
  // PERF8 — kept mounted but off screen (the Round's Scorecard sub-view is showing). The map, its camera and the
  // selected golfer survive the Hole <-> Scorecard switch instead of being torn down and rebuilt; while parked the
  // root drops the .hx class so the full-height playing-view layout (:has(.hx .glmap)) doesn't apply.
  pageBelow?: boolean;   // the page shows its own header and score cards (the map is slow or missing): the loader stays in the page
  parked?: boolean;
}

export default function HoleExperience(p: HoleExperienceProps) {
  const { adapter: a, hole, nav, geometry: geo, gps: g } = p;
  const satView = p.satView !== false;
  const [infoOpen, setInfoOpen] = useState(false);
  useEffect(() => { setInfoOpen(false); }, [hole.num]);
  // WS-A2 — closing the yardage info or shot tracking returns focus to what opened it (the gear button when the
  // menu item is gone); the fixed-height playing view snaps back after the keyboard / rotation / toolbar changes.
  const gearBtn = () => document.querySelector(".hx .glmap-gearbtn");
  useFocusReturn(infoOpen, gearBtn);
  useFillViewportGuard(satView && !p.parked);
  const gps = g.gps;
  // ONE authoritative source of the viewer's bag + club-tip preference; ONE eligibility rule for every format.
  const { bag: myBag, clubRecOn, toggleClubRec, arcsOn, toggleArcs } = useHoleExperience();
  const recOn = clubRecEligible({ clubRecOn, restricted: a.adviceRestricted });
  const sky = useCourseWeather(geo.lat, geo.lng, recOn && !p.parked);
  // P16-B — the round's own word on whether it is a real one: a test-course round's shots never count (src/lib/shotStore.ts).
  useEffect(() => { const d = parseShotKey(p.shotsKey.replace(/^gs:t/, "gs:")); if (d) noteShotEnv(d.round, p.shotsEnv || null, p.shotsCup); }, [p.shotsKey, p.shotsEnv, p.shotsCup]);
  const shots = useHoleShots(p.shotsKey, myBag);
  useFocusReturn(!!shots.open, gearBtn);
  useEffect(() => { shots.say(""); }, [hole.num]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleGps = p.gpsToggle || g.toggle;
  const gpsErr = g.gpsErr || geo.saveMsg;
  const holeMap = geo.holeMap;
  // Miles from the course (at home, on the way there) the golfer's position is right but is no place to measure a golf hole from. `here` is their
  // position for everything on the hole: null then, so the distances, the club, the hazards, the arcs and the aim all go back to the mapped tee together.
  const away = awayFromCourse(gps, holeMap?.available ? holeMap.holes : null), here = away != null ? null : gps;
  const lat = geo.lat, lng = geo.lng;
  // P12R3 (review) — the scorecard's distances in YARDS whatever unit the card is recorded in (a metric card recorded
  // as metres is converted once, here), so "Card N" shows the right number in either display unit and every
  // comparison with the mapped lengths is yards against yards.
  const cardYds = cardYards(hole.yards, geo.cardUnit || "yd");
  const navProp = { num: hole.num, par: hole.par, yards: hole.yards, si: hole.si, onPrev: nav.prev, onNext: nav.next, canPrev: nav.canPrev, canNext: nav.canNext, standing: a.standing };
  const filled = useRef(false), [dark, setDark] = useState(false); useEffect(() => { if (filled.current !== dark) setDark(filled.current); }); useEffect(() => { if (!dark) return; courseChrome(true); return () => courseChrome(false); }, [dark]);
  // `fill`: the course (or its loader) has the whole screen, with every control floating over it (src/p16_course.css).
  const wrap = (body: React.ReactNode, extra?: React.ReactNode, fill?: boolean) => (
    <div ref={(e) => { filled.current = !!e && !!fill && !p.parked; }} className={p.parked ? "hx-parked" : "hx"} data-format={a.kind} data-fill={fill || undefined} hidden={p.parked || undefined}>
      {/* the top edge of the screen: what iOS colours its status bar from (src/p16_course.css) */}
      {fill && !p.parked && <><div className={"hx-edge" + (IOS ? " ios" : "")} aria-hidden /><div className="hx-shade" aria-hidden /></>}
      {body}
      {extra}
    </div>
  );
  const scoringBelow = a.noMapScoring ? <div className="hx-nomap-score">{a.noMapScoring}</div> : null;

  // ---- Loading / failure states (honest, localized; scoring is never blocked) ----
  // MODAL9 (hooks stay above every early return) — the two in-map popovers are non-modal (the map stays usable) but share the close contract: 44px X,
  // Escape for the topmost overlay only, Back closes them instead of leaving the round. Nothing is recorded on close.
  const aims = useRef<{ num: number; key: string; l: Aim[] }>({ num: 0, key: "", l: [] }); // B4: as `stood`, in memory, for the shots of this hole
  const stood = useRef<{ num: number; ll: number[]; acc: number } | null>(null); // P16-B: held in memory only, for the shot they choose to mark
  const infoRef = useRef<HTMLDivElement>(null);
  useOverlay({ open: infoOpen && satView, onClose: () => setInfoOpen(false), panel: infoRef, lockScroll: false, trapFocus: false });
  useEffect(() => { geo.freshen(); }, [hole.num]); // eslint-disable-line react-hooks/exhaustive-deps -- a pin moved since the last hole
  const [, setEnded] = useState(0), ends = nextEnd(holeMap?.today, Date.now()); useEffect(() => { if (ends == null) return; const t = setTimeout(() => setEnded((x) => x + 1), Math.min(ends - Date.now() + 50, 2 ** 31 - 1)); return () => clearTimeout(t); }, [ends]); // what ends leaves an open screen at that moment
  const now = Date.now(), words = useTodayNote(saidToday(holeMap?.today, now)), noMapNote = words.open ? <TodayNote text={words.text} onClose={words.close} /> : null;
  if (p.locating && (lat == null || lng == null)) return wrap(<div className="holemap-empty"><span className="spin sm" /> Finding {p.courseName || "this course"} on the map…</div>, scoringBelow);
  // LOAD9 — the satellite view reserves the map's frame with the shared branded loader while the course geometry
  // arrives (no header/cards that then vanish); the diagram presentation keeps its compact line.
  if (holeMap == null) { const full = satView && !p.pageBelow; return wrap(satView ? <div className="gsl-holewait"><GsLoading inline label="Loading hole" timeoutMs={0} /></div> : <div className="holemap-empty"><span className="spin sm" /> Loading the hole map…</div>, full ? null : scoringBelow, full); }
  if (holeMap.retry) return wrap(
    <div className="holemap-empty">
      Couldn't load the hole map — the map service is slow right now.
      <button className="hm-maplink" onClick={geo.reload}><RefreshCw size={13} /> Try again</button>
    </div>, scoringBelow);

  // P12 §2 — the map for this course is under review (its holes did not match this scorecard): scoring is untouched,
  // no distances are shown, and the golfer is not asked to map our database mid-round.
  if (holeMap.withheld) return wrap(<div className="holemap-empty" data-testid="map-withheld" data-why={holeMap.why || "unvalidated"}>No hole map for this course yet. Scoring works as normal.{noMapNote}</div>, scoringBelow);

  // P12R §1 — this one hole's map does not match its scorecard row (the rest of the course may be fine): no distances
  // for it, no request to fix it, scoring as normal.
  if (geo.held.has(hole.num)) return wrap(<div className="holemap-empty" data-testid="hole-withheld">The map for hole {hole.num} is being checked, so its distances are hidden for now. Scoring works as normal.{noMapNote}</div>, scoringBelow);

  const drawn = geo.find(hole.num), day = drawn ? dayOf(drawn, holeMap.holes, holeMap.today, now) : null, found = drawn ? holeToday(drawn, day) : drawn; // the hole as it is played today (a copy)
  const playable = found && Array.isArray(found.greenC) ? found : null;   // playable once it has a green
  const coordsOk = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);
  const captureOk = (p.captureAllowed ?? true) && coordsOk;
  // P12R3 — golfers are never responsible for repairing course geometry. A hole (or a course) with nothing to play
  // from shows one discreet line and scoring carries on; the server has already filed the problem for the course-data
  // administrators. Placing a personal pin is optional and stays one tap away; it is never the default screen.
  const capture = !playable && captureOk && geo.pinning.has(hole.num);
  if (!playable && !capture) {
    return wrap(
      <div className="holemap-empty hm-nodist" data-testid="no-distances">
        {holeMap?.available ? `Distances aren't available for hole ${hole.num} yet.` : "Distances aren't available for this course yet."} Scoring works as normal.
        {captureOk ? <button className="hm-maplink hm-pinlink" onClick={() => geo.unskip(hole.num)}><MapPin size={13} /> Add my own pin (optional)</button> : null}
        {noMapNote}
      </div>, scoringBelow);
  }
  const seedTee = found && Array.isArray(found.tee) ? found.tee : null;
  // WS-G — tee-specific origin. A course-QA-verified tee box for the selected tee (or, with full rank evidence,
  // a probable one) moves the measuring origin to that MAPPED box; otherwise the hole line start stays and the
  // caption remains "≈ mapped tee". Never a coordinate computed from a yardage.
  const teeA = playable && !day?.tee ? associateTee({ mapHole: playable, card: { num: hole.num, par: hole.par, yards: cardYds }, tee: p.teeName || null, allTees: p.allTees || null }) : null;
  const teeHole = playable && teeA && teeA.origin ? holeForTee(playable, teeA) : playable;
  const hm = teeHole || found || { ref: hole.num, par: hole.par, line: seedTee ? [seedTee, seedTee] : [], tee: seedTee, green: null, greenC: null, fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: 0, endpoints: { tee: !!seedTee, green: false } };
  const hasHole = !!playable;

  // Yardage semantics: the card is the selected tee set's official yardage; the map's distances are straight
  // lines measured live from the golfer (GPS) or from the mapped tee point (start of the mapped hole line,
  // usually the back tee). OWNER-3: a material disagreement is NOT a persistent disclaimer on the playing
  // surface any more — the distance caption says "Approx. · mapped tee" (honest, one word), and the detailed
  // card-vs-map diagnostics live behind "About distances and shots" in the gear menu. Never auto-corrects.
  const geoRow = holeMap?.available && Array.isArray(holeMap.holes)
    ? geometryIntegrity([{ num: hole.num, par: hole.par, yards: cardYds, si: hole.si }], holeMap.holes)[0] : null;
  const assocOn = !!(teeA && teeA.origin);
  const conflict = !assocOn && !day?.tee && geoRow?.status === "conflicting" && geoRow.mappedYds != null && geoRow.cardYds != null;
  const teeCaption = day?.tee ? "Temporary tee" : assocOn ? teeA!.label : null;
  const yardInfo = (
    <div className="hx-info" role="dialog" aria-label={ABOUT} ref={infoRef}>
      <div className="hx-info-hd"><span>{ABOUT}</span><button onClick={() => setInfoOpen(false)} aria-label="Close"><X size={18} /></button></div>
      <p><b data-testid="hx-card-dist">Card {dispDist(cardYds)} {dispUnit()}</b>{p.teeName ? ` — ${p.teeName} tees` : " — the scorecard's tee set"}. That's the official hole length.</p>
      <p>Map distances (B / C / F) are straight lines measured live <b>from you</b> once GPS is on, or from the mapped tee before that.</p>
      {assocOn
        ? <p className="hx-yardinfo">{teeA!.status === "verified" ? <>Before GPS, distances are measured from the <b>{p.teeName} tee box</b> confirmed for this hole (≈{dispDist(teeA!.originYds as number)} {dispUnit()} to the green).</> : <>Before GPS, distances are measured from the mapped box that best fits the <b>{p.teeName}</b> card (≈{dispDist(teeA!.originYds as number)} {dispUnit()}); not yet confirmed, so marked <b>≈</b>.</>}</p>
        : conflict
        ? <p className="hx-yardinfo">The mapped tee here measures <b>≈{dispDist(geoRow!.mappedYds as number)} {dispUnit()}</b> to the green — usually the back tee, so before GPS the numbers are marked <b>Approx.</b></p>
        : <p>The mapped hole agrees with the card.</p>}
      {away != null && <p data-testid="hx-away">You are about <b>{awayText(away)}</b> from this course, so everything is measured from the mapped tee. It switches to your position when you get there.</p>}
      <p data-testid="hx-shots"><b>Track Shot</b> marks where your ball is with GPS and builds your club distances. {signedIn() ? "Shots save to your account. Only you see them." : "Shots stay on this phone."}{a.shotsNote ? ` ${a.shotsNote}` : ""}</p>
    </div>
  );
  const holeShots = shots.shots[hole.num] || [];
  // P16-B — a drive is measured from where the golfer really played it: the spot on the tee where GPS last had them, else the
  // mapped box of their own tee. The start of the mapped hole is often another tee: shown as approximate, never learned from.
  const lieAt = (ll: [number, number], accM: number | null) => { const g = playable ? guessLie(ll, accM != null ? accM * 1.0936 : null, hm as any) : null; return g && g.sure && g.lie !== "unknown" ? g.lie : null; };
  if (here && gps && playable && !holeShots.length && gps.acc != null && gps.acc <= GOOD_GPS_M && isCurrentFix({ accM: gps.acc, ts: gps.ts }, Date.now()) && guessLie([gps.lat, gps.lng], gps.acc * 1.0936, hm as any).lie === "tee") stood.current = { num: hole.num, ll: [gps.lat, gps.lng], acc: gps.acc };
  const onTee = stood.current && stood.current.num === hole.num ? stood.current : null, mapTee = (hm as any)?.tee || null;
  const start = onTee ? { ll: onTee.ll, from: "stood" as const, acc: onTee.acc } : mapTee ? { ll: mapTee, from: assocOn ? "box" as const : "map" as const } : null;
  // B4 — a target counts as an aim only with a good, current fix of the golfer who set it; which shot it was for is decided when that shot is marked.
  const onAimed = (t: [number, number]) => { if (!here || !gps || gps.acc == null || gps.acc > GOOD_GPS_M || !isCurrentFix({ accM: gps.acc, ts: gps.ts }, Date.now())) return; const k = aims.current; if (k.num !== hole.num || k.key !== p.shotsKey) { k.num = hole.num; k.key = p.shotsKey; k.l = []; } k.l = [...k.l, { ll: [t[1], t[0]] as [number, number], at: [gps.lat, gps.lng] as [number, number] }].slice(-12); };
  const mark = () => away != null ? shots.refuse(`You are ${awayText(away)} from this course. Shots can be marked there.`) : shots.mark(hole.num, gps, start, lieAt, aims.current.num === hole.num && aims.current.key === p.shotsKey ? aims.current.l : []);
  const undo = () => shots.undo(hole.num);
  const toolsMenu = (
    <>
      <button className={gps ? "on" : ""} onClick={toggleGps}><MapPin size={16} />{gps ? "Stop GPS tracking" : gpsErr === "locating" ? "Locating…" : "Show my distance"}</button>
      {a.menuExtras}
      {satView && playable && <button role="switch" aria-checked={arcsOn} data-testid="arcs-toggle" onClick={toggleArcs}><Radius size={16} />Distance arcs<i className={"gm-sw" + (arcsOn ? " on" : "")} aria-hidden /></button>}
      {words.text && !words.open && <button data-testid="today-show" onClick={words.show}><CloudSun size={16} />Course today</button>}
      <button onClick={() => setInfoOpen(true)}><Info size={16} />{ABOUT}</button>
      {a.adviceRestricted ? <p className="gm-note" data-testid="advice-off">{ADVICE_OFF_NOTE}</p>
        : <button className={clubRecOn ? "on" : ""} aria-pressed={clubRecOn} onClick={toggleClubRec}><Target size={16} />{clubRecOn ? "Turn off Smart Caddie" : "Turn on Smart Caddie"}</button>}
      {gps && <button className={shots.open ? "on" : ""} onClick={() => shots.setOpen((o) => !o)}><Target size={16} />{shots.open ? "Hide shot tracking" : "Track my shots"}{holeShots.length > 0 ? ` · ${holeShots.length}` : ""}</button>}
      <button data-testid="hx-report" onClick={openReport}><MessageSquareWarning size={16} />Report an issue</button>
    </>
  );
  const tray = (<>
    <TodayNote closed={!!day?.closed} hole={hole.num} text={words.open ? words.text : ""} onClose={words.close} />
    {gpsErr && gpsErr !== "locating" && <div className="loc-err oc-note">{gpsErr}</div>}
    {holeMap?.offline && <div className="hm-offline oc-note" role="status"><MapPin size={12} aria-hidden /> Offline: this course's saved map. Distances still work from GPS.</div>}
    {a.tray}
    {a.readOnlyNote && !a.canScore && <div className="hx-ro oc-note">{a.readOnlyNote}</div>}
  </>);
  const fallback = <div className="gsl-holewait"><GsLoading inline label="Loading hole" timeoutMs={0} /></div>;   // LOAD9 — map code arriving

  return wrap(
    <div className="holemap-wrap">
      {capture
        ? <Suspense fallback={fallback}><HoleMapGL key={`h${hole.num}-c`} hole={hm as any} me={gps}
            capture center={[lat as number, lng as number]} saving={geo.saving} expectedYards={cardYds}
            onSaveHole={(ends) => geo.saveHole(hole.num, hole.par, ends)}
            onSkip={() => geo.skip(hole.num)} nav={navProp} /></Suspense>
        : satView
          ? <Suspense fallback={fallback}><HoleMapGL key="holemap-sat" hole={hm as any} pin={day?.pin?.at || null} tempGreen={!!day?.green} me={here} away={away != null ? awayText(away) : null} saving={geo.saving}
              nav={navProp}
              track={a.track}
              players={a.players}
              pops={a.pops}
              selectableScoreTarget={a.selectableScoreTarget}
              caddie={recOn ? { bag: myBag, wx: sky.wx, myWind: sky.manual, onOff: toggleClubRec } : null}
              distLabel={g.modeLabel} distReliable={g.reliable} distApprox={conflict || teeA?.status === "probable"} teeCaption={teeCaption}
              trackFor={a.trackFor}
              menu={toolsMenu}
              tray={tray} onAimed={onAimed} arcs={arcsOn}
              shot={gps && shots.open ? <TrackShot hole={hole.num} clubs={shots.clubs} selected={shots.sel} onSelect={shots.setSel} shots={holeShots} onMark={mark} onUndo={undo} onClose={() => shots.setOpen(false)} /> : null}
              onAdjust={a.canScore ? a.onAdjust : undefined}
              onScorePar={a.canScore ? a.onScorePar : undefined}
              scorePending={a.scorePending} /></Suspense>
          : <HoleMap hole={hm as any} me={here} others={p.others} weather={recOn && sky.wx && sky.wx.windMph != null && sky.wx.windDir != null && sky.wx.tempF != null ? { tempF: sky.wx.tempF, windMph: sky.wx.windMph, windDir: sky.wx.windDir, gustMph: sky.wx.gustMph ?? 0 } : undefined} shots={holeShots} />}
      {infoOpen && !capture && satView && yardInfo}
      {/* B-4 — GPS hole suggestion. Advisory only; tap to jump or dismiss (never re-offered this round). */}
      {nav.suggestion != null && !capture && (
        <div className={`holenav-suggest ${satView ? "sat" : ""}`} role="status">
          <MapPin size={15} />
          <span>You're on <b>Hole {nav.suggestion}</b></span>
          <button className="hns-go" onClick={() => nav.goTo(nav.suggestion as number)}>Go</button>
          <button className="hns-x" aria-label="dismiss" onClick={() => nav.dismiss(nav.suggestion as number)}><X size={14} /></button>
        </div>
      )}
      {satView && shots.msg && !capture && (
        <div className="shot-say oc-note" role="status" data-testid="shot-say">{shots.msg}</div>
      )}
      {hasHole && !capture && !satView && (<>
        {holeMap?.offline && <div className="hm-note hm-offline"><MapPin size={12} /> Offline — showing this course's saved map. Distances still work from GPS.</div>}
        {conflict && <div className="hm-note hx-approx">Map distances are approximate here (mapped tee ≈{dispDist(geoRow!.mappedYds as number)} {dispUnit()} vs card {dispDist(cardYds)}).</div>}
        <div className="holemap-legend">
          <span className="lg lg-t">Tee</span><span className="lg lg-f">Fairway</span>
          <span className="lg lg-r">Rough</span><span className="lg lg-g">Green</span>
          <span className="lg lg-b">Bunker</span><span className="lg lg-w">Water</span>
        </div>
        <button className={`locbtn ${gps ? "on" : ""}`} onClick={toggleGps}>
          <MapPin size={15} />{gps ? "Stop tracking" : gpsErr === "locating" ? "Locating…" : "Show my distance"}
        </button>
        {away != null && <div className="hm-note" data-testid="diagram-away">You are {awayText(away)} away. Distances are from the mapped tee.</div>}
        {gps && <div className={`gps-acc ${g.accState}`}>{g.modeLabel}{gps.acc != null && g.mode !== "last-known" ? ` · ±${Math.round(gps.acc)}m` : ""}</div>}
        {a.diagramExtras}
        {gpsErr && gpsErr !== "locating" && <div className="loc-err">{gpsErr}</div>}
        {(p.others?.length || 0) > 0 && <div className="hm-note">{p.others!.length} other{p.others!.length > 1 ? "s" : ""} sharing position live</div>}
        {gps && (
          <div className="shots">
            <button className="shots-toggle" onClick={() => shots.setOpen((o) => !o)}>
              <Target size={15} /> {shots.open ? "Hide shot tracking" : "Track my shots"}{holeShots.length > 0 ? ` · ${holeShots.length}` : ""}
            </button>
            {shots.open && (
              <div className="shots-body">
                {/* B5 — shot tracking uses the golfer's own My Bag clubs when configured; the marked distance is a
                    MEASURED displacement, kept separate from the bag's entered carry. */}
                <ShotTracker clubs={shots.clubs} selected={shots.sel} onSelect={shots.setSel} shots={holeShots} onMark={mark} onUndo={undo} note={shots.msg} />
                <div className="hm-note">{a.shotsNote || "Mark your ball after each shot, picking the club you hit — it builds your club distances over time."}</div>
              </div>
            )}
          </div>
        )}
      </>)}
      {capture && gpsErr && gpsErr !== "locating" && <div className="loc-err">{gpsErr}</div>}
      {!satView && (capture || hasHole) && <div className="hm-note">{capture ? "Satellite © Esri · course features © OpenStreetMap" : `${diagramCredit((holeMap as any)?.provenance)} · straight-line yards${gps ? " · live GPS, ±accuracy varies" : ""}`}</div>}
      {a.readOnlyNote && !a.canScore && !(satView && !capture) && <div className="hint hx-ro">{a.readOnlyNote}</div>}
    </div>, undefined, satView && !capture
  );
}
