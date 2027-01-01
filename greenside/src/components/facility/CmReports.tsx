// Course Management > Intelligence: what the course is like (Package 16) and how fast it plays, and one day, week or month as a report. The tab stays for the visit.
import { useState } from "react";
import CourseIntel from "../CourseIntel";
import PaceReports from "../PaceReports";
import CmOpsReport from "./CmOpsReport";
let last: "course" | "pace" | "report" = "course";
export default function CmReports({ orgId, club, tz }: { orgId: string; club: string; tz?: string | null }) {
  const [tab, setTab] = useState(last), go = (t: typeof last) => { last = t; setTab(t); };
  return <>
    <div className="coi-seg coi-tabs" role="tablist" aria-label="Intelligence">{([["course", "Course"], ["pace", "Pace of play"], ["report", "Report"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} data-testid={"cmr-" + k} onClick={() => go(k)}>{l}</button>)}</div>
    {tab === "course" ? <CourseIntel key={orgId} orgId={orgId} tz={tz} /> : tab === "pace" ? <PaceReports orgId={orgId} tz={tz} /> : <CmOpsReport key={orgId} orgId={orgId} club={club} tz={tz} />}
  </>;
}
