// SPECT — keep a spectator board live over one WebSocket instead of polling (see worker/spectHub.ts).
//
// - Connects to `path` with the subprotocols `protocols()` gives (the spectator protocol plus a ticket or link key);
//   the server sends a versioned snapshot, then small deltas only when the board actually changes.
// - Page Visibility: a hidden page closes its socket after a short grace period (no traffic at all while hidden);
//   showing the page reconnects at once and the server sends a fresh snapshot.
// - Reconnect: exponential backoff with jitter (0.5–1 s, doubling, capped at 30 s), reset after a healthy minute;
//   the browser's online/offline events are respected. A heartbeat ("ping", answered by the server runtime without
//   waking the object) detects a dead connection within ~35 s.
// - Server "bye": revoked -> stop for good (onBye); reauth -> refresh over HTTP (new ticket) and reconnect;
//   ended/off -> stop; busy -> wait at least 30 s.
// - Fallback: no socket path, or the socket keeps failing before it ever opens -> poll `refresh` every `pollMs`
//   while visible (the old behaviour, now with ETag/304), still trying the socket again once a minute.
// - `stop`: finished or inactive boards make no requests at all.
import { useEffect, useRef, useState } from "react";
import { SpectTracker, backoffMs } from "./spectDelta";

export type LiveStatus = "off" | "connecting" | "live" | "reconnecting" | "paused" | "polling" | "revoked";
export type SpectLiveOpts<T> = {
  path: string | null;                         // e.g. /api/tournament/ABC123/live (null: no socket, poll only)
  protocols: () => string[] | null;            // null: no credential yet (refresh first)
  onData: (d: T) => void;
  refresh: () => Promise<unknown>;             // one HTTP read (fallback poll, re-authentication)
  pollMs: number;                              // fallback cadence while visible; 0 = never poll
  stop?: boolean;                              // board finished / inactive: no socket, no polling
  onBye?: (why: string) => void;
  hiddenGraceMs?: number;
};
export const SPECT_TIMING = { heartbeatMs: 25000, pongWaitMs: 10000, healthyMs: 60000, hiddenGraceMs: 15000, retrySocketMs: 60000, busyFloorMs: 30000 };
// Running-app tests shorten these by setting window.__GS2_SPECT_TIMING__ before the app loads (no effect otherwise).
const timing = () => ({ ...SPECT_TIMING, ...((typeof window !== "undefined" && (window as any).__GS2_SPECT_TIMING__) || {}) });

export function useSpectLive<T = any>(o: SpectLiveOpts<T>): { status: LiveStatus; reconnects: number } {
  const [status, setStatus] = useState<LiveStatus>("off");
  const [reconnects, setReconnects] = useState(0);
  const ref = useRef(o); ref.current = o;
  useEffect(() => {
    if (o.stop) { setStatus("off"); return; }
    const T = timing();
    let ws: WebSocket | null = null, dead = false, attempt = 0, everOpened = false, failsBeforeOpen = 0, polling = false;
    let retryT: any = null, beatT: any = null, pongT: any = null, hideT: any = null, healthyT: any = null, pollT: any = null;
    const tr = new SpectTracker();
    const clear = (t: any) => { if (t) clearTimeout(t); return null; };
    const visible = () => typeof document === "undefined" || document.visibilityState !== "hidden";
    const online = () => typeof navigator === "undefined" || navigator.onLine !== false;
    const set = (s: LiveStatus) => { if (!dead) setStatus(s); };
    const stopPoll = () => { pollT = clear(pollT); polling = false; };
    const poll = () => {
      stopPoll(); const ms = ref.current.pollMs; if (!ms) return;
      polling = true; set("polling");
      const tick = async () => { if (dead || !polling) return; if (visible() && online()) { try { await ref.current.refresh(); } catch { /* next tick */ } } pollT = setTimeout(tick, ms); };
      pollT = setTimeout(tick, ms);
    };
    const closeWs = (code = 1000) => {
      beatT = clear(beatT); pongT = clear(pongT); healthyT = clear(healthyT);
      const w = ws; ws = null;
      if (w) { w.onopen = w.onmessage = w.onclose = w.onerror = null; try { w.close(code); } catch { /* */ } }
    };
    const schedule = (floor = 0) => {
      retryT = clear(retryT); if (dead || !visible()) return;
      const ms = backoffMs(attempt++, Math.random(), floor);
      set(everOpened ? "reconnecting" : "connecting");
      retryT = setTimeout(connect, ms);
    };
    const beat = () => {
      beatT = setTimeout(() => {
        if (!ws || ws.readyState !== 1) return;
        try { ws.send("ping"); } catch { /* */ }
        pongT = setTimeout(() => { closeWs(4000); setReconnects((n) => n + 1); schedule(); }, T.pongWaitMs);
      }, T.heartbeatMs);
    };
    const connect = async () => {
      retryT = clear(retryT);
      if (dead || ws || !visible()) return;
      const p = ref.current.path;
      if (!p || typeof WebSocket === "undefined") { poll(); return; }
      if (!online()) { set("reconnecting"); return; }
      let prot = ref.current.protocols();
      if (!prot) { try { await ref.current.refresh(); } catch { /* */ } prot = ref.current.protocols(); if (!prot || dead) { poll(); return; } }
      set(everOpened ? "reconnecting" : "connecting");
      let w: WebSocket;
      try { w = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${p}`, prot); } catch { poll(); return; }
      ws = w; let opened = false;
      w.onopen = () => {
        opened = true; everOpened = true; failsBeforeOpen = 0; stopPoll(); set("live"); beat();
        healthyT = setTimeout(() => { attempt = 0; }, T.healthyMs);
      };
      w.onmessage = (e) => {
        const s = typeof e.data === "string" ? e.data : "";
        if (s === "pong") { pongT = clear(pongT); beat(); return; }
        let m: any; try { m = JSON.parse(s); } catch { return; }
        if (m && m.t === "bye") {
          const why = String(m.why || ""); closeWs();
          if (why === "reauth") { attempt = 0; void ref.current.refresh().catch(() => {}).then(() => { if (!dead) connect(); }); return; }
          if (why === "busy") { schedule(T.busyFloorMs); return; }
          set(why === "revoked" ? "revoked" : "off"); dead = why === "revoked" || why === "ended" || why === "off" ? true : dead;
          ref.current.onBye?.(why); return;
        }
        const r = tr.onFrame(m);
        if (r.resync) { try { w.send(JSON.stringify({ t: "snap" })); } catch { /* */ } }
        if (r.data !== undefined) ref.current.onData(r.data as T);
      };
      w.onclose = () => {
        if (ws !== w) return;
        closeWs(); tr.reset();
        if (!opened) {
          failsBeforeOpen++;
          // A refused upgrade looks like a plain failure to a browser: the ticket may have expired, so refresh it.
          void ref.current.refresh().catch(() => {});
          if (failsBeforeOpen >= 3) { poll(); retryT = setTimeout(() => { failsBeforeOpen = 1; connect(); }, T.retrySocketMs); return; }
        } else setReconnects((n) => n + 1);
        schedule();
      };
      w.onerror = () => { /* onclose follows */ };
    };
    const onVis = () => {
      if (visible()) { hideT = clear(hideT); if (!ws && !retryT) { attempt = 0; connect(); } }
      else if (!hideT) hideT = setTimeout(() => { hideT = null; if (!visible()) { retryT = clear(retryT); closeWs(); tr.reset(); set("paused"); } }, ref.current.hiddenGraceMs ?? T.hiddenGraceMs);
    };
    const onOnline = () => { if (!ws && visible()) { attempt = 0; retryT = clear(retryT); connect(); } };
    const onOffline = () => { closeWs(); retryT = clear(retryT); set("reconnecting"); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onOnline); window.addEventListener("offline", onOffline);
    if (visible()) connect(); else set("paused");
    return () => {
      dead = true; closeWs(); retryT = clear(retryT); hideT = clear(hideT); stopPoll();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline);
    };
  }, [o.path, o.stop, o.pollMs]);
  return { status, reconnects };
}
