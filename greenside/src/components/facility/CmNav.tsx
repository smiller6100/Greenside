// [P13-NAV] Course Management's own menu, in one place: the console's side menu (screens/CourseMgmt) and, from 1024 px,
// the rail beside a club event being created or run (components/desk8/DesktopShell). The golfer menu is never shown
// beside a club event, so the two never look like one another.
import { useEffect, useState } from "react";
import { LayoutGrid, Flag, Trophy, Activity, Building2, BarChart3, Users, Settings as SettingsIcon, Medal, Swords, ChevronLeft, Landmark } from "lucide-react";
import { getOrg, type OrgRole } from "../../lib/org";
import { currentAcct } from "../../lib/compContext";
import { cmBackOf } from "../../lib/navRoutes";
import { rememberClub } from "../../lib/facilityComp";

export type CmSection = "overview" | "outings" | "tournaments" | "leagues" | "cups" | "live" | "clubhouse" | "reports" | "course" | "staff" | "settings";
export type EventSection = "outings" | "tournaments" | "leagues" | "cups";
export const EVENT_SECTIONS: CmSection[] = ["outings", "tournaments", "leagues", "cups"];
export const CM_NAV: { id: CmSection; label: string; icon: any; admin?: boolean; group?: string }[] = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "outings", label: "Outings", icon: Flag, group: "Events" },
  { id: "tournaments", label: "Tournaments", icon: Medal },
  { id: "leagues", label: "Leagues", icon: Trophy },
  { id: "cups", label: "Ryder Cup", icon: Swords },
  { id: "live", label: "Live Course", icon: Activity, group: "On the course" },
  { id: "clubhouse", label: "Clubhouse", icon: Building2 },
  { id: "reports", label: "Reports", icon: BarChart3 },
  { id: "course", label: "Course", icon: Landmark, admin: true, group: "Club" },
  { id: "staff", label: "Staff", icon: Users, admin: true },
  { id: "settings", label: "Settings", icon: SettingsIcon, admin: true },
];

export function CmNavItems({ section, admin, counts, go }: { section: CmSection | null; admin: boolean; counts?: Partial<Record<CmSection, number>>; go: (s: CmSection) => void }) {
  return (
    <div className="cm-nav">
      {CM_NAV.map((n) => (n.admin && !admin) ? null : (
        <div key={n.id} style={{ display: "contents" }}>{n.group && <div className="cm-navlbl">{n.group}</div>}
          <button className={section === n.id ? "on" : ""} aria-current={section === n.id ? "page" : undefined} onClick={() => go(n.id)}><n.icon size={18} /><span>{n.label}</span>{counts?.[n.id] ? <span className="cc-navct">{counts[n.id]}</span> : null}</button></div>
      ))}
    </div>
  );
}

// The club's name and this account's role, for the rail's heading (display only: the server checks every action).
const CLUBS = new Map<string, { name: string; role: OrgRole | "" }>();
export function noteClub(orgId: string, name: string, role: OrgRole | "") { if (orgId) CLUBS.set(currentAcct() + "|" + orgId, { name, role }); }

export function CmRail({ orgId, hash }: { orgId: string; hash: string }) {
  const key = currentAcct() + "|" + orgId;
  const [, setN] = useState(0);
  const club = CLUBS.get(key);
  useEffect(() => {
    if (CLUBS.has(key) || !currentAcct()) return; let live = true; // opened straight on a club event (a refresh or a link)
    getOrg(orgId).then((v) => { if (live && v) { noteClub(orgId, v.org.name || "", (v.role || "") as OrgRole | ""); setN((x) => x + 1); } }).catch(() => { /* the heading stays generic */ });
    return () => { live = false; };
  }, [key, orgId]);
  const cur = (cmBackOf(hash) || "").replace("#/org/", "") as CmSection;
  return (
    <aside className="dk-rail cm-rail" role="navigation" aria-label="Course management menu">
      <div className="cm-brand"><div className="mk"><Flag size={17} aria-hidden="true" /></div>
        <div style={{ minWidth: 0 }}><div className="bn">{club?.name || "Course management"}</div><div className="bm">Course Mgmt</div></div></div>
      <CmNavItems section={cur} admin={club?.role === "owner" || club?.role === "admin"} go={(s) => { rememberClub(orgId); location.hash = "#/org/" + s; }} />
      <div className="cm-side-foot"><button className="cm-backgolf" onClick={() => { location.hash = ""; }}><ChevronLeft size={16} /> Back to GS2 Golf</button></div>
    </aside>
  );
}
