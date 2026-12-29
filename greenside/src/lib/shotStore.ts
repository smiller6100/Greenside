// P16-B1 — whose shots are whose, on this phone. Every shot is kept under the golfer who was signed in when it was marked
// (gs:shots:<round>:<golfer>, gs:cupshots:<match>:<golfer>) and follows that golfer's ACCOUNT to their other phones
// (worker/shots.ts). Marking never waits for the network: the phone's copy is written first and sent when it can be.
//
// The rule that keeps golfers apart: a distance is worked out from the signed-in golfer's own shots, and nothing else on the
// phone. Shots marked while signed out belong to nobody's account. They are offered to an account only when a round that
// account has saved was played from this very seat, and moved only when the golfer says so. Anything whose owner is not
// known counts for no one, is never sent anywhere, and can be deleted.
//
// Four more rules keep it true whatever the network does:
//   - Deleting is written down BEFORE anything is removed or sent (`gone`, `wipe`), and stays written until the account
//     confirms it. What is written down as deleted is shown nowhere.
//   - Every answer carries the account's revision. One older than an answer already seen is ignored, however late it comes.
//   - "Delete all" has a number (`gen`), given by the account. Everything this phone sends says which one it knew when the shots
//     were marked. When it hears of a newer one, what the account had confirmed goes; what it had not sent yet may be older or
//     newer, no clock can say which, so it stays on the phone, counts for nothing, and the golfer can count or delete it (`early`).
//   - Only a REAL round's shots count. The account says which rounds are real (the round itself is asked); until then only a
//     round this phone was told is real counts. A test-course round's shots are moved out of the way (gs:tshots:).
import { clubDistances, rowsOf, shotId, withStarts, type ClubDist, type HoleShots, type ShotRow } from "./shotRules";

type Ctx = { id: string; secret: string; gen: number };
type Auth = { ctx: () => Ctx | null; headers: (c: Ctx) => Record<string, string>; valid: (c: Ctx | null) => boolean };
type Sync = {
  seeded?: 1; /** rounds with something to send */ dirty: Record<string, 1>; /** deleted, and not confirmed by the account yet */ gone: Record<string, string[]>;
  /** the list in `rows` is the account's at `rev`; `seen` is the newest revision any answer carried */ rev?: number; seen?: number; wipedHere?: number; total?: number; rows?: ShotRow[]; no?: string[];
  /** the "Delete all" this phone knows of, and this phone's own name at the account */ gen?: number; tag?: string; /** marked before this phone knew of it, and never confirmed: kept, not counted, not sent */ early?: Record<string, string[]>;
  /** the shots of each round here that the account has confirmed: a round with others was marked by an earlier version of the app, and is sent */ ok?: Record<string, string[]>;
  /** "Delete all" was said at `at`, knowing the account up to `base`, and is not confirmed yet; `clear`: the phone's own copies are still being removed */ wipe?: { op: string; at: number; base: number; clear?: 1 };
  /** rounds the account could not confirm as real ones (when it was asked), and shots it had no room for: kept here, not counted */ held?: Record<string, number>; over?: Record<string, string[]>;
};
let auth: Auth | null = null; export function setShotAuth(a: Auth) { auth = a; } // injected by account.ts (no import cycle; as bag.ts)

const get = (k: string): any => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const set = (k: string, v: any): boolean => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const del = (k: string) => { try { localStorage.removeItem(k); } catch { /* storage unavailable */ } };
const acctId = (): string | null => get("gs:account")?.id || null;
/** The club each golfer on this phone last picked in Track Shot (useHoleShots). */ export const CLUB_KEY = "gs:shotclub";
export const signedIn = () => !!acctId();
const syncKey = (id: string) => "gs:shotsync:" + id, readSync = (id: string): Sync => { const s = get(syncKey(id)); return { ...(s || {}), dirty: s?.dirty || {}, gone: s?.gone || {} }; }, writeSync = (id: string, s: Sync) => set(syncKey(id), s);
const isAccount = (who: string) => who.startsWith("a_"); // account ids; a seat in a round never looks like this
export type ShotDoc = { key: string; round: string; code: string; who: string | null };
export function parseShotKey(key: string): ShotDoc | null { const m = /^gs:(cup)?shots:([^:]+)(?::(.+))?$/.exec(key); return m ? { key, round: (m[1] ? "c:" : "r:") + m[2], code: m[2], who: m[3] || null } : null; }
const keyOf = (round: string, who: string) => `gs:${round.startsWith("c:") ? "cup" : ""}shots:${round.slice(2)}:${who}`;
// ---- is a round a real one
const SRC = "gs:shotsrc"; type Src = { e?: "prod" | "test"; k?: string };
/** What this phone knows: the round or the account said so, or the saved round does. null = not known, which is not "real". */
export function shotEnv(round: string): "prod" | "test" | null {
  const e = (get(SRC) as Record<string, Src> | null)?.[round]?.e; if (e) return e; if (!round.startsWith("r:")) return null; const code = round.slice(2), r = savedEnvs().get(code);
  if (r === "test" || (acctId() && get(`gs:sbx:${acctId()}:${code.toUpperCase()}`))) return "test"; return r || null;
}
let saved: { raw: string | null; m: Map<string, "prod" | "test"> } | null = null;
function savedEnvs() { let raw: string | null = null; try { raw = localStorage.getItem("gs:rounds"); } catch { /* storage unavailable */ } if (saved && saved.raw === raw) return saved.m; const m = new Map<string, "prod" | "test">(), l = get("gs:rounds"); for (const x of Array.isArray(l) ? l : []) if (x && (x.env === "test" || (x.env === "prod" && !m.has(String(x.code))))) m.set(String(x.code), x.env); saved = { raw, m }; return m; }
/** The screen a round is played on tells what the round said about itself, and which Cup a match belongs to. */
export function noteShotEnv(round: string, e: "prod" | "test" | null, cup?: string) {
  const all: Record<string, Src> = get(SRC) || {}, was = all[round] || {}, next: Src = { ...was, ...(e && was.e !== "test" ? { e } : {}), ...(cup ? { k: cup } : {}) };
  if (JSON.stringify(was) !== JSON.stringify(next)) { delete all[round]; all[round] = next; const ks = Object.keys(all); for (const k of ks.slice(0, Math.max(0, ks.length - 400))) delete all[k]; set(SRC, all);
    const id = acctId(), s = id ? readSync(id) : null; if (s?.held?.[round]) { delete s.held[round]; s.dirty[round] = 1; writeSync(id!, s); schedule(); } } // could not be confirmed before: now there is something to ask with
  if (next.e === "test") setAside(round);
}
/** A test-course round's shots, marked under an ordinary key by an earlier version: moved to where nothing counts them. The round itself still shows them. */
function setAside(round: string) {
  let n = 0; for (const d of docs()) if (d.round === round) { const to = d.key.replace(/^gs:/, "gs:t"), a = readShots(to), b = readShots(d.key), m: HoleShots = { ...a }; for (const [h, l] of Object.entries(b)) { const k = Number(h), have = new Set((a[k] || []).map((x) => shotId(x, k))); m[k] = [...(a[k] || []), ...(l || []).filter((x) => !have.has(shotId(x, k)))].sort((x, y) => x.recordedAt - y.recordedAt); } if (!count(b) || set(to, m)) { del(d.key); n++; } }
  if (n) shotsChanged();
}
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
  const id = acctId(), real = (d: ShotDoc) => shotEnv(d.round) === "prod";
  if (!id) return docs().filter((d) => ownSeat(d) && real(d)).flatMap((d) => rowsOf(d.round, readShots(d.key), now));
  const s = readSync(id), out = new Set([...Object.entries(s.gone), ...Object.entries(s.over || {}), ...Object.entries(s.early || {})].flatMap(([r, l]) => l.map((x) => r + "|" + x)));
  const mine = docs().filter((d) => d.who === id && (!s.seeded || s.dirty[d.round]) && real(d)).flatMap((d) => rowsOf(d.round, readShots(d.key), now));
  return [...(s.rows || []), ...mine].filter((x) => !out.has(x.r + "|" + x.id));
}
const ownSeat = (d: ShotDoc) => d.who === "guest" || (!!d.who && !isAccount(d.who) && d.round.startsWith("r:") && seat(d.code) === d.who);
const seat = (code: string): string | null => { try { return localStorage.getItem("gs:me:" + code); } catch { return null; } };
let memo: { v: number; id: string | null; day: number; m: Map<string, ClubDist> } | null = null;
/** THE club distances: My Bag, the caddie and Stats all read this. */
export function myClubs(): Map<string, ClubDist> {
  const id = acctId(), day = Math.floor(Date.now() / 86400000); if (memo && memo.v === version && memo.id === id && memo.day === day) return memo.m;
  memo = { v: version, id, day, m: clubDistances(myRows()) }; return memo.m;
}
export function shotTotal(): number { const id = acctId(); if (!id) return docs().filter((d) => ownSeat(d) && shotEnv(d.round) === "prod").reduce((n, d) => n + count(readShots(d.key)), 0); const s = readSync(id); return Math.max(Number(s.total) || 0, docs().filter((d) => d.who === id && !s.held?.[d.round]).reduce((n, d) => n + count(readShots(d.key)) - count(only(readShots(d.key), apart(s, d.round))), 0)); }

// ---- writing
/** Written down first: this round has something to send, and these shots are deleted. false = it could not be written down, so nothing may be done. */
export function shotIntent(key: string, removed: string[] = []): boolean {
  const d = parseShotKey(key), id = acctId(); if (!d || !id || d.who !== id) return true;
  const s = readSync(id); s.dirty[d.round] = 1; if (s.held) delete s.held[d.round]; if (removed.length) { s.gone[d.round] = [...new Set([...(s.gone[d.round] || []), ...removed])]; for (const m of [s.over, s.early]) if (m?.[d.round]) { m[d.round] = m[d.round].filter((x) => !removed.includes(x)); if (!m[d.round].length) delete m[d.round]; } } return writeSync(id, s);
}
/** The phone could not remove them after all: they are not deleted. */
export function shotIntentUndo(key: string, ids: string[]) { const d = parseShotKey(key), id = acctId(); if (!d || !id || d.who !== id) return; const s = readSync(id); s.gone[d.round] = (s.gone[d.round] || []).filter((x) => !ids.includes(x)); if (!s.gone[d.round].length) delete s.gone[d.round]; writeSync(id, s); }
/** Shots were marked or undone under `key` (after `shotIntent`). */
export function shotTouched(key: string, removed: string[] = []) { const d = parseShotKey(key), id = acctId(); if (d && id && d.who === id) { shotIntent(key, removed); schedule(); } shotsChanged(); }
let timer: ReturnType<typeof setTimeout> | null = null;
function schedule(ms = 6000) { if (timer) clearTimeout(timer); timer = setTimeout(() => { timer = null; void syncShots(); }, ms); }
let running: Promise<void> | null = null, again = false, old = 0;
/** An older answer was ignored: ask again soon, three times at most, then at the next ordinary chance. */
const retry = () => { if (++old <= 3) again = true; };
/** Send what is waiting, then ask for anything newer. Safe to call at any time; only one runs, and a change made meanwhile
 *  is sent by one more pass. */
export function syncShots(): Promise<void> { if (running) { again = true; return running; } return (running = pass().finally(() => { running = null; if (again) { again = false; schedule(300); } })); }
type Ans = any;
/** One question to the account. null = no answer that can be trusted (no signal, a fault, another golfer signed in meanwhile). */
async function ask(c: Ctx, method: string, q = "", body?: any): Promise<Ans | null> {
  const A = auth!; try { const t = body ? JSON.stringify(body) : undefined, r = await fetch("/api/account/shots" + q, { method, keepalive: !!t && t.length < 60000, headers: { ...A.headers(c), ...(t ? { "content-type": "application/json" } : {}) }, ...(t ? { body: t } : {}) });
    if (!r.ok) return (r.status === 400 || r.status === 413) && A.valid(c) ? { refused: true } : null; const j: any = await r.json(); return j?.ok && A.valid(c) ? j : null; } catch { return null; }
}
/** An answer from before one this phone has already seen says nothing any more: what it still lists may have been deleted since. */
const stale = (s: Sync, r: Ans) => !!s.wipe || (r.rev != null && Number(r.rev) < (s.seen || 0)) || (r.gen != null && Number(r.gen) < (s.gen || 0));
const seen = (s: Sync, r: Ans) => { if (Number(r.rev) > (s.seen || 0)) s.seen = Number(r.rev); };
const without = (h: HoleShots, ids: Iterable<string>): HoleShots => { const x = new Set(ids); return Object.fromEntries(Object.entries(h || {}).map(([k, l]) => [k, (Array.isArray(l) ? l : []).filter((s) => !x.has(shotId(s, Number(k))))]).filter(([, l]) => (l as any[]).length)); };
const only = (h: HoleShots, ids: Iterable<string>): HoleShots => { const x = new Set(ids); return Object.fromEntries(Object.entries(h || {}).map(([k, l]) => [k, (Array.isArray(l) ? l : []).filter((s) => x.has(shotId(s, Number(k))))]).filter(([, l]) => (l as any[]).length)); };
const joined = (a: HoleShots, b: HoleShots): HoleShots => { const m: HoleShots = { ...a }; for (const [h, l] of Object.entries(b)) { const k = Number(h), have = new Set((a[k] || []).map((s) => shotId(s, k))); m[k] = [...(a[k] || []), ...l.filter((s) => !have.has(shotId(s, k)))].sort((x, y) => x.recordedAt - y.recordedAt); } return m; };
const put = (key: string, h: HoleShots): boolean => { if (count(h)) return set(key, h); del(key); return true; };
const idsOf = (h: HoleShots): string[] => Object.entries(h || {}).flatMap(([k, l]) => (Array.isArray(l) ? l : []).map((x) => shotId(x, Number(k))));
/** Shots of a round that are here and count for nothing: no room for them, or marked before this phone knew everything was deleted. */
const apart = (s: Sync, round: string): string[] => [...(s.over?.[round] || []), ...(s.early?.[round] || [])];
/** This phone has shots of a round that the account has not confirmed (or lacks some it has). */
const differs = (s: Sync, round: string, key: string) => { const early = new Set(s.early?.[round] || []), l = idsOf(readShots(key)).filter((x) => !early.has(x)), ok = new Set((s.ok?.[round] || []).filter((x) => !early.has(x))); return !!l.length && (l.length !== ok.size || l.some((x) => !ok.has(x))); };
/** Shots the account turns out to have after all are not apart any more. */
const found = (s: Sync, round: string, ids: string[]) => { const l = s.early?.[round]; if (!l) return; const x = new Set(ids), rest = l.filter((i) => !x.has(i)); if (rest.length) s.early![round] = rest; else delete s.early![round]; };
/** The account's list, brought up to date for one round without waiting for the next full answer. */
const fold = (s: Sync, round: string, holes: HoleShots) => { s.rows = [...(s.rows || []).filter((x) => x.r !== round), ...rowsOf(round, holes, Date.now())]; };
/** The round was deleted for good, or is a test round: nothing of it is waiting any more. */
const forget = (s: Sync, round: string) => { delete s.dirty[round]; delete s.gone[round]; delete s.held?.[round]; delete s.over?.[round]; delete s.early?.[round]; s.rows = (s.rows || []).filter((x) => x.r !== round); };

const newTag = () => Math.random().toString(36).slice(2, 10).padEnd(8, "0");
/** Everything was deleted, and this phone did not know. What the account had confirmed goes (unless the golfer had not seen it when they said so: `doubt`);
 *  the rest was marked before this phone knew, and is kept apart. The copies change first: if the app closes here, the same is found again. */
function learn(id: string, s: Sync, r: Ans): boolean {
  const g = Number(r.gen) || 0; if (g <= (s.gen || 0)) return true; const doubt = new Set((Array.isArray(r.doubt) ? r.doubt : []).map(String)), early: Record<string, string[]> = { ...(s.early || {}) };
  for (const d of docs()) if (d.who === id) { const h = readShots(d.key), ok = new Set(s.ok?.[d.round] || []), was = new Set(early[d.round] || []), drop = idsOf(h).filter((x) => ok.has(x) && !was.has(x) && !doubt.has(x)), keep = idsOf(h).filter((x) => !drop.includes(x)); if (drop.length && !put(d.key, without(h, drop))) return false; if (keep.length) early[d.round] = keep; }
  s.gen = g; s.early = early; s.ok = {}; s.over = undefined; s.held = undefined; s.rows = []; s.total = 0; s.rev = undefined; if (r.wipedAgo != null) s.wipedHere = Math.max(s.wipedHere || 0, Date.now() - Number(r.wipedAgo)); return true;
}
/** The app closed while "Delete all" was removing this phone's copies: they are removed now, before anything new is marked. */
function finishClear(id: string) { const s = readSync(id); if (!s.wipe?.clear) return; for (const d of docs()) if (d.who === id) del(d.key); delete s.wipe.clear; writeSync(id, s); }

async function pass(): Promise<void> {
  const c = auth?.ctx(); if (!auth || !c) return; finishClear(c.id);
  for (const r of new Set(docs().map((d) => d.round))) if (shotEnv(r) === "test") setAside(r);
  // What this phone already holds under THIS account's own id was marked while it was signed in here: it is theirs, and is sent once.
  { const s = readSync(c.id); let ch = !s.seeded || !s.tag; s.seeded = 1; s.tag ||= newTag(); const here = new Set<string>(); for (const d of docs()) if (d.who === c.id) { here.add(d.round); if (!s.dirty[d.round] && !s.held?.[d.round] && differs(s, d.round, d.key)) { s.dirty[d.round] = 1; ch = true; } } for (const r of Object.keys(s.ok || {})) if (!here.has(r)) { delete s.ok![r]; ch = true; } for (const [r, t] of Object.entries(s.held || {})) if (Date.now() - t > 86400000) { delete s.held![r]; s.dirty[r] = 1; ch = true; } if (ch && !writeSync(c.id, s)) return; }
  if (readSync(c.id).wipe && !(await sendWipe(c))) return;
  for (const round of Object.keys(readSync(c.id).dirty)) {
    const key = keyOf(round, c.id), before = readSync(c.id), sent = JSON.stringify(readShots(key)), gone = before.gone[round] || [], cup = (get(SRC) as Record<string, Src> | null)?.[round]?.k, r = await ask(c, "PUT", "", { round, holes: without(withStarts(JSON.parse(sent)), before.early?.[round] || []), gone, gen: before.gen || 0, by: before.tag, now: Date.now(), ...(cup ? { cup } : {}) }); if (!r) return;
    const s = readSync(c.id); if (stale(s, r)) { retry(); continue; } if (!learn(c.id, s, r)) return; seen(s, r); const now = readShots(key), missed = (Array.isArray(r.old) ? r.old.map(String) : []).some((x: string) => idsOf(now).includes(x) && !s.early?.[round]?.includes(x));
    if (r.refused || r.unknown) { delete s.dirty[round]; (s.held ||= {})[round] = Date.now(); s.rows = (s.rows || []).filter((x) => x.r !== round); } // the phone's copy stays, counts for nothing and can be deleted
    else if (r.test) forget(s, round);
    else if (r.expired) { forget(s, round); del(key); }
    else {
      s.gone[round] = (s.gone[round] || []).filter((x) => !gone.includes(x)); const held = s.gone[round]; if (!held.length) delete s.gone[round]; const holes = without(r.holes || {}, held); found(s, round, idsOf(holes)); const over: string[] = Array.isArray(r.over) ? r.over.map(String) : [];
      fold(s, round, holes); s.total = Math.max(0, (Number(s.total) || 0) + (Number(r.n) || 0) - (Number(r.was) || 0)); if (over.length) (s.over ||= {})[round] = over; else delete s.over?.[round]; if (s.held) delete s.held[round];
      // (marked or undone while it was sent: it goes again)
      const was = new Set(idsOf(JSON.parse(sent))); if (!missed && !held.length && idsOf(now).every((x) => was.has(x))) { const kept = joined(holes, only(now, apart(s, round))); if (put(key, kept)) { delete s.dirty[round]; (s.ok ||= {})[round] = idsOf(kept); } } else retry();
    }
    if (!writeSync(c.id, s)) return; if (r.test) noteShotEnv(round, "test"); else if (!r.refused && !r.unknown && !r.expired) noteShotEnv(round, "prod"); shotsChanged();
  }
  const s0 = readSync(c.id), r = await ask(c, "GET", `?gen=${s0.gen || 0}` + (s0.rev && s0.rev === s0.seen ? "&rev=" + s0.rev : "")); if (!r || r.refused) return;
  const s = readSync(c.id); if (stale(s, r)) return retry(); old = 0; if (r.same || !Array.isArray(r.rows) || !learn(c.id, s, r)) return;
  for (const round of Object.keys(s.early || {})) found(s, round, r.rows.filter((x: ShotRow) => x.r === round).map((x: ShotRow) => x.id));
  s.rev = s.seen = r.rev; s.rows = r.rows; s.total = r.total; for (const code of Array.isArray(r.dead) ? r.dead : []) { const round = "r:" + code; forget(s, round); del(keyOf(round, c.id)); } writeSync(c.id, s); shotsChanged();
}
/** "Delete all", sent or sent again until the account confirms it. */
async function sendWipe(c: Ctx): Promise<boolean> {
  const w = readSync(c.id).wipe; if (!w) return true; const r = await ask(c, "DELETE", "", { all: true, op: w.op, base: w.base, by: readSync(c.id).tag, ago: Math.max(0, Date.now() - w.at) }); if (!r || r.refused) return false;
  const s = readSync(c.id); if (s.wipe?.op !== w.op) return !s.wipe; delete s.wipe; seen(s, r); s.rev = undefined; s.gen = Math.max(s.gen || 0, Number(r.opGen) || 0); s.wipedHere = w.at; writeSync(c.id, s); shotsChanged(); return true; // what was marked here since belongs to that number, not to a later one
}
/** The round as the account has it (a second phone, or this one after signing in again). */
export async function loadRoundShots(key: string): Promise<void> {
  const d = parseShotKey(key), c = auth?.ctx(); if (!auth || !d || !c || d.who !== c.id) return; const s0 = readSync(c.id); if (s0.held?.[d.round]) return; if (s0.dirty[d.round] || !s0.seeded || s0.wipe || differs(s0, d.round, key)) return void syncShots();
  const before = JSON.stringify(readShots(key)), r = await ask(c, "GET", `?gen=${s0.gen || 0}&round=` + encodeURIComponent(d.round)); if (!r || r.refused) return; // offline: this phone's copy stands
  const s = readSync(c.id); if (stale(s, r) || s.dirty[d.round] || JSON.stringify(readShots(key)) !== before) return; if (!learn(c.id, s, r)) return;
  if (r.test) { forget(s, d.round); writeSync(c.id, s); noteShotEnv(d.round, "test"); return; } const holes = without(r.holes || {}, s.gone[d.round] || []), next = (found(s, d.round, idsOf(holes)), joined(holes, only(readShots(key), apart(s, d.round))));
  // The list is older than this answer: ask for all of it again at the next chance, and take this round from here until then.
  if (Number(r.rev) > (s.seen || 0)) { seen(s, r); if ((s.rows || []).some((x) => x.r === d.round)) fold(s, d.round, holes); }
  (s.ok ||= {})[d.round] = idsOf(next); if (!writeSync(c.id, s)) return;
  if (JSON.stringify(next) !== JSON.stringify(readShots(key))) put(key, next); shotsChanged(); if (s.gen !== s0.gen) void syncShots(); // what is left of the other rounds
}
/** Signing out: what the account has is taken off this phone; what was not sent yet waits under its owner, seen by no one. */
export function forgetShots(id: string) {
  const s = readSync(id); if (s.seeded) { for (const d of docs()) if (d.who === id && !s.dirty[d.round] && !s.held?.[d.round] && !differs(s, d.round, d.key)) put(d.key, only(readShots(d.key), apart(s, d.round))); const { rows: _r, total: _t, rev: _v, ok, ...rest } = s, here = new Set(docs().filter((d) => d.who === id).map((d) => d.round)); writeSync(id, { ...rest, ok: Object.fromEntries(Object.entries(ok || {}).filter(([r]) => here.has(r))) }); }
  try { const { [id]: _c, ...left } = get(CLUB_KEY) || {}; localStorage.setItem(CLUB_KEY, JSON.stringify(left)); } catch { /* nothing kept */ } // the club they had last picked
  if (timer) { clearTimeout(timer); timer = null; } shotsChanged();
}

// ---- deleting
/** false = this phone could not write it down, and nothing was deleted. */
export function deleteShot(row: Pick<ShotRow, "r" | "id" | "h">): boolean {
  const id = acctId(), key = id ? keyOf(row.r, id) : ""; if (id && !shotIntent(key, [row.id])) return false;
  for (const d of docs().filter((x) => x.round === row.r && (id ? x.who === id : ownSeat(x)))) { const h = readShots(d.key), n = without(h, [row.id]); if (count(n) !== count(h)) put(d.key, n); }
  if (id) schedule(); shotsChanged(); return true;
}
/** Every shot of the golfer's. "done": gone from the account too. "pending": gone here, and the account is told as soon as it can be reached
 *  (it may have been told already: the answer did not come). "failed": this phone could not write it down, and nothing was deleted. */
export async function deleteAllShots(): Promise<"done" | "pending" | "failed"> {
  const c = auth?.ctx(), id = acctId(); if (!id) { for (const d of docs()) if (ownSeat(d)) del(d.key); shotsChanged(); return "done"; }
  const s = readSync(id), at = Date.now(), { rows: _r, held: _h, over: _o, ok: _k, early: _e, ...rest } = s; if (!writeSync(id, { ...rest, tag: s.tag || newTag(), seeded: 1, dirty: {}, gone: {}, total: 0, wipedHere: at, wipe: { op: "w" + at.toString(36) + Math.random().toString(36).slice(2, 8), at, base: s.seen || 0, clear: 1 } })) return "failed";
  finishClear(id); shotsChanged(); if (!auth || !c) return "pending"; const ok = await sendWipe(c); if (!ok || Object.keys(readSync(id).dirty).length) schedule(); return ok ? "done" : "pending";
}

// ---- shots with no account
/** What was marked after the golfer last deleted everything: "all" meant these too, so older ones are never offered back. */
const since = (h: HoleShots, wiped: number): HoleShots => Object.fromEntries(Object.entries(h).map(([k, l]) => [k, (Array.isArray(l) ? l : []).filter((s) => Number(s.recordedAt) > wiped)]).filter(([, l]) => (l as any[]).length));
/** Shots marked signed out in a round this account has saved, from the same seat: the only ones that can be shown to be theirs. */
export function claimable(): { keys: string[]; shots: number; rounds: number } {
  const id = acctId(), out = { keys: [] as string[], shots: 0, rounds: 0 }; if (!id) return out; const s = readSync(id), wiped = s.wipedHere || 0, no = new Set(s.no || []), l = get("gs:rounds"), own = new Map<string, string>(); for (const r of Array.isArray(l) ? l : []) if (r && r.acct === id && r.code && r.me) own.set(String(r.code), String(r.me));
  for (const d of docs()) { if (!d.who || d.who === "guest" || isAccount(d.who) || !d.round.startsWith("r:") || own.get(d.code) !== d.who || no.has(d.key) || shotEnv(d.round) === "test") continue; const n = count(since(readShots(d.key), wiped)); if (n) { out.keys.push(d.key); out.shots += n; out.rounds++; } }
  return out;
}
export function claimShots(): number {
  const id = acctId(); if (!id) return 0; let n = 0;
  for (const key of claimable().keys) { const d = parseShotKey(key)!, to = keyOf(d.round, id), all = readShots(key), b = withStarts(since(all, readSync(id).wipedHere || 0)), rest = without(all, idsOf(b)); if (!shotIntent(to) || !set(to, joined(readShots(to), b))) break; n += count(b); put(key, rest); shotTouched(to); }
  return n;
}
export function refuseClaim() { const id = acctId(); if (!id) return; const s = readSync(id); s.no = [...(s.no || []), ...claimable().keys].slice(-200); set(syncKey(id), s); shotsChanged(); }
/** Shots here that count for no one: no account anyone can name, a round nobody can confirm as a real one, or more than a round can hold. */
function strayKeys(): string[] { const id = acctId(), s = id ? readSync(id) : null, c = new Set(claimable().keys); return docs().filter((d) => !c.has(d.key) && (id ? !d.who || !isAccount(d.who) || (d.who === id && !!s!.held?.[d.round]) : !d.who || (ownSeat(d) && shotEnv(d.round) !== "prod"))).map((d) => d.key); }
export const strays = (): number => { const id = acctId(); return strayKeys().reduce((n, k) => n + count(readShots(k)), 0) + (id ? Object.entries(readSync(id).over || {}).reduce((n, [r, l]) => n + count(only(readShots(keyOf(r, id)), l)), 0) : 0); };
export function deleteStrays() {
  const id = acctId(); for (const k of strayKeys()) del(k);
  if (id) { const s = readSync(id); for (const [r, l] of Object.entries(s.over || {})) put(keyOf(r, id), without(readShots(keyOf(r, id)), l)); delete s.over; delete s.held; writeSync(id, s); } shotsChanged();
}
// ---- shots marked before this phone knew that everything had been deleted
export const early = (): number => { const id = acctId(); return id ? Object.entries(readSync(id).early || {}).reduce((n, [r, l]) => n + count(only(readShots(keyOf(r, id)), l)), 0) : 0; };
/** The golfer says they count: they go to the account as shots marked now that it is known. */
export function countEarly(): boolean { const id = acctId(); if (!id) return true; const s = readSync(id); for (const r of Object.keys(s.early || {})) s.dirty[r] = 1; delete s.early; if (!writeSync(id, s)) return false; schedule(500); shotsChanged(); return true; }
export function deleteEarly() { const id = acctId(); if (!id) return; const s = readSync(id); for (const [r, l] of Object.entries(s.early || {})) put(keyOf(r, id), without(readShots(keyOf(r, id)), l)); delete s.early; writeSync(id, s); shotsChanged(); }

{ const id = acctId(); if (id) finishClear(id); }
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (e) => { if (/^gs:(shots|cupshots|shotsync)/.test(String(e?.key || ""))) shotsChanged(); }); // another tab
  window.addEventListener("online", () => { if (acctId()) schedule(500); });
  // The phone goes back in the pocket: send what is waiting now, not when the timer would have.
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && timer) { clearTimeout(timer); timer = null; void syncShots(); } });
}
