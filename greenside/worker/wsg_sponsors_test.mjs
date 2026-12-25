// Workstream G — event branding stored for a round (title banner, sponsor logo, hole sponsors) is validated server-side.
//   A. the earlier build stored whatever it was sent: an SVG with script, an HTML document, a 3 MB blob. All refused now.
//   B. a logo is believed by its BYTES (PNG / JPEG / WebP), not by the type it claims
//   C. size limits: one logo, all logos together, the request itself
//   D. text is plain text; hole numbers must be holes on this round's card
//   E. only the organizer's token can set branding; anyone can read it; logos stay out of the live round state
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/wsg_sponsors_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { deflateSync } from "node:zlib";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("Workstream G: event branding");
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/" + (process.env.WSG_BUNDLE || "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" }, outboundService: () => new Response("no network", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost"; let ipn = 0;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, _text: t, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const post = (p, b) => mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}` }, body: typeof b === "string" ? b : JSON.stringify(b) }).then(J);
const get = (p) => mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}` } }).then(J);

// A real PNG (valid chunks and checksums) of a chosen byte size, built here.
const crcT = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcT[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const png = (padTo = 0) => { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 6; const raw = Buffer.alloc(2 * (1 + 8), 0x80); raw[0] = 0; raw[9] = 0;
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw))];
  const fixed = Buffer.concat([...parts, chunk("IEND", Buffer.alloc(0))]).length;
  if (padTo > fixed + 12) parts.push(chunk("tEXt", Buffer.alloc(padTo - fixed - 12, 0x41)));
  return Buffer.concat([...parts, chunk("IEND", Buffer.alloc(0))]); };
const url = (type, buf) => `data:image/${type};base64,${Buffer.from(buf).toString("base64")}`;
const PNG = url("png", png()), JPEG = url("jpeg", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1])), WEBP = url("webp", Buffer.concat([Buffer.from("RIFF"), Buffer.from([4, 0, 0, 0]), Buffer.from("WEBPVP8 ")]));
const SVG_TXT = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(document.cookie)</script></svg>`;

const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));
const rd = await post("/api/round", { name: "Charity Scramble", courseName: "Brand GC", players: [{ id: "p1", name: "Host", hcp: 10 }], course: holes });
const CODE = rd.code, TOKEN = rd.adminToken;
ok(typeof CODE === "string" && typeof TOKEN === "string" && TOKEN.length >= 16, "setup: a round with an organizer token");
const set = (sponsors, token = TOKEN) => post(`/api/round/${CODE}/sponsors`, { token, sponsors });
const read = () => get(`/api/round/${CODE}/sponsors`);

// ---- A. what the earlier build accepted ----
{ const r1 = await set({ banner: { name: "Evil", img: "data:image/svg+xml;base64," + Buffer.from(SVG_TXT).toString("base64") }, holes: {} });
  ok(r1.s === 400 && r1.error === "logo-type" && r1.detail === "banner", `A: an SVG logo (script inside) is refused (${r1.s} ${r1.error})`);
  const r2 = await set({ banner: { name: "Evil", img: "data:image/svg+xml;utf8," + SVG_TXT }, holes: {} });
  ok(r2.s === 400 && r2.error === "logo-type", "A: an SVG as text is refused");
  const r3 = await set({ banner: { name: "Evil", img: "data:text/html;base64," + Buffer.from("<script>alert(1)</script>").toString("base64") }, holes: {} });
  ok(r3.s === 400 && r3.error === "logo-type", "A: an HTML document posing as a logo is refused");
  const r4 = await set({ banner: { name: "Evil", img: "javascript:alert(1)" }, holes: {} });
  ok(r4.s === 400 && r4.error === "logo-type", "A: a script address is refused");
  const r5 = await set({ banner: { name: "Evil", img: "https://tracker.example/pixel.png" }, holes: {} });
  ok(r5.s === 400 && r5.error === "logo-type", "A: a remote image address is refused (logos are stored, never fetched from elsewhere)");
  const g = await read();
  ok(g.banner === null && Object.keys(g.holes).length === 0 && !/svg|script|tracker/.test(g._text), `A: nothing of the refused branding was stored (${g._text})`); }

// ---- B. type by content ----
{ const lie = await set({ banner: { name: "Lie", img: url("png", Buffer.from(SVG_TXT)) }, holes: {} });
  ok(lie.s === 400 && lie.error === "logo-type", "B: an SVG labelled image/png is refused: the bytes are not a PNG");
  const lie2 = await set({ banner: { name: "Lie", img: url("jpeg", png()) }, holes: {} });
  ok(lie2.s === 400 && lie2.error === "logo-type", "B: a PNG labelled image/jpeg is refused: label and bytes must agree");
  const junk = await set({ banner: { name: "Junk", img: "data:image/png;base64,@@@not base64@@@" }, holes: {} });
  ok(junk.s === 400 && junk.error === "logo-type", "B: a logo that is not base64 is refused");
  const gif = await set({ banner: { name: "Gif", img: url("gif", Buffer.from("GIF89a")) }, holes: {} });
  ok(gif.s === 400 && gif.error === "logo-type", "B: other image types are refused");
  for (const [label, img] of [["PNG", PNG], ["JPEG", JPEG], ["WebP", WEBP]]) {
    const r = await set({ banner: { name: "Acme Motors", img }, holes: {} }); const g = await read();
    ok(r.s === 200 && r.ok === true && g.banner.img === img && g.banner.name === "Acme Motors", `B: a real ${label} logo is stored and read back unchanged`);
  } }

// ---- C. size limits ----
{ const LIMIT = 120 * 1024;
  const atLimit = await set({ banner: { name: "Big", img: url("png", png(LIMIT)) }, holes: {} });
  ok(atLimit.s === 200 && png(LIMIT).length === LIMIT, `C: a logo of exactly ${LIMIT} bytes is accepted`);
  const over = await set({ banner: { name: "Big", img: url("png", png(LIMIT + 1)) }, holes: {} });
  ok(over.s === 400 && over.error === "logo-size" && over.detail === "banner", `C: one byte more is refused (${over.s} ${over.error})`);
  const eleven = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [i + 1, { name: "S" + (i + 1), img: url("png", png(LIMIT)) }]));
  const tot = await set({ banner: null, holes: eleven });
  ok(tot.s === 400 && tot.error === "too-large", `C: eleven full-size logos together exceed the total and are refused (${tot.s} ${tot.error})`);
  const ten = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, { name: "S" + (i + 1), img: url("png", png(LIMIT)) }]));
  const fits = await set({ banner: null, holes: ten }); const g = await read();
  ok(fits.s === 200 && Object.keys(g.holes).length === 10 && g.holes["10"].img.length === url("png", png(LIMIT)).length, "C: ten full-size logos fit and are stored in the round's own storage");
  const huge = await post(`/api/round/${CODE}/sponsors`, JSON.stringify({ token: TOKEN, sponsors: { banner: { name: "x", img: "data:image/png;base64," + "A".repeat(3_000_000) }, holes: {} } }));
  ok(huge.s === 413 && huge.error === "too-large", `C: a 3 MB request is refused before it reaches the round (${huge.s})`);
  ok(Object.keys((await read()).holes).length === 10, "C: the refused request changed nothing"); }

// ---- D. text and holes ----
{ const r = await set({ title: "  <b>Acme</b> Charity\u0000 Classic\u202e 2027  " + "x".repeat(80), banner: { name: "<img src=x onerror=alert(1)>Acme\n\tMotors", img: "" }, holes: { 7: { name: "Hole <script>seven</script>", img: PNG }, 18: { name: "", img: PNG }, 3: { name: "", img: "" } } });
  const g = await read();
  ok(r.s === 200 && g.title.length === 60 && g.title.startsWith("bAcme/b Charity Classic 2027 x") && !/[<>\u0000\u202e]/.test(g.title), `D: the event title is plain text, at most 60 characters (${JSON.stringify(g.title)})`);
  ok(g.banner.name === "img src=x onerror=alert(1)Acme Motors" && !/[<>]/.test(g.banner.name), `D: a sponsor name keeps no markup characters (${g.banner.name})`);
  ok(g.holes["7"].name === "Hole scriptseven/script" && g.holes["18"].img === PNG && g.holes["3"] === undefined, "D: hole sponsors are cleaned the same way; an empty one is not stored");
  for (const bad of ["0", "19", "-1", "1.5", "__proto__", "7 "]) {
    const b = await set({ banner: null, holes: { [bad]: { name: "X", img: "" } } });
    ok(b.s === 400 && b.error === "bad-hole", `D: hole "${bad}" is not a hole on this 18-hole card (${b.s} ${b.error})`);
  }
  const shape = await set({ banner: "Acme", holes: [] });
  ok(shape.s === 400 && shape.error === "bad-shape", "D: a malformed record is refused");
  const empty = await set(null); const g2 = await read();
  ok(empty.s === 200 && g2.title === "" && g2.banner === null && Object.keys(g2.holes).length === 0, "D: clearing the branding leaves an empty record"); }

// ---- E. who may set it; reading ----
{ const noTok = await set({ title: "Hijack", banner: null, holes: {} }, "");
  const wrong = await set({ title: "Hijack", banner: null, holes: {} }, "x".repeat(20));
  ok(noTok.s === 401 && wrong.s === 401 && (await read()).title === "", `E: without the organizer's token nothing is changed (${noTok.s}/${wrong.s})`);
  ok((await set({ title: "Members Cup", banner: { name: "Acme", img: PNG }, holes: { 4: { name: "Birdie Bank", img: "" } } })).s === 200, "E: the organizer sets a title, a banner logo and a hole sponsor");
  const g = await read();
  ok(g.s === 200 && g.title === "Members Cup" && g.banner.name === "Acme" && g.holes["4"].name === "Birdie Bank" && !/token/i.test(g._text), "E: anyone with the round can read the branding; the token is never returned");
  const st = await get(`/api/round/${CODE}`);
  ok(st.s === 200 && !st._text.includes(PNG.slice(30, 60)), "E: logos stay out of the live round state"); }

await mf.dispose();
console.log(`\nWorkstream G event branding: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
