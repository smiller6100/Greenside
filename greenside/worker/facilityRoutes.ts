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
import type { Env } from "./GolfRound";
import { can } from "./org.ts";
import { rateLimited } from "./ratelimit";
import { facilityOwner, facilityMember, facilityStaffDecision, golferOwner, golferOrganizer, organizerKey, ownerOf, normOwner, type CompOwner } from "./facilityAuth.ts";
import { ADMIN_FIELDS, pickFields, syncTournamentHistory } from "./tournamentRoutes";

type Deps = {
  accountAuth: (env: Env, request: Request) => Promise<{ id: string; secret: string; stub: DurableObjectStub } | null>;
  createRound: (env: Env, ctx: ExecutionContext, cfg: any) => Promise<{ code: string; adminToken: string }>;
};
const J = (d: any, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
const ip = (r: Request) => r.headers.get("cf-connecting-ip") || "unknown";
const B32 = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function rnd(n: number): string { const b = crypto.getRandomValues(new Uint8Array(n)); return [...b].map((x) => B32[x % 32]).join(""); }

type OwnerRead = { ok: boolean; owner: CompOwner; env: string; name: string; code: string; secret: string; summary: any };
async function readOwner(env: Env, kind: "league" | "cup", code: string): Promise<OwnerRead | null> {
  try {
    const ns: any = kind === "league" ? (env as any).LEAGUE : (env as any).CUP_EVENT;
    const r = await ns.get(ns.idFromName(code)).fetch("https://do/__owner", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    if (!r.ok) return null;
    const d: any = await r.json();
    if (!d || !d.ok) return null;
    return { ok: true, owner: normOwner(d.owner), env: d.env === "test" ? "test" : "prod", name: String(d.name || ""), code: String(d.code || code), secret: String((kind === "league" ? d.adminSecret : d.adminToken) || ""), summary: d.summary || null };
  } catch { return null; }
}

// Rotate the organizer credential of every facility-owned League and Ryder Cup of a club. Called when a staff member
// is revoked or loses manageEvents, so a credential issued to them earlier stops working. Remaining staff re-open
// the console (which re-authorizes and returns the new credential). Private events are never touched.
export async function rotateFacilityKeys(env: Env, orgId: string, actorId: string): Promise<number> {
  if (!(env as any).ORG) return 0;
  let n = 0;
  try {
    const v: any = await (await (env as any).ORG.get((env as any).ORG.idFromName(orgId)).fetch("https://do/get", { headers: { "x-actor": actorId } })).json();
    for (const e of (v?.events || []) as any[]) {
      if (e.type !== "league" && e.type !== "cup") continue;
      const code = String(e.code || "").toUpperCase();
      const o = await readOwner(env, e.type, code);
      if (!o || o.owner.kind !== "facility" || o.owner.facilityId !== orgId) continue;
      const ns: any = e.type === "league" ? (env as any).LEAGUE : (env as any).CUP_EVENT;
      const body = e.type === "league" ? { adminSecret: rnd(16) } : { adminToken: rnd(20) };
      const r = await ns.get(ns.idFromName(code)).fetch("https://do/__owner-rotate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (r.ok) n++;
    }
  } catch { /* best effort; the next revoke/role change retries */ }
  return n;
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
      const evs = ((v.events || []) as any[]).filter((e) => e.type === "league" || e.type === "cup").slice(0, 60);
      await Promise.all(evs.map(async (e) => {
        const o = await readOwner(env, e.type, String(e.code).toUpperCase());
        // Listed only when the record itself says this club owns it, in this club's environment (defence in depth:
        // the index is written only by the create routes below).
        if (!o || o.owner.kind !== "facility" || o.owner.facilityId !== orgId || o.env !== orgEnv) return;
        out.push({ type: e.type, code: o.code, name: o.name || e.name, env: o.env, createdAt: e.createdAt, summary: o.summary });
      }));
      out.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
      return J({ ok: true, role: v.role, canManage: can(v.role, "manageEvents"), competitions: out });
    }

    // ---- create ----
    const mCreate = path.match(/^\/api\/org\/[A-Za-z0-9_-]+\/(league|cup)$/);
    if (mCreate && request.method === "POST") {
      const kind = mCreate[1] as "league" | "cup";
      if ((await rateLimited(env, [{ key: `fac-create:${orgId}`, windowMs: 3600000, max: 60 }])).limited) return J({ ok: false, error: "rate-limited" }, 429);
      const meta = await facilityMember(env, orgId, a.id);
      if (!meta || !meta.role) return J({ ok: false, error: "not-a-member" }, 403);
      if (!can(meta.role, "manageEvents")) return J({ ok: false, error: "forbidden" }, 403);
      const b = await request.json<any>().catch(() => ({}));
      const owner = facilityOwner(orgId);
      let code = "", secret = "", name = "";
      if (kind === "league") {
        code = rnd(5); secret = rnd(16); name = String(b.name || "League").trim().slice(0, 60) || "League";
        await E.LEAGUE.get(E.LEAGUE.idFromName(code)).fetch("https://do/create", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, code, adminSecret: secret, env: meta.env, tz: String(b.tz || "").slice(0, 64), owner }) });
      } else {
        code = rnd(6); secret = rnd(20);
        const cfg = b && typeof b.cfg === "object" ? b.cfg : {};
        name = String(cfg.name || "Ryder Cup").trim().slice(0, 60) || "Ryder Cup";
        // Same CupEvent engine and init as a private Cup; only the trusted fields differ (set LAST, never client-chosen).
        await E.CUP_EVENT.get(E.CUP_EVENT.idFromName(code)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...cfg, name, roster: [], code, adminToken: secret, owner, env: meta.env }) });
      }
      const ea: any = await (await orgStub(orgId).fetch("https://do/event-add", { method: "POST", headers: { "x-actor": a.id, "content-type": "application/json" }, body: JSON.stringify({ type: kind, code, name }) })).json().catch(() => ({}));
      if (!ea.ok) return J({ ok: false, error: ea.error || "index-failed" }, 409);
      return J({ ok: true, code, name, env: meta.env, ...(kind === "league" ? { adminSecret: secret } : { adminToken: secret }) });
    }

    // ---- organizer console (re-authorized on every call) ----
    const mCon = path.match(/^\/api\/org\/[A-Za-z0-9_-]+\/(league|cup)\/([A-Za-z0-9]{3,12})\/console$/);
    if (mCon && request.method === "POST") {
      const kind = mCon[1] as "league" | "cup", code = mCon[2].toUpperCase();
      if ((await rateLimited(env, [{ key: `fac-console:${a.id}`, windowMs: 600000, max: 300 }])).limited) return J({ ok: false, error: "rate-limited" }, 429);
      const o = await readOwner(env, kind, code);
      if (!o) return J({ ok: false, error: "not-found" }, 404);
      const member = await facilityMember(env, orgId, a.id);
      const d = facilityStaffDecision(o.owner, orgId, o.env, member, "manageEvents");
      if (!d.ok) return J({ ok: false, error: d.error }, d.status);
      // The club's own index must list it (written only by the create route above).
      const v: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json().catch(() => ({}));
      if (!((v.events || []) as any[]).some((e) => e.type === kind && String(e.code).toUpperCase() === code)) return J({ ok: false, error: "not-in-index" }, 403);
      if (!o.secret) return J({ ok: false, error: "unavailable" }, 503);
      return J({ ok: true, type: kind, code, name: o.name, env: o.env, ...(kind === "league" ? { adminSecret: o.secret } : { adminToken: o.secret }) });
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
    const course = c ? c.holeNums.map((num: number, i: number) => ({ num: Number(num), par: Number(c.pars?.[i]) || 4, si: Number(c.si?.[i]) || 18, yards: Number(c.yards?.[i]) || 0 })) : undefined;
    // The course is only WHERE it is played: no orgId, no facility marker — the course's staff gain nothing.
    const { code } = await deps.createRound(env, ctx, {
      name, outing: true, tournament: true, regManaged: true, teamMode: null, orgId: null, env: "prod", owner: golferOwner(await organizerKey(a.id)),
      courseName: c?.name, courseWhere: c?.where, teeName: c?.teeName, course, lat: Number.isFinite(Number(b.lat)) ? Number(b.lat) : undefined, lng: Number.isFinite(Number(b.lng)) ? Number(b.lng) : undefined,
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
