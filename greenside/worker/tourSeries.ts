/// <reference types="@cloudflare/workers-types" />
// Tournaments T3/T4 — Worker-level helpers that read ACROSS tournaments (never inside one record):
//   duplicateSource      the rules/course/rounds of an existing event of the same club + env, for "Duplicate"
//   seriesStandingsFor   an order-of-merit series: every official event of the club in the same env that names the
//                        same series, each event's official finishing positions -> points (src/lib/tourFormats.ts)
import type { Env } from "./GolfRound";
import { cleanConfig, DEFAULT_CONFIG } from "../src/lib/tournament.ts";
import { duplicateConfig, seriesStandings, type SeriesEvent } from "../src/lib/tourFormats.ts";

const grStub = (env: Env, code: string) => env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));
const post = (env: Env, code: string, seg: string, body: any) => grStub(env, code).fetch("https://do/tour/" + seg, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });

export async function duplicateSource(env: Env, from: string, orgId: string, orgEnv: string, overrides: any): Promise<{ ok: true; cfg: any } | { ok: false; error: string; status: number }> {
  if (!/^[A-Z0-9]{3,12}$/.test(from)) return { ok: false, error: "bad-source", status: 400 };
  const st: any = await (await grStub(env, from).fetch("https://do/")).json().catch(() => null);
  // Only an event of THIS club in the SAME env (a test event never seeds a production one), never a child round.
  if (!st || !st.tournament || st.tourParent || String(st.orgId || "") !== orgId || String(st.env || "prod") !== orgEnv) return { ok: false, error: "forbidden", status: 403 };
  // The whole configuration: the public view leaves out that an event is played on its own scorecard, and its copy was then refused. The caller runs this club's events.
  const v: any = await (await post(env, from, "view", { staff: true })).json().catch(() => null);
  if (!v || !v.ok || !v.cfg) return { ok: false, error: "bad-source", status: 400 };
  const o = overrides && typeof overrides === "object" ? overrides : {};
  const cfg = cleanConfig(duplicateConfig(cleanConfig(v.cfg, DEFAULT_CONFIG), o.startsAt != null ? Number(o.startsAt) : null, o.name), DEFAULT_CONFIG);
  return { ok: true, cfg };
}

export async function seriesStandingsFor(env: Env, code: string, orgId: string, tourEnv: string): Promise<any> {
  const me: any = await (await post(env, code, "series-rows", {})).json().catch(() => null);
  if (!me || !me.ok) return { ok: false, error: "not-found" };
  if (!me.series) return { ok: true, series: null, events: [], rows: [] };
  if (!orgId || !env.ORG) return { ok: false, error: "org-unavailable" };
  const idx: any = await (await env.ORG.get(env.ORG.idFromName(orgId)).fetch("https://do/tour-index")).json().catch(() => null);
  if (!idx || !idx.ok) return { ok: false, error: "org-unavailable" };
  const events: SeriesEvent[] = []; const pending: { code: string; name: string; at: number }[] = [];
  // bounded fan-out (most recent 40 events of the club)
  for (const e of (idx.events || []).slice(0, 40)) {
    const c = String(e.code);
    const st: any = await (await grStub(env, c).fetch("https://do/")).json().catch(() => null);
    if (!st || !st.tournament || st.retired || String(st.env || "prod") !== tourEnv) continue;
    const r: any = c === code ? me : await (await post(env, c, "series-rows", {})).json().catch(() => null);
    if (!r || !r.ok || r.series !== me.series) continue;
    if (!r.official) { pending.push({ code: c, name: r.name, at: r.at }); continue; }
    events.push({ code: c, name: r.name, at: r.at, rows: r.rows || [] });
  }
  events.sort((a, b) => a.at - b.at); pending.sort((a, b) => a.at - b.at);
  const rows = seriesStandings(events);
  // WS-T5 — flight standings: per flight name, each event's positions INSIDE that flight
  const fnames = Array.from(new Set(events.flatMap((e) => e.rows.map((r: any) => r.flight).filter((f: any) => f))));
  const flights = fnames.map((f) => ({ name: f as string, rows: seriesStandings(events.map((e) => ({ ...e, rows: e.rows.filter((r: any) => r.flight === f).map((r: any) => ({ key: r.key, name: r.name, pos: r.fpos ?? null })) }))) }));
  // T6 — whether each golfer's name may be shown to non-staff: their most recent event in the series decides
  const show = new Map<string, boolean>(); for (const e of events) for (const r of e.rows as any[]) show.set(r.key, !!r.show);
  for (const r of rows as any[]) r.show = !!show.get(r.key);
  for (const f of flights) for (const r of f.rows as any[]) r.show = !!show.get(r.key);
  return { ok: true, series: me.series, events: events.map((e) => ({ code: e.code, name: e.name, at: e.at, field: e.rows.length })), upcoming: pending, rows, flights };
}
