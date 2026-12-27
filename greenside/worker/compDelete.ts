/// <reference types="@cloudflare/workers-types" />
// P15-E — deleting a whole competition (league, Ryder Cup, outing, tournament). Before this there was no way to: a
// league whose only season was deleted stayed in Course Management for good.
//
//   POST /api/comp/:kind/:code/delete              a golfer's own competition (its commissioner / organizer)
//   POST /api/org/:orgId/:kind/:code/delete        a club's competition (staff who manage events)
//     {}                -> { preview: true, name, counts, official }   what would go; never changes anything
//     { confirm: true } -> { deleted: true }                           repeatable: a second call finishes the first
//     { archive: true | false } -> { archived }                        final results: out of the lists, nothing lost
//
// FINAL RESULTS ARE NEVER DELETED. A league with a finalized week, a finalized Cup, a tournament whose result is official
// and an outing that was ended or has a finished card (a golfer's or a team's) answer { error: "official" }: they can only
// be archived. ONCE FINAL, ALWAYS KEPT: reopening a week or a Cup to correct it, or removing the card that made an outing
// final, does not make it deletable (`officialAt`, `hadFinal`). The rule is asked inside the competition's own object, in
// the same turn as the deletion.
//
// Every request, the repeated one included, is authorized first, by the same rule: staff by their live role in the club
// that ran it, a golfer by being the account (or holding the host key) that could delete it.
//
// Order: the competition's own object first (it checks the permission itself), then the club's list. The object keeps a
// small tombstone under its code for good, so a late score, a queued change, an old invitation or a re-registration is
// answered "deleted" and can never bring it back. What is still to be cleared is written WITH the tombstone (`purge`,
// `children`, `accts`) and finished by whichever comes first: the same request, pressing Delete again, or the object's own
// alarm. Lists also drop an entry whose object says deleted.
//
// The tombstone, what hides the competition and the alarm are ONE transaction (`bury`), which never replaces a tombstone
// that is already there: of two first requests at the same moment the second one only finishes what the first one started.
import type { Env } from "./GolfRound";
import { rateLimited } from "./ratelimit.ts";
import { staffMsg, staffRef, staffStatus, verifyStaff, type StaffCheck } from "./facsec8.ts";
import { golferOrganizer, normOwner, organizerKey, ownerOf, type CompOwner } from "./facilityAuth.ts";
import { RegStore } from "./registration.ts";
import { cardsIn, outingFinal } from "../src/lib/outingFinal.ts";

export type DelKind = "league" | "cup" | "outing" | "tournament";
export const TOMB = "deleted"; // storage key in the competition's object
export type Tomb = { at: number; kind: DelKind; code?: string; name: string; env: string; facilityId: string | null; by: { as: "staff" | "organizer"; ref: string; role?: string }; counts: Record<string, number | string | boolean>; reason?: string;
  /** who may repeat it (golfer's own): one-way account refs, and the host key it was deleted with */ may?: string[]; key?: string; /** a later round: its tournament */ parent?: string;
  /** still to do */ purge?: 1; children?: string[]; accts?: string[]; /** golfer -> place, for a card not sent yet */ owners?: Record<string, string> };
const NOUN: Record<DelKind, string> = { league: "league", cup: "Ryder Cup", outing: "outing", tournament: "tournament" };
const NS = { "cache-control": "no-store" };
const J = (d: any, status = 200) => Response.json(d, { status, headers: NS });
export const goneMsg = (k: DelKind) => `This ${NOUN[k]} was deleted.`;
export const goneRes = (k: DelKind, status = 410) => J({ ok: false, error: "deleted", deleted: true, message: goneMsg(k) }, status);
const refOf = async (s: string): Promise<string> => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("gs2-del:" + s)))].slice(0, 12).map((x) => x.toString(16).padStart(2, "0")).join("");
/** Remembered with the tombstone of a golfer's own competition, so that a repeat is authorized like the first request. */
export async function mayAgain(accts: unknown[], key: unknown): Promise<Pick<Tomb, "may" | "key">> {
  const may = await Promise.all([...new Set(accts.map((a) => String(a || "")).filter(Boolean))].slice(0, 40).map((a) => staffRef(a)));
  return { ...(may.length ? { may } : {}), ...(key ? { key: await refOf(String(key)) } : {}) };
}
/** A request about a competition that is already deleted. Refused exactly as it was before the deletion: no name, no
 *  counts, and nothing is retried for somebody who may not delete it. */
export async function mayRepeat(env: any, t: Tomb, b: any): Promise<Response | null> {
  if (b?.staff) { const v = await staffMayDelete(env, t.facilityId ? normOwner({ kind: "facility", facilityId: t.facilityId }) : { kind: "golfer", accountId: null }, t.env, b.staff); return v.ok ? null : v.res; }
  if (t.facilityId) return clubOnly(t.kind);
  const acct = String(b?.acct || ""), key = String(b?.token || "");
  return (acct && (t.may || []).includes(await staffRef(acct))) || (key && t.key && t.key === (await refOf(key))) ? null : notYours(t.kind);
}
export const unfinished = (t: Tomb | null | undefined): boolean => !!t && (!!t.purge || !!t.children?.length || !!t.accts?.length);
const again = (t: Tomb) => ({ name: t.name, env: t.env, facilityId: t.facilityId, counts: t.counts });
/** The whole answer to a delete of something already deleted. `finish` runs only for an authorized, confirmed request. */
export async function repeatDelete(env: any, t: Tomb, b: any, finish: () => Promise<Tomb>): Promise<Response> {
  const no = await mayRepeat(env, t, b); if (no) return no;
  if ("archive" in (b || {})) return goneRes(t.kind);
  if (b?.confirm !== true) return J({ ok: true, preview: true, deleted: true, already: true, finishing: unfinished(t), ...again(t) }); // a question never changes anything
  const left = await finish();
  return left.children?.length || left.purge ? roundsPending() : J({ ok: true, deleted: true, already: true, ...again(t) });
}
const roundsPending = () => J({ ok: false, error: "finishing", retryable: true, deleted: true, message: "It was deleted. Clearing what it held is still finishing; GS2 keeps going by itself." }, 503);
export const FINAL_ERR = "official";
/** Final results are kept. */
export const finalRes = (k: DelKind, name: string) => J({ ok: false, error: FINAL_ERR, official: true, name, message: `This ${NOUN[k]} has had final results, so it is kept. You can archive it.` }, 409);
export const notFinalRes = (k: DelKind) => J({ ok: false, error: "not-final", message: `This ${NOUN[k]} has no final results yet. Delete it if you don't need it.` }, 409);
export const ALARM_MS = 15000;
/** The one way to write a tombstone. Everything is stored together or not at all: the tombstone, `also` (what hides the
 *  competition) and the alarm that finishes it. Answers the tombstone that was already there, untouched, or null. `make`
 *  is asked inside the transaction, so it judges what is stored then; a Response from it means "not deleted". */
export async function bury(s: DurableObjectStorage, alarmMs: number, make: (t: DurableObjectTransaction) => Promise<Tomb | Response>, also: (t: DurableObjectTransaction) => Promise<unknown>): Promise<{ had: Tomb } | { no: Response } | { tomb: Tomb }> {
  let out: { had: Tomb } | { no: Response } | { tomb: Tomb } | null = null;
  await s.transaction(async (t) => {
    const had = await t.get<Tomb>(TOMB); if (had) { out = { had }; return; }
    const m = await make(t); if (m instanceof Response) { out = { no: m }; return; }
    await t.put(TOMB, m); await also(t); await t.setAlarm(Date.now() + alarmMs); out = { tomb: m };
  });
  return out!;
}
/** Take finished work off the tombstone, and only that: two runs at once can repeat work, never forget it. */
async function doneWith(s: DurableObjectStorage, d: { purge?: boolean; children?: string[]; accts?: string[] }): Promise<Tomb> {
  let n!: Tomb;
  await s.transaction(async (t) => {
    n = { ...(await t.get<Tomb>(TOMB))! }; if (d.purge) delete n.purge;
    for (const k of ["children", "accts"] as const) if (d[k]?.length && n[k]) { const left = n[k]!.filter((x) => !d[k]!.includes(x)); if (left.length) n[k] = left; else delete n[k]; }
    await t.put(TOMB, n);
  });
  return n;
}
/** The official result as it stood, kept before a reopened week or Cup is corrected. */
export const keepResult = (s: DurableObjectStorage, id: string, at: number, result: unknown, by: string, reason: string) => s.put(`final:${id}:${at}`, { at, by, reason, reopenedAt: Date.now(), result });

/** Take a deleted competition off the lists of the accounts that had it; answers the accounts still to do. */
export async function dropFromAccounts(env: any, kind: DelKind, code: string, accts: string[]): Promise<string[]> {
  const ids = [...new Set(accts)].filter((x) => /^[A-Za-z0-9_]{1,19}$/.test(x)), left: string[] = [];
  for (let i = 0; i < ids.length; i += 20) await Promise.all(ids.slice(i, i + 20).map(async (id) => { try { const r = await post(env.USER_PROFILE.get(env.USER_PROFILE.idFromName(id)), "/comp-gone", { kind, code }); if (!r.ok) left.push(id); } catch { left.push(id); } }));
  return left;
}
/** Leagues and Cups: finish what a tombstone still lists. Safe to run twice or at the same time; each part is marked done
 *  only after it is done. The accounts' lists never hold the answer up. */
export async function finishComp(ctx: DurableObjectState, env: any, o: { crash?: string } = {}): Promise<Tomb> {
  const s = ctx.storage, t = (await s.get<Tomb>(TOMB))!;
  let now = t;
  if (t.purge) { await purgeAllBut(s, [TOMB]); if (o.crash === "purge") throw new Error("test crash"); now = await doneWith(s, { purge: true }); }
  if (o.crash === "ack") throw new Error("test crash"); // done, but the answer is lost
  if (now.accts?.length) ctx.waitUntil(finishAccts(s, env).catch(() => null));
  return now;
}
export async function finishAccts(s: DurableObjectStorage, env: any): Promise<void> {
  const t = await s.get<Tomb>(TOMB); if (!t?.accts?.length) return;
  const left = await dropFromAccounts(env, t.kind, String(t.code || ""), t.accts);
  await doneWith(s, { accts: t.accts.filter((a) => !left.includes(a)) });
}
/** The object's own alarm: an interrupted deletion finishes although nobody presses anything. */
export async function deletionAlarm(ctx: DurableObjectState, env: any): Promise<void> {
  const t = await ctx.storage.get<Tomb>(TOMB); if (!unfinished(t)) return;
  try { await finishComp(ctx, env); await finishAccts(ctx.storage, env); } finally { if (unfinished(await ctx.storage.get<Tomb>(TOMB))) await ctx.storage.setAlarm(Date.now() + 60000); }
}
/** Tests only: stop at a named point, as an eviction would. */
export const crashAt = (env: any, b: any): string => (env?.TEST_MODE === "1" ? String(b?.crash || "") : "");
export const alarmIn = (env: any, b: any): number => (env?.TEST_MODE === "1" && Number(b?.alarmMs) > 0 ? Number(b.alarmMs) : ALARM_MS);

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
/** A tournament's official result is never withdrawn: a correction publishes a new version. */
const tourFinal = (tour: any): boolean => !!tour && (!!tour.official || !!tour.officialLog?.length || ["finalized", "corrected"].includes(String(tour.status)));
export const HAD_FINAL = "hadFinal";
/** Asked of an outing before anything that can take a score, a golfer or a group out of it: a result it has now is
 *  remembered, so clearing or moving a card later does not make the outing deletable. */
export async function noteFinal(gr: any, st: any): Promise<void> {
  if (!st?.outing || st.tournament || st.tourParent || st.retired || gr.hadFinal) return;
  const s: DurableObjectStorage = gr.ctx.storage;
  if (await s.get(HAD_FINAL)) { gr.hadFinal = true; return; }
  if (!outingFinal(st, !!(await s.get("posEnded"))) || gr.retiredNow) return;
  await s.put(HAD_FINAL, { at: Date.now() }); gr.hadFinal = true;
}
/** Finish what the tombstone lists: this object's own records, a tournament's later rounds, then the golfers' lists. */
async function finishEvent(gr: any, code: string, crash = ""): Promise<Tomb> {
  const s: DurableObjectStorage = gr.ctx.storage;
  let t = (await s.get<Tomb>(TOMB))!; gr.retiredNow = true;
  if (t.purge) { await clearEventRound(gr, crash); if (crash === "purge") throw new Error("test crash"); t = await doneWith(s, { purge: true }); }
  for (const [i, c] of (t.children || []).entries()) { // each one is marked done as soon as it is
    if (crash === "child" || (crash === "child2" && i > 0)) continue;
    if (await childDelete(gr, String(t.code || code), c)) t = await doneWith(s, { children: [c] });
  }
  if (t.accts?.length) gr.ctx.waitUntil(finishAccts(s, gr.env).catch(() => null));
  return t;
}
/** From GolfRound.alarm(): answers when to come back, or null when there is nothing left. */
export async function eventAlarm(gr: any): Promise<number | null> {
  const s: DurableObjectStorage = gr.ctx.storage; if (!unfinished(await s.get<Tomb>(TOMB))) return null;
  try { await finishEvent(gr, ""); await finishAccts(s, gr.env); } catch { /* again later */ }
  return unfinished(await s.get<Tomb>(TOMB)) ? 60000 : null;
}
export async function deleteEventRound(gr: any, b: any): Promise<Response> {
  const kind = b.kind === "tournament" ? "tournament" as const : "outing" as const, code = String(b.code || "").toUpperCase();
  const deleted = async (done: Tomb): Promise<Response> => {
    if (b.parent) { if (done.parent !== String(b.parent).toUpperCase()) return J({ ok: false, error: "forbidden" }, 403); if (unfinished(done)) await finishEvent(gr, code); return J({ ok: true, owners: done.owners || {} }); }
    return done.parent || done.kind !== kind ? J({ ok: false, error: "not-found" }, 404) : repeatDelete(gr.env, done, b, () => finishEvent(gr, code, crashAt(gr.env, b)));
  };
  const done = await gr.ctx.storage.get(TOMB) as Tomb | undefined; if (done) return deleted(done);
  // Everything that changes something is decided and written in ONE turn with scoring and with other deletions: rights,
  // tombstone and final results are read there, not before it. `settle`: a question that waits for that turn.
  const r: Response | { had: Tomb } | { tomb: Tomb } = b.confirm === true || "archive" in b || b.settle ? await gr.withWriteLock(() => decideEvent(gr, b, kind, code)) : await decideEvent(gr, b, kind, code);
  if (r instanceof Response) return r;
  if ("had" in r) return deleted(r.had);
  const t = r.tomb, crash = crashAt(gr.env, b);
  if (crash === "tomb") throw new Error("test crash");
  const left = await finishEvent(gr, code, crash);
  if (crash === "ack") throw new Error("test crash"); // done, but the answer is lost
  if (b.parent) return J({ ok: true, owners: t.owners || {} });
  if (left.children?.length) return roundsPending();
  return J({ ok: true, deleted: true, name: t.name, env: t.env, facilityId: t.facilityId, counts: t.counts });
}
async function decideEvent(gr: any, b: any, kind: "outing" | "tournament", code: string): Promise<Response | { had: Tomb } | { tomb: Tomb }> {
  const s: DurableObjectStorage = gr.ctx.storage, had = await s.get<Tomb>(TOMB); if (had) return { had };
  const st0: any = await s.get("state");
  if (!st0 || st0.retired || !st0.outing) return J({ ok: false, error: "not-found", message: `No ${NOUN[kind]} uses this code.` }, 404);
  let by: Tomb["by"], facilityId: string | null = null, repeat: Pick<Tomb, "may" | "key"> = {};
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
      const acct = String(b.acct || ""), tok = await s.get<string>("adminToken"), host = await s.get<string>("creatorAcct");
      const mine = kind === "tournament" ? golferOrganizer(owner, await organizerKey(acct)) : !!acct && host === acct, byKey = kind !== "tournament" && !!tok && String(b.token || "") === tok;
      if (!mine && !byKey) return notYours(kind);
      by = await organizerBy(acct); repeat = await mayAgain(mine ? [acct] : [host], byKey ? tok : "");
    }
  }
  const tourNow = async (): Promise<any> => (kind === "tournament" && !b.parent ? await s.get("tour") : null);
  const tour0 = await tourNow(), name = String(tour0?.cfg?.name || st0.name || (kind === "tournament" ? "Tournament" : "Outing")).slice(0, 80);
  const final = async (st: any, tour: any) => !b.parent && (kind === "tournament" ? tourFinal(tour) : !!(await s.get(HAD_FINAL)) || outingFinal(st, !!(await s.get("posEnded"))));
  if ("archive" in b) {
    if (b.archive === true && !(await final(st0, tour0))) return notFinalRes(kind);
    if (b.archive === true) await s.put("archived", { at: Date.now(), by }); else await s.delete("archived");
    if (["ack", "lost"].includes(crashAt(gr.env, b))) throw new Error("test crash");
    return J({ ok: true, archived: b.archive === true, name, env, facilityId });
  }
  const count = (st: any, tour: any) => ({ golfers: tour ? Object.values(tour.entries || {}).filter((e: any) => e?.status !== "withdrawn").length : (st.players || []).length, cards: cardsIn(st).length, ...(tour ? { rounds: (tour.rounds || []).length || 1, status: String(tour.status || "") } : {}) });
  if (b.confirm !== true) return J({ ok: true, preview: true, name, counts: count(st0, tour0), official: await final(st0, tour0), archived: !!(await s.get("archived")) });
  const owners: Record<string, string> = {}; // whatever was being saved has finished; whatever comes after is refused
  try { const reg = new RegStore(s); reg.init(); for (const r of (s as any).sql.exec("SELECT id, account_id FROM golfer WHERE own_state='claimed' AND account_id IS NOT NULL").toArray()) owners[String(r.account_id)] = String(r.id); } catch { /* no register */ }
  for (const [a, g] of Object.entries(((await s.get<any>("tourChild"))?.owners || {}) as Record<string, string>)) owners[a] = String(g);
  const reason = reasonOf(b);
  try {
    const r = await bury(s, alarmIn(gr.env, b), async () => {
      const st: any = (await s.get("state")) || st0, tour = await tourNow(); if (await final(st, tour)) return finalRes(kind, name); // decided here, not when the question was asked
      gr.retiredNow = true;
      const kids = (tour?.rounds || []).slice(1).map((x: any) => String(x?.code || "")).filter(Boolean), accts = b.parent ? [] : Object.keys(owners);
      return { at: Date.now(), kind, code: String(st.code || code).toUpperCase(), name, env, facilityId, by, counts: count(st, tour), ...reason, ...repeat, ...(b.parent ? { parent: String(b.parent).toUpperCase() } : {}), ...(Object.keys(owners).length ? { owners } : {}), purge: 1, ...(kids.length ? { children: kids } : {}), ...(accts.length ? { accts } : {}) };
    }, async (t) => {
      // `retired` is what every release since the test-club reset already honours, so an older one refuses this event too.
      const st = st0; await t.put("state", { code: st.code, env: st.env, orgId: st.orgId || null, outing: true, ...(st.tournament ? { tournament: true } : {}), ...(st.owner ? { owner: st.owner } : {}), retired: true, deleted: true, players: [], scores: {}, formats: { net: true } });
      if (crashAt(gr.env, b) === "before") throw new Error("test crash"); // nothing of it is stored
    });
    return "no" in r ? r.no : r;
  } catch (e) { gr.retiredNow = false; throw e; } // not deleted: the event goes on
}
/** Registration, scoring credentials, positions, invitations and open screens of a deleted event. Repeatable. */
async function clearEventRound(gr: any, crash = ""): Promise<void> {
  const s: DurableObjectStorage = gr.ctx.storage;
  for (const ws of gr.ctx.getWebSockets()) { try { ws.send(JSON.stringify({ type: "retired" })); } catch { /* */ } try { ws.close(1000, "retired"); } catch { /* */ } }
  const reg = new RegStore(s); reg.init(); reg.disableSignup(); reg.purgeAll(); // a failure here leaves `purge` set, so it is done again
  for (const t of ["walkup_request", "reg_audit", "tour_audit"]) try { (s as any).sql.exec("DELETE FROM " + t); } catch { /* not created here */ }
  if (crash === "clear") throw new Error("test crash");
  const keys = [...(await s.list()).keys()].filter((k) => !KEEP.test(k));
  for (let i = 0; i < keys.length; i += 128) await s.delete(keys.slice(i, i + 128));
  gr.lastStore = {}; gr.clearedAt = {};
  gr.spect.endAll("ended");
}

// ---- the Worker side ----
type Acct = { id: string; secret: string; stub: { fetch(input: string, init?: any): Promise<Response> } };
/** Handed in by index.ts: the round object imports this file, so it must not pull the route modules in. */
type Deps = { accountAuth: (env: Env, request: Request) => Promise<Acct | null> };
export const compStub = (env: any, kind: DelKind, code: string) => { const ns = kind === "league" ? env.LEAGUE : kind === "cup" ? env.CUP_EVENT : env.GOLF_ROUND; return ns.get(ns.idFromName(code)); };
const post = (stub: any, path: string, body: any, headers: Record<string, string> = {}) => stub.fetch("https://do" + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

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
  const b = await request.json<any>().catch(() => ({})), archive = typeof b?.archive === "boolean" ? b.archive as boolean : null, confirm = archive === null && b?.confirm === true;
  const orgId = club ? club[1] : "";
  if (club && (!E.ORG || (E.COURSE_MGMT !== "pilot" && E.COURSE_MGMT !== "ga"))) return J({ ok: false, error: "not-enabled" }, 503);
  // A request made from personal golf never uses club authority.
  if (club && request.headers.get("x-gs-ctx") === "golfer") return J({ ok: false, error: "forbidden", message: "Open it from Course Management to do that." }, 403);
  const body = { kind, code, ...reasonOf(b), ...(club ? { staff: { acct: a.id, facilityId: orgId } } : { acct: a.id, token: String(b?.token || "").slice(0, 80) }), ...(E.TEST_MODE === "1" && b?.crash ? { crash: b.crash, alarmMs: b.alarmMs } : {}) };
  /** null: the object gave no answer, so nothing is known about what it did. */
  const send = async (more: any): Promise<{ s: number; d: any } | null> => {
    try { const r = await post(compStub(E, kind, code), "/__delete", { ...body, ...more }, club ? {} : { "x-league-acct": a.id, "x-league-admin": String(b?.token || "").slice(0, 80), "x-gs-ctx": "golfer" }); const d: any = await r.json().catch(() => null); return d && typeof d === "object" && "ok" in d ? { s: r.status, d } : r.status === 404 ? { s: 404, d: { ok: false, error: "not-found", message: `No ${NOUN[kind]} uses this code.` } } : null; } catch { return null; }
  };
  let r = await send(archive !== null ? { archive } : { confirm });
  if (!r && archive !== null) r = await send({ archive, ...(b?.crash === "ack" ? { crash: "" } : {}) }); // its answer was lost: archiving twice is archiving once
  if (!r) {
    if (archive !== null) return J({ ok: false, error: "unknown", retryable: true, message: `GS2 couldn't confirm whether it was ${archive ? "archived" : "restored"}. Try again in a moment: repeating it is safe.` }, 503);
    if (!confirm) return J({ ok: false, error: "unavailable", retryable: true, message: "Couldn't reach it just now. Nothing was changed. Try again in a moment." }, 503);
    // The deletion may or may not have happened: ask, after whatever is still running, and say which.
    const q = await send({ confirm: false, crash: "", settle: true });
    if (q?.d?.deleted) return J({ ok: false, error: "finishing", retryable: true, deleted: true, message: "It was deleted. Clearing what it held is still finishing; GS2 keeps going by itself." }, 503);
    if (q?.d?.ok) return J({ ok: false, error: "not-deleted", retryable: true, message: "It was not deleted. Try again in a moment." }, 503);
    return J({ ok: false, error: "unknown", retryable: true, message: "GS2 couldn't confirm whether it was deleted. Press Delete again in a moment: repeating it is safe." }, 503);
  }
  const d = r.d;
  if (!d.ok) return J(d, r.s);
  const { facilityId: _f, env: _e, ...out } = d;
  if (archive === null && !confirm) return J(out);
  if (club) {
    let listed = false;
    for (let i = 0; i < 3 && !listed; i++) {
      try { const l = await post(E.ORG.get(E.ORG.idFromName(orgId)), archive !== null ? "/event-archive" : "/event-delete", { type: kind, code, name: d.name, ...(archive !== null ? { on: archive } : { counts: d.counts }) }, { "x-actor": a.id }); const j: any = await l.json().catch(() => null); listed = !!j?.ok; if (l.status === 403) break; } catch { /* again */ }
    }
    if (!listed) return archive !== null ? J({ ok: false, error: "list-pending", retryable: true, archived: archive, message: `It was ${archive ? "archived" : "restored"}, but your club's list has not caught up. Press ${archive ? "Archive" : "Restore"} again to finish.` }, 503)
      : J({ ok: false, error: "list-pending", retryable: true, deleted: true, message: "It was deleted, but your club's list has not caught up. Press Delete again to finish." }, 503);
  } else if (archive !== null) { const l = await post(a.stub, "/comp-archive", { kind, code, on: archive }).catch(() => null); if (!l?.ok) return J({ ok: false, error: "list-pending", retryable: true, archived: archive, message: `It was ${archive ? "archived" : "restored"}, but your list has not caught up. Press ${archive ? "Archive" : "Restore"} again to finish.` }, 503); }
  if (confirm && !d.already) ctx.waitUntil(post(a.stub, "/acctlog", { op: "competition-deleted", detail: { kind, code, name: d.name, ...(orgId ? { club: orgId } : {}) } }).then(() => null, () => null));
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
