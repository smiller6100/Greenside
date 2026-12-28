/// <reference types="@cloudflare/workers-types" />
// LGDASH9 — "Start My Round" for a league week: a server-authorized association between one ordinary everyday round
// (GolfRound, played in Round.tsx like any other round) and a league / season / event / member.
//
// Two halves, both here so League.ts and index.ts carry only one-line hooks:
//   Worker  handleLeagueStart()  POST /api/league/:code/start  {eventId, partners?, subs?, guests?, action?}
//             1 asks the League DO to CHECK (identity, week, window, duplicates) -> resume | refusal | plan + nonce
//             2 creates the round through the shared createRound (course, tees, holes, format from the week)
//             3 asks the League DO to COMMIT the association (nonce-checked) and returns this golfer's seat
//   DO      leagueStartDO()      /start {phase: check | commit | abort | release}  (reached only through 1-3 above:
//                                 the public route rebuilds the body; a client never names a phase or a round)
//
// Storage (League DO, plain keys, additive — no migration):
//   lgs:<eventId>   Record<memberId, StartRec>   who started which round for that week (secrets never in /state)
//   lgsr:<eventId>  Record<memberId, {nonce, at}> a start in flight (30 s) — a second tap / phone waits, then resumes
//
// Duplicates: the DO is serialised (League.serial), so check + reserve is atomic; a second device's check sees the
// reservation (409 starting, retried by the client) or the committed record (resume). A round is created only once.
// Seats: each golfer's per-player key is minted here and installed by GolfRound /init (seatKeys), then handed ONLY
// to that golfer (their member token). The starter also gets the round's host token (it is their round).
import { cleanHcp, normName, type LeagueEvent, type Season } from "../src/lib/leagueCore.ts";
import { startBlock, courseRows, roundPlan, playWindow, type PlanGolfer, type MyStart } from "../src/lib/leagueDash.ts";
import { genCode } from "./security";
import { validLatLng, kmBetween } from "./geoValid";
import { normOwner } from "./facilityAuth";

export interface StartRec { roundCode: string; playerId: string; sk: string; host?: string; by: string; at: number; group: string[]; n?: number }
const RESERVE_MS = 30000;
// P10-C — a start is DURABLE from the moment it is planned. The starter's reservation records the round's code, host
// token, tag, plan and seat keys BEFORE the round exists, so any interruption (lost response, worker restart, DO
// eviction, commit after the hold lapsed, failed init) resumes the SAME round: createRound is idempotent per code and
// commit accepts only that code. Partners' holds still lapse after RESERVE_MS (they are free to start their own);
// the starter's own pending start lapses only after PENDING_MAX (an abandoned attempt), never in seconds.
const PENDING_MAX = 6 * 3600000;
type Hold = { nonce: string; at: number; owner?: string; rc?: string; host?: string; tag?: string; plan?: any; seatKeys?: Record<string, string>; lgStart?: any; prov?: any; skipped?: any[] };
const J = (d: any, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, "0")).join("");

// ---------------- League DO side ----------------
type Role = { admin: boolean; member: any | null };
export async function leagueStartDO(lg: any, request: Request, meta: any, role: Role): Promise<Response> {
  const b = await request.json<any>().catch(() => ({}));
  const phase = String(b.phase || "");
  const acct = request.headers.get("x-league-acct") || "";
  const store = lg.ctx.storage as DurableObjectStorage;
  const evId = String(b.eventId || "");
  const ev = evId ? await store.get<LeagueEvent>("ev:" + evId) : null;
  if (!role.member && !role.admin) return J({ ok: false, error: "forbidden", message: "Rejoin this league to play its rounds." }, 403);
  if (!ev) return J({ ok: false, error: "no_event", message: "That league week no longer exists." }, 404);
  const recsKey = "lgs:" + ev.id, resKey = "lgsr:" + ev.id;
  const recs: Record<string, StartRec> = (await store.get<Record<string, StartRec>>(recsKey)) || {};
  const res: Record<string, Hold> = (await store.get<Record<string, Hold>>(resKey)) || {};
  const now = Date.now();
  const ownPending = (k: string, v: Hold) => v.owner === k && !!v.rc;
  for (const [k, v] of Object.entries(res)) if (ownPending(k, v) ? now - v.at > PENDING_MAX : now - v.at > RESERVE_MS) delete res[k];
  const members: any[] = await lg.members();
  const me = role.member ? members.find((m) => m.id === role.member.id) || null : null;
  // P10-F — where this week's course is, from an earlier start: keyed by the catalog course id when known (two courses
  // can share a name), validated (never 0,0), else null so the Worker uses the catalog or geocodes.
  const geoKey = () => (ev.course as any)?.id ? "id:" + String((ev.course as any).id) : normName(String(ev.course?.name || ""));
  const knownGeo = async () => { const g = ((await store.get<Record<string, { lat: number; lng: number }>>("lgsgeo")) || {})[geoKey()]; return g ? validLatLng(g.lat, g.lng) : null; };
  const seat = (r: StartRec, mine: boolean) => ({ roundCode: r.roundCode, playerId: r.playerId, sk: r.sk, ...(mine && r.host ? { host: r.host } : {}), at: r.at, startedBy: r.by === me?.id ? null : (members.find((m) => m.id === r.by)?.name || null) });

  if (phase === "release") {
    if (!me) return J({ ok: false, error: "forbidden" }, 403);
    const r = recs[me.id]; if (!r) return J({ ok: true, released: false });
    if (ev.results?.[me.id]?.roundCode === r.roundCode || ev.pending?.[me.id]?.roundCode === r.roundCode)
      return J({ ok: false, error: "filed", message: "This round's card is already filed for the week, so it can't be released." }, 409);
    delete recs[me.id]; await store.put(recsKey, recs);
    const keep = ((await store.get<Record<string, number>>("lgsn:" + ev.id)) || {}); keep[me.id] = (keep[me.id] || 0) + 1; await store.put("lgsn:" + ev.id, keep);
    // League-level history (never the week's revision: a start/release changes no result, so it must not make a
    // commissioner's open week screen "stale").
    await lg.leagueAudit({ at: now, by: me.id, op: "start.release", memberId: me.id, roundCode: r.roundCode, detail: ev.id });
    return J({ ok: true, released: true });
  }

  if (phase === "check") {
    const seasons: Season[] = await lg.seasons();
    const season = seasons.find((s) => s.id === ev.seasonId) || null;
    const existing = me ? recs[me.id] : null;
    const counts = ((await store.get<Record<string, number>>("lgsn:" + ev.id)) || {});
    const blk = startBlock({ ev, season, tz: meta.tz || null, now, member: me ? { ...lg.publicMember(me), accountId: me.accountId || null } : null, acct, started: !!existing, startCount: me ? counts[me.id] || 0 : 0 });
    if (blk) return J({ ok: false, error: blk.code, message: blk.message, recover: blk.recover }, blk.code === "not_member" || blk.code === "account_mismatch" ? 403 : 409);
    if (existing) return J({ ok: true, resume: true, ...seat(existing, true) });
    const mineP = res[me.id];
    if (mineP && ownPending(me.id, mineP)) {
      // Another tap/phone is mid-start (fresh) -> wait; a lapsed or failed attempt -> resume it with the SAME round.
      if (now - mineP.at < RESERVE_MS && !b.recover) return J({ ok: false, error: "starting", message: "Your round is being set up on another tap or phone. One moment.", retry: true }, 409);
      mineP.at = now;
      for (const s of (mineP.plan?.seats || [])) if (s.memberId && s.memberId !== me.id && !recs[s.memberId] && !res[s.memberId]) res[s.memberId] = { nonce: mineP.nonce, at: now, owner: me.id };
      await store.put(resKey, res);
      return J({ ok: true, recovered: true, plan: mineP.plan, seatKeys: mineP.seatKeys, nonce: mineP.nonce, roundCode: mineP.rc, host: mineP.host, tag: mineP.tag, prov: mineP.prov, skipped: mineP.skipped || [], geo: await knownGeo(), lgStart: mineP.lgStart });
    }
    if (mineP) return J({ ok: false, error: "starting", message: "Your round is being set up on another tap or phone. One moment.", retry: true }, 409);
    // Playing partners: active members who haven't started or filed this week, and substitutes set for this week.
    const golfers: PlanGolfer[] = [{ memberId: me.id, name: me.name, hcpIndex: cleanHcp(me.hcp) }];
    const skipped: { name: string; why: string }[] = [];
    for (const id of (Array.isArray(b.partners) ? b.partners : []).map(String).slice(0, 7)) {
      const m = members.find((x) => x.id === id && !x.removedAt); if (!m || m.id === me.id || golfers.some((g) => g.memberId === m.id)) continue;
      if (recs[m.id] || res[m.id]) { skipped.push({ name: m.name, why: "already started" }); continue; }
      if (ev.results?.[m.id]) { skipped.push({ name: m.name, why: "already filed" }); continue; }
      if ((ev.subs || []).some((s) => s.memberId === m.id)) { skipped.push({ name: m.name, why: "has a substitute" }); continue; }
      golfers.push({ memberId: m.id, name: m.name, hcpIndex: cleanHcp(m.hcp) });
    }
    for (const id of (Array.isArray(b.subs) ? b.subs : []).map(String).slice(0, 7)) {
      const s = (ev.subs || []).find((x) => x.memberId === id); if (!s || golfers.some((g) => g.subFor === id)) continue;
      golfers.push({ subFor: id, name: s.name, hcpIndex: s.hcp ?? null });
    }
    for (const g of (Array.isArray(b.guests) ? b.guests : []).slice(0, 7)) {
      const name = String(g?.name || "").trim().replace(/\s+/g, " ").slice(0, 40); if (!name || golfers.some((x) => normName(x.name) === normName(name))) continue;
      golfers.push({ name, hcpIndex: cleanHcp(g?.hcp), guest: true });
    }
    const cr = courseRows(ev, Array.isArray(b.fill) ? b.fill : null);
    if ("error" in cr) {
      const msg = cr.error === "course_incomplete" ? "This week's course is missing a par on its scorecard, so the round can't be scored fairly. The commissioner can re-pick the course." : "The commissioner hasn't set the course for this week yet.";
      return J({ ok: false, error: cr.error, message: msg, recover: "commissioner" }, 409);
    }
    const plan = roundPlan(ev, season!, meta.name || "League", golfers.slice(0, 8), cr.rows);
    const seatKeys: Record<string, string> = {}; for (const p of plan.players) seatKeys[p.id] = hex(16);
    const nonce = hex(12);
    // P10-B — the round inherits the LEAGUE's authoritative environment and owner (a test-club league plays test
    // rounds: no prod analytics, no shared-catalog writes, no real clubhouse/intelligence). Set here, never by a client.
    const own = normOwner(meta.owner);
    const prov = { env: meta.env === "test" ? "test" : "prod", owner: own.kind === "facility" ? own : null, orgId: own.kind === "facility" ? own.facilityId : null };
    const lgStart = { code: meta.code, eventId: ev.id, seasonId: ev.seasonId, eventName: ev.name || null, date: ev.date, league: meta.name || "", ...(season?.play?.clubAssist === true ? { clubAssist: true } : {}) };
    const rc = genCode(), host = genCode(20), tag = hex(12);
    res[me.id] = { nonce, at: now, owner: me.id, rc, host, tag, plan, seatKeys, lgStart, prov, skipped };
    for (const s of plan.seats) if (s.memberId && s.memberId !== me.id) res[s.memberId] = { nonce, at: now, owner: me.id };
    await store.put(resKey, res);
    return J({ ok: true, plan, seatKeys, nonce, roundCode: rc, host, tag, prov, skipped, geo: await knownGeo(), lgStart });
  }

  if (phase === "fail") { // P10-C: the round couldn't be set up this time — the next tap resumes at once (same code)
    if (me && res[me.id] && res[me.id].nonce === String(b.nonce || "") && ownPending(me.id, res[me.id])) { res[me.id].at = now - RESERVE_MS - 1; await store.put(resKey, res); } // lapsed hold, not an abandoned one
    return J({ ok: true });
  }
  if (phase === "commit" || phase === "abort") {
    if (!me) return J({ ok: false, error: "forbidden" }, 403);
    const r0 = res[me.id];
    const mine = (id: string) => res[id] && r0 && res[id].nonce === r0.nonce;
    if (phase === "abort") { if (r0 && r0.nonce === b.nonce) for (const k of Object.keys(res)) if (res[k].nonce === b.nonce) delete res[k]; await store.put(resKey, res); return J({ ok: true }); }
    if (!r0 || r0.nonce !== String(b.nonce || "")) {
      // Lost response after a successful commit: the record exists, so answer with it (idempotent), never an error.
      if (recs[me.id]) return J({ ok: true, started: true, ...seat(recs[me.id], true) });
      return J({ ok: false, error: "expired", message: "Starting took too long. Try again." }, 409);
    }
    const roundCode = String(b.roundCode || "").toUpperCase(); if (!/^[A-Z0-9]{3,12}$/.test(roundCode)) return J({ ok: false, error: "bad" }, 400);
    if (r0.rc && roundCode !== r0.rc) return J({ ok: false, error: "bad" }, 400); // P10-C: only the round this start reserved
    const seats: { playerId: string; memberId: string | null }[] = Array.isArray(b.seats) ? b.seats : [];
    const keys: Record<string, string> = b.seatKeys && typeof b.seatKeys === "object" ? b.seatKeys : {};
    const group = seats.map((s) => s.memberId).filter(Boolean) as string[];
    for (const s of seats) {
      if (!s.memberId || (s.memberId !== me.id && !mine(s.memberId)) || recs[s.memberId]) continue;
      recs[s.memberId] = { roundCode, playerId: String(s.playerId), sk: String(keys[s.playerId] || ""), ...(s.memberId === me.id ? { host: String(b.host || "") } : {}), by: me.id, at: now, group };
    }
    for (const k of Object.keys(res)) if (res[k].nonce === r0.nonce) delete res[k];
    await store.put(recsKey, recs); await store.put(resKey, res);
    const vg = b.geo ? validLatLng(b.geo.lat, b.geo.lng) : null;
    if (vg && ev.course?.name) {
      const g = (await store.get<Record<string, { lat: number; lng: number }>>("lgsgeo")) || {};
      g[geoKey()] = vg; await store.put("lgsgeo", Object.fromEntries(Object.entries(g).slice(-40)));
    }
    await lg.leagueAudit({ at: now, by: me.id, op: "start.round", memberId: me.id, roundCode, detail: `${ev.id} · ${seats.length} golfer${seats.length === 1 ? "" : "s"}` });
    return J({ ok: true, started: true, ...seat(recs[me.id], true) });
  }
  return J({ ok: false, error: "bad" }, 400);
}

/** /state addition: this member's own starts (no keys), which members have started each week (so the partner
 *  picker can say so), and for the commissioner every week's started rounds (who is on the course). */
export async function leagueStartView(lg: any, member: any | null, admin: boolean, events: LeagueEvent[], acct = ""): Promise<Record<string, any>> {
  const store = lg.ctx.storage as DurableObjectStorage;
  const members: any[] = await lg.members();
  // The signed-in account on this phone isn't the one this league spot belongs to (stale storage after an account
  // switch): the golfer is told before they tap Start, not after.
  const full = member ? members.find((m) => m.id === member.id) : null;
  const mismatch = !!(full?.accountId && acct && full.accountId !== acct);
  const all = await store.list<Record<string, StartRec>>({ prefix: "lgs:" });
  if (!all.size) return mismatch ? { meAcctMismatch: true } : {};
  const nm = (id: string) => members.find((m) => m.id === id)?.name || null;
  const myStarts: Record<string, MyStart> = {}, startedIds: Record<string, string[]> = {}, starts: Record<string, Record<string, { roundCode: string; at: number }>> = {};
  for (const [k, recs] of all) {
    const evId = k.slice(4); const ev = events.find((e) => e.id === evId); if (!ev) continue;
    startedIds[evId] = Object.keys(recs);
    if (admin) starts[evId] = Object.fromEntries(Object.entries(recs).map(([mid, r]) => [mid, { roundCode: r.roundCode, at: r.at }]));
    const r = member ? recs[member.id] : null;
    if (r) {
      // Not accepted / removed: the latest audit entry for this golfer and this round (members never see the audit).
      const last = [...(ev.audit || [])].reverse().find((a) => a.memberId === member.id && a.roundCode === r.roundCode && /^result\./.test(a.op));
      const outcome = last?.op === "result.reject" ? "rejected" : last?.op === "result.remove" ? "removed" : null;
      myStarts[evId] = { roundCode: r.roundCode, playerId: r.playerId, at: r.at, by: r.by, byName: r.by === member.id ? null : nm(r.by), group: r.group.filter((g) => g !== member.id).map((g) => nm(g) || "A member"), outcome };
    }
  }
  return { myStarts, startedIds, ...(admin ? { starts } : {}), ...(mismatch ? { meAcctMismatch: true } : {}) };
}

// ---------------- Worker side ----------------
export interface StartDeps {
  createRound: (env: any, ctx: ExecutionContext, cfg: any, fixed?: { code: string; adminToken: string; tag: string }) => Promise<{ code: string; adminToken: string; lat?: number | null; lng?: number | null }>;
  catalogGet?: (id: string) => Promise<any | null>;
  courseGate?: (env: any, cfg: any) => Promise<{ error: string; message: string; issues?: any[] } | null>; // P11-4
  sandboxGate?: (env: any, cfg: any) => Promise<{ error: string; message: string; status?: number } | null>; // P12R3 (review)
}
export async function handleLeagueStart(request: Request, env: any, ctx: ExecutionContext, stub: DurableObjectStub, fwdHeaders: Record<string, string>, deps: StartDeps): Promise<Response> {
  const b = await request.json<any>().catch(() => ({}));
  const eventId = String(b.eventId || "").slice(0, 40);
  const call = (body: any) => stub.fetch("https://do/start", { method: "POST", headers: fwdHeaders, body: JSON.stringify({ eventId, ...body }) });
  if (b.action === "release") return pass(await call({ phase: "release" }));
  const clean = (a: any, n = 7) => (Array.isArray(a) ? a.slice(0, n) : []);
  const ask = { phase: "check", partners: clean(b.partners).map((x: any) => String(x).slice(0, 40)), subs: clean(b.subs).map((x: any) => String(x).slice(0, 40)),
    guests: clean(b.guests).map((g: any) => ({ name: String(g?.name || "").slice(0, 40), hcp: g?.hcp ?? null })) };
  let r = await call({ ...ask, ...(b.recover ? { recover: true } : {}) }); let d: any = await r.json().catch(() => ({}));
  // A course whose stored snapshot lacks a par may still be complete on its authoritative catalog scorecard.
  let catalog: any = null;
  if (!d.ok && d.error === "course_incomplete" && deps.catalogGet) {
    const st: any = await (await stub.fetch("https://do/state", { headers: fwdHeaders })).json().catch(() => null);
    const cid = st?.events?.find((e: any) => e.id === eventId)?.course?.id;
    if (cid) catalog = await deps.catalogGet(String(cid)).catch(() => null);
    if (catalog?.holes?.length) { r = await call({ ...ask, fill: catalog.holes.map((h: any) => ({ num: h.num, par: h.par, si: h.si, yards: null })) }); d = await r.json().catch(() => ({})); }
  }
  if (!d.ok || d.resume) return J(d, r.status);
  const plan = d.plan;
  if (!catalog && plan.courseId && deps.catalogGet) catalog = await deps.catalogGet(String(plan.courseId)).catch(() => null);
  // P10-F — the catalog's validated location first; a remembered location only if valid AND plausibly the same course
  // (within 50 km of the catalog's); otherwise unknown -> createRound geocodes; never a (0,0) or unrelated course.
  const cat = validLatLng(catalog?.lat, catalog?.lng), mem = d.geo ? validLatLng(d.geo.lat, d.geo.lng) : null;
  const ll = cat || (mem && (!cat || kmBetween(cat, mem) < 50) ? mem : null);
  const prov = d.prov || { env: "prod", owner: null, orgId: null };
  let created: { code: string; adminToken: string; lat?: number | null; lng?: number | null };
  // P12R3 (review) — the synthetic test course never hosts a production league round. This runs on EVERY start that is
  // not a recovered one: the fuller gate below is skipped whenever the league has reserved a round code, which the
  // check phase always does, so it cannot be relied on for this.
  if (deps.sandboxGate && !d.recovered) {
    const g = await deps.sandboxGate(env, { roundType: "league", courseName: plan.courseName, courseWhere: plan.courseWhere, courseId: plan.courseId, env: prov.env });
    if (g) { await call({ phase: "abort", nonce: d.nonce }).catch(() => null); return J({ ok: false, ...g }, g.status || 422); }
  }
  // P12F — the authoritative course check runs on EVERY league start. (It used to be skipped whenever the league had
  // reserved a round code, which the check phase always does, so no league start was ever validated.)
  //   * A week whose course was picked from the catalog (it carries the catalog id) is validated like every other
  //     competition: the tee must be on the catalog's card and par / stroke index must be that tee's own rows; a course
  //     flagged for data review, an unknown id or an unreachable catalog refuses the start (fail closed).
  //   * A week on the league's OWN card (no catalog id: a typed or custom course) keeps working: the card is checked
  //     for structure only, the round is stamped courseSource "custom" and is reported as not validated
  //     (courseCheck "custom"); it never writes to the shared catalog. A name the catalog also knows, or knows twice,
  //     does not turn the league's card into that course's.
  //   * A RECOVERED start already passed the gate when it was planned; its round may already exist, so a refusal now
  //     would orphan it. The gate is asked again only to restore the provenance stamps and is never a refusal.
  let courseCheck: "catalog" | "custom" | null = null; const stamp: any = {};
  if (deps.courseGate) {
    const own = !plan.courseId;
    const gcfg: any = { roundType: "league", formats: plan.formats, handicapMode: plan.handicapMode, course: plan.course, tees: plan.tees, teeName: plan.teeName, courseName: plan.courseName, courseWhere: plan.courseWhere, courseId: plan.courseId, env: prov.env,
      ...(plan.teeCategory ? { teeCategory: plan.teeCategory, rating: plan.rating ?? null, slope: plan.slope ?? null } : {}),
      ...(own ? { customCard: { reason: "the league's own scorecard (course not picked from the course database)" } } : {}) };
    let g: any = null; try { g = await deps.courseGate(env, gcfg); } catch { g = { error: "course-check-unavailable", status: 503, message: "The course database couldn't be checked just now, so the round wasn't started. Try again in a moment." }; }
    if (g && own && g.error === "course-ambiguous") { g = null; gcfg.courseSource = "custom"; } // the name is only a label on the league's own card
    if (g && !d.recovered) {
      await call({ phase: "abort", nonce: d.nonce }).catch(() => null);
      const fix = g.error === "course-check-unavailable" || g.error === "course-unavailable" ? {} : { recover: "commissioner" };
      return J({ ok: false, ...g, ...fix }, g.status || 422);
    }
    if (!g) { if (prov.env === "test") courseCheck = null; else { courseCheck = gcfg.courseSource === "catalog" ? "catalog" : "custom"; for (const k of ["courseId", "courseRev", "courseSource"]) if (gcfg[k] != null) stamp[k] = gcfg[k]; } }
  }
  try {
    created = await deps.createRound(env, ctx, {
      name: plan.name, formats: plan.formats, games: { wolf: false, nines: false, sixes: false, vegas: false, nassau: false, bbb: false, bestball: false },
      outing: false, roundType: "league", groupCount: 4, handicapMode: plan.handicapMode,
      course: plan.course, tees: plan.tees, defaultTee: plan.teeName, teeName: plan.teeName,
      courseName: plan.courseName, courseWhere: plan.courseWhere, courseId: plan.courseId, courseLayout: plan.courseLayout,
      lat: ll ? ll.lat : undefined, lng: ll ? ll.lng : undefined, // unknown: createRound geocodes the course by name (as for any round)
      rating: plan.rating, slope: plan.slope, holesPlayed: plan.holesPlayed, ...(plan.nines ? { nines: plan.nines } : {}), ...(plan.teeCategory ? { teeCategory: plan.teeCategory } : {}),
      players: plan.players, seatKeys: d.seatKeys, lgStart: d.lgStart, noClubAssist: d.lgStart?.clubAssist !== true, // the commissioner's setting when the round began
      ...stamp, ...(courseCheck ? { courseCheck } : {}), // P12F: what the course gate accepted (catalog id + revision, or the league's own card)
      env: prov.env === "test" ? "test" : "prod", orgId: prov.orgId || null, owner: prov.owner || null, // P10-B: the league's own provenance
    }, d.roundCode && d.host && d.tag ? { code: String(d.roundCode), adminToken: String(d.host), tag: String(d.tag) } : undefined);
  } catch (e: any) {
    // A code collision with an unrelated round: abandon this attempt entirely (the next tap plans a fresh code).
    // Anything else: keep the durable pending start and let the next tap resume the SAME round immediately.
    if (String(e?.message || "") === "code-collision") await call({ phase: "abort", nonce: d.nonce }).catch(() => null);
    else await call({ phase: "fail", nonce: d.nonce }).catch(() => null);
    return J({ ok: false, error: "create_failed", message: "Couldn't set up the round. Try again.", retry: true }, 503);
  }
  const geo = ll || validLatLng(created.lat, created.lng);
  const c = await call({ phase: "commit", nonce: d.nonce, roundCode: created.code, host: created.adminToken, seats: plan.seats, seatKeys: d.seatKeys, geo });
  const cd: any = await c.json().catch(() => ({}));
  return J({ ...cd, skipped: d.skipped || [], group: plan.seats.map((s: any) => s.name), ...(courseCheck ? { courseCheck } : {}) }, c.status);
}
const pass = (r: Response) => new Response(r.body, { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
export { playWindow };
