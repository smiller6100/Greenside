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
import { useCallback, useEffect, useRef, useState } from "react";
import * as outbox from "./outbox";
import { applyFirWire, validFirWire } from "./fairway";

export type CupOpKind = "score" | "clear" | "stat";
export type CupCellState = "empty" | "confirmed" | "pending" | "rejected";
export interface CupOpInput { kind: CupOpKind; matchId: string; slot: string; hole: number; key?: "putts" | "fir"; value: any; expectedCourseId?: string | null; reason?: string }

function deviceId(): string {
  try { let d = localStorage.getItem("gs:deviceId"); if (!d) { d = (crypto?.randomUUID?.() || `${Date.now()}.${Math.random().toString(36).slice(2)}`); localStorage.setItem("gs:deviceId", d); } return d; }
  catch { return "dev-ephemeral"; }
}
const acctOrGuest = () => { try { return (JSON.parse(localStorage.getItem("gs:account") || "null")?.id) || "guest"; } catch { return "guest"; } };
export const cupAuthId = (meId: string) => `${acctOrGuest()}:${meId || "-"}`;
export const cupOutboxCode = (code: string) => outbox.CUP_PREFIX + code;
const okind = (k: CupOpKind) => (k === "clear" ? "score" : k);
export const cupCellKey = (kind: CupOpKind, matchId: string, slot: string, hole: number, key?: string) => outbox.cellKeyFor(okind(kind), slot, hole, key, matchId);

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
    default: return "The Cup didn't accept this change.";
  }
}

// Wire message for one outbox entry (the same message on first send and on every replay).
function wire(e: outbox.OutboxEntry): any {
  const x: any = e.extra || {};
  const base = { reqId: e.opId, opId: e.opId, scorer: e.scorer, seq: e.seq, matchId: e.group, hole: e.hole,
    ...(x.expectedCourseId != null ? { expectedCourseId: x.expectedCourseId } : {}), ...(x.reason ? { reason: x.reason } : {}) };
  if (e.kind === "stat") return { type: "stat", ...base, playerId: e.player, key: e.key, value: e.value };
  return { type: "score", ...base, slot: e.player, value: e.kind === "clear" ? null : e.value };
}

export function useCupOps(code: string, meId: string, rawSend: (o: any) => boolean, canReplay: () => boolean) {
  const ocode = cupOutboxCode(code);
  const devRef = useRef(deviceId());
  const meRef = useRef(meId); meRef.current = meId;
  const sendRef = useRef(rawSend); sendRef.current = rawSend;
  const canRef = useRef(canReplay); canRef.current = canReplay;
  const [pendingList, setPending] = useState<outbox.OutboxEntry[]>([]);
  const [rejections, setRejections] = useState<outbox.OutboxEntry[]>([]);
  const [storageError, setStorageError] = useState(false);
  // Immediate local echo (cellKey -> latest intended value + its opId), so rapid taps accumulate from the last
  // intended value even before the outbox commit resolves. Rebuilt from the outbox after a reload.
  const [optimistic, setOptimistic] = useState<Record<string, { value: any; opId: string; kind: CupOpKind }>>({});
  const optRef = useRef(optimistic); optRef.current = optimistic;
  const tickRef = useRef(0);   // local echo generation (an older commit never replaces a newer echo)

  const refresh = useCallback(async () => {
    const who = cupAuthId(meRef.current);
    try {
      const [p, r] = await Promise.all([outbox.pending(ocode, who), outbox.rejections(ocode, who)]);
      if (cupAuthId(meRef.current) !== who) return;
      setPending(p); setRejections(r);
      return p;
    } catch { return undefined; }
  }, [ocode]);

  const replaying = useRef(false);
  const replay = useCallback(async () => {
    if (replaying.current || !canRef.current()) return;
    replaying.current = true;
    try {
      const who = cupAuthId(meRef.current);
      const list = await outbox.pending(ocode, who);
      for (const e of list) {
        if (e.authId !== who || cupAuthId(meRef.current) !== who || !canRef.current()) break;
        if (!sendRef.current(wire(e))) break;     // socket went away: the rest stay queued
      }
    } catch { /* */ } finally { replaying.current = false; }
    refresh();
  }, [ocode, refresh]);

  // On mount / identity change (account switch, seat change): restore THIS identity's durable pending ops as the
  // optimistic overlay (refresh while pending) and replay them if the socket is already ready. Another identity's
  // echoes are dropped from the overlay — they stay in the outbox, never replayed as someone else.
  const authKey = cupAuthId(meId);
  useEffect(() => {
    let alive = true;
    (async () => {
      const p = await refresh(); if (!alive || !p) return;
      const n: Record<string, { value: any; opId: string; kind: CupOpKind }> = {};
      for (const e of p) n[outbox.cellKeyFor(okind(e.kind as CupOpKind), e.player, e.hole, e.key, e.group)] = { value: e.kind === "clear" ? null : e.value, opId: e.opId, kind: e.kind as CupOpKind };
      setOptimistic(n);
      void replay();
    })();
    return () => { alive = false; };
  }, [refresh, replay, authKey]);

  const submit = useCallback(async (op: CupOpInput) => {
    const ck = cupCellKey(op.kind, op.matchId, op.slot, op.hole, op.key);
    const value = op.kind === "clear" ? null : op.value;
    const tick = ++tickRef.current;
    setOptimistic((o) => ({ ...o, [ck]: { value, opId: "local:" + tick, kind: op.kind } }));
    const extra: Record<string, unknown> = {};
    if (op.expectedCourseId != null) extra.expectedCourseId = op.expectedCourseId;
    if (op.reason) extra.reason = op.reason;
    try {
      const e = await outbox.enqueueOp({ code: ocode, env: "cup", scorer: devRef.current, authId: cupAuthId(meRef.current), kind: okind(op.kind) === "stat" ? "stat" : op.kind === "clear" ? "clear" : "score", player: op.slot, hole: op.hole, value, key: op.key, group: op.matchId, basis: 0, extra });
      setStorageError(false);
      setOptimistic((o) => (o[ck]?.opId === "local:" + tick ? { ...o, [ck]: { value, opId: e.opId, kind: op.kind } } : o));
      if (canRef.current()) sendRef.current(wire(e));
    } catch {
      // Not durable on this device — never presented as saved. Try to send live; if that fails too, the echo is
      // dropped and the editor shows the failure.
      setStorageError(true);
      const ndId = `${ocode}:nd:${Date.now()}:${tick}`;
      const live = canRef.current() && sendRef.current(wire({ opId: ndId, code: ocode, env: "cup", scorer: "", authId: "", kind: okind(op.kind) === "stat" ? "stat" : op.kind === "clear" ? "clear" : "score", player: op.slot, hole: op.hole, key: op.key, group: op.matchId, value, seq: 0, basis: 0, savedAt: Date.now(), extra } as outbox.OutboxEntry));
      setOptimistic((o) => { if (o[ck]?.opId !== "local:" + tick) return o; const n = { ...o }; if (live) n[ck] = { value, opId: ndId, kind: op.kind }; else delete n[ck]; return n; });
    }
    refresh();
  }, [ocode, refresh]);

  // Server ack for an outbox op (reqId == opId). Returns true when it was one of ours.
  const onAck = useCallback(async (d: { reqId?: string; ok?: boolean; reason?: string }) => {
    const id = String(d.reqId || "");
    if (!id.startsWith(ocode + ":")) return false;
    try {
      if (d.ok) await outbox.markAcked(id); else await outbox.markRejected(id, String(d.reason || "rejected"));
    } catch { /* */ }
    // The echo for this exact op is no longer needed: on success the broadcast state carries the value; on a
    // refusal the cell falls back to the authoritative value (the rejected attempt stays visible in the banner).
    setOptimistic((o) => { const k = Object.keys(o).find((x) => o[x].opId === id); if (!k) return o; const n = { ...o }; delete n[k]; return n; });
    refresh();
    return true;
  }, [ocode, refresh]);

  const discard = useCallback(async (e: outbox.OutboxEntry) => { await outbox.discardRejected(e.opId); refresh(); }, [refresh]);
  // Retry a refused op as a NEW op (new opId); the refused record is dropped only once the new one is durable.
  const retry = useCallback(async (e: outbox.OutboxEntry, patch?: { reason?: string; expectedCourseId?: string | null }) => {
    const x: any = { ...(e.extra || {}), ...(patch || {}) };
    await submit({ kind: e.kind as CupOpKind, matchId: String(e.group), slot: e.player, hole: e.hole, key: e.key as any, value: e.value, expectedCourseId: x.expectedCourseId, reason: x.reason });
    await outbox.discardRejected(e.opId); refresh();
  }, [submit, refresh]);

  // Display helpers -------------------------------------------------------------------------------------------
  const scoreAt = (matchId: string, slot: string, hole: number, server: number | null): number | null => {
    const o = optRef.current[cupCellKey("score", matchId, slot, hole)];
    return o ? o.value : server;
  };
  const statCellAt = (matchId: string, pid: string, hole: number, server: any): any => {
    const c = { ...(server || {}) };
    const f = optRef.current[cupCellKey("stat", matchId, pid, hole, "fir")];
    if (f) applyFirWire(c, validFirWire(f.value) ? f.value : null);
    const p = optRef.current[cupCellKey("stat", matchId, pid, hole, "putts")];
    if (p) { if (p.value == null) delete c.putts; else c.putts = p.value; }
    return c;
  };
  const cellState = (kind: CupOpKind, matchId: string, slot: string, hole: number, key: string | undefined, hasValue: boolean): CupCellState => {
    const ck = cupCellKey(kind, matchId, slot, hole, key);
    const m = (e: outbox.OutboxEntry) => outbox.cellKeyFor(e.kind, e.player, e.hole, e.key, e.group) === ck;
    if (rejections.some(m)) return "rejected";
    if (pendingList.some(m) || Object.keys(optimistic).some((k) => k === ck && optimistic[k].opId.startsWith("local:"))) return "pending";
    return hasValue ? "confirmed" : "empty";
  };
  return { submit, onAck, replay, refresh, discard, retry, pendingList, rejections, storageError, durable: outbox.durable(), scoreAt, statCellAt, cellState, optimistic };
}
