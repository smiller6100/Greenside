/// <reference types="@cloudflare/workers-types" />
// P15-E — deleting a whole competition (league, Ryder Cup, outing, tournament). Before this there was no way to: a
// league whose only season was deleted stayed in Course Management for good.
//
//   POST /api/comp/:kind/:code/delete              a golfer's own competition (its commissioner / organizer)
//   POST /api/org/:orgId/:kind/:code/delete        a club's competition (staff who manage events)
//     {}               -> { preview: true, name, counts }     what would go; nothing is changed
//     { confirm: true} -> { deleted: true }                   repeatable: a second call finishes whatever the first left
//
// Order: the competition's own object first (it checks the permission itself), then the club's list, then the lists on
// golfers' accounts. The object keeps a small tombstone under its code for good, so a late score, a queued change, an
// old invitation or a re-registration is answered "deleted" and can never bring it back. If a later step fails the
// club still lists the entry and the same Delete finishes the job; lists also drop an entry whose object says deleted.
import type { Env } from "./GolfRound";
import { rateLimited } from "./ratelimit.ts";
import { staffMsg, staffRef, staffStatus, verifyStaff, type StaffCheck } from "./facsec8.ts";
import { golferOrganizer, normOwner, organizerKey, ownerOf, type CompOwner } from "./facilityAuth.ts";
import { RegStore } from "./registration.ts";

export type DelKind = "league" | "cup" | "outing" | "tournament";
export const TOMB = "deleted"; // storage key in the competition's object
export type Tomb = { at: number; kind: DelKind; name: string; env: string; facilityId: string | null; by: { as: "staff" | "organizer"; ref: string; role?: string }; counts: Record<string, number | string | boolean>; reason?: string; purge?: 1; children?: string[]; owners?: Record<string, string> };
const NOUN: Record<DelKind, string> = { league: "league", cup: "Ryder Cup", outing: "outing", tournament: "tournament" };
const NS = { "cache-control": "no-store" };
const J = (d: any, status = 200) => Response.json(d, { status, headers: NS });
export const goneMsg = (k: DelKind) => `This ${NOUN[k]} was deleted.`;
export const goneRes = (k: DelKind, status = 410) => J({ ok: false, error: "deleted", deleted: true, message: goneMsg(k) }, status);
/** What a repeated delete is told, and what the club's list needs to finish. */
export const againRes = (t: Tomb, b: any) => (b?.staff && b.staff.facilityId !== t.facilityId ? J({ ok: false, error: "other-facility" }, 403)
  : J({ ok: true, deleted: true, already: true, name: t.name, env: t.env, facilityId: t.facilityId, counts: t.counts }));

/** The staff lane of a delete, decided inside the competition's object: its own owner marker + the live role. */
export async function staffMayDelete(env: any, owner: CompOwner, eventEnv: string, staff: any): Promise<{ ok: true; by: Tomb["by"] } | { ok: false; res: Response }> {
  const no = (error: string, message: string, status = 403) => ({ ok: false as const, res: J({ ok: false, error, message }, status) });
  if (owner.kind !== "facility") return no("private-event", "This is a golfer's private event. Only its organizer can delete it.");
  if (owner.facilityId !== String(staff?.facilityId || "")) return no("other-facility", "This event belongs to another club.");
  const v: StaffCheck = await verifyStaff(env, owner, eventEnv, String(staff?.acct || ""), null);
  if (!v.ok) return no(v.reason, staffMsg(v.reason), staffStatus(v.reason));
  return { ok: true, by: { as: "staff", ref: v.actor.ref, role: v.actor.role } };
}
export const organizerBy = async (acct: string): Promise<Tomb["by"]> => ({ as: "organizer", ref: acct ? await staffRef(acct) : "device" });
export const clubOnly = (k: DelKind) => J({ ok: false, error: "club-event", message: `This ${NOUN[k]} is run by a club. Its staff delete it from Course Management.` }, 403);
export const notYours = (k: DelKind) => J({ ok: false, error: "forbidden", message: `Only the ${k === "league" || k === "cup" ? "commissioner" : "organizer"} can delete this ${NOUN[k]}.` }, 403);
export const reasonOf = (b: any) => { const r = String(b?.reason || "").trim().slice(0, 200); return r ? { reason: r } : {}; };
/** Everything the object held except the tombstone (a second run finishes an interrupted one). */
export async function purgeAllBut(storage: DurableObjectStorage, keep: string[]): Promise<void> {
  for (;;) {
    const keys = [...(await storage.list({ limit: 128 + keep.length })).keys()].filter((k) => !keep.includes(k)).slice(0, 128);
    if (!keys.length) return;
    await storage.delete(keys);
  }
}

// ---- an outing or a tournament (inside its GolfRound object) ----
/** Every stored key except the round store's own layout, the test-course gate and what a deleted event still answers with. */
const KEEP = /^(state|deleted|sbx|sbxpass|sbxtix|sjc|sjq|sreg|appliedOps)$|^(sj|ao):/;
async function childDelete(gr: any, code: string, child: string): Promise<Record<string, string> | null> {
  try { const r = await gr.env.GOLF_ROUND.get(gr.env.GOLF_ROUND.idFromName(child)).fetch("https://do/__delete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: true, parent: code }) }); const d: any = await r.json(); return d?.ok ? d.owners || {} : d?.error === "not-found" ? {} : null; } catch { return null; }
}
export async function deleteEventRound(gr: any, b: any): Promise<Response> {
  const s: DurableObjectStorage = gr.ctx.storage, kind = b.kind === "tournament" ? "tournament" as const : "outing" as const;
  // Later rounds of a deleted tournament: finished here, however often it takes. The parent is already closed by then.
  const finish = async (t: Tomb): Promise<Response | null> => {
    const left: string[] = [];
    for (const c of t.children || []) if (!(await childDelete(gr, String(b.code || ""), c))) left.push(c);
    if ((t.children || []).length) { const { children: _c, ...rest } = (await s.get<Tomb>(TOMB)) || t; await s.put(TOMB, left.length ? { ...rest, children: left } : rest); }
    return left.length ? J({ ok: false, error: "rounds-pending", retryable: true, deleted: true, message: "It was deleted, but one of its rounds is still closing. Press Delete again to finish." }, 503) : null;
  };
  const done = await s.get<Tomb>(TOMB);
  if (done) return b.parent ? J({ ok: true, owners: done.owners || {} }) : done.kind !== kind ? J({ ok: false, error: "not-found" }, 404) : (await finish(done)) || againRes(done, b);
  const st0: any = await s.get("state");
  if (!st0 || st0.retired || !st0.outing) return J({ ok: false, error: "not-found", message: `No ${NOUN[kind]} uses this code.` }, 404);
  let by: Tomb["by"], facilityId: string | null = null;
  const env = st0.env === "test" ? "test" : "prod";
  if (b.parent) {
    if (!st0.tourParent || String(st0.tourParent).toUpperCase() !== String(b.parent).toUpperCase()) return J({ ok: false, error: "forbidden" }, 403);
    by = { as: "organizer", ref: "parent" };
  } else {
    if (st0.tourParent || !!st0.tournament !== (kind === "tournament")) return J({ ok: false, error: "not-found", message: `No ${NOUN[kind]} uses this code.` }, 404);
    const owner: CompOwner = kind === "tournament" ? ownerOf("tournament", st0) : st0.orgId ? normOwner({ kind: "facility", facilityId: st0.orgId }) : { kind: "golfer", accountId: null };
    if (b.staff) { const v = await staffMayDelete(gr.env, owner, env, b.staff); if (!v.ok) return v.res; by = v.by; facilityId = String(b.staff.facilityId); }
    else {
      if (owner.kind === "facility") return clubOnly(kind);
      const acct = String(b.acct || ""), tok = await s.get<string>("adminToken");
      const may = kind === "tournament" ? golferOrganizer(owner, await organizerKey(acct)) : (!!acct && (await s.get("creatorAcct")) === acct) || (!!tok && String(b.token || "") === tok);
      if (!may) return notYours(kind);
      by = await organizerBy(acct);
    }
  }
  const tour: any = kind === "tournament" && !b.parent ? await s.get("tour") : null, holes = (x: any) => Object.values(x?.scores || {}).filter((v: any) => v && Object.values(v).some((n) => Number(n) > 0)).length;
  const name = String(tour?.cfg?.name || st0.name || (kind === "tournament" ? "Tournament" : "Outing")).slice(0, 80);
  const count = (st: any) => ({ golfers: tour ? Object.values(tour.entries || {}).filter((e: any) => e?.status !== "withdrawn").length : (st.players || []).length, cards: holes(st), ...(tour ? { rounds: (tour.rounds || []).length || 1, status: String(tour.status || "") } : {}) });
  if (b.confirm !== true) return J({ ok: true, preview: true, name, counts: count(st0) });
  // One turn with scoring: whatever was being saved finishes first, whatever comes after is refused.
  const tomb: Tomb = await gr.withWriteLock(async () => {
    gr.retiredNow = true;
    const st: any = (await s.get("state")) || st0, owners: Record<string, string> = {};
    try { const reg = new RegStore(s); reg.init(); for (const r of (s as any).sql.exec("SELECT id, account_id FROM golfer WHERE own_state='claimed' AND account_id IS NOT NULL").toArray()) owners[String(r.account_id)] = String(r.id); } catch { /* no register */ }
    for (const [a, g] of Object.entries(((await s.get<any>("tourChild"))?.owners || {}) as Record<string, string>)) owners[a] = String(g);
    const t: Tomb = { at: Date.now(), kind, name, env, facilityId, by, counts: count(st), ...reasonOf(b), ...(Object.keys(owners).length ? { owners } : {}), ...(tour ? { children: (tour.rounds || []).slice(1).map((r: any) => String(r?.code || "")).filter(Boolean) } : {}) };
    // `retired` is what every release since the test-club reset already honours, so an older one refuses this event too.
    await s.put({ [TOMB]: t, state: { code: st.code, env: st.env, orgId: st.orgId || null, outing: true, ...(st.tournament ? { tournament: true } : {}), ...(st.owner ? { owner: st.owner } : {}), retired: true, deleted: true, players: [], scores: {}, formats: { net: true } } });
    return t;
  });
  await clearEventRound(gr);
  if (b.parent) return J({ ok: true, owners: tomb.owners || {} });
  const pending = await finish(tomb); if (pending) return pending;
  return J({ ok: true, deleted: true, name, env, facilityId, counts: tomb.counts, accts: Object.keys(tomb.owners || {}) });
}
/** Registration, scoring credentials, positions, invitations and open screens of a deleted event. Repeatable. */
async function clearEventRound(gr: any): Promise<void> {
  const s: DurableObjectStorage = gr.ctx.storage;
  try { const reg = new RegStore(s); reg.init(); reg.disableSignup(); reg.purgeAll(); for (const t of ["walkup_request", "reg_audit", "tour_audit"]) try { (s as any).sql.exec("DELETE FROM " + t); } catch { /* not created here */ } } catch { /* no register */ }
  const keys = [...(await s.list()).keys()].filter((k) => !KEEP.test(k));
  for (let i = 0; i < keys.length; i += 128) await s.delete(keys.slice(i, i + 128));
  gr.lastStore = {}; gr.clearedAt = {};
  for (const ws of gr.ctx.getWebSockets()) { try { ws.send(JSON.stringify({ type: "retired" })); } catch { /* */ } try { ws.close(1000, "retired"); } catch { /* */ } }
  gr.spect.endAll("ended");
}

// ---- the Worker side ----
type Acct = { id: string; secret: string; stub: { fetch(input: string, init?: any): Promise<Response> } };
/** Handed in by index.ts: the round object imports this file, so it must not pull the route modules in. */
type Deps = { accountAuth: (env: Env, request: Request) => Promise<Acct | null>; fileResults: (env: Env, code: string) => Promise<unknown> };
export const compStub = (env: any, kind: DelKind, code: string) => { const ns = kind === "league" ? env.LEAGUE : kind === "cup" ? env.CUP_EVENT : env.GOLF_ROUND; return ns.get(ns.idFromName(code)); };
const post = (stub: any, path: string, body: any, headers: Record<string, string> = {}) => stub.fetch("https://do" + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

/** Take a deleted competition off the lists of the accounts that had it (best effort: those lists also heal themselves). */
async function dropFromAccounts(env: any, kind: DelKind, code: string, accts: string[]): Promise<void> {
  const ids = [...new Set(accts)].filter((x) => /^[A-Za-z0-9_]{1,19}$/.test(x)).slice(0, 400);
  for (let i = 0; i < ids.length; i += 20) await Promise.all(ids.slice(i, i + 20).map((id) => post(env.USER_PROFILE.get(env.USER_PROFILE.idFromName(id)), "/comp-gone", { kind, code }).catch(() => null)));
}
/** A club's list found an entry whose own object says it was deleted: drop it. */
export const healIndex = (env: any, orgId: string, type: DelKind, code: string): Promise<any> => post(env.ORG.get(env.ORG.idFromName(orgId)), "/event-heal", { type, code }).catch(() => null);

export async function handleCompDelete(request: Request, env: Env, ctx: ExecutionContext, path: string, deps: Deps): Promise<Response | null> {
  if (request.method !== "POST" || !path.endsWith("/delete")) return null;
  const E: any = env;
  const club = path.match(/^\/api\/org\/([A-Za-z0-9_-]{1,64})\/(league|cup|outing|tournament)\/([A-Za-z0-9]{3,12})\/delete$/);
  const own = club ? null : path.match(/^\/api\/comp\/(league|cup|outing|tournament)\/([A-Za-z0-9]{3,12})\/delete$/);
  if (!club && !own) return null;
  const a = await deps.accountAuth(env, request);
  if (!a) return J({ ok: false, error: "sign-in-required", message: "Sign in to your GS2 account to do that." }, 401);
  if ((await rateLimited(env, [{ key: "comp-del:" + a.id, windowMs: 600000, max: 120 }])).limited) return J({ ok: false, error: "rate-limited", message: "Too many requests. Try again in a few minutes." }, 429);
  const kind = (club ? club[2] : own![1]) as DelKind, code = (club ? club[3] : own![2]).toUpperCase();
  const b = await request.json<any>().catch(() => ({})), confirm = b?.confirm === true;
  const orgId = club ? club[1] : "";
  if (club && (!E.ORG || (E.COURSE_MGMT !== "pilot" && E.COURSE_MGMT !== "ga"))) return J({ ok: false, error: "not-enabled" }, 503);
  // A request made from personal golf never uses club authority.
  if (club && request.headers.get("x-gs-ctx") === "golfer") return J({ ok: false, error: "forbidden", message: "Open it from Course Management to delete it." }, 403);
  const body = { kind, code, ...reasonOf(b), ...(club ? { staff: { acct: a.id, facilityId: orgId } } : { acct: a.id, token: String(b?.token || "").slice(0, 80) }) };
  let s = 503, d: any = null;
  const send = (confirm: boolean) => post(compStub(E, kind, code), "/__delete", { ...body, confirm }, club ? {} : { "x-league-acct": a.id, "x-league-admin": String(b?.token || "").slice(0, 80), "x-gs-ctx": "golfer" });
  try {
    if (confirm && kind === "tournament") { // official results reach each golfer's own history before the event goes
      const p = await send(false), j: any = await p.json().catch(() => null);
      if (j?.ok && j.preview && ["finalized", "corrected"].includes(String(j.counts?.status))) await deps.fileResults(env, code).catch(() => 0);
    }
    const r = await send(confirm);
    s = r.status; d = await r.json().catch(() => null);
  } catch { /* the object could not answer: nothing was changed */ }
  if (!d) return J({ ok: false, error: "unavailable", retryable: true, message: "Couldn't reach it just now. Nothing was deleted. Try again in a moment." }, s === 404 ? 404 : 503);
  if (!d.ok) return J(d, s);
  const { accts, facilityId: _f, env: _e, ...out } = d;
  if (!confirm) return J(out);
  if (club) {
    let listed = false;
    for (let i = 0; i < 3 && !listed; i++) {
      try { const r = await post(E.ORG.get(E.ORG.idFromName(orgId)), "/event-delete", { type: kind, code, name: d.name, counts: d.counts }, { "x-actor": a.id }); const j: any = await r.json().catch(() => null); listed = !!j?.ok; if (r.status === 403) break; } catch { /* again */ }
    }
    if (!listed) return J({ ok: false, error: "list-pending", retryable: true, deleted: true, message: "It was deleted, but your club's list has not caught up. Press Delete again to finish." }, 503);
  }
  if (!d.already) ctx.waitUntil(post(a.stub, "/acctlog", { op: "competition-deleted", detail: { kind, code, name: d.name, ...(orgId ? { club: orgId } : {}) } }).then(() => null, () => null));
  if (Array.isArray(accts) && accts.length) ctx.waitUntil(dropFromAccounts(E, kind, code, accts));
  return J(out);
}

/** An account's own list may name a competition only while it exists, and a club's only when that golfer is in it. An
 *  object that cannot be asked (or an old code nobody can resolve) is left to the list as before. */
export async function listRefusal(env: any, kind: "league" | "cup", codeIn: unknown, acct: string): Promise<Response | null> {
  const code = String(codeIn || "").toUpperCase(); if (!/^[A-Z0-9]{3,12}$/.test(code)) return null;
  let d: any = null;
  try { d = await (await post(compStub(env, kind, code), kind === "league" ? "/__who" : "/sched", { accountId: acct })).json(); } catch { return null; }
  if (d?.error === "deleted") return goneRes(kind);
  return d?.ok && d.club && !d.on ? J({ ok: false, error: "not-a-participant", message: `A club runs this ${NOUN[kind]}. It shows in your own list once you join it.` }, 409) : null;
}
