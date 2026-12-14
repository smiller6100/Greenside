import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X, Plus, Check, UserPlus, AtSign } from "lucide-react";
import { findGolfer } from "../lib/account";

// One shared player-selection sheet for everyday rounds, leagues, outings, Ryder Cup and future
// tournaments. Identity + duplicate detection use stable account IDs where we have them (friends and
// username lookups), falling back to a normalized name for recent partners and guests. The signed-in
// golfer is never offered here — the caller includes them implicitly and passes their key in `existingKeys`.
export type PickedGolfer = { key: string; name: string; hcp?: string; acctId?: string; guest?: boolean };

const USERNAME_Q = /^[a-z0-9_]{3,20}$/;
export const nameKey = (s: string) => "name:" + s.trim().toLowerCase();
export const acctKey = (id: string) => "acct:" + id;

export default function AddGolfers({ open, onClose, onConfirm, friends, recent, existingKeys, maxAdd, signedIn }: {
  open: boolean;
  onClose: () => void;
  onConfirm: (picks: PickedGolfer[]) => void;
  friends: { id: string; name: string; hcp?: any }[];
  recent: { name: string; hcp?: any }[];
  existingKeys: Set<string>; // self + already-added partners, so neither can be added twice
  maxAdd: number;            // how many more golfers may be added right now (0 = full)
  signedIn: boolean;
}) {
  const [q, setQ] = useState("");
  const [staged, setStaged] = useState<PickedGolfer[]>([]);
  const [hit, setHit] = useState<PickedGolfer | "none" | "rate" | "error" | null>(null);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<Element | null>(null);
  const lookupSeq = useRef(0); // bumped per lookup so a stale async response is ignored

  useEffect(() => {
    if (open) {
      restoreRef.current = document.activeElement;      // for focus restoration on close
      setQ(""); setStaged([]); setHit(null); setSearching(false);
      lookupSeq.current++;                               // invalidate any in-flight lookup from a prior open
      setTimeout(() => inputRef.current?.focus(), 60);
    } else if (restoreRef.current instanceof HTMLElement) {
      restoreRef.current.focus();                        // restore focus to the opener when closing
    }
  }, [open]);
  // A new query invalidates a previous username lookup (and any in-flight response).
  useEffect(() => { setHit(null); lookupSeq.current++; }, [q]);

  const ql = q.trim().toLowerCase();
  const uq = ql.replace(/^@+/, "");                      // usernames accepted with or without a leading "@"
  const canLookup = signedIn && USERNAME_Q.test(uq);
  // These memos must run on every render (before any early return) so the hook order never changes.
  const friendRows = useMemo(() => friends.filter((f) => f.name && (!ql || f.name.toLowerCase().includes(ql) || f.name.toLowerCase().includes(uq))), [friends, ql, uq]);
  const friendNames = useMemo(() => new Set(friends.map((f) => (f.name || "").toLowerCase())), [friends]);
  const recentRows = useMemo(
    () => recent.filter((r) => r.name && !friendNames.has(r.name.toLowerCase()) && (!ql || r.name.toLowerCase().includes(ql))),
    [recent, friendNames, ql]
  );

  if (!open) return null;

  const stagedKeys = new Set(staged.map((p) => p.key));
  const isTaken = (key: string) => existingKeys.has(key) || stagedKeys.has(key);
  const canAddMore = staged.length < maxAdd;
  const hitGolfer = hit && typeof hit === "object" ? hit : null;

  const toggle = (p: PickedGolfer) => {
    if (stagedKeys.has(p.key)) { setStaged((s) => s.filter((x) => x.key !== p.key)); return; }
    if (existingKeys.has(p.key) || !canAddMore) return;
    setStaged((s) => [...s, p]);
  };

  const runLookup = async () => {
    if (!canLookup || searching) return;
    const seq = ++lookupSeq.current;
    setSearching(true); setHit(null);
    const res = await findGolfer(uq);
    if (seq !== lookupSeq.current) return;               // a newer query/close superseded this — drop it
    setSearching(false);
    if (res.status === "found") setHit({ key: acctKey(res.id), name: res.name, acctId: res.id });
    else setHit(res.status); // "none" | "rate" | "error"
  };

  const addGuest = () => {
    const name = q.trim(); if (!name) return;
    const p: PickedGolfer = { key: nameKey(name), name, guest: true };
    if (isTaken(p.key)) return;
    toggle(p);
    setQ("");
  };

  // Enter prefers a registered-golfer result over creating a guest, so a search is never lost to a guess.
  const onEnter = () => {
    if (hitGolfer) { toggle(hitGolfer); setQ(""); return; }
    if (canLookup) { runLookup(); return; }
    if (q.trim()) addGuest();
  };

  // Keep Tab focus inside the sheet, and let Escape close it.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
    if (e.key !== "Tab" || !sheetRef.current) return;
    const f = Array.from(sheetRef.current.querySelectorAll<HTMLElement>('button,input,[tabindex]:not([tabindex="-1"])')).filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  };

  const Row = ({ p, sub }: { p: PickedGolfer; sub?: string }) => {
    const on = stagedKeys.has(p.key);
    const already = existingKeys.has(p.key);
    const blocked = already || (!on && !canAddMore);
    return (
      <button className={`ag-row ${on ? "on" : ""}`} disabled={blocked && !already} onClick={() => toggle(p)} aria-pressed={on}>
        <span className="ag-av">{(p.name || "?").slice(0, 1).toUpperCase()}</span>
        <span className="ag-nm">{p.name}{sub ? <em>{sub}</em> : null}</span>
        {already ? <span className="ag-added">Added</span>
          : on ? <Check size={18} strokeWidth={3} className="ag-ck" />
          : <Plus size={18} strokeWidth={2.6} className="ag-pl" />}
      </button>
    );
  };

  return (
    <div className="modal" onClick={onClose} onKeyDown={onKeyDown}>
      <div className="sheet ag-sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-label="Add golfers" onClick={(e) => e.stopPropagation()}>
        <div className="ag-head">
          <h3>Add golfers</h3>
          <button className="ag-x" onClick={onClose} aria-label="close"><X size={20} /></button>
        </div>

        <div className="ag-search">
          <Search size={17} />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value.slice(0, 40))}
            placeholder={signedIn ? "Search name or @username" : "Search or type a name"}
            autoCapitalize="words" autoCorrect="off" spellCheck={false}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onEnter(); } }} />
          {q && <button className="ag-clr" onClick={() => setQ("")} aria-label="clear"><X size={15} /></button>}
        </div>

        {staged.length > 0 && (
          <div className="ag-staged">
            {staged.map((p) => (
              <button key={p.key} className="ag-chip" onClick={() => toggle(p)}>{p.name}<X size={13} strokeWidth={2.8} /></button>
            ))}
          </div>
        )}
        {!canAddMore && <div className="ag-note">That's the maximum for this round.</div>}

        <div className="ag-scroll">
          {friendRows.length > 0 && (
            <div className="ag-sec">
              <div className="ag-lbl">Friends</div>
              {friendRows.map((f) => <Row key={acctKey(f.id)} p={{ key: acctKey(f.id), name: f.name, hcp: f.hcp != null ? String(f.hcp) : undefined, acctId: f.id }} />)}
            </div>
          )}
          {recentRows.length > 0 && (
            <div className="ag-sec">
              <div className="ag-lbl">Recent partners</div>
              {recentRows.map((r) => <Row key={nameKey(r.name)} p={{ key: nameKey(r.name), name: r.name, hcp: r.hcp != null ? String(r.hcp) : undefined }} />)}
            </div>
          )}

          {/* Find a registered golfer by exact username (privacy-safe — no fuzzy directory). Offered whenever
              the query is a valid username, even if it also matches a local friend/recent. */}
          {canLookup && (
            <div className="ag-sec">
              <div className="ag-lbl">Registered golfer</div>
              {hitGolfer ? (
                <Row p={hitGolfer} sub={"@" + uq} />
              ) : (
                <button className="ag-find" onClick={runLookup} disabled={searching}>
                  {searching ? <span className="spin xs" /> : <AtSign size={16} />} {searching ? "Searching…" : `Find @${uq}`}
                </button>
              )}
              {hit === "none" && <div className="ag-hint">No golfer found with the exact username @{uq}.</div>}
              {hit === "rate" && <div className="ag-hint">Too many lookups just now — wait a moment and try again.</div>}
              {hit === "error" && <div className="ag-hint">Couldn’t reach the server — check your connection and retry.</div>}
            </div>
          )}
          {signedIn && ql && !canLookup && (
            <div className="ag-hint">To find a registered golfer, type their exact username (3–20 letters, numbers or underscores).</div>
          )}

          {/* Add anyone as a guest (no account needed). */}
          {q.trim() && !isTaken(nameKey(q)) && (
            <button className="ag-guest" onClick={addGuest} disabled={!canAddMore}>
              <UserPlus size={16} /> Add “{q.trim()}” as a guest
            </button>
          )}

          {!friendRows.length && !recentRows.length && !q.trim() && (
            <div className="ag-empty">Search for a friend, a recent partner{signedIn ? ", or @username" : ""} — or type a name to add a guest.</div>
          )}
        </div>

        <div className="ag-foot">
          <button className="ag-cancel" onClick={onClose}>Cancel</button>
          <button className="ag-done" onClick={() => { onConfirm(staged); onClose(); }} disabled={staged.length === 0}>
            {staged.length ? `Add ${staged.length} golfer${staged.length > 1 ? "s" : ""}` : "Add golfers"}
          </button>
        </div>
      </div>
    </div>
  );
}
