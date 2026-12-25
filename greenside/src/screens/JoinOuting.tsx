import HomeLink from "../components/ui/HomeLink";
import { useState, useEffect, useRef, useCallback } from "react";
import { Flag, Search, User, ChevronRight, AlertTriangle } from "lucide-react";
import { getAccount, authHeaders } from "../lib/account";

// D-entry — the unified Join flow. A golfer who enters the outing code at greensidestrokes.com lands HERE
// (#/join/<code>), the same account-aware front door the group QR reaches. A managed outing shows a
// "find your name" identify step (candidate identification only — no scoring); picking a name routes to
// that group's account-aware check-in. A plain round redirects straight to the scorecard.

interface M { golferId: string; name: string; group: number | null; placed?: boolean; taken?: boolean; mine?: boolean }

function parseHash() {
  const m = location.hash.match(/^#\/join\/([A-Za-z0-9]{3,12})/);
  return m ? { code: m[1].toUpperCase() } : null;
}

export default function JoinOuting() {
  const p = parseHash();
  const [phase, setPhase] = useState<"loading" | "find" | "notfound">("loading");
  const [info, setInfo] = useState<{ orgId: string; pub: string; outingName: string | null; courseName: string | null; walkupMode: "staff" | "pending" | "open" } | null>(null);
  const [q, setQ] = useState("");
  const [matches, setMatches] = useState<M[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const [walkupMsg, setWalkupMsg] = useState<string | null>(null);
  const [dupConfirm, setDupConfirm] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const signedIn = !!getAccount();

  useEffect(() => {
    if (!p) { setPhase("notfound"); return; }
    // Opening the join link (or scanning the group's QR) is a deliberate re-entry: it clears "ended on this phone",
    // exactly as typing the code in Home > Join does.
    try { localStorage.removeItem(`gs:ended:${p.code}`); } catch { /* */ }
    (async () => {
      try {
        const r = await fetch(`/api/outing/${p.code}/join-info`);
        const d: any = await r.json().catch(() => ({}));
        if (!mounted.current) return;
        if (d.ok && d.managed && d.orgId && d.pub) { setInfo({ orgId: d.orgId, pub: d.pub, outingName: d.outingName, courseName: d.courseName, walkupMode: d.walkupMode || "staff" }); setPhase("find"); }
        else { location.replace(`${location.pathname}${location.search}#/r/${p.code}`); } // plain round — open it directly
      } catch { if (mounted.current) setPhase("notfound"); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const search = useCallback(async () => {
    if (!info) return;
    const name = q.trim();
    if (name.length < 2) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/reg/find`, { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, body: JSON.stringify({ orgId: info.orgId, pub: info.pub, name }) });
      const d: any = await r.json().catch(() => ({}));
      if (!mounted.current) return;
      setMatches(d.ok ? (d.matches || []) : []);
      setSearched(true);
    } catch { if (mounted.current) setMatches([]); } finally { if (mounted.current) setBusy(false); }
  }, [info, q]);

  const pick = (m: M) => {
    if (!info) return;
    if (m.placed !== false && m.group != null) location.hash = `#/gci/${info.orgId}/${info.pub}/${m.group}`;
    else setWalkupMsg("You're registered — see the starter or pro shop for your group, then search your name here to check in.");
  };
  const opRef = useRef<Record<string, string>>({}); // stable opId per name, reused across retries (idempotency)

  // D5 — no candidate slot fit. Offer a walk-up per the staff-configured mode.
  const walkup = async (confirm = false) => {
    if (!info) return;
    const name = q.trim();
    if (name.length < 2) return;
    setBusy(true); setDupConfirm(false);
    try {
      const key = name.toLowerCase();
      if (!opRef.current[key]) { const b = new Uint8Array(12); crypto.getRandomValues(b); opRef.current[key] = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""); }
      const opId = opRef.current[key]; // stable across retries so a lost response never double-registers
      const r = await fetch(`/api/reg/walkup`, { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, body: JSON.stringify({ orgId: info.orgId, pub: info.pub, name, confirm, opId }) });
      const d: any = await r.json().catch(() => ({}));
      if (!mounted.current) return;
      if (d.ok && d.pending) setWalkupMsg("Request sent. A staff member will approve you shortly — then search your name again to join your group.");
      else if (d.ok && d.status === "registered" && d.placed && d.group != null) { location.hash = `#/gci/${info.orgId}/${info.pub}/${d.group}`; } // seated — straight to check-in
      else if (d.ok && d.status === "registered") setWalkupMsg("You're added to the outing. See the starter for your group, then search your name here to check in.");
      else if (d.ok && d.status === "waitlisted") setWalkupMsg("You're on the waitlist — the pro shop will seat you if a spot opens. Check back with the starter.");
      else if (d.needsConfirm) setDupConfirm(true);
      else setWalkupMsg("Couldn't add you just now. Please see the pro shop.");
    } catch { if (mounted.current) setWalkupMsg("Couldn't add you just now. Please see the pro shop."); } finally { if (mounted.current) setBusy(false); }
  };

  if (phase === "notfound") return <div className="gci-wrap"><div className="gci-card gci-note"><AlertTriangle size={20} /> <span>We couldn't find that outing. Check the code with the organizer.<HomeLink /></span></div></div>;
  if (phase === "loading") return <div className="gci-wrap"><div className="gci-card gci-note">Finding your outing…</div></div>;

  return (
    <div className="gci-wrap">
      <div className="gci-card">
        <div className="gci-head">
          <div className="gci-eyebrow"><Flag size={13} /> Join outing</div>
          <h1 className="gci-title">{info?.outingName || "Your outing"}</h1>
          {info?.courseName && <div className="gci-sub">{info.courseName}</div>}
        </div>
        <p className="gci-signin">{signedIn ? <><User size={13} /> Signed in as {getAccount()?.name || "your account"}</> : <>Not signed in — your scores save to this device</>}</p>
        <p className="gci-instruct">Find your name to join your group.</p>
        <form className="join-search" onSubmit={(e) => { e.preventDefault(); search(); }}>
          <span className="join-search-ic"><Search size={16} /></span>
          <input className="join-in" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type your name" autoFocus maxLength={40} />
          <button className="join-go" type="submit" disabled={busy || q.trim().length < 2}>Find</button>
        </form>
        {matches && matches.length > 0 && (
          <div className="gci-list join-list">
            {matches.map((m) => (
              <button key={m.golferId} className="join-match" onClick={() => pick(m)}>
                <span className="gci-left">
                  <span className="gci-name">{m.name}{m.mine && <span className="gci-you">You</span>}{m.taken && !m.mine && <span className="gci-taken">taken</span>}</span>
                  <span className="join-grp">Group {m.group}</span>
                </span>
                <ChevronRight size={18} />
              </button>
            ))}
          </div>
        )}
        {searched && matches && matches.length === 0 && !walkupMsg && !dupConfirm && (
          <div className="join-walkup">
            <p className="gci-notice">No match for "{q.trim()}" yet.</p>
            {info?.walkupMode === "open" && <button className="join-go wide" disabled={busy} onClick={() => walkup(false)}>Add me to the outing</button>}
            {info?.walkupMode === "pending" && <button className="join-go wide" disabled={busy} onClick={() => walkup(false)}>Request to join</button>}
            {info?.walkupMode === "staff" && <p className="gci-hint">Please see the pro shop or starter to be added to the outing.</p>}
          </div>
        )}
        {dupConfirm && (
          <div className="join-walkup">
            <p className="gci-notice">A golfer named "{q.trim()}" is already in this outing.</p>
            <button className="join-go wide" disabled={busy} onClick={() => { setDupConfirm(false); search(); }}>That's me — find my spot</button>
            <button className="gci-me" disabled={busy} onClick={() => walkup(true)}>I'm a different golfer — add me</button>
          </div>
        )}
        {walkupMsg && <p className="gci-notice">{walkupMsg}</p>}
        <p className="gci-hint">Entering the code identifies you only. Scoring opens from your personal invitation once you're at your group.</p>
      </div>
    </div>
  );
}
