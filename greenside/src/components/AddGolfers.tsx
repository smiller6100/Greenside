import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Sheet } from "./ui/Sheet"; // MODAL9
import { Search, X, Check, UserPlus } from "lucide-react";
import { getAccount, authHeaders } from "../lib/account";
import { friendList, golferFind } from "../lib/friendsApi";
import { knownHcp } from "../lib/hcp";

// One shared player-selection sheet for everyday rounds, plans, leagues, outings and the Ryder Cup. It only selects:
// one list, one card per golfer; a tap selects it, another tap takes it back. Handicaps and contact details are set
// where the golfers land (round setup, roster, registration). Identity is the account id where there is one, else the
// typed name: a saved partner and an account with the same name are two people and stay two cards. The signed-in golfer
// is never offered here; the caller includes them implicitly and passes their key in `existingKeys`.
/** hcp: their saved handicap; absent = not known, and the caller must show it as not set (never as 0). */
export type PickedGolfer = { key: string; name: string; hcp?: string; acctId?: string; guest?: boolean };
//  sides:  an "Add to" segmented choice (e.g. Ryder Cup Unassigned / Team A / Team B), returned with the picks.
//  top:    a format-specific slot above the search (e.g. registration's Individual / Group choice).
export type PickerSide = { id: string; label: string; color?: string };
export type SourceGolfer = { id: string; name: string; hcp?: any };
export type SourcePartner = { name: string; hcp?: any; acctId?: string };
// A confirm handler may be async: returning false (or an error string) keeps the sheet open with the
// selected golfers intact, so a server refusal never silently loses what the organizer picked.
type ConfirmResult = void | boolean | string;

// The account's golfer list + recent partners (this device's profile) for screens other than everyday Home, which
// already loads both itself. Read-only; no new endpoints.
export function useGolferSources(enabled = true) {
  const [friends, setFriends] = useState<SourceGolfer[]>([]);
  const [recent, setRecent] = useState<SourcePartner[]>([]);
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

export const nameKey = (s: string) => "name:" + s.trim().toLowerCase();
export const acctKey = (id: string) => "acct:" + id;

// ---- finding a golfer who isn't in the list. The one place that asks the server: a wider search plugs in here.
export type FoundGolfer = { id: string; name: string; username?: string | null };
export type FindResult = { status: "ok"; golfers: FoundGolfer[] } | { status: "rate" | "error" };
export async function lookupGolfers(q: string): Promise<FindResult> {
  const r = await golferFind(q); // P14-A: an exact username or code, or part of a name its owner lets golfers search
  return r.ok ? { status: "ok", golfers: r.golfers } : { status: r.error === "rate" ? "rate" : "error" };
}

type Kind = "friend" | "golfer" | "partner" | "guest";
const KIND: Record<Kind, string> = { friend: "Friend", golfer: "GS2 golfer", partner: "Saved partner", guest: "Guest" };
type Card = PickedGolfer & { kind: Kind; user?: string };

export default function AddGolfers({ open, onClose, onConfirm, friends, recent, existingKeys, maxAdd, signedIn,
  title = "Add golfers", sides, defaultSide, top, lookup = true, fullNote = "That's the maximum for this round.", nameMax = 40 }: {
  open: boolean;
  onClose: () => void;
  onConfirm: (picks: PickedGolfer[], side?: string) => ConfirmResult | Promise<ConfirmResult>;
  friends: SourceGolfer[];   // the account's golfer list: accepted friends AND other accounts saved to it
  recent: SourcePartner[];
  existingKeys: Set<string>; // self + already-added partners, so neither can be added twice
  maxAdd: number;            // how many more golfers may be added right now (0 = full)
  signedIn: boolean;
  title?: string;
  sides?: PickerSide[];
  defaultSide?: string;
  top?: ReactNode;
  lookup?: boolean;          // offer @username lookup (off where a linked account can't be stored)
  fullNote?: string;
  nameMax?: number;          // longest name the format stores (registration keeps 60; rounds 40)
}) {
  const [q, setQ] = useState("");
  const [side, setSide] = useState<string | undefined>(defaultSide ?? sides?.[0]?.id);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);           // keys, in the order they were tapped
  const [extras, setExtras] = useState<Card[]>([]);             // golfers this list didn't have: typed in, or found by username
  const [accepted, setAccepted] = useState<{ id: string; name: string }[] | null>(null); // null = not known (offline)
  const [answer, setAnswer] = useState<{ q: string; res: FindResult } | null>(null);
  const found = answer && answer.q === q.trim() ? answer.res : null;   // an answer counts only for the words it was asked for
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<Element | null>(null);
  const lookRef = useRef<() => Promise<void>>(async () => {});
  const lookupSeq = useRef(0); // bumped per lookup so a stale async response is ignored
  const selfId = getAccount()?.id;

  useEffect(() => {
    if (open) {
      restoreRef.current = document.activeElement;      // for focus restoration on close
      setQ(""); setPicked([]); setExtras([]); setAnswer(null); setSearching(false); setErr(null); setSaving(false);
      setSide(defaultSide ?? sides?.[0]?.id);
      lookupSeq.current++;                               // invalidate any in-flight lookup from a prior open
      setTimeout(() => inputRef.current?.focus(), 60);
    } else if (restoreRef.current instanceof HTMLElement) {
      restoreRef.current.focus();                        // restore focus to the opener when closing
    }
  }, [open]);
  // Who has accepted a friend request. The saved list also holds accounts that never did: those are "GS2 golfer".
  useEffect(() => {
    if (!open || !signedIn || !lookup) return;
    let on = true;
    void friendList().then((r) => { if (on && r.ok && Array.isArray(r.friends)) setAccepted(r.friends); });
    return () => { on = false; };
  }, [open, signedIn, lookup]);
  // A new query invalidates a previous lookup (and any in-flight response).
  useEffect(() => { setAnswer(null); setSearching(false); lookupSeq.current++; }, [q]);
  // ...and is looked up once the typing pauses. Nothing to press.
  const ready = open && lookup && signedIn && q.trim().replace(/^@+/, "").length >= 3;
  useEffect(() => { if (!ready) return; const t = setTimeout(() => void lookRef.current(), 300); return () => clearTimeout(t); }, [q, ready]);
  // If the limit shrinks while open (e.g. registration switches Group -> Individual), drop the overflow.
  useEffect(() => { setPicked((s) => (s.length > Math.max(0, maxAdd) ? s.slice(0, Math.max(0, maxAdd)) : s)); }, [maxAdd]);
  // A chosen side that is no longer offered (e.g. a draft went live) falls back to the first option.
  useEffect(() => { if (sides && !sides.some((x) => x.id === side)) setSide(sides[0]?.id); }, [sides, side]);

  // The one list. An account appears once, by id, with the handicap this phone last used for them.
  const cards = useMemo<Card[]>(() => {
    const byId = new Map<string, Card>();
    const acc = new Set((accepted || []).map((f) => f.id));
    for (const f of [...(accepted || []), ...friends] as SourceGolfer[]) {
      if (!f?.id || !f.name || f.id === selfId) continue;
      const h = knownHcp(f.hcp), c = byId.get(f.id);
      if (c) { if (h) c.hcp = h; continue; }
      byId.set(f.id, { key: acctKey(f.id), name: f.name, hcp: h, acctId: f.id, kind: acc.has(f.id) ? "friend" : "golfer" });
    }
    const partners = new Map<string, Card>();
    for (const r of recent) {
      if (!r?.name || r.acctId === selfId && selfId) continue;
      const h = knownHcp(r.hcp);
      if (r.acctId) { const c = byId.get(r.acctId); if (c) c.hcp ??= h; else byId.set(r.acctId, { key: acctKey(r.acctId), name: r.name, hcp: h, acctId: r.acctId, kind: "golfer" }); continue; }
      const key = nameKey(r.name); if (!partners.has(key)) partners.set(key, { key, name: r.name, hcp: h, kind: "partner" });
    }
    const all = [...byId.values()], had = new Set([...all.map((c) => c.key), ...partners.keys()]);
    return [...extras.filter((x) => !had.has(x.key)), ...all.filter((c) => c.kind === "friend"), ...all.filter((c) => c.kind !== "friend"), ...partners.values()];
  }, [friends, recent, accepted, extras, selfId]);

  const runLookup = async () => {
    const seq = ++lookupSeq.current;
    setSearching(true); setAnswer(null);
    const res = await lookupGolfers(q.trim());
    if (seq !== lookupSeq.current) return;               // a newer query/close superseded this — drop it
    setSearching(false); setAnswer({ q: q.trim(), res });
  };
  lookRef.current = runLookup;
  if (!open) return null;

  const ql = q.trim().toLowerCase();
  const uq = ql.replace(/^@+/, "");                      // usernames accepted with or without a leading "@"
  const canLookup = lookup && signedIn && uq.length >= 3;
  const shown = cards.filter((c) => !ql || c.name.toLowerCase().includes(ql) || c.name.toLowerCase().includes(uq) || c.user === uq);
  // A golfer the server found who is already in the list keeps that one card; it is shown even when their name doesn't match.
  const hits = found?.status === "ok" ? found.golfers.filter((g) => g.id !== selfId)
    .map((g): Card => ({ ...(cards.find((c) => c.key === acctKey(g.id)) || { key: acctKey(g.id), name: g.name, acctId: g.id, kind: "golfer" as Kind }), user: g.username || undefined }))
    .filter((h) => !shown.some((c) => c.key === h.key)) : [];
  const on = new Set(picked);
  const canAddMore = picked.length < maxAdd;

  const toggle = (c: Card) => {
    if (on.has(c.key)) { setPicked((s) => s.filter((k) => k !== c.key)); return; }
    if (existingKeys.has(c.key) || !canAddMore) return;
    setExtras((s) => (s.some((x) => x.key === c.key) || cards.some((x) => x.key === c.key) ? s : [c, ...s]));
    setPicked((s) => [...s, c.key]);
  };
  const confirm = async () => {
    if (!picked.length || saving) return;
    const picks = picked.map((k) => cards.find((c) => c.key === k)).filter((c): c is Card => !!c)
      .map((c): PickedGolfer => ({ key: c.key, name: c.name.trim(), hcp: c.hcp, acctId: c.acctId, guest: c.kind === "guest" || undefined }));
    setErr(null); setSaving(true);
    let res: ConfirmResult;
    try { res = await onConfirm(picks, side); } catch { res = false; }
    setSaving(false);
    if (res === false || typeof res === "string") { setErr(typeof res === "string" ? res : "Not saved. Check your connection and try again."); return; }
    onClose();
  };


  const clearTo = () => { setQ(""); inputRef.current?.focus(); listRef.current?.scrollTo({ top: 0 }); };
  const typed = q.trim(), typedKey = nameKey(typed);
  const canGuest = !!typed && !typed.startsWith("@") && !existingKeys.has(typedKey) && !cards.some((c) => c.key === typedKey);
  const addGuest = () => { if (!canGuest || !canAddMore) return; toggle({ key: typedKey, name: typed, kind: "guest" }); clearTo(); };

  // Enter never guesses between people. An exact username is that golfer; one word that could be a username is looked up
  // first; when golfers were found by name the keyboard gets out of the way so one can be tapped; else it is a guest.
  const onEnter = () => {
    const exact = hits.find((h) => h.user === uq);
    if (exact) { if (!on.has(exact.key)) toggle(exact); clearTo(); return; }
    if (hits.length) { inputRef.current?.blur(); return; }
    if (canLookup && !found && /^[a-z0-9_]{3,20}$/.test(uq)) { if (!searching) void runLookup(); return; }
    addGuest();
  };

  const row = (c: Card) => {
    const sel = on.has(c.key), already = existingKeys.has(c.key);
    return (
      <button key={c.key} type="button" className={`ag-row${sel ? " on" : ""}`} disabled={already || (!sel && !canAddMore)} aria-pressed={sel} data-kind={c.kind} onClick={() => toggle(c)}>
        <span className="ag-av" aria-hidden="true">{(c.name || "?").slice(0, 1).toUpperCase()}</span>
        <span className="ag-nm"><span className="ag-nmt">{c.name}</span>{lookup && <em>{KIND[c.kind]}{c.user ? ` · @${c.user}` : ""}{c.hcp ? ` · Hcp ${c.hcp}` : ""}</em>}</span>
        {already ? <span className="ag-added">Added</span> : <span className="ag-tick" aria-hidden="true">{sel && <Check size={16} strokeWidth={3.2} />}</span>}
      </button>
    );
  };

  return (
    /* MODAL9 — shared Sheet; golfers picked but not yet added are an unsaved change: closing asks first. */
    <Sheet title={title} backdropClassName="modal ag-modal" className="sheet ag-sheet" bodyClassName="m9-flex m9-agbody" headClassName="ag-head" closeClassName="ag-x"
      onClose={() => onClose()} dirty={picked.length > 0 && !saving} dirtyMessage={`Discard ${picked.length} golfer${picked.length === 1 ? "" : "s"} you picked?`}>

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
            placeholder={lookup && signedIn ? "Search name or @username" : !lookup && !cards.length ? "Golfer's name" : "Search or type a name"}
            autoCapitalize="words" autoCorrect="off" spellCheck={false} enterKeyHint={canLookup ? "search" : "done"}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onEnter(); } }} />
          {q && <button className="ag-clr" onClick={clearTo} aria-label="clear"><X size={15} /></button>}
        </div>
        {!canAddMore && <div className="ag-note" role="status">{fullNote}</div>}

        <div className="ag-scroll" ref={listRef}>
          <div className="ag-list" role="group" aria-label="Golfers">{shown.map(row)}{hits.map(row)}</div>

          {/* Registered golfers appear by themselves as the golfer types. */}
          {canLookup && searching && <div className="ag-hint" role="status"><span className="spin xs" /> Searching…</div>}
          {found?.status === "ok" && !found.golfers.length && !shown.length && <div className="ag-hint" role="status" data-testid="ag-none">No GS2 golfer found. They may have name search off: try their username.</div>}
          {found?.status === "rate" && <div className="ag-hint" role="status">Too many lookups just now. Wait a moment and try again.</div>}
          {found?.status === "error" && <div className="ag-hint" role="status">Couldn’t reach the server. Check your connection and try again.</div>}

          {/* Add anyone as a guest (no account needed). */}
          {canGuest && (
            <button className="ag-guest" onClick={addGuest} disabled={!canAddMore}>
              <UserPlus size={16} /> Add “{typed}”{lookup ? " as a guest" : ""}
            </button>
          )}

          {!cards.length && !typed && (
            <div className="ag-empty">{!lookup ? "Type each golfer's name, then press Enter or tap Add." : signedIn ? "Search by @username, or type a name to add a guest." : "Type a name to add a guest."}</div>
          )}
        </div>

        {err && <div className="ag-err" role="alert">{err}</div>}
        <div className="ag-foot">
          <button className="ag-cancel" onClick={onClose}>Cancel</button>
          <button className="ag-done" onClick={confirm} disabled={!picked.length || saving}>{saving ? "Saving…" : picked.length ? `Add ${picked.length}` : "Add"}</button>
        </div>
    </Sheet>
  );
}
