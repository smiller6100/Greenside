// LGDASH9 — one league week from the golfer's side: what, where, when, how it's scored, where my card stands, and the
// ONE next action (Start My Round / Resume My Round / Submit my card / Confirm it's mine / the recovery when I can't
// play). Used as the Overview hero and at the top of a week's page, so the same week always reads the same way.
import { useEffect, useState } from "react";
import { MapPin, Flag, Play, Users, ChevronRight, X, Plus, Check, Send, CircleAlert, Clock } from "lucide-react";
import type { LeagueEvent, Season } from "../../../lib/leagueCore";
import type { MyLeague } from "../../../lib/leagues";
import { cardStatus, eventFormatOf, formatLabel, playWindow, startBlock, ordinal, type MyStart } from "../../../lib/leagueDash";
import { Sheet } from "../../ui/Sheet"; // MODAL9
import { askConfirm, askNotice } from "../../ui/ask9"; // MODAL9
import { eventWhen, gameName } from "../EventMeta"; // LGSCHED9 — how an event's dates and game read
import { startLeagueRound, releaseLeagueRound, openRound, roundProgress, cachedSeat } from "../../../lib/leagueStart";

const dayLong = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
const dayShort = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

export interface WeekCardProps {
  l: MyLeague; ev: LeagueEvent; season: Season; data: any; compact?: boolean; now?: number;
  board?: any[]; // this week's computed leaderboard rows (for my finish)
  onReload: () => void; onOpenWeek?: () => void; onEditWeek?: () => void; onJoin?: () => void; onConfirm?: () => void;
}

export default function WeekCard({ l, ev, season, data, compact, now = Date.now(), board, onReload, onOpenWeek, onEditWeek, onJoin, onConfirm }: WeekCardProps) {
  const meId: string | null = data.me || null;
  const admin = data.role === "admin";
  const tz = data.league?.tz || null;
  const start: MyStart | null = data.myStarts?.[ev.id] || null;
  const me = meId ? (data.members || []).find((m: any) => m.id === meId) : null;
  const [prog, setProg] = useState<{ thru: number; holes: number } | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<{ message: string; recover?: string } | null>(null);
  const [group, setGroup] = useState<{ partners: string[]; subs: string[]; guests: { name: string }[] }>({ partners: [], subs: [], guests: [] });
  const [picker, setPicker] = useState(false); const [played, setPlayed] = useState(false);
  useEffect(() => { setErr(null); setProg(null); if (start) roundProgress(start.roundCode, start.playerId).then(setProg); }, [start?.roundCode, ev.id]); // eslint-disable-line

  const w = playWindow(ev, tz, now, { season, exception: meId ? ev.exceptions?.[meId] || null : null }); // LGSCHED9 window + makeup / advance
  const card = cardStatus(ev, meId, start, prog);
  const managing = !!data.managing; // P15-E: Course Management runs the week; only what the week itself still needs is said
  const block = startBlock({ ev, season, tz, now, member: managing ? { id: "-" } : me ? { ...me, accountId: data.meAcctMismatch ? "spot" : null } : null, acct: data.meAcctMismatch ? "this-phone" : null, started: !!start });
  const fmt = eventFormatOf(ev, season); // eventRulesOf: the event's locked / own rules, else the season's
  const rules = (ev.rulesLock?.rules || ev.final?.rules || null) as any;
  const game = gameName(rules?.gameId || ev.gameId || null);
  const mult = Number(rules?.multiplier || ev.special?.multiplier || 1);
  const span = w.from !== w.to;
  const whenText = w.state === "open"
    ? (w.timing === "advance" ? "Playing ahead" : w.timing === "makeup" ? "Makeup round" : w.timing === "flex" ? "Playing on another day" : span ? `Play by ${dayShort(w.to)}` : "Play today")
    : w.state === "before" ? (span ? `Play ${eventWhen(ev)}` : `Play on ${dayLong(ev.date)}`)
    : w.state === "cancelled" ? "Cancelled" : span ? eventWhen(ev) : dayLong(ev.date);
  const offDate = w.state === "open" && w.timing && w.timing !== "ontime";
  const c = ev.course;
  const mineRow = meId ? (board || []).find((r: any) => r.memberId === meId) : null;
  const startedIds: string[] = data.startedIds?.[ev.id] || [];
  const onCourse = startedIds.filter((id) => !ev.results?.[id] && !ev.pending?.[id]).length; // WSF: a filed card is no longer "on the course"

  const go = async () => {
    setBusy(true); setErr(null);
    const r = await startLeagueRound(l, ev.id, start ? {} : group);
    setBusy(false);
    if (r.ok) { openRound(r.roundCode); return; }
    setErr({ message: r.message, recover: (r as any).recover }); onReload();
  };
  const release = async () => {
    if (!start || !(await askConfirm("The round itself stays in your History; you can start this week's round again.", { title: "Release this round from the league week?", confirmLabel: "Release round" }))) return;
    const r = await releaseLeagueRound(l, ev.id); if (!r.ok) void askNotice(r.message || "Couldn't release it. Try again."); onReload();
  };
  const offlineSeat = start || managing ? null : cachedSeat(l, ev.id);

  // ---- the one next action ----
  let action: React.ReactNode = null, note: React.ReactNode = null;
  const big = (label: string, icon: React.ReactNode, onClick: () => void, testid: string) => (
    <button className="lg9-cta" onClick={onClick} disabled={busy} data-testid={testid}>{icon}<span>{busy ? "Opening your round…" : label}</span></button>
  );
  if (card.state === "submitted") {
    note = <div className="lg9-card ok" data-testid="lg9-card-state"><Check size={16} aria-hidden="true" /><span><b>Card submitted</b>{card.detail}{mineRow && mineRow.counted ? ` · ${/^T/.test(String(mineRow.pos)) || !mineRow.place ? mineRow.pos : ordinal(mineRow.place)} · ${mineRow.points} pts` : ""}</span></div>;
  } else if (card.state === "pending") {
    note = <div className="lg9-card wait" data-testid="lg9-card-state"><Clock size={16} aria-hidden="true" /><span><b>{card.label}</b>{card.detail}</span></div>;
    const mineToConfirm = card.pending && card.pending.proposedBy !== meId && card.pending.reason !== "unverified" && card.pending.reason !== "offdate" && card.pending.reason !== "assisted" && card.pending.reason !== "name_differs";
    if (mineToConfirm && onConfirm) action = big("Review my card", <Check size={20} aria-hidden="true" />, onConfirm, "lg9-confirm");
  } else if (start && (card.state === "playing" || card.state === "ready" || card.state === "rejected" || card.state === "removed") && !ev.finalizedAt) {
    note = <div className={`lg9-card ${card.state === "rejected" || card.state === "removed" ? "bad" : card.state === "ready" ? "ok" : ""}`} data-testid="lg9-card-state">
      {card.state === "rejected" || card.state === "removed" ? <CircleAlert size={16} aria-hidden="true" /> : <Flag size={16} aria-hidden="true" />}
      <span><b>{card.label}</b>{card.detail}{start.byName ? ` · started by ${start.byName}` : ""}</span></div>;
    action = card.state === "playing"
      ? big("Resume My Round", <Play size={20} aria-hidden="true" />, go, "lg9-resume")
      : big(card.state === "ready" ? "Submit my card" : "Fix and submit again", <Send size={20} aria-hidden="true" />, () => openRound(start.roundCode, { submit: true }), "lg9-submit");
  } else if (!block && !managing) {
    action = big("Start My Round", <Play size={20} aria-hidden="true" />, go, "lg9-start");
  } else if (offlineSeat) {
    action = big("Resume My Round", <Play size={20} aria-hidden="true" />, () => openRound(offlineSeat.roundCode), "lg9-resume");
  }
  if (block && !start && card.state === "none" && (!managing || ["no_course", "course_incomplete", "holes_mismatch"].includes(block.code))) {
    const fix = block.code === "not_member" && onJoin ? <button className="lgx-btn primary-ish" onClick={onJoin} data-testid="lg9-join">Add me to the roster</button>
      : (block.code === "no_course" || block.code === "course_incomplete" || block.code === "holes_mismatch") && admin && onEditWeek ? <button className="lgx-btn primary-ish" onClick={onEditWeek} data-testid="lg9-setcourse">Set the course</button>
      : block.code === "account_mismatch" ? <a className="lgx-btn" href="#/profile">Switch account</a>
      : null;
    const ask = block.recover === "commissioner" && !admin ? " Ask your commissioner." : block.code === "after" && admin ? " File cards for it from the week's page." : "";
    note = <div className={`lg9-card ${block.recover === "wait" || block.recover === "join" ? "" : "bad"}`} role="status" data-testid="lg9-block" data-code={block.code}>{block.recover === "wait" ? <Clock size={16} aria-hidden="true" /> : block.recover === "join" ? <Users size={16} aria-hidden="true" /> : <CircleAlert size={16} aria-hidden="true" />}<span><b>{block.message}</b>{ask}</span>{fix}</div>;
  }

  // ---- the group (only before the round exists) ----
  const groupNames = [me?.name ? "You" : null,
    ...group.partners.map((id) => (data.members || []).find((m: any) => m.id === id)?.name),
    ...group.subs.map((id) => (ev.subs || []).find((s) => s.memberId === id)?.name),
    ...group.guests.map((g) => g.name)].filter(Boolean) as string[];
  const showGroup = !managing && !start && !block && card.state === "none";

  return (
    <section className={`lg9-week${compact ? " compact" : ""}`} aria-labelledby={`lg9-w-${ev.id}`} data-testid="lg9-week">
      {!compact && (
        <div className="lg9-eyebrow">
          <span className={`lg9-when ${w.state}`}>{w.state === "open" ? (offDate ? (w.timing === "advance" ? "Ahead" : w.timing === "makeup" ? "Makeup" : "Open") : span ? "This week" : "Today") : w.state === "final" ? "Final" : w.state === "cancelled" ? "Cancelled" : w.state === "before" ? "Next" : "Open week"}</span>
          <span>{span ? eventWhen(ev) : dayShort(ev.date)}</span>{ev.special ? <span>{ev.special.label}{mult > 1 ? ` · x${mult} points` : ""}</span> : null}
        </div>
      )}
      {!compact && (
        <button className="lg9-title" id={`lg9-w-${ev.id}`} onClick={onOpenWeek} aria-label={`${ev.name || dayLong(ev.date)}: open the week`}>
          <span>{ev.name || dayLong(ev.date)}</span><ChevronRight size={18} aria-hidden="true" />
        </button>
      )}
      {!compact && <ul className="lg9-facts" aria-label="This week">
        <li><MapPin size={15} aria-hidden="true" /><span>{c ? c.name : "Course to be set"}{c?.teeName ? <em>{c.teeName} tees</em> : null}</span></li>
        <li><Flag size={15} aria-hidden="true" /><span>{ev.holes} holes{c?.layout === "front9" ? " · front nine" : c?.layout === "back9" ? " · back nine" : ""}<em>{game && game !== formatLabel(fmt) ? `${game} · ${formatLabel(fmt)}` : formatLabel(fmt)}{!ev.special && mult > 1 ? ` · x${mult}` : ""}</em></span></li>
        {!compact && <li><Clock size={15} aria-hidden="true" /><span>{whenText}{admin && onCourse ? <em>{onCourse} on the course</em> : null}</span></li>}
      </ul>}
      {note}
      {offDate && !start && card.state === "none" && !block && <p className="lg9-sub" data-testid="lg9-offdate">{w.timing === "advance" ? `You're playing ahead of the event (${eventWhen(ev)}).` : w.timing === "makeup" ? `This is a makeup round for ${eventWhen(ev)}.` : `The event day is ${dayShort(ev.date)}.`}{w.needsApproval ? " The commissioner approves it before it counts." : ""}</p>}
      {err && <div className="lg9-card bad" role="alert"><CircleAlert size={16} aria-hidden="true" /><span><b>{err.message}</b>{err.recover === "commissioner" && !admin ? " Ask your commissioner." : ""}</span>{err.recover === "sign_in" && <a className="lgx-btn" href="#/profile">Switch account</a>}</div>}
      {action}
      {showGroup && (
        <button className="lg9-group" onClick={() => setPicker(true)} data-testid="lg9-group">
          <Users size={16} aria-hidden="true" />
          <span><b>{groupNames.length > 1 ? groupNames.join(" · ") : "Just you"}</b><em>{groupNames.length > 1 ? "Change playing partners" : "Add playing partners to score together"}</em></span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      )}
      {start && card.state === "playing" && start.group && start.group.length > 0 && <p className="lg9-sub">Playing with {start.group.join(", ")}</p>}
      <div className="lg9-links">
        {!managing && !start && card.state === "none" && !block && <button className="lgx-link muted-ish" onClick={() => setPlayed(true)}>Already played? Submit that round</button>}
        {start && card.state === "playing" && <button className="lgx-link muted-ish" onClick={release} data-testid="lg9-release">Not playing this round? Release it</button>}
      </div>
      {picker && <PartnersSheet ev={ev} data={data} startedIds={startedIds} value={group} onClose={() => setPicker(false)} onDone={(g) => { setGroup(g); setPicker(false); }} />}
      {played && <PlayedSheet ev={ev} onClose={() => setPlayed(false)} />}
    </section>
  );
}

// ---- playing partners: roster members, this week's substitutes, guests. Closing changes nothing. ----
function PartnersSheet({ ev, data, startedIds, value, onClose, onDone }: { ev: LeagueEvent; data: any; startedIds: string[]; value: { partners: string[]; subs: string[]; guests: { name: string }[] }; onClose: () => void; onDone: (v: { partners: string[]; subs: string[]; guests: { name: string }[] }) => void }) {
  const [v, setV] = useState(value); const [guest, setGuest] = useState("");
  const meId = data.me;
  const subbed = new Set((ev.subs || []).map((s) => s.memberId));
  const roster = (data.members || []).filter((m: any) => !m.removedAt && m.id !== meId).sort((a: any, b: any) => a.name.localeCompare(b.name));
  const why = (m: any) => (ev.results?.[m.id] ? "Card in" : startedIds.includes(m.id) ? "Already playing" : subbed.has(m.id) ? "Has a sub" : "");
  const toggle = (k: "partners" | "subs", id: string) => setV((x) => ({ ...x, [k]: x[k].includes(id) ? x[k].filter((y) => y !== id) : [...x[k], id].slice(0, 7) }));
  const count = 1 + v.partners.length + v.subs.length + v.guests.length;
  const addGuest = () => { const n = guest.trim().replace(/\s+/g, " "); if (!n || count >= 8) return; setV((x) => ({ ...x, guests: [...x.guests, { name: n }] })); setGuest(""); };
  return (
    <Sheet title="Playing partners" onClose={() => { onClose(); }} className="sheet lgx-sheet" headClassName="lgx-sheet-head" closeClassName="ag-x lg9-x">{/* a quick picker: closing keeps the previous group (LGDASH9 design), nothing is started */}
        <p className="lgx-help left">Everyone scores in one round. Partners open the league on their phone and tap Start My Round to join it with their own card.</p>
        <div className="lg9-pick" role="group" aria-label="League members">
          {roster.map((m: any) => {
            const w = why(m); const on = v.partners.includes(m.id);
            return <button key={m.id} className={`lg9-pickrow${on ? " on" : ""}`} disabled={!!w} aria-pressed={on} onClick={() => toggle("partners", m.id)}>
              <span className="lg9-tick" aria-hidden="true">{on ? <Check size={15} /> : null}</span><span>{m.name}</span>{w && <em>{w}</em>}</button>;
          })}
          {(ev.subs || []).map((s) => { const on = v.subs.includes(s.memberId); return (
            <button key={"s" + s.memberId} className={`lg9-pickrow${on ? " on" : ""}`} aria-pressed={on} onClick={() => toggle("subs", s.memberId)}>
              <span className="lg9-tick" aria-hidden="true">{on ? <Check size={15} /> : null}</span><span>{s.name}</span><em>Substitute for {(data.members || []).find((m: any) => m.id === s.memberId)?.name || "a member"}</em></button>); })}
          {v.guests.map((g, i) => (
            <div key={"g" + i} className="lg9-pickrow on"><span className="lg9-tick" aria-hidden="true"><Check size={15} /></span><span>{g.name}</span><em>Guest</em>
              <button className="lgx-iconbtn" aria-label={`Remove ${g.name}`} onClick={() => setV((x) => ({ ...x, guests: x.guests.filter((_, k) => k !== i) }))}><X size={16} /></button></div>
          ))}
        </div>
        <div className="lgx-inrow lg9-guest">
          <input className="lgx-in" value={guest} maxLength={40} placeholder="Guest's name (not in the league)" aria-label="Guest's name" onChange={(e) => setGuest(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addGuest(); }} />
          <button className="lgx-go" onClick={addGuest} disabled={!guest.trim() || count >= 8} aria-label="Add guest"><Plus size={20} /></button>
        </div>
        <div className="cp-foot"><button className="ag-cancel" onClick={onClose}>Cancel</button><button className="ag-done" onClick={() => onDone(v)} data-testid="lg9-partners-done">{count === 1 ? "Just me" : `Group of ${count}`}</button></div>
    </Sheet>
  );
}

// ---- a round I already played (secondary path): this phone's rounds from the event date ----
function PlayedSheet({ ev, onClose }: { ev: LeagueEvent; onClose: () => void }) {
  let rounds: any[] = [];
  try { rounds = JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { rounds = []; }
  const day = (t: number) => { const d = new Date(t); const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const list = rounds.filter((r) => r && r.code && !r.imported && r.savedAt && day(Number(r.savedAt)) === ev.date).slice(0, 8);
  return (
    <Sheet title="Submit a round you played" onClose={() => { onClose(); }} className="sheet lgx-sheet" headClassName="lgx-sheet-head" closeClassName="ag-x lg9-x">
        {list.length ? list.map((r) => (
          <button key={r.code} className="lg9-pickrow" onClick={() => openRound(r.code, { submit: true })}><span className="lg9-tick" aria-hidden="true"><Send size={14} /></span><span>{r.courseName || r.name || r.code}</span><em>{r.code}</em></button>
        )) : <p className="lgx-help left">No rounds from {dayLong(ev.date)} on this phone. Open the round you played (History, or its code), then tap Submit to league on its Leaderboard.</p>}
        <div className="cp-foot"><button className="ag-cancel lgx-full" onClick={onClose}>Close</button></div>
    </Sheet>
  );
}
