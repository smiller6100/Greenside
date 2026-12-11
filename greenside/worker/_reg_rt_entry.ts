/// <reference types="@cloudflare/workers-types" />
// TEST-ONLY runtime entry for the A.2a registration engine. Not referenced by index.ts or
// wrangler.jsonc, so it is never deployed. It drives the RegStore engine inside a real SQLite-backed
// Durable Object (identical storage primitives to GolfRound: ctx.storage.sql + the KV API), exercising
// real transactionSync behavior, input-gate concurrency and crypto via workerd. The DO computes all
// hashes server-side from the RAW client inputs, mirroring exactly what the A.2b Worker will do, so the
// full server-side flow (hashing, idempotency, capacity) is under test — not a mock.
import { RegStore, sha256Hex, normalizePayload } from "./registration";

export class RegTestDO implements DurableObject {
  store: RegStore;
  constructor(private ctx: DurableObjectState, private env: any) {
    this.store = new RegStore(ctx.storage);
    this.store.init();
  }
  async fetch(req: Request): Promise<Response> {
    const { op, args } = await req.json<any>();
    const a = args || {};
    const now = a.now != null ? Number(a.now) : Date.now();
    switch (op) {
      case "config.get": return Response.json(this.store.getConfig());
      case "config.set": return Response.json(this.store.setConfig(a.patch || {}));
      case "signup.rotate": return Response.json({ secret: await this.store.rotateSignupSecret() });
      case "signup.verify": return Response.json({ ok: await this.store.verifySignupSecret(String(a.secret || "")) });
      case "create": {
        const idemKeyHash = await sha256Hex(String(a.idemKey));
        const payloadHash = await sha256Hex(normalizePayload({ teamName: a.teamName ?? null, golfers: a.golfers }));
        const mgmtHash = await sha256Hex(String(a.mgmtSecret));
        return Response.json(this.store.createRegistration({
          idemKeyHash, payloadHash, mgmtHash,
          teamName: a.teamName ?? null, golfers: a.golfers, now, forceWaitlist: !!a.forceWaitlist,
        }));
      }
      case "count": return Response.json({ n: this.store.countGolfers(a.status) });
      case "list": return Response.json(this.store.listRegistrations({ limit: a.limit, afterCreatedAt: a.afterCreatedAt, afterId: a.afterId }));
      case "auth": return Response.json({ ok: this.store.authRegistration(a.regId, await sha256Hex(String(a.mgmtSecret))) });
      case "cancel": return Response.json({ changed: this.store.cancelRegistration(a.regId) });
      case "claim.issue": return Response.json({ secret: await this.store.issueClaim(a.golferId, a.pid ?? null, now) });
      case "claim.revoke": this.store.revokeClaim(a.golferId); return Response.json({ ok: true });
      case "claim.redeem": return Response.json(await this.store.redeemClaim(a.golferId, String(a.secret || ""), now));
      case "purgeContact": return Response.json({ n: this.store.purgeContact() });
      case "purgeAll": this.store.purgeAll(); return Response.json({ ok: true });
      case "sweepIdem": this.store.sweepIdem(now); return Response.json({ ok: true });
      // KV + SQL coexistence in ONE SQLite-backed DO (Condition 4): write the scoring-style KV `state`
      // and read it back alongside SQL registration rows.
      case "kv.set": await this.ctx.storage.put("state", a.state); return Response.json({ ok: true });
      case "kv.get": return Response.json({ state: (await this.ctx.storage.get("state")) ?? null, golfers: this.store.countGolfers() });
      default: return Response.json({ error: "unknown_op" }, { status: 400 });
    }
  }
}

export default {
  async fetch(req: Request, env: any): Promise<Response> {
    const url = new URL(req.url);
    const name = url.pathname.split("/").filter(Boolean)[0] || "E";
    const stub = env.REG.get(env.REG.idFromName(name));
    return stub.fetch(req);
  },
};
