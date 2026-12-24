/// <reference types="@cloudflare/workers-types" />
// WS-T5 (T5) — Worker routes for the shared tournament surfaces (see worker/tourShare.ts for the model).
//
//   POST /api/org/:orgId/tournament/:code/share   organizer (manageEvents): {action: create|rotate|revoke|settings}
//   GET  /api/tournament/watch/:orgId              spectator (x-watch-key header; the key is in the URL fragment)
//   GET  /api/org/:orgId/tv-tour                   clubhouse display (the club's x-tv-key) or signed-in staff
//   POST /api/tournament/:code/x/consent           golfer: show my name on public boards (on/off)
//   POST /api/tournament/:code/x/series-link       guest golfer: prove the device series pass for this entry
//
// Keys are minted here and returned ONCE; only SHA-256 hashes are stored (tournament record + club pointer). Keys
// travel in headers, never query strings; wrong keys are rate limited per IP. Env-gating matches the event page.
import type { Env } from "./GolfRound";
import { clientAddr } from "./security";
import { can } from "./org";
import { rateLimited, rateOver } from "./ratelimit";
import { sha256Hex } from "./registration";
import { spectatorSeries } from "./tourT6Routes"; // T6
import { publicWatch, publicTvTour } from "./publicSchemas.ts"; // PRIV8
import { SANDBOX_ORG_ID } from "./sandboxCourse"; // the test club (its own display key reads its tester-only tournaments)

const H = { "cache-control": "no-store" } as const;
const J = (d: any, status = 200) => Response.json(d, { status, headers: H });
const ip = (r: Request) => clientAddr(r); // /64 for IPv6: see security.ts rateAddr
const ALNUM = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
function mintKey(n = 24): string { const b = new Uint8Array(n); crypto.getRandomValues(b); let s = ""; for (const x of b) s += ALNUM[x % ALNUM.length]; return s; }
type Auth = (env: Env, request: Request) => Promise<{ id: string } | null>;

// CUP9 — the club's displayed tournament boards (at most 4), each with `sid`: an opaque per-club id of the event for the
// display's live socket (/api/org/:org/tv-live). Not the event code (the display never receives codes); one-way.
export const tvSid = async (orgId: string, code: string) => (await sha256Hex(`tvsid:${orgId}:${String(code).toUpperCase()}`)).slice(0, 20);
export function tvCodes(info: { env: string; events: any[] }): string[] {
  return (info.events || []).filter((e: any) => e.type === "tournament" && String(e.env || info.env) === info.env).map((e: any) => String(e.code).toUpperCase()).slice(0, 12);
}
/** The test club's OWN display key, verified by the caller (tv-key-check answered ok for the test club in the test
 *  environment): as on /tv, /display, /course-map and /tv-brand, that key may read the test club's tester-only events. */
export const sbxDisplayKey = (orgId: string, d: any): boolean => orgId === SANDBOX_ORG_ID && !!d && d.ok === true && d.env === "test";
export async function tvTourBoards(env: Env, orgId: string, info: { env: string; events: any[] }, opts?: { sbxKey?: boolean }): Promise<any[]> {
  const boards: any[] = [];
  // A test-club tournament's round refuses internal reads (403 sandbox-auth). With a signed-in tester the Worker's scoped
  // namespace retries for them; with the test club's own verified display key this call site says so itself.
  const sbx = opts?.sbxKey === true && orgId === SANDBOX_ORG_ID && info.env === "test";
  for (const c of tvCodes(info)) {
    if (boards.length >= 4) break;
    const r = await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(c)).fetch("https://do/tour/x/display", { method: "POST", headers: { "content-type": "application/json", ...(sbx ? { "x-sbx-internal": "1" } : {}) }, body: JSON.stringify({ orgId }) }).catch(() => null);
    if (r && r.ok) { const d: any = await r.json().catch(() => null); if (d?.ok) boards.push({ ...d, sid: await tvSid(orgId, c) }); }
  }
  return boards;
}

export async function handleTourShareApi(request: Request, env: Env, path: string, accountAuth: Auth): Promise<Response | null> {
  const mShare = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/tournament\/([A-Za-z0-9]{3,12})\/share$/);
  const mWatch = path.match(/^\/api\/tournament\/watch\/([A-Za-z0-9_-]+)$/);
  const mTv = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/tv-tour$/);
  const mX = path.match(/^\/api\/tournament\/([A-Za-z0-9]{3,12})\/x\/(consent|series-link|concede)$/); // T6: concede
  if (!mShare && !mWatch && !mTv && !mX) return null;
  if (!env.ORG || !(env.COURSE_MGMT === "pilot" || env.COURSE_MGMT === "ga")) return J({ ok: false, error: "not-enabled" }, 503);
  const publicEnvAllowed = (e: string) => e === "test" || env.COURSE_MGMT === "ga";
  const orgStub = (orgId: string) => env.ORG!.get(env.ORG!.idFromName(orgId));
  const gr = (code: string) => env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));
  const tour = (code: string, seg: string, body: any) => gr(code).fetch("https://do/tour/" + seg, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const orgPost = (orgId: string, seg: string, body: any) => orgStub(orgId).fetch("https://do/" + seg, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  // ---- organizer: create / rotate / revoke the spectator link, privacy + display settings
  if (mShare && request.method === "POST") {
    const a = await accountAuth(env, request); if (!a) return J({ ok: false, error: "sign-in-required" }, 401);
    const orgId = mShare[1], code = mShare[2].toUpperCase();
    const meta: any = await (await orgStub(orgId).fetch(`https://do/meta?accountId=${encodeURIComponent(a.id)}`)).json();
    if (!meta.ok || !meta.role) return J({ ok: false, error: "not-a-member" }, 403);
    if (!can(meta.role, "manageEvents")) return J({ ok: false, error: "forbidden" }, 403);
    const st: any = await (await gr(code).fetch("https://do/")).json().catch(() => null);
    if (!st || !st.tournament || st.tourParent || String(st.orgId || "") !== orgId || String(st.env || "prod") !== meta.env) return J({ ok: false, error: "forbidden" }, 403);
    const b = await request.json<any>().catch(() => ({}));
    const act = String(b.action || "");
    const ctx = { orgId, actorId: a.id };
    if (act === "settings") { const r = await tour(code, "admin", { action: "shareSettings", names: b.names, display: b.display, ...ctx }); return J(await r.json(), r.status); }
    if (act === "revoke") {
      const r = await tour(code, "admin", { action: "spectateRevoke", ...ctx }); const d: any = await r.json();
      await orgPost(orgId, "tour-spec-set", { code, hash: null }).catch(() => null); // pointer gone too (the record already refuses)
      return J(d, r.status);
    }
    if (act === "create" || act === "rotate") {
      const key = mintKey(24); const hash = await sha256Hex("tspec:" + key);
      const r = await tour(code, "admin", { action: "spectateKey", specHash: hash, ...ctx }); const d: any = await r.json();
      if (!d.ok) return J(d, r.status);
      const p = await orgPost(orgId, "tour-spec-set", { code, hash }).catch(() => null);
      if (!p || !p.ok) return J({ ok: false, error: "org-unreachable" }, 503);
      return J({ ok: true, key, path: `#/watch/${orgId}/${key}` });
    }
    return J({ ok: false, error: "bad-action" }, 400);
  }

  // ---- spectator: the read-only public board behind a revocable key
  if (mWatch && request.method === "GET") {
    const orgId = mWatch[1];
    const ipk = ip(request);
    if ((await rateLimited(env, [{ key: "twatch:ip:" + ipk, windowMs: 60000, max: 30 }])).limited) return J({ ok: false, error: "rate_limited" }, 429);
    const key = request.headers.get("x-watch-key") || "";
    const badB = { key: "twatchbad:ip:" + ipk, windowMs: 600000, max: 10 };
    if (await rateOver(env, badB)) return J({ ok: false, error: "rate_limited" }, 429);
    const deny = async () => { await rateLimited(env, [badB]).catch(() => null); return J({ ok: false, error: "forbidden" }, 403); };
    if (!key || key.length > 64 || !/^[A-Za-z0-9]+$/.test(key)) return deny();
    const hash = await sha256Hex("tspec:" + key);
    const p: any = await (await orgPost(orgId, "tour-spec-get", { hash })).json().catch(() => ({}));
    if (!p.ok || !p.code) return deny();
    const st: any = await (await gr(p.code).fetch("https://do/")).json().catch(() => null);
    if (!st || !st.tournament || st.retired || String(st.orgId || "") !== orgId || !publicEnvAllowed(String(st.env || "prod"))) return deny();
    const r = await tour(p.code, "x/spectate", { hash });
    if (!r.ok) return deny();
    const pay: any = await r.json();
    if (pay.series) pay.seriesBoard = await spectatorSeries(env, p.code, orgId, String(st.env || "prod")).catch(() => null); // T6
    return J(publicWatch(pay)); // PRIV8
  }

  // ---- clubhouse display: the club's live tournaments the organizer put on the display
  if (mTv && request.method === "GET") {
    const orgId = mTv[1];
    const ipk = ip(request);
    if ((await rateLimited(env, [{ key: "tvt:ip:" + ipk, windowMs: 60000, max: 30 }])).limited) return J({ ok: false, error: "rate_limited" }, 429);
    const key = request.headers.get("x-tv-key") || "";
    let info: { env: string; club: string; events: any[] } | null = null; let sbxKey = false;
    if (key) {
      const badB = { key: "tvbad:ip:" + ipk, windowMs: 600000, max: 10 };
      if (await rateOver(env, badB)) return J({ ok: false, error: "rate_limited" }, 429);
      const r = key.length > 100 || !/^[A-Za-z0-9]+$/.test(key) ? null : await orgPost(orgId, "tv-key-check", { hash: await sha256Hex("tv:" + key) });
      const d: any = r ? await r.json().catch(() => ({})) : {};
      if (!d.ok) { await rateLimited(env, [badB]).catch(() => null); return J({ ok: false, error: "forbidden" }, 403); }
      info = { env: String(d.env || "prod"), club: d.club || "", events: d.events || [] }; sbxKey = sbxDisplayKey(orgId, d);
    } else {
      const a = await accountAuth(env, request); if (!a) return J({ ok: false, error: "unauthorized" }, 401);
      const view: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json();
      if (!view.ok) return J({ ok: false, error: "forbidden" }, 403);
      info = { env: String(view.org?.env || "prod"), club: view.org?.branding?.displayName || view.org?.name || "", events: view.events || [] };
    }
    return J(publicTvTour({ ok: true, club: info.club, boards: await tvTourBoards(env, orgId, info, { sbxKey }) })); // PRIV8; CUP9 boards carry an opaque socket id
  }

  // ---- golfer: name consent, device series pass
  if (mX && request.method === "POST") {
    const code = mX[1].toUpperCase(), op = mX[2];
    if ((await rateLimited(env, [{ key: "tour:ip:" + ip(request), windowMs: 900000, max: 600 }], { required: true })).limited) return J({ ok: false, error: "rate-limited" }, 429);
    let st: any = await (await gr(code).fetch("https://do/")).json().catch(() => null);
    if (!st || !st.tournament || st.retired || st.tourParent) return J({ ok: false, error: "not-found" }, 404);
    const viewer = await accountAuth(env, request);
    if (!publicEnvAllowed(String(st.env || "prod")) && !viewer) return J({ ok: false, error: "not-found" }, 404);
    void st;
    const b = await request.json<any>().catch(() => ({}));
    const body: any = { accountId: viewer?.id || "", guestPid: String(request.headers.get("x-tour-guest-pid") || "").slice(0, 40), guestToken: String(request.headers.get("x-tour-guest") || "").slice(0, 128) };
    if (op === "consent") body.on = b.on === true;
    if (op === "concede") { body.matchId = String(b.matchId || "").slice(0, 8); body.undo = b.undo === true; body.confirm = b.confirm === true; } // T6
    if (op === "series-link") { const proof = String(b.proof || ""); if (!/^[0-9a-f]{64}$/.test(proof)) return J({ ok: false, error: "missing" }, 400); body.proofHash = await sha256Hex("series-pass:" + proof); }
    const r = await tour(code, "x/" + op, body);
    return J(await r.json(), r.status);
  }
  return J({ ok: false, error: "bad-request" }, 400);
}
