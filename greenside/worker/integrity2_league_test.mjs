// Integrity 2 (leagues) — ADVERSARIAL tests on the real worker bundle (miniflare; real League + GolfRound DOs over the
// real socket protocol):
//   1 identity: same-name unrelated rounds, wrong credentials, forged proofs/accounts, conflicting identities,
//     substitutes — a name never makes a card official; "It's mine" needs a verified round credential
//   2 unresolved authoritative score conflicts (GolfRound `sconf` via /league-verify) refuse a card for real; they
//     clear on "Use theirs" (conflictAck) or a newer authoritative edit
//   3 eligibility + finalized restrictions on every path (event edits under stored cards, confirm, file-by-code);
//     mandatory revisions for the current client; concurrent official mutations
//   4 admin "file a round by code" into a chosen week (same verification / eligibility / audit)
// Run: node worker/integrity2_league_test.mjs (after building worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost";
let ipN = 1; const ip = () => `198.51.100.${(ipN++ % 250) + 1}`;
const J = async (r) => { const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status, _t: t.slice(0, 200) }; } };
const post = (p, body, headers = {}) => mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip(), ...headers }, body: JSON.stringify(body) }).then(J);
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const get = (p, headers = {}) => mf.dispatchFetch(base + p, { headers }).then(J);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const course18 = PARS.map((par, i) => ({ num: i + 1, par, yards: 380, si: SI[i] }));
const flat = (n) => Array(18).fill(n);
const today = new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);

// A round created on ONE device (it holds the host token and every per-player key it minted).
async function makeRound(players, rows) {
  const r = await post("/api/round", { name: "League night", noClubAssist: true, courseName: "Wanaki GC", players: [], course: course18, formats: { net: true }, handicapMode: "perHole" });
  const ws = (await mf.dispatchFetch(`${base}/api/round/${r.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const sk = {}; ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "session") sk[d.pid] = d.sk; } catch {} });
  await sleep(30);
  for (const p of players) ws.send(JSON.stringify({ type: "addPlayer", id: p.id, name: p.name, hcp: 0 }));
  // Integrity 3: wait for the round's AUTHORITATIVE state, never a fixed sleep (a fixed sleep was the load-dependent flake).
  const until = async (pred) => { for (let i = 0; i < 400; i++) { const s = await get(`/api/round/${r.code}`); if (pred(s)) return s; await sleep(20); } return null; };
  const cnt = (s) => Object.values(s.scores || {}).reduce((n, c) => n + Object.keys(c || {}).length, 0);
  const want = rows.reduce((n, [, arr]) => n + arr.filter((v) => v != null).length, 0);
  await until((s) => players.every((p) => (s.players || []).some((x) => x.id === p.id)) && players.every((p) => sk[p.id]));
  for (const [pid, arr] of rows) arr.forEach((v, i) => { if (v != null) ws.send(JSON.stringify({ type: "score", playerId: pid, hole: i + 1, strokes: v })); });
  await until((s) => cnt(s) >= want); try { ws.close(); } catch {}
  return { code: r.code, host: r.adminToken, sk };
}
async function sock(code) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const msgs = []; ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  await sleep(30); return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)) };
}
const V2 = { "x-league-client": "2" };
async function league(name) { const CH = await creatorH(); const c = await post("/api/league/create", { name, tz: "UTC" }, CH); return { code: c.code, A: { "x-league-admin": c.adminSecret, ...CH } }; } // P10-A: the signed-in creator is the commissioner account (the shared secret alone no longer administers it)
const adm = (L, op, body = {}, h = {}) => post(`/api/league/${L.code}/admin`, { op, ...body }, { ...L.A, ...h });
const st = (L, h = L.A) => get(`/api/league/${L.code}/state`, h);
const season = () => ({ name: "S", start: addDays(today, -40), end: addDays(today, 40), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true });
const evOf = async (L, id) => (await st(L)).events.find((e) => e.id === id);
// P10-A2: self-service league joining needs a GS2 account, so the guest (no-account) members here are PRE-P10 legacy
// guest members (joined before the rule; they keep their spots and tokens), seeded through the League DO exactly as
// they were stored — the same pattern as integrity3_league_test.
const legacyGuest = async (Lx, name) => { const LDO = await mf.getDurableObjectNamespace("LEAGUE"); return J(await LDO.get(LDO.idFromName(Lx.code)).fetch("https://do/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, accountId: null }) })); };

async function run() {
  console.log("Integrity 2 — leagues (adversarial)");
  const acctCy = await post("/api/account/signup", { username: "i2_cy", password: "secret123", name: "Cy Park" });
  const acctMal = await post("/api/account/signup", { username: "i2_mal", password: "secret123", name: "Mallory" });
  const AUTH = (a) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret });
  const L = await league("Integrity Two");
  const sid = (await adm(L, "season.save", { season: season() })).seasons[0].id;
  const ev = (await adm(L, "event.save", { event: { seasonId: sid, date: today, holes: 18 } })).events[0];
  const join = async (name, h = {}) => { const j = await post(`/api/league/${L.code}/join`, { name }, h); return { ...j, H: { "x-league-token": j.memberToken, ...h } }; }; // P10-D: a signed-in member acts signed in (as the app does)
  const guest = async (name) => { const j = await legacyGuest(L, name); return { ...j, H: { "x-league-token": j.memberToken } }; };
  const walk = await join("Walk Up");
  ok(walk.status === 401 && walk.error === "account-required" && !walk.memberToken, "P10-A2: a signed-out golfer can no longer self-join a league (401 account-required)");
  const cy = await join("Cy Park", AUTH(acctCy)), bo = await guest("Bo Lee"), mal = await join("Mallory", AUTH(acctMal)), dee = await guest("Dee Moss");
  ok(!!(cy.memberToken && bo.memberToken && mal.memberToken && dee.memberToken), "setup: two signed-in members joined + two legacy guest members");

  // ================= 1. identity =================
  // Same-name UNRELATED round: someone else's device created a round with a "Cy Park" in it.
  const U = await makeRound([{ id: "u1", name: "Cy Park" }, { id: "u2", name: "Stranger" }], [["u1", flat(3)], ["u2", flat(4)]]);
  const s1 = await post(`/api/league/${L.code}/submit`, { roundCode: U.code, eventId: ev.id }, cy.H);
  let E = await evOf(L, ev.id);
  ok(s1.ok && s1.matched === 0 && !E.results[cy.memberId] && E.pending[cy.memberId]?.reason === "unverified", "same-name unrelated round: Cy's name alone files nothing official (pending: unverified)");
  ok((await post(`/api/league/${L.code}/confirm`, { eventId: ev.id, roundCode: U.code, playerId: "u1" }, cy.H)).error === "verify_required", "…and Cy can't confirm it without the round player's key");
  const s1d = await post(`/api/league/${L.code}/submit`, { roundCode: U.code, eventId: ev.id, asPlayerId: "u1" }, cy.H);
  ok(s1d.matched === 0, "declaring the player (gs:me) without its key proves nothing");
  // Wrong credentials.
  ok((await post(`/api/league/${L.code}/submit`, { roundCode: U.code, eventId: ev.id, asPlayerId: "u1", playerKey: U.sk.u2 }, cy.H)).matched === 0, "another player's key for the declared player is refused");
  ok((await post(`/api/league/${L.code}/submit`, { roundCode: U.code, eventId: ev.id, asPlayerId: "u1", playerKey: "f".repeat(32) }, cy.H)).matched === 0, "a guessed key is refused");
  const other = await makeRound([{ id: "u1", name: "Cy Park" }], [["u1", flat(4)]]);
  ok((await post(`/api/league/${L.code}/submit`, { roundCode: U.code, eventId: ev.id, asPlayerId: "u1", roundToken: other.host, playerKey: other.sk.u1 }, cy.H)).matched === 0, "credentials of a DIFFERENT round (same player id) are refused");
  // Forged proofs / accounts in the body.
  ok((await post(`/api/league/${L.code}/submit`, { roundCode: U.code, eventId: ev.id, asPlayerId: "u1", proof: { playerId: "u1", method: "account", accountId: acctCy.accountId }, accountId: acctCy.accountId }, cy.H)).matched === 0, "a forged account proof / accountId in the body is ignored");
  ok((await post(`/api/league/${L.code}/submit`, { roundCode: U.code, eventId: ev.id, asPlayerId: "u1" }, { ...cy.H, ...AUTH(acctCy) })).matched === 0, "a verified account does not prove a casual (unmanaged) round's player");
  // Internal contract (the Worker -> League DO hop): an account proof counts only for the member whose verified account it names.
  const LDO = (await mf.getDurableObjectNamespace("LEAGUE")); const lstub = LDO.get(LDO.idFromName(L.code));
  const rstate = await (await mf.dispatchFetch(`${base}/api/round/${U.code}`)).json();
  const internal = (hdr, proof, vAcct = "") => lstub.fetch("https://do/submit-round", { method: "POST", headers: { "content-type": "application/json", ...hdr, "x-league-acct": vAcct }, body: JSON.stringify({ roundCode: U.code, roundState: { ...rstate, code: U.code, conflicts: [] }, eventId: ev.id, asPlayerId: "u2", proof }) }).then(J);
  ok((await internal(mal.H, { playerId: "u2", method: "account", accountId: acctCy.accountId }, acctMal.accountId)).matched === 0, "account proof naming ANOTHER member's account -> not official");
  await adm(L, "result.reject", { eventId: ev.id, memberId: mal.memberId });
  const bi = await internal(bo.H, { playerId: "u2", method: "account", accountId: acctCy.accountId }); ok(bi.matched === 0, "account proof for a member with no linked account -> not official");
  for (const m of [cy, bo]) await adm(L, "result.reject", { eventId: ev.id, memberId: m.memberId });
  const acctOk = await internal(cy.H, { playerId: "u2", method: "account", accountId: acctCy.accountId }, acctCy.accountId);
  ok(acctOk.recorded?.includes("Stranger") && (await evOf(L, ev.id)).results[cy.memberId].assoc.method === "account", "account proof naming the member's OWN verified account -> official (method account)");
  await adm(L, "result.remove", { reason: "Committee ruling (test)", eventId: ev.id, memberId: cy.memberId });
  for (const m of [cy, mal, bo]) await adm(L, "result.reject", { eventId: ev.id, memberId: m.memberId });

  // A group round on Cy's phone; Bo + Mallory are typed in by Cy (Cy's device holds all three keys).
  const G = await makeRound([{ id: "g1", name: "Cy Park" }, { id: "g2", name: "Bo Lee" }, { id: "g3", name: "Mallory" }], [["g1", flat(4)], ["g2", flat(5)], ["g3", flat(6)]]);
  const sG = await post(`/api/league/${L.code}/submit`, { roundCode: G.code, eventId: ev.id, asPlayerId: "g2", playerKey: G.sk.g2, roundToken: G.host }, cy.H);
  E = await evOf(L, ev.id);
  ok(sG.matched === 0 && E.pending[cy.memberId]?.reason === "name_differs", "a scorekeeper holding Bo's key can't file Bo's card as his own");
  await adm(L, "result.reject", { eventId: ev.id, memberId: cy.memberId });
  const sG2 = await post(`/api/league/${L.code}/submit`, { roundCode: G.code, eventId: ev.id, asPlayerId: "g1", playerKey: G.sk.g1 }, cy.H);
  E = await evOf(L, ev.id);
  ok(sG2.recorded?.includes("Cy Park") && E.results[cy.memberId].playerId === "g1" && E.pending[bo.memberId]?.reason === "teammate" && E.pending[mal.memberId]?.reason === "teammate", "own card with the key: official; teammates pending");
  // Mallory tries to appropriate Bo's pending card / confirm her own without a credential.
  ok((await post(`/api/league/${L.code}/confirm`, { eventId: ev.id, roundCode: G.code, playerId: "g2", playerKey: G.sk.g2 }, mal.H)).error === "verify_required", "a member's proof for SOMEONE ELSE's round player can't confirm her own card");
  ok((await post(`/api/league/${L.code}/confirm`, { eventId: ev.id, roundCode: G.code, playerId: "g3" }, mal.H)).error === "verify_required", "no key on her device -> verify_required (admin confirms)");
  ok((await post(`/api/league/${L.code}/confirm`, { eventId: ev.id, roundCode: G.code, playerId: "g3", playerKey: G.sk.g3, proof: { method: "player-key", playerId: "g3", roundCode: G.code } }, { ...mal.H, ...V2 })).error === "rev_required", "current client must send the revision even when confirming");
  E = await evOf(L, ev.id);
  const cMal = await post(`/api/league/${L.code}/confirm`, { eventId: ev.id, ifRev: E.rev, roundCode: G.code, playerId: "g3", playerKey: G.sk.g3 }, { ...mal.H, ...V2 });
  E = await evOf(L, ev.id);
  ok(cMal.ok && E.results[mal.memberId].assoc.method === "player-key", "with her player's key (as her own phone would hold) Mallory confirms her card");
  // Conflicting identities: a second member presents the same (copied) key for a player already associated.
  const dup = await post(`/api/league/${L.code}/submit`, { roundCode: G.code, eventId: ev.id, asPlayerId: "g1", playerKey: G.sk.g1 }, bo.H);
  ok(dup.status === 409 && dup.error === "player_taken", "conflicting identities: a player verified for Cy can't be claimed by Bo even with the key");
  const reassign = await post(`/api/league/${L.code}/submit`, { roundCode: G.code, eventId: ev.id, assign: { g1: "m:" + bo.memberId } }, L.A);
  ok(reassign.conflicts?.includes("Cy Park") && (await evOf(L, ev.id)).results[cy.memberId].playerId === "g1", "even the admin's assignment never silently re-points a verified association");
  // Substitutes.
  await adm(L, "sub.set", { eventId: ev.id, memberId: dee.memberId, name: "Sid Sub", hcp: 6 });
  const SR = await makeRound([{ id: "d1", name: "Sid Sub" }, { id: "d2", name: "Dee Moss" }], [["d1", flat(4)], ["d2", flat(4)]]);
  ok((await post(`/api/league/${L.code}/submit`, { roundCode: SR.code, eventId: ev.id, asPlayerId: "d2", playerKey: SR.sk.d2 }, dee.H)).error === "has_substitute", "a member with a substitute this week can't also file her own card");
  await post(`/api/league/${L.code}/submit`, { roundCode: SR.code, eventId: ev.id }, L.A);
  E = await evOf(L, ev.id);
  ok(E.pending[dee.memberId]?.isSub && E.pending[dee.memberId].subId, "the substitute's card is pending with its own identity");
  ok((await post(`/api/league/${L.code}/confirm`, { eventId: ev.id, roundCode: SR.code, playerId: "d1", playerKey: SR.sk.d1 }, dee.H)).error === "admin_only", "the replaced member can't confirm the substitute's card, even with the key");

  // ================= 2. unresolved score conflicts =================
  const L2 = await league("Conflicts");
  const sid2 = (await adm(L2, "season.save", { season: season() })).seasons[0].id;
  const ev2 = (await adm(L2, "event.save", { event: { seasonId: sid2, date: today, holes: 18 } })).events[0];
  const amy = await legacyGuest(L2, "Amy"); const AMY = { "x-league-token": amy.memberToken };
  const CR = await makeRound([{ id: "a1", name: "Amy" }], [["a1", flat(4)]]);
  const dev2 = await sock(CR.code);
  // Integrity 3: wait for the round's reply to each op instead of a fixed sleep (load-dependent flake).
  const waitOp = async (opId) => { for (let i = 0; i < 400 && !dev2.msgs.some((m) => m.opId === opId && (m.type === "opAck" || m.type === "opConflict")); i++) await sleep(15); };
  dev2.send({ type: "op", op: { opId: "lost-1", kind: "score", playerId: "a1", hole: 7, value: 6, scorer: "dev2", seq: 0, basis: 0 } }); await waitOp("lost-1");
  ok(dev2.msgs.some((m) => m.type === "opConflict" && m.opId === "lost-1"), "setup: a stale edit from a second device conflicts");
  const ver = await (await mf.dispatchFetch(`${base}/api/round/${CR.code}/league-verify`, { method: "POST", body: "{}" })).text();
  ok(!ver.includes("conflicts"), "the conflict indicator is internal (no public route reaches /league-verify)");
  const sc1 = await post(`/api/league/${L2.code}/submit`, { roundCode: CR.code, eventId: ev2.id, asPlayerId: "a1", playerKey: CR.sk.a1 }, AMY);
  ok(sc1.status === 409 && sc1.error === "score_conflict" && /Amy, hole 7/.test(sc1.message), `an unresolved authoritative score conflict refuses the card (${sc1.message})`);
  ok((await post(`/api/league/${L2.code}/submit`, { roundCode: CR.code, eventId: ev2.id, roundState: { conflicts: [] }, conflicts: [] }, L2.A)).error === "score_conflict", "a client can't clear it by sending its own round state");
  dev2.send({ type: "op", op: { opId: "same-1", kind: "score", playerId: "a1", hole: 8, value: 4, scorer: "dev2", seq: 0, basis: 0 } }); await waitOp("same-1");
  const rv = await (await mf.getDurableObjectNamespace("GOLF_ROUND")); const rstub = rv.get(rv.idFromName(CR.code));
  const vNow = await (await rstub.fetch("https://do/league-verify", { method: "POST", body: JSON.stringify({}) })).json();
  ok(vNow.conflicts.length === 1 && vNow.conflicts[0].hole === 7, "a losing edit with the SAME value as stored is not an unresolved conflict");
  dev2.send({ type: "conflictAck", opId: "nope" }); await sleep(100);
  ok((await (await rstub.fetch("https://do/league-verify", { method: "POST", body: "{}" })).json()).conflicts.length === 1, "acknowledging an unknown op clears nothing");
  dev2.send({ type: "conflictAck", opId: "lost-1" });
  for (let i = 0; i < 400 && (await (await rstub.fetch("https://do/league-verify", { method: "POST", body: "{}" })).json()).conflicts.length; i++) await sleep(15);
  const sc2 = await post(`/api/league/${L2.code}/submit`, { roundCode: CR.code, eventId: ev2.id, asPlayerId: "a1", playerKey: CR.sk.a1 }, AMY);
  ok(sc2.ok && sc2.recorded.includes("Amy"), "after 'Use theirs' (conflictAck) the card is eligible");
  // A newer authoritative edit also resolves one.
  dev2.send({ type: "op", op: { opId: "lost-2", kind: "score", playerId: "a1", hole: 9, value: 7, scorer: "dev2", seq: 1, basis: 0 } }); await waitOp("lost-2");
  ok((await post(`/api/league/${L2.code}/submit`, { roundCode: CR.code, eventId: ev2.id }, AMY)).error === "score_conflict", "a new conflict blocks the correction re-submission too");
  const curRev = vNow && 1; void curRev;
  dev2.send({ type: "op", op: { opId: "keep-2", kind: "score", playerId: "a1", hole: 9, value: 7, scorer: "dev2", seq: 2, basis: 1 } }); await waitOp("keep-2");
  // LGCID (assertion corrected): dev2 just had a score ACCEPTED and has never reported its outbox, so its sync status is
  // unknown; the old assertion filed the card as if a phone that never checked in were synced. The conflict itself is
  // resolved (the refusal is now device_unknown, not score_conflict); once dev2 checks in empty, the card files.
  const unk = await post(`/api/league/${L2.code}/submit`, { roundCode: CR.code, eventId: ev2.id }, AMY);
  ok(unk.status === 409 && unk.error === "card_not_ready" && unk.golfers?.[0]?.reason === "device_unknown" && unk.canOverride?.join() === "unverified", `'Keep mine' resolves the conflict; the phone that scored but never checked in is now 'unknown' (${unk.error}/${unk.golfers?.[0]?.reason})`);
  dev2.send({ type: "syncReport", dev: "dev2", pend: {} });
  let kept = null; for (let i = 0; i < 200; i++) { kept = await post(`/api/league/${L2.code}/submit`, { roundCode: CR.code, eventId: ev2.id }, AMY); if (kept.ok) break; await sleep(15); }
  ok(kept?.ok, "'Keep mine' (a winning edit on the cell) resolves it, and the card files once that phone checks in with nothing unsent");
  try { dev2.ws.close(); } catch {}

  // ================= 3. eligibility on every path, finalized, revisions, concurrency =================
  // Event edits under stored cards.
  const evNow = await evOf(L, ev.id);
  const mv = await adm(L, "event.save", { event: { id: ev.id, seasonId: sid, date: addDays(today, 1), holes: 18 } });
  ok(mv.status === 409 && mv.code === "has_results", "moving a week that holds cards to another date is refused");
  const nine = await adm(L, "event.save", { event: { id: ev.id, seasonId: sid, date: today, holes: 9 } });
  ok(nine.status === 409 && nine.code === "has_results", "re-defining a week as 9 holes under 18-hole cards is refused");
  const front = { id: null, name: "Wanaki", holeNums: course18.map((h) => h.num), pars: PARS.map((p, i) => (i === 0 ? 5 : p)), si: SI, yards: null };
  ok((await adm(L, "event.save", { event: { id: ev.id, seasonId: sid, date: today, holes: 18, course: front } })).code === "has_results", "a course whose pars don't match the stored cards is refused");
  const ren = await adm(L, "event.save", { event: { id: ev.id, seasonId: sid, date: today, holes: 18, name: "Week 9", course: evNow.course } });
  ok(ren.ok, "renaming the week is still allowed");
  // Mandatory revisions for the current client (old clients unaffected).
  ok((await adm(L, "result.confirm", { eventId: ev.id, memberId: bo.memberId }, V2)).code === "rev_required", "current client: admin mutation without ifRev -> rev_required");
  ok((await adm(L, "sub.clear", { eventId: ev.id, memberId: dee.memberId }, V2)).code === "rev_required", "…sub.clear too");
  ok((await adm(L, "event.save", { event: { id: ev.id, seasonId: sid, date: today, holes: 18, name: "Week 9b" } }, V2)).code === "rev_required", "…and editing an existing week");
  ok((await post(`/api/league/${L.code}/submit`, { roundCode: G.code, eventId: ev.id }, { ...L.A, ...V2 })).error === "rev_required", "…and filing a round into a chosen week");
  // Concurrency: five simultaneous official mutations against the same revision -> exactly one applies.
  let r0 = (await evOf(L, ev.id)).rev;
  const race = await Promise.all([
    adm(L, "result.confirm", { eventId: ev.id, memberId: bo.memberId, ifRev: r0 }, V2),
    adm(L, "result.confirm", { eventId: ev.id, memberId: dee.memberId, ifRev: r0 }, V2),
    adm(L, "result.remove", { reason: "Committee ruling (test)", eventId: ev.id, memberId: mal.memberId, ifRev: r0 }, V2),
    adm(L, "sub.clear", { reason: "Committee ruling (test)", eventId: ev.id, memberId: dee.memberId, ifRev: r0 }, V2),
    adm(L, "event.finalize", { eventId: ev.id, ifRev: r0 }, V2),
  ]);
  const wins = race.filter((x) => x.ok).length, stale = race.filter((x) => x.code === "stale").length;
  ok(wins === 1 && stale >= 3, `simultaneous official mutations at one revision: exactly one applies (${race.map((x) => x.ok ? "ok" : x.code).join(",")})`);
  E = await evOf(L, ev.id);
  ok(E.rev === r0 + 1 || E.rev === r0 + 2, `revision advanced once per applied change (${r0} -> ${E.rev})`);
  // Two admins confirming everything at once with the displayed revision.
  r0 = E.rev;
  const both = await Promise.all([adm(L, "result.confirm", { eventId: ev.id, all: true, ifRev: r0 }, V2), adm(L, "result.confirm", { eventId: ev.id, all: true, ifRev: r0 }, V2)]);
  ok(both.filter((x) => x.ok).length === 1 && both.some((x) => x.code === "stale"), "two admins 'Confirm all' at once: one applies, the other is told it is stale");
  // Finalize vs a member confirmation racing.
  const L3 = await league("Race"); const sid3 = (await adm(L3, "season.save", { season: season() })).seasons[0].id;
  const ev3 = (await adm(L3, "event.save", { event: { seasonId: sid3, date: today, holes: 18 } })).events[0];
  const p1 = await legacyGuest(L3, "Pat One"), p2 = await legacyGuest(L3, "Pam Two");
  const R3 = await makeRound([{ id: "x1", name: "Pat One" }, { id: "x2", name: "Pam Two" }], [["x1", flat(4)], ["x2", flat(5)]]);
  await post(`/api/league/${L3.code}/submit`, { roundCode: R3.code, eventId: ev3.id, asPlayerId: "x1", playerKey: R3.sk.x1 }, { "x-league-token": p1.memberToken });
  const rr = (await get(`/api/league/${L3.code}/state`, L3.A)).events[0].rev;
  const [fz, cf] = await Promise.all([
    post(`/api/league/${L3.code}/admin`, { op: "event.finalize", eventId: ev3.id, ifRev: rr }, { ...L3.A, ...V2 }),
    post(`/api/league/${L3.code}/confirm`, { eventId: ev3.id, ifRev: rr, roundCode: R3.code, playerId: "x2", playerKey: R3.sk.x2 }, { "x-league-token": p2.memberToken, ...V2 }),
  ]);
  ok([fz, cf].filter((x) => x.ok).length === 1, `finalize racing a member confirmation: exactly one applies (${fz.ok ? "finalize" : fz.code} / ${cf.ok ? "confirm" : cf.error})`);
  // Finalized restrictions on the new paths.
  const E3 = (await get(`/api/league/${L3.code}/state`, L3.A)).events[0];
  if (!E3.finalizedAt) await post(`/api/league/${L3.code}/admin`, { op: "event.finalize", eventId: ev3.id, ifRev: E3.rev }, { ...L3.A, ...V2 });
  const F3 = (await get(`/api/league/${L3.code}/state`, L3.A)).events[0];
  ok(!!F3.finalizedAt, "setup: week finalized");
  ok((await post(`/api/league/${L3.code}/submit`, { roundCode: R3.code, eventId: ev3.id, ifRev: F3.rev }, { ...L3.A, ...V2 })).error === "finalized", "file-by-code into a final week is refused");
  ok((await post(`/api/league/${L3.code}/confirm`, { eventId: ev3.id, ifRev: F3.rev, roundCode: R3.code, playerId: "x2", playerKey: R3.sk.x2 }, { "x-league-token": p2.memberToken })).error === "finalized", "confirming into a final week is refused");
  ok((await post(`/api/league/${L3.code}/admin`, { op: "event.save", event: { id: ev3.id, seasonId: sid3, date: today, holes: 9 }, ifRev: F3.rev }, { ...L3.A, ...V2 })).code === "finalized", "redefining a final week is refused");

  // ================= 4. admin file-by-code =================
  const L4 = await league("File by code"); const sid4 = (await adm(L4, "season.save", { season: season() })).seasons[0].id;
  await adm(L4, "event.save", { event: { seasonId: sid4, date: today, holes: 18, name: "Today" } });
  const evs4 = (await adm(L4, "event.save", { event: { seasonId: sid4, date: addDays(today, -7), holes: 18, name: "Last week" } })).events;
  const evLast = evs4.find((e) => e.name === "Last week"), evToday = evs4.find((e) => e.name === "Today");
  const q = await legacyGuest(L4, "Quinn");
  const R4 = await makeRound([{ id: "q1", name: "Quinn" }, { id: "q2", name: "Visitor" }], [["q1", flat(4)], ["q2", flat(4)]]);
  const f1 = await post(`/api/league/${L4.code}/submit`, { roundCode: R4.code.toLowerCase(), eventId: evLast.id, ifRev: evLast.rev }, { ...L4.A, ...V2 });
  ok(f1.status === 400 || f1.error === "date_mismatch", "file-by-code into a week on another date: eligibility applies (date)");
  const f2 = await post(`/api/league/${L4.code}/submit`, { reason: "Committee ruling (test)", roundCode: R4.code, eventId: evLast.id, ifRev: evLast.rev, override: ["date"] }, { ...L4.A, ...V2 });
  ok(f2.ok && f2.pending.includes("Quinn") && f2.matched === 0 && f2.unmatched.includes("Visitor"), "admin override files the round into the CHOSEN week; the name match is only a suggestion");
  const E4 = (await get(`/api/league/${L4.code}/state`, L4.A)).events.find((e) => e.id === evLast.id);
  ok(E4.audit.some((a) => a.op === "eligibility.override" && a.roundCode === R4.code) && E4.audit.some((a) => a.op === "result.propose"), "override and proposal are in the week's audit");
  ok(!(await get(`/api/league/${L4.code}/state`, L4.A)).events.find((e) => e.id === evToday.id).pending?.[q.memberId], "nothing landed in the other week on the same round");
  const f3 = await post(`/api/league/${L4.code}/submit`, { roundCode: R4.code, eventId: evLast.id, ifRev: E4.rev - 1 }, { ...L4.A, ...V2 });
  ok(f3.error === "stale", "file-by-code with a stale revision is refused");
  const short = await makeRound([{ id: "s1", name: "Quinn" }], [["s1", flat(4).map((v, i) => (i < 9 ? v : null))]]);
  const nineL = await adm(L4, "event.save", { event: { seasonId: sid4, date: today, holes: 9, name: "Nine" } });
  const evNine = nineL.events.find((e) => e.name === "Nine");
  ok((await post(`/api/league/${L4.code}/submit`, { roundCode: short.code, eventId: evNine.id, ifRev: evNine.rev }, { ...L4.A, ...V2 })).error === "hole_count", "file-by-code: an 18-hole round can't fill a 9-hole week (never overridable)");
  // LGSCHED9: while that round's card waits in the other week it can't ALSO be filed into this week (no double credit);
  // the commissioner rejects it there first, then the original check below (name-only never official) still applies.
  const dc = await post(`/api/league/${L4.code}/submit`, { roundCode: R4.code, eventId: evToday.id }, { "x-league-token": q.memberToken, ...V2 });
  ok(dc.status === 409 && dc.error === "double_credit", "LGSCHED9: a round awaiting confirmation in another week can't be credited to a second week");
  { const E4b = (await get(`/api/league/${L4.code}/state`, L4.A)).events.find((e) => e.id === evLast.id); await adm(L4, "result.reject", { eventId: evLast.id, memberId: q.memberId, ifRev: E4b.rev }, V2); }
  const qm = await post(`/api/league/${L4.code}/submit`, { roundCode: R4.code, eventId: evToday.id }, { "x-league-token": q.memberToken, ...V2 });
  ok(qm.ok && qm.matched === 0 && qm.pending.includes("Quinn"), "a member choosing a week can't make a name-only card official either");
  ok((await post(`/api/league/${L4.code}/submit`, { roundCode: R4.code, eventId: evLast.id, override: ["date"] }, { "x-league-token": q.memberToken })).error === "date_mismatch", "members can't override eligibility");
}

try { await run(); } catch (e) { FAIL++; console.log("  FAIL: exception", e?.stack || e); }
console.log(`Integrity 2 leagues: ${PASS} passed, ${FAIL} failed`);
await mf.dispose();
process.exit(FAIL ? 1 : 0);
