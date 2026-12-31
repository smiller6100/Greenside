// [P13-NAV] Course Management's own menu, in one place: the console's side menu (screens/CourseMgmt) and, from 1024 px,
// the rail beside a club event being created or run (components/desk8/DesktopShell). The golfer menu is never shown
// beside a club event, so the two never look like one another.
import { useEffect, useState } from "react";
import { LayoutGrid, Flag, Activity, BarChart3, CalendarDays, Settings as SettingsIcon, ChevronLeft, Landmark } from "lucide-react";
import { getOrg, type OrgRole } from "../../lib/org";
import { currentAcct } from "../../lib/compContext";
import { cmBackOf } from "../../lib/navRoutes";
import { rememberClub } from "../../lib/facilityComp";

export type CmSection = "overview" | "outings" | "tournaments" | "leagues" | "cups" | "live" | "clubhouse" | "reports" | "course" | "staff" | "settings";
export type EventSection = "outings" | "tournaments" | "leagues" | "cups";
export const EVENT_SECTIONS: CmSection[] = ["outings", "tournaments", "leagues", "cups"];
/** Course Management has six places. One that holds several sections opens on the one this person was in last, and a switch on top of it moves between them. */
export type CmPlace = { id: string; label: string; icon: any; sections: CmSection[]; may?: (r: OrgRole | "") => boolean };
const admin = (r: OrgRole | "") => r === "owner" || r === "admin", runs = (r: OrgRole | "") => admin(r) || r === "manager" || r === "proshop";
/** who keeps the course from day to day (`setCourse` in worker/org.ts) */
export const sets = (r: OrgRole | "") => runs(r) || r === "superintendent";
export const CM_PLACES: CmPlace[] = [
  { id: "overview", label: "Overview", icon: LayoutGrid, sections: ["overview"] },
  { id: "live", label: "Live Course", icon: Activity, sections: ["live", "clubhouse"] },
  { id: "events", label: "Events", icon: CalendarDays, sections: EVENT_SECTIONS },
  { id: "course", label: "Course Setup", icon: Landmark, sections: ["course"], may: sets },
  { id: "reports", label: "Intelligence", icon: BarChart3, sections: ["reports"] },
  { id: "management", label: "Management", icon: SettingsIcon, sections: ["staff", "settings"], may: runs },
];
export const canSee = (s: CmSection, r: OrgRole | "") => (s === "staff" ? admin(r) : CM_PLACES.find((x) => x.sections.includes(s))?.may?.(r) ?? true);
const lastIn = (): string => { try { return sessionStorage.getItem("gs:cm:comp") || ""; } catch { return ""; } };
/** The section a place opens on. `counts`: the formats this club uses, for the first visit to Events. */
export function openingOf(x: CmPlace, r: OrgRole | "", counts?: Partial<Record<CmSection, number>>): CmSection {
  if (x.id === "events") { const l = lastIn() as CmSection; return EVENT_SECTIONS.includes(l) ? l : EVENT_SECTIONS.find((s) => (counts?.[s] || 0) > 0) ?? "outings"; }
  return x.sections.find((s) => canSee(s, r)) ?? x.sections[0];
}

export function CmNavItems({ section, role, counts, go }: { section: CmSection | null; role: OrgRole | ""; counts?: Partial<Record<CmSection, number>>; go: (s: CmSection) => void }) {
  return (
    <div className="cm-nav">
      {CM_PLACES.filter((x) => x.may?.(role) ?? true).map((x) => { const on = !!section && x.sections.includes(section); return (
        <button key={x.id} data-place={x.id} className={on ? "on" : ""} aria-current={on ? "page" : undefined} onClick={() => go(on && x.id === "events" ? section! : openingOf(x, role, counts))}><x.icon size={18} /><span>{x.label}</span></button>); })}
    </div>
  );
}

/** The switch between the sections of one place. */
export function SectionSwitch<T extends string>({ label, items, cur, go }: { label: string; items: { id: T; label: string; Icon: any; n?: number }[]; cur: T; go: (s: T) => void }) {
  return (
    <div className="cc-wrap-q">{/* [DESK8] container for the switch's width-based layout */}<div className="cc-switch" role="tablist" aria-label={label}>
      {items.map(({ id, label: l, Icon, n }) => <button key={id} role="tab" aria-selected={cur === id} className={cur === id ? "on" : ""} onClick={() => go(id)}><Icon size={15} /><span>{l}</span>{n ? <em>{n}</em> : null}</button>)}
    </div></div>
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
      <CmNavItems section={cur} role={club?.role || ""} go={(s) => { rememberClub(orgId); location.hash = "#/org/" + s; }} />
      <div className="cm-side-foot"><button className="cm-backgolf" onClick={() => { location.hash = ""; }}><ChevronLeft size={16} /> Back to GS2 Golf</button></div>
    </aside>
  );
}
