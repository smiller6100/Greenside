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
//
// [INTEL8] Protected aliases. The INTEL-NAV alias was SHA-256 of public inputs (club id + code): anyone holding a code
// and the club id could compute it, so it was not a privacy boundary. The alias is now
//   "S" + 10 upper-case hex of HMAC-SHA-256(clubSecret, "pace-alias:<CODE>")
// where clubSecret is 32 random bytes kept in THAT club's Organization DO storage (plain key "aliasKey", created
// lazily on first use; no new DO class, no migration). Stable for the club (the key never rotates and survives a club
// reset, which deletes named keys only), unlinkable across clubs (independent keys), not derivable from public codes.
// The visible format is unchanged; the alias STRINGS change once when this ships (documented in docs/review/intel8).
// Inbound, the legacy hash alias is still accepted for a staff action already authorized by the route (it only maps
// back to a code the club holds); it is never emitted again. If the club key cannot be read the aliases are random for
// that request (fail closed: never a code, never a derivable alias; inbound actions on them simply do not resolve).
import { sha256Hex } from "./registration.ts";

let ORG_NS: any = null;
const KEY_CACHE = new Map<string, string>();
/** Bind the Organization namespace once per request (index.ts). */
export function bindAliasStore(ns: any) { if (ns) ORG_NS = ns; }
/** Test seam: forget cached club keys. */
export function _resetAliasCache() { KEY_CACHE.clear(); }
async function clubKey(orgId: string): Promise<string | null> {
  const id = String(orgId || "");
  if (!id) return null;
  const hit = KEY_CACHE.get(id);
  if (hit) return hit;
  try {
    if (!ORG_NS) return null;
    const d: any = await (await ORG_NS.get(ORG_NS.idFromName(id)).fetch("https://do/alias-key", { method: "POST" })).json();
    const k = d && d.ok && typeof d.key === "string" && /^[0-9a-f]{64}$/.test(d.key) ? d.key : null;
    if (k) { if (KEY_CACHE.size > 500) KEY_CACHE.clear(); KEY_CACHE.set(id, k); }
    return k;
  } catch { return null; }
}
const hexBytes = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));
export async function hmacAlias(keyHex: string, code: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", hexBytes(keyHex), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`pace-alias:${String(code || "").toUpperCase()}`)));
  return "S" + [...sig.slice(0, 5)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}
/** INTEL-NAV alias (public-input hash). Inbound compatibility only; never emitted. */
export async function legacyPaceAlias(orgId: string, code: string): Promise<string> {
  return "S" + (await sha256Hex(`pace-alias:${orgId}:${String(code || "").toUpperCase()}`)).slice(0, 10).toUpperCase();
}
const randomKey = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
export async function paceAlias(orgId: string, code: string): Promise<string> {
  return hmacAlias((await clubKey(orgId)) || randomKey(), code);
}
/** code -> alias for every shared link of the club. */
export async function aliasMap(orgId: string, links: { code?: string }[] | null | undefined, ownEvents?: { code?: string }[] | null): Promise<Map<string, string>> {
  // [x COURSE-COMP] a code in the club's OWN event index (club outing / tournament / league / Ryder Cup) is the club's
  // to hold (its console needs it), so it is never aliased, even if a commissioner also shared it.
  const own = new Set((ownEvents || []).map((e) => String(e?.code || "").toUpperCase()).filter(Boolean));
  const m = new Map<string, string>();
  const codes = (links || []).map((l) => String(l?.code || "").toUpperCase()).filter((c) => c && !own.has(c));
  if (!codes.length) return m;
  const key = (await clubKey(orgId)) || randomKey(); // [INTEL8] one key for the whole response
  for (const c of codes) if (!m.has(c)) m.set(c, await hmacAlias(key, c));
  return m;
}
/** Inbound: an alias (or, for callers that already hold it, the real code) -> the real shared code. */
export async function unalias(orgId: string, links: { code?: string }[] | null | undefined, x: string): Promise<string> {
  const v = String(x || "").toUpperCase();
  const ch = /^(S[0-9A-F]{10})(R\d{1,2})$/.exec(v); // CUP9 — `<alias>R<n>`: a shared private tournament's child round
  if (ch) { const p = await unalias(orgId, links, ch[1]); return p === ch[1] ? v : p + ch[2]; }
  if (!/^S[0-9A-F]{10}$/.test(v)) return v;
  for (const [c, a] of await aliasMap(orgId, links)) if (a === v) return c;
  for (const l of links || []) { const c = String(l?.code || "").toUpperCase(); if (c && (await legacyPaceAlias(orgId, c)) === v) return c; } // [INTEL8] transition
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
  // CUP9 — a shared private tournament's child round (`<code>R<n>`) leaves as `<alias>R<n>`.
  const one = (u: string): string | null => { if (map.has(u)) return map.get(u)!; const ch = /^(.+)(R\d{1,2})$/.exec(u); return ch && map.has(ch[1]) ? map.get(ch[1])! + ch[2] : null; };
  const sub = (s: string): string => {
    const u = s.toUpperCase();
    const w = one(u); if (w) return w;
    const i = s.indexOf(":");
    if (i > 0) { const head = one(s.slice(0, i).toUpperCase()); if (head) return head + s.slice(i); }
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
