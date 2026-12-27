import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Camera, Check, ChevronLeft, ChevronRight, ImageUp, MapPin, PenLine, ScanSearch } from "lucide-react";
import CardEntry, { CourseField, SideSeg, SimSettings, type At } from "../components/CardEntry";
import CoursePicker, { type CourseHit, type CoursePick } from "../components/CoursePicker";
import { SimSwitch } from "../components/SimBits";
import { askConfirm } from "../components/ui/ask9";
import { getAccount, golfName, pushRound } from "../lib/account";
import type { CardSignature, Scored } from "../lib/courseIdentify";
import { fileToJpeg } from "../lib/imageFile";
import { afterOverlay } from "../lib/overlay9";
import { cardFromRecord, cardFromReview, cardFromSimScan, chooseMe, findPastDuplicate, holesOf, isRoundTotal, newCard, ownPar, partOf, pastProblem, pickFor, planCourse, recordOf, setCourse, setMode, setSide, shownHoles, withPar, withScore, withStat, type PastCard, type PastRow } from "../lib/pastCard";
import { PHOTO_TRIAL, courseFromSignature, normalizeScan } from "../lib/scorecardImport";
import type { SimScan } from "../lib/simCard";
import { asSimScan, sideHoles, type Side } from "../lib/simDraft";
import { isSimTotalOnly, isSimulator } from "../lib/simRecord";

// Add a past round, and the correction of one already saved: typed by hand or read from a picture, outdoors or on a
// simulator. One card, one set of controls (lib/pastCard.ts). The Simulator round switch only changes where the round is
// kept; turning it never changes what was entered. Nothing read from a picture is saved until the golfer has seen it,
// and nothing is made up. A simulator round never identifies, adds or changes a course.
//   #/import                add one          #/import/sim            the same, switched on
//   #/import/edit/<code>    correct one      #/import/sim/<code>     correct a simulator round (screens/SimRound.tsx)
//   #/import/attach/<code>  choose the course of a round saved without one
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** The golfer's own calendar day at noon: the day stays the same in every time zone. */
const noonOf = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d, 12).getTime(); };
const loadRounds = (): any[] => { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } };
const PART = { out: "Front 9", in: "Back 9", total: "Total" } as const;
const LAYOUT_NAME: Record<string, string> = { front9: "Front 9", back9: "Back 9" };
const sum = (nums: number[], r: PastRow) => nums.reduce((t, n) => t + (r.scores[n] || 0), 0);

export default function ImportRound() {
  const [open] = useState(() => {
    const m = /^#\/import\/(edit|attach|sim)\/([A-Za-z0-9_-]+)/.exec(location.hash); if (!m) return null;
    const rec = loadRounds().find((r) => r.code === m[2]), card = rec && (m[1] === "sim") === isSimulator(rec) && !(m[1] === "attach" && rec.courseId) ? cardFromRecord(rec) : null;
    return { how: m[1] as "edit" | "attach" | "sim", rec, card };
  });
  const editing = open?.card ? open.rec : null, attach = open?.how === "attach";
  useEffect(() => { if (open && !open.card) location.hash = "#/history"; }, [open]);
  const [sim, setSim] = useState(() => (editing ? isSimulator(editing) : /^#\/import\/sim\/?$/.test(location.hash)));
  const [card, setCard] = useState<PastCard | null>(open?.card || null);
  const [side, setSideFirst] = useState<Side>("18");         // chosen before there is a card
  const [scan, setScan] = useState<SimScan | null>(null);    // totals printed on a simulator's card, to compare with
  const [scanned, setScanned] = useState(false);
  const [dateISO, setDateISO] = useState(() => isoOf(editing ? new Date(editing.playedAt || editing.endedAt) : new Date()));
  const [reading, setReading] = useState(false);
  const [err, setErr] = useState("");
  const [touched, setTouched] = useState(false);
  const [dupChoice, setDupChoice] = useState<"" | "update" | "separate">("");
  const [at, setAt] = useState<At>(null);
  const [stats, setStats] = useState(() => !!card && card.me != null && Object.keys(card.rows[card.me].stats).length > 0);
  const [picker, setPicker] = useState<{ pre: { hit: CourseHit; tee?: string | null; layout?: any } | null } | null>(null);
  const [asked, setAsked] = useState<CoursePick | null>(null); // a course that would change the scores: the golfer decides
  // The printed text of a scanned card compared with the saved courses. Only ever a suggestion, confirmed in the picker.
  const [ident, setIdent] = useState<{ status: "confident" | "ambiguous" | "none" | "error"; candidates: Scored[]; signature: CardSignature | null } | null>(null);
  const [identBusy, setIdentBusy] = useState(false);
  const [contrib, setContrib] = useState<{ state: "idle" | "busy" | "done" | "error"; msg: string }>({ state: "idle", msg: "" });
  const camRef = useRef<HTMLInputElement>(null), fileRef = useRef<HTMLInputElement>(null);
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const change = (fn: (c: PastCard) => PastCard) => { setTouched(true); setCard((c) => (c ? fn(c) : c)); };
  const changeRow = (row: number, fn: (r: PastRow) => PastRow) => change((c) => ({ ...c, rows: c.rows.map((r, i) => (i === row ? fn(r) : r)) }));
  const today = isoOf(new Date()), acct = getAccount()?.id as string | undefined;
  const problem = card ? pastProblem(card, sim, dateISO, today) : "";
  const record = useMemo(() => (card && !problem ? recordOf(card, sim, { whenTs: noonOf(dateISO), name: golfName(), acct, orig: editing || undefined, attach, code: "past_draft" }) : null), [card, sim, dateISO, problem]); // eslint-disable-line react-hooks/exhaustive-deps
  const dup = useMemo(() => (card && record && !editing ? findPastDuplicate(card, record, sim, loadRounds()) : null), [record]); // eslint-disable-line react-hooks/exhaustive-deps
  const decide = !!dup && (dup.update || dup.holes);         // a round played in GS2 is only mentioned: it is never replaced
  useEffect(() => { setDupChoice(""); }, [dup?.round.code, dup?.holes]);

  // ---- ways in
  const reset = () => { setScan(null); setScanned(false); setIdent(null); setContrib({ state: "idle", msg: "" }); setAsked(null); setErr(""); setAt(null); };
  const manual = () => { reset(); setStats(false); setCard(newCard(side, getAccount() ? golfName() : "You")); };
  const startOver = async () => { if (touched && !(await askConfirm("What you entered here is not saved.", { title: "Start over?", confirmLabel: "Start over", danger: true }))) return; reset(); setCard(null); setTouched(false); };
  const leave = async () => {
    if (touched && !(await askConfirm("What you entered here is not saved.", { title: "Leave without saving?", confirmLabel: "Leave", danger: true }))) return;
    afterOverlay(() => { location.hash = editing ? `#/history/${editing.code}` : "#/history"; });
  };
  const read = async (f: File | undefined) => {
    if (!f) return; reset(); setReading(true);
    const n = sideHoles(side).length;
    try {
      let body: Blob | ArrayBuffer; try { body = sim ? await fileToJpeg(f, 2000) : await f.arrayBuffer(); } catch { throw new Error("That file could not be opened as a picture."); }
      const r = await fetch(`/api/scorecard/scan?${sim ? "kind=sim&holes=18" : `holes=${n}`}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body });
      if (!alive.current) return;
      const raw = r.ok ? await r.json().catch(() => null) as any : null, got = sim ? asSimScan(raw) : null, rv = !sim && raw ? normalizeScan(raw, { holes: n }) : null;
      if (!got && !rv?.players.length) throw new Error(r.status === 429 ? "Too many scans just now. Try again in a few minutes, or enter it by hand." : r.status === 413 ? "That picture is too large. Try a screenshot." : r.ok || r.status === 422 ? "No scores could be read. Try a sharper, straight-on picture, or enter it by hand." : "The card could not be read right now. Try again, or enter it by hand.");
      const c = got ? cardFromSimScan(got) : cardFromReview(rv!, side);
      setScan(got); if (got?.date && got.date <= today) setDateISO(got.date);
      setScanned(true); setTouched(true); setCard(c); setStats(c.me != null && Object.keys(c.rows[c.me].stats).length > 0);
      if (!got) void identify(raw, n);
    } catch (e: any) { if (alive.current) setErr(e instanceof TypeError ? "You're offline. Connect to scan, or enter it by hand." : String(e?.message || e)); }
    finally { if (alive.current) setReading(false); }
  };
  const identify = async (raw: any, n: number) => {
    const sig = raw?.printed || (raw?.course ? { name: raw.course } : null); if (!sig) return;
    setIdentBusy(true);
    try {
      const r = await fetch("/api/courses/identify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ holes: n, signature: sig }) });
      const d: any = await r.json();
      setIdent({ status: r.ok ? (d.status || "none") : "error", candidates: d.candidates || [], signature: d.signature || null });
    } catch { setIdent({ status: "error", candidates: [], signature: null }); }
    finally { setIdentBusy(false); }
  };
  const contribute = async () => {
    const course = ident?.signature && card ? courseFromSignature(ident.signature, holesOf(card, false).length) : null; if (!course) return;
    setContrib({ state: "busy", msg: "" });
    const failed = "Couldn't add the course right now. You can still save the round without it.";
    try {
      const acc: any = getAccount();
      const r = await fetch("/api/courses/contribute", { method: "POST", headers: { "content-type": "application/json", ...(acc ? { "x-account-id": acc.id, "x-account-secret": acc.secret } : {}) }, body: JSON.stringify({ course, confirmed: true }) });
      const d: any = await r.json().catch(() => ({}));
      if (!d.ok) { setContrib({ state: "error", msg: d.error === "qa-failed" ? `The printed card didn't pass the data check: ${(d.issues || [])[0]?.msg || "invalid card"}` : failed }); return; }
      setContrib({ state: "done", msg: d.status === "created" ? "Added. Confirm the tee and layout." : "That course is already on file. Your card was sent for review; confirm the course below." });
      setPicker({ pre: { hit: { id: d.id, name: course.name, where: course.where || "", lat: null, lng: null }, tee: null, layout: null } });
    } catch { setContrib({ state: "error", msg: failed }); }
  };
  const commitCourse = (pick: CoursePick) => { setAsked(null); setAt(null); change((c) => setCourse(c, planCourse(c, pick, sim, scanned), sim)); };
  const applyCourse = (pick: CoursePick) => { setPicker(null); if (!card) return; if (planCourse(card, pick, sim, scanned).ask) setAsked(pick); else commitCourse(pick); };

  const save = async () => {
    if (!card || !record) return;
    const over = !editing && dup?.update && dupChoice === "update" ? dup.round : null, orig = editing ? loadRounds().find((r) => r.code === editing.code) : sim ? over : null;
    if (editing && !orig) { setErr("This round is no longer on this device."); return; }
    if (editing && card.mode === "total" && !isRoundTotal(editing) && !isSimTotalOnly(editing) && !(await askConfirm("The hole scores of this round are removed.", { title: "Save the total only?", confirmLabel: "Save the total", danger: true }))) return;
    const rec = recordOf(card, sim, { whenTs: noonOf(dateISO), name: golfName(), acct, orig: orig || undefined, attach, code: over?.code }); if (!rec) return;
    if (over) rec.savedAt = Math.max(rec.savedAt, (Number(over.savedAt) || 0) + 1);
    // Said to be saved only once it is on this device; the account follows in the background.
    try { localStorage.setItem("gs:rounds", JSON.stringify([rec, ...loadRounds().filter((r) => r.code !== rec.code)])); }
    catch { setErr("This device is out of space, so the round was not saved."); return; }
    if (getAccount()) pushRound(rec);
    afterOverlay(() => { location.hash = `#/history/${rec.code}`; });       // straight to the saved card: that is the confirmation
  };

  const switchRow = !editing && <SimSwitch on={sim} onChange={(v) => { setSim(v); setAt(null); }} />;
  const errLine = err && <div className="imp-err" role="alert"><AlertTriangle size={15} aria-hidden="true" /> {err}</div>;

  const form = (card: PastCard) => {
    const nums = holesOf(card, sim), total = card.mode === "total", mine = card.me != null ? card.rows[card.me] : null;
    // A simulator round holds the golfer's own row only, so only that row is shown once they have said which it is.
    const shown = sim && card.me != null ? [card.me] : card.rows.map((_, i) => i);
    const flagged = total ? 0 : shown.reduce((t, i) => t + nums.filter((n) => card.rows[i].unsure[n]).length, 0);
    const notes = scan && mine && !total ? scan.players[card.me!].notes.map((x) => { const part = nums.filter((n) => (x.part === "in" ? n > 9 : x.part === "out" ? n <= 9 : true)); return { ...x, now: sum(part, mine), any: part.length > 0 }; }).filter((x) => x.any && x.now !== x.printed) : [];
    const plan = asked && planCourse(card, asked, sim, scanned);
    const vp = pickFor(card, nums), std = !sim && card.nums ? null : card.side;
    const why = sim ? "" : total ? "A total on its own doesn't count toward your handicap or statistics." : ownPar(card, nums) ? "You entered the par, so this round won't count toward your handicap or par statistics." : vp && !vp.parsComplete ? `${vp.pars ? "This course is missing par for some holes" : "There is no par for this course yet"}, so this round won't count toward your handicap or par statistics.` : "";
    return (
      <div className="imp-review sim-form" data-testid="sim-review">
        {switchRow}
        {card.rows.length > 1 && (
          <div className="ihe-players" data-testid="sim-who">
            <span className="ihe-players-lbl">Which one is you?</span>
            {card.rows.map((r, i) => (
              <div className={`ihe-phd ${card.me === i ? "on" : ""}`} key={i}>
                <button className={`imp-merow ${card.me === i ? "on" : ""}`} aria-label={`${r.name || `Player ${i + 1}`} is me`} aria-pressed={card.me === i} onClick={() => { change((c) => chooseMe(c, i)); setStats(Object.keys(r.stats).length > 0); }}>{card.me === i ? <Check size={16} aria-hidden="true" /> : null}</button>
                <input className="imp-pname" aria-label={`Name of player ${i + 1}`} value={r.name} placeholder={`Player ${i + 1}`} onChange={(e) => changeRow(i, (x) => ({ ...x, name: e.target.value }))} />
                <span className="ihe-ptot">{sum(nums, r) || r.gross}</span>
              </div>
            ))}
          </div>
        )}
        {!sim && !card.pick && (identBusy || ident) && (
          <div className="imp-ident" role="status">
            <div className="imp-ident-h"><ScanSearch size={15} aria-hidden="true" /> {identBusy ? "Matching the printed card to a course…" : ident!.status === "confident" ? "Matched from your card" : ident!.status === "ambiguous" ? "This card could be one of these courses" : ident!.status === "error" ? "Couldn't check the course right now" : "No saved course matches this card"}</div>
            {!identBusy && ident!.candidates.slice(0, ident!.status === "confident" ? 1 : 3).map((c) => (
              <button key={c.id} className="imp-ident-row" onClick={() => setPicker({ pre: { hit: { id: c.id, name: c.name, where: c.where, lat: null, lng: null }, tee: c.tee, layout: c.layout === "front9" || c.layout === "back9" ? c.layout : null } })}>
                <span className="imp-ident-nm"><b>{c.name}</b>{c.where ? <em>{c.where}</em> : null}
                  <small>{[c.tee ? `${c.tee} tees` : null, LAYOUT_NAME[c.layout || ""] || null, c.rating != null && c.slope != null ? `${c.rating}/${c.slope}` : null].filter(Boolean).join(" · ")}{c.evidence.length ? ` — ${c.evidence.slice(0, 3).join(", ")}` : ""}</small></span>
                <span className="imp-ident-conf">{Math.round(c.confidence * 100)}%</span><ChevronRight size={16} aria-hidden="true" />
              </button>
            ))}
            {!identBusy && ident!.status === "none" && ident!.signature && courseFromSignature(ident!.signature, nums.length) && contrib.state !== "done" && (
              <button className="imp-ident-add" disabled={contrib.state === "busy"} onClick={contribute}>Add “{ident!.signature.name}” to GS2 from this card</button>
            )}
            {contrib.msg && <span className={contrib.state === "error" ? "imp-ident-msg err" : "imp-ident-msg"}>{contrib.msg}</span>}
            {!identBusy && <span className="imp-ident-note">{ident!.status === "none" || ident!.status === "error" ? "Search for the course below, or save the round without one." : "Nothing is attached until you confirm it."}</span>}
          </div>
        )}
        {attach && !card.pick && <div className="imp-warn"><MapPin size={15} aria-hidden="true" /> Attach the course you played. Your scores stay with their hole numbers.</div>}
        <CourseField name={card.course} sub={card.courseId ? [std ? { "18": "18 holes", front: "Front 9", back: "Back 9" }[std] : `${nums.length} holes`, card.teeName].filter(Boolean).join(" · ") : undefined} onOpen={() => setPicker({ pre: null })} />
        {plan && (
          <div className="imp-confirm sim-warn" role="status">
            <span><AlertTriangle size={15} aria-hidden="true" /> {plan.drops.length ? <>Playing {plan.pick.name}{LAYOUT_NAME[plan.pick.layout] ? ` (${LAYOUT_NAME[plan.pick.layout]})` : ""} leaves out your scores for {plan.drops.length === 1 ? "hole" : "holes"} {plan.drops.join(", ")}.</> : plan.move ? <>Put your scores on holes {plan.nums[0]}–{plan.nums[plan.nums.length - 1]} of {plan.pick.name}? Check the order against your card.</> : <>Were these scores made at <b>{plan.pick.name}</b>?</>}</span>
            <div className="seg" role="group" aria-label="Change the course"><button className="seg-btn on" onClick={() => commitCourse(plan.pick)}>{plan.changed && !plan.drops.length ? "Use this course" : "Change anyway"}</button><button className="seg-btn" onClick={() => setAsked(null)}>Keep my scores</button></div>
          </div>
        )}
        <label className="imp-field">Date<input type="date" data-testid="sim-date" value={dateISO} max={today} onChange={(e) => { setTouched(true); setDateISO(e.target.value); }} /></label>
        {!attach && <>
          <div className="seg" role="group" aria-label="What to enter">
            {([["holes", "Hole by hole"], ["total", "Total only"]] as const).map(([k, l]) => <button key={k} className={`seg-btn ${card.mode === k ? "on" : ""}`} aria-pressed={card.mode === k} data-testid={`sim-mode-${k}`} onClick={() => setCard(setMode(card, k))}>{l}</button>)}
          </div>
          <SideSeg side={std} onPick={(s) => { setAt(null); setCard(setSide(card, s)); }} />
        </>}
        {total ? mine && (
          <div className="sim-totals">
            <label className="field"><span>Your score</span><input inputMode="numeric" data-testid="sim-gross" value={mine.gross} maxLength={3} placeholder="–" onChange={(e) => { const v = e.target.value.replace(/\D/g, ""); changeRow(card.me!, (r) => ({ ...r, gross: v })); }} /></label>
            <label className="field"><span>Par <span className="opt">optional</span></span><input inputMode="numeric" data-testid="sim-par-total" value={mine.parTotal} maxLength={2} placeholder="–" onChange={(e) => { const v = e.target.value.replace(/\D/g, ""); changeRow(card.me!, (r) => ({ ...r, parTotal: v })); }} /></label>
          </div>
        ) : (<>
          {flagged > 0 && <div className="imp-warn sim-warn" role="status" data-testid="sim-check"><AlertTriangle size={15} aria-hidden="true" /><span>{flagged === 1 ? "A score" : "Some scores"} couldn't be read. Check the highlighted {flagged === 1 ? "hole" : "holes"} against your card.</span><button className="ghostbtn sm" data-testid="sim-looks-right" onClick={() => change((c) => ({ ...c, rows: c.rows.map((r, i) => (shown.includes(i) ? { ...r, unsure: {} } : r)) }))}>Looks right</button></div>}
          {notes.length > 0 && <div className="imp-warn sim-warn" role="status" data-testid="sim-sum"><AlertTriangle size={15} aria-hidden="true" /><span>{notes.map((x) => `${PART[x.part]} on the card is ${x.printed}, these add up to ${x.now}.`).join(" ")}</span></div>}
          <CardEntry holes={shownHoles(card, sim)} rows={shown.map((i) => card.rows[i])} me={card.me == null ? null : shown.indexOf(card.me)} greens={sim} at={at} setAt={setAt} stats={stats} setStats={setStats}
            caption={card.course ? <><b>{card.course}</b>{card.teeName ? ` · ${card.teeName} tees` : ""}{/^\d{4}-\d{2}-\d{2}$/.test(dateISO) ? ` · ${new Date(noonOf(dateISO)).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}` : ""}</> : undefined}
            onScore={(r, n, v) => changeRow(shown[r], (x) => withScore(x, n, v))} onStat={(r, n, fn) => changeRow(shown[r], (x) => withStat(x, n, fn))} onPar={(n, v) => change((c) => withPar(c, shownHoles(c, sim), n, v))}
            saveNote={{ tone: "info", text: "Kept on this page until you tap Save." }} />
          {card.parUnsure && <p className="hint left" data-testid="sim-par-check">The par row was hard to read. Check it too.</p>}
        </>)}
        {sim && <SimSettings v={card} change={(p) => change((c) => ({ ...c, ...p }))} startOpen={!!editing && !!(card.platform || card.putting || card.gimmies || card.mulligans)} />}
        {why && <p className="imp-course-hint">{why}</p>}
        {dup && (
          <div className="imp-dup sim-warn sim-dup" role="status" data-testid="sim-dup"><AlertTriangle size={15} aria-hidden="true" /><span>{dup.holes ? "You already saved this round hole by hole." : dup.update ? "This round looks like one you already saved." : "You already have a round from this course and date. This one is saved next to it."}</span>
            {decide && <div className="seg" role="group" aria-label="Already saved">{dup.holes ? <button className="seg-btn" onClick={() => { location.hash = `#/history/${dup.round.code}`; }}>Open it</button> : <button className={`seg-btn ${dupChoice === "update" ? "on" : ""}`} aria-pressed={dupChoice === "update"} onClick={() => setDupChoice("update")}>Update it</button>}<button className={`seg-btn ${dupChoice === "separate" ? "on" : ""}`} aria-pressed={dupChoice === "separate"} onClick={() => setDupChoice("separate")}>Keep both</button></div>}
          </div>
        )}
        {problem && touched && <div className="imp-gate" role="status" data-testid="sim-problem">{problem}</div>}
        {errLine}
        <button className="imp-save" data-testid="sim-save" disabled={!record || !!plan || (decide && !dupChoice)} onClick={save}>{editing ? "Save changes" : "Save to my history"}</button>
        {!editing && <button className="imp-cancel" onClick={startOver}>Start over</button>}
        {picker && <CoursePicker open onClose={() => setPicker(null)} onPick={applyCourse} defaultHoles={nums.length === 9 ? 9 : 18} part={partOf(card.side)} initialQuery={card.course} preselect={picker.pre} />}
      </div>
    );
  };

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head">
        <button className="backbtn" aria-label="Back" onClick={leave}><ChevronLeft size={20} /></button>
        <h2>{editing && !attach ? "Edit round" : "Add a past round"}</h2><span />
      </header>
      <div className="panel sim" data-testid="sim-screen">
        {reading ? <div className="imp-scanning" role="status"><span className="spin sm" /> Reading your scorecard…</div> : card ? form(card) : !open && (
          <div className="imp-choose">
            {switchRow}
            <SideSeg side={side} onPick={setSideFirst} />
            <button className="imp-opt" data-testid="sim-manual" onClick={manual}><PenLine size={20} aria-hidden="true" /><div><b>Enter it by hand</b><span>Hole by hole, or just the total</span></div></button>
            <button className="imp-opt" data-testid="sim-camera" onClick={() => camRef.current?.click()}><Camera size={20} aria-hidden="true" /><div><b>Scan your finished card</b><span>Take a photo of the card or the screen</span></div></button>
            <button className="imp-opt" data-testid="sim-upload" onClick={() => fileRef.current?.click()}><ImageUp size={20} aria-hidden="true" /><div><b>Upload a picture</b><span>A screenshot or a saved photo</span></div></button>
            <input ref={camRef} type="file" accept="image/*" capture="environment" hidden data-testid="sim-camera-in" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; read(f); }} />
            <input ref={fileRef} type="file" accept="image/*" hidden data-testid="sim-upload-in" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; read(f); }} />
            {errLine}
            <p className="imp-note" data-testid="photo-trial">{PHOTO_TRIAL}</p>
          </div>
        )}
      </div>
    </div></div>
  );
}
