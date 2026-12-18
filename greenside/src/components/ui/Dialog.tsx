// MODAL9 — compact centred dialog (confirmations, short choices) built on the shared <Sheet> contract: visible
// 44px X ("Close"), Escape, Back, focus restore. The X / Escape / Back / backdrop ALWAYS mean "cancel" — the
// confirming action only ever happens from its own explicitly labelled button.
import { ReactNode } from "react";
import { Sheet, type SheetProps } from "./Sheet";

export function Dialog(p: Omit<SheetProps, "variant">) {
  return <Sheet {...p} variant="dialog" className={p.className ?? "sheet m9-dialog"} />;
}

export function ConfirmDialog(p: {
  title: ReactNode;
  message?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  return (
    <Dialog title={p.title} onClose={() => p.onCancel()} role="alertdialog">
      {p.message ? <p className="m9-msg">{p.message}</p> : null}
      {p.children}
      <button type="button" className={p.danger ? "dangerbtn" : "primary"} onClick={p.onConfirm}>{p.confirmLabel}</button>
      <button type="button" className="ghostbtn" onClick={p.onCancel}>{p.cancelLabel || "Cancel"}</button>
    </Dialog>
  );
}
