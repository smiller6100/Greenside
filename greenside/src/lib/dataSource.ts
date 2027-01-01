// [CLEAN8] Where the golfer's figures come from, said accurately. "Saved on this device" was shown to every golfer,
// including a signed-in golfer whose rounds sync with their account. Pure (unit-tested in worker/clean8_test.mjs).
//   guest                      -> rounds live on this device only
//   signed in, sync pending    -> syncing with the account
//   signed in, sync failed     -> showing this device's copy; the account could not be reached
//   signed in, synced          -> synced with the account (+ any earlier guest rounds that are on this device only)
export type SourceNote = { kind: "guest" | "syncing" | "offline" | "synced"; text: string; deviceOnly: number };

export function dataSourceNote(o: { signedIn: boolean; syncing: boolean; syncOk: boolean | null; deviceOnly: number }): SourceNote {
  const n = Math.max(0, o.deviceOnly | 0);
  const extra = n > 0 ? ` ${n} earlier round${n === 1 ? " is" : "s are"} on this device only.` : "";
  if (!o.signedIn) return { kind: "guest", deviceOnly: 0, text: "Saved on this device only. Sign in to keep your rounds on every device." };
  if (o.syncing || o.syncOk === null) return { kind: "syncing", deviceOnly: n, text: "Syncing with your account…" };
  if (o.syncOk === false) return { kind: "offline", deviceOnly: n, text: "Showing the rounds on this device. Your account couldn't be reached; it syncs when you're back online." };
  return { kind: "synced", deviceOnly: n, text: `Synced with your account.${extra}` };
}
