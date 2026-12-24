// GAP STREAM 4 (g, i, f) — requests that wait for the PLATFORM OWNER, and the security audit read.
//
// Two kinds of request are kept, in one table of the global CourseCatalog object (no new Durable Object class, no
// migration: CREATE TABLE IF NOT EXISTS):
//   account-delete   a golfer asked for their account to be deleted. NOTHING IS DELETED by recording, reading,
//                    acknowledging or declining it. There is deliberately no "execute" operation in this file or
//                    anywhere else: deletion stays an owner decision carried out by a later, separately reviewed change.
//   course-claim     someone says they represent a course ("Claim this course", Course Management onboarding), with
//                    their evidence in their own words. Approving or declining it is RECORDED AND AUDITED ONLY: it
//                    changes no role, no membership, no course record and no entitlement. Any access the owner decides
//                    to give is given by hand through the existing Course Management tools.
// Every decision needs a reason and is written to the existing `mapaudit` table (keys below) with the acting principal.
export const DELETION_AUDIT_KEY = "platform:account-deletion";
export const CLAIM_AUDIT_KEY = "platform:course-claims";
export const SIGNIN_AUDIT_KEY = "platform:admin-signin";
export type ReqKind = "account-delete" | "course-claim";
const KINDS: ReqKind[] = ["account-delete", "course-claim"];
const DECISIONS: Record<ReqKind, string[]> = { "account-delete": ["acknowledged", "declined"], "course-claim": ["approved", "declined"] };
const auditKey = (k: ReqKind) => (k === "account-delete" ? DELETION_AUDIT_KEY : CLAIM_AUDIT_KEY);
const J = (d: any, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
const rid = () => { const a = new Uint8Array(9); crypto.getRandomValues(a); return "pr_" + [...a].map((x) => x.toString(36).padStart(2, "0")).join("").slice(0, 14); };

export function platformReqDO(sql: any, b: any): Response {
  sql.exec("CREATE TABLE IF NOT EXISTS platform_requests (id TEXT PRIMARY KEY, kind TEXT NOT NULL, subject TEXT NOT NULL, by_acct TEXT NOT NULL, status TEXT NOT NULL, created INTEGER, updated INTEGER, body TEXT, decision TEXT)");
  const now = Date.now(), op = String(b?.op || "");
  const audit = (key: string, o: string, by: string, detail: any) => { try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", now, o, key, "platform", String(by || "").slice(0, 60), JSON.stringify(detail).slice(0, 900)); } catch { /* audit table predates */ } };
  const shape = (r: any) => { let body: any = {}, decision: any = null; try { body = JSON.parse(r.body || "{}"); } catch { /* */ } try { decision = r.decision ? JSON.parse(r.decision) : null; } catch { /* */ } return { id: r.id, kind: r.kind, subject: r.subject, by: r.by_acct, status: r.status, created: Number(r.created), updated: Number(r.updated), body, decision }; };
  const kind = String(b?.kind || "") as ReqKind;

  if (op === "create") {
    if (!KINDS.includes(kind)) return J({ ok: false, error: "bad-kind" }, 400);
    const by = String(b.by || ""), subject = String(b.subject || "").slice(0, 120);
    if (!/^[A-Za-z0-9_-]{4,80}$/.test(by) || !subject) return J({ ok: false, error: "bad-request" }, 400);
    // one open request per (kind, subject, requester): asking again returns the same one
    const open = sql.exec("SELECT * FROM platform_requests WHERE kind = ? AND subject = ? AND by_acct = ? AND status = 'requested'", kind, subject, by).toArray()[0];
    if (open) return J({ ok: true, existing: true, request: shape(open) });
    const mine = Number(sql.exec("SELECT COUNT(*) AS n FROM platform_requests WHERE kind = ? AND by_acct = ? AND status = 'requested'", kind, by).one().n) || 0;
    if (mine >= 10) return J({ ok: false, error: "too-many-open", message: "You already have several requests waiting for review." }, 409);
    const id = rid();
    sql.exec("INSERT INTO platform_requests (id, kind, subject, by_acct, status, created, updated, body, decision) VALUES (?,?,?,?,?,?,?,?,NULL)", id, kind, subject, by, "requested", now, now, JSON.stringify(b.body || {}).slice(0, 6000));
    audit(auditKey(kind), kind + "-requested", "acct:" + by, { id, subject });
    return J({ ok: true, request: shape(sql.exec("SELECT * FROM platform_requests WHERE id = ?", id).one()) });
  }
  if (op === "mine") {
    const by = String(b.by || "");
    const rows = (sql.exec("SELECT * FROM platform_requests WHERE by_acct = ? AND (? = '' OR kind = ?) ORDER BY created DESC LIMIT 30", by, KINDS.includes(kind) ? kind : "", kind).toArray() as any[]).map(shape);
    return J({ ok: true, requests: rows });
  }
  if (op === "withdraw") { // by the requester only; nothing else changes
    const r: any = sql.exec("SELECT * FROM platform_requests WHERE id = ?", String(b.id || "")).toArray()[0];
    if (!r || r.by_acct !== String(b.by || "")) return J({ ok: false, error: "not-found" }, 404);
    if (r.status !== "requested") return J({ ok: false, error: "already-decided", status: r.status }, 409);
    sql.exec("UPDATE platform_requests SET status = 'withdrawn', updated = ? WHERE id = ?", now, r.id);
    audit(auditKey(r.kind), r.kind + "-withdrawn", "acct:" + r.by_acct, { id: r.id, subject: r.subject });
    return J({ ok: true, request: shape({ ...r, status: "withdrawn", updated: now }) });
  }
  if (op === "list") {
    if (!KINDS.includes(kind)) return J({ ok: false, error: "bad-kind" }, 400);
    const rows = (sql.exec("SELECT * FROM platform_requests WHERE kind = ? ORDER BY (status = 'requested') DESC, created DESC LIMIT 200", kind).toArray() as any[]).map(shape);
    const log = (sql.exec("SELECT at,op,by_txt,detail FROM mapaudit WHERE key = ? ORDER BY at DESC LIMIT 100", auditKey(kind)).toArray() as any[]).map((r) => { let d: any = {}; try { d = JSON.parse(r.detail); } catch { /* */ } return { at: Number(r.at), op: r.op, by: r.by_txt, ...d }; });
    return J({ ok: true, requests: rows, audit: log });
  }
  if (op === "decide") { // the platform owner's recorded decision. It changes this row and writes an audit line. Nothing else.
    const r: any = sql.exec("SELECT * FROM platform_requests WHERE id = ?", String(b.id || "")).toArray()[0];
    if (!r) return J({ ok: false, error: "not-found" }, 404);
    const decision = String(b.decision || ""), reason = String(b.reason || "").trim().slice(0, 300), by = String(b.by || "").slice(0, 60);
    if (!DECISIONS[r.kind as ReqKind].includes(decision)) return J({ ok: false, error: "bad-decision", allowed: DECISIONS[r.kind as ReqKind] }, 400);
    if (reason.length < 3) return J({ ok: false, error: "reason-required", message: "Say why (kept in the audit trail)." }, 400);
    if (!by) return J({ ok: false, error: "actor-required" }, 400);
    if (r.status !== "requested") return J({ ok: false, error: "already-decided", status: r.status }, 409);
    const dec = { decision, reason, by, at: now, granted: [] as string[] }; // granted: always empty — a decision gives no access
    sql.exec("UPDATE platform_requests SET status = ?, updated = ?, decision = ? WHERE id = ?", decision, now, JSON.stringify(dec), r.id);
    audit(auditKey(r.kind), r.kind + "-" + decision, by, { id: r.id, subject: r.subject, requester: r.by_acct, reason, granted: [] });
    return J({ ok: true, request: shape({ ...r, status: decision, updated: now, decision: JSON.stringify(dec) }) });
  }
  if (op === "security-log") { // read-only: admin sign-ins, club staff changes, deletion requests and course claims
    const rows = (sql.exec("SELECT at,op,key,by_txt,detail FROM mapaudit WHERE key = ? OR key = ? OR key = ? OR key LIKE 'org:%' ORDER BY at DESC LIMIT 60", SIGNIN_AUDIT_KEY, DELETION_AUDIT_KEY, CLAIM_AUDIT_KEY).toArray() as any[])
      .map((r) => { let d: any = {}; try { d = JSON.parse(r.detail); } catch { /* */ } return { at: Number(r.at), op: r.op, key: r.key, by: r.by_txt, detail: d }; });
    return J({ ok: true, events: rows });
  }
  return J({ ok: false, error: "bad-op" }, 400);
}

/** What deleting this account WOULD do, from the account object's own inventory (UserProfile /lifecycle). Pure. The
 *  owner reads this before deciding; it is a statement of intent for a later change, and it executes nothing. */
export function deletionPreview(inv: any): { remove: { what: string; count: number | null }[]; anonymise: { what: string; count: number | null; note: string }[]; blockers: { what: string; detail: string }[]; notChecked: string[] } {
  const n = (x: any) => Number(x) || 0;
  const owns = (Array.isArray(inv?.orgs) ? inv.orgs : []).filter((o: any) => o.role === "owner");
  return {
    remove: [
      { what: "Saved rounds in the account's history", count: n(inv?.rounds) },
      { what: "Test-club rounds kept apart from history", count: n(inv?.testRounds) },
      { what: "Recently deleted rounds still restorable", count: n(inv?.deletedRounds) },
      { what: "Friendships (removed from both golfers)", count: n(inv?.friends) },
      { what: "Friend requests waiting (received and sent)", count: n(inv?.requestsIn) + n(inv?.requestsOut) },
      { what: "Blocked golfers list", count: n(inv?.blocked) },
      { what: "Playing partners list", count: n(inv?.partners) },
      { what: "Handicap index entered by the golfer", count: inv?.hcpSeed ? 1 : 0 },
      { what: "Preferences (favourite courses, defaults)", count: inv?.prefs ? 1 : 0 },
      { what: "Club memberships that are not ownerships", count: (Array.isArray(inv?.orgs) ? inv.orgs.length : 0) - owns.length },
      { what: "Username and password (the username becomes free)", count: inv?.username ? 1 : 0 },
      { what: "Account event log", count: n(inv?.log) },
    ],
    anonymise: [
      { what: "League roster spots held by this account", count: Array.isArray(inv?.leagues) ? inv.leagues.length : 0, note: "Results stay in the league's standings under a neutral name; the link to the account is removed." },
      { what: "Ryder Cup seats held by this account", count: Array.isArray(inv?.cups) ? inv.cups.length : 0, note: "Match results stay; the seat is unlinked from the account." },
      { what: "Rounds played with other golfers", count: n(inv?.sharedRounds), note: "Other golfers keep their own copy of the scorecard, with this golfer's name as it was typed." },
    ],
    blockers: owns.map((o: any) => ({ what: "Owner of a club", detail: `${o.name || o.orgId}: ownership must be transferred to another member first.` })),
    notChecked: ["Whether this account is the only commissioner of a league or Ryder Cup (review each listed competition).", "Live rounds in progress that this account started."],
  };
}
