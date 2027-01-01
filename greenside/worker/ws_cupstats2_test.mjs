// CUPSTATS2 — Cup matches in personal History / Stats: the integrity cases the reviewer asked to verify, against the
// real worker bundle (miniflare, HTTP + WebSocket, real accounts) AND the real client refresh (lib/cupHistory
// refreshCupRecords, run per simulated device with its own localStorage and fetch routed to the worker):
//   - finalized commissioner corrections: same id, higher revision, no duplicate, on EVERY device holding the old copy
//   - abbreviated match (5&4): only holes up to the deciding hole, even when scores are entered after the close-out
//   - picked-up / conceded holes: no invented score; excluded from scoring stats; listed as "no score" in History
//   - a golfer paired but never hitting a ball (swap / partner played every hole): no record at all
//   - deleted match: withdrawn from every device on refresh (never orphaned)
//   - seat rotation / recovery link / account linking: no duplicate between guest-seat and account copies
//   - signed-in vs guest separation on one device
//   - content-derived revision: an unchanged refresh rewrites nothing; a legacy clock-revision copy is replaced
//   - "Top points" credits per match: [CUP9] a pairs result counts in full for EACH partner's personal record (owner
//     decision, Package 9); the team standing is computed from matches, so nothing is double counted there
// Run: node worker/ws_cupstats2_test.mjs   (needs worker_bundle.mjs and cupstats_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };

// ---- per-device localStorage (installed BEFORE the client bundle loads) ----
class LS { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } clear() { this.m.clear(); } key(i) { return [...this.m.keys()][i] ?? null; } get length() { return this.m.size; } }
globalThis.localStorage = new LS();
const P = await import("../cupstats_bundle.mjs");

const DO = (c) => ({ className: c, useSQLite: true });
const mk = (bindings) => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: new URL("../worker_bundle.mjs", import.meta.url).pathname, compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", ...bindings },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = mk({ CUP_HISTORY: "on" }); await mf.ready;
const B = "http://127.0.0.1:8787";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => { const t0 = Date.now(); while (!(await f())) { if (Date.now() - t0 > ms) return false; await sleep(15); } return true; };
let ipn = 10;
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
const exportSeat = async (code, ptoken) => { const r = await post(`/api/cup/${code}/history`, { ptoken }); return { status: r.status, d: await r.json().catch(() => null) }; };

// ---- simulated devices: each has its own storage; the client refresh runs against the real worker ----
let fetchTarget = mf;
globalThis.fetch = (url, init = {}) => fetchTarget.dispatchFetch(B + url, { ...init, headers: { ...(init.headers || {}), "cf-connecting-ip": `198.51.100.${ipn++ % 250}` } });
const device = (name) => ({ name, ls: new LS() });
async function onDevice(dev, fn) { globalThis.localStorage = dev.ls; return fn(); }
const refresh = (dev) => onDevice(dev, () => P.refreshCupRecords());
const recsOn = (dev) => onDevice(dev, () => P.loadCupRecords());
const rawOn = (dev) => JSON.parse(dev.ls.getItem("gs:cuprec") || "[]");
const joinCupOn = (dev, code, ptoken) => { const l = JSON.parse(dev.ls.getItem("gs:cups") || "[]"); if (!l.some((c) => c.code === code)) l.push({ code, name: "Integrity Cup", ts: Date.now() }); dev.ls.setItem("gs:cups", JSON.stringify(l)); if (ptoken) dev.ls.setItem(`gs:cup:${code}:ptoken`, ptoken); else dev.ls.removeItem(`gs:cup:${code}:ptoken`); };
const signInOn = (dev, a) => dev.ls.setItem("gs:account", JSON.stringify({ id: a.accountId, secret: a.secret, name: a.name || "x", username: a.username || "x" }));
const signOutOn = (dev) => dev.ls.removeItem("gs:account");

// ---------------- setup ----------------
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 5, 4, 4, 3, 4, 5, 4];
const cup = await (await post("/api/cup/create", { name: "Integrity Cup", course: { name: "Oak Hollow", holes: PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 })) } }, await creatorH())).json();
const C = cup.code, ADM = cup.adminToken;
const admin = await sock(C);
const A = (o) => admin.send({ ...o, token: ADM });
A({ type: "meta", statsOn: true, method: "gross" }); A({ type: "inviteGet" }); await sleep(200);
const INV = admin.last("invite")?.token;
// P10-A2: a guest can't self-join with the invite; the commissioner seats Ann (guest) on her device.
const annS = await sock(C); annS.send({ type: "join", token: ADM, id: "g_ann_cs2", name: "Ann Archer", hcp: 8, nonce: "nonce_ann_cs2_abcdefghijk" }); await until(() => annS.last("youare"));
const ANN = "g_ann_cs2"; let annTok = annS.last("youare")?.token;
ok(!!annTok, "setup: Ann joins as a guest seat");
const bobA = await signup("bob_cs2", "Bob Baker"); const carlA = await signup("carl_cs2", "Carl Other");
const bj = await (await post(`/api/cup/${C}/account`, { action: "join", name: "Bob Baker", hcp: 12, invite: INV }, auth(bobA))).json();
const BOB = bj.id, bobTok = bj.token;
ok(BOB === "acct_" + bobA.accountId && !!bobTok, "setup: Bob joins with his account");
A({ type: "rosterAdd", players: [{ name: "Ida Iver", hcp: 5, team: "A" }, { name: "Gil Grant", hcp: 10, team: "B" }, { name: "Dee Dunn", hcp: 9, team: "A" }, { name: "Eve Ely", hcp: 7, team: "A" }, { name: "Fay Ford", hcp: 11, team: "B" }, { name: "Hal Hood", hcp: 6, team: "B" }] }); await sleep(250);
let st = await state(C);
const idOf = (n) => st.roster.find((p) => p.name === n).id;
const IDA = idOf("Ida Iver"), GIL = idOf("Gil Grant"), DEE = idOf("Dee Dunn"), EVE = idOf("Eve Ely"), FAY = idOf("Fay Ford"), HAL = idOf("Hal Hood");
A({ type: "rosterUpdate", id: ANN, team: "A" }); A({ type: "rosterUpdate", id: BOB, team: "B" });
for (const [n, f] of [["Singles", "singles"], ["Four-Ball", "fourball"], ["Pairs Two", "fourball"], ["Singles Two", "singles"]]) A({ type: "sessionAdd", name: n, format: f });
await sleep(300); st = await state(C);
const sid = (n) => st.sessions.find((s) => s.name === n).id;
A({ type: "matchAdd", sessionId: sid("Singles"), sideA: [ANN], sideB: [BOB] });
A({ type: "matchAdd", sessionId: sid("Four-Ball"), sideA: [ANN, IDA], sideB: [BOB, GIL] });
A({ type: "matchAdd", sessionId: sid("Pairs Two"), sideA: [DEE, EVE], sideB: [FAY, HAL] });
A({ type: "matchAdd", sessionId: sid("Singles Two"), sideA: [ANN], sideB: [FAY] });
await sleep(300); st = await state(C);
const mIn = (n) => st.matches.find((m) => m.sessionId === sid(n)).id;
const MS = mIn("Singles"), MF = mIn("Four-Ball"), MP = mIn("Pairs Two"), MX = mIn("Singles Two");
let rq = 0;
const score = (matchId, slot, hole, value, extra = {}) => A({ type: "score", matchId, slot, hole, value, reqId: "s" + rq++, ...extra });
// [COMMISH] O5-04: the commissioner may not record a golfer's stats during play; Ann's stats use her own seat credential.
const stat = (matchId, playerId, hole, key, value) => admin.send({ type: "stat", matchId, playerId, hole, key, value, reqId: "t" + rq++, ptoken: playerId === ANN ? annTok : undefined });

// Singles 5&4: Ann wins 1-5, halves 6-14 → 5 UP with 4 to play after 14. Then BOTH keep entering 15-18 (bye holes).
for (let h = 0; h < 14; h++) { score(MS, ANN, h, h < 5 ? PARS[h] - 1 : PARS[h]); score(MS, BOB, h, PARS[h]); }
for (let h = 14; h < 18; h++) { score(MS, ANN, h, PARS[h] + 2); score(MS, BOB, h, PARS[h] - 1); }
await sleep(400);
for (let h = 0; h < 18; h++) stat(MS, ANN, h, "putts", 2);
stat(MS, ANN, 15, "fir", true);
// Four-ball: 11 holes entered, 10 decided (won 10&8); Ann picks up / is conceded on holes 3 and 7 (no score; Ida's ball decides). Ann also has a putt
// recorded on hole 3 — a no-score hole never yields a stat. Hole 9: NEITHER Bob nor Gil has a ball → not decided.
for (let h = 0; h < 11; h++) {
  if (h !== 2 && h !== 6) score(MF, ANN, h, PARS[h]);
  score(MF, IDA, h, PARS[h]);
  if (h !== 8) { score(MF, BOB, h, PARS[h] + 1); score(MF, GIL, h, PARS[h] + 1); }
}
await sleep(300);
stat(MF, ANN, 0, "putts", 2); stat(MF, ANN, 2, "putts", 1);
// Pairs Two: Dee and Eve are paired, but ONLY Eve hits a ball (Dee was swapped out before teeing off; the pairing
// can't be edited once scored). Fay plays 1-3 then leaves; Hal plays everything.
for (let h = 0; h < 6; h++) { score(MP, EVE, h, PARS[h]); score(MP, HAL, h, PARS[h]); if (h < 3) score(MP, FAY, h, PARS[h] + 1); }
// Singles Two: Ann v Fay, 2 holes — will be DELETED (scores cleared, then the match removed).
score(MX, ANN, 0, 4); score(MX, FAY, 0, 5); score(MX, ANN, 1, 4); score(MX, FAY, 1, 4);
await sleep(700);

// ---------------- abbreviated + picked up + never played (server export) ----------------
const e1 = await exportSeat(C, annTok);
ok(e1.status === 200 && e1.d.records.length === 3, `Ann exports three matches (got ${e1.d?.records?.length})`);
const rS = e1.d.records.find((r) => r.cup.matchId === MS), rF = e1.d.records.find((r) => r.cup.matchId === MF);
ok(rS.cup.result === "Won 5&4" && rS.cup.closedOut, `5&4: result from the board (got ${rS.cup.result})`);
ok(rS.course.length === 14 && rS.course.at(-1).num === 14 && rS.cup.holesPlayed === 14, `5&4: only holes 1-14 (the deciding hole), not the 15-18 entered afterwards (got ${rS.course.length})`);
ok(Object.keys(rS.scores[ANN]).length === 14 && [15, 16, 17, 18].every((n) => rS.scores[ANN][n] == null), "5&4: no score after the deciding hole");
ok(!rS.stats[ANN][16] && Object.keys(rS.stats[ANN]).length === 14, "5&4: no stat after the deciding hole either");
const mS = P.roundMetrics(rS);
ok(mS.hp === 14 && mS.toPar === -5 && mS.puttsN === 14, `Stats over the 14 decided holes only (-5, 14 putts holes; got hp ${mS.hp} toPar ${mS.toPar})`);
{ const s0 = await state(C); ok(P.decidingHoleIndex(s0, s0.matches.find((m) => m.id === MS)) === 13, "decidingHoleIndex: the 5&4 was decided on hole 14 (index 13)"); }
ok(rF.cup.result === "Won 10&8" && rF.course.length === 10 && !rF.course.some((h) => h.num === 9), `four-ball: Won 10&8; hole 9 (no ball on one side) is not a match hole (got ${rF.cup.result}, ${rF.course.length})`);
ok(JSON.stringify(rF.cup.noScore) === JSON.stringify([3, 7]), `four-ball: holes 3 and 7 are listed as no score (picked up / conceded) (got ${JSON.stringify(rF.cup.noScore)})`);
ok(rF.scores[ANN][3] == null && rF.scores[ANN][7] == null && Object.keys(rF.scores[ANN]).length === 8, "four-ball: no invented score on the picked-up / conceded holes");
ok(!rF.stats[ANN]?.[3], "four-ball: a putt recorded on a no-score hole is not carried (no score → no stat)");
const mF = P.roundMetrics(rF);
ok(mF.hp === 8 && mF.puttsN === 1, `four-ball Stats: 8 own holes, 1 putt hole (got hp ${mF.hp}, puttsN ${mF.puttsN})`);
ok(P.historyForDisplay([rF]).length === 1, "the four-ball still shows in History");

st = await state(C);
const ex = async (id) => P.cupRecordsFor(await state(C), id);
ok((await ex(DEE)).length === 0, "swap: Dee was paired but never hit a ball → NO record for Dee");
const eveR = (await ex(EVE)).find((r) => r.cup.matchId === MP);
ok(eveR && Object.keys(eveR.scores).join() === EVE && Object.keys(eveR.scores[EVE]).length === 6 && !eveR.cup.noScore, "Eve's record holds only her own six holes");
const fayR = (await ex(FAY)).find((r) => r.cup.matchId === MP);
ok(fayR && Object.keys(fayR.scores[FAY]).length === 3 && JSON.stringify(fayR.cup.noScore) === "[4,5,6]" && Object.keys(fayR.scores).join() === FAY, "Fay (left after 3 holes): her 3 holes only; 4-6 are no score of hers, Hal's ball never attributed to her");
const halR = (await ex(HAL)).find((r) => r.cup.matchId === MP);
ok(halR && Object.keys(halR.scores[HAL]).length === 6, "Hal: his own six holes");

// ---------------- devices: Ann's phone + Ann's tablet (both hold the seat), Bob's phone (account + seat) ----------------
const annPhone = device("annPhone"), annTab = device("annTab"), bobPhone = device("bobPhone");
joinCupOn(annPhone, C, annTok); joinCupOn(annTab, C, annTok);
joinCupOn(bobPhone, C, bobTok); signInOn(bobPhone, bobA);
ok(await refresh(annPhone) === true && await refresh(annTab) === true && await refresh(bobPhone) === true, "first refresh stores records on each device");
ok((await recsOn(annPhone)).length === 3 && (await recsOn(annTab)).length === 3, "Ann's phone and tablet each hold her three matches");
const bobRecs = await recsOn(bobPhone);
ok(bobRecs.length === 2 && bobRecs.every((r) => r.acct === bobA.accountId && r.me === BOB), `Bob's phone: seat + account exports → ONE copy per match (got ${bobRecs.length})`);

// Content-derived revision: an unchanged refresh rewrites nothing.
const rawBefore = annPhone.ls.getItem("gs:cuprec");
ok(await refresh(annPhone) === false && annPhone.ls.getItem("gs:cuprec") === rawBefore, "unchanged refresh: nothing rewritten (identical stored bytes)");
// A legacy copy (old build: clock revision ~1.7e12) is replaced by the content-revision copy, not left beside it.
{
  const legacy = rawOn(annTab).map((r) => ({ ...r, rev: 1760000000000 + 5 }));
  annTab.ls.setItem("gs:cuprec", JSON.stringify(legacy));
  await refresh(annTab);
  const after = rawOn(annTab);
  ok(after.length === 3 && after.every((r) => r.rev < 1e12), "a legacy clock-revision copy is replaced by the export (no duplicate, no stale winner)");
}

// ---------------- deleted match: withdrawn from every device ----------------
ok((await recsOn(annPhone)).some((r) => r.cup.matchId === MX), "before deletion: the Singles Two match is in Ann's History");
// CUP3 integration — a rewrite of an already-scored cell must carry the match revision the client saw (`basis`);
// a basis-less rewrite is refused "upgrade-required" since CUP3. The commissioner's clears send the fresh revision.
const revOfM = async (mid) => (await state(C)).matches.find((m) => m.id === mid)?.rev || 0;
for (const [slot, h] of [[ANN, 0], [FAY, 0], [ANN, 1], [FAY, 1]]) score(MX, slot, h, null, { basis: await revOfM(MX) });
await sleep(250); A({ type: "matchRemove", id: MX }); await sleep(250);
st = await state(C);
ok(!st.matches.some((m) => m.id === MX), "setup: the commissioner cleared and removed the match");
await refresh(annPhone); await refresh(annTab);
ok(!(await recsOn(annPhone)).some((r) => r.cup.matchId === MX) && !(await recsOn(annTab)).some((r) => r.cup.matchId === MX), "deleted match: withdrawn on refresh on BOTH devices (not orphaned)");
ok((await recsOn(annPhone)).length === 2, "the other two matches are untouched");

// ---------------- finalized commissioner correction: every device that held the old copy ----------------
const oldPhone = (await recsOn(annPhone)).find((r) => r.cup.matchId === MF), oldTab = (await recsOn(annTab)).find((r) => r.cup.matchId === MF);
A({ type: "cupFinalize", reason: "Weekend over" }); await sleep(250);
await refresh(annPhone); await refresh(annTab);
const finPhone = (await recsOn(annPhone)).find((r) => r.cup.matchId === MF);
ok(finPhone.lifecycle === "finalized" && finPhone.rev !== oldPhone.rev, "finalizing changes the record → a new revision (lifecycle finalized)");
score(MF, ANN, 0, PARS[0] + 1, { reason: "signed card: bogey on 1", basis: await revOfM(MF) }); await sleep(300);   // CUP3 — basis
ok(await refresh(annPhone) === true && await refresh(annTab) === true, "the correction refreshes both devices");
for (const dev of [annPhone, annTab]) {
  const list = (await recsOn(dev)).filter((r) => r.cup.matchId === MF);
  ok(list.length === 1 && P.recordId(list[0]) === P.recordId(oldPhone) && list[0].rev > finPhone.rev && list[0].rev > oldTab.rev, `${dev.name}: one copy, same id, strictly higher revision`);
  ok(list[0].lifecycle === "corrected" && list[0].scores[ANN][1] === PARS[0] + 1, `${dev.name}: carries the corrected score`);
  ok(P.eligibleForIndividualStats(await onDevice(dev, () => P.withCupRecords([])), "prod").filter((r) => r.cup?.matchId === MF).length === 1, `${dev.name}: Stats count the corrected match once`);
}
ok(await refresh(annPhone) === false, "after the correction: a further unchanged refresh rewrites nothing");

// ---------------- seat rotation / recovery link ----------------
A({ type: "cupFinalize", reopen: true, reason: "rotate test" }); await sleep(250);
const newPhone = device("annNewPhone"); const claimS = await sock(C);
A({ type: "seatRotate", id: ANN, reqId: "rot" }); await sleep(250);
const code = admin.last("seatRotated")?.code; claimS.send({ type: "claim", id: ANN, seatCode: code }); await sleep(250);
const annTok2 = claimS.last("youare")?.token;
ok(!!annTok2 && annTok2 !== annTok, "setup: Ann's seat rotated to a new phone");
joinCupOn(newPhone, C, annTok2); await refresh(newPhone);
const np = await recsOn(newPhone);
ok(np.length === 2 && np.every((r) => oldPhone && (r.cup.matchId === MF ? P.recordId(r) === P.recordId(oldPhone) : true)), "new phone: the same identities (seat id unchanged), no new record ids");
await refresh(annPhone);
ok((await recsOn(annPhone)).length === 0, "old phone (credential rotated): its copies are withdrawn, never left as an orphan second copy");
// A recovery link moves annTab to a DIFFERENT seat (Fay's). Ann's guest records must not keep showing as "mine".
const fayDev = await sock(C); A({ type: "seatRotate", id: FAY, reqId: "rotf" }); await sleep(250);
const fcode = admin.last("seatRotated")?.code; fayDev.send({ type: "claim", id: FAY, seatCode: fcode }); await sleep(250);
const fayTok = fayDev.last("youare")?.token;
joinCupOn(annTab, C, fayTok); await refresh(annTab);
const tabNow = await recsOn(annTab);
ok(tabNow.length > 0 && tabNow.every((r) => r.me === FAY), `tablet moved to Fay's seat: only Fay's records, none of Ann's (got ${tabNow.map((r) => r.me).join()})`);

// ---------------- signed-in vs guest separation; account linking ----------------
signOutOn(bobPhone); await refresh(bobPhone);
ok((await recsOn(bobPhone)).length === 0 && rawOn(bobPhone).length === 0, "Bob signs out: his account-seat records are not shown AND not kept on the device");
signInOn(bobPhone, carlA); await refresh(bobPhone);
ok((await recsOn(bobPhone)).length === 0, "another account (Carl, not on the roster) on Bob's phone sees none of Bob's matches");
signInOn(bobPhone, bobA); await refresh(bobPhone);
const bobBack = await recsOn(bobPhone);
ok(bobBack.length === 2 && new Set(bobBack.map((r) => P.recordId(r))).size === 2, "Bob signs back in: his two matches return, one copy each");
// A guest seat + a signed-in account on one device: guest copies stay guest, account copies stay the account's,
// and neither duplicates the other.
const mixed = device("mixed"); joinCupOn(mixed, C, annTok2); signInOn(mixed, bobA); await refresh(mixed);
const mix = await recsOn(mixed);
ok(mix.filter((r) => r.me === ANN && !r.acct).length === 2 && mix.filter((r) => r.me === BOB && r.acct === bobA.accountId).length === 2 && new Set(mix.map((r) => P.recordId(r))).size === mix.length, "guest seat + account on one device: 2 guest + 2 account records, no duplicates");
signOutOn(mixed); await refresh(mixed);
ok((await recsOn(mixed)).every((r) => r.me === ANN && !r.acct) && (await recsOn(mixed)).length === 2, "signed out: only the guest seat's records remain");

// ---------------- removed from the roster / Cup gone ----------------
{
  const gone = device("gone"); joinCupOn(gone, C, "not-a-real-credential");
  gone.ls.setItem("gs:cuprec", JSON.stringify([{ ...rF, me: "g_old_seat" }]));
  await refresh(gone);
  ok(rawOn(gone).length === 0, "a credential the Cup no longer recognises (403): the stale guest copy is withdrawn");
}

// ---------------- gate off: nothing kept ----------------
{
  const off = mk({}); await off.ready; fetchTarget = off;
  await refresh(annTab);
  ok(rawOn(annTab).length === 0 && annTab.ls.getItem("gs:cuprec:on") === "0", "route disabled (CUP_HISTORY off): the device clears its Cup records");
  fetchTarget = mf; await off.dispose();
}

// ---------------- Top points: credited per match ----------------
// [CUP9] corrected: the previous assertions required Ida to be credited ½ for a four-ball WIN and the personal list to
// add up to the team's banked points. The owner's rule (Package 9 §13) is that a halved/won pairs match credits each
// partner the full match result in their personal contribution; team standings are computed from the matches (never
// from this list), so the list is now expected to exceed the team total by exactly the pairs matches' second partner.
st = await state(C);
const byM = new Map(st.matches.map((m) => [m.id, P.matchResultFor ? P.matchResultFor(st, m) : null]));
if ([...byM.values()].some((v) => v == null)) {
  ok(false, "matchResultFor export missing");
} else {
  const lines = P.playerRecords(st, byM);
  const ida = lines.find((l) => l.id === IDA), ann = lines.find((l) => l.id === ANN);
  ok(ida && ida.pts === 1, `four-ball win: Ida is credited the full match point (got ${ida?.pts})`);
  ok(ann && ann.pts === 2 && ann.W === 2, `Ann: singles 1 + four-ball 1 = 2 from 2 wins (got ${ann?.pts})`);
  const total = lines.reduce((a, l) => a + l.pts, 0);
  const finals = [...byM.entries()].filter(([, r]) => r.final);
  const banked = finals.reduce((a, [, r]) => a + r.points.A + r.points.B, 0);
  const perGolfer = finals.reduce((a, [id, r]) => { const m = st.matches.find((x) => x.id === id); return a + r.points.A * m.sideA.length + r.points.B * m.sideB.length; }, 0);
  ok(Math.abs(total - perGolfer) < 1e-9, `the list credits every golfer on a side the side's points (${total} vs ${perGolfer})`);
  ok(banked <= total, `team standing (banked ${banked}) is from matches, not the sum of personal credits`);
}

admin.close(); annS.close(); claimS.close(); fayDev.close();
await mf.dispose();
console.log(`CUPSTATS2 cup history integrity: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
