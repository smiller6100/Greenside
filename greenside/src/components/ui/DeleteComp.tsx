// P15-E — the one control that removes a whole league, Ryder Cup, outing or tournament from its lists. It asks the server
// first: something unused or unfinished is deleted; something with final results is archived, and can be restored.
import { useState } from "react";
import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { askConfirm, askNotice } from "./ask9";
import { archiveText, askDelete, deleteText, forgetDeleted, type CompRef } from "../../lib/compDelete";
import { isArchived, setArchived } from "../../lib/archive";
import { staleClubComps } from "../../lib/facilityComp";

const NOUN = { league: "league", cup: "Ryder Cup", outing: "outing", tournament: "tournament" };
type Done = "deleted" | "archived" | "restored" | null;
export async function deleteComp(c: CompRef, name: string, onStart?: (what: string) => void): Promise<Done> {
  const p = await askDelete(c, "ask"), no = (m: string | undefined, title: string): null => { void askNotice(m || "GS2 can't do that right now.", { title }); return null; };
  if (!p.ok && !p.deleted) return no(p.message, isArchived(c.kind, c.code) ? "Not restored" : "Not deleted");
  const nm = p.name || name;
  if (p.preview && !p.deleted && (p.official || p.archived)) {
    const back = isArchived(c.kind, c.code); // what the button said: pressing Archive again after a lost answer never restores
    if (!back && !p.archived && !(await askConfirm(archiveText(c.kind), { title: `Archive ${nm}?`, confirmLabel: "Archive" }))) return null;
    onStart?.(back ? "Restoring…" : "Archiving…");
    const d = await askDelete(c, back ? "restore" : "archive"); if (!d.ok) return no(d.message, d.unsure ? "Not confirmed" : back ? "Not restored" : "Not archived");
    setArchived(c.kind, c.code, !back); staleClubComps(); return back ? "restored" : "archived";
  }
  if (p.preview) {
    if (!p.deleted && !(await askConfirm(deleteText(c.kind, p.counts), { title: `Delete ${nm}?`, confirmLabel: "Delete", danger: true }))) return null; // already deleted: this only finishes it
    onStart?.("Deleting…");
    const d = await askDelete(c, "delete");
    if (d.official) return no(d.message, "Not deleted"); // it became final while the question was open
    if (!d.ok && !d.deleted) return no(d.message, d.unsure ? "Not confirmed" : "Not deleted");
  }
  forgetDeleted(c);
  return "deleted";
}
/** `final`: this screen already knows that it has final results. */
export default function DeleteComp({ comp, name, onDeleted, final, className = "lgx-link danger" }: { comp: CompRef; name: string; onDeleted: () => void; final?: boolean; className?: string }) {
  const [busy, setBusy] = useState(""), put = isArchived(comp.kind, comp.code), keep = put || !!final, Icon = put ? ArchiveRestore : keep ? Archive : Trash2;
  return (
    <button type="button" className={"p15-del " + (keep ? className.replace(/ ?\bdanger\b/, "") : className)} data-testid={"delete-" + comp.kind} disabled={!!busy}
      onClick={async () => { setBusy(" "); const done = await deleteComp(comp, name, setBusy); setBusy(""); if (done === "deleted" || done === "archived") onDeleted(); }}>
      <Icon size={15} aria-hidden="true" /> {busy.trim() || `${put ? "Restore" : keep ? "Archive" : "Delete"} ${NOUN[comp.kind]}`}
    </button>
  );
}
