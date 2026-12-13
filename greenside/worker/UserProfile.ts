/// <reference types="@cloudflare/workers-types" />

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
      return Response.json({ ok: true, name, friends, rounds, testRounds, cups, username, orgs, hcpSeed });
    }

    // Package A — store/update the entered handicap seed with its date + provenance. Never fabricates
    // rounds or differentials; it is a reference the golfer entered.
    if (path.endsWith("/hcp") && request.method === "PUT") {
      const b = await request.json<any>().catch(() => ({}));
      const idx = Number(b?.index);
      if (!isFinite(idx) || idx < -10 || idx > 54) return Response.json({ ok: false, error: "bad-index" });
      const seed = { index: Math.round(idx * 10) / 10, enteredAt: Date.now(), source: "entered" };
      await this.ctx.storage.put("hcpSeed", seed);
      return Response.json({ ok: true, hcpSeed: seed });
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
      // namespace that real history/stats/handicaps never read. Keep the two namespaces mutually
      // exclusive so a code can't sit in both.
      const code = String(snap.code);
      const isTest = snap.env === "test";
      await this.ctx.storage.delete((isTest ? "round:" : "troom:") + code);
      await this.ctx.storage.put((isTest ? "troom:" : "round:") + code, snap);
      return Response.json({ ok: true });
    }

    if (path.endsWith("/round") && request.method === "DELETE") {
      const b = await request.json<any>().catch(() => ({}));
      if (b && b.code) { await this.ctx.storage.delete("round:" + String(b.code)); await this.ctx.storage.delete("troom:" + String(b.code)); }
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
