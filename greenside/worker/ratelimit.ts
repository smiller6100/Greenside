/// <reference types="@cloudflare/workers-types" />

import { rlCheck, type RlState } from "./security.ts";
import type { Env } from "./GolfRound";

// One Durable Object per rate-limit bucket (addressed by idFromName(bucketKey), e.g.
// "login:user:sam" or "login:ip:1.2.3.4"). Holds a rolling log of hit timestamps; the pure
// sliding-window logic lives in security.ts (rlCheck) so it unit-tests without a DO. The window is
// rolling, so a flood only causes a brief, self-clearing throttle — never a permanent lockout.
export class RateLimit implements DurableObject {
  ctx: DurableObjectState;
  env: any;
  constructor(ctx: DurableObjectState, env: any) { this.ctx = ctx; this.env = env; }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/hit") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const windowMs = Number(b.windowMs) || 60000;
      const max = Number(b.max) || 10;
      const state = (await this.ctx.storage.get<RlState>("rl")) || undefined;
      const res = rlCheck(state, Date.now(), windowMs, max);
      // Bounded state: rlCheck trims to the window (≤ max entries). Persist window+state and set an
      // alarm so an idle bucket's storage is reclaimed rather than kept forever.
      await this.ctx.storage.put("rl", res.state);
      await this.ctx.storage.put("win", windowMs);
      await this.ctx.storage.setAlarm(Date.now() + windowMs + 1000);
      return Response.json({ allowed: res.allowed, retryAfterMs: res.retryAfterMs });
    }
    // F2 — read-only check (records nothing): is this bucket currently over its limit? Used to refuse a
    // caller that already exhausted a failure budget (e.g. wrong clubhouse display keys) before doing work.
    if (url.pathname.endsWith("/peek") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const windowMs = Number(b.windowMs) || 60000, max = Number(b.max) || 10;
      const st = await this.ctx.storage.get<RlState>("rl");
      const live = (st?.hits || []).filter((t) => t > Date.now() - windowMs);
      return Response.json({ allowed: live.length < max });
    }
    return new Response("Not found", { status: 404 });
  }

  // Reclaim idle buckets: once the window has fully elapsed with no live hits, delete the state.
  async alarm(): Promise<void> {
    const st = await this.ctx.storage.get<RlState>("rl");
    const win = (await this.ctx.storage.get<number>("win")) || 60000;
    const live = (st?.hits || []).filter((t) => t > Date.now() - win);
    if (live.length === 0) { await this.ctx.storage.deleteAll(); return; }
    await this.ctx.storage.put("rl", { hits: live });
    await this.ctx.storage.setAlarm(Date.now() + win + 1000);
  }
}

export type Bucket = { key: string; windowMs: number; max: number };
export type RlResult = { limited: boolean; retryAfterMs: number; unavailable: boolean };

// Check every bucket; block if ANY is over its limit (so rotating the username can't bypass the
// per-IP bucket, and distributing across IPs still trips the per-username bucket).
//
// `required` picks the failure mode when protection is unavailable (binding absent or the limiter DO
// errors). On commercial authentication/recovery routes, pass required:true so the route FAILS CLOSED
// (returns unavailable) rather than silently proceeding unprotected. Only local/dev or explicitly
// non-sensitive callers may fail open (required:false).
export async function rateLimited(env: Env, buckets: Bucket[], opts: { required?: boolean } = {}): Promise<RlResult> {
  const required = !!opts.required;
  if (!env.RATE_LIMIT) return { limited: required, retryAfterMs: 0, unavailable: required };
  for (const bk of buckets) {
    try {
      const stub = env.RATE_LIMIT.get(env.RATE_LIMIT.idFromName(bk.key));
      const r = await stub.fetch("https://do/hit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ windowMs: bk.windowMs, max: bk.max }) });
      const d: any = await r.json();
      if (!d.allowed) return { limited: true, retryAfterMs: d.retryAfterMs || 0, unavailable: false };
    } catch {
      // Limiter unavailable: fail closed on required routes, open otherwise.
      if (required) return { limited: true, retryAfterMs: 0, unavailable: true };
    }
  }
  return { limited: false, retryAfterMs: 0, unavailable: false };
}

// F2 — peek a bucket without recording a hit (fails open when the limiter is unavailable).
export async function rateOver(env: Env, bk: Bucket): Promise<boolean> {
  if (!env.RATE_LIMIT) return false;
  try { const d: any = await (await env.RATE_LIMIT.get(env.RATE_LIMIT.idFromName(bk.key)).fetch("https://do/peek", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ windowMs: bk.windowMs, max: bk.max }) })).json(); return !d.allowed; } catch { return false; }
}
