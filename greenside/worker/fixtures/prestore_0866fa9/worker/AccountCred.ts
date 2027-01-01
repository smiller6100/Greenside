/// <reference types="@cloudflare/workers-types" />

import { matchRecoveryCode } from "./security";

// One Durable Object per username (addressed by idFromName("cred:" + username-lowercased)). It holds
// the login record that maps a username + password to an existing passwordless account (its id +
// secret). Username uniqueness is guaranteed by the addressing: there is exactly one DO per name, and
// /create is a compare-and-set that refuses to overwrite an existing record. Password hashing and
// verification happen in the Worker (WebCrypto PBKDF2); this object only stores and returns the record.
// Nothing here is publicly reachable — only the Worker can address a DO — so returning the secret to
// the Worker on lookup is safe; the Worker only forwards it to the client after the password checks out.
//
// Phase 0 additions (all additive/backward-compatible):
//   • pwVer — the password-hash version, so hashes upgrade lazily on login (absent = legacy 100k).
//   • /setsecret — update the stored session-secret copy (used by credential rotation / recovery).
//   • recovery — per-account one-time recovery-code HASHES (never the codes); single-use, atomic
//     redemption here in the DO so it can't race; regenerating replaces the whole set.
type RecoveryEntry = { hash: string; used: boolean; usedOp?: string };
type CredRecord = {
  username: string;   // original-case, for display
  accountId: string;  // the passwordless account this logs into
  secret: string;     // that account's secret (the real session credential)
  pwHash: string;     // PBKDF2 hex
  pwSalt: string;     // hex
  pwVer?: string;     // hash version (absent ⇒ legacy "pbkdf2-sha256-100k")
  recovery?: RecoveryEntry[]; // one-time recovery-code hashes (personal-account recovery)
  createdAt: number;
};

export class AccountCred implements DurableObject {
  ctx: DurableObjectState;
  env: any;
  constructor(ctx: DurableObjectState, env: any) { this.ctx = ctx; this.env = env; }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const rec = await this.ctx.storage.get<CredRecord>("rec");

    // Lookup: returns the record (incl. hash + secret) to the Worker for password verification.
    if (path.endsWith("/record")) {
      return Response.json(rec ? { exists: true, ...rec } : { exists: false });
    }

    // Create: compare-and-set. Refuses if this username already has an account (uniqueness).
    if (path.endsWith("/create") && request.method === "POST") {
      if (rec) return Response.json({ ok: false, taken: true });
      const b = await request.json<any>().catch(() => null);
      if (!b || !b.username || !b.accountId || !b.secret || !b.pwHash || !b.pwSalt) return Response.json({ ok: false });
      const next: CredRecord = {
        username: String(b.username).slice(0, 20),
        accountId: String(b.accountId),
        secret: String(b.secret),
        pwHash: String(b.pwHash),
        pwSalt: String(b.pwSalt),
        pwVer: b.pwVer ? String(b.pwVer) : undefined,
        createdAt: Date.now(),
      };
      await this.ctx.storage.put("rec", next);
      return Response.json({ ok: true });
    }

    // Change password (reset / user-initiated / lazy upgrade). Only valid for an existing record, and
    // only for the same account that owns it (the Worker checks ownership, or passes admin: true for
    // an admin reset or a post-login hash upgrade). Writes the whole record in one put — atomic under
    // the DO's serialized execution, so concurrent logins can't tear it.
    if (path.endsWith("/setpw") && request.method === "POST") {
      if (!rec) return Response.json({ ok: false });
      const b = await request.json<any>().catch(() => null);
      if (!b || !b.pwHash || !b.pwSalt) return Response.json({ ok: false });
      if (!b.admin && b.accountId !== rec.accountId) return Response.json({ ok: false });
      rec.pwHash = String(b.pwHash); rec.pwSalt = String(b.pwSalt);
      if (b.pwVer) rec.pwVer = String(b.pwVer);
      await this.ctx.storage.put("rec", rec);
      return Response.json({ ok: true });
    }

    // Update the stored session-secret copy (credential rotation / recovery). Worker-driven and
    // idempotent: setting the same secret twice is harmless. Only the owning account (or admin) may.
    if (path.endsWith("/setsecret") && request.method === "POST") {
      if (!rec) return Response.json({ ok: false });
      const b = await request.json<any>().catch(() => null);
      if (!b || !b.secret) return Response.json({ ok: false });
      if (!b.admin && b.accountId !== rec.accountId) return Response.json({ ok: false });
      rec.secret = String(b.secret);
      await this.ctx.storage.put("rec", rec);
      return Response.json({ ok: true });
    }

    // Replace the recovery-code set (generate / regenerate). Regenerating invalidates all previous
    // unused codes by overwriting the array. Stores HASHES only.
    if (path.endsWith("/setrecovery") && request.method === "POST") {
      if (!rec) return Response.json({ ok: false });
      const b = await request.json<any>().catch(() => null);
      if (!b || !Array.isArray(b.hashes)) return Response.json({ ok: false });
      if (!b.admin && b.accountId !== rec.accountId) return Response.json({ ok: false });
      rec.recovery = b.hashes.map((h: any) => ({ hash: String(h), used: false }));
      await this.ctx.storage.put("rec", rec);
      return Response.json({ ok: true });
    }

    // Redeem a recovery code (atomic single-use). The code IS the authorization, so no secret header;
    // the Worker rate-limits and keeps responses enumeration-safe. Matching + mark-used + password
    // replacement happen here in ONE put so two concurrent redemptions of the same code can't both win.
    //
    // Recoverable + idempotent by opId: if a lost response causes a retry, the SAME opId is recognized
    // and acknowledged without consuming a second code — so a legitimate owner can never be locked out
    // by a half-finished redemption, and a code is never irreversibly wasted. The new password is set
    // in the same write, so a compromised OLD password dies with the recovery (the Worker also rotates
    // the secret afterward, killing any old secret/sessions).
    if (path.endsWith("/redeemrecovery") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      if (!rec || !b || !b.providedHash || !b.opId || !Array.isArray(rec.recovery)) return Response.json({ ok: false });
      const opId = String(b.opId);
      if (rec.recovery.some((e) => e.usedOp === opId)) return Response.json({ ok: true, accountId: rec.accountId, resumed: true });
      const idx = matchRecoveryCode(String(b.providedHash), rec.recovery);
      if (idx < 0) return Response.json({ ok: false });
      rec.recovery[idx].used = true;
      rec.recovery[idx].usedOp = opId;
      if (b.pwHash && b.pwSalt) { rec.pwHash = String(b.pwHash); rec.pwSalt = String(b.pwSalt); if (b.pwVer) rec.pwVer = String(b.pwVer); }
      await this.ctx.storage.put("rec", rec);
      return Response.json({ ok: true, accountId: rec.accountId });
    }

    return new Response("Not found", { status: 404 });
  }
}
