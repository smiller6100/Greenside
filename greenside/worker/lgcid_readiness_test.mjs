// LGCID — league readiness semantics: confirmed server completeness vs known unsynced operations vs unknown/stale device
// sync status. A server can't see an offline phone's outbox, so a phone that joined or scored and hasn't checked in
// recently is UNKNOWN, never assumed clean. Real worker bundle (miniflare; real League + GolfRound DOs, real socket
// protocol). TEST_MODE only for the aging seam (__test_age_dev) so "stale" is exercised without waiting 10 minutes.
//   1 pure: classify / deviceStatuses (affects scope) / cardReadiness / roundReadiness / copy
//   2 confirmed: every expected phone checked in clean -> filed, sync "confirmed"
//   3 unknown (never reported): refused for members and admin alike unless acknowledged; member ack is audited;
//     admin ack needs a reason; card stored sync "unverified"
//   4 unknown (stale) -> reconnect re-reports -> clean; unknown (scored after its last report) -> clean on report
//   5 known unsynced: never expires into "clean"; only the admin can override (reason, audited)
//   6 identity: socket bound to one device id; spectators aren't expected; a spoofed device can't report; the
//     submitting phone is excluded; readiness preview needs league auth and never exposes device ids
//   7 conflicts stay non-overridable (even with every override)
// Run: node worker/lgcid_readiness_test.mjs (after building worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { build } from "esbuild";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const load = async (f) => { const b = await build({ entryPoints: [process.cwd() + f], bundle: true, format: "esm", write: false, platform: "neutral" }); return import("data:text/javascript;base64," + Buffer.from(b.outputFiles[0].text).toString("base64")); };

// ---- 1. pure ----
const R = await load("/src/lib/leagueReadiness.ts");
const S = await load("/worker/roundSync.ts");
{
  const now = 1_800_000_000_000, MIN = 60000;
  ok(S.classify({ pend: {}, at: 0, seen: now }, now).why === "never", "pure: a phone that never reported is unknown (never), not clean");
  ok(S.classify({ pend: {}, at: now - 11 * MIN }, now).why === "stale", "pure: a clean report older than 10 minutes is unknown (stale)");
  ok(S.classify({ pend: {}, at: now - 9 * MIN }, now).state === "clean", "pure: a clean report within 10 minutes is clean");
  ok(S.classify({ pend: {}, at: now - 2 * MIN, opAt: now - MIN }, now).why === "after_score", "pure: a score accepted after the last report makes it unknown");
  ok(S.classify({ pend: { a: 2 }, at: now - 3 * 24 * 60 * MIN }, now).state === "pending", "pure: a pending report never ages into clean");
  const st = { players: [{ id: "a", name: "Amy", group: "1" }, { id: "b", name: "Ben", group: "1" }, { id: "c", name: "Cy", group: "2" }] };
  const all = { d1: { pend: {}, at: 0, pid: "b", seen: now }, d2: { pend: {}, at: now, coord: true, seen: now }, d3: { pend: {}, at: 0, seen: now }, d4: { pend: {}, at: now, opAt: now - MIN, opPids: ["c"] } };
  let ds = S.deviceStatuses(all, st, "d2", now);
  ok(ds.length === 2 && !ds.some((d) => d.label === "the host's phone"), "pure: the submitting phone is excluded; a device that never joined or scored isn't expected");
  ok(ds.find((d) => d.label === "Ben's phone")?.affects.join() === "a,b,c", "pure: casual round: a phone could have scored anyone");
  ds = S.deviceStatuses(all, { ...st, outing: true }, "", now);
  ok(ds.find((d) => d.label === "Ben's phone")?.affects.join() === "a,b" && ds.find((d) => d.label === "the host's phone")?.affects.length === 3 && ds.find((d) => d.label === "a phone")?.affects.join() === "c", "pure: outing: own group, the host everyone, a scorer whoever it scored");
  ok(!JSON.stringify(ds).includes("d1") && !JSON.stringify(ds).includes("d4"), "pure: device ids never appear in the status list");
  const card = { course: [1, 2].map((num) => ({ num, par: 4 })), scores: { a: { 1: 4, 2: 4 }, b: { 1: 4, 2: 5 } } };
  const unk = [{ label: "Ben's phone", state: "unknown", why: "stale", at: now - 20 * MIN, seen: now - 20 * MIN, affects: ["a", "b"] }];
  const g = [{ playerId: "a", name: "Amy" }, { playerId: "b", name: "Ben" }];
  const rr = R.roundReadiness(card, g, [], unk, { tz: "UTC" });
  ok(rr.state === "unknown" && rr.cardsComplete && /^Cards complete on the server · Ben's phone hasn't checked in since \d{1,2}:\d\d (am|pm)$/.test(rr.summary), `pure: unknown summary is honest (${rr.summary})`);
  const nr = R.cardReadiness(card, g, [], unk, { tz: "UTC" });
  ok(nr.length === 2 && nr.every((x) => x.reason === "device_unknown") && /can't be ruled out/.test(nr[0].message), "pure: each affected golfer is device_unknown");
  const two = R.roundReadiness(card, g, [], [...unk, { ...unk[0], label: "a phone" }], { tz: "UTC" });
  ok(/2 phones haven't checked in \(latest contact/.test(two.summary) && two.phones.unknown === 2, `pure: two phones (${two.summary})`);
  const conf = R.roundReadiness(card, g, [], [{ label: "Ben's phone", state: "clean", at: now, seen: now, affects: ["a", "b"] }], { tz: "UTC" });
  ok(conf.state === "confirmed" && /the other phone has checked in with nothing unsent/.test(conf.summary), `pure: confirmed only with a clean check-in (${conf.summary})`);
  const none = R.roundReadiness(card, g, [], [], {});
  ok(none.state === "confirmed" && /no other phone has scored in this round/.test(none.summary) && !/synced/.test(none.summary), "pure: with no expected phone the summary says so, and never claims 'synced'");
  const pend = R.roundReadiness(card, g, [{ playerId: "b", count: 2, at: now }], [], {});
  ok(pend.state === "unsynced" && /2 scores on another phone haven't reached the round/.test(pend.summary), "pure: known unsynced");
  const inc = R.roundReadiness({ ...card, scores: { a: { 1: 4 }, b: { 1: 4, 2: 4 } } }, g, [], unk, {});
  ok(inc.state === "incomplete" && /^Cards not complete on the server · 1 golfer has holes with no score$/.test(inc.summary), `pure: incomplete comes first (${inc.summary})`);
  ok(R.overrideFor("device_unknown") === "unverified" && R.overridesAllowed(false).join() === "unverified" && R.overridesAllowed(true).length === 3 && R.overrideFor("score_conflict") === null, "pure: override semantics (members may only acknowledge an unknown phone; conflicts never)");
}

const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", TEST_MODE: "1" },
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
const course18 = PARS.map((par, i) => ({ num: i + 1, par, yards: 380, si: i + 1 }));
const flat = (n) => Array(18).fill(n);
// [P8-INTEG] "today" in the league's own zone (America/Toronto), not UTC: between 00:00 and ~05:00 UTC the UTC date
// is tomorrow in Toronto, the event would be in the future and filing is (correctly) refused — a clock-dependent test failure.
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const until = async (fn, pred) => { for (let i = 0; i < 400; i++) { const v = await fn(); if (pred(v)) return v; await sleep(15); } return null; };
const cnt = (s) => Object.values(s.scores || {}).reduce((n, c) => n + Object.keys(c || {}).length, 0);
async function makeRound(players, rows) {
  const r = await post("/api/round", { name: "League night", noClubAssist: true, courseName: "Wanaki GC", players: [], course: course18, formats: { net: true }, handicapMode: "perHole" });
  const ws = (await mf.dispatchFetch(`${base}/api/round/${r.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const sk = {}; ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "session") sk[d.pid] = d.sk; } catch {} });
  for (const p of players) ws.send(JSON.stringify({ type: "addPlayer", id: p.id, name: p.name, hcp: 0 }));
  await until(() => get(`/api/round/${r.code}`), (s) => players.every((p) => (s.players || []).some((x) => x.id === p.id)) && players.every((p) => sk[p.id]));
  for (const [pid, arr] of rows) arr.forEach((v, i) => { if (v != null) ws.send(JSON.stringify({ type: "score", playerId: pid, hole: i + 1, strokes: v })); });
  await until(() => get(`/api/round/${r.code}`), (s) => cnt(s) >= rows.reduce((n, [, a]) => n + a.filter((v) => v != null).length, 0));
  return { code: r.code, host: r.adminToken, sk, ws };
}
// A phone: optionally identifies (with its device id, as the current app does), then reports/scores.
async function phone(code, { pid = "", sk = "", dev = "" } = {}) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const msgs = []; ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  if (pid) { ws.send(JSON.stringify({ type: "identify", pid, sk, rid: 1, ...(dev ? { dev } : {}) })); await until(async () => msgs, (m) => m.some((x) => x.type === "identified")); }
  const send = (o) => ws.send(JSON.stringify(o));
  return { ws, msgs, send, close: () => { try { ws.close(); } catch {} } };
}
const rstub = async (code) => { const n = await mf.getDurableObjectNamespace("GOLF_ROUND"); return n.get(n.idFromName(code)); };
const verify = async (code, dev = "") => (await (await rstub(code)).fetch("https://do/league-verify", { method: "POST", body: JSON.stringify({ dev }) })).json();
const devState = async (code, label, exclude = "") => ((await verify(code, exclude)).devices || []).find((d) => d.label === label);
const age = async (p, dev, ms) => { const n = p.msgs.length; p.send({ type: "__test_age_dev", dev, ms }); await until(async () => p.msgs.slice(n), (m) => m.some((x) => x.type === "__test_aged")); };
const V2 = { "x-league-client": "2" };
async function league(name) { const CH = await creatorH(); const c = await post("/api/league/create", { name, tz: "America/Toronto" }, CH); return { code: c.code, A: { "x-league-admin": c.adminSecret, ...CH } }; } // P10-A: the signed-in creator is the commissioner account (the shared secret alone no longer administers it)
const adm = (L, op, body = {}, h = {}) => post(`/api/league/${L.code}/admin`, { op, ...body }, { ...L.A, ...h });
const season = () => ({ name: "S", start: addDays(today, -40), end: addDays(today, 40), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true });
const evOf = async (L, id) => (await get(`/api/league/${L.code}/state`, L.A)).events.find((e) => e.id === id);
const lastAudit = (E, op) => [...(E.audit || [])].reverse().find((a) => a.op === op);
const ready = (L, code, h, dev) => post(`/api/league/${L.code}/readiness`, { roundCode: code, ...(dev ? { dev } : {}) }, h);

async function run() {
  console.log("LGCID — league readiness: confirmed / known unsynced / unknown");
  const L = await league("Sync League");
  const sid = (await adm(L, "season.save", { season: season() })).seasons[0].id;
  const mkEv = async (name) => (await adm(L, "event.save", { event: { seasonId: sid, date: today, holes: 18, name } })).events.find((e) => e.name === name);
  const amyA = await creatorH("Amy Day"), benA = await creatorH("Ben Ross"); // P10-A2: self-service joining needs a verified GS2 account; each golfer signs up, and (P10-D) acts with token + account.
  const amy = await post(`/api/league/${L.code}/join`, { name: "Amy Day" }, amyA), ben = await post(`/api/league/${L.code}/join`, { name: "Ben Ross" }, benA);
  const AMY = { "x-league-token": amy.memberToken, ...amyA }, BEN = { "x-league-token": ben.memberToken, ...benA };

  // ---- 2. confirmed ----
  const ev2 = await mkEv("Confirmed");
  const R2 = await makeRound([{ id: "a2", name: "Amy Day" }, { id: "b2", name: "Ben Ross" }], [["a2", flat(4)], ["b2", flat(5)]]);
  const benP = await phone(R2.code, { pid: "b2", sk: R2.sk.b2, dev: "dev-ben-2" });
  ok((await devState(R2.code, "Ben Ross's phone"))?.why === "never", "a phone that identified (joined) but never reported is expected and unknown");
  benP.send({ type: "syncReport", dev: "dev-ben-2", pend: {} });
  ok(await until(() => devState(R2.code, "Ben Ross's phone"), (d) => d?.state === "clean"), "an empty report is a clean check-in (recorded, not deleted)");
  let pr = await ready(L, R2.code, AMY, "dev-amy-2");
  ok(pr.ok && pr.readiness.state === "confirmed" && /^Cards complete on the server · the other phone has checked in with nothing unsent \(latest \d{1,2}:\d\d (am|pm)\)$/.test(pr.readiness.summary) && pr.readiness.phones.expected === 1 && pr.readiness.phones.clean === 1, `preview: confirmed (${pr.readiness?.summary})`);
  ok(!JSON.stringify(pr).includes("dev-ben-2") && !JSON.stringify(await verify(R2.code)).includes("dev-ben-2"), "device ids never leave the round");
  let s = await post(`/api/league/${L.code}/submit`, { roundCode: R2.code, eventId: ev2.id, asPlayerId: "a2", playerKey: R2.sk.a2, roundToken: R2.host, dev: "dev-amy-2" }, AMY);
  let E = await evOf(L, ev2.id);
  ok(s.ok && s.readiness?.state === "confirmed" && E.results[amy.memberId]?.sync === "confirmed" && E.pending[ben.memberId]?.sync === "confirmed", "filed with sync 'confirmed' (Amy's card and Ben's suggestion)");
  benP.close();

  // ---- 3. unknown: a phone that scored and never reported (e.g. an older app, or offline since) ----
  const ev3 = await mkEv("Unknown");
  const R3 = await makeRound([{ id: "a3", name: "Amy Day" }, { id: "b3", name: "Ben Ross" }], [["a3", flat(4)], ["b3", flat(5)]]);
  const old = await phone(R3.code, {}); // never identifies, scores with its device tag, never reports
  old.send({ type: "op", op: { opId: "u-1", kind: "score", playerId: "b3", hole: 18, value: 5, scorer: "dev-old-3", seq: 0, basis: 1 } });
  await until(async () => old.msgs, (m) => m.some((x) => x.opId === "u-1"));
  const d3 = await devState(R3.code, "a phone");
  ok(d3?.state === "unknown" && d3.why === "never" && d3.affects.length === 2, `a phone that scored without ever reporting is unknown (${d3?.state}/${d3?.why}), for every golfer it could have scored`);
  old.close();
  pr = await ready(L, R3.code, AMY);
  ok(pr.readiness.state === "unknown" && pr.readiness.cardsComplete && /^Cards complete on the server · 1 phone hasn't checked in since \d{1,2}:\d\d (am|pm)$/.test(pr.readiness.summary), `preview: honest unknown (${pr.readiness.summary})`);
  ok(!/synced|all phones/i.test(pr.readiness.summary), "…never claims every phone is synced");
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R3.code, eventId: ev3.id, asPlayerId: "a3", playerKey: R3.sk.a3, roundToken: R3.host }, AMY);
  ok(s.status === 409 && s.error === "card_not_ready" && s.golfers.every((g) => g.reason === "device_unknown") && s.canOverride?.join() === "unverified" && s.readiness?.state === "unknown", "member submit: refused (device_unknown), offered only the 'unverified' acknowledgement");
  ok(!(await evOf(L, ev3.id)).results[amy.memberId], "…nothing filed");
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R3.code, eventId: ev3.id, asPlayerId: "a3", playerKey: R3.sk.a3, roundToken: R3.host, override: ["unverified"] }, AMY);
  E = await evOf(L, ev3.id);
  const ua = lastAudit(E, "readiness.unverified");
  ok(s.ok && s.unverified?.includes("Amy Day") && E.results[amy.memberId]?.sync === "unverified" && E.results[amy.memberId]?.complete, "member acknowledges: Amy's complete card is filed, stored sync 'unverified'");
  ok(ua && ua.by === amy.memberId && /1 phone hasn't checked in since/.test(ua.detail) && /Amy Day/.test(ua.detail), `…and the acknowledgement is in the week's history (${ua?.detail})`);
  ok(!lastAudit(E, "readiness.override"), "…recorded as an acknowledgement, not as an admin override");
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R3.code, eventId: ev3.id, asPlayerId: "b3", playerKey: R3.sk.b3, override: ["unsynced", "incomplete"], reason: "x" }, BEN);
  ok(s.status === 409 && s.error === "card_not_ready", "a member can't use the admin's overrides to get past an unknown phone");
  E = await evOf(L, ev3.id);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R3.code, eventId: ev3.id, ifRev: E.rev, assign: { b3: "m:" + ben.memberId }, override: ["unverified"] }, { ...L.A, ...V2 });
  ok(s.status === 400 && s.error === "reason_required", "the admin's acknowledgement needs a reason");
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R3.code, eventId: ev3.id, ifRev: E.rev, assign: { b3: "m:" + ben.memberId }, override: ["unverified"], reason: "Ben's old phone; card checked with him" }, { ...L.A, ...V2 });
  E = await evOf(L, ev3.id);
  ok(s.ok && E.results[ben.memberId]?.sync === "unverified" && lastAudit(E, "readiness.unverified")?.reason === "Ben's old phone; card checked with him", "admin with a reason: filed 'unverified', reason audited");

  // ---- 4. stale -> reconnect; scored after its last report ----
  const ev4 = await mkEv("Stale");
  const R4 = await makeRound([{ id: "a4", name: "Amy Day" }, { id: "b4", name: "Ben Ross" }], [["a4", flat(4)], ["b4", flat(5)]]);
  let b4 = await phone(R4.code, { pid: "b4", sk: R4.sk.b4, dev: "dev-ben-4" });
  b4.send({ type: "syncReport", dev: "dev-ben-4", pend: {} });
  await until(() => devState(R4.code, "Ben Ross's phone"), (d) => d?.state === "clean");
  await age(b4, "dev-ben-4", 11 * 60000);
  const st4 = await devState(R4.code, "Ben Ross's phone");
  ok(st4?.state === "unknown" && st4.why === "stale", "a clean report older than 10 minutes becomes unknown (stale), not clean");
  pr = await ready(L, R4.code, AMY);
  ok(pr.readiness.state === "unknown" && /Ben Ross's phone hasn't checked in since/.test(pr.readiness.summary), `preview names the phone (${pr.readiness.summary})`);
  b4.close();
  b4 = await phone(R4.code, { pid: "b4", sk: R4.sk.b4, dev: "dev-ben-4" }); // reconnect: the app identifies, then re-reports
  b4.send({ type: "syncReport", dev: "dev-ben-4", pend: {} });
  ok(await until(() => devState(R4.code, "Ben Ross's phone"), (d) => d?.state === "clean"), "on reconnect the phone re-reports and is clean again");
  b4.send({ type: "op", op: { opId: "s4-1", kind: "score", playerId: "b4", hole: 18, value: 6, scorer: "dev-ben-4", seq: 0, basis: 1 } });
  await until(async () => b4.msgs, (m) => m.some((x) => x.opId === "s4-1"));
  ok((await devState(R4.code, "Ben Ross's phone"))?.why === "after_score", "a score accepted after its last report: unknown until it reports again");
  b4.send({ type: "syncReport", dev: "dev-ben-4", pend: {} });
  ok(await until(() => devState(R4.code, "Ben Ross's phone"), (d) => d?.state === "clean"), "…its empty outbox report clears it");
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R4.code, eventId: ev4.id, asPlayerId: "a4", playerKey: R4.sk.a4, roundToken: R4.host }, AMY);
  ok(s.ok && s.recorded.includes("Amy Day") && s.readiness.state === "confirmed", "then the card files as confirmed");

  // ---- 5. known unsynced: never ages into clean; admin only ----
  const ev5 = await mkEv("Pending");
  const R5 = await makeRound([{ id: "a5", name: "Amy Day" }, { id: "b5", name: "Ben Ross" }], [["a5", flat(4)], ["b5", flat(5)]]);
  const b5 = await phone(R5.code, { pid: "b5", sk: R5.sk.b5, dev: "dev-ben-5" });
  b5.send({ type: "syncReport", dev: "dev-ben-5", pend: { b5: 2 } });
  await until(() => devState(R5.code, "Ben Ross's phone"), (d) => d?.state === "pending");
  await age(b5, "dev-ben-5", 13 * 3600000); // past the old 12 h expiry that used to drop it (and so call it clean)
  const v5 = await verify(R5.code);
  ok(v5.devicePending.some((d) => d.playerId === "b5" && d.count === 2) && (await devState(R5.code, "Ben Ross's phone"))?.state === "pending", "a 13-hour-old pending report is still known unsynced (age never turns it into clean)");
  b5.close();
  pr = await ready(L, R5.code, BEN);
  ok(pr.readiness.state === "unsynced" && /2 scores on another phone haven't reached the round/.test(pr.readiness.summary), `preview: known unsynced (${pr.readiness.summary})`);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R5.code, eventId: ev5.id, asPlayerId: "a5", playerKey: R5.sk.a5, roundToken: R5.host, override: ["unverified"] }, AMY);
  ok(s.ok && s.recorded.includes("Amy Day") && s.notReady?.[0]?.reason === "device_pending" && !s.canOverride, "member: Amy filed, Ben refused; acknowledging 'unverified' doesn't pass a known unsynced report; no override offered to a member");
  E = await evOf(L, ev5.id);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R5.code, eventId: ev5.id, ifRev: E.rev, assign: { b5: "m:" + ben.memberId } }, { ...L.A, ...V2 });
  ok(s.status === 409 && s.canOverride?.join() === "unsynced", "admin: offered 'unsynced'");
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R5.code, eventId: ev5.id, ifRev: E.rev, assign: { b5: "m:" + ben.memberId }, override: ["unsynced"], reason: "Phone lost; card checked" }, { ...L.A, ...V2 });
  E = await evOf(L, ev5.id);
  ok(s.ok && E.results[ben.memberId]?.sync === "override" && lastAudit(E, "readiness.override")?.reason === "Phone lost; card checked", "admin override with a reason: filed (sync 'override'), audited");

  // ---- 6. identity, spectators, exclusion, auth ----
  const R6 = await makeRound([{ id: "a6", name: "Amy Day" }, { id: "b6", name: "Ben Ross" }], [["a6", flat(4)], ["b6", flat(5)]]);
  const spec = await phone(R6.code, {});
  spec.send({ type: "syncReport", dev: "dev-spec-6", pend: { a6: 3 } });
  const b6 = await phone(R6.code, { pid: "b6", sk: R6.sk.b6, dev: "dev-ben-6" });
  b6.send({ type: "syncReport", dev: "dev-ben-6", pend: {} });
  await until(() => devState(R6.code, "Ben Ross's phone"), (d) => d?.state === "clean");
  b6.send({ type: "syncReport", dev: "dev-other-6", pend: { a6: 4 } }); // the same socket naming another device
  await sleep(80);
  const v6 = await verify(R6.code);
  ok(v6.devices.length === 1 && !v6.devicePending.length, "a spectator (never identified, never scored) is neither expected nor able to report; a socket can't report for another device id");
  ok(!(await verify(R6.code, "dev-ben-6")).devices.length, "the submitting phone is excluded (its own outbox is checked in the app)");
  ok((await ready(L, R6.code, {})).status === 403, "the readiness preview needs league membership");
  ok((await ready(L, "ZZZZZ9", AMY)).status === 404, "an unknown round is a 404");
  spec.close(); b6.close();

  // ---- 7. conflicts stay non-overridable ----
  const R7 = await makeRound([{ id: "a7", name: "Amy Day" }], [["a7", flat(4)]]);
  const c7 = await phone(R7.code, {});
  c7.send({ type: "op", op: { opId: "c7-1", kind: "score", playerId: "a7", hole: 3, value: 7, scorer: "dev-c7", seq: 0, basis: 0 } });
  await until(async () => c7.msgs, (m) => m.some((x) => x.opId === "c7-1"));
  const ev7 = await mkEv("Conflict");
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R7.code, eventId: ev7.id, override: ["incomplete", "unsynced", "unverified"], reason: "force" }, L.A);
  ok(s.status === 409 && s.error === "score_conflict", "a conflict is never overridable, whatever is acknowledged");
  pr = await ready(L, R7.code, AMY);
  ok(pr.readiness.state === "conflict" && /resolve it on the scorecard/.test(pr.readiness.summary), "preview: conflict");
  c7.close();
  for (const r of [R2, R3, R4, R5, R6, R7]) try { r.ws.close(); } catch {}
}
try { await run(); } catch (e) { FAIL++; console.log("  FAIL: exception", e?.stack || e); }
await mf.dispose();
console.log(`LGCID league readiness: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
