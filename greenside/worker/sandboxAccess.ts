// P12R3 — who may touch the GS2 Test Golf Club, decided in ONE place and used by both the Worker and the round object.
//
// Every answer here FAILS CLOSED: a thrown fetch, a non-200 status, a body that is not JSON, a missing field or a field
// of the wrong type all mean "not eligible" / "not verified". Nothing is cached in this module; callers that cache
// (the round object, for open sockets only) say so where they do it.
import { SANDBOX_ORG_ID } from "./sandboxCourse";

type Ns = { get(id: any): { fetch(input: string, init?: any): Promise<Response> }; idFromName(name: string): any };
export type SandboxEnv = { USER_PROFILE: Ns; ORG?: Ns; PLATFORM_OWNERS?: string };

const ROLES = ["owner", "admin", "manager", "proshop", "viewer"];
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
