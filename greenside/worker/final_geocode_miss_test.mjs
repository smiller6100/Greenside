// FINAL §J — provider demand of a course GS2 cannot locate by name (real worker, miniflare, stubbed providers).
// Before: a miss was never remembered, so EVERY round start at that course, and EVERY phone opening such a round
// (GET /api/geocode from the round screen), asked the providers again: 4 provider requests and 2+ seconds each time
// for a name without a town, more with one. Now a miss is remembered briefly (a confirmed "not found" for an hour, a
// provider outage for five minutes), so the repeats cost no provider request; a later success is still found once
// the memo ends, and a found location is cached exactly as before.
//   1  confirmed miss: 5 phones open the round -> providers asked once, not five times
//   2  starting 3 more rounds at that course asks nobody, and the rounds are created without the lookup delay
//   3  provider outage: asked once, not on every repeat; remembered for minutes only (shorter than a confirmed miss)
//   4  a course the providers DO find is unaffected: coordinates returned, and cached
//   5  a different course name is its own question (no cross-talk between names)
// Build first: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const calls = []; let mode = "empty";
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", GOLF_API_KEY: "test-key" },
  outboundService: (req) => {
    const u = new URL(req.url); calls.push(u.host + u.pathname + u.search);
    if (mode === "outage") return new Response("down", { status: 503 });
    if (u.hostname === "nominatim.openstreetmap.org") {
      if (/findable links/i.test(u.searchParams.get("q") || "")) return Response.json([{ class: "leisure", type: "golf_course", lat: "44.5001", lon: "-89.5002" }]);
      return Response.json([]);                                 // answered: nothing by that name
    }
    if (u.hostname === "api.golfcourseapi.com") return Response.json({ courses: [] });
    return Response.json({ elements: [] });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost"; let ipn = 0;
const geo = async (name, where = "") => { const t = performance.now(); const r = await mf.dispatchFetch(`${base}/api/geocode?name=${encodeURIComponent(name)}&where=${encodeURIComponent(where)}`, { headers: { "cf-connecting-ip": `198.18.0.${++ipn}` } }); return { ...(await r.json()), s: r.status, ms: performance.now() - t }; };
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
const round = async (courseName) => { const t = performance.now(); const r = await mf.dispatchFetch(`${base}/api/round`, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.18.1.${++ipn}` }, body: JSON.stringify({ name: "Saturday", courseName, players: [], course: holes, formats: { net: true } }) }); return { ...(await r.json()), s: r.status, ms: performance.now() - t }; };
const providerCalls = () => calls.filter((c) => /nominatim|golfcourseapi|overpass|api\.openstreetmap/.test(c)).length;

console.log("1 confirmed miss, five phones");
{ const first = await geo("Unfindable Meadow"); const n1 = providerCalls();
  ok(first.s === 200 && first.lat === null && first.lng === null && n1 >= 2, `the first lookup asks the providers and finds nothing (${n1} provider requests, ${Math.round(first.ms)} ms)`);
  const rest = []; for (let i = 0; i < 4; i++) rest.push(await geo("Unfindable Meadow"));
  ok(providerCalls() === n1, `four more phones opening the same round ask no provider again (${providerCalls() - n1} extra requests; before the fix ${4 * n1})`);
  ok(rest.every((r) => r.s === 200 && r.lat === null && r.lng === null), "and get the same honest answer: no location");
  ok(rest.every((r) => r.ms < 500), `without the lookup delay (${rest.map((r) => Math.round(r.ms)).join(", ")} ms)`);
}
console.log("2 round starts at that course");
{ const n0 = providerCalls(); const rs = []; for (let i = 0; i < 3; i++) rs.push(await round("Unfindable Meadow"));
  ok(rs.every((r) => r.s === 200 && /^[A-Z0-9]{4,8}$/.test(r.code || "")), "three rounds are created at the course");
  ok(providerCalls() === n0, `none of them asks a provider for the location again (${providerCalls() - n0} requests)`);
  ok(rs.every((r) => r.ms < 800), `and none waits on the providers (${rs.map((r) => Math.round(r.ms)).join(", ")} ms)`);
}
console.log("3 provider outage");
{ mode = "outage"; const n0 = providerCalls();
  const a = await geo("Stormy Hollow"); const n1 = providerCalls() - n0;
  ok(a.lat === null && n1 >= 2, `during an outage the first lookup tries the providers (${n1} requests) and reports no location`);
  await geo("Stormy Hollow"); await geo("Stormy Hollow"); await round("Stormy Hollow");
  ok(providerCalls() - n0 === n1, `repeats during the outage do not hammer the providers (${providerCalls() - n0 - n1} extra requests; before the fix ${3 * n1})`);
  mode = "empty";
}
console.log("4 a findable course is unaffected");
{ const n0 = providerCalls(); const a = await geo("Findable Links"); const n1 = providerCalls() - n0;
  ok(a.lat === 44.5001 && a.lng === -89.5002 && n1 >= 1, `found by name (${a.lat}, ${a.lng}; ${n1} provider requests)`);
  const b = await geo("Findable Links");
  ok(b.lat === 44.5001 && b.lng === -89.5002 && providerCalls() - n0 === n1, "and served from the cache afterwards, as before");
}
console.log("5 names do not share a memo");
{ const n0 = providerCalls(); const a = await geo("Another Unfindable Dunes");
  ok(a.lat === null && providerCalls() > n0, "a different course name is looked up on its own");
  const b = await geo("Unfindable Meadow", "Sometown WI"); ok(b.lat === null && providerCalls() > n0 + 2, "the same name with a town is a new question (the town gives the providers more to go on)");
}
await mf.dispose();
console.log(`\nFINAL geocode miss memo: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
