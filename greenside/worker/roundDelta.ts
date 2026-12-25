// WS-DELTA — the round socket's broadcast layer: versioned, coalesced state updates with per-socket capability
// negotiation. GolfRound hands every `{type:"state"}` broadcast to `RoundBroadcaster.state()` instead of
// stringifying the whole state to every socket. Pure diff/apply lives in src/lib/roundDelta.ts (shared with the
// client). Nothing here is persisted: versions and the diff base are in-memory only, so storage is unchanged.
//
// Capability: a socket that connected with `?caps=delta` is accepted with the hibernation tag DELTA_TAG (tags
// survive hibernation); a socket that later sends `{type:"hello",caps:["delta"]}` is upgraded in memory. Every
// other socket is a LEGACY client and receives exactly the old `{type:"state", state}` frame on every broadcast,
// immediately and uncoalesced (unchanged behaviour, including "a state never trails its op's ack").
//
// Versions: `v` starts at Date.now() for each object instance and increases by one per flush. Flushes are
// coalesced to at most one per `windowMs`, so v grows by far less than one per millisecond and a restarted
// instance always starts above the previous instance's last version. A restarted instance has no diff base, so
// its first flush is a full snapshot to delta clients; a client that sees `from` != its version asks for a
// snapshot instead of applying the delta.
//
// Coalescing (delta sockets): the first state after a quiet period is sent immediately (no added latency); states
// arriving within `windowMs` of the last flush are merged into one trailing flush. Acks and every other message type are
// sent directly by GolfRound and never wait on this.
import { diffState, type DeltaOp } from "../src/lib/roundDelta.ts";

export const DELTA_TAG = "cap:delta";

// Apply ops to an object this module owns outright (the diff base): cheaper than copying the whole state.
function applyInPlace(root: any, ops: DeltaOp[]): any {
  for (const op of ops) {
    const path = op[0];
    if (!path.length) { root = op.length === 2 ? op[1] : {}; continue; }
    let cur = root;
    for (let i = 0; i < path.length - 1; i++) {
      const c = cur[path[i]];
      cur = cur[path[i]] = (c !== null && typeof c === "object" && !Array.isArray(c)) ? c : {};
    }
    const last = path[path.length - 1];
    if (op.length === 2) cur[last] = op[1]; else delete cur[last];
  }
  return root;
}

type Ctx = { getWebSockets(tag?: string): WebSocket[]; getTags?(ws: WebSocket): string[] };

// TOUR7 — per-viewer projection (tournament rounds; worker/tourLive.ts). When `active(st)` is true every state frame
// is projected per socket audience: an unidentified socket (audience null) gets nothing; full frames carry the
// audience's view; deltas are the one shared diff of the full state, narrowed per audience (null = snapshot instead).
// When inactive (every everyday round) nothing below changes behaviour.
export interface Projector {
  active(st: any): boolean;
  audience(ws: WebSocket, st: any): string | null;
  view(aud: string, st: any): any;
  filter(aud: string, ops: DeltaOp[], st: any): DeltaOp[] | null;
}

export type BroadcastStats = { flushes: number; deltaFrames: number; fullFrames: number; snapshots: number; deltaBytes: number; fullBytes: number };

export class RoundBroadcaster {
  v = Date.now();
  private base: any = null;              // the state as of version v (deep copy), or null when no delta client needs one
  private pending: any = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastFlush = 0;
  private hello = new WeakSet<WebSocket>();
  stats: BroadcastStats = { flushes: 0, deltaFrames: 0, fullFrames: 0, snapshots: 0, deltaBytes: 0, fullBytes: 0 };

  private ctx: Ctx;
  private blocked: () => boolean;
  windowMs: number;
  // (no TS parameter properties: this file is also loaded by node --experimental-strip-types in tests)
  private proj: Projector | null;
  private sockAud = new WeakMap<WebSocket, string>();   // TOUR7 — the audience each socket's last frame was for
  constructor(ctx: Ctx, blocked: () => boolean, windowMs = 15, proj: Projector | null = null) { this.ctx = ctx; this.blocked = blocked; this.windowMs = windowMs; this.proj = proj; }
  private projected(st: any): boolean { return !!this.proj && this.proj.active(st); }

  // Hibernation tags for a new socket, from its connect URL.
  static tagsFor(request: Request): string[] {
    try { const caps = new URL(request.url).searchParams.get("caps") || ""; return caps.split(",").map((s) => s.trim()).includes("delta") ? [DELTA_TAG] : []; }
    catch { return []; }
  }

  private snapAt = new WeakMap<WebSocket, number>();
  private tagCache = new WeakMap<WebSocket, boolean>();       // tags are immutable per socket: look them up once
  isDelta(ws: WebSocket): boolean {
    if (this.hello.has(ws)) return true;
    let d = this.tagCache.get(ws);
    if (d === undefined) { try { d = (this.ctx.getTags?.(ws) || []).includes(DELTA_TAG); } catch { d = false; } this.tagCache.set(ws, d); }
    return d;
  }

  // A state broadcast from GolfRound (the state has already been persisted). LEGACY sockets get exactly the old
  // frame, immediately and uncoalesced (byte-identical to the pre-delta broadcast, so old clients and every
  // timing assumption they make are unchanged). DELTA sockets go through the coalesced, versioned path.
  state(st: any) {
    if (!st) return;
    const legacy: WebSocket[] = []; let anyDelta = false;
    for (const ws of this.ctx.getWebSockets()) { if (this.isDelta(ws)) anyDelta = true; else legacy.push(ws); }
    if (legacy.length && this.projected(st)) {
      // TOUR7 — one frame per audience; unidentified sockets get nothing
      const cache = new Map<string, string>();
      for (const ws of legacy) {
        const aud = this.proj!.audience(ws, st); if (aud == null) continue;
        let f = cache.get(aud); if (f === undefined) { f = JSON.stringify({ type: "state", state: this.proj!.view(aud, st) }); cache.set(aud, f); }
        this.stats.fullFrames++; this.stats.fullBytes += f.length;
        this.sockAud.set(ws, aud);
        try { ws.send(f); } catch { /* dropped socket */ }
      }
    } else if (legacy.length) {
      const full = JSON.stringify({ type: "state", state: st });
      this.stats.fullFrames += legacy.length; this.stats.fullBytes += full.length * legacy.length;
      for (const ws of legacy) { try { ws.send(full); } catch { /* dropped socket */ } }
    }
    if (!anyDelta) { this.base = null; this.pending = null; if (this.timer) { clearTimeout(this.timer); this.timer = null; } return; } // casual rounds pay nothing
    this.pending = st;
    if (this.timer) return;                                    // a trailing flush is already scheduled
    const wait = this.lastFlush + this.windowMs - Date.now();
    if (wait <= 0) this.flush();
    else this.timer = setTimeout(() => { this.timer = null; this.flush(); }, wait);
  }

  // Send whatever is pending to the delta sockets now (also used before a snapshot so the snapshot and every
  // later delta line up).
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const next = this.pending; this.pending = null;
    if (!next || this.blocked()) return;
    const deltaSocks = this.ctx.getWebSockets().filter((ws) => this.isDelta(ws));
    if (!deltaSocks.length) { this.base = null; return; }
    let ops: DeltaOp[] | null = null;
    if (this.base) {
      ops = diffState(this.base, next);
      if (!ops.length) return;                                 // nothing changed: no frame, no version bump
    }
    this.lastFlush = Date.now();
    const from = this.v;
    this.v = from + 1;
    this.stats.flushes++;
    if (this.projected(next)) { this.flushProjected(deltaSocks, next, ops, from); this.base = ops ? applyInPlace(this.base, structuredClone(ops)) : structuredClone(next); return; }
    let frame: string;
    if (ops) { frame = JSON.stringify({ type: "delta", from, v: this.v, ops }); this.stats.deltaFrames += deltaSocks.length; this.stats.deltaBytes += frame.length * deltaSocks.length; }
    else { frame = JSON.stringify({ type: "state", state: next, v: this.v, snap: true }); this.stats.fullFrames += deltaSocks.length; this.stats.fullBytes += frame.length * deltaSocks.length; }
    for (const ws of deltaSocks) { try { ws.send(frame); } catch { /* dropped socket */ } }
    // Advance the private base by the ops (copies of the values, so a later in-place mutation of `next` by the
    // caller can never leak into it); a full snapshot takes a deep copy.
    this.base = ops ? applyInPlace(this.base, structuredClone(ops)) : structuredClone(next);
  }

  // TOUR7 — the projected flush: one shared diff of the full state, narrowed per audience. A socket whose audience
  // changed since its last frame (identify, account switch, revocation) or whose narrowed delta needs it gets a
  // snapshot of its own view at this version instead.
  private flushProjected(socks: WebSocket[], next: any, ops: DeltaOp[] | null, from: number) {
    const snaps = new Map<string, string>(), deltas = new Map<string, string | null>();
    const snap = (aud: string) => { let f = snaps.get(aud); if (f === undefined) { f = JSON.stringify({ type: "state", state: this.proj!.view(aud, next), v: this.v, snap: true }); snaps.set(aud, f); } return f; };
    for (const ws of socks) {
      const aud = this.proj!.audience(ws, next); if (aud == null) continue;
      let frame: string;
      if (!ops || this.sockAud.get(ws) !== aud) frame = snap(aud);
      else {
        let d = deltas.get(aud);
        if (d === undefined) { const f = this.proj!.filter(aud, ops, next); d = f ? JSON.stringify({ type: "delta", from, v: this.v, ops: f }) : null; deltas.set(aud, d); }
        frame = d ?? snap(aud);
      }
      if (frame.startsWith('{"type":"delta"')) { this.stats.deltaFrames++; this.stats.deltaBytes += frame.length; } else { this.stats.fullFrames++; this.stats.fullBytes += frame.length; }
      this.sockAud.set(ws, aud);
      try { ws.send(frame); } catch { /* dropped socket */ }
    }
  }

  // TOUR7 — re-send one socket its view (after identify / re-identify / revocation): existing delta clients are
  // brought up to `st` first, so the snapshot is exactly version v.
  rebind(ws: WebSocket, st: any) { if (!st) return; this.resync(st); this.sendInitial(ws, st); }
  // TOUR7 — the viewing context changed (names setting, consent, circles) with no change to the state: every
  // identified socket gets a fresh view.
  reproject(st: any) {
    if (!st || this.blocked()) return;
    this.resync(st);
    for (const ws of this.ctx.getWebSockets()) this.sendInitial(ws, st);
  }

  // Bring every connected delta client up to `st` (the authoritative stored state), so a snapshot of `st` is
  // exactly version v. Call BEFORE accepting a new socket on connect, and before answering a snapshot request.
  // Only delta clients are involved (usually an empty difference: no frame); legacy clients see nothing new.
  resync(st: any) {
    if (!st) return;
    if (this.pending == null && !this.base) return;            // no delta client is tracking anything yet
    this.pending = st;
    this.flush();
  }

  // The first frame on a new connection (a reconnect included): a versioned snapshot for a delta client, the
  // old full-state frame for a legacy one.
  sendInitial(ws: WebSocket, st: any) {
    const delta = this.isDelta(ws);
    if (this.projected(st)) {
      // TOUR7 — nothing for a socket that has not identified; otherwise that audience's view
      const aud = this.proj!.audience(ws, st); if (aud == null) return;
      if (delta && !this.base) this.base = structuredClone(st);
      const view = this.proj!.view(aud, st);
      try { ws.send(JSON.stringify(delta ? { type: "state", state: view, v: this.v, snap: true } : { type: "state", state: view })); } catch { /* */ }
      this.sockAud.set(ws, aud); this.stats.snapshots++;
      return;
    }
    if (delta && !this.base) this.base = structuredClone(st);   // first delta client: start tracking from here
    try { ws.send(JSON.stringify(delta ? { type: "state", state: st, v: this.v, snap: true } : { type: "state", state: st })); } catch { /* */ }
    this.stats.snapshots++;
  }

  // Socket messages owned by this layer. Returns true when handled. `load` reads the authoritative state.
  async onMessage(ws: WebSocket, data: any, load: () => Promise<any>): Promise<boolean> {
    if (data?.type === "hello") {
      const caps: string[] = Array.isArray(data.caps) ? data.caps.map(String) : [];
      if (caps.includes("delta")) this.hello.add(ws);
      try { ws.send(JSON.stringify({ type: "hello", caps: caps.includes("delta") ? ["delta"] : [], v: this.v })); } catch { /* */ }
      if (caps.includes("delta")) { const st = await load(); if (st && !this.blocked()) { this.resync(st); this.sendInitial(ws, st); } }
      return true;
    }
    if (data?.type === "snapshot") {
      // At most one snapshot per socket per second (a client re-asks only after 3 s), so a misbehaving socket
      // can't turn snapshot requests into a full-state amplifier. Connect already serves the same state.
      const now = Date.now(), last = this.snapAt.get(ws) || 0;
      if (now - last < 1000) return true;
      this.snapAt.set(ws, now);
      const st = await load();
      if (st && !this.blocked()) { this.resync(st); this.sendInitial(ws, st); }
      return true;
    }
    return false;
  }
}
