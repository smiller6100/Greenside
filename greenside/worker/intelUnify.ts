// [INTEL-NAV] Unified course intelligence — Worker-side helpers (no Durable Object, no storage of their own).
//
// 1. Separation of competition administration from intelligence participation. A round's or Cup's code is its
//    access credential (anyone holding it can open the roster, the scorecards and the live board). A projection
//    that a host / organizer / commissioner SHARES with a club therefore reaches staff under an opaque alias, never
//    its code: staff get pace, position and timing for the authorized purpose and nothing that opens the event.
//    The alias is deterministic per club (`S` + 10 hex of SHA-256("pace-alias:<org>:<code>")), so tracking numbers,
//    ranger contacts and sightings keep working; the Org DO keeps its internal code keys unchanged (withdrawal
//    purges, tombstones and the TV registry are untouched) and inbound staff actions are translated back here.
// 2. Identity tokens for de-duplication (`_ids`): opaque `a:<accountId>` per scoring pid, built from what the
//    scoring object can prove (Cup account seats, claimed outing / tournament slots, the verified sharer of an
//    everyday round). They are used only inside the Worker and stripped with every other `_` field.
// 3. Shared projections carry score-submission stamps only: GPS arrival stamps recorded for an organizer (private
//    outing) are removed, and nothing recorded before the share is passed on (consent is not retroactive).
import { sha256Hex } from "./registration.ts";

export async function paceAlias(orgId: string, code: string): Promise<string> {
  return "S" + (await sha256Hex(`pace-alias:${orgId}:${String(code || "").toUpperCase()}`)).slice(0, 10).toUpperCase();
}
/** code -> alias for every shared link of the club. */
export async function aliasMap(orgId: string, links: { code?: string }[] | null | undefined, ownEvents?: { code?: string }[] | null): Promise<Map<string, string>> {
  // [x COURSE-COMP] a code in the club's OWN event index (club outing / tournament / league / Ryder Cup) is the club's
  // to hold (its console needs it), so it is never aliased, even if a commissioner also shared it.
  const own = new Set((ownEvents || []).map((e) => String(e?.code || "").toUpperCase()).filter(Boolean));
  const m = new Map<string, string>();
  for (const l of links || []) { const c = String(l?.code || "").toUpperCase(); if (c && !own.has(c) && !m.has(c)) m.set(c, await paceAlias(orgId, c)); }
  return m;
}
/** Inbound: an alias (or, for callers that already hold it, the real code) -> the real shared code. */
export async function unalias(orgId: string, links: { code?: string }[] | null | undefined, x: string): Promise<string> {
  const v = String(x || "").toUpperCase();
  if (!/^S[0-9A-F]{10}$/.test(v)) return v;
  for (const [c, a] of await aliasMap(orgId, links)) if (a === v) return c;
  return v;
}
/** Inbound key "<alias>:<group>" -> "<code>:<group>". */
export async function unaliasKey(orgId: string, links: { code?: string }[] | null | undefined, key: string): Promise<string> {
  const s = String(key || ""); const i = s.indexOf(":");
  return i < 0 ? unalias(orgId, links, s) : (await unalias(orgId, links, s.slice(0, i))) + s.slice(i);
}

/**
 * Outbound: replace every shared code in a response — string values equal to a code or starting "<code>:" and
 * object keys of either form — with its alias. Owned (organizer) codes are not in the map and stay as they are.
 */
export function scrubCodes<T>(obj: T, map: Map<string, string>): T {
  if (!map.size) return obj;
  const sub = (s: string): string => {
    const u = s.toUpperCase();
    if (map.has(u)) return map.get(u)!;
    const i = s.indexOf(":");
    if (i > 0) { const head = s.slice(0, i).toUpperCase(); if (map.has(head)) return map.get(head)! + s.slice(i); }
    return s;
  };
  const walk = (v: any): any => {
    if (typeof v === "string") return sub(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") { const o: any = {}; for (const [k, x] of Object.entries(v)) o[sub(k)] = walk(x); return o; }
    return v;
  };
  return walk(obj);
}

/** Strip every server-only (`_`-prefixed) field from one board round. */
export function stripPrivate(r: any): any {
  if (!r || typeof r !== "object") return r;
  const o: any = {}; for (const [k, v] of Object.entries(r)) if (!k.startsWith("_")) o[k] = v;
  return o;
}

/** Score-submission stamps only, and none from before the share (`since`, ms). */
export function sharedProgress(groups: Record<string, any> | null | undefined, since: number): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [g, rec] of Object.entries<any>(groups || {})) {
    const h: Record<string, any> = {};
    for (const [n, v] of Object.entries<any>(rec?.h || {})) {
      const x: any = {};
      if (Number(v?.s) >= since) x.s = v.s;
      if (Number(v?.c) >= since) x.c = v.c;
      if (Object.keys(x).length) h[n] = x;
    }
    const first = Number(rec?.first) >= since ? rec.first : undefined;
    out[g] = { h, ...(first ? { first } : {}), ...(rec?.upd ? { upd: rec.upd } : {}) };
  }
  return out;
}

/** pid -> `a:<accountId>` from a /progress `idents` answer (already pid-keyed by the round object). */
export function identTokens(idents: Record<string, string> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [pid, a] of Object.entries(idents || {})) if (a) out[pid] = "a:" + String(a);
  return out;
}
/** Cup match slots: `<match>.<acct_ID>` -> `a:<ID>` (guest seats carry no proven identity). */
export function cupIdentTokens(rounds: { state?: any }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rounds) for (const p of r.state?.players || []) {
    const id = String(p?.id || ""); const slot = id.slice(id.indexOf(".") + 1);
    if (slot.startsWith("acct_")) out[id] = "a:" + slot.slice(5);
  }
  return out;
}
