/// <reference types="@cloudflare/workers-types" />
// Workstream G — friends with consent.
//
// A friendship is MUTUAL and exists only after one golfer asks and the other accepts. It is stored on BOTH accounts
// (`fr2:<other id>`), and what a friend may see is decided by the OWNER's account object at read time:
//   * the viewer must be in the owner's `fr2:` list, AND
//   * the owner must have switched the matching privacy control on (all sharing is OFF until the golfer turns it on).
// Package 13: six independent controls. `rounds` and `stats` stay in the original `privacy` key, so an earlier build
// after a rollback still honours them; the four newer ones live in `privacy2`, which an earlier build neither reads
// (it has nothing to show for them) nor overwrites.
// So removing a friend, blocking, or switching a control off takes effect on the very next read: there is no cache.
//
// The older `friends` list on the account stays what the rest of the app uses it for: the golfer's own list of
// playing partners for the Add Golfers picker. Being in someone's partner list grants nothing.
//
// Everything here runs inside the account's Durable Object (single-threaded per account). The `/fr-peer/*` routes are
// called only by the Worker after it has authenticated the OTHER account; account objects are not publicly reachable.
import { roundMetrics, scoringSummary } from "../src/lib/personalStats";
import { playedAtOf, isActive, isFinalized, isProvisional, isIndividualEligible, hasUsablePar, eligibleForIndividualStats, eligibleForHandicapInput, type RoundRecord } from "../src/lib/history";
import { roundDiffs, estimateHandicap } from "../src/lib/golf";
import { holesFor } from "../src/lib/teeCat.ts";
import { openSim } from "../src/lib/simRecord.ts";
import { inviteDeliver, dropInvitesFrom } from "./invites.ts";

export const FR_MAX_FRIENDS = 200;
export const FR_MAX_PENDING = 50;
export const FR_MAX_PENDING_DEVICE = 10; // of which at most this many from accounts with no username
const ID_OK = /^[A-Za-z0-9_-]{4,80}$/;
const cleanName = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 40);
const cleanUser = (v: unknown) => { const s = String(v ?? "").toLowerCase(); return /^[a-z0-9_]{3,20}$/.test(s) ? s : null; };
export const friendIdOk = (v: unknown): v is string => typeof v === "string" && ID_OK.test(v);

export const FR_RECENT = 15;             // completed rounds a friend may see
export const FR_LIST_SHOWN = 60;         // names shown of a friend's own friends list

/** find: others can find me by my exact username. The rest: what an accepted friend sees. Only `find` starts on (being
 *  found by an exact username only lets someone SEND a request); everything that shows golf starts off. */
// Package 14: `name` (others can find me by name) and `list` (I appear while part of my username is typed) start OFF and
// are kept in `privacy3`, which an earlier build neither reads nor overwrites. `chosen`: the golfer has decided.
export type Privacy = { find: boolean; friends: boolean; hcp: boolean; stats: boolean; rounds: boolean; cards: boolean; name: boolean; list: boolean; chosen: boolean };
const PRIV_KEYS = ["find", "friends", "hcp", "stats", "rounds", "cards", "name", "list", "chosen"] as const;
async function privacyOf(s: DurableObjectStorage): Promise<Privacy> {
  const m = await s.get<any>(["privacy", "privacy2", "privacy3"]); const p = m.get("privacy"), q = m.get("privacy2"), t = m.get("privacy3");
  return { name: t?.name === true, list: t?.list === true && q?.find !== false, chosen: t?.chosen === true, rounds: p?.rounds === true, stats: p?.stats === true, find: q?.find !== false, friends: q?.friends === true, hcp: q?.hcp === true, cards: q?.cards === true };
}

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
  await partnerDrop(s, id); await dropInvitesFrom(s, id);
}
async function me(s: S) {
  return { name: cleanName(await s.get<string>("name")), username: cleanUser(await s.get<string>("username")) };
}

// A round's handle in a friend's list: derived from the code with a secret of this account, so it opens one permitted
// scorecard through the check below and tells nobody the round code (a code opens the round itself).
async function cardKeyer(s: S): Promise<(code: string) => Promise<string>> {
  const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  let salt = await s.get<string>("frcardsalt");
  if (!salt) { salt = hex(crypto.getRandomValues(new Uint8Array(16))); await s.put("frcardsalt", salt); }
  return async (code) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ":" + code))).slice(0, 12));
}
/** A simulator round carries an explicit `sim` object. It is listed (tagged) but never enters an outdoor figure. */
const isSim = (r: any) => !!r && !!r.sim && typeof r.sim === "object";
/** Its card is stored sealed inside `sim` (course and scores there, the record's own left empty), so that nothing which
 *  does not know simulator rounds can count one. Opened here for the list and the scorecard only, never written back. */
const openRound = (r: any) => openSim<any>(r);
const metricsOf = (r: any) => { try { return roundMetrics(r); } catch { return null; } };
const num = (v: any) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

// Real, visible records only: sandbox rounds live under another prefix, and one marked `env: "test"` is left out too.
async function visibleRounds(s: S): Promise<RoundRecord[]> {
  const out: RoundRecord[] = [];
  for (const [, v] of await s.list<any>({ prefix: "round:" })) if (v && v.env !== "test" && !v.hidden && isActive(v)) out.push(openRound(v));
  return out;
}
type Row = { rec: RoundRecord; row: any };
/** The last completed rounds, newest first. Completed = finished (an official result for a competition) with all nine
 *  or eighteen holes scored; a round in progress or cut short is not one. Two rounds at one course are two rounds. */
function completedRows(recs: RoundRecord[]): Row[] {
  const out: Row[] = [];
  for (const r of recs) {
    if (isProvisional(r) || !isFinalized(r)) continue;
    const sim = isSim(r), m = metricsOf(r), team = !isIndividualEligible(r), any = r as any;
    const full = !!m && m.kind !== "partial";
    const total = full ? m!.gross : sim && !m ? num(any.sim.gross) ?? num(any.sim.total) ?? num(any.gross) : null; // a simulator total entered without holes
    if (total == null) continue;
    out.push({ rec: r, row: {
      courseName: String(any.courseName || any.name || "Round").slice(0, 80), playedAt: playedAtOf(r) || 0,
      gross: team ? null : total, toPar: team || !full || !hasUsablePar(r) ? null : m!.toPar,
      holesPlayed: full ? m!.hp : num(any.sim?.holes), kind: full ? m!.kind : "total",
      ...(team ? { team: true } : {}), ...(sim ? { sim: true } : {}),
    } });
  }
  return out.sort((a, b) => b.row.playedAt - a.row.playedAt).slice(0, FR_RECENT);
}
const hasHoles = (r: Row) => !r.row.team && r.row.kind !== "total";

/** What a permitted friend may see. Round codes and other golfers are never included. */
async function viewPayload(s: S, privacy: Privacy) {
  const { find: _f, name: _n, list: _l, chosen: _c, ...shares } = privacy;
  const out: any = { ok: true, name: cleanName(await s.get<string>("name")), shares };
  if (!privacy.rounds && !privacy.stats && !privacy.hcp) return out;
  const recs = await visibleRounds(s);
  if (privacy.rounds) {
    const keyOf = privacy.cards ? await cardKeyer(s) : null; out.rounds = [];
    for (const r of completedRows(recs)) out.rounds.push(keyOf && hasHoles(r) ? { ...r.row, key: await keyOf(String(r.rec.code)) } : r.row);
  }
  const outdoor = recs.filter((r) => !isSim(r));
  if (privacy.hcp) {
    let est: any = null; try { est = estimateHandicap(roundDiffs(eligibleForHandicapInput(outdoor))); } catch { est = null; }
    const seed = await s.get<any>("hcpSeed");
    out.hcp = est && Number.isFinite(est.index) ? { index: est.index, basis: "estimate" } : seed && Number.isFinite(seed.index) ? { index: seed.index, basis: "entered" } : null;
  }
  if (privacy.stats) {
    const rms: any[] = []; for (const r of eligibleForIndividualStats(outdoor)) { const m = metricsOf(r); if (m) rms.push(m); }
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

/** One permitted scorecard: the owner's own strokes hole by hole. Putts and fairways belong to the statistics control,
 *  so they are not here; neither is anyone else who played. */
async function cardPayload(s: S, key: string) {
  const keyOf = await cardKeyer(s);
  for (const r of completedRows(await visibleRounds(s))) {
    if (!hasHoles(r) || (await keyOf(String(r.rec.code))) !== key) continue;
    const rec: any = r.rec, sc = (rec.scores || {})[String(rec.me)] || {};
    const holes = holesFor<any>(rec, String(rec.me)).map((h: any) => ({ num: Number(h.num), par: num(Number(h.par)), si: num(Number(h.si)), yards: num(Number(h.yards)), score: num(Number(sc[h.num])) }));
    return { ok: true, card: { ...r.row, holes } };
  }
  return null;
}

/** Routes the Worker calls on the OTHER account's object. No secret: the Worker authenticated the acting account. */
export async function friendsPeer(s: S, request: Request, path: string, url: URL): Promise<Response | null> {
  if (!path.includes("/fr-peer/")) return null;
  const exists = !!(await s.get<string>("secret"));
  if (path.endsWith("/fr-peer/view") && request.method === "GET") {
    const viewer = url.searchParams.get("viewer") || "";
    // One answer for "no such account", "not a friend" and "blocked": nothing can be learned by probing ids.
    if (!exists || !friendIdOk(viewer) || !(await s.get("fr2:" + viewer))) return J({ ok: false, error: "not-friends" }, 403);
    const priv = await privacyOf(s);
    const card = url.searchParams.get("card");
    if (card != null) {
      const c = priv.rounds && priv.cards && /^[0-9a-f]{24}$/.test(card) ? await cardPayload(s, card) : null;
      return c ? J(c) : J({ ok: false, error: "private" }, 403);     // switched off, not theirs, too old: one answer
    }
    return J(await viewPayload(s, priv));
  }
  // My friends list, for one of my friends. The Worker then asks each person on it (/fr-peer/listed) before naming them.
  if (path.endsWith("/fr-peer/list") && request.method === "GET") {
    const viewer = url.searchParams.get("viewer") || "";
    if (!exists || !friendIdOk(viewer) || !(await s.get("fr2:" + viewer))) return J({ ok: false, error: "not-friends" }, 403);
    if (!(await privacyOf(s)).friends) return J({ ok: false, error: "private" }, 403);
    return J({ ok: true, ids: (await listPrefix(s, "fr2:")).map((f) => f.id).filter((id) => id !== viewer).slice(0, FR_LIST_SHOWN) });
  }
  // May I be named on `of`'s friends list, to `viewer`? Only when I share my own friends list, we are still friends on
  // my side as well, and I have not blocked whoever is looking.
  if (path.endsWith("/fr-peer/listed") && request.method === "GET") {
    const of = url.searchParams.get("of") || "", viewer = url.searchParams.get("viewer") || "";
    const yes = exists && friendIdOk(of) && friendIdOk(viewer) && !!(await s.get("fr2:" + of)) && !(await s.get("blk:" + viewer)) && (await privacyOf(s)).friends;
    return J(yes ? { ok: true, name: cleanName(await s.get<string>("name")) || "Golfer" } : { ok: false });
  }
  // May `viewer` find this account: by its complete username (its own switch; someone already connected always can), or
  // by a friend code it handed out? Never someone it blocked, whichever way they look. One answer for "no such account",
  // "switched off" and "blocked", so the answer never says which it was.
  if (path.endsWith("/fr-peer/findable") && request.method === "GET") {
    const viewer = url.searchParams.get("viewer") || "";
    if (!exists || !friendIdOk(viewer) || (await s.get("blk:" + viewer))) return J({ ok: false });
    const yes = url.searchParams.get("by") === "code" || (await privacyOf(s)).find || (await s.get("fr2:" + viewer)) || (await s.get("frq:out:" + viewer));
    return J(yes ? { ok: true, name: cleanName(await s.get<string>("name")) } : { ok: false });
  }
  // P14-A: what this account shows a golfer who is searching: nothing unless it chose to be found that way.
  if (path.endsWith("/fr-peer/found") && request.method === "GET") {
    const viewer = url.searchParams.get("viewer") || "", priv = await privacyOf(s);
    if (!exists || !friendIdOk(viewer) || (await s.get("blk:" + viewer)) || (!priv.name && !priv.list)) return J({ ok: false });
    const mine = await me(s); return J({ ok: true, name: mine.name || mine.username || "Golfer", username: mine.username, byName: priv.name, byUser: priv.list });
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
    // Two golfers who asked each other at the same moment each get the other's request to answer. Nothing but a tap on
    // Accept makes a friendship (owner, 2026-12-26).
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
      await s.put("fr2:" + from, { id: from, name, username: cleanUser(b.username) || out.username || null, since: Date.now(), asked: true });
      await s.delete(["frq:out:" + from, "frq:in:" + from]); await partnerAdd(s, from, name);
    }
    return J({ ok: true });
  }
  if (path.endsWith("/fr-peer/invite")) return inviteDeliver(s, b); // P13-H: a friend passes on an event invitation
  if (path.endsWith("/fr-peer/drop")) { await dropAll(s, from); return J({ ok: true }); }
  return J({ ok: false }, 404);
}

/** Routes for the account's own (secret-checked) calls. */
export async function friendsOwn(s: S, request: Request, path: string): Promise<Response | null> {
  if (!path.includes("/fr/")) return null;
  if (path.endsWith("/fr/list") && request.method === "GET") {
    const byName = (a: any, b: any) => String(a.name || "").localeCompare(String(b.name || ""));
    return J({ ok: true, friends: (await listPrefix(s, "fr2:")).sort(byName), incoming: (await listPrefix(s, "frq:in:")).sort((a, b) => (b.ts || 0) - (a.ts || 0)),
      outgoing: (await listPrefix(s, "frq:out:")).sort(byName), blocked: (await listPrefix(s, "blk:")).sort(byName), privacy: await privacyOf(s) });
  }
  // P14-A: what the golfer list may hold of me right now.
  if (path.endsWith("/fr/listing") && request.method === "GET") {
    const p = await privacyOf(s), mine = await me(s); return J({ ok: true, chosen: p.chosen, name: p.name ? mine.name : null, username: p.list ? mine.username : null });
  }
  if (path.endsWith("/fr/has") && request.method === "GET") {
    const id = new URL(request.url).searchParams.get("id") || "";
    const blk = friendIdOk(id) ? await s.get<any>("blk:" + id) : null;
    return J({ ok: true, friend: friendIdOk(id) && !!(await s.get("fr2:" + id)), blocked: !!blk, blockedAs: blk?.username || null });
  }
  if (path.endsWith("/fr/privacy") && request.method === "PUT") {
    const b = await request.json<any>().catch(() => ({}));
    const next = await privacyOf(s);
    for (const k of PRIV_KEYS) if (typeof b?.[k] === "boolean") next[k] = b[k];       // only what was sent changes
    if (typeof b?.name === "boolean" || typeof b?.list === "boolean") next.chosen = true;
    if (!next.find) next.list = false;                                                 // not found by username at all: not while typing either
    const { rounds, stats, name, list, chosen, ...rest } = next;
    await s.put({ privacy: { rounds, stats }, privacy2: rest, privacy3: { name, list, chosen } });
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
    if (await s.get("frq:in:" + id)) return J({ ok: true, state: "incoming", me: mine });   // they already asked: the golfer is shown that request to accept or decline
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
      await s.delete(["frq:in:" + id, "frq:out:" + id]); await partnerAdd(s, id, cleanName(inc.name) || "Golfer");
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
