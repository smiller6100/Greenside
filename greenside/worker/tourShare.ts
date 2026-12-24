/// <reference types="@cloudflare/workers-types" />
// WS-T5 (T5) — shared tournament surfaces, inside the tournament's own GolfRound object (no new DO class):
//
//   spectator link   a public, read-only, REVOCABLE leaderboard. The raw key is minted by the Worker and shown to
//                    the organizer once; only its SHA-256 is stored here (and, as a pointer to this event, in the
//                    club's Organization object). The link never carries the event code (the code is the entrants'
//                    and staff's key to the full event page and the round itself).
//   clubhouse display the club's existing display link (#/tv/<org>/<key>, pace2) also rotates through the club's
//                    live tournaments that the organizer put on the display.
//   privacy          names on these surfaces follow the organizer's setting: full names, initials only, or names
//                    only for golfers who consented (initials for everyone else — the default).
//   series identity  a guest proves the same device across events with a device-held series pass (hash stored);
//                    accounts are keyed by an opaque account hash (tourPairings.seriesRowsOf).
// The payload is MINIMAL: event name, status, positions, display names, to-par and thru — no codes, golfer ids,
// accounts, handicaps, groups, tee times or hole-by-hole cards.
import { hashEq } from "./registration.ts";
import { thruLabel } from "../src/lib/tourFormats.ts";
import { isOfficial } from "../src/lib/tournament.ts";
import { fmtToPar } from "../src/lib/golf.ts";
import type { Tour, TourEngine, TourEntry } from "./tournament.ts";
import { publicWatch } from "./publicSchemas.ts"; // PRIV8
import { redactView, handleT6X, sideName } from "./tourT6.ts"; // T6 — event-page privacy, golfer concessions

const H = { "cache-control": "no-store" } as const;
const J = (d: any, status = 200) => Response.json(d, { status, headers: H });
export type NamesMode = "full" | "initials" | "consent";
export interface Share { names: NamesMode; display: boolean; spec: { hash: string; at: number; by: string } | null }
export const shareOf = (t: Tour): Share => ({ names: "consent", display: false, spec: null, ...(((t as any).share) || {}) });
const MAX_ROWS = 80;

export function initials(name: string): string {
  const p = String(name || "").trim().split(/\s+/).filter(Boolean);
  return p.length ? p.map((w) => w[0].toUpperCase() + ".").join("") : "—";
}
export function displayName(t: Tour, pid: string, mode: NamesMode): string {
  const e: TourEntry | undefined = t.entries[pid]; if (!e) return "—";
  if (mode === "full" || (mode === "consent" && (e as any).showName)) return e.name;
  return initials(e.name);
}

// ---------------------------------------------------------------- organizer actions (called from tourMatch.adminT4)
export async function adminShare(_gr: any, eng: TourEngine, t: Tour, b: any, action: string, finish: (t: Tour, extra?: any) => Promise<Response>): Promise<Response | null> {
  const actor = String(b.actorId);
  const sh = shareOf(t);
  if (action === "shareSettings") {
    const names: NamesMode = b.names === "full" || b.names === "initials" ? b.names : b.names === "consent" ? "consent" : sh.names;
    const display = typeof b.display === "boolean" ? b.display : sh.display;
    (t as any).share = { ...sh, names, display };
    eng.audit(actor, "share-settings", { names, display });
    return finish(t);
  }
  if (action === "spectateKey") {
    const hash = String(b.specHash || "");
    if (!/^[0-9a-f]{64}$/.test(hash)) return J({ ok: false, error: "missing" }, 400);
    if (t.status === "cancelled") return J({ ok: false, error: "tournament-cancelled" }, 409);
    (t as any).share = { ...sh, spec: { hash, at: Date.now(), by: actor } };
    eng.audit(actor, sh.spec ? "spectator-link-rotated" : "spectator-link-created", {});
    return finish(t);
  }
  if (action === "spectateRevoke") {
    if (!sh.spec) return J({ ok: false, error: "no-link" }, 409);
    (t as any).share = { ...sh, spec: null };
    eng.audit(actor, "spectator-link-revoked", {});
    return finish(t);
  }
  return null;
}

export function viewShare(t: Tour, view: any, o: { staff: boolean; groupOf?: Record<string, string | null> }) {
  const sh = shareOf(t);
  view.share = o.staff ? { names: sh.names, display: sh.display, spectator: !!sh.spec, spectatorAt: sh.spec?.at || null } : { names: sh.names };
  if (view.me) { const e = t.entries[view.me.pid]; view.me.showName = !!(e as any)?.showName; view.me.seriesLinked = !!(e as any)?.seriesKey || e?.kind === "account"; }
  redactView(t, view, { staff: o.staff, groupOf: o.groupOf || {} }); // T6 — the name setting applies to the event page too
}

// ---------------------------------------------------------------- the minimal public payload
export async function publicPayload(eng: TourEngine, t: Tour, mode: NamesMode): Promise<any> {
  const v: any = await eng.view(t, { staff: false });
  // TOUR7 — a pairs bracket (four-ball / foursomes) names each side by its golfers' display names (was "—")
  const nm = (pid: string | null | undefined) => (pid ? (t.entries[pid] ? displayName(t, pid, mode) : sideName(t, pid, (p) => displayName(t, p, mode))) : null);
  const cur = v.rounds?.[v.cur - 1];
  const out: any = { ok: true, name: t.cfg.name, status: t.status, official: isOfficial(t.status), updated: Date.now(),
    round: { n: v.cur, of: v.rounds?.length || 1, status: cur?.status || null }, course: (t.frozen?.course || t.cfg.course)?.name || "",
    format: t.cfg.match ? "match" : t.cfg.team ? "team" : "stroke", series: t.cfg.series || null /* T6 */ };
  if (t.cfg.match) {
    const b = v.match?.bracket;
    out.bracket = b ? { names: b.names, champion: nm(b.champion), matches: b.matches.map((rs: any[]) => rs.map((c) => ({ a: nm(c.a), b: nm(c.b), winner: c.winner ? (c.winner === c.a ? "a" : "b") : null, leader: c.leader ? (c.leader === c.a ? "a" : "b") : null, bye: c.bye, label: c.label }))) } : null;
    return publicWatch(out); // PRIV8
  }
  if (t.cfg.team && v.team) {
    out.team = { label: v.team.label, boards: v.team.boards.map((bd: any) => ({ competition: bd.competition, rows: bd.rows.slice(0, MAX_ROWS).map((r: any) => ({ pos: r.posLabel, name: r.pids.map((p: string) => nm(p)).join(" / "), toPar: r.out ? "NR" : r.thru ? fmtToPar(r.toPar) : "–", thru: r.complete ? "F" : r.thru ? String(r.thru) : "–" })) })) };
    return publicWatch(out); // PRIV8
  }
  const off = v.official;
  const boards: any[] = v.multi ? (off?.agg || v.agg || []) : (off?.boards || v.boards || []);
  out.boards = boards.map((bd: any) => ({ competition: bd.competition, flight: bd.flight, rows: bd.rows.slice(0, MAX_ROWS).map((r: any) => ({
    pos: r.posLabel, name: nm(r.pid), toPar: r.status && r.status !== "active" ? String(r.posLabel || r.status).toUpperCase() : r.thru || r.started ? fmtToPar(r.toPar) : "–",
    thru: v.multi ? (r.complete ? "F" : r.thru ? String(r.thru) : "–") : thruLabel(r.thru, r.complete, r.start ?? null, v.firstHole ?? null) })) }));
  return publicWatch(out); // PRIV8 — the link and display boards are rebuilt from the WATCH_PUBLIC allowlist
}

// ---------------------------------------------------------------- DO-side segments (tournament.ts handleTour "x/…")
export async function handleTourX(gr: any, eng: TourEngine, seg: string, b: any, h: { locked: (fn: () => Promise<Response>) => Promise<Response>; finish: (t: Tour, extra?: any) => Promise<Response>; resolveMe: (t: Tour) => Promise<TourEntry | null> }): Promise<Response> {
  void gr;
  { const t6 = await handleT6X(eng, seg, b, h); if (t6) return t6; } // T6 — x/concede, x/round-names
  if (seg === "spectate") {
    const t = await eng.load(); if (!t) return J({ ok: false, error: "not-found" }, 404);
    const sh = shareOf(t);
    if (!sh.spec || !hashEq(String(b.hash || ""), sh.spec.hash)) return J({ ok: false, error: "forbidden" }, 403);
    if (t.status === "draft") return J({ ok: false, error: "forbidden" }, 403);
    return J(await publicPayload(eng, t, sh.names));
  }
  if (seg === "course-ref") { // GAP3 — which catalog course the event is played on (same key check as x/spectate; ids only)
    const t = await eng.load(); if (!t) return J({ ok: false, error: "not-found" }, 404);
    const sh = shareOf(t);
    if (!sh.spec || !hashEq(String(b.hash || ""), sh.spec.hash) || t.status === "draft") return J({ ok: false, error: "forbidden" }, 403);
    const c: any = t.frozen?.course || t.cfg.course || null;
    return J({ ok: true, courseId: c?.id ? String(c.id).slice(0, 80) : null, nines: Array.isArray(c?.nines) ? c.nines.slice(0, 2).map((x: any) => String(x).slice(0, 40)) : null });
  }
  if (seg === "display") {
    const t = await eng.load(); if (!t) return J({ ok: false, error: "not-found" }, 404);
    const sh = shareOf(t);
    if (!sh.display || String(b.orgId || "") !== t.orgId || t.status === "draft" || t.status === "cancelled") return J({ ok: false, error: "off" }, 403);
    // live events, and official results for 24 h
    if (isOfficial(t.status) && (t.official?.at || 0) < Date.now() - 86400000) return J({ ok: false, error: "off" }, 403);
    if (!isOfficial(t.status) && !["in_progress", "resumed", "suspended"].includes(t.status)) return J({ ok: false, error: "off" }, 403);
    return J(await publicPayload(eng, t, sh.names));
  }
  if (seg === "consent" || seg === "series-link") {
    return h.locked(async () => {
      const t = await eng.load(); if (!t) return J({ ok: false, error: "not-a-tournament" }, 404);
      const me = await h.resolveMe(t); if (!me) return J({ ok: false, error: "not-entered" }, 403);
      if (seg === "consent") {
        (me as any).showName = b.on === true;
        eng.audit(me.accountId || "guest", "name-consent", { pid: me.pid, on: b.on === true });
        return h.finish(t, { showName: b.on === true });
      }
      if (me.kind !== "guest") return J({ ok: true, linked: true });
      const ph = String(b.proofHash || ""); if (!/^[0-9a-f]{64}$/.test(ph)) return J({ ok: false, error: "missing" }, 400);
      if ((me as any).seriesKey === ph) return J({ ok: true, linked: true });
      (me as any).seriesKey = ph;
      eng.audit("guest", "series-pass-linked", { pid: me.pid });
      return h.finish(t, { linked: true });
    });
  }
  return J({ ok: false, error: "bad-request" }, 400);
}
