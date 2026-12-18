/// <reference types="@cloudflare/workers-types" />
// CUP9 — clubhouse display revocation for the live tournament sockets. When the club rotates or disables its display
// key, every open display socket of that club that holds another key is closed on each of the club's tournaments (the
// sockets live on the tournaments' own objects, worker/spectHub.ts kind "tv"). Sockets also expire after 30 minutes
// and reconnect through the Worker, which re-checks the key, so a missed push still ends within that window.
import type { Env } from "./GolfRound";

export async function tvRevokeAll(env: Env, orgId: string, actorId: string, keep: string | null): Promise<number> {
  if (!env.ORG) return 0;
  try {
    const view: any = await (await env.ORG.get(env.ORG.idFromName(orgId)).fetch("https://do/get", { headers: { "x-actor": actorId } })).json();
    const codes = [...new Set<string>((view?.events || []).filter((e: any) => e.type === "tournament").map((e: any) => String(e.code).toUpperCase()))].slice(0, 40);
    const rs = await Promise.all(codes.map(async (c) => {
      const r: any = await (await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(c)).fetch("https://do/spect/tv-revoke", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ org: orgId, keep }) })).json().catch(() => ({}));
      return Number(r?.closed) || 0;
    }));
    return rs.reduce((a, b) => a + b, 0);
  } catch { return 0; }
}
