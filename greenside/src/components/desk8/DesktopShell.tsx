// [DESK8] #24 — responsive golfer shell. Below 1024 px it is invisible (display: contents; the mobile-first layout is
// byte-for-byte what it was). From 1024 px the golfer menu that lives in Home's drawer becomes a persistent left rail
// (the SAME GolferNavItems component, so there is still exactly one golfer menu), Home's menu button is hidden (no
// duplicated navigation), and the screen beside it uses the width (see the "DESK8" CSS block: History list + detail,
// Stats in columns, leaderboards, Cup hub, league and tournament split panels).
// Not wrapped: the round / hole view (approved playing layout), Course Management (its own shell), the public
// spectator / clubhouse display pages and sign-up / join / check-in flows.
import GolfBell from "../play/GolfBell"; // P14-D
import type { ReactNode } from "react";
import { useMediaQuery } from "../../lib/useScrollLock";
import { getAccount } from "../../lib/account";
import { GolferNavItems } from "../intelnav/GolferNav";
import { navIdOf } from "../../lib/deskNav";
import { cmOrgOf } from "../../lib/navRoutes"; import { CmRail } from "../facility/CmNav"; // P13-NAV

export { DESK_QUERY } from "../../lib/deskNav";
import { DESK_QUERY } from "../../lib/deskNav";

/** P12 §3 — the rail opens the full-screen Course Data Admin workspace (its own route; no Home sheet). */
function openCourseAdmin() { location.hash = "#/admin"; }

export default function DesktopShell({ hash, enabled, children }: { hash: string; enabled: boolean; children: ReactNode }) {
  const wide = useMediaQuery(DESK_QUERY);
  const on = wide && enabled;
  const cur = navIdOf(hash);
  const cm = cmOrgOf(hash); // P13-NAV: a club event being created or run keeps Course Management's menu beside it
  return (
    <div className={"dk-shell" + (on ? " dk-on" : "")} data-dk-screen={on ? (cur || "other") : undefined}>
      {on && cm && <CmRail orgId={cm} hash={hash} />}
      {on && !cm && (
        <aside className="dk-rail" aria-label="GS2 menu">
          <div className="dk-head">
          <a className="dk-brand" href="#" onClick={(e) => { e.preventDefault(); location.hash = ""; }} aria-label="GS2 home">
            <img className="gs2mark gs2mark-coastal" src="/gs2-logo-coastal.png" width="720" height="257" alt="GS2" decoding="async" /><img className="gs2mark gs2mark-apex" src="/gs2-logo-apex.png" width="720" height="257" alt="" aria-hidden="true" decoding="async" />{/* DESIGN9: palette-matched wordmarks; CSS shows the one for the appearance */}
          </a>
          <GolfBell className="dk-bell" />
          </div>
          <GolferNavItems signedIn={!!getAccount()} roundsCount={0} /* no count badge: a badge means "needs attention" (PREMIUM_AUDIT redundancy #7) */ current={cur} onClose={() => { /* persistent rail: nothing to close */ }} onAdmin={openCourseAdmin} />
        </aside>
      )}
      <div className="dk-main">{children}</div>
    </div>
  );
}
