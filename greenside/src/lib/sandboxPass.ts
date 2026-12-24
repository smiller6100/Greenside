// P12R §3 / P12R3 — what a test-course round needs from this device. Nothing here decides access: the round's server
// object refuses every read and every connect that the server has not tied to an eligible, authenticated account.
//   * The PASS is bound on the server to the account it was minted for and works only together with that account's
//     own credentials. It is stored under the account's id (gs:sbx:<account>:<CODE>), so another account signed in on
//     this device never even reads it, and it is erased when the account signs out or is switched.
//   * A socket opens with a single-use connect TICKET (browsers cannot send headers on a socket). Tickets live in
//     memory only, for the account that asked, and are never written to the device.
// Passes are short-lived; a fresh one is fetched whenever a connect needs it (the golfer sees nothing).
import { authHeaders, getAccount } from "./account";

type Rec = { p: string; e: number };
const up = (code: string) => String(code).toUpperCase();
const k = (acct: string, code: string) => `gs:sbx:${acct}:${up(code)}`;
const tickets = new Map<string, { t: string; at: number; acct: string }>();

function read(code: string): Rec | null {
  const a = getAccount(); if (!a) return null;
  try { const v = JSON.parse(localStorage.getItem(k(a.id, code)) || "null"); return v && typeof v.p === "string" ? v : null; } catch { return null; }
}
/** This device, for the signed-in account, knows this round as a test-course round. */
export function sbxKnown(code: string): boolean { return !!read(code); }
/** Headers for a plain read of a test-course round: the account's credentials plus its pass. Empty for any other round. */
export function sbxHeaders(code: string): Record<string, string> { const r = read(code); return r ? { ...authHeaders(), "x-sbx-pass": r.p } : {}; }
export function sbxStore(code: string, d: { pass?: string | null; exp?: number | null; ticket?: string | null } | null) {
  const a = getAccount(); if (!a) return;
  try {
    if (d && d.pass) localStorage.setItem(k(a.id, code), JSON.stringify({ p: d.pass, e: Number(d.exp) || 0 }));
    else localStorage.removeItem(k(a.id, code));
  } catch { /* */ }
  if (d && d.pass && d.ticket) tickets.set(up(code), { t: d.ticket, at: Date.now(), acct: a.id }); else tickets.delete(up(code));
}
/** Erase every test-course credential on this device (all accounts, and the un-namespaced keys of an earlier build). */
export function sbxClearAll() {
  tickets.clear();
  try { for (let i = localStorage.length - 1; i >= 0; i--) { const key = localStorage.key(i); if (key && key.startsWith("gs:sbx:")) localStorage.removeItem(key); } } catch { /* */ }
}
/** Ask the server for a fresh pass + connect ticket. "ok": stored. "denied": this account may not open the round. */
export async function sbxMint(code: string): Promise<"ok" | "denied" | "error"> {
  const a = getAccount(); if (!a) return "denied";
  try {
    const r = await fetch(`/api/round/${up(code)}/sandbox-pass`, { method: "POST", headers: { "x-account-id": a.id, "x-account-secret": a.secret }, cache: "no-store" });
    const d: any = await r.json().catch(() => null);
    if (getAccount()?.id !== a.id) return "error"; // the account changed while we asked: this answer belongs to nobody here
    if (r.ok && d && d.ok && typeof d.pass === "string" && typeof d.ticket === "string") { sbxStore(code, { pass: d.pass, exp: d.exp, ticket: d.ticket }); return "ok"; }
    if (r.status === 403 || r.status === 404) { sbxStore(code, null); return "denied"; }
  } catch { /* offline */ }
  return "error";
}
/** A connect ticket for the signed-in account: the one just minted if it is seconds old, otherwise a new one. */
export async function sbxTicket(code: string): Promise<{ ticket: string; acct: string } | "denied" | "error"> {
  const take = () => { const a = getAccount(); const t = tickets.get(up(code)); tickets.delete(up(code)); return a && t && t.acct === a.id && Date.now() - t.at < 30_000 ? { ticket: t.t, acct: a.id } : null; };
  const have = take(); if (have) return have;
  const m = await sbxMint(code); if (m !== "ok") return m;
  return take() || "error";
}

// ---- GAP-4a — leagues and Ryder Cups of the GS2 Test Golf Club ----
// Their server objects refuse every golfer-facing request that the Worker has not tied, on that very request, to an
// eligible tester's own account credentials (403 sandbox-auth). An ordinary league or Cup is never asked for anything:
// compFetch sends exactly what the caller passed. Only after the server itself says "this is a test-club competition"
// does this device attach the signed-in account's credentials, and it remembers that under the account's id
// (gs:sbx:<account>:comp:<CODE>, erased with every other test credential on sign-out / switch).
const ck = (acct: string, code: string) => `gs:sbx:${acct}:comp:${up(code)}`;
const compCode = (url: string): string | null => { const m = /\/api\/(?:league|cup)\/([A-Za-z0-9]+)/.exec(url); return m && m[1] !== "create" ? m[1] : null; };
/** This device, for the signed-in account, knows this league / Cup as a test-club competition. */
export function sbxCompKnown(code: string): boolean { const a = getAccount(); if (!a) return false; try { return localStorage.getItem(ck(a.id, code)) === "1"; } catch { return false; } }
export function sbxCompMark(code: string, on: boolean) { const a = getAccount(); if (!a) return; try { if (on) localStorage.setItem(ck(a.id, code), "1"); else localStorage.removeItem(ck(a.id, code)); } catch { /* */ } }
/** The server's "testers only" answer (league, Cup, round, tournament or registration). */
export const isSbxRefusal = (status: number, body: any): boolean => status === 403 && !!body && body.error === "sandbox-auth";
/** fetch for /api/league/<code>/... and /api/cup/<code>...: see above. Any other URL is a plain fetch. */
export async function compFetch(url: string, init?: RequestInit): Promise<Response> {
  const code = compCode(url);
  if (!code) return fetch(url, init);
  const withAcct = () => fetch(url, { ...(init || {}), headers: { ...((init?.headers as Record<string, string>) || {}), ...authHeaders() }, cache: "no-store" });
  const refused = async (r: Response) => { if (r.status !== 403) return false; const j: any = await r.clone().json().catch(() => null); return !!j && j.error === "sandbox-auth" && j.sandbox === true; };
  if (getAccount() && sbxCompKnown(code)) { const r = await withAcct(); if (await refused(r)) sbxCompMark(code, false); return r; }
  const r = await fetch(url, init);
  if (!(await refused(r)) || !getAccount()) return r;
  const r2 = await withAcct();
  if (!(await refused(r2))) sbxCompMark(code, true);
  return r2;
}
