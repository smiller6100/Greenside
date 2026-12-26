// Package 13 (H) — the one set of invitation controls, used by every kind of event: friends in GS2, text, email, copy,
// the phone's own share sheet, a QR code to show in person and a code to type. Texts and emails are written in the
// golfer's own apps; GS2 sends none.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, ChevronRight, Copy, Mail, MessageSquare, QrCode, Share2, Users } from "lucide-react";
import QrShare from "../qr/QrShare";
import { Sheet } from "../ui/Sheet";
import { getAccount } from "../../lib/account";
import { friendList, type FriendRef } from "../../lib/friendsApi";
import { mintInvite, cancelInvite, sendInvite, inviteUrl, directUrl, prettyCode } from "../../lib/invites";

const copyText = async (s: string) => { try { await navigator.clipboard.writeText(s); return true; } catch { return false; } };

/** Text / Email / Copy link / More, for a link that already exists. `text` is the message without the link. */
export function InviteActions({ url, title, text }: { url: string; title: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const msg = `${text}\n${url}`;
  const canShare = typeof navigator !== "undefined" && typeof (navigator as any).share === "function";
  const copy = async () => { if (await copyText(url)) { setCopied(true); setTimeout(() => setCopied(false), 1600); } };
  const share = async () => { try { await (navigator as any).share({ title, text, url }); } catch { /* cancelled */ } };
  return (
    <div className={`ci-acts ${canShare ? "four" : ""}`}>
      <a className="ci-act ci-sms" href={`sms:?&body=${encodeURIComponent(msg)}`}><MessageSquare size={18} /><span>Text</span></a>
      <a className="ci-act ci-mail" href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(msg)}`}><Mail size={18} /><span>Email</span></a>
      <button type="button" className="ci-act ci-copy" onClick={copy}>{copied ? <Check size={18} /> : <Copy size={18} />}<span>{copied ? "Copied" : "Copy link"}</span></button>
      {canShare && <button type="button" className="ci-act ci-share" onClick={share}><Share2 size={18} /><span>More</span></button>}
    </div>
  );
}

export function InviteQr({ value, title, caption = "Scan to join", print = true }: { value: string; title: string; caption?: string; print?: boolean }) {
  return (
    <div className="ci-qr">
      <div className="qrwrap ci-qrbox" role="img" aria-label="Invite QR code"><QRCodeSVG title="Invite QR code" value={value} size={168} bgColor="#ffffff" fgColor="#142640" level="M" marginSize={2} /></div>
      <span className="ci-qrcap"><QrCode size={14} aria-hidden="true" /> {caption}</span>
      {print && <QrShare value={value} title={title} />}
    </div>
  );
}

function ChooseFriends({ token, skip }: { token: string; skip?: Set<string> }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<FriendRef[] | null>(null);
  const [on, setOn] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Set<string>>(new Set());
  useEffect(() => { if (open && !list) void friendList().then((r) => { if (r.ok) setList(r.friends); else setNote("Couldn't load your friends. Try again."); }); }, [open, list]);
  const send = async () => {
    setBusy(true); setNote(""); const ids = [...on]; const r = await sendInvite(token, ids); setBusy(false);
    if (!r.ok) { setNote("That didn't go through. Try again."); return; }
    setSent(new Set([...sent, ...ids])); setOn(new Set()); setNote(r.sent === 1 ? "Sent. They'll see it when they open GS2." : `Sent to ${r.sent}. They'll see it when they open GS2.`);
  };
  const rows = (list || []).filter((f) => !skip?.has(f.id));
  return (
    <div className="iv-friends">
      <button type="button" className="ci-app" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="iv-friends">
        <span className="ci-ico"><Users size={18} aria-hidden="true" /></span><span className="ci-tx"><b>Choose friends</b></span><ChevronRight size={18} className={"ci-chev" + (open ? " iv-open" : "")} aria-hidden="true" />
      </button>
      {open && (<>
        {list && !rows.length && <p className="hint">No friends to choose yet. <a href="#/friends">Add friends</a></p>}
        {rows.map((f) => (
          <label className="iv-f" key={f.id} data-fr={f.id}><span><b>{f.name}</b>{f.username && <small>@{f.username}</small>}</span>
            {sent.has(f.id) ? <em><Check size={15} aria-hidden="true" /> Sent</em> : <input type="checkbox" checked={on.has(f.id)} onChange={(e) => { const n = new Set(on); if (e.target.checked) n.add(f.id); else n.delete(f.id); setOn(n); }} />}</label>
        ))}
        {on.size > 0 && <button type="button" className="primary" disabled={busy} onClick={send} data-testid="iv-send">{busy ? "Sending…" : `Send to ${on.size}`}</button>}
      </>)}
      {note && <p className="iv-note" role="status">{note}</p>}
    </div>
  );
}

const CodeLine = ({ token }: { token: string }) => <p className="iv-code"><span>Code <b data-testid="iv-code">{prettyCode(token)}</b></span><small>Or type it under Join in GS2</small></p>;
/** Just the typeable code, for a link that already carries its own invitation (a Ryder Cup). Nothing while there is none. */
export function InviteCode({ to }: { to: string }) {
  const [t, setT] = useState("");
  useEffect(() => { let on = true; void mintInvite(to).then((r) => { if (on) setT(r?.token || ""); }); return () => { on = false; }; }, [to]);
  return t ? <CodeLine token={t} /> : null;
}

/** `to` is the event's own link ("#/r/ABCD"). `qr` keeps an event's own direct code on screen (a round in play). */
export function InvitePanel({ to, title, text, qr = true, caption, friends = true, code = true }: { to: string; title: string; text: string; qr?: boolean; caption?: string; friends?: boolean; code?: boolean }) {
  const [inv, setInv] = useState<{ token: string; exp: number } | null | undefined>(undefined);
  const [ask, setAsk] = useState(false);
  const [note, setNote] = useState("");
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const mint = () => { setInv(undefined); void mintInvite(to).then((r) => { if (alive.current) setInv(r); }); };
  useEffect(mint, [to]);
  if (inv === undefined) return <div className="ci-wait"><span className="spin xs" /> Getting your link…</div>;
  const url = inv ? inviteUrl(inv.token) : directUrl(to); // no connection: the event's own link still works
  const reset = async () => { setAsk(false); if (await cancelInvite(to)) { setNote("The old link no longer works. This is a new one."); mint(); } else setNote("Couldn't cancel it. Check your connection and try again."); };
  return (
    <div className="iv" data-testid="invite-panel" data-invite-url={url}>
      {friends && inv && getAccount() && <ChooseFriends token={inv.token} />}
      <InviteActions url={url} title={title} text={text} />
      {qr && <InviteQr value={url} title={title} caption={caption} print={!to.startsWith("#/play/")} />}
      {inv && (<>
        {code && <CodeLine token={inv.token} />}
        <div className="ci-foot">
          {!ask ? <><span>Works until {new Date(inv.exp).toLocaleDateString(undefined, { month: "short", day: "numeric" })}.</span><button type="button" className="linkbtn ci-reset" onClick={() => setAsk(true)}>Cancel this link</button></>
            : <><span>Anyone who hasn't opened it yet won't get in.</span><button type="button" className="linkbtn ci-reset-go" onClick={reset}>Cancel it</button><button type="button" className="linkbtn ci-reset-no" onClick={() => setAsk(false)}>Keep</button></>}
        </div>
      </>)}
      {note && <p className="iv-note" role="status">{note}</p>}
    </div>
  );
}

export default function InviteSheet({ heading = "Invite golfers", lead, onClose, ...p }: { heading?: string; lead?: ReactNode; onClose: () => void; to: string; title: string; text: string; caption?: string; friends?: boolean; code?: boolean }) {
  return <Sheet title={heading} subtitle={lead} onClose={() => onClose()} testId="invite-any" className="sheet ci-sheet"><InvitePanel {...p} /></Sheet>;
}
