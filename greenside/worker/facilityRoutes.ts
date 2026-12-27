/// <reference types="@cloudflare/workers-types" />
// COURSE-COMP — Worker routes for course-organized competitions (Course Management) and golfer-organized tournaments.
// Additive and self-contained: worker/index.ts calls handleFacilityCompApi() once, before the tournament routes.
//
// Course-organized (owner { kind: "facility", facilityId }) — created ONLY here, by live staff of that facility:
//   POST /api/org/:orgId/league                   create a club league   (manageEvents)  -> League DO, same engine
//   POST /api/org/:orgId/cup                      create a club Ryder Cup (manageEvents) -> CupEvent DO, same engine
//   POST /api/org/:orgId/(league|cup)/:code/console   open the organizer console: re-authorizes the account's live role,
//                                                 the event's facility owner marker, the club's event index and the
//                                                 environment, then returns the event's organizer credential
//   GET  /api/org/:orgId/competitions             the club's leagues + Ryder Cups with status lines (view)
// (Club tournaments keep their existing routes in worker/tournamentRoutes.ts; they were always facility-owned.)
//
// Golfer-organized (owner { kind: "golfer", accountId }) — private; no facility ever gains rights over them:
//   GET  /api/tournaments/private                 { enabled } (tournaments stay test-environment gated: only where the
//                                                 deployment has opened tournaments to the public, COURSE_MGMT="ga")
//   POST /api/tournaments/private                 create a private tournament (signed-in golfer)
//   POST /api/tournament/:code/organize           the private organizer's actions (same engine, same action set)
//
// Private Leagues and Ryder Cups keep their existing public create routes; the Worker forces their owner marker to
// golfer there (worker/index.ts), so a client can never declare a facility owner.
import { validLatLng } from "./geoValid"; // P10-F
import type { Env } from "./GolfRound";
import { clientAddr } from "./security";
import { can } from "./org.ts";
import { rateLimited } from "./ratelimit";
import { facilityOwner, facilityStaffDecision, golferOwner, golferOrganizer, organizerKey, ownerOf, normOwner, type CompOwner } from "./facilityAuth.ts";
import { goneRes, healIndex } from "./compDelete"; // P15-E
import { ADMIN_FIELDS, pickFields, syncTournamentHistory } from "./tournamentRoutes";
import { liveMember } from "./facsec8"; // FACSEC8

type Deps = {
  accountAuth: (env: Env, request: Request) => Promise<{ id: string; secret: string; stub: DurableObjectStub } | null>;
  createRound: (env: Env, ctx: ExecutionContext, cfg: any) => Promise<{ code: string; adminToken: string }>;
  courseGate?: (env: Env, cfg: any) => Promise<{ error: string; message: string; issues?: any[]; status?: number } | null>; // P11-4
};
const J = (d: any, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
const ip = (r: Request) => clientAddr(r); // /64 for IPv6: see security.ts rateAddr
const B32 = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function rnd(n: number): string { const b = crypto.getRandomValues(new Uint8Array(n)); return [...b].map((x) => B32[x % 32]).join(""); }

type OwnerRead = { ok: boolean; owner: CompOwner; env: string; name: string; code: string; secret: string; summary: any };
async function readOwner(env: Env, kind: "league" | "cup", code: string): Promise<(OwnerRead & { deleted?: undefined }) | { deleted: true } | null> {
  try {
    const ns: any = kind === "league" ? (env as any).LEAGUE : (env as any).CUP_EVENT;
    const r = await ns.get(ns.idFromName(code)).fetch("https://do/__owner", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    if (!r.ok) return ((await r.json().catch(() => null)) as any)?.error === "deleted" ? { deleted: true } : null; // P15-E
    const d: any = await r.json();
    if (!d || !d.ok) return null;
    return { ok: true, owner: normOwner(d.owner), env: d.env === "test" ? "test" : "prod", name: String(d.name || ""), code: String(d.code || code), secret: String((kind === "league" ? d.adminSecret : d.adminToken) || ""), summary: d.summary || null };
  } catch { return null; }
}

// FACSEC8 — Package 7's rotateFacilityKeys (best-effort rotation of a SHARED organizer credential on staff revoke/demote)
// is gone: staff never hold a shared credential. The console issues a per-staff grant that the event DO re-verifies
// against the Organization DO on every use, and losing management bumps the member's generation atomically with the
// membership change (worker/facsec8.ts, Organization.ts). Per-event clean-up is a durable, retried intent.
async function staffGrant(env: Env, kind: "league" | "cup", code: string, acct: string, role: string, gen: number, op: string, bind = false): Promise<{ token: string; audit: any[] } | null> {
  try {
    const ns: any = kind === "league" ? (env as any).LEAGUE : (env as any).CUP_EVENT;
    const r = await ns.get(ns.idFromName(code)).fetch("https://do/__staff-grant", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ acct, role, gen, op, ...(bind ? { bind: 1 } : {}) }) }); // CTX9 bind
    const d: any = await r.json().catch(() => null);
    return r.ok && d?.ok && d.token ? { token: String(d.token), audit: Array.isArray(d.audit) ? d.audit : [] } : null;
  } catch { return null; }
}

export async function handleFacilityCompApi(request: Request, env: Env, ctx: ExecutionContext, path: string, deps: Deps): Promise<Response | null> {
  const isOrgComp = /^\/api\/org\/[A-Za-z0-9_-]+\/(league|cup|competitions)(\/|$)/.test(path);
  const isPrivTour = path === "/api/tournaments/private" || /^\/api\/tournament\/[A-Za-z0-9]{3,12}\/organize$/.test(path);
  if (!isOrgComp && !isPrivTour) return null;
  const E: any = env;
  const cmEnabled = !!E.ORG && (E.COURSE_MGMT === "pilot" || E.COURSE_MGMT === "ga");
  const orgStub = (orgId: string) => E.ORG.get(E.ORG.idFromName(orgId));

  // ================= Course-organized leagues + Ryder Cups =================
  if (isOrgComp) {
    if (!cmEnabled) return J({ ok: false, error: "not-enabled" }, 503);
    const a = await deps.accountAuth(env, request); if (!a) return J({ ok: false, error: "sign-in-required" }, 401);
    const orgId = path.split("/")[3];

    // ---- list (any staff role that can view) ----
    if (/\/competitions$/.test(path) && request.method === "GET") {
      const v: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json().catch(() => ({}));
      if (!v.ok || !v.role) return J({ ok: false, error: "not-a-member" }, 403);
      const orgEnv = String(v.org?.env || "prod");
      const out: any[] = [];
      const evs = ((v.events || []) as any[]).filter((e) => e.type === "league" || e.type === "cup").sort((x, y) => Number(!!x.archivedAt) - Number(!!y.archivedAt)).slice(0, 60);
      await Promise.all(evs.map(async (e) => {
        const o = await readOwner(env, e.type, String(e.code).toUpperCase());
        // Listed only when the record itself says this club owns it, in this club's environment (defence in depth:
        // the index is written only by the create routes below).
        if (o?.deleted) { ctx.waitUntil(healIndex(env, orgId, e.type, String(e.code))); return; } // P15-E
        if (!o || o.owner.kind !== "facility" || o.owner.facilityId !== orgId || o.env !== orgEnv) return;
        out.push({ type: e.type, code: o.code, name: o.name || e.name, env: o.env, createdAt: e.createdAt, summary: o.summary, ...(e.archivedAt ? { archivedAt: e.archivedAt } : {}) });
      }));
      out.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
      return J({ ok: true, role: v.role, canManage: can(v.role, "manageEvents"), competitions: out });
    }

    // ---- create ----
    const mCreate = path.match(/^\/api\/org\/[A-Za-z0-9_-]+\/(league|cup)$/);
    if (mCreate && request.method === "POST") {
      const kind = mCreate[1] as "league" | "cup";
      if ((await rateLimited(env, [{ key: `fac-create:${orgId}`, windowMs: 3600000, max: 60 }])).limited) return J({ ok: false, error: "rate-limited" }, 429);
      const live = await liveMember(env, orgId, a.id); // FACSEC8: fail closed when the role can't be established
      if (!live.ok) return J({ ok: false, error: "auth-unavailable" }, 503);
      const meta = { role: live.role, env: live.env };
      if (!meta.role) return J({ ok: false, error: "not-a-member" }, 403);
      if (!can(meta.role, "manageEvents")) return J({ ok: false, error: "forbidden" }, 403);
      const b = await request.json<any>().catch(() => ({}));
      const owner = facilityOwner(orgId);
      let code = "", secret = "", name = "", made: Response;
      if (kind === "league") {
        code = rnd(5); secret = rnd(16); name = String(b.name || "League").trim().slice(0, 60) || "League";
        made = await E.LEAGUE.get(E.LEAGUE.idFromName(code)).fetch("https://do/create", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, code, adminSecret: secret, env: meta.env, tz: String(b.tz || "").slice(0, 64), owner }) });
      } else {
        code = rnd(6); secret = rnd(20);
        const cfg = b && typeof b.cfg === "object" ? b.cfg : {};
        name = String(cfg.name || "Ryder Cup").trim().slice(0, 60) || "Ryder Cup";
        // Same CupEvent engine and init as a private Cup; only the trusted fields differ (set LAST, never client-chosen).
        made = await E.CUP_EVENT.get(E.CUP_EVENT.idFromName(code)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...cfg, name, roster: [], code, adminToken: secret, owner, env: meta.env }) });
      }
      const mk: any = await made.json().catch(() => null);
      if (!mk?.ok || mk.taken) return J({ ok: false, error: "busy", message: "Couldn't create it. Try again in a moment." }, 503); // P15-E: a used or deleted code is never handed out again
      const ea: any = await (await orgStub(orgId).fetch("https://do/event-add", { method: "POST", headers: { "x-actor": a.id, "content-type": "application/json" }, body: JSON.stringify({ type: kind, code, name }) })).json().catch(() => ({}));
      if (!ea.ok) return J({ ok: false, error: ea.error || "index-failed" }, 409);
      // FACSEC8: the creator gets THEIR OWN staff grant (same field names, so a pre-FACSEC8 SPA keeps working); the
      // event's shared secret above is never disclosed.
      const g = await staffGrant(env, kind, code, a.id, String(meta.role), live.gen, "event.create", true); // P10-G: every grant is bound to its account (was CTX9-only)
      return J({ ok: true, code, name, env: meta.env, staff: true, ...(g ? (kind === "league" ? { adminSecret: g.token } : { adminToken: g.token }) : {}) });
    }

    // ---- organizer console (re-authorized on every call) ----
    const mCon = path.match(/^\/api\/org\/[A-Za-z0-9_-]+\/(league|cup)\/([A-Za-z0-9]{3,12})\/console$/);
    if (mCon && request.method === "POST") {
      const kind = mCon[1] as "league" | "cup", code = mCon[2].toUpperCase();
      if ((await rateLimited(env, [{ key: `fac-console:${a.id}`, windowMs: 600000, max: 300 }])).limited) return J({ ok: false, error: "rate-limited" }, 429);
      const o = await readOwner(env, kind, code);
      if (!o) return J({ ok: false, error: "not-found" }, 404);
      if (o.deleted) return goneRes(kind);
      if (o.owner.kind !== "facility") return J({ ok: false, error: "private-event" }, 403);
      const live = await liveMember(env, orgId, a.id); // FACSEC8: fail closed
      if (!live.ok) return J({ ok: false, error: "auth-unavailable" }, 503);
      const d = facilityStaffDecision(o.owner, orgId, o.env, { role: live.role, env: live.env }, "manageEvents");
      if (!d.ok) return J({ ok: false, error: d.error }, d.status);
      // The club's own index must list it (written only by the create route above).
      const v: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json().catch(() => ({}));
      if (!((v.events || []) as any[]).some((e) => e.type === kind && String(e.code).toUpperCase() === code)) return J({ ok: false, error: "not-in-index" }, 403);
      // FACSEC8: a per-staff, account-bound grant (re-verified on every use), never the event's shared credential.
      const g = await staffGrant(env, kind, code, a.id, String(live.role), live.gen, "console.open", true); // P10-G
      if (!g) return J({ ok: false, error: "unavailable" }, 503);
      return J({ ok: true, type: kind, code, name: o.name, env: o.env, staff: true, staffAudit: g.audit, ...(kind === "league" ? { adminSecret: g.token } : { adminToken: g.token }) });
    }
    return J({ ok: false, error: "bad-request" }, 400);
  }

  // ================= Golfer-organized (private) tournaments =================
  const tourEnabled = !!E.ORG && E.COURSE_MGMT === "ga"; // test-environment gated, exactly like public tournament access
  if (path === "/api/tournaments/private" && request.method === "GET") return J({ ok: true, enabled: tourEnabled });
  if (!tourEnabled) return J({ ok: false, error: "not-enabled" }, 503);
  const a = await deps.accountAuth(env, request); if (!a) return J({ ok: false, error: "sign-in-required" }, 401);
  const grStub = (code: string) => E.GOLF_ROUND.get(E.GOLF_ROUND.idFromName(code));
  const tour = (code: string, seg: string, body: any) => grStub(code).fetch("https://do/tour/" + seg, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  if (path === "/api/tournaments/private" && request.method === "POST") {
    if ((await rateLimited(env, [{ key: "ptour-create:" + a.id, windowMs: 3600000, max: 20 }, { key: "ptour-create:ip:" + ip(request), windowMs: 3600000, max: 40 }])).limited) return J({ ok: false, error: "rate-limited" }, 429);
    const b = await request.json<any>().catch(() => ({}));
    const cfg = b && typeof b.cfg === "object" ? b.cfg : {};
    const name = String(cfg.name || "Tournament").slice(0, 80);
    const c = cfg.course && Array.isArray(cfg.course.holeNums) ? cfg.course : null;
    // P11 — never invent card data: an unknown par / stroke index stays unknown (0) and is refused by the course gate.
    const course = c ? c.holeNums.map((num: number, i: number) => ({ num: Number(num), par: Number(c.pars?.[i]) || 0, si: Number(c.si?.[i]) || 0, yards: Number(c.yards?.[i]) || 0 })) : undefined;
    // The course is only WHERE it is played: no orgId, no facility marker — the course's staff gain nothing.
    if (course && deps.courseGate) { const g = await deps.courseGate(env, { outing: true, course, tees: c?.tees, teeName: c?.teeName, courseName: c?.name, courseWhere: c?.where, courseId: c?.id || null, customCard: c?.customCard || cfg?.customCard, ...(typeof c?.teeCategory === "string" && c.teeCategory ? { teeCategory: c.teeCategory, rating: c.rating ?? null, slope: c.slope ?? null } : {}), formats: { net: true, gross: true }, env: "prod" }); if (g) return J({ ok: false, ...g }, g.status || 422); } // P11-4
    const { code } = await deps.createRound(env, ctx, {
      name, outing: true, tournament: true, regManaged: true, teamMode: null, orgId: null, env: "prod", owner: golferOwner(await organizerKey(a.id)),
      courseName: c?.name, courseWhere: c?.where, teeName: c?.teeName, ...(typeof c?.teeCategory === "string" && c.teeCategory ? { teeCategory: c.teeCategory } : {}), course, lat: validLatLng(b.lat, b.lng)?.lat, lng: validLatLng(b.lat, b.lng)?.lng, // P10-F
      formats: { net: true, gross: true }, players: [],
    });
    const init: any = await (await tour(code, "create", { orgId: "", actorId: a.id, cfg })).json();
    if (!init.ok) return J({ ok: false, error: init.error || "init-failed" }, 500);
    return J({ ok: true, code, env: "prod", status: init.status, owner: { kind: "golfer" } });
  }

  const mOrg = path.match(/^\/api\/tournament\/([A-Za-z0-9]{3,12})\/organize$/);
  if (mOrg && request.method === "POST") {
    const code = mOrg[1].toUpperCase();
    const st: any = await (await grStub(code).fetch("https://do/")).json().catch(() => null);
    if (!st || !st.tournament || st.tourParent) return J({ ok: false, error: "not-found" }, 404);
    // Only a golfer-organized tournament is run from here, and only by its organizer. A club tournament is refused
    // (its staff use the club route, which re-checks their role) — so this route can never widen club access.
    const own = ownerOf("tournament", st);
    if (own.kind !== "golfer" || st.orgId) return J({ ok: false, error: "not-private" }, 403);
    if (!golferOrganizer(own, await organizerKey(a.id))) return J({ ok: false, error: "not-organizer" }, 403);
    const b = await request.json<any>().catch(() => ({}));
    const r = await tour(code, "admin", { ...pickFields(b, ADMIN_FIELDS), orgId: "", actorId: a.id });
    const out: any = await r.json();
    if (out.ok && (out.status === "finalized" || out.status === "corrected")) ctx.waitUntil(syncTournamentHistory(env, code).catch(() => 0));
    return J(out, r.status);
  }
  return J({ ok: false, error: "bad-request" }, 400);
}
