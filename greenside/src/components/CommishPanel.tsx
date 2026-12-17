// [COMMISH] "Commissioners" — one shared panel for the Ryder Cup setup and the league roster.
// Progressive disclosure: the list (who runs this event, with Lead / You badges) is always visible; adding someone,
// per-person actions and the change history open only on demand. Adding reuses the existing invite flows: pick an
// account golfer already in the event, or send a single-use commissioner link with the same Text / Email / Copy /
// Share actions as the golfer invite. Every action is decided by the server; refusals are shown verbatim.
import { useState } from "react";
import { ShieldCheck, Crown, UserPlus, ChevronDown, ChevronRight, MessageSquare, Mail, Copy, Share2, Check, History, LogOut, X, Building2 } from "lucide-react";
import { auditLine, roleLabel, type CommishEntry, type CommishResult } from "../lib/commish";

type Candidate = { id: string; name: string };
type Props = {
  eventName: string; kind: "cup" | "league";
  list: CommishEntry[]; meIs: (c: CommishEntry) => boolean;
  canManage: boolean; signedIn: boolean; legacy: boolean; finalized?: boolean;
  club?: boolean; // [COMMISH x COURSE-COMP] a club-run event: its facility's staff organize it (no commissioner accounts)
  candidates: Candidate[]; guestCount?: number;
  audit?: any[];
  run: (action: string, body?: Record<string, unknown>) => Promise<CommishResult>;
  linkFor: (token: string) => string;
};

export default function CommishPanel(props: Props) {
  if (props.club) {
    const noun = props.kind === "cup" ? "Cup" : "league";
    return (
      <div className="cmx" data-testid="commish-panel">
        <div className="cmx-club" data-testid="commish-club">
          <span className="cmx-av lead" aria-hidden="true"><Building2 size={15} /></span>
          <p className="cmx-note">Your club runs this {noun}. Staff with an events role manage it from Course management, and their access follows their club role.</p>
        </div>
      </div>
    );
  }
  return <CommishPanelInner {...props} />;
}

function CommishPanelInner({ eventName, kind, list, meIs, canManage, signedIn, legacy, finalized, candidates, guestCount = 0, audit, run, linkFor }: Props) {
  const [adding, setAdding] = useState(false);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [link, setLink] = useState<{ url: string; expiresAt: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [histOpen, setHistOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const me = list.find(meIs) || null;
  const iLead = me?.role === "lead";
  const noun = kind === "cup" ? "Cup" : "league";

  const go = async (key: string, action: string, body?: Record<string, unknown>) => {
    setBusy(key); setErr("");
    const r = await run(action, body);
    setBusy("");
    if (!r.ok) { setErr(r.message || (r.status === 401 ? "Sign in to your GS2 account to do that." : "That didn't work — try again.")); return null; }
    setOpenRow(null); return r;
  };
  const makeLink = async () => { const r = await go("link", "invite"); if (r?.invite) setLink({ url: linkFor(r.invite), expiresAt: r.expiresAt }); };
  const msg = link ? `Help me run ${eventName} on GS2 — tap to become a commissioner: ${link.url}` : "";
  const canShare = typeof navigator !== "undefined" && typeof (navigator as any).share === "function";
  const copy = () => { if (!link) return; navigator.clipboard?.writeText(link.url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => {}); };

  return (
    <div className="cmx" data-testid="commish-panel">
      {list.length > 0 && <ul className="cmx-list" aria-label="Commissioners">
        {list.map((c) => {
          const mine = meIs(c); const lead = c.role === "lead";
          const actions = canManage && iLead && !mine && !finalized;
          return (
            <li key={c.cid} className={`cmx-row${mine ? " is-me" : ""}`}>
              <div className="cmx-main">
                <span className={`cmx-av${lead ? " lead" : ""}`} aria-hidden="true">{lead ? <Crown size={15} /> : <ShieldCheck size={15} />}</span>
                <span className="cmx-nm"><b>{c.name}</b>{mine && <em>You</em>}</span>
                <span className={`cmx-role${lead ? " lead" : ""}`}>{roleLabel(c.role)}</span>
                {actions && (
                  <button className="cmx-more" aria-expanded={openRow === c.cid} aria-label={`Options for ${c.name}`} onClick={() => setOpenRow(openRow === c.cid ? null : c.cid)}>
                    <ChevronDown size={18} className={openRow === c.cid ? "flip" : ""} />
                  </button>
                )}
              </div>
              {actions && openRow === c.cid && (
                <div className="cmx-acts">
                  <button className="cmx-btn" disabled={!!busy} onClick={() => go("t" + c.cid, "transfer", { cid: c.cid })}><Crown size={14} /> Make lead</button>
                  <button className="cmx-btn danger" disabled={!!busy} onClick={() => go("r" + c.cid, "remove", { cid: c.cid })}><X size={14} /> Remove</button>
                  <p className="cmx-note">Make lead hands your lead role to {c.name.split(" ")[0]}; you stay a commissioner. Removing takes effect on every device at once.</p>
                </div>
              )}
            </li>
          );
        })}
      </ul>}

      {legacy && !signedIn && <p className="cmx-note">Sign in to your GS2 account to share commissioner duties. Your account becomes this {noun}'s lead commissioner.</p>}
      {legacy && signedIn && canManage && (
        <div className="cmx-addbox" data-testid="commish-claim">
          <b className="cmx-claim-h">Share commissioner duties</b>
          <p className="cmx-note">First make your GS2 account this {noun}'s lead commissioner. You'll run it from any device you sign in on and can add co-commissioners. A device that runs it without signing in loses access.</p>
          <button className="cmx-btn wide" disabled={!!busy} onClick={() => go("claim", "claim")}>{busy === "claim" ? <span className="spin xs" /> : <Crown size={15} />} Use my account</button>
        </div>
      )}
      {!legacy && !list.length && <p className="cmx-note">No commissioners listed.</p>}
      {err && <div className="cmx-err" role="alert">{err}</div>}

      {canManage && !legacy && !finalized && (
        !adding ? (
          <button className="cmx-add" onClick={() => { setAdding(true); setErr(""); }}><UserPlus size={16} /> Add a commissioner</button>
        ) : (
          <div className="cmx-addbox">
            <div className="cmx-addhead"><b>Add a commissioner</b><button className="cmx-x" onClick={() => { setAdding(false); setLink(null); }} aria-label="Close"><X size={18} /></button></div>
            <p className="cmx-note">Commissioners can change every setting and add other commissioners. It doesn't let them change a golfer's own stats.</p>
            {candidates.length > 0 && (
              <>
                <div className="cmx-lbl">From this {noun}</div>
                <div className="cmx-cands">
                  {candidates.map((p) => (
                    <button key={p.id} className="cmx-cand" disabled={!!busy} onClick={() => go("a" + p.id, "appoint", kind === "cup" ? { seat: p.id } : { memberId: p.id })}>
                      <span>{p.name}</span>{busy === "a" + p.id ? <span className="spin xs" /> : <span className="cmx-cta">Add</span>}
                    </button>
                  ))}
                </div>
              </>
            )}
            {candidates.length === 0 && <p className="cmx-note">{guestCount ? "Golfers playing without a GS2 account can't be added directly — send them a link." : "Nobody else here has a GS2 account yet — send a link."}</p>}
            <div className="cmx-lbl">{candidates.length ? "Someone else? Send a link" : "Send a commissioner link"}</div>
            {!link ? (
              <button className="cmx-btn wide" disabled={!!busy} onClick={makeLink}>{busy === "link" ? <span className="spin xs" /> : <Share2 size={15} />} Create commissioner link</button>
            ) : (
              <>
                <div className={`ci-acts cmx-share${canShare ? " four" : ""}`}>
                  <a className="ci-act" href={`sms:?&body=${encodeURIComponent(msg)}`}><MessageSquare size={18} /><span>Text</span></a>
                  <a className="ci-act" href={`mailto:?subject=${encodeURIComponent(`Help run ${eventName}`)}&body=${encodeURIComponent(msg)}`}><Mail size={18} /><span>Email</span></a>
                  <button className="ci-act" onClick={copy}>{copied ? <Check size={18} /> : <Copy size={18} />}<span>{copied ? "Copied" : "Copy link"}</span></button>
                  {canShare ? <button className="ci-act" onClick={async () => { try { await (navigator as any).share({ title: `Help run ${eventName}`, text: msg }); } catch { /* */ } }}><Share2 size={18} /><span>More</span></button> : null}
                </div>
                <p className="cmx-note">Works once, for 3 days. They sign in to GS2 to accept. Creating a new link cancels this one.</p>
              </>
            )}
          </div>
        )
      )}

      {me && me.role !== "lead" && !finalized && (
        !confirmLeave
          ? <button className="cmx-link" onClick={() => setConfirmLeave(true)}><LogOut size={14} /> Step down as commissioner</button>
          : <div className="cmx-confirm"><span>You'll lose commissioner access on every device.</span><button className="cmx-btn danger" disabled={!!busy} onClick={async () => { await go("leave", "leave"); setConfirmLeave(false); }}>Step down</button><button className="cmx-link" onClick={() => setConfirmLeave(false)}>Keep</button></div>
      )}
      {iLead && list.length > 1 && <p className="cmx-note">To step down, first make another commissioner the lead.</p>}

      {!!audit?.length && (
        <div className="cmx-hist">
          <button className="cmx-link" aria-expanded={histOpen} onClick={() => setHistOpen(!histOpen)}><History size={14} /> Changes {histOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button>
          {histOpen && <ol>{[...audit].reverse().slice(0, 30).map((e, i) => <li key={i}><span>{auditLine(e)}</span><time>{new Date(e.ts || e.at).toLocaleDateString([], { month: "short", day: "numeric" })}</time></li>)}</ol>}
        </div>
      )}
    </div>
  );
}
