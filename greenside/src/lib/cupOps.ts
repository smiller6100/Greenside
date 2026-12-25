// A1 — Ryder Cup score/stat operations through the SHARED durable outbox (lib/outbox — not a parallel queue).
//
// Every Cup score or statistic change is persisted to the outbox FIRST (IndexedDB, resolves on commit), echoed
// optimistically, then sent over the CupEvent socket with its outbox `opId` (== the ack's reqId), the device
// `scorer` tag and the per-cell `seq`. The op stays queued until the server acknowledges it:
//   * ok / dup               -> dropped from the outbox (saved)
//   * a refusal              -> kept, flagged REJECTED (terminal; surfaced with Retry / Discard, never replayed)
//   * no ack (socket closed, offline, reload) -> stays PENDING and is replayed, in order, on the next ready
//     socket. The server ledger makes a replay idempotent (an applied op is never applied twice).
// Ops are keyed to the exact Cup ("cup:<code>"), match (group), golfer/team slot (player), hole and stat key,
// and replay is scoped to the identity they were made under (account/guest + Cup seat), so an account or seat
// change never replays one golfer's ops as another.
// P0-CUP — the transport is lib/cupOpsCore: each op captures its full authorization context (account, seat,
// credential fingerprints, Cup) at enqueue time and is re-verified immediately before every transmission and after
// every async storage step; submit/retry return an explicit outcome; retry replaces a refusal atomically; every op
// carries `basis` (the match revision seen) for the server's durable per-cell revision gate.
// CUP3 — (1) everything displayed (durable AND in-memory echoes, live-only sends and their refusals) is filtered by
// the identity held NOW, so a previous account's ops never show as this golfer's; (2) retry/discard re-read the op
// from storage and re-validate it belongs to the current identity (a stale UI callback can't move an op to another
// account); (5) a refusal whose storage write fails stays visible for the session and is retried to storage;
// (6) a live-only (non-durable) change awaiting its ack is never shown as saved; (8) "upgrade-required" refusals
// (sent without a basis by an older app) are replayed with a basis by the updated app.
import { useCallback, useEffect, useRef, useState } from "react";
import * as outbox from "./outbox";
import { applyFirWire, validFirWire } from "./fairway";
import * as core from "./cupOpsCore";

export type CupOpKind = "score" | "clear" | "stat";
export type CupCellState = "empty" | "confirmed" | "pending" | "rejected" | "unsaved";   // CUP3 unsaved: sent live, not stored here, no ack yet
export interface CupOpInput { kind: CupOpKind; matchId: string; slot: string; hole: number; key?: "putts" | "fir"; value: any; expectedCourseId?: string | null; reason?: string }

function deviceId(): string {
  try { let d = localStorage.getItem("gs:deviceId"); if (!d) { d = (crypto?.randomUUID?.() || `${Date.now()}.${Math.random().toString(36).slice(2)}`); localStorage.setItem("gs:deviceId", d); } return d; }
  catch { return "dev-ephemeral"; }
}
export const cupAuthId = (code: string) => core.authIdOf(core.cupIdentity(code));
export const cupOutboxCode = (code: string) => outbox.CUP_PREFIX + code;
const okind = (k: CupOpKind) => (k === "clear" ? "score" : k);
export const cupCellKey = (kind: CupOpKind, matchId: string, slot: string, hole: number, key?: string) => outbox.cellKeyFor(okind(kind), slot, hole, key, matchId);
export type { CupOpOutcome } from "./cupOpsCore";
// P0-CUP — what the hook needs from the open Cup: the match revision the golfer is looking at (the op's `basis`)
// and labels so the app-level indicator can name the Cup/match without the Cup open.
export interface CupOpsMeta { rev: (matchId: string) => number; label: (matchId: string) => string; cupName: () => string }

// Human copy for a server refusal (shown verbatim in the editor + banner).
export function cupRejectText(reason?: string): string {
  switch (reason) {
    case "stale-course": return "The course changed — reopen this match.";
    case "not-authorized": return "You can't change that here.";
    case "stat-owner": return "Only the golfer (or the commissioner) can change a stat they recorded.";
    case "score-first": return "Enter the hole's score first, then add stats.";
    case "finalized": return "This Cup is finalized — scores are locked.";
    case "reason-required": return "A correction to a finalized Cup needs a reason.";
    case "stats-off": return "Putts & fairways aren't tracked in this Cup.";
    case "putts-exceed": return "Putts can't be more than strokes.";
    case "strokes-below-putts": return "Strokes can't be fewer than the putts recorded — fix the putts first.";   // WS-SV
    case "format-na": return "Team ball — no individual stats.";
    case "par3-fir-na": return "No fairway on a par 3.";
    // P0-CUP
    case "superseded": return "Changed on another device since. Keep mine sends yours; Use saved keeps theirs.";
    case "seat-retired": return "This seat was removed from the Cup. Ask the commissioner.";
    case "credential-revoked": return "This device's seat link was replaced. Sign in again or open the new link, then try again.";
    case "no-match": return "This match no longer exists.";
    case "held-credential-changed": return "Made before this device's seat link changed. Try again sends it as you now.";
    case "held-account-seat": return "Made for a seat that belongs to another account. Sign in as that golfer to send it.";
    // CUP3
    case "upgrade-required": return "Update the app to send these scores. They're kept on this device.";
    default: return "The Cup didn't accept this change.";
  }
}

type Echo = { value: any; opId: string; kind: CupOpKind; who: string };   // CUP3 who: the identity (account|seat) it was made under
const whoOf = (id: { acct: string; seat: string }) => id.acct + "|" + id.seat;
const whoOfEntry = (e: outbox.OutboxEntry) => { const c: any = e.ctx; return c ? c.acct + "|" + c.seat : String(e.authId || "").replace(":", "|"); };
const opKindOf = (k: CupOpKind): outbox.OutboxEntry["kind"] => (k === "stat" ? "stat" : k === "clear" ? "clear" : "score");

// rawSend: sends the object VERBATIM on the Cup socket (credentials are added by the core transport, read and
// re-verified at that instant). socketReady: the Cup socket is open.
export function useCupOps(code: string, meId: string, rawSend: (o: any) => boolean, socketReady: () => boolean, meta?: CupOpsMeta) {
  const ocode = cupOutboxCode(code);
  const devRef = useRef(deviceId());
  const sendRef = useRef(rawSend); sendRef.current = rawSend;
  const readyRef = useRef(socketReady); readyRef.current = socketReady;
  const metaRef = useRef(meta); metaRef.current = meta;
  const [pendingList, setPending] = useState<outbox.OutboxEntry[]>([]);
  const [rejections, setRejections] = useState<outbox.OutboxEntry[]>([]);
  const [held, setHeld] = useState<(outbox.OutboxEntry & { hold: core.HoldReason })[]>([]);
  const [storageError, setStorageError] = useState(false);
  // Changes that could NOT be stored on this device but were sent live (awaiting the ack), and their refusals —
  // memory only, so a refused non-durable change is still shown (it used to vanish).
  const volatile = useRef(new Map<string, outbox.OutboxEntry>());
  const [volRejected, setVolRejected] = useState<outbox.OutboxEntry[]>([]);
  const ackWaiters = useRef(new Map<string, (d: any) => void>());
  const hidden = useRef(new Set<string>());   // originals resolved by an acked non-durable retry while storage is down
  // CUP3 — the latest rendered lists (for the ack snapshot and the storage-down fallback of ownedOp)
  const pendRef = useRef<outbox.OutboxEntry[]>([]);
  const listRef = useRef<outbox.OutboxEntry[]>([]);
  const volRejRef = useRef<outbox.OutboxEntry[]>([]);
  // Immediate local echo (cellKey -> latest intended value + its opId), so rapid taps accumulate from the last
  // intended value even before the outbox commit resolves. Rebuilt from the outbox after a reload.
  const [optimistic, setOptimistic] = useState<Record<string, Echo>>({});
  const optRef = useRef(optimistic); optRef.current = optimistic;
  const tickRef = useRef(0);   // local echo generation (an older commit never replaces a newer echo)

  // This Cup's screen owns its queue while open (the app-level flusher skips it).
  useEffect(() => core.markCupOpen(code), [code]);

  const refresh = useCallback(async () => {
    const id = core.cupIdentity(code), key = core.ctxKey(id);
    try {
      let all = await outbox.entriesFor(ocode);
      if (await core.requeueUpgrades(all)) all = await outbox.entriesFor(ocode);   // CUP3 — updated app: replay with a basis
      if (core.ctxKey(core.cupIdentity(code)) !== key) return undefined;   // identity changed during the read
      const mine = all.map(core.effective).filter((e): e is outbox.OutboxEntry => !!e && core.isMine(e, id) && !hidden.current.has(e.opId));
      const p: outbox.OutboxEntry[] = [], h: (outbox.OutboxEntry & { hold: core.HoldReason })[] = [], r: outbox.OutboxEntry[] = [];
      for (const e of mine) {
        if (e.rejected != null) { r.push(e); continue; }
        if (e.acked) continue;
        const why = core.holdReason(e, id);
        if (why === "credential-changed" || why === "account-seat") h.push({ ...e, hold: why }); else p.push(e);
      }
      p.sort((a, b) => a.savedAt - b.savedAt || a.seq - b.seq);
      setPending(p); setRejections(r); setHeld(h);
      return p;
    } catch { return undefined; }
  }, [ocode, code]);

  const replaying = useRef(false);
  const replay = useCallback(async () => {
    if (replaying.current || !readyRef.current()) return;
    replaying.current = true;
    try {
      const list = (await outbox.entriesFor(ocode)).filter((e) => !e.acked).sort((a, b) => a.savedAt - b.savedAt || a.seq - b.seq);
      // After the async read: every op is re-verified against the identity held RIGHT NOW, immediately before its
      // send. A held op is skipped (it waits for its own identity), never sent as someone else.
      for (const e of list) {
        if (!readyRef.current()) break;
        if (core.isUnsettled(e.opId)) continue;           // CUP3 — settled in memory (refused/acked), not resent
        if (core.holdReason(e, core.cupIdentity(code))) continue;
        if (!core.transmit(e, sendRef.current)) break;   // socket went away: the rest stay queued
      }
      // CUP3 — live-only changes still awaiting their ack (the socket dropped) are re-sent for this session, under
      // their own identity only (the server ledger makes a duplicate harmless).
      for (const e of volatile.current.values()) { if (!readyRef.current()) break; core.transmit(e, sendRef.current); }
    } catch { /* */ } finally { replaying.current = false; }
    refresh();
  }, [ocode, code, refresh]);

  // On mount / identity change (account switch, seat change, credential bound or rotated): restore THIS identity's
  // durable pending ops as the optimistic overlay and replay them if the socket is ready. Other identities' echoes
  // are dropped from the overlay — they stay in the outbox, held for their own identity.
  const identKey = core.ctxKey(core.cupIdentity(code)) + "|" + meId;
  useEffect(() => {
    let alive = true;
    setStorageError(false);   // CUP3 — a storage warning about the previous identity's change isn't this golfer's
    (async () => {
      const p = await refresh(); if (!alive || !p) return;
      const n: Record<string, Echo> = {};
      for (const e of p) n[outbox.cellKeyFor(e.kind === "clear" ? "score" : e.kind, e.player, e.hole, e.key, e.group)] = { value: e.kind === "clear" ? null : e.value, opId: e.opId, kind: e.kind as CupOpKind, who: whoOfEntry(e) };
      const idNow = core.cupIdentity(code);   // CUP3 — only THIS identity's live-only echoes
      for (const [id, e] of volatile.current) if (core.isMine(e, idNow)) n[outbox.cellKeyFor(e.kind === "clear" ? "score" : e.kind, e.player, e.hole, e.key, e.group)] = { value: e.kind === "clear" ? null : e.value, opId: id, kind: e.kind as CupOpKind, who: whoOfEntry(e) };
      setOptimistic(n);
      void replay();
    })();
    return () => { alive = false; };
  }, [refresh, replay, identKey]);
  // Other tabs / the background flusher changed the outbox.
  useEffect(() => core.onCupOps(() => { void refresh(); }), [refresh]);
  // [P9-INTEG] Requeued upgrade-required ops (possibly by the app-level flusher, after our mount replay) are replayed now.
  useEffect(() => core.onCupRequeued(() => { void replay(); }), [replay]);

  const argsFor = (op: CupOpInput, id: core.CupIdentity) => {
    const extra: Record<string, unknown> = {};
    if (op.expectedCourseId != null) extra.expectedCourseId = op.expectedCourseId;
    if (op.reason) extra.reason = op.reason;
    const m = metaRef.current;
    extra.ui = { cn: m?.cupName?.() || "", ml: m?.label?.(op.matchId) || "" };   // labels for the app-level indicator (never sent)
    const basis = Math.max(0, Number(m?.rev?.(op.matchId)) || 0);
    return { code: ocode, env: "cup", scorer: devRef.current, authId: core.authIdOf(id), ctx: core.ctxOf(id), kind: opKindOf(op.kind), player: op.slot, hole: op.hole, value: op.kind === "clear" ? null : op.value, key: op.key, group: op.matchId, basis, extra } as outbox.EnqueueArgs;
  };
  // Storage failed: send the change live (NOT durable) under the identity it was made under, if that is still the
  // identity held now. Returns the volatile entry when it went out.
  const sendVolatile = (args: outbox.EnqueueArgs, tick: number): outbox.OutboxEntry | null => {
    const nd: outbox.OutboxEntry = { opId: `${ocode}:nd:${Date.now().toString(36)}:${tick}:${Math.random().toString(36).slice(2, 7)}`, code: ocode, env: "cup", scorer: devRef.current, authId: args.authId, ctx: args.ctx, kind: args.kind, player: args.player, hole: args.hole, key: args.key, group: args.group, value: args.value, seq: 0, basis: args.basis, savedAt: Date.now(), extra: args.extra };
    if (!readyRef.current() || !core.transmit(nd, sendRef.current)) return null;
    volatile.current.set(nd.opId, nd);
    return nd;
  };
  const announce = (kind: "submit" | "retry" | "discard", outcome: core.CupOpOutcome) => {
    try { window.dispatchEvent(new CustomEvent("gs-cupop", { detail: { kind, outcome } })); } catch { /* */ }
    return outcome;
  };
  const waitAck = (opId: string, ms = 8000) => new Promise<any>((resolve) => {
    const t = setTimeout(() => { ackWaiters.current.delete(opId); resolve(null); }, ms);
    ackWaiters.current.set(opId, (d) => { clearTimeout(t); resolve(d); });
  });

  // Submit a change. Returns its explicit outcome (see CupOpOutcome), also announced as a "gs-cupop" event.
  const submit = useCallback(async (op: CupOpInput): Promise<core.CupOpOutcome> => announce("submit", await latest.current.submitInner(op)), []);
  const submitInner = async (op: CupOpInput): Promise<core.CupOpOutcome> => {
    const id0 = core.cupIdentity(code);                    // the context is captured HERE, at enqueue time
    const ck = cupCellKey(op.kind, op.matchId, op.slot, op.hole, op.key);
    const value = op.kind === "clear" ? null : op.value;
    const tick = ++tickRef.current;
    const who = whoOf(id0);
    setOptimistic((o) => ({ ...o, [ck]: { value, opId: "local:" + tick, kind: op.kind, who } }));
    const args = argsFor(op, id0);
    let e: outbox.OutboxEntry;
    try {
      e = await outbox.enqueueOp(args);
    } catch {
      // Not durable on this device — never presented as saved. Send live if possible; otherwise drop the echo.
      setStorageError(true);
      const nd = sendVolatile(args, tick);
      setOptimistic((o) => { if (o[ck]?.opId !== "local:" + tick) return o; const n = { ...o }; if (nd) n[ck] = { value, opId: nd.opId, kind: op.kind, who }; else delete n[ck]; return n; });
      return nd ? "failed-storage" : "failed-send";
    }
    setStorageError(false);
    core.notifyCupOps();
    // After the async storage step the identity is re-verified: an account / seat / credential change while the
    // transaction was open HOLDS the op for its own identity (no echo for the new identity, no send).
    const nowId = core.cupIdentity(code);
    const hold = core.holdReason(e, nowId);
    if (hold === "other-identity" || core.ctxKey(nowId) !== core.ctxKey(id0)) {
      setOptimistic((o) => { if (o[ck]?.opId !== "local:" + tick) return o; const n = { ...o }; delete n[ck]; return n; });
      refresh();
      return "held";
    }
    setOptimistic((o) => (o[ck]?.opId === "local:" + tick ? { ...o, [ck]: { value, opId: e.opId, kind: op.kind, who } } : o));
    let out: core.CupOpOutcome = "durable";
    if (!hold && readyRef.current() && core.transmit(e, sendRef.current)) out = "sent";
    refresh();
    return out;
  };

  // Server ack for an outbox op (reqId == opId). Returns true when it was one of ours.
  const onAck = useCallback(async (d: { reqId?: string; ok?: boolean; reason?: string; cur?: any; rev?: number }) => {
    const id = String(d.reqId || "");
    if (!id.startsWith(ocode + ":")) return false;
    const vol = volatile.current.get(id);
    if (vol) {
      volatile.current.delete(id);
      if (!d.ok) setVolRejected((l) => [...l, { ...vol, acked: true, rejected: String(d.reason || "rejected"), serverValue: d.cur }]);
    } else {
      // CUP3 — pass the op's snapshot so a refusal that can't be stored stays visible (and is retried to storage).
      const snap = pendRef.current.find((x) => x.opId === id) || (await outbox.getOp(id).catch(() => null)) || undefined;
      try { await core.settleAck(d, snap); } catch { /* */ }
    }
    const w = ackWaiters.current.get(id); if (w) { ackWaiters.current.delete(id); w(d); }
    // The echo for this exact op is no longer needed: on success the broadcast state carries the value; on a
    // refusal the cell falls back to the authoritative value (the rejected attempt stays visible in the banner).
    setOptimistic((o) => { const k = Object.keys(o).find((x) => o[x].opId === id); if (!k) return o; const n = { ...o }; delete n[k]; return n; });
    refresh();
    return true;
  }, [ocode, refresh]);

  // CUP3 — the op as STORED (or, while storage can't be read, as held in memory), re-validated against the identity
  // held NOW (read after the storage await). A stale callback captured under another account gets null.
  const ownedOp = async (e: outbox.OutboxEntry): Promise<{ e: outbox.OutboxEntry; id: core.CupIdentity } | null> => {
    let stored: outbox.OutboxEntry | null | undefined;
    if (e.opId.includes(":nd:")) stored = volRejRef.current.find((x) => x.opId === e.opId);
    else {
      try { stored = await outbox.getOp(e.opId); if (stored) stored = core.effective(stored); }
      catch { stored = core.unsettledEntry(e.opId) || listRef.current.find((x) => x.opId === e.opId); }
    }
    const id = core.cupIdentity(code);
    if (!stored || stored.code !== ocode || !core.isMine(stored, id)) return null;
    return { e: stored, id };
  };
  const discard = useCallback(async (e: outbox.OutboxEntry): Promise<boolean> => {
    const own = await latest.current.ownedOp(e);
    if (!own) { announce("discard", "identity-mismatch"); return false; }
    if (e.opId.includes(":nd:")) { setVolRejected((l) => l.filter((x) => x.opId !== e.opId)); return true; }
    hidden.current.add(e.opId);
    await core.forgetOp(e.opId); refresh();
    return true;
  }, [refresh]);

  // Retry a refused (or held) op as a NEW op under the identity held NOW (an explicit action by this golfer).
  // The original is removed only in the SAME transaction that makes the replacement durable, or — when storage is
  // unavailable — only after the live replacement is authoritatively acknowledged. Otherwise it is kept.
  const retry = useCallback(async (e: outbox.OutboxEntry, patch?: { reason?: string; expectedCourseId?: string | null }): Promise<core.CupOpOutcome> => announce("retry", await latest.current.retryInner(e, patch)), []);
  const retryInner = async (e0: outbox.OutboxEntry, patch?: { reason?: string; expectedCourseId?: string | null }): Promise<core.CupOpOutcome> => {
    // CUP3 — never trust the caller's copy: re-read the original and re-validate it is the current golfer's.
    const own = await ownedOp(e0);
    if (!own) return "identity-mismatch";
    const e = own.e, id0 = own.id;
    const x: any = { ...(e.extra || {}), ...(patch || {}) }; delete x.unsaved;
    const op: CupOpInput = { kind: (e.kind === "clear" ? "clear" : e.kind) as CupOpKind, matchId: String(e.group), slot: e.player, hole: e.hole, key: e.key as any, value: e.value, expectedCourseId: x.expectedCourseId, reason: x.reason };
    const args = argsFor(op, id0);
    const ck = cupCellKey(op.kind, op.matchId, op.slot, op.hole, op.key);
    const tick = ++tickRef.current;
    if (e.opId.includes(":nd:")) {   // a refused non-durable change: there's no stored original to replace
      try { const ne = await outbox.enqueueOp(args); setVolRejected((l) => l.filter((r) => r.opId !== e.opId)); return finishDurable(ne, id0, ck, op); }
      catch { const nd = sendVolatile(args, tick); if (!nd) return "failed-send"; setVolRejected((l) => l.filter((r) => r.opId !== e.opId)); return "failed-storage"; }
    }
    let ne: outbox.OutboxEntry;
    try {
      ne = await outbox.replaceOp(e.opId, args);
      if (core.isUnsettled(e.opId)) await core.forgetOp(e.opId);   // CUP3 — the in-memory refusal is resolved too
    } catch {
      setStorageError(true);
      const nd = sendVolatile(args, tick);
      if (!nd) { refresh(); return "failed-send"; }                // original refusal kept, untouched
      setOptimistic((o) => ({ ...o, [ck]: { value: args.value, opId: nd.opId, kind: op.kind, who: whoOf(id0) } }));
      const d = await waitAck(nd.opId);
      if (d && d.ok) {
        hidden.current.add(e.opId);                                  // authoritatively saved: the original is resolved
        await core.forgetOp(e.opId);                                 // CUP3 — a deletion intent is kept if storage is still down
        refresh(); return "acked";
      }
      refresh();
      return d ? "rejected" : "failed-storage";                    // original refusal kept
    }
    setStorageError(false);
    return finishDurable(ne, id0, ck, op);
  };
  const finishDurable = (ne: outbox.OutboxEntry, id0: core.CupIdentity, ck: string, op: CupOpInput): core.CupOpOutcome => {
    core.notifyCupOps();
    const nowId = core.cupIdentity(code);
    if (core.ctxKey(nowId) !== core.ctxKey(id0) || core.holdReason(ne, nowId) === "other-identity") { refresh(); return "held"; }
    setOptimistic((o) => ({ ...o, [ck]: { value: op.kind === "clear" ? null : op.value, opId: ne.opId, kind: op.kind, who: whoOf(id0) } }));
    const out: core.CupOpOutcome = !core.holdReason(ne, nowId) && readyRef.current() && core.transmit(ne, sendRef.current) ? "sent" : "durable";
    refresh();
    return out;
  };

  const latest = useRef({ submitInner, retryInner, ownedOp }); latest.current = { submitInner, retryInner, ownedOp };

  // Display helpers -------------------------------------------------------------------------------------------
  // CUP3 — everything shown is filtered by the identity held NOW (read at render): durable lists, in-memory echoes,
  // live-only sends and their refusals, and refusals that are only in memory (storage failed).
  const idNow = core.cupIdentity(code), whoNow = whoOf(idNow);
  const mineNow = (e: outbox.OutboxEntry) => core.isMine(e, idNow) && !hidden.current.has(e.opId);
  const optNow = (ck: string): Echo | undefined => { const o = optRef.current[ck]; return o && o.who === whoNow ? o : undefined; };
  const scoreAt = (matchId: string, slot: string, hole: number, server: number | null): number | null => {
    const o = optNow(cupCellKey("score", matchId, slot, hole));
    return o ? o.value : server;
  };
  const statCellAt = (matchId: string, pid: string, hole: number, server: any): any => {
    const c = { ...(server || {}) };
    const f = optNow(cupCellKey("stat", matchId, pid, hole, "fir"));
    if (f) applyFirWire(c, validFirWire(f.value) ? f.value : null);
    const p = optNow(cupCellKey("stat", matchId, pid, hole, "putts"));
    if (p) { if (p.value == null) delete c.putts; else c.putts = p.value; }
    return c;
  };
  const volNow = [...volatile.current.values()].filter(mineNow);
  const pendNow = pendingList.filter((e) => mineNow(e) && !core.isUnsettled(e.opId));
  const seen = new Set<string>();
  const allRejections = [...rejections, ...volRejected, ...core.unsettledRejections(ocode)].filter((e) => mineNow(e) && !seen.has(e.opId) && !!seen.add(e.opId));
  const heldNow = held.filter(mineNow);
  pendRef.current = [...pendNow, ...volNow];
  listRef.current = [...pendNow, ...allRejections, ...heldNow];
  volRejRef.current = volRejected;
  const cellState = (kind: CupOpKind, matchId: string, slot: string, hole: number, key: string | undefined, hasValue: boolean): CupCellState => {
    const ck = cupCellKey(kind, matchId, slot, hole, key);
    const m = (e: outbox.OutboxEntry) => outbox.cellKeyFor(e.kind, e.player, e.hole, e.key, e.group) === ck;
    if (allRejections.some(m) || heldNow.some(m)) return "rejected";
    const o = optNow(ck);
    // CUP3 — a live-only change awaiting its ack is "unsaved" (never "confirmed"); any echo not yet acknowledged
    // (stored or just made) is pending.
    if (o && o.opId.includes(":nd:")) return "unsaved";
    if (pendNow.some(m) || o) return "pending";
    return hasValue ? "confirmed" : "empty";
  };
  const optimisticNow: Record<string, Echo> = {};
  for (const k of Object.keys(optimistic)) if (optimistic[k].who === whoNow) optimisticNow[k] = optimistic[k];
  return { submit, onAck, replay, refresh, discard, retry, pendingList: [...pendNow, ...volNow], volatileList: volNow,
    rejections: [...allRejections, ...heldNow.map((h) => ({ ...h, rejected: "held-" + h.hold }))], held: heldNow, storageError,
    durable: outbox.durable() && volNow.length === 0, scoreAt, statCellAt, cellState, optimistic: optimisticNow };
}
