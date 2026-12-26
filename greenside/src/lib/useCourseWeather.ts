// P13 I — the weather at the course being played, asked for once per course every five minutes while a hole is on screen,
// and the golfer's own wind when they set it by hand. One store for every hole view in the app.
import { useEffect, useSyncExternalStore } from "react";
import type { Wind } from "./caddie";
export type CourseWx = { kind: "observed" | "model"; at: number; tempF: number | null; windMph: number | null; windDir: number | null; gustMph: number | null; station?: string; miles?: number; stale?: boolean };
// Older than USE, a report is shown with its age but no longer moves a number: wind changes within the hour.
const EVERY = 300000, OLD = 100 * 60000, USE = 45 * 60000, USE_EST = 75 * 60000, MANUAL_FOR = 60 * 60000;
let wx: { key: string; v: CourseWx | null; asked: number } = { key: "", v: null, asked: 0 }; let manual: { wind: Wind; at: number } | null = null; let snap: { wx: CourseWx | null; manual: Wind | null } = { wx: null, manual: null };
const subs = new Set<() => void>();
const publish = () => { const age = wx.v ? Date.now() - wx.v.at : 0, old = age > (wx.v?.kind === "model" ? USE_EST : USE); if (wx.v && !!wx.v.stale !== old) wx.v = { ...wx.v, stale: old }; const v = wx.v && age < OLD ? wx.v : null, m = manual && Date.now() - manual.at < MANUAL_FOR ? manual.wind : null; if (v !== snap.wx || m !== snap.manual) { snap = { wx: v, manual: m }; subs.forEach((f) => f()); } };
async function ask(lat: number, lng: number) {
  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`; if (wx.key !== key) { wx = { key, v: null, asked: 0 }; publish(); } if (Date.now() - wx.asked < EVERY - 5000) { publish(); return; } wx.asked = Date.now();
  try { const r = await fetch(`/api/weather?lat=${lat.toFixed(2)}&lng=${lng.toFixed(2)}`); const d: any = await r.json(); if (wx.key === key && d && d.ok && Number.isFinite(d.at)) wx.v = d; else if (!d?.ok) wx.asked = Date.now() - EVERY + 60000; } catch { wx.asked = Date.now() - EVERY + 60000; } // no answer: try again in a minute; the last reading stays until it is too old
  publish();
}
/** The golfer's own wind, kept for an hour (it changes); null goes back to the report. */
export function setMyWind(w: Wind | null) { manual = w ? { wind: w, at: Date.now() } : null; publish(); }
export function useCourseWeather(lat: number | null | undefined, lng: number | null | undefined, on: boolean) {
  const s = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => snap, () => snap);
  useEffect(() => { if (!on || lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return; const go = () => { if (document.visibilityState !== "hidden") void ask(lat, lng); }; go(); const id = setInterval(go, 60000); document.addEventListener("visibilitychange", go); return () => { clearInterval(id); document.removeEventListener("visibilitychange", go); }; }, [lat, lng, on]);
  return s;
}
/** "Waukesha County Airport, 6 miles away, 22 min ago": where a number came from and how old it really is. */
export function wxSource(w: CourseWx, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - w.at) / 60000)), age = m < 2 ? "just now" : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
  return w.kind === "observed" ? `Reading from ${w.station || "a weather station"}${w.miles != null ? `, ${w.miles < 1 ? "under a mile" : `${w.miles} mile${w.miles === 1 ? "" : "s"}`} away` : ""}, ${age}` : "Estimate for this area this hour, not a reading";
}
