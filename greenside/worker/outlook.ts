// Package 13 (K) — the forecast for a planned round, from the source the app already uses (worker/weather.ts): the US
// National Weather Service, which covers about six days ahead. Open-Meteo reaches further and covers other countries, but its
// free service is for non-commercial use only, so it is asked only when the server says WEATHER_MODEL=on. Anything else
// answers ok:false and the screen shows nothing rather than a guess.
import { nwsArea, nwsHours, nwsMph, type WxDeps } from "./weather";
export type Outlook = { ok: true; lowF: number; highF: number; rainPct: number | null; windMph: number; by: "nws" | "open-meteo" } | { ok: false };
export const OUTLOOK_DAYS = 6, MODEL_DAYS = 14;
export function outlookRange(date: string, now: number, model = false): boolean {
  const d = Math.round((Date.parse(date + "T12:00:00Z") - now) / 86400000);
  return Number.isFinite(d) && d >= -1 && d <= (model ? MODEL_DAYS : OUTLOOK_DAYS);
}
const sum = (t: number[], p: number[], w: number[], by: "nws" | "open-meteo"): Outlook => (!t.length || !w.length ? { ok: false } : { ok: true, lowF: Math.round(Math.min(...t)), highF: Math.round(Math.max(...t)), rainPct: p.length ? Math.round(Math.max(...p)) : null, windMph: Math.round(Math.max(...w)), by });
const isNum = (v: any): v is number => typeof v === "number" && Number.isFinite(v);
/** `time` is the course's own wall clock, and so is the forecast's hour: neither is converted. */
export async function readOutlook(d: Pick<WxDeps, "fetch" | "get" | "put" | "model">, latIn: number, lngIn: number, date: string, time: string | null): Promise<Outlook> {
  const lat = Number(latIn.toFixed(2)), lng = Number(lngIn.toFixed(2)), from = time ? Number(time.slice(0, 2)) : 8, to = time ? from + 4 : 17;
  const hs = (await nwsHours(d, await nwsArea(d, lat, lng))).filter((h) => h.startTime.slice(0, 10) === date && Number(h.startTime.slice(11, 13)) >= from && Number(h.startTime.slice(11, 13)) <= to);
  const o = sum(hs.map((h) => h.temperature), hs.map((h) => h.probabilityOfPrecipitation?.value).filter(isNum), hs.map((h) => nwsMph(h.windSpeed, true)).filter(isNum), "nws");
  if (o.ok || !d.model) return o;
  const r = await d.fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,precipitation_probability,wind_speed_10m&start_date=${date}&end_date=${date}&timezone=auto&temperature_unit=fahrenheit&wind_speed_unit=mph`);
  if (!r.ok) return { ok: false };
  const h = ((await r.json()) as any)?.hourly || {}, pick = (k: string): number[] => (Array.isArray(h[k]) ? h[k] : []).filter((v: any, i: number) => i >= from && i <= to && isNum(v));
  return sum(pick("temperature_2m"), pick("precipitation_probability"), pick("wind_speed_10m"), "open-meteo");
}
