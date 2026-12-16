// WS-T5 (T5) — public spectator page for a tournament: #/watch/<orgId>/<key>. No sign-in. The key stays in the URL
// fragment (never sent to the server in a URL) and travels in a header; only its hash is stored. The organizer
// can rotate or revoke the link at any time — the page then says so on its next refresh (every 30 s).
import { useEffect, useState } from "react";
import { EyeOff } from "lucide-react";
import PublicBoard, { type PublicPayload } from "../components/tournament/PublicBoard";
import { fetchWatch } from "../lib/tournamentApi";

export default function TourWatch() {
  const m = location.hash.match(/^#\/watch\/([A-Za-z0-9_-]+)\/([A-Za-z0-9]+)$/);
  const orgId = m?.[1] || "", key = m?.[2] || "";
  const [d, setD] = useState<PublicPayload | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!orgId || !key) { setErr("This leaderboard link is incomplete. Ask the organizer for the full link."); return; }
    let live = true;
    const load = async () => {
      const r = await fetchWatch(orgId, key);
      if (!live) return;
      if (r.ok) { setD(r.data); setErr(""); }
      else if (r.status === 403) { setD(null); setErr("This leaderboard link is no longer active. Ask the organizer for a new one."); }
      else if (r.status === 429) setErr("Too many requests. The board will refresh shortly.");
      else setErr("Can't reach the server right now. The board will refresh automatically.");
    };
    load(); const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 30000);
    return () => { live = false; clearInterval(t); };
  }, [orgId, key]);
  return (
    <div className="gs"><div className="frame home t5-watch">
      <header className="t5-watch-brand"><span className="t5-brand">GS2</span><span>Live leaderboard</span></header>
      {d ? <PublicBoard d={d} /> : <div className="tn-card t5-watch-msg">{err ? <><EyeOff size={22} /><p>{err}</p></> : <p>Loading…</p>}</div>}
      {d && err && <p className="tn-muted small" role="status">{err}</p>}
    </div></div>
  );
}
