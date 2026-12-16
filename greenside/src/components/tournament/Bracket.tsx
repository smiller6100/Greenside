// WS-T5 (T4) — the match play knockout: bracket view for golfers and organizers, the seeding panel and the
// committee's result sheet (concession, extra holes, committee ruling). Every match state comes from the server,
// which decides each hole from the golfers' tournament cards through the shared cup.ts / matchStatus.ts engines.
// Mobile shows one bracket round at a time (round picker); wide screens show every round side by side.
import { useState } from "react";
import { Check, Trophy, Swords, Gavel, ChevronUp, ChevronDown, Shuffle, AlertTriangle } from "lucide-react";
import type { TourView, BracketCellView } from "../../lib/tournamentApi";
import { errText } from "../../lib/tournamentApi";
import { isPreStart, isOfficial } from "../../lib/tournament";
import { SEED_LABEL, type SeedMode } from "../../lib/tourMatch";
import { Seg, TnSheet } from "./TourPrimitives";

type Act = (b: Record<string, unknown>, k?: string) => Promise<string | null>;

export default function Bracket({ v, myPid, act }: { v: TourView; myPid: string | null; act?: Act }) {
  const m = v.match; const b = m?.bracket;
  const curRound = Math.min(v.cur, b?.rounds || 1);
  const [round, setRound] = useState<number>(curRound);
  const [open, setOpen] = useState<BracketCellView | null>(null);
  if (!m || !b) return <p className="tn-empty">The bracket appears once the committee seeds the field{v.counts.entered ? ` (${v.counts.entered} entered)` : ""}.</p>;
  const nm = (p: string | null) => (p ? m.names[p] || "" : "");
  const seedOf = (p: string | null) => (p ? m.seeds.indexOf(p) + 1 : 0);
  const live = !isPreStart(v.status) && !isOfficial(v.status) && v.status !== "cancelled";
  const curStatus = v.rounds?.[v.cur - 1]?.status;
  const canDecide = (c: BracketCellView) => !!act && !!v.canManage && live && c.round === v.cur && (curStatus === "live" || curStatus === "suspended") && !c.bye && !!c.a && !!c.b && !(c.winner && !c.decision); // a match won on the cards is final
  const Match = ({ c }: { c: BracketCellView }) => {
    const side = (p: string | null, k: "a" | "b") => (
      <div className={"t5-bm-side" + (c.winner && c.winner === p ? " won" : "") + (c.winner && p && c.winner !== p ? " lost" : "") + (p && p === myPid ? " mine" : "") + (!c.winner && c.leader && c.leader === p ? " lead" : "")}>
        <span className="t5-seed">{p ? seedOf(p) : ""}</span>
        <span className="t5-bm-name">{p ? nm(p) : c.bye && k === "b" ? "Bye" : "To be decided"}{p && p === myPid ? <i className="tn-you">You</i> : null}</span>
        {c.winner && c.winner === p ? <Check size={14} aria-label="Through" /> : null}
      </div>
    );
    const foot = c.needs ? "x" : c.label || (c.a && c.b ? (c.round <= v.cur && !isPreStart(v.status) ? "Not started" : "") : "");
    return (
      <div className={"t5-bm" + (c.bye ? " bye" : "") + (c.needs ? " needs" : "")} aria-label={`${b.names[c.round - 1]} match ${c.slot}`}>
        {side(c.a, "a")}{side(c.b, "b")}
        {(foot || canDecide(c)) && <div className="t5-bm-foot">
          <span className={"t5-bm-label" + (c.needs ? " warn" : "")}>{c.needs ? <><AlertTriangle size={12} /> Halved — extra holes</> : foot}</span>
          {canDecide(c) && <button className="tn-link" onClick={() => setOpen(c)}><Gavel size={13} /> {c.decision ? "Change" : c.needs ? "Record extra holes" : "Record result"}</button>}
        </div>}
      </div>
    );
  };
  return (
    <section className="tn-board t5-bracket" aria-label="Bracket">
      <div className={"tn-board-state " + (isOfficial(v.status) ? "official" : "prov")}>
        {b.champion ? <><Trophy size={16} /><span><b>Champion: {nm(b.champion)}</b>{isOfficial(v.status) ? " · official" : " · awaiting the committee"}</span></>
          : <><Swords size={16} /><span><b>Match play knockout</b> · {m.rule.method === "gross" ? "gross" : `net, ${m.rule.allowance}% of the handicap difference`}. Holes are won on each golfer's own card.</span></>}
      </div>
      <div className="t5-round-pick"><Seg small label="Bracket round" value={String(round)} onChange={(r) => setRound(Number(r))} options={b.names.map((n, i) => ({ id: String(i + 1), label: n.replace("Quarter-finals", "Quarters").replace("Semi-finals", "Semis") }))} /></div>
      <div className="t5-bracket-cols" style={{ ["--t5-rounds" as any]: b.rounds }}>
        {b.matches.map((rs, i) => (
          <div key={i} className={"t5-bcol" + (i + 1 === round ? " on" : "")}>
            <h4>{b.names[i]}{i + 1 === v.cur && live ? <span className="t5-now">Now</span> : null}</h4>
            <div className="t5-bcol-list">{rs.map((c) => <Match key={c.id} c={c} />)}</div>
          </div>
        ))}
      </div>
      {open && act && <DecideSheet v={v} c={open} nm={nm} act={act} onClose={() => setOpen(null)} />}
    </section>
  );
}

// The golfer's own match, for the My entry card.
export function MyMatch({ v }: { v: TourView }) {
  const me = v.match?.me; if (!me) return null;
  const myPid = v.me?.pid || null;
  if (me.progress === "Champion" || me.progress === "Runner-up" || me.progress.startsWith("Out")) return <p className={"t5-mymatch " + (me.progress === "Champion" ? "won" : "out")}><Trophy size={15} /> <b>{me.progress}</b></p>;
  if (me.bye) return <p className="t5-mymatch"><Swords size={15} /> <span><b>{me.round}: bye</b> — you go straight through to the next round.</span></p>;
  if (me.won != null) {
    const nextRound = v.match?.bracket?.names[(v.match.bracket.names.indexOf(me.round || "") + 1)] || "";
    return <p className={"t5-mymatch " + (me.won ? "up" : "")}><Swords size={15} /> <span><b>{me.round}</b> v {me.opponent} · <b>{me.won ? "Won" : "Lost"} {me.label === "Conceded" ? "by concession" : me.label === "Committee decision" ? "(committee decision)" : me.label.replace(/^Won /, "")}</b>{me.won && nextRound ? ` — through to the ${nextRound}` : ""}</span></p>;
  }
  const tone = me.leader ? (me.leader === myPid ? "up" : "down") : "";
  return <p className={"t5-mymatch " + tone}><Swords size={15} /> <span><b>{me.round}</b> v {me.opponent || "to be decided"}{me.label ? <> · <b>{me.leader && me.leader !== myPid ? me.label.replace(/UP/, "DOWN") : me.label}</b></> : null}</span></p>;
}

function DecideSheet({ v, c, nm, act, onClose }: { v: TourView; c: BracketCellView; nm: (p: string | null) => string; act: Act; onClose: () => void }) {
  const [how, setHow] = useState<"concession" | "extra-holes" | "committee">(c.needs ? "extra-holes" : "concession");
  const [who, setWho] = useState<string>(c.a!);
  const [holes, setHoles] = useState<number>(((v.frozen?.course || v.cfg.course)?.holeNums.length || 18) + 1);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [clearing, setClearing] = useState(false);
  const total = (v.frozen?.course || v.cfg.course)?.holeNums.length || 18;
  const go = async (body: Record<string, unknown>) => { setBusy(true); setErr(""); const e = await act(body, "decide"); setBusy(false); if (e) setErr(e === errText("bad-holes") ? `The match ends on the ${total + 1}th hole or later.` : e); else onClose(); };
  const submit = () => {
    if (clearing) { if (!reason.trim()) { setErr("Add a short reason — it is recorded in the event history."); return; } return go({ action: "clearDecision", matchId: c.id, reason: reason.trim() }); }
    if (how === "concession") return go({ action: "decideMatch", matchId: c.id, how, pid: who });
    if (how === "extra-holes") return go({ action: "decideMatch", matchId: c.id, how, winner: who, holes });
    if (!reason.trim()) { setErr("Add a short reason — it is recorded in the event history."); return; }
    return go({ action: "decideMatch", matchId: c.id, how, winner: who, reason: reason.trim() });
  };
  const opts = [...(c.needs ? [{ id: "extra-holes" as const, label: "Extra holes" }] : []), { id: "concession" as const, label: "Concession" }, { id: "committee" as const, label: "Ruling" }];
  return (
    <TnSheet title={`${nm(c.a)} v ${nm(c.b)}`} onClose={onClose}>
      <p className="tn-sheet-intro">{c.needs ? "Halved over the card. Record the sudden-death result, or a concession." : c.label ? `On the card: ${c.label}.` : "Not decided on the card yet."} Recorded in the event history.</p>
      {!clearing && <><Seg label="Result" value={how} onChange={(h) => { setHow(h); setErr(""); }} options={opts} />
      <div className="tn-field"><span>{how === "concession" ? "Who conceded" : "Winner"}</span>
        <Seg label={how === "concession" ? "Who conceded" : "Winner"} value={who} onChange={setWho} options={[{ id: c.a!, label: nm(c.a) }, { id: c.b!, label: nm(c.b) }]} />
      </div>
      {how === "extra-holes" && <label className="tn-field"><span>Won on hole</span><input type="number" inputMode="numeric" min={total + 1} max={total + 18} value={holes} onChange={(e) => setHoles(Number(e.target.value))} /><small className="tn-help">The {total + 1}th is the first extra hole.</small></label>}
      </>}
      {(how === "committee" || clearing) && <label className="tn-field"><span>Reason</span><textarea rows={2} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Opponent could not play by the deadline" /></label>}
      {err && <p className="tn-err" role="alert">{err}</p>}
      <div className="tn-sheet-acts">
        {c.decision && !clearing && <button className="tn-btn ghost" disabled={busy} onClick={() => { setClearing(true); setErr(""); }}>Clear result</button>}
        <button className="tn-btn ghost" onClick={clearing ? () => setClearing(false) : onClose}>Back</button>
        <button className="tn-btn primary" disabled={busy} onClick={submit}>{busy ? "Saving…" : clearing ? "Clear the result" : how === "concession" ? `${nm(c.a === who ? c.b : c.a)} wins` : `${nm(who)} wins`}</button>
      </div>
    </TnSheet>
  );
}

// Organizer: seed the bracket before the start (mode, manual order), re-seed when the field changed.
export function BracketSetup({ v, act, busy }: { v: TourView; act: Act; busy: string | null }) {
  const m = v.match!;
  const [mode, setMode] = useState<SeedMode>((m.mode as SeedMode) || m.rule.seeding);
  const field = v.field.filter((f) => f.status === "active");
  const [order, setOrder] = useState<string[]>(() => (m.seeds.length ? m.seeds : field.map((f) => f.pid)));
  const name = (p: string) => v.field.find((f) => f.pid === p)?.name || m.names[p] || "";
  const ordered = [...order.filter((p) => field.some((f) => f.pid === p)), ...field.map((f) => f.pid).filter((p) => !order.includes(p))];
  const mv = (i: number, d: -1 | 1) => { const a = [...ordered]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; setOrder(a); setMode("manual"); };
  const size = 2 ** Math.ceil(Math.log2(Math.max(2, field.length)));
  return (
    <section className="tn-card t5-seed-card" aria-label="Bracket seeding">
      <div className="tn-card-head"><h3>Bracket <small>{field.length} golfers · {size}-draw{size > field.length ? ` · ${size - field.length} bye${size - field.length > 1 ? "s" : ""}` : ""}</small></h3></div>
      {m.stale && <p className="tn-banner warn" role="status"><AlertTriangle size={16} /><span>The field changed since the bracket was seeded. Seed it again before starting.</span></p>}
      <div className="tn-draw-row">
        <select aria-label="Seeding" value={mode} onChange={(e) => setMode(e.target.value as SeedMode)}>{(Object.keys(SEED_LABEL) as SeedMode[]).map((x) => <option key={x} value={x}>{SEED_LABEL[x]}</option>)}</select>
        <button className="tn-btn primary sm" disabled={!!busy || field.length < 2} onClick={() => act({ action: "seedBracket", mode, ...(mode === "manual" ? { seeds: ordered } : {}) }, "seedBracket")}><Shuffle size={15} /> {busy === "seedBracket" ? "Seeding…" : m.seeded ? "Seed again" : "Seed bracket"}</button>
      </div>
      {mode === "manual" && (
        <ol className="t5-seedlist" aria-label="Seed order">
          {ordered.map((p, i) => <li key={p}><span className="t5-seed">{i + 1}</span><span>{name(p)}</span>
            <button className="tn-icon" aria-label={`Move ${name(p)} up`} disabled={i === 0} onClick={() => mv(i, -1)}><ChevronUp size={15} /></button>
            <button className="tn-icon" aria-label={`Move ${name(p)} down`} disabled={i === ordered.length - 1} onClick={() => mv(i, 1)}><ChevronDown size={15} /></button></li>)}
        </ol>
      )}
      <p className="tn-muted small">Top seeds meet as late as possible; byes go to the top seeds. Seeding sets the rounds ({Math.ceil(Math.log2(Math.max(2, field.length)))} for this field) and the first-round tee times.</p>
    </section>
  );
}
