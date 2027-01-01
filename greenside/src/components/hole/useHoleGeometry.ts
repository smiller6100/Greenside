// R-SHARED-1 (S3) — ONE hole-geometry lifecycle for every format: fetch the course's hole map (with the
// scorecard so unlabeled OSM holes can be numbered), bounded by a timeout + abort so the client never sits on
// "Loading…", an OFFLINE cache with stable identity (course coords + layout size — same key Round always used,
// so existing caches keep working), progressive two-point mapping (save a hole's tee/green to the shared
// catalog) and per-hole "skip mapping". Extracted from Round.tsx (the reference experience); the Ryder Cup
// previously had a thinner copy with no offline cache and no timeout.
import { noteDiag, forgetDiag } from "../../lib/diag"; // P16
import { useEffect, useMemo, useRef, useState } from "react";
import type { CardHole } from "./types";
import { mapScope } from "../../lib/teeAssoc";
import { assocReport, holesToHold, selectedTeeRows, adminPublished, GUIDANCE_KEPT_SINCE } from "../../lib/holeAssoc"; // P12 §2
import { pinOwner, readPins, writePins } from "../../lib/pinStore"; // P12R3 — own pins are per account
import { authHeaders } from "../../lib/account"; // P12R §3 — the test course's map is for eligible accounts only
import { withholdShapes } from "../../lib/holeShapes";
import { courseMapIdent, idCacheKey, mapFitsIdent, type MapIdent } from "../../lib/courseMapIdentity";

/** P12R3 (review) — the unit the course's scorecard is RECORDED in, as the server reports it with the hole map (only a
 *  unit an administrator or the provider declared; an inference is never used to relabel a golfer's card). */
export const cardUnitOf = (m: any): "yd" | "m" => (m && m.assoc && m.assoc.private !== true && m.assoc.unitSource === "declared" && m.assoc.unit === "m" ? "m" : "yd");
const M2Y = 1.0936133;
/** A card distance in yards, whatever unit the card is recorded in. */
export const cardYards = (v: number | null | undefined, unit: "yd" | "m"): number | null => (v == null || !(Number(v) > 0) ? (v ?? null) : unit === "m" ? Math.round(Number(v) * M2Y) : Number(v));
/** P12R3 (review 3) — is the round on a SELECTION of a course (composed nines, or one half of an 18)? Only then is this
 *  device's whole-card check skipped: the card is not the whole map's. A whole course records its layout too ("18", or
 *  "9" for a nine-hole course), so "a layout is set" is not the test: with that test the check never ran for a round
 *  started from the course picker. */
export const isSelection = (layout: unknown, nines: unknown): boolean => (Array.isArray(nines) && nines.length > 0) || (layout != null && layout !== "" && layout !== "18" && layout !== "9");
const cardInYards = <T extends { yards?: number | null }>(card: T[], unit: "yd" | "m"): T[] => (unit === "m" ? card.map((h) => ({ ...h, yards: cardYards(h.yards, unit) })) : card);

/** P13 — a map a person stands behind: verified, or published by an administrator for this course. The server lists the
 *  holes to hold; a wrong par on this round's own copy of the card never hides it. */
const personMap = (m: any): boolean => !!m && (m.trusted === true || adminPublished(m));
const HOLEMAP_CACHE_MAX = 8;
// B-4 — bounded offline hole-map cache (moved verbatim from Round.tsx: same keys, same LRU index format).
export function cacheHoleMap(key: string, data: any) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
    const idxKey = "gs:holemap:index";
    let idx: string[] = [];
    try { idx = JSON.parse(localStorage.getItem(idxKey) || "[]"); } catch { idx = []; }
    idx = idx.filter((k) => k !== key); idx.push(key); // move-to-most-recent
    while (idx.length > HOLEMAP_CACHE_MAX) { const old = idx.shift(); if (old) { try { localStorage.removeItem(old); } catch { /* */ } } }
    localStorage.setItem(idxKey, JSON.stringify(idx));
  } catch {
    // Storage full — drop this map rather than throwing; the course just won't be available offline.
    try { localStorage.removeItem(key); } catch { /* */ }
  }
}
// WS-G: course-scoped offline key (two courses at one facility share a coordinate). The legacy key (no scope)
// is still READ as an offline fallback when the cached map is not stamped for a different course.
export const holeMapCacheKey = (lat: number, lng: number, n: number, scope?: string | null) => `gs:holemap:${lat.toFixed(4)},${lng.toFixed(4)}:${n}${scope ? ":" + scope : ""}`;
// WS-CID: with a catalog identity the offline key is "gs:holemap:cid:<id>[/n:..]:<n>". Older entries (WS-G name-scoped,
// then coordinate-only) are read as a fallback only when the cached map is not stamped for another course / nines;
// they are never rewritten (the LRU index evicts them in time). A copy kept from an earlier version is held to the same shape rule as a new map.
export function readCachedHoleMap(lat: number, lng: number, n: number, scope: string | null, ident: MapIdent | null = null): any | null {
  const rd = (k: string) => { try { const raw = localStorage.getItem(k), m = raw ? JSON.parse(raw) : null; withholdShapes(m); return m; } catch { return null; } };
  if (ident) { const mine = rd(idCacheKey(ident, n)); if (mine && mine.available && mapFitsIdent(mine, ident, scope)) return mine; }
  const own = scope ? rd(holeMapCacheKey(lat, lng, n, scope)) : null;
  if (own && own.available && (!ident || mapFitsIdent(own, ident, scope))) return own;
  const old = rd(holeMapCacheKey(lat, lng, n));
  if (old && old.available && (!scope || !old.scope || old.scope === scope) && (!ident || mapFitsIdent(old, ident, scope))) return old;
  return null;
}

const DAY_AGAIN = 5 * 60000;
export type SaveEnds = { tee?: { lat: number; lng: number; src: "tap" | "gps"; acc?: number }; green?: { lat: number; lng: number; src: "tap" | "gps"; acc?: number } };

export interface HoleGeometry {
  holeMap: any;                 // null while loading; { available, holes, offline?, retry? }
  lat: number | null; lng: number | null;
  reload: () => void;
  /** ask again what the club says of the course today (a pin moved, a hole closed), at most every few minutes */
  freshen: () => void;
  saving: boolean;
  saveMsg: string;
  saveHole: (holeNum: number, par: number | null, ends: SaveEnds) => Promise<void>;
  skipped: Set<number>;
  /** P12R3 — holes this golfer CHOSE to pin for themselves. Pinning is never offered as a step: an unmapped hole shows
   *  no distance and scoring carries on; the personal pin is an optional link. */
  pinning: Set<number>;
  /** true when the course map is here but this hole has nothing to play from (and the golfer is not pinning it) */
  unmapped: (holeNum: number) => boolean;
  cardUnit: "yd" | "m";                   // P12R3 (review) — the unit the scorecard's distances are recorded in
  held: Set<number>;                      // P12R §1 — holes whose map does not match their scorecard row (no distances)
  skip: (holeNum: number) => void;
  unskip: (holeNum: number) => void;
  find: (num: number) => any | null;   // the mapped hole for a scorecard number (by OSM/crowd ref)
}

export function useHoleGeometry(opts: {
  lat: number | null | undefined; lng: number | null | undefined;
  card: CardHole[];
  enabled?: boolean;                       // false until the format's state has loaded
  courseName?: string;                     // crowd-mapping label
  // WS-CID — immutable physical identity: catalog course id + played layout / nines (round or Cup snapshot fields).
  courseId?: string | null; courseLayout?: string | null; nines?: string[] | null;
  saveExtra?: Record<string, unknown>;     // e.g. { code } so a TEST round can never write shared geometry
  gpsReliable: boolean;                    // a GPS-sourced pin may only bank from a CURRENT fix
  reloadKey?: number;                      // parent-driven reload (e.g. a geocode retry)
}): HoleGeometry {
  const lat = opts.lat ?? null, lng = opts.lng ?? null;
  const n = opts.card.length;
  const enabled = opts.enabled !== false;
  const [holeMap, setHoleMap] = useState<any>(null);
  const [nonce, setNonce] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");
  const [skipped, setSkipped] = useState<Set<number>>(() => new Set());
  const [pinning, setPinning] = useState<Set<number>>(() => new Set());

  // P16 — what a report about this screen says of the map (nothing is stored or sent from here)
  useEffect(() => { if (!enabled) return; noteDiag({ course: opts.courseName && opts.courseName !== "crowd" ? opts.courseName : null, courseId: opts.courseId || null, layout: opts.courseLayout || (opts.nines?.length ? "nines" : null), nines: opts.nines?.length ? opts.nines : null, map: !holeMap ? "Loading" : holeMap.withheld ? "Hidden while it is checked" : holeMap.available ? `Loaded, ${(holeMap.holes || []).length} of ${n} holes${holeMap.offline ? ", saved copy" : ""}` : holeMap.noPlace ? "The course has no location" : holeMap.offline ? "Not available offline" : holeMap.retry ? "Could not be loaded" : "No map" }); }, [enabled, holeMap, opts.courseName, opts.courseId, opts.courseLayout, n]);
  useEffect(() => () => forgetDiag("course", "courseId", "layout", "nines", "map"), []);
  useEffect(() => {
    if (!enabled) return;
    if (lat == null || lng == null) { setHoleMap({ available: false, counts: null, noPlace: true }); return; }
    let alive = true; // a superseded (aborted/slow) fetch must never overwrite a newer map
    let done = false;
    const ctrl = new AbortController();
    const timer = setTimeout(() => { if (!done) ctrl.abort(); }, 60000);
    const card = opts.card.map((h) => ({ num: h.num, par: h.par, yards: h.yards }));
    const scope = mapScope(opts.courseName);
    const ident = courseMapIdent({ courseId: opts.courseId, layout: opts.courseLayout, nines: opts.nines });
    // LOAD9 — stale-while-revalidate. The course's saved geometry (the same identity-checked offline cache: this course,
    // this layout, this hole count) is shown AT ONCE, and the network copy replaces it when it lands. Opening a course
    // played before no longer waits on /api/holemap (a server round trip, and an OSM lookup on a cold catalog). A
    // changed map re-frames when it arrives; an identical one changes nothing (HoleMapGL keys on a content hash).
    // Only course geometry is cached (GS2's own catalog + OpenStreetMap data, ODbL: storing it is permitted with the
    // attribution the map shows); satellite imagery is never stored (see HoleMapGL ESRI_TILES).
    // P12 §2 — a map on this device is re-validated against THIS round's scorecard before it is shown: a copy saved
    // before the server learned it was another course's holes (Greywalls showing Heritage) is dropped, not flashed.
    const trusted = personMap; // a person verified it, or an administrator published it for this course
    const layouted = isSelection(opts.courseLayout, opts.nines); // a selection of nines is not validated yet
    // P12R3 (review) — the round's card is ONE tee's yardages: a floor for the mapped length, never a ceiling (a forward
    // tee of the right course is far shorter than a line drawn from the tips). A declared metric card is read in yards.
    const fitsCard = (m: any) => !m || !m.available || trusted(m) || layouted || assocReport(m.holes, selectedTeeRows(cardInYards(card, cardUnitOf(m)))).status !== "mismatch";
    // WCA — a kept copy is shown only if the server allowed its guidance under the CURRENT rules (guidanceEngine): a copy
    // saved when a merely "not rejected" map was still shown is not flashed, and not used offline, until the server
    // has judged the course again.
    const readOk = () => { const m: any = readCachedHoleMap(lat, lng, n, scope, ident); return m && m.guidance !== "withheld" && (trusted(m) || Number(m.guidanceEngine) >= GUIDANCE_KEPT_SINCE) && fitsCard(m) ? m : null; };
    const early: any = nonce === 0 ? readOk() : null;
    setHoleMap(early && early.available ? { ...early, offline: false, cached: true } : null);
    // The server echoes the identity it accepted (map.cid); a map it served under the name scope is cached there.
    const cacheKeyFor = (d: any) => ident && d && d.cid === ident.cid && (d.layout || null) === ident.layout ? idCacheKey(ident, n) : holeMapCacheKey(lat, lng, n, scope);
    fetch(`/api/holemap`, { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, cache: "no-store", signal: ctrl.signal, body: JSON.stringify({ lat, lng, holes: n, card, hv: 1 /* P12R3 (review): this app enforces the server's hold list itself; without it the server strips held holes */, ...(scope ? { course: opts.courseName } : {}), ...(ident ? { courseId: ident.cid, layout: ident.layout } : /^osm_/.test(String(opts.courseId || "")) ? { courseId: opts.courseId } : {}) }) })
      .then((r) => r.json())
      .then((d: any) => {
        if (!alive) return; done = true;
        // P11 §7 — "OSM couldn't be reached" is a retryable outage, not "this course has no map": keep a saved copy if
        // there is one, otherwise offer Try again. "No geometry" (OSM answered, nothing mapped) falls through as before.
        if (d && !d.available && d.reason === "provider-unavailable") {
          const cached: any = early || readOk();
          setHoleMap(cached && cached.available ? { ...cached, offline: true } : { available: false, error: "provider-unavailable", retry: true });
          return;
        }
        // P12 §2 — the server found no geometry it can stand behind for this scorecard: scoring continues, hole
        // distances are withheld (never another hole's map), and the unreliable copy leaves this device.
        if (d && d.available && d.guidance === "withheld") {
          for (const k of [cacheKeyFor(d), holeMapCacheKey(lat, lng, n, scope), holeMapCacheKey(lat, lng, n)]) { try { localStorage.removeItem(k); } catch { /* */ } }
          setHoleMap({ available: false, withheld: true, why: d.guidanceWhy === "mismatch" ? "mismatch" : "unvalidated", ...(d.today ? { today: d.today } : {}) });
          return;
        }
        setHoleMap(d);
        // P12R3 — a map the server marks private (the test course, served to its testers only) is never kept on the device.
        if (d && d.available && d.private) { try { localStorage.removeItem(cacheKeyFor(d)); } catch { /* */ } }
        else if (d && d.available) cacheHoleMap(cacheKeyFor(d), d);
      })
      .catch(() => {
        if (!alive) return;
        done = true;
        const cached: any = early || readOk();
        if (cached && cached.available) setHoleMap({ ...cached, offline: true });
        else setHoleMap({ available: false, error: "timeout", retry: true });
      })
      .finally(() => clearTimeout(timer));
    return () => { alive = false; clearTimeout(timer); ctrl.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, lat, lng, n, nonce, opts.reloadKey, opts.courseName, opts.courseId, opts.courseLayout, (opts.nines || []).join("+")]);

  // P18A — a round lasts hours and the club may move a pin or close a hole in that time: the day is asked for again when the golfer comes back to the app or to
  // another hole, never by itself and at most every five minutes. The map stays as it is.
  const dayAt = useRef(0), mapCid: string | null = holeMap?.cid || null; useEffect(() => { dayAt.current = Date.now(); }, [holeMap?.holes, mapCid]);
  const freshen = () => {
    if (!enabled || !mapCid || holeMap?.offline || Date.now() - dayAt.current < DAY_AGAIN) return; dayAt.current = Date.now(); const lay: string | null = holeMap.layout || null, key = courseMapIdent({ courseId: opts.courseId, layout: opts.courseLayout, nines: opts.nines });
    fetch(`/api/course-today?cid=${encodeURIComponent(mapCid)}${lay ? `&layout=${encodeURIComponent(lay)}` : ""}`, { headers: authHeaders() as Record<string, string>, cache: "no-store" }).then((r) => r.json()).then((d: any) => { if (!d?.ok) return;
      setHoleMap((m: any) => { if (!m || m.cid !== mapCid || (m.layout || null) !== lay || JSON.stringify(m.today || null) === JSON.stringify(d.today || null)) return m; const x = { ...m }; if (d.today) x.today = d.today; else delete x.today; if (x.available && !x.private && key && key.cid === mapCid) cacheHoleMap(idCacheKey(key, n), x); return x; }); }).catch(() => { /* what is here stays until it ends */ });
  };
  const fresh = useRef(freshen); fresh.current = freshen;
  useEffect(() => { const f = () => { if (document.visibilityState === "visible") fresh.current(); }; document.addEventListener("visibilitychange", f); window.addEventListener("online", f); return () => { document.removeEventListener("visibilitychange", f); window.removeEventListener("online", f); }; }, []);

  // P12R §1 — a golfer's own pins live on THIS device (and are filed as a suggestion for the course's administrators);
  // they are never written into the map every other golfer sees.
  const pinIdent = courseMapIdent({ courseId: opts.courseId, layout: opts.courseLayout, nines: opts.nines });
  const pinKey = lat == null || lng == null ? null : `${pinIdent ? `cid:${pinIdent.cid}${pinIdent.layout ? "/" + pinIdent.layout : ""}` : `${lat.toFixed(4)},${lng.toFixed(4)}:${mapScope(opts.courseName) || ""}`}`;
  const [pins, setPins] = useState<Record<string, { hole: any; ends: SaveEnds }>>({});
  // P12R3 — pins are per identity (src/lib/pinStore.ts): re-read when the course OR the signed-in account changes.
  const [pinWho, setPinWho] = useState(pinOwner());
  useEffect(() => { const f = () => setPinWho(pinOwner()); const g = (e: StorageEvent) => { if (e.key === "gs:account" || e.key === null) f(); }; window.addEventListener("gs-account", f); window.addEventListener("storage", g); return () => { window.removeEventListener("gs-account", f); window.removeEventListener("storage", g); }; }, []);
  useEffect(() => { setPins(pinKey ? readPins(pinKey) : {}); }, [pinKey, pinWho]);

  const saveHole = async (holeNum: number, par: number | null, endsIn: SaveEnds) => {
    if (lat == null || lng == null) return;
    if (!endsIn.tee && !endsIn.green) return;
    const prior = pins[String(holeNum)]?.ends || {};
    const ends: SaveEnds = { tee: endsIn.tee || prior.tee, green: endsIn.green || prior.green }; // keep the end pinned earlier
    // Freshness, not just accuracy: a stale but accurate fix would map the hole from where the golfer used to be.
    if ((ends.tee?.src === "gps" || ends.green?.src === "gps") && !opts.gpsReliable) { setSaveMsg("Your GPS fix isn't current — wait for a live fix, or tap the spot on the map instead."); return; }
    setSaving(true); setSaveMsg("");
    const madeBy = pinOwner(); // P12R3 — the pin belongs to whoever is signed in NOW; a switch before the reply drops it
    try {
      const ident = courseMapIdent({ courseId: opts.courseId, layout: opts.courseLayout, nines: opts.nines });
      const body = { ...(opts.saveExtra || {}), lat, lng, holeNum, par, courseName: opts.courseName || "crowd", ...(mapScope(opts.courseName) ? { mapCourse: opts.courseName, holes: n } : {}), ...(ident ? { courseId: ident.cid, layout: ident.layout, holes: n } : {}), tee: ends.tee, green: ends.green,
        // P12R3 — which scorecard revision / geometry this device was looking at when the pin was made (binds the suggestion)
        ...(holeMap?.validation?.geoSig ? { seen: { cardRev: holeMap.validation.cardRev || null, geoSig: holeMap.validation.geoSig } } : {}) };
      const r = await fetch("/api/savehole", { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, body: JSON.stringify(body) });
      const d: any = await r.json();
      if (d && d.ok && d.hole) {
        const next = { ...pins, [String(holeNum)]: { hole: { ...d.hole, ref: holeNum, mine: true }, ends } };
        if (pinKey && pinOwner() === madeBy) { setPins(next); writePins(pinKey, madeBy, next); }
        // P12R3 — the pin is always kept for this golfer; say so when it could not also be sent for review.
        if (d.filed === false) setSaveMsg(d.reason === "rate-limited" ? "Saved on this device. Too many pins were sent in a short time, so this one was not sent for review." : "Saved on this device. The review list for this course is full, so this pin was not sent for review.");
      }
      else if (d && d.reason === "off-course" || d && d.reason === "far-from-course") setSaveMsg("That pin is a long way from this course, so it was not saved. Check the spot and try again.");
      else if (d && d.reason === "card-distance") setSaveMsg("Those pins do not fit this hole's scorecard yardage, so they were not saved. Check the tee and green.");
      else if (d && d.reason === "bad-coordinate") setSaveMsg("That position could not be read. Tap the spot on the map again.");
      else if (d && d.reason === "low-accuracy") setSaveMsg("That GPS fix is too rough to save — stand on the spot, or tap it on the map instead.");
      else if (d && d.reason === "bad-separation") setSaveMsg("Those tee and green pins look too far apart (or too close) — double-check them.");
      else setSaveMsg("That pin was not saved. Try again.");
    } catch { setSaveMsg("No connection. That pin was not saved. Try again when you are back online."); } // never lost without a word
    setSaving(false);
  };

  // P12R §1 — hole by hole: a hole whose mapped geometry cannot be this card's hole shows no distances, even when the
  // rest of the course is fine. The server's list (judged against the catalog card) plus this round's own card, so a
  // copy saved on this device before the rule existed is held too.
  const cardSig = (opts.card || []).map((h) => `${h.num}:${h.par}:${h.yards ?? ""}`).join(",");
  const held = useMemo(() => {
    const out = new Set<number>();
    if (!holeMap?.available || !Array.isArray(holeMap.holes)) return out;
    for (const x of Array.isArray(holeMap.holdHoles) ? holeMap.holdHoles : []) out.add(Number(x));
    // P12 round 3 — a map a person verified is held ONLY on the holes the server lists: the ones the official scorecard
    // contradicts and no administrator has resolved. This device's own card never holds a verified hole.
    // P12R3 (review) — that is true of the server's CURRENT answer. A copy kept on this device (shown at once while the
    // request is in flight, and for as long as the device is offline) carries the hold list of the day it was saved: a
    // conflict found since, a corrected scorecard or a withdrawn resolution is not in it. Until the server answers, on
    // a kept verified copy (a) every hole the scorecard contradicted is withheld, INCLUDING those an administrator had
    // resolved when the copy was saved (a resolution can be withdrawn, and only the server knows whether it stands),
    // and (b) the copy is also checked against this round's own card. Fail closed; the server's answer replaces this
    // the moment it arrives. (What no offline device can know: a conflict created after the copy was saved that this
    // round's own card does not show.)
    const kept = holeMap.cached === true || holeMap.offline === true;
    if (personMap(holeMap) && !kept) return out;
    if (personMap(holeMap)) for (const l of [holeMap.conflict, holeMap.resolvedHoles]) for (const x of Array.isArray(l) ? l : []) out.add(Number(x));
    // P12R3 (review) — when the server judged this map against the catalog's own scorecard (every tee), its list IS the
    // answer: this device's card is one selected tee and must not hold a hole the full card accepts. Without such a
    // verdict the device still checks, but the selected tee's yardage only sets a floor (see selectedTeeRows).
    // P12R3 (review 3) — a KEPT copy is never "server judged", verified or not: its validation stamp and hold list are
    // those of the day it was saved. A scorecard corrected since is in this round's card, so the device checks the copy
    // against it (selected-tee floor: no forward-tee false hold) until the server's answer replaces the copy.
    const serverJudged = !kept && (!!holeMap.validation || (!!holeMap.assoc && holeMap.assoc.private !== true));
    if (!serverJudged && !isSelection(opts.courseLayout, opts.nines) && (opts.card || []).length >= 3) { try { for (const x of holesToHold(assocReport(holeMap.holes, selectedTeeRows(cardInYards(opts.card.map((h) => ({ num: h.num, par: h.par, yards: h.yards })), cardUnitOf(holeMap)))))) out.add(x); } catch { /* */ } }
    if (holeMap.trusted !== true) for (const x of Object.keys(pins)) out.delete(Number(x)); // the golfer's own pin replaces that hole (never on a verified map: own pins are not laid over it)
    return out;
  }, [holeMap, cardSig, opts.courseLayout, (opts.nines || []).join("+"), pins]);
  // The map this golfer sees: the shared map with their own pins laid over it (never over a map a person verified).
  const viewMap = useMemo(() => {
    // "No map" because the course had no location is out of date the moment a location arrives: the lookup is about to
    // start, so this is "loading" (null), not one frame of "Distances aren't available" with a pin link.
    if (holeMap?.noPlace && lat != null && lng != null) return null;
    const mine = Object.values(pins).map((p) => p.hole).filter((h) => h && Number.isFinite(h.ref));
    if (!mine.length || holeMap == null || holeMap.retry || holeMap.withheld || holeMap.trusted === true) return holeMap;
    const base: any[] = holeMap.available && Array.isArray(holeMap.holes) ? holeMap.holes : [];
    const refs = new Set(mine.map((h) => h.ref));
    return { ...holeMap, available: true, holes: [...base.filter((h: any) => !refs.has(h.ref)), ...mine], minePins: [...refs] };
  }, [holeMap, pins, lat, lng]);
  const find = (num: number) => (!held.has(num) && viewMap?.available && Array.isArray(viewMap.holes) ? viewMap.holes.find((x: any) => x.ref === num) || null : null);
  return {
    cardUnit: cardUnitOf(holeMap),
    held,
    holeMap: viewMap, lat, lng, reload: () => setNonce((x) => x + 1), freshen, saving, saveMsg, saveHole,
    skipped, pinning,
    skip: (h) => { setSkipped((s) => new Set(s).add(h)); setPinning((s) => { const x = new Set(s); x.delete(h); return x; }); },
    unskip: (h) => { setSkipped((s) => { const x = new Set(s); x.delete(h); return x; }); setPinning((s) => new Set(s).add(h)); },
    unmapped: (h) => { if (!viewMap || !viewMap.available || held.has(h) || pinning.has(h)) return false; const f = find(h); return !(f && Array.isArray(f.greenC)); }, find,
  };
}
