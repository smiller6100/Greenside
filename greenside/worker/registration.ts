/// <reference types="@cloudflare/workers-types" />

// ============================================================================================
// Stage A.2 — Registration storage engine, credentials and transactions (A.2a foundation,
// revised per the A.2a foundation review F1–F4).
//
// FOUNDATION layer only: schema, real SQLite transactions, hashed credentials, idempotency and the
// scoring-claim primitives. Public signup endpoints (A.2b), staff mgmt/import-export/waitlist (A.2c)
// and check-in + scoring-roster integration (A.2d) build on these primitives in later increments.
//
// Operates on the EXISTING SQLite-backed GolfRound DO. Because GolfRound is already a
// `new_sqlite_classes` DO, registration tables are created at runtime with CREATE TABLE IF NOT EXISTS
// — NO new Durable Object class and NO Wrangler migration. Registration rows live in SQL; the existing
// scoring roster stays in the KV `state` key. This module never touches `state`, `sk:<pid>`, positions
// or any Stage A GPS protection.
//
// Review corrections baked in here:
//  • F1 — capacity is accounted per status: OCCUPIED = registered golfers (incl. checked-in);
//    waitlisted and cancelled golfers never consume active capacity. FIFO promotion + explicit
//    staff override are first-class primitives.
//  • F2 — configuration restored: registration mode (individual/team/both), configurable team size,
//    partial teams, per-field contact policy (off/optional/required; name always required; defaults
//    email optional, phone off). Enforced AUTHORITATIVELY at create (server-side; not a browser check
//    and not only a fixed ceiling). Config is type/range validated; a capacity reduction below
//    occupied is rejected inside the transaction; internal signup hash/nonce are NOT externally
//    patchable; config changes never silently delete existing registrations.
//  • F3 — public create revalidates signup hash/generation, enabled state and deadline INSIDE the
//    final mutation transaction against current state. New signup is distinguished from authorized
//    recovery of an already-committed submission (recovery survives rotation/closure). Purge/rotation
//    and concurrent submissions cannot recreate deleted data. An expired idempotency key cannot cause
//    a lost-response recovery to silently create a duplicate (recovery also keys on the client-held
//    management secret).
//  • F4 — claim primitive hardened (sk issuance itself deferred to A.2d): a claim requires an active,
//    eligible, registered golfer with an exact non-null assigned pid; one pid maps to one golfer;
//    eligibility is revalidated inside the mutation boundary after async hashing; issuance/reissue
//    cannot resurrect a purged or cancelled assignment. redeemClaim is NOT connected to sk here.
// ============================================================================================

export type RegStatus = "registered" | "waitlisted" | "cancelled";
export type GolferCheckin = "none" | "checkedin";
export type RegMode = "individual" | "team" | "both";
export type ContactPolicy = "off" | "optional" | "required";
// D5 — arrival-time walk-up policy: staff-only add (default), golfer self-request pending staff approval,
// or open golfer self-registration (both still enforce capacity / waitlist / duplicate prevention).
export type WalkupMode = "staff" | "pending" | "open";

export interface RegConfig {
  enabled: boolean;              // public signup open (default false)
  mode: RegMode;                 // individual / team / both
  teamSize: number;              // configured team size (partial teams allowed; 1..8)
  capacity: number | null;       // max OCCUPIED (registered) golfers; null = uncapped
  waitlist: boolean;             // accept waitlisted registrations when full
  autoFill: boolean;             // P18 M6: a place that opens goes to the first in line by itself (off for outings made before it existed)
  deadline: number | null;       // epoch ms after which NEW signups close (management still allowed)
  collectEmail: ContactPolicy;   // default optional
  collectPhone: ContactPolicy;   // default off
  signupSecretHash: string | null; // INTERNAL — hash of the current signup-link secret
  signupNonce: number;           // INTERNAL — rotation counter (old links invalidated on bump)
  walkupMode: WalkupMode;        // D5 — arrival-time walk-up policy (default staff-only)
}

const DEFAULT_CONFIG: RegConfig = {
  enabled: false, mode: "both", teamSize: 4, capacity: null, waitlist: false, autoFill: false, deadline: null,
  collectEmail: "optional", collectPhone: "off", signupSecretHash: null, signupNonce: 0, walkupMode: "staff",
};

// Fields a staff config PATCH may set. `enabled`, signupSecretHash and signupNonce are deliberately
// EXCLUDED (A.2b review F3): `enabled` is toggled ONLY through the signup-link lifecycle
// (rotateSignupSecret enables + mints a fresh link; disableSignup disables + clears the hash), so an
// ordinary config change can never re-enable registration or revive a dead link.
const PATCHABLE: (keyof RegConfig)[] = ["mode", "teamSize", "capacity", "waitlist", "autoFill", "deadline", "collectEmail", "collectPhone", "walkupMode"];

const IDEM_TTL_MS = 48 * 60 * 60 * 1000; // idempotency records expire after 48h
// A pending candidate reservation (unverified "this is me") only HOLDS a slot for this long; after it,
// the reservation is stale and never blocks another golfer's selection or a legitimate claim. This stops
// an unverified reservation from squatting a slot indefinitely (reservation-abuse guard, R-entry).
const PENDING_TTL_MS = 20 * 60 * 1000; // 20 minutes
const MAX_TEAM = 8;        // absolute per-registration ceiling (defense beyond configured teamSize)
const NAME_MAX = 60, EMAIL_MAX = 120, PHONE_MAX = 24, TEAMNAME_MAX = 60;

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_RE = /^[+()\-.\s0-9]{7,24}$/;

// ---- crypto helpers (pure; unit-testable) --------------------------------------------------
export function genToken(nBytes = 24): string {
  const b = new Uint8Array(nBytes);
  crypto.getRandomValues(b);
  return b64url(b);
}
export function b64url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const view = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < view.length; i++) hex += view[i].toString(16).padStart(2, "0");
  return hex;
}
export function hashEq(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
// F6 — deterministic signup-secret derivation. HMAC-SHA256(envKey, orgId:code:generation) → URL-safe.
// Same inputs always yield the same secret (so it can be redisplayed and concurrent rotations agree),
// and the env key never leaves the server. Only the secret's hash + the generation are stored.
async function hmacSha256(key: string, msg: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)));
}
// Deterministic SIGNUP-link secret: HMAC(envKey, "signup":orgId:code:nonce). The explicit "signup" domain
// tag separates it from the scoring-claim domain ("claim":…) so the two can never collide even if their
// other inputs coincided. Inputs are fixed-charset (orgId [A-Za-z0-9_-], code [A-Z0-9], numeric nonce),
// so ":" is an unambiguous separator (no field can contain it → no canonicalization ambiguity).
export async function deriveSignupSecret(adminKey: string, orgId: string, code: string, nonce: number): Promise<string> {
  return b64url(await hmacSha256(adminKey, `signup:${orgId}:${code}:${nonce}`));
}
// A.2d — deterministic scoring-CLAIM secret: HMAC(envKey, "claim":code:golferId:generation). Lets staff
// (re)generate printable claim cards and reissue a lost card (bump the generation), without storing any
// secret at rest (only the hash + generation). Distinct domain ("claim") from the signup secret.
//
// ADMIN_KEY ROTATION (R2-F5): both derived families (signup links and scoring-claim cards) are keyed by the
// Worker's ADMIN_KEY. Rotating ADMIN_KEY changes every derivation, so ALL previously printed claim cards and
// signup links stop validating at once (their stored hashes no longer match a re-derivation). It does NOT
// touch already-minted scoring credentials (sk values) — those are random and stored, so golfers already
// scoring keep working; only the ability to (re)print or redeem a NOT-yet-redeemed card is affected. To roll
// ADMIN_KEY safely: rotate during a maintenance window with no open signups, then reissue outstanding passes
// (each reissue re-derives against the new key). ADMIN_KEY is server-only and never returned to any client.
export async function deriveClaimSecret(adminKey: string, code: string, golferId: string, gen: number): Promise<string> {
  return b64url(await hmacSha256(adminKey, `claim:${code}:${golferId}:${gen}`));
}

export function normalizePayload(obj: unknown): string {
  const seen = new WeakSet();
  const norm = (v: any): any => {
    if (v === null || typeof v !== "object") return v;
    if (seen.has(v)) return null;
    seen.add(v);
    if (Array.isArray(v)) return v.map(norm);
    const out: Record<string, any> = {};
    for (const k of Object.keys(v).sort()) out[k] = norm(v[k]);
    return out;
  };
  return JSON.stringify(norm(obj));
}

// ---- routing identifier (A.2b condition 1) -------------------------------------------------
// regLinkId carries the orgId (base64url — ROUTING information only, never authorization) plus a
// high-entropy secret. The Worker resolves orgId→Organization DO→event→code (A.2b) and the event
// validates the secret hash + env + event-index membership + public-open state transactionally.
export function mintRegLinkId(orgId: string, secret: string): string {
  return b64url(new TextEncoder().encode(orgId)) + "." + secret;
}
export function parseRegLinkId(regLinkId: string): { orgId: string; secret: string } | null {
  const dot = regLinkId.indexOf(".");
  if (dot <= 0) return null;
  const secret = regLinkId.slice(dot + 1);
  if (!secret) return null;
  try {
    const b64 = regLinkId.slice(0, dot).replace(/-/g, "+").replace(/_/g, "/");
    const orgId = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    if (!orgId) return null;
    return { orgId, secret };
  } catch { return null; }
}

// ---- config validation (F2) ----------------------------------------------------------------
export type ConfigError =
  | "bad_mode" | "bad_teamSize" | "bad_capacity" | "bad_deadline" | "bad_contact" | "bad_bool" | "bad_walkup" | "capacity_below_occupied";

function validateConfigPatch(patch: Partial<RegConfig>): ConfigError | null {
  if ("mode" in patch && !["individual", "team", "both"].includes(patch.mode as string)) return "bad_mode";
  // Strict booleans (F4): reject truthy strings / numbers; only real booleans.
  if (("waitlist" in patch && typeof patch.waitlist !== "boolean") || ("autoFill" in patch && typeof patch.autoFill !== "boolean")) return "bad_bool";
  if ("teamSize" in patch) {
    const t = patch.teamSize;
    if (!Number.isInteger(t) || (t as number) < 1 || (t as number) > MAX_TEAM) return "bad_teamSize";
  }
  if ("capacity" in patch && patch.capacity !== null) {
    const c = patch.capacity;
    if (!Number.isInteger(c) || (c as number) < 0) return "bad_capacity";
  }
  if ("deadline" in patch && patch.deadline !== null) {
    const d = patch.deadline;
    if (!Number.isInteger(d) || (d as number) < 0) return "bad_deadline";
  }
  for (const k of ["collectEmail", "collectPhone"] as const) {
    if (k in patch && !["off", "optional", "required"].includes(patch[k] as string)) return "bad_contact";
  }
  if ("walkupMode" in patch && !["staff", "pending", "open"].includes(patch.walkupMode as string)) return "bad_walkup";
  return null;
}

// ---- submission validation (F2 — authoritative, server-side) -------------------------------
export type SubmitField = "count" | "name" | "team_size" | "mode" | "email" | "phone" | "kind";
export type RegKind = "individual" | "team";
export interface CleanGolfer { name: string; email: string | null; phone: string | null; }

// Validate + normalize a submission against the config. `kind` explicitly distinguishes an individual
// entry from a team entry (F4) — a one-person TEAM entry (partial team) is valid and stays a team.
// Returns cleaned golfers + the resolved kind, or a typed error. For contact fields set to "off", any
// provided value is dropped (never stored), not rejected.
export function validateSubmission(cfg: RegConfig, teamName: string | null, golfers: any[], kind?: unknown):
  { ok: true; golfers: CleanGolfer[]; teamName: string | null; kind: RegKind } | { ok: false; field: SubmitField; reason: string } {
  if (!Array.isArray(golfers) || golfers.length < 1) return { ok: false, field: "count", reason: "at least one golfer" };
  if (golfers.length > MAX_TEAM) return { ok: false, field: "count", reason: "too many golfers" };
  // Resolve the entry kind against the event mode (explicit; F4).
  let k: RegKind;
  if (cfg.mode === "individual") { if (kind != null && kind !== "individual") return { ok: false, field: "kind", reason: "this outing takes individual entries only" }; k = "individual"; }
  else if (cfg.mode === "team") { if (kind != null && kind !== "team") return { ok: false, field: "kind", reason: "this outing takes team entries only" }; k = "team"; }
  else { // both — require/accept an explicit kind; default by size but never silently mislabel
    if (kind === "individual" || kind === "team") k = kind;
    else k = golfers.length > 1 ? "team" : "individual";
  }
  if (k === "individual" && golfers.length !== 1) return { ok: false, field: "mode", reason: "an individual entry is one golfer" };
  if (k === "team" && golfers.length > cfg.teamSize) return { ok: false, field: "team_size", reason: `a team is at most ${cfg.teamSize} golfers` };
  const clean: CleanGolfer[] = [];
  for (const g of golfers) {
    const name = String(g?.name ?? "").trim();
    if (!name) return { ok: false, field: "name", reason: "name is required" };
    if (name.length > NAME_MAX) return { ok: false, field: "name", reason: "name too long" };
    let email: string | null = null;
    if (cfg.collectEmail !== "off") {
      const raw = String(g?.email ?? "").trim();
      if (raw) { if (raw.length > EMAIL_MAX || !EMAIL_RE.test(raw)) return { ok: false, field: "email", reason: "invalid email" }; email = raw; }
      else if (cfg.collectEmail === "required") return { ok: false, field: "email", reason: "email is required" };
    }
    let phone: string | null = null;
    if (cfg.collectPhone !== "off") {
      const raw = String(g?.phone ?? "").trim();
      if (raw) { if (raw.length > PHONE_MAX || !PHONE_RE.test(raw)) return { ok: false, field: "phone", reason: "invalid phone" }; phone = raw; }
      else if (cfg.collectPhone === "required") return { ok: false, field: "phone", reason: "phone is required" };
    }
    clean.push({ name, email, phone });
  }
  const tn = teamName != null ? String(teamName).trim().slice(0, TEAMNAME_MAX) || null : null;
  return { ok: true, golfers: clean, teamName: tn, kind: k };
}

// ---- storage engine ------------------------------------------------------------------------
export type RowId = string;
export interface Registration { id: RowId; status: RegStatus; teamName: string | null; createdAt: number; }
export interface Golfer { id: RowId; regId: RowId; name: string; email: string | null; phone: string | null; checkin: GolferCheckin; createdAt: number; }
export interface Counts { registered: number; waitlisted: number; cancelled: number; total: number; checkedIn: number; }

export class RegStore {
  // Plain field declarations (no parameter properties / access modifiers) so this module also loads
  // under Node's strip-only TypeScript mode, which the Stage A node-run tests use via GolfRound.ts.
  sql: SqlStorage;
  storage: DurableObjectStorage;
  constructor(storage: DurableObjectStorage) {
    this.storage = storage;
    this.sql = (storage as any).sql as SqlStorage;
  }

  init(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS reg_config (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS registration (
        id TEXT PRIMARY KEY, status TEXT NOT NULL, team_name TEXT,
        mgmt_hash TEXT NOT NULL, payload_hash TEXT, created_at INTEGER NOT NULL,
        kind TEXT NOT NULL DEFAULT 'individual'
      );
      CREATE INDEX IF NOT EXISTS registration_status ON registration(status);
      CREATE INDEX IF NOT EXISTS registration_mgmt ON registration(mgmt_hash);
      CREATE TABLE IF NOT EXISTS golfer (
        id TEXT PRIMARY KEY, reg_id TEXT NOT NULL, name TEXT NOT NULL,
        email TEXT, phone TEXT, checkin TEXT NOT NULL DEFAULT 'none', created_at INTEGER NOT NULL,
        seq INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS golfer_reg ON golfer(reg_id);
      CREATE TABLE IF NOT EXISTS claim (
        golfer_id TEXT PRIMARY KEY, reg_id TEXT NOT NULL, pid TEXT,
        secret_hash TEXT, gen INTEGER NOT NULL DEFAULT 1, used INTEGER NOT NULL DEFAULT 0,
        revoked INTEGER NOT NULL DEFAULT 0, used_at INTEGER, created_at INTEGER NOT NULL,
        bound_hash TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS claim_pid ON claim(pid) WHERE pid IS NOT NULL;
      CREATE TABLE IF NOT EXISTS idem (
        key_hash TEXT PRIMARY KEY, payload_hash TEXT NOT NULL, secret_hash TEXT NOT NULL,
        reg_id TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS reg_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL, actor TEXT, reg_id TEXT,
        detail TEXT, created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS walkup_request (
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, account_id TEXT, created_at INTEGER NOT NULL
      );
    `);
    // Defensive forward-compat: add columns that older runtime-created tables may lack (no deployed
    // tables exist for A.2d, but this keeps a dev-created claim table consistent). ADD COLUMN is cheap
    // and idempotent-guarded; it is NOT a Wrangler migration (purely in-DO SQLite DDL).
    this.addColumnIfMissing("claim", "bound_hash", "TEXT");
    this.addColumnIfMissing("registration", "opened_at", "INTEGER"); // P18 M6: when a waiting golfer got the place (told once, in their own notices)
    // A.3 Phase A — account <-> slot ownership, additive on the golfer row (NOT a new DO class, NOT a
    // Wrangler migration). Ownership is separate from the scoring credential: account_id never implies a
    // credential. own_state: open | pending | claimed | guest. guest_hash holds a HASHED recovery token only
    // (no plaintext, no account secret ever stored here). own_proof: candidate | invite | staff | self.
    this.addColumnIfMissing("golfer", "account_id", "TEXT");
    this.addColumnIfMissing("golfer", "own_state", "TEXT NOT NULL DEFAULT 'open'");
    this.addColumnIfMissing("golfer", "own_proof", "TEXT");
    this.addColumnIfMissing("golfer", "guest_hash", "TEXT");
    this.addColumnIfMissing("golfer", "owned_at", "INTEGER");
    this.addColumnIfMissing("golfer", "own_by_staff", "INTEGER NOT NULL DEFAULT 0");
    // One account owns at most one CLAIMED slot per outing (duplicate ownership prohibited by default).
    this.sql.exec("CREATE UNIQUE INDEX IF NOT EXISTS golfer_account_claimed ON golfer(account_id) WHERE account_id IS NOT NULL AND own_state='claimed'");
  }
  private addColumnIfMissing(table: string, col: string, decl: string): void {
    try {
      const cols = this.sql.exec(`PRAGMA table_info(${table})`).toArray() as any[];
      if (!cols.some((c) => c.name === col)) this.sql.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${decl}`);
    } catch { /* table absent or ALTER unsupported — CREATE TABLE above already carries the column */ }
  }

  // ---- config -------------------------------------------------------------------------------
  getConfig(): RegConfig {
    const row = this.sql.exec("SELECT v FROM reg_config WHERE k='config'").toArray()[0] as any;
    if (!row) return { ...DEFAULT_CONFIG };
    try { return { ...DEFAULT_CONFIG, ...JSON.parse(row.v) }; } catch { return { ...DEFAULT_CONFIG }; }
  }
  private writeConfig(next: RegConfig): void {
    this.sql.exec("INSERT INTO reg_config (k,v) VALUES ('config',?1) ON CONFLICT(k) DO UPDATE SET v=?1", JSON.stringify(next));
  }

  // Staff config patch (F2). Only PATCHABLE fields; validated for type/range; a capacity reduction
  // below current OCCUPIED (registered) golfers is rejected INSIDE the transaction. Does not touch
  // existing registrations.
  setConfig(patch: Partial<RegConfig>): { ok: true; config: RegConfig } | { ok: false; error: ConfigError } {
    const filtered: Partial<RegConfig> = {};
    for (const k of PATCHABLE) if (k in patch) (filtered as any)[k] = (patch as any)[k];
    const verr = validateConfigPatch(filtered);
    if (verr) return { ok: false, error: verr };
    let result!: { ok: true; config: RegConfig } | { ok: false; error: ConfigError };
    this.storage.transactionSync(() => {
      const cur = this.getConfig();
      const next = { ...cur, ...filtered };
      if (next.capacity != null) {
        const occupied = this.countGolfers("registered");
        if (next.capacity < occupied) { result = { ok: false, error: "capacity_below_occupied" }; return; }
      }
      this.writeConfig(next);
      result = { ok: true, config: next };
    });
    return result;
  }

  // INTERNAL enable + rotation (never reachable from a staff config patch; F3). ENABLES signup and
  // bumps the generation so every older link dies. The secret is DETERMINISTICALLY DERIVED from an env
  // key + orgId + code + the new generation when a key is available (F6: redisplayable later without
  // rotation; two concurrent rotates compute the SAME secret, so this is race-safe) — otherwise a random
  // secret (not redisplayable). Only the hash + generation are stored; the secret is never at rest.
  async rotateSignupSecret(adminKey?: string, orgId?: string, code?: string): Promise<{ secret: string; nonce: number; deterministic: boolean }> {
    const nonce = this.getConfig().signupNonce + 1;
    const deterministic = !!(adminKey && orgId && code);
    const secret = deterministic ? await deriveSignupSecret(adminKey!, orgId!, code!, nonce) : genToken();
    const hash = await sha256Hex(secret);
    this.storage.transactionSync(() => {
      const cur = this.getConfig();
      this.writeConfig({ ...cur, enabled: true, signupSecretHash: hash, signupNonce: nonce });
    });
    return { secret, nonce, deterministic };
  }
  // F6 — re-derive the CURRENT signup secret for an authorized redisplay, without rotating. Returns
  // nothing usable if signup is closed, no env key is available, or the stored link predates derivation.
  async deriveCurrentSecret(adminKey?: string, orgId?: string, code?: string):
    Promise<{ ok: boolean; enabled: boolean; secret?: string; nonce?: number; recoverable?: boolean }> {
    const cfg = this.getConfig();
    if (!cfg.enabled || !cfg.signupSecretHash) return { ok: false, enabled: false };
    if (!adminKey || !orgId || !code) return { ok: false, enabled: true, recoverable: false };
    const secret = await deriveSignupSecret(adminKey, orgId, code, cfg.signupNonce);
    if (!hashEq(await sha256Hex(secret), cfg.signupSecretHash)) return { ok: false, enabled: true, recoverable: false };
    return { ok: true, enabled: true, secret, nonce: cfg.signupNonce };
  }
  // INTERNAL disable (F3): close signup AND clear the authoritative hash + bump the generation, so a
  // later config change (or a re-enable) can never revive the old link — a fresh rotate is required.
  disableSignup(): { nonce: number } {
    let nonce = 0;
    this.storage.transactionSync(() => {
      const cur = this.getConfig();
      nonce = cur.signupNonce + 1;
      this.writeConfig({ ...cur, enabled: false, signupSecretHash: null, signupNonce: nonce });
    });
    return { nonce };
  }
  // Authoritative signup-secret check (used by the public resolve path): validates the presented secret
  // against the CURRENT stored hash AND enabled state — not merely "enabled".
  async verifySignupSecret(presented: string): Promise<boolean> {
    const cfg = this.getConfig();
    if (!cfg.enabled || !cfg.signupSecretHash) return false; // fail closed
    return hashEq(await sha256Hex(presented), cfg.signupSecretHash);
  }
  signupNonce(): number { return this.getConfig().signupNonce; }

  // ---- counts (F1 — reconciliation, per status) --------------------------------------------
  countGolfers(status?: RegStatus): number {
    const q = status
      ? this.sql.exec("SELECT COUNT(*) AS n FROM golfer g JOIN registration r ON r.id=g.reg_id WHERE r.status=?1", status)
      : this.sql.exec("SELECT COUNT(*) AS n FROM golfer g JOIN registration r ON r.id=g.reg_id WHERE r.status!='cancelled'");
    return Number((q.toArray()[0] as any)?.n || 0);
  }
  counts(): Counts {
    const rows = this.sql.exec(
      "SELECT r.status AS s, COUNT(*) AS n FROM golfer g JOIN registration r ON r.id=g.reg_id GROUP BY r.status").toArray() as any[];
    const c: Counts = { registered: 0, waitlisted: 0, cancelled: 0, total: 0, checkedIn: 0 };
    for (const r of rows) { if (r.s in c) (c as any)[r.s] = Number(r.n); c.total += Number(r.n); }
    c.checkedIn = Number((this.sql.exec("SELECT COUNT(*) AS n FROM golfer g JOIN registration r ON r.id=g.reg_id WHERE r.status='registered' AND g.checkin='checkedin'").toArray()[0] as any)?.n || 0);
    return c;
  }

  // ---- create (F2 + F3 + capacity F1) ------------------------------------------------------
  // All validation and the authoritative signup/deadline/capacity checks run INSIDE one transaction
  // against CURRENT state. Recovery (live idem row, or the client-held management secret for an
  // already-committed submission) is resolved first and BYPASSES the open/rotation/deadline gates so a
  // legitimate registrant can always recover — even after closure or rotation (F3). A genuinely new
  // submission is gated. Hashing is done by the caller before the txn; comparisons use current rows.
  createRegistration(input: {
    idemKeyHash: string;
    payloadHash: string;
    mgmtHash: string;
    teamName: string | null;
    golfers: any[];
    kind?: unknown;                 // explicit "individual" | "team" (validated against mode; F4)
    now: number;
    isStaff?: boolean;              // staff create: bypass public-open/rotation/deadline gate
    presentedSignupHash?: string;   // public: sha256(presented signup secret), compared to current hash in-txn
    forceWaitlist?: boolean;        // caller forces waitlist (e.g. staff)
  }):
    | { ok: true; regId: RowId; golferIds: RowId[]; status: RegStatus; replay: boolean }
    | { ok: false; error: "idem_conflict" | "capacity" | "closed" | "rotated" | "deadline" | "config"; field?: SubmitField; reason?: string } {
    let result!:
      | { ok: true; regId: RowId; golferIds: RowId[]; status: RegStatus; replay: boolean }
      | { ok: false; error: "idem_conflict" | "capacity" | "closed" | "rotated" | "deadline" | "config"; field?: SubmitField; reason?: string };

    this.storage.transactionSync(() => {
      // (1) live idempotency row → recovery replay, regardless of current open/rotation/deadline.
      const prior = this.sql.exec(
        "SELECT payload_hash, secret_hash, reg_id, expires_at FROM idem WHERE key_hash=?1", input.idemKeyHash).toArray()[0] as any;
      if (prior && Number(prior.expires_at) > input.now) {
        if (!hashEq(prior.payload_hash, input.payloadHash) || !hashEq(prior.secret_hash, input.mgmtHash)) { result = { ok: false, error: "idem_conflict" }; return; }
        result = this.replay(prior.reg_id); return;
      }
      if (prior) this.sql.exec("DELETE FROM idem WHERE key_hash=?1", input.idemKeyHash); // expired

      // (2) recovery by client-held management secret for an ALREADY-COMMITTED submission. This covers a
      // lost-response retry after the idem key expired: it must NOT silently create a duplicate.
      const byMgmt = this.sql.exec("SELECT id, payload_hash FROM registration WHERE mgmt_hash=?1", input.mgmtHash).toArray()[0] as any;
      if (byMgmt) {
        if (!hashEq(byMgmt.payload_hash, input.payloadHash)) { result = { ok: false, error: "idem_conflict" }; return; }
        // refresh the idem row so future fast retries hit path (1)
        this.sql.exec("INSERT INTO idem (key_hash,payload_hash,secret_hash,reg_id,created_at,expires_at) VALUES (?1,?2,?3,?4,?5,?6) ON CONFLICT(key_hash) DO UPDATE SET expires_at=?6",
          input.idemKeyHash, input.payloadHash, input.mgmtHash, byMgmt.id, input.now, input.now + IDEM_TTL_MS);
        result = this.replay(byMgmt.id); return;
      }

      // (3) NEW submission — authoritative gate against CURRENT config (F3).
      const cfg = this.getConfig();
      if (!input.isStaff) {
        if (!cfg.enabled) { result = { ok: false, error: "closed" }; return; }
        if (!cfg.signupSecretHash || !hashEq(cfg.signupSecretHash, input.presentedSignupHash || "")) { result = { ok: false, error: "rotated" }; return; }
        if (cfg.deadline != null && input.now > cfg.deadline) { result = { ok: false, error: "deadline" }; return; }
      }
      // authoritative validation (mode/teamSize/contact/name/kind)
      const v = validateSubmission(cfg, input.teamName, input.golfers, input.kind);
      if (!v.ok) { result = { ok: false, error: "config", field: v.field, reason: v.reason }; return; }

      // Capacity in OCCUPIED (registered) golfers only (F1), with STRICT no-queue-bypass (F3): a new
      // entry registers ONLY if there is room AND no one is already waiting. If the event is full OR a
      // waitlist already exists, the new entry joins the waitlist (never jumps ahead of golfers already
      // in line); if the waitlist is off and it won't fit, it is refused. Capacity is never exceeded,
      // and there is no silent override here — staff move people up only via audited promotion.
      let status: RegStatus = "registered";
      if (input.forceWaitlist) {
        status = "waitlisted";
      } else {
        const occupied = this.countGolfers("registered");
        const overCap = cfg.capacity != null && occupied + v.golfers.length > cfg.capacity;
        const queueExists = this.countGolfers("waitlisted") > 0;
        if (overCap || queueExists) {
          if (cfg.waitlist || queueExists) status = "waitlisted";
          else { result = { ok: false, error: "capacity" }; return; }
        }
      }

      const regId = "reg_" + crypto.randomUUID().replace(/-/g, "");
      this.sql.exec("INSERT INTO registration (id,status,team_name,mgmt_hash,payload_hash,created_at,kind) VALUES (?1,?2,?3,?4,?5,?6,?7)",
        regId, status, v.teamName, input.mgmtHash, input.payloadHash, input.now, v.kind);
      const golferIds: RowId[] = [];
      v.golfers.forEach((person, i) => {
        const gid = "glf_" + crypto.randomUUID().replace(/-/g, "");
        golferIds.push(gid);
        // `seq` preserves the entry order within a registration (golfers share one created_at), so the
        // roster always reads back in the order the registrant entered them.
        this.sql.exec("INSERT INTO golfer (id,reg_id,name,email,phone,checkin,created_at,seq) VALUES (?1,?2,?3,?4,?5,'none',?6,?7)",
          gid, regId, person.name, person.email, person.phone, input.now, i);
      });
      this.sql.exec("INSERT INTO idem (key_hash,payload_hash,secret_hash,reg_id,created_at,expires_at) VALUES (?1,?2,?3,?4,?5,?6)",
        input.idemKeyHash, input.payloadHash, input.mgmtHash, regId, input.now, input.now + IDEM_TTL_MS);
      result = { ok: true, regId, golferIds, status, replay: false };
    });
    return result;
  }

  private replay(regId: RowId): { ok: true; regId: RowId; golferIds: RowId[]; status: RegStatus; replay: boolean } {
    const reg = this.sql.exec("SELECT status FROM registration WHERE id=?1", regId).toArray()[0] as any;
    const gids = this.sql.exec("SELECT id FROM golfer WHERE reg_id=?1 ORDER BY seq,created_at,id", regId).toArray().map((r: any) => r.id);
    return { ok: true, regId, golferIds: gids, status: (reg?.status || "registered"), replay: true };
  }

  authRegistration(regId: RowId, mgmtHash: string): boolean {
    const row = this.sql.exec("SELECT mgmt_hash FROM registration WHERE id=?1", regId).toArray()[0] as any;
    return !!row && hashEq(row.mgmt_hash, mgmtHash);
  }

  // F1 — independent recovery: find an EXISTING registration by the client-held management secret's
  // hash, WITHOUT the signup link and WITHOUT the regId (which was lost with the response). This never
  // creates anything; a purged registration has no row, so it cannot be recovered or recreated.
  findByMgmt(mgmtHash: string): RowId | null {
    const row = this.sql.exec("SELECT id FROM registration WHERE mgmt_hash=?1", mgmtHash).toArray()[0] as any;
    return row ? String(row.id) : null;
  }

  // A registrant's OWN record for self-management (includes the contact THEY entered; never a secret).
  getRegistration(regId: RowId): { id: RowId; status: RegStatus; kind: string; teamName: string | null; createdAt: number; golfers: Golfer[] } | null {
    const r = this.sql.exec("SELECT id,status,kind,team_name,created_at FROM registration WHERE id=?1", regId).toArray()[0] as any;
    if (!r) return null;
    const golfers = this.sql.exec("SELECT id,reg_id,name,email,phone,checkin,created_at FROM golfer WHERE reg_id=?1 ORDER BY seq,created_at,id", regId)
      .toArray().map((x: any) => ({ id: x.id, regId: x.reg_id, name: x.name, email: x.email, phone: x.phone, checkin: x.checkin as GolferCheckin, createdAt: Number(x.created_at) }));
    return { id: r.id, status: r.status as RegStatus, kind: r.kind || "individual", teamName: r.team_name, createdAt: Number(r.created_at), golfers };
  }

  cancelRegistration(regId: RowId): boolean {
    let changed = false;
    this.storage.transactionSync(() => {
      const r = this.sql.exec("SELECT status FROM registration WHERE id=?1", regId).toArray()[0] as any;
      if (!r || r.status === "cancelled") return;
      this.sql.exec("UPDATE registration SET status='cancelled' WHERE id=?1", regId);
      // A cancelled registration's golfers can no longer be eligible claimants: revoke their claims so a
      // cancelled assignment cannot be redeemed (F4). Scores/sk are untouched (A.2d decides detach).
      this.sql.exec("UPDATE claim SET revoked=1 WHERE reg_id=?1", regId);
      changed = true;
    });
    return changed;
  }

  // ---- waitlist promotion (F3 — STRICT FIFO + audited explicit override) -------------------
  // Promote a specific waitlisted registration to registered. Must FIT occupied capacity (never
  // exceeded). STRICT FIFO: the oldest waitlisted entry has priority even when IT cannot fit — so
  // without `override`, promoting any entry that is not the current FIFO head is refused. An override
  // is an explicit staff decision and is AUDITED (actor + timestamp + affected reg). `actor` is the
  // authenticated staff id, carried from the Worker.
  promoteRegistration(regId: RowId, opts: { override?: boolean; actor?: string; now?: number } = {}):
    { ok: true; overridden: boolean } | { ok: false; error: "not_waitlisted" | "capacity" | "fifo" } {
    let result!: { ok: true; overridden: boolean } | { ok: false; error: "not_waitlisted" | "capacity" | "fifo" };
    this.storage.transactionSync(() => {
      const reg = this.sql.exec("SELECT status, created_at FROM registration WHERE id=?1", regId).toArray()[0] as any;
      if (!reg || reg.status !== "waitlisted") { result = { ok: false, error: "not_waitlisted" }; return; }
      const n = Number((this.sql.exec("SELECT COUNT(*) AS n FROM golfer WHERE reg_id=?1", regId).toArray()[0] as any)?.n || 0);
      const cfg = this.getConfig();
      if (cfg.capacity != null && this.countGolfers("registered") + n > cfg.capacity) { result = { ok: false, error: "capacity" }; return; }
      // Strict FIFO: is this the OLDEST waitlisted entry? If not, an override is required — regardless of
      // whether the older entries could fit. The oldest keeps its place in line.
      const head = this.sql.exec("SELECT id FROM registration WHERE status='waitlisted' ORDER BY created_at,id LIMIT 1").toArray()[0] as any;
      const isHead = head && head.id === regId;
      if (!isHead && !opts.override) { result = { ok: false, error: "fifo" }; return; }
      this.sql.exec("UPDATE registration SET status='registered', opened_at=?2 WHERE id=?1", regId, opts.now || Date.now());
      const overridden = !isHead; // promoting a non-head entry is an override
      if (overridden) this.sql.exec("INSERT INTO reg_audit (action,actor,reg_id,detail,created_at) VALUES ('promote_override',?1,?2,?3,?4)",
        opts.actor || null, regId, JSON.stringify({ skippedHead: head?.id || null }), opts.now || Date.now());
      result = { ok: true, overridden };
    });
    return result;
  }

  // Fill freed capacity in STRICT FIFO order: promote the oldest waitlisted entry IF it fits. If the
  // oldest does NOT fit, STOP — never skip ahead to a smaller later entry (that needs an explicit
  // override). Returns the promoted id, or the blocked head id when the queue head can't fit.
  promoteNext(opts: { actor?: string; now?: number } = {}): { promoted: RowId | null; blocked: RowId | null } {
    let out: { promoted: RowId | null; blocked: RowId | null } = { promoted: null, blocked: null };
    this.storage.transactionSync(() => {
      const cfg = this.getConfig();
      const remaining = cfg.capacity == null ? Infinity : cfg.capacity - this.countGolfers("registered");
      const head = this.sql.exec(
        "SELECT r.id, COUNT(g.id) AS n FROM registration r JOIN golfer g ON g.reg_id=r.id WHERE r.status='waitlisted' GROUP BY r.id ORDER BY r.created_at,r.id LIMIT 1").toArray()[0] as any;
      if (!head) return;
      if (Number(head.n) <= remaining) { this.sql.exec("UPDATE registration SET status='registered', opened_at=?2 WHERE id=?1", head.id, opts.now || Date.now()); out = { promoted: head.id, blocked: null }; }
      else out = { promoted: null, blocked: head.id };
    });
    return out;
  }

  /** P18 M6 — places that opened go to those who wait, in their order, while the outing says so. The same strict order as by hand: a group at the head of the
   *  line that does not fit yet is never passed. Every one is written down. Returns how many got a place. */
  fillOpenings(now = Date.now()): number {
    const cfg = this.getConfig(); if (!cfg.autoFill || !cfg.waitlist) return 0;
    for (let n = 0; ; n++) {
      const r = n < 500 ? this.promoteNext({ now }) : null; if (!r?.promoted) return n;
      this.sql.exec("INSERT INTO reg_audit (action,actor,reg_id,detail,created_at) VALUES ('filled',NULL,?1,NULL,?2)", r.promoted, now);
    }
  }
  /** What this golfer's own calendar says about the entry: waiting, and when a place opened. By the claimed place, or by the entry made with this account. */
  standing(accountId: string, regId: string | null): { wait: boolean; openedAt: number | null } | null {
    const r = ((accountId && this.sql.exec("SELECT r.status, r.opened_at FROM golfer g JOIN registration r ON r.id=g.reg_id WHERE g.account_id=?1 AND g.own_state='claimed' AND r.status!='cancelled' LIMIT 1", accountId).toArray()[0])
      || (regId && this.sql.exec("SELECT status, opened_at FROM registration WHERE id=?1 AND status!='cancelled'", regId).toArray()[0])) as any;
    return r ? { wait: r.status === "waitlisted", openedAt: r.status === "registered" && r.opened_at ? Number(r.opened_at) : null } : null;
  }

  auditLog(limit = 50): any[] {
    return this.sql.exec("SELECT action,actor,reg_id,detail,created_at FROM reg_audit ORDER BY id DESC LIMIT ?1", Math.min(200, limit)).toArray() as any[];
  }

  // Staff roster: searchable (team name or any golfer name), status-filtered, offset-paginated with a
  // total for the filtered set. Bounded per outing; offset paging is fine for a ≤few-hundred-golfer
  // event. `includeContact` gates whether email/phone are returned at all (viewContact permission; the
  // Worker passes false for ordinary `view` so PII never leaves the DO for an unauthorized role).
  listRegistrations(opts: { /** the whole list, for the server's own work (seating, groups, passes); a page sent to a screen never has more than 200 */ all?: boolean; limit?: number; offset?: number; search?: string; status?: RegStatus; includeContact?: boolean } = {}):
    { registrations: (Registration & { kind: string; golfers: Golfer[] })[]; total: number } {
    const limit = opts.all ? -1 : Math.max(1, Math.min(200, opts.limit || 50)); // (-1: no limit)
    const offset = Math.max(0, opts.offset || 0);
    const where: string[] = []; const args: any[] = [];
    if (opts.status) { where.push("r.status = ?"); args.push(opts.status); }
    if (opts.search && opts.search.trim()) {
      const like = opts.search.trim().toLowerCase(); // (instr, not LIKE: a LIKE pattern may not be longer than 50 bytes)
      where.push("(instr(LOWER(COALESCE(r.team_name,'')), ?) > 0 OR EXISTS (SELECT 1 FROM golfer g2 WHERE g2.reg_id=r.id AND instr(LOWER(g2.name), ?) > 0))");
      args.push(like, like);
    }
    const w = where.length ? " WHERE " + where.join(" AND ") : "";
    const total = Number((this.sql.exec("SELECT COUNT(*) AS n FROM registration r" + w, ...args).toArray()[0] as any)?.n || 0);
    const rows = this.sql.exec("SELECT id,status,kind,team_name,created_at FROM registration r" + w + " ORDER BY created_at,id LIMIT ? OFFSET ?", ...args, limit, offset).toArray() as any[];
    const out = rows.map((r) => {
      const golfers = this.sql.exec("SELECT id,reg_id,name,email,phone,checkin,created_at FROM golfer WHERE reg_id=?1 ORDER BY seq,created_at,id", r.id)
        .toArray().map((x: any) => ({ id: x.id, regId: x.reg_id, name: x.name, email: opts.includeContact ? x.email : null, phone: opts.includeContact ? x.phone : null, checkin: x.checkin as GolferCheckin, createdAt: Number(x.created_at) }));
      return { id: r.id, status: r.status as RegStatus, kind: r.kind || "individual", teamName: r.team_name, createdAt: Number(r.created_at), golfers };
    });
    return { registrations: out, total };
  }

  // ---- staff corrections (A.2c) ------------------------------------------------------------
  // All transactional; capacity-aware; never silently oversell. Contact values re-validated by the
  // Worker against the event's contact policy before these are called.
  updateTeamName(regId: RowId, teamName: string | null): boolean {
    let ok = false;
    this.storage.transactionSync(() => {
      const r = this.sql.exec("SELECT id FROM registration WHERE id=?1", regId).toArray()[0] as any;
      if (!r) return;
      this.sql.exec("UPDATE registration SET team_name=?2 WHERE id=?1", regId, teamName != null ? String(teamName).slice(0, TEAMNAME_MAX) : null);
      ok = true;
    });
    return ok;
  }
  updateGolfer(golferId: RowId, patch: { name?: string; email?: string | null; phone?: string | null }): boolean {
    let ok = false;
    this.storage.transactionSync(() => {
      const g = this.sql.exec("SELECT id FROM golfer WHERE id=?1", golferId).toArray()[0] as any;
      if (!g) return;
      if (patch.name !== undefined) this.sql.exec("UPDATE golfer SET name=?2 WHERE id=?1", golferId, String(patch.name).slice(0, NAME_MAX));
      if (patch.email !== undefined) this.sql.exec("UPDATE golfer SET email=?2 WHERE id=?1", golferId, patch.email);
      if (patch.phone !== undefined) this.sql.exec("UPDATE golfer SET phone=?2 WHERE id=?1", golferId, patch.phone);
      ok = true;
    });
    return ok;
  }
  // Add a golfer to a team registration. Capacity-aware for a REGISTERED team: refuses if it would
  // exceed capacity (staff must raise capacity explicitly — no silent oversell). Respects teamSize.
  addGolfer(regId: RowId, person: { name: string; email: string | null; phone: string | null }, now: number):
    { ok: true; golferId: RowId } | { ok: false; error: "not_found" | "team_full" | "capacity" | "not_team" } {
    let result!: { ok: true; golferId: RowId } | { ok: false; error: "not_found" | "team_full" | "capacity" | "not_team" };
    this.storage.transactionSync(() => {
      const r = this.sql.exec("SELECT status, kind FROM registration WHERE id=?1", regId).toArray()[0] as any;
      if (!r) { result = { ok: false, error: "not_found" }; return; }
      if (r.kind !== "team") { result = { ok: false, error: "not_team" }; return; }
      const cfg = this.getConfig();
      const cur = Number((this.sql.exec("SELECT COUNT(*) AS n FROM golfer WHERE reg_id=?1", regId).toArray()[0] as any)?.n || 0);
      if (cur >= cfg.teamSize) { result = { ok: false, error: "team_full" }; return; }
      if (r.status === "registered" && cfg.capacity != null && this.countGolfers("registered") + 1 > cfg.capacity) { result = { ok: false, error: "capacity" }; return; }
      const maxSeq = Number((this.sql.exec("SELECT COALESCE(MAX(seq),-1) AS m FROM golfer WHERE reg_id=?1", regId).toArray()[0] as any)?.m ?? -1);
      const gid = "glf_" + crypto.randomUUID().replace(/-/g, "");
      this.sql.exec("INSERT INTO golfer (id,reg_id,name,email,phone,checkin,created_at,seq) VALUES (?1,?2,?3,?4,?5,'none',?6,?7)",
        gid, regId, person.name, person.email, person.phone, now, maxSeq + 1);
      result = { ok: true, golferId: gid };
    });
    return result;
  }
  // Remove a golfer from a team; never removes the last golfer (cancel the registration instead).
  removeGolfer(golferId: RowId): { ok: true } | { ok: false; error: "not_found" | "last_golfer" } {
    let result!: { ok: true } | { ok: false; error: "not_found" | "last_golfer" };
    this.storage.transactionSync(() => {
      const g = this.sql.exec("SELECT reg_id FROM golfer WHERE id=?1", golferId).toArray()[0] as any;
      if (!g) { result = { ok: false, error: "not_found" }; return; }
      const cnt = Number((this.sql.exec("SELECT COUNT(*) AS n FROM golfer WHERE reg_id=?1", g.reg_id).toArray()[0] as any)?.n || 0);
      if (cnt <= 1) { result = { ok: false, error: "last_golfer" }; return; }
      this.sql.exec("DELETE FROM golfer WHERE id=?1", golferId);
      this.sql.exec("DELETE FROM claim WHERE golfer_id=?1", golferId); // drop any unclaimed scoring link
      result = { ok: true };
    });
    return result;
  }
  // Safe hard-delete of a registration: removes its golfers, claims and idempotency rows too, so no
  // orphan or recoverable remnant is left. Never touches scoring state or any `sk:*`.
  deleteRegistration(regId: RowId): boolean {
    let ok = false;
    this.storage.transactionSync(() => {
      const r = this.sql.exec("SELECT id FROM registration WHERE id=?1", regId).toArray()[0] as any;
      if (!r) return;
      this.sql.exec("DELETE FROM golfer WHERE reg_id=?1", regId);
      this.sql.exec("DELETE FROM claim WHERE reg_id=?1", regId);
      this.sql.exec("DELETE FROM idem WHERE reg_id=?1", regId);
      this.sql.exec("DELETE FROM registration WHERE id=?1", regId);
      ok = true;
    });
    return ok;
  }
  // Per-golfer check-in toggle (counts/UX only in A.2c; check-in does NOT grant scoring credentials —
  // that secure path is A.2d). Only a registered golfer can be checked in.
  setCheckin(golferId: RowId, checkedIn: boolean): boolean {
    let ok = false;
    this.storage.transactionSync(() => {
      const row = this.sql.exec("SELECT r.status AS s FROM golfer g JOIN registration r ON r.id=g.reg_id WHERE g.id=?1", golferId).toArray()[0] as any;
      if (!row || row.s !== "registered") return;
      this.sql.exec("UPDATE golfer SET checkin=?2 WHERE id=?1", golferId, checkedIn ? "checkedin" : "none");
      ok = true;
    });
    return ok;
  }

  // ---- A.3 Phase A: account <-> slot ownership (separate concept from the scoring credential) ----
  // A slot is Open (nobody), Pending (a candidate account selected it, awaiting proof/approval), Claimed
  // (an account owns it) or Guest (a device-held hashed recovery token owns it). Ownership NEVER grants a
  // scoring credential; that is the claim/sk path.
  ownershipOf(golferId: RowId): { state: string; accountId: string | null; hasGuest: boolean; proof: string | null; ownedAt: number | null } | null {
    const r = this.sql.exec("SELECT own_state, account_id, guest_hash, own_proof, owned_at FROM golfer WHERE id=?1", golferId).toArray()[0] as any;
    if (!r) return null;
    return { state: String(r.own_state || "open"), accountId: r.account_id ?? null, hasGuest: !!r.guest_hash, proof: r.own_proof ?? null, ownedAt: r.owned_at ?? null };
  }
  // The slot an account currently CLAIMS in this outing (duplicate-ownership guard). Pending candidacy does
  // not count as ownership.
  holds(accountId: string, regId: string | null): boolean {
    if (accountId && this.sql.exec("SELECT g.id FROM golfer g JOIN registration r ON r.id=g.reg_id WHERE g.account_id=?1 AND g.own_state='claimed' AND r.status!='cancelled' LIMIT 1", accountId).toArray().length) return true;
    return !!regId && this.sql.exec("SELECT id FROM registration WHERE id=?1 AND status!='cancelled' LIMIT 1", regId).toArray().length > 0;
  }
  accountSlot(accountId: string): RowId | null {
    const r = this.sql.exec("SELECT id FROM golfer WHERE account_id=?1 AND own_state='claimed' LIMIT 1", accountId).toArray()[0] as any;
    return r ? String(r.id) : null;
  }
  // A signed-in account selects a candidate slot. Candidate identification only — it establishes NO
  // ownership and NO credential; it just marks intent pending proof (a personal invitation) or staff
  // approval. The slot must be registered and Open (or already pending for this same account), and the
  // account must not already claim another slot.
  candidateSelect(golferId: RowId, accountId: string, now: number): { ok: true } | { ok: false; error: string } {
    const g = this.sql.exec("SELECT g.own_state AS st, g.account_id AS aid, g.owned_at AS oat, r.status AS rs FROM golfer g JOIN registration r ON r.id=g.reg_id WHERE g.id=?1", golferId).toArray()[0] as any;
    if (!g) return { ok: false, error: "not_found" };
    if (g.rs !== "registered") return { ok: false, error: "not_registered" };
    const state = String(g.st || "open");
    const freshPending = state === "pending" && g.oat != null && Number(g.oat) > now - PENDING_TTL_MS;
    if (state === "claimed") return { ok: false, error: g.aid === accountId ? "already_yours" : "slot_taken" };
    if (state === "guest") return { ok: false, error: "slot_guest" };
    // A FRESH pending reservation by another account holds the slot; a STALE one does not (it is overwritten).
    if (freshPending && g.aid && g.aid !== accountId) return { ok: false, error: "slot_pending_other" };
    // One account occupies at most one slot — a CLAIMED slot anywhere, or a FRESH pending elsewhere, blocks.
    const claimedElsewhere = this.sql.exec("SELECT id FROM golfer WHERE account_id=?1 AND own_state='claimed' AND id!=?2 LIMIT 1", accountId, golferId).toArray()[0];
    if (claimedElsewhere) return { ok: false, error: "account_has_slot" };
    const freshPendingElsewhere = this.sql.exec("SELECT id FROM golfer WHERE account_id=?1 AND own_state='pending' AND id!=?2 AND owned_at > ?3 LIMIT 1", accountId, golferId, now - PENDING_TTL_MS).toArray()[0];
    if (freshPendingElsewhere) return { ok: false, error: "account_has_slot" };
    this.sql.exec("UPDATE golfer SET account_id=?2, own_state='pending', own_proof='candidate', owned_at=?3 WHERE id=?1", golferId, accountId, now);
    return { ok: true };
  }

  // Candidate cancellation / wrong-selection recovery: a golfer releases their OWN pending reservation back
  // to open (so they can pick another slot, or a different golfer can select it). Only the pending holder may
  // cancel; a claimed slot is not affected (that needs staff reopen).
  cancelCandidate(golferId: RowId, accountId: string): { ok: true } | { ok: false; error: string } {
    const g = this.sql.exec("SELECT own_state AS st, account_id AS aid FROM golfer WHERE id=?1", golferId).toArray()[0] as any;
    if (!g) return { ok: false, error: "not_found" };
    if (String(g.st) !== "pending") return { ok: false, error: "not_pending" };
    if (g.aid !== accountId) return { ok: false, error: "not_yours" };
    this.sql.exec("UPDATE golfer SET account_id=NULL, own_state='open', own_proof=NULL, owned_at=NULL WHERE id=?1", golferId);
    return { ok: true };
  }
  // Finalize ownership. proof is 'invite' (a valid personal invitation, verified by the caller) or 'staff'
  // (staff-assisted). From Open or Pending-for-this-account to Claimed. Enforces one-account-one-slot.
  claimSlot(golferId: RowId, accountId: string, proof: "invite" | "staff", byStaff: boolean, now: number): { ok: true } | { ok: false; error: string } {
    const g = this.sql.exec("SELECT g.own_state AS st, g.account_id AS aid, r.status AS rs FROM golfer g JOIN registration r ON r.id=g.reg_id WHERE g.id=?1", golferId).toArray()[0] as any;
    if (!g) return { ok: false, error: "not_found" };
    if (g.rs !== "registered") return { ok: false, error: "not_registered" };
    const state = String(g.st || "open");
    // Only a slot already CLAIMED by a different account blocks. A pending candidate reservation (by anyone,
    // including an unverified "this is me" from another account) is NOT ownership and never obstructs a claim:
    // the invitation (proof=invite) and the staff claim (proof=staff) are both authoritative proofs of
    // ownership and override a pending reservation, which is overwritten below.
    if (state === "claimed" && g.aid && g.aid !== accountId) return { ok: false, error: "slot_taken" };
    if (state === "guest") return { ok: false, error: "slot_guest" };
    const existing = this.accountSlot(accountId);
    if (existing && existing !== String(golferId)) return { ok: false, error: "account_has_slot" };
    this.sql.exec("UPDATE golfer SET account_id=?2, own_state='claimed', own_proof=?3, own_by_staff=?4, owned_at=?5, guest_hash=NULL WHERE id=?1", golferId, accountId, proof, byStaff ? 1 : 0, now);
    // Release any OTHER pending reservation this account was holding (it has now claimed its real slot), so a
    // stray candidacy can't keep a second slot tied up.
    this.sql.exec("UPDATE golfer SET account_id=NULL, own_state='open', own_proof=NULL, owned_at=NULL WHERE account_id=?1 AND own_state='pending' AND id!=?2", accountId, golferId);
    return { ok: true };
  }
  // Attach a guest (no account): store a HASHED recovery token only. The plaintext never touches the DB.
  async setGuest(golferId: RowId, guestTokenPlain: string, now: number): Promise<{ ok: true } | { ok: false; error: string }> {
    const g = this.sql.exec("SELECT g.own_state AS st, g.account_id AS aid, r.status AS rs FROM golfer g JOIN registration r ON r.id=g.reg_id WHERE g.id=?1", golferId).toArray()[0] as any;
    if (!g) return { ok: false, error: "not_found" };
    if (g.rs !== "registered") return { ok: false, error: "not_registered" };
    if (String(g.st) === "claimed" && g.aid) return { ok: false, error: "slot_taken" };
    const hash = await sha256Hex(guestTokenPlain);
    this.sql.exec("UPDATE golfer SET guest_hash=?2, own_state='guest', own_proof='self', account_id=NULL, owned_at=?3 WHERE id=?1", golferId, hash, now);
    return { ok: true };
  }
  async verifyGuest(golferId: RowId, guestTokenPlain: string): Promise<boolean> {
    const r = this.sql.exec("SELECT guest_hash FROM golfer WHERE id=?1", golferId).toArray()[0] as any;
    if (!r || !r.guest_hash) return false;
    return hashEq(await sha256Hex(guestTokenPlain), String(r.guest_hash));
  }
  // Convert a GUEST slot to Claimed by an account. The CALLER must have already verified guest-ownership
  // proof. Keeps the scoring credential (the guest keeps scoring); clears the guest token. Enforces
  // one-account-one-slot.
  attachGuest(golferId: RowId, accountId: string, now: number): { ok: true } | { ok: false; error: string } {
    const g = this.sql.exec("SELECT own_state AS st FROM golfer WHERE id=?1", golferId).toArray()[0] as any;
    if (!g) return { ok: false, error: "not_found" };
    if (String(g.st) !== "guest") return { ok: false, error: "not_guest" };
    const held = this.sql.exec("SELECT id FROM golfer WHERE account_id=?1 AND own_state IN ('pending','claimed') AND id!=?2 LIMIT 1", accountId, golferId).toArray()[0];
    if (held) return { ok: false, error: "account_has_slot" };
    // CONDITIONAL write — the WHERE re-asserts guest state, so if the slot changed between the check above and
    // here, the update affects no row and we report the conflict rather than clobbering a new owner.
    this.sql.exec("UPDATE golfer SET account_id=?2, own_state='claimed', own_proof='invite', guest_hash=NULL, owned_at=?3 WHERE id=?1 AND own_state='guest'", golferId, accountId, now);
    const now2 = this.sql.exec("SELECT own_state AS st, account_id AS aid FROM golfer WHERE id=?1", golferId).toArray()[0] as any;
    if (!now2 || String(now2.st) !== "claimed" || String(now2.aid || "") !== accountId) return { ok: false, error: "slot_changed" };
    return { ok: true };
  }
  // Staff reversal: return a slot to Open, clearing account/guest ownership. The CALLER also invalidates any
  // scoring credential and repairs attribution; legitimate scores are never deleted by this.
  reopenSlot(golferId: RowId): boolean {
    const g = this.sql.exec("SELECT id FROM golfer WHERE id=?1", golferId).toArray()[0];
    if (!g) return false;
    this.sql.exec("UPDATE golfer SET account_id=NULL, guest_hash=NULL, own_state='open', own_proof=NULL, own_by_staff=0, owned_at=NULL WHERE id=?1", golferId);
    return true;
  }
  // Staff visibility: ownership state per golfer. accountId is returned ONLY for staff use; it is NEVER put
  // in a public response (prevents account enumeration).
  listOwnership(): { golferId: RowId; state: string; accountId: string | null; byStaff: boolean }[] {
    return (this.sql.exec("SELECT id, own_state, account_id, own_by_staff FROM golfer").toArray() as any[])
      .map((r) => ({ golferId: String(r.id), state: String(r.own_state || "open"), accountId: r.account_id ?? null, byStaff: !!r.own_by_staff }));
  }

  // Lowercased names of all non-cancelled golfers (for CSV-import duplicate detection).
  activeNamesLower(): Set<string> {
    const rows = this.sql.exec("SELECT LOWER(g.name) AS n FROM golfer g JOIN registration r ON r.id=g.reg_id WHERE r.status!='cancelled'").toArray() as any[];
    return new Set(rows.map((r) => String(r.n)));
  }

  // CSV export rows (staff). Contact columns are included only when includeContact is true.
  exportRows(includeContact: boolean): string {
    const regs = this.sql.exec("SELECT id,status,kind,team_name FROM registration ORDER BY created_at,id").toArray() as any[];
    const head = includeContact ? ["Team", "Kind", "Status", "Name", "Email", "Phone", "Checked In"] : ["Team", "Kind", "Status", "Name", "Checked In"];
    const lines = [head.map(csvCell).join(",")];
    for (const r of regs) {
      const gs = this.sql.exec("SELECT name,email,phone,checkin FROM golfer WHERE reg_id=?1 ORDER BY seq,created_at,id", r.id).toArray() as any[];
      for (const g of gs) {
        const row = includeContact
          ? [r.team_name || "", r.kind, r.status, g.name, g.email || "", g.phone || "", g.checkin === "checkedin" ? "yes" : "no"]
          : [r.team_name || "", r.kind, r.status, g.name, g.checkin === "checkedin" ? "yes" : "no"];
        lines.push(row.map(csvCell).join(","));
      }
    }
    return lines.join("\r\n");
  }

  // ---- scoring claims (F4 — hardened; sk issuance wired in A.2d, NOT here) ------------------
  // Assign a golfer to a scoring-roster slot (pid) and issue a single-use claim. Requires an ACTIVE,
  // REGISTERED golfer (not cancelled/waitlisted) and a non-null pid, enforced inside the txn after
  // hashing. One pid maps to one golfer (unique index). Reissue replaces the secret for the SAME
  // (golfer,pid); it cannot resurrect a purged/cancelled assignment because the golfer+registration
  // must still be registered. Returns the cleartext secret for staff to hand out, or a typed error.
  // Assign a golfer to a scoring slot (pid) and issue a claim (A.2d). The secret is DETERMINISTICALLY
  // DERIVED from an env key + code + golferId + generation when a key is given (so staff can regenerate
  // printable cards and reissue without storing a secret), else random. Only the hash + generation are
  // stored. Requires a registered golfer and a non-null pid; one pid maps to exactly one golfer. `reissue`
  // bumps the generation (a new card; the old one stops working) WITHOUT disturbing an already-minted sk.
  async issueClaim(golferId: RowId, pid: string | null, now: number, opts: { adminKey?: string; code?: string; reissue?: boolean } = {}):
    Promise<{ ok: true; secret: string; gen: number; deterministic: boolean } | { ok: false; error: "no_pid" | "not_eligible" | "pid_taken" | "conflict" }> {
    if (pid == null || String(pid) === "") return { ok: false, error: "no_pid" };
    const deterministic = !!(opts.adminKey && opts.code);
    // R2-F5 — the generation is read, then the secret is DERIVED (async) OUTSIDE the transaction, so a
    // concurrent reissue could change the generation in between. We therefore revalidate the generation at
    // the WRITE boundary (inside the txn): if it changed, we retry with the fresh generation rather than
    // writing a stale secret_hash — so a re-assign can never silently undo a newer reissue. Bounded retries.
    for (let attempt = 0; attempt < 4; attempt++) {
      const pre = this.sql.exec("SELECT g.reg_id AS reg_id, r.status AS status, c.gen AS gen FROM golfer g JOIN registration r ON r.id=g.reg_id LEFT JOIN claim c ON c.golfer_id=g.id WHERE g.id=?1", golferId).toArray()[0] as any;
      if (!pre || pre.status !== "registered") return { ok: false, error: "not_eligible" };
      const baseGen = pre.gen != null ? Number(pre.gen) : 0;      // 0 = no claim row yet
      const targetGen = opts.reissue ? baseGen + 1 : (baseGen || 1);
      const secret = deterministic ? await deriveClaimSecret(opts.adminKey!, opts.code!, golferId, targetGen) : genToken();
      const hash = await sha256Hex(secret);
      let result: { ok: true; secret: string; gen: number; deterministic: boolean } | { ok: false; error: "no_pid" | "not_eligible" | "pid_taken" | "conflict" } | { retry: true } = { retry: true };
      this.storage.transactionSync(() => {
        const row = this.sql.exec("SELECT g.reg_id AS reg_id, r.status AS status, c.gen AS gen FROM golfer g JOIN registration r ON r.id=g.reg_id LEFT JOIN claim c ON c.golfer_id=g.id WHERE g.id=?1", golferId).toArray()[0] as any;
        if (!row || row.status !== "registered") { result = { ok: false, error: "not_eligible" }; return; }
        const curGen = row.gen != null ? Number(row.gen) : 0;
        if (curGen !== baseGen) { result = { retry: true }; return; } // a concurrent reissue/issue changed the generation → retry
        const taken = this.sql.exec("SELECT golfer_id FROM claim WHERE pid=?1", pid).toArray()[0] as any;
        if (taken && taken.golfer_id !== golferId) { result = { ok: false, error: "pid_taken" }; return; }
        this.sql.exec(
          `INSERT INTO claim (golfer_id,reg_id,pid,secret_hash,gen,used,revoked,created_at) VALUES (?1,?2,?3,?4,?5,0,0,?6)
           ON CONFLICT(golfer_id) DO UPDATE SET pid=?3, secret_hash=?4, gen=?5, revoked=0, created_at=?6`,
          golferId, row.reg_id, pid, hash, targetGen, now);
        result = { ok: true, secret, gen: targetGen, deterministic };
      });
      if (!("retry" in result)) return result;
    }
    return { ok: false, error: "conflict" };
  }

  revokeClaim(golferId: RowId): void {
    this.storage.transactionSync(() => { this.sql.exec("UPDATE claim SET revoked=1 WHERE golfer_id=?1", golferId); });
  }
  // A2e-2 — revoke AND advance the generation + clear the device binding. Used by unassign so a revoked pass
  // can NEVER become valid again through an ordinary re-assign: the re-assign writes the NEW generation's
  // secret, and the OLD printed card (old generation) can no longer redeem. A fresh device must re-bind.
  revokeClaimRotate(golferId: RowId): void {
    this.storage.transactionSync(() => { this.sql.exec("UPDATE claim SET revoked=1, gen=gen+1, bound_hash=NULL, used=0, used_at=NULL WHERE golfer_id=?1", golferId); });
  }
  // Single golfer + its registration status (for assignment: read the name without retyping, A.2d #3).
  getGolfer(golferId: RowId): { id: RowId; regId: RowId; name: string; status: RegStatus } | null {
    const r = this.sql.exec("SELECT g.id AS id, g.reg_id AS reg_id, g.name AS name, reg.status AS status FROM golfer g JOIN registration reg ON reg.id=g.reg_id WHERE g.id=?1", golferId).toArray()[0] as any;
    return r ? { id: r.id, regId: r.reg_id, name: r.name, status: r.status as RegStatus } : null;
  }
  claimInfo(golferId: RowId): { pid: string | null; gen: number; used: boolean; revoked: boolean; bound: boolean } | null {
    const c = this.sql.exec("SELECT pid,gen,used,revoked,bound_hash FROM claim WHERE golfer_id=?1", golferId).toArray()[0] as any;
    return c ? { pid: c.pid ?? null, gen: Number(c.gen || 1), used: !!Number(c.used), revoked: !!Number(c.revoked), bound: c.bound_hash != null } : null;
  }
  // All current scoring assignments for registered golfers (for printable claim cards). Includes the
  // golfer name + the generation so the Worker can re-derive each secret; NEVER returns a secret.
  assignedClaims(): { golferId: RowId; pid: string; gen: number; name: string; regId: RowId; status: RegStatus; bound: boolean }[] {
    return (this.sql.exec(
      "SELECT c.golfer_id AS gid, c.pid AS pid, c.gen AS gen, g.name AS name, c.reg_id AS reg_id, r.status AS status, c.bound_hash AS bh " +
      "FROM claim c JOIN golfer g ON g.id=c.golfer_id JOIN registration r ON r.id=c.reg_id WHERE c.pid IS NOT NULL AND c.revoked=0 ORDER BY g.seq,g.created_at").toArray() as any[])
      .map((r) => ({ golferId: r.gid, pid: r.pid, gen: Number(r.gen || 1), name: r.name, regId: r.reg_id, status: r.status as RegStatus, bound: r.bh != null }));
  }

  // Reissue a scoring pass (A.2d / F2): bump the generation (a NEW secret — the old card stops working),
  // CLEAR the device binding and the used flag, and un-revoke. This makes the pass claimable again by a
  // fresh device. The CALLER (GolfRound) is responsible for rotating any already-minted sk and
  // invalidating live sockets, and for preserving the player's scores. Used for: lost/compromised-device
  // recovery (claimed pass) and re-opening an unclaimed pass. Scores (keyed by pid) are untouched here.
  async reissueClaim(golferId: RowId, now: number, opts: { adminKey?: string; code?: string } = {}):
    Promise<{ ok: true; secret: string; gen: number; deterministic: boolean; pid: string | null } | { ok: false; error: "not_found" | "not_eligible" | "conflict" }> {
    const deterministic = !!(opts.adminKey && opts.code);
    // R2-F5 — same optimistic-generation discipline as issueClaim: derive for the generation we read, then
    // verify at the write boundary. Two concurrent reissues (or a reissue racing a re-assign) each advance
    // the generation exactly once — never both to the same value, and never reverting one another.
    for (let attempt = 0; attempt < 4; attempt++) {
      const pre = this.sql.exec("SELECT c.pid AS pid, c.gen AS gen, c.revoked AS revoked, r.status AS status FROM claim c JOIN registration r ON r.id=c.reg_id WHERE c.golfer_id=?1", golferId).toArray()[0] as any;
      if (!pre) return { ok: false, error: "not_found" };
      if (pre.status !== "registered") return { ok: false, error: "not_eligible" };
      // A.2f-F2 — reissue is ONLY for a currently ASSIGNED golfer (active credential: a slot + a live,
      // non-revoked claim). An UNASSIGNED golfer is still 'registered', but its claim was revoked + generation-
      // bumped by unassign; reissue must NOT un-revoke it (that would resurrect a pass for a golfer with no
      // scoring slot). The explicit, authorized way to give an unassigned golfer a new credential is RE-ASSIGN
      // (issueClaim), which writes a fresh generation. So a revoked / pid-less claim is not eligible for reissue.
      if (Number(pre.revoked) === 1 || pre.pid == null) return { ok: false, error: "not_eligible" };
      const baseGen = Number(pre.gen || 1);
      const gen = baseGen + 1;
      const secret = deterministic ? await deriveClaimSecret(opts.adminKey!, opts.code!, golferId, gen) : genToken();
      const hash = await sha256Hex(secret);
      let result: { ok: true; secret: string; gen: number; deterministic: boolean; pid: string | null } | { ok: false; error: "not_found" | "not_eligible" | "conflict" } | { retry: true } = { retry: true };
      this.storage.transactionSync(() => {
        // A2e-2 / A.2f-F2 — revalidate ELIGIBILITY (status + NOT revoked + still assigned) AND generation at
        // the write boundary. A concurrent cancellation (status != 'registered') OR a concurrent unassignment
        // (revokeClaimRotate sets revoked=1 + bumps gen) must WIN: the reissue must not un-revoke or resurrect.
        const c = this.sql.exec("SELECT c.pid AS pid, c.gen AS gen, c.revoked AS revoked, r.status AS status FROM claim c JOIN registration r ON r.id=c.reg_id WHERE c.golfer_id=?1", golferId).toArray()[0] as any;
        if (!c) { result = { ok: false, error: "not_found" }; return; }
        if (c.status !== "registered") { result = { ok: false, error: "not_eligible" }; return; } // cancelled meanwhile
        if (Number(c.revoked) === 1 || c.pid == null) { result = { ok: false, error: "not_eligible" }; return; } // unassigned meanwhile — concurrent unassign wins
        if (Number(c.gen || 1) !== baseGen) { result = { retry: true }; return; } // concurrent change → retry
        this.sql.exec("UPDATE claim SET secret_hash=?2, gen=?3, bound_hash=NULL, used=0, used_at=NULL, revoked=0 WHERE golfer_id=?1", golferId, hash, gen);
        result = { ok: true, secret, gen, deterministic, pid: c.pid ?? null };
      });
      if (!("retry" in result)) return result;
    }
    return { ok: false, error: "conflict" };
  }

  // Redeem a claim secret with CLIENT-BOUND single-use recovery (A.2d / F1). The claiming DEVICE generates
  // a strong recovery secret, persists it, and sends it (raw, over TLS) with the claim secret. On the FIRST
  // successful redemption the claim is BOUND to sha256(recovery). Thereafter:
  //   • the SAME device (same recovery secret) recovers the SAME pid — safe for reload / lost response /
  //     interrupted sk issuance;
  //   • a DIFFERENT device presenting only a copied/photographed QR (any other recovery secret) is REJECTED
  //     as `already_claimed` — the claim secret alone can no longer retrieve the credential (no bearer
  //     replay), and no unrelated sk is ever disclosed.
  // Concurrency: the bind is inside transactionSync, so of N devices racing the first redemption exactly
  // one binds; the rest get `already_claimed`. The claim secret is ALWAYS required (defence in depth); the
  // recovery proof decides bind vs recover vs replay.
  async redeemClaim(golferId: RowId, presentedSecret: string, recoveryProof: string, now: number):
    Promise<{ ok: true; pid: string; firstUse: boolean } | { ok: false; reason: "not_found" | "revoked" | "bad_secret" | "not_eligible" | "no_pid" | "no_recovery" | "already_claimed" }> {
    if (!recoveryProof || recoveryProof.length < 16) return { ok: false, reason: "no_recovery" };
    const presentedHash = await sha256Hex(presentedSecret);
    const recoveryHash = await sha256Hex(recoveryProof);
    let result!: { ok: true; pid: string; firstUse: boolean } | { ok: false; reason: "not_found" | "revoked" | "bad_secret" | "not_eligible" | "no_pid" | "no_recovery" | "already_claimed" };
    this.storage.transactionSync(() => {
      const c = this.sql.exec("SELECT c.pid AS pid, c.secret_hash AS sh, c.bound_hash AS bh, c.revoked AS revoked, r.status AS status " +
        "FROM claim c JOIN registration r ON r.id=c.reg_id WHERE c.golfer_id=?1", golferId).toArray()[0] as any;
      if (!c || !c.sh) { result = { ok: false, reason: "not_found" }; return; }
      if (Number(c.revoked)) { result = { ok: false, reason: "revoked" }; return; }
      if (!hashEq(c.sh, presentedHash)) { result = { ok: false, reason: "bad_secret" }; return; }
      if (c.status !== "registered") { result = { ok: false, reason: "not_eligible" }; return; } // cancelled/waitlisted
      if (c.pid == null || String(c.pid) === "") { result = { ok: false, reason: "no_pid" }; return; }
      if (c.bh == null) { // first redemption — bind this device
        this.sql.exec("UPDATE claim SET bound_hash=?2, used=1, used_at=?3 WHERE golfer_id=?1", golferId, recoveryHash, now);
        result = { ok: true, pid: String(c.pid), firstUse: true };
      } else if (hashEq(c.bh, recoveryHash)) { // same device — legitimate recovery
        result = { ok: true, pid: String(c.pid), firstUse: false };
      } else { // another device / different recovery secret — replay, refused
        result = { ok: false, reason: "already_claimed" };
      }
    });
    return result;
  }

  // D4 — account-based device recovery eligibility. One authoritative read: is this signed-in account the
  // owner of a scorable slot? Requires own_state='claimed' AND a matching account_id (ownership proven by a
  // prior invitation redeem or staff claim), a LIVE 'registered' status (not cancelled/waitlisted), a pid,
  // and a claim that is not revoked. Read-only — it mints and re-homes nothing. A reopened slot (own_state
  // back to 'open', account cleared) or a staff-revoked claim fails here, so recovery cannot bypass staff.
  resumeEligibility(golferId: RowId, accountId: string): { ok: true; pid: string } | { ok: false; error: "not_owner" | "not_eligible" | "revoked" | "no_pid" } {
    const row = this.sql.exec(
      "SELECT g.own_state AS st, g.account_id AS aid, r.status AS status, c.pid AS pid, c.revoked AS revoked " +
      "FROM golfer g JOIN registration r ON r.id=g.reg_id LEFT JOIN claim c ON c.golfer_id=g.id WHERE g.id=?1", golferId).toArray()[0] as any;
    if (!row || String(row.st) !== "claimed" || !row.aid || String(row.aid) !== accountId) return { ok: false, error: "not_owner" };
    if (String(row.status) !== "registered") return { ok: false, error: "not_eligible" };
    if (row.pid == null || String(row.pid) === "") return { ok: false, error: "no_pid" };
    if (Number(row.revoked)) return { ok: false, error: "revoked" };
    return { ok: true, pid: String(row.pid) };
  }

  // Re-home a slot's device binding to a NEW device's recovery secret. Called by account-based recovery ONLY
  // after ownership is proven AND an existing scoring credential is being re-homed — never on a slot that was
  // never scored (that would strand the real personal invitation, which expects an unbound claim). The old
  // device's recovery secret no longer matches, so its copy can no longer recover.
  // CONDITIONAL re-home: binds the device ONLY if the account still owns this claimed, non-revoked,
  // registered slot — checked and written in one transaction. A failed recovery (ownership changed under it)
  // therefore never alters a legitimate device binding. Returns whether the binding was (re)written.
  async bindDevice(golferId: RowId, accountId: string, recoveryProof: string, now: number): Promise<boolean> {
    const h = await sha256Hex(recoveryProof);
    let wrote = false;
    this.storage.transactionSync(() => {
      const row = this.sql.exec("SELECT g.own_state AS st, g.account_id AS aid, r.status AS rs, c.revoked AS rev FROM golfer g JOIN registration r ON r.id=g.reg_id LEFT JOIN claim c ON c.golfer_id=g.id WHERE g.id=?1", golferId).toArray()[0] as any;
      if (!row || String(row.st) !== "claimed" || String(row.aid || "") !== accountId || String(row.rs) !== "registered" || Number(row.rev || 0)) return;
      this.sql.exec("UPDATE claim SET bound_hash=?2, used=1, used_at=?3 WHERE golfer_id=?1", golferId, h, now);
      wrote = true;
    });
    return wrote;
  }

  // ---- D5 walk-ups ---------------------------------------------------------------------------
  // Duplicate prevention: a walk-up may not re-add a name that is already registered or already waiting
  // for approval (case-insensitive). Keeps a golfer from being entered twice at arrival.
  nameRegistered(name: string): boolean {
    const n = name.trim().toLowerCase();
    const row = this.sql.exec("SELECT COUNT(*) AS c FROM golfer g JOIN registration r ON r.id=g.reg_id WHERE r.status IN ('registered','waitlisted') AND LOWER(g.name)=?1", n).toArray()[0] as any;
    return Number(row?.c || 0) > 0;
  }
  walkupPending(name: string): boolean {
    const n = name.trim().toLowerCase();
    const row = this.sql.exec("SELECT COUNT(*) AS c FROM walkup_request WHERE LOWER(name)=?1", n).toArray()[0] as any;
    return Number(row?.c || 0) > 0;
  }
  // Has this idempotency key already been recorded (a live, unexpired walk-up submission)? Used to tell a
  // retry/replay apart from a genuine new same-name collision.
  hasIdem(idemKeyHash: string): boolean {
    const row = this.sql.exec("SELECT 1 FROM idem WHERE key_hash=?1 AND expires_at > ?2", idemKeyHash, Date.now()).toArray()[0];
    return !!row;
  }
  // Self-request pending staff approval (walkupMode='pending'). Stored apart from the registration tables,
  // so capacity accounting and promotion are untouched until staff approve.
  addWalkupRequest(name: string, accountId: string | null, now: number, force = false): { ok: true; id: number } | { ok: false; error: "bad_name" | "duplicate" } {
    const nm = String(name || "").trim();
    if (nm.length < 2 || nm.length > 60) return { ok: false, error: "bad_name" };
    // A same-name match is a WARNING, not a hard block: a genuinely different golfer confirms (force) and is
    // allowed (golferId is the stable identity). Without confirmation we surface the duplicate so the golfer
    // can search for the existing entry first.
    if (!force && (this.nameRegistered(nm) || this.walkupPending(nm))) return { ok: false, error: "duplicate" };
    this.sql.exec("INSERT INTO walkup_request (name, account_id, created_at) VALUES (?1,?2,?3)", nm, accountId || null, now);
    const id = Number((this.sql.exec("SELECT last_insert_rowid() AS id").toArray()[0] as any).id);
    return { ok: true, id };
  }
  listWalkupRequests(): { id: number; name: string; accountId: string | null; createdAt: number }[] {
    return this.sql.exec("SELECT id, name, account_id, created_at FROM walkup_request ORDER BY created_at ASC").toArray()
      .map((r: any) => ({ id: Number(r.id), name: String(r.name), accountId: r.account_id ?? null, createdAt: Number(r.created_at) }));
  }
  getWalkupRequest(id: number): { id: number; name: string; accountId: string | null } | null {
    const r = this.sql.exec("SELECT id, name, account_id FROM walkup_request WHERE id=?1", id).toArray()[0] as any;
    return r ? { id: Number(r.id), name: String(r.name), accountId: r.account_id ?? null } : null;
  }
  deleteWalkupRequest(id: number): void { this.sql.exec("DELETE FROM walkup_request WHERE id=?1", id); }
  // Register a walk-up golfer (open self-registration, or staff approval of a pending request). Reuses the
  // authoritative create path (isStaff bypasses only the signup-open/secret/deadline gate — capacity and
  // waitlist are STILL enforced). Name-duplicate guarded. Returns the resulting status (registered/waitlisted).
  // `hashes` (derived from a client-stable opId) make a walk-up registration idempotent: a retry or a
  // lost-response replay with the same opId replays the SAME registration instead of creating a duplicate.
  walkupRegister(name: string, accountId: string | null, now: number, force = false, hashes?: { idemKeyHash: string; payloadHash: string; mgmtHash: string }): { ok: true; status: RegStatus; regId: RowId; golferId: RowId; replay: boolean } | { ok: false; error: "bad_name" | "duplicate" | "capacity" | "config" } {
    const nm = String(name || "").trim();
    if (nm.length < 2 || nm.length > 60) return { ok: false, error: "bad_name" };
    const h = hashes || { idemKeyHash: genToken(), payloadHash: genToken(), mgmtHash: genToken() };
    // Same-name is a confirmable warning, never a hard block for a distinct golfer (golferId is the identity).
    // But a REPLAY of the same opId (retry / lost response) is not a duplicate — if this idempotency key is
    // already on record, fall through so createRegistration replays the original registration.
    if (!force && this.nameRegistered(nm) && !this.hasIdem(h.idemKeyHash)) return { ok: false, error: "duplicate" };
    const r = this.createRegistration({ idemKeyHash: h.idemKeyHash, payloadHash: h.payloadHash, mgmtHash: h.mgmtHash, teamName: null, golfers: [{ name: nm }], kind: "individual", now, isStaff: true });
    if (!r.ok) return { ok: false, error: r.error === "capacity" ? "capacity" : "config" };
    void accountId; // account linkage for a walk-up happens through the normal claim/identify flow
    return { ok: true, status: r.status, regId: r.regId, golferId: r.golferIds[0], replay: r.replay };
  }

  // ---- purge (A.2 conditions 7 + 8) --------------------------------------------------------
  purgeContact(): number {
    let n = 0;
    this.storage.transactionSync(() => {
      n = Number((this.sql.exec("SELECT COUNT(*) AS n FROM golfer WHERE email IS NOT NULL OR phone IS NOT NULL").toArray()[0] as any)?.n || 0);
      this.sql.exec("UPDATE golfer SET email=NULL, phone=NULL");
    });
    return n;
  }
  purgeAll(): void {
    this.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM golfer");
      this.sql.exec("DELETE FROM registration");
      this.sql.exec("DELETE FROM claim");
      this.sql.exec("DELETE FROM idem");
      const cfg = this.getConfig();
      this.writeConfig({ ...cfg, enabled: false, signupSecretHash: null, signupNonce: cfg.signupNonce + 1 });
    });
  }
  sweepIdem(now: number): void {
    this.storage.transactionSync(() => { this.sql.exec("DELETE FROM idem WHERE expires_at<=?1", now); });
  }
}

// CSV cell safety (A.2 condition 8): neutralize formula injection, including leading whitespace /
// control characters before a trigger, and always quote. Used by the A.2c export path.
export function csvCell(value: unknown): string {
  let s = value == null ? "" : String(value);
  const stripped = s.replace(/^[\s\u0000-\u001F]+/, "");
  if (/^[=+\-@\t\r]/.test(stripped)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
