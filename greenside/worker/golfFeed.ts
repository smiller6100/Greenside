/// <reference types="@cloudflare/workers-types" />
// Package 14 (C, D) — one golfer's own calendar and notifications, in one answer.
//
//   GET  /api/golf?day=YYYY-MM-DD   (signed in; `day` is the golfer's own date) -> { plans, invites, events, notices, count }
//   POST /api/golf/seen {ids, gone} notices the golfer has looked at (or cleared), kept on the account so every device agrees
//   POST /api/golf/tours {codes}    tournaments this phone knows: one is kept only when the event says this account is entered
//
// Nothing here is a copy of an event. The account holds pointers (`evt:<key>`, beside the `leagues`, `cups` and planned
// rounds it already kept); each event is asked, now, whether this golfer is still in it and when it is. So a removed
// golfer, a moved date or a cancelled event is right on the next look, and nobody's calendar but the caller's is read.
// Notices are worked out the same way, never queued, so there is nothing to duplicate or go stale; only "seen" is stored.
import type { Env } from "./GolfRound";
import type { InviteDeps } from "./invites";

type S = DurableObjectStorage;
export type EventRow = { key: string; kind: "outing" | "tournament" | "league" | "cup"; title: string; sub?: string; date: string; until?: string; time?: string | null; course?: string | null; hash: string | null; status?: string; /** when a place opened for this golfer, who had been waiting */ /** only for the notice: not a date in the schedule */ quiet?: true; opened?: number };
const J = (b: any, status = 200) => Response.json(b, { status, headers: { "cache-control": "no-store" } });
const DATE = /^\d{4}-\d\d-\d\d$/, CODE = /^[A-Z0-9]{3,12}$/, KEY = /^[A-Za-z0-9_.:-]{3,120}$/;
const EVT_MAX = 40, SEEN_MAX = 300, DAY = 86400000;
const plus = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);
/** An instant as the event's own wall clock. */
export function wall(ms: unknown, tz: unknown): { date: string; time: string } | null {
  const t = Number(ms); if (!Number.isFinite(t) || t <= 0) return null;
  const f = (zone?: string) => Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(t)).map((p) => [p.type, p.value]));
  let p: any; try { p = f(String(tz || "America/Chicago")); } catch { p = f("America/Chicago"); }
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

// ---- on the golfer's own account (after the secret check) ----
export async function feedOwn(s: S, request: Request, path: string): Promise<Response | null> {
  if (!path.startsWith("/gf/")) return null;
  const evts = async () => [...(await s.list<any>({ prefix: "evt:" })).values()].sort((a, b) => b.at - a.at);
  if (path === "/gf/read") {
    const m = await s.get<any>(["leagues", "cups", "ntseen"]);
    const asked = [...(await s.list<any>({ prefix: "fr2:" })).values()].filter((f) => f.asked && f.since > Date.now() - 14 * DAY);
    return J({ ok: true, evts: await evts(), leagues: m.get("leagues") || [], cups: m.get("cups") || [], seen: m.get("ntseen") || {}, requests: [...(await s.list<any>({ prefix: "frq:in:" })).values()], asked });
  }
  const b = await request.json<any>().catch(() => ({}));
  if (path === "/gf/add" && b.ev && KEY.test(String(b.ev.key || ""))) {
    await s.put("evt:" + b.ev.key, { ...b.ev, at: Date.now() });
    const old = (await evts()).slice(EVT_MAX); if (old.length) await s.delete(old.map((x) => "evt:" + x.key));
  } else if (path === "/gf/drop") { const k = (Array.isArray(b.keys) ? b.keys : []).filter((x: any) => KEY.test(String(x))).slice(0, 60); if (k.length) await s.delete(k.map((x: string) => "evt:" + x)); }
  else if (path === "/gf/seen") {
    const seen: Record<string, any> = (await s.get("ntseen")) || {}, now = Date.now();
    for (const [list, x] of [[b.ids, 0], [b.gone, 1]] as const) for (const id of (Array.isArray(list) ? list : []).map(String).filter((v: string) => KEY.test(v)).slice(0, 100)) seen[id] = { at: now, ...(x || seen[id]?.x ? { x: 1 } : {}) };
    await s.put("ntseen", Object.fromEntries(Object.entries(seen).sort((p, q) => q[1].at - p[1].at).slice(0, SEEN_MAX)));
  }
  return J({ ok: true });
}

// ---- the Worker side ----
type Acct = { id: string; secret: string; stub: DurableObjectStub };
type Deps = InviteDeps & { plays: (request: Request) => Promise<Response | null>; envOk: (e: string) => boolean };
const json = async (r: Response) => { try { return await r.json<any>(); } catch { return null; } };
const own = async (a: Acct, p: string, b?: any) => json(await a.stub.fetch("https://do" + p, { method: b ? "POST" : "GET", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined }));
const ask = async (stub: DurableObjectStub, p: string, b: any) => json(await stub.fetch("https://do" + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }));
/** Remember that this account is in an event (best effort: signing up never fails because of it). */
export async function noteEvent(a: Acct | null, ev: { key: string; kind: "outing" | "tournament"; [k: string]: any }): Promise<void> { if (a) try { await own(a, "/gf/add", { ev }); } catch { /* */ } }

/** null = not in it any more (the pointer is dropped); undefined = could not be asked just now. */
type Got = EventRow[] | null | undefined;
async function outing(env: Env, a: Acct, x: any, d: Deps): Promise<Got> {
  if (!env.ORG) return undefined;
  const o = await ask(env.ORG.get(env.ORG.idFromName(String(x.orgId))), "/reg-pub-resolve", { pub: x.pub });
  if (!o) return undefined; if (!o.ok || !d.envOk(String(o.env))) return null;
  const on = await ask(env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(o.code)), "/reg/mine", { accountId: a.id, regId: x.regId || null });
  if (!on) return undefined; if (!on.on) return null;
  const w = wall(o.startsAt, o.tz); if (!w) return [];
  return [{ key: x.key, kind: "outing", title: o.name || "Outing", date: w.date, time: w.time, course: on.course || null, hash: on.own ? `#/join/${o.code}` : null, ...(on.wait ? { status: "Waitlist" } : {}), ...(on.openedAt ? { opened: on.openedAt } : {}) }]; // signing up never hands out the round code: only a claimed place opens it
}
async function tournament(env: Env, a: Acct, code: string, key: string): Promise<Got> {
  const t = await ask(env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code)), "/tour/sched", { accountId: a.id });
  if (!t) return undefined; if (!t.ok || !t.on) return null; if (t.status === "cancelled") return [];
  return (t.rounds as any[]).flatMap((r) => { const w = wall(r.startsAt, t.tz); return w ? [{ key: `${key}.${r.n}`, kind: "tournament" as const, title: t.name, ...(t.rounds.length > 1 ? { sub: `Round ${r.n}` } : {}), date: w.date, time: w.time, course: r.course || null, hash: `#/t/${code}`, ...(t.wait ? { status: "Waitlist" } : {}), ...(t.openedAt ? { opened: t.openedAt } : {}) }] : []; });
}
/** P15-E — a deleted league or Cup leaves this golfer's list the next time it is looked at. */
async function gone(a: Acct, kind: string, code: string): Promise<null> { await ask(a.stub, "/comp-gone", { kind, code }).catch(() => null); return null; }
async function league(env: Env, a: Acct, code: string, day: string): Promise<Got> {
  const l = await ask(env.LEAGUE.get(env.LEAGUE.idFromName(code)), "/__sched", { accountId: a.id, from: day, to: plus(day, 90) });
  if (!l?.ok) return l?.error === "deleted" ? gone(a, "league", code) : l ? null : undefined;
  // P18 M6: a place in the league itself is told once; it has no date of its own, so it is not a line of the schedule
  const spot: EventRow[] = l.opened ? [{ key: `league:${code}`, kind: "league", title: l.name, date: day, hash: `#/leagues/${code}`, opened: Number(l.opened), quiet: true }] : [];
  return spot.concat((l.events as any[]).map((e) => ({ key: `league:${code}:${e.id}`, kind: "league", title: l.name, sub: e.name || "", date: e.date, ...(e.until && e.until !== e.date ? { until: e.until } : {}), course: e.course || null, hash: `#/leagues/${code}`, ...(e.cancelled ? { status: "Cancelled" } : {}) })));
}
async function cup(env: Env, a: Acct, code: string): Promise<Got> {
  const c = await ask(env.CUP_EVENT.get(env.CUP_EVENT.idFromName(code)), "/sched", { accountId: a.id });
  if (!c?.ok) return c?.error === "deleted" ? gone(a, "cup", code) : c ? null : undefined;
  return c.on && c.date ? [{ key: `cup:${code}`, kind: "cup", title: c.name, date: c.date, course: c.course || null, hash: `#/cup/${code}` }] : [];
}
async function eventsOf(env: Env, a: Acct, me: any, day: string, d: Deps): Promise<EventRow[]> {
  const codes = (l: any[], n: number) => (l || []).map((x) => String(x?.code || "").toUpperCase()).filter((c) => CODE.test(c)).slice(0, n), dead: string[] = [];
  const jobs: Promise<EventRow[]>[] = [
    ...(me.evts as any[]).map(async (x) => { const g = await (x.kind === "tournament" ? tournament(env, a, x.code, x.key) : outing(env, a, x, d)).catch(() => undefined); if (g === null) dead.push(x.key); return g || []; }),
    ...codes(me.leagues, 15).map(async (c) => (await league(env, a, c, day).catch(() => undefined)) || []),
    ...codes(me.cups, 15).map(async (c) => (await cup(env, a, c).catch(() => undefined)) || []),
  ];
  const rows = (await Promise.all(jobs)).flat().filter((r) => (r.until || r.date) >= day);
  if (dead.length) await own(a, "/gf/drop", { keys: dead }).catch(() => null);
  return rows.sort((x, y) => (x.date + (x.time || "99")).localeCompare(y.date + (y.time || "99"))).slice(0, 120);
}

/** What this golfer should hear about. `needs` = waiting for an answer, so it counts until it is answered. */
function noticesOf(me: any, plans: any[], invites: any[], events: EventRow[], day: string, spots: boolean): any[] {
  const out: any[] = [], add = (n: any) => { const s = me.seen[n.id]; if (!s?.x || n.needs === "always") out.push({ ...n, needs: !!n.needs, seen: !!s }); };
  for (const r of me.requests) add({ id: "fr:" + r.id, kind: "request", at: r.ts || 0, needs: "always", who: r.name, from: r.id, username: r.username || null });
  for (const x of invites) add(x.play ? { id: "iv:" + x.token, kind: "invite", at: x.at, needs: "always", who: x.from, token: x.token, play: x.play, title: x.name, date: x.date ?? null, time: x.time ?? null, course: x.course ?? null } : { id: "iv:" + x.token, kind: "event", at: x.at, who: x.from, token: x.token, event: x.kind, title: x.name, sub: x.sub });
  for (const p of plans) {
    const mine = p.people.find((x: any) => x.pid === p.me), base = { play: p.id, title: p.title, who: p.by, date: p.date, time: p.time, course: p.course?.name || null };
    if (p.date && p.date < day) continue;
    if (p.cancelled) { if (!p.organizer && mine?.reply !== "out") add({ id: `cx:${p.id}`, kind: "cancelled", at: p.upd || 0, ...base }); continue; }
    if (!p.organizer && mine?.old && !p.started) add({ id: `ch:${p.id}:${p.rev}`, kind: "changed", at: p.upd || 0, needs: "always", ...base });
    if (p.date === day && mine?.reply && mine.reply !== "out") add({ id: `day:${p.id}:${day}`, kind: "today", at: Date.parse(day + "T00:00:00Z"), ...base, mine: p.organizer, started: p.started, code: p.code || null });
  }
  for (const e of events) if (!e.quiet && e.date === day && e.status !== "Cancelled") add({ id: `day:${e.key}:${day}`, kind: "today", at: Date.parse(day + "T00:00:00Z"), title: e.title, sub: e.sub || "", time: e.time || null, course: e.course || null, hash: e.hash });
  const told = new Set<string>(); // (a tournament of several rounds says it once)
  if (spots) for (const e of events) if (e.opened && !e.status) { const id = `in:${e.key.replace(/\.\d+$/, "")}:${e.opened}`; if (!told.has(id)) { told.add(id); add({ id, kind: "spot", at: e.opened, title: e.title, date: e.quiet ? null : e.date, time: e.time || null, course: e.course || null, hash: e.hash }); } }
  for (const f of me.asked) add({ id: `ok:${f.id}:${f.since}`, kind: "accepted", at: f.since, who: f.name, from: f.id });
  return out.sort((x, y) => Number(y.needs) - Number(x.needs) || y.at - x.at).slice(0, 60);
}

export async function handleGolfFeed(env: Env, request: Request, path: string, url: URL, d: Deps): Promise<Response | null> {
  if (!/^\/api\/golf(\/(seen|tours))?$/.test(path)) return null;
  const a = await d.accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
  const rl = await d.rateLimited(env, [{ key: "golf:acct:" + a.id, windowMs: 600000, max: 200 }], { required: true });
  if (rl.limited) return d.rlReject(rl);
  if (request.method === "POST") {
    const b = await request.json<any>().catch(() => ({}));
    if (path.endsWith("/seen")) { await own(a, "/gf/seen", { ids: b.ids, gone: b.gone }); return J({ ok: true }); }
    if (!path.endsWith("/tours")) return J({ ok: false }, 405);
    const codes = Array.from(new Set<string>((Array.isArray(b.codes) ? b.codes : []).map((x: any) => String(x).toUpperCase()))).filter((c) => CODE.test(c)).slice(0, 12);
    const have = new Set(((await own(a, "/gf/read"))?.evts || []).map((x: any) => x.key)); let added = 0;
    await Promise.all(codes.filter((c) => !have.has("t:" + c)).map(async (c) => { const g = await tournament(env, a, c, "t:" + c).catch(() => undefined); if (g?.length) { added++; await noteEvent(a, { key: "t:" + c, kind: "tournament", code: c }); } }));
    return J({ ok: true, added });
  }
  if (request.method !== "GET" || path !== "/api/golf") return J({ ok: false }, 405);
  // The golfer's own date: never more than a day from the server's, whatever a device clock says.
  const now = new Date().toISOString().slice(0, 10), asked = String(url.searchParams.get("day") || ""), day = DATE.test(asked) && asked >= plus(now, -1) && asked <= plus(now, 1) ? asked : now;
  const [me, pr] = await Promise.all([own(a, "/gf/read"), d.plays(new Request(url.origin + "/api/play", { headers: request.headers }))]);
  const p: any = pr && pr.ok ? await json(pr) : null;
  if (!me?.ok || !p?.ok) return J({ ok: false, error: "busy" }, 503);
  const events = await eventsOf(env, a, me, day, d), notices = noticesOf(me, p.plans, p.invites, events, day, url.searchParams.get("spots") === "1"); // (an app from before this notice existed does not ask for it)
  return J({ ok: true, day, plans: p.plans, invites: p.invites, events: events.filter((e) => !e.quiet), notices, count: notices.filter((n) => n.needs || !n.seen).length });
}
