// PERF8 (#32) — calm "Update available" prompt. Shown only when a new GS2 version is waiting AND updating is
// safe right now (see lib/swUpdate.ts: never during scoring, offline, with queued operations or a write in
// flight). It never reloads by itself; "Later" hides it for this session.
import { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { onUpdateState, applyUpdate, setRouteCode, type UpdateState } from "../lib/swUpdate";

const LATER = "gs:updateLater";

export default function UpdatePrompt({ routeCode }: { routeCode: string | null }) {
  const [st, setSt] = useState<UpdateState>({ waiting: false, safe: false, reason: null });
  const [later, setLater] = useState(() => { try { return sessionStorage.getItem(LATER) === "1"; } catch { return false; } });
  const [busy, setBusy] = useState(false);
  useEffect(() => onUpdateState(setSt), []);
  useEffect(() => { setRouteCode(routeCode); }, [routeCode]);
  if (!st.waiting || !st.safe || later) return null;
  return (
    <div className="perf8-update" role="status" aria-live="polite">
      <RefreshCw size={18} className="perf8-update-ic" aria-hidden="true" />
      <div className="perf8-update-tx"><b>Update available</b><span>A new version of GS2 is ready.</span></div>
      <button className="perf8-update-go" disabled={busy} onClick={async () => { setBusy(true); if (!(await applyUpdate())) setBusy(false); }}>{busy ? "Updating…" : "Update"}</button>
      <button className="perf8-update-x" aria-label="Update later" onClick={() => { try { sessionStorage.setItem(LATER, "1"); } catch { /* */ } setLater(true); }}><X size={18} /></button>
    </div>
  );
}
