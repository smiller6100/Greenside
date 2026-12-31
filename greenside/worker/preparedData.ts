// Course data made ready offline and NOT published yet: state lists, scorecards (compared or read by software), greens found on public photographs.
// It lives in the server's own code and is handed out only behind the administrators' sign-in (worker/index.ts, /api/admin/courses/prepared). It is never a
// file of the app: anything under dist/ can be fetched by anybody who knows its name. A later batch comes as a file an administrator adds (`cleanBatch`),
// so new course data needs neither a release of the software nor a place in the repository. Each file is read only when it is asked for.
import { clubCard, clubCourses, type ClubCard } from "../src/lib/clubCard";

type Load = () => Promise<{ default: unknown }>;
export type Kind = "cards" | "auto" | "ground" | "list";
const FILES: Record<Kind, Record<string, Load>> = {
  cards: { wi: () => import("../src/courses/wi.json"), mi: () => import("../src/courses/mi.json"), il: () => import("../src/courses/il.json"), mn: () => import("../src/courses/mn.json") },
  auto: { wi: () => import("../src/courses/auto/wi.json"), mi: () => import("../src/courses/auto/mi.json"), il: () => import("../src/courses/auto/il.json"), mn: () => import("../src/courses/auto/mn.json") },
  ground: { wi: () => import("../src/courses/ground/wi.json") },
  list: { wi: () => import("../src/courses/osm/wi.json"), mi: () => import("../src/courses/osm/mi.json"), il: () => import("../src/courses/osm/il.json"), mn: () => import("../src/courses/osm/mn.json") },
};
export const KINDS = Object.keys(FILES) as Kind[];
/** What came with this version of the server. null = nothing of that kind for that state. */
export async function shipped(kind: Kind, st: string): Promise<any> { const f = Object.hasOwn(FILES[kind], st) ? FILES[kind][st] : null; return f ? (await f()).default : null; }
/** The same with what administrators added since: a course that was added stands in place of the one that came with the software. */
export function withAdded(kind: Kind, base: any, added: { id: string; row: any }[]): any {
  if (kind === "list" || !added.length) return base;
  if (kind === "ground") return { ...(base || {}), ...Object.fromEntries(added.map((a) => [a.id, a.row])) };
  const by = new Map(added.map((a) => [a.id, a.row])), out = ((base || []) as any[]).map((c) => { const n = by.get(c.id); by.delete(c.id); return n || c; }); return [...out, ...by.values()];
}

const ID = /^[wr]\d{1,14}$/, pt = (p: any): p is [number, number] => Array.isArray(p) && p.length === 2 && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 && p.every((v) => Number.isFinite(v)), small = (v: any, n: number) => JSON.stringify(v).length <= n;
const web = (u: any) => { try { return /^https?:$/.test(new URL(String(u)).protocol); } catch { return false; } };
const okCard = (c: any, reader: boolean): boolean => { try { return !!c && ID.test(c.id) && typeof c.name === "string" && !!c.name.trim() && c.name.length <= 120 && web(c.url) && (c.by === "reader") === reader && Array.isArray(c.layouts) && c.layouts.length > 0 && c.layouts.length <= 6 && small(c, 40_000) && (clubCourses(c as ClubCard)).every((x) => clubCard(x).card.holes.length > 0); } catch { return false; } };
const okGround = (g: any): boolean => !!g && Number.isInteger(g.year) && [g.greens, g.tees].every((l) => Array.isArray(l) && l.length <= 600 && l.every(pt)) && (g.fairways === undefined || Array.isArray(g.fairways)) && small(g, 120_000);
/** A batch as it was sent, read as strictly as an answer from a stranger. One bad course refuses the whole file, by name: half a file is never taken. */
export function cleanBatch(b: any): { ok: true; state: string; rows: { kind: Kind; id: string; row: any }[] } | { ok: false; error: string; name?: string } {
  const state = String(b?.state || ""); if (!Object.hasOwn(FILES.list, state)) return { ok: false, error: "bad-state" };
  const rows: { kind: Kind; id: string; row: any }[] = [], seen = new Set<string>(), bad = (c: any) => ({ ok: false as const, error: "bad-course", name: String(c?.name || c?.id || "").slice(0, 80) });
  for (const kind of ["cards", "auto"] as const) for (const c of Array.isArray(b?.[kind]) ? b[kind] : []) { if (!okCard(c, kind === "auto") || seen.has(kind + c.id)) return bad(c); seen.add(kind + c.id); rows.push({ kind, id: c.id, row: c }); }
  for (const [id, g] of Object.entries(b?.ground && typeof b.ground === "object" ? b.ground : {})) { if (!ID.test(id) || !okGround(g)) return bad({ id }); rows.push({ kind: "ground", id, row: g }); }
  return !rows.length ? { ok: false, error: "empty" } : rows.length > 1000 ? { ok: false, error: "too-many" } : { ok: true, state, rows };
}
