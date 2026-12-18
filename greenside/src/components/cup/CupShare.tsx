// [CLEAN8] One share/invite entry for a Ryder Cup. The header "Share" button opens, by role:
//   • commissioner -> the existing "Invite & share" sheet (Cup.tsx CupInvite): invite golfers to play, plus
//     <BoardShare> below it to let anyone follow the board;
//   • everyone else -> <CupShareSheet>: the board link (watch only) and the Cup code. Joining stays by the
//     commissioner's invitation; this sheet says so instead of offering a join link it can't give.
// Replaces: the code-only "share" icon (copied the bare code, no feedback beyond a tick), the commissioner's header
// "Invite golfers" icon (a second door to Setup › Players & teams › Invite golfers) and the "Cup code … share it"
// footer line.
import { useEffect, useRef, useState } from "react";
import { useOverlay } from "../../lib/overlay9"; // MODAL9
import { X, MessageSquare, Copy, Check, Share2, Eye } from "lucide-react";

export function cupBoardUrl(code: string) { return `${location.origin}${location.pathname}#/cup/${code}`; }

export function BoardShare({ code, name }: { code: string; name: string }) {
  const [copied, setCopied] = useState<"" | "link" | "code">("");
  const url = cupBoardUrl(code);
  const msg = `Follow ${name} live on GS2: ${url}`;
  const canShare = typeof navigator !== "undefined" && typeof (navigator as any).share === "function";
  const copy = (what: "link" | "code") => {
    const done = () => { setCopied(what); setTimeout(() => setCopied(""), 1600); };
    navigator.clipboard?.writeText(what === "link" ? url : code).then(done).catch(() => {});
  };
  return (
    <div className="csh-board" data-testid="cup-board-share">
      <div className="ag-lbl ci-lbl"><Eye size={13} aria-hidden="true" /> Share the board (watch only)</div>
      <div className={`ci-acts ${canShare ? "" : "csh-two"}`}>
        <a className="ci-act csh-sms" href={`sms:?&body=${encodeURIComponent(msg)}`}><MessageSquare size={18} aria-hidden="true" /><span>Text</span></a>
        <button className="ci-act csh-copy" onClick={() => copy("link")}>{copied === "link" ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}<span>{copied === "link" ? "Copied" : "Copy link"}</span></button>
        {canShare && <button className="ci-act csh-more" onClick={async () => { try { await (navigator as any).share({ title: name, text: `Follow ${name} live on GS2.`, url }); } catch { /* cancelled */ } }}><Share2 size={18} aria-hidden="true" /><span>More</span></button>}
      </div>
      <div className="csh-code">
        <span>Cup code <b>{code}</b></span>
        <button className="linkbtn csh-copycode" onClick={() => copy("code")}>{copied === "code" ? "Copied" : "Copy code"}</button>
      </div>
    </div>
  );
}

export function CupShareSheet({ open, onClose, code, name, member }: { open: boolean; onClose: () => void; code: string; name: string; member: boolean }) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (open) {
      const a = document.activeElement as HTMLElement | null; openerRef.current = a && a !== document.body ? a : null;
      setTimeout(() => sheetRef.current?.querySelector<HTMLElement>(".csh-x")?.focus(), 60);
    } else {
      const el = openerRef.current; openerRef.current = null;
      if (el) setTimeout(() => { if (document.contains(el)) el.focus(); }, 0);
    }
  }, [open]);
  // MODAL9 — shared overlay contract (Back closes, Escape for the topmost overlay only, focus returns to the opener).
  useOverlay({ open, onClose: () => onClose(), panel: sheetRef, trapFocus: false });
  if (!open) return null;
  return (
    <div className="modal ag-modal" onClick={onClose} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <div className="sheet ag-sheet csh-sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-label="Share this Cup" onClick={(e) => e.stopPropagation()}>
        <div className="ag-head">
          <h3>Share this Cup</h3>
          <button className="ag-x csh-x" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        <BoardShare code={code} name={name} />
        <p className="csh-note">{member ? "Anyone with the link sees the live board. To add golfers, ask the commissioner — they send invitations." : "Golfers join by invitation from the commissioner."}</p>
      </div>
    </div>
  );
}
