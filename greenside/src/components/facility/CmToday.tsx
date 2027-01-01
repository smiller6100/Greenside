// Course Management > Course Setup > Today: where the holes are cut, what is closed, what golfers should know, and the crew's list. Each tap is saved at once; everything
// ends by itself, and the hole map and the scorecard are never changed by it (worker/courseToday.ts).
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Flag, LocateFixed, Plus, RotateCcw, Trash2 } from "lucide-react";
import { authHeaders } from "../../lib/account";
import { COND, CART, MARK, endOfDay, holeRev, markHolds, type CartRule, type Cond, type LL2, type Mark, type MarkKind, type Task, type Today } from "../../lib/courseToday";
import { useRefresh } from "../../lib/refresh";
import { askConfirm, askText } from "../ui/ask9";
import { normNine } from "../../lib/playedLayout";
import GreenSketch, { pinWords } from "./GreenSketch";

type Data = { today: Today; tasks: Task[]; course: { at: LL2 | null; holes: number; nines: string[] } };
const DAY = 86400000;
/** Why a place was not taken, in the words of whoever stands there. */
const NO: Record<string, string> = { "off-green": "That is not on this green. Tap inside its outline.", "no-green": "This green has no outline on the map yet, so a pin cannot be placed.", "too-far": "That is too far from this hole.", "other-hole": "That is on another hole.", "too-near": "That is too close to the green for a tee.",
  "temp-green": "This hole is played to a temporary green. Remove it first.", "map-changed": "The map of this course was updated. Place it again.", "no-map": "This hole is not on the map yet.", ambiguous: "Two holes on the map have this number, so nothing was placed.", "no-hole": "This course has no such hole.", forbidden: "You no longer have access to this course." };
const ENDS = [["today", "Today"], ["week", "7 days"], ["open", "Until reopened"]] as const;

export default function CmToday({ orgId, id }: { orgId: string; id: string }) {
  const [d, setD] = useState<Data | null>(null), [bad, setBad] = useState(""), [nine, setNine] = useState(""), [maps, setMaps] = useState<Record<string, any[] | null>>({}), [at, setAt] = useState<number | null>(null), [k, setK] = useState<Exclude<MarkKind, "closed">>("pin"), [end, setEnd] = useState<(typeof ENDS)[number][0]>("today"), [note, setNote] = useState("");
  const url = `/api/org/${encodeURIComponent(orgId)}/course-data/${encodeURIComponent(id)}/today`, turn = useRef(Promise.resolve()), cur = useRef(id); cur.current = id;
  const ask = async (b?: any): Promise<any> => { try { const r = await fetch(url, { method: b ? "POST" : "GET", headers: { ...(authHeaders() as Record<string, string>), "content-type": "application/json" }, cache: "no-store", ...(b ? { body: JSON.stringify(b) } : {}) }), x: any = await r.json(); return x?.ok ? x : { ok: false, error: r.status === 403 ? "forbidden" : x?.error }; } catch { return { ok: false }; } };
  const load = async () => { const x = await ask(); if (cur.current !== id) return false; if (x.ok) { setD(x); setBad(""); return true; } if (x.error === "forbidden") setD(null); setBad(x.error === "forbidden" ? "You no longer have access to this course." : "Today's setup could not be loaded."); return false; };
  /** One change after the other, so a quick second tap never overtakes the first. */
  const put = (b: any) => { turn.current = turn.current.then(async () => { const x = await ask(b); if (cur.current !== id) return; if (x.ok) { setD(x); setBad(""); } else { setBad(NO[x.error] || "Not saved. Try again."); if (x.error === "forbidden") setD(null); if (x.error === "map-changed") setMaps({}); } }); return turn.current; };
  useEffect(() => { setD(null); setMaps({}); setAt(null); setNine(""); void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [url]);
  useRefresh(load);
  const nines = d?.course.nines.length && d.course.nines.length > 2 ? d.course.nines : [], on = nines.length ? nine || nines[0] : "", key = on || "all";
  useEffect(() => { const c = d?.course; if (!c?.at || key in maps) return; let live = true;
    (async () => { try { const r = await fetch(`/api/holemap?lat=${c.at![0]}&lng=${c.at![1]}&cid=${encodeURIComponent(id)}&holes=${on ? 9 : c.holes}&hv=1${on ? `&layout=n:${normNine(on)}` : ""}`, { headers: authHeaders() as Record<string, string> }), x: any = await r.json(); if (live) setMaps((m) => ({ ...m, [key]: x?.available && x.guidance !== "withheld" ? (x.holes || []).filter((h: any) => Number.isInteger(h.ref) && Array.isArray(h.greenC) && !(x.holdHoles || []).includes(h.ref)).sort((a: any, b: any) => a.ref - b.ref) : [] })); } catch { if (live) setMaps((m) => ({ ...m, [key]: null })); } })();
    return () => { live = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [d?.course.at?.join(), key, key in maps]);
  const holes = maps[key], marks = useMemo(() => (holes || []).map((h) => { const o: Partial<Record<MarkKind, Mark>> = {}; for (const m of d?.today.marks || []) if (m.n === h.ref && normNine(m.nine) === normNine(on)) o[m.k] = m; return o; }), [holes, d?.today, on]);
  /** set on a map that has changed since, and no longer true on this one: golfers do not get it, and it is set again */
  const old = (x: Mark | undefined, h: any) => !!x && !markHolds(x, h, holes || []);
  if (!d) return bad ? <div className="cm-fail" role="alert"><h2>{bad}</h2><div className="acts"><button className="cm-btn primary" onClick={() => void load()}><RotateCcw size={15} aria-hidden /> Try again</button></div></div> : <p className="cm-help"><span className="spin xs" /> Loading…</p>;
  const now = Date.now(), t = d.today, i = at != null && holes ? holes.findIndex((h) => h.ref === at) : -1, h = i >= 0 ? holes![i] : null, m = i >= 0 ? marks[i] : {}, pins = marks.filter((x, j) => x.pin && !old(x.pin, holes![j])).length;
  const till = () => (end === "today" ? endOfDay(now) : now + (end === "week" ? 7 : 200) * DAY), base = h ? { n: h.ref, ...(on ? { nine: on } : {}), rev: holeRev(h) } : null;
  const mark = (p: LL2) => { setNote(""); void put({ op: "mark", k, ...base, at: p, till: k === "pin" ? endOfDay(now) : till() }); }, off = (x: MarkKind) => void put({ op: "unmark", k: x, ...base }), close = () => (m.closed ? off("closed") : void put({ op: "mark", k: "closed", ...base, till: till() }));
  const gps = () => { setNote("Finding you…"); navigator.geolocation?.getCurrentPosition((p) => { const a = Math.round(p.coords.accuracy * 1.0936); if (a > 9) setNote(`GPS is within ${a} yards here. Tap the place instead.`); else mark([p.coords.latitude, p.coords.longitude]); }, () => setNote("Your position is not available. Tap the place instead."), { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }); };
  const say = (what: string, v: any, x: any = {}) => void put({ op: "say", what, v, till: endOfDay(now), ...x }), w = h && m.pin?.at ? pinWords(h, m.pin.at) : null;
  const notice = async () => { const v = await askText("What golfers should know today", { title: "Notice", initial: t.notice?.v || "", line: 120, confirmLabel: "Save", required: false }); if (v != null) say("notice", v); };
  const task = async () => { const v = await askText(h ? `Hole ${h.ref}` : "What needs doing", { title: "New task", line: 120, confirmLabel: "Add" }); if (v) void put({ op: "task", text: v, ...(h ? { n: h.ref, ...(on ? { nine: on } : {}) } : {}) }); };
  const step = (x: number) => { setNote(""); setAt(holes![(i + x + holes!.length) % holes!.length].ref); }, whole = (f: Mark | undefined) => f && f.till - now > 2 * DAY ? "" : f ? " today" : "";
  return <div className="ctd" data-testid="cm-today">
    {bad && <p className="ctd-bad" role="alert">{bad}</p>}
    {h ? <section className="cm-panel ctd-hole" aria-label={`Hole ${h.ref}`}>
      <div className="ctd-hd"><button className="ctd-ico" aria-label="Previous hole" onClick={() => step(-1)}><ChevronLeft size={20} /></button><h2>{on ? `${on} ` : "Hole "}{h.ref}</h2><button className="ctd-ico" aria-label="Next hole" onClick={() => step(1)}><ChevronRight size={20} /></button></div>
      <div className="cm-lctabs lc-tabs ctd-k" role="group" aria-label="What to place">{(["pin", "green", "tee"] as const).map((x) => <button key={x} className={k === x ? "on" : ""} aria-pressed={k === x} onClick={() => { setK(x); setNote(""); }}>{MARK[x]}</button>)}</div>
      <GreenSketch h={h} k={k} at={m[k]?.at || null} onPick={mark} label={`${MARK[k]} on hole ${h.ref}. Tap the place, or move it with the arrow keys.`} />
      <p className="ctd-say" role="status">{note || (old(m[k], h) ? "The map of this hole changed. Place it again." : k === "pin" ? (w ? <><b>{w.front}</b> from the front of {w.depth}{w.side === "center" ? <>, in the center</> : <>, <b>{w.edge}</b> from the {w.side}</>}</> : m.pin ? "Off the mapped green" : "Tap where the hole is cut") : m[k] ? `${MARK[k]}${whole(m[k])}` : `Tap where the ${MARK[k].toLowerCase()} is`)}</p>
      {k !== "pin" && <div className="cm-lctabs lc-tabs ctd-k" role="group" aria-label="How long">{ENDS.map(([x, l]) => <button key={x} className={end === x ? "on" : ""} aria-pressed={end === x} onClick={() => setEnd(x)}>{x === "open" ? "Until removed" : l}</button>)}</div>}
      <div className="ctd-acts"><button className="cm-btn ghost" onClick={gps}><LocateFixed size={16} aria-hidden /> Use my position</button>{m[k] && <button className="cm-btn ghost" onClick={() => off(k)}>Remove</button>}<button className="cm-btn ghost" aria-pressed={!!m.closed} onClick={close}>{m.closed ? "Reopen hole" : "Close hole"}</button><button className="cm-btn primary" onClick={() => setAt(null)}>Done</button></div>
    </section> : <>
      <section className="cm-panel"><div className="ctd-top"><h2>Holes</h2>{!!holes?.length && <span>{pins} of {holes.length} pins set</span>}{pins > 0 && <button className="lc-link" onClick={async () => { if (await askConfirm("Clear every pin?", { confirmLabel: "Clear", danger: true })) void put({ op: "clearpins" }); }}>Clear</button>}</div>
        {nines.length > 0 && <div className="sce-tees" role="group" aria-label="Nine">{nines.map((x) => <button key={x} className={x === on ? "on" : ""} aria-pressed={x === on} onClick={() => setNine(x)}>{x}</button>)}</div>}
        {holes === undefined && d.course.at ? <p className="cm-help"><span className="spin xs" /> Loading…</p> : holes?.length ? <div className="ctd-grid">{holes.map((x, j) => { const y = marks[j], pw = y.pin?.at ? pinWords(x, y.pin.at) : null, l = [y.closed, y.green, y.tee, y.pin].some((z) => old(z, x)) ? "Set again" : y.closed ? "Closed" : y.green ? "Temp green" : pw ? `${pw.front}${pw.side === "center" ? "" : ` · ${pw.edge}${pw.side[0].toUpperCase()}`}` : y.pin ? "Set" : ""; return <button key={x.ref} data-hole={x.ref} className={y.closed ? "off" : l ? "on" : ""} aria-label={`Hole ${x.ref}${l ? `, ${y.closed || y.green || !pw || l === "Set again" ? l : `pin ${pw.front} from the front, ${pw.side === "center" ? "center" : `${pw.edge} from the ${pw.side}`}`}` : ", no pin"}`} onClick={() => { setAt(x.ref); setK(y.green && !y.pin ? "green" : "pin"); }}><b>{x.ref}</b><span>{l || <Flag size={13} aria-hidden />}</span></button>; })}</div>
          : <p className="cm-help">No hole map for this course yet.</p>}</section>
      <section className="cm-panel"><div className="ctd-top"><h2>For golfers today</h2></div>
        <div className="ctd-chips" role="group" aria-label="Conditions">{(Object.keys(COND) as Cond[]).map((c) => { const y = t.cond.some((z) => z.v === c); return <button key={c} className={y ? "on" : ""} aria-pressed={y} onClick={() => say("cond", c, { on: !y })}>{y && <Check size={14} aria-hidden />}{COND[c]}</button>; })}</div>
        <div className="ctd-chips" role="group" aria-label="Carts">{(Object.keys(CART) as CartRule[]).map((c) => { const y = t.cart?.v === c; return <button key={c} className={y ? "on" : ""} aria-pressed={y} onClick={() => say("cart", y ? "" : c)}>{y && <Check size={14} aria-hidden />}{CART[c]}</button>; })}</div>
        <button className="ctd-note" data-testid="ctd-notice" onClick={() => void notice()}>{t.notice ? <span>{t.notice.v}</span> : <span className="mut">Add a notice</span>}<ChevronRight size={16} aria-hidden /></button></section>
    </>}
    <section className="cm-panel"><div className="ctd-top"><h2>Tasks</h2><button className="lc-link" onClick={() => void task()}><Plus size={14} aria-hidden /> Add{h ? ` for ${h.ref}` : ""}</button></div>
      {d.tasks.length ? <ul className="ctd-tasks">{[...d.tasks].sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || a.made - b.made).map((x) => <li key={x.id} className={x.done ? "done" : ""}><button role="checkbox" aria-checked={!!x.done} onClick={() => void put({ op: "done", id: x.id, on: !x.done })}><i>{x.done && <Check size={14} />}</i><span>{x.n ? <b>{x.nine ? `${x.nine} ` : "Hole "}{x.n}</b> : null} {x.text}</span></button>{x.done && <button className="ctd-ico" aria-label={`Remove ${x.text}`} onClick={() => void put({ op: "drop", id: x.id })}><Trash2 size={16} /></button>}</li>)}</ul> : <p className="cm-help">Nothing to do.</p>}</section>
  </div>;
}
