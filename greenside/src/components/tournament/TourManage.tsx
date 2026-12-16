// Organizer view of one tournament: the next lifecycle step, the field (check-in, groups, WD/DQ/NC, penalties,
// handicaps), pairings + tee times, sharing, and the audit history. Every action goes to the server, which
// re-checks the staff role live; this screen only shows what the role allows.
import { useState } from "react";
import { Play, Pause, CheckCircle2, CircleSlash, Shuffle, UserPlus, Copy, Check, History, Pencil, ShieldAlert, ClipboardCheck, Send, Lock, ListOrdered } from "lucide-react";
import { tourAdmin, errText, fmtWhen, type TourView, type TourEntryView } from "../../lib/tournamentApi";
import { isPreStart, isOfficial, type TourConfig } from "../../lib/tournament";
import { TnSheet, ReasonSheet, Seg } from "./TourPrimitives";
import TourSetup from "./TourSetup";

type Busy = string | null;
const ACTION_LABEL: Record<string, string> = {
  created: "Created", config: "Details edited", published: "Published", openRegistration: "Registration opened", closeRegistration: "Registration closed",
  registered: "Registered", "late-entry": "Late entry", withdrew: "Withdrew", removed: "Removed", promoted: "Promoted from waitlist",
  "groups-drawn": "Groups drawn", moved: "Moved group", "tee-time": "Tee time changed", "checked-in": "Checked in", "self-checkin": "Checked in (self)", "check-in-cleared": "Check-in cleared",
  started: "Started — rules frozen", suspended: "Suspended", resumed: "Resumed", "entry-status": "Status changed", penalty: "Penalty", "penalty-removed": "Penalty removed",
  handicap: "Handicap set", "handicap-adjusted": "Handicap adjusted", "no-card": "No card", finalized: "Finalized", correction: "Correction", cancelled: "Cancelled",
};

export default function TourManage({ v, reload }: { v: TourView; reload: () => Promise<void> }) {
  const orgId = v.orgId || "";
  const [busy, setBusy] = useState<Busy>(null);
  const [msg, setMsg] = useState("");
  const [sheet, setSheet] = useState<null | { kind: "suspend" | "cancel" | "finalize" | "edit" | "add" | "golfer"; entry?: TourEntryView }>(null);
  const [unsettled, setUnsettled] = useState<{ pid: string; name: string; missing: number[] }[] | null>(null);
  const [copied, setCopied] = useState(false);
  const [showAudit, setShowAudit] = useState(false);
  const can = !!v.canManage;
  const pre = isPreStart(v.status), official = isOfficial(v.status);

  const act = async (body: Record<string, unknown>, key = String(body.action)): Promise<string | null> => {
    setBusy(key); setMsg("");
    const r = await tourAdmin(orgId, v.code, body);
    setBusy(null);
    if (!r.ok) {
      if (r.error === "unsettled") { setUnsettled(r.unsettled || []); setSheet({ kind: "finalize" }); return null; }
      const m = r.error === "incomplete" ? (r.problems || []).join(" · ") : errText(r.error);
      setMsg(m); return m;
    }
    await reload(); return null;
  };
  const link = `${location.origin}/#/t/${v.code}`;
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* */ } };
  const roster = v.roster || [];
  const active = roster.filter((e) => !e.wait && !(e.status === "wd" && pre));
  const waiting = roster.filter((e) => e.wait);
  const grouped = active.filter((e) => e.group).length;

  const step = (() => {
    const B = (label: string, icon: JSX.Element, onClick: () => void, cls = "primary", key?: string) => <button key={label} className={"tn-btn " + cls} disabled={!can || !!busy} onClick={onClick}>{icon}{busy === key ? "Working…" : label}</button>;
    switch (v.status) {
      case "draft": return { title: "Draft — only staff can see it", body: "Publish to open registration. Golfers join with the code or link.", acts: [B("Publish and open registration", <Send size={16} />, () => act({ action: "publish" }), "primary", "publish"), B("Edit details", <Pencil size={16} />, () => setSheet({ kind: "edit" }), "ghost")] };
      case "published": return { title: "Published — registration not open", body: "Open registration, or start when the field is set.", acts: [B("Open registration", <ClipboardCheck size={16} />, () => act({ action: "openRegistration" }), "primary", "openRegistration"), B("Start tournament", <Play size={16} />, () => act({ action: "start" }), "ghost", "start"), B("Edit details", <Pencil size={16} />, () => setSheet({ kind: "edit" }), "ghost")] };
      case "registration": return { title: `Registration open · ${v.counts.entered} entered${v.counts.waitlist ? ` · ${v.counts.waitlist} waiting` : ""}`,
        body: !active.length ? "Share the code or link below — entries appear here as golfers join. You can also add golfers at the desk." : grouped < active.length ? "Draw groups when the field is set — tee times follow your first tee and interval. Starting seats anyone still unplaced." : "Groups are drawn. Start the tournament at the first tee — this locks the rules and handicaps.",
        acts: [B("Start tournament", <Play size={16} />, () => act({ action: "start" }), grouped >= active.length && active.length ? "primary" : "ghost", "start"), B("Close registration", <Lock size={16} />, () => act({ action: "closeRegistration" }), "ghost", "closeRegistration"), B("Edit details", <Pencil size={16} />, () => setSheet({ kind: "edit" }), "ghost")] };
      case "in_progress": case "resumed": return { title: v.status === "resumed" ? "Play resumed" : "In progress", body: `Scores flow live from every group. ${v.unsettled?.length ? `${v.unsettled.length} card${v.unsettled.length > 1 ? "s" : ""} still open.` : "All cards complete — ready to finalize."}`,
        acts: [B("Finalize results", <CheckCircle2 size={16} />, () => act({ action: "finalize" }), v.unsettled?.length ? "ghost" : "primary", "finalize"), B("Suspend play", <Pause size={16} />, () => setSheet({ kind: "suspend" }), "ghost")] };
      case "suspended": return { title: "Play suspended", body: `${v.suspended?.reason || ""} — scoring is paused for everyone until you resume.`, acts: [B("Resume play", <Play size={16} />, () => act({ action: "resume" }), "primary", "resume"), B("Finalize results", <CheckCircle2 size={16} />, () => act({ action: "finalize" }), "ghost", "finalize")] };
      case "finalized": case "corrected": return { title: v.status === "corrected" ? `Official — corrected (v${v.official?.version})` : "Official results published", body: "Results are locked. Corrections need a reason, publish a new official version and are kept in the history.", acts: [] };
      case "cancelled": return { title: "Cancelled", body: v.cancelled?.reason || "", acts: [] };
    }
  })();

  return (
    <div className="tn-manage">
      <section className={"tn-card tn-step-card st-" + v.status}>
        <h3>{step.title}</h3>
        <p>{step.body}</p>
        {step.acts.length > 0 && <div className="tn-acts">{step.acts}</div>}
        {msg && <p className="tn-err" role="alert">{msg}</p>}
      </section>

      <section className="tn-card">
        <div className="tn-card-head"><h3>Field <small>{active.length}{v.cfg.capacity ? ` / ${v.cfg.capacity}` : ""} · {v.counts.checkedIn} checked in</small></h3>
          {can && !official && v.status !== "cancelled" && <button className="tn-btn ghost sm" onClick={() => setSheet({ kind: "add" })}><UserPlus size={15} /> Add golfer</button>}
        </div>
        {pre && can && active.length > 1 && (
          <div className="tn-draw">
            <span>Groups of {v.cfg.groupSize}, {v.cfg.teeInterval} min apart from {fmtWhen(v.cfg.startsAt, { date: false })}</span>
            <button className="tn-btn ghost sm" disabled={!!busy} onClick={() => act({ action: "drawGroups", order: "registration" })}><Shuffle size={15} /> {grouped ? "Redraw" : "Draw groups"}</button>
            <button className="tn-btn ghost sm" disabled={!!busy} onClick={() => act({ action: "drawGroups", order: "handicap" })}><ListOrdered size={15} /> By handicap</button>
          </div>
        )}
        {active.length === 0 ? <p className="tn-empty">No entries yet.</p> : (
          <ul className="tn-roster">
            {[...active].sort((a, b) => (Number(a.group || 999) - Number(b.group || 999)) || a.name.localeCompare(b.name)).map((e) => (
              <li key={e.pid} className={e.status !== "active" ? "out" : ""}>
                <button className="tn-ro-main" onClick={() => setSheet({ kind: "golfer", entry: e })} aria-label={`Manage ${e.name}`}>
                  <span className="tn-ro-name"><b>{e.name}</b><small>{[e.kind === "guest" ? "Guest" : e.kind === "staff" ? "Desk entry" : null, e.hcpIndex != null ? `Index ${e.hcpIndex}` : "No index", pre ? null : `Plays ${e.playingHcp}`, e.flight].filter(Boolean).join(" · ")}</small></span>
                  <span className="tn-ro-grp">{e.group ? `Grp ${e.group}` : "—"}</span>
                  <span className={"tn-ro-st st-" + e.status}>{e.status === "active" ? (pre ? "" : `${e.thru || 0}/${(v.frozen?.course || v.cfg.course)?.holeNums.length || 18}`) : e.status.toUpperCase()}{e.penalties.length ? <i>+{e.penalties.reduce((a, p) => a + p.strokes, 0)}</i> : null}</span>
                </button>
                {!official && v.status !== "cancelled" && <button className={"tn-ci" + (e.checkedIn ? " on" : "")} disabled={!v.canBoard || !!busy || e.status !== "active"} aria-pressed={e.checkedIn} aria-label={`${e.checkedIn ? "Checked in" : "Check in"} ${e.name}`} onClick={() => act({ action: "checkin", pid: e.pid, on: !e.checkedIn }, "ci:" + e.pid)}>
                  <Check size={15} /><span>{e.checkedIn ? "In" : "Check in"}</span>
                </button>}
              </li>
            ))}
          </ul>
        )}
        {waiting.length > 0 && !official && <p className="tn-wait">Waitlist (first in line first): {waiting.map((w) => w.name).join(", ")}</p>}
      </section>

      {!official && v.status !== "cancelled" && <section className="tn-card tn-share">
        <div><h3>Invite golfers</h3><p>Code <b className="tn-code">{v.code}</b> — golfers open GS2, choose Tournaments and enter it, or use the link.</p></div>
        <button className="tn-btn ghost sm" onClick={copy}>{copied ? <><Check size={15} /> Copied</> : <><Copy size={15} /> Copy link</>}</button>
      </section>}

      <section className="tn-card">
        <button className="tn-more" aria-expanded={showAudit} onClick={() => setShowAudit(!showAudit)}><History size={16} /> Event history <small>{(v.audit || []).length} entries · every official action is recorded</small></button>
        {showAudit && (
          <ol className="tn-audit">
            {(v.audit || []).map((a) => (
              <li key={a.id}><time>{fmtWhen(a.at)}</time><b>{ACTION_LABEL[a.action] || a.action}</b><span>{auditDetail(a)}</span></li>
            ))}
          </ol>
        )}
      </section>

      {can && !official && v.status !== "cancelled" && (
        <button className="tn-link danger" onClick={() => setSheet({ kind: "cancel" })}><CircleSlash size={15} /> Cancel this tournament</button>
      )}

      {sheet?.kind === "suspend" && <ReasonSheet title="Suspend play" intro="Scoring pauses for every group until you resume. Golfers see the reason." confirm="Suspend play" onClose={() => setSheet(null)} onSubmit={(reason) => act({ action: "suspend", reason })} />}
      {sheet?.kind === "cancel" && <ReasonSheet title="Cancel tournament" danger intro="Registrations and any scores are kept, but no results will be published." confirm="Cancel tournament" onClose={() => setSheet(null)} onSubmit={(reason) => act({ action: "cancel", reason })} />}
      {sheet?.kind === "finalize" && unsettled && (
        <TnSheet title="Cards still open" onClose={() => setSheet(null)}>
          <p className="tn-sheet-intro">These golfers' cards are incomplete on the server. Wait for them to finish (or sync), or record them as No card and publish the official results.</p>
          <ul className="tn-unsettled">{unsettled.map((u) => <li key={u.pid}><b>{u.name}</b><span>{u.missing.length === 1 ? `hole ${u.missing[0]}` : `${u.missing.length} holes: ${u.missing.slice(0, 6).join(", ")}${u.missing.length > 6 ? "…" : ""}`}</span></li>)}</ul>
          <div className="tn-sheet-acts">
            <button className="tn-btn ghost" onClick={() => setSheet(null)}>Wait</button>
            <button className="tn-btn primary" disabled={!!busy} onClick={async () => { const e = await act({ action: "finalize", ncIncomplete: true }); if (!e) setSheet(null); }}>Record No card and finalize</button>
          </div>
        </TnSheet>
      )}
      {sheet?.kind === "edit" && (
        <TnSheet title="Tournament details" onClose={() => setSheet(null)} wide>
          <TourSetup initial={v.cfg} locked={!pre} submitLabel="Save" onCancel={() => setSheet(null)}
            onSubmit={async (cfg: TourConfig) => { const patch: any = { ...cfg }; if (!pre) for (const k of ["course", "format", "allowance", "maxHcp", "flights", "tieBreak"]) delete patch[k]; const e = await act({ action: "config", patch }, "config"); if (!e) setSheet(null); return e; }} />
        </TnSheet>
      )}
      {sheet?.kind === "add" && <AddGolferSheet onClose={() => setSheet(null)} onAdd={(name, idx) => act({ action: "addPlayer", name, hcpIndex: idx, opId: "ui:" + Math.random().toString(36).slice(2) }, "add")} />}
      {sheet?.kind === "golfer" && sheet.entry && <GolferSheet v={v} e={sheet.entry} act={act} onClose={() => setSheet(null)} />}
    </div>
  );
}

function auditDetail(a: { action: string; detail: any }): string {
  const d = a.detail || {};
  const who = d.name ? d.name : "";
  switch (a.action) {
    case "correction": return `${who}${d.what === "score" ? ` hole ${d.hole}: ${d.from ?? "–"} → ${d.to ?? "–"}` : d.what ? ` (${d.what})` : ""} — ${d.reason || ""} · official v${d.version}`;
    case "entry-status": return `${who}: ${String(d.from).toUpperCase()} → ${String(d.to).toUpperCase()}${d.reason ? ` — ${d.reason}` : ""}`;
    case "penalty": return `${who}: +${d.strokes}${d.hole ? ` on ${d.hole}` : ""} — ${d.reason}`;
    case "suspended": case "cancelled": return d.reason || "";
    case "started": return `${d.field} golfers · ${d.course || ""}${d.tee ? ` (${d.tee})` : ""} · ${d.method === "whs" ? "WHS course handicaps" : "index handicaps"} at ${d.allowance}%`;
    case "finalized": return `Official v${d.version}${d.nc ? ` · ${d.nc} no card` : ""}`;
    case "groups-drawn": return `${d.groups} groups by ${d.order}`;
    case "moved": return `${who} → group ${d.group}`;
    case "handicap": case "handicap-adjusted": return `${who}${d.reason ? ` — ${d.reason}` : ""}`;
    default: return who;
  }
}

function AddGolferSheet({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string, idx: number | null) => Promise<string | null> }) {
  const [name, setName] = useState(""); const [idx, setIdx] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <TnSheet title="Add a golfer" onClose={onClose}>
      <p className="tn-sheet-intro">For golfers registering at the desk. They play on their group's card; to score on their own phone they register with the code instead.</p>
      <label className="tn-field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></label>
      <label className="tn-field"><span>Handicap index</span><input inputMode="decimal" value={idx} onChange={(e) => setIdx(e.target.value)} placeholder="Optional" /></label>
      {err && <p className="tn-err" role="alert">{err}</p>}
      <div className="tn-sheet-acts"><button className="tn-btn ghost" onClick={onClose}>Back</button>
        <button className="tn-btn primary" disabled={busy || name.trim().length < 2} onClick={async () => { setBusy(true); const e = await onAdd(name.trim(), idx.trim() === "" ? null : Number(idx)); setBusy(false); if (e) setErr(e); else onClose(); }}>Add golfer</button></div>
    </TnSheet>
  );
}

function GolferSheet({ v, e, act, onClose }: { v: TourView; e: TourEntryView; act: (b: Record<string, unknown>, k?: string) => Promise<string | null>; onClose: () => void }) {
  const pre = isPreStart(v.status), official = isOfficial(v.status);
  const [mode, setMode] = useState<"menu" | "status" | "penalty" | "hcp" | "correct" | "move">("menu");
  const [status, setStatus] = useState<"active" | "wd" | "dq" | "nc">(e.status === "active" ? "wd" : "active");
  const [strokes, setStrokes] = useState("2"); const [hole, setHole] = useState(""); const [idx, setIdx] = useState(e.hcpIndex == null ? "" : String(e.hcpIndex)); const [grp, setGrp] = useState(e.group || "1");
  const holes = (v.frozen?.course || v.cfg.course)?.holeNums || [];
  const groups = Math.max(1, ...v.groups.map((g) => Number(g.group)));
  const done = (x: string | null) => { if (!x) onClose(); return x; };
  if (mode === "status") return <ReasonSheet title={`Status — ${e.name}`} danger={status === "dq"} intro="Withdrawn, disqualified and no-card golfers leave the standings; their scores are kept." confirm="Save status" onClose={onClose} onSubmit={(reason) => act({ action: "status", pid: e.pid, status, reason }).then(done)}>
    <Seg label="Status" value={status} onChange={setStatus} options={[{ id: "active", label: "Playing" }, { id: "wd", label: "WD" }, { id: "dq", label: "DQ" }, { id: "nc", label: "No card" }]} />
  </ReasonSheet>;
  if (mode === "penalty") return <ReasonSheet title={`Penalty — ${e.name}`} intro="Added to the total as a committee adjustment — the golfer's card is not changed." confirm="Add penalty" onClose={onClose} onSubmit={(reason) => act({ action: "penalty", pid: e.pid, strokes: Number(strokes), hole: hole || null, reason }).then(done)}>
    <div className="tn-row2"><label className="tn-field"><span>Strokes</span><select value={strokes} onChange={(x) => setStrokes(x.target.value)}>{[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select></label>
      <label className="tn-field"><span>Hole</span><select value={hole} onChange={(x) => setHole(x.target.value)}><option value="">Not hole-specific</option>{holes.map((n) => <option key={n} value={n}>{n}</option>)}</select></label></div>
  </ReasonSheet>;
  if (mode === "correct") return <ReasonSheet title={`Correct a score — ${e.name}`} intro="Publishes a new official version. The change, its reason and who made it are recorded." confirm="Publish correction" onClose={onClose} onSubmit={(reason) => act({ action: "correct", pid: e.pid, hole: Number(hole || holes[0]), strokes: Number(strokes), reason }).then(done)}>
    <div className="tn-row2"><label className="tn-field"><span>Hole</span><select value={hole || String(holes[0])} onChange={(x) => setHole(x.target.value)}>{holes.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
      <label className="tn-field"><span>Strokes</span><input inputMode="numeric" value={strokes} onChange={(x) => setStrokes(x.target.value)} /></label></div>
  </ReasonSheet>;
  if (mode === "hcp") {
    if (pre) return <TnSheet title={`Handicap — ${e.name}`} onClose={onClose}><label className="tn-field"><span>Handicap index</span><input inputMode="decimal" value={idx} onChange={(x) => setIdx(x.target.value)} /></label>
      <div className="tn-sheet-acts"><button className="tn-btn ghost" onClick={onClose}>Back</button><button className="tn-btn primary" onClick={() => act({ action: "setHcp", pid: e.pid, hcpIndex: idx === "" ? null : Number(idx) }).then(done)}>Save</button></div></TnSheet>;
    return <ReasonSheet title={`Adjust handicap — ${e.name}`} intro="Handicaps were locked at the start. This adjustment is recorded with your reason." confirm="Adjust" onClose={onClose} onSubmit={(reason) => act({ action: "setHcp", pid: e.pid, hcpIndex: idx === "" ? null : Number(idx), reason }).then(done)}>
      <label className="tn-field"><span>Handicap index</span><input inputMode="decimal" value={idx} onChange={(x) => setIdx(x.target.value)} /></label></ReasonSheet>;
  }
  if (mode === "move") return <TnSheet title={`Move ${e.name}`} onClose={onClose}>
    <label className="tn-field"><span>Group</span><select value={grp} onChange={(x) => setGrp(x.target.value)}>{Array.from({ length: groups + 1 }, (_, i) => String(i + 1)).map((g) => <option key={g} value={g}>Group {g}{Number(g) > groups ? " (new)" : ""}</option>)}</select></label>
    <div className="tn-sheet-acts"><button className="tn-btn ghost" onClick={onClose}>Back</button><button className="tn-btn primary" onClick={() => act({ action: "move", pid: e.pid, group: grp }).then(done)}>Move</button></div></TnSheet>;
  return (
    <TnSheet title={e.name} onClose={onClose}>
      <p className="tn-sheet-intro">{[e.kind === "guest" ? "Guest" : e.kind === "staff" ? "Added by staff" : "GS2 account", e.group ? `Group ${e.group}` : "No group yet", `Index ${e.hcpIndex ?? "—"} · plays ${e.playingHcp}`, e.status !== "active" ? `${e.status.toUpperCase()}${e.reason ? ` — ${e.reason}` : ""}` : null].filter(Boolean).join(" · ")}</p>
      {e.penalties.length > 0 && <ul className="tn-pens">{e.penalties.map((p) => <li key={p.id}><span>+{p.strokes}{p.hole ? ` on ${p.hole}` : ""} — {p.reason}</span>{!official && <button className="tn-link" onClick={() => act({ action: "removePenalty", pid: e.pid, penaltyId: p.id, reason: "Penalty rescinded" }).then(done)}>Remove</button>}</li>)}</ul>}
      <div className="tn-menu">
        {!official && <button onClick={() => setMode("hcp")}><Pencil size={16} /> {pre ? "Set handicap index" : "Adjust handicap"}</button>}
        {!official && <button onClick={() => setMode("move")}><Shuffle size={16} /> Move to another group</button>}
        {!pre && <button onClick={() => setMode("penalty")}><ShieldAlert size={16} /> Add penalty strokes</button>}
        {!pre && <button onClick={() => setMode("status")}><CircleSlash size={16} /> {e.status === "active" ? "Withdraw / disqualify / no card" : "Change status"}</button>}
        {official && <button onClick={() => setMode("correct")}><Pencil size={16} /> Correct a score</button>}
        {pre && <button className="danger" onClick={() => act({ action: "remove", pid: e.pid }).then(done)}><CircleSlash size={16} /> Remove from the field</button>}
      </div>
    </TnSheet>
  );
}
