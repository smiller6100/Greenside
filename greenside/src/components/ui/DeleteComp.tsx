// P15-E — the one Delete control for a whole league, Ryder Cup, outing or tournament: it asks the server what would go,
// confirms by name, deletes, and clears this device's copies.
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { askConfirm, askNotice } from "./ask9";
import { askDelete, deleteText, forgetDeleted, type CompRef } from "../../lib/compDelete";

const LABEL = { league: "Delete league", cup: "Delete Ryder Cup", outing: "Delete outing", tournament: "Delete tournament" };
export async function deleteComp(c: CompRef, name: string, onStart?: () => void): Promise<boolean> {
  const p = await askDelete(c, false);
  if (!p.ok && !p.deleted) { void askNotice(p.message || "GS2 can't delete this right now.", { title: "Not deleted" }); return false; }
  if (p.preview) {
    if (!(await askConfirm(deleteText(c.kind, p.counts), { title: `Delete ${p.name || name}?`, confirmLabel: "Delete", danger: true }))) return false;
    onStart?.();
    const d = await askDelete(c, true);
    if (!d.ok && !d.deleted) { void askNotice(d.message || "GS2 can't delete this right now.", { title: "Not deleted" }); return false; }
  }
  forgetDeleted(c);
  return true;
}
export default function DeleteComp({ comp, name, onDeleted, className = "lgx-link danger" }: { comp: CompRef; name: string; onDeleted: () => void; className?: string }) {
  const [busy, setBusy] = useState<"" | "asking" | "deleting">("");
  return (
    <button type="button" className={"p15-del " + className} data-testid={"delete-" + comp.kind} disabled={!!busy}
      onClick={async () => { setBusy("asking"); const gone = await deleteComp(comp, name, () => setBusy("deleting")); setBusy(""); if (gone) onDeleted(); }}>
      <Trash2 size={15} aria-hidden="true" /> {busy === "deleting" ? "Deleting…" : LABEL[comp.kind]}
    </button>
  );
}
