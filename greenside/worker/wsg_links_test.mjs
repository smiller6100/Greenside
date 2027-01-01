// Workstream G — a registration link admits its holder to ITS event only.
//   A. Ryder Cup: one Cup's invite is refused by another Cup (check + join); the first Cup's roster is untouched
//   B. League: a roster-spot claim issued by one league is refused by another league; it still works where it belongs,
//      once; nothing about the other league's roster is revealed
// (Outing signup links are bound to their own event and organization in worker/stage_a2*_reg_test.mjs.)
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/wsg_links_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("Workstream G: registration links stay in their own event");
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" }, outboundService: () => new Response("no network", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost"; let ipn = 0;
const J = async (r) => { const t = await r.text(); try { return { status: r.status, _text: t, ...JSON.parse(t) }; } catch { return { status: r.status, _text: t }; } };
const H = () => ({ "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}` });
const post = (p, b, h = {}) => mf.dispatchFetch(base + p, { method: "POST", headers: { ...H(), ...h }, body: JSON.stringify(b) }).then(J);
const get = (p, h = {}) => mf.dispatchFetch(base + p, { headers: { ...H(), ...h } }).then(J);
const acct = async (name) => { const d = await post("/api/account/create", { name }); return { "x-account-id": d.accountId, "x-account-secret": d.secret, _id: d.accountId }; };
const until = async (f, ms = 4000) => { const t0 = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t0 > ms) return v; await new Promise((r) => setTimeout(r, 20)); } };

// ---- A. Ryder Cup invites ----
{ const mkCup = async (name) => { const c = await post("/api/cup/create", { name }, await acct(name + " commish")); 
    const ws = (await mf.dispatchFetch(`${base}/api/cup/${c.code}`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept(); const msgs = [];
    ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch { /* */ } });
    ws.send(JSON.stringify({ type: "inviteGet", token: c.adminToken }));
    const inv = await until(() => msgs.find((m) => m.type === "invite")); ws.close();
    return { code: c.code, invite: inv && inv.token }; };
  const A = await mkCup("Alpha Cup"), B = await mkCup("Bravo Cup");
  ok(typeof A.invite === "string" && A.invite.length >= 24 && typeof B.invite === "string" && A.invite !== B.invite && A.code !== B.code, "A: two Cups, each with its own invite");
  ok((await get(`/api/cup/${A.code}/invite?i=${A.invite}`)).name === "Alpha Cup", "A: control: Alpha's invite opens Alpha");
  const x = await get(`/api/cup/${B.code}/invite?i=${A.invite}`);
  ok(x.status === 403 && !/Bravo Cup/.test(x._text), `A: Alpha's invite is refused by Bravo's link check, without Bravo's name (${x.status})`);
  const g = await acct("Gina");
  const join = (code, invite) => post(`/api/cup/${code}/account`, { action: "join", name: "Gina", hcp: 10, invite }, g);
  const jx = await join(B.code, A.invite);
  ok(jx.status === 403 && !jx.token, `A: joining Bravo with Alpha's invite is refused and issues no scoring token (${jx.status})`);
  const rosterB = (await get(`/api/cup/${B.code}`)).roster || [];
  ok(!rosterB.some((p) => p.id === "acct_" + g._id), "A: Gina is not on Bravo's roster");
  const jok = await join(A.code, A.invite);
  const rosterA = (await get(`/api/cup/${A.code}`)).roster || [];
  ok(jok.status === 200 && rosterA.filter((p) => p.id === "acct_" + g._id).length === 1, "A: the same invite seats her in Alpha, once");
  ok(((await get(`/api/cup/${B.code}`)).roster || []).length === rosterB.length, "A: Bravo's roster is unchanged afterwards"); }

// ---- B. League roster-spot claims ----
{ const mkLeague = async (name, member) => { const ch = await acct(name + " commish"); const c = await post("/api/league/create", { name, env: "test" }, ch);
    const ADMIN = { "x-league-admin": c.adminSecret, ...ch };
    await post(`/api/league/${c.code}/admin`, { op: "member.save", member: { name: member, hcp: 8 } }, ADMIN);
    const st = await get(`/api/league/${c.code}/state`, ADMIN); const m = st.members.find((x) => x.name === member);
    const inv = await post(`/api/league/${c.code}/admin`, { op: "member.invite", memberId: m.id }, ADMIN);
    return { code: c.code, ADMIN, memberId: m.id, claim: inv.claim.code }; };
  const A = await mkLeague("Alpha League", "Ann Alpha"), B = await mkLeague("Bravo League", "Bob Bravo");
  ok(/^[A-Z2-9]{12}$/.test(A.claim) && /^[A-Z2-9]{12}$/.test(B.claim) && A.claim !== B.claim, "B: two leagues, each with a claim for one roster spot");
  const ci = await post(`/api/league/${A.code}/claim-info`, { claim: A.claim });
  ok(ci.ok === true && ci.league === "Alpha League" && ci.name === "Ann Alpha", "B: control: Alpha's claim names Alpha and its roster spot");
  const cx = await post(`/api/league/${B.code}/claim-info`, { claim: A.claim });
  ok(cx.ok === false && !/Bob Bravo|Ann Alpha/.test(cx._text), `B: Alpha's claim shown to Bravo is refused and names nobody (${cx._text.slice(0, 80)})`);
  const u = await acct("Uma");
  const jx = await post(`/api/league/${B.code}/join`, { claim: A.claim }, u);
  ok(jx.ok === false && !jx.memberToken && !jx.memberId, `B: joining Bravo with Alpha's claim takes no spot and issues no member token (${jx.status} ${jx.error})`);
  const stB = await get(`/api/league/${B.code}/state`, B.ADMIN);
  ok(stB.members.length === 1 && !stB.members[0].linked, "B: Bravo's roster spot is still unclaimed");
  const jok = await post(`/api/league/${A.code}/join`, { claim: A.claim }, u);
  ok(jok.ok === true && jok.memberId === A.memberId, "B: the claim still works in its own league after the failed attempt");
  const again = await post(`/api/league/${A.code}/join`, { claim: A.claim }, await acct("Late"));
  ok(again.ok === false && !again.memberToken, "B: and only once"); }

await mf.dispose();
console.log(`\nWorkstream G registration links: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
