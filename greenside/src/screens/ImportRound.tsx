import { useState, useRef, useEffect } from "react";
import { ChevronLeft, Camera, PenLine, AlertTriangle, Check } from "lucide-react";
import { normalizeScan, recomputeTotal, readyToImport, findDuplicate, buildImportedRound, manualRoundTemplate, type ReviewModel } from "../lib/scorecardImport";
import { getAccount, pushRound } from "../lib/account";

// B5 — completed-scorecard import. Two ways in: scan a photo of a finished card (handwriting read by the
// existing Workers AI vision model, reused — no new service), or enter a past round by hand. Both land in the
// SAME editable review grid: uncertain cells are highlighted, totals are recomputed independently, duplicates
// are flagged, and nothing is saved until the golfer confirms. Never fabricates a score.

function loadRounds(): any[] { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } }

export default function ImportRound() {
  const [stage, setStage] = useState<"choose" | "scanning" | "review">("choose");
  const [review, setReview] = useState<ReviewModel | null>(null);
  const [holes, setHoles] = useState<9 | 18>(18);
  const [whenISO, setWhenISO] = useState(() => new Date().toISOString().slice(0, 10));
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);
  const [saveErr, setSaveErr] = useState("");
  const [meIdx, setMeIdx] = useState<number | null>(null);   // §1B — which row is the viewer (explicit)
  const [dupChoice, setDupChoice] = useState<"" | "update" | "separate">(""); // §1C — what to do about a duplicate
  const fileRef = useRef<HTMLInputElement>(null);
  const back = () => { location.hash = "#/history"; };
  const toReview = (rv: ReviewModel) => { setReview(rv); setMeIdx(rv.players.length === 1 ? 0 : null); setDupChoice(""); setStage("review"); };

  const onFile = async (f: File) => {
    setErr(""); setStage("scanning");
    try {
      const r = await fetch(`/api/scorecard/scan?holes=${holes}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: await f.arrayBuffer() });
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error((d as any).error === "unreadable" ? "Couldn't read that card — try a clearer, straight-on photo, or enter it by hand." : "Scan failed — try again or enter it by hand."); }
      const raw = await r.json() as any;
      toReview(normalizeScan(raw, { holes }));
    } catch (e: any) { setErr(String(e?.message || e)); setStage("choose"); }
  };
  const startManual = () => toReview(manualRoundTemplate(holes, ["You"]));

  const setCell = (pi: number, hole: number, raw: string) => {
    setReview((rv) => { if (!rv) return rv; const v = raw.trim() === "" ? null : Math.max(1, Math.min(20, parseInt(raw) || 0)) || null;
      const players = rv.players.map((p, i) => i === pi ? { ...p, cells: p.cells.map((c) => c.hole === hole ? { hole, value: v, uncertain: false } : c) } : p);
      return { ...rv, players, anyUncertain: players.some((p) => p.cells.some((c) => c.uncertain)) }; });
  };
  const setName = (pi: number, name: string) => setReview((rv) => rv ? { ...rv, players: rv.players.map((p, i) => i === pi ? { ...p, name } : p) } : rv);

  const meName = review && meIdx != null ? review.players[meIdx]?.name || "" : "";
  const meCells = review && meIdx != null ? review.players[meIdx]?.cells || [] : [];
  const dupCode = review && meIdx != null ? findDuplicate({ course: review.course, whenTs: new Date(whenISO).getTime(), meName, scores: meCells.map((c) => c.value) }, loadRounds()) : null;
  // §2B — only an existing IMPORTED round owned by this golfer may be UPDATED. A live/casual/managed round
  // that happens to match must never be overwritten by an imported snapshot — those can only be saved separate.
  const acctId = getAccount()?.id;
  const dupRound = dupCode ? loadRounds().find((r: any) => r.code === dupCode) : null;
  const dupUpdatable = !!(dupRound && dupRound.source === "import" && (dupRound.acct || undefined) === (acctId || undefined));
  // Reset the duplicate decision whenever the candidate (course/date/row) changes, so a stale choice can't
  // ride along to a different round.
  useEffect(() => { setDupChoice(""); }, [dupCode, meIdx, whenISO, review?.course]);
  const base = review ? readyToImport(review) : { ready: false, reason: "" };
  const meHasScore = meCells.some((c) => c.value != null);
  const gate = !base.ready ? base
    : meIdx == null ? { ready: false, reason: "Tap “This is me” on your own row." }
    : !meHasScore ? { ready: false, reason: "Your row needs at least one score." }
    : dupCode && dupUpdatable && !dupChoice ? { ready: false, reason: "Choose how to handle the possible duplicate below." }
    : { ready: true, reason: "" };

  const doImport = () => {
    if (!review || meIdx == null) return;
    setSaveErr("");
    // §2B — "update" reuses the existing id ONLY when it's an owned import; otherwise always a new id.
    const reuse = dupCode && dupUpdatable && dupChoice === "update" ? dupCode : undefined;
    const round = buildImportedRound(review, { whenTs: new Date(whenISO).getTime(), meIndex: meIdx, acct: acctId });
    if (reuse) round.code = reuse;
    // §1D — honest save: only report success if the local write actually succeeded.
    let ok = false;
    try {
      const list = loadRounds().filter((r) => r.code !== round.code);
      list.unshift(round);
      localStorage.setItem("gs:rounds", JSON.stringify(list));
      ok = true;
    } catch { ok = false; }
    if (!ok) { setSaveErr("Couldn't save on this device — storage may be full. Nothing was added."); return; }
    if (getAccount()) pushRound(round); // syncs in the background; the on-device save is what we confirm here
    setSaved(true);
    setTimeout(() => { location.hash = "#/history"; }, 900);
  };

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head">
        <button className="backbtn" onClick={back}><ChevronLeft size={20} /></button>
        <h2>Add a past round</h2><span />
      </header>
      <div className="panel">
        {stage === "choose" && (
          <div className="imp-choose">
            <div className="imp-holes">
              <span>Holes</span>
              <button className={holes === 18 ? "on" : ""} onClick={() => setHoles(18)}>18</button>
              <button className={holes === 9 ? "on" : ""} onClick={() => setHoles(9)}>9</button>
            </div>
            <button className="imp-opt" onClick={() => fileRef.current?.click()}>
              <Camera size={20} /><div><b>Scan a scorecard</b><span>Take or upload a photo of the finished card</span></div>
            </button>
            <input ref={fileRef} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
            <button className="imp-opt" onClick={startManual}>
              <PenLine size={20} /><div><b>Enter it by hand</b><span>Type the scores from a past round</span></div>
            </button>
            {err && <div className="imp-err"><AlertTriangle size={15} /> {err}</div>}
            <p className="imp-note">Scanned scores are read by the app and shown for you to check before anything is saved. Unclear digits are highlighted — nothing is guessed.</p>
          </div>
        )}

        {stage === "scanning" && <div className="imp-scanning"><span className="spin sm" /> Reading your scorecard…</div>}

        {stage === "review" && review && (
          <div className="imp-review">
            <label className="imp-field">Course<input value={review.course} onChange={(e) => setReview((rv) => rv ? { ...rv, course: e.target.value } : rv)} placeholder="Course name" /></label>
            <label className="imp-field">Date<input type="date" value={whenISO} onChange={(e) => setWhenISO(e.target.value)} /></label>
            {review.anyUncertain && <div className="imp-warn"><AlertTriangle size={15} /> Some scores couldn't be read clearly — the highlighted cells need a value (or leave blank).</div>}
            {review.players.length > 1 && meIdx == null && <div className="imp-warn"><AlertTriangle size={15} /> Tap "This is me" on your own row — only your scores go to your stats.</div>}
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
            <div className="imp-grid-wrap">
              <table className="imp-grid">
                <thead><tr><th>You?</th><th>Player</th>{Array.from({ length: review.holes }, (_, i) => <th key={i}>{i + 1}</th>)}<th>Tot</th></tr></thead>
                <tbody>
                  {review.players.map((p, pi) => {
                    const t = recomputeTotal(p.cells);
                    return (
                      <tr key={pi} className={meIdx === pi ? "imp-me" : ""}>
                        <td><button className={`imp-merow ${meIdx === pi ? "on" : ""}`} onClick={() => setMeIdx(pi)} aria-label={`${p.name} is me`} aria-pressed={meIdx === pi}>{meIdx === pi ? <Check size={14} /> : ""}</button></td>
                        <td><input className="imp-pname" value={p.name} onChange={(e) => setName(pi, e.target.value)} /></td>
                        {p.cells.map((c) => (
                          <td key={c.hole}><input className={`imp-cell ${c.uncertain ? "unc" : ""}`} inputMode="numeric" value={c.value ?? ""} onChange={(e) => setCell(pi, c.hole, e.target.value)} /></td>
                        ))}
                        <td className="imp-tot">{t.total}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!gate.ready && gate.reason && <div className="imp-gate">{gate.reason}</div>}
            {saveErr && <div className="imp-err"><AlertTriangle size={15} /> {saveErr}</div>}
            <button className="imp-save" disabled={!gate.ready || saved} onClick={doImport}>{saved ? <><Check size={16} /> Saved</> : "Save to my history"}</button>
            <button className="imp-cancel" onClick={() => { setReview(null); setStage("choose"); }}>Start over</button>
          </div>
        )}
      </div>
    </div></div>
  );
}
