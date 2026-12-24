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
import { compFetch } from "./sandboxPass"; // GAP-4a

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

// CUPSTATS2 — an export's outcome. `gone` is a DEFINITIVE answer that this route no longer proves any golfer on
// this Cup (credential rotated / revoked, seat or account removed from the roster, Cup gone): the records it
// served are WITHDRAWN on refresh, never left orphaned. A network / server error is `null` (keep what we have).
type Fetched = { cup: string; mode: "seat" | "account"; me: string; acct?: string; records: RoundRecord[] };
type Gone = { gone: true; cup: string; mode: "seat" | "account"; cupMissing: boolean };
async function exportOne(cup: string, mode: "seat" | "account", ptoken: string): Promise<Fetched | Gone | "disabled" | null> {
  try {
    const r = await compFetch(`/api/cup/${encodeURIComponent(cup)}/history`, {
      method: "POST", headers: { "content-type": "application/json", ...(mode === "account" ? authHeaders() : {}) },
      body: JSON.stringify(mode === "seat" ? { ptoken } : {}),
    });
    const d: any = await r.json().catch(() => null);
    if (r.status === 404 && d && d.error === "disabled") return "disabled";
    if (d && d.ok === false && ((r.status === 403 && d.error === "not-a-player") || (r.status === 404 && (d.error === "not-on-roster" || d.error === "not-found")))) {
      return { gone: true, cup: cup.toUpperCase(), mode, cupMissing: d.error === "not-found" };
    }
    if (!r.ok || !d || !d.ok || !Array.isArray(d.records)) return null;
    const me = String(d.me || "");
    const acct = me.startsWith("acct_") ? me.slice(5) : undefined;
    return { cup: cup.toUpperCase(), mode, me, acct, records: d.records.filter(isCupRecord).map((x: any) => ({ ...x, ...(acct ? { acct } : {}) })) };
  } catch { return null; }
}

// CUPSTATS2 — which stored records an export answer replaces (or withdraws) for its Cup:
//   • seat export   — a device holds ONE seat credential per Cup, so its answer owns every GUEST record of that Cup
//                     on this device (a recovery link that moved the device to another seat can't leave the old
//                     seat's matches showing as "mine") plus that seat's own records.
//   • account export— the signed-in account's seat ("acct_<id>") records of that Cup.
//   • Cup gone      — every record of that Cup.
const ownedBy = (r: RoundRecord, cup: string, mode: "seat" | "account", me: string, acctId: string | null, cupMissing = false): boolean => {
  if (String(r.eventId).toUpperCase() !== cup) return false;
  if (cupMissing) return true;
  if (mode === "seat") return !r.acct || (!!me && String(r.me) === me);
  return !!acctId && String(r.me) === "acct_" + acctId;
};

let inflight: Promise<boolean> | null = null;
// Refresh every known Cup. Resolves true when the stored set changed. Safe to call from several screens at once
// (one refresh at a time) and stale-safe: a response that lands after an account switch is discarded.
export function refreshCupRecords(): Promise<boolean> {
  if (inflight) return inflight;
  inflight = (async () => {
    const acctAtStart = getAccount()?.id || null;
    const cups: string[] = Array.from(new Set<string>(readJson("gs:cups", []).map((c: any) => String(c?.code || "").toUpperCase()).filter(Boolean))).slice(0, 40);
    const results: Fetched[] = []; const gone: Gone[] = []; let disabled = false;
    await Promise.all(cups.map(async (cup) => {
      let pt = ""; try { pt = localStorage.getItem("gs:cup:" + cup + ":ptoken") || ""; } catch { /* */ }
      const jobs: Promise<Fetched | Gone | "disabled" | null>[] = [];
      if (pt) jobs.push(exportOne(cup, "seat", pt));
      if (acctAtStart) jobs.push(exportOne(cup, "account", ""));
      for (const res of await Promise.all(jobs)) {
        if (res === "disabled") disabled = true;
        else if (res && "gone" in res) gone.push(res);
        else if (res) results.push(res);
      }
    }));
    if ((getAccount()?.id || null) !== acctAtStart) return false;      // identity changed mid-flight: discard
    try { if (disabled) localStorage.setItem("gs:cuprec:on", "0"); else if (results.length) localStorage.setItem("gs:cuprec:on", "1"); } catch { /* */ }
    const before = localStorage.getItem(KEY) || "[]";
    let stored: RoundRecord[] = readJson(KEY, []).filter(isCupRecord);
    if (disabled) stored = [];                                          // the feature is off on this server: show nothing
    else {
      // Keep only this account's + guest records on the device (another account's never linger).
      stored = stored.filter((r) => !r.acct || r.acct === acctAtStart);
      // Definitive "no longer yours / no longer exists" answers WITHDRAW what that route served (CUPSTATS2).
      for (const g of gone) stored = stored.filter((r) => !ownedBy(r, g.cup, g.mode, "", acctAtStart, g.cupMissing));
      // Each successful export REPLACES what its route owns for that Cup: a deleted / un-played match, or a seat
      // the device no longer holds, disappears; a correction arrives as the same id with a higher revision.
      for (const f of results) stored = stored.filter((r) => !ownedBy(r, f.cup, f.mode, f.me, acctAtStart));
      // A signed-out device never keeps an account seat's records (they'd only be hidden): guest/signed-in separation.
      for (const f of results) stored.push(...f.records.filter((r) => !r.acct || r.acct === acctAtStart));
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
