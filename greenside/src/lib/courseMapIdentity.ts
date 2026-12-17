// WS-CID — stable physical course/layout identity for saved hole maps. Pure, shared by the worker (hole-map routes,
// CourseCatalog DO) and the client (hole view, offline cache). Unit-tested in worker/cid_map_identity_test.mjs.
//
// WHY. WS-G scoped saved maps by a normalized course NAME truncated to 48 characters ("lat,lng|scope"). A name is
// not an identity: two layouts with the same name at one facility (or two catalog rows of the same name) produced
// identical keys, a rename changed the key, and two long names that share their first 48 normalized characters
// collided. The key is now the IMMUTABLE catalog course id plus, for composed nines at a 27/36-hole facility, the
// nines played in order (hole numbers are play order there, so Red+White and Red+Blue are different maps):
//
//   cid:<catalogId>                    the course's own hole numbering (18 / front 9 / back 9 / a 9-hole course)
//   cid:<catalogId>/n:<nine>+<nine>    composed nines, in play order
//
// The key carries no coordinate and no course name, so it does not change when a course is renamed or re-geocoded.
//
// MIGRATION (read old, write new; legacy rows are never modified). When no id-keyed map exists yet, the catalog DO
// may COPY one earlier map into the id key, trying the WS-G name-scoped row first and the coordinate-only row second,
// only when `idAdoptable` says the earlier map can belong to this course and to no other (see below). Verified maps
// keep their verified flag (and so their write protection) when copied. Clients without a course id keep exactly
// the WS-G / legacy behaviour.

import { mapScope, legacyAdoptable, sameCourseName } from "./teeAssoc";

export type MapIdent = { cid: string; layout: string | null };

/** A catalog course id ("c_" + 8 hex today; tolerate a slightly wider shape, never free text). */
export const validCourseId = (id: unknown): id is string => typeof id === "string" && /^c_[A-Za-z0-9-]{4,40}$/.test(id);

const normNine = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16);
const LAYOUT_RE = /^n:[a-z0-9]{1,16}(\+[a-z0-9]{1,16}){0,3}$/;
export const validLayout = (l: unknown): l is string => typeof l === "string" && LAYOUT_RE.test(l);

/**
 * The map identity for a played course, or null when it has none (no catalog id, or composed nines whose names
 * are unknown). `layout`/`nines` are the round / Cup snapshot fields (CoursePick.layout / .nines).
 */
export function courseMapIdent(o: { courseId?: unknown; layout?: unknown; nines?: unknown } | null | undefined): MapIdent | null {
  if (!o || !validCourseId(o.courseId)) return null;
  const nines = Array.isArray(o.nines) ? o.nines.map(normNine) : [];
  // Composed nines: the explicit "nines" layout, or a single named nine of a multi-nine facility ("9" + nines).
  const composed = o.layout === "nines" || (nines.length > 0 && o.layout !== "18" && o.layout !== "front9" && o.layout !== "back9");
  if (composed) {
    if (!nines.length || nines.length > 4 || nines.some((n) => !n)) return null; // composed but unidentifiable
    return { cid: o.courseId, layout: "n:" + nines.join("+") };
  }
  return { cid: o.courseId, layout: null };
}

/** Saved-map key for an identity. */
export const idMapKey = (id: MapIdent) => `cid:${id.cid}${id.layout ? "/" + id.layout : ""}`;
export const isIdKey = (k: unknown) => typeof k === "string" && k.startsWith("cid:");
/** Client offline-cache key ("gs:holemap:cid:<id>[/layout]:<holes>"). */
export const idCacheKey = (id: MapIdent, n: number) => `gs:holemap:${idMapKey(id)}:${n}`;

/**
 * May an earlier (name-scoped or coordinate-only) saved map be copied into this course's id key?
 * Conservative — the earlier map must belong to THIS course and could not belong to any other:
 *   - stamped for another course id, or already copied into another id key        -> no
 *   - composed nines: only a map stamped with exactly these nines                  -> otherwise no
 *   - a whole-course key never takes a map stamped for composed nines              -> no
 *   - more holes than this layout could use                                        -> no
 *   - name-scoped source: another catalog course at this facility has the same normalized name -> ambiguous, no
 *   - coordinate source: the WS-G name/boundary/claim checks must pass; when other catalog courses share the
 *     facility, the map must name this course (its hand-mapped name or OSM boundary name) and no other   -> else no
 * A map already stamped with this course id is adopted whatever its source (it was written for this course).
 */
export function idAdoptable(o: {
  ident: MapIdent; key: string; selfName: string | null;
  source: "scoped" | "coord"; srcScope?: string | null;
  siblings: string[];                 // names of the OTHER catalog courses at this facility
  claimedBy: string[];                // keys that already copied this source row
  legacyName?: string | null; legacyMapScope?: string | null; legacyOsmName?: string | null;
  legacyCid?: string | null; legacyLayout?: string | null; legacyHoles?: number; wantHoles?: number;
}): { ok: boolean; reason: string } {
  if (o.legacyCid && o.legacyCid !== o.ident.cid) return { ok: false, reason: "stamped for another course id" };
  const other = o.claimedBy.filter((k) => k && k !== o.key && (isIdKey(k) || o.source === "coord"));
  // A coordinate row copied by a WS-G name-scoped key of THIS course's name is not a competing claim.
  const selfScope = mapScope(o.selfName);
  const competing = other.filter((k) => isIdKey(k) || (k.split("|")[1] || "") !== selfScope);
  if (competing.length) return { ok: false, reason: `already assigned to ${competing[0]}` };
  if (o.ident.layout) {
    if (o.legacyLayout !== o.ident.layout) return { ok: false, reason: "earlier map does not record which nines it covers" };
  } else if (o.legacyLayout) return { ok: false, reason: "earlier map is for composed nines" };
  const lh = Number(o.legacyHoles) || 0, wh = Number(o.wantHoles) || 0;
  if (wh && lh > wh && !(wh === 9 && lh <= 18)) return { ok: false, reason: `map has ${lh} holes for a ${wh}-hole layout` };
  if (o.legacyCid === o.ident.cid) return { ok: true, reason: "stamped for this course" };
  if (o.source === "scoped") {
    const sc = o.srcScope || null;
    if (!sc) return { ok: false, reason: "no name scope" };
    if (o.legacyMapScope && o.legacyMapScope !== sc) return { ok: false, reason: "stamped for another name" };
    if (o.siblings.some((n) => mapScope(n) === sc)) return { ok: false, reason: "ambiguous: another course at this facility has the same name" };
    return { ok: true, reason: "ok" };
  }
  // coordinate-only source
  if (selfScope) {
    const w = legacyAdoptable({ scope: selfScope, courseName: o.selfName, legacyName: o.legacyName, legacyMapScope: o.legacyMapScope, legacyOsmName: o.legacyOsmName, legacyHoles: o.legacyHoles, wantHoles: o.wantHoles, claimedBy: [] });
    if (!w.ok) return w;
  }
  if (o.siblings.length) {
    const named = mapScope(o.legacyName) ? o.legacyName : (o.legacyOsmName || null);
    if (!named) return { ok: false, reason: "unidentified earlier map at a facility with several courses" };
    if (!o.selfName || !(mapScope(named) === selfScope || sameCourseName(named, o.selfName))) return { ok: false, reason: "earlier map names another course" };
    if (o.siblings.some((n) => mapScope(n) === mapScope(named) || sameCourseName(named, n))) return { ok: false, reason: "ambiguous: the earlier map's name fits another course here" };
  }
  return { ok: true, reason: "ok" };
}

/** Is a cached / served map usable for this identity? (client offline fallback). */
export function mapFitsIdent(map: any, id: MapIdent | null, scope: string | null): boolean {
  if (!map || !map.available) return false;
  if (id) {
    if (map.cid && map.cid !== id.cid) return false;
    if ((map.layout || null) !== (id.layout || null) && (map.layout || id.layout)) return false;
    if (!map.cid && id.layout) return false; // composed nines: only a map written for these nines
  }
  if (scope && map.scope && map.scope !== scope) return false;
  return true;
}

// LGCID — admin map assignment (course QA "Assign an earlier map"). The layouts a catalog course can be mapped as:
// its own numbering, plus every ordered pair of its named nines (27/36-hole facilities).
export function courseLayouts(holes: { nine?: unknown }[] | null | undefined): { layout: string | null; label: string }[] {
  const names: string[] = [];
  for (const h of holes || []) { const raw = String(h?.nine ?? "").trim(); if (raw && !names.some((n) => normNine(n) === normNine(raw))) names.push(raw); }
  const out: { layout: string | null; label: string }[] = [{ layout: null, label: "whole course" }];
  if (names.length >= 2) for (const a of names) for (const b of names) if (a !== b) out.push({ layout: `n:${normNine(a)}+${normNine(b)}`, label: `${a} + ${b} nines` });
  return out;
}
/** The exact sentence an admin types (or selects) to confirm the identity of an assigned map. */
export const claimConfirmText = (courseName: string, layoutLabel: string) => `This map is ${courseName} (${layoutLabel})`;
