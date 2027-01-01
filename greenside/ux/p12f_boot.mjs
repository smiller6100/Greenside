// P12F — shared boot for the mapping-workspace running-app tests: the built SPA + the REAL worker in miniflare, the
// Marquette GC OpenStreetMap fixture for the map provider (nothing at any other coordinate), and pixel helpers.
// The worker has no outside network here; what the BROWSER may reach is decided by each test (ctx.route).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import zlib from "node:zlib";
import wspkg from "/opt/npm-tools/node_modules/ws/index.js"; const { WebSocketServer } = wspkg;

export const ROOT = process.cwd();
const DIST = join(ROOT, "dist"), DO = (c) => ({ className: c, useSQLite: true });
export const OSM = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/marquette_gc.json"), "utf8"));
export const CLUB = { lat: 46.5336581, lng: -87.4238937 };

export async function boot(port, { nominatim, overpass, other } = {}) {
  const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
    bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
    outboundService: async (req) => {
      const u = new URL(req.url);
      if (/overpass/.test(u.hostname)) { const q = decodeURIComponent(u.search + (await req.clone().text().catch(() => ""))); if (overpass) { const els = overpass(q); return new Response(els ? JSON.stringify({ elements: els }) : "busy", { status: els ? 200 : 504, headers: { "content-type": "application/json" } }); } const here = /46\.5[0-9]/.test(q); return new Response(JSON.stringify({ elements: here ? OSM.elements : [] }), { headers: { "content-type": "application/json" } }); }
      if (u.hostname === "nominatim.openstreetmap.org" && nominatim) return new Response(JSON.stringify(nominatim(u.searchParams.get("q") || "", u)), { headers: { "content-type": "application/json" } });
      if (u.hostname === "api.openstreetmap.org") return new Response("down", { status: 503 });
      const o = other ? await other(u, req) : null; if (o) return new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
      return new Response("no network in test", { status: 599 });
    },
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
  await mf.ready;
  const created = [], maps = [];
  const CT = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
  const server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url, `http://127.0.0.1:${port}`);
      if (u.pathname.startsWith("/api")) {
        const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c);
        if (u.pathname === "/api/round" && req.method === "POST") { try { created.push(JSON.parse(body.toString())); } catch { /* */ } }
        const r = await mf.dispatchFetch(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers: req.headers, body: (req.method === "GET" || req.method === "HEAD") ? undefined : body });
        const buf = Buffer.from(await r.arrayBuffer());
        if (u.pathname === "/api/holemap") { try { maps.push(JSON.parse(buf.toString())); } catch { /* */ } }
        res.statusCode = r.status; res.setHeader("content-type", r.headers.get("content-type") || "application/json"); res.end(buf); return;
      }
      let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html");
      res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p));
    } catch (e) { res.statusCode = 500; res.end(String(e)); }
  });
  const wss = new WebSocketServer({ noServer: true }); // the round screen's live connection, relayed to the worker
  server.on("upgrade", (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, async (client) => {
      const early = []; let mws = null;
      client.on("message", (data) => { const t = typeof data === "string" ? data : data.toString(); if (mws) { try { mws.send(t); } catch { /* */ } } else early.push(t); });
      try {
        const r = await mf.dispatchFetch(`http://127.0.0.1:${port}${req.url}`, { headers: { Upgrade: "websocket", Connection: "Upgrade" } });
        mws = r.webSocket; if (!mws) { client.close(); return; }
        mws.accept();
        mws.addEventListener("message", (e) => { try { client.send(e.data); } catch { /* */ } });
        mws.addEventListener("close", () => { try { client.close(); } catch { /* */ } });
        for (const t of early.splice(0)) { try { mws.send(t); } catch { /* */ } }
        client.on("close", () => { try { mws.close(); } catch { /* */ } });
      } catch { try { client.close(); } catch { /* */ } }
    });
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  const base = `http://127.0.0.1:${port}`;
  const api = (p, b) => mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined });
  const adm = async (p, body) => (await (await mf.dispatchFetch(base + p, { method: body ? "POST" : "GET", headers: { "x-admin-key": "K", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json());
  const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
  const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
  const raw = async (id) => (await CAT.fetch(`https://do/getraw?id=${encodeURIComponent(id)}`)).json();
  return { mf, server, base, adm, api, up, raw, created, maps, close: async () => { server.close(); await mf.dispose(); } };
}
export const until = async (f, ms = 10000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) return null; await new Promise((r) => setTimeout(r, 80)); } };

// ---- Web Mercator, exactly as the workspace projects (256-unit world)
const D2R = Math.PI / 180;
export const wx = (lng) => ((lng + 180) / 360) * 256;
export const wy = (lat) => { const s = Math.sin(lat * D2R); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256; };

// ---- PNG: a minimal encoder (synthetic tiles) and decoder (screenshots; 8-bit RGB / RGBA, non-interlaced)
const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
export function encodePng(w, h, rgb /* (x, y) => [r, g, b] */) {
  const raw = Buffer.alloc(h * (1 + w * 3)); let o = 0;
  for (let y = 0; y < h; y++) { raw[o++] = 0; for (let x = 0; x < w; x++) { const p = rgb(x, y); raw[o++] = p[0]; raw[o++] = p[1]; raw[o++] = p[2]; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 6 })), chunk("IEND", Buffer.alloc(0))]);
}
export function decodePng(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) { const len = buf.readUInt32BE(p), type = buf.toString("latin1", p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len); if (type === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; if (d[8] !== 8 || (ct !== 2 && ct !== 6) || d[12]) throw new Error("unsupported PNG"); } else if (type === "IDAT") idat.push(d); p += 12 + len; }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[dst + x - bpp] : 0, b = y ? out[dst - stride + x] : 0, c = x >= bpp && y ? out[dst - stride + x - bpp] : 0; let v = raw[src + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1; else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[dst + x] = v & 255;
    }
  }
  return { w, h, px: (x, y) => { const i = (Math.round(y) * w + Math.round(x)) * bpp; return [out[i], out[i + 1], out[i + 2]]; } };
}
// What a region of a screenshot looks like: how many distinct colours and how much the brightness varies. A flat fill
// (the blank canvas the owner saw) has 1 colour and no spread; imagery has hundreds of colours.
export function regionStats(img, x0, y0, x1, y1, step = 3) {
  const seen = new Set(); let n = 0, sum = 0, sq = 0;
  for (let y = Math.max(0, y0); y < Math.min(img.h, y1); y += step) for (let x = Math.max(0, x0); x < Math.min(img.w, x1); x += step) { const [r, g, b] = img.px(x, y); seen.add((r >> 2) << 12 | (g >> 2) << 6 | (b >> 2)); const l = 0.299 * r + 0.587 * g + 0.114 * b; n++; sum += l; sq += l * l; }
  const mean = n ? sum / n : 0; return { samples: n, colours: seen.size, mean, sd: n ? Math.sqrt(Math.max(0, sq / n - mean * mean)) : 0 };
}

// ---- synthetic, photographic-looking raster tiles (generated here; no third-party imagery is stored in the repo).
// A smooth multi-octave value-noise terrain in world coordinates (so adjacent tiles join and every zoom shows the
// same ground), plus a magenta marker painted at given lat/lng positions so a test can prove WHERE the imagery is.
const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const vnoise = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy); const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1); return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy; };
export function syntheticTile(z, x, y, markers = [], tint = [0, 0, 0]) {
  const n = 2 ** z, mk = markers.map((m) => [wx(m.lng), wy(m.lat), m.r || 0.00006]);
  return encodePng(256, 256, (px, py) => {
    const X = ((x + (px + 0.5) / 256) / n) * 256, Y = ((y + (py + 0.5) / 256) / n) * 256; // world units
    for (const m of mk) if (Math.hypot(X - m[0], Y - m[1]) < m[2]) return [255, 0, 255];
    const s = 9000; const v = 0.5 * vnoise(X * s, Y * s) + 0.3 * vnoise(X * s * 4.1, Y * s * 4.1) + 0.2 * vnoise(X * s * 17.3, Y * s * 17.3);
    const u = vnoise(X * s * 2.3 + 91, Y * s * 2.3 + 17), t = vnoise(X * s * 7.7 + 5, Y * s * 7.7 + 63); // hue: grass, rough, sand, shade
    const g = 60 + v * 130; return [Math.round(Math.min(255, g * (0.45 + 0.5 * u) + tint[0])), Math.round(Math.min(255, g * (0.85 + 0.15 * t) + tint[1])), Math.round(Math.min(255, g * (0.3 + 0.4 * t) + tint[2]))];
  });
}
// A tiny local XYZ tile server (the deterministic stand-in for the imagery and street-map hosts).
export async function tileServer(port, { markers = [] } = {}) {
  const log = [];
  const srv = createServer((req, res) => {
    const m = /^\/(sat|street)\/(\d+)\/(\d+)\/(\d+)/.exec(req.url || ""); if (!m) { res.statusCode = 404; res.end(); return; }
    const z = Number(m[2]), a = Number(m[3]), b = Number(m[4]); const [x, y] = m[1] === "sat" ? [b, a] : [a, b]; // imagery is z/y/x, street is z/x/y
    log.push({ kind: m[1], z, x, y });
    res.setHeader("content-type", "image/png"); res.setHeader("access-control-allow-origin", "*"); res.setHeader("cache-control", "no-store");
    res.end(syntheticTile(z, x, y, markers, m[1] === "street" ? [120, 90, 150] : [0, 0, 0]));
  });
  await new Promise((r) => srv.listen(port, "127.0.0.1", r));
  return { log, url: `http://127.0.0.1:${port}`, close: () => srv.close() };
}
