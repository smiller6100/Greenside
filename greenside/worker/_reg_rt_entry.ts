/// <reference types="@cloudflare/workers-types" />
// TEST-ONLY runtime entry for the A.2 registration engine. Not referenced by index.ts or
// wrangler.jsonc, so it is never deployed. It drives RegStore inside a real SQLite-backed DO (same
// storage primitives as GolfRound: ctx.storage.sql + the KV API), exercising real transactionSync,
// input-gate concurrency and crypto via workerd. Hashes are computed server-side from RAW client
// inputs, mirroring exactly what the A.2b Worker will do.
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
      case "signup.rotate": return Response.json(await this.store.rotateSignupSecret(a.adminKey, a.orgId, a.code));
      case "signup.derive": return Response.json(await this.store.deriveCurrentSecret(a.adminKey, a.orgId, a.code));
      case "signup.disable": return Response.json(this.store.disableSignup());
      case "audit": return Response.json({ rows: this.store.auditLog(a.limit || 20) });
      case "signup.verify": return Response.json({ ok: await this.store.verifySignupSecret(String(a.secret || "")) });
      case "recover": { const regId = this.store.findByMgmt(await sha256Hex(String(a.mgmtSecret || ""))); return Response.json({ ok: !!regId, regId, registration: regId ? this.store.getRegistration(regId) : null }); }
      case "create": {
        const idemKeyHash = await sha256Hex(String(a.idemKey));
        const payloadHash = await sha256Hex(normalizePayload({ teamName: a.teamName ?? null, golfers: a.golfers, kind: a.kind ?? null }));
        const mgmtHash = await sha256Hex(String(a.mgmtSecret));
        const presentedSignupHash = a.signupSecret != null ? await sha256Hex(String(a.signupSecret)) : undefined;
        return Response.json(this.store.createRegistration({
          idemKeyHash, payloadHash, mgmtHash, teamName: a.teamName ?? null, golfers: a.golfers, kind: a.kind, now,
          isStaff: !!a.isStaff, presentedSignupHash, forceWaitlist: !!a.forceWaitlist,
        }));
      }
      case "count": return Response.json({ n: this.store.countGolfers(a.status) });
      case "counts": return Response.json(this.store.counts());
      case "list": return Response.json(this.store.listRegistrations({ limit: a.limit, offset: a.offset, search: a.search, status: a.status, includeContact: a.includeContact !== false }));
      case "updateTeam": return Response.json({ ok: this.store.updateTeamName(a.regId, a.teamName ?? null) });
      case "updateGolfer": return Response.json({ ok: this.store.updateGolfer(a.golferId, a.patch || {}) });
      case "addGolfer": return Response.json(this.store.addGolfer(a.regId, { name: a.name, email: a.email ?? null, phone: a.phone ?? null }, now));
      case "removeGolfer": return Response.json(this.store.removeGolfer(a.golferId));
      case "deleteReg": return Response.json({ ok: this.store.deleteRegistration(a.regId) });
      case "checkin": return Response.json({ ok: this.store.setCheckin(a.golferId, !!a.checkedIn) });
      case "exportRows": return Response.json({ csv: this.store.exportRows(a.includeContact !== false) });
      case "auth": return Response.json({ ok: this.store.authRegistration(a.regId, await sha256Hex(String(a.mgmtSecret))) });
      case "cancel": return Response.json({ changed: this.store.cancelRegistration(a.regId) });
      case "promote": return Response.json(this.store.promoteRegistration(a.regId, { override: !!a.override, actor: a.actor, now }));
      case "promoteNext": return Response.json(this.store.promoteNext());
      case "claim.issue": return Response.json(await this.store.issueClaim(a.golferId, a.pid ?? null, now, { adminKey: a.adminKey, code: a.code, reissue: !!a.reissue }));
      case "claim.revoke": this.store.revokeClaim(a.golferId); return Response.json({ ok: true });
      case "claim.redeem": return Response.json(await this.store.redeemClaim(a.golferId, String(a.secret || ""), String(a.recovery || ""), now));
      case "claim.reissue": return Response.json(await this.store.reissueClaim(a.golferId, now, { adminKey: a.adminKey, code: a.code }));
      case "claim.info": return Response.json(this.store.claimInfo(a.golferId));
      case "claim.assigned": return Response.json({ rows: this.store.assignedClaims() });
      case "purgeContact": return Response.json({ n: this.store.purgeContact() });
      case "purgeAll": this.store.purgeAll(); return Response.json({ ok: true });
      case "sweepIdem": this.store.sweepIdem(now); return Response.json({ ok: true });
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
