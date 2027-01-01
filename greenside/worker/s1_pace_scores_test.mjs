// A round shared with a club for pace ("Never names, scores or locations") never reaches the club's score averages.
import { kit, holes } from "./p13_kit.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const C18 = holes(18);
const k = await kit(), T = Date.now();
const [OWN, GOLF] = await Promise.all([["ownr", "Olive Owner"], ["glfr", "Gale Golfer"]].map(([u, n]) => k.signup(u + "s1", n)));
const org = (await k.post("/api/org/create", OWN, { name: "Lakeside GC" })).orgId;
await k.post(`/api/org/${org}/pace-settings`, OWN, { acceptShared: true });
const LOC = { lat: 43.2, lng: -89.1, courseName: "Lakeside", course: C18 }, CARD = { reason: "test scorecard" };
const score = async (code, pid, name, over, n = 18) => { const s = await k.ws(`/api/round/${code}/connect`); s.send({ type: "addPlayer", id: pid, name, hcp: 9, group: "1" }); const ses = await s.until((m) => m.type === "session" && m.pid === pid); s.send({ type: "identify", pid, sk: ses.sk, rid: 1 }); await s.until((m) => m.type === "identified");
  for (let h = 1; h <= n; h++) s.send({ type: "op", op: { opId: `${pid}-${h}`, kind: "score", player: pid, hole: h, value: C18[h - 1].par + over, seq: h, basis: 0 } }); await s.until((m) => m.type === "opAck" && m.opId === `${pid}-${n}`); s.close(); };
const oc = (await k.post(`/api/org/${org}/outing`, OWN, { name: "Member Guest", teamMode: "bestball", customCard: CARD, ...LOC, players: [] })).code; await k.post(`/api/org/${org}/outing/${oc}/schedule`, OWN, { startsAt: T - 5 * 3600000, tz: "America/Chicago" });
await Promise.all([["o1", "Ona", 1], ["o2", "Pip", 1], ["o3", "Quin", 1], ["o4", "Ray", 1]].map(([p, n, o]) => score(oc, p, n + " Outing", o)));
const ev = await k.post("/api/round", GOLF, { name: "Morning four", ...LOC, players: [] }); await Promise.all(["Zara", "Yuri", "Xena", "Will", "Vic"].map((n, i) => score(ev.code, "e" + i, n + " Everyday", 4)));
const read = () => k.get(`/api/org/${org}/reports?days=30`, OWN), cards = (r) => (r.scoring?.facilities || []).map((f) => f.cards).join();
{ const r = await read(); ok(r.s === 200 && cards(r) === "4", `the club's own outing: four cards (${cards(r)})`); }
await k.post(`/api/round/${ev.code}/pace-share`, GOLF, { orgId: org, token: ev.adminToken });
{ const r = await read(); ok(r.report.events.some((e) => e.src === "everyday"), "the shared round is in the pace report"); ok(cards(r) === "4" && !r.scoring.facilities.some((f) => f.bySource?.everyday), `its five cards are in no average (${cards(r)})`); }
await k.stop?.(); console.log(`Shared for pace, never scores: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
