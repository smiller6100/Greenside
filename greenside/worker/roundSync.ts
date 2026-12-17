/// <reference types="@cloudflare/workers-types" />
// WS-LG / LGCID — per-device sync status for a round (GolfRound DO storage key `devSync`, plain storage, no migration).
//
// DEVICE IDENTITY. Each install of the app has one random id (localStorage `gs:deviceId`, a UUID made on first use; no
// PII, never shown, never leaves the Worker's internal paths). The phone sends it with `identify` (tying it to the
// player / host seat it identified as), as the `scorer` tag on every scoring op, and with every `syncReport`. A socket
// is bound to the first device id it presents; a later message naming another id is ignored.
//
// EXPECTED DEVICES. A device the round must hear from before a card can be called synced: one that identified as a
// player or the host ("joined"), or that had a score accepted ("scored"). Spectator sockets that never identify and
// never score are not expected.
//
//   devSync  { [deviceId]: { pend: {playerId: count}, at, pid?, coord?, joined?, seen?, opAt?, opPids? } }
//     pend    score changes the phone holds that the round hasn't accepted (queued / refused / in conflict), per player
//     at      time of the last sync report (0 = never reported)
//     seen    last contact of any kind (identify, report, accepted score)
//     opAt    time of the last score accepted from this device; opPids the players it has scored (max 40)
//
// STATUS (readDeviceStatus):
//   pending  the last report lists unsynced scores (known unsynced operations; kept however old it is: age doesn't
//            make a pending report untrue)
//   clean    the last report was empty, is newer than the device's last accepted score, and is at most
//            DEVICE_REPORT_FRESH_MS old (the app re-reports every 4 min while connected, and on every reconnect)
//   unknown  everything else: never reported (older app, or offline since it joined), report stale, or a score
//            accepted after its last report. Never treated as clean.
// Reports are hints that can only BLOCK filing; a league admin can file over them with an audited reason.

import { DEVICE_REPORT_FRESH_MS, type DeviceStatus } from "../src/lib/leagueReadiness.ts";

/** Retention of a device record (a round is long over by then). Kept for the old import name. */
export const DEV_SYNC_TTL_MS = 30 * 24 * 3600 * 1000;
const MAX_DEVICES = 64;

export type DevEntry = { pend: Record<string, number>; at: number; pid?: string; coord?: boolean; joined?: number; seen?: number; opAt?: number; opPids?: string[] };
export type DevSync = Record<string, DevEntry>;

export const cleanDevId = (dev: unknown) => { const s = String(dev ?? "").slice(0, 80); return /^[A-Za-z0-9._:-]{4,80}$/.test(s) ? s : ""; };

function prune(all: DevSync, now: number) {
  for (const [k, v] of Object.entries(all)) if (!v || now - Math.max(Number(v.seen || 0), Number(v.at || 0), Number(v.opAt || 0)) > DEV_SYNC_TTL_MS) delete all[k];
  const keys = Object.keys(all);
  const last = (k: string) => Math.max(Number(all[k].seen || 0), Number(all[k].at || 0));
  if (keys.length > MAX_DEVICES) keys.sort((a, b) => last(a) - last(b)).slice(0, keys.length - MAX_DEVICES).forEach((k) => delete all[k]);
}
const entry = (all: DevSync, id: string, now: number): DevEntry => (all[id] = all[id] || { pend: {}, at: 0, joined: now, seen: now });

/** Pure: record a joining device (identify as a player or the host). */
export function noteJoin(all: DevSync, dev: string, who: { pid?: string; coord?: boolean }, now = Date.now()): DevSync {
  const id = cleanDevId(dev); if (!id || (!who.pid && !who.coord)) return all;
  const e = entry(all, id, now);
  if (who.pid) e.pid = who.pid;
  if (who.coord) e.coord = true;
  e.seen = now; prune(all, now);
  return all;
}
/** Pure: record a score accepted from this device (call inside the op's write batch). */
export function noteScore(all: DevSync, dev: string, playerId: string, now = Date.now()): DevSync {
  const id = cleanDevId(dev); if (!id) return all;
  const e = entry(all, id, now);
  e.opAt = now; e.seen = now;
  if (playerId) { const s = new Set(e.opPids || []); s.add(playerId); e.opPids = [...s].slice(-40); }
  prune(all, now);
  return all;
}

/** A phone's sync report. An empty report is recorded as a clean check-in (never deleted: "no report" != "clean"). */
export async function applySyncReport(storage: DurableObjectStorage, dev: unknown, pend: unknown, playerIds: string[], now = Date.now(), who: { pid?: string; coord?: boolean } = {}): Promise<boolean> {
  const id = cleanDevId(dev);
  if (!id || !pend || typeof pend !== "object") return false;
  const known = new Set(playerIds);
  const clean: Record<string, number> = {};
  for (const [pid, n] of Object.entries(pend as Record<string, unknown>)) {
    const c = Math.min(500, Math.max(0, Math.floor(Number(n) || 0)));
    if (c > 0 && known.has(pid)) clean[pid] = c;
  }
  const all = ((await storage.get<DevSync>("devSync")) || {}) as DevSync;
  const e = entry(all, id, now);
  e.pend = clean; e.at = now; e.seen = now;
  if (who.pid) e.pid = who.pid;
  if (who.coord) e.coord = true;
  prune(all, now);
  await storage.put("devSync", all);
  return true;
}

/** Known unsynced operations from every device except `exclude` (the submitting phone, whose outbox the app checked). */
export async function readDevicePending(storage: DurableObjectStorage, exclude: string, now = Date.now()): Promise<{ playerId: string; count: number; at: number }[]> {
  const all = ((await storage.get<DevSync>("devSync")) || {}) as DevSync;
  const out: { playerId: string; count: number; at: number }[] = [];
  for (const [dev, v] of Object.entries(all)) {
    if (!v || dev === exclude || now - Number(v.at || 0) > DEV_SYNC_TTL_MS) continue;
    for (const [pid, n] of Object.entries(v.pend || {})) if (n > 0) out.push({ playerId: pid, count: n, at: v.at });
  }
  return out;
}

/** Pure: classify one device record. */
export function classify(v: DevEntry, now = Date.now()): { state: DeviceStatus["state"]; why?: DeviceStatus["why"] } {
  const pend = Object.values(v.pend || {}).some((n) => Number(n) > 0);
  if (pend && v.at) return { state: "pending" };
  if (!v.at) return { state: "unknown", why: "never" };
  if (Number(v.opAt || 0) > Number(v.at)) return { state: "unknown", why: "after_score" };
  if (now - Number(v.at) > DEVICE_REPORT_FRESH_MS) return { state: "unknown", why: "stale" };
  return { state: "clean" };
}

/** Pure: the expected devices of a round (except `exclude`) with their status and the golfers each could have scored. */
export function deviceStatuses(all: DevSync, st: any, exclude: string, now = Date.now()): DeviceStatus[] {
  const players: any[] = Array.isArray(st?.players) ? st.players : [];
  const ids = players.map((p) => String(p?.id || "")).filter(Boolean);
  const nameOf = (pid: string) => String(players.find((p) => p?.id === pid)?.name || "");
  const groupOf = (pid: string) => { const p = players.find((x) => x?.id === pid); return p && p.group != null ? String(p.group) : ""; };
  const out: DeviceStatus[] = [];
  for (const [dev, v] of Object.entries(all || {})) {
    if (!v || dev === exclude) continue;
    const scored = Number(v.opAt || 0) > 0, joined = !!v.pid || !!v.coord;
    if (!scored && !joined && !Object.keys(v.pend || {}).length) continue; // not an expected device
    // Which golfers this phone could have scored for: anyone in a casual round (anyone may score anyone) or as the
    // host; in an outing, its own group plus whoever it actually scored or reported.
    let affects: string[];
    if (!st?.outing || v.coord) affects = ids;
    else { const g = v.pid ? groupOf(v.pid) : ""; affects = ids.filter((p) => p === v.pid || (g && groupOf(p) === g) || (v.opPids || []).includes(p) || (v.pend || {})[p] > 0); }
    const c = classify(v, now);
    const nm = v.pid ? nameOf(v.pid) : "";
    out.push({ label: nm ? `${nm}'s phone` : v.coord ? "the host's phone" : "a phone", state: c.state, ...(c.why ? { why: c.why } : {}), at: Number(v.at || 0), seen: Math.max(Number(v.seen || 0), Number(v.at || 0), Number(v.opAt || 0)), affects });
  }
  return out;
}
