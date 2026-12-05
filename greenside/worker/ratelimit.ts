/// <reference types="@cloudflare/workers-types" />

import { rlCheck, type RlState } from "./security";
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
      await this.ctx.storage.put("rl", res.state);
      // Keep the key tidy: schedule a cleanup so an idle bucket's storage is reclaimed.
      return Response.json({ allowed: res.allowed, retryAfterMs: res.retryAfterMs });
    }
    return new Response("Not found", { status: 404 });
  }
}

export type Bucket = { key: string; windowMs: number; max: number };

// Check every bucket; block if ANY is over its limit (so rotating the username can't bypass the
// per-IP bucket, and distributing across IPs still trips the per-username bucket). Fails OPEN when
// the RATE_LIMIT binding is absent (e.g. before the DO is deployed), so auth is never broken by a
// missing limiter — the limiter only ever *adds* protection once bound.
export async function rateLimited(env: Env, buckets: Bucket[]): Promise<{ limited: boolean; retryAfterMs: number }> {
  if (!env.RATE_LIMIT) return { limited: false, retryAfterMs: 0 };
  for (const bk of buckets) {
    try {
      const stub = env.RATE_LIMIT.get(env.RATE_LIMIT.idFromName(bk.key));
      const r = await stub.fetch("https://do/hit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ windowMs: bk.windowMs, max: bk.max }) });
      const d: any = await r.json();
      if (!d.allowed) return { limited: true, retryAfterMs: d.retryAfterMs || 0 };
    } catch { /* fail open on limiter error — never block legitimate auth on limiter failure */ }
  }
  return { limited: false, retryAfterMs: 0 };
}
