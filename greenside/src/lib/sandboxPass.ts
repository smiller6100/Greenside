// P12R §3 — the pass a test-course round needs. The server mints it only for an account it has just confirmed as a
// platform owner or test-club staff member; it is kept per round on this device and renewed when it runs out.
// Nothing here decides access: without a valid pass the round's server object answers 403 to every read and connect.
import { authHeaders, getAccount } from "./account";

const k = (code: string) => `gs:sbx:${String(code).toUpperCase()}`;
export function sbxGet(code: string): string | null { try { return localStorage.getItem(k(code)); } catch { return null; } }
export function sbxSet(code: string, pass: string | null | undefined) { try { if (pass) localStorage.setItem(k(code), pass); else localStorage.removeItem(k(code)); } catch { /* */ } }
export const sbxQuery = (code: string) => { const p = sbxGet(code); return p ? `&sbx=${encodeURIComponent(p)}` : ""; };
/** Ask the server for a fresh pass (signed-in, eligible accounts only). Resolves true when one was stored. */
export async function sbxMint(code: string): Promise<boolean> {
  if (!getAccount()) return false;
  try {
    const r = await fetch(`/api/round/${String(code).toUpperCase()}/sandbox-pass`, { method: "POST", headers: authHeaders() });
    const d: any = await r.json().catch(() => null);
    if (r.ok && d && d.pass) { sbxSet(code, d.pass); return true; }
    if (r.status === 403) sbxSet(code, null); // no longer eligible: drop the stale pass
  } catch { /* offline: keep what we have */ }
  return false;
}
