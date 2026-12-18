// [COMMISH] Client side of multiple commissioners (Ryder Cup + leagues). The server decides every permission; this
// module only (1) talks to the account-authenticated commissioner routes and (2) keeps this device's Cup commissioner
// credential in step with what the server says, for the SIGNED-IN account:
//   • accounts govern and I'm listed      → fetch my own credential (works on any device I sign in on)
//   • accounts govern and I'm not listed  → drop any credential this device holds (revoked / retired legacy token)
//   • legacy Cup (no commissioner accounts yet): the device's admin token keeps working unchanged until its holder
//     signs in and taps "Use my account" in Commissioners (claimLegacyCup) — then accounts govern and the token is dead
// The credential lives in the existing key gs:cup:<CODE>:token, tagged to its account by CUP3's cupSeatBinding, so
// account switching, the durable op queue's credential fingerprint and the per-account stash all keep working.
import { useEffect, useRef } from "react";
import { getAccount, authHeaders } from "./account";
import { markCupBinding } from "./cupSeatBinding";

export type CommishEntry = { cid: string; name: string; role: "lead" | "co" | string; since?: number; acct?: string; you?: boolean; memberId?: string | null };
export type CommishResult = { ok: boolean; status: number; error?: string; message?: string; [k: string]: any };

const tokKey = (C: string) => `gs:cup:${String(C).toUpperCase()}:token`;
const ls = (k: string) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };

async function call(url: string, body: Record<string, unknown>, headers: Record<string, string> = {}): Promise<CommishResult> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...authHeaders(), ...headers }, body: JSON.stringify(body) });
    const d: any = await r.json().catch(() => ({}));
    return { ...d, ok: r.ok && d.ok !== false, status: r.status };
  } catch { return { ok: false, status: 0, error: "offline", message: "You're offline — try again." }; }
}
export const cupCommish = (code: string, action: string, body: Record<string, unknown> = {}) => call(`/api/cup/${code}/commish`, { action, ...body });
export const leagueCommish = (code: string, action: string, body: Record<string, unknown> = {}, headers: Record<string, string> = {}) => call(`/api/league/${code}/commish`, { action, ...body }, headers);

export const cupCommishUrl = (code: string, token: string) => `${location.origin}${location.pathname}#/cup/${code}?cinv=${token}`;
export const leagueCommishUrl = (code: string, token: string) => `${location.origin}${location.pathname}#/leagues/commish/${code}/${token}`;
export function parseCupCommishInvite(): string | null { const m = location.hash.match(/[?&]cinv=([0-9a-f]{32})/); return m ? m[1] : null; }

/** Is this device's Cup credential still a commissioner credential for the signed-in account? (UI only.) */
export function cupIsCommish(state: any, hasToken: boolean): boolean {
  if (!hasToken) return false;
  const list: CommishEntry[] = state?.commissioners || [];
  if (!list.length) return true; // legacy Cup: the admin token still governs
  const a = getAccount(); return !!a && list.some((c) => c.acct === a.id);
}

/** Keep the device credential in step with the server's commissioner list (see header). `onChange` re-renders. */
export function useCupCommishSync(code: string, state: any, acctKey: string, onChange: () => void) {
  const inflight = useRef("");
  const sig = state ? JSON.stringify((state.commissioners || []).map((c: any) => c.acct + ":" + c.role)) : "";
  useEffect(() => {
    if (!state) return;
    const a = getAccount(); const C = String(code).toUpperCase();
    const list: CommishEntry[] = state.commissioners || [];
    const tok = ls(tokKey(C));
    const mine = !!a && list.some((c) => c.acct === a.id);
    const store = (t: string) => { try { localStorage.setItem(tokKey(C), t); markCupBinding(C, "token"); } catch { /* */ } onChange(); };
    if (list.length) {
      if (tok && !mine) { try { localStorage.removeItem(tokKey(C)); localStorage.removeItem(`gs:cup:${C}:tokacct`); } catch { /* */ } onChange(); return; }
      if (!mine) return;
    } else return; // legacy Cup: the admin token governs until its holder explicitly claims it
    const key = `${C}|${acctKey}|${sig}`;
    if (inflight.current === key) return;
    inflight.current = key;
    void cupCommish(C, "claim").then((r) => {
      if (r.ok && r.token && r.token !== ls(tokKey(C)) && getAccount()?.id === a!.id) store(r.token);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, acctKey, sig, !!state]);
}

/** Legacy Cup: the signed-in holder of the admin token makes their account the lead commissioner. */
export function claimLegacyCup(code: string): Promise<CommishResult> {
  const a = getAccount(); const tok = ls(tokKey(code));
  return cupCommish(code, "claim", { token: tok, name: a ? a.name || (a as any).username || "" : "" });
}
export function roleLabel(role: string): string { return role === "lead" ? "Lead" : "Commissioner"; }
export function auditLine(e: any, nameOf?: (cid: string) => string): string {
  const who = e.byName || "Someone"; const t = e.name || "";
  switch (e.op) {
    case "commish.create": return `${t} created the event`;
    case "commish.migrate": return `${t} became lead commissioner (signed in)`;
    case "commish.appoint": return `${who} added ${t}`;
    case "commish.accept": return `${t} accepted a commissioner link`;
    case "commish.remove": return `${who} removed ${t}`;
    case "commish.leave": return `${t} stepped down`;
    case "commish.transfer": return `${who} handed the lead to ${t}`;
    case "commish.invite": return `${who} created a commissioner link`;
    case "commish.recover": return `GS2 support made ${t} lead${e.detail ? ` — ${e.detail}` : ""}`;
    default: return nameOf ? `${e.op}` : e.op;
  }
}
