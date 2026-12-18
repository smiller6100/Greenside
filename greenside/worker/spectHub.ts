/// <reference types="@cloudflare/workers-types" />
// SPECT — push the tournament board to spectators over hibernatable WebSockets on the tournament's OWN GolfRound
// object (no new Durable Object class, no migration, nothing stored except one optional interest marker in a later
// round's object). Replaces the 15 s / 30 s HTTP polling of the event page and the spectator link.
//
// Who connects (the Worker authenticates; see worker/spectRoutes.ts):
//   kind "watch"  a spectator link (#/watch/…): the minimal public payload (tourShare.publicPayload), names by the
//                 organizer's setting. Bound to the link's key HASH: rotating or revoking the link disconnects it.
//   kind "event"  the event page (#/t/<code>): exactly the projection GET /api/tournament/:code gives this viewer
//                 (eng.view with the viewer's entry and staff flag, then the role fields). The Worker mints a signed,
//                 expiring ticket with the HTTP view; staff tickets live 10 minutes, others 30 — on expiry the socket is
//                 told to re-fetch the page (a revoked staff role stops receiving the staff projection).
// Sockets carry the hibernation tag "spect" and are invisible to every round broadcast (GolfRound wraps
// ctx.getWebSockets() so an untagged call excludes them): a spectator never receives round state, GPS or chat.
//
// Versioned + coalesced: viewers that share a projection form a class; a flush computes each class once, compares
// it with what that class last received and sends a delta (or nothing). Flushes run at most once per `gapMs`
// (default 2 s): the first change after a quiet period flushes at once, later ones are merged into one trailing
// flush. An idle or finished board sends nothing, and the object hibernates with every socket still open.
// Hibernation wake: the in-memory class cache is gone, but each socket's attachment keeps the version and content
// hash it last received, so a woken object re-sends nothing unless the board actually changed.
// Abuse: inbound messages are limited per socket (anything beyond the budget closes it), sockets per object are
// capped, and "ping" is answered by the runtime auto-response without waking the object.
import { diffJson, hash53 } from "../src/lib/spectDelta.ts";
import { hashEq } from "./registration.ts";
import { can } from "./org.ts";
import { publicEvent, publicWatch } from "./publicSchemas.ts"; // PRIV8

export const SPECT_TAG = "spect";
export const SPECT_PROTO = "gs2-spect.1";
const H = { "cache-control": "no-store" } as const;
const J = (d: any, status = 200) => Response.json(d, { status, headers: H });

export type SpectAtt = {
  k: "watch" | "event" | "tv"; c: string;   // kind, class key (CUP9: "tv" = a clubhouse display board)
  h?: string;                                // watch: key hash · tv: the club display key hash
  g?: string;                                // tv: the club (org id) the display belongs to
  p?: string | null; s?: 0 | 1; r?: string | null; x?: number; o?: 0 | 1;   // event: my pid, staff, org role, ticket expiry, private organizer (COURSE-COMP)
  v?: number; hh?: string; u?: number;       // last version / content hash / change time sent to this socket
  n?: number; w?: number;                    // inbound message budget: count in window, window start
};
type Cls = { v: number; data: any; hh: string; u: number };
export type SpectStats = { flushes: number; projections: number; projMs: number; snaps: number; deltas: number; bytes: number; byes: number; skipped: number; adopted: number; bumps: number; inbound: number };

const MSG_BUDGET = 12, MSG_WINDOW = 60000;

export class SpectHub {
  gr: any;
  gapMs: number;
  max: number;
  classes = new Map<string, Cls>();
  dirty = false;
  lastFlush = 0;
  timer: ReturnType<typeof setTimeout> | null = null;
  lastCost = 0;
  running: Promise<void> | null = null;
  autoSet = false;
  interestUntil: number | null = null;       // a later round: the parent has spectators until this time
  lastBump = 0; bumpTimer: ReturnType<typeof setTimeout> | null = null;
  lastInterest = 0;
  stats: SpectStats = { flushes: 0, projections: 0, projMs: 0, snaps: 0, deltas: 0, bytes: 0, byes: 0, skipped: 0, adopted: 0, bumps: 0, inbound: 0 };

  constructor(gr: any) {
    this.gr = gr;
    const env: any = gr.env || {};
    this.gapMs = Math.max(0, Number(env.SPECT_GAP_MS ?? 2000));
    this.max = Math.max(1, Number(env.SPECT_MAX ?? 1000));
  }
  private raw(): any { return this.gr.ctx; }
  sockets(): WebSocket[] { try { return this.raw().getWebSockets(SPECT_TAG); } catch { return []; } }
  static isSpect(ctx: any, ws: WebSocket): boolean { try { return (ctx.getTags(ws) || []).includes(SPECT_TAG); } catch { return false; } }
  owns(ws: WebSocket): boolean { return SpectHub.isSpect(this.raw(), ws); }
  att(ws: WebSocket): SpectAtt | null { try { return ws.deserializeAttachment() as SpectAtt; } catch { return null; } }
  private setAtt(ws: WebSocket, a: SpectAtt) { try { ws.serializeAttachment(a); } catch { /* closed */ } }
  private send(ws: WebSocket, s: string) { try { ws.send(s); this.stats.bytes += s.length; return true; } catch { return false; } }
  bye(ws: WebSocket, why: string, code: number) {
    this.stats.byes++;
    this.send(ws, JSON.stringify({ t: "bye", why }));
    try { ws.close(code, why); } catch { /* */ }
  }
  endAll(why = "ended") { for (const ws of this.sockets()) this.bye(ws, why, 4404); this.classes.clear(); }

  // ---------------------------------------------------------------- DO routes (/spect/*), reached only via the Worker
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const seg = url.pathname.slice(url.pathname.indexOf("/spect/") + 7);
    if (seg === "connect" && url.hostname === "do") return this.connect(request);
    if (seg === "bump" && request.method === "POST") { this.changed(false); return J({ ok: true }); }
    // CUP9 — the club rotated or disabled its display key: close every display socket of that club holding another key.
    if (seg === "tv-revoke" && request.method === "POST" && url.hostname === "do") {
      const b: any = await request.json().catch(() => ({}));
      let closed = 0;
      for (const ws of this.sockets()) { const a = this.att(ws); if (a && a.k === "tv" && a.g === String(b.org || "") && a.h !== (b.keep || null)) { this.bye(ws, "revoked", 4403); closed++; } }
      return J({ ok: true, closed });
    }
    if (seg === "interest" && request.method === "POST") {
      const b: any = await request.json().catch(() => ({}));
      const until = Math.min(Date.now() + 15 * 60000, Number(b.until) || 0);
      this.interestUntil = until; await this.gr.ctx.storage.put("spect:int", until);
      return J({ ok: true });
    }
    if ((this.gr.env as any)?.TEST_MODE === "1") {
      if (seg === "__stats") return J({ ok: true, stats: this.stats, sockets: this.sockets().length, classes: this.classes.size, atts: this.sockets().map((w) => this.att(w)) });
      if (seg === "__reset") { this.stats = { flushes: 0, projections: 0, projMs: 0, snaps: 0, deltas: 0, bytes: 0, byes: 0, skipped: 0, adopted: 0, bumps: 0, inbound: 0 }; return J({ ok: true }); }
      // Simulate a hibernation wake: drop every in-memory structure; sockets and their attachments are all that survive.
      if (seg === "__wake") { this.classes.clear(); if (this.timer) clearTimeout(this.timer); this.timer = null; this.lastFlush = 0; this.interestUntil = null; this.gr._spect = new SpectHub(this.gr); return J({ ok: true }); }
    }
    return J({ ok: false, error: "not-found" }, 404);
  }

  private async load(): Promise<{ state: any; t: any; eng: any } | null> {
    const state: any = await this.gr.ctx.storage.get("state");
    if (!state || state.retired || !state.tournament || state.tourParent) return null;
    const { TourEngine } = await import("./tournament.ts");
    const eng = new TourEngine(this.gr);
    const t = await eng.load();
    return t ? { state, t, eng } : null;
  }

  // Authorization of one socket against the CURRENT record. null = allowed, otherwise the close reason.
  authFor(a: SpectAtt, t: any, now: number): [string, number] | null {
    if (!t || t.status === "draft") return ["ended", 4404];
    if (a.k === "watch") {
      const spec = t.share?.spec;
      if (!spec || !a.h || !hashEq(a.h, spec.hash)) return ["revoked", 4403];
      return null;
    }
    if (a.k === "event") { if (!a.x || a.x < now) return ["reauth", 4401]; return null; }
    if (a.k === "tv") { // CUP9 — the same rule as the display's HTTP read (tourShare x/display), then the key's expiry
      if (!displayable(t, a.g || "", now)) return ["off", 4404];
      if (!a.x || a.x < now) return ["reauth", 4401];
      return null;
    }
    return ["ended", 4404];
  }

  async connect(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return J({ ok: false, error: "upgrade-required" }, 426);
    const kind = request.headers.get("x-spect-kind");
    const L = await this.load();
    if (!L) return J({ ok: false, error: "not-found" }, 404);
    const { t } = L;
    const env: any = this.gr.env || {};
    let a: SpectAtt;
    if (kind === "watch") {
      const h = String(request.headers.get("x-spect-hash") || "");
      const orgId = String(request.headers.get("x-spect-org") || "");
      if (!(t.env === "test" || env.COURSE_MGMT === "ga") || orgId !== String(t.orgId || "")) return J({ ok: false, error: "forbidden" }, 403);
      a = { k: "watch", h, c: "w:" + h.slice(0, 16) };
    } else if (kind === "event") {
      const p = request.headers.get("x-spect-pid") || null, s: 0 | 1 = request.headers.get("x-spect-staff") === "1" ? 1 : 0;
      const r = request.headers.get("x-spect-role") || null, x = Number(request.headers.get("x-spect-exp")) || 0;
      const o: 0 | 1 = request.headers.get("x-spect-org-ok") === "1" ? 1 : 0;
      if (p && !t.entries?.[p]) return J({ ok: false, error: "forbidden" }, 403);
      a = { k: "event", p, s, r, x, o, c: `e:${s ? "s" : "-"}:${o ? "o" : "-"}:${r || "-"}:${p || "-"}` };
    } else if (kind === "tv") { // CUP9 — clubhouse display (the Worker verified the club's display key and chose this event)
      const h = String(request.headers.get("x-spect-hash") || ""), g = String(request.headers.get("x-spect-org") || "");
      if (!(t.env === "test" || env.COURSE_MGMT === "ga") || !h || g !== String(t.orgId || "")) return J({ ok: false, error: "forbidden" }, 403);
      a = { k: "tv", h, g, x: Number(request.headers.get("x-spect-exp")) || 0, c: "tv" };
    } else return J({ ok: false, error: "bad-kind" }, 400);
    const deny = this.authFor(a, t, Date.now());
    if (deny) return J({ ok: false, error: deny[0] }, 403);
    if (this.sockets().length >= this.max) return J({ ok: false, error: "busy" }, 429);
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    this.raw().acceptWebSocket(server, [SPECT_TAG]);
    if (!this.autoSet) { try { this.raw().setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); } catch { /* older runtime */ } this.autoSet = true; }
    this.setAtt(server, a);
    this.noteInterest(t);
    // The new socket gets a snapshot from the cache if the cache is current, otherwise from a flush now.
    const cls = this.classes.get(a.c);
    if (cls && !this.dirty) this.snapTo(server, a, cls); else await this.flush(true);
    return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": SPECT_PROTO } });
  }

  private snapTo(ws: WebSocket, a: SpectAtt, cls: Cls) {
    const data = a.k === "watch" || a.k === "tv" ? { ...cls.data, updated: cls.u } : cls.data;
    if (this.send(ws, JSON.stringify({ t: "snap", v: cls.v, d: data }))) { this.stats.snaps++; this.setAtt(ws, { ...a, v: cls.v, hh: cls.hh, u: cls.u }); }
  }

  // ---------------------------------------------------------------- change notification + coalesced flush
  // `state` (when the caller has it): a casual round or a parent without spectators returns at once.
  changed(urgent: boolean, state?: any) {
    if (state && state.tourParent) this.maybeBumpParent(String(state.tourParent));
    if (state && !state.tournament) return;
    if (!this.sockets().length) { this.classes.clear(); return; }
    this.dirty = true;
    const gap = Math.max(this.gapMs, Math.min(10000, this.lastCost * 4));
    const wait = urgent ? 0 : Math.max(0, this.lastFlush + gap - Date.now());
    if (wait === 0) { if (this.timer) { clearTimeout(this.timer); this.timer = null; } void this.flush(false); return; }
    if (!this.timer) this.timer = setTimeout(() => { this.timer = null; void this.flush(false); }, wait);
  }

  async flush(force: boolean): Promise<void> {
    while (this.running) { this.dirty = true; await this.running; if (!force) return; }
    const t0 = Date.now();
    this.running = this.run().catch(() => { /* the next change retries */ });
    try { await this.running; } finally { this.running = null; }
    // Adaptive gap: a fan-out that took d ms waits at least 4d before the next one (capped at 10 s), so under load the
    // object spends at most ~20% of its time on spectators and scoring keeps priority.
    this.lastCost = Date.now() - t0;
    if (this.dirty && !this.timer) this.changed(false);
  }

  async projectClass(L: { t: any; eng: any; state: any }, a: SpectAtt): Promise<any> {
    const t0 = Date.now();
    let d: any;
    if (a.k === "watch" || a.k === "tv") { // CUP9: the display board is the same minimal public payload as the link
      const { publicPayload, shareOf } = await import("./tourShare.ts");
      d = await publicPayload(L.eng, L.t, shareOf(L.t).names);
      delete d.updated;
      d = publicWatch(d); // PRIV8
    } else {
      const me = a.p ? L.t.entries?.[a.p] || null : null;
      d = await L.eng.view(L.t, { me, staff: !!a.s });
      // Exactly the fields tournamentRoutes adds to the HTTP view (incl. COURSE-COMP owner / private organizer).
      if (d && d.ok) { const { ownerOf, publicOwner } = await import("./facilityAuth.ts"); d.role = a.r || null; d.canManage = (!!a.r && can(a.r as any, "manageEvents")) || !!a.o; d.canBoard = (!!a.r && can(a.r as any, "runBoard")) || !!a.o; d.orgId = L.state.orgId || null; d.owner = publicOwner(ownerOf("tournament", L.state)); d.organizer = !!a.o; }
      if (!a.s && !a.o) d = publicEvent(d); // PRIV8 — same allowlist as the HTTP view (snapshots and every delta derive from it)
    }
    this.stats.projections++; this.stats.projMs += Date.now() - t0;
    return d;
  }

  private async run() {
    this.dirty = false; this.lastFlush = Date.now(); this.stats.flushes++;
    const socks = this.sockets();
    if (!socks.length) { this.classes.clear(); return; }
    const L = await this.load();
    const now = Date.now();
    const groups = new Map<string, { a: SpectAtt; ws: WebSocket }[]>();
    for (const ws of socks) {
      const a = this.att(ws); if (!a) { try { ws.close(4400, "bad"); } catch { /* */ } continue; }
      const deny = L ? this.authFor(a, L.t, now) : (["ended", 4404] as [string, number]);
      if (deny) { this.bye(ws, deny[0], deny[1]); continue; }
      (groups.get(a.c) || groups.set(a.c, []).get(a.c)!).push({ a, ws });
    }
    for (const c of [...this.classes.keys()]) if (!groups.has(c)) this.classes.delete(c);
    if (!L) return;
    for (const [c, list] of groups) {
      const d = await this.projectClass(L, list[0].a);
      const json = JSON.stringify(d); const hh = hash53(json);
      let cls = this.classes.get(c);
      if (!cls) {
        // New class, or a woken object: adopt the version a socket already holds when its content is identical.
        const held = list.find((x) => x.a.hh === hh && typeof x.a.v === "number");
        cls = held ? { v: held.a.v!, data: d, hh, u: held.a.u || now } : { v: now, data: d, hh, u: now };
        if (held) this.stats.adopted++;
        this.classes.set(c, cls);
        for (const x of list) { if (x.a.v === cls.v && x.a.hh === hh) { this.stats.skipped++; continue; } this.snapTo(x.ws, x.a, cls); }
        continue;
      }
      if (cls.hh === hh) { for (const x of list) if (x.a.v !== cls.v) this.snapTo(x.ws, x.a, cls); else this.stats.skipped++; continue; }
      const prev = cls;
      const ops = diffJson(prev.data, d);
      const u = now;
      if (ops.length && prev.data && typeof prev.data === "object" && a_watch(list[0].a)) ops.push([["updated"], u]);
      const next: Cls = { v: prev.v + 1, data: d, hh, u };
      this.classes.set(c, next);
      const frame = JSON.stringify({ t: "d", f: prev.v, v: next.v, o: ops });
      const useSnap = frame.length > json.length * 0.7;
      let i = 0;
      for (const x of list) {
        // Yield to queued scoring requests every 25 sends so a large fan-out never holds up a golfer's ack.
        if (++i % 25 === 0) await new Promise((r) => setTimeout(r, 0));
        if (!useSnap && x.a.v === prev.v) { if (this.send(x.ws, frame)) { this.stats.deltas++; this.setAtt(x.ws, { ...x.a, v: next.v, hh, u }); } }
        else this.snapTo(x.ws, x.a, next);
      }
    }
  }

  // ---------------------------------------------------------------- inbound (only {t:"snap"}; "ping" is auto-answered)
  async onMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    this.stats.inbound++;
    const a = this.att(ws); if (!a) { try { ws.close(4400, "bad"); } catch { /* */ } return; }
    const now = Date.now();
    const w = a.w && now - a.w < MSG_WINDOW ? a.w : now, n = (w === a.w ? a.n || 0 : 0) + 1;
    a.w = w; a.n = n; this.setAtt(ws, a);
    if (n > MSG_BUDGET || typeof message !== "string" || message.length > 200) { this.bye(ws, "busy", 4429); return; }
    if (message === "ping") { this.send(ws, "pong"); return; }
    let m: any; try { m = JSON.parse(message); } catch { return; }
    if (m && m.t === "snap") {
      const cls = this.classes.get(a.c);
      if (cls && !this.dirty) this.snapTo(ws, { ...a, v: undefined }, cls);
      else { this.setAtt(ws, { ...a, v: undefined, hh: undefined }); await this.flush(true); }
    }
  }

  // ---------------------------------------------------------------- multi-round: later rounds' scores live in a child object
  // The parent tells the current child round (at most every 5 minutes, only while it has spectators) that it is being
  // watched; a watched child pings the parent at most every 5 s while its state changes. No spectators = no pings.
  private noteInterest(t: any) {
    try {
      const r = t.rounds?.[(t.cur || 1) - 1];
      if (!r || r.n < 2 || !r.code || Date.now() - this.lastInterest < 5 * 60000) return;
      this.lastInterest = Date.now();
      const stub = this.gr.env.GOLF_ROUND.get(this.gr.env.GOLF_ROUND.idFromName(String(r.code)));
      const p = stub.fetch("https://do/spect/interest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ until: Date.now() + 10 * 60000 }) }).catch(() => null);
      try { this.gr.ctx.waitUntil?.(p); } catch { /* */ }
    } catch { /* best effort */ }
  }
  private maybeBumpParent(parent: string) {
    void (async () => {
      if (this.interestUntil === null) this.interestUntil = Number(await this.gr.ctx.storage.get("spect:int")) || 0;
      if (!this.interestUntil || this.interestUntil < Date.now()) return;
      const fire = () => { this.lastBump = Date.now(); this.stats.bumps++; void this.gr.env.GOLF_ROUND.get(this.gr.env.GOLF_ROUND.idFromName(parent)).fetch("https://do/spect/bump", { method: "POST" }).catch(() => null); };
      const wait = this.lastBump + 5000 - Date.now();
      if (wait <= 0) fire(); else if (!this.bumpTimer) this.bumpTimer = setTimeout(() => { this.bumpTimer = null; fire(); }, wait);
    })().catch(() => {});
  }
}
const a_watch = (a: SpectAtt) => a.k === "watch" || a.k === "tv";
const isOfficial = (s: unknown) => s === "finalized" || s === "corrected"; // CUP9 — same as src/lib/tournament.ts (kept local: this module loads under node strip-types)
// CUP9 — mirrors tourShare.ts x/display: on the display while live, and official results for 24 h.
function displayable(t: any, orgId: string, now: number): boolean {
  const sh = { display: false, ...((t && t.share) || {}) };
  if (!t || !sh.display || orgId !== String(t.orgId || "") || t.status === "draft" || t.status === "cancelled") return false;
  if (isOfficial(t.status)) return (Number(t.official?.at) || 0) >= now - 86400000;
  return ["in_progress", "resumed", "suspended"].includes(t.status);
}

// GolfRound wraps its ctx with this so an UNTAGGED getWebSockets() (every round broadcast, relay, retire loop)
// never includes a spectator socket. Tagged calls, and every other member, pass straight through.
export function spectCtx<T>(ctx: T): T {
  return new Proxy(ctx as any, {
    get(target, prop) {
      if (prop === "getWebSockets") return (tag?: string) => tag ? target.getWebSockets(tag) : target.getWebSockets().filter((ws: WebSocket) => !SpectHub.isSpect(target, ws));
      const v = target[prop];
      return typeof v === "function" ? v.bind(target) : v;
    },
  }) as T;
}
