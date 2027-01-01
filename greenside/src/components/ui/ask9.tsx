// MODAL9 — in-app replacements for window.prompt() / window.confirm(). The browser's native boxes cannot be styled
// (no Coastal / Apex design, no safe areas, tiny targets on iPhone, "This page says…" chrome) and an installed PWA
// shows them inconsistently, so every reason / confirmation prompt goes through the shared <Dialog> contract
// instead: visible 44px X ("Close"), Escape, Back, focus return. Closing ALWAYS resolves as "cancelled" (null /
// false) — it never confirms, submits or deletes anything. A required reason keeps the confirm button disabled
// until text is entered, so validation cannot be bypassed.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Dialog } from "./Dialog";

type TextOpts = { /** a short one-line value, such as a name */ line?: number; title?: string; label?: string; confirmLabel?: string; required?: boolean; danger?: boolean; placeholder?: string; initial?: string };
type ConfirmOpts = { title?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean };

function mount<T>(render: (done: (v: T) => void) => JSX.Element): Promise<T> {
  return new Promise<T>((resolve) => {
    const host = document.createElement("div");
    host.setAttribute("data-m9-ask", "");
    document.body.appendChild(host);
    const root = createRoot(host);
    let settled = false;
    const done = (v: T) => {
      if (settled) return; settled = true;
      root.unmount(); host.remove(); resolve(v);
    };
    root.render(render(done));
  });
}

function TextDialog({ message, o, done }: { message: string; o: TextOpts; done: (v: string | null) => void }) {
  const [v, setV] = useState(o.initial || "");
  const ok = !o.required || v.trim().length > 0;
  return (
    <Dialog title={o.title || "Reason"} onClose={() => done(null)} role="alertdialog" testId="m9-ask-text" focusFirst backdropClose={false}>
      <form onSubmit={(e) => { e.preventDefault(); if (ok) done(v); }}>
        <label className="m9-ask-lab"><span className="m9-msg">{message || o.label}</span>
          {o.line ? <input className="m9-ask-in" value={v} maxLength={o.line} placeholder={o.placeholder} onChange={(e) => setV(e.target.value)} />
          : <textarea className="m9-ask-in" rows={3} value={v} placeholder={o.placeholder || (o.required ? "Required" : "Optional")} onChange={(e) => setV(e.target.value)} />}
        </label>
        <button type="submit" className={o.danger ? "dangerbtn" : "primary"} disabled={!ok}>{o.confirmLabel || "Continue"}</button>
        <button type="button" className="ghostbtn" onClick={() => done(null)}>Cancel</button>
      </form>
    </Dialog>
  );
}

/** in-app prompt(): resolves the entered text, or null when cancelled / closed */
export function askText(message: string, o: TextOpts = {}): Promise<string | null> {
  return mount<string | null>((done) => <TextDialog message={message} o={o} done={done} />);
}

/** in-app confirm(): resolves true only from the explicit confirm button; X / Escape / Back / Cancel resolve false */
export function askConfirm(message: string, o: ConfirmOpts = {}): Promise<boolean> {
  return mount<boolean>((done) => (
    <Dialog title={o.title || "Are you sure?"} onClose={() => done(false)} role="alertdialog" testId="m9-ask-confirm">
      <p className="m9-msg">{message}</p>
      <button type="button" className={o.danger ? "dangerbtn" : "primary"} onClick={() => done(true)}>{o.confirmLabel || "Continue"}</button>
      <button type="button" className="ghostbtn" onClick={() => done(false)}>{o.cancelLabel || "Cancel"}</button>
    </Dialog>
  ));
}

/** in-app alert(): one message, one "OK"; X / Escape / Back close it too. Resolves when it is closed. (WSF) */
export function askNotice(message: string, o: { title?: string; okLabel?: string } = {}): Promise<void> {
  return mount<void>((done) => (
    <Dialog title={o.title || "Couldn't do that"} onClose={() => done()} role="alertdialog" testId="m9-ask-notice">
      <p className="m9-msg" style={{ whiteSpace: "pre-line" }}>{message}</p>
      <button type="button" className="primary" onClick={() => done()}>{o.okLabel || "OK"}</button>
    </Dialog>
  ));
}
