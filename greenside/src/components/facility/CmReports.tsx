// Course Management > Reports: what the course is like (Package 16) and how fast it plays. The tab stays for the visit.
import { useState } from "react";
import CourseIntel from "../CourseIntel";
import PaceReports from "../PaceReports";
let last: "course" | "pace" = "course";
export default function CmReports({ orgId }: { orgId: string }) {
  const [tab, setTab] = useState(last), go = (t: typeof last) => { last = t; setTab(t); };
  return <>
    <div className="coi-seg coi-tabs" role="tablist" aria-label="Reports">{([["course", "Course intelligence"], ["pace", "Pace of play"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} data-testid={"cmr-" + k} onClick={() => go(k)}>{l}</button>)}</div>
    {tab === "course" ? <CourseIntel key={orgId} orgId={orgId} /> : <PaceReports orgId={orgId} />}
  </>;
}
