// Package 13 (H) — where an invitation link or code lands: what it is, and one tap to the event's own screen (whose
// sign-in rules are unchanged). A planned round has its own reply page, so it opens straight away.
import { useCallback, useEffect, useState } from "react";
import HomeLink from "../components/ui/HomeLink";
import { openInvite, prettyCode, isStandalone, isPhone } from "../lib/invites";
import { parseGs2Link } from "../lib/gs2Link";

const KIND: Record<string, string> = { round: "a round", outing: "an outing", league: "a league", cup: "a Ryder Cup", tournament: "a tournament", play: "play golf" };
const GONE = "This invitation is no longer open. Ask whoever sent it for a new one.";
export function InstalledHint({ code }: { code: string }) {
  if (isStandalone() || !isPhone()) return null;
  return <p className="iv-hint" data-testid="iv-installed">GS2 on your home screen? Open it there, tap Join and enter <b>{prettyCode(code)}</b>.</p>;
}
export default function Invite() {
  const code = (location.hash.match(/^#\/i\/([A-Za-z0-9]{12})$/) || [])[1]?.toUpperCase() || "";
  const [d, setD] = useState<any>(null);
  const load = useCallback(() => {
    setD(null); if (!code) { setD({ ok: false, error: "gone" }); return; }
    let on = true;
    void openInvite(code).then((r) => {
      if (!on) return;
      const l = r.ok ? parseGs2Link(r.to, location.origin) : null;                     // only a route this app may open
      if (r.ok && (!l || !l.ok || l.kind === "invite")) { setD({ ok: false, error: "gone" }); return; }
      if (r.ok && r.kind === "play") { try { sessionStorage.setItem("gs:inviteCode", code); } catch { /* */ } location.replace(`${location.pathname}${location.search}${r.to}`); return; }
      setD(r);
    });
    return () => { on = false; };
  }, [code]);
  useEffect(load, [load]);
  return (
    <main className="gci-wrap"><div className="gci-card iv-land" data-testid="invite-landing">
      {!d ? <p className="gci-instruct" role="status">Opening your invitation…</p> : d.ok ? (<>
        <div className="gci-eyebrow">You're invited to {KIND[d.kind] || "play"}</div>
        <h1 className="gci-title">{d.name || "GS2"}</h1>
        {d.sub && !d.name.includes(d.sub) && <div className="gci-sub">{d.sub}</div>}
        <button className="primary" data-testid="invite-open" onClick={() => { try { localStorage.removeItem(`gs:ended:${(d.to.match(/^#\/(?:r|join)\/(\w+)/) || [])[1]}`); } catch { /* */ } location.replace(`${location.pathname}${location.search}${d.to}`); }}>Open</button>
        <InstalledHint code={code} />
      </>) : (<>
        <h1 className="gci-title">{d.error === "ended" ? "This one is over" : d.error === "offline" ? "You're offline" : d.error === "busy" || d.error === "failed" ? "Couldn't open it" : "Invitation closed"}</h1>
        <p className="gci-instruct" role="alert">{d.error === "ended" ? "It was finished or cancelled. Ask the organizer if there is a new one." : d.error === "offline" ? "Connect to the internet to open your invitation." : d.error === "busy" || d.error === "failed" ? "Please try again in a moment." : GONE}</p>
        {["offline", "busy", "failed"].includes(d.error) && <button className="primary" onClick={() => load()}>Try again</button>}
        <HomeLink />
      </>)}
    </div></main>
  );
}
