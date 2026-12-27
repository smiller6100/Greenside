// P15 — does a course's saved position lie in the state its own address names? One course can carry the position of a
// namesake in another state (a name is not a place), and then golfers get the wrong map or none. Bounding boxes are
// coarse on purpose: a position just over a border is never questioned, one hundreds of miles away always is.
const BOX: Record<string, [number, number, number, number]> = { // south, west, north, east
  AL: [30.1, -88.5, 35, -84.9], AK: [51, -180, 71.5, -129], AZ: [31.3, -114.9, 37, -109], AR: [33, -94.7, 36.5, -89.6], CA: [32.5, -124.5, 42, -114.1], CO: [36.9, -109.1, 41.1, -102], CT: [40.9, -73.8, 42.1, -71.7],
  DE: [38.4, -75.8, 39.9, -75], DC: [38.7, -77.2, 39.1, -76.9], FL: [24.4, -87.7, 31.1, -79.9], GA: [30.3, -85.7, 35.1, -80.8], HI: [18.8, -160.4, 22.4, -154.7], ID: [41.9, -117.3, 49.1, -111], IL: [36.9, -91.6, 42.6, -87],
  IN: [37.7, -88.1, 41.8, -84.7], IA: [40.3, -96.7, 43.6, -90.1], KS: [36.9, -102.1, 40.1, -94.5], KY: [36.4, -89.6, 39.2, -81.9], LA: [28.9, -94.1, 33.1, -88.8], ME: [42.9, -71.1, 47.5, -66.9], MD: [37.8, -79.5, 39.8, -75],
  MA: [41.2, -73.6, 42.9, -69.9], MI: [41.6, -90.5, 48.3, -82.1], MN: [43.4, -97.3, 49.4, -89.4], MS: [30.1, -91.7, 35.1, -88], MO: [35.9, -95.8, 40.7, -89], MT: [44.3, -116.1, 49.1, -104], NE: [39.9, -104.1, 43.1, -95.3],
  NV: [35, -120.1, 42.1, -114], NH: [42.6, -72.6, 45.4, -70.6], NJ: [38.9, -75.6, 41.4, -73.8], NM: [31.3, -109.1, 37.1, -103], NY: [40.4, -79.8, 45.1, -71.8], NC: [33.8, -84.4, 36.6, -75.4], ND: [45.9, -104.1, 49.1, -96.5],
  OH: [38.4, -84.9, 42, -80.5], OK: [33.6, -103.1, 37.1, -94.4], OR: [41.9, -124.7, 46.3, -116.4], PA: [39.7, -80.6, 42.4, -74.6], RI: [41.1, -71.9, 42.1, -71.1], SC: [32, -83.4, 35.3, -78.5], SD: [42.4, -104.1, 46, -96.4],
  TN: [34.9, -90.4, 36.7, -81.6], TX: [25.8, -106.7, 36.6, -93.5], UT: [36.9, -114.1, 42.1, -109], VT: [42.7, -73.5, 45.1, -71.4], VA: [36.5, -83.7, 39.5, -75.2], WA: [45.5, -124.9, 49.1, -116.9], WV: [37.1, -82.7, 40.7, -77.7],
  WI: [42.4, -92.9, 47.4, -86.2], WY: [40.9, -111.1, 45.1, -104],
};
const MARGIN = 0.3; // degrees: about 20 miles
/** The state at the END of an address ("Sussex, WI", "Sussex WI 53089, USA"); null when it names none, or could be another country's. */
export function stateOfAddress(where: unknown): string | null {
  const t = String(where || "").trim().replace(/[,\s]+(USA|U\.S\.A\.|US|United States(?: of America)?)$/i, ""), m = /(?:^|[,\s])([A-Z]{2})(?:[,\s]+\d{5}(?:-\d{4})?)?$/.exec(t);
  return m && BOX[m[1]] ? m[1] : null;
}
/** The state the address names, when the position cannot be in it; null when it can, or when either is unknown. */
export function outsideItsState(where: unknown, lat: unknown, lng: unknown): string | null {
  const s = stateOfAddress(where), la = lat == null ? NaN : Number(lat), ln = lng == null ? NaN : Number(lng); if (!s || !Number.isFinite(la) || !Number.isFinite(ln)) return null;
  const b = BOX[s]; if (s === "AK" && ln > 170 && la >= b[0] - MARGIN) return null; // the Aleutians cross the date line
  return la < b[0] - MARGIN || la > b[2] + MARGIN || ln < b[1] - MARGIN || ln > b[3] + MARGIN ? s : null;
}
