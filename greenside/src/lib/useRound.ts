import { useEffect, useRef, useState, useCallback } from "react";
import type { RoundState } from "./golf";
import * as outbox from "./outbox";
import { applyFirWire, validFirWire } from "./fairway";
import { DeltaTracker } from "./roundDelta"; // WS-DELTA
import { sbxKnown, sbxTicket, sbxMint, sbxHeaders } from "./sandboxPass"; // P12R §3 / P12R3
import { getAccount } from "./account";
import { loadPicks, savePicks, overlayPicks, settlePicks, pickMessage, wolfIntent, bbbIntent, pressIntent, type PickIntent, type PickMap } from "./pickQueue";
/** localhost / 127.x / [::1]: a locally served copy of the app (never the live site). */
export const isLoopbackHost = (hostname: string): boolean => /^(localhost|127(\.\d{1,3}){3}|\[?::1\]?)$/i.test(String(hostname || ""));

// A stable per-device authorship id for deterministic conflict resolution (two devices on one hole are
// distinct authors). Separate from the authorization identity (account+player), which scopes replay.
function deviceId(): string {
  try { let d = localStorage.getItem("gs:deviceId"); if (!d) { d = (crypto?.randomUUID?.() || `${Date.now()}.${Math.random().toString(36).slice(2)}`); localStorage.setItem("gs:deviceId", d); } return d; }
  catch { return "dev-ephemeral"; }
}

export type SyncInfo = { pending: number; pendingList: outbox.OutboxEntry[]; conflicts: outbox.OutboxEntry[]; rejections: outbox.OutboxEntry[]; storageError: boolean; durable: boolean; /** side-game picks (wolf, BBB, press) made on this phone that the round has not shown back yet */ picks?: number };
export type CellStatus = "empty" | "pending" | "confirmed" | "conflict" | "rejected";

// Package B B-1/C06 — cache the last round state SCOPED BY IDENTITY (gs:rstate:<code>:<authId>) so an offline
// reload renders the round WITHOUT exposing another account's cached round data after a switch. The durable
// outbox's pending ops are overlaid so unsynced offline scores show.
const HELD_REPORT_DELAY_MS = 1500; // FINAL §J: a held score is reported to the round only if it is still held after this long
const RSTATE = (code: string, authId: string) => `gs:rstate:${code}:${authId}`;
function loadCachedState(code: string, authId: string): RoundState | null { try { return JSON.parse(localStorage.getItem(RSTATE(code, authId)) || "null"); } catch { return null; } }
const guestAuthId = () => `${(() => { try { return (JSON.parse(localStorage.getItem("gs:account") || "null")?.id) || "guest"; } catch { return "guest"; } })()}`;

export function useRound(code: string, me?: string | null, adminToken?: string) {
  const [connected, setConnected] = useState(false);
  // Package B B-1 — durable scoring sync state for the subtle on-screen indicator + recovery UI.
  const [syncInfo, setSyncInfo] = useState<SyncInfo>({ pending: 0, pendingList: [], conflicts: [], rejections: [], storageError: false, durable: outbox.durable() });
  const devRef = useRef<string>(deviceId());
  // D03 / Obligation 2 — "authorized-ready" is bound to the EXACT socket, identity and session generation it
  // became ready for; it is null until the server's `identified` ack and is re-checked (never just truthy)
  // before any send/replay/recovery, so a reconnect, account switch or session bump invalidates it.
  const readyRef = useRef<{ sock: WebSocket; authId: string; gen: number; verified: boolean } | null>(null);
  // Fix D — the identity + session that INITIATED the current identify request, captured at send time. The
  // server's `identified` response is accepted only if it still matches this (same pid, same session, same
  // identity), so a delayed response, a logout/relogin, an account switch or a credential rotation that
  // happened after we asked can never be mistaken for readiness of the NEW identity.
  const identifyReqRef = useRef<{ sock: WebSocket; pid: string; authId: string; gen: number; rid: number } | null>(null);
  const identifyNonceRef = useRef(0);               // 2D — correlation nonce for identify requests
  const managedRef = useRef(false);                 // 2D — is this a managed (outing) round? (verification required to score)
  const sessionGen = () => { try { return parseInt(localStorage.getItem("gs:sessionGen") || "0", 10) || 0; } catch { return 0; } };
  // 2D — authorization-ready contract: ready requires the matched `identified` on the current socket/identity/
  // session AND, for a MANAGED round, server-VERIFIED identity. A casual guest needs no verification; a managed
  // participant whose verification FAILED is NOT treated as ready (ops stay queued until their claim resolves),
  // never spamming the server with forbidden writes.
  const isReady = (sock: WebSocket | null) => { const r = readyRef.current; return !!(r && sock && r.sock === sock && sock.readyState === 1 && r.authId === authIdOf() && r.gen === sessionGen() && (!managedRef.current || r.verified)); };
  const meRef = useRef(me); meRef.current = me;
  // The authorization identity a score is made under; replay is scoped to it so a pending op is never
  // replayed under a different identity after an account switch / logout / credential rotation.
  const authIdOf = () => `${guestAuthId()}:${meRef.current || ""}`;
  // Side-game picks kept on the device until the round shows them (src/lib/pickQueue.ts): laid over the cached state
  // too, so a round reopened with no signal still shows what the golfer tapped.
  const picksRef = useRef<PickMap>(loadPicks(typeof localStorage === "undefined" ? null : localStorage, code));
  const pickSentRef = useRef<{ sock: WebSocket | null; at: Record<string, number> }>({ sock: null, at: {} });
  const [state, setState] = useState<RoundState | null>(() => overlayPicks(loadCachedState(code, `${guestAuthId()}:${me || ""}`), picksRef.current));
  const stateRef = useRef<RoundState | null>(state); stateRef.current = state;
  const storageErrRef = useRef(false);
  const serverBaseRef = useRef<any>(null);   // Fix E — the last authoritative server state (base, before optimistic overlay)
  // 2E — automatic bounded retry/backoff for transiently-deferred ops, so the golfer never has to reconnect
  // or manage sync by hand. Reset on any successful ack; cleared on disconnect (reconnect replays anyway).
  const retryRef = useRef<{ attempts: number; timer: ReturnType<typeof setTimeout> | null }>({ attempts: 0, timer: null });
  // Ack watchdog bookkeeping: how many score changes are waiting, since when, and when the round last answered one.
  const pendingNRef = useRef(0), pendingSinceRef = useRef(0), lastAckRef = useRef(0);
  const refreshSync = async () => {
    const who = authIdOf(), g = sessionGen();   // 2E — never apply a stale async read after an identity/session change
    try { const [pendingList, conflicts, rejections] = await Promise.all([outbox.pending(code, who), outbox.conflicts(code, who), outbox.rejections(code, who)]); if (authIdOf() !== who || sessionGen() !== g) return; if (pendingList.length && !pendingNRef.current) pendingSinceRef.current = Date.now(); pendingNRef.current = pendingList.length; setSyncInfo({ pending: pendingList.length, pendingList, conflicts, rejections, storageError: storageErrRef.current, durable: outbox.durable(), picks: Object.keys(picksRef.current).length }); }
    catch { /* */ }
  };
  // The basis for a new edit is the AUTHORITATIVE server revision last observed for that cell (from broadcast
  // state.cellMeta), so an incoming broadcast updates it (B1-C04). 0 until the cell has a server revision.
  const cellBasis = (kind: string, player: string, hole: number, key?: string, group?: string): number => {
    try { const ck = outbox.cellKeyFor(kind, player, hole, key, group); return Number((stateRef.current as any)?.cellMeta?.[ck]?.rev) || 0; } catch { return 0; }
  };
  // Correction 3 — the AUTHORITATIVE revision THIS device's own op produced for a cell, taken from the
  // applied/dup opAck (which carries the resulting {cellKey, rev}). Unlike cellBasis (which drifts upward as
  // OTHER devices edit the cell), this is a snapshot of the revision our originating op created, so undo can be
  // bound to the op it is actually undoing — never to a newer authoritative edit that landed since.
  const ackedRevRef = useRef<Record<string, number>>({});
  const cellAckedRev = (kind: string, player: string, hole: number, key?: string, group?: string): number => {
    try { const ck = outbox.cellKeyFor(kind, player, hole, key, group); return Number(ackedRevRef.current[ck]) || 0; } catch { return 0; }
  };
  const [missing, setMissing] = useState(false);
  // The server refused a self-join (a club-run outing whose groups come from registration, or a foursome that does
  // not exist). The golfer was added on this screen only; the refusal takes them off again and says why.
  const [joinRefused, setJoinRefused] = useState<{ reason: string; n: number } | null>(null);
  const [testOnly, setTestOnly] = useState(false); // GAP-4a: refused as a GS2 Test Golf Club round (testers only)
  const [positions, setPositions] = useState<Record<string, { lat: number; lng: number; acc?: number; ts: number }>>({});
  const wsRef = useRef<WebSocket | null>(null);
  // Latest identity, read inside onopen so a reconnect re-identifies with current values.
  const tokRef = useRef(adminToken); tokRef.current = adminToken;
  // F1 — GPS session key, issued at player creation and scoped by round AND player. Reloaded when the
  // claimed player changes; replayed on reconnect so this device stays the verified owner.
  const skRef = useRef<string>("");
  const loadSk = (pid?: string | null) => { try { skRef.current = pid ? (localStorage.getItem(`gs:sk:${code}:${pid}`) || "") : ""; } catch { skRef.current = ""; } };
  loadSk(meRef.current);
  // F2 / consent lifecycle. genRef: current server generation (0 = not sharing). wantRef: the user's
  // intent — so a reconnect reconciles and NEVER silently re-enables after a withdrawal. pendingStopRef:
  // a withdrawal that must be delivered once connectivity returns.
  const genRef = useRef<number>(0);
  const wantRef = useRef<boolean>(false);
  const pendingStopRef = useRef<boolean>(false);
  // Durable withdrawal intent: the pid whose consent withdrawal has been requested but NOT yet
  // acknowledged by the server. Persisted per round+player so a reload or dropped connection cannot
  // lose it, and retried until a matching clearAck arrives. stopGenRef binds the clear to the
  // generation being withdrawn so a rapid re-enable supersedes a stale clear.
  // Each withdrawal and each enable carries a unique operation id so acks match the EXACT operation, not
  // just the player — a delayed ack from an earlier withdrawal can never clear a newer pending one.
  const stopPidRef = useRef<string>("");
  const stopOpRef = useRef<string>("");
  const stopGenRef = useRef<number>(0);
  const shareOpRef = useRef<string>("");
  const stopTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const newOp = () => { try { return crypto.randomUUID(); } catch { return `${Date.now()}.${Math.random().toString(36).slice(2)}`; } };
  const persistStop = (pid: string, op: string) => { try { if (op) localStorage.setItem(`gs:stop:${code}:${pid}`, op); else localStorage.removeItem(`gs:stop:${code}:${pid}`); } catch { /* */ } };
  // Restore an unacknowledged withdrawal (with its operation id) across reloads — privacy-first: never
  // resume sharing on reload.
  try { const mp = me || null; if (mp) { const sop = localStorage.getItem(`gs:stop:${code}:${mp}`); if (sop) { stopPidRef.current = mp; stopOpRef.current = sop; pendingStopRef.current = true; wantRef.current = false; } } } catch { /* */ }
  const [shareStatus, setShareStatus] = useState<"off" | "pending" | "active" | "error">("off");
  const identify = (sock: WebSocket) => {
    const rid = ++identifyNonceRef.current;   // 2D — correlate the response to THIS request
    identifyReqRef.current = { sock, pid: meRef.current || "", authId: authIdOf(), gen: sessionGen(), rid };   // Fix D — bind the request
    try { sock.send(JSON.stringify({ type: "identify", pid: meRef.current || "", token: tokRef.current || "", sk: skRef.current || "", rid, dev: devRef.current })); } catch { /* */ } // LGCID: device id ties this install to its seat
    // Coordinator-gated first-claim: if this device created/owns the round (holds the admin token) and
    // has a claimed identity but no GPS credential yet (its seeded roster id was never minted), ask the
    // server to issue one. The server verifies the token and mints once; a tokenless device can't.
    try { if (tokRef.current && meRef.current && !skRef.current) sock.send(JSON.stringify({ type: "claim", id: meRef.current, token: tokRef.current })); } catch { /* */ }
    // Reconcile sharing on (re)connect: resume an active session with a fresh generation, or deliver a
    // withdrawal that happened while offline. Never auto-enable if the user has not asked to share.
    try {
      if (wantRef.current && meRef.current) { if (!shareOpRef.current) shareOpRef.current = newOp(); sock.send(JSON.stringify({ type: "shareStart", id: meRef.current, op: shareOpRef.current })); }
      else if (stopPidRef.current) { if (!stopOpRef.current) stopOpRef.current = newOp(); sock.send(JSON.stringify({ type: "posClear", id: stopPidRef.current, gen: stopGenRef.current, op: stopOpRef.current })); scheduleStopRetry(); }
    } catch { /* */ }
  };
  // Retry an outstanding withdrawal until the server acknowledges THAT operation (clearAck with a
  // matching op). Cleared by the ack handler and by a re-enable. Runs only while a stop is pending.
  const scheduleStopRetry = () => {
    if (stopTimerRef.current) return;
    stopTimerRef.current = setInterval(() => {
      if (!stopPidRef.current) { if (stopTimerRef.current) { clearInterval(stopTimerRef.current); stopTimerRef.current = null; } return; }
      const s = wsRef.current; if (s && s.readyState === 1) { try { s.send(JSON.stringify({ type: "posClear", id: stopPidRef.current, gen: stopGenRef.current, op: stopOpRef.current })); } catch { /* */ } }
    }, 3000);
  };

  useEffect(() => {
    let alive = true;
    let retry: ReturnType<typeof setTimeout>;

    // Try the current host first; if the socket can't connect (e.g. the custom domain
    // is briefly not carrying WebSockets after a deploy), fall back to the worker's
    // always-on address so the round never hangs on "Connecting…".
    const FALLBACK_HOST = "greenside.smiller6100.workers.dev";
    // A copy of the app served from this machine (development, the test suites) is not the live site and never
    // reaches for it: the fallback exists for the public domain only.
    const hosts = location.host === FALLBACK_HOST || isLoopbackHost(location.hostname) ? [location.host] : [location.host, FALLBACK_HOST];
    let hostIdx = 0;
    let fails = 0;
    let opened = false, probed = false;   // LOAD9 — the one-time existence check for a server without 4404

    // P12R3 — a test-course round's socket opens with a single-use ticket minted for the signed-in account. The account
    // it was opened for is remembered so a sign-out / switch on this device closes it at once (see onAcct below).
    let sbxAcct: string | null = null;
    // Refused for good: stop, show "Round not found", and drop every copy of this test round's state kept on the device.
    const gone = () => { alive = false; clearTimeout(retry); setConnected(false); setTestOnly(true); setMissing(true); try { for (let i = localStorage.length - 1; i >= 0; i--) { const key = localStorage.key(i); if (key && key.startsWith(`gs:rstate:${code}:`)) localStorage.removeItem(key); } } catch { /* */ } };
    // LOAD9 — connect() is SYNCHRONOUS for an ordinary round: the socket is created in the same task as the mount, with
    // no request of any kind in front of it. Only a round this device already knows (for the signed-in account) to be
    // a test-course round asks for its ticket first, because that socket cannot open without one.
    const connect = () => {
      if (!sbxKnown(code)) { sbxAcct = null; openSocket(""); return; }
      void sbxTicket(code).then((t) => {
        if (!alive) return;
        if (t === "denied") { gone(); return; }                      // this account may not open the round
        if (t === "error") { retry = setTimeout(connect, 1500); return; } // offline: try again
        sbxAcct = t.acct; openSocket(`&sbt=${encodeURIComponent(t.ticket)}`);
      });
    };
    const openSocket = (sbq: string) => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      // WS-DELTA — opt in to versioned delta frames; a server that doesn't know the flag ignores it and keeps
      // sending full state, which this client still handles. One tracker per socket: a reconnect starts over
      // from the snapshot the server sends on connect.
      const sock = new WebSocket(`${proto}://${hosts[hostIdx]}/api/round/${code}/connect?caps=delta${sbq}`);
      const tracker = new DeltaTracker();
      wsRef.current = sock;
      // B1-C05/D03 — identify (authenticate) on open; the outbox is replayed ONLY after the server's positive
      // `identified` ack, never on the pre-auth initial state broadcast.
      sock.onopen = () => { if (alive) { opened = true; fails = 0; setConnected(true); readyRef.current = null; identify(sock); flushPicks(); } };
      sock.onmessage = (e) => {
        try {
          const d = JSON.parse(e.data);
          if (d.type === "identified") {
            // Fix D — accept readiness only if this response matches the identify request we actually sent on
            // THIS socket and that identity/session is still current; a mismatched or stale response is ignored.
            const req = identifyReqRef.current;
            if (req && req.sock === sock && d.rid === req.rid && String(d.pid || "") === req.pid && authIdOf() === req.authId && sessionGen() === req.gen) {
              readyRef.current = { sock, authId: authIdOf(), gen: sessionGen(), verified: !!d.verified };
              replayOutbox(sock);
              reportRef.current = null; reportSyncRef.current(true); // WS-LG (at once: scores held while offline are announced before they are acknowledged)
            }
          }
          else if (d.type === "state") {
            reconcile(tracker.onState(d));                         // B1-C07 — base + pending overlay (no erase)
          }
          // WS-DELTA — a delta applies to the last AUTHORITATIVE base (never the optimistic overlay), then goes
          // through the same reconcile as a full state. A sequence gap asks the server for a snapshot.
          else if (d.type === "delta") {
            const r = tracker.onDelta(serverBaseRef.current, d);
            if (r.resync) { try { sock.send(JSON.stringify({ type: "snapshot" })); } catch { /* */ } }
            if (r.state) reconcile(r.state);
          }
          else if (d.type === "joinRefused") {
            const mine = meRef.current;
            if (mine) setState((st) => (st && st.players.some((p) => p.id === mine && !(p as any).gid) ? { ...st, players: st.players.filter((p) => p.id !== mine) } : st));
            setJoinRefused((x) => ({ reason: String(d.reason || ""), n: (x ? x.n : 0) + 1 }));
          }
          else if (d.type === "session" && d.sk && d.pid) { try { localStorage.setItem(`gs:sk:${code}:${d.pid}`, d.sk); } catch { /* */ } if (d.pid === meRef.current) { skRef.current = d.sk; const s = wsRef.current; if (s && s.readyState === 1) identify(s); } }
          else if (d.type === "shareAck" && d.id) {
            // Bind to the current player AND the current enable operation — a stale shareAck for a
            // superseded enable never flips the UI to "active".
            if (d.id === meRef.current && (d.op == null || d.op === shareOpRef.current)) { genRef.current = Number(d.gen) || 0; if (wantRef.current) setShareStatus("active"); }
          }
          else if (d.type === "clearAck" && d.id) {
            // Durable withdrawal confirmed. Bind to the player AND the exact operation we withdrew: a
            // delayed ack from an EARLIER withdrawal (different op) never clears a newer pending one.
            // applied:false means a newer enable superseded this withdrawal — stop retrying that op, but
            // do not report sharing as off.
            if (d.id === stopPidRef.current && d.op && d.op === stopOpRef.current) {
              pendingStopRef.current = false; persistStop(d.id, ""); stopPidRef.current = ""; stopOpRef.current = ""; stopGenRef.current = 0;
              if (stopTimerRef.current) { clearInterval(stopTimerRef.current); stopTimerRef.current = null; }
              if (d.applied !== false) setShareStatus("off");
            }
          }
          else if (d.type === "pos") setPositions((p) => ({ ...p, [d.id]: { lat: d.lat, lng: d.lng, acc: d.acc, ts: Number(d.ts) || Date.now() } }));
          else if (d.type === "posClear") setPositions((p) => { const n = { ...p }; delete n[d.id]; return n; });
          else if (d.type === "posClearAll") setPositions({});
          else if (d.type === "chatMsg") setState((s) => s ? { ...s, chat: [...((s.chat as any) || []), d.msg].slice(-80) } : s);
          // Package B B-1 — durable scoring op acknowledgments.
          // B1-C04 — an applied/dup ack DROPS the op; a CONFLICT keeps it as a terminal conflict (never a
          // silent drop), preserving the golfer's rejected value for recovery.
          // Obligation 3 — applied/dup drops the op; a TERMINAL rejection (applied:false, not a dup, carries an
          // error) can never succeed, so flag it for discard rather than leaving it to replay forever as "Saving".
          // A TRANSIENT failure (e.g. revision store briefly unavailable) keeps the op durably queued and is
          // retried automatically with bounded backoff — never a terminal rejection, never a false "saved".
          // A1 — on a terminal rejection the display reverts to the authoritative value (server base + the still-
          // pending overlay); the refused attempt stays listed (editor issue + review bar) for Try again / Discard.
          else if (d.type === "opAck" && d.opId) { lastAckRef.current = Date.now(); if (d.applied || d.dup) { retryRef.current.attempts = 0; if (d.cellKey && d.rev != null) ackedRevRef.current[String(d.cellKey)] = Number(d.rev) || 0; outbox.markAcked(d.opId).then(refreshSync); } else if (d.transient) { scheduleRetry(); refreshSync(); } else if (d.error) outbox.markRejected(d.opId, String(d.error)).then(() => { if (serverBaseRef.current) reconcile(serverBaseRef.current); refreshSync(); }); else refreshSync(); }
          else if (d.type === "opConflict" && d.opId) { lastAckRef.current = Date.now(); outbox.markConflict(d.opId, Number(d.server?.rev) || 0, d.server?.value).then(refreshSync); }
        } catch { /* ignore */ }
      };
      sock.onclose = (e) => {
        if (!alive) return;
        readyRef.current = null;   // D03 — a dropped socket is no longer authenticated-ready
        if (retryRef.current.timer) { clearTimeout(retryRef.current.timer); retryRef.current.timer = null; }   // 2E — reconnect will replay
        setConnected(false);
        if (wantRef.current) setShareStatus("pending"); // sharing is not confirmed while disconnected
        if (e.code === 4404) { setMissing(true); return; }
        if (!opened && !probed) { probed = true; fetch(`/api/round/${code}`, { headers: sbxHeaders(code), cache: "no-store" }).then(async (r) => { if (alive && r.status === 404) { alive = false; clearTimeout(retry); setMissing(true); } else if (alive && r.status === 403) { const b: any = await r.json().catch(() => null); if (!b || b.error !== "sandbox-auth") return; /* P12R §3 / P12R3 — a test-course round: ask for this account's pass; refused means the round is not this account's to open */ const m = await sbxMint(code); if (!alive) return; if (m === "denied") gone(); else probed = false; } }).catch(() => { /* offline: keep retrying */ }); }   // LOAD9 safety net
        fails++;
        if (fails >= 3 && hosts.length > 1) { hostIdx = (hostIdx + 1) % hosts.length; fails = 0; } // switch hosts
        retry = setTimeout(connect, 1200);
      };
      sock.onerror = () => { try { sock.close(); } catch { /* */ } };
    };

    // LOAD9 — connect AT ONCE. The socket itself reports a missing round (GolfRound closes it with 4404, handled in
    // onclose), so the serial existence GET that used to precede every round open (one full round trip, ~150-300 ms on
    // a phone network) is gone. Safety net for a server that predates 4404 (it refuses the upgrade with HTTP 404,
    // which the browser reports as a plain failed handshake): after the first socket that never opened, the old
    // existence check runs once, so a missing round still ends on "Round not found", never an endless retry.
    connect();
    // P12R3 — sign-out or account switch (this tab or another): a test-course socket opened for the previous account is
    // closed now; the reconnect then has to earn access for whoever is signed in (nobody: "Round not found").
    // Ack watchdog. A phone on a poor connection can hold a socket that looks open but carries nothing: scores sat on
    // "Saving..." until the system noticed, which can take minutes. If score changes have been waiting ACK_WATCH_MS
    // with no answer on a ready socket, send them again (safe: the round answers a repeat as a duplicate); if that
    // is not answered either, drop the socket and reconnect, which replays them.
    const ACK_WATCH_MS = 8000; const wd = { stage: 0, at: 0 };
    const watch = setInterval(() => {
      const s = wsRef.current, now = Date.now();
      if (!alive || !s || !isReady(s) || !pendingNRef.current) { wd.stage = 0; wd.at = 0; return; }
      const since = Math.max(pendingSinceRef.current, lastAckRef.current, wd.at);
      if (lastAckRef.current > wd.at) wd.stage = 0;
      if (now - since < ACK_WATCH_MS) return;
      if (wd.stage === 0) { wd.stage = 1; wd.at = now; void replayOutbox(s); return; }
      wd.stage = 0; wd.at = now;
      const onclose = s.onclose; s.onclose = null; s.onmessage = null; s.onerror = null;
      try { s.close(); } catch { /* */ }
      if (onclose) onclose.call(s, { code: 1006 } as CloseEvent);
    }, 2000);
    const onAcct = () => { if (sbxAcct && getAccount()?.id !== sbxAcct) { sbxAcct = null; probed = false; opened = false; try { wsRef.current?.close(); } catch { /* */ } } };
    const onStore = (e: StorageEvent) => { if (e.key === "gs:account" || e.key === null) onAcct(); };
    window.addEventListener("gs-account", onAcct); window.addEventListener("storage", onStore);

    return () => { window.removeEventListener("gs-account", onAcct); window.removeEventListener("storage", onStore); alive = false; clearTimeout(retry); clearInterval(watch); if (stopTimerRef.current) { clearInterval(stopTimerRef.current); stopTimerRef.current = null; } wsRef.current?.close(); };
  }, [code]);

  // Re-announce identity when the claimed player or admin token changes mid-session; reload this
  // player's scoped credential first.
  useEffect(() => {
    loadSk(me);
    const s = wsRef.current;
    // OWNER5B — re-identify through identify(): it binds the request (rid + new identity) so the server's
    // `identified` ack is ACCEPTED and the socket becomes ready for the new identity. The bare send had no rid, so
    // the ack was ignored and every score made right after a mid-session claim ("Join this round", or the
    // tournament "I'm playing in this event") sat pending until the next reconnect.
    if (s && s.readyState === 1) { readyRef.current = null; identify(s); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, adminToken]);

  // B1-C05 — replay the durable outbox AFTER the ready boundary, under an IMMUTABLE captured identity: the op
  // is sent ONLY if it still belongs to the identity that owns it, and ONLY on the exact socket that is still
  // current, so a pending op can never migrate to a replacement socket of another account/participant.
  const replayOutbox = async (sock: WebSocket) => {
    try {
      const authId = authIdOf();
      const gen = sessionGen();                                   // D03 — capture the session generation
      if (!isReady(sock)) return;                                 // Obligation 2 — must be authorized-ready on THIS socket
      const list = await outbox.pending(code, authId);
      // D03 — REVALIDATE the current identity + session generation AFTER the async read, not just per entry:
      // an account switch / logout / relogin during the await invalidates the whole replay.
      if (authIdOf() !== authId || sessionGen() !== gen || wsRef.current !== sock || !isReady(sock)) return;
      for (const e of list) {
        if (e.authId !== authId) continue;
        if (authIdOf() !== authId || sessionGen() !== gen || !isReady(sock)) break;  // stale session / replaced socket / not ready
        try { sock.send(JSON.stringify({ type: "op", op: e })); } catch { /* */ }
      }
      refreshSync();
    } catch { /* */ }
  };

  // 2E — schedule a bounded exponential-backoff replay after a transient server deferral, only while
  // authorized-ready on the current socket. Capped attempts and delay; reset by any successful ack.
  const scheduleRetry = () => {
    const r = retryRef.current;
    if (r.timer || r.attempts >= 6) return;
    const delay = Math.min(8000, 800 * Math.pow(2, r.attempts));
    r.timer = setTimeout(() => { r.timer = null; r.attempts++; const s = wsRef.current; if (isReady(s)) replayOutbox(s!); }, delay);
  };

  // B1-C07 — reconcile: set the authoritative server state as the BASE, then re-overlay THIS identity's
  // pending optimistic edits so an incoming broadcast never erases newer local edits. Cache (identity-scoped)
  // for offline reload. Runs async; the overlay is applied on top of the just-set base.
  const persistPicks = () => { try { savePicks(localStorage, code, picksRef.current); } catch { /* */ } const n = Object.keys(picksRef.current).length; setSyncInfo((x) => (x.picks === n ? x : { ...x, picks: n })); };
  // Send every pick this connection has not carried yet. Safe to call at any time; does nothing without a live socket.
  const flushPicks = () => {
    const s = wsRef.current; if (!s || s.readyState !== 1) return;
    if (pickSentRef.current.sock !== s) pickSentRef.current = { sock: s, at: {} };
    const sent = pickSentRef.current.at;
    for (const p of Object.values(picksRef.current)) {
      if (sent[p.k] != null) continue;
      const m = pickMessage(p, serverBaseRef.current); if (!m) continue;
      try { s.send(JSON.stringify(m)); sent[p.k] = Date.now(); } catch { /* stays queued */ }
    }
  };
  const queuePick = (p: PickIntent) => {
    picksRef.current = { ...picksRef.current, [p.k]: p }; delete pickSentRef.current.at[p.k];
    persistPicks(); setState((s) => overlayPicks(s, { [p.k]: p })); flushPicks();
  };
  const reconcile = (serverState: any) => {
    serverBaseRef.current = serverState;   // Fix E — remember the authoritative base so a discard can restore it
    managedRef.current = !!serverState?.outing;   // 2D — a managed round requires verified identity to be ready
    // Side-game picks: done once the round shows them; the rest stay laid over the state and are (re)sent.
    const sock = wsRef.current;
    if (Object.keys(picksRef.current).length) {
      const left = settlePicks(picksRef.current, serverState, pickSentRef.current.sock === sock ? pickSentRef.current.at : {}, Date.now());
      if (Object.keys(left).length !== Object.keys(picksRef.current).length) { picksRef.current = left; persistPicks(); }
    }
    setState(overlayPicks(serverState, picksRef.current));
    flushPicks();
    try { localStorage.setItem(RSTATE(code, authIdOf()), JSON.stringify(serverState)); } catch { /* */ }
    outbox.pending(code, authIdOf()).then((list) => { for (const e of list) applyOptimistic(e.kind, e.player, e.hole, e.value, e.key, e.group); }).catch(() => {});
  };

  // Optimistic local echo so the UI is instant; the durable "saved" state is driven by the outbox/ack.
  const applyOptimistic = (kind: string, player: string, hole: number, value: any, key?: string, group?: string) => {
    setState((s) => {
      if (!s) return s;
      if (kind === "score") return { ...s, scores: { ...s.scores, [player]: { ...(s.scores[player] || {}), [hole]: value } } };
      if (kind === "clear") { const sp = { ...(s.scores[player] || {}) }; delete sp[hole]; return { ...s, scores: { ...s.scores, [player]: sp } }; }
      if (kind === "stat") { const st: any = { ...((s as any).stats || {}) }; const pp = { ...(st[player] || {}) }; const cell = { ...(pp[hole] || {}) }; if (key === "fir") applyFirWire(cell, validFirWire(value) ? value : !!value); else if (value === null) delete cell[key as string]; else cell[key as string] = value; if (Object.keys(cell).length) pp[hole] = cell; else delete pp[hole]; st[player] = pp; return { ...s, stats: st } as any; }
      if (kind === "teamScore") { const ts: any = { ...((s as any).teamScores || {}) }; const gg = { ...(ts[group as string] || {}) }; if (value === null) delete gg[hole]; else gg[hole] = value; ts[group as string] = gg; return { ...s, teamScores: ts } as any; }
      return s;
    });
  };

  // The one durable scoring entry point: persist to the outbox FIRST, then echo optimistically, then send if
  // connected. A storage failure is surfaced (never presented as saved). Idempotent + revision-gated server-side.
  const sendOp = useCallback(async (kind: outbox.OutboxEntry["kind"], player: string, hole: number, value: any, key?: string, group?: string, explicitBasis?: number) => {
    // Echo optimistically FIRST so rapid +/- taps always reflect the latest intended value immediately
    // (B1-C07), then persist atomically. basis = the authoritative server rev last seen for this cell (B1-C04),
    // UNLESS an explicit basis is given (Correction 3 undo): a basis-gated op conflicts if the cell has since
    // advanced past that revision, so an undo carrying its originating op's acked rev can never silently
    // overwrite a newer authoritative edit — it conflicts and enters the normal Keep-mine/Use-theirs recovery.
    applyOptimistic(kind, player, hole, value, key, group);
    const env = String((stateRef.current as any)?.env || "prod");
    const authId = authIdOf();
    const basis = explicitBasis != null ? explicitBasis : cellBasis(kind, player, hole, key, group);
    try {
      const op = await outbox.enqueueOp({ code, env, scorer: devRef.current, authId, kind, player, hole, value, key, group, basis });  // atomic persist-on-commit
      storageErrRef.current = false;
      // D03 — send only when AUTHENTICATED-ready on the current socket for this identity; otherwise the op
      // stays durably queued and is sent by replay after the next `identified`.
      const s = wsRef.current;
      if (isReady(s) && authIdOf() === authId) { try { s.send(JSON.stringify({ type: "op", op })); } catch { /* */ } }
    } catch { storageErrRef.current = true; }  // B1-C01 — a storage failure is surfaced, never shown as saved
    refreshSync();
  }, [code]);

  const sendScore = useCallback((playerId: string, hole: number, strokes: number) => { void sendOp("score", playerId, hole, strokes); }, [sendOp]);
  const sendClear = useCallback((playerId: string, hole: number) => { void sendOp("clear", playerId, hole, null); }, [sendOp]);
  // Correction 3 — an undo carries the EXPLICIT expected revision of the op it reverses (the acked rev of the
  // originating edit), so the server accepts it only while the cell is still at that revision; an intervening
  // authoritative correction (even back to the same value) advances the rev and makes the undo conflict.
  const sendUndo = useCallback((kind: outbox.OutboxEntry["kind"], player: string, hole: number, value: any, expectedRev: number, key?: string, group?: string) => { void sendOp(kind, player, hole, value, key, group, Number(expectedRev) || 0); }, [sendOp]);

  // B1-C07/D01 — actionable conflict recovery, DURABLE. "Keep mine": persist the replacement edit FIRST
  // (atomic enqueue), and only drop the old conflict record once the replacement is durably stored — so a
  // storage failure, account switch, or app termination never loses the golfer's value (the original stays
  // recoverable). "Use theirs": accept the authoritative value and drop the conflict.
  const keepMine = useCallback(async (entry: outbox.OutboxEntry) => {
    const authId = authIdOf();
    if (entry.authId !== authId) { refreshSync(); return; }        // Obligation 2 — never resolve another identity's conflict
    const basis = cellBasis(entry.kind, entry.player, entry.hole, entry.key, entry.group);
    try {
      applyOptimistic(entry.kind, entry.player, entry.hole, entry.value, entry.key, entry.group);
      const op = await outbox.enqueueOp({ code, env: String((stateRef.current as any)?.env || "prod"), scorer: devRef.current, authId, kind: entry.kind, player: entry.player, hole: entry.hole, value: entry.value, key: entry.key, group: entry.group, basis });
      await outbox.resolveConflict(entry.opId);                   // replacement durable -> now safe to drop the old record
      const s = wsRef.current;
      if (isReady(s) && authIdOf() === authId) { try { s.send(JSON.stringify({ type: "op", op })); } catch { /* */ } }
    } catch { storageErrRef.current = true; }                     // keep the original conflict recoverable
    refreshSync();
  }, [code]);
  // "Use theirs" also tells the round (best effort) that the stored value is accepted, so the server's unresolved-
  // conflict record (league eligibility) clears; if offline, the record clears on the cell's next authoritative edit.
  const useServer = useCallback(async (entry: outbox.OutboxEntry) => {
    if (entry.authId !== authIdOf()) { refreshSync(); return; }
    await outbox.resolveConflict(entry.opId);
    const s = wsRef.current; if (isReady(s)) { try { s.send(JSON.stringify({ type: "conflictAck", opId: entry.opId })); } catch { /* */ } }
    refreshSync();
  }, []);
  // Obligation 3 / Fix E — discard a terminally-rejected op the golfer has acknowledged cannot be saved, and
  // RESTORE the authoritative display: rebuild from the server base + remaining pending overlay so the cell
  // reverts to the server's value (the discarded optimistic value is removed, not left on screen).
  const discardRejected = useCallback(async (entry: outbox.OutboxEntry) => {
    if (entry.authId !== authIdOf()) { refreshSync(); return; }
    await outbox.discardRejected(entry.opId);
    if (serverBaseRef.current) reconcile(serverBaseRef.current);
    refreshSync();
  }, []);

  // A1 — "Try again" for a terminally-rejected op: re-enqueue the SAME value as a NEW op (new opId, fresh basis)
  // and drop the rejected record only once the replacement is durably stored. Never a duplicate apply: the old
  // op was never applied and is never replayed; the new op is idempotent by its own opId.
  const retryRejected = useCallback(async (entry: outbox.OutboxEntry) => {
    if (entry.authId !== authIdOf()) { refreshSync(); return; }
    await sendOp(entry.kind, entry.player, entry.hole, entry.value, entry.key, entry.group);
    if (!storageErrRef.current) await outbox.discardRejected(entry.opId);
    refreshSync();
  }, [sendOp]);

  // B2 — per-cell sync status for the ScorePad: empty / confirmed (acked) / pending (durably queued, not yet
  // acked) / conflict (needs Keep-mine/Use-theirs) / rejected (needs discard). Scoped to this identity.
  const cellStatus = useCallback((kind: outbox.OutboxEntry["kind"], player: string, hole: number, hasValue: boolean, key?: string, group?: string): CellStatus => {
    const ck = outbox.cellKeyFor(kind, player, hole, key, group); const id = authIdOf();
    const match = (e: outbox.OutboxEntry) => e.authId === id && outbox.cellKeyFor(e.kind, e.player, e.hole, e.key, e.group) === ck;
    if (syncInfo.rejections.some(match)) return "rejected";
    if (syncInfo.conflicts.some(match)) return "conflict";
    if (syncInfo.pendingList.some(match)) return "pending";
    return hasValue ? "confirmed" : "empty";
  }, [syncInfo]);

  // Wolf, Bingo Bango Bongo and presses go through the pick queue: kept on the phone until the round shows them,
  // so a tap made with no signal (or just before the tab is closed) is not lost.
  const sendWolfPick = useCallback((hole: number, partner: string | null) => { queuePick(wolfIntent(hole, partner)); }, []);
  const sendBbb = useCallback((hole: number, which: "bingo" | "bango" | "bongo", player: string | null) => { queuePick(bbbIntent(hole, which, player)); }, []);
  const sendPress = useCallback((game: "sixes" | "nassau", hole: number) => {
    const on = (((stateRef.current as any)?.presses?.[game] || []) as number[]).includes(hole);
    queuePick(pressIntent(game, hole, !on));
  }, []);

  const sendSixesMode = useCallback((mode: "points" | "skins") => {
    wsRef.current?.send(JSON.stringify({ type: "setMode", game: "sixes", mode }));
    setState((s) => (s ? { ...s, sixesMode: mode } : s));
  }, []);

  const sendAddPlayer = useCallback((player: { id: string; name: string; hcp: number; group?: string }) => {
    wsRef.current?.send(JSON.stringify({ type: "addPlayer", ...player }));
    setState((s) => (s && !s.players.some((p) => p.id === player.id)
      ? { ...s, players: [...s.players, player as any] } : s));
  }, []);

  const sendTeamScore = useCallback((group: string, hole: number, strokes: number) => { void sendOp("teamScore", "", hole, strokes, undefined, group); }, [sendOp]);
  // 2A — a true team-score CLEAR through the durable mutation contract (teamScore op, value null → the server
  // removes the cell); never silently records par.
  const sendTeamClear = useCallback((group: string, hole: number) => { void sendOp("teamScore", "", hole, null, undefined, group); }, [sendOp]);

  const sendTeamMode = useCallback((token: string, mode: "bestball" | "best2" | "scramble") => {
    wsRef.current?.send(JSON.stringify({ type: "setTeamMode", token, mode }));
    setState((s) => (s ? { ...s, teamMode: mode } : s));
  }, []);

  const sendDeleteGroup = useCallback((token: string, group: string) => {
    wsRef.current?.send(JSON.stringify({ type: "deleteGroup", token, group }));
  }, []);
  const sendRemovePlayer = useCallback((token: string, id: string) => {
    wsRef.current?.send(JSON.stringify({ type: "removePlayer", token, id }));
  }, []);
  const sendSetRules = useCallback((token: string, rules: { handicapMode?: string; formats?: Record<string, boolean>; games?: Record<string, boolean>; stakes?: Record<string, number>; teams?: string[] }) => {
    wsRef.current?.send(JSON.stringify({ type: "setRules", token, ...rules }));
    setState((s) => (s && rules.handicapMode ? { ...s, handicapMode: rules.handicapMode as any } : s));
  }, []);

  // Consent enable: record intent, request a generation; shows "pending" until shareAck. If offline,
  // the identify() reconcile on reconnect sends shareStart.
  const sendShareStart = useCallback((id: string) => {
    wantRef.current = true; pendingStopRef.current = false; shareOpRef.current = newOp(); setShareStatus("pending");
    // Rapid stop/start: cancel any outstanding withdrawal so the latest intent (share) wins. The new
    // shareStart requests a higher generation; a stale in-flight posClear is superseded server-side.
    if (stopPidRef.current) { persistStop(stopPidRef.current, ""); stopPidRef.current = ""; stopOpRef.current = ""; stopGenRef.current = 0; }
    if (stopTimerRef.current) { clearInterval(stopTimerRef.current); stopTimerRef.current = null; }
    const s = wsRef.current; if (s && s.readyState === 1) { try { s.send(JSON.stringify({ type: "shareStart", id, op: shareOpRef.current })); } catch { /* */ } }
  }, []);
  const sendPos = useCallback((id: string, lat: number, lng: number, acc?: number, hole?: number, fixTs?: number) => {
    if (!wantRef.current) return; // never transmit after withdrawal / before an explicit enable
    // F-B — optional fix age on this device's own clock, so the server can refuse a stale fix as a current position.
    const age = fixTs != null && Number.isFinite(fixTs) ? Math.round(Date.now() - fixTs) : undefined;
    wsRef.current?.send(JSON.stringify({ type: "pos", id, lat, lng, acc, hole, gen: genRef.current, age }));
  }, []);
  // Consent withdrawal: stop transmitting immediately (wantRef false), record a DURABLE withdrawal intent
  // (persisted + bound to the generation being withdrawn), send the clear, and retry until the server
  // acknowledges it. A reload or reconnect re-delivers it; it never silently re-enables.
  const sendPosClear = useCallback((id: string) => {
    wantRef.current = false; shareOpRef.current = "";
    const op = newOp();
    stopPidRef.current = id; stopOpRef.current = op; stopGenRef.current = genRef.current; pendingStopRef.current = true; persistStop(id, op);
    genRef.current = 0; setShareStatus("off");
    const s = wsRef.current; if (s && s.readyState === 1) { try { s.send(JSON.stringify({ type: "posClear", id, gen: stopGenRef.current, op })); } catch { /* */ } }
    scheduleStopRetry();
  }, []);
  const sendEndPositions = useCallback(() => {
    wsRef.current?.send(JSON.stringify({ type: "endPositions" }));
  }, []);
  const sendChat = useCallback((name: string, text: string) => {
    wsRef.current?.send(JSON.stringify({ type: "chat", name, text }));
  }, []);
  const sendStat = useCallback((id: string, hole: number, key: "fir" | "putts", val: boolean | number | "L" | "R" | null) => { void sendOp("stat", id, hole, val, key); }, [sendOp]);
  const sendContest = useCallback((kind: "ctp" | "long", hole: number, playerId: string, dist: number) => {
    wsRef.current?.send(JSON.stringify({ type: "contest", kind, hole, playerId, dist }));
  }, []);

  // WS-LG — tell the round how many score changes this phone still holds per player that the round hasn't accepted
  // (queued, refused or in conflict here). The league refuses to file a golfer whose scores another phone still holds
  // (worker/roundSync.ts). Sent once per change, and again on every (re)identify; an empty report clears it.
  // FINAL §J — a score entered online is queued and acknowledged within a moment. Reporting it as "held" in between told
  // the round nothing (the score itself arrives on the same socket first) and doubled the reports: a socket message,
  // two storage reads and a write in the round object for every score. So a change that leaves scores held is
  // reported only if they are STILL held after HELD_REPORT_DELAY_MS (stuck, refused or in conflict); the clean check-in
  // once the outbox is empty goes at once, and so does the report on every (re)identify and the 4-minute heartbeat
  // (`now`), which is how scores entered offline are announced before they are acknowledged.
  const reportRef = useRef<{ sock: WebSocket; key: string } | null>(null);
  const heldTimerRef = useRef<any>(null);
  const heldUnreportedRef = useRef(false); // the outbox held scores since the last report (so the next clean check-in must be sent)
  const reportSync = (now = false) => {
    const sock = wsRef.current; if (!sock || !isReady(sock)) return;
    const pend: Record<string, number> = {};
    for (const e of [...syncInfo.pendingList, ...syncInfo.conflicts, ...syncInfo.rejections]) if (e && (e.kind === "score" || e.kind === "clear") && e.player) pend[e.player] = (pend[e.player] || 0) + 1;
    const key = JSON.stringify(pend);
    const same = !!reportRef.current && reportRef.current.sock === sock && reportRef.current.key === key;
    if (key !== "{}" && !now) {
      if (same) { if (heldTimerRef.current) { clearTimeout(heldTimerRef.current); heldTimerRef.current = null; } return; }
      heldUnreportedRef.current = true;
      if (!heldTimerRef.current) heldTimerRef.current = setTimeout(() => { heldTimerRef.current = null; reportSyncRef.current(true); }, HELD_REPORT_DELAY_MS);
      return;
    }
    if (heldTimerRef.current) { clearTimeout(heldTimerRef.current); heldTimerRef.current = null; }
    if (same && !heldUnreportedRef.current) return;
    try { sock.send(JSON.stringify({ type: "syncReport", dev: devRef.current, pend })); reportRef.current = { sock, key }; heldUnreportedRef.current = false; } catch { /* */ }
  };
  const reportSyncRef = useRef(reportSync); reportSyncRef.current = reportSync;
  useEffect(() => { reportSyncRef.current(); }, [syncInfo]);
  useEffect(() => () => { if (heldTimerRef.current) clearTimeout(heldTimerRef.current); }, []);
  // LGCID — heartbeat: while connected, re-send the report every 4 minutes so the round knows this phone's status is
  // current (a report older than 10 minutes counts as "unknown", never as clean).
  useEffect(() => {
    const t = setInterval(() => { reportRef.current = null; reportSyncRef.current(true); }, 4 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  // Keep the sync indicator fresh when identity changes (e.g. the claimed player), and on mount.
  useEffect(() => { refreshSync(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [me, code]);

  // B-1 — on mount (incl. an OFFLINE reload), overlay the durable outbox's pending ops onto the cached round
  // state so unsynced offline scores are visible before the socket reconnects. Idempotent: the server state
  // that later arrives (and its acks) supersedes these optimistic values.
  useEffect(() => {
    let alive = true;
    (async () => {
      try { const list = await outbox.pending(code, authIdOf()); if (!alive) return; for (const e of list) applyOptimistic(e.kind, e.player, e.hole, e.value, e.key, e.group); } catch { /* */ }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  return { state, connected, missing, testOnly, joinRefused, positions, shareStatus, syncInfo, sendScore, sendClear, sendWolfPick, sendBbb, sendPress, sendSixesMode, sendAddPlayer, sendTeamScore, sendTeamMode, sendDeleteGroup, sendRemovePlayer, sendSetRules, sendShareStart, sendPos, sendPosClear, sendEndPositions, sendChat, sendStat, sendContest, keepMine, useServer, discardRejected, retryRejected, cellStatus, sendTeamClear, cellBasis, cellAckedRev, sendUndo };
}
