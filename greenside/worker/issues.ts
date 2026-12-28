// Package 16 — issue reports and repeated application errors, for Platform Administration.
//
// Kept in the global CourseCatalog object, in its own tables (CREATE TABLE IF NOT EXISTS: no new object class, no migration).
//   - One row per ISSUE (issue_group), however many people report it; what each wrote is under it (issue_item).
//   - A map or scorecard problem at a course the catalog knows is NOT a second queue: it becomes a Mapping Center task
//     (`report-map` / `report-card`), and that task's state is this issue's state.
//   - Nobody is named. A reporter is a one-way key, used to count people and to drop the same report sent twice.
//   - A picture is optional, re-encoded by the phone, stripped of its hidden data here, and kept for the shortest time.
//   - Everything is bounded and expires (LIMIT). Nothing here runs on a timer or polls: old rows go when a report is
//     filed or the list is opened.
import { catLabel, cleanDiag, cleanText, faultOf, type IssueDiag } from "../src/lib/issueShape";
import { mcDirect, mcInit, type McHost } from "./mapCenter";

const DAY = 86400000;
export const LIMIT = { itemDays: 180, closedDays: 180, faultDays: 60, shotDays: 45, shots: 120, perGroup: 30, groups: 800, faults: 200, perDay: 400, shotBytes: 450_000 };
const J = (d: any, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
const one = (sql: any, q: string, ...a: any[]): any => sql.exec(q, ...a).toArray()[0] || null, n = (sql: any, q: string, ...a: any[]) => Number(one(sql, q, ...a)?.c) || 0;
const print = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 48);

export function issuesInit(sql: any) {
  sql.exec("CREATE TABLE IF NOT EXISTS issue_group (id INTEGER PRIMARY KEY AUTOINCREMENT, k TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, cat TEXT, cid TEXT, course TEXT, hole INTEGER DEFAULT 0, screen TEXT, title TEXT, status TEXT NOT NULL DEFAULT 'open', n INTEGER DEFAULT 0, people INTEGER DEFAULT 0, days INTEGER DEFAULT 0, last_day TEXT, first_at INTEGER, last_at INTEGER, reopened INTEGER DEFAULT 0, closed_at INTEGER, builds TEXT, sync TEXT)");
  sql.exec("CREATE TABLE IF NOT EXISTS issue_item (ref TEXT PRIMARY KEY, grp INTEGER NOT NULL, at INTEGER, who TEXT, body TEXT, diag TEXT, shot INTEGER DEFAULT 0)");
  sql.exec("CREATE INDEX IF NOT EXISTS issue_item_grp ON issue_item (grp, at)");
  sql.exec("CREATE TABLE IF NOT EXISTS issue_shot (ref TEXT PRIMARY KEY, at INTEGER, data BLOB)");
  sql.exec("CREATE TABLE IF NOT EXISTS issue_log (id INTEGER PRIMARY KEY AUTOINCREMENT, grp INTEGER NOT NULL, at INTEGER, by_txt TEXT, op TEXT, note TEXT)");
}
function sweep(sql: any, now: number) {
  const drop = (where: string, ...a: any[]) => { for (const g of sql.exec(`SELECT id FROM issue_group WHERE ${where}`, ...a).toArray()) { sql.exec("DELETE FROM issue_shot WHERE ref IN (SELECT ref FROM issue_item WHERE grp = ?)", g.id); sql.exec("DELETE FROM issue_item WHERE grp = ?", g.id); sql.exec("DELETE FROM issue_log WHERE grp = ?", g.id); sql.exec("DELETE FROM issue_group WHERE id = ?", g.id); } };
  drop("kind = 'fault' AND last_at < ?", now - LIMIT.faultDays * DAY);
  drop("status = 'resolved' AND last_at < ? AND COALESCE(closed_at, 0) < ?", now - LIMIT.closedDays * DAY, now - LIMIT.closedDays * DAY);
  // A finished Mapping Center task finishes its issue here too, so the answer stays when that task's record expires.
  sql.exec("UPDATE issue_group SET status = 'resolved', closed_at = ? WHERE status != 'resolved' AND cid IS NOT NULL AND EXISTS (SELECT 1 FROM mc_task t WHERE t.cid = issue_group.cid AND t.hole = issue_group.hole AND t.layout = '' AND t.code = CASE issue_group.cat WHEN 'map' THEN 'report-map' ELSE 'report-card' END AND t.status IN ('resolved','dismissed'))", now);
  sql.exec("DELETE FROM issue_item WHERE at < ?", now - LIMIT.itemDays * DAY);
  sql.exec("DELETE FROM issue_shot WHERE at < ? OR ref NOT IN (SELECT ref FROM issue_item) OR ref NOT IN (SELECT ref FROM issue_shot ORDER BY at DESC LIMIT ?)", now - LIMIT.shotDays * DAY, LIMIT.shots);
  sql.exec("UPDATE issue_item SET shot = 0 WHERE shot = 1 AND ref NOT IN (SELECT ref FROM issue_shot)");
  for (const [kind, max] of [["report", LIMIT.groups], ["fault", LIMIT.faults]] as const) { const over = n(sql, "SELECT COUNT(*) AS c FROM issue_group WHERE kind = ?", kind) - max; if (over > 0) drop("id IN (SELECT id FROM issue_group WHERE kind = ? ORDER BY (status = 'resolved') DESC, last_at ASC LIMIT ?)", kind, over); }
}
const log = (sql: any, grp: number, at: number, by: string, op: string, note = "") => sql.exec("INSERT INTO issue_log (grp, at, by_txt, op, note) VALUES (?,?,?,?,?)", grp, at, by.slice(0, 60), op, note.slice(0, 300));

/** A picture as the phone re-encoded it: a real JPEG, without any hidden block (location, camera, dates). null = refuse it. */
export function plainJpeg(b: Uint8Array): Uint8Array | null {
  if (b.length < 200 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const parts: Uint8Array[] = [b.subarray(0, 2)]; let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null; const m = b[i + 1]; if (m === 0xff) { i++; continue; }
    if (m === 0xda) { parts.push(b.subarray(i)); const out = new Uint8Array(parts.reduce((t, p) => t + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; }
    const len = (b[i + 2] << 8) | b[i + 3]; if (len < 2 || i + 2 + len > b.length) return null;
    if (!((m >= 0xe1 && m <= 0xef) || m === 0xfe)) parts.push(b.subarray(i, i + 2 + len)); // every APP block but the plain JFIF one, and comments
    i += 2 + len;
  }
  return null;
}

/** File one report or count one fault. `b.who` is already a one-way key; the Worker has checked the rate limits. */
function file(sql: any, host: McHost, b: any, now: number): Response {
  const diag: IssueDiag = cleanDiag(b.diag), fault = b.kind === "fault", day = new Date(now).toISOString().slice(0, 10), who = String(b.who || "").slice(0, 40);
  const text = fault ? "" : cleanText(b.text), cat = fault ? "app" : catLabel(b.cat) && ["map", "card", "scoring", "account", "event"].includes(b.cat) ? String(b.cat) : "other", sig = fault ? faultOf({ name: "", message: String(b.sig || "").replace(/^\w*Error: /, "") }) && cleanText(b.sig, 160) : "";
  if (fault ? !sig : text.length < 3) return J({ ok: false, error: "text-required", message: "Say what happened." }, 400);
  sweep(sql, now);
  if (!fault && n(sql, "SELECT COUNT(*) AS c FROM issue_item WHERE at > ?", now - DAY) >= LIMIT.perDay) return J({ ok: false, error: "busy", message: "Too many reports right now. Try again tomorrow." }, 429);
  const at0 = diag.courseId ? host.course(diag.courseId) : null, known = at0 && !at0.ok && at0.id !== diag.courseId ? host.course(at0.id) : at0, course = known && (cat === "map" || cat === "card") ? known : null, atCourse = cat === "map" || cat === "card", hole = atCourse ? diag.hole || 0 : 0;
  // The same issue: the same kind of problem at the same course and hole; the same fault; or the same screen and words.
  const k = fault ? `fault|${sig}` : atCourse && (course || diag.course) ? `${cat}|${course ? course.id : print(diag.course || "")}|${hole}` : `${cat}|${diag.screen || ""}|${print(text)}`;
  let g = one(sql, "SELECT * FROM issue_group WHERE k = ?", k);
  if (!g) { sql.exec("INSERT INTO issue_group (k, kind, cat, cid, course, hole, screen, title, status, first_at, last_at) VALUES (?,?,?,?,?,?,?,?,'open',?,?)", k, fault ? "fault" : "report", cat, course ? course.id : null, atCourse ? course?.name || diag.course || null : null, hole, diag.screen || "", fault ? sig : text.split("\n")[0].slice(0, 120), now, now); g = one(sql, "SELECT * FROM issue_group WHERE k = ?", k); log(sql, g.id, now, "system", "opened"); }
  const twin = !fault && who ? one(sql, "SELECT ref FROM issue_item WHERE grp = ? AND who = ? AND body = ? AND at > ?", g.id, who, text, now - DAY) : null; if (twin) return J({ ok: true, ref: twin.ref, existing: true });
  const builds = [...new Set([diag.version && diag.build ? `${diag.version} ${diag.build}` : diag.version || "", ...String(g.builds || "").split("\n")].filter(Boolean))].slice(0, 5).join("\n");
  const mapping = !!course?.ok; let back = false;
  if (g.status === "resolved" && !mapping) { back = true; sql.exec("UPDATE issue_group SET status = 'open', closed_at = NULL, reopened = reopened + 1 WHERE id = ?", g.id); log(sql, g.id, now, "system", "returned"); }
  if (g.status === "resolved" && mapping) sql.exec("UPDATE issue_group SET status = 'open', closed_at = NULL WHERE id = ?", g.id); // its task reopens below, unless a person dismissed it
  let ref = "";
  if (!fault) {
    const a = new Uint8Array(6); crypto.getRandomValues(a); ref = [...a].map((x) => "23456789ABCDEFGHJKMNPQRSTUVWXYZ"[x % 31]).join("");
    const shot = b.shot instanceof Uint8Array ? b.shot : null; if (shot) sql.exec("INSERT INTO issue_shot (ref, at, data) VALUES (?,?,?)", ref, now, shot);
    sql.exec("INSERT INTO issue_item (ref, grp, at, who, body, diag, shot) VALUES (?,?,?,?,?,?,?)", ref, g.id, now, who, text, JSON.stringify(diag), shot ? 1 : 0);
    sql.exec("DELETE FROM issue_item WHERE grp = ? AND ref NOT IN (SELECT ref FROM issue_item WHERE grp = ? ORDER BY at DESC LIMIT ?)", g.id, g.id, LIMIT.perGroup);
  }
  sql.exec("UPDATE issue_group SET n = n + 1, last_at = ?, days = days + ?, last_day = ?, builds = ?, sync = COALESCE(NULLIF(?, ''), sync), people = ? WHERE id = ?", now, g.last_day === day ? 0 : 1, day, builds, /not sent|need|offline/i.test(diag.sync || "") ? diag.sync! : "", fault ? 0 : n(sql, "SELECT COUNT(DISTINCT who) AS c FROM issue_item WHERE grp = ? AND who != ''", g.id), g.id);
  if (mapping) { // the Mapping Center holds the task; every other report-task of this course that is still open stays as it is
    const code = cat === "map" ? "report-map" : "report-card", open = sql.exec("SELECT layout, hole, detail, severity FROM mc_task WHERE cid = ? AND code = ? AND status IN ('open','in-progress') AND hole != ?", course!.id, code, hole).toArray() as any[];
    const people = Math.max(1, Number(one(sql, "SELECT people FROM issue_group WHERE id = ?", g.id)?.people) || 1);
    mcDirect(sql, host, course!.id, code, [...open.map((t) => ({ layout: t.layout || null, hole: Number(t.hole), severity: t.severity, detail: t.detail })), { layout: null, hole, severity: "review" as const, detail: `${people} golfer${people === 1 ? "" : "s"}: ${text.replace(/\s+/g, " ").slice(0, 190)}` }], "no longer reported", now);
  }
  return J({ ok: true, ...(ref ? { ref } : {}), group: g.id, returned: back });
}

export function issuesDO(sql: any, host: McHost, b: any): Response {
  issuesInit(sql); mcInit(sql); const now = Date.now(), op = String(b?.op || "");
  if (op === "file") return file(sql, host, b, now);
  // A course issue is in the state of its Mapping Center task: the newest one of its kind on that hole.
  const code = "CASE g.cat WHEN 'map' THEN 'report-map' WHEN 'card' THEN 'report-card' ELSE '' END", T = `LEFT JOIN mc_task t ON t.cid = g.cid AND t.code = ${code} AND t.hole = g.hole AND t.layout = ''`;
  const ST = "CASE WHEN t.id IS NULL THEN g.status WHEN t.status = 'in-progress' THEN 'investigating' WHEN t.status = 'open' THEN 'open' ELSE 'resolved' END";
  const out = (g: any) => ({ id: Number(g.id), kind: g.kind, cat: g.cat, title: g.title, course: g.course || null, cid: g.cid || null, hole: Number(g.hole) || null, screen: g.screen || "", status: g.st, n: Number(g.n), people: Number(g.people), days: Number(g.days), firstAt: Number(g.first_at), lastAt: Number(g.last_at), reopened: (Number(g.reopened) || 0) + (Number(g.t_re) || 0), builds: String(g.builds || "").split("\n").filter(Boolean), sync: g.sync || null, task: g.tid ? Number(g.tid) : null });
  const pick = `SELECT g.*, t.id AS tid, t.reopened AS t_re, ${ST} AS st FROM issue_group g ${T}`;
  if (op === "list") {
    sweep(sql, now); const view = ["open", "resolved", "faults", "sync"].includes(b.view) ? b.view : "open", count = (w: string) => n(sql, `SELECT COUNT(*) AS c FROM (${pick}) WHERE ${w}`);
    const SYNC = "st != 'resolved' AND (cat = 'scoring' OR sync IS NOT NULL)", where = view === "sync" ? SYNC : view === "faults" ? "kind = 'fault' AND st != 'resolved'" : view === "resolved" ? "st = 'resolved'" : "kind = 'report' AND st != 'resolved'";
    const rows = sql.exec(`SELECT * FROM (${pick}) WHERE ${where} ORDER BY ${view === "resolved" ? "" : "(people > 1 OR days > 1) DESC, "}last_at DESC LIMIT 100`).toArray().map(out);
    const task = (codes: string) => n(sql, `SELECT COUNT(*) AS c FROM mc_task WHERE status IN ('open','in-progress') AND code IN (${codes})`);
    return J({ ok: true, view, issues: rows, total: count(where), keep: LIMIT, counts: { open: count("kind = 'report' AND st != 'resolved'"), faults: count("kind = 'fault' AND st != 'resolved'"), sync: count(SYNC), mapping: n(sql, "SELECT COUNT(*) AS c FROM mc_task WHERE status IN ('open','in-progress') AND code NOT IN ('provider-outage','provider-failing')"), provider: task("'provider-outage','provider-failing'") } });
  }
  const g = one(sql, `SELECT * FROM (${pick}) WHERE id = ?`, Number(b.id) || 0); if (op !== "shot" && !g) return J({ ok: false, error: "not-found" }, 404);
  if (op === "get") return J({ ok: true, issue: out(g), reports: sql.exec("SELECT ref, at, body, diag, shot FROM issue_item WHERE grp = ? ORDER BY at DESC LIMIT ?", g.id, LIMIT.perGroup).toArray().map((r: any) => ({ ref: r.ref, at: Number(r.at), text: r.body, diag: JSON.parse(r.diag || "{}"), shot: !!Number(r.shot) })),
    log: sql.exec("SELECT at, by_txt, op, note FROM issue_log WHERE grp = ? ORDER BY id DESC LIMIT 40", g.id).toArray().map((r: any) => ({ at: Number(r.at), by: r.by_txt, op: r.op, note: r.note || "" })) });
  if (op === "shot") { const r = one(sql, "SELECT data FROM issue_shot WHERE ref = ?", String(b.ref || "")); return r ? new Response(r.data, { headers: { "content-type": "image/jpeg", "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" } }) : J({ ok: false, error: "not-found" }, 404); }
  if (op === "set") {
    const to = String(b.status || ""), note = cleanText(b.note, 300), by = String(b.by || ""); if (!["open", "investigating", "resolved"].includes(to) || !by) return J({ ok: false, error: "bad-status" }, 400);
    if (g.tid) return J({ ok: false, error: "in-mapping-center", task: Number(g.tid), message: "This one is worked on in the Mapping Center." }, 409);
    if (g.status !== to || note) { sql.exec("UPDATE issue_group SET status = ?, closed_at = ? WHERE id = ?", to, to === "resolved" ? now : null, g.id); log(sql, g.id, now, by, g.status !== to ? to : "note", note); }
    return J({ ok: true, issue: out(one(sql, `SELECT * FROM (${pick}) WHERE id = ?`, g.id)) });
  }
  return J({ ok: false, error: "bad-op" }, 400);
}

/** How many reported issues are open, for the dashboard (each in its Mapping Center task's state where it has one). */
export function openIssues(sql: any): number { issuesInit(sql); mcInit(sql); sweep(sql, Date.now()); return n(sql, "SELECT COUNT(*) AS c FROM issue_group WHERE kind = 'report' AND status != 'resolved'"); }

// ---- the Worker's side ----------------------------------------------------------------------------------------------
type Deps = { catalog: () => { fetch(i: string, init?: any): Promise<Response> }; account: (r: Request) => Promise<{ id: string } | null>; limited: (b: { key: string; windowMs: number; max: number }[], required: boolean) => Promise<boolean>; ip: string; salt: string };
const doCall = (d: Deps, body: any) => d.catalog().fetch("https://do/issues", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const slow = () => J({ ok: false, error: "rate-limited", message: "You have sent several reports. Try again later." }, 429);
export async function handleIssues(path: string, request: Request, d: Deps): Promise<Response | null> {
  if (path !== "/api/issues" && path !== "/api/issues/fault") return null;
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const fault = path.endsWith("/fault"), max = fault ? 4_000 : 720_000;
  if (Number(request.headers.get("content-length") || 0) > max) return J({ ok: false, error: "too-large", message: "That picture is too large." }, 413);
  if (await d.limited([{ key: `issue${fault ? "f" : ""}:ip:${d.ip}`, windowMs: 3600_000, max: fault ? 20 : 30 }], false)) return slow();
  const raw = await request.text(); if (raw.length > max) return J({ ok: false, error: "too-large", message: "That picture is too large." }, 413);
  let b: any = null; try { b = JSON.parse(raw); } catch { /* */ } if (!b || typeof b !== "object") return J({ ok: false, error: "bad-request" }, 400);
  if (fault) { try { await doCall(d, { op: "file", kind: "fault", sig: String(b.sig || "").slice(0, 200), diag: { version: b.diag?.version, build: b.diag?.build, screen: b.diag?.screen, device: b.diag?.device, browser: b.diag?.browser } }); } catch { /* counting an error never causes one */ } return J({ ok: true }); }
  const acct = await d.account(request).catch(() => null), id = acct ? "acct:" + acct.id : "ip:" + d.ip;
  if (await d.limited([{ key: "issue:" + id, windowMs: 600_000, max: 6 }, { key: "issued:" + id, windowMs: 86400_000, max: 20 }], true)) return slow();
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`gs2-issue:${d.salt}:${id}`))), who = [...h].slice(0, 10).map((x) => x.toString(16).padStart(2, "0")).join("");
  let shot: string | null = null;
  if (typeof b.shot === "string" && b.shot) {
    let bin: Uint8Array | null = null; try { bin = Uint8Array.from(atob(b.shot.replace(/^data:image\/jpeg;base64,/, "")), (c) => c.charCodeAt(0)); } catch { /* */ }
    const ok = bin && bin.length <= LIMIT.shotBytes ? plainJpeg(bin) : null; if (!ok) return J({ ok: false, error: "bad-picture", message: "That picture could not be used. Send the report without it, or choose another." }, 400);
    let s = ""; for (let i = 0; i < ok.length; i += 8192) s += String.fromCharCode(...ok.subarray(i, i + 8192)); shot = btoa(s);
  }
  const r = await doCall(d, { op: "file", kind: "report", cat: b.cat, text: b.text, diag: b.diag, who, shot }); const out: any = await r.json().catch(() => null);
  return out ? J(out.ok ? { ok: true, ref: out.ref } : out, r.status) : J({ ok: false, error: "unavailable" }, 503);
}
/** Platform owners only (the admin gate has already required one for these paths). */
export async function handleIssuesAdmin(path: string, request: Request, d: Pick<Deps, "catalog">, actor: string): Promise<Response | null> {
  if (!path.startsWith("/api/admin/issues")) return null; const q = new URL(request.url).searchParams, dd = d as Deps;
  if (request.method === "GET" && path === "/api/admin/issues") return doCall(dd, { op: "list", view: q.get("view") });
  if (request.method === "GET" && path === "/api/admin/issues/one") return doCall(dd, { op: "get", id: q.get("id") });
  if (request.method === "GET" && path === "/api/admin/issues/picture") return doCall(dd, { op: "shot", ref: q.get("ref") });
  if (request.method === "POST" && path === "/api/admin/issues") { const b = await request.json<any>().catch(() => ({})); return doCall(dd, { op: "set", id: b.id, status: b.status, note: b.note, by: actor }); }
  return null;
}
