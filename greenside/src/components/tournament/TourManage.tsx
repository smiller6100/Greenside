// Organizer view of one tournament: the next lifecycle step, the field (check-in, groups, WD/DQ/NC, penalties,
// handicaps), pairings + tee times, sharing, and the audit history. Every action goes to the server, which
// re-checks the staff role live; this screen only shows what the role allows.
import { plural } from "../../lib/spectStatus";
import { askConfirm } from "../ui/ask9"; import DeleteComp from "../ui/DeleteComp"; // P15-E
import { useState } from "react";
import { cmOrgOf, eventHash } from "../../lib/navRoutes"; // P13-NAV
import { Play, Pause, CheckCircle2, CircleSlash, Shuffle, UserPlus, Copy, Check, History, Pencil, ShieldAlert, ClipboardCheck, Send, Lock, Flag, Scissors, RefreshCw, Trophy, Timer, Repeat, ArrowUpToLine, UserRoundCog, X } from "lucide-react";
import { tourAdmin, errText, fmtWhen, duplicateTournament, type TourView, type TourEntryView } from "../../lib/tournamentApi";
import { PAIRING_LABEL, type PairingMode } from "../../lib/tourFormats";
import { isPreStart, isOfficial, fmtHcp, parseIndex, HCP_SOURCE_LABEL, PLAYOFF_METHOD_LABEL, type TourConfig, type HcpSource, type Playoff } from "../../lib/tournament";
import { TnSheet, ReasonSheet, Seg } from "./TourPrimitives";
import TourSetup from "./TourSetup";
// WS-T5 — manual pairing board, match play seeding, sharing + privacy
import PairingBoard from "./PairingBoard";
import { EventGroup, useOpenGroups } from "../ui/EventGroup";
import { BracketSetup } from "./Bracket";
import ShareCard from "./ShareCard";
import { QRCodeSVG } from "qrcode.react"; // Workstream G
import QrShare from "../qr/QrShare"; // Workstream G
import InviteSheet from "../invite/InvitePanel"; // P13-H
import { fixText } from "../../lib/statValidity";   // SV2

type Busy = string | null;
const ACTION_LABEL: Record<string, string> = {
  created: "Created", config: "Details edited", published: "Published", openRegistration: "Registration opened", closeRegistration: "Registration closed",
  registered: "Registered", "late-entry": "Late entry", withdrew: "Withdrew", removed: "Removed", promoted: "Promoted from waitlist",
  "groups-drawn": "Groups drawn", moved: "Moved group", "tee-time": "Tee time changed", "checked-in": "Checked in", "self-checkin": "Checked in (self)", "check-in-cleared": "Check-in cleared",
  started: "Started — rules frozen", suspended: "Suspended", resumed: "Resumed", "entry-status": "Status changed", penalty: "Penalty", "penalty-removed": "Penalty removed",
  handicap: "Handicap set", "handicap-adjusted": "Handicap adjusted", "no-card": "No card", finalized: "Finalized", correction: "Correction", cancelled: "Cancelled",
  "round-complete": "Round complete", "round-started": "Round started", "round-cancelled": "Round cancelled", "round-shortened": "Round shortened", cut: "Cut made",
  playoff: "Playoff recorded", "event-shortened": "Event shortened", "correction-discarded": "Unfinished correction discarded", "round-close-rolled-back": "Round close undone", // TOUR4
  substituted: "Substitution", "eligibility-override": "Entry rule overridden",
  // WS-T5
  swapped: "Golfers swapped", "group-locked": "Group locked", "group-unlocked": "Group unlocked", "bracket-seeded": "Bracket seeded",
  "match-decided": "Match result recorded", "match-decision-cleared": "Match result cleared", "match-round-complete": "Bracket round complete",
  /* T6 */ "pairs-formed": "Pairs formed", "golfer-conceded": "Golfer conceded", "concession-withdrawn": "Concession withdrawn", "concession-overridden": "Golfer's concession overridden", "golfer-concessions": "Golfer concessions", "team-round-official": "Team round official",
  "share-settings": "Sharing changed", "spectator-link-created": "Spectator link created", "spectator-link-rotated": "Spectator link replaced",
  "spectator-link-revoked": "Spectator link turned off", "name-consent": "Name consent", "series-pass-linked": "Series pass linked",
};
const HOW_LABEL: Record<string, string> = { concession: "conceded", "extra-holes": "extra holes", committee: "committee ruling" };
const ord = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

export default function TourManage({ v, reload, onDeleted }: { v: TourView; reload: () => Promise<void>; onDeleted: () => void }) {
  const orgId = v.orgId || "";
  const [busy, setBusy] = useState<Busy>(null);
  const [msg, setMsg] = useState("");
  const [sheet, setSheet] = useState<null | { kind: "suspend" | "cancel" | "finalize" | "edit" | "add" | "golfer" | "cancelRound" | "shortenRound" | "shortEvent" | "playoff" | "duplicate" | "admit"; entry?: TourEntryView; pid?: string; name?: string }>(null);
  const [pairing, setPairing] = useState<PairingMode>("registration");
  const [settleAction, setSettleAction] = useState<"finalize" | "completeRound">("finalize");
  const [unsettled, setUnsettled] = useState<{ pid: string; name: string; missing: number[] }[] | null>(null);
  const [copied, setCopied] = useState(false);
  const [showAudit, setShowAudit] = useState(false);
  const can = !!v.canManage;
  const pre = isPreStart(v.status), official = isOfficial(v.status);

  const act = async (body: Record<string, unknown>, key = String(body.action), onFail?: (r: any) => void): Promise<string | null> => {
    setBusy(key); setMsg("");
    const r = await tourAdmin(orgId, v.code, body);
    setBusy(null);
    if (!r.ok && body.action === "promote" && !body.reason && (r.error === "full-needs-reason" || r.error === "fifo")) { const w = (v.waitlist || []).find((x) => x.pid === body.pid); setSheet({ kind: "admit", pid: String(body.pid), name: w?.name || "" }); return null; }
    if (!r.ok) {
      if (r.error === "unsettled") { setUnsettled(r.unsettled || []); setSettleAction(body.action === "completeRound" ? "completeRound" : "finalize"); setSheet({ kind: "finalize" }); return null; }
      onFail?.(r);
      // SV2 — a correction that would leave putts above strokes: both values, and what to do about it.
      const m = r.error === "strokes-below-putts" && typeof r.strokes === "number" && typeof r.putts === "number" ? `${fixText(r.strokes, r.putts)} on that hole, so the correction can't be published. Correct the putts in this correction too, or the strokes.`
        : r.error === "incomplete" ? (r.problems || []).join(" · ") : r.error === "matches-undecided" ? `Still to decide: ${(r.matches || []).map((x: any) => `${x.a} v ${x.b} (${x.needs ? "halved — record extra holes" : x.label})`).join("; ")}` : errText(r.error);
      setMsg(m); return m;
    }
    await reload(); return null;
  };
  const link = `${location.origin}/#/t/${v.code}`;
  const [inviting, setInviting] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* */ } };
  const roster = v.roster || [];
  const active = roster.filter((e) => !e.wait && !(e.status === "wd" && pre));
  const ciOn = v.cfg.checkin !== "off";
  const groups = useOpenGroups();
  void Scissors;
  const waiting = roster.filter((e) => e.wait);
  const grouped = active.filter((e) => e.group).length;

  const cr = v.rounds?.[v.cur - 1];
  const pending = (v.rounds || []).filter((x) => x.pending);
  const cands = v.playoffCandidates || [];
  const openTies = cands.filter((c) => !v.playoffs.some((p) => p.competition === c.competition && (p.flight ?? null) === c.flight && (p.pos || 1) === (c.pos || 1)));
  // WS-T5 — match play: the open work is undecided matches (not open cards)
  const mt = v.match;
  const openMatches = mt?.bracket ? (mt.bracket.matches[v.cur - 1] || []).filter((c) => !c.bye && !c.winner).length : 0;
  // Starting and finalizing cannot be undone with a tap, so each asks first (as locking a Cup's results does). With
  // cards still open, Finalize goes straight to the settle-the-cards sheet, which is its own confirmation.
  const startAsk = async () => { if (await askConfirm("Registration closes, anyone not yet in a group is seated, and the rules and handicaps are locked for the event.", { title: "Start the tournament?", confirmLabel: "Start tournament" })) act({ action: "start" }); };
  const finalizeAsk = async () => { if ((v.unsettled?.length || 0) > 0 || await askConfirm("This publishes the official results and locks them. A correction afterwards needs a reason and publishes a new official version.", { title: "Finalize the results?", confirmLabel: "Finalize results" })) act({ action: "finalize" }); };
  const step0 = (() => {
    const B = (label: string, icon: JSX.Element, onClick: () => void, cls = "primary", key?: string) => <button key={label} className={"tn-btn " + cls} disabled={!can || !!busy} onClick={onClick}>{icon}{busy === key ? "Working…" : label}</button>;
    switch (v.status) {
      case "draft": return { title: "Draft — only staff can see it", body: "Publish to open registration. Golfers join with the code or link.", acts: [B("Publish and open registration", <Send size={16} />, () => act({ action: "publish" }), "primary", "publish"), B("Edit details", <Pencil size={16} />, () => setSheet({ kind: "edit" }), "ghost")] };
      case "published": return { title: "Published — registration not open", body: "Open registration, or start when the field is set.", acts: [B("Open registration", <ClipboardCheck size={16} />, () => act({ action: "openRegistration" }), "primary", "openRegistration"), B("Start tournament", <Play size={16} />, startAsk, "ghost", "start"), B("Edit details", <Pencil size={16} />, () => setSheet({ kind: "edit" }), "ghost")] };
      case "registration": return { title: `Registration open · ${v.counts.entered} entered${v.counts.waitlist ? ` · ${v.counts.waitlist} waiting` : ""}`,
        body: !active.length ? "Share the code or link below — entries appear here as golfers join. You can also add golfers at the desk." : grouped < active.length ? "Draw groups when the field is set — tee times follow your first tee and interval. Starting seats anyone still unplaced." : "Groups are drawn. Start the tournament at the first tee — this locks the rules and handicaps.",
        acts: [B("Start tournament", <Play size={16} />, startAsk, grouped >= active.length && active.length ? "primary" : "ghost", "start"), B("Close registration", <Lock size={16} />, () => act({ action: "closeRegistration" }), "ghost", "closeRegistration"), B("Edit details", <Pencil size={16} />, () => setSheet({ kind: "edit" }), "ghost")] };
      case "in_progress": case "resumed": if (v.multi && cr) {
        if (cr.status === "complete" || cr.status === "cancelled") {
          const nx = v.rounds[v.cur];
          const madeCut = v.cutRule && v.cutRule.after === cr.n ? roster.filter((e) => e.cut?.made).length : null;
          return nx ? { title: `Round ${cr.n} ${cr.status === "cancelled" ? "cancelled" : "complete"}`, body: `${madeCut != null ? `${plural(madeCut, "golfer")} made the cut. ` : ""}Start round ${nx.n} when the field is ready — pairings go by the standings (leaders out last), ${v.cfg.teeInterval} minutes apart${nx.startsAt ? ` from ${fmtWhen(nx.startsAt)}` : ""}.`,
            acts: [B(`Start round ${nx.n}`, <Play size={16} />, () => act({ action: "startRound" }), "primary", "startRound"), B("Finalize as a shortened event", <CheckCircle2 size={16} />, () => setSheet({ kind: "shortEvent" }), "ghost")] }
            : { title: "All rounds played", body: "Publish the official results.", acts: [B("Finalize results", <CheckCircle2 size={16} />, finalizeAsk, "primary", "finalize")] };
        }
        const last = v.cur >= v.rounds.length;
        const open = v.unsettled?.length || 0;
        return { title: `Round ${cr.n} of ${v.rounds.length} in play`, body: `${open ? `${open} card${open > 1 ? "s" : ""} still open.` : "All cards complete."} ${last ? "Finalizing publishes the official results over all rounds." : `Completing the round locks its cards${v.cutRule?.after === cr.n ? " and makes the cut" : ""}.`}`,
          acts: [last ? B("Finalize results", <CheckCircle2 size={16} />, finalizeAsk, open ? "ghost" : "primary", "finalize") : B(`Complete round ${cr.n}`, <Flag size={16} />, () => act({ action: "completeRound" }), open ? "ghost" : "primary", "completeRound"),
            B("Suspend play", <Pause size={16} />, () => setSheet({ kind: "suspend" }), "ghost"), B("Count fewer holes", <Timer size={16} />, () => setSheet({ kind: "shortenRound" }), "ghost"), B("Cancel this round", <CircleSlash size={16} />, () => setSheet({ kind: "cancelRound" }), "ghost")] };
      } else return { title: v.status === "resumed" ? "Play resumed" : "In progress", body: `Scores flow live from every group. ${v.unsettled?.length ? `${v.unsettled.length} card${v.unsettled.length > 1 ? "s" : ""} still open.` : "All cards complete — ready to finalize."}`,
        acts: [B("Finalize results", <CheckCircle2 size={16} />, finalizeAsk, v.unsettled?.length ? "ghost" : "primary", "finalize"), B("Suspend play", <Pause size={16} />, () => setSheet({ kind: "suspend" }), "ghost")] };
      case "suspended": return { title: v.multi ? `Round ${v.cur} suspended` : "Play suspended", body: `${v.suspended?.reason || ""} — scoring is paused for everyone until you resume. Scores entered meanwhile wait on golfers' phones.`, acts: [B("Resume play", <Play size={16} />, () => act({ action: "resume" }), "primary", "resume"),
        v.multi && v.cur < v.rounds.length ? B(`Complete round ${v.cur}`, <Flag size={16} />, () => act({ action: "completeRound" }), "ghost", "completeRound") : B("Finalize results", <CheckCircle2 size={16} />, finalizeAsk, "ghost", "finalize"),
        B("Count fewer holes", <Timer size={16} />, () => setSheet({ kind: "shortenRound" }), "ghost"), ...(v.multi ? [B("Cancel this round", <CircleSlash size={16} />, () => setSheet({ kind: "cancelRound" }), "ghost")] : [])] };
      case "finalized": case "corrected": return { title: v.status === "corrected" ? `Official — corrected (v${v.official?.version})` : "Official results published", body: "Results are locked. Corrections need a reason, publish a new official version and are kept in the history.", acts: [B("Run it again", <Repeat size={16} />, () => setSheet({ kind: "duplicate" }), "ghost")] };
      case "cancelled": return { title: "Cancelled", body: v.cancelled?.reason || "", acts: [B("Reschedule as a new event", <Repeat size={16} />, () => setSheet({ kind: "duplicate" }), "ghost")] };
    }
  })();
  const step = (() => {
    if (!mt) return step0;
    const B = (label: string, icon: JSX.Element, onClick: () => void, cls = "primary", key?: string) => <button key={label} className={"tn-btn " + cls} disabled={!can || !!busy} onClick={onClick}>{icon}{busy === key ? "Working…" : label}</button>;
    if (v.status === "registration" || v.status === "published") {
      const needPairs = (mt.rule.kind === "fourball" || mt.rule.kind === "foursomes") && !Object.keys(mt.pairs || {}).length; // T6
      const body = needPairs ? "Form the pairs when the field is set, then seed the pairs — seeding sets the first-round matches, byes and tee times." : !mt.seeded ? "Seed the bracket when the field is set — seeding pairs the first round, gives byes to the top seeds and sets the tee times." : mt.stale ? "The field changed since seeding. Seed the bracket again before starting." : "The bracket is seeded. Start at the first tee — this locks the rules and handicaps.";
      return { ...step0, body, acts: [B("Start match play", <Play size={16} />, startAsk, mt.seeded && !mt.stale ? "primary" : "ghost", "start"), ...step0.acts.slice(1)] };
    }
    if ((v.status === "in_progress" || v.status === "resumed" || v.status === "suspended") && cr && (cr.status === "live" || cr.status === "suspended")) {
      const name = mt.bracket?.names[v.cur - 1] || `Round ${v.cur}`;
      const last = v.cur >= v.rounds.length;
      return { title: `${name} in play`, body: `${openMatches ? `${openMatches} match${openMatches > 1 ? "es" : ""} still to decide — matches are decided from the cards; record concessions and extra holes on the bracket.` : "Every match is decided."} ${last ? "Finalizing publishes the champion." : "Completing the round sends the winners through."}`,
        acts: [last ? B("Finalize — publish the champion", <CheckCircle2 size={16} />, finalizeAsk, openMatches ? "ghost" : "primary", "finalize") : B(`Complete the ${name.toLowerCase()}`, <Flag size={16} />, () => act({ action: "completeRound" }), openMatches ? "ghost" : "primary", "completeRound"),
          ...(v.status === "suspended" ? [B("Resume play", <Play size={16} />, () => act({ action: "resume" }), "ghost", "resume")] : [B("Suspend play", <Pause size={16} />, () => setSheet({ kind: "suspend" }), "ghost")])] };
    }
    if ((v.status === "in_progress" || v.status === "resumed") && cr && cr.status === "complete" && v.rounds[v.cur]) {
      const nx = mt.bracket?.names[v.cur] || `Round ${v.cur + 1}`;
      return { title: `${mt.bracket?.names[v.cur - 1] || "Round"} complete`, body: `Winners are through. Start the ${nx.toLowerCase()} — groups are the bracket's matches${v.rounds[v.cur].startsAt ? `, from ${fmtWhen(v.rounds[v.cur].startsAt)}` : ""}.`, acts: [B(`Start the ${nx.toLowerCase()}`, <Play size={16} />, () => act({ action: "startRound" }), "primary", "startRound")] };
    }
    return step0;
  })();

  const byName = [...active].sort((a, b) => a.name.localeCompare(b.name));
  const loose = byName.filter((e) => !v.groups.some((g) => g.group === e.group));
  const startText = (l: string) => { const m = String(l).match(/^(\d+)([A-D])?$/); return m ? `Hole ${m[1]}${m[2] ? ` (${m[2]})` : ""}` : ""; };
  const rosterRow = (e: TourEntryView) => (
      <li key={e.pid} className={e.status !== "active" ? "out" : ""}>
        <button className="tn-ro-main" onClick={() => setSheet({ kind: "golfer", entry: e })}>
          <span className="sr-only">Manage </span><span className="tn-ro-name"><b>{e.name}</b><small>{[e.kind === "guest" ? "Guest" : e.kind === "staff" ? "Desk entry" : null, e.hcpIndex != null ? `Index ${fmtHcp(e.hcpIndex)} (${HCP_SOURCE_LABEL[(e.hcpSource || "self") as HcpSource].toLowerCase()})` : "No index", pre ? null : `Plays ${fmtHcp(e.playingHcp)}`, e.flight, e.cut ? (mt ? (e.cut.made ? null : `out (${mt.bracket?.names[e.cut.after - 1] || `round ${e.cut.after}`})`) : e.cut.made ? "made cut" : "missed cut") : null].filter(Boolean).join(" · ")}</small></span>
          <span className={"tn-ro-st st-" + e.status}>{e.status === "active" ? (pre ? "" : `${e.thru || 0}/${(v.frozen?.course || v.cfg.course)?.holeNums.length || 18}`) : e.status.toUpperCase()}{e.penalties.length ? <i>+{e.penalties.reduce((a, p) => a + p.strokes, 0)}</i> : null}</span>
        </button>
        {ciOn && !official && v.status !== "cancelled" && <button className={"tn-ci" + (e.checkedIn ? " on" : "")} disabled={!v.canBoard || !!busy || e.status !== "active"} aria-pressed={e.checkedIn} aria-label={`${e.checkedIn ? "Checked in" : "Check in"} ${e.name}`} onClick={() => act({ action: "checkin", pid: e.pid, on: !e.checkedIn }, "ci:" + e.pid)}>
          <Check size={15} /><span>{e.checkedIn ? "In" : "Check in"}</span>
        </button>}
      </li>
  );

  return (
    <div className="tn-manage">
      <section className={"tn-card tn-step-card st-" + v.status}>
        <h3>{step.title}</h3>
        <p>{step.body}</p>
        {step.acts.length > 0 && <div className="tn-acts">{step.acts}</div>}
        {msg && <p className="tn-err" role="alert">{msg}</p>}
        {pending.map((x) => (
          <p key={x.n} className="tn-gate pending" role="status"><Timer size={14} /><span><b>Round {x.n}: change pending</b> — waiting for round {x.n} to confirm.{x.gate?.effectiveBy ? ` Scoring there follows it by ${fmtWhen(x.gate.effectiveBy, { date: false })} at the latest.` : ""}</span>
            <button className="tn-link" disabled={!!busy} onClick={() => act({ action: "sync" }, "sync")}><RefreshCw size={13} /> {busy === "sync" ? "Retrying…" : "Retry now"}</button></p>
        ))}
        {/* P0-TOUR — a correction an interruption left half-done stays visible until it is finished (exactly once). */}
        {(v.pendingCorrections || []).map((x) => (
          <p key={x.correctionId} className="tn-gate pending" role="status"><Timer size={14} /><span><b>Correction not finished</b> — {x.name}{v.multi ? `, round ${x.round}` : ""}, hole {x.hole} {x.to == null ? "cleared" : `to ${x.to} stroke${x.to === 1 ? "" : "s"}`}. It is published once, when finished.</span>
            <button className="tn-link" disabled={!!busy} onClick={() => act({ action: "sync" }, "sync")}><RefreshCw size={13} /> {busy === "sync" ? "Finishing…" : "Finish now"}</button>
            {/* TOUR4 — drop it instead, only while nothing was written (the server checks and records it) */}
            <button className="tn-link" disabled={!!busy} onClick={() => act({ action: "discardCorrection", correctionId: x.correctionId }, "discard:" + x.correctionId)}><X size={13} /> {busy === "discard:" + x.correctionId ? "Discarding…" : "Discard"}</button></p>
        ))}
        {!pending.length && cr && cr.n > 1 && cr.gate && !cr.gate.atomic && cr.gate.ackAt && (cr.status === "live" || cr.status === "suspended") && (
          <p className="tn-gate done" role="status"><CheckCircle2 size={14} /><span>Round {cr.n} confirmed the latest change at {fmtWhen(cr.gate.ackAt, { date: false })}.</span></p>
        )}
        {can && openTies.length > 0 && <p className="tn-muted"><Trophy size={14} /> Tie for {openTies.map((c) => ord(c.pos || 1)).filter((x, i, a) => a.indexOf(x) === i).join(" and ")}{openTies.length > 1 ? " across boards" : ""}. <button className="tn-link" onClick={() => setSheet({ kind: "playoff" })}>Record a playoff result</button></p>}
        {(v.officialLog?.length || 0) > 0 && <p className="tn-muted small">Official versions: {v.officialLog.map((x) => `v${x.version} ${x.kind}${x.reason ? ` (${x.reason})` : ""}`).join(" · ")}</p>}
      </section>

      <section className="tn-card">
        <div className="tn-card-head"><h3>Field <small>{active.length}{v.cfg.capacity ? ` / ${v.cfg.capacity}` : ""} {ciOn ? ` · ${v.counts.checkedIn} checked in` : ""}</small></h3>
          {can && !official && v.status !== "cancelled" && !(v.multi && (v.cur > 1 || (v.rounds[0] && (v.rounds[0].status === "complete" || v.rounds[0].status === "cancelled")))) && <button className="tn-btn ghost sm" onClick={() => setSheet({ kind: "add" })}><UserPlus size={15} /> Add golfer</button>}
        </div>
        {pre && can && active.length > 1 && !mt && (
          <div className="tn-draw">
            <span>{v.start?.summary || `Groups of ${v.cfg.groupSize}, ${v.cfg.teeInterval} min apart`}{v.start?.type === "shotgun" ? ` at ${fmtWhen(v.cfg.startsAt, { date: false })}` : ` from ${fmtWhen(v.cfg.startsAt, { date: false })}`}</span>
            <div className="tn-draw-row">
              <select aria-label="Pairings" value={pairing} onChange={(e) => setPairing(e.target.value as PairingMode)}>{(Object.keys(PAIRING_LABEL) as PairingMode[]).filter((m) => m !== "flight" || v.cfg.flights.length > 0).map((m) => <option key={m} value={m}>{PAIRING_LABEL[m]}</option>)}</select>
              <button className={`tn-btn ${!grouped && active.length ? "primary" : "ghost"} sm`} disabled={!!busy} onClick={() => act({ action: "drawGroups", order: pairing }, "drawGroups")}><Shuffle size={15} /> {busy === "drawGroups" ? "Drawing…" : grouped ? "Redraw" : "Draw groups"}</button>
            </div>
          </div>
        )}
        {active.length === 0 ? <p className="tn-empty">No entries yet.</p> : (
          // P14-J: once groups are drawn the field is its groups, collapsed; before that, one list of names
          v.groups.length === 0 ? <ul className="tn-roster">{byName.map(rosterRow)}</ul> : (<div className="tn-rgroups">
            {v.groups.map((g) => { const es = byName.filter((e) => e.group === g.group); return es.length > 0 && (
              <EventGroup key={g.group} id={g.group} name={`${mt ? "Match" : "Group"} ${g.group}`} note={g.teeTime ? fmtWhen(g.teeTime, { date: false }) : undefined} start={g.start ? startText(g.start) : null}
                count={es.length} checkedIn={ciOn ? es.filter((e) => e.checkedIn).length : null} open={groups.isOpen(g.group)} onToggle={() => groups.toggle(g.group)}>
                <ul className="tn-roster">{es.map(rosterRow)}</ul>
              </EventGroup>); })}
            {loose.length > 0 && <><h4 className="tn-sub">Not in a group</h4><ul className="tn-roster">{loose.map(rosterRow)}</ul></>}
          </div>)
        )}
        {waiting.length > 0 && !official && (
          <div className="tn-waitlist tn-wait">
            <h4 className="tn-sub">Waitlist <small>first in line first</small></h4>
            <ol>{(v.waitlist || waiting.map((w, i) => ({ pid: w.pid, name: w.name, pos: i + 1, hcpIndex: w.hcpIndex }))).map((w) => (
              <li key={w.pid}><span className="tn-wl-pos">{w.pos}</span><span className="tn-wl-name">{w.name}{w.hcpIndex != null ? <small>Index {fmtHcp(w.hcpIndex)}</small> : null}</span>
                {can && v.status !== "cancelled" && <button className="tn-btn ghost sm" disabled={!!busy} onClick={() => act({ action: "promote", pid: w.pid }, "promote:" + w.pid)}><ArrowUpToLine size={14} /> Admit</button>}</li>
            ))}</ol>
          </div>
        )}
      </section>

      {/* WS-T5 — match play seeding; manual pairing board; sharing + privacy */}
      {mt && pre && can && <BracketSetup v={v} act={act} busy={busy} />}
      {mt && can && !official && v.status !== "cancelled" && <label className="t5-consent t6-selfc"><input type="checkbox" checked={mt.rule.selfConcede !== false} disabled={!!busy} onChange={(e) => act({ action: "selfConcede", on: e.target.checked }, "selfConcede")} /><span>Golfers can concede their own match from their phone <small>Recorded in the history; they can withdraw it for 10 minutes. You can override any result from the bracket.</small></span></label>}{/* T6 */}
      {!mt && can && !official && v.status !== "cancelled" && v.groups.length > 0 && <PairingBoard v={v} act={act} busy={busy} startText={startText} />}
      {v.canManage && !!v.orgId && <ShareCard v={v} reload={reload} />}{/* COURSE-COMP: spectator link + clubhouse display are club features */}

      {!official && v.status !== "cancelled" && <section className="tn-card tn-share">
        <div><h3>Invite golfers</h3><p>Code <b className="tn-code">{v.code}</b> — golfers open GS2, choose Tournaments and enter it, or use the link.</p></div>
        <button className="tn-btn sm" data-testid="tn-invite" onClick={() => setInviting(true)}><Send size={15} /> Invite</button>
        <button className="tn-btn ghost sm" onClick={copy}>{copied ? <><Check size={15} /> Copied</> : <><Copy size={15} /> Copy link</>}</button>
        {inviting && <InviteSheet to={`#/t/${v.code}`} code={false} title={v.cfg.name || "Tournament"} text={`You're invited to ${v.cfg.name || "our tournament"} on GS2. Register here:`} caption="Scan to register" onClose={() => setInviting(false)} />}{/* P13-H */}
        <div className="tn-share-qr">
          <div className="qrwrap" role="img" aria-label="Registration QR code"><QRCodeSVG title="Registration QR code" value={link} size={132} bgColor="#ffffff" fgColor="#142640" level="M" marginSize={2} /></div>
          <QrShare value={link} title={`Register for ${v.cfg.name || "the tournament"}`} />
        </div>
      </section>}

      <section className="tn-card">
        <button className="tn-more" aria-expanded={showAudit} onClick={() => setShowAudit(!showAudit)}><History size={16} /> Event history <small>{plural((v.audit || []).length, "entry", "entries")} · every official action is recorded</small></button>
        {showAudit && (
          <ol className="tn-audit">
            {(v.audit || []).map((a) => (
              <li key={a.id}><time>{fmtWhen(a.at)}</time><b>{ACTION_LABEL[a.action] || a.action}</b><span>{auditDetail(a)}</span></li>
            ))}
          </ol>
        )}
      </section>

      {can && !official && v.status !== "cancelled" && (
        <div className="tn-foot-acts">
          {!!v.orgId && <button className="tn-link" onClick={() => setSheet({ kind: "duplicate" })}><Repeat size={15} /> Duplicate for another date</button>}{/* COURSE-COMP: club series only */}
          <button className="tn-link danger" onClick={() => setSheet({ kind: "cancel" })}><CircleSlash size={15} /> Cancel this tournament</button>
        </div>
      )}

      {can && <DeleteComp className="tn-link danger" name={v.cfg.name} comp={{ kind: "tournament", code: v.code, orgId: v.orgId || undefined }} onDeleted={onDeleted} />}

      {sheet?.kind === "suspend" && <ReasonSheet title="Suspend play" intro="Scoring pauses for every group until you resume. Golfers see the reason." confirm="Suspend play" onClose={() => setSheet(null)} onSubmit={(reason) => act({ action: "suspend", reason })} />}
      {sheet?.kind === "cancel" && <ReasonSheet title="Cancel tournament" danger intro="Registrations and any scores are kept, but no results will be published." confirm="Cancel tournament" onClose={() => setSheet(null)} onSubmit={(reason) => act({ action: "cancel", reason })} />}
      {sheet?.kind === "finalize" && unsettled && (
        <TnSheet title="Cards still open" onClose={() => setSheet(null)}>
          <p className="tn-sheet-intro">These golfers' cards are incomplete on the server. Wait for them to finish (or sync), or record them as No card and {settleAction === "completeRound" ? "close the round" : "publish the official results"}.</p>
          <ul className="tn-unsettled">{unsettled.map((u) => <li key={u.pid}><b>{u.name}</b><span>{u.missing.length === 1 ? `hole ${u.missing[0]}` : `${u.missing.length} holes: ${u.missing.slice(0, 6).join(", ")}${u.missing.length > 6 ? "…" : ""}`}</span></li>)}</ul>
          <div className="tn-sheet-acts">
            <button className="tn-btn ghost" onClick={() => setSheet(null)}>Wait</button>
            <button className="tn-btn primary" disabled={!!busy} onClick={async () => { const e = await act({ action: settleAction, ncIncomplete: true }); if (!e) setSheet(null); }}>{settleAction === "completeRound" ? "Record No card and close the round" : "Record No card and finalize"}</button>
          </div>
        </TnSheet>
      )}
      {sheet?.kind === "cancelRound" && <ReasonSheet title={`Cancel round ${v.cur}`} danger intro="The round's scores are kept but do not count. The tournament continues with the remaining rounds; the rule is stated on the official result." confirm="Cancel the round" onClose={() => setSheet(null)} onSubmit={(reason) => act({ action: "cancelRound", reason })} />}
      {sheet?.kind === "shortenRound" && <ShortenSheet v={v} onClose={() => setSheet(null)} act={act} />}
      {sheet?.kind === "shortEvent" && <ReasonSheet title="Finalize as a shortened event" intro={`Rounds not yet played are cancelled and the official result is decided over the rounds completed. This rule is printed on the result.`} confirm="Finalize shortened" onClose={() => setSheet(null)} onSubmit={(reason) => act({ action: "finalize", shorten: true, reason })} />}
      {sheet?.kind === "playoff" && <PlayoffSheet v={v} onClose={() => setSheet(null)} act={act} />}
      {sheet?.kind === "edit" && (
        <TnSheet title="Tournament details" onClose={() => setSheet(null)} wide>
          <TourSetup initial={v.cfg} locked={!pre} submitLabel="Save" onCancel={() => setSheet(null)}
            onSubmit={async (cfg: TourConfig) => { const patch: any = { ...cfg }; if (!pre) for (const k of ["course", "format", "allowance", "maxHcp", "flights", "tieBreak", "rounds", "cut", "laterRounds"]) delete patch[k]; const e = await act({ action: "config", patch }, "config"); if (!e) setSheet(null); return e; }} />
        </TnSheet>
      )}
      {sheet?.kind === "add" && <AddGolferSheet rules={v.eligibilityText || null} onClose={() => setSheet(null)} onAdd={(name, idx, reason) => act({ action: "addPlayer", name, hcpIndex: idx, opId: "ui:" + Math.random().toString(36).slice(2), ...(reason ? { override: true, reason } : {}) }, "add")} />}
      {sheet?.kind === "admit" && sheet.pid && <ReasonSheet title={`Admit ${sheet.name}`} intro={(v.waitlist || []).find((w) => w.pid === sheet.pid)?.pos === 1 ? `The field is full. Admitting ${sheet.name} raises the limit by one; nobody already in loses a place.` : `Golfers ahead of ${sheet.name} on the waitlist keep their place in line. If the field is full the limit rises by one.`} confirm="Admit to the field" onClose={() => setSheet(null)} onSubmit={(reason) => act({ action: "promote", pid: sheet.pid, reason })} />}
      {sheet?.kind === "duplicate" && <DuplicateSheet v={v} onClose={() => setSheet(null)} />}
      {sheet?.kind === "golfer" && sheet.entry && <GolferSheet v={v} e={sheet.entry} act={act} onClose={() => setSheet(null)} />}
    </div>
  );
}

function auditDetail(a: { action: string; detail: any }): string {
  const d = a.detail || {};
  const who = d.name ? d.name : "";
  switch (a.action) {
    case "correction": return `${who}${d.what === "playoff" ? `playoff: ${d.winner} won` : ""}${d.what === "score" ? `${d.round > 1 ? ` round ${d.round}` : ""} hole ${d.hole}: ${d.from ?? "–"} → ${d.to ?? "–"}${d.puttsTo !== undefined ? `, putts ${d.puttsFrom ?? "–"} → ${d.puttsTo ?? "–"}` : ""}` : d.what ? ` (${d.what})` : ""} — ${d.reason || ""} · official v${d.version}${d.completedBy === "system" ? " · finished automatically after an interruption" : ""}`; // TOUR4: completedBy
    case "entry-status": return `${who}: ${String(d.from).toUpperCase()} → ${String(d.to).toUpperCase()}${d.reason ? ` — ${d.reason}` : ""}`;
    case "penalty": return `${who}: +${d.strokes}${d.hole ? ` on ${d.hole}` : ""} — ${d.reason}`;
    case "suspended": case "cancelled": return d.reason || "";
    case "started": return `${plural(Number(d.field) || 0, "golfer")} · ${d.course || ""}${d.tee ? ` (${d.tee})` : ""} · ${d.method === "whs" ? "WHS course handicaps" : "index handicaps"} at ${d.allowance}%`;
    case "finalized": return `Official v${d.version}${d.nc ? ` · ${d.nc} no card` : ""}`;
    case "groups-drawn": return `${plural(Number(d.groups) || 0, "group")} · ${(PAIRING_LABEL as any)[d.order] || d.order}${d.seed ? ` (seed ${d.seed})` : ""}${d.start && d.start !== "tee" ? ` · ${d.start === "shotgun" ? "shotgun" : "two tees"}` : ""}`;
    case "cut": return `${d.rule || ""} · ${d.made} made, ${d.missed} missed`;
    case "round-started": return `Round ${d.round} · ${plural(Number(d.field) || 0, "golfer")} · ${d.course || ""}${d.tee ? ` (${d.tee})` : ""}`;
    case "round-complete": return `Round ${d.round}`;
    case "round-cancelled": case "round-shortened": return `Round ${d.round}${d.holes ? ` over ${d.holes} holes` : ""} — ${d.reason || ""}`;
    case "playoff": return `${d.pos > 1 ? `For ${ord(d.pos)}: ` : ""}${d.winner} won (${(d.order || []).join(", ")})`;
    case "event-shortened": return `Result over ${d.rounds} round${d.rounds === 1 ? "" : "s"} — ${d.reason || ""}`;
    case "moved": return `${who} → group ${d.group}`;
    case "swapped": return `${d.a} (group ${d.groupA}) ⇄ ${d.b} (group ${d.groupB})`;
    case "group-locked": case "group-unlocked": return `Group ${d.group}`;
    case "bracket-seeded": return `${plural(Number(d.field) || 0, "golfer")} · ${plural(Number(d.rounds) || 0, "round")}${d.byes ? ` · ${plural(Number(d.byes), "bye")}` : ""} · ${d.mode}${d.seed ? ` (seed ${d.seed})` : ""}`;
    case "match-decided": return `${d.winner} beat ${d.loser} — ${HOW_LABEL[d.how] || d.how}${d.holes ? ` at the ${ord(d.holes)}` : ""}${d.reason ? ` — ${d.reason}` : ""}`;
    case "match-decision-cleared": return `${d.winner} (${HOW_LABEL[d.how] || d.how}) — ${d.reason || ""}`;
    case "pairs-formed": return `${(d.pairs || []).length} pairs · ${d.mode}${d.seed ? ` (seed ${d.seed})` : ""}`; // T6
    case "golfer-conceded": return `${d.conceded} conceded to ${d.winner}${d.thru ? ` after ${d.thru} holes` : ""}`;
    case "concession-withdrawn": return `${d.name} withdrew the concession`;
    case "concession-overridden": return `${d.conceded} — ${d.action === "clearDecision" ? "result cleared" : "result changed"} by the committee`;
    case "golfer-concessions": return d.on ? "On" : "Off — the committee records concessions";
    case "team-round-official": return `Round ${d.round} · ${plural(Number(d.teams) || 0, "team")}`;
    case "match-round-complete": return `${d.name || `Round ${d.round}`} · through: ${(d.through || []).join(", ")}`;
    case "share-settings": return `Names: ${d.names === "full" ? "full" : d.names === "initials" ? "initials" : "with consent"} · display ${d.display ? "on" : "off"}`;
    case "name-consent": return d.on ? "Name shown" : "Name hidden";
    case "substituted": return `${d.out} → ${d.in}${d.group ? ` (group ${d.group})` : ""} — ${d.reason || ""}`;
    case "eligibility-override": return `${who} (${String(d.problem || "").replace(/-/g, " ")}) — ${d.reason || ""}`;
    case "promoted": return `${who}${d.manual ? " by the committee" : ""}${d.capacity ? ` · limit now ${d.capacity}` : ""}${d.reason ? ` — ${d.reason}` : ""}`;
    case "handicap": case "handicap-adjusted": return `${who}${d.reason ? ` — ${d.reason}` : ""}`;
    case "correction-discarded": return `${who} — hole ${d.hole}${d.round > 1 ? `, round ${d.round}` : ""}${d.to == null ? " (clear)" : ` to ${d.to}`}; nothing was changed`; // TOUR4
    default: return who;
  }
}

function AddGolferSheet({ onClose, onAdd, rules }: { onClose: () => void; onAdd: (name: string, idx: number | null, reason?: string) => Promise<string | null>; rules: string | null }) {
  const [name, setName] = useState(""); const [idx, setIdx] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [outside, setOutside] = useState(false); const [reason, setReason] = useState("");
  const go = async () => {
    setBusy(true); setErr("");
    const e = await onAdd(name.trim(), parseIndex(idx), outside ? reason.trim() : undefined);
    setBusy(false);
    if (!e) { onClose(); return; }
    if (/limit|needs a handicap index/.test(e) && !outside) { setOutside(true); setErr(""); return; }
    setErr(e);
  };
  return (
    <TnSheet title="Add a golfer" onClose={onClose}>
      <p className="tn-sheet-intro">For golfers registering at the desk. They play on their group's card; to score on their own phone they register with the code instead.{rules ? ` Entry rules: ${rules}.` : ""}</p>
      <label className="tn-field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></label>
      <label className="tn-field"><span>Handicap index</span><input inputMode="decimal" value={idx} onChange={(e) => { setIdx(e.target.value); setOutside(false); }} placeholder={rules ? "Required" : "Optional"} /></label>
      {outside && <>
        <p className="tn-err" role="alert">Outside this event's entry rules{rules ? ` (${rules})` : ""}. The committee can add them anyway — the reason goes in the event history.</p>
        <label className="tn-field"><span>Reason</span><input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Club captain's guest" /></label>
      </>}
      {err && <p className="tn-err" role="alert">{err}</p>}
      <div className="tn-sheet-acts"><button className="tn-btn ghost" onClick={onClose}>Back</button>
        <button className="tn-btn primary" disabled={busy || name.trim().length < 2 || (outside && !reason.trim())} onClick={go}>{outside ? "Add anyway" : "Add golfer"}</button></div>
    </TnSheet>
  );
}

// T3 — a golfer who can't play is replaced by another golfer in the same group and tee time (reason recorded).
function SubSheet({ v, e, act, onClose }: { v: TourView; e: TourEntryView; act: (b: Record<string, unknown>, k?: string) => Promise<string | null>; onClose: () => void }) {
  const [name, setName] = useState(""); const [idx, setIdx] = useState(""); const [outside, setOutside] = useState(false);
  return <ReasonSheet title={`Substitute for ${e.name}`} intro={`The new golfer takes ${e.name}'s place${e.group ? ` in group ${e.group}` : ""} and tee time. ${isPreStart(v.status) ? "" : "Allowed until they have a score. "}${e.name} leaves the field; their groupmates keep the card.`} confirm="Make the substitution" onClose={onClose}
    onSubmit={async (reason) => { const r = await act({ action: "substitute", pid: e.pid, name: name.trim(), hcpIndex: parseIndex(idx), reason, opId: "sub:" + Math.random().toString(36).slice(2), ...(outside ? { override: true } : {}) }); if (r && /limit|needs a handicap index/.test(r) && !outside) { setOutside(true); return "Outside the entry rules. Confirm again to substitute anyway (recorded with your reason)."; } return r; }}>
    <label className="tn-field"><span>Incoming golfer</span><input value={name} maxLength={40} onChange={(x) => setName(x.target.value)} /></label>
    <label className="tn-field"><span>Handicap index</span><input inputMode="decimal" value={idx} onChange={(x) => { setIdx(x.target.value); setOutside(false); }} placeholder="e.g. 12.4" /></label>
  </ReasonSheet>;
}

// T3 — run it again: same club, course, rules, rounds and series on a new date (entries never carry over).
function DuplicateSheet({ v, onClose }: { v: TourView; onClose: () => void }) {
  const next = (() => { const d = v.cfg.startsAt ? new Date(v.cfg.startsAt) : new Date(); const n = new Date(Math.max(Date.now(), d.getTime())); n.setDate(n.getDate() + 7); n.setHours(d.getHours(), d.getMinutes(), 0, 0); return n.getTime(); })();
  const toLocal = (ms: number) => { const d = new Date(ms); const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  const [name, setName] = useState(v.cfg.name); const [when, setWhen] = useState(toLocal(next)); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const go = async () => {
    const at = new Date(when).getTime(); if (!Number.isFinite(at)) { setErr("Choose a date and first tee time."); return; }
    setBusy(true); setErr("");
    const r = await duplicateTournament(v.orgId || "", v.code, { name: name.trim(), startsAt: at });
    setBusy(false);
    if (!r.ok || !r.code) { setErr(errText(r.error)); return; }
    // CTX9: a club copy is Course Management work; the event screen lists it personally only for an entrant
    onClose(); location.hash = eventHash("tournament", r.code, cmOrgOf(location.hash));
  };
  return <TnSheet title="Run it again" onClose={onClose}>
    <p className="tn-sheet-intro">A new draft with the same course, rules, rounds{v.cfg.flights.length ? ", flights" : ""}{v.series ? " and series" : ""}. Every round keeps its spacing from round 1. Entries, groups and results don't carry over.</p>
    <label className="tn-field"><span>Name</span><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
    <label className="tn-field"><span>Date and first tee time</span><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
    {err && <p className="tn-err" role="alert">{err}</p>}
    <div className="tn-sheet-acts"><button className="tn-btn ghost" onClick={onClose}>Back</button><button className="tn-btn primary" disabled={busy || !name.trim()} onClick={go}>{busy ? "Creating…" : "Create draft"}</button></div>
  </TnSheet>;
}

// P0-TOUR — correction ids for changes not yet confirmed by the server (per page session).
const CORR_IDS = new Map<string, string>();

function GolferSheet({ v, e, act, onClose }: { v: TourView; e: TourEntryView; act: (b: Record<string, unknown>, k?: string, onFail?: (r: any) => void) => Promise<string | null>; onClose: () => void }) {
  const pre = isPreStart(v.status), official = isOfficial(v.status);
  const [mode, setMode] = useState<"menu" | "status" | "penalty" | "hcp" | "correct" | "move" | "sub">("menu");
  const [status, setStatus] = useState<"active" | "wd" | "dq" | "nc">(e.status === "active" ? "wd" : "active");
  const [strokes, setStrokes] = useState("2"); const [hole, setHole] = useState(""); const [idx, setIdx] = useState(e.hcpIndex == null ? "" : String(e.hcpIndex)); const [grp, setGrp] = useState(e.group || "1");
  const [rnd, setRnd] = useState(String(v.cur || 1));
  // SV2 — putts in a committee correction: "" = keep as recorded, "clear" = not recorded, "0".."10" = set.
  const [putts, setPutts] = useState("");
  const [svFix, setSvFix] = useState<{ strokes: number; putts: number } | null>(null);
  const puttsBody = (): Record<string, unknown> => putts === "" ? {} : { putts: putts === "clear" ? null : Number(putts) };
  const holes = (v.frozen?.course || v.cfg.course)?.holeNums || [];
  const groups = Math.max(1, ...v.groups.map((g) => Number(g.group)));
  const done = (x: string | null) => { if (!x) onClose(); return x; };
  // P0-TOUR — one correction id per intended change, reused on every retry of it (a lost response, an interrupted
  // save, the sheet closed and reopened, or a reload while the server still lists it as unfinished): it is never
  // published twice. A different change gets a new id.
  const correctionId = (round: number, h: number, to: number, pt: string) => {
    const p = pt === "" ? (v.pendingCorrections || []).find((x) => x.pid === e.pid && x.round === round && x.hole === h && x.to === to) : null;
    if (p) return p.correctionId;
    const key = `${v.code}|${e.pid}|${round}|${h}|${to}|${pt}`;   // SV2 — a different putts value is a different change
    let id = CORR_IDS.get(key);
    if (!id) { id = "cor_" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36); CORR_IDS.set(key, id); }
    return id;
  };
  if (mode === "status") return <ReasonSheet title={`Status — ${e.name}`} danger={status === "dq"} intro="Withdrawn, disqualified and no-card golfers leave the standings; their scores are kept." confirm="Save status" onClose={onClose} onSubmit={(reason) => act({ action: "status", pid: e.pid, status, reason }).then(done)}>
    <Seg label="Status" value={status} onChange={setStatus} options={[{ id: "active", label: "Playing" }, { id: "wd", label: "WD" }, { id: "dq", label: "DQ" }, { id: "nc", label: "No card" }]} />
  </ReasonSheet>;
  if (mode === "penalty") return <ReasonSheet title={`Penalty — ${e.name}`} intro="Added to the total as a committee adjustment — the golfer's card is not changed." confirm="Add penalty" onClose={onClose} onSubmit={(reason) => act({ action: "penalty", pid: e.pid, strokes: Number(strokes), hole: hole || null, reason }).then(done)}>
    <div className="tn-row2"><label className="tn-field"><span>Strokes</span><select value={strokes} onChange={(x) => setStrokes(x.target.value)}>{[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select></label>
      <label className="tn-field"><span>Hole</span><select value={hole} onChange={(x) => setHole(x.target.value)}><option value="">Not hole-specific</option>{holes.map((n) => <option key={n} value={n}>{n}</option>)}</select></label></div>
  </ReasonSheet>;
  if (mode === "correct") return <ReasonSheet title={`Correct a score — ${e.name}`} intro="Publishes a new official version. The change, its reason and who made it are recorded." confirm="Publish correction" onClose={onClose} onSubmit={(reason) => { const h = Number(hole || holes[0]); const id = correctionId(Number(rnd), h, Number(strokes), putts); setSvFix(null); return act({ action: "correct", correctionId: id, pid: e.pid, round: Number(rnd), hole: h, strokes: Number(strokes), ...puttsBody(), reason }, "correct", (r) => { if (r?.error === "strokes-below-putts" && typeof r.strokes === "number" && typeof r.putts === "number") setSvFix({ strokes: r.strokes, putts: r.putts }); }).then((x) => { if (!x) for (const [k, val] of CORR_IDS) if (val === id) CORR_IDS.delete(k); return done(x); }); }}>
    {v.multi && <label className="tn-field"><span>Round</span><select value={rnd} onChange={(x) => setRnd(x.target.value)}>{v.rounds.filter((x) => x.status !== "scheduled").map((x) => <option key={x.n} value={x.n}>Round {x.n}</option>)}</select></label>}
    <div className="tn-row2"><label className="tn-field"><span>Hole</span><select value={hole || String(holes[0])} onChange={(x) => setHole(x.target.value)}>{holes.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
      <label className="tn-field"><span>Strokes</span><input inputMode="numeric" value={strokes} onChange={(x) => { setStrokes(x.target.value); setSvFix(null); }} /></label></div>
    {/* SV2 — the putts in the same audited correction (the API validates strokes and putts together). */}
    <label className="tn-field"><span>Putts</span><select value={putts} aria-label="Putts" onChange={(x) => { setPutts(x.target.value); setSvFix(null); }}>
      <option value="">Keep as recorded</option><option value="clear">Not recorded (clear)</option>
      {Array.from({ length: 11 }, (_, n) => n).map((n) => <option key={n} value={String(n)} disabled={Number(strokes) >= 1 && n > Number(strokes)}>{n}</option>)}
    </select></label>
    {svFix && <div className="tn-gate sv2-tn-fix" role="status"><span>Correct the putts with the strokes:</span>
      <span className="sv2-tn-acts"><button type="button" className="tn-btn ghost" onClick={() => { setPutts(String(svFix.strokes)); setSvFix(null); }}>Set putts to {svFix.strokes}</button>
        <button type="button" className="tn-btn ghost" onClick={() => { setPutts("clear"); setSvFix(null); }}>Clear putts</button></span></div>}
  </ReasonSheet>;
  if (mode === "hcp") {
    if (pre) return <TnSheet title={`Handicap — ${e.name}`} onClose={onClose}><label className="tn-field"><span>Handicap index</span><input inputMode="decimal" value={idx} onChange={(x) => setIdx(x.target.value)} /></label>
      <div className="tn-sheet-acts"><button className="tn-btn ghost" onClick={onClose}>Back</button><button className="tn-btn primary" onClick={() => act({ action: "setHcp", pid: e.pid, hcpIndex: parseIndex(idx) }).then(done)}>Save</button></div></TnSheet>;
    return <ReasonSheet title={`Adjust handicap — ${e.name}`} intro="Handicaps were locked at the start. This adjustment is recorded with your reason." confirm="Adjust" onClose={onClose} onSubmit={(reason) => act({ action: "setHcp", pid: e.pid, hcpIndex: parseIndex(idx), reason }).then(done)}>
      <label className="tn-field"><span>Handicap index</span><input inputMode="decimal" value={idx} onChange={(x) => setIdx(x.target.value)} /></label></ReasonSheet>;
  }
  if (mode === "sub") return <SubSheet v={v} e={e} act={act} onClose={onClose} />;
  if (mode === "move") return <TnSheet title={`Move ${e.name}`} onClose={onClose}>
    <label className="tn-field"><span>Group</span><select value={grp} onChange={(x) => setGrp(x.target.value)}>{Array.from({ length: groups + 1 }, (_, i) => String(i + 1)).map((g) => <option key={g} value={g}>Group {g}{Number(g) > groups ? " (new)" : ""}</option>)}</select></label>
    <div className="tn-sheet-acts"><button className="tn-btn ghost" onClick={onClose}>Back</button><button className="tn-btn primary" onClick={() => act({ action: "move", pid: e.pid, group: grp }).then(done)}>Move</button></div></TnSheet>;
  return (
    <TnSheet title={e.name} onClose={onClose}>
      <p className="tn-sheet-intro">{[e.kind === "guest" ? "Guest" : e.kind === "staff" ? "Added by staff" : "GS2 account", e.group ? `Group ${e.group}` : "No group yet", `Index ${e.hcpIndex == null ? "—" : fmtHcp(e.hcpIndex)} (${HCP_SOURCE_LABEL[(e.hcpSource || "self") as HcpSource].toLowerCase()}) · plays ${fmtHcp(e.playingHcp)}`, e.status !== "active" ? `${e.status.toUpperCase()}${e.reason ? ` — ${e.reason}` : ""}` : null].filter(Boolean).join(" · ")}</p>
      {e.penalties.length > 0 && <ul className="tn-pens">{e.penalties.map((p) => <li key={p.id}><span>+{p.strokes}{p.hole ? ` on ${p.hole}` : ""} — {p.reason}</span>{!official && <button className="tn-link" onClick={() => act({ action: "removePenalty", pid: e.pid, penaltyId: p.id, reason: "Penalty rescinded" }).then(done)}>Remove</button>}</li>)}</ul>}
      <div className="tn-menu">
        {!official && <button onClick={() => setMode("hcp")}><Pencil size={16} /> {pre ? "Set handicap index" : "Adjust handicap"}</button>}
        {!official && <button onClick={() => setMode("move")}><Shuffle size={16} /> Move to another group</button>}
        {e.status === "active" && !official && (pre || (v.cur === 1 && (v.rounds?.[0]?.status === "live" || v.rounds?.[0]?.status === "suspended") && !(e.thru))) && <button onClick={() => setMode("sub")}><UserRoundCog size={16} /> Substitute another golfer</button>}
        {!pre && <button onClick={() => setMode("penalty")}><ShieldAlert size={16} /> Add penalty strokes</button>}
        {!pre && <button onClick={() => setMode("status")}><CircleSlash size={16} /> {e.status === "active" ? "Withdraw / disqualify / no card" : "Change status"}</button>}
        {official && <button onClick={() => setMode("correct")}><Pencil size={16} /> Correct a score</button>}
        {pre && <button className="danger" onClick={() => act({ action: "remove", pid: e.pid }).then(done)}><CircleSlash size={16} /> Remove from the field</button>}
      </div>
    </TnSheet>
  );
}

function ShortenSheet({ v, onClose, act }: { v: TourView; onClose: () => void; act: (b: Record<string, unknown>, k?: string) => Promise<string | null> }) {
  const total = v.rounds?.[v.cur - 1]?.course?.holes || (v.frozen?.course || v.cfg.course)?.holeNums.length || 18;
  const [holes, setHoles] = useState(String(Math.min(9, total - 1)));
  return <ReasonSheet title={`Count fewer holes${v.multi ? ` in round ${v.cur}` : ""}`} intro="Weather or darkness: the round is decided over the first holes of play only. Scores on later holes stay on the cards but don't count. The rule is printed on the official result." confirm="Shorten the round" onClose={onClose} onSubmit={(reason) => act({ action: "shortenRound", holes: Number(holes), reason })}>
    <label className="tn-field"><span>Holes that count</span><select value={holes} onChange={(e) => setHoles(e.target.value)}>{Array.from({ length: total - 1 }, (_, i) => i + 1).reverse().map((n) => <option key={n} value={n}>Holes 1-{n}</option>)}</select></label>
  </ReasonSheet>;
}

function PlayoffSheet({ v, onClose, act }: { v: TourView; onClose: () => void; act: (b: Record<string, unknown>, k?: string) => Promise<string | null> }) {
  const cands = v.playoffCandidates || [];
  const [ix, setIx] = useState(0);
  const c = cands[ix];
  const name = (pid: string) => (v.roster || []).find((e) => e.pid === pid)?.name || pid;
  const [winner, setWinner] = useState(c?.pids[0] || "");
  const [method, setMethod] = useState<Playoff["method"]>("sudden-death");
  const [detail, setDetail] = useState("");
  if (!c) return null;
  const order = [winner, ...c.pids.filter((p) => p !== winner)];
  const official = isOfficial(v.status);
  const submit = (reason: string) => act({ action: "playoff", competition: c.competition, flight: c.flight, pos: c.pos || 1, order, method, detail, reason });
  const pos = c.pos || 1;
  return <ReasonSheet title="Record a playoff" intro={`${c.pids.map(name).join(", ")} tied for ${ord(pos)} (${c.competition}${c.flight ? `, ${c.flight}` : ""}). The winner takes ${ord(pos)} on the ${official ? "official board as a new official version" : "board when results are finalized"}; the others share ${ord(pos + 1)}.`} confirm="Record result" onClose={onClose} onSubmit={submit}>
    {cands.length > 1 && <label className="tn-field"><span>Tie</span><select value={ix} onChange={(e) => { setIx(Number(e.target.value)); setWinner(cands[Number(e.target.value)].pids[0]); }}>{cands.map((x, i) => <option key={i} value={i}>{ord(x.pos || 1)} · {x.competition}{x.flight ? ` · ${x.flight}` : ""}</option>)}</select></label>}
    <label className="tn-field"><span>Winner</span><select value={winner} onChange={(e) => setWinner(e.target.value)}>{c.pids.map((p) => <option key={p} value={p}>{name(p)}</option>)}</select></label>
    <label className="tn-field"><span>How it was decided</span><select value={method} onChange={(e) => setMethod(e.target.value as Playoff["method"])}>{(Object.keys(PLAYOFF_METHOD_LABEL) as Playoff["method"][]).map((m) => <option key={m} value={m}>{PLAYOFF_METHOD_LABEL[m]}</option>)}</select></label>
    <label className="tn-field"><span>Detail</span><input value={detail} maxLength={200} onChange={(e) => setDetail(e.target.value)} placeholder="e.g. won with a par on the 2nd extra hole (18)" /></label>
  </ReasonSheet>;
}
