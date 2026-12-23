// WS-B — Ryder Cup commissioner seat workflow + security (real worker bundle, miniflare, HTTP + WebSocket, real
// accounts). Complements cup_roster_security_test / cup_seat_security2_test with the commissioner's seat tools:
//   seatList (commissioner-only status, never a secret) · seatRotate for guest seats (new one-time code shown once,
//   old code dead at once, lost device cut off at once) and account seats (sign-in recovery) · concurrent claims ·
//   revocation · retired seats · finalized-Cup lockdown (no claims / changes except audited corrections + reopen) ·
//   chat identity from the proven seat (never a client name) · one match per golfer per session · rosterAdd can't
//   lose a concurrent change · static proof: no name-based or predictable-id seat ownership in the Cup code.
// Run: node worker/cup_commish_security_test.mjs   (needs worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync, readdirSync } from "node:fs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: new URL("../worker_bundle.mjs", import.meta.url).pathname, compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const B = "http://127.0.0.1:8787";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 15)); } return !!(await fn()); };
let ipn = 40;
const H = () => ({ "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ipn++ % 250}` });
const get = (p) => mf.dispatchFetch(B + p, { headers: H() });
const post = (p, b, h = {}) => mf.dispatchFetch(B + p, { method: "POST", headers: { ...H(), ...h }, body: JSON.stringify(b) });
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(B + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
async function sock(code) {
  const r = await mf.dispatchFetch(`${B}/api/cup/${code}`, { headers: { Upgrade: "websocket" } });
  const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)), last: (t) => msgs.filter((m) => m.type === t).pop(), close: () => { try { ws.close(); } catch {} } };
}
const state = async (code) => (await get(`/api/cup/${code}`)).json();
const signup = async (u, n) => (await post("/api/account/signup", { username: u, password: "secret123", name: n })).json();
const auth = (a) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret });

const cup = await (await post("/api/cup/create", { name: "Commish Cup", course: { name: "C", holes: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })) } }, await creatorH())).json();
const C = cup.code, ADM = cup.adminToken;
const admin = await sock(C);
const A = (o) => admin.send({ ...o, token: ADM });
A({ type: "inviteGet" }); await sleep(150);
const INV = admin.last("invite")?.token;
// P10-A2: a guest can't seat themselves with the invite (401 account-required); the commissioner seats Ann on her device.
const annSelf = await sock(C); annSelf.send({ type: "join", id: "g_ann_7f3k2p9q", name: "Ann", hcp: 10, invite: INV });
await until(() => annSelf.last("joindenied"));
ok(annSelf.last("joindenied")?.reason === "account-required" && !annSelf.last("youare"), "P10-A2: a guest self-join with the invite is refused (account-required)");
annSelf.close();
const join = async (id, name, nonce) => { const s = await sock(C); s.send({ type: "join", token: ADM, id, name, hcp: 10, nonce }); await until(() => s.last("youare")); return { s, tok: s.last("youare")?.token }; };
const ann = await join("g_ann_7f3k2p9q", "Ann", "nonce_ann_abcdefghijklmnop");
ok(!!ann.tok, "setup: the commissioner seats Ann (guest seat bound on her device)");
A({ type: "rosterAdd", reqId: "seed", players: [{ name: "Gil Guest", hcp: 8, team: "B" }, { name: "Hal Guest", hcp: 12, team: "B" }, { name: "Ida Guest", hcp: 5, team: "A" }] }); await sleep(250);
let st = await state(C);
const GIL = st.roster.find((p) => p.name === "Gil Guest").id, HAL = st.roster.find((p) => p.name === "Hal Guest").id, IDA = st.roster.find((p) => p.name === "Ida Guest").id;
ok([GIL, HAL, IDA].every((x) => /^[a-z0-9]{14}$/.test(x)), "commissioner-added guest seat ids are 14-char CSPRNG ids");
A({ type: "rosterUpdate", id: "g_ann_7f3k2p9q", team: "A" });
A({ type: "sessionAdd", name: "Singles", format: "singles" }); await sleep(200);
st = await state(C); const S1 = st.sessions[0].id;
A({ type: "matchAdd", sessionId: S1, sideA: ["g_ann_7f3k2p9q"], sideB: [GIL] }); await sleep(150);
const M1 = (await state(C)).matches[0].id;
const score = async (s, tok, slot, hole, value, reqId, extra = {}) => { s.send({ type: "score", ptoken: tok, matchId: M1, slot, hole, value, reqId, ...extra }); await sleep(150); return s.msgs.filter((m) => m.type === "ack" && m.reqId === reqId).pop(); };

// ---------------- seatList: commissioner-only, status only, no secrets ----------------
A({ type: "seatList", reqId: "l1" }); await sleep(150);
let seats = admin.last("seats")?.seats || {};
ok(seats["g_ann_7f3k2p9q"]?.linked === true && seats[GIL]?.linked === false && seats[GIL]?.codeExpiresAt === null, "seatList: Ann linked, Gil (added from the app) not linked yet, no code pending");
ok(!JSON.stringify(admin.last("seats")).includes(ann.tok) && !/[0-9a-f]{32}/.test(JSON.stringify(admin.last("seats"))), "seatList carries no credential and no code");
ann.s.send({ type: "seatList", ptoken: ann.tok }); await sleep(120);
ok(ann.s.last("denied")?.action === "seatList" && !ann.s.last("seats"), "a player can't read the seat list");

// ---------------- commissioner-added guest: first link via seatRotate ----------------
const gilDev = await sock(C);
gilDev.send({ type: "claim", id: GIL }); await sleep(120);
ok(gilDev.last("claimdenied")?.reason === "seat-code-required", "an unlinked seat can't be claimed by id alone");
A({ type: "seatRotate", id: GIL, reqId: "g1" }); await until(() => admin.last("seatRotated")?.reqId === "g1");
const gRot = admin.last("seatRotated");
ok(gRot?.id === GIL && gRot.kind === "guest" && gRot.wasLinked === false && /^[0-9a-f]{32}$/.test(gRot.code) && gRot.expiresAt - Date.now() > 71 * 3600000 && gRot.expiresAt - Date.now() <= 72 * 3600000, "seatRotate (guest, never linked): a 32-hex one-time code that expires in 72 h");
ok(!gilDev.msgs.some((m) => m.type === "seatRotated") && !ann.s.msgs.some((m) => m.code === gRot.code), "the code goes to the commissioner's socket only");
ok(!JSON.stringify(await state(C)).includes(gRot.code), "the code is never in public state");
ok(ann.s.msgs.some((m) => m.type === "seatsChanged") && !ann.s.msgs.filter((m) => m.type === "seatsChanged").some((m) => Object.keys(m).length > 1), "seatsChanged nudge carries no data");
A({ type: "seatList" }); await sleep(120);
ok(admin.last("seats").seats[GIL].codeExpiresAt === gRot.expiresAt, "seatList shows a pending code + expiry (never the code)");
gilDev.send({ type: "claim", id: GIL, seatCode: gRot.code }); { const n0 = gilDev.msgs.length; await until(() => gilDev.msgs.slice(n0).some((m) => m.type === "youare" || m.type === "claimdenied")); }
const gilTok = gilDev.last("youare")?.token;
ok(!!gilTok, "Gil opens the seat link: seat bound to his phone");
const gilDev2 = await sock(C); gilDev2.send({ type: "claim", id: GIL, seatCode: gRot.code }); await sleep(150);
ok(!gilDev2.last("youare") && gilDev2.last("claimdenied")?.reason === "bad-seat-code", "single use: the same code can't be redeemed again");

// ---------------- guest lost device: rotate → old device cut off now, old code dead now ----------------
ok((await score(ann.s, ann.tok, "g_ann_7f3k2p9q", 0, 4, "a0"))?.ok === true, "setup: Ann scores from her phone");
A({ type: "seatRotate", id: "g_ann_7f3k2p9q", reqId: "r1" }); await until(() => admin.last("seatRotated")?.reqId === "r1");
const code1 = admin.last("seatRotated")?.code;
ok(admin.last("seatRotated")?.wasLinked === true && !!code1, "commissioner rotates Ann's seat (lost phone)");
// P0-CUP: the refusal for a rotated-out credential is now the specific "credential-revoked" (was the generic
// "not-authorized") so the golfer's queued op can say why and be recovered; the security outcome is unchanged.
ok((await score(ann.s, ann.tok, "g_ann_7f3k2p9q", 1, 4, "a1"))?.reason === "credential-revoked", "the lost phone is cut off IMMEDIATELY (before anyone redeems the code)");
ann.s.send({ type: "join", id: "g_ann_7f3k2p9q", name: "Ann", invite: INV, nonce: "nonce_ann_abcdefghijklmnop" }); await sleep(150);
ok(!ann.s.msgs.filter((m) => m.type === "youare").some((m) => m.token !== ann.tok), "…and its join nonce can't fetch the new credential");
A({ type: "seatRotate", id: "g_ann_7f3k2p9q", reqId: "r2" }); await until(() => admin.last("seatRotated")?.reqId === "r2");
const code2 = admin.last("seatRotated")?.code;
ok(code2 && code2 !== code1, "rotating again mints a different code");
const old = await sock(C); old.send({ type: "claim", id: "g_ann_7f3k2p9q", seatCode: code1 }); await sleep(150);
ok(!old.last("youare") && old.last("claimdenied")?.reason === "bad-seat-code", "the previous code is invalid the moment a new one is issued");
// concurrent claims of the fresh code: exactly one wins
const devs = await Promise.all([1, 2, 3, 4, 5].map(() => sock(C)));
devs.forEach((d) => d.send({ type: "claim", id: "g_ann_7f3k2p9q", seatCode: code2 }));
await until(() => devs.every((d) => d.last("youare") || d.last("claimdenied")));
const winners = devs.filter((d) => d.last("youare"));
ok(winners.length === 1, `five devices redeem one code at once: exactly one wins (${winners.length})`);
ok(devs.filter((d) => !d.last("youare")).every((d) => d.last("claimdenied")?.reason === "bad-seat-code"), "the four losers are refused");
const annTok2 = winners[0]?.last("youare")?.token;
ok((await score(winners[0], annTok2, "g_ann_7f3k2p9q", 1, 5, "a2"))?.ok === true, "Ann scores from the recovered phone");
ok((await score(ann.s, ann.tok, "g_ann_7f3k2p9q", 2, 3, "a3"))?.ok === false, "the lost phone still can't");
devs.filter((d) => d !== winners[0]).forEach((d) => d.close());

// ---------------- account seat: rotate (no code) + sign-in recovery ----------------
const vic = await signup("wsb_vic", "Vic"); const mal = await signup("wsb_mal", "Mal");
let r = await (await post(`/api/cup/${C}/account`, { action: "join", name: "Vic", invite: INV }, auth(vic))).json();
const VID = "acct_" + vic.accountId, vTok = r.token;
ok(r.ok && vTok, "setup: Vic joins as an account golfer");
A({ type: "seatRotate", id: VID, reqId: "v1" }); await until(() => admin.last("seatRotated")?.reqId === "v1");
ok(admin.last("seatRotated")?.kind === "account" && !admin.last("seatRotated").code && !admin.msgs.some((m) => m.token === vTok), "seatRotate (account): no code, and the commissioner never sees a credential");
r = await (await post(`/api/cup/${C}/account`, { action: "claim" }, auth(mal))).json();
ok(!r.ok, "another account can't pick up Vic's rotated seat");
r = await (await post(`/api/cup/${C}/account`, { action: "claim", acctId: vic.accountId }, { "x-account-id": vic.accountId, "x-account-secret": "wrong" })).json();
ok(!r.ok && !r.token, "Vic's id with a wrong secret gets nothing");
r = await (await post(`/api/cup/${C}/account`, { action: "claim" }, auth(vic))).json();
ok(r.ok && r.token && r.token !== vTok, "Vic signs in on the new phone and gets the NEW credential");

// ---------------- revocation + retired seat ----------------
A({ type: "sessionAdd", name: "Four-ball", format: "fourball" }); await sleep(150);
const S2 = (await state(C)).sessions.find((x) => x.name === "Four-ball").id;
A({ type: "rosterUpdate", id: IDA, team: "A" }); A({ type: "rosterUpdate", id: HAL, team: "B" }); await sleep(100);
A({ type: "seatRotate", id: HAL, reqId: "h1" }); await until(() => admin.last("seatRotated")?.reqId === "h1");
const halCode = admin.last("seatRotated")?.code;
const halDev = await sock(C); halDev.send({ type: "claim", id: HAL, seatCode: halCode }); await sleep(150);
const halTok = halDev.last("youare")?.token;
A({ type: "matchAdd", sessionId: S2, sideA: [IDA, "g_ann_7f3k2p9q"], sideB: [HAL, GIL] }); await sleep(150);
const M2 = (await state(C)).matches.find((m) => m.sessionId === S2).id;
A({ type: "seatRotate", id: HAL, reqId: "h2" }); await sleep(120);
const halPending = admin.last("seatRotated")?.code;
A({ type: "rosterRemove", id: HAL }); await sleep(150);
halDev.send({ type: "score", ptoken: halTok, matchId: M2, slot: HAL, hole: 0, value: 4, reqId: "hx" }); await sleep(150);
ok(halDev.msgs.filter((m) => m.type === "ack" && m.reqId === "hx").pop()?.ok === false, "revocation: a removed golfer's credential stops working");
A({ type: "seatRotate", id: HAL, reqId: "h3" }); await sleep(120);
ok(admin.last("denied")?.action === "seatRotate", "a retired seat can't be rotated");
const halNew = await sock(C); halNew.send({ type: "claim", id: HAL, seatCode: halPending }); await sleep(120);
ok(!halNew.last("youare"), "a code issued before removal is dead (retired seat)");
halNew.send({ type: "join", id: HAL, name: "Hal Again", invite: INV }); await sleep(150);
ok(halNew.last("joindenied")?.reason === "seat-retired" && !halNew.last("youare"), "the invite can't re-create the retired seat and inherit its match slot");

// ---------------- one match per golfer per session ----------------
A({ type: "rosterUpdate", id: VID, team: "B" }); await sleep(100);
A({ type: "matchAdd", sessionId: S1, sideA: ["g_ann_7f3k2p9q"], sideB: [VID] }); await sleep(150);
ok(admin.last("denied")?.action === "matchAdd" && /already has a match/.test(admin.last("denied").error) && (await state(C)).matches.filter((m) => m.sessionId === S1).length === 1, "a golfer can't be paired twice in one session");

// ---------------- chat identity ----------------
const spect = await sock(C); spect.send({ type: "chat", name: "Ann", text: "I'm Ann, honest" }); await sleep(150);
ok(spect.last("denied")?.action === "chat" && !(await state(C)).chat?.some((m) => /honest/.test(m.text)), "a spectator can't post (and can't post as Ann)");
winners[0].send({ type: "chat", ptoken: annTok2, name: "Commissioner", text: "nice putt" }); await sleep(150);
const cm = (await state(C)).chat.find((m) => m.text === "nice putt");
ok(cm && cm.name === "Ann" && cm.by === "g_ann_7f3k2p9q", "a player's chat name comes from their proven seat, not the name they send");

// ---------------- rosterAdd can't lose a concurrent change ----------------
const acc3 = await signup("wsb_kim", "Kim");
A({ type: "rosterAdd", reqId: "race", players: [{ name: "Kim", acctId: acc3.accountId, hcp: 4 }] });
A({ type: "meta", name: "Commish Cup 2026" });
await sleep(400);
st = await state(C);
ok(st.name === "Commish Cup 2026" && st.roster.some((p) => p.id === "acct_" + acc3.accountId), "rosterAdd (profile lookups) and a concurrent settings change both survive");

// ---------------- finalized Cup: nothing changes except audited corrections + reopen ----------------
A({ type: "cupFinalize", reason: "Weekend over" }); await sleep(200);
const before = await state(C);
ok(!!before.finalizedAt, "setup: Cup finalized");
const locked = [
  { type: "meta", name: "Hacked" }, { type: "meta", holder: "B" }, { type: "course", course: { name: "X", holes: [{ num: 1, par: 3, si: 1 }] } },
  { type: "setSessionCourse", sessionId: S1, courseId: null }, { type: "rosterUpdate", id: IDA, hcp: 30 }, { type: "rosterRemove", id: IDA },
  { type: "rosterAdd", reqId: "fin", players: [{ name: "Late" }] }, { type: "setCaptain", team: "A", id: IDA }, { type: "teamMode", mode: "draft" },
  { type: "draftReset" }, { type: "sessionAdd", name: "Extra", format: "singles" }, { type: "sessionStart", id: S2 }, { type: "sessionRemove", id: S2 },
  { type: "matchAdd", sessionId: S2, sideA: [VID], sideB: [IDA] }, { type: "matchRemove", id: M2 }, { type: "inviteReset" },
  { type: "seatRotate", id: GIL }, { type: "seatCode", id: GIL },
];
for (const m of locked) { admin.msgs.length = 0; A(m); await sleep(70); ok(admin.last("denied")?.action === m.type && /final/i.test(admin.last("denied").error), `finalized: commissioner '${m.type}' refused`); }
const after = await state(C);
const strip = (s) => JSON.stringify({ ...s, audit: null, chat: null });
ok(strip(after) === strip(before), "finalized: the Cup state is byte-identical after every refused change");
const fdev = await sock(C); fdev.send({ type: "claim", id: GIL, seatCode: "0".repeat(32) }); await sleep(120);
ok(fdev.last("claimdenied")?.reason === "finalized", "finalized: no seat claims");
fdev.send({ type: "join", id: "g_new_after_fin", name: "After", invite: INV }); await until(() => fdev.last("joindenied"));
ok(!!fdev.last("joindenied") && !(await state(C)).roster.some((p) => p.id === "g_new_after_fin"), "finalized: no guest joins");
{ const fa = await signup("commish_after_fin", "After"); const fr = await post(`/api/cup/${C}/account`, { action: "join", name: "After", invite: INV }, auth(fa));
  ok(fr.status === 409 && (await fr.json()).reason === "finalized", "finalized: no account joins (409 finalized)"); }
r = await post(`/api/cup/${C}/account`, { action: "claim" }, auth(vic));
ok(r.status === 409 && (await r.json()).reason === "finalized", "finalized: no account seat claims either");
ok((await score(gilDev, gilTok, GIL, 3, 4, "gf"))?.reason === "finalized", "finalized: players can't score");
admin.send({ type: "score", token: ADM, matchId: M1, slot: GIL, hole: 3, value: 6, reqId: "cf0" }); await sleep(150);
ok(admin.msgs.filter((m) => m.type === "ack" && m.reqId === "cf0").pop()?.reason === "reason-required", "finalized: a commissioner correction without a reason is refused");
admin.send({ type: "score", token: ADM, matchId: M1, slot: GIL, hole: 3, value: 6, reason: "Card check", reqId: "cf1" }); await sleep(150);
st = await state(C);
ok(admin.msgs.filter((m) => m.type === "ack" && m.reqId === "cf1").pop()?.ok === true && st.matches.find((m) => m.id === M1).scores[GIL][3] === 6 && st.audit.some((a) => a.reason === "Card check" && a.to === 6), "finalized: the commissioner's correction with a reason lands and is audited");
A({ type: "cupFinalize", reopen: true, reason: "Playoff" }); await sleep(150);
st = await state(C);
ok(!st.finalizedAt && st.audit.some((a) => a.slot === "reopen"), "reopen is allowed (audited) and unlocks the Cup");
A({ type: "seatRotate", id: GIL, reqId: "post" }); await until(() => admin.last("seatRotated")?.reqId === "post");
ok(admin.last("seatRotated")?.reqId === "post", "after reopening, seat tools work again");
await mf.dispose();

// ---------------- static proof: no name-based or predictable-id seat ownership ----------------
const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(root + p, "utf8");
const cupSrc = ["worker/CupEvent.ts", "src/screens/Cup.tsx", ...readdirSync(root + "src/components/cup").map((f) => "src/components/cup/" + f)];
const ev = read("worker/CupEvent.ts");
ok(!/Math\.random/.test(ev), "CupEvent mints no id or secret with Math.random");
const rnd = cupSrc.flatMap((f) => read(f).split("\n").filter((l) => /Math\.random/.test(l)));
ok(rnd.every((l) => /const reqId = /.test(l)), "Cup client uses Math.random only for request-correlation ids (reqId), never for a seat id or secret (" + rnd.length + " reqId sites)");
ok(/const newGuestId = \(\) => Array\.from\(crypto\.getRandomValues/.test(read("src/screens/Cup.tsx")) && /id = newGuestId\(\)/.test(read("src/screens/Cup.tsx")), "a device's guest seat id comes from crypto.getRandomValues");
ok(/crypto\.randomUUID\(\)/.test(read("worker/competition.ts")) && /mintToken\(\)/.test(ev), "credentials, codes and invites come from crypto.randomUUID (mintToken)");
// Every place CupEvent compares a NAME is listed here; none of them grants a seat, a credential or a permission.
const nameCmp = ev.split("\n").map((l, i) => [i + 1, l.replace(/typeof data\.name ===/g, "")]).filter(([, l]) => !/^\s*\/\//.test(l) && /\.name(\.trim\(\))?(\.toLowerCase\(\))?\s*[!=]==|[!=]==\s*[\w.]*\.name\b/.test(l));
ok(nameCmp.length === 2 && nameCmp.some(([, l]) => /dupName/.test(l)) && nameCmp.some(([, l]) => /name !== existing\.name/.test(l)), "CupEvent compares names only for duplicate-add detection and a verified owner's rename (" + nameCmp.map(([n]) => n).join(",") + ")");
ok(!/data\.name[^;]*(tokens|youare|actorId)/.test(ev), "a client-sent name never selects a credential");
ok(/const actorId = resolveActor\(tokens, data\.ptoken\)/.test(ev), "identity = the private credential (resolveActor), never a roster id or name");
const cl = read("src/screens/Cup.tsx");
ok(!/m\.name === mePlayer\.name/.test(cl) && /m\.by === chatMeKey/.test(cl), "client: 'my' chat bubbles keyed by proven seat id, not by name");

console.log(`Cup commissioner security (WS-B): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
