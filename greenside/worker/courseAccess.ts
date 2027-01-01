/// <reference types="@cloudflare/workers-types" />
// Who may change a course's shared scorecard. Two kinds of people, both decided by the server on every request:
//   a GS2 administrator                 the /api/admin/* gate, unchanged
//   a verified representative           staff who may `editCourse` (owner, administrator) in a club that a GS2 administrator gave
//                                       access to THIS course, after approving that club's claim
// A golfer never does. The club's access is one row per course and club, kept in the catalog beside the course. The person's role is in the
// club's own record. BOTH are asked again by the write itself (mayWrite): the club answers with the role and the number of its latest staff
// change, and between that answer and the write nothing else is awaited. A club that takes the right away tells the catalog its new number
// before it says "done", so a write still holding an older answer is refused: once a removal is confirmed, no write of that person follows it.
// If the catalog cannot be told, the answer's age settles it: an answer older than WORD_MS is worth nothing here, and the club waits that long
// before it says "done". So the promise holds without the notice too, and a lost notice is only told again later.
//
// A course is its record, never its name. Whoever claims a course picks it from GS2's own list, and the claim carries that record. A claim that
// only says a name and a place (a course GS2 does not have yet) is linked only after GS2 has looked at both and said which course is meant.
import { can } from "./org.ts";
import { facilityMember } from "./facilityAuth.ts";
import { MARK_MAX, holeRev, noPlace } from "../src/lib/courseToday";
import { normNine } from "../src/lib/playedLayout";

const J = (d: any, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
const DDL = "CREATE TABLE IF NOT EXISTS course_access (cid TEXT NOT NULL, org TEXT NOT NULL, org_name TEXT, claim TEXT, at INTEGER, by_txt TEXT, ended INTEGER, ended_by TEXT, PRIMARY KEY (cid, org))";
const rows = (sql: any, q: string, ...a: any[]): any[] => { sql.exec(DDL); return sql.exec(q, ...a).toArray(); };

/** Is this club allowed to change this course now? A merged record leads to the one it was merged into. */
export const clubMayEdit = (sql: any, resolve: (id: string) => string, cid: string, org: string): boolean =>
  rows(sql, "SELECT cid FROM course_access WHERE org = ? AND ended IS NULL", org).some((r) => resolve(String(r.cid)) === resolve(cid));

const STAFF_DDL = "CREATE TABLE IF NOT EXISTS course_staff (org TEXT PRIMARY KEY, rev INTEGER NOT NULL)";
/** The club's word on one person, as the write about to happen needs it. Fetch it, then ask `stands` in the same breath as the write. */
export type StaffWord = { org: string; acct: string; role: any; rev: number; env: string; /** when it was asked for, by the catalog's clock */ asked: number } | null;
/** How long a club's word about a person counts. */
export const WORD_MS = 8000;
export async function staffWord(env: any, org: string, by: string): Promise<StaffWord> {
  const acct = by.startsWith(`club:${org}:`) ? by.slice(`club:${org}:`.length) : ""; if (!acct) return null; // whose write is it? without a person there is none
  const asked = Date.now(), m = await facilityMember(env, org, acct); return m && m.role ? { org, acct, role: m.role, rev: Number(m.courseRev) || 0, env: m.env, asked } : null;
}
/** Why this person may not change this course in this moment (null = may). Reads only what is in the catalog: nothing can happen in between. */
export function mayNot(sql: any, resolve: (id: string) => string, cid: string, w: StaffWord, org: string, act: "editCourse" | "setCourse" = "editCourse"): string | null {
  if (!w || w.org !== org || w.env === "test" || !can(w.role, act)) return "forbidden";
  if (!(Date.now() - w.asked < WORD_MS)) return "staff-check-late"; // it may have changed since, and nobody could tell this object
  sql.exec(STAFF_DDL); if (Number(sql.exec("SELECT rev FROM course_staff WHERE org = ?", org).toArray()[0]?.rev || 0) > w.rev) return "forbidden"; // the staff changed after that answer
  const r = sql.exec("SELECT merged_into, archived FROM courses WHERE id = ?", cid).toArray()[0]; if (!r) return "not-found";
  if (!clubMayEdit(sql, resolve, cid, org)) return "forbidden";
  return r.merged_into || Number(r.archived) ? "course-closed" : null; // joined into another record, archived, or not published: the club has no course here to keep
}
const fault = { n: 0, mode: "" }; // TEST_MODE only
const plain = (s: any) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/\b(the|golf|course|club|country|links|gc|cc)\b/g, " ").replace(/\s+/g, " ").trim();
/** What a claim says about this course: "same" only when it carries this very record. A name is a hint for the person at GS2, never proof:
 *  two courses can have one name in two towns. */
const claimFor = (sql: any, resolve: (id: string) => string, id: string, claim: any): "same" | "name" | "other" => {
  if (claim.courseId) return resolve(String(claim.courseId)) === id ? "same" : "other";
  const n = plain(claim.courseName), c = sql.exec("SELECT name FROM courses WHERE id = ?", id).toArray()[0]; return !!n && !!c && plain(c.name) === n ? "name" : "other";
};

/** Inside the catalog object. */
export async function courseAccessDO(sql: any, resolve: (id: string) => string, b: any, env?: any): Promise<Response> {
  const op = String(b?.op || ""), id = resolve(String(b?.id || "")), by = String(b?.by || "").slice(0, 60), now = Date.now();
  const course = () => sql.exec("SELECT id, name, where_txt FROM courses WHERE id = ?", id).toArray()[0];
  const audit = (o: string, org: string, name: string, more?: any) => { for (const key of [`cid:${id}`, `org:${org}`]) sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", now, o, key, "admin", by, JSON.stringify({ course: id, club: org, name, ...more })); };
  if (op === "staff") { // from a club's own record: somebody there may no longer edit. Numbers only go up.
    const org = String(b.org || ""), rev = Number(b.rev); if (!/^[A-Za-z0-9_-]{1,64}$/.test(org) || !Number.isInteger(rev) || rev < 1) return J({ ok: false, error: "bad-request" }, 400);
    if (env?.TEST_MODE === "1" && fault.n > 0) { fault.n--; if (fault.mode === "hang") await new Promise((r) => setTimeout(r, 30000)); return J({ ok: false, error: "test-fault" }, 500); }
    sql.exec(STAFF_DDL); sql.exec("INSERT INTO course_staff (org, rev) VALUES (?,?) ON CONFLICT(org) DO UPDATE SET rev = MAX(rev, excluded.rev)", org, rev); return J({ ok: true, rev: Number(sql.exec("SELECT rev FROM course_staff WHERE org = ?", org).one().rev) });
  }
  if (op === "__test_fault" && env?.TEST_MODE === "1") { fault.n = Number(b.n) || 0; fault.mode = String(b.mode || ""); return J({ ok: true }); } // the catalog does not hear the club
  if (op === "__test_heard" && env?.TEST_MODE === "1") { sql.exec(STAFF_DDL); return J({ ok: true, rev: Number(sql.exec("SELECT rev FROM course_staff WHERE org = ?", String(b.org || "")).toArray()[0]?.rev || 0) }); }
  if (op === "mine") {
    const seen = new Set<string>(), out: any[] = [];
    for (const r of rows(sql, "SELECT cid FROM course_access WHERE org = ? AND ended IS NULL ORDER BY at", String(b.org || ""))) {
      const c = resolve(String(r.cid)); if (seen.has(c)) continue; seen.add(c);
      const x = sql.exec("SELECT id, name, where_txt, verified FROM courses WHERE id = ? AND merged_into IS NULL AND COALESCE(archived,0) = 0", c).toArray()[0]; if (x) out.push({ id: x.id, name: x.name, where: x.where_txt || "", verified: !!Number(x.verified) });
    }
    return J({ ok: true, courses: out });
  }
  if (!course()) return J({ ok: false, error: "not-found" }, 404);
  if (op === "record") { const x: any = sql.exec("SELECT id, name, where_txt FROM courses WHERE id = ? AND merged_into IS NULL AND COALESCE(archived,0) = 0", id).toArray()[0]; return x ? J({ ok: true, id: x.id, name: String(x.name).slice(0, 100), where: String(x.where_txt || "").slice(0, 100) }) : J({ ok: false, error: "not-found" }, 404); }
  if (op === "of") {
    const clubs = rows(sql, "SELECT * FROM course_access WHERE ended IS NULL ORDER BY at").filter((r) => resolve(String(r.cid)) === id).map((r) => ({ org: r.org, name: r.org_name || "Club", at: Number(r.at) || 0 }));
    let claims: any[] = [];
    try { claims = sql.exec("SELECT id, body FROM platform_requests WHERE kind = 'course-claim' AND status = 'approved' ORDER BY updated DESC LIMIT 100").toArray().map((r: any) => { const x = JSON.parse(r.body || "{}"); return { id: r.id, course: x.courseName || "", where: x.where || "", role: x.role || "", org: x.orgId || null, match: claimFor(sql, resolve, id, x), ...(claimFor(sql, resolve, id, x) === "other" ? { other: true } : {}) }; }); } catch { /* no claim yet */ }
    return J({ ok: true, clubs, claims: claims.filter((c) => c.org && !clubs.some((k) => k.org === c.org)) });
  }
  if (op === "grant") { // rests on an approved claim, for this course, by somebody who runs that club now; all of it read here, before the row is written
    if (!by) return J({ ok: false, error: "bad-request" }, 400);
    const claim = () => { let r: any = null; try { r = sql.exec("SELECT by_acct, body FROM platform_requests WHERE id = ? AND kind = 'course-claim' AND status = 'approved'", String(b.claim || "")).toArray()[0]; } catch { /* none */ } if (!r) return null; try { const x = JSON.parse(r.body || "{}"); return x.orgId ? { ...x, by: String(r.by_acct) } : null; } catch { return null; } };
    const first = claim(); if (!first) return J({ ok: false, error: "no-approved-claim" }, 409);
    const org = String(first.orgId), asked = Date.now(), who = await facilityMember(env, org, first.by);
    if (!who || who.env === "test" || !can(who.role, "editCourse")) return J({ ok: false, error: "not-in-club", message: "The person who made this claim no longer runs that club." }, 409);
    const c = claim(), at: any = sql.exec("SELECT name, where_txt, merged_into, archived FROM courses WHERE id = ?", id).toArray()[0]; if (!c || String(c.orgId) !== org) return J({ ok: false, error: "no-approved-claim" }, 409);
    sql.exec(STAFF_DDL); if (Number(sql.exec("SELECT rev FROM course_staff WHERE org = ?", org).toArray()[0]?.rev || 0) > (Number(who.courseRev) || 0) || !(Date.now() - asked < WORD_MS)) return J({ ok: false, error: "not-in-club", message: "That club's staff just changed. Try again." }, 409);
    if (!at || at.merged_into || Number(at.archived)) return J({ ok: false, error: "course-closed", message: "This course is not published." }, 409);
    if (clubMayEdit(sql, resolve, id, org)) return J({ ok: true, already: true });
    const said = `${c.courseName || ""}${c.where ? `, ${c.where}` : ""}`;
    const match = claimFor(sql, resolve, id, c), here = `${at.name}${at.where_txt ? `, ${at.where_txt}` : ""}`;
    if (match !== "same" && b.sure !== `other:${id}`) return J({ ok: false, error: match === "name" ? "claim-by-name" : "claim-names-another", sure: `other:${id}`, message: `The claim is for ${said}. This course is ${here}.${match === "name" ? " Is it the same course?" : ""}` }, 409);
    const others = rows(sql, "SELECT cid, org, org_name FROM course_access WHERE ended IS NULL").filter((r) => r.org !== org && resolve(String(r.cid)) === id);
    if (others.length && b.also !== true) return J({ ok: false, error: "other-club", message: `${others.map((r) => r.org_name || "Another club").join(" and ")} already keeps this course.` }, 409);
    const name = String(who.name || "Club").slice(0, 80);
    sql.exec("INSERT INTO course_access (cid,org,org_name,claim,at,by_txt,ended,ended_by) VALUES (?,?,?,?,?,?,NULL,NULL) ON CONFLICT(cid,org) DO UPDATE SET org_name = excluded.org_name, claim = excluded.claim, at = excluded.at, by_txt = excluded.by_txt, ended = NULL, ended_by = NULL", id, org, name, String(b.claim || "").slice(0, 40), now, by);
    audit("club-access-given", org, name, match === "same" ? undefined : { claimed: said, confirmed: "by GS2" }); return J({ ok: true });
  }
  const org = String(b.org || ""); if (!/^[A-Za-z0-9_-]{1,64}$/.test(org) || !by) return J({ ok: false, error: "bad-request" }, 400);
  if (op === "end") {
    const open = rows(sql, "SELECT cid, org_name FROM course_access WHERE org = ? AND ended IS NULL", org).filter((r) => resolve(String(r.cid)) === id); if (!open.length) return J({ ok: true, already: true });
    for (const r of open) sql.exec("UPDATE course_access SET ended = ?, ended_by = ? WHERE cid = ? AND org = ?", now, by, r.cid, org);
    audit("club-access-ended", org, String(open[0].org_name || "Club")); return J({ ok: true });
  }
  return J({ ok: false, error: "bad-op" }, 400);
}

export type AccessDeps = {
  accountAuth: (request: Request) => Promise<{ id: string } | null>;
  catalog: (path: string, body: any) => Promise<Response>;
  qa: (id: string) => Promise<Response>;
  scan: () => Promise<Response>;
  limited: (key: string, windowMs: number, max: number) => Promise<boolean>;
  /** the hole map golfers get for this course on these nines (held holes empty), or null */
  map: (id: string, layout: string | null) => Promise<any | null>;
};

/** /api/org/<club>/course-data…  the club's own course, for its owner and administrators. */
export async function handleCourseData(path: string, request: Request, env: any, d: AccessDeps): Promise<Response | null> {
  const m = path.match(/^\/api\/org\/([A-Za-z0-9_-]{1,64})\/course-data(?:\/([A-Za-z0-9_-]{1,64}))?(?:\/(correct|carddraft|scan|today))?$/); if (!m) return null;
  const [, org, id, what] = m, a = await d.accountAuth(request); if (!a) return J({ ok: false, error: "unauthorized" }, 401);
  const who = await facilityMember(env, org, a.id); if (!who || !can(who.role, !id || what === "today" ? "setCourse" : "editCourse")) return J({ ok: false, error: "forbidden" }, 403);
  const mine: any = await (await d.catalog("courseaccess", { op: "mine", org })).json().catch(() => null); if (!mine?.ok) return J({ ok: false, error: "unavailable" }, 503);
  if (!id) return request.method === "GET" ? J({ ok: true, courses: mine.courses }) : J({ ok: false }, 405);
  const course = mine.courses.find((c: any) => c.id === id); if (!course) return J({ ok: false, error: "forbidden" }, 403);
  const by = `club:${org}:${a.id}`;
  if (what === "today") { // the course as it is today (courseToday.ts)
    if (request.method === "GET") { const q = new URL(request.url).searchParams; return d.catalog("coursetoday", { op: "get", id, org, by, from: Number(q.get("from")) || 0, to: Number(q.get("to")) || 0 }); } if (request.method !== "POST") return J({ ok: false }, 405);
    if (await d.limited(`club-today:${org}`, 3600000, 1200)) return J({ ok: false, error: "rate-limited" }, 429);
    const t: any = await request.json().catch(() => ({})); let on: { g: any; rev: string } | null = null;
    if (t.op === "mark") { // the place is judged on the map golfers have, not on what the phone says the map is
      const z = typeof t.nine === "string" && normNine(t.nine) ? "n:" + normNine(t.nine) : null, hs: any[] = ((await d.map(id, z).catch(() => null))?.holes || []).filter((h: any) => Array.isArray(h?.greenC) && !h.held), l = hs.filter((h) => Number(h.ref) === Number(t.n));
      if (l.length !== 1) return J({ ok: false, error: l.length ? "ambiguous" : "no-map" }, 409); const rev = holeRev(l[0]); if (t.rev !== rev) return J({ ok: false, error: "map-changed" }, 409); // the phone was drawn before this map
      const p = Array.isArray(t.at) && t.at.length === 2 && t.at.every((x: any) => typeof x === "number" && Number.isFinite(x)) ? t.at : null, no = Object.hasOwn(MARK_MAX, String(t.k)) ? noPlace(t.k, p, l[0], hs) : null; if (no) return J({ ok: false, error: no }, 400);
      on = { g: l[0].greenC, rev };
    }
    return d.catalog("coursetoday", { op: t.op === "get" ? "" : t.op, k: t.k, n: t.n, nine: t.nine, g: on?.g, rev: on?.rev, at: t.at, till: t.till, what: t.what, v: t.v, on: t.on, text: t.text, id, org, by, ...(t.op === "done" || t.op === "drop" ? { taskId: t.id } : {}) }); }
  if (!what) { if (request.method !== "GET") return J({ ok: false }, 405);
    const q: any = await (await d.qa(id)).json().catch(() => null); if (!q?.ok) return J({ ok: false, error: "unavailable" }, 503);
    // the scorecard and its history; not who at GS2 worked on it, where else GS2 looked, or somebody else's unfinished draft
    const { ok, version, checked, name, where, unit, cardUnit, cardFull, trust, course: c, scanIssues, corrections, cardDraft } = q;
    return J({ ok, version, checked: checked ? { open: checked.open || [], at: checked.at } : null, name, where, unit, cardUnit, cardFull, scanIssues, trust: { ...trust, notes: [] }, cardDraft: String(cardDraft?.by || "").startsWith(`club:${org}:`) ? { ...cardDraft, by: undefined } : null,
      course: { id: c.id, name: c.name, where: c.where, verified: c.verified, version: c.version }, corrections: (corrections || []).map((e: any) => ({ at: e.at, changes: e.changes || [] })) }); }
  if (request.method !== "POST") return J({ ok: false }, 405);
  if (await d.limited(`club-card:${org}`, 3600000, 200)) return J({ ok: false, error: "rate-limited" }, 429);
  if (what === "scan") return d.scan();
  const b: any = await request.json().catch(() => ({}));
  const r = what === "carddraft" ? await d.catalog("carddraft", { id, org, by, op: b.op, card: b.card, baseVersion: b.baseVersion })
    // an earlier card is put back by GS2 only: a club corrects what is there
    : await d.catalog("correctcard", { id, org, by, baseVersion: b.baseVersion, verify: b.verify === true, checked: b.checked, opId: b.opId, evidence: b.evidence, holes: b.holes, ratings: b.ratings, unit: b.unit, replace: b.replace, source: "club" });
  const out: any = await r.json().catch(() => ({ ok: false })); if (out.entry) out.entry = { at: out.entry.at, changes: out.entry.changes };
  return J(out, r.status);
}

/** /api/admin/courses/access: which clubs may change a course. Given only on an approved claim, to the club of the person who made it. */
export async function handleCourseAccessAdmin(request: Request, d: Pick<AccessDeps, "catalog">, actor: string): Promise<Response> {
  if (request.method === "GET") return d.catalog("courseaccess", { op: "of", id: new URL(request.url).searchParams.get("id") || "" });
  if (request.method !== "POST") return J({ ok: false }, 405);
  const b: any = await request.json().catch(() => ({}));
  if (b.op === "end") return d.catalog("courseaccess", { op: "end", id: b.id, org: b.org, by: actor });
  if (b.op !== "grant") return J({ ok: false, error: "bad-op" }, 400);
  return d.catalog("courseaccess", { op: "grant", id: b.id, claim: b.claim, by: actor, sure: b.sure, also: b.also === true }); // (the catalog reads the claim, the club and the person itself)
}
