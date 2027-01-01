/// <reference types="@cloudflare/workers-types" />

import {
  can, canChangeRole, wouldRemoveLastOwner, canApplyOwnershipTransfer, normEnv,
  type OrgRole, type OrgMembership, type EnvClass,
} from "./org";
import { normPaceSettings, assignTracking, type TvRegistry, type TvKeyIn } from "../src/lib/pace";
import { normSim, simRunning, isSimCode, SIM_MAX_GROUPS, SIM_SPEEDS, type SimCfg } from "./sandboxSim.ts"; // P13 (workstream D)
import { SANDBOX_ORG_ID } from "./sandboxCourse.ts";
import { pruneTombs, consentedKeys, withdrawnSince, type WdMap } from "../src/lib/paceConsent"; // WS-CID consent
import { WORD_MS } from "./courseAccess";
import { losesManagement, runIntent, intentStatus, revBackoff, staffRef, type RevIntent } from "./facsec8"; // FACSEC8

// One Durable Object per organization (addressed by idFromName(orgId)). It is the AUTHORITATIVE
// source for membership and permissions (ChatGPT §5): every mutating call names the acting account in
// the "x-actor" header — set by the Worker only after it has proven that account's id+secret — and the
// DO looks the actor's role up here and enforces the action. There is no cached role anywhere, so a
// revoked staffer loses access on the very next request. UserProfile keeps only a convenience copy of
// "which orgs am I in" and never authorizes.
//
// Carries an immutable env classification (test|prod) for the permanent sandbox, and a `plan`
// entitlement field as a payment-ready seam — no payment logic, money movement, or financial data.

type OrgMeta = {
  orgId: string;
  name: string;
  createdAt: number;
  env: EnvClass;            // immutable after creation; sandbox data never mixes with real data
  plan: string;             // entitlement seam (default "free"); NOT billing — no payments wired
  branding: { displayName?: string; logoRef?: string; colors?: string[] };
};
// startsAt/tz are OPTIONAL additive scheduling fields (A.1). Absent ⇒ the event is "Not scheduled";
// createdAt is never substituted for a schedule. tz is an IANA zone name for display.
type EventRef = { type: "outing" | "league" | "cup" | "tournament"; code: string; name: string; env: EnvClass; createdAt: number; startsAt?: number; tz?: string; pub?: string; regNonce?: number; /** P15: finished and put away by staff; still the club's, still in its reports */ archivedAt?: number; /** P18 M6: the outing this one repeats (the code of the first), on every one of the row */ series?: string };
type Transfer = { toAccountId: string; accepted: boolean; initiatedAt: number };
// P5 — ranger contact marks. Latest mark per outing group ("<code>:<group>") + a bounded audit trail of
// every mark/clear (who + when). Kept in this org's own storage (no new DO class, no migration).
type RangerMark = { at: number; by: string };
type RangerAudit = { code: string; group: string; action: "contacted" | "clear" | "seen" | StaffAct; at: number; by: string; hole?: number };
// the starter and the ranger, besides a sighting: sent off, finished, and either taken back; a note for the other staff
type StaffAct = "out" | "notout" | "in" | "notin" | "note"; const STAFF_ACTS = ["out", "notout", "in", "notin", "note"], NOTE_MAX = 140;
// WS-F — a ranger's physical sighting of a group on a hole (latest per "<code>:<group>"), the "observed"
// provenance on the live board. Same retention as contact marks.
type RangerSeenRec = { hole: number; at: number; by: string; out?: number; in?: number; note?: { text: string; at: number; by: string } };
// WS-F — consent withdrawal (a shared round's host / commissioner stops sharing, or staff remove it): every
// club-side record keyed by that round's code is purged or de-identified in this org's own storage:
//   ranger marks + sightings          deleted;
//   ranger audit entries              de-identified (code -> "WITHDRAWN", group/hole dropped; the staff
//                                     action, time and actor stay for staff accountability and contact counts);
//   tracking-number registry entries  re-keyed to an anonymous tombstone that keeps the number reserved until
//                                     its normal 36 h expiry, so the number is never handed to another group
//                                     while a screen may still show it, and nothing links it to the round.
// The round's own progression stamps are deleted at the round's / Cup's object (see pace-attach / detach).
const WITHDRAWN = "WITHDRAWN";
const SAME_MS = 60_000; // the same thing said again within a minute is said once
const RANGER_KEEP_MS = 24 * 3600 * 1000;
const lastMark = (r?: RangerSeenRec) => Math.max(r?.at || 0, r?.out || 0, r?.in || 0, r?.note?.at || 0);
const RANGER_AUDIT_CAP = 2000;
// F2 — rounds shared with this club for pace by their host (everyday / league rounds) or a Cup's commissioner.
// Kept apart from `events` (which is the org's OWNED event index used by reset/retire flows): a shared round is
// never owned by the club. Each read re-verifies the round's own consent record. Bounded; oldest drop first.
type PaceLink = { type: "round" | "cup"; code: string; at: number; epoch?: number }; // LGCID: epoch = the round/Cup consent period
const PACE_LINK_CAP = 300;
// DISPLAY-B — the club's course for its displays: a CATALOG identity (canonical id), never geometry. `at` is the
// catalog's coordinate, kept only so a group is drawn on this course when its round is played here.
type DisplayCourse = { cid: string; name: string; at: [number, number] | null; setAt: number; by: string; auto: boolean; layout?: string | null };
function normDisplayCourse(b: any, by: string, auto: boolean): DisplayCourse | null {
  const cid = String(b?.cid || ""); if (!/^[A-Za-z0-9_:.-]{1,80}$/.test(cid)) return null;
  const la = Number(b?.at?.[0]), ln = Number(b?.at?.[1]);
  // GAP3 — composed nines ("n:red+white"): the played combination of a facility with named nines; the Worker has
  // already had the catalog confirm it. Anything else is the course's own numbering.
  const layout = typeof b?.layout === "string" && /^n:[a-z0-9]{1,16}(\+[a-z0-9]{1,16}){0,3}$/.test(b.layout) ? b.layout : null;
  return { cid, name: String(b?.name || "Course").slice(0, 120), at: Array.isArray(b?.at) && Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180 ? [la, ln] : null, setAt: Date.now(), by: String(by || "").slice(0, 80), auto, ...(layout ? { layout } : {}) };
}
// GAP3 — a club with more than one course (or a facility of composed nines): the FIRST is the default every display
// draws; the others can be chosen per display. Stored as `displayCourse` (default, unchanged key) + `displayCoursesMore`.
const DISPLAY_COURSES_MAX = 8;
const sameDc = (a: { cid: string; layout?: string | null }, b: { cid: string; layout?: string | null }) => a.cid === b.cid && (a.layout || null) === (b.layout || null);
// GAP3 — clubhouse displays hold ONE hibernating socket on the club's own object (tag "disp"): the club is told when
// a group first goes out, so a quiet display re-reads at once instead of waiting for its quiet timer. Nothing is sent
// on it but that nudge; it costs nothing while idle.
const DISP_TAG = "disp", DISP_MAX = 60;
// Constant-time string compare (display-key hash check): no early exit on the first differing character.
function sameHash(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string" || !a || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
/** Which role an answer of this club rests on (worker/lastRole.ts reads it, and asks again before the answer leaves the Worker). */
const roleTag = (acct: string, role: string | null | undefined): Record<string, string> => (acct && role ? { "x-role": String(role), "x-role-of": acct.replace(/[^\x21-\x7e]/g, "").slice(0, 120) } : {});
const PACE_TYPES = new Set(["outing", "tournament", "league", "cup"]); // [P15-LIVE] every format the club runs is on its board
// WS-CID consent — every step is idempotent (a re-run finds nothing left to delete / de-identify / re-key), so a
// purge interrupted part-way is completed by simply running it again. `crashAfter` is a TEST_MODE-only seam that
// throws after that many committed steps (failure injection for the interrupted-purge tests).
async function purgeCode(storage: DurableObjectStorage, codeIn: string, crashAfter: number | null = null): Promise<{ marks: number; seen: number; audit: number; tv: number }> {
  const code = String(codeIn || "").toUpperCase();
  const pre = code + ":";
  const out = { marks: 0, seen: 0, audit: 0, tv: 0 };
  if (!code) return out;
  let step = 0;
  const tick = () => { step++; if (crashAfter != null && step >= crashAfter) throw new Error("test-crash-mid-purge"); };
  const ranger = (await storage.get<Record<string, RangerMark>>("ranger")) || {};
  for (const k of Object.keys(ranger)) if (k.startsWith(pre)) { delete ranger[k]; out.marks++; }
  if (out.marks) await storage.put("ranger", ranger);
  tick();
  const seen = (await storage.get<Record<string, RangerSeenRec>>("rangerSeen")) || {};
  for (const k of Object.keys(seen)) if (k.startsWith(pre)) { delete seen[k]; out.seen++; }
  if (out.seen) await storage.put("rangerSeen", seen);
  tick();
  const audit = (await storage.get<RangerAudit[]>("rangerAudit")) || [];
  const audit2 = audit.map((a) => { if (a && a.code === code) { out.audit++; return { code: WITHDRAWN, group: "-", action: a.action, at: a.at, by: a.by }; } return a; });
  if (out.audit) await storage.put("rangerAudit", audit2);
  tick();
  const reg = (await storage.get<TvRegistry>("tvreg")) || {};
  const reg2: TvRegistry = {};
  for (const [k, e] of Object.entries(reg)) {
    if (k.startsWith(pre)) { out.tv++; reg2["~wd:" + crypto.randomUUID().slice(0, 12)] = e; } else reg2[k] = e;
  }
  if (out.tv) await storage.put("tvreg", reg2);
  tick();
  return out;
}

// WS-CID consent — withdraw a round / Cup code: tombstone + link removal in ONE atomic write (so from this
// instant every write path refuses the code), then the purge, then the tombstone is marked complete. `force`
// tombstones a code even when it was not linked (the host withdrew); without it an unknown code is a no-op.
async function withdrawCode(storage: DurableObjectStorage, codeIn: string, o: { force?: boolean; crashAfter?: number | null } = {}) {
  const code = String(codeIn || "").toUpperCase();
  const now = Date.now();
  const tombs = pruneTombs(await storage.get<WdMap>("paceWd"), now);
  const links = (await storage.get<PaceLink[]>("paceLinks")) || [];
  const gone = links.find((l) => l.code === code) || null;
  const prev = tombs[code] || null;
  if (!gone && !prev && !o.force) return { removed: null as PaceLink | null, purged: null as any, tomb: null as any };
  if (gone || !prev) {
    const epoch = ((await storage.get<number>("paceWdEpoch")) || 0) + 1;
    tombs[code] = { epoch, at: now, pending: true, type: gone?.type || prev?.type };
    // One put of several keys = one atomic batch: the link and the tombstone change together.
    await storage.put({ paceWd: tombs, paceWdEpoch: epoch, paceLinks: links.filter((l) => l.code !== code) } as any);
  }
  const purged = await purgeCode(storage, code, o.crashAfter ?? null);
  const t2 = (await storage.get<WdMap>("paceWd")) || {};
  if (t2[code]) { t2[code] = { ...t2[code], pending: false }; await storage.put("paceWd", t2); }
  return { removed: gone || (prev ? { type: prev.type || "round", code, at: prev.at } as PaceLink : null), purged, tomb: t2[code] || null };
}
// P15 — a shared round needs BOTH sides: the golfer who shares it and the club that accepts. A club that stops accepting
// withdraws its side for every round at once: each link and its tombstone change in one write (so a board, TV, display or
// report read already under way drops them too), then the purge runs as for a single withdrawal. Accepting again later
// brings nothing back; each golfer shares again. Answers what ended, for the rounds' own records.
async function endSharing(storage: DurableObjectStorage, close = false): Promise<{ type: string; code: string }[]> {
  const links = (await storage.get<PaceLink[]>("paceLinks")) || [];
  if (!close && (!links.length || (await storage.get<boolean>("paceOpen")))) return [];
  const now = Date.now(), tombs = pruneTombs(await storage.get<WdMap>("paceWd"), now); let epoch = (await storage.get<number>("paceWdEpoch")) || 0;
  for (const l of links) tombs[l.code] = { epoch: ++epoch, at: now, pending: true, type: l.type };
  await storage.put({ paceOpen: false, ...(links.length ? { paceLinks: [], paceWd: tombs, paceWdEpoch: epoch } : {}) } as any);
  for (const l of links) await withdrawCode(storage, l.code, { force: true });
  return links.map((l) => ({ type: l.type, code: l.code }));
}
// WS-CID consent — complete any purge left pending by an interruption (called on board / TV reads).
async function finishPending(storage: DurableObjectStorage): Promise<number> {
  await endSharing(storage); // P15: links left behind by a club that had already stopped accepting
  const tombs = (await storage.get<WdMap>("paceWd")) || {};
  let n = 0;
  for (const [code, t] of Object.entries(tombs)) if (t && t.pending) { await withdrawCode(storage, code, { force: true }); n++; }
  return n;
}

export class Organization implements DurableObject {
  ctx: DurableObjectState;
  env: any;
  constructor(ctx: DurableObjectState, env: any) { this.ctx = ctx; this.env = env; }

  // P12 §4 — the sandbox club's DISPLAY name follows the GS2 brand (its internal id, env and data are unchanged).
  private async meta() { const m = await this.ctx.storage.get<OrgMeta>("meta"); if (m && m.orgId === "gss-test-club" && m.name === "GSS Test Golf Club") { m.name = "GS2 Test Golf Club"; await this.ctx.storage.put("meta", m); } return m; }
  private async members(): Promise<Record<string, OrgRole>> { return (await this.ctx.storage.get<Record<string, OrgRole>>("members")) || {}; }
  private asList(m: Record<string, OrgRole>): OrgMembership[] { return Object.entries(m).map(([accountId, role]) => ({ accountId, role })); }
  private actor(request: Request): string { return request.headers.get("x-actor") || ""; }
  private bad(msg = "bad") { return Response.json({ ok: false, error: msg }); }

  // ---- FACSEC8 — staff revocation: generation bump + durable per-event clean-up intent ----
  _metaFault = ""; _failMeta = 0; _failLast = 0; _revHold = false; _metaHold = 0; _revLock: Promise<any> = Promise.resolve();
  // Storage writes that go in the SAME put as the membership change (so they commit or fail together).
  private async staffRevWrites(acct: string, prior: OrgRole | null | undefined, next: OrgRole | null): Promise<Record<string, unknown>> {
    if (!losesManagement(prior, next)) return {};
    const genMap = (await this.ctx.storage.get<Record<string, number>>("staffGen")) || {};
    const gen = (genMap[acct] || 0) + 1; genMap[acct] = gen;
    const events = ((await this.ctx.storage.get<EventRef[]>("events")) || []).filter((e) => e.type === "league" || e.type === "cup");
    const intent: RevIntent = { acct, ref: await staffRef(acct), gen, at: Date.now(), tries: 0, next: Date.now(),
      items: events.map((e) => ({ type: e.type as "league" | "cup", code: String(e.code).toUpperCase(), done: false, tries: 0 })) };
    return { staffGen: genMap, [`staffRev:${acct}:${gen}`]: intent };
  }
  // Whoever may no longer keep the club's course (worker/courseAccess.ts): the number goes up in the same put as the membership change, and the
  // catalog has it before this change is confirmed. If the catalog cannot be reached, nobody can write to it either; the alarm tells it again.
  private async courseRevWrites(prior: OrgRole | null | undefined, next: OrgRole | null): Promise<Record<string, unknown>> {
    return (["editCourse", "setCourse"] as const).some((x) => can(prior, x) && !can(next, x)) ? { courseRev: ((await this.ctx.storage.get<number>("courseRev")) || 0) + 1, courseRevTold: false, courseRevAt: Date.now() } : {};
  }
  // Only the catalog's own yes, or the end of every answer this club gave before the change (worker/courseAccess.ts, WORD_MS), is a confirmation:
  // the request that takes the right away does not say "done" before one of the two. Until the catalog has said yes the alarm keeps telling it.
  private async courseRevTell(): Promise<boolean> {
    if ((await this.ctx.storage.get<boolean>("courseRevTold")) !== false) return true;
    const rev = (await this.ctx.storage.get<number>("courseRev")) || 0, org = (await this.meta())?.orgId; if (!org || !this.env?.COURSE_CATALOG) return true;
    const again = Date.now() + (this.env?.TEST_MODE === "1" ? 1500 : 15000), had = await this.ctx.storage.getAlarm(); if (had == null || had > again) await this.ctx.storage.setAlarm(again); // first, so that it is told even if this object stops here
    for (let i = 0; i < 3; i++) {
      try {
        const call = this.env.COURSE_CATALOG.get(this.env.COURSE_CATALOG.idFromName("global")).fetch("https://do/courseaccess", { method: "POST", body: JSON.stringify({ op: "staff", org, rev }) }).then((x: Response) => x.json());
        call.catch(() => {}); const r: any = await Promise.race([call, new Promise((no) => setTimeout(() => no(null), 2000))]); // no answer is not a yes
        if (r?.ok && Number(r.rev) >= rev) { if (((await this.ctx.storage.get<number>("courseRev")) || 0) === rev) await this.ctx.storage.put("courseRevTold", true); return true; }
      } catch { /* again */ }
    }
    return false;
  }
  private async courseRevDone(): Promise<void> {
    if (await this.courseRevTell()) return;
    const at = (await this.ctx.storage.get<number>("courseRevAt")) || Date.now(), left = at + WORD_MS + 2000 - Date.now(); if (left > 0) await new Promise((r) => setTimeout(r, left));
  }
  // One change of the staff at a time: read, decide and write with nothing in between, so that two changes made together both stand.
  private async alone<T>(f: (members: Record<string, OrgRole>) => Promise<T>): Promise<T> {
    let out: any, err: any, bad = false; await this.ctx.blockConcurrencyWhile(async () => { try { out = await f(await this.members()); } catch (e) { bad = true; err = e; } }); if (bad) throw err; return out;
  }
  private async staffRevIntents(): Promise<RevIntent[]> { return [...(await this.ctx.storage.list<RevIntent>({ prefix: "staffRev:" })).values()]; }
  private async staffRevArm(): Promise<void> {
    if (!(await this.staffRevIntents()).length) return;
    const cur = await this.ctx.storage.getAlarm();
    const at = Date.now() + revBackoff(0, this.env?.TEST_MODE === "1");
    if (cur == null || cur > at) await this.ctx.storage.setAlarm(at);
  }
  // Deliver every outstanding item (serialized: the inline run and the alarm never interleave). Idempotent per item.
  staffRevRun(): Promise<ReturnType<typeof intentStatus>> {
    const run = this._revLock.then(async () => {
      const meta = await this.meta(); const orgId = meta?.orgId || "";
      const test = this.env?.TEST_MODE === "1";
      for (const [key, intent] of await this.ctx.storage.list<RevIntent>({ prefix: "staffRev:" })) {
        if (this._revHold) break; // TEST seam: simulate the clean-up never running (instance lost before delivery)
        await runIntent(intent, async (it) => {
          const ns = it.type === "league" ? this.env?.LEAGUE : this.env?.CUP_EVENT;
          if (!ns) return false;
          const call = ns.get(ns.idFromName(it.code)).fetch("https://do/__staff-revoke", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ acct: intent.acct, gen: intent.gen, facilityId: orgId }) });
          const r: any = await Promise.race([call, new Promise((res) => setTimeout(() => res(null), 5000))]); // a hung child is "no ack", retried
          if (!r) return false;
          if (r.status === 404) return true; // the event no longer exists: nothing left to clean up there
          const d: any = await r.json().catch(() => null);
          return r.ok && !!d && d.ok === true;
        });
        intent.next = Date.now() + revBackoff(intent.tries, test);
        if (intent.items.every((x) => x.done)) {
          const log = (await this.ctx.storage.get<any[]>("staffRevLog")) || [];
          log.push({ ref: intent.ref, gen: intent.gen, at: intent.at, doneAt: Date.now(), events: intent.items.length });
          await this.ctx.storage.put({ staffRevLog: log.slice(-50) } as any); await this.ctx.storage.delete(key);
        } else await this.ctx.storage.put(key, intent);
      }
      const left = await this.staffRevIntents();
      // Retries stop arming after 30 passes per intent (backoff is already at its 1 h cap long before that); the intent
      // stays reported as "pending" and any later revoke/setrole run retries it. Admin access is revoked regardless.
      const live = left.filter((i) => i.tries < 30);
      if (live.length) await this.ctx.storage.setAlarm(Math.max(Date.now() + 50, Math.min(...live.map((i) => i.next || Date.now() + 1000))));
      return intentStatus(left);
    });
    this._revLock = run.catch(() => {});
    return run;
  }
  async alarm(): Promise<void> { await this.staffRevRun(); await this.courseRevTell(); } // FACSEC8: retries survive restarts (alarm is durable)

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const meta = await this.meta();

    // Create once. The creating account becomes the sole owner. env + plan fixed here.
    if (path.endsWith("/init") && request.method === "POST") {
      if (meta) return Response.json({ ok: true, already: true });
      const b = await request.json<any>().catch(() => null);
      if (!b || !b.orgId || !b.ownerAccountId) return this.bad("missing fields");
      const next: OrgMeta = {
        orgId: String(b.orgId), name: String(b.name || "Organization").slice(0, 80),
        createdAt: Date.now(), env: normEnv(b.env), plan: String(b.plan || "free"),
        branding: {},
      };
      await this.ctx.storage.put("meta", next);
      await this.ctx.storage.put("members", { [String(b.ownerAccountId)]: "owner" as OrgRole });
      return Response.json({ ok: true, orgId: next.orgId });
    }

    if (!meta) return Response.json({ ok: false, error: "no-org" }, { status: 404 });
    const members = await this.members();

    // [INTEL8] Worker-internal: the club's alias key (32 random bytes, hex) for protected staff aliases of shared
    // codes (worker/intelUnify.ts). Created lazily under a plain storage key; never rotated, never sent to a client
    // (no public route forwards here: the /api/org action list is a fixed allow-list).
    if (path === "/alias-key" && request.method === "POST") {
      let key = await this.ctx.storage.get<string>("aliasKey");
      if (!key) {
        await this.ctx.blockConcurrencyWhile(async () => {
          key = await this.ctx.storage.get<string>("aliasKey");
          if (!key) { key = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join(""); await this.ctx.storage.put("aliasKey", key); }
        });
      }
      return Response.json({ ok: true, key });
    }

    // Worker-internal role lookup (no secret needed; DO is worker-only). Never a cache — read live.
    if (path.endsWith("/member")) {
      const id = url.searchParams.get("accountId") || "";
      return Response.json({ ok: true, role: members[id] || null });
    }

    // WS-C T4 — Worker-internal: the org's tournament codes (an order-of-merit series reads each event's official
    // result). Codes only; no members, no names of other event types. Worker-only like /member and /meta.
    if (path.endsWith("/tour-index")) {
      const events = (await this.ctx.storage.get<EventRef[]>("events")) || [];
      return Response.json({ ok: true, env: meta.env, events: events.filter((e) => e.type === "tournament").slice(0, 200).map((e) => ({ code: e.code, createdAt: e.createdAt })) });
    }

    // Worker-internal meta + the actor's live role, so a route can both authorize an action and read
    // the org's env (to stamp child resources) in one call. Authoritative; no cache.
    if (path.endsWith("/meta")) {
      const id = url.searchParams.get("accountId") || "";
      if (this.env?.TEST_MODE === "1" && this._metaFault) { // P12R3 seam: a malformed identity answer
        if (this._metaFault === "text") return new Response("not json", { status: 200 });
        if (this._metaFault === "missing") return Response.json({ ok: true });
        if (this._metaFault === "type") return Response.json({ ok: true, env: meta.env, role: { owner: true }, gen: 0 });
        if (this._metaFault === "role") return Response.json({ ok: true, env: meta.env, role: "superuser", gen: 0 });
        if (this._metaFault === "500") return Response.json({ ok: true, env: meta.env, role: members[id] || "owner" }, { status: 500 });
      }
      if (this.env?.TEST_MODE === "1" && this._failMeta > 0) { this._failMeta--; return Response.json({ ok: false, error: "test-unavailable" }, { status: 500 }); } // FACSEC8 seam
      const gen = ((await this.ctx.storage.get<Record<string, number>>("staffGen")) || {})[id] || 0; // FACSEC8 revocation generation
      if (this.env?.TEST_MODE === "1" && this._metaHold > 0) { const ms = this._metaHold; this._metaHold = 0; const answer = { ok: true, env: meta.env, name: meta.name, plan: meta.plan, role: members[id] || null, gen, courseRev: (await this.ctx.storage.get<number>("courseRev")) || 0 }; await new Promise((r) => setTimeout(r, ms)); return Response.json(answer, { headers: roleTag(id, members[id]) }); } // seam: an answer that was true when it was given
      return Response.json({ ok: true, env: meta.env, name: meta.name, plan: meta.plan, role: members[id] || null, gen, courseRev: (await this.ctx.storage.get<number>("courseRev")) || 0 }, { headers: roleTag(id, members[id]) });
    }
    // FACSEC8 — Worker-internal (never in the public /api/org/:id/<action> allow-list): run the durable staff-revocation
    // clean-up now and report its honest status; TEST_MODE seams for failure injection.
    if (path.endsWith("/staff-rev-run") && request.method === "POST") return Response.json({ ok: true, ...(await this.staffRevRun()) });
    if (path.endsWith("/staff-rev-status")) return Response.json({ ok: true, ...intentStatus(await this.staffRevIntents()) });
    if (path.endsWith("/__test_meta_fault") && request.method === "POST" && this.env?.TEST_MODE === "1") { const b = await request.json<any>().catch(() => ({})); this._metaFault = String(b.mode || ""); return Response.json({ ok: true }); } // P12R3
    if (path.endsWith("/__test_fail_meta") && request.method === "POST" && this.env?.TEST_MODE === "1") { const b = await request.json<any>().catch(() => ({})); if (b.last) this._failLast = Number(b.n) || 0; else this._failMeta = Number(b.n) || 0; return Response.json({ ok: true }); }
    if (path.endsWith("/__test_meta_hold") && request.method === "POST" && this.env?.TEST_MODE === "1") { const b = await request.json<any>().catch(() => ({})); this._metaHold = Number(b.ms) || 0; return Response.json({ ok: true }); }
    if (path.endsWith("/__test_rev_hold") && request.method === "POST" && this.env?.TEST_MODE === "1") { const b = await request.json<any>().catch(() => ({})); this._revHold = !!b.on; return Response.json({ ok: true }); }

    // P15-E — Worker-internal: a list read found an entry whose own object says the event was deleted. Nothing else calls it.
    if (path === "/event-heal" && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const n = await this.dropEvent(String(b.type || ""), String(b.code || ""));
      if (n) await this.eventAudit({ by: "", action: "delete.finish", type: String(b.type || ""), code: String(b.code || ""), name: n });
      return Response.json({ ok: true, removed: n ? 1 : 0 });
    }

    // Read the dashboard view — any member may view.
    if (path.endsWith("/get")) {
      const role = members[this.actor(request)];
      if (!can(role, "view")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      await finishPending(this.ctx.storage); // WS-CID consent — an interrupted purge completes before any read
      const events = (await this.ctx.storage.get<EventRef[]>("events")) || [];
      // P5 — pace settings (defaults when never set) + current ranger marks travel with the view so the
      // board/clubhouse can compute pace without a second round trip.
      const pace = normPaceSettings(await this.ctx.storage.get("pace"));
      const ranger = (await this.ctx.storage.get<Record<string, RangerMark>>("ranger")) || {};
      const rangerSeen = (await this.ctx.storage.get<Record<string, RangerSeenRec>>("rangerSeen")) || {};
      // F-D — whether a public clubhouse display link is enabled (never the key itself; only its hash is stored).
      const tvk = await this.ctx.storage.get<{ hash: string; at: number }>("tvkey");
      // F2 — shared rounds (codes only) + whether the club accepts them.
      const paceLinks = (await this.ctx.storage.get<PaceLink[]>("paceLinks")) || [];
      const paceOpen = !!(await this.ctx.storage.get<boolean>("paceOpen"));
      const paceWdEpoch = (await this.ctx.storage.get<number>("paceWdEpoch")) || 0; // WS-CID — in-flight re-check baseline
      const displayCourse = (await this.ctx.storage.get<DisplayCourse>("displayCourse")) || null; // DISPLAY-B
      // An offer of ownership is known to the owner who made it and to the person it was made to, and to nobody else in the club.
      const off = await this.ctx.storage.get<Transfer>("transfer"), me0 = this.actor(request), offer = off && (role === "owner" ? { to: off.toAccountId, accepted: !!off.accepted } : off.toAccountId === me0 ? { mine: true, accepted: !!off.accepted } : null);
      return Response.json({ ok: true, org: meta, ...(offer ? { offer } : {}), members, events, role, pace, ranger, rangerSeen, tvDisplay: tvk ? { enabled: true, at: tvk.at } : { enabled: false }, paceLinks, paceOpen, paceWdEpoch, displayCourse, displayCourses: await this.displayCourses(), staffRev: intentStatus(await this.staffRevIntents()), ...(can(role, "manageEvents") ? { eventAudit: ((await this.ctx.storage.get<any[]>("evAudit")) || []).slice(0, 60) } : {}), ...(await this.sbxExtras(meta, true)) }, { headers: roleTag(this.actor(request), role) }); // FACSEC8; P15-E: who deleted which event; P13: test club only
    }

    // F2 — public share info for the golfer "share pace with this club" screen (worker-internal; the Worker
    // rate-limits the public route). Reveals only the display name, and only when the club accepts shares.
    if (path.endsWith("/pace-share-info") && request.method === "GET") {
      const open = !!(await this.ctx.storage.get<boolean>("paceOpen"));
      return Response.json({ ok: true, open, env: meta.env, club: open ? (meta.branding?.displayName || meta.name) : null });
    }
    // F2 — record / drop a shared round (worker-internal; called only AFTER the round's own host / commissioner
    // credential was verified at that round's Durable Object). Adding needs the club to accept shares.
    if (path.endsWith("/pace-link-add") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const type = b?.type === "cup" ? "cup" : b?.type === "round" ? "round" : "";
      const code = String(b?.code || "").toUpperCase();
      if (!type || !/^[A-Z0-9]{3,12}$/.test(code)) return this.bad("missing");
      if (!(await this.ctx.storage.get<boolean>("paceOpen"))) return Response.json({ ok: false, error: "not-accepting" }, { status: 403 });
      // WS-CID consent — a new explicit share: finish any interrupted purge of the previous share first, then lift
      // the tombstone together with adding the link (one atomic write).
      const tombs = (await this.ctx.storage.get<WdMap>("paceWd")) || {};
      if (tombs[code]?.pending) await withdrawCode(this.ctx.storage, code, { force: true });
      // LGCID — the link records the round's consent period (its withdrawal epoch). A share in a NEW period while the
      // club still links an earlier one means a withdrawal never reached the club (e.g. the round's purge was
      // interrupted and the host re-shared before anything read the board): purge the earlier period's marks,
      // sightings and tracking numbers first, so the new period starts empty. Same period: an idempotent re-share.
      const ep = Number.isFinite(Number(b?.epoch)) && b?.epoch !== null ? Number(b.epoch) : null;
      const prevLink = ((await this.ctx.storage.get<PaceLink[]>("paceLinks")) || []).find((l) => l.code === code);
      if (prevLink && ep !== null && (Number(prevLink.epoch) || 0) !== ep) await withdrawCode(this.ctx.storage, code, { force: true });
      const t2 = (await this.ctx.storage.get<WdMap>("paceWd")) || {}; delete t2[code];
      const links = ((await this.ctx.storage.get<PaceLink[]>("paceLinks")) || []).filter((l) => l.code !== code);
      links.push({ type, code, at: Date.now(), ...(ep !== null ? { epoch: ep } : {}) });
      await this.ctx.storage.put({ paceLinks: links.slice(-PACE_LINK_CAP), paceWd: t2 } as any);
      return Response.json({ ok: true });
    }
    if (path.endsWith("/pace-link-remove") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const code = String(b?.code || "").toUpperCase();
      if (!/^[A-Z0-9]{3,12}$/.test(code)) return this.bad("missing");
      // WS-F — withdrawal also purges / de-identifies every club-side record of that round (see purgeCode).
      // WS-CID consent — durable tombstone first (atomic with the link removal), idempotent purge, then complete.
      const crashAfter = this.env?.TEST_MODE === "1" && request.headers.get("x-test-crash-after") ? Number(request.headers.get("x-test-crash-after")) : null;
      const w = await withdrawCode(this.ctx.storage, code, { force: true, crashAfter });
      return Response.json({ ok: true, removed: w.removed ? 1 : 0, purged: w.purged, epoch: w.tomb?.epoch ?? null });
    }

    /* WS-T5 — tournament spectator-link pointers (Worker-internal; the Worker only calls these after it has
       authorized the organizer or is resolving a presented key). Maps SHA-256(key) -> event code, one link per
       event: setting a new hash for a code drops the old one (rotation), {hash:null} drops it (revocation). */
    if (path.endsWith("/tour-spec-set") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const code = String(b?.code || "").toUpperCase(); if (!/^[A-Z0-9]{3,12}$/.test(code)) return this.bad("missing");
      const map = (await this.ctx.storage.get<Record<string, string>>("tourSpec")) || {};
      for (const [h, c] of Object.entries(map)) if (c === code) delete map[h];
      if (b?.hash && /^[0-9a-f]{64}$/.test(String(b.hash))) map[String(b.hash)] = code;
      await this.ctx.storage.put("tourSpec", map);
      return Response.json({ ok: true });
    }
    if (path.endsWith("/tour-spec-get") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const map = (await this.ctx.storage.get<Record<string, string>>("tourSpec")) || {};
      const h = String(b?.hash || "");
      const code = Object.keys(map).find((k) => sameHash(k, h));
      return code ? Response.json({ ok: true, code: map[code], env: meta.env }) : Response.json({ ok: false }, { status: 403 });
    }
    /* WS-T5 end */

    // F-D — server-side clubhouse tracking numbers. Worker-internal (called only after the Worker has
    // authorized the staff board or a valid display key). Assigns each "<code>:<group>" key a stable
    // anonymous number on first appearance; never reused while live (see assignTracking).
    if (path.endsWith("/tv-assign") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      // F2 — each key may carry the group's latest activity ({k, act}); a bare string means "active now".
      const KEY_RE = /^[A-Z0-9]{1,12}:[A-Za-z0-9\u2014 _-]{1,24}$/;
      const keys = (Array.isArray(b?.keys) ? b.keys : []).map((k: any) => typeof k === "string" ? k : (k && typeof k === "object" ? { k: String(k.k || ""), act: Number(k.act) || 0 } : null))
        .filter((k: any) => k && KEY_RE.test(typeof k === "string" ? k : k.k)).slice(0, 2000);
      // WS-CID consent — a stale board / TV refresh that read a round before its withdrawal must not recreate its
      // tracking numbers: keys of tombstoned codes are dropped.
      const consented = consentedKeys<TvKeyIn>(keys, await this.ctx.storage.get<WdMap>("paceWd"));
      const reg = (await this.ctx.storage.get<TvRegistry>("tvreg")) || {};
      const r = assignTracking(reg, consented, Date.now());
      if (r.changed) await this.ctx.storage.put("tvreg", r.reg);
      return Response.json({ ok: true, map: r.map });
    }

    // GAP3 — a clubhouse display's push socket (worker-internal: the Worker has checked the display key and passes its
    // hash). Hibernating; "ping" is answered by the runtime without waking the object.
    if (path.endsWith("/display-connect") && request.method === "GET") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return Response.json({ ok: false, error: "upgrade-required" }, { status: 426 });
      const hash = request.headers.get("x-disp-hash") || "";
      const tvk = await this.ctx.storage.get<{ hash: string; at: number }>("tvkey");
      if (!tvk || !sameHash(hash, tvk.hash)) return Response.json({ ok: false }, { status: 403 });
      if (this.ctx.getWebSockets(DISP_TAG).length >= DISP_MAX) return Response.json({ ok: false, error: "busy" }, { status: 503 });
      const pair = new WebSocketPair();
      try { this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); } catch { /* */ }
      this.ctx.acceptWebSocket(pair[1], [DISP_TAG]);
      pair[1].serializeAttachment({ h: hash, n: 0 });
      pair[1].send(JSON.stringify({ t: "snap", v: 1, d: { n: 0 } }));
      const proto = (request.headers.get("sec-websocket-protocol") || "").split(",")[0].trim();
      return new Response(null, { status: 101, webSocket: pair[0], headers: proto ? { "sec-websocket-protocol": proto } : {} });
    }
    // GAP3 — worker-internal nudge: a group of one of this club's rounds just went out (or the test club's simulation
    // started). Tells every display to re-read now. Carries nothing about the group.
    if (path.endsWith("/display-wake") && request.method === "POST") {
      return Response.json({ ok: true, sent: this.dispWake() });
    }

    // F-D — public display key check (worker-internal). The Worker sends the SHA-256 of the presented key;
    // returns only what the public TV route needs to build its minimal payload.
    if (path.endsWith("/tv-key-check") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const tvk = await this.ctx.storage.get<{ hash: string; at: number }>("tvkey");
      if (!tvk || !b?.hash || !sameHash(String(b.hash), tvk.hash)) return Response.json({ ok: false }, { status: 403 });
      await finishPending(this.ctx.storage); // WS-CID consent
      const events = ((await this.ctx.storage.get<EventRef[]>("events")) || []).filter((e) => PACE_TYPES.has(e.type)).map((e) => ({ type: e.type, code: e.code, name: e.name, env: e.env, startsAt: e.startsAt, createdAt: e.createdAt }));
      const paceLinks = (await this.ctx.storage.get<PaceLink[]>("paceLinks")) || [];
      // WS-F — sightings travel as hole + time only (never the staff actor) to the Worker's TV builder.
      const rs = (await this.ctx.storage.get<Record<string, RangerSeenRec>>("rangerSeen")) || {};
      const seen: Record<string, { hole: number; at: number; out?: number; in?: number }> = {};
      for (const [k, v] of Object.entries(rs)) if (v) seen[k] = { hole: v.hole, at: v.at, ...(v.out ? { out: v.out } : {}), ...(v.in ? { in: v.in } : {}) };
      return Response.json({ ok: true, env: meta.env, club: meta.branding?.displayName || meta.name, pace: normPaceSettings(await this.ctx.storage.get("pace")), events, paceLinks, seen, displayCourse: (await this.ctx.storage.get<DisplayCourse>("displayCourse")) || null, displayCourses: await this.displayCourses(), paceWdEpoch: (await this.ctx.storage.get<number>("paceWdEpoch")) || 0, ...(await this.sbxExtras(meta, false)) });
    }

    // DISPLAY-B — worker-internal: remember the course this club's displays draw when staff have not chosen one. The
    // Worker calls this only with a catalog-confirmed identity taken from one of the club's OWN events; it never
    // replaces a course that is already set (staff's choice or an earlier automatic one).
    if (path.endsWith("/display-course-auto") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const cur = await this.ctx.storage.get<DisplayCourse>("displayCourse");
      if (cur) return Response.json({ ok: true, displayCourse: cur, kept: true });
      const dc = normDisplayCourse(b, "system", true); if (!dc) return this.bad("missing");
      await this.ctx.storage.put("displayCourse", dc);
      return Response.json({ ok: true, displayCourse: dc });
    }

    // WS-CID consent — in-flight re-check (worker-internal): codes withdrawn after `epoch`. A board / TV / report
    // read that started at `epoch` drops these before it responds.
    if (path.endsWith("/pace-wd-since") && request.method === "GET") {
      const ep = Number(url.searchParams.get("epoch")) || 0, acct = url.searchParams.get("acct"), tv = url.searchParams.get("tv"); // a member, or the display's key
      if (this.env?.TEST_MODE === "1" && this._failLast > 0) { this._failLast--; return Response.json({ ok: false, error: "test-unavailable" }, { status: 500 }); } // P18A seam
      return Response.json({ ok: true, ...(acct ? { may: can(members[acct], "view"), role: members[acct] || null } : tv ? { may: sameHash(tv, (await this.ctx.storage.get<{ hash: string }>("tvkey"))?.hash || "") } : {}), epoch: (await this.ctx.storage.get<number>("paceWdEpoch")) || 0, codes: withdrawnSince(await this.ctx.storage.get<WdMap>("paceWd"), ep) });
    }

    // A.2b — signup-link ROUTING resolver (no actor; called only by the Worker's rate-limited public
    // endpoints). Given the hash of a presented signup secret, return the event code IF this org
    // currently has a live signup link with that hash AND the code is a real outing in this org's
    // index. O(1) map lookup — never a global scan. Ownership (code ∈ this org), env and link
    // generation (only CURRENT hashes are in the map; rotation/clear remove old ones) are all
    // validated here; the AUTHORITATIVE secret + enabled + deadline check still runs inside the
    // GolfRound create transaction (F3). orgId base64url in the link is routing, not authorization.
    if (path.endsWith("/reg-resolve") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const h = String(b?.secretHash || "");
      if (!h) return Response.json({ ok: false });
      const links = (await this.ctx.storage.get<Record<string, { code: string; nonce: number }>>("reglinks")) || {};
      const hit = links[h];
      if (!hit) return Response.json({ ok: false });
      const events = (await this.ctx.storage.get<EventRef[]>("events")) || [];
      const ev = events.find((e) => e.code === hit.code && e.type === "outing");
      if (!ev) return Response.json({ ok: false }); // link points at a code no longer owned here
      // The code is returned for SERVER-SIDE routing only; the Worker exposes the opaque `pub` to the
      // client, never the scoring join code (F2). Schedule travels with the public event info.
      return Response.json({ ok: true, code: ev.code, pub: ev.pub || null, env: meta.env, orgId: meta.orgId, name: ev.name, startsAt: ev.startsAt ?? null, tz: ev.tz ?? null });
    }

    // A.2b/F2 — resolve the OPAQUE public locator (pub) to the scoring code, for the management and
    // recovery routes (which work independently of the signup link). Returns the code for server-side
    // routing + env; GolfRound still requires the registrant's management secret, so this alone reveals
    // nothing actionable. No actor required. `pub` never equals the scoring code.
    if (path.endsWith("/reg-pub-resolve") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const pub = String(b?.pub || "");
      if (!pub) return Response.json({ ok: false });
      const events = (await this.ctx.storage.get<EventRef[]>("events")) || [];
      const ev = events.find((e) => e.pub === pub && e.type === "outing");
      return ev ? Response.json({ ok: true, code: ev.code, env: meta.env, name: ev.name, startsAt: ev.startsAt ?? null, tz: ev.tz ?? null }) : Response.json({ ok: false });
    }

    // D-entry — resolve a typed outing CODE to its opaque public locator (pub), so the unified Join flow
    // (a golfer who enters the code at greensidestrokes.com) reaches the SAME account-aware identify step as
    // the group QR. `pub` is already public (it rides every signup/check-in link), so this reveals nothing
    // the QR doesn't; the scoring code still grants nothing without a secure claim. No actor required.
    if (path.endsWith("/reg-code-resolve") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const code = String(b?.code || "").toUpperCase();
      if (!code) return Response.json({ ok: false });
      const events = (await this.ctx.storage.get<EventRef[]>("events")) || [];
      const ev = events.find((e) => e.code === code && e.type === "outing");
      return ev && ev.pub ? Response.json({ ok: true, pub: ev.pub, env: meta.env, name: ev.name }) : Response.json({ ok: false });
    }

    // Accept an invitation: the code carries the role; validity is enforced here atomically.
    if (path.endsWith("/accept") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      if (!b || !b.code || !b.accountId) return this.bad("missing");
      return this.alone(async (members) => {
      const invites = (await this.ctx.storage.get<Record<string, { role: OrgRole; expiresAt: number; used: boolean }>>("invites")) || {};
      const inv = invites[String(b.code)];
      if (!inv || inv.used || inv.expiresAt < Date.now()) return this.bad("invalid-or-expired");
      const had = members[String(b.accountId)], order: OrgRole[] = ["owner", "admin", "manager", "proshop", "superintendent", "starter", "ranger", "viewer"];
      if (had && order.indexOf(had) <= order.indexOf(inv.role)) return Response.json({ ok: true, role: had, orgId: meta.orgId, name: meta.name }); // already here with as much: opening a link takes nothing away (an owner's own link left the club without one) and is not used up
      members[String(b.accountId)] = inv.role;
      inv.used = true;
      await this.ctx.storage.put({ members, invites } as any); // together: a used link and the person it brought
      return Response.json({ ok: true, role: inv.role, orgId: meta.orgId, name: meta.name });
      });
    }

    // Accept a pending ownership transfer (the target accepts). Two-step; never leaves zero owners.
    if (path.endsWith("/transfer-accept") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      const t = await this.ctx.storage.get<Transfer>("transfer");
      if (!t || !b || String(b.accountId) !== t.toAccountId || !members[t.toAccountId]) return this.bad("no-transfer");
      if (b.decline === true) { await this.ctx.storage.delete("transfer"); return Response.json({ ok: true, declined: true }); }
      t.accepted = true;
      await this.ctx.storage.put("transfer", t);
      return Response.json({ ok: true });
    }

    // ---- Everything below is an actor-gated management action ----
    const actor = this.actor(request);
    const actorRole = members[actor];
    if (!actorRole) return Response.json({ ok: false, error: "not-a-member" }, { status: 403 });

    // P5 — org pace targets (expected round time etc.). Event managers set them; validated + clamped by the
    // same pure normalizer the client uses.
    if (path.endsWith("/pace-settings") && request.method === "POST") {
      if (!can(actorRole, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({}));
      const pace = normPaceSettings(b);
      await this.ctx.storage.put("pace", pace);
      // F2 — whether golfers / Cup commissioners may share rounds with this club (off by default).
      let ended: { type: string; code: string }[] = [];
      if (b?.acceptShared === true && !(await this.ctx.storage.get<boolean>("paceOpen"))) { await endSharing(this.ctx.storage); await this.ctx.storage.put("paceOpen", true); }
      else if (b?.acceptShared === false) ended = await endSharing(this.ctx.storage, true);
      return Response.json({ ok: true, pace, paceOpen: !!(await this.ctx.storage.get<boolean>("paceOpen")), ended });
    }

    // P5 — ranger action: mark an on-course group as contacted (or clear the mark). WS-F: or record a sighting
    // ("seen" + hole number): staff physically saw the group on that hole. Anyone who can run the
    // field (`runField`: everyone but the reading role) may. The outing must be indexed to THIS org
    // (so its env matches the org by construction). Server timestamp + acting account are recorded.
    if (path.endsWith("/ranger") && request.method === "POST") {
      if (!can(actorRole, "runField")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({}));
      const code = String(b?.code || "").toUpperCase(), okGroup = (g: string) => /^[A-Za-z0-9\u2014 _-]{1,40}$/.test(g);
      const action = b?.action === "clear" ? "clear" : b?.action === "contacted" ? "contacted" : b?.action === "seen" ? "seen" : STAFF_ACTS.includes(b?.action) ? (b.action as StaffAct) : "";
      const all = action === "out" && Array.isArray(b?.groups) ? [...new Set<string>(b.groups.map(String))].slice(0, 90) : null, group = all ? all[0] || "" : String(b?.group ?? ""); // a shotgun goes off at once
      if (!code || !action || !okGroup(group) || (all && !all.every(okGroup))) return this.bad("missing");
      const hole = Number(b?.hole);
      if (action === "seen" && !(Number.isInteger(hole) && hole >= 1 && hole <= 36)) return this.bad("bad-hole");
      const events = (await this.ctx.storage.get<EventRef[]>("events")) || [];
      const links = (await this.ctx.storage.get<PaceLink[]>("paceLinks")) || [];
      // F2 — any round on this club's pace board: owned outings / tournaments, or rounds shared with the club.
      // [INTEL-NAV] a multi-round tournament's later rounds (`<code>R<n>`) are the club's own event too.
      const tourChildOf = (c: string) => { const m = c.match(/^([A-Z0-9]{3,12})R([2-8])$/); return m && events.some((e) => e.code === m[1] && e.type === "tournament"); };
      if (!events.some((e) => e.code === code && PACE_TYPES.has(e.type)) && !links.some((l) => l.code === code) && !tourChildOf(code) && !(b?.known?.club === true) && !(await this.simCode(code, meta))) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      // WS-CID consent — a withdrawn round (tombstoned) can never receive a new contact mark or sighting.
      if (((await this.ctx.storage.get<WdMap>("paceWd")) || {})[code]) return Response.json({ ok: false, error: "withdrawn" }, { status: 410 });
      // P18A — the groups and holes of that event as the Worker has just read them (worker/index.ts sets `known` itself, whatever a phone sent). Without
      // them, or for a group, a hole or an event that is not there, nothing is recorded and nothing enters the audit.
      const known: { groups: string[]; holes: number[]; started: string[]; over?: boolean } | null = b?.known && Array.isArray(b.known.groups) ? b.known : null, back = action === "clear" || action === "notout" || action === "notin" || action === "note";
      if (!known) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      if (!(all || [group]).every((g) => known.groups.includes(g))) return Response.json({ ok: false, error: "no-group" }, { status: 404 });
      if (action === "seen" && !known.holes.includes(hole)) return this.bad("bad-hole");
      if (known.over && !back) return Response.json({ ok: false, error: "over" }, { status: 409 });
      const now = Date.now();
      const ranger = (await this.ctx.storage.get<Record<string, RangerMark>>("ranger")) || {};
      for (const k of Object.keys(ranger)) if (now - (ranger[k]?.at || 0) > RANGER_KEEP_MS) delete ranger[k];
      const key = `${code}:${group}`;
      const audit = (await this.ctx.storage.get<RangerAudit[]>("rangerAudit")) || [];
      if (action === "seen") {
        // WS-F — physical observation: latest sighting per group (server time + actor), plus the audit row.
        const seen = (await this.ctx.storage.get<Record<string, RangerSeenRec>>("rangerSeen")) || {};
        for (const k of Object.keys(seen)) if (now - lastMark(seen[k]) > RANGER_KEEP_MS) delete seen[k];
        // the same hole again within moments is one sighting: two phones, or a second tap
        if (seen[key]?.hole === hole && now - seen[key].at < SAME_MS) return Response.json({ ok: true, key, seen: seen[key], already: true });
        seen[key] = { ...seen[key], hole, at: now, by: actor };
        audit.push({ code, group, action, at: now, by: actor, hole });
        await this.ctx.storage.put("rangerSeen", seen);
        await this.ctx.storage.put("rangerAudit", audit.slice(-RANGER_AUDIT_CAP));
        return Response.json({ ok: true, key, seen: seen[key] });
      }
      if (action !== "contacted" && action !== "clear") { // one record for each group: its place, its start, its finish, its note
        const seen = (await this.ctx.storage.get<Record<string, RangerSeenRec>>("rangerSeen")) || {}, done: Record<string, RangerSeenRec> = {};
        for (const k of Object.keys(seen)) if (now - lastMark(seen[k]) > RANGER_KEEP_MS) delete seen[k];
        // P18A — the first start and the first finish stay. The same tap again (a second phone, a request sent twice) changes nothing and is not on record a
        // second time; taking one back is its own action, names the time it takes back (`was`), and does not touch one somebody recorded since.
        const fresh: string[] = [], turned: string[] = [], was = Number(b?.was) || 0;
        for (const g of all || [group]) {
          const k = `${code}:${g}`, old: RangerSeenRec | null = seen[k] || null, text = action === "note" ? String(b?.text || "").replace(/\s+/g, " ").trim().slice(0, NOTE_MAX) : "", r: RangerSeenRec = old ? { ...old } : { hole: 0, at: now, by: actor }; if (!r.hole) r.at = now; // (a sighting keeps its own time)
          if (action === "out" && old?.in) { turned.push("finished"); done[k] = old; continue; }
          if (action === "in" && !old?.out && !old?.in && !known.started.includes(g)) { turned.push("not-started"); continue; }
          if ((action === "notout" && old?.out && was && was !== old.out) || (action === "notin" && old?.in && was && was !== old.in)) { turned.push("changed"); done[k] = old!; continue; }
          const same = action === "out" ? !!old?.out : action === "in" ? !!old?.in : action === "notout" ? !old?.out && !old?.in : action === "notin" ? !old?.in : (old?.note?.text || "") === text;
          if (same) { if (old) done[k] = old; continue; }
          if (action === "out") r.out = now; else if (action === "in") r.in = now; else if (action === "notin") delete r.in; else if (action === "notout") { delete r.out; delete r.in; }
          else if (text) r.note = { text, at: now, by: actor }; else delete r.note;
          if (!r.hole && !r.out && !r.in && !r.note) { delete seen[k]; done[k] = r; } else seen[k] = done[k] = r;
          fresh.push(g); audit.push({ code, group: g, action: action as StaffAct, at: now, by: actor });
        }
        if (!fresh.length) return turned.length ? Response.json({ ok: false, error: turned[0], key, seen: done[key], all: done }, { status: 409 }) : Response.json({ ok: true, key, seen: done[key], all: done, already: true });
        await this.ctx.storage.put("rangerSeen", seen);
        await this.ctx.storage.put("rangerAudit", audit.slice(-RANGER_AUDIT_CAP));
        return Response.json({ ok: true, key, seen: done[key], all: done, fresh });
      }
      if (action === "contacted" ? now - (ranger[key]?.at || 0) < SAME_MS : !ranger[key]) return Response.json({ ok: true, key, mark: ranger[key] || null, already: true });
      if (action === "contacted") ranger[key] = { at: now, by: actor }; else delete ranger[key];
      audit.push({ code, group, action, at: now, by: actor });
      await this.ctx.storage.put("ranger", ranger);
      await this.ctx.storage.put("rangerAudit", audit.slice(-RANGER_AUDIT_CAP));
      return Response.json({ ok: true, key, mark: ranger[key] || null });
    }

    // F-D — create / rotate / disable the public clubhouse display link (runBoard: the staff who run the TV).
    // The raw key is returned ONCE; only its hash is stored. Rotating invalidates every old display link.
    if (path.endsWith("/tv-key") && request.method === "POST") {
      if (!can(actorRole, "runBoard")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({}));
      if (b?.action === "disable") { await this.ctx.storage.delete("tvkey"); this.dispRevoke(null); return Response.json({ ok: true, enabled: false }); }
      const hash = String(b?.hash || "");
      if (!/^[0-9a-f]{64}$/.test(hash)) return this.bad("missing");
      await this.ctx.storage.put("tvkey", { hash, at: Date.now(), by: actor });
      this.dispRevoke(hash); // GAP3: every display socket holding an earlier key is closed at once
      return Response.json({ ok: true, enabled: true });
    }

    // DISPLAY-B — the course this club's Live Course, clubhouse dashboard and TV displays draw (runBoard). The Worker
    // has already resolved the id through the catalog; only the canonical id, the catalog's name and coordinate are kept.
    if (path.endsWith("/display-course") && request.method === "POST") {
      if (!can(actorRole, "runBoard")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({}));
      if (b?.action === "clear") { await this.ctx.storage.delete(["displayCourse", "displayCoursesMore"]); return Response.json({ ok: true, displayCourse: null, displayCourses: [] }); }
      const all = await this.displayCourses();
      if (b?.action === "remove") { // GAP3: take one course off the list; the next one becomes the default
        const left = all.filter((x) => !sameDc(x, { cid: String(b.cid || ""), layout: b.layout || null }));
        if (left.length === all.length) return Response.json({ ok: false, error: "not-listed" }, { status: 404 });
        await this.putDisplayCourses(left);
        return Response.json({ ok: true, displayCourse: left[0] || null, displayCourses: left });
      }
      const dc = normDisplayCourse(b, actor, false); if (!dc) return this.bad("missing");
      if (b?.add === true) { // GAP3: a further course / layout a display may be pointed at (the default stays)
        if (all.some((x) => sameDc(x, dc))) return Response.json({ ok: true, displayCourse: all[0], displayCourses: all, already: true });
        if (all.length >= DISPLAY_COURSES_MAX) return Response.json({ ok: false, error: "A club can list up to 8 courses for its displays." }, { status: 409 });
        const next = [...all, dc]; await this.putDisplayCourses(next);
        return Response.json({ ok: true, displayCourse: next[0], displayCourses: next });
      }
      const next = [dc, ...all.filter((x) => !sameDc(x, dc))].slice(0, DISPLAY_COURSES_MAX); // the default; the others stay listed
      await this.putDisplayCourses(next);
      return Response.json({ ok: true, displayCourse: dc, displayCourses: next });
    }

    // F2 — staff remove a shared round from the club's board (runBoard). The round keeps its own consent
    // record; without the club-side link it is simply no longer read.
    if (path.endsWith("/pace-links") && request.method === "POST") {
      if (!can(actorRole, "runBoard")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({}));
      const code = String(b?.code || "").toUpperCase();
      // WS-F — staff removal ends the club's side of the consent: purge / de-identify club-side records. The
      // Worker then asks the round / Cup to drop its attachment and stamps for THIS club (`removed`).
      // WS-CID consent — tombstoned + idempotent: a retry after an interruption (link already gone, tombstone
      // pending or complete) completes the purge and still reports `removed`, so the Worker re-sends the detach.
      const crashAfter = this.env?.TEST_MODE === "1" && request.headers.get("x-test-crash-after") ? Number(request.headers.get("x-test-crash-after")) : null;
      const w = /^[A-Z0-9]{3,12}$/.test(code) ? await withdrawCode(this.ctx.storage, code, { crashAfter }) : { removed: null, purged: null };
      const next = (await this.ctx.storage.get<PaceLink[]>("paceLinks")) || [];
      return Response.json({ ok: true, paceLinks: next, removed: w.removed ? { type: w.removed.type, code: w.removed.code } : null, purged: w.purged });
    }

    // F-E — ranger audit trail for historical reports (any member who may view).
    if (path.endsWith("/ranger-audit") && request.method === "GET") {
      if (!can(actorRole, "view")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      return Response.json({ ok: true, audit: (await this.ctx.storage.get<RangerAudit[]>("rangerAudit")) || [] });
    }

    if (path.endsWith("/branding") && request.method === "POST") {
      if (!can(actorRole, "editBranding")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({}));
      meta.branding = { displayName: b.displayName ? String(b.displayName).slice(0, 80) : undefined, logoRef: b.logoRef ? String(b.logoRef).slice(0, 200) : undefined, colors: Array.isArray(b.colors) ? b.colors.slice(0, 6).map((c: any) => String(c).slice(0, 16)) : undefined };
      await this.ctx.storage.put("meta", meta);
      return Response.json({ ok: true });
    }

    if (path.endsWith("/invite") && request.method === "POST") {
      if (!can(actorRole, "manageStaff")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({}));
      const role = b.role as OrgRole;
      if (!["admin", "manager", "proshop", "starter", "ranger", "superintendent", "viewer"].includes(role)) return this.bad("bad-role"); // never invite straight to owner
      const invites = (await this.ctx.storage.get<Record<string, any>>("invites")) || {};
      const code = String(b.code || "");
      if (!code) return this.bad("no-code");
      invites[code] = { role, expiresAt: Number(b.expiresAt) || (Date.now() + 7 * 86400000), used: false };
      await this.ctx.storage.put("invites", invites);
      return Response.json({ ok: true, code });
    }

    if (path.endsWith("/revoke") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const target = String(b.accountId || "");
      const no = await this.alone(async (members) => {
        const actorRole = members[actor], targetRole = members[target];
        if (!can(actorRole, "view")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 }); // removed a moment ago themselves
        if (!targetRole) return can(actorRole, "manageStaff") && ((await this.ctx.storage.get<Record<string, number>>("staffGen")) || {})[target] ? null : this.bad("not-member"); // asked again after an answer that was lost: finish it
        // Only an owner may remove an owner; the last owner can never be removed.
        if (!canChangeRole(actorRole, targetRole, "viewer") && targetRole !== "owner") return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
        if (targetRole === "owner" && actorRole !== "owner") return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
        if (wouldRemoveLastOwner(this.asList(members), target)) return this.bad("last-owner");
        delete members[target];
        await this.ctx.storage.put({ members, ...(await this.staffRevWrites(target, targetRole, null)), ...(await this.courseRevWrites(targetRole, null)) } as any); // FACSEC8: one atomic batch
        if ((await this.ctx.storage.get<Transfer>("transfer"))?.toAccountId === target) await this.ctx.storage.delete("transfer"); // the club is not handed to somebody who was removed
        return null;
      });
      if (no) return no;
      await this.staffRevArm(); await this.courseRevDone();
      return Response.json({ ok: true });
    }

    if (path.endsWith("/setrole") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const target = String(b.accountId || "");
      const newRole = b.newRole as OrgRole;
      const no = await this.alone(async (members) => {
        const actorRole = members[actor], currentRole = members[target];
        if (!currentRole || !["owner", "admin", "manager", "proshop", "starter", "ranger", "superintendent", "viewer"].includes(newRole)) return this.bad("bad");
        if (!canChangeRole(actorRole, currentRole, newRole)) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
        // Ownership is never granted by a role change. It moves only through the two-step transfer (the owner offers,
        // the other person accepts, the owner applies), so one tap on a role list cannot hand the club to someone.
        if (newRole === "owner" && currentRole !== "owner") return Response.json({ ok: false, error: "use-transfer", message: "Ownership moves through Make owner: they accept, then you confirm." }, { status: 400 });
        // Demoting an owner must not drop the last one.
        if (currentRole === "owner" && newRole !== "owner" && wouldRemoveLastOwner(this.asList(members), target)) return this.bad("last-owner");
        members[target] = newRole;
        await this.ctx.storage.put({ members, ...(await this.staffRevWrites(target, currentRole, newRole)), ...(await this.courseRevWrites(currentRole, newRole)) } as any); // FACSEC8: one atomic batch
        return null;
      });
      if (no) return no;
      await this.staffRevArm(); await this.courseRevDone();
      return Response.json({ ok: true });
    }

    if (path.endsWith("/transfer-initiate") && request.method === "POST") {
      if (!can(actorRole, "transferOwnership")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({}));
      if (b.withdraw === true) { await this.ctx.storage.delete("transfer"); return Response.json({ ok: true, withdrawn: true }); }
      const to = String(b.toAccountId || "");
      if (!members[to] || to === actor) return this.bad("target-not-member");
      await this.ctx.storage.put("transfer", { toAccountId: to, accepted: false, initiatedAt: Date.now() } as Transfer);
      return Response.json({ ok: true });
    }

    if (path.endsWith("/transfer-apply") && request.method === "POST") {
      return this.alone(async (members) => {
        const t = await this.ctx.storage.get<Transfer>("transfer");
        if (!t) return this.bad("no-transfer");
        if (!canApplyOwnershipTransfer(members[actor], t.accepted)) return Response.json({ ok: false, error: "forbidden-or-unaccepted" }, { status: 403 });
        if (!members[t.toAccountId]) return this.bad("target-not-member");
        // The current owner becomes admin; the target becomes owner. Never leaves zero owners.
        members[t.toAccountId] = "owner";
        members[actor] = "admin";
        await this.ctx.storage.put("members", members);
        await this.ctx.storage.delete("transfer");
        return Response.json({ ok: true });
      });
    }

    if (path.endsWith("/event-add") && request.method === "POST") {
      if (!can(actorRole, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      // A.2f-F1 — while a sandbox reset is in progress, refuse new event creation so a concurrent create
      // cannot escape the reset (be left as an orphaned active outing after the index is cleared).
      if (await this.ctx.storage.get<boolean>("resetting")) return Response.json({ ok: false, error: "reset-in-progress" }, { status: 409 });
      const b = await request.json<any>().catch(() => ({}));
      if (!b || !b.code || !b.type) return this.bad("missing");
      if (((await this.ctx.storage.get<Record<string, number>>("evDel")) || {})[`${b.type}:${b.code}`]) return Response.json({ ok: false, error: "deleted" }, { status: 409 }); // P15-E: a deleted event never comes back
      const events = (await this.ctx.storage.get<EventRef[]>("events")) || [];
      if (!events.some((e) => e.code === String(b.code))) {
        // Child events inherit the org's env classification — a test org can only own test events.
        events.unshift({ type: b.type, code: String(b.code), name: String(b.name || "").slice(0, 80), env: meta.env, createdAt: Date.now(), ...(b.series && Number.isFinite(b.startsAt) ? { startsAt: Number(b.startsAt), tz: String(b.tz || "").slice(0, 64), series: String(b.series).slice(0, 12) } : {}) });
        await this.ctx.storage.put("events", events.slice(0, 2000));
      }
      return Response.json({ ok: true, env: meta.env });
    }

    // P15-E — the event itself is deleted (its own object checked the permission and said so): take it off the club's
    // list, with its registration links and ranger marks, and record who did it. Repeatable.
    if (path === "/event-delete" && request.method === "POST") {
      if (!can(actorRole, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({})), type = String(b?.type || ""), code = String(b?.code || "").toUpperCase();
      if (!["league", "cup", "outing", "tournament"].includes(type) || !code) return this.bad("missing");
      const was = await this.dropEvent(type, code);
      if (was) await this.eventAudit({ by: this.actor(request), role: String(actorRole), action: "delete", type, code, name: String(b.name || was).slice(0, 80), counts: b.counts && typeof b.counts === "object" ? b.counts : undefined });
      return Response.json({ ok: true, removed: was ? 1 : 0 });
    }

    // P15 — a finished competition is put away (or taken out again). It stays the club's: reports and its code still work.
    if (path === "/event-archive" && request.method === "POST") {
      if (!can(actorRole, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({})), type = String(b?.type || ""), code = String(b?.code || "").toUpperCase(), on = b?.on === true;
      const evs = (await this.ctx.storage.get<EventRef[]>("events")) || [], ev = evs.find((e) => e.type === type && String(e.code).toUpperCase() === code);
      if (!ev) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      if (!!ev.archivedAt !== on) {
        if (on) ev.archivedAt = Date.now(); else delete ev.archivedAt;
        await this.ctx.storage.put("events", evs);
        await this.eventAudit({ by: this.actor(request), role: String(actorRole), action: on ? "archive" : "restore", type, code, name: ev.name });
      }
      return Response.json({ ok: true, archived: on });
    }

    // Set / edit an event's optional schedule (A.1). Authorized editing: requires manageEvents. Clears
    // when startsAt is null/empty. Never touches the GolfRound round object or any GPS/scoring data.
    // P18 M6 — which days of a repeated outing are still to be made. Asked and kept in one step: a day is taken by whoever asks first, for two minutes, and for
    // good once its outing is on the list; so nobody makes it twice, and one that failed can be made again. A day whose outing was deleted is free.
    if (path === "/series-plan" && request.method === "POST") {
      if (!can(actorRole, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({})), events = (await this.ctx.storage.get<EventRef[]>("events")) || [], ev = events.find((e) => e.type === "outing" && e.code === String(b.code || ""));
      if (!ev) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      const series = ev.series || ev.code, key = "series:" + series, now = Date.now(), dayOf = (ms: number, tz?: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC" }).format(new Date(ms));
      const on = new Set(events.filter((e) => (e.series || e.code) === series && e.startsAt).map((e) => dayOf(e.startsAt!, e.tz))), held = Object.fromEntries(Object.entries((await this.ctx.storage.get<Record<string, number>>(key)) || {}).filter(([d, t]) => now - t < 120000 && !on.has(d)));
      const make: number[] = []; for (const s of (Array.isArray(b.starts) ? b.starts : []).slice(0, 12)) { const d = dayOf(Number(s), b.tz); if (!on.has(d) && !held[d]) { held[d] = now; make.push(Number(s)); } }
      if (make.length) { if (!ev.series) { ev.series = series; await this.ctx.storage.put("events", events); } await this.ctx.storage.put(key, held); }
      return Response.json({ ok: true, series, make });
    }

    if (path.endsWith("/event-schedule") && request.method === "POST") {
      if (!can(actorRole, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({}));
      const code = String(b?.code || "");
      if (!code) return this.bad("missing");
      const events = (await this.ctx.storage.get<EventRef[]>("events")) || [];
      const ev = events.find((e) => e.code === code);
      if (!ev) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      const sa = b?.startsAt;
      if (sa === null || sa === undefined || sa === "") ev.startsAt = undefined;
      else if (Number.isFinite(Number(sa))) ev.startsAt = Number(sa);
      if (typeof b?.tz === "string") ev.tz = b.tz.slice(0, 64) || undefined;
      await this.ctx.storage.put("events", events);
      return Response.json({ ok: true, startsAt: ev.startsAt ?? null, tz: ev.tz ?? null });
    }

    // A.2b — set the current signup-link routing entry for an outing (manageEvents). Removes any OLD
    // hashes for this code first, so a rotation invalidates previous signup links. Validates the code
    // is an outing owned by this org before recording anything.
    if (path.endsWith("/reg-link-set") && request.method === "POST") {
      if (!can(actorRole, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({}));
      const code = String(b?.code || ""), hash = String(b?.secretHash || ""), nonce = Number(b?.nonce);
      if (!code || !hash || !Number.isFinite(nonce)) return this.bad("missing");
      const events = (await this.ctx.storage.get<EventRef[]>("events")) || [];
      const ev = events.find((e) => e.code === code && e.type === "outing");
      if (!ev) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      // F3 — generation-aware: a routing entry whose nonce is NOT newer than the event's current one is
      // stale (a slower concurrent rotation). Reject it so a stale rotation can't overwrite a newer link.
      if (ev.regNonce != null && nonce <= ev.regNonce) return Response.json({ ok: false, error: "stale", current: ev.regNonce }, { status: 409 });
      const links = (await this.ctx.storage.get<Record<string, { code: string; nonce: number }>>("reglinks")) || {};
      for (const k of Object.keys(links)) if (links[k].code === code) delete links[k]; // rotation: drop old
      links[hash] = { code, nonce };
      ev.regNonce = nonce;
      if (!ev.pub) ev.pub = "p_" + crypto.randomUUID().replace(/-/g, ""); // stable opaque public locator
      await this.ctx.storage.put("reglinks", links);
      await this.ctx.storage.put("events", events);
      return Response.json({ ok: true, pub: ev.pub, nonce });
    }
    // A.2b — clear all signup-link routing entries for an outing (manageEvents): disabling or purging.
    // Generation-aware so a stale concurrent set cannot resurrect a cleared link. `pub` stays stable so
    // existing management/recovery links keep working after a disable.
    if (path.endsWith("/reg-link-clear") && request.method === "POST") {
      if (!can(actorRole, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({}));
      const code = String(b?.code || ""), nonce = Number(b?.nonce);
      const links = (await this.ctx.storage.get<Record<string, { code: string; nonce: number }>>("reglinks")) || {};
      for (const k of Object.keys(links)) if (links[k].code === code) delete links[k];
      await this.ctx.storage.put("reglinks", links);
      if (Number.isFinite(nonce)) {
        const events = (await this.ctx.storage.get<EventRef[]>("events")) || [];
        const ev = events.find((e) => e.code === code && e.type === "outing");
        if (ev && (ev.regNonce == null || nonce > ev.regNonce)) { ev.regNonce = nonce; await this.ctx.storage.put("events", events); }
      }
      return Response.json({ ok: true });
    }

    // Reset is restricted to a TEST org and to its OWN (test) events only — never real data.
    // A.2f-F1 — begin a sandbox reset: raise the lock (blocking new event creation) and return the current
    // event list for the caller to retire. Idempotent: calling again while resetting just returns the list.
    if (path.endsWith("/reset-begin") && request.method === "POST") {
      if (!can(actorRole, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      if (meta.env !== "test") return Response.json({ ok: false, error: "reset-only-on-test-org" }, { status: 403 });
      await this.ctx.storage.put("resetting", true);
      const events = (await this.ctx.storage.get<EventRef[]>("events")) || [];
      return Response.json({ ok: true, events });
    }

    // A.2f-F1 — abort an in-progress reset: lower the lock WITHOUT clearing event references. Called by the
    // Worker when containment did not fully succeed (a retire failure, or an unsupported event type), so the
    // test org is never left wedged (new events allowed again) and no event reference is orphaned.
    if (path.endsWith("/reset-abort") && request.method === "POST") {
      if (!can(actorRole, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      if (meta.env !== "test") return Response.json({ ok: false, error: "reset-only-on-test-org" }, { status: 403 });
      await this.ctx.storage.delete("resetting");
      return Response.json({ ok: true });
    }

    if (path.endsWith("/reset") && request.method === "POST") {
      if (!can(actorRole, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      if (meta.env !== "test") return Response.json({ ok: false, error: "reset-only-on-test-org" }, { status: 403 });
      // A.2f-F1 — finalize: remove event references and lower the lock. Called by the Worker ONLY after every
      // listed outing has been successfully retired at its Durable Object boundary (containment first).
      const hadEvents = (await this.ctx.storage.get<EventRef[]>("events")) || [];
      await this.ctx.storage.put("events", []);
      await this.ctx.storage.delete("resetting");
      // P13 (workstream D) — the reset is AUDITED: who, when and exactly what was removed (the Worker reports what it
      // retired; the event references cleared here are listed too). A running simulation is stopped with it.
      const rb = await request.clone().json<any>().catch(() => ({}));
      const simWas = normSim(await this.ctx.storage.get("sbxSim"));
      if (simWas && simWas.on) await this.ctx.storage.put("sbxSim", { ...simWas, on: false, stoppedAt: Date.now(), stoppedBy: this.actor(request) });
      await this.simPurge();
      const removed = { events: hadEvents.map((e) => ({ type: String(e.type), code: String(e.code), name: String(e.name || "").slice(0, 60) })).slice(0, 200), retired: Array.isArray(rb?.retired) ? rb.retired.map((c: any) => String(c).slice(0, 12)).slice(0, 200) : [], dropped: Array.isArray(rb?.dropped) ? rb.dropped.length : 0, testRounds: Math.max(0, Math.round(Number(rb?.testRounds) || 0)), simulationStopped: !!(simWas && simWas.on) };
      const entry = await this.sbxAudit(this.actor(request), "reset", removed);
      return Response.json({ ok: true, audit: entry });
    }

    // P13 (workstream D) — simulated course activity: the GS2 Test Golf Club only (never another club, whatever its
    // environment). Started and stopped by the test club's staff who may run the board; every change is audited.
    if (path.endsWith("/sim") && request.method === "POST") {
      if (meta.env !== "test" || meta.orgId !== SANDBOX_ORG_ID) return Response.json({ ok: false, error: "test-club-only" }, { status: 403 });
      if (!can(actorRole, "runBoard")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({})); const now = Date.now();
      const cur = normSim(await this.ctx.storage.get("sbxSim"));
      if (b?.action === "start") {
        const groups = Math.round(Number(b.groups)), speed = Number(b.speed);
        if (!Number.isInteger(groups) || groups < 1 || groups > SIM_MAX_GROUPS || !SIM_SPEEDS.includes(speed)) return Response.json({ ok: false, error: "bad-settings", maxGroups: SIM_MAX_GROUPS, speeds: SIM_SPEEDS }, { status: 400 });
        const sim: SimCfg = { on: true, startedAt: now, by: this.actor(request), groups, speed };
        await this.simPurge(); // marks left by an earlier simulation do not belong to this one
        await this.ctx.storage.put("sbxSim", sim);
        await this.sbxAudit(sim.by, "sim-start", { groups, speed });
        this.dispWake(); // GAP3: the test club's displays show the simulated groups at once
        return Response.json({ ok: true, sim: { ...sim, running: true } });
      }
      if (b?.action === "stop") {
        if (!cur || !cur.on) return Response.json({ ok: true, sim: cur ? { ...cur, running: false } : null, already: true });
        const sim: SimCfg = { ...cur, on: false, stoppedAt: now, stoppedBy: this.actor(request) };
        await this.ctx.storage.put("sbxSim", sim);
        await this.simPurge(); this.dispWake(); // [P15-LIVE] everything simulated goes at once: board, marks, sightings, numbers, displays
        await this.sbxAudit(this.actor(request), "sim-stop", { groups: cur.groups, speed: cur.speed, ranMs: now - cur.startedAt });
        return Response.json({ ok: true, sim: { ...sim, running: false } });
      }
      return Response.json({ ok: false, error: "bad-action" }, { status: 400 });
    }

    return new Response("Not found", { status: 404 });
  }

  // [P15-LIVE] staff may mark a simulated group while the simulation runs (test club only); its marks leave with it.
  async simCode(code: string, meta: any): Promise<boolean> {
    return isSimCode(code) && meta.env === "test" && meta.orgId === SANDBOX_ORG_ID && simRunning(normSim(await this.ctx.storage.get("sbxSim")), Date.now());
  }
  async simPurge(): Promise<void> {
    for (const k of ["ranger", "rangerSeen", "tvreg"]) {
      const m = await this.ctx.storage.get<Record<string, any>>(k); if (!m) continue;
      const keep = Object.fromEntries(Object.entries(m).filter(([x]) => !isSimCode(x)));
      if (Object.keys(keep).length !== Object.keys(m).length) await this.ctx.storage.put(k, keep);
    }
    const audit = await this.ctx.storage.get<any[]>("rangerAudit");
    if (audit && audit.some((a) => isSimCode(a?.code))) await this.ctx.storage.put("rangerAudit", audit.filter((a) => !isSimCode(a?.code)));
  }
  // ---- P15-E: deleted events ----
  private async dropEvent(type: string, codeIn: string): Promise<string> {
    const code = codeIn.toUpperCase(), s = this.ctx.storage;
    const events = (await s.get<EventRef[]>("events")) || [], hit = (e: EventRef) => e.type === type && String(e.code).toUpperCase() === code;
    const ev = events.find(hit), gone = (await s.get<Record<string, number>>("evDel")) || {};
    const w: Record<string, unknown> = {}, id = `${type}:${code}`;
    if (!gone[id]) { gone[id] = Date.now(); w.evDel = Object.fromEntries(Object.entries(gone).sort((a, b) => b[1] - a[1]).slice(0, 1500)); }
    if (ev) w.events = events.filter((e) => !hit(e));
    const links = (await s.get<Record<string, { code: string; nonce: number }>>("reglinks")) || {}, dead = Object.keys(links).filter((k) => links[k].code.toUpperCase() === code);
    if (dead.length) { for (const k of dead) delete links[k]; w.reglinks = links; }
    for (const key of ["ranger", "rangerSeen"]) {
      const m = (await s.get<Record<string, any>>(key)) || {}, ks = Object.keys(m).filter((k) => k.startsWith(code + ":"));
      if (ks.length) { for (const k of ks) delete m[k]; w[key] = m; }
    }
    if (Object.keys(w).length) await s.put(w); // one write: the list, its links and the refusal to list it again
    return ev ? ev.name || code : "";
  }
  private async eventAudit(e: { by: string; role?: string; action: string; type: string; code: string; name: string; counts?: any }): Promise<void> {
    const l = (await this.ctx.storage.get<any[]>("evAudit")) || []; l.unshift({ at: Date.now(), ...e });
    await this.ctx.storage.put("evAudit", l.slice(0, 300));
  }

  // ---- GAP3: display courses + display push ----
  async displayCourses(): Promise<DisplayCourse[]> {
    const first = await this.ctx.storage.get<DisplayCourse>("displayCourse");
    const more = (await this.ctx.storage.get<DisplayCourse[]>("displayCoursesMore")) || [];
    const out: DisplayCourse[] = [];
    for (const x of [first, ...(Array.isArray(more) ? more : [])]) if (x && x.cid && !out.some((y) => sameDc(x, y))) out.push(x);
    return out.slice(0, DISPLAY_COURSES_MAX);
  }
  async putDisplayCourses(l: DisplayCourse[]): Promise<void> {
    if (!l.length) { await this.ctx.storage.delete(["displayCourse", "displayCoursesMore"]); return; }
    await this.ctx.storage.put({ displayCourse: l[0], displayCoursesMore: l.slice(1) });
  }
  dispWake(): number {
    let n = 0;
    for (const ws of this.ctx.getWebSockets(DISP_TAG)) {
      try { const a: any = ws.deserializeAttachment() || {}; a.n = (Number(a.n) || 0) + 1; ws.serializeAttachment(a); ws.send(JSON.stringify({ t: "snap", v: a.n + 1, d: { n: a.n } })); n++; } catch { /* closed */ }
    }
    return n;
  }
  dispRevoke(keep: string | null): void {
    for (const ws of this.ctx.getWebSockets(DISP_TAG)) {
      let h = ""; try { h = String((ws.deserializeAttachment() as any)?.h || ""); } catch { /* */ }
      if (keep && h === keep) continue;
      try { ws.send(JSON.stringify({ t: "bye", why: "revoked" })); } catch { /* */ }
      try { ws.close(4403, "revoked"); } catch { /* */ }
    }
  }
  // A display says nothing on this socket but "ping" (answered by the runtime). Anything else ends it.
  async webSocketMessage(ws: WebSocket, _m: string | ArrayBuffer) { try { ws.close(4400, "no-input"); } catch { /* */ } }
  async webSocketClose(ws: WebSocket) { try { ws.close(); } catch { /* */ } }
  async webSocketError(ws: WebSocket) { try { ws.close(); } catch { /* */ } }

  // P13 (workstream D) — the test club's audit trail (who, when, what) for resets and the simulation. Newest first, capped.
  async sbxAudit(by: string, action: string, detail: any): Promise<{ at: number; by: string; action: string; detail: any }> {
    const entry = { at: Date.now(), by: String(by || "").slice(0, 80), action, detail };
    const l = (await this.ctx.storage.get<any[]>("sbxAudit")) || []; l.unshift(entry);
    await this.ctx.storage.put("sbxAudit", l.slice(0, 200));
    return entry;
  }
  // What only the test club's own views carry: the simulation and (for a signed-in member) the audit trail. Every other
  // organisation gets nothing here.
  async sbxExtras(meta: any, withAudit: boolean): Promise<Record<string, any>> {
    if (!meta || meta.env !== "test" || meta.orgId !== SANDBOX_ORG_ID) return {};
    const sim = normSim(await this.ctx.storage.get("sbxSim"));
    return { sim: sim ? { ...sim, running: simRunning(sim, Date.now()) } : null, ...(withAudit ? { testAudit: ((await this.ctx.storage.get<any[]>("sbxAudit")) || []).slice(0, 50) } : {}) };
  }
}
