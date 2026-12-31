// The administrator stands on the green or the tee and marks it: the phone's position as a point of the map. Several readings are taken and the best one is
// kept; one that is not good enough, or that is not at this course, is refused and said (surveyed.ts: what stays with the point).
import { AWAY_M, awayText, metresApart } from "./courseRange";
import { SURVEY_M, yardsOf, type Surveyed } from "./surveyed";
/** Under this many metres no better reading is waited for. */
export const GOOD_M = 4, WAIT_MS = 9000;

type Reading = { coords: { latitude: number; longitude: number; accuracy: number }; timestamp?: number };
export type Finder = { watchPosition(ok: (r: Reading) => void, no: (e: { code?: number }) => void, o: object): number; clearWatch(id: number): void };
/** The best position within a few seconds, or what to say instead. `near`: points of this course. */
export function survey(geo: Finder | undefined, near: [number, number][], wait = WAIT_MS): Promise<{ got: Surveyed } | { say: string }> {
  return new Promise((done) => {
    if (!geo) return done({ say: "This device has no GPS. Tap the map instead." });
    let best: Reading | null = null, id = 0, over = false;
    const end = (no?: string) => { if (over) return; over = true; clearTimeout(timer); geo.clearWatch(id); done(best ? judge(best, near) : { say: no || "Your position is not available. Tap the map instead." }); };
    const timer = setTimeout(() => end(), wait);
    id = geo.watchPosition((r) => { if (over) return; if (Number.isFinite(r?.coords?.accuracy) && (!best || r.coords.accuracy < best.coords.accuracy)) best = r; if (best && best.coords.accuracy <= GOOD_M) end(); },
      (e) => { if (e?.code === 1) end("Location is off for GS2 on this device. Tap the map instead."); }, { enableHighAccuracy: true, maximumAge: 0, timeout: wait });
    if (over) geo.clearWatch(id); // answered before the number of the watch was known
  });
}
export function judge(r: Reading, near: [number, number][]): { got: Surveyed } | { say: string } {
  const p: [number, number] = [Number(r.coords.latitude.toFixed(7)), Number(r.coords.longitude.toFixed(7))], acc = r.coords.accuracy, away = Math.min(...near.map((q) => metresApart(p, q)).filter(Number.isFinite)); // nothing to tell by: Infinity
  if (away === Infinity) return { say: "This course has no location yet. Set it first." };
  if (away > AWAY_M) return { say: `You are ${awayText(away)} from this course. Tap the map instead.` };
  if (!(acc <= SURVEY_M)) return { say: `GPS is only within ${yardsOf(acc)} yards here. Wait a moment, or tap the map.` };
  return { got: { acc: Math.round(acc * 10) / 10, at: Date.now(), p } };
}
