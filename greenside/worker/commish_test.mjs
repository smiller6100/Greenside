// [COMMISH] Multiple commissioners for Ryder Cups and leagues (O5-02/03/04) — real worker bundle under miniflare,
// real accounts, HTTP + WebSocket. Covers: legacy migration without data loss; account-created events; guest
// participation; appointment from the roster and by invite link; concurrent appointments; immediate revocation on an
// already-open socket and for queued/offline operations; account switching; direct API bypass attempts (no auth,
// wrong secret, forged account fields/headers, legacy token after migration, revoked credential); last-commissioner /
// lead protection; ownership transfer; documented site recovery; the permission audit; finalized-event protection;
// and the O5-04 rule that organizing an event is not authority over a golfer's statistics during play.
// Plus pure unit checks of worker/commissioners.ts (commish_bundle.mjs).
// Run: node worker/commish_test.mjs   (needs worker_bundle.mjs and commish_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => { const t0 = Date.now(); while (!(await f())) { if (Date.now() - t0 > ms) return false; await sleep(15); } return true; };

// ---------------- pure module ----------------
const M = await import(new URL("../commish_bundle.mjs", import.meta.url).pathname);
{
  const now = 1000;
  const s = M.seedLead("u1", "Sam", now, "create");
  let ev = { commissioners: s.list };
  ok(s.ok && ev.commissioners.length === 1 && ev.commissioners[0].role === "lead" && s.audit.op === "commish.create", "unit: seed makes the creator the lead");
  ok(M.isCommissioner(ev, "u1") && !M.isCommissioner(ev, "u2") && !M.isCommissioner(ev, ""), "unit: isCommissioner by account");
  ok(M.can(ev, "u1", "remove") && M.can(ev, "u1", "settings") && !M.can(ev, "u2", "settings"), "unit: lead capabilities; others none");
  const a = M.appoint(ev, "u1", { acct: "u2", name: "Al" }, now); ev = { commissioners: a.list };
  ok(a.ok && M.roleOf(ev, "u2") === "co" && M.can(ev, "u2", "appoint") && !M.can(ev, "u2", "remove"), "unit: co-commissioner can appoint but not remove");
  ok(!M.appoint(ev, "u3", { acct: "u4", name: "X" }, now).ok, "unit: a non-commissioner can't appoint");
  ok(M.appoint(ev, "u1", { acct: "u2", name: "Al" }, now).error === "already", "unit: no duplicates");
  ok(M.appoint(ev, "u1", { acct: "bad id!", name: "X" }, now).error === "bad-account", "unit: account id validated");
  const lead = ev.commissioners[0].cid, co = ev.commissioners[1].cid;
  ok(M.remove(ev, "u2", lead, now).error === "lead-only", "unit: a co-commissioner can't remove anyone else");
  ok(M.remove(ev, "u1", lead, now).error === "lead-transfer-first", "unit: the lead can't remove themselves");
  ok(M.leave(ev, "u1", now).error === "lead-transfer-first", "unit: the lead can't step down without handing over");
  const solo = { commissioners: [ev.commissioners[0]] };
  ok(M.leave(solo, "u1", now).error === "last-commissioner", "unit: the last commissioner can't leave");
  const t = M.transferLead(ev, "u1", co, now);
  ok(t.ok && t.list.find((c) => c.acct === "u2").role === "lead" && t.list.find((c) => c.acct === "u1").role === "co" && t.list.filter((c) => c.role === "lead").length === 1, "unit: hand-over keeps exactly one lead");
  ok(M.transferLead(ev, "u2", lead, now).error === "lead-only", "unit: only the lead hands over");
  ok(M.recoverLead(ev, "u9", "Ops", now, "").error === "reason-required", "unit: recovery needs a reason");
  const r = M.recoverLead(ev, "u9", "Ops", now, "lead lost phone + account");
  ok(r.ok && r.list.filter((c) => c.role === "lead").length === 1 && r.list.find((c) => c.acct === "u9").role === "lead" && r.list.length === 3 && r.audit.op === "commish.recover", "unit: recovery names a new lead, keeps the rest");
  const tok = { u1: "t-one", u2: "t-two" };
  ok(M.tokenOwner(ev, tok, "t-two") === "u2" && M.tokenOwner(ev, tok, "t-x") === "" && M.tokenOwner({ commissioners: [ev.commissioners[0]] }, tok, "t-two") === "", "unit: a credential counts only while its account is still a commissioner");
  const inv = M.newCommishInvite(lead, now);
  ok(M.inviteCheck(inv, inv.token, now + 1) === "ok" && M.inviteCheck(inv, "nope", now) === "bad" && M.inviteCheck(inv, inv.token, now + M.COMMISH_INVITE_TTL + 1) === "expired", "unit: invite single secret + 72 h expiry");
  // COURSE-COMP layering: a facility role from a resolver, without changing the account rules.
  M.ROLE_CAPS.facility_staff = ["settings"];
  M.addRoleResolver((e, acct) => (e.facility === "club1" && acct === "staff1" ? "facility_staff" : null));
  const fac = { commissioners: s.list, facility: "club1" };
  ok(M.isCommissioner(fac, "staff1") && M.can(fac, "staff1", "settings") && !M.can(fac, "staff1", "appoint") && !M.isCommissioner(ev, "staff1"), "unit: a facility role can be layered by resolver + ROLE_CAPS");
}

// ---------------- worker ----------------
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: new URL("../worker_bundle.mjs", import.meta.url).pathname, compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const B = "http://127.0.0.1:8787";
let ipn = 10;
const H = () => ({ "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ipn++ % 250}` });
const get = (p, h = {}) => mf.dispatchFetch(B + p, { headers: { ...H(), ...h } });
const post = (p, b, h = {}) => mf.dispatchFetch(B + p, { method: "POST", headers: { ...H(), ...h }, body: JSON.stringify(b) });
const pj = async (p, b, h) => { const r = await post(p, b, h); let d = {}; try { d = await r.json(); } catch {} return { status: r.status, ...d }; };
async function sock(code) {
  const r = await mf.dispatchFetch(`${B}/api/cup/${code}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)), last: (t) => msgs.filter((m) => m.type === t).pop(), close: () => { try { ws.close(); } catch {} } };
}
const cupState = async (code) => (await get(`/api/cup/${code}`)).json();
const signup = async (u, n) => (await post("/api/account/signup", { username: u, password: "secret123", name: n })).json();
const auth = (a) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret });
const cm = (code, a, body) => pj(`/api/cup/${code}/commish`, body, a ? auth(a) : {});
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));

const U1 = await signup("cm_sam", "Sam Lead"), U2 = await signup("cm_alex", "Alex Co"), U3 = await signup("cm_bo", "Bo Three"), U4 = await signup("cm_di", "Di Four"), U5 = await signup("cm_eve", "Eve Outsider");
ok([U1, U2, U3, U4, U5].every((u) => u.accountId && u.secret), "setup: five accounts");

// ===== 0. P10-A: leagues and Ryder Cups require a registered GS2 account — enforced by the server =====
for (const [kind, body] of [["league", { name: "Anon League" }], ["cup", { name: "Anon Cup", course: { name: "C", holes } }]]) {
  const anon = await pj(`/api/${kind}/create`, body);
  ok(anon.status === 401 && anon.ok === false && anon.error === "account-required" && !anon.code && !anon.adminSecret && !anon.adminToken, `P10-A: a signed-out ${kind} create is refused (401 account-required), nothing issued`);
  const forged = await pj(`/api/${kind}/create`, body, { "x-account-id": U1.accountId, "x-account-secret": U2.secret });
  ok(forged.status === 401 && forged.error === "account-required" && !forged.code, `P10-A: a ${kind} create with an account id + another account's secret is refused`);
  const bare = await pj(`/api/${kind}/create`, body, { "x-account-id": U1.accountId });
  ok(bare.status === 401 && bare.error === "account-required" && !bare.code, `P10-A: a ${kind} create with an account id but no secret is refused`);
}

// ===== 1. Legacy Cup (created before account roles): migration without data loss =====
// The public create route can no longer make a signed-out Cup (P10-A, above). A PRE-P10 legacy Cup is seeded exactly as
// the old signed-out route did: straight into its Durable Object with a shared admin token and no commissioner account.
const rnd = (n) => Array.from({ length: n }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
const seedLegacyCup = async (cfg) => { const code = "LG" + rnd(6), adminToken = rnd(20); const ns = await mf.getDurableObjectNamespace("CUP_EVENT"); await ns.get(ns.idFromName(code)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...cfg, code, adminToken, commish: null, owner: null, env: "prod" }) }); return { code, adminToken }; };
const seedLegacyLeague = async (name) => { const code = rnd(5), adminSecret = rnd(16); const ns = await mf.getDurableObjectNamespace("LEAGUE"); await ns.get(ns.idFromName(code)).fetch("https://do/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, code, adminSecret, env: "prod", tz: "", commish: null }) }); return { code, adminSecret }; };
const legacy = await seedLegacyCup({ name: "Legacy Cup", course: { name: "C", holes } });
const C = legacy.code, LEG = legacy.adminToken;
ok(!!LEG && !(await cupState(C)).commissioners && (await cupState(C)).name === "Legacy Cup", "legacy: a pre-P10 Cup exists with only its shared admin token (no commissioner account)");
const adm = await sock(C);
const A = (o, tok = LEG) => adm.send({ ...o, token: tok });
A({ type: "inviteGet" }); await sleep(150);
const INV = adm.last("invite")?.token;
// guest participation
// P10-A2: a guest can no longer add themselves with the Cup invite (account required); the commissioner seats them.
const g = await sock(C); g.send({ type: "join", id: "g_gil_7f3k2p9q", name: "Gil Guest", hcp: 9, invite: INV, nonce: "nonce_gil_abcdefghijklmnop" });
await until(() => g.last("joindenied"));
ok(g.last("joindenied")?.status === 401 && g.last("joindenied")?.reason === "account-required" && !g.last("youare") && !(await cupState(C)).roster.some((p) => p.id === "g_gil_7f3k2p9q"), "guest: a self-join with the Cup invite (no account) is refused 401 account-required");
g.send({ type: "join", token: LEG, id: "g_gil_7f3k2p9q", name: "Gil Guest", hcp: 9, nonce: "nonce_gil_abcdefghijklmnop" }); await until(() => g.last("youare"));
const GT = g.last("youare")?.token; ok(!!GT, "guest: the commissioner seats a guest (no account) on the guest's device");
// account golfers U2, U3, U4 join through the authenticated route
const seats = {};
for (const [u, nm] of [[U2, "Alex Co"], [U3, "Bo Three"], [U4, "Di Four"]]) { const r = await pj(`/api/cup/${C}/account`, { action: "join", name: nm, hcp: 10, invite: INV }, auth(u)); seats[u.accountId] = r.token; }
ok(Object.values(seats).every(Boolean), "setup: three account golfers join");
A({ type: "rosterUpdate", id: "g_gil_7f3k2p9q", team: "A" }); A({ type: "rosterUpdate", id: "acct_" + U3.accountId, team: "B" });
A({ type: "sessionAdd", name: "Singles", format: "singles" }); await sleep(200);
let st = await cupState(C); const S1 = st.sessions[0].id;
A({ type: "matchAdd", sessionId: S1, sideA: ["g_gil_7f3k2p9q"], sideB: ["acct_" + U3.accountId] }); await sleep(150);
st = await cupState(C); const MT = st.matches[0].id;
A({ type: "meta", statsOn: true }); await sleep(100);
g.send({ type: "score", ptoken: GT, matchId: MT, slot: "g_gil_7f3k2p9q", hole: 0, value: 4, reqId: "gs0", basis: 0 }); await sleep(150);
ok(g.msgs.some((m) => m.type === "ack" && m.reqId === "gs0" && m.ok), "guest: scores their own match (legacy Cup)");
const before = await cupState(C);
ok(!before.commissioners, "legacy: no commissioner accounts yet");
// bypass attempts before migration
ok((await cm(C, null, { action: "claim", token: LEG })).status === 401, "bypass: claim without an account → 401");
ok((await pj(`/api/cup/${C}/commish`, { action: "claim", token: LEG }, { "x-account-id": U1.accountId, "x-account-secret": U2.secret })).status === 401, "bypass: an account id with another account's secret → 401");
ok((await cm(C, U5, { action: "claim", token: "wrong" + LEG.slice(5) })).status === 403, "bypass: claim with a wrong admin token → 403");
ok((await cm(C, U5, { action: "appoint", seat: "acct_" + U5.accountId })).status === 403, "bypass: appoint on a legacy Cup by a non-holder → 403");
// the creator signs in and claims
const mig = await cm(C, U1, { action: "claim", token: LEG, name: "Sam Lead", acctId: U5.accountId });
ok(mig.ok && mig.migrated && !!mig.token && mig.token !== LEG && mig.role === "lead", "migration: the admin-token holder signs in → sole lead commissioner (own credential)");
const T1 = mig.token;
st = await cupState(C);
ok(st.commissioners?.length === 1 && st.commissioners[0].acct === U1.accountId && st.commissioners[0].role === "lead", "migration: the forged acctId in the body was ignored; U1 is the lead");
ok(JSON.stringify({ ...st, commissioners: 0, roleAudit: 0 }) === JSON.stringify({ ...before, commissioners: 0, roleAudit: 0 }), "migration: roster, sessions, matches, scores and settings unchanged (no data loss)");
ok(st.roleAudit?.some((e) => e.op === "commish.migrate"), "audit: migration recorded");
ok(!JSON.stringify(st).includes(T1) && !JSON.stringify(st).includes(LEG), "no credential in public state");
// legacy token now grants nothing; the account credential does
A({ type: "meta", name: "Hijacked" }); A({ type: "rosterAdd", reqId: "ra", players: [{ name: "Late Legacy", hcp: 5 }] }, LEG); await sleep(200);
st = await cupState(C);
ok(st.name === "Legacy Cup" && !st.roster.some((p) => p.name === "Late Legacy") && adm.msgs.some((m) => m.type === "denied" && m.action === "rosterAdd"), "migration: the old shared admin token no longer edits anything");
A({ type: "meta", name: "Legacy Cup 2026" }, T1); await sleep(150);
ok((await cupState(C)).name === "Legacy Cup 2026", "migration: the lead's account credential edits settings");
ok((await cm(C, U5, { action: "claim", token: LEG })).status === 403, "bypass: the legacy token can't be claimed again by another account");
const again = await cm(C, U1, { action: "claim" });
ok(again.ok && again.token === T1, "claim: the same account gets its credential on another device (no token in hand)");
g.send({ type: "score", ptoken: GT, matchId: MT, slot: "g_gil_7f3k2p9q", hole: 1, value: 5, reqId: "gs1", basis: (await cupState(C)).matches[0].rev }); await sleep(150);
ok(g.msgs.some((m) => m.type === "ack" && m.reqId === "gs1" && m.ok), "guest: still scores after migration");

// ===== 2. Appointment from the roster; permissions per role =====
ok((await cm(C, U3, { action: "appoint", seat: "acct_" + U4.accountId })).status === 403, "bypass: a golfer can't appoint");
ok((await cm(C, U1, { action: "appoint", seat: "g_gil_7f3k2p9q" })).error === "guest-seat", "appoint: a guest seat is pointed to the commissioner link");
const ap2 = await cm(C, U1, { action: "appoint", seat: "acct_" + U2.accountId });
ok(ap2.ok && (await cupState(C)).commissioners.some((c) => c.acct === U2.accountId && c.role === "co"), "appoint: the lead appoints an account golfer");
const T2 = (await cm(C, U2, { action: "claim" })).token;
ok(!!T2 && T2 !== T1, "claim: the new co-commissioner gets their own credential");
ok((await cm(C, U3, { action: "claim" })).status === 403, "claim: a non-commissioner gets nothing");
// concurrent appointments (lead and co at once)
const [c1, c2] = await Promise.all([cm(C, U1, { action: "appoint", seat: "acct_" + U3.accountId }), cm(C, U2, { action: "appoint", seat: "acct_" + U4.accountId })]);
st = await cupState(C);
ok(c1.ok && c2.ok && st.commissioners.length === 4 && new Set(st.commissioners.map((c) => c.acct)).size === 4, "concurrent: two simultaneous appointments both land, no duplicates");
const [d1, d2] = await Promise.all([cm(C, U1, { action: "appoint", seat: "acct_" + U2.accountId }), cm(C, U2, { action: "appoint", seat: "acct_" + U2.accountId })]);
ok(!d1.ok && !d2.ok && (await cupState(C)).commissioners.length === 4, "concurrent: re-appointing an existing commissioner is refused (no duplicate)");
const cidOf = (acct) => st.commissioners.find((c) => c.acct === acct).cid;
// captain/golfer/commissioner separation: a co-commissioner who is not a captain is still not a captain
const co2 = await sock(C);
co2.send({ type: "meta", statEntryMode: "personal", token: T2 }); await sleep(120);
co2.send({ type: "rosterAdd", reqId: "co-add", players: [{ name: "Added By Co", hcp: 7 }], token: T2 }); await sleep(200);
ok((await cupState(C)).roster.some((p) => p.name === "Added By Co"), "co-commissioner: can edit the Cup (roster add)");

// ===== 3. O5-04: organizing is not authority over a golfer's stats =====
A({ type: "score", matchId: MT, slot: "acct_" + U3.accountId, hole: 0, value: 4, reqId: "s-b", basis: (await cupState(C)).matches[0].rev }, T1); await sleep(150);
const u3s = await sock(C);
u3s.send({ type: "stat", ptoken: seats[U3.accountId], matchId: MT, playerId: "acct_" + U3.accountId, hole: 0, key: "putts", value: 2, reqId: "own-p", basis: (await cupState(C)).matches[0].rev }); await sleep(150);
ok(u3s.msgs.some((m) => m.reqId === "own-p" && m.ok), "stats: the golfer records their own putts");
A({ type: "stat", matchId: MT, playerId: "acct_" + U3.accountId, hole: 0, key: "putts", value: 1, reqId: "cm-p", basis: (await cupState(C)).matches[0].rev }, T1); await sleep(150);
const cmp = adm.msgs.find((m) => m.reqId === "cm-p");
ok(cmp && cmp.ok === false && (await cupState(C)).matches[0].stats["acct_" + U3.accountId][0].putts === 2, "stats: a commissioner can't change a golfer's putts during play");
co2.send({ type: "stat", token: T2, matchId: MT, playerId: "g_gil_7f3k2p9q", hole: 0, key: "fir", value: true, reqId: "co-f", basis: (await cupState(C)).matches[0].rev }); await sleep(150);
ok(co2.msgs.find((m) => m.reqId === "co-f")?.ok === false, "stats: nor can a co-commissioner record a guest's fairway");

// ===== 4. Immediate revocation on an open socket; queued/offline ops; account switching =====
// U2's socket is open and authenticated; build an op while still a commissioner, hold it (offline), then revoke.
const rev0 = (await cupState(C)).matches[0].rev;
const queued = { type: "score", matchId: MT, slot: "acct_" + U3.accountId, hole: 2, value: 7, reqId: "q1", opId: "dev2:q1", scorer: "dev2", seq: 1, basis: rev0, token: T2 };
const rm = await cm(C, U1, { action: "remove", cid: cidOf(U2.accountId) });
ok(rm.ok, "remove: the lead removes a co-commissioner");
co2.send({ type: "meta", name: "Revoked rename", token: T2 }); co2.send({ type: "rosterAdd", reqId: "rv-add", players: [{ name: "Revoked Add", hcp: 7 }], token: T2 }); await sleep(200);
st = await cupState(C);
ok(st.name === "Legacy Cup 2026" && !st.roster.some((p) => p.name === "Revoked Add") && co2.msgs.some((m) => m.type === "denied" && m.action === "rosterAdd"), "revocation: the SAME open socket loses rights on its very next message");
ok(co2.msgs.some((m) => m.type === "commishChanged"), "revocation: open screens are told to re-check (no data in the nudge)");
co2.send(queued); await sleep(150);
const qa = co2.msgs.find((m) => m.reqId === "q1");
ok(qa && qa.ok === false && qa.reason === "not-authorized" && (await cupState(C)).matches[0].scores["acct_" + U3.accountId]?.[2] == null, "offline queue: an op made before revocation and replayed after is refused, nothing written");
const fresh = await sock(C); fresh.send({ ...queued, reqId: "q2", opId: "dev2:q2" }); await sleep(150);
ok(fresh.msgs.find((m) => m.reqId === "q2")?.ok === false, "revocation: a NEW connection with the old credential is refused too");
ok((await cm(C, U2, { action: "claim" })).status === 403, "revocation: the removed account can't re-claim a credential");
// in-flight: a burst of messages racing a removal never applies after the removal is committed
const T4 = (await cm(C, U4, { action: "claim" })).token;
const u4s = await sock(C);
const race = cm(C, U1, { action: "remove", cid: cidOf(U4.accountId) });
for (let i = 0; i < 6; i++) u4s.send({ type: "rosterAdd", reqId: "race" + i, players: [{ name: "Race " + i, hcp: 3 }], token: T4 });
await race; await sleep(150);
const afterRace = (await cupState(C)).roster.filter((p) => p.name.startsWith("Race ")).length;
u4s.send({ type: "rosterAdd", reqId: "race-after", players: [{ name: "Race after", hcp: 3 }], token: T4 }); await sleep(150);
ok(!(await cupState(C)).roster.some((p) => p.name === "Race after") && (await cupState(C)).roster.filter((p) => p.name.startsWith("Race ")).length === afterRace, "in-flight: once the removal commits, every later message from that credential is refused");
// account switching on one device: per-message credentials — U3's commissioner credential works, U2's doesn't
const T3 = (await cm(C, U3, { action: "claim" })).token;
const dev = await sock(C);
dev.send({ type: "rosterAdd", reqId: "sw2", players: [{ name: "Switch U2", hcp: 1 }], token: T2 }); await sleep(120);
dev.send({ type: "rosterAdd", reqId: "sw3", players: [{ name: "Switch U3", hcp: 1 }], token: T3 }); await sleep(200);
st = await cupState(C);
ok(!st.roster.some((p) => p.name === "Switch U2") && st.roster.some((p) => p.name === "Switch U3"), "account switch: the device acts only with the signed-in account's own credential");

// ===== 5. Last commissioner / lead protection, hand-over, step down =====
st = await cupState(C);
ok((await cm(C, U3, { action: "remove", cid: cidOf(U1.accountId) })).error === "lead-only", "protect: a co-commissioner can't remove the lead");
ok((await cm(C, U1, { action: "leave" })).error === "lead-transfer-first", "protect: the lead can't step down without handing over");
const tr = await cm(C, U1, { action: "transfer", cid: cidOf(U3.accountId) });
st = await cupState(C);
ok(tr.ok && st.commissioners.find((c) => c.acct === U3.accountId).role === "lead" && st.commissioners.find((c) => c.acct === U1.accountId).role === "co", "transfer: explicit hand-over of the lead");
ok((await cm(C, U1, { action: "transfer", cid: cidOf(U1.accountId) })).status === 403, "transfer: the old lead no longer can");
ok((await cm(C, U1, { action: "leave" })).ok, "leave: the former lead steps down as a co-commissioner");
st = await cupState(C);
ok(st.commissioners.length === 1 && st.commissioners[0].acct === U3.accountId, "only U3 remains");
const lastLeave = await cm(C, U3, { action: "leave" });
const lastRm = await cm(C, U3, { action: "remove", cid: cidOf(U3.accountId) });
ok(lastLeave.status === 409 && (lastLeave.error === "last-commissioner" || lastLeave.error === "lead-transfer-first") && !lastRm.ok && (await cupState(C)).commissioners.length === 1, "protect: the last commissioner can't be removed");
A({ type: "meta", name: "After U1 left" }, T1); await sleep(120);
ok((await cupState(C)).name !== "After U1 left", "leave: the departed account's credential is dead at once");

// ===== 6. Commissioner invite link (non-playing co-commissioner) =====
const iv = await cm(C, U3, { action: "invite" });
ok(iv.ok && /^[0-9a-f]{32}$/.test(iv.invite) && iv.expiresAt > Date.now(), "invite: a single-use commissioner link");
ok(!JSON.stringify(await cupState(C)).includes(iv.invite), "invite: never in public state");
ok((await cm(C, U5, { action: "accept", invite: "x" + iv.invite.slice(1) })).error === "invite-invalid", "invite: a wrong link is refused");
ok((await cm(C, null, { action: "accept", invite: iv.invite })).status === 401, "invite: accepting needs a signed-in account");
const acc = await cm(C, U5, { action: "accept", invite: iv.invite, name: "Eve Outsider" });
ok(acc.ok && !!acc.token && (await cupState(C)).commissioners.some((c) => c.acct === U5.accountId && c.role === "co"), "invite: a non-playing account accepts and becomes a co-commissioner");
ok(!(await cupState(C)).roster.some((p) => p.id === "acct_" + U5.accountId), "invite: being a commissioner does not put them on the roster");
ok((await cm(C, U2, { action: "accept", invite: iv.invite })).error === "invite-invalid", "invite: single use");
const iv2 = await cm(C, U5, { action: "invite" });
await cm(C, U5, { action: "leave" });
ok((await cm(C, U2, { action: "accept", invite: iv2.invite })).error === "invite-invalid", "invite: a removed commissioner's outstanding link dies with their role");

// ===== 7. Documented recovery + audit =====
ok((await pj("/api/admin/commish-recover", { kind: "cup", code: C, acct: U1.accountId, reason: "x" })).status === 401, "recovery: needs the site operator key");
ok((await pj("/api/admin/commish-recover", { kind: "cup", code: C, acct: U1.accountId }, { "x-admin-key": "ADMINKEY" })).status === 400, "recovery: needs a reason");
const rec = await pj("/api/admin/commish-recover", { kind: "cup", code: C, acct: U1.accountId, name: "Sam Lead", reason: "Lead lost access; verified by phone" }, { "x-admin-key": "ADMINKEY" });
st = await cupState(C);
ok(rec.ok && st.commissioners.find((c) => c.acct === U1.accountId)?.role === "lead" && st.commissioners.filter((c) => c.role === "lead").length === 1, "recovery: the operator names a new lead (one lead)");
const ops = st.roleAudit.map((e) => e.op);
ok(["commish.migrate", "commish.appoint", "commish.remove", "commish.transfer", "commish.leave", "commish.invite", "commish.accept", "commish.recover"].every((o) => ops.includes(o)), `audit: every permission change recorded (${[...new Set(ops)].join(",")})`);
ok(st.roleAudit.every((e) => e.ts && e.op && e.byName) && st.roleAudit.find((e) => e.op === "commish.recover").detail.includes("verified by phone"), "audit: who, what, when (+ recovery reason)");

// ===== 8. Finalized-event protection =====
const T1b = (await cm(C, U1, { action: "claim" })).token;
A({ type: "cupFinalize", reason: "Done" }, T1b); await sleep(150);
ok(!!(await cupState(C)).finalizedAt, "final: the lead finalizes");
ok((await cm(C, U1, { action: "appoint", seat: "acct_" + U4.accountId })).status === 409, "final: commissioners can't be changed on a final Cup");
A({ type: "rosterAdd", reqId: "fin", players: [{ name: "Post final", hcp: 1 }] }, T1b); await sleep(120);
ok(!(await cupState(C)).roster.some((p) => p.name === "Post final"), "final: a commissioner still can't change locked data");
A({ type: "stat", matchId: MT, playerId: "acct_" + U3.accountId, hole: 0, key: "putts", value: 1, reason: "Card check", reqId: "fin-p", basis: (await cupState(C)).matches[0].rev }, T1b); await sleep(150);
ok(adm.msgs.find((m) => m.reqId === "fin-p")?.ok === true && (await cupState(C)).audit.some((a) => a.key === "putts" && a.reason === "Card check"), "final: an audited stat correction (reason) remains the commissioner's correction path");

// ===== 9. Account-created Cup =====
const ac = await (await post("/api/cup/create", { name: "Acct Cup", creatorName: "Bo Three", commish: { acct: U5.accountId, name: "Forged" }, course: { name: "C", holes } }, auth(U3))).json();
let ast = await cupState(ac.code);
ok(ac.commissioner === true && ast.commissioners?.length === 1 && ast.commissioners[0].acct === U3.accountId && ast.commissioners[0].name === "Bo Three", "create: a signed-in creator is the lead (a forged commish field is ignored)");
const as = await sock(ac.code); as.send({ type: "meta", name: "Acct Cup 2", token: ac.adminToken }); await sleep(150);
ok((await cupState(ac.code)).name === "Acct Cup 2" && (await cm(ac.code, U3, { action: "claim" })).token === ac.adminToken, "create: the returned token is the creator account's credential");
ok((await cm(ac.code, U3, { action: "claim", token: ac.adminToken })).ok && (await cm(ac.code, U1, { action: "claim", token: ac.adminToken })).status === 403, "create: another account can't claim with the creator's token");

// ===== 10. Leagues =====
const lc = await seedLegacyLeague("Tuesday League"); // a PRE-P10 legacy league (shared secret, no commissioner account)
const L = lc.code, SECRET = lc.adminSecret;
const lstate = (h) => mf.dispatchFetch(`${B}/api/league/${L}/state`, { headers: { ...H(), ...h } }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
const ladmin = (h, body) => pj(`/api/league/${L}/admin`, body, h);
const lcm = (u, body, extra = {}) => pj(`/api/league/${L}/commish`, body, { ...(u ? auth(u) : {}), ...extra });
ok((await ladmin({ "x-league-admin": SECRET }, { op: "league.rename", name: "Tuesday League A" })).ok, "league legacy: the admin secret edits before migration");
const j2 = await pj(`/api/league/${L}/join`, { name: "Alex Co", hcp: 10 }, auth(U2));
const j4 = await pj(`/api/league/${L}/join`, { name: "Di Four", hcp: 10 }, auth(U4));
// P10-A2: joining a league needs a GS2 account — a guest self-join is refused; the commissioner adds the guest member.
const j6self = await pj(`/api/league/${L}/join`, { name: "Guest Golfer", hcp: 18 });
ok(j6self.status === 401 && j6self.error === "account-required" && !j6self.memberToken, "league: a guest (no account) self-join is refused 401 account-required");
const UM = await signup("commish_lgmember", "Mo Member");
const jm = await pj(`/api/league/${L}/join`, { name: "Mo Member", hcp: 12 }, auth(UM));
const g6 = await ladmin({ "x-league-admin": SECRET }, { op: "member.save", member: { name: "Guest Golfer", hcp: 18 } });
const j6 = { memberId: (await lstate({ "x-league-admin": SECRET })).members?.find((m) => m.name === "Guest Golfer")?.id };
ok(j2.ok && j4.ok && jm.ok && g6.ok && !!j6.memberId, "league: three account members join + the commissioner adds one guest member");
ok((await lcm(U1, { action: "claim" })).status === 403, "league bypass: claim without the secret → 403");
ok((await lcm(null, { action: "claim" }, { "x-league-admin": SECRET })).status === 401, "league bypass: claim without an account → 401");
let lst0 = await lstate({ "x-league-admin": SECRET });
ok(lst0.commishMode === "legacy" && lst0.role === "admin", "league legacy: state reports legacy mode");
const lmig = await lcm(U1, { action: "claim", name: "Sam Lead" }, { "x-league-admin": SECRET });
ok(lmig.ok && lmig.migrated && lmig.role === "lead", "league migration: the secret holder signs in → sole lead");
const lst1 = await lstate({ "x-league-admin": SECRET, ...auth(U1) });
ok(lst1.role === "admin" && lst1.commishMode === "accounts" && lst1.commissioners.length === 1 && lst1.commissioners[0].you === true && lst1.members.length === lst0.members.length && lst1.league.name === lst0.league.name, "league migration: role from the account; roster/settings intact");
ok((await ladmin({ "x-league-admin": SECRET }, { op: "league.rename", name: "Secret only" })).status === 403, "league: after migration the shared secret alone is not admin");
ok((await ladmin({ "x-league-admin": SECRET, "x-league-acct": U1.accountId }, { op: "league.rename", name: "Forged header" })).status === 403, "league bypass: a client-sent x-league-acct is never trusted");
ok((await ladmin({ "x-account-id": U1.accountId, "x-account-secret": U2.secret }, { op: "league.rename", name: "Wrong secret" })).status === 403, "league bypass: an account id with the wrong secret is not admin");
ok((await ladmin(auth(U1), { op: "league.rename", name: "Tuesday League B" })).ok, "league: the lead's account edits");
ok((await ladmin(auth(U2), { op: "league.rename", name: "Member edit" })).status === 403, "league: a member's account can't edit settings");
ok((await lcm(U1, { action: "appoint", memberId: j6.memberId })).error === "no-account", "league appoint: a guest member is pointed to the commissioner link");
const [la, lb] = await Promise.all([lcm(U1, { action: "appoint", memberId: j2.memberId }), lcm(U1, { action: "appoint", memberId: j4.memberId })]);
const lst2 = await lstate(auth(U2));
ok(la.ok && lb.ok && lst2.role === "admin" && lst2.commissioners.length === 3, "league concurrent: two simultaneous appointments both land; the appointee is admin at once");
ok(lst2.commissioners.every((c) => !("acct" in c)) && !JSON.stringify(lst2.commissioners).includes(U4.accountId) && lst2.commissioners.filter((c) => c.memberId).length === 2, "league view: commissioners carry member links, never account ids");
const lst2m = await lstate({ "x-league-token": jm.memberToken, ...auth(UM) });
ok(lst2m.role === "member" && lst2m.commissioners.length === 3 && !lst2m.roleAudit, "league view: members see who the commissioners are (not the audit)");
ok((await ladmin(auth(U2), { op: "league.rename", name: "Tuesday League C" })).ok, "league: a co-commissioner edits settings");
const cidL = (name) => lst2.commissioners.find((c) => c.name === name).cid;
ok((await lcm(U2, { action: "remove", cid: cidL("Sam Lead") })).error === "lead-only", "league protect: a co can't remove the lead");
const lrm = await lcm(U1, { action: "remove", cid: cidL("Alex Co") });
ok(lrm.ok && (await ladmin(auth(U2), { op: "league.rename", name: "Revoked" })).status === 403 && (await lstate(auth(U2))).role !== "admin", "league revocation: the very next request from the removed account is refused");
ok((await lcm(U1, { action: "leave" })).error === "lead-transfer-first", "league protect: the lead can't leave without handing over");
await lcm(U1, { action: "transfer", cid: cidL("Di Four") }); await lcm(U1, { action: "leave" });
const lst3 = await lstate(auth(U4));
ok(lst3.commissioners.length === 1 && lst3.commissioners[0].role === "lead" && lst3.commissioners[0].you, "league: hand-over then step down leaves one lead");
ok((await lcm(U4, { action: "leave" })).status === 409 && (await lstate(auth(U4))).commissioners.length === 1, "league protect: the last commissioner can't leave");
const liv = await lcm(U4, { action: "invite" });
const lac = await lcm(U5, { action: "accept", invite: liv.invite });
ok(lac.ok && (await lstate(auth(U5))).role === "admin" && (await lcm(U3, { action: "accept", invite: liv.invite })).error === "invite-invalid", "league invite: a non-member account accepts once and is admin");
const lrec = await pj("/api/admin/commish-recover", { kind: "league", code: L, acct: U1.accountId, name: "Sam Lead", reason: "Recovered lead" }, { "x-admin-key": "ADMINKEY" });
const lst4 = await lstate(auth(U1));
ok(lrec.ok && lst4.role === "admin" && lst4.commissioners.find((c) => c.you).role === "lead", "league recovery: the operator names a new lead");
const lops = lst4.roleAudit.map((e) => e.op);
ok(["commish.migrate", "commish.appoint", "commish.remove", "commish.transfer", "commish.leave", "commish.invite", "commish.accept", "commish.recover"].every((o) => lops.includes(o)) && lst4.leagueHistory.some((e) => e.op === "commish.appoint"), "league audit: every permission change recorded (role audit + league history)");

// account-created league
const lc2 = await pj("/api/league/create", { name: "Acct League", creatorName: "Bo Three", commish: { acct: U5.accountId } }, auth(U3));
const L2 = lc2.code;
const l2s = await mf.dispatchFetch(`${B}/api/league/${L2}/state`, { headers: { ...H(), ...auth(U3) } }).then((r) => r.json());
ok(lc2.commissioner === true && l2s.role === "admin" && l2s.commishMode === "accounts" && l2s.commissioners[0].name === "Bo Three" && l2s.commissioners[0].you, "league create: a signed-in creator is the lead account (forged field ignored)");
const l2sec = await mf.dispatchFetch(`${B}/api/league/${L2}/state`, { headers: { ...H(), "x-league-admin": lc2.adminSecret } });
ok(l2sec.status === 403, "league create: the device secret alone is not admin when an account created it");
const l2u5 = await mf.dispatchFetch(`${B}/api/league/${L2}/state`, { headers: { ...H(), ...auth(U5) } });
ok(l2u5.status === 403, "league create: another account is not admin");

// ================================================================ COMMISH x COURSE-COMP: club-run events
// A club Cup / league (facility owner marker, created through Course Management) is organized by the club's staff with
// the facility credential the re-authorizing console issues. It never moves onto commissioner accounts, so no claim
// can retire that credential; staff revocation/demotion still rotates it at once; a private event grants staff nothing.
{
  const oa = (u) => ({ "x-account-id": u.accountId, "x-account-secret": u.secret });
  const OWN = await signup("cc_own", "Olive Owner"), MG1 = await signup("cc_mg1", "Max Manager"), MG2 = await signup("cc_mg2", "Mia Manager"), PRO = await signup("cc_pro", "Pat Proshop");
  const LAKE = (await pj("/api/org/create", { name: "Lakeside GC" }, oa(OWN))).orgId;
  const join = async (u, role) => { const inv = await pj(`/api/org/${LAKE}/invite`, { role }, oa(OWN)); return pj(`/api/org/${LAKE}/accept`, { code: inv.code }, oa(u)); };
  await join(MG1, "manager"); await join(MG2, "manager"); await join(PRO, "proshop");
  ok(!!LAKE, "club: Lakeside created with two managers and a pro-shop member");
  // club Cup — a forged `commish` in the client cfg must not seed a commissioner account
  const cc = await pj(`/api/org/${LAKE}/cup`, { cfg: { name: "Club Cup", course: { name: "C", holes }, commish: { acct: U5.accountId, name: "Eve" } } }, oa(MG1));
  const CC = cc.code; let cs = await cupState(CC);
  ok(cc.ok && cs.clubRun === true && !(cs.commissioners || []).length, "club Cup: marked club-run, no commissioner account (a forged commish in the cfg is ignored)");
  const K1 = (await pj(`/api/org/${LAKE}/cup/${CC}/console`, {}, oa(MG1))).adminToken;
  // P10-G: a staff grant is honoured only on a socket that proved the grant's own account (staffHello). The hello is
  // acknowledged by the staff-shaped state (or a denial) — wait for that reply rather than a fixed sleep.
  const staffHello = async (s, token, u) => { const n0 = s.msgs.length; s.send({ type: "staffHello", token, acctId: u.accountId, acctSecret: u.secret }); await until(() => s.msgs.slice(n0).some((m) => m.type === "state" || m.type === "denied")); };
  const s1 = await sock(CC);
  await staffHello(s1, K1, MG1);
  s1.send({ type: "meta", name: "Club Cup A", token: K1 }); await sleep(150);
  ok((await cupState(CC)).name === "Club Cup A", "club Cup: the console credential organizes it (facility lane)");
  const clm = await cm(CC, MG1, { action: "claim", token: K1, name: "Max" });
  ok(clm.status === 409 && clm.error === "club-event", "club Cup: claiming it onto an account is refused (club-event)");
  s1.send({ type: "meta", name: "Club Cup B", token: K1 }); await sleep(150);
  ok((await cupState(CC)).name === "Club Cup B" && !((await cupState(CC)).commissioners || []).length, "club Cup: the staff credential survives the refused claim");
  const rcv = await pj("/api/admin/commish-recover", { kind: "cup", code: CC, acct: U5.accountId, name: "Eve", reason: "x" }, { "x-admin-key": "ADMINKEY" });
  ok(rcv.status === 409 && rcv.error === "club-event", "club Cup: operator recovery is refused too (staff are always its organizers)");
  ok((await cm(CC, MG1, { action: "invite" })).error === "not-commissioner" && (await cm(CC, MG1, { action: "appoint", seat: "acct_" + U5.accountId })).error === "not-commissioner", "club Cup: no commissioner accounts can be added (no last-commissioner state to protect)");
  // revocation on an OPEN socket: the next message is refused, other staff re-open with the rotated credential
  await pj(`/api/org/${LAKE}/revoke`, { accountId: MG1.accountId }, oa(OWN));
  s1.send({ type: "meta", name: "Revoked rename", token: K1 }); await sleep(150);
  ok((await cupState(CC)).name === "Club Cup B", "club Cup: revoked manager's open socket is refused on its next message");
  // FACSEC8: corrected — P7 reused the REVOKED manager's socket for the remaining staff; that socket is now closed by
  // the revocation (it was bound to MG1's verified staff account), so the remaining manager uses their own connection.
  ok(s1.msgs.some((m) => m.type === "denied" && m.reason === "revoked") || s1.ws.readyState >= 2, "club Cup: the revoked manager's open socket was told + closed");
  const s2 = await sock(CC);
  const K2 = (await pj(`/api/org/${LAKE}/cup/${CC}/console`, {}, oa(MG2))).adminToken;
  await staffHello(s2, K2, MG2);
  s2.send({ type: "meta", name: "Club Cup C", token: K2 }); await sleep(150); s2.close();
  ok(K2 && K2 !== K1 && (await cupState(CC)).name === "Club Cup C", "club Cup: remaining staff reopen it with their own grant");
  const pc = await pj(`/api/org/${LAKE}/cup/${CC}/console`, {}, oa(PRO));
  ok(pc.error === "forbidden" && !pc.adminToken, "club Cup: pro-shop gets no organizer credential");
  s1.close();
  // a golfer's private Cup (even created by a club manager, with a spoofed owner) grants the club nothing
  const pv = await pj("/api/cup/create", { name: "Mia's Cup", course: { name: "C", holes }, creatorName: "Mia Manager", owner: { kind: "facility", facilityId: LAKE } }, oa(MG2));
  const pcs = await cupState(pv.code);
  ok(pv.commissioner === true && !pcs.clubRun && pcs.commissioners?.length === 1, "private Cup: account-governed, never club-run (spoofed owner ignored)");
  ok((await pj(`/api/org/${LAKE}/cup/${pv.code}/console`, {}, oa(OWN))).error === "private-event", "private Cup: the club owner gets no console");
  // club league
  const cl = await pj(`/api/org/${LAKE}/league`, { name: "Club League" }, oa(MG2));
  const lget = (code, h) => mf.dispatchFetch(`${B}/api/league/${code}/state`, { headers: { ...H(), ...h } }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
  const KL = (await pj(`/api/org/${LAKE}/league/${cl.code}/console`, {}, oa(MG2))).adminSecret;
  const ls1 = await lget(cl.code, { ...oa(MG2), "x-league-admin": KL });
  ok(ls1.role === "admin" && ls1.commishMode === "club" && !ls1.commissioners.length, "club league: staff credential is admin; mode club, no commissioner accounts");
  const lclm = await pj(`/api/league/${cl.code}/commish`, { action: "claim" }, { ...oa(MG2), "x-league-admin": KL });
  ok(lclm.status === 409 && lclm.error === "club-event" && (await lget(cl.code, { ...oa(MG2), "x-league-admin": KL })).role === "admin", "club league: claim refused; the staff credential still organizes it"); // CTX9: the grant is presented by its own account
  await pj(`/api/org/${LAKE}/setrole`, { accountId: MG2.accountId, newRole: "proshop" }, oa(OWN));
  ok((await lget(cl.code, { ...oa(MG2), "x-league-admin": KL })).role !== "admin", "club league: demoted manager's grant stops working at once");
  const KL2 = (await pj(`/api/org/${LAKE}/league/${cl.code}/console`, {}, oa(OWN))).adminSecret;
  ok(KL2 && KL2 !== KL && (await lget(cl.code, { ...oa(OWN), "x-league-admin": KL2 })).role === "admin", "club league: the owner reopens it with the new credential"); // CTX9: presented by its own account
  // private league created by a staff member: accounts-governed; the club has no lane
  const pl = await pj("/api/league/create", { name: "Owner's Friday", creatorName: "Olive", owner: { kind: "facility", facilityId: LAKE } }, oa(OWN));
  const pls = await lget(pl.code, oa(OWN));
  ok(pls.commishMode === "accounts" && (await pj(`/api/org/${LAKE}/league/${pl.code}/console`, {}, oa(OWN))).error === "private-event", "private league: accounts-governed; the club console refuses it");
}

console.log(`\nCOMMISH multiple commissioners: ${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
