// WS-T5 (T5) — public spectator page for a tournament: #/watch/<orgId>/<key>. No sign-in. The key stays in the URL
// fragment (never sent to the server in a URL) and travels in a header; only its hash is stored. The organizer
// can rotate or revoke the link at any time.
// SPECT — after one HTTP read (which also brings the series standings) the board stays live over a socket that
// carries the key as a subprotocol: updates arrive only when the board changes, nothing is sent while the page is
// hidden, and rotating or revoking the link closes the socket at once. Finished events make no requests at all.
// When sockets are unavailable it falls back to the previous 30 s refresh (served from a short public cache).
import { useRefresh } from "../lib/refresh"; // [P15-REFRESH]
import HomeLink from "../components/ui/HomeLink";
import { useCallback, useEffect, useState } from "react";
import { EyeOff } from "lucide-react";
import PublicBoard, { type PublicPayload } from "../components/tournament/PublicBoard";
import { fetchWatch, fetchWatchExtras } from "../lib/tournamentApi";
import CourseBoardMap from "../components/tv/CourseBoardMap";
import DisplayLayoutDialog from "../components/tv/DisplayLayoutDialog";
import { SlidersHorizontal } from "lucide-react";
import { isLayout, type TvLayout } from "../lib/courseDisplay";
import { useSpectLive } from "../lib/useSpectLive";

const GONE = "This leaderboard link is no longer active. Ask the organizer for a new one.";
export default function TourWatch() {
  const m = location.hash.match(/^#\/watch\/([A-Za-z0-9_-]+)\/([A-Za-z0-9]+)$/);
  const orgId = m?.[1] || "", key = m?.[2] || "";
  const [d, setD] = useState<PublicPayload | null>(null);
  const [err, setErr] = useState("");
  const [revoked, setRevoked] = useState(false);
  const load = useCallback(async () => {
    if (!orgId || !key) return false;
    const r = await fetchWatch(orgId, key);
    if (r.ok) { setD(r.data); setErr(""); }
    else if (r.status === 403) { setD(null); setRevoked(true); setErr(GONE); }
    else if (r.status === 429) setErr("Too many requests. The board will refresh shortly.");
    else setErr("Can't reach the server right now. The board will refresh automatically.");
    return r.ok;
  }, [orgId, key]);
  useRefresh(load, !!orgId && !!key && !revoked);
  useEffect(() => { if (!orgId || !key) { setErr("This leaderboard link is incomplete. Ask the organizer for the full link."); return; } void load(); }, [orgId, key, load]);
  // GAP3 — the event's branding and its course (the same drawing the clubhouse displays use; no golfer is placed on
  // it: this page holds nobody's location consent). Read once with the board; the layout is remembered on this device.
  const [extras, setExtras] = useState<any>(null);
  useEffect(() => { if (!orgId || !key || !d || revoked) return; let live = true; void fetchWatchExtras(orgId, key).then((r) => { if (live && r.ok) setExtras(r.data); }); return () => { live = false; }; }, [orgId, key, !!d, revoked]);
  const lkey = `gs:watchlayout:${orgId}`;
  const [layout, setLayout] = useState<TvLayout>(() => { try { const v = localStorage.getItem(lkey); return isLayout(v) ? v : "board"; } catch { return "board"; } });
  const [opts, setOpts] = useState(false);
  const mapped = !!extras && extras.state === "mapped" && !!extras.map && extras.map.holes.length > 0 && !revoked;
  const eff: TvLayout = mapped ? layout : "board";
  const finished = !!d && (d.official || d.status === "cancelled");
  const live = useSpectLive<PublicPayload>({
    path: d && !revoked ? `/api/tournament/watch/${encodeURIComponent(orgId)}/live` : null,
    protocols: () => ["gs2-spect.1", "k." + key],
    onData: (x) => { setErr(""); setD((prev) => ({ ...x, seriesBoard: prev?.seriesBoard ?? x.seriesBoard ?? null })); },
    refresh: load, pollMs: 30000, stop: !d || revoked || finished,
    onBye: (why) => { if (why === "revoked") { setRevoked(true); setD(null); setErr(GONE); } else void load(); },
  });
  return (
    <div className="gs"><div className={"frame home t5-watch" + (eff !== "board" ? " t5-watch-wide" : "")} data-layout={eff} data-course-state={extras ? extras.state : "loading"}>
      <header className="t5-watch-brand"><span className="t5-brand">GS2</span><span>Live leaderboard</span>
        {mapped && <button className="dsp-opt t5-watch-opt" onClick={() => setOpts(true)} aria-label="Display layout" title="Display layout"><SlidersHorizontal size={20} aria-hidden="true" /></button>}</header>
      {d ? (
        <div className="t5-watch-body">
          {eff !== "board" && <div className="t5-watch-map" data-testid="watch-map"><div className="dsp-mapbox"><CourseBoardMap holes={extras.map.holes} markers={[]} label={`${extras.course?.name || "Course"} map`} /></div>
            <p className="tn-muted small">{extras.course?.name}{extras.course?.layout ? ` (${extras.course.layout})` : ""}. The course only: golfers are not shown on this page.</p></div>}
          {eff !== "map" && <div className="t5-watch-board"><PublicBoard d={d} conn={finished ? undefined : live.status} brand={revoked ? null : extras?.brand} /></div>}
        </div>
      ) : <div className="tn-card t5-watch-msg">{err ? <><EyeOff size={22} /><p>{err}</p><HomeLink /></> : <p>Loading…</p>}</div>}
      {opts && <DisplayLayoutDialog value={layout} mapped={mapped} startLabel="Show" onClose={() => setOpts(false)} onStart={(l) => { setLayout(l); try { localStorage.setItem(lkey, l); } catch { /* */ } setOpts(false); }} />}
      {d && err && <p className="tn-muted small" role="status">{err}</p>}
    </div></div>
  );
}
