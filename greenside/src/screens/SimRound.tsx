import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ChevronLeft, Flag } from "lucide-react";
import CardEntry, { CourseField, SideSeg, SimSettings, type At } from "../components/CardEntry";
import CoursePicker, { type CoursePick } from "../components/CoursePicker";
import { askConfirm } from "../components/ui/ask9";
import { SimIcon } from "../components/SimBits";
import { deleteRound, getAccount, pushRoundNow, syncDown } from "../lib/account";
import { afterOverlay } from "../lib/overlay9";
import { partOf, withPar, withScore, withStat } from "../lib/pastCard";
import { draftFromRecord, draftProblem, draftTotal, sideCount, sideHoles, withCourse, type Side, type SimDraft } from "../lib/simDraft";
import { findSim, flushSim, isSimOpen, pushSimSoon, saveSim } from "../lib/simLive";
import ImportRound from "./ImportRound";

// "#/import/sim/<code>": a simulator round being played (`open`; lib/simLive.ts), picked up from Home or History. It saves
// itself as it is entered and ends with Finish round. A saved one is corrected on the Add a past round form.
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const recordHere = () => { const m = /^#\/import\/sim\/([A-Za-z0-9_-]+)/.exec(location.hash); return m ? findSim(m[1]) : null; };

export default function SimRound() {
  const [rec] = useState(recordHere);
  return isSimOpen(rec) ? <Live rec={rec} /> : <ImportRound />;
}

function Live({ rec }: { rec: any }) {
  const [draft, setDraft] = useState<SimDraft>(() => draftFromRecord(rec)!);
  const [err, setErr] = useState("");
  const [picker, setPicker] = useState(false);
  const [at, setAt] = useState<At>(null);
  const [stats, setStats] = useState(false);
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // ---- each change is on this phone at once and on the account a moment later
  const seen = useRef<any>(rec), dirty = useRef(false);
  const leftIt = () => { location.hash = "#/history"; };
  const showStored = (r: any) => { seen.current = r; setDraft(draftFromRecord(r)!); if (!isSimOpen(r)) location.hash = `#/history/${r.code}`; };   // finished on another phone
  const keep = (d: SimDraft): boolean => {
    const r = saveSim(d, seen.current, true);
    if (r === "gone") { leftIt(); return false; }
    if (r === "full") { setErr("This device is out of space, so the last change was not saved."); return false; }
    setErr(""); seen.current = r.rec; if (r.mixed) showStored(r.rec);
    pushSimSoon(r.rec.code); return true;
  };
  useEffect(() => { if (dirty.current) { dirty.current = false; keep(draft); } }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const code = seen.current.code;
    try { const k = `gs:openScore:${code}`; if (sessionStorage.getItem(k)) { sessionStorage.removeItem(k); const i = sideHoles(draft.side).findIndex((n) => draft.scores[n] == null); if (i >= 0) setAt({ row: 0, i }); } } catch { /* opens on the card */ }
    const catchUp = () => { if (getAccount()) void syncDown().then(() => { if (!alive.current) return; const r = findSim(code); if (!r) leftIt(); else if (r.savedAt !== seen.current.savedAt) showStored(r); }); };
    const bye = () => flushSim();
    const vis = () => { if (document.visibilityState === "hidden") flushSim(); else catchUp(); };
    catchUp(); document.addEventListener("visibilitychange", vis); window.addEventListener("pagehide", bye); window.addEventListener("online", catchUp);
    return () => { flushSim(); document.removeEventListener("visibilitychange", vis); window.removeEventListener("pagehide", bye); window.removeEventListener("online", catchUp); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (fn: (d: SimDraft) => SimDraft) => { dirty.current = true; setDraft(fn); };
  const finish = async () => {
    const day = isoOf(new Date()), stop = draftProblem(draft, day, day); if (stop) { setErr(stop); return; }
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

  const nums = sideHoles(draft.side), total = draftTotal(draft), holes = nums.map((n) => ({ num: n, par: draft.par[n] ?? null, si: draft.si[n] ?? null, yards: draft.yards[n] ?? null }));
  const nextAt = nums.findIndex((n) => draft.scores[n] == null);
  const toPar = total.played > 0 && nums.every((n) => draft.scores[n] == null || draft.par[n] != null) ? total.total - nums.reduce((t, n) => t + (draft.scores[n] != null ? draft.par[n] : 0), 0) : null;
  const outside = (k: Side) => Object.keys(draft.scores).some((n) => !sideHoles(k).includes(Number(n)));     // a shorter side never drops a score of a round being played
  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head">
        <button className="backbtn" aria-label="Back" onClick={() => afterOverlay(() => { location.hash = ""; })}><ChevronLeft size={20} /></button>
        <h2>Simulator round</h2><span />
      </header>
      <div className="panel sim" data-testid="sim-screen">
        <div className="sim-form" data-testid="sim-live">
          <div className="sim-now">
            <span className="sim-now-s" data-testid="sim-now"><b>{total.played ? total.total : "–"}</b>{toPar != null && <em>{toPar > 0 ? `+${toPar}` : toPar || "E"}</em>}</span>
            <span className="sim-now-m"><span className="hist-badge t-simulator"><SimIcon /> Simulator</span><span>{total.played ? `Thru ${total.played}` : `${nums.length} holes`}</span></span>
          </div>
          {nextAt >= 0 ? <button className="primary" data-testid="sim-next" onClick={() => setAt({ row: 0, i: nextAt })}>Score hole {nums[nextAt]}</button> : <button className="primary" data-testid="sim-finish" onClick={finish}><Flag size={17} aria-hidden="true" /> Finish round</button>}
          {err && <div className="imp-err" role="alert"><AlertTriangle size={15} aria-hidden="true" /> {err}</div>}
          <CourseField name={draft.course} sub={draft.courseId ? [draft.side === "front" ? "Front 9" : draft.side === "back" ? "Back 9" : "18 holes", draft.teeName].filter(Boolean).join(" · ") : undefined} onOpen={() => setPicker(true)} />
          <CardEntry live greens holes={holes} rows={[{ name: "You", ...draft }]} me={0} at={at} setAt={setAt} stats={stats} setStats={setStats}
            onScore={(_, n, v) => change((d) => withScore(d, n, v))} onStat={(_, n, fn) => change((d) => withStat(d, n, fn))} onPar={(n, v) => change((d) => withPar(d, holes, n, v))} saveNote={err ? { tone: "err", text: err } : null} />
          <SimSettings v={draft} change={(p) => change((d) => ({ ...d, ...p }))}><SideSeg side={draft.side} off={outside} onPick={(side) => change((d) => ({ ...d, side }))} /></SimSettings>
          {nextAt >= 0 && total.played > 0 && <button className="ghostbtn" data-testid="sim-finish" onClick={finish}><Flag size={16} aria-hidden="true" /> Finish round</button>}
          <button className="imp-cancel" data-testid="sim-discard" onClick={discard}>Discard round</button>
        </div>
      </div>
      {picker && <CoursePicker open onClose={() => setPicker(false)} onPick={(p: CoursePick) => { setPicker(false); change((d) => withCourse(d, p)); }} defaultHoles={sideCount(draft.side)} part={partOf(draft.side)} initialQuery={draft.course} />}
    </div></div>
  );
}
