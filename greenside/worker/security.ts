/// <reference types="@cloudflare/workers-types" />

// Auth-hardening primitives for GSS (Phase 0). Pure where possible so they unit-test directly; the
// rest use WebCrypto (present in both Node and the Workers runtime). No Durable Object, storage, or
// network here — callers persist results in a single DO write.

function hex(buf: ArrayBuffer): string { return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
function unhex(h: string): Uint8Array { const a = new Uint8Array(h.length / 2); for (let i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; }

// Constant-time compare of two hex strings of equal length (timing-safe-ish, no early return).
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---- Unbiased random codes ---------------------------------------------------------------------
// Rejection sampling eliminates the modulo bias of `bytes[i] % alphabet.length` (where 256 isn't a
// multiple of the alphabet size, low indices were slightly likelier). Every character is now drawn
// uniformly. Used for join codes, account ids, secrets and admin tokens.
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // 30 chars, ambiguous ones removed

export function randChars(len: number, alphabet: string = CODE_ALPHABET): string {
  const n = alphabet.length;
  const limit = Math.floor(256 / n) * n; // reject bytes >= limit to keep the draw uniform
  let out = "";
  while (out.length < len) {
    // getRandomValues is capped at 65,536 bytes per call (same on the Workers runtime), so draw in
    // bounded chunks. A small chunk is plenty since each call tops up what's still needed.
    const chunk = Math.min(4096, (len - out.length) + 8);
    const buf = crypto.getRandomValues(new Uint8Array(chunk));
    for (let i = 0; i < buf.length && out.length < len; i++) {
      if (buf[i] < limit) out += alphabet[buf[i] % n];
    }
  }
  return out;
}
export const genCode = (len = 4): string => randChars(len);

// ---- Versioned password hashing ----------------------------------------------------------------
// PBKDF2-SHA256 is the only KDF WebCrypto exposes on Workers (no native Argon2/scrypt), so we keep
// PBKDF2 and raise the work factor. The version is stored WITH each credential so old and new
// coexist and upgrade lazily on successful login.
//
// IMPORTANT: CURRENT_PW_VERSION is PROVISIONAL. The final iteration count must be chosen from a real
// Cloudflare-runtime benchmark (separate authorization) against the account's confirmed plan CPU
// limit. Local measurements (node) are indicative only and do NOT establish production CPU.
export type PwVersion = "pbkdf2-sha256-100k" | "pbkdf2-sha256-310k" | "pbkdf2-sha256-600k";
const PW_ITERS: Record<PwVersion, number> = {
  "pbkdf2-sha256-100k": 100000,
  "pbkdf2-sha256-310k": 310000,
  "pbkdf2-sha256-600k": 600000,
};
// Deliberately the legacy value for now: shipping this code therefore changes NO stored hashes and
// is fully rollback-safe (an older build still verifies every record). Bumping this to 310k/600k is a
// SEPARATE, benchmarked, deliberate deploy — and note its rollback boundary: once any hash upgrades to
// a higher version, a build that doesn't understand that version can no longer verify it.
export const CURRENT_PW_VERSION: PwVersion = "pbkdf2-sha256-100k";
export const LEGACY_PW_VERSION: PwVersion = "pbkdf2-sha256-100k";  // a record with no stored version
const itersFor = (v: PwVersion | undefined | null): number => PW_ITERS[(v as PwVersion)] ?? PW_ITERS[LEGACY_PW_VERSION];

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), { name: "PBKDF2" }, false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256);
  return hex(bits);
}

export async function hashPassword(password: string, version: PwVersion = CURRENT_PW_VERSION): Promise<{ hash: string; salt: string; pwVer: PwVersion }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { hash: await pbkdf2(password, salt, PW_ITERS[version]), salt: hex(salt), pwVer: version };
}

// Verify against the version the record was hashed with (defaults to legacy 100k for old records
// that stored no version). Constant-time-ish compare.
export async function verifyPassword(password: string, hash: string, saltHex: string, version?: PwVersion): Promise<boolean> {
  const h = await pbkdf2(password, unhex(saltHex), itersFor(version));
  return timingSafeEqualHex(h, hash);
}

// After a successful verify, should the stored hash be re-hashed to the current version?
export function needsRehash(version: PwVersion | undefined | null): boolean {
  return (version ?? LEGACY_PW_VERSION) !== CURRENT_PW_VERSION;
}

// ---- One-time recovery codes (personal-account recovery; v1, no email) -------------------------
// 128-bit codes, shown ONCE at generation, stored only as SHA-256 hashes. Single-use, atomic
// redemption. Regenerating issues a fresh set and invalidates all previous unused codes. A
// successful redemption MUST be paired by the caller with rotating the account secret, so a stolen
// old secret dies with the recovery. These are PERSONAL-account codes and must never be stored as a
// shared organization credential.
const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base32 (no I L O U)
function base32(bytes: Uint8Array): string {
  let bits = 0, val = 0, out = "";
  for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
// One display code: 16 random bytes (128 bits) → 26 base32 chars, grouped XXXX-XXXX-... for reading.
export function genRecoveryCode(): string {
  const raw = crypto.getRandomValues(new Uint8Array(16));
  return base32(raw).replace(/(.{4})(?=.)/g, "$1-");
}
// Normalize (strip grouping + case) then SHA-256 — storage keeps only this hash, never the code.
export async function hashRecoveryCode(code: string): Promise<string> {
  const norm = code.toUpperCase().replace(/[^0-9A-Z]/g, "");
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(norm)));
}
export async function genRecoveryCodeSet(count = 10): Promise<{ codes: string[]; hashes: string[] }> {
  const codes: string[] = [], hashes: string[] = [];
  for (let i = 0; i < count; i++) { const c = genRecoveryCode(); codes.push(c); hashes.push(await hashRecoveryCode(c)); }
  return { codes, hashes };
}
// Pure redemption: returns the index of the first UNUSED matching code, or -1. The caller marks that
// index used and persists in ONE DO write (atomic single-use). Constant-time per comparison.
export function matchRecoveryCode(providedHash: string, stored: { hash: string; used: boolean }[]): number {
  for (let i = 0; i < stored.length; i++) { if (!stored[i].used && timingSafeEqualHex(stored[i].hash, providedHash)) return i; }
  return -1;
}

// ---- Rate limiting (pure sliding-window-log; the DO wrapper persists the state) ----------------
// Keyed by caller-chosen identifiers. To defeat bypass-by-rotating-username AND distributed
// attempts, the caller checks MULTIPLE buckets per attempt (e.g. "login:user:<u>" and "login:ip:<ip>")
// and blocks if ANY is over its limit. The window is rolling, so a flood only causes a brief,
// self-clearing throttle — never a PERMANENT lockout of a victim account.
export type RlState = { hits: number[] };
export function rlCheck(state: RlState | undefined, now: number, windowMs: number, max: number): { allowed: boolean; state: RlState; retryAfterMs: number } {
  const cutoff = now - windowMs;
  const hits = (state?.hits || []).filter((t) => t > cutoff);
  if (hits.length >= max) {
    const retryAfterMs = Math.max(0, hits[0] + windowMs - now);
    return { allowed: false, state: { hits }, retryAfterMs };
  }
  hits.push(now);
  return { allowed: true, state: { hits }, retryAfterMs: 0 };
}

// ---- Client address for rate-limit keys ----
// An IPv6 customer is routed a whole /64 (2^64 addresses), so the full address is not an identity: a caller who
// changes the low bits per request would never share a bucket with itself. Every address-keyed limit therefore keys
// on the /64 prefix. IPv4, and IPv4 carried in IPv6 (::ffff:a.b.c.d), keep the full IPv4 address.
export function rateAddr(raw: string | null | undefined): string {
  let ip = String(raw || "").trim().toLowerCase();
  if (!ip) return "unknown";
  if (ip.startsWith("[")) ip = ip.slice(1).replace(/\].*$/, "");
  ip = ip.replace(/%.*$/, ""); // zone id
  if (!ip.includes(":")) return ip;
  const v4 = ip.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  let body = ip;
  if (v4) { const [a, b, c, d] = v4[1].split(".").map(Number); body = ip.slice(0, ip.length - v4[1].length) + ((a << 8) | b).toString(16) + ":" + ((c << 8) | d).toString(16); }
  const halves = body.split("::");
  if (halves.length > 2) return ip;
  const head = halves[0] ? halves[0].split(":") : [], tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0 || (halves.length === 1 && head.length !== 8)) return ip;
  const g = [...head, ...Array(fill).fill("0"), ...tail].map((x) => parseInt(x || "0", 16));
  if (g.length !== 8 || g.some((x) => !Number.isFinite(x) || x < 0 || x > 0xffff)) return ip;
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) return `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
  return g.slice(0, 4).map((x) => x.toString(16)).join(":") + "::/64";
}
export const clientAddr = (request: Request): string => rateAddr(request.headers.get("cf-connecting-ip"));
