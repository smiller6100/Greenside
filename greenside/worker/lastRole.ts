/// <reference types="@cloudflare/workers-types" />
// Package 18A: staff permission is the last thing read before an answer leaves. A route learns the role first and then waits for rounds, cards, names and
// the catalog; in that time the person can be removed from the club, or become a viewer. Every answer given because somebody was staff passes here once more:
// the role that was used has to be the role they hold now. A read is then made again with the role they hold; anything else is refused. If the club cannot say,
// nothing is sent. The routes that read consent last (board, reports, Course Intelligence, the displays) read the role in that same breath and are not asked twice.
import { can } from "./org";
import { sha256Hex } from "./registration";

const H = { "cache-control": "no-store" };
const OWN_LAST = /^(board|reports|intel|tv|display)$/;
/** The club's own object answers these itself, role and data in one step; some of them change the caller's own role. */
const ONE_STEP = /^(accept|revoke|setrole|transfer-initiate|transfer-accept|transfer-apply|invite|branding|pace-settings|reset)$/;
/** Made and gone: the answer holds only the new code, and a refusal would have it made twice. */
const MADE = /^(outing|tournament|league|cup)(\/[A-Za-z0-9]{3,12}\/(delete|repeat))?$/;

/** TEST_MODE only: the answer waits here, so that a real request of somebody else can land while this one is being made. */
export const testHold = async (env: any, req: Request) => { const ms = env?.TEST_MODE === "1" ? Number(req.headers.get("x-test-hold-last")) || 0 : 0; if (ms > 0) await new Promise((r) => setTimeout(r, Math.min(ms, 5000))); };

type Seen = Map<string, { stub: any; acct: string; roles: Set<string> }>;
/** The clubs' objects as a route sees them, noting each role it was told. */
function noting(ns: any, seen: Seen): any {
  const wrap = (stub: any, id: string) => new Proxy(stub, { get(t, p) {
    if (p !== "fetch") { const v = t[p]; return typeof v === "function" ? v.bind(t) : v; }
    return async (input: any, init?: any) => { const r: Response = await t.fetch(input, init), role = r.headers.get("x-role"), acct = r.headers.get("x-role-of");
      if (role && acct) { const k = `${id}|${acct}`, e = seen.get(k) || { stub: t, acct, roles: new Set<string>() }; e.roles.add(role); seen.set(k, e); } return r; };
  } });
  return new Proxy(ns, { get(t, p) { const v = t[p]; if (p === "get") return (id: any, ...a: any[]) => wrap(t.get(id, ...a), String(id)); return typeof v === "function" ? v.bind(t) : v; } });
}
async function roleNow(stub: any, acct: string): Promise<string | null | undefined> {
  try { const d: any = await (await stub.fetch(`https://do/pace-wd-since?epoch=0&acct=${encodeURIComponent(acct)}`)).json(); return d?.ok === true && typeof d.may === "boolean" ? (d.may ? String(d.role) : null) : undefined; } catch { return undefined; }
}

export async function withLastRole(request: Request, env: any, run: (env: any) => Promise<Response>): Promise<Response> {
  let path = ""; try { path = new URL(request.url).pathname; } catch { /* not ours */ }
  const club = path.startsWith("/api/org/"), what = club ? path.split("/").slice(4).join("/") : "", read = request.method === "GET";
  if (!env.ORG || !path.startsWith("/api/") || request.headers.get("Upgrade") || OWN_LAST.test(what) || (!read && (!club || ONE_STEP.test(what)))) return run(env);
  for (let turn = 0; ; turn++) {
    const seen: Seen = new Map(), res = await run({ ...env, ORG: noting(env.ORG, seen) });
    const me = request.headers.get("x-account-id") || "", used = [...seen.values()].filter((e) => e.acct === me);
    const key = club && read ? request.headers.get("x-tv-key") || "" : ""; // a display: its key can be changed or switched off in between
    if (key && res.status === 200) { await testHold(env, request); const d: any = await env.ORG.get(env.ORG.idFromName(path.split("/")[3])).fetch(`https://do/pace-wd-since?epoch=0&tv=${await sha256Hex("tv:" + key)}`).then((r: Response) => r.json()).catch(() => null); if (d?.may === true) return res; res.body?.cancel().catch(() => null); return Response.json({ ok: false, error: d?.ok ? "forbidden" : "unavailable" }, { status: d?.ok ? 403 : 503, headers: H }); }
    if (!used.length || res.status < 200 || res.status > 299) return res; // nobody was staff for this answer, or it is a refusal already
    await testHold(env, request);
    const now = await Promise.all(used.map((e) => roleNow(e.stub, e.acct)));
    if (used.every((e, i) => now[i] && e.roles.size === 1 && e.roles.has(now[i]!))) return res;
    const no = (error: string, status: number) => { res.body?.cancel().catch(() => null); return Response.json({ ok: false, error }, { status, headers: H }); };
    if (now.some((x) => x === undefined)) return !read && MADE.test(what) ? res : no("unavailable", 503);
    if (read && turn === 0) { res.body?.cancel().catch(() => null); continue; } // once more, with what they may see now
    if (!read && MADE.test(what)) return res;
    return no(now.some((x) => !x || !can(x as any, "view")) ? "forbidden" : "role-changed", 403);
  }
}
