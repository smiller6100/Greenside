// P12 final (workstream H) — operational visibility with NO paid service.
//
//   GET /api/admin/health   read-only (platform data-admin or owner). One request to the global CourseCatalog object
//                           returns counts, queue sizes, provider outcome counts and (when switched on) request
//                           and error counts. It writes nothing and changes nothing.
//
// What is always available (already recorded by earlier packages, at no extra cost):
//   - catalog counts (courses, hidden records, saved hole maps), the open work queues (Mapping Center tasks, golfer
//     pin suggestions, card conflicts, unpublished map drafts, live rounds registered for the clubhouse board);
//   - daily counters: rounds started, scorecard scans, and each LIVE OpenStreetMap lookup outcome.
//
// What is OFF unless `OPS_METRICS=on` is set (owner decision; it adds a small number of Durable Object requests):
//   - a request / 5xx / 429 / uncaught-exception counter. Each Worker isolate counts in memory and writes its
//     totals to the catalog at most once every FLUSH_MS (one DO request per isolate per minute while it is serving
//     traffic; nothing when idle). Counts still in memory when an isolate is evicted are lost, so the figures are a
//     LOWER BOUND and are labelled as such.

export const opsOn = (env: any): boolean => String(env?.OPS_METRICS || "").trim().toLowerCase() === "on";
const FLUSH_MS = 60000;
const pending: Record<string, number> = {};
let lastFlush = 0;
export const OPS_TYPES = ["req", "req_api", "req_5xx", "req_429", "req_exc"] as const;

/** Count one finished request (in memory). Never throws. */
export function opsCount(path: string, status: number, threw: boolean): void {
  try {
    pending.req = (pending.req || 0) + 1;
    if (path.startsWith("/api/")) pending.req_api = (pending.req_api || 0) + 1;
    if (threw) pending.req_exc = (pending.req_exc || 0) + 1;
    else if (status >= 500) pending.req_5xx = (pending.req_5xx || 0) + 1;
    else if (status === 429) pending.req_429 = (pending.req_429 || 0) + 1;
  } catch { /* a counter never affects a request */ }
}
/** Hand the in-memory totals to the catalog, at most once per FLUSH_MS (or at once when `force`). */
export function opsFlush(send: (counts: Record<string, number>) => Promise<unknown>, ctx: { waitUntil(p: Promise<unknown>): void }, now: number, force = false): void {
  try {
    if (!force && now - lastFlush < FLUSH_MS) return;
    const counts: Record<string, number> = {}; let any = false;
    for (const k of OPS_TYPES) if (pending[k]) { counts[k] = pending[k]; pending[k] = 0; any = true; }
    lastFlush = now;
    if (any) ctx.waitUntil(send(counts).catch(() => { /* lost counts only make the lower bound lower */ }));
  } catch { /* */ }
}

/** The CourseCatalog side of the flush: add the isolate's totals to today's counters. */
export function opsFlushDO(sql: any, b: any): Response {
  const day = new Date().toISOString().slice(0, 10);
  for (const k of OPS_TYPES) {
    const n = Math.floor(Number(b?.counts?.[k]) || 0);
    if (n > 0) sql.exec("INSERT INTO metrics (day,type,n) VALUES (?,?,?) ON CONFLICT(day,type) DO UPDATE SET n = n + excluded.n", day, k, Math.min(n, 10_000_000));
  }
  return Response.json({ ok: true });
}

/** The CourseCatalog side of the health read. Every figure is a plain COUNT / SUM; a table that does not exist yet
 *  (its feature has never been used in this deployment) reads as null, never as an invented zero. */
export function opsHealthDO(sql: any, env: any, storageBytes: number | null): Response {
  const cnt = (q: string, ...a: any[]): number | null => { try { return Number((sql.exec(q, ...a).toArray()[0] as any)?.c) || 0; } catch { return null; } };
  const dayStr = (back: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - back); return d.toISOString().slice(0, 10); };
  const today = dayStr(0), d7 = dayStr(6), d30 = dayStr(29);
  const byType = (from: string): Record<string, number> => { const o: Record<string, number> = {}; try { for (const r of sql.exec("SELECT type, SUM(n) AS s FROM metrics WHERE day >= ? GROUP BY type", from).toArray() as any[]) o[String(r.type)] = Number(r.s) || 0; } catch { /* */ } return o; };
  const m1 = byType(today), m7 = byType(d7), m30 = byType(d30);
  const win = (k: string) => ({ today: m1[k] || 0, d7: m7[k] || 0, d30: m30[k] || 0 });
  const provider = (m: Record<string, number>) => { const ok = m.map_ok || 0, none = m.map_none || 0, unavailable = m.map_unavail || 0, withheld = m.map_withheld || 0; const total = ok + none + unavailable + withheld; return { ok, none, unavailable, withheld, total, unavailableRate: total ? Math.round((unavailable / total) * 10000) / 10000 : null }; };
  const on = opsOn(env);
  const reqs = (m: Record<string, number>) => { const total = m.req || 0, e5 = m.req_5xx || 0, exc = m.req_exc || 0; return { total, api: m.req_api || 0, status5xx: e5, status429: m.req_429 || 0, exceptions: exc, errorRate: total ? Math.round(((e5 + exc) / total) * 10000) / 10000 : null }; };
  return Response.json({
    ok: true, at: Date.now(), readOnly: true,
    counts: {
      courses: cnt("SELECT COUNT(*) AS c FROM courses WHERE merged_into IS NULL"),
      coursesHidden: cnt("SELECT COUNT(*) AS c FROM courses WHERE merged_into IS NOT NULL"),
      holeMaps: cnt("SELECT COUNT(*) AS c FROM holemaps"),
      platformAdministrators: cnt("SELECT COUNT(*) AS c FROM platform_admins WHERE active = 1"),
      entitlementOverrides: cnt("SELECT COUNT(*) AS c FROM entitlement_overrides"),
      auditRows: cnt("SELECT COUNT(*) AS c FROM mapaudit"),
    },
    queues: {
      mappingTasksOpen: cnt("SELECT COUNT(*) AS c FROM mc_task WHERE status IN ('open','in-progress')"),
      pinSuggestionsOpen: cnt("SELECT COUNT(*) AS c FROM mapsuggest WHERE status = 'open'"),
      cardConflictsOpen: cnt("SELECT COUNT(*) AS c FROM course_conflicts WHERE resolved = 0"),
      mapDrafts: cnt("SELECT COUNT(*) AS c FROM mapdraft"),
      liveRoundsRegistered: cnt("SELECT COUNT(*) AS c FROM active_rounds"),
    },
    usage: { roundsStarted: win("round"), playersInRounds: win("players"), scorecardScans: win("scan") },
    // One count per LIVE OpenStreetMap lookup (a saved map costs nothing and is not counted).
    providerRequests: { provider: "OpenStreetMap (Overpass)", today: provider(m1), d7: provider(m7), d30: provider(m30) },
    requests: on
      ? { enabled: true, lowerBound: true, note: "Counted per Worker isolate and written once a minute; counts held by an evicted isolate are lost.", today: reqs(m1), d7: reqs(m7), d30: reqs(m30) }
      : { enabled: false, note: "Request and error counting is off. Set OPS_METRICS=on to enable it (about one Durable Object request per active isolate per minute)." },
    storage: { catalogDatabaseBytes: storageBytes },
    notMeasuredHere: ["per-round, per-league, per-cup and per-club object counts (Cloudflare dashboard: Durable Objects)", "CPU time and wall time (Cloudflare dashboard: Workers analytics)", "rate-limit bucket sizes (each bucket is its own object and deletes itself when idle)"],
  }, { headers: { "cache-control": "no-store" } });
}
