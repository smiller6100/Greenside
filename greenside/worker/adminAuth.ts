// P12R3 — individual, account-based platform administration (Course Data Admin and every /api/admin/* route).
//
// INERT UNTIL CONFIGURED. With no new environment variable set, the platform admin key (ADMIN_KEY, sent as
// x-admin-key) works exactly as before and nothing in this file is reachable.
//
//   ADMIN_ACCOUNTS=on          turns on account sign-in for platform administration.
//   PLATFORM_OWNERS=id,id      (existing) the bootstrap owners: these GS2 account ids hold the "owner" role for as long
//                              as they are listed. Owners grant / revoke the role to other accounts (audited).
//   ADMIN_KEY_MODE=            unset / "primary": the shared key is a full credential, audited as before.
//                 "recovery"   the shared key still works but is break-glass: audited as "recovery-key:<fingerprint>".
//                 "off"        the shared key is refused on every route.
//   ADMIN_SESSION_TTL_S=       lifetime of an admin session in seconds (default 1800, clamped to 1..3600).
//
// Roles: "owner" (everything, including granting and revoking administrators) and "data-admin" (course data only).
// A session is a signed token bound to one account id. The role is NOT trusted from the token: it is read from the
// stored record on every request, so removing the role (or the account from PLATFORM_OWNERS) refuses the very next
// request. A revocation also bumps the account's epoch, so a token issued before it never works again even if the
// role is granted back later.
//
// Records live in the global CourseCatalog object (no new Durable Object class, no migration): table
// `platform_admins`, the signing secret in `platform_admin_meta`, and the audit rows in the existing `mapaudit`
// table (by_txt carries the acting account as "acct:<id>").

export type AdminRole = "owner" | "data-admin";
export const ADMIN_ROLES: AdminRole[] = ["owner", "data-admin"];
export const ADMIN_TOKEN_PREFIX = "gsa1.";
export const ADMIN_AUDIT_KEY = "platform:admins";

export interface AdminCfg { accounts: boolean; keyMode: "none" | "primary" | "recovery" | "off"; owners: string[]; ttlMs: number }
export function adminCfg(env: any): AdminCfg {
  const mode = String(env?.ADMIN_KEY_MODE || "").trim().toLowerCase();
  const ttl = Number(env?.ADMIN_SESSION_TTL_S);
  return {
    accounts: String(env?.ADMIN_ACCOUNTS || "").trim().toLowerCase() === "on",
    keyMode: !env?.ADMIN_KEY ? "none" : mode === "off" ? "off" : mode === "recovery" ? "recovery" : "primary",
    owners: String(env?.PLATFORM_OWNERS || "").split(",").map((x) => x.trim()).filter(Boolean),
    ttlMs: (Number.isFinite(ttl) && ttl >= 1 ? Math.min(3600, Math.floor(ttl)) : 1800) * 1000,
  };
}

/** Which role a route needs. Course data, imports and read-only usage are open to a data-admin; everything else
 *  under /api/admin/ (account recovery, the test organization, storage, commissioner recovery, administrators,
 *  resetting usage) needs an owner. Unknown routes default to owner. */
export function adminRouteRole(path: string, method: string): AdminRole {
  if (path.startsWith("/api/admin/courses")) return "data-admin";
  if (path === "/api/admin/osm-import" || path === "/api/admin/coverage") return "data-admin";
  if (path === "/api/admin/stats" && method === "GET") return "data-admin";
  if (path === "/api/admin/health" && method === "GET") return "data-admin"; // P12 final: read-only counts
  if (path === "/api/admin/session" || path === "/api/admin/session/end") return "data-admin";
  if (path === "/api/clubhouse") return "owner"; // P12R3 (review): live rounds, players and scores are not course data
  return "owner";
}

const b64u = (bytes: Uint8Array) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64u = (s: string): Uint8Array | null => { try { const t = atob(s.replace(/-/g, "+").replace(/_/g, "/")); const o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; } catch { return null; } };
const enc = new TextEncoder();
const hmacKey = (secret: string) => crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** A short fingerprint of the presented shared key (never the key itself) for the audit trail. */
export async function keyFingerprint(key: string): Promise<string> {
  const kd = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(String(key || ""))));
  return [...kd.slice(0, 4)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** The CourseCatalog side: every read and write of the administrator records. Reached only by the Worker
 *  (`catalog(env).fetch("https://do/adminauth")`); the Worker decides who may ask for what. */
export async function adminAuthDO(sql: any, env: any, b: any): Promise<Response> {
  sql.exec("CREATE TABLE IF NOT EXISTS platform_admins (account TEXT PRIMARY KEY, role TEXT, label TEXT, active INTEGER DEFAULT 1, epoch INTEGER DEFAULT 0, granted_by TEXT, granted_at INTEGER, reason TEXT, revoked_by TEXT, revoked_at INTEGER)");
  sql.exec("CREATE TABLE IF NOT EXISTS platform_admin_meta (k TEXT PRIMARY KEY, v TEXT)");
  const cfg = adminCfg(env);
  const now = Date.now();
  const rowOf = (account: string): any => sql.exec("SELECT * FROM platform_admins WHERE account = ?", account).toArray()[0] || null;
  const roleOf = (account: string): AdminRole | null => {
    if (!account) return null;
    if (cfg.owners.includes(account)) return "owner";
    const r = rowOf(account);
    return r && Number(r.active) === 1 && ADMIN_ROLES.includes(r.role) ? (r.role as AdminRole) : null;
  };
  const epochOf = (account: string): number => Number(rowOf(account)?.epoch || 0);
  // P12R3 (review) — a second, per-account SESSION epoch that exists for every account (bootstrap owners have no row):
  // bumped when the account ends its admin session (sign-out) and when a bootstrap owner is seen to have left
  // PLATFORM_OWNERS, so a token issued before either never works again — even if the owner is listed again later.
  const metaGet = (k: string): string => String((sql.exec("SELECT v FROM platform_admin_meta WHERE k = ?", k).toArray()[0] as any)?.v || "");
  const metaSet = (k: string, v: string) => { sql.exec("INSERT OR REPLACE INTO platform_admin_meta (k, v) VALUES (?, ?)", k, v); };
  const sessEpochOf = (account: string): number => Number(metaGet("ep:" + account) || 0) || 0;
  const bumpSess = (account: string) => metaSet("ep:" + account, String(sessEpochOf(account) + 1));
  if (cfg.accounts) { try { let seen: string[] = []; try { seen = JSON.parse(metaGet("owners") || "[]"); } catch { seen = []; }
    const cur = [...cfg.owners].sort(); if (JSON.stringify([...seen].sort()) !== JSON.stringify(cur)) { for (const a of seen) if (!cfg.owners.includes(a)) bumpSess(String(a)); metaSet("owners", JSON.stringify(cur)); } } catch { /* epoch bookkeeping only */ } }
  const audit = (op: string, key: string, by: string, detail: any) => { try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", now, op, key, "admin", String(by || "").slice(0, 60), JSON.stringify(detail).slice(0, 600)); } catch { /* the audit table is created with the object */ } };
  const secret = (): string => {
    const r: any = sql.exec("SELECT v FROM platform_admin_meta WHERE k = 'sess'").toArray()[0];
    if (r && r.v) return String(r.v);
    const v = b64u(crypto.getRandomValues(new Uint8Array(32)));
    sql.exec("INSERT OR REPLACE INTO platform_admin_meta (k, v) VALUES ('sess', ?)", v);
    return v;
  };
  const op = String(b?.op || "");

  // The generic write record (routes whose own audit row does not carry an actor). Always available to the Worker.
  if (op === "audit") { audit(String(b.auditOp || "admin-action").slice(0, 40), String(b.key || "platform:admin").slice(0, 120), String(b.by || ""), b.detail || {}); return Response.json({ ok: true }); }

  // P12 final — the activation preflight. Read-only, and answered whether or not account administration is on, so it
  // can be read BEFORE any switch is changed. The Worker adds which bootstrap owner ids are real accounts.
  if (op === "readiness") {
    const rows = sql.exec("SELECT account, role, active FROM platform_admins").toArray() as any[];
    const stored = rows.filter((r) => Number(r.active) === 1 && !cfg.owners.includes(String(r.account)));
    return Response.json({ ok: true, accounts: cfg.accounts, keyMode: cfg.keyMode, bootstrapOwners: cfg.owners, storedOwners: stored.filter((r) => r.role === "owner").length, storedDataAdmins: stored.filter((r) => r.role === "data-admin").length, sessionTtlS: cfg.ttlMs / 1000 });
  }

  if (!cfg.accounts) return Response.json({ ok: false, error: "accounts-off" });

  if (op === "role") return Response.json({ ok: true, role: roleOf(String(b.account || "")) });

  if (op === "issue") {
    const account = String(b.account || ""); const role = roleOf(account);
    if (!role) return Response.json({ ok: false, error: "no-role" });
    const exp = now + cfg.ttlMs;
    const body = b64u(enc.encode(JSON.stringify({ a: account, exp, e: epochOf(account), s: sessEpochOf(account), n: b64u(crypto.getRandomValues(new Uint8Array(6))) })));
    const sig = b64u(new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret()), enc.encode(body))));
    return Response.json({ ok: true, token: `${ADMIN_TOKEN_PREFIX}${body}.${sig}`, account, role, exp, ttlMs: cfg.ttlMs });
  }

  if (op === "verify" || op === "end") {
    const t = String(b.token || "");
    const m = t.startsWith(ADMIN_TOKEN_PREFIX) ? t.slice(ADMIN_TOKEN_PREFIX.length).split(".") : [];
    if (m.length !== 2 || !m[0] || !m[1]) return Response.json({ ok: false, error: "bad-token" });
    const sig = unb64u(m[1]); if (!sig) return Response.json({ ok: false, error: "bad-token" });
    if (!(await crypto.subtle.verify("HMAC", await hmacKey(secret()), sig, enc.encode(m[0])))) return Response.json({ ok: false, error: "bad-token" });
    let p: any = null; try { p = JSON.parse(new TextDecoder().decode(unb64u(m[0])!)); } catch { /* */ }
    if (!p || typeof p.a !== "string" || !Number.isFinite(p.exp)) return Response.json({ ok: false, error: "bad-token" });
    if (now >= p.exp) return Response.json({ ok: false, error: "expired" });
    const role = roleOf(p.a);
    if (!role || Number(p.e) !== epochOf(p.a) || Number(p.s || 0) !== sessEpochOf(p.a)) return Response.json({ ok: false, error: "revoked" });
    // "end": the holder of a valid token ends that account's admin sessions (sign-out). Every token issued so far dies.
    if (op === "end") { bumpSess(p.a); return Response.json({ ok: true, account: p.a, ended: true }); }
    return Response.json({ ok: true, account: p.a, role, exp: p.exp });
  }

  if (op === "list") {
    const rows = sql.exec("SELECT * FROM platform_admins ORDER BY granted_at DESC").toArray() as any[];
    const admins = [
      ...cfg.owners.map((a) => ({ account: a, role: "owner", bootstrap: true, active: true, label: rows.find((r) => r.account === a)?.label || "" })),
      ...rows.filter((r) => !cfg.owners.includes(String(r.account))).map((r) => ({ account: r.account, role: r.role, bootstrap: false, active: Number(r.active) === 1, label: r.label || "", grantedBy: r.granted_by, grantedAt: Number(r.granted_at) || null, reason: r.reason || "", revokedBy: r.revoked_by || null, revokedAt: Number(r.revoked_at) || null })),
    ];
    const log = (sql.exec("SELECT at,op,by_txt,detail FROM mapaudit WHERE key = ? ORDER BY at DESC LIMIT 100", ADMIN_AUDIT_KEY).toArray() as any[]).map((r) => { let d: any = {}; try { d = JSON.parse(r.detail); } catch { /* */ } return { at: Number(r.at), op: r.op, by: r.by_txt, account: d.account || "", label: d.label || "", role: d.role || "", reason: d.reason || "" }; });
    return Response.json({ ok: true, admins, audit: log, keyMode: cfg.keyMode });
  }

  if (op === "grant" || op === "revoke") {
    const account = String(b.account || "").trim(), reason = String(b.reason || "").trim().slice(0, 200), by = String(b.by || "").slice(0, 60), label = String(b.label || "").slice(0, 40);
    if (!/^[A-Za-z0-9_-]{6,80}$/.test(account)) return Response.json({ ok: false, error: "bad-account" }, { status: 400 });
    if (reason.length < 3) return Response.json({ ok: false, error: "reason-required", message: "Say why (kept in the audit trail)." }, { status: 400 });
    if (!by) return Response.json({ ok: false, error: "actor-required" }, { status: 400 });
    if (cfg.owners.includes(account)) return Response.json({ ok: false, error: "bootstrap-owner", message: "This account is a bootstrap owner (PLATFORM_OWNERS). It is changed in the deployment's configuration, not here." }, { status: 409 });
    const cur = rowOf(account);
    // P12 final — LOCK-OUT GUARD. The last account that can administer the platform cannot be removed or demoted
    // while the shared key is not accepted either (no key, or ADMIN_KEY_MODE=off): that change would leave nobody able
    // to open administration from the app. With the key accepted (primary / recovery) the change is allowed, because
    // the key holder can grant an owner again.
    const keyWorks = cfg.keyMode === "primary" || cfg.keyMode === "recovery";
    const lastOwner = !!cur && Number(cur.active) === 1 && cur.role === "owner" && cfg.owners.length === 0
      && Number((sql.exec("SELECT COUNT(*) AS c FROM platform_admins WHERE active = 1 AND role = 'owner' AND account != ?", account).toArray()[0] as any).c) === 0;
    const lastOwnerRefusal = () => Response.json({ ok: false, error: "last-owner", message: "This is the only platform owner and the shared password is switched off. Add another owner first, or set ADMIN_KEY_MODE=recovery." }, { status: 409 });
    if (op === "grant") {
      const role = String(b.role || "") as AdminRole;
      if (!ADMIN_ROLES.includes(role)) return Response.json({ ok: false, error: "bad-role" }, { status: 400 });
      if (lastOwner && !keyWorks && role !== "owner") return lastOwnerRefusal();
      if (cur) sql.exec("UPDATE platform_admins SET role = ?, label = ?, active = 1, granted_by = ?, granted_at = ?, reason = ?, revoked_by = NULL, revoked_at = NULL WHERE account = ?", role, label || cur.label || "", by, now, reason, account);
      else sql.exec("INSERT INTO platform_admins (account, role, label, active, epoch, granted_by, granted_at, reason) VALUES (?,?,?,1,0,?,?,?)", account, role, label, by, now, reason);
      audit("admin-grant", ADMIN_AUDIT_KEY, by, { account, label: label || cur?.label || "", role, reason });
      return Response.json({ ok: true, account, role });
    }
    if (!cur || Number(cur.active) !== 1) return Response.json({ ok: false, error: "not-an-admin" }, { status: 404 });
    if (lastOwner && !keyWorks) return lastOwnerRefusal();
    sql.exec("UPDATE platform_admins SET active = 0, epoch = epoch + 1, revoked_by = ?, revoked_at = ? WHERE account = ?", by, now, account);
    audit("admin-revoke", ADMIN_AUDIT_KEY, by, { account, label: cur.label || "", role: cur.role, reason });
    return Response.json({ ok: true, account, revoked: true });
  }
  return Response.json({ ok: false, error: "bad-op" }, { status: 400 });
}
