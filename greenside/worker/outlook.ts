// Package 13 (K) — the forecast for a planned round, from the weather source the app already uses (Open-Meteo). Only
// the days that source forecasts; anything else answers ok:false and the screen shows nothing rather than a guess.
export type Outlook = { ok: true; lowF: number; highF: number; rainPct: number | null; windMph: number } | { ok: false };
export const OUTLOOK_DAYS = 14;
export function outlookRange(date: string, now: number): boolean {
  const d = Math.round((Date.parse(date + "T12:00:00Z") - now) / 86400000);
  return Number.isFinite(d) && d >= -1 && d <= OUTLOOK_DAYS;
}
export async function readOutlook(lat: number, lng: number, date: string, time: string | null): Promise<Outlook> {
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,precipitation_probability,wind_speed_10m&start_date=${date}&end_date=${date}&timezone=auto&temperature_unit=fahrenheit&wind_speed_unit=mph`, { cf: { cacheTtl: 10800 } } as any);
  if (!r.ok) return { ok: false };
  const h = ((await r.json()) as any)?.hourly || {}, from = time ? Number(time.slice(0, 2)) : 8, to = time ? from + 4 : 17;
  const pick = (k: string): number[] => (Array.isArray(h[k]) ? h[k] : []).filter((v: any, i: number) => i >= from && i <= to && typeof v === "number");
  const t = pick("temperature_2m"), p = pick("precipitation_probability"), w = pick("wind_speed_10m");
  if (!t.length || !w.length) return { ok: false };
  return { ok: true, lowF: Math.round(Math.min(...t)), highF: Math.round(Math.max(...t)), rainPct: p.length ? Math.round(Math.max(...p)) : null, windMph: Math.round(Math.max(...w)) };
}
