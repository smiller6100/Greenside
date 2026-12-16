// WS-CUPSTATS — client side of "Ryder Cup matches in personal History / Stats".
//
// The Cup's Durable Object builds the golfer's own played-match records (worker/cupExport.ts using the shared
// lib/cupRecords.ts). This module fetches them for every Cup this device knows (gs:cups), stores them in their OWN
// key (gs:cuprec) and hands them to the existing record pipeline: History and the shared handicap/Stats hook read
// `withCupRecords(gs:rounds)`, then lib/history's dedupeRecords / eligibleForIndividualStats / historyForDisplay /
// eligibleForHandicapInput apply exactly as they do to every other record.
//
// Why a separate key (not gs:rounds): gs:rounds is the account-sync upload set. A Cup record is a SERVER projection;
// pushing it through /api/account/round would re-file it as a casual round. Keeping it apart means it is never
// uploaded, is replaced wholesale by the next export, and is dropped when the server says the feature is off.
//
// Isolation: a record exported for an account seat ("acct_<id>") carries `acct`; a guest-seat record carries none.
// Display shows this account's + guest records (signed out: guest only) — the same rule as gs:rounds. Hiding a Cup
// record is a personal preference stored by identity (gs:cuprec:hidden) so a later export can't resurrect it.
import { getAccount, authHeaders } from "./account";
import { recordId, isolateForAccount, guestRoundsOnly, type RoundRecord } from "./history";
import { isCupRecord } from "./cupRecords";

const KEY = "gs:cuprec", HIDE = "gs:cuprec:hidden";
const readJson = (k: string, d: any) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v == null ? d : v; } catch { return d; } };
const writeJson = (k: string, v: any) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const hiddenIds = (): Set<string> => new Set<string>(readJson(HIDE, []));

// The Cup records visible to the current identity (hidden ones flagged, like a hidden gs:rounds record).
export function loadCupRecords(): RoundRecord[] {
  const all: RoundRecord[] = readJson(KEY, []).filter(isCupRecord);
  const a = getAccount();
  const scoped = a ? isolateForAccount(all, a.id) : guestRoundsOnly(all);
  const hid = hiddenIds();
  return scoped.map((r) => (hid.has(recordId(r)) ? { ...r, hidden: true } : r));
}
// gs:rounds + the Cup records — the input every History / Stats / handicap projection takes.
export function withCupRecords(rounds: RoundRecord[]): RoundRecord[] { return [...(rounds || []), ...loadCupRecords()]; }

// Whether this server exports Cup matches (learned from the last refresh; the route is test-gated server-side).
export function cupHistoryEnabled(): boolean { try { return localStorage.getItem("gs:cuprec:on") === "1"; } catch { return false; } }

export function hideCupRecord(r: RoundRecord): void {
  const hid = hiddenIds(); hid.add(recordId(r)); writeJson(HIDE, [...hid]);
}

type Fetched = { cup: string; me: string; acct?: string; records: RoundRecord[] };
async function exportOne(cup: string, mode: "seat" | "account", ptoken: string): Promise<Fetched | "disabled" | null> {
  try {
    const r = await fetch(`/api/cup/${encodeURIComponent(cup)}/history`, {
      method: "POST", headers: { "content-type": "application/json", ...(mode === "account" ? authHeaders() : {}) },
      body: JSON.stringify(mode === "seat" ? { ptoken } : {}),
    });
    const d: any = await r.json().catch(() => null);
    if (r.status === 404 && d && d.error === "disabled") return "disabled";
    if (!r.ok || !d || !d.ok || !Array.isArray(d.records)) return null;
    const me = String(d.me || "");
    const acct = me.startsWith("acct_") ? me.slice(5) : undefined;
    return { cup: cup.toUpperCase(), me, acct, records: d.records.filter(isCupRecord).map((x: any) => ({ ...x, ...(acct ? { acct } : {}) })) };
  } catch { return null; }
}

let inflight: Promise<boolean> | null = null;
// Refresh every known Cup. Resolves true when the stored set changed. Safe to call from several screens at once
// (one refresh at a time) and stale-safe: a response that lands after an account switch is discarded.
export function refreshCupRecords(): Promise<boolean> {
  if (inflight) return inflight;
  inflight = (async () => {
    const acctAtStart = getAccount()?.id || null;
    const cups: string[] = Array.from(new Set<string>(readJson("gs:cups", []).map((c: any) => String(c?.code || "").toUpperCase()).filter(Boolean))).slice(0, 40);
    const results: Fetched[] = []; let disabled = false;
    await Promise.all(cups.map(async (cup) => {
      let pt = ""; try { pt = localStorage.getItem("gs:cup:" + cup + ":ptoken") || ""; } catch { /* */ }
      const jobs: Promise<Fetched | "disabled" | null>[] = [];
      if (pt) jobs.push(exportOne(cup, "seat", pt));
      if (acctAtStart) jobs.push(exportOne(cup, "account", ""));
      for (const res of await Promise.all(jobs)) { if (res === "disabled") disabled = true; else if (res) results.push(res); }
    }));
    if ((getAccount()?.id || null) !== acctAtStart) return false;      // identity changed mid-flight: discard
    try { if (disabled) localStorage.setItem("gs:cuprec:on", "0"); else if (results.length) localStorage.setItem("gs:cuprec:on", "1"); } catch { /* */ }
    const before = localStorage.getItem(KEY) || "[]";
    let stored: RoundRecord[] = readJson(KEY, []).filter(isCupRecord);
    if (disabled) stored = [];                                          // the feature is off on this server: show nothing
    else {
      // Keep only this account's + guest records on the device (another account's never linger).
      stored = stored.filter((r) => !r.acct || r.acct === acctAtStart);
      // Each successful export REPLACES that golfer's records for that Cup (a removed/unplayed match disappears).
      for (const f of results) {
        stored = stored.filter((r) => !(String(r.eventId).toUpperCase() === f.cup && String(r.me) === f.me));
        stored.push(...f.records);
      }
      // One record per identity, even when the seat AND the account export returned the same match.
      const byId = new Map<string, RoundRecord>();
      for (const r of stored) { const k = recordId(r); const cur = byId.get(k); if (!cur || (Number(r.rev) || 0) > (Number(cur.rev) || 0)) byId.set(k, r); }
      stored = [...byId.values()];
    }
    const next = JSON.stringify(stored);
    if (next === before) return false;
    writeJson(KEY, stored);
    return true;
  })().finally(() => { inflight = null; });
  return inflight;
}
