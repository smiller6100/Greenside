import { useRef, type ReactNode } from "react";
import { Timer, Tv, X, SlidersHorizontal, MapPin, FlaskConical } from "lucide-react";
import { useOverlay } from "../lib/overlay9"; // MODAL9
import { fmtDuration, type TvPayload } from "../lib/pace";
import CourseBoardMap, { MarkerGlyph, MARKER_CUE, type MapMarker } from "./tv/CourseBoardMap";
import { DEFAULT_LAYOUT, type CourseDisplay, type TvLayout } from "../lib/courseDisplay";

// F-D — the clubhouse board. Shared by Course management (staff preview / TV mode) and the standalone clubhouse
// display (#/tv/<org>/<key>). It renders ONLY public data: the pace payload (tracking number, hole, thru, pace, delay
// notes; never names, group numbers, scores or positions) and the club's course drawing.
// DISPLAY-B — the COURSE IS PERMANENT. It is drawn whenever the club's course is mapped, with nobody playing as well;
// groups, pace and competition boards are overlays that come and go. Four layouts (course only / leaderboard left /
// leaderboard right / leaderboard only). When the course cannot be drawn the board says why and the leaderboard and
// pace list take the whole screen.
type Data = (TvPayload & { groups?: number; markers?: number[]; markerHoles?: number[] }) | null;
const WHY = (c: CourseDisplay | null | undefined, staff: boolean): string | null => {
  if (!c) return null;
  const n = c.course?.name || "This course";
  if (c.state === "unset") return staff ? "No course is set for your displays yet. Choose it under Course on your displays, below; it then stays on screen with or without groups out." : "No course is set for this display yet. Staff can choose it in Course management, Clubhouse.";
  if (c.state === "unmapped") return `${n} has not been mapped yet, so the course map cannot be shown. It has been sent to GS2 course data for mapping; nothing is needed from you. The leaderboard and pace list work as normal.`;
  if (c.state === "checking") return `The map for ${n} is being checked, so it is not shown for now. The leaderboard and pace list work as normal.`;
  if (c.state === "unavailable") return "The course map could not be loaded just now. It will appear by itself; the leaderboard and pace list work as normal.";
  return null;
};

export default function PaceTvBoard({ data, error, errorAction, full, onToggleFull, course, layout = DEFAULT_LAYOUT, slide, onOptions, onChooseCourse }: {
  data: Data; error?: string; /** PREM-COMPETE: the way on when the link is dead (never a dead end) */ errorAction?: ReactNode; full?: boolean; onToggleFull?: () => void;
  /** the club's course (null while loading / when this surface has none) */
  course?: CourseDisplay | null; layout?: TvLayout;
  /** a competition board shown in place of the pace list (the course stays) */
  slide?: ReactNode;
  /** opens the layout chooser (standalone display) */
  onOptions?: () => void;
  onChooseCourse?: () => void;
}) {
  const t = data?.updatedAt ? new Date(data.updatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  // F2 — the event type column appears only when the board mixes types (an outing plus league groups...).
  const kinds = new Set((data?.rows || []).map((r) => r.kind).filter(Boolean));
  const showKind = kinds.size > 1;
  const anyEst = (data?.rows || []).some((r) => r.est);
  // MODAL9 — the staff TV-mode preview fills the screen: a visible 44px X, Escape and Back return to the console.
  const ref = useRef<HTMLDivElement>(null);
  useOverlay({ open: !!full && !!onToggleFull, onClose: () => onToggleFull?.(), panel: ref, lockScroll: false, trapFocus: false });

  const mapped = !!course && course.state === "mapped" && !!course.map && course.map.holes.length > 0;
  const eff: TvLayout = mapped ? layout : "board"; // no drawable course: the leaderboard / pace list takes the screen
  const showMap = eff !== "board", showBoard = eff !== "map";
  const why = layout !== "board" || course?.state === "unset" ? WHY(course, !!onChooseCourse) : null;
  const byNo = new Map((data?.rows || []).map((r) => [r.no, r]));
  // GAP3 — the server says which hole each marker is drawn on (on composed nines the display's hole number is not the
  // group's own hole number); an older server sends none and the group's hole is used.
  const markers: MapMarker[] = [];
  if (mapped) (data?.markers || []).forEach((no, i) => { const r = byNo.get(no); const hole = Number.isInteger(data?.markerHoles?.[i]) ? (data!.markerHoles![i] as number) : r?.hole; if (r && r.hole != null && hole != null) markers.push({ no: r.no, hole, status: r.status, pace: r.pace }); });
  const out = data ? (data.groups ?? data.rows.filter((r) => r.hole != null).length) : 0;
  const held = mapped ? (course!.map!.held || []) : [];
  const notes = data?.notes.map((n, i) => <div className="pz-tv-note" key={i}><Timer size={18} aria-hidden="true" /> {n}</div>);
  const testTag = course?.course?.test ? <span className="dsp-test" data-testid="dsp-test-label"><FlaskConical size={15} aria-hidden="true" /> Test geometry: a synthetic course, not a real golf course</span> : null;

  return (
    <div ref={ref} className={"pz-tv dsp" + (full ? " full" : "")} role="region" aria-label="Clubhouse board" data-layout={eff} data-layout-chosen={layout} data-course-state={course ? course.state : "loading"}>
      <div className="pz-tv-head">
        <div style={{ minWidth: 0 }}><div className="pz-tv-org">{data?.club || "Clubhouse"}</div>
          <div className="pz-tv-sub">{mapped && course?.course ? `${course.course.name}${course.course.layout ? ` (${course.course.layout})` : ""} · ` : ""}Pace of play{t ? ` · updated ${t}` : ""}</div></div>
        {data && <div className="pz-tv-sum" data-testid="dsp-totals"><span data-total="groups"><b>{out}</b> {out === 1 ? "group out" : "groups out"}</span><span data-total="onpace"><b>{data.onPace}</b> on pace</span><span data-total="behind" className={data.behind ? "warn" : ""}><b>{data.behind}</b> behind</span></div>}
        {onOptions && <button className="dsp-opt" onClick={onOptions} aria-label="Display layout" title="Display layout"><SlidersHorizontal size={20} aria-hidden="true" /></button>}
        {onToggleFull && (full
          ? <button className="m9-x pz-tv-btn" onClick={onToggleFull} aria-label="Close" title="Exit TV mode"><X size={22} aria-hidden="true" /></button>
          : <button className="cm-btn ghost sm pz-tv-btn" onClick={onToggleFull}><Tv size={14} /> TV mode</button>)}
      </div>
      {error && <div className="pz-tv-empty" role="alert">{error}{errorAction && <div className="pz-tv-gone">{errorAction}</div>}</div>}
      <div className="dsp-body">
        {showMap && <div className="dsp-mapcol">
          {!showBoard && notes}
          <div className="dsp-mapbox">
            <CourseBoardMap holes={course!.map!.holes} markers={markers} label={`${course!.course?.name || "Course"} map with ${markers.length} live ${markers.length === 1 ? "group" : "groups"}`} />
            {testTag}
          </div>
          <div className="dsp-legend" data-testid="dsp-legend">
            {MARKER_CUE.map((c) => <span key={c.status} className={`dsp-lg pz-${c.status}`}><svg width="22" height="22" viewBox="-13 -13 26 26" className="dsp-mk" aria-hidden="true"><MarkerGlyph status={c.status} r={8} /></svg>{c.label}</span>)}
            <span className="dsp-lg-note">{held.length ? `Hole${held.length === 1 ? "" : "s"} ${held.join(", ")} not drawn: map being checked. ` : ""}A group is drawn on its hole when a golfer in it shares location.</span>
          </div>
        </div>}
        {showBoard && <div className="dsp-boardcol">
          {!showMap && testTag}
          {why && <div className="dsp-why" role="status" data-testid="dsp-fallback"><MapPin size={18} aria-hidden="true" /><span>{why}</span></div>}
          {slide ?? <>
            {notes}
            {!data ? (!error && <div className="pz-tv-empty">Loading the board…</div>) : data.rows.length === 0 ? <div className="pz-tv-empty">No groups on the course right now.</div> : (
              <table className="pz-tv-table"><thead><tr><th>Tracking no.</th>{showKind && <th>Event</th>}<th>Hole</th><th>Thru</th><th>Pace</th></tr></thead>
                <tbody>{data.rows.map((r) => (
                  <tr key={r.no} data-tvno={r.no} data-kind={r.kind}><td><span className="pz-tvno">{r.no}</span></td>
                    {showKind && <td className="pz-tv-kind">{r.kind}</td>}
                    <td>{r.hole ?? "—"}</td><td>{r.thru}</td><td><span className={`pz-chip pz-${r.status}`} data-est={r.est ? "1" : "0"}>{r.est ? "~" : ""}{r.pace}</span></td></tr>
                ))}</tbody></table>
            )}
          </>}
        </div>}
      </div>
      <p className="pz-tv-foot">{data ? `Target round ${fmtDuration(data.targetMin18)} · ` : ""}{anyEst ? "~ estimated from holes scored · " : ""}groups shown by tracking number only, no names, group numbers or scores</p>
    </div>
  );
}
