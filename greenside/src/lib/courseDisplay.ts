// DISPLAY-B — the course a club's displays draw, and how a display is laid out.
// The course is permanent: it is asked for by the club (never through a round) and stays on screen whether or not
// anybody is playing. Live groups are an overlay read separately (fetchDisplay). See worker/displayCourse.ts.
import { useEffect, useRef, useState } from "react";
import { authHeaders } from "./account";

export type LL = [number, number];
export type DisplayHole = { n: number; par: number | null; line: LL[]; tee: LL | null; green: LL | null; greenPoly: LL[]; fairways: LL[][]; tees: LL[][]; bunkers: LL[][]; water: LL[][]; /** large water: each its outline, then its islands */ lakes?: LL[][][] };
export type CourseMapState = "mapped" | "checking" | "unmapped" | "unavailable" | "unset";
export type CourseDisplay = {
  ok: boolean; state: CourseMapState; canSet?: boolean;
  /** `id` names this course on a display ("<catalog id>" or "<catalog id>/n:<nine>+<nine>"); `layout` = "Red + White" for composed nines */
  course: { name: string; holes?: number; test: boolean; auto?: boolean; id?: string; layout?: string } | null;
  /** GAP3 — sent only when the club lists more than one course / layout for its displays */
  courses?: { id: string; name: string; layout: string | null }[];
  map: { holes: DisplayHole[]; held: number[]; missing: number[]; bounds: [number, number, number, number] | null } | null;
  held?: number[];
};

const cq = (c?: string | null) => (c ? `?c=${encodeURIComponent(c)}` : "");
export async function fetchCourseDisplay(orgId: string, key?: string, c?: string | null): Promise<{ ok: boolean; status: number; data?: CourseDisplay }> {
  try {
    const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/course-map${cq(c)}`, { headers: key ? { "x-tv-key": key } : authHeaders(), cache: "no-store" });
    const d: any = await r.json().catch(() => null);
    return r.ok && d && d.ok ? { ok: true, status: r.status, data: d } : { ok: false, status: r.status };
  } catch { return { ok: false, status: 0 }; }
}
/** The live overlay: the public pace payload plus `groups` (out now) and `markers` (tracking numbers drawn on the map). */
export async function fetchDisplay(orgId: string, key?: string, c?: string | null): Promise<{ ok: boolean; data?: any; status?: number }> {
  try {
    const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/display${cq(c)}`, { headers: key ? { "x-tv-key": key } : authHeaders(), cache: "no-store" });
    const d: any = await r.json().catch(() => ({}));
    return r.ok && d.ok ? { ok: true, data: d } : { ok: false, status: r.status };
  } catch { return { ok: false, status: 0 }; }
}
export async function setDisplayCourse(orgId: string, body: { courseId: string; layout?: string | null; add?: boolean } | { action: "clear" } | { action: "remove"; courseId: string; layout?: string | null }): Promise<{ ok: boolean; error?: string; displayCourse?: any }> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/display-course`, { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify(body) }); const d: any = await r.json().catch(() => ({})); return { ...d, ok: !!d.ok, error: d.ok ? undefined : (r.status === 403 ? "Only pro-shop staff and above can choose the course." : typeof d.error === "string" && / /.test(d.error) ? d.error : "Couldn't save the course. Try again.") }; }
  catch { return { ok: false, error: "Couldn't reach the server." }; }
}

// ---- layout ----
export type TvLayout = "map" | "left" | "right" | "board";
export const TV_LAYOUTS: { id: TvLayout; label: string; hint: string }[] = [
  { id: "map", label: "Full-screen course map", hint: "The course and live groups only" },
  { id: "left", label: "Map with leaderboard on the left", hint: "Leaderboard and pace list beside the course" },
  { id: "right", label: "Map with leaderboard on the right", hint: "Course first, leaderboard and pace list beside it" },
  { id: "board", label: "Leaderboard only", hint: "Leaderboard and pace list, no map" },
];
export const DEFAULT_LAYOUT: TvLayout = "right";
export const isLayout = (x: unknown): x is TvLayout => x === "map" || x === "left" || x === "right" || x === "board";
const lkey = (orgId: string) => `gs:tvlayout:${orgId}`;
/** This device's remembered layout for a club's display (null = never chosen here). */
export function storedLayout(orgId: string): TvLayout | null { try { const v = localStorage.getItem(lkey(orgId)); return isLayout(v) ? v : null; } catch { return null; } }
export function rememberLayout(orgId: string, l: TvLayout) { try { localStorage.setItem(lkey(orgId), l); } catch { /* private mode: the link's own layout still applies */ } }
/** #/tv/<org>/<key>[?v=<layout>] — the layout travels in the fragment, beside the key (never sent to a server). */
/** GAP3 — which of the club's listed courses a display shows ("<catalog id>[/n:<nine>+<nine>]"); never free text. */
export const isCourseKey = (x: unknown): x is string => typeof x === "string" && /^c_[A-Za-z0-9-]{4,40}(\/n:[a-z0-9]{1,16}(\+[a-z0-9]{1,16}){0,3})?$/.test(x);
const ckey = (orgId: string) => `gs:tvcourse:${orgId}`;
export function storedCourse(orgId: string): string | null { try { const v = localStorage.getItem(ckey(orgId)); return isCourseKey(v) ? v : null; } catch { return null; } }
export function rememberCourse(orgId: string, c: string | null) { try { if (c) localStorage.setItem(ckey(orgId), c); else localStorage.removeItem(ckey(orgId)); } catch { /* the link's own course still applies */ } }
export function parseTvHash(hash: string): { orgId: string; key: string; layout: TvLayout | null; course: string | null } {
  const m = hash.match(/^#\/tv\/([A-Za-z0-9_-]+)\/([A-Za-z0-9]+)(?:\?(.*))?$/);
  const q = m?.[3] ? new URLSearchParams(m[3]) : null;
  const v = q ? q.get("v") : null, c = q ? q.get("c") : null;
  return { orgId: m?.[1] || "", key: m?.[2] || "", layout: isLayout(v) ? v : null, course: isCourseKey(c) ? c : null };
}
export const tvLink = (origin: string, orgId: string, key: string, layout: TvLayout | null, course?: string | null) => {
  const q = [layout && layout !== DEFAULT_LAYOUT ? `v=${layout}` : "", course && isCourseKey(course) ? `c=${encodeURIComponent(course)}` : ""].filter(Boolean).join("&");
  return `${origin}#/tv/${orgId}/${key}${q ? `?${q}` : ""}`;
};

// ---- the course, held independently of live activity ----
const REFRESH_MS = 10 * 60000, RETRY_MS = 60000;
/** Loads the club's course once and keeps it. A failed refresh never clears a course that is already drawn. */
export function useCourseDisplay(orgId: string, key?: string, enabled = true, c?: string | null): { data: CourseDisplay | null; status: number; reload: () => void } {
  const [data, setData] = useState<CourseDisplay | null>(null);
  const [status, setStatus] = useState(0);
  const [tick, setTick] = useState(0);
  const cur = useRef<CourseDisplay | null>(null);
  useEffect(() => {
    cur.current = null; setData(null); setStatus(0);
    if (!orgId || !enabled) return;
    let live = true, t: any = null;
    const load = async () => {
      if (!live) return;
      if (document.visibilityState !== "hidden") {
        const r = await fetchCourseDisplay(orgId, key, c);
        if (!live) return;
        setStatus(r.status);
        if (r.ok && r.data) { cur.current = r.data; setData(r.data); }
        else if (r.status === 403 || r.status === 401) { cur.current = null; setData(null); } // access ended: nothing is kept
      }
      t = setTimeout(load, cur.current && cur.current.state === "mapped" ? REFRESH_MS : RETRY_MS);
    };
    void load();
    const onVis = () => { if (document.visibilityState !== "hidden") { clearTimeout(t); void load(); } };
    document.addEventListener("visibilitychange", onVis);
    return () => { live = false; clearTimeout(t); document.removeEventListener("visibilitychange", onVis); };
  }, [orgId, key, enabled, tick, c]);
  return { data, status, reload: () => setTick((x) => x + 1) };
}
