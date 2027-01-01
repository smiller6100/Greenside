// GAP STREAM 4 — account-side league list (b), account lifecycle requests (g), course claims (i), and the owner's
// review routes for both. Everything here is small glue: the account object keeps the golfer's side, the catalog's
// `platform_requests` table (worker/platformReq.ts) keeps what waits for the platform owner. NOTHING in this file
// deletes an account or grants a role.
import { deletionPreview } from "./platformReq";
import { SANDBOX_ORG_ID } from "./sandboxCourse";

type Acct = { id: string; secret: string; stub: { fetch(input: string, init?: any): Promise<Response> } };
export type Gap4Deps = {
  accountAuth: (request: Request) => Promise<Acct | null>;
  catalog: () => { fetch(input: string, init?: any): Promise<Response> };
  profile: (id: string) => { fetch(input: string, init?: any): Promise<Response> };
  limited: (buckets: { key: string; windowMs: number; max: number }[], required: boolean) => Promise<boolean>;
  ip: string;
  later: (p: Promise<any>) => void;
  listRefusal: (acct: string, code: unknown) => Promise<Response | null>; // P15-E
};
const NS = { "cache-control": "no-store" };
const J = (d: any, status = 200) => Response.json(d, { status, headers: NS });
const preq = async (d: Gap4Deps, body: any): Promise<{ s: number; d: any }> => { try { const r = await d.catalog().fetch("https://do/platformreq", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { s: r.status, d: await r.json().catch(() => null) }; } catch { return { s: 503, d: null }; } };
/** One line in the account's own event log (never blocks or fails the request it describes). */
export const acctLog = (d: Pick<Gap4Deps, "profile" | "later">, id: string, op: string, detail?: Record<string, unknown>) =>
  d.later(d.profile(id).fetch("https://do/acctlog", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, detail }) }).then(() => null, () => null));

/** Golfer-facing routes. Returns null when the path is not one of ours. */
export async function handleGap4(path: string, request: Request, d: Gap4Deps): Promise<Response | null> {
  const m = request.method;
  // ---- (b) the account's league list ----
  if (path === "/api/account/leagues" && m === "GET") {
    const a = await d.accountAuth(request); if (!a) return new Response("Unauthorized", { status: 401 });
    const r = await a.stub.fetch("https://do/leagues", { headers: { "x-secret": a.secret } });
    return new Response(r.body, { status: r.status, headers: { "content-type": "application/json", ...NS } });
  }
  if (path === "/api/account/league" && (m === "PUT" || m === "DELETE")) {
    const a = await d.accountAuth(request); if (!a) return new Response("Unauthorized", { status: 401 });
    const body = await request.text();
    if (m === "PUT") { let code: unknown = ""; try { code = JSON.parse(body)?.code; } catch { /* the list itself answers */ } const no = await d.listRefusal(a.id, code); if (no) return no; } // P15-E
    const r = await a.stub.fetch("https://do/league", { method: m, headers: { "x-secret": a.secret, "content-type": "application/json" }, body });
    return new Response(r.body, { status: r.status, headers: { "content-type": "application/json", ...NS } });
  }
  // ---- (g) deletion REQUEST: recorded for the platform owner. Nothing is removed. ----
  if (path === "/api/account/deletion-request") {
    const a = await d.accountAuth(request); if (!a) return new Response("Unauthorized", { status: 401 });
    if (m === "GET") {
      const r: any = await (await a.stub.fetch("https://do/delreq", { headers: { "x-secret": a.secret } })).json().catch(() => null);
      if (!r?.request) return J({ ok: true, request: null, executed: false });
      // the owner's recorded answer (acknowledged / declined), if any, is read from the review list
      const mine = await preq(d, { op: "mine", kind: "account-delete", by: a.id });
      const row = (mine.d?.requests || []).find((x: any) => x.id === r.request.id);
      return J({ ok: true, request: { ...r.request, status: row ? row.status : r.request.status }, executed: false });
    }
    // 10 changes an hour per account; closed if the limiter is down (this is not golf, and it writes to a global table)
    if (await d.limited([{ key: "delreq:acct:" + a.id, windowMs: 3600000, max: 10 }], true)) return J({ ok: false, error: "rate-limited" }, 429);
    if (m === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      if (b?.confirm !== true) return J({ ok: false, error: "confirm-required", message: "Confirm that you want to ask for this account to be deleted." }, 400);
      const made = await preq(d, { op: "create", kind: "account-delete", subject: "acct:" + a.id, by: a.id, body: { reason: String(b.reason || "").slice(0, 300) } });
      if (!made.d || !made.d.ok) return J({ ok: false, error: made.d?.error || "unavailable", message: made.d?.message }, made.s === 200 ? 503 : made.s);
      const rec: any = await (await a.stub.fetch("https://do/delreq", { method: "POST", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: JSON.stringify({ id: made.d.request.id, reason: b.reason }) })).json().catch(() => null);
      acctLog(d, a.id, "deletion-requested", { id: made.d.request.id });
      return J({ ok: true, request: rec?.request || null, executed: false, message: "Your request is recorded. Nothing has been deleted. GS2 will review it and contact you; you can withdraw it at any time." });
    }
    if (m === "DELETE") {
      const cur: any = await (await a.stub.fetch("https://do/delreq", { headers: { "x-secret": a.secret } })).json().catch(() => null);
      if (cur?.request?.id) await preq(d, { op: "withdraw", id: cur.request.id, by: a.id });
      await a.stub.fetch("https://do/delreq", { method: "DELETE", headers: { "x-secret": a.secret } });
      acctLog(d, a.id, "deletion-withdrawn", {});
      return J({ ok: true, request: null, executed: false });
    }
    return new Response("Method not allowed", { status: 405 });
  }
  // ---- (i) "Claim this course": a request with evidence, for the platform owner to review. Grants nothing. ----
  if (path === "/api/course-claims") {
    const a = await d.accountAuth(request); if (!a) return J({ ok: false, error: "account-required", message: "Sign in to your GS2 account to send a claim." }, 401);
    if (m === "GET") { const r = await preq(d, { op: "mine", kind: "course-claim", by: a.id }); return J({ ok: true, claims: (r.d?.requests || []).map((x: any) => ({ id: x.id, status: x.status, created: x.created, updated: x.updated, course: x.body?.courseName || "", decision: x.decision ? { decision: x.decision.decision, at: x.decision.at } : null })) }); }
    if (m !== "POST") return new Response("Method not allowed", { status: 405 });
    if (await d.limited([{ key: "claim-course:acct:" + a.id, windowMs: 86400000, max: 10 }, { key: "claim-course:ip:" + d.ip, windowMs: 86400000, max: 40 }], true)) return J({ ok: false, error: "rate-limited", message: "Too many claims today. Try again tomorrow." }, 429);
    const b = await request.json<any>().catch(() => ({}));
    let courseName = String(b.courseName || "").trim().slice(0, 100), where = String(b.where || "").trim().slice(0, 100), courseId: string | null = null; const role = String(b.role || "").trim().slice(0, 80), evidence = String(b.evidence || "").trim().slice(0, 2000), contact = String(b.contact || "").trim().slice(0, 160);
    if (typeof b.courseId === "string" && b.courseId) { // the record that was picked: its own name and place are what is claimed, whatever was sent beside it
      const c: any = await d.catalog().fetch("https://do/courseaccess", { method: "POST", body: JSON.stringify({ op: "record", id: b.courseId }) }).then((r) => r.json(), () => null);
      if (!c?.ok) return J({ ok: false, error: c ? "course-not-found" : "unavailable", message: c ? "That course is not in GS2. Choose it again." : undefined }, c ? 404 : 503);
      courseId = c.id; courseName = c.name; where = c.where;
    }
    const orgId = typeof b.orgId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(b.orgId) && b.orgId !== SANDBOX_ORG_ID ? b.orgId : null;
    if (courseName.length < 3) return J({ ok: false, error: "course-required", message: "Name the course." }, 400);
    if (!courseId && where.length < 2) return J({ ok: false, error: "place-required", message: "Enter the course's town." }, 400); // a name alone names no course
    if (role.length < 2) return J({ ok: false, error: "role-required", message: "Say what your role at the course is." }, 400);
    if (evidence.length < 20) return J({ ok: false, error: "evidence-required", message: "Describe how GS2 can confirm you represent this course (at least a sentence)." }, 400);
    if (contact.length < 5) return J({ ok: false, error: "contact-required", message: "Give a way to reach you at the course." }, 400);
    const made = await preq(d, { op: "create", kind: "course-claim", subject: courseId || ("name:" + (courseName + "|" + where).toLowerCase()), by: a.id, body: { courseId, courseName, where, role, evidence, contact, orgId } });
    if (!made.d || !made.d.ok) return J({ ok: false, error: made.d?.error || "unavailable", message: made.d?.message }, made.s === 200 ? 503 : made.s);
    acctLog(d, a.id, "course-claim-sent", { id: made.d.request.id });
    return J({ ok: true, id: made.d.request.id, status: made.d.request.status, existing: !!made.d.existing, granted: [], message: "Your claim is recorded for review. It does not change your access; GS2 will contact you." });
  }
  return null;
}

/** Owner-only review routes (the admin gate has already required a platform owner for these paths). */
export async function handleGap4Admin(path: string, request: Request, d: Gap4Deps, actor: string): Promise<Response | null> {
  const m = request.method;
  if (path === "/api/admin/security-log" && m === "GET") { const r = await preq(d, { op: "security-log" }); return J(r.d || { ok: false, error: "unavailable" }, r.d ? 200 : 503); }
  const kind = path === "/api/admin/account-deletions" ? "account-delete" : path === "/api/admin/course-claims" ? "course-claim" : "";
  if (!kind) return null;
  if (m === "GET") {
    const r = await preq(d, { op: "list", kind });
    if (!r.d || !r.d.ok) return J({ ok: false, error: "unavailable" }, 503);
    if (kind === "course-claim") return J({ ...r.d, note: "Approving or declining a claim is recorded and audited. It changes no access." });
    // each open deletion request carries the preview of what deletion WOULD do, read from the account itself right now
    const out = await Promise.all((r.d.requests as any[]).map(async (q) => {
      if (q.status !== "requested") return q;
      let inv: any = null; try { inv = await (await d.profile(q.by).fetch("https://do/lifecycle")).json(); } catch { inv = null; }
      return inv && inv.ok ? { ...q, account: { name: inv.name, username: inv.username }, preview: deletionPreview(inv) } : { ...q, preview: null, previewError: "The account could not be read just now." };
    }));
    return J({ ok: true, requests: out, audit: r.d.audit, executes: false, note: "Deletion is not carried out from here. A decision is recorded and audited; nothing is removed." });
  }
  if (m !== "POST") return new Response("Method not allowed", { status: 405 });
  const b = await request.json<any>().catch(() => ({}));
  const r = await preq(d, { op: "decide", id: b.id, decision: b.decision, reason: b.reason, by: actor });
  if (r.d && r.d.ok && kind === "account-delete") {
    // the golfer sees the owner's answer on their own request; the account itself is untouched
    acctLog(d, r.d.request.by, "deletion-" + r.d.request.status, {});
  }
  return J(r.d || { ok: false, error: "unavailable" }, r.d ? r.s : 503);
}
