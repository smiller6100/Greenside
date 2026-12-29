// P16-B1 — whose shots are whose, on this phone. Every shot is kept under the golfer who was signed in when it was marked
// (gs:shots:<round>:<golfer>, gs:cupshots:<match>:<golfer>) and follows that golfer's ACCOUNT to their other phones
// (worker/shots.ts). Marking never waits for the network: the phone's copy is written first and sent when it can be.
//
// The rule that keeps golfers apart: a distance is worked out from the signed-in golfer's own shots, and nothing else on the
// phone. Shots marked while signed out belong to nobody's account. They are offered to an account only when a round that
// account has saved was played from this very seat, and moved only when the golfer says so. Anything whose owner is not
// known counts for no one, is never sent anywhere, and can be deleted.
import { clubDistances, rowsOf, shotId, type ClubDist, type HoleShots, type ShotRow } from "./shotRules";

type Ctx = { id: string; secret: string; gen: number };
type Auth = { ctx: () => Ctx | null; headers: (c: Ctx) => Record<string, string>; valid: (c: Ctx | null) => boolean };
type Sync = { seeded?: 1; dirty: Record<string, 1>; gone: Record<string, string[]>; rev?: number; wiped?: number; total?: number; rows?: ShotRow[]; no?: string[]; /** sent, and not in `rows` yet */ fresh?: Record<string, 1> };
let auth: Auth | null = null; export function setShotAuth(a: Auth) { auth = a; } // injected by account.ts (no import cycle; as bag.ts)

const get = (k: string): any => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const set = (k: string, v: any): boolean => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const del = (k: string) => { try { localStorage.removeItem(k); } catch { /* storage unavailable */ } };
const acctId = (): string | null => get("gs:account")?.id || null;
export const signedIn = () => !!acctId();
const syncKey = (id: string) => "gs:shotsync:" + id, readSync = (id: string): Sync => { const s = get(syncKey(id)); return { ...(s || {}), dirty: s?.dirty || {}, gone: s?.gone || {} }; };
const isAccount = (who: string) => who.startsWith("a_"); // account ids; a seat in a round never looks like this
export type ShotDoc = { key: string; round: string; code: string; who: string | null };
export function parseShotKey(key: string): ShotDoc | null { const m = /^gs:(cup)?shots:([^:]+)(?::(.+))?$/.exec(key); return m ? { key, round: (m[1] ? "c:" : "r:") + m[2], code: m[2], who: m[3] || null } : null; }
const keyOf = (round: string, who: string) => `gs:${round.startsWith("c:") ? "cup" : ""}shots:${round.slice(2)}:${who}`;
function docs(): ShotDoc[] { const out: ShotDoc[] = []; try { for (let i = 0; i < localStorage.length; i++) { const d = parseShotKey(localStorage.key(i) || ""); if (d) out.push(d); } } catch { /* storage unavailable */ } return out; }
export function readShots(key: string): HoleShots { const v = get(key); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
const count = (h: HoleShots) => Object.values(h).reduce((s, l) => s + (Array.isArray(l) ? l.length : 0), 0);

// ---- who is told
const subs = new Set<() => void>(); let version = 0;
export function subscribeShots(fn: () => void): () => void { subs.add(fn); return () => { subs.delete(fn); }; }
export const shotsVersion = () => version;
export function shotsChanged() { version++; for (const f of [...subs]) { try { f(); } catch { /* a subscriber's own fault */ } } }

// ---- the golfer's own shots
/** The signed-in golfer's shots that count, or, signed out, the ones marked signed out from this phone's own seats. */
export function myRows(now = Date.now()): ShotRow[] {
  const id = acctId();
  if (!id) return docs().filter((d) => d.who === "guest" || (d.who && !isAccount(d.who) && d.round.startsWith("r:") && seat(d.code) === d.who)).flatMap((d) => rowsOf(d.round, readShots(d.key), now));
  const s = readSync(id), gone = new Set(Object.entries(s.gone).flatMap(([r, l]) => l.map((x) => r + "|" + x)));
  const mine = docs().filter((d) => d.who === id && (!s.seeded || s.dirty[d.round] || s.fresh?.[d.round])).flatMap((d) => rowsOf(d.round, readShots(d.key), now));
  return [...(s.rows || []), ...mine].filter((x) => !gone.has(x.r + "|" + x.id));
}
const seat = (code: string): string | null => { try { return localStorage.getItem("gs:me:" + code); } catch { return null; } };
let memo: { v: number; id: string | null; day: number; m: Map<string, ClubDist> } | null = null;
/** THE club distances: My Bag, the caddie and Stats all read this. */
export function myClubs(): Map<string, ClubDist> {
  const id = acctId(), day = Math.floor(Date.now() / 86400000); if (memo && memo.v === version && memo.id === id && memo.day === day) return memo.m;
  memo = { v: version, id, day, m: clubDistances(myRows()) }; return memo.m;
}
export function shotTotal(): number { const id = acctId(); if (!id) return docs().filter((d) => d.who === "guest" || (d.who && !isAccount(d.who))).reduce((n, d) => n + count(readShots(d.key)), 0); const s = readSync(id); return Math.max(Number(s.total) || 0, docs().filter((d) => d.who === id).reduce((n, d) => n + count(readShots(d.key)), 0)); }

// ---- writing
/** A shot was marked or undone under `key`. */
export function shotTouched(key: string, removed: string[] = []) {
  const d = parseShotKey(key), id = acctId();
  if (d && id && d.who === id) { const s = readSync(id); s.dirty[d.round] = 1; if (removed.length) s.gone[d.round] = [...(s.gone[d.round] || []), ...removed].slice(-200); set(syncKey(id), s); schedule(); }
  shotsChanged();
}
let timer: ReturnType<typeof setTimeout> | null = null;
function schedule(ms = 6000) { if (timer) clearTimeout(timer); timer = setTimeout(() => { timer = null; void syncShots(); }, ms); }
let running: Promise<void> | null = null, again = false;
/** Send what is waiting, then ask for anything newer. Safe to call at any time; only one runs, and a change made meanwhile
 *  is sent by one more pass. */
export function syncShots(): Promise<void> { if (running) { again = true; return running; } return (running = pass().finally(() => { running = null; if (again) { again = false; schedule(300); } })); }
async function pass(): Promise<void> {
  const c = auth?.ctx(); if (!auth || !c) return; const A = auth, api = async (method: string, q: string, body?: any): Promise<any> => {
    try { const r = await fetch("/api/account/shots" + q, { method, keepalive: !!body && JSON.stringify(body).length < 60000, headers: { ...A.headers(c), ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); if (!r.ok) return r.status === 400 || r.status === 413 ? { refused: true } : null; const j = await r.json(); return A.valid(c) ? j : null; } catch { return null; } };
  // What this phone already holds under THIS account's own id was marked while it was signed in here: it is theirs, and is sent once.
  { const s = readSync(c.id); if (!s.seeded) { for (const d of docs()) if (d.who === c.id) s.dirty[d.round] = 1; s.seeded = 1; if (!set(syncKey(c.id), s)) return; } }
  for (const round of Object.keys(readSync(c.id).dirty)) {
    const key = keyOf(round, c.id), sent = JSON.stringify(readShots(key)), gone = readSync(c.id).gone[round] || [], r = await api("PUT", "", { round, holes: JSON.parse(sent), gone }); if (!r) return;
    const s = readSync(c.id), now = readShots(key);
    if (r.refused) { delete s.dirty[round]; set(syncKey(c.id), s); continue; } // never sent for ever; the phone's copy stays
    s.gone[round] = (s.gone[round] || []).filter((x) => !gone.includes(x)); if (!s.gone[round].length) delete s.gone[round];
    if (JSON.stringify(now) === sent && !s.gone[round]) { delete s.dirty[round]; s.fresh = { ...(s.fresh || {}), [round]: 1 }; if (count(r.holes || {})) set(key, r.holes); else if (count(now)) del(key); } // (marked or undone while it was sent: it goes again)
    wipe(c.id, s, r.wiped); set(syncKey(c.id), s); shotsChanged();
  }
  const s0 = readSync(c.id), r = await api("GET", s0.rev ? "?rev=" + s0.rev : ""); if (!r || r.refused || r.same || !Array.isArray(r.rows)) return;
  const s = readSync(c.id); s.rev = r.rev; s.rows = r.rows; s.total = r.total; delete s.fresh; wipe(c.id, s, r.wiped); set(syncKey(c.id), s); shotsChanged();
}
/** Everything was deleted on another phone: this one drops what it still had from before then. */
function wipe(id: string, s: Sync, at: unknown) {
  const w = Number(at) || 0; if (w <= (s.wiped || 0)) return; s.wiped = w;
  for (const d of docs()) if (d.who === id) { const h = readShots(d.key), k: HoleShots = {}; for (const [n, l] of Object.entries(h)) { const x = (l || []).filter((y) => Number(y.recordedAt) > w); if (x.length) k[Number(n)] = x; } if (count(k)) set(d.key, k); else del(d.key); }
}
/** The round as the account has it (a second phone, or this one after signing in again). */
export async function loadRoundShots(key: string): Promise<void> {
  const d = parseShotKey(key), c = auth?.ctx(); if (!auth || !d || !c || d.who !== c.id) return; const s = readSync(c.id); if (s.dirty[d.round] || !s.seeded) return void syncShots();
  const before = JSON.stringify(readShots(key));
  try { const r = await fetch("/api/account/shots?round=" + encodeURIComponent(d.round), { headers: auth.headers(c) }); if (!r.ok) return; const j: any = await r.json(); if (!auth.valid(c) || !j?.ok || JSON.stringify(readShots(key)) !== before || readSync(c.id).dirty[d.round] || JSON.stringify(j.holes || {}) === before) return; if (count(j.holes || {})) set(key, j.holes); else del(key); shotsChanged(); } catch { /* offline: this phone's copy stands */ }
}
/** Signing out: what the account has is taken off this phone; what was not sent yet waits under its owner, seen by no one. */
export function forgetShots(id: string) {
  const s = readSync(id); if (s.seeded) for (const d of docs()) if (d.who === id && !s.dirty[d.round]) del(d.key);
  if (s.seeded) set(syncKey(id), { seeded: 1, dirty: s.dirty, gone: s.gone, wiped: s.wiped, no: s.no }); if (timer) { clearTimeout(timer); timer = null; } shotsChanged();
}

// ---- deleting
export function deleteShot(row: Pick<ShotRow, "r" | "id" | "h">) {
  const id = acctId(), all = docs().filter((d) => d.round === row.r && (id ? d.who === id : d.who && !isAccount(d.who)));
  for (const d of all) { const h = readShots(d.key), l = (h[row.h] || []).filter((s) => shotId(s, row.h) !== row.id); if (l.length !== (h[row.h] || []).length) { const n = { ...h, [row.h]: l }; if (!l.length) delete n[row.h]; if (count(n)) set(d.key, n); else del(d.key); } }
  if (id) shotTouched(keyOf(row.r, id), [row.id]); else shotsChanged();
}
/** Every shot of the golfer's. Signed in it needs the account to answer: "deleted" is only ever said when it is. */
export async function deleteAllShots(): Promise<boolean> {
  const c = auth?.ctx(), id = acctId();
  if (!id) { for (const d of docs()) if (d.who && !isAccount(d.who)) del(d.key); shotsChanged(); return true; } if (!auth || !c) return false;
  try { const r = await fetch("/api/account/shots", { method: "DELETE", headers: { ...auth.headers(c), "content-type": "application/json" }, body: JSON.stringify({ all: true }) }), j: any = r.ok ? await r.json() : null; if (!j?.ok) return false;
    for (const d of docs()) if (d.who === c.id) del(d.key); const s = readSync(c.id); set(syncKey(c.id), { seeded: 1, dirty: {}, gone: {}, rev: j.rev, wiped: j.wiped, rows: [], total: 0, no: s.no }); shotsChanged(); return true; } catch { return false; }
}

// ---- shots with no account
/** What was marked after the golfer last deleted everything: "all" meant these too, so older ones are never offered back. */
const since = (h: HoleShots, wiped: number): HoleShots => Object.fromEntries(Object.entries(h).map(([k, l]) => [k, (Array.isArray(l) ? l : []).filter((s) => Number(s.recordedAt) > wiped)]).filter(([, l]) => (l as any[]).length));
/** Shots marked signed out in a round this account has saved, from the same seat: the only ones that can be shown to be theirs. */
export function claimable(): { keys: string[]; shots: number; rounds: number } {
  const id = acctId(), out = { keys: [] as string[], shots: 0, rounds: 0 }; if (!id) return out; const s = readSync(id), wiped = s.wiped || 0, no = new Set(s.no || []), l = get("gs:rounds"), own = new Map<string, string>(); for (const r of Array.isArray(l) ? l : []) if (r && r.acct === id && r.code && r.me) own.set(String(r.code), String(r.me));
  for (const d of docs()) { if (!d.who || d.who === "guest" || isAccount(d.who) || !d.round.startsWith("r:") || own.get(d.code) !== d.who || no.has(d.key)) continue; const n = count(since(readShots(d.key), wiped)); if (n) { out.keys.push(d.key); out.shots += n; out.rounds++; } }
  return out;
}
export function claimShots(): number {
  const id = acctId(); if (!id) return 0; let n = 0;
  for (const key of claimable().keys) { const d = parseShotKey(key)!, to = keyOf(d.round, id), a = readShots(to), b = since(readShots(key), readSync(id).wiped || 0), m: HoleShots = { ...a };
    for (const [h, l] of Object.entries(b)) { const have = new Set((a[Number(h)] || []).map((s) => shotId(s, Number(h)))); m[Number(h)] = [...(a[Number(h)] || []), ...l.map((s, i) => ({ ...s, id: shotId(s, Number(h)), ...(s.from ? {} : { from: i ? "shot" as const : "map" as const, ...(i && l[i - 1].acc != null ? { acc0: l[i - 1].acc } : {}) }) })).filter((s) => !have.has(s.id!))].sort((x, y) => x.recordedAt - y.recordedAt); }
    if (!set(to, m)) break; n += count(b); del(key); shotTouched(to); }
  return n;
}
export function refuseClaim() { const id = acctId(); if (!id) return; const s = readSync(id); s.no = [...(s.no || []), ...claimable().keys].slice(-200); set(syncKey(id), s); shotsChanged(); }
/** Shots here that belong to no account anyone can name. They count for no one. */
function strayKeys(): string[] { const id = acctId(), c = new Set(claimable().keys); return docs().filter((d) => !c.has(d.key) && (id ? !d.who || !isAccount(d.who) : !d.who)).map((d) => d.key); }
export const strays = (): number => strayKeys().reduce((n, k) => n + count(readShots(k)), 0);
export function deleteStrays() { for (const k of strayKeys()) del(k); shotsChanged(); }

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("online", () => { if (acctId()) schedule(500); });
  // The phone goes back in the pocket: send what is waiting now, not when the timer would have.
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && timer) { clearTimeout(timer); timer = null; void syncShots(); } });
}
