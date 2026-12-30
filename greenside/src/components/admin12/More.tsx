// The small "more" menu of the course workspace: what is needed now and then, one tap away, never on screen all the time.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
export type MoreItem = { label: string; icon?: ReactNode; on: () => void; off?: boolean; bad?: boolean; id?: string };
export default function More({ items, label = "More", id, head }: { head?: string; items: (MoreItem | null | false | undefined)[]; label?: string; id?: string }) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null), list = items.filter(Boolean) as MoreItem[];
  useEffect(() => { if (!open) return;
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); }, esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); ref.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", out); document.addEventListener("keydown", esc, true); return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc, true); }; }, [open]);
  return (
    <div className="mor" ref={ref} data-testid={id}>
      <button type="button" className={`cda-icon ${open ? "on" : ""}`} aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}><MoreHorizontal size={20} /></button>
      {open && <div className="mor-list" role="group" aria-label={label}>{head && <p className="mor-head" data-testid="mor-head">{head}</p>}{list.map((x) => <button key={x.label} type="button" className={x.bad ? "bad" : ""} disabled={x.off} data-testid={x.id} onClick={() => { setOpen(false); x.on(); }}>{x.icon}<span>{x.label}</span></button>)}</div>}
    </div>
  );
}
