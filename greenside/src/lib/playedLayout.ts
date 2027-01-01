// Which course and which holes a round was played on, for everything that puts rounds side by side: the round report,
// My Stats, Course Intelligence and league cards. Pure; unit-tested in worker/p16_identity_test.mjs.
//
//   Course   the catalog id (merges resolved), else the name TOGETHER with its town, else the name with the place it was
//            played at. A name alone is a label, never an identity: `known` is false, there is no key, and whoever groups
//            rounds gives each such round a place of its own ("u:<round>").
//   Layout   named nines by name and order ("n:red+white"), otherwise the hole numbers ("9h:10-18"). A hole is itself:
//            "red:3" is hole 3 of the Red nine whatever number it had that day; "#12" is hole 12 of the course's own card.
//   Unknown  a round at a course with named nines that does not say which it played stays `known: false`. Holes 1 to 9
//            of one nine are not holes 1 to 9 of another.

export const normNine = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16);
const norm = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const num = (v: unknown) => (v == null || v === "" ? NaN : Number(v));

export type CourseIdent = { key: string; known: boolean };
export function courseIdent(o: { courseId?: unknown; courseName?: unknown; courseWhere?: unknown; lat?: unknown; lng?: unknown } | null | undefined, canon: Record<string, string> = {}): CourseIdent {
  const id = String(o?.courseId ?? "").trim(); if (id) return { key: "c:" + (canon[id] || id), known: true };
  const n = norm(o?.courseName), w = norm(o?.courseWhere); if (!n) return { key: "", known: false };
  if (w) return { key: `n:${n}|${w}`, known: true };
  const la = num(o?.lat), ln = num(o?.lng); if (Number.isFinite(la) && Number.isFinite(ln) && (la || ln)) return { key: `n:${n}|@${la.toFixed(2)},${ln.toFixed(2)}`, known: true };
  return { key: "", known: false };
}
/** Name and town of a course, for the one safe way a round without a catalog id joins a catalog course. "" = not both. */
export const nameTown = (name: unknown, where: unknown) => { const n = norm(name), w = norm(where); return n && w ? `${n}|${w}` : ""; };

export type PlayedHole = { num: number; par: number; nine: string; pid: string };
export type PlayedLayout = { key: string; label: string; known: boolean; holes: PlayedHole[] };
/** `namedNines`: how many named nines the catalog has for this course (0 or absent = none, or not asked). */
export function playedLayout(o: { course?: unknown; courseLayout?: unknown; nines?: unknown } | null | undefined, namedNines = 0): PlayedLayout {
  const arr: any[] = Array.isArray(o?.course) ? (o!.course as any[]) : [];
  const nines = Array.isArray(o?.nines) ? (o!.nines as unknown[]).map((x) => String(x ?? "").trim()).filter((x) => normNine(x)) : [];
  let names = arr.map((h) => (typeof h?.nine === "string" && normNine(h.nine) ? h.nine.trim().slice(0, 30) : ""));
  if (names.every((x) => !x) && nines.length && arr.length === nines.length * 9) names = arr.map((_, i) => nines[Math.floor(i / 9)].slice(0, 30));
  const all = arr.length > 0 && names.every(Boolean), at: Record<string, number> = {};
  const holes = arr.map((h, i): PlayedHole => { const n = Number(h?.num), k = Number.isInteger(n) && n >= 1 && n <= 36 ? n : i + 1, z = all ? normNine(names[i]) : "";
    return { num: k, par: Number(h?.par), nine: all ? names[i] : "", pid: z ? `${z}:${(at[z] = (at[z] || 0) + 1)}` : `#${k}` }; });
  if (!holes.length) return { key: "none", label: "", known: false, holes };
  if (all) { const seen: string[] = []; for (const x of names) if (!seen.some((y) => normNine(y) === normNine(x))) seen.push(x); return { key: "n:" + seen.map(normNine).join("+"), label: seen.join(" and "), known: true, holes }; }
  const nums = holes.map((h) => h.num), run = nums.every((x, i) => x === nums[0] + i), len = nums.length;
  // Named nines without their names: any part of a course with three nines or more, or holes 1 to 9 of one with two (they
  // may be either nine). Holes 10 to 18, or a card picked as the front nine, say which they are.
  if (names.some(Boolean) || nines.length || o?.courseLayout === "nines" || namedNines > 2 || (namedNines === 2 && len <= 9 && nums[0] < 10 && o?.courseLayout !== "front9")) return { key: "?", label: "Nines not recorded", known: false, holes };
  const key = run ? `${len}h:${nums[0]}-${nums[len - 1]}` : `${len}h:${nums.join(",")}`;
  const label = !run ? `${len} holes` : nums[0] === 1 && len === 18 ? "18 holes" : nums[0] === 1 && len === 9 ? "Front nine" : nums[0] === 10 && len === 9 ? "Back nine" : `Holes ${nums[0]} to ${nums[len - 1]}`;
  return { key, label, known: true, holes };
}
/** What people call a hole: "White 3" on a named nine, "12" otherwise. */
export const holeLabel = (h: { num: number; nine: string; pid: string }) => (h.nine ? `${h.nine} ${h.pid.split(":")[1]}` : String(h.num));
/** A hole of an administrator's layout address ("n:red+white", hole 12) as the hole itself: { nine: "white", at: 3 }. */
export const holeOfLayout = (layout: string | null | undefined, hole: number | null | undefined): { nine: string; at: number } | null => { const n = String(layout || "").replace(/^n:/, "").split("+").filter(Boolean), z = hole ? n[Math.floor((hole - 1) / 9)] : ""; return z ? { nine: z, at: ((hole! - 1) % 9) + 1 } : null; };
