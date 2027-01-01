import { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from "react";
import { useOverlay } from "../lib/overlay9"; // MODAL9
import { Minus, Plus, X, ChevronUp, ChevronDown, ChevronLeft, GripVertical, Pencil, Trash2 } from "lucide-react";
import { getBag, addClub, updateClub, removeClub, reorderClubs, subscribeBag, validateClubDraft, estimateBag, takeTracked, trackedFields, keepMine,
  type Club, type ClubType, type ClubDraft, type ClubErrors } from "../lib/bag";
import { getDistUnit, setDistUnit, fromYards, unitLabel, type DistUnit } from "../lib/prefs";

import { usualLoft } from "../lib/caddie";
import { ShotsFoot, ShotsPanel, TrackedLine, useMyClubs } from "./BagShots"; // P16-B
import type { ClubDist } from "../lib/shotRules";

// B5 — My Bag configuration. Identity-scoped (works for guests and signed-in golfers; syncs when signed in).
// Distances are the golfer's own, or an estimate from their own 7 iron that is marked "est." A golfer can play with no bag at all;
// this is never forced. Distances are stored canonically in yards; the unit toggle only changes display/entry.
//
// Ordering: each row has a dedicated drag HANDLE (the only place a drag can start, so scrolling the list never
// reorders by accident). Pointer Events drive mouse + touch + pen alike; the handle is also a keyboard control
// (Space/Enter pick up, arrows move, Space/Enter drop, Escape cancels) announced through a live region.
// Editing: every row has an Edit button that opens the SAME ClubForm used to add a club, prefilled. Saving keeps
// the club's id (shot history references clubId + a name snapshot), and removal lives inside that form behind
// an explicit confirmation.

const TYPES: { t: ClubType; label: string }[] = [
  { t: "driver", label: "Driver" }, { t: "wood", label: "Wood" }, { t: "hybrid", label: "Hybrid" },
  { t: "iron", label: "Iron" }, { t: "wedge", label: "Wedge" }, { t: "putter", label: "Putter" }, { t: "custom", label: "Custom" },
];
const typeLabel = (t: ClubType) => TYPES.find((x) => x.t === t)?.label || "Custom";
const showDist = (yd: number | null | undefined, u: DistUnit) => (yd == null ? "" : String(fromYards(yd, u)));

// ---------------------------------------------------------------------------------------------------------
// ClubForm — the ONE form for adding AND editing a club. In edit mode it is prefilled from the club and also
// offers Move up/down (a non-drag reorder alternative) and Remove (behind a confirmation step).
// ---------------------------------------------------------------------------------------------------------
type FormMode = { kind: "add" } | { kind: "edit"; club: Club };

function ClubForm({ mode, unit, position, total, tracked, onSave, onCancel, onRemove, onMove }: {
  mode: FormMode;
  unit: DistUnit;
  position?: number;               // 1-based position in the bag (edit mode)
  total?: number;
  tracked?: ClubDist;              // P16-B: what their own shots with this club say
  onSave: (value: NonNullable<ReturnType<typeof validateClubDraft>["value"]>, draft: ClubDraft, initial: ClubDraft, took: "est" | "own" | null) => void;
  onCancel: () => void;
  onRemove?: () => void;
  onMove?: (dir: -1 | 1) => void;
}) {
  const club = mode.kind === "edit" ? mode.club : null;
  const initial = useRef<ClubDraft>({
    name: club?.name ?? "", type: club?.type ?? "iron", brand: club?.brand ?? "", model: club?.model ?? "",
    loft: club?.loft != null ? String(club.loft) : "", carry: showDist(club?.carry, unit), total: showDist(club?.total, unit),
  }).current;
  const [d, setD] = useState<ClubDraft>(initial);
  const [errors, setErrors] = useState<ClubErrors>({});
  const [confirming, setConfirming] = useState(false);
  const [took, setTook] = useState<{ carry: string; total: string; est: boolean } | null>(null), [kept, setKept] = useState<number | null>(null); // P16-B
  const sheetRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const set = (k: keyof ClubDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const v = e.target.value; setD((p) => ({ ...p, [k]: v })); if (errors[k]) setErrors((x) => ({ ...x, [k]: undefined }));
  };
  useEffect(() => { nameRef.current?.focus(); }, []);
  useEffect(() => { if (confirming) keepRef.current?.focus(); }, [confirming]);
  // MODAL9 — shared overlay contract (Back closes, Escape for the topmost overlay only, focus returns to the opener).
  useOverlay({ open: true, onClose: (r) => { if (confirming && r !== "x") { setConfirming(false); return false; } onCancel(); }, panel: sheetRef, trapFocus: false });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = validateClubDraft(d, unit);
    if (!r.ok || !r.value) {
      setErrors(r.errors);
      const first = (["name", "type", "brand", "model", "loft", "carry", "total"] as (keyof ClubDraft)[]).find((k) => r.errors[k]);
      if (first) sheetRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    onSave(r.value, d, initial, took && d.total === took.total ? (took.est && d.carry === took.carry ? "est" : "own") : null);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); if (confirming) setConfirming(false); else onCancel(); return; }
    if (e.key !== "Tab" || !sheetRef.current) return;
    const f = Array.from(sheetRef.current.querySelectorAll<HTMLElement>("button,input,select")).filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  };
  const err = (k: keyof ClubDraft) => errors[k] ? <small className="bagf-err" id={`bagf-${k}-err`}>{errors[k]}</small> : null;
  const aria = (k: keyof ClubDraft) => ({ name: k, "aria-invalid": errors[k] ? true : undefined, "aria-describedby": errors[k] ? `bagf-${k}-err` : undefined });
  const title = club ? `Edit ${club.name}` : "Add a club";
  const u = unitLabel(unit);

  return (
    <div className="modal bagsheet-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }} onKeyDown={onKeyDown}>
      <div className="sheet bagsheet" ref={sheetRef} role="dialog" aria-modal="true" aria-labelledby="bagsheet-title">
        <div className="bagsheet-head">
          <h3 id="bagsheet-title">{title}</h3>
          <button type="button" className="bagsheet-x" onClick={onCancel} aria-label="Close"><X size={20} /></button>
        </div>
        {confirming && club ? (
          <div className="bagsheet-confirm" role="alertdialog" aria-labelledby="bagsheet-confirm-q">
            <p id="bagsheet-confirm-q">Remove {club.name} from your bag? Past shots keep their record.</p>
            <button type="button" className="dangerbtn bagsheet-remove-yes" onClick={onRemove}><Trash2 size={16} /> Remove {club.name}</button>
            <button type="button" className="ghostbtn bagsheet-keep" ref={keepRef} onClick={() => setConfirming(false)}>Keep club</button>
          </div>
        ) : (
          <form className="bagform" onSubmit={submit} noValidate>
            <label className="field bagf-name"><span>Club name</span>
              <input ref={nameRef} {...aria("name")} value={d.name} onChange={set("name")} placeholder="e.g. 7 iron" autoComplete="off" maxLength={60} required />
              {err("name")}
            </label>
            <label className="field"><span>Club type</span>
              <select {...aria("type")} value={d.type} onChange={set("type")}>
                {TYPES.map((t) => <option key={t.t} value={t.t}>{t.label}</option>)}
              </select>
              {err("type")}
            </label>
            <div className="bagf-2">
              <label className="field"><span>Manufacturer</span>
                <input {...aria("brand")} value={d.brand} onChange={set("brand")} placeholder="e.g. Titleist" autoComplete="off" maxLength={60} />
                {err("brand")}
              </label>
              <label className="field"><span>Model</span>
                <input {...aria("model")} value={d.model} onChange={set("model")} placeholder="e.g. T100" autoComplete="off" maxLength={60} />
                {err("model")}
              </label>
            </div>
            <div className="bagf-3">
              <label className="field"><span>Loft</span>
                <div className="bagf-suf"><input {...aria("loft")} value={d.loft} onChange={set("loft")} inputMode="decimal" placeholder="34" /><i aria-hidden="true">deg</i></div>
                {err("loft")}
              </label>
              <label className="field"><span>Carry</span>
                <div className="bagf-suf"><input {...aria("carry")} value={d.carry} onChange={set("carry")} inputMode="numeric" placeholder="150" aria-label={`Carry distance in ${u}`} /><i aria-hidden="true">{u}</i></div>
                {err("carry")}
              </label>
              <label className="field"><span>Total</span>
                <div className="bagf-suf"><input {...aria("total")} value={d.total} onChange={set("total")} inputMode="numeric" placeholder="160" aria-label={`Total distance in ${u}`} /><i aria-hidden="true">{u}</i></div>
                {err("total")}
              </label>
            </div>
            <p className="bagf-hint">Only the name is required.</p>
            {club && tracked && club.type !== "putter" && <ShotsPanel c={kept != null ? { ...club, kept } : club} d={tracked} unit={unit} taken={!!took}
              onTake={() => { const own = !!d.carry.trim() && (d.carry !== initial.carry || !club.carryEst), f = trackedFields({ ...club, carry: null }, tracked.mid), t = { carry: own ? d.carry : showDist(f.carry, unit), total: showDist(f.total, unit), est: !own }; setTook(t); setD((p) => ({ ...p, carry: t.carry, total: t.total })); setErrors({}); }}
              onKeep={() => { keepMine(club.id, tracked.mid); setKept(tracked.mid); }} />}
            <div className="bagf-actions">
              <button type="submit" className="primary bagf-save">{club ? "Save changes" : "Add club"}</button>
              <button type="button" className="ghostbtn bagf-cancel" onClick={onCancel}>Cancel</button>
            </div>
            {club && onMove && position != null && total != null && (
              <div className="bagf-move" role="group" aria-label="Position in bag">
                <span>Position {position} of {total}</span>
                <button type="button" className="bagf-mv" disabled={position <= 1} onClick={() => onMove(-1)}><ChevronUp size={16} /> Move up</button>
                <button type="button" className="bagf-mv" disabled={position >= total} onClick={() => onMove(1)}><ChevronDown size={16} /> Move down</button>
              </div>
            )}
            {club && onRemove && (
              <button type="button" className="bagf-remove" onClick={() => setConfirming(true)}><Trash2 size={16} /> Remove from bag</button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Drag / keyboard reorder. While a club is "held" the DOM order is NOT changed (moving a node would drop the
// pointer capture and keyboard focus); rows are shifted with transforms to preview the new order, and the order
// is committed through bag.ts on drop.
// ---------------------------------------------------------------------------------------------------------
type Hold = {
  id: string;
  via: "pointer" | "key";
  order: string[];        // preview order (all ids)
  dragTop?: number;       // pointer: dragged row's top within the list (px)
};
type Geo = { tops: Map<string, number>; heights: Map<string, number>; gap: number };

function scrollParentOf(el: HTMLElement | null): HTMLElement | null {
  for (let n = el?.parentElement; n; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight) return n;
  }
  return null; // the document scrolls
}

export default function MyBag({ embedded }: { embedded?: boolean }) {
  const [bag, setBag] = useState<Club[]>(getBag());
  const [unit, setUnit] = useState<DistUnit>(() => getDistUnit());
  const [form, setForm] = useState<FormMode | null>(null);
  const [hold, setHold] = useState<Hold | null>(null);
  const [live, setLive] = useState("");
  const refresh = useCallback(() => setBag(getBag()), []);
  // Stay current with changes made anywhere in the document (a sync merge, another mounted bag consumer).
  useEffect(() => subscribeBag(refresh), [refresh]);
  const setUnitPref = (u: DistUnit) => setUnit(setDistUnit(u));
  const announce = (msg: string) => setLive((prev) => (prev === msg ? msg + " " : msg));

  const listRef = useRef<HTMLDivElement>(null);
  const handleRefs = useRef(new Map<string, HTMLButtonElement>());
  const editRefs = useRef(new Map<string, HTMLButtonElement>());
  const addRef = useRef<HTMLButtonElement>(null);
  const geo = useRef<Geo | null>(null);
  const ptr = useRef<{ pointerId: number; grabDY: number; lastY: number; raf: number; scroller: HTMLElement | null; h: number; listH: number } | null>(null);
  const holdRef = useRef<Hold | null>(null);
  holdRef.current = hold;
  const focusAfter = useRef<{ kind: "edit" | "add"; id?: string } | null>(null);

  const ids = bag.map((c) => c.id);
  const nameOf = (id: string) => bag.find((c) => c.id === id)?.name || "Club";

  const measure = (): Geo | null => {
    const list = listRef.current; if (!list) return null;
    const tops = new Map<string, number>(), heights = new Map<string, number>();
    // offsetTop/offsetHeight ignore transforms, so rows are always measured at rest.
    list.querySelectorAll<HTMLElement>("[data-club-id]").forEach((el) => {
      const id = el.dataset.clubId!; tops.set(id, el.offsetTop); heights.set(id, el.offsetHeight);
    });
    const gap = parseFloat(getComputedStyle(list).rowGap || "0") || 0;
    return { tops, heights, gap };
  };
  // Where each id would sit (top, px) in a given order.
  const layoutTops = (order: string[], g: Geo) => {
    const m = new Map<string, number>(); let y = 0;
    for (const id of order) { m.set(id, y); y += (g.heights.get(id) || 0) + g.gap; }
    return m;
  };

  const commit = (order: string[], id: string) => {
    const changed = order.some((x, i) => x !== ids[i]);
    if (changed) { reorderClubs(order); refresh(); }
    const pos = order.indexOf(id) + 1;
    announce(changed ? `${nameOf(id)} moved to position ${pos} of ${order.length}.` : `${nameOf(id)} dropped. Position ${pos} of ${order.length}, unchanged.`);
  };

  // ---- Pointer drag (mouse, touch and pen through one code path) ----
  const recompute = () => {
    const h = holdRef.current, p = ptr.current, g = geo.current, list = listRef.current;
    if (!h || h.via !== "pointer" || !p || !g || !list) return;
    const lr = list.getBoundingClientRect();
    const firstTop = g.tops.get(ids[0]) ?? 0;
    // dragTop is in LAYOUT coordinates (0 = where the first row sits), like layoutTops().
    let top = p.lastY - lr.top - list.clientTop - p.grabDY - firstTop;
    top = Math.max(0, Math.min(p.listH - p.h, top));
    const others = ids.filter((x) => x !== h.id);
    const atRest = layoutTops(others, g);
    // A neighbour is passed once the dragged row has travelled half a row-pitch past it (symmetric up/down).
    const center = top + p.h / 2 - (p.h + g.gap) / 2;
    let k = 0;
    for (const o of others) { if ((atRest.get(o) || 0) + (g.heights.get(o) || 0) / 2 < center) k++; }
    const order = [...others.slice(0, k), h.id, ...others.slice(k)];
    setHold({ ...h, order, dragTop: top });
  };
  const autoScrollTick = () => {
    const p = ptr.current; if (!p || !holdRef.current) return;
    const EDGE = 72, MAX = 18;
    const sc = p.scroller;
    const vTop = sc ? sc.getBoundingClientRect().top : 0;
    const vBot = sc ? sc.getBoundingClientRect().bottom : window.innerHeight;
    let dy = 0;
    if (p.lastY < vTop + EDGE) dy = -Math.ceil(((vTop + EDGE - p.lastY) / EDGE) * MAX);
    else if (p.lastY > vBot - EDGE) dy = Math.ceil(((p.lastY - (vBot - EDGE)) / EDGE) * MAX);
    if (dy) {
      dy = Math.max(-MAX, Math.min(MAX, dy));
      if (sc) sc.scrollTop += dy; else window.scrollBy(0, dy);
      recompute();
    }
    p.raf = requestAnimationFrame(autoScrollTick);
  };
  const endPointer = (commitIt: boolean) => {
    const p = ptr.current, h = holdRef.current;
    ptr.current = null;
    if (p) cancelAnimationFrame(p.raf);
    document.documentElement.classList.remove("bag-dragging");
    if (!h || h.via !== "pointer") return;
    setHold(null);
    if (commitIt) commit(h.order, h.id);
    else announce(`Reorder cancelled. ${nameOf(h.id)} returned to position ${ids.indexOf(h.id) + 1} of ${ids.length}.`);
  };
  const onHandlePointerDown = (e: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (holdRef.current) return;
    e.preventDefault();
    const g = measure(); if (!g) return;
    geo.current = g;
    const row = (e.currentTarget.closest("[data-club-id]") as HTMLElement);
    const rr = row.getBoundingClientRect();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* */ }
    const h = g.heights.get(id) || rr.height;
    const listH = ids.reduce((s, x) => s + (g.heights.get(x) || 0) + g.gap, 0) - g.gap;
    ptr.current = { pointerId: e.pointerId, grabDY: e.clientY - rr.top, lastY: e.clientY, raf: 0, scroller: scrollParentOf(listRef.current), h, listH };
    document.documentElement.classList.add("bag-dragging");
    const first: Hold = { id, via: "pointer", order: ids, dragTop: (g.tops.get(id) || 0) - (g.tops.get(ids[0]) || 0) };
    holdRef.current = first;
    setHold(first);
    ptr.current.raf = requestAnimationFrame(autoScrollTick);
  };
  const onHandlePointerMove = (e: React.PointerEvent) => {
    const p = ptr.current; if (!p || e.pointerId !== p.pointerId) return;
    e.preventDefault();
    p.lastY = e.clientY; recompute();
  };
  const onHandlePointerUp = (e: React.PointerEvent) => { const p = ptr.current; if (!p || e.pointerId !== p.pointerId) return; endPointer(true); };
  const onHandlePointerCancel = (e: React.PointerEvent) => { const p = ptr.current; if (!p || e.pointerId !== p.pointerId) return; endPointer(false); };
  // Escape cancels a pointer drag; unmount cleans up.
  useEffect(() => {
    if (!hold || hold.via !== "pointer") return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); endPointer(false); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hold?.via, hold?.id]);
  useEffect(() => () => { if (ptr.current) cancelAnimationFrame(ptr.current.raf); document.documentElement.classList.remove("bag-dragging"); }, []);

  // ---- Keyboard reorder on the handle ----
  const onHandleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, id: string) => {
    const h = holdRef.current;
    const isPick = e.key === " " || e.key === "Enter" || e.key === "Spacebar";
    if (!h) {
      if (isPick) {
        e.preventDefault();
        const g = measure(); if (!g) return;
        geo.current = g;
        setHold({ id, via: "key", order: ids });
        announce(`${nameOf(id)} picked up. Position ${ids.indexOf(id) + 1} of ${ids.length}. Use the up and down arrow keys to move, Space or Enter to drop, Escape to cancel.`);
      }
      return;
    }
    if (h.via !== "key" || h.id !== id) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const i = h.order.indexOf(id); const j = i + (e.key === "ArrowUp" ? -1 : 1);
      if (j < 0 || j >= h.order.length) { announce(`${nameOf(id)} is already at position ${i + 1} of ${h.order.length}.`); return; }
      const order = [...h.order]; [order[i], order[j]] = [order[j], order[i]];
      setHold({ ...h, order });
      announce(`${nameOf(id)}, position ${j + 1} of ${order.length}.`);
    } else if (isPick) {
      e.preventDefault(); setHold(null); commit(h.order, id);
    } else if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation(); setHold(null);
      announce(`Reorder cancelled. ${nameOf(id)} returned to position ${ids.indexOf(id) + 1} of ${ids.length}.`);
    } else if (e.key === "Tab") {
      setHold(null); announce(`Reorder cancelled. ${nameOf(id)} returned to position ${ids.indexOf(id) + 1} of ${ids.length}.`);
    }
  };
  // Keep the held row in view as it moves with the keyboard.
  useLayoutEffect(() => {
    if (hold?.via !== "key") return;
    const el = handleRefs.current.get(hold.id); el?.scrollIntoView?.({ block: "nearest" });
  }, [hold]);

  // Preview transforms while a club is held.
  const rowStyle = (id: string): React.CSSProperties | undefined => {
    const g = geo.current; if (!hold || !g) return undefined;
    const rest = g.tops.get(id) ?? 0;
    const firstTop = g.tops.get(ids[0]) ?? 0;
    if (hold.via === "pointer" && id === hold.id) return { transform: `translateY(${(hold.dragTop ?? rest - firstTop) + firstTop - rest}px)` };
    const target = (layoutTops(hold.order, g).get(id) ?? 0) + firstTop;
    return { transform: `translateY(${target - rest}px)` };
  };
  const placeholder = (() => {
    const g = geo.current; if (!hold || hold.via !== "pointer" || !g) return null;
    const firstTop = g.tops.get(ids[0]) ?? 0;
    return { top: (layoutTops(hold.order, g).get(hold.id) ?? 0) + firstTop, height: g.heights.get(hold.id) || 0 };
  })();

  // ---- Add / edit / remove through the one form ----
  // P13 I — starter estimates: one number (their 7 iron) fills every club that has no distance; each is marked "est."
  const [seven, setSeven] = useState(140); const tracked = useMyClubs();
  const noCarry = bag.filter((c) => c.type !== "putter" && c.carry == null && usualLoft(c) != null).length;
  const estimate = () => { const n = estimateBag(seven); refresh(); announce(n ? `${n} distances estimated from your 7 iron. Change any with Edit.` : "Nothing to estimate."); };
  const sevenAsk = (go: string) => (
    <div className="mybag-seven" data-testid="bag-seven">
      <p><b>How far do you carry a 7 iron?</b> The rest is estimated from it. Change any club with Edit.</p>
      <div className="cad-step"><button type="button" aria-label="Less" onClick={() => setSeven((x) => Math.max(60, x - 5))}><Minus size={18} /></button><output aria-live="polite">{fromYards(seven, unit)} {unitLabel(unit)}</output><button type="button" aria-label="More" onClick={() => setSeven((x) => Math.min(230, x + 5))}><Plus size={18} /></button></div>
      <button className="mybag-starter" onClick={estimate}>{go}</button>
    </div>);
  const closeForm = () => { setForm(null); };
  useEffect(() => {
    if (form || !focusAfter.current) return;
    const f = focusAfter.current; focusAfter.current = null;
    const el = f.kind === "edit" && f.id ? editRefs.current.get(f.id) : addRef.current;
    (el || addRef.current)?.focus();
  }, [form, bag]);
  const openEdit = (c: Club) => { setHold(null); setForm({ kind: "edit", club: c }); };
  const openAdd = () => { setHold(null); setForm({ kind: "add" }); };
  const cancelForm = () => { focusAfter.current = form?.kind === "edit" ? { kind: "edit", id: form.club.id } : { kind: "add" }; closeForm(); };
  const saveForm: React.ComponentProps<typeof ClubForm>["onSave"] = (v, draft, initial, took) => {
    if (form?.kind === "edit") {
      const c = form.club;
      // A distance the golfer did not touch keeps its stored yards exactly (no unit round-trip drift).
      const carry = draft.carry.trim() === initial.carry.trim() ? (c.carry ?? null) : v.carry;
      const total = draft.total.trim() === initial.total.trim() ? (c.total ?? null) : v.total;
      // P16-B: a carry worked out from the tracked distance stays an estimate; one they entered, now or before, stays theirs.
      const t = tracked.get(c.id), est = took === "est" && t ? trackedFields({ ...v, carry: null }, t.mid) : null;
      if (est) updateClub(c.id, { name: v.name, type: v.type, brand: v.brand, model: v.model, loft: v.loft, ...est }); else updateClub(c.id, { name: v.name, type: v.type, brand: v.brand, model: v.model, loft: v.loft, carry, total, carryEst: carry != null && carry === c.carry ? c.carryEst : undefined, fromShots: total === (c.total ?? null) ? c.fromShots : undefined }); // a distance they typed is no longer an estimate
      if (!est && took && t) takeTracked(c.id, t.mid);
      focusAfter.current = { kind: "edit", id: c.id };
      announce(`${v.name} saved.`);
    } else {
      addClub({ type: v.type, name: v.name, brand: v.brand, model: v.model, loft: v.loft, carry: v.carry, total: v.total });
      focusAfter.current = { kind: "add" };
      announce(`${v.name} added to your bag.`);
    }
    refresh(); closeForm();
  };
  const removeFromForm = () => {
    if (form?.kind !== "edit") return;
    removeClub(form.club.id);
    announce(`${form.club.name} removed from your bag.`);
    focusAfter.current = { kind: "add" };
    refresh(); closeForm();
  };
  const moveFromForm = (dir: -1 | 1) => {
    if (form?.kind !== "edit") return;
    const id = form.club.id; const order = [...ids]; const i = order.indexOf(id); const j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    reorderClubs(order); refresh();
    announce(`${form.club.name} moved to position ${j + 1} of ${order.length}.`);
  };
  const editPos = form?.kind === "edit" ? ids.indexOf(form.club.id) + 1 : undefined;

  // PREMIUM (PA-10) — opened from the menu, My Bag sits in the shared app frame like every other screen.
  const shell = (body: JSX.Element) => (embedded ? body : <div className="gs"><div className="frame home">{body}</div></div>);
  return shell(
    <div className={`mybag ${embedded ? "emb" : "scr"}`}>
      {!embedded && (
        <header className="dash-head">
          <button className="backbtn" onClick={() => { if (history.length > 1) history.back(); else location.hash = "#/"; }} aria-label="Back"><ChevronLeft size={20} /></button>
          <h2>My Bag</h2><span />
        </header>
      )}
      <div className="mybag-hd">
        {embedded && <h3>My Bag</h3>}
        <div className="mybag-unit" role="group" aria-label="Distance unit">
          <button className={unit === "yd" ? "on" : ""} aria-pressed={unit === "yd"} onClick={() => setUnitPref("yd")}>yds</button>
          <button className={unit === "m" ? "on" : ""} aria-pressed={unit === "m"} onClick={() => setUnitPref("m")}>m</button>
        </div>
      </div>
      {/* PREMIUM — the how-to is for an empty bag. Once there are clubs the handle and the Edit button are the
          instructions, and the sentence was three lines of grey above every bag. */}
      {bag.length === 0 && <p className="mybag-sub">No clubs yet.</p>}
      <p id="bag-handle-help" className="sr-only">Press Space or Enter to pick up the club, the up and down arrow keys to move it, Space or Enter to drop, and Escape to cancel.</p>
      <div className="sr-only" aria-live="assertive" aria-atomic="true" data-testid="bag-live">{live}</div>

      {bag.length === 0 && (
        <div className="mybag-empty">{sevenAsk("Add a standard set")}</div>
      )}
      {bag.length > 0 && noCarry > 0 && <details className="mybag-fill" data-testid="bag-fill"><summary>{noCarry} club{noCarry === 1 ? " has" : "s have"} no distance. Estimate {noCarry === 1 ? "it" : "them"}</summary>{sevenAsk("Estimate the missing ones")}</details>}

      {bag.length > 0 && (
        <div className={`mybag-list ${hold ? "is-holding" : ""}`} ref={listRef} aria-label="Clubs in your bag" role="list">
          {placeholder && <div className="bagrow-ph" aria-hidden="true" style={{ top: placeholder.top, height: placeholder.height }} />}
          {bag.map((c) => {
            const held = hold?.id === c.id;
            const pos = (hold ? hold.order : ids).indexOf(c.id) + 1;
            const tl = typeLabel(c.type);
            const meta = [tl.toLowerCase() === c.name.trim().toLowerCase() ? "" : tl, c.loft != null ? `${c.loft}°` : "", [c.brand, c.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
            return (
              <div role="listitem" className={`bagrow ${held ? (hold!.via === "pointer" ? "is-dragging" : "is-held") : ""}`} key={c.id} data-club-id={c.id} style={rowStyle(c.id)}>
                <button
                  type="button"
                  className="bagrow-grip"
                  ref={(el) => { if (el) handleRefs.current.set(c.id, el); else handleRefs.current.delete(c.id); }}
                  aria-label={`Reorder ${c.name}, position ${pos} of ${ids.length}`}
                  aria-describedby="bag-handle-help"
                  aria-pressed={held && hold?.via === "key" ? true : undefined}
                  onPointerDown={(e) => onHandlePointerDown(e, c.id)}
                  onPointerMove={onHandlePointerMove}
                  onPointerUp={onHandlePointerUp}
                  onPointerCancel={onHandlePointerCancel}
                  onKeyDown={(e) => onHandleKeyDown(e, c.id)}
                  onBlur={() => { const h = holdRef.current; if (h && h.via === "key" && h.id === c.id) { setHold(null); announce(`Reorder cancelled. ${c.name} returned to position ${ids.indexOf(c.id) + 1} of ${ids.length}.`); } }}
                  onContextMenu={(e) => e.preventDefault()}
                ><GripVertical size={20} aria-hidden="true" /></button>
                <div className="bagrow-txt">
                  <div className="bagrow-nm">{c.name}</div>
                  <div className="bagrow-meta">{meta}</div>
                  <TrackedLine c={c} d={tracked.get(c.id)} unit={unit} onUse={() => { const t = tracked.get(c.id); if (!t) return; takeTracked(c.id, t.mid); refresh(); announce(`${c.name} now finishes at ${fromYards(t.mid, unit)} ${unitLabel(unit)}.`); }} />
                </div>
                <div className="bagrow-d">
                  {c.carry != null
                    ? <><b>{fromYards(c.carry, unit)}</b><span>{unitLabel(unit)} carry{c.carryEst ? <em className="bagrow-est"> est.</em> : null}</span>{c.total != null && <span className="bagrow-tot">{fromYards(c.total, unit)} total</span>}</>
                    : c.type === "putter" ? null : <span className="bagrow-none">No carry yet</span>}
                </div>
                <button type="button" className="bagrow-edit" ref={(el) => { if (el) editRefs.current.set(c.id, el); else editRefs.current.delete(c.id); }}
                  onClick={() => openEdit(c)} aria-label={`Edit ${c.name}`}><Pencil size={16} aria-hidden="true" /><span>Edit</span></button>
              </div>
            );
          })}
        </div>
      )}

      <button className={"mybag-add" + (bag.length === 0 ? " is-first" : "")} ref={addRef} onClick={openAdd}><Plus size={16} /> Add a club</button>
      <ShotsFoot />

      {form && (
        <ClubForm
          key={form.kind === "edit" ? form.club.id : "add"}
          mode={form}
          unit={unit}
          position={editPos}
          total={ids.length}
          tracked={form.kind === "edit" ? tracked.get(form.club.id) : undefined}
          onSave={saveForm}
          onCancel={cancelForm}
          onRemove={form.kind === "edit" ? removeFromForm : undefined}
          onMove={form.kind === "edit" ? moveFromForm : undefined}
        />
      )}
    </div>
  );
}
