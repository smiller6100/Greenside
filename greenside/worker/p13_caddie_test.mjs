// P13 I — Smart Caddie: the calculations, and the shared weather behind them.
import * as C from "../caddie_bundle.mjs"; import * as W from "../weather_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL: " + m); } };
const club = (name, type, carry, x = {}) => ({ id: name, name, type, carry, total: null, loft: null, order: 0, updatedAt: 1, ...x });
const BAG = [club("Driver", "driver", 230), club("3 wood", "wood", 210), club("4 hybrid", "hybrid", 188), club("5 iron", "iron", 175), club("6 iron", "iron", 165), club("7 iron", "iron", 155), club("8 iron", "iron", 143), club("9 iron", "iron", 131), club("Pitching wedge", "wedge", 118), club("Sand wedge", "wedge", 90), club("Putter", "putter", null)];
const clubs = C.caddieClubs(BAG), adv = (o) => C.advise({ clubs, lie: "fairway", toGreen: true, front: o.yds - 14, back: o.yds + 14, hazards: [], ...o }), N = (a) => a.pick?.club.name;

console.log("A. conditions");
ok(C.playsLike(150, {}).yds === 150 && !C.playsLike(150, {}).parts.length, "A: nothing known, nothing changed");
ok(C.playsLike(150, { wind: { mph: 10, from: 0 }, bearing: 0 }).yds === 165 && C.playsLike(150, { wind: { mph: 10, from: 180 }, bearing: 0 }).yds === 143, "A: 10 mph into the golfer adds about 15 on 150; the same wind behind gives back half");
ok(C.playsLike(150, { wind: { mph: 10, from: 90 }, bearing: 0 }).yds === 150, "A: a pure crosswind does not change the length");
ok(C.playsLike(150, { tempF: 40 }).yds === 155 && C.playsLike(150, { tempF: 90 }).yds === 147, "A: cold plays longer, heat shorter");
ok(C.playsLike(150, { upFt: 30 }).yds === 160 && C.playsLike(150, { upFt: null }).yds === 150, "A: 30 ft up adds 10; an unknown slope adds nothing");
ok(C.playsLike(150, { wind: { mph: 90, from: 0 }, bearing: 0 }).yds <= 210, "A: an absurd wind reading is limited");
{ const w = { mph: 12, from: 270 }; ok(C.windWords(w, 0) === "12 mph from the left" && C.windWords(w, 180) === "12 mph from the right" && C.windWords(w, 270) === "12 mph into you" && C.windWords(w, 90) === "12 mph helping" && C.windWords({ mph: 1, from: 0 }, 0) === "Calm", "A: the same west wind is read against each shot's own direction"); }

console.log("B. the club");
ok(N(adv({ yds: 155 })) === "7 iron" && N(adv({ yds: 130 })) === "9 iron", "B: a plain shot gets the club that lands on the number");
ok(N(adv({ yds: 155, wind: { mph: 12, from: 0 }, bearing: 0 })) === "5 iron", `B: into 12 mph it is more club (${N(adv({ yds: 155, wind: { mph: 12, from: 0 }, bearing: 0 }))})`);
{ const a = adv({ yds: 188 }), b = adv({ yds: 188, lie: "bunker" }); ok(N(a) === "4 hybrid" && b.pick?.club.type !== "hybrid" && b.pick?.club.type !== "wood", `B: no hybrid or wood from sand (${N(a)}, then ${N(b)})`); }
ok(N(adv({ yds: 155, lie: "rough" })) !== "7 iron", "B: rough takes more club");
{ const same = C.caddieClubs([club("4 iron", "iron", 180), club("4 hybrid", "hybrid", 180), club("7 iron", "iron", 150)]); const a = C.advise({ clubs: same, lie: "rough", yds: 170, toGreen: true, front: 155, back: 185, hazards: [] }); ok(N(a) === "4 hybrid", `B: with equal distances the hybrid is preferred to a long iron from rough (${N(a)})`); }
ok(adv({ yds: 230, lie: "fairway" }).pick.club.type !== "driver" && adv({ yds: 420, lie: "tee", front: 405, back: 435 }).pick.club.type === "driver", "B: driver only from a tee");
{ const a = adv({ yds: 420, lie: "tee" }); ok(a.pick.kind === "advance" && /no mapped trouble/.test(a.pick.why), "B: out of reach from the tee: the longest club, and it says why"); }
{ const a = adv({ yds: 300, lie: "tee" }); ok(N(a) === "Driver" && a.pick.kind === "advance", `B: a short hole with no trouble is not laid up on (${N(a)})`); }
{ const a = adv({ yds: 60 }); ok(N(a) === "Sand wedge" && a.pick.kind === "partial", "B: inside the shortest club it is a part swing"); }
ok(adv({ yds: 20 }).state === "short" && !adv({ yds: 20 }).pick && adv({ yds: 30, lie: "green" }).state === "putt", "B: no club is suggested for a chip or a putt");
ok(C.advise({ yds: 150, clubs: [], lie: "fairway", wind: { mph: 10, from: 0 }, bearing: 0 }).state === "no-clubs" && C.advise({ yds: 150, clubs: [], lie: "fairway", wind: { mph: 10, from: 0 }, bearing: 0 }).plays === 165, "B: with an empty bag the plays-like distance still works");
ok([NaN, 0, -5, null].every((y) => C.advise({ yds: y, clubs, lie: "fairway" }).state === "none"), "B: no distance, no advice");
for (const y of [5, 40, 90, 150, 200, 260, 500]) for (const lie of ["tee", "fairway", "rough", "bunker", "unknown"]) { const a = adv({ yds: y, lie }); if (a.pick && a.pick.club.type === "putter") ok(false, `B: a putter at ${y} from ${lie}`); }

console.log("C. water and sand");
const water = (from, to) => [{ kind: "water", from, to }];
{ const a = adv({ yds: 155, hazards: water(100, 135) }); ok(N(a) === "7 iron" && /Carries the water at about 135/.test(a.pick.why), `C: water that is cleared with room does not change the club (${N(a)}: ${a.pick?.why})`); }
{ const a = adv({ yds: 210, front: 200, back: 222, hazards: water(185, 200) }); ok(a.pick.kind === "layup" && a.pick.ends < 185 - 7 && a.bold == null || a.bold?.club.carry >= 205, `C: a carry with no room is a lay up (${N(a)}, ends ${a.pick.ends}; bolder ${a.bold?.club.name})`); }
{ const est = C.caddieClubs(BAG.map((c) => ({ ...c, carryEst: true }))); const o = { yds: 165, front: 155, back: 178, lie: "fairway", toGreen: true, hazards: water(120, 152) }; const own = C.advise({ ...o, clubs }), e = C.advise({ ...o, clubs: est });
  ok(own.pick.kind === "attack" && (e.pick?.kind === "layup" || e.pick.club.carry > own.pick.club.carry) && e.bold === null, `C: an estimated distance needs more room over water and is never offered as the bold play (${N(own)} then ${N(e)})`); }
{ const calm = adv({ yds: 165, hazards: water(120, 150), wind: { mph: 5, from: 90, gust: 6 }, bearing: 0 }), gusty = adv({ yds: 165, hazards: water(120, 150), wind: { mph: 5, from: 90, gust: 25 }, bearing: 0 }); ok(gusty.pick.lands > calm.pick.lands || gusty.pick.kind === "layup", `C: gusts ask for more room (${N(calm)} then ${N(gusty)})`); }
{ const a = adv({ yds: 430, lie: "tee", hazards: water(215, 250) }); ok(a.pick.club.type !== "driver" && a.pick.ends < 215 && /Short of the water at about 215/.test(a.pick.why), `C: from the tee it stops short of water in driving range (${N(a)}, ${a.pick.why})`); }
{ const a = adv({ yds: 200, hazards: water(0, 260) }); ok(a.pick === null && a.notes.some((n) => /Water is in range of every club/.test(n)), "C: when nothing is safe it says so and suggests no club"); }
ok(adv({ yds: 155, hazardsKnown: false }).notes.some((n) => /No hazards are mapped/.test(n)), "C: an unmapped hole is said to be unmapped");
// property: over 4,000 random shots a suggested club never lands or stops in mapped water
{ let r = 7, bad = 0, n = 0; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 4000; i++) { const y = 60 + rnd() * 480, f = 30 + rnd() * 300, h = water(Math.round(f), Math.round(f + 5 + rnd() * 60)); const a = adv({ yds: y, lie: ["tee", "fairway", "rough", "bunker", "unknown"][i % 5], hazards: h, wind: { mph: rnd() * 25, from: rnd() * 360, gust: rnd() * 40 }, bearing: 0, tempF: 40 + rnd() * 60 }); const p = a.pick; if (!p) continue; n++; if (p.lands < h[0].to && p.ends > h[0].from) bad++; } ok(n > 2000 && !bad, `C: ${n} random shots: no suggested club lands or stops in the water (${bad})`); }

console.log("D. the lie, from the map");
const O = [43, -88], at = (n, e) => [O[0] + n / (110540 * 1.0936133), O[1] + e / (Math.cos((43 * Math.PI) / 180) * 111320 * 1.0936133)], box = (n, e, h, w) => [at(n - h, e - w), at(n + h, e - w), at(n + h, e + w), at(n - h, e + w)];
const H = { tee: at(0, 0), tees: [box(0, 0, 6, 6)], fairways: [box(150, 0, 90, 18)], rough: [], green: box(380, 0, 14, 14), greenC: at(380, 0), hazards: [{ kind: "bunker", poly: box(150, 30, 8, 8) }, { kind: "water", poly: box(300, 0, 20, 30) }] };
const lie = (n, e, acc = 4) => C.guessLie(at(n, e), acc, H);
ok(lie(150, 0).lie === "fairway" && lie(150, 0).sure && lie(150, 30).lie === "bunker" && lie(380, 0).lie === "green" && lie(1, 1).lie === "tee", "D: tee, fairway, bunker and green are read from the map");
ok(lie(150, 60).lie === "unknown" && !lie(150, 60).sure, "D: unmapped ground is not called rough");
ok(lie(150, 16).lie === "fairway" && !lie(150, 16).sure, "D: near an edge it is a best guess"); ok(lie(150, 0, 30).lie === "unknown", "D: with poor GPS it does not guess");
ok(C.guessLie(null, null, H).lie === "tee", "D: without GPS the shot is from the tee");
ok(C.guessLie(at(0, 0), 4, { hazards: [{ kind: "bunker", poly: "x" }], fairways: [[1]] }).lie === "unknown", "D: broken shapes are ignored");
{ const h = C.hazardsOnLine(at(0, 0), at(380, 0), H); ok(h.length === 1 && h[0].kind === "water" && Math.abs(h[0].from - 280) <= 2 && Math.abs(h[0].to - 320) <= 2, `D: water across the line is measured from the ball; a bunker well to the side is not in the way (${JSON.stringify(h)})`); }
ok(C.hazardsOnLine(at(0, 40), at(150, 30), H).some((x) => x.kind === "bunker"), "D: and it is in the way when the line runs at it");

console.log("E. starter estimates");
{ const b = C.caddieClubs([club("7 iron", "iron", 150), club("PW", "wedge", null), club("5 wood", "wood", null), club("Mystery", "custom", null)]); const pw = b.find((c) => c.name === "PW"), w5 = b.find((c) => c.name === "5 wood"); ok(pw.estimated && pw.carry >= 105 && pw.carry <= 120 && w5.estimated && w5.carry > 175 && !b.some((c) => c.name === "Mystery") && !b.find((c) => c.name === "7 iron").estimated, `E: a missing carry is estimated from the golfer's own clubs and marked; a club nobody can place is left out (PW ${pw.carry}, 5 wood ${w5.carry})`); }
ok(!C.caddieClubs([club("PW", "wedge", null), club("5 iron", "iron", null)]).length, "E: with no distance at all nothing is invented");
{ let up = true; for (let l = 9; l < 62; l++) up = up && C.loftRatio(l) >= C.loftRatio(l + 1); ok(up, "E: more loft never means more distance"); }

console.log("F. weather: a real reading first, one request per course, honest about its age");
{ let t = Date.parse("2026-12-26T18:20:00Z"); const store = new Map(), seen = [], N = "https://api.weather.gov"; let nws = "ok", age = 20, ues = -88.2, hourly = true;
  const st = (id, name, lat, lng) => ({ geometry: { coordinates: [lng, lat] }, properties: { stationIdentifier: id, name } });
  const obs = () => ({ properties: { timestamp: new Date(t - age * 60000).toISOString(), temperature: { value: 10, unitCode: "wmoUnit:degC" }, windDirection: { value: 270, unitCode: "wmoUnit:degree_(angle)" }, windSpeed: { value: 16.09, unitCode: "wmoUnit:km_h-1" }, windGust: { value: null, unitCode: "wmoUnit:km_h-1" } } });
  const hours = () => Array.from({ length: 60 }, (_, i) => ({ startTime: new Date(Date.parse("2026-12-26T18:00:00Z") + i * 36e5 - 6 * 36e5).toISOString().slice(0, 19) + "-06:00", temperature: 40 + (i % 5), temperatureUnit: "F", windSpeed: i ? "5 to 15 mph" : "8 mph", windDirection: "SW", probabilityOfPrecipitation: { value: i === 20 ? 60 : 10 } }));
  // the shapes are those the live service gave on 26 December 2026 (docs/review/p13/ACCEPTANCE.md, section 17)
  const d = { now: () => t, model: false, get: async (k) => { const v = store.get(k); return v && v.until > t ? v.v : null; }, put: async (k, v, ttl) => { store.set(k, { v, until: t + ttl * 1000 }); }, fetch: async (u) => { seen.push(u); const J = (x) => new Response(JSON.stringify(x));
    if (u.includes("open-meteo")) return J({ current: { time: Math.floor(t / 1000) - 600, temperature_2m: 55, wind_speed_10m: 7, wind_direction_10m: 180, wind_gusts_10m: 14 } }); if (nws === "down") return new Response("no", { status: 503 }); if (nws === "none") return new Response("{}", { status: 404 });
    if (/\/points\/[^/]+$/.test(u)) return J({ properties: { observationStations: N + "/gridpoints/MKX/1,2/stations", forecastHourly: N + "/gridpoints/MKX/1,2/forecast/hourly" } }); if (u.endsWith("/forecast/hourly")) return hourly ? J({ properties: { periods: hours() } }) : new Response("no", { status: 503 });
    if (u.endsWith("/stations")) return J({ features: [st("KFAR", "Far Away", 44.2, -88), st("KQUIET", "Quiet Field", 43.01, -88), st("KUES", "Waukesha County Airport", 43.04, ues)] }); if (u.includes("KQUIET")) return J({ properties: { timestamp: new Date(t - 6e5).toISOString(), windSpeed: { value: null, unitCode: "wmoUnit:km_h-1" } } }); return J(obs()); } }, M = { ...d, model: true };
  const W_ = (la = 43, ln = -88, dd = d) => W.courseWeather(dd, la, ln), fresh = () => store.clear();
  const a = await W_(43.004, -88.001); ok(a.ok && a.kind === "observed" && a.windMph === 10 && a.windDir === 270 && a.tempF === 50 && a.gustMph === null && a.station === "Waukesha County Airport" && a.at === t - 20 * 60000 && a.miles > 8 && a.miles < 13, `F: the nearest station that has a wind reading, in mph and Fahrenheit, with its own time (${JSON.stringify(a)})`);
  ok(seen[0] === N + "/points/43,-88", `F: the place is asked for without trailing zeros, which the service would redirect (${seen[0]})`);
  const n = seen.length; for (let i = 0; i < 40; i++) await W_(43.001 + i * 1e-5, -88.0012); ok(seen.length === n, `F: forty golfers on the course cause no more requests (${seen.length - n})`);
  t += 301000; await W_(43.004, -88.001); ok(seen.length > n && !seen.slice(n).some((u) => /\/points\/|\/stations$/.test(u)), "F: after five minutes the reading is asked for again; the addresses and the station list are not");
  fresh(); age = 60; const e = await W_(); ok(e.kind === "model" && e.by === "nws" && e.windMph === 8 && e.windDir === 225 && !e.station && e.at === Date.parse("2026-12-26T18:00:00Z"), `F: a reading an hour old gives way to the forecast for this hour, called an estimate (${JSON.stringify(e)})`);
  fresh(); age = 20; ues = -88.5; ok((await W_()).kind === "model", "F: so does a reading from an airport 25 miles away"); hourly = false; fresh(); const far = await W_(); ok(far.kind === "observed" && far.miles > 20, "F: which is still better than nothing, with its distance"); ues = -88.2;
  fresh(); age = 60; const o = await W_(); ok(o.kind === "observed" && t - o.at === 60 * 60000, "F: with no estimate an hour-old reading is passed on with its true time (the app shows it and does not use it)"); fresh(); age = 95; ok((await W_()).ok === false, "F: after 90 minutes there is no weather");
  ok(!seen.some((u) => u.includes("open-meteo")), "F: nothing so far has asked the service that is only free for non-commercial use");
  const mo = await W_(43, -88, M); ok(mo.kind === "model" && mo.by === "open-meteo" && mo.windMph === 7 && mo.gustMph === 14, "F: switched on, it answers last"); hourly = true; age = 95; const back = await W_(); ok(back.by !== "open-meteo" && back.ok === false, "F: switched off again, its remembered answer is not served"); t += 61000; ok((await W_()).by === "nws", "F: and the Weather Service answers a minute later");
  fresh(); nws = "down"; const off = await W_(); const k = seen.length; await W_(); ok(off.ok === false && seen.length === k, "F: an outage is not hammered"); t += 61000; nws = "ok"; age = 5; ok((await W_()).kind === "observed", "F: and it comes back a minute later");
  fresh(); nws = "none"; ok((await W_(55.9, -3.2)).ok === false && (await W_(55.9, -3.2, M)).kind === "model", "F: outside the United States there is none, unless the other service is switched on"); nws = "ok";
  ok((await W_(999, 0)).ok === false && (await W_(NaN, 0)).ok === false, "F: a nonsense place is refused"); ok(W.nwsVal({ value: 5, unitCode: "wmoUnit:furlong" }, "mph") === null && Math.round(W.nwsVal({ value: 10, unitCode: "wmoUnit:m_s-1" }, "mph")) === 22, "F: an unknown unit is no value");
  ok(W.nwsMph("10 to 15 mph") === 13 && W.nwsMph("10 to 15 mph", true) === 15 && W.nwsMph("0 mph") === 0 && W.nwsMph("breezy") === null && W.nwsMph("10 kt") === null, "F: a wind in words is read exactly or not at all");
  fresh(); const evil = { ...d, fetch: (u) => (u.includes("/points/") ? Promise.resolve(new Response(JSON.stringify({ properties: { observationStations: "https://example.com/x", forecastHourly: "http://169.254.0.1/" } }))) : d.fetch(u)) }, q = seen.length; ok((await W.courseWeather(evil, 43, -88)).ok === false && seen.length === q, "F: only the Weather Service's own addresses are followed");
  fresh(); const slow = W.courseWeather({ ...d, fetch: () => new Promise(() => {}) }, 43, -88), t0 = Date.now(); ok((await slow).ok === false && Date.now() - t0 < 9500, "F: a hanging provider does not hold the answer for ever"); }
console.log(`P13 caddie: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
