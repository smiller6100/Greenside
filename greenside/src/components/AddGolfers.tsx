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
  const [hit, setHit] = useState<PickedGolfer | "none" | null>(null);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) { setQ(""); setStaged([]); setHit(null); setSearching(false); setTimeout(() => inputRef.current?.focus(), 60); }
  }, [open]);
  // A new query invalidates a previous username lookup.
  useEffect(() => { setHit(null); }, [q]);

  const ql = q.trim().toLowerCase();
  // These memos must run on every render (before any early return) so the hook order never changes.
  const friendRows = useMemo(() => friends.filter((f) => f.name && (!ql || f.name.toLowerCase().includes(ql))), [friends, ql]);
  const friendNames = useMemo(() => new Set(friends.map((f) => (f.name || "").toLowerCase())), [friends]);
  const recentRows = useMemo(
    () => recent.filter((r) => r.name && !friendNames.has(r.name.toLowerCase()) && (!ql || r.name.toLowerCase().includes(ql))),
    [recent, friendNames, ql]
  );

  if (!open) return null;

  const stagedKeys = new Set(staged.map((p) => p.key));
  const isTaken = (key: string) => existingKeys.has(key) || stagedKeys.has(key);
  const canAddMore = staged.length < maxAdd;

  const toggle = (p: PickedGolfer) => {
    if (stagedKeys.has(p.key)) { setStaged((s) => s.filter((x) => x.key !== p.key)); return; }
    if (existingKeys.has(p.key) || !canAddMore) return;
    setStaged((s) => [...s, p]);
  };

  const localMatch = friendRows.length > 0 || recentRows.length > 0;
  const canLookup = signedIn && USERNAME_Q.test(ql);

  const runLookup = async () => {
    if (!canLookup) return;
    setSearching(true); setHit(null);
    const g = await findGolfer(ql);
    setSearching(false);
    setHit(g ? { key: acctKey(g.id), name: g.name, acctId: g.id } : "none");
  };

  const addGuest = () => {
    const name = q.trim(); if (!name) return;
    const p: PickedGolfer = { key: nameKey(name), name, guest: true };
    if (isTaken(p.key)) return;
    toggle(p);
    setQ("");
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
    <div className="modal" onClick={onClose}>
      <div className="sheet ag-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="ag-head">
          <h3>Add golfers</h3>
          <button className="ag-x" onClick={onClose} aria-label="close"><X size={20} /></button>
        </div>

        <div className="ag-search">
          <Search size={17} />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value.slice(0, 40))}
            placeholder={signedIn ? "Search name or @username" : "Search or type a name"}
            autoCapitalize="words" autoCorrect="off" spellCheck={false}
            onKeyDown={(e) => { if (e.key === "Enter") { if (canLookup && !localMatch) runLookup(); else addGuest(); } }} />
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

          {/* Find a registered golfer by exact username (privacy-safe — no fuzzy directory). */}
          {signedIn && ql && !localMatch && (
            <div className="ag-sec">
              <div className="ag-lbl">Registered golfer</div>
              {hit && hit !== "none" ? (
                <Row p={hit} sub="@found" />
              ) : canLookup ? (
                <button className="ag-find" onClick={runLookup} disabled={searching}>
                  {searching ? <span className="spin xs" /> : <AtSign size={16} />} {searching ? "Searching…" : `Find @${ql}`}
                </button>
              ) : (
                <div className="ag-hint">Usernames are 3–20 characters — letters, numbers or underscores.</div>
              )}
              {hit === "none" && <div className="ag-hint">No golfer found with that exact username.</div>}
            </div>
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
