// LOAD9 (Package 9 §13, PERF8 proposal) — skip the round's account push on open ONLY when durability is established.
//
// Round.tsx pushes its device snapshot to /api/account/round on the first state of every open (and then at most every
// 20 s while it changes). On a plain re-open nothing has changed since the last push, so that PUT is pure overhead on
// the round's critical network path. It is skipped only when THIS account's server copy is known to hold exactly
// this content: the signature of the snapshot (everything except the savedAt timestamp) is recorded under the
// account id ONLY after the server confirmed the push (pushRoundConfirmed: 2xx, ok, and the same account/session when
// the answer landed). Any difference — a new score, a stat, an end, a different account, a snapshot saved offline
// whose push never confirmed — pushes exactly as before.
import { getAccount, pushRoundConfirmed } from "./account";

const KEY = (acct: string, code: string) => `gs:pushsig:${acct}:${code}`;   // new key (no existing key renamed)

export function roundSig(snap: any): string {
  const { savedAt: _t, ...rest } = snap || {};
  const s = JSON.stringify(rest);
  let h1 = 0x811c9dc5 >>> 0, h2 = 0x9e3779b9 >>> 0;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 ^ c, 2246822519) >>> 0; }
  return `${s.length}.${h1.toString(36)}.${h2.toString(36)}`;
}

/** Push the snapshot unless the server already confirmed this exact content for this account. Returns true if a push was sent. */
export function pushRoundIfChanged(snap: any): boolean {
  const a = getAccount(); if (!a || !snap || !snap.code) return false;
  const key = KEY(a.id, String(snap.code)), sig = roundSig(snap);
  try { if (localStorage.getItem(key) === sig) return false; } catch { /* storage unreadable: push */ }
  pushRoundConfirmed(snap).then((ok) => { if (ok) { try { localStorage.setItem(key, sig); } catch { /* */ } } }).catch(() => {});
  return true;
}
