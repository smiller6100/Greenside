// P16-B1 — a golfer's tracked shots, kept in their OWN account object (UserProfile), one record a round. Only the golfer's
// signed-in account reads or writes them: no friend, club, group or administrator route reads these records, and the
// account's ordinary read (/me) does not carry them.
//   shots:<r|c>:<code>  one round (r) or Ryder Cup match (c): { holes, gone, at, env, closed }. `gone` keeps the ids of deleted
//                       shots, so a second phone that still has one cannot bring it back.
//   shotmeta            { rev, wiped, closed, op }: rev moves with every change and never goes back (a phone ignores an answer
//                       older than one it has seen); wiped = when everything was deleted, op = which request did it.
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
type Meta = { rev: number; wiped?: number; closed?: number; op?: string };
export const SHOT_LIMIT = { total: 10000, round: MAX_ROUND_SHOTS, hole: MAX_HOLE_SHOTS, gone: 400, gones: 10000, body: 200_000 };
export const KEEP_MS = 30 * 86400000;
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
  o.id = /^[A-Za-z0-9_-]{4,40}$/.test(String(s.id || "")) ? String(s.id) : shotId({ ...o, id: undefined }, hole); return o;
}
const idOk = (x: unknown) => /^[A-Za-z0-9_-]{4,40}$/.test(String(x)), size = (d: Doc | null) => Object.values(d?.holes || {}).reduce((n, l) => n + (l?.length || 0), 0), goneOf = (d: Doc | null) => Object.keys(d?.gone || {}).length;
/** What the account has and what a phone sent, together: every shot either of them has, less every one that was deleted.
 *  `over` names the shots that were sent and are not taken. `skew`: how far the phone's clock is behind this one. */
export function mergeShots(doc: Doc | null, holes: any, gone: any, meta: Meta, now: number, skew = 0): Doc & { over: string[] } {
  const g: Record<string, number> = { ...(doc?.gone || {}) }, over: string[] = [], had = new Map<string, number>(), cand: [number, Shot][] = [], out: HoleShots = {}; let closed = Math.max(doc?.closed || 0, 0), n = 0;
  const each = (h: any, f: (hole: number, s: any) => void) => { for (const [k, l] of Object.entries(h && typeof h === "object" ? h : {})) if (Array.isArray(l)) for (const s of l) f(Number(k), s); }, okHole = (h: number) => Number.isInteger(h) && h >= 1 && h <= 54;
  each(doc?.holes, (h, s) => { had.set(String(s.id), Number(s.recordedAt) || 0); cand.push([h, s]); });
  for (const id of Array.isArray(gone) ? gone : []) if (idOk(id) && g[String(id)] == null) g[String(id)] = had.get(String(id)) ?? now;
  const add: [number, Shot][] = [];
  each(holes, (h, raw) => {
    const s = okHole(h) ? cleanShot(raw, h, now) : null; if (!s) { if (raw && typeof raw === "object" && (raw.id || raw.recordedAt)) over.push(shotId(raw, h)); return; }
    if (had.has(s.id!) || g[s.id!] != null || s.recordedAt + skew <= (meta.wiped || 0)) return; had.set(s.id!, s.recordedAt);
    if (s.recordedAt <= Math.max(closed, meta.closed || 0)) over.push(s.id!); else add.push([h, s]);
  });
  const old = (a: [number, Shot], b: [number, Shot]) => a[1].recordedAt - b[1].recordedAt; // what is stored keeps its place; then the oldest first
  for (const [h, s] of [...cand.sort(old), ...add.sort(old)]) { if (g[String(s.id)] != null) continue; const l = (out[h] ||= []); if (n >= SHOT_LIMIT.round || l.length >= SHOT_LIMIT.hole) { over.push(String(s.id)); continue; } l.push(s); n++; }
  for (const h of Object.keys(out)) { if (!out[Number(h)].length) delete out[Number(h)]; else out[Number(h)].sort((a, b) => a.recordedAt - b.recordedAt); }
  const ids = Object.entries(g).sort((a, b) => a[1] - b[1]); for (const [id, at] of ids.slice(0, Math.max(0, ids.length - SHOT_LIMIT.gone))) { closed = Math.max(closed, at); delete g[id]; }
  return { holes: out, gone: g, at: now, ...(doc?.env ? { env: doc.env } : {}), ...(closed ? { closed } : {}), over };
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

/** The account object's side. The caller has already checked the account's secret. `x-shot-env` is the Worker's own word. */
export async function shotsDO(st: DurableObjectStorage, request: Request, url: URL): Promise<Response> {
  const now = Date.now(), J = (x: any, status = 200) => Response.json(x, { status }), dead = await expire(st, now), meta: Meta = (await st.get<Meta>("shotmeta")) || { rev: 0 }, head = () => ({ ok: true, rev: meta.rev, wiped: meta.wiped || 0, wipedAgo: meta.wiped ? now - meta.wiped : null });
  if (request.method === "GET") {
    const one = url.searchParams.get("round"); if (one != null) {
      if (!shotKeyOk(one)) return J({ ok: false, error: "bad-round" }, 400); const c = codeOf(one), t = c ? await st.get<any>("tomb:" + c) : null; if (expired(t, now)) return J({ ...head(), expired: true, holes: {} });
      const d = await st.get<Doc>("shots:" + one), e = (await envHere(st, one, t)) || d?.env; return J({ ...head(), ...(e === "test" ? { test: true } : {}), holes: e === "test" ? {} : d?.holes || {} });
    }
    const all = url.searchParams.get("all") === "1"; if (!all && url.searchParams.get("rev") === String(meta.rev) && meta.rev) return J({ ok: true, same: true, rev: meta.rev });
    const docs = await st.list<Doc>({ prefix: "shots:" }), rows: ShotRow[] = [], out: Record<string, HoleShots> = {}; let total = 0;
    for (const [k, d] of docs) {
      const key = k.slice(6), n = size(d), c = codeOf(key); if (!n || (c && (await st.get("tomb:" + c)))) continue; if ((c && (await st.get("troom:" + c)) ? "test" : d.env || (await envHere(st, key, null))) !== "prod") continue; // not known to be real: it says nothing
      total += n; if (all) out[key] = d.holes; else rows.push(...rowsOf(key, d.holes, now));
    }
    return J(all ? { ok: true, rounds: out } : { ...head(), total, rows: newestRows(rows), dead });
  }
  const b = await request.json<any>().catch(() => null); if (!b || typeof b !== "object") return J({ ok: false, error: "bad-request" }, 400);
  const save = async (k: string, d: Doc) => { if (size(d) || goneOf(d) || d.closed) await st.put(k, d); else await st.delete(k); };
  if (request.method === "PUT") {
    if (!shotKeyOk(b.round)) return J({ ok: false, error: "bad-round" }, 400);
    const k = "shots:" + b.round, c = codeOf(b.round), t = c ? await st.get<any>("tomb:" + c) : null; if (expired(t, now)) return J({ ...head(), expired: true, holes: {} }); // deleted for good: no older phone brings it back
    const prev = (await st.get<Doc>(k)) || null, told = request.headers.get("x-shot-env"), e = testGround(b.holes) || testGround(prev?.holes) ? "test" : (await envHere(st, b.round, t)) || prev?.env || (told === "prod" || told === "test" ? told : null);
    if (!e) return J({ ok: false, error: "need-env", cups: c ? [] : ((await st.get<any[]>("cups")) || []).map((x) => String(x?.code || "")) }, 409);
    if (e === "test") { if (prev) { await st.delete(k); meta.rev++; await st.put("shotmeta", meta); } return J({ ...head(), test: true, holes: {} }); }
    const ahead = Number.isFinite(Number(b.now)) && Number(b.now) > 0 ? now - Number(b.now) : 0, skew = Math.abs(ahead) > 3000 ? ahead : 0;
    let { over, ...d } = mergeShots(prev, b.holes, b.gone, meta, now, skew); d.env = "prod"; const was = size(prev), more = size(d) > was, evict: string[] = [];
    if (more || goneOf(d) > goneOf(prev)) { // at the account's limit the oldest rounds make room; a round older than all of them does not push out newer golf
      const docs = [...(await st.list<Doc>({ prefix: "shots:" }))].filter(([key]) => key !== k).map(([key, x]) => ({ key, n: size(x), g: goneOf(x), t: newest(x) })).sort((p, q) => p.t - q.t); let n = docs.reduce((s, x) => s + x.n, size(d)), g = docs.reduce((s, x) => s + x.g, goneOf(d)); const mine = newest(d);
      for (const x of docs) { if (n <= SHOT_LIMIT.total && g <= SHOT_LIMIT.gones) break; if (x.t >= mine) break; evict.push(x.key); n -= x.n; g -= x.g; meta.closed = Math.max(meta.closed || 0, x.t); }
      if (n > SHOT_LIMIT.total && more) { const kept = mergeShots(prev, {}, b.gone, meta, now), have = new Set(Object.values(kept.holes).flat().map((s) => s.id)); over = [...over, ...Object.values(d.holes).flat().map((s) => String(s.id)).filter((id) => !have.has(id))]; const { over: _o, ...rest } = kept; d = { ...rest, env: "prod" }; }
      if (g > SHOT_LIMIT.gones) { d.closed = Math.max(d.closed || 0, ...Object.values(d.gone || {})); d.gone = {}; }
    }
    if (evict.length || !prev || JSON.stringify([prev.holes, prev.gone || {}, prev.closed || 0]) !== JSON.stringify([d.holes, d.gone || {}, d.closed || 0])) { for (const x of evict) await st.delete(x); if (prev || size(d) || goneOf(d)) { await save(k, d); meta.rev++; await st.put("shotmeta", meta); if (t) await arm(st, (Number(t.ts) || now) + KEEP_MS + 1000); } }
    return J({ ...head(), was, n: size(d), holes: d.holes, ...(over.length ? { over } : {}) });
  }
  if (request.method === "DELETE") {
    if (b.all === true) {
      // `ago`: how long since the golfer said so (a phone without signal sends it later, or again when the answer was lost). What was stored by then goes, whatever its
      // own clock said; what was marked after it stays. The same request twice (`op`) does nothing more.
      const op = idOk(b.op) ? String(b.op) : undefined; if (op && meta.op === op) return J({ ...head(), repeat: true });
      const cut = now - Math.min(366 * 86400000, Math.max(0, Number(b.ago) || 0));
      for (const [k, d] of await st.list<Doc>({ prefix: "shots:" })) {
        const holes: HoleShots = {}, gone: Record<string, number> = {}; for (const [id, at] of Object.entries(d.gone || {})) if (at > cut) gone[id] = at;
        for (const [h, l] of Object.entries(d.holes || {})) for (const s of l || []) { if (s.recordedAt > cut && d.at > cut) (holes[Number(h)] ||= []).push(s); else if (s.recordedAt > cut) gone[String(s.id)] = s.recordedAt; }
        const { closed: _c, ...rest } = d; await save(k, { ...rest, holes, gone });
      }
      meta.rev++; meta.wiped = Math.max(meta.wiped || 0, cut); if (op) meta.op = op; await st.put("shotmeta", meta); return J(head());
    }
    if (!shotKeyOk(b.round) || !Array.isArray(b.ids)) return J({ ok: false, error: "bad-request" }, 400);
    const c = codeOf(b.round); if (c && expired(await st.get("tomb:" + c), now)) return J({ ...head(), expired: true, holes: {} });
    const prev = (await st.get<Doc>("shots:" + b.round)) || null, { over: _o, ...d } = mergeShots(prev, {}, b.ids, meta, now); await save("shots:" + b.round, d); meta.rev++; await st.put("shotmeta", meta); return J({ ...head(), was: size(prev), n: size(d), holes: d.holes });
  }
  return J({ ok: false }, 405);
}
/** A round of this account was deleted or restored: phones ask again, so its shots stop (or start) counting there too. */
export async function shotsMoved(st: DurableObjectStorage, code: string): Promise<void> {
  if (!(await st.get("shots:r:" + code))) return; const m = (await st.get<Meta>("shotmeta")) || { rev: 0 }; m.rev++; await st.put("shotmeta", m);
  const t = await st.get<any>("tomb:" + code); if (t) await arm(st, (Number(t.ts) || Date.now()) + KEEP_MS + 1000);
}
