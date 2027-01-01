/// <reference types="@cloudflare/workers-types" />
import { resolveTeeCard, printedCategories } from "../src/lib/teeCat"; // tee categories
import { SANDBOX_NAME, SANDBOX_WHERE, SANDBOX_ORIGIN, sandboxCard, sandboxMap } from "./sandboxCourse";
import { mergeHole } from "./holeMerge";
import { sanitizeCard } from "./cardSanitize"; // P11
import { validateCard, siRowIssues, printedTotalNotes } from "./cardValidate"; // P11
import { courseAliasKey, tidyCourseName, aliasCandidates, corroborated, kmApart, CORROBORATE_KM, townKey } from "../src/lib/courseAlias"; // P11
import { validLatLng } from "./geoValid";
import { legacyAdoptable, mapScope } from "../src/lib/teeAssoc";
import { idAdoptable, isIdKey, validLayout, type MapIdent } from "../src/lib/courseMapIdentity";
import { catalogStoreReg } from "./storeRelease.ts"; // STORE2
import { assessCard, cardPrecedence, type CardTrust } from "../src/lib/scorecardTrust"; // PAR9
import { openPars } from "../src/lib/cardScope";
import { cardLevel } from "../src/lib/cardLevel"; // P13
import { asked, mark, planCourse, type HaveCourse } from "./coursePackage"; // courses prepared from the clubs' own cards
import { clubCard, clubCourses, clubKey, type ClubCard } from "../src/lib/clubCard";
import { geoMeters, assocReport, identityKey, identityFor, unplacedKey, type Identity, cardFromRecord, measureHole, holesToHold, wholeCourseMap, adminPublished, cardRevOf, geoSigOf, geoSigV1Of, geoSigMatches, validationCurrent, activeResolutions, ASSOC_ENGINE, declaredUnit, type CardHole, type HoleResolution } from "../src/lib/holeAssoc"; // P12 §2/§3 + round 3
import { pinPlausibility, samePin, PIN_CAPS, farNewGeometry, validCoord, GEO_OVERRIDE_MIN, type FarGeo } from "./pinSuggest"; // P12R3 — golfer pin suggestions
import { adminAuthDO } from "./adminAuth"; // P12R3
import { entitlementDO } from "./entitlements"; // P12 final (H)
import { issuesDO, issuesNext, issuesSweep, openIssues } from "./issues"; // P16
import { platformReqDO } from "./platformReq"; // GAP-4
import { courseAccessDO, mayNot, staffWord } from "./courseAccess";
import { courseTodayDO, todayFor } from "./courseToday";
import { opsFlushDO, opsHealthDO } from "./opsHealth"; // P12 final (H)
import { outsideItsState } from "../src/lib/usStates"; // P15
import { mcInit, mapCenterDO, mcApply, mcDirect, mcLog, buildReport, mcMetaSet, type McHost } from "./mapCenter"; // P12R3 — Mapping Center
import { stillThere, surveyWords } from "../src/lib/surveyed"; // a point marked by standing on it

// Great-circle distance in meters between two lat/lng points.
function haversineM(la1: number, ln1: number, la2: number, ln2: number): number {
  const R = 6371000, d = Math.PI / 180;
  const dLa = (la2 - la1) * d, dLn = (ln2 - ln1) * d;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * d) * Math.cos(la2 * d) * Math.sin(dLn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// A single global instance holds every course anyone has confirmed.
// Each saved card makes the next person's search better.
const MC_LEFT_SEARCH = "The course is no longer in golfer search (archived, merged or removed).";
/** Does a round's card say anything the card on record does not: a known par, stroke index or yardage that is missing or different there? What the round
 *  does not know, the nine it did not play and the made-up "Tees" of a course without tees say nothing. */
export const cardNews = (holes: any[], tees: any[] | null | undefined, inHoles: any[], inTees: any[] | null | undefined): boolean => {
  const at = (h: any) => `${h?.nine || ""}#${Number(h?.num)}`, sets = [...(tees || []).filter((t) => t?.holes?.length), { name: "", holes: holes || [] }], nm = (t: any) => String(t?.name || "").trim().toLowerCase();
  const differs = (stored: any[], sent: any[]) => { const m = new Map((stored || []).map((h: any) => [at(h), h])); return (sent || []).some((h: any) => { const o: any = m.get(at(h)); return !o || (["par", "si", "yards"] as const).some((k) => Number(h[k]) > 0 && Number(h[k]) !== (Number(o[k]) || 0)); }); };
  const sent = (inTees || []).filter((t) => t?.holes?.length && !(nm(t) === "tees" && !t.holes.some((h: any) => Number(h.yards) > 0)));
  if (!sent.length) return (inHoles || []).some((h: any) => Number(h.yards) > 0) && sets.every((t) => differs(t.holes, inHoles)); // no yardages: typed over the map's card, or blank
  return sent.some((t) => { const own = sets.filter((x) => x.name && nm(x) === nm(t)); return own.length ? own.every((o) => differs(o.holes, t.holes)) : t.holes.some((h: any) => Number(h.yards) > 0); });
};
const plain = (n: any): string => String(n || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export class CourseCatalog implements DurableObject {
  ctx: DurableObjectState;
  env: any;

  _sbxFault = ""; // P12R3 test seam
  constructor(ctx: DurableObjectState, env: any) {
    this.ctx = ctx;
    this.env = env;
    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(
        `CREATE TABLE IF NOT EXISTS courses (
          id TEXT PRIMARY KEY,
          key TEXT UNIQUE,
          name TEXT,
          where_txt TEXT,
          lat REAL,
          lng REAL,
          holes TEXT,
          plays INTEGER DEFAULT 0,
          created INTEGER
        )`
      );
      // migrations for older tables — ignore if the column already exists
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN tees TEXT"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN default_tee TEXT"); } catch {}
      // P3 — course-data provenance (in-DO addColumnIfMissing DDL; no Wrangler migration). `provenance` is
      // where the card came from (round / provider / scan-user / admin), `verified` is a separate VALIDATION
      // state that makes the row write-protected, `version` bumps on every content change, and `candidates`
      // holds bounded, provenance-tagged contributions that disagreed with the stored card (never applied
      // automatically — reviewed in course QA).
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN provenance TEXT"); } catch {}
      // P12R3 — the unit a course's scorecard distances are printed in ("yd" / "m"), recorded by an administrator
      // (card correction, audited). null = not recorded: the engine then infers it and says it is an inference.
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN card_unit TEXT"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN vinfo TEXT"); } catch {} // P13 — who confirmed the card, against what, and which holes were corrected since
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN verified INTEGER DEFAULT 0"); } catch {}
      // P11-E — structural defects the sanitizer found when this card was SAVED (rows removed etc.): kept so the cleaned
      // card is still reported as needing review, never as clean or verified. JSON array of issue codes or NULL.
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN scan_issues TEXT"); } catch {}
      // P11-5 — coordinate PROVENANCE (persisted, not a per-request flag) and stable provider mappings (P11-4).
      // coord_src: admin | geometry | provider | user | geocode | estimate (NULL = legacy, treated as unconfirmed).
      // ext_ids: JSON {"gca": "<GolfCourseAPI id>", "golfcore": "<slug>"} — the strongest identity evidence.
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN coord_src TEXT"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN ext_ids TEXT"); } catch {}
      // P11-4 — provider identity mappings, UNIQUE per (provider, external id): one provider listing maps to exactly one
      // catalog record. ext_ids on the course row is a display copy; this table is the lookup.
      this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS course_ext (provider TEXT NOT NULL, ext_id TEXT NOT NULL, course_id TEXT NOT NULL, at INTEGER, PRIMARY KEY (provider, ext_id))");
      try { this.ctx.storage.sql.exec("CREATE INDEX IF NOT EXISTS course_ext_course ON course_ext (course_id)"); } catch {}
      // P11-1 — reconciliation: a merged record points at its survivor; every merge is recorded and can be undone.
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN merged_into TEXT"); } catch {}
      // P12R §4 — ROLLBACK SAFETY. A hidden record (the test course, an archived course) also carries a marker in
      // `merged_into` ("~sandbox" / "~archived"). Every golfer-facing query of EVERY release since merges exist filters
      // `merged_into IS NULL`, and lookups by id follow `merged_into` to a record that does not exist — so a release
      // that has never heard of the sandbox / archived columns still cannot list or open these records. Current code
      // treats a "~" marker as "not merged" (resolveId stops at it). Re-applied here so rows hidden by an earlier build
      // of this package are covered too; the columns remain the source of truth going forward.
      try { this.ctx.storage.sql.exec("UPDATE courses SET merged_into='~sandbox' WHERE COALESCE(sandbox,0)=1 AND merged_into IS NULL"); this.ctx.storage.sql.exec("UPDATE courses SET merged_into='~archived' WHERE COALESCE(archived,0)=1 AND COALESCE(sandbox,0)=0 AND merged_into IS NULL"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN aliases TEXT"); } catch {} // P11-1 historical names (JSON list)
      this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS course_merge (id TEXT PRIMARY KEY, at INTEGER, by_txt TEXT, reason TEXT, evidence TEXT, survivor TEXT, absorbed TEXT, detail TEXT, op_id TEXT, undone INTEGER DEFAULT 0)");
      // P11-2 — durable identity conflicts for the reconciliation queue (never silently resolved).
      this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS course_conflicts (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, kind TEXT, detail TEXT, resolved INTEGER DEFAULT 0, resolution TEXT)");
      // Legacy ext_ids -> mapping table. A provider id found on two records is NOT given to the first one: it is
      // left unmapped and recorded as a conflict for an admin.
      { const seen = new Map<string, string[]>();
        for (const r of this.ctx.storage.sql.exec("SELECT id, ext_ids FROM courses WHERE ext_ids IS NOT NULL AND merged_into IS NULL").toArray() as any[])
          for (const [pv, pid] of Object.entries(CourseCatalog.extOf(r.ext_ids))) { const k = `${pv}\u0000${pid}`; seen.set(k, [...(seen.get(k) || []), r.id]); }
        for (const [k, ids] of seen) {
          const [pv, pid] = k.split("\u0000");
          const cur: any = this.ctx.storage.sql.exec("SELECT course_id FROM course_ext WHERE provider=? AND ext_id=?", pv, pid).toArray()[0];
          if (ids.length === 1) { if (!cur) this.ctx.storage.sql.exec("INSERT INTO course_ext (provider, ext_id, course_id, at) VALUES (?,?,?,?)", pv, pid, ids[0], Date.now()); }
          else this.logConflict("legacy-mapping-duplicate", { provider: pv, extId: pid, records: ids, mappedTo: cur?.course_id || null });
        } }
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN version INTEGER DEFAULT 1"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN candidates TEXT"); } catch {}
      // PAR9 — the scorecard trust verdict at last write (status / confidence / holes in doubt / issue codes) and an
      // append-only admin correction log. In-DO DDL, no migration; rows written before PAR9 are audited on read.
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN audit TEXT"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN corrlog TEXT"); } catch {}
      // Lightweight usage counters: one row per (UTC day, event type).
      this.ctx.storage.sql.exec(
        `CREATE TABLE IF NOT EXISTS metrics (day TEXT, type TEXT, n INTEGER DEFAULT 0, PRIMARY KEY (day, type))`
      );
      // Saved hole maps, keyed by rounded "lat,lng". Holds hand-mapped greens (and persisted
      // OSM successes) so a course is served its map instantly, without depending on Overpass.
      this.ctx.storage.sql.exec(
        `CREATE TABLE IF NOT EXISTS holemaps (coordkey TEXT PRIMARY KEY, name TEXT, map TEXT, updated INTEGER)`
      );
      // Phase 0 — map metadata: where the geometry came from (provenance), how trustworthy it is
      // (confidence 0-1), a monotonic version, and whether a human has verified it. Verified is a
      // VALIDATION state, kept separate from provenance (the original source). Ignored if present.
      try { this.ctx.storage.sql.exec("ALTER TABLE holemaps ADD COLUMN provenance TEXT"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE holemaps ADD COLUMN confidence REAL"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE holemaps ADD COLUMN version INTEGER DEFAULT 1"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE holemaps ADD COLUMN verified INTEGER DEFAULT 0"); } catch {}
      // WS-G — collision-safe keys. A course-scoped row ("lat,lng|scope") records the legacy coordinate key it
      // was migrated from, so one legacy map is adopted by at most one course at a shared-coordinate facility.
      try { this.ctx.storage.sql.exec("ALTER TABLE holemaps ADD COLUMN legacy_of TEXT"); } catch {}
      // LGCID — audit of explicit admin map assignments (claimmap), successes and refusals. In-DO DDL, no migration.
      this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS prepared (kind TEXT NOT NULL, id TEXT NOT NULL, state TEXT NOT NULL, body TEXT NOT NULL, by_txt TEXT, at INTEGER, PRIMARY KEY (kind, id))`);
      this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS mapaudit (at INTEGER, op TEXT, key TEXT, source TEXT, by_txt TEXT, detail TEXT)`);
      // P12R §1 — golfer map pins are SUGGESTIONS for an administrator, never the shared map.
      this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS mapsuggest (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT, hole INTEGER, body TEXT, by_txt TEXT, at INTEGER, status TEXT DEFAULT 'open', decided_by TEXT, decided_at INTEGER)`);
      // P12R3 — review-queue hardening (add-column-if-missing): the reporter (`src`, an account or a hashed guest address),
      // merged reporters (`srcs`, `n`), the binding (`cid`, `layout`, `card_rev`, `geo_sig`, `hole_sig`), the flags the
      // plausibility check raised, and the decision reason.
      for (const c of ["src TEXT", "srcs TEXT", "n INTEGER DEFAULT 1", "last_at INTEGER", "cid TEXT", "layout TEXT", "card_rev TEXT", "geo_sig TEXT", "hole_sig TEXT", "flags TEXT", "reason TEXT", "decided_card_rev TEXT", "decided_geo_sig TEXT"]) { try { this.ctx.storage.sql.exec(`ALTER TABLE mapsuggest ADD COLUMN ${c}`); } catch { /* present */ } }
      try { this.ctx.storage.sql.exec("CREATE INDEX IF NOT EXISTS mapsuggest_open ON mapsuggest (status, key, hole)"); } catch { /* */ }
      // P12R3 (review) — UPGRADE: a pin filed by an earlier build has no course id / layout column value (those builds
      // had none), so the per-course review list and the Mapping Center could not see it. The id is in its key
      // ("cid:<id>[/n:..]"): filled in once. What the pin was made against stays unknown ("unbound": it needs a
      // re-review against the current scorecard and geometry before it can be accepted).
      try { const sqlU = this.ctx.storage.sql; const olds = sqlU.exec("SELECT id, key, by_txt FROM mapsuggest WHERE cid IS NULL AND key LIKE 'cid:%' LIMIT 2000").toArray() as any[];
        for (const r of olds) { const m = /^cid:(c_[A-Za-z0-9-]{4,40})(?:\/(n:[a-z0-9+_-]{1,80}))?$/.exec(String(r.key)); if (!m) continue; sqlU.exec("UPDATE mapsuggest SET cid = ?, layout = ?, src = COALESCE(src, by_txt), last_at = COALESCE(last_at, at) WHERE id = ?", m[1], m[2] || null, r.id); this._pinBackfill.add(m[1]); } } catch { /* the pins stay listed in the whole-queue view */ }
      // P12R3 — an administrator's assignment of a catalog nine (or, for a course with no named nines, the whole course:
      // nine "") to one OpenStreetMap loop of the ground, for facilities whose catalog names differ from the loop names
      // or whose loops are unlabelled. `start_*` is that loop's first tee when it was assigned: the assignment is honoured
      // only while a loop with that key still starts there. In-DO DDL, no migration; every change is audited.
      this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS looplink (cid TEXT NOT NULL, nine TEXT NOT NULL, loop TEXT NOT NULL, label TEXT, start_lat REAL, start_lng REAL, by_txt TEXT, at INTEGER, reason TEXT, PRIMARY KEY (cid, nine))`);
      // P12R3 — the mapping workspace's workflow (in-DO DDL, no migration; an older release never reads these tables).
      // mapdraft: ONE private working copy per map, autosaved by the admin workspace. Golfer reads use holemaps only,
      // so a draft cannot be served. maprev: an append-only snapshot of every published revision (who / when / why).
      this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS mapdraft (coordkey TEXT PRIMARY KEY, base_version INTEGER, holes TEXT, by_txt TEXT, created INTEGER, updated INTEGER)`);
      // P12F — `noref`: the editor reports that geometry in this draft was placed or moved while no imagery or street
      // map was on screen. Publishing such a draft needs a written statement of what it was checked against.
      try { this.ctx.storage.sql.exec("ALTER TABLE mapdraft ADD COLUMN noref INTEGER DEFAULT 0"); } catch { /* already there */ }
      this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS maprev (id INTEGER PRIMARY KEY AUTOINCREMENT, coordkey TEXT, version INTEGER, at INTEGER, by_txt TEXT, op TEXT, reason TEXT, evidence TEXT, override TEXT, verified INTEGER DEFAULT 0, assoc TEXT, nholes INTEGER, from_rev INTEGER, map TEXT)`);
      try { this.ctx.storage.sql.exec("CREATE INDEX IF NOT EXISTS maprev_key ON maprev (coordkey, version)"); } catch { /* */ }
      // Each revision also records what it stood on when it was published: the scorecard revision and the geometry
      // signature (the pair a validation stamp and a conflict resolution are bound to). Null on composed nines' cards
      // that have none and on rows written before these columns existed.
      try { this.ctx.storage.sql.exec("ALTER TABLE maprev ADD COLUMN card_rev TEXT"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE maprev ADD COLUMN geo_sig TEXT"); } catch {}
      // P12 §2/§3 (in-DO DDL, no migration). holemaps.assoc: the last geometry-vs-scorecard association diagnostic for
      // an id-keyed map (JSON {status, fails, measured, n, kind, at}); a DIAGNOSTIC only, it never changes geometry.
      // courses.archived: a recoverable removal from golfer search (the record, its card and its maps are kept).
      try { this.ctx.storage.sql.exec("ALTER TABLE holemaps ADD COLUMN assoc TEXT"); } catch {}
      // P12 round 3 (in-DO DDL, no migration; older releases ignore both columns). holemaps.validation: the stamp of the
      // last validation {cardRev, geoSig, engine, status, hold, at} — honoured only while the scorecard revision, the
      // geometry signature and the engine version all still match. holemaps.resolved: an administrator's audited
      // resolutions of contradicted holes on a VERIFIED map, each bound to the cardRev + geoSig it was made against.
      try { this.ctx.storage.sql.exec("ALTER TABLE holemaps ADD COLUMN validation TEXT"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE holemaps ADD COLUMN resolved TEXT"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN archived INTEGER DEFAULT 0"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN archive_note TEXT"); } catch {}
      // A course an administrator is still building: archived = 2 and merged_into = '~draft'. Like an archived one it is in no golfer list of any release;
      // Publish (or a golfer who opens the same mapped course first) makes it an ordinary record. card_draft: the unfinished scorecard, private to
      // administrators. mapdraft.outline: the course outline being drawn beside the holes.
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN card_draft TEXT"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE mapdraft ADD COLUMN outline TEXT"); } catch {}
      try { this.ctx.storage.sql.exec("ALTER TABLE courses ADD COLUMN sandbox INTEGER"); } catch {} // P12 §4: the synthetic test course (never in golfer search / nearby / identify)
      // Live field registry: every round that's created at a course registers here, keyed by the
      // course's rounded "lat,lng". The clubhouse board reads it to see the whole course at once.
      this.ctx.storage.sql.exec(
        `CREATE TABLE IF NOT EXISTS active_rounds (code TEXT PRIMARY KEY, coordkey TEXT, name TEXT, outing INTEGER DEFAULT 0, created INTEGER)`
      );
      // Short-lived device-link codes: redeemed once to carry an account to another device.
      this.ctx.storage.sql.exec(
        `CREATE TABLE IF NOT EXISTS linkcodes (code TEXT PRIMARY KEY, account TEXT, secret TEXT, expires INTEGER)`
      );
      mcInit(this.ctx.storage.sql as any); // P12R3 — Mapping Center task queue (in-DO DDL, no migration)
      for (const id of this._pinBackfill) { try { this.mcPins(id); } catch { /* filed on the next pin event for the course */ } } this._pinBackfill.clear();
    });
  }

  // Append a provenance-tagged contribution to a course's bounded candidate list (newest last, max 10).
  addCandidate(id: string, cand: any) {
    const sql = this.ctx.storage.sql;
    const r: any = sql.exec("SELECT candidates FROM courses WHERE id = ?", id).toArray()[0];
    if (!r) return;
    let list: any[] = []; try { list = r.candidates ? JSON.parse(r.candidates) : []; } catch { list = []; }
    list.push(cand);
    sql.exec("UPDATE courses SET candidates=? WHERE id=?", JSON.stringify(list.slice(-10)), id);
    this.stampAudit(id); // PAR9 — a disagreeing card is a source conflict for review
  }

  // WS-G — read a saved hole map by its course-scoped key, falling back to the legacy coordinate-only key.
  // A legacy map is COPIED into the scoped key (migration: read old, write new; the old row is never changed)
  // only when it is plausibly this course's (see legacyAdoptable). adopt=false reads without migrating.
  resolveMap(key: string, legacy: string | null, opts: { scope?: string | null; courseName?: string | null; wantHoles?: number; adopt?: boolean | "validated" | "admin"; nameKey?: string | null; by?: string; why?: string } = {}): { row: any; migrated: boolean; via: "id" | "scoped" | "legacy" | "none"; reason?: string; unadopted?: boolean } {
    const sql = this.ctx.storage.sql;
    const sel = "SELECT coordkey,map,name,provenance,confidence,version,verified,legacy_of,validation,resolved FROM holemaps WHERE coordkey = ?";
    // WS-CID — an id key ("cid:<catalogId>[/n:...]") resolves through resolveIdMap (name-scoped, then coordinate rows).
    if (isIdKey(key)) return this.resolveIdMap(key, opts.nameKey || null, legacy, opts);
    const row = sql.exec(sel, key).toArray()[0] as any;
    if (row) return { row, migrated: false, via: String(row.coordkey).includes("|") ? "scoped" : "legacy" };
    if (!legacy || legacy === key || !opts.scope) return { row: null, migrated: false, via: "none" };
    const lrow = sql.exec(sel, legacy).toArray()[0] as any;
    if (!lrow) return { row: null, migrated: false, via: "none" };
    let lmap: any = null; try { lmap = JSON.parse(lrow.map); } catch { /* */ }
    const claimedBy = (sql.exec("SELECT coordkey FROM holemaps WHERE legacy_of = ?", legacy).toArray() as any[]).map((r) => String(r.coordkey).split("|")[1] || "");
    const ok = legacyAdoptable({ scope: opts.scope, courseName: opts.courseName || null, legacyOsmName: lmap?.osmName || null, legacyName: lrow.name, legacyMapScope: lmap?.scope || null, legacyHoles: Array.isArray(lmap?.holes) ? lmap.holes.length : 0, wantHoles: opts.wantHoles, claimedBy });
    if (!ok.ok) return { row: null, migrated: false, via: "none" };
    if (opts.adopt === false) return { row: lrow, migrated: false, via: "legacy" };
    const m = lmap && typeof lmap === "object" ? { ...lmap, scope: opts.scope } : lmap;
    sql.exec("INSERT OR IGNORE INTO holemaps (coordkey,name,map,updated,provenance,confidence,version,verified,legacy_of) VALUES (?,?,?,?,?,?,?,?,?)",
      key, lrow.name, JSON.stringify(m), Date.now(), lrow.provenance, lrow.confidence, Number(lrow.version) || 1, Number(lrow.verified) ? 1 : 0, legacy);
    return { row: sql.exec(sel, key).toArray()[0], migrated: true, via: "legacy" };
  }

  // WS-CID — parse an id key back into its identity (the DO never trusts free text: id + layout are re-validated).
  static identOf(key: string): MapIdent | null {
    const m = /^cid:(c_[A-Za-z0-9-]{4,40})(?:\/(.+))?$/.exec(key);
    if (!m) return null;
    if (m[2] && !validLayout(m[2])) return null;
    return { cid: m[1], layout: m[2] || null };
  }

  // WS-CID — read a saved map by its immutable course/layout key. If none exists yet, copy ONE earlier map into it
  // (read old, write new): the WS-G name-scoped row first, then the coordinate-only row, each only when
  // idAdoptable says it belongs to this course and could not belong to another catalog course at the facility.
  // Source rows are never modified or deleted; a verified map stays verified (and so write-protected) when copied.
  // P12 round 3 — adoption is EXPLICIT. `adopt` is "validated" (POST /adoptmap: the earlier geometry must positively
  // fit this course's authoritative scorecard; audited) or left out, in which case NOTHING is written: the earlier row
  // is only returned (`unadopted`) for the caller to validate for that one response like a fresh build. An
  // administrator's explicit assignment is /claimmap (typed confirmation, audited).
  resolveIdMap(key: string, nameKey: string | null, legacy: string | null, opts: { courseName?: string | null; wantHoles?: number; adopt?: boolean | "validated" | "admin"; by?: string; why?: string } = {}): { row: any; migrated: boolean; via: "id" | "scoped" | "legacy" | "none"; reason?: string; unadopted?: boolean } {
    const sql = this.ctx.storage.sql;
    const sel = "SELECT coordkey,map,name,provenance,confidence,version,verified,legacy_of,validation,resolved FROM holemaps WHERE coordkey = ?";
    const row = sql.exec(sel, key).toArray()[0] as any;
    if (row) return { row, migrated: false, via: "id" };
    const ident = CourseCatalog.identOf(key);
    if (!ident) return { row: null, migrated: false, via: "none", reason: "bad id key" };
    const course: any = sql.exec("SELECT id,name,lat,lng FROM courses WHERE id = ?", ident.cid).toArray()[0];
    const selfName = course ? String(course.name || "") : (opts.courseName || null);
    // Other catalog courses at this facility (within 1.5 km of the map coordinate or of the course itself).
    const ll = (legacy || "").split(",").map(Number);
    const cLat = Number.isFinite(ll[0]) && ll.length === 2 ? ll[0] : Number(course?.lat), cLng = Number.isFinite(ll[1]) && ll.length === 2 ? ll[1] : Number(course?.lng);
    let siblings: string[] = [];
    if (Number.isFinite(cLat) && Number.isFinite(cLng)) {
      const d = 0.02;
      siblings = (sql.exec("SELECT id,name,lat,lng FROM courses WHERE id <> ? AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?", ident.cid, cLat - d, cLat + d, cLng - d * 1.5, cLng + d * 1.5).toArray() as any[])
        .filter((r) => haversineM(cLat, cLng, Number(r.lat), Number(r.lng)) <= 1500).map((r) => String(r.name || ""));
    }
    let lastReason = "no earlier map";
    const sources: { k: string; kind: "scoped" | "coord" }[] = [];
    if (nameKey && nameKey.includes("|")) sources.push({ k: nameKey, kind: "scoped" });
    if (legacy && !legacy.includes("|")) sources.push({ k: legacy, kind: "coord" });
    for (const src of sources) {
      const lrow = sql.exec(sel, src.k).toArray()[0] as any;
      if (!lrow) continue;
      let lmap: any = null; try { lmap = JSON.parse(lrow.map); } catch { /* */ }
      const claimedBy = (sql.exec("SELECT coordkey FROM holemaps WHERE legacy_of = ?", src.k).toArray() as any[]).map((r) => String(r.coordkey));
      const dec = idAdoptable({ ident, key, selfName, source: src.kind, srcScope: src.kind === "scoped" ? src.k.split("|")[1] || null : null, siblings, claimedBy,
        legacyName: lrow.name, legacyMapScope: lmap?.scope || null, legacyOsmName: lmap?.osmName || null, legacyCid: lmap?.cid || null, legacyLayout: lmap?.layout || null,
        legacyHoles: Array.isArray(lmap?.holes) ? lmap.holes.length : 0, wantHoles: opts.wantHoles });
      if (!dec.ok) { lastReason = dec.reason; continue; }
      const via = src.kind === "scoped" ? "scoped" as const : "legacy" as const;
      const byAdmin = opts.adopt === "admin" && String(opts.by || "").length >= 3;
      if (opts.adopt !== "validated" && !byAdmin) return { row: lrow, migrated: false, via, reason: dec.reason, unadopted: true };
      // Validated adoption: the earlier geometry must positively fit THIS course's authoritative scorecard.
      // (An administrator's own action on the earlier map — "admin" — adopts it as it is, audited with who and why;
      // it stays subject to the same validation on every read.)
      const ci = this.cardInfo(ident.cid, ident.layout);
      const rep = ci.card ? assocReport(Array.isArray(lmap?.holes) ? lmap.holes : [], ci.card, this.assocOpt(ident.cid, ident.layout, lmap)) : null;
      if (!byAdmin && (!(rep ? rep.validated === true : ci.state !== "layout" && wholeCourseMap(lmap, this.assocOpt(ident.cid, ident.layout, lmap).identity)) || (lmap && lmap.ambiguous))) { lastReason = !ci.card ? `not validated: ${ci.state === "authoritative" ? "scorecard incomplete" : "no authoritative scorecard"}` : `not validated: association ${rep ? rep.status : "unknown"}`; return { row: lrow, migrated: false, via, reason: lastReason, unadopted: true }; }
      const m = lmap && typeof lmap === "object" ? { ...lmap, cid: ident.cid, layout: ident.layout } : lmap;
      sql.exec("INSERT OR IGNORE INTO holemaps (coordkey,name,map,updated,provenance,confidence,version,verified,legacy_of) VALUES (?,?,?,?,?,?,?,?,?)",
        key, lrow.name, JSON.stringify(m), Date.now(), lrow.provenance, lrow.confidence, Number(lrow.version) || 1,
        // P12R3 (review) — the automatic (validated) adoption, which a golfer's read can trigger, never carries a "verified"
        // flag made under the earlier name / coordinate key: the map arrives UNVERIFIED. Only an administrator's own
        // assignment keeps the earlier verification.
        byAdmin && Number(lrow.verified) ? 1 : 0, src.k);
      try { this.stampMapAssoc(key); } catch { /* */ }
      try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), byAdmin ? "adopt-admin" : "adopt-validated", key, src.k, String(opts.by || "system").slice(0, 60), JSON.stringify({ reason: byAdmin ? String(opts.why || "administrator action on the earlier map").slice(0, 200) : "earlier map fits the authoritative scorecard", cardRev: ci.cardRev, geoSig: geoSigOf(lmap?.holes), engine: ASSOC_ENGINE, status: rep ? rep.status : "unknown", holes: Array.isArray(lmap?.holes) ? lmap.holes.length : 0, verified: byAdmin && !!Number(lrow.verified), earlierVerified: !!Number(lrow.verified) })); } catch { /* */ }
      return { row: sql.exec(sel, key).toArray()[0], migrated: true, via, reason: dec.reason };
    }
    return { row: null, migrated: false, via: "none", reason: lastReason };
  }

  // PAR9 — trust verdict for a stored row (or an incoming card) and its compact stored form.
  static trustOf(holes: any, tees: any, provenance: any, verified: any, candidates?: any, corrlog?: any): CardTrust {
    const pj = (v: any, d: any) => { if (typeof v !== "string") return v ?? d; try { return JSON.parse(v); } catch { return d; } };
    return assessCard({ holes: pj(holes, []) || [], tees: pj(tees, null) || [] }, { provenance, verified: !!Number(verified), candidates: pj(candidates, null), corrections: pj(corrlog, null) });
  }
  // P12 §3 — one course's administrative state, derived from stored columns only.
  static adminRow(r: any, maps: any[], conflicts: number) {
    let holes: any[] = []; let tees: any[] = []; try { holes = JSON.parse(r.holes || "[]"); } catch { /* */ } try { tees = r.tees ? JSON.parse(r.tees) : []; } catch { /* */ }
    let audit: any = null; try { audit = r.audit ? JSON.parse(r.audit) : null; } catch { /* */ }
    let scan: string[] = []; try { scan = r.scan_issues ? JSON.parse(r.scan_issues) : []; } catch { /* */ }
    let ext: any = {}; try { ext = r.ext_ids ? JSON.parse(r.ext_ids) : {}; } catch { /* */ }
    const nines = [...new Set(holes.map((h: any) => String(h?.nine || "")).filter(Boolean))];
    const n = holes.length, parsOk = n > 0 && holes.every((h: any) => Number(h?.par) >= 3 && Number(h?.par) <= 6);
    const teeN = Array.isArray(tees) ? tees.length : 0;
    const yardsOk = teeN > 0 ? tees.every((t: any) => Array.isArray(t?.holes) && t.holes.length === n && t.holes.every((h: any) => Number(h?.yards) > 0)) : n > 0 && holes.every((h: any) => Number(h?.yards) > 0);
    const st = audit?.status || null; // verified | consistent | review | invalid (the scorecard trust stamp)
    const cardStatus = !n || !parsOk || ![9, 18, 27, 36].includes(n) ? "incomplete" : st === "review" || st === "invalid" || scan.length ? "review" : yardsOk ? "complete" : "incomplete";
    // P13 — the one status people read (Verified / Complete / Usable / Needs attention) and what is missing
    const cl = cardLevel({ holes, tees, verified: !!Number(r.verified), status: st, doubt: (audit?.holes || []).map((h: any) => Number(h.num)), scan: scan.length });
    // the hole the first open question is about: a box with two pars, or a par that is missing. Needs Review opens the scorecard there.
    const q = tees.flatMap((t: any) => openPars(t?.holes))[0] || openPars(holes)[0] || (n && !parsOk ? holes.find((h: any) => !(Number(h?.par) >= 3 && Number(h?.par) <= 6)) : null), ask = q ? { hole: Number(q.num), ...(q.nine ? { nine: String(q.nine) } : {}) } : null;
    // a scorecard software read, waiting to be compared: how many questions, and where the first one is
    let wait: any = null; try { const l = asked(r.asked ? JSON.parse(r.asked).ask : null), f = l.find((a) => a.hole) || l[0]; if (f) wait = { n: l.length, ...(f.hole ? { hole: f.hole } : {}), ...(f.layout ? { nine: f.layout } : {}), ...(f.tee ? { tee: f.tee } : {}) }; } catch { /* unreadable: the scorecard page says so */ }
    const whole = maps.find((m) => !m.layout) || null, best = whole || maps[0] || null;
    const want = nines.length ? 18 : n;
    const mapStatus = !best ? "none" : best.verified ? "verified" : best.holes != null && want && best.holes < want ? "partial" : "complete";
    const located = r.lat != null && r.lng != null;
    const review: string[] = [];
    if (cardStatus === "review") review.push("scorecard");
    if (!located) review.push("location");
    if (best && best.assoc && (best.assoc.status === "mismatch" || best.assoc.status === "review")) review.push("map");
    if (conflicts) review.push("identity");
    return { id: r.id, name: r.name, where: r.where_txt || "", plays: Number(r.plays) || 0, version: Number(r.version) || 1, archived: Number(r.archived) === 1, draft: Number(r.archived) === 2, ext: ext || {},
      holes: n, nines, tees: teeN, layout: nines.length ? `${nines.length} nines` : n ? `${n} holes` : "no holes",
      located, coordSrc: r.coord_src || null, lat: r.lat ?? null, lng: r.lng ?? null, providers: Object.keys(ext || {}),
      card: { status: cardStatus, level: cl.level, missing: cl.missing.slice(0, 4), ...(ask ? { ask } : {}), ...(wait ? { wait } : {}), verified: !!Number(r.verified), trust: st, provenance: r.provenance || null, issues: (audit?.codes || []).length + scan.length },
      map: { status: mapStatus, holes: best?.holes ?? null, want, verified: !!best?.verified, provenance: best?.provenance || null, version: best?.version || null, updated: best?.updated || null, layouts: maps.length, assoc: best?.assoc?.status && best.assoc.status !== "unknown" ? best.assoc.status : null, assocNote: best?.assoc?.summary || null },
      conflicts, review };
  }
  /** Names the scorecard exactly as it is stored, with whether somebody has an unfinished one beside it. */
  static cardSeal(x: { holes: any[]; tees: any[]; defaultTee: string | null; verified: boolean; unfinished?: any }): string { return mark([x.holes, x.tees, x.defaultTee, x.verified, x.unfinished ? [String(x.unfinished.by || ""), Number(x.unfinished.at) || 0] : null]); }
  static auditJson(t: CardTrust): string {
    return JSON.stringify({ status: t.status, confidence: t.confidence, parErrors: t.parErrors, holes: t.holes.filter((h) => h.status === "suspect" || h.status === "unknown").map((h) => ({ num: h.num, nine: h.nine, par: h.par, why: h.reasons.slice(0, 2) })).slice(0, 27),
      codes: [...new Set(t.issues.filter((i) => i.severity !== "info").map((i) => i.code))], summary: t.summary.slice(0, 240), at: Date.now() });
  }
  // P12 round 3 — the scorecard a shared map of this course is judged against, with its content revision. `card` is
  // non-null only for an AUTHORITATIVE whole-course scorecard with at least three holes; every other state is "not
  // validated" (never "valid"): absent, golfer-created, a selection of nines, or too little to judge.
  // QA4 — the identity key of a catalog course (see holeAssoc identityFor): its name and coordinate. When the
  // coordinate may have been derived from the name (a geocode, an estimate, or an older record that does not say), the
  // key says so (unplacedKey): a place found by looking the name up cannot confirm the name. A selection of nines has no key (its loops are assigned).
  idKeyOf(cid: string, layout: string | null = null): string | null {
    if (layout) return null;
    const r: any = this.ctx.storage.sql.exec("SELECT name,lat,lng,coord_src FROM courses WHERE id = ?", cid).toArray()[0];
    if (!r || r.lat == null || r.lng == null) return null; const key = identityKey(r.name, r.lat, r.lng);
    return ["admin", "geometry", "provider", "user"].includes(String(r.coord_src || "")) ? key : unplacedKey(key); // (the source was not recorded before 2026-12: the name still counts, the place does not)
  }
  /** P13 (owner: no written explanation for a routine correction) — what an administrator typed, or a plain factual
   *  description of the action. Who, when, the values before and after and the revision are recorded in every case. It
   *  never claims that a source was checked: evidence is only ever what the administrator entered. */
  static note(given: any, auto: string, max = 200): string { const v = String(given ?? "").trim().slice(0, max); return v || auto.slice(0, max); }
  static changeNote(changes: any[], verb: string): string {
    const by = new Map<string, number[]>(); for (const c of changes || []) { const f = String(c.field || "").replace(/-/g, " "); const l = by.get(f) || []; if (c.ref != null && !l.includes(Number(c.ref))) l.push(Number(c.ref)); by.set(f, l); }
    const parts = [...by.entries()].slice(0, 6).map(([f, l]) => (l.length ? `${f} (hole${l.length > 1 ? "s" : ""} ${l.slice(0, 18).join(", ")})` : f)); return parts.length ? `${verb}: ${parts.join("; ")}` : verb;
  }
  /** P13 — the administrator saw that these holes disagree with the scorecard and published them anyway: their
   *  distances are shown, for exactly this scorecard revision and geometry (activeResolutions). */
  acceptHoles(key: string, by: string, reason: string): number[] {
    const sql = this.ctx.storage.sql; const row: any = sql.exec("SELECT map,verified,validation,resolved FROM holemaps WHERE coordkey = ?", key).toArray()[0]; if (!row) return [];
    const it = this.integrityOf(key, { ...row, validation: null }); if (!it || !it.hold.length) return [];
    let list: HoleResolution[] = []; try { list = row.resolved ? JSON.parse(row.resolved) : []; } catch { list = []; }
    const next = [...list, ...it.hold.map((hole: number) => ({ hole, cardRev: it.cardRev, geoSig: it.geoSig, by, reason, evidence: "", at: Date.now() }))].slice(-60);
    sql.exec("UPDATE holemaps SET resolved = ? WHERE coordkey = ?", JSON.stringify(next), key); return it.hold;
  }
  /** assocReport options for a stored / incoming map of a catalog identity. */
  assocOpt(cid: string, layout: string | null, map: any): { numberedFromCard: boolean; identity: Identity } {
    return { numberedFromCard: !!(map?.numbering && map.numbering.by === "card"), identity: identityFor(map, this.idKeyOf(cid, layout)) };
  }
  cardInfo(cid: string, layout: string | null): { state: "authoritative" | "not-authoritative" | "absent" | "layout"; card: CardHole[] | null; cardRev: string | null; n: number; auth: boolean } {
    const c: any = this.ctx.storage.sql.exec("SELECT holes,tees,provenance,verified FROM courses WHERE id = ?", cid).toArray()[0];
    if (!c) return { state: "absent", card: null, cardRev: null, n: 0, auth: false };
    let ch: any[] = [], ct: any = null; try { ch = JSON.parse(c.holes || "[]"); ct = c.tees ? JSON.parse(c.tees) : null; } catch { ch = []; ct = null; }
    if (!Array.isArray(ch)) ch = [];
    const unit = this.cardUnit(cid); const auth = CourseCatalog.authoritative(c), cardRev = CourseCatalog.cardRev(ch, ct, unit);
    if (!ch.length) return { state: "absent", card: null, cardRev, n: 0, auth };
    let n = ch.length;
    if (layout) { const want = new Set(layout.slice(2).split("+")); n = ch.filter((h: any) => want.has(String(h?.nine ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16))).length; }
    if (layout || ch.some((h: any) => h && h.nine != null && h.nine !== "")) {
      // P12R3 — a selection of nines is validated ONLY when an administrator has said which OpenStreetMap loop each of
      // its nines is (looplink) and the course's scorecard is authoritative: the layout's card is then the two nines'
      // rows in play order (1-9, 10-18). Without that it stays "layout": not validated, never banked.
      const lc = layout && auth ? this.layoutCard(cid, layout, ch, ct) : null;
      if (lc) return { state: "authoritative", card: lc.length >= 3 ? lc : null, cardRev, n, auth };
      return { state: "layout", card: null, cardRev, n, auth };
    }
    // P13 — the stored scorecard is used as evidence whoever entered it (`state` still says where it stands): it only
    // ever confirms a map by the distances measured on the ground, and a card nobody confirmed is no reason to discard it.
    const card = cardFromRecord(ch, ct, { unit });
    return { state: auth ? "authoritative" : "not-authoritative", card: card.length >= 3 ? card : null, cardRev, n, auth };
  }
  // P12R3 — the unit recorded for a course's scorecard distances ("yd" / "m"), or null. A recorded unit is also
  // stamped on every tee of the record; a record with no tee list has only this column.
  cardUnit(cid: string): "yd" | "m" | null { try { const r: any = this.ctx.storage.sql.exec("SELECT card_unit FROM courses WHERE id = ?", cid).toArray()[0]; return declaredUnit({ unit: r?.card_unit }); } catch { return null; } }
  // the scorecard revision: a unit recorded on a record with no tee list is part of what the yardages mean
  static cardRev(holes: any[], tees: any, unit: string | null): string { const base = cardRevOf(holes, tees); return unit && !(Array.isArray(tees) ? tees : []).some((t: any) => declaredUnit(t)) ? `${base}~${unit}` : base; }
  // P12R3 — nine -> OpenStreetMap loop assignments of one course ("" = the whole course).
  loopLinks(cid: string): Map<string, { loop: string; label: string; start: [number, number] | null; by: string; at: number; reason: string }> {
    const out = new Map<string, any>();
    try { for (const r of this.ctx.storage.sql.exec("SELECT nine,loop,label,start_lat,start_lng,by_txt,at,reason FROM looplink WHERE cid = ?", cid).toArray() as any[]) out.set(String(r.nine), { loop: String(r.loop), label: String(r.label || r.loop), start: r.start_lat != null && r.start_lng != null ? [Number(r.start_lat), Number(r.start_lng)] : null, by: String(r.by_txt || ""), at: Number(r.at) || 0, reason: String(r.reason || "") }); } catch { /* */ }
    return out;
  }
  static nineKey(v: any): string { return String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16); }
  // The scorecard rows of a layout "n:a+b": nine a as holes 1-9, nine b as 10-18 (every tee the same way). null unless
  // every nine of the layout is assigned to a loop and has exactly nine rows.
  layoutCard(cid: string, layout: string, ch: any[], ct: any): CardHole[] | null {
    const nines = layout.slice(2).split("+").filter(Boolean); if (!nines.length) return null;
    const links = this.loopLinks(cid); if (!nines.every((n) => links.has(n))) return null;
    const compose = (rows: any[]): any[] | null => { const out: any[] = [];
      for (let j = 0; j < nines.length; j++) { const part = (Array.isArray(rows) ? rows : []).filter((h: any) => CourseCatalog.nineKey(h?.nine) === nines[j]).slice().sort((a: any, b: any) => (Number(a?.num) || 0) - (Number(b?.num) || 0)); if (part.length !== 9) return null; part.forEach((h: any, i: number) => { const { nine: _n, ...rest } = h; out.push({ ...rest, num: j * 9 + i + 1 }); }); }
      return out; };
    const holes = compose(ch); if (!holes) return null;
    const tees = (Array.isArray(ct) ? ct : []).map((t: any) => { const hs = compose(t?.holes); return hs ? { ...t, holes: hs } : null; }).filter(Boolean);
    return cardFromRecord(holes, tees.length ? tees : null, { unit: this.cardUnit(cid) });
  }
  // The integrity of one saved id-keyed map NOW: which scorecard revision and geometry it stands on, the verdict, the
  // holes the scorecard contradicts, the ones an administrator resolved for exactly this revision pair, and the holes
  // whose guidance must be withheld. A stored stamp is honoured only while cardRev + geoSig + engine all match;
  // otherwise the map is judged again here (stamp "stale" / "none") before it is reported as validated. Read-only.
  integrityOf(key: string, row: any): any {
    const idn = CourseCatalog.identOf(key); if (!idn || !row) return null;
    const ci = this.cardInfo(idn.cid, idn.layout);
    let map: any = null; try { map = typeof row.map === "string" ? JSON.parse(row.map) : row.map; } catch { /* */ }
    const holes = Array.isArray(map?.holes) ? map.holes : [], geoSig = geoSigOf(holes), verified = !!Number(row.verified);
    let stored: any = null; try { stored = row.validation ? JSON.parse(row.validation) : null; } catch { /* */ }
    const stamp = !stored ? "none" : validationCurrent(stored, ci.cardRev, geoSig) && stored.cardState === ci.state ? "current" : "stale";
    let status = "unknown", conflict: number[] = [], validated = false; const tiedAdmin = adminPublished(map);
    const idFor = () => identityFor(map, this.idKeyOf(idn.cid, idn.layout));
    if (!ci.card) validated = !verified && ci.state !== "layout" && wholeCourseMap(map, idFor()); // no scorecard: the map stands on its own identity evidence
    else {
      if (stamp === "current" && typeof stored.status === "string" && Array.isArray(stored.hold) && !(stored.ident && !verified && ![true, "person"].includes(this.assocOpt(idn.cid, idn.layout, map).identity as any))) { status = stored.status; conflict = stored.hold.map(Number); validated = stored.validated === true; }
      else { const rep = assocReport(holes, ci.card, verified ? undefined : this.assocOpt(idn.cid, idn.layout, map)); status = rep.status; conflict = holesToHold(rep); validated = rep.validated === true; }
    }
    let rl: HoleResolution[] = []; try { rl = row.resolved ? JSON.parse(row.resolved) : []; } catch { rl = []; }
    const resolved = verified || tiedAdmin ? activeResolutions(rl, ci.cardRev, geoSig, geoSigV1Of(holes)).filter((h) => conflict.includes(h)) : []; // also a resolution signed by a build that did not sign tee boxes
    const hold = conflict.filter((h) => !resolved.includes(h));
    return { cardState: ci.state, card: ci.card, cardRev: ci.cardRev, geoSig, engine: ASSOC_ENGINE, status, conflict, resolved, hold, stamp,
      validatedAgainst: stored ? { cardRev: stored.cardRev || null, geoSig: stored.geoSig || null, engine: stored.engine ?? null, at: stored.at || null } : null,
      validated: validated && !(map && map.ambiguous) };
  }
  // ---- P12R3 mapping workflow: draft -> preview -> publish -> revisions ------------------------------------------
  // A draft hole list as the workspace sends it, validated to the stored shapes. `o` is the number the hole has in the
  // published map the draft started from (null for a hole added in the draft). Optional, backward-compatible extras:
  // `marks` (bunker / water / fairway as a single point or a polyline) and `teePts` (one point per scorecard tee set,
  // published into the existing hole.teeSets). Readers that do not know them ignore them.
  static cleanDraftHoles(input: any): { holes?: any[]; error?: string; ref?: number; field?: string } {
    if (!Array.isArray(input) || input.length > 36) return { error: "bad-draft" };
    const pt = (v: any) => Array.isArray(v) && v.length === 2 && v.every((x: any) => Number.isFinite(Number(x))) && Math.abs(Number(v[0])) <= 90 && Math.abs(Number(v[1])) <= 180 ? [Number(Number(v[0]).toFixed(7)), Number(Number(v[1]).toFixed(7))] : null;
    const pts = (v: any, min: number, max: number): number[][] | null => { if (!Array.isArray(v) || v.length < min || v.length > max) return null; const o = v.map(pt); return o.every(Boolean) ? (o as number[][]) : null; };
    const rings = (v: any, maxN: number): number[][][] | null => { if (v == null) return []; if (!Array.isArray(v) || v.length > maxN) return null; const o = v.map((r: any) => pts(r, 3, 400)); return o.every(Boolean) ? (o as number[][][]) : null; };
    const out: any[] = []; const seen = new Set<number>(), seenO = new Set<number>();
    for (const h of input) {
      const ref = Number(h?.ref); if (!Number.isInteger(ref) || ref < 1 || ref > 36) return { error: "bad-hole", ref: h?.ref };
      if (seen.has(ref)) return { error: "renumber-collision", ref }; seen.add(ref);
      const bad = (field: string) => ({ error: field === "tee" || field === "greenC" ? "bad-point" : "bad-shape", ref, field });
      const o = h.o == null ? null : Number(h.o); if (o != null && (!Number.isInteger(o) || o < 1 || o > 36 || seenO.has(o))) return { error: "bad-hole", ref }; if (o != null) seenO.add(o);
      const tee = h.tee == null ? null : pt(h.tee); if (h.tee != null && !tee) return bad("tee");
      const greenC = h.greenC == null ? null : pt(h.greenC); if (h.greenC != null && !greenC) return bad("greenC");
      const line = h.line == null || (Array.isArray(h.line) && h.line.length === 0) ? [] : pts(h.line, 2, 60); if (!line) return bad("line");
      const green = h.green == null ? null : pts(h.green, 3, 400); if (h.green != null && !green) return bad("green");
      const tees = rings(h.tees, 12); if (!tees) return bad("tees");
      const fairways = rings(h.fairways, 12); if (!fairways) return bad("fairways");
      const rough = h.rough === undefined ? undefined : rings(h.rough, 24); if (rough === null) return bad("rough"); // undefined: an editor that does not know rough; it stays as published
      if (h.none != null && (!Array.isArray(h.none) || h.none.some((k: any) => !["bunker", "water", "fairway", "rough", "teebox"].includes(k)))) return bad("none"); // a person says there is none on this hole
      if (h.hazards != null && (!Array.isArray(h.hazards) || h.hazards.length > 60)) return bad("hazards");
      const hazards: any[] = [];
      for (const z of h.hazards || []) { const poly = pts(z?.poly, 3, 400); if (!poly || (z.kind !== "bunker" && z.kind !== "water")) return bad("hazards"); const holes = z.holes == null ? [] : rings(z.holes, 40); if (!holes) return bad("hazards"); hazards.push({ kind: z.kind, poly, ...(holes.length ? { holes } : {}) }); }
      if (h.marks != null && (!Array.isArray(h.marks) || h.marks.length > 60)) return bad("marks");
      const marks: any[] = [];
      for (const m of h.marks || []) { const mp = pts(m?.pts, 1, 60); if (!mp || !["bunker", "water", "fairway"].includes(m.kind)) return bad("marks"); marks.push({ kind: m.kind, geom: mp.length === 1 ? "point" : "line", pts: mp }); }
      const teePts: Record<string, number[]> = {};
      if (h.teePts != null) {
        if (typeof h.teePts !== "object" || Array.isArray(h.teePts) || Object.keys(h.teePts).length > 12) return bad("teePts");
        for (const [k, v] of Object.entries(h.teePts)) { const name = String(k).trim().slice(0, 40); const c = pt(v); if (!name || !c) return bad("teePts"); teePts[name] = c; }
      }
      // `prop`: this hole was placed by GS2 (src/lib/courseSolver.ts) and nobody has looked at it yet. `sure`: the scorecard's distances leave no other place for it.
      let prop: any; if (h.prop != null) { const why = Array.isArray(h.prop.why) ? h.prop.why.filter((x: any) => typeof x === "string").slice(0, 6).map((x: string) => x.slice(0, 160)) : null, ol = h.prop.other == null ? undefined : pts(h.prop.other.line, 2, 60); if (!why || ol === null) return bad("prop"); prop = { sure: h.prop.sure === true, why, ...(ol ? { other: { line: ol, yards: Number.isFinite(Number(h.prop.other.yards)) ? Math.round(Number(h.prop.other.yards)) : null } } : {}) }; }
      out.push({ ...(prop ? { prop } : {}), ...(prop || h.built === true ? { built: true } : {}), ref, o, par: Number.isFinite(Number(h.par)) && h.par != null ? Number(h.par) : null, tee, greenC, line, green, tees, fairways, ...(rough !== undefined ? { rough } : {}), hazards, marks, teePts, ...(h.none != null ? { none: [...new Set(h.none as string[])] } : {}), ...(((g) => (Object.keys(g).length ? { gps: g } : {}))(stillThere(h.gps, { tee, greenC, teePts }))) });
    }
    return { holes: out };
  }
  // The map a draft would publish: each draft hole laid over the published hole it came from (fields the workspace
  // does not edit are kept), plus a summary of what changes. Pure; writes nothing.
  /** Course outlines as an administrator draws them: up to 12 rings. undefined = nothing was said about it, null = not a set of rings. */
  static cleanOutline(v: any): number[][][] | null | undefined {
    if (v === undefined) return undefined; if (v === null) return []; if (!Array.isArray(v) || v.length > 12) return null;
    const out = v.map((r: any) => (Array.isArray(r) && r.length >= 3 && r.length <= 1500 && r.every((p: any) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180) ? r.map((p: any) => [Number(p[0].toFixed(7)), Number(p[1].toFixed(7))]) : null));
    return out.every(Boolean) ? (out as number[][][]) : null;
  }
  static buildFromDraft(published: any, draft: any[], idn: MapIdent | null, outline?: number[][][]): { map: any; changes: any[] } {
    const map: any = published && typeof published === "object" ? JSON.parse(JSON.stringify(published)) : { available: false, holes: [], ...(idn ? { cid: idn.cid, layout: idn.layout } : {}) };
    const old: any[] = Array.isArray(map.holes) ? map.holes : []; const byRef = new Map<number, any>(old.filter((h: any) => Number.isFinite(Number(h?.ref))).map((h: any) => [Number(h.ref), h]));
    const changes: any[] = []; const J = (v: any) => JSON.stringify(v ?? null); const kept = new Set<number>();
    const cen = (r: number[][]) => [Number((r.reduce((a, p) => a + p[0], 0) / r.length).toFixed(7)), Number((r.reduce((a, p) => a + p[1], 0) / r.length).toFixed(7))];
    const r7 = (v: any): any => Array.isArray(v) ? v.map(r7) : typeof v === "number" ? Number(v.toFixed(7)) : v;
    const holes: any[] = [];
    for (const d of draft) {
      const src = d.o != null ? byRef.get(d.o) : null; if (src) kept.add(d.o);
      const h: any = src ? src : { ref: d.ref, par: d.par ?? null, line: [], fairways: [], tees: [], hazards: [] };
      let touched = false; const ref = d.ref;
      if (!src) { changes.push({ ref, field: "hole", to: "added" }); touched = true; }
      else if (Number(src.ref) !== ref) { changes.push({ ref, field: "number", from: Number(src.ref), to: ref }); h.ref = ref; touched = true; }
      const set = (key: string, field: string, val: any, show: (v: any) => any) => { if (J(r7(h[key])) === J(val)) return; changes.push({ ref, field, ...(key === "tee" || key === "greenC" ? { from: h[key] ?? null } : {}), to: show(val) }); if (val == null && key !== "green") delete h[key]; else h[key] = val; touched = true; };
      set("tee", "tee", d.tee, (v) => v ?? "removed");
      set("greenC", "green", d.greenC, (v) => v ?? "removed");
      if (J(r7(Array.isArray(h.line) ? h.line : [])) !== J(d.line)) { changes.push({ ref, field: "centerline", to: `${d.line.length} points` }); h.line = d.line; touched = true; }
      if (J(r7(Array.isArray(h.green) && h.green.length >= 3 ? h.green : null)) !== J(d.green)) { changes.push({ ref, field: "green-shape", to: d.green ? `${d.green.length} points` : "removed" }); h.green = d.green; touched = true; }
      if (J(r7(Array.isArray(h.tees) ? h.tees : [])) !== J(d.tees)) { changes.push({ ref, field: "tee-boxes", to: d.tees.length }); h.tees = d.tees; touched = true; }
      if (J(r7(Array.isArray(h.fairways) ? h.fairways : [])) !== J(d.fairways)) { changes.push({ ref, field: "fairways", to: d.fairways.length }); h.fairways = d.fairways; touched = true; }
      if (d.rough !== undefined && J(r7(Array.isArray(h.rough) ? h.rough : [])) !== J(d.rough)) { changes.push({ ref, field: "rough", to: d.rough.length }); h.rough = d.rough; touched = true; }
      if (d.none !== undefined && J([...(Array.isArray(h.none) ? h.none : [])].sort()) !== J([...d.none].sort())) { changes.push({ ref, field: "none-here", to: d.none.join(", ") || "unknown" }); if (d.none.length) h.none = d.none; else delete h.none; touched = true; }
      if (J(r7((Array.isArray(h.hazards) ? h.hazards : []).map((z: any) => ({ kind: z.kind, poly: z.poly, ...(z.holes?.length ? { holes: z.holes } : {}) })))) !== J(d.hazards)) { changes.push({ ref, field: "hazards", to: d.hazards.length }); h.hazards = d.hazards.map((z: any) => ({ ...z, c: cen(z.poly) })); touched = true; }
      if (J(r7(Array.isArray(h.marks) ? h.marks : [])) !== J(d.marks)) { changes.push({ ref, field: "marks", to: d.marks.length }); if (d.marks.length) h.marks = d.marks; else delete h.marks; touched = true; }
      const curT: Record<string, any> = h.teeSets && typeof h.teeSets === "object" ? h.teeSets : {}; const curPts: Record<string, any> = {};
      for (const [k, v] of Object.entries(curT)) if (v && Array.isArray((v as any).c)) curPts[k] = r7((v as any).c);
      const ord = (o: Record<string, any>) => J(Object.keys(o).sort().map((k) => [k, o[k]]));
      if (ord(curPts) !== ord(d.teePts)) {
        const next: Record<string, any> = {};
        for (const [k, c] of Object.entries(d.teePts)) next[k] = curT[k] && J(r7(curT[k].c)) === J(c) ? curT[k] : { c, box: null, verified: true, src: "admin", at: Date.now() };
        changes.push({ ref, field: "tee-sets", to: Object.keys(next).length }); if (Object.keys(next).length) h.teeSets = next; else delete h.teeSets; touched = true;
      }
      // a point marked by standing on it says so for as long as it is where it was taken
      { const now = stillThere({ ...(h.gps || {}), ...(d.gps || {}) }, { tee: d.tee, greenC: d.greenC, teePts: d.teePts }), fresh = Object.fromEntries(Object.entries(now).filter(([k, v]) => h.gps?.[k]?.at !== v.at)); if (Object.keys(fresh).length) { changes.push({ ref, field: "surveyed", to: surveyWords(fresh) }); touched = true; } if (Object.keys(now).length) h.gps = now; else delete h.gps; }
      if (touched && d.built) h.built = true; // how it came: proposed by GS2 from the scorecard and the map, accepted by a person
      if (touched) { h.adminEdited = true; delete h.coverage; if (Array.isArray(h.tee) && Array.isArray(h.greenC)) h.teeToGreenYds = Math.round(haversineM(h.tee[0], h.tee[1], h.greenC[0], h.greenC[1]) * 1.09361); else delete h.teeToGreenYds; }
      holes.push(h);
    }
    for (const [ref] of byRef) if (!kept.has(ref)) changes.push({ ref, field: "hole", to: "removed" });
    if (outline !== undefined && J(r7(Array.isArray(map.boundary) ? map.boundary : [])) !== J(outline)) { changes.push({ field: "boundary", to: outline.length ? `${outline.reduce((s, r) => s + r.length, 0)} points` : "removed" }); if (outline.length) map.boundary = outline; else delete map.boundary; }
    holes.sort((a, c) => Number(a.ref) - Number(c.ref)); map.holes = holes; map.available = holes.some((h: any) => Array.isArray(h.greenC));
    return { map, changes };
  }
  // A hole a PERSON changed: a golfer pin an administrator accepted or an administrator's own pin (_teeProv / _greenProv),
  // a workspace edit (adminEdited) or a confirmed tee association (teeSets).
  static personMade(h: any): boolean { return !!h && (!!h._teeProv || !!h._greenProv || h._prov === "crowd" || h.adminEdited === true || (!!h.teeSets && typeof h.teeSets === "object" && Object.keys(h.teeSets).length > 0)); }
  // The version a map row written now must exceed: the highest version its revision history already holds.
  private versionFloor(key: string): number { try { return Number((this.ctx.storage.sql.exec("SELECT MAX(version) AS v FROM maprev WHERE coordkey = ?", key).toArray()[0] as any)?.v) || 0; } catch { return 0; } }
  // After a loop re-assignment dropped a map (see /looplink): lay the person-made ends listed on that revision over the
  // matching holes of the new build. Returns the hole numbers carried (the caller re-validates before using the result).
  private carryPersonEnds(key: string, incoming: any): { map: any; carried: number[]; rev: number } | null {
    const last: any = this.ctx.storage.sql.exec("SELECT id,op,override,map FROM maprev WHERE coordkey = ? ORDER BY id DESC LIMIT 1", key).toArray()[0];
    if (!last || last.op !== "loop-reassign") return null;
    let want: number[] = [], old: any = null; try { want = (JSON.parse(last.override || "{}").carry || []).map(Number); old = JSON.parse(last.map); } catch { return null; }
    if (!want.length || !Array.isArray(old?.holes) || !Array.isArray(incoming?.holes)) return null;
    const map = JSON.parse(JSON.stringify(incoming)); const carried: number[] = [];
    for (const ref of want) {
      const oh = old.holes.find((h: any) => Number(h?.ref) === ref), ix = map.holes.findIndex((h: any) => Number(h?.ref) === ref); if (!oh || ix < 0) continue;
      let nh = map.holes[ix], did = false;
      if (oh.adminEdited === true) { nh = JSON.parse(JSON.stringify(oh)); did = true; }
      else {
        for (const [end, ck] of [["tee", "tee"], ["green", "greenC"]] as const) { if (!oh[`_${end}Prov`] || !Array.isArray(oh[ck])) continue; nh[ck] = oh[ck]; for (const f of ["Prov", "Conf", "Corr", "At"]) if (oh[`_${end}${f}`] !== undefined) nh[`_${end}${f}`] = oh[`_${end}${f}`]; did = true; }
        if (oh.teeSets && !nh.teeSets) { nh.teeSets = oh.teeSets; did = true; }
        if (did && Array.isArray(nh.tee) && Array.isArray(nh.greenC)) nh.teeToGreenYds = Math.round(haversineM(nh.tee[0], nh.tee[1], nh.greenC[0], nh.greenC[1]) * 1.09361);
      }
      if (did) { map.holes[ix] = nh; carried.push(ref); }
    }
    return carried.length ? { map, carried, rev: Number(last.id) } : null;
  }
  // The catalog scorecard a whole-course, id-keyed map is judged against (null for composed nines or an unknown course).
  private mapCardFor(key: string): { card: CardHole[] | null; authoritative: boolean } {
    const idn = CourseCatalog.identOf(key); if (!idn) return { card: null, authoritative: false };
    // P12R3 (review) — ONE card for a map, whoever asks: when the golfer path judges this key against an authoritative
    // card (a whole course, or a selection of nines whose loops an administrator assigned), publish / restore and the
    // stored diagnostic judge it against the same card, so the override and the revision's verdict apply to it too.
    try { const ci = this.cardInfo(idn.cid, idn.layout); if (ci.card) return { card: ci.card, authoritative: ci.state === "authoritative" }; } catch { /* fall through */ }
    if (idn.layout) return { card: null, authoritative: false };
    const c: any = this.ctx.storage.sql.exec("SELECT holes,tees,provenance,verified FROM courses WHERE id = ?", idn.cid).toArray()[0]; if (!c) return { card: null, authoritative: false };
    let ch: any[] = [], ct: any = null; try { ch = JSON.parse(c.holes || "[]"); ct = c.tees ? JSON.parse(c.tees) : null; } catch { /* */ }
    if (ch.some((h: any) => h && h.nine)) return { card: null, authoritative: false };
    const card = cardFromRecord(ch, ct, { unit: this.cardUnit(idn.cid) }); return { card: card.length >= 3 ? card : null, authoritative: CourseCatalog.authoritative(c) };
  }
  // Every published revision is kept. Before the first workflow write on a map that predates revisions, the map as it
  // stands is snapshotted too, so the earliest state can always be restored.
  private revPair(key: string, mapTxt: any): { cardRev: string | null; geoSig: string | null } {
    const idn = CourseCatalog.identOf(key); let holes: any[] | null = null; try { const m = typeof mapTxt === "string" ? JSON.parse(mapTxt) : mapTxt; holes = Array.isArray(m?.holes) ? m.holes : null; } catch { /* */ }
    let cardRev: string | null = null; try { cardRev = idn ? this.cardInfo(idn.cid, idn.layout).cardRev : null; } catch { /* */ }
    return { cardRev, geoSig: holes ? geoSigOf(holes) : null };
  }
  private revBaseline(key: string) {
    const sql = this.ctx.storage.sql;
    const row: any = sql.exec("SELECT map, version, verified, provenance, updated FROM holemaps WHERE coordkey = ?", key).toArray()[0]; if (!row) return;
    const v = Number(row.version) || 1;
    if (sql.exec("SELECT 1 FROM maprev WHERE coordkey = ? AND version = ?", key, v).toArray().length) return;
    let n = 0; try { n = (JSON.parse(row.map).holes || []).length; } catch { /* */ }
    // (the baseline's scorecard revision is not known — only today's is — so only its geometry signature is recorded)
    sql.exec("INSERT INTO maprev (coordkey,version,at,by_txt,op,reason,evidence,override,verified,assoc,nholes,from_rev,map,card_rev,geo_sig) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", key, v, Number(row.updated) || Date.now(), String(row.provenance || "system"), "baseline", "The map as it stood before this revision history began", "", "", Number(row.verified) ? 1 : 0, null, n, null, row.map, null, this.revPair(key, row.map).geoSig);
  }
  private revSnap(key: string, m: { by: string; op: string; reason: string; evidence?: string; override?: string; assoc?: any; fromRev?: number | null }) {
    const sql = this.ctx.storage.sql;
    const row: any = sql.exec("SELECT map, version, verified FROM holemaps WHERE coordkey = ?", key).toArray()[0]; if (!row) return;
    let n = 0; try { n = (JSON.parse(row.map).holes || []).length; } catch { /* */ }
    const pair = this.revPair(key, row.map);
    sql.exec("INSERT INTO maprev (coordkey,version,at,by_txt,op,reason,evidence,override,verified,assoc,nholes,from_rev,map,card_rev,geo_sig) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", key, Number(row.version) || 1, Date.now(), String(m.by || "admin").slice(0, 60), m.op, m.reason, m.evidence || "", m.override || "", Number(row.verified) ? 1 : 0, m.assoc ? JSON.stringify(m.assoc) : null, n, m.fromRev ?? null, row.map, pair.cardRev, pair.geoSig);
  }
  // P12 §2 — the association diagnostic for one id-keyed, whole-course map against the course's own scorecard.
  // Composed-nine layouts are not validated yet (status "unknown"). Writes ONLY the diagnostic column.
  stampMapAssoc(key: string): any {
    const sql = this.ctx.storage.sql;
    const idn = CourseCatalog.identOf(key); if (!idn) return null;
    const row: any = sql.exec("SELECT map FROM holemaps WHERE coordkey = ?", key).toArray()[0]; if (!row) return null;
    const c: any = sql.exec("SELECT holes,tees FROM courses WHERE id = ?", idn.cid).toArray()[0];
    let out: any = { status: "unknown", fails: 0, measured: 0, n: 0, kind: null, at: Date.now() };
    try {
      const map = JSON.parse(row.map); const holes = Array.isArray(map?.holes) ? map.holes : [];
      let ch: any[] = [], ct: any = null; try { ch = JSON.parse(c?.holes || "[]"); ct = c?.tees ? JSON.parse(c.tees) : null; } catch { /* */ }
      out.n = holes.filter((h: any) => Array.isArray(h?.greenC)).length;
      const mc = this.mapCardFor(key).card; // the same card publish / restore and (when authoritative) golfers are judged by
      if (c && mc) {
        const r = assocReport(holes, mc);
        out = { ...out, status: r.status, fails: r.fails, measured: r.measured, kind: r.suggestion ? r.suggestion.kind : null, summary: String(r.suggestion?.detail || r.issues[0] || "").slice(0, 200) };
      }
    } catch { /* unreadable map: unknown */ }
    sql.exec("UPDATE holemaps SET assoc = ? WHERE coordkey = ?", JSON.stringify(out), key);
    // P12 round 3 — the validation stamp: exactly which scorecard revision, geometry and engine this verdict is about.
    try {
      const ci = this.cardInfo(idn.cid, idn.layout); let holes: any[] = []; try { holes = JSON.parse(row.map)?.holes || []; } catch { /* */ }
      let smap: any = null; try { smap = JSON.parse(row.map); } catch { /* */ }
      const rep = ci.card ? assocReport(holes, ci.card, Number(row.verified) ? undefined : this.assocOpt(idn.cid, idn.layout, smap)) : null;
      // (a verdict that rests on identity evidence says so: it is honoured only while that evidence still holds)
      sql.exec("UPDATE holemaps SET validation = ? WHERE coordkey = ?", JSON.stringify({ cardRev: ci.cardRev, geoSig: geoSigOf(holes), engine: ASSOC_ENGINE, status: rep ? rep.status : "unknown", validated: !!rep && rep.validated === true, hold: rep ? holesToHold(rep) : [], cardState: ci.state, ...(rep && rep.proof && rep.proof.kind === "identity" ? { ident: 1 } : {}), at: Date.now() }), key);
    } catch { /* stamp only */ }
    return out;
  }
  // P12R3 (acceptance) — an administrator's geometry is held to the geographic rule a golfer's pin is held to. On a
  // catalog course with a known location, a write that ADDS a position more than PIN_RULES.FAR_M from that location is
  // refused (409 far-from-course) unless the administrator overrides with a reason; the caller records `far` (what
  // lay beyond the limit, how far, and the reason) in the audit entry of the write. A course with no stored location,
  // and a map key that is not a catalog course, are not judged: there is nothing to measure from.
  adminGeoGate(key: string, before: any[] | null, after: any[] | null, override: any): { refuse: Response | null; far: (FarGeo & { override: string }) | null; found: FarGeo | null } {
    const idn = isIdKey(key) ? CourseCatalog.identOf(key) : null; if (!idn) return { refuse: null, far: null, found: null };
    const c: any = this.ctx.storage.sql.exec("SELECT lat,lng FROM courses WHERE id = ?", idn.cid).toArray()[0];
    const at = c && c.lat != null && c.lng != null && c.lat !== "" && c.lng !== "" && validCoord([Number(c.lat), Number(c.lng)]) ? [Number(c.lat), Number(c.lng)] : null;
    const found = at ? farNewGeometry(at, before, after) : null;
    if (!found) return { refuse: null, far: null, found: null };
    const why = override === true ? "confirmed by the administrator" : String(override || "").trim().slice(0, 300);
    if (why.length < GEO_OVERRIDE_MIN) return { found, far: null, refuse: Response.json({ ok: false, error: "far-from-course", reason: "far-from-course", far: found,
      message: `Not saved: hole${found.holes.length === 1 ? "" : "s"} ${found.holes.join(", ") || "?"} would be placed ${(found.maxM / 1000).toFixed(1)} km from this course's stored location (the limit is ${found.limitM / 1000} km). Correct the course's location first, or confirm that this position is right.` }, { status: 409 }) };
    return { refuse: null, found, far: { ...found, override: why } };
  }
  // P12R3 — what a golfer pin for a map key is judged against NOW: the course's catalog coordinate (or, for a course the
  // catalog does not know, the coordinate the pin's round was at), the saved geometry, the scorecard and both revisions.
  suggestCtx(key: string, at: any = null): { idn: MapIdent | null; name: string | null; at: [number, number] | null; holes: any[]; version: number | null; verified: boolean; card: CardHole[] | null; cardState: string; cardRev: string | null; geoSig: string | null; unit: string | null } {
    const sql = this.ctx.storage.sql; const idn = isIdKey(key) ? CourseCatalog.identOf(key) : null;
    const c: any = idn ? sql.exec("SELECT name,lat,lng,holes,tees FROM courses WHERE id = ?", idn.cid).toArray()[0] : null;
    const row: any = sql.exec("SELECT map,version,verified FROM holemaps WHERE coordkey = ?", key).toArray()[0];
    let holes: any[] = []; try { const m = row ? JSON.parse(row.map) : null; holes = Array.isArray(m?.holes) ? m.holes : []; } catch { holes = []; }
    const num = (v: any) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
    const cat: [number, number] | null = c && num(c.lat) != null && num(c.lng) != null ? [Number(c.lat), Number(c.lng)] : null;
    const own: [number, number] | null = Array.isArray(at) && num(at[0]) != null && num(at[1]) != null ? [Number(at[0]), Number(at[1])] : null;
    const ci = idn ? this.cardInfo(idn.cid, idn.layout) : null;
    let unit: string | null = null; try { const ts = c?.tees ? JSON.parse(c.tees) : null; unit = (idn ? this.cardUnit(idn.cid) : null) || (Array.isArray(ts) ? ts.map((t: any) => declaredUnit(t)).find(Boolean) : null) || null; } catch { /* */ }
    return { idn, name: c ? String(c.name) : null, at: cat || own, holes, version: row ? Number(row.version) || 1 : null, verified: !!(row && Number(row.verified)), card: idn ? this.mapCardFor(key).card : null, cardState: ci ? ci.state : "absent", cardRev: ci ? ci.cardRev : null, geoSig: row ? geoSigOf(holes) : null, unit };
  }
  // One suggestion as the administrator reviews it (see /suggestions).
  suggestView(r: any, cache: Map<string, any>): any {
    let body: any = {}; try { body = JSON.parse(r.body); } catch { /* */ }
    const key = String(r.key); let cx = cache.get(key); if (!cx) { cx = this.suggestCtx(key, body.at || null); cache.set(key, cx); }
    const hole = Number(r.hole), tee = body.hasTee ? body.hole?.tee || null : null, green = body.hasGreen ? body.hole?.greenC || null : null;
    const cardRow: any = cx.card ? cx.card.find((c: CardHole) => c.num === hole) || null : null;
    const chk = pinPlausibility({ tee, green, courseAt: cx.at, mapHoles: cx.holes, holeNum: hole, card: cardRow });
    const cur = cx.holes.find((h: any) => Number(h?.ref) === hole) || null;
    const pick = (h: any) => (h ? { ref: Number(h.ref), tee: h.tee || null, greenC: h.greenC || null, line: Array.isArray(h.line) ? h.line.slice(0, 40) : null, par: h.par ?? null } : null);
    const holeGeo = cx.holes.filter((h: any) => Number(h?.ref) === hole), holeSig = geoSigOf(holeGeo);
    // a pin filed under a build that did not sign tee boxes is bound to the same geometry by the earlier signature
    const sameGeo = String(r.geo_sig ?? "") === String(cx.geoSig ?? "") || geoSigMatches(r.geo_sig, cx.holes);
    const bound = { cardRev: r.card_rev || null, geoSig: r.geo_sig || null }, now = { cardRev: cx.cardRev, geoSig: cx.geoSig };
    const staleWhy: string[] = [];
    if (cx.idn) { // a pin for a course the catalog does not know has nothing to go stale against (and cannot be accepted)
      if (r.card_rev == null && r.geo_sig == null && r.hole_sig == null) staleWhy.push("unbound"); // filed by an earlier build
      else { if (String(r.card_rev ?? "") !== String(cx.cardRev ?? "")) staleWhy.push("scorecard"); if (!sameGeo && String(r.hole_sig ?? "") !== holeSig && !geoSigMatches(r.hole_sig, holeGeo)) staleWhy.push("geometry"); }
    }
    const flags = [...new Set([...(chk.ok ? chk.flags : [chk.reason || "implausible", ...chk.flags])])];
    const q = new URLSearchParams(); if (cx.idn?.layout) q.set("layout", cx.idn.layout); q.set("hole", String(hole)); q.set("issue", "pin-suggestion"); q.set("msg", `Golfer pin for hole ${hole}: ${[tee ? "tee" : "", green ? "green" : ""].filter(Boolean).join(" and ")}${chk.m.sepYds != null ? `, ${chk.m.sepYds} yds tee to green` : ""}${chk.m.cardMin != null ? ` (card ${chk.m.cardMin === chk.m.cardMax ? chk.m.cardMin : chk.m.cardMin + "-" + chk.m.cardMax})` : ""}`.slice(0, 240));
    return { id: r.id, key, cid: cx.idn ? cx.idn.cid : null, layout: cx.idn ? cx.idn.layout : null, course: cx.name || body.courseName || null, hole, tee, green, by: r.by_txt, at: r.at, lastAt: Number(r.last_at) || r.at, count: Number(r.n) || 1,
      stale: staleWhy.length > 0, staleWhy, mapChanged: !!cx.idn && !sameGeo, bound, now, flags, measures: chk.m,
      card: cardRow ? { num: hole, par: cardRow.par ?? null, yardsMin: chk.m.cardMin, yardsMax: chk.m.cardMax, state: cx.cardState, unit: cx.unit || "yd" } : cx.cardState === "absent" ? null : { num: hole, par: null, yardsMin: null, yardsMax: null, state: cx.cardState, unit: cx.unit || "yd" },
      existing: pick(cur), around: cx.holes.filter((h: any) => Math.abs(Number(h?.ref) - hole) === 1).map(pick), mapVersion: cx.version, mapVerified: cx.verified, courseAt: cx.at,
      link: cx.idn ? `course/${cx.idn.cid}/map?${q.toString()}` : null };
  }
  stampAudit(id: string) {
    const r: any = this.ctx.storage.sql.exec("SELECT holes,tees,provenance,verified,candidates,corrlog FROM courses WHERE id = ?", id).toArray()[0];
    if (r) this.ctx.storage.sql.exec("UPDATE courses SET audit=? WHERE id=?", CourseCatalog.auditJson(CourseCatalog.trustOf(r.holes, r.tees, r.provenance, r.verified, r.candidates, r.corrlog)), id);
  }

  // P11-5 — coordinate provenance. Rank decides replacement; only INDEPENDENT sources count as identity evidence.
  static COORD_RANK: Record<string, number> = { admin: 6, geometry: 5, provider: 4, user: 3, geocode: 2, estimate: 1 };
  static INDEPENDENT = new Set(["admin", "geometry", "provider"]);
  static coordSrc(v: any): string { const s = String(v || ""); return s in CourseCatalog.COORD_RANK ? s : "user"; }
  /** Store a coordinate only if valid, and only over a missing, lower-ranked one; a verified course's location is changed
   *  only by an admin. Returns true when written. */
  writeCoords(id: string, lat: any, lng: any, src: string): boolean {
    const la = Number(lat), ln = Number(lng);
    if (lat == null || lng == null || !Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180 || (la === 0 && ln === 0)) return false;
    const r: any = this.ctx.storage.sql.exec("SELECT lat, lng, coord_src, verified FROM courses WHERE id = ?", id).toArray()[0];
    if (!r) return false;
    const has = r.lat != null && r.lng != null;
    const rank = (x: any) => CourseCatalog.COORD_RANK[String(x || "")] ?? 2; // legacy NULL ranks with name-derived geocodes
    if (has && Number(r.verified) && src !== "admin") return false;
    if (has && rank(src) <= rank(r.coord_src)) return false;
    this.ctx.storage.sql.exec("UPDATE courses SET lat=?, lng=?, coord_src=? WHERE id=?", la, ln, src, id);
    return true;
  }
  /** Record provider mappings for a course. A (provider, id) already mapped to ANOTHER course is never remapped:
   *  returned as a conflict for the reconciliation queue. */
  /** Record an identity conflict once (same kind + detail) for the admin reconciliation queue. */
  logConflict(kind: string, detail: any) {
    const d = JSON.stringify(detail); const sql = this.ctx.storage.sql;
    if (!sql.exec("SELECT 1 FROM course_conflicts WHERE kind=? AND detail=? AND resolved=0", kind, d).toArray().length)
      sql.exec("INSERT INTO course_conflicts (at, kind, detail) VALUES (?,?,?)", Date.now(), kind, d);
  }
  mapExt(courseId: string, ext: Record<string, string>): { provider: string; extId: string; mappedTo: string }[] {
    const sql = this.ctx.storage.sql; const conflicts: any[] = [];
    for (const [pv, pid] of Object.entries(ext)) {
      const cur: any = sql.exec("SELECT course_id FROM course_ext WHERE provider=? AND ext_id=?", pv, pid).toArray()[0];
      if (cur && cur.course_id !== courseId) { conflicts.push({ provider: pv, extId: pid, mappedTo: cur.course_id }); this.logConflict("provider-mapping-held", { provider: pv, extId: pid, mappedTo: cur.course_id, wanted: courseId }); continue; }
      const other: any = sql.exec("SELECT ext_id FROM course_ext WHERE provider=? AND course_id=?", pv, courseId).toArray()[0];
      if (other && other.ext_id !== pid) { conflicts.push({ provider: pv, extId: pid, mappedTo: courseId }); this.logConflict("provider-second-id", { provider: pv, course: courseId, held: other.ext_id, offered: pid }); continue; }
      if (!cur) sql.exec("INSERT INTO course_ext (provider, ext_id, course_id, at) VALUES (?,?,?,?)", pv, pid, courseId, Date.now());
    }
    const all: any = {}; for (const r of sql.exec("SELECT provider, ext_id FROM course_ext WHERE course_id=?", courseId).toArray() as any[]) all[r.provider] = r.ext_id;
    sql.exec("UPDATE courses SET ext_ids=? WHERE id=?", Object.keys(all).length ? JSON.stringify(all) : null, courseId);
    return conflicts;
  }
  /** Evidence comparing two catalog records, and a verdict: "distinct" (provably different: same provider with
   *  different ids, different hole counts, or > 3 km apart), "likely-same" (same known town AND (a shared provider id, or
   *  the identical card with locations within 3 km)), else "ambiguous" (an admin must confirm). */
  static pairEvidence(a: any, b: any) {
    const pj = (v: any) => { try { return v ? JSON.parse(v) : []; } catch { return []; } };
    const ha = pj(a.holes), hb = pj(b.holes);
    const row = (hs: any[], f: string) => hs.map((h: any) => `${h.nine || ""}${h.num}:${Number(h[f]) || 0}`).join("|");
    const ea = CourseCatalog.extOf(a.ext_ids), eb = CourseCatalog.extOf(b.ext_ids);
    const providerConflict = Object.keys(ea).filter((p) => eb[p] && eb[p] !== ea[p]);
    const sharedProvider = Object.keys(ea).filter((p) => eb[p] && eb[p] === ea[p]);
    const km = kmApart({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng });
    const ta = townKey(a.where_txt), tb = townKey(b.where_txt);
    const sameTown = !!ta && ta === tb;
    const sameHoles = ha.length === hb.length, samePar = sameHoles && row(ha, "par") === row(hb, "par"), sameSi = sameHoles && row(ha, "si") === row(hb, "si");
    const reasons: string[] = [];
    let verdict = "ambiguous";
    if (providerConflict.length) reasons.push(`different ${providerConflict.join("/")} ids`);
    if (!sameHoles) reasons.push(`${ha.length} vs ${hb.length} holes (another layout)`);
    if (km != null && km > CORROBORATE_KM) reasons.push(`${km.toFixed(1)} km apart`);
    if (reasons.length) verdict = "distinct";
    else if (sameTown && (sharedProvider.length || (samePar && sameSi && km != null && km <= CORROBORATE_KM && CourseCatalog.INDEPENDENT.has(String(a.coord_src || "")) && CourseCatalog.INDEPENDENT.has(String(b.coord_src || ""))))) verdict = "likely-same";
    if (verdict !== "distinct") {
      if (!sameTown) reasons.push(ta && tb ? "different towns" : "a town is missing");
      if (km == null) reasons.push("a location is missing");
      else if (km <= CORROBORATE_KM && !(CourseCatalog.INDEPENDENT.has(String(a.coord_src || "")) && CourseCatalog.INDEPENDENT.has(String(b.coord_src || "")))) reasons.push("a location is not independent (geocoded or typed)");
      if (!samePar) reasons.push("par rows differ"); else if (!sameSi) reasons.push("stroke index rows differ");
    }
    const side = (r: any, h: any[]) => ({ id: r.id, name: r.name, where: r.where_txt, lat: r.lat, lng: r.lng, coordSrc: r.coord_src || null, ext: CourseCatalog.extOf(r.ext_ids), holes: h.length, verified: !!Number(r.verified), plays: Number(r.plays) || 0 });
    return { a: side(a, ha), b: side(b, hb), verdict, km: km == null ? null : Math.round(km * 100) / 100, sameTown, samePar, sameSi, sharedProvider, providerConflict, reasons };
  }
  static cardIdentical(aHoles: any[], aTees: any[] | null, bHoles: any[], bTees: any[] | null): boolean {
    const row = (hs: any[]) => (hs || []).map((h: any) => `${h.nine || ""}#${Number(h.num)}:${Number(h.par) || 0}:${Number(h.si) || 0}`);
    const ra = row(aHoles), rb = row(bHoles);
    if (!ra.length || ra.length !== rb.length || ra.join("|") !== rb.join("|")) return false;
    if ([...aHoles, ...bHoles].some((h: any) => !(Number(h.par) >= 3) || !(Number(h.si) >= 1))) return false;
    const ta = (aTees || []).filter((t) => t && t.name), tb = (bTees || []).filter((t) => t && t.name);
    if (ta.length && tb.length) {
      const sig = (t: any) => `${t.name}=${(t.holes || []).map((h: any) => `${h.nine || ""}#${h.num}:${h.par}:${h.si}`).join(",")}`;
      if (ta.map(sig).sort().join("/") !== tb.map(sig).sort().join("/")) return false;
    }
    return true;
  }
  /** P12R §1 — is this record's scorecard AUTHORITATIVE (a provider's, an administrator's, or verified by a person)?
   *  A record a golfer's round, scan or saved custom course created is in the catalog but is not an authority: it can
   *  neither steer nor validate a map every golfer shares. */
  /** Letters and digits of a name in every script (NFKC, lower case): the name's identity beyond the Latin-only key. */
  static nameFull(v: any): string { return String(v ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""); }
  /** The part of a name the Latin-only key cannot see. */
  static nameResidue(v: any): string { return CourseCatalog.nameFull(v).replace(/[a-z0-9]/g, ""); }
  static authoritative(r: any): boolean { return !!Number(r?.verified) || ["provider", "admin", "official", "golfcourseapi", "golfcore"].includes(String(r?.provenance || "").toLowerCase()); }
  /** Follow merged_into to the surviving record (bounded). */
  resolveId(id: string): string {
    // Chains of any length resolve; a cycle (which merges refuse to create) stops at the first repeat.
    let cur = id; const seen = new Set<string>();
    while (!seen.has(cur) && seen.size < 1000) { seen.add(cur); const r: any = this.ctx.storage.sql.exec("SELECT merged_into FROM courses WHERE id = ?", cur).toArray()[0]; if (!r || !r.merged_into || String(r.merged_into).startsWith("~")) return cur; cur = r.merged_into; }
    return cur;
  }
  /** A draft becomes an ordinary course. false = it was none. */
  goLive(id: string, by: string, reason: string): boolean {
    const sql = this.ctx.storage.sql, r: any = sql.exec("SELECT archived FROM courses WHERE id = ?", id).toArray()[0]; if (Number(r?.archived) !== 2) return false;
    sql.exec("UPDATE courses SET archived = 0, merged_into = NULL WHERE id = ?", id);
    try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), "course-publish", `cid:${id}`, by === "system" ? "system" : "admin", by, JSON.stringify({ reason })); } catch { /* */ }
    return true;
  }
  /** A preview is bound to the exact state of both records: any change in between makes it stale. */
  static mergeToken(S: any, A: any): string {
    const sig = [S.id, S.version, S.ext_ids, S.lat, S.lng, S.coord_src, S.merged_into, S.aliases, S.holes?.length, A.id, A.version, A.ext_ids, A.lat, A.lng, A.coord_src, A.merged_into, A.aliases, A.holes?.length].map((x) => String(x ?? "")).join("|");
    let h = 0x811c9dc5; for (let i = 0; i < sig.length; i++) { h ^= sig.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36) + "." + sig.length.toString(36);
  }
  /** What else golfers may see this course listed as: its ids at the card services, and its own nines. Used by the search to show one listing. */
  static sameAs(r: any): { ext?: Record<string, string>; nines?: string[] } { const { osm: _o, ...ext } = CourseCatalog.extOf(r.ext_ids); let nines: string[] = []; try { nines = [...new Set((JSON.parse(r.holes || "[]") as any[]).map((h) => String(h?.nine || "")).filter(Boolean))]; } catch { /* */ } return { ...(Object.keys(ext).length ? { ext } : {}), ...(nines.length > 1 ? { nines } : {}) }; }
  static extOf(v: any): Record<string, string> { try { const o = typeof v === "string" ? JSON.parse(v) : v; return o && typeof o === "object" ? Object.fromEntries(Object.entries(o).filter(([k, x]) => /^[a-z]{2,12}$/.test(k) && typeof x === "string" && x.length <= 80)) as any : {}; } catch { return {}; } }

  // ---- P12R3 — Mapping Center (./mapCenter.ts) ---------------------------------------------------------------------
  // The catalog record a task may be filed against: canonical, in golfer search (not merged, not archived) and never the
  // sandbox test course.
  // GAP1(d) — the pair the catalog holds now for a course + layout: its scorecard revision and its stored map's signature.
  mcRev(cid: string, layout: string): { cardRev: string | null; geoSig: string | null } {
    let cardRev: string | null = null, geoSig: string | null = null;
    try { cardRev = this.cardInfo(cid, layout || null).cardRev || null; } catch { /* */ }
    try { const r: any = this.ctx.storage.sql.exec("SELECT map FROM holemaps WHERE coordkey = ?", `cid:${cid}${layout ? "/" + layout : ""}`).toArray()[0]; const m = r ? JSON.parse(r.map) : null; if (m && m.available !== false && Array.isArray(m.holes) && m.holes.length) geoSig = geoSigOf(m.holes); } catch { /* */ }
    return { cardRev, geoSig };
  }
  /** P16 — reports, screenshots and error counts are deleted on time even when nobody opens Issues. */
  async issuesArm(now = Date.now()) { const at = issuesNext(this.ctx.storage.sql), cur = await this.ctx.storage.getAlarm(); if (at != null && (cur == null || cur > at)) await this.ctx.storage.setAlarm(Math.max(at, now + 3600_000)); }
  async alarm() { issuesSweep(this.ctx.storage.sql); await this.issuesArm(); }
  /** P16 — the number of differently named nines on a course's scorecard (0: the holes carry no nine names). */
  namedNines(id: string): number {
    const r: any = this.ctx.storage.sql.exec("SELECT holes FROM courses WHERE id = ?", id).toArray()[0]; if (!r || !/"nine"/.test(String(r.holes || ""))) return 0;
    try { return new Set((JSON.parse(r.holes) as any[]).map((h) => CourseCatalog.nineKey(h?.nine)).filter(Boolean)).size; } catch { return 0; }
  }
  mcHost(): McHost {
    return { env: this.env, onRecord: (name, where, lat, lng) => { // a course by this name, at this place: a namesake in another town is another course
      const n = String(name || "").trim(); if (n.length < 3) return false; const at = lat != null && lng != null ? { lat, lng } : { lat: null, lng: null };
      return (this.ctx.storage.sql.exec("SELECT provenance, verified, lat, lng, where_txt FROM courses WHERE lower(name) = lower(?) AND merged_into IS NULL LIMIT 12", n.replace(/\s+/g, " ")).toArray() as any[]).some((r) => { if (!CourseCatalog.authoritative(r)) return false;
        const km = kmApart({ lat: r.lat, lng: r.lng }, at), t = townKey(where); return km != null ? km <= CORROBORATE_KM : !t || !townKey(r.where_txt) || t === townKey(r.where_txt); }); },
      card: (cid: string) => { const r: any = this.ctx.storage.sql.exec("SELECT holes FROM courses WHERE id = ?", this.resolveId(String(cid || ""))).toArray()[0]; try { return (JSON.parse(r?.holes || "[]") as any[]).map((h) => ({ num: Number(h?.num) || 0, nine: String(h?.nine || "").trim() })); } catch { return []; } }, rev: (cid: string, layout: string) => this.mcRev(cid, layout), authoritative: (cid: string) => { const r: any = this.ctx.storage.sql.exec("SELECT provenance,verified,holes,merged_into FROM courses WHERE id = ?", this.resolveId(String(cid || ""))).toArray()[0]; return !!r && !r.merged_into && CourseCatalog.authoritative(r) && String(r.holes || "[]").length > 2; },
      located: (cid: string) => { const r: any = this.ctx.storage.sql.exec("SELECT lat,lng FROM courses WHERE id = ?", cid).toArray()[0]; return !!r && r.lat != null && r.lng != null; }, course: (cid: string) => {
      const id = this.resolveId(String(cid || ""));
      const r: any = this.ctx.storage.sql.exec("SELECT id,name,where_txt,merged_into,COALESCE(archived,0) AS archived,COALESCE(sandbox,0) AS sandbox FROM courses WHERE id = ?", id).toArray()[0];
      if (!r) return null;
      return { id: String(r.id), name: String(r.name || ""), where: String(r.where_txt || ""), ok: id === cid && !Number(r.sandbox) && !Number(r.archived) && !r.merged_into };
    } };
  }
  _pinBackfill = new Set<string>(); // courses whose earlier-build pins were just given their course id: their pin tasks are filed once
  mcAudit = (op: string, key: string, by: string, detail: any) => { try { this.ctx.storage.sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), op, key, "mapcenter", by, JSON.stringify(detail).slice(0, 2000)); } catch { /* */ } };
  // Check a course again from what the catalog itself holds (its scorecard and each saved map), after a correction.
  // No provider request. Layouts with no saved map are judged on scorecard-level tasks only: there is no evidence
  // about their geometry here, so their geometry tasks stay as they are until a later load.
  mcRevalidate(cidIn: string, src: "admin" | "system" = "admin"): any {
    const sql = this.ctx.storage.sql, host = this.mcHost(), c = host.course(cidIn), now = Date.now();
    if (!c || !c.ok) {
      // archived, merged away or removed: nothing left for an administrator to correct there
      const open = sql.exec("SELECT id FROM mc_task WHERE cid = ? AND status IN ('open','in-progress')", cidIn).toArray() as any[];
      for (const t of open) { sql.exec("UPDATE mc_task SET status = 'dismissed', resolved_at = ?, resolved_by = 'system', resolution = ? WHERE id = ?", now, MC_LEFT_SEARCH, t.id); mcLog(sql as any, this.mcHost(), Number(t.id), now, "system", "dismissed", "course archived, merged or removed"); }
      return { ok: true, dismissed: open.length };
    }
    const cid = c.id, rows = new Map<string, any>();
    // P12R3 (review) — the course is in golfer search (again): tasks the SYSTEM closed only because it had left search
    // (archive, merge) were never decided by anyone, so they come back exactly as they were; the checks below then
    // resolve whichever of them the catalog can show is gone. A task an administrator dismissed is not touched.
    let restored = 0;
    try { for (const t of sql.exec("SELECT id FROM mc_task WHERE cid = ? AND status = 'dismissed' AND resolved_by = 'system' AND resolution = ?", cid, MC_LEFT_SEARCH).toArray() as any[]) {
      sql.exec("UPDATE mc_task SET status = 'open', resolved_at = NULL, resolved_by = NULL, resolution = NULL, reopened = reopened + 1, last_at = ? WHERE id = ?", now, t.id);
      mcLog(sql as any, this.mcHost(), Number(t.id), now, "system", "reopened", "the course is back in golfer search (restored or unmerged)"); restored++; } } catch { /* */ }
    const direct: any = { pins: this.mcPins(cid), loops: 0, restored };
    try { direct.record = this.mcCourseDirect(cid, now); } catch { /* */ } // P12F — conflicting scorecards / duplicate identity, as the catalog now holds them
    // `location-missing` follows the catalog record: closed as soon as the course has a saved location (never filed here:
    // only a golfer's round at the course files it).
    try { if (host.located!(cid)) direct.located = mcDirect(sql as any, host, cid, "location-missing", [], "the course now has a saved location", now).resolved; } catch { /* */ }
    // A selection whose every nine (or the whole course) now has its loop assigned: the choice is made. The map built
    // from it is judged like any other on the next load.
    try { const lk = this.loopLinks(cid);
      for (const t of sql.exec("SELECT id,layout FROM mc_task WHERE cid = ? AND code = 'loop-unassigned' AND status IN ('open','in-progress')", cid).toArray() as any[]) {
        const want = t.layout ? String(t.layout).replace(/^n:/, "").split("+").filter(Boolean) : [""];
        if (!want.length || !want.every((n) => lk.has(n))) continue;
        const why = t.layout ? "every nine of this selection is now assigned to an OpenStreetMap loop" : "the course is now assigned to an OpenStreetMap loop";
        sql.exec("UPDATE mc_task SET status = 'resolved', resolved_at = ?, resolved_by = 'system', resolution = ? WHERE id = ?", now, `Checked again automatically: ${why}.`, t.id);
        mcLog(sql as any, this.mcHost(), Number(t.id), now, "system", "auto-resolved", why); direct.loops++;
      } } catch { /* */ }
    for (const r of sql.exec("SELECT coordkey,map,verified,validation,resolved FROM holemaps WHERE coordkey = ? OR coordkey LIKE ?", `cid:${cid}`, `cid:${cid}/%`).toArray() as any[]) { const idn = CourseCatalog.identOf(String(r.coordkey)); if (idn && idn.cid === cid) rows.set(idn.layout || "", r); }
    const layouts = new Set<string>([...rows.keys(), ...(sql.exec("SELECT DISTINCT layout FROM mc_task WHERE cid = ? AND status IN ('open','in-progress')", cid).toArray() as any[]).map((r) => String(r.layout || ""))]);
    const out: any = { ok: true, layouts: [] as any[], direct };
    for (const lay of [...layouts].slice(0, 12)) {
      const row = rows.get(lay) || null, ci = this.cardInfo(cid, lay || null);
      let map: any = null, it: any = null;
      if (row) { try { map = JSON.parse(row.map); } catch { map = null; } it = this.integrityOf(String(row.coordkey), row); }
      const rep = buildReport({ cid, layout: lay || null, idKey: this.idKeyOf(cid, lay || null), src, map: map && map.available !== false && Array.isArray(map.holes) ? { ...map, available: true, struct: undefined } : null, card: ci.card, cardRev: ci.cardRev, cardState: ci.state, verified: !!Number(row?.verified), resolved: it?.resolved || [], stamp: it?.stamp });
      out.layouts.push({ layout: lay || null, ...mcApply(sql as any, host, rep, now) });
    }
    return out;
  }
  // P12F — the course-RECORD problems the catalog itself holds, kept as Mapping Center tasks (mcDirect: filed while the
  // catalog holds them, closed only when it no longer does). Read-only on the course and its maps.
  //   card-conflict       conflicting scorecards: contributions that disagreed with the stored card are waiting
  //                       (candidates), a scan / import flagged the card (scan_issues), or its trust stamp says review.
  //   identity-duplicate  an unresolved identity conflict names this course, or the reconciliation tool's evidence
  //                       (pairEvidence) cannot call another live record a distinct course. Filed once per pair, on
  //                       the record with the smaller id, so a pair is never two tasks.
  mcCourseDirect(cidIn: string, now = Date.now(), peers?: any[]): any {
    const sql = this.ctx.storage.sql, host = this.mcHost(), c = host.course(cidIn); if (!c || !c.ok) return null;
    const r: any = sql.exec("SELECT id,name,where_txt,lat,lng,scan_issues,audit,candidates,corrlog,holes,tees,default_tee FROM courses WHERE id = ?", c.id).toArray()[0]; if (!r) return null;
    const out: any = {};
    try { const st = outsideItsState(r.where_txt, r.lat, r.lng); out.place = mcDirect(sql as any, host, c.id, "location-state", st ? [{ layout: null, hole: 0, severity: "block", detail: `the address says ${st} but the saved position (${Number(r.lat).toFixed(3)}, ${Number(r.lng).toFixed(3)}) is not in ${st}: it may be another course of the same name. Nothing is changed automatically` }] : [], "the saved position is now in the state the address names", now); } catch { /* */ }
    try {
      let scan: any[] = [], cands: any[] = [], audit: any = null; try { scan = r.scan_issues ? JSON.parse(r.scan_issues) : []; } catch { scan = []; } try { cands = r.candidates ? JSON.parse(r.candidates) : []; } catch { cands = []; } try { audit = r.audit ? JSON.parse(r.audit) : null; } catch { audit = null; }
      const why: string[] = [];
      // only an OFFICIAL card can be contradicted: a golfer-entered record has nothing on record to conflict with (its
      // course is listed under "Not in the catalog" instead)
      const official = !!(host.authoritative && host.authoritative(c.id));
      // A contribution is kept whenever it is not the identical record (a round that sent only the tee it played is
      // kept too). It CONFLICTS only when a row it does carry differs from the same row on record: hole count, par,
      // stroke index, or a yardage both sides give.
      let recH: any[] = [], recT: any[] = []; try { recH = JSON.parse(r.holes || "[]") || []; } catch { recH = []; } try { recT = (r.tees ? JSON.parse(r.tees) : []) || []; } catch { recT = []; }
      const differs = (a: any[], b: any[]) => !Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.some((h, i) => { const o = b.find((x: any) => Number(x?.num) === Number(h?.num) && String(x?.nine ?? "") === String(h?.nine ?? "")) || b[i];
        return !o || (Number(h?.par) || 0) !== (Number(o?.par) || 0) || ((Number(h?.si) || 0) > 0 && (Number(o?.si) || 0) > 0 && Number(h.si) !== Number(o.si)) || ((Number(h?.yards) || 0) > 0 && (Number(o?.yards) || 0) > 0 && Number(h.yards) !== Number(o.yards)); });
      const teeOnRecord = (n: any) => (Array.isArray(recT) ? recT : []).find((t: any) => t && t.name === n);
      const conflicting = (Array.isArray(cands) ? cands : []).filter((k: any) => { if (!k || typeof k !== "object") return false;
        const own = Array.isArray(k.holes) && k.holes.length ? k.holes : null; const base = (k.defaultTee && teeOnRecord(k.defaultTee)?.holes) || recH;
        if (own && differs(own, base)) return true;
        return (Array.isArray(k.tees) ? k.tees : []).some((t: any) => { const o = t && teeOnRecord(t.name); return !!o && differs(t.holes || [], o.holes || []); }); });
      // P13 — an administrator who corrected or verified this card has already answered the copies that were waiting then
      let settledAt = 0; try { for (const e of JSON.parse(r.corrlog || "[]") || []) if (e?.mode !== "location" && Number(e?.at) > settledAt) settledAt = Number(e.at); } catch { settledAt = 0; }
      cands = conflicting.filter((k: any) => !(settledAt && Number(k?.provenance?.at || 0) <= settledAt));
      if (!official) { /* nothing to compare */ }
      else if (cands.length) why.push(`${cands.length} contributed scorecard${cands.length > 1 ? "s disagree" : " disagrees"} with the card on record`);
      if (official && Array.isArray(scan) && scan.length) why.push(`flagged when it was read: ${scan.slice(0, 4).map((x) => String(x).slice(0, 30)).join(", ")}`);
      if (official && audit && (audit.status === "review" || audit.status === "invalid")) why.push(`its own check says ${audit.status}${audit.summary ? `: ${String(audit.summary).slice(0, 90)}` : ""}`);
      out.card = mcDirect(sql as any, host, c.id, "card-conflict", why.length ? [{ layout: null, hole: 0, severity: "review", detail: `the scorecard on record is in question (par and stroke index are never changed automatically): ${why.join("; ")}` }] : [], "the scorecard on record is no longer flagged", now);
    } catch { /* */ }
    try {
      let nConf = 0; const kinds = new Set<string>();
      for (const k of sql.exec("SELECT kind, detail FROM course_conflicts WHERE resolved = 0 LIMIT 400").toArray() as any[]) { try { const d = JSON.parse(k.detail || "{}"); if ([d.id, d.courseId, d.existing, d.other].some((x: any) => x === c.id)) { nConf++; kinds.add(String(k.kind || "conflict").slice(0, 24)); } } catch { /* */ } }
      // the reconciliation tool's own evidence (pairEvidence): a pair it cannot call distinct is a duplicate or an
      // ambiguous identity until an administrator merges the records or the evidence separates them
      const twins: string[] = []; const ak = courseAliasKey(r.name);
      if (ak) { const full = "id,name,where_txt,lat,lng,coord_src,ext_ids,holes,verified,plays";
        const me: any = sql.exec(`SELECT ${full} FROM courses WHERE id = ?`, c.id).toArray()[0];
        const others = (peers || (sql.exec("SELECT id,name,where_txt FROM courses WHERE id != ? AND merged_into IS NULL AND COALESCE(archived,0) = 0 AND COALESCE(sandbox,0) = 0", c.id).toArray() as any[])).filter((o: any) => String(o.id) !== c.id && courseAliasKey(o.name) === ak && aliasCandidates({ name: r.name, where: r.where_txt }, { name: o.name, where: o.where_txt })).slice(0, 12);
        for (const o of others) { const ob: any = sql.exec(`SELECT ${full} FROM courses WHERE id = ? AND merged_into IS NULL`, String(o.id)).toArray()[0]; if (!ob || !me) continue;
          const ev: any = CourseCatalog.pairEvidence(me, ob); if (ev && ev.verdict !== "distinct" && String(c.id) < String(ob.id)) twins.push(`${String(ob.name).slice(0, 40)} (${ev.verdict === "likely-same" ? "likely the same course" : "could be the same course"})`); } }
      const why: string[] = [];
      if (nConf) why.push(`${nConf} unresolved identity conflict${nConf > 1 ? "s" : ""} in the reconciliation queue (${[...kinds].slice(0, 3).join(", ")})`);
      if (twins.length) why.push(`${twins.length} other record${twins.length > 1 ? "s" : ""} in the catalog may be this course: ${twins.slice(0, 3).join(", ")}`);
      out.identity = mcDirect(sql as any, host, c.id, "identity-duplicate", why.length ? [{ layout: null, hole: 0, severity: "review", detail: `duplicate or ambiguous course identity (reconcile in the course's identity panel): ${why.join("; ")}` }] : [], "no duplicate record or open identity conflict is left for this course", now);
    } catch { /* */ }
    // P13 — maps an administrator drew while the live editor could move the picture under a tap (about 14 to 28 yards on
    // most phones). The scorecard comparison does not always notice, so the holes changed then are LISTED, once each, for
    // a person to compare with the satellite picture. Nothing is moved, hidden or republished here. A hole leaves the
    // list when it is edited again, or when an administrator marks it as looked at.
    try {
      const [from, to] = CourseCatalog.EDITOR_FAULT, want: any[] = []; const at = (h: any) => JSON.stringify([h?.tee ?? null, h?.greenC ?? null, h?.line ?? null, h?.hazards ?? null, h?.marks ?? null, h?.teeSets ?? null]);
      if (now >= from) for (const m of sql.exec("SELECT DISTINCT coordkey FROM maprev WHERE at >= ? AND at < ? AND (coordkey = ? OR coordkey LIKE ?)", from, to, `cid:${c.id}`, `cid:${c.id}/%`).toArray() as any[]) {
        const key = String(m.coordkey), holesOf = (x: any) => { try { return JSON.parse(x?.map || "{}").holes || []; } catch { return []; } };
        const live: any = sql.exec("SELECT map FROM holemaps WHERE coordkey = ?", key).toArray()[0]; if (!live) continue; const cur = new Map<number, any>(holesOf(live).map((h: any) => [Number(h.ref), h]));
        const revs = sql.exec("SELECT id,at,op,map FROM maprev WHERE coordkey = ? AND at < ? ORDER BY id DESC LIMIT 40", key, to).toArray() as any[];
        const hit = new Set<number>();
        revs.forEach((r, i) => { if (Number(r.at) < from || !/^admin-(publish|edit|create|publish-override)$/.test(String(r.op))) return; const prev = new Map<number, any>(holesOf(revs[i + 1]).map((h: any) => [Number(h.ref), h]));
          for (const h of holesOf(r)) { const n = Number(h.ref); if (at(h) !== at(prev.get(n)) && (revs[i + 1] || h.adminEdited) && cur.has(n) && at(cur.get(n)) === at(h)) hit.add(n); } });
        for (const n of hit) want.push({ layout: CourseCatalog.identOf(key)?.layout ?? null, hole: n, severity: "review", detail: "drawn while the map editor could shift a point by about 14 to 28 yards: compare it with the satellite picture" });
      }
      const seen = new Set((sql.exec("SELECT layout,hole FROM mc_task WHERE cid = ? AND code = 'edit-check' AND status = 'resolved' AND resolved_by != 'system'", c.id).toArray() as any[]).map((r) => `${r.layout || ""}|${r.hole}`));
      out.edits = mcDirect(sql as any, host, c.id, "edit-check", want.filter((w) => !seen.has(`${w.layout || ""}|${w.hole}`)), "the hole was edited again", now);
    } catch { /* */ }
    return out;
  }
  /** While the live editor had the fault: from the release that brought it to the release that fixed it (UTC). */
  static EDITOR_FAULT: [number, number] = [Date.UTC(2026, 11, 24, 0, 13), Date.UTC(2026, 11, 25, 23, 59)];
  // P12F — NON-DESTRUCTIVE AUDIT of everything the catalog has stored: every saved map (id-keyed and earlier name /
  // coordinate keyed), then every live course record. Each stored map is judged again, as it stands, against the
  // CURRENT rules and the course's authoritative scorecard, and what is wrong is filed as Mapping Center tasks (one per
  // course + layout + hole + problem, as for every other detection; a problem that is positively gone closes).
  // It is strictly READ-ONLY on course data: no row of `holemaps`, `courses`, `maprev`, `mapdraft` or `mapsuggest` is
  // written — not the map, not its version, not its validation stamp, not its diagnostic column, and a verified map
  // least of all. The only writes are Mapping Center task rows (unless `dry`), one audit-trail line and the run summary.
  // BOUNDED: at most 25 maps or 40 course records per call; the caller pages with the returned cursor ("m:<key>" while
  // maps remain, then "c:<course id>"; null when done), so no single invocation can run long.
  mcAuditStored(b: any): any {
    const sql = this.ctx.storage.sql, host = this.mcHost(), now = Date.now();
    const dry = b?.dry === true, by = String(b?.by || "admin").slice(0, 60), cur = typeof b?.cursor === "string" ? b.cursor : "";
    const phase = cur.startsWith("c:") ? "courses" : "maps", after = cur.slice(2);
    const totals = { maps: Number((sql.exec("SELECT COUNT(*) AS c FROM holemaps").toArray()[0] as any).c) || 0, courses: Number((sql.exec("SELECT COUNT(*) AS c FROM courses WHERE merged_into IS NULL AND COALESCE(archived,0) = 0 AND COALESCE(sandbox,0) = 0").toArray()[0] as any).c) || 0 };
    const sum = { created: 0, updated: 0, reopened: 0, resolved: 0, capped: 0 }; const add = (r: any) => { if (r && r.ok) for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += Number(r[k]) || 0; };
    const results: any[] = []; let next: string | null = null; let before: string[] = [], unchanged = true;
    if (phase === "maps") {
      const limit = Math.max(1, Math.min(25, Number(b?.limit) || 10));
      const rows = sql.exec("SELECT * FROM holemaps WHERE coordkey > ? ORDER BY coordkey LIMIT ?", after, limit).toArray() as any[];
      before = rows.map((r) => JSON.stringify(r));
      for (const r of rows) {
        const key = String(r.coordkey), verified = !!Number(r.verified); let map: any = null; try { map = JSON.parse(r.map); } catch { map = null; }
        const nH = Array.isArray(map?.holes) ? map.holes.length : 0, idn = CourseCatalog.identOf(key);
        if (!idn) { results.push({ key, kind: "earlier", name: String(r.name || ""), holes: nH, verified, note: "stored under a name or coordinate, not a catalog course identity: served only as an earlier, unassigned map until an administrator assigns it" }); continue; }
        const c = host.course(idn.cid);
        if (!c) { results.push({ key, kind: "orphan", cid: idn.cid, layout: idn.layout, holes: nH, verified, note: "its course record is no longer in the catalog" }); continue; }
        if (!c.ok) { results.push({ key, kind: "inactive", cid: idn.cid, layout: idn.layout, name: c.name, holes: nH, verified, note: "its course is archived, merged away or the test course: not served to golfers, nothing filed" }); continue; }
        const ci = this.cardInfo(c.id, idn.layout), it = this.integrityOf(key, r);
        const rep = buildReport({ cid: c.id, layout: idn.layout, idKey: this.idKeyOf(c.id, idn.layout), src: "system", map: map && map.available !== false && nH ? { ...map, available: true, struct: undefined } : null, card: ci.card, cardRev: ci.cardRev, cardState: ci.state, verified, resolved: it?.resolved || [], stamp: it?.stamp });
        const filed = dry ? null : mcApply(sql as any, host, rep, now); add(filed);
        results.push({ key, kind: "course", cid: c.id, layout: idn.layout, name: c.name, where: c.where, holes: nH, verified, cardState: ci.state, status: it?.status || "unknown", stamp: it?.stamp || "none", hold: it?.hold || [],
          issues: rep.issues.length, blocking: rep.issues.filter((x) => x.severity === "block").length, codes: [...new Set(rep.issues.map((x) => x.code))].slice(0, 12), ...(filed ? { filed: { created: filed.created, updated: filed.updated, reopened: filed.reopened, resolved: filed.resolved, capped: filed.capped } } : {}) });
      }
      next = rows.length === limit ? `m:${String(rows[rows.length - 1].coordkey)}` : "c:";
      // self-check: every column of every stored map on this page, read again after the judging and the filing
      const again = (sql.exec("SELECT * FROM holemaps WHERE coordkey > ? ORDER BY coordkey LIMIT ?", after, limit).toArray() as any[]).map((r) => JSON.stringify(r));
      unchanged = again.length === before.length && again.every((x, i) => x === before[i]);
    } else {
      const limit = Math.max(1, Math.min(40, Number(b?.limit) || 20));
      const rows = sql.exec("SELECT id,name,holes,lat,lng,provenance,verified FROM courses WHERE id > ? AND merged_into IS NULL AND COALESCE(archived,0) = 0 AND COALESCE(sandbox,0) = 0 ORDER BY id LIMIT ?", after, limit).toArray() as any[];
      const peers = dry ? [] : sql.exec("SELECT id,name,where_txt FROM courses WHERE merged_into IS NULL AND COALESCE(archived,0) = 0 AND COALESCE(sandbox,0) = 0").toArray() as any[]; // one read for the page
      for (const r of rows) {
        const id = String(r.id); const nMaps = Number((sql.exec("SELECT COUNT(*) AS c FROM holemaps WHERE coordkey = ? OR coordkey LIKE ?", `cid:${id}`, `cid:${id}/%`).toArray()[0] as any).c) || 0;
        const d = dry ? null : this.mcCourseDirect(id, now, peers); if (d) { add(d.card); add(d.identity); add(d.place); add(d.edits); }
        const open = (sql.exec("SELECT code FROM mc_task WHERE cid = ? AND status IN ('open','in-progress') AND code IN ('card-conflict','identity-duplicate','location-missing','location-state')", id).toArray() as any[]).map((x) => String(x.code));
        results.push({ kind: "record", cid: id, name: String(r.name || ""), maps: nMaps, located: r.lat != null && r.lng != null, authoritative: CourseCatalog.authoritative(r), codes: open });
      }
      next = rows.length === limit ? `c:${String(rows[rows.length - 1].id)}` : null;
    }
    const done = next === null;
    try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", now, "stored-audit", phase === "maps" ? "audit:maps" : "audit:courses", "mapcenter", by, JSON.stringify({ reason: dry ? "read-only audit of stored maps (dry run: nothing filed)" : "read-only audit of stored maps", cursor: cur || null, checked: results.length, ...sum })); } catch { /* */ }
    try { mcMetaSet(sql as any, "audit", { at: now, by, phase, done, dry, checked: results.length, cursor: next, ...sum }); } catch { /* */ }
    return { ok: true, phase, dry, checked: results.length, results, next, done, totals, filed: sum, unchanged };
  }
  // A golfer's pin waiting for review is an outstanding correction: one `pin-suggestion` task per layout and hole while
  // any is open there (stale ones included: they still need a decision). Accepting or dismissing the last one closes
  // the task. Only catalog courses (a pin on an uncatalogued course has no cid and files nothing).
  mcPins(cidIn: string): any {
    try {
      const sql = this.ctx.storage.sql, cid = this.resolveId(String(cidIn || "")); if (!cid) return null;
      const rows = sql.exec("SELECT layout, hole, COUNT(*) AS c, SUM(COALESCE(n,1)) AS r FROM mapsuggest WHERE cid = ? AND status = 'open' GROUP BY layout, hole LIMIT 200", cid).toArray() as any[];
      return mcDirect(sql as any, this.mcHost(), cid, "pin-suggestion", rows.map((r) => ({ layout: r.layout ? String(r.layout) : null, hole: Number(r.hole), severity: "review" as const,
        detail: `${Number(r.c) === 1 ? "a golfer's pin is" : `${Number(r.c)} golfer pins are`} waiting for review on this hole${Number(r.r) > Number(r.c) ? ` (reported by ${Number(r.r)} golfers)` : ""}` })), "no golfer pin is waiting for review on this hole");
    } catch { return null; }
  }
  // Routes after which the course is checked again: every admin correction of a map or a scorecard, and the bulk check.
  // The note belongs to one version of the card. After a rollback the older build changes cards without touching the note;
  // a note about another version is not shown as if somebody had compared this one.
  static checkedOf(r: any): any { try { const v = JSON.parse(r.vinfo || "null"); return v && v.v === (Number(r.version) || 1) ? v : null; } catch { return null; } }
  static OPEN_MAX = 3; // corrected holes a verified card may carry unconfirmed
  static MC_AFTER = /\/(mappublish|maprestore|mapedit|mapresolve|suggestion|correctcard|claimmap|setverified|geoqa|archive|merge|unmerge|delete|admincoords|setcoords|looplink|savemap|savehole|setteeassoc)$/;
  // P12R3 (review 3) — /savemap also banks automatic builds on a golfer's read (that read files its own report), and all
  // three answer 200 with ok:false when they refuse: only an ADMINISTRATOR's accepted write is a correction to re-check.
  static MC_AFTER_ADMIN = /\/(savemap|savehole|setteeassoc)$/;
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/mc" && request.method === "POST") {
      let b = await request.json<any>().catch(() => ({}));
      if (b?.op === "revalidate") return Response.json(this.mcRevalidate(String(b.cid || ""), b.src === "system" ? "system" : "admin"));
      if (b?.op === "audit") return Response.json(this.mcAuditStored(b)); // P12F — read-only, bounded, paged
      // P12F — the stored map rows exactly as stored (object-internal: no Worker route forwards this op). Read-only, bounded.
      if (b?.op === "rawmaps") return Response.json({ ok: true, rows: this.ctx.storage.sql.exec("SELECT * FROM holemaps WHERE coordkey > ? ORDER BY coordkey LIMIT ?", String(b.after || ""), Math.max(1, Math.min(60, Number(b.limit) || 60))).toArray(),
        revs: Number((this.ctx.storage.sql.exec("SELECT COUNT(*) AS c FROM maprev").toArray()[0] as any).c) || 0, drafts: Number((this.ctx.storage.sql.exec("SELECT COUNT(*) AS c FROM mapdraft").toArray()[0] as any).c) || 0,
        courses: this.ctx.storage.sql.exec("SELECT id,holes,tees,version,verified,lat,lng,provenance,scan_issues,candidates FROM courses ORDER BY id LIMIT 200").toArray() });
      if (b?.op === "surveyed" || b?.op === "surveyedall") { // a state survey asks which record this mapped course is, and how far it is. It reads, and links nothing
        const q = this.ctx.storage.sql, low = (v: any) => String(v || "").trim().toLowerCase(), one = (b: any) => { const x: any = q.exec("SELECT course_id FROM course_ext WHERE provider = 'osm' AND ext_id = ?", String(b.ext || "")).toArray()[0]; let id = x ? this.resolveId(String(x.course_id)) : "";
        if (!id && low(b.name) && Number.isFinite(b.lat) && Number.isFinite(b.lng)) { const near = (q.exec("SELECT id, name FROM courses WHERE merged_into IS NULL AND COALESCE(archived,0) = 0 AND COALESCE(sandbox,0) = 0 AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?", b.lat - 0.02, b.lat + 0.02, b.lng - 0.03, b.lng + 0.03).toArray() as any[]).filter((c) => low(tidyCourseName(String(c.name || ""))) === low(b.name)); if (near.length === 1) id = String(near[0].id); }
        const c: any = id ? q.exec("SELECT verified, holes, tees, audit, scan_issues FROM courses WHERE id = ?", id).toArray()[0] : null; if (!c) return { cid: null };
        const lvl = CourseCatalog.adminRow({ ...c, id }, [], 0).card.level; // the one notion of a complete scorecard (cardLevel): par, stroke index and every yardage
        return { cid: id, card: lvl === "complete" || lvl === "verified", confirmed: !!Number(c.verified) }; };
        return Response.json({ ok: true, ...(b.op === "surveyed" ? one(b) : { all: (Array.isArray(b.rows) ? b.rows : []).slice(0, 5000).map(one) }) });
      }
      if (b?.op === "missing") { // P12F — a round at a course with no authoritative record: demand, never a task per golfer
        const id = b.cid ? this.resolveId(String(b.cid)) : ""; const host = this.mcHost();
        if (id && host.authoritative!(id)) return Response.json({ ok: true, catalogued: true });
        const c = id ? host.course(id) : null; if (id && c && !c.ok) return Response.json({ ok: true, skipped: true }); // archived / merged / the test course
        // no record of its own (an event's own card): a course the catalog already holds authoritatively under this name is not missing
        if (!c && host.onRecord!(b.name, b.where, b.lat, b.lng)) return Response.json({ ok: true, catalogued: true });
        b = { ...b, cid: c ? c.id : null };
      }
      if (b?.op === "nolocation") b.cid = this.resolveId(String(b.cid || "")); // an alias / merged id is the record it resolves to
      return mapCenterDO(this.ctx.storage.sql as any, this.mcHost(), b, this.mcAudit);
    }
    const watch = request.method === "POST" && CourseCatalog.MC_AFTER.test(url.pathname);
    let body: any = null; if (watch) { try { body = await request.clone().json(); } catch { body = null; } }
    const res = await this.route(request);
    // a golfer's pin was filed, merged, moved or refused: the course's pin tasks follow the queue as it now stands
    if (request.method === "POST" && url.pathname.endsWith("/suggesthole") && res.ok) { try { const b2: any = await res.clone().json(); if (b2 && b2.ok && b2.filed) { const row: any = this.ctx.storage.sql.exec("SELECT cid FROM mapsuggest WHERE id = ?", Number(b2.id)).toArray()[0]; if (row?.cid) this.mcPins(String(row.cid)); } } catch { /* the queue never affects the pin itself */ } }
    // a round (or an import) has just written this course: when that gave it a location, its `location-missing` task closes
    if (request.method === "POST" && url.pathname.endsWith("/upsert") && res.ok) { try { const j: any = await res.clone().json(); const id = j && typeof j.id === "string" ? this.resolveId(j.id) : "";
      if (id && this.ctx.storage.sql.exec("SELECT 1 FROM mc_task WHERE cid = ? AND code = 'location-missing' AND status IN ('open','in-progress') LIMIT 1", id).toArray().length && this.mcHost().located!(id)) mcDirect(this.ctx.storage.sql as any, this.mcHost(), id, "location-missing", [], "the course now has a saved location"); } catch { /* the queue never affects the write */ } }
    if (watch && res.ok && body && typeof body === "object") {
      try {
        if (CourseCatalog.MC_AFTER_ADMIN.test(url.pathname)) {
          const adminWrite = url.pathname.endsWith("/savemap") ? body.admin === true && String(body.by || "").length >= 3 : String(body.by || "").length >= 3;
          const j: any = adminWrite ? await res.clone().json().catch(() => null) : null;
          if (!adminWrite || !j || j.ok !== true) return res;
        }
        const ids = new Set<string>(); const take = (v: any) => { if (typeof v !== "string") return; const m = /^(?:cid:)?(c_[A-Za-z0-9-]{4,40})(?:\/.*)?$/.exec(v); if (m) ids.add(m[1]); };
        for (const v of Object.values(body)) take(v);
        if (url.pathname.endsWith("/suggestion") && Number.isInteger(Number(body.id))) take((this.ctx.storage.sql.exec("SELECT key FROM mapsuggest WHERE id = ?", Number(body.id)).toArray()[0] as any)?.key);
        if (url.pathname.endsWith("/unmerge")) { const j: any = await res.clone().json().catch(() => null); take(j?.restored); } // the course that is back (the body carries only the merge id)
        if (url.pathname.endsWith("/geoqa")) { const j: any = await res.clone().json().catch(() => null); for (const x of j?.checked || []) take(x?.key); }
        for (const id of [...ids].slice(0, 30)) this.mcRevalidate(id, url.pathname.endsWith("/geoqa") ? "system" : "admin");
      } catch { /* the queue never affects the correction itself */ }
    }
    return res;
  }
  async route(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const sql = this.ctx.storage.sql;
    { const r = await catalogStoreReg(this.ctx.storage, url, request); if (r) return r; } // STORE2 — release registry
    // P12R3 test seam (TEST_MODE only; production never binds it): make the three answers every test-course decision
    // rests on fail in a chosen way, so the tests can prove each decision fails closed.
    if (this.env?.TEST_MODE === "1") {
      if (url.pathname.endsWith("/__test_sbxfault") && request.method === "POST") { this._sbxFault = String(((await request.json<any>().catch(() => ({}))) || {}).mode || ""); return Response.json({ ok: true }); }
      if (this._sbxFault && /\/(issandbox|courseident|get)$/.test(url.pathname)) {
        if (this._sbxFault === "500") return Response.json({ ok: false, error: "test-unavailable" }, { status: 500 });
        if (this._sbxFault === "text") return new Response("<html>upstream error</html>", { status: 200, headers: { "content-type": "text/html" } });
        if (this._sbxFault === "missing") return Response.json({ ok: true, name: "x", holes: [], cid: url.searchParams.get("cid") || undefined });
        if (this._sbxFault === "type") return Response.json({ ok: true, sandbox: "false", name: "x", holes: [], cid: url.searchParams.get("cid") || undefined });
        if (this._sbxFault === "hang") await new Promise((r) => setTimeout(r, 8000));
      }
    }
    // P12R3 — platform administrator records, admin sessions and the generic admin write record (see adminAuth.ts).
    if (url.pathname === "/adminauth" && request.method === "POST") return adminAuthDO(sql, this.env, await request.json<any>().catch(() => ({})));
    // P12 final (workstream H) — feature entitlements (worker/entitlements.ts) and read-only operational health (worker/opsHealth.ts).
    if (url.pathname === "/issues" && request.method === "POST") { const b = await request.json<any>().catch(() => ({})); if (typeof b.shot === "string" && b.op === "file") b.shot = Uint8Array.from(atob(b.shot), (c) => c.charCodeAt(0)); const out = issuesDO(sql, this.mcHost(), b); if (b.op === "file") await this.issuesArm(); return out; } // P16
    if (url.pathname === "/courseaccess" && request.method === "POST") return courseAccessDO(sql, (x) => this.resolveId(x), await request.json<any>().catch(() => ({})), this.env);
    if (url.pathname === "/coursetoday" && request.method === "POST") return courseTodayDO(sql, (x) => this.resolveId(x), await request.json<any>().catch(() => ({})), this.env);
    if (url.pathname === "/platformreq" && request.method === "POST") return platformReqDO(sql, await request.json<any>().catch(() => ({}))); // GAP-4g/i
    if (url.pathname === "/entitle" && request.method === "POST") return entitlementDO(sql, await request.json<any>().catch(() => ({})));
    if (url.pathname === "/opsflush" && request.method === "POST") return opsFlushDO(sql, await request.json<any>().catch(() => ({})));
    if (url.pathname === "/opshealth" && request.method === "GET") { let bytes: number | null = null; try { bytes = Number(this.ctx.storage.sql.databaseSize); if (!Number.isFinite(bytes)) bytes = null; } catch { bytes = null; } return opsHealthDO(sql, this.env, bytes); }

    // Save a hole map for a course (by rounded coord key). Replaces any existing map there.
    if (url.pathname.endsWith("/savemap") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      if (!b || !b.coordkey || !b.map) return Response.json({ ok: false });
      const coordkey = String(b.coordkey);
      const name = String(b.name || "");
      // A map the map service sent only in part is never kept for a course, whoever sends it: what is missing cannot be told from what is not there.
      if (b.map.partial) return Response.json({ ok: false, skipped: "partial-map" });
      // WS-G — make sure a scoped key has adopted its legacy map before deciding precedence (a verified legacy
      // map must keep protecting the course after the key change).
      // P12 round 3 — a save never copies an earlier map into its key first: geometry moves between keys only through
      // /adoptmap (validated against the authoritative scorecard, audited) or /claimmap (administrator, audited).
      // P12 round 3 — THE GATE for a shared course map. Geometry is stored under a catalog identity only when it
      // positively fits that course's AUTHORITATIVE scorecard (association "ok", not an ambiguous build). No card, a
      // golfer-created card, a selection of nines, "review", "unknown" and "mismatch" are all refused: unknown is not
      // passed. The check is made HERE, beside the scorecard, so no caller can bank around it. The only other writers
      // are administrative and audited: /mapedit, /claimmap, /suggestion (accept), and `admin` saves (reason + by).
      // (`force` is the internal seeding switch; no HTTP route forwards it. A forced row is still judged on every read.)
      let gateOk = false; // this save passed the gate below: an automatic build that positively fits the authoritative scorecard
      if (isIdKey(coordkey) && !b.force && !(b.admin && String(b.by || "").length >= 3)) {
        const idn0 = CourseCatalog.identOf(coordkey);
        if (!idn0) return Response.json({ ok: false, skipped: "bad-key" });
        const ci = this.cardInfo(idn0.cid, idn0.layout);
        const rep = ci.card ? assocReport(Array.isArray(b.map?.holes) ? b.map.holes : [], ci.card, this.assocOpt(idn0.cid, idn0.layout, b.map)) : null; // numbers taken from the card are never validated by it
        // P13 — "validated" (positive evidence for the whole map; a single hole in question is held by itself) is what is
        // shown to a golfer, so it is what is saved. With no scorecard at all the map must stand on its own (wholeCourseMap).
        const fit = rep ? rep.validated === true : ci.state !== "layout" && wholeCourseMap(b.map, this.assocOpt(idn0.cid, idn0.layout, b.map).identity);
        if (!fit || b.map?.ambiguous || !b.map?.available) return Response.json({ ok: false, skipped: "not-validated", cardState: ci.state, status: rep ? rep.status : "unknown" });
        if (b.cardRev && b.cardRev !== ci.cardRev) return Response.json({ ok: false, skipped: "card-changed", cardRev: ci.cardRev });
        gateOk = true;
      }
      const adminSave = !!b.admin && String(b.by || "").length >= 3 && !b.ifAbsent;
      // Phase 0 metadata. Legacy callers send none → inferred from name, so their behavior is unchanged.
      const provenance = adminSave ? "admin" : String(b.provenance || (name && name !== "osm" ? "crowd" : "osm"));
      const verified = b.verified ? 1 : 0;
      const confidence = Number.isFinite(Number(b.confidence)) ? Number(b.confidence)
        : verified ? 0.95 : provenance === "crowd" ? 0.8 : 0.6;
      // Never overwrite a verified or higher-confidence map with lower-confidence, unverified data.
      // (b.force bypasses, e.g. an explicit admin re-map.)
      const prev = sql.exec("SELECT name, provenance, version, confidence, verified FROM holemaps WHERE coordkey = ?", coordkey).toArray()[0] as any;
      let replacedFailing = false;
      // Additive-only mode (bulk import): never touch a course that already has a saved map.
      if (prev && b.ifAbsent) return Response.json({ ok: false, skipped: "exists" });
      // An automatic build takes seconds, and a person may have worked on this map meanwhile. It names the version it was built against (`expect`, 0 = no
      // map), and it is checked HERE, in the same breath as the write: any other version, or a map that is a person's work by now, and nothing is written.
      if (isIdKey(coordkey) && !b.force && !adminSave && !b.ifAbsent) {
        const now = prev ? Number(prev.version) || 1 : 0, person = prev && (Number(prev.verified) || prev.provenance === "admin"); // (holes are confirmed by an administrator on these maps only)
        if (person) return Response.json({ ok: false, skipped: Number(prev.verified) ? "lower-confidence" : "person-made", version: now, prevVerified: !!Number(prev.verified), prevConfidence: Number(prev.confidence) });
        if (prev || b.expect != null) { if (!Number.isInteger(b.expect) || b.expect !== now) return Response.json({ ok: false, skipped: "changed", version: now }); }
        // Building an automatic map again (`mend`): only one that is automatic still, with nobody's pins in it and nobody's draft standing on it.
        if (b.mend) {
          if (!prev || String(prev.name || "osm") !== "osm" || String(prev.provenance || "osm") !== "osm") return Response.json({ ok: false, skipped: "not-automatic", version: now });
          if (sql.exec("SELECT 1 FROM mapdraft WHERE coordkey = ?", coordkey).toArray().length) return Response.json({ ok: false, skipped: "draft-open", version: now });
          try { this.revBaseline(coordkey); } catch { /* history only */ } b.reason = "built again with whole lakes and rivers (the earlier map stays restorable)";
        }
      }
      // P12R3 (acceptance) — an administrator's whole-map save (the Course Mapper export) is held to the far-from-course rule.
      let geoFar: any = null;
      if (b.admin && String(b.by || "").length >= 3 && !b.force) {
        let oldHoles: any[] = []; try { const om0: any = prev ? JSON.parse(String((sql.exec("SELECT map FROM holemaps WHERE coordkey = ?", coordkey).toArray()[0] as any)?.map || "null")) : null; oldHoles = Array.isArray(om0?.holes) ? om0.holes : []; } catch { oldHoles = []; }
        const geo = this.adminGeoGate(coordkey, oldHoles, Array.isArray(b.map?.holes) ? b.map.holes : [], b.geoOverride);
        if (geo.refuse) return geo.refuse;
        geoFar = geo.far;
      }
      if (prev && !b.force) {
        const prevConf = Number.isFinite(Number(prev.confidence)) ? Number(prev.confidence) : 0.6;
        const prevVerified = Number(prev.verified) ? 1 : 0;
        if (adminSave && !prevVerified) { try { this.revBaseline(coordkey); } catch { /* history only */ } } // P13: an administrator's save replaces what is there; the earlier map stays restorable (a verified map is edited in the workspace, not overwritten by an export)
        else if (!verified && (prevVerified || prevConf > confidence)) {
          // P12R3 (review) — confidence protects a stored map that can still be this course. An UNVERIFIED stored map
          // that itself FAILS the authoritative scorecard (an earlier build's wrong holes, whatever pins were merged into
          // it) protected nothing: every golfer was re-deriving the course and the validated build was thrown away. A
          // build that passed the gate above replaces it. The replaced map is kept as a restorable revision, the
          // replacement is audited, and the version carries on. A verified map is never replaced here.
          let failing = false;
          // P13 — a map an administrator edited is never replaced by an automatic build (it used to be: a saved edit
          // that was not "validated" was silently overwritten by the next golfer's OpenStreetMap build).
          if (gateOk && !prevVerified && String(prev.provenance || "") !== "admin") { try { const pr: any = sql.exec("SELECT map,verified,validation,resolved FROM holemaps WHERE coordkey = ?", coordkey).toArray()[0]; const it = this.integrityOf(coordkey, { ...pr, validation: null }); failing = !!it && !!it.card && it.validated === false; } catch { failing = false; } }
          if (!failing) return Response.json({ ok: false, skipped: "lower-confidence", prevConfidence: prevConf, prevVerified: !!prevVerified });
          try { this.revBaseline(coordkey); } catch { /* history only */ }
          try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), "replace-unvalidated", coordkey, "osm", String(b.by || "system").slice(0, 60), JSON.stringify({ reason: "the stored unverified map did not fit the authoritative scorecard; a build that does replaced it (the earlier map is kept in the revision history)", prevConfidence: prevConf })); } catch { /* */ }
          replacedFailing = true;
        }
      }
      // WS-G — admin-verified tee associations (hole.teeSets) survive a map refresh: carried over by hole ref.
      let incoming: any = b.map; let carriedRefs: number[] = [], carriedFrom = 0;
      if (!prev && gateOk) { try { const cr = this.carryPersonEnds(coordkey, incoming); const idc = CourseCatalog.identOf(coordkey); const cc = cr && idc ? this.cardInfo(idc.cid, idc.layout).card : null;
        // the result must still fit the authoritative scorecard, or the build is banked as built (the ends stay in the history)
        if (cr && cc && assocReport(cr.map.holes, cc, this.assocOpt(idc!.cid, idc!.layout, cr.map)).status === "ok") { incoming = cr.map; carriedRefs = cr.carried; carriedFrom = cr.rev; } } catch { /* banked as built */ } }
      const v0 = this.versionFloor(coordkey) + 1;
      if (prev && incoming && Array.isArray(incoming.holes)) {
        const old: any = sql.exec("SELECT map FROM holemaps WHERE coordkey = ?", coordkey).toArray()[0];
        let om: any = null; try { om = old ? JSON.parse(old.map) : null; } catch { /* */ }
        for (const oh of (om && Array.isArray(om.holes) ? om.holes : [])) {
          if (!oh || !oh.teeSets || !Number.isFinite(Number(oh.ref))) continue;
          const nh = incoming.holes.find((h: any) => Number(h?.ref) === Number(oh.ref));
          if (nh && !nh.teeSets) nh.teeSets = oh.teeSets;
        }
      }
      if (b.scope && incoming && typeof incoming === "object") incoming.scope = String(b.scope);
      // WS-CID — an id-keyed map records the course id + layout it was written for (adoption / offline checks).
      const idn = isIdKey(coordkey) ? CourseCatalog.identOf(coordkey) : null;
      if (idn && incoming && typeof incoming === "object") { incoming.cid = idn.cid; incoming.layout = idn.layout; }
      if (adminSave && incoming && typeof incoming === "object") { incoming.tiedBy = "admin"; delete incoming.tiedCard; } // P13: a person's map for this course: shown to golfers unless its scorecard contradicts it as a whole
      sql.exec(
        "INSERT INTO holemaps (coordkey,name,map,updated,provenance,confidence,version,verified) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(coordkey) DO UPDATE SET name=excluded.name, map=excluded.map, updated=excluded.updated, provenance=excluded.provenance, confidence=excluded.confidence, version=MAX(holemaps.version+1, excluded.version), verified=excluded.verified",
        coordkey, name, JSON.stringify(incoming), Date.now(), carriedRefs.length ? "crowd" : provenance, confidence, v0, verified
      );
      // P12R3 (review 3) — the list a loop re-assignment left is for the FIRST map stored after the drop. When that map
      // did not take it (the result no longer fitted the scorecard, or the holes are gone), the list lapses here: it is
      // never applied to some later rebuild of this key. The ends stay in the revision (restorable).
      if (!prev && isIdKey(coordkey) && !carriedRefs.length) { try { const last: any = sql.exec("SELECT id,op,override FROM maprev WHERE coordkey = ? ORDER BY id DESC LIMIT 1", coordkey).toArray()[0];
        if (last && last.op === "loop-reassign") { let ov: any = {}; try { ov = JSON.parse(last.override || "{}") || {}; } catch { ov = {}; }
          if (Array.isArray(ov.carry) && ov.carry.length) sql.exec("UPDATE maprev SET override = ? WHERE id = ?", JSON.stringify({ ...ov, carry: [], lapsed: ov.carry }), Number(last.id)); } } catch { /* history only */ } }
      if (carriedRefs.length) { try { this.revSnap(coordkey, { by: "system", op: "loop-carry", reason: `Rebuilt after a loop assignment changed; the person-made ends of hole${carriedRefs.length === 1 ? "" : "s"} ${carriedRefs.join(", ")} were kept`, fromRev: carriedFrom }); } catch { /* history only */ } }
      if (replacedFailing) { try { this.revSnap(coordkey, { by: String(b.by || "system").slice(0, 60), op: "replace-unvalidated", reason: "A build that fits the authoritative scorecard replaced a stored map that did not" }); } catch { /* history only */ } }
      if (idn) { try { this.stampMapAssoc(coordkey); } catch { /* diagnostic only */ } }
      if (b.admin || b.by) { try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), b.admin ? "admin-savemap" : "bank-validated", coordkey, provenance, String(b.by || "system").slice(0, 60), JSON.stringify({ reason: String(b.reason || (b.admin ? "administrator saved a course map" : "automatic map fits the authoritative scorecard")).slice(0, 200), holes: Array.isArray(incoming?.holes) ? incoming.holes.length : 0, geoSig: geoSigOf(incoming?.holes), ...(geoFar ? { far: geoFar } : {}) })); } catch { /* */ } }
      return Response.json({ ok: true, provenance, confidence, verified: !!verified, ...(replacedFailing ? { replaced: "unvalidated" } : {}), ...(carriedRefs.length ? { carried: carriedRefs } : {}) });
    }
    // Register a round at its course for the live field board.
    if (url.pathname.endsWith("/field/add") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      if (!b || !b.code || !b.coordkey) return Response.json({ ok: false });
      sql.exec(
        "INSERT INTO active_rounds (code,coordkey,name,outing,created) VALUES (?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET coordkey=excluded.coordkey, name=excluded.name, outing=excluded.outing, created=excluded.created",
        String(b.code), String(b.coordkey), String(b.name || ""), b.outing ? 1 : 0, Date.now()
      );
      return Response.json({ ok: true });
    }
    // List the recent rounds at a course (by coord key) for the clubhouse board.
    if (url.pathname.endsWith("/field/list")) {
      const key = url.searchParams.get("key") || "";
      const since = Date.now() - 8 * 3600 * 1000; // rounds started in the last 8 hours
      const rows = sql.exec("SELECT code,name,outing,created FROM active_rounds WHERE coordkey = ? AND created >= ? ORDER BY created DESC LIMIT 60", key, since).toArray();
      return Response.json({ rounds: rows });
    }
    // Fetch a saved hole map by coord key, if one exists.
    // Merge ONE hole's crowd contribution into the stored map (progressive assisted mapping).
    // Per-hole confidence + corroboration; never downgrades a verified hole or verified map.
    if (url.pathname.endsWith("/savehole") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      if (!b || !b.coordkey || !b.hole || !Number.isFinite(Number(b.holeNum))) return Response.json({ ok: false });
      const coordkey = String(b.coordkey);
      const holeNum = Number(b.holeNum);
      // Endpoint-aware merge: a contribution may confirm the tee, the green, or both. Applying one
      // endpoint must never erase the other already stored. Verified endpoints are never downgraded;
      // nearby placements corroborate; a stronger non-agreeing placement replaces; a weaker is ignored.
      const hasTee = !!b.hasTee, hasGreen = !!b.hasGreen;
      const teeConf = Number.isFinite(Number(b.teeConf)) ? Number(b.teeConf) : 0.7;
      const greenConf = Number.isFinite(Number(b.greenConf)) ? Number(b.greenConf) : 0.7;
      const incoming = b.hole; incoming.ref = holeNum;
      // (P12 round 3: no implicit copy of an earlier map — see /savemap.)
      const row = sql.exec("SELECT map,name,provenance,confidence,verified FROM holemaps WHERE coordkey = ?", coordkey).toArray()[0] as any;
      let map: any = null; let mapName = String(b.courseName || "crowd");
      if (row) { try { map = JSON.parse(row.map); } catch { map = null; } mapName = row.name || mapName; }
      if (!map || typeof map !== "object") map = { available: true, holes: [], counts: { found: 0, greens: 0, bunkers: 0, water: 0 }, source: "crowd" };
      if (!Array.isArray(map.holes)) map.holes = [];
      // P12R3 (review) — an administrator's pin is a map edit like any other: a VERIFIED map changes only with evidence
      // (as /mapedit requires), a version the administrator did not see is refused when one is named, and every pin
      // leaves a restorable revision (the state before it is kept too).
      const adminPin = !!b.by; const pinEvidence = String(b.evidence || "").trim().slice(0, 300);
      if (adminPin && row && b.baseVersion != null && Number(b.baseVersion) !== (Number((sql.exec("SELECT version FROM holemaps WHERE coordkey = ?", coordkey).toArray()[0] as any)?.version) || 1)) return Response.json({ ok: false, error: "stale-map" }, { status: 409 });
      { const idn = isIdKey(coordkey) ? CourseCatalog.identOf(coordkey) : null; if (idn) { map.cid = idn.cid; map.layout = idn.layout; } } // WS-CID stamp
      const idx = map.holes.findIndex((h: any) => Number(h.ref) === holeNum);
      const holesBefore = JSON.parse(JSON.stringify(map.holes));
      const { hole: merged } = mergeHole(idx < 0 ? null : map.holes[idx], incoming, { hasTee, hasGreen, teeConf, greenConf, now: Date.now() });
      // P12R3 (acceptance) — every writer of this route is an administrator (their own pin, or a golfer's pin they
      // accept): what the merge would ADD is held to the far-from-course rule before anything is stored.
      const geo = this.adminGeoGate(coordkey, holesBefore, [merged], b.geoOverride);
      if (geo.refuse) return geo.refuse;
      if (adminPin && row) { try { this.revBaseline(coordkey); } catch { /* history only */ } }
      if (idx < 0) map.holes.push(merged); else map.holes[idx] = merged;
      map.available = map.holes.length > 0;
      map.counts = { found: map.holes.length, greens: map.holes.filter((h: any) => Array.isArray(h.greenC)).length, bunkers: (map.counts && map.counts.bunkers) || 0, water: (map.counts && map.counts.water) || 0 };
      const mapConf = Math.max(Number(row && row.confidence) || 0, teeConf, greenConf);
      const mapProv = row && row.provenance && row.provenance !== "osm" ? row.provenance : "crowd";
      sql.exec(
        "INSERT INTO holemaps (coordkey,name,map,updated,provenance,confidence,version,verified) VALUES (?,?,?,?,?,?,?,0) ON CONFLICT(coordkey) DO UPDATE SET name=excluded.name, map=excluded.map, updated=excluded.updated, provenance=excluded.provenance, confidence=excluded.confidence, version=holemaps.version+1",
        coordkey, mapName, JSON.stringify(map), Date.now(), mapProv, mapConf, this.versionFloor(coordkey) + 1
      );
      // P12 round 3 — the geometry changed: the validation stamp is renewed (resolutions bound to the old geometry lapse).
      if (isIdKey(coordkey)) { try { this.stampMapAssoc(coordkey); } catch { /* */ } }
      if (b.by) { try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), "admin-pin", coordkey, "admin", String(b.by).slice(0, 60), JSON.stringify({ reason: String(b.reason || "administrator pin").slice(0, 200), evidence: pinEvidence || undefined, hole: holeNum, tee: hasTee, green: hasGreen, ...(geo.far ? { far: geo.far } : {}) })); } catch { /* */ }
        try { this.revSnap(coordkey, { by: String(b.by).slice(0, 60), op: "admin-pin", reason: String(b.reason || "administrator pin").slice(0, 200), evidence: pinEvidence, override: geo.far ? `far from the course's location (${(geo.far.maxM / 1000).toFixed(1)} km): ${geo.far.override}` : "" }); } catch { /* history only */ } }
      return Response.json({ ok: true, hole: map.holes.find((h: any) => Number(h.ref) === holeNum), holes: map.holes.length, ...(geo.far ? { far: geo.far } : {}) });
    }

    // WS-G — course QA: confirm / assign / clear the mapped tee box for one card tee on one hole. Stored on
    // the hole as teeSets[tee] = { c:[lat,lng], box, verified:true, src:"admin", at }. Geometry is untouched;
    // the coordinate is always a mapped box centroid or the hole line start chosen by the admin route.
    if (url.pathname.endsWith("/setteeassoc") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      if (!b || !b.coordkey || !b.tee || !Number.isFinite(Number(b.holeNum))) return Response.json({ ok: false, error: "bad-input" });
      // P12 round 3 — confirming a tee box on a course's earlier map is an administrator's explicit statement that the
      // map is this course's: under an id key it is adopted as an audited admin action (who + why), never silently.
      const res = this.resolveMap(String(b.coordkey), b.legacy ? String(b.legacy) : null, { scope: b.scope ? String(b.scope) : null, nameKey: b.nameKey ? String(b.nameKey) : null, courseName: b.courseName ? String(b.courseName) : null, wantHoles: Number(b.wantHoles) || 0, adopt: isIdKey(String(b.coordkey)) ? (b.by ? "admin" : false) : true, by: b.by ? String(b.by) : undefined, why: "tee box confirmed on the earlier map" });
      if (!res.row || res.unadopted) return Response.json({ ok: false, error: "no-saved-map", ...(res.unadopted ? { earlier: res.row.coordkey, hint: "assign the earlier map to this course first" } : {}) });
      let map: any = null; try { map = JSON.parse(res.row.map); } catch { /* */ }
      const h = map && Array.isArray(map.holes) ? map.holes.find((x: any) => Number(x?.ref) === Number(b.holeNum)) : null;
      if (!h) return Response.json({ ok: false, error: "hole-not-mapped" });
      const tee = String(b.tee).slice(0, 30);
      h.teeSets = h.teeSets && typeof h.teeSets === "object" ? h.teeSets : {};
      if (b.clear) delete h.teeSets[tee];
      else {
        const c = Array.isArray(b.c) && b.c.length >= 2 && Number.isFinite(Number(b.c[0])) && Number.isFinite(Number(b.c[1])) ? [Number(b.c[0]), Number(b.c[1])] : null;
        if (!c) return Response.json({ ok: false, error: "bad-coord" });
        h.teeSets[tee] = { c, box: Number.isInteger(b.box) ? b.box : null, verified: true, src: "admin", at: Date.now() };
      }
      sql.exec("UPDATE holemaps SET map=?, updated=?, version=COALESCE(version,1)+1 WHERE coordkey=?", JSON.stringify(map), Date.now(), res.row.coordkey);
      return Response.json({ ok: true, key: res.row.coordkey, teeSets: h.teeSets });
    }

    // WS-CID — validate a client-claimed map identity before it is used as a key: the catalog course must exist,
    // lie within 5 km of the map coordinate (when both are known), and a composed-nines layout must name nines
    // that this course actually has. Anything else -> ok:false and the caller keeps the WS-G name-scoped key.
    if (url.pathname.endsWith("/courseident")) {
      const cid = url.searchParams.get("cid") || "", layout = url.searchParams.get("layout") || "";
      // A round / Cup with no catalog id (created before WS-CID, or typed by name): resolve its identity ONLY when
      // exactly one catalog course at this facility carries that normalized name and it has no named nines
      // (composed nines need the played combination, which a name-only round does not record).
      const byName = url.searchParams.get("name");
      if (!cid && byName) {
        const sc = mapScope(byName);
        const lat = Number(url.searchParams.get("lat")), lng = Number(url.searchParams.get("lng"));
        if (!sc || !Number.isFinite(lat) || !Number.isFinite(lng)) return Response.json({ ok: false, reason: "no-name" });
        const d = 0.02;
        const near = (sql.exec("SELECT id,name,lat,lng,holes,provenance,verified,COALESCE(sandbox,0) AS sandbox FROM courses WHERE merged_into IS NULL AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?", lat - d, lat + d, lng - d * 1.5, lng + d * 1.5).toArray() as any[])
          .filter((r) => haversineM(lat, lng, Number(r.lat), Number(r.lng)) <= 1500 && mapScope(String(r.name || "")) === sc && CourseCatalog.nameResidue(r.name) === CourseCatalog.nameResidue(byName)); // East and West written in another script are two courses
        if (near.length !== 1) return Response.json({ ok: false, reason: near.length ? "ambiguous-name" : "no-match" });
        let holes: any[] = []; try { holes = JSON.parse(near[0].holes || "[]"); } catch { /* */ }
        if (holes.some((h: any) => h && h.nine)) return Response.json({ ok: false, reason: "nines-unknown" });
        { const ci = this.cardInfo(near[0].id, null); return Response.json({ ok: true, cid: near[0].id, name: near[0].name, byName: true, lat: Number(near[0].lat), lng: Number(near[0].lng), auth: CourseCatalog.authoritative(near[0]), sandbox: !!Number(near[0].sandbox), holes: ci.n, cardRev: ci.cardRev, cardState: ci.state, idKey: this.idKeyOf(near[0].id, null), today: todayFor(sql, near[0].id, null) }); }
      }
      // P12R §1 — the identity returned is the CANONICAL one: a merged record resolves to its survivor, the catalog's own
      // coordinate (never the caller's) is what a shared map is fetched at, and a facility with more than two named
      // nines has no "whole course" map — the played combination must be named.
      const canon = this.resolveId(cid);
      const r: any = sql.exec("SELECT id,name,lat,lng,holes,provenance,verified,COALESCE(sandbox,0) AS sandbox FROM courses WHERE id = ?", canon).toArray()[0];
      if (!r) return Response.json({ ok: false, reason: "unknown-course" });
      const lat = Number(url.searchParams.get("lat")), lng = Number(url.searchParams.get("lng"));
      if (r.lat != null && r.lng != null && Number.isFinite(lat) && Number.isFinite(lng) && haversineM(lat, lng, Number(r.lat), Number(r.lng)) > 5000) return Response.json({ ok: false, reason: "far" });
      let choles: any[] = []; try { choles = JSON.parse(r.holes || "[]"); } catch { /* */ }
      const have = new Set(choles.map((h: any) => String(h?.nine ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16)).filter(Boolean));
      if (layout) {
        if (!validLayout(layout)) return Response.json({ ok: false, reason: "bad-layout" });
        if (!layout.slice(2).split("+").every((n) => have.has(n))) return Response.json({ ok: false, reason: "unknown-nines" });
      } else if (have.size > 2) return Response.json({ ok: false, reason: "layout-required" });
      // P12 round 3 — everything a shared map is built from comes back from HERE: the canonical name, the coordinate,
      // the physical hole count of the layout and the scorecard revision. Nothing of the kind is taken from a request.
      const ci = this.cardInfo(r.id, layout || null);
      // P12R3 — the administrator's nine -> loop assignments for exactly what is being played (all of its nines, or none).
      const lk = this.loopLinks(r.id), wantN = layout ? layout.slice(2).split("+") : [""];
      const loops = wantN.every((n) => lk.has(n)) ? wantN.map((n) => ({ nine: n, loop: lk.get(n)!.loop, start: lk.get(n)!.start })) : null;
      return Response.json({ ok: true, cid: r.id, name: r.name, lat: r.lat == null ? null : Number(r.lat), lng: r.lng == null ? null : Number(r.lng), sandbox: !!r.sandbox, auth: CourseCatalog.authoritative(r), holes: ci.n, cardRev: ci.cardRev, cardState: ci.state, layout: layout || null, loops, idKey: this.idKeyOf(r.id, layout || null), today: todayFor(sql, r.id, layout || null) });
    }
    // P12R3 — nine -> OpenStreetMap loop assignments (administrator, audited). The Worker has already checked that the
    // loop exists on this course's ground and supplies its label and first tee.
    if (url.pathname.endsWith("/looplinks")) {
      const id = this.resolveId(url.searchParams.get("id") || "");
      return Response.json({ ok: true, links: [...this.loopLinks(id).entries()].map(([nine, v]) => ({ nine, ...v })) });
    }
    if (url.pathname.endsWith("/looplink") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      const id = this.resolveId(String(b?.id || "")), by = String(b?.by || "admin").slice(0, 60), reason = CourseCatalog.note(b?.reason, b?.remove ? "Loop assignment removed" : "Loop assigned", 300);
      const c: any = sql.exec("SELECT id,holes FROM courses WHERE id = ?", id).toArray()[0];
      if (!c) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      let ch: any[] = []; try { ch = JSON.parse(c.holes || "[]"); } catch { ch = []; }
      const have = new Set(ch.map((h: any) => CourseCatalog.nineKey(h?.nine)).filter(Boolean));
      const nine = CourseCatalog.nineKey(b?.nine), key = `cid:${id}`;
      if (nine ? !have.has(nine) : have.size > 0) return Response.json({ ok: false, error: "unknown-nine", nines: [...have] }, { status: 400 });
      const prev = this.loopLinks(id).get(nine) || null;
      // A map banked automatically for a selection that includes this nine was built from the earlier assignment (or
      // from none): it is dropped so the next read builds from the new one. Administrators' and verified maps stay.
      // P12R3 (review) — such a map may carry work a person did (a golfer pin an administrator accepted, a confirmed
      // tee): before it is dropped, the map as it stood is written to its revision history (restorable, with who and
      // why), and the person-made ends of the holes OUTSIDE the nine being reassigned are listed on that revision so
      // the next validated build receives them again (/savemap). The version of the rebuilt map carries on from the
      // history; it never restarts below a version the history already holds.
      const dropAuto = () => { let n = 0; for (const r of sql.exec("SELECT coordkey,map,provenance FROM holemaps WHERE (coordkey = ? OR coordkey LIKE ?) AND name = 'osm' AND COALESCE(verified,0) = 0", key, key + "/n:%").toArray() as any[]) { const ck = String(r.coordkey), idn = CourseCatalog.identOf(ck); if (!idn) continue; const lay = idn.layout ? idn.layout.slice(2).split("+") : []; const uses = nine ? lay.includes(nine) : !idn.layout; if (!uses) continue;
        try { let m: any = null; try { m = JSON.parse(r.map); } catch { m = null; }
          const touched = (Array.isArray(m?.holes) ? m.holes : []).filter((h: any) => CourseCatalog.personMade(h)).map((h: any) => Number(h.ref)).filter(Number.isFinite);
          if (touched.length || (r.provenance && r.provenance !== "osm")) {
            let from = 0, lo = 0, hi = 0; for (const nn of lay) { const size = ch.filter((h: any) => CourseCatalog.nineKey(h?.nine) === nn).length || 9; if (nn === nine) { lo = from + 1; hi = from + size; } from += size; }
            const carry = nine ? touched.filter((x: number) => x < lo || x > hi) : [];
            this.revBaseline(ck); this.revSnap(ck, { by, op: "loop-reassign", reason: `Dropped for a new loop assignment (${nine || "whole course"}): ${reason}`.slice(0, 300), evidence: touched.length ? `person-made ends on hole${touched.length === 1 ? "" : "s"} ${touched.join(", ")}` : "", override: JSON.stringify({ carry }) });
          } } catch { /* history only */ }
        sql.exec("DELETE FROM holemaps WHERE coordkey = ?", ck); n++; }
        // P12R3 (review 3) — a list written by an EARLIER drop is still waiting when no build has been banked since. The
        // nine being re-assigned now may be one that list covers: its holes leave the list (for the whole course, every
        // hole), so the rule "pins on a re-assigned nine are not carried" holds over any sequence of assignments.
        try { for (const r of sql.exec("SELECT coordkey, MAX(id) AS id FROM maprev WHERE coordkey = ? OR coordkey LIKE ? GROUP BY coordkey", key, key + "/n:%").toArray() as any[]) {
          const ck = String(r.coordkey), idn = CourseCatalog.identOf(ck); if (!idn) continue;
          if (sql.exec("SELECT 1 FROM holemaps WHERE coordkey = ?", ck).toArray().length) continue; // a stored map: nothing is waiting
          const last: any = sql.exec("SELECT id,op,override FROM maprev WHERE id = ?", Number(r.id)).toArray()[0]; if (!last || last.op !== "loop-reassign") continue;
          let ov: any = {}; try { ov = JSON.parse(last.override || "{}") || {}; } catch { ov = {}; }
          const list: number[] = (Array.isArray(ov.carry) ? ov.carry : []).map(Number).filter(Number.isFinite); if (!list.length) continue;
          const lay = idn.layout ? idn.layout.slice(2).split("+") : []; if (nine ? !lay.includes(nine) : !!idn.layout) continue;
          let from = 0, lo = 0, hi = 0; for (const nn of lay) { const size = ch.filter((h: any) => CourseCatalog.nineKey(h?.nine) === nn).length || 9; if (nn === nine) { lo = from + 1; hi = from + size; } from += size; }
          const keep = nine ? list.filter((x) => x < lo || x > hi) : [], gone = list.filter((x) => !keep.includes(x)); if (!gone.length) continue;
          sql.exec("UPDATE maprev SET override = ? WHERE id = ?", JSON.stringify({ ...ov, carry: keep, uncarried: [...(Array.isArray(ov.uncarried) ? ov.uncarried : []), ...gone] }), Number(last.id));
          sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), "loop-carry-drop", ck, "admin", by, JSON.stringify({ reason, nine, holes: gone, rev: Number(last.id) }));
        } } catch { /* history only */ }
        return n; };
      if (b.remove) {
        if (!prev) return Response.json({ ok: false, error: "not-assigned" }, { status: 404 });
        sql.exec("DELETE FROM looplink WHERE cid = ? AND nine = ?", id, nine); const dropped = dropAuto();
        sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), "loop-unmap", key, "admin", by, JSON.stringify({ reason, nine, was: prev.loop, evidence: `${nine || "whole course"} was ${prev.label}`, dropped }));
        return Response.json({ ok: true, removed: true, dropped, links: [...this.loopLinks(id).entries()].map(([n, v]) => ({ nine: n, ...v })) });
      }
      const loop = String(b?.loop || "").slice(0, 60), label = String(b?.label || loop).slice(0, 120);
      const st = Array.isArray(b?.start) && Number.isFinite(Number(b.start[0])) && Number.isFinite(Number(b.start[1])) && Math.abs(Number(b.start[0])) <= 90 && Math.abs(Number(b.start[1])) <= 180 ? [Number(b.start[0]), Number(b.start[1])] : null;
      if (!loop || /[\u0000-\u001f]/.test(loop) || !st) return Response.json({ ok: false, error: "bad-loop" }, { status: 400 });
      // one loop is one nine: the same loop cannot be two nines of a course
      const clash = [...this.loopLinks(id).entries()].find(([n, v]) => n !== nine && v.loop === loop);
      if (clash) return Response.json({ ok: false, error: "loop-in-use", nine: clash[0] }, { status: 409 });
      sql.exec("INSERT INTO looplink (cid,nine,loop,label,start_lat,start_lng,by_txt,at,reason) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(cid,nine) DO UPDATE SET loop=excluded.loop, label=excluded.label, start_lat=excluded.start_lat, start_lng=excluded.start_lng, by_txt=excluded.by_txt, at=excluded.at, reason=excluded.reason", id, nine, loop, label, st[0], st[1], by, Date.now(), reason);
      const dropped = dropAuto();
      sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), "loop-map", key, "admin", by, JSON.stringify({ reason, nine, loop, label, start: st, was: prev ? prev.loop : null, evidence: `${nine || "whole course"} = ${label}${prev ? ` (was ${prev.label})` : ""}`, dropped }));
      return Response.json({ ok: true, dropped, links: [...this.loopLinks(id).entries()].map(([n, v]) => ({ nine: n, ...v })) });
    }
    // WS-CID — admin: explicitly assign an earlier (name-scoped or coordinate-only) map to a course id when the
    // automatic copy refused it as ambiguous. Copy only (the source row is untouched); never over an existing id map.
    // LGCID: the Worker checks the admin's typed identity confirmation first; every attempt (applied or refused) is
    // audited in `mapaudit` with who and why; an existing VERIFIED id map is refused with its own error.
    if (url.pathname.endsWith("/claimmap") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      const key = String(b?.key || ""), src = String(b?.source || ""), by = String(b?.by || "admin").slice(0, 60);
      const audit = (op: string, detail: string) => { try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), op, key, src, by, detail.slice(0, 300)); } catch { /* */ } };
      const refuse = (error: string, extra: Record<string, unknown> = {}) => { audit("claim.refused", error + (extra.to ? ` (${extra.to})` : "")); return Response.json({ ok: false, error, ...extra }); };
      const idn = CourseCatalog.identOf(key);
      if (!idn || !src || isIdKey(src)) return Response.json({ ok: false, error: "bad-input" });
      const cur: any = sql.exec("SELECT verified,version,provenance,updated FROM holemaps WHERE coordkey = ?", key).toArray()[0];
      if (cur) return Number(cur.verified) ? refuse("verified-exists", { existing: { verified: true, version: Number(cur.version) || 1, provenance: cur.provenance || null, updated: Number(cur.updated) || null } })
        : refuse("exists", { existing: { verified: false, version: Number(cur.version) || 1, provenance: cur.provenance || null, updated: Number(cur.updated) || null } });
      if (b?.check) return Response.json({ ok: true, check: true }); // pre-check only (the Worker then asks for confirmation)
      const lrow: any = sql.exec("SELECT coordkey,map,name,provenance,confidence,version,verified FROM holemaps WHERE coordkey = ?", src).toArray()[0];
      if (!lrow) return refuse("no-source");
      let lmap: any = null; try { lmap = JSON.parse(lrow.map); } catch { /* */ }
      if (lmap?.cid && lmap.cid !== idn.cid) return refuse("stamped-other-course", { to: lmap.cid });
      const other = (sql.exec("SELECT coordkey FROM holemaps WHERE legacy_of = ?", src).toArray() as any[]).map((r) => String(r.coordkey)).filter((k) => isIdKey(k) && k !== key);
      if (other.length) return refuse("assigned", { to: other[0] });
      const m = lmap && typeof lmap === "object" ? { ...lmap, cid: idn.cid, layout: idn.layout, ...(Number(lrow.verified) ? {} : { tiedBy: "admin" }) } : lmap; // P13: assigning it IS the administrator's statement that this is the course's map
      sql.exec("INSERT OR IGNORE INTO holemaps (coordkey,name,map,updated,provenance,confidence,version,verified,legacy_of) VALUES (?,?,?,?,?,?,?,?,?)",
        key, lrow.name, JSON.stringify(m), Date.now(), lrow.provenance, lrow.confidence, Number(lrow.version) || 1, Number(lrow.verified) ? 1 : 0, src);
      try { this.stampMapAssoc(key); } catch { /* */ }
      audit("claim", `${String(b?.confirm || "").slice(0, 160)} · ${Array.isArray(lmap?.holes) ? lmap.holes.length : 0} holes${Number(lrow.verified) ? " · verified" : ""}${b?.note ? " · " + String(b.note).slice(0, 100) : ""}`);
      return Response.json({ ok: true, key, from: src, verified: !!Number(lrow.verified) });
    }
    // LGCID — admin course QA: earlier maps near a course that could be assigned to one of its id keys, with
    // provenance (source, who/when, hole count, verified, which key it was stored under) and the reason the automatic
    // copy refused it. Read-only.
    if (url.pathname.endsWith("/mapcandidates") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      const key = String(b?.key || ""); const idn = CourseCatalog.identOf(key);
      const lat = Number(b?.lat), lng = Number(b?.lng);
      if (!idn || !Number.isFinite(lat) || !Number.isFinite(lng)) return Response.json({ ok: false, error: "bad-input" });
      const course: any = sql.exec("SELECT id,name FROM courses WHERE id = ?", idn.cid).toArray()[0];
      const selfName = course ? String(course.name || "") : null;
      const d = 0.02;
      const sibRows = (sql.exec("SELECT id,name,lat,lng FROM courses WHERE id <> ? AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?", idn.cid, lat - d, lat + d, lng - d * 1.5, lng + d * 1.5).toArray() as any[])
        .filter((r) => haversineM(lat, lng, Number(r.lat), Number(r.lng)) <= 1500);
      const siblings = sibRows.map((r) => String(r.name || ""));
      const curRow: any = sql.exec("SELECT name,map,provenance,version,verified,updated,legacy_of FROM holemaps WHERE coordkey = ?", key).toArray()[0];
      let curHoles = 0; try { curHoles = (JSON.parse(curRow?.map || "{}").holes || []).length; } catch { /* */ }
      const existing = curRow ? { verified: !!Number(curRow.verified), version: Number(curRow.version) || 1, provenance: curRow.provenance || null, name: curRow.name || null, updated: Number(curRow.updated) || null, holes: curHoles, from: curRow.legacy_of || null } : null;
      // Rows stored under a coordinate (or coordinate|name) key within 1.5 km of the course.
      const pre = (x: number) => { const t = x.toFixed(4); return t.slice(0, t.indexOf(".") + 2); };
      const rows = (sql.exec("SELECT coordkey,name,map,provenance,confidence,version,verified,updated FROM holemaps WHERE coordkey NOT LIKE 'cid:%' AND coordkey LIKE ?", pre(lat) + "%").toArray() as any[])
        .filter((r) => { const [la, ln] = String(r.coordkey).split("|")[0].split(",").map(Number); return Number.isFinite(la) && Number.isFinite(ln) && haversineM(lat, lng, la, ln) <= 1500; }).slice(0, 30);
      const out = rows.map((r) => {
        const k = String(r.coordkey), kind: "scoped" | "coord" = k.includes("|") ? "scoped" : "coord";
        let mp: any = null; try { mp = JSON.parse(r.map); } catch { /* */ }
        const claimedBy = (sql.exec("SELECT coordkey FROM holemaps WHERE legacy_of = ?", k).toArray() as any[]).map((x) => String(x.coordkey));
        const holes = Array.isArray(mp?.holes) ? mp.holes.length : 0;
        const dec: { ok: boolean; reason: string } = idAdoptable({ ident: idn, key, selfName, source: kind, srcScope: kind === "scoped" ? k.split("|")[1] || null : null, siblings, claimedBy,
          legacyName: r.name, legacyMapScope: mp?.scope || null, legacyOsmName: mp?.osmName || null, legacyCid: mp?.cid || null, legacyLayout: mp?.layout || null, legacyHoles: holes, wantHoles: Number(b?.wantHoles) || 0 });
        const [cl, cn] = k.split("|")[0].split(",").map(Number);
        // The automatic copy only ever looks at this course's own name key and its own coordinate key.
        const own = k.split("|")[0] === `${lat.toFixed(4)},${lng.toFixed(4)}` && (kind === "coord" || (k.split("|")[1] || "") === (mapScope(selfName) || ""));
        if (!own) { (dec as any).ok = false; dec.reason = kind === "scoped" && k.split("|")[0] === `${lat.toFixed(4)},${lng.toFixed(4)}` ? `stored under another name ("${k.split("|")[1]}"), never copied automatically` : `stored at another coordinate (${Math.round(haversineM(lat, lng, cl, cn))} m away), never copied automatically`; }
        return { key: k, keyedBy: kind === "scoped" ? { kind: "name", name: k.split("|")[1], coord: k.split("|")[0] } : { kind: "coordinate", coord: k },
          distanceM: Math.round(haversineM(lat, lng, cl, cn)), name: r.name || null, osmName: mp?.osmName || null, provenance: r.provenance || (r.name && r.name !== "osm" ? "crowd" : "osm"),
          confidence: Number.isFinite(Number(r.confidence)) ? Number(r.confidence) : null, version: Number(r.version) || 1, verified: !!Number(r.verified), updated: Number(r.updated) || null, holes,
          stampedFor: mp?.cid ? { cid: mp.cid, layout: mp.layout || null } : null, assignedTo: claimedBy.filter((x) => isIdKey(x)),
          auto: dec.ok ? "would copy automatically" : dec.reason, autoOk: dec.ok };
      });
      const audit = (sql.exec("SELECT at,op,key,source,by_txt,detail FROM mapaudit WHERE key LIKE ? ORDER BY at DESC LIMIT 20", `cid:${idn.cid}%`).toArray() as any[]).map((a) => ({ at: a.at, op: a.op, key: a.key, source: a.source, by: a.by_txt, detail: a.detail }));
      return Response.json({ ok: true, key, existing, candidates: out, siblings: sibRows.map((r) => ({ id: r.id, name: r.name })), audit });
    }

    // P11 §4 — universal mapper: an ADMIN edit of a saved hole map (tee / green-centre placement per physical hole,
    // and verification). Read-check-write in one DO turn: the version the admin saw must still be current (stale
    // edits refused), changing or verifying a VERIFIED map needs evidence, and every edit is audited (mapaudit) with
    // the previous placements so it can be put back. Par is never written here: the scorecard is the par authority.
    // P12 §4 — the GS2 Test Golf Club's synthetic course. Idempotent: created once (card + verified synthetic hole
    // map), flagged `sandbox` so no golfer-facing list returns it. `reset` (platform owner, audited) restores the
    // canonical card and map after testing has changed them. `q` answers the eligible searcher's query.
    if (url.pathname.endsWith("/sandboxcourse") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      // P12R §3 — the test club's own activity feed: the test rounds started on its course (newest 40). Kept here,
      // beside the test course, and never joined with real-course activity.
      if (b.note && typeof b.note.code === "string") { const l = ((await this.ctx.storage.get<any[]>("sbxRounds")) || []).filter((x) => x.code !== b.note.code); l.unshift({ code: b.note.code.slice(0, 12), at: Date.now(), by: String(b.note.by || "").slice(0, 80) }); await this.ctx.storage.put("sbxRounds", l.slice(0, 40));
        // P12R3 (review) — revocation is pushed to EVERY test round on record, not only the 40 the activity feed shows.
        const all = ((await this.ctx.storage.get<string[]>("sbxCodes")) || []).filter((x) => x !== b.note.code.slice(0, 12)); all.unshift(b.note.code.slice(0, 12)); await this.ctx.storage.put("sbxCodes", all.slice(0, 5000));
        return Response.json({ ok: true }); }
      // P13 (workstream D) — the audited test-club reset clears the activity feed (the feed only; test rounds keep their
      // revocation list, so a removed tester still loses every round).
      if (b.clearActivity) { const n = ((await this.ctx.storage.get<any[]>("sbxRounds")) || []).length; await this.ctx.storage.put("sbxRounds", []); return Response.json({ ok: true, cleared: n }); }
      if (b.activity) { const rounds = (await this.ctx.storage.get<any[]>("sbxRounds")) || []; return Response.json({ ok: true, rounds, ...(b.all ? { codes: [...new Set([...((await this.ctx.storage.get<string[]>("sbxCodes")) || []), ...rounds.map((x: any) => String(x?.code || ""))])] } : {}) }); }
      const hit = () => { const id = sql.exec("SELECT id FROM courses WHERE sandbox = 1 LIMIT 1").toArray()[0]?.id as string | undefined; return id || null; };
      let id = hit(); const fresh = !id;
      if (b.ensure || b.reset) {
        if (!id || b.reset) {
          const card = sandboxCard();
          if (!id) {
            const up: any = await (await this.route(new Request("https://do/upsert", { method: "POST", body: JSON.stringify({ name: SANDBOX_NAME, where: SANDBOX_WHERE, lat: SANDBOX_ORIGIN[0], lng: SANDBOX_ORIGIN[1], ...card, source: "manual", coordSrc: "admin" }) }))).json();
            id = up?.id || null; if (!id) return Response.json({ ok: false, error: "sandbox-create-failed" }, { status: 500 });
          }
          sql.exec("UPDATE courses SET sandbox = 1, name = ?, where_txt = ?, lat = ?, lng = ?, holes = ?, tees = ?, default_tee = ?, verified = 1, archived = 0, merged_into = '~sandbox' WHERE id = ?", SANDBOX_NAME, SANDBOX_WHERE, SANDBOX_ORIGIN[0], SANDBOX_ORIGIN[1], JSON.stringify(card.holes), JSON.stringify(card.tees), card.defaultTee, id);
          const key = "cid:" + id, map = { ...sandboxMap(), cid: id, layout: null };
          const prev = sql.exec("SELECT version FROM holemaps WHERE coordkey = ?", key).toArray()[0] as any;
          const ver = (Number(prev?.version) || 0) + 1;
          if (prev) sql.exec("UPDATE holemaps SET map = ?, name = 'admin', updated = ?, provenance = 'admin', confidence = 0.99, verified = 1, version = ? WHERE coordkey = ?", JSON.stringify(map), Date.now(), ver, key);
          else sql.exec("INSERT INTO holemaps (coordkey,name,map,updated,provenance,confidence,version,verified) VALUES (?,?,?,?,?,?,?,1)", key, "admin", JSON.stringify(map), Date.now(), "admin", 0.99, ver);
          try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), fresh ? "sandbox-create" : "sandbox-reset", key, "admin", String(b.by || "platform").slice(0, 60), JSON.stringify({ reason: String(b.reason || (fresh ? "test course provisioned" : "test course reset")).slice(0, 200), version: ver, evidence: "synthetic course generated by GS2 (worker/sandboxCourse.ts)" })); } catch { /* */ }
          try { this.stampMapAssoc(key); } catch { /* diagnostic only */ }
        }
      }
      if (!id) return Response.json({ ok: true, id: null });
      const row = sql.exec("SELECT id,name,where_txt,lat,lng FROM courses WHERE id = ?", id).toArray()[0] as any;
      const q = String(b.q || "").trim().toLowerCase();
      const match = !!q && q.length >= 2 && (SANDBOX_NAME.toLowerCase().includes(q) || q.split(/\s+/).every((t: string) => SANDBOX_NAME.toLowerCase().includes(t)));
      return Response.json({ ok: true, id, created: fresh && !!(b.ensure || b.reset), reset: !!b.reset && !fresh, course: { id: row.id, name: row.name, where: row.where_txt, lat: row.lat, lng: row.lng, sandbox: true }, match });
    }
    if (url.pathname.endsWith("/issandbox")) { const id = this.resolveId(url.searchParams.get("id") || ""); /* P12R3: an alias / merged id is judged by the record it resolves to */ return Response.json({ sandbox: !!id && !!sql.exec("SELECT 1 FROM courses WHERE id = ? AND sandbox = 1", id).toArray().length }); }

    // P12R3 — the workspace's private draft. op: get | save | discard | build (the map the draft would publish, for the
    // preview). Nothing here touches holemaps, so nothing here can reach a golfer.
    if (url.pathname.endsWith("/mapdraft") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null); const key = String(b?.coordkey || ""); const idn = CourseCatalog.identOf(key);
      if (!key || !idn) return Response.json({ ok: false, error: "bad-key" }, { status: 400 });
      const row: any = sql.exec("SELECT map, version, verified FROM holemaps WHERE coordkey = ?", key).toArray()[0];
      const cur = row ? Number(row.version) || 1 : 0;
      const dr: any = sql.exec("SELECT base_version, holes, by_txt, created, updated, noref, outline FROM mapdraft WHERE coordkey = ?", key).toArray()[0];
      const draftOut = () => { if (!dr) return null; let holes: any[] = []; try { holes = JSON.parse(dr.holes); } catch { /* */ } let boundary: any; try { boundary = dr.outline ? JSON.parse(dr.outline) : undefined; } catch { /* */ } return { baseVersion: Number(dr.base_version) || 0, holes, ...(boundary ? { boundary } : {}), by: dr.by_txt || "", created: Number(dr.created) || null, updated: Number(dr.updated) || null, stale: (Number(dr.base_version) || 0) !== cur, noRef: !!Number(dr.noref) }; };
      if (b.op === "get") return Response.json({ ok: true, draft: draftOut(), version: cur });
      if (b.op === "discard") { sql.exec("DELETE FROM mapdraft WHERE coordkey = ?", key); return Response.json({ ok: true, discarded: !!dr }); }
      if (b.op === "save") {
        if (Number(b.baseVersion) !== cur) return Response.json({ ok: false, error: "stale-map", version: cur }, { status: 409 });
        const c = CourseCatalog.cleanDraftHoles(b.holes), ol = CourseCatalog.cleanOutline(b.boundary); if (!c.holes) return Response.json({ ok: false, ...c }, { status: 400 }); if (ol === null) return Response.json({ ok: false, error: "bad-shape", field: "boundary" }, { status: 400 });
        const txt = JSON.stringify(c.holes); if (txt.length > 1_400_000) return Response.json({ ok: false, error: "draft-too-large" }, { status: 413 });
        const now = Date.now();
        sql.exec("INSERT INTO mapdraft (coordkey,base_version,holes,by_txt,created,updated,noref,outline) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(coordkey) DO UPDATE SET base_version = excluded.base_version, holes = excluded.holes, by_txt = excluded.by_txt, updated = excluded.updated, noref = excluded.noref, outline = excluded.outline", key, cur, txt, String(b.by || "admin").slice(0, 60), now, now, b.noRef ? 1 : 0, ol === undefined ? null : JSON.stringify(ol));
        return Response.json({ ok: true, baseVersion: cur, updated: now, holes: c.holes.length, noRef: !!b.noRef });
      }
      if (b.op === "build") {
        let pub: any = null; try { pub = row ? JSON.parse(row.map) : null; } catch { return Response.json({ ok: false, error: "map-unreadable" }, { status: 500 }); }
        const d = draftOut();
        if (!d) return Response.json({ ok: true, draft: false, map: pub, changes: [], verified: row ? !!Number(row.verified) : false, version: cur });
        const built = CourseCatalog.buildFromDraft(pub, d.holes, idn, d.boundary);
        // what Publish would do to the verified flag: a plain publish over a verified map needs evidence and keeps it
        return Response.json({ ok: true, draft: true, stale: d.stale, map: built.map, changes: built.changes, verified: row ? !!Number(row.verified) : false, version: cur, updated: d.updated, by: d.by });
      }
      return Response.json({ ok: false, error: "bad-op" }, { status: 400 });
    }
    // P12R3 — publish the draft (the published revision is what golfers receive) or restore an earlier revision as a
    // NEW revision. Version-checked, reason required, evidence on a verified map, audited. A map that fails association
    // against the course's scorecard is published only with an explicit override reason, and is recorded as such.
    if ((url.pathname.endsWith("/mappublish") || url.pathname.endsWith("/maprestore")) && request.method === "POST") {
      const restoring = url.pathname.endsWith("/maprestore");
      const b = await request.json<any>().catch(() => null); const key = String(b?.coordkey || ""); const idn = CourseCatalog.identOf(key);
      let reason = String(b?.reason || "").trim().slice(0, 200); const evidence = String(b?.evidence || "").trim().slice(0, 300);
      // P13 — disagreements are confirmed with one tap (`confirm: true`), not argued in writing; a note stays possible
      const confirmed = b?.confirm === true, override = String(b?.override || "").trim().slice(0, 300) || (confirmed ? "confirmed by the administrator" : "");
      if (!key || !idn) return Response.json({ ok: false, error: "bad-key" }, { status: 400 });
      const row: any = sql.exec("SELECT map, version, verified FROM holemaps WHERE coordkey = ?", key).toArray()[0];
      const cur = row ? Number(row.version) || 1 : 0; const wasVerified = !!(row && Number(row.verified));
      if (Number(b.baseVersion) !== cur) return Response.json({ ok: false, error: "stale-map", version: cur }, { status: 409 });
      let map: any, changes: any[] = [], verified = 0, fromRev: number | null = null, noRef = false, placed: number[] = [];
      const refAck = String(b?.refAck === true ? "" : b?.refAck || "").trim().slice(0, 300) || (confirmed || b?.refAck === true ? "confirmed by the administrator (no imagery on screen)" : "");
      if (restoring) {
        const rv: any = sql.exec("SELECT id, version, verified, map FROM maprev WHERE id = ? AND coordkey = ?", Number(b.rev) || 0, key).toArray()[0];
        if (!rv || !row) return Response.json({ ok: false, error: "no-revision" }, { status: 404 });
        if (Number(rv.version) === cur) return Response.json({ ok: false, error: "no-changes", message: "That revision is the published map." }, { status: 400 });
        try { map = JSON.parse(rv.map); } catch { return Response.json({ ok: false, error: "map-unreadable" }, { status: 500 }); }
        fromRev = Number(rv.id); verified = Number(rv.verified) ? 1 : 0; changes = [{ field: "restore", from: `version ${cur}`, to: `version ${Number(rv.version)}` }];
      } else {
        const dr: any = sql.exec("SELECT base_version, holes, noref, outline FROM mapdraft WHERE coordkey = ?", key).toArray()[0];
        if (!dr) return Response.json({ ok: false, error: "no-draft" }, { status: 404 });
        noRef = !!Number(dr.noref);
        if ((Number(dr.base_version) || 0) !== cur) return Response.json({ ok: false, error: "stale-map", version: cur }, { status: 409 });
        let pub: any = null, dh: any[] = []; try { pub = row ? JSON.parse(row.map) : null; dh = JSON.parse(dr.holes); } catch { return Response.json({ ok: false, error: "map-unreadable" }, { status: 500 }); }
        // A hole GS2 placed and was not sure of is looked at by a person before it can be published. The others are named in the one question before publishing.
        const doubt = dh.filter((h: any) => h?.prop && !h.prop.sure).map((h: any) => Number(h.ref)).sort((x: number, y: number) => x - y); if (doubt.length) return Response.json({ ok: false, error: "proposals-open", holes: doubt }, { status: 409 }); placed = dh.filter((h: any) => h?.prop).map((h: any) => Number(h.ref)).sort((x: number, y: number) => x - y);
        const built = CourseCatalog.buildFromDraft(pub, dh, idn, dr.outline ? JSON.parse(dr.outline) : undefined); map = built.map; changes = built.changes;
        if (!changes.length && !b.verify) return Response.json({ ok: false, error: "no-changes" }, { status: 400 });
        verified = b.verify || wasVerified ? 1 : 0;
      }
      // association against the scorecard, recomputed on exactly what would be published
      const { card, authoritative } = this.mapCardFor(key);
      // P13 — publishing (or restoring) in the workspace is a person's decision that this is this course's map
      if (map && typeof map === "object") { map.tiedBy = "admin"; delete map.tiedCard; }
      if (reason.length < 3) reason = restoring ? `Version ${changes[0]?.to?.replace("version ", "") || "?"} restored` : CourseCatalog.changeNote(changes, b.verify ? "Published and verified" : "Published");
      const rep = card ? assocReport(Array.isArray(map?.holes) ? map.holes : [], card) : null;
      const ciP = this.cardInfo(idn.cid, idn.layout), offHoles = rep ? holesToHold(rep) : [];
      const assoc = rep ? { status: rep.status, fails: rep.fails, measured: rep.measured, authoritative, failing: rep.holes.filter((h) => h.verdict === "fails").map((h) => h.num).slice(0, 36), summary: String(rep.suggestion?.detail || rep.issues[0] || "").slice(0, 200) } : null;
      const failsAssoc = !!rep && rep.status === "mismatch";
      if (failsAssoc && override.length < 12) return Response.json({ ok: false, error: "assoc-override-required", assoc, message: "This map does not match the course's scorecard. Publish it only if you are sure the map is right." }, { status: 409 });
      // P12R3 (acceptance) — what this publish / restore ADDS to the published map is held to the far-from-course rule.
      let pubHoles: any[] = []; try { const pm = row ? JSON.parse(row.map) : null; pubHoles = Array.isArray(pm?.holes) ? pm.holes : []; } catch { pubHoles = []; }
      const geo = this.adminGeoGate(key, pubHoles, Array.isArray(map?.holes) ? map.holes : [], b.geoOverride);
      if (b.preview) return Response.json({ ok: true, preview: true, changes, verified: !!verified, assoc, override: failsAssoc, off: offHoles, noRef, ...(placed.length ? { placed } : {}), ...(geo.found ? { far: geo.found } : {}) });
      if (geo.refuse) return geo.refuse;
      // P12F — geometry placed with no imagery or street map on screen is published only with a statement of what it
      // was checked against (recorded on the audit entry and the revision). Missing imagery never publishes silently.
      if (noRef && refAck.length < 12) return Response.json({ ok: false, error: "reference-ack-required", message: "Some positions were placed with no imagery on screen. Check them before you publish." }, { status: 409 });
      if (placed.length && !confirmed) return Response.json({ ok: false, error: "proposals-unseen", holes: placed }, { status: 409 });
      this.revBaseline(key);
      if (failsAssoc && ciP.cardRev) map.tiedCard = ciP.cardRev; // accepted against this scorecard revision only
      const txt = JSON.stringify(map), now = Date.now();
      if (!row) sql.exec("INSERT INTO holemaps (coordkey,name,map,updated,provenance,confidence,version,verified) VALUES (?,?,?,?,?,?,1,?)", key, "admin", txt, now, "admin", verified ? 0.99 : 0.97, verified);
      else sql.exec("UPDATE holemaps SET map = ?, updated = ?, name = 'admin', provenance = 'admin', confidence = ?, verified = ?, version = version + 1 WHERE coordkey = ?", txt, now, verified ? 0.99 : 0.97, verified, key);
      if (!restoring) sql.exec("DELETE FROM mapdraft WHERE coordkey = ?", key);
      const by = String(b.by || "admin").slice(0, 60);
      const op = restoring ? (failsAssoc ? "admin-restore-override" : "admin-restore") : failsAssoc ? "admin-publish-override" : "admin-publish";
      let detail = JSON.stringify({ reason, evidence, ...(noRef ? { noReference: refAck } : {}), ...(failsAssoc ? { override, assoc } : {}), ...(geo.far ? { far: geo.far } : {}), ...(fromRev ? { fromRev } : {}), changes });
      if (detail.length > 4000) detail = JSON.stringify({ reason, evidence, ...(noRef ? { noReference: refAck } : {}), ...(failsAssoc ? { override, assoc: { status: assoc!.status, fails: assoc!.fails } } : {}), ...(geo.far ? { far: geo.far } : {}), ...(fromRev ? { fromRev } : {}), changes: changes.map((c) => ({ ref: c.ref, field: c.field, ...(c.field === "number" ? { from: c.from, to: c.to } : {}) })).slice(0, 120) }).slice(0, 4000);
      try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", now, op, key, "admin", by, detail); } catch { /* audit table predates */ }
      const farWhy = geo.far ? `far from the course's location (${(geo.far.maxM / 1000).toFixed(1)} km): ${geo.far.override}` : "";
      this.revSnap(key, { by, op, reason, evidence, override: [failsAssoc ? override : "", farWhy, noRef ? `placed without imagery; checked against: ${refAck}` : ""].filter(Boolean).join("; ").slice(0, 600), assoc, fromRev });
      // Shared-map rules: the published geometry gets a fresh validation stamp (scorecard revision + geometry + engine).
      // Publishing changes nothing about what a golfer is shown per hole: every read still judges the map against the
      // authoritative scorecard, so a hole it contradicts stays held (also on a verified map, until an administrator
      // resolves it for exactly this scorecard revision and this geometry; resolutions for other geometry do not apply).
      let accepted: number[] = []; if ((confirmed || failsAssoc) && offHoles.length) { try { accepted = this.acceptHoles(key, by, reason); } catch { accepted = []; } }
      try { this.stampMapAssoc(key); } catch { /* diagnostic only */ }
      let integrity: any = null; try { const r2: any = sql.exec("SELECT map,verified,validation,resolved FROM holemaps WHERE coordkey = ?", key).toArray()[0]; integrity = this.integrityOf(key, r2); if (integrity) delete integrity.card; } catch { /* */ }
      return Response.json({ ok: true, version: cur + 1, verified: !!verified, changes, assoc, override: failsAssoc, integrity, ...(accepted.length ? { accepted } : {}), held: (integrity && integrity.hold) || [], ...(noRef ? { noRef: true } : {}), ...(geo.far ? { far: geo.far } : {}) });
    }
    // P12R3 — the revision history of one map (newest first); ?rev= adds that revision's map for viewing.
    if (url.pathname.endsWith("/maprevs")) {
      const key = url.searchParams.get("key") || "";
      const row: any = sql.exec("SELECT version FROM holemaps WHERE coordkey = ?", key).toArray()[0];
      const rows = sql.exec("SELECT id,version,at,by_txt,op,reason,evidence,override,verified,assoc,nholes,from_rev,card_rev,geo_sig FROM maprev WHERE coordkey = ? ORDER BY version DESC, id DESC LIMIT 200", key).toArray() as any[];
      const pj = (s: any) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
      const out: any = { ok: true, version: row ? Number(row.version) || 1 : 0, revisions: rows.map((r) => ({ id: Number(r.id), version: Number(r.version), at: Number(r.at), by: r.by_txt || "", op: r.op, reason: r.reason || "", evidence: r.evidence || "", override: r.override || "", verified: !!Number(r.verified), assoc: pj(r.assoc), holes: Number(r.nholes) || 0, fromRev: r.from_rev == null ? null : Number(r.from_rev), cardRev: r.card_rev || null, geoSig: r.geo_sig || null })) };
      const one = Number(url.searchParams.get("rev")) || 0;
      if (one) { const rv: any = sql.exec("SELECT map FROM maprev WHERE id = ? AND coordkey = ?", one, key).toArray()[0]; out.map = rv ? pj(rv.map) : null; }
      return Response.json(out);
    }

    if (url.pathname.endsWith("/mapedit") && request.method === "POST") {
      // P11 §4 + P12 §3 — the admin mapping workspace's ONE write path. Version-checked, reason required, evidence
      // required to verify or to change a verified map, every save audited. Operations, applied in this order:
      //   create    start an empty map for a course that has none (hand mapping from the imagery);
      //   replace   swap in a whole set of holes the Worker parsed from OpenStreetMap (choosing the right course);
      //   renumber  {from: to} hole-number reassignment / swap (must stay one-to-one);
      //   edits     per hole: tee, greenC, line (centerline), green, tees, fairways, hazards, clear.
      const b = await request.json<any>().catch(() => null);
      const key = String(b?.coordkey || ""), evidence = String(b?.evidence || "").trim().slice(0, 300); let reason = String(b?.reason || "").trim().slice(0, 200);
      if (!key) return Response.json({ ok: false, error: "bad-key" }, { status: 400 });
      let row: any = sql.exec("SELECT map, version, verified, name FROM holemaps WHERE coordkey = ?", key).toArray()[0];
      const idn0 = CourseCatalog.identOf(key);
      const creating = !row && !!b.create && !!idn0;
      if (!row && !creating) return Response.json({ ok: false, error: "no-map" }, { status: 404 });
      if (creating) row = { map: JSON.stringify({ available: false, holes: [], cid: idn0!.cid, layout: idn0!.layout }), version: 0, verified: 0, name: "admin" };
      if (Number(b.baseVersion) !== (creating ? 0 : Number(row.version) || 1)) return Response.json({ ok: false, error: "stale-map", version: creating ? 0 : Number(row.version) || 1 }, { status: 409 });
      const wasVerified = !!Number(row.verified);
      let map: any; try { map = JSON.parse(row.map); } catch { return Response.json({ ok: false, error: "map-unreadable" }, { status: 500 }); }
      let holes: any[] = Array.isArray(map?.holes) ? map.holes : [];
      const holesBefore: any[] = JSON.parse(JSON.stringify(holes)); // for the far-from-course rule: what this save ADDS
      const pt = (v: any) => Array.isArray(v) && v.length === 2 && v.every((x: any) => Number.isFinite(Number(x))) && Math.abs(Number(v[0])) <= 90 && Math.abs(Number(v[1])) <= 180 ? [Number(Number(v[0]).toFixed(7)), Number(Number(v[1]).toFixed(7))] : null;
      const pts = (v: any, min: number, max: number): number[][] | null => { if (!Array.isArray(v) || v.length < min || v.length > max) return null; const o = v.map(pt); return o.every(Boolean) ? (o as number[][]) : null; };
      const rings = (v: any, maxN: number): number[][][] | null => { if (!Array.isArray(v) || v.length > maxN) return null; const o = v.map((r: any) => pts(r, 3, 400)); return o.every(Boolean) ? (o as number[][][]) : null; };
      const centroid = (r: number[][]) => [Number((r.reduce((a, p) => a + p[0], 0) / r.length).toFixed(7)), Number((r.reduce((a, p) => a + p[1], 0) / r.length).toFixed(7))];
      const bad = (error: string, extra: Record<string, unknown> = {}) => Response.json({ ok: false, error, ...extra }, { status: 400 });
      const changes: any[] = [];
      if (creating) changes.push({ field: "map", to: "created" });
      // replace: holes parsed by the Worker from OpenStreetMap for the course the admin chose
      if (b.replace && typeof b.replace === "object") {
        if (b.replace.partial) return Response.json({ ok: false, error: "provider-unavailable", message: "OpenStreetMap sent this course only in part. Try again in a minute." }, { status: 503 }); // (see /savemap: never kept for a course)
        const rh = Array.isArray(b.replace.holes) ? b.replace.holes.filter((h: any) => h && Number.isInteger(Number(h.ref)) && Number(h.ref) >= 1 && Number(h.ref) <= 36) : [];
        if (!rh.length || rh.length > 36 || new Set(rh.map((h: any) => Number(h.ref))).size !== rh.length) return bad("bad-replace");
        // admin-verified tee associations are carried by hole number only when the numbering is unchanged
        changes.push({ field: "holes", from: `${holes.length} holes`, to: `${rh.length} holes from OpenStreetMap${b.replace.osmName ? ` (${String(b.replace.osmName).slice(0, 80)})` : ""}` });
        holes = rh.map((h: any) => ({ ...h, ref: Number(h.ref) }));
        if (b.replace.osmName) map.osmName = String(b.replace.osmName).slice(0, 120); else delete map.osmName;
        // QA4 — an administrator chose WHICH OpenStreetMap course is this catalog course (audited above as "admin-replace"):
        // a person's decision about the ground, like a nine-to-loop assignment (holeAssoc adminTied). Identity evidence of
        // an automatic build does not carry over to a map a person replaced.
        map.tiedBy = "admin-osm"; delete map.idev; delete map.loopBy;
      }
      // renumber: a one-to-one reassignment of hole numbers (a swap is two entries)
      if (b.renumber && typeof b.renumber === "object") {
        const ent = Object.entries(b.renumber).map(([f, t]) => [Number(f), Number(t)] as [number, number]).filter(([f, t]) => f !== t);
        if (ent.length > 36 || ent.some(([f, t]) => !Number.isInteger(f) || !Number.isInteger(t) || t < 1 || t > 36)) return bad("bad-renumber");
        for (const [f] of ent) if (!holes.some((x: any) => Number(x?.ref) === f)) return bad("renumber-unknown-hole", { ref: f });
        const m = new Map(ent);
        const next = holes.map((x: any) => (m.has(Number(x.ref)) ? m.get(Number(x.ref))! : Number(x.ref)));
        if (new Set(next).size !== next.length) return bad("renumber-collision");
        holes.forEach((x: any, i: number) => { if (next[i] !== Number(x.ref)) { changes.push({ ref: next[i], field: "number", from: Number(x.ref), to: next[i] }); x.ref = next[i]; x.adminEdited = true; delete x.teeSets; } });
      }
      for (const e of (Array.isArray(b.edits) ? b.edits.slice(0, 54) : [])) {
        const ref = Number(e?.ref); if (!Number.isInteger(ref) || ref < 1 || ref > 36) return bad("bad-hole", { ref: e?.ref });
        let h = holes.find((x: any) => Number(x?.ref) === ref);
        if (e.clear) { if (h) { holes = holes.filter((x: any) => x !== h); changes.push({ ref, field: "hole", to: "removed" }); } continue; }
        if (!h) { h = { ref, par: null, line: [], fairways: [], tees: [], hazards: [] }; holes.push(h); }
        const g = e.greenC !== undefined ? pt(e.greenC) : undefined, t = e.tee !== undefined ? pt(e.tee) : undefined;
        if ((e.greenC !== undefined && !g) || (e.tee !== undefined && !t)) return bad("bad-point", { ref });
        let touched = false;
        if (e.green !== undefined) { // the green outline (null removes it)
          const r = e.green === null ? null : pts(e.green, 3, 400); if (e.green !== null && !r) return bad("bad-shape", { ref, field: "green" });
          changes.push({ ref, field: "green-shape", to: r ? `${r.length} points` : "removed" }); h.green = r; touched = true;
          if (r && !g) { h.greenC = centroid(r); }
        }
        if (g) {
          const prev = Array.isArray(h.greenC) ? h.greenC : null;
          if (e.green === undefined && prev && Array.isArray(h.green)) { const dLa = g[0] - prev[0], dLn = g[1] - prev[1]; h.green = h.green.map((p: any) => [Number(p[0]) + dLa, Number(p[1]) + dLn]); }
          changes.push({ ref, field: "green", from: prev, to: g }); h.greenC = g;
        }
        if (t) { changes.push({ ref, field: "tee", from: Array.isArray(h.tee) ? h.tee : null, to: t }); h.tee = t; }
        if (e.line !== undefined) { const l = pts(e.line, 2, 60); if (!l) return bad("bad-shape", { ref, field: "line" }); changes.push({ ref, field: "centerline", to: `${l.length} points` }); h.line = l; touched = true; }
        if (e.tees !== undefined) { const r = rings(e.tees, 12); if (!r) return bad("bad-shape", { ref, field: "tees" }); changes.push({ ref, field: "tee-boxes", to: r.length }); h.tees = r; touched = true; }
        if (e.fairways !== undefined) { const r = rings(e.fairways, 12); if (!r) return bad("bad-shape", { ref, field: "fairways" }); changes.push({ ref, field: "fairways", to: r.length }); h.fairways = r; touched = true; }
        if (e.hazards !== undefined) {
          if (!Array.isArray(e.hazards) || e.hazards.length > 60) return bad("bad-shape", { ref, field: "hazards" });
          const hz: any[] = [];
          for (const z of e.hazards) { const poly = pts(z?.poly, 3, 400); if (!poly || (z.kind !== "bunker" && z.kind !== "water")) return bad("bad-shape", { ref, field: "hazards" }); const isl = z.holes == null ? [] : rings(z.holes, 40); if (!isl) return bad("bad-shape", { ref, field: "hazards" }); hz.push({ kind: z.kind, poly, ...(isl.length ? { holes: isl } : {}), c: centroid(poly) }); }
          changes.push({ ref, field: "hazards", to: hz.length }); h.hazards = hz; touched = true;
        }
        if (Array.isArray(h.tee) && Array.isArray(h.greenC)) h.teeToGreenYds = Math.round(haversineM(h.tee[0], h.tee[1], h.greenC[0], h.greenC[1]) * 1.09361);
        if (g || t || touched) h.adminEdited = true;
      }
      if (!changes.length && !b.verify) return bad("no-changes");
      holes.sort((a: any, c: any) => Number(a.ref) - Number(c.ref)); map.holes = holes; map.available = holes.some((h: any) => Array.isArray(h.greenC));
      const verified = b.verify || wasVerified ? 1 : 0;
      if (!b.replace) { map.tiedBy = "admin"; delete map.tiedCard; } // P13 — edited by an administrator for this course: this is what golfers get
      if (reason.length < 3) reason = CourseCatalog.changeNote(changes, b.verify ? "Verified" : b.replace ? "OpenStreetMap course chosen" : creating ? "Map created" : "Map edited");
      const geo = this.adminGeoGate(key, holesBefore, holes, b.geoOverride); // P12R3 (acceptance) — the far-from-course rule
      if (b.preview) return Response.json({ ok: true, preview: true, changes, verified: !!verified, holes: holes.map((h: any) => measureHole(h)), ...(geo.found ? { far: geo.found } : {}) });
      if (geo.refuse) return geo.refuse;
      this.revBaseline(key); // P12R3 — the state being replaced stays restorable
      if (creating) sql.exec("INSERT INTO holemaps (coordkey,name,map,updated,provenance,confidence,version,verified) VALUES (?,?,?,?,?,?,1,?)", key, "admin", JSON.stringify(map), Date.now(), "admin", verified ? 0.99 : 0.97, verified);
      else sql.exec("UPDATE holemaps SET map = ?, updated = ?, name = 'admin', provenance = 'admin', confidence = ?, verified = ?, version = version + 1 WHERE coordkey = ?", JSON.stringify(map), Date.now(), verified ? 0.99 : 0.97, verified, key);
      const audit = { reason, evidence, ...(geo.far ? { far: geo.far } : {}), changes }; // bounded: every change is kept in summary form, coordinates as long as they fit
      let detail = JSON.stringify(audit);
      if (detail.length > 4000) detail = JSON.stringify({ reason, evidence, ...(geo.far ? { far: geo.far } : {}), changes: changes.map((c) => ({ ref: c.ref, field: c.field, ...(c.field === "number" ? { from: c.from, to: c.to } : {}) })) }).slice(0, 4000);
      try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), b.verify ? "admin-verify" : creating ? "admin-create" : b.replace ? "admin-replace" : "admin-edit", key, "admin", String(b.by || "admin").slice(0, 60), detail); } catch { /* audit table predates */ }
      // P12R3 — every direct save is a published revision too; a wholesale replace retires the private draft
      try { this.revSnap(key, { by: String(b.by || "admin"), op: b.verify ? "admin-verify" : creating ? "admin-create" : b.replace ? "admin-replace" : "admin-edit", reason, evidence, override: geo.far ? `far from the course's location (${(geo.far.maxM / 1000).toFixed(1)} km): ${geo.far.override}` : "" }); if (b.replace) sql.exec("DELETE FROM mapdraft WHERE coordkey = ?", key); } catch { /* history only */ }
      let assoc: any = null; try { assoc = this.stampMapAssoc(key); } catch { /* diagnostic only */ }
      let held: number[] = []; try { const it = this.integrityOf(key, sql.exec("SELECT map,verified,validation,resolved FROM holemaps WHERE coordkey = ?", key).toArray()[0] as any); held = (it && it.hold) || []; } catch { held = []; } // the holes golfers still get no distances on, so the editor can say so
      return Response.json({ ok: true, held, version: creating ? 1 : (Number(row.version) || 1) + 1, verified: !!verified, changes, assoc, ...(geo.far ? { far: geo.far } : {}) });
    }
    // P12 round 3 — EXPLICIT, validated adoption of an earlier map into a course's id key. Refused unless the earlier
    // map unambiguously belongs to this course (idAdoptable) AND positively fits its authoritative scorecard. Audited.
    if (url.pathname.endsWith("/adoptmap") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      const key = String(b?.key || "");
      if (!isIdKey(key) || !CourseCatalog.identOf(key)) return Response.json({ ok: false, error: "bad-input" }, { status: 400 });
      const res = this.resolveIdMap(key, b.nameKey ? String(b.nameKey) : null, b.legacy ? String(b.legacy) : null, { wantHoles: Number(b.wantHoles) || 0, adopt: "validated", by: String(b.by || "system") });
      return Response.json({ ok: !!res.migrated, adopted: !!res.migrated, via: res.via, reason: res.reason || null, existing: res.via === "id" });
    }
    // P12 round 3 — renew the stored validation stamp of one id-keyed map (after the scorecard changed). Writes the
    // stamp and the diagnostic only; geometry, verification, resolutions and the audit trail are untouched.
    if (url.pathname.endsWith("/revalidate") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null); const key = String(b?.key || "");
      if (!isIdKey(key) || !sql.exec("SELECT 1 FROM holemaps WHERE coordkey = ?", key).toArray().length) return Response.json({ ok: false, error: "no-map" }, { status: 404 });
      this.stampMapAssoc(key);
      const row: any = sql.exec("SELECT map,verified,validation,resolved FROM holemaps WHERE coordkey = ?", key).toArray()[0];
      const it = this.integrityOf(key, row); if (it) delete it.card;
      return Response.json({ ok: true, integrity: it });
    }
    // P12 round 3 — VERIFIED-MAP CONFLICT RESOLUTION. When the authoritative scorecard contradicts individual holes of
    // a verified map, the geometry and its audit history stay exactly as they are and guidance is withheld for those
    // holes only. An administrator who has reviewed a hole restores its guidance here: reason and evidence required,
    // bound to the scorecard revision and geometry signature the administrator was looking at (both must still be
    // current), audited. The resolution lapses by itself as soon as the scorecard or the geometry changes. `revoke`
    // withdraws it. Neither the scorecard (par, stroke index, yardage) nor the geometry is ever changed here.
    if (url.pathname.endsWith("/mapresolve") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      const key = String(b?.coordkey || b?.key || ""), reason = CourseCatalog.note(b?.reason, b?.revoke ? "Distances hidden again" : "Distances shown: the map was checked for these holes", 300), evidence = String(b?.evidence || "").trim().slice(0, 300), by = String(b?.by || "admin").slice(0, 60);
      const row: any = isIdKey(key) ? sql.exec("SELECT map,verified,validation,resolved,version FROM holemaps WHERE coordkey = ?", key).toArray()[0] : null;
      if (!row) return Response.json({ ok: false, error: "no-map" }, { status: 404 });
      const audit = (op: string, detail: any) => { try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), op, key, "admin", by, JSON.stringify(detail).slice(0, 4000)); } catch { /* */ } };
      const it = this.integrityOf(key, { ...row, validation: null }); // judged now, never from a stored stamp
      let sigV1: string | null = null; try { sigV1 = geoSigV1Of(JSON.parse(row.map).holes); } catch { sigV1 = null; } // a resolution signed by an earlier build
      const holes: number[] = [...new Set((Array.isArray(b?.holes) ? b.holes : []).map(Number).filter((n: number) => Number.isInteger(n) && n >= 1 && n <= 36))] as number[];
      const refuse = (error: string, status: number, extra: Record<string, unknown> = {}) => { audit("conflict-resolve.refused", { error, holes, reason }); return Response.json({ ok: false, error, cardRev: it.cardRev, geoSig: it.geoSig, conflict: it.conflict, ...extra }, { status }); };
      if (!Number(row.verified) && !(() => { try { return adminPublished(JSON.parse(row.map)); } catch { return false; } })()) return refuse("not-verified", 409);
      if (!it.card) return refuse("no-authoritative-card", 409);
      if (!holes.length) return refuse("holes-required", 400);
      let list: HoleResolution[] = []; try { list = row.resolved ? JSON.parse(row.resolved) : []; } catch { list = []; }
      if (b.revoke) {
        const keep = list.filter((r) => !(holes.includes(Number(r.hole)) && r.cardRev === it.cardRev && (r.geoSig === it.geoSig || r.geoSig === sigV1)));
        sql.exec("UPDATE holemaps SET resolved = ? WHERE coordkey = ?", JSON.stringify(keep), key);
        audit("conflict-reopen", { reason, holes, cardRev: it.cardRev, geoSig: it.geoSig });
        return Response.json({ ok: true, revoked: list.length - keep.length, integrity: (() => { const x = this.integrityOf(key, { ...row, resolved: JSON.stringify(keep) }); delete x.card; return x; })() });
      }
      if (String(b.cardRev || "") !== it.cardRev || String(b.geoSig || "") !== it.geoSig) return refuse("stale-review", 409, { message: "The scorecard or the map changed since it was reviewed. Review it again." });
      const notConf = holes.filter((h) => !it.conflict.includes(h));
      if (notConf.length) return refuse("not-in-conflict", 400, { holes: notConf });
      const now = Date.now();
      // bounded: resolutions for other revision pairs are history (kept in the audit trail), only the newest 60 rows stay
      const next = [...list.filter((r) => !(holes.includes(Number(r.hole)) && r.cardRev === it.cardRev && (r.geoSig === it.geoSig || r.geoSig === sigV1))), ...holes.map((hole) => ({ hole, cardRev: it.cardRev, geoSig: it.geoSig, by, reason, evidence, at: now }))].slice(-60);
      sql.exec("UPDATE holemaps SET resolved = ? WHERE coordkey = ?", JSON.stringify(next), key);
      audit("conflict-resolve", { reason, evidence, holes, cardRev: it.cardRev, geoSig: it.geoSig, engine: ASSOC_ENGINE, mapVersion: Number(row.version) || 1 });
      const after = this.integrityOf(key, { ...row, validation: null, resolved: JSON.stringify(next) }); delete after.card;
      return Response.json({ ok: true, resolved: holes, integrity: after });
    }
    if (url.pathname.endsWith("/getmap")) {
      const key = url.searchParams.get("key") || "";
      // WS-G — optional legacy fallback (?legacy=&scope=&holes=&adopt=0). Without them: the old exact-key read.
      const legacy = url.searchParams.get("legacy");
      // P12 round 3 — a READ never writes. An earlier (name- or coordinate-keyed) map is returned as found, flagged
      // `unadopted` under an id key, and is copied nowhere: adoption is POST /adoptmap (validated, audited) or the
      // administrator's /claimmap. For an id key the answer carries the course's own integrity verdict (`integrity`),
      // computed beside the scorecard: the caller never has to trust a card or a verdict from anywhere else.
      const res = this.resolveMap(key, legacy, { scope: url.searchParams.get("scope"), nameKey: url.searchParams.get("namekey"), courseName: url.searchParams.get("course"), wantHoles: Number(url.searchParams.get("holes")) || 0, adopt: !isIdKey(key) && url.searchParams.get("adopt") === "1" });
      const idnG = isIdKey(key) ? CourseCatalog.identOf(key) : null;
      const ciG = idnG ? this.cardInfo(idnG.cid, idnG.layout) : null;
      // `mc`: how many Mapping Center tasks are open for this course + layout (so a healthy course costs no extra call)
      let mcN = 0; if (idnG) { try { mcN = Number((sql.exec("SELECT COUNT(*) AS c FROM mc_task WHERE cid = ? AND layout = ? AND status IN ('open','in-progress')", idnG.cid, idnG.layout || "").toArray()[0] as any)?.c) || 0; } catch { mcN = 0; } }
      const cardOut = ciG ? { cardState: ciG.state, card: ciG.card, cardRev: ciG.cardRev, mc: mcN, idKey: this.idKeyOf(idnG!.cid, idnG!.layout) } : {};
      if (!res.row) return Response.json({ found: false, reason: res.reason || null, ...cardOut });
      const r = res.row as any;
      try {
        // An unadopted earlier map is judged as geometry for THIS course (never by a stamp made for another key), and
        // no verification or resolution made under the earlier key carries over.
        const integrity = idnG ? this.integrityOf(key, res.unadopted ? { map: r.map, verified: 0, validation: null, resolved: null } : r) : null;
        return Response.json({
          found: true, name: r.name || "", map: JSON.parse(r.map), key: r.coordkey, via: res.via, migrated: res.migrated, ...(res.unadopted ? { unadopted: true, adoptReason: res.reason || null } : {}), ...cardOut, ...(integrity ? { integrity } : {}),
          provenance: r.provenance || null,
          confidence: Number.isFinite(Number(r.confidence)) ? Number(r.confidence) : null,
          version: Number(r.version) || 1,
          verified: !!Number(r.verified), updated: Number(r.updated) || null,
        });
      } catch { return Response.json({ found: false }); }
    }

    if (url.pathname.endsWith("/bump") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const type = String(b?.type || "").slice(0, 20);
      const amt = Math.max(1, Math.min(200, Number(b?.n) || 1));
      if (type) {
        const day = new Date().toISOString().slice(0, 10);
        sql.exec("INSERT INTO metrics (day,type,n) VALUES (?,?,?) ON CONFLICT(day,type) DO UPDATE SET n = n + excluded.n", day, type, amt);
      }
      return Response.json({ ok: true });
    }

    if (url.pathname.endsWith("/stats")) {
      const dayStr = (back: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - back); return d.toISOString().slice(0, 10); };
      const totalsRows = sql.exec("SELECT type, SUM(n) AS s FROM metrics GROUP BY type").toArray();
      const totals: any = {}; for (const r of totalsRows as any[]) totals[r.type] = r.s;
      const courses = (sql.exec("SELECT COUNT(*) AS c FROM courses").toArray()[0] as any).c;
      const sumSince = (from: string, type: string) => ((sql.exec("SELECT SUM(n) AS s FROM metrics WHERE type=? AND day>=?", type, from).toArray()[0] as any).s) || 0;
      const dailyRows = sql.exec("SELECT day, type, n FROM metrics WHERE day>=? ORDER BY day", dayStr(29)).toArray() as any[];
      const dmap: any = {}; for (const r of dailyRows) { (dmap[r.day] ||= {})[r.type] = r.n; }
      const daily: any[] = [];
      for (let i = 29; i >= 0; i--) { const d = dayStr(i); daily.push({ day: d, round: (dmap[d]?.round) || 0, scan: (dmap[d]?.scan) || 0 }); }
      const today = dayStr(0);
      return Response.json({
        courses, totals,
        today: { round: sumSince(today, "round"), scan: sumSince(today, "scan") },
        d7: { round: sumSince(dayStr(6), "round"), scan: sumSince(dayStr(6), "scan") },
        d30: { round: sumSince(dayStr(29), "round"), scan: sumSince(dayStr(29), "scan") },
        daily,
      });
    }

    if (url.pathname.endsWith("/resetstats") && request.method === "POST") {
      sql.exec("DELETE FROM metrics");
      return Response.json({ ok: true });
    }

    if (url.pathname.endsWith("/search")) {
      // Every word somewhere in the name, the place or another name of the course, in any order: "mee kwon" is Mee-Kwon Park, "trappers turn" is Trapper's Turn,
      // "glen madison" is The Glen in Madison. (Not LIKE: the database refuses a pattern of more than 50 bytes, and a full name can be longer.)
      const q = (url.searchParams.get("q") || "").trim().toLowerCase().replace(/['\u2019`]/g, ""), all = [...new Set(q.match(/[\p{L}\p{N}]+/gu) || [])], words = (all.some((w) => w.length > 1) ? all.filter((w) => w.length > 1) : all).slice(0, 12);
      if (q.length < 2 || !words.length) return Response.json({ courses: [] });
      const text = (c: string) => `replace(replace(lower(COALESCE(${c},'')),char(39),''),char(8217),'')`, name = text("name"), any = `${name} || ' ' || ${text("where_txt")} || ' ' || ${text("aliases")}`;
      const rows = sql.exec(
        `SELECT id,name,where_txt,lat,lng,holes,tees,provenance,verified,scan_issues,ext_ids FROM courses WHERE ${words.map(() => `instr(${any}, ?) > 0`).join(" AND ")} AND merged_into IS NULL AND COALESCE(archived,0)=0 AND COALESCE(sandbox,0)=0 ORDER BY CASE instr(${name}, ?) WHEN 1 THEN 0 WHEN 0 THEN 2 ELSE 1 END, plays DESC LIMIT 8`,
        ...words, q
      ).toArray();
      // P11 — each saved hit carries its card confidence so the worker can prefer a trustworthy listing when
      // two listings are the same physical course (aliases). Read-only; nothing is rewritten.
      const conf = (r: any) => { try { const pj = (v: any) => { try { return v ? JSON.parse(v) : null; } catch { return null; } };
        const sc = sanitizeCard(pj(r.holes) || [], pj(r.tees), null); if (pj(r.scan_issues)?.length) sc.structural = true; return { c: CourseCatalog.trustOf(sc.holes, sc.tees, r.provenance, r.verified && !sc.structural ? 1 : 0).confidence, bad: sc.structural }; } catch { return { c: 0, bad: true }; } };
      // P11-E — a verified card that has structural defects is NOT presented as verified (it needs review).
      return Response.json({
        courses: rows.map((r: any) => { const t = conf(r); return { id: r.id, name: r.name, where: r.where_txt, lat: r.lat, lng: r.lng, saved: true, verified: !!Number(r.verified) && !t.bad, needsReview: t.bad, confidence: t.c, ...CourseCatalog.sameAs(r) }; }),
      });
    }

    // Mint / redeem a device-link code (account cross-device). Codes last 10 minutes, one use.
    if (url.pathname.endsWith("/linkmint") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      if (!b || !b.code || !b.account) return Response.json({ ok: false });
      sql.exec("DELETE FROM linkcodes WHERE expires < ?", Date.now());
      sql.exec("INSERT OR REPLACE INTO linkcodes (code,account,secret,expires) VALUES (?,?,?,?)", String(b.code), String(b.account), String(b.secret || ""), Date.now() + 600000);
      return Response.json({ ok: true });
    }
    if (url.pathname.endsWith("/linkclaim")) {
      const code = url.searchParams.get("code") || "";
      const rows = sql.exec("SELECT account,secret,expires FROM linkcodes WHERE code = ?", code).toArray() as any[];
      const row = rows[0];
      if (!row || row.expires < Date.now()) return Response.json({ ok: false });
      sql.exec("DELETE FROM linkcodes WHERE code = ?", code);
      return Response.json({ ok: true, account: row.account, secret: row.secret });
    }
    // Invalidate every outstanding device-link code for an account (used on account recovery, so a
    // link code minted by an attacker before recovery can't be redeemed afterward).
    if (url.pathname.endsWith("/linkpurge") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      if (b && b.account) sql.exec("DELETE FROM linkcodes WHERE account = ?", String(b.account));
      return Response.json({ ok: true });
    }

    // Nearest saved course to a lat/lng (for Quick round — "the course you're standing on").
    // Returns the closest course within ~2.5 miles, with its holes and tees ready to start.
    if (url.pathname.endsWith("/near")) {
      const lat = parseFloat(url.searchParams.get("lat") || "");
      const lng = parseFloat(url.searchParams.get("lng") || "");
      if (!isFinite(lat) || !isFinite(lng)) return Response.json({ found: false });
      const rows = sql.exec("SELECT id,name,where_txt,lat,lng,holes,tees,default_tee FROM courses WHERE lat IS NOT NULL AND lng IS NOT NULL AND merged_into IS NULL AND COALESCE(archived,0)=0 AND COALESCE(sandbox,0)=0").toArray() as any[];
      let best: any = null, bestD = Infinity;
      for (const r of rows) {
        const d = haversineM(lat, lng, r.lat, r.lng);
        if (d < bestD) { bestD = d; best = r; }
      }
      if (!best || bestD > 4000) return Response.json({ found: false });
      let tees: any = []; try { tees = best.tees ? JSON.parse(best.tees) : []; } catch {}
      let holes: any = []; try { holes = JSON.parse(best.holes); } catch {}
      const sc = sanitizeCard(holes, tees, best.default_tee || null); // P11
      return Response.json({ found: true, distance: Math.round(bestD), course: { id: best.id, name: best.name, where: best.where_txt, lat: best.lat, lng: best.lng, holes: sc.holes, tees: sc.tees || [], defaultTee: sc.defaultTee } });
    }

    // Nearest saved courses to a lat/lng, sorted by distance (for the Start tab's "near you" list).
    if (url.pathname.endsWith("/nearby")) {
      const lat = parseFloat(url.searchParams.get("lat") || "");
      const lng = parseFloat(url.searchParams.get("lng") || "");
      const n = Math.min(Math.max(parseInt(url.searchParams.get("n") || "6") || 6, 1), 12);
      if (!isFinite(lat) || !isFinite(lng)) return Response.json({ courses: [] });
      const rows = sql.exec("SELECT id,name,where_txt,lat,lng FROM courses WHERE lat IS NOT NULL AND lng IS NOT NULL AND merged_into IS NULL AND COALESCE(archived,0)=0 AND COALESCE(sandbox,0)=0").toArray() as any[];
      const withD = rows.map((r) => ({ r, d: haversineM(lat, lng, r.lat, r.lng) })).filter((x) => x.d <= 64000).sort((a, b) => a.d - b.d).slice(0, n);
      return Response.json({ courses: withD.map(({ r, d }) => ({ id: r.id, name: r.name, where: r.where_txt, lat: r.lat, lng: r.lng, distance: Math.round(d) })) });
    }

    // Bulk-import job state (single object; admin-only, low concurrency).
    // The state surveys: one list per state, so the next state never wipes the last one. Without a state: the one worked on last.
    if (url.pathname.endsWith("/import-get")) {
      const last: any = await this.ctx.storage.get("osmimport"), re = url.searchParams.get("region") || "", j = !re || last?.region === re ? last : /^[a-z]{2}$/.test(re) ? await this.ctx.storage.get(`osmimport:${re}`) : null;
      return Response.json(j || { status: "idle" });
    }
    if (url.pathname.endsWith("/import-put") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      if (b) { const last: any = await this.ctx.storage.get("osmimport"); if (last?.region && b.region && last.region !== b.region) await this.ctx.storage.put(`osmimport:${last.region}`, last); await this.ctx.storage.put("osmimport", b); }
      return Response.json({ ok: true });
    }

    if (url.pathname.endsWith("/get")) {
      const id = this.resolveId(url.searchParams.get("id") || ""); // P11-1: a merged record resolves to its survivor
      const rows = sql.exec("SELECT * FROM courses WHERE id = ?", id).toArray();
      if (!rows.length) return new Response("Not found", { status: 404 });
      const r: any = rows[0];
      sql.exec("UPDATE courses SET plays = plays + 1 WHERE id = ?", id);
      let tees = null; try { tees = r.tees ? JSON.parse(r.tees) : null; } catch {}
      const sc = sanitizeCard(JSON.parse(r.holes), tees, r.default_tee || null); // P11 — repair on read, never rewrite
      let saved: string[] = []; try { saved = r.scan_issues ? JSON.parse(r.scan_issues) : []; } catch { /* */ }
      if (saved.length) { sc.structural = true; for (const code of saved) if (!sc.issues.some((i) => i.code === code)) sc.issues.push({ code, detail: "found when saved" }); }
      return Response.json({ name: r.name, where: r.where_txt, lat: r.lat, lng: r.lng, coordSrc: r.coord_src || null, ext: CourseCatalog.extOf(r.ext_ids), holes: sc.holes, tees: sc.tees, defaultTee: sc.defaultTee, yardsMissing: sc.yardsMissing, provenance: r.provenance || null, verified: !!Number(r.verified) && !sc.structural, needsReview: sc.structural, cardIssues: sc.issues.map((i) => i.code), version: Number(r.version) || 1, sandbox: !!Number(r.sandbox) });
    }

    // P3 — the full stored record for course QA (no play-count bump), incl. provenance + candidates.
    if (url.pathname.endsWith("/getraw")) {
      const id = this.resolveId(url.searchParams.get("id") || "");
      const r: any = sql.exec("SELECT * FROM courses WHERE id = ?", id).toArray()[0];
      if (!r) return Response.json({ found: false }, { status: 404 });
      const pj = (s: any, d: any) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
      return Response.json({ found: true, id: r.id, name: r.name, where: r.where_txt, lat: r.lat, lng: r.lng, holes: pj(r.holes, []), tees: pj(r.tees, null), defaultTee: r.default_tee || null,
        provenance: r.provenance || null, authoritative: CourseCatalog.authoritative(r), cardRev: CourseCatalog.cardRev(pj(r.holes, []), pj(r.tees, null), declaredUnit({ unit: r.card_unit })), unit: declaredUnit({ unit: r.card_unit }) || ((Array.isArray(pj(r.tees, null)) ? pj(r.tees, null) : []).map((t: any) => declaredUnit(t)).find(Boolean) || null), unitRecorded: !!declaredUnit({ unit: r.card_unit }), verified: !!Number(r.verified), version: Number(r.version) || 1, candidates: pj(r.candidates, []), plays: r.plays,
        audit: pj(r.audit, null), scanIssues: pj(r.scan_issues, []), checked: Number(r.verified) ? CourseCatalog.checkedOf(r) : null, corrections: pj(r.corrlog, []), aliases: pj(r.aliases, []), coordSrc: r.coord_src || null, ext: CourseCatalog.extOf(r.ext_ids), mergedInto: r.merged_into && !String(r.merged_into).startsWith("~") ? r.merged_into : null, draft: Number(r.archived) === 2, archived: Number(r.archived) === 1, cardDraft: pj(r.card_draft, null) }); // PAR9 + P11
    }

    // P3 — candidate retrieval for scorecard course identification: distinctive name/town tokens (LIKE),
    // bounded. Scoring happens in the worker (src/lib/courseIdentify.ts), not here.
    if (url.pathname.endsWith("/candidates") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const toks: string[] = (Array.isArray(b?.tokens) ? b.tokens : []).map((t: any) => String(t).toLowerCase().replace(/[^a-z0-9]/g, "")).filter((t: string) => t.length >= 3).slice(0, 6);
      if (!toks.length) return Response.json({ courses: [] });
      const where = toks.map((_, i) => `lower(name) LIKE ?${i + 1} OR lower(where_txt) LIKE ?${i + 1}`).join(" OR ");
      const rows = sql.exec(`SELECT id,name,where_txt,holes,tees,verified FROM courses WHERE (${where}) AND merged_into IS NULL AND COALESCE(archived,0)=0 AND COALESCE(sandbox,0)=0 ORDER BY plays DESC LIMIT 60`, ...toks.map((t) => `%${t}%`)).toArray() as any[];
      const pj = (s: any, d: any) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
      return Response.json({ courses: rows.map((r) => ({ id: r.id, name: r.name, where: r.where_txt, holes: pj(r.holes, []), tees: pj(r.tees, null), verified: !!Number(r.verified) })) });
    }

    // P3 — the older verification switch. Turning it OFF is one tap. Turning it ON is the same act as "Mark verified" on
    // the scorecard page, so it goes through the same door: the card version, what was checked, a complete valid card, the log.
    if (url.pathname.endsWith("/setverified") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      if (!b?.id) return Response.json({ ok: false });
      if (b.verified) return this.fetch(new Request("https://do/correctcard", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: String(b.id), baseVersion: b.baseVersion, by: b.by, reason: b.reason, evidence: b.evidence, checked: b.checked, opId: b.opId, verify: true, holes: [] }) }));
      const row: any = sql.exec("SELECT corrlog,version,verified FROM courses WHERE id=?", String(b.id)).toArray()[0]; if (!row) return Response.json({ ok: false, error: "not-found" });
      let log: any[] = []; try { log = JSON.parse(row.corrlog || "[]"); } catch { /* */ } if (!Array.isArray(log)) log = [];
      if (Number(row.verified)) log.push({ at: Date.now(), by: String(b.by || "admin").slice(0, 60), reason: "Verification removed", fromVersion: Number(row.version) || 1, mode: "unverify", opId: null, changes: [], kept: [], verified: false });
      sql.exec("UPDATE courses SET verified=0, vinfo=NULL, corrlog=? WHERE id=?", JSON.stringify(log.slice(-50)), String(b.id));
      this.stampAudit(String(b.id)); // PAR9
      return Response.json({ ok: true, verified: false });
    }

    // PAR9 — run the scorecard trust validator over the WHOLE catalog (admin audit + review queue). Re-stamps each
    // row's stored verdict; never changes a card. Bounded output per row.
    if (url.pathname.endsWith("/auditall")) {
      const rows = sql.exec("SELECT id,name,where_txt,holes,tees,provenance,verified,candidates,corrlog,version,lat,lng FROM courses ORDER BY lower(name)").toArray() as any[];
      const out = rows.map((r) => {
        const t = CourseCatalog.trustOf(r.holes, r.tees, r.provenance, r.verified, r.candidates, r.corrlog);
        sql.exec("UPDATE courses SET audit=? WHERE id=?", CourseCatalog.auditJson(t), r.id);
        return { id: r.id, name: r.name, where: r.where_txt, version: Number(r.version) || 1, verified: !!Number(r.verified), provenance: r.provenance || null, located: r.lat != null && r.lng != null,
          status: t.status, confidence: t.confidence, parTotal: t.parTotal, holes: t.holes.length, parErrors: t.parErrors,
          suspect: t.holes.filter((h) => h.status === "suspect" || h.status === "unknown").map((h) => ({ num: h.num, nine: h.nine, par: h.par, yards: h.refYards, tee: h.refTee, why: h.reasons.slice(0, 2) })).slice(0, 27),
          issues: t.issues.filter((i) => i.severity !== "info").slice(0, 30).map((i) => ({ code: i.code, severity: i.severity, msg: i.msg, hole: i.hole ?? null, tee: i.tee ?? null, suggestion: (i as any).suggestion || null })) };
      });
      const counts = { courses: out.length, verified: out.filter((x) => x.status === "verified").length, consistent: out.filter((x) => x.status === "consistent").length, review: out.filter((x) => x.status === "review").length, invalid: out.filter((x) => x.status === "invalid").length };
      return Response.json({ ok: true, at: Date.now(), counts, courses: out });
    }
    // PAR9 / P11 — admin card correction (course QA). Every mode needs a reason, the card version it was prepared
    // against (baseVersion: a stale preview is refused with 409), and may carry an opId (a retried request is answered
    // from the log, never applied twice). preview:true returns the proposed card and changes without writing.
    //   partial  {holes:[{num, nine?, tee?, par?, si?, yards?:[{tee,yards}]}]} — a value with a tee changes only that
    //            tee; without one it changes the card row and ONLY the tees that shared the old value (a tee with its
    //            own par / SI keeps it, reported as kept). Every edited SI row must remain a valid permutation.
    //   replace  {replace:{holes,tees,defaultTee}, evidence} — the whole card from an authoritative source; must pass
    //            validateCard (exact holes per tee, par, SI permutation per tee, yards, printed totals, rating/slope).
    //   revert   {revertTo: <version>, evidence} — restores the card as it was before the correction made at that
    //            version (kept in the log); the reverted card is never verified automatically.
    // VERIFIED means a person compared the card with the course's own scorecard. So verify:true has to say what was
    // checked: `checked: "card"` (every hole), `checked: "changes"` (the corrected holes of a card that already is
    // verified), or a stated source in `evidence`. A correction alone is not a confirmation: the values it changed are
    // listed in vinfo.open until someone confirms them, and the rest of the card stays verified. More than three holes
    // waiting (counted over all saves, so small steps add up), a new unit or a swapped card end the verification.
    // verify:true is accepted only when the resulting card passes validateCard completely. The log entry keeps the
    // previous card. Played rounds and competition snapshots keep their own course copy: nothing here changes them.
    if (url.pathname.endsWith("/correctcard") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      const id = String(b?.id || ""), by = String(b?.by || "admin").slice(0, 160); let reason = String(b?.reason || "").trim().slice(0, 200);
      if (!id) return Response.json({ ok: false, error: "not-found" });
      // A club's staff: the person and the club are both asked again here. From this line to the write nothing is awaited, so neither can end in between.
      const word = b?.org ? await staffWord(this.env, String(b.org), by) : null, no = b?.org ? mayNot(sql, (x) => this.resolveId(x), id, word, String(b.org)) : null; if (no) return Response.json({ ok: false, error: no }, { status: no === "not-found" ? 404 : no === "forbidden" ? 403 : 409 });
      const r: any = sql.exec("SELECT holes,tees,default_tee,provenance,verified,version,corrlog,scan_issues,card_unit,vinfo,card_draft FROM courses WHERE id = ?", id).toArray()[0];
      if (!r) return Response.json({ ok: false, error: "not-found" });
      const pj = (s: any, d: any) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
      let log: any[] = pj(r.corrlog, []); if (!Array.isArray(log)) log = [];
      const version = Number(r.version) || 1;
      const opId = b.opId ? String(b.opId).slice(0, 80) : null;
      if (opId) { const done = log.find((e) => e.opId === opId); if (done) return Response.json({ ok: true, id, duplicate: true, version: done.fromVersion + 1, entry: { ...done, previous: undefined } }); }
      if (!Number.isInteger(Number(b.baseVersion))) return Response.json({ ok: false, error: "base-version-required", version }, { status: 400 });
      if (Number(b.baseVersion) !== version) return Response.json({ ok: false, error: "version-conflict", version }, { status: 409 });
      if (b.expect && b.expect !== CourseCatalog.cardSeal({ holes: pj(r.holes, []), tees: pj(r.tees, []), defaultTee: r.default_tee || null, verified: !!Number(r.verified), unfinished: r.card_draft ? pj(r.card_draft, null) : null })) return Response.json({ ok: false, error: "card-changed", version }, { status: 409 }); // the card, or an unfinished one beside it, is not the one that was shown
      const evidence = String(b.evidence || "").trim().slice(0, 300);
      const previous = { holes: pj(r.holes, []), tees: pj(r.tees, null), defaultTee: r.default_tee || null, verified: !!Number(r.verified), unit: declaredUnit({ unit: r.card_unit }) };
      // P12R3 — the unit the card's distances are printed in. Recorded here only (reason required, logged with the
      // correction); stamped on every tee so every reader of the card converts the same way.
      let unit: "yd" | "m" | null = previous.unit;
      const wantUnit = b.unit === undefined || b.unit === null ? undefined : String(b.unit) === "unset" ? null : declaredUnit({ unit: b.unit });
      if (b.unit != null && String(b.unit) !== "unset" && !wantUnit) return Response.json({ ok: false, error: "bad-unit", message: "The unit must be yards or metres." }, { status: 400 });
      let holes: any[] = JSON.parse(JSON.stringify(previous.holes)), tees: any[] = JSON.parse(JSON.stringify(previous.tees || [])), defaultTee = previous.defaultTee;
      const changes: any[] = [], kept: any[] = [];
      let mode = "partial";
      const same = (h: any, e: any) => Number(h.num) === Number(e.num) && String(h.nine || "") === String(e.nine || "");
      if (b.replace || b.revertTo != null) {
        let src: any;
        if (b.replace) { mode = "replace"; src = b.replace; }
        else {
          mode = "revert";
          const e = log.find((x) => x.fromVersion === Number(b.revertTo) && x.previous);
          if (!e) return Response.json({ ok: false, error: "no-such-revision" });
          src = e.previous;
        }
        const tl = Array.isArray(src.tees) ? src.tees : [];
        // (a box that prints two pars is kept as it is printed: the card can be stored, and is not verified until somebody says which is played)
        const iss = validateCard({ holes: src.holes, tees: tl, defaultTee: src.defaultTee }, { complete: mode === "replace" }).filter((i) => i.code !== "par-choice");
        if (iss.length && !(mode === "revert" && b.asStored === true)) // (taking a prepared card back puts there what was there, a course without tees or without a card too)
          return Response.json({ ok: false, error: "replacement-invalid", issues: iss.slice(0, 40) });
        holes = src.holes; tees = tl; defaultTee = src.defaultTee || null;
        // a replacement / an earlier card states its own unit when it has one; otherwise the recorded unit stays
        const su = mode === "revert" ? ("unit" in src ? src.unit ?? null : unit) : wantUnit !== undefined ? wantUnit : declaredUnit(src) || unit;
        if (su !== unit) { changes.push({ field: "unit", from: unit, to: su }); unit = su; }
        changes.push({ field: "card", from: `${(previous.tees || []).length} tees, v${version}`, to: `${tl.length} tees` });
      } else {
        // EXPLICIT targeting (review 3): a par / SI edit names the tee(s) it applies to (tee or tees) and, for a
        // per-category row, the category. Equal earlier values never make other tees change with it. With no tees on
        // the record, the card row itself is the target. The card row mirrors the default tee.
        for (const e of (Array.isArray(b.holes) ? b.holes : []).slice(0, 36)) {
          if (!holes.some((h) => same(h, e))) return Response.json({ ok: false, error: "no-such-hole", hole: e.num });
          const names: string[] = e.tee != null ? [String(e.tee)] : Array.isArray(e.tees) ? e.tees.map(String) : [];
          const wantsRow = e.par != null || e.si != null;
          if (wantsRow && tees.length && !names.length) return Response.json({ ok: false, error: "target-required", hole: e.num, tees: tees.map((t) => t.name) }, { status: 400 });
          const targets: any[] = [];
          for (const n of names) { const t = tees.find((x) => x.name === n); if (!t) return Response.json({ ok: false, error: "no-such-tee", tee: n }); targets.push(t); }
          const cat = e.category != null ? String(e.category).slice(0, 12) : null;
          for (const f of ["par", "si"] as const) {
            if (e[f] == null) continue;
            const v = Number(e[f]);
            if (!Number.isInteger(v) || (f === "par" ? v < 3 || v > 6 : v < 1 || v > 18)) return Response.json({ ok: false, error: "bad-value", hole: e.num, field: f });
            const card = holes.find((h) => same(h, e));
            if (!tees.length) {
              if (cat) return Response.json({ ok: false, error: "no-such-tee", tee: null });
              if (card[f] !== v) { changes.push({ hole: Number(e.num), nine: e.nine || null, field: f, tee: null, from: card[f] ?? null, to: v }); card[f] = v; }
              continue;
            }
            for (const t of targets) {
              const th = (t.holes || []).find((h: any) => same(h, e)); if (!th) return Response.json({ ok: false, error: "no-such-hole", hole: e.num, tee: t.name });
              if (cat) {
                const cur = th.byCat?.[cat]?.[f] ?? null;
                if (cur !== v) { changes.push({ hole: Number(e.num), nine: e.nine || null, field: f, tee: t.name, category: cat, from: cur, to: v }); th.byCat = { ...(th.byCat || {}), [cat]: { ...(th.byCat?.[cat] || {}), [f]: v } }; }
                continue;
              }
              if (th[f] !== v) { changes.push({ hole: Number(e.num), nine: e.nine || null, field: f, tee: t.name, from: th[f] ?? null, to: v }); th[f] = v; }
              if (t.name === defaultTee && card[f] !== v) card[f] = v; // the card row mirrors the default tee
            }
            for (const t of tees) if (!targets.includes(t)) { const th = (t.holes || []).find((h: any) => same(h, e)); if (th && th[f] !== v) kept.push({ hole: Number(e.num), field: f, tee: t.name, value: th[f] ?? null }); }
          }
          if (e.cardYards != null && !tees.length) { // P13 — a card with no tee list keeps its yardage on the hole itself
            const v = Number(e.cardYards), card = holes.find((h) => same(h, e)); if (!Number.isInteger(v) || v < 40 || v > 900) return Response.json({ ok: false, error: "bad-yards", hole: e.num });
            if (card.yards !== v) { changes.push({ hole: Number(e.num), nine: e.nine || null, field: "yards", tee: null, from: card.yards ?? null, to: v }); card.yards = v; }
          }
          for (const ty of (Array.isArray(e.yards) ? e.yards : []).slice(0, 12)) {
            const t = tees.find((x) => x.name === ty.tee); const v = Number(ty.yards);
            if (!t || !Number.isInteger(v) || v < 40 || v > 900) return Response.json({ ok: false, error: "bad-yards", hole: e.num });
            const h = (t.holes || []).find((x: any) => same(x, e)); if (!h) return Response.json({ ok: false, error: "no-such-hole", hole: e.num });
            // The calculated total follows the holes; a PRINTED total (t.printed) is never rewritten.
            if (h.yards !== v) { changes.push({ hole: Number(e.num), nine: e.nine || null, field: "yards", tee: t.name, from: h.yards ?? null, to: v }); h.yards = v; if (t.total != null) t.total = (t.holes || []).reduce((s: number, x: any) => s + (Number(x.yards) || 0), 0); }
          }
        }
        // An edited SI row must still be a permutation (a swap is sent as both holes in one request).
        const siTouched = new Set(changes.filter((c) => c.field === "si").map((c) => `${c.tee ?? ""}\u0000${c.category ?? ""}`));
        for (const k of siTouched) {
          const [tk, ck] = k.split("\u0000"); const tn = tk || null;
          const base = tn == null ? holes : (tees.find((t) => t.name === tn)?.holes || []);
          const row = ck ? base.map((h: any) => ({ num: h.num, nine: h.nine, si: h.byCat?.[ck]?.si ?? null })) : base;
          const bad = siRowIssues(row, false);
          if (bad.length) return Response.json({ ok: false, error: "si-not-permutation", tee: tn, issues: bad });
          if (ck && row.some((h: any) => h.si == null)) return Response.json({ ok: false, error: "row-incomplete", tee: tn, category: ck }); // half a women's index row would mix two rankings
        }
        // A tee's printed course rating and slope (a women's pair beside it where the card prints one). null takes a value away.
        for (const e of (Array.isArray(b.ratings) ? b.ratings : []).slice(0, 32)) {
          const t = tees.find((x) => x.name === e?.tee); if (!t) return Response.json({ ok: false, error: "no-such-tee", tee: e?.tee });
          // where it is printed for: the tee itself, two of the card's nines together (e.nines), or a nine-hole course played twice (e.twice)
          const nk = (l: any[]) => l.map(String).sort().join("|"), pair = Array.isArray(e.nines) && e.nines.length === 2 && e.nines[0] !== e.nines[1] && e.nines.every((x: any) => holes.some((h) => h.nine === x)) ? e.nines.map(String) : null, twice = e.twice === true && holes.length === 9, part = pair ? pair.join(" + ") : twice ? "18 holes" : null;
          if ((e.nines && !pair) || (e.twice && !twice)) return Response.json({ ok: false, error: "bad-rating", tee: t.name }, { status: 400 });
          const own: any = pair ? { nines: pair, ...((t.pairs || []).find((x: any) => nk(x.nines) === nk(pair)) || {}) } : twice ? { ...(t.twice || {}) } : t;
          const w = e.category === "F", at = w ? { ...(own.ratings?.F || {}) } : own;
          for (const f of ["rating", "slope"] as const) { if (e[f] === undefined) continue; const v = e[f] === null ? null : Number(e[f]); if (v != null && !(f === "rating" ? v >= (part ? 50 : 25) && v <= 85 && Math.abs(v * 10 - Math.round(v * 10)) < 1e-6 && !(holes.length === 9 && !part && v >= 50) : Number.isInteger(v) && v >= 55 && v <= 155)) return Response.json({ ok: false, error: "bad-rating", tee: t.name, field: f, ...(f === "rating" && holes.length === 9 && !part && Number(v) >= 50 ? { nine: true } : {}) }, { status: 400 });
            if ((at[f] ?? null) !== v) { changes.push({ field: f, tee: t.name, ...(part ? { part } : {}), ...(w ? { category: "F" } : {}), from: at[f] ?? null, to: v }); at[f] = v; } }
          if (w) { const { F: _f, ...o } = own.ratings || {}; own.ratings = at.rating != null || at.slope != null ? { ...o, F: at } : o; if (!Object.keys(own.ratings).length) delete own.ratings; }
          const bare = own.rating == null && own.slope == null && !own.ratings;
          if (pair) { const rest = (t.pairs || []).filter((x: any) => nk(x.nines) !== nk(pair)); t.pairs = bare ? rest : [...rest, own]; if (!t.pairs.length) delete t.pairs; }
          else if (twice) { if (bare) { delete own.rating; delete own.slope; } t.twice = own; if (!Object.keys(own).length) delete t.twice; }
        }
        if (wantUnit !== undefined && wantUnit !== unit) { changes.push({ field: "unit", from: unit, to: wantUnit }); unit = wantUnit; }
        if (!changes.length && !b.verify) return Response.json({ ok: false, error: "no-change" });
        const dt = tees.find((t) => t.name === defaultTee);
        if (dt) for (const h of holes) { const th = (dt.holes || []).find((x: any) => same(x, h)); if (th && Number(th.yards) > 0) h.yards = th.yards; }
      }
      // STRUCTURE (validateCard) and ACCURACY (verification) are separate claims. Verifying asserts the card matches the
      // real course: it needs authoritative evidence AND a complete, structurally valid card.
      const verifyIssues = b.verify ? validateCard({ holes, tees, defaultTee }, { complete: true }) : [];
      if (b.verify && verifyIssues.length) return Response.json({ ok: false, error: "not-verifiable", issues: verifyIssues.slice(0, 40) });
      const stated = evidence.length >= 8, was = !!Number(r.verified), partial = mode === "partial", unitCh = changes.some((c) => c.field === "unit" || c.field === "rating" || c.field === "slope"); // (they belong to no hole, so the whole card is looked at again)
      if (b.verify && !stated && b.checked !== "card" && !(b.checked === "changes" && was && partial)) return Response.json({ ok: false, error: "check-required", message: "Say what was compared with the course's scorecard." }, { status: 400 });
      const cellHole = (c: any) => `${c.nine || ""}#${c.hole}`, vi: any = was ? CourseCatalog.checkedOf(r) : null;
      const touched = [...new Set([...(Array.isArray(vi?.open) ? vi.open : []), ...changes.filter((c) => c.hole != null).map(cellHole)])] as string[];
      const confirmed = !!b.verify || (was && stated && mode !== "revert");
      const keeps = was && partial && !unitCh && touched.length <= CourseCatalog.OPEN_MAX; // (a stated source confirms this save)
      const verified = (confirmed || keeps) && !validateCard({ holes, tees, defaultTee }, { complete: true }).length ? 1 : 0;
      const now5 = new Set(changes.filter((c) => c.hole != null).map(cellHole));
      const vinfo = !verified ? null : confirmed && !b.verify && partial && !unitCh ? { ...(vi || {}), open: touched.filter((x) => !now5.has(x)) } // the source covers what this save changed, nothing else
        : confirmed ? { at: Date.now(), by, checked: b.verify && b.checked === "changes" && !stated ? "changes" : "card", ...(stated ? { source: evidence } : {}), open: [] } : { ...(vi || {}), open: touched };
      if (reason.length < 3) reason = mode === "revert" ? `Reverted to version ${Number(b.revertTo)}` : mode === "replace" ? "Scorecard replaced" : changes.length ? `Corrected ${changes.slice(0, 5).map((c: any) => `${c.num ? `hole ${c.num} ` : ""}${c.field}${c.from != null || c.to != null ? ` ${c.from ?? "none"} to ${c.to ?? "none"}` : ""}`).join("; ")}${changes.length > 5 ? ` and ${changes.length - 5} more` : ""}`.slice(0, 200) : "Scorecard verified";
      // Open review findings are cleared only by a verified correction; a correction alone leaves them in place.
      let findings: string[] = []; try { findings = r.scan_issues ? JSON.parse(r.scan_issues) : []; } catch { findings = []; }
      const findingsAfter = verified && b.verify ? [] : findings;
      const printedNotes = printedTotalNotes({ holes, tees });
      if (changes.some((c) => c.field === "unit")) for (const t of tees) { if (unit) t.unit = unit; else delete t.unit; }
      if (b.preview) return Response.json({ ok: true, preview: true, id, version, mode, changes, kept, unit, proposed: { holes, tees, defaultTee }, verified: !!verified, unconfirmed: vinfo?.open || [], findingsAfter, printedNotes });
      const entry: any = { at: Date.now(), by, reason, evidence: evidence || null, fromVersion: version, mode, opId, changes, kept, verified: !!verified, ...(confirmed ? { checked: vinfo?.checked } : {}), previous: { ...previous, findings }, findingsCleared: findings.length && !findingsAfter.length ? findings : undefined, replaced: mode === "replace" || undefined };
      log.push(entry);
      // Keep the full previous card on the last 12 entries (recovery); older entries keep their change list only.
      log = log.slice(-50).map((e, i, a) => (i < a.length - 12 ? { ...e, previous: undefined } : e));
      sql.exec("UPDATE courses SET holes=?, tees=?, default_tee=?, version=?, provenance='admin', verified=?, corrlog=?, scan_issues=?, card_unit=?, vinfo=?, card_draft=? WHERE id=?",
        JSON.stringify(holes), tees.length ? JSON.stringify(tees) : null, defaultTee, version + 1, verified, JSON.stringify(log), findingsAfter.length ? JSON.stringify(findingsAfter) : null, unit, vinfo ? JSON.stringify({ ...vinfo, v: version + 1 }) : null, b.org && r.card_draft && pj(r.card_draft, {})?.by !== by ? r.card_draft : null, id); // (a club's save leaves somebody else's unfinished card alone)
      if (changes.some((c) => c.field === "unit")) { try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), "card-unit", `cid:${id}`, "admin", by, JSON.stringify({ reason, evidence: `scorecard distances: ${previous.unit === "m" ? "metres" : previous.unit === "yd" ? "yards" : "not recorded"} -> ${unit === "m" ? "metres" : unit === "yd" ? "yards" : "not recorded"}` })); } catch { /* the correction log already holds it */ }
      }
      // P13 — every saved map of this course is judged against the card as it now reads, and the open tasks are looked at
      // again, so the administrator sees at once whether the correction worked.
      let map: string | null = null;
      if (changes.length) { try { for (const mr of sql.exec("SELECT coordkey FROM holemaps WHERE coordkey = ? OR coordkey LIKE ?", `cid:${id}`, `cid:${id}/%`).toArray() as any[]) this.stampMapAssoc(String(mr.coordkey)); } catch { /* diagnostic only */ } }
      this.stampAudit(id);
      if (changes.length || b.verify) { // (the open tasks of this course are looked at again after every administrator write: MC_AFTER_ADMIN)
        try { const mr: any = sql.exec("SELECT map,verified,validation,resolved FROM holemaps WHERE coordkey = ?", `cid:${id}`).toArray()[0]; const it = mr ? this.integrityOf(`cid:${id}`, mr) : null; const held = (it && it.hold) || []; if (it) map = held.length ? `The map still disagrees on hole${held.length > 1 ? "s" : ""} ${held.slice(0, 8).join(", ")}.` : it.withheld ? "The map still does not match this scorecard." : "The map matches."; } catch { map = null; } }
      const t = CourseCatalog.trustOf(holes, tees, "admin", verified);
      return Response.json({ ok: true, id, version: version + 1, map, mode, changes, kept, unit, replaced: mode === "replace", status: t.status, parErrors: t.parErrors, verified: !!verified, unconfirmed: vinfo?.open || [], wasVerified: was, findings: findingsAfter, printedNotes, entry: { ...entry, previous: undefined } });
    }
    // P11-1 — RECONCILIATION (course QA). Duplicate detection with evidence, preview, admin-approved merge, undo.
    // A merge never deletes: the absorbed record stays, pointing at the survivor (merged_into), so every historical
    // reference (rounds, leagues, Cups, maps keyed by its id) still resolves. Provider mappings move to the survivor;
    // its play count is added once (and taken back on undo) so statistics are not duplicated; the absorbed card is kept
    // as a candidate on the survivor, never overwriting the survivor's card. Distinct courses are refused outright:
    // a different id from the same provider, a different hole count (another layout), or locations > 3 km apart.
    if (url.pathname.endsWith("/dupes")) {
      const rows = sql.exec("SELECT id,name,where_txt,lat,lng,coord_src,ext_ids,holes,verified,plays FROM courses WHERE merged_into IS NULL").toArray() as any[];
      const groups = new Map<string, any[]>();
      for (const r of rows) { const k = courseAliasKey(r.name); if (!k) continue; (groups.get(k) || groups.set(k, []).get(k)!).push(r); }
      const out: any[] = [];
      for (const g of groups.values()) {
        if (g.length < 2) continue;
        for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
          if (!aliasCandidates({ name: g[i].name, where: g[i].where_txt }, { name: g[j].name, where: g[j].where_txt })) continue;
          out.push(CourseCatalog.pairEvidence(g[i], g[j]));
        }
      }
      const rank: any = { "likely-same": 0, ambiguous: 1, distinct: 2 };
      out.sort((a, b) => rank[a.verdict] - rank[b.verdict]);
      return Response.json({ ok: true, pairs: out.slice(0, 200) });
    }
    if (url.pathname.endsWith("/merge") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const sid = String(b.survivor || ""), aid = String(b.absorbed || ""), reason = CourseCatalog.note(b.reason, "Same course: records merged"), evidence = String(b.evidence || "").trim().slice(0, 300), by = String(b.by || "admin").slice(0, 60);
      const opId = b.opId ? String(b.opId).slice(0, 80) : null;
      if (opId) { const done: any = sql.exec("SELECT id FROM course_merge WHERE op_id = ?", opId).toArray()[0]; if (done) return Response.json({ ok: true, duplicate: true, mergeId: done.id }); }
      if (!sid || !aid || sid === aid) return Response.json({ ok: false, error: "bad-input" });
      const S: any = sql.exec("SELECT * FROM courses WHERE id = ?", sid).toArray()[0], A: any = sql.exec("SELECT * FROM courses WHERE id = ?", aid).toArray()[0];
      if (!S || !A) return Response.json({ ok: false, error: "not-found" });
      if (S.merged_into || A.merged_into) return Response.json({ ok: false, error: "already-merged" });
      const ev = CourseCatalog.pairEvidence(S, A);
      if (ev.verdict === "distinct") return Response.json({ ok: false, error: "distinct-courses", evidence: ev });
      const confirmText = `Merge ${A.name} into ${S.name}`;
      const aExt = CourseCatalog.extOf(A.ext_ids), sExt = CourseCatalog.extOf(S.ext_ids);
      const moves = Object.entries(aExt).filter(([pv]) => !sExt[pv]);
      const rank = (x: any) => CourseCatalog.COORD_RANK[String(x || "")] ?? 2;
      // The survivor's location decides which saved hole map it uses, so a location it already has is NEVER moved by a
      // merge (a verified or mapped course keeps its map); a survivor without one may take the absorbed location.
      void rank; const coordUp = A.lat != null && A.lng != null && S.lat == null;
      const aliasesOf = (x: any): string[] => { try { const v = JSON.parse(x.aliases || "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
      const addAliases = [A.name, ...aliasesOf(A)].filter((n) => n && n !== S.name && !aliasesOf(S).includes(n));
      const token = CourseCatalog.mergeToken(S, A);
      const plan = { survivor: { id: S.id, name: S.name, where: S.where_txt }, absorbed: { id: A.id, name: A.name, where: A.where_txt }, evidence: ev,
        mappingsMoved: moves.map(([pv, x]) => ({ provider: pv, extId: x })), survivorLocation: coordUp ? { from: S.lat != null ? [S.lat, S.lng] : null, to: [A.lat, A.lng], src: A.coord_src } : "unchanged",
        aliasesAdded: addAliases, plays: { survivor: Number(S.plays) || 0, absorbed: Number(A.plays) || 0, note: "catalog lookup counters are not combined; statistics group rounds by canonical id" },
        absorbedCard: "kept as a candidate on the survivor (survivor card unchanged)", absorbedRecord: "kept (old ids, rounds and maps keep resolving through it)" };
      if (b.preview) return Response.json({ ok: true, preview: true, plan, previewToken: token, ...(ev.verdict === "ambiguous" ? { expected: confirmText } : {}) });
      if (ev.verdict === "ambiguous" && String(b.confirm || "").trim() !== confirmText) return Response.json({ ok: false, error: "confirm-required", expected: confirmText, evidence: ev }, { status: 400 });
      if (String(b.previewToken || "") !== token) return Response.json({ ok: false, error: b.previewToken ? "stale-preview" : "preview-required", plan, previewToken: token }, { status: 409 });
      if (this.resolveId(S.id) === A.id) return Response.json({ ok: false, error: "merge-cycle" });
      const mid = "m_" + crypto.randomUUID().slice(0, 8);
      // ATOMIC: every write of the merge commits together or not at all.
      this.ctx.storage.transactionSync(() => {
        for (const [pv, x] of moves) sql.exec("UPDATE course_ext SET course_id=? WHERE provider=? AND ext_id=?", S.id, pv, x);
        this.mapExt(S.id, {}); this.mapExt(A.id, {}); // ids the survivor already has from the same provider stay with A (kept, recoverable)
        if (coordUp) sql.exec("UPDATE courses SET lat=?, lng=?, coord_src=? WHERE id=?", A.lat, A.lng, A.coord_src, S.id);
        if (addAliases.length) sql.exec("UPDATE courses SET aliases=? WHERE id=?", JSON.stringify([...aliasesOf(S), ...addAliases].slice(-40)), S.id);
        sql.exec("UPDATE courses SET merged_into=? WHERE id=?", S.id, A.id);
        let card: any = null; try { card = { holes: JSON.parse(A.holes || "[]"), tees: A.tees ? JSON.parse(A.tees) : null, defaultTee: A.default_tee || null }; } catch { /* */ }
        if (card) this.addCandidate(S.id, { ...card, provenance: { source: "merge", acct: null, at: Date.now(), from: A.id } });
        sql.exec("INSERT INTO course_merge (id, at, by_txt, reason, evidence, survivor, absorbed, detail, op_id, undone) VALUES (?,?,?,?,?,?,?,?,?,0)", mid, Date.now(), by, reason, evidence || null, S.id, A.id,
          JSON.stringify({ plan, before: { survivor: { lat: S.lat, lng: S.lng, coord_src: S.coord_src, aliases: S.aliases ?? null }, absorbedExt: aExt }, v: 2 }), opId);
      });
      return Response.json({ ok: true, mergeId: mid, plan });
    }
    if (url.pathname.endsWith("/unmerge") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const reason = CourseCatalog.note(b.reason, "Merge undone");
      const m: any = sql.exec("SELECT * FROM course_merge WHERE id = ?", String(b.mergeId || "")).toArray()[0];
      if (!m) return Response.json({ ok: false, error: "not-found" });
      if (Number(m.undone)) return Response.json({ ok: true, duplicate: true });
      const d = JSON.parse(m.detail || "{}"); const before = d.before || {};
      // Undo stays correct after LATER events: the survivor may itself have been merged further (its mappings now sit
      // on the end of the chain), moved by an admin, or gained rounds and imports. Only what this merge did is undone;
      // anything changed since is left alone and reported.
      const head = this.resolveId(m.survivor); const notes: string[] = [];
      this.ctx.storage.transactionSync(() => {
        for (const [pv, x] of Object.entries(before.absorbedExt || {})) {
          const cur: any = sql.exec("SELECT course_id FROM course_ext WHERE provider=? AND ext_id=?", pv, x).toArray()[0];
          if (!cur || cur.course_id === m.survivor || cur.course_id === head || cur.course_id === m.absorbed) sql.exec("INSERT OR REPLACE INTO course_ext (provider, ext_id, course_id, at) VALUES (?,?,?,?)", pv, x, m.absorbed, Date.now());
          else notes.push(`${pv} ${x} now maps to ${cur.course_id}; left there`);
        }
        this.mapExt(m.survivor, {}); this.mapExt(m.absorbed, {}); if (head !== m.survivor) this.mapExt(head, {});
        const S: any = sql.exec("SELECT lat,lng,aliases FROM courses WHERE id=?", m.survivor).toArray()[0];
        const loc = d.plan?.survivorLocation;
        if (S && loc && loc !== "unchanged") { if (S.lat === loc.to[0] && S.lng === loc.to[1]) sql.exec("UPDATE courses SET lat=?, lng=?, coord_src=? WHERE id=?", before.survivor.lat, before.survivor.lng, before.survivor.coord_src, m.survivor); else notes.push("survivor location changed since; kept"); }
        if (Array.isArray(d.plan?.aliasesAdded) && d.plan.aliasesAdded.length && S) {
          let al: string[] = []; try { al = JSON.parse(S.aliases || "[]"); } catch { al = []; }
          const left = al.filter((n) => !d.plan.aliasesAdded.includes(n));
          sql.exec("UPDATE courses SET aliases=? WHERE id=?", left.length ? JSON.stringify(left) : null, m.survivor);
        }
        if (!d.v) sql.exec("UPDATE courses SET plays=MAX(0, COALESCE(plays,0)-?) WHERE id=?", Number(d.plan?.plays?.absorbed) || 0, m.survivor); // merges made before v2 added counters
        sql.exec("UPDATE courses SET merged_into=NULL WHERE id=?", m.absorbed);
        sql.exec("UPDATE course_merge SET undone=1, detail=? WHERE id=?", JSON.stringify({ ...d, undo: { at: Date.now(), reason: reason.slice(0, 200), by: String(b.by || "admin").slice(0, 80), notes } }), m.id);
      });
      return Response.json({ ok: true, restored: m.absorbed, notes });
    }
    // P11 — canonical identity for clients (Stats / History grouping): each id -> the record it resolves to now.
    if (url.pathname.endsWith("/canon")) {
      const ids = (url.searchParams.get("ids") || "").split(",").map((x) => x.trim()).filter((x) => /^c_[a-z0-9~-]{4,48}$/i.test(x)).slice(0, 200);
      const out: Record<string, string> = {}, nines: Record<string, number> = {}; for (const id of ids) out[id] = this.resolveId(id);
      // P16 — how many named nines a course has: a round there that does not name its nines is not guessed onto one.
      for (const id of new Set(Object.values(out))) { const n = this.namedNines(id); if (n) nines[id] = n; }
      return Response.json({ ok: true, ids: out, nines });
    }
    if (url.pathname.endsWith("/conflicts")) {
      const rows = (sql.exec("SELECT id, at, kind, detail, resolved, resolution FROM course_conflicts ORDER BY resolved, at DESC LIMIT 200").toArray() as any[]).map((r) => ({ ...r, detail: JSON.parse(r.detail || "{}") }));
      return Response.json({ ok: true, conflicts: rows });
    }
    if (url.pathname.endsWith("/conflictresolve") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const note = CourseCatalog.note(b.resolution, "Marked as resolved", 300); // P13 — a note is optional
      sql.exec("UPDATE course_conflicts SET resolved=1, resolution=? WHERE id=?", JSON.stringify({ note: note.slice(0, 300), by: String(b.by || "admin").slice(0, 80), at: Date.now() }), Number(b.id));
      return Response.json({ ok: true });
    }
    if (url.pathname.endsWith("/merges")) {
      const rows = sql.exec("SELECT id, at, by_txt, reason, evidence, survivor, absorbed, undone FROM course_merge ORDER BY at DESC LIMIT 100").toArray();
      return Response.json({ ok: true, merges: rows });
    }

    // P11-4 — competition eligibility of a catalog card. Resolves the record by the snapshot's catalog id, else by the
    // exact name+town key (so omitting the id is not a bypass). Flagged = the card has structural defects found when it
    // was saved or read (needsReview) AND the snapshot uses that card's par + SI rows (any tee, raw or as read) — one that
    // brings its own complete card is judged on that card instead.
    // P11 (review 3) — the competition gate's authority: the resolved record, whether it needs review (ANY card for it
    // is then refused), its version, and the server's own card for the named tee (null if no such tee).
    if (url.pathname.endsWith("/compcheck") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      // A catalog id (c_...) must resolve; a provider id (search result) resolves through its mapping, and one the
      // catalog hasn't banked yet falls back to the name lookup below.
      const cid = b.courseId ? String(b.courseId) : "";
      let r: any = cid.startsWith("c_") ? sql.exec("SELECT * FROM courses WHERE id = ?", this.resolveId(cid)).toArray()[0] : null;
      if (cid.startsWith("c_") && !r) return Response.json({ found: false, idUnknown: true });
      if (!r && cid) { const m: any = sql.exec("SELECT course_id FROM course_ext WHERE ext_id = ? LIMIT 2", cid).toArray(); if (m.length === 1) r = sql.exec("SELECT * FROM courses WHERE id = ?", this.resolveId(m[0].course_id)).toArray()[0]; }
      if (!r && b.name) {
        // Name + town: the exact key, its disambiguated variants (key~xxxxxx) and records that carry the name as an
        // alias (kept by merges), each resolved through merges. More than one survivor = ambiguous (pick by id).
        const key = (String(b.name) + "|" + String(b.where || "")).toLowerCase().replace(/[^a-z0-9]/g, "");
        const ids = new Set<string>();
        for (const x of sql.exec("SELECT id, name FROM courses WHERE key = ? OR substr(key, 1, ?) = ?", key, key.length + 1, `${key}~`).toArray() as any[]) if (CourseCatalog.nameResidue(x.name) === CourseCatalog.nameResidue(b.name)) ids.add(this.resolveId(x.id)); // the key drops other scripts: East is not West
        const al = String(b.name).trim().toLowerCase();
        if (al.length >= 3) for (const x of sql.exec("SELECT id, aliases, where_txt FROM courses WHERE instr(lower(COALESCE(aliases,'')), ?) > 0 AND merged_into IS NULL LIMIT 20", al).toArray() as any[]) {
          let list: string[] = []; try { list = JSON.parse(x.aliases || "[]"); } catch { /* */ }
          const town = String(b.where || "").toLowerCase().replace(/[^a-z0-9]/g, ""), xt = String(x.where_txt || "").toLowerCase().replace(/[^a-z0-9]/g, "");
          if (list.some((v: any) => String(v).trim().toLowerCase() === al) && (!town || !xt || town === xt)) ids.add(this.resolveId(x.id));
        }
        if (ids.size > 1) return Response.json({ found: false, ambiguous: true, candidates: [...ids].slice(0, 8) });
        if (ids.size === 1) r = sql.exec("SELECT * FROM courses WHERE id = ?", [...ids][0]).toArray()[0];
      }
      if (!r) return Response.json({ found: false });
      // P12R3 (review) — the test course is never a competition course for a production caller, however it was resolved
      // (id, merged id, provider mapping, name + place, alias). Nothing about its card is returned. (Test-environment
      // events never ask: their gate is structure only.)
      if (Number(r.sandbox)) return Response.json({ found: false, sandbox: true });
      let tees: any[] | null = null; try { tees = r.tees ? JSON.parse(r.tees) : null; } catch { /* */ }
      const holes = JSON.parse(r.holes || "[]");
      const sc = sanitizeCard(holes, tees, r.default_tee || null);
      let saved: string[] = []; try { saved = r.scan_issues ? JSON.parse(r.scan_issues) : []; } catch { /* */ }
      const tn = b.teeName ? String(b.teeName) : null;
      const tee = tn ? (tees || []).find((t: any) => t && t.name === tn) : null;
      let teeHoles = tee ? tee.holes : (tn && (!tees || !tees.length) && (!r.default_tee || r.default_tee === tn) ? holes : null);
      // Scoring category: that tee's category par/SI row when the card prints one (rating categories without a row
      // never imply one — the tee's own row stays the authority).
      const cat = b.category ? String(b.category) : null;
      // A category the tee's card does not print is reported (categoryUnknown), never mapped to another row.
      const categoryUnknown = !!(cat && tee && !printedCategories(tee).includes(cat));
      if (cat && Array.isArray(teeHoles)) teeHoles = teeHoles.map((h: any) => {
        const bc = h && h.byCat && h.byCat[cat]; if (!bc) return h;
        return { ...h, par: Number(bc.par) || h.par, si: Number(bc.si) || h.si };
      });
      // Tee categories — the card each asked-for (tee, category) is scored on, resolved from THIS record for the
      // holes being played (par, stroke index, yardage, rating, slope). null = that tee or category is not on it.
      const played = Array.isArray(b.played) ? b.played.slice(0, 36) : null;
      const picked = Array.isArray(b.picks) ? b.picks.slice(0, 40).map((p: any) => resolveTeeCard(tees, p?.tee != null ? String(p.tee) : null, p?.category != null ? String(p.category) : null, played)) : undefined;
      return Response.json({ found: true, id: r.id, version: r.version || 1, verified: !!r.verified, ...(r.provenance === "osm" && !r.verified ? { fromMap: true } : {}), needsReview: sc.structural || saved.length > 0, issues: [...new Set([...sc.issues.map((i) => i.code), ...saved])], teeHoles, cardHoles: holes, ...(categoryUnknown ? { categoryUnknown: true } : {}), ...(picked ? { picked } : {}) });
    }
    if (url.pathname.endsWith("/flagcheck") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      let r: any = b.courseId ? sql.exec("SELECT * FROM courses WHERE id = ?", this.resolveId(String(b.courseId))).toArray()[0] : null;
      if (!r && b.name) { r = sql.exec("SELECT * FROM courses WHERE key = ?", (String(b.name) + "|" + String(b.where || "")).toLowerCase().replace(/[^a-z0-9]/g, "")).toArray()[0]; if (r?.merged_into) r = sql.exec("SELECT * FROM courses WHERE id = ?", this.resolveId(r.id)).toArray()[0]; }
      if (!r) return Response.json({ found: false, flagged: false });
      let tees = null; try { tees = r.tees ? JSON.parse(r.tees) : null; } catch { /* */ }
      const sc = sanitizeCard(JSON.parse(r.holes || "[]"), tees, r.default_tee || null);
      let saved: string[] = []; try { saved = r.scan_issues ? JSON.parse(r.scan_issues) : []; } catch { /* */ }
      const needsReview = sc.structural || saved.length > 0;
      const row = (hs: any[]) => (hs || []).map((h: any) => `${Number(h.num)}:${Number(h.par) || 0}:${Number(h.si) || 0}`).join("|");
      const want = row(Array.isArray(b.holes) ? b.holes : []);
      const rows = [row(JSON.parse(r.holes || "[]")), row(sc.holes), ...((tees || []) as any[]).map((t) => row(t.holes)), ...((sc.tees || []) as any[]).map((t: any) => row(t.holes))];
      return Response.json({ found: true, id: r.id, needsReview, flagged: needsReview && rows.includes(want), issues: [...new Set([...sc.issues.map((i) => i.code), ...saved])] });
    }

    // P11-5 — audited ADMIN location correction (relocation, a wrong historical pin, a verified location that was
    // itself wrong). The only path that may replace an admin or verified location. Needs a reason, evidence and the
    // location the admin saw (expect: {lat,lng} or null) — a location changed meanwhile is refused (409). opId makes a
    // retry harmless. The previous location and its source are kept in the correction log (recoverable by the same
    // route). Automated sources stay rank-protected in writeCoords.
    if (url.pathname.endsWith("/admincoords") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      const id = String(b?.id || ""), reason = CourseCatalog.note(b?.reason, "Location corrected"), evidence = String(b?.evidence || "").trim().slice(0, 300);
      if (!id) return Response.json({ ok: false, error: "not-found" });
      const r: any = sql.exec("SELECT lat, lng, coord_src, corrlog FROM courses WHERE id = ?", id).toArray()[0];
      if (!r) return Response.json({ ok: false, error: "not-found" });
      let log: any[] = []; try { log = JSON.parse(r.corrlog || "[]"); } catch { log = []; }
      const opId = b.opId ? String(b.opId).slice(0, 80) : null;
      if (opId && log.some((e) => e.opId === opId)) return Response.json({ ok: true, id, duplicate: true });
      if (!("expect" in b)) return Response.json({ ok: false, error: "expect-required" }, { status: 400 });
      const cur = r.lat != null && r.lng != null ? { lat: Number(r.lat), lng: Number(r.lng) } : null;
      const ex = b.expect && b.expect.lat != null ? { lat: Number(b.expect.lat), lng: Number(b.expect.lng) } : null;
      const eq = (x: any, y: any) => (!x && !y) || (!!x && !!y && Math.abs(x.lat - y.lat) < 1e-7 && Math.abs(x.lng - y.lng) < 1e-7);
      if (!eq(cur, ex)) return Response.json({ ok: false, error: "location-conflict", current: cur, coordSrc: r.coord_src || null }, { status: 409 });
      const la = Number(b.lat), ln = Number(b.lng);
      if (b.lat == null || b.lng == null || !Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180 || (la === 0 && ln === 0)) return Response.json({ ok: false, error: "invalid-coords" });
      if (b.preview) return Response.json({ ok: true, preview: true, from: cur, fromSrc: r.coord_src || null, to: { lat: la, lng: ln } });
      log.push({ at: Date.now(), by: String(b.by || "admin").slice(0, 60), reason, evidence, mode: "location", opId, changes: [{ field: "location", from: cur ? `${cur.lat},${cur.lng} (${r.coord_src || "legacy"})` : null, to: `${la},${ln} (admin)` }], previousLocation: { ...cur, coordSrc: r.coord_src || null } });
      sql.exec("UPDATE courses SET lat=?, lng=?, coord_src='admin', corrlog=? WHERE id=?", la, ln, JSON.stringify(log.slice(-50)), id);
      return Response.json({ ok: true, id, from: cur, to: { lat: la, lng: ln } });
    }

    // The record an outside id already stands for (following merges), or none.
    if (url.pathname === "/extid" && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({})), m: any = sql.exec("SELECT course_id FROM course_ext WHERE provider = ? AND ext_id = ?", String(b.provider || ""), String(b.id || "")).toArray()[0], id = m ? this.resolveId(m.course_id) : "";
      return Response.json({ id: id && sql.exec("SELECT 1 FROM courses WHERE id = ? AND COALESCE(sandbox,0) = 0 AND COALESCE(archived,0) != 2", id).toArray().length ? id : null });
    }
    if (url.pathname.endsWith("/upsert") && request.method === "POST") {
      const c = await request.json<any>();
      if (!c?.name || !Array.isArray(c.holes) || !c.holes.length) return Response.json({ ok: false });
      let saveIssues: string | null = null;
      { const sc = sanitizeCard(c.holes, c.tees, c.defaultTee); c.holes = sc.holes; c.tees = sc.tees; c.defaultTee = sc.defaultTee; if (sc.structural) saveIssues = JSON.stringify([...new Set(sc.issues.map((i) => i.code))]); } // P11
      const key = (c.name + "|" + (c.where || "")).toLowerCase().replace(/[^a-z0-9]/g, "");
      const holes = JSON.stringify(c.holes);
      const teesJson = c.tees && Array.isArray(c.tees) && c.tees.length ? JSON.stringify(c.tees) : null;
      const defTee = c.defaultTee || null;
      const source = String(c.source || "").slice(0, 20) || null, from = source === "round" && c.scanned === true ? "scan-user" : source; // `from`: what the record says its card came from
      // P11-4/5 — identity evidence. Incoming coordinate provenance; provider mapping.
      const inSrc = c.coordsFromName ? "geocode" : c.coordSrc ? CourseCatalog.coordSrc(c.coordSrc) : source === "provider" ? "provider" : "user";
      const inExt = CourseCatalog.extOf(c.ext);
      const inHoles = c.holes.length;
      const SEL = "SELECT id, holes, tees, default_tee, verified, lat, lng, coord_src, ext_ids, where_txt, name FROM courses";
      let existing: any[] = [];
      let matchedBy = ""; // P11-1: ext | pick | key | alias — only an exact key match may update the record's name
      // 1. A stable provider mapping is authoritative: the same provider id IS the same record.
      //    EVERY incoming mapping is inspected first: if they identify different records, nothing is associated or
      //    written — the conflict is recorded for an admin (two records may be one course, or the provider is wrong).
      { const hits = new Set<string>();
        for (const [pv, pid] of Object.entries(inExt)) {
          const m: any = sql.exec("SELECT course_id FROM course_ext WHERE provider=? AND ext_id=?", pv, pid).toArray()[0];
          if (!m) continue;
          if (!sql.exec("SELECT 1 FROM courses WHERE id = ?", m.course_id).toArray().length) { sql.exec("DELETE FROM course_ext WHERE course_id=?", m.course_id); continue; }
          hits.add(this.resolveId(m.course_id));
        }
        if (hits.size > 1) { this.logConflict("provider-mappings-disagree", { ext: inExt, records: [...hits], name: c.name }); return Response.json({ ok: false, error: "provider-mapping-conflict", records: [...hits] }); }
        if (hits.size === 1) { existing = sql.exec(`${SEL} WHERE id = ?`, [...hits][0]).toArray() as any[]; matchedBy = "ext"; } }
      // 1b. A round started from a picked catalog course names that record: explicit identity (unless contradicted).
      if (!existing.length && c.courseId && /^c_[a-z0-9-]{4,40}$/i.test(String(c.courseId))) {
        const pick = sql.exec(`${SEL.replace("verified,", "verified, provenance,")} WHERE id = ?`, this.resolveId(String(c.courseId))).toArray() as any[];
        const d = pick.length ? kmApart({ lat: pick[0].lat, lng: pick[0].lng }, c) : null;
        // Layout compatibility: every incoming hole must be one of the record's physical holes (a nine of it, or all).
        let pkHoles: any[] = []; try { pkHoles = JSON.parse(pick[0]?.holes || "[]"); } catch { /* */ }
        const pk = new Set(pkHoles.map((h: any) => `${h.nine || ""}#${Number(h.num)}`));
        const layoutOk = c.holes.length <= pkHoles.length && c.holes.every((h: any) => pk.has(`${h.nine || ""}#${Number(h.num)}`));
        // A card read off the map is no layout to hold a scorecard against: the scanned card says how many holes the course has.
        const mapOnly = pick.length > 0 && pick[0].provenance === "osm" && !Number(pick[0].verified) && c.scanned === true;
        if (pick.length && (layoutOk || mapOnly) && !(d != null && d > CORROBORATE_KM)) { existing = pick; matchedBy = "pick"; }
      }
      // 2. The name+town key is only a CANDIDATE. It is accepted only with POSITIVE evidence — both locations known and
      //    within 3 km, or the identical card (same holes, par and known SI) — and never with conflicting evidence
      //    (coordinates > 3 km apart, a different id from the same provider, another hole count). Otherwise the save is
      //    its own record under a disambiguated key (recoverable through the reconciliation tool), never merged.
      let keyFinal = key;
      if (!existing.length) {
        // Candidates: the record holding this key and the separate records saved under the same name+town
        // (disambiguated keys). Exactly one with positive evidence and no conflict is accepted.
        // A merged record's name+town leads to its survivor (the admin established that identity) — still only with
        // positive evidence against the survivor.
        const kmIds = [...new Set((sql.exec("SELECT id FROM courses WHERE key = ? OR substr(key, 1, ?) = ?", key, key.length + 1, `${key}~`).toArray() as any[]).map((r) => this.resolveId(r.id)))];
        const km = kmIds.flatMap((id) => sql.exec(`${SEL} WHERE id = ?`, id).toArray() as any[]);
        const indep = CourseCatalog.INDEPENDENT;
        const good = km.filter((ex: any) => {
          const exExt = CourseCatalog.extOf(ex.ext_ids);
          let exHoles: any[] = [], exTees: any = null; try { exHoles = JSON.parse(ex.holes || "[]"); exTees = ex.tees ? JSON.parse(ex.tees) : null; } catch { /* */ }
          const d = kmApart({ lat: ex.lat, lng: ex.lng }, c);
          // P12R3 (review) — the key is Latin-only (a-z0-9). Two names that share it but differ in any other letter or digit
          // ("... 西コース" / "... 東コース", "... Ⅱ") are DIFFERENT names: conflicting evidence, never the same record.
          const conflict = (d != null && d > CORROBORATE_KM) || Object.entries(inExt).some(([pv, pid]) => exExt[pv] && exExt[pv] !== pid) || (exHoles.length && exHoles.length !== inHoles)
            || CourseCatalog.nameResidue(ex.name) !== CourseCatalog.nameResidue(c.name) || CourseCatalog.nameResidue(ex.where_txt) !== CourseCatalog.nameResidue(c.where);
          // Positive evidence: INDEPENDENT locations on both records within 3 km (never a name geocode, legacy or
          // client value), or the strictly identical card (every par and SI known and equal, same tees).
          const near = d != null && d <= CORROBORATE_KM && indep.has(inSrc) && indep.has(String(ex.coord_src || ""));
          return !conflict && (near || CourseCatalog.cardIdentical(exHoles, exTees, c.holes, Array.isArray(c.tees) ? c.tees : null));
        });
        if (good.length === 1) { existing = good; matchedBy = sql.exec("SELECT key FROM courses WHERE id=?", good[0].id).toArray()[0]?.key === key ? "key" : "key-variant"; }
        else if (sql.exec("SELECT 1 FROM courses WHERE key = ?", key).toArray().length) keyFinal = `${key}~${crypto.randomUUID().slice(0, 6)}`; // the key itself is taken (even by a merged record)
        if (good.length > 1) this.logConflict("key-ambiguous", { name: c.name, where: c.where || "", records: good.map((g: any) => g.id) });
      }
      // P11 — canonical identity: a differently spelled listing of the SAME course (alias key + compatible town,
      // exactly one match) resolves to the existing record instead of minting a duplicate. Ambiguous -> new record.
      let aliasOf: string | null = null;
      if (!existing.length && keyFinal === key) {
        const tok = courseAliasKey(c.name).split(" ").sort((x, y) => y.length - x.length)[0] || "";
        if (tok.length >= 4) {
          // P11-C — the name only generates candidates. Association needs corroboration: both records carry
          // coordinates within 3 km, and that is the ONLY candidate. Otherwise a new record is kept (recoverable).
          const cands = (sql.exec("SELECT id, name, where_txt, lat, lng, coord_src, ext_ids, holes FROM courses WHERE lower(name) LIKE ? AND merged_into IS NULL LIMIT 40", `%${tok}%`).toArray() as any[])
            .filter((r) => aliasCandidates({ name: r.name, where: r.where_txt }, c))
            .filter((r) => { try { return JSON.parse(r.holes || "[]").length === inHoles; } catch { return false; } }); // another hole count = another layout
          // Corroboration needs INDEPENDENT coordinates on BOTH sides (provider / admin / verified geometry — never a
          // geocode of the name, a legacy unconfirmed value, or a client-supplied value), a known equal town, no
          // conflicting provider id, and a single candidate.
          const indep = CourseCatalog.INDEPENDENT;
          const al = !indep.has(inSrc) ? [] : cands.filter((r) => indep.has(String(r.coord_src || "")) && corroborated({ name: r.name, where: r.where_txt, lat: r.lat, lng: r.lng }, c)
            && !Object.entries(inExt).some(([pv, pid]) => { const e = CourseCatalog.extOf(r.ext_ids)[pv]; return e && e !== pid; }));
          if (al.length === 1 && cands.length === 1) { existing = sql.exec(`${SEL} WHERE id = ?`, al[0].id).toArray(); aliasOf = al[0].id; matchedBy = "alias"; }
          // P13 — a course entered by NAME ONLY (no town, e.g. typed when starting a round) carries no place to corroborate.
          // It is the existing record, and not a second identity, only when that record is the single same-named
          // candidate AND the card is strictly identical (every par and stroke index known and equal, same tees), with
          // no conflicting coordinate or provider id. Anything less stays its own record (recoverable by reconciliation).
          else if (!townKey(c.where) && cands.length === 1) {
            const r = cands[0]; const full: any = sql.exec(`${SEL} WHERE id = ? AND COALESCE(sandbox,0)=0`, r.id).toArray()[0];
            let fh: any[] = [], ft: any = null; try { fh = JSON.parse(full?.holes || "[]"); ft = full?.tees ? JSON.parse(full.tees) : null; } catch { /* */ }
            const d = full ? kmApart({ lat: full.lat, lng: full.lng }, c) : null;
            const extClash = Object.entries(inExt).some(([pv, pid]) => { const e = CourseCatalog.extOf(r.ext_ids)[pv]; return e && e !== pid; });
            if (full && !(d != null && d > CORROBORATE_KM) && !extClash && CourseCatalog.cardIdentical(fh, ft, c.holes, Array.isArray(c.tees) ? c.tees : null)) { existing = [full]; aliasOf = r.id; matchedBy = "alias"; }
          }
        }
      }
      if (existing.length) { const rid = this.resolveId(existing[0].id); if (rid !== existing[0].id) existing = sql.exec(`${SEL} WHERE id = ?`, rid).toArray() as any[]; } // P11-1
      // A scanned card that names another course, or whose holes are not this course's: the round is played on it, and nobody else gets it as this
      // course's card. No record is started or changed; the card waits beside the record it was scanned for, and the question goes to the reconciliation list.
      if (c.doubt && typeof c.doubt === "object") {
        const ex: any = existing[0] || null; if (ex) this.addCandidate(ex.id, { holes: c.holes, tees: c.tees || null, defaultTee: defTee, provenance: { source: "scan-user", at: Date.now() }, refused: "another-course" });
        this.logConflict("scan-other-course", { ...(ex ? { id: ex.id } : {}), name: ex?.name || c.name, where: ex?.where_txt || c.where || "", read: String(c.doubt.read || "").slice(0, 80), differs: c.doubt.by === "holes" ? "holes" : "name" });
        return Response.json({ id: ex?.id || null, kept: true, reason: "another-course" });
      }
      // Course authority (owner decision): shared course information is written by GS2 administrators and by the staff of a club that was given the course,
      // never by a golfer's round, whatever the app sends. The round is played on its own card. What differs waits beside the record for a person; a course GS2
      // does not have stays the round's own and becomes one task (createRound). Only a place the map itself gave is kept.
      if (source === "round") {
        const ex: any = existing[0]; if (!ex) return Response.json({ id: null, kept: true, reason: "not-shared" });
        // A place the map gave, or one the server looked up from the record's own name while it has none (writeCoords keeps anything better): never the phone's.
        if (inSrc === "geometry" || (inSrc === "geocode" && plain(c.name) === plain(ex.name))) this.writeCoords(ex.id, c.lat, c.lng, inSrc);
        let eh: any[] = [], et: any = null, cands: any[] = []; try { eh = JSON.parse(ex.holes || "[]"); et = ex.tees ? JSON.parse(ex.tees) : null; cands = JSON.parse((sql.exec("SELECT candidates FROM courses WHERE id = ?", ex.id).toArray()[0] as any)?.candidates || "[]"); } catch { /* */ }
        if (cardNews(eh, et, c.holes, c.tees) && !cands.some((x: any) => !cardNews(x.holes || [], x.tees, c.holes, c.tees))) this.addCandidate(ex.id, { holes: c.holes, tees: c.tees || null, defaultTee: defTee, provenance: { source: from || "round", at: Date.now() } }); // the same card is kept once
        return Response.json({ id: ex.id, kept: true });
      }
      if (existing.length) {
        const ex: any = existing[0];
        if (Object.keys(inExt).length) this.mapExt(ex.id, inExt);
        if (this.goLive(ex.id, "system", "A golfer opened this course") && !(JSON.parse(ex.holes || "[]") as any[]).length) { // one record: the one an administrator began, with the card it had none of yet
          sql.exec("UPDATE courses SET holes=?,tees=?,default_tee=?,provenance=?,version=COALESCE(version,1)+1 WHERE id=?", holes, teesJson, defTee, from, ex.id); this.writeCoords(ex.id, c.lat, c.lng, inSrc); this.stampAudit(ex.id); return Response.json({ id: ex.id });
        }
        if (source === "osm") return Response.json({ id: ex.id, kept: true, reason: "geometry never writes scorecard data" }); // PAR9: a card read off the map starts a record; it never changes one, its name included
        // The record keeps its own name; another spelling is remembered as a historical alias (search + reconciliation).
        // P12R3 (review) — a catalog name is what a shared map build is steered by (loop selection by name), so it is not
        // request-writable: a ROUND never changes the name or place of an existing record, and any other source only
        // re-spells it (same letters and digits in every script; case / punctuation / spacing may differ). Every change
        // is audited. Another spelling is remembered as an alias.
        const exRowP: any = sql.exec("SELECT provenance FROM courses WHERE id = ?", ex.id).toArray()[0] || {};
        const exAuth = CourseCatalog.authoritative({ verified: ex.verified, provenance: exRowP.provenance });
        const respell = matchedBy === "key" && source !== "scan-user" && CourseCatalog.nameFull(c.name) === CourseCatalog.nameFull(ex.name);
        const nameKeep = respell ? c.name : ex.name, whereKeep = respell && CourseCatalog.nameFull(c.where) === CourseCatalog.nameFull(ex.where_txt) ? (c.where || "") : (ex.where_txt || c.where || "");
        if (nameKeep !== ex.name) { try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), "course-rename", "cid:" + ex.id, source || "unknown", "system", JSON.stringify({ from: String(ex.name).slice(0, 120), to: String(nameKeep).slice(0, 120) })); } catch { /* audit table shape differs on an old store */ } }
        if (!respell && String(c.name).trim() && c.name !== ex.name) {
          const cur: any = sql.exec("SELECT aliases FROM courses WHERE id = ?", ex.id).toArray()[0]; let al: string[] = []; try { al = JSON.parse(cur?.aliases || "[]"); } catch { /* */ }
          if (!al.includes(c.name)) sql.exec("UPDATE courses SET aliases=? WHERE id=?", JSON.stringify([...al, String(c.name).slice(0, 120)].slice(-20)), ex.id);
        }
        this.writeCoords(ex.id, c.lat, c.lng, inSrc);
        const sameCard = (a: any, b: any) => {
          const sig = (hs: any[]) => (hs || []).map((h: any) => `${h.nine || ""}${h.num}:${h.par}:${h.si}:${Number(h.yards) || 0}`).join("|");
          const tsig = (ts: any[]) => (ts || []).map((t: any) => `${t.name}=${sig(t.holes)}`).sort().join("/");
          return tsig(a) === tsig(b);
        };
        let exTees: any = null; try { exTees = ex.tees ? JSON.parse(ex.tees) : null; } catch { /* */ }
        // P3 — a VERIFIED card is never overwritten automatically: a differing incoming card becomes a
        // reviewable candidate instead.
        if (Number(ex.verified)) {
          if (!sameCard(exTees, c.tees || [])) this.addCandidate(ex.id, { holes: c.holes, tees: c.tees || null, defaultTee: defTee, provenance: { source: source || "unknown", at: Date.now() } });
          return Response.json({ id: ex.id, kept: true, verified: true });
        }
        const yardSum = (hsJson: string, tsJson: string) => {
          let s = 0;
          try { for (const h of JSON.parse(hsJson || "[]")) s += Number(h.yards) || 0; } catch {}
          try { for (const t of (JSON.parse(tsJson || "null") || [])) for (const h of (t.holes || [])) s += Number(h.yards) || 0; } catch {}
          return s;
        };
        const inYards = yardSum(holes, teesJson || "null");
        const exYards = yardSum(ex.holes, ex.tees);
        // A blank/par-only re-scan shouldn't wipe out a richer saved card. Keep the existing
        // holes/tees (which have yardages) and just refresh name/location.
        if (inYards === 0 && exYards > 0) {
          sql.exec("UPDATE courses SET name=?,where_txt=? WHERE id=?", nameKeep, whereKeep, ex.id); // coords via writeCoords (P11-5)
          return Response.json({ id: ex.id, kept: true });
        }
        // PAR9 — scorecard precedence: a refresh (provider re-bank, scan, round on a par-only card) replaces the stored
        // card only when it is at least as trustworthy — never with more holes in doubt, never with lower confidence
        // over a card that has yardage, never from geometry. Otherwise it becomes a reviewable candidate.
        {
          const exRow: any = sql.exec("SELECT provenance, verified FROM courses WHERE id = ?", ex.id).toArray()[0] || {};
          const exTrust = CourseCatalog.trustOf(ex.holes, ex.tees, exRow.provenance, exRow.verified);
          const inTrust = CourseCatalog.trustOf(c.holes, c.tees || null, source, 0);
          const dec = cardPrecedence(exYards > 0 ? { trust: exTrust } : { trust: { ...exTrust, confidence: 0 } }, { trust: inTrust, source });
          if (!dec.replace) {
            if (!sameCard(exTees, c.tees || [])) this.addCandidate(ex.id, { holes: c.holes, tees: c.tees || null, defaultTee: defTee, provenance: { source: source || "unknown", at: Date.now() }, refused: dec.reason });
              this.stampAudit(ex.id);
            return Response.json({ id: ex.id, kept: true, reason: dec.reason });
          }
        }
        sql.exec("UPDATE courses SET name=?,where_txt=?,holes=?,tees=?,default_tee=?,version=COALESCE(version,1)+1,provenance=COALESCE(?,provenance) WHERE id=?", nameKeep, whereKeep, holes, teesJson, defTee, from, ex.id);
        sql.exec("UPDATE courses SET scan_issues=? WHERE id=?", saveIssues, ex.id); // P11-E: the card was replaced
        this.stampAudit(ex.id); // PAR9
        return Response.json({ id: ex.id });
      }
      const id = "c_" + crypto.randomUUID().slice(0, 8);
      sql.exec("INSERT INTO courses (id,key,name,where_txt,lat,lng,holes,tees,default_tee,plays,created,provenance,verified,version) VALUES (?,?,?,?,NULL,NULL,?,?,?,0,?,?,0,1)",
        id, keyFinal, c.name, c.where || "", holes, teesJson, defTee, Date.now(), from);
      this.writeCoords(id, c.lat, c.lng, inSrc);
      if (Object.keys(inExt).length) this.mapExt(id, inExt);
      if (saveIssues) sql.exec("UPDATE courses SET scan_issues=? WHERE id=?", saveIssues, id); // P11-E
      this.stampAudit(id); // PAR9
      return Response.json({ id });
    }

    // ---- P12 §3 — Course Data Admin workspace (platform administration; the Worker requires the admin key) ----
    // The course database: one row per catalog course with its scorecard, location, mapping and verification state.
    // Everything is read from stored columns (the card audit stamp, the map diagnostic), nothing is recomputed or
    // written here.
    if (url.pathname.endsWith("/adminlist")) {
      const rows = sql.exec("SELECT id,name,where_txt,lat,lng,coord_src,holes,tees,provenance,verified,scan_issues,audit,plays,version,archived,ext_ids,CASE WHEN card_draft LIKE '%\"ask\":%' THEN card_draft END AS asked FROM courses WHERE (merged_into IS NULL OR merged_into IN ('~archived','~draft')) ORDER BY lower(name)").toArray() as any[];
      const maps = new Map<string, any[]>();
      let mrows: any[] = [];
      try { mrows = sql.exec("SELECT coordkey, verified, provenance, version, updated, assoc, json_array_length(map, '$.holes') AS n FROM holemaps WHERE coordkey LIKE 'cid:%'").toArray() as any[]; }
      catch { mrows = sql.exec("SELECT coordkey, verified, provenance, version, updated, assoc, NULL AS n FROM holemaps WHERE coordkey LIKE 'cid:%'").toArray() as any[]; }
      for (const m of mrows) { const idn = CourseCatalog.identOf(String(m.coordkey)); if (!idn) continue; let a: any = null; try { a = m.assoc ? JSON.parse(m.assoc) : null; } catch { /* */ }
        (maps.get(idn.cid) || maps.set(idn.cid, []).get(idn.cid)!).push({ layout: idn.layout, verified: !!Number(m.verified), provenance: m.provenance || null, version: Number(m.version) || 1, updated: Number(m.updated) || null, holes: m.n == null ? null : Number(m.n), assoc: a }); }
      const openConf = new Map<string, number>();
      for (const c of sql.exec("SELECT detail FROM course_conflicts WHERE resolved = 0").toArray() as any[]) { try { const d = JSON.parse(c.detail || "{}"); for (const id of [d.id, d.courseId, d.existing, d.other].filter((x: any) => typeof x === "string")) openConf.set(id, (openConf.get(id) || 0) + 1); } catch { /* */ } }
      return Response.json({ ok: true, at: Date.now(), courses: rows.map((r) => CourseCatalog.adminRow(r, maps.get(r.id) || [], openConf.get(r.id) || 0)) });
    }
    // Dashboard counts, from the same rows (so a number on the dashboard always equals the filtered database list).
    // P12R §1 / P12R3 — a golfer's tee / green pin for one hole. It is judged for plausibility (./pinSuggest), bound to
    // the course id + layout + scorecard revision + geometry it was made against, merged with a near-identical open
    // suggestion (one row, a reporter count) and filed within fixed limits. The shared map is not touched: an
    // administrator accepts or dismisses it. `filed:false` = the pin stays on the golfer's device only.
    if (url.pathname.endsWith("/suggesthole") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      if (!b || !b.coordkey || !b.hole || !Number.isFinite(Number(b.holeNum))) return Response.json({ ok: false });
      const key = String(b.coordkey).slice(0, 160), holeNum = Number(b.holeNum);
      const cx = this.suggestCtx(key, Array.isArray(b.at) ? b.at : null);
      const tee = b.hasTee ? b.hole?.tee ?? null : null, green = b.hasGreen ? b.hole?.greenC ?? null : null;
      const chk = pinPlausibility({ tee, green, courseAt: cx.at, mapHoles: cx.holes, holeNum, card: cx.card ? cx.card.find((c) => c.num === holeNum) || null : null });
      if (!chk.ok) return Response.json({ ok: false, reason: chk.reason, measures: chk.m });
      const hole = { ...b.hole, ref: holeNum };
      const src = String(b.src || b.by || "guest").slice(0, 80), guest = !/^acct:/.test(src), now = Date.now();
      const count = (q: string, ...a: any[]) => Number((sql.exec(q, ...a).toArray()[0] as any)?.c) || 0;
      // The binding. A device that pinned against a map it had kept says which one (`seen`); when that is not the map
      // as it stands now the suggestion is stale from the start.
      const sigOk = (v: any) => typeof v === "string" && /^[gc]\d{1,3}-[a-z0-9]{1,12}$/.test(v);
      const seenGeo = sigOk(b.seen?.geoSig) ? String(b.seen.geoSig) : null, seenCard = sigOk(b.seen?.cardRev) ? String(b.seen.cardRev) : null;
      const bind = { cardRev: seenCard || cx.cardRev, geoSig: seenGeo || cx.geoSig, holeSig: seenGeo && seenGeo !== cx.geoSig ? "?" : geoSigOf(cx.holes.filter((h: any) => Number(h?.ref) === holeNum)) };
      const body = JSON.stringify({ hole: b.hole, hasTee: !!b.hasTee, hasGreen: !!b.hasGreen, teeConf: Number(b.teeConf) || 0.7, greenConf: Number(b.greenConf) || 0.7, courseName: b.courseName ? String(b.courseName).slice(0, 120) : null, at: cx.idn ? null : cx.at });
      const open = sql.exec("SELECT id, body, src, srcs, n FROM mapsuggest WHERE key=? AND hole=? AND status='open' ORDER BY id", key, holeNum).toArray() as any[];
      const ends = (r: any) => { let o: any = {}; try { o = JSON.parse(r.body); } catch { /* */ } return { tee: o.hasTee ? o.hole?.tee : null, green: o.hasGreen ? o.hole?.greenC : null }; };
      const srcsOf = (r: any): string[] => { try { const v = JSON.parse(r.srcs || "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
      const own = open.find((r) => String(r.src) === src && (Number(r.n) || 1) <= 1) || null; // this reporter's own earlier pin for the hole
      const dup = open.find((r) => samePin(ends(r), { tee, green })) || null;
      if (dup) {
        const ss = srcsOf(dup); const seen = ss.includes(src) || String(dup.src) === src;
        if (!seen) sql.exec("UPDATE mapsuggest SET n=?, srcs=?, last_at=? WHERE id=?", (Number(dup.n) || 1) + 1, JSON.stringify([...ss, src].slice(-PIN_CAPS.SRCS_PER_ROW)), now, dup.id);
        else sql.exec("UPDATE mapsuggest SET last_at=? WHERE id=?", now, dup.id);
        if (own && own.id !== dup.id) sql.exec("DELETE FROM mapsuggest WHERE id=?", own.id); // they moved their pin onto the shared one
        return Response.json({ ok: true, pending: true, filed: true, merged: true, id: dup.id, count: (Number(dup.n) || 1) + (seen ? 0 : 1), flags: chk.flags, hole });
      }
      if (own) { // one open suggestion per reporter per hole: a moved pin replaces the earlier one
        sql.exec("UPDATE mapsuggest SET body=?, at=?, last_at=?, card_rev=?, geo_sig=?, hole_sig=?, flags=? WHERE id=?", body, now, now, bind.cardRev, bind.geoSig, bind.holeSig, JSON.stringify(chk.flags), own.id);
        return Response.json({ ok: true, pending: true, filed: true, replaced: true, id: own.id, count: 1, flags: chk.flags, hole });
      }
      const full = open.length >= PIN_CAPS.HOLE_OPEN || count("SELECT COUNT(*) AS c FROM mapsuggest WHERE key=? AND status='open'", key) >= PIN_CAPS.KEY_OPEN ? "course-queue-full"
        : count("SELECT COUNT(*) AS c FROM mapsuggest WHERE status='open'") >= PIN_CAPS.GLOBAL_OPEN ? "queue-full"
        : count("SELECT COUNT(*) AS c FROM mapsuggest WHERE src=? AND status='open'", src) >= (guest ? PIN_CAPS.SRC_OPEN_GUEST : PIN_CAPS.SRC_OPEN_ACCOUNT) ? "too-many-open" : null;
      if (full) return Response.json({ ok: true, pending: false, filed: false, reason: full, hole });
      sql.exec("INSERT INTO mapsuggest (key,hole,body,by_txt,at,status,src,srcs,n,last_at,cid,layout,card_rev,geo_sig,hole_sig,flags) VALUES (?,?,?,?,?,'open',?,?,1,?,?,?,?,?,?,?)", key, holeNum, body,
        String(b.by || "guest").slice(0, 80), now, src, JSON.stringify([src]), now, cx.idn ? cx.idn.cid : null, cx.idn ? cx.idn.layout : null, bind.cardRev, bind.geoSig, bind.holeSig, JSON.stringify(chk.flags));
      const id = Number((sql.exec("SELECT last_insert_rowid() AS id").toArray()[0] as any).id);
      // Bounded history: decided rows are trimmed (oldest first); open rows are only ever refused above, never pushed out.
      sql.exec("DELETE FROM mapsuggest WHERE key=? AND status<>'open' AND id NOT IN (SELECT id FROM mapsuggest WHERE key=? AND status<>'open' ORDER BY id DESC LIMIT ?)", key, key, PIN_CAPS.KEY_ROWS - PIN_CAPS.KEY_OPEN);
      sql.exec("DELETE FROM mapsuggest WHERE status<>'open' AND id NOT IN (SELECT id FROM mapsuggest WHERE status<>'open' ORDER BY id DESC LIMIT ?)", PIN_CAPS.GLOBAL_DECIDED);
      return Response.json({ ok: true, pending: true, filed: true, id, count: 1, flags: chk.flags, hole });
    }
    // The review queue. Each row carries what the administrator needs to judge it without opening anything else: the
    // suggested ends, the hole as mapped now, its neighbours, the scorecard row, distance deltas, whether the
    // scorecard or the hole's geometry changed since it was made (stale), and the workspace link for that hole.
    if (url.pathname.endsWith("/suggestions") && request.method === "GET") {
      const key = url.searchParams.get("key"), cid = url.searchParams.get("cid");
      // GAP1(d) — decided pins of one course (newest first): what each was made against and what the scorecard and map
      // were when the decision was taken. Internal read (no golfer route); the open queue below is unchanged.
      if (url.searchParams.get("status") === "decided" && cid) {
        const dr = sql.exec("SELECT id,hole,layout,status,decided_by,decided_at,reason,card_rev,geo_sig,decided_card_rev,decided_geo_sig FROM mapsuggest WHERE cid=? AND status IN ('accepted','dismissed') ORDER BY decided_at DESC, id DESC LIMIT 200", this.resolveId(cid)).toArray() as any[];
        return Response.json({ ok: true, decided: dr.map((r) => ({ id: Number(r.id), hole: Number(r.hole), layout: r.layout || null, status: r.status, by: r.decided_by || "", at: Number(r.decided_at) || null, reason: r.reason || "",
          madeAgainst: { cardRev: r.card_rev || null, geoSig: r.geo_sig || null }, decidedAgainst: r.decided_card_rev == null && r.decided_geo_sig == null ? null : { cardRev: r.decided_card_rev || null, geoSig: r.decided_geo_sig || null } })) });
      }
      const cols = "id,key,hole,body,by_txt,at,status,n,last_at,card_rev,geo_sig,hole_sig,flags";
      const rows = (key ? sql.exec(`SELECT ${cols} FROM mapsuggest WHERE key=? AND status='open' ORDER BY id DESC LIMIT 200`, key) : cid ? sql.exec(`SELECT ${cols} FROM mapsuggest WHERE cid=? AND status='open' ORDER BY id DESC LIMIT 200`, this.resolveId(cid)) : sql.exec(`SELECT ${cols} FROM mapsuggest WHERE status='open' ORDER BY id DESC LIMIT 200`)).toArray() as any[];
      const ctx = new Map<string, ReturnType<CourseCatalog["suggestCtx"]>>();
      return Response.json({ ok: true, total: Number((sql.exec("SELECT COUNT(*) AS c FROM mapsuggest WHERE status='open'").toArray()[0] as any).c) || 0, suggestions: rows.map((r) => this.suggestView(r, ctx)) });
    }
    // Accept applies the pin through the same endpoint-aware merge an administrator's own edit uses (a verified
    // endpoint is never downgraded); only an id-keyed map (a catalog course) can receive it. A suggestion whose
    // scorecard or hole geometry changed since it was made is refused (409 stale-suggestion) unless the administrator
    // re-reviewed it against the CURRENT state: `acceptStale` plus the current cardRev and geoSig. Both decisions need
    // a reason and are audited; an accept also writes a map revision (restorable).
    if (url.pathname.endsWith("/suggestion") && request.method === "POST") {
      const b = await request.json<any>().catch(() => null);
      const row: any = b && Number.isInteger(Number(b.id)) ? sql.exec("SELECT * FROM mapsuggest WHERE id=?", Number(b.id)).toArray()[0] : null;
      if (!row || row.status !== "open") return Response.json({ ok: false, error: "not-open" }, { status: 404 });
      const by = String(b.by || "admin").slice(0, 80), reason = CourseCatalog.note(b.reason, b.action === "accept" ? "Golfer pin accepted" : "Golfer pin dismissed", 300);
      if (b.action !== "accept" && b.action !== "dismiss") return Response.json({ ok: false, error: "bad-action" }, { status: 400 });
      const key = String(row.key); const reporters = Number(row.n) || 1;
      let decidedAgainst: { cardRev: string | null; geoSig: string | null } = { cardRev: null, geoSig: null };
      try { const cx0 = this.suggestCtx(key, null); decidedAgainst = { cardRev: cx0.cardRev || null, geoSig: cx0.geoSig || null }; } catch { /* not recorded */ }
      let detail: any = { id: row.id, hole: row.hole, from: row.by_txt, reporters, reason, evidence: `golfer pin #${row.id}, hole ${row.hole}, reported by ${reporters} golfer${reporters === 1 ? "" : "s"}` };
      if (b.action === "accept") {
        if (!isIdKey(key)) return Response.json({ ok: false, error: "not-a-catalog-course" }, { status: 422 });
        const v = this.suggestView(row, new Map());
        if (v.stale) {
          const reviewed = b.acceptStale === true && String(b.cardRev ?? "") === String(v.now.cardRev ?? "") && String(b.geoSig ?? "") === String(v.now.geoSig ?? "");
          if (!reviewed) { try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), "suggestion-accept.refused", key, "golfer", by, JSON.stringify({ id: row.id, hole: row.hole, error: "stale-suggestion", why: v.staleWhy, reason: `Refused: ${v.staleWhy.map((w: string) => (w === "unbound" ? "the pin was filed by an earlier version that did not record what it was made against" : `the ${w} changed since the pin was made`)).join(" and ")}`, evidence: `golfer pin #${row.id}, hole ${row.hole}` })); } catch { /* */ }
            return Response.json({ ok: false, error: "stale-suggestion", staleWhy: v.staleWhy, bound: v.bound, now: v.now }, { status: 409 }); }
        }
        // P12R3 (review) — a VERIFIED map changes only with the administrator's own evidence, as every other edit of it does.
        const accEvidence = String(b.evidence || "").trim().slice(0, 300);
        let body: any = {}; try { body = JSON.parse(row.body); } catch { /* */ }
        try { this.revBaseline(key); } catch { /* history only */ }
        const r: any = await (await this.route(new Request("https://do/savehole", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ coordkey: row.key, holeNum: row.hole, hole: body.hole, hasTee: body.hasTee, hasGreen: body.hasGreen, teeConf: body.teeConf, greenConf: body.greenConf, provenance: "crowd", courseName: body.courseName || "crowd", geoOverride: b.geoOverride }) }))).json();
        // P12R3 (acceptance) — accepting is the administrator's write: a pin far from the course's location needs their override.
        if (r && r.error === "far-from-course") { try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), "suggestion-accept.refused", key, "golfer", by, JSON.stringify({ id: row.id, hole: row.hole, error: "far-from-course", far: r.far, reason: "Refused: the pin is far from the course's stored location and no override reason was given" })); } catch { /* */ }
          return Response.json({ ok: false, error: "far-from-course", far: r.far, message: r.message }, { status: 409 }); }
        if (!r || !r.ok) return Response.json({ ok: false, error: "apply-failed" }, { status: 409 });
        if (r.far) detail = { ...detail, far: r.far };
        try { this.revSnap(key, { by, op: "suggestion-accept", reason, evidence: `${accEvidence ? accEvidence + "; " : ""}golfer pin #${row.id}, hole ${row.hole}${v.stale ? " (re-reviewed against the current map: " + v.staleWhy.map((w: string) => (w === "unbound" ? "filed by an earlier version" : w + " changed")).join(", ") + ")" : ""}` }); } catch { /* history only */ }
        detail = { ...detail, evidence: `${detail.evidence}; made against scorecard ${v.bound.cardRev || "?"} / geometry ${v.bound.geoSig || "none"}${v.stale ? `, re-reviewed against ${v.now.cardRev || "?"} / ${v.now.geoSig || "none"}` : ""}`, stale: v.stale ? v.staleWhy : undefined, flags: v.flags.length ? v.flags : undefined, madeAgainst: v.bound, appliedTo: v.now };
      }
      // GAP1(d) — the decision records what the scorecard and the map were when it was TAKEN (before an accepted pin
      // changed the map), next to what the pin was made against (card_rev / geo_sig, written when it was filed).
      const dv = decidedAgainst;
      if (b.action === "dismiss") detail = { ...detail, madeAgainst: { cardRev: row.card_rev || null, geoSig: row.geo_sig || null }, decidedAgainst: dv };
      sql.exec("UPDATE mapsuggest SET status=?, decided_by=?, decided_at=?, reason=?, decided_card_rev=?, decided_geo_sig=? WHERE id=?", b.action === "accept" ? "accepted" : "dismissed", by, Date.now(), reason, dv.cardRev, dv.geoSig, row.id);
      sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), b.action === "accept" ? "suggestion-accept" : "suggestion-dismiss", key, "golfer", by, JSON.stringify(detail));
      return Response.json({ ok: true, status: b.action === "accept" ? "accepted" : "dismissed" });
    }
    if (url.pathname.endsWith("/admindash")) {
      const list: any = await (await this.route(new Request("https://do/adminlist"))).json();
      const all: any[] = (list.courses || []), cs = all.filter((c) => !c.draft), live = cs.filter((c) => !c.archived);
      const n = (f: (c: any) => boolean) => live.filter(f).length;
      const dayStr = (back: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - back); return d.toISOString().slice(0, 10); };
      const sum = (type: string, from: string) => Number((sql.exec("SELECT SUM(n) AS s FROM metrics WHERE type=? AND day>=?", type, from).toArray()[0] as any).s) || 0;
      const since = dayStr(6);
      // Course search: each time a card service did not answer, by service and by the status it gave (0 = could not be reached).
      const search = (sql.exec("SELECT type, SUM(n) AS s, MAX(day) AS d FROM metrics WHERE type LIKE 'srch~_%' ESCAPE '~' AND day >= ? GROUP BY type", since).toArray() as any[]).map((r) => { const [, src, st] = String(r.type).split("_"); return { service: src === "gc" ? "GolfCore" : "GolfCourseAPI", status: Number(st) || 0, n: Number(r.s) || 0, last: String(r.d) }; });
      const prov = { search, ok: sum("map_ok", since), none: sum("map_none", since), unavailable: sum("map_unavail", since), withheld: sum("map_withheld", since) };
      const merges = Number((sql.exec("SELECT COUNT(*) AS c FROM course_merge WHERE COALESCE(undone,0)=0").toArray()[0] as any).c) || 0;
      const conflicts = Number((sql.exec("SELECT COUNT(*) AS c FROM course_conflicts WHERE resolved = 0").toArray()[0] as any).c) || 0;
      const lastEdit: any = sql.exec("SELECT MAX(at) AS t FROM mapaudit").toArray()[0];
      return Response.json({ ok: true, at: Date.now(), counts: {
        courses: live.length, drafts: all.length - cs.length, archived: cs.length - live.length, issues: openIssues(sql), // P16
        cardComplete: n((c) => c.card.level === "complete" || c.card.level === "verified"), cardVerified: n((c) => c.card.level === "verified"), cardUsable: n((c) => c.card.level === "usable"), cardAttention: n((c) => c.card.level === "attention"), cardReview: n((c) => c.card.status === "review"), cardIncomplete: n((c) => c.card.status === "incomplete"),
        located: n((c) => c.located), noLocation: n((c) => !c.located),
        mapComplete: n((c) => c.map.status === "complete" || c.map.status === "verified"), mapVerified: n((c) => c.map.status === "verified"), mapPartial: n((c) => c.map.status === "partial"),
        mapMissing: n((c) => c.map.status === "none"), mapMismatch: n((c) => c.map.assoc === "mismatch"), mapReview: n((c) => c.map.assoc === "review"), mapUnchecked: n((c) => c.map.status !== "none" && !c.map.assoc),
        needsReview: n((c) => c.review.length > 0), conflicts, merges,
        suggestions: Number((sql.exec("SELECT COUNT(*) AS c FROM mapsuggest WHERE status='open'").toArray()[0] as any).c) || 0,
        rounds7: sum("round", since), rounds30: sum("round", dayStr(29)), scans30: sum("scan", dayStr(29)) },
        provider: { days: 7, ...prov, total: prov.ok + prov.none + prov.unavailable + prov.withheld },
        lastMapEdit: Number(lastEdit?.t) || null });
    }
    // The reusable geometry QA pipeline: (re)compute the association diagnostic for a bounded batch of id-keyed maps.
    // It writes the diagnostic column only; no geometry, scorecard or verification state is ever changed here.
    if (url.pathname.endsWith("/geoqa") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const after = String(b?.after || ""), limit = Math.max(1, Math.min(25, Number(b?.limit) || 10));
      const keys = (sql.exec("SELECT coordkey FROM holemaps WHERE coordkey LIKE 'cid:%' AND coordkey > ? ORDER BY coordkey LIMIT ?", after, limit).toArray() as any[]).map((r) => String(r.coordkey));
      const out = keys.map((k) => ({ key: k, ...(this.stampMapAssoc(k) || {}) }));
      const total = Number((sql.exec("SELECT COUNT(*) AS c FROM holemaps WHERE coordkey LIKE 'cid:%'").toArray()[0] as any).c) || 0;
      return Response.json({ ok: true, checked: out, next: keys.length === limit ? keys[keys.length - 1] : null, total });
    }
    // Archive / restore: a recoverable removal from golfer search. Nothing is deleted; reason required; audited.
    // An administrator starts a course: a draft no golfer list holds. One record per course: a mapped course GS2 already has, or one of the same name on
    // the same ground, is answered with that record instead of a second one.
    if (url.pathname.endsWith("/draftcourse") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({})), name = String(b?.name || "").replace(/\s+/g, " ").trim().slice(0, 120), where = String(b?.where || "").replace(/\s+/g, " ").trim().slice(0, 80), at = validLatLng(b?.lat, b?.lng), ext = CourseCatalog.extOf(b?.ext), by = String(b?.by || "admin").slice(0, 60);
      if (name.length < 2) return Response.json({ ok: false, error: "name-required" }, { status: 400 });
      for (const [pv, pid] of Object.entries(ext)) { const m: any = sql.exec("SELECT course_id FROM course_ext WHERE provider=? AND ext_id=?", pv, pid).toArray()[0]; if (m) return Response.json({ ok: true, id: this.resolveId(m.course_id), existing: true }); }
      const low = CourseCatalog.nameFull(name), rows = sql.exec("SELECT id,name,where_txt,lat,lng FROM courses WHERE (merged_into IS NULL OR merged_into IN ('~archived','~draft')) AND COALESCE(sandbox,0)=0").toArray() as any[];
      const same = rows.filter((r) => CourseCatalog.nameFull(r.name) === low && (at && r.lat != null ? (kmApart({ lat: r.lat, lng: r.lng }, at) ?? 99) < 3 : CourseCatalog.nameFull(r.where_txt) === CourseCatalog.nameFull(where)));
      if (same.length) return Response.json({ ok: true, id: same[0].id, existing: true });
      const id = "c_" + crypto.randomUUID().slice(0, 8), key = `${(name + "|" + where).toLowerCase().replace(/[^a-z0-9]/g, "")}~${id.slice(2)}`, holes = Array.isArray(b?.holes) ? b.holes : [];
      sql.exec("INSERT INTO courses (id,key,name,where_txt,lat,lng,holes,tees,default_tee,plays,created,provenance,verified,version,archived,merged_into) VALUES (?,?,?,?,NULL,NULL,?,NULL,NULL,0,?,?,0,1,2,'~draft')", id, key, name, where, JSON.stringify(holes), Date.now(), holes.length ? "osm" : "admin");
      if (at) this.writeCoords(id, at.lat, at.lng, Object.keys(ext).length ? "geometry" : "admin"); if (Object.keys(ext).length) this.mapExt(id, ext); if (holes.length) this.stampAudit(id);
      try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), "course-start", `cid:${id}`, "admin", by, JSON.stringify({ reason: "Course started", ...(typeof b?.pkg === "string" ? { pkg: b.pkg.slice(0, 80) } : {}) })); } catch { /* */ }
      return Response.json({ ok: true, id, draft: true });
    }
    // Publish: golfers find the course from now on. It needs a name, a place and a scorecard that can be played; everything else is said, not demanded.
    if (url.pathname.endsWith("/publishcourse") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({})), r: any = sql.exec("SELECT id,name,where_txt,lat,lng,holes,tees,verified,archived FROM courses WHERE id = ?", String(b?.id || "")).toArray()[0];
      if (!r) return Response.json({ ok: false, error: "not-found" }, { status: 404 }); if (Number(r.archived) !== 2) return Response.json({ ok: true, already: true });
      const pj = (s: any) => { try { return s ? JSON.parse(s) : []; } catch { return []; } }, lvl = cardLevel({ holes: pj(r.holes), tees: pj(r.tees), verified: !!Number(r.verified) }), need: string[] = [...(r.lat == null ? ["location"] : []), ...(lvl.level === "attention" ? ["scorecard"] : [])];
      if (need.length) return Response.json({ ok: false, error: "not-ready", need, missing: lvl.missing }, { status: 409 });
      const low = CourseCatalog.nameFull(r.name), twin = (sql.exec("SELECT id,name,where_txt,lat,lng FROM courses WHERE id != ? AND merged_into IS NULL AND COALESCE(archived,0)=0 AND COALESCE(sandbox,0)=0 AND lat IS NOT NULL", r.id).toArray() as any[]).find((x) => CourseCatalog.nameFull(x.name) === low && (kmApart({ lat: x.lat, lng: x.lng }, { lat: r.lat, lng: r.lng }) ?? 99) < 3);
      if (twin) return Response.json({ ok: false, error: "duplicate", id: twin.id, name: twin.name, where: twin.where_txt }, { status: 409 });
      this.goLive(r.id, String(b?.by || "admin").slice(0, 60), "Course published"); return Response.json({ ok: true, published: true });
    }
    // The unfinished scorecard: kept as typed, whatever is still missing, and shown to administrators only. Saving the card itself removes it.
    if (url.pathname.endsWith("/carddraft") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({})), id = String(b?.id || ""), word = b?.org ? await staffWord(this.env, String(b.org), String(b.by || "")) : null; // (as in correctcard: asked first, then nothing awaited up to the write)
      const no = b?.org ? mayNot(sql, (x) => this.resolveId(x), id, word, String(b.org)) : null; if (no) return Response.json({ ok: false, error: no }, { status: no === "not-found" ? 404 : no === "forbidden" ? 403 : 409 });
      const r: any = sql.exec("SELECT version FROM courses WHERE id = ?", id).toArray()[0]; if (!r) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      if (b.org) { let have: any = null; try { have = JSON.parse(String(sql.exec("SELECT card_draft FROM courses WHERE id = ?", id).toArray()[0]?.card_draft || "null")); } catch { /* unreadable: nobody's */ } if (have && have.by !== b.by) return Response.json({ ok: false, error: "draft-in-use" }, { status: 409 }); }
      if (b.op === "discard") { sql.exec("UPDATE courses SET card_draft = NULL WHERE id = ?", id); return Response.json({ ok: true }); }
      const c = b?.card, holes = Array.isArray(c?.holes) ? c.holes : null, tees = Array.isArray(c?.tees) ? c.tees : [], txt = holes && holes.length <= 36 && tees.length <= 16 ? JSON.stringify({ holes, tees, defaultTee: typeof c.defaultTee === "string" ? c.defaultTee.slice(0, 40) : null, ...(typeof c.from === "string" ? { from: c.from.slice(0, 200) } : {}), ...(asked(c.ask).length ? { ask: asked(c.ask) } : {}), baseVersion: Number(b.baseVersion) || 0, at: Date.now(), by: String(b.by || "admin").slice(0, 160) }) : "";
      if (!txt || txt.length > 120000) return Response.json({ ok: false, error: "bad-card" }, { status: 400 });
      sql.exec("UPDATE courses SET card_draft = ? WHERE id = ?", txt, id); return Response.json({ ok: true, at: Date.now() });
    }

    // Prepared courses. `preview` says what each would do to GS2 now, and names that answer (`mark`). `add` writes ONE course, through the same audited steps
    // an administrator uses by hand (start, scorecard with its source, publish), and only what was shown: it decides again, and where the record, its
    // numbers or the prepared card are no longer what the mark names, nothing is written and the new answer comes back. `undo` takes back what `add` did
    // and nothing else. A map is never written or removed here, and rounds already played keep the card they were played on.
    // Prepared course data an administrator added (./preparedData.ts). Not a course: nothing here reaches a golfer until it is previewed and published.
    if (url.pathname.endsWith("/prepared")) {
      if (request.method === "POST") { const b = await request.json<any>().catch(() => ({})), at = Date.now(), by = String(b.by || "admin").slice(0, 60);
        this.ctx.storage.transactionSync(() => { for (const r of b.rows as any[]) sql.exec("INSERT INTO prepared (kind, id, state, body, by_txt, at) VALUES (?,?,?,?,?,?) ON CONFLICT(kind, id) DO UPDATE SET state=excluded.state, body=excluded.body, by_txt=excluded.by_txt, at=excluded.at", r.kind, r.id, b.state, JSON.stringify(r.row), by, at); });
        return Response.json({ ok: true, added: b.rows.length }); }
      return Response.json({ rows: (sql.exec("SELECT id, body FROM prepared WHERE kind = ? AND state = ? ORDER BY rowid", url.searchParams.get("kind") || "", url.searchParams.get("state") || "").toArray() as any[]).map((r) => ({ id: r.id, row: JSON.parse(r.body) })) });
    }
    if (url.pathname.endsWith("/coursepackage") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({})), op = String(b?.op || "preview"), by = String(b?.by || "admin").slice(0, 60), sent: any[] = Array.isArray(b?.courses) ? b.courses : []; if (sent.length > 1000) return Response.json({ ok: false, error: "too-many" }, { status: 413 }); // a whole state at once; more than that is refused, never cut
      const list: ClubCard[] = sent.flatMap((c: any) => { try { return c && typeof c.id === "string" && Array.isArray(c.layouts) ? clubCourses(c).filter((x) => !!clubCard(x).card.holes.length) : []; } catch { return []; } });
      const pj = (t: any, d: any) => { try { return t ? JSON.parse(t) ?? d : d; } catch { return d; } }, post = async (p: string, x: any): Promise<any> => (await this.fetch(new Request(`https://do/${p}`, { method: "POST", body: JSON.stringify({ ...x, by }) }))).json();
      const maps = new Map<string, number>(); for (const m of sql.exec("SELECT coordkey FROM holemaps WHERE coordkey LIKE 'cid:%'").toArray() as any[]) { const c = CourseCatalog.identOf(String(m.coordkey))?.cid; if (c) maps.set(c, (maps.get(c) || 0) + 1); }
      const read = (): HaveCourse[] => { const ids = new Map<string, Set<string>>(), put = (id: string, v: string) => (ids.get(id) || ids.set(id, new Set()).get(id)!).add(v);
        for (const e of sql.exec("SELECT provider, ext_id, course_id FROM course_ext").toArray() as any[]) put(this.resolveId(String(e.course_id)), `${e.provider}:${e.ext_id}`); // (a number of a merged record leads to the record it was merged into)
        for (const e of sql.exec("SELECT id, corrlog FROM courses WHERE corrlog LIKE '%\"pkg:%'").toArray() as any[]) for (const x of pj(e.corrlog, []) as any[]) { const k = String(x?.opId || "").split(":"); if (k[0] === "pkg" && k.length > 3) put(this.resolveId(String(e.id)), k.slice(0, -2).join(":")); }
        return (sql.exec("SELECT id,name,where_txt,lat,lng,holes,tees,default_tee,verified,provenance,archived,version,plays,ext_ids,card_unit,card_draft FROM courses WHERE (merged_into IS NULL OR merged_into IN ('~archived','~draft')) AND COALESCE(sandbox,0)=0").toArray() as any[]).map((r) => { for (const [k, v] of Object.entries(CourseCatalog.extOf(r.ext_ids))) put(r.id, `${k}:${v}`); const d = pj(r.card_draft, null);
          return { id: r.id, name: r.name, where: r.where_txt || "", lat: r.lat ?? null, lng: r.lng ?? null, holes: pj(r.holes, []), tees: pj(r.tees, []), defaultTee: r.default_tee || null, unit: declaredUnit({ unit: r.card_unit }), verified: !!Number(r.verified), provenance: r.provenance || null, archived: Number(r.archived) === 1, draft: Number(r.archived) === 2, version: Number(r.version) || 1, plays: 0, maps: maps.get(r.id) || 0, ids: [...(ids.get(r.id) || [])].sort(), unfinished: d ? { by: String(d.by || ""), at: Number(d.at) || 0, ...(d.from ? { from: String(d.from) } : {}) } : null }; }); };
      const logOf = (id: string, key: string) => { const r: any = sql.exec("SELECT corrlog FROM courses WHERE id = ?", id).toArray()[0], l = pj(r?.corrlog, []); return Array.isArray(l) ? [...l].reverse().find((e: any) => String(e?.opId || "").startsWith(`pkg:${key}:`)) || null : null; };
      const startedBy = (id: string, key: string) => (sql.exec("SELECT detail FROM mapaudit WHERE op='course-start' AND key=?", `cid:${id}`).toArray() as any[]).some((r) => pj(r.detail, {})?.pkg === key), saidOf = (k: string): string | null => { const v = b?.same && typeof b.same === "object" ? b.same[k] : null; return typeof v === "string" ? v : null; };
      const show = (c: ClubCard, have: HaveCourse[]) => { const { card, version: _v, ...p } = planCourse(c, have, saidOf(clubKey(c))), e = p.id ? logOf(p.id, p.key) : null, me = p.id ? have.find((x) => x.id === p.id) : null; return { ...p, holes: card.holes.length, tees: card.tees.length, ...(me ? { draft: me.draft } : {}), ...(e && me && !me.archived && me.version === Number(e.fromVersion) + 1 ? { undo: true } : {}) }; };
      // Two identities that disagree are a person's to settle: on the reconciliation list once, however often this is looked at, and settled there or by the answer given here.
      const refer = (p: any) => { const l = p.act === "clash" ? p.records : p.why === "other-id" ? [p.near] : null; if (!l) return; const d = JSON.stringify({ id: l[0].id, ...(l[1] ? { other: l[1].id } : {}), course: p.name, key: p.key, say: p.say }); if (!sql.exec("SELECT 1 FROM course_conflicts WHERE kind='prepared-course' AND detail=?", d).toArray().length) sql.exec("INSERT INTO course_conflicts (at, kind, detail) VALUES (?,?,?)", Date.now(), "prepared-course", d); };
      if (op === "preview") { const have = read(), rows = list.map((c) => show(c, have)); rows.forEach(refer); return Response.json({ ok: true, at: Date.now(), rows }); }
      const c = list.find((x) => clubKey(x) === String(b?.key || "")); if (!c) return Response.json({ ok: false, outcome: "failed", error: "not-found" }, { status: 404 });
      const key = clubKey(c), p = planCourse(c, read(), saidOf(key)), answer = (outcome: string, more: any = {}, status = 200) => Response.json({ ok: status === 200, outcome, row: show(c, read()), ...more }, { status });
      if (op === "undo") { const e = p.id ? logOf(p.id, key) : null, me = p.id ? read().find((x) => x.id === p.id) : null; if (!e || !me || me.archived) return answer("failed", { error: "nothing-to-undo" }, 409); if (me.version !== Number(e.fromVersion) + 1) return answer("held", { error: "changed-since" }, 409);
        const r = startedBy(me.id, key) ? await post("archive", { id: me.id, reason: "Prepared course taken back" }) : await post("correctcard", { id: me.id, baseVersion: me.version, revertTo: Number(e.fromVersion), asStored: true, reason: "Prepared scorecard taken back" }); return r?.ok ? answer("undone", { undone: true }) : answer("failed", { error: r?.error || "failed" }, 409); }
      if (op !== "add") return Response.json({ ok: false, outcome: "failed", error: "bad-op" }, { status: 400 });
      refer(p);
      const was = p.id ? read().find((x) => x.id === p.id) : null; if (p.act === "done" && !was?.draft) return answer("unchanged", { error: "done" });
      if (!b?.mark) return answer("held", { error: "preview-required" }, 409); if (b.mark !== p.mark) return answer("held", { error: "preview-changed" }, 409);
      const agreed = ["add", "card", "done", "check"].includes(p.act) || (p.act === "differs" && b?.use === true) || (p.act === "look" && p.why === "near" && b?.another === String(p.near?.id)); if (!agreed) return answer("held", { error: p.act }, 409);
      let id = p.id || ""; if (!id) { const r = await post("draftcourse", { name: c.name, where: [c.town, c.state].filter(Boolean).join(", "), lat: c.lat, lng: c.lng, ext: { ...(c.course ? {} : { osm: c.id }), ...(c.listing ? { gca: c.listing } : {}) }, pkg: key }); if (!r?.ok) return answer("failed", { error: r?.error || "failed" }, 409); if (r.existing) return answer("held", { error: "duplicate", id: r.id }, 409); id = r.id; } // (a record that is there after all is never written to unseen)
      // read by software alone: it waits as an unfinished scorecard. Nothing a golfer sees is written, whatever the reader was certain of
      if (c.by === "reader") { const r = await post("carddraft", { id, op: "save", baseVersion: p.version || 1, card: { ...p.card, from: c.url, ask: c.ask } }); return r?.ok ? answer("drafted", { id, waits: "Compare it with the club's card." }) : answer("failed", { id, error: r?.error || "failed" }, 409); }
      if (p.act !== "done") { const v = p.version || 1, src = `Scorecard published by the club: ${c.url}`.slice(0, 240); const r = await post("correctcard", { id, baseVersion: v, ...(was ? { expect: CourseCatalog.cardSeal(was) } : {}), replace: p.card, ...(was?.unit === "m" ? { unit: "yd" } : {}), opId: `pkg:${key}:${mark(p.card)}:${v}`, reason: p.act === "differs" ? "Prepared scorecard put in place of another" : was ? "Missing values filled from the prepared scorecard" : "Prepared scorecard added", evidence: `${src}${c.dated ? ` (card of ${c.dated})` : ""}` }); if (!r?.ok) return answer(["version-conflict", "card-changed"].includes(r?.error) ? "held" : "failed", { id, error: r?.error || "failed" }, 409); }
      if (saidOf(key) === id) for (const k of sql.exec("SELECT id, detail FROM course_conflicts WHERE kind='prepared-course' AND resolved=0").toArray() as any[]) if (pj(k.detail, {}).key === key) sql.exec("UPDATE course_conflicts SET resolved=1, resolution=? WHERE id=?", JSON.stringify({ note: "Said to be the same course", by, at: Date.now() }), k.id);
      if (was && !was.draft) return answer("updated", { id }); const live = await post("publishcourse", { id }); if (live?.ok) return answer("published", { id });
      return answer(p.act === "done" ? "unchanged" : "drafted", { id, waits: (live?.missing || [])[0] || live?.error || "" });
    }
    if (url.pathname.endsWith("/archive") && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const id = String(b?.id || ""), on = b?.restore ? 0 : 1, reason = CourseCatalog.note(b?.reason, on ? "Archived" : "Restored");
      const r: any = sql.exec("SELECT id, archived, merged_into, archive_note FROM courses WHERE id = ?", id).toArray()[0];
      if (!r || (r.merged_into && !String(r.merged_into).startsWith("~")) || r.merged_into === "~sandbox") return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      if (Number(r.archived) === 2 && !on) return Response.json({ ok: false, error: "draft", message: "This course has not been published yet." }, { status: 409 });
      // a course that was never published comes back as the draft it was
      let was: any = null; try { was = JSON.parse(r.archive_note || "null"); } catch { /* */ } const draft = on ? Number(r.archived) === 2 : !!was?.draft;
      sql.exec("UPDATE courses SET archived = ?, archive_note = ?, merged_into = ? WHERE id = ?", on ? 1 : draft ? 2 : 0, JSON.stringify({ reason, by: String(b.by || "admin").slice(0, 60), at: Date.now(), ...(on && draft ? { draft: true } : {}) }), on ? "~archived" : draft ? "~draft" : null, id);
      try { sql.exec("INSERT INTO mapaudit (at,op,key,source,by_txt,detail) VALUES (?,?,?,?,?,?)", Date.now(), on ? "course-archive" : "course-restore", `cid:${id}`, "admin", String(b.by || "admin").slice(0, 60), JSON.stringify({ reason })); } catch { /* */ }
      return Response.json({ ok: true, archived: !!on });
    }
    // Activity: the append-only admin audit trail (map edits, verifications, assignments, archives), newest first.
    if (url.pathname.endsWith("/adminactivity")) {
      const key = url.searchParams.get("key");
      const rows = (key ? sql.exec("SELECT at,op,key,by_txt,detail FROM mapaudit WHERE key = ? OR key LIKE ? ORDER BY at DESC LIMIT 100", key, key + "/%") : sql.exec("SELECT at,op,key,by_txt,detail FROM mapaudit ORDER BY at DESC LIMIT 150")).toArray() as any[];
      const names = new Map<string, string>();
      const out = rows.map((r) => { const idn = CourseCatalog.identOf(String(r.key)); let name = "";
        if (idn) { if (!names.has(idn.cid)) { const c: any = sql.exec("SELECT name FROM courses WHERE id = ?", idn.cid).toArray()[0]; names.set(idn.cid, c ? String(c.name) : ""); } name = names.get(idn.cid) || ""; }
        let d: any = null; try { d = JSON.parse(r.detail); } catch { d = { reason: String(r.detail || "") }; }
        let byName = ""; if (String(r.by_txt || "").startsWith("acct:")) { try { byName = String((sql.exec("SELECT label FROM platform_admins WHERE account = ?", String(r.by_txt).slice(5)).toArray()[0] as any)?.label || ""); } catch { /* no administrators recorded yet */ } } // P12R3
        return { at: Number(r.at), op: r.op, courseId: idn?.cid || null, layout: idn?.layout || null, course: name, by: r.by_txt, ...(byName ? { byName } : {}), reason: d?.reason || "", evidence: d?.evidence || "", changes: Array.isArray(d?.changes) ? d.changes.length : 0, fields: Array.isArray(d?.changes) ? [...new Set(d.changes.map((c: any) => c.field))].slice(0, 8) : [], ...(d?.far ? { far: d.far } : {}) /* P12R3: a far-from-course override, as recorded */ }; });
      return Response.json({ ok: true, activity: out });
    }

    if (url.pathname.endsWith("/list")) {
      const rows = sql.exec("SELECT id,name,where_txt,plays FROM courses WHERE merged_into IS NULL AND COALESCE(archived,0)=0 AND COALESCE(sandbox,0)=0 ORDER BY lower(name)").toArray();
      return Response.json({ courses: rows.map((r: any) => ({ id: r.id, name: r.name, where: r.where_txt, plays: r.plays })) });
    }

    if (url.pathname.endsWith("/listfull")) {
      // P12R3 (review) — the coverage report counts golfer-visible courses only: never the synthetic test course, an archived
      // record or a merged-away duplicate (and so no live provider lookup is made at the test course's made-up location).
      const rows = sql.exec("SELECT id,name,where_txt,lat,lng,holes FROM courses WHERE merged_into IS NULL AND COALESCE(archived,0)=0 AND COALESCE(sandbox,0)=0 ORDER BY lower(name)").toArray();
      return Response.json({ courses: rows.map((r: any) => {
        let holesN = 0; try { holesN = JSON.parse(r.holes).length; } catch {}
        return { id: r.id, name: r.name, where: r.where_txt, lat: r.lat, lng: r.lng, holesN };
      }) });
    }

    if (url.pathname.endsWith("/setcoords") && request.method === "POST") {
      const { id, lat, lng, src: srcIn } = await request.json<any>();
      if (!id) return Response.json({ ok: false });
      // P11-D/5 — only a valid coordinate, never erasing, never over a higher-provenance or verified location. The
      // source is recorded; a caller that does not say where the value came from is a name geocode.
      const src = CourseCatalog.coordSrc(srcIn || "geocode");
      return Response.json({ ok: this.writeCoords(String(id), lat, lng, src) });
    }

    if (url.pathname.endsWith("/rename") && request.method === "POST") {
      const { id, name, where } = await request.json<any>();
      if (!id || !name) return Response.json({ ok: false });
      const key = (name + "|" + (where || "")).toLowerCase().replace(/[^a-z0-9]/g, "");
      const clash = sql.exec("SELECT id FROM courses WHERE key=? AND id<>?", key, id).toArray();
      // Renaming corrects a bad scan: a location that came from geocoding the OLD name (or of unknown origin) is wiped to
      // force a fresh geocode under the new name. A verified location, or one from an independent source (admin,
      // geometry, provider) or a golfer's GPS, does not depend on the name and is kept (P11-5).
      const keep = "(COALESCE(verified,0)=1 OR coord_src IN ('admin','geometry','provider','user'))";
      const wipe = `CASE WHEN ${keep} THEN lat ELSE NULL END`, wipeL = `CASE WHEN ${keep} THEN lng ELSE NULL END`, wipeS = `CASE WHEN ${keep} THEN coord_src ELSE NULL END`;
      if (clash.length) sql.exec(`UPDATE courses SET name=?,where_txt=?,lat=${wipe},lng=${wipeL},coord_src=${wipeS} WHERE id=?`, name, where || "", id);
      else sql.exec(`UPDATE courses SET name=?,where_txt=?,key=?,lat=${wipe},lng=${wipeL},coord_src=${wipeS} WHERE id=?`, name, where || "", key, id);
      return Response.json({ ok: true });
    }

    if (url.pathname.endsWith("/delete") && request.method === "POST") {
      const { id } = await request.json<any>();
      if (!id) return Response.json({ ok: false });
      sql.exec("DELETE FROM courses WHERE id = ?", id);
      sql.exec("DELETE FROM course_ext WHERE course_id = ?", id); // P11-4: a deleted record keeps no provider mapping
      return Response.json({ ok: true });
    }

    return new Response("Bad request", { status: 400 });
  }
}
