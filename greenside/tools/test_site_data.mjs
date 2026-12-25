// The practice accounts, rounds and events on the test site (tools/test_site.mjs seed). Everything is made through the
// app's own public API, as a golfer or an organizer would make it. Runs against the test Worker's address or this machine
// and nothing else (`seedable`). The password comes from the environment, is never printed, and is never in this repository.
import { createHash } from "node:crypto";
import { seedable, seedRounds } from "./test_site.mjs";
import { LOGIN, LOGIN2 } from "./test_site_steps.mjs";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const passwordProblem = (p) => (!p ? "no test password is set" : String(p).length < 12 ? "the test password is shorter than 12 characters" : "");

export function client(url, password, { f = fetch, WS = globalThis.WebSocket } = {}) {
  if (!seedable(url)) throw new Error(`refused: ${url} is not the test site`);
  const bad = passwordProblem(password); if (bad) throw new Error(bad);
  const base = url.replace(/\/$/, "");
  const call = async (path, acct, body, method, extra = {}) => {
    const r = await f(base + path, { method: method || (body ? "POST" : "GET"), headers: { ...(body ? { "content-type": "application/json" } : {}), ...(acct ? { "x-account-id": acct.id, "x-account-secret": acct.secret } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = {}; } return { status: r.status, d };
  };
  const need = async (what, ...a) => { const r = await call(...a); if (r.status >= 400 || r.d.ok === false) throw new Error(`${what}: ${r.status} ${String(r.d.error || r.d.message || "")}`); return r.d; };
  const socket = (path) => new Promise((res, rej) => { const w = new WS(base.replace(/^http/, "ws") + path); w.onopen = () => res(w); w.onerror = () => rej(new Error(`no connection: ${path.split("/").slice(0, 3).join("/")}`)); });
  return { base, call, need, socket, password };
}
/** Before the owner has chosen a password: sign-ins nobody uses, with a one-time password, so pattest stays free for later. */
export const setupNames = (password) => { const h = createHash("sha256").update(password).digest("hex").slice(0, 10); return [`setupa_${h}`, `setupb_${h}`]; };
/** The two sign-ins: made on the first publish, signed in to afterwards. */
export async function accounts(c, [first, second] = [LOGIN, LOGIN2]) {
  const one = async (username, name) => {
    let r = await c.call("/api/account/signup", null, { username, password: c.password, name });
    const why = r.d.error || ""; if (!r.d.ok) r = await c.call("/api/account/login", null, { username, password: c.password });
    if (!r.d.ok) throw new Error(`${username}: cannot sign up (${why}) or sign in (${r.d.error || r.status}). Was the test password changed after the first publish?`);
    return { id: r.d.accountId, secret: r.d.secret, name };
  };
  return { pat: await one(first, "Pat Tester"), robin: await one(second, "Robin Tester") };
}
/** A fresh set of practice rounds and events. Returns the screens the checklist's buttons open. */
export async function practice(c, { pat, robin }, { now = Date.now(), club = true } = {}) {
  const L = {}, [V, W] = seedRounds(), G = { p1: "Pat Tester", p2: "Robin Tester", p3: "Alex Example", p4: "Jo Sample" };
  const four = Object.entries(G).map(([id, name], i) => ({ id, name, hcp: 8 + i * 4, group: "1" })), pars = V.course.map((h) => h.par);
  const find = async (n) => ((await c.need("course search", `/api/courses/search?q=${encodeURIComponent(n)}`)).courses || []).find((x) => x.name === n) || {};
  const vid = (await find(V.courseName)).id, wid = (await find(W.courseName)).id; if (!vid || !wid) throw new Error("the two test courses are missing");
  await c.call("/api/account/friends", pat, { add: { id: robin.id, name: robin.name } });
  L.adminMap = `#/admin/course/${vid}/map`; L.history = "#/history"; L.stats = "#/stats"; L.home = "#/";
 

  const round = async (what, course, id, name, o = {}) => (await c.need(what, "/api/round", pat, { ...course, courseId: id, name, players: four.slice(0, 2), formats: { gross: true }, handicapMode: "gross", ...o })).code;
  const score = async (code, rows, stats = []) => { const w = await c.socket(`/api/round/${code}/connect`); await wait(150); for (const [p, l] of rows) l.forEach((v, i) => w.send(JSON.stringify({ type: "score", playerId: p, hole: i + 1, strokes: v }))); stats.forEach((o, i) => Object.entries(o).forEach(([key, value]) => w.send(JSON.stringify({ type: "stat", playerId: "p1", hole: i + 1, key, value })))); await wait(600); w.close(); };
  L.roundVerified = "#/r/" + await round("checked-map round", V, vid, "Checked Map Round");
  L.roundWithheld = "#/r/" + await round("unchecked-map round", W, wid, "Unchecked Map Round");
  L.roundLive = "#/r/" + await round("live round", V, vid, "Practice Live Round");
  L.roundOffline = "#/r/" + await round("airplane round", V, vid, "Airplane Mode Round", { players: four, games: { wolf: true, nassau: true } });
  await score(L.roundOffline.slice(4), [["p1", [6]], ["p2", [6]], ["p3", [4]], ["p4", [4]]]);   // Pat's side is one down, so Press is offered
  // four finished rounds, each a real one with every hole scored, filed in the golfer's history the way the app files it
  for (const [i, days] of [[1, 3], [2, 9], [3, 16], [4, 30]]) {
    const s = pars.map((p, h) => p + (h % 3 === 0 || h < i * 2 - 2 ? 1 : 0)), at = now - days * 86400000, code = await round("finished round", V, vid, `Practice Round ${i}`, { players: four.slice(0, 1) });
    const st = pars.map((p, h) => ({ putts: 2, ...(p > 3 ? { fir: h % 2 === 0 } : {}) }));
    await score(code, [["p1", s]], st);
    await c.need("practice history", "/api/account/round", pat, { code, me: "p1", name: `Practice Round ${i}`, courseName: V.courseName, courseId: vid, teeName: V.teeName, course: V.course, players: [{ id: "p1", name: G.p1 }],
      scores: { p1: Object.fromEntries(s.map((v, h) => [h + 1, v])) }, stats: { p1: Object.fromEntries(st.map((v, h) => [h + 1, v])) }, source: "casual", endedAt: at, savedAt: at }, "PUT");
  }
  // the first account to open the test club owns it for good, so it waits for the practice sign-in the owner will have
  if (club) await testClub(c, pat, L, { four, G, now });

  const day = (n) => new Date(now + n * 86400000).toISOString().slice(0, 10), y = new Date(now).getUTCFullYear();
  const lg = await c.need("league", "/api/league/create", pat, { name: "Practice League", tz: "America/Chicago" }), adm = (b) => c.need("league " + b.op, `/api/league/${lg.code}/admin`, pat, b, "POST", { "x-league-admin": lg.adminSecret });
  const sv = await adm({ op: "season.save", season: { name: `${y} Season`, start: day(-60), end: day(120), format: "stroke", flightMode: "none", points: [10, 8, 6, 5], participation: 1, dropWorst: 0 } });
  for (const p of four) await adm({ op: "member.save", member: { name: p.name, hcp: p.hcp } });
  await adm({ op: "event.save", event: { seasonId: sv.seasons[0].id, date: day(1), holes: 9, name: "Week 1" } });
  L.league = "#/leagues/" + lg.code;

  const cup = await c.need("Ryder Cup", "/api/cup/create", pat, { name: "Practice Ryder Cup", method: "gross", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } }, course: { name: V.courseName, where: V.courseWhere, catalogCourseId: vid, holes: V.course } });
  { const w = await c.socket(`/api/cup/${cup.code}`), say = async (o) => { w.send(JSON.stringify({ ...o, reqId: Math.random().toString(36).slice(2), token: cup.adminToken })); await wait(200); }, st = async () => c.need("Ryder Cup", `/api/cup/${cup.code}`, pat); await wait(150);
    await say({ type: "rosterAdd", players: four.map((p, i) => ({ name: p.name, hcp: p.hcp, team: i % 2 ? "B" : "A", ...(i === 0 ? { acctId: pat.id } : {}) })) }); await say({ type: "sessionAdd", name: "Singles", format: "singles" });
    const a = await st(), id = (n) => (a.roster || []).find((p) => p.name === n)?.id; await say({ type: "matchAdd", sessionId: a.sessions?.[0]?.id, sideA: [id(G.p1)], sideB: [id(G.p2)] }); await say({ type: "matchAdd", sessionId: a.sessions?.[0]?.id, sideA: [id(G.p3)], sideB: [id(G.p4)] });
    const m = (await st()).matches?.[0]; if (!m) throw new Error("Ryder Cup: no match was made");
    for (let h = 0; h < 4; h++) { await say({ type: "score", matchId: m.id, slot: m.sideA[0], hole: h, value: pars[h] }); await say({ type: "score", matchId: m.id, slot: m.sideB[0], hole: h, value: pars[h] + (h % 2) }); }
    w.close(); }
  L.cup = "#/cup/" + cup.code;
  await score(L.roundLive.slice(4), [["p1", pars.slice(0, 2)], ["p2", pars.slice(0, 2).map((p) => p + 1)]]);
  return L;
}
async function testClub(c, pat, L, { four, G, now }) {
  // the test club (this account is the test site's platform owner): a TV, an outing and a tournament on its own course
  let club; for (let i = 0; ; i++) { club = await c.call("/api/org/test-club", pat, {}); if (club.d.ok) break; if (i >= 30) throw new Error(`test club: ${club.status} ${club.d.error || ""}`); await wait(4000); }   // a new setting takes a moment to reach every server
  const org = club.d.orgId, got = club.d.course && await c.need("test club course", `/api/courses/${club.d.course.id}`, pat), cc = got && { ...club.d.course, ...(got.course || got) }; if (!cc?.holes?.length) throw new Error("the test club has no course");
  L.tv = `#/tv/${org}/${(await c.need("TV key", `/api/org/${org}/tv-key`, pat, {})).key}`;
  const out = await c.need("outing", `/api/org/${org}/outing`, pat, { name: "Practice Outing", courseName: cc.name, courseId: cc.id, course: cc.holes, tees: cc.tees, teeName: cc.tees?.[0]?.name, lat: cc.lat, lng: cc.lng, players: four, formats: { gross: true }, handicapMode: "gross", teamMode: false });
  L.outing = "#/r/" + out.code;
  const T = cc.tees?.[0] || {}, th = T.holes || cc.holes, tour = await c.need("tournament", `/api/org/${org}/tournament`, pat, { cfg: { name: "Practice Tournament", startsAt: now + 86400000, course: { id: cc.id, name: cc.name, where: cc.where || "", teeName: T.name || "", layout: "18", holeNums: th.map((h) => h.num), pars: th.map((h) => h.par), si: th.map((h) => h.si), yards: th.map((h) => h.yards), rating: T.rating, slope: T.slope }, checkin: "off", format: "gross" }, lat: cc.lat, lng: cc.lng });
  await c.need("tournament opening", `/api/org/${org}/tournament/${tour.code}/admin`, pat, { action: "publish" });
  await c.need("tournament entry", `/api/tournament/${tour.code}/register`, pat, { name: G.p1, hcpIndex: 8 });
  L.tournament = "#/t/" + tour.code;
}
