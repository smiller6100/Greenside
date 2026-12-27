import { useState, useRef, useEffect } from "react";
import { ChevronLeft, Camera, PenLine, AlertTriangle, Check, MapPin, ChevronRight, ScanSearch } from "lucide-react";
import { PHOTO_TRIAL, normalizeScan, recomputeTotal, readyToImport, findDuplicate, buildImportedRound, manualRoundTemplate, reviewFromRound, attachCourseToRound, editImportedRound, courseFromSignature, type ReviewModel } from "../lib/scorecardImport";
import type { Scored, CardSignature } from "../lib/courseIdentify";
import { getAccount, pushRound, golfName } from "../lib/account";
import CoursePicker, { type CoursePick, type CourseHit } from "../components/CoursePicker";
import Scorecard from "../components/Scorecard";
import ScoreEditor from "../components/ScoreEditor";
import { fairwayOf, applyFirWire, firWire } from "../lib/fairway";
import { statIssueOf } from "../lib/statValidity";   // WS-SV
import { SimSwitch } from "../components/SimBits";
import { draftFromReview, reviewFromDraft, sideHoles, type SimDraft } from "../lib/simDraft";
import SimRound, { type SimCarry } from "./SimRound"; // Package 14 H — the same flow with the Simulator round switch on

// The golfer's LOCAL calendar date (not the UTC date from toISOString, which can roll a late-evening round
// to the next day). Returns YYYY-MM-DD in the device's own timezone.
function localDateISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
// Parse a YYYY-MM-DD as LOCAL noon (not UTC midnight) so the stored/compared played date is the golfer's own
// calendar day regardless of timezone. Used consistently for duplicate detection AND storage.
function isoToLocalTs(iso: string): number {
  const [y, m, d] = (iso || "").split("-").map(Number);
  return new Date(y || 1970, (m || 1) - 1, d || 1, 12, 0, 0).getTime();
}
// Relayout by CONFIRMED hole identity (e.g. after a course is already attached): keep each entered score with
// its hole number, dropping only holes not in the new layout. Used for a subsequent layout change.
function relayoutByIdentity(rv: ReviewModel, holeNums: number[]): ReviewModel {
  return {
    ...rv, holes: holeNums.length,
    players: rv.players.map((p) => ({
      ...p,
      cells: holeNums.map((num) => p.cells.find((c) => c.hole === num) || { hole: num, value: null, uncertain: false }),
    })),
    anyUncertain: rv.players.some((p) => holeNums.some((num) => { const c = p.cells.find((x) => x.hole === num); return !!(c && c.uncertain); })),
  };
}
// Relayout by POSITION (first course association): the scan/manual columns are UNCONFIRMED positions, so
// column i becomes the layout's i-th hole — a scanned 9-hole card associated with the back nine keeps its
// scores as holes 10..18 rather than discarding them.
function relayoutPositional(rv: ReviewModel, holeNums: number[]): ReviewModel {
  return {
    ...rv, holes: holeNums.length,
    players: rv.players.map((p) => ({
      ...p,
      cells: holeNums.map((num, i) => ({ hole: num, value: p.cells[i]?.value ?? null, uncertain: p.cells[i]?.uncertain ?? false })),
    })),
    anyUncertain: rv.players.some((p) => p.cells.slice(0, holeNums.length).some((c) => c.uncertain)),
  };
}

// B5 — completed-scorecard import. Two ways in: scan a photo of a finished card (handwriting read by the
// existing Workers AI vision model, reused — no new service), or enter a past round by hand. Both land in the
// SAME editable review grid: uncertain cells are highlighted, totals are recomputed independently, duplicates
// are flagged, and nothing is saved until the golfer confirms. Never fabricates a score.

function loadRounds(): any[] { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } }

export default function ImportRound() {
  const [stage, setStage] = useState<"choose" | "scanning" | "review">("choose");
  const [review, setReview] = useState<ReviewModel | null>(null);
  const [holes, setHoles] = useState<9 | 18>(18);
  const [whenISO, setWhenISO] = useState(() => localDateISO());
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);
  const [saveErr, setSaveErr] = useState("");
  const [meIdx, setMeIdx] = useState<number | null>(null);   // §1B — which row is the viewer (explicit)
  const [dupChoice, setDupChoice] = useState<"" | "update" | "separate">(""); // §1C — what to do about a duplicate
  const [manual, setManual] = useState(false);               // manual entry vs scanned (affects the self UX)
  const [pickerOpen, setPickerOpen] = useState(false);
  const [coursePick, setCoursePick] = useState<CoursePick | null>(null); // catalog course + pars/SI, when chosen
  // OWNER-3 — optional historical putts/fairway (row index → hole number → stat cell) + the shared editor target.
  const [hstats, setHstats] = useState<Record<number, Record<number, any>>>({});
  const [hedit, setHedit] = useState<{ pi: number; hi: number; seq: boolean } | null>(null);
  const [pending, setPending] = useState<{ pick: CoursePick; mode: "positional" | "identity"; drops: number[]; courseChanged: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // P3 — automatic course identification from the scanned card's PRINTED text (name / town / par / yardage
  // rows / rating-slope) against the saved catalog. Always a suggestion: the golfer confirms in the picker.
  const [ident, setIdent] = useState<{ status: "confident" | "ambiguous" | "none" | "error"; candidates: Scored[]; signature: CardSignature | null } | null>(null);
  const [identBusy, setIdentBusy] = useState(false);
  const [preselect, setPreselect] = useState<{ hit: CourseHit; tee?: string | null; layout?: any } | null>(null);
  const [contrib, setContrib] = useState<{ state: "idle" | "busy" | "done" | "error"; msg: string }>({ state: "idle", msg: "" });
  // P3 — later association: "#/import/attach/<code>" reopens an imported round that was saved unmatched.
  const [attachCode, setAttachCode] = useState<string | null>(null);
  useEffect(() => {
    const m = location.hash.match(/^#\/import\/attach\/([A-Za-z0-9_]+)/);
    if (!m) return;
    const r = loadRounds().find((x: any) => x.code === m[1]);
    const rv = reviewFromRound(r);
    if (!r || !rv || r.courseId) return;
    setAttachCode(r.code);
    const me = Math.max(0, (r.players || []).findIndex((p: any) => p.id === r.me));
    setManual(false); setReview(rv); setMeIdx(me); setDupChoice(""); setCoursePick(null); setStage("review");
    if (r.playedAt) { const d = new Date(r.playedAt); setWhenISO(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // P12 §5 — "#/import/edit/<code>" reopens a saved imported / hand-entered round for correction: scores, putts and
  // fairways, the play date, and the course / tee. The same review screen, prefilled with what GS2 already has.
  const [editCode, setEditCode] = useState<string | null>(null);
  useEffect(() => {
    const m = location.hash.match(/^#\/import\/edit\/([A-Za-z0-9_]+)/);
    if (!m) return;
    const r = loadRounds().find((x: any) => x.code === m[1]);
    const rv = reviewFromRound(r);
    if (!r || !rv) { location.hash = "#/history"; return; }
    setEditCode(r.code);
    const ids: string[] = (r.players || []).map((p: any) => p.id);
    setManual(ids.length === 1); setReview(rv); setMeIdx(Math.max(0, ids.indexOf(r.me))); setDupChoice(""); setStage("review");
    const st: Record<number, Record<number, any>> = {};
    ids.forEach((id, i) => { const src = (r.stats || {})[id]; if (src && Object.keys(src).length) st[i] = JSON.parse(JSON.stringify(src)); });
    setHstats(st);
    const course: any[] = Array.isArray(r.course) ? r.course : [];
    const has = (k: string) => course.some((h) => h && h[k] != null);
    // What the round already knows about its course is carried as the current choice (changing it is optional).
    if (r.courseId || has("par")) setCoursePick({ id: r.courseId || null, version: r.courseVersion || null, name: String(r.courseName || r.name || ""), holeNums: course.map((h) => h.num),
      pars: has("par") ? course.map((h) => h.par ?? null) : null, parsComplete: !!r.parKnown, si: has("si") ? course.map((h) => h.si ?? null) : null, yards: has("yards") ? course.map((h) => h.yards ?? null) : null,
      teeName: r.teeName || undefined, rating: r.teeRating ?? null, slope: r.teeSlope ?? null, layout: r.courseLayout || undefined, holes: course.length } as any);
    else setCoursePick(null);
    const when = r.playedAt || r.endedAt;
    if (when) { const d = new Date(when); setWhenISO(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Package 14 H — "Simulator round": the same flow, saved apart. What was entered goes along when the switch is turned.
  // "#/import/sim" (older links and buttons) opens it switched on.
  const [sim, setSim] = useState<SimCarry | null>(() => (/^#\/import\/sim\/?$/.test(location.hash) ? { draft: null, dateISO: localDateISO(), holes: 18, pick: null } : null));
  const simKept = useRef<SimDraft | null>(null);              // a total or simulator settings an outdoor round has no place for
  const simOn = () => setSim({ draft: review && stage === "review" && meIdx != null ? draftFromReview(review, meIdx, coursePick, hstats[meIdx] || {}, simKept.current) : null, dateISO: whenISO, holes: review && stage === "review" ? (review.holes === 9 ? 9 : 18) : holes, pick: coursePick });
  const simOff = (c: SimCarry) => {
    setSim(null); setWhenISO(c.dateISO); setHoles(c.holes); simKept.current = c.draft;
    if (!c.draft) { setStage("choose"); return; }
    const back = reviewFromDraft(c.draft, getAccount() ? golfName() : "You"), nums = sideHoles(c.draft.side);
    const same = (p: CoursePick | null) => !!p && (p.id ?? null) === (c.draft!.courseId ?? null) && p.name === c.draft!.course && p.holeNums.length === nums.length && p.holeNums.every((n, i) => n === nums[i]);
    if (review && meIdx != null && review.players.length > 1 && review.players[meIdx].cells.every((x, i) => x.hole === nums[i]) && review.players[meIdx].cells.length === nums.length) {   // the others on a scanned card stay
      const players = review.players.map((p, i) => (i === meIdx ? { ...p, cells: back.review.players[0].cells } : p));
      setReview({ ...review, course: c.draft.course, players, anyUncertain: players.some((p) => p.cells.some((x) => x.uncertain)) }); setHstats((h) => ({ ...h, [meIdx]: back.stats }));
    } else { setManual(true); setReview(back.review); setMeIdx(0); setHstats({ 0: back.stats }); }
    setCoursePick(same(c.pick) ? c.pick : same(coursePick) ? coursePick : back.pick); setDupChoice(""); setStage("review");
  };
  const openPicker = (pre: { hit: CourseHit; tee?: string | null; layout?: any } | null) => { setPreselect(pre); setPickerOpen(true); };
  const identify = async (raw: any, n: number) => {
    const sig = raw?.printed || (raw?.course ? { name: raw.course } : null);
    if (!sig) return;
    setIdentBusy(true);
    try {
      const r = await fetch("/api/courses/identify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ holes: n, signature: sig }) });
      const d: any = await r.json();
      setIdent({ status: r.ok ? (d.status || "none") : "error", candidates: d.candidates || [], signature: d.signature || null });
    } catch { setIdent({ status: "error", candidates: [], signature: null }); }
    finally { setIdentBusy(false); }
  };
  const contribute = async () => {
    const n = review?.holes || holes;
    const course = ident?.signature ? courseFromSignature(ident.signature, n) : null;
    if (!course) return;
    setContrib({ state: "busy", msg: "" });
    try {
      const acc: any = getAccount();
      const r = await fetch("/api/courses/contribute", { method: "POST", headers: { "content-type": "application/json", ...(acc ? { "x-account-id": acc.id, "x-account-secret": acc.secret } : {}) }, body: JSON.stringify({ course, confirmed: true }) });
      const d: any = await r.json().catch(() => ({}));
      if (!d.ok) { setContrib({ state: "error", msg: d.error === "qa-failed" ? `The printed card didn't pass the data check: ${(d.issues || [])[0]?.msg || "invalid card"}` : "Couldn't add the course right now — you can still save the round unmatched." }); return; }
      setContrib({ state: "done", msg: d.status === "created" ? "Added — confirm the tee and layout." : "That course is already on file — your card was sent for review. Confirm the course below." });
      openPicker({ hit: { id: d.id, name: course.name, where: course.where || "", lat: null, lng: null }, tee: null, layout: null });
    } catch { setContrib({ state: "error", msg: "Couldn't add the course right now — you can still save the round unmatched." }); }
  };
  const signedIn = !!getAccount();
  const back = () => { location.hash = "#/history"; };
  const toReview = (rv: ReviewModel, isManual: boolean) => { setManual(isManual); setReview(rv); setMeIdx(rv.players.length === 1 ? 0 : null); setDupChoice(""); setCoursePick(null); setStage("review"); };
  // For a signed-in golfer entering their OWN round by hand, the single row is implicitly the account owner —
  // no name field, no "This is me" checkbox, no repeated account info. Scanned multi-player cards keep the
  // explicit golfer-row selection to prevent misattribution.
  const selfOnly = signedIn && manual && !!review && review.players.length === 1;

  // Scores dropped by an IDENTITY relayout (holes not in the new layout).
  const dropsByIdentity = (pick: CoursePick): number[] => {
    if (!review) return [];
    const set = new Set(pick.holeNums);
    const lost = new Set<number>();
    review.players.forEach((p) => p.cells.forEach((c) => { if (c.value != null && !set.has(c.hole)) lost.add(c.hole); }));
    return [...lost].sort((a, b) => a - b);
  };
  const commitCourse = (pick: CoursePick, mode: "positional" | "identity") => {
    setCoursePick(pick); setPending(null);
    setReview((rv) => (rv ? { ...(mode === "positional" ? relayoutPositional(rv, pick.holeNums) : relayoutByIdentity(rv, pick.holeNums)), course: pick.name } : rv));
  };
  const applyCourse = (pick: CoursePick) => {
    if (!review) return;
    if (!coursePick) {
      // FIRST association — positional. Confirm when: entered columns extend past the chosen layout, OR a
      // SCANNED card would be RENUMBERED (e.g. columns 1–9 → back nine 10–18), which is ambiguous.
      const extra = review.players.some((p) => p.cells.slice(pick.holeNums.length).some((c) => c.value != null));
      const renumbered = pick.holeNums.some((n, i) => n !== i + 1);
      const hasScores = review.players.some((p) => p.cells.some((c) => c.value != null));
      if (extra || (!manual && renumbered && hasScores)) { setPending({ pick, mode: "positional", drops: [], courseChanged: false }); return; }
      commitCourse(pick, "positional"); return;
    }
    // SUBSEQUENT change — confirm if scores would be dropped OR the course identity changes (so scores are
    // never silently carried onto a different course).
    const drops = dropsByIdentity(pick);
    const courseChanged = (pick.id ?? null) !== (coursePick.id ?? null);
    if (drops.length > 0 || courseChanged) { setPending({ pick, mode: "identity", drops, courseChanged }); return; }
    commitCourse(pick, "identity");
  };

  const onFile = async (f: File) => {
    setErr(""); setStage("scanning");
    try {
      const r = await fetch(`/api/scorecard/scan?holes=${holes}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: await f.arrayBuffer() });
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error((d as any).error === "unreadable" ? "Couldn't read that card — try a clearer, straight-on photo, or enter it by hand." : "Scan failed — try again or enter it by hand."); }
      const raw = await r.json() as any;
      toReview(normalizeScan(raw, { holes }), false);
      setIdent(null); setContrib({ state: "idle", msg: "" });
      identify(raw, holes);
    } catch (e: any) { setErr(String(e?.message || e)); setStage("choose"); }
  };
  const startManual = () => toReview(manualRoundTemplate(holes, [getAccount() ? golfName() : "You"]), true);

  const setCell = (pi: number, hole: number, raw: string) => {
    setReview((rv) => { if (!rv) return rv; const v = raw.trim() === "" ? null : Math.max(1, Math.min(20, parseInt(raw) || 0)) || null;
      const players = rv.players.map((p, i) => i === pi ? { ...p, cells: p.cells.map((c) => c.hole === hole ? { hole, value: v, uncertain: false } : c) } : p);
      return { ...rv, players, anyUncertain: players.some((p) => p.cells.some((c) => c.uncertain)) }; });
  };
  const setName = (pi: number, name: string) => setReview((rv) => rv ? { ...rv, players: rv.players.map((p, i) => i === pi ? { ...p, name } : p) } : rv);
  // (Entry is now the shared <Scorecard> in editable mode — direct cell entry with numeric auto-advance;
  // setCell keeps the blank-stays-blank / clamp-to-1..20 rules. The old plus/minus stepper was removed.)
  const meName = review && meIdx != null ? review.players[meIdx]?.name || "" : "";
  const meCells = review && meIdx != null ? review.players[meIdx]?.cells || [] : [];
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(whenISO) && Number.isFinite(isoToLocalTs(whenISO));
  const dupCode = review && meIdx != null && dateOk && !attachCode && !editCode ? findDuplicate({ courseId: coursePick?.id ?? null, course: review.course, layout: coursePick?.layout ?? null, whenTs: isoToLocalTs(whenISO), meName, acct: getAccount()?.id ?? null, holeNums: meCells.map((c) => c.hole), scores: meCells.map((c) => c.value) }, loadRounds()) : null;
  // §2B — only an existing IMPORTED round owned by this golfer may be UPDATED. A live/casual/managed round
  // that happens to match must never be overwritten by an imported snapshot — those can only be saved separate.
  const acctId = getAccount()?.id;
  const dupRound = dupCode ? loadRounds().find((r: any) => r.code === dupCode) : null;
  const dupUpdatable = !!(dupRound && dupRound.source === "import" && (dupRound.acct || undefined) === (acctId || undefined));
  // Reset the duplicate decision whenever the candidate (course/date/row) changes, so a stale choice can't
  // ride along to a different round.
  useEffect(() => { setDupChoice(""); }, [dupCode, meIdx, whenISO, review?.course, coursePick?.id, coursePick?.layout]);
  const base = review ? readyToImport(review) : { ready: false, reason: "" };
  const meHasScore = meCells.some((c) => c.value != null);
  // WS-SV — an explicit unresolved state for this local draft: a hole whose putts exceed its strokes is flagged on
  // the card ("putts exceed strokes — fix") and the round can't be saved until it is fixed (correct the strokes,
  // set or clear the putts). Nothing is changed for the golfer.
  const svBad: { pi: number; hole: number }[] = [];
  if (review) review.players.forEach((p, pi) => p.cells.forEach((c) => { if (statIssueOf(c.value, hstats[pi]?.[c.hole])) svBad.push({ pi, hole: c.hole }); }));
  const gate = !base.ready ? base
    : svBad.length ? { ready: false, reason: `Putts are more than strokes on hole ${svBad.map((b) => b.hole).join(", ")} — tap ${svBad.length === 1 ? "it" : "each"} on the card to fix the strokes or the putts.` }
    : !dateOk ? { ready: false, reason: "Enter a valid date for this round." }
    : meIdx == null ? { ready: false, reason: "Tap “This is me” on your own row." }
    : !meHasScore ? { ready: false, reason: "Your row needs at least one score." }
    : dupCode && dupUpdatable && !dupChoice ? { ready: false, reason: "Choose how to handle the possible duplicate below." }
    : { ready: true, reason: "" };

  const doImport = () => {
    if (!review || meIdx == null) return;
    setSaveErr("");
    // §2B — "update" reuses the existing id ONLY when it's an owned import; otherwise always a new id.
    const reuse = dupCode && dupUpdatable && dupChoice === "update" ? dupCode : undefined;
    const whenTs = isoToLocalTs(whenISO);
    const round = buildImportedRound(review, {
      whenTs, meIndex: meIdx, acct: acctId,
      coursePars: coursePick?.pars ?? null, courseSI: coursePick?.si ?? null, courseYards: coursePick?.yards ?? null,
      courseId: coursePick?.id ?? null, version: coursePick?.version ?? null, teeName: coursePick?.teeName ?? null,
      rating: coursePick?.rating ?? null, slope: coursePick?.slope ?? null, layout: coursePick?.layout ?? null,
      parsComplete: coursePick?.parsComplete ?? false,
      // WS-SV — the hole editor's putts/fairway were never passed in, so historical entry silently dropped them.
      stats: hstats,
    });
    if (reuse) round.code = reuse;
    // Later association updates the SAME imported round, keeping its identity, played date and stats (WS-G).
    let toSave = round;
    if (attachCode) { const orig = loadRounds().find((r: any) => r.code === attachCode); toSave = orig ? attachCourseToRound(orig, round) : { ...round, code: attachCode }; }
    // P12 §5 — an edit corrects the SAME round (identity kept; never a second copy).
    if (editCode) { const orig = loadRounds().find((r: any) => r.code === editCode); if (!orig) { setSaveErr("This round is no longer on this device."); return; } toSave = editImportedRound(orig, round, { whenTs, courseChosen: !!coursePick }); }
    // §1D — honest save: only report success if the local write actually succeeded.
    let ok = false;
    try {
      const list = loadRounds().filter((r) => r.code !== toSave.code);
      list.unshift(toSave);
      localStorage.setItem("gs:rounds", JSON.stringify(list));
      ok = true;
    } catch { ok = false; }
    if (!ok) { setSaveErr("Couldn't save on this device — storage may be full. Nothing was added."); return; }
    if (getAccount()) pushRound(toSave); // syncs in the background; the on-device save is what we confirm here
    setSaved(true);
    setTimeout(() => { location.hash = "#/history"; }, 900);
  };

  if (sim) return <SimRound start={sim} onOff={simOff} />;
  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head">
        <button className="backbtn" aria-label="Back" onClick={back}><ChevronLeft size={20} /></button>
        <h2>{editCode ? "Edit round" : "Add a past round"}</h2><span />
      </header>
      <div className="panel">
        {stage === "choose" && (
          <div className="imp-choose">
            <SimSwitch on={false} onChange={simOn} />
            <div className="imp-holes">
              <span>Holes</span>
              <button className={holes === 18 ? "on" : ""} onClick={() => setHoles(18)}>18</button>
              <button className={holes === 9 ? "on" : ""} onClick={() => setHoles(9)}>9</button>
            </div>
            <button className="imp-opt" onClick={startManual}>
              <PenLine size={20} /><div><b>Enter it by hand</b><span>Type the scores from a past round</span></div>
            </button>
            <button className="imp-opt" onClick={() => fileRef.current?.click()}>
              <Camera size={20} /><div><b>Scan your finished card</b><span>Take or upload a photo of the card you played</span></div>
            </button>
            <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
            {err && <div className="imp-err"><AlertTriangle size={15} /> {err}</div>}
            <p className="imp-note" data-testid="photo-trial">{PHOTO_TRIAL} Nothing is saved until you do.</p>
          </div>
        )}

        {stage === "scanning" && <div className="imp-scanning"><span className="spin sm" /> Reading your scorecard…</div>}

        {stage === "review" && review && (
          <div className="imp-review">
            {!editCode && !attachCode && meIdx != null && <SimSwitch on={false} onChange={simOn} />}
            {!coursePick && (identBusy || ident) && (
              <div className="imp-ident" role="status">
                <div className="imp-ident-h"><ScanSearch size={15} /> {identBusy ? "Matching the printed card to a course…"
                  : ident!.status === "confident" ? "Matched from your card"
                  : ident!.status === "ambiguous" ? "This card could be one of these courses"
                  : ident!.status === "error" ? "Couldn't check the course right now"
                  : "No saved course matches this card"}</div>
                {!identBusy && ident!.candidates.slice(0, ident!.status === "confident" ? 1 : 3).map((c) => (
                  <button key={c.id} className="imp-ident-row" onClick={() => openPicker({ hit: { id: c.id, name: c.name, where: c.where, lat: null, lng: null }, tee: c.tee, layout: c.layout === "front9" || c.layout === "back9" ? c.layout : null })}>
                    <span className="imp-ident-nm"><b>{c.name}</b>{c.where ? <em>{c.where}</em> : null}
                      <small>{[c.tee ? `${c.tee} tees` : null, c.layout === "front9" ? "Front 9" : c.layout === "back9" ? "Back 9" : null, c.rating != null && c.slope != null ? `${c.rating}/${c.slope}` : null].filter(Boolean).join(" · ")}{c.evidence.length ? ` — ${c.evidence.slice(0, 3).join(", ")}` : ""}</small>
                    </span>
                    <span className="imp-ident-conf">{Math.round(c.confidence * 100)}%</span>
                    <ChevronRight size={16} />
                  </button>
                ))}
                {!identBusy && ident!.status === "none" && ident!.signature && courseFromSignature(ident!.signature, review.holes) && contrib.state !== "done" && (
                  <button className="imp-ident-add" disabled={contrib.state === "busy"} onClick={contribute}>Add “{ident!.signature.name}” to GS2 from this card</button>
                )}
                {contrib.msg && <span className={contrib.state === "error" ? "imp-ident-msg err" : "imp-ident-msg"}>{contrib.msg}</span>}
                {!identBusy && <span className="imp-ident-note">{ident!.status === "none" || ident!.status === "error" ? "Search for the course below, or save the round without one." : "Tap to confirm the course, tee and layout — nothing is attached until you do."}</span>}
              </div>
            )}
            {attachCode && !coursePick && <div className="imp-warn"><MapPin size={15} /> Attach the course you played — your scores stay with their hole numbers.</div>}
            <div className="imp-field"><span>Course</span>
              <button className="imp-course" onClick={() => openPicker(null)}>
                <MapPin size={16} />
                <span className="imp-course-nm">{review.course ? review.course : "Search for the course"}
                  {coursePick ? <em>{coursePick.id ? `${coursePick.layout === "front9" ? "Front 9" : coursePick.layout === "back9" ? "Back 9" : coursePick.holes + " holes"}${coursePick.teeName ? " · " + coursePick.teeName : ""}` : "Unmatched course"}</em> : null}
                </span>
                <ChevronRight size={16} />
              </button>
              {coursePick && !coursePick.parsComplete && <span className="imp-course-hint">{coursePick.pars ? "This layout is missing par for some holes" : "No par data for this course yet"} — the round saves and shows your gross, but won't count toward par stats or handicap until complete pars are attached.</span>}
            </div>
            <label className="imp-field">Date<input type="date" value={whenISO} onChange={(e) => setWhenISO(e.target.value)} /></label>
            <CoursePicker open={pickerOpen} onClose={() => { setPickerOpen(false); setPreselect(null); }} onPick={applyCourse} defaultHoles={review.holes} initialQuery={review.course || ""} preselect={preselect} />
            {pending && (
              <div className="imp-confirm">
                <AlertTriangle size={15} />
                {pending.courseChanged && pending.drops.length === 0
                  ? <>Associate the scores you entered with <b>{pending.pick.name}</b>? Make sure this is the right course.</>
                  : pending.mode === "positional"
                    ? (pending.pick.holeNums.some((n, i) => n !== i + 1)
                        ? <>Map your entered columns to {pending.pick.name} holes {pending.pick.holeNums[0]}–{pending.pick.holeNums[pending.pick.holeNums.length - 1]}? Check the hole order matches your card.</>
                        : <>Using {pending.pick.name}{pending.pick.layout === "front9" ? " (Front 9)" : ""} keeps only the first {pending.pick.holeNums.length} holes you entered. Continue?</>)
                    : <>Changing to {pending.pick.name}{pending.pick.layout === "front9" ? " (Front 9)" : pending.pick.layout === "back9" ? " (Back 9)" : ""} removes scores for holes {pending.drops.join(", ")}. Continue?</>}
                <div className="imp-dupopts">
                  <button className="on" onClick={() => commitCourse(pending.pick, pending.mode)}>{pending.courseChanged && pending.drops.length === 0 ? "Use this course" : "Change anyway"}</button>
                  <button onClick={() => setPending(null)}>Keep my scores</button>
                </div>
              </div>
            )}
            {review.anyUncertain && <div className="imp-warn"><AlertTriangle size={15} /> Some scores couldn't be read clearly — the highlighted cells need a value (or leave blank).</div>}
            {!selfOnly && review.players.length > 1 && meIdx == null && <div className="imp-warn"><AlertTriangle size={15} /> Tap "This is me" on your own row — only your scores go to your stats.</div>}
            {dupCode && dupUpdatable && (
              <div className="imp-dup">
                <AlertTriangle size={15} /> This looks like a past round you already imported.
                <div className="imp-dupopts">
                  <button className={dupChoice === "update" ? "on" : ""} onClick={() => setDupChoice("update")}>Update that import</button>
                  <button className={dupChoice === "separate" ? "on" : ""} onClick={() => setDupChoice("separate")}>Save as separate</button>
                </div>
              </div>
            )}
            {dupCode && !dupUpdatable && (
              <div className="imp-dup"><AlertTriangle size={15} /> You already have a round from this course and date. This import will be saved as a separate round — it won't change the existing one.</div>
            )}
            {/* Multi-player (scanned) cards keep an explicit golfer-row selection + name editing. */}
            {!selfOnly && (
              <div className="ihe-players">
                <span className="ihe-players-lbl">Players — tap the check to mark yourself</span>
                {review.players.map((p, pi) => (
                  <div className={`ihe-phd ${meIdx === pi ? "on" : ""}`} key={pi}>
                    <button className={`imp-merow ${meIdx === pi ? "on" : ""}`} onClick={() => setMeIdx(pi)} aria-label={`${p.name || "player"} is me`} aria-pressed={meIdx === pi}>{meIdx === pi ? <Check size={14} /> : ""}</button>
                    <input className="imp-pname" value={p.name} onChange={(e) => setName(pi, e.target.value)} placeholder={`Player ${pi + 1}`} />
                    <span className="ihe-ptot">{recomputeTotal(p.cells).total || ""}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Mobile-friendly hole-by-hole entry — a VERTICAL list, no horizontal scrolling. Reuses the GSS
                score-stepper pattern; par shows when a course is attached; the running total is always visible. */}
            {(() => {
              const meP = review.players[meIdx ?? 0];
              const entered = meP ? meP.cells.filter((c) => c.value != null).length : 0;
              const total = selfOnly && meP ? recomputeTotal(meP.cells).total : 0;
              const holeNums = (review.players[0]?.cells || []).map((c) => c.hole);
              const scPlayers = review.players.map((p, pi) => ({
                name: selfOnly ? "You" : (p.name || `Player ${pi + 1}`),
                isMe: selfOnly || meIdx === pi,
                scores: holeNums.map((_, i) => p.cells[i]?.value ?? null),
                uncertain: holeNums.map((_, i) => !!p.cells[i]?.uncertain),
                cellStatus: (i: number) => (statIssueOf(p.cells[i]?.value ?? null, hstats[pi]?.[holeNums[i]]) ? "fix" as const : undefined),   // WS-SV
              }));
              return (
                <div className="ihe">
                  <div className="ihe-prog">
                    <span>{entered} of {review.holes} holes{selfOnly && total ? ` · ${total}` : ""}</span>
                    <div className="ihe-bar"><div style={{ width: `${Math.round((entered / Math.max(1, review.holes)) * 100)}%` }} /></div>
                  </div>
                  {/* R-SHARED-1 P2 — the owner wants the SAME scorecard they see while playing, not plus/minus
                      hole cards. The one shared <Scorecard> in editable mode: tap a cell, numeric auto-advance,
                      totals + ±par, blanks stay blank. Par shows only when a course is attached. */}
                  <Scorecard editable holeNums={holeNums} pars={coursePick?.pars || undefined}
                    yards={coursePick?.yards || undefined} sis={coursePick?.si || undefined}
                    caption={<><b>{review.course || "Course not chosen yet"}</b>{coursePick?.teeName ? ` · ${coursePick.teeName} tees` : ""}{dateOk ? ` · ${new Date(isoToLocalTs(whenISO)).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}` : ""}</>}
                    notes={<p className="scard-note">Tap a box and type the score — it moves to the next hole on its own. Tap a hole number to add putts and fairway. Leave a hole blank if you don’t know it; blanks are never counted as par.</p>}
                    players={scPlayers}
                    onScore={(pi, hi, v) => setCell(pi, holeNums[hi], v == null ? "" : String(v))}
                    onCellExpand={(pi, hi) => setHedit({ pi, hi, seq: true })} />
                  <button className="ihe-holebyhole" onClick={() => { const pi = meIdx ?? 0; const cells = review.players[pi]?.cells || []; const first = Math.max(0, cells.findIndex((c) => c.value == null)); setHedit({ pi, hi: first, seq: true }); }}>
                    <PenLine size={18} /><span className="ihe-hbh-t">Enter hole by hole<small>Strokes, putts &amp; fairway</small></span>
                  </button>
                  {hedit && (() => {
                    const { pi, hi } = hedit;
                    const pl = review.players[pi]; const num = holeNums[hi];
                    const par = coursePick?.pars?.[hi] ?? null;
                    const v = pl?.cells[hi]?.value ?? null;
                    const sc = hstats[pi]?.[num] || {};
                    const putSt = (fn: (c: any) => void) => setHstats((all) => { const row = { ...(all[pi] || {}) }; const c = { ...(row[num] || {}) }; fn(c); if (Object.keys(c).length) row[num] = c; else delete row[num]; return { ...all, [pi]: row }; });
                    const next = hi + 1 < holeNums.length ? hi + 1 : null;
                    return (
                      <ScoreEditor
                        hole={{ num, par, yards: coursePick?.yards?.[hi] ?? null, si: coursePick?.si?.[hi] ?? null }}
                        entity={{ name: selfOnly ? "You" : (pl?.name || `Player ${pi + 1}`), kind: "golfer", isMe: selfOnly || meIdx === pi }}
                        cellId={`imp:${pi}:${num}`}
                        value={v}
                        status={v != null ? "confirmed" : "empty"}
                        hideSyncDot
                        maxScore={20}
                        onAdjust={(d) => setCell(pi, num, String(Math.max(1, Math.min(20, (v ?? (par ?? 4)) + d))))}
                        onSet={(val) => setCell(pi, num, String(val))}
                        onClear={() => setCell(pi, num, "")}
                        stats={{ putts: sc.putts ?? null, fairway: fairwayOf(sc),
                          onPutts: (pv) => putSt((c) => { if (pv == null) delete c.putts; else c.putts = pv; }),
                          onFairway: (fv) => putSt((c) => applyFirWire(c, firWire(fv))) }}
                        saveNote={{ tone: "info", text: "Kept on this page until you tap Save to my history." }}
                        onClose={() => setHedit(null)}
                        onNext={hedit.seq && next != null ? () => setHedit({ pi, hi: next, seq: true }) : undefined}
                        nextLabel={next != null ? `Next · Hole ${holeNums[next]}` : undefined}
                      />
                    );
                  })()}
                </div>
              );
            })()}
            {!gate.ready && gate.reason && <div className="imp-gate">{gate.reason}</div>}
            {saveErr && <div className="imp-err"><AlertTriangle size={15} /> {saveErr}</div>}
            <button className="imp-save" disabled={!gate.ready || saved} onClick={doImport}>{saved ? <><Check size={16} /> Saved</> : editCode ? "Save changes" : "Save to my history"}</button>
            <button className="imp-cancel" onClick={() => { setReview(null); setStage("choose"); }}>Start over</button>
          </div>
        )}
      </div>
    </div></div>
  );
}
