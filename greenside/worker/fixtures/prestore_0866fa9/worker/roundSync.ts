/// <reference types="@cloudflare/workers-types" />
// WS-LG — per-device "unsynced scores" reports for a round (GolfRound DO storage key `devSync`, plain storage, no
// migration). Each phone in a round reports, over the round socket, how many score changes it still holds that the
// round hasn't accepted (queued, refused, or in conflict on that phone), per player. The league reads these through
// the Worker-internal /league-verify so it can refuse to file a golfer whose scores are still on another phone.
//
//   devSync  { [deviceId]: { pend: { [playerId]: count }, at: ms } }   (zero counts are dropped; empty devices removed)
//
// A report is a hint that can only BLOCK filing (never make a card official), so it is accepted from any socket that
// identified as a player of the round or holds the host token. A stale report (the phone died) expires after
// DEV_SYNC_TTL_MS, and a league admin can knowingly file over it ("unsynced", with a reason).

export const DEV_SYNC_TTL_MS = 12 * 3600 * 1000;
const MAX_DEVICES = 64;

type DevSync = Record<string, { pend: Record<string, number>; at: number }>;

export async function applySyncReport(storage: DurableObjectStorage, dev: unknown, pend: unknown, playerIds: string[], now = Date.now()): Promise<boolean> {
  const id = String(dev || "").slice(0, 80);
  if (!id || !pend || typeof pend !== "object") return false;
  const known = new Set(playerIds);
  const clean: Record<string, number> = {};
  for (const [pid, n] of Object.entries(pend as Record<string, unknown>)) {
    const c = Math.min(500, Math.max(0, Math.floor(Number(n) || 0)));
    if (c > 0 && known.has(pid)) clean[pid] = c;
  }
  const all = ((await storage.get<DevSync>("devSync")) || {}) as DevSync;
  for (const [k, v] of Object.entries(all)) if (!v || now - Number(v.at || 0) > DEV_SYNC_TTL_MS) delete all[k];
  if (Object.keys(clean).length) all[id] = { pend: clean, at: now };
  else if (all[id]) delete all[id];
  else return false; // nothing to record and nothing to clear
  const keys = Object.keys(all);
  if (keys.length > MAX_DEVICES) keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - MAX_DEVICES).forEach((k) => delete all[k]);
  await storage.put("devSync", all);
  return true;
}

// Unexpired reports from every device except `exclude` (the submitting phone, whose own outbox the app checked).
export async function readDevicePending(storage: DurableObjectStorage, exclude: string, now = Date.now()): Promise<{ playerId: string; count: number; at: number }[]> {
  const all = ((await storage.get<DevSync>("devSync")) || {}) as DevSync;
  const out: { playerId: string; count: number; at: number }[] = [];
  for (const [dev, v] of Object.entries(all)) {
    if (!v || dev === exclude || now - Number(v.at || 0) > DEV_SYNC_TTL_MS) continue;
    for (const [pid, n] of Object.entries(v.pend || {})) if (n > 0) out.push({ playerId: pid, count: n, at: v.at });
  }
  return out;
}
