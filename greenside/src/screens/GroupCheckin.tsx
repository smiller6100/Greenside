import { useState, useEffect, useCallback, useRef } from "react";
import { Flag, MapPin, Check, AlertTriangle, ChevronRight } from "lucide-react";

// A.3 Phase 2 — PUBLIC group check-in. A golfer scans the group's QR (#/gci/<orgId>/<pub>/<group>), sees
// their foursome, and taps their name to check in. One person can check in the whole group. No login, no
// scoring access — this only flips the registration check-in flag via the public, membership-scoped route.

interface G { golferId: string; name: string; checkedIn: boolean }

function parseHash() {
  const m = location.hash.match(/^#\/gci\/([^/]+)\/([^/]+)\/(\d{1,3})/);
  if (!m) return null;
  return { orgId: decodeURIComponent(m[1]), pub: decodeURIComponent(m[2]), group: m[3] };
}

export default function GroupCheckin() {
  const p = parseHash();
  const [golfers, setGolfers] = useState<G[]>([]);
  const [meta, setMeta] = useState<{ outingName: string | null; courseName: string | null; groupLabel: string; start: string | null } | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "notfound" | "error">("loading");
  const [busy, setBusy] = useState<string | null>(null);
  const [meId, setMeId] = useState<string | null>(null); // the golfer this phone most recently checked in = "me"
  const [entering, setEntering] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const call = useCallback(async (body: any): Promise<{ s: number; d: any } | null> => {
    if (!p) return null;
    try {
      const r = await fetch(`/api/reg/group-checkin`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: p.orgId, pub: p.pub, group: p.group, ...body }) });
      const d: any = await r.json().catch(() => ({}));
      return { s: r.status, d };
    } catch { return null; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = useCallback(async () => {
    const res = await call({});
    if (!mounted.current) return;
    if (!res || res.s === 404) { setState("notfound"); return; }
    if (!res.d.ok) { setState("error"); return; }
    setGolfers(res.d.golfers || []);
    setMeta({ outingName: res.d.outingName, courseName: res.d.courseName, groupLabel: res.d.groupLabel, start: res.d.start });
    setState("ok");
  }, [call]);

  useEffect(() => { if (!p) { setState("notfound"); return; } load(); /* eslint-disable-next-line */ }, [load]);
  useEffect(() => { const t = setInterval(() => { if (mounted.current && state === "ok") load(); }, 8000); return () => clearInterval(t); }, [load, state]);

  const toggle = async (g: G) => {
    setBusy(g.golferId);
    const checking = !g.checkedIn;
    const res = await call({ action: "checkin", golferId: g.golferId, checkedIn: checking });
    if (!mounted.current) return;
    if (res && res.d.ok) { setGolfers(res.d.golfers || []); if (checking) setMeId(g.golferId); }
    setBusy(null);
  };

  // Open the group's shared scorecard (the GSS single-round platform). Mints the group-scoped scoring
  // credential for a group member and launches #/r/<code>-<group> — from there it resumes like any round
  // (Home screen, hamburger -> Rounds) while the outing is live. A verified member can score the whole
  // group, so the device enters as whoever this phone checked in (else the first group member).
  const openScorecard = async () => {
    setEntering(true);
    const id = meId || golfers.find((x) => x.checkedIn)?.golferId || golfers[0]?.golferId;
    if (!id) { setEntering(false); return; }
    const res = await call({ action: "enter", golferId: id });
    if (!mounted.current) return;
    if (res && res.d.ok && res.d.code) {
      const { code, pid, sk, group } = res.d;
      try {
        localStorage.setItem(`gs:me:${code}`, pid);
        localStorage.setItem(`gs:claimed:${code}`, "1");
        localStorage.setItem(`gs:sk:${code}:${pid}`, sk);
        // remember the group check-in locator so the scorecard can show a "share with your group" QR
        if (p) localStorage.setItem(`gs:gci:${code}`, `${p.orgId}~${p.pub}`);
      } catch { /* storage unavailable — scoring still works for this session */ }
      location.hash = `#/r/${code}` + (group ? `-${group}` : "");
    } else {
      setEntering(false);
    }
  };

  if (!p || state === "notfound") return <div className="gci-wrap"><div className="gci-card gci-note"><AlertTriangle size={20} /> This check-in link isn't active. Please ask the starter or pro shop for help.</div></div>;
  if (state === "loading") return <div className="gci-wrap"><div className="gci-card gci-note">Loading your group…</div></div>;
  if (state === "error") return <div className="gci-wrap"><div className="gci-card gci-note"><AlertTriangle size={20} /> Couldn't load right now. <button className="gci-retry" onClick={load}>Try again</button></div></div>;

  const inCount = golfers.filter((g) => g.checkedIn).length;
  return (
    <div className="gci-wrap">
      <div className="gci-card">
        <div className="gci-head">
          <div className="gci-eyebrow"><Flag size={13} /> Group check-in</div>
          <h1 className="gci-title">{meta?.groupLabel}</h1>
          <div className="gci-sub">{meta?.outingName}{meta?.courseName ? ` · ${meta.courseName}` : ""}</div>
          {meta?.start && <div className="gci-start"><MapPin size={13} /> Starts on hole {meta.start}</div>}
        </div>
        <p className="gci-instruct">Tap your name to check in — you can check in your whole group.</p>
        <div className="gci-list">
          {golfers.map((g) => (
            <button key={g.golferId} className={"gci-row " + (g.checkedIn ? "in" : "")} disabled={busy === g.golferId} onClick={() => toggle(g)} aria-pressed={g.checkedIn}>
              <span className="gci-name">{g.name}</span>
              <span className="gci-pill">{g.checkedIn ? <><Check size={15} /> Checked in</> : "Tap to check in"}</span>
            </button>
          ))}
        </div>
        <div className="gci-foot">{inCount} of {golfers.length} checked in</div>
        <button className="gci-open" disabled={entering || golfers.length === 0} onClick={openScorecard}>
          {entering ? "Opening scorecard…" : "Open group scorecard"} <ChevronRight size={18} />
        </button>
        <p className="gci-hint">Opens your group's shared scorecard. You can get back to it anytime from the app's home screen while the outing is live.</p>
      </div>
    </div>
  );
}
