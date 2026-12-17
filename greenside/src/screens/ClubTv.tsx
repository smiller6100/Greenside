import { useEffect, useState } from "react";
import PaceTvBoard from "../components/PaceTvBoard";
import PublicBoard, { type PublicPayload } from "../components/tournament/PublicBoard";
import { fetchTv } from "../lib/org";
import { fetchTvTour } from "../lib/tournamentApi";

// F-D — standalone clubhouse display (#/tv/<orgId>/<displayKey>). No staff sign-in: the display key only
// unlocks the public, minimal pace payload (tracking numbers, hole, thru, pace, delay notes). A rotated or
// disabled key stops working on the next refresh.
// WS-T5 — the same key also shows the club's live tournaments that an organizer put on the display (minimal
// public boards, names per the event's privacy setting). The screen rotates: pace board, then each tournament.
const ROTATE_MS = 20000;
export default function ClubTv() {
  const m = location.hash.match(/^#\/tv\/([A-Za-z0-9_-]+)\/([A-Za-z0-9]+)$/);
  const orgId = m?.[1] || "", key = m?.[2] || "";
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");
  const [tours, setTours] = useState<PublicPayload[]>([]);
  const [slide, setSlide] = useState(0);
  useEffect(() => {
    if (!orgId || !key) { setErr("This display link is incomplete. Create a new one in Course management, Clubhouse."); return; }
    let live = true;
    const load = async () => {
      const [r, t] = await Promise.all([fetchTv(orgId, key), fetchTvTour(orgId, key)]);
      if (!live) return;
      if (r.ok) { setData(r.data); setErr(""); }
      else if (r.status === 403) { setData(null); setErr("This display link is no longer active. Ask the pro shop for a new one."); }
      else setErr("Can't reach the server right now. The board will refresh automatically.");
      if (t.ok) setTours(t.data?.boards || []); else if (t.status === 403) setTours([]); // other errors keep the last boards
    };
    // SPECT — no reads while the display tab is hidden; catch up at once when it is shown again
    const onVis = () => { if (document.visibilityState !== "hidden") load(); };
    load(); const t = setInterval(() => { if (document.visibilityState !== "hidden") load(); }, 30000);
    document.addEventListener("visibilitychange", onVis);
    return () => { live = false; clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [orgId, key]);
  const slides = err && !data ? 1 : 1 + tours.length;
  useEffect(() => { if (slides < 2) { setSlide(0); return; } const id = setInterval(() => setSlide((s) => (s + 1) % slides), ROTATE_MS); return () => clearInterval(id); }, [slides]);
  const tour = slide > 0 ? tours[slide - 1] : null;
  return (
    <div className="cm pz-tvscreen">
      {tour ? <div className="t5-tvslide"><PublicBoard d={tour} tv max={14} /></div> : <PaceTvBoard data={data} error={err} full />}
      {slides > 1 && <div className="t5-tvdots" aria-hidden="true">{Array.from({ length: slides }, (_, i) => <span key={i} className={i === slide ? "on" : ""} />)}</div>}
    </div>
  );
}
