/// <reference types="@cloudflare/workers-types" />
import { shotsAlarm, shotsDO, shotsMoved } from "./shots"; // P16-B1
import { svNewlyInvalid } from "./svRecord.ts"; // WS-SV
import { mergeSim } from "../src/lib/simRecord.ts";
import { friendsPeer, friendsOwn } from "./friends.ts"; // Workstream G
import { inviteObject, invitesOwn } from "./invites.ts"; // P13-H
import { planObject, plansOwn } from "./plays.ts"; // P13-K
import { dirObject } from "./golferDir.ts"; // P14-A
import { feedOwn } from "./golfFeed.ts"; // P14-C/D

// B-02 — server-side authority ordering, enforced at the persistence boundary (not just client merge).
// A record with a server-assigned revision is AUTHORITATIVE; one with only a client savedAt is not. An
// incoming snapshot REPLACES the stored one only when it is at least as authoritative AND strictly newer:
//  - authoritative beats non-authoritative (a provisional client write never overwrites a managed record);
//  - two authoritative: higher rev wins (equal = keep, idempotent);
//  - two client: higher savedAt wins (equal savedAt: a finalized copy breaks the tie).
// This runs inside the single-threaded DO, so the read-decide-write is atomic (serialized per account).
function authTier(r: any): number { return r && typeof r.rev === "number" ? 1 : 0; }
function shouldReplace(existing: any, incoming: any): boolean {
  if (!existing) return true;
  const et = authTier(existing), it = authTier(incoming);
  if (it !== et) return it > et;
  if (it === 1) return (incoming.rev as number) > (existing.rev as number);
  const es = existing.savedAt || 0, is = incoming.savedAt || 0;
  if (is !== es) return is > es;
  return !!incoming.endedAt && !existing.endedAt;
}

// One Durable Object per golfer account. Holds their display name, their saved round snapshots
// (so history/stats/handicap follow them across devices), and their friends list. Passwordless:
// the account is identified by a random id + secret the device stores; every call carries the
// secret in the x-secret header and the DO checks it. Low-stakes by design (it's your own scores).
export class UserProfile implements DurableObject {
  ctx: DurableObjectState;
  env: any;
  constructor(ctx: DurableObjectState, env: any) { this.ctx = ctx; this.env = env; }
  /** P16-B: the shots of a round deleted 30 days ago are erased, whether or not the golfer comes back. */
  async alarm(): Promise<void> { await shotsAlarm(this.ctx.storage); }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    // Test-only (TEST_MODE=1, never set in production): age a tombstone so the 30-day expiry can be exercised.
    if (path.endsWith("/__age-tomb") && request.method === "POST" && (this.env as any)?.TEST_MODE === "1") {
      const b = await request.json<any>().catch(() => ({})); const k = "tomb:" + String(b.code || ""); const tb = await this.ctx.storage.get<any>(k);
      if (!tb) return Response.json({ ok: false }); await this.ctx.storage.put(k, { ...tb, ts: Number(tb.ts) - Number(b.days || 0) * 86400000 }); return Response.json({ ok: true });
    }
    // Create the account once. Stores the secret and name; a second create is ignored.
    if (path.endsWith("/create") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const existing = await this.ctx.storage.get("secret");
      if (!existing) {
        await this.ctx.storage.put("secret", String(b.secret || ""));
        await this.ctx.storage.put("name", String(b.name || "").slice(0, 40));
        if (b.username) await this.ctx.storage.put("username", String(b.username).toLowerCase().slice(0, 20));
        await this.ctx.storage.put("created", Date.now());
      }
      return Response.json({ ok: true });
    }

    // Workstream G — friends. The old "/card" route (any signed-in holder of an account id could read that account's
    // rounds) is gone: a friend's view is served by /fr-peer/view, only to an accepted friend, only for what the owner
    // has switched on. These peer routes are reached only through the Worker, which authenticated the other account.
    { const pr = await friendsPeer(this.ctx.storage, request, path, url); if (pr) return pr; }
    // P13 — an invitation (inv_...) or a planned round (pln_...) is an object of this class with no secret; both refuse on an account.
    { const pr = (await inviteObject(this.ctx.storage, request, path, url)) || (await planObject(this.ctx.storage, request, path, url)) || (await dirObject(this.ctx, request, path, url)); if (pr) return pr; }

    // Minimal identity: just the golf display name. Used by the player-picker username lookup so it never
    // has to read the full card (rounds/history) merely to show a name.
    if (path.endsWith("/ident")) {
      const name = (await this.ctx.storage.get<string>("name")) || "";
      // `exists` lets competitions validate an account reference (e.g. a Cup roster "acct_<id>") without
      // reading anything private: it says only whether this id was ever created.
      const exists = !!(await this.ctx.storage.get<string>("secret"));
      return Response.json({ ok: true, name, exists });
    }

    // Worker-internal: return the authoritative secret. Used by the Worker to (a) reconcile a stale
    // AccountCred secret cache on login so a half-finished rotation never hands out a dead secret, and
    // (b) drive a recovery rotation. Reachable only by the Worker (DOs are not publicly addressable) —
    // the same trust basis on which AccountCred already returns the secret to the Worker.
    if (path.endsWith("/currentsecret")) {
      const secret = (await this.ctx.storage.get<string>("secret")) || "";
      return Response.json({ ok: true, secret });
    }

    // GAP-4f/g — Worker-internal (hostname "do"; the Worker builds these URLs itself and no public route forwards a
    // client path here). /acctlog appends one line to this account's own event log (sign-up, sign-in, credential
    // change, export, deletion request): who it happened to is the object itself, so nothing global is written per
    // sign-in. /lifecycle is the read-only inventory the platform owner's deletion PREVIEW is built from: counts and
    // club roles only, never a score, a name of another golfer or the secret. Nothing here deletes anything.
    if (url.hostname === "do" && path === "/acctlog" && request.method === "POST") {
      if (!(await this.ctx.storage.get<string>("secret"))) return Response.json({ ok: false }, { status: 404 });
      const b = await request.json<any>().catch(() => ({}));
      const log = (await this.ctx.storage.get<any[]>("acctlog")) || [];
      log.unshift({ at: Date.now(), op: String(b.op || "event").slice(0, 40), ...(b.detail && typeof b.detail === "object" ? { detail: Object.fromEntries(Object.entries(b.detail).slice(0, 4).map(([k, v]) => [String(k).slice(0, 20), String(v).slice(0, 60)])) } : {}) });
      await this.ctx.storage.put("acctlog", log.slice(0, 60));
      return Response.json({ ok: true });
    }
    // P15-E — a competition this account had listed was deleted (Worker-internal, after the event itself said so).
    if (url.hostname === "do" && path === "/comp-gone" && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({})), code = String(b.code || "").toUpperCase(), key = b.kind === "league" ? "leagues" : b.kind === "cup" ? "cups" : "";
      if (key) { const l = await this.ctx.storage.get<any[]>(key); if (l?.some((c) => String(c.code).toUpperCase() === code)) await this.ctx.storage.put(key, l.filter((c) => String(c.code).toUpperCase() !== code)); }
      else if (b.kind === "tournament" && (await this.ctx.storage.get("evt:t:" + code))) await this.ctx.storage.delete("evt:t:" + code);
      return Response.json({ ok: true });
    }
    // P15-E — this account archived (or restored) a finished competition of its own: only where its own list shows it.
    if (url.hostname === "do" && path === "/comp-archive" && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({})), code = String(b.code || "").toUpperCase(), key = b.kind === "league" ? "leagues" : b.kind === "cup" ? "cups" : "";
      const l = key ? await this.ctx.storage.get<any[]>(key) : null;
      if (l?.some((c) => String(c.code).toUpperCase() === code)) await this.ctx.storage.put(key, l.map((c) => { if (String(c.code).toUpperCase() !== code) return c; const { archived: _a, ...rest } = c; return b.on === true ? { ...rest, archived: true } : rest; }));
      return Response.json({ ok: true });
    }
    if (url.hostname === "do" && path === "/lifecycle" && request.method === "GET") {
      if (!(await this.ctx.storage.get<string>("secret"))) return Response.json({ ok: false, error: "no-account" }, { status: 404 });
      let rounds = 0, shared = 0, testRounds = 0, friends = 0, reqIn = 0, reqOut = 0, blocked = 0, deleted = 0;
      for (const [, v] of await this.ctx.storage.list<any>({ prefix: "round:" })) { rounds++; if (v && Array.isArray(v.players) && v.players.length > 1) shared++; }
      for (const _ of await this.ctx.storage.list({ prefix: "troom:" })) testRounds++;
      for (const _ of await this.ctx.storage.list({ prefix: "fr2:" })) friends++;
      for (const _ of await this.ctx.storage.list({ prefix: "frq:in:" })) reqIn++;
      for (const _ of await this.ctx.storage.list({ prefix: "frq:out:" })) reqOut++;
      for (const _ of await this.ctx.storage.list({ prefix: "blk:" })) blocked++;
      for (const _ of await this.ctx.storage.list({ prefix: "tomb:" })) deleted++;
      return Response.json({ ok: true, name: (await this.ctx.storage.get<string>("name")) || "", username: (await this.ctx.storage.get<string>("username")) || null,
        rounds, sharedRounds: shared, testRounds, friends, requestsIn: reqIn, requestsOut: reqOut, blocked, deletedRounds: deleted,
        partners: ((await this.ctx.storage.get<any[]>("friends")) || []).length, cups: ((await this.ctx.storage.get<any[]>("cups")) || []).map((c) => String(c.code)),
        leagues: ((await this.ctx.storage.get<any[]>("leagues")) || []).map((c) => String(c.code)),
        orgs: ((await this.ctx.storage.get<any[]>("orgs")) || []).map((o) => ({ orgId: String(o.orgId), name: String(o.name || ""), role: String(o.role || "") })),
        hcpSeed: !!(await this.ctx.storage.get("hcpSeed")), prefs: !!(await this.ctx.storage.get("prefs")), log: ((await this.ctx.storage.get<any[]>("acctlog")) || []).length,
        delreq: (await this.ctx.storage.get<any>("delreq")) || null });
    }
    // Everything below requires the right secret.
    const secret = await this.ctx.storage.get<string>("secret");
    if (!secret || request.headers.get("x-secret") !== secret) return new Response("Unauthorized", { status: 401 });

    if (path.endsWith("/auth")) return Response.json({ ok: true });
    { const fr = await friendsOwn(this.ctx.storage, request, path); if (fr) return fr; }
    { const r = (await invitesOwn(this.ctx.storage, request, path)) || (await plansOwn(this.ctx.storage, request, path)) || (await feedOwn(this.ctx.storage, request, path)); if (r) return r; } // P13, P14

    // Record the username this account logs in under, so credential rotation can also refresh the
    // AccountCred secret copy. Idempotent.
    if (path.endsWith("/setusername") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      if (b.username) await this.ctx.storage.put("username", String(b.username).toLowerCase().slice(0, 20));
      return Response.json({ ok: true });
    }

    // Rotate the account secret (authoritative "global sign-out": every device holding the OLD secret
    // is immediately signed out — this is NOT per-device revocation). Atomic single-DO put. The Worker
    // supplies the new secret so the same value can be re-applied idempotently on a retry, and so it
    // can also push the copy to AccountCred. Returns the username (if any) so the Worker can refresh
    // the credential copy.
    if (path.endsWith("/rotate") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const next = String(b.newSecret || "");
      if (!next) return Response.json({ ok: false });
      await this.ctx.storage.put("secret", next);
      const username = (await this.ctx.storage.get<string>("username")) || null;
      return Response.json({ ok: true, username });
    }

    if (path.endsWith("/me")) {
      const name = (await this.ctx.storage.get<string>("name")) || "";
      const friends = (await this.ctx.storage.get<any[]>("friends")) || [];
      const map = await this.ctx.storage.list<any>({ prefix: "round:" });
      const rounds: any[] = []; for (const [, v] of map) rounds.push(v);
      // Sandbox rounds are returned SEPARATELY so real history/stats/handicaps (which read `rounds`)
      // never include them. A sandbox history view can opt into `testRounds`.
      const tmap = await this.ctx.storage.list<any>({ prefix: "troom:" });
      const testRounds: any[] = []; for (const [, v] of tmap) testRounds.push(v);
      const cups = (await this.ctx.storage.get<any[]>("cups")) || [];
      const username = (await this.ctx.storage.get<string>("username")) || null;
      const orgs = ((await this.ctx.storage.get<any[]>("orgs")) || []).map((o) => (o && o.orgId === "gss-test-club" && o.name === "GSS Test Golf Club" ? { ...o, name: "GS2 Test Golf Club" } : o)); // P12 §4 display name
      // Package A — the golfer's entered handicap SEED (their current GHIN/index as a starting reference),
      // kept distinct from the evolving unofficial GSS estimate derived from eligible rounds.
      const hcpSeed = (await this.ctx.storage.get<any>("hcpSeed")) || null;
      // P12 §5 — deletions follow the account: every device learns which rounds were deleted (so a copy still held
      // on another device is removed there instead of lingering), and a round deleted in the last 30 days can be
      // restored from any device. After 30 days the kept copy is dropped; the tombstone stays.
      const tombMap = await this.ctx.storage.list<any>({ prefix: "tomb:" });
      const tombs: string[] = []; const deleted: any[] = []; const nowT = Date.now();
      for (const [k, v] of tombMap) {
        const code = k.slice(5); tombs.push(code);
        if (v && v.rec) { if (nowT - (Number(v.ts) || 0) > 30 * 86400000) await this.ctx.storage.put(k, { ts: v.ts, ...(v.gen != null ? { gen: v.gen } : {}) }); else if (v.rec.env !== "test") deleted.push({ code, ts: v.ts, gen: v.gen ?? null, rec: v.rec }); }
      }
      // B3 — cross-device golfer preferences: favorite/recent courses, default formats, handicap mode, recent
      // playing partners. A convenience blob the golfer owns; never authoritative scoring data.
      const prefs = (await this.ctx.storage.get<any>("prefs")) || null;
      const leagues = (await this.ctx.storage.get<any[]>("leagues")) || []; // GAP-4b
      return Response.json({ ok: true, name, friends, rounds, testRounds, cups, leagues, username, orgs, hcpSeed, prefs, tombs, deleted });
    }

    // B3 — store the golfer's cross-device preferences. The client sends the full merged blob (it reconciles
    // local + remote before pushing); the server validates shape and caps sizes. Never fabricates courses.
    if (path.endsWith("/prefs") && request.method === "PUT") {
      const b = await request.json<any>().catch(() => ({}));
      if (!b || typeof b !== "object") return Response.json({ ok: false, error: "bad-prefs" });
      const prev = (await this.ctx.storage.get<any>("prefs")) || {};
      const next: any = { ...prev };
      if (Array.isArray(b.courses)) {
        next.courses = b.courses.slice(0, 80).map((c: any) => ({
          id: String(c.id || "").slice(0, 200), name: String(c.name || "").slice(0, 120),
          where: String(c.where || "").slice(0, 120),
          lat: typeof c.lat === "number" ? c.lat : null, lng: typeof c.lng === "number" ? c.lng : null,
          fav: !!c.fav, favAt: Number(c.favAt) || 0, played: Number(c.played) || 0,
        })).filter((c: any) => c.id && c.name);
      }
      // B5 — My Bag: validate/cap club records. Distances are golfer-entered; the server never invents them.
      if (Array.isArray(b.bag)) {
        const clubTypes = ["driver", "wood", "hybrid", "iron", "wedge", "putter", "custom"];
        next.bag = b.bag.slice(0, 60).map((c: any) => ({
          id: String(c.id || "").slice(0, 40),
          type: clubTypes.includes(c.type) ? c.type : "custom",
          name: String(c.name || "").slice(0, 40),
          loft: c.loft == null ? null : (Number(c.loft) || null),
          brand: c.brand ? String(c.brand).slice(0, 40) : undefined,
          model: c.model ? String(c.model).slice(0, 40) : undefined,
          carry: c.carry == null ? null : (Number(c.carry) || null),
          total: c.total == null ? null : (Number(c.total) || null),
          carryEst: c.carryEst === true || undefined,  // P13: a starter estimate, not a distance the golfer entered
          fromShots: c.fromShots === true || undefined, // P16-B: taken from their tracked shots, by their own tap
          kept: Number(c.kept) || undefined,            // P16-B: the tracked distance they looked at and did not want
          order: Number(c.order) || 0,
          orderAt: Number(c.orderAt) || undefined,   // the order's own merge clock (bag.ts mergeBags)
          updatedAt: Number(c.updatedAt) || 0,
          removedAt: c.removedAt == null ? undefined : (Number(c.removedAt) || undefined),
        })).filter((c: any) => c.id && c.name);
      }
      if (b.formats && typeof b.formats === "object") next.formats = b.formats;
      if (typeof b.hcpMode === "string") next.hcpMode = b.hcpMode.slice(0, 16);
      if (Array.isArray(b.recentPlayers)) next.recentPlayers = b.recentPlayers.slice(0, 16).map((p: any) => ({ name: String(p.name || "").slice(0, 40), hcp: p.hcp, ...(p.acctId ? { acctId: String(p.acctId).slice(0, 64) } : {}) })).filter((p: any) => p.name);
      next.updatedAt = Date.now();
      await this.ctx.storage.put("prefs", next);
      return Response.json({ ok: true, prefs: next });
    }

    // Package A — store/update the entered handicap seed with its date + provenance. Never fabricates
    // rounds or differentials; it is a reference the golfer entered.
    if (path.endsWith("/hcp") && request.method === "PUT") {
      const b = await request.json<any>().catch(() => ({}));
      // B-05 — STRICT validation: null/undefined/empty must NOT coerce to 0 (Number(null)===0). Accept only a
      // finite number (or a non-empty numeric string) in range.
      const raw = b == null ? undefined : b.index;
      if (raw == null || (typeof raw !== "number" && typeof raw !== "string") || (typeof raw === "string" && raw.trim() === "")) return Response.json({ ok: false, error: "bad-index" });
      const idx = Number(raw);
      if (!Number.isFinite(idx) || idx < -10 || idx > 54) return Response.json({ ok: false, error: "bad-index" });
      // The server stamps the authoritative date/provenance AND a DURABLE, monotonic revision. The counter
      // (`hcpSeedRev`) lives independently of the seed, so deleting the seed never resets it — a later PUT can
      // never reuse an earlier revision. Allocation + seed write run in one storage transaction so the
      // read-modify-write of the counter can't interleave with a concurrent compare-and-delete. (Deliveries to
      // a single Durable Object are already serialized; the transaction makes the invariant explicit.)
      const seed = await this.ctx.storage.transaction(async (txn) => {
        // MIGRATION-SAFE init: seed the counter from the MAX of the persisted counter and any existing seed's
        // revision, so an account that already has a rev'd seed but no persisted counter (or a counter behind
        // the seed) can never reissue a revision the seed already used.
        const storedCounter = (await txn.get<number>("hcpSeedRev")) || 0;
        const existing = (await txn.get<any>("hcpSeed")) || null;
        const existingRev = existing && typeof existing.rev === "number" ? existing.rev : 0;
        const counter = Math.max(storedCounter, existingRev) + 1;
        await txn.put("hcpSeedRev", counter);
        const s = { index: Math.round(idx * 10) / 10, enteredAt: Date.now(), source: "entered", rev: counter };
        await txn.put("hcpSeed", s);
        return s;
      });
      return Response.json({ ok: true, hcpSeed: seed });
    }
    // Explicit starting-index REMOVAL, guarded by the authoritative revision. The client sends ?rev=<n> = the
    // revision it intends to delete; we delete ONLY if it matches the stored revision. If a NEWER seed has
    // replaced it (higher rev, re-entered elsewhere) we refuse with 409 and return the current seed so the
    // client reconciles instead of wiping a newer value — a delayed/stale DELETE can't remove a newer seed.
    // LEGACY SAFETY: a seed that CARRIES a rev requires a matching rev to delete; a missing or malformed rev is
    // refused (so a delayed legacy, no-rev request can't bypass revision protection). Only a legacy seed with
    // NO rev accepts an unconditional (no-rev) delete. The check + delete run in one transaction.
    if (path.endsWith("/hcp") && request.method === "DELETE") {
      const revParam = url.searchParams.get("rev");
      const wantRev = (revParam != null && revParam.trim() !== "") ? Number(revParam) : null;
      const outcome = await this.ctx.storage.transaction(async (txn) => {
        const existing = (await txn.get<any>("hcpSeed")) || null;
        if (!existing) return { ok: true as const, hcpSeed: null };
        if (typeof existing.rev === "number") {
          if (wantRev == null || !Number.isFinite(wantRev) || existing.rev !== wantRev) return { ok: false as const, hcpSeed: existing };
        }
        await txn.delete("hcpSeed");
        return { ok: true as const, hcpSeed: null };
      });
      if (!outcome.ok) return Response.json({ ok: false, error: "stale-rev", hcpSeed: outcome.hcpSeed }, { status: 409 });
      return Response.json({ ok: true, hcpSeed: outcome.hcpSeed });
    }

    // GAP-4b — the account's own list of leagues ({ code, name, ts } only: never a roster credential). A new device
    // reads it and re-attaches through the league's own account check (POST /api/league/:code/join attachOnly).
    if (path.endsWith("/leagues") && request.method === "GET") return Response.json({ ok: true, leagues: (await this.ctx.storage.get<any[]>("leagues")) || [] });
    if (path.endsWith("/league") && request.method === "PUT") {
      const b = await request.json<any>().catch(() => ({}));
      const code = String(b?.code || "").toUpperCase();
      if (!/^[A-Z0-9]{4,8}$/.test(code)) return Response.json({ ok: false, error: "bad-code" }, { status: 400 });
      const all = (await this.ctx.storage.get<any[]>("leagues")) || [], list = all.filter((c) => c.code !== code);
      list.unshift({ code, name: String(b.name || "League").slice(0, 60), ts: Date.now(), ...(all.some((c) => c.code === code && c.archived) ? { archived: true } : {}) }); // P15: a sync does not un-archive
      await this.ctx.storage.put("leagues", list.slice(0, 60));
      return Response.json({ ok: true });
    }
    if (path.endsWith("/league") && request.method === "DELETE") {
      const b = await request.json<any>().catch(() => ({}));
      const code = String(b?.code || "").toUpperCase();
      await this.ctx.storage.put("leagues", ((await this.ctx.storage.get<any[]>("leagues")) || []).filter((c) => c.code !== code));
      return Response.json({ ok: true });
    }
    // GAP-4g — the golfer's deletion REQUEST. Recording or withdrawing it changes nothing else in this object.
    if (path.endsWith("/delreq")) {
      if (request.method === "GET") return Response.json({ ok: true, request: (await this.ctx.storage.get<any>("delreq")) || null, log: (await this.ctx.storage.get<any[]>("acctlog")) || [] });
      if (request.method === "POST") { const b = await request.json<any>().catch(() => ({})); const rec = { id: String(b.id || ""), at: Date.now(), status: "requested", reason: String(b.reason || "").slice(0, 300) }; await this.ctx.storage.put("delreq", rec); return Response.json({ ok: true, request: rec }); }
      if (request.method === "DELETE") { await this.ctx.storage.delete("delreq"); return Response.json({ ok: true, request: null }); }
    }

    if (path.endsWith("/cup") && request.method === "PUT") {
      const b = await request.json<any>().catch(() => ({}));
      if (!b || !b.code) return Response.json({ ok: false });
      const all = (await this.ctx.storage.get<any[]>("cups")) || [], list = all.filter((c) => c.code !== b.code);
      list.unshift({ code: String(b.code), name: String(b.name || "Ryder Cup").slice(0, 60), ts: Date.now(), ...(all.some((c) => c.code === b.code && c.archived) ? { archived: true } : {}) });
      await this.ctx.storage.put("cups", list.slice(0, 60));
      return Response.json({ ok: true });
    }
    if (path.endsWith("/cup") && request.method === "DELETE") {
      const b = await request.json<any>().catch(() => ({}));
      const list = ((await this.ctx.storage.get<any[]>("cups")) || []).filter((c) => c.code !== b.code);
      await this.ctx.storage.put("cups", list);
      return Response.json({ ok: true });
    }

    // Convenience index of orgs this account belongs to — for "which orgs am I in" UI only. This is
    // NEVER an authorization source; the Organization DO is authoritative for membership and roles.
    if (path.endsWith("/orgs") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const list = (await this.ctx.storage.get<any[]>("orgs")) || [];
      if (b.add && b.add.orgId) {
        const next = list.filter((o) => o.orgId !== b.add.orgId);
        next.unshift({ orgId: String(b.add.orgId), name: String(b.add.name || "").slice(0, 80), role: String(b.add.role || "") });
        await this.ctx.storage.put("orgs", next.slice(0, 100));
      } else if (b.removeId) {
        await this.ctx.storage.put("orgs", list.filter((o) => o.orgId !== b.removeId));
      } else if (b.setRole && b.setRole.orgId) { // the role shown beside a club the account already lists (in place: the order is kept)
        await this.ctx.storage.put("orgs", list.map((o) => (o.orgId === b.setRole.orgId ? { ...o, role: String(b.setRole.role || "").slice(0, 20) } : o)));
      }
      return Response.json({ ok: true, orgs: (await this.ctx.storage.get<any[]>("orgs")) || [] });
    }

    if (path.endsWith("/shots")) return shotsDO(this.ctx.storage, request, url); // P16-B1: the golfer's own tracked shots

    if (path.endsWith("/round") && request.method === "PUT") {
      const snap = await request.json<any>().catch(() => null);
      if (!snap || !snap.code) return Response.json({ ok: false });
      // Sandbox rounds (env=test, set authoritatively by the Worker) live in a separate "troom:"
      // namespace that real history/stats/handicaps never read. Keep the two namespaces mutually exclusive.
      const code = String(snap.code);
      const isTest = snap.env === "test";
      const ns = (isTest ? "troom:" : "round:") + code;
      const other = (isTest ? "round:" : "troom:") + code;
      const restore = snap.restore === true;
      const restoreGen = snap.restoreGen == null ? null : Number(snap.restoreGen);
      delete snap.restore; delete snap.restoreGen;               // control flags, never stored as data
      // C-3 — durable deletion with EXPLICIT restoration. A tombstone blocks EVERY ordinary upload of this
      // code (a newer client savedAt is NOT proof of intentional restoration — it may be a stale-device
      // replay). Only an explicit restore (restore:true, a deliberate user action) clears the tombstone.
      const tomb = await this.ctx.storage.get<any>("tomb:" + code);
      if (tomb && !restore) return Response.json({ ok: false, error: "deleted" });
      // P12R §6 — a restore undoes ONE specific deletion. Every deletion of a round gets the next generation number,
      // kept on this server; a restore must name the generation it is undoing. So a restore that was sent before a
      // later deletion (a delayed request, a stale device, a retry) can never override that later deletion. The 30-day
      // window is measured from the deletion on this server's clock and is not extended by repeated requests.
      if (tomb && restore) {
        if (tomb.gen != null && restoreGen !== Number(tomb.gen)) return Response.json({ ok: false, error: "stale-restore" });
        if (Date.now() - (Number(tomb.ts) || 0) > 30 * 86400000) return Response.json({ ok: false, error: "restore-expired" });
      }
      // B-02 — authority + ordering at the persistence boundary: never let an older/weaker snapshot overwrite
      // a newer/stronger one. (Atomic within this single-threaded DO.)
      const existing = (await this.ctx.storage.get<any>(ns)) || (await this.ctx.storage.get<any>(other));
      // WS-SV — a client-authored record (historical entry / import; the Worker sets x-sv-validate only when no live
      // round validated its edits) may not introduce putts above strokes. Refused with the holes to fix; a cell that
      // is identical in the stored copy is grandfathered (kept, flagged by the client, excluded from stats).
      if (request.headers.get("x-sv-validate") === "1") {
        const bad = svNewlyInvalid(snap, existing);
        if (bad.length) return Response.json({ ok: false, error: "stats-invalid", reason: "putts-exceed", cells: bad }, { status: 422 });
      }
      // A simulator round carried on by two phones: each hole's later entry is kept, whichever copy arrives last.
      if (existing?.sim && snap.sim && !tomb) {
        const later = shouldReplace(existing, snap), m: any = mergeSim(later ? snap : existing, later ? existing : snap);
        if (m === existing) return Response.json({ ok: true, kept: true });
        await this.ctx.storage.delete(other); await this.ctx.storage.put(ns, m);
        return Response.json({ ok: true });
      }
      if (existing && !shouldReplace(existing, snap)) return Response.json({ ok: true, kept: true });
      // STATS9 — a finished self-scored round stays finished: a newer client snapshot taken before End round (another
      // device viewing the live round) keeps its content but inherits the stored endedAt (client tier only).
      if (existing && existing.endedAt && !snap.endedAt && authTier(existing) === 0 && authTier(snap) === 0) snap.endedAt = existing.endedAt;
      // P12 §5 — a corrected play date stays corrected: a newer client snapshot written by a device that has not
      // seen the correction (the live-round writer rebuilds the record) inherits the stored playedAt.
      if (existing && existing.playedAt && snap.playedAt == null && authTier(existing) === 0 && authTier(snap) === 0) snap.playedAt = existing.playedAt;
      await this.ctx.storage.delete(other);
      await this.ctx.storage.put(ns, snap);
      if (tomb) await this.ctx.storage.delete("tomb:" + code);   // explicit restore consumes the tombstone
      if (tomb) await shotsMoved(this.ctx.storage, code); // P16-B1: ...and its shots count again
      return Response.json({ ok: true, restored: restore && !!tomb });
    }

    if (path.endsWith("/round") && request.method === "DELETE") {
      const b = await request.json<any>().catch(() => ({}));
      if (b && b.code) {
        const code = String(b.code);
        // C-3 — a DELAYED delete retry cannot remove a subsequently AUTHORIZED restoration. The client sends
        // the savedAt it is deleting (`basis`); if the live record is NEWER than that basis, it was restored
        // or re-saved after this device's view, so the stale delete is ignored (no-op). A first delete has
        // basis === the live savedAt (not newer), so it proceeds.
        const basis = b.basis == null ? null : Number(b.basis);
        const live = (await this.ctx.storage.get<any>("round:" + code)) || (await this.ctx.storage.get<any>("troom:" + code));
        if (live && basis != null && Number.isFinite(basis) && (live.savedAt || 0) > basis) return Response.json({ ok: true, ignored: "stale-delete" });
        // B-02/B-04 — durable tombstone so a delayed upload can't resurrect a deleted round.
        // P12 §5 — recoverable: the deleted record rides in its tombstone for 30 days (see /me), so Restore works
        // from any device. A repeated delete never loses the copy an earlier delete kept.
        const prevTomb = await this.ctx.storage.get<any>("tomb:" + code);
        // P12R §6 — a repeat of a delete that already happened (nothing live) changes nothing: same generation, same
        // clock, so the recovery window cannot be stretched by resending it. A delete of a LIVE record is a new deletion.
        if (prevTomb && !live) return Response.json({ ok: true, gen: prevTomb.gen ?? null, ts: prevTomb.ts, repeat: true });
        const gen = (Number(await this.ctx.storage.get<number>("delgen:" + code)) || Number(prevTomb?.gen) || 0) + 1;
        await this.ctx.storage.put("delgen:" + code, gen);
        const ts = Date.now();
        await this.ctx.storage.put("tomb:" + code, { ts, gen, ...(live ? { rec: live } : {}) });
        await this.ctx.storage.delete("round:" + code);
        await this.ctx.storage.delete("troom:" + code);
        await shotsMoved(this.ctx.storage, code); // P16-B1: its shots stop counting with it
        return Response.json({ ok: true, gen, ts });
      }
      return Response.json({ ok: true });
    }

    if (path.endsWith("/name") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      await this.ctx.storage.put("name", String(b.name || "").slice(0, 40));
      return Response.json({ ok: true });
    }

    if (path.endsWith("/friends") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const list = (await this.ctx.storage.get<any[]>("friends")) || [];
      if (b.add && b.add.id) {
        if (!list.some((f) => f.id === b.add.id)) { list.push({ id: String(b.add.id), name: String(b.add.name || "").slice(0, 40), added: Date.now() }); await this.ctx.storage.put("friends", list); }
      } else if (b.removeId) {
        const next = list.filter((f) => f.id !== b.removeId); await this.ctx.storage.put("friends", next);
      }
      return Response.json({ ok: true, friends: (await this.ctx.storage.get<any[]>("friends")) || [] });
    }

    return new Response("Not found", { status: 404 });
  }
}
