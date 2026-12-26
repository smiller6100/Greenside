// P4 leagues — Worker + League Durable Object endpoint tests (real worker bundle under miniflare, real GolfRound
// rounds scored over the real socket protocol). Covers: create/join/info, member tokens, admin-only edits with
// permission DENIAL (no credential, member credential, wrong secret), seasons/events/roster/flights/subs
// validation, authoritative round submission (scores read from the GolfRound, never the client), event
// matching by date, re-submission rules, submission restricted to golfers IN the round (or the admin), claim-only
// roster ownership, own-card-official / teammates-pending attribution (full adversarial set: p4_league_integrity_test),
// per-event locks (snapshot at first result, roster edits leave the week unchanged, re-lock, finalize/reopen),
// weekly + season standings, test/prod isolation, and the
// legacy /standings shape. Run: node worker/p4_league_do_test.mjs (after building worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status, _t: t.slice(0, 200) }; } };
const post = (p, body, headers = {}) => mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.40", ...headers }, body: JSON.stringify(body) }).then(J);
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const get = (p, headers = {}) => mf.dispatchFetch(base + p, { headers }).then(J);

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const course = PARS.map((par, i) => ({ num: i + 1, par, yards: 380, si: SI[i] }));
const HOST = {}; // round code -> host token (a round's creator device holds it)
async function makeRound(players, rows) {
  const r = await post("/api/round", { name: "League night", noClubAssist: true, courseName: "Wanaki GC", players, course, formats: { net: true }, handicapMode: "perHole" });
  const ws = (await mf.dispatchFetch(`${base}/api/round/${r.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept(); await sleep(30);
  for (const [pid, arr] of rows) arr.forEach((v, i) => { if (v != null) ws.send(JSON.stringify({ type: "score", playerId: pid, hole: i + 1, strokes: v })); });
  // Integrity 3: wait for the round's AUTHORITATIVE state, never a fixed sleep (a fixed sleep was the load-dependent flake).
  const until = async (pred) => { for (let i = 0; i < 400; i++) { const s = await get(`/api/round/${r.code}`); if (pred(s)) return s; await sleep(20); } return null; };
  const cnt = (s) => Object.values(s.scores || {}).reduce((n, c) => n + Object.keys(c || {}).length, 0);
  const want = rows.reduce((n, [, arr]) => n + arr.filter((v) => v != null).length, 0);
  await until((s) => cnt(s) >= want); try { ws.close(); } catch {}
  HOST[r.code] = r.adminToken;
  return r.code;
}
const flat = (n) => Array(18).fill(n);
const plus = (base, extra) => base.map((v, i) => (i < extra ? v + 1 : v)); // +1 on the first `extra` holes
const today = new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);

async function run() {
  console.log("P4 leagues — League DO endpoints");
  // ---- create + join ----
  const CH = await creatorH(); // P10-A: the signed-in creator is the commissioner account
  const c = await post("/api/league/create", { name: "Thursday Men's", env: "test" }, CH);
  ok(c.ok && /^[A-Z0-9]{5}$/.test(c.code) && c.adminSecret?.length === 16, "create returns a code + admin secret");
  const code = c.code; const ADMIN = { "x-league-admin": c.adminSecret, ...CH };
  const info = await get(`/api/league/${code}/info`);
  ok(info.ok && info.name === "Thursday Men's" && info.memberCount === 0 && !("members" in info), "public info: name + member count only (no roster)");
  // P10-A2: self-service joining needs a verified GS2 account — signed out, or with a secret that doesn't verify → 401.
  const anon = await post(`/api/league/${code}/join`, { name: "Anon Golfer", hcp: 9 });
  ok(anon.status === 401 && anon.error === "account-required" && !anon.memberToken, "signed-out join → 401 account-required (no spot, no token)");
  const SA = await creatorH("Sam Host");
  const badSecret = await post(`/api/league/${code}/join`, { name: "Anon Golfer" }, { "x-account-id": SA["x-account-id"], "x-account-secret": "x".repeat(32) });
  ok(badSecret.status === 401 && badSecret.error === "account-required", "join with an account id whose secret doesn't verify → 401");
  const anonClaim = await post(`/api/league/${code}/join`, { claim: "ABCDEFGHJKLM" });
  ok(anonClaim.status === 401 && anonClaim.error === "account-required", "signed-out invite (claim) join → 401 before the claim is even looked at");
  ok((await get(`/api/league/${code}/info`)).memberCount === 0, "…and the refused joins added nobody");
  const jSam = await post(`/api/league/${code}/join`, { name: "Sam Host", hcp: 10.2 }, SA);
  ok(jSam.ok && jSam.memberToken && jSam.memberId, "join issues a member id + private member token");
  const SAM = { "x-league-token": jSam.memberToken, ...SA }; // P10-D: an account-bound spot acts with its account
  const dup = await post(`/api/league/${code}/join`, { name: " sam  host " }, await creatorH("Other Sam"));
  ok(!dup.ok && dup.status === 409 && dup.error === "name_taken", "a second device can't take a joined member's name");
  // The body's accountId is never trusted: the spot binds to the VERIFIED account, never to the one named in the body.
  const VIC = await creatorH("Victim"), SP = await creatorH("Spoofer");
  const spoof = await post(`/api/league/${code}/join`, { name: "Spoofer", accountId: VIC["x-account-id"] }, SP);
  const vic = await post(`/api/league/${code}/join`, { name: "Victim" }, VIC);
  const spAgain = await post(`/api/league/${code}/join`, { name: "ignored" }, SP);
  ok(spoof.ok && vic.ok && vic.memberId !== spoof.memberId && spAgain.memberId === spoof.memberId, "an unverified accountId in the body is ignored (never bound)");
  await post(`/api/league/${code}/admin`, { op: "member.remove", memberId: vic.memberId }, ADMIN);

  // ---- permission denial ----
  ok((await get(`/api/league/${code}/state`)).status === 403, "state without a credential → 403");
  ok((await get(`/api/league/${code}/state`, { "x-league-token": "nope" })).status === 403, "state with a bad member token → 403");
  ok((await get(`/api/league/${code}/state`, { "x-league-admin": "WRONGWRONGWRONG1" })).status === 403, "state with a wrong admin secret → 403");
  const ms = await get(`/api/league/${code}/state`, SAM);
  ok(ms.ok && ms.role === "member" && ms.me === jSam.memberId, "member can view (role member, me = own id)");
  ok(!JSON.stringify(ms).includes(jSam.memberToken) && !JSON.stringify(ms).includes(c.adminSecret), "state never leaks member tokens or the admin secret");
  const seasonBody = { season: { name: "Summer 2026", start: addDays(today, -30), end: addDays(today, 60), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 1, flightMode: "bands", bands: [{ name: "A", max: 9.9 }, { name: "B", max: null }], subsCount: true } };
  ok((await post(`/api/league/${code}/admin`, { op: "season.save", ...seasonBody })).status === 403, "admin edit with no credential → 403");
  ok((await post(`/api/league/${code}/admin`, { op: "season.save", ...seasonBody }, SAM)).status === 403, "admin edit with a MEMBER token → 403 (members view, admins edit)");
  ok((await post(`/api/league/${code}/admin`, { op: "season.save", ...seasonBody }, { "x-league-admin": c.adminSecret.slice(0, 15) + (c.adminSecret.endsWith("X") ? "Y" : "X") })).status === 403, "admin edit with a near-miss secret → 403");
  ok((await get(`/api/league/${code}/state`, SAM)).seasons.length === 0, "denied edits changed nothing");

  // ---- seasons ----
  const bad = await post(`/api/league/${code}/admin`, { op: "season.save", season: { ...seasonBody.season, end: addDays(today, -90) } }, ADMIN);
  ok(!bad.ok && bad.status === 400 && /end/.test(bad.error), "season validation: end before start rejected");
  const s1 = await post(`/api/league/${code}/admin`, { op: "season.save", ...seasonBody }, ADMIN);
  ok(s1.ok && s1.role === "admin" && s1.seasons.length === 1, "admin creates a season");
  const sid = s1.seasons[0].id;
  ok(s1.seasons[0].format === "net" && s1.seasons[0].dropWorst === 1 && s1.seasons[0].flightMode === "bands", "season settings stored");

  // ---- roster ----
  for (const [name, hcp] of [["Bo Lee", 4], ["Cy Park", 12], ["Dee Moss", 22], ["Eli Ray", 8]]) {
    const r = await post(`/api/league/${code}/admin`, { op: "member.save", member: { name, hcp } }, ADMIN);
    ok(r.ok, `admin adds ${name}`);
  }
  const dupM = await post(`/api/league/${code}/admin`, { op: "member.save", member: { name: "bo lee", hcp: 3 } }, ADMIN);
  ok(!dupM.ok && /already/.test(dupM.error), "duplicate roster name rejected");
  let st = await get(`/api/league/${code}/state`, ADMIN);
  const M = Object.fromEntries(st.members.map((m) => [m.name, m]));
  ok(M["Bo Lee"].hcpSource === "league" && M["Sam Host"].hcpSource === "gs2", "handicap source recorded (league-entered vs GS2 index at join)");
  const fl = st.computed[sid].flights;
  ok(fl[M["Bo Lee"].id] === "A" && fl[M["Sam Host"].id] === "B" && fl[M["Eli Ray"].id] === "A" && fl[M["Dee Moss"].id] === "B", "flights assigned by handicap band (A ≤ 9.9)");
  // A roster position is NOT claimable by name: the admin issues a claim credential (link / QR / code).
  const byName = await post(`/api/league/${code}/join`, { name: "Bo Lee" }, await creatorH("Bo Impostor"));
  ok(!byName.ok && byName.status === 409 && byName.error === "claim_required", "joining with the code + a roster name does NOT take that position (claim_required)");
  const inv = await post(`/api/league/${code}/admin`, { op: "member.invite", memberId: M["Bo Lee"].id }, ADMIN);
  ok(inv.ok && /^[A-Z2-9]{12}$/.test(inv.claim.code), "admin issues a claim code for Bo's position");
  const BA = await creatorH("Bo Lee");
  const jBo = await post(`/api/league/${code}/join`, { claim: inv.claim.code }, BA);
  const BO = { "x-league-token": jBo.memberToken, ...BA };
  ok(jBo.ok && jBo.memberId === M["Bo Lee"].id, "Bo claims his roster spot with the admin-issued code");
  ok(!(await post(`/api/league/${code}/join`, { claim: inv.claim.code }, await creatorH("Late Bo"))).ok, "…the code works only once");
  await post(`/api/league/${code}/admin`, { op: "member.remove", memberId: (st.members.find((m) => m.name === "Spoofer")).id }, ADMIN);

  // ---- events ----
  const evBad = await post(`/api/league/${code}/admin`, { op: "event.save", event: { seasonId: sid, date: addDays(today, 200), holes: 18 } }, ADMIN);
  ok(!evBad.ok && /within the season/.test(evBad.error), "event outside the season rejected");
  const evBad2 = await post(`/api/league/${code}/admin`, { op: "event.save", event: { seasonId: sid, date: today, holes: 9, course: { name: "Wanaki GC", holeNums: course.map((h) => h.num), pars: PARS } } }, ADMIN);
  ok(!evBad2.ok && /18 holes/.test(evBad2.error), "layout hole count must match the event's holes");
  const pick = { id: "c1", name: "Wanaki GC", teeName: "Blue", layout: "18", holeNums: course.map((h) => h.num), pars: PARS, si: SI, yards: course.map(() => 380), rating: null, slope: null };
  const e1 = await post(`/api/league/${code}/admin`, { op: "event.save", event: { seasonId: sid, date: today, holes: 18, course: pick, name: "Week 3" } }, ADMIN);
  ok(e1.ok && e1.events.length === 1 && e1.events[0].course.teeName === "Blue", "admin schedules an event with course + tee");
  const e0 = await post(`/api/league/${code}/admin`, { op: "event.save", event: { seasonId: sid, date: addDays(today, -7), holes: 18, course: pick } }, ADMIN);
  const ev1 = e0.events.find((e) => e.date === today).id, ev0 = e0.events.find((e) => e.date === addDays(today, -7)).id;
  ok((await post(`/api/league/${code}/admin`, { op: "event.save", event: { seasonId: sid, date: today, holes: 18 } }, SAM)).status === 403, "member cannot schedule events");

  // ---- substitutes ----
  ok(!(await post(`/api/league/${code}/admin`, { op: "sub.set", eventId: ev1, memberId: M["Dee Moss"].id, name: "Cy Park", hcp: 5 }, ADMIN)).ok, "a roster member can't be a substitute");
  const sub = await post(`/api/league/${code}/admin`, { op: "sub.set", eventId: ev1, memberId: M["Dee Moss"].id, name: "Sid Sub", hcp: 6 }, ADMIN);
  ok(sub.ok && sub.events.find((e) => e.id === ev1).subs[0].name === "Sid Sub", "admin sets a substitute for one event");
  ok((await post(`/api/league/${code}/admin`, { op: "sub.set", eventId: ev1, memberId: M["Cy Park"].id, name: "X", hcp: 1 }, SAM)).status === 403, "member cannot set substitutes");

  // ---- submission ----
  // Group 1: Sam (idx 10.2 → CH 10), Bo (4), Sid Sub for Dee (6), and a stranger.
  const r1 = await makeRound([{ id: "p1", name: "Sam Host", hcp: 30 }, { id: "p2", name: "Bo Lee", hcp: 0 }, { id: "p3", name: "Sid Sub", hcp: 0 }, { id: "p4", name: "Guest Gary", hcp: 5 }],
    [["p1", plus(flat(4), 12)], ["p2", plus(flat(4), 6)], ["p3", plus(flat(4), 10)], ["p4", flat(4)]]);
  ok((await post(`/api/league/${code}/submit`, { roundCode: r1, localDate: today })).status === 403, "submit without a member credential → 403");
  // Integrity: a name alone never makes a card official — Sam submits from the device that ran the round (host token,
  // his own roster name on the declared player).
  const sbName = await post(`/api/league/${code}/submit`, { roundCode: r1, localDate: today }, SAM);
  ok(sbName.ok && sbName.matched === 0 && sbName.pending.includes("Sam Host"), "a matching name with no round credential is only pending (admin confirms)");
  await post(`/api/league/${code}/admin`, { op: "result.reject", eventId: ev1, memberId: jSam.memberId }, ADMIN);
  const sb1 = await post(`/api/league/${code}/submit`, { roundCode: r1, localDate: today, asPlayerId: "p1", roundToken: HOST[r1], entries: [{ name: "Sam Host", netToPar: -40 }] }, SAM);
  ok(sb1.ok && sb1.eventId === ev1 && sb1.matched === 1 && sb1.recorded[0] === "Sam Host" && sb1.pending.includes("Bo Lee") && sb1.pending.includes("Sid Sub"), `member submits: their OWN card is official; Bo + the sub await confirmation (${JSON.stringify(sb1)})`);
  const cAll = await post(`/api/league/${code}/admin`, { op: "result.confirm", eventId: ev1, all: true }, ADMIN);
  ok(cAll.ok && cAll.confirmed === 2, "admin confirms the two pending cards");
  ok(sb1.unmatched.includes("Guest Gary"), "non-members are reported as unmatched");
  st = await get(`/api/league/${code}/state`, SAM);
  const evS = st.events.find((e) => e.id === ev1);
  const samR = evS.results[jSam.memberId];
  ok(samR.gross === 72 + 12 && samR.courseHcp === 10 && samR.toParNet === 2, `result from the AUTHORITATIVE round, league handicap applied (gross ${samR.gross}, net ${samR.toParNet}); client totals ignored`);
  ok(samR.scores.length === 18 && samR.pops.reduce((a, b) => a + b, 0) === 10, "per-hole card stored for the scorecard view");
  const deeR = evS.results[M["Dee Moss"].id];
  ok(deeR && deeR.isSub && deeR.playedBy === "Sid Sub" && deeR.courseHcp === 6 && deeR.toParNet === 4, "sub's card filed under the member with the sub's handicap");
  // Weekly board per flight: A = Bo (+2 net) ; B = Sam +2, Dee(sub) +4
  const boards = st.computed[sid].boards[ev1];
  const A = boards.find((b) => b.flight === "A"), B = boards.find((b) => b.flight === "B");
  ok(A.rows[0].name === "Bo Lee" && A.rows[0].points === 10, "flight A weekly board: Bo wins 10");
  ok(B.rows[0].name === "Sam Host" && B.rows[0].points === 10 && B.rows[1].name === "Dee Moss" && B.rows[1].isSub && B.rows[1].points === 8, "flight B weekly board: Sam 1st, Dee (via sub) 2nd");
  // Group 2 via admin: Cy (12 → net +6) and Eli (8 → net +3)
  const r2 = await makeRound([{ id: "q1", name: "Cy Park", hcp: 0 }, { id: "q2", name: "Eli Ray", hcp: 0 }], [["q1", plus(flat(4), 18)], ["q2", plus(flat(4), 11)]]);
  const sb2 = await post(`/api/league/${code}/submit`, { roundCode: r2, localDate: today, assign: { q1: "m:" + M["Cy Park"].id, q2: "m:" + M["Eli Ray"].id } }, ADMIN);
  ok(sb2.ok && sb2.matched === 2, "admin can submit a group's round");
  // Re-submit attempts
  const r3 = await makeRound([{ id: "z1", name: "Sam Host", hcp: 0 }], [["z1", flat(3)]]);
  const sb3 = await post(`/api/league/${code}/submit`, { roundCode: r3, localDate: today }, SAM);
  ok(sb3.ok && sb3.matched === 0 && sb3.kept.includes("Sam Host"), "a member can't overwrite an existing result with a different round");
  const sb1b = await post(`/api/league/${code}/submit`, { roundCode: r1, localDate: today }, BO);
  ok(sb1b.ok && sb1b.matched === 3, "re-submitting the SAME round (after a correction) updates it");
  ok((await post(`/api/league/${code}/submit`, { roundCode: r1, localDate: addDays(today, 3) }, SAM)).error === "no_event", "no event on that date → no_event");
  ok((await post(`/api/league/${code}/submit`, { roundCode: r1, localDate: addDays(today, -7) }, SAM)).error === "date_mismatch", "a round can't fill a different week's event");
  ok((await post(`/api/league/${code}/submit`, { roundCode: "ZZZZ", localDate: today }, SAM)).status === 404, "unknown round → 404");

  // ---- submission restricted to golfers IN the round (or the admin) ----
  const nip = await post(`/api/league/${code}/submit`, { roundCode: r2, localDate: today }, SAM);
  ok(nip.status === 403 && nip.error === "not_in_round" && nip.message === "Only a golfer in this round or a league admin can submit it.", `a member who is NOT a player in the round → 403 with a clear message (${JSON.stringify(nip)})`);
  const nipB = await post(`/api/league/${code}/submit`, { roundCode: r2, localDate: today }, BO);
  ok(nipB.status === 403 && nipB.error === "not_in_round", "…the same for any other non-player member");
  const okP = await post(`/api/league/${code}/submit`, { roundCode: r1, localDate: today }, BO);
  ok(okP.ok && okP.matched === 3, "a member who IS a player in the round may submit it");
  const okA = await post(`/api/league/${code}/submit`, { roundCode: r2, localDate: today, assign: { q1: "m:" + M["Cy Park"].id, q2: "m:" + M["Eli Ray"].id } }, ADMIN);
  ok(okA.ok && okA.matched === 2, "the league admin may submit a round they did not play in");
  // The player check reads the round's OWN players (server-side) — a forged roundState is never accepted from the client.
  const forged = await post(`/api/league/${code}/submit`, { roundCode: r2, localDate: today, roundState: { players: [{ id: "x", name: "Sam Host" }] } }, SAM);
  ok(forged.status === 403, "client-supplied round state is ignored (player check uses the authoritative round)");

  // ---- per-event lock: handicap index + flight snapshotted when results are recorded ----
  st = await get(`/api/league/${code}/state`, ADMIN);
  let evL = st.events.find((e) => e.id === ev1);
  ok(evL.lock && evL.lock.by === "auto" && evL.lock.members[jSam.memberId].hcp === 10.2 && evL.lock.members[jSam.memberId].flight === "B" && !evL.finalizedAt, "first recorded result locks the week (Sam: index 10.2, flight B)");
  ok(!st.events.find((e) => e.id === ev0).lock, "a week with no results recorded is not locked");
  const boardKey = (bs) => JSON.stringify(bs.map((b) => [b.flight, b.rows.map((r) => [r.memberId, r.pos, r.display, r.points])]));
  const lockedBoard = boardKey(st.computed[sid].boards[ev1]);
  const lockedSeason = JSON.stringify(st.computed[sid].standings.flights.flatMap((f) => f.rows.map((r) => [r.memberId, r.perEvent.find((p) => p.eventId === ev1)?.points])).sort());
  // Roster edit AFTER the week: Sam's index drops to 2.0 (flight A, course handicap 2).
  const ed = await post(`/api/league/${code}/admin`, { op: "member.save", member: { id: jSam.memberId, name: "Sam Host", hcp: 2 } }, ADMIN);
  ok(ed.ok && ed.computed[sid].flights[jSam.memberId] === "B", "default flights are fixed for the season: Sam's lower index does NOT move him out of flight B");
  ok(ed.seasons[0].flightOf && ed.seasons[0].flightOf[jSam.memberId] === "B" && ed.seasons[0].flightOf[M["Bo Lee"].id] === "A", "fixed flights stored on the season once its first week locked (from that week's flights)");
  ok(boardKey(ed.computed[sid].boards[ev1]) === lockedBoard, "…but that week's leaderboard is unchanged (locked flight + handicap)");
  ok(JSON.stringify(ed.computed[sid].standings.flights.flatMap((f) => f.rows.map((r) => [r.memberId, r.perEvent.find((p) => p.eventId === ev1)?.points])).sort()) === lockedSeason, "…and so is its contribution to the season standings");
  // A re-submission of the same round after the edit still scores off the locked index.
  await post(`/api/league/${code}/submit`, { roundCode: r1, localDate: today }, SAM);
  st = await get(`/api/league/${code}/state`, ADMIN);
  ok(st.events.find((e) => e.id === ev1).results[jSam.memberId].courseHcp === 10 && boardKey(st.computed[sid].boards[ev1]) === lockedBoard, "re-submitting after the edit uses the LOCKED index (course handicap 10, not 2)");
  // A member added after the lock is snapshotted when their own result is first recorded.
  const fay = await post(`/api/league/${code}/admin`, { op: "member.save", member: { name: "Fay Late", hcp: 3 } }, ADMIN);
  const fayId = fay.members.find((m) => m.name === "Fay Late").id;
  const rF = await makeRound([{ id: "f1", name: "Fay Late", hcp: 0 }], [["f1", plus(flat(4), 30)]]);
  await post(`/api/league/${code}/submit`, { roundCode: rF, localDate: today, assign: { f1: "m:" + fayId } }, ADMIN);
  st = await get(`/api/league/${code}/state`, ADMIN);
  evL = st.events.find((e) => e.id === ev1);
  ok(evL.lock.members[fayId]?.hcp === 3 && evL.lock.members[jSam.memberId].hcp === 10.2, "a member added after the lock joins the snapshot at their first result; existing entries untouched");
  await post(`/api/league/${code}/admin`, { op: "result.remove", reason: "Committee ruling (test)", eventId: ev1, memberId: fayId }, ADMIN);
  await post(`/api/league/${code}/admin`, { op: "member.remove", memberId: fayId }, ADMIN);
  // Admin re-lock from the current roster (not finalized): Sam plays off index 2 (course handicap 2), flight still B (fixed).
  ok((await post(`/api/league/${code}/admin`, { op: "event.relock", eventId: ev1 }, SAM)).status === 403, "member cannot re-lock");
  const rl = await post(`/api/league/${code}/admin`, { op: "event.relock", reason: "Handicaps revised (test)", eventId: ev1 }, ADMIN);
  const rlSam = rl.events.find((e) => e.id === ev1).results[jSam.memberId];
  ok(rl.ok && rl.events.find((e) => e.id === ev1).lock.by === "admin" && rlSam.courseHcp === 2 && rlSam.toParNet === 10 && rlSam.gross === 84, `re-lock re-scores the week from the current roster (CH 2, net +10, gross kept 84)`);
  ok(rl.computed[sid].boards[ev1].find((b) => b.flight === "B").rows.some((r) => r.memberId === jSam.memberId), "…and Sam stays in flight B (flights fixed for the season)");
  // Weekly re-flighting option: the same re-lock now moves Sam to flight A from his index that week.
  const wk = await post(`/api/league/${code}/admin`, { op: "season.save", season: { ...seasonBody.season, id: sid, flightBasis: "weekly" } }, ADMIN);
  ok(wk.ok && wk.seasons[0].flightBasis === "weekly" && wk.computed[sid].flights[jSam.memberId] === "A", "option 'Re-flight each week': current flights follow the index (Sam A)");
  ok(wk.computed[sid].boards[ev1].find((b) => b.flight === "B").rows.some((r) => r.memberId === jSam.memberId), "…but the locked week keeps Sam in flight B until it is re-locked");
  const rlw = await post(`/api/league/${code}/admin`, { op: "event.relock", reason: "Handicaps revised (test)", eventId: ev1 }, ADMIN);
  ok(rlw.computed[sid].boards[ev1].find((b) => b.flight === "A").rows.some((r) => r.memberId === jSam.memberId), "…re-locking the week re-flights Sam to A");
  const back = await post(`/api/league/${code}/admin`, { op: "season.save", season: { ...seasonBody.season, id: sid } }, ADMIN);
  ok(back.seasons[0].flightBasis === "fixed" && back.computed[sid].flights[jSam.memberId] === "A", "back to fixed: flights re-drawn once from current indexes (a flight set-up change)");
  // Admin moves one golfer between fixed flights; then re-flights everyone from current indexes.
  const mvF = await post(`/api/league/${code}/admin`, { op: "member.save", member: { id: jSam.memberId, name: "Sam Host", flight: "B", seasonId: sid } }, ADMIN);
  ok(mvF.computed[sid].flights[jSam.memberId] === "B" && mvF.members.find((m) => m.id === jSam.memberId).hcp === 2, "admin moves Sam to flight B (stored on the season; index untouched)");
  ok(!(await post(`/api/league/${code}/admin`, { op: "member.save", member: { id: jSam.memberId, name: "Sam Host", flight: "Z", seasonId: sid } }, ADMIN)).ok, "moving to a flight the season doesn't offer is refused");
  ok((await post(`/api/league/${code}/admin`, { op: "season.reflight", seasonId: sid }, SAM)).status === 403, "member cannot re-flight the season");
  const rf = await post(`/api/league/${code}/admin`, { op: "season.reflight", seasonId: sid }, ADMIN);
  ok(rf.ok && rf.computed[sid].flights[jSam.memberId] === "A", "re-flight everyone from current handicaps puts Sam (2.0) in A");
  await post(`/api/league/${code}/admin`, { op: "member.save", member: { id: jSam.memberId, name: "Sam Host", flight: "B", seasonId: sid } }, ADMIN);
  // Restore Sam and re-lock back to the original snapshot.
  await post(`/api/league/${code}/admin`, { op: "member.save", member: { id: jSam.memberId, name: "Sam Host", hcp: 10.2 } }, ADMIN);
  const rl2 = await post(`/api/league/${code}/admin`, { op: "event.relock", reason: "Handicaps revised (test)", eventId: ev1 }, ADMIN);
  ok(boardKey(rl2.computed[sid].boards[ev1]) === lockedBoard, "re-lock after restoring the roster reproduces the original week exactly");
  // Finalize: lock frozen; member submissions refused; re-lock refused; admin can reopen.
  ok((await post(`/api/league/${code}/admin`, { op: "event.finalize", eventId: ev1 }, SAM)).status === 403, "member cannot finalize");
  const fin = await post(`/api/league/${code}/admin`, { op: "event.finalize", eventId: ev1 }, ADMIN);
  ok(fin.ok && fin.events.find((e) => e.id === ev1).finalizedAt > 0, "admin finalizes the week");
  const relFin = await post(`/api/league/${code}/admin`, { op: "event.relock", reason: "Handicaps revised (test)", eventId: ev1 }, ADMIN);
  ok(!relFin.ok && relFin.status === 409 && relFin.code === "finalized" && /Reopen/.test(relFin.error), "re-lock is refused once the week is finalized (one lifecycle policy)");
  const subFin = await post(`/api/league/${code}/submit`, { roundCode: r1, localDate: today }, SAM);
  ok(subFin.status === 409 && subFin.error === "finalized", "a member can't submit to a finalized week");
  const edFin = await post(`/api/league/${code}/admin`, { op: "event.save", event: { id: ev1, seasonId: sid, date: today, holes: 18, course: pick, name: "Week 3" } }, ADMIN);
  ok(edFin.events.find((e) => e.id === ev1).finalizedAt && edFin.events.find((e) => e.id === ev1).lock, "editing the event keeps its lock + finalized state");
  const reoNo = await post(`/api/league/${code}/admin`, { op: "event.reopen", eventId: ev1 }, ADMIN);
  ok(!reoNo.ok && /reason/.test(reoNo.error), "reopening requires a reason");
  const reo = await post(`/api/league/${code}/admin`, { op: "event.reopen", eventId: ev1, reason: "Late card correction" }, ADMIN);
  ok(reo.ok && !reo.events.find((e) => e.id === ev1).finalizedAt && boardKey(reo.computed[sid].boards[ev1]) === lockedBoard, "admin reopens the week; board unchanged");
  // Partial card: Eli's later round isn't complete and doesn't replace (admin path tests partial on last week)
  const r4 = await makeRound([{ id: "w1", name: "Eli Ray", hcp: 0 }], [["w1", [4, 4, 4, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]]]);
  // WS-LG (assertion corrected): an unfinished card used to be filed silently. The league now verifies the round's
  // authoritative card server-side and refuses it with a per-golfer reason; only an admin override ("incomplete",
  // with a reason kept in the week's history) files it, still as incomplete.
  const sb4no = await post(`/api/league/${code}/submit`, { reason: "Committee ruling (test)", roundCode: r4, eventId: ev0, assign: { w1: "m:" + M["Eli Ray"].id }, override: ["date"] }, ADMIN);
  ok(sb4no.status === 409 && sb4no.error === "card_not_ready" && /Eli Ray: no score on holes 4-18/.test(sb4no.message) && sb4no.canOverride?.includes("incomplete"), `an unfinished card is refused with the golfer's missing holes (${sb4no.message})`);
  const sb4 = await post(`/api/league/${code}/submit`, { reason: "Committee ruling (test)", roundCode: r4, eventId: ev0, assign: { w1: "m:" + M["Eli Ray"].id }, override: ["date", "incomplete"] }, ADMIN);
  ok(sb4.ok && sb4.incomplete.includes("Eli Ray"), "with the admin's audited override an unfinished card is recorded as incomplete");
  st = await get(`/api/league/${code}/state`, SAM);
  const b0 = st.computed[sid].boards[ev0];
  ok(b0[0].rows[0].counted === false && b0[0].rows[0].points === 0, "…and is not ranked or awarded points");
  // Season standings: only ev1 scored. A: Bo 10, Eli? Eli in A (+... ) ; B: Sam 10, Dee 8, Cy ...
  const ss = st.computed[sid].standings;
  ok(ss.scoredEvents.length === 1 && ss.scoredEvents[0] === ev1, "season standings count only scored events");
  const sA = ss.flights.find((f) => f.flight === "A").rows, sB = ss.flights.find((f) => f.flight === "B").rows;
  ok(sA[0].name === "Bo Lee" && sA[0].total === 10, `season A leader Bo 10 (${sA.map((r) => r.name + ":" + r.total)})`);
  ok(sB[0].name === "Sam Host" && sB[0].total === 10 && sB[1].name === "Dee Moss" && sB[1].total === 8, `season B: Sam 10, Dee 8 (${sB.map((r) => r.name + ":" + r.total)})`);
  // Result removal + sub settings
  const rm = await post(`/api/league/${code}/admin`, { op: "result.remove", reason: "Committee ruling (test)", eventId: ev1, memberId: M["Dee Moss"].id }, ADMIN);
  ok(rm.ok && !rm.events.find((e) => e.id === ev1).results[M["Dee Moss"].id], "admin removes a result");
  ok((await post(`/api/league/${code}/admin`, { op: "result.remove", eventId: ev1, memberId: jSam.memberId }, SAM)).status === 403, "member cannot remove results");
  await post(`/api/league/${code}/submit`, { roundCode: r1, localDate: today }, SAM);
  await post(`/api/league/${code}/admin`, { op: "result.confirm", eventId: ev1, memberId: M["Dee Moss"].id }, ADMIN); // the sub's card is re-proposed; the admin confirms it
  const noSub = await post(`/api/league/${code}/admin`, { op: "season.save", season: { ...seasonBody.season, id: sid, subsCount: false } }, ADMIN);
  const bB = noSub.computed[sid].boards[ev1].find((b) => b.flight === "B").rows;
  // LGSCHED9 (memo §10): this assertion used to require that editing the season default ("subs don't count") re-scored
  // a week that had ALREADY been played — the behaviour the owner rejected ("editing season defaults never changes
  // played weeks"). A played week now keeps the rules it locked with its first card; the edit applies to weeks not yet played.
  ok(bB.find((r) => r.name === "Dee Moss").counted === true && noSub.events.find((e) => e.id === ev1).rulesLock?.rules?.subsCount === true, "season switched to 'subs don't count': the played week keeps its locked rules (sub still counted)");
  ok(noSub.seasons.length === 1 && noSub.seasons[0].id === sid, "season edit keeps its id (no duplicate)");
  // Manual flights
  const man = await post(`/api/league/${code}/admin`, { op: "season.save", season: { ...seasonBody.season, id: sid, flightMode: "manual", bands: [{ name: "Gold", max: null }, { name: "Silver", max: null }] } }, ADMIN);
  ok(Object.values(man.computed[sid].flights).every((f) => f === "Gold"), "manual flights: unassigned members default to the first flight");
  const mv = await post(`/api/league/${code}/admin`, { op: "member.save", member: { id: M["Cy Park"].id, name: "Cy Park", flight: "Silver" } }, ADMIN);
  ok(mv.computed[sid].flights[M["Cy Park"].id] === "Silver" && mv.members.find((m) => m.id === M["Cy Park"].id).hcp === 12, "admin moves a member to a manual flight (handicap untouched)");

  // ---- test/prod isolation (direct DO call: a test-env round can't feed a prod league) ----
  const ns = await mf.getDurableObjectNamespace("LEAGUE");
  const stub = ns.get(ns.idFromName(code));
  const iso = await J(await stub.fetch("https://do/submit-round", { method: "POST", headers: { "content-type": "application/json", "x-league-admin": c.adminSecret, "x-league-acct": CH["x-account-id"] }, body: JSON.stringify({ roundCode: "TEST1", roundState: { env: "test", players: [{ id: "p", name: "Sam Host", hcp: 0 }], course, scores: {}, createdAt: Date.now() }, localDate: today }) }));
  ok(iso.status === 409 && iso.error === "env_mismatch", "a test-env round is refused by a prod league");
  ok(st.league.env === "prod", "public create never makes a test league (env forced prod)");

  // ---- legacy standings endpoint still answers ----
  ok((await get(`/api/league/${code}/standings`)).status === 403, "legacy /standings refuses callers without a league credential");
  const leg = await get(`/api/league/${code}/standings`, ADMIN);
  ok(leg.ok && Array.isArray(leg.standings) && leg.memberCount >= 5, "legacy /standings shape preserved");
  // ---- option: handicap locked at season start ----
  {
    const CH_AD2 = await creatorH(); const c2 = await post("/api/league/create", { name: "Season-start league" }, CH_AD2); const AD2 = { "x-league-admin": c2.adminSecret, ...CH_AD2 }; // P10-A: creator = commissioner account
    const s2 = await post(`/api/league/${c2.code}/admin`, { op: "season.save", season: { ...seasonBody.season, hcpBasis: "season" } }, AD2);
    ok(s2.ok && s2.seasons[0].hcpBasis === "season" && s2.seasons[0].flightBasis === "fixed", "season saved with 'Locked at season start'");
    const sid2 = s2.seasons[0].id;
    const ann = (await post(`/api/league/${c2.code}/admin`, { op: "member.save", member: { name: "Ann Fox", hcp: 8 } }, AD2)).members.find((m) => m.name === "Ann Fox");
    const w1 = (await post(`/api/league/${c2.code}/admin`, { op: "event.save", event: { seasonId: sid2, date: addDays(today, -7), holes: 18 } }, AD2)).events[0].id;
    const w2 = (await post(`/api/league/${c2.code}/admin`, { op: "event.save", event: { seasonId: sid2, date: today, holes: 18 } }, AD2)).events.find((e) => e.id !== w1).id;
    const rr1 = await makeRound([{ id: "a", name: "Ann Fox", hcp: 0 }], [["a", flat(5)]]);
    ok((await post(`/api/league/${c2.code}/submit`, { reason: "Committee ruling (test)", roundCode: rr1, eventId: w1, assign: { a: "m:" + ann.id }, override: ["date"] }, AD2)).matched === 1, "week 1 recorded (locks Ann at 8.0)");
    await post(`/api/league/${c2.code}/admin`, { op: "member.save", member: { id: ann.id, name: "Ann Fox", hcp: 11 } }, AD2);
    const rr2 = await makeRound([{ id: "a", name: "Ann Fox", hcp: 0 }], [["a", flat(5)]]);
    await post(`/api/league/${c2.code}/submit`, { roundCode: rr2, eventId: w2, assign: { a: "m:" + ann.id } }, AD2);
    let st2 = await get(`/api/league/${c2.code}/state`, AD2);
    const e2 = st2.events.find((e) => e.id === w2);
    ok(e2.lock.members[ann.id].hcp === 8 && e2.results[ann.id].hcpIndex === 8 && e2.results[ann.id].courseHcp === 8, "season start: week 2 plays off Ann's week-1 index (8), not today's 11");
    ok(st2.computed[sid2].flights[ann.id] === "A", "…and her fixed flight stays A");
    // switching the option back to the default does not rewrite the locked week 2
    const dflt = await post(`/api/league/${c2.code}/admin`, { op: "season.save", season: { ...seasonBody.season, id: sid2 } }, AD2);
    ok(dflt.seasons[0].hcpBasis === "day" && dflt.events.find((e) => e.id === w2).results[ann.id].courseHcp === 8, "switching to 'index on the day' leaves locked weeks unchanged");
    const rl3 = await post(`/api/league/${c2.code}/admin`, { op: "event.relock", reason: "Handicaps revised (test)", eventId: w2 }, AD2);
    ok(rl3.events.find((e) => e.id === w2).results[ann.id].courseHcp === 11, "…re-locking week 2 then uses her index on the day (11)");
  }

  // event delete
  const del = await post(`/api/league/${code}/admin`, { op: "event.delete", reason: "Committee ruling (test)", eventId: ev0 }, ADMIN);
  ok(del.ok && !del.events.some((e) => e.id === ev0), "admin deletes an event");
}

try { await run(); } catch (e) { FAIL++; console.log("  FAIL: exception", e?.stack || e); }
await mf.dispose();
console.log(`P4 league DO endpoints: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
