import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Camera, Check, ChevronDown, ChevronLeft, ChevronRight, Flag, ImageUp, MapPin, PenLine, X } from "lucide-react";
import CoursePicker, { type CoursePick } from "../components/CoursePicker";
import Scorecard from "../components/Scorecard";
import ScoreEditor from "../components/ScoreEditor";
import { Sheet } from "../components/ui/Sheet";
import { askConfirm } from "../components/ui/ask9";
import { SimIcon, SimSwitch } from "../components/SimBits";
import { deleteRound, getAccount, golfName, pushRound, pushRoundNow, syncDown } from "../lib/account";
import { applyFirWire, fairwayOf, firWire } from "../lib/fairway";
import { fileToJpeg } from "../lib/imageFile";
import { afterOverlay } from "../lib/overlay9";
import { statIssueOf } from "../lib/statValidity";
import type { SimScan } from "../lib/simCard";
import { PHOTO_TRIAL } from "../lib/scorecardImport";
import { asSimScan, draftFromRecord, draftFromScan, draftProblem, draftTotal, emptyDraft, findSimDuplicate, recordFromDraft, sideCount, sideHoles, simSettings, withCourse, type Side, type SimDraft } from "../lib/simDraft";
import { findSim, flushSim, isSimOpen, pushSimSoon, saveSim } from "../lib/simLive";

// Simulator golf. Three ways here, one card:
//   - Add a past round with the Simulator round switch on (screens/ImportRound.tsx renders this; #/import/sim still opens it);
//   - correct a saved one (#/import/sim/<code>);
//   - a round being played, started from Home with the switch on (#/import/sim/<code>, `open`; lib/simLive.ts). It saves
//     itself as it is entered and ends with Finish round.
// Photo, saved picture or typed; one golfer's own round only. Nothing read from a picture is saved until the golfer has seen it, nothing is
// made up, and the course name stays on the round: this screen never identifies, adds or changes a course, and needs no
// location or map. The picture goes to the reader once and is not kept by the app or the server.

const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const noonOf = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d, 12).getTime(); };
const loadRounds = (): any[] => { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } };
const PART = { out: "Front 9", in: "Back 9", total: "Total" } as const;

/** What was already entered when the switch is turned, either way. */
export type SimCarry = { draft: SimDraft | null; dateISO: string; holes: 9 | 18; pick: CoursePick | null };
export default function SimRound({ start, onOff }: { start?: SimCarry; onOff?: (c: SimCarry) => void } = {}) {
  const editing = useMemo(() => { const m = /^#\/import\/sim\/([A-Za-z0-9_-]+)/.exec(location.hash); return m ? loadRounds().find((r) => r.code === m[1]) || null : null; }, []);
  const [scan, setScan] = useState<SimScan | null>(null);
  const [row, setRow] = useState<number | null>(null);
  const [draft, setDraft] = useState<SimDraft | null>(() => (editing ? draftFromRecord(editing) : start?.draft || null));
  const [holes, setHoles] = useState<9 | 18>(start?.holes || 18);
  const picked = useRef<CoursePick | null>(start?.pick || null);
  const [dateISO, setDateISO] = useState(() => (editing ? isoOf(new Date(editing.playedAt || editing.endedAt)) : start?.dateISO || isoOf(new Date())));
  const [reading, setReading] = useState(false);
  const [err, setErr] = useState("");
  const [touched, setTouched] = useState(false);
  const [dupChoice, setDupChoice] = useState<"" | "update" | "separate">("");
  const [picker, setPicker] = useState(false);
  const [parOpen, setParOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(() => !!editing && !isSimOpen(editing) && simSettings(editing.sim).length > 0);
  const [hole, setHole] = useState<number | null>(null);
  const [showStats, setShowStats] = useState(() => !isSimOpen(editing) && Object.keys(editing?.sim?.stats || start?.draft?.stats || {}).length > 0);
  const camRef = useRef<HTMLInputElement>(null), fileRef = useRef<HTMLInputElement>(null);
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { if (/^#\/import\/sim\/./.test(location.hash) && !draft) location.hash = "#/history"; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- a round being played: each change is on this phone at once and on the account a moment later
  const [live] = useState(() => isSimOpen(editing));
  const seen = useRef<any>(editing), dirty = useRef(false);
  const leftIt = () => { location.hash = "#/history"; };
  const showStored = (r: any) => { seen.current = r; setDraft(draftFromRecord(r)); if (!isSimOpen(r)) location.hash = `#/history/${r.code}`; };   // finished on another phone
  const keep = (d: SimDraft): boolean => {
    const r = saveSim(d, seen.current, true);
    if (r === "gone") { leftIt(); return false; }
    if (r === "full") { setErr("This device is out of space, so the last change was not saved."); return false; }
    setErr(""); seen.current = r.rec; if (r.mixed) showStored(r.rec);
    pushSimSoon(r.rec.code); return true;
  };
  useEffect(() => { if (live && draft && dirty.current) { dirty.current = false; keep(draft); } }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!live) return;
    const code = seen.current.code;
    try { const k = `gs:openScore:${code}`; if (sessionStorage.getItem(k)) { sessionStorage.removeItem(k); const at = sideHoles(draft!.side).findIndex((n) => draft!.scores[n] == null); if (at >= 0) setHole(at); } } catch { /* opens on the card */ }
    const catchUp = () => { if (getAccount()) void syncDown().then(() => { if (!alive.current) return; const r = findSim(code); if (!r) leftIt(); else if (r.savedAt !== seen.current.savedAt) showStored(r); }); };
    const bye = () => flushSim();
    const vis = () => { if (document.visibilityState === "hidden") flushSim(); else catchUp(); };
    catchUp(); document.addEventListener("visibilitychange", vis); window.addEventListener("pagehide", bye); window.addEventListener("online", catchUp);
    return () => { flushSim(); document.removeEventListener("visibilitychange", vis); window.removeEventListener("pagehide", bye); window.removeEventListener("online", catchUp); };
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (fn: (d: SimDraft) => SimDraft) => { setTouched(true); dirty.current = true; setDraft((d) => (d ? fn(d) : d)); };
  const today = isoOf(new Date());
  const acct = getAccount()?.id as string | undefined;
  const problem = draft ? draftProblem(draft, dateISO, today) : "";
  const record = useMemo(() => (draft && !problem ? recordFromDraft(draft, { whenTs: noonOf(dateISO), name: golfName(), acct, orig: editing || undefined, code: "sim_draft" }) : null), [draft, dateISO, problem]); // eslint-disable-line react-hooks/exhaustive-deps
  const dup = useMemo(() => (record && !editing ? findSimDuplicate(record, loadRounds().filter((r) => !acct || !r.acct || r.acct === acct)) : null), [record]); // eslint-disable-line react-hooks/exhaustive-deps
  const dupHasMore = !!dup && draft?.mode === "total" && !dup.sim.totalOnly;    // a total must not replace a saved card with its holes
  useEffect(() => { setDupChoice(""); }, [dup?.code, dupHasMore]);

  const leave = async () => {
    if (live) { afterOverlay(() => { location.hash = ""; }); return; }
    if (touched && !(await askConfirm("What you entered here is not saved.", { title: "Leave without saving?", confirmLabel: "Leave", danger: true }))) return;
    afterOverlay(() => { location.hash = editing ? `#/history/${editing.code}` : "#/history"; });
  };
  const read = async (f: File | undefined) => {
    if (!f) return; setErr(""); setReading(true);
    try {
      let body: Blob; try { body = await fileToJpeg(f, 2000); } catch { throw new Error("That file could not be opened as a picture."); }
      const r = await fetch("/api/scorecard/scan?kind=sim&holes=18", { method: "POST", headers: { "content-type": "application/octet-stream" }, body });
      if (!alive.current) return;
      const got = r.ok ? asSimScan(await r.json().catch(() => null)) : null;
      if (!got) throw new Error(r.status === 429 ? "Too many scans just now. Try again in a few minutes, or enter it manually." : r.status === 413 ? "That picture is too large. Try a screenshot." : r.ok || r.status === 422 ? "No scores could be read. Try a sharper, straight-on picture, or enter it manually." : "The card could not be read right now. Try again, or enter it manually.");
      setScan(got); if (got.date && got.date <= today) setDateISO(got.date);
      if (got.players.length === 1) choose(got, 0); else { setRow(null); setDraft(null); }
    } catch (e: any) { if (alive.current) setErr(e instanceof TypeError ? "You're offline. Connect to scan, or enter it manually." : String(e?.message || e)); }
    finally { if (alive.current) setReading(false); }
  };
  const choose = (s: SimScan, i: number) => { const d = draftFromScan(s, i); setRow(i); setDraft(d); setTouched(true); setShowStats(Object.keys(d.stats).length > 0); };
  const manual = () => { setScan(null); setRow(null); setErr(""); setDraft(emptyDraft(holes === 9 ? "front" : "18")); };
  const startOver = async () => { if (touched && !(await askConfirm("What you entered here is not saved.", { title: "Start over?", confirmLabel: "Start over", danger: true }))) return; setScan(null); setRow(null); setDraft(null); setTouched(false); setErr(""); picked.current = null; };
  const finish = async () => {
    if (!draft) return; const stop = draftProblem(draft, dateISO, today); if (stop) { setErr(stop); return; }
    const blank = draftTotal(draft).blank.length;
    if (blank && !(await askConfirm(`${blank} ${blank === 1 ? "hole is" : "holes are"} blank.`, { title: "Finish round?", confirmLabel: "Finish round" }))) return;
    const r = saveSim(draft, seen.current, false);
    if (r === "gone") { leftIt(); return; }
    if (r === "full") { setErr("This device is out of space, so the round was not saved."); return; }
    flushSim(false); if (getAccount()) pushRoundNow(r.rec);
    afterOverlay(() => { location.hash = `#/history/${r.rec.code}`; });
  };
  const discard = async () => {
    if (!(await askConfirm("You can restore it from Recently deleted for 30 days.", { title: "Discard this round?", confirmLabel: "Discard round", danger: true }))) return;
    flushSim(false); deleteRound(seen.current.code); afterOverlay(() => { location.hash = ""; });
  };

  const save = () => {
    if (!draft || !record) return;
    const orig = editing || (dup && dupChoice === "update" ? dup : null);
    const rec = recordFromDraft(draft, { whenTs: noonOf(dateISO), name: golfName(), acct, orig: orig || undefined }); if (!rec) return;
    try { localStorage.setItem("gs:rounds", JSON.stringify([rec, ...loadRounds().filter((r) => r.code !== rec.code)])); }
    catch { setErr("This device is out of space, so the round was not saved."); return; }
    if (getAccount()) pushRound(rec);
    location.hash = `#/history/${rec.code}`;       // straight to the saved card: that is the confirmation
  };

  const nums = draft ? sideHoles(draft.side) : [];
  const total = draft ? draftTotal(draft) : null;
  const flagged = draft && draft.mode === "holes" ? nums.filter((n) => draft.unsure[n]) : [];
  const notes = scan && row != null && draft?.mode === "holes" ? scan.players[row].notes.filter((x) => { const lo = x.part === "in" ? 10 : 1, hi = x.part === "out" ? 9 : 18; const inside = nums.filter((n) => n >= lo && n <= hi); return inside.length > 0 && inside.reduce((t, n) => t + (draft.scores[n] || 0), 0) !== x.printed; }) : [];
  const setScore = (n: number, v: number | null) => change((d) => { const scores = { ...d.scores }, unsure = { ...d.unsure }; delete unsure[n]; if (v == null) delete scores[n]; else scores[n] = v; return { ...d, scores, unsure }; });
  const setStat = (n: number, fn: (c: any) => void) => change((d) => { const c = { ...(d.stats[n] || {}) }; fn(c); const stats = { ...d.stats }; if (Object.keys(c).length) stats[n] = c; else delete stats[n]; return { ...d, stats }; });
  const parKnown = !!draft && nums.every((n) => draft.par[n] != null);
  // A green counts as hit when the putts say so; only without putts can it be marked by hand.
  const green = (n: number): { v: boolean | null; own: boolean } => { const c = draft!.stats[n] || {}, s = draft!.scores[n], p = draft!.par[n]; return c.putts != null && s != null && p != null ? { v: s - c.putts <= p - 2, own: false } : { v: c.gir ?? null, own: true }; };
  const FIR = { hit: "Hit", left: "Left", right: "Right", miss: "Miss" } as const;
  const statRows = draft && showStats ? [
    { label: "Putt", cell: (i: number) => <button type="button" className="sim-cell" aria-label={`Hole ${nums[i]} putts: ${draft.stats[nums[i]]?.putts ?? "not recorded"}`} onClick={() => setHole(i)}>{draft.stats[nums[i]]?.putts ?? "–"}</button> },
    { label: "Fwy", cell: (i: number) => { const n = nums[i]; if (draft.par[n] === 3) return ""; const f = fairwayOf(draft.stats[n]); return <button type="button" className="sim-cell" aria-label={`Hole ${n} fairway: ${f ? FIR[f] : "not recorded"}`} onClick={() => setHole(i)}>{f ? FIR[f] : "–"}</button>; } },
    { label: "Grn", cell: (i: number) => { const n = nums[i], g = green(n); const t = g.v == null ? "–" : g.v ? <Check size={15} aria-hidden="true" /> : <X size={14} aria-hidden="true" />; const said = `Hole ${n} green: ${g.v == null ? "not recorded" : g.v ? "hit" : "missed"}`;
      return g.own ? <button type="button" className="sim-cell" aria-label={said} onClick={() => setStat(n, (c) => { if (c.gir === undefined) c.gir = true; else if (c.gir) c.gir = false; else delete c.gir; })}>{t}</button> : <span className="sim-cell" aria-label={said} role="img">{t}</span>; } },
  ] : undefined;
  const settings = draft ? simSettings({ platform: draft.platform, putting: draft.putting || undefined, gimmies: draft.gimmies, mulligans: draft.mulligans }) : [];

  const nextAt = draft ? nums.findIndex((n) => draft.scores[n] == null) : -1;
  const parPlayed = draft && total && total.played > 0 && nums.every((n) => draft.scores[n] == null || draft.par[n] != null) ? total.total - nums.reduce((t, n) => t + (draft.scores[n] != null ? draft.par[n] : 0), 0) : null;
  const outside = (k: Side) => !!draft && Object.keys(draft.scores).some((n) => !sideHoles(k).includes(Number(n)));     // a shorter side never drops a score of a round being played
  const sides = (list: [Side, string][]) => draft && <div className="seg" role="group" aria-label="Holes">{list.map(([k, l]) => { const on = draft.mode === "total" ? sideCount(draft.side) === sideCount(k) : draft.side === k; return <button key={k} className={`seg-btn ${on ? "on" : ""}`} aria-pressed={on} disabled={live && outside(k)} data-testid={`sim-side-${k}`} onClick={() => change((d) => ({ ...d, side: k }))}>{l}</button>; })}</div>;
  const SIDES: [Side, string][] = [["18", "18 holes"], ["front", "Front 9"], ["back", "Back 9"]];
  // Shared by every way in: the course, the card, the settings.
  const courseField = draft && (
    <div className="imp-field"><span>Course</span>
      <button className="imp-course" data-testid="sim-course" onClick={() => setPicker(true)}><MapPin size={16} aria-hidden="true" />
        <span className="imp-course-nm">{draft.course || "Search for the course"}{draft.courseId && <em>{[draft.side === "front" ? "Front 9" : draft.side === "back" ? "Back 9" : "18 holes", draft.teeName].filter(Boolean).join(" · ")}</em>}</span><ChevronRight size={16} aria-hidden="true" /></button>
    </div>);
  const card = draft && total && (<>
    <Scorecard editable holeNums={nums} pars={nums.map((n) => draft.par[n] ?? null)} sis={nums.map((n) => draft.si[n] ?? null)} yards={nums.map((n) => draft.yards[n] ?? null)}
      players={[{ name: "You", isMe: true, scores: nums.map((n) => draft.scores[n] ?? null), uncertain: nums.map((n) => !!draft.unsure[n]), cellStatus: (i) => (statIssueOf(draft.scores[nums[i]] ?? null, draft.stats[nums[i]]) ? "fix" : undefined) }]}
      extraRows={statRows} onScore={(_, i, v) => setScore(nums[i], v)} onCellExpand={(_, i) => setHole(i)} partialNote={live ? "" : "Blank holes stay blank."} />
    <div className="sim-acts">
      <button className="ghostbtn" data-testid="sim-par" onClick={() => setParOpen(true)}><PenLine size={15} aria-hidden="true" /> {parKnown ? "Edit par" : "Add par"}</button>
      <button className="ghostbtn" data-testid="sim-stats" aria-expanded={showStats} onClick={() => setShowStats((v) => !v)}>{showStats ? "Hide statistics" : "Statistics"}</button>
    </div>
  </>);
  const settingsField = draft && (<>
    <button className={`disclose ${moreOpen ? "open" : ""}`} data-testid="sim-more" aria-expanded={moreOpen} onClick={() => setMoreOpen((o) => !o)}><span>Simulator settings</span><span className="dl-r">{settings.length ? settings.length === 1 ? settings[0] : `${settings.length} set` : "optional"}<ChevronDown size={16} aria-hidden="true" /></span></button>
    {moreOpen && <div className="sim-more">
      {live && sides(SIDES)}
      <label className="field"><span>Simulator</span><input data-testid="sim-platform" value={draft.platform} maxLength={40} placeholder="Name" onChange={(e) => change((d) => ({ ...d, platform: e.target.value }))} /></label>
      <div className="field"><span>Putting</span><div className="seg" role="group" aria-label="Putting">{([["played", "Played"], ["auto", "Automatic"]] as const).map(([k, l]) => <button key={k} className={`seg-btn ${draft.putting === k ? "on" : ""}`} aria-pressed={draft.putting === k} data-testid={`sim-putting-${k}`} onClick={() => change((d) => ({ ...d, putting: d.putting === k ? "" : k }))}>{l}</button>)}</div></div>
      <label className="sim-sw"><span>Gimmies</span><input type="checkbox" role="switch" className="gs-switch" data-testid="sim-gimmies" checked={draft.gimmies} onChange={(e) => change((d) => ({ ...d, gimmies: e.target.checked }))} /></label>
      <label className="sim-sw"><span>Mulligans<em>Never sets a record</em></span><input type="checkbox" role="switch" className="gs-switch" data-testid="sim-mulligans" checked={draft.mulligans} onChange={(e) => change((d) => ({ ...d, mulligans: e.target.checked }))} /></label>
    </div>}
  </>);
  const errLine = err && <div className="imp-err" role="alert"><AlertTriangle size={15} aria-hidden="true" /> {err}</div>;
  const switchRow = onOff && <SimSwitch on onChange={() => onOff({ draft, dateISO, holes: draft ? sideCount(draft.side) : holes, pick: picked.current })} />;

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head">
        <button className="backbtn" aria-label="Back" onClick={leave}><ChevronLeft size={20} /></button>
        <h2>{live ? "Simulator round" : editing ? "Edit round" : "Add a past round"}</h2><span />
      </header>
      <div className="panel sim" data-testid="sim-screen">
        {live && draft && total ? (
          <div className="sim-form" data-testid="sim-live">
            <div className="sim-now">
              <span className="sim-now-s" data-testid="sim-now"><b>{total.played ? total.total : "–"}</b>{parPlayed != null && <em>{parPlayed > 0 ? `+${parPlayed}` : parPlayed || "E"}</em>}</span>
              <span className="sim-now-m"><span className="hist-badge t-simulator"><SimIcon /> Simulator</span><span>{total.played ? `Thru ${total.played}` : `${nums.length} holes`}</span></span>
            </div>
            {nextAt >= 0 ? <button className="primary" data-testid="sim-next" onClick={() => setHole(nextAt)}>Score hole {nums[nextAt]}</button> : <button className="primary" data-testid="sim-finish" onClick={finish}><Flag size={17} aria-hidden="true" /> Finish round</button>}
            {errLine}
            {courseField}
            {card}
            {settingsField}
            {nextAt >= 0 && total.played > 0 && <button className="ghostbtn" data-testid="sim-finish" onClick={finish}><Flag size={16} aria-hidden="true" /> Finish round</button>}
            <button className="imp-cancel" data-testid="sim-discard" onClick={discard}>Discard round</button>
          </div>
        ) : reading ? <div className="imp-scanning" role="status"><span className="spin sm" /> Reading your scorecard…</div>
        : !draft && !scan ? (
          <div className="imp-choose">
            {switchRow}
            <div className="imp-holes"><span>Holes</span>{([18, 9] as const).map((n) => <button key={n} className={holes === n ? "on" : ""} aria-pressed={holes === n} onClick={() => setHoles(n)}>{n}</button>)}</div>
            <button className="imp-opt" data-testid="sim-manual" onClick={manual}><PenLine size={20} aria-hidden="true" /><div><b>Enter it by hand</b><span>Hole by hole, or just the total</span></div></button>
            <button className="imp-opt" data-testid="sim-camera" onClick={() => camRef.current?.click()}><Camera size={20} aria-hidden="true" /><div><b>Take a photo</b><span>The screen or a printout</span></div></button>
            <button className="imp-opt" data-testid="sim-upload" onClick={() => fileRef.current?.click()}><ImageUp size={20} aria-hidden="true" /><div><b>Upload a picture</b><span>A screenshot or a saved photo</span></div></button>
            <input ref={camRef} type="file" accept="image/*" capture="environment" hidden data-testid="sim-camera-in" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; read(f); }} />
            <input ref={fileRef} type="file" accept="image/*" hidden data-testid="sim-upload-in" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; read(f); }} />
            {errLine}
            <p className="imp-note" data-testid="photo-trial">{PHOTO_TRIAL}</p>
          </div>
        ) : scan && !draft ? (
          <div className="sim-who" data-testid="sim-who">
            <h3>Which one is you?</h3>
            {scan.players.map((p, i) => { const t = p.total ?? (p.scores.some((v) => v != null) ? p.scores.reduce((a: number, v) => a + (v || 0), 0) : null); return (
              <button key={i} className="pf-link" onClick={() => choose(scan, i)}><span>{p.name || `Golfer ${i + 1}`}</span>{t != null && <b className="sim-who-t">{t}</b>}<ChevronRight size={16} aria-hidden="true" /></button>); })}
            <button className="imp-cancel" onClick={startOver}>Start over</button>
          </div>
        ) : draft && total && (
          <div className="sim-form" data-testid="sim-review">
            {switchRow}
            {scan && row != null && scan.players.length > 1 && <div className="sim-row"><span className="sim-row-t"><b>{scan.players[row].name || `Golfer ${row + 1}`}</b> is you</span><button className="linkbtn" onClick={() => { setDraft(null); setRow(null); }}>Change golfer</button></div>}
            {courseField}
            <label className="imp-field">Date<input type="date" data-testid="sim-date" value={dateISO} max={today} onChange={(e) => { setTouched(true); setDateISO(e.target.value); }} /></label>
            <div className="seg" role="group" aria-label="What to enter">
              {([["holes", "Hole by hole"], ["total", "Total only"]] as const).map(([k, l]) => <button key={k} className={`seg-btn ${draft.mode === k ? "on" : ""}`} aria-pressed={draft.mode === k} data-testid={`sim-mode-${k}`} onClick={() => change((d) => ({ ...d, mode: k, gross: k === "total" && !d.gross && total.played === nums.length ? String(total.total) : d.gross }))}>{l}</button>)}
            </div>
            {sides(draft.mode === "total" ? [["18", "18 holes"], ["front", "9 holes"]] : SIDES)}

            {draft.mode === "total" ? (
              <div className="sim-totals">
                <label className="field"><span>Your score</span><input inputMode="numeric" data-testid="sim-gross" value={draft.gross} maxLength={3} placeholder="–" onChange={(e) => change((d) => ({ ...d, gross: e.target.value.replace(/\D/g, "") }))} /></label>
                <label className="field"><span>Par <span className="opt">optional</span></span><input inputMode="numeric" data-testid="sim-par-total" value={draft.parTotal} maxLength={2} placeholder="–" onChange={(e) => change((d) => ({ ...d, parTotal: e.target.value.replace(/\D/g, "") }))} /></label>
              </div>
            ) : (<>
              {flagged.length > 0 && <div className="imp-warn sim-warn" role="status" data-testid="sim-check"><AlertTriangle size={15} aria-hidden="true" /><span>Check the highlighted {flagged.length === 1 ? "hole" : "holes"} against your card.</span><button className="ghostbtn sm" data-testid="sim-looks-right" onClick={() => change((d) => ({ ...d, unsure: {} }))}>Looks right</button></div>}
              {notes.length > 0 && <div className="imp-warn sim-warn" role="status" data-testid="sim-sum"><AlertTriangle size={15} aria-hidden="true" /><span>{notes.map((x) => `${PART[x.part]} on the card is ${x.printed}, these add up to ${x.part === "total" ? total.total : nums.filter((n) => (x.part === "out" ? n <= 9 : n > 9)).reduce((t, n) => t + (draft.scores[n] || 0), 0)}.`).join(" ")}</span></div>}
              {card}
              {draft.parUnsure && <p className="hint left" data-testid="sim-par-check">The par row was hard to read. Check it too.</p>}
            </>)}

            {settingsField}

            {dup && (
              <div className="imp-dup sim-warn sim-dup" role="status" data-testid="sim-dup"><AlertTriangle size={15} aria-hidden="true" /><span>{dupHasMore ? "You already saved this round hole by hole." : "This round looks like one you already saved."}</span>
                <div className="seg" role="group" aria-label="Already saved">{dupHasMore ? <button className="seg-btn" onClick={() => { location.hash = `#/history/${dup.code}`; }}>Open it</button> : <button className={`seg-btn ${dupChoice === "update" ? "on" : ""}`} aria-pressed={dupChoice === "update"} onClick={() => setDupChoice("update")}>Update it</button>}<button className={`seg-btn ${dupChoice === "separate" ? "on" : ""}`} aria-pressed={dupChoice === "separate"} onClick={() => setDupChoice("separate")}>Keep both</button></div>
              </div>
            )}
            {problem && touched && <p className="hint left" role="status" data-testid="sim-problem">{problem}</p>}
            {errLine}
            <button className="primary" data-testid="sim-save" disabled={!record || (!!dup && !dupChoice)} onClick={save}>{editing ? "Save changes" : "Save to my history"}</button>
            {!editing && <button className="imp-cancel" onClick={startOver}>Start over</button>}
          </div>
        )}
      </div>

      {picker && draft && <CoursePicker open onClose={() => setPicker(false)} onPick={(p: CoursePick) => { setPicker(false); picked.current = p; change((d) => withCourse(d, p)); }} defaultHoles={sideCount(draft.side)} initialQuery={draft.course} />}
      {parOpen && draft && (
        <Sheet title="Par" onClose={() => setParOpen(false)} testId="sim-par-sheet" foot={<button className="primary" onClick={() => setParOpen(false)}>Done</button>}>
          <Scorecard editable holeNums={nums} players={[{ name: "Par", isMe: true, scores: nums.map((n) => draft.par[n] ?? null) }]} rowLabel="par" maxScore={6}
            onScore={(_, i, v) => change((d) => { const par = { ...d.par }; if (v == null) delete par[nums[i]]; else par[nums[i]] = Math.max(3, v); return { ...d, par, parUnsure: false, parFrom: "hand" }; })} />
        </Sheet>
      )}
      {hole != null && draft && (() => {
        const n = nums[hole], v = draft.scores[n] ?? null, c = draft.stats[n] || {}, next = hole + 1 < nums.length ? hole + 1 : null;
        return <ScoreEditor hole={{ num: n, par: draft.par[n] ?? null, yards: draft.yards[n] ?? null, si: draft.si[n] ?? null }} entity={{ name: "You", kind: "golfer" }} cellId={`sim:${n}`} value={v} status={v != null ? "confirmed" : "empty"} hideSyncDot maxScore={20}
          onAdjust={(k) => setScore(n, Math.max(1, Math.min(20, (v ?? draft.par[n] ?? 4) + k)))} onSet={(x) => setScore(n, x)} onClear={() => setScore(n, null)}
          stats={{ putts: c.putts ?? null, fairway: fairwayOf(c), onPutts: (p) => { if (!live) setShowStats(true); setStat(n, (s) => { if (p == null) delete s.putts; else s.putts = p; }); }, onFairway: (f) => { if (!live) setShowStats(true); setStat(n, (s) => applyFirWire(s, firWire(f))); } }}
          saveNote={live ? (err ? { tone: "err", text: err } : null) : { tone: "info", text: "Not saved until you tap Save." }} onClose={() => setHole(null)} onNext={next != null ? () => setHole(next) : undefined} nextLabel={next != null ? `Next · Hole ${nums[next]}` : undefined} />;
      })()}
    </div></div>
  );
}
