/// <reference types="@cloudflare/workers-types" />
// Package 13 (H) — one invitation for every kind of GS2 event.
//
// An invitation is a random 12-character code in front of a link the app ALREADY has (a round, an outing, a league, a
// tournament, a Ryder Cup invite, a planned round). It adds what those links lack: an expiry, a way to cancel it, a
// code short enough to type into the installed app, and delivery to a friend's account. It never adds access:
//   * the target must pass the same participant-only list the QR scanner uses (src/lib/gs2Link.ts), so an
//     administration, commissioner, staff or personal recovery link can never be wrapped;
//   * its name is read from the event through the PUBLIC route a stranger holding that link could call, so every
//     existing gate (test club, closed registration, reset Cup invite, used league invite) decides here too;
//   * opening it leads to the event's own screen, whose sign-in rules are unchanged.
//
// Stored in its own object of the existing UserProfile class, named inv_<code> (it has no secret, so it is no account).
// A golfer's received invitations are `ivt:<code>` entries on their account, written only when both accounts hold the
// friendship. An earlier build ignores both, so nothing opens after a rollback: the links simply stop resolving.
import type { Env } from "./GolfRound";
import { parseGs2Link } from "../src/lib/gs2Link.ts";
import { randChars } from "./security.ts";
import { sha256Hex } from "./registration.ts";

export const INVITE_LEN = 12;
const TOKEN_RE = /^[A-Z0-9]{12}$/;
const DAY = 86400000;
const TTL: Record<string, number> = { round: 3 * DAY, outing: 90 * DAY, tournament: 90 * DAY, league: 60 * DAY, cup: 90 * DAY, play: 30 * DAY };
const IVT_MAX = 40, SEND_MAX = 24;

type S = DurableObjectStorage;
type Rec = { to: string; kind: string; name: string; sub: string; at: number; exp: number; keyHash: string };
const J = (b: any, status = 200) => Response.json(b, { status, headers: { "cache-control": "no-store" } });
const text = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
export const normInvite = (v: unknown): string => { const t = String(v ?? "").toUpperCase().replace(/[\s-]/g, ""); return TOKEN_RE.test(t) ? t : ""; };

// ---- inside the object (Worker-internal: account objects are not publicly reachable) --------------------------
export async function inviteObject(s: S, request: Request, path: string, url: URL): Promise<Response | null> {
  if (url.hostname !== "do" || !path.startsWith("/inv/")) return null;
  if (await s.get("secret")) return J({ ok: false }, 404); // never on an account
  if (path === "/inv/make" && request.method === "POST") {
    if (await s.get("inv")) return J({ ok: false, error: "exists" }, 409);
    await s.put("inv", await request.json<Rec>());
    return J({ ok: true });
  }
  const r = await s.get<Rec>("inv");
  if (!r) return J({ ok: false }, 404);
  if (r.exp <= Date.now()) { await s.deleteAll(); return J({ ok: false }, 404); }
  if (path === "/inv/get" && request.method === "GET") { const { keyHash: _k, ...pub } = r; return J({ ok: true, ...pub }); }
  if (path === "/inv/revoke" && request.method === "POST") {
    const b = await request.json<any>().catch(() => ({}));
    if (!b.keyHash || b.keyHash !== r.keyHash) return J({ ok: false }, 403);
    await s.deleteAll(); return J({ ok: true });
  }
  return J({ ok: false }, 404);
}

/** Received invitations on the golfer's OWN account (after the secret check). */
export async function invitesOwn(s: S, request: Request, path: string): Promise<Response | null> {
  if (!path.startsWith("/ivt/")) return null;
  if (path === "/ivt/list" && request.method === "GET") return J({ ok: true, items: [...(await s.list<any>({ prefix: "ivt:" })).values()].sort((a, b) => b.at - a.at) });
  if (path === "/ivt/drop" && request.method === "POST") { const b = await request.json<any>().catch(() => ({})); const t = (Array.isArray(b.tokens) ? b.tokens : []).map(normInvite).filter(Boolean).slice(0, 100); if (t.length) await s.delete(t.map((x: string) => "ivt:" + x)); return J({ ok: true }); }
  return J({ ok: false }, 404);
}
/** A friend sends one: accepted only while the receiver still holds that friendship. Called from friends.ts. */
export async function inviteDeliver(s: S, b: any): Promise<Response> {
  const token = normInvite(b.token), from = String(b.from || "");
  if (!token || !(await s.get("fr2:" + from)) || (await s.get("blk:" + from))) return J({ ok: false }, 403);
  await s.put("ivt:" + token, { token, from, fromName: text(b.name, 40) || "A friend", at: Date.now() });
  const all = [...(await s.list<any>({ prefix: "ivt:" })).values()].sort((x, y) => y.at - x.at);
  if (all.length > IVT_MAX) await s.delete(all.slice(IVT_MAX).map((x) => "ivt:" + x.token));
  return J({ ok: true });
}
/** Removing or blocking someone also removes what they sent. */
export async function dropInvitesFrom(s: S, from: string): Promise<void> {
  const mine = [...(await s.list<any>({ prefix: "ivt:" })).values()].filter((x) => x.from === from).map((x) => "ivt:" + x.token);
  if (mine.length) await s.delete(mine);
}

// ---- the Worker side ----------------------------------------------------------------------------------------
export type InviteDeps = {
  accountAuth: (env: Env, request: Request) => Promise<{ id: string; secret: string; stub: DurableObjectStub } | null>;
  rateLimited: (env: Env, buckets: { key: string; windowMs: number; max: number }[], opts?: { required?: boolean }) => Promise<{ limited: boolean; retryAfterMs: number; unavailable: boolean }>;
  rlReject: (rl: { unavailable: boolean }) => Response;
  clientIp: (request: Request) => string;
  /** the app's own public API, asked as a signed-out visitor on the caller's address */
  ask: (path: string, body?: any) => Promise<Response>;
};
export type Live = { ok: true; name: string; sub: string; exp?: number } | { ok: false; error: "gone" | "ended" | "busy" };
const inv = (env: Env, token: string) => env.USER_PROFILE.get(env.USER_PROFILE.idFromName("inv_" + token));
const json = async (r: Response) => { try { return await r.json<any>(); } catch { return null; } };

/** What the event says about itself now, to anyone holding its link. */
async function live(d: InviteDeps, hash: string, kind: string): Promise<Live> {
  const gone: Live = { ok: false, error: "gone" };
  const get = async (p: string, body?: any) => { const r = await d.ask(p, body); return { s: r.status, b: await json(r) }; };
  const say = (r: { s: number; b: any }, name: unknown, sub?: unknown): Live =>
    // A test-club event tells a visitor nothing, not even its name; its testers still open it themselves.
    r.b?.error === "sandbox-auth" ? { ok: true, name: "", sub: "" } : r.s === 429 || r.s >= 500 ? { ok: false, error: "busy" } : r.s === 200 && r.b && r.b.ok !== false ? { ok: true, name: text(name, 80), sub: text(sub, 80) } : gone;
  let m: RegExpMatchArray | null;
  if (kind === "round" || (m = hash.match(/^#\/join\/(\w+)$/))) {
    const code = hash.match(/^#\/(?:r|join)\/([A-Za-z0-9]+)/)![1].toUpperCase();
    const r = await get("/api/round/" + code);
    if (r.b?.retired || r.s === 410) return { ok: false, error: "ended" };
    return say(r, r.b?.name, r.b?.courseName);
  }
  if ((m = hash.match(/^#\/signup\/(.+)$/))) { const r = await get("/api/reg/resolve", { regLinkId: m[1] }); return say(r, r.b?.event?.name, r.b?.event?.config?.courseName); }
  if ((m = hash.match(/^#\/leagues\/claim\/(\w+)\/(\w+)$/))) { const r = await get(`/api/league/${m[1]}/claim-info`, { claim: m[2] }); return say(r, r.b?.league, r.b?.name ? `For ${r.b.name}` : ""); }
  if ((m = hash.match(/^#\/leagues\/(\w+)$/))) { const r = await get(`/api/league/${m[1]}/info`); return say(r, r.b?.name); }
  if ((m = hash.match(/^#\/cup\/(\w+)\?invite=(\w+)$/))) { const r = await get(`/api/cup/${m[1]}/invite?i=${m[2]}`); return say(r, r.b?.name); }
  if ((m = hash.match(/^#\/t\/(\w+)$/))) { const r = await get("/api/tournament/" + m[1]); if (r.b?.status === "cancelled") return { ok: false, error: "ended" }; return say(r, r.b?.cfg?.name || r.b?.name, r.b?.cfg?.courseName); }
  if ((m = hash.match(/^#\/play\/(\w+)$/))) { const r = await get("/api/play/" + m[1]); if (r.b?.plan?.cancelled || r.b?.error === "cancelled") return { ok: false, error: "ended" }; const v = say(r, r.b?.plan?.title, r.b?.plan?.course?.name); return v.ok ? { ...v, exp: r.b?.plan?.exp } : v; }
  return gone;
}
/** Which links may be wrapped: what the scanner opens, minus one person's own seat, spectator links and other invitations. */
export function inviteTarget(to: unknown): { hash: string; kind: string } | null {
  if (typeof to !== "string" || !to.startsWith("#/")) return null;
  const l = parseGs2Link(to, "https://gs2.invalid");
  if (!l.ok || l.kind === "watch" || l.kind === "friend" || l.kind === "invite" || /[?&]seat=/.test(l.hash) || l.hash.startsWith("#/gci/") || /^#\/cup\/\w+$/.test(l.hash)) return null;
  return { hash: l.hash, kind: l.kind };
}

/** The invitations a golfer has received that still lead somewhere; the rest are cleared away quietly. */
export async function receivedInvites(env: Env, a: { secret: string; stub: DurableObjectStub }): Promise<any[]> {
  const own = (p: string, body?: any) => a.stub.fetch("https://do" + p, { method: body ? "POST" : "GET", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const l = await json(await own("/ivt/list")); const items: any[] = (l?.items || []).slice(0, IVT_MAX);
  const seen = await Promise.all(items.map(async (x) => { try { const r = await inv(env, x.token).fetch("https://do/inv/get"); return r.status === 404 ? null : await r.json<any>(); } catch { return undefined; } }));
  const dead = items.filter((_, i) => seen[i] === null).map((x) => x.token);
  if (dead.length) await own("/ivt/drop", { tokens: dead }).catch(() => null);
  return items.map((x, i) => (seen[i]?.ok ? { token: x.token, from: x.fromName, at: x.at, kind: seen[i].kind, name: seen[i].name, sub: seen[i].sub, to: seen[i].to } : null)).filter(Boolean);
}

export async function handleInvites(env: Env, request: Request, path: string, d: InviteDeps): Promise<Response | null> {
  if (path === "/api/invite" && request.method === "POST") {
    const rl = await d.rateLimited(env, [{ key: "inv-make:ip:" + d.clientIp(request), windowMs: 900000, max: 60 }], { required: true });
    if (rl.limited) return d.rlReject(rl);
    const b = await request.json<any>().catch(() => ({}));
    const t = inviteTarget(b?.to), key = String(b?.key || "");
    if (!t) return J({ ok: false, error: "not-invitable" }, 400);
    if (!/^[A-Za-z0-9]{16,64}$/.test(key)) return J({ ok: false, error: "bad-key" }, 400);
    const l = await live(d, t.hash, t.kind);
    if (!l.ok) return J({ ok: false, error: l.error }, l.error === "busy" ? 503 : 404);
    const now = Date.now(), exp = Math.max(now + 3600000, Math.min(Number(l.exp) || Infinity, now + (TTL[t.kind] || 30 * DAY)));
    const rec: Rec = { to: t.hash, kind: t.kind, name: l.name, sub: l.sub, at: now, exp, keyHash: await sha256Hex(key) };
    for (let i = 0; i < 3; i++) {
      const token = randChars(INVITE_LEN);
      const r = await inv(env, token).fetch("https://do/inv/make", { method: "POST", body: JSON.stringify(rec) });
      if (r.ok) return J({ ok: true, token, exp, name: l.name });
    }
    return J({ ok: false, error: "busy" }, 503);
  }
  const m = path.match(/^\/api\/invite\/([A-Za-z0-9-]{12,16})(?:\/(revoke|send|dismiss))?$/);
  if (!m) return null;
  // Limited per address (generous: a clubhouse network) so codes cannot be tried out in bulk.
  const rl = await d.rateLimited(env, [{ key: "inv-open:ip:" + d.clientIp(request), windowMs: 900000, max: 400 }], { required: true });
  if (rl.limited) return d.rlReject(rl);
  const token = normInvite(m[1]), op = m[2] || "";
  if (!token) return J({ ok: false, error: "gone" }, 404);
  const b = request.method === "POST" ? await request.json<any>().catch(() => ({})) : {};

  if (!op && request.method === "GET") {
    const r = await json(await inv(env, token).fetch("https://do/inv/get"));
    if (!r?.ok) return J({ ok: false, error: "gone" }, 404);
    const l = await live(d, r.to, r.kind);
    if (!l.ok) return J({ ok: false, error: l.error, kind: r.kind }, l.error === "busy" ? 503 : 404);
    return J({ ok: true, kind: r.kind, name: l.name, sub: l.sub, to: r.to, exp: r.exp });
  }
  if (op === "revoke" && request.method === "POST") {
    const r = await inv(env, token).fetch("https://do/inv/revoke", { method: "POST", body: JSON.stringify({ keyHash: await sha256Hex(String(b?.key || "")) }) });
    return r.ok ? J({ ok: true }) : J({ ok: false, error: r.status === 404 ? "gone" : "not-yours" }, r.status);
  }
  if (op === "dismiss" && request.method === "POST") {
    const a = await d.accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
    await a.stub.fetch("https://do/ivt/drop", { method: "POST", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: JSON.stringify({ tokens: [token] }) });
    return J({ ok: true });
  }
  if (op === "send" && request.method === "POST") {
    const a = await d.accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
    const ids: string[] = Array.from(new Set<string>((Array.isArray(b?.friends) ? b.friends : []).map(String))).filter((x) => /^[A-Za-z0-9_-]{4,80}$/.test(x) && x !== a.id).slice(0, SEND_MAX);
    if (!ids.length) return J({ ok: false, error: "nobody" }, 400);
    const sl = await d.rateLimited(env, [{ key: "inv-send:acct:" + a.id, windowMs: 3600000, max: 40 }], { required: true });
    if (sl.limited) return d.rlReject(sl);
    const r = await json(await inv(env, token).fetch("https://do/inv/get"));
    if (!r?.ok) return J({ ok: false, error: "gone" }, 404);
    const me = await json(await a.stub.fetch("https://do/fr/list", { headers: { "x-secret": a.secret } }));
    const idn = await json(await a.stub.fetch("https://do/ident"));
    const mine = new Set((me?.friends || []).map((f: any) => f.id));
    const res = await Promise.all(ids.filter((id) => mine.has(id)).map(async (id) => {
      try { return (await env.USER_PROFILE.get(env.USER_PROFILE.idFromName(id)).fetch("https://do/fr-peer/invite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: a.id, name: idn?.name, token }) })).ok; } catch { return false; } }));
    return J({ ok: true, sent: res.filter(Boolean).length });
  }
  return J({ ok: false }, 405);
}
