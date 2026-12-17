// WS-T5 (T5) — public spectator page for a tournament: #/watch/<orgId>/<key>. No sign-in. The key stays in the URL
// fragment (never sent to the server in a URL) and travels in a header; only its hash is stored. The organizer
// can rotate or revoke the link at any time.
// SPECT — after one HTTP read (which also brings the series standings) the board stays live over a socket that
// carries the key as a subprotocol: updates arrive only when the board changes, nothing is sent while the page is
// hidden, and rotating or revoking the link closes the socket at once. Finished events make no requests at all.
// When sockets are unavailable it falls back to the previous 30 s refresh (served from a short public cache).
import { useCallback, useEffect, useState } from "react";
import { EyeOff } from "lucide-react";
import PublicBoard, { type PublicPayload } from "../components/tournament/PublicBoard";
import { fetchWatch } from "../lib/tournamentApi";
import { useSpectLive } from "../lib/useSpectLive";
import { LiveDot } from "../components/tournament/LiveDot";

const GONE = "This leaderboard link is no longer active. Ask the organizer for a new one.";
export default function TourWatch() {
  const m = location.hash.match(/^#\/watch\/([A-Za-z0-9_-]+)\/([A-Za-z0-9]+)$/);
  const orgId = m?.[1] || "", key = m?.[2] || "";
  const [d, setD] = useState<PublicPayload | null>(null);
  const [err, setErr] = useState("");
  const [revoked, setRevoked] = useState(false);
  const load = useCallback(async () => {
    if (!orgId || !key) return;
    const r = await fetchWatch(orgId, key);
    if (r.ok) { setD(r.data); setErr(""); }
    else if (r.status === 403) { setD(null); setRevoked(true); setErr(GONE); }
    else if (r.status === 429) setErr("Too many requests. The board will refresh shortly.");
    else setErr("Can't reach the server right now. The board will refresh automatically.");
  }, [orgId, key]);
  useEffect(() => { if (!orgId || !key) { setErr("This leaderboard link is incomplete. Ask the organizer for the full link."); return; } void load(); }, [orgId, key, load]);
  const finished = !!d && (d.official || d.status === "cancelled");
  const live = useSpectLive<PublicPayload>({
    path: d && !revoked ? `/api/tournament/watch/${encodeURIComponent(orgId)}/live` : null,
    protocols: () => ["gs2-spect.1", "k." + key],
    onData: (x) => { setErr(""); setD((prev) => ({ ...x, seriesBoard: prev?.seriesBoard ?? x.seriesBoard ?? null })); },
    refresh: load, pollMs: 30000, stop: !d || revoked || finished,
    onBye: (why) => { if (why === "revoked") { setRevoked(true); setD(null); setErr(GONE); } else void load(); },
  });
  return (
    <div className="gs"><div className="frame home t5-watch">
      <header className="t5-watch-brand"><span className="t5-brand">GS2</span><span>Live leaderboard</span>{d && !finished && <LiveDot status={live.status} />}</header>
      {d ? <PublicBoard d={d} /> : <div className="tn-card t5-watch-msg">{err ? <><EyeOff size={22} /><p>{err}</p></> : <p>Loading…</p>}</div>}
      {d && err && <p className="tn-muted small" role="status">{err}</p>}
    </div></div>
  );
}
