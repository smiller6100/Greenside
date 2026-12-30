// Scorecards already read from the clubs' own cards (src/courses/<state>.json), each with what adding it would do to GS2 now. The server decides, and
// decides again when it writes (worker/coursePackage.ts); one course at a time, so one that cannot be added holds nothing up.
import { useEffect, useRef, useState } from "react";
import { useRefresh } from "../../lib/refresh";
import { askConfirm } from "../ui/ask9";
import { clubCourses, clubKey, type ClubCard } from "../../lib/clubCard";
import { go } from "./shared";
const FILES = import.meta.glob<{ default: unknown }>("../../courses/*.json"); // a file of its own for each state, asked for only here
const CHIP: Record<string, [string, string]> = { add: ["Ready", "ok"], card: ["Ready", "ok"], done: ["In GS2", ""], kept: ["Verified", "ok"], differs: ["Differs", "warn"], look: ["Same course?", "warn"], archived: ["Archived", ""], held: ["Held", "warn"] };
const WHY: Record<string, string> = { "version-conflict": "Somebody else changed it meanwhile. Try again.", "changed-since": "It was changed after it was added, so it stays.", duplicate: "GS2 has a course of that name there." };
export default function Prepared({ st, adminKey, onChanged }: { st: string; adminKey: string; onChanged: () => void }) {
  const [list, setList] = useState<ClubCard[]>([]), [rows, setRows] = useState<any[]>([]), [busy, setBusy] = useState(""), [msg, setMsg] = useState(""), now = useRef(st);
  const ask = async (op: string, courses: ClubCard[], x: any = {}): Promise<any> => (await fetch("/api/admin/courses/package", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify({ op, courses, ...x }) })).json();
  const load = async () => { try { const f = FILES[`../../courses/${st}.json`], l: ClubCard[] = f ? ((await f()).default as ClubCard[]) : []; if (now.current !== st) return; const j = l.length ? await ask("preview", l) : { rows: [] }; if (now.current !== st) return; setList(l); setRows(j.rows || []); } catch { /* the last answer stays */ } };
  useRefresh(load);
  useEffect(() => { now.current = st; setList([]); setRows([]); setMsg(""); void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [st]);
  const src = new Map<string, ClubCard>(); for (const c of list) for (const x of clubCourses(c)) src.set(clubKey(x), x);
  const one = async (op: string, key: string, x: any = {}): Promise<boolean> => { const c = list.find((l) => clubCourses(l).some((y) => clubKey(y) === key)); if (!c) return false;
    try { const j = await ask(op, [c], { key, ...x }); if (j.row) setRows((l) => l.map((r) => (r.key === key ? j.row : r))); if (!j.ok) setMsg(`${src.get(key)?.name}: ${WHY[j.error] || j.row?.say || "that did not work. Try again."}`); return !!j.ok; } catch { setMsg("The connection dropped. Nothing was changed twice: try again."); return false; } };
  const act = async (op: string, key: string, x: any = {}) => { if (busy) return; setBusy(key); setMsg(""); if (await one(op, key, x)) onChanged(); setBusy(""); };
  const fit = rows.filter((r) => (r.act === "add" || r.act === "card") && !r.waits), first = Math.min(...fit.map((r) => src.get(r.key)?.batch || 9)), next = fit.filter((r) => (src.get(r.key)?.batch || 9) === first);
  const all = async () => { if (busy || !(await askConfirm(`${next.map((r) => r.name).join(", ")}. Golfers can find and play them right away.`, { title: `Publish ${next.length} courses?`, confirmLabel: "Publish" }))) return; setBusy("all"); setMsg(""); let n = 0; for (const r of next) if (await one("add", r.key)) n++; onChanged(); setBusy(""); if (n === next.length) setMsg(`${n} courses published.`); };
  if (!rows.length) return null;
  return (
    <details className="pkg" data-testid="pkg"><summary><span>Prepared scorecards</span><i>{fit.length} ready of {rows.length}</i></summary>
      {msg && <p className="pkg-all" role="status">{msg}</p>}
      {next.length > 1 && <div className="pkg-all"><button className="ghostbtn" disabled={!!busy} onClick={() => void all()}>{busy === "all" ? "Publishing…" : `Publish the ${first === 1 ? "first" : "next"} ${next.length}`}</button></div>}
      {rows.map((r) => { const c = src.get(r.key), chip = r.waits && r.act !== "done" ? ["One question", "warn"] : r.act === "done" && r.draft ? ["Started", "warn"] : CHIP[r.act], off = !!busy; return (
        <details key={r.key} className="pkg-c" data-key={r.key} data-act={r.act}><summary><span><b>{r.name}</b><span className="cda-row-sub">{r.say}</span></span><span className={`cda-chip ${chip[1]}`}>{busy === r.key ? "Working…" : chip[0]}</span></summary>
          <div className="pkg-b"><p>{r.holes} holes · {r.tees} tees{r.keepsMap ? " · Its map stays as it is" : ""}</p>
            {r.missing?.length > 0 && <ul>{r.missing.map((m: string) => <li key={m}>{m}</li>)}</ul>}{c?.note && <p>{c.note}</p>}
            {r.diff?.length > 0 && <ul data-testid="pkg-diff">{r.diff.map((d: string) => <li key={d}>{d}</li>)}</ul>}
            {c && <p><a className="cda-link" href={c.url} target="_blank" rel="noreferrer">The club's scorecard{c.dated ? ` (${c.dated})` : ""}</a></p>}
            <div className="pkg-do">
              {(r.act === "add" || r.act === "card") && <button className="ghostbtn" disabled={off} onClick={() => void act("add", r.key)}>{r.waits ? "Start as a draft" : r.act === "card" ? "Use this scorecard" : "Publish"}</button>}
              {r.act === "differs" && <button className="ghostbtn" disabled={off} onClick={() => void act("add", r.key, { use: true })}>Use the club's scorecard</button>}
              {r.act === "look" && <button className="ghostbtn" disabled={off} onClick={() => void act("add", r.key, { another: r.near.id })}>No, another course</button>}
              {(r.id || r.near) && <button className="ghostbtn" onClick={() => go(`course/${r.id || r.near.id}/overview?from=state.${st}`)}>{r.near ? `Open ${r.near.name}` : "Open"}</button>}
              {r.undo && <button className="ghostbtn" disabled={off} onClick={() => void act("undo", r.key)}>Undo</button>}
            </div></div></details>); })}
    </details>
  );
}
