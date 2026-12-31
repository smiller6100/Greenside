/// <reference types="@cloudflare/workers-types" />
// Who may change a course's shared scorecard. Two kinds of people, both decided by the server on every request:
//   a GS2 administrator                 the /api/admin/* gate, unchanged
//   a verified representative           staff who may `editCourse` (owner, administrator) in a club that a GS2 administrator gave
//                                       access to THIS course, after approving that club's claim
// A golfer never does. The club's access is one row per course and club, kept in the catalog beside the course, and it is read again
// inside the write itself; the person's role is read from the club's own record each time. Ending either ends the access at once.
import { can } from "./org.ts";
import { facilityMember } from "./facilityAuth.ts";

const J = (d: any, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
const DDL = "CREATE TABLE IF NOT EXISTS course_access (cid TEXT NOT NULL, org TEXT NOT NULL, org_name TEXT, claim TEXT, at INTEGER, by_txt TEXT, ended INTEGER, ended_by TEXT, PRIMARY KEY (cid, org))";
const rows = (sql: any, q: string, ...a: any[]): any[] => { sql.exec(DDL); return sql.exec(q, ...a).toArray(); };

/** Is this club allowed to change this course now? A merged record leads to the one it was merged into. */
export const clubMayEdit = (sql: any, resolve: (id: string) => string, cid: string, org: string): boolean =>
  rows(sql, "SELECT cid FROM course_access WHERE org = ? AND ended IS NULL", org).some((r) => resolve(String(r.cid)) === resolve(cid));

/** Inside the catalog object. */
export function courseAccessDO(sql: any, resolve: (id: string) => string, b: any): Response {
  const op = String(b?.op || ""), id = resolve(String(b?.id || "")), by = String(b?.by || "").slice(0, 60), now = Date.now();
  const course = () => sql.exec("SELECT id, name, where_txt FROM courses WHERE id = ?", id).toArray()[0];
  const audit = (o: string, org: string, name: string) => { for (const key of [`cid:${id}`, `org:${org}`]) sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", now, o, key, "admin", by, JSON.stringify({ course: id, club: org, name })); };
  if (op === "mine") {
    const seen = new Set<string>(), out: any[] = [];
    for (const r of rows(sql, "SELECT cid FROM course_access WHERE org = ? AND ended IS NULL ORDER BY at", String(b.org || ""))) {
      const c = resolve(String(r.cid)); if (seen.has(c)) continue; seen.add(c);
      const x = sql.exec("SELECT id, name, where_txt, verified FROM courses WHERE id = ?", c).toArray()[0]; if (x) out.push({ id: x.id, name: x.name, where: x.where_txt || "", verified: !!Number(x.verified) });
    }
    return J({ ok: true, courses: out });
  }
  if (!course()) return J({ ok: false, error: "not-found" }, 404);
  if (op === "of") {
    const clubs = rows(sql, "SELECT * FROM course_access WHERE ended IS NULL ORDER BY at").filter((r) => resolve(String(r.cid)) === id).map((r) => ({ org: r.org, name: r.org_name || "Club", at: Number(r.at) || 0 }));
    let claims: any[] = [];
    try { claims = sql.exec("SELECT id, body FROM platform_requests WHERE kind = 'course-claim' AND status = 'approved' ORDER BY updated DESC LIMIT 100").toArray().map((r: any) => { const x = JSON.parse(r.body || "{}"); return { id: r.id, course: x.courseName || "", where: x.where || "", role: x.role || "", org: x.orgId || null }; }); } catch { /* no claim yet */ }
    return J({ ok: true, clubs, claims: claims.filter((c) => c.org && !clubs.some((k) => k.org === c.org)) });
  }
  if (op === "claim") { // the approved claim a grant rests on
    let r: any = null; try { r = sql.exec("SELECT by_acct, body FROM platform_requests WHERE id = ? AND kind = 'course-claim' AND status = 'approved'", String(b.claim || "")).toArray()[0]; } catch { /* none */ }
    const org = r ? JSON.parse(r.body || "{}").orgId : null; return org ? J({ ok: true, org, by: r.by_acct }) : J({ ok: false, error: "no-approved-claim" }, 409);
  }
  const org = String(b.org || ""); if (!/^[A-Za-z0-9_-]{1,64}$/.test(org) || !by) return J({ ok: false, error: "bad-request" }, 400);
  if (op === "grant") {
    if (clubMayEdit(sql, resolve, id, org)) return J({ ok: true, already: true });
    const name = String(b.name || "Club").slice(0, 80);
    sql.exec("INSERT INTO course_access (cid,org,org_name,claim,at,by_txt,ended,ended_by) VALUES (?,?,?,?,?,?,NULL,NULL) ON CONFLICT(cid,org) DO UPDATE SET org_name = excluded.org_name, claim = excluded.claim, at = excluded.at, by_txt = excluded.by_txt, ended = NULL, ended_by = NULL", id, org, name, String(b.claim || "").slice(0, 40), now, by);
    audit("club-access-given", org, name); return J({ ok: true });
  }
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
};

/** /api/org/<club>/course-data…  the club's own course, for its owner and administrators. */
export async function handleCourseData(path: string, request: Request, env: any, d: AccessDeps): Promise<Response | null> {
  const m = path.match(/^\/api\/org\/([A-Za-z0-9_-]{1,64})\/course-data(?:\/([A-Za-z0-9_-]{1,64}))?(?:\/(correct|carddraft|scan))?$/); if (!m) return null;
  const [, org, id, what] = m, a = await d.accountAuth(request); if (!a) return J({ ok: false, error: "unauthorized" }, 401);
  const who = await facilityMember(env, org, a.id); if (!who || !can(who.role, "editCourse")) return J({ ok: false, error: "forbidden" }, 403);
  const mine: any = await (await d.catalog("courseaccess", { op: "mine", org })).json().catch(() => null); if (!mine?.ok) return J({ ok: false, error: "unavailable" }, 503);
  if (!id) return request.method === "GET" ? J({ ok: true, courses: mine.courses }) : J({ ok: false }, 405);
  const course = mine.courses.find((c: any) => c.id === id); if (!course) return J({ ok: false, error: "forbidden" }, 403);
  const by = `club:${org}:${a.id}`;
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
export async function handleCourseAccessAdmin(request: Request, env: any, d: Pick<AccessDeps, "catalog">, actor: string): Promise<Response> {
  if (request.method === "GET") return d.catalog("courseaccess", { op: "of", id: new URL(request.url).searchParams.get("id") || "" });
  if (request.method !== "POST") return J({ ok: false }, 405);
  const b: any = await request.json().catch(() => ({}));
  if (b.op === "end") return d.catalog("courseaccess", { op: "end", id: b.id, org: b.org, by: actor });
  if (b.op !== "grant") return J({ ok: false, error: "bad-op" }, 400);
  const c: any = await (await d.catalog("courseaccess", { op: "claim", id: b.id, claim: b.claim })).json().catch(() => null); if (!c?.ok) return J({ ok: false, error: c?.error || "unavailable" }, 409);
  const who = await facilityMember(env, c.org, c.by);
  if (!who || who.env === "test" || !can(who.role, "editCourse")) return J({ ok: false, error: "not-in-club", message: "The person who made this claim no longer runs that club." }, 409);
  return d.catalog("courseaccess", { op: "grant", id: b.id, org: c.org, name: who.name, claim: b.claim, by: actor });
}
