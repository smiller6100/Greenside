// R-SHARED-1 (S3/S4) — THE personal hole experience. One component renders the hole view for everyday golf,
// outings and leagues (Round.tsx), tournaments (which play through Round.tsx) and the Ryder Cup (Cup.tsx
// MatchView). It owns, identically for every format: the satellite map + framing (HoleMapGL, one layout),
// progressive two-point mapping, hole navigation + GPS hole suggestion, the GPS control + readout, front/
// center/back distances, the dragged target, the club recommendation from My Bag (shared eligibility rule),
// shot tracking, the score + putts/fairway dock, the gear menu, units, offline geometry, map attribution and
// the yardage-semantics note. A format plugs in ONLY through its HoleFormatAdapter (rules + permissions).
import { lazy, Suspense } from "react";
import { MapPin, Target, X, RefreshCw } from "lucide-react";
import HoleMap from "../HoleMap";
import ShotTracker from "../ShotTracker";
import { useHoleExperience, clubRecEligible } from "../../lib/useHoleExperience";
import { geometryIntegrity } from "../../lib/holeNav";
import { dispDist, dispUnit } from "../../lib/prefs";
import { useHoleShots } from "./useHoleShots";
import type { HoleFormatAdapter, CardHole } from "./types";
import type { HoleGeometry } from "./useHoleGeometry";
import type { HoleNavState } from "./useHoleNav";
import type { HoleGps } from "./useHoleGps";

const HoleMapGL = lazy(() => import("../HoleMapGL"));

export interface HoleExperienceProps {
  adapter: HoleFormatAdapter;
  hole: CardHole;
  nav: HoleNavState;
  geometry: HoleGeometry;
  gps: HoleGps;
  shotsKey: string;                       // identity-scoped shot storage key (format-supplied; unchanged keys)
  satView?: boolean;                      // false = the vector diagram ("nomap" testing presentation)
  captureAllowed?: boolean;               // may this viewer bank geometry to the shared course map (trusted coords)
  gpsToggle?: () => void;                 // format wrapper (e.g. everyday also stops location sharing)
  locating?: boolean;                     // the format is still resolving the course location
  courseName?: string;
  teeName?: string | null;                // the scorecard's tee set, when known (yardage semantics)
  others?: { lat: number; lng: number; name: string; color: string }[];  // diagram: partners sharing position
  weather?: any;
}

export default function HoleExperience(p: HoleExperienceProps) {
  const { adapter: a, hole, nav, geometry: geo, gps: g } = p;
  const satView = p.satView !== false;
  const gps = g.gps;
  // ONE authoritative source of the viewer's bag + club-tip preference; ONE eligibility rule for every format.
  const { bag: myBag, clubRecOn, toggleClubRec } = useHoleExperience();
  const recOn = clubRecEligible({ clubRecOn, bagSize: myBag.length, restricted: a.adviceRestricted });
  const shots = useHoleShots(p.shotsKey, myBag);
  const toggleGps = p.gpsToggle || g.toggle;
  const gpsErr = g.gpsErr || geo.saveMsg;
  const holeMap = geo.holeMap;
  const lat = geo.lat, lng = geo.lng;
  const navProp = { num: hole.num, par: hole.par, yards: hole.yards, si: hole.si, onPrev: nav.prev, onNext: nav.next, canPrev: nav.canPrev, canNext: nav.canNext };
  const wrap = (body: React.ReactNode, extra?: React.ReactNode) => (
    <div className="hx" data-format={a.kind}>
      {a.statusSlot}
      {body}
      {extra}
    </div>
  );
  const scoringBelow = a.noMapScoring ? <div className="hx-nomap-score">{a.noMapScoring}</div> : null;

  // ---- Loading / failure states (honest, localized; scoring is never blocked) ----
  if (p.locating && (lat == null || lng == null)) return wrap(<div className="holemap-empty"><span className="spin sm" /> Finding {p.courseName || "this course"} on the map…</div>, scoringBelow);
  if (holeMap == null) return wrap(<div className="holemap-empty"><span className="spin sm" /> Loading the hole map…</div>, scoringBelow);
  if (holeMap.retry) return wrap(
    <div className="holemap-empty">
      Couldn't load the hole map — the map service is slow right now.
      <button className="hm-maplink" onClick={geo.reload}><RefreshCw size={13} /> Try again</button>
    </div>, scoringBelow);

  const found = geo.find(hole.num);
  const playable = found && Array.isArray(found.greenC) ? found : null;   // playable once it has a green
  const coordsOk = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);
  const captureOk = (p.captureAllowed ?? true) && coordsOk;
  const capture = !playable && captureOk && !geo.skipped.has(hole.num);
  if (!playable && !capture) {
    if (geo.skipped.has(hole.num) && captureOk) return wrap(
      <div className="holemap-empty">This hole isn't mapped yet.<button className="hm-maplink" onClick={() => geo.unskip(hole.num)}><MapPin size={13} /> Map this hole</button>{a.noMapScoring ? "Scoring still works below." : "You can still enter scores on the Full Card."}</div>, scoringBelow);
    return wrap(
      <div className="holemap-empty">
        {a.noMapScoring ? "No satellite view for this hole yet — scoring still works below." : <>{p.courseName ? `Couldn't find ${p.courseName} on the map automatically.` : "No course location to map from."} You can still enter scores on the Full Card.</>}
        {coordsOk || p.courseName ? <button className="hm-maplink" onClick={geo.reload}><RefreshCw size={13} /> Try again</button> : null}
      </div>, scoringBelow);
  }
  const seedTee = found && Array.isArray(found.tee) ? found.tee : null;
  const hm = playable || found || { ref: hole.num, par: hole.par, line: seedTee ? [seedTee, seedTee] : [], tee: seedTee, green: null, greenC: null, fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: 0, endpoints: { tee: !!seedTee, green: false } };
  const hasHole = !!playable;

  // Yardage semantics: the card is the selected tee set's official yardage; the map's distances are straight
  // lines measured live from the golfer (GPS) or from the mapped tee point (start of the mapped hole line,
  // usually the back tee). Flag — never auto-correct — a material disagreement so neither number is trusted
  // blindly (owner report: card 343 vs map ~409 on a Ryder Cup hole).
  const geoRow = holeMap?.available && Array.isArray(holeMap.holes)
    ? geometryIntegrity([{ num: hole.num, par: hole.par, yards: hole.yards, si: hole.si }], holeMap.holes)[0] : null;
  const yardNote = geoRow?.status === "conflicting" && geoRow.mappedYds != null && geoRow.cardYds != null ? (
    <div className="hm-note hm-conflict hx-yardnote" role="note">
      <b>Card {dispDist(geoRow.cardYds)} {dispUnit()}</b>{p.teeName ? ` (${p.teeName} tees)` : " (scorecard tee set)"} vs <b>map ≈{dispDist(geoRow.mappedYds)} {dispUnit()}</b> straight-line from the mapped tee, which is usually the back tee. On-map distances are measured live from you, or from that tee before GPS is on.
    </div>
  ) : null;

  const holeShots = shots.shots[hole.num] || [];
  const mark = () => shots.mark(hole.num, gps, (hm as any)?.tee || null);
  const undo = () => shots.undo(hole.num);
  const toolsMenu = (
    <>
      <button className={gps ? "on" : ""} onClick={toggleGps}><MapPin size={16} />{gps ? "Stop GPS tracking" : gpsErr === "locating" ? "Locating…" : "Show my distance"}</button>
      {a.menuExtras}
      {!a.adviceRestricted && (myBag.length === 0
        ? <a href="#/profile"><Target size={16} />Set up My Bag for club tips</a>
        : <button className={clubRecOn ? "on" : ""} onClick={toggleClubRec}><Target size={16} />{clubRecOn ? "Hide club tips" : "Show club tips"}</button>)}
      {gps && <button className={shots.open ? "on" : ""} onClick={() => shots.setOpen((o) => !o)}><Target size={16} />{shots.open ? "Hide shot tracking" : "Track my shots"}{holeShots.length > 0 ? ` · ${holeShots.length}` : ""}</button>}
    </>
  );
  const fallback = <div className="holemap-empty"><span className="spin sm" /> Loading satellite…</div>;

  return wrap(
    <div className="holemap-wrap">
      {capture
        ? <Suspense fallback={fallback}><HoleMapGL key={`h${hole.num}-c`} hole={hm as any} me={gps}
            capture center={[lat as number, lng as number]} saving={geo.saving} expectedYards={hole.yards}
            onSaveHole={(ends) => geo.saveHole(hole.num, hole.par, ends)}
            onSkip={() => geo.skip(hole.num)} nav={navProp} /></Suspense>
        : satView
          ? <Suspense fallback={fallback}><HoleMapGL key="holemap-sat" hole={hm as any} me={gps} saving={geo.saving}
              nav={navProp}
              track={a.track}
              players={a.players}
              pops={a.pops}
              selectableScoreTarget={a.selectableScoreTarget}
              bag={myBag} clubRecOn={recOn}
              distLabel={g.modeLabel} distReliable={g.reliable}
              menu={toolsMenu}
              onAdjust={a.canScore ? a.onAdjust : undefined}
              onScorePar={a.canScore ? a.onScorePar : undefined}
              onOpenPad={a.canScore ? a.onOpenPad : undefined} /></Suspense>
          : <HoleMap hole={hm as any} me={gps} others={p.others} weather={p.weather} shots={holeShots} />}
      {/* B-4 — GPS hole suggestion. Advisory only; tap to jump or dismiss (never re-offered this round). */}
      {nav.suggestion != null && !capture && (
        <div className={`holenav-suggest ${satView ? "sat" : ""}`} role="status">
          <MapPin size={15} />
          <span>You're on <b>Hole {nav.suggestion}</b></span>
          <button className="hns-go" onClick={() => nav.goTo(nav.suggestion as number)}>Go</button>
          <button className="hns-x" aria-label="dismiss" onClick={() => nav.dismiss(nav.suggestion as number)}><X size={14} /></button>
        </div>
      )}
      {satView && gps && shots.open && !capture && (
        <div className="shots-sheet" role="dialog" aria-label="shot tracking">
          <div className="shots-sheet-hd"><span>Shot tracking</span><button onClick={() => shots.setOpen(false)} aria-label="close"><X size={16} /></button></div>
          <ShotTracker clubs={shots.clubs} selected={shots.sel} onSelect={shots.setSel} shots={holeShots} onMark={mark} onUndo={undo} note={shots.msg} />
          {a.shotsNote && <div className="hm-note">{a.shotsNote}</div>}
        </div>
      )}
      {hasHole && !capture && !satView && (<>
        {holeMap?.offline && <div className="hm-note hm-offline"><MapPin size={12} /> Offline — showing this course's saved map. Distances still work from GPS.</div>}
        {yardNote}
        <div className="holemap-legend">
          <span className="lg lg-t">Tee</span><span className="lg lg-f">Fairway</span>
          <span className="lg lg-r">Rough</span><span className="lg lg-g">Green</span>
          <span className="lg lg-b">Bunker</span><span className="lg lg-w">Water</span>
        </div>
        <button className={`locbtn ${gps ? "on" : ""}`} onClick={toggleGps}>
          <MapPin size={15} />{gps ? "Stop tracking" : gpsErr === "locating" ? "Locating…" : "Show my distance"}
        </button>
        {gps && <div className={`gps-acc ${g.accState}`}>{g.modeLabel}{gps.acc != null && g.mode !== "last-known" ? ` · ±${Math.round(gps.acc)}m` : ""}</div>}
        {!a.adviceRestricted && (
          myBag.length === 0
            ? <a className="hm-baglink" href="#/profile">Set up My Bag for club tips</a>
            : <button className="clubrec-toggle" onClick={toggleClubRec}>{clubRecOn ? "Hide club tips" : "Show club tips"}</button>
        )}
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
      {satView && !capture && (<>
        {holeMap?.offline && <div className="hm-note hm-offline"><MapPin size={12} /> Offline — showing this course's saved map. Distances still work from GPS.</div>}
        {gpsErr && gpsErr !== "locating" && <div className="loc-err">{gpsErr}</div>}
        {yardNote}
      </>)}
      {capture && gpsErr && gpsErr !== "locating" && <div className="loc-err">{gpsErr}</div>}
      {!satView && (capture || hasHole) && <div className="hm-note">{capture ? "Satellite © Esri · course features © OpenStreetMap" : `Diagram from OpenStreetMap · straight-line yards${gps ? " · live GPS, ±accuracy varies" : ""}`}</div>}
      {a.readOnlyNote && !a.canScore && <p className="hint hx-ro">{a.readOnlyNote}</p>}
    </div>
  );
}
