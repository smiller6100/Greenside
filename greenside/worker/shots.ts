// P16-B1 — a golfer's tracked shots, kept in their OWN account object (UserProfile), one record a round. Only the golfer's
// signed-in account reads or writes them: no friend, club, group or administrator route reads these records, and the
// account's ordinary read (/me) does not carry them.
//   shots:<r|c>:<code>  one round (r) or Ryder Cup match (c): { holes, gone, at, env, closed }. `gone` keeps the ids of deleted
//                       shots, so a second phone that still has one cannot bring it back.
//   shotmeta            { rev, gen, wiped, closed, ops }: rev moves with every change and never goes back (a phone ignores an
//                       answer older than one it has seen); gen counts the times everything was deleted, ops = which requests did it.
//   shotdoubt           shots a "Delete all" took that the golfer had not seen when they said it: the phone that marked them is told.
// What came before what is decided by gen and rev, never by a clock: a phone sends the gen it knew when its shots were marked, and
// a shot from a phone that did not know of the last "Delete all" is not taken, however late or early the request arrives.
// Limits are exact, for shots and for the ids of deleted ones. What cannot be taken is named in the answer (`over`), so the
// phone keeps it and nothing is lost without a word. When old ids must make room, `closed` takes their place: a shot from
// before it that is not stored here is not taken either.
// Only a REAL round's shots are stored: the round or Cup itself says whether it is one (worker/index.ts, shotEnv), never the
// phone; "cannot tell" is not "real".
// A deleted round's shots stop counting with the round, come back if it is restored, and are erased after 30 days: at every
// request, and by the object's own timer when the golfer never comes back.
import { newestRows, rowsOf, shotId, MAX_HOLE_SHOTS, MAX_ROUND_SHOTS, onTestGround, type HoleShots, type Shot, type ShotRow } from "../src/lib/shotRules";

type Env = "prod" | "test";
type Doc = { holes: HoleShots; gone?: Record<string, number>; at: number; env?: Env; closed?: number };
type Meta = { rev: number; gen?: number; wiped?: number; closed?: number; ops?: [string, number][] };
/** A stored shot also says at which revision it came (v), from which phone (p), and by when at the latest it was marked (u). Phones are not sent these. */
type Kept = Shot & { v?: number; p?: string; u?: number };
export const SHOT_LIMIT = { total: 10000, round: MAX_ROUND_SHOTS, hole: MAX_HOLE_SHOTS, gone: 400, gones: 10000, shut: 1000, body: 200_000 };
export const KEEP_MS = 30 * 86400000, LONG_AFTER = 3600000;
const FROM = ["shot", "stood", "box", "map"], LIE = ["tee", "fairway", "rough", "bunker", "green"];
const fin = (x: any, lo: number, hi: number): number | null => { const n = Number(x); return x == null || !Number.isFinite(n) || n < lo || n > hi ? null : n; };
const KEY = /^(r|c):[A-Za-z0-9_-]{1,40}$/;
export const shotKeyOk = (k: unknown): k is string => typeof k === "string" && KEY.test(k);

/** One shot as the phone sent it, checked; null = not a shot. */
export function cleanShot(s: any, hole: number, now: number): Shot | null {
  if (!s || typeof s !== "object") return null;
  const lat = fin(s.lat, -90, 90), lng = fin(s.lng, -180, 180), at = fin(s.recordedAt, 1.5e12, now + 86400000), club = String(s.club || "").slice(0, 40);
  if (lat == null || lng == null || at == null || !club) return null;
  const o: Shot = { id: "", club, lat, lng, recordedAt: at, fixTs: fin(s.fixTs, 0, now + 86400000), dist: fin(s.dist, 0, 2000) };
  if (s.clubId) o.clubId = String(s.clubId).slice(0, 40); const acc = fin(s.acc, 0, 1000), acc0 = fin(s.acc0, 0, 1000); if (acc != null) o.acc = acc; if (acc0 != null) o.acc0 = acc0;
  if (FROM.includes(s.from)) o.from = s.from; if (LIE.includes(s.lie)) o.lie = s.lie;
  if (Array.isArray(s.aim)) { const a = fin(s.aim[0], -90, 90), b = fin(s.aim[1], -180, 180), side = fin(s.side, -500, 500); if (a != null && b != null && side != null) { o.aim = [a, b]; o.side = Math.round(side); } } // B4: both or neither
  o.id = /^[A-Za-z0-9_-]{4,40}$/.test(String(s.id || "")) ? String(s.id) : shotId({ ...o, id: undefined }, hole); return o;
}
const idOk = (x: unknown) => /^[A-Za-z0-9_-]{4,40}$/.test(String(x)), size = (d: Doc | null) => Object.values(d?.holes || {}).reduce((n, l) => n + (l?.length || 0), 0), goneOf = (d: Doc | null) => Object.keys(d?.gone || {}).length;
const bare = (h: HoleShots | undefined): HoleShots => Object.fromEntries(Object.entries(h || {}).map(([k, l]) => [k, (l as Kept[]).map(({ v: _v, p: _p, u: _u, ...x }) => x)]));
/** When a shot was marked, by its own id: a deleted one the account never had is remembered as at least that new. */
const idTime = (id: string): number => { const m = /^s([0-9a-z]{8})[0-9a-z]{6}$/.exec(id); return m ? parseInt(m[1], 36) : 0; };
const lastGone = (d: Doc | null) => Math.max(0, d?.closed || 0, ...Object.values(d?.gone || {}));
type From = { late: boolean; v: number; p: string; ahead: number };
/** What the account has and what a phone sent, together: every shot either of them has, less every one that was deleted.
 *  `over` names the shots there is no room for, `old` the ones from a phone that did not know everything had been deleted (`late`). */
export function mergeShots(doc: Doc | null, holes: any, gone: any, meta: Meta, now: number, from: From = { late: false, v: 0, p: "", ahead: 0 }): Doc & { over: string[]; old: string[] } {
  const g: Record<string, number> = { ...(doc?.gone || {}) }, over: string[] = [], before: string[] = [], had = new Map<string, number>(), cand: [number, Shot][] = [], out: HoleShots = {}; let closed = Math.max(doc?.closed || 0, 0), n = 0;
  const each = (h: any, f: (hole: number, s: any) => void) => { for (const [k, l] of Object.entries(h && typeof h === "object" ? h : {})) if (Array.isArray(l)) for (const s of l) f(Number(k), s); }, okHole = (h: number) => Number.isInteger(h) && h >= 1 && h <= 54;
  each(doc?.holes, (h, s) => { had.set(String(s.id), Number(s.recordedAt) || 0); cand.push([h, s]); });
  for (const id of Array.isArray(gone) ? gone : []) if (idOk(id) && g[String(id)] == null) g[String(id)] = had.get(String(id)) ?? Math.min(now + 86400000, Math.max(now, idTime(String(id))));
  const add: [number, Shot][] = [];
  each(holes, (h, raw) => {
    const s = okHole(h) ? cleanShot(raw, h, now) : null; if (!s) { if (raw && typeof raw === "object" && (raw.id || raw.recordedAt)) over.push(shotId(raw, h)); return; }
    if (had.has(s.id!) || g[s.id!] != null) return; had.set(s.id!, s.recordedAt);
    if (from.late) before.push(s.id!); else if (s.recordedAt <= Math.max(closed, meta.closed || 0)) over.push(s.id!); else add.push([h, Object.assign(s, { v: from.v, u: Math.min(now, s.recordedAt + from.ahead), ...(from.p ? { p: from.p } : {}) })]);
  });
  const old = (a: [number, Shot], b: [number, Shot]) => a[1].recordedAt - b[1].recordedAt; // what is stored keeps its place; then the oldest first
  for (const [h, s] of [...cand.sort(old), ...add.sort(old)]) { if (g[String(s.id)] != null) continue; const l = (out[h] ||= []); if (n >= SHOT_LIMIT.round || l.length >= SHOT_LIMIT.hole) { over.push(String(s.id)); continue; } l.push(s); n++; }
  for (const h of Object.keys(out)) { if (!out[Number(h)].length) delete out[Number(h)]; else out[Number(h)].sort((a, b) => a.recordedAt - b.recordedAt); }
  const ids = Object.entries(g).sort((a, b) => a[1] - b[1]); for (const [id, at] of ids.slice(0, Math.max(0, ids.length - SHOT_LIMIT.gone))) { closed = Math.max(closed, at); delete g[id]; }
  return { holes: out, gone: g, at: now, ...(doc?.env ? { env: doc.env } : {}), ...(closed ? { closed } : {}), over, old: before };
}
const newest = (d: Doc) => Math.max(0, ...Object.values(d.holes || {}).flatMap((l) => (l || []).map((s) => Number(s.recordedAt) || 0)), ...Object.values(d.gone || {}));
const codeOf = (round: string) => (round.startsWith("r:") ? round.slice(2) : null);
const expired = (t: any, now: number) => !!t && now - (Number(t.ts) || 0) > KEEP_MS;

/** The shots of rounds deleted over 30 days ago are erased. Answers with those rounds' codes, so phones drop their copies too. */
async function expire(st: DurableObjectStorage, now: number): Promise<string[]> {
  const dead: string[] = []; let n = 0; for (const [k, t] of await st.list<any>({ prefix: "tomb:" })) if (expired(t, now)) { const c = k.slice(5); dead.push(c); if (await st.get("shots:r:" + c)) { await st.delete("shots:r:" + c); n++; } }
  if (n) { const m = (await st.get<Meta>("shotmeta")) || { rev: 0 }; m.rev++; await st.put("shotmeta", m); } return dead;
}
async function arm(st: DurableObjectStorage, at: number) { const cur = await st.getAlarm(); if (cur == null || cur > at) await st.setAlarm(at); }
/** The timer: erase what is due, and set it again for the next deleted round that still has shots. */
export async function shotsAlarm(st: DurableObjectStorage, now = Date.now()): Promise<void> {
  await expire(st, now); let next = 0; for (const [k, t] of await st.list<any>({ prefix: "tomb:" })) { const at = (Number(t?.ts) || 0) + KEEP_MS + 1000; if (at > now && (!next || at < next) && (await st.get("shots:r:" + k.slice(5)))) next = at; } if (next) await st.setAlarm(next);
}
const testGround = (h: any): boolean => Object.values(h && typeof h === "object" ? h : {}).some((l) => Array.isArray(l) && l.some((s) => s && onTestGround(s.lat, s.lng)));
/** What this account's own records say about a round: they were filed as real or test by the Worker. (Records older than the test rounds' own list: the shots' positions say it.) */
async function envHere(st: DurableObjectStorage, round: string, t: any): Promise<Env | null> {
  const c = codeOf(round); if (!c) return null; if (await st.get("troom:" + c)) return "test"; if (await st.get("round:" + c)) return "prod"; return t?.rec ? (t.rec.env === "test" ? "test" : "prod") : null;
}

/** The account's limits, the same for every request that writes: the rounds that change so that round `k` can become `d` (null = the record goes).
 *  Shots: the oldest rounds make room, and a round older than all of them does not push out newer golf (`fits` = false, and nothing makes room).
 *  Ids of deleted shots: the oldest are put away as a date (`closed`) in their own round, which no shot stored there is affected by. */
async function room(st: DurableObjectStorage, k: string, prev: Doc | null, d: Doc, meta: Meta): Promise<{ fits: boolean; out: Map<string, Doc | null> }> {
  const out = new Map<string, Doc | null>(), more = size(d) > size(prev); if (!more && goneOf(d) <= goneOf(prev)) return { fits: true, out };
  const docs = [...(await st.list<Doc>({ prefix: "shots:" }))].filter(([key]) => key !== k); let fits = true, closed = meta.closed || 0;
  if (more) {
    let n = docs.reduce((s, [, x]) => s + size(x), size(d)); const mine = newest(d);
    for (const [key, x] of docs.filter(([, x]) => size(x)).sort((p, q) => newest(p[1]) - newest(q[1]))) { if (n <= SHOT_LIMIT.total || newest(x) >= mine) break; out.set(key, null); n -= size(x); closed = Math.max(closed, newest(x), x.closed || 0); }
    if (n > SHOT_LIMIT.total) { fits = false; closed = meta.closed || 0; out.clear(); }
  }
  const left = docs.filter(([key]) => !out.has(key)); let g = left.reduce((s, [, x]) => s + goneOf(x), goneOf(d));
  for (const [key, x] of left.filter(([, x]) => goneOf(x)).sort((p, q) => lastGone(p[1]) - lastGone(q[1]))) { if (g <= SHOT_LIMIT.gones) break; g -= goneOf(x); out.set(key, { ...x, gone: {}, closed: lastGone(x) }); }
  // Rounds with nothing left but that date are bounded too.
  const shut = left.map(([key, x]) => [key, out.get(key) || x] as [string, Doc]).filter(([, x]) => !size(x) && !goneOf(x)).sort((p, q) => lastGone(p[1]) - lastGone(q[1]));
  for (const [key, x] of shut.slice(0, Math.max(0, shut.length - SHOT_LIMIT.shut))) { out.set(key, null); closed = Math.max(closed, lastGone(x)); }
  if (closed) meta.closed = closed; return { fits, out };
}

/** The account object's side. The caller has already checked the account's secret. `x-shot-env` is the Worker's own word. */
export async function shotsDO(st: DurableObjectStorage, request: Request, url: URL): Promise<Response> {
  const now = Date.now(), J = (x: any, status = 200) => Response.json(x, { status }), dead = await expire(st, now), meta: Meta = (await st.get<Meta>("shotmeta")) || { rev: 0 }, int = (x: unknown) => (Number.isInteger(Number(x)) && Number(x) > 0 ? Number(x) : 0);
  let knew = int(url.searchParams.get("gen")); const doubt = async () => (await st.get<Record<string, number>>("shotdoubt")) || {};
  const head = () => ({ ok: true, rev: meta.rev, gen: meta.gen || 0, wipedAgo: meta.wiped ? now - meta.wiped : null });
  /** For a phone that did not know of the last "Delete all": which of its shots the golfer had not seen when they said it. */
  const news = async () => { if (knew >= (meta.gen || 0)) return {}; const l = Object.entries(await doubt()).filter(([, g]) => g > knew).map(([id]) => id); return l.length ? { doubt: l } : {}; };
  if (request.method === "GET") {
    const one = url.searchParams.get("round"); if (one != null) {
      if (!shotKeyOk(one)) return J({ ok: false, error: "bad-round" }, 400); const c = codeOf(one), t = c ? await st.get<any>("tomb:" + c) : null; if (expired(t, now)) return J({ ...head(), ...(await news()), expired: true, holes: {} });
      const d = await st.get<Doc>("shots:" + one), e = (await envHere(st, one, t)) || d?.env; return J({ ...head(), ...(await news()), ...(e === "test" ? { test: true } : {}), holes: e === "test" ? {} : bare(d?.holes) });
    }
    const all = url.searchParams.get("all") === "1"; if (!all && url.searchParams.get("rev") === String(meta.rev) && meta.rev) return J({ ok: true, same: true, rev: meta.rev, gen: meta.gen || 0 });
    const docs = await st.list<Doc>({ prefix: "shots:" }), rows: ShotRow[] = [], out: Record<string, HoleShots> = {}; let total = 0;
    for (const [k, d] of docs) {
      const key = k.slice(6), n = size(d), c = codeOf(key); if (!n || (c && (await st.get("tomb:" + c)))) continue; if ((c && (await st.get("troom:" + c)) ? "test" : d.env || (await envHere(st, key, null))) !== "prod") continue; // not known to be real: it says nothing
      total += n; if (all) out[key] = bare(d.holes); else rows.push(...rowsOf(key, d.holes, now));
    }
    return J(all ? { ok: true, rounds: out } : { ...head(), ...(await news()), total, rows: newestRows(rows), dead });
  }
  const b = await request.json<any>().catch(() => null); if (!b || typeof b !== "object") return J({ ok: false, error: "bad-request" }, 400);
  if (b.gen != null) knew = int(b.gen); const phone = /^[A-Za-z0-9]{4,20}$/.test(String(b.by || "")) ? String(b.by) : "";
  const save = async (k: string, d: Doc) => { if (size(d) || goneOf(d) || d.closed) await st.put(k, d); else await st.delete(k); };
  if (request.method === "PUT") {
    if (!shotKeyOk(b.round)) return J({ ok: false, error: "bad-round" }, 400);
    const k = "shots:" + b.round, c = codeOf(b.round), t = c ? await st.get<any>("tomb:" + c) : null; if (expired(t, now)) return J({ ...head(), ...(await news()), expired: true, holes: {} }); // deleted for good: no older phone brings it back
    const prev = (await st.get<Doc>(k)) || null, told = request.headers.get("x-shot-env"), e = testGround(b.holes) || testGround(prev?.holes) ? "test" : (await envHere(st, b.round, t)) || prev?.env || (told === "prod" || told === "test" ? told : null);
    if (!e) return J({ ok: false, error: "need-env", cups: c ? [] : ((await st.get<any[]>("cups")) || []).map((x) => String(x?.code || "")) }, 409);
    if (e === "test") { if (prev) { await st.delete(k); meta.rev++; await st.put("shotmeta", meta); } return J({ ...head(), ...(await news()), test: true, holes: {} }); }
    // `now` is the phone's own clock when it sent this: it says how old a shot was by then, and decides nothing about order.
    let { over, old, ...d } = mergeShots(prev, b.holes, b.gone, meta, now, { late: knew < (meta.gen || 0), v: meta.rev + 1, p: phone, ahead: Number(b.now) > 0 ? now - Number(b.now) : 0 }); d.env = "prod"; const was = size(prev), { fits, out } = await room(st, k, prev, d, meta);
    if (!fits) { const { over: _o, old: _p, ...rest } = mergeShots(prev, {}, b.gone, meta, now), have = new Set(Object.values(rest.holes).flat().map((s) => s.id)); over = [...over, ...Object.values(d.holes).flat().map((s) => String(s.id)).filter((id) => !have.has(id))]; d = { ...rest, env: "prod" }; }
    if (out.size || !prev || JSON.stringify([prev.holes, prev.gone || {}, prev.closed || 0]) !== JSON.stringify([d.holes, d.gone || {}, d.closed || 0])) { for (const [x, y] of out) await (y ? st.put(x, y) : st.delete(x)); if (prev || out.size || size(d) || goneOf(d)) { await save(k, d); meta.rev++; await st.put("shotmeta", meta); if (t) await arm(st, (Number(t.ts) || now) + KEEP_MS + 1000); } }
    return J({ ...head(), ...(await news()), was, n: size(d), holes: bare(d.holes), ...(over.length ? { over } : {}), ...(old.length ? { old } : {}) });
  }
  if (request.method === "DELETE") {
    if (b.all === true) {
      // The same request twice (`op`) does nothing more, however late the second one comes. `base`: the newest revision the phone had seen when the golfer said so.
      const op = idOk(b.op) ? String(b.op) : "", done = op ? (meta.ops || []).find(([o]) => o === op) : undefined; if (done) return J({ ...head(), repeat: true, opGen: done[1] });
      // Everything the phone knew of goes, and everything it sent itself. What another phone sent meanwhile goes as well, but that phone is told and keeps it, uncounted.
      // Only golf the account received long after the golfer said so stays: they said it with no signal, and played on with another phone.
      const base = b.base == null ? Infinity : Number(b.base) || 0, gen = (meta.gen || 0) + 1, said = now - Math.min(366 * 86400000, Math.max(0, Number(b.ago) || 0)), unsure = await doubt(); let grew = false;
      for (const [k, d] of await st.list<Doc>({ prefix: "shots:" })) {
        const holes: HoleShots = {}; for (const [h, l] of Object.entries(d.holes || {})) for (const s of (l || []) as Kept[]) { if ((s.v || 0) <= base || (phone && s.p === phone)) continue; if ((s.u || 0) > said + LONG_AFTER) (holes[Number(h)] ||= []).push(s); else { unsure[String(s.id)] = gen; grew = true; } }
        await save(k, { ...d, holes });
      }
      if (grew) await st.put("shotdoubt", Object.fromEntries(Object.entries(unsure).sort((x, y) => y[1] - x[1]).slice(0, SHOT_LIMIT.total)));
      meta.rev++; meta.gen = gen; meta.wiped = Math.max(meta.wiped || 0, said); if (op) meta.ops = [...(meta.ops || []), [op, gen] as [string, number]].slice(-50); await st.put("shotmeta", meta); return J({ ...head(), opGen: gen });
    }
    if (!shotKeyOk(b.round) || !Array.isArray(b.ids)) return J({ ok: false, error: "bad-request" }, 400);
    const c = codeOf(b.round); if (c && expired(await st.get("tomb:" + c), now)) return J({ ...head(), ...(await news()), expired: true, holes: {} });
    const k = "shots:" + b.round, prev = (await st.get<Doc>(k)) || null, { over: _o, old: _p, ...d } = mergeShots(prev, {}, b.ids, meta, now), { out } = await room(st, k, prev, d, meta);
    for (const [x, y] of out) await (y ? st.put(x, y) : st.delete(x)); await save(k, d); meta.rev++; await st.put("shotmeta", meta); return J({ ...head(), ...(await news()), was: size(prev), n: size(d), holes: bare(d.holes) });
  }
  return J({ ok: false }, 405);
}
/** A round of this account was deleted or restored: phones ask again, so its shots stop (or start) counting there too. */
export async function shotsMoved(st: DurableObjectStorage, code: string): Promise<void> {
  if (!(await st.get("shots:r:" + code))) return; const m = (await st.get<Meta>("shotmeta")) || { rev: 0 }; m.rev++; await st.put("shotmeta", m);
  const t = await st.get<any>("tomb:" + code); if (t) await arm(st, (Number(t.ts) || Date.now()) + KEEP_MS + 1000);
}
