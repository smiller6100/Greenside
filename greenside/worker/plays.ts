/// <reference types="@cloudflare/workers-types" />
// Package 13 (K) — planned rounds and "Invite to play".
//
// One plan is one object of the existing UserProfile class, named pln_<id>. It has no secret, so it is no account, and
// an earlier build simply does not know it: after a rollback plans are kept and hidden, never exposed. A golfer's
// account carries only an index entry, `pl:<id>`.
//
//   GET  /api/play                 my plans and the invitations friends sent me (signed in)
//   POST /api/play                 propose one (signed in). `again: <id>` invites that plan's group again
//   GET  /api/play/<id>            the plan, for anyone holding its link; ?format=ics is the calendar file
//   GET  /api/play/<id>/outlook    the forecast for that day at the course, when the app's weather source covers it
//   POST /api/play/<id>/reply      in / maybe / out, with or without an account; may suggest another time or course
//   POST /api/play/<id>/edit | people | cancel        organizer only
// Starting is NOT a route here: the ordinary POST /api/round takes `playId` and asks `reserveStart` for the plan's one
// round code, so however often it is pressed there is one round.
import type { Env } from "./GolfRound";
import { genCode, randChars } from "./security";
import { sha256Hex } from "./registration";
import { friendIdOk } from "./friends";
import { receivedInvites, type InviteDeps } from "./invites";
import { icsFor, titleOf, validDate, validTime, type PlayCourse, type PlayCore, type Reply } from "../src/lib/playPlan";

const DAY = 86400000, PEOPLE_MAX = 24, INDEX_MAX = 60;
export const PLAY_ID = /^[A-Z0-9]{10}$/;
type S = DurableObjectStorage;
type Sug = { course?: PlayCourse | null; date?: string | null; time?: string | null; at: number };
type Person = { pid: string; name: string; acct?: string; gk?: string; reply: Reply | null; rev: number; at: number; sug?: Sug; late?: boolean };
type Plan = PlayCore & { id: string; by: { acct: string; name: string }; people: Person[]; out?: { acct?: string; gk?: string }[]; rev: number; final: boolean; at: number; upd: number; start?: { code: string; host: string; tag: string; done: boolean; at: number } };
const J = (b: any, status = 200) => Response.json(b, { status, headers: { "cache-control": "no-store" } });
const text = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const isReply = (v: unknown): v is Reply => v === "in" || v === "maybe" || v === "out";
function cleanCourse(c: any): PlayCourse | null {
  const name = text(c?.name, 80); if (!name) return null;
  const ll = Number.isFinite(c.lat) && Number.isFinite(c.lng) && Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 180 && (c.lat !== 0 || c.lng !== 0);
  return { id: /^[A-Za-z0-9_-]{1,80}$/.test(String(c.id || "")) ? String(c.id) : null, name, where: text(c.where, 80), lat: ll ? c.lat : null, lng: ll ? c.lng : null };
}
/** The link works through the day after the round (30 days when no date is set); the plan itself is kept 60 days more,
 *  so the same group can be invited again. */
const linkUntil = (p: Plan) => (p.date ? Date.parse(p.date + "T00:00:00Z") + 2.5 * DAY : p.upd + 30 * DAY);
const keepUntil = (p: Plan) => linkUntil(p) + 60 * DAY;

type Who = { acct?: string; gk?: string };
/** An account is itself. A phone's own key stands only for a guest who has no account, so on a shared phone nobody is
 *  taken for the golfer who was signed in before them. */
const meIn = (p: Plan, w: Who) => (w.acct && p.people.find((x) => x.acct === w.acct)) || (w.gk && p.people.find((x) => !x.acct && x.gk === w.gk)) || undefined;
const isOut = (p: Plan, w: Who) => (p.out || []).some((x) => (w.acct && x.acct === w.acct) || (!w.acct && w.gk && x.gk === w.gk));
/** A link can be forwarded, so everyone but the organizer reads first names (with an initial when two are the same). */
export function shortNames(names: string[]): string[] {
  const part = names.map((n) => n.split(" ").filter(Boolean)), low = part.map((x) => (x[0] || "").toLowerCase());
  return part.map((x, i) => (x.length > 1 && low.filter((y) => y === low[i]).length > 1 ? `${x[0]} ${[...x[x.length - 1]][0]}.` : x[0] || ""));
}
/** What one viewer sees: names and replies, never an account id or a key. The round's code lets its holder score, so it
 *  is shown only to people who said "in" to the plan as it now stands, and who were part of it before the round began: a
 *  forwarded link opened later shows no code (the organizer shares the round itself with a late arrival). */
function view(p: Plan, w: Who) {
  const org = !!w.acct && w.acct === p.by.acct, me = meIn(p, w);
  const on = p.start?.done === true, sees = org || (me?.reply === "in" && me.rev === p.rev && !me.late && !p.cancelled), short = org ? null : shortNames(p.people.map((x) => x.name));
  return { id: p.id, title: titleOf(p), named: !!p.title, course: p.course, date: p.date, time: p.time, holes: p.holes, note: p.note || "", booked: !!p.booked, final: p.final, cancelled: !!p.cancelled, rev: p.rev, by: org ? p.by.name : p.by.name.split(" ")[0], exp: linkUntil(p), upd: p.upd,
    organizer: org, me: me?.pid || null, started: on, ...(on && sees ? { code: p.start!.code } : {}), ...(on && me?.late ? { late: true } : {}),
    people: p.people.map((x, i) => ({ pid: x.pid, name: short && x !== me ? short[i] : x.name, reply: x.reply, ...(x.reply && x.rev < p.rev ? { old: true } : {}), ...(x.sug ? { sug: x.sug } : {}), ...(x.acct || x.gk ? {} : { open: true }), ...(x.acct === p.by.acct ? { org: true } : {}) })) };
}

// ---- the plan's object (Worker-internal) --------------------------------------------------------------------
export async function planObject(s: S, request: Request, path: string, url: URL): Promise<Response | null> {
  if (url.hostname !== "do" || !path.startsWith("/pln/")) return null;
  if (await s.get("secret")) return J({ ok: false }, 404); // never on an account
  const b = request.method === "POST" ? await request.json<any>().catch(() => ({})) : {};
  let p = await s.get<Plan>("plan");
  if (path === "/pln/make") { if (p) return J({ ok: false }, 409); await s.put("plan", b.plan); return J({ ok: true, plan: view(b.plan, { acct: b.plan.by.acct }) }); }
  if (!p) return J({ ok: false, error: "gone" }, 404);
  const now = Date.now();
  if (keepUntil(p) < now) { await s.deleteAll(); return J({ ok: false, error: "gone" }, 404); }
  const w: Who = { acct: b.acct || undefined, gk: b.gk || undefined };
  const org = !!w.acct && w.acct === p.by.acct;
  const save = async () => { p!.upd = Date.now(); await s.put("plan", p); return J({ ok: true, plan: view(p!, w) }); };
  if (path === "/pln/view") {
    // Past its date the link closes for everyone but the people who were part of it.
    if ((linkUntil(p) < now && !org && !meIn(p, w)) || isOut(p, w)) return J({ ok: false, error: "gone" }, 404);
    // Cancelled: the people who were part of it still see what was cancelled. To anyone else it says that, and no more.
    if (p.cancelled && !org && !meIn(p, w)) return J({ ok: false, error: "cancelled" }, 410);
    return J({ ok: true, plan: view(p, w) });
  }
  if (path === "/pln/people-of") return org ? J({ ok: true, people: p.people.filter((x) => x.acct !== p!.by.acct).map((x) => ({ name: x.name, acct: x.acct })), title: p.title || "", holes: p.holes, course: p.course }) : J({ ok: false }, 403);
  if (path === "/pln/reply") {
    if (p.cancelled) return J({ ok: false, error: "cancelled" }, 409);
    if (linkUntil(p) < now || isOut(p, w)) return J({ ok: false, error: "gone" }, 404);
    if (!isReply(b.reply)) return J({ ok: false, error: "bad" }, 400);
    let me = meIn(p, w);
    if (!me) {
      const name = text(b.name, 40);
      // A name the organizer listed is taken by whoever says it is theirs, once, unless it was a particular friend.
      me = p.people.find((x) => !x.acct && !x.gk && ((b.pid && x.pid === b.pid) || (!b.pid && name && x.name.toLowerCase() === name.toLowerCase())));
      if (!me) {
        if (!name) return J({ ok: false, error: "name" }, 400);
        if (p.people.length >= PEOPLE_MAX) return J({ ok: false, error: "full" }, 409);
        me = { pid: "p" + randChars(8), name, reply: null, rev: 0, at: now }; p.people.push(me);
      }
      if (p.start?.done) me.late = true;
    }
    if (w.acct && !me.acct) { me.acct = w.acct; delete me.gk; }   // replied as a guest first, signed in since
    if (!me.acct && w.gk) me.gk = w.gk;
    me.reply = b.reply; me.rev = p.rev; me.at = now;
    if (b.sug === null || org) delete me.sug;
    else if (b.sug && typeof b.sug === "object") {
      const c = cleanCourse(b.sug.course), d = validDate(b.sug.date), t = validTime(b.sug.time);
      if (c || d || t) me.sug = { ...(c ? { course: c } : {}), ...(d ? { date: d } : {}), ...(t ? { time: t } : {}), at: now };
    }
    return save();
  }
  if (!org) return J({ ok: false, error: "forbidden" }, 403);
  if (path === "/pln/edit") {
    if (p.cancelled) return J({ ok: false, error: "cancelled" }, 409);
    const was = JSON.stringify([p.course?.id || p.course?.name || null, p.date, p.time, p.holes]);
    if ("course" in b) p.course = cleanCourse(b.course);
    if ("date" in b) p.date = validDate(b.date);
    if ("time" in b) p.time = validTime(b.time);
    if (b.holes === 9 || b.holes === 18) p.holes = b.holes;
    if ("title" in b) p.title = text(b.title, 60);
    if ("note" in b) p.note = text(b.note, 200);
    if (typeof b.booked === "boolean") p.booked = b.booked;
    if (was !== JSON.stringify([p.course?.id || p.course?.name || null, p.date, p.time, p.holes])) {
      // The round people agreed to is not this one any more: earlier replies stay, marked as from before the change.
      p.rev++; if (typeof b.booked !== "boolean") p.booked = false; p.final = false;
      for (const x of p.people) { delete x.sug; if (x.acct === p.by.acct) x.rev = p.rev; }
    }
    if (typeof b.final === "boolean") p.final = b.final && !!p.date && !!p.course;
    return save();
  }
  if (path === "/pln/people") {
    for (const x of (Array.isArray(b.add) ? b.add : []) as { name: string; acct?: string }[]) {
      if (p.people.length >= PEOPLE_MAX) break;
      if (x.acct ? p.people.some((y) => y.acct === x.acct) : p.people.some((y) => y.name.toLowerCase() === x.name.toLowerCase())) continue;
      p.people.push({ pid: "p" + randChars(8), name: x.name, ...(x.acct ? { acct: x.acct } : {}), reply: null, rev: 0, at: now });
    }
    const added = new Set((Array.isArray(b.add) ? b.add : []).map((x: any) => x.acct).filter(Boolean)); if (added.size && p.out) p.out = p.out.filter((x) => !x.acct || !added.has(x.acct));
    // Someone taken off does not come back through the same link; the organizer can invite them again.
    const off = b.remove ? p.people.find((x) => x.pid === b.remove && x.acct !== p!.by.acct) : undefined;
    if (off) { p.people = p.people.filter((x) => x !== off); if (off.acct || off.gk) p.out = [...(p.out || []), off.acct ? { acct: off.acct } : { gk: off.gk }].slice(-60); }
    return save();
  }
  if (path === "/pln/cancel") { p.cancelled = true; p.rev++; return save(); }
  if (path === "/pln/start") {
    if (p.cancelled) return J({ ok: false, error: "cancelled" }, 409);
    if (b.fresh === true && p.start && !p.start.done) delete p.start;         // the reserved code belonged to another round
    if (!p.start) { p.start = { code: genCode(), host: genCode(20), tag: "pl:" + randChars(16), done: false, at: now }; await s.put("plan", p); }
    return J({ ok: true, ...p.start });
  }
  if (path === "/pln/started") { if (p.start && p.start.code === b.code) { p.start.done = true; await s.put("plan", p); } return J({ ok: true }); }
  return J({ ok: false }, 404);
}
/** The account's own index of plans (after the secret check). */
export async function plansOwn(s: S, request: Request, path: string): Promise<Response | null> {
  if (!path.startsWith("/pli/")) return null;
  if (path === "/pli/list") return J({ ok: true, name: text(await s.get("name"), 40), ids: [...(await s.list<any>({ prefix: "pl:" })).values()].sort((a, b) => b.at - a.at).map((x) => x.id) });
  const b = await request.json<any>().catch(() => ({}));
  if (path === "/pli/add" && PLAY_ID.test(b.id)) {
    await s.put("pl:" + b.id, { id: b.id, at: Date.now() });
    const all = [...(await s.list<any>({ prefix: "pl:" })).values()].sort((x, y) => y.at - x.at);
    if (all.length > INDEX_MAX) await s.delete(all.slice(INDEX_MAX).map((x) => "pl:" + x.id));
  } else if (path === "/pli/drop" && Array.isArray(b.ids) && b.ids.length) await s.delete(b.ids.filter((x: any) => PLAY_ID.test(x)).slice(0, 100).map((x: string) => "pl:" + x));
  return J({ ok: true });
}

// ---- the Worker side ----------------------------------------------------------------------------------------
type Acct = { id: string; secret: string; stub: DurableObjectStub };
const obj = (env: Env, id: string) => env.USER_PROFILE.get(env.USER_PROFILE.idFromName("pln_" + id));
const json = async (r: Response) => { try { return await r.json<any>(); } catch { return null; } };
const call = (env: Env, id: string, op: string, b: any) => obj(env, id).fetch("https://do/pln/" + op, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
const own = async (a: Acct, p: string, b?: any) => json(await a.stub.fetch("https://do" + p, { method: b ? "POST" : "GET", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined }));

/** People the organizer names: a friend is attached to their account only while they really are friends. */
async function roster(a: Acct, list: any): Promise<{ name: string; acct?: string }[]> {
  const rows = (Array.isArray(list) ? list : []).slice(0, PEOPLE_MAX);
  const fr = rows.some((x: any) => x?.friend) ? new Map<string, string>(((await own(a, "/fr/list"))?.friends || []).map((f: any) => [f.id, f.name])) : new Map<string, string>();
  return rows.map((x: any) => { const id = friendIdOk(x?.friend) && fr.has(x.friend) ? x.friend : undefined; return { name: text(id ? fr.get(id) : x?.name, 40), ...(id ? { acct: id } : {}) }; }).filter((x: any) => x.name);
}

/** The plan's one round: its reserved code, or null when this account does not organize that plan. */
export async function reserveStart(env: Env, playId: unknown, acct: string | null, fresh = false): Promise<{ code: string; adminToken: string; tag: string; done: boolean } | null> {
  if (!acct || typeof playId !== "string" || !PLAY_ID.test(playId)) return null;
  const r = await json(await call(env, playId, "start", { acct, fresh }));
  return r?.ok ? { code: r.code, adminToken: r.host, tag: r.tag, done: r.done } : null;
}
export const commitStart = async (env: Env, playId: string, acct: string, code: string) => { await call(env, playId, "started", { acct, code }); };

export type PlayDeps = InviteDeps & { outlook: (lat: number, lng: number, date: string, time: string | null) => Promise<Response> };
export async function handlePlays(env: Env, request: Request, path: string, url: URL, d: PlayDeps): Promise<Response | null> {
  if (path !== "/api/play" && !path.startsWith("/api/play/")) return null;
  const rl = await d.rateLimited(env, [{ key: "play:ip:" + d.clientIp(request), windowMs: 900000, max: 600 }], { required: true });
  if (rl.limited) return d.rlReject(rl);
  const a = request.headers.get("x-account-id") ? await d.accountAuth(env, request) : null;
  const raw = String(request.headers.get("x-play-guest") || ""), gk = /^[A-Za-z0-9]{16,64}$/.test(raw) ? await sha256Hex(raw) : undefined;
  const who = { acct: a?.id, gk };
  const b = request.method === "POST" ? await request.json<any>().catch(() => ({})) : {};

  if (path === "/api/play") {
    if (!a) return new Response("Unauthorized", { status: 401 });
    if (request.method === "GET") {
      const idx = await own(a, "/pli/list"), ids: string[] = idx?.ids || [];
      const got = await Promise.all(ids.map(async (id) => { try { const r = await call(env, id, "view", who); return r.status === 404 ? null : ((await r.json<any>()).plan ?? undefined); } catch { return undefined; } }));
      const dead = ids.filter((_, i) => got[i] === null); if (dead.length) await own(a, "/pli/drop", { ids: dead }).catch(() => null);
      const seen = (await receivedInvites(env, a)).filter((x) => !(x.kind === "play" && ids.includes(String(x.to).slice(7))));
      const open = await Promise.all(seen.map(async (x) => { if (x.kind !== "play" || !PLAY_ID.test(String(x.to).slice(7))) return {}; try { const v = await call(env, String(x.to).slice(7), "view", who), p = v.ok ? (await v.json<any>())?.plan : null; return v.ok ? (p ? { name: p.title, date: p.date, time: p.time, course: p.course?.name || null } : {}) : null; } catch { return {}; } })); // cancelled, or taken off it
      const inv = seen.flatMap(({ to, ...x }, i) => (!open[i] ? [] : [x.kind === "play" ? { ...x, ...open[i], play: String(to).slice(7) } : x])); // P14-D: answered where it is read
      return J({ ok: true, plans: got.filter(Boolean), invites: inv });
    }
    if (request.method !== "POST") return J({ ok: false }, 405);
    const cl = await d.rateLimited(env, [{ key: "play-make:acct:" + a.id, windowMs: 3600000, max: 30 }], { required: true });
    if (cl.limited) return d.rlReject(cl);
    const prev = typeof b.again === "string" && PLAY_ID.test(b.again) ? await json(await call(env, b.again, "people-of", { acct: a.id })) : null;
    const me = text((await own(a, "/pli/list"))?.name, 40) || "Organizer", now = Date.now();
    const people: Person[] = [{ pid: "p" + randChars(8), name: me, acct: a.id, reply: "in", rev: 0, at: now }];
    for (const x of [...(prev?.ok ? prev.people : []), ...(await roster(a, b.people))]) if (people.length < PEOPLE_MAX && !people.some((y) => (x.acct ? y.acct === x.acct : y.name.toLowerCase() === x.name.toLowerCase()))) people.push({ pid: "p" + randChars(8), name: x.name, ...(x.acct ? { acct: x.acct } : {}), reply: null, rev: 0, at: now });
    const friends = new Set<string>(((await own(a, "/fr/list"))?.friends || []).map((f: any) => f.id)); // only a friend's id is ever handed back
    const plan: Plan = { id: randChars(10), title: text(b.title, 60), course: cleanCourse(b.course), date: validDate(b.date), time: validTime(b.time), holes: Number(b.holes) === 9 ? 9 : 18, note: text(b.note, 200), booked: b.booked === true, final: false, rev: 0, by: { acct: a.id, name: me }, people, at: now, upd: now };
    const r = await json(await call(env, plan.id, "make", { plan }));
    if (!r?.ok) return J({ ok: false, error: "busy" }, 503);
    await own(a, "/pli/add", { id: plan.id });
    return J({ ok: true, plan: r.plan, friends: people.map((x) => x.acct).filter((x) => x && x !== a.id && friends.has(x)) }); // whom the app now sends the invitation to
  }

  const m = path.match(/^\/api\/play\/([A-Z0-9]{10})(?:\/(reply|edit|people|cancel|outlook))?$/);
  if (!m) return J({ ok: false, error: "gone" }, 404);
  const id = m[1], op = m[2] || "";
  if (request.method === "GET" && (!op || op === "outlook")) {
    const r = await call(env, id, "view", who); const v = await json(r);
    if (!v?.ok) return v?.error === "cancelled" ? J({ ok: false, error: "cancelled" }, 410) : J({ ok: false, error: "gone" }, 404);
    const p = v.plan;
    if (op === "outlook") return p.date && p.course?.lat != null ? d.outlook(p.course.lat, p.course.lng, p.date, p.time) : J({ ok: false });
    if (url.searchParams.get("format") === "ics") {
      const ics = icsFor({ ...p, title: p.named ? p.title : "" }, `${url.origin}/#/play/${id}`, Date.now());
      return ics ? new Response(ics, { headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": `attachment; filename="golf-${p.date}.ics"`, "cache-control": "no-store" } }) : J({ ok: false, error: "no-date" }, 409);
    }
    return J(v);
  }
  if (request.method !== "POST" || !op || op === "outlook") return J({ ok: false }, 405);
  if (op === "reply") {
    if (!a && !gk) return J({ ok: false, error: "bad" }, 400);
    const name = a ? text((await own(a, "/pli/list"))?.name, 40) || b.name : b.name;
    const r = await call(env, id, "reply", { ...who, reply: b.reply, name, pid: b.pid, sug: b.sug }); const v = await json(r);
    if (a && v?.ok) await own(a, "/pli/add", { id });
    return J(v || { ok: false }, r.status);
  }
  if (!a) return J({ ok: false, error: "forbidden" }, 403);
  const body: any = op === "edit" ? { acct: a.id } : op === "people" ? { acct: a.id, add: await roster(a, b.add), remove: typeof b.remove === "string" ? b.remove : undefined } : { acct: a.id };
  if (op === "edit") for (const k of ["course", "date", "time", "holes", "title", "note", "booked", "final"]) if (k in b) body[k] = b[k];
  const r = await call(env, id, op, body);
  return J((await json(r)) || { ok: false }, r.status);
}
