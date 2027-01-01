import { useEffect, useRef, useState } from "react";
import { Search, MapPin } from "lucide-react";
import { Dialog } from "../ui/Dialog";
import { authHeaders } from "../../lib/account";
import { setDisplayCourse } from "../../lib/courseDisplay";
import { validCourseId, courseLayouts } from "../../lib/courseMapIdentity";

// DISPLAY-B — staff choose the course their displays draw. Only courses GS2 already holds (a catalog identity) can be
// chosen: the display then loads that course's map through the same path golfers use. Nothing is typed in by hand.
type Hit = { id: string; name: string; where?: string };
export default function DisplayCourseDialog({ orgId, onClose, onSaved, add }: { orgId: string; onClose: () => void; onSaved: () => void; /** GAP3: add to the club's list instead of replacing the default */ add?: boolean }) {
  const [nines, setNines] = useState<{ hit: Hit; layouts: { layout: string | null; label: string }[] } | null>(null);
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
  const save = async (h: Hit, layout: string | null) => {
    setBusy(h.id); setErr("");
    const r = await setDisplayCourse(orgId, { courseId: h.id, layout, add: !!add });
    setBusy("");
    if (r.ok) onSaved(); else setErr(r.error || "Couldn't save the course.");
  };
  // GAP3 — a facility with named nines: the catalog's own card says which nines exist. With more than two there is no
  // whole-course map, so staff say which two the display shows; with exactly two the whole course is offered as well.
  const pick = async (h: Hit) => {
    setBusy(h.id); setErr("");
    let lays: { layout: string | null; label: string }[] = [];
    try { const d: any = await (await fetch(`/api/courses/${encodeURIComponent(h.id)}`, { headers: authHeaders(), cache: "no-store" })).json(); lays = courseLayouts(d?.holes || d?.course?.holes || []); } catch { /* saved as a whole course; the server refuses if it cannot be */ }
    const composed = lays.filter((l) => l.layout);
    if (!composed.length) { await save(h, null); return; }
    const nNines = new Set(composed.flatMap((l) => String(l.layout).slice(2).split("+"))).size;
    setBusy(""); setNines({ hit: h, layouts: nNines > 2 ? composed : lays });
  };
  return (
    <Dialog title={add ? "Add a course to your displays" : "Course on your displays"} onClose={onClose} testId="dsp-course-dialog" className="sheet m9-dialog dsp-dialog" backdropClassName="modal dsp-modal" focusFirst>
      <p className="dsp-dialog-note" style={{ marginTop: 0 }}>The course stays on your Live Course view and clubhouse screens whether or not groups are out.</p>
      <label className="dsp-search"><Search size={16} aria-hidden="true" /><input className="cm-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for your course" aria-label="Search for your course" /></label>
      {err && <div className="cm-msg" role="alert">{err}</div>}
      {nines && <div className="dsp-nines" data-testid="dsp-nines">
        <p className="dsp-dialog-note"><b>{nines.hit.name}</b> is played as nines. Choose what this display course shows.</p>
        {nines.layouts.map((l) => <button key={l.layout || "whole"} className="dsp-hit" disabled={!!busy} data-layout={l.layout || ""} onClick={() => save(nines.hit, l.layout)}><MapPin size={16} aria-hidden="true" /><span><b>{l.layout ? l.label.replace(/ nines$/, "") : "Whole course"}</b></span></button>)}
      </div>}
      <div className="dsp-hits" hidden={!!nines}>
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
