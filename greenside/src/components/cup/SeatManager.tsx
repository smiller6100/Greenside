// WS-B — "Seats & devices": the commissioner's ONE place to get a golfer onto a phone or recover a lost one.
//   • Every seat shows its state from the server (seatList — never a secret): on a device / not linked yet /
//     link sent (expires …) / GS2 account.
//   • Guest seat → "Send seat link" (never linked) or "New device" (linked; confirm first). The server mints a
//     one-time code (72 h, single use) that replaces any earlier one and, for a linked seat, signs the old phone
//     out immediately. The link is shown ONCE here (QR, Text, Email, Copy, More); "Done" or closing forgets it.
//   • Account seat → "Sign out device" (confirm). The golfer signs in on the new phone; no link needed.
// The commissioner never sees a scoring credential. The Durable Object enforces all of it (seatRotate/seatList).
import { useEffect, useRef, useState } from "react";
import { useOverlay } from "../../lib/overlay9"; // MODAL9
import { X, Smartphone, Link2, MessageSquare, Mail, Copy, Check, Share2, QrCode, ShieldCheck, UserRound } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

export type SeatInfo = { linked: boolean; account: boolean; codeExpiresAt: number | null };
export type SeatRotated = { id: string; kind: "guest" | "account"; wasLinked: boolean; code?: string; expiresAt?: number };

type Props = {
  open: boolean; onClose: () => void; state: any; code: string; conn: string;
  send: (o: any) => boolean; seats: Record<string, SeatInfo> | null; rotated: SeatRotated | null; clearRotated: () => void;
  focusId?: string | null; seatUrl: (id: string, code: string) => string; error?: string;
};

const when = (ts: number) => new Date(ts).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });

export default function SeatManager({ open, onClose, state, code, conn, send, seats, rotated, clearRotated, focusId, seatUrl, error }: Props) {
  const [confirm, setConfirm] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  // Ask for the seat overview whenever the sheet opens on a live connection (and after reconnecting).
  useEffect(() => { if (open && conn === "online") send({ type: "seatList" }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open, conn]);
  useEffect(() => {
    if (!open) { setConfirm(null); setCopied(false); setPending(null); return; }
    if (focusId) {
      setTimeout(() => { const el = sheetRef.current?.querySelector<HTMLElement>(`[data-seat="${CSS.escape(focusId)}"]`); el?.scrollIntoView({ block: "center" }); el?.querySelector<HTMLElement>("button")?.focus(); }, 80);
    } else setTimeout(() => sheetRef.current?.querySelector<HTMLElement>(".csm-x")?.focus(), 60);
  }, [open, focusId]);
  useEffect(() => { if (rotated) setPending(null); }, [rotated]);
  // MODAL9 — shared overlay contract (Back closes, Escape for the topmost overlay only, focus returns to the opener).
  useOverlay({ open, onClose: () => { clearRotated(); onClose(); }, panel: sheetRef, trapFocus: false });
  if (!open) return null;
  const final = !!state.finalizedAt;

  const roster: any[] = [...(state.roster || [])].sort((a, b) => (a.team || "Z").localeCompare(b.team || "Z") || String(a.name).localeCompare(String(b.name)));
  const byId: Record<string, any> = Object.fromEntries(roster.map((p) => [p.id, p]));
  const close = () => { clearRotated(); onClose(); };
  const rotate = (id: string) => { setConfirm(null); setCopied(false); clearRotated(); if (send({ type: "seatRotate", id, reqId: "seat-" + Date.now().toString(36) })) setPending(id); };

  const statusOf = (p: any): { text: string; tone: "ok" | "todo" | "sent" } => {
    const s = seats?.[p.id];
    const acct = String(p.id).startsWith("acct_");
    if (!s) return { text: acct ? "GS2 account" : "Guest", tone: "todo" };
    if (s.codeExpiresAt && !s.linked) return { text: `Link sent · expires ${when(s.codeExpiresAt)}`, tone: "sent" };
    if (s.linked) return { text: acct ? "Signed in on a device" : "On a device", tone: "ok" };
    return { text: acct ? "Not signed in yet" : "Not linked yet", tone: "todo" };
  };

  const result = (() => {
    if (!rotated) return null;
    const p = byId[rotated.id]; const nm = p?.name || "This golfer"; const first = String(nm).split(" ")[0];
    if (rotated.kind === "account") return (
      <div className="csm-result" role="status" data-testid="seat-result">
        <div className="csm-rh"><ShieldCheck size={18} aria-hidden="true" /><b>{rotated.wasLinked ? `${first}'s old device is signed out` : `${first} isn't signed in on any device yet`}</b></div>
        <p>{first} signs in to GS2 on the new phone and opens this Cup — the seat follows the account. No link needed.</p>
        <button className="primary csm-done" onClick={clearRotated}>Done</button>
      </div>
    );
    const url = rotated.code ? seatUrl(rotated.id, rotated.code) : "";
    const msg = `Your seat in ${state.name} on GS2 — open this on your phone (it works once): ${url}`;
    const canShare = typeof navigator !== "undefined" && typeof (navigator as any).share === "function";
    const copy = () => { navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => {}); };
    return (
      <div className="csm-result" role="status" data-testid="seat-result">
        <div className="csm-rh"><Link2 size={18} aria-hidden="true" /><b>{first}'s seat link</b></div>
        <p>{rotated.wasLinked ? `${first}'s old device was signed out. ` : ""}Works once{rotated.expiresAt ? `, until ${when(rotated.expiresAt)}` : ""}. Any earlier link for {first} no longer works. This link is shown only now.</p>
        <div className="ci-qr">
          <div className="qrwrap ci-qrbox" aria-label={`Seat link QR code for ${nm}`} role="img"><QRCodeSVG title={`Seat link QR code for ${nm}`} value={url} size={156} bgColor="#ffffff" fgColor="#142640" level="M" marginSize={2} /></div>
          <span className="ci-qrcap"><QrCode size={14} aria-hidden="true" /> {first} scans this with their phone camera</span>
        </div>
        <div className={`ci-acts ${canShare ? "four" : ""}`}>
          <a className="ci-act" href={`sms:?&body=${encodeURIComponent(msg)}`}><MessageSquare size={18} aria-hidden="true" /><span>Text</span></a>
          <a className="ci-act" href={`mailto:?subject=${encodeURIComponent(`Your seat in ${state.name}`)}&body=${encodeURIComponent(msg)}`}><Mail size={18} aria-hidden="true" /><span>Email</span></a>
          <button className="ci-act csm-copy" onClick={copy}>{copied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}<span>{copied ? "Copied" : "Copy link"}</span></button>
          {canShare && <button className="ci-act" onClick={async () => { try { await (navigator as any).share({ title: `Your seat in ${state.name}`, text: msg, url }); } catch { /* cancelled */ } }}><Share2 size={18} aria-hidden="true" /><span>More</span></button>}
        </div>
        <button className="primary csm-done" onClick={clearRotated}>Done</button>
      </div>
    );
  })();

  return (
    <div className="modal ag-modal" onClick={close} onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
      <div className="sheet ag-sheet ci-sheet csm-sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-label="Seats and devices" onClick={(e) => e.stopPropagation()}>
        <div className="ag-head">
          <h3>Seats &amp; devices</h3>
          <button className="ag-x csm-x" onClick={close} aria-label="Close"><X size={20} /></button>
        </div>
        {result || (
          <>
            <p className="ci-lead">Each golfer scores from one device. Lost or new phone? Issue a new seat — the old device stops scoring at once.</p>
            {final && <div className="ag-err" role="note">The Cup is final — seats are locked. Reopen the Cup in setup to recover a seat.</div>}
            {error && !final && <div className="ag-err" role="alert">{error}</div>}
            {conn !== "online" && <div className="ci-wait">Connect to the internet to manage seats.</div>}
            <ul className="csm-list">
              {roster.map((p) => {
                const s = seats?.[p.id]; const acct = String(p.id).startsWith("acct_"); const stt = statusOf(p);
                const team = p.team ? state.teams[p.team] : null;
                const linked = !!s?.linked;
                const action = acct ? (linked ? "Sign out device" : null) : linked ? "New device" : s?.codeExpiresAt ? "New link" : "Send seat link";
                return (
                  <li key={p.id} data-seat={p.id} className={`csm-row ${focusId === p.id ? "is-focus" : ""}`}>
                    <span className="csm-dot" style={{ background: team ? team.color : "transparent" }} aria-hidden="true" />
                    <span className="csm-who"><b>{p.name}</b><em className={`csm-st is-${stt.tone}`}>{acct ? <UserRound size={12} aria-hidden="true" /> : <Smartphone size={12} aria-hidden="true" />} {stt.text}</em></span>
                    {action && !final && confirm !== p.id && (
                      <button className={`csm-act ${linked ? "is-warn" : ""}`} disabled={!seats || conn !== "online" || pending === p.id}
                        onClick={() => (linked ? setConfirm(p.id) : rotate(p.id))} aria-label={`${action} for ${p.name}`}>{pending === p.id ? "Working…" : action}</button>
                    )}
                    {acct && !linked && <span className="csm-note">Joins by signing in</span>}
                    {confirm === p.id && (
                      <div className="csm-confirm" role="group" aria-label={`Confirm for ${p.name}`}>
                        <span>{acct ? `Sign ${p.name} out of their current device? It stops scoring now; they sign in again on the new phone.` : `Sign ${p.name}'s current device out and make a new one-time seat link? The old phone stops scoring now.`}</span>
                        <div className="csm-cbtns">
                          <button className="csm-act is-warn" onClick={() => rotate(p.id)}>{acct ? "Sign out" : "Sign out & new link"}</button>
                          <button className="linkbtn" onClick={() => setConfirm(null)}>Cancel</button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
              {!roster.length && <li className="csm-empty">No golfers yet — invite them first.</li>}
            </ul>
            <p className="csm-foot">Links work once and expire after 72 hours. Account golfers never need a link — they sign in. You never see anyone's scoring key.</p>
          </>
        )}
      </div>
    </div>
  );
}
