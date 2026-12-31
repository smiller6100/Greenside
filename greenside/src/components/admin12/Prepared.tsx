// Scorecards already read from the clubs' own cards (src/courses/<state>.json), each with what adding it would do to GS2 now. The server decides, and
// decides again when it writes (worker/coursePackage.ts); one course at a time, so one that cannot be added holds nothing up.
import { Fragment, useEffect, useRef, useState } from "react";
import { useRefresh } from "../../lib/refresh";
import { askConfirm } from "../ui/ask9";
import { clubCourses, clubKey, type Ask, type ClubCard } from "../../lib/clubCard";
import { go } from "./shared";
const FILES = import.meta.glob<{ default: unknown }>("../../courses/*.json"), AUTO = import.meta.glob<{ default: unknown }>("../../courses/auto/*.json"); // a file of its own for each state, asked for only here
const CHIP: Record<string, [string, string]> = { add: ["Ready", "ok"], card: ["Ready", "ok"], done: ["In GS2", ""], clash: ["Two records", "warn"], working: ["In progress", ""], kept: ["Verified", "ok"], differs: ["Differs", "warn"], look: ["Same course?", "warn"], archived: ["Archived", ""], held: ["Held", "warn"], check: ["To compare", "warn"] };
const WHY: Record<string, string> = { "version-conflict": "somebody else changed it meanwhile. Look at it again.", "card-changed": "somebody else changed it meanwhile. Look at it again.", "preview-changed": "it changed since this was shown. Look at it again.", "changed-since": "it was changed after it was added, so it stays.", duplicate: "GS2 has a course of that name there." };
/** The scorecard at its first open question: layout, hole and tee. */
const askAt = (c: ClubCard) => { const a = (c.ask || []).find((x) => x.hole) || c.ask?.[0]; return `scorecard?${a?.layout ? `layout=${encodeURIComponent(`n:${a.layout.toLowerCase()}`)}&` : ""}${a?.hole ? `hole=${a.hole}&` : ""}${a?.tee ? `tee=${encodeURIComponent(a.tee)}&` : ""}`; };
/** A reader's questions, together by tee or row and kind: "Blue, yards: hole 5 (336?), 9". */
const asksBy = (l: Ask[]): [string, string][] => { const m = new Map<string, string[]>(); for (const a of l) { const w = a.tee || a.row || "", k = [a.layout, w, w.toLowerCase().includes(a.what) ? "" : a.what].filter(Boolean).join(", ").replace(/^./, (x) => x.toUpperCase()); m.set(k, [...(m.get(k) || []), a.hole ? `${a.hole}${a.read ? ` (${a.read}?)` : ""}` : a.why || a.read || ""]); } return [...m].map(([k, v]) => [k, `${/^\d/.test(v[0]) ? "hole " : ""}${[...new Set(v)].join(", ")}`]); };
type Diff = { tee: string; what: string; hole?: string; have: string; club: string };
/** Every value that differs, together by tee and kind: "White, yards" and then each hole. Nothing is left out: this is what a person agrees to. */
const groups = (l: Diff[]): [string, Diff[]][] => { const m = new Map<string, Diff[]>(); for (const d of l) { const k = [d.tee, d.what].filter(Boolean).join(", "); m.set(k, [...(m.get(k) || []), d]); } return [...m]; };
const TOLD: [string, string][] = [["published", "published"], ["updated", "completed"], ["drafted", "started as a draft"], ["unchanged", "unchanged"], ["held", "held"], ["failed", "failed"]];
export default function Prepared({ st, focus, onFocus, adminKey, onChanged }: { st: string; /** a course of the list below that was tapped */ focus?: string; onFocus?: (id: string) => void; adminKey: string; onChanged: () => void }) {
  const [list, setList] = useState<ClubCard[]>([]), [rows, setRows] = useState<any[]>([]), [busy, setBusy] = useState(""), [msg, setMsg] = useState(""), now = useRef(st), [same, setSame] = useState<Record<string, string>>({}), said = useRef(same); said.current = same;
  const ask = async (op: string, courses: ClubCard[], x: any = {}): Promise<any> => (await fetch("/api/admin/courses/package", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify({ op, courses, same: said.current, ...x }) })).json();
  const load = async () => { try { const get = async (f?: () => Promise<{ default: unknown }>) => (f ? ((await f()).default as ClubCard[]) : []), hand = await get(FILES[`../../courses/${st}.json`]), l: ClubCard[] = [...hand, ...(await get(AUTO[`../../courses/auto/${st}.json`])).filter((a) => !hand.some((h) => h.id === a.id))]; if (now.current !== st) return; const j = l.length ? await ask("preview", l) : { rows: [] }; if (now.current !== st) return; setList(l); setRows(j.rows || []); } catch { /* the last answer stays */ } };
  useRefresh(load);
  useEffect(() => { now.current = st; setList([]); setRows([]); setMsg(""); setSame({}); said.current = {}; void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [st]);
  const src = new Map<string, ClubCard>(); for (const c of list) for (const x of clubCourses(c)) src.set(clubKey(x), x);
  const one = async (op: string, key: string, x: any = {}): Promise<{ outcome: string; why: string }> => { const c = list.find((l) => clubCourses(l).some((y) => clubKey(y) === key)), was = rows.find((r) => r.key === key); if (!c) return { outcome: "failed", why: "" };
    try { const j = await ask(op, [c], { key, mark: was?.mark, ...x }); if (j.row) setRows((l) => l.map((r) => (r.key === key ? j.row : r))); return { outcome: j.outcome || (j.ok ? "published" : "failed"), why: j.ok ? j.waits || "" : WHY[j.error] || j.row?.say || "that did not work. Try again." }; } catch { return { outcome: "failed", why: "the connection dropped. Nothing was changed twice: try again." }; } };
  const act = async (op: string, key: string, x: any = {}) => { if (busy) return; setBusy(key); setMsg(""); const o = await one(op, key, x); if (["held", "failed"].includes(o.outcome)) setMsg(`${src.get(key)?.name}: ${o.why}`); else onChanged(); setBusy(""); };
  const fit = rows.filter((r) => (r.act === "add" || r.act === "card") && !r.waits), twice = fit.filter((r) => src.get(r.key)?.go), first = Math.min(...twice.map((r) => src.get(r.key)!.go!)), next = twice.filter((r) => src.get(r.key)!.go === first); // together only what two readers read the same and what was seen to play (tools/courses/order.py); anything else is opened and compared
  const all = async () => { if (busy || !(await askConfirm(`${next.map((r) => r.name).join(", ")}. Golfers can find and play them right away.`, { title: `Publish ${next.length} courses?`, confirmLabel: "Publish" }))) return; setBusy("all"); setMsg(""); const got: Record<string, string[]> = {}; for (const r of next) { const o = await one("add", r.key); (got[o.outcome] ||= []).push(["published", "updated", "unchanged"].includes(o.outcome) || !o.why ? r.name : `${r.name} (${o.why.replace(/\.$/, "")})`); } onChanged(); setBusy("");
    setMsg(TOLD.filter(([k]) => got[k]).map(([k, w]) => `${got[k].length} ${w}${k === "published" || k === "updated" ? "" : `: ${got[k].join(", ")}`}`).join(". ") + "."); };
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (!focus || !box.current) return; const e = [...box.current.querySelectorAll<HTMLDetailsElement>("details[data-key]")].find((x) => x.dataset.key!.split(":")[0] === focus); if (e) { box.current.open = true; e.open = true; e.scrollIntoView({ block: "start", behavior: "smooth" }); e.querySelector("summary")?.focus({ preventScroll: true }); } onFocus?.(""); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [focus]);
  if (!rows.length) return null;
  return (
    <details className="pkg" data-testid="pkg" ref={box}><summary><span>Prepared scorecards</span><i>{twice.length} ready of {rows.length}</i></summary>
      {msg && <p className="pkg-all" role="status">{msg}</p>}
      {next.length > 1 && <div className="pkg-all"><button className="ghostbtn" disabled={!!busy} onClick={() => void all()}>{busy === "all" ? "Publishing…" : `Publish the ${first === 1 ? "first" : "next"} ${next.length}`}</button></div>}
      {rows.map((r) => { const c = src.get(r.key), chip = r.waits && ["add", "card"].includes(r.act) ? ["One question", "warn"] : r.act === "done" && r.draft ? ["Started", "warn"] : ["add", "card"].includes(r.act) && c && !c.second ? ["Read once", "warn"] : CHIP[r.act], off = !!busy; return (
        <details key={r.key} className="pkg-c" data-key={r.key} data-act={r.act}><summary><span><b>{r.name}</b><span className="cda-row-sub">{r.say}</span></span><span className={`cda-chip ${chip[1]}`}>{busy === r.key ? "Working…" : chip[0]}</span></summary>
          <div className="pkg-b"><p>{r.holes} holes · {r.tees} tees{r.keepsMap ? " · Its map stays as it is" : ""}</p>
            {r.missing?.length > 0 && <ul>{r.missing.map((m: string) => <li key={m}>{m}</li>)}</ul>}{c && !c.second && ["add", "card"].includes(r.act) && <p>Read once. Compare it with the club's scorecard.</p>}{c?.fits && <p data-testid="pkg-fits">{c.fits[0] === c.fits[1] ? `The map measures all ${c.fits[1]} holes as the scorecard prints them.` : c.fits[0] >= c.fits[1] * 0.8 ? `The map measures ${c.fits[0]} of ${c.fits[1]} holes as the scorecard prints them.` : "The map numbers its holes another way than the scorecard."}</p>}{c?.note && <p>{c.note}</p>}
            {(c?.ask?.length || 0) > 0 && r.act !== "done" && <><p>{c!.certain ? `${c!.certain[0]} of ${c!.certain[1]} values read with certainty. To settle:` : "To settle:"}</p><ul data-testid="pkg-asks">{asksBy(c!.ask!).map(([k, v]) => <li key={k}><b>{k}</b>: {v}</li>)}</ul></>}
            {r.adds?.length > 0 && <><p>Fills in:</p><ul data-testid="pkg-adds">{r.adds.map((d: string) => <li key={d}>{d}</li>)}</ul></>}
            {r.diff?.length > 0 && <><p>{r.act === "differs" ? "Would change, from GS2 to the club's card:" : "GS2, and the club's card:"}</p><ul className="pkg-diff" data-testid="pkg-diff">{groups(r.diff).map(([k, l]) => <li key={k}><b>{k}</b> {l.map((d, i) => <Fragment key={i}><span>{d.hole ? `${d.hole}: ` : ""}{d.have} → {d.club}</span>{" "}</Fragment>)}</li>)}</ul></>}
            {c && <p><a className="cda-link" href={c.url} target="_blank" rel="noreferrer">The club's scorecard{c.dated ? ` (${c.dated})` : ""}</a></p>}
            <div className="pkg-do">
              {(r.act === "add" || r.act === "card") && <button className="ghostbtn" disabled={off} onClick={() => void act("add", r.key)}>{r.waits ? "Start as a draft" : r.act === "card" ? "Use this scorecard" : "Publish"}</button>}
              {r.act === "check" && <button className="ghostbtn" disabled={off} onClick={() => void act("add", r.key).then(() => { /* the row now says it is started, and Open leads to its scorecard */ })}>{r.id ? "Lay beside the scorecard in GS2" : "Start as a draft"}</button>}
              {r.act === "differs" && <button className="ghostbtn" disabled={off} onClick={() => void act("add", r.key, { use: true })}>Use the club's scorecard</button>}
              {r.act === "look" && <button className="ghostbtn" disabled={off} onClick={() => { const n = { ...said.current, [r.key]: r.near.id }; said.current = n; setSame(n); void load(); }}>Yes, the same course</button>}
              {r.act === "look" && r.why === "near" && <button className="ghostbtn" disabled={off} onClick={() => void act("add", r.key, { another: r.near.id })}>No, another course</button>}
              {r.act === "clash" && <button className="ghostbtn" onClick={() => go("review?view=duplicates")}>Settle it</button>}
              {(r.id || r.near) && <button className="ghostbtn" onClick={() => go(`course/${r.id || r.near.id}/${r.act === "working" && c?.by === "reader" ? askAt(c) : "overview?"}from=state.${st}`)}>{r.near ? `Open ${r.near.name}` : "Open"}</button>}
              {r.undo && <button className="ghostbtn" disabled={off} onClick={() => void act("undo", r.key)}>Undo</button>}
            </div></div></details>); })}
    </details>
  );
}
