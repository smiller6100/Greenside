import { useEffect, useState } from "react";
import PaceTvBoard from "../components/PaceTvBoard";
import { fetchTv } from "../lib/org";

// F-D — standalone clubhouse display (#/tv/<orgId>/<displayKey>). No staff sign-in: the display key only
// unlocks the public, minimal pace payload (tracking numbers, hole, thru, pace, delay notes). A rotated or
// disabled key stops working on the next refresh.
export default function ClubTv() {
  const m = location.hash.match(/^#\/tv\/([A-Za-z0-9_-]+)\/([A-Za-z0-9]+)$/);
  const orgId = m?.[1] || "", key = m?.[2] || "";
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!orgId || !key) { setErr("This display link is incomplete. Create a new one in Course management, Clubhouse."); return; }
    let live = true;
    const load = async () => {
      const r = await fetchTv(orgId, key);
      if (!live) return;
      if (r.ok) { setData(r.data); setErr(""); }
      else if (r.status === 403) { setData(null); setErr("This display link is no longer active. Ask the pro shop for a new one."); }
      else setErr("Can't reach the server right now. The board will refresh automatically.");
    };
    load(); const t = setInterval(load, 30000);
    return () => { live = false; clearInterval(t); };
  }, [orgId, key]);
  return <div className="cm pz-tvscreen"><PaceTvBoard data={data} error={err} full /></div>;
}
