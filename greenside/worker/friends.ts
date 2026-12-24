/// <reference types="@cloudflare/workers-types" />
// Workstream G — friends with consent.
//
// A friendship is MUTUAL and exists only after one golfer asks and the other accepts. It is stored on BOTH accounts
// (`fr2:<other id>`), and what a friend may see is decided by the OWNER's account object at read time:
//   * the viewer must be in the owner's `fr2:` list, AND
//   * the owner must have switched the matching privacy control on (both are OFF until the golfer turns them on).
// So removing a friend, blocking, or switching a control off takes effect on the very next read: there is no cache.
//
// The older `friends` list on the account stays what the rest of the app uses it for: the golfer's own list of
// playing partners for the Add Golfers picker. Being in someone's partner list grants nothing.
//
// Everything here runs inside the account's Durable Object (single-threaded per account). The `/fr-peer/*` routes are
// called only by the Worker after it has authenticated the OTHER account; account objects are not publicly reachable.
import { roundMetrics, scoringSummary } from "../src/lib/personalStats";
import { playedAtOf } from "../src/lib/history";

export const FR_MAX_FRIENDS = 200;
export const FR_MAX_PENDING = 50;
export const FR_MAX_PENDING_DEVICE = 10; // of which at most this many from accounts with no username
const ID_OK = /^[A-Za-z0-9_-]{4,80}$/;
const cleanName = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 40);
const cleanUser = (v: unknown) => { const s = String(v ?? "").toLowerCase(); return /^[a-z0-9_]{3,20}$/.test(s) ? s : null; };
export const friendIdOk = (v: unknown): v is string => typeof v === "string" && ID_OK.test(v);

export type Privacy = { rounds: boolean; stats: boolean };
const privacyOf = (p: any): Privacy => ({ rounds: !!(p && p.rounds === true), stats: !!(p && p.stats === true) });

type S = DurableObjectStorage;
const J = (b: any, status = 200) => Response.json(b, { status, headers: { "cache-control": "no-store" } });

async function listPrefix(s: S, prefix: string): Promise<any[]> {
  const m = await s.list<any>({ prefix }); const out: any[] = [];
  for (const [, v] of m) if (v && v.id) out.push(v);
  return out;
}
async function countPrefix(s: S, prefix: string): Promise<number> { return (await s.list({ prefix })).size; }

// Keep the partner list (the picker's source) in step with accepted friendships.
async function partnerAdd(s: S, id: string, name: string) {
  const list = (await s.get<any[]>("friends")) || [];
  if (!list.some((f) => f && f.id === id)) { list.push({ id, name, added: Date.now() }); await s.put("friends", list); }
}
async function partnerDrop(s: S, id: string) {
  const list = (await s.get<any[]>("friends")) || [];
  if (list.some((f) => f && f.id === id)) await s.put("friends", list.filter((f) => f && f.id !== id));
}
async function dropAll(s: S, id: string) {
  await s.delete(["fr2:" + id, "frq:in:" + id, "frq:out:" + id]);
  await partnerDrop(s, id);
}
async function me(s: S) {
  return { name: cleanName(await s.get<string>("name")), username: cleanUser(await s.get<string>("username")) };
}

/** What a permitted friend may see. Production rounds only: sandbox rounds live under another prefix and a record
 *  marked `env: "test"` or hidden is left out as well. Round codes are never included (a code opens the round). */
async function viewPayload(s: S, privacy: Privacy) {
  const out: any = { ok: true, name: cleanName(await s.get<string>("name")), shares: privacy };
  if (!privacy.rounds && !privacy.stats) return out;
  const map = await s.list<any>({ prefix: "round:" });
  const recs: any[] = []; for (const [, v] of map) if (v && v.env !== "test" && !v.hidden) recs.push(v);
  const rms: any[] = []; const rows: any[] = [];
  for (const r of recs) {
    let m: any = null; try { m = roundMetrics(r); } catch { m = null; }
    if (!m) continue;
    rms.push(m);
    rows.push({ courseName: String(r.courseName || r.name || "Round").slice(0, 80), playedAt: playedAtOf(r) || 0, gross: m.gross, toPar: m.toPar, holesPlayed: m.hp, kind: m.kind });
  }
  if (privacy.rounds) { rows.sort((a, b) => b.playedAt - a.playedAt); out.rounds = rows.slice(0, 20); }
  if (privacy.stats) {
    const sc = scoringSummary(rms);
    const r1 = (n: number | null) => (n == null ? null : Math.round(n * 10) / 10);
    const fwHit = rms.reduce((t, r) => t + r.fw.hit, 0), fwOpp = rms.reduce((t, r) => t + r.fw.opps, 0);
    const girC = rms.reduce((t, r) => t + r.girC, 0), girE = rms.reduce((t, r) => t + r.girElig, 0);
    out.stats = {
      rounds: rms.length,
      full18: { n: sc.full18.n, avgGross: r1(sc.full18.avgGross), avgToPar: r1(sc.full18.avgToPar), best: sc.full18.best ? sc.full18.best.gross : null },
      full9: { n: sc.full9.n, avgToPar: r1(sc.full9.avgToPar) },
      puttsPerHole: sc.putting.perHole == null ? null : Math.round(sc.putting.perHole * 100) / 100,
      fairways: fwOpp > 0 ? { hit: fwHit, of: fwOpp } : null,
      greens: girE > 0 ? { hit: girC, of: girE } : null,
    };
  }
  return out;
}

/** Routes the Worker calls on the OTHER account's object. No secret: the Worker authenticated the acting account. */
export async function friendsPeer(s: S, request: Request, path: string, url: URL): Promise<Response | null> {
  if (!path.includes("/fr-peer/")) return null;
  const exists = !!(await s.get<string>("secret"));
  if (path.endsWith("/fr-peer/view") && request.method === "GET") {
    const viewer = url.searchParams.get("viewer") || "";
    // One answer for "no such account", "not a friend" and "blocked": nothing can be learned by probing ids.
    if (!exists || !friendIdOk(viewer) || !(await s.get("fr2:" + viewer))) return J({ ok: false, error: "not-friends" }, 403);
    return J(await viewPayload(s, privacyOf(await s.get("privacy"))));
  }
  if (request.method !== "POST") return J({ ok: false }, 405);
  const b = await request.json<any>().catch(() => ({}));
  const from = b && b.from;
  if (!friendIdOk(from)) return J({ ok: false }, 400);
  if (path.endsWith("/fr-peer/incoming")) {
    const mine = await me(s);
    // A blocked sender, a missing account and a full inbox all look exactly like "request sent" to the sender.
    if (!exists || (await s.get("blk:" + from))) return J({ ok: true, state: "sent" });
    if (await s.get("fr2:" + from)) return J({ ok: true, state: "friends", ...mine });
    const name = cleanName(b.name) || "Golfer", username = cleanUser(b.username);
    if (await s.get("frq:out:" + from)) {                       // both asked each other: that is an acceptance
      if ((await countPrefix(s, "fr2:")) >= FR_MAX_FRIENDS) return J({ ok: true, state: "sent" });
      await s.put("fr2:" + from, { id: from, name, username, since: Date.now() }); await s.delete("frq:out:" + from);
      await partnerAdd(s, from, name);
      return J({ ok: true, state: "friends", ...mine });
    }
    if (!(await s.get("frq:in:" + from))) {
      // Device accounts (no username) cost nothing to make, so together they may hold only a small share of the
      // inbox, and the OLDEST of them gives way to a newer request. A flood of throwaway accounts can therefore
      // neither fill the inbox nor keep a real request out. Requests from accounts with a username (sign-up is
      // limited far more tightly) are never evicted; only when 50 of those are waiting is a new request dropped.
      const pend = await listPrefix(s, "frq:in:");
      const device = pend.filter((r) => !cleanUser(r.username)).sort((a, b) => (a.ts || 0) - (b.ts || 0));
      const evict: string[] = [];
      if (!username) while (device.length - evict.length >= FR_MAX_PENDING_DEVICE) evict.push("frq:in:" + device[evict.length].id);
      if (pend.length - evict.length >= FR_MAX_PENDING) {
        if (evict.length < device.length) evict.push("frq:in:" + device[evict.length].id);
        else return J({ ok: true, state: "sent" });
      }
      if (evict.length) await s.delete(evict);
      await s.put("frq:in:" + from, { id: from, name, username, ts: Date.now() });
    }
    return J({ ok: true, state: "sent" });
  }
  if (path.endsWith("/fr-peer/accepted")) {
    // Honoured only for a request THIS account actually sent (or a friendship it already holds).
    const out = await s.get<any>("frq:out:" + from);
    if (!out && !(await s.get("fr2:" + from))) return J({ ok: false, error: "no-request" }, 409);
    if (out) {
      const name = cleanName(b.name) || cleanName(out.name) || "Golfer";
      await s.put("fr2:" + from, { id: from, name, username: cleanUser(b.username) || out.username || null, since: Date.now() });
      await s.delete("frq:out:" + from); await partnerAdd(s, from, name);
    }
    return J({ ok: true });
  }
  if (path.endsWith("/fr-peer/drop")) { await dropAll(s, from); return J({ ok: true }); }
  return J({ ok: false }, 404);
}

/** Routes for the account's own (secret-checked) calls. */
export async function friendsOwn(s: S, request: Request, path: string): Promise<Response | null> {
  if (!path.includes("/fr/")) return null;
  if (path.endsWith("/fr/list") && request.method === "GET") {
    const byName = (a: any, b: any) => String(a.name || "").localeCompare(String(b.name || ""));
    return J({ ok: true, friends: (await listPrefix(s, "fr2:")).sort(byName), incoming: (await listPrefix(s, "frq:in:")).sort((a, b) => (b.ts || 0) - (a.ts || 0)),
      outgoing: (await listPrefix(s, "frq:out:")).sort(byName), blocked: (await listPrefix(s, "blk:")).sort(byName), privacy: privacyOf(await s.get("privacy")) });
  }
  if (path.endsWith("/fr/has") && request.method === "GET") {
    const id = new URL(request.url).searchParams.get("id") || "";
    return J({ ok: true, friend: friendIdOk(id) && !!(await s.get("fr2:" + id)) });
  }
  if (path.endsWith("/fr/privacy") && request.method === "PUT") {
    const b = await request.json<any>().catch(() => ({}));
    const cur = privacyOf(await s.get("privacy"));
    const next: Privacy = { rounds: typeof b?.rounds === "boolean" ? b.rounds : cur.rounds, stats: typeof b?.stats === "boolean" ? b.stats : cur.stats };
    await s.put("privacy", next);
    return J({ ok: true, privacy: next });
  }
  if (request.method !== "POST") return null;
  const b = await request.json<any>().catch(() => ({}));
  const id = b && b.id;
  if (!friendIdOk(id)) return J({ ok: false, error: "bad-id" }, 400);
  if (path.endsWith("/fr/out")) {
    const mine = await me(s);
    if (await s.get("blk:" + id)) return J({ ok: false, error: "blocked-by-you" }, 409);
    if (await s.get("fr2:" + id)) return J({ ok: true, state: "friends", me: mine });
    if (await s.get("frq:in:" + id)) return J({ ok: true, state: "incoming", me: mine });   // they already asked: accept instead
    if (!(await s.get("frq:out:" + id))) {
      if ((await countPrefix(s, "frq:out:")) >= FR_MAX_PENDING) return J({ ok: false, error: "too-many-pending" }, 409);
      if ((await countPrefix(s, "fr2:")) >= FR_MAX_FRIENDS) return J({ ok: false, error: "too-many-friends" }, 409);
      await s.put("frq:out:" + id, { id, name: cleanName(b.name) || "Golfer", username: cleanUser(b.username), ts: Date.now() });
    }
    return J({ ok: true, state: "sent", me: mine });
  }
  if (path.endsWith("/fr/accept")) {
    const mine = await me(s);
    const inc = await s.get<any>("frq:in:" + id);
    if (!inc && !(await s.get("fr2:" + id))) return J({ ok: false, error: "no-request" }, 409);
    if (inc) {
      if ((await countPrefix(s, "fr2:")) >= FR_MAX_FRIENDS) return J({ ok: false, error: "too-many-friends" }, 409);
      await s.put("fr2:" + id, { id, name: cleanName(inc.name) || "Golfer", username: inc.username || null, since: Date.now() });
      await s.delete("frq:in:" + id); await partnerAdd(s, id, cleanName(inc.name) || "Golfer");
    }
    return J({ ok: true, me: mine });
  }
  if (path.endsWith("/fr/drop")) { await dropAll(s, id); return J({ ok: true }); }
  if (path.endsWith("/fr/block")) {
    if (b.on === false) { await s.delete("blk:" + id); return J({ ok: true, blocked: false }); }
    if ((await countPrefix(s, "blk:")) >= 500 && !(await s.get("blk:" + id))) return J({ ok: false, error: "too-many-blocked" }, 409);
    const known = (await s.get<any>("fr2:" + id)) || (await s.get<any>("frq:in:" + id)) || (await s.get<any>("frq:out:" + id));
    await dropAll(s, id);
    await s.put("blk:" + id, { id, name: cleanName(known?.name) || cleanName(b.name) || "Golfer", username: known?.username || null, ts: Date.now() });
    return J({ ok: true, blocked: true });
  }
  return null;
}
