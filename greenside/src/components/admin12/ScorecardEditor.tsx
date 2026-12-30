// P13 — the scorecard, as a scorecard: every hole's par, stroke index and yardage for one tee at a time, editable in
// place, one Save. It answers three questions: what is wrong, what to do, and did it work.
//   - Any hole can be corrected, not only the ones the checks doubt (a wrong par can be perfectly plausible).
//   - A par or stroke index applies to every tee that has the same value now; a tee with its own par keeps it, and the
//     result says so. "Only this tee" narrows it. The server still gets each tee named (it never guesses).
//   - A tee can be added by typing its yardages; a course with no scorecard starts from an empty 9 or 18.
//   - Saving needs no explanation: who, when, the old and the new value are recorded by the server.
//   - Golfers' scores are never touched. A round already played keeps the card it was played on.
// On a wide screen every tee's yardages are beside each other; on a phone one tee at a time. A photo, a screenshot or a PDF fills the boxes with what
// could be read, marked as changes: nothing is stored until Save. What cannot be saved yet (a par or a yardage missing) is kept as a draft on the
// server, for administrators only.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, AlertTriangle, Plus, ShieldCheck, ScanLine } from "lucide-react";
import { readScorecard } from "../../lib/scorecardFile";
import { askText, askConfirm } from "../ui/ask9";
import { holeOfLayout, normNine } from "../../lib/playedLayout";
import { cardLevel, siState, CARD_LEVEL_LABEL, type CardLevel } from "../../lib/cardLevel";

type H = { num: number; nine?: string | null; par?: number | null; si?: number | null; yards?: number | null };
type T = { name: string; holes?: H[]; [k: string]: any };
type Card = { holes: H[]; tees: T[]; defaultTee: string | null };
const k = (h: H) => `${h.nine || ""}#${h.num}`;
const n0 = (v: any) => (Number(v) > 0 ? Number(v) : null);
const TONE: Record<CardLevel, string> = { verified: "ok", complete: "ok", usable: "warn", attention: "bad" };
const FIELD: Record<string, string> = { par: "par", si: "stroke index", yards: "yards", unit: "distances in" };

export default function ScorecardEditor({ d, id, adminKey, onDone, at }: { at?: { layout?: string | null; hole?: number | null } | null; d: any; id: string; adminKey: string; onDone: () => void }) {
  const src: Card = useMemo(() => ({ holes: d.cardFull?.holes || [], tees: d.cardFull?.tees || [], defaultTee: d.cardFull?.defaultTee || null }), [d]);
  const [c, setC] = useState<Card>(src);
  const [tee, setTee] = useState<string>(src.defaultTee && src.tees.some((t) => t.name === src.defaultTee) ? src.defaultTee! : src.tees[0]?.name || "");
  const [solo, setSolo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [kind, setKind] = useState<"18" | "9" | "nines">("18"), [reading, setReading] = useState(false), [from, setFrom] = useState(""), fileIn = useRef<HTMLInputElement>(null);
  const [wide, setWide] = useState(() => window.innerWidth >= 900); useEffect(() => { const on = () => setWide(window.innerWidth >= 900); window.addEventListener("resize", on); return () => window.removeEventListener("resize", on); }, []);
  const kept = useRef(""), [draftAt, setDraftAt] = useState(0), [oldDraft, setOldDraft] = useState<any>(null), putDraft = (body: any): Promise<any> => fetch("/api/admin/courses/carddraft", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify({ id, ...body }) }).then((r) => r.json()).catch(() => null);
  useEffect(() => { const w = d.cardDraft; setC(src); setTee((t) => (src.tees.some((x) => x.name === t) ? t : src.defaultTee && src.tees.some((x) => x.name === src.defaultTee) ? src.defaultTee! : src.tees[0]?.name || "")); setSolo(false); setFrom("");
    kept.current = ""; setDraftAt(0); setOldDraft(null); if (!w || !Array.isArray(w.holes)) return; // an unfinished card: carried on where it was left, or offered when the scorecard has changed since
    if (Number(w.baseVersion) === Number(d.version)) take(w); else setOldDraft(w);
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  const take = (w: any) => { const x: Card = { holes: w.holes, tees: w.tees || [], defaultTee: w.defaultTee || null }; kept.current = JSON.stringify(x); setC(x); setTee(x.defaultTee && x.tees.some((q) => q.name === x.defaultTee) ? x.defaultTee! : x.tees[0]?.name || ""); setFrom(w.from || ""); setDraftAt(Number(w.at) || 1); setOldDraft(null); };
  const t = c.tees.find((x) => x.name === tee) || null;
  const rowOf = (h: H): H => { const th = t?.holes?.find((x) => k(x) === k(h)); return { num: h.num, nine: h.nine ?? null, par: th?.par ?? h.par ?? null, si: th?.si ?? h.si ?? null, yards: t ? th?.yards ?? null : h.yards ?? null }; };
  const old = (h: H, f: "par" | "si" | "yards") => { const st = src.tees.find((x) => x.name === tee), th = st?.holes?.find((x) => k(x) === k(h)), ch = src.holes.find((x) => k(x) === k(h)); return f === "yards" && st ? th?.yards ?? null : th?.[f] ?? ch?.[f] ?? null; };
  const set = (h: H, f: "par" | "si" | "yards", v: number | null) => { setMsg(null); setC((p) => {
    const was = rowOf(h)[f];
    const tees = p.tees.map((x) => { const mine = x.name === tee; if (!mine && (f === "yards" || solo)) return x;
      const th = (x.holes || []).find((q) => k(q) === k(h)); if (!mine && (!th || (th[f] ?? null) !== was)) return x; // a tee with its own value keeps it
      const holes = th ? (x.holes || []).map((q) => (k(q) === k(h) ? { ...q, [f]: v } : q)) : [...(x.holes || []), { num: h.num, nine: h.nine ?? null, par: h.par ?? null, si: h.si ?? null, yards: null, [f]: v } as H];
      return { ...x, holes }; });
    const holes = p.holes.map((q) => (k(q) === k(h) && (!t || tee === p.defaultTee || (f !== "yards" && !solo && (q[f] ?? null) === was)) ? { ...q, [f]: v } : q));
    return { ...p, holes, tees }; }); };
  const teeYards = (name: string, h: H) => c.tees.find((x) => x.name === name)?.holes?.find((q) => k(q) === k(h))?.yards ?? null, oldYards = (name: string, h: H) => src.tees.find((x) => x.name === name)?.holes?.find((q) => k(q) === k(h))?.yards ?? null;
  const setYards = (name: string, h: H, v: number | null) => { if (name === tee) return set(h, "yards", v); setMsg(null); setC((p) => ({ ...p, tees: p.tees.map((x) => (x.name !== name ? x : { ...x, holes: (x.holes || []).some((q) => k(q) === k(h)) ? (x.holes || []).map((q) => (k(q) === k(h) ? { ...q, yards: v } : q)) : [...(x.holes || []), { num: h.num, nine: h.nine ?? null, par: h.par ?? null, si: h.si ?? null, yards: v }] })), ...(name === p.defaultTee ? { holes: p.holes.map((q) => (k(q) === k(h) ? { ...q, yards: v } : q)) } : {}) })); };
  const setRate = (name: string, f: "rating" | "slope", w: boolean, v: number | null) => { setMsg(null); setC((p) => ({ ...p, tees: p.tees.map((x) => { if (x.name !== name) return x; if (!w) return { ...x, [f]: v }; const F = { ...(x.ratings?.F || {}), [f]: v }, { F: _f, ...o } = x.ratings || {}; const r = F.rating != null || F.slope != null ? { ...o, F } : o; return { ...x, ratings: Object.keys(r).length ? r : undefined }; }) })); };
  const rate = (x: T | undefined, f: "rating" | "slope", w: boolean): number | null => (w ? x?.ratings?.F?.[f] : x?.[f]) ?? null;
  // what differs from the stored card, hole by hole, with the tees named
  const edits = useMemo(() => { const out: any[] = [];
    for (const h of c.holes) { const o = src.holes.find((x) => k(x) === k(h)); if (!o) continue; const base = { num: h.num, ...(h.nine ? { nine: h.nine } : {}) };
      if (!src.tees.length) { const e: any = { ...base }; if ((h.par ?? null) !== (o.par ?? null)) e.par = h.par; if ((h.si ?? null) !== (o.si ?? null)) e.si = h.si; if ((h.yards ?? null) !== (o.yards ?? null)) e.cardYards = h.yards; if (Object.keys(e).length > (h.nine ? 2 : 1)) out.push(e); continue; }
      const yards: any[] = []; const by = new Map<string, { f: string; v: number; tees: string[] }>();
      for (const x of c.tees) { const st = src.tees.find((q) => q.name === x.name); if (!st) continue; const a = x.holes?.find((q) => k(q) === k(h)), b = st.holes?.find((q) => k(q) === k(h)); if (!a) continue;
        if ((a.yards ?? null) !== (b?.yards ?? null) && a.yards) yards.push({ tee: x.name, yards: a.yards });
        for (const f of ["par", "si"] as const) if ((a[f] ?? null) !== (b?.[f] ?? null) && a[f]) { const key = `${f}|${a[f]}`; const g = by.get(key) || { f, v: Number(a[f]), tees: [] }; g.tees.push(x.name); by.set(key, g); } }
      for (const g of by.values()) out.push({ ...base, [g.f]: g.v, tees: g.tees });
      if (yards.length) out.push({ ...base, yards }); }
    return out; }, [c, src]);
  const rates = useMemo(() => c.tees.flatMap((x) => { const st = src.tees.find((q) => q.name === x.name); if (!st) return []; return [false, true].flatMap((w) => { const e: any = { tee: x.name, ...(w ? { category: "F" } : {}) }; for (const f of ["rating", "slope"] as const) if (rate(x, f, w) !== rate(st, f, w)) e[f] = rate(x, f, w); return "rating" in e || "slope" in e ? [e] : []; }); }), [c, src]);
  const grew = c.tees.length !== src.tees.length || c.holes.length !== src.holes.length || c.tees.some((x) => !src.tees.some((q) => q.name === x.name)); // a new tee or a new card: the whole card is sent
  const changed = grew || edits.length > 0 || rates.length > 0;
  const touched = grew || JSON.stringify(c) !== JSON.stringify(src);
  // a box that had a value and is now empty: say so; an emptied box is never saved as if nothing had happened
  const emptied = grew ? [] : c.holes.filter((h) => (["par", "si", "yards"] as const).some((f) => old(h, f) != null && rowOf(h)[f] == null)).map((h) => h.num);
  // Every change is kept as a draft a moment later; back to the stored card, the draft goes.
  useEffect(() => { const now = JSON.stringify(c); if (busy || (!touched && !kept.current) || now === kept.current || !c.holes.length) return;
    const t = setTimeout(() => { if (!touched) { kept.current = ""; setDraftAt(0); void putDraft({ op: "discard" }); return; } void putDraft({ op: "save", baseVersion: d.version, card: { ...c, from } }).then((r) => { if (r?.ok) { kept.current = now; setDraftAt(r.at); } }); }, 800);
    return () => clearTimeout(t); }, [c, touched, busy, from]); // eslint-disable-line react-hooks/exhaustive-deps
  const holesChanged = new Set(edits.map((e) => `${e.nine || ""}#${e.num}`)).size;
  const lvl = cardLevel({ holes: src.holes, tees: src.tees, verified: !!d.course?.verified, status: d.trust?.status, doubt: (d.trust?.holes || []).filter((h: any) => h.status === "suspect").map((h: any) => h.num), scan: d.scanIssues || 0 });
  const doubt = new Map<string, string>((d.trust?.holes || []).filter((h: any) => h.status === "suspect").map((h: any) => [k(h), String(h.reasons?.[0] || "")]));
  const log = useMemo(() => { const m = new Map<string, string>(); for (const e of d.corrections || []) for (const x of e.changes || []) if (x.hole) m.set(`${x.nine || ""}#${x.hole}|${x.field}`, `Corrected ${new Date(e.at).toLocaleDateString()}: ${FIELD[x.field] || x.field} ${x.from ?? "none"} to ${x.to ?? "none"}`); return m; }, [d]);
  const siNow = siState(c.holes.map((h) => rowOf(h)));
  const fail = (r: any) => (r?.error === "version-conflict" ? "Someone changed this scorecard meanwhile. It has been reloaded; make the change again."
    : r?.error === "si-not-permutation" ? "Two holes have the same stroke index. Change both, then save."
    : r?.error === "bad-yards" ? `Hole ${r.hole}: the yardage must be between 40 and 900.`
    : r?.error === "bad-value" ? `Hole ${r.hole}: that ${FIELD[r.field] || "value"} is not possible.`
    : r?.error === "not-verifiable" || r?.error === "replacement-invalid" ? `Not saved yet. ${plain(r.issues)}`
    : r?.error === "bad-rating" ? `${r.tee}: that ${r.field === "slope" ? "slope is not between 55 and 155" : "course rating is not possible"}.`
    : "Couldn't save. Check the connection and try again.");
  const plain = (issues: any[]) => { const s = new Set((issues || []).map((i: any) => { const c0 = String(i.code || ""), at = i.hole ? ` on hole ${i.hole}` : i.tee ? ` (${i.tee})` : ""; return c0.startsWith("si") ? "Every hole needs its own stroke index." : c0.startsWith("par") ? `Check the par${at}.` : /yard|total/.test(c0) ? `A yardage is missing or does not add up${at}.` : /rating|slope/.test(c0) ? `Check the rating and slope${at}.` : `Something is missing${at}.`; })); return [...s].slice(0, 3).join(" "); };
  // Holes corrected since someone last compared the card with the real one. The rest of a verified card stays confirmed.
  // P16 — opened from a reported hole: that row is marked and brought into view, on its own nine.
  const want = holeOfLayout(at?.layout, at?.hole), told = !at?.hole ? "" : want ? k(c.holes.filter((h) => normNine(h.nine) === want.nine)[want.at - 1] || { num: 0 }) : k(c.holes.find((h) => h.num === at.hole) || { num: 0 }), row = useRef<HTMLTableRowElement>(null);
  useEffect(() => { row.current?.scrollIntoView({ block: "center" }); }, [told]);
  const holeName = (key: string) => { const [nine, n] = key.split("#"); return nine ? `${nine} ${n}` : n; };
  const open: string[] = d.course?.verified && Array.isArray(d.checked?.open) ? d.checked.open : [];
  const listed = (l: string[]) => `hole${l.length === 1 ? "" : "s"} ${l.map(holeName).join(", ")}`;
  const save = async (verify: boolean) => {
    // Verified means a person compared it. One question, no typing: what they checked is what gets confirmed.
    const mine = [...new Set([...open, ...edits.map((e) => `${e.nine || ""}#${e.num}`)])], few = !!d.course?.verified && !grew && mine.length > 0;
    if (verify && !(await askConfirm(few ? `Did you check ${listed(mine)} against the course's own scorecard?` : "Did you compare every hole and tee with the course's own scorecard?", { title: "Mark verified", confirmLabel: "Yes, it matches", cancelLabel: "Not yet" }))) return;
    setBusy(true); setMsg(null);
    const body: any = { id, baseVersion: d.version, verify, ...(verify ? { checked: few ? "changes" : "card" } : {}), opId: `sc-${id}-${d.version}-${Date.now()}` };
    if (from.trim()) body.evidence = from.trim().slice(0, 300); if (grew) body.replace = { holes: c.holes, tees: c.tees, defaultTee: c.defaultTee || c.tees[0]?.name || null }; else { body.holes = edits; if (rates.length) body.ratings = rates; }
    const r: any = await fetch("/api/admin/courses/correct", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify(body) }).then((x) => x.json()).catch(() => null);
    setBusy(false);
    if (!r?.ok) { setMsg({ ok: false, text: fail(r) }); if (r?.error === "version-conflict") onDone(); return; }
    const kept = [...new Set<string>((r.kept || []).map((x: any) => `${x.tee} keeps ${x.field === "par" ? "par" : "stroke index"} ${x.value} on hole ${x.hole}`))];
    setMsg({ ok: true, text: `${verify ? "Saved and verified." : r.verified && r.unconfirmed?.length ? `Saved. ${r.unconfirmed.length === 1 ? "That hole is" : "Those holes are"} marked as corrected, not yet confirmed.` : r.wasVerified && !r.verified ? "Saved. So much changed that the scorecard is no longer marked verified. Compare it with the course's own scorecard, then mark it." : "Saved."} New rounds use this scorecard. Rounds already played keep theirs until the golfer updates them in History.${r.map ? ` ${r.map}` : ""}${kept.length ? ` ${kept.slice(0, 3).join("; ")}.` : ""}` }); onDone();
  };
  const addTee = async () => {
    const name = ((await askText("Name of the tee, as printed on the scorecard.", { title: "Add a tee", placeholder: "White", required: true, confirmLabel: "Add" })) || "").trim().slice(0, 24); if (!name) return;
    if (c.tees.some((x) => x.name.toLowerCase() === name.toLowerCase())) { setMsg({ ok: false, text: `There already is a ${name} tee.` }); return; }
    setC((p) => ({ ...p, tees: [...p.tees, { name, holes: p.holes.map((h) => ({ num: h.num, nine: h.nine ?? null, par: h.par ?? null, si: h.si ?? null, yards: p.tees.length ? null : h.yards ?? null })) }], defaultTee: p.defaultTee || name })); setTee(name);
  };
  const blank = async () => {
    let names: (string | null)[] = [null]; if (kind === "nines") { const a = await askText("The names of the nines, as printed, with a comma between them.", { title: "Nines", placeholder: "Red, White, Blue", required: true, confirmLabel: "Continue" }); names = [...new Set((a || "").split(",").map((x) => x.trim().slice(0, 24)).filter(Boolean))].slice(0, 4); if (names.length < 2) return; }
    setC({ holes: names.flatMap((nine) => Array.from({ length: kind === "18" ? 18 : 9 }, (_, i) => ({ num: i + 1, nine, par: null, si: null, yards: null }))), tees: [], defaultTee: null }); setMsg(null);
  };
  // What the reader saw goes into the boxes and is marked there. A box it could not read keeps what it had.
  const scan = async (file: File | undefined) => { if (fileIn.current) fileIn.current.value = ""; if (!file) return; setReading(true); setMsg(null);
    try { const nn = new Set(c.holes.map((h) => h.nine || "")).size, r = await readScorecard(file, c.holes.length ? (nn > 1 ? "nines" : c.holes.length === 9 ? "9" : "18") : kind); if (!r) return; if (!r.holes.length) throw new Error("unreadable");
      const src0 = /\.pdf$/i.test(file.name) ? "PDF of the scorecard" : "Photo of the scorecard"; setFrom((f) => f || src0);
      if (!c.holes.length) { setC({ holes: r.holes, tees: r.tees, defaultTee: r.defaultTee }); setTee(r.defaultTee || ""); setMsg({ ok: true, text: "Compare every box with the printed scorecard. Empty boxes could not be read." }); return; }
      if (r.holes.length !== c.holes.length) { setMsg({ ok: false, text: `The picture has ${r.holes.length} holes and this scorecard has ${c.holes.length}. Nothing was changed.` }); return; }
      const lk = (q: H) => `${String(q.nine || "").toLowerCase()}#${q.num}`, mix = (a: H, b?: H): H => ({ ...a, par: b?.par || a.par, si: b?.si || a.si, yards: b?.yards || a.yards });
      setC((p) => { const tees = p.tees.map((t0) => { const b = r.tees.find((x) => x.name.toLowerCase() === t0.name.toLowerCase()); return b ? { ...t0, ...(b.rating != null ? { rating: b.rating } : {}), ...(b.slope != null ? { slope: b.slope } : {}), holes: (t0.holes || []).map((h) => mix(h, b.holes.find((q) => lk(q) === lk(h)))) } : t0; }), extra = r.tees.filter((b) => !p.tees.some((t0) => t0.name.toLowerCase() === b.name.toLowerCase())).map((b) => ({ ...b, holes: p.holes.map((h) => ({ ...(b.holes.find((q) => lk(q) === lk(h)) || {}), num: h.num, nine: h.nine ?? null })) }));
        const all = [...tees, ...extra], dt = all.find((x) => x.name === p.defaultTee); return { holes: p.holes.map((h) => { const b = r.holes.find((q) => lk(q) === lk(h)), dh = dt?.holes?.find((q) => k(q) === k(h)); return { ...h, par: b?.par || h.par, si: b?.si || h.si, yards: dh?.yards ?? h.yards }; }), tees: all, defaultTee: p.defaultTee || all[0]?.name || null }; });
      setTee((t0) => t0 || r.tees[0]?.name || ""); setMsg({ ok: true, text: "Marked boxes differ from the scorecard in GS2. Compare them with the printed scorecard, then save." });
    } catch (e: any) { setMsg({ ok: false, text: e?.message === "busy" ? "Too many scorecards were read just now. Try again in a few minutes." : "That could not be read. Try a flatter, brighter picture, or type the scorecard in." }); } finally { setReading(false); } };
  const pick = <><input ref={fileIn} type="file" accept="image/*,application/pdf" hidden aria-label="Scorecard photo or PDF" data-testid="card-file" onChange={(e) => void scan(e.target.files?.[0])} /><button className="ghostbtn" disabled={reading || busy} onClick={() => fileIn.current?.click()}><ScanLine size={16} aria-hidden /> {reading ? "Reading…" : "Photo or PDF"}</button></>;
  const nines = [...new Set(c.holes.map((h) => h.nine || ""))];
  const field = (h: H, f: "si" | "yards", max: number) => { const v = rowOf(h)[f]; const ch = (v ?? null) !== (old(h, f) ?? null); return <input className={ch ? "ch" : ""} inputMode="numeric" value={v ?? ""} aria-label={`Hole ${h.num}${h.nine ? ` ${h.nine}` : ""} ${f === "si" ? "stroke index" : "yards"}`} onChange={(e) => { const x = Number(e.target.value.replace(/\D/g, "")); if (x > max) return; set(h, f, x > 0 ? x : null); }} />; };
  const yIn = (name: string, h: H) => { const v = teeYards(name, h); return <input className={(v ?? null) !== (oldYards(name, h) ?? null) ? "ch" : ""} inputMode="numeric" value={v ?? ""} aria-label={`Hole ${h.num}${h.nine ? ` ${h.nine}` : ""} ${name} yards`} onChange={(e) => { const x = Number(e.target.value.replace(/\D/g, "")); if (x <= 900) setYards(name, h, x > 0 ? x : null); }} />; };
  const sum = (l: (number | null | undefined)[]) => (l.length && l.every((v) => Number(v) > 0) ? l.reduce((a: number, v) => a + Number(v), 0) : null), cols = wide && c.tees.length > 1 ? c.tees.map((x) => x.name) : [tee];
  const rIn = (x: T, f: "rating" | "slope", w: boolean) => { const v = rate(x, f, w), was = rate(src.tees.find((q) => q.name === x.name), f, w); return <input key={`${x.name}${f}${w}${was}${draftAt ? "d" : ""}`} className={v !== was ? "ch" : ""} inputMode="decimal" defaultValue={v ?? ""} aria-label={`${x.name} ${w ? "women's " : ""}${f}`} onBlur={(e) => { const n = Number(e.target.value.replace(",", ".")); const next = e.target.value.trim() && Number.isFinite(n) && n > 0 ? (f === "slope" ? Math.round(n) : Math.round(n * 10) / 10) : null; e.target.value = next == null ? "" : String(next); if (next !== v) setRate(x.name, f, w, next); }} />; };
  const missingYards = !!t && c.holes.some((h) => !n0(rowOf(h).yards));
  return (
    <section className="sce" data-testid="scorecard-editor">
      <div className="sce-top"><span className={`cda-chip ${TONE[lvl.level]}`} data-testid="card-level" data-level={lvl.level}>{CARD_LEVEL_LABEL[lvl.level]}</span>
        {lvl.level === "verified" ? <span className="sce-say" data-testid="card-say">{open.length ? `Confirmed, except ${listed(open)}, corrected since.` : d.checked ? "Compared with the course's scorecard by an administrator." : "Marked verified earlier."}</span> : lvl.level === "complete" ? <span className="sce-say">Nothing looks wrong. Compare it with the printed card, then mark it verified.</span> : null}</div>
      {lvl.missing.length > 0 && <ul className="sce-todo" data-testid="card-todo">{lvl.missing.slice(0, 6).map((m) => <li key={m}>{lvl.level === "attention" ? <AlertTriangle size={15} aria-hidden /> : null}<span>{m}</span></li>)}</ul>}
      {!c.holes.length ? (
        <>
          <div className="sce-tees" role="group" aria-label="Holes">{([["18", "18 holes"], ["9", "9 holes"], ["nines", "Nines"]] as const).map(([v, l]) => <button key={v} className={kind === v ? "on" : ""} aria-pressed={kind === v} onClick={() => setKind(v)}>{l}</button>)}</div>
          <div className="sce-acts"><button className="primary" onClick={() => void blank()}>Type it in</button>{pick}</div>
        </>
      ) : (<>
        <div className="sce-tees" role="group" aria-label="Tee">
          {c.tees.map((x) => <button key={x.name} className={x.name === tee ? "on" : ""} aria-pressed={x.name === tee} onClick={() => setTee(x.name)}>{x.name}</button>)}
          <button onClick={() => void addTee()}><Plus size={15} aria-hidden /> Tee</button>
          <span className="sce-scan">{pick}</span>
        </div>
        {nines.map((nine) => (
          <div className="sce-scroll" key={nine}><table className={`sce-tbl ${cols.length > 1 ? "all" : ""}`} style={cols.length > 1 ? { maxWidth: 240 + cols.length * 96 } : undefined}>
            {nine && <caption>{nine}</caption>}
            <thead><tr><th scope="col">Hole</th><th scope="col">Par</th><th scope="col">Index</th>{cols.length > 1 ? cols.map((n) => <th scope="col" key={n}>{n}</th>) : <th scope="col">{d.cardUnit === "m" ? "Metres" : "Yards"}</th>}</tr></thead>
            <tbody>{c.holes.filter((h) => (h.nine || "") === nine).map((h) => { const r = rowOf(h), why = doubt.get(k(h)); const chP = (r.par ?? null) !== (old(h, "par") ?? null); const notes = ["par", "si", "yards"].map((f) => log.get(`${k(h)}|${f}`)).filter(Boolean); return (
              <tr key={k(h)} ref={k(h) === told ? row : undefined} data-hole={h.num} data-reported={k(h) === told || undefined} className={[why && !chP ? "bad" : "", k(h) === told ? "told" : ""].join(" ").trim()} title={notes.join("; ") || undefined}>
                <th scope="row">{h.num}{notes.length ? <span className="sce-dot" aria-label={notes.join("; ")} role="img" /> : null}</th>
                <td><select className={chP ? "ch" : ""} aria-label={`Hole ${h.num}${h.nine ? ` ${h.nine}` : ""} par`} value={r.par ?? ""} onChange={(e) => set(h, "par", Number(e.target.value) || null)}>{r.par == null && <option value="">—</option>}{[3, 4, 5, 6].map((p) => <option key={p} value={p}>{p}</option>)}</select></td>
                <td>{field(h, "si", 18)}</td>{cols.length > 1 ? cols.map((n) => <td key={n}>{n === tee ? field(h, "yards", 900) : yIn(n, h)}</td>) : <td>{field(h, "yards", 900)}</td>}
              </tr>); })}</tbody>
            {(() => { const l = c.holes.filter((h) => (h.nine || "") === nine), part = l.length === 18 ? [["Out", l.slice(0, 9)], ["In", l.slice(9)], ["Total", l]] as const : [["Total", l]] as const, y = (n: string, h: H) => (n === tee ? rowOf(h).yards : teeYards(n, h)); return <tfoot>{part.map(([w, hs]) => <tr key={w}><th scope="row">{w}</th><td>{sum(hs.map((h) => rowOf(h).par)) ?? "—"}</td><td />{cols.map((n) => <td key={n || "y"}>{sum(hs.map((h) => y(n, h))) ?? "—"}</td>)}</tr>)}</tfoot>; })()}
          </table></div>))}
        {c.tees.length > 0 && <div className="sce-scroll"><table className="sce-tbl sce-rate" data-testid="card-ratings"><thead><tr><th scope="col">Tee</th><th scope="col">Rating</th><th scope="col">Slope</th><th scope="col">Women's rating</th><th scope="col">Women's slope</th></tr></thead><tbody>{c.tees.map((x) => <tr key={x.name}><th scope="row">{x.name}</th><td>{rIn(x, "rating", false)}</td><td>{rIn(x, "slope", false)}</td><td>{rIn(x, "rating", true)}</td><td>{rIn(x, "slope", true)}</td></tr>)}</tbody></table></div>}
        {changed && <label className="sce-from"><span>Source</span><input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="Link or printed card (optional)" maxLength={200} /></label>}
        {c.tees.length > 1 && <label className="sce-solo"><input type="checkbox" checked={solo} onChange={(e) => setSolo(e.target.checked)} /> Change par and index for {tee} only</label>}
        {siNow === "repeated" && changed && <p className="sce-note bad" role="status">Two holes have the same stroke index.</p>}
        {emptied.length > 0 && <p className="sce-note bad" role="status">Fill in the empty box on hole {emptied.slice(0, 4).join(", ")}, or undo the change.</p>}
        {grew && missingYards && <p className="sce-note">Enter every yardage for {tee} before saving.</p>}
        <div className="sce-acts">
          {changed && <button className="primary" disabled={busy || emptied.length > 0 || (grew && missingYards)} onClick={() => void save(false)} data-testid="card-save">{busy ? "Saving…" : grew ? "Save scorecard" : holesChanged ? `Save ${holesChanged} hole${holesChanged === 1 ? "" : "s"}` : "Save"}</button>}
          {touched && <button className="ghostbtn" disabled={busy} onClick={() => { setC(src); setFrom(""); setMsg(null); }}>Undo changes</button>}
          {(!d.course?.verified || changed || open.length > 0) && <button className="ghostbtn" disabled={busy || emptied.length > 0 || (grew && missingYards)} onClick={() => void save(true)} data-testid="card-verify"><ShieldCheck size={15} aria-hidden /> {changed ? "Save and mark verified" : open.length ? `Confirm ${listed(open)}` : "Mark verified"}</button>}
        </div>
      </>)}
      {draftAt > 0 && touched && <p className="sce-note" data-testid="card-draft">Draft kept. Golfers do not see it until it is saved.</p>}
      {oldDraft && <div className="mw-suggest" data-testid="card-old-draft"><span>There is an unfinished scorecard from before this one was changed.</span><button className="ghostbtn" onClick={() => take(oldDraft)}>Open it</button><button className="ghostbtn" onClick={() => { setOldDraft(null); void putDraft({ op: "discard" }); }}>Discard</button></div>}
      {msg && <p className={`sce-note ${msg.ok ? "ok" : "bad"}`} role={msg.ok ? "status" : "alert"} data-testid="card-msg">{msg.ok ? <Check size={15} aria-hidden /> : null} <span>{msg.text}</span></p>}
    </section>
  );
}
