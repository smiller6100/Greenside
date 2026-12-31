// What the map keeps about a point that was marked by standing on it (survey.ts takes it). It is a surveyed point only while it is where it was taken: moved by
// hand it is a drawn point again, without anybody having to remember that. Pure; the same rule in the workspace and on the server.

/** What is kept with a point: how good the reading was (metres), when, and where. Never who: that is in the audit of the publishing. */
export type Surveyed = { acc: number; at: number; p: [number, number] };
export type Survey = Record<string, Surveyed>;
/** A point of the map may be this far off, in metres (9 yards): the same limit as for today's pin. */
export const SURVEY_M = 8.2;
export const yardsOf = (m: number) => Math.max(1, Math.ceil(m * 1.0936 - 0.05));

const same = (a: any, b: any) => Array.isArray(a) && Array.isArray(b) && Math.abs(a[0] - b[0]) < 2e-7 && Math.abs(a[1] - b[1]) < 2e-7;
/** The surveyed points of a hole that are still where they were taken. */
export function stillThere(gps: unknown, h: { tee?: any; greenC?: any; teePts?: Record<string, any> | null }): Survey {
  const out: Survey = {}; if (!gps || typeof gps !== "object" || Array.isArray(gps)) return out;
  for (const [k, v] of Object.entries(gps as Record<string, any>).slice(0, 16)) { const at = k === "tee" ? h.tee : k === "greenC" ? h.greenC : k.startsWith("set:") ? h.teePts?.[k.slice(4)] : null, acc = Number(v?.acc), t = Number(v?.at); if (k.length <= 44 && same(at, v?.p) && acc > 0 && acc <= SURVEY_M && t > 0) out[k] = { acc, at: t, p: [Number(v.p[0]), Number(v.p[1])] }; }
  return out;
}
/** "green within 3 yards, tee within 4 yards" */
export const surveyWords = (s: Survey) => Object.entries(s).map(([k, v]) => `${k === "greenC" ? "green" : k === "tee" ? "tee" : `${k.slice(4)} tee`} within ${yardsOf(v.acc)} yards`).join(", ");
