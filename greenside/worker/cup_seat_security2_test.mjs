// Integrity 2 — Ryder Cup invitation / seat security verification (real worker bundle, miniflare, HTTP + WebSocket,
// real accounts). Complements cup_roster_security_test.mjs with:
//   revocation (removed golfer), concurrent claims (one recovery code, one new seat id), lost-device recovery
//   (guest code rotates; account seat rotation by the commissioner + sign-in recovery), guest recovery-code expiry +
//   single use, commissioner-only issuance, existing participants keep access after an invite reset, finalized-Cup
//   restrictions, and that the shared invite never authorizes taking over an existing (or retired) seat.
// Run: node worker/cup_seat_security2_test.mjs   (needs worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mk = (bindings = {}) => new Miniflare({ modules: true, scriptPath: new URL("../worker_bundle.mjs", import.meta.url).pathname, compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", ...bindings },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const B = "http://127.0.0.1:8787";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 15)); } return !!(await fn()); };
let ipn = 30;
function api(mf) {
  const H = () => ({ "content-type": "application/json", "cf-connecting-ip": `203.0.113.${ipn++ % 250}` });
  const get = (p) => mf.dispatchFetch(B + p, { headers: H() });
  const post = (p, b, h = {}) => mf.dispatchFetch(B + p, { method: "POST", headers: { ...H(), ...h }, body: JSON.stringify(b) });
  // P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
  const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(B + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
  async function sock(code) {
    const r = await mf.dispatchFetch(`${B}/api/cup/${code}`, { headers: { Upgrade: "websocket" } });
    const ws = r.webSocket; ws.accept(); const msgs = [];
    ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
    return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)), last: (t) => msgs.filter((m) => m.type === t).pop(), all: (t) => msgs.filter((m) => m.type === t), close: () => { try { ws.close(); } catch {} } };
  }
  const state = async (code) => (await get(`/api/cup/${code}`)).json();
  const signup = async (u, n) => (await post("/api/account/signup", { username: u, password: "secret123", name: n })).json();
  const auth = (a) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret });
  const newCup = async (name) => (await post("/api/cup/create", { name, course: { name: "C", holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })) } }, await creatorH())).json();
  return { get, post, sock, state, signup, auth, newCup };
}

const mf = mk(); await mf.ready;
const { post, sock, state, signup, auth, newCup } = api(mf);
const cup = await newCup("Seat Cup"); const C = cup.code, ADM = cup.adminToken;
const admin = await sock(C);
admin.send({ type: "inviteGet", token: ADM }); await sleep(150);
const INV = admin.last("invite")?.token;
ok(!!INV, "setup: invite");

// Guests join with the invite.
let curInv = INV;
const join = async (id, name, nonce) => { const s = await sock(C); s.send({ type: "join", id, name, hcp: 10, invite: curInv, nonce }); await sleep(180); return { s, tok: s.last("youare")?.token }; };
const ann = await join("gst_ann", "Ann", "nonce_ann_0123456789abcd");
const ben = await join("gst_ben", "Ben", "nonce_ben_0123456789abcd");
ok(ann.tok && ben.tok, "setup: two guest seats bound");

// ---- invite reset: existing participants keep access; the old invite is dead ----
admin.send({ type: "inviteReset", token: ADM }); await sleep(150);
const INV2 = admin.last("invite")?.token; curInv = INV2;
ok(INV2 && INV2 !== INV, "invite reset mints a new invite");
const late = await sock(C); late.send({ type: "join", id: "gst_late", name: "Late", invite: INV }); await sleep(150);
ok(!late.last("youare") && late.last("joindenied")?.status === 403, "the old invite no longer creates seats");
admin.send({ type: "teamMode", token: ADM, mode: "assign" });
admin.send({ type: "rosterUpdate", token: ADM, id: "gst_ann", team: "A" }); admin.send({ type: "rosterUpdate", token: ADM, id: "gst_ben", team: "B" });
admin.send({ type: "sessionAdd", token: ADM, name: "Singles", format: "singles" }); await sleep(200);
const sess = (await state(C)).sessions[0].id;
admin.send({ type: "matchAdd", token: ADM, sessionId: sess, sideA: ["gst_ann"], sideB: ["gst_ben"] }); await sleep(200);
const mt = (await state(C)).matches[0].id;
const score = async (s, tok, slot, hole, value, reqId) => { s.send({ type: "score", ptoken: tok, matchId: mt, slot, hole, value, reqId }); await sleep(150); return s.msgs.filter((m) => m.type === "ack" && m.reqId === reqId).pop(); };
ok((await score(ann.s, ann.tok, "gst_ann", 0, 4, "r1"))?.ok !== false && (await state(C)).matches[0].scores.gst_ann?.[0] === 4, "after the invite reset Ann still scores with her existing credential");
ok((await score(ben.s, ben.tok, "gst_ben", 0, 5, "r2"))?.ok !== false, "…and so does Ben");

// ---- the shared invite never authorizes taking over an existing seat ----
const thief = await sock(C);
thief.send({ type: "join", id: "gst_ann", name: "Ann", hcp: 0, invite: INV2 }); await sleep(150);
thief.send({ type: "claim", id: "gst_ann" }); await sleep(120);
thief.send({ type: "join", id: "gst_ann", name: "Ann", invite: INV2, nonce: "nonce_wrong_0123456789ab" }); await sleep(150);
ok(!thief.last("youare") && (await state(C)).roster.find((p) => p.id === "gst_ann").hcp === 10, "invite + existing id: no credential, no profile change");
ok((await score(thief, "not-a-token", "gst_ann", 1, 2, "r3"))?.ok === false, "…and no scoring");

// ---- concurrent claims of one recovery code ----
admin.send({ type: "seatCode", token: ADM, id: "gst_ann" }); await sleep(150);
const codeA = admin.last("seatCode")?.code;
const devs = await Promise.all([1, 2, 3, 4].map(() => sock(C)));
devs.forEach((d) => d.send({ type: "claim", id: "gst_ann", seatCode: codeA }));
await sleep(400);
const winners = devs.filter((d) => d.last("youare"));
ok(winners.length === 1, `four devices redeem one recovery code at once: exactly one gets the seat (${winners.length})`);
const annNew = winners[0]?.last("youare")?.token;
ok(annNew && annNew !== ann.tok, "the winner's credential is rotated");
ok((await score(ann.s, ann.tok, "gst_ann", 2, 4, "r4"))?.ok === false, "lost-device recovery: the old device can no longer score");
ok((await score(winners[0], annNew, "gst_ann", 2, 4, "r5"))?.ok !== false, "the recovered device scores");
devs.filter((d) => d !== winners[0]).forEach((d) => d.close());

// ---- concurrent joins of ONE new guest id ----
const racers = await Promise.all([1, 2, 3].map(() => sock(C)));
racers.forEach((r, i) => r.send({ type: "join", id: "gst_race", name: "Racer " + i, invite: INV2, nonce: "nonce_race_" + i + "_0123456789ab" }));
await sleep(400);
ok(racers.filter((r) => r.last("youare")).length === 1 && (await state(C)).roster.filter((p) => p.id === "gst_race").length === 1, "three devices joining the same new seat id at once: one seat, one credential");
racers.forEach((r) => r.close());

// ---- commissioner-only issuance (captain / player / anonymous can't) ----
admin.send({ type: "setCaptain", token: ADM, side: "A", id: "gst_ann" }); await sleep(120);
winners[0].send({ type: "seatCode", ptoken: annNew, id: "gst_ben" }); await sleep(120);
ok(winners[0].last("denied")?.action === "seatCode" && !winners[0].last("seatCode"), "a captain can't mint a recovery code");
winners[0].send({ type: "seatCode", token: "wrong-admin-token", id: "gst_ben" }); await sleep(120);
ok(!winners[0].last("seatCode"), "a wrong commissioner token can't either");

// ---- revocation: a removed golfer's credential stops; their id can't be re-created through the invite ----
const cara = await join("gst_cara", "Cara", "nonce_cara_0123456789abc");
ok(!!cara.tok, "setup: Cara joins with the current invite");
admin.send({ type: "rosterUpdate", token: ADM, id: "gst_cara", team: "A" }); await sleep(100);
admin.send({ type: "sessionAdd", token: ADM, name: "Four-ball", format: "fourball" }); await sleep(150);
const sess2 = (await state(C)).sessions.find((x) => x.name === "Four-ball").id;
admin.send({ type: "matchAdd", token: ADM, sessionId: sess2, sideA: ["gst_cara", "gst_race"], sideB: ["gst_ben"] }); await sleep(200);
admin.send({ type: "rosterRemove", token: ADM, id: "gst_cara" }); await sleep(150);
ok(!(await state(C)).roster.some((p) => p.id === "gst_cara"), "commissioner removes an unplayed golfer");
const mt2 = (await state(C)).matches.find((m) => m.sessionId === sess2).id;
cara.s.send({ type: "score", ptoken: cara.tok, matchId: mt2, slot: "gst_cara", hole: 0, value: 3, reqId: "rc" }); await sleep(150);
ok(cara.s.msgs.filter((m) => m.type === "ack" && m.reqId === "rc").pop()?.ok === false, "revoked: the removed golfer's credential can't score");
const squat = await sock(C); squat.send({ type: "join", id: "gst_cara", name: "Not Cara", invite: INV2 }); await sleep(150);
ok(!squat.last("youare") && squat.last("joindenied")?.reason === "seat-retired" && !(await state(C)).roster.some((p) => p.id === "gst_cara"), "the invite can't re-create a removed golfer's seat and inherit their match slot");
admin.send({ type: "join", token: ADM, id: "gst_cara", name: "Cara", hcp: 9 }); await sleep(150);
ok((await state(C)).roster.some((p) => p.id === "gst_cara"), "the commissioner can restore that seat deliberately");

// ---- account seat: sign-in recovery, commissioner rotation, other accounts refused ----
const vic = await signup("cupsec2_vic", "Vic"); const oth = await signup("cupsec2_oth", "Oth");
let r = await (await post(`/api/cup/${C}/account`, { action: "join", name: "Vic", invite: INV2 }, auth(vic))).json();
const VID = "acct_" + vic.accountId; const vTok = r.token;
ok(r.ok && r.id === VID && vTok, "account golfer joins through the authenticated route");
r = await (await post(`/api/cup/${C}/account`, { action: "claim" }, auth(vic))).json();
ok(r.ok && r.token === vTok, "account sign-in on a second device recovers the seat");
r = await (await post(`/api/cup/${C}/account`, { action: "claim", acctId: vic.accountId }, auth(oth))).json();
ok(!r.ok || r.id !== VID, "another account can't recover Vic's seat (body acctId ignored)");
const spy = await sock(C); spy.send({ type: "seatRotate", ptoken: vTok, id: VID }); await sleep(120);
ok(spy.last("denied")?.action === "seatRotate", "only the commissioner can rotate a seat");
admin.send({ type: "seatRotate", token: ADM, id: "gst_ben" }); await until(() => admin.last("seatRotated")?.id === "gst_ben");
ok(admin.last("seatRotated")?.kind === "guest" && /^[0-9a-f]{32}$/.test(admin.last("seatRotated")?.code || "") && !admin.msgs.some((m) => m.type === "youare" && m.id === "gst_ben"), "WS-B: seatRotate on a guest seat returns a fresh one-time recovery code (never the credential)");
admin.send({ type: "seatRotate", token: ADM, id: VID, reqId: "rot" }); await until(() => admin.last("seatRotated")?.reqId === "rot");
ok(admin.last("seatRotated")?.id === VID && !admin.msgs.some((m) => m.type === "youare" && m.id === VID), "commissioner rotates Vic's seat (lost phone); the commissioner never sees the credential");
r = await (await post(`/api/cup/${C}/account`, { action: "claim" }, auth(vic))).json();
ok(r.ok && r.token && r.token !== vTok, "Vic signs in on the new phone and receives the NEW credential");
const oldV = await sock(C); oldV.send({ type: "join", id: VID, name: "Vic renamed", ptoken: vTok }); await sleep(150);
ok((await state(C)).roster.find((p) => p.id === VID).name === "Vic", "the lost phone's old credential no longer acts for the seat");

// ---- finalized Cup ----
admin.send({ type: "cupFinalize", token: ADM, reason: "Weekend over" }); await sleep(200);
ok(!!(await state(C)).finalizedAt, "setup: Cup finalized");
const lateJ = await sock(C); lateJ.send({ type: "join", id: "gst_after", name: "After", invite: INV2 }); await sleep(150);
ok(!lateJ.last("youare") && lateJ.last("joindenied")?.reason === "finalized", "a finalized Cup accepts no new seats via the invite");
r = await (await post(`/api/cup/${C}/account`, { action: "join", name: "Oth", invite: INV2 }, auth(oth))).json();
ok(!r.ok && r.status !== 200, "…nor through the account route");
ok((await score(winners[0], annNew, "gst_ann", 3, 4, "rf"))?.reason === "finalized", "players can't change scores after finalize");
// WS-B (owner rule): a finalized Cup takes no claims and issues no recovery codes — the board stays readable.
const codeB = admin.last("seatRotated")?.code;
admin.send({ type: "seatCode", token: ADM, id: "gst_ben", reqId: "fin-sc" }); await sleep(150);
ok(admin.last("denied")?.action === "seatCode" && admin.last("seatCode")?.code !== codeB, "a finalized Cup issues no recovery codes");
const benNew = await sock(C); benNew.send({ type: "claim", id: "gst_ben", seatCode: codeB }); await sleep(150);
ok(!benNew.last("youare") && benNew.last("claimdenied")?.reason === "finalized", "a finalized Cup refuses seat claims, even with a valid recovery code");
await mf.dispose();

// ---- recovery-code expiry (lifetime shortened through the test seam; production lifetime 72 h) ----
const mf2 = mk({ CUP_SEAT_TTL_MS: "300" }); await mf2.ready;
const A2 = api(mf2);
const cup2 = await A2.newCup("Expiry Cup"); const adm2 = await A2.sock(cup2.code);
adm2.send({ type: "inviteGet", token: cup2.adminToken }); await sleep(150);
const inv3 = adm2.last("invite").token;
const g = await A2.sock(cup2.code); g.send({ type: "join", id: "gst_exp", name: "Exp", invite: inv3 }); await sleep(150);
adm2.send({ type: "seatCode", token: cup2.adminToken, id: "gst_exp" }); await sleep(120);
const oldCode = adm2.last("seatCode").code;
await sleep(500);
const d1 = await A2.sock(cup2.code); d1.send({ type: "claim", id: "gst_exp", seatCode: oldCode }); await sleep(150);
ok(!d1.last("youare") && d1.last("claimdenied")?.reason === "seat-code-expired" && /expired/.test(d1.last("claimdenied")?.error || ""), "an expired recovery code is refused with a clear message");
d1.send({ type: "claim", id: "gst_exp", seatCode: oldCode }); await sleep(120);
ok(d1.last("claimdenied")?.reason === "bad-seat-code", "…and is deleted (single use even when expired)");
adm2.send({ type: "seatCode", token: cup2.adminToken, id: "gst_exp" }); await sleep(120);
const fresh = adm2.last("seatCode").code;
d1.send({ type: "claim", id: "gst_exp", seatCode: fresh }); await sleep(150);
ok(!!d1.last("youare"), "a freshly issued code works within its lifetime");
await mf2.dispose();

console.log(`Cup seat security 2: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
