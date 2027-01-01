// R-SHARED-2 — Ryder Cup roster entry is commissioner-only, by invite (owner decision). Drives the REAL
// worker bundle (miniflare) over HTTP + WebSocket:
//   * the commissioner gets/mints the Cup's reusable invite; only the commissioner's socket receives it
//   * P10-A2: a guest (non-account) self-join is refused 401 account-required; golfers self-join with a GS2 account
//   * a join with the valid invite adds the golfer (team unassigned) and binds their private token
//   * a join with no invite, a wrong invite, or a reset (revoked) invite is refused 403 with a clear message
//   * a non-commissioner cannot get/reset the invite or rosterAdd (403 "denied")
//   * the HTTP invite check: 200 valid, 403 missing/revoked; invite never appears in public state
//   * existing roster members keep working (claim + profile edit), and POST /api/cup/init is closed
// Run: node worker/cup_invite_test.mjs   (needs worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: new URL("../worker_bundle.mjs", import.meta.url).pathname, compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const B = "http://127.0.0.1:8787";
const H = { "content-type": "application/json", "cf-connecting-ip": "203.0.113.7" };
const get = (p) => mf.dispatchFetch(B + p, { headers: H });
const post = (p, b, h = {}) => mf.dispatchFetch(B + p, { method: "POST", headers: { ...H, ...h }, body: JSON.stringify(b) });
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(B + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => { const t0 = Date.now(); while (!(await f())) { if (Date.now() - t0 > ms) return false; await sleep(15); } return true; };
async function sock(code) {
  const r = await mf.dispatchFetch(`${B}/api/cup/${code}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)), last: (t) => msgs.filter((m) => m.type === t).pop() };
}
const state = async (code) => (await get(`/api/cup/${code}`)).json();

const cup = await (await post("/api/cup/create", { name: "Invite Cup" }, await creatorH())).json();
ok(cup.code && cup.adminToken, "cup created");
const C = cup.code, ADM = cup.adminToken;

// ---- commissioner creates the invite ----
const admin = await sock(C);
admin.send({ type: "inviteGet", token: ADM }); await sleep(150);
const inv1 = admin.last("invite")?.token;
ok(typeof inv1 === "string" && inv1.length >= 24, "commissioner inviteGet mints a reusable invite token");
admin.send({ type: "inviteGet", token: ADM }); await sleep(120);
ok(admin.last("invite")?.token === inv1, "inviteGet is stable (same link until reset)");
const pub = await state(C);
ok(!JSON.stringify(pub).includes(inv1), "the invite token never appears in public Cup state");

// ---- HTTP invite check ----
let r = await get(`/api/cup/${C}/invite?i=${inv1}`);
ok(r.status === 200 && (await r.json()).name === "Invite Cup", "GET invite check: valid -> 200 with the Cup name");
r = await get(`/api/cup/${C}/invite`);
ok(r.status === 403 && /invitation only/i.test((await r.json()).error), "GET invite check: missing invite -> 403 'by invitation only'");
r = await get(`/api/cup/${C}/invite?i=deadbeefdeadbeefdeadbeefdeadbeef`);
ok(r.status === 403 && /no longer valid/i.test((await r.json()).error), "GET invite check: wrong invite -> 403 'no longer valid'");

// ---- P10-A2: a guest can no longer add themselves; golfers self-join with a GS2 account ----
const g = await sock(C);
g.send({ type: "join", id: "guest01", name: "Walk Up", hcp: 12, invite: inv1 });
await until(() => g.last("joindenied"));
let d = g.last("joindenied");
ok(d && d.status === 401 && d.reason === "account-required", "P10-A2: a guest self-join (even with the valid invite) -> 401 account-required");
ok(!(await state(C)).roster.some((p) => p.id === "guest01") && !g.last("youare"), "the refused guest is not seated and gets no token");
const signup = async (u, n) => (await post("/api/account/signup", { username: u, password: "secret123", name: n })).json();
// Authenticated account join (POST /api/cup/<code>/account) — the self-join path.
const acctJoin = async (code, acct, body) => { const rr = await mf.dispatchFetch(`${B}/api/cup/${code}/account`, { method: "POST", headers: { ...H, "x-account-id": acct.accountId, "x-account-secret": acct.secret }, body: JSON.stringify({ action: "join", ...body }) }); return { status: rr.status, j: await rr.json().catch(() => ({})) }; };

// ---- join without / with a bad invite -> 403 (now with an account) ----
const walk = await signup("walkup", "Walk Up");
const WID = "acct_" + walk.accountId;
let aj = await acctJoin(C, walk, { name: "Walk Up", hcp: 12 });
ok(aj.status === 403 && /invitation only/i.test(aj.j.error), "join with NO invite -> 403 'by invitation only'");
aj = await acctJoin(C, walk, { name: "Walk Up", hcp: 12, invite: "notthetoken123456" });
ok(aj.status === 403 && /no longer valid/i.test(aj.j.error), "join with a WRONG invite -> 403 'no longer valid'");
ok(!(await state(C)).roster.some((p) => p.id === WID), "refused golfer is not on the roster");
ok(!aj.j.token, "refused golfer is never issued a scoring token");

// ---- join with the valid invite succeeds ----
aj = await acctJoin(C, walk, { name: "Walk Up", hcp: 12, invite: inv1 });
let st = await state(C);
const wu = st.roster.find((p) => p.id === WID);
ok(aj.status === 200 && wu && wu.name === "Walk Up" && wu.hcp === 12 && wu.team === null, "join with the valid invite adds the golfer (unassigned team, own handicap)");
const tokG = aj.j.token;
ok(!!tokG && aj.j.id === WID, "the invited golfer is bound their private token");
// Workstream B roster security: an account seat joins through the AUTHENTICATED route (the socket path
// refuses "acct_…" ids — a public/predictable id is not proof of the account).
const acctA = await signup("acctgolfer", "Account Golfer");
const acctJ = await sock(C);
acctJ.send({ type: "join", id: "acct_" + acctA.accountId, name: "Account Golfer", hcp: 5, invite: inv1 }); await sleep(150);
ok(acctJ.last("joindenied")?.reason === "account-auth" && !(await state(C)).roster.some((p) => p.id === "acct_" + acctA.accountId), "an unauthenticated socket join under an account id is refused");
r = await mf.dispatchFetch(`${B}/api/cup/${C}/account`, { method: "POST", headers: { ...H, "x-account-id": acctA.accountId, "x-account-secret": acctA.secret }, body: JSON.stringify({ action: "join", name: "Account Golfer", hcp: 5, invite: inv1 }) });
ok(r.status === 200 && (await state(C)).roster.some((p) => p.id === "acct_" + acctA.accountId), "a signed-in golfer joins under their account id with the invite (authenticated)");

// ---- non-commissioner cannot create/reset invites or add ----
g.send({ type: "inviteGet", ptoken: tokG }); await sleep(120);
d = g.last("denied");
ok(d && d.status === 403 && d.action === "inviteGet" && /commissioner/i.test(d.error), "non-commissioner inviteGet -> 403 denied");
ok(!g.last("invite"), "non-commissioner never receives the invite token");
g.send({ type: "inviteReset", token: "WRONGTOKEN" }); await sleep(120);
ok(g.last("denied")?.action === "inviteReset", "non-commissioner inviteReset -> 403 denied");
r = await get(`/api/cup/${C}/invite?i=${inv1}`);
ok(r.status === 200, "a refused reset did not revoke the invite");
g.send({ type: "rosterAdd", ptoken: tokG, players: [{ name: "Sneaky Add", hcp: 1 }] }); await sleep(120);
ok(g.last("denied")?.action === "rosterAdd", "non-commissioner rosterAdd -> 403 denied");
ok(!(await state(C)).roster.some((p) => p.name === "Sneaky Add"), "non-commissioner rosterAdd added no one");

// ---- commissioner adds directly (in-app route) + joins themselves without an invite ----
const pal = await signup("pickedpal", "Picked Pal");
admin.send({ type: "rosterAdd", token: ADM, players: [{ name: "Picked Pal", acctId: pal.accountId, hcp: 8, team: "B" }] }); await sleep(200);
st = await state(C);
ok(st.roster.some((p) => p.id === "acct_" + pal.accountId && p.team === "B"), "commissioner rosterAdd (in-app) adds with a pre-assigned team");
admin.send({ type: "join", token: ADM, id: "commish1", name: "Commish", hcp: 3 }); await sleep(150);
ok((await state(C)).roster.some((p) => p.id === "commish1"), "the commissioner can add themselves to play without an invite");

// ---- reset revokes the old invite ----
admin.send({ type: "inviteReset", token: ADM }); await sleep(150);
const inv2 = admin.last("invite")?.token;
ok(inv2 && inv2 !== inv1, "inviteReset issues a new invite token");
r = await get(`/api/cup/${C}/invite?i=${inv1}`);
ok(r.status === 403, "GET invite check: revoked invite -> 403");
const late = await sock(C);
late.send({ type: "join", id: "late01", name: "Late Comer", invite: inv2 });
await until(() => late.last("joindenied"));
ok(late.last("joindenied")?.reason === "account-required" && !(await state(C)).roster.some((p) => p.id === "late01"), "P10-A2: a guest still cannot self-join with the new invite (account required)");
const lateA = await signup("latecomer", "Late Comer");
aj = await acctJoin(C, lateA, { name: "Late Comer", invite: inv1 });
ok(aj.status === 403 && /no longer valid/i.test(aj.j.error), "join with a REVOKED invite -> 403");
ok(!(await state(C)).roster.some((p) => p.id === "acct_" + lateA.accountId), "revoked-invite golfer not added");
aj = await acctJoin(C, lateA, { name: "Late Comer", invite: inv2 });
ok(aj.status === 200 && (await state(C)).roster.some((p) => p.id === "acct_" + lateA.accountId), "the new invite works");

// ---- existing members keep working ----
const back = await sock(C);
back.send({ type: "join", id: WID, name: "Walk Up Jr", hcp: 10, ptoken: tokG });
await until(async () => (await state(C)).roster.find((p) => p.id === WID)?.name === "Walk Up Jr");
const wu2 = (await state(C)).roster.find((p) => p.id === WID);
ok(wu2 && wu2.name === "Walk Up Jr" && wu2.hcp === 10, "an existing member edits their own name/hcp without an invite");
const fresh = await sock(C);
fresh.send({ type: "claim", id: "acct_" + pal.accountId }); await sleep(150);
ok(!fresh.last("youare") && fresh.last("claimdenied")?.reason === "account-auth", "a bare socket claim of an account seat is refused (id is not proof)");
r = await mf.dispatchFetch(`${B}/api/cup/${C}/account`, { method: "POST", headers: { ...H, "x-account-id": pal.accountId, "x-account-secret": pal.secret }, body: JSON.stringify({ action: "claim" }) });
const palBind = await r.json();
ok(r.status === 200 && palBind.id === "acct_" + pal.accountId && !!palBind.token, "a commissioner-added golfer claims their seat on first open, signed in (no invite needed)");

// ---- public /init is closed ----
r = await post("/api/cup/init", { code: "INIT", adminToken: "x", roster: [{ id: "z", name: "Z", hcp: 0, team: null }] });
ok(r.status !== 200 || !(await (await get("/api/cup/INIT")).text()).includes('"Z"'), "a forwarded POST /api/cup/init cannot create a Cup with a preset roster");

for (const s of [admin, g, acctJ, late, back, fresh]) { try { s.ws.close(); } catch {} }
await mf.dispose();
console.log(`Cup invite: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
