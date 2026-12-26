// Package 13 (K) — course, date, time and holes of a planned round. Every one of them may stay open: "undecided" is an
// answer. Used to propose a round, to change it, and to suggest another time or course.
import { MapPin, X } from "lucide-react";
import CoursePicker, { type CourseHit } from "../CoursePicker";
import { getAccount } from "../../lib/account";
import { todayIso } from "../../lib/plays";
import type { PlayCourse } from "../../lib/playPlan";

export type PlayFields = { course: PlayCourse | null; date: string; time: string; holes: 9 | 18 };
const position = () => new Promise<{ lat: number; lng: number }>((res, rej) => (navigator.geolocation ? navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude }), rej, { timeout: 12000, maximumAge: 60000 }) : rej(new Error("none"))));

export default function PlayForm({ v, set, suggest }: { v: PlayFields; set: (v: PlayFields) => void; suggest?: boolean }) {
  const pick = (h: CourseHit, d?: any) => set({ ...v, course: { id: d?.id != null ? String(d.id) : h.id || null, name: d?.name || h.name, where: d?.where || h.where || "", lat: d?.lat ?? h.lat, lng: d?.lng ?? h.lng }, ...(d?.holes?.length === 9 && !suggest ? { holes: 9 as const } : {}) });
  return (<>
    <div className="field"><span>Course</span>
      {v.course ? (
        <div className="coursecard" data-testid="pl-course"><div className="cc-info"><b className="pl-cname">{v.course.name}</b>{v.course.where && <div className="cc-meta">{v.course.where}</div>}</div>
          <button type="button" className="rm" aria-label="Clear the course" onClick={() => set({ ...v, course: null })}><X size={15} /></button></div>
      ) : (
        <CoursePicker variant="inline" signedIn={!!getAccount()} getPosition={position} onLoaded={(d, h) => pick(h, d)} onLoadError={(h) => pick(h)} msgAction={null}>
          <p className="hint left"><MapPin size={14} aria-hidden="true" /> {suggest ? "Leave empty to keep the course." : "Not sure yet? Leave it empty and decide together."}</p>
        </CoursePicker>
      )}
    </div>
    <div className="pl-two">
      <label className="field"><span>Date</span><input className="pl-in" type="date" min={todayIso()} value={v.date} onChange={(e) => set({ ...v, date: e.target.value })} data-testid="pl-date" /></label>
      <label className="field"><span>Time</span><input className="pl-in" type="time" value={v.time} onChange={(e) => set({ ...v, time: e.target.value })} data-testid="pl-time" /></label>
    </div>
    {!suggest && <div className="field"><span>Holes</span>
      <div className="seg sub" role="group" aria-label="Holes">{([18, 9] as const).map((n) => <button type="button" key={n} className={`seg-btn ${v.holes === n ? "on" : ""}`} aria-pressed={v.holes === n} onClick={() => set({ ...v, holes: n })}>{n} holes</button>)}</div></div>}
  </>);
}
