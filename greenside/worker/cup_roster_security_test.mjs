// Workstream B — Ryder Cup ROSTER SECURITY, adversarial. Drives the REAL worker bundle (miniflare) over
// HTTP + WebSocket with real accounts:
//   1. account seats bind ONLY with verified account auth (id + secret); a predictable "acct_<id>" proves
//      nothing over the socket (claim / join / squat), a wrong secret or another account is refused
//   2. the same verified account re-binds on a second device (same credential); another device can't
//   3. account references in rosterAdd are validated (unknown / malformed accounts refused per row)
//   4. guest join (P10-A2: a guest can no longer seat themselves — 401 account-required; the commissioner seats
//      the walk-up guest on the guest's device): credential bound only after persistence; a lost "youare" is retried idempotently
//      with the private join nonce; a bare id claim is refused; commissioner recovery code is one-time,
//      rotates the credential and cuts off the old device; account seats can't get a recovery code
//   5. rosterAdd: per-row outcomes for a partial batch; duplicate retry (same reqId) adds nobody twice;
//      reply only after persistence; >24 rows reported, not silently dropped
//   6. locks preserved: draft on the clock, played golfer can't switch team or be removed, pairings
//      validated, finalized Cup locks players out and audits commissioner corrections (reason required)
//   7. the commissioner's socket never receives a player credential
// Run: node worker/cup_roster_security_test.mjs   (needs worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: new URL("../worker_bundle.mjs", import.meta.url).pathname, compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const B = "http://127.0.0.1:8787";
let ipn = 10; const H = () => ({ "content-type": "application/json", "cf-connecting-ip": `203.0.113.${ipn++ % 250}` });
const get = (p) => mf.dispatchFetch(B + p, { headers: H() });
const post = (p, b, h = {}) => mf.dispatchFetch(B + p, { method: "POST", headers: { ...H(), ...h }, body: JSON.stringify(b) });
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(B + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => { const t0 = Date.now(); while (!(await f())) { if (Date.now() - t0 > ms) return false; await sleep(15); } return true; };
async function sock(code) {
  const r = await mf.dispatchFetch(`${B}/api/cup/${code}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)), last: (t) => msgs.filter((m) => m.type === t).pop(), all: (t) => msgs.filter((m) => m.type === t) };
}
const state = async (code) => (await get(`/api/cup/${code}`)).json();
const signup = async (u, n) => (await post("/api/account/signup", { username: u, password: "secret123", name: n })).json();
const auth = (a) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret });
const acctCall = (code, a, body, hdr) => post(`/api/cup/${code}/account`, body, hdr || (a ? auth(a) : {}));

const cup = await (await post("/api/cup/create", { name: "Security Cup", course: { name: "C", holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })) } }, await creatorH())).json();
const C = cup.code, ADM = cup.adminToken;
const admin = await sock(C);
admin.send({ type: "inviteGet", token: ADM }); await sleep(150);
const INV = admin.last("invite")?.token;
ok(!!INV, "setup: invite minted");

const vic = await signup("victimgolfer", "Victor Victim");
const att = await signup("attackergolf", "Atticus Attacker");
ok(vic.ok && att.ok, "setup: two real accounts");
const VID = "acct_" + vic.accountId;

// ---------- 3. account references validated ----------
admin.send({ type: "rosterAdd", token: ADM, reqId: "add-1", players: [
  { name: "Victor Victim", acctId: vic.accountId, hcp: 9, team: "A" },
  { name: "Ghost Account", acctId: "a_doesnotexist01", hcp: 3 },
  { name: "Bad Ref", acctId: "../../evil", hcp: 3 },
  { name: "", hcp: 3 },
  { name: "Gina Guest", hcp: 14, team: "B" },
] }); await sleep(300);
let ra = admin.last("rosterAdded");
ok(ra && ra.added === 2 && ra.skipped === 3, "partial batch: 2 added, 3 skipped (" + JSON.stringify(ra && [ra.added, ra.skipped]) + ")");
const st0 = ra?.results?.map((x) => x.status).join(",");
ok(st0 === "added,unknown-account,invalid-account,invalid,added", "per-row outcomes: added / unknown-account / invalid-account / invalid / added (" + st0 + ")");
let s = await state(C);
ok(s.roster.some((p) => p.id === VID) && !s.roster.some((p) => p.name === "Ghost Account" || p.name === "Bad Ref"), "only the verified account + guest landed on the roster");
ok(!admin.last("youare"), "commissioner socket never receives a player credential from rosterAdd");

// ---------- 5. duplicate retry idempotent ----------
const before = (await state(C)).roster.length;
admin.send({ type: "rosterAdd", token: ADM, reqId: "add-1", players: [{ name: "Victor Victim", acctId: vic.accountId }, { name: "Gina Guest" }, { name: "Brand New" }] }); await sleep(250);
ra = admin.last("rosterAdded");
ok(ra.duplicate === true && ra.added === 2 && (await state(C)).roster.length === before, "retry with the same reqId: original outcome replayed, nobody added twice");
admin.send({ type: "rosterAdd", token: ADM, reqId: "add-2", players: [{ name: "Gina Guest" }, { name: "Victor Victim", acctId: vic.accountId }] }); await sleep(250);
ra = admin.last("rosterAdded");
ok(ra.added === 0 && ra.results.every((x) => x.status === "duplicate"), "re-adding existing golfers (new reqId) is a no-op with 'duplicate' outcomes");
admin.send({ type: "rosterAdd", token: ADM, reqId: "add-3", players: Array.from({ length: 26 }, (_, i) => ({ name: `Bulk ${i}` })) }); await sleep(300);
ra = admin.last("rosterAdded");
ok(ra.added === 24 && ra.results.filter((x) => x.status === "over-limit").length === 2, "a 26-row batch: 24 added, 2 reported over-limit (not silently dropped)");
const persisted = (await state(C)).roster.filter((p) => p.name.startsWith("Bulk ")).length;
ok(persisted === 24, "rosterAdded acknowledged only what was persisted (24 on the roster)");

// ---------- 1. account seat: ids are not proof ----------
const atkWs = await sock(C);
atkWs.send({ type: "claim", id: VID }); await sleep(150);
ok(!atkWs.last("youare") && atkWs.last("claimdenied")?.reason === "account-auth", "attacker: bare socket claim of a KNOWN account seat refused");
atkWs.send({ type: "join", id: VID, name: "Victor Victim", hcp: 0, invite: INV }); await sleep(150);
ok(!atkWs.last("youare") && atkWs.last("joindenied")?.reason === "account-auth", "attacker: socket join under the victim's account id (even WITH the invite) refused");
ok((await state(C)).roster.find((p) => p.id === VID).hcp === 9, "attacker could not change the victim's handicap");
atkWs.send({ type: "join", id: "acct_" + att.accountId + "x", name: "Squatter", invite: INV }); await sleep(150);
ok(atkWs.last("joindenied")?.reason === "account-auth" && !(await state(C)).roster.some((p) => p.name === "Squatter"), "squatting a not-yet-added acct_ id over the socket is refused");
let r = await acctCall(C, null, { action: "claim" }, { "x-account-id": vic.accountId, "x-account-secret": "wrong-secret-000000000000" });
ok(r.status === 401, "HTTP claim with the victim's id but a WRONG secret -> 401");
r = await acctCall(C, null, { action: "claim" }, { "x-account-id": vic.accountId });
ok(r.status === 401, "HTTP claim with the victim's id and NO secret -> 401");
r = await acctCall(C, att, { action: "claim", acctId: vic.accountId, id: VID });
ok(r.status === 404 && (await r.json()).error === "not-on-roster", "attacker's own valid account cannot claim the victim's seat (body acctId/id ignored)");
r = await post(`/api/cup/${C}/acct`, { acctId: vic.accountId, action: "claim" });
ok(r.status !== 200, "public POST to the internal /acct handler is refused");

// ---------- 2. verified account binds, then a second device of the SAME account ----------
r = await acctCall(C, vic, { action: "claim" });
const v1 = await r.json();
ok(r.status === 200 && v1.id === VID && typeof v1.token === "string" && v1.token.length >= 32, "victim (verified) binds their seat");
r = await acctCall(C, vic, { action: "claim" });
const v2 = await r.json();
ok(v2.token === v1.token, "same verified account on a second device gets the same seat credential");
r = await acctCall(C, att, { action: "claim" });
ok(r.status === 404, "another account still cannot claim (not on roster)");
const tokOk = await sock(C);
tokOk.send({ type: "join", id: VID, name: "Victor V.", hcp: 8, ptoken: v1.token }); await sleep(150);
ok((await state(C)).roster.find((p) => p.id === VID).hcp === 8, "the verified seat holder edits their own handicap over the socket (token-proven)");
// attacker joins on their own with the invite via the authenticated route: their own seat only
r = await acctCall(C, att, { action: "join", name: "Atticus", hcp: 20, invite: INV });
const a1 = await r.json();
ok(r.status === 200 && a1.id === "acct_" + att.accountId && a1.token !== v1.token, "attacker can only ever obtain THEIR OWN account seat");
r = await acctCall(C, (await signup("noinvite01", "No Invite")), { action: "join", name: "No Invite" });
ok(r.status === 403, "account join without the invite -> 403");

// ---------- 4. guest join / retry / recovery ----------
const g1 = await sock(C);
const NONCE = "n0nce_" + "abcdef0123456789abcdef";
g1.send({ type: "join", id: "gst_walkup1", name: "Walk Up", hcp: 18, invite: INV, nonce: NONCE });
await until(() => g1.last("joindenied"));
ok(g1.last("joindenied")?.status === 401 && g1.last("joindenied")?.reason === "account-required" && !g1.last("youare") && !(await state(C)).roster.some((p) => p.id === "gst_walkup1"), "P10-A2: a guest self-join with the invite is refused 401 account-required (no seat, no credential)");
// The commissioner seats the walk-up guest on the guest's own device (admin token on that socket).
g1.send({ type: "join", token: ADM, id: "gst_walkup1", name: "Walk Up", hcp: 18, nonce: NONCE });
await until(() => g1.last("youare"));
const gTok = g1.last("youare")?.token;
ok(!!gTok && (await state(C)).roster.some((p) => p.id === "gst_walkup1"), "commissioner-seated guest: seat + credential (persisted before youare)");
const g1b = await sock(C); // the first youare was "lost" — retry the same join with the same nonce
g1b.send({ type: "join", id: "gst_walkup1", name: "Walk Up", hcp: 18, invite: INV, nonce: NONCE }); await sleep(150);
ok(g1b.last("youare")?.token === gTok, "duplicate join retry with the private nonce re-delivers the SAME credential (idempotent)");
g1b.send({ type: "claim", id: "gst_walkup1", nonce: NONCE }); await sleep(150);
ok(g1b.all("youare").length === 2, "claim with the private nonce also re-delivers");
const spy = await sock(C);
spy.send({ type: "claim", id: "gst_walkup1" }); await sleep(120);
spy.send({ type: "join", id: "gst_walkup1", name: "Walk Up", invite: INV }); await sleep(120);
spy.send({ type: "claim", id: "gst_walkup1", nonce: "wrongnonce_0000000000000" }); await sleep(120);
ok(!spy.last("youare"), "spy: bare claim, invite re-join and wrong-nonce claim all get nothing");
ok(spy.last("claimdenied")?.reason === "seat-bound", "spy is told the seat is bound (recovery via commissioner)");
const gina = (await state(C)).roster.find((p) => p.name === "Gina Guest");
spy.send({ type: "claim", id: gina.id }); await sleep(120);
ok(!spy.all("youare").length && spy.last("claimdenied")?.reason === "seat-code-required", "an UNBOUND commissioner-added guest seat can't be grabbed by id");
// commissioner recovery code
spy.send({ type: "seatCode", ptoken: gTok, id: gina.id }); await sleep(120);
ok(spy.last("denied")?.action === "seatCode" && !spy.last("seatCode"), "non-commissioner cannot mint a recovery code");
admin.send({ type: "seatCode", token: ADM, id: VID }); await sleep(120);
ok(admin.last("denied")?.action === "seatCode" && !admin.last("seatCode"), "no recovery code for account seats (they recover by signing in)");
admin.send({ type: "seatCode", token: ADM, id: "gst_walkup1", reqId: "sc1" }); await sleep(150);
const code1 = admin.last("seatCode")?.code;
ok(typeof code1 === "string" && code1.length >= 24, "commissioner mints a one-time recovery code for a guest seat");
ok(!JSON.stringify(await state(C)).includes(code1), "recovery code never appears in public state");
const newDev = await sock(C);
newDev.send({ type: "claim", id: "gst_walkup1", seatCode: "nottherightcode00000000000000000" }); await sleep(120);
ok(!newDev.last("youare") && newDev.last("claimdenied")?.reason === "bad-seat-code", "wrong recovery code refused");
newDev.send({ type: "claim", id: "gst_walkup1", seatCode: code1 }); await sleep(150);
const gTok2 = newDev.last("youare")?.token;
ok(!!gTok2 && gTok2 !== gTok, "recovery code binds the new device with a ROTATED credential");
const again = await sock(C);
again.send({ type: "claim", id: "gst_walkup1", seatCode: code1 }); await sleep(120);
ok(!again.last("youare"), "recovery code is one-time");
again.send({ type: "claim", id: "gst_walkup1", nonce: NONCE }); await sleep(120);
ok(!again.last("youare"), "the old join nonce stops working after recovery");

// ---------- 6. locks: scoring + pairings + roster ----------
admin.send({ type: "sessionAdd", token: ADM, name: "Singles", format: "singles" }); await sleep(120);
s = await state(C); const sess = s.sessions[0].id;
admin.send({ type: "matchAdd", token: ADM, sessionId: sess, sideA: ["nope"], sideB: [VID] }); await sleep(120);
ok(admin.last("denied")?.action === "matchAdd" && (await state(C)).matches.length === 0, "pairing with a non-roster id refused");
admin.send({ type: "matchAdd", token: ADM, sessionId: sess, sideA: [VID], sideB: [VID] }); await sleep(120);
ok((await state(C)).matches.length === 0, "pairing a golfer against themselves refused");
admin.send({ type: "matchAdd", token: ADM, sessionId: sess, sideA: [VID], sideB: ["gst_walkup1"] }); await sleep(150);
s = await state(C); const M = s.matches[0].id;
ok(s.matches.length === 1, "valid pairing accepted");
const oldDev = await sock(C);
oldDev.send({ type: "score", matchId: M, slot: "gst_walkup1", hole: 0, value: 4, ptoken: gTok, reqId: "old1" }); await sleep(150);
ok(oldDev.last("ack")?.ok === false, "the lost (pre-recovery) device's credential can no longer score");
newDev.send({ type: "score", matchId: M, slot: "gst_walkup1", hole: 0, value: 4, ptoken: gTok2, reqId: "new1" }); await sleep(150);
ok(newDev.last("ack")?.ok === true, "the recovered device scores");
tokOk.send({ type: "score", matchId: M, slot: VID, hole: 0, value: 5, ptoken: v1.token, reqId: "v1" }); await sleep(150);
ok(tokOk.last("ack")?.ok === true, "the verified account golfer scores their own match");
admin.send({ type: "rosterRemove", token: ADM, id: VID }); await sleep(120);
ok((await state(C)).roster.some((p) => p.id === VID) && admin.last("denied")?.action === "rosterRemove", "a golfer with scores can't be removed (roster lock)");
admin.send({ type: "rosterUpdate", token: ADM, id: VID, team: "B" }); await sleep(120);
ok((await state(C)).roster.find((p) => p.id === VID).team === "A", "a golfer who has played can't switch teams");
// draft lock
const cup2 = await (await post("/api/cup/create", { name: "Draft Cup" }, await creatorH())).json();
const ad2 = await sock(cup2.code);
ad2.send({ type: "rosterAdd", token: cup2.adminToken, players: [{ name: "Cap A" }, { name: "Cap B" }, { name: "Pool One" }] }); await sleep(200);
let s2 = await state(cup2.code);
const [ca, cb, p1] = s2.roster.map((p) => p.id);
for (const m of [{ type: "teamMode", mode: "draft" }, { type: "setCaptain", team: "A", id: ca }, { type: "setCaptain", team: "B", id: cb }, { type: "draftStart" }]) { ad2.send({ ...m, token: cup2.adminToken }); await sleep(80); }
ad2.send({ type: "rosterUpdate", token: cup2.adminToken, id: p1, team: "A" }); await sleep(120);
ok((await state(cup2.code)).roster.find((p) => p.id === p1).team === null, "team moves are refused while the draft is on the clock");
ad2.send({ type: "rosterAdd", token: cup2.adminToken, players: [{ name: "Late One", team: "B" }] }); await sleep(150);
ok((await state(cup2.code)).roster.find((p) => p.name === "Late One").team === null, "a golfer added during a live draft goes to the pool");

// finalize: players locked out; commissioner corrections need a reason and are audited
admin.send({ type: "cupFinalize", token: ADM }); await sleep(150);
s = await state(C);
ok(!!s.finalizedAt, "commissioner finalizes the Cup");
tokOk.send({ type: "score", matchId: M, slot: VID, hole: 1, value: 4, ptoken: v1.token, reqId: "v2" }); await sleep(150);
ok(tokOk.last("ack")?.ok === false && tokOk.last("ack")?.reason === "finalized", "after finalize a player's score write is refused ('finalized')");
admin.send({ type: "score", matchId: M, slot: VID, hole: 0, value: 6, token: ADM, reqId: "c1" }); await sleep(150);
ok(admin.last("ack")?.reason === "reason-required", "a post-final correction without a reason is refused");
// CUP3 — CORRECTED: the correction used to be sent WITHOUT `basis` (an older client's wire). Since CUP3 a
// basis-less write to an already-scored cell is refused "upgrade-required"; the app's correction form now goes
// through the durable queue, which sends the match revision it saw.
admin.send({ type: "score", matchId: M, slot: VID, hole: 0, value: 6, token: ADM, reqId: "c2", reason: "Card check: 6 not 5", basis: (await state(C)).matches[0].rev || 0 }); await sleep(150);
s = await state(C);
ok(admin.last("ack")?.ok === true && s.matches[0].scores[VID][0] === 6, "commissioner correction with a reason is applied");
const au = (s.audit || []).filter((x) => x.matchId === M).pop();
ok(au && au.from === 5 && au.to === 6 && au.reason === "Card check: 6 not 5" && au.hole === 0, "the correction is in the public audit trail (from 5 to 6, reason)");
ok((s.audit || []).some((x) => x.slot === "finalize"), "finalize itself is audited");
const lateJoin = await sock(C);
lateJoin.send({ type: "join", id: "gst_late99", name: "Too Late", invite: INV }); await sleep(120);
ok(!!lateJoin.last("joindenied") && !(await state(C)).roster.some((p) => p.id === "gst_late99"), "a guest cannot self-join a finalized Cup (refused)");
r = await acctCall(C, (await signup("toolate01", "Too Late")), { action: "join", name: "Too Late", invite: INV });
ok(r.status === 409 && (await r.json()).reason === "finalized", "no new golfers join a finalized Cup (account join -> 409 finalized)");
admin.send({ type: "cupFinalize", token: ADM, reopen: true, reason: "Reopened for the playoff" }); await sleep(150);
ok(!(await state(C)).finalizedAt, "commissioner can reopen (audited)");
tokOk.send({ type: "cupFinalize", ptoken: v1.token }); await sleep(120);
ok(!(await state(C)).finalizedAt && tokOk.last("denied")?.action === "cupFinalize", "a player cannot finalize");

// ---------- 7. credentials never leak ----------
const pub = JSON.stringify(await state(C));
ok(![v1.token, gTok, gTok2, a1.token, INV, NONCE].some((t) => pub.includes(t)), "no credential, nonce or invite in public state");
ok(!admin.all("youare").length, "the commissioner socket never received any player credential");

for (const x of [admin, atkWs, tokOk, g1, g1b, spy, newDev, again, oldDev, ad2, lateJoin]) { try { x.ws.close(); } catch {} }
await mf.dispose();
console.log(`Cup roster security: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
