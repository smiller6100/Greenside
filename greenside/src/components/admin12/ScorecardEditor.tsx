// P13 — the scorecard, as a scorecard: every hole's par, stroke index and yardage for one tee at a time, editable in
// place, one Save. It answers three questions: what is wrong, what to do, and did it work.
//   - Any hole can be corrected, not only the ones the checks doubt (a wrong par can be perfectly plausible).
//   - A par or stroke index applies to every tee that has the same value now; a tee with its own par keeps it, and the
//     result says so. "Only this tee" narrows it. The server still gets each tee named (it never guesses).
//   - A tee can be added by typing its yardages; a course with no scorecard starts from an empty 9 or 18.
//   - Saving needs no explanation: who, when, the old and the new value are recorded by the server.
//   - Golfers' scores are never touched. A round already played keeps the card it was played on.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, AlertTriangle, Plus, ShieldCheck } from "lucide-react";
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
  useEffect(() => { setC(src); setTee((t) => (src.tees.some((x) => x.name === t) ? t : src.defaultTee && src.tees.some((x) => x.name === src.defaultTee) ? src.defaultTee! : src.tees[0]?.name || "")); setSolo(false); }, [src]);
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
  const grew = c.tees.length !== src.tees.length || c.holes.length !== src.holes.length; // a new tee or a new card: the whole card is sent
  const changed = grew || edits.length > 0;
  const touched = grew || JSON.stringify(c) !== JSON.stringify(src);
  // a box that had a value and is now empty: say so; an emptied box is never saved as if nothing had happened
  const emptied = grew ? [] : c.holes.filter((h) => (["par", "si", "yards"] as const).some((f) => old(h, f) != null && rowOf(h)[f] == null)).map((h) => h.num);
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
    if (grew) body.replace = { holes: c.holes, tees: c.tees, defaultTee: c.defaultTee || c.tees[0]?.name || null }; else body.holes = edits;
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
  const blank = (n: number) => { setC({ holes: Array.from({ length: n }, (_, i) => ({ num: i + 1, nine: null, par: null, si: null, yards: null })), tees: [], defaultTee: null }); setMsg({ ok: true, text: "Fill in the card, add a tee, then save." }); };
  const nines = [...new Set(c.holes.map((h) => h.nine || ""))];
  const field = (h: H, f: "si" | "yards", max: number) => { const v = rowOf(h)[f]; const ch = (v ?? null) !== (old(h, f) ?? null); return <input className={ch ? "ch" : ""} inputMode="numeric" value={v ?? ""} aria-label={`Hole ${h.num}${h.nine ? ` ${h.nine}` : ""} ${f === "si" ? "stroke index" : "yards"}`} onChange={(e) => { const x = Number(e.target.value.replace(/\D/g, "")); if (x > max) return; set(h, f, x > 0 ? x : null); }} />; };
  const missingYards = !!t && c.holes.some((h) => !n0(rowOf(h).yards));
  return (
    <section className="sce" data-testid="scorecard-editor">
      <div className="sce-top"><span className={`cda-chip ${TONE[lvl.level]}`} data-testid="card-level" data-level={lvl.level}>{CARD_LEVEL_LABEL[lvl.level]}</span>
        {lvl.level === "verified" ? <span className="sce-say" data-testid="card-say">{open.length ? `Confirmed, except ${listed(open)}, corrected since.` : d.checked ? "Compared with the course's scorecard by an administrator." : "Marked verified earlier."}</span> : lvl.level === "complete" ? <span className="sce-say">Nothing looks wrong. Compare it with the printed card, then mark it verified.</span> : null}</div>
      {lvl.missing.length > 0 && <ul className="sce-todo" data-testid="card-todo">{lvl.missing.slice(0, 6).map((m) => <li key={m}>{lvl.level === "attention" ? <AlertTriangle size={15} aria-hidden /> : null}<span>{m}</span></li>)}</ul>}
      {!c.holes.length ? (
        <div className="sce-acts"><button className="primary" onClick={() => blank(18)}>Enter 18 holes</button><button className="ghostbtn" onClick={() => blank(9)}>Enter 9 holes</button></div>
      ) : (<>
        <div className="sce-tees" role="group" aria-label="Tee">
          {c.tees.map((x) => <button key={x.name} className={x.name === tee ? "on" : ""} aria-pressed={x.name === tee} onClick={() => setTee(x.name)}>{x.name}</button>)}
          <button onClick={() => void addTee()}><Plus size={15} aria-hidden /> Tee</button>
        </div>
        {nines.map((nine) => (
          <table className="sce-tbl" key={nine}>
            {nine && <caption>{nine}</caption>}
            <thead><tr><th scope="col">Hole</th><th scope="col">Par</th><th scope="col">Index</th><th scope="col">{d.cardUnit === "m" ? "Metres" : "Yards"}</th></tr></thead>
            <tbody>{c.holes.filter((h) => (h.nine || "") === nine).map((h) => { const r = rowOf(h), why = doubt.get(k(h)); const chP = (r.par ?? null) !== (old(h, "par") ?? null); const notes = ["par", "si", "yards"].map((f) => log.get(`${k(h)}|${f}`)).filter(Boolean); return (
              <tr key={k(h)} ref={k(h) === told ? row : undefined} data-hole={h.num} data-reported={k(h) === told || undefined} className={[why && !chP ? "bad" : "", k(h) === told ? "told" : ""].join(" ").trim()} title={notes.join("; ") || undefined}>
                <th scope="row">{h.num}{notes.length ? <span className="sce-dot" aria-label={notes.join("; ")} role="img" /> : null}</th>
                <td><select className={chP ? "ch" : ""} aria-label={`Hole ${h.num}${h.nine ? ` ${h.nine}` : ""} par`} value={r.par ?? ""} onChange={(e) => set(h, "par", Number(e.target.value) || null)}>{r.par == null && <option value="">—</option>}{[3, 4, 5, 6].map((p) => <option key={p} value={p}>{p}</option>)}</select></td>
                <td>{field(h, "si", 18)}</td><td>{field(h, "yards", 900)}</td>
              </tr>); })}</tbody>
          </table>))}
        {c.tees.length > 1 && <label className="sce-solo"><input type="checkbox" checked={solo} onChange={(e) => setSolo(e.target.checked)} /> Change par and index for {tee} only</label>}
        {siNow === "repeated" && changed && <p className="sce-note bad" role="status">Two holes have the same stroke index.</p>}
        {emptied.length > 0 && <p className="sce-note bad" role="status">Fill in the empty box on hole {emptied.slice(0, 4).join(", ")}, or undo the change.</p>}
        {grew && missingYards && <p className="sce-note">Enter every yardage for {tee} before saving.</p>}
        <div className="sce-acts">
          {changed && <button className="primary" disabled={busy || emptied.length > 0 || (grew && missingYards)} onClick={() => void save(false)} data-testid="card-save">{busy ? "Saving…" : grew ? "Save scorecard" : `Save ${holesChanged} hole${holesChanged === 1 ? "" : "s"}`}</button>}
          {touched && <button className="ghostbtn" disabled={busy} onClick={() => { setC(src); setMsg(null); }}>Undo changes</button>}
          {(!d.course?.verified || changed || open.length > 0) && <button className="ghostbtn" disabled={busy || emptied.length > 0 || (grew && missingYards)} onClick={() => void save(true)} data-testid="card-verify"><ShieldCheck size={15} aria-hidden /> {changed ? "Save and mark verified" : open.length ? `Confirm ${listed(open)}` : "Mark verified"}</button>}
        </div>
      </>)}
      {msg && <p className={`sce-note ${msg.ok ? "ok" : "bad"}`} role={msg.ok ? "status" : "alert"} data-testid="card-msg">{msg.ok ? <Check size={15} aria-hidden /> : null} <span>{msg.text}</span></p>}
    </section>
  );
}
