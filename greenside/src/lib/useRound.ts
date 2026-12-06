import { useEffect, useRef, useState, useCallback } from "react";
import type { RoundState } from "./golf";

export function useRound(code: string, me?: string | null, adminToken?: string) {
  const [state, setState] = useState<RoundState | null>(null);
  const [connected, setConnected] = useState(false);
  const [missing, setMissing] = useState(false);
  const [positions, setPositions] = useState<Record<string, { lat: number; lng: number; acc?: number; ts: number }>>({});
  const wsRef = useRef<WebSocket | null>(null);
  // Latest identity, read inside onopen so a reconnect re-identifies with current values.
  const meRef = useRef(me); meRef.current = me;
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
    try { sock.send(JSON.stringify({ type: "identify", pid: meRef.current || "", token: tokRef.current || "", sk: skRef.current || "" })); } catch { /* */ }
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
    const hosts = location.host === FALLBACK_HOST ? [location.host] : [location.host, FALLBACK_HOST];
    let hostIdx = 0;
    let fails = 0;

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const sock = new WebSocket(`${proto}://${hosts[hostIdx]}/api/round/${code}/connect`);
      wsRef.current = sock;
      sock.onopen = () => { if (alive) { fails = 0; setConnected(true); identify(sock); } };
      sock.onmessage = (e) => {
        try {
          const d = JSON.parse(e.data);
          if (d.type === "state") setState(d.state);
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
        } catch { /* ignore */ }
      };
      sock.onclose = (e) => {
        if (!alive) return;
        setConnected(false);
        if (wantRef.current) setShareStatus("pending"); // sharing is not confirmed while disconnected
        if (e.code === 4404) { setMissing(true); return; }
        fails++;
        if (fails >= 3 && hosts.length > 1) { hostIdx = (hostIdx + 1) % hosts.length; fails = 0; } // switch hosts
        retry = setTimeout(connect, 1200);
      };
      sock.onerror = () => { try { sock.close(); } catch { /* */ } };
    };

    // verify the round exists before opening a socket
    fetch(`/api/round/${code}`).then((r) => {
      if (!alive) return;
      if (r.status === 404) { setMissing(true); return; }
      connect();
    }).catch(() => { if (alive) connect(); });

    return () => { alive = false; clearTimeout(retry); if (stopTimerRef.current) { clearInterval(stopTimerRef.current); stopTimerRef.current = null; } wsRef.current?.close(); };
  }, [code]);

  // Re-announce identity when the claimed player or admin token changes mid-session; reload this
  // player's scoped credential first.
  useEffect(() => {
    loadSk(me);
    const s = wsRef.current;
    if (s && s.readyState === 1) {
      try { s.send(JSON.stringify({ type: "identify", pid: me || "", token: adminToken || "", sk: skRef.current || "" })); } catch { /* */ }
      try { if (adminToken && me && !skRef.current) s.send(JSON.stringify({ type: "claim", id: me, token: adminToken })); } catch { /* */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, adminToken]);

  const sendScore = useCallback((playerId: string, hole: number, strokes: number) => {
    wsRef.current?.send(JSON.stringify({ type: "score", playerId, hole, strokes }));
    // optimistic local update for a snappy stepper
    setState((s) => s ? {
      ...s,
      scores: { ...s.scores, [playerId]: { ...(s.scores[playerId] || {}), [hole]: strokes } },
    } : s);
  }, []);

  const sendWolfPick = useCallback((hole: number, partner: string | null) => {
    wsRef.current?.send(JSON.stringify({ type: "wolfPick", hole, partner }));
    setState((s) => {
      if (!s) return s;
      const wolf = { ...(s.wolf || {}) };
      if (partner === null) delete wolf[hole]; else wolf[hole] = partner;
      return { ...s, wolf };
    });
  }, []);

  const sendBbb = useCallback((hole: number, which: "bingo" | "bango" | "bongo", player: string | null) => {
    wsRef.current?.send(JSON.stringify({ type: "bbbPick", hole, which, player }));
    setState((s) => {
      if (!s) return s;
      const bbb = { ...(s.bbb || {}) };
      const cur = { ...(bbb[hole] || {}) };
      if (player === null) delete cur[which]; else cur[which] = player;
      bbb[hole] = cur;
      return { ...s, bbb };
    });
  }, []);

  const sendPress = useCallback((game: "sixes" | "nassau", hole: number) => {
    wsRef.current?.send(JSON.stringify({ type: "press", game, hole }));
    setState((s) => {
      if (!s) return s;
      const presses: any = { ...(s.presses || {}) };
      const arr = [...(presses[game] || [])];
      const i = arr.indexOf(hole);
      if (i >= 0) arr.splice(i, 1); else arr.push(hole);
      presses[game] = arr;
      return { ...s, presses };
    });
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

  const sendTeamScore = useCallback((group: string, hole: number, strokes: number) => {
    wsRef.current?.send(JSON.stringify({ type: "teamScore", group, hole, strokes }));
    setState((s) => s ? {
      ...s,
      teamScores: { ...(s.teamScores || {}), [group]: { ...((s.teamScores || {})[group] || {}), [hole]: strokes } },
    } : s);
  }, []);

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
  const sendPos = useCallback((id: string, lat: number, lng: number, acc?: number, hole?: number) => {
    if (!wantRef.current) return; // never transmit after withdrawal / before an explicit enable
    wsRef.current?.send(JSON.stringify({ type: "pos", id, lat, lng, acc, hole, gen: genRef.current }));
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
  const sendStat = useCallback((id: string, hole: number, key: "fir" | "putts", val: boolean | number | null) => {
    wsRef.current?.send(JSON.stringify({ type: "stat", playerId: id, hole, key, val }));
  }, []);
  const sendContest = useCallback((kind: "ctp" | "long", hole: number, playerId: string, dist: number) => {
    wsRef.current?.send(JSON.stringify({ type: "contest", kind, hole, playerId, dist }));
  }, []);

  return { state, connected, missing, positions, shareStatus, sendScore, sendWolfPick, sendBbb, sendPress, sendSixesMode, sendAddPlayer, sendTeamScore, sendTeamMode, sendDeleteGroup, sendRemovePlayer, sendSetRules, sendShareStart, sendPos, sendPosClear, sendEndPositions, sendChat, sendStat, sendContest };
}
