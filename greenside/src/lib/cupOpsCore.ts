// P0-CUP — Ryder Cup operation recovery: the identity-checked transport shared by the open Cup screen
// (lib/cupOps useCupOps) and the app-level background flusher + "unsaved Cup changes" indicator.
//
// Authorization context. Every Cup op records, at ENQUEUE time, the exact context it was made under:
//   acct  — the signed-in account id ("guest" when signed out)
//   seat  — this device's roster seat in that Cup (gs:cup:<code>:me, or acct_<id>)
//   cred  — a FINGERPRINT of the seat credential (gs:cup:<code>:ptoken) — never the secret itself
//   adm   — a FINGERPRINT of the commissioner token (gs:cup:<code>:token)
//   cup   — the Cup code
// The context is re-read from storage and re-verified IMMEDIATELY before every transmission (and so after every
// async storage step — an IndexedDB await can span an account switch). The credentials put on the wire are the
// ones read at that instant, and they are sent only when they fingerprint-match the op's own context. An op whose
// context doesn't match is HELD for its own identity (never sent as someone else, never dropped):
//   other-identity     — another account / seat made it: it waits for that sign-in (counted, never shown in detail)
//   credential-changed — same account + seat, but the seat credential (or commissioner token) changed since
//                        (seat rotated / re-linked). Kept; the golfer may explicitly re-send it as themselves now.
//   account-seat       — this device holds an ACCOUNT seat that belongs to a different signed-in account
//   no-credential      — this device doesn't hold a credential for its seat yet (it sends once it does — an op
//                        made before the seat was bound has no credential to mismatch)
import * as outbox from "./outbox";
import type { OutboxEntry } from "./outbox";
import { mgmtGrant, isGrant } from "./compContext"; // CTX9
import { rebindCupSeat } from "./cupSeatBinding";   // CUP3
import { getAccount } from "./account";
import { sbxCompKnown } from "./sandboxPass"; // GAP-4a

export type CupOpOutcome =
  | "sent"             // stored durably on this device AND transmitted (server ack pending)
  | "durable"          // stored durably; not transmitted yet (offline / no socket) — sent on reconnect
  | "held"             // stored durably, but the identity changed while it was being stored: held for its own identity
  | "acked"            // (retry) the replacement was acknowledged by the server
  | "rejected"         // (retry) the replacement was refused by the server; the original refusal is kept
  | "failed-storage"   // NOT stored on this device; transmitted live only (no ack yet) — not durable
  | "failed-send"      // NOT stored and NOT transmitted: nothing new kept (a retried original refusal is kept)
  | "identity-mismatch"; // CUP3 (retry/discard) the op, as stored, isn't the current golfer's: nothing done

export type HoldReason = "other-identity" | "credential-changed" | "account-seat" | "no-credential";
export interface CupIdentity { acct: string; seat: string; cred: string; adm: string; cup: string; ptoken: string; token: string }
export type OpCtx = { acct: string; seat: string; cred: string; adm: string; cup: string };

// FNV-1a (two seeds -> 64 bits, hex). Only an equality check on this device; never sent, never a secret.
export function fp(s: string): string {
  if (!s) return "";
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c, 0x01000193 + 2) >>> 0; }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}
const ls = (k: string): string => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
export function currentAccount(): string { try { return (JSON.parse(localStorage.getItem("gs:account") || "null")?.id) || "guest"; } catch { return "guest"; } }
export const codeOf = (ocode: string) => String(ocode || "").slice(outbox.CUP_PREFIX.length).toUpperCase();

// The identity this device holds for one Cup RIGHT NOW (read fresh from storage every call).
export function cupIdentity(code: string): CupIdentity {
  const C = String(code || "").toUpperCase();
  rebindCupSeat(C);   // CUP3 — another account's seat/credential/commissioner token is never read as this account's
  const acct = currentAccount();
  const seat = ls(`gs:cup:${C}:me`) || (acct !== "guest" ? "acct_" + acct : "");
  const own = ls(`gs:cup:${C}:token`);
  const ptoken = ls(`gs:cup:${C}:ptoken`), token = mgmtGrant("cup", C) || (isGrant(own) ? "" : own); // CTX9: same rule as the Cup screen
  return { acct, seat, cred: fp(ptoken), adm: fp(token), cup: C, ptoken, token };
}
export const ctxOf = (id: CupIdentity): OpCtx => ({ acct: id.acct, seat: id.seat, cred: id.cred, adm: id.adm, cup: id.cup });
export const authIdOf = (id: { acct: string; seat: string }) => `${id.acct}:${id.seat || "-"}`;
export const ctxKey = (id: CupIdentity) => [id.acct, id.seat, id.cred, id.adm, id.cup].join("|");

// Why this op may NOT be transmitted under the identity `id` (null = it may).
export function holdReason(e: OutboxEntry, id: CupIdentity): HoldReason | null {
  if (codeOf(e.code) !== id.cup) return "other-identity";
  const c = e.ctx as OpCtx | undefined;
  if (!c) {
    // Queued before P0-CUP: only account + seat were recorded. Same rule as before for those.
    if (e.authId !== authIdOf(id)) return "other-identity";
  } else {
    if (c.cup !== id.cup || c.acct !== id.acct || c.seat !== id.seat) return "other-identity";
    if ((c.cred || c.adm) && (c.cred !== id.cred || c.adm !== id.adm)) return "credential-changed";
  }
  if (id.seat.startsWith("acct_") && id.seat !== "acct_" + id.acct) return "account-seat";
  if (!id.ptoken && !id.token) return "no-credential";
  return null;
}
// Belongs to the current golfer (account + seat), whatever the credential state — shown in that golfer's lists.
export const isMine = (e: OutboxEntry, id: CupIdentity) => {
  const c = e.ctx as OpCtx | undefined;
  return c ? (c.acct === id.acct && c.seat === id.seat && c.cup === id.cup) : e.authId === authIdOf(id);
};

// The wire message for one op, with the credentials read at this instant (identical on first send and replay).
// `basis` = the match revision the golfer saw when making the change (server revision gate); `seat` = the seat the
// op was made under (only selects a clearer refusal: retired seat vs rotated credential — it grants nothing).
export function wire(e: OutboxEntry, id: CupIdentity): any {
  const x: any = e.extra || {};
  const base: any = { reqId: e.opId, opId: e.opId, scorer: e.scorer, seq: e.seq, basis: e.basis, matchId: e.group, hole: e.hole,
    ...(x.expectedCourseId != null ? { expectedCourseId: x.expectedCourseId } : {}), ...(x.reason ? { reason: x.reason } : {}),
    ...((e.ctx as any)?.seat ? { seat: (e.ctx as any).seat } : {}),
    token: id.token || undefined, ptoken: id.ptoken || undefined };
  if (e.kind === "stat") return { type: "stat", ...base, playerId: e.player, key: e.key, value: e.value };
  return { type: "score", ...base, slot: e.player, value: e.kind === "clear" ? null : e.value };
}

// Transmit one op over a raw socket sender IF (and only if) the current identity still matches the op's own
// context. Re-verified here, synchronously, immediately before the send.
export function transmit(e: OutboxEntry, sendRaw: (o: any) => boolean): boolean {
  const id = cupIdentity(codeOf(e.code));
  if (holdReason(e, id)) return false;
  return sendRaw(wire(e, id));
}

// Apply a server ack to the durable outbox. ok/dup/same -> dropped; superseded -> kept with the stored value;
// any other refusal -> kept as rejected (terminal, never replayed).
// CUP3 — a settlement that can't be written to storage (quota, abort, unavailable) is NOT lost: it is kept in memory
// for this session (a refusal stays visible + recoverable, with the op's snapshot) and retried to storage every few
// seconds until it lands. Returns whether it was persisted.
export type AckLike = { reqId?: string; ok?: boolean; reason?: string; cur?: any; rev?: number };
type Unsettled = { d: AckLike; e?: OutboxEntry };
const unsettled = new Map<string, Unsettled>();
const upgradeThisLoad = new Set<string>();   // refused "upgrade-required" by THIS page load (not requeued until a reload)
const requeuedThisLoad = new Set<string>();
async function applyAck(d: AckLike): Promise<void> {
  const id = String(d.reqId || "");
  if (d.ok) await outbox.markAcked(id);
  else if (d.reason === "superseded") await outbox.markSuperseded(id, d.cur, d.rev);
  else await outbox.markRejected(id, String(d.reason || "rejected"));
}
export async function settleAck(d: AckLike, e?: OutboxEntry): Promise<boolean> {
  const id = String(d.reqId || "");
  if (!d.ok && d.reason === "upgrade-required") upgradeThisLoad.add(id);
  let persisted = true;
  try { await applyAck(d); unsettled.delete(id); }
  catch { persisted = false; unsettled.set(id, { d, e: e || unsettled.get(id)?.e }); scheduleUnsettled(); }
  notifyCupOps();
  return persisted;
}
let unsettledTimer: any = null;
function scheduleUnsettled() {
  if (unsettledTimer || typeof setInterval === "undefined") return;
  unsettledTimer = setInterval(() => { void retryUnsettled(); }, 4000);
}
export async function retryUnsettled(): Promise<void> {
  let moved = false;
  for (const [id, u] of [...unsettled]) {
    try { await applyAck(u.d); unsettled.delete(id); moved = true; } catch { /* still failing: kept for this session */ }
  }
  if (!unsettled.size && unsettledTimer) { clearInterval(unsettledTimer); unsettledTimer = null; }
  if (moved) notifyCupOps();
}
// The golfer resolved an op whose deletion can't be stored yet: keep a deletion intent (retried like a settlement).
export async function forgetOp(opId: string): Promise<void> {
  try { await outbox.deleteOp(opId); unsettled.delete(opId); }
  catch { unsettled.set(opId, { d: { reqId: opId, ok: true } }); scheduleUnsettled(); }
  notifyCupOps();
}
export const isUnsettled = (opId: string) => unsettled.has(opId);
export const unsettledEntry = (opId: string): OutboxEntry | undefined => unsettled.get(opId)?.e;
// An op's effective state: a settlement that is only in memory overrides what storage still says.
// Returns null when the op is resolved (acked / discarded) in memory.
export function effective(e: OutboxEntry): OutboxEntry | null {
  const u = unsettled.get(e.opId); if (!u) return e;
  if (u.d.ok) return null;
  return { ...e, acked: true, rejected: u.d.reason === "superseded" ? "superseded" : String(u.d.reason || "rejected"), serverValue: u.d.cur ?? e.serverValue, serverRev: u.d.rev ?? e.serverRev, extra: { ...(e.extra || {}), unsaved: true } };
}
// Refusals held only in memory for this Cup's outbox code (shown even when storage can't be read at all).
export function unsettledRejections(ocode: string): OutboxEntry[] {
  const out: OutboxEntry[] = [];
  for (const u of unsettled.values()) if (u.e && u.e.code === ocode && !u.d.ok) { const x = effective(u.e); if (x) out.push(x); }
  return out;
}
// CUP3 protocol upgrade — an op refused "upgrade-required" was sent WITHOUT a basis by an older app. Once the
// updated app runs (a later page load), it is put back in the queue ONCE per page load and replayed WITH its
// recorded basis through the server's revision gate (superseded -> the golfer chooses). Never in the same page load
// that was refused (that app is the old one: replaying would loop).
export async function requeueUpgrades(list: OutboxEntry[]): Promise<boolean> {
  let any = false;
  for (const e of list) {
    if (e.rejected !== "upgrade-required" || upgradeThisLoad.has(e.opId) || requeuedThisLoad.has(e.opId) || unsettled.has(e.opId)) continue;
    requeuedThisLoad.add(e.opId);
    try { if (await outbox.requeueOp(e.opId)) any = true; } catch { requeuedThisLoad.delete(e.opId); }
  }
  // [P9-INTEG] Whoever requeues (the app-level flusher or the open Cup screen) tells the open Cup screen to REPLAY.
  // Without this, the app-level flusher could requeue AFTER the open screen's mount-time replay had already run (it
  // skips an open Cup, and requeuedThisLoad stops the screen requeueing again): the score then sat unsent until some
  // unrelated reconnect. LOAD9's route preload mounted the Cup screen sooner and exposed the race (cupops_recovery M).
  if (any) { try { window.dispatchEvent(new Event("gs-cupops-requeued")); } catch { /* */ } }
  return any;
}
// [P9-INTEG] Same-page notification that upgrade-required ops were requeued (see requeueUpgrades).
export function onCupRequeued(fn: () => void): () => void {
  const h = () => fn();
  try { window.addEventListener("gs-cupops-requeued", h); } catch { /* */ }
  return () => { try { window.removeEventListener("gs-cupops-requeued", h); } catch { /* */ } };
}

// ---- change notification (same tab: event; other tabs: BroadcastChannel) ----
let bc: BroadcastChannel | null = null;
try { bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("gs-cupops") : null; } catch { bc = null; }
export function notifyCupOps(): void {
  try { window.dispatchEvent(new Event("gs-cupops")); } catch { /* */ }
  try { bc?.postMessage(1); } catch { /* */ }
}
export function onCupOps(fn: () => void): () => void {
  const h = () => fn();
  try { window.addEventListener("gs-cupops", h); } catch { /* */ }
  const b = (() => { try { return typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("gs-cupops") : null; } catch { return null; } })();
  if (b) b.onmessage = h;
  return () => { try { window.removeEventListener("gs-cupops", h); } catch { /* */ } try { b?.close(); } catch { /* */ } };
}

// ---- which Cups are open on THIS page (the open Cup screen sends its own ops; the background flusher skips it) ----
const openCups = new Map<string, number>();
export function markCupOpen(code: string): () => void {
  const C = code.toUpperCase(); openCups.set(C, (openCups.get(C) || 0) + 1);
  return () => { const n = (openCups.get(C) || 1) - 1; if (n <= 0) openCups.delete(C); else openCups.set(C, n); };
}
export const isCupOpen = (code: string) => openCups.has(code.toUpperCase());

// ---- app-level overview of every unresolved Cup op on this device ----
export type CupOpsRow = { code: string; name: string; matchId: string; match: string; pending: number; rejected: number; held: number; mine: boolean; upgrade?: number };
export function myCupName(code: string): string {
  try { const l = JSON.parse(localStorage.getItem("gs:cups") || "[]"); const c = l.find((x: any) => x.code === code); return c?.name || ""; } catch { return ""; }
}
export async function cupOpsOverview(): Promise<{ rows: CupOpsRow[]; other: number }> {
  let all = await outbox.cupEntries();
  if (await requeueUpgrades(all)) all = await outbox.cupEntries();   // CUP3
  all = all.map(effective).filter((e): e is OutboxEntry => !!e);       // CUP3 — in-memory settlements override storage
  const rows = new Map<string, CupOpsRow>(); let other = 0;
  for (const e of all) {
    const unresolved = !e.acked || e.rejected != null;
    if (!unresolved) continue;
    const code = codeOf(e.code), id = cupIdentity(code);
    if (!isMine(e, id)) { other++; continue; }
    const ui: any = (e.extra as any)?.ui || {};
    const k = code + "|" + (e.group || "");
    const r = rows.get(k) || { code, name: myCupName(code) || ui.cn || code, matchId: String(e.group || ""), match: ui.ml || "", pending: 0, rejected: 0, held: 0, mine: true, upgrade: 0 };
    if (e.rejected === "upgrade-required") r.upgrade = (r.upgrade || 0) + 1;   // CUP3
    else if (e.rejected != null) r.rejected++;
    else { const h = holdReason(e, id); if (h === "credential-changed" || h === "account-seat") r.held++; else r.pending++; }
    if (!r.match && ui.ml) r.match = ui.ml;
    rows.set(k, r);
  }
  return { rows: [...rows.values()], other };
}

// ---- background flush: send a Cup's queued ops from anywhere in the app ----
function wsUrl(code: string) { return (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/cup/" + code; }
// P15-E — the Cup itself was deleted (the server says so, not merely "unreachable"): its queued changes have nowhere to go.
async function dropIfDeleted(C: string, ocode: string): Promise<void> {
  try {
    const d: any = await (await fetch(`/api/cup/${C}`)).json(); if (d?.error !== "deleted") return;
    for (const e of await outbox.entriesFor(ocode)) await outbox.deleteOp(e.opId);
    notifyCupOps();
  } catch { /* asked again at the next flush */ }
}
const inflight = new Set<string>();
const lastTry = new Map<string, number>();
export async function flushCup(code: string, timeoutMs = 15000, minGapMs = 8000): Promise<number> {
  const C = code.toUpperCase();
  if (isCupOpen(C) || inflight.has(C)) return 0;
  if (Date.now() - (lastTry.get(C) || 0) < minGapMs) return 0;   // no reconnect storm against an unreachable Cup
  if (typeof navigator !== "undefined" && navigator.onLine === false) return 0;
  const ocode = outbox.CUP_PREFIX + C;
  const sendable = (await outbox.entriesFor(ocode)).filter((e) => !e.acked && !unsettled.has(e.opId) && !holdReason(e, cupIdentity(C)))
    .sort((a, b) => a.savedAt - b.savedAt || a.seq - b.seq);
  if (!sendable.length) return 0;
  lastTry.set(C, Date.now());
  const run = async (): Promise<number> => {
    inflight.add(C);
    let sent = 0;
    try {
      await new Promise<void>((resolve) => {
        let ws: WebSocket; let done = false;
        const waiting = new Set<string>();
        const finish = () => { if (done) return; done = true; clearTimeout(t); try { ws.close(); } catch { /* */ } resolve(); };
        const t = setTimeout(finish, timeoutMs);
        try { ws = new WebSocket(wsUrl(C)); } catch { done = true; clearTimeout(t); resolve(); return; }
        // GAP-4a — a test-club Cup hears nothing from a socket that has not proved an eligible tester account: prove it
        // first and send the queue once the Cup answers with its state.
        let waitState = false;
        let heard = false;
        ws.onopen = () => {
          if (sbxCompKnown(C)) { const a = getAccount(); if (a) { try { ws.send(JSON.stringify({ type: "sbxHello", acctId: a.id, acctSecret: a.secret })); waitState = true; return; } catch { /* */ } } }
          sendAll();
        };
        const sendAll = () => {
          for (const e of sendable) {
            if (isCupOpen(C)) break;   // the Cup screen opened meanwhile: it owns the queue now
            if (!transmit(e, (o) => { try { ws.send(JSON.stringify(o)); return true; } catch { return false; } })) break;   // re-verified per op
            waiting.add(e.opId); sent++;
          }
          if (!waiting.size) finish();
        };
        ws.onmessage = (ev) => {
          heard = true;
          try {
            const d = JSON.parse(String(ev.data));
            if (waitState && d.type === "state") { waitState = false; sendAll(); return; }
            if (d.type === "sbxDenied") { finish(); return; }
            if (d.type === "ack" && waiting.has(String(d.reqId))) {
              waiting.delete(String(d.reqId));
              void settleAck(d, sendable.find((x) => x.opId === String(d.reqId))).catch(() => false).then(() => { if (!waiting.size) finish(); });
            }
          } catch { /* */ }
        };
        ws.onerror = () => finish();
        ws.onclose = () => { if (!heard) void dropIfDeleted(C, ocode); finish(); };
      });
    } finally { inflight.delete(C); notifyCupOps(); }
    return sent;
  };
  // Multiple tabs: one flusher per Cup at a time (Web Locks where available; the server ledger makes a duplicate
  // send harmless anyway).
  const locks: any = (typeof navigator !== "undefined" && (navigator as any).locks) || null;
  if (locks?.request) return locks.request("gs-cupflush:" + C, { ifAvailable: true }, async (lock: any) => (lock ? run() : 0));
  return run();
}
export async function flushAllCups(): Promise<void> {
  try {
    const codes = new Set<string>();
    let all = await outbox.cupEntries();
    if (await requeueUpgrades(all)) all = await outbox.cupEntries();   // CUP3 — the updated app replays them with a basis
    for (const e of all) if (!e.acked) codes.add(codeOf(e.code));
    for (const c of codes) { if (!isCupOpen(c)) await flushCup(c).catch(() => 0); }
  } catch { /* best effort */ }
}
