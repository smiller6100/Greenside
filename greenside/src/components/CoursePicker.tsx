import { useEffect, useRef, useState } from "react";
import { Search, X, MapPin, Star, ChevronRight, Check } from "lucide-react";
import { recordCourse, favorites as favCourses, recentsNonFav } from "../lib/courses";

// Shared course selection for HISTORICAL import — reuses the SAME course-discovery architecture as everyday
// play: /api/courses/search for name lookup, /api/courses/{id} for the authoritative scorecard (par, SI,
// per-tee yardage, rating/slope), plus favorites/recents from lib/courses. Nothing here fabricates course
// data. A manual unmatched fallback (honoring the golfer's chosen hole count) is always offered.
//
// The pick carries the ORIGINAL hole numbers for the chosen layout (e.g. 10–18 for a back nine), so the
// imported round stores authoritative hole identities — never renumbered 1–9.
export type CoursePick = {
  id: string | null;                  // stable catalog id, or null for a manual unmatched course
  version: string | null;             // course version/snapshot id when the catalog provides one
  name: string;
  where?: string;
  holeNums: number[];                 // ORIGINAL hole numbers for the chosen layout, in play order
  pars: (number | null)[] | null;     // pars aligned to holeNums; null when no par data at all
  parsComplete: boolean;              // true only when EVERY hole in the layout has a reliable par
  si: (number | null)[] | null;       // stroke index aligned to holeNums, when the catalog has it
  yards: (number | null)[] | null;    // selected-tee yardages aligned to holeNums, when available
  teeName?: string;
  rating?: number | null;
  slope?: number | null;
  layout: "18" | "front9" | "back9" | "9";
  holes: number;
};
type Hit = { id: string; name: string; where: string; lat: number | null; lng: number | null };
type CourseHole = { num: number; par: number | null; si: number | null; nine?: string | null };
type TeeInfo = { name: string; rating: number | null; slope: number | null; yardsByNum: Record<number, number | null> };
type Detail = { id: string; version: string | null; name: string; where: string; holes: CourseHole[]; tees: TeeInfo[]; defaultTee: string };

export default function CoursePicker({ open, onClose, onPick, defaultHoles = 18, initialQuery = "" }: {
  open: boolean; onClose: () => void; onPick: (pick: CoursePick) => void; defaultHoles?: number; initialQuery?: string;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Hit[]>([]);
  const [searchState, setSearchState] = useState<"idle" | "loading" | "ok" | "error">("idle");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [tee, setTee] = useState("");
  const [layout, setLayout] = useState<"18" | "front9" | "back9" | "9">("18");
  const [err, setErr] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<Element | null>(null);
  const searchSeq = useRef(0);
  const detailSeq = useRef(0);

  useEffect(() => {
    if (open) {
      restoreRef.current = document.activeElement;
      setQ(initialQuery || ""); setResults([]); setSearchState("idle"); setDetail(null); setErr(""); setLayout("18");
      searchSeq.current++; detailSeq.current++;
      setTimeout(() => inputRef.current?.focus(), 60);
    } else if (restoreRef.current instanceof HTMLElement) {
      restoreRef.current.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Debounced name search — the SAME endpoint everyday play uses. Every effect run bumps the sequence so a
  // stale response (query changed / too short / picker closed / course picked) is dropped.
  useEffect(() => {
    if (!open || detail) return;
    const term = q.trim();
    const seq = ++searchSeq.current;
    if (term.length < 2) { setResults([]); setSearchState("idle"); return; }
    setSearchState("loading");
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/courses/search?q=${encodeURIComponent(term)}`);
        if (seq !== searchSeq.current) return;
        if (r.status === 429) { setSearchState("error"); setErr("Course search is busy — wait a moment and try again."); return; }
        if (!r.ok) { setSearchState("error"); setErr("Course search is unavailable right now."); return; }
        const d: any = await r.json().catch(() => ({}));
        if (seq !== searchSeq.current) return;
        setErr(""); setResults((d.courses || []).slice(0, 12)); setSearchState("ok");
      } catch { if (seq === searchSeq.current) { setSearchState("error"); setErr("Couldn't reach course search — check your connection."); } }
    }, 300);
    return () => clearTimeout(t);
  }, [q, open, detail]);

  if (!open) return null;

  const favs: Hit[] = (() => { try { return favCourses() as any; } catch { return []; } })();
  const recents: Hit[] = (() => { try { return recentsNonFav() as any; } catch { return []; } })();
  const quick = q.trim().length < 2 ? [...favs.map((h) => ({ h, fav: true })), ...recents.map((h) => ({ h, fav: false }))].slice(0, 8) : [];

  async function choose(hit: Hit) {
    const seq = ++detailSeq.current;        // invalidate any in-flight detail/search
    searchSeq.current++;
    setLoadingDetail(true); setErr("");
    try { recordCourse(hit as any); } catch { /* remembering must never block */ }
    try {
      let r = await fetch(`/api/courses/${hit.id}`);
      if (!r.ok && (r.status === 429 || r.status >= 500)) { await new Promise((res) => setTimeout(res, 600)); r = await fetch(`/api/courses/${hit.id}`); }
      if (seq !== detailSeq.current) return;  // superseded
      if (!r.ok) { setErr(r.status === 404 ? "No scorecard on file for that course yet — enter it as an unmatched course below." : r.status === 429 ? "Course data is busy — try again, or enter it manually below." : "Couldn't load that course. Try again, or enter it manually below."); setLoadingDetail(false); return; }
      const data: any = await r.json();
      if (seq !== detailSeq.current) return;
      // Validate course data rather than trusting it: pars/SI must be finite integers in range, and hole
      // numbers must be unique. Invalid values become null (never fabricated / never silently coerced).
      const seenNums = new Set<number>();
      const holes: CourseHole[] = (data.holes || []).map((h: any) => {
        const num = Number(h.num);
        const par = Number.isInteger(h.par) && h.par >= 1 && h.par <= 8 ? h.par : null;
        const si = Number.isInteger(h.si) && h.si >= 1 && h.si <= 18 ? h.si : null;
        return { num, par, si, nine: h.nine ?? null };
      }).filter((h: CourseHole) => Number.isFinite(h.num) && !seenNums.has(h.num) && (seenNums.add(h.num), true));
      if (!holes.length) { setErr("That course has no scorecard data yet — enter it as an unmatched course below."); setLoadingDetail(false); return; }
      const tees: TeeInfo[] = (data.tees || []).map((t: any) => {
        const yardsByNum: Record<number, number | null> = {};
        (t.holes || []).forEach((h: any) => { if (Number.isFinite(Number(h.num))) yardsByNum[Number(h.num)] = typeof h.yards === "number" ? h.yards : null; });
        return { name: String(t.name), rating: t.rating ?? null, slope: t.slope ?? null, yardsByNum };
      });
      const defaultTee = String(data.defaultTee || tees[0]?.name || "");
      setDetail({ id: String(data.id || hit.id), version: data.version != null ? String(data.version) : (data.rev != null ? String(data.rev) : null), name: String(data.name || hit.name), where: String(data.where || hit.where || ""), holes, tees, defaultTee });
      setTee(defaultTee);
      setLayout(holes.length === 9 ? "9" : "18");
    } catch { if (seq === detailSeq.current) setErr("Couldn't load that course. Try again, or enter it manually below."); }
    finally { if (seq === detailSeq.current) setLoadingDetail(false); }
  }

  function confirm() {
    if (!detail) return;
    const ordered = [...detail.holes].sort((a, b) => a.num - b.num);
    const is18 = ordered.length === 18;
    const slice = !is18 ? ordered : layout === "front9" ? ordered.slice(0, 9) : layout === "back9" ? ordered.slice(9, 18) : ordered;
    const holeNums = slice.map((h) => h.num);                 // ORIGINAL numbers (back nine → 10..18)
    const pars = slice.map((h) => h.par);
    const si = slice.map((h) => h.si);
    const teeInfo = detail.tees.find((t) => t.name === tee) || detail.tees[0];
    const yards = slice.map((h) => (teeInfo ? (teeInfo.yardsByNum[h.num] ?? null) : null));
    const parsComplete = pars.length > 0 && pars.every((p) => typeof p === "number");
    const anyPar = pars.some((p) => typeof p === "number");
    const anySi = si.some((s) => typeof s === "number");
    const anyYd = yards.some((y) => typeof y === "number");
    const layoutFinal: CoursePick["layout"] = ordered.length === 9 ? "9" : is18 ? layout : "18";
    // A tee's rating/slope describes the WHOLE rated layout. It is valid for a full 18 or a natively-rated
    // nine, but NOT for a front/back nine carved out of an 18-hole course — don't present an 18-hole
    // rating/slope as a nine-hole rating/slope.
    const ratingValid = layoutFinal === "18" || ordered.length === 9;
    onPick({
      id: detail.id, version: detail.version, name: detail.name, where: detail.where,
      holeNums, pars: anyPar ? pars : null, parsComplete, si: anySi ? si : null, yards: anyYd ? yards : null,
      teeName: teeInfo?.name, rating: ratingValid ? (teeInfo?.rating ?? null) : null, slope: ratingValid ? (teeInfo?.slope ?? null) : null,
      layout: layoutFinal, holes: slice.length,
    });
    onClose();
  }

  function useManual() {
    const name = q.trim();
    const n = defaultHoles === 9 ? 9 : 18;                     // honor the golfer's chosen hole count
    onPick({
      id: null, version: null, name, holeNums: Array.from({ length: n }, (_, i) => i + 1),
      pars: null, parsComplete: false, si: null, yards: null, layout: n === 9 ? "9" : "18", holes: n,
    });
    onClose();
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); if (detail) setDetail(null); else onClose(); return; }
    if (e.key !== "Tab" || !sheetRef.current) return;
    const f = Array.from(sheetRef.current.querySelectorAll<HTMLElement>('button,input,[tabindex]:not([tabindex="-1"])')).filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  };

  return (
    <div className="modal" onClick={onClose} onKeyDown={onKeyDown}>
      <div className="sheet cp-sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-label="Select course" onClick={(e) => e.stopPropagation()}>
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
            {loadingDetail && <div className="ag-hint"><span className="spin xs" /> Loading course…</div>}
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
                  <div className="ag-lbl">{searchState === "loading" ? "Searching…" : "Results"}</div>
                  {results.map((h) => (
                    <button key={h.id} className="ag-row" onClick={() => choose(h)}>
                      <span className="ag-av"><MapPin size={15} /></span>
                      <span className="ag-nm">{h.name}{h.where ? <em>{h.where}</em> : null}</span>
                      <ChevronRight size={16} className="ag-pl" />
                    </button>
                  ))}
                  {searchState === "ok" && !results.length && <div className="ag-hint">No courses found by that name.</div>}
                  {searchState === "error" && <div className="ag-hint">{err || "Course search is unavailable right now."}</div>}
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
            {detail.holes.length === 9 && <div className="cp-group"><div className="ag-lbl">Layout</div><div className="cp-note">9-hole course</div></div>}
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
