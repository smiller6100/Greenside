// P12R3 — who may touch the GS2 Test Golf Club, decided in ONE place and used by both the Worker and the round object.
//
// Every answer here FAILS CLOSED: a thrown fetch, a non-200 status, a body that is not JSON, a missing field or a field
// of the wrong type all mean "not eligible" / "not verified". Nothing is cached in this module; callers that cache
// (the round object, for open sockets only) say so where they do it.
import { SANDBOX_ORG_ID } from "./sandboxCourse.ts";

type Ns = { get(id: any): { fetch(input: string, init?: any): Promise<Response> }; idFromName(name: string): any };
export type SandboxEnv = { USER_PROFILE: Ns; ORG?: Ns; PLATFORM_OWNERS?: string };

const ROLES = ["owner", "admin", "manager", "proshop", "starter", "ranger", "superintendent", "viewer"];
const ID_OK = /^[A-Za-z0-9_-]{4,80}$/;

/** The account id + secret pair is the account's own (checked by the account's object). */
export async function accountVerified(env: SandboxEnv, id: unknown, secret: unknown): Promise<boolean> {
  if (typeof id !== "string" || typeof secret !== "string" || !ID_OK.test(id) || !secret) return false;
  try {
    const r = await env.USER_PROFILE.get(env.USER_PROFILE.idFromName(id)).fetch("https://do/auth", { headers: { "x-secret": secret } });
    if (r.status !== 200) return false;
    const d: any = await r.json().catch(() => null);
    return !!d && d.ok === true;
  } catch { return false; }
}

/** A platform owner, or a current member of the sandbox organization. Asked fresh every time. */
export async function sandboxEligibleId(env: SandboxEnv, accountId: unknown): Promise<boolean> {
  if (typeof accountId !== "string" || !ID_OK.test(accountId)) return false;
  const owners = String(env.PLATFORM_OWNERS || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (owners.includes(accountId)) return true;
  if (!env.ORG) return false;
  try {
    const r = await env.ORG.get(env.ORG.idFromName(SANDBOX_ORG_ID)).fetch(`https://do/meta?accountId=${encodeURIComponent(accountId)}`);
    if (r.status !== 200) return false;
    const m: any = await r.json().catch(() => null);
    return !!m && typeof m === "object" && m.ok === true && m.env === "test" && typeof m.role === "string" && ROLES.includes(m.role);
  } catch { return false; }
}

/** P12R3 (review, SB5) — a round-object namespace whose INTERNAL calls ("https://do/...") are retried once with the
 *  internal marker when a test-course round refuses them (403 sandbox-auth, sandbox:true) AND `eligible()` says the
 *  party this code is acting for may read test-course rounds. The refusal happens before the round processes anything,
 *  so the retry never repeats an effect. Everything else (external forwards, other answers) passes through untouched. */
export function sbxScopedNs<T extends object>(ns: T, eligible: () => Promise<boolean>): T {
  const wrapStub = (stub: any) => new Proxy(stub, { get(t, prop) {
    if (prop !== "fetch") { const v = t[prop]; return typeof v === "function" ? v.bind(t) : v; }
    return async (input: any, init?: any) => {
      const isReq = typeof input === "object" && input !== null && typeof input.url === "string" && typeof input.clone === "function";
      const url = isReq ? input.url : String(input);
      if (!url.startsWith("https://do/")) return t.fetch(input, init);
      const again = isReq ? input.clone() : null;
      const r: Response = await t.fetch(input, init);
      if (r.status !== 403) return r;
      let j: any = null; try { j = await r.clone().json(); } catch { j = null; }
      if (!j || j.error !== "sandbox-auth" || j.sandbox !== true) return r;
      let okNow = false; try { okNow = (await eligible()) === true; } catch { okNow = false; }
      if (!okNow) return r;
      const h = new Headers(isReq ? again.headers : (init && init.headers) || undefined); if (init && init.headers && isReq) new Headers(init.headers).forEach((v, k) => h.set(k, v));
      h.set("x-sbx-internal", "1");
      return isReq ? t.fetch(new Request(again, { ...(init || {}), headers: h })) : t.fetch(input, { ...(init || {}), headers: h });
    };
  } });
  return new Proxy(ns as any, { get(t, prop) { const v = t[prop]; if (prop === "get") return (...a: any[]) => wrapStub(t.get(...a)); return typeof v === "function" ? v.bind(t) : v; } }) as T;
}
