// Phase 0 DURABLE OBJECT integration tests. Unlike phase0_test.mts (pure helpers), these drive the
// REAL Worker routes against REAL Durable Object classes over an in-memory storage that mimics the
// platform: per-object serialized execution, persistence across "restart" (a fresh instance over the
// same storage), and fault injection. Run: npx tsx worker/phase0_integration_test.mts
//
// Covers (ChatGPT §5): auth routes; rate-limit-before-PBKDF2; credential rotation incl. partial
// failure + self-heal; recovery redemption incl. idempotency, interruption and compromised-credential
// invalidation; concurrency; restart persistence; account history; and real CupEvent ownership/scoring.

import worker, { GolfRound, CourseCatalog, UserProfile, League, CupEvent, AccountCred, RateLimit } from "./index.ts";

let pass = 0, fail = 0;
const ok = (c: any, m: string) => { c ? pass++ : (fail++, console.log("FAIL:", m)); };
const eq = (a: any, b: any, m: string) => ok(a === b, `${m} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

// ---- In-memory DO platform mimic ---------------------------------------------------------------
class FakeStorage {
  m = new Map<string, any>();
  async get(k: string) { const v = this.m.get(k); return v === undefined ? undefined : structuredClone(v); }
  async put(k: any, v?: any) { if (k && typeof k === "object") { for (const kk in k) this.m.set(kk, structuredClone(k[kk])); return; } this.m.set(k, structuredClone(v)); }
  async delete(k: string) { return this.m.delete(k); }
  async deleteAll() { this.m.clear(); }
  async list(opts: any = {}) { const out = new Map(); for (const k of [...this.m.keys()].sort()) { if (!opts.prefix || k.startsWith(opts.prefix)) out.set(k, structuredClone(this.m.get(k))); } return out; }
  async setAlarm() {/* no-op */} async getAlarm() { return null; } async deleteAlarm() {/* no-op */}
}
class FakeState { constructor(public storage: FakeStorage, public id: any) {} async blockConcurrencyWhile(f: () => Promise<any>) { try { return await f(); } catch { return undefined; /* this stand-in has no SQL: such an object fails at its first use, as before */ } } acceptWebSocket() {} getWebSockets() { return []; } }

type NS = { idFromName(n: string): any; get(id: any): any; __failOnce(sub: string): void; __storages: Map<string, FakeStorage> };
function makeNamespace(DOClass: any, env: any): NS {
  const storages = new Map<string, FakeStorage>();
  const locks = new Map<string, Promise<any>>();
  const failOnce: string[] = [];
  return {
    __storages: storages,
    __failOnce: (sub: string) => failOnce.push(sub),
    idFromName(n: string) { const s = String(n); return { name: s, toString() { return s; } }; },
    get(id: any) {
      const key = id.toString();
      if (!storages.has(key)) storages.set(key, new FakeStorage());
      const storage = storages.get(key)!;
      return {
        fetch: (url: string, init?: any) => {
          const prev = locks.get(key) || Promise.resolve();
          const run = prev.then(async () => {
            const fi = failOnce.findIndex((s) => url.includes(s));
            if (fi >= 0) { failOnce.splice(fi, 1); throw new Error("injected fault: " + url); }
            const obj = new DOClass(new FakeState(storage, id), env); // fresh per call ⇒ also models restart
            return obj.fetch(new Request(url, init));
          });
          locks.set(key, run.catch(() => {}));
          return run;
        },
      };
    },
  };
}

function makeEnv(withRateLimit = true) {
  const env: any = { ADMIN_KEY: "ADMINKEY", AI: null, ASSETS: null };
  env.USER_PROFILE = makeNamespace(UserProfile, env);
  env.ACCOUNT_CRED = makeNamespace(AccountCred, env);
  env.COURSE_CATALOG = makeNamespace(CourseCatalog, env);
  env.GOLF_ROUND = makeNamespace(GolfRound, env);
  env.LEAGUE = makeNamespace(League, env);
  env.CUP_EVENT = makeNamespace(CupEvent, env);
  if (withRateLimit) env.RATE_LIMIT = makeNamespace(RateLimit, env);
  return env;
}
const ctx = { waitUntil() {}, passThroughOnException() {} };
const call = (env: any, path: string, init?: any) => worker.fetch(new Request("https://gss.local" + path, init), env, ctx);
const post = (env: any, path: string, body: any, headers: any = {}) => call(env, path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

// =============================================================== auth happy path + account history
{
  const env = makeEnv();
  const su: any = await (await post(env, "/api/account/signup", { username: "sam", password: "hunter2", name: "Sam" })).json();
  ok(su.ok && su.accountId && su.secret, "signup returns account + secret");
  const h = { "x-account-id": su.accountId, "x-account-secret": su.secret };
  const me1: any = await (await call(env, "/api/account/me", { headers: h })).json();
  eq(me1.name, "Sam", "me returns profile for the issued secret");
  // Save a round → shows in account history → survives a DO "restart" (fresh instance, same storage).
  await call(env, "/api/account/round", { method: "PUT", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ code: "ABCD", endedAt: 1 }) });
  const me2: any = await (await call(env, "/api/account/me", { headers: h })).json();
  ok(me2.rounds?.some((r: any) => r.code === "ABCD"), "account history persists the saved round (survives restart)");
  // Login returns a secret that authorizes.
  const li: any = await (await post(env, "/api/account/login", { username: "sam", password: "hunter2" })).json();
  ok(li.ok && li.secret, "login succeeds");
  const meL: any = await (await call(env, "/api/account/me", { headers: { "x-account-id": li.accountId, "x-account-secret": li.secret } })).json();
  eq(meL.name, "Sam", "logged-in secret authorizes");
  const bad = await post(env, "/api/account/login", { username: "sam", password: "wrong" });
  const badj: any = await bad.json();
  ok(!badj.ok, "wrong password rejected");
}

// =============================================================== rate limit BEFORE password verify
{
  const env = makeEnv();
  await (await post(env, "/api/account/signup", { username: "amy", password: "hunter2" })).json();
  let last: any = null;
  // login:user bucket is max 20 / 15min. Burn 20 wrong attempts, then a 21st with the CORRECT password.
  for (let i = 0; i < 20; i++) last = await post(env, "/api/account/login", { username: "amy", password: "nope" });
  const blocked = await post(env, "/api/account/login", { username: "amy", password: "hunter2" });
  eq(blocked.status, 429, "21st attempt is rate-limited even though the password is correct (limit precedes verification)");
}

// fail-closed when the limiter is REQUIRED but unavailable (no RATE_LIMIT binding)
{
  const env = makeEnv(false); // no RATE_LIMIT
  await (await post(env, "/api/account/signup", { username: "zoe", password: "hunter2" })).json();
  const r = await post(env, "/api/account/login", { username: "zoe", password: "hunter2" });
  eq(r.status, 503, "login fails CLOSED (503) when required protection is unavailable");
}

// =============================================================== credential rotation (global sign-out)
{
  const env = makeEnv();
  const su: any = await (await post(env, "/api/account/signup", { username: "rob", password: "hunter2" })).json();
  const oldH = { "x-account-id": su.accountId, "x-account-secret": su.secret };
  const rot: any = await (await post(env, "/api/account/rotate-secret", {}, oldH)).json();
  ok(rot.ok && rot.secret && rot.secret !== su.secret, "rotation issues a new secret");
  const oldStillWorks = await call(env, "/api/account/me", { headers: oldH });
  eq(oldStillWorks.status, 401, "old secret is signed out after rotation");
  const newWorks = await call(env, "/api/account/me", { headers: { "x-account-id": su.accountId, "x-account-secret": rot.secret } });
  eq(newWorks.status, 200, "new secret works after rotation");
}

// rotation PARTIAL failure: AccountCred cache write fails ⇒ login self-heals to the authoritative secret
{
  const env = makeEnv();
  const su: any = await (await post(env, "/api/account/signup", { username: "pat", password: "hunter2" })).json();
  const oldH = { "x-account-id": su.accountId, "x-account-secret": su.secret };
  env.ACCOUNT_CRED.__failOnce("/setsecret"); // the cred cache update fails after UserProfile rotated
  const rot: any = await (await post(env, "/api/account/rotate-secret", {}, oldH)).json();
  ok(rot.ok && rot.secret, "rotate returns a working new secret even though the cache sync failed");
  eq((await call(env, "/api/account/me", { headers: oldH })).status, 401, "old secret dead after partial rotation");
  // Login must NOT return the stale cached secret — it self-heals to the authoritative one.
  const li: any = await (await post(env, "/api/account/login", { username: "pat", password: "hunter2" })).json();
  ok(li.ok, "login still works after a partial rotation");
  eq((await call(env, "/api/account/me", { headers: { "x-account-id": li.accountId, "x-account-secret": li.secret } })).status, 200, "login self-healed to a currently-authoritative secret");
  eq(li.secret, rot.secret, "login returns the rotated (authoritative) secret, never the stale cache");
}

// =============================================================== recovery: compromised-credential invalidation
{
  const env = makeEnv();
  const su: any = await (await post(env, "/api/account/signup", { username: "dana", password: "oldpass" })).json();
  const h = { "x-account-id": su.accountId, "x-account-secret": su.secret };
  const gen: any = await (await post(env, "/api/account/recovery/generate", {}, h)).json();
  ok(gen.ok && gen.codes?.length === 10, "recovery codes generated (shown once)");
  const red: any = await (await post(env, "/api/account/recovery/redeem", { username: "dana", code: gen.codes[0], newPassword: "newpass", opId: "op-1" })).json();
  ok(red.ok && red.secret, "redeem returns a fresh secret");
  // Attacker with the OLD password is locked out; owner's NEW password works.
  ok(!(await (await post(env, "/api/account/login", { username: "dana", password: "oldpass" })).json()).ok, "old password no longer works after recovery");
  ok((await (await post(env, "/api/account/login", { username: "dana", password: "newpass" })).json()).ok, "new password works after recovery");
  // Attacker with the OLD secret is locked out; the returned new secret works.
  eq((await call(env, "/api/account/me", { headers: h })).status, 401, "old secret invalidated by recovery");
  eq((await call(env, "/api/account/me", { headers: { "x-account-id": red.accountId, "x-account-secret": red.secret } })).status, 200, "recovered secret works");
}

// recovery idempotency: a replay with the SAME opId must not consume a second code
{
  const env = makeEnv();
  const su: any = await (await post(env, "/api/account/signup", { username: "ida", password: "oldpass" })).json();
  const h = { "x-account-id": su.accountId, "x-account-secret": su.secret };
  const gen: any = await (await post(env, "/api/account/recovery/generate", {}, h)).json();
  await (await post(env, "/api/account/recovery/redeem", { username: "ida", code: gen.codes[0], newPassword: "pass01", opId: "op-A" })).json();
  // Replay with the same opId but a DIFFERENT (still-unused) code: must be treated as a resume, NOT consume code[1].
  const replay: any = await (await post(env, "/api/account/recovery/redeem", { username: "ida", code: gen.codes[1], newPassword: "pass02", opId: "op-A" })).json();
  // code[1] must still be redeemable afterward under a fresh opId (proves it wasn't consumed by the replay).
  const useC1: any = await (await post(env, "/api/account/recovery/redeem", { username: "ida", code: gen.codes[1], newPassword: "pass03", opId: "op-B" })).json();
  ok(useC1.ok, "a code is not wasted by an idempotent replay of a prior opId");
}

// recovery interruption: the secret-rotation step fails ⇒ retryable; a retry with the same opId converges
{
  const env = makeEnv();
  const su: any = await (await post(env, "/api/account/signup", { username: "kim", password: "oldpass" })).json();
  const h = { "x-account-id": su.accountId, "x-account-secret": su.secret };
  const gen: any = await (await post(env, "/api/account/recovery/generate", {}, h)).json();
  env.USER_PROFILE.__failOnce("/rotate"); // interrupt the rotation step
  const first: any = await (await post(env, "/api/account/recovery/redeem", { username: "kim", code: gen.codes[0], newPassword: "newpw1", opId: "op-X" })).json();
  ok(!first.ok && first.retry, "interrupted recovery reports a retryable status (not a false success)");
  const retry: any = await (await post(env, "/api/account/recovery/redeem", { username: "kim", code: gen.codes[0], newPassword: "newpw1", opId: "op-X" })).json();
  ok(retry.ok && retry.secret, "retry with the same opId resumes and completes");
  eq((await call(env, "/api/account/me", { headers: h })).status, 401, "after convergence the old secret is dead");
  ok((await (await post(env, "/api/account/login", { username: "kim", password: "newpw1" })).json()).ok, "after convergence the new password works");
}

// =============================================================== concurrency
{
  const env = makeEnv();
  const su: any = await (await post(env, "/api/account/signup", { username: "cam", password: "hunter2" })).json();
  const h = { "x-account-id": su.accountId, "x-account-secret": su.secret };
  // Two concurrent rotations with the same (old) secret: serialized ⇒ exactly one commits.
  const [a, b] = await Promise.all([post(env, "/api/account/rotate-secret", {}, h), post(env, "/api/account/rotate-secret", {}, h)]);
  const [aj, bj]: any = [await a.json(), await b.json()];
  eq([aj.ok, bj.ok].filter(Boolean).length, 1, "concurrent rotations: exactly one succeeds");
  // Account remains usable: login self-heals to the single authoritative secret.
  const li: any = await (await post(env, "/api/account/login", { username: "cam", password: "hunter2" })).json();
  eq((await call(env, "/api/account/me", { headers: { "x-account-id": li.accountId, "x-account-secret": li.secret } })).status, 200, "account consistent + usable after concurrent rotations");
}

// =============================================================== real CupEvent ownership + scoring
{
  const env = makeEnv();
  const storage = new FakeStorage();
  const cup = new CupEvent(new FakeState(storage, { toString: () => "CUP1" }) as any, env);
  await cup.fetch(new Request("https://do/init", { method: "POST", body: JSON.stringify({ code: "CUP1", adminToken: "ADM", name: "Test Cup", course: { name: "C", holes: [{ num: 1, par: 4, si: 1 }] } }) }));
  const ws = (() => { const sent: any[] = []; let att: any = null; return { sent, send(s: string) { try { sent.push(JSON.parse(s)); } catch { sent.push(s); } }, serializeAttachment(a: any) { att = a; }, deserializeAttachment() { return att; } }; })();
  // R-SHARED-2 + P10-A2: roster entry is invite-only for account golfers; guests are seated by the commissioner → each
  // bound a private TOFU token (delivered on this socket).
  await cup.webSocketMessage(ws as any, JSON.stringify({ type: "inviteGet", token: "ADM" }));
  const inv = ws.sent.filter((m: any) => m.type === "invite").pop()?.token;
  ok(!!inv, "commissioner got the Cup invite");
  // P10-A2: a golfer adds THEMSELVES only with a GS2 account — a guest self-join is refused 401 account-required, even
  // with the invite. The invite gate still applies to account joins (the verified /acct hop); the commissioner seats guests.
  await cup.webSocketMessage(ws as any, JSON.stringify({ type: "join", id: "px", name: "No Invite" }));
  ok(ws.sent.some((m: any) => m.type === "joindenied" && m.status === 401 && m.reason === "account-required"), "guest self-join (no invite) is refused (401 account-required)");
  const nDen = ws.sent.filter((m: any) => m.type === "joindenied").length;
  await cup.webSocketMessage(ws as any, JSON.stringify({ type: "join", id: "py", name: "Guest With Invite", invite: inv }));
  ok(ws.sent.filter((m: any) => m.type === "joindenied").length === nDen + 1 && ws.sent.filter((m: any) => m.type === "joindenied").pop()?.reason === "account-required", "guest self-join WITH the invite is refused too (account-required)");
  const acctJoin = async (body: any) => cup.fetch(new Request("https://do/acct", { method: "POST", body: JSON.stringify({ acctId: "acctP0", action: "join", name: "Acct Golfer", ...body }) }));
  let aj = await acctJoin({});
  eq(aj.status, 403, "account join without an invite is refused (403)");
  aj = await acctJoin({ invite: "wronginvite000000000" });
  eq(aj.status, 403, "account join with a wrong invite is refused (403)");
  aj = await acctJoin({ invite: inv });
  const ajb: any = await aj.json();
  ok(aj.status === 200 && ajb.id === "acct_acctP0" && !!ajb.token, "account join with the invite seats the golfer + binds a private token");
  ok(!(((await storage.get("state")) as any).roster || []).some((r: any) => r.id === "px" || r.id === "py"), "refused guests were not seated");
  await cup.webSocketMessage(ws as any, JSON.stringify({ type: "join", token: "ADM", id: "p1", name: "P1" }));
  await cup.webSocketMessage(ws as any, JSON.stringify({ type: "join", token: "ADM", id: "p2", name: "P2" }));
  const tokP1 = ws.sent.filter((m: any) => m.type === "youare" && m.id === "p1").pop()?.token;
  ok(!!tokP1, "join bound a private token (TOFU)");
  // Commissioner creates a session + a singles match p1 vs p2.
  await cup.webSocketMessage(ws as any, JSON.stringify({ type: "sessionAdd", token: "ADM", name: "S1", format: "singles" }));
  let st: any = await storage.get("state");
  const sessId = st.sessions[0].id;
  await cup.webSocketMessage(ws as any, JSON.stringify({ type: "matchAdd", token: "ADM", sessionId: sessId, sideA: ["p1"], sideB: ["p2"] }));
  st = await storage.get("state"); const matchId = st.matches[0].id;
  // A stranger (no valid token) cannot score.
  await cup.webSocketMessage(ws as any, JSON.stringify({ type: "score", matchId, slot: "p1", hole: 0, value: 4, ptoken: "bogus", reqId: "r1" }));
  st = await storage.get("state");
  ok(!(st.matches[0].scores?.p1?.[0]), "stranger cannot score (fail-closed identity)");
  ok(ws.sent.some((m: any) => m.type === "ack" && m.reqId === "r1" && m.ok === false), "stranger score is NACKed");
  // The participant (proven by private token) can score, and it persists.
  await cup.webSocketMessage(ws as any, JSON.stringify({ type: "score", matchId, slot: "p1", hole: 0, value: 4, ptoken: tokP1, reqId: "r2" }));
  st = await storage.get("state");
  eq(st.matches[0].scores.p1[0], 4, "participant score persists");
  ok(ws.sent.some((m: any) => m.type === "ack" && m.reqId === "r2" && m.ok === true), "participant score is ACKed");
  // The commissioner can correct any score.
  await cup.webSocketMessage(ws as any, JSON.stringify({ type: "score", matchId, slot: "p2", hole: 0, value: 5, token: "ADM", reqId: "r3" }));
  st = await storage.get("state");
  eq(st.matches[0].scores.p2[0], 5, "commissioner can score any match");
  // Fail-closed: with no admin token configured, a sender presenting a token is NOT admin. (Fresh cup.)
  const storage2 = new FakeStorage();
  const cup2 = new CupEvent(new FakeState(storage2, { toString: () => "CUP2" }) as any, env);
  await cup2.fetch(new Request("https://do/init", { method: "POST", body: JSON.stringify({ code: "CUP2", name: "No Admin", course: { name: "C", holes: [{ num: 1, par: 4, si: 1 }] } }) }));
  const ws2 = (() => { const sent: any[] = []; return { sent, send(s: string) { try { sent.push(JSON.parse(s)); } catch {} }, serializeAttachment() {}, deserializeAttachment() { return null; } }; })();
  await cup2.webSocketMessage(ws2 as any, JSON.stringify({ type: "meta", token: "anything", name: "Hacked" }));
  const st2: any = await storage2.get("state");
  eq(st2.name, "No Admin", "fail-closed: no admin token ⇒ meta change rejected");
}

// =============================================================== real GolfRound regular-round scoring
{
  const env = makeEnv();
  const stub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName("RND1"));
  await stub.fetch("https://do/init", { method: "POST", body: JSON.stringify({ code: "RND1", players: [{ id: "g1", name: "G1", hcp: 0 }], scores: {}, holes: [{ num: 1, par: 4, si: 1 }] }) });
  const got: any = await (await stub.fetch("https://do/", { method: "GET" })).json();
  ok(got && got.players?.some((p: any) => p.id === "g1"), "regular round initializes and persists its roster");
}

// =============================================================== rollback behavior after rotation/recovery
// The pre-Phase-0 Worker's login returned the AccountCred-cached secret directly, with NO authoritative
// re-check / self-heal. We model that "old build" login by reading the cred cache and using it, to
// document exactly what is and isn't rollback-safe.
{
  const env = makeEnv();
  const oldBuildLoginSecret = async (uname: string): Promise<string> => {
    const rec: any = await (await env.ACCOUNT_CRED.get(env.ACCOUNT_CRED.idFromName("cred:" + uname)).fetch("https://do/record")).json();
    return String(rec.secret || "");
  };
  // Fully-synced rotation ⇒ rollback-safe: the cached secret the old build would hand out still works.
  const su: any = await (await post(env, "/api/account/signup", { username: "rollo", password: "hunter2" })).json();
  const rot: any = await (await post(env, "/api/account/rotate-secret", {}, { "x-account-id": su.accountId, "x-account-secret": su.secret })).json();
  const sec1 = await oldBuildLoginSecret("rollo");
  eq((await call(env, "/api/account/me", { headers: { "x-account-id": rot.accountId, "x-account-secret": sec1 } })).status, 200, "ROLLBACK-safe: after a fully-synced rotation, the cached secret still authorizes");

  // Partial rotation (cache sync failed) ⇒ the old build (no self-heal) would hand out a STALE secret.
  const su2: any = await (await post(env, "/api/account/signup", { username: "rollo2", password: "hunter2" })).json();
  env.ACCOUNT_CRED.__failOnce("/setsecret");
  await (await post(env, "/api/account/rotate-secret", {}, { "x-account-id": su2.accountId, "x-account-secret": su2.secret })).json();
  const stale = await oldBuildLoginSecret("rollo2");
  eq((await call(env, "/api/account/me", { headers: { "x-account-id": su2.accountId, "x-account-secret": stale } })).status, 401, "ROLLBACK boundary: old build (no self-heal) would return a stale secret after a partial rotation (documented)");
  // The Phase-0 build's login self-heals the same situation.
  const li: any = await (await post(env, "/api/account/login", { username: "rollo2", password: "hunter2" })).json();
  eq((await call(env, "/api/account/me", { headers: { "x-account-id": li.accountId, "x-account-secret": li.secret } })).status, 200, "Phase-0 login self-heals the stale cache the old build could not");
}

console.log(`\nPhase 0 integration: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
