// WS-T5 (T5) — organizer controls for every shared surface of a tournament (Manage tab):
//   names on public boards   consent (default: names only for golfers who said yes, initials otherwise) /
//                            initials only / full names
//   spectator link           create, copy (shown once), rotate (old link stops), revoke
//   clubhouse display        show this event on the club's display link (the pace TV), on/off
// Every change is a server action recorded in the event history.
import { useState } from "react";
import { EventBrandSheet } from "../EventBrand";
import { Eye, EyeOff, RefreshCw, Copy, Check, Tv, Link2, ShieldCheck } from "lucide-react";
import type { TourView, NamesMode } from "../../lib/tournamentApi";
import { tourShare, errText, fmtWhen } from "../../lib/tournamentApi";
import { Seg } from "./TourPrimitives";

export default function ShareCard({ v, reload }: { v: TourView; reload: () => Promise<void> }) {
  const [brandOpen, setBrandOpen] = useState(false); // GAP3
  const sh = v.share || { names: "consent" as NamesMode };
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const can = !!v.canManage;
  const run = async (body: Record<string, unknown>, k: string) => {
    setBusy(k); setMsg("");
    const r = await tourShare(v.orgId || "", v.code, body);
    setBusy(null);
    if (!r.ok) { setMsg(errText(r.error)); return null; }
    await reload(); return r;
  };
  const mint = async (action: "create" | "rotate") => { const r = await run({ action }, action); if (r?.path) setLink(`${location.origin}/${r.path}`); };
  const copy = async () => { if (!link) return; try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* */ } };
  if (v.status === "cancelled") return null;
  return (
    <section className="tn-card t5-share" aria-label="Sharing and privacy">
      {brandOpen && <EventBrandSheet orgId={v.orgId || ""} code={v.code} onClose={() => setBrandOpen(false)} />}
      <h3><ShieldCheck size={16} /> Sharing and privacy</h3>
      <div className="tn-field"><span>Names on public boards</span>
        <Seg small label="Names on public boards" value={sh.names} onChange={(n) => can && run({ action: "settings", names: n }, "names")} options={[{ id: "consent", label: "With consent", hint: "initials otherwise" }, { id: "initials", label: "Initials only" }, { id: "full", label: "Full names" }]} />
        <small className="tn-help">Applies to the spectator link and the clubhouse display. {sh.names === "consent" ? "Golfers choose on their entry whether their name is shown." : ""}</small>
      </div>
      <div className="t5-share-row">
        <div><b><Link2 size={15} /> Spectator link</b><small>{sh.spectator ? `Active since ${fmtWhen(sh.spectatorAt || null)}. Anyone with the link sees the live board — no scores can be entered and no event code is revealed.` : "A read-only leaderboard for family, members and the bar. You can turn it off at any time."}</small></div>
        <div className="t5-share-acts">
          {!sh.spectator ? <button className="tn-btn primary sm" disabled={!can || !!busy} onClick={() => mint("create")}><Eye size={15} /> {busy === "create" ? "Creating…" : "Create link"}</button> : <>
            <button className="tn-btn ghost sm" disabled={!can || !!busy} onClick={() => mint("rotate")}><RefreshCw size={15} /> {busy === "rotate" ? "Working…" : "New link"}</button>
            <button className="tn-btn ghost sm danger" disabled={!can || !!busy} onClick={async () => { await run({ action: "revoke" }, "revoke"); setLink(null); }}><EyeOff size={15} /> Turn off</button></>}
        </div>
      </div>
      {link && <div className="t5-share-out"><code>{link}</code><button className="tn-btn ghost sm" onClick={copy}>{copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}</button></div>}
      {link && <p className="tn-muted small">Copy it now — for security it is not shown again. A new link turns the old one off.</p>}
      <div className="t5-share-row">
        <div><b><Tv size={15} /> Clubhouse display</b><small>{sh.display ? "On: the club's display link shows this event's board between the pace screens while it is live (and for a day after it is official)." : "Show this event on the club's display link (set up in Course management, Pace board)."}</small></div>
        <div className="t5-share-acts"><button className={"tn-btn sm " + (sh.display ? "ghost" : "primary")} aria-pressed={!!sh.display} disabled={!can || !!busy} onClick={() => run({ action: "settings", display: !sh.display }, "display")}>{sh.display ? "Take off display" : "Show on display"}</button></div>
      </div>
      {msg && <p className="tn-err" role="alert">{msg}</p>}
      <div className="tn-field"><span>Event branding</span>
        <button className="ghostbtn" data-testid="evb-open" style={{ minHeight: 44, width: "auto", padding: "0 14px" }} onClick={() => setBrandOpen(true)}>Title banner and sponsor</button>
        <small className="tn-help">Shown above the leaderboard on the clubhouse display, the spectator link and the registration page.</small>
      </div>
    </section>
  );
}
