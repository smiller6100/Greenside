/// <reference types="@cloudflare/workers-types" />
// T6 — Worker-level privacy for tournaments (see worker/tourT6.ts for the policy):
//
//   GET /api/round/:code      for a TOURNAMENT round (round 1 or a later round), the plain state read applies the
//                             organizer's name setting: staff see everything; an entered golfer (account or guest
//                             pass) sees full names for their own group; anyone else holding the code sees the names
//                             by the setting. Non-tournament rounds are served exactly as before.
//   series standings          non-staff see a golfer's full name only where that golfer's latest event allowed it;
//                             the viewer's own row is always in full.
//   spectator series board    the top of the series standings, with the same masking, on the public watch page.
import type { Env } from "./GolfRound";
import { can } from "./org";
import { sha256Hex } from "./registration";
import { seriesStandingsFor } from "./tourSeries";
import { initialsOf } from "../src/lib/tourT6.ts";
import { projectState } from "./tourLive.ts"; // TOUR7

type Auth = (env: Env, request: Request) => Promise<{ id: string } | null>;
const NS = { "cache-control": "no-store" } as const;

export async function tourRoundGet(request: Request, env: Env, code: string, accountAuth: Auth): Promise<Response> {
  const stub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));
  const res = await stub.fetch(request);
  if (res.status !== 200) return res;
  const text = await res.text();
  let st: any; try { st = JSON.parse(text); } catch { return new Response(text, { status: 200, headers: res.headers }); }
  if (!st || !st.tournament) return new Response(text, { status: 200, headers: res.headers });
  const parent = st.tourParent && /^[A-Z0-9]{3,12}$/.test(String(st.tourParent)) ? String(st.tourParent) : code;
  const viewer = await accountAuth(env, request).catch(() => null);
  let staff = false;
  if (viewer && st.orgId && env.ORG) {
    try { const m: any = await (await env.ORG.get(env.ORG.idFromName(String(st.orgId))).fetch(`https://do/meta?accountId=${encodeURIComponent(viewer.id)}`)).json(); staff = !!(m.ok && m.role && m.env === String(st.env || "prod") && can(m.role, "view")); } catch { staff = false; }
  }
  const body = { staff, round: Number(st.tourRound) || 1, accountId: viewer?.id || "", guestPid: String(request.headers.get("x-tour-guest-pid") || "").slice(0, 40), guestToken: String(request.headers.get("x-tour-guest") || "").slice(0, 128) };
  const r = await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(parent)).fetch("https://do/tour/x/round-names", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const d: any = r && r.ok ? await r.json().catch(() => null) : null;
  // fail closed: if the policy can't be read, nobody gets full names from this read
  if (d && d.ok && d.staff) return Response.json(st, { headers: NS });
  const names: Record<string, string> | null = d && d.ok ? (d.full ? null : d.names || {}) : {};
  // TOUR7 — the same projection as the round socket (worker/tourLive.ts): statistics for the entrant's own group
  // only, no chat for visitors, no registration ids.
  const me = d && d.ok && typeof d.me === "string" ? d.me : null;
  const myG = me ? (st.players || []).find((p: any) => p.id === me)?.group : null;
  const mates = new Set<string>(me ? (st.players || []).filter((p: any) => p.id === me || (myG != null && String(p.group ?? "") === String(myG))).map((p: any) => String(p.id)) : []);
  return Response.json(projectState(st, { name: (pid, full) => (names ? names[pid] ?? initialsOf(full) : full), stat: (pid) => mates.has(pid), chat: !!me }), { headers: NS });
}

// ---- series standings privacy
export async function ownSeriesKey(accountId: string | null | undefined): Promise<string | null> {
  return accountId ? "a:" + (await sha256Hex("series:" + accountId)).slice(0, 20) : null;
}
export function maskSeries(d: any, ownKey: string | null) {
  if (!d || !d.ok) return d;
  const m = (r: any) => { if (!r.show && r.key !== ownKey) r.name = initialsOf(r.name); delete r.show; };
  for (const r of d.rows || []) m(r);
  for (const f of d.flights || []) for (const r of f.rows || []) m(r);
  return d;
}
export async function spectatorSeries(env: Env, code: string, orgId: string, tourEnv: string): Promise<any> {
  const d: any = await seriesStandingsFor(env, code, orgId, tourEnv);
  if (!d || !d.ok || !d.series) return null;
  maskSeries(d, null);
  return { name: d.series, events: (d.events || []).length, upcoming: (d.upcoming || []).length,
    rows: (d.rows || []).slice(0, 20).map((r: any) => ({ pos: r.posLabel, name: r.name, points: r.points, events: r.events })) };
}
