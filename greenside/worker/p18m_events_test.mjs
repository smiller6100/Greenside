// P18 M6, first step: a waiting list that fills itself, and an outing held again. The real worker, real requests, invented golfers.
import { kit, holes } from "./p13_kit.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } }, rnd = () => crypto.randomUUID() + crypto.randomUUID();
const k = await kit({ bindings: { TEST_MODE: "1" } }); const { get, post } = k, DAY = 86400000;
try {
  const O = await k.signup("m6owner", "Owner O"), M = await k.signup("m6pro", "Pro P"), R = await k.signup("m6ranger", "Ranger R"), W = await k.signup("m6wait", "Walt Waiting"), W2 = await k.signup("m6wait2", "Wanda Waiting");
  const org = (await post("/api/org/create", O, { name: "GC" })).orgId, join = async (a, role) => { const i = await post(`/api/org/${org}/invite`, O, { role }); await post(`/api/org/${org}/accept`, a, { code: i.code }); }; await join(M, "manager"); await join(R, "ranger");
  const mk = async (name) => (await post(`/api/org/${org}/outing`, O, { name, lat: 43, lng: -88, course: holes(18), courseName: "Pine Test", teeName: "White", tees: [{ name: "White", holes: holes(18) }], groupCount: 5, customCard: { reason: "test scorecard" }, formats: { net: true, stableford: true }, teamMode: "bestball" })).code;
  const reg = (c, b, a = M) => post(`/api/org/${org}/outing/${c}/registration`, a, b), list = (c, b, a = M) => post(`/api/org/${org}/outing/${c}/registrations`, a, b), rows = async (c) => (await get(`/api/org/${org}/outing/${c}/registrations?limit=50`, M)).registrations;
  const sign = async (link, names, a = null) => { const s = rnd(); return { ...(await post("/api/reg/signup", a, { regLinkId: link, idemKey: rnd(), mgmtSecret: s, kind: names.length > 1 ? "team" : "individual", teamName: null, golfers: names.map((name) => ({ name })) })), key: s }; };
  const at = Math.floor((Date.now() + 9 * DAY) / 3600000) * 3600000, tz = "America/Chicago";

  // ---- the waiting list
  const c1 = await mk("Member Day"); await post(`/api/org/${org}/outing/${c1}/schedule`, M, { startsAt: at, tz });
  let g = await reg(c1, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 4, waitlist: true, collectEmail: "off" } }); const link = g.regLinkId; if (!link) console.log(g._text);
  ok(link && g.config.autoFill === false, "an outing says whether openings fill themselves, and one from before does not");
  const four = []; for (const n of ["A One", "B Two", "C Three", "D Four"]) four.push(await sign(link, [n]));
  const w1 = await sign(link, ["Walt Waiting"], W), w2 = await sign(link, ["Wanda Waiting", "Wim Waiting"], W2), w3 = await sign(link, ["Wes Waiting"]);
  ok(w1.status === "waitlisted" && w2.status === "waitlisted" && w3.status === "waitlisted", "full: three entries wait");
  const ev = async (a, q = "&spots=1") => get(`/api/golf?day=${new Date().toISOString().slice(0, 10)}${q}`, a);
  ok((await ev(W)).events.find((e) => e.title === "Member Day")?.status === "Waitlist", "the golfer's own schedule says they are waiting");
  const gone = async (x) => post("/api/reg/manage", null, { orgId: org, pub: x.locator.pub, regId: x.regId, mgmtSecret: x.key, action: "cancel" });
  await gone(four[0]); ok((await rows(c1)).find((r) => r.id === w1.regId).status === "waitlisted", "by hand: a place that opens waits for staff");
  const on = await reg(c1, { patch: { autoFill: true } }); ok(on.config.autoFill === true && (await rows(c1)).find((r) => r.id === w1.regId).status === "registered", "switched on, the open place goes to the first in line");
  { const f = await ev(W), n = f.notices.filter((x) => x.kind === "spot"); ok(!f.events.find((e) => e.title === "Member Day")?.status && n.length === 1 && n[0].title === "Member Day" && !n[0].seen && f.count >= 1, "and that golfer is told, once"); ok(!(await ev(W, "")).notices.some((x) => x.kind === "spot"), "an app that does not know this notice is not sent it");
    await post("/api/golf/seen", W, { ids: [n[0].id] }); ok((await ev(W)).notices.find((x) => x.kind === "spot").seen, "seen stays seen"); ok(!(await ev(W2)).notices.some((x) => x.kind === "spot"), "who still waits is not told that"); }
  await gone(four[1]); { const r = await rows(c1); ok(r.find((x) => x.id === w2.regId).status === "waitlisted" && r.find((x) => x.id === w3.regId).status === "waitlisted", "one place, and a pair at the head of the line: nobody is passed"); }
  const cx = await list(c1, { action: "cancel", regId: four[2].regId }); ok(cx.ok && cx.filled === 1, "staff cancel one more: both places go to the pair, and staff are told"); ok((await rows(c1)).find((x) => x.id === w3.regId).status === "waitlisted", "the one behind them waits");
  await Promise.all([list(c1, { action: "cancel", regId: four[3].regId }), list(c1, { action: "cancel", regId: four[3].regId }), list(c1, { action: "promoteNext" })]); { const r = await get(`/api/org/${org}/outing/${c1}/registrations?limit=50`, M); ok(r.counts.registered === 4 && r.counts.waitlisted === 0, `three devices at once: four golfers in four places (${r.counts.registered}, ${r.counts.waitlisted})`); }
  ok((await reg(c1, { patch: { autoFill: "yes" } })).s === 400 && (await reg(c1, { patch: { autoFill: false } }, R)).s === 403, "only yes or no, and only staff who run events");

  // ---- held again
  const rep = (c, b, a = M) => post(`/api/org/${org}/outing/${c}/repeat`, a, b), evs = async () => (await get(`/api/org/${org}/get`, M)).events || [];
  const c2 = await mk("Tuesday Scramble"); ok((await rep(c2, { every: "week", times: 3 })).error === "no-date", "without a day there is nothing to count from");
  await post(`/api/org/${org}/outing/${c2}/schedule`, M, { startsAt: at, tz }); g = await reg(c2, { rotate: true, patch: { mode: "team", teamSize: 3, capacity: 30, waitlist: true, autoFill: true, deadline: at - 2 * DAY, collectEmail: "required", collectPhone: "off" } });
  await post("/api/reg/signup", null, { regLinkId: g.regLinkId, idemKey: rnd(), mgmtSecret: rnd(), kind: "team", golfers: [{ name: "Private Golfer", email: "p@example.com" }] });
  ok((await rep(c2, { every: "week", times: 3 }, R)).s === 403 && (await rep(c2, { every: "week", times: 3 }, W)).s === 403 && (await rep(c2, { every: "week", times: 3 }, null)).s === 401, "only who runs events for this club");
  ok((await rep(c2, { every: "day", times: 3 })).s === 400 && (await rep(c2, { every: "week", times: 13 })).s === 400 && (await rep(c2, { at: "2020-01-01T09:00", tz })).error === "past", "no other rhythm, at most twelve, never in the past");
  const [x, y] = await Promise.all([rep(c2, { every: "week", times: 3 }), rep(c2, { every: "week", times: 3 })]); ok(x.ok && y.ok && x.made.length + y.made.length === 3, `two people press it at once: three outings, not six (${x.made?.length} and ${y.made?.length}; ${x._text.slice(0, 120)})`);
  const made = [...x.made, ...y.made].sort((p, q) => p.startsAt - q.startsAt), loc = (t) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit" }).format(t);
  ok(made.every((m, i) => loc(m.startsAt) === loc(at) && Math.round((m.startsAt - at) / DAY) === 7 * (i + 1)), "the same weekday and the same time by the club's clock");
  const d = await get(`/api/org/${org}/outing/${made[0].code}/detail`, M), cf = (await get(`/api/org/${org}/outing/${made[0].code}/registration`, M)).config;
  ok(d.outing.name === "Tuesday Scramble" && d.outing.courseName === "Pine Test" && d.outing.holeCount === 18 && d.outing.teamMode === "bestball" && d.outing.formats.stableford && d.outing.schedule.startsAt === made[0].startsAt, "the course, the scoring and the day are set");
  ok(cf.mode === "team" && cf.teamSize === 3 && cf.capacity === 30 && cf.autoFill && cf.collectEmail === "required" && cf.enabled && cf.deadline === made[0].startsAt - 2 * DAY, "the sign-up rules too, open, and closing two days before its own day");
  ok(d.outing.players.length === 0 && (await rows(made[0].code)).length === 0 && !JSON.stringify(d).includes("Private Golfer"), "and nobody is in it who did not sign up for that day");
  ok((await rep(c2, { every: "week", times: 4 })).made.length === 1 && (await rep(made[0].code, { every: "week", times: 2 })).made.length === 0, "asked for one more: one more; asked from one of the row: the days that are there are not made again");
  ok((await evs()).filter((e) => e.series === c2).length === 5, "the club's list knows they belong together");
  const one = await rep(c2, { at: new Date(Date.now() + 200 * DAY).toISOString().slice(0, 10) + "T08:30", tz }); ok(one.ok && one.made.length === 1, "once more on another day: an outing is its own template");
  ok((await post(`/api/org/${org}/outing/${made[2].code}/delete`, O, { confirm: "Tuesday Scramble", name: "Tuesday Scramble" })).ok !== undefined, "one can be deleted by itself"); ok((await get(`/api/org/${org}/outing/${c2}/detail`, M)).ok, "and the others stay");
} finally { await k.stop(); }
console.log(`p18m_events: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
