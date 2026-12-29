// P16-B1 — a golfer's tracked shots, kept in their OWN account object (UserProfile), one record a round. Only the golfer's
// signed-in account reads or writes them: no friend, club, group or administrator route reads these records, and the
// account's ordinary read (/me) does not carry them.
//   shots:<r|c>:<code>  one round (r) or Ryder Cup match (c): { holes, gone, at }. `gone` keeps the ids of deleted shots, so a
//                       second phone that still has one cannot bring it back.
//   shotmeta            { rev, wiped }: rev moves with every change (a phone asks "anything newer than rev?"); wiped = when
//                       everything was deleted: a shot recorded before that is never taken again.
// A deleted round's shots stop counting with the round, come back if it is restored, and go with it after 30 days.
import { newestRows, rowsOf, shotId, type HoleShots, type Shot, type ShotRow } from "../src/lib/shotRules";

type Doc = { holes: HoleShots; gone?: Record<string, number>; at: number };
type Meta = { rev: number; wiped?: number };
export const SHOT_LIMIT = { total: 10000, round: 400, hole: 40, body: 200_000 };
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
/** What the account has and what a phone sent, together: every shot either of them has, less every one that was deleted. */
export function mergeShots(doc: Doc | null, holes: any, gone: any, meta: Meta, now: number): Doc {
  const g: Record<string, number> = { ...(doc?.gone || {}) }; for (const id of Array.isArray(gone) ? gone.slice(0, SHOT_LIMIT.round) : []) if (/^[A-Za-z0-9_-]{4,40}$/.test(String(id))) g[String(id)] = now;
  const out: HoleShots = {}; let n = 0;
  for (const h of new Set([...Object.keys(doc?.holes || {}), ...Object.keys(holes && typeof holes === "object" ? holes : {})])) {
    const hole = Number(h); if (!(Number.isInteger(hole) && hole >= 1 && hole <= 54)) continue; const by = new Map<string, Shot>();
    for (const s of doc?.holes?.[hole] || []) by.set(String(s.id), s);
    const sent = holes?.[h]; for (const raw of Array.isArray(sent) ? sent.slice(0, SHOT_LIMIT.hole) : []) { const s = cleanShot(raw, hole, now); if (s && !by.has(s.id!) && s.recordedAt > (meta.wiped || 0)) by.set(s.id!, s); }
    const l = [...by.values()].filter((s) => !g[String(s.id)]).sort((a, b) => a.recordedAt - b.recordedAt).slice(0, SHOT_LIMIT.hole); if (!l.length || n >= SHOT_LIMIT.round) continue;
    out[hole] = l; n += l.length;
  }
  return { holes: out, gone: g, at: now };
}
const countOf = (d: Doc) => Object.values(d.holes || {}).reduce((s, l) => s + (l?.length || 0), 0);
const newest = (d: Doc) => Math.max(0, ...Object.values(d.holes || {}).flatMap((l) => (l || []).map((s) => Number(s.recordedAt) || 0)));

/** The account object's side. The caller has already checked the account's secret. */
export async function shotsDO(st: DurableObjectStorage, request: Request, url: URL): Promise<Response> {
  const now = Date.now(), J = (x: any, status = 200) => Response.json(x, { status }), meta: Meta = (await st.get<Meta>("shotmeta")) || { rev: 0 };
  if (request.method === "GET") {
    const one = url.searchParams.get("round"); if (one != null) { if (!shotKeyOk(one)) return J({ ok: false, error: "bad-round" }, 400); const d = await st.get<Doc>("shots:" + one); return J({ ok: true, rev: meta.rev, wiped: meta.wiped || 0, holes: d?.holes || {} }); }
    const all = url.searchParams.get("all") === "1"; if (!all && url.searchParams.get("rev") === String(meta.rev) && meta.rev) return J({ ok: true, same: true, rev: meta.rev });
    const docs = await st.list<Doc>({ prefix: "shots:" }), rows: ShotRow[] = [], out: Record<string, HoleShots> = {}; let total = 0;
    for (const [k, d] of docs) {
      const key = k.slice(6), n = countOf(d); if (!n) continue;
      if (key.startsWith("r:")) { const code = key.slice(2), t = await st.get<any>("tomb:" + code); if (t) { if (now - (Number(t.ts) || 0) > 30 * 86400000) await st.delete(k); continue; } if (await st.get("troom:" + code)) continue; }
      total += n; if (all) out[key] = d.holes; else rows.push(...rowsOf(key, d.holes, now));
    }
    return J(all ? { ok: true, rounds: out } : { ok: true, rev: meta.rev, wiped: meta.wiped || 0, total, rows: newestRows(rows) });
  }
  const b = await request.json<any>().catch(() => null); if (!b || typeof b !== "object") return J({ ok: false, error: "bad-request" }, 400);
  if (request.method === "PUT") {
    if (!shotKeyOk(b.round)) return J({ ok: false, error: "bad-round" }, 400); const k = "shots:" + b.round, prev = (await st.get<Doc>(k)) || null, d = mergeShots(prev, b.holes, b.gone, meta, now);
    const same = !!prev && JSON.stringify([prev.holes, Object.keys(prev.gone || {}).sort()]) === JSON.stringify([d.holes, Object.keys(d.gone || {}).sort()]);
    if (!same && (countOf(d) || Object.keys(d.gone || {}).length)) {
      await st.put(k, d); meta.rev++; await st.put("shotmeta", meta);
      if (countOf(d) > (prev ? countOf(prev) : 0)) { // over the limit the oldest rounds' shots go; that is years of golf
        const docs = [...(await st.list<Doc>({ prefix: "shots:" }))].map(([key, x]) => ({ key, n: countOf(x), t: newest(x) })); let total = docs.reduce((s, x) => s + x.n, 0);
        for (const x of docs.sort((p, q) => p.t - q.t)) { if (total <= SHOT_LIMIT.total) break; if (x.key === k) continue; await st.delete(x.key); total -= x.n; }
      }
    }
    return J({ ok: true, rev: meta.rev, wiped: meta.wiped || 0, holes: d.holes });
  }
  if (request.method === "DELETE") {
    if (b.all === true) { const docs = await st.list({ prefix: "shots:" }); for (const k of docs.keys()) await st.delete(k); const next = { rev: meta.rev + 1, wiped: now }; await st.put("shotmeta", next); return J({ ok: true, ...next }); }
    if (!shotKeyOk(b.round) || !Array.isArray(b.ids)) return J({ ok: false, error: "bad-request" }, 400);
    const prev = (await st.get<Doc>("shots:" + b.round)) || null, d = mergeShots(prev, {}, b.ids, meta, now); await st.put("shots:" + b.round, d); meta.rev++; await st.put("shotmeta", meta); return J({ ok: true, rev: meta.rev, holes: d.holes });
  }
  return J({ ok: false }, 405);
}
/** A round of this account was deleted or restored: phones ask again, so its shots stop (or start) counting there too. */
export async function shotsMoved(st: DurableObjectStorage, code: string): Promise<void> { if (!(await st.get("shots:r:" + code))) return; const m = (await st.get<Meta>("shotmeta")) || { rev: 0 }; m.rev++; await st.put("shotmeta", m); }
