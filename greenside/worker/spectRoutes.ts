/// <reference types="@cloudflare/workers-types" />
// SPECT — Worker front for spectator traffic (see worker/spectHub.ts for the socket side).
//
//   GET /api/tournament/:code/live             WebSocket: the event page. Subprotocols "gs2-spect.1", "t.<ticket>".
//                                              The ticket comes with GET /api/tournament/:code (field `live`), signed
//                                              here (HMAC, key derived from ADMIN_KEY), bound to the code, the viewer's
//                                              entry, staff flag and role, and an expiry (staff 10 min, others 30).
//   GET /api/tournament/watch/:orgId/live      WebSocket: the spectator link. Subprotocols "gs2-spect.1", "k.<key>"
//                                              (the key never travels in a URL). Same checks as the HTTP route.
// Legacy HTTP readers (installed builds that still poll) keep working, made cheaper and never less safe:
//   - every board response carries an ETag; If-None-Match answers 304 with no body;
//   - the PUBLIC projections (spectator link by key hash, the anonymous event page, the clubhouse display by key hash)
//     are cached for a few seconds in this isolate and in the Cache API (where the deployment has one), and
//     concurrent misses for the same key are coalesced into one upstream call. A cache hit costs no Durable Object
//     request. Signed-in or guest viewers are never served from a cache (their view is personal).
//   - connects are rate limited per IP (an in-isolate bucket first, then the shared RateLimit object).
// Revocation: a socket is closed as soon as the organizer rotates or revokes the link (the object checks the key hash
// on every flush and on the share change itself). A legacy poller sees the change within the cache TTL (5 s).
import type { Env } from "./GolfRound";
import { clientAddr } from "./security";
import { rateLimited, rateOver } from "./ratelimit";
import { sha256Hex } from "./registration";
import { hash53 } from "../src/lib/spectDelta.ts";
import { SPECT_PROTO } from "./spectHub.ts";
import { tvTourBoards, tvCodes, tvSid, sbxDisplayKey } from "./tourShareRoutes.ts"; // CUP9 — clubhouse display boards + live sockets
import { publicTvTour } from "./publicSchemas.ts"; // CUP9

const H = { "cache-control": "no-store" } as const;
const J = (d: any, status = 200) => Response.json(d, { status, headers: H });
const ip = (r: Request) => clientAddr(r); // /64 for IPv6: see security.ts rateAddr
type Deps = { accountAuth: (env: Env, request: Request) => Promise<{ id: string } | null> };

// ---------------------------------------------------------------- tickets
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
let keyCache: { src: string; key: CryptoKey } | null = null;
async function hmacKey(env: Env): Promise<CryptoKey | null> {
  const src = String((env as any).ADMIN_KEY || ""); if (!src) return null;
  if (keyCache && keyCache.src === src) return keyCache.key;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("gs2-spect-ticket:" + src), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  keyCache = { src, key }; return key;
}
export type Ticket = { c: string; p: string | null; s: 0 | 1; r: string | null; x: number; o?: 0 | 1 };   // o: COURSE-COMP private organizer
export const TICKET_MS = { staff: 10 * 60000, other: 30 * 60000 };
export async function mintTicket(env: Env, t: Omit<Ticket, "x">, now = Date.now(), ttlMs?: number): Promise<{ t: string; exp: number } | null> {
  const key = await hmacKey(env); if (!key) return null;
  const x = now + (ttlMs && ttlMs > 0 ? ttlMs : t.s ? TICKET_MS.staff : TICKET_MS.other);
  const body = b64u(new TextEncoder().encode(JSON.stringify({ ...t, x })));
  const sig = b64u(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body))));
  return { t: body + "." + sig, exp: x };
}
export async function verifyTicket(env: Env, tok: string, now = Date.now()): Promise<Ticket | null> {
  const key = await hmacKey(env); if (!key) return null;
  const m = /^([A-Za-z0-9_-]{8,600})\.([A-Za-z0-9_-]{20,100})$/.exec(tok); if (!m) return null;
  try {
    if (!(await crypto.subtle.verify("HMAC", key, unb64u(m[2]), new TextEncoder().encode(m[1])))) return null;
    const t = JSON.parse(new TextDecoder().decode(unb64u(m[1])));
    if (!t || typeof t.c !== "string" || !(Number(t.x) > now)) return null;
    return { c: t.c, p: t.p || null, s: t.s ? 1 : 0, r: t.r || null, x: Number(t.x), o: t.o ? 1 : 0 };
  } catch { return null; }
}

// ---------------------------------------------------------------- per-isolate limiter + micro-cache + coalescing
const buckets = new Map<string, { n: number; w: number }>();
export function localLimited(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  let b = buckets.get(key);
  if (!b || now - b.w >= windowMs) { b = { n: 0, w: now }; buckets.set(key, b); if (buckets.size > 5000) { for (const k of buckets.keys()) { buckets.delete(k); if (buckets.size <= 4000) break; } } }
  b.n++; return b.n > max;
}
type Entry = { exp: number; body: string; etag: string; status: number };
const mem = new Map<string, Entry>();
const inflight = new Map<string, Promise<Entry | null>>();
export const spectCacheStats = { memHits: 0, edgeHits: 0, misses: 0, coalesced: 0, notModified: 0 };
// Build-time stamps (`updated` on the public boards) are outside the tag, so an unchanged board answers 304.
const etagOf = (body: string) => `W/"${hash53(body.replace(/"updated":\d+,?/g, ""))}"`;
function respond(e: Entry, request: Request, extra?: (body: string) => string): Response {
  const inm = request.headers.get("if-none-match");
  if (inm && inm === e.etag) { spectCacheStats.notModified++; return new Response(null, { status: 304, headers: { ...H, etag: e.etag } }); }
  return new Response(extra ? extra(e.body) : e.body, { status: e.status, headers: { ...H, "content-type": "application/json", etag: e.etag } });
}
async function edgeCache(): Promise<Cache | null> { try { return (globalThis as any).caches?.default || null; } catch { return null; } }

// Serve a PUBLIC projection through the caches. `produce` runs the original route; only a 200 is cached.
async function cachedPublic(request: Request, ctx: ExecutionContext, cacheKey: string, ttlMs: number, produce: () => Promise<Response | null>): Promise<Response | null> {
  const now = Date.now();
  const hit = ttlMs > 0 ? mem.get(cacheKey) : undefined;
  if (hit && hit.exp > now) { spectCacheStats.memHits++; return respond(hit, request); }
  const cacheReq = new Request("https://spect.cache/" + cacheKey);
  const ec = await edgeCache();
  if (ec && ttlMs > 0) {
    const r = await ec.match(cacheReq).catch(() => undefined);
    if (r) { const body = await r.text(); const e: Entry = { exp: now + ttlMs, body, etag: r.headers.get("etag") || etagOf(body), status: 200 }; mem.set(cacheKey, e); spectCacheStats.edgeHits++; return respond(e, request); }
  }
  // ttlMs 0 = coalesce only: concurrent identical reads share one build, nothing is kept afterwards.
  let p = inflight.get(cacheKey);
  const follower = !!p;
  if (p) spectCacheStats.coalesced++;
  else {
    spectCacheStats.misses++;
    p = (async () => {
      const res = await produce(); if (!res) return null;
      const body = await res.text();
      const e: Entry = { exp: Date.now() + ttlMs, body, etag: etagOf(body), status: res.status };
      if (res.status === 200 && ttlMs > 0) {
        mem.set(cacheKey, e); if (mem.size > 2000) for (const k of mem.keys()) { mem.delete(k); if (mem.size <= 1500) break; }
        if (ec) ctx.waitUntil(ec.put(cacheReq, new Response(body, { headers: { "content-type": "application/json", etag: e.etag, "cache-control": `s-maxage=${Math.max(1, Math.round(ttlMs / 1000))}` } })).catch(() => {}));
      }
      return e;
    })().finally(() => inflight.delete(cacheKey));
    inflight.set(cacheKey, p);
  }
  const e = await p; if (!e) return null;
  // A follower only shares a good answer: the leader's 429/403 was about the leader's own request.
  if (follower && e.status !== 200) { const own = await produce(); return own ? withEtag(request, own) : null; }
  return respond(e, request);
}
export function spectCacheClear() { mem.clear(); inflight.clear(); }

// ETag/304 for a personal (uncached) JSON response; the `live` ticket is outside the tag (it changes per request).
async function withEtag(request: Request, res: Response | null): Promise<Response | null> {
  if (!res || res.status !== 200 || !(res.headers.get("content-type") || "").includes("json")) return res;
  const text = await res.text();
  let etag = etagOf(text);
  try { const d = JSON.parse(text); if (d && d.live) { const { live: _l, ...rest } = d; etag = etagOf(JSON.stringify(rest)); } } catch { /* */ }
  const inm = request.headers.get("if-none-match");
  if (inm && inm === etag) { spectCacheStats.notModified++; return new Response(null, { status: 304, headers: { ...H, etag } }); }
  const h = new Headers(res.headers); h.set("etag", etag);
  return new Response(text, { status: 200, headers: h });
}

const protocols = (r: Request) => String(r.headers.get("sec-websocket-protocol") || "").split(",").map((s) => s.trim()).filter(Boolean);

// ---------------------------------------------------------------- the front (wraps worker/tournamentRoutes.ts)
export async function spectFront(request: Request, env: Env, ctx: ExecutionContext, path: string, deps: Deps, next: () => Promise<Response | null>): Promise<Response | null> {
  const mLive = path.match(/^\/api\/tournament\/([A-Za-z0-9]{3,12})\/live$/);
  const mWatchLive = path.match(/^\/api\/tournament\/watch\/([A-Za-z0-9_-]+)\/live$/);
  const mWatch = path.match(/^\/api\/tournament\/watch\/([A-Za-z0-9_-]+)$/);
  const mEvent = path.match(/^\/api\/tournament\/([A-Za-z0-9]{3,12})$/);
  const mTv = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/tv-tour$/);
  const mTvLive = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/tv-live$/); // CUP9
  if (!mLive && !mWatchLive && !mTvLive && !(request.method === "GET" && (mWatch || mEvent || mTv))) return next();
  if (!env.ORG || !(env.COURSE_MGMT === "pilot" || env.COURSE_MGMT === "ga")) return next();
  const gr = (code: string) => env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));
  const ipk = ip(request);

  // ---- CUP9: clubhouse display — one live socket per displayed tournament board (subprotocols "gs2-spect.1", "k.<display
  // key>", "s.<sid>"). The key is checked at the club on every connect; the socket lives on the tournament's own object
  // (kind "tv"), carries the key hash and a 30-minute expiry (then it reconnects through here, re-checking the key), and
  // is closed at once when the club rotates or disables the key (worker/index.ts tv-key -> /spect/tv-revoke).
  if (mTvLive) {
    if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return J({ ok: false, error: "upgrade-required" }, 426);
    const prot = protocols(request);
    if (!prot.includes(SPECT_PROTO)) return J({ ok: false, error: "protocol" }, 400);
    if (localLimited("tvc:" + ipk, 20, 60000)) return J({ ok: false, error: "rate_limited" }, 429);
    const orgId = mTvLive[1];
    const key = (prot.find((p) => p.startsWith("k.")) || "").slice(2), sid = (prot.find((p) => p.startsWith("s.")) || "").slice(2);
    if (!key || key.length > 100 || !/^[A-Za-z0-9]+$/.test(key) || !/^[0-9a-f]{20}$/.test(sid)) return J({ ok: false, error: "forbidden" }, 403);
    const bad = buckets.get("tvbad:" + ipk); if (bad && Date.now() - bad.w < 600000 && bad.n >= 10) return J({ ok: false, error: "rate_limited" }, 429); // wrong keys: 10 / 10 min per IP
    const hash = await sha256Hex("tv:" + key);
    const d: any = await (await env.ORG.get(env.ORG.idFromName(orgId)).fetch("https://do/tv-key-check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash }) })).json().catch(() => ({}));
    if (!d.ok) { localLimited("tvbad:" + ipk, 10, 600000); await rateLimited(env, [{ key: "tvbad:ip:" + ipk, windowMs: 600000, max: 10 }]).catch(() => null); return J({ ok: false, error: "forbidden" }, 403); }
    let code = "";
    for (const c of tvCodes({ env: String(d.env || "prod"), events: d.events || [] })) if ((await tvSid(orgId, c)) === sid) { code = c; break; }
    if (!code) return J({ ok: false, error: "off" }, 404);
    return gr(code).fetch("https://do/spect/connect", { headers: { Upgrade: "websocket", "x-spect-kind": "tv", "x-spect-hash": hash, "x-spect-org": orgId, "x-spect-exp": String(Date.now() + 30 * 60000) } });
  }

  // ---- sockets
  if (mLive || mWatchLive) {
    if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return J({ ok: false, error: "upgrade-required" }, 426);
    const prot = protocols(request);
    if (!prot.includes(SPECT_PROTO)) return J({ ok: false, error: "protocol" }, 400);
    if (localLimited("c:" + ipk, 20, 60000)) return J({ ok: false, error: "rate_limited" }, 429);
    if ((await rateLimited(env, [{ key: "spectc:ip:" + ipk, windowMs: 600000, max: 120 }])).limited) return J({ ok: false, error: "rate_limited" }, 429);
    const fwd = (code: string, h: Record<string, string>) => gr(code).fetch("https://do/spect/connect", { headers: { Upgrade: "websocket", ...h } });
    if (mLive) {
      const tok = (prot.find((p) => p.startsWith("t.")) || "").slice(2);
      const t = tok ? await verifyTicket(env, tok) : null;
      if (!t || t.c !== mLive[1].toUpperCase()) return J({ ok: false, error: "reauth" }, 401);
      return fwd(t.c, { "x-spect-kind": "event", "x-spect-pid": t.p || "", "x-spect-staff": t.s ? "1" : "0", "x-spect-role": t.r || "", "x-spect-exp": String(t.x), "x-spect-org-ok": t.o ? "1" : "0" });
    }
    const orgId = mWatchLive![1];
    const key = (prot.find((p) => p.startsWith("k.")) || "").slice(2);
    const badB = { key: "twatchbad:ip:" + ipk, windowMs: 600000, max: 10 };
    if (await rateOver(env, badB)) return J({ ok: false, error: "rate_limited" }, 429);
    const deny = async () => { await rateLimited(env, [badB]).catch(() => null); return J({ ok: false, error: "forbidden" }, 403); };
    if (!key || key.length > 64 || !/^[A-Za-z0-9]+$/.test(key)) return deny();
    const hash = await sha256Hex("tspec:" + key);
    const p: any = await (await env.ORG.get(env.ORG.idFromName(orgId)).fetch("https://do/tour-spec-get", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash }) })).json().catch(() => ({}));
    if (!p.ok || !p.code) return deny();
    const r = await fwd(String(p.code), { "x-spect-kind": "watch", "x-spect-hash": hash, "x-spect-org": orgId });
    if (r.status === 403) return deny();
    return r;
  }

  // ---- legacy HTTP readers
  if (mWatch) {
    const key = request.headers.get("x-watch-key") || "";
    if (!key || key.length > 64 || !/^[A-Za-z0-9]+$/.test(key)) return next();
    // The key is checked against the club's pointer on EVERY read, so a revoked or rotated link stops at once. The board
    // is NOT kept in a cache: name-consent and display changes must show on the next read, and the Cache API cannot be
    // purged across colos. Concurrent identical reads are coalesced into one build (ttl 0) and answered with ETag/304.
    // Unknown keys go to the original route (deny + bad-key budget).
    if (localLimited("w:" + ip(request), 30, 60000)) return J({ ok: false, error: "rate_limited" }, 429);
    const h = await sha256Hex("tspec:" + key);
    const p: any = await (await env.ORG.get(env.ORG.idFromName(mWatch[1])).fetch("https://do/tour-spec-get", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash: h }) })).json().catch(() => ({}));
    if (!p.ok || !p.code) return next();
    return cachedPublic(request, ctx, `w/${mWatch[1]}/${String(p.code).toUpperCase()}/${h}`, 0, next);
  }
  if (mTv) {
    const key = request.headers.get("x-tv-key") || "";
    if (!key || key.length > 100 || !/^[A-Za-z0-9]+$/.test(key)) return withEtag(request, await next());
    // Same rule as the link: key checked on every read, concurrent reads coalesced, nothing kept.
    if (localLimited("tv:" + ip(request), 30, 60000)) return J({ ok: false, error: "rate_limited" }, 429);
    const h = await sha256Hex("tv:" + key);
    const d: any = await (await env.ORG.get(env.ORG.idFromName(mTv[1])).fetch("https://do/tv-key-check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash: h }) })).json().catch(() => ({}));
    if (!d.ok) return next();
    // CUP9 — the key is verified above, so the boards are built here (the original route would rate-limit through the
    // RateLimit object and check the key a second time: 6 DO requests per read become 1 + one per displayed event).
    return cachedPublic(request, ctx, `tv/${mTv[1]}/${h}`, 0, async () => J(publicTvTour({ ok: true, club: d.club || "", boards: await tvTourBoards(env, mTv[1], { env: String(d.env || "prod"), events: d.events || [] }, { sbxKey: sbxDisplayKey(mTv[1], d) }) })));
  }
  if (mEvent && mEvent[1].toLowerCase() !== "watch") {
    // Not cached, even for anonymous readers: organiser actions (DQ, penalties, hidden names, status) must show on the
    // next read, and the Cache API cannot be purged across colos. Old clients still get ETag/304; live clients use the
    // socket, which is where the request savings are.
    return withEtag(request, await next());
  }
  return next();
}
