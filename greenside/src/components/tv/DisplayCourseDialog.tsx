import { useEffect, useRef, useState } from "react";
import { Search, MapPin } from "lucide-react";
import { Dialog } from "../ui/Dialog";
import { authHeaders } from "../../lib/account";
import { setDisplayCourse } from "../../lib/courseDisplay";
import { validCourseId } from "../../lib/courseMapIdentity";

// DISPLAY-B — staff choose the course their displays draw. Only courses GS2 already holds (a catalog identity) can be
// chosen: the display then loads that course's map through the same path golfers use. Nothing is typed in by hand.
type Hit = { id: string; name: string; where?: string };
export default function DisplayCourseDialog({ orgId, onClose, onSaved }: { orgId: string; onClose: () => void; onSaved: () => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const seq = useRef(0);
  useEffect(() => {
    const s = q.trim(); if (s.length < 2) { setHits(null); return; }
    const my = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const d: any = await (await fetch(`/api/courses/search?q=${encodeURIComponent(s)}`, { headers: authHeaders(), cache: "no-store" })).json();
        if (my !== seq.current) return;
        setHits((Array.isArray(d?.courses) ? d.courses : []).filter((c: any) => validCourseId(c?.id) && !c.sandbox).map((c: any) => ({ id: c.id, name: String(c.name || "Course"), where: c.where ? String(c.where) : "" })));
      } catch { if (my === seq.current) setHits([]); }
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const pick = async (h: Hit) => {
    setBusy(h.id); setErr("");
    const r = await setDisplayCourse(orgId, { courseId: h.id });
    setBusy("");
    if (r.ok) onSaved(); else setErr(r.error || "Couldn't save the course.");
  };
  return (
    <Dialog title="Course on your displays" onClose={onClose} testId="dsp-course-dialog" className="sheet m9-dialog dsp-dialog" backdropClassName="modal dsp-modal" focusFirst>
      <p className="dsp-dialog-note" style={{ marginTop: 0 }}>The course stays on your Live Course view and clubhouse screens whether or not groups are out.</p>
      <label className="dsp-search"><Search size={16} aria-hidden="true" /><input className="cm-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for your course" aria-label="Search for your course" /></label>
      {err && <div className="cm-msg" role="alert">{err}</div>}
      <div className="dsp-hits">
        {hits && hits.length === 0 && <p className="dsp-dialog-note">No saved course matches. A course appears here once an outing, tournament or round has been set up on it.</p>}
        {(hits || []).map((h) => (
          <button key={h.id} className="dsp-hit" disabled={!!busy} data-cid={h.id} onClick={() => pick(h)}>
            <MapPin size={16} aria-hidden="true" /><span><b>{h.name}</b>{h.where ? <small>{h.where}</small> : null}</span>{busy === h.id ? <span className="spin sm" /> : null}
          </button>
        ))}
      </div>
    </Dialog>
  );
}
