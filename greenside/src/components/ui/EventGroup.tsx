// P14-J — the one group card of every event dashboard. Collapsed until the person opens it; the header says the group,
// its starting hole, how many golfers and how many have checked in. What is open lives in useOpenGroups, keyed by the
// group, and only a tap changes it: a live update redraws the numbers and nothing else.
import { useCallback, useState, type HTMLAttributes, type ReactNode } from "react";
import { ChevronDown, MapPin, UserCheck, Users } from "lucide-react";

/** Which groups are open. `searching`: the person is looking for a name, so matching groups start open until tapped shut. */
export function useOpenGroups(searching = false) {
  const [st, setSt] = useState<Record<string, boolean>>({});
  const pre = searching ? "?" : "=";
  const isOpen = (g: string) => st[pre + g] ?? searching;
  const toggle = useCallback((g: string) => setSt((s) => ({ ...s, [pre + g]: !(s[pre + g] ?? searching) })), [pre, searching]);
  return { isOpen, toggle };
}

export function EventGroup({ id, name, note, start, count, of, checkedIn, open, onToggle, tags, aside, head, className = "", children, box }: {
  id: string; name: ReactNode; note?: ReactNode;      // note: a short second line (its number, tee time, status)
  start?: string | null;                              // "4", "4A" or a ready text such as "Hole 4 (A)"
  count: number; of?: number;                         // golfers, and the places when that matters
  checkedIn?: number | null;                          // null / absent: this event keeps no check-in
  open: boolean; onToggle: () => void;
  tags?: ReactNode; aside?: ReactNode;                // aside: a control beside the header (lock, menu), never inside it
  head?: ReactNode;                                   // replaces the header (renaming)
  className?: string; children?: ReactNode; box?: HTMLAttributes<HTMLElement>;
}) {
  const hole = start ? (/^\d/.test(start) ? `Hole ${start}` : start) : "";
  const all = checkedIn != null && count > 0 && checkedIn >= count;
  return (
    <section {...box} className={`eg${open ? " open" : ""}${className ? " " + className : ""}`} data-group={id} aria-label={typeof name === "string" ? name : `Group ${id}`}>
      <div className="eg-head">
        {head || <button type="button" className="eg-tog" aria-expanded={open} onClick={onToggle}>
          <span className="eg-tx"><b className="eg-nm">{name}</b>{note && <small className="eg-note">{note}</small>}</span>
          <span className="eg-meta">
            {tags}
            {hole && <span className="eg-hole"><MapPin size={13} aria-hidden="true" />{hole}</span>}
            <span className="eg-n" title="Golfers"><Users size={13} aria-hidden="true" />{count}{of ? `/${of}` : ""}<span className="sr-only"> golfers</span></span>
            {checkedIn != null && <span className={`eg-ci${all ? " all" : ""}`} title="Checked in"><UserCheck size={13} aria-hidden="true" />{checkedIn}/{count}<span className="sr-only"> checked in</span></span>}
          </span>
          <ChevronDown size={18} className="eg-chev" aria-hidden="true" />
        </button>}
        {aside}
      </div>
      {open && <div className="eg-body">{children}</div>}
    </section>
  );
}
