/// <reference types="@cloudflare/workers-types" />
// Today's course, kept by the club's own staff (`setCourse`: the superintendent, the pro shop, managers and administrators) for the courses GS2 gave the
// club access to. One row per course beside the catalog record: marks and words that end by themselves, and the crew's tasks, which only staff see. It never
// touches the scorecard or the hole map. A mark is kept under the hole itself ("white:3", "#12"), taken from the catalog's own list of holes, with the revision of
// the map it was placed on (the Worker has checked the place on that map: worker/courseAccess.ts). Golfers get what counts now with the hole map they already load (no request of its own).
// The role is read by the catalog itself and stands in the same breath as the write, as for the scorecard (courseAccess.ts).
import { mayNot, staffWord, type StaffWord } from "./courseAccess";
import { CART, COND, MARK_MAX, NOTICE_LEN, SAID_MAX, TASK_LEN, marksOn, physHoles, todayNow, type Mark, type MarkKind, type Task, type Today } from "../src/lib/courseToday";
import { normNine } from "../src/lib/playedLayout";

const J = (d: any, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
type Kept = Today & { tasks: Task[] };
const DDL = "CREATE TABLE IF NOT EXISTS course_today (cid TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER)", LOG = "CREATE TABLE IF NOT EXISTS course_today_log (n INTEGER PRIMARY KEY AUTOINCREMENT, cid TEXT NOT NULL, at INTEGER NOT NULL, by_txt TEXT, what TEXT NOT NULL)";
const LOG_KEEP = 2500, /** a report covers half a year at most */ LOG_SPAN = 186 * 86400000, TASKS_MAX = 60, DONE_KEEP = 14 * 86400000;
const read = (sql: any, cid: string): Kept => { sql.exec(DDL); let k: any = null; try { k = JSON.parse(String(sql.exec("SELECT body FROM course_today WHERE cid = ?", cid).toArray()[0]?.body || "null")); } catch { /* unreadable: nothing is claimed */ } return { marks: [], cond: [], tasks: [], ...(k || {}) }; };
const holesOf = (sql: any, cid: string): any[] => { try { const l = JSON.parse(String(sql.exec("SELECT holes FROM courses WHERE id = ?", cid).toArray()[0]?.holes || "[]")); return Array.isArray(l) ? l : []; } catch { return []; } };
const ninesOf = (hs: any[]): string[] => [...new Map(hs.filter((h) => h && typeof h.nine === "string" && normNine(h.nine)).map((h) => [normNine(h.nine), h.nine.trim()])).values()] as string[];
/** For the hole map: what counts now on the layout that is played, under its numbers, without who said it. */
export function todayFor(sql: any, cid: string, layout: string | null = null, now = Date.now()): Today | null {
  const all = read(sql, cid), t = todayNow({ ...all, marks: all.marks.length ? marksOn(all.marks, holesOf(sql, cid), layout) : [] }, now), bare = <T extends { by?: string }>(x: T): T => { const y = { ...x }; delete y.by; return y; };
  return t ? { marks: t.marks.map(bare), cond: t.cond.map(bare), ...(t.cart ? { cart: bare(t.cart) } : {}), ...(t.notice ? { notice: bare(t.notice) } : {}) } : null;
}
const at = (p: any): [number, number] | null => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === "number" && Number.isFinite(x)) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 && (p[0] !== 0 || p[1] !== 0) ? [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6] : null;
const words = (s: any, n: number) => (typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");
const till = (t: any, now: number, max: number) => (typeof t === "number" && Number.isFinite(t) && t > now ? Math.min(Math.round(t), now + max) : null);

/** One change. Returns what the log says, or why not. */
function change(t: Kept, b: any, by: string, now: number, record: () => any[]): { did: string } | { no: string } {
  const n = Number(b.n), nine = words(b.nine, 24) || undefined, hole = nine ? `${nine} ${n}` : String(n);
  if (b.op === "mark" || b.op === "unmark") {
    const k = String(b.k) as MarkKind; if (!Object.hasOwn(MARK_MAX, k)) return { no: "bad-mark" };
    const pid = physHoles(record(), nine ? "n:" + normNine(nine) : null).find((h) => h.n === n)?.pid; if (!pid) return { no: "no-hole" }; // a number this course has, on a nine it has
    const rest = t.marks.filter((m) => !(m.k === k && m.pid === pid)); if (b.op === "unmark") { const had = rest.length < t.marks.length; t.marks = rest; return { did: had ? `${k} off ${hole}` : "" }; }
    const g = at(b.g), p = k === "closed" ? null : at(b.at), end = till(b.till, now, MARK_MAX[k]), rev = String(b.rev || ""); if (!end) return { no: "bad-end" }; if (!g || !/^g\d+-\w{1,40}$/.test(rev) || (k !== "closed" && !p)) return { no: "bad-place" };
    if (k === "pin" && rest.some((m) => m.pid === pid && m.k === "green" && m.till > now)) return { no: "temp-green" }; // the hole is played to another place: a flag on the old green would be wrong
    if (rest.length >= 220) return { no: "too-many" }; const was = t.marks.length - rest.length, keep = k === "green" ? rest.filter((m) => !(m.pid === pid && m.k === "pin")) : rest;
    t.marks = [...keep, { k, pid, n, ...(nine ? { nine } : {}), g, rev, ...(p ? { at: p } : {}), till: end, set: now, by }]; return { did: `${k} ${hole}${was ? " again" : ""}` };
  }
  if (b.op === "clearpins") { const c = t.marks.filter((m) => m.k === "pin").length; t.marks = t.marks.filter((m) => m.k !== "pin"); return { did: c ? `pins cleared (${c})` : "" }; }
  if (b.op === "say") {
    const end = till(b.till, now, SAID_MAX), off = b.v == null || b.v === "" || b.on === false; if (!off && !end) return { no: "bad-end" };
    if (b.what === "cart") { if (off) delete t.cart; else if (!Object.hasOwn(CART, String(b.v))) return { no: "bad-word" }; else t.cart = { v: b.v, till: end!, set: now, by }; return { did: `carts ${off ? "anywhere" : b.v}` }; }
    if (b.what === "cond") { if (!Object.hasOwn(COND, String(b.v))) return { no: "bad-word" }; t.cond = t.cond.filter((c) => c.v !== b.v); if (!off) t.cond.push({ v: b.v, till: end!, set: now, by }); return { did: `${b.v} ${off ? "off" : "on"}` }; }
    if (b.what === "notice") { const v = words(b.v, NOTICE_LEN); if (off || !v) delete t.notice; else t.notice = { v, till: end!, set: now, by }; return { did: t.notice ? `notice: ${v}` : "notice off" }; }
    return { no: "bad-word" };
  }
  if (b.op === "task") { const text = words(b.text, TASK_LEN); if (!text) return { no: "empty" }; if (t.tasks.filter((x) => !x.done).length >= TASKS_MAX) return { no: "too-many" };
    t.tasks.push({ id: crypto.randomUUID().slice(0, 8), text, ...(Number.isInteger(n) && n >= 1 && n <= 54 ? { n, ...(nine ? { nine } : {}) } : {}), made: now, by }); return { did: `task: ${text}` }; }
  if (b.op === "done" || b.op === "drop") { const x = t.tasks.find((y) => y.id === b.taskId); if (!x) return { no: "gone" }; if (b.op === "drop") t.tasks = t.tasks.filter((y) => y !== x); else if (b.on === false) { delete x.done; delete x.doneBy; } else { x.done = now; x.doneBy = by; } return { did: `task ${b.op === "drop" ? "removed" : b.on === false ? "open again" : "done"}: ${x.text}` }; }
  return { no: "bad-op" };
}

/** Inside the catalog object. */
export async function courseTodayDO(sql: any, resolve: (id: string) => string, b: any, env: any): Promise<Response> {
  const id = resolve(String(b?.id || "")), org = String(b?.org || ""), by = String(b?.by || "").slice(0, 120), word: StaffWord = await staffWord(env, org, by);
  const no = mayNot(sql, resolve, id, word, org, "setCourse"); if (no) return J({ ok: false, error: no }, no === "not-found" ? 404 : no === "forbidden" ? 403 : 409); // nothing is awaited from here to the write
  const now = Date.now(), t = read(sql, id);
  if (b.op === "get" && b.from > 0 && b.to > b.from) { sql.exec(LOG); // for the club's report: what was done and when, without who
    return J({ ok: true, log: sql.exec("SELECT at, what FROM course_today_log WHERE cid = ? AND at >= ? AND at <= ? ORDER BY n", id, Math.max(Number(b.from), Number(b.to) - LOG_SPAN), Number(b.to)).toArray().map((r: any) => [Number(r.at), String(r.what)]) }); }
  if (b.op !== "get") {
    const r = change(t, b, by, now, () => holesOf(sql, id)); if ("no" in r) return J({ ok: false, error: r.no }, 400);
    const keep: Kept = { ...(todayNow(t, now) || { marks: [], cond: [] }), tasks: t.tasks.filter((x) => !x.done || now - x.done < DONE_KEEP) };
    sql.exec("INSERT INTO course_today (cid, body, at) VALUES (?,?,?) ON CONFLICT(cid) DO UPDATE SET body = excluded.body, at = excluded.at", id, JSON.stringify(keep), now);
    if (r.did) { sql.exec(LOG); sql.exec("INSERT INTO course_today_log (cid, at, by_txt, what) VALUES (?,?,?,?)", id, now, by, r.did.slice(0, 160)); sql.exec("DELETE FROM course_today_log WHERE cid = ? AND n <= (SELECT n FROM course_today_log WHERE cid = ? ORDER BY n DESC LIMIT 1 OFFSET ?)", id, id, LOG_KEEP); }
  }
  const k = read(sql, id), c = sql.exec("SELECT lat, lng FROM courses WHERE id = ?", id).toArray()[0] || {}, hs = holesOf(sql, id), nines = ninesOf(hs);
  // For the staff, a facility with more than two nines is shown a nine at a time; a mark says which.
  const shown = nines.length > 2 ? { ...(todayFor(sql, id, null, now) || { marks: [], cond: [] }), marks: nines.flatMap((z) => (todayFor(sql, id, "n:" + normNine(z), now)?.marks || []).map((m) => ({ ...m, nine: z }))) } : todayFor(sql, id, null, now) || { marks: [], cond: [] };
  return J({ ok: true, now, course: { at: c.lat != null && c.lng != null ? [Number(c.lat), Number(c.lng)] : null, holes: hs.length, nines }, today: shown, tasks: k.tasks.map((x) => { const y = { ...x }; delete y.by; delete y.doneBy; return y; }) });
}
