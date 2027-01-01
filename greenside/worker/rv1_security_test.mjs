// Review batch 1 — address-keyed limits and the friend-request inbox.
//   A. every ":ip:" bucket keys an IPv6 caller on its /64, so changing the low bits does not open a new budget
//      (wrong admin-key guesses, account creation, friend requests); a different /64 and IPv4 are unaffected
//   B. throwaway device accounts cannot fill a golfer's friend-request inbox or keep a real request out
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/rv1_security_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("Review 1: address limits + friend inbox");
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/" + (process.env.RV1_BUNDLE || "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "SuperSecretKey123" }, outboundService: () => new Response("no network", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost"; let ipn = 0;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, _text: t, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const nextV4 = () => { ipn++; return `198.51.${100 + Math.floor(ipn / 250)}.${ipn % 250 + 1}`; };
const rq = (m) => (p, a, b, ip, hx) => mf.dispatchFetch(base + p, { method: m, headers: { ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}), "content-type": "application/json", "cf-connecting-ip": ip || nextV4(), ...(hx || {}) }, ...(b && m !== "GET" ? { body: JSON.stringify(b) } : {}) }).then(J);
const get = rq("GET"), post = rq("POST");
const signup = async (username, name) => { const d = await post("/api/account/signup", null, { username, password: "secret-pw-1", name }); if (!d.ok) throw new Error("signup " + username + " " + d._text); return { id: d.accountId, secret: d.secret }; };
const device = async (name, ip) => { const d = await post("/api/account/create", null, { name }, ip); return { s: d.s, id: d.id || d.accountId, secret: d.secret }; };
const count = (a, v) => a.filter((x) => x === v).length;

// ---- A. one /64 is one caller ----
{ const guess = (ip, i) => get("/api/admin/health", null, null, ip, { "x-admin-key": "guess" + i }).then((r) => r.s);
  const v6 = []; for (let i = 0; i < 40; i++) v6.push(await guess("2001:db8:1:2::" + (i + 1).toString(16), i));
  ok(count(v6.slice(0, 10), 401) === 10 && count(v6.slice(10), 429) === 30, `A: 40 wrong admin keys from one IPv6 /64 (new low bits each time): the first 10 are 401, the next 30 are 429 (401 x${count(v6, 401)}, 429 x${count(v6, 429)})`);
  ok((await guess("2001:0DB8:0001:0002:ffff:ffff:ffff:ffff", 99)) === 429, "A: the same /64 written in full and in capitals is the same caller");
  ok((await guess("2001:db8:1:3::1", 0)) === 401, "A: the neighbouring /64 has its own budget");
  const good = await get("/api/admin/health", null, null, "2001:db8:1:3::2", { "x-admin-key": "SuperSecretKey123" });
  ok(good.s === 200, `A: the right key from another /64 still signs in (${good.s})`);
  const v4 = []; for (let i = 0; i < 13; i++) v4.push(await guess("203.0.113.9", i));
  ok(count(v4.slice(0, 10), 401) === 10 && count(v4.slice(10), 429) === 3, `A: IPv4 is unchanged: 10 then refused (${v4.join(",")})`);
  ok((await guess("::ffff:203.0.113.9", 0)) === 429, "A: the same IPv4 address carried in IPv6 is the same caller");
  ok((await guess("203.0.113.10", 0)) === 401, "A: the next IPv4 address is a different caller");
  // account creation: 120 an hour per address
  const made = []; for (let i = 0; i < 125; i++) made.push((await device("T" + i, "2001:db8:aa:bb:" + (i + 1).toString(16) + "::1")).s);
  ok(count(made.slice(0, 120), 200) === 120 && count(made.slice(120), 429) === 5, `A: 125 new accounts from one /64: 120 made, 5 refused (200 x${count(made, 200)}, 429 x${count(made, 429)})`);
  ok((await device("Other", "2001:db8:aa:bc::1")).s === 200, "A: another /64 can still make an account"); }

// ---- B. the friend-request inbox ----
{ const victim = await signup("victim_g", "Vic Tim"), friend = await signup("real_friend", "Real Friend"), early = await signup("early_bird", "Early Bird");
  const e = await post("/api/friends/request", early, { username: "victim_g" });
  ok(e.s === 200 && e.state === "sent", "B: a named golfer's request is sent before the flood");
  const sent = []; const ids = [];
  for (let i = 0; i < 55; i++) { const t = await device("Stranger " + i); ids.push(t.id); sent.push((await post("/api/friends/request", t, { username: "victim_g" })).s); }
  ok(count(sent, 200) === 55, `B: setup: 55 throwaway device accounts each sent a request (${count(sent, 200)})`);
  const mid = await get("/api/friends", victim);
  ok(mid.incoming.length === 11 && mid.incoming.filter((r) => !r.username).length === 10, `B: the victim holds only 10 requests from accounts with no username (${mid.incoming.length} in all)`);
  ok(ids.slice(45).every((id) => mid.incoming.some((r) => r.id === id)), "B: the ten kept are the ten newest");
  ok(mid.incoming.some((r) => r.id === early.id), "B: the named golfer's earlier request was not pushed out");
  const f = await post("/api/friends/request", friend, { username: "victim_g" });
  const after = await get("/api/friends", victim);
  ok(f.s === 200 && f.state === "sent" && after.incoming.some((r) => r.id === friend.id && r.username === "real_friend"), `B: a real friend's request arrives after the flood (${after.incoming.length} waiting)`);
  const acc = await post("/api/friends/respond", victim, { id: friend.id, accept: true });
  const fin = await get("/api/friends", victim);
  ok(acc.ok === true && fin.friends.length === 1 && fin.friends[0].id === friend.id, "B: and can be accepted");
  const flood = []; for (let i = 0; i < 61; i++) flood.push((await post("/api/friends/request", (await device("V6 " + i)), { username: "victim_g" }, "2001:db8:5:6::" + (i + 1).toString(16))).s);
  ok(count(flood.slice(0, 60), 200) === 60 && flood[60] === 429, `B: friend requests from one /64 stop at 60 an hour whatever account sends them (${count(flood, 200)} sent, last ${flood[60]})`); }

await mf.dispose();
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
