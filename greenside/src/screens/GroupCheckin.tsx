import HomeLink from "../components/ui/HomeLink";
import { useRefresh } from "../lib/refresh"; // [P15-REFRESH]
import { useState, useEffect, useCallback, useRef } from "react";
import { Flag, MapPin, Check, AlertTriangle, ChevronRight, User, RotateCcw } from "lucide-react";
import { getAccount, authHeaders } from "../lib/account";

// A.3 Phase 2 — PUBLIC group check-in. A golfer scans the group's QR (#/gci/<orgId>/<pub>/<group>), sees
// their foursome, and taps their name to check in. One person can check in the whole group. No login, no
// scoring access — this only flips the registration check-in flag via the public, membership-scoped route.

interface G { golferId: string; name: string; checkedIn: boolean; taken?: boolean; mine?: boolean; pending?: boolean; resumable?: boolean }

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
  const [notice, setNotice] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const call = useCallback(async (body: any): Promise<{ s: number; d: any } | null> => {
    if (!p) return null;
    try {
      // account headers (when signed in) let the view mark the golfer's own slot ("mine"); no account needed to check in
      const r = await fetch(`/api/reg/group-checkin`, { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, body: JSON.stringify({ orgId: p.orgId, pub: p.pub, group: p.group, ...body }) });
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
  useRefresh(load, !!p && state === "ok");
  useEffect(() => { const t = setInterval(() => { if (mounted.current && state === "ok") load(); }, 8000); return () => clearInterval(t); }, [load, state]);

  const toggle = async (g: G) => {
    setBusy(g.golferId);
    const checking = !g.checkedIn;
    const res = await call({ action: "checkin", golferId: g.golferId, checkedIn: checking });
    if (!mounted.current) return;
    if (res && res.d.ok) { setGolfers(res.d.golfers || []); if (checking) setMeId(g.golferId); }
    setBusy(null);
  };

  // A.3 Phase A — Contract E: check-in NO LONGER opens scoring. Check-in records presence only; scoring
  // access requires a separate secure claim (a personal scoring invitation or a staff-assisted claim),
  // built in the next Phase A increment. This button fails safe: it never mints a credential.
  const openScorecard = async () => {
    setNotice("You're checked in. Scoring opens from your personal scoring invitation — ask your organizer if you don't have it yet.");
  };

  // A signed-in golfer links their account to their slot ("that's me"). Candidate identification -> pending;
  // final ownership is confirmed by their personal invitation or staff approval. No scoring is granted here.
  const signedIn = !!getAccount();
  const iOwnOne = golfers.some((g) => g.mine);
  const claimMine = async (g: G) => {
    setBusy(g.golferId);
    try {
      const r = await fetch(`/api/reg/link`, { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, body: JSON.stringify({ orgId: p!.orgId, pub: p!.pub, golferId: g.golferId, action: "select" }) });
      const d: any = await r.json().catch(() => ({}));
      if (!mounted.current) return;
      if (d.ok) { setNotice(`Got it — we've noted you as ${g.name}. Your spot is confirmed when you open your scoring invitation.`); load(); }
      else setNotice(d.error === "account_has_slot" ? "You're already linked to a spot in this outing." : d.error === "slot_taken" ? "That spot is already taken — check with your organizer." : "Couldn't link that spot just now.");
    } catch { /* */ } finally { if (mounted.current) setBusy(null); }
  };

  // D4 — a signed-in owner whose slot already has a scoring credential re-homes it to THIS device (lost /
  // replaced phone), without staff. Ownership is the proof; the server rotates the credential (old device
  // invalidated) and never mints scoring from ownership alone.
  // Wrong-selection recovery — release my own pending "this is me" so I (or someone else) can pick again.
  const cancelMine = async (g: G) => {
    if (!p) return;
    setBusy(g.golferId);
    try {
      const r = await fetch(`/api/reg/link`, { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, body: JSON.stringify({ orgId: p.orgId, pub: p.pub, golferId: g.golferId, action: "cancel" }) });
      const d: any = await r.json().catch(() => ({}));
      if (!mounted.current) return;
      if (d.ok) { setNotice(null); load(); } else setNotice("Couldn't undo that just now.");
    } catch { /* */ } finally { if (mounted.current) setBusy(null); }
  };

  const resume = async (g: G) => {
    if (!p) return;
    setBusy(g.golferId);
    try {
      const recKey = `gs:claimrec:${p.orgId}:${g.golferId}`;
      let recovery = "";
      try { recovery = localStorage.getItem(recKey) || ""; } catch { /* */ }
      if (!recovery) { const buf = new Uint8Array(32); crypto.getRandomValues(buf); recovery = Array.from(buf, (x) => x.toString(16).padStart(2, "0")).join(""); try { localStorage.setItem(recKey, recovery); } catch { /* */ } }
      const r = await fetch(`/api/reg/resume`, { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, body: JSON.stringify({ orgId: p.orgId, pub: p.pub, golferId: g.golferId, recovery }) });
      const d: any = await r.json().catch(() => ({}));
      if (!mounted.current) return;
      if (d.ok && d.scoring && d.sk && d.code) {
        try { localStorage.setItem(`gs:me:${d.code}`, d.pid); localStorage.setItem(`gs:claimed:${d.code}`, "1"); localStorage.setItem(`gs:sk:${d.code}:${d.pid}`, d.sk); } catch { /* */ }
        location.hash = `#/r/${d.code}` + (d.group ? `-${d.group}` : "");
      } else if (d.ok && d.scoring === false) {
        setNotice("You're recognized as the owner of this spot. To start scoring, open your personal scoring invitation.");
      } else {
        setNotice(d.error === "sign-in-required" ? "Sign in to resume your scorecard." : "Couldn't resume scoring just now. Ask the pro shop if it keeps happening.");
      }
    } catch { /* */ } finally { if (mounted.current) setBusy(null); }
  };

  if (!p || state === "notfound") return <div className="gci-wrap"><div className="gci-card gci-note"><AlertTriangle size={20} /> <span>This check-in link isn't active. Please ask the starter or pro shop for help.<HomeLink /></span></div></div>;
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
        <p className="gci-signin">{signedIn ? <><User size={13} /> Signed in as {getAccount()?.name || "your account"}</> : <>Not signed in — your scores save to this device</>}</p>
        <p className="gci-instruct">Tap your name to check in — you can check in your whole group.</p>
        <div className="gci-list">
          {golfers.map((g) => (
            <div key={g.golferId} className={"gci-row " + (g.checkedIn ? "in" : "")}>
              <span className="gci-left">
                <span className="gci-name">{g.name}{g.mine && <span className="gci-you">You</span>}{g.taken && !g.mine && <span className="gci-taken">taken</span>}</span>
                {signedIn && !g.mine && !g.taken && !iOwnOne && <button className="gci-me" disabled={busy === g.golferId} onClick={() => claimMine(g)}><User size={12} /> This is me</button>}
                {g.mine && g.pending && <button className="gci-me" disabled={busy === g.golferId} onClick={() => cancelMine(g)}>Not you? Undo</button>}
                {g.mine && g.resumable && <button className="gci-resume" disabled={busy === g.golferId} onClick={() => resume(g)}><RotateCcw size={12} /> Resume scoring</button>}
              </span>
              <button className="gci-ci" disabled={busy === g.golferId} onClick={() => toggle(g)} aria-pressed={g.checkedIn}>{g.checkedIn ? <><Check size={15} /> Checked in</> : "Check in"}</button>
            </div>
          ))}
        </div>
        <div className="gci-foot">{inCount} of {golfers.length} checked in</div>
        <button className="gci-open" disabled={golfers.length === 0} onClick={openScorecard}>
          Open group scorecard <ChevronRight size={18} />
        </button>
        {notice && <p className="gci-notice">{notice}</p>}
        <p className="gci-hint">Check-in records that you've arrived. Your scorecard opens from your personal scoring invitation.</p>
      </div>
    </div>
  );
}
