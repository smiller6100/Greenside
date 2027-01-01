// P12R §6 — deletion generations. The 30-day restore must never let a stale device, a delayed request or a retry
// override a NEWER deletion, and resending requests must not stretch the recovery window.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("P12R history: deletion generations");
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" }, outboundService: () => new Response("no network", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost"; let ipn = 0;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const rq = (m) => (p, a, b) => mf.dispatchFetch(base + p, { method: m, headers: { ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}), "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}` }, ...(b && m !== "GET" ? { body: JSON.stringify(b) } : {}) });
const put = rq("PUT"), del = rq("DELETE"), get = rq("GET");
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const A = await acct("A"), B = await acct("B");
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));
const snap = (code, at, s = 5) => ({ code, me: "p1", savedAt: at, endedAt: at, name: "Round " + code, courseName: "Gen GC", course: holes, players: [{ id: "p1", name: "A", hcp: 10 }], scores: { p1: Object.fromEntries(holes.map((h) => [h.num, s])) }, source: "casual" });
const me = async (a) => J(await get("/api/account/me", a));
const has = async (a, code) => ((await me(a)).rounds || []).some((r) => r.code === code);
let t = Date.now();

await put("/api/account/round", A, snap("GEN1", t));
const d1 = await J(await del("/api/account/round", A, { code: "GEN1" }));
ok(d1.ok && d1.gen === 1 && !(await has(A, "GEN1")), `the first deletion is generation 1 (${d1.gen})`);
const d1b = await J(await del("/api/account/round", A, { code: "GEN1" }));
ok(d1b.ok && d1b.repeat === true && d1b.gen === 1 && d1b.ts === d1.ts, "resending the same delete changes nothing: same generation, same clock (the 30 days are not extended)");
ok((await J(await put("/api/account/round", A, snap("GEN1", t + 9e5)))).error === "deleted", "an ordinary upload of a deleted round is refused, however new it claims to be");
ok((await J(await put("/api/account/round", A, { ...snap("GEN1", t + 9e5), restore: true }))).error === "stale-restore", "a restore that names no generation is refused");
ok((await J(await put("/api/account/round", A, { ...snap("GEN1", t + 9e5), restore: true, restoreGen: 7 }))).error === "stale-restore", "a restore naming the wrong generation is refused");
const r1 = await J(await put("/api/account/round", A, { ...snap("GEN1", t + 1e6), restore: true, restoreGen: 1 }));
const rec1 = ((await me(A)).rounds || []).find((r) => r.code === "GEN1");
ok(r1.ok && r1.restored === true && rec1 && rec1.restore === undefined && rec1.restoreGen === undefined, "the restore naming generation 1 brings it back (and no control flag is stored on the round)");
// restore, then deleted AGAIN; the first restore request arrives late (a retry / a second device that was offline)
const d2 = await J(await del("/api/account/round", A, { code: "GEN1" }));
ok(d2.ok && d2.gen === 2, `deleting it again is generation 2 (${d2.gen})`);
const late = await J(await put("/api/account/round", A, { ...snap("GEN1", t + 5e6), restore: true, restoreGen: 1 }));
ok(late.ok === false && late.error === "stale-restore" && !(await has(A, "GEN1")), "THE REVIEW'S CASE: the delayed restore for generation 1 cannot override the newer deletion");
const m2 = await me(A);
ok((m2.tombs || []).includes("GEN1") && (m2.deleted || []).find((x) => x.code === "GEN1")?.gen === 2, "every device is told the current generation with the restorable copy");
// repeated delete/restore cycles stay consistent
for (let g = 2; g <= 5; g++) {
  const r = await J(await put("/api/account/round", A, { ...snap("GEN1", t + g * 1e7), restore: true, restoreGen: g }));
  const d = await J(await del("/api/account/round", A, { code: "GEN1" }));
  if (!(r.ok && d.gen === g + 1)) { ok(false, `cycle ${g}: restore ${r.ok} / next deletion gen ${d.gen}`); break; }
  if (g === 5) ok(!(await has(A, "GEN1")) && (await J(await put("/api/account/round", A, { ...snap("GEN1", t + 9e9), restore: true, restoreGen: 3 }))).error === "stale-restore", "after four more delete/restore cycles the last deletion stands and every older restore is refused");
}
// a stale delete cannot remove a restoration (existing guard, still true with generations)
{ await put("/api/account/round", A, snap("GEN2", t)); const basis = t;
  await del("/api/account/round", A, { code: "GEN2", basis });
  await put("/api/account/round", A, { ...snap("GEN2", t + 1e6), restore: true, restoreGen: 1 });
  const stale = await J(await del("/api/account/round", A, { code: "GEN2", basis }));
  ok(stale.ignored === "stale-delete" && (await has(A, "GEN2")), "a delayed copy of the first delete does not remove the restored round"); }
// expiry: the window is the server's, measured from the deletion
{ await put("/api/account/round", A, snap("GEN3", t)); const d = await J(await del("/api/account/round", A, { code: "GEN3" }));
  const ns = await mf.getDurableObjectNamespace("USER_PROFILE"); const stub = ns.get(ns.idFromName(A.id));
  const aged = await J(await stub.fetch("https://do/__age-tomb", { method: "POST", headers: { "x-secret": A.secret }, body: JSON.stringify({ code: "GEN3", days: 31 }) }));
  const r = await J(await put("/api/account/round", A, { ...snap("GEN3", t + 1e6), restore: true, restoreGen: d.gen }));
  const m = await me(A);
  ok(aged.ok && r.error === "restore-expired" && !(m.deleted || []).some((x) => x.code === "GEN3") && (m.tombs || []).includes("GEN3") && !(await has(A, "GEN3")), `after 30 days the round can no longer be restored and stays deleted (${r.error})`);
  ok((await J(await del("/api/account/round", A, { code: "GEN3" }))).repeat === true && (await J(await put("/api/account/round", A, { ...snap("GEN3", t + 2e6), restore: true, restoreGen: d.gen }))).error === "restore-expired", "resending the delete after expiry does not reopen the window"); }
// account switching: another account's requests never touch this account's rounds or tombstones
{ await put("/api/account/round", A, snap("GEN4", t)); await del("/api/account/round", A, { code: "GEN4" });
  const x = await J(await put("/api/account/round", B, { ...snap("GEN4", t + 1e6), restore: true, restoreGen: 1 }));
  ok(x.ok && (await has(B, "GEN4")) && !(await has(A, "GEN4")) && ((await me(A)).tombs || []).includes("GEN4") && !((await me(B)).tombs || []).includes("GEN4"), "another account using the same code restores nothing in this account (each account's deletions are its own)");
  ok((await J(await put("/api/account/round", { id: A.id, secret: B.secret }, { ...snap("GEN4", t + 1e6), restore: true, restoreGen: 1 }))).s === 401, "and one account's secret cannot act on another account"); }
await mf.dispose();
console.log(`P12R history generations: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
