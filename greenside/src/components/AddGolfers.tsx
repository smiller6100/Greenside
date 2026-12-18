import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Search, X, Plus, Check, UserPlus, AtSign } from "lucide-react";
import { findGolfer, getAccount, authHeaders } from "../lib/account";

// One shared player-selection sheet for everyday rounds, leagues, outings, Ryder Cup and future
// tournaments. Identity + duplicate detection use stable account IDs where we have them (friends and
// username lookups), falling back to a normalized name for recent partners and guests. The signed-in
// golfer is never offered here — the caller includes them implicitly and passes their key in `existingKeys`.
export type PickedGolfer = { key: string; name: string; hcp?: string; acctId?: string; guest?: boolean; email?: string; phone?: string };
// R-SHARED-2 — per-format extensions. Every one is optional, so everyday Home renders exactly as before.
//  fields: capture a handicap and/or contact details for each selected golfer (staged rows become editable).
//  sides:  an "Add to" segmented choice (e.g. Ryder Cup Unassigned / Team A / Team B), returned with the picks.
//  top:    a format-specific slot above the search (e.g. registration's Individual / Group choice).
export type FieldPolicy = "off" | "optional" | "required";
export type GolferFields = { hcp?: boolean; email?: FieldPolicy; phone?: FieldPolicy };
export type PickerSide = { id: string; label: string; color?: string };
// A confirm handler may be async: returning false (or an error string) keeps the sheet open with the
// staged golfers intact, so a server refusal never silently loses what the organizer picked.
type ConfirmResult = void | boolean | string;

// Friends (from the signed-in account) + recent partners (this device's profile) for screens other than
// everyday Home, which already loads both itself. Read-only; no new endpoints.
export function useGolferSources(enabled = true) {
  const [friends, setFriends] = useState<{ id: string; name: string; hcp?: any }[]>([]);
  const [recent, setRecent] = useState<{ name: string; hcp?: any }[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const a = getAccount();
    try {
      const raw = localStorage.getItem(a && a.id ? `gs:profile:${a.id}` : "gs:profile");
      const prof = raw ? JSON.parse(raw) : {};
      if (Array.isArray(prof.recent)) setRecent(prof.recent);
    } catch { /* */ }
    if (a) (async () => {
      try {
        const r = await fetch("/api/account/me", { headers: authHeaders() });
        const d: any = r.ok ? await r.json() : null;
        if (alive && d && Array.isArray(d.friends)) setFriends(d.friends);
      } catch { /* offline: picker still offers search, @username and guests */ }
    })();
    return () => { alive = false; };
  }, [enabled]);
  return { friends, recent, signedIn: !!getAccount() };
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const USERNAME_Q = /^[a-z0-9_]{3,20}$/;
export const nameKey = (s: string) => "name:" + s.trim().toLowerCase();
export const acctKey = (id: string) => "acct:" + id;

export default function AddGolfers({ open, onClose, onConfirm, friends, recent, existingKeys, maxAdd, signedIn,
  title = "Add golfers", fields, sides, defaultSide, top, lookup = true, fullNote = "That's the maximum for this round.", nameMax = 40 }: {
  open: boolean;
  onClose: () => void;
  onConfirm: (picks: PickedGolfer[], side?: string) => ConfirmResult | Promise<ConfirmResult>;
  friends: { id: string; name: string; hcp?: any }[];
  recent: { name: string; hcp?: any }[];
  existingKeys: Set<string>; // self + already-added partners, so neither can be added twice
  maxAdd: number;            // how many more golfers may be added right now (0 = full)
  signedIn: boolean;
  title?: string;
  fields?: GolferFields;
  sides?: PickerSide[];
  defaultSide?: string;
  top?: ReactNode;
  lookup?: boolean;          // offer exact-@username lookup (off where a linked account can't be stored)
  fullNote?: string;
  nameMax?: number;          // longest name the format stores (registration keeps 60; rounds 40)
}) {
  const [q, setQ] = useState("");
  const [side, setSide] = useState<string | undefined>(defaultSide ?? sides?.[0]?.id);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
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
      setQ(""); setStaged([]); setHit(null); setSearching(false); setErr(null); setSaving(false);
      setSide(defaultSide ?? sides?.[0]?.id);
      lookupSeq.current++;                               // invalidate any in-flight lookup from a prior open
      setTimeout(() => inputRef.current?.focus(), 60);
    } else if (restoreRef.current instanceof HTMLElement) {
      restoreRef.current.focus();                        // restore focus to the opener when closing
    }
  }, [open]);
  // A new query invalidates a previous username lookup (and any in-flight response).
  useEffect(() => { setHit(null); lookupSeq.current++; }, [q]);
  // If the limit shrinks while open (e.g. registration switches Group -> Individual), drop the overflow.
  useEffect(() => { setStaged((s) => (s.length > Math.max(0, maxAdd) ? s.slice(0, Math.max(0, maxAdd)) : s)); }, [maxAdd]);
  // A chosen side that is no longer offered (e.g. a draft went live) falls back to the first option.
  useEffect(() => { if (sides && !sides.some((x) => x.id === side)) setSide(sides[0]?.id); }, [sides, side]);

  const ql = q.trim().toLowerCase();
  const uq = ql.replace(/^@+/, "");                      // usernames accepted with or without a leading "@"
  const canLookup = lookup && signedIn && USERNAME_Q.test(uq);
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
  const editable = !!(fields && (fields.hcp || (fields.email && fields.email !== "off") || (fields.phone && fields.phone !== "off")));
  const setField = (key: string, f: "hcp" | "email" | "phone", v: string) => setStaged((s) => s.map((p) => (p.key === key ? { ...p, [f]: v } : p)));
  const hcpBad = (v?: string) => !!v && (!/^\d{1,2}(\.\d)?$/.test(v) || Number(v) > 54);
  const emailBad = (v?: string) => !!v && !EMAIL_RE.test(v.trim());
  const missing = (p: PickedGolfer) =>
    (fields?.email === "required" && !(p.email || "").trim()) || (fields?.phone === "required" && !(p.phone || "").trim());
  const invalid = staged.some((p) => (fields?.hcp && hcpBad(p.hcp)) || (fields?.email && fields.email !== "off" && emailBad(p.email)) || missing(p));
  const confirm = async () => {
    if (!staged.length || invalid || saving) return;
    setErr(null); setSaving(true);
    let res: ConfirmResult;
    try { res = await onConfirm(staged.map((p) => ({ ...p, name: p.name.trim(), email: p.email?.trim() || undefined, phone: p.phone?.trim() || undefined, hcp: p.hcp?.trim() || undefined })), side); }
    catch { res = false; }
    setSaving(false);
    if (res === false || typeof res === "string") { setErr(typeof res === "string" ? res : "Not saved — check your connection and try again."); return; }
    onClose();
  };

  const toggle = (p: PickedGolfer) => {
    if (stagedKeys.has(p.key)) { setStaged((s) => s.filter((x) => x.key !== p.key)); return; }
    if (existingKeys.has(p.key) || !canAddMore) return;
    if (fields?.hcp) { const n = Number(p.hcp); p = { ...p, hcp: p.hcp != null && p.hcp !== "" && Number.isFinite(n) && n >= 0 ? String(Math.min(54, Math.round(n * 10) / 10)) : "" }; }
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
    <div className="modal ag-modal" onClick={onClose} onKeyDown={onKeyDown}>
      <div className={`sheet ag-sheet${editable ? " ag-wide" : ""}`} ref={sheetRef} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="ag-head">
          <h3>{title}</h3>
          <button className="ag-x" onClick={onClose} aria-label="close"><X size={20} /></button>
        </div>

        {top}
        {sides && sides.length > 1 && (
          <div className="ag-sides" role="radiogroup" aria-label="Add to">
            <span className="ag-sides-l">Add to</span>
            {sides.map((sd) => (
              <button key={sd.id} role="radio" aria-checked={side === sd.id} className={side === sd.id ? "on" : ""} onClick={() => setSide(sd.id)}>
                {sd.color && <i style={{ background: sd.color }} />}<span>{sd.label}</span>
              </button>
            ))}
          </div>
        )}

        <div className="ag-search">
          <Search size={17} />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value.slice(0, nameMax))}
            placeholder={lookup && signedIn ? "Search name or @username" : !lookup && !friends.length && !recent.length ? "Golfer's name" : "Search or type a name"}
            autoCapitalize="words" autoCorrect="off" spellCheck={false}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onEnter(); } }} />
          {q && <button className="ag-clr" onClick={() => setQ("")} aria-label="clear"><X size={15} /></button>}
        </div>

        {staged.length > 0 && editable && (
          <div className="ag-slist">
            {staged.map((p) => (
              <div key={p.key} className="ag-srow">
                <div className="ag-srow-h">
                  <span className="ag-av sm">{(p.name || "?").slice(0, 1).toUpperCase()}</span>
                  <span className="ag-snm" title={p.name}>{p.name}{!lookup ? null : p.acctId ? <em>Account</em> : p.guest ? <em>Guest</em> : null}</span>
                  <button className="ag-srm" onClick={() => toggle(p)} aria-label={`Remove ${p.name}`}><X size={15} strokeWidth={2.6} /></button>
                </div>
                <div className="ag-sfields">
                  {fields?.hcp && (
                    <label className={`ag-f ag-f-hcp${hcpBad(p.hcp) ? " bad" : ""}`}><span>Handicap</span>
                      <input inputMode="decimal" value={p.hcp ?? ""} placeholder="0" aria-label={`Handicap for ${p.name}`}
                        onChange={(e) => setField(p.key, "hcp", e.target.value.replace(/[^0-9.]/g, "").slice(0, 4))} /></label>
                  )}
                  {fields?.email && fields.email !== "off" && (
                    <label className={`ag-f${emailBad(p.email) || (fields.email === "required" && !(p.email || "").trim()) ? " bad" : ""}`}><span>Email{fields.email === "required" ? "" : " (optional)"}</span>
                      <input type="email" value={p.email ?? ""} maxLength={120} aria-label={`Email for ${p.name}`}
                        onChange={(e) => setField(p.key, "email", e.target.value)} /></label>
                  )}
                  {fields?.phone && fields.phone !== "off" && (
                    <label className={`ag-f${fields.phone === "required" && !(p.phone || "").trim() ? " bad" : ""}`}><span>Phone{fields.phone === "required" ? "" : " (optional)"}</span>
                      <input type="tel" value={p.phone ?? ""} maxLength={24} aria-label={`Phone for ${p.name}`}
                        onChange={(e) => setField(p.key, "phone", e.target.value)} /></label>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        {staged.length > 0 && !editable && (
          <div className="ag-staged">
            {staged.map((p) => (
              <button key={p.key} className="ag-chip" onClick={() => toggle(p)}>{p.name}<X size={13} strokeWidth={2.8} /></button>
            ))}
          </div>
        )}
        {!canAddMore && <div className="ag-note">{fullNote}</div>}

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
          {lookup && signedIn && ql && !canLookup && (
            <div className="ag-hint">To find a registered golfer, type their exact username (3–20 letters, numbers or underscores).</div>
          )}

          {/* Add anyone as a guest (no account needed). */}
          {q.trim() && !isTaken(nameKey(q)) && (
            <button className="ag-guest" onClick={addGuest} disabled={!canAddMore}>
              <UserPlus size={16} /> Add “{q.trim()}”{lookup ? " as a guest" : ""}
            </button>
          )}

          {!friendRows.length && !recentRows.length && !q.trim() && !(staged.length && !lookup && !friends.length && !recent.length) && (
            <div className="ag-empty">{!lookup && !friends.length && !recent.length
              ? "Type each golfer's name, then press Enter or tap Add."
              : <>Search for a friend, a recent partner{canLookupAny(lookup, signedIn) ? ", or @username" : ""} — or type a name to add a guest.</>}</div>
          )}
        </div>

        {err && <div className="ag-err" role="alert">{err}</div>}
        <div className="ag-foot">
          <button className="ag-cancel" onClick={onClose}>Cancel</button>
          <button className="ag-done" onClick={confirm} disabled={staged.length === 0 || invalid || saving}>
            {saving ? "Saving…" : staged.length ? `Add ${staged.length} golfer${staged.length > 1 ? "s" : ""}` : "Add golfers"}
          </button>
        </div>
      </div>
    </div>
  );
}

const canLookupAny = (lookup: boolean, signedIn: boolean) => lookup && signedIn;
