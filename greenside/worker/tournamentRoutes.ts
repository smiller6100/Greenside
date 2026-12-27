/// <reference types="@cloudflare/workers-types" />
// Tournaments (T0/T1/T2) — Worker HTTP routes. Additive and self-contained: worker/index.ts calls
// handleTournamentApi() once; every route here authenticates, applies the same env-gating as outings (in the
// pilot only TEST-env events are publicly reachable; production opens at GA) and forwards to the tournament
// record inside the round's GolfRound object (worker/tournament.ts), which re-checks everything itself.
//
//   POST /api/org/:orgId/tournament                 create (manageEvents)
//   POST /api/org/:orgId/tournament/:code/admin     organizer action (manageEvents; check-in = runBoard)
//   GET  /api/tournament/:code                      event view (public, env-gated; + my entry; + staff view)
//   POST /api/tournament/:code/register             register (account, or guest with a device pass)
//   POST /api/tournament/:code/play                 one-tap start/resume: scoring credential for MY entry only
//   POST /api/tournament/:code/self                 self check-in / withdraw

import { validLatLng } from "./geoValid"; // P10-F
import type { Env } from "./GolfRound";
import { clientAddr } from "./security";
import { can } from "./org";
import { rateLimited } from "./ratelimit";
import { duplicateSource, seriesStandingsFor } from "./tourSeries";
import { handleTourShareApi } from "./tourShareRoutes"; // WS-T5 — spectator link, clubhouse display, consent
import { maskSeries, ownSeriesKey } from "./tourT6Routes"; // T6
import { spectFront, mintTicket } from "./spectRoutes"; // SPECT — spectator sockets, ETag/304, public caches
import { ownerOf, golferOrganizer, organizerKey, publicOwner } from "./facilityAuth.ts"; // COURSE-COMP
import { noteEvent } from "./golfFeed.ts"; // P14-C
import { publicEvent, publicSeries } from "./publicSchemas.ts"; // PRIV8 — explicit public allowlists

type Deps = {
  accountAuth: (env: Env, request: Request) => Promise<{ id: string; secret: string; stub: DurableObjectStub } | null>;
  createRound: (env: Env, ctx: ExecutionContext, cfg: any) => Promise<{ code: string; adminToken: string }>;
  courseGate?: (env: Env, cfg: any) => Promise<{ error: string; message: string; issues?: any[]; status?: number } | null>; // P11-4
};
const H = { "cache-control": "no-store" } as const;
const J = (d: any, status = 200) => Response.json(d, { status, headers: H });
export const ADMIN_FIELDS = ["action", "patch", "pid", "status", "reason", "strokes", "putts" /* WS-SV */, "hole", "penaltyId", "name", "hcpIndex", "on", "order", "group", "at", "opId", "ncIncomplete", "openRegistration", "round", "holes", "competition", "flight", "order", "method", "detail", "shorten", "n", "override", "seed", "pos", "mode", "gate", /* WS-T5 */ "with", "matchId", "winner", "how", "seeds", "names", "display", /* P0-TOUR */ "correctionId", /* WHS8 */ "side", "value"] as const; // mode/gate: TEST_MODE failure injection only
const pick = (src: any, allow: readonly string[]) => { const o: any = {}; if (src && typeof src === "object") for (const k of allow) if (k in src) o[k] = src[k]; return o; };
export const pickFields = pick; // COURSE-COMP — the private organizer route forwards the same whitelist
const ip = (r: Request) => clientAddr(r); // /64 for IPv6: see security.ts rateAddr

// Write each account-owned golfer's OFFICIAL record into their own personal history (one record per round —
// identity env:code:participant, so the provisional copy the Round screen saved is superseded, never duplicated).
// Worker-internal trust, the same basis the recovery flow uses to read the profile secret.
export async function syncTournamentHistory(env: Env, code: string, onlyAccount?: string): Promise<number> {
  const gr = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));
  const r: any = await (await gr.fetch("https://do/tour/history", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json().catch(() => ({}));
  let n = 0;
  for (const it of (r.records || []) as { accountId: string; record: any }[]) {
    if (onlyAccount && it.accountId !== onlyAccount) continue;
    try {
      const prof = env.USER_PROFILE.get(env.USER_PROFILE.idFromName(it.accountId));
      const cs: any = await (await prof.fetch("https://do/currentsecret")).json();
      if (!cs.secret) continue;
      const w = await prof.fetch("https://do/round", { method: "PUT", headers: { "x-secret": cs.secret, "content-type": "application/json" }, body: JSON.stringify(it.record) });
      if (w.ok) n++;
    } catch { /* best effort; the golfer's next visit re-syncs */ }
  }
  return n;
}

export async function handleTournamentApi(request: Request, env: Env, ctx: ExecutionContext, path: string, deps: Deps): Promise<Response | null> {
  if (!path.startsWith("/api/org/") && !path.startsWith("/api/tournament/")) return null;
  return spectFront(request, env, ctx, path, deps, () => tournamentApiCore(request, env, ctx, path, deps)); // SPECT
}
async function tournamentApiCore(request: Request, env: Env, ctx: ExecutionContext, path: string, deps: Deps): Promise<Response | null> {
  { const sr = await handleTourShareApi(request, env, path, deps.accountAuth); if (sr) return sr; } // WS-T5
  const enabled = () => !!env.ORG && (env.COURSE_MGMT === "pilot" || env.COURSE_MGMT === "ga");
  const publicEnvAllowed = (e: string) => e === "test" || env.COURSE_MGMT === "ga";
  const orgStub = (orgId: string) => env.ORG!.get(env.ORG!.idFromName(orgId));
  const grStub = (code: string) => env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));
  const tour = (code: string, seg: string, body: any) => grStub(code).fetch("https://do/tour/" + seg, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  // ---- create ----
  const mCreate = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/tournament$/);
  if (mCreate && request.method === "POST") {
    if (!enabled()) return J({ ok: false, error: "not-enabled" }, 503);
    const a = await deps.accountAuth(env, request); if (!a) return J({ ok: false, error: "sign-in-required" }, 401);
    const orgId = mCreate[1];
    const meta: any = await (await orgStub(orgId).fetch(`https://do/meta?accountId=${encodeURIComponent(a.id)}`)).json();
    if (!meta.ok || !meta.role) return J({ ok: false, error: "not-a-member" }, 403);
    if (!can(meta.role, "manageEvents")) return J({ ok: false, error: "forbidden" }, 403);
    const b = await request.json<any>().catch(() => ({}));
    let cfg = b && typeof b.cfg === "object" ? b.cfg : {};
    // WS-C T3 — duplicate an existing event of THIS club (same env): its rules, course and rounds, on a new date.
    const from = b && b.from ? String(b.from).toUpperCase().slice(0, 12) : "";
    if (from) { const d = await duplicateSource(env, from, orgId, meta.env, cfg); if (!d.ok) return J({ ok: false, error: d.error }, d.status); cfg = d.cfg; }
    const name = String(cfg.name || "Tournament").slice(0, 80);
    const c = cfg.course && Array.isArray(cfg.course.holeNums) ? cfg.course : null;
    // P11 — never invent card data: an unknown par / stroke index stays unknown (0) and is refused by the course gate.
    const course = c ? c.holeNums.map((num: number, i: number) => ({ num: Number(num), par: Number(c.pars?.[i]) || 0, si: Number(c.si?.[i]) || 0, yards: Number(c.yards?.[i]) || 0 })) : undefined;
    if (course && deps.courseGate) { const g = await deps.courseGate(env, { outing: true, course, tees: c?.tees, teeName: c?.teeName, courseName: c?.name, courseWhere: c?.where, courseId: c?.id || null, customCard: c?.customCard || cfg?.customCard, ...(typeof c?.teeCategory === "string" && c.teeCategory ? { teeCategory: c.teeCategory, rating: c.rating ?? null, slope: c.slope ?? null } : {}), formats: { net: true, gross: true }, env: meta.env }); if (g) return J({ ok: false, ...g }, g.status || 422); } // P11-4
    const { code } = await deps.createRound(env, ctx, {
      name, outing: true, tournament: true, regManaged: true, teamMode: null, orgId, env: meta.env,
      courseName: c?.name, courseWhere: c?.where, teeName: c?.teeName, ...(typeof c?.teeCategory === "string" && c.teeCategory ? { teeCategory: c.teeCategory } : {}), course, lat: validLatLng(b.lat, b.lng)?.lat, lng: validLatLng(b.lat, b.lng)?.lng, // P10-F
      formats: { net: true, gross: true }, players: [],
    });
    const ea: any = await (await orgStub(orgId).fetch("https://do/event-add", { method: "POST", headers: { "x-actor": a.id, "content-type": "application/json" }, body: JSON.stringify({ type: "tournament", code, name }) })).json().catch(() => ({}));
    if (!ea.ok) return J({ ok: false, error: ea.error || "index-failed" }, 409);
    if (cfg.startsAt) await orgStub(orgId).fetch("https://do/event-schedule", { method: "POST", headers: { "x-actor": a.id, "content-type": "application/json" }, body: JSON.stringify({ code, startsAt: cfg.startsAt, tz: cfg.tz || "" }) }).catch(() => {});
    const init: any = await (await tour(code, "create", { orgId, actorId: a.id, cfg, ...(from ? { from } : {}) })).json();
    if (!init.ok) return J({ ok: false, error: init.error || "init-failed" }, 500);
    return J({ ok: true, code, env: meta.env, status: init.status });
  }

  // ---- organizer action ----
  const mAdmin = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/tournament\/([A-Za-z0-9]{3,12})\/admin$/);
  if (mAdmin && request.method === "POST") {
    if (!enabled()) return J({ ok: false, error: "not-enabled" }, 503);
    const a = await deps.accountAuth(env, request); if (!a) return J({ ok: false, error: "sign-in-required" }, 401);
    const orgId = mAdmin[1], code = mAdmin[2].toUpperCase();
    const meta: any = await (await orgStub(orgId).fetch(`https://do/meta?accountId=${encodeURIComponent(a.id)}`)).json();
    if (!meta.ok || !meta.role) return J({ ok: false, error: "not-a-member" }, 403);
    const b = await request.json<any>().catch(() => ({}));
    const act = String(b.action || "");
    if (!can(meta.role, act === "checkin" ? "runBoard" : "manageEvents")) return J({ ok: false, error: "forbidden" }, 403);
    const st: any = await (await grStub(code).fetch("https://do/")).json().catch(() => null);
    if (!st || !st.tournament || String(st.orgId || "") !== orgId || String(st.env || "prod") !== meta.env) return J({ ok: false, error: "forbidden" }, 403);
    // Trusted context forced LAST — a client body can never override actorId/orgId.
    const r = await tour(code, "admin", { ...pick(b, ADMIN_FIELDS), orgId, actorId: a.id });
    const out: any = await r.json();
    if (out.ok && (out.status === "finalized" || out.status === "corrected")) ctx.waitUntil(syncTournamentHistory(env, code).catch(() => 0));
    if (out.ok && act === "config" && b.patch && "startsAt" in b.patch) ctx.waitUntil(orgStub(orgId).fetch("https://do/event-schedule", { method: "POST", headers: { "x-actor": a.id, "content-type": "application/json" }, body: JSON.stringify({ code, startsAt: b.patch.startsAt ?? null }) }).catch(() => {}) as any);
    return J(out, r.status);
  }

  // ---- golfer / public ----
  const mPub = path.match(/^\/api\/tournament\/([A-Za-z0-9]{3,12})(\/(register|play|self|series))?$/);
  if (!mPub) return null;
  if (!enabled()) return J({ ok: false, error: "not-enabled" }, 503);
  let code = mPub[1].toUpperCase(); const op = mPub[3] || "";
  if ((await rateLimited(env, [{ key: "tour:ip:" + ip(request), windowMs: 900000, max: 600 }], { required: true })).limited) return J({ ok: false, error: "rate-limited" }, 429);
  let st: any = await (await grStub(code).fetch("https://do/")).json().catch(() => null);
  // T2 — a LATER round's code (e.g. the Round screen's "Tournament leaderboard" link from round 2) resolves to
  // its parent tournament: one identity, one page.
  if (st && st.tourParent && /^[A-Z0-9]{3,12}$/.test(String(st.tourParent))) { code = String(st.tourParent); st = await (await grStub(code).fetch("https://do/")).json().catch(() => null); }
  if (st?.deleted) return J({ ok: false, error: "deleted", deleted: true, message: "This tournament was deleted." }, 410); // P15-E
  if (!st || !st.tournament || st.retired) return J({ ok: false, error: "not-found" }, 404);
  const viewer = await deps.accountAuth(env, request);
  // Staff of the owning org may see their own event in any env; everyone else only where public access is open.
  let role: string | null = null;
  if (viewer && st.orgId) { try { const m: any = await (await orgStub(String(st.orgId)).fetch(`https://do/meta?accountId=${encodeURIComponent(viewer.id)}`)).json(); if (m.ok && m.env === String(st.env || "prod")) role = m.role || null; } catch { role = null; } }
  let staff = !!role && can(role as any, "view");
  const tOwner = ownerOf("tournament", st), organizer = golferOrganizer(tOwner, await organizerKey(viewer?.id)); // COURSE-COMP — private organizer
  if (!publicEnvAllowed(String(st.env || "prod")) && !staff) return J({ ok: false, error: "not-found" }, 404); // COURSE-COMP: a private tournament follows the public gate exactly
  // P13-NAV — this app says when the event is opened from personal golf (outside Course Management): the club's own staff
  // then get exactly the golfer's view, and a live ticket without the staff flag. It only ever takes away; older builds
  // send nothing and are answered as before.
  const staffOf = staff && (!op || op === "series") && request.method === "GET" && request.headers.get("x-gs-ctx") === "golfer";
  if (staffOf) { staff = false; role = null; }
  const guest = { guestPid: String(request.headers.get("x-tour-guest-pid") || "").slice(0, 40), guestToken: String(request.headers.get("x-tour-guest") || "").slice(0, 128) };

  if (!op && request.method === "GET") {
    const r: any = await (await tour(code, "view", { accountId: viewer?.id || "", ...guest, staff: staff || organizer })).json();
    if (r.ok) {
      r.role = role; r.canManage = (!!role && can(role as any, "manageEvents")) || organizer; r.canBoard = (!!role && can(role as any, "runBoard")) || organizer; r.orgId = st.orgId || null;
      r.owner = publicOwner(tOwner); r.organizer = organizer; // COURSE-COMP
      { const lt = await mintTicket(env, { c: code, p: r.me?.pid || null, s: staff || organizer ? 1 : 0, r: role, o: organizer ? 1 : 0 }, Date.now(), (env as any).TEST_MODE === "1" ? Number(request.headers.get("x-test-ticket-ms")) || 0 : 0).catch(() => null); if (lt) r.live = lt; } // SPECT — ticket for the live board socket
      // An entrant who opens an official result re-syncs their own history record (covers a missed fan-out).
      if (viewer && r.me && (r.status === "finalized" || r.status === "corrected")) ctx.waitUntil(syncTournamentHistory(env, code, viewer.id).catch(() => 0));
    }
    return J(r.ok && !(staff || organizer) ? { ...publicEvent(r), ...(staffOf ? { staffOf: true } : {}) } : r, r.ok ? 200 : 400); // PRIV8 — allowlist incl. the route fields
  }
  if (op === "series" && request.method === "GET") { const sd = await seriesStandingsFor(env, code, String(st.orgId || ""), String(st.env || "prod")); return J(staff ? sd : publicSeries(maskSeries(sd, await ownSeriesKey(viewer?.id)))); } // PRIV8 — allowlist // T6 — names by each golfer's setting
  if (op && request.method === "POST") {
    if ((await rateLimited(env, [{ key: "tour:code:" + code, windowMs: 900000, max: 3000 }], { required: true })).limited) return J({ ok: false, error: "rate-limited" }, 429);
    const b = await request.json<any>().catch(() => ({}));
    const body: any = { accountId: viewer?.id || "", ...guest };
    if (op === "register") {
      // P15-E — running a club's tournament never enters whoever runs it: an entry is made from the golfer's own page.
      if (request.headers.get("x-gs-ctx") === "mgmt" && st.orgId) return J({ ok: false, error: "staff-context", message: "Course Management runs this tournament but doesn't play in it. Enter from your own Tournaments page." }, 403);
      if ((env as any).CONTAINMENT === "1") return J({ ok: false, error: "registration-contained" }, 503);
      Object.assign(body, { name: String(b.name || "").slice(0, 60), hcpIndex: b.hcpIndex ?? null, hcpSource: b.hcpSource === "gs2" ? "gs2" : "self", opId: String(b.opId || "").slice(0, 80) });
      if (!viewer) body.guestToken = String(b.guestToken || "").slice(0, 128);
    }
    if (op === "self") body.action = String(b.action || "");
    const r = await tour(code, op, body), rb: any = await r.json();
    if (op === "register" && rb?.ok && viewer) await noteEvent(viewer as any, { key: "t:" + code, kind: "tournament", code }); // P14-C
    return J(rb, r.status);
  }
  return J({ ok: false, error: "bad-request" }, 400);
}
