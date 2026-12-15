import { useEffect, useRef, useState } from "react";
import { Search, X, MapPin, Star, ChevronRight, Check } from "lucide-react";
import { recordCourse, favorites as favCourses, recentsNonFav } from "../lib/courses";

// Shared course selection for HISTORICAL import — reuses the SAME course-discovery architecture as everyday
// play: /api/courses/search for name lookup, /api/courses/{id} for the authoritative scorecard (par, SI,
// yardage, tees, rating/slope), plus the favorites/recents from lib/courses. Nothing here fabricates course
// data: if the catalog has no par/SI/yardage for a hole, it stays unknown. A manual unmatched fallback is
// always offered so a round from an un-catalogued course is never blocked.
export type CoursePick = {
  id: string | null;            // stable catalog id, or null for a manual unmatched course
  name: string;
  where?: string;
  holes: number;                // 9 or 18 (after the layout choice)
  pars: (number | null)[] | null;   // authoritative pars for the chosen layout, or null when unknown
  si?: (number | null)[] | null;    // stroke index, when the catalog has it
  teeName?: string;
  layout?: "18" | "front9" | "back9";
};
type Hit = { id: string; name: string; where: string; lat: number | null; lng: number | null };
type Detail = {
  id: string; name: string; where: string;
  holes: { num: number; par: number | null; si: number | null; nine?: string | null }[];
  tees: { name: string; rating: number | null; slope: number | null }[];
  defaultTee: string;
};

export default function CoursePicker({ open, onClose, onPick }: {
  open: boolean; onClose: () => void; onPick: (pick: CoursePick) => void;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Hit[]>([]);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [tee, setTee] = useState("");
  const [layout, setLayout] = useState<"18" | "front9" | "back9">("18");
  const [err, setErr] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const searchSeq = useRef(0);

  useEffect(() => {
    if (open) { setQ(""); setResults([]); setDetail(null); setErr(""); setLayout("18"); setTimeout(() => inputRef.current?.focus(), 60); }
  }, [open]);

  // Debounced name search — same endpoint everyday play uses.
  useEffect(() => {
    if (!open || detail) return;
    const term = q.trim();
    if (term.length < 2) { setResults([]); return; }
    const seq = ++searchSeq.current;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await fetch(`/api/courses/search?q=${encodeURIComponent(term)}`);
        const d: any = await r.json().catch(() => ({}));
        if (seq === searchSeq.current) setResults((d.courses || []).slice(0, 12));
      } catch { if (seq === searchSeq.current) setResults([]); }
      finally { if (seq === searchSeq.current) setLoading(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [q, open, detail]);

  if (!open) return null;

  const favs: Hit[] = (() => { try { return favCourses() as any; } catch { return []; } })();
  const recents: Hit[] = (() => { try { return recentsNonFav() as any; } catch { return []; } })();
  const quick = q.trim().length < 2 ? [...favs.map((h) => ({ h, fav: true })), ...recents.map((h) => ({ h, fav: false }))].slice(0, 8) : [];

  async function choose(hit: Hit) {
    setLoading(true); setErr("");
    try { recordCourse(hit as any); } catch { /* remembering must never block */ }
    try {
      let r = await fetch(`/api/courses/${hit.id}`);
      if (!r.ok && (r.status === 429 || r.status >= 500)) { await new Promise((res) => setTimeout(res, 600)); r = await fetch(`/api/courses/${hit.id}`); }
      if (!r.ok) { setErr(r.status === 404 ? "No scorecard on file for that course yet — you can still enter it as an unmatched course below." : "Couldn't load that course. Try again, or enter it manually below."); setLoading(false); return; }
      const data: any = await r.json();
      const holes = (data.holes || []).map((h: any) => ({ num: h.num, par: h.par ?? null, si: h.si ?? null, nine: h.nine ?? null }));
      if (!holes.length) { setErr("That course has no scorecard data yet — enter it as an unmatched course below."); setLoading(false); return; }
      const tees = (data.tees || []).map((t: any) => ({ name: String(t.name), rating: t.rating ?? null, slope: t.slope ?? null }));
      setDetail({ id: String(data.id || hit.id), name: data.name || hit.name, where: data.where || hit.where || "", holes, tees } as Detail);
      setTee(data.defaultTee || tees[0]?.name || "");
      setLayout("18");
    } catch { setErr("Couldn't load that course. Try again, or enter it manually below."); }
    finally { setLoading(false); }
  }

  function confirm() {
    if (!detail) return;
    const is18 = detail.holes.length === 18;
    const slice = !is18 || layout === "18" ? detail.holes : layout === "front9" ? detail.holes.slice(0, 9) : detail.holes.slice(9, 18);
    const pars = slice.map((h) => (typeof h.par === "number" ? h.par : null));
    const si = slice.map((h) => (typeof h.si === "number" ? h.si : null));
    const anyPar = pars.some((p) => p != null);
    const anySi = si.some((s) => s != null);
    onPick({
      id: detail.id, name: detail.name, where: detail.where,
      holes: slice.length, pars: anyPar ? pars : null, si: anySi ? si : null,
      teeName: tee || undefined, layout: is18 ? layout : "18",
    });
    onClose();
  }

  function useManual() {
    const name = q.trim();
    onPick({ id: null, name, holes: 18, pars: null, si: null });
    onClose();
  }

  return (
    <div className="modal" onClick={onClose}>
      <div className="sheet cp-sheet" role="dialog" aria-modal="true" aria-label="Select course" onClick={(e) => e.stopPropagation()}>
        <div className="ag-head">
          <h3>{detail ? "Confirm course" : "Select course"}</h3>
          <button className="ag-x" onClick={onClose} aria-label="close"><X size={20} /></button>
        </div>

        {!detail ? (
          <>
            <div className="ag-search">
              <Search size={17} />
              <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value.slice(0, 60))} placeholder="Search by course name or town" autoCorrect="off" />
              {q && <button className="ag-clr" onClick={() => setQ("")} aria-label="clear"><X size={15} /></button>}
            </div>
            {err && <div className="ag-hint">{err}</div>}
            <div className="ag-scroll">
              {quick.length > 0 && (
                <div className="ag-sec">
                  <div className="ag-lbl">Favorites &amp; recent</div>
                  {quick.map(({ h, fav }) => (
                    <button key={h.id} className="ag-row" onClick={() => choose(h)}>
                      <span className="ag-av">{fav ? <Star size={15} /> : <MapPin size={15} />}</span>
                      <span className="ag-nm">{h.name}{h.where ? <em>{h.where}</em> : null}</span>
                      <ChevronRight size={16} className="ag-pl" />
                    </button>
                  ))}
                </div>
              )}
              {q.trim().length >= 2 && (
                <div className="ag-sec">
                  <div className="ag-lbl">{loading ? "Searching…" : "Results"}</div>
                  {results.map((h) => (
                    <button key={h.id} className="ag-row" onClick={() => choose(h)}>
                      <span className="ag-av"><MapPin size={15} /></span>
                      <span className="ag-nm">{h.name}{h.where ? <em>{h.where}</em> : null}</span>
                      <ChevronRight size={16} className="ag-pl" />
                    </button>
                  ))}
                  {!loading && !results.length && <div className="ag-hint">No matches found.</div>}
                </div>
              )}
              {q.trim().length >= 2 && (
                <button className="ag-guest" onClick={useManual}>Use “{q.trim()}” as an unmatched course</button>
              )}
            </div>
          </>
        ) : (
          <div className="ag-scroll">
            <div className="cp-picked">
              <div className="cp-picked-nm">{detail.name}</div>
              {detail.where && <div className="cp-picked-wh">{detail.where}</div>}
            </div>
            {detail.holes.length === 18 && (
              <div className="cp-group">
                <div className="ag-lbl">Layout</div>
                <div className="cp-seg">
                  {([["18", "Full 18"], ["front9", "Front 9"], ["back9", "Back 9"]] as const).map(([v, lab]) => (
                    <button key={v} className={layout === v ? "on" : ""} onClick={() => setLayout(v)}>{lab}</button>
                  ))}
                </div>
              </div>
            )}
            {detail.tees.length > 1 && (
              <div className="cp-group">
                <div className="ag-lbl">Tees</div>
                <div className="cp-tees">
                  {detail.tees.map((t) => (
                    <button key={t.name} className={tee === t.name ? "on" : ""} onClick={() => setTee(t.name)}>
                      {tee === t.name ? <Check size={14} /> : null}{t.name}{t.rating != null && t.slope != null ? <em>{t.rating}/{t.slope}</em> : null}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="cp-foot">
              <button className="ag-cancel" onClick={() => setDetail(null)}>Back</button>
              <button className="ag-done" onClick={confirm}>Use this course</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
