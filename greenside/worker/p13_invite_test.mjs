// Package 13 (H) — one invitation for every kind of event.
//   A. a round, a league (code and one member's spot), a tournament and a Ryder Cup are wrapped; opening leads there
//   B. never an administrator, commissioner, personal-seat, recovery or outside link
//   C. expiry, cancelling (only with the key of the phone that made it), an event that has closed
//   D. sending to friends: only accepted friends, never a friendship, gone when the friendship ends
//   E. codes cannot be guessed in bulk; an account object answers none of these routes
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/p13_invite_test.mjs
import { kit, holes } from "./p13_kit.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("P13-H: invitations");
const K = await kit(); const { get, post } = K;
const KEY = "K".repeat(20), make = (to, a = null, key = KEY) => post("/api/invite", a, { to, key }), open = (t, a = null) => get("/api/invite/" + t, a);
const ANA = await K.signup("ana_golf", "Ana Ruiz"), BEN = await K.signup("ben_golf", "Ben Ross"), EVE = await K.signup("eve_golf", "Eve Stone");

// ---- A ----
const rd = await post("/api/round", ANA, { name: "Pine Hollow · Casual", courseName: "Pine Hollow", players: [{ id: "p1", name: "Ana", hcp: 9 }], course: holes() });
const R = await make(`#/r/${rd.code}`);
ok(R.ok && /^[A-Z0-9]{12}$/.test(R.token) && R.name === "Pine Hollow · Casual", `A: a round is wrapped in a 12-character code (${R._text})`);
ok(R.exp > Date.now() + 2 * 864e5 && R.exp < Date.now() + 4 * 864e5, "A: a round's invitation lasts about three days");
{ const o = await open(R.token); ok(o.ok && o.to === `#/r/${rd.code}` && o.kind === "round" && o.sub === "Pine Hollow" && !/adminToken|scores|players/.test(o._text), `A: anyone holding it is led to the round, signed out too (${o._text})`);
  ok(o._h.get("cache-control") === "no-store", "A: the answer is never cached");
  const typed = `${R.token.slice(0, 4)}-${R.token.slice(4, 8)}-${R.token.slice(8)}`.toLowerCase(); ok((await open(typed)).to === o.to, "A: typed in lower case with dashes it is the same invitation"); }
const lg = await post("/api/league/create", ANA, { name: "Thursday Night", creatorName: "Ana Ruiz" });
const L = await make(`#/leagues/${lg.code}`); ok(L.ok && L.name === "Thursday Night", `A: a league's join code (${L._text})`);
await post(`/api/league/${lg.code}/admin`, ANA, { op: "member.save", member: { name: "Ben Ross" } });
const st = await get(`/api/league/${lg.code}/state`, ANA), mem = (st.members || []).find((m) => m.name === "Ben Ross");
const cl = await post(`/api/league/${lg.code}/admin`, ANA, { op: "member.invite", memberId: mem?.id });
const LC = await make(`#/leagues/claim/${lg.code}/${cl.claim?.code}`); ok(LC.ok && LC.name === "Thursday Night", `A: one member's own league spot (${LC._text || cl._text})`);
ok((await open(LC.token)).sub === "For Ben Ross", "A: and it says whose spot it is");
const tn = await post("/api/tournaments/private", ANA, { cfg: { name: "Buddies Open", startsAt: Date.now() + 864e5, course: { customCard: { reason: "test scorecard" }, name: "Pine Hollow", holes: holes() }, checkin: "off" } });
await post(`/api/tournament/${tn.code}/organize`, ANA, { action: "publish" });
const TT = await make(`#/t/${tn.code}`); ok(TT.ok && TT.name === "Buddies Open", `A: a tournament (${TT._text} ${tn._text.slice(0, 120)})`);
const cup = await post("/api/cup/create", ANA, { name: "Autumn Cup", course: { customCard: { reason: "test scorecard" }, name: "C", holes: holes() } });
const w = await K.ws(`/api/cup/${cup.code}`); w.send({ type: "inviteGet", token: cup.adminToken }); const inv = await w.until((m) => m.type === "invite");
const C = await make(`#/cup/${cup.code}?invite=${inv?.token}`); ok(C.ok && C.name === "Autumn Cup", `A: a Ryder Cup invite (${C._text} ${cup._text.slice(0, 80)})`);

// ---- B ----
for (const bad of ["#/admin", "#/org/abc", `#/leagues/commish/${lg.code}/ABCDEFGHJKLM2345`, `#/cup/${cup.code}?commish=ABCDEFGHJKLM2345`, `#/cup/${cup.code}?seat=p1.ABCDEFGHJKLM234567`, `#/cup/${cup.code}`, "#/manage/org1/pub~secretsecret", "#/claim/org1/pub/g1~secret", "#/tv/abc", "#/watch/org1/key_2", "#/profile", "#/friends", `#/i/${R.token}`, "https://evil.example/#/r/ABCD", "javascript:alert(1)", "", null, 7])
  { const r = await post("/api/invite", ANA, { to: bad, key: KEY }); ok(r.s === 400 && r.error === "not-invitable", `B: refused: ${bad} (${r.s} ${r.error})`); }
ok((await make("#/r/ZZZZ")).s === 404, "B: a round that does not exist cannot be wrapped");
ok((await make(`#/cup/${cup.code}?invite=ABCDEFGHJKLMNPQRSTUV`)).s === 404, "B: a made-up Ryder Cup invite cannot be wrapped");
ok((await make(`#/r/${rd.code}`, null, "short")).s === 400, "B: a cancelling key is required");

// ---- C ----
ok((await post(`/api/invite/${R.token}/revoke`, EVE, { key: "Z".repeat(20) })).s === 403 && (await open(R.token)).ok, "C: someone else cannot cancel it");
ok((await post(`/api/invite/${R.token}/revoke`, null, { key: KEY })).ok, "C: the phone that made it can");
{ const o = await open(R.token), never = await open("ABCDEFGHJKLM"); ok(o.s === 404 && o._text === never._text, "C: a cancelled code answers exactly like one that never existed"); }
ok((await get(`/api/round/${rd.code}`)).s === 200, "C: the round itself, and its join code, are untouched");
w.send({ type: "inviteReset", token: cup.adminToken }); await w.until((m) => m.type === "invite" && m.token !== inv.token);
ok((await open(C.token)).error === "gone", "C: resetting the Ryder Cup's link closes the invitation in front of it");
await post(`/api/league/${lg.code}/join`, BEN, { name: "Ben Ross", claim: cl.claim.code });
ok((await open(LC.token)).error === "gone", "C: a league spot that has been taken is not offered again");
await post(`/api/tournament/${tn.code}/organize`, ANA, { action: "cancel", reason: "Weather" });
ok((await open(TT.token)).error === "ended", "C: a cancelled tournament says it is over");
{ const s = await K.stub("inv_EXPAREDEXPAR"); const rec = { to: `#/r/${rd.code}`, kind: "round", name: "x", sub: "", at: 1, exp: Date.now() - 1000, keyHash: "x" };
  await s.fetch("https://do/inv/make", { method: "POST", body: JSON.stringify(rec) }); ok((await open("EXPAREDEXPAR")).s === 404, "C: past its date it no longer opens"); }

// ---- D ----
await K.befriend(BEN, ANA);
const S = await make(`#/r/${rd.code}`, ANA);
const list = async (a) => (await get("/api/play", a)).invites || [];
{ const r = await post(`/api/invite/${S.token}/send`, ANA, { friends: [BEN.id, EVE.id, "a_NOSUCHACCOUNT00"] });
  ok(r.ok && r.sent === 1, `D: only the accepted friend receives it (${r._text})`);
  const b = await list(BEN); ok(b.length === 1 && b[0].from === "Ana Ruiz" && b[0].token === S.token && b[0].name === "Pine Hollow · Casual" && !b[0]._text && !JSON.stringify(b).includes(ANA.id), `D: Ben sees who invited him and to what, no account id (${JSON.stringify(b)})`);
  ok((await list(EVE)).length === 0 && (await get("/api/friends", EVE)).incoming.length === 0, "D: Eve, not a friend, gets nothing: no invitation and no friend request"); }
ok((await post(`/api/invite/${S.token}/send`, null, { friends: [BEN.id] })).s === 401, "D: sending needs an account");
{ const s = await K.stub(EVE.id); const r = await s.fetch("https://do/fr-peer/invite", { method: "POST", body: JSON.stringify({ from: ANA.id, name: "Ana", token: S.token }) }); ok(r.status === 403, "D: Eve's own account refuses an invitation from someone who is not a friend"); }
ok((await post(`/api/invite/${S.token}/dismiss`, BEN)).ok && (await list(BEN)).length === 0, "D: Ben can clear it");
await post(`/api/invite/${S.token}/send`, ANA, { friends: [BEN.id] });
await post("/api/friends/remove", BEN, { id: ANA.id });
ok((await list(BEN)).length === 0, "D: ending the friendship removes what was sent");
await K.befriend(BEN, ANA); await post(`/api/invite/${S.token}/send`, ANA, { friends: [BEN.id] }); await post(`/api/invite/${S.token}/revoke`, ANA, { key: KEY });
ok((await list(BEN)).length === 0, "D: a cancelled invitation disappears from the friend's list");

// ---- E ----
{ const s = await K.stub(ANA.id); for (const p of ["/inv/make", "/inv/revoke", "/pln/make", "/pln/view"]) { const r = await s.fetch("https://do" + p, { method: "POST", body: JSON.stringify({ plan: { id: "X", by: { acct: EVE.id } }, keyHash: "x" }) }); ok(r.status === 404, `E: an account object refuses ${p} (${r.status})`); }
  for (const p of ["/ivt/list", "/ivt/drop", "/pli/list", "/pli/add"]) ok((await s.fetch("https://do" + p)).status === 401, `E: ${p} needs the account's secret`); }
{ let cut = 0; for (let i = 0; i < 420; i++) { const r = await get("/api/invite/ABCDEFGHJK" + "ABCDEFGHJKLMNPQRSTUVWXYZ"[i % 24] + "23456789"[i % 8], null, { "cf-connecting-ip": "203.0.113.9" }); if (r.s === 429) { cut = i; break; } } ok(cut > 300, `E: guessing codes from one address is cut off (after ${cut})`); }
await K.stop();
console.log(`\nP13-H invitations: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
