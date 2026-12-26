// P13 I — weather for a course, shared by everyone on it. Everything here comes from the US National Weather Service
// (api.weather.gov: US government data, public domain, no key, no cost, commercial use allowed).
//   1. A real reading: the nearest reporting station within 12 miles whose reading is at most 45 minutes old.
//   2. Otherwise the Weather Service's own forecast for this hour at the course (a 1.5 mile square): an ESTIMATE, called one.
//   3. Otherwise a reading from up to 30 miles away or up to 90 minutes old. The app shows where it is from and its age, and
//      one older than 45 minutes is not used for club advice.
// Open-Meteo's free service is for non-commercial use only, so it is OFF unless the server says WEATHER_MODEL=on. Answers
// are remembered separately for the two settings, so switching it off also stops answers it gave earlier.
// The answer says which of these it is, when it was TRUE (not when it was asked for), and how far away. Asking more often
// does not make a reading newer: many stations report once an hour and publish with a delay (seen live: 17 to 76 minutes).
// Cached per course area (about half a mile) for five minutes, so a full field costs one request; the area's station list
// and forecast address keep a day.
export type Wx = { ok: true; kind: "observed" | "model"; at: number; tempF: number | null; windMph: number | null; windDir: number | null; gustMph: number | null; station?: string; miles?: number; by?: "nws" | "open-meteo" };
export type WxDeps = { fetch: (url: string, init?: any) => Promise<Response>; get: (key: string) => Promise<any | null>; put: (key: string, v: any, ttlS: number) => Promise<void>; now: () => number; model: boolean };
export const WX_TTL = 300, WX_FRESH = 45 * 60000, WX_MAX_AGE = 90 * 60000, WX_NEAR = 12, WX_MAX_MILES = 30;
const NWS = "https://api.weather.gov", UA = { "user-agent": "GreenSideStrokes/1.0 (+https://greensidestrokes.com; course weather)", accept: "application/geo+json" };
const T = 4000, T_FIRST = 8000; // one slow provider never holds the answer; the first question about an area is the slow one
const miles = (a: [number, number], b: [number, number]) => { const k = Math.cos((a[0] * Math.PI) / 180) * 69.17; return Math.hypot((b[1] - a[1]) * k, (b[0] - a[0]) * 69.05); };
const num = (v: any): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
/** A quantity of the NWS answer in the unit asked for; a unit we do not know is no value. */
export function nwsVal(q: any, want: "F" | "mph" | "deg"): number | null {
  const v = num(q?.value), u = String(q?.unitCode || "").replace(/^(wmoUnit|unit|uc):/, ""); if (v == null) return null;
  if (want === "F") return u === "degC" ? v * 1.8 + 32 : u === "degF" ? v : null; if (want === "deg") return u.startsWith("degree") && v >= 0 && v <= 360 ? v % 360 : null;
  return v < 0 ? null : u === "km_h-1" ? v * 0.621371 : u === "m_s-1" ? v * 2.236936 : u === "kt" || u === "kn" ? v * 1.150779 : u === "mi_h-1" ? v : null;
}
async function json(d: Pick<WxDeps, "fetch">, url: string, init?: any, wait = T): Promise<any | null> { try { const r = await Promise.race([d.fetch(url, init), new Promise<null>((res) => setTimeout(() => res(null), wait))]); return r && r.ok ? await r.json() : null; } catch { return null; } }

type Area = { stations: string; hourly: string };
/** The Weather Service's addresses for one place. It redirects a coordinate written with trailing zeros, so none are sent. */
export async function nwsArea(d: Pick<WxDeps, "fetch" | "get" | "put">, lat: number, lng: number): Promise<Area | null> {
  const k = `pt/${lat},${lng}`, hit = await d.get(k); if (hit) return hit;
  const p = (await json(d, `${NWS}/points/${lat},${lng}`, { headers: UA }, T_FIRST))?.properties, own = (u: any) => (typeof u === "string" && u.startsWith(NWS + "/") ? u : "");
  const a = { stations: own(p?.observationStations), hourly: own(p?.forecastHourly) }; if (!a.stations && !a.hourly) return null;
  await d.put(k, a, 86400); return a;
}
async function observed(d: WxDeps, lat: number, lng: number, area: string, at0: Area): Promise<Wx | null> {
  const sk = `st/${area}`; let list: { id: string; name: string; mi: number }[] | null = await d.get(sk);
  if (!list) {
    const j = at0.stations ? await json(d, at0.stations, { headers: UA }, T_FIRST) : null; if (!j || !Array.isArray(j.features)) return null;
    list = j.features.map((f: any) => { const c = f?.geometry?.coordinates; return { id: String(f?.properties?.stationIdentifier || ""), name: String(f?.properties?.name || "").slice(0, 60), mi: Array.isArray(c) ? miles([lat, lng], [Number(c[1]), Number(c[0])]) : 999 }; })
      .filter((s: any) => /^[A-Z0-9]{3,8}$/.test(s.id) && s.mi <= WX_MAX_MILES).sort((a: any, b: any) => a.mi - b.mi).slice(0, 3) as any[];
    await d.put(sk, list, 86400);
  }
  // the nearest station with a wind reading that is still fresh (the nearest one is sometimes silent); else the newest one
  const got = (await Promise.all(list!.slice(0, 3).map(async (s): Promise<Wx | null> => {
    const p = (await json(d, `${NWS}/stations/${s.id}/observations/latest`, { headers: UA }))?.properties, at = Date.parse(p?.timestamp || ""); if (!p || !Number.isFinite(at) || d.now() - at > WX_MAX_AGE || at - d.now() > 6e5) return null;
    const mph = nwsVal(p.windSpeed, "mph"), dir = nwsVal(p.windDirection, "deg"), f = nwsVal(p.temperature, "F"), g = nwsVal(p.windGust, "mph"); if (mph == null) return null;
    return { ok: true, kind: "observed", by: "nws", at, tempF: f == null ? null : Math.round(f), windMph: Math.round(mph), windDir: mph >= 1 && dir != null ? Math.round(dir) : null, gustMph: g != null && g > mph ? Math.round(g) : null, station: s.name || s.id, miles: Math.round(s.mi) };
  }))).filter((w): w is Wx => !!w);
  return got.find((w) => d.now() - w.at <= WX_FRESH) || got.sort((a, b) => b.at - a.at)[0] || null;
}
const POINTS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
/** "10 to 15 mph" is its higher number for a plan and its middle for now; anything else is no value. */
export function nwsMph(v: any, high = false): number | null { const m = /^(\d+)(?: to (\d+))? mph$/.exec(String(v ?? "").trim()); return m ? (m[2] ? (high ? Number(m[2]) : Math.round((Number(m[1]) + Number(m[2])) / 2)) : Number(m[1])) : null; }
export type Hour = { startTime: string; temperature: number; temperatureUnit: string; windSpeed: string; windDirection: string; probabilityOfPrecipitation?: { value: number | null } };
export async function nwsHours(d: Pick<WxDeps, "fetch">, a: Area | null): Promise<Hour[]> { const p = a?.hourly ? (await json(d, a.hourly, { headers: UA }, T_FIRST))?.properties?.periods : null; return Array.isArray(p) ? p.filter((x: any) => x && x.temperatureUnit === "F" && Number.isFinite(x.temperature) && Number.isFinite(Date.parse(x.startTime))) : []; }
async function thisHour(d: WxDeps, a: Area): Promise<Wx | null> {
  const h = (await nwsHours(d, a)).find((x) => { const t = Date.parse(x.startTime); return t <= d.now() && d.now() < t + 3600000; }), mph = nwsMph(h?.windSpeed); if (!h || mph == null) return null;
  const i = POINTS.indexOf(h.windDirection);
  return { ok: true, kind: "model", by: "nws", at: Date.parse(h.startTime), tempF: Math.round(h.temperature), windMph: mph, windDir: mph >= 1 && i >= 0 ? i * 22.5 : null, gustMph: null };
}
async function modelled(d: WxDeps, lat: number, lng: number): Promise<Wx | null> {
  if (!d.model) return null;
  const j = await json(d, `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&timeformat=unixtime`), c = j?.current; const t = num(c?.temperature_2m), w = num(c?.wind_speed_10m), at = num(c?.time);
  if (t == null || w == null || at == null) return null; const g = num(c.wind_gusts_10m);
  return { ok: true, kind: "model", by: "open-meteo", at: Math.min(d.now(), at * 1000), tempF: Math.round(t), windMph: Math.round(w), windDir: num(c.wind_direction_10m) == null ? null : Math.round(Number(c.wind_direction_10m)) % 360, gustMph: g != null && g > w ? Math.round(g) : null };
}
export async function courseWeather(d: WxDeps, latIn: number, lngIn: number, cachedOnly = false): Promise<Wx | { ok: false }> {
  if (!(Math.abs(latIn) <= 90) || !(Math.abs(lngIn) <= 180)) return { ok: false }; const lat = Number(latIn.toFixed(2)), lng = Number(lngIn.toFixed(2)), area = `${lat},${lng}`, key = `wx3/${d.model ? "m" : "n"}/${area}`;
  const hit = await d.get(key); if (hit) return hit; if (cachedOnly) return { ok: false };
  const a = await nwsArea(d, lat, lng), seen = a && (await observed(d, lat, lng, area, a));
  const w = seen && d.now() - seen.at <= WX_FRESH && seen.miles! <= WX_NEAR ? seen : (a && (await thisHour(d, a))) || (await modelled(d, lat, lng)) || seen; const out: Wx | { ok: false } = w || { ok: false };
  await d.put(key, out, w ? WX_TTL : 60); return out; // a failure is remembered for a minute, so an outage is not hammered
}
