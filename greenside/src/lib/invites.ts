// Package 13 (H) — the app's side of invitations (worker/invites.ts). One code per event per phone: opening the invite
// sheet again shows the same link, and only the phone that made it can cancel it.
import { authHeaders, getAccount } from "./account";

type Made = { token: string; key: string; exp: number };
const LS = "gs:inv";
const read = (): Record<string, Made> => { try { return JSON.parse(localStorage.getItem(LS) || "{}") || {}; } catch { return {}; } };
const write = (m: Record<string, Made>) => { try { localStorage.setItem(LS, JSON.stringify(Object.fromEntries(Object.entries(m).filter(([, v]) => v.exp > Date.now()).slice(-40)))); } catch { /* private mode: a new code next time */ } };
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, "0")).join("");
async function call(path: string, body?: any): Promise<any> {
  try { const r = await fetch(path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(getAccount() ? authHeaders() : {}) }, body: body ? JSON.stringify(body) : undefined });
    const d: any = await r.json().catch(() => null); return d && typeof d === "object" ? d : { ok: false, error: r.status === 429 ? "busy" : "failed" }; }
  catch { return { ok: false, error: "offline" }; }
}
export const inviteUrl = (token: string) => `${location.origin}/#/i/${token}`;
export const directUrl = (to: string) => `${location.origin}/${to}`;
/** ABCD EFGH JKLM: readable aloud and typeable in Join. */
export const prettyCode = (t: string) => t.replace(/(.{4})(?=.)/g, "$1 ");
/** The invitation for an event's own link; null when one cannot be made now (the event's own link still works). */
export async function mintInvite(to: string): Promise<{ token: string; exp: number } | null> {
  const have = read()[to]; if (have && have.exp - Date.now() > 36e5) return have;
  const key = newKey(), r = await call("/api/invite", { to, key });
  if (!r.ok || !r.token) return null;
  const made = { token: r.token, key, exp: r.exp }; write({ ...read(), [to]: made }); return made;
}
export async function cancelInvite(to: string): Promise<boolean> {
  const all = read(), have = all[to]; if (!have) return false;
  const r = await call(`/api/invite/${have.token}/revoke`, { key: have.key });
  if (!r.ok && r.error !== "gone") return false;
  delete all[to]; write(all); return true;
}
export const openInvite = (token: string): Promise<{ ok: boolean; kind?: string; name?: string; sub?: string; to?: string; error?: string }> => call("/api/invite/" + token);
export const sendInvite = (token: string, friends: string[]): Promise<{ ok: boolean; sent?: number; error?: string }> => call(`/api/invite/${token}/send`, { friends });
export const dismissInvite = (token: string) => call(`/api/invite/${token}/dismiss`, {});
/** Opened as an app from the home screen (its storage and sign-in are its own on iPhone). */
export const isStandalone = () => { try { return window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true; } catch { return false; } };
export const isPhone = () => { try { return window.matchMedia("(pointer: coarse)").matches; } catch { return false; } };
