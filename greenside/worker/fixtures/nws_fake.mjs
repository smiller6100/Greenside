// A stand-in for api.weather.gov in the shapes the live service gave on 26 December 2026. `t`, `wind`, `rain` take the hour.
const N = "https://api.weather.gov", pad = (n) => String(n).padStart(2, "0");
export const isNws = (url) => new URL(url).hostname === "api.weather.gov";
export function nwsFake(url, { temp = () => 72, wind = () => "9 mph", rain = () => 20, station = null } = {}) {
  const p = new URL(url).pathname;
  if (/^\/points\/[^/]+$/.test(p)) return Response.json({ properties: { observationStations: N + "/gridpoints/TST/1,1/stations", forecastHourly: N + "/gridpoints/TST/1,1/forecast/hourly" } });
  if (p.endsWith("/stations")) return Response.json({ features: station ? [{ geometry: { coordinates: [station.lng, station.lat] }, properties: { stationIdentifier: "KTST", name: station.name || "Test Field" } }] : [] });
  if (p.endsWith("/observations/latest")) return Response.json({ properties: { timestamp: new Date(Date.now() - 6e5).toISOString(), temperature: { value: station.tempC ?? 16, unitCode: "wmoUnit:degC" }, windSpeed: { value: 8, unitCode: "wmoUnit:km_h-1" }, windDirection: { value: 90, unitCode: "wmoUnit:degree_(angle)" }, windGust: { value: null, unitCode: "wmoUnit:km_h-1" } } });
  if (!p.endsWith("/forecast/hourly")) return new Response("{}", { status: 404 });
  const from = Date.parse(new Date().toISOString().slice(0, 13) + ":00:00Z"); // the course's wall clock is UTC here
  return Response.json({ properties: { periods: Array.from({ length: 156 }, (_, i) => { const d = new Date(from + i * 36e5), h = d.getUTCHours(); return { startTime: `${d.toISOString().slice(0, 10)}T${pad(h)}:00:00+00:00`, temperature: temp(h), temperatureUnit: "F", windSpeed: wind(h), windDirection: "SW", probabilityOfPrecipitation: { unitCode: "wmoUnit:percent", value: rain(h) } }; }) } });
}
