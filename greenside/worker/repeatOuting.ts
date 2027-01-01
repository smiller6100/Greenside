/// <reference types="@cloudflare/workers-types" />
// P18 M6 — a club's outing held again: the next weeks, every month, or once more on another day. Everything that was set up comes along (course, tees,
// scoring, groups, the sign-up rules, sponsor); no golfer does: everybody signs up for the day they play. An outing made once is so its own template.
//   POST /api/org/:orgId/outing/:code/repeat   { every: "week"|"2weeks"|"month", times } | { at: "YYYY-MM-DDTHH:MM", tz }
// The club's own object says which days are still to be made (`/series-plan`), so a second tap, a lost answer or a second person makes nothing twice.
import { MOST, repeatStarts, type Every } from "../src/lib/repeat";
import { datetimeLocalToUtc, validTz, wallClockExists } from "../src/lib/tz";
import { can, normEnv } from "./org";
import { sha256Hex } from "./registration";

/** What an outing is set up with. Nothing of a golfer, a score, a code or a key is in this list, and what is not in it stays behind. */
const KEEP = ["name", "formats", "games", "roundType", "groupCount", "groupSize", "groupNames", "groupStarts", "handicapMode", "collectHcp", "teamMode", "sixesMode", "noClubAssist", "course", "lat", "lng", "teeCategory", "rating", "slope", "courseName", "courseWhere", "teeName",
  "courseId", "customCard", "tees", "defaultTee", "layout", "nines"] as const;
const SIGNUP = ["mode", "teamSize", "capacity", "waitlist", "autoFill", "collectEmail", "collectPhone", "walkupMode"] as const;
const J = (b: any, status = 200) => Response.json(b, { status, headers: { "cache-control": "no-store" } });
type Deps = { accountAuth: (env: any, r: Request) => Promise<{ id: string } | null>; createRound: (env: any, ctx: ExecutionContext, cfg: any) => Promise<{ code: string }>; courseGate: (env: any, cfg: any) => Promise<any>; /** no new sign-up is opened just now */ contained: boolean };

export async function handleRepeat(request: Request, env: any, ctx: ExecutionContext, path: string, d: Deps): Promise<Response | null> {
  const m = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/outing\/([A-Za-z0-9]+)\/repeat$/); if (!m || request.method !== "POST") return null;
  if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return J({ ok: false, error: "not-enabled" }, 503);
  const a = await d.accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
  const orgId = m[1], code = m[2].toUpperCase(), org = env.ORG.get(env.ORG.idFromName(orgId)), round = (c: string) => env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(c));
  const ask = async (p: string, b?: any): Promise<any> => (await org.fetch("https://do" + p, { method: b ? "POST" : "GET", headers: { "x-actor": a.id, "content-type": "application/json" }, ...(b ? { body: JSON.stringify(b) } : {}) })).json();
  const view = await ask("/get"); if (!view.ok || !view.role) return J({ ok: false, error: "not-a-member" }, 403); if (!can(view.role, "manageEvents")) return J({ ok: false, error: "forbidden" }, 403);
  const ev = (view.events || []).find((e: any) => e.code === code && e.type === "outing"); if (!ev) return J({ ok: false, error: "forbidden" }, 403);
  const rr = await round(code).fetch("https://do/"); if (!rr.ok) return J({ ok: false, error: "not-found" }, 404);
  const st: any = await rr.json(), test = normEnv(view.org?.env); if (!st.outing || String(st.orgId || "") !== orgId || normEnv(st.env) !== test) return J({ ok: false, error: "forbidden" }, 403);
  const b = await request.json<any>().catch(() => ({})); let starts: number[], tz = String(ev.tz || "");
  if (b.at != null) {
    tz = String(b.tz || ""); if (!validTz(tz)) return J({ ok: false, error: "invalid-tz" }, 400); if (!wallClockExists(String(b.at), tz)) return J({ ok: false, error: "invalid-startsAt" }, 400);
    starts = [datetimeLocalToUtc(String(b.at), tz)!];
  } else {
    if (!Number.isFinite(ev.startsAt) || !validTz(tz)) return J({ ok: false, error: "no-date" }, 409);
    starts = ["week", "2weeks", "month"].includes(b.every) && Number.isInteger(b.times) && b.times >= 1 && b.times <= MOST ? repeatStarts(ev.startsAt, tz, b.every as Every, b.times) : [];
  }
  if (!starts.length || starts.some((s) => !(s > Date.now()))) return J({ ok: false, error: starts.length ? "past" : "bad-repeat" }, 400);
  const cfg: any = Object.fromEntries(KEEP.filter((k) => st[k] !== undefined).map((k) => [k, st[k]])); Object.assign(cfg, { outing: true, env: test, players: [], catalogHoles: cfg.course, catalogTees: cfg.tees });
  const gate = await d.courseGate(env, cfg); if (gate) return J({ ok: false, ...gate }, gate.status || 422);
  const [rules, brand] = await Promise.all([round(code).fetch("https://do/reg/public-config").then((r: Response) => r.json()), round(code).fetch("https://do/getsponsors").then((r: Response) => r.json()).catch(() => null)]) as any[];
  const plan = await ask("/series-plan", { code, starts, tz }); if (!plan.ok) return J({ ok: false, error: plan.error || "busy" }, plan.error === "forbidden" ? 403 : 409);
  const open = rules?.enabled === true && !d.contained && (test === "test" || env.COURSE_MGMT === "ga"), made: any[] = []; let missed = 0;
  for (const startsAt of plan.make as number[]) {
    try {
      const { code: c } = await d.createRound(env, ctx, { ...cfg, date: new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(startsAt)), orgId });
      const on = await ask("/event-add", { type: "outing", code: c, name: ev.name, startsAt, tz, series: plan.series }); if (!on.ok) throw new Error(on.error);
      const g = round(c), put = async (p: string, x: any = {}, h: any = {}) => (await g.fetch("https://do" + p, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify({ ...x, orgId, code: c, actorId: a.id }) })).json() as any;
      const patch: any = Object.fromEntries(SIGNUP.filter((k) => rules?.[k] !== undefined).map((k) => [k, rules[k]])); if (rules?.deadline && ev.startsAt) patch.deadline = startsAt - (ev.startsAt - rules.deadline); // sign-up closes as long before it as it did
      const set = await put("/reg/config-set", { patch }); let signup = false;
      if (set.ok && open) { const r = await put("/reg/rotate"); if (r.secret) signup = (await ask("/reg-link-set", { code: c, secretHash: await sha256Hex(r.secret), nonce: r.nonce })).ok === true; }
      if (brand && (brand.title || brand.banner)) await put("/setsponsors", { sponsors: { title: brand.title, banner: brand.banner ?? null } }, { "x-brand-org": orgId }).catch(() => null);
      made.push({ code: c, startsAt, signup, rules: set.ok === true });
    } catch { missed++; }
  }
  return J({ ok: made.length > 0 || !missed, made, had: starts.length - plan.make.length, missed, ...(missed && !made.length ? { error: "failed" } : {}) }, missed && !made.length ? 502 : 200);
}
