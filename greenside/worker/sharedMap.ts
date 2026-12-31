// P12 round 3 — the ONE path by which a course's hole map is identified, loaded, validated, banked and stamped.
//
// Rules (each has a test in worker/p12r3_integrity_test.mjs):
//  1. Identity is the catalog's answer. Once a course identity is resolved, the canonical name, coordinate, physical
//     hole count, layout, scorecard and scorecard revision ALL come from the catalog (/courseident, /getmap). The
//     request's name, coordinate, hole count and card are not read again. A request value can only steer a private,
//     unbanked, per-response map for a course the catalog does not know.
//  2. Unknown is not passed. A map is banked (shared with every golfer) only when the catalog itself confirms that the
//     geometry positively fits the course's AUTHORITATIVE scorecard (association "ok"). The catalog repeats the check
//     beside the scorecard in /savemap, so nothing here — and no other caller — can bank around it.
//  3. Fail closed. If the catalog cannot be reached, answers with an error, or answers with something malformed, there
//     is no identity and no card: the golfer may still get a live map for that response (marked "unchecked"), and
//     nothing is banked, adopted or called validated.
//  4. A read does not write. An earlier (name- or coordinate-keyed) map found for a course is judged for that response
//     like a fresh build; it enters the course's id key only by an explicit validated adoption (audited) or an
//     administrator's assignment.
//  5. A verified map keeps its geometry and audit trail whatever the scorecard says; the holes the authoritative
//     scorecard contradicts are flagged and their guidance withheld until an administrator resolves them for exactly
//     this scorecard revision and geometry.
//
// Dependencies are injected (catalog fetch, live geometry source) so the fail-closed behaviour is testable with a
// catalog that fails in every way a real one can.
import { assocReport, assocSummary, identityFor, guidanceWithheld, withheldWhy, adminTied, adminAccepted, adminPublished, wholeCourseMap, holesToHold, geoStateOf, geoSigOf, structuralEvidence, structSummary, structuralHolds, ASSOC_ENGINE, type CardHole } from "../src/lib/holeAssoc";
import { idMapKey, validCourseId, validLayout, type MapIdent } from "../src/lib/courseMapIdentity";
import { mapScope, legacyMapKey, scopedMapKey } from "../src/lib/teeAssoc";
import { SHAPES, withholdShapes } from "../src/lib/holeShapes";

/** A catalog-confirmed identity with everything a shared map is built from. */
/** An administrator's assignment of a catalog nine ("" = the whole course) to one OpenStreetMap loop of the ground. */
export type LoopLink = { nine: string; loop: string; start: [number, number] | null };
export type IdentAt = MapIdent & { at?: [number, number] | null; sandbox?: boolean; auth?: boolean; name?: string | null; holes?: number; cardRev?: string | null; loops?: LoopLink[] | null; /** the course as it is today (courseToday.ts), for the golfer's map */ today?: any; /** QA4 — the catalog's identity key (name + a coordinate that was not derived from the name), or null */ idKey?: string | null };
export type CatalogFetch = (path: string, init?: RequestInit) => Promise<Response>;
export type MapDeps = {
  cat: CatalogFetch;
  /** live geometry for a point (the OSM pipeline); the Response body is the hole-map JSON */
  live: (lat: number, lng: number, wantHoles: number, courseName: string | null, card: CardHole[] | null, layout?: string | null, loops?: LoopLink[] | null, identNs?: string | null) => Promise<Response>;
  /** number unnumbered mapped holes from a card (forced assignments only); returns how many were numbered */
  number?: (map: any, card: { num: number; par: number | null | undefined; yards: number | null | undefined }[]) => number;
  metric?: (map: any, type?: string) => void;
};
const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("do-timeout")), ms))]);
/** A catalog JSON answer, or null for anything that is not a 2xx JSON object (5xx, timeout, HTML, a bare string...). */
async function catJson(cat: CatalogFetch, path: string, init?: RequestInit, ms = 3000): Promise<any | null> {
  try {
    const r = await withTimeout(cat(path, init), ms);
    if (!r || !r.ok) return null;
    const j = await r.json();
    return j && typeof j === "object" && !Array.isArray(j) ? j : null;
  } catch { return null; }
}
/** P12R3 — how long a hole-map request waits for the catalog to say which course this is. A catalog that does not
 *  answer in this time is treated exactly like one that answered with an error: no identity, nothing banked, and the
 *  test course's own gate falls back to refusing by name / ground (fail closed, quickly). */
export const IDENT_TIMEOUT_MS = 2000;
const validCardRows = (c: any): c is CardHole[] => Array.isArray(c) && c.length >= 3 && c.every((h) => h && Number.isInteger(Number(h.num)) && Number(h.num) >= 1);

/** Saved-map keys. With an identity the key is the immutable "cid:<id>[/n:..]"; the name / coordinate keys are only
 *  places an earlier map may be found. */
export function mapKeysFor(lat: number, lng: number, courseName: string | null | undefined, wantHoles: number, adopt = true, ident: MapIdent | null = null) {
  const legacy = legacyMapKey(lat, lng), nameKey = scopedMapKey(lat, lng, courseName), scope = mapScope(courseName);
  const key = ident ? idMapKey(ident) : nameKey;
  const q = key === legacy ? `key=${encodeURIComponent(key)}` : `key=${encodeURIComponent(key)}&legacy=${encodeURIComponent(legacy)}${scope ? `&scope=${encodeURIComponent(scope)}` : ""}${ident && nameKey !== legacy ? `&namekey=${encodeURIComponent(nameKey)}` : ""}&course=${encodeURIComponent(String(courseName ?? ""))}&holes=${wantHoles || 0}${adopt ? "" : "&adopt=0"}`;
  const body = key === legacy ? {} : { legacy, scope, ...(ident && nameKey !== legacy ? { nameKey } : {}), courseName, mapCourse: courseName ?? null, wantHoles: wantHoles || 0 };
  return { key, legacy, nameKey, scope, q, body, ident };
}
/** The keys for a request: canonical (the catalog's coordinate, name and hole count) whenever an identity exists. */
export function keysForRequest(ident: IdentAt | null, lat: number, lng: number, course: string | null | undefined, wantHoles: number) {
  if (!ident) return mapKeysFor(lat, lng, course, wantHoles, false, null);
  const at = ident.at || [lat, lng];
  return mapKeysFor(at[0], at[1], ident.name ?? null, ident.holes || 0, false, ident);
}

/** Resolve a claimed course identity through the catalog. null = no identity (unknown course, a claim the catalog
 *  refuses, or a catalog that did not give a well-formed answer). The identity never echoes a request value. */
export async function resolveIdent(cat: CatalogFetch, lat: number, lng: number, courseId: unknown, layout: unknown, courseName?: string | null, timeoutMs: number = IDENT_TIMEOUT_MS): Promise<IdentAt | null> {
  const shape = (d: any, lay: string | null): IdentAt | null => {
    // An answer that does not say (as a boolean) whether this is the test course is no identity: sandbox decisions fail closed.
    if (!d || d.ok !== true || !validCourseId(d.cid) || typeof d.name !== "string" || typeof d.sandbox !== "boolean") return null;
    const num = (v: any) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
    const la = num(d.lat), ln = num(d.lng);
    const at: [number, number] | null = la != null && ln != null && Math.abs(la) <= 90 && Math.abs(ln) <= 180 ? [la, ln] : null;
    const holes = Number.isInteger(Number(d.holes)) && Number(d.holes) >= 0 && Number(d.holes) <= 54 ? Number(d.holes) : 0;
    // the stored nine -> loop assignments: taken only when well-formed for every nine being played (else none)
    const wantN = lay ? lay.slice(2).split("+") : [""];
    const ll: LoopLink[] = (Array.isArray(d.loops) ? d.loops : []).filter((x: any) => x && typeof x.nine === "string" && typeof x.loop === "string" && x.loop && x.loop.length <= 60).map((x: any) => ({ nine: x.nine, loop: x.loop, start: Array.isArray(x.start) && num(x.start[0]) != null && num(x.start[1]) != null ? [Number(x.start[0]), Number(x.start[1])] as [number, number] : null }));
    const loops = ll.length === wantN.length && wantN.every((n) => ll.some((x) => x.nine === n)) ? ll : null;
    return { cid: d.cid, layout: lay, at, sandbox: d.sandbox === true, auth: d.auth === true, name: d.name, holes, cardRev: typeof d.cardRev === "string" ? d.cardRev : null, loops, idKey: typeof d.idKey === "string" && d.idKey.length <= 200 ? d.idKey : null, today: d.today && Array.isArray(d.today.marks) ? d.today : null };
  };
  if (!validCourseId(courseId)) {
    // No id (older round, typed name): the catalog may still resolve it when the name is unambiguous at this facility.
    if (!courseName || (layout != null && layout !== "")) return null;
    return shape(await catJson(cat, `courseident?name=${encodeURIComponent(courseName)}&lat=${lat}&lng=${lng}`, undefined, timeoutMs), null);
  }
  const lay = layout == null || layout === "" ? null : (validLayout(layout) ? (layout as string) : undefined);
  if (lay === undefined) return null;
  return shape(await catJson(cat, `courseident?cid=${encodeURIComponent(courseId as string)}&lat=${lat}&lng=${lng}${lay ? `&layout=${encodeURIComponent(lay)}` : ""}`, undefined, timeoutMs), lay);
}

export type MapLoad = {
  map: any | null; verified: boolean; prov: string;
  /** the catalog's authoritative scorecard rows, or null (never a request's card) */
  card: CardHole[] | null; cardRev: string | null;
  /** the catalog's integrity verdict for the saved map that is being served (null for a live build) */
  integ: any | null;
  source: "saved" | "earlier" | "live" | "fallback" | "none";
  banked: boolean; adopted: boolean; catalogOk: boolean; scope: string | null; key: string;
  /** Mapping Center: where the catalog's scorecard stands for this identity, and how many review tasks are open for it
   *  (null = the catalog did not say). Only ever set with a catalog identity. */
  cardState: "authoritative" | "not-authoritative" | "absent" | "layout" | null; tasks: number | null;
  /** QA4 — the catalog identity key this load was made for (see holeAssoc identityFor); null = none */
  idKey: string | null;
  /** the stored automatic map was built by older shape rules: build it again after the answer (at most once a day for a course; for `key`) */
  renew?: { key: string; run: () => Promise<boolean> };
};

/** Load the map for a request. Everything shared is decided from catalog answers only. */
export async function loadCourseMap(deps: MapDeps, q: { lat: number; lng: number; wantHoles: number; course: string | null; ident: IdentAt | null; layoutHint?: string | null }): Promise<MapLoad> {
  const ident = q.ident;
  // P12R3: a selection of nines IS validated and may be banked under its layout key, but only when the catalog holds an
  // administrator's nine -> loop assignment for each of its nines (the catalog then answers with the layout's card and
  // repeats the check in /savemap). Without the assignments a layout is served "unchecked" and never banked, as before.
  // Which nines (OSM loops) a live build selects: the layout of the catalog-confirmed identity. A layout the request
  // names without such an identity only steers that one private, never-banked answer (no identity = nothing is banked).
  const loopLayout = ident ? (ident.layout || null) : (typeof q.layoutHint === "string" && validLayout(q.layoutHint) ? q.layoutHint : null);
  const at: [number, number] = ident && ident.at ? ident.at : [q.lat, q.lng];
  const name = ident ? (ident.name ?? null) : q.course;
  const want = ident ? (ident.holes || 0) : q.wantHoles;
  const mk = keysForRequest(ident, q.lat, q.lng, q.course, q.wantHoles);
  // P13 — the catalog's own scorecard judges the map whoever entered it: what ties the two is the ground (measured
  // distances, or name + place), not the card's provenance. A record with no recorded source used to count as "no
  // scorecard", so a whole correct map was withheld and never saved (Western Lakes). The catalog still decides in /savemap.
  const bankable = !!(ident && ident.at && !ident.sandbox);
  const out: MapLoad = { map: null, verified: false, prov: "osm", card: null, cardRev: null, integ: null, source: "none", banked: false, adopted: false, catalogOk: true, scope: mk.scope, key: mk.key, cardState: null, tasks: null, idKey: ident && !ident.layout && typeof ident.idKey === "string" ? ident.idKey : null };

  let sm: any = await catJson(deps.cat, `getmap?${mk.q}`);
  if (!sm || typeof sm.found !== "boolean") { sm = null; out.catalogOk = false; }
  const readCard = (s: any) => { const c = ident && s ? s.card : null; out.card = validCardRows(c) && (s.cardState === "authoritative" || s.cardState === "not-authoritative") ? c : null; out.cardRev = ident && s && typeof s.cardRev === "string" ? s.cardRev : null;
    out.cardState = ident && s && ["authoritative", "not-authoritative", "absent", "layout"].includes(s.cardState) ? s.cardState : null; out.tasks = ident && s && Number.isInteger(s.mc) ? s.mc : null; };
  readCard(sm);

  // Does a live build positively fit this course, so that it may be stored for everyone? (/savemap asks the same again, beside the scorecard)
  const fits = (m: any): boolean => bankable && out.catalogOk && !m.ambiguous && !m.partial && (out.card ? assocReport(m.holes, out.card, { numberedFromCard: !!(m.numbering && m.numbering.by === "card"), identity: identityFor(m, out.idKey) }).validated === true : wholeCourseMap(m, identityFor(m, out.idKey)));
  const build = async (): Promise<any> => { let m: any = null; try { m = await (await deps.live(at[0], at[1], want, name, out.card, loopLayout, ident ? ident.loops || null : null, ident ? idMapKey(ident) : null)).json(); } catch { return null; }
    // Unnumbered OSM holes may be numbered for everyone only from the catalog's card.
    if (m && m.available && Array.isArray(m.holes) && out.card && deps.number && m.holes.some((h: any) => !Number.isFinite(h?.ref))) { try { deps.number(m, out.card.map((c) => ({ num: c.num, par: c.par, yards: c.yardsMax ?? c.yards ?? c.yardsMin }))); } catch { /* */ } } return m; };
  // Every save says which stored version it was built against (0 = none); the catalog refuses it when that is no longer the one there (`moved`).
  const at0 = (s: any) => (s && s.found === true && !s.unadopted ? Number(s.version) || 1 : 0); const seen = at0(sm); let moved = false;
  const save = async (m: any, more: any = {}): Promise<boolean> => { const sv = await catJson(deps.cat, "savemap", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ coordkey: mk.key, name: "osm", map: m, cardRev: out.cardRev, by: "system", expect: seen, ...more }) }); if (sv && (sv.skipped === "changed" || sv.skipped === "person-made" || sv.prevVerified === true)) moved = true; return !!(sv && sv.ok === true); };
  let renew = false; // a stored automatic map from before lakes and rivers were joined up
  let fallback: any = null, fbInteg: any = null;
  const take = (s: any, source: MapLoad["source"]) => { out.map = s.map; out.verified = source === "saved" && s.verified === true; out.prov = s.provenance || (s.name && s.name !== "osm" ? "crowd" : "osm"); out.integ = s.integrity || null; out.source = source; };
  if (sm && sm.found && sm.map && sm.map.available && Array.isArray(sm.map.holes)) {
    if (ident && sm.unadopted) {
      // An earlier map stored under a name / coordinate key: judged like a fresh build. Only an explicit, validated
      // adoption (the catalog re-checks and audits it) makes it this course's shared map.
      if (bankable && sm.integrity && sm.integrity.validated === true) {
        const ad = await catJson(deps.cat, "adoptmap", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: mk.key, legacy: mk.legacy, nameKey: mk.nameKey !== mk.legacy ? mk.nameKey : null, wantHoles: want, by: "system" }) });
        const again = ad && ad.ok === true ? await catJson(deps.cat, `getmap?${mk.q}`) : null;
        if (again && again.found === true && !again.unadopted && again.map && again.map.available) { out.adopted = true; readCard(again); take(again, "saved"); }
      }
      if (!out.map) {
        const auto = (sm.name || "osm") === "osm" && sm.provenance !== "admin";
        if (out.card && auto && !(sm.integrity && sm.integrity.validated === true)) { fallback = sm; fbInteg = sm.integrity || null; } // re-derive with the card in hand
        else take(sm, "earlier"); // served for this response as unverified geometry; never copied
      }
    } else if (ident) {
      const auto = (sm.name || "osm") === "osm" && sm.verified !== true && sm.provenance !== "admin"; // (P13: an administrator's edit is never an automatic map)
      // A saved automatic map is reused only while it is positively validated against the CURRENT scorecard revision.
      if (out.card && auto && !(sm.integrity && sm.integrity.validated === true)) { fallback = sm; fbInteg = sm.integrity || null; }
      else {
        take(sm, "saved"); if (auto && (sm.provenance || "osm") === "osm" && !(Number(sm.map.shapes) >= SHAPES)) renew = true;
        // The stored stamp was made for another scorecard revision / geometry / engine: it was judged again for this
        // answer; renew the stamp so the record says what it now stands on.
        if (sm.integrity && sm.integrity.stamp !== "current" && out.catalogOk) await catJson(deps.cat, "revalidate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: mk.key }) });
      }
    } else take(sm, "saved"); // a course the catalog does not know: an earlier map under the request's own key (read only)
  }

  if (!out.map) {
    const lm: any = await build();
    if (deps.metric) deps.metric(lm);
    if (lm && lm.available && Array.isArray(lm.holes)) {
      out.map = lm; out.source = "live"; out.verified = false; out.prov = "osm"; out.integ = null;
      if (fits(lm)) out.banked = await save(lm); // (a map numbered from this card is never validated by it: not banked)
      // Somebody stored a map for this course while this one was being built: that one is the course's map, also for this golfer.
      if (moved) { const s = await catJson(deps.cat, `getmap?${mk.q}`); if (s && s.found === true && !s.unadopted && s.map && s.map.available && Array.isArray(s.map.holes) && (s.verified === true || s.provenance === "admin" || !s.card || s.integrity?.validated === true)) { readCard(s); take(s, "saved"); } }
    } else if (fallback) { take(fallback, fallback.unadopted ? "earlier" : "fallback"); out.integ = fbInteg; out.source = "fallback"; }
    else out.map = lm;
  }
  // The golfer has the stored map at once (a shape in doubt is held back below). The caller builds it again AFTER the answer, once: a build that fits this
  // course as surely as the stored one did takes its place, and the earlier map stays restorable. A verified, edited or pinned map is never touched.
  if (renew && bankable && out.catalogOk) out.renew = { key: mk.key, run: async () => { const m = await build(); return !!(m && m.available && Array.isArray(m.holes) && Number(m.shapes) >= SHAPES && fits(m)) && await save(m, { mend: true }); } };
  return out;
}

/** Stamp the association verdict on a hole-map response.
 *  - `card` + authCard: the catalog's authoritative scorecard. Without it nothing is called plausible or validated.
 *  - a card the client sent (authCard false) only protects that client: a clear mismatch withholds, single holes are
 *    held; the state stays "unchecked".
 *  - WCA: guidance is shown only from a map a person verified or the card POSITIVELY validates (AssocReport.validated:
 *    the card's yardages are the playing distances measured on this map; par agreement alone never is). Anything short of that (not rejected but
 *    not proven, numbers taken from the card, an ambiguous build, no card at all) answers `guidance: "withheld"` with
 *    `guidanceWhy` ("unvalidated" | "mismatch" | "ambiguous"). The geometry itself is still in the answer for a caller
 *    that draws it (a mapping workspace, a display); no distance may be read from it. Scoring never depends on it.
 *  - unverified map: a hole that fails its card row, or whose number is mapped twice, is held.
 *  - VERIFIED map: geometry untouched; the holes the authoritative scorecard contradicts are listed in `conflict` and
 *    their guidance withheld (`holdHoles`) unless an administrator resolved them for exactly this scorecard revision
 *    and geometry (`resolvedHoles`, from the catalog). */
export function stampAssoc(map: any, card: CardHole[] | null, verified: boolean, opt: { authCard?: boolean; integ?: any; cardRev?: string | null; banked?: boolean; idKey?: string | null; /** the mapping workspace: every shape as it is stored, for the person who corrects it */ asDrawn?: boolean } = {}) {
  if (!map || !map.available || !Array.isArray(map.holes)) return;
  // A shape no golf hole can have (src/lib/holeShapes.ts) is not drawn and not used for advice, on every map from every source, verified ones too. Only
  // this answer changes: what is stored stays as it is, and the Mapping Center asks a person to look (mapIssues, `shape-doubt`).
  if (!opt.asDrawn) withholdShapes(map);
  for (const k of ["assoc", "guidance", "guidanceWhy", "guidanceEngine", "trusted", "holdHoles", "geoState", "conflict", "resolvedHoles", "validation"]) delete map[k];
  if (verified) map.trusted = true; // a person verified this geometry: devices keep it without re-deriving
  // Structural evidence (numbering, routing continuity, containment, missing tee/green), card or no card. A report,
  // except the two findings with positive evidence (structuralHolds: a hole measured well outside the boundary, a hole
  // routing shows reversed with no mapped green fixing its direction): on an UNVERIFIED map those holes are held, with
  // or without a scorecard. A verified map is never altered by structure (a person checked it).
  let sHold: number[] = [];
  try { const se = structuralEvidence(map); map.struct = structSummary(se); if (!verified) sHold = structuralHolds(se).map((x) => x.num); } catch { delete map.struct; }
  const authCard = !!opt.authCard && !!card;
  const amb = !verified && map.ambiguous ? map.ambiguous : null;
  const ident = !verified && identityFor(map, opt.idKey); // which ground this is, on evidence that is not the scorecard
  const whole = !verified && !amb && wholeCourseMap(map, ident);
  if (!card || (verified && !authCard)) { map.geoState = verified ? "verified" : amb ? "conflicting" : whole ? "plausible" : "unchecked"; if (!verified && !whole) { map.guidance = "withheld"; map.guidanceWhy = amb ? "ambiguous" : "unvalidated"; } else map.guidanceEngine = ASSOC_ENGINE; if (sHold.length) map.holdHoles = sHold; return; }
  // QA4 — identity evidence counts only for the catalog's own authoritative card and the catalog identity the map was built for
  const rep = assocReport(map.holes, card, { numberedFromCard: !verified && !!(map.numbering && map.numbering.by === "card"), identity: ident }); map.assoc = assocSummary(rep);
  if (!authCard) (map.assoc as any).private = true;
  // (an administrator's own nine-to-loop assignment ties the course to these holes: shown unless the card contradicts it)
  // P13 — and a map an administrator edited and published is what golfers get: when it disagrees with the scorecard the
  // administrator was told and published it anyway (adminAccepted, for that scorecard revision). A golfer's own card
  // never withholds it.
  const accepted = !verified && (adminAccepted(map, opt.cardRev) || (!authCard && adminPublished(map)));
  const tied = (authCard && adminTied(map) && rep.status !== "mismatch") || (!authCard && adminTied(map)) || accepted;
  if (guidanceWithheld(rep, verified) && !tied) { map.guidance = "withheld"; map.guidanceWhy = withheldWhy(rep); }
  // GAP1(c) — loops that routing could not separate, where the card was asked and did NOT settle the choice on a decisive
  // margin (map.numbering.by "withheld"): the first-of-each-number set may fit the card and still not be this course's
  // holes (another choice fits nearly as well), so its guidance is withheld even when the fit itself is "ok".
  if (amb && (rep.status !== "ok" || (map.numbering && map.numbering.by === "withheld"))) { map.guidance = "withheld"; map.guidanceWhy = "ambiguous"; }
  const bad = [...new Set([...holesToHold(rep), ...(amb ? amb.dup : []), ...sHold])].map(Number).sort((x, y) => x - y);
  if (verified || adminPublished(map)) {
    const res = (Array.isArray(opt.integ?.resolved) ? opt.integ.resolved.map(Number) : []).filter((h: number) => bad.includes(h));
    const hold = bad.filter((h) => !res.includes(h));
    if (bad.length) map.conflict = bad;
    if (res.length) map.resolvedHoles = res;
    if (hold.length) map.holdHoles = hold;
  } else if (bad.length) map.holdHoles = bad;
  if (map.guidance !== "withheld") map.guidanceEngine = ASSOC_ENGINE; // the rule set this answer's guidance was allowed under (a copy kept on a device is shown only while it matches)
  map.geoState = amb && rep.status !== "ok" ? "conflicting" : authCard ? geoStateOf(rep, verified) : rep.status === "mismatch" ? "conflicting" : "unchecked";
  if (authCard) map.validation = { cardRev: opt.cardRev ?? opt.integ?.cardRev ?? null, geoSig: geoSigOf(map.holes), engine: ASSOC_ENGINE, status: rep.status, validated: rep.validated === true, stamp: opt.integ?.stamp ?? null, banked: opt.banked ?? null };
}
