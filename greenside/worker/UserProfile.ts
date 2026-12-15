/// <reference types="@cloudflare/workers-types" />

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

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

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

    // Friend card: name + recent round summaries. Readable by anyone holding the account id (a
    // random capability shared only as a friend code); no secret required. The Worker only forwards
    // this for an account id the caller has added as a friend.
    if (path.endsWith("/card")) {
      const name = (await this.ctx.storage.get<string>("name")) || "";
      const map = await this.ctx.storage.list<any>({ prefix: "round:" });
      const rounds: any[] = []; for (const [, v] of map) rounds.push(v);
      rounds.sort((a, b) => (b.endedAt || b.savedAt || 0) - (a.endedAt || a.savedAt || 0));
      return Response.json({ ok: true, name, rounds: rounds.slice(0, 10) });
    }

    // Minimal identity: just the golf display name. Used by the player-picker username lookup so it never
    // has to read the full card (rounds/history) merely to show a name.
    if (path.endsWith("/ident")) {
      const name = (await this.ctx.storage.get<string>("name")) || "";
      return Response.json({ ok: true, name });
    }

    // Worker-internal: return the authoritative secret. Used by the Worker to (a) reconcile a stale
    // AccountCred secret cache on login so a half-finished rotation never hands out a dead secret, and
    // (b) drive a recovery rotation. Reachable only by the Worker (DOs are not publicly addressable) —
    // the same trust basis on which AccountCred already returns the secret to the Worker.
    if (path.endsWith("/currentsecret")) {
      const secret = (await this.ctx.storage.get<string>("secret")) || "";
      return Response.json({ ok: true, secret });
    }

    // Everything below requires the right secret.
    const secret = await this.ctx.storage.get<string>("secret");
    if (!secret || request.headers.get("x-secret") !== secret) return new Response("Unauthorized", { status: 401 });

    if (path.endsWith("/auth")) return Response.json({ ok: true });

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
      const orgs = (await this.ctx.storage.get<any[]>("orgs")) || [];
      // Package A — the golfer's entered handicap SEED (their current GHIN/index as a starting reference),
      // kept distinct from the evolving unofficial GSS estimate derived from eligible rounds.
      const hcpSeed = (await this.ctx.storage.get<any>("hcpSeed")) || null;
      // B3 — cross-device golfer preferences: favorite/recent courses, default formats, handicap mode, recent
      // playing partners. A convenience blob the golfer owns; never authoritative scoring data.
      const prefs = (await this.ctx.storage.get<any>("prefs")) || null;
      return Response.json({ ok: true, name, friends, rounds, testRounds, cups, username, orgs, hcpSeed, prefs });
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
          order: Number(c.order) || 0,
          updatedAt: Number(c.updatedAt) || 0,
          removedAt: c.removedAt == null ? undefined : (Number(c.removedAt) || undefined),
        })).filter((c: any) => c.id && c.name);
      }
      if (b.formats && typeof b.formats === "object") next.formats = b.formats;
      if (typeof b.hcpMode === "string") next.hcpMode = b.hcpMode.slice(0, 16);
      if (Array.isArray(b.recentPlayers)) next.recentPlayers = b.recentPlayers.slice(0, 16).map((p: any) => ({ name: String(p.name || "").slice(0, 40), hcp: p.hcp })).filter((p: any) => p.name);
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
      // B-05 — the server stamps the authoritative date/provenance AND a monotonic revision; the client uses
      // THESE, not local values. rev makes deletion safe against delayed requests (compare-and-delete below).
      const existing = (await this.ctx.storage.get<any>("hcpSeed")) || null;
      const seed = { index: Math.round(idx * 10) / 10, enteredAt: Date.now(), source: "entered", rev: ((existing && typeof existing.rev === "number" ? existing.rev : 0) + 1) };
      await this.ctx.storage.put("hcpSeed", seed);
      return Response.json({ ok: true, hcpSeed: seed });
    }
    // Explicit starting-index REMOVAL, guarded by the authoritative revision. The client sends ?rev=<n> = the
    // revision it intends to delete. We delete ONLY if that matches the stored revision; if a NEWER seed has
    // replaced it (higher rev, e.g. re-entered on another device), we refuse with 409 and return the current
    // seed so the client reconciles instead of wiping a newer value. A delayed/stale DELETE can't remove a
    // newer seed. No stored seed → already gone (idempotent ok).
    if (path.endsWith("/hcp") && request.method === "DELETE") {
      const existing = (await this.ctx.storage.get<any>("hcpSeed")) || null;
      if (!existing) return Response.json({ ok: true, hcpSeed: null });
      const revParam = url.searchParams.get("rev");               // absent (legacy/no-rev) -> unconditional delete
      const wantRev = revParam != null ? Number(revParam) : NaN;
      if (Number.isFinite(wantRev) && typeof existing.rev === "number" && existing.rev !== wantRev) {
        return Response.json({ ok: false, error: "stale-rev", hcpSeed: existing }, { status: 409 });
      }
      await this.ctx.storage.delete("hcpSeed");
      return Response.json({ ok: true, hcpSeed: null });
    }

    if (path.endsWith("/cup") && request.method === "PUT") {
      const b = await request.json<any>().catch(() => ({}));
      if (!b || !b.code) return Response.json({ ok: false });
      const list = ((await this.ctx.storage.get<any[]>("cups")) || []).filter((c) => c.code !== b.code);
      list.unshift({ code: String(b.code), name: String(b.name || "Ryder Cup").slice(0, 60), ts: Date.now() });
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
      }
      return Response.json({ ok: true, orgs: (await this.ctx.storage.get<any[]>("orgs")) || [] });
    }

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
      delete snap.restore;                                       // control flag, never stored as data
      // C-3 — durable deletion with EXPLICIT restoration. A tombstone blocks EVERY ordinary upload of this
      // code (a newer client savedAt is NOT proof of intentional restoration — it may be a stale-device
      // replay). Only an explicit restore (restore:true, a deliberate user action) clears the tombstone.
      const tomb = await this.ctx.storage.get<any>("tomb:" + code);
      if (tomb && !restore) return Response.json({ ok: false, error: "deleted" });
      // B-02 — authority + ordering at the persistence boundary: never let an older/weaker snapshot overwrite
      // a newer/stronger one. (Atomic within this single-threaded DO.)
      const existing = (await this.ctx.storage.get<any>(ns)) || (await this.ctx.storage.get<any>(other));
      if (existing && !shouldReplace(existing, snap)) return Response.json({ ok: true, kept: true });
      await this.ctx.storage.delete(other);
      await this.ctx.storage.put(ns, snap);
      if (tomb) await this.ctx.storage.delete("tomb:" + code);   // explicit restore consumes the tombstone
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
        await this.ctx.storage.put("tomb:" + code, { ts: Date.now() });
        await this.ctx.storage.delete("round:" + code);
        await this.ctx.storage.delete("troom:" + code);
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
