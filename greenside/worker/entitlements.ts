// P12 final (workstream H) — THE feature-entitlement layer. One place decides whether a subject (an account or a
// Course Management organization) may use a commercial feature. NO payment provider is involved and nothing here
// charges anyone: this is the server-side seam a future subscription would feed.
//
// TODAY EVERYTHING IS GRANTED. Every plan grants every feature (PLAN_GRANTS), so with no override stored the answer
// is always "granted" and the deployed behaviour is unchanged.
//
// A denial exists in exactly one form today: an audited, owner-set OVERRIDE for one subject and one feature
// (`POST /api/admin/entitlements`). It is how the platform owner suspends one account's or one club's use of a
// feature, and it is what the tests use to prove a denial is enforced on the server and not in the app.
//
// What is gated (creation only; see `entitlementGate` call sites in worker/index.ts):
//   league.personal     POST /api/league/create                                   subject acct:<account id>
//   course.management   POST /api/org/create                                      subject acct:<account id>
//                       POST /api/org/:id/(outing|tournament|league|cup)          subject org:<org id>
// What is NEVER gated: scoring, reading or finishing anything that already exists. A lapsed entitlement must not
// strand golfers mid-round or hide their history.
//
// Records live in the global CourseCatalog object (no new Durable Object class, no migration): table
// `entitlement_overrides`; audit rows in the existing `mapaudit` table under key "platform:entitlements".

export type Feature = "league.personal" | "course.management";
export const FEATURES: Record<Feature, string> = {
  "league.personal": "Create a personal (golfer-organized) league",
  "course.management": "Course Management: create a club, and create club outings, tournaments, leagues and Ryder Cups",
};
export const isFeature = (f: unknown): f is Feature => typeof f === "string" && Object.prototype.hasOwnProperty.call(FEATURES, f);

/** Which features each plan grants. "*" = everything. Every plan grants everything today; an unknown plan is read
 *  as "free". Selling a plan means narrowing this table (and deciding the fail mode below), nothing else. */
export type PlanTable = Record<string, ReadonlyArray<Feature> | "*">;
export const PLAN_GRANTS: PlanTable = { free: "*" };
export function planGrants(plan: unknown, feature: Feature, table: PlanTable = PLAN_GRANTS): boolean {
  const g = table[String(plan || "free")] ?? table.free ?? "*";
  return g === "*" || g.includes(feature);
}

export type Decision = { granted: boolean; source: "override" | "plan" };
/** The decision, pure: an explicit override for (subject, feature) wins either way; otherwise the plan decides. */
export function decide(plan: unknown, override: { granted: boolean } | null | undefined, feature: Feature, table: PlanTable = PLAN_GRANTS): Decision {
  if (override) return { granted: !!override.granted, source: "override" };
  return { granted: planGrants(plan, feature, table), source: "plan" };
}

export const ENTITLEMENT_AUDIT_KEY = "platform:entitlements";
const SUBJECT_RE = /^(acct|org):[A-Za-z0-9_-]{1,80}$/;
export const validSubject = (s: unknown): s is string => typeof s === "string" && SUBJECT_RE.test(s);

/** The CourseCatalog side. Reached only by the Worker (`catalog(env).fetch("https://do/entitle")`). */
export function entitlementDO(sql: any, b: any): Response {
  sql.exec("CREATE TABLE IF NOT EXISTS entitlement_overrides (subject TEXT NOT NULL, feature TEXT NOT NULL, granted INTEGER NOT NULL, reason TEXT, by_txt TEXT, at INTEGER, PRIMARY KEY (subject, feature))");
  const now = Date.now();
  const op = String(b?.op || "");
  const rowOf = (subject: string, feature: string): any => sql.exec("SELECT * FROM entitlement_overrides WHERE subject = ? AND feature = ?", subject, feature).toArray()[0] || null;
  const audit = (o: string, by: string, detail: any) => { try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", now, o, ENTITLEMENT_AUDIT_KEY, "admin", String(by || "").slice(0, 60), JSON.stringify(detail).slice(0, 600)); } catch { /* the audit table is created with the object */ } };

  if (op === "check") {
    const subject = String(b.subject || ""), feature = String(b.feature || "");
    if (!validSubject(subject) || !isFeature(feature)) return Response.json({ ok: false, error: "bad-request" }, { status: 400 });
    const r = rowOf(subject, feature);
    return Response.json({ ok: true, subject, feature, ...decide(b.plan, r ? { granted: Number(r.granted) === 1 } : null, feature) });
  }
  if (op === "list") {
    const rows = (sql.exec("SELECT * FROM entitlement_overrides ORDER BY at DESC LIMIT 500").toArray() as any[]).map((r) => ({ subject: r.subject, feature: r.feature, granted: Number(r.granted) === 1, reason: r.reason || "", by: r.by_txt || "", at: Number(r.at) || null }));
    const log = (sql.exec("SELECT at,op,by_txt,detail FROM mapaudit WHERE key = ? ORDER BY at DESC LIMIT 100", ENTITLEMENT_AUDIT_KEY).toArray() as any[]).map((r) => { let d: any = {}; try { d = JSON.parse(r.detail); } catch { /* */ } return { at: Number(r.at), op: r.op, by: r.by_txt, subject: d.subject || "", feature: d.feature || "", granted: d.granted ?? null, reason: d.reason || "" }; });
    return Response.json({ ok: true, features: FEATURES, plans: PLAN_GRANTS, defaultGrantsEverything: Object.values(PLAN_GRANTS).every((g) => g === "*"), overrides: rows, audit: log });
  }
  if (op === "set" || op === "clear") {
    const subject = String(b.subject || ""), feature = String(b.feature || ""), reason = String(b.reason || "").trim().slice(0, 200), by = String(b.by || "").slice(0, 60);
    if (!validSubject(subject)) return Response.json({ ok: false, error: "bad-subject", message: "A subject is acct:<account id> or org:<organization id>." }, { status: 400 });
    if (!isFeature(feature)) return Response.json({ ok: false, error: "bad-feature" }, { status: 400 });
    if (reason.length < 3) return Response.json({ ok: false, error: "reason-required", message: "Say why (kept in the audit trail)." }, { status: 400 });
    if (!by) return Response.json({ ok: false, error: "actor-required" }, { status: 400 });
    if (op === "set") {
      if (typeof b.granted !== "boolean") return Response.json({ ok: false, error: "granted-required" }, { status: 400 });
      sql.exec("INSERT OR REPLACE INTO entitlement_overrides (subject, feature, granted, reason, by_txt, at) VALUES (?,?,?,?,?,?)", subject, feature, b.granted ? 1 : 0, reason, by, now);
      audit("entitlement-set", by, { subject, feature, granted: b.granted, reason });
      return Response.json({ ok: true, subject, feature, granted: b.granted });
    }
    if (!rowOf(subject, feature)) return Response.json({ ok: false, error: "no-override" }, { status: 404 });
    sql.exec("DELETE FROM entitlement_overrides WHERE subject = ? AND feature = ?", subject, feature);
    audit("entitlement-clear", by, { subject, feature, reason });
    return Response.json({ ok: true, subject, feature, cleared: true });
  }
  return Response.json({ ok: false, error: "bad-op" }, { status: 400 });
}

/** The Worker side: THE check every gated route calls. `call` posts to the catalog's /entitle.
 *  FAIL MODE: if the store cannot be read, the plan decides (today: granted), so an outage of the entitlement store
 *  never blocks golf. When a plan stops granting a feature, that plan's denial needs no store read and still holds. */
export async function entitlementCheck(call: (body: any) => Promise<any>, subject: string, feature: Feature, plan?: unknown): Promise<Decision & { unavailable?: boolean }> {
  try {
    const d = await call({ op: "check", subject, feature, plan });
    if (d && d.ok && typeof d.granted === "boolean") return { granted: d.granted, source: d.source === "override" ? "override" : "plan" };
  } catch { /* fall through to the plan */ }
  return { ...decide(plan, null, feature), unavailable: true };
}

/** The refusal every gated route returns (403, never 402: nothing here is a payment flow). */
export function notEntitled(feature: Feature): Response {
  return Response.json({ ok: false, error: "not-entitled", feature, message: "This feature is not available for this account right now." }, { status: 403, headers: { "cache-control": "no-store" } });
}
