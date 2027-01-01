/// <reference types="@cloudflare/workers-types" />
// TOUR7 — tournament live-round privacy: ONE projection used by the round socket (initial frame, legacy full frames,
// delta frames, snapshot requests, reconnects, re-identification) and by the plain HTTP read (worker/tourT6Routes.ts).
//
// Before TOUR7 a tournament round's socket sent the whole state on connect, before the golfer identified, and every
// later broadcast (full frame or delta) went to every socket alike. The T6 name policy applied to HTTP only.
//
// Audiences (worker-side, from the socket's hibernation attachment; nothing the client claims is trusted):
//   unidentified   a socket that has not sent `identify`: NOTHING is sent (no state, no delta, no snapshot)
//   staff          the round's coordinator token (organizer tooling): the state as stored
//   entrant        a verified golfer (live per-player key, on this round's roster): full names for their circle
//                  (own group, four-ball/foursomes partner, team) and the organizer's name setting for everyone
//                  else; statistics (putts, fairways, provenance) for their own group only; chat
//   visitor        anyone else who identified (code holder, unverified, revoked or rotated key, removed golfer,
//                  signed-out device after an account switch): names by the organizer's setting, no statistics,
//                  no chat, no registration ids. Scores stay: the event page shows every card to code holders.
// Registration ids (gid) are never sent to non-staff.
//
// The name setting and the circles come from the tournament record (round 1 lives in the tournament's own object)
// or, for a later round, from the `priv` block of the parent's projection (tournament.ts projection()), which the
// parent re-delivers whenever it changes (consent, setting, pairs, teams). Missing context fails closed: initials.
// Same rule as src/lib/tourT6.ts initialsOf; kept local so GolfRound's import graph stays free of the
// client tournament modules (some import without extensions, which node --experimental-strip-types rejects).
function initialsOf(name: string): string {
  const p = String(name || "").trim().split(/\s+/).filter(Boolean);
  return p.length ? p.map((w) => w[0].toUpperCase() + ".").join("") : "\u2014";
}
import type { DeltaOp } from "../src/lib/roundDelta.ts";
import { ROUND_PUBLIC, shape, shapeOps } from "./publicSchemas.ts"; // PRIV8 — explicit allowlist

export type NamesMode = "full" | "initials" | "consent";
// off: golfers who are no longer competing (withdrawn, disqualified, no card, waitlisted): their device keeps a
// visitor's view only.
export type TourPriv = { v: 1; mode: NamesMode; show: string[]; links: Record<string, string[]>; off: string[] };
export const FAIL_CLOSED: TourPriv = { v: 1, mode: "initials", show: [], links: {}, off: [] };

// The privacy context of a tournament record (raw stored record is fine; every field is read defensively).
export function privOfTour(t: any): TourPriv {
  if (!t || typeof t !== "object") return FAIL_CLOSED;
  const m = t.share?.names; const mode: NamesMode = m === "full" || m === "initials" ? m : "consent";
  const show = Object.values<any>(t.entries || {}).filter((e) => e && e.showName && typeof e.pid === "string").map((e) => String(e.pid)).sort();
  const links: Record<string, string[]> = {};
  const add = (ps: any) => {
    if (!Array.isArray(ps)) return;
    const ids = ps.map(String);
    for (const p of ids) { const o = ids.filter((q) => q !== p); if (o.length) links[p] = [...new Set([...(links[p] || []), ...o])].sort(); }
  };
  const kind = t.cfg?.match?.kind;
  if ((kind === "fourball" || kind === "foursomes") && t.pairs && typeof t.pairs === "object") for (const ps of Object.values(t.pairs)) add(ps);
  if (t.cfg?.team && Array.isArray(t.teamRoster)) for (const tm of t.teamRoster) add(tm?.pids);
  const off = Object.values<any>(t.entries || {}).filter((e) => e && typeof e.pid === "string" && (e.wait || (e.status && e.status !== "active"))).map((e) => String(e.pid)).sort();
  return { v: 1, mode, show, links, off };
}
export function normPriv(p: any): TourPriv {
  if (!p || p.v !== 1) return FAIL_CLOSED;
  const mode: NamesMode = p.mode === "full" || p.mode === "consent" ? p.mode : "initials";
  const links: Record<string, string[]> = {};
  if (p.links && typeof p.links === "object") for (const [k, v] of Object.entries<any>(p.links)) if (Array.isArray(v)) links[k] = v.map(String);
  return { v: 1, mode, show: Array.isArray(p.show) ? p.show.map(String) : [], links, off: Array.isArray(p.off) ? p.off.map(String) : [] };
}

// ---------------------------------------------------------------- the projection (pure)
export type Lens = {
  name: (pid: string, full: string) => string;   // the display name this viewer gets
  stat: (pid: string) => boolean;                 // may this viewer see the player's statistics?
  chat: boolean;
};
export const maskedBy = (priv: TourPriv) => {
  const show = new Set(priv.show);
  return (pid: string, full: string) => (priv.mode === "full" || (priv.mode === "consent" && show.has(pid)) ? full : initialsOf(full));
};
const pick = (o: any, keep: (pid: string) => boolean) => {
  if (!o || typeof o !== "object") return o;
  const out: Record<string, any> = {};
  for (const k of Object.keys(o)) if (keep(k)) out[k] = o[k];
  return out;
};
// cellMeta keys: score:<pid>:<hole>, stat:<key>:<pid>:<hole>, team:<group>:<hole>
const statCellPid = (k: string): string | null => { if (!k.startsWith("stat:")) return null; const p = k.split(":"); return p.length >= 4 ? p[2] : null; };

export function projectState(st: any, lens: Lens): any {
  if (!st || typeof st !== "object") return st;
  const out: any = { ...st };
  if (Array.isArray(st.players)) out.players = st.players.map((p: any) => { if (!p || typeof p !== "object") return p; const { gid: _g, ...rest } = p; void _g; return { ...rest, name: lens.name(String(p.id || ""), String(p.name || "")) }; });
  if (st.stats) out.stats = pick(st.stats, lens.stat);
  if (st.statBy) out.statBy = pick(st.statBy, lens.stat);
  if (st.cellMeta) out.cellMeta = pick(st.cellMeta, (k) => { const p = statCellPid(k); return p == null || lens.stat(p); });
  if (!lens.chat) delete out.chat;
  return shape(out, ROUND_PUBLIC); // PRIV8 — rebuilt from the allowlist: an unlisted field never reaches an entrant or visitor
}
// A delta for the full state, narrowed for one viewer. null: this viewer needs a fresh snapshot instead (the roster
// changed, so names or the viewer's circle may have changed).
export function projectOps(ops: DeltaOp[], lens: Lens, next: any): DeltaOp[] | null {
  const out: DeltaOp[] = [];
  for (const op of ops) {
    const path = op[0];
    if (!path.length || path[0] === "players") return null;
    const top = path[0];
    if (top === "stats" || top === "statBy") {
      if (path.length === 1) { out.push(op.length === 2 ? [path, pick(next?.[top], lens.stat)] : op); continue; }
      if (lens.stat(path[1])) out.push(op);
      continue;
    }
    if (top === "cellMeta") {
      if (path.length === 1) { out.push(op.length === 2 ? [path, pick(next?.cellMeta, (k) => { const p = statCellPid(k); return p == null || lens.stat(p); })] : op); continue; }
      const p = statCellPid(path[1]); if (p == null || lens.stat(p)) out.push(op);
      continue;
    }
    if (top === "chat" && !lens.chat) continue;
    out.push(op);
  }
  return shapeOps(out, ROUND_PUBLIC); // PRIV8 — same allowlist as the snapshot (null: send a snapshot)
}

// ---------------------------------------------------------------- per-socket audiences (GolfRound)
type Ident = { pid: string; coord: boolean; verified: boolean; skv: string };
type Host = { ctx: DurableObjectState; ident(ws: WebSocket): Ident; delta: any };
type Aud = { kind: "staff" } | { kind: "visitor" } | { kind: "entrant"; group: string | null; self: string; links: string[] };

export class TourLive {
  private host: Host;
  priv: TourPriv | null = null;          // null: not loaded (fails closed while loading)
  private loading: Promise<void> | null = null;
  private auds = new Map<string, Aud>();
  constructor(host: Host) { this.host = host; }

  active(st: any): boolean { return !!st?.tournament; }

  async load(): Promise<void> {
    const s = this.host.ctx.storage;
    const st: any = await s.get("state");
    if (!st?.tournament) { this.priv = FAIL_CLOSED; return; }
    if (st.tourParent) { const c: any = await s.get("tourChild"); this.priv = normPriv(c?.p?.priv); }
    else { const t: any = await s.get("tour"); this.priv = t ? privOfTour(t) : FAIL_CLOSED; }
  }
  async ensure(): Promise<void> {
    if (this.priv) return;
    if (!this.loading) this.loading = this.load().finally(() => { this.loading = null; });
    await this.loading;
  }
  // The tournament record or the projection changed: reload, and when the context differs send every identified
  // socket a fresh snapshot (names and circles may have changed with no change to the round state itself).
  async changed(): Promise<void> {
    const before = JSON.stringify(this.priv);
    await this.load();
    if (JSON.stringify(this.priv) === before) return;
    const st: any = await this.host.ctx.storage.get("state");
    if (st && this.active(st) && !st.retired) this.host.delta.reproject(st);
  }

  private player(st: any, pid: string): any { return Array.isArray(st?.players) ? st.players.find((p: any) => p && p.id === pid) : null; }
  private hasAttachment(ws: WebSocket): boolean { try { const a = ws.deserializeAttachment(); return !!a && typeof a === "object"; } catch { return false; } }

  // The audience key for a socket against state `st` (null = not identified: send nothing).
  audience(ws: WebSocket, st: any): string | null {
    if (!this.priv) void this.ensure().then(() => this.changed()).catch(() => {});
    if (!this.hasAttachment(ws)) return null;
    const who = this.host.ident(ws);
    if (who.coord) { this.auds.set("s", { kind: "staff" }); return "s"; }
    const me = who.pid && who.verified && who.skv && !(this.priv?.off || []).includes(who.pid) ? this.player(st, who.pid) : null;
    if (!me) { this.auds.set("v", { kind: "visitor" }); return "v"; }
    const group = me.group != null && me.group !== "" ? String(me.group) : null;
    const links = (this.priv?.links?.[who.pid] || []).slice().sort();
    const key = "e:" + (group != null ? "g" + group : "p" + who.pid) + "|" + links.join(",");
    if (!this.auds.has(key)) this.auds.set(key, { kind: "entrant", group, self: who.pid, links });
    return key;
  }

  lens(aud: string, st: any): Lens | null {
    const a = this.auds.get(aud);
    if (!a || a.kind === "staff") return null;
    const priv = this.priv || FAIL_CLOSED;
    const masked = maskedBy(priv);
    if (a.kind === "visitor") return { name: masked, stat: () => false, chat: false };
    const mates = new Set<string>([a.self]);
    if (a.group != null) for (const p of st?.players || []) if (p && String(p.group ?? "") === a.group) mates.add(String(p.id));
    const circle = new Set<string>([...mates, ...a.links]);
    return { name: (pid, full) => (circle.has(pid) ? full : masked(pid, full)), stat: (pid) => mates.has(pid), chat: true };
  }
  view(aud: string, st: any): any { const l = this.lens(aud, st); return l ? projectState(st, l) : st; }
  filter(aud: string, ops: DeltaOp[], st: any): DeltaOp[] | null { const l = this.lens(aud, st); return l ? projectOps(ops, l, st) : ops; }
  // Chat goes to staff and entrants only.
  chatTo(ws: WebSocket, st: any): boolean { const a = this.audience(ws, st); return a === "s" || (!!a && a.startsWith("e:")); }
}
