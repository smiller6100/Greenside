// CUP3 — a Cup's device-held seat binding belongs to the ACCOUNT it was bound under.
//
// This device keeps, per Cup: the roster seat (gs:cup:<C>:me), the seat credential (gs:cup:<C>:ptoken), the guest
// join nonce (gs:cup:<C>:nonce) and, for the commissioner, the admin token (gs:cup:<C>:token). Before CUP3 those keys
// stayed put across an account switch, so the Cup screen kept showing the PREVIOUS account's seat (its ops were held,
// but the UI, the credentials and the commissioner powers were still the old account's).
//
// Now each binding is tagged with its owner (gs:cup:<C>:seatacct / :tokacct — new keys; no key is renamed). When the
// signed-in account is not the owner of an ACCOUNT-owned binding, the binding is moved into a per-account stash
// (gs:cupseat:<owner>:<C>) and the current account's own stashed binding (if any) is restored. So on a switch the Cup
// screen immediately shows the new account's seat, credentials and permissions (or none — it then re-claims or offers
// to join), and the previous account's binding comes back, unchanged, when that account signs in again (so its held
// ops still fingerprint-match and send). A binding made while signed out ("guest") belongs to the device and is
// left in place, as before.
//
// Bindings stored before CUP3 carry no tag: the owner is inferred (an "acct_<id>" seat is that account's; otherwise
// the account the Cup is listed under on this device; otherwise the account signed in when first seen).
import { useEffect, useState } from "react";

const K = (C: string, k: string) => `gs:cup:${C}:${k}`;
const ls = (k: string): string => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const put = (k: string, v: string) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* */ } };
export function signedInAccount(): string { try { return (JSON.parse(localStorage.getItem("gs:account") || "null")?.id) || "guest"; } catch { return "guest"; } }
const stashKey = (owner: string, C: string) => `gs:cupseat:${owner}:${C}`;

type Group = { keys: string[]; tag: string };
const SEAT: Group = { keys: ["me", "ptoken", "nonce"], tag: "seatacct" };
const TOKEN: Group = { keys: ["token"], tag: "tokacct" };

function listedUnder(C: string): string {
  try { const l = JSON.parse(localStorage.getItem("gs:cups") || "[]"); const c = l.find((x: any) => String(x.code || "").toUpperCase() === C); return c ? (c.acct || "guest") : ""; } catch { return ""; }
}
function ownerOf(C: string, g: Group, cur: string): string {
  if (!g.keys.some((k) => ls(K(C, k)))) return "";          // nothing bound
  const tag = ls(K(C, g.tag)); if (tag) return tag;
  const me = ls(K(C, "me"));
  if (me.startsWith("acct_")) return me.slice(5);
  return listedUnder(C) || cur;
}

// Make the device-held binding for Cup `code` the signed-in account's. Synchronous and idempotent; returns true when
// anything moved. Called before every identity read (lib/cupOpsCore.cupIdentity) and on every Cup screen render.
export function rebindCupSeat(code: string): boolean {
  const C = String(code || "").toUpperCase(); if (!C) return false;
  const cur = signedInAccount();
  let changed = false;
  let stash: Record<string, string> | null = null;
  for (const g of [SEAT, TOKEN]) {
    const owner = ownerOf(C, g, cur);
    if (!owner) continue;
    if (owner !== cur && owner !== "guest") {
      // Another account's binding: stash it for that account and clear it here.
      let st: Record<string, string> = {}; try { st = JSON.parse(localStorage.getItem(stashKey(owner, C)) || "{}") || {}; } catch { st = {}; }
      for (const k of g.keys) { const v = ls(K(C, k)); if (v) st[k] = v; else delete st[k]; put(K(C, k), ""); }
      put(K(C, g.tag), "");
      try { localStorage.setItem(stashKey(owner, C), JSON.stringify(st)); } catch { /* */ }
      changed = true;
    } else if (!ls(K(C, g.tag))) put(K(C, g.tag), owner);   // adopt an untagged (pre-CUP3) binding
  }
  if (cur !== "guest") {
    try { stash = JSON.parse(localStorage.getItem(stashKey(cur, C)) || "null"); } catch { stash = null; }
    if (stash) {
      for (const g of [SEAT, TOKEN]) {
        if (g.keys.some((k) => ls(K(C, k))) || !g.keys.some((k) => stash![k])) continue;
        for (const k of g.keys) { if (stash[k]) put(K(C, k), stash[k]); delete stash[k]; }
        put(K(C, g.tag), cur);
        changed = true;
      }
      try { if (Object.keys(stash).length) localStorage.setItem(stashKey(cur, C), JSON.stringify(stash)); else localStorage.removeItem(stashKey(cur, C)); } catch { /* */ }
    }
  }
  return changed;
}

// Record that the seat (or the commissioner token) just stored for Cup `code` belongs to the signed-in account.
export function markCupBinding(code: string, which: "seat" | "token"): void {
  const C = String(code || "").toUpperCase();
  put(K(C, which === "seat" ? SEAT.tag : TOKEN.tag), signedInAccount());
}

// The signed-in account + session generation, re-read on any account change: another tab (storage event), this tab
// (the "gs-account" event from lib/account), or anything else that writes gs:account (a 1 s check).
function accountKey(): string { return signedInAccount() + "#" + ls("gs:sessionGen"); }
export function useAccountKey(): string {
  const [k, setK] = useState(accountKey);
  useEffect(() => {
    const check = () => setK((p) => { const n = accountKey(); return n === p ? p : n; });
    const iv = setInterval(check, 1000);
    window.addEventListener("storage", check); window.addEventListener("gs-account", check); window.addEventListener("focus", check);
    return () => { clearInterval(iv); window.removeEventListener("storage", check); window.removeEventListener("gs-account", check); window.removeEventListener("focus", check); };
  }, []);
  return k;
}
