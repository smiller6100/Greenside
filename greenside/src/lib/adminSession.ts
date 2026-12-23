import { authHeaders, getAccount } from "./account";
// P12 §3 — the platform admin key for the Course Data Admin workspace. Held in memory only for the life of the tab:
// never written to localStorage / sessionStorage, never put in a URL, cleared on Exit. The server checks it on every
// /api/admin/* request; this module only carries it between the workspace's screens.
let KEY = "";
export const adminKeyGet = () => KEY;
export const adminKeySet = (k: string) => { KEY = k; };
export const adminKeyClear = () => { KEY = ""; };

// P12R3 — account-based platform administration. When the deployment has it switched on, an account that holds the
// platform-admin role exchanges its normal sign-in for a short-lived admin session; the session token travels exactly
// where the key did (memory only, same header) so every workspace screen works unchanged. Nothing here grants
// anything: the server re-checks the account's role on every request.
export type AdminAccess = { accounts: boolean; key: boolean; role: string | null };
export type AdminWho = { account: string; role: string; exp: number; name: string };
let WHO: AdminWho | null = null;
export const adminWhoGet = () => WHO;
export const adminWhoClear = () => { WHO = null; };
/** What this deployment offers and whether the signed-in account holds the role (display only). */
export async function adminAccess(): Promise<AdminAccess> {
  try { const d: any = await (await fetch("/api/admin/access", { headers: authHeaders() })).json(); return { accounts: !!d.accounts, key: d.key !== false, role: d.role || null }; }
  catch { return { accounts: false, key: true, role: null }; }
}
/** Sign in (or renew) as the signed-in account. Null when the account holds no role or the server refuses. */
export async function adminSignIn(): Promise<AdminWho | null> {
  const a = getAccount(); if (!a) return null;
  try {
    const r = await fetch("/api/admin/session", { method: "POST", headers: authHeaders() }); if (!r.ok) return null;
    const d: any = await r.json(); if (!d.ok || !d.token) return null;
    KEY = d.token; WHO = { account: d.account, role: d.role, exp: Number(d.exp) || 0, name: a.username || a.name || "" };
    return WHO;
  } catch { return null; }
}
