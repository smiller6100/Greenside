// [P13-NAV] What the shared event screens show when an event is run from Course Management (?cm=<club> in the address,
// lib/navRoutes): one strip that says so, and the way back in when this device holds no staff access for the event yet
// (a refresh after signing in again, another device, an account switch).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ShieldCheck } from "lucide-react";
import GsLoading from "../GsLoading";
import { getClubConsole, consoleErr } from "../../lib/facilityComp";
import { eventHash } from "../../lib/navRoutes";

export function CmStrip({ children }: { children?: ReactNode }) {
  return (
    <div className="ctx9-bar" data-testid="ctx9-mgmt">
      <span className="ctx9-chip"><ShieldCheck size={14} aria-hidden="true" /> Course Management</span>
      {children}
    </div>
  );
}

/** Asks the server for this account's staff access (it re-checks the role), then hands over; otherwise says why not. */
export function CmReopen({ orgId, kind, code, onReady }: { orgId: string; kind: "league" | "cup"; code: string; onReady: () => void }) {
  const [err, setErr] = useState("");
  const [n, setN] = useState(0), [gone, setGone] = useState(false); // P15-E: gone = deleted, there is no golfer page either
  const ready = useRef(onReady); ready.current = onReady;
  useEffect(() => {
    let live = true; setErr("");
    getClubConsole(orgId, kind, code).then((r) => { if (!live) return; if (r.ok) ready.current(); else { setGone(r.error === "deleted"); setErr(consoleErr(r.error)); } });
    return () => { live = false; };
  }, [orgId, kind, code, n]);
  const section = kind === "league" ? "leagues" : "cups";
  return (
    <div className="gs"><div className="frame home lgx">
      <header className="dash-head"><button className="backbtn" onClick={() => { location.hash = "#/org/" + section; }} aria-label="Back to Course Management"><ChevronLeft size={20} /></button><h2>{kind === "league" ? "League" : "Ryder Cup"}</h2><span /></header>
      <div className="panel">
        {!err ? <GsLoading label={kind === "league" ? "Opening league" : "Opening Ryder Cup"} home onRetry={() => setN((x) => x + 1)} /> : (
          <div className="lgx-card" role="alert" data-testid="cm-reopen-refused">
            <p className="lgx-empty">{err}</p>
            <button className="lgx-btn primary-ish lgx-full" onClick={() => { location.hash = "#/org/" + section; }}>Open Course Management</button>
            {!gone && <button className="lgx-btn lgx-full" style={{ marginTop: 8 }} onClick={() => { location.replace(eventHash(kind, code)); }}>Open the golfer page</button>}
          </div>
        )}
      </div>
    </div></div>
  );
}
