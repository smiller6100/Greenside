// P13 I — weather for a course, shared by everyone on it.
//   1. A real reading: the nearest reporting station of the US National Weather Service (api.weather.gov; US government
//      data, public domain, no key, no cost). Used while it is under 75 minutes old and the station is within 30 miles.
//   2. Otherwise a model estimate (Open-Meteo). Its FREE service is for non-commercial use only: when GS2 charges or
//      shows adverts, either subscribe or set WEATHER_MODEL=off (then there is simply no estimate).
// The answer says which of the two it is, when it was TRUE (not when it was asked for), and how far away. Asking more
// often does not make a reading newer: stations report about hourly, some every few minutes, and publish with a delay.
// Cached per course area (about half a mile) for five minutes, so a full field costs one request; a station list keeps a day.
export type Wx = { ok: true; kind: "observed" | "model"; at: number; tempF: number | null; windMph: number | null; windDir: number | null; gustMph: number | null; station?: string; miles?: number };
export type WxDeps = { fetch: (url: string, init?: any) => Promise<Response>; get: (key: string) => Promise<any | null>; put: (key: string, v: any, ttlS: number) => Promise<void>; now: () => number; model: boolean };
export const WX_TTL = 300, WX_MAX_AGE = 75 * 60000, WX_MAX_MILES = 30;
const NWS = "https://api.weather.gov", UA = { "user-agent": "GreenSideStrokes/1.0 (+https://greensidestrokes.com; course weather)", accept: "application/geo+json" };
const T = 4000; // one slow provider never holds the answer
const miles = (a: [number, number], b: [number, number]) => { const k = Math.cos((a[0] * Math.PI) / 180) * 69.17; return Math.hypot((b[1] - a[1]) * k, (b[0] - a[0]) * 69.05); };
const num = (v: any): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
/** A quantity of the NWS answer in the unit asked for; a unit we do not know is no value. */
export function nwsVal(q: any, want: "F" | "mph" | "deg"): number | null {
  const v = num(q?.value), u = String(q?.unitCode || "").replace(/^(wmoUnit|unit|uc):/, ""); if (v == null) return null;
  if (want === "F") return u === "degC" ? v * 1.8 + 32 : u === "degF" ? v : null; if (want === "deg") return u.startsWith("degree") && v >= 0 && v <= 360 ? v % 360 : null;
  return v < 0 ? null : u === "km_h-1" ? v * 0.621371 : u === "m_s-1" ? v * 2.236936 : u === "kt" || u === "kn" ? v * 1.150779 : u === "mi_h-1" ? v : null;
}
async function json(d: WxDeps, url: string, init?: any): Promise<any | null> { try { const r = await Promise.race([d.fetch(url, init), new Promise<null>((res) => setTimeout(() => res(null), T))]); return r && r.ok ? await r.json() : null; } catch { return null; } }

async function observed(d: WxDeps, lat: number, lng: number, area: string): Promise<Wx | null> {
  const sk = `st/${area}`; let list: { id: string; name: string; mi: number }[] | null = await d.get(sk);
  if (!list) {
    const j = await json(d, `${NWS}/points/${lat.toFixed(4)},${lng.toFixed(4)}/stations`, { headers: UA }); if (!j || !Array.isArray(j.features)) return null;
    list = j.features.map((f: any) => { const c = f?.geometry?.coordinates; return { id: String(f?.properties?.stationIdentifier || ""), name: String(f?.properties?.name || "").slice(0, 60), mi: Array.isArray(c) ? miles([lat, lng], [Number(c[1]), Number(c[0])]) : 999 }; })
      .filter((s: any) => /^[A-Z0-9]{3,8}$/.test(s.id) && s.mi <= WX_MAX_MILES).sort((a: any, b: any) => a.mi - b.mi).slice(0, 3) as any[];
    await d.put(sk, list, 86400);
  }
  // the nearest station that has a recent wind reading (the nearest one is sometimes silent)
  for (const s of list!.slice(0, 3)) {
    const p = (await json(d, `${NWS}/stations/${s.id}/observations/latest`, { headers: UA }))?.properties, at = Date.parse(p?.timestamp || ""); if (!p || !Number.isFinite(at) || d.now() - at > WX_MAX_AGE || at - d.now() > 6e5) continue;
    const mph = nwsVal(p.windSpeed, "mph"), dir = nwsVal(p.windDirection, "deg"), f = nwsVal(p.temperature, "F"), g = nwsVal(p.windGust, "mph"); if (mph == null) continue;
    return { ok: true, kind: "observed", at, tempF: f == null ? null : Math.round(f), windMph: Math.round(mph), windDir: mph >= 1 && dir != null ? Math.round(dir) : null, gustMph: g != null && g > mph ? Math.round(g) : null, station: s.name || s.id, miles: Math.round(s.mi) };
  }
  return null;
}
async function modelled(d: WxDeps, lat: number, lng: number): Promise<Wx | null> {
  if (!d.model) return null;
  const j = await json(d, `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&timeformat=unixtime`), c = j?.current; const t = num(c?.temperature_2m), w = num(c?.wind_speed_10m), at = num(c?.time);
  if (t == null || w == null || at == null) return null; const g = num(c.wind_gusts_10m);
  return { ok: true, kind: "model", at: Math.min(d.now(), at * 1000), tempF: Math.round(t), windMph: Math.round(w), windDir: num(c.wind_direction_10m) == null ? null : Math.round(Number(c.wind_direction_10m)) % 360, gustMph: g != null && g > w ? Math.round(g) : null };
}
export async function courseWeather(d: WxDeps, latIn: number, lngIn: number, cachedOnly = false): Promise<Wx | { ok: false }> {
  if (!(Math.abs(latIn) <= 90) || !(Math.abs(lngIn) <= 180)) return { ok: false }; const lat = Number(latIn.toFixed(2)), lng = Number(lngIn.toFixed(2)), area = `${lat},${lng}`, key = `wx2/${area}`;
  const hit = await d.get(key); if (hit) return hit; if (cachedOnly) return { ok: false };
  const w = (await observed(d, lat, lng, area)) || (await modelled(d, lat, lng)); const out: Wx | { ok: false } = w || { ok: false };
  await d.put(key, out, w ? WX_TTL : 60); return out; // a failure is remembered for a minute, so an outage is not hammered
}
