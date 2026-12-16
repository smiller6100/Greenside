// Commissioner lifecycle panels, rendered inside the Setup checklist:
//   SetupProgress — "3 of 5 ready" header with a segmented bar (what's done, what's next)
//   StartMonitor  — start (announce) each session, see it live: matches in play / final per session
//   FinalizeCup   — holders (retain on a tie), finalize / reopen, audited result corrections + the trail
// All writes go through the Cup socket `send`; the Durable Object enforces commissioner-only.
import { useMemo, useState } from "react";
import { Play, Lock, Unlock, History, Check, PencilLine, ChevronRight } from "lucide-react";
import { LiveStatus } from "../competition";
import { sessionSummaries, cupStanding, setupSteps, rosterIndex, namesOf, courseForSession, isTeamBall, matchResultFor } from "../../lib/cupState";
import { matchStatus, formatPoints as fp } from "../../lib/matchStatus";

export function SetupProgress({ state }: { state: any }) {
  const steps = setupSteps(state);
  const ready = steps.filter((s) => s.done).length;
  return (
    <div className="cupl-prog" aria-label={`${ready} of ${steps.length} steps ready`}>
      <div className="cupl-prog-h"><b>{state.finalizedAt ? "Cup final" : ready === steps.length ? "All set" : `${ready} of ${steps.length} ready`}</b><span>{state.finalizedAt ? "Results are locked" : steps.find((s) => !s.done)?.label ? `Next: ${steps.find((s) => !s.done)!.label}` : "Enjoy the Cup"}</span></div>
      <div className="cupl-prog-bar">{steps.map((s) => <i key={s.key} className={s.done ? "on" : ""} title={s.label} />)}</div>
    </div>
  );
}

export function StartMonitor({ state, send, onOpenMatch }: { state: any; send: (o: any) => boolean; onOpenMatch?: (id: string) => void }) {
  const sums = sessionSummaries(state);
  const byId = rosterIndex(state);
  if (!sums.length) return <p className="hint">Add sessions and pairings first.</p>;
  return (
    <div className="cupl-sessions">
      {sums.map((s) => {
        const raw = (state.sessions || []).find((x: any) => x.id === s.id);
        const started = !!raw?.startedAt || s.phase === "live" || s.phase === "complete";
        return (
          <div key={s.id} className="cupl-srow">
            <div className="cupl-stx"><b>{s.name}</b><span>{s.formatLabel} · {s.courseName} · {s.matches} match{s.matches === 1 ? "" : "es"}</span></div>
            {s.phase === "complete" ? <LiveStatus phase="final" label={`Final ${fp(s.banked.A)}–${fp(s.banked.B)}`} />
              : started ? <LiveStatus phase="live" label={`${s.live} live · ${s.final}/${s.matches} final`} />
              : <button className="cupl-start" disabled={!s.matches} onClick={() => send({ type: "sessionStart", id: s.id })}><Play size={14} aria-hidden="true" /> Start session</button>}
            {/* WS-B: monitor every match of a started session; one tap opens it (resume / check / correct). */}
            {started && onOpenMatch && (
              <ul className="cupl-mlist">
                {(state.matches || []).filter((m: any) => m.sessionId === s.id).map((m: any) => {
                  const ms = matchStatus(matchResultFor(state, m, byId));
                  const lead = ms.leader ? state.teams[ms.leader].name : "";
                  return (
                    <li key={m.id}><button className="cupl-mrow" onClick={() => onOpenMatch(m.id)}>
                      <span className="cupl-mn">{namesOf(m.sideA, byId).join(" & ")} <i>v</i> {namesOf(m.sideB, byId).join(" & ")}</span>
                      <span className={`cupl-ms is-${ms.phase}`}>{ms.phase === "upcoming" ? "Not started" : `${ms.score}${lead && ms.phase !== "final" ? ` ${lead}` : ""}${ms.phase === "final" ? (lead ? ` · ${lead}` : "") : ms.detail ? ` · ${ms.detail}` : ""}`}</span>
                      <ChevronRight size={15} aria-hidden="true" />
                    </button></li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
      <p className="hint" style={{ margin: "6px 2px 0" }}>Starting a session announces its pairings as live on everyone's board. Golfers can tee off and score any time — scoring never waits on this. Tap a match to open it.</p>
    </div>
  );
}

export function HolderPicker({ state, send }: { state: any; send: (o: any) => boolean }) {
  const st = cupStanding(state);
  return (
    <>
      <div className="cup-modeseg">
        <button className={!state.holder ? "on" : ""} onClick={() => send({ type: "meta", holder: null })}>None</button>
        <button className={state.holder === "A" ? "on" : ""} onClick={() => send({ type: "meta", holder: "A" })}>{state.teams.A.name}</button>
        <button className={state.holder === "B" ? "on" : ""} onClick={() => send({ type: "meta", holder: "B" })}>{state.teams.B.name}</button>
      </div>
      <p className="hint" style={{ margin: "6px 2px 12px" }}>The defending team keeps the Cup on a tie ({fp(st.toRetain)} of {fp(st.totalPoints)}); anyone else needs {fp(st.toWin)}.</p>
    </>
  );
}

export function FinalizeCup({ state, send, lastAck }: { state: any; send: (o: any) => boolean; lastAck?: any }) {
  const st = cupStanding(state);
  const byId = rosterIndex(state);
  const [confirm, setConfirm] = useState(false);
  const [reason, setReason] = useState("");
  const final = !!state.finalizedAt;
  return (
    <div className="cupl-final">
      {final ? (
        <div className="cupl-state is-final"><Lock size={15} aria-hidden="true" /><div><b>Final · {fp(st.banked.A)}–{fp(st.banked.B)}</b><span>Players can no longer change scores. Corrections below are recorded for everyone to see.</span></div>
          <button className="linkbtn" onClick={() => send({ type: "cupFinalize", reopen: true, reason: "Reopened by commissioner" })}><Unlock size={13} aria-hidden="true" /> Reopen</button></div>
      ) : confirm ? (
        <div className="cupl-state">
          <div><b>{st.complete ? "Lock the results?" : `${(state.matches || []).length - (state.matches || []).filter((m: any) => matchResultFor(state, m, byId).final).length} match(es) aren't final`}</b>
            <span>{st.complete ? "Everyone's board shows the final result; scores lock." : "Say why you're finalizing early (e.g. weather) — it's recorded."}</span></div>
          {!st.complete && <input className="dash-pw" style={{ margin: "8px 0 0" }} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" maxLength={140} />}
          <div className="pf-coderow" style={{ marginTop: 8 }}>
            <button className="primary" style={{ flex: 1 }} disabled={!st.complete && !reason.trim()} onClick={() => { send({ type: "cupFinalize", reason: reason.trim() }); setConfirm(false); }}><Check size={15} aria-hidden="true" /> Finalize the Cup</button>
            <button className="linkbtn" onClick={() => setConfirm(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="primary cupl-finalbtn" disabled={!(state.matches || []).length} onClick={() => setConfirm(true)}><Lock size={15} aria-hidden="true" /> Finalize the Cup</button>
      )}

      <Corrections state={state} send={send} lastAck={lastAck} />
      <AuditTrail state={state} />
    </div>
  );
}

function Corrections({ state, send, lastAck }: { state: any; send: (o: any) => boolean; lastAck?: any }) {
  const byId = useMemo(() => rosterIndex(state), [state]);
  const played = (state.matches || []).filter((m: any) => Object.values(m.scores || {}).some((a: any) => Array.isArray(a) && a.some((v) => v != null)));
  const [open, setOpen] = useState(false);
  const [mid, setMid] = useState("");
  const [slot, setSlot] = useState("");
  const [hole, setHole] = useState(0);
  const [val, setVal] = useState("");
  const [why, setWhy] = useState("");
  const [sent, setSent] = useState<string>("");
  if (!played.length) return null;
  const mt = played.find((m: any) => m.id === mid) || null;
  const holes = mt ? courseForSession(state, mt.sessionId).holes : [];
  const slots: { id: string; label: string }[] = mt ? (isTeamBall(mt.format) ? [{ id: "A", label: `${state.teams.A.name} ball` }, { id: "B", label: `${state.teams.B.name} ball` }] : [...mt.sideA, ...mt.sideB].map((id: string) => ({ id, label: byId[id]?.name || "—" }))) : [];
  const cur = mt && slot ? mt.scores?.[slot]?.[hole] ?? null : null;
  const reqOk = lastAck && sent && lastAck.reqId === sent;
  return (
    <div className="cupl-corr">
      {!open ? <button className="linkbtn" onClick={() => setOpen(true)}><PencilLine size={13} aria-hidden="true" /> Correct a result</button> : (
        <>
          <div className="cup-sub" style={{ marginTop: 12 }}><PencilLine size={14} /> Correct a result</div>
          <select className="cup-sel" value={mid} onChange={(e) => { setMid(e.target.value); setSlot(""); }}>
            <option value="">Choose a match…</option>
            {played.map((m: any) => <option key={m.id} value={m.id}>{namesOf(m.sideA, byId).join(" & ")} v {namesOf(m.sideB, byId).join(" & ")} — {matchStatus(matchResultFor(state, m, byId)).score}</option>)}
          </select>
          {mt && (
            <div className="cupl-corr-row">
              <select className="cup-sel" value={slot} onChange={(e) => setSlot(e.target.value)}><option value="">Who…</option>{slots.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
              <select className="cup-sel" value={hole} onChange={(e) => setHole(Number(e.target.value))}>{holes.map((h: any, i: number) => <option key={i} value={i}>Hole {h.num}</option>)}</select>
              <input className="dash-pw cupl-num" inputMode="numeric" value={val} onChange={(e) => setVal(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))} placeholder={cur != null ? String(cur) : "–"} aria-label="Corrected score" />
            </div>
          )}
          {mt && <input className="dash-pw" style={{ margin: "8px 0 0" }} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Reason (shown in the audit trail)" maxLength={140} />}
          <div className="pf-coderow" style={{ marginTop: 8 }}>
            <button className="primary" style={{ flex: 1 }} disabled={!mt || !slot || !val || !why.trim()} onClick={() => {
              const reqId = "corr-" + Date.now().toString(36);
              if (send({ type: "score", matchId: mt.id, slot, hole, value: Number(val), reason: why.trim(), reqId })) { setSent(reqId); setVal(""); setWhy(""); }
            }}>Save correction</button>
            <button className="linkbtn" onClick={() => setOpen(false)}>Close</button>
          </div>
          {reqOk && <p className="hint" role="status" style={{ margin: "6px 2px 0" }}>{lastAck.ok ? "Saved and recorded in the audit trail." : "That correction wasn't accepted."}</p>}
        </>
      )}
    </div>
  );
}

function AuditTrail({ state }: { state: any }) {
  const byId = rosterIndex(state);
  const items = [...(state.audit || [])].reverse().slice(0, 12);
  if (!items.length) return null;
  const who = (e: any) => (e.slot === "A" || e.slot === "B" ? `${state.teams[e.slot].name} ball` : byId[e.slot]?.name || "");
  return (
    <div className="cupl-audit">
      <div className="cup-sub" style={{ marginTop: 14 }}><History size={14} /> Audit trail</div>
      <ul>
        {items.map((e: any, i: number) => (
          <li key={i}>
            <span className="cupl-at">{new Date(e.ts).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
            <span className="cupl-aw">{e.slot === "finalize" ? "Cup finalized" : e.slot === "reopen" ? "Cup reopened" : `${who(e)} · hole ${e.hole + 1}${e.key ? (e.key === "putts" ? " putts" : " fairway") : ""}: ${e.from ?? "–"} → ${e.to ?? "–"}`}{e.reason ? ` — ${e.reason}` : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
