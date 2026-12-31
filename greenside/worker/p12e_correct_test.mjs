// P12E — correcting the course / tee of an everyday round after it was played (worker/cardCorrect.ts), and the
// integrity rules around personal history:
//   A  who may correct: the coordinator token, or the VERIFIED account that started the round (any of its devices);
//      nobody else, and never a client-claimed creator
//   B  tee correction: the card comes from the round's own tees; scores / putts / fairways untouched; strokes
//      received and net scores recalculate from the corrected card; rating / slope follow the tee
//   C  course correction: validated (same holes, par, stroke index, yardage); a bad card is refused, never repaired
//   D  the card as played is kept; every correction is audited; revert restores the as-played card exactly
//   E  competition rounds (outing, league, tournament, organisation) are refused whatever credential is presented
//   F  the same round uploaded from two devices is ONE history record; an official (server-revisioned) record is
//      never overwritten by a client upload; a client cannot mint authority
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import * as CC from "../cardcorrect_bundle.mjs";
import * as G from "../golf_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
console.log("P12E round course / tee correction + history integrity");
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" }, outboundService: () => new Response("no network", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost"; let ipn = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const rq = (m) => (p, a, b, h = {}) => mf.dispatchFetch(base + p, { method: m, headers: { ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}), "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...h }, ...(b && m !== "GET" ? { body: JSON.stringify(b) } : {}) }).then(J);
const post = rq("POST"), put = rq("PUT"), get = rq("GET");
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
async function sock(url) {
  const r = await mf.dispatchFetch(base + url, { headers: { Upgrade: "websocket" } }); const ws = r.webSocket; ws.accept(); const msgs = [];
  ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000, from = 0) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = msgs.slice(from).find(pred); if (hit) return hit; await sleep(10); } return null; };
  return { ws, msgs, waitFor, send: (o) => ws.send(JSON.stringify(o)), close: () => { try { ws.close(); } catch { /* */ } } };
}
const A = await acct("Ann"), B = await acct("Bo");

// A course with two tees whose par AND stroke indexes differ (so strokes received must move with the tee).
const PW = [4, 4, 3, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4];           // White: par 72
const PR = [4, 5, 3, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 5, 3, 5, 4];           // Red:   par 74 (holes 2 and 15 are par 5)
const white = PW.map((par, i) => ({ num: i + 1, par, si: i + 1, yards: par === 3 ? 165 : par === 5 ? 520 : 390 }));
const red = PR.map((par, i) => ({ num: i + 1, par, si: 18 - i, yards: par === 3 ? 120 : par === 5 ? 430 : 310 }));
const tees = [{ name: "White", total: white.reduce((s, h) => s + h.yards, 0), holes: white, rating: 71.2, slope: 128 }, { name: "Red", total: red.reduce((s, h) => s + h.yards, 0), holes: red, rating: 69.4, slope: 119 }];
const mkRound = (extra = {}, a = A) => post("/api/round", a, { name: "Sat", courseName: "Pine Hollow", courseId: "c_pine", course: white, tees, teeName: "White", defaultTee: "White", rating: 71.2, slope: 128, lat: 43.1, lng: -88.2,
  handicapMode: "perHole", formats: { net: true, gross: true }, players: [{ id: "p1", name: "Ann", hcp: 9 }, { id: "p2", name: "Bo", hcp: 18 }], creatorAcct: B.id, ...extra });
const R = await mkRound(); const code = R.code, tok = R.adminToken;
ok(typeof code === "string" && typeof tok === "string" && tok.length >= 16, "an everyday round is created with a coordinator token");
const s = await sock(`/api/round/${code}/connect`); await s.waitFor((m) => m.type === "state");
s.send({ type: "identify", pid: "p1", token: tok, rid: 1 }); await s.waitFor((m) => m.type === "identified");
for (let h = 1; h <= 18; h++) { s.send({ type: "score", playerId: "p1", hole: h, strokes: 5 }); s.send({ type: "score", playerId: "p2", hole: h, strokes: 6 }); }
s.send({ type: "stat", playerId: "p1", hole: 1, key: "putts", val: 2 });
const until = async (fn, ms = 4000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t0 > ms) return v; await sleep(20); } };
ok(await until(async () => { const st = await get(`/api/round/${code}`); return Object.keys(st.scores?.p2 || {}).length === 18 && Object.keys(st.scores?.p1 || {}).length === 18 && st.stats?.p1?.[1]?.putts === 2; }), "both cards are scored on the live round");
const st0 = await get(`/api/round/${code}`);
ok(!("creatorAcct" in st0) && !JSON.stringify(st0).includes(A.id) && !JSON.stringify(st0).includes(B.id), "the creator account is never in the round's public state (and a client-sent one is dropped)");
const netOf = (st, pid) => G.computeStandings(st, "net").find((x) => x.id === pid);
const n0 = netOf(st0, "p1");

// ---- A. who may correct ----
const cc = (body, a, h) => post(`/api/round/${code}/card-correction`, a, body, h);
eq((await cc({ tee: "Red" }, null)).s, 403, "A1 no credential: refused");
eq((await cc({ tee: "Red", token: "x".repeat(20) }, null)).s, 403, "A2 a wrong token: refused");
eq((await cc({ tee: "Red" }, B)).s, 403, "A3 another signed-in golfer (who claimed to be the creator at creation): refused");
eq((await mf.dispatchFetch(`${base}/api/round/${code}/card-correction`, { method: "POST", headers: { "content-type": "application/json", "x-account": A.id }, body: JSON.stringify({ tee: "Red" }) })).status, 403, "A4 a forged internal account header from the client: refused");
eq((await mf.dispatchFetch(`${base}/api/round/${code}/card-correction`, { method: "POST", headers: { "content-type": "application/json", "x-account-id": A.id, "x-account-secret": "wrong" }, body: JSON.stringify({ tee: "Red" }) })).status, 403, "A5 the creator's id with a wrong secret: refused");
eq((await get(`/api/round/${code}`)).teeName, "White", "A6 nothing changed after the refusals");
eq((await get(`/api/round/${code}/card-correction`, B)).s, 403, "A7 the audit view is closed to others");
const v0 = await get(`/api/round/${code}/card-correction`, A);
ok(v0.ok && v0.corrected === false && v0.asPlayed === null && v0.tees.length === 2 && v0.tees[1].name === "Red" && v0.tees[1].par === 74 && v0.audit.length === 0, "A8 the creator account (no token: another device) reads the tees and an empty audit");

// ---- B. tee correction by the creator account from a device without the token ----
const from = s.msgs.length;
const c1 = await cc({ tee: "Red", reason: "picked the wrong tee" }, A);
ok(c1.ok && c1.kind === "tee" && c1.current.teeName === "Red" && c1.current.par === 74 && c1.current.rating === 69.4 && c1.current.slope === 119, `B1 corrected to the Red tees (${JSON.stringify(c1.current)})`);
ok(!!(await s.waitFor((m) => m.type === "state" && m.state?.teeName === "Red", 3000, from)), "B2 every connected device receives the corrected card");
const st1 = await get(`/api/round/${code}`);
eq(st1.course, red, "B3 the round's card is the Red tee's card, exactly as the round carried it");
eq([st1.scores, st1.stats?.p1?.[1]?.putts], [st0.scores, 2], "B4 scores and putts are untouched");
const n1 = netOf(st1, "p1");
ok(n0.gross === 90 && n1.gross === 90 && n0.toParNet === 90 - 72 - 9 && n1.toParNet === 90 - 74 - 9, `B5 gross unchanged, net to par recalculated against the corrected par (${n0.toParNet} -> ${n1.toParNet})`);
// strokes received move with the stroke index: handicap 9 gets a stroke on SI 1..9 = holes 1..9 (White) / 10..18 (Red)
eq([G.strokesOn(9, st0.course[0].si), G.strokesOn(9, st1.course[0].si), G.strokesOn(9, st0.course[17].si), G.strokesOn(9, st1.course[17].si)], [1, 0, 0, 1], "B6 strokes received follow the corrected stroke indexes");
eq(st1.cardFix && [st1.cardFix.n, st1.cardFix.from.teeName, st1.cardFix.from.par], [1, "White", 72], "B7 the public state says the round was corrected, and from what");
eq((await cc({ tee: "Red" }, A)).unchanged, true, "B8 repeating the same correction changes nothing");
eq((await cc({ tee: "Gold" }, A)).error, "tee-unknown", "B9 a tee the round does not carry is refused");

// ---- C. course correction (token holder), validated ----
const other = PW.map((par, i) => ({ num: i + 1, par: i === 0 ? 5 : par, si: ((i + 5) % 18) + 1, yards: 400 }));   // par 73
const card = (o = {}) => ({ token: tok, card: { courseName: "Cedar Run", courseId: "c_cedar", course: other, tees: [{ name: "Blue", holes: other, rating: 72.5, slope: 131 }], teeName: "Blue", rating: 72.5, slope: 131, lat: 43.3, lng: -88.4, ...o } });
const bad = async (o, why, label) => { const r = await cc(card(o), null); ok(r.s === 422 && r.reason === why, `${label} (${r.s} ${r.reason})`); };
await bad({ course: other.slice(0, 9) }, "hole-count", "C1 a 9-hole card for an 18-hole round is refused");
await bad({ course: other.map((h) => ({ ...h, num: h.num + 1 })) }, "hole-numbers", "C2 different hole numbers are refused");
await bad({ course: other.map((h, i) => (i === 3 ? { ...h, par: 7 } : h)) }, "par-range", "C3 par 7 is refused");
await bad({ course: other.map((h, i) => (i === 3 ? { ...h, si: other[4].si } : h)) }, "si-duplicate", "C4 a duplicated stroke index is refused");
await bad({ course: other.map((h, i) => (i === 3 ? { ...h, si: 0 } : h)) }, "si-partial", "C5 a partly unknown stroke index row is refused");
await bad({ course: other.map((h, i) => (i === 3 ? { ...h, yards: 12 } : h)) }, "yards-range", "C6 a 12-yard hole is refused");
await bad({ course: other.map((h, i) => (i === 3 ? { ...h, par: 4, yards: 46 } : h)) }, "yards-range", "C6 a par 4 of 46 yards as well (a par 3 can be that short)");
await bad({ courseName: "  " }, "course-name", "C7 a card with no course name is refused");
eq((await get(`/api/round/${code}`)).courseName, "Pine Hollow", "C8 nothing changed after the refused cards");
const c2 = await cc(card(), null);
ok(c2.ok && c2.kind === "course" && c2.current.courseName === "Cedar Run" && c2.current.courseId === "c_cedar" && c2.current.par === 73 && c2.current.teeName === "Blue" && c2.current.rating === 72.5, `C9 the course is corrected (${JSON.stringify(c2.current)})`);
const st2 = await get(`/api/round/${code}`);
eq([st2.courseName, st2.course.length, st2.tees.length, st2.tees[0].name, st2.lat, netOf(st2, "p1").toParNet, st2.scores], ["Cedar Run", 18, 1, "Blue", 43.3, 90 - 73 - 9, st0.scores], "C10 card, tees, location and net follow; scores stay");

// ---- D. as-played card kept, audit, revert ----
const v2 = await get(`/api/round/${code}/card-correction`, null, null, { "x-round-token": tok });
eq([v2.asPlayed.courseName, v2.asPlayed.teeName, v2.asPlayed.par, v2.asPlayed.rating], ["Pine Hollow", "White", 72, 71.2], "D1 the card as played is kept through two corrections");
eq(v2.audit.map((a) => [a.kind, a.by, a.from.teeName, a.to.teeName]), [["tee", "account:" + A.id, "White", "Red"], ["course", "coordinator", "Red", "Blue"]], "D2 each correction is audited: who, what, from, to");
ok(v2.audit[0].reason === "picked the wrong tee" && v2.audit.every((a) => typeof a.ts === "number" && a.ts > 0), "D3 the audit keeps the reason and the time");
eq(st2.cardFix.n, 2, "D4 the public marker counts the corrections");
const c3 = await cc({ revert: true }, A);
const st3 = await get(`/api/round/${code}`);
ok(c3.ok && c3.kind === "revert", "D5 revert is accepted");
eq([st3.course, st3.tees, st3.courseName, st3.courseId, st3.teeName, st3.rating, st3.slope, st3.lat, st3.cardFix ?? null, st3.scores], [white, tees, "Pine Hollow", "c_pine", "White", 71.2, 128, 43.1, null, st0.scores], "D6 revert restores the card as played exactly");
eq((await get(`/api/round/${code}/card-correction`, A)).audit.length, 3, "D7 the revert is audited too (history is never erased)");
s.close();

// ---- E. competition rounds are protected, whatever the credential ----
eq([CC.protectedReason({ outing: true }, null), CC.protectedReason({ tournament: { id: "t" } }, null), CC.protectedReason({ tourParent: "X" }, null), CC.protectedReason({ orgId: "o1" }, null), CC.protectedReason({}, "lg:1"),
  CC.protectedReason({ roundType: "league" }, null), CC.protectedReason({ cup: "C" }, null), CC.protectedReason({ owner: { kind: "facility" } }, null), CC.protectedReason({ retired: true }, null), CC.protectedReason({ roundType: "casual" }, null), CC.protectedReason({}, null)],
  ["competition", "competition", "competition", "competition", "competition", "competition", "competition", "competition", "retired", null, null], "E1 outing / tournament / later round / organisation / league / Ryder Cup / facility: protected; everyday: not");
const O = await mkRound({ outing: true, roundType: "outing", customCard: { reason: "Own scorecard" }, courseId: null });
ok(typeof O.code === "string", `E2 an outing round exists (${O.s} ${JSON.stringify(O).slice(0, 200)})`);
const eo = await post(`/api/round/${O.code}/card-correction`, A, { tee: "Red", token: O.adminToken });
ok(eo.s === 409 && eo.error === "protected" && eo.reason === "competition", `E3 an outing's card is refused even to its creator with the coordinator token (${eo.s} ${eo.error})`);
eq((await get(`/api/round/${O.code}`)).teeName, "White", "E4 the outing's card is unchanged");
eq((await post(`/api/round/${O.code}/card-correction`, B, { tee: "Red" })).s, 403, "E5 an outsider learns nothing about the round's kind (403 before the kind is checked)");
eq((await post(`/api/round/ZZZZ/card-correction`, A, { tee: "Red" })).s, 404, "E6 an unknown round: 404");

// ---- F. personal history integrity ----
const me = async (a) => get("/api/account/me", a);
const rec = (at, extra = {}) => ({ code, me: "p1", savedAt: at, endedAt: at, name: "Sat", courseName: "Pine Hollow", course: white, players: st3.players, scores: st3.scores, stats: st3.stats, source: "casual", ...extra });
const t = Date.now();
ok((await put("/api/account/round", A, rec(t))).ok, "F1 device one uploads the finished round");
ok((await put("/api/account/round", A, rec(t))).ok && (await put("/api/account/round", A, rec(t + 5, { teeName: "White" }))).ok, "F2 device two uploads the same round (and a retry)");
const mine = (await me(A)).rounds.filter((r) => r.code === code);
eq([mine.length, mine[0]?.savedAt, mine[0]?.teeName], [1, t + 5, "White"], "F3 the account holds ONE record of the round: the newest copy");
ok((await put("/api/account/round", A, rec(t - 99999, { courseName: "Stale" }))).kept === true && (await me(A)).rounds.find((r) => r.code === code).courseName === "Pine Hollow", "F4 an older copy from a stale device never replaces it");
await put("/api/account/round", A, rec(t + 10, { rev: 999, lifecycle: "finalized", authoritative: true, source: "tournament", provisional: false }));
const f5 = (await me(A)).rounds.find((r) => r.code === code);
ok(f5.rev === undefined && f5.lifecycle === undefined && f5.authoritative === undefined && f5.source === "casual", "F5 a client upload cannot mint a server revision, a lifecycle or a competition source");
const up = await put("/api/account/round", B, { ...rec(t + 20), code: O.code, me: "p1", source: "casual" });
ok(up.s === 409 && up.error === "unverified-managed" && !(await me(B)).rounds.some((r) => r.code === O.code), `F6 a competition round cannot be attached to an account that holds no verified place in it (${up.s} ${up.error})`);
eq(CC.cleanHoles(red, white).ok, true, "F7 the validator accepts a real tee row");

await mf.dispose();
console.log(`\nP12E correction + history integrity: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
