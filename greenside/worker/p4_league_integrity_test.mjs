// P4 leagues — ADVERSARIAL integrity tests (real worker bundle under miniflare, real GolfRound rounds over the real
// socket protocol). One block per audit gap:
//   A roster ownership (claim credentials, no name takeover, account association, minimal public disclosure)
//   B round participation (round proofs: per-player key / host token; names never override a verified identity)
//   C result attribution (own card official; teammates + substitutes pending until confirmed; sub identity kept)
//   D one lifecycle policy (a finalized week refuses EVERY mutation path; reopen needs a reason; audit history)
//   E eligibility (event identity, date in the league's time zone, holes, course, tee, scramble, env)
//   F history (soft removal keeps results + standings; finalized weeks keep their frozen rules)
//   G concurrency (idempotent retries, stale revisions, parallel submissions, explicit replacement, corrections)
//   H handicaps (verified rating/slope from the event course, estimated/provisional marking)
//   I match play (pairings, hole + match points, standings, forfeit on a final week)
// Run: node worker/p4_league_integrity_test.mjs (after building worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost";
let ipN = 1; const ip = () => `198.51.100.${(ipN++ % 250) + 1}`; // spread across the per-IP join limiter
const J = async (r) => { const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status, _t: t.slice(0, 200) }; } };
const post = (p, body, headers = {}) => mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip(), ...headers }, body: JSON.stringify(body) }).then(J);
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const get = (p, headers = {}) => mf.dispatchFetch(base + p, { headers }).then(J);

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const course18 = PARS.map((par, i) => ({ num: i + 1, par, yards: 380, si: SI[i] }));
const flat = (n, k = 18) => Array(k).fill(n);
const plus = (b, extra) => b.map((v, i) => (i < extra ? v + 1 : v));
const today = new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const dateIn = (tz) => { const p = {}; for (const x of new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date())) p[x.type] = x.value; return `${p.year}-${p.month}-${p.day}`; };

// A round whose players are created over the socket, so each gets its own per-player key (sk) — exactly what a
// golfer's device holds. Returns { code, adminToken, sk: { pid: key } }.
async function makeRound(players, rows, cfg = {}) {
  const r = await post("/api/round", { name: "League night", noClubAssist: true, courseName: "Wanaki GC", players: [], course: cfg.course || course18, formats: { net: true }, handicapMode: "perHole", ...cfg });
  const ws = (await mf.dispatchFetch(`${base}/api/round/${r.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const sk = {}; ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "session") sk[d.pid] = d.sk; } catch {} });
  await sleep(30);
  for (const p of players) ws.send(JSON.stringify({ type: "addPlayer", id: p.id, name: p.name, hcp: p.hcp ?? 0 }));
  // Integrity 3: wait for the round's AUTHORITATIVE state, never a fixed sleep (a fixed sleep was the load-dependent flake).
  const until = async (pred) => { for (let i = 0; i < 400; i++) { const s = await get(`/api/round/${r.code}`); if (pred(s)) return s; await sleep(20); } return null; };
  const cnt = (s) => Object.values(s.scores || {}).reduce((n, c) => n + Object.keys(c || {}).length, 0);
  const want = rows.reduce((n, [, arr]) => n + arr.filter((v) => v != null).length, 0);
  await until((s) => players.every((p) => (s.players || []).some((x) => x.id === p.id)) && players.every((p) => sk[p.id]));
  const holes = (cfg.course || course18).map((h) => h.num);
  for (const [pid, arr] of rows) arr.forEach((v, i) => { if (v != null) ws.send(JSON.stringify({ type: "score", playerId: pid, hole: holes[i], strokes: v })); });
  await until((s) => cnt(s) >= want); try { ws.close(); } catch {}
  return { code: r.code, adminToken: r.adminToken, sk };
}

async function league(name, tz) {
  const CH = await creatorH(); // P10-A: the signed-in creator is the commissioner account
  const c = await post("/api/league/create", { name, tz }, CH);
  return { code: c.code, A: { "x-league-admin": c.adminSecret, ...CH } };
}
const adm = (L, op, body = {}) => post(`/api/league/${L.code}/admin`, { op, ...body }, L.A);
const st = (L, h = L.A) => get(`/api/league/${L.code}/state`, h);
const season = (o = {}) => ({ name: "S", start: addDays(today, -40), end: addDays(today, 40), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true, ...o });
// P10-A2: self-service joining needs a verified GS2 account. ajoin signs a golfer up (or uses `a`) and joins; the
// spot is then account-bound, so the member acts with token + account (P10-D). legacyJoin seeds a PRE-P10 guest
// member through the League DO exactly as such spots were stored (existing guests keep their spots and tokens).
const ajoin = async (L, body, a) => { a = a || await creatorH(body.name || "Golfer"); const j = await post(`/api/league/${L.code}/join`, body, a); return { ...j, a, H: { "x-league-token": j.memberToken, ...a } }; };
let LDO = null;
const legacyJoin = async (L, body) => { LDO = LDO || await mf.getDurableObjectNamespace("LEAGUE"); return J(await LDO.get(LDO.idFromName(L.code)).fetch("https://do/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, accountId: null }) })); };
const memberId = async (L, name) => (await st(L)).members.find((m) => m.name === name)?.id;

async function run() {
  console.log("P4 leagues — integrity (adversarial)");
  const acct = await post("/api/account/signup", { username: "lgint_cy", password: "secret123", name: "Cy Park" });
  const acct2 = await post("/api/account/signup", { username: "lgint_zed", password: "secret123", name: "Zed" });
  const AUTH = (a) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret });

  // ======================= A. roster ownership =======================
  const L = await league("Integrity League", "America/Chicago");
  await adm(L, "season.save", { season: season() });
  for (const [n, h] of [["Bo Lee", 4], ["Cy Park", 12], ["Dee Moss", 20]]) await adm(L, "member.save", { member: { name: n, hcp: h } });
  ok((await post(`/api/league/${L.code}/join`, { name: "Sam Host", hcp: 10 })).status === 401, "A (P10-A2): a signed-out golfer can't self-join (401 account-required)");
  const sam = await legacyJoin(L, { name: "Sam Host", hcp: 10 }); // a pre-P10 guest member (links an account below)
  const SAM = { "x-league-token": sam.memberToken };
  const info = await get(`/api/league/${L.code}/info`);
  ok(info.ok && info.memberCount === 4 && !JSON.stringify(info).includes("Bo Lee"), "A: public /info never lists roster names");
  ok((await post(`/api/league/${L.code}/join`, { name: " bo  LEE " }, await creatorH())).error === "claim_required", "A: code + matching name can't claim an admin-added position");
  ok((await post(`/api/league/${L.code}/join`, { name: "Sam Host" }, await creatorH())).error === "name_taken", "A: code + a linked member's name is refused");
  ok((await post(`/api/league/${L.code}/admin`, { op: "member.invite", memberId: await memberId(L, "Bo Lee") }, SAM)).status === 403, "A: a member can't issue claim credentials");
  const inv1 = await adm(L, "member.invite", { memberId: await memberId(L, "Bo Lee") });
  const inv2 = await adm(L, "member.invite", { memberId: await memberId(L, "Bo Lee") });
  ok(inv1.claim.code !== inv2.claim.code && (await post(`/api/league/${L.code}/join`, { claim: inv1.claim.code }, await creatorH())).error === "claim_invalid", "A: re-issuing a claim invalidates the previous code");
  ok((await post(`/api/league/${L.code}/join`, { claim: "AAAAAAAAAAAA" }, await creatorH())).status === 403, "A: a guessed claim code is refused");
  const peek = await post(`/api/league/${L.code}/claim-info`, { claim: inv2.claim.code.toLowerCase().replace(/(.{4})/g, "$1-") });
  ok(peek.ok && peek.name === "Bo Lee" && peek.league === "Integrity League" && Object.keys(peek).length <= 5, "A: claim-info (case/dash tolerant) shows only the league + the position it opens");
  ok(!JSON.stringify(await st(L, SAM)).includes("claimOpen") && JSON.stringify(await st(L)).includes("claimOpen"), "A: open-claim status is admin-only");
  // P10-A2 (assertion changed): an invite claim used to work signed out ("no account needed"); it now needs an account.
  const boAnon = await post(`/api/league/${L.code}/join`, { claim: inv2.claim.code });
  ok(boAnon.status === 401 && boAnon.error === "account-required" && !boAnon.memberToken, "A (P10-A2): a signed-out invite claim → 401 account-required");
  const BA = await creatorH("Bo Lee");
  const bo = await post(`/api/league/${L.code}/join`, { claim: inv2.claim.code }, BA);
  const BO = { "x-league-token": bo.memberToken, ...BA };
  ok(bo.ok && bo.name === "Bo Lee" && (await st(L, BO)).meAccount === true, "A: Bo claims his position with the admin-issued code once signed in (the refused attempt didn't burn it); the spot binds to his account");
  await adm(L, "member.save", { member: { name: "Race Guy", hcp: 9 } });
  const invR = await adm(L, "member.invite", { memberId: await memberId(L, "Race Guy") });
  const dbl = await Promise.all((await Promise.all([1, 2, 3].map((i) => creatorH("Race " + i)))).map((a) => post(`/api/league/${L.code}/join`, { claim: invR.claim.code }, a)));
  ok(dbl.filter((x) => x.ok).length === 1, `A: three devices redeeming one claim at once → exactly one succeeds (${dbl.map((x) => x.ok)})`);
  await adm(L, "member.remove", { memberId: await memberId(L, "Race Guy") });
  // Re-issue for a lost phone: the new claim signs the old device out.
  const inv3 = await adm(L, "member.invite", { memberId: bo.memberId });
  const bo2 = await post(`/api/league/${L.code}/join`, { claim: inv3.claim.code }, BA);
  ok(bo2.ok && (await st(L, BO)).status === 403 && (await st(L, { "x-league-token": bo2.memberToken, ...BA })).ok, "A: redeeming a new claim revokes the old device credential");
  const BO2 = { "x-league-token": bo2.memberToken, ...BA };
  // Cy claims WITH his account; a second device then re-attaches by account alone.
  const invC = await adm(L, "member.invite", { memberId: await memberId(L, "Cy Park") });
  const cy = await post(`/api/league/${L.code}/join`, { claim: invC.claim.code }, AUTH(acct));
  const CY = { "x-league-token": cy.memberToken, ...AUTH(acct) }; // P10-D: an account-bound spot acts signed in
  ok(cy.ok && (await st(L, CY)).meAccount === true, "A: claiming while signed in associates the verified account");
  const cyTokOnly = await st(L, { "x-league-token": cy.memberToken });
  ok(cyTokOnly.status === 403 && cyTokOnly.error === "account_mismatch", "P10-D: the member token alone (signed out / copied / old app) opens nothing on an account-bound spot");
  const cyDev2 = await post(`/api/league/${L.code}/join`, { name: "Anything" }, AUTH(acct));
  ok(cyDev2.ok && cyDev2.memberId === cy.memberId, "A: the verified account re-attaches on a new device");
  ok((await post(`/api/league/${L.code}/join`, { name: "Cy Park", accountId: acct.accountId }, await creatorH("Not Cy"))).error === "name_taken", "A: an accountId in the body (unverified) is ignored");
  ok((await post(`/api/league/${L.code}/link`, {}, { ...SAM, ...AUTH(acct) })).error === "account_in_use", "A: an account already associated with another position can't be linked again");
  ok((await post(`/api/league/${L.code}/link`, {}, SAM)).status === 401, "A: linking requires a signed-in account");
  const lk = await post(`/api/league/${L.code}/link`, {}, { ...SAM, ...AUTH(acct2) });
  ok(lk.ok && (await st(L, { ...SAM, ...AUTH(acct2) })).meAccount === true, "A: a member links their own position to their verified account");
  Object.assign(SAM, AUTH(acct2)); // P10-D: Sam's spot is now account-bound, so his device acts signed in from here on
  ok(!(await post(`/api/league/${L.code}/link`, {}, { ...SAM, ...AUTH(acct) })).ok, "A: a linked position can't be re-pointed to a different account");

  // ======================= B + C. participation + attribution =======================
  const ev = (await adm(L, "event.save", { event: { seasonId: (await st(L)).seasons[0].id, date: dateIn("America/Chicago"), holes: 18 } })).events[0];
  const R = await makeRound([{ id: "p1", name: "Sam Host" }, { id: "p2", name: "Bo Lee" }, { id: "p3", name: "Cy Park" }, { id: "p4", name: "Stranger" }],
    [["p1", plus(flat(4), 10)], ["p2", plus(flat(4), 4)], ["p3", plus(flat(4), 12)], ["p4", flat(4)]]);
  ok(Object.keys(R.sk).length === 4, "setup: each round player holds a per-player key");
  // Cy proves he is p3 with his player key.
  const sCy = await post(`/api/league/${L.code}/submit`, { roundCode: R.code, eventId: ev.id, asPlayerId: "p3", playerKey: R.sk.p3 }, CY);
  ok(sCy.ok && sCy.recorded.includes("Cy Park") && sCy.pending.includes("Sam Host") && sCy.pending.includes("Bo Lee") && sCy.unmatched.includes("Stranger"), `B/C: own card official, teammates pending (${JSON.stringify(sCy)})`);
  let S = await st(L); let E = S.events.find((e) => e.id === ev.id);
  ok(E.results[cy.memberId].assoc.method === "player-key" && E.results[cy.memberId].playerId === "p3", "B: association recorded with the verified method (player-key) + round player id");
  ok(!S.computed[S.seasons[0].id].boards[ev.id].some((b) => b.rows.some((r) => r.name === "Bo Lee")), "C: pending cards never appear on the board");
  // Mallory joins as a new member and tries to claim Cy's verified player.
  const mal = await ajoin(L, { name: "Mallory" }); const MAL = mal.H;
  const steal = await post(`/api/league/${L.code}/submit`, { roundCode: R.code, eventId: ev.id, asPlayerId: "p3" }, MAL);
  ok(steal.status === 409 && steal.error === "player_taken", "B: a member can't declare a player already verified as someone else");
  const steal2 = await post(`/api/league/${L.code}/submit`, { roundCode: R.code, eventId: ev.id, asPlayerId: "p4", playerKey: "0".repeat(32) }, MAL);
  S = await st(L); E = S.events.find((e) => e.id === ev.id);
  ok(steal2.ok && steal2.recorded.length === 0 && E.pending[mal.memberId]?.reason === "name_differs", "B: a wrong player key gives no proof; a different-name self card waits for the admin");
  const forged = await post(`/api/league/${L.code}/submit`, { roundCode: R.code, eventId: ev.id, asPlayerId: "p4", proof: { playerId: "p4", method: "player-key" } }, MAL);
  ok(forged.recorded?.length === 0, "B: a client-supplied proof object is ignored (the Worker builds proofs)");
  await adm(L, "result.reject", { eventId: ev.id, memberId: mal.memberId });
  ok((await post(`/api/league/${L.code}/submit`, { roundCode: R.code, eventId: ev.id }, MAL)).status === 403, "B: a member not in the round (no declared player, no name) is refused");
  // Members confirm their own pending cards; Bo rejects then a re-submission re-proposes; a member can't confirm someone else's.
  ok((await post(`/api/league/${L.code}/confirm`, { eventId: ev.id }, MAL)).error === "nothing_pending", "C: nothing to confirm for a member without a pending card");
  E = (await st(L)).events.find((e) => e.id === ev.id);
  const cSamNo = await post(`/api/league/${L.code}/confirm`, { eventId: ev.id, ifRev: E.rev }, SAM);
  ok(cSamNo.status === 403 && cSamNo.error === "verify_required", "C: confirming without a round credential for that card is refused (verify_required)");
  const cSamForged = await post(`/api/league/${L.code}/confirm`, { eventId: ev.id, ifRev: E.rev, proof: { roundCode: R.code, playerId: "p1", method: "player-key" } }, SAM);
  ok(cSamForged.error === "verify_required", "C: a client-supplied proof object on confirm is ignored");
  const cSam = await post(`/api/league/${L.code}/confirm`, { eventId: ev.id, ifRev: E.rev, roundCode: R.code, playerId: "p1", playerKey: R.sk.p1 }, SAM);
  ok(cSam.ok && cSam.confirmed, "C: Sam confirms the card filed for him with his per-player key");
  const rBo = await post(`/api/league/${L.code}/confirm`, { eventId: ev.id, accept: false }, BO2);
  S = await st(L); E = S.events.find((e) => e.id === ev.id);
  ok(rBo.ok && !E.pending[bo2.memberId] && !E.results[bo2.memberId] && E.results[sam.memberId].assoc.method === "player-key", "C: Bo rejects the card filed for him (not counted); Sam's is official (confirmed with his key)");
  // Host-token proof
  const sHost = await post(`/api/league/${L.code}/submit`, { roundCode: R.code, eventId: ev.id, asPlayerId: "p2", roundToken: R.adminToken }, BO2);
  S = await st(L); E = S.events.find((e) => e.id === ev.id);
  ok(sHost.recorded.includes("Bo Lee") && E.results[bo2.memberId].assoc.method === "round-host", "B: the round's host token also proves the declared player (round-host)");
  // Ambiguous self: two "Dee Moss" players
  const invD = await adm(L, "member.invite", { memberId: await memberId(L, "Dee Moss") });
  const dee = await ajoin(L, { claim: invD.claim.code }, await creatorH("Dee Moss")); const DEE = dee.H;
  const R2 = await makeRound([{ id: "d1", name: "Dee Moss" }, { id: "d2", name: "Dee  moss" }], [["d1", flat(5)], ["d2", flat(4)]]);
  ok((await post(`/api/league/${L.code}/submit`, { roundCode: R2.code, eventId: ev.id }, DEE)).error === "ambiguous_self", "B: two players with my name → refused until I declare which one is me");
  // Substitute identity: admin sets a sub for Dee; the sub's card is pending until the admin confirms it.
  await adm(L, "sub.set", { eventId: ev.id, memberId: dee.memberId, name: "Sid Sub", hcp: 6 });
  const R3 = await makeRound([{ id: "s1", name: "Sid Sub" }, { id: "s2", name: "Stranger" }], [["s1", plus(flat(4), 8)], ["s2", flat(4)]]);
  const sSub = await post(`/api/league/${L.code}/submit`, { roundCode: R3.code, eventId: ev.id }, SAM);
  ok(sSub.status === 403, "C: a member who isn't in the sub's round can't file it");
  const sSubA = await adm(L, "result.confirm", { eventId: ev.id, memberId: dee.memberId });
  ok(sSubA.ok && sSubA.confirmed === 0, "C: nothing to confirm before a card exists");
  const aSub = await post(`/api/league/${L.code}/submit`, { roundCode: R3.code, eventId: ev.id }, L.A);
  S = await st(L); E = S.events.find((e) => e.id === ev.id);
  ok(aSub.pending.includes("Sid Sub") && E.pending[dee.memberId].isSub && E.pending[dee.memberId].reason === "substitute", "C: an admin submission only SUGGESTS name matches (sub pending)");
  ok((await post(`/api/league/${L.code}/confirm`, { eventId: ev.id }, DEE)).error === "admin_only", "C: the member receiving points can't confirm their own substitute's card");
  await adm(L, "result.confirm", { eventId: ev.id, memberId: dee.memberId });
  S = await st(L); E = S.events.find((e) => e.id === ev.id);
  const subR = E.results[dee.memberId];
  ok(subR.isSub && subR.playedBy === "Sid Sub" && subR.memberId === dee.memberId && subR.subId && subR.subId === E.subs[0].id && subR.hcpStatus === "estimated", "C: the sub keeps their own golfer identity (subId, name) separate from the member receiving points");
  ok((await adm(L, "sub.set", { eventId: ev.id, memberId: cy.memberId, name: "Other Sub" })).error?.includes("already has their own card"), "C: a substitute can't be added for a member who already has their own card");
  const hostOther = await post(`/api/league/${L.code}/submit`, { roundCode: R3.code, eventId: ev.id, asPlayerId: "s2", roundToken: R3.adminToken }, MAL);
  S = await st(L); E = S.events.find((e) => e.id === ev.id);
  ok(hostOther.ok && hostOther.recorded.length === 0 && E.pending[mal.memberId]?.reason === "name_differs", "B: the round's host token doesn't make a differently-named player yours (waits for the admin)");

  // ======================= G. concurrency =======================
  S = await st(L); E = S.events.find((e) => e.id === ev.id);
  const rev0 = E.rev;
  const stale = await adm(L, "result.remove", { eventId: ev.id, memberId: sam.memberId, ifRev: rev0 - 1 });
  ok(stale.status === 409 && stale.code === "stale" && stale.rev === rev0, "G: a stale revision (If-Match) is refused with the current revision");
  const RX = await makeRound([{ id: "x1", name: "Sam Host" }], [["x1", flat(3)]]);
  const idemA = await post(`/api/league/${L.code}/submit`, { roundCode: RX.code, eventId: ev.id, asPlayerId: "x1", playerKey: RX.sk.x1, idem: "k-1" }, SAM);
  const idemB = await post(`/api/league/${L.code}/submit`, { roundCode: RX.code, eventId: ev.id, asPlayerId: "x1", playerKey: RX.sk.x1, idem: "k-1" }, SAM);
  ok(idemA.ok && idemB.replayed === true && idemB.rev === idemA.rev, "G: a duplicate retry with the same idempotency key replays the first answer");
  ok(idemA.kept.includes("Sam Host") && idemA.recorded.length === 0, "G: a member's official card is never replaced by a different round");
  const repA = await post(`/api/league/${L.code}/submit`, { roundCode: RX.code, eventId: ev.id, assign: { x1: "m:" + sam.memberId } }, L.A);
  ok(repA.kept.includes("Sam Host"), "G: …not even by the admin without an explicit replace");
  const repB = await post(`/api/league/${L.code}/submit`, { reason: "Committee ruling (test)", roundCode: RX.code, eventId: ev.id, assign: { x1: "m:" + sam.memberId }, replace: [sam.memberId] }, L.A);
  S = await st(L); E = S.events.find((e) => e.id === ev.id);
  ok(repB.updated.includes("Sam Host") && E.results[sam.memberId].roundCode === RX.code && E.audit.some((a) => a.op === "result.replace" && /replaced Sam Host/.test(a.detail)), "G: explicit admin replacement is applied and the replaced card is kept in the audit");
  // Parallel submissions of five different rounds for one member: exactly one becomes official.
  const L2 = await league("Race League", "UTC");
  const s2 = (await adm(L2, "season.save", { season: season() })).seasons[0].id;
  const ev2 = (await adm(L2, "event.save", { event: { seasonId: s2, date: dateIn("UTC"), holes: 18 } })).events[0].id;
  const ann = await ajoin(L2, { name: "Ann Fox", hcp: 8 }); const ANN = ann.H;
  const rounds = []; for (let i = 0; i < 5; i++) rounds.push(await makeRound([{ id: "a", name: "Ann Fox" }], [["a", flat(4 + (i % 2))]]));
  const race = await Promise.all(rounds.map((r) => post(`/api/league/${L2.code}/submit`, { roundCode: r.code, eventId: ev2, asPlayerId: "a", playerKey: r.sk.a }, ANN)));
  ok(race.filter((x) => x.recorded?.length === 1).length === 1 && race.filter((x) => x.kept?.includes("Ann Fox")).length === 4, `G: 5 parallel submissions → exactly one official card, 4 kept (${race.map((x) => x.recorded?.length + "/" + x.kept?.length)})`);
  const winner = race.find((x) => x.recorded?.length === 1); const wr = rounds[race.indexOf(winner)];
  const S2 = await st(L2); const E2 = S2.events[0];
  ok(E2.results[ann.memberId].roundCode === wr.code && E2.rev === 2 && E2.audit.filter((a) => a.op === "result.record").length === 1, "G: the stored card is the one that won; one revision bump (after the week's creation)");
  // Correction: the same round re-submitted after a score fix updates the card (audited as a correction).
  const fixWs = (await mf.dispatchFetch(`${base}/api/round/${wr.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; fixWs.accept(); await sleep(30);
  fixWs.send(JSON.stringify({ type: "score", playerId: "a", hole: 1, strokes: 9 }));
  for (let i = 0; i < 400 && (await get(`/api/round/${wr.code}`)).scores?.a?.[1] !== 9; i++) await sleep(15); // authoritative, not a fixed sleep
  try { fixWs.close(); } catch {}
  const corr = await post(`/api/league/${L2.code}/submit`, { roundCode: wr.code, eventId: ev2, asPlayerId: "a", playerKey: wr.sk.a }, ANN);
  const S2b = await st(L2);
  ok(corr.updated.includes("Ann Fox") && S2b.events[0].results[ann.memberId].scores[0] === 9 && S2b.events[0].audit.some((a) => a.op === "result.correct"), "G: re-submitting the same round after a fix is a correction (audited)");
  const again = await post(`/api/league/${L2.code}/submit`, { roundCode: wr.code, eventId: ev2, asPlayerId: "a", playerKey: wr.sk.a }, ANN);
  ok(again.unchanged.includes("Ann Fox") && (await st(L2)).events[0].rev === S2b.events[0].rev, "G: an identical re-submission changes nothing (no revision bump)");

  // ======================= D. one lifecycle policy =======================
  S = await st(L); E = S.events.find((e) => e.id === ev.id);
  const pend = Object.keys(E.pending || {}).length;
  const fin0 = await adm(L, "event.finalize", { eventId: ev.id });
  ok(pend > 0 ? fin0.status === 409 && fin0.code === "pending" : fin0.ok, "D: a week with cards awaiting confirmation can't be finalized");
  for (const id of Object.keys(E.pending || {})) await adm(L, "result.reject", { eventId: ev.id, memberId: id });
  const fin = await adm(L, "event.finalize", { eventId: ev.id });
  ok(fin.ok && fin.events.find((e) => e.id === ev.id).final.rules.format === "net", "D: finalized with its scoring rules frozen");
  const RF = await makeRound([{ id: "z", name: "Mallory" }], [["z", flat(4)]]);
  const blocked = {
    "admin submit": await post(`/api/league/${L.code}/submit`, { roundCode: RF.code, eventId: ev.id, assign: { z: "m:" + mal.memberId } }, L.A),
    "member submit": await post(`/api/league/${L.code}/submit`, { roundCode: RF.code, eventId: ev.id, asPlayerId: "z" }, MAL),
    "sub.set": await adm(L, "sub.set", { eventId: ev.id, memberId: bo2.memberId, name: "New Sub" }),
    "sub.clear": await adm(L, "sub.clear", { eventId: ev.id, memberId: dee.memberId }),
    "result.remove": await adm(L, "result.remove", { eventId: ev.id, memberId: sam.memberId }),
    "result.confirm": await adm(L, "result.confirm", { eventId: ev.id, all: true }),
    "result.reject": await adm(L, "result.reject", { eventId: ev.id, memberId: sam.memberId }),
    "event.relock": await adm(L, "event.relock", { eventId: ev.id }),
    "event.delete": await adm(L, "event.delete", { eventId: ev.id }),
    "event.save (date)": await adm(L, "event.save", { event: { id: ev.id, seasonId: S.seasons[0].id, date: addDays(ev.date, 1), holes: 18 } }),
    "season.delete": await adm(L, "season.delete", { seasonId: S.seasons[0].id }),
    "member confirm": await post(`/api/league/${L.code}/confirm`, { eventId: ev.id }, SAM),
  };
  for (const [k, r] of Object.entries(blocked)) ok(r.status === 409 && !r.ok, `D: finalized week refuses ${k} (${r.status} ${r.error || r.code})`);
  const S3 = await st(L);
  ok(JSON.stringify(S3.events.find((e) => e.id === ev.id).results) === JSON.stringify(fin.events.find((e) => e.id === ev.id).results), "D: …and nothing changed");
  const ren = await adm(L, "event.save", { event: { id: ev.id, seasonId: S.seasons[0].id, date: ev.date, holes: 18, name: "Opening night" } });
  ok(ren.ok && ren.events.find((e) => e.id === ev.id).finalizedAt, "D: a finalized week may still be renamed (not part of the result)");
  ok(!(await adm(L, "event.reopen", { eventId: ev.id, reason: "" })).ok, "D: reopen needs a reason");
  const reo = await adm(L, "event.reopen", { eventId: ev.id, reason: "Scorer correction on hole 4" });
  const aud = reo.events.find((e) => e.id === ev.id).audit;
  ok(reo.ok && aud.some((a) => a.op === "event.finalize") && aud.some((a) => a.op === "event.reopen" && a.reason === "Scorer correction on hole 4"), "D: finalize + reopen (with its reason) are in the week's audit history");
  ok(!JSON.stringify((await st(L, SAM)).events).includes("\"audit\""), "D: the audit history is admin-only");

  // ======================= F. history =======================
  await adm(L, "event.finalize", { eventId: ev.id });
  S = await st(L); const sid = S.seasons[0].id;
  const boardBefore = JSON.stringify(S.computed[sid].boards[ev.id]);
  const stBefore = S.computed[sid].standings.flights[0].rows.find((r) => r.memberId === cy.memberId);
  await adm(L, "member.remove", { memberId: cy.memberId });
  S = await st(L);
  ok(JSON.stringify(S.computed[sid].boards[ev.id]) === boardBefore, "F: removing a member leaves the finalized week's board unchanged");
  const stAfter = S.computed[sid].standings.flights[0].rows.find((r) => r.memberId === cy.memberId);
  ok(stAfter && stAfter.total === stBefore.total && stAfter.former === true, "F: …and the former member keeps their season points (marked former)");
  ok((await st(L, CY)).status === 403 && (await post(`/api/league/${L.code}/join`, { name: "x" }, AUTH(acct))).error === "removed", "F: a removed member's device + account no longer get in");
  ok((await adm(L, "member.restore", { memberId: cy.memberId })).ok, "F: the admin can restore a former member");
  // Rule changes after finalizing don't touch the final week; the open week follows the season.
  const evOpen = (await adm(L, "event.save", { event: { seasonId: sid, date: addDays(ev.date, 7), holes: 18 } })).events.find((e) => e.date === addDays(ev.date, 7));
  await adm(L, "season.save", { season: season({ id: sid, format: "gross", points: [50, 1], subsCount: false }) });
  S = await st(L);
  ok(JSON.stringify(S.computed[sid].boards[ev.id]) === boardBefore, "F: changing the season's format/points/sub rule does NOT alter the finalized week");
  ok(S.seasons[0].format === "gross", "F: (the season itself did change, for open weeks)");
  await adm(L, "member.save", { member: { id: sam.memberId, name: "Sam Host", hcp: 30 } });
  ok(JSON.stringify((await st(L)).computed[sid].boards[ev.id]) === boardBefore, "F: a handicap change after finalizing doesn't alter it either");
  await adm(L, "season.save", { season: season({ id: sid }) });
  void evOpen;

  // ======================= E. eligibility =======================
  const L3 = await league("Eligibility", "Pacific/Kiritimati"); // UTC+14
  const s3 = (await adm(L3, "season.save", { season: season() })).seasons[0].id;
  const kd = dateIn("Pacific/Kiritimati"), pd = dateIn("Pacific/Pago_Pago"); // UTC-11: always a different calendar day
  const back9 = course18.slice(9);
  const picked = { id: "wanaki", name: "Wanaki GC", teeName: "Blue", holeNums: course18.map((h) => h.num), pars: PARS, si: SI, rating: 72.3, slope: 131 };
  const evK = (await adm(L3, "event.save", { event: { seasonId: s3, date: kd, holes: 18, course: picked } })).events[0].id;
  const evP = (await adm(L3, "event.save", { event: { seasonId: s3, date: pd, holes: 18 } })).events.find((e) => e.date === pd).id;
  const ev9 = (await adm(L3, "event.save", { event: { seasonId: s3, date: kd, holes: 9, course: { name: "Wanaki front", holeNums: [1, 2, 3, 4, 5, 6, 7, 8, 9], pars: PARS.slice(0, 9) } } })).events.find((e) => e.holes === 9).id;
  const eva = await ajoin(L3, { name: "Eva Lund", hcp: 10 }); const EVA = eva.H;
  const sub3 = (r, extra = {}, h = EVA) => post(`/api/league/${L3.code}/submit`, { roundCode: r.code, asPlayerId: "e", playerKey: r.sk.e, ...extra }, h);
  const good = await makeRound([{ id: "e", name: "Eva Lund" }], [["e", flat(4)]], { teeName: "Blue", courseId: "wanaki" });
  ok((await sub3(good, { localDate: kd })).error === "choose_event", "E: two weeks on one date → the event must be chosen explicitly");
  ok((await sub3(good, { eventId: "e_nope" })).error === "no_event", "E: an unknown event id is refused");
  ok((await sub3(good, { eventId: evP })).error === "date_mismatch", "E: played date checked in the league's time zone (Kiritimati date ≠ Pago Pago date)");
  ok((await sub3(good, { eventId: ev9 })).error === "hole_count", "E: an 18-hole round can't fill a 9-hole week");
  const nine = await makeRound([{ id: "e", name: "Eva Lund" }], [["e", flat(4, 9)]], { course: back9 });
  ok((await sub3(nine, { eventId: ev9 })).error === "wrong_holes", "E: back nine can't fill a front-nine week");
  const wrongPar = await makeRound([{ id: "e", name: "Eva Lund" }], [["e", flat(4)]], { course: course18.map((h, i) => (i === 0 ? { ...h, par: 5 } : h)) });
  ok((await sub3(wrongPar, { eventId: evK })).error === "wrong_course", "E: pars that don't match the event's course are refused");
  const otherCourse = await makeRound([{ id: "e", name: "Eva Lund" }], [["e", flat(4)]], { courseId: "elsewhere" });
  ok((await sub3(otherCourse, { eventId: evK })).error === "wrong_course", "E: a different catalog course id is refused");
  const whiteTee = await makeRound([{ id: "e", name: "Eva Lund" }], [["e", flat(4)]], { teeName: "White", courseId: "wanaki" });
  ok((await sub3(whiteTee, { eventId: evK })).error === "wrong_tee", "E: a different tee is refused for a member");
  ok((await sub3(whiteTee, { eventId: evK, override: ["tee"] })).error === "wrong_tee", "E: …members can't override");
  const ovr = await post(`/api/league/${L3.code}/submit`, { reason: "Committee ruling (test)", roundCode: whiteTee.code, eventId: evK, assign: { e: "m:" + eva.memberId }, override: ["tee"] }, L3.A);
  ok(ovr.recorded?.includes("Eva Lund") && (await st(L3)).events.find((e) => e.id === evK).audit.some((a) => a.op === "eligibility.override" && a.detail === "tee"), "E: the admin may knowingly override the tee (audited)");
  const scr = await makeRound([{ id: "e", name: "Eva Lund" }], [["e", flat(4)]], { teamMode: "scramble" });
  ok((await sub3(scr, { eventId: evK })).error === "shared_ball", "E: a scramble (shared ball) round is not an individual result");
  const iso = await J(await (await mf.getDurableObjectNamespace("LEAGUE")).get((await mf.getDurableObjectNamespace("LEAGUE")).idFromName(L3.code)).fetch("https://do/submit-round", { method: "POST", headers: { "content-type": "application/json", ...L3.A, "x-league-acct": L3.A["x-account-id"] }, body: JSON.stringify({ roundCode: "T1", eventId: evK, roundState: { env: "test", players: [{ id: "e", name: "Eva Lund" }], course: course18, scores: {}, createdAt: Date.now() } }) }));
  ok(iso.error === "env_mismatch", "E: a test-environment round can't feed a production league");

  // ======================= H. handicaps =======================
  const E3 = (await st(L3)).events.find((e) => e.id === evK).results[eva.memberId];
  ok(E3.chMethod === "whs18" && E3.courseHcp === Math.round(10 * 131 / 113 + (72.3 - 72)) && E3.hcpStatus === "estimated", `H: course handicap from the event course's verified rating/slope (WHS); a self-reported GS2 index is marked estimated (${E3.courseHcp} ${E3.hcpStatus})`);
  const badRated = await adm(L3, "event.save", { event: { seasonId: s3, date: addDays(kd, 1), holes: 18, course: { ...picked, slope: 400 } } });
  ok(badRated.events.find((e) => e.date === addDays(kd, 1)).course.slope === null, "H: an implausible slope is discarded (never used for a course handicap)");
  await adm(L3, "member.save", { member: { id: eva.memberId, name: "Eva Lund", hcp: null } });
  const evNoIdx = (await adm(L3, "event.save", { event: { seasonId: s3, date: addDays(kd, 2), holes: 18 } })).events.find((e) => e.date === addDays(kd, 2)).id;
  const gNo = await makeRound([{ id: "e", name: "Eva Lund", hcp: 7 }], [["e", flat(4)]]);
  await post(`/api/league/${L3.code}/submit`, { reason: "Committee ruling (test)", roundCode: gNo.code, eventId: evNoIdx, assign: { e: "m:" + eva.memberId }, override: ["date"] }, L3.A);
  const rNo = (await st(L3)).events.find((e) => e.id === evNoIdx).results[eva.memberId];
  ok(rNo.hcpStatus === "provisional" && rNo.chMethod === "card" && rNo.courseHcp === 7, "H: no league index → the round card's handicap is used and marked provisional");

  // ======================= I. match play =======================
  const LM = await league("Match League", "UTC");
  const sm = (await adm(LM, "season.save", { season: season({ format: "match", matchPoints: { hole: 1, match: 2 } }) })).seasons[0];
  ok(sm.format === "match" && sm.matchPoints.hole === 1 && sm.matchPoints.match === 2, "I: a match-play season stores its hole/match points");
  const ids = {};
  for (const [n, h] of [["Al", 0], ["Bea", 4], ["Cal", 10], ["Dot", 10]]) { const r = await ajoin(LM, { name: n }); ids[n] = r; await adm(LM, "member.save", { member: { id: r.memberId, name: n, hcp: h } }); }
  const evm = (await adm(LM, "event.save", { event: { seasonId: sm.id, date: dateIn("UTC"), holes: 18 } })).events[0].id;
  ok((await adm(LM, "pairings.set", { eventId: evm, pairings: [{ a: ids.Al.memberId, b: ids.Al.memberId }] })).error, "I: a golfer can't play themselves");
  ok((await adm(LM, "pairings.set", { eventId: evm, pairings: [{ a: ids.Al.memberId, b: ids.Bea.memberId }, { a: ids.Al.memberId, b: ids.Cal.memberId }] })).error, "I: a golfer plays one match a week");
  const pr = await adm(LM, "pairings.set", { eventId: evm, pairings: [{ a: ids.Al.memberId, b: ids.Bea.memberId }, { a: ids.Cal.memberId, b: ids.Dot.memberId }] });
  ok(pr.ok && pr.events[0].pairings.length === 2, "I: admin sets this week's pairings");
  // Al (CH 0) shoots all 4s; Bea (CH 4 → 4 strokes on SI 1-4) shoots 5s: Bea nets 4 on SI 1-4 (halves), loses the other 14.
  const MR = await makeRound([{ id: "al", name: "Al" }, { id: "be", name: "Bea" }], [["al", flat(4)], ["be", flat(5)]]);
  await post(`/api/league/${LM.code}/submit`, { roundCode: MR.code, eventId: evm, assign: { al: "m:" + ids.Al.memberId, be: "m:" + ids.Bea.memberId } }, LM.A);
  let SM = await st(LM); const mt = SM.computed[sm.id].matches[evm];
  const m1 = mt.find((m) => m.a === ids.Al.memberId);
  ok(m1.outcome.status === "final" && m1.outcome.winner === "A" && m1.outcome.wonA === 14 && m1.outcome.halved === 4 && m1.outcome.pointsA === 18 && m1.outcome.pointsB === 2, `I: net match with full-difference strokes: Al wins 14 holes, 4 halved → 14+2+2=18 vs 2 (${JSON.stringify({ t: m1.outcome.text, a: m1.outcome.pointsA, b: m1.outcome.pointsB })})`);
  ok(/^\d+&\d+$/.test(m1.outcome.text), `I: closed-out status uses the shared match-play wording "N&M" (${m1.outcome.text})`);
  const m2 = mt.find((m) => m.a === ids.Cal.memberId);
  ok(m2.outcome.status === "pending", "I: a match without cards is pending (no points)");
  const board = SM.computed[sm.id].boards[evm][0].rows;
  ok(board[0].name === "Al" && board[0].points === 18 && board[0].display === "W" && board[1].name === "Bea" && board[1].display === "L" && board.length === 2, "I: weekly board ranks match points (W/L); unfinished matches aren't ranked");
  ok(SM.computed[sm.id].standings.flights[0].rows.find((r) => r.name === "Al").total === 18, "I: season standings total match points");
  // Cal finishes, Dot doesn't: on a final week Cal wins by forfeit (match points only).
  const MC = await makeRound([{ id: "c", name: "Cal" }], [["c", flat(5)]]);
  await post(`/api/league/${LM.code}/submit`, { roundCode: MC.code, eventId: evm, assign: { c: "m:" + ids.Cal.memberId } }, LM.A);
  await adm(LM, "event.finalize", { eventId: evm });
  SM = await st(LM);
  const m3 = SM.computed[sm.id].matches[evm].find((m) => m.a === ids.Cal.memberId);
  ok(m3.outcome.status === "forfeit" && m3.outcome.pointsA === 2 && m3.outcome.pointsB === 0, "I: final week, one card missing → win by forfeit (match points only)");
  ok((await adm(LM, "pairings.set", { eventId: evm, pairings: [] })).status === 409, "I: pairings are frozen on a final week (same lifecycle policy)");
  const ev2m = (await adm(LM, "event.save", { event: { seasonId: sm.id, date: addDays(dateIn("UTC"), 7), holes: 18 } })).events.find((e) => e.id !== evm).id;
  const auto = await adm(LM, "pairings.auto", { eventId: ev2m });
  const ap = auto.events.find((e) => e.id === ev2m).pairings;
  ok(ap.length === 2 && ap[0].a === ids.Al.memberId, "I: auto-pair by standings: 1st plays 2nd, 3rd plays 4th");
  ok((await adm(L3, "pairings.set", { eventId: evK, pairings: [] })).error === "Pairings are for match-play seasons", "I: pairings only exist in match-play seasons");
}

try { await run(); } catch (e) { FAIL++; console.log("  FAIL: exception", e?.stack || e); }
await mf.dispose();
console.log(`P4 league integrity: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
