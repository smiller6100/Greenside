// WS-CID consent — durable withdrawal tombstones for course intelligence (pace sharing). Pure helpers shared by the
// Organization DO and the Worker; the round / Cup objects keep their own epoch (see GolfRound / CupEvent
// `paceWd`). Unit-tested in worker/cid_consent_test.mjs.
//
// A withdrawal (host / commissioner stops sharing, or staff remove the round) writes a tombstone FIRST, in the same
// atomic batch that removes the link, with `pending: true`; the purge (marks, sightings, audit de-identification,
// tracking numbers) then runs and finally clears `pending`. A crash part-way leaves `pending: true`, and the next
// withdrawal retry or the next board / TV read completes the purge (every purge step is idempotent).
// Every write path keyed by a round code (ranger contacts and sightings, tracking-number assignment) refuses a code
// that holds a tombstone, so a stale operation that started before the withdrawal cannot recreate its data.
// A new, explicit share (pace-link-add) removes the tombstone; the org-wide epoch is never reset.

export type WdTomb = { epoch: number; at: number; pending: boolean; type?: "round" | "cup" };
export type WdMap = Record<string, WdTomb>;

export const WD_KEEP_MS = 7 * 86400000;
export const WD_CAP = 1000;

/** Drop completed tombstones older than WD_KEEP_MS and keep at most WD_CAP (pending ones are never dropped). */
export function pruneTombs(map: WdMap | null | undefined, now: number): WdMap {
  const out: WdMap = {};
  const ents = Object.entries(map || {}).filter(([, t]) => t && (t.pending || now - (Number(t.at) || 0) <= WD_KEEP_MS));
  ents.sort((a, b) => (Number(b[1].at) || 0) - (Number(a[1].at) || 0));
  for (const [k, t] of ents.slice(0, WD_CAP)) out[k] = t;
  for (const [k, t] of Object.entries(map || {})) if (t && t.pending) out[k] = t;
  return out;
}

/** The round code a board / TV key ("<CODE>:<group>") belongs to. */
export const keyCode = (k: string) => String(k || "").split(":")[0].toUpperCase();

/** Keys whose round code holds no withdrawal tombstone. */
export function consentedKeys<T extends string | { k: string }>(keys: T[], tombs: WdMap | null | undefined): T[] {
  const t = tombs || {};
  return keys.filter((x) => !t[keyCode(typeof x === "string" ? x : x.k)]);
}

/** Codes withdrawn after `epoch` (the in-flight re-check: a read that started at `epoch` drops these). */
export function withdrawnSince(tombs: WdMap | null | undefined, epoch: number): string[] {
  return Object.entries(tombs || {}).filter(([, t]) => t && Number(t.epoch) > epoch).map(([c]) => c);
}
