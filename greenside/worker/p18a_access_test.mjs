// Package 18A — staff permission is the last thing read before an answer leaves. Every case is a real request held open
// while another real request (removal, a new role, a withdrawn share, a changed display key) is answered by the same Worker.
//   A  the live board   B  reports, displays   C  events, registrations and exports   D  the club cannot say   E  ordinary use
import { kit, holes } from "./p13_kit.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const k = await kit({ bundle: process.env.BUNDLE || "worker_bundle.mjs" }), wait = (ms) => new Promise((r) => setTimeout(r, ms));
// How long an answer is held open. What happens in the meantime has to be over before it is let go, also on a slow machine: a removal that only ended after the answer left
// proves nothing. Measured against this machine, and `inTime` says so if it was still too short.
const t0 = Date.now(); for (let i = 0; i < 5; i++) await k.get("/api/courses/search?q=zz"); const LONG = Math.min(5000, Math.max(1500, 60 * ((Date.now() - t0) / 5))), HOLD = { "x-test-hold-last": String(Math.round(LONG)) };
const inTime = (from) => { const took = Date.now() - from; if (took >= LONG) ok(false, `this machine needed ${took} ms for what had to happen within ${Math.round(LONG)} ms: the next check says nothing about the app`); };
const [OWN, MAN, GOLF, OUT] = await Promise.all([["ownr", "Olive Owner"], ["mana", "Mona Manager"], ["glfr", "Gale Golfer"], ["outs", "Otto Outsider"]].map(([u, n]) => k.signup(u + "p18a", n)));
const org = (await k.post("/api/org/create", OWN, { name: "Lakeside GC" })).orgId, P = `/api/org/${org}`, orgNs = await k.orgStub(org), seam = (p, b) => orgNs.fetch("https://do/" + p, { method: "POST", body: JSON.stringify(b) });
const join = async (role) => { const i = await k.post(`${P}/invite`, OWN, { role }); await k.post(`${P}/accept`, MAN, { code: i.code }); await k.post(`${P}/setrole`, OWN, { accountId: MAN.id, newRole: role }); };
const revoke = () => k.post(`${P}/revoke`, OWN, { accountId: MAN.id }), demote = (newRole = "viewer") => k.post(`${P}/setrole`, OWN, { accountId: MAN.id, newRole });
await join("manager"); await k.post(`${P}/pace-settings`, OWN, { acceptShared: true });
const C = holes(18), LOC = { lat: 43.2, lng: -89.1, courseName: "Lakeside", courseWhere: "Maple, WI", course: C };
const oc = (await k.post(`${P}/outing`, OWN, { name: "Member Guest", customCard: { reason: "test scorecard" }, ...LOC, players: [] })).code; await k.post(`${P}/outing/${oc}/schedule`, OWN, { startsAt: Date.now() - 3600000, tz: "America/Chicago" });
// a golfer of the outing, out on hole 3 with their location shared, and a note of the ranger about the group
const play = async (code, pid, name, pos) => { const s = await k.ws(`/api/round/${code}/connect`); s.send({ type: "addPlayer", id: pid, name, hcp: 9, group: "1" }); const ses = await s.until((m) => m.type === "session" && m.pid === pid); s.send({ type: "identify", pid, sk: ses.sk, rid: 1 }); await s.until((m) => m.type === "identified");
  for (const h of [1, 2]) s.send({ type: "op", op: { opId: `${pid}-${h}`, kind: "score", player: pid, hole: h, value: 5, seq: h, basis: 0 } }); await s.until((m) => m.type === "opAck" && m.opId === `${pid}-2`); if (pos) { s.send({ type: "pos", id: pid, lat: 43.2011, lng: -89.1022, acc: 5, hole: 3 }); await wait(150); } return s; };
const open = [await play(oc, "o1", "Ona Outing", true)]; await k.post(`${P}/ranger`, OWN, { code: oc, group: "1", action: "note", text: "Cart broke down by the pond" });
const day = await k.post("/api/round", GOLF, { name: "Morning four", ...LOC, players: [] }); open.push(await play(day.code, "e1", "Zara Everyday", false)); const share = () => k.post(`/api/round/${day.code}/pace-share`, GOLF, { orgId: org, token: day.adminToken }); await share();
const HIT = { place: /43\.2011|-89\.1022/, note: /broke down/, name: /Ona Outing/ }, has = (r) => Object.entries(HIT).filter(([, x]) => x.test(r._text)).map(([n]) => n).join();
/** One read, held open; what happens in the meantime is finished before it is let go. */
const during = async (path, who, h, act) => { const from = Date.now(), p = k.get(path, who, h); await wait(90); await act(); inTime(from); return p; };

// ---- A. the live board
{ const was = await k.get(`${P}/board`, MAN); ok(was.s === 200 && was.role === "manager" && has(was) === "place,note,name", `A1 a manager's board holds the places and the note (${was.s} ${has(was)})`);
  const out = await during(`${P}/board`, MAN, HOLD, revoke); ok(out.s === 403 && !has(out) && !out.rounds && !out.intel, `A2 removed from the staff while the board was being put together: refused, with nothing in it (${out.s} ${has(out)})`);
  await join("manager"); const low = await during(`${P}/board`, MAN, HOLD, () => demote()); ok(low.s === 200 && low.role === "viewer" && !HIT.place.test(low._text) && !HIT.note.test(low._text) && low.rounds.length === 2, `A3 made a viewer while it was being put together: the board without places and notes (${low.s} ${low.role} ${has(low)})`);
  const up = await during(`${P}/board`, MAN, HOLD, () => demote("ranger")); ok(up.s === 200 && up.role === "ranger" && HIT.place.test(up._text), "A4 the role held at the end counts, both ways"); await demote("manager");
  const gone = await during(`${P}/board`, MAN, HOLD, () => k.post(`/api/round/${day.code}/pace-share`, GOLF, { orgId: org, token: day.adminToken, on: false })); ok(gone.s === 200 && gone.rounds.length === 1 && gone.rounds.every((r) => !r.paceOnly), `A5 a golfer stops sharing while it was being put together: the round is not in it (${gone.rounds?.length})`); await share();
  const many = await Promise.all([...Array(6)].map(() => k.get(`${P}/board`, MAN, HOLD)).concat([(async (from) => { await wait(90); await revoke(); inTime(from); })(Date.now())])); ok(many.slice(0, 6).every((r) => r.s === 403 && !has(r)), `A6 six phones at once: none gets the board after the removal (${many.slice(0, 6).map((r) => r.s)})`); await join("manager"); }
// ---- B. reports and displays
{ for (const [nm, path] of [["pace report", "reports?days=7"], ["course intelligence", "intel?days=7"], ["the pace display's preview", "tv"], ["the course display's preview", "display"], ["its course", "course-map"]]) {
    const was = await k.get(`${P}/${path}`, MAN); ok(was.s === 200, `B1 ${nm}: read by staff (${was.s})`);
    const out = await during(`${P}/${path}`, MAN, HOLD, revoke); ok(out.s === 403 && !out.report && !out.intel && !out.rows && !out.course, `B1 ${nm}: removed in between: refused (${out.s} ${out._text.slice(0, 60)})`); await join("manager"); }
  const key = async () => (await k.post(`${P}/tv-key`, OWN, {})).key; let now = await key(); const K = () => ({ "x-tv-key": now });
  for (const path of ["tv", "display", "course-map", "tv-tour"]) { const was = await k.get(`${P}/${path}`, null, K()); ok(was.s === 200, `B2 ${path}: the display's own key opens it (${was.s})`);
    const old = K(); const out = await during(`${P}/${path}`, null, { ...old, ...HOLD }, async () => { now = await key(); }); ok(out.s === 403 && !out.rows && !out.boards && !out.course, `B2 ${path}: the key is changed in between: refused (${out.s})`); } }
// ---- C. events, registrations and exports: the role was read by the club's object, and the answer came late
{ const late = async (path, act, m = "GET", body) => { await seam("__test_meta_hold", { ms: Math.round(LONG) }); const from = Date.now(), p = m === "GET" ? k.get(path, MAN) : k.post(path, MAN, body); await wait(90); await act(); inTime(from); const r = await p; await seam("__test_meta_hold", { ms: 0 }); return r; };
  await k.post(`${P}/outing/${oc}/registration`, OWN, { action: "configure", enabled: true }); const E = `${P}/outing/${oc}`;
  for (const [nm, path, m = "GET"] of [["the event", E], ["registration", E + "/registration"], ["registrations", E + "/registrations"], ["the registration export", E + "/registrations/export", "POST"], ["scoring", E + "/scoring"]]) {
    const ask = () => (m === "GET" ? k.get(path, MAN) : k.post(path, MAN, {})), was = await ask(); ok(was.s === 200, `C1 ${nm}: read by a manager (${was.s} ${was._text.slice(0, 60)})`);
    const out = await late(path, revoke, m, {}); ok(out.s === 403 && !has(out), `C1 ${nm}: removed in between: refused (${out.s} ${has(out)})`); await join("manager");
    const low = await late(path, () => demote(), m, {}), plain = await ask(); ok(low.s === plain.s && (m !== "GET" || low._text.length === plain._text.length), `C2 ${nm}: made a viewer in between: exactly what a viewer gets (${low.s}/${plain.s})`); await demote("manager"); }
  const det = await during(E + "/detail", MAN, HOLD, revoke); ok(det.s === 403 && !has(det), `C3 the event's own page: refused (${det.s})`); await join("manager");
  const act = await late(E + "/scoring/set-group-name", revoke, "POST", { group: "1", name: "Early birds" }); ok(act.s === 403 && !has(act), `C4 an action whose answer comes after the removal carries nothing back (${act.s})`); await join("manager"); }
// ---- D. nobody can say whether they are still staff: nothing is sent
{ for (const path of ["board", "reports?days=7", "intel?days=7", "display", `outing/${oc}`, `outing/${oc}/registrations`]) { await seam("__test_fail_meta", { n: 1, last: true }); const r = await k.get(`${P}/${path}`, MAN); ok(r.s === 503 && !has(r), `D1 ${path}: not confirmed, not sent (${r.s} ${has(r)})`); ok((await k.get(`${P}/${path}`, MAN)).s === 200, `D1 ${path}: and sent again once it can be confirmed`); } }
// ---- E. ordinary use is as it was
{ const made = await k.post(`${P}/outing`, MAN, { name: "Twilight", customCard: { reason: "test scorecard" }, ...LOC, players: [] }); ok(made.ok && made.code, `E1 a manager makes an event (${made.s})`);
  await seam("__test_fail_meta", { n: 1, last: true }); const un = await k.post(`${P}/outing`, MAN, { name: "Twilight 2", customCard: { reason: "test scorecard" }, ...LOC, players: [] }); ok(un.ok && un.code, `E2 an event that was made is never answered with a refusal (${un.s})`); await seam("__test_fail_meta", { n: 0, last: true });
  ok((await k.get(`${P}/board`, OUT)).s === 403 && (await k.get(`${P}/board`, null)).s === 401, "E3 another club's owner and a visitor: refused as before");
  const left = await k.post(`${P}/revoke`, MAN, { accountId: MAN.id }); ok(left.ok === true || left.s === 200 || left.s === 403, `E4 leaving answers itself (${left.s})`); ok(!(await k.get(`/api/round/${day.code}`, GOLF))._h.get("x-role"), "E5 the internal mark never leaves the Worker"); ok(!(await k.get(`${P}/get`, OWN))._h.get("x-role"), "E5 nor with the club's own record"); }
for (const s of open) s.close(); await k.stop();
console.log(`p18a_access: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
