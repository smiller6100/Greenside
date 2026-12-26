/// <reference types="@cloudflare/workers-types" />
// Workstream G — the Worker side of friends. Every route needs a signed-in account. The Worker authenticates the
// caller, then talks to the two account objects; see worker/friends.ts for what each stores and decides.
//
//   GET  /api/friends                      my friends, requests in / out, blocked, privacy
//   POST /api/friends/request  {username} | {code}
//   POST /api/friends/respond  {id, accept: boolean}
//   POST /api/friends/cancel   {id}       withdraw a request I sent
//   POST /api/friends/remove   {id}
//   POST /api/friends/block    {id, on: boolean}
//   PUT  /api/friends/privacy  {find?, friends?, hcp?, stats?, rounds?, cards?: boolean}
//   GET  /api/friends/view/<id>?v=2       what that friend lets me see (403 "not-friends" otherwise)
//   GET  /api/friends/view/<id>/card/<k>  one scorecard from that list, when they share scorecards
//   GET  /api/friends/view/<id>/friends   the friends they and those golfers agreed to show
//   GET  /api/account/card/<id>           the earlier route, now behind the same check
import type { Env } from "./GolfRound";
import { friendIdOk } from "./friends";

type Acct = { id: string; secret: string; stub: DurableObjectStub };
type Deps = {
  accountAuth: (env: Env, request: Request) => Promise<Acct | null>;
  rateLimited: (env: Env, buckets: { key: string; windowMs: number; max: number }[], opts?: { required?: boolean }) => Promise<{ limited: boolean; retryAfterMs: number; unavailable: boolean }>;
  rlReject: (rl: { unavailable: boolean }) => Response;
  clientIp: (request: Request) => string;
  credStub: (env: Env, uname: string) => DurableObjectStub;
  normUser: (u: any) => string;
  USERNAME_RE: RegExp;
};
const J = (b: any, status = 200) => Response.json(b, { status, headers: { "cache-control": "no-store" } });
const profile = (env: Env, id: string) => env.USER_PROFILE.get(env.USER_PROFILE.idFromName(id));
const own = (a: Acct, p: string, method = "GET", body?: any) => a.stub.fetch("https://do" + p, { method, headers: { "x-secret": a.secret, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const peer = (env: Env, id: string, p: string, body: any) => profile(env, id).fetch("https://do" + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const json = async (r: Response) => { try { return await r.json<any>(); } catch { return null; } };

/** May `viewerId` find this account by its exact username (its own discoverability choice)? */
export async function findable(env: Env, id: string, viewerId: string): Promise<boolean> {
  const r = await json(await profile(env, id).fetch("https://do/fr-peer/findable?viewer=" + encodeURIComponent(viewerId)));
  return !!r && r.ok === true;
}

/** End a friendship (or pending request) from `a`'s side first, so `a`'s data closes before anything else happens. */
export async function endFriendship(env: Env, a: Acct, otherId: string): Promise<boolean> {
  const r = await own(a, "/fr/drop", "POST", { id: otherId });
  if (!r.ok) return false;
  try { await peer(env, otherId, "/fr-peer/drop", { from: a.id }); } catch { /* the view route checks both sides */ }
  return true;
}

export async function handleFriends(env: Env, request: Request, path: string, d: Deps): Promise<Response | null> {
  const legacyCard = path.match(/^\/api\/account\/card\/([A-Za-z0-9_-]+)$/);
  const viewM = path.match(/^\/api\/friends\/view\/([A-Za-z0-9_-]+)(?:\/(friends|card\/[0-9a-f]{24}))?$/);
  const known = legacyCard || viewM || path === "/api/friends" || /^\/api\/friends\/(request|respond|cancel|remove|block|privacy)$/.test(path);
  if (!known) return null;
  const a = await d.accountAuth(env, request);
  if (!a) return new Response("Unauthorized", { status: 401 });
  const ip = d.clientIp(request);

  if ((viewM || legacyCard) && request.method === "GET") {
    const target = (viewM || legacyCard)![1];
    const rl = await d.rateLimited(env, [{ key: "frview:acct:" + a.id, windowMs: 600000, max: 240 }], { required: true });
    if (rl.limited) return d.rlReject(rl);
    const refuse = () => J({ ok: false, error: "not-friends" }, 403);
    if (!friendIdOk(target) || target === a.id) return refuse();
    // Both accounts must hold the friendship: a removal that reached only one side already closes the view.
    const mine = await json(await own(a, "/fr/has?id=" + encodeURIComponent(target)));
    if (!mine || mine.friend !== true) return refuse();
    const part = viewM && viewM[2] ? viewM[2] : "", asker = encodeURIComponent(a.id);
    if (part === "friends") {
      const l = await json(await profile(env, target).fetch("https://do/fr-peer/list?viewer=" + asker));
      if (!l || l.ok !== true) return l && l.error === "private" ? J({ ok: false, error: "private" }, 403) : refuse();
      const q = "https://do/fr-peer/listed?of=" + encodeURIComponent(target) + "&viewer=" + asker;
      const names = await Promise.all((l.ids as string[]).map(async (id) => { try { const n = await json(await profile(env, id).fetch(q)); return n && n.ok ? String(n.name) : null; } catch { return null; } }));
      return J({ ok: true, friends: names.filter((n): n is string => !!n).sort((x, y) => x.localeCompare(y)) });
    }
    const card = part ? "&card=" + part.slice(5) : "";
    const r = await profile(env, target).fetch("https://do/fr-peer/view?viewer=" + asker + card);
    if (card) { const c = await json(r); return r.status === 200 && c?.ok ? J(c) : c?.error === "private" ? J({ ok: false, error: "private" }, 403) : refuse(); }
    if (r.status !== 200) return refuse();
    const v = await json(r);
    if (!v || v.ok !== true) return refuse();
    // Copies of the app from before Package 13 print a score for every row and cannot tag a simulator round.
    if (v.rounds && (legacyCard || new URL(request.url).searchParams.get("v") !== "2")) v.rounds = v.rounds.filter((x: any) => !x.sim && x.gross != null && x.toPar != null);
    if (legacyCard) return J({ ok: true, name: v.name, rounds: v.rounds || [] });
    return J(v);
  }

  if (path === "/api/friends" && request.method === "GET") {
    const r = await own(a, "/fr/list");
    return new Response(r.body, { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  }
  if (path === "/api/friends/privacy" && request.method === "PUT") {
    const r = await own(a, "/fr/privacy", "PUT", await request.json<any>().catch(() => ({})));
    return new Response(r.body, { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  }
  if (request.method !== "POST") return J({ ok: false }, 405);
  const b = await request.json<any>().catch(() => ({}));

  if (path === "/api/friends/request") {
    // The only way to find someone is their exact username (or a code they handed over). Both are throttled per
    // account and per address, and the limiter is required: without it the route refuses.
    const rl = await d.rateLimited(env, [
      { key: "frreq:acct:" + a.id, windowMs: 3600000, max: 20 },
      { key: "frreq:ip:" + ip, windowMs: 3600000, max: 60 },
    ], { required: true });
    if (rl.limited) return d.rlReject(rl);
    let target = "", username: string | null = null;
    if (typeof b?.username === "string" && b.username.trim()) {
      const u = d.normUser(b.username.replace(/^@/, ""));
      if (!d.USERNAME_RE.test(u)) return J({ ok: false, error: "not-found" }, 404);
      const rec = await json(await d.credStub(env, u).fetch("https://do/record"));
      if (!rec || !rec.exists || !rec.accountId) return J({ ok: false, error: "not-found" }, 404);
      target = String(rec.accountId); username = u;
      // Someone who switched "find me by username" off answers exactly like a name nobody has.
      if (target !== a.id && !(await findable(env, target, a.id))) return J({ ok: false, error: "not-found" }, 404);
    } else if (friendIdOk(b?.code)) {
      target = b.code;
    } else return J({ ok: false, error: "not-found" }, 404);
    if (target === a.id) return J({ ok: false, error: "self" }, 400);
    const idn = await json(await profile(env, target).fetch("https://do/ident"));
    if (!idn || idn.exists !== true) return J({ ok: false, error: "not-found" }, 404);
    const name = String(idn.name || username || "Golfer").slice(0, 40);
    const o = await json(await own(a, "/fr/out", "POST", { id: target, name, username }));
    if (!o || !o.ok) return J({ ok: false, error: (o && o.error) || "failed" }, 409);
    if (o.state === "friends") return J({ ok: true, state: "friends", id: target, name });
    // They had already asked. That request is still theirs to be answered: asking back is not an acceptance.
    if (o.state === "incoming") return J({ ok: true, state: "incoming", id: target, name });
    await peer(env, target, "/fr-peer/incoming", { from: a.id, name: o.me?.name, username: o.me?.username });
    return J({ ok: true, state: "sent", id: target, name });
  }

  const id = b?.id;
  if (!friendIdOk(id) || id === a.id) return J({ ok: false, error: "bad-id" }, 400);
  if (path === "/api/friends/respond") {
    if (b.accept !== true) { await endFriendship(env, a, id); return J({ ok: true, state: "declined" }); }
    const acc = await json(await own(a, "/fr/accept", "POST", { id }));
    if (!acc || !acc.ok) return J({ ok: false, error: (acc && acc.error) || "failed" }, 409);
    const pr = await peer(env, id, "/fr-peer/accepted", { from: a.id, name: acc.me?.name, username: acc.me?.username });
    if (!pr.ok) {                                                // the sender withdrew meanwhile: no one-sided friendship
      await own(a, "/fr/drop", "POST", { id });
      return J({ ok: false, error: "no-request" }, 409);
    }
    return J({ ok: true, state: "friends" });
  }
  if (path === "/api/friends/cancel" || path === "/api/friends/remove") {
    return (await endFriendship(env, a, id)) ? J({ ok: true }) : J({ ok: false, error: "failed" }, 409);
  }
  if (path === "/api/friends/block") {
    const on = b.on !== false;
    const r = await json(await own(a, "/fr/block", "POST", { id, on, name: typeof b.name === "string" ? b.name : undefined }));
    if (!r || !r.ok) return J({ ok: false, error: (r && r.error) || "failed" }, 409);
    if (on) { try { await peer(env, id, "/fr-peer/drop", { from: a.id }); } catch { /* both-sided check closes the view */ } }
    return J({ ok: true, blocked: on });
  }
  return J({ ok: false }, 404);
}
