// WS-T5 (T4) — the match play knockout: bracket view for golfers and organizers, the seeding panel and the
// committee's result sheet (concession, extra holes, committee ruling). Every match state comes from the server,
// which decides each hole from the golfers' tournament cards through the shared cup.ts / matchStatus.ts engines.
// Mobile shows one bracket round at a time (round picker); wide screens show every round side by side.
import { plural } from "../../lib/spectStatus";
import { useEffect, useState } from "react";
import { Check, Trophy, Swords, Gavel, ChevronUp, ChevronDown, Shuffle, AlertTriangle, Flag, Undo2, Users } from "lucide-react";
import type { TourView, BracketCellView } from "../../lib/tournamentApi";
import { errText, tourConcede } from "../../lib/tournamentApi";
import { isPreStart, isOfficial, isLive } from "../../lib/tournament";
import { PAIR_LABEL, type PairMode } from "../../lib/tourT6";
import { SEED_LABEL, type SeedMode } from "../../lib/tourMatch";
import { Seg, TnSheet } from "./TourPrimitives";

type Act = (b: Record<string, unknown>, k?: string) => Promise<string | null>;

export default function Bracket({ v, myPid: myGolfer, act }: { v: TourView; myPid: string | null; act?: Act }) {
  const m = v.match; const b = m?.bracket;
  const myPid = m?.mySide || myGolfer; // T6 — four-ball: the bracket's sides are pairs
  const curRound = Math.min(v.cur, b?.rounds || 1);
  const [round, setRound] = useState<number>(curRound);
  const [open, setOpen] = useState<BracketCellView | null>(null);
  const [fix, setFix] = useState<BracketCellView | null>(null); // WHS8 — foursomes conflict being resolved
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
    const foot = c.needs ? "x" : c.decision?.byGolfer ? "Conceded by the golfer" /* T6 */ : c.label || (c.a && c.b ? (c.round <= v.cur && !isPreStart(v.status) ? "Not started" : "") : "");
    return (
      <div className={"t5-bm" + (c.bye ? " bye" : "") + (c.needs ? " needs" : "")} aria-label={`${b.names[c.round - 1]} match ${c.slot}`}>
        {side(c.a, "a")}{side(c.b, "b")}
        {(foot || canDecide(c)) && <div className="t5-bm-foot">
          <span className={"t5-bm-label" + (c.needs ? " warn" : "")}>{c.needs ? <><AlertTriangle size={12} /> Halved — extra holes</> : foot}</span>
          {canDecide(c) && <button className="tn-link" onClick={() => setOpen(c)}><Gavel size={13} /> {c.decision ? "Change" : c.needs ? "Record extra holes" : "Record result"}</button>}
        </div>}
        {/* WHS8 — foursomes: partners' cards disagree; the hole has no team score until resolved */}
        {!!c.conflicts?.length && !c.decision && <div className="whs8-conflict" role="status">
          <span><AlertTriangle size={13} aria-hidden="true" /> Cards differ: {[...new Set(c.conflicts.map((k) => `${nm(k.side)} hole ${k.hole}`))].join(", ")}</span>
          {act && v.canManage && live && <button className="tn-link" onClick={() => setFix(c)}>Resolve</button>}
        </div>}
      </div>
    );
  };
  return (
    <section className="tn-board t5-bracket" aria-label="Bracket">
      <div className={"tn-board-state " + (isOfficial(v.status) ? "official" : "prov")}>
        {b.champion ? <><Trophy size={16} /><span><b>Champion: {nm(b.champion)}</b>{isOfficial(v.status) ? " · official" : " · awaiting the committee"}</span></>
          : <><Swords size={16} />{/* TOUR7: the explainer names the pairs formats' own rule */}{m.rule.kind === "foursomes"
            ? <span><b>Foursomes knockout</b> · {m.rule.method === "gross" ? "gross" : `net, ${m.rule.allowance}% of each pair's combined handicap`}. One ball per pair: partners alternate shots.</span>
            : m.rule.kind === "fourball"
            ? <span><b>Better-ball knockout</b> · {m.rule.method === "gross" ? "gross" : `net, ${m.rule.allowance}% handicaps, strokes off the lowest`}. Each pair's better score wins the hole.</span>
            : <span><b>Match play knockout</b> · {m.rule.method === "gross" ? "gross" : `net, ${m.rule.allowance}% of the handicap difference`}. Holes are won on each golfer's own card.</span>}</>}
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
      {fix && act && <TeamBallSheet c={fix} nm={nm} act={act} onClose={() => setFix(null)} />}
    </section>
  );
}

// The golfer's own match, for the My entry card.
export function MyMatch({ v, reload }: { v: TourView; reload?: () => Promise<void> }) {
  const me = v.match?.me; if (!me) return null;
  return <>{MyMatchLine({ v })}<MyConflicts v={v} />{reload && <ConcedeControl v={v} reload={reload} />}</>;
}
// T6 — a golfer concedes their own match (their pair's in four-ball) from the phone: an explicit confirmation, a
// short window to withdraw it, and the committee can always override. Hidden when the committee turned it off.
function ConcedeControl({ v, reload }: { v: TourView; reload: () => Promise<void> }) {
  const me = v.match?.me; const live = me?.live;
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [, tick] = useState(0);
  const mine = live?.concede && live.concede.pid === v.me?.pid ? live.concede : null;
  const open = !!mine && mine.undoUntil > Date.now();
  useEffect(() => { if (!open) return; const id = setInterval(() => tick((x) => x + 1), 15000); return () => clearInterval(id); }, [open]);
  const curStatus = v.rounds?.[v.cur - 1]?.status;
  const playing = isLive(v.status) && (curStatus === "live" || curStatus === "suspended") && live && live.round === v.cur;
  if (!me || !live || !playing || v.match?.rule.selfConcede === false) return null;
  const go = async (body: Record<string, unknown>) => { setBusy(true); setErr(""); const r = await tourConcede(v.code, { matchId: me.matchId, ...body }); setBusy(false); if (!r.ok) setErr(errText(r.error)); else { setAsk(false); await reload(); } };
  if (open) return (<div className="t6-concede"><span>You conceded this match. You can withdraw it until {new Date(mine!.undoUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.</span>
    <button className="tn-btn ghost sm" disabled={busy} onClick={() => go({ undo: true })}><Undo2 size={14} /> Withdraw concession</button>{err && <p className="tn-err" role="alert">{err}</p>}</div>);
  if (live.decided || me.won != null) return null;
  return (<>
    <button className="tn-link subtle t6-concede-btn" onClick={() => { setAsk(true); setErr(""); }}><Flag size={13} /> Concede the match</button>
    {ask && <TnSheet title="Concede your match?" onClose={() => setAsk(false)}>
      <p className="tn-sheet-intro">{me.opponent || "Your opponent"} goes through{(v.match?.rule.kind === "fourball" || v.match?.rule.kind === "foursomes") ? " — this concedes for your partner too" : ""}. It's recorded in the event history. You can withdraw it for 10 minutes; after that only the committee can change it.</p>
      {err && <p className="tn-err" role="alert">{err}</p>}
      <div className="tn-sheet-acts"><button className="tn-btn ghost" onClick={() => setAsk(false)}>Keep playing</button><button className="tn-btn danger" disabled={busy} onClick={() => go({ confirm: true })}>{busy ? "Saving…" : "Concede"}</button></div>
    </TnSheet>}
  </>);
}
// WHS8 — the pair is told when their two cards disagree on a hole (one ball, one score).
function MyConflicts({ v }: { v: TourView }) {
  const live = v.match?.me?.live; const cf = live?.conflicts || [];
  if (!cf.length) return null;
  const held = live?.calcV === "whs-2024.2";
  return <p className="t5-mymatch whs8-mine" role="status"><AlertTriangle size={15} aria-hidden="true" /> <span><b>Your cards differ</b> on {cf.map((k) => `hole ${k.hole} (${k.cards.map((x) => `${x.name.split(/\s+/)[0]} ${x.v ?? "–"}`).join(", ")})`).join("; ")}. {held ? "The hole doesn't count until one of you corrects the card or the committee decides." : "Correct the card that's wrong; the committee checks it before results are official."}</span></p>;
}
function MyMatchLine({ v }: { v: TourView }) {
  const me = v.match!.me!;
  const myPid = v.match?.mySide || v.me?.pid || null;
  if (me.progress === "Champion" || me.progress === "Runner-up" || me.progress.startsWith("Out")) return <p className={"t5-mymatch " + (me.progress === "Champion" ? "won" : "out")}><Trophy size={15} /> <b>{me.progress}</b></p>;
  if (me.bye) return <p className="t5-mymatch"><Swords size={15} /> <span><b>{me.round}: bye</b> — you go straight through to the next round.</span></p>;
  if (me.won != null) {
    const nextRound = v.match?.bracket?.names[(v.match.bracket.names.indexOf(me.round || "") + 1)] || "";
    return <p className={"t5-mymatch " + (me.won ? "up" : "")}><Swords size={15} /> <span><b>{me.round}</b> v {me.opponent} · <b>{me.won ? "Won" : "Lost"} {me.label === "Conceded" ? "by concession" : me.label === "Committee decision" ? "(committee decision)" : me.label.replace(/^Won /, "")}</b>{me.won && nextRound ? ` — through to the ${nextRound}` : ""}</span></p>;
  }
  const tone = me.leader ? (me.leader === myPid ? "up" : "down") : "";
  return <p className={"t5-mymatch " + tone}><Swords size={15} /> <span><b>{me.round}</b> v {me.opponent || "to be decided"}{me.label ? <> · <b>{me.leader && me.leader !== myPid ? me.label.replace(/UP/, "DOWN") : me.label}</b></> : null}</span></p>;
}

// WHS8 — the committee sets a foursomes side's one score for a hole where the partners' cards disagree.
function TeamBallSheet({ c, nm, act, onClose }: { c: BracketCellView; nm: (p: string | null) => string; act: Act; onClose: () => void }) {
  const list = c.conflicts || [];
  const [k, setK] = useState(0);
  const cur = list[Math.min(k, list.length - 1)];
  const vals = cur ? [...new Set(cur.cards.map((x) => x.v).filter((x): x is number => x != null))].sort((a, b) => a - b) : [];
  const [val, setVal] = useState<number>(vals[0] ?? 4);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (!cur) return null;
  const other = !vals.includes(val);
  const submit = async () => {
    if (other && !reason.trim()) { setErr("Add a short reason when the score is neither card's."); return; }
    setBusy(true); setErr("");
    const e = await act({ action: "resolveTeamBall", round: c.round, side: cur.side, hole: cur.hole, value: val, reason: reason.trim() }, "teamball");
    setBusy(false); if (e) setErr(e); else onClose();
  };
  return (
    <TnSheet title={`${nm(cur.side)} · hole ${cur.hole}`} onClose={onClose}>
      <p className="tn-sheet-intro">Foursomes is one ball per pair, so the pair has one score for the hole. Their cards disagree: {cur.cards.map((x) => `${x.name} ${x.v ?? "no score"}`).join(", ")}. Recorded in the event history; if either card changes again the hole re-opens.</p>
      {list.length > 1 && <Seg small label="Conflict" value={String(k)} onChange={(i) => { setK(Number(i)); setErr(""); const n = list[Number(i)]; const vs = n.cards.map((x) => x.v).filter((x): x is number => x != null).sort((a, b) => a - b); setVal(vs[0] ?? 4); }} options={list.map((x, i) => ({ id: String(i), label: `Hole ${x.hole}` }))} />}
      <div className="tn-field"><span>The pair's score</span>
        <Seg label="The pair's score" value={other ? "other" : String(val)} onChange={(x) => { if (x !== "other") setVal(Number(x)); else setVal(Math.max(...vals) + 1); }} options={[...vals.map((x) => ({ id: String(x), label: String(x) })), { id: "other", label: "Other" }]} />
        {other && <input type="number" inputMode="numeric" min={1} max={20} aria-label="Other score" value={val} onChange={(e) => setVal(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />}
      </div>
      <label className="tn-field"><span>Reason{other ? "" : " (optional)"}</span><textarea rows={2} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Confirmed with both partners" /></label>
      {err && <p className="tn-err" role="alert">{err}</p>}
      <div className="tn-sheet-acts"><button className="tn-btn ghost" onClick={onClose}>Back</button><button className="tn-btn primary" disabled={busy} onClick={submit}>{busy ? "Saving…" : `Record ${val}`}</button></div>
    </TnSheet>
  );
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
      <p className="tn-sheet-intro">{c.decision?.byGolfer ? "Conceded by the golfer from their phone. Change or clear it if the committee rules otherwise." : c.needs ? "Halved over the card. Record the sudden-death result, or a concession." : c.label ? `On the card: ${c.label}.` : "Not decided on the card yet."} Recorded in the event history.</p>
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
  const fourball = m.rule.kind === "fourball" || m.rule.kind === "foursomes"; // T6 (TOUR7: foursomes pairs too) — better-ball pairs: the bracket seeds pairs
  const pairsOk = !fourball || (Object.keys(m.pairs || {}).length > 1 && Object.values(m.pairs || {}).flat().length === v.field.filter((f) => f.status === "active").length);
  if (fourball && !pairsOk) return <PairsSetup v={v} act={act} busy={busy} />;
  return <>{fourball && <PairsSetup v={v} act={act} busy={busy} compact />}<SeedCard v={v} act={act} busy={busy} /></>;
}
function SeedCard({ v, act, busy }: { v: TourView; act: Act; busy: string | null }) {
  const m = v.match!;
  const [mode, setMode] = useState<SeedMode>((m.mode as SeedMode) || m.rule.seeding);
  const golfers = v.field.filter((f) => f.status === "active");
  const fourball = m.rule.kind === "fourball" || m.rule.kind === "foursomes"; // TOUR7: pairs formats
  const field = fourball ? Object.keys(m.pairs || {}).map((id) => ({ pid: id })) : golfers;
  const [order, setOrder] = useState<string[]>(() => (m.seeds.length ? m.seeds : field.map((f) => f.pid)));
  const name = (p: string) => m.names[p] || v.field.find((f) => f.pid === p)?.name || "";
  const ordered = [...order.filter((p) => field.some((f) => f.pid === p)), ...field.map((f) => f.pid).filter((p) => !order.includes(p))];
  const mv = (i: number, d: -1 | 1) => { const a = [...ordered]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; setOrder(a); setMode("manual"); };
  const size = 2 ** Math.ceil(Math.log2(Math.max(2, field.length)));
  return (
    <section className="tn-card t5-seed-card" aria-label="Bracket seeding">
      <div className="tn-card-head"><h3>Bracket <small>{field.length} {fourball ? "pairs" : "golfers"} · {size}-draw{size > field.length ? ` · ${size - field.length} bye${size - field.length > 1 ? "s" : ""}` : ""}</small></h3></div>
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

// T6 — four-ball knockout: form the pairs (balanced low-with-high, entry order, random, or set by tapping two golfers
// to swap them between pairs), then seed the pairs. Pairs are re-formed whenever the field changes.
function PairsSetup({ v, act, busy, compact }: { v: TourView; act: Act; busy: string | null; compact?: boolean }) {
  const m = v.match!;
  const field = v.field.filter((f) => f.status === "active");
  const name = (p: string) => field.find((f) => f.pid === p)?.name || "";
  const cur = Object.values(m.pairs || {});
  const [mode, setMode] = useState<PairMode>((m.pairMode as PairMode) || "balanced");
  const [draft, setDraft] = useState<string[][] | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [open, setOpen] = useState(!compact);
  const shown = draft || cur;
  const tap = (p: string) => {
    if (!pick) { setPick(p); return; }
    if (pick === p) { setPick(null); return; }
    const d = shown.map((x) => x.map((q) => (q === pick ? p : q === p ? pick : q)));
    setDraft(d); setPick(null); setMode("manual");
  };
  if (compact && !open) return <p className="tn-muted small t6-pairs-line"><Users size={14} /> {cur.length} pairs ({PAIR_LABEL[(m.pairMode as PairMode) || "balanced"]?.toLowerCase()}). <button className="tn-link" onClick={() => setOpen(true)}>Change pairs</button></p>;
  return (
    <section className="tn-card t6-pairs" aria-label="Pairs">
      <div className="tn-card-head"><h3>Pairs <small>{plural(field.length, "golfer")}{field.length % 2 ? " · one without a partner" : ` · ${plural(field.length / 2, "pair")}`}</small></h3></div>
      <div className="tn-draw-row">
        <select aria-label="Pairing" value={mode} onChange={(e) => { setMode(e.target.value as PairMode); setDraft(null); }}>{(Object.keys(PAIR_LABEL) as PairMode[]).filter((x) => x !== "manual" || shown.length).map((x) => <option key={x} value={x}>{PAIR_LABEL[x]}</option>)}</select>
        <button className="tn-btn primary sm" disabled={!!busy || field.length < 4} onClick={async () => { const e = await act({ action: "pairTeams", mode, ...(mode === "manual" ? { pairs: shown } : {}) }, "pairTeams"); if (!e) { setDraft(null); if (compact) setOpen(false); } }}><Users size={15} /> {busy === "pairTeams" ? "Saving…" : draft ? "Save pairs" : cur.length ? "Pair again" : "Form pairs"}</button>
      </div>
      {shown.length > 0 && <ol className="t6-pairlist" aria-label="Pairs">{shown.map((p, i) => (
        <li key={i}><span className="t5-seed">{i + 1}</span>{p.map((q) => <button key={q} className={"t6-pairg" + (pick === q ? " on" : "")} aria-pressed={pick === q} onClick={() => tap(q)}>{name(q)}</button>)}</li>))}</ol>}
      <p className="tn-muted small">{shown.length ? "Tap two golfers to swap them between pairs. " : ""}Each pair plays its own two balls; the better net score wins the hole. WHS recommends 90% of each course handicap, strokes off the lowest of the four.</p>
    </section>
  );
}
