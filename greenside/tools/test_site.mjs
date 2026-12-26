// The test site (wrangler.test.jsonc, .github/workflows/test-site.yml): what keeps it separate from the live site.
// The app under test is a build of the exact release candidate (TEST_APP = its folder; this folder when unset). Nothing here
// changes a file of the app: the marked page gets one added script, the TEST SITE label with the owner's checklist.
//   node tools/test_site.mjs check              refuses a configuration that could touch the live Worker, its storage or its domain
//   node tools/test_site.mjs stamp <sha> [links.json]   marks the finished build as the test site (may be run again)
//   node tools/test_site.mjs accounts <url> <file>      the two practice sign-ins; writes the owner's account id to <file>
//   node tools/test_site.mjs seed <url> <file>          test courses, practice rounds and events; writes the checklist's links to <file>
//   node tools/test_site.mjs doc <sha>          writes the printed checklist
// `accounts` and `seed` read the password from TEST_SITE_PASSWORD. It is never printed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { STEPS, SETUP, OWN_SETUP, WAITS, checklistDoc } from "./test_site_steps.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const TEST_WORKER = "greenside-test", TEST_URL = `https://${TEST_WORKER}.smiller6100.workers.dev`;
export const jsonc = (s) => JSON.parse(s.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*/g, (m) => (m[0] === '"' ? m : "")));

/** Every reason this configuration must not be deployed as the test site. Empty = safe. */
export function configProblems(test, live) {
  const out = [], bad = (c, m) => { if (c) out.push(m); };
  const classes = (c) => (c.durable_objects?.bindings || []).map((b) => `${b.name}:${b.class_name}`).sort().join();
  bad(test.name !== TEST_WORKER, `the Worker name is "${test.name}", not "${TEST_WORKER}"`);
  bad(test.name === live.name, "it has the live Worker's name");
  for (const k of ["route", "routes", "env", "ai", "d1_databases", "kv_namespaces", "r2_buckets", "services", "queues", "triggers"]) bad(k in test, `it declares "${k}"`);
  bad((test.durable_objects?.bindings || []).some((b) => b.script_name || b.environment), "a storage binding points at another Worker");
  bad(classes(test) !== classes(live), "its storage classes differ from the live site's");
  const made = (test.migrations || []).flatMap((m) => m.new_sqlite_classes || []).sort().join(), have = (live.migrations || []).flatMap((m) => m.new_sqlite_classes || []).sort().join();
  bad(made !== have || (test.migrations || []).some((m) => Object.keys(m).some((k) => k !== "tag" && k !== "new_sqlite_classes")), "its migrations do more than create the existing classes");
  bad(test.main !== live.main || test.compatibility_date !== live.compatibility_date || JSON.stringify(test.assets) !== JSON.stringify(live.assets), "it does not run the same server and pages as the live site");
  bad(Object.keys(test.vars || {}).some((k) => k !== "COURSE_MGMT"), "it sets variables that belong in the dashboard");
  bad(test.keep_vars !== true, "a deploy would delete the variables set in the dashboard");
  return out;
}

/** Marks the built pages. Only index.html and the manifest change; every script of the app is the candidate's, untouched. */
export function stamp(html, manifest, { sha = "unknown", links = {} } = {}) {
  const once = (s, a, b) => { if (s.split(a).length !== 2) throw new Error(`expected exactly one ${a}`); return s.replace(a, () => b); };
  if (html.includes("TEST SITE")) throw new Error("already marked");
  const data = JSON.stringify({ sha: sha.slice(0, 7), steps: STEPS, setup: links.own ? OWN_SETUP : SETUP, waits: links.own ? WAITS : [], links }).replace(/</g, "\\u003c");
  const panel = once(readFileSync(join(ROOT, "tools/test_site_panel.js"), "utf8"), "/*DATA*/null", data);
  if (/<\/script/i.test(panel)) throw new Error("the panel would end its own script");
  let h = once(html, '<meta name="apple-mobile-web-app-title" content="GS2" />', '<meta name="apple-mobile-web-app-title" content="GS2 TEST" />');
  h = once(h, "<title>GS2", "<title>TEST GS2"); h = once(h, "</head>", `<meta name="robots" content="noindex,nofollow"><script data-test-site>${panel}</script></head>`);
  const m = JSON.parse(manifest); m.name = "TEST SITE " + m.name; m.short_name = "GS2 TEST";
  return { html: h, manifest: JSON.stringify(m, null, 2) + "\n" };
}

/** Seeding writes, so it accepts the test Worker's own address (or this machine) and nothing else. */
export const seedable = (url) => { try { const u = new URL(url); return (u.protocol === "https:" && new RegExp(`^${TEST_WORKER}\\.[a-z0-9-]+\\.workers\\.dev$`).test(u.hostname)) || (u.protocol === "http:" && u.hostname === "127.0.0.1"); } catch { return false; } };
const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const centre = (osm) => { const p = []; for (const e of osm.elements) { if (e.type === "node" && e.lat != null) p.push([e.lat, e.lon]); else for (const g of e.geometry || []) p.push([g.lat, g.lon]); } return { lat: p.reduce((a, x) => a + x[0], 0) / p.length, lng: p.reduce((a, x) => a + x[1], 0) / p.length }; };
/** The two rounds whose cards bank the two courses (a casual round banks its card, exactly as a golfer's does). */
export function seedRounds() {
  const card = J("worker/fixtures/corpus_p12/p12_legend_merrill_hills_card.json");
  const tees = card.tees.map((t) => ({ name: t.name, rating: t.rating, slope: t.slope, holes: t.yards.slice(0, 18).map((y, i) => ({ num: i + 1, par: card.rows[t.parRow][i], si: card.rows[t.siRow][i], yards: y })) }));
  const body = (name, where, osm) => ({ name: "Course setup", courseName: name, courseWhere: where, ...centre(J(osm)), players: [{ name: "Setup" }], formats: { gross: true }, course: tees[0].holes, tees, teeName: tees[0].name });
  return [body("Test Map Verified", "Test site, WI", "worker/fixtures/osm/legend_merrill_hills.json"), body("Test Map Withheld", "Test site, WI", "worker/fixtures/osm/same_name_timber_ridge_minocqua_wi.json")];
}
export async function seed(url, f = fetch) {
  if (!seedable(url)) throw new Error(`refused: ${url} is not the test site`);
  const base = url.replace(/\/$/, ""), out = [];
  for (const r of seedRounds()) {
    const find = async () => ((await (await f(`${base}/api/courses/search?q=${encodeURIComponent(r.courseName)}`)).json()).courses || []).find((c) => c.name === r.courseName);
    if (await find()) { out.push({ name: r.courseName, did: "already there" }); continue; }
    const res = await f(`${base}/api/round`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(r) });
    if (!res.ok) throw new Error(`${r.courseName}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    if (!(await find())) throw new Error(`${r.courseName}: the course was not saved`);
    out.push({ name: r.courseName, did: "added" });
  }
  return out;
}

async function main() {
  const [cmd, a, b] = process.argv.slice(2), APP = process.env.TEST_APP || ROOT, read = (d, n) => readFileSync(join(d, n), "utf8");
  try {
    if (cmd === "check") {
      const p = configProblems(jsonc(read(APP, "wrangler.test.jsonc")), jsonc(read(APP, "wrangler.jsonc")));
      if (p.length) throw new Error("NOT the test site: " + p.join("; "));
      console.log("test site configuration: separate Worker, separate storage, no domain");
    } else if (cmd === "stamp") {
      // always from the build as it came out, so the links can be added after the practice data exists
      const d = join(APP, "dist"), keep = join(APP, ".test-site-orig"), files = ["index.html", "manifest.webmanifest"];
      if (!existsSync(keep)) { mkdirSync(keep); for (const n of files) writeFileSync(join(keep, n), read(d, n)); }
      const r = stamp(read(keep, files[0]), read(keep, files[1]), { sha: a, links: b ? JSON.parse(readFileSync(b, "utf8")) : {} });
      writeFileSync(join(d, files[0]), r.html); writeFileSync(join(d, files[1]), r.manifest); console.log(`build marked as the test site${b ? ", with the checklist's links" : ""}`);
    } else if (cmd === "accounts" || cmd === "seed") {
      if (!a || !b) throw new Error(`usage: test_site.mjs ${cmd} <url> <file>`);
      const D = await import("./test_site_data.mjs"), own = process.env.TEST_SITE_OWN_ACCOUNT === "1", c = D.client(a, process.env.TEST_SITE_PASSWORD), who = await D.accounts(c, own ? D.setupNames(c.password) : undefined);
      if (cmd === "accounts") { writeFileSync(b, who.pat.id); console.log("the two practice accounts are ready"); }
      else { console.log(JSON.stringify(await seed(a))); const links = await D.practice(c, who, { club: !own }); if (own) links.own = true; writeFileSync(b, JSON.stringify(links)); console.log(`practice data ready: ${Object.keys(links).join(", ")}`); }
    } else if (cmd === "doc") { writeFileSync(join(ROOT, "docs/review/p12/accept/IPHONE_CHECKLIST.md"), checklistDoc(TEST_URL, a || "")); console.log("checklist written"); }
    else throw new Error("usage: test_site.mjs check | stamp | accounts | seed | doc");
  } catch (e) { console.error(String(e.message || e)); process.exit(1); }
}
// not awaited here: test_site_data.mjs imports this file and could never load while it waits
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) void main();
