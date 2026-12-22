// P11 §4 — the universal GS2 course mapper (Home -> Admin -> Manage courses). Replaces the old single-course
// mapper page with one admin tool for ANY catalog course:
//   1. pick the course (search, or "Map" on a course row) and its physical layout (whole course, or a pairing of
//      nines at a multi-course facility);
//   2. Discover: the same OpenStreetMap generation a round uses, saved for that course + layout and reused after;
//   3. whole-course view (every hole's greens, tees, fairways, bunkers and water) and a hole-by-hole table against
//      the authoritative scorecard (card par and yards; OSM's own par tag is only shown as a disagreement note);
//   4. hole view: tap to place the green centre or the tee; Save (reason, audited, version-checked); Verify
//      (reason + evidence). A verified map is never replaced by automated generation.
// "Couldn't reach OpenStreetMap" (retry) is kept apart from "OpenStreetMap has no holes drawn here".
import { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, RefreshCw, Search } from "lucide-react";
import { askText } from "./ui/ask9";

type Pt = [number, number];
type MHole = { ref: number; par?: number | null; line?: Pt[]; tee?: Pt; tees?: Pt[][]; green?: Pt[] | null; greenC?: Pt; fairways?: Pt[][]; hazards?: { kind: string; poly: Pt[] }[]; teeToGreenYds?: number; adminEdited?: boolean };
type Edit = { greenC?: Pt; tee?: Pt };

const W = 340, H = 300;

export default function CourseMapperPanel({ adminKey, openId }: { adminKey: string; openId?: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<any[]>([]);
  const [id, setId] = useState(openId || "");
  const [layout, setLayout] = useState<string | null>(null);
  const [view, setView] = useState<any>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [sel, setSel] = useState<number | null>(null);
  const [mode, setMode] = useState<"green" | "tee" | null>(null);
  const [edits, setEdits] = useState<Record<number, Edit>>({});
  const svgRef = useRef<SVGSVGElement | null>(null);
  const H8 = { "x-admin-key": adminKey, "content-type": "application/json" };

  useEffect(() => { if (openId && openId !== id) { setId(openId); setLayout(null); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [openId]);
  const load = async (cid = id, lay = layout) => {
    if (!cid) return;
    setBusy("load"); setMsg("");
    try {
      const r = await fetch(`/api/admin/courses/mapview?id=${encodeURIComponent(cid)}${lay ? `&layout=${encodeURIComponent(lay)}` : ""}`, { headers: H8 });
      const d: any = await r.json();
      if (!d.ok) { setView(null); setMsg(d.error === "not-found" ? "That course isn't in the catalog." : "Couldn't open that course."); return; }
      setView(d); setEdits({}); setMode(null);
    } catch { setMsg("Couldn't open the mapper — check the connection."); } finally { setBusy(""); }
  };
  useEffect(() => { void load(id, layout); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id, layout]);

  const search = async () => {
    if (q.trim().length < 2) return;
    try { const d: any = await (await fetch(`/api/courses/search?q=${encodeURIComponent(q.trim())}`)).json(); setHits((d.courses || []).filter((c: any) => c.saved && String(c.id || "").startsWith("c_"))); }
    catch { setHits([]); }
  };

  const course = view?.course;
  const saved = view?.saved;
  const holes: MHole[] = useMemo(() => {
    const hs: MHole[] = (saved?.map?.holes || []).filter((h: any) => h && Number.isFinite(Number(h.ref))).map((h: any) => ({ ...h, ref: Number(h.ref) }));
    return hs.map((h) => (edits[h.ref] ? { ...h, ...(edits[h.ref].greenC ? { greenC: edits[h.ref].greenC } : {}), ...(edits[h.ref].tee ? { tee: edits[h.ref].tee } : {}) } : h));
  }, [saved, edits]);
  const cardHoles: any[] = useMemo(() => {
    const all = course?.holes || [];
    if (!view?.layout) return all.filter((h: any, i: number, a: any[]) => a.findIndex((x: any) => x.num === h.num && (x.nine || "") === (h.nine || "")) === i);
    const nines = String(view.layout).slice(2).split("+");
    return all.filter((h: any) => nines.includes(String(h.nine || "").toLowerCase().replace(/[^a-z0-9]/g, "")));
  }, [course, view]);

  const discover = async () => {
    if (!course || course.lat == null) return;
    setBusy("discover"); setMsg("");
    try {
      const d: any = await (await fetch("/api/holemap", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lat: course.lat, lng: course.lng, holes: cardHoles.length, course: course.name, courseId: course.id, layout: view.layout, card: cardHoles.map((h: any) => ({ num: h.num, par: h.par, si: h.si })) }) })).json();
      if (d.available) { await load(); setMsg(`Found ${(d.holes || []).filter((h: any) => h.greenC).length} mapped holes.`); }
      else setMsg(d.reason === "provider-unavailable" ? "Couldn't reach OpenStreetMap just now — try again in a minute." : d.reason === "no-geometry" ? "OpenStreetMap has no golf holes drawn at this course yet." : "No map could be made for this course.");
    } catch { setMsg("Couldn't reach the map service — try again."); } finally { setBusy(""); }
  };

  const save = async (verify: boolean) => {
    if (!saved) return;
    const reason = await askText(verify ? "Why is this map correct? (what you checked)" : "Why are you changing these holes?", { required: true, confirmLabel: verify ? "Continue" : "Save" });
    if (!reason) return;
    let evidence = "";
    if (verify || saved.verified) {
      evidence = (await askText(verify ? "Evidence for verifying (e.g. walked the course, club yardage book, survey)" : "This map is verified. Evidence for the change:", { required: true, confirmLabel: verify ? "Verify map" : "Save" })) || "";
      if (!evidence) return;
    }
    setBusy("save"); setMsg("");
    try {
      const b = { id: course.id, layout: view.layout, baseVersion: saved.version, reason, evidence, verify, edits: Object.entries(edits).map(([ref, e]) => ({ ref: Number(ref), ...e })) };
      const d: any = await (await fetch("/api/admin/courses/mapedit", { method: "POST", headers: H8, body: JSON.stringify(b) })).json();
      if (d.ok) { await load(); setMsg(verify ? "Map verified." : `Saved ${d.changes?.length || 0} change${d.changes?.length === 1 ? "" : "s"}.`); }
      else setMsg(d.error === "stale-map" ? "Someone changed this map meanwhile — reloaded; redo your change." : d.error === "evidence-required" ? "Evidence is required for a verified map." : d.error === "no-changes" ? "Nothing to save." : "Couldn't save the map.");
      if (d.error === "stale-map") await load();
    } catch { setMsg("Couldn't save — check the connection."); } finally { setBusy(""); }
  };

  // projection: whole course, or the selected hole zoomed
  const geomOf = (h: MHole): Pt[] => [...(h.line || []), ...(h.green || []), ...(h.tee ? [h.tee] : []), ...(h.greenC ? [h.greenC] : []), ...((h.fairways || []).flat()), ...((h.tees || []).flat()), ...((h.hazards || []).flatMap((z) => z.poly || []))];
  const focus = sel != null ? holes.filter((h) => h.ref === sel) : holes;
  const pts = focus.flatMap(geomOf).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  const box = useMemo(() => {
    if (!pts.length) return null;
    const la = pts.map((p) => p[0]), ln = pts.map((p) => p[1]);
    const k = Math.cos(((Math.min(...la) + Math.max(...la)) / 2) * Math.PI / 180);
    const x0 = Math.min(...ln) * k, x1 = Math.max(...ln) * k, y0 = -Math.max(...la), y1 = -Math.min(...la);
    const pad = Math.max(x1 - x0, y1 - y0) * 0.06 + 1e-6;
    return { k, x0: x0 - pad, y0: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
  }, [JSON.stringify(pts.slice(0, 4)), pts.length, sel]); // eslint-disable-line react-hooks/exhaustive-deps
  const sx = (p: Pt) => (box ? ((p[1] * box.k - box.x0) / box.w) * W : 0);
  const sy = (p: Pt) => (box ? ((-p[0] - box.y0) / box.h) * H : 0);
  const path = (ring: Pt[]) => ring.map((p, i) => `${i ? "L" : "M"}${sx(p).toFixed(1)},${sy(p).toFixed(1)}`).join(" ") + "Z";
  const line = (ps: Pt[]) => ps.map((p, i) => `${i ? "L" : "M"}${sx(p).toFixed(1)},${sy(p).toFixed(1)}`).join(" ");
  const onSvg = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!mode || sel == null || !box || !svgRef.current) return;
    const r = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W, y = ((e.clientY - r.top) / r.height) * H;
    const lng = ((x / W) * box.w + box.x0) / box.k, lat = -((y / H) * box.h + box.y0);
    setEdits((cur) => ({ ...cur, [sel]: { ...(cur[sel] || {}), [mode === "green" ? "greenC" : "tee"]: [Number(lat.toFixed(7)), Number(lng.toFixed(7))] as Pt } }));
    setMode(null);
  };

  const pending = Object.keys(edits).length;
  const defTee = (course?.tees || []).find((t: any) => t.name === course?.defaultTee) || (course?.tees || [])[0];
  const yardsOf = (num: number, nine?: string) => { const th = defTee?.holes?.find((x: any) => x.num === num && (x.nine || "") === (nine || "")); return th?.yards ?? cardHoles.find((x: any) => x.num === num)?.yards ?? null; };

  return (
    <div className="cmp">
      <h3>Course mapper</h3>
      <p className="hint left">Open any course, find its holes in OpenStreetMap, check them against the scorecard, then correct and verify.</p>
      <div className="cmp-search">
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void search(); }} placeholder="Search saved courses" aria-label="Search saved courses for the mapper" />
        <button className="ghostbtn" onClick={() => void search()} aria-label="Search"><Search size={15} /></button>
      </div>
      {hits.length > 0 && (
        <div className="cmp-hits">{hits.slice(0, 6).map((c) => <button key={c.id} className="ghostbtn" onClick={() => { setHits([]); setSel(null); setLayout(null); setId(c.id); }}>{c.name}{c.where ? ` · ${c.where}` : ""}</button>)}</div>
      )}
      {busy === "load" && <p className="hint left">Opening…</p>}
      {course && (
        <div className="cmp-body">
          <div className="cmp-head">
            <b>{course.name}</b>{course.where ? <span> · {course.where}</span> : null}
            {view.layouts?.length > 1 && (
              <select aria-label="Layout" value={view.layout ?? ""} onChange={(e) => { setSel(null); setLayout(e.target.value || null); }}>
                {view.layouts.map((l: any) => <option key={l.layout ?? ""} value={l.layout ?? ""}>{l.label}</option>)}
              </select>
            )}
          </div>
          {!view.location ? (
            <p className="hint left">This course has no saved location, so OpenStreetMap can't be searched. Add it with QA → location correction first.</p>
          ) : (
            <>
              <div className="cmp-status">
                {saved ? <span>Saved map · version {saved.version} · {saved.verified ? "verified" : "not verified"} · {saved.provenance || "osm"}</span> : <span>No saved map for this layout yet.</span>}
                <button className="ghostbtn" disabled={!!busy} onClick={() => void discover()}><RefreshCw size={13} /> {saved ? "Check OpenStreetMap again" : "Discover from OpenStreetMap"}</button>
              </div>
              {holes.length > 0 && (
                <>
                  <svg ref={svgRef} className={`cmp-svg ${mode ? "placing" : ""}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={sel != null ? `Hole ${sel} map` : "Whole course map"} onClick={onSvg}>
                    {focus.map((h) => (
                      <g key={h.ref} onClick={(e) => { if (!mode) { e.stopPropagation(); setSel(h.ref); } }} className={sel === h.ref ? "on" : ""}>
                        {(h.fairways || []).map((f, i) => <path key={`f${i}`} d={path(f)} className="cmp-fw" />)}
                        {(h.hazards || []).map((z, i) => <path key={`z${i}`} d={path(z.poly || [])} className={z.kind === "water" ? "cmp-water" : "cmp-bunker"} />)}
                        {(h.tees || []).map((t, i) => <path key={`t${i}`} d={path(t)} className="cmp-teebox" />)}
                        {h.green && <path d={path(h.green)} className="cmp-green" />}
                        {h.line && h.line.length > 1 && <path d={line(h.line)} className="cmp-line" />}
                        {h.tee && <circle cx={sx(h.tee)} cy={sy(h.tee)} r={sel != null ? 5 : 2.5} className={`cmp-tee ${edits[h.ref]?.tee ? "edit" : ""}`} />}
                        {h.greenC && <circle cx={sx(h.greenC)} cy={sy(h.greenC)} r={sel != null ? 5 : 2.5} className={`cmp-pin ${edits[h.ref]?.greenC ? "edit" : ""}`} />}
                        {sel == null && h.greenC && <text x={sx(h.greenC) + 4} y={sy(h.greenC) - 4} className="cmp-lab">{h.ref}</text>}
                      </g>
                    ))}
                  </svg>
                  {sel != null ? (
                    <div className="cmp-tools">
                      <b>Hole {sel}</b>
                      <button className={`ghostbtn ${mode === "green" ? "on" : ""}`} onClick={() => setMode(mode === "green" ? null : "green")}><MapPin size={13} /> Place green centre</button>
                      <button className={`ghostbtn ${mode === "tee" ? "on" : ""}`} onClick={() => setMode(mode === "tee" ? null : "tee")}><MapPin size={13} /> Place tee</button>
                      <button className="ghostbtn" onClick={() => { setSel(null); setMode(null); }}>Whole course</button>
                      {mode && <span className="hint">Tap the map where the {mode === "green" ? "green's centre" : "tee"} is.</span>}
                    </div>
                  ) : <p className="hint left">Tap a hole to open it.</p>}
                  <div className="cmp-act">
                    <button className="primary" disabled={!pending || !!busy} onClick={() => void save(false)}>Save {pending ? `${pending} hole${pending > 1 ? "s" : ""}` : "changes"}</button>
                    {pending > 0 && <button className="ghostbtn" onClick={() => setEdits({})}>Discard</button>}
                    <button className="ghostbtn" disabled={!!busy || pending > 0} onClick={() => void save(true)}>{saved?.verified ? "Re-verify" : "Verify map"}</button>
                  </div>
                  <table className="cmp-table">
                    <thead><tr><th>Hole</th><th>Par</th><th>Card yds</th><th>Map yds</th><th>Mapped</th></tr></thead>
                    <tbody>
                      {cardHoles.map((c: any, i: number) => {
                        const ref = view.layout ? i + 1 : c.num;
                        const m = holes.find((h) => h.ref === ref);
                        const cy = yardsOf(c.num, c.nine);
                        const osmPar = m && Number(m.par) ? Number(m.par) : null;
                        return (
                          <tr key={`${c.nine || ""}${c.num}`} className={sel === ref ? "on" : ""} onClick={() => setSel(ref)}>
                            <td>{c.nine ? `${c.nine} ` : ""}{c.num}</td>
                            <td>{c.par ?? "—"}{osmPar && c.par && osmPar !== c.par ? <em className="cmp-warn" title="OpenStreetMap's par tag differs; the scorecard is used"> (OSM {osmPar})</em> : null}</td>
                            <td>{cy ?? "—"}</td>
                            <td>{m?.teeToGreenYds ?? "—"}</td>
                            <td>{m ? `${m.greenC ? "green" : "no green"}${m.tee || (m.tees && m.tees.length) ? " · tee" : " · no tee"}${m.adminEdited ? " · edited" : ""}` : "not mapped"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              )}
            </>
          )}
        </div>
      )}
      {msg && <p className="hint left cmp-msg" role="status">{msg}</p>}
    </div>
  );
}
